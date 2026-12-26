export type PageId =
  | 'dashboard'
  | 'video'
  | 'voice'
  | 'alerts'
  | 'analytics'
  | 'model'
  | 'settings';

export type SupportedLanguage = 'en-IN' | 'ta-IN';

export interface HealthResponse {
  status: string;
  service: string;
  timestamp: string;
  sqlite: boolean;
  ffmpeg: boolean;
  ffprobe: boolean;
  sarvam_api_configured: boolean;
  backup_tts_configured?: boolean;
  voice_tts_ready?: boolean;
  sarvam_model: string;
  python_backend_connected: boolean;
  python_backend_note: string;
  model_available: boolean;
  model_status: string;
  active_jobs: number;
  disclaimer: string;
}

export interface ModelStatusResponse {
  available: boolean;
  loaded: boolean;
  status: string;
  model_file: string;
  model_file_present: boolean;
  model_file_size_bytes?: number;
  model_version: string | null;
  python_backend_connected: boolean;
  expected_features: string[];
  classes: Record<string, string>;
  error: string | null;
  disclaimer: string;
}

export interface DetectionBox {
  frame_index: number;
  timestamp_sec: number;
  class_name: string;
  confidence: number;
  tracking_id: number | null;
  bbox: [number, number, number, number];
  center: [number, number];
}

export interface ProximityEvent {
  frame_index?: number;
  timestamp_sec?: number;
  category: string;
  severity: 'low' | 'medium' | 'high';
  objects: string[];
  pedestrian_track_id?: number | null;
  vehicle_track_id?: number | null;
  tracking_id?: string | null;
  distance_px: number;
  normalized_distance: number;
  note?: string;
}

export interface MotionPoint {
  timestamp_sec: number;
  motion_index: number;
  avg_luma: number;
  label: string;
}

export interface KeyframeItem {
  filename: string;
  timestamp_sec: number;
  url: string;
}

export interface ModelPrediction {
  available: boolean;
  label?: string;
  class_id?: number | null;
  probability?: number | null;
  probabilities?: Record<string, number>;
  reason?: string;
  error?: string;
  disclaimer?: string;
  model_version?: string | null;
}

export interface VideoJob {
  id: string;
  filename: string;
  original_name: string;
  file_size: number;
  mime_type: string;
  status: 'uploaded' | 'queued' | 'processing' | 'completed' | 'failed';
  progress: number;
  status_message: string | null;
  error_message: string | null;
  processor_backend: string;
  duration_sec: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  codec: string | null;
  frame_count: number | null;
  frames_analyzed: number;
  uploaded_url: string;
  processed_url: string | null;
  download_url: string | null;
  thumbnail_url: string | null;
  vehicle_count: number;
  pedestrian_count: number;
  alert_count: number;
  category_counts: Record<string, number>;
  timeline: Array<{ timestamp_sec: number; vehicles: number; pedestrians: number; proximity_events?: number }>;
  detections: DetectionBox[];
  proximity_events: ProximityEvent[];
  motion_profile: MotionPoint[];
  keyframes: KeyframeItem[];
  model_prediction: ModelPrediction | null;
  feature_vector: Record<string, number | string | null> | null;
  created_at: string;
  completed_at: string | null;
}

export interface AlertItem {
  id: string;
  job_id: string | null;
  timestamp: string;
  category: string;
  severity: 'low' | 'medium' | 'high' | 'insufficient';
  detected_objects: string[];
  proximity_px: number | null;
  proximity_ratio: number | null;
  proximity_label: string | null;
  tracking_id: string | null;
  model_classification: string | null;
  voice_language: string | null;
  voice_status: string;
  voice_message: string | null;
  audio_url: string | null;
  notes: string | null;
}

export interface VoiceHistoryItem {
  id: string;
  alert_id: string | null;
  language: SupportedLanguage;
  message: string;
  provider: string;
  model: string | null;
  speaker: string | null;
  status: string;
  error_message: string | null;
  audio_url: string | null;
  created_at: string;
}

export interface VoiceResponse {
  ok: boolean;
  status: string;
  provider: string;
  model: string;
  speaker: string;
  audioUrl?: string;
  error?: string;
  notice?: string;
  fallbackRecommended?: boolean;
  historyId?: string;
}

export interface AnalyticsResponse {
  summary: {
    total_vehicles: number;
    total_pedestrians: number;
    total_alerts: number;
    proximity_alerts: number;
    processed_videos: number;
    total_videos: number;
    active_jobs: number;
    traffic_status: 'low' | 'medium' | 'high' | 'insufficient';
    traffic_status_label: string;
    last_voice_warning: {
      id: string;
      language: string;
      message: string;
      status: string;
      provider: string;
      created_at: string;
    } | null;
  };
  vehicle_category_distribution: Array<{ name: string; count: number }>;
  alert_frequency: Array<{ category: string; count: number }>;
  activity_timeline: Array<{
    label: string;
    vehicles: number;
    pedestrians: number;
    alerts: number;
    motion_avg: number;
  }>;
  model_prediction_distribution: Array<{ label: string; count: number }>;
  video_stats: Array<{
    id: string;
    original_name: string;
    status: string;
    processor_backend: string;
    duration_sec: number | null;
    frames_analyzed: number;
    vehicle_count: number;
    pedestrian_count: number;
    alert_count: number;
    created_at: string;
  }>;
  disclaimer: string;
}

export interface PedSafelySettings {
  language: SupportedLanguage;
  voice_enabled: boolean;
  cooldown_seconds: number;
  confidence_threshold: number;
  proximity_threshold: number;
  max_upload_mb: number;
  frame_stride: number;
  enable_tracking: boolean;
  sarvam_model: 'bulbul:v4-flash' | 'bulbul:v3';
  sarvam_speaker_ta: string;
  sarvam_speaker_en: string;
  python_backend_url: string;
}

export interface SettingsResponse {
  settings: PedSafelySettings;
  connections: {
    sarvam_api_configured: boolean;
    python_backend_connected: boolean;
    model_status: string;
    model_available: boolean;
    model_file_present: boolean;
  };
}

export interface EventLogEntry {
  id: string;
  timestamp: string;
  event_type: string;
  [key: string]: unknown;
}
