from __future__ import annotations

from typing import Dict, List, Literal, Optional
from pydantic import BaseModel, Field


class FeatureVectorRequest(BaseModel):
    vehicle_count: Optional[float] = None
    avg_speed: Optional[float] = None
    max_speed: Optional[float] = None
    min_speed: Optional[float] = None
    avg_direction: Optional[float] = None
    direction_negative: Optional[float] = None
    direction_positive: Optional[float] = None
    direction_unknown: Optional[float] = None


class ProcessVideoRequest(BaseModel):
    job_id: str
    confidence_threshold: float = Field(default=0.45, ge=0.1, le=0.95)
    proximity_threshold: float = Field(default=0.22, ge=0.05, le=0.8)
    enable_tracking: bool = True
    frame_stride: int = Field(default=3, ge=1, le=30)


class VoiceRequest(BaseModel):
    message: Optional[str] = Field(default=None, max_length=500)
    language: Literal["ta-IN", "en-IN"] = "en-IN"
    alert_id: Optional[str] = None


class SettingsUpdateRequest(BaseModel):
    language: Optional[Literal["ta-IN", "en-IN"]] = None
    voice_enabled: Optional[bool] = None
    cooldown_seconds: Optional[int] = Field(default=None, ge=0, le=120)
    confidence_threshold: Optional[float] = Field(default=None, ge=0.1, le=0.95)
    proximity_threshold: Optional[float] = Field(default=None, ge=0.05, le=0.8)
    max_upload_mb: Optional[int] = Field(default=None, ge=10, le=200)
    frame_stride: Optional[int] = Field(default=None, ge=1, le=30)
    enable_tracking: Optional[bool] = None
    sarvam_model: Optional[Literal["bulbul:v4-flash", "bulbul:v3"]] = None
    sarvam_speaker_ta: Optional[str] = None
    sarvam_speaker_en: Optional[str] = None


class DetectionBox(BaseModel):
    frame_index: int
    timestamp_sec: float
    class_name: str
    confidence: float
    tracking_id: Optional[int] = None
    bbox: List[float]  # [x1, y1, x2, y2] in pixels
    center: List[float]  # [cx, cy] in pixels


class ProximityEvent(BaseModel):
    timestamp_sec: float
    frame_index: int
    category: str
    severity: Literal["low", "medium", "high"]
    objects: List[str]
    pedestrian_track_id: Optional[int] = None
    vehicle_track_id: Optional[int] = None
    distance_px: float
    normalized_distance: float
    note: str = "Approximate image-space distance (not physical distance in metres)."
