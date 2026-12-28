"""Read every sign in the dictionary photos: arms, hands and movement arrows.

YOLO11 finds the shoulders, elbows and wrists, MediaPipe finds the points of each
hand, and OpenCV finds the black arrows. The result is
public/data/dictionary/figures.json, which the signing figure and the camera both
use. See StoredArm in src/services/signingFigure.ts for what it holds.

Usage: python scripts/read_dictionary_photos.py [extras.json]
Needs ultralytics, mediapipe, scikit-image and scipy, and takes a few minutes.
extras.json gets the arrows and faded hands, for make_test_frames.py.
"""

import base64
import json
import re
import sys
from multiprocessing import Pool
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks.python import BaseOptions, vision
from skimage.morphology import skeletonize

PUBLIC = Path(__file__).resolve().parent.parent / "public"
DICTIONARY = PUBLIC / "data" / "dictionary"
OUT = DICTIONARY / "figures.json"
HANDS = Path(__file__).resolve().parent.parent / "src" / "data" / "hands.json"

PALM = [0, 5, 9, 13, 17]
SHAPE_STEPS = 40
WIGGLE, REPEAT, BACK_AND_FORTH, CIRCLE = 1, 2, 4, 8

# Body points from YOLO
NOSE, LEFT_EAR, RIGHT_EAR, LEFT_SHOULDER, RIGHT_SHOULDER = 0, 3, 4, 5, 6
ARMS = {"R": (6, 8, 10), "L": (5, 7, 9)}  # shoulder, elbow, wrist
# Usual sizes compared with the width between the shoulders, from these photos.
# src/services/signMatcher.ts uses the same numbers.
PALM_SHARE, NOSE_HEIGHT, EAR_WIDTH = 0.214, 0.55, 0.5
FIGURE_FACE = np.array([0, -88])


def load(image: str) -> np.ndarray:
    return cv2.imread(str(PUBLIC / image.lstrip("/")))


# ── Hands ────────────────────────────────────────────────────────────────────


def start_worker() -> None:
    global landmarker
    cv2.setNumThreads(1)
    model = str(PUBLIC.parent / "models" / "hand_landmarker.task")
    landmarker = vision.HandLandmarker.create_from_options(
        vision.HandLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=model),
            num_hands=4,
            min_hand_detection_confidence=0.25,
            min_hand_presence_confidence=0.3,
        )
    )


def palm_size(points: np.ndarray) -> float:
    palm = points[PALM]
    return 2 * float(np.linalg.norm(palm - palm.mean(0), axis=1).mean())


def detect(image: np.ndarray, side: int, turned: bool = False) -> list[dict]:
    """Hands in a picture, in its own pixels, after resizing its long side to `side`."""
    scale = side / max(image.shape[:2])
    small = cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    if turned:
        small = cv2.rotate(small, cv2.ROTATE_90_CLOCKWISE)
    height, width = small.shape[:2]
    rgb = np.ascontiguousarray(cv2.cvtColor(small, cv2.COLOR_BGR2RGB))
    found = landmarker.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb))
    hands = []
    for landmarks, label in zip(found.hand_landmarks, found.handedness):
        points = np.array([[p.x * width, p.y * height, p.z * width] for p in landmarks])
        if turned:
            points = np.c_[points[:, 1], width - points[:, 0], points[:, 2]]
        # MediaPipe names hands as if the picture were a mirror.
        side_name = "R" if label[0].category_name == "Left" else "L"
        points /= scale
        hands.append(
            {"points": points, "side": side_name, "score": label[0].score, "size": palm_size(points)}
        )
    return hands


def is_new(hand: dict, others: list[dict], apart: float) -> bool:
    return all(
        np.linalg.norm(hand["points"][:, :2] - o["points"][:, :2], axis=1).mean()
        > apart * hand["size"]
        for o in others
    )


def needs_two_hands(text: str) -> bool:
    return bool(re.search(r"\bboth\b|hands\b|right.*left|left.*right", text))


