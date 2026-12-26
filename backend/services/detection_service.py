from __future__ import annotations

import os
from typing import Any, Dict, List, Optional

# COCO class IDs supported by PedSafely
COCO_TARGET_CLASSES: Dict[int, str] = {
    0: "Person",
    1: "Bicycle",
    2: "Car",
    3: "Motorcycle",
    5: "Bus",
    7: "Truck",
}

VEHICLE_CLASSES = {"Bicycle", "Car", "Motorcycle", "Bus", "Truck"}


class YOLODetectionService:
    """
    Pretrained Ultralytics YOLO COCO object detector.

    Note: This uses standard pretrained COCO weights unless separately fine-tuned
    on suitably labelled traffic data. Do not claim it was trained on INDRA.
    """

    def __init__(self, weights_path: Optional[str] = None) -> None:
        self.weights_path = weights_path or os.getenv("YOLO_WEIGHTS", "yolov8n.pt")
        self.model: Any = None
        self.available: bool = False
        self.error: Optional[str] = None
        self._load()

    def _load(self) -> None:
        try:
            from ultralytics import YOLO  # type: ignore

            self.model = YOLO(self.weights_path)
            self.available = True
            self.error = None
        except Exception as exc:
            self.available = False
            self.model = None
            self.error = f"YOLO detector failed to load ({self.weights_path}): {exc}"

    def detect_and_track_frame(
        self,
        frame: Any,
        frame_index: int,
        timestamp_sec: float,
        confidence_threshold: float = 0.45,
        enable_tracking: bool = True,
    ) -> List[Dict[str, Any]]:
        if not self.available or self.model is None:
            return []

        target_ids = list(COCO_TARGET_CLASSES.keys())
        if enable_tracking:
            results = self.model.track(
                frame,
                persist=True,
                tracker="bytetrack.yaml",
                classes=target_ids,
                conf=confidence_threshold,
                verbose=False,
            )
        else:
            results = self.model.predict(
                frame,
                classes=target_ids,
                conf=confidence_threshold,
                verbose=False,
            )

        detections: List[Dict[str, Any]] = []
        if not results:
            return detections

        boxes = results[0].boxes
        if boxes is None or len(boxes) == 0:
            return detections

        xyxy_list = boxes.xyxy.cpu().tolist()
        conf_list = boxes.conf.cpu().tolist()
        cls_list = boxes.cls.cpu().tolist()
        id_list = boxes.id.int().cpu().tolist() if (enable_tracking and boxes.id is not None) else [None] * len(xyxy_list)

        for xyxy, conf, cls_id, track_id in zip(xyxy_list, conf_list, cls_list, id_list):
            label = COCO_TARGET_CLASSES.get(int(cls_id))
            if not label:
                continue
            x1, y1, x2, y2 = [round(float(v), 1) for v in xyxy]
            cx = round((x1 + x2) / 2.0, 1)
            cy = round((y1 + y2) / 2.0, 1)
            detections.append(
                {
                    "frame_index": frame_index,
                    "timestamp_sec": round(timestamp_sec, 2),
                    "class_name": label,
                    "confidence": round(float(conf), 3),
                    "tracking_id": int(track_id) if track_id is not None else None,
                    "bbox": [x1, y1, x2, y2],
                    "center": [cx, cy],
                }
            )
        return detections
