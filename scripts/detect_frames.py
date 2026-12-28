"""Find the photo inside each scanned dictionary image.

Every scan is a square, black-framed photo floating somewhere on a wide white
strip. This records where the photo sits, as `frame: [x, y, w, h]` fractions of
the image, so the app can show the photo edge to edge without re-encoding it.

Usage: python scripts/detect_frames.py
"""

import json
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent / "public"
DATA = ROOT / "data" / "dictionary"
DARK = 110


def edge(lines: np.ndarray) -> int | None:
    """Index of the first row/column that is dark along most of its length."""
    hits = np.flatnonzero(lines > 0.6)
    return int(hits[0]) if hits.size else None


def find_frame(path: Path) -> list[float] | None:
    grey = np.asarray(Image.open(path).convert("L"))
    h, w = grey.shape
    dark = grey < DARK
    cols = dark.mean(axis=0)
    left = edge(cols)
    right_rev = edge(cols[::-1])
    if left is None or right_rev is None:
        return None
    right = w - 1 - right_rev
    if right - left < h * 0.5:
        return None
    rows = dark[:, left:right].mean(axis=1)
    top = edge(rows[: h // 3]) or 0
    # The photos are square. Trust that over the bottom line, because a forearm
    # lying across the picture looks just like a printed edge.
    bottom = min(top + (right - left), h - 1)
    bottom_line = edge(dark[bottom - 12 :, left:right].mean(axis=1))
    if bottom_line is not None:
        bottom = bottom - 12 + bottom_line
    # Step inside the printed frame line so the app can draw its own.
    inset = 5
    x, y = left + inset, top + inset
    bw, bh = right - inset - x, bottom - inset - y
    if bh < bw:  # Scan cut off at the bottom: trim the sides to stay square.
        x, bw = x + (bw - bh) // 2, bh
    box = (x, y, bw, bh)
    return [round(box[0] / w, 4), round(box[1] / h, 4), round(box[2] / w, 4), round(box[3] / h, 4)]


def main() -> None:
    index_path = DATA / "index.json"
    index = json.loads(index_path.read_text(encoding="utf-8"))
    missing = []
    for item in index:
        frame = find_frame(ROOT / item["image"].lstrip("/"))
        if frame:
            item["frame"] = frame
        else:
            item.pop("frame", None)
            missing.append(item["slug"])
    index_path.write_text(
        json.dumps(index, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    print(f"{len(index) - len(missing)} of {len(index)} framed; no frame found: {missing}")


if __name__ == "__main__":
    main()