def read_hands(sign: dict) -> list[dict]:
    scan = load(sign["image"])
    height, width = scan.shape[:2]
    x, y, w, h = np.array(sign["frame"]) * [width, height, width, height]
    hands: list[dict] = []

    def add(left: float, top: float, w: float, h: float, side: int, turned=False, apart=0.45):
        left, top = int(left), int(top)
        part = scan[top : int(top + h), left : int(left + w)]
        for hand in detect(part, side, turned):
            hand["points"][:, :2] += [left, top]
            if apart > 0.5:  # A close second look: keep only hands of a likely size.
                usual = np.median([o["size"] for o in hands]) if hands else hand["size"]
                if not 0.55 < hand["size"] / usual < 1.7:
                    continue
                hand["score"] *= 0.8
            if is_new(hand, hands, apart):
                hands.append(hand)

    add(0, 0, width, height, 560)
    add(x, y, w, h, 560)
    if len(hands) < (2 if needs_two_hands(sign["definition"].lower()) else 1):
        for dx, dy in ((0, 0), (0.4, 0), (0, 0.4), (0.4, 0.4), (0.2, 0.2)):
            for turned in (False, True):
                add(x + dx * w, y + dy * h, 0.6 * w, 0.6 * h, 480, turned, 0.6)
    return hands


# ── Arrows ───────────────────────────────────────────────────────────────────


def walk(line: set, start: tuple) -> list[tuple]:
    """The shortest way along a one-pixel line from `start` to its furthest point."""
    came_from = {start: None}
    queue = [start]
    for y, x in queue:
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                step = (y + dy, x + dx)
                if step in line and step not in came_from:
                    came_from[step] = (y, x)
                    queue.append(step)
    path, at = [], queue[-1]
    while at is not None:
        path.append(at)
        at = came_from[at]
    return path


