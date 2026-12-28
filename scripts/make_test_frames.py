"""Make camera-like test pictures from the dictionary photos with OpenCV.

Each photo is placed in a wide frame at another size, tilt and lens angle, with
different light, blur and noise. sign_photos.mjs then checks how often the
camera code finds the right sign in them.

Usage: python scripts/make_test_frames.py <folder> [every]
       node scripts/sign_photos.mjs check <folder>
Needs opencv-python and numpy. `every` takes one photo in that many (default 5).
"""

import json
import sys
from pathlib import Path

import cv2
import numpy as np

PUBLIC = Path(__file__).resolve().parent.parent / "public"
WIDTH, HEIGHT = 960, 540
WALL = (190, 195, 200)


def make_frame(sign: dict, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    scan = cv2.imread(str(PUBLIC / sign["image"].lstrip("/")))
    height, width = scan.shape[:2]
    x, y, w, h = sign["frame"]
    photo = scan[int(y * height) : int((y + h) * height), int(x * width) : int((x + w) * width)]
    height, width = photo.shape[:2]

    # From a person who fills the frame to one about two metres away.
    scale = HEIGHT / height * rng.uniform(0.45, 1.0)
    angle = np.deg2rad(rng.uniform(-8, 8))
    turn = np.array([[np.cos(angle), np.sin(angle)], [-np.sin(angle), np.cos(angle)]])
    corners = np.float32([[0, 0], [width, 0], [width, height], [0, height]])
    centre = [WIDTH / 2 + rng.uniform(-120, 120), HEIGHT - scale * height / 2]
    placed = (corners - [width / 2, height / 2]) * scale @ turn + centre
    placed += rng.uniform(-0.04, 0.04, (4, 2)) * scale * height
    matrix = cv2.getPerspectiveTransform(corners, np.float32(placed))
    frame = cv2.warpPerspective(photo, matrix, (WIDTH, HEIGHT), borderValue=WALL)

    light = (frame / 255.0) ** rng.uniform(0.7, 1.8) * rng.uniform(0.65, 1.1)
    frame = cv2.GaussianBlur(np.clip(light, 0, 1) * 255, (0, 0), rng.uniform(0.4, 1.4))
    return np.clip(frame + rng.normal(0, 5, frame.shape), 0, 255).astype(np.uint8)


def main() -> None:
    out = Path(sys.argv[1])
    every = int(sys.argv[2]) if len(sys.argv) > 2 else 5
    out.mkdir(parents=True, exist_ok=True)
    signs = json.loads((PUBLIC / "data/dictionary/index.json").read_text(encoding="utf-8"))
    for seed, sign in list(enumerate(signs))[::every]:
        cv2.imwrite(str(out / f"{sign['slug']}.jpg"), make_frame(sign, seed))


if __name__ == "__main__":
    main()
