from __future__ import annotations

import math
from typing import Any, Dict, List, Optional, Tuple

from backend.services.detection_service import VEHICLE_CLASSES


class ProximityMonitor:
    """
    Image-space pedestrian/vehicle proximity estimator.

    All distances are approximate visual measurements calculated in pixel space
    and normalized against the video frame diagonal. They are NOT physical
    distances in metres and must not be used to claim collision safety.
    """

    def __init__(self, proximity_threshold_ratio: float = 0.22, cooldown_sec: float = 2.0) -> None:
        self.proximity_threshold_ratio = proximity_threshold_ratio
        self.cooldown_sec = cooldown_sec
        self._last_pair_event: Dict[Tuple[Optional[int], Optional[int]], float] = {}

    def evaluate_frame(
        self,
        detections: List[Dict[str, Any]],
        frame_width: int,
        frame_height: int,
        frame_index: int,
        timestamp_sec: float,
    ) -> List[Dict[str, Any]]:
        diag = math.hypot(max(frame_width, 1), max(frame_height, 1))
        pedestrians = [d for d in detections if d["class_name"] == "Person"]
        vehicles = [d for d in detections if d["class_name"] in VEHICLE_CLASSES]

        events: List[Dict[str, Any]] = []
        for ped in pedestrians:
            px, py = ped["center"]
            for veh in vehicles:
                vx, vy = veh["center"]
                distance_px = math.hypot(px - vx, py - vy)
                norm_dist = distance_px / diag

                if norm_dist > self.proximity_threshold_ratio:
                    continue

                pair_key = (ped.get("tracking_id"), veh.get("tracking_id"))
                last_ts = self._last_pair_event.get(pair_key, -9999.0)
                if timestamp_sec - last_ts < self.cooldown_sec:
                    continue
                self._last_pair_event[pair_key] = timestamp_sec

                if norm_dist <= self.proximity_threshold_ratio * 0.55:
                    severity = "high"
                elif norm_dist <= self.proximity_threshold_ratio * 0.8:
                    severity = "medium"
                else:
                    severity = "low"

                events.append(
                    {
                        "frame_index": frame_index,
                        "timestamp_sec": round(timestamp_sec, 2),
                        "category": "Proximity concern",
                        "severity": severity,
                        "objects": ["Person", veh["class_name"]],
                        "pedestrian_track_id": ped.get("tracking_id"),
                        "vehicle_track_id": veh.get("tracking_id"),
                        "tracking_id": (
                            f"P#{ped.get('tracking_id')} / V#{veh.get('tracking_id')}"
                            if ped.get("tracking_id") is not None or veh.get("tracking_id") is not None
                            else None
                        ),
                        "pedestrian_center": [px, py],
                        "vehicle_center": [vx, vy],
                        "distance_px": round(distance_px, 1),
                        "normalized_distance": round(norm_dist, 4),
                        "note": "Approximate image-space distance (not physical distance in metres).",
                    }
                )
        return events
