from __future__ import annotations

import json
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Dict

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from backend.database.db import get_conn, get_settings, init_db, log_event, now_iso, update_settings
from backend.models.schemas import (
    FeatureVectorRequest,
    ProcessVideoRequest,
    SettingsUpdateRequest,
    VoiceRequest,
)
from backend.services.detection_service import YOLODetectionService
from backend.services.ml_service import PedSafelyMLService
from backend.services.sarvam_voice_service import AUDIO_DIR, SarvamVoiceService
from backend.services.video_service import PROCESSED_DIR, process_video_file

ROOT_DIR = Path(__file__).resolve().parents[1]
UPLOADS_DIR = ROOT_DIR / "uploads"
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_EXTENSIONS = {".mp4", ".webm", ".mov", ".avi", ".mkv"}

init_db()
ml_service = PedSafelyMLService()
detector_service = YOLODetectionService()
voice_service = SarvamVoiceService()
executor = ThreadPoolExecutor(max_workers=2)

# In-memory job state backed by SQLite
JOBS_STATE: Dict[str, Dict[str, Any]] = {}

app = FastAPI(
    title="PedSafely Python AI Backend",
    description=(
        "Experimental traffic monitoring backend using OpenCV, pretrained Ultralytics YOLO, "
        "ByteTrack tracking, Joblib Random Forest inference, and Sarvam AI Bulbul TTS."
    ),
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:3000", "http://localhost:3000"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "service": "PedSafely FastAPI Backend",
        "yolo_available": detector_service.available,
        "yolo_error": detector_service.error,
        "model_available": ml_service.loaded,
        "model_error": ml_service.error,
        "sarvam_api_configured": voice_service.is_configured(),
        "timestamp": now_iso(),
    }


@app.get("/api/model/status")
def model_status() -> Dict[str, Any]:
    return ml_service.status()


@app.post("/api/model/predict")
def model_predict(payload: FeatureVectorRequest) -> Dict[str, Any]:
    res = ml_service.predict(payload.model_dump())
    if not res.get("available"):
        raise HTTPException(status_code=503 if res.get("status") == "unavailable" else 422, detail=res)
    return res


@app.post("/api/video/upload")
async def upload_video(file: UploadFile = File(...)) -> Dict[str, Any]:
    ext = Path(file.filename or "video.mp4").suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported video format '{ext}'. Allowed: MP4, WebM, MOV, AVI, MKV.",
        )

    job_id = f"PY-{uuid.uuid4().hex[:8].upper()}"
    safe_filename = f"{job_id}{ext}"
    dest = UPLOADS_DIR / safe_filename
    data = await file.read()
    dest.write_bytes(data)

    JOBS_STATE[job_id] = {
        "job_id": job_id,
        "filename": safe_filename,
        "original_name": file.filename,
        "status": "uploaded",
        "progress": 0,
        "message": "Video uploaded and ready for YOLO processing.",
        "result": None,
        "error": None,
    }
    log_event("python_video_uploaded", {"job_id": job_id, "filename": file.filename})
    return JOBS_STATE[job_id]


def _run_job(req: ProcessVideoRequest) -> None:
    state = JOBS_STATE.get(req.job_id)
    if not state:
        return
    input_path = UPLOADS_DIR / state["filename"]
    state["status"] = "processing"
    state["message"] = "Initializing OpenCV + YOLO pipeline…"

    def on_progress(pct: int, msg: str) -> None:
        state["progress"] = pct
        state["message"] = msg

    try:
        result = process_video_file(
            job_id=req.job_id,
            input_path=input_path,
            detector=detector_service,
            ml_service=ml_service,
            confidence_threshold=req.confidence_threshold,
            proximity_threshold=req.proximity_threshold,
            enable_tracking=req.enable_tracking,
            frame_stride=req.frame_stride,
            progress_cb=on_progress,
        )
        state["status"] = "completed"
        state["progress"] = 100
        state["message"] = "Processing completed."
        state["result"] = result
        log_event("python_video_completed", {"job_id": req.job_id, "vehicles": result["vehicle_count"], "pedestrians": result["pedestrian_count"]})
    except Exception as exc:
        state["status"] = "failed"
        state["error"] = str(exc)
        state["message"] = "Video processing failed."
        log_event("python_video_failed", {"job_id": req.job_id, "error": str(exc)})


