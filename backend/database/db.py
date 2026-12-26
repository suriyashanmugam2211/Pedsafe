from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

ROOT_DIR = Path(__file__).resolve().parents[2]
LOGS_DIR = ROOT_DIR / "logs"
LOGS_DIR.mkdir(parents=True, exist_ok=True)

DB_PATH = LOGS_DIR / "pedsafely.sqlite"
EVENT_LOG_PATH = LOGS_DIR / "events.jsonl"

DEFAULT_SETTINGS: Dict[str, Any] = {
    "language": "en-IN",
    "voice_enabled": True,
    "cooldown_seconds": 8,
    "confidence_threshold": 0.45,
    "proximity_threshold": 0.22,
    "max_upload_mb": 100,
    "frame_stride": 3,
    "enable_tracking": True,
    "sarvam_model": "bulbul:v4-flash",
    "sarvam_speaker_ta": "thenmozhi_ta_customer",
    "sarvam_speaker_en": "shubh_enhi_ads",
}


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    conn = get_conn()
    try:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS video_jobs (
                id TEXT PRIMARY KEY,
                filename TEXT NOT NULL,
                original_name TEXT NOT NULL,
                file_size INTEGER NOT NULL,
                mime_type TEXT NOT NULL,
                status TEXT NOT NULL,
                progress INTEGER NOT NULL DEFAULT 0,
                status_message TEXT,
                error_message TEXT,
                processor_backend TEXT NOT NULL,
                duration_sec REAL,
                width INTEGER,
                height INTEGER,
                fps REAL,
                codec TEXT,
                frame_count INTEGER,
                frames_analyzed INTEGER DEFAULT 0,
                processed_filename TEXT,
                thumbnail_filename TEXT,
                vehicle_count INTEGER DEFAULT 0,
                pedestrian_count INTEGER DEFAULT 0,
                alert_count INTEGER DEFAULT 0,
                category_counts_json TEXT DEFAULT '{}',
                timeline_json TEXT DEFAULT '[]',
                detections_json TEXT DEFAULT '[]',
                proximity_events_json TEXT DEFAULT '[]',
                motion_profile_json TEXT DEFAULT '[]',
                keyframes_json TEXT DEFAULT '[]',
                model_prediction_json TEXT,
                feature_vector_json TEXT,
                created_at TEXT NOT NULL,
                completed_at TEXT
            );
            CREATE TABLE IF NOT EXISTS alerts (
                id TEXT PRIMARY KEY,
                job_id TEXT,
                timestamp TEXT NOT NULL,
                category TEXT NOT NULL,
                severity TEXT NOT NULL,
                detected_objects_json TEXT DEFAULT '[]',
                proximity_px REAL,
                proximity_ratio REAL,
                proximity_label TEXT,
                tracking_id TEXT,
                model_classification TEXT,
                voice_language TEXT,
                voice_status TEXT NOT NULL DEFAULT 'not_requested',
                voice_message TEXT,
                audio_filename TEXT,
                notes TEXT
            );
            CREATE TABLE IF NOT EXISTS voice_history (
                id TEXT PRIMARY KEY,
                alert_id TEXT,
                language TEXT NOT NULL,
                message TEXT NOT NULL,
                provider TEXT NOT NULL,
                model TEXT,
                speaker TEXT,
                status TEXT NOT NULL,
                error_message TEXT,
                audio_filename TEXT,
                created_at TEXT NOT NULL
            );
            """
        )
        conn.commit()
    finally:
        conn.close()


def log_event(event_type: str, payload: Dict[str, Any]) -> None:
    entry = {
        "id": str(uuid.uuid4()),
        "timestamp": now_iso(),
        "event_type": event_type,
        **payload,
    }
    try:
        with EVENT_LOG_PATH.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(entry) + "\n")
    except OSError:
        pass


def get_settings() -> Dict[str, Any]:
    conn = get_conn()
    try:
        rows = conn.execute("SELECT key, value FROM settings").fetchall()
        merged = dict(DEFAULT_SETTINGS)
        for row in rows:
            try:
                merged[row["key"]] = json.loads(row["value"])
            except json.JSONDecodeError:
                merged[row["key"]] = row["value"]
        return merged
    finally:
        conn.close()


def update_settings(updates: Dict[str, Any]) -> Dict[str, Any]:
    ts = now_iso()
    conn = get_conn()
    try:
        for key, value in updates.items():
            if key not in DEFAULT_SETTINGS or value is None:
                continue
            conn.execute(
                """
                INSERT INTO settings (key, value, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
                """,
                (key, json.dumps(value), ts),
            )
        conn.commit()
    finally:
        conn.close()
    log_event("settings_updated", {"keys": list(updates.keys())})
    return get_settings()
