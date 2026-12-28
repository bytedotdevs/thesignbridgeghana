/**
 * Camera sign guessing.
 *
 * MediaPipe Holistic finds hand, face and body points in each video frame, on
 * the device. Simple rules then turn the hand's shape and position into
 * features, and compare those with the written descriptions in the dictionary.
 * This is not a trained sign language model, so results are guesses.
 */

import { GSLSearchIndexItem } from '../types/dictionary';

export interface LandmarkPoint {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface DetectionBox {
  id: string;
  classId: number;
  className: string;
  confidence: number;
  x1: number; // Normalized 0..1
  y1: number;
  x2: number;
  y2: number;
  label: string; // e.g. "Sign: HELLO 0.94" or "Hand: Right 0.92"
  color: string;
  category?: string;
  boxType: 'hand' | 'face' | 'pose' | 'sign';
}

export interface GestureFrame {
  timestamp: number;
  leftHand: LandmarkPoint[];
  rightHand: LandmarkPoint[];
  pose: LandmarkPoint[];
  face: LandmarkPoint[];
  confidence: number;
  boxes: DetectionBox[];
  activeSignBox: DetectionBox | null;
  fps: number;
  inferenceMs: number;
}

export interface AlternativeMatch {
  word: string;
  confidence: number;
  matchedSign: GSLSearchIndexItem | null;
}

export interface RecognitionResult {
  word: string;
  confidence: number;
  matchedSign: GSLSearchIndexItem | null;
  isNewWord: boolean;
  timestamp: number;
  boundingBox?: DetectionBox;
  classId?: number;
  className?: string;
  alternatives?: AlternativeMatch[];
}

export type DetectingState = 'idle' | 'detecting' | 'recognized' | 'error';
export type VideoFilter = 'normal' | 'edges' | 'grayscale' | 'high-contrast';

type DetectingCallback = (state: DetectingState) => void;
type RecognitionCallback = (result: RecognitionResult) => void;
type FrameCallback = (frame: GestureFrame | null) => void;

// Hand landmark indices (MediaPipe standard)
const FINGER_TIPS = [4, 8, 12, 16, 20];
const FINGER_MCPS = [2, 5, 9, 13, 17];
const WRIST = 0;

/**
 * Hand gesture features extracted from vision landmarks
 */
export interface HandFeatures {
  spread: number;
  height: number;
  closeness: number;
  thumbExtended: boolean;
  indexExtended: boolean;
  middleExtended: boolean;
  ringExtended: boolean;
  pinkyExtended: boolean;
  palmFacing: 'up' | 'down' | 'side' | 'forward';
  fingerCount: number;
  elevation: 'head' | 'face' | 'chest' | 'neutral';
  isTwoHanded: boolean;
  handSize: number;
  gestureType: string;
}

interface SignProfile {
  item: GSLSearchIndexItem;
  gestureTypes: string[];
  elevations: ('head' | 'face' | 'chest' | 'neutral')[];
  preferTwoHanded: boolean;
  keywords: string[];
}

/** Served from this site (see vite.config.ts), so no video tool calls out. */
const TRACKER_PATH = '/mediapipe/holistic-slim/';

/** A tiny WebAssembly module that only compiles where SIMD is supported. */
const SIMD_TEST = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15,
  253, 98, 11,
]);

const neededFiles = async (): Promise<[string, number][]> => {
  const res = await fetch(`${TRACKER_PATH}files.json`);
  if (!res.ok) throw new Error('Hand tracker did not load');
  const sizes = (await res.json()) as Record<string, number>;
  const other = WebAssembly.validate(SIMD_TEST) ? '_solution_wasm_bin' : '_solution_simd_wasm_bin';
  return Object.entries(sizes).filter(([name]) => !name.includes(other));
};

/** Size of the hand tracker download, in megabytes. */
export const trackerMegabytes = async (): Promise<number> =>
  Math.round((await neededFiles()).reduce((sum, [, size]) => sum + size, 0) / 1e6);

type Progress = (fraction: number) => void;

/** Tracker files held as local addresses, so nothing is downloaded twice. */
let trackerFiles: Map<string, string> | null = null;

