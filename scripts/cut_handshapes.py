"""Cut the hand photos out of the printed alphabet and number plates.

Writes one transparent WebP per letter and number to
public/data/dictionary/images/hands/, plus their sizes to src/data/hands.json.

Usage: python scripts/cut_handshapes.py   (needs pillow, numpy, scipy)
"""

import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
PLATES = ROOT / "public/data/dictionary/images/plates"
OUT = ROOT / "public/data/dictionary/images/hands"

# Plate -> rows of (top, bottom, y where the printed label starts, labels).
LAYOUT = {
    "alphabet": [
        (90, 380, 274, "ABCDE"),
        (380, 645, 545, "FGHIJ"),
        (645, 925, 820, "KLMNO"),
        (925, 1198, 1098, "PQRST"),
        (1198, 1480, 1370, "UVWXY"),
        (1510, 1750, 1676, "Z"),
    ],
    "numerals-1": [
        (60, 385, 290, ["0", "1", "2", "3"]),
        (425, 740, 649, ["4", "5", "6", "7"]),
        (780, 1120, 1004, ["8", "9", "10", "11"]),
        (1128, 1480, 1362, ["12", "13", "14", "15"]),
        (1484, 1840, 1718, ["16", "17", "18", "19"]),
    ],
    "numerals-2": [
        (75, 375, 334, ["20", "21", "22", "23"]),
        (420, 750, 673, ["24", "25", "26", "27"]),
        (760, 1080, 1011, ["28", "29", "30", "40"]),
        (1090, 1415, 1352, ["50", "60", "70", "80"]),
        (1425, 1780, 1709, ["90", "100", "1000"]),
    ],
}

# The hands for L, 8 and 40 touch their printed labels, so those are wiped by hand.
TOUCHING = {
    "alphabet": [(488, 821, 535, 885)],
    "numerals-1": [(250, 1000, 300, 1076)],
    "numerals-2": [(1243, 1006, 1292, 1078)],
}


def is_label(box, pixels, label_top: int) -> bool:
    """Printed letters and digits are small, grey-black and sit on one line."""
    ys, xs = box
    saturation = (pixels.max(1) - pixels.min(1)).mean()
    return (
        label_top - 5 <= ys.start <= label_top + 32
        and ys.stop - ys.start <= 85
        and xs.stop - xs.start <= 125
        and saturation <= 3
        and len(pixels) > 250
    )


def cut(plate: str, sizes: dict) -> None:
    rgb = np.asarray(Image.open(PLATES / f"{plate}.webp").convert("RGB")).astype(float)
    for x0, y0, x1, y1 in TOUCHING.get(plate, []):
        rgb[y0:y1, x0:x1] = 255
    labelled, _ = ndimage.label(rgb.min(2) < 215, np.ones((3, 3)))
    boxes = ndimage.find_objects(labelled)

    for top, bottom, label_top, names in LAYOUT[plate]:
        glyphs, shapes = [], []
        for i, box in enumerate(boxes, start=1):
            cy = (box[0].start + box[0].stop) / 2
            if not top <= cy < bottom:
                continue
            own = labelled[box] == i
            if own.sum() < 40:
                continue
            target = glyphs if is_label(box, rgb[box][own], label_top) else shapes
            target.append((box[1].start, box[1].stop, i, box))

        for x0, y0, x1, _y1 in TOUCHING.get(plate, []):
            if top <= y0 < bottom:
                glyphs.append((x0, x1))

        # The right edge of each printed label closes its cell.
        glyphs.sort()
        ends = []
        for start, stop, *_ in glyphs:
            if ends and start - ends[-1] < 40:
                ends[-1] = stop
            else:
                ends.append(stop)
        # "1 MILLION" shares the last row and has no hand of its own here.
        assert len(ends) >= len(names), (plate, names, ends)

        for col, name in enumerate(names):
            left = ends[col - 1] if col else 0
            mine = [s for s in shapes if left <= (s[0] + s[1]) / 2 < ends[col]]
            band = labelled[top:bottom]
            keep = np.isin(band, [s[2] for s in mine])
            # Take in the soft wrist fade around each shape, never the labels.
            grown = ndimage.distance_transform_edt(~keep) <= 26
            other = (band > 0) & ~keep
            grown &= ndimage.distance_transform_edt(~other) > 3

            photo = rgb[top:bottom]
            low = photo.min(2)
            solid = np.clip((249 - low) / 55, 0, 1)
            # Wrists fade to white on the page. Treat that white as transparency.
            fade = np.clip((252 - low) / 140, 0, 1)
            weight = np.zeros_like(low)
            for _, _, _, (sy, sx) in mine:
                if sy.stop - sy.start < 120:
                    continue
                y1 = sy.stop - top
                if name == "Q":  # The only wrist that enters from the left.
                    ramp = np.clip((sx.start + 85 - np.arange(low.shape[1])) / 30, 0, 1)
                    weight = np.maximum(weight, ramp[None, :])
                    continue
                ramp = np.clip((np.arange(low.shape[0]) - (y1 - 75)) / 30, 0, 1)
                x = np.s_[max(sx.start - 26, 0) : sx.stop + 26]
                weight[:, x] = np.maximum(weight[:, x], ramp[:, None])
            alpha = (solid * (1 - weight) + fade * weight) * grown
            ys, xs = np.where(alpha > 0.06)
            window = np.s_[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
            a = alpha[window][..., None]
            colour = np.where(a > 0, (photo[window] - 255 * (1 - a)) / np.maximum(a, 1e-3), 0)
            out = np.dstack([np.clip(colour, 0, 255), a[..., 0] * 255]).astype(np.uint8)
            image = Image.fromarray(out, "RGBA")
            image.save(OUT / f"{name.lower()}.webp", quality=84, method=6)
            sizes[name] = [image.width, image.height]


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    sizes: dict = {}
    for plate in LAYOUT:
        cut(plate, sizes)
    data = ROOT / "src/data"
    data.mkdir(exist_ok=True)
    (data / "hands.json").write_text(json.dumps(sizes) + "\n", encoding="utf-8")
    print(f"{len(sizes)} handshapes written to {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