@app.post("/api/video/process")
def process_video(req: ProcessVideoRequest) -> Dict[str, Any]:
    if req.job_id not in JOBS_STATE:
        raise HTTPException(status_code=404, detail=f"Job '{req.job_id}' not found.")
    JOBS_STATE[req.job_id]["status"] = "queued"
    executor.submit(_run_job, req)
    return {"job_id": req.job_id, "status": "queued"}


@app.get("/api/video/status/{job_id}")
def video_status(job_id: str) -> Dict[str, Any]:
    state = JOBS_STATE.get(job_id)
    if not state:
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found.")
    return {
        "job_id": job_id,
        "status": state["status"],
        "progress": state["progress"],
        "message": state["message"],
        "error": state["error"],
    }


@app.get("/api/video/result/{job_id}")
def video_result(job_id: str) -> Dict[str, Any]:
    state = JOBS_STATE.get(job_id)
    if not state:
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found.")
    if state["status"] != "completed" or state["result"] is None:
        raise HTTPException(status_code=409, detail="Video processing has not completed yet.")
    return state["result"]


@app.post("/api/voice/generate")
async def voice_generate(req: VoiceRequest) -> Dict[str, Any]:
    cfg = get_settings()
    if not cfg.get("voice_enabled", True):
        raise HTTPException(status_code=409, detail="Voice alerts are disabled in settings.")
    res = await voice_service.generate_speech(
        text=req.message,
        language=req.language,
        model=str(cfg.get("sarvam_model", "bulbul:v4-flash")),
        speaker=str(cfg.get("sarvam_speaker_ta" if req.language == "ta-IN" else "sarvam_speaker_en")),
        cooldown_seconds=int(cfg.get("cooldown_seconds", 8)),
        skip_cooldown=False,
    )
    if not res.get("ok"):
        raise HTTPException(status_code=503 if res.get("status") == "unavailable" else 502, detail=res)
    return res


@app.post("/api/voice/test")
async def voice_test(req: VoiceRequest) -> Dict[str, Any]:
    cfg = get_settings()
    res = await voice_service.generate_speech(
        text=req.message,
        language=req.language,
        model=str(cfg.get("sarvam_model", "bulbul:v4-flash")),
        speaker=str(cfg.get("sarvam_speaker_ta" if req.language == "ta-IN" else "sarvam_speaker_en")),
        cooldown_seconds=0,
        skip_cooldown=True,
    )
    if not res.get("ok"):
        raise HTTPException(status_code=503 if res.get("status") == "unavailable" else 502, detail=res)
    return res


@app.get("/api/voice/audio/{filename}")
def voice_audio(filename: str) -> FileResponse:
    safe_name = Path(filename).name
    target = (AUDIO_DIR / safe_name).resolve()
    if not str(target).startswith(str(AUDIO_DIR.resolve()) + "/") or not target.exists():
        raise HTTPException(status_code=404, detail="Audio file not found.")
    return FileResponse(path=str(target), media_type="audio/wav", filename=safe_name)


@app.get("/api/alerts")
def get_alerts() -> Dict[str, Any]:
    conn = get_conn()
    try:
        rows = conn.execute("SELECT * FROM alerts ORDER BY timestamp DESC LIMIT 200").fetchall()
        alerts = [dict(r) for r in rows]
        for a in alerts:
            try:
                a["detected_objects"] = json.loads(a.get("detected_objects_json") or "[]")
            except json.JSONDecodeError:
                a["detected_objects"] = []
        return {"alerts": alerts, "total": len(alerts)}
    finally:
        conn.close()


@app.get("/api/analytics")
def get_analytics() -> Dict[str, Any]:
    conn = get_conn()
    try:
        jobs = conn.execute("SELECT * FROM video_jobs").fetchall()
        alerts = conn.execute("SELECT * FROM alerts").fetchall()
        return {
            "total_vehicles": sum(int(j["vehicle_count"] or 0) for j in jobs),
            "total_pedestrians": sum(int(j["pedestrian_count"] or 0) for j in jobs),
            "total_alerts": len(alerts),
            "processed_videos": sum(1 for j in jobs if j["status"] == "completed"),
        }
    finally:
        conn.close()


@app.get("/api/settings")
def api_get_settings() -> Dict[str, Any]:
    return {"settings": get_settings()}


@app.post("/api/settings")
def api_update_settings(req: SettingsUpdateRequest) -> Dict[str, Any]:
    updated = update_settings(req.model_dump(exclude_none=True))
    return {"settings": updated, "saved": True}