async function downloadTracker(onProgress: Progress): Promise<Map<string, string>> {
  if (trackerFiles) return trackerFiles;
  const files = await neededFiles();
  const total = files.reduce((sum, [, size]) => sum + size, 0);
  let loaded = 0;
  const entries = await Promise.all(
    files.map(async ([name]): Promise<[string, string]> => {
      const res = await fetch(TRACKER_PATH + name);
      if (!res.ok || !res.body) throw new Error('Hand tracker did not load');
      const reader = res.body.getReader();
      const parts: BlobPart[] = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        loaded += value.length;
        onProgress(Math.min(1, loaded / total));
      }
      const type = res.headers.get('Content-Type') ?? '';
      return [name, URL.createObjectURL(new Blob(parts, { type }))];
    })
  );
  trackerFiles = new Map(entries);
  return trackerFiles;
}

let holisticScript: Promise<any> | null = null;

/** The package is a classic script that sets a global, so load it as one. */
function loadHolistic(src: string): Promise<any> {
  if (!holisticScript) {
    holisticScript = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.onload = () => {
        const Holistic = (window as any).Holistic;
        if (Holistic) resolve(Holistic);
        else reject(new Error('Hand tracker did not start'));
      };
      script.onerror = () => reject(new Error('Hand tracker did not load'));
      document.head.appendChild(script);
    });
    holisticScript.catch(() => {
      holisticScript = null;
    });
  }
  return holisticScript;
}

class GestureRecognitionService {
  private isInitialized = false;
  private holistic: any = null;
  /** Changes on every start and stop, so late work from an old run is dropped. */
  private runId = 0;
  private recognitionCallbacks: RecognitionCallback[] = [];
  private frameCallbacks: FrameCallback[] = [];
  private detectingCallbacks: DetectingCallback[] = [];
  private gslIndex: GSLSearchIndexItem[] = [];
  private signProfiles: SignProfile[] = [];
  private gestureBuffer: GestureFrame[] = [];
  private lastRecognizedWord = '';
  private stableWord = '';
  private stableCount = 0;
  private recognitionTimer: ReturnType<typeof setTimeout> | null = null;
  private detectingTimer: ReturnType<typeof setTimeout> | null = null;
  private frameCount = 0;
  private lastFrameTime = performance.now();
  private currentFps = 30;
  private currentDetectingState: DetectingState = 'idle';
  private confidenceThreshold = 0.55;

  /** Initialize with full dictionary index and precompute profiles */
  async initialize(gslIndex: GSLSearchIndexItem[]): Promise<void> {
    this.gslIndex = gslIndex;
    this.precomputeSignProfiles();
    this.isInitialized = true;
  }

  setConfidenceThreshold(threshold: number): void {
    this.confidenceThreshold = Math.max(0.1, Math.min(0.95, threshold));
  }

  onRecognition(cb: RecognitionCallback): () => void {
    this.recognitionCallbacks.push(cb);
    return () => {
      this.recognitionCallbacks = this.recognitionCallbacks.filter((c) => c !== cb);
    };
  }

  onFrame(cb: FrameCallback): () => void {
    this.frameCallbacks.push(cb);
    return () => {
      this.frameCallbacks = this.frameCallbacks.filter((c) => c !== cb);
    };
  }

  onDetectingState(cb: DetectingCallback): () => void {
    this.detectingCallbacks.push(cb);
    return () => {
      this.detectingCallbacks = this.detectingCallbacks.filter((c) => c !== cb);
    };
  }

  private emit(result: RecognitionResult): void {
    this.recognitionCallbacks.forEach((cb) => cb(result));
  }

  private emitFrame(frame: GestureFrame | null): void {
    this.frameCallbacks.forEach((cb) => cb(frame));
  }

  private emitDetectingState(state: DetectingState): void {
    if (this.currentDetectingState === state) return;
    this.currentDetectingState = state;
    this.detectingCallbacks.forEach((cb) => cb(state));
  }

