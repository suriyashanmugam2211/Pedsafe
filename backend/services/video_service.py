from __future__ import annotations

from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from backend.services.detection_service import VEHICLE_CLASSES, YOLODetectionService
from backend.services.feature_extraction import extract_traffic_features
from backend.services.ml_service import PedSafelyMLService
from backend.services.tracking_service import ProximityMonitor

ROOT_DIR = Path(__file__).resolve().parents[2]
PROCESSED_DIR = ROOT_DIR / "processed"
PROCESSED_DIR.mkdir(parents=True, exist_ok=True)


def process_video_file(
    job_id: str,
    input_path: Path,
    detector: YOLODetectionService,
    ml_service: PedSafelyMLService,
    confidence_threshold: float = 0.45,
    proximity_threshold: float = 0.22,
    enable_tracking: bool = True,
    frame_stride: int = 3,
    progress_cb: Optional[Callable[[int, str], None]] = None,
) -> Dict[str, Any]:
    """
    Process a traffic video using OpenCV + pretrained Ultralytics YOLO + ByteTrack.
    Computes approximate image-space proximity events and constructs the exact
    8-feature vector structure (without fabricating unavailable speed/direction values).
    """
    import cv2  # type: ignore

    cap = cv2.VideoCapture(str(input_path))
    if not cap.isOpened():
        raise RuntimeError(f"OpenCV could not open video file: {input_path.name}")

    fps = float(cap.get(cv2.CAP_PROP_FPS) or 25.0)
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)

    processed_filename = f"{job_id}_yolo.mp4"
    output_path = PROCESSED_DIR / processed_filename
    fourcc = cv2.VideoWriter_fourcc(*"mp4v")
    writer = cv2.VideoWriter(str(output_path), fourcc, fps, (width, height))

    proximity_monitor = ProximityMonitor(proximity_threshold_ratio=proximity_threshold, cooldown_sec=2.0)

    category_counts: Dict[str, int] = {}
    unique_track_ids: Dict[str, set] = {}
    timeline: List[Dict[str, Any]] = []
    all_detections: List[Dict[str, Any]] = []
    all_proximity_events: List[Dict[str, Any]] = []

    frame_index = 0
    frames_analyzed = 0
    last_frame_dets: List[Dict[str, Any]] = []

    try:
        while True:
            ret, frame = cap.read()
            if not ret:
                break

            timestamp_sec = frame_index / max(fps, 1.0)
            if frame_index % max(frame_stride, 1) == 0 and detector.available:
                dets = detector.detect_and_track_frame(
                    frame=frame,
                    frame_index=frame_index,
                    timestamp_sec=timestamp_sec,
                    confidence_threshold=confidence_threshold,
                    enable_tracking=enable_tracking,
                )
                last_frame_dets = dets
                frames_analyzed += 1

                frame_veh = 0
                frame_ped = 0
                for d in dets:
                    cls_name = d["class_name"]
                    if cls_name == "Person":
                        frame_ped += 1
                    elif cls_name in VEHICLE_CLASSES:
                        frame_veh += 1

                    tid = d.get("tracking_id")
                    if tid is not None:
                        unique_track_ids.setdefault(cls_name, set()).add(tid)
                    else:
                        category_counts[cls_name] = category_counts.get(cls_name, 0) + 1

                if len(all_detections) < 600:
                    all_detections.extend(dets)

                prox_events = proximity_monitor.evaluate_frame(
                    detections=dets,
                    frame_width=width,
                    frame_height=height,
                    frame_index=frame_index,
                    timestamp_sec=timestamp_sec,
                )
                all_proximity_events.extend(prox_events)

                if frames_analyzed <= 120:
                    timeline.append(
                        {
                            "timestamp_sec": round(timestamp_sec, 2),
                            "vehicles": frame_veh,
                            "pedestrians": frame_ped,
                            "proximity_events": len(prox_events),
                        }
                    )

                if progress_cb and total_frames > 0:
                    pct = min(96, int((frame_index / total_frames) * 100))
                    progress_cb(pct, f"Analyzing frame {frame_index}/{total_frames}…")

            # Draw bounding boxes and tracking IDs onto output video frame
            for d in last_frame_dets:
                x1, y1, x2, y2 = [int(v) for v in d["bbox"]]
                is_person = d["class_name"] == "Person"
                color = (34, 211, 238) if is_person else (59, 130, 246)
                cv2.rectangle(frame, (x1, y1), (x2, y2), color, 2)
                tid_str = f" #{d['tracking_id']}" if d.get("tracking_id") is not None else ""
                label_text = f"{d['class_name']}{tid_str} {d['confidence']:.2f}"
                cv2.putText(
                    frame,
                    label_text,
                    (x1, max(18, y1 - 6)),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.5,
                    color,
                    2,
                    cv2.LINE_AA,
                )

            writer.write(frame)
            frame_index += 1
    finally:
        cap.release()
        writer.release()

    # Prefer unique ByteTrack IDs when available; otherwise fall back to cumulative detections
    final_category_counts: Dict[str, int] = {}
    for cls_name in set(list(unique_track_ids.keys()) + list(category_counts.keys())):
        final_category_counts[cls_name] = (
            len(unique_track_ids[cls_name]) if cls_name in unique_track_ids else category_counts[cls_name]
        )

    pedestrian_count = final_category_counts.get("Person", 0)
    vehicle_count = sum(cnt for cls, cnt in final_category_counts.items() if cls in VEHICLE_CLASSES)

    # IMPORTANT: Physical vehicle speed & heading angle are NOT fabricated from uncalibrated video.
    feature_result = extract_traffic_features(
        vehicle_count=vehicle_count if detector.available else None,
        speeds=None,
        directions=None,
    )

    model_prediction = ml_service.predict(feature_result["features"])

    return {
        "job_id": job_id,
        "processed_filename": processed_filename,
        "width": width,
        "height": height,
        "fps": round(fps, 2),
        "total_frames": total_frames,
        "frames_analyzed": frames_analyzed,
        "vehicle_count": vehicle_count,
        "pedestrian_count": pedestrian_count,
        "alert_count": len(all_proximity_events),
        "category_counts": final_category_counts,
        "timeline": timeline,
        "detections": all_detections,
        "proximity_events": all_proximity_events,
        "feature_vector": feature_result,
        "model_prediction": model_prediction,
        "detector_note": (
            "Pretrained Ultralytics YOLO COCO detector with ByteTrack tracking. "
            "Not trained on the INDRA dataset."
        ),
    }