def read_arrows(scan: np.ndarray) -> list[dict]:
    """Paths of the drawn arrows. `heads` says how much wider each end is than the line."""
    scale = 512 / max(scan.shape[:2])
    small = cv2.resize(scan, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    light = small.max(2)
    count, labels, stats, _ = cv2.connectedComponentsWithStats((light < 62).astype(np.uint8))
    arrows = []
    for k in range(1, count):
        x, y, w, h, area = stats[k]
        if area < 45 or max(w, h) < 15:
            continue
        here = np.s_[y : y + h, x : x + w]
        shape = (labels[here] == k).astype(np.uint8)
        if np.median(light[here][shape > 0]) > 28:
            continue  # Hair, shadows and trousers are not as black as ink.
        near = cv2.dilate(shape, np.ones((9, 9))) - cv2.dilate(shape, np.ones((5, 5)))
        around = light[here][near > 0]
        if len(around) < 10 or np.median(around) < 75:
            continue
        padded = np.pad(shape, 2)
        thickness = cv2.distanceTransform(padded, cv2.DIST_L2, 5)
        if thickness.max() > 17:
            continue
        line = set(map(tuple, np.argwhere(skeletonize(padded > 0))))
        if len(line) < 9:
            continue
        path = walk(line, walk(line, next(iter(line)))[0])
        wide = np.array([thickness[p] for p in path])
        end = max(5, len(path) // 3)
        usual = max(np.median(wide), 0.8)
        arrows.append(
            {
                "path": np.array([(px + x - 2, py + y - 2) for py, px in path]) / scale,
                "heads": (wide[:end].max() / usual, wide[-end:].max() / usual),
            }
        )
    return arrows


def read_photo(sign: dict) -> tuple[str, list[dict], list[dict]]:
    return sign["slug"], read_hands(sign), read_arrows(load(sign["image"]))


# ── From photo to figure ─────────────────────────────────────────────────────


def measure_body(body: np.ndarray, sizes: list[float]) -> tuple[np.ndarray, float]:
    """The point between the shoulders and the width between them, in pixels."""
    left, right, nose = body[LEFT_SHOULDER], body[RIGHT_SHOULDER], body[NOSE]
    best = left if left[2] > right[2] else right
    both = min(left[2], right[2]) > 0.5
    usual = np.median(sizes) / PALM_SHARE if sizes else 0
    widths = []
    if both:
        widths.append(np.hypot(*(left - right)[:2]))
    if nose[2] > 0.5 and best[2] > 0.5:
        widths.append((best[1] - nose[1]) / NOSE_HEIGHT)
    if min(body[LEFT_EAR][2], body[RIGHT_EAR][2]) > 0.5:
        widths.append(abs(body[LEFT_EAR][0] - body[RIGHT_EAR][0]) / EAR_WIDTH)
    width = max(widths) if widths else usual or np.hypot(*(left - right)[:2])
    if width < usual * 0.6:
        width = usual
    if both:
        return (left + right)[:2] / 2, width
    if nose[2] > 0.5 and best[2] <= 0.5:
        return np.array([nose[0], nose[1] + NOSE_HEIGHT * width]), width
    return best[:2] + [-width / 2 if best is left else width / 2, 0], width


def stand_in(text: str, side: str, towards: np.ndarray, plates: dict) -> np.ndarray:
    """A hand that could not be read: the shape its description names, along the arm."""
    letter = re.search(r'"([a-z])"', text)
    if letter and letter[1].upper() in plates and letter[1] not in "jpqzgh":
        name = letter[1].upper()
    elif re.search(r"fist|clos|grasp|hold", text):
        name = "S"
    elif "index" in text:
        name = "1"
    else:
        name = "5" if re.search(r"open|spread|claw", text) else "B"
    points = max(plates[name], key=lambda h: h["score"])["points"]
    points = (points - points[PALM].mean(0)) / palm_size(points)
    if side == "L":
        points[:, 0] *= -1
    along = points[9, :2] - points[0, :2]
    turn = np.arctan2(towards[1], towards[0]) - np.arctan2(along[1], along[0])
    spin = np.array([[np.cos(turn), -np.sin(turn)], [np.sin(turn), np.cos(turn)]])
    points[:, :2] = points[:, :2] @ spin.T
    return points


def choose_hands(hands: list[dict], body: np.ndarray, text: str) -> dict[str, int]:
    """Which hand belongs to which arm. The rest are faded copies showing movement."""
    darkest = min((h["light"] for h in hands), default=0)
    chosen: dict[str, int] = {}
    options = []
    for arm, (_, _, wrist) in ARMS.items():
        if body[wrist][2] < 0.3:
            continue
        for i, hand in enumerate(hands):
            gap = np.hypot(*(hand["points"][0, :2] - body[wrist][:2])) / hand["size"]
            if gap < 1.5:
                faded = (hand["light"] - darkest) / 45
                options.append((gap + faded + (1 - hand["score"]) * 0.3, arm, i))
    for _, arm, i in sorted(options):
        if arm not in chosen and i not in chosen.values():
            chosen[arm] = i

    two = re.search(r"\bboth\b|hands|left|other|each", text)
    rest = [i for i in range(len(hands)) if i not in chosen.values()]
    for i in sorted(rest, key=lambda i: hands[i]["light"]):
        if len(chosen) == 2 or (chosen and not two):
            break
        if hands[i]["light"] - darkest > 28:
            continue
        arm = hands[i]["side"]
        if arm not in chosen:
            chosen[arm] = i
    return chosen


def add_missing_hand(
    hands: list[dict], chosen: dict[str, int], body: np.ndarray, text: str, plates: dict
) -> None:
    if len(chosen) != 1:
        return
    [(arm, known)] = chosen.items()
    other = "L" if arm == "R" else "R"
    size = float(np.median([h["size"] for h in hands]))
    shoulder, elbow, wrist = ARMS[other]
    if body[wrist][2] > 0.25 and (needs_two_hands(text) or "other" in text):
        bend = body[elbow][:2] if body[elbow][2] > 0.25 else [body[shoulder][0], body[wrist][1]]
        towards = body[wrist][:2] - bend
        points = stand_in(text, other, towards / max(np.hypot(*towards), 1), plates) * size
        points -= points[0]
        points[:, :2] += body[wrist][:2]
    elif "right" in text and "left" in text:
        # The other arm is hidden or out of the picture, so its hand meets this one.
        size = hands[known]["size"]
        out = 1 if other == "R" else -1
        points = stand_in(text, other, np.array([out, -0.25]), plates) * size
        points[:, :2] += hands[known]["points"][PALM, :2].mean(0) - [out * 1.25 * size, 0]
    else:
        return
    hands.append({"points": points, "size": size, "light": 0, "score": 0, "made": True})
    chosen[other] = len(hands) - 1


def length(path: np.ndarray) -> float:
    return float(np.hypot(*np.diff(path, axis=0).T).sum())


def resample(path: np.ndarray, count: int) -> np.ndarray:
    at = np.r_[0, np.cumsum(np.hypot(*np.diff(path, axis=0).T))]
    steps = np.linspace(0, at[-1], count)
    return np.c_[np.interp(steps, at, path[:, 0]), np.interp(steps, at, path[:, 1])]


Arrow = tuple[np.ndarray, bool]  # The path, and whether it has a head at both ends


def usable_arrows(arrows: list[dict], width: float) -> list[Arrow]:
    out = []
    for arrow in arrows:
        path, (first, last) = arrow["path"], arrow["heads"]
        if length(path) < 0.05 * width or max(first, last) < 1.3:
            continue
        both = min(first, last) > 1.65 and min(first, last) / max(first, last) > 0.55
        out.append((path[::-1] if first > last else path, both))
    return sorted(out, key=lambda a: -length(a[0]))


def give_arrows(
    arrows: list[Arrow], hands: list[dict], chosen: dict[str, int], text: str
) -> dict[str, Arrow]:
    """Which arrow each arm follows: the one that starts at its hand."""

    def gap(arrow: Arrow, i: int) -> float:
        path, both = arrow
        start = path[:: max(1, len(path) // 8)] if both else path[: max(1, len(path) // 4)]
        points = hands[i]["points"][:, :2]
        return min(np.hypot(*(points - p).T).min() for p in start) / hands[i]["size"]

    if len(arrows) == 2 and len(chosen) == 2:
        first, second = arrows
        right, left = chosen["R"], chosen["L"]
        if gap(first, right) + gap(second, left) > gap(second, right) + gap(first, left):
            first, second = second, first
        if max(gap(first, right), gap(second, left)) < 2.2:
            return {"R": first, "L": second}

    given: dict[str, Arrow] = {}
    for arrow in arrows:
        gaps = {arm: gap(arrow, i) for arm, i in chosen.items()}
        arm = min(gaps, key=gaps.get)
        if gaps[arm] > 2.2:
            continue
        if arm not in given:
            given[arm] = arrow
        elif not arrow[1] and not given[arm][1]:
            before = given[arm][0]
            if np.hypot(*(before[-1] - arrow[0][0])) < 0.35 * hands[chosen[arm]]["size"]:
                given[arm] = (np.r_[before, arrow[0]], False)
        together = re.search(r"both hands|hands (forward|back|up|down|to)", text)
        if len(arrows) == 1 and len(chosen) == 2 and together:
            if max(gaps.values()) < 1.6 * min(gaps.values()) + 0.6:
                for other in chosen:
                    given.setdefault(other, arrow)
    return given


def as_circle(move: np.ndarray, text: str) -> np.ndarray | None:
    """An arrow that goes round, as a full turn from where the hand starts."""
    wide, tall = np.ptp(move, axis=0)
    span, total = np.hypot(*(move[-1] - move[0])), length(move)
    round_word = re.search("circ|round", text)
    if min(wide, tall) <= 0.18 * max(wide, tall):
        return None
    if span >= 0.42 * total and not (round_word and span < 0.75 * total):
        return None
    x, y = (move - move.mean(0)).T
    turn = np.sign(np.sum(x[:-1] * np.diff(y) - y[:-1] * np.diff(x))) or 1
    middle = (move.max(0) + move.min(0)) / 2
    start = np.arctan2(-middle[1] / max(tall, 1), -middle[0] / max(wide, 1))
    angles = start + turn * np.linspace(0, 2 * np.pi, 13)
    ring = np.c_[np.cos(angles) * wide / 2, np.sin(angles) * tall / 2]
    return ring - ring[0]


def pack(shape: np.ndarray) -> str:
    steps = np.clip(np.round(shape * SHAPE_STEPS), -127, 127).astype(np.int8)
    return base64.b64encode(steps.tobytes()).decode()


def whole(values: np.ndarray) -> list[int]:
    return [int(round(float(v))) for v in np.ravel(values)]


def read_sign(
    sign: dict, body: np.ndarray, hands: list[dict], arrows: list[dict], plates: dict
) -> tuple[list, list[np.ndarray]]:
    """One sign's arms for figures.json, and the faded hands in its photo."""
    text = sign["definition"].lower()
    grey = cv2.cvtColor(load(sign["image"]), cv2.COLOR_BGR2GRAY)
    for hand in hands:
        mask = np.zeros(grey.shape, np.uint8)
        cv2.fillConvexPoly(mask, cv2.convexHull(hand["points"][PALM, :2].astype(np.int32)), 1)
        hand["light"] = float(np.median(grey[mask > 0])) if mask.any() else 255.0
    middle, width = measure_body(body, [h["size"] for h in hands])
    units = 150 / width
    chosen = choose_hands(hands, body, text)
    if not chosen:
        return [], []
    faded = [i for i in range(len(hands)) if i not in chosen.values()]
    add_missing_hand(hands, chosen, body, text, plates)

    nose = (body[NOSE][:2] - middle) * units if body[NOSE][2] > 0.5 else None

    def to_figure(point: np.ndarray) -> np.ndarray:
        at = (point - middle) * units
        if nose is not None:  # Near the face, the face matters more than the shoulders.
            near = np.clip(1 - (np.hypot(*(at - nose)) - 45) / 110, 0, 1)
            at = at + (FIGURE_FACE - nose) * near
        return at

    def shape(hand: dict) -> np.ndarray:
        return (hand["points"] - hand["points"][PALM].mean(0)) / hand["size"]

    given = give_arrows(usable_arrows(arrows, width), hands, chosen, text)
    words = 0
    if re.search(r"wiggl|flutter", text):
        words |= WIGGLE
    if re.search(r"twice|back and forth|repeat|several|times|alternat|shak|again", text):
        words |= REPEAT

    free = list(faded)
    arms = []
    for arm, i in chosen.items():
        hand = hands[i]
        palm = to_figure(hand["points"][PALM, :2].mean(0))
        elbow = body[ARMS[arm][1]]
        seen = elbow[2] > 0.3 and not hand.get("made")
        flags, move, end = words, None, None
        if arm in given:
            path, both = given[arm]
            if not both:
                # A faded hand at the arrow's tip shows how the sign ends.
                gaps = [
                    (np.hypot(*(hands[j]["points"][:, :2] - path[-1]).T).min() / hands[j]["size"], j)
                    for j in free
                ]
                if gaps and min(gaps)[0] < 0.9:
                    end = hands[min(gaps)[1]]
                    free.remove(min(gaps)[1])
            move = (path - path[len(path) // 2 if both else 0]) * units
            if end:
                target = to_figure(end["points"][PALM, :2].mean(0)) - palm
                move = move + np.linspace(0, 1, len(move))[:, None] * (target - move[-1])
            circle = None if both or end else as_circle(move, text)
            if circle is not None:
                move, flags = circle, flags | CIRCLE
            else:
                move, flags = resample(move, 7), flags | (BACK_AND_FORTH if both else 0)
        arms.append(
            {
                "arm": arm,
                "palm": palm,
                "size": hand["size"] * units,
                "shape": shape(hand),
                "elbow": to_figure(elbow[:2]) if seen else None,
                "move": move,
                "end": shape(end) if end else None,
                "flags": flags,
            }
        )

    if len(arms) == 2 and re.search(r"both|hands", text):
        # Hands that mirror each other move together, even if one arrow was not found.
        a, b = arms
        if abs(a["palm"][0] + b["palm"][0]) < 45 and abs(a["palm"][1] - b["palm"][1]) < 40:
            for one, other in ((a, b), (b, a)):
                if one["move"] is not None and other["move"] is None:
                    other["move"], other["flags"] = one["move"] * [-1, 1], one["flags"]
                    if one["end"] is not None:
                        other["end"] = one["end"] * [-1, 1, 1]

    return [store(**arm) for arm in arms], [hands[i]["points"][:, :2] for i in faded]


def store(arm, palm, size, shape, elbow=None, move=None, end=None, flags=0) -> list:
    return [
        arm,
        *whole(palm),
        *whole(size),
        pack(shape),
        whole(elbow) if elbow is not None else 0,
        whole(move) if move is not None else 0,
        pack(end) if end is not None else 0,
        flags,
    ]


# ── Letters and numbers ──────────────────────────────────────────────────────


def read_plates() -> dict[str, list[dict]]:
    """The hands in the alphabet and number pictures, left to right."""
    plates = {}
    for name in json.loads(HANDS.read_text(encoding="utf-8")):
        path = DICTIONARY / "images" / "hands" / f"{name.lower()}.webp"
        image = cv2.imread(str(path), cv2.IMREAD_UNCHANGED)
        if image.shape[2] == 4:
            solid = image[..., 3:] / 255
            image = (image[..., :3] * solid + 255 * (1 - solid)).astype(np.uint8)
        for border in (0.25, 0.6, 0.05):
            edge = int(border * max(image.shape[:2]))
            wide = cv2.copyMakeBorder(
                image, edge, edge, edge, edge, cv2.BORDER_CONSTANT, value=(255, 255, 255)
            )
            found = detect(wide, max(wide.shape[:2]))
            if found:
                plates[name] = sorted(found, key=lambda h: h["points"][:, 0].mean())
                break
    return plates


def spell_hands(plates: dict) -> dict[str, list]:
    """Arms for each letter and number. The movements follow the book's number pages."""

    def shape(name: str, which: int | None = None) -> np.ndarray:
        hands = plates[name]
        hand = hands[which] if which is not None else max(hands, key=lambda h: h["score"])
        return (hand["points"] - hand["points"][PALM].mean(0)) / hand["size"]

    def arm(hand: np.ndarray, move=None, end=None, flags=0) -> list:
        palm, size = np.array([-100, -22]), 36
        towards = hand[0, :2] / max(np.hypot(*hand[0, :2]), 0.1)
        elbow = palm + hand[0, :2] * size + (towards * 0.55 + [-0.0675, 0.3825]) * 105
        moved = np.array(move, float) if move is not None else None
        return [store("R", palm, size, hand, elbow, moved, end, flags)]

    def arc(dx: float, dy: float, rise: float) -> list:
        return [(dx * t, dy * t - rise * np.sin(np.pi * t)) for t in np.linspace(0, 1, 7)]

    one, zero = shape("1"), shape("O")
    out = {c: arm(shape(c)) for c in "ABCDEFGHIKLMNOPQRSTUVWXY123456789"}
    out["J"] = arm(shape("J"), [(0, 0), (0, 14), (0, 28), (-3, 40), (-12, 48), (-22, 46), (-28, 36)])
    out["Z"] = arm(shape("D"), [(0, 0), (16, 0), (32, 0), (16, 18), (0, 36), (16, 36), (32, 36)])
    out["0"] = arm(zero)
    out["10"] = arm(shape("10"), np.c_[np.linspace(-9, 9, 7), np.zeros(7)], flags=BACK_AND_FORTH)
    for name in ("11", "12", "20"):
        out[name] = arm(shape(name), flags=REPEAT)
    for name in ("13", "14", "15", "16", "17", "18", "19", "21", "40"):
        out[name] = arm(shape(name), flags=WIGGLE)
    out["22"] = arm(shape("2"), arc(-48, 0, 10))
    for value in range(23, 30):
        out[str(value)] = arm(shape(str(value), -1), arc(-52, -8, 14), shape(str(value), 0))
    out["30"] = arm(shape("30"), end=zero)
    for name in ("50", "60", "70", "80", "90"):
        out[name] = arm(shape(name, -1), arc(-46, 6, 0), zero)
    out["100"] = arm(one, arc(40, 32, 0), shape("C"))
    out["1000"] = arm(one, arc(44, 34, 8))
    return out


# ── Everything ───────────────────────────────────────────────────────────────


def read_bodies(signs: list[dict]) -> dict[str, np.ndarray]:
    from ultralytics import YOLO

    model = YOLO("yolo11n-pose.pt")
    bodies = {}
    for i in range(0, len(signs), 32):
        batch = signs[i : i + 32]
        photos = [load(s["image"]) for s in batch]
        for sign, found in zip(batch, model(photos, verbose=False, imgsz=416, conf=0.2)):
            if len(found.boxes):
                areas = found.boxes.xywh[:, 2] * found.boxes.xywh[:, 3]
                bodies[sign["slug"]] = found.keypoints.data[int(areas.argmax())].numpy()
            else:
                bodies[sign["slug"]] = np.zeros((17, 3))
    return bodies


def main() -> None:
    signs = json.loads((DICTIONARY / "index.json").read_text(encoding="utf-8"))
    with Pool(4, start_worker) as pool:
        photos = {slug: rest for slug, *rest in pool.imap_unordered(read_photo, signs, 8)}
        plates = pool.apply(read_plates)
    bodies = read_bodies(signs)

    stored, extras = [], {}
    for sign in signs:
        hands, arrows = photos[sign["slug"]]
        arms, faded = read_sign(sign, bodies[sign["slug"]], hands, arrows, plates)
        if arms:
            stored.append([sign["slug"], arms])
        height, width = load(sign["image"]).shape[:2]
        extras[sign["slug"]] = {
            "hands": [(points / [width, height]).round(4).tolist() for points in faded],
            "arrows": [(a["path"] / [width, height]).round(4).tolist() for a in arrows],
        }
    data = {"signs": stored, "hands": spell_hands(plates)}
    OUT.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
    print(f"Read {len(stored)} of {len(signs)} photos and {len(data['hands'])} letters and numbers")
    if len(sys.argv) > 1:
        Path(sys.argv[1]).write_text(json.dumps(extras), encoding="utf-8")


if __name__ == "__main__":
    main()