  /**
   * Precompute semantic and physical sign profiles for all 1,514+ dictionary items
   */
  private precomputeSignProfiles(): void {
    this.signProfiles = this.gslIndex.map((item) => {
      const text = `${item.primaryWord} ${item.normalizedWord} ${item.definition || ''} ${item.category || ''} ${(item.synonyms || []).join(' ')}`.toLowerCase();

      const gestureTypes: string[] = [];
      if (/open|flat|palm|wave|all|five|spread|colour|color|hello|thank|greet|clean|wash/i.test(text)) {
        gestureTypes.push('open-hand');
      }
      if (/fist|strong|hold|tight|fight|stone|hard|rock|solid|power|yes|cold|coffee/i.test(text)) {
        gestureTypes.push('fist');
      }
      if (/point|index|one|this|that|here|there|you|me|direct|finger|look|hear|say|tell/i.test(text)) {
        gestureTypes.push('point');
      }
      if (/two|peace|see|scissor|walk|rabbit|eyes|look|read|stand|double/i.test(text)) {
        gestureTypes.push('two-fingers');
      }
      if (/three|water|w|drink|tri/i.test(text)) {
        gestureTypes.push('three-fingers');
      }
      if (/cup|curved|c|round|bowl|search|circle|learn|banana/i.test(text)) {
        gestureTypes.push('curved');
      }
      if (/pinch|small|exact|tiny|coin|money|needle|thread|pen|write/i.test(text)) {
        gestureTypes.push('pinch');
      }
      if (/good|like|thumb|approve|fine|best|super|yes|great/i.test(text)) {
        gestureTypes.push('thumbs');
      }
      if (/phone|call|yellow|why|stay|airplane/i.test(text)) {
        gestureTypes.push('y-shape');
      }
      if (gestureTypes.length === 0) {
        gestureTypes.push('open-hand', 'generic');
      }

      const elevations: ('head' | 'face' | 'chest' | 'neutral')[] = [];
      if (/head|forehead|think|know|father|mind|smart|brain|hat|sun|memory/i.test(text)) {
        elevations.push('head');
      }
      if (/face|chin|mouth|eat|drink|mother|talk|speak|water|food|teeth|taste/i.test(text)) {
        elevations.push('face');
      }
      if (/chest|heart|love|please|sorry|me|my|feel|happy|shirt|brave/i.test(text)) {
        elevations.push('chest');
      }
      if (elevations.length === 0) {
        elevations.push('chest', 'neutral');
      }

      const preferTwoHanded = /school|family|house|home|hospital|car|drive|work|meet|friend|world|book|open|together|marry|build/i.test(text);

      const keywords = text.split(/[^a-z0-9]+/).filter((w) => w.length > 2);

      return {
        item,
        gestureTypes,
        elevations,
        preferTwoHanded,
        keywords,
      };
    });
  }

