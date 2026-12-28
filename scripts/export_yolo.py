"""Make public/detector/yolo11n-pose.onnx, the model that finds the signer's body.

Exports Ultralytics YOLO11n (AGPL-3.0) at 416 x 416, then stores its weights in
half precision so visitors download half as much.

Usage: python scripts/export_yolo.py
Needs ultralytics, onnx and onnxslim. Downloads yolo11n-pose.pt if it is not here.
"""

from pathlib import Path

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper
from ultralytics import YOLO

OUT = Path(__file__).resolve().parent.parent / "public" / "detector" / "yolo11n-pose.onnx"


def main() -> None:
    model = onnx.load(YOLO("yolo11n-pose.pt").export(format="onnx", imgsz=416, opset=17))
    weights = model.graph.initializer
    casts = []
    for full in list(weights):
        if full.data_type != TensorProto.FLOAT or np.prod(full.dims) <= 64:
            continue
        half = numpy_helper.to_array(full).astype(np.float16)
        weights.remove(full)
        weights.append(numpy_helper.from_array(half, f"{full.name}_half"))
        casts.append(
            helper.make_node("Cast", [f"{full.name}_half"], [full.name], to=TensorProto.FLOAT)
        )
    for i, cast in enumerate(casts):
        model.graph.node.insert(i, cast)
    onnx.checker.check_model(model)
    onnx.save(model, OUT)
    print(f"Saved {OUT} ({OUT.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