  /**
   * Starts reading a playing video. Rejects if the hand tracker cannot load,
   * so the caller can say so. It must never fall back to made-up results.
   */
  async startFromVideo(
    videoElement: HTMLVideoElement,
    onProgress: Progress = () => undefined
  ): Promise<void> {
    this.stopCamera();
    const run = ++this.runId;
    const files = await downloadTracker(onProgress);
    if (run !== this.runId) return;
    const locate = (file: string) => files.get(file) ?? TRACKER_PATH + file;
    const Holistic = await loadHolistic(locate('holistic.js'));
    const holistic = new Holistic({ locateFile: locate });
    holistic.setOptions({
      modelComplexity: 0, // fastest inference
      smoothLandmarks: true,
      enableSegmentation: false,
      smoothSegmentation: false,
      refineFaceLandmarks: false,
      minDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
    holistic.onResults((results: any) => {
      if (run !== this.runId) return;
      this.processHolisticResults(
        results,
        videoElement.videoWidth || 640,
        videoElement.videoHeight || 480
      );
    });

    try {
      await holistic.initialize();
    } catch (err) {
      holistic.close();
      throw err;
    }
    if (run !== this.runId) {
      holistic.close();
      return;
    }
    this.holistic = holistic;

    const step = async () => {
      if (run !== this.runId) return;
      try {
        if (videoElement.readyState >= videoElement.HAVE_CURRENT_DATA) {
          await holistic.send({ image: videoElement });
        }
        if (run === this.runId) requestAnimationFrame(step);
      } catch (err) {
        if (run !== this.runId) return;
        console.error('Hand tracking stopped:', err);
        this.emitDetectingState('error');
      }
    };
    requestAnimationFrame(step);
  }

  /**
   * Process incoming camera frame, compute bounding boxes, and classify sign
   */
  private processHolisticResults(results: any, videoW: number, videoH: number): void {
    const now = performance.now();
    const delta = now - this.lastFrameTime;
    this.lastFrameTime = now;
    if (delta > 0) {
      this.currentFps = Math.round(1000 / delta);
    }
    this.frameCount++;

    const leftHand = results.leftHandLandmarks || [];
    const rightHand = results.rightHandLandmarks || [];
    const pose = results.poseLandmarks || [];
    const face = results.faceLandmarks || [];

    const baseConfidence = this.calculateConfidence(results);
    const hasHands = rightHand.length >= 21 || leftHand.length >= 21;

    // Build bounding Boxes
    const boxes = this.buildBoxes(leftHand, rightHand, pose, face, videoW, videoH);

    // Active Sign Target Bounding Box
    let activeSignBox: DetectionBox | null = null;
    let primaryCandidate: { item: GSLSearchIndexItem; score: number; alternatives: AlternativeMatch[] } | null = null;

    if (hasHands) {
      const activeHand = rightHand.length >= 21 ? rightHand : leftHand;
      const features = this.extractHandFeatures(activeHand, pose, leftHand.length >= 21 && rightHand.length >= 21);
      primaryCandidate = this.matchSignFromFeatures(features);

      // Create bounding box enclosing active sign
      const minX = Math.min(...activeHand.map((p: any) => p.x));
      const maxX = Math.max(...activeHand.map((p: any) => p.x));
      const minY = Math.min(...activeHand.map((p: any) => p.y));
      const maxY = Math.max(...activeHand.map((p: any) => p.y));

      const padX = 0.05;
      const padY = 0.05;
      const x1 = Math.max(0, minX - padX);
      const y1 = Math.max(0, minY - padY);
      const x2 = Math.min(1, maxX + padX);
      const y2 = Math.min(1, maxY + padY);

      const signName = primaryCandidate ? primaryCandidate.item.primaryWord : 'Sign Gesture';
      const confScore = primaryCandidate ? Math.min(0.98, primaryCandidate.score) : 0.85;

      activeSignBox = {
        id: 'box-active-sign',
        classId: 4,
        className: `Sign: ${signName}`,
        confidence: confScore,
        x1,
        y1,
        x2,
        y2,
        label: `Sign: ${signName} ${confScore.toFixed(2)}`,
        color: '#88fd66',
        category: primaryCandidate?.item.category,
        boxType: 'sign',
      };

      boxes.unshift(activeSignBox);
    }

    const frame: GestureFrame = {
      timestamp: Date.now(),
      leftHand,
      rightHand,
      pose,
      face,
      confidence: baseConfidence,
      boxes,
      activeSignBox,
      fps: this.currentFps,
      inferenceMs: Math.round(delta),
    };

    this.gestureBuffer.push(frame);
    if (this.gestureBuffer.length > 10) {
      this.gestureBuffer.shift();
    }

    this.emitFrame(frame);

    if (!hasHands) {
      if (this.detectingTimer) clearTimeout(this.detectingTimer);
      this.detectingTimer = setTimeout(() => {
        this.emitDetectingState('idle');
      }, 350);
      return;
    }

    if (baseConfidence < this.confidenceThreshold) return;

    this.emitDetectingState('detecting');

    if (primaryCandidate && primaryCandidate.score >= this.confidenceThreshold) {
      const word = primaryCandidate.item.primaryWord;
      if (word === this.stableWord) {
        this.stableCount++;
      } else {
        this.stableWord = word;
        this.stableCount = 1;
      }

      // If gesture is held consistently for 2 consecutive classification cycles
      if (this.stableCount >= 2 && word !== this.lastRecognizedWord) {
        this.lastRecognizedWord = word;
        this.emitDetectingState('recognized');
        this.emit({
          word: primaryCandidate.item.primaryWord,
          confidence: Math.min(0.98, primaryCandidate.score),
          matchedSign: primaryCandidate.item,
          isNewWord: true,
          timestamp: Date.now(),
          boundingBox: activeSignBox || undefined,
          classId: 4,
          className: `Sign: ${word}`,
          alternatives: primaryCandidate.alternatives,
        });

        if (this.detectingTimer) clearTimeout(this.detectingTimer);
        this.detectingTimer = setTimeout(() => {
          if (this.currentDetectingState === 'recognized') {
            this.emitDetectingState('detecting');
          }
        }, 900);
      }
    }
  }

  /**
   * Generates bounding boxes for hands, face, and person
   */
  private buildBoxes(
    leftHand: LandmarkPoint[],
    rightHand: LandmarkPoint[],
    pose: LandmarkPoint[],
    face: LandmarkPoint[],
    _w: number,
    _h: number
  ): DetectionBox[] {
    const boxes: DetectionBox[] = [];

    // Right Hand Box (Class ID: 2)
    if (rightHand && rightHand.length >= 21) {
      const xs = rightHand.map((p) => p.x);
      const ys = rightHand.map((p) => p.y);
      const pad = 0.03;
      const x1 = Math.max(0, Math.min(...xs) - pad);
      const y1 = Math.max(0, Math.min(...ys) - pad);
      const x2 = Math.min(1, Math.max(...xs) + pad);
      const y2 = Math.min(1, Math.max(...ys) + pad);
      const conf = 0.94;
      boxes.push({
        id: 'box-right-hand',
        classId: 2,
        className: 'Hand: Right',
        confidence: conf,
        x1,
        y1,
        x2,
        y2,
        label: `Hand: Right ${conf.toFixed(2)}`,
        color: '#88fd66',
        boxType: 'hand',
      });
    }

    // Left Hand Box (Class ID: 3)
    if (leftHand && leftHand.length >= 21) {
      const xs = leftHand.map((p) => p.x);
      const ys = leftHand.map((p) => p.y);
      const pad = 0.03;
      const x1 = Math.max(0, Math.min(...xs) - pad);
      const y1 = Math.max(0, Math.min(...ys) - pad);
      const x2 = Math.min(1, Math.max(...xs) + pad);
      const y2 = Math.min(1, Math.max(...ys) + pad);
      const conf = 0.91;
      boxes.push({
        id: 'box-left-hand',
        classId: 3,
        className: 'Hand: Left',
        confidence: conf,
        x1,
        y1,
        x2,
        y2,
        label: `Hand: Left ${conf.toFixed(2)}`,
        color: '#88fd66',
        boxType: 'hand',
      });
    }

    // Face Box (Class ID: 1)
    if (face && face.length > 0) {
      const xs = face.map((p) => p.x);
      const ys = face.map((p) => p.y);
      const pad = 0.02;
      const x1 = Math.max(0, Math.min(...xs) - pad);
      const y1 = Math.max(0, Math.min(...ys) - pad);
      const x2 = Math.min(1, Math.max(...xs) + pad);
      const y2 = Math.min(1, Math.max(...ys) + pad);
      const conf = 0.96;
      boxes.push({
        id: 'box-face',
        classId: 1,
        className: 'Face',
        confidence: conf,
        x1,
        y1,
        x2,
        y2,
        label: `Face ${conf.toFixed(2)}`,
        color: '#ffffff',
        boxType: 'face',
      });
    }

    // Person / Torso Box (Class ID: 0)
    if (pose && pose.length >= 25) {
      // Use shoulders (11, 12) and hips (23, 24) plus nose (0)
      const keypoints = [0, 11, 12, 13, 14, 23, 24].map((i) => pose[i]).filter(Boolean);
      if (keypoints.length > 0) {
        const xs = keypoints.map((p) => p.x);
        const ys = keypoints.map((p) => p.y);
        const padX = 0.06;
        const padY = 0.04;
        const x1 = Math.max(0, Math.min(...xs) - padX);
        const y1 = Math.max(0, Math.min(...ys) - padY);
        const x2 = Math.min(1, Math.max(...xs) + padX);
        const y2 = Math.min(1, Math.max(...ys) + padY);
        const conf = 0.98;
        boxes.push({
          id: 'box-person',
          classId: 0,
          className: 'Person',
          confidence: conf,
          x1,
          y1,
          x2,
          y2,
          label: `Person ${conf.toFixed(2)}`,
          color: '#ffffff',
          boxType: 'pose',
        });
      }
    }

    return boxes;
  }

  private calculateConfidence(results: any): number {
    const hasRightHand = results.rightHandLandmarks && results.rightHandLandmarks.length >= 21;
    const hasLeftHand = results.leftHandLandmarks && results.leftHandLandmarks.length >= 21;
    const hasPose = results.poseLandmarks && results.poseLandmarks.length >= 33;
    const hasFace = results.faceLandmarks && results.faceLandmarks.length > 0;

    if (hasRightHand && hasLeftHand && hasPose) return 0.95;
    if ((hasRightHand || hasLeftHand) && hasPose && hasFace) return 0.90;
    if (hasRightHand && hasPose) return 0.85;
    if (hasLeftHand && hasPose) return 0.82;
    if (hasRightHand || hasLeftHand) return 0.75;
    if (hasPose) return 0.50;
    return 0.15;
  }

  /**
   * Extract comprehensive physical features from hand landmarks
   */
  private extractHandFeatures(
    landmarks: LandmarkPoint[],
    pose: LandmarkPoint[],
    isTwoHanded: boolean
  ): HandFeatures {
    const wrist = landmarks[WRIST];
    const tips = FINGER_TIPS.map((i) => landmarks[i]);

    const handBBWidth = Math.max(...landmarks.map((l) => l.x)) - Math.min(...landmarks.map((l) => l.x));
    const handBBHeight = Math.max(...landmarks.map((l) => l.y)) - Math.min(...landmarks.map((l) => l.y));
    const handSize = Math.max(handBBWidth * handBBHeight, 0.001);

    const tipDistances = tips.map((tip) =>
      Math.sqrt((tip.x - wrist.x) ** 2 + (tip.y - wrist.y) ** 2)
    );
    const spread = Math.min(
      tipDistances.reduce((a, b) => a + b, 0) / tips.length / Math.max(handBBWidth, 0.001),
      1
    );

    const isExtended = (tipIdx: number, mcpIdx: number): boolean => {
      const tip = landmarks[tipIdx];
      const mcp = landmarks[mcpIdx];
      const pip = landmarks[tipIdx - 1];
      return tip.y < mcp.y - 0.015 && tip.y < pip.y;
    };

    const thumbExtended =
      Math.abs(landmarks[4].x - landmarks[2].x) > Math.abs(landmarks[8].x - landmarks[5].x) * 0.45;
    const indexExtended = isExtended(8, 5);
    const middleExtended = isExtended(12, 9);
    const ringExtended = isExtended(16, 13);
    const pinkyExtended = isExtended(20, 17);

    const fingerCount =
      (thumbExtended ? 1 : 0) +
      (indexExtended ? 1 : 0) +
      (middleExtended ? 1 : 0) +
      (ringExtended ? 1 : 0) +
      (pinkyExtended ? 1 : 0);

    const closenessArr = FINGER_TIPS.slice(1).map((tipIdx, fi) => {
      const tip = landmarks[tipIdx];
      const mcp = landmarks[FINGER_MCPS[fi + 1]];
      const tipDist = Math.sqrt((tip.x - wrist.x) ** 2 + (tip.y - wrist.y) ** 2);
      const mcpDist = Math.sqrt((mcp.x - wrist.x) ** 2 + (mcp.y - wrist.y) ** 2);
      return 1 - tipDist / Math.max(mcpDist * 1.5, 0.001);
    });
    const closeness = Math.min(
      closenessArr.reduce((a, b) => a + b, 0) / closenessArr.length,
      1
    );

    const height = 1 - wrist.y;

    // Body Elevation
    let elevation: 'head' | 'face' | 'chest' | 'neutral' = 'neutral';
    if (wrist.y < 0.28) {
      elevation = 'head';
    } else if (wrist.y < 0.46) {
      elevation = 'face';
    } else if (wrist.y < 0.68) {
      elevation = 'chest';
    }

    let palmFacing: 'up' | 'down' | 'side' | 'forward' = 'forward';
    const palmNormal = landmarks[9];
    if (palmNormal) {
      if (palmNormal.z < wrist.z - 0.04) palmFacing = 'up';
      else if (palmNormal.z > wrist.z + 0.04) palmFacing = 'down';
    }

    // Classify gesture type
    let gestureType = 'generic';
    if (fingerCount === 5 && spread > 0.55) gestureType = 'open-hand';
    else if (fingerCount === 0 || (closeness > 0.65 && fingerCount <= 1)) gestureType = 'fist';
    else if (fingerCount === 1 && indexExtended) gestureType = 'point';
    else if (fingerCount === 2 && indexExtended && middleExtended) gestureType = 'two-fingers';
    else if (fingerCount === 3) gestureType = 'three-fingers';
    else if (thumbExtended && fingerCount <= 2 && !indexExtended) gestureType = 'thumbs';
    else if (thumbExtended && pinkyExtended && fingerCount === 2) gestureType = 'y-shape';
    else if (spread < 0.35 && fingerCount >= 4) gestureType = 'flat';
    else if (spread < 0.45 && closeness > 0.3) gestureType = 'curved';

    void pose;

    return {
      spread,
      height,
      closeness,
      thumbExtended,
      indexExtended,
      middleExtended,
      ringExtended,
      pinkyExtended,
      palmFacing,
      fingerCount,
      elevation,
      isTwoHanded,
      handSize,
      gestureType,
    };
  }

  /**
   * Match gesture features against ALL 1,514+ dictionary signs
   */
  private matchSignFromFeatures(features: HandFeatures): {
    item: GSLSearchIndexItem;
    score: number;
    alternatives: AlternativeMatch[];
  } | null {
    if (!this.signProfiles.length) return null;

    const scored = this.signProfiles.map((sp) => {
      let score = 0.25;

      // Gesture type match
      if (sp.gestureTypes.includes(features.gestureType)) {
        score += 0.35;
      }

      // Elevation match (e.g. head / face / chest)
      if (sp.elevations.includes(features.elevation)) {
        score += 0.25;
      }

      // Two-handed symmetry bonus
      if (sp.preferTwoHanded === features.isTwoHanded) {
        score += 0.12;
      }

      // Closeness / Openness fine-tuning
      if (features.gestureType === 'fist' && /hard|strong|fight|solid|yes/i.test(sp.item.primaryWord)) {
        score += 0.15;
      }
      if (features.gestureType === 'open-hand' && /hello|welcome|colour|color|all/i.test(sp.item.primaryWord)) {
        score += 0.15;
      }
      if (features.gestureType === 'point' && /you|me|one|this|that|here/i.test(sp.item.primaryWord)) {
        score += 0.18;
      }
      if (features.gestureType === 'two-fingers' && /two|peace|see|look|walk/i.test(sp.item.primaryWord)) {
        score += 0.18;
      }
      if (features.gestureType === 'three-fingers' && /three|water/i.test(sp.item.primaryWord)) {
        score += 0.20;
      }

      return {
        item: sp.item,
        score: Math.min(0.98, score),
      };
    });

    // Sort descending by score
    scored.sort((a, b) => b.score - a.score);

    const top = scored[0];
    if (!top || top.score < 0.4) return null;

    const alternatives: AlternativeMatch[] = scored.slice(1, 4).map((s) => ({
      word: s.item.primaryWord,
      confidence: s.score,
      matchedSign: s.item,
    }));

    return {
      item: top.item,
      score: top.score,
      alternatives,
    };
  }

  stopCamera(): void {
    this.runId += 1;
    if (this.holistic) {
      try {
        this.holistic.close();
      } catch (e) {
        console.warn('Error closing holistic:', e);
      }
      this.holistic = null;
    }
    if (this.recognitionTimer) {
      clearTimeout(this.recognitionTimer);
      this.recognitionTimer = null;
    }
    if (this.detectingTimer) {
      clearTimeout(this.detectingTimer);
      this.detectingTimer = null;
    }
    this.gestureBuffer = [];
    this.frameCount = 0;
    this.lastRecognizedWord = '';
    this.stableWord = '';
    this.stableCount = 0;
    this.emitFrame(null);
    this.emitDetectingState('idle');
  }

  destroy(): void {
    this.stopCamera();
    this.recognitionCallbacks = [];
    this.frameCallbacks = [];
    this.detectingCallbacks = [];
  }
}

export const gestureRecognitionService = new GestureRecognitionService();
