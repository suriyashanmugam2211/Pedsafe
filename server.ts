import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';

// Audio TTS client requires v1beta for gemini-3.8-flash-lite-tts
const audioAi = process.env.GEMINI_API_KEY?.trim()
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

const execFileAsync = promisify(execFile);

const ROOT_DIR = path.resolve(process.cwd());
const UPLOADS_DIR = path.join(ROOT_DIR, 'uploads');
const PROCESSED_DIR = path.join(ROOT_DIR, 'processed');
const AUDIO_DIR = path.join(PROCESSED_DIR, 'audio');
const FRAMES_DIR = path.join(PROCESSED_DIR, 'frames');
const LOGS_DIR = path.join(ROOT_DIR, 'logs');
const MODEL_DIR = path.join(ROOT_DIR, 'model');
const EVENT_LOG_PATH = path.join(LOGS_DIR, 'events.jsonl');
const DB_PATH = path.join(LOGS_DIR, 'pedsafely.sqlite');

for (const dir of [UPLOADS_DIR, PROCESSED_DIR, AUDIO_DIR, FRAMES_DIR, LOGS_DIR, MODEL_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

const PORT = Number(process.env.PORT || 3000);
const MAX_UPLOAD_HARD_BYTES = 200 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set(['.mp4', '.webm', '.mov', '.avi', '.mkv']);
const ALLOWED_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-msvideo',
  'video/avi',
  'video/x-matroska',
  'application/octet-stream',
]);

const EXPECTED_MODEL_FEATURES = [
  'vehicle_count',
  'avg_speed',
  'max_speed',
  'min_speed',
  'avg_direction',
  'direction_negative',
  'direction_positive',
  'direction_unknown',
] as const;

const SAFETY_DISCLAIMER =
  'PedSafely is an experimental AI-based traffic awareness system. Its detections and predictions may be inaccurate. Always observe traffic conditions and follow official pedestrian signals and road rules.';

const DEFAULT_SETTINGS: Record<string, string | number | boolean> = {
  language: 'en-IN',
  voice_enabled: true,
  cooldown_seconds: 8,
  confidence_threshold: 0.45,
  proximity_threshold: 0.22,
  max_upload_mb: 100,
  frame_stride: 3,
  enable_tracking: true,
  sarvam_model: process.env.SARVAM_TTS_MODEL || 'bulbul:v4-flash',
  sarvam_speaker_ta: 'thenmozhi_ta_customer',
  sarvam_speaker_en: 'shubh_enhi_ads',
  python_backend_url: process.env.PYTHON_BACKEND_URL || 'http://127.0.0.1:8000',
};

// ---------------------------------------------------------------------------
// Database initialization (Node built-in SQLite)
// ---------------------------------------------------------------------------
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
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
`);

function nowIso(): string {
  return new Date().toISOString();
}

function logEvent(eventType: string, payload: Record<string, unknown>): void {
  try {
    const entry = {
      id: crypto.randomUUID(),
      timestamp: nowIso(),
      event_type: eventType,
      ...payload,
    };
    fs.appendFileSync(EVENT_LOG_PATH, JSON.stringify(entry) + '\n', 'utf8');
  } catch {
    // Non-fatal logging error
  }
}

function getAllSettings(): Record<string, string | number | boolean> {
  const rows = db.prepare('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>;
  const merged: Record<string, string | number | boolean> = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    try {
      merged[row.key] = JSON.parse(row.value) as string | number | boolean;
    } catch {
      merged[row.key] = row.value;
    }
  }
  return merged;
}

function saveSettings(updates: Record<string, unknown>): Record<string, string | number | boolean> {
  const stmt = db.prepare(`
    INSERT INTO settings (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `);
  const ts = nowIso();
  const allowedKeys = new Set(Object.keys(DEFAULT_SETTINGS));
  for (const [k, v] of Object.entries(updates)) {
    if (!allowedKeys.has(k)) continue;
    stmt.run(k, JSON.stringify(v), ts);
  }
  logEvent('settings_updated', { keys: Object.keys(updates).filter((k) => allowedKeys.has(k)) });
  return getAllSettings();
}

function seedDefaultSettings(): void {
  const existing = db.prepare('SELECT COUNT(*) as cnt FROM settings').get() as { cnt: number };
  if (existing.cnt === 0) {
    saveSettings(DEFAULT_SETTINGS);
    return;
  }
  // Migrate deprecated/invalid Tamil speaker IDs saved previously
  const cur = db.prepare("SELECT value FROM settings WHERE key = 'sarvam_speaker_ta'").get() as { value: string } | undefined;
  if (cur && (cur.value.includes('meera_ta_news') || cur.value.includes('vijay_ta_conversational'))) {
    saveSettings({ sarvam_speaker_ta: 'thenmozhi_ta_customer' });
  }
}
seedDefaultSettings();

// ---------------------------------------------------------------------------
// Path safety & URL validation helpers
// ---------------------------------------------------------------------------
function safeResolveWithin(baseDir: string, userName: string): string | null {
  if (!userName || userName.includes('\0')) return null;
  const cleaned = path.basename(userName);
  if (cleaned !== userName) return null;
  const resolved = path.resolve(baseDir, cleaned);
  if (!resolved.startsWith(baseDir + path.sep)) return null;
  return resolved;
}

function getAllowedPythonBackendUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    const configuredEnv = process.env.PYTHON_BACKEND_URL;
    if (configuredEnv) {
      try {
        const envParsed = new URL(configuredEnv);
        if (parsed.origin === envParsed.origin) {
          return parsed.origin;
        }
      } catch {
        // ignore invalid env
      }
    }
    if (host === '127.0.0.1' || host === 'localhost') {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

function resolveModelPath(): string {
  const raw = process.env.MODEL_PATH || 'model/PedSafely_Final_Model.pkl';
  const candidate = path.resolve(ROOT_DIR, raw);
  if (!candidate.startsWith(ROOT_DIR + path.sep)) {
    return path.join(MODEL_DIR, 'PedSafely_Final_Model.pkl');
  }
  return candidate;
}

function csvSafeCell(value: unknown): string {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

// ---------------------------------------------------------------------------
// External dependency checks (Python FastAPI, FFmpeg, Model file, Sarvam)
// ---------------------------------------------------------------------------
async function checkCommandAvailable(cmd: string): Promise<boolean> {
  try {
    await execFileAsync(cmd, ['-version'], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

async function fetchPythonBackend<T>(
  endpoint: string,
  options?: { method?: string; body?: BodyInit; headers?: Record<string, string>; timeoutMs?: number },
): Promise<{ ok: boolean; status: number; data?: T; error?: string }> {
  const settings = getAllSettings();
  const base = getAllowedPythonBackendUrl(String(settings.python_backend_url || ''));
  if (!base) {
    return { ok: false, status: 0, error: 'Python backend URL is not a permitted loopback/configured endpoint.' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? 2000);
  try {
    const res = await fetch(`${base}${endpoint}`, {
      method: options?.method ?? 'GET',
      body: options?.body,
      headers: options?.headers,
      signal: controller.signal,
    });
    const text = await res.text();
    let json: T | undefined;
    try {
      json = JSON.parse(text) as T;
    } catch {
      // non-JSON body
    }
    return { ok: res.ok, status: res.status, data: json, error: res.ok ? undefined : text.slice(0, 300) };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : 'Unable to reach Python FastAPI backend',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function getModelStatus() {
  const modelPath = resolveModelPath();
  const modelExists = fs.existsSync(modelPath);
  const fileStat = modelExists ? fs.statSync(modelPath) : null;

  const pyRes = await fetchPythonBackend<Record<string, unknown>>('/api/model/status', { timeoutMs: 1200 });
  if (pyRes.ok && pyRes.data) {
    return {
      ...pyRes.data,
      model_file_present: modelExists,
      model_file_size_bytes: fileStat ? fileStat.size : 0,
      python_backend_connected: true,
      disclaimer:
        'Experimental safe-interval classification derived from dataset features and provisional labels. Not a validated collision prediction model and never guarantees safe crossing.',
    };
  }

  return {
    available: false,
    loaded: false,
    status: modelExists ? 'python_runtime_offline' : 'missing_model',
    model_file: path.relative(ROOT_DIR, modelPath),
    model_file_present: modelExists,
    model_file_size_bytes: fileStat ? fileStat.size : 0,
    model_version: null,
    python_backend_connected: false,
    expected_features: [...EXPECTED_MODEL_FEATURES],
    classes: {
      '0': 'Outside safe interval',
      '1': 'Inside safe interval',
    },
    error: modelExists
      ? 'Start the Python FastAPI backend (backend/main.py) to enable Joblib Random Forest inference.'
      : 'Add PedSafely_Final_Model.pkl to model/ and start the Python FastAPI backend to enable Random Forest inference.',
    disclaimer:
      'Experimental safe-interval classification derived from dataset features and provisional labels. Not a validated collision prediction model and never guarantees safe crossing.',
  };
}

// ---------------------------------------------------------------------------
// Video inspection & FFmpeg real frame/motion processing
// ---------------------------------------------------------------------------
interface VideoMetadata {
  duration_sec: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  codec: string | null;
  frame_count: number | null;
}

function parseFraction(raw: string | undefined): number | null {
  if (!raw) return null;
  const parts = raw.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return Number((num / den).toFixed(2));
    }
  }
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Number(n.toFixed(2)) : null;
}

async function probeVideo(filePath: string): Promise<VideoMetadata> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v', 'error',
        '-select_streams', 'v:0',
        '-show_entries', 'stream=width,height,codec_name,r_frame_rate,avg_frame_rate,nb_frames,duration',
        '-show_entries', 'format=duration',
        '-of', 'json',
        filePath,
      ],
      { timeout: 15000 },
    );
    const parsed = JSON.parse(stdout) as {
      streams?: Array<Record<string, string | number>>;
      format?: Record<string, string>;
    };
    const stream = parsed.streams?.[0] ?? {};
    const durStream = Number(stream.duration);
    const durFmt = Number(parsed.format?.duration);
    const duration_sec =
      Number.isFinite(durStream) && durStream > 0
        ? Number(durStream.toFixed(2))
        : Number.isFinite(durFmt) && durFmt > 0
          ? Number(durFmt.toFixed(2))
          : null;
    const fps = parseFraction(String(stream.avg_frame_rate || stream.r_frame_rate || ''));
    const nb = Number(stream.nb_frames);
    const frame_count =
      Number.isFinite(nb) && nb > 0
        ? Math.round(nb)
        : duration_sec && fps
          ? Math.max(1, Math.round(duration_sec * fps))
          : null;
    return {
      duration_sec,
      width: Number.isFinite(Number(stream.width)) ? Number(stream.width) : null,
      height: Number.isFinite(Number(stream.height)) ? Number(stream.height) : null,
      fps,
      codec: stream.codec_name ? String(stream.codec_name) : null,
      frame_count,
    };
  } catch (err) {
    throw new Error(
      `Video decoding failed via ffprobe: ${err instanceof Error ? err.message : 'Unable to inspect video stream.'}`,
    );
  }
}

async function extractThumbnail(inputPath: string, outputPath: string, seekSec = 0.2): Promise<boolean> {
  try {
    await execFileAsync(
      'ffmpeg',
      ['-y', '-ss', String(Math.max(0, seekSec)), '-i', inputPath, '-frames:v', '1', '-q:v', '3', '-vf', 'scale=640:-2', outputPath],
      { timeout: 15000 },
    );
    return fs.existsSync(outputPath);
  } catch {
    return false;
  }
}

async function computeRawFrameMotionProfile(
  inputPath: string,
  durationSec: number,
  sampleCount: number,
): Promise<Array<{ timestamp_sec: number; motion_index: number; avg_luma: number; label: string }>> {
  const width = 64;
  const height = 36;
  const frameSize = width * height;
  const targetFps = Math.max(0.25, Math.min(2, sampleCount / Math.max(durationSec, 1)));

  const { stdout } = await execFileAsync(
    'ffmpeg',
    [
      '-v', 'error',
      '-i', inputPath,
      '-vf', `fps=${targetFps.toFixed(3)},scale=${width}:${height},format=gray`,
      '-f', 'rawvideo',
      '-pix_fmt', 'gray',
      'pipe:1',
    ],
    { timeout: 45000, maxBuffer: 15 * 1024 * 1024, encoding: 'buffer' as unknown as BufferEncoding },
  );

  const buffer = Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout);
  const totalFrames = Math.floor(buffer.length / frameSize);
  const points: Array<{ timestamp_sec: number; motion_index: number; avg_luma: number; label: string }> = [];

  for (let i = 0; i < totalFrames; i++) {
    const start = i * frameSize;
    let sumLuma = 0;
    let diffSum = 0;
    for (let p = 0; p < frameSize; p++) {
      const val = buffer[start + p];
      sumLuma += val;
      if (i > 0) {
        diffSum += Math.abs(val - buffer[start - frameSize + p]);
      }
    }
    const avgLuma = Number((sumLuma / frameSize).toFixed(1));
    const motionIndex = i === 0 ? 0 : Number(((diffSum / frameSize / 255) * 100).toFixed(2));
    const t = Number(((i / Math.max(totalFrames - 1, 1)) * Math.max(durationSec, 0.1)).toFixed(1));
    points.push({
      timestamp_sec: t,
      motion_index: motionIndex,
      avg_luma: avgLuma,
      label: `${t.toFixed(1)}s`,
    });
  }
  return points;
}

function updateJob(jobId: string, fields: Record<string, string | number | null>): void {
  const keys = Object.keys(fields);
  if (keys.length === 0) return;
  const setClause = keys.map((k) => `${k} = ?`).join(', ');
  const values = keys.map((k) => fields[k]);
  db.prepare(`UPDATE video_jobs SET ${setClause} WHERE id = ?`).run(...values, jobId);
}

function createAlert(record: {
  job_id?: string | null;
  category: string;
  severity: string;
  detected_objects?: string[];
  proximity_px?: number | null;
  proximity_ratio?: number | null;
  proximity_label?: string | null;
  tracking_id?: string | null;
  model_classification?: string | null;
  voice_language?: string | null;
  voice_status?: string;
  voice_message?: string | null;
  audio_filename?: string | null;
  notes?: string | null;
}): string {
  const id = `ALT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const ts = nowIso();
  db.prepare(`
    INSERT INTO alerts (
      id, job_id, timestamp, category, severity, detected_objects_json,
      proximity_px, proximity_ratio, proximity_label, tracking_id,
      model_classification, voice_language, voice_status, voice_message,
      audio_filename, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    record.job_id ?? null,
    ts,
    record.category,
    record.severity,
    JSON.stringify(record.detected_objects ?? []),
    record.proximity_px ?? null,
    record.proximity_ratio ?? null,
    record.proximity_label ?? null,
    record.tracking_id ?? null,
    record.model_classification ?? null,
    record.voice_language ?? null,
    record.voice_status ?? 'not_requested',
    record.voice_message ?? null,
    record.audio_filename ?? null,
    record.notes ?? null,
  );
  logEvent('alert_created', {
    alert_id: id,
    job_id: record.job_id ?? null,
    category: record.category,
    severity: record.severity,
  });
  return id;
}

const activeJobsSet = new Set<string>();

async function runVideoProcessingJob(jobId: string): Promise<void> {
  if (activeJobsSet.has(jobId)) return;
  activeJobsSet.add(jobId);

  try {
    const job = db.prepare('SELECT * FROM video_jobs WHERE id = ?').get(jobId) as Record<string, unknown> | undefined;
    if (!job) return;

    const inputPath = safeResolveWithin(UPLOADS_DIR, String(job.filename));
    if (!inputPath || !fs.existsSync(inputPath)) {
      updateJob(jobId, {
        status: 'failed',
        progress: 0,
        error_message: 'Uploaded video file could not be found on disk.',
        status_message: 'Processing failed',
      });
      return;
    }

    const settings = getAllSettings();
    updateJob(jobId, {
      status: 'processing',
      progress: 8,
      status_message: 'Checking computer vision backend availability…',
      error_message: null,
    });
    logEvent('video_processing_started', { job_id: jobId, original_name: job.original_name });

    // 1. Check if standalone Python FastAPI backend (YOLO + ByteTrack + Joblib) is reachable
    const pyHealth = await fetchPythonBackend<Record<string, unknown>>('/api/health', { timeoutMs: 1200 });
    if (pyHealth.ok) {
      updateJob(jobId, {
        processor_backend: 'python-fastapi-yolo',
        progress: 15,
        status_message: 'Delegating video to Python FastAPI (OpenCV + YOLO + ByteTrack)…',
      });

      const form = new FormData();
      const fileBuf = fs.readFileSync(inputPath);
      form.append('file', new Blob([fileBuf], { type: String(job.mime_type || 'video/mp4') }), String(job.original_name));
      form.append('confidence_threshold', String(settings.confidence_threshold));
      form.append('proximity_threshold', String(settings.proximity_threshold));
      form.append('enable_tracking', String(settings.enable_tracking));
      form.append('frame_stride', String(settings.frame_stride));

      const uploadRes = await fetchPythonBackend<{ job_id: string }>('/api/video/upload', {
        method: 'POST',
        body: form,
        timeoutMs: 30000,
      });

      if (uploadRes.ok && uploadRes.data?.job_id) {
        const pyJobId = uploadRes.data.job_id;
        await fetchPythonBackend('/api/video/process', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            job_id: pyJobId,
            confidence_threshold: settings.confidence_threshold,
            proximity_threshold: settings.proximity_threshold,
            enable_tracking: settings.enable_tracking,
            frame_stride: settings.frame_stride,
          }),
          timeoutMs: 10000,
        });

        let finished = false;
        for (let attempt = 0; attempt < 180; attempt++) {
          await new Promise((r) => setTimeout(r, 1500));
          const st = await fetchPythonBackend<{ status: string; progress?: number; message?: string; error?: string }>(
            `/api/video/status/${encodeURIComponent(pyJobId)}`,
            { timeoutMs: 5000 },
          );
          if (!st.ok) continue;
          const status = st.data?.status;
          updateJob(jobId, {
            progress: Math.min(95, Math.max(18, Math.round(st.data?.progress ?? 20))),
            status_message: st.data?.message || 'Running YOLO detection and ByteTrack tracking…',
          });
          if (status === 'completed') {
            const result = await fetchPythonBackend<Record<string, unknown>>(
              `/api/video/result/${encodeURIComponent(pyJobId)}`,
              { timeoutMs: 15000 },
            );
            if (result.ok && result.data) {
              const r = result.data;
              updateJob(jobId, {
                status: 'completed',
                progress: 100,
                status_message: 'Completed via Python FastAPI YOLO + ByteTrack backend.',
                completed_at: nowIso(),
                frames_analyzed: Number(r.frames_analyzed ?? 0),
                vehicle_count: Number(r.vehicle_count ?? 0),
                pedestrian_count: Number(r.pedestrian_count ?? 0),
                alert_count: Number(r.alert_count ?? 0),
                category_counts_json: JSON.stringify(r.category_counts ?? {}),
                timeline_json: JSON.stringify(r.timeline ?? []),
                detections_json: JSON.stringify(r.detections ?? []),
                proximity_events_json: JSON.stringify(r.proximity_events ?? []),
                model_prediction_json: r.model_prediction ? JSON.stringify(r.model_prediction) : null,
                feature_vector_json: r.feature_vector ? JSON.stringify(r.feature_vector) : null,
              });
              const proxEvents = Array.isArray(r.proximity_events) ? (r.proximity_events as Array<Record<string, unknown>>) : [];
              for (const ev of proxEvents.slice(0, 25)) {
                createAlert({
                  job_id: jobId,
                  category: String(ev.category || 'Proximity concern'),
                  severity: String(ev.severity || 'medium'),
                  detected_objects: Array.isArray(ev.objects) ? (ev.objects as string[]) : [],
                  proximity_px: typeof ev.distance_px === 'number' ? ev.distance_px : null,
                  proximity_ratio: typeof ev.normalized_distance === 'number' ? ev.normalized_distance : null,
                  proximity_label: 'Approximate image-space distance (not physical metres)',
                  tracking_id: ev.tracking_id ? String(ev.tracking_id) : null,
                  model_classification: r.model_prediction
                    ? String((r.model_prediction as Record<string, unknown>).label ?? '')
                    : null,
                  voice_status: 'not_requested',
                  notes: 'Detected by Python FastAPI pretrained YOLO + ByteTrack backend.',
                });
              }
              finished = true;
              logEvent('video_processing_completed', { job_id: jobId, backend: 'python-fastapi-yolo' });
              break;
            }
          } else if (status === 'failed') {
            throw new Error(st.data?.error || 'Python FastAPI backend reported processing failure.');
          }
        }
        if (finished) return;
      }
    }

    // 2. Fallback: Real FFmpeg inspection, web-playable H.264 copy, keyframes & raw frame motion delta analysis.
    //    CRITICAL: Never fabricate YOLO bounding boxes, vehicle counts, pedestrians, speeds, or ML predictions!
    updateJob(jobId, {
      processor_backend: 'ffmpeg-motion-inspector',
      progress: 22,
      status_message: 'Python YOLO backend offline — running FFmpeg video inspection and frame motion analysis…',
    });

    const duration = Math.max(0.5, Number(job.duration_sec || 5));
    const processedFilename = `${jobId}_processed.mp4`;
    const processedPath = path.join(PROCESSED_DIR, processedFilename);

    // Transcode to broadly playable H.264 MP4 (faststart for scrubbing)
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i', inputPath,
        '-c:v', 'libx264',
        '-preset', 'ultrafast',
        '-crf', '26',
        '-pix_fmt', 'yuv420p',
        '-movflags', '+faststart',
        '-an',
        processedPath,
      ],
      { timeout: 120000 },
    );

    updateJob(jobId, {
      progress: 58,
      processed_filename: processedFilename,
      status_message: 'Extracting sampled video keyframes…',
    });

    const keyframes: Array<{ filename: string; timestamp_sec: number; url: string }> = [];
    const kfCount = Math.min(6, Math.max(2, Math.ceil(duration / 2)));
    for (let i = 0; i < kfCount; i++) {
      const ts = Number(((i / Math.max(kfCount - 1, 1)) * Math.max(duration - 0.15, 0)).toFixed(2));
      const kfName = `${jobId}_kf_${i + 1}.jpg`;
      const kfPath = path.join(FRAMES_DIR, kfName);
      const ok = await extractThumbnail(processedPath, kfPath, ts);
      if (ok) {
        keyframes.push({
          filename: kfName,
          timestamp_sec: ts,
          url: `/api/video/stream/frames/${kfName}`,
        });
      }
    }

    updateJob(jobId, {
      progress: 78,
      keyframes_json: JSON.stringify(keyframes),
      status_message: 'Measuring frame-to-frame luminance motion deltas…',
    });

    let motionProfile: Array<{ timestamp_sec: number; motion_index: number; avg_luma: number; label: string }> = [];
    try {
      motionProfile = await computeRawFrameMotionProfile(processedPath, duration, 24);
    } catch {
      motionProfile = [];
    }

    // Honest feature vector: required YOLO detections / speeds / directions are unavailable here
    const featureVector = {
      vehicle_count: null,
      avg_speed: null,
      max_speed: null,
      min_speed: null,
      avg_direction: null,
      direction_negative: null,
      direction_positive: null,
      direction_unknown: null,
      status: 'unavailable',
      limitation:
        'Object detection, speed, and direction features require the Python FastAPI backend with Ultralytics YOLO + ByteTrack. No values were fabricated.',
    };

    const modelStatus = await getModelStatus();
    const modelPrediction = {
      available: false,
      label: 'Pending',
      class_id: null,
      probability: null,
      reason: modelStatus.error,
      disclaimer: modelStatus.disclaimer,
    };

    // Log honest insufficient-detection event in Alerts
    createAlert({
      job_id: jobId,
      category: 'Insufficient detection information',
      severity: 'insufficient',
      detected_objects: [],
      proximity_label: 'Requires YOLO + ByteTrack backend',
      model_classification: 'Pending',
      voice_status: 'not_requested',
      notes:
        'Video decoded and transcoded via FFmpeg. Frame motion deltas recorded, but COCO object detection (Person, Bicycle, Car, Motorcycle, Bus, Truck) and ByteTrack IDs require running backend/main.py locally.',
    });

    updateJob(jobId, {
      status: 'completed',
      progress: 100,
      status_message:
        'Video processed with FFmpeg inspector. Connect the Python FastAPI backend for YOLO bounding boxes, ByteTrack IDs, and Random Forest inference.',
      completed_at: nowIso(),
      frames_analyzed: motionProfile.length,
      vehicle_count: 0,
      pedestrian_count: 0,
      alert_count: 1,
      category_counts_json: JSON.stringify({}),
      timeline_json: JSON.stringify([]),
      detections_json: JSON.stringify([]),
      proximity_events_json: JSON.stringify([]),
      motion_profile_json: JSON.stringify(motionProfile),
      keyframes_json: JSON.stringify(keyframes),
      feature_vector_json: JSON.stringify(featureVector),
      model_prediction_json: JSON.stringify(modelPrediction),
    });

    logEvent('video_processing_completed', {
      job_id: jobId,
      backend: 'ffmpeg-motion-inspector',
      frames_analyzed: motionProfile.length,
      keyframes: keyframes.length,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected video processing failure.';
    updateJob(jobId, {
      status: 'failed',
      status_message: 'Processing failed',
      error_message: message,
    });
    logEvent('video_processing_failed', { job_id: jobId, error: message });
  } finally {
    activeJobsSet.delete(jobId);
  }
}

// ---------------------------------------------------------------------------
// Sarvam AI Bulbul Text-to-Speech integration (server-side only)
// ---------------------------------------------------------------------------
const lastVoiceTimestampByLang = new Map<string, number>();

async function synthesizeWithGeminiTts(params: {
  text: string;
  language: 'ta-IN' | 'en-IN';
  alertId?: string | null;
  sarvamNote?: string;
}): Promise<{
  ok: boolean;
  httpStatus: number;
  status: 'generated' | 'unavailable' | 'error';
  provider: string;
  model: string;
  speaker: string;
  audioUrl?: string;
  audioFilename?: string;
  error?: string;
  notice?: string;
  fallbackRecommended?: boolean;
  historyId: string;
}> {
  const model = 'gemini-3.8-flash-lite-tts';
  const voice = params.language === 'ta-IN' ? 'Kore' : 'Puck';
  const historyId = `VOC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  if (!audioAi) {
    const errMsg = 'No server TTS provider is configured. Set SARVAM_API_KEY for Sarvam AI voice synthesis.';
    db.prepare(`
      INSERT INTO voice_history (id, alert_id, language, message, provider, model, speaker, status, error_message, audio_filename, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(historyId, params.alertId ?? null, params.language, params.text, 'gemini_tts_fallback', model, voice, 'unavailable', errMsg, null, nowIso());
    return {
      ok: false,
      httpStatus: 503,
      status: 'unavailable',
      provider: 'gemini_tts_fallback',
      model,
      speaker: voice,
      error: errMsg,
      fallbackRecommended: true,
      historyId,
    };
  }

  try {
    const style =
      params.language === 'ta-IN'
        ? 'Speak clearly, calmly, and naturally in Tamil as a helpful pedestrian safety warning assistant.'
        : 'Speak clearly, calmly, and naturally in Indian English as a helpful pedestrian safety warning assistant.';

    const interaction = await audioAi.interactions.create({
      model,
      input: [
        {
          type: 'text',
          text: params.text,
          annotations: [
            {
              type: 'speech_metadata',
              style,
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: params.language,
            voice,
          },
        ],
      },
      store: false,
    });

    const audioData = interaction.output_audio?.data;
    if (!audioData) {
      throw new Error('Backup TTS response returned no audio data.');
    }

    const audioFilename = `pedsafely_tts_${params.language.replace('-', '_')}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}.wav`;
    const audioPath = path.join(AUDIO_DIR, audioFilename);
    fs.writeFileSync(audioPath, Buffer.from(audioData, 'base64'));
    lastVoiceTimestampByLang.set(params.language, Date.now());

    const notice = params.sarvamNote
      ? `${params.sarvamNote} Audio synthesized using backup TTS (${model}).`
      : `SARVAM_API_KEY is not configured; audio synthesized using backup TTS (${model}).`;

    db.prepare(`
      INSERT INTO voice_history (id, alert_id, language, message, provider, model, speaker, status, error_message, audio_filename, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(historyId, params.alertId ?? null, params.language, params.text, 'gemini_tts_fallback', model, voice, 'generated', notice, audioFilename, nowIso());

    if (params.alertId) {
      db.prepare('UPDATE alerts SET voice_status = ?, voice_language = ?, voice_message = ?, audio_filename = ? WHERE id = ?').run(
        'generated_fallback',
        params.language,
        params.text,
        audioFilename,
        params.alertId,
      );
    }

    logEvent('voice_generated', { history_id: historyId, language: params.language, provider: 'gemini_tts_fallback', model });
    return {
      ok: true,
      httpStatus: 200,
      status: 'generated',
      provider: 'gemini_tts_fallback',
      model,
      speaker: voice,
      audioUrl: `/api/voice/audio/${audioFilename}`,
      audioFilename,
      notice,
      historyId,
    };
  } catch (err) {
    const errMsg = `Backup TTS failed: ${err instanceof Error ? err.message : 'Unknown error'}`;
    db.prepare(`
      INSERT INTO voice_history (id, alert_id, language, message, provider, model, speaker, status, error_message, audio_filename, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(historyId, params.alertId ?? null, params.language, params.text, 'gemini_tts_fallback', model, voice, 'error', errMsg, null, nowIso());
    logEvent('voice_generation_error', { language: params.language, provider: 'gemini_tts_fallback', error: errMsg });
    return {
      ok: false,
      httpStatus: 502,
      status: 'error',
      provider: 'gemini_tts_fallback',
      model,
      speaker: voice,
      error: errMsg,
      fallbackRecommended: true,
      historyId,
    };
  }
}

async function synthesizeWithSarvam(params: {
  text: string;
  language: 'ta-IN' | 'en-IN';
  skipCooldown?: boolean;
  alertId?: string | null;
}): Promise<{
  ok: boolean;
  httpStatus: number;
  status: 'generated' | 'cooldown_skipped' | 'unavailable' | 'error';
  provider: string;
  model: string;
  speaker: string;
  audioUrl?: string;
  audioFilename?: string;
  error?: string;
  notice?: string;
  fallbackRecommended?: boolean;
  historyId: string;
}> {
  const settings = getAllSettings();
  const model = String(settings.sarvam_model || process.env.SARVAM_TTS_MODEL || 'bulbul:v4-flash');
  const VALID_TA_V4_SPEAKERS = new Set([
    'gokul_ta_narration',
    'aravind_ta_ads',
    'aravind_ta_suspense',
    'vijay_ta_narration',
    'meenakshi_ta_narration',
    'nila_ta_customer',
    'thenmozhi_ta_customer',
    'senthil_ta_documentary',
    'arun_ta_customer',
    'ilango_ta_customer',
  ]);
  let speaker =
    params.language === 'ta-IN'
      ? String(settings.sarvam_speaker_ta || 'thenmozhi_ta_customer')
      : String(settings.sarvam_speaker_en || 'shubh_enhi_ads');

  if (model === 'bulbul:v4-flash' && params.language === 'ta-IN' && !VALID_TA_V4_SPEAKERS.has(speaker)) {
    speaker = 'thenmozhi_ta_customer';
  }

  // Ensure v3 speaker names are valid if user switches to bulbul:v3
  if (model === 'bulbul:v3') {
    speaker = params.language === 'ta-IN' ? 'vijay' : 'shubh';
  }

  const cooldownMs = Math.max(0, Number(settings.cooldown_seconds ?? 8)) * 1000;

  if (!params.skipCooldown && cooldownMs > 0) {
    const last = lastVoiceTimestampByLang.get(params.language) ?? 0;
    const remainingMs = cooldownMs - (Date.now() - last);
    if (remainingMs > 0) {
      const historyId = `VOC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      db.prepare(`
        INSERT INTO voice_history (id, alert_id, language, message, provider, model, speaker, status, error_message, audio_filename, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        historyId,
        params.alertId ?? null,
        params.language,
        params.text,
        'sarvam_ai',
        model,
        speaker,
        'cooldown_skipped',
        `Alert suppressed by cooldown (${Math.ceil(remainingMs / 1000)}s remaining).`,
        null,
        nowIso(),
      );
      return {
        ok: false,
        httpStatus: 429,
        status: 'cooldown_skipped',
        provider: 'sarvam_ai',
        model,
        speaker,
        error: `Voice alert cooldown active. Please wait ${Math.ceil(remainingMs / 1000)}s before triggering another alert.`,
        fallbackRecommended: false,
        historyId,
      };
    }
  }

  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    if (audioAi) {
      return synthesizeWithGeminiTts({
        text: params.text,
        language: params.language,
        alertId: params.alertId,
      });
    }
    const historyId = `VOC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const errMsg =
      'SARVAM_API_KEY is not configured on the server. Add it to your environment secrets to enable live Sarvam AI Bulbul voice synthesis. You may use Browser Speech Synthesis as a clearly labelled local fallback.';
    db.prepare(`
      INSERT INTO voice_history (id, alert_id, language, message, provider, model, speaker, status, error_message, audio_filename, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(historyId, params.alertId ?? null, params.language, params.text, 'sarvam_ai', model, speaker, 'unavailable', errMsg, null, nowIso());
    logEvent('voice_generation_unavailable', { language: params.language, reason: 'missing_api_key' });
    return {
      ok: false,
      httpStatus: 503,
      status: 'unavailable',
      provider: 'sarvam_ai',
      model,
      speaker,
      error: errMsg,
      fallbackRecommended: true,
      historyId,
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch('https://api.sarvam.ai/text-to-speech', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-subscription-key': apiKey,
      },
      body: JSON.stringify({
        text: params.text,
        target_language_code: params.language,
        speaker,
        model,
        pace: 1.0,
        speech_sample_rate: 24000,
        enable_preprocessing: true,
      }),
      signal: controller.signal,
    });

    const rawText = await response.text();
    if (!response.ok) {
      let detail = rawText.slice(0, 260);
      try {
        const parsed = JSON.parse(rawText) as { error?: { message?: string }; message?: string };
        detail = parsed.error?.message || parsed.message || detail;
      } catch {
        // keep slice
      }
      const errMsg = `Sarvam AI returned HTTP ${response.status}: ${detail}`;
      logEvent('voice_generation_failed', { language: params.language, http_status: response.status });
      if (audioAi) {
        return synthesizeWithGeminiTts({
          text: params.text,
          language: params.language,
          alertId: params.alertId,
          sarvamNote: errMsg,
        });
      }
      const historyId = `VOC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      db.prepare(`
        INSERT INTO voice_history (id, alert_id, language, message, provider, model, speaker, status, error_message, audio_filename, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(historyId, params.alertId ?? null, params.language, params.text, 'sarvam_ai', model, speaker, 'error', errMsg, null, nowIso());
      return {
        ok: false,
        httpStatus: 502,
        status: 'error',
        provider: 'sarvam_ai',
        model,
        speaker,
        error: errMsg,
        fallbackRecommended: true,
        historyId,
      };
    }

    const parsed = JSON.parse(rawText) as { audios?: string[] };
    const audioBase64 = parsed.audios?.[0];
    if (!audioBase64) {
      const errMsg = 'Sarvam AI responded without audio payload.';
      const historyId = `VOC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      db.prepare(`
        INSERT INTO voice_history (id, alert_id, language, message, provider, model, speaker, status, error_message, audio_filename, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(historyId, params.alertId ?? null, params.language, params.text, 'sarvam_ai', model, speaker, 'error', errMsg, null, nowIso());
      return {
        ok: false,
        httpStatus: 502,
        status: 'error',
        provider: 'sarvam_ai',
        model,
        speaker,
        error: errMsg,
        fallbackRecommended: true,
        historyId,
      };
    }

    const audioFilename = `pedsafely_${params.language.replace('-', '_')}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}.wav`;
    const audioPath = path.join(AUDIO_DIR, audioFilename);
    fs.writeFileSync(audioPath, Buffer.from(audioBase64, 'base64'));
    lastVoiceTimestampByLang.set(params.language, Date.now());

    const historyId = `VOC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    db.prepare(`
      INSERT INTO voice_history (id, alert_id, language, message, provider, model, speaker, status, error_message, audio_filename, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(historyId, params.alertId ?? null, params.language, params.text, 'sarvam_ai', model, speaker, 'generated', null, audioFilename, nowIso());

    if (params.alertId) {
      db.prepare('UPDATE alerts SET voice_status = ?, voice_language = ?, voice_message = ?, audio_filename = ? WHERE id = ?').run(
        'generated',
        params.language,
        params.text,
        audioFilename,
        params.alertId,
      );
    }

    logEvent('voice_generated', { history_id: historyId, language: params.language, model, speaker });
    return {
      ok: true,
      httpStatus: 200,
      status: 'generated',
      provider: 'sarvam_ai',
      model,
      speaker,
      audioUrl: `/api/voice/audio/${audioFilename}`,
      audioFilename,
      historyId,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const errMsg = isAbort
      ? 'Sarvam AI request timed out after 15 seconds.'
      : `Sarvam AI connection failed: ${err instanceof Error ? err.message : 'Unknown error'}`;
    logEvent('voice_generation_error', { language: params.language, error: errMsg });
    if (audioAi) {
      return synthesizeWithGeminiTts({
        text: params.text,
        language: params.language,
        alertId: params.alertId,
        sarvamNote: errMsg,
      });
    }
    const historyId = `VOC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    db.prepare(`
      INSERT INTO voice_history (id, alert_id, language, message, provider, model, speaker, status, error_message, audio_filename, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(historyId, params.alertId ?? null, params.language, params.text, 'sarvam_ai', model, speaker, 'error', errMsg, null, nowIso());
    return {
      ok: false,
      httpStatus: 504,
      status: 'error',
      provider: 'sarvam_ai',
      model,
      speaker,
      error: errMsg,
      fallbackRecommended: true,
      historyId,
    };
  } finally {
    clearTimeout(timeout);
  }
}

// ---------------------------------------------------------------------------
// Multer upload configuration
// ---------------------------------------------------------------------------
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.mp4';
    cb(null, `${crypto.randomUUID()}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_HARD_BYTES },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      cb(new Error(`Unsupported video format "${ext || 'unknown'}". Allowed: MP4, WebM, MOV, AVI, MKV.`));
      return;
    }
    if (file.mimetype && !ALLOWED_MIMES.has(file.mimetype) && !file.mimetype.startsWith('video/')) {
      cb(new Error(`Unsupported MIME type "${file.mimetype}". Please upload a valid video file.`));
      return;
    }
    cb(null, true);
  },
});

// ---------------------------------------------------------------------------
// Row formatting helpers
// ---------------------------------------------------------------------------
function formatJobRow(row: Record<string, unknown>) {
  const safeParse = <T>(raw: unknown, fallback: T): T => {
    if (typeof raw !== 'string' || !raw) return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  };
  return {
    id: row.id,
    filename: row.filename,
    original_name: row.original_name,
    file_size: row.file_size,
    mime_type: row.mime_type,
    status: row.status,
    progress: row.progress,
    status_message: row.status_message,
    error_message: row.error_message,
    processor_backend: row.processor_backend,
    duration_sec: row.duration_sec,
    width: row.width,
    height: row.height,
    fps: row.fps,
    codec: row.codec,
    frame_count: row.frame_count,
    frames_analyzed: row.frames_analyzed,
    uploaded_url: `/api/video/stream/uploads/${encodeURIComponent(String(row.filename))}`,
    processed_url: row.processed_filename
      ? `/api/video/stream/processed/${encodeURIComponent(String(row.processed_filename))}`
      : null,
    download_url: row.processed_filename ? `/api/video/download/${encodeURIComponent(String(row.id))}` : null,
    thumbnail_url: row.thumbnail_filename
      ? `/api/video/stream/frames/${encodeURIComponent(String(row.thumbnail_filename))}`
      : null,
    vehicle_count: row.vehicle_count ?? 0,
    pedestrian_count: row.pedestrian_count ?? 0,
    alert_count: row.alert_count ?? 0,
    category_counts: safeParse<Record<string, number>>(row.category_counts_json, {}),
    timeline: safeParse<Array<Record<string, unknown>>>(row.timeline_json, []),
    detections: safeParse<Array<Record<string, unknown>>>(row.detections_json, []),
    proximity_events: safeParse<Array<Record<string, unknown>>>(row.proximity_events_json, []),
    motion_profile: safeParse<Array<Record<string, unknown>>>(row.motion_profile_json, []),
    keyframes: safeParse<Array<Record<string, unknown>>>(row.keyframes_json, []),
    model_prediction: safeParse<Record<string, unknown> | null>(row.model_prediction_json, null),
    feature_vector: safeParse<Record<string, unknown> | null>(row.feature_vector_json, null),
    created_at: row.created_at,
    completed_at: row.completed_at,
  };
}

function formatAlertRow(row: Record<string, unknown>) {
  let detectedObjects: string[] = [];
  if (typeof row.detected_objects_json === 'string') {
    try {
      detectedObjects = JSON.parse(row.detected_objects_json) as string[];
    } catch {
      detectedObjects = [];
    }
  }
  return {
    id: row.id,
    job_id: row.job_id,
    timestamp: row.timestamp,
    category: row.category,
    severity: row.severity,
    detected_objects: detectedObjects,
    proximity_px: row.proximity_px,
    proximity_ratio: row.proximity_ratio,
    proximity_label: row.proximity_label,
    tracking_id: row.tracking_id,
    model_classification: row.model_classification,
    voice_language: row.voice_language,
    voice_status: row.voice_status,
    voice_message: row.voice_message,
    audio_url: row.audio_filename ? `/api/voice/audio/${encodeURIComponent(String(row.audio_filename))}` : null,
    notes: row.notes,
  };
}

// ---------------------------------------------------------------------------
// Express Application
// ---------------------------------------------------------------------------
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

// Health check
app.get('/api/health', async (_req: Request, res: Response) => {
  const [ffmpegOk, ffprobeOk, pyHealth, modelStatus] = await Promise.all([
    checkCommandAvailable('ffmpeg'),
    checkCommandAvailable('ffprobe'),
    fetchPythonBackend<Record<string, unknown>>('/api/health', { timeoutMs: 1200 }),
    getModelStatus(),
  ]);
  const sarvamConfigured = Boolean(process.env.SARVAM_API_KEY?.trim());
  const settings = getAllSettings();
  res.json({
    status: 'ok',
    service: 'PedSafely Backend',
    timestamp: nowIso(),
    sqlite: true,
    ffmpeg: ffmpegOk,
    ffprobe: ffprobeOk,
    sarvam_api_configured: sarvamConfigured,
    backup_tts_configured: Boolean(audioAi),
    voice_tts_ready: sarvamConfigured || Boolean(audioAi),
    sarvam_model: String(settings.sarvam_model || 'bulbul:v4-flash'),
    python_backend_connected: pyHealth.ok,
    python_backend_note: pyHealth.ok
      ? 'Connected to Python FastAPI backend (YOLO + ByteTrack + Joblib).'
      : 'Python FastAPI backend is offline. FFmpeg inspection and Sarvam AI TTS proxy remain active.',
    model_available: Boolean(modelStatus.available),
    model_status: modelStatus.status,
    active_jobs: activeJobsSet.size,
    disclaimer: SAFETY_DISCLAIMER,
  });
});

// Model status
app.get('/api/model/status', async (_req: Request, res: Response) => {
  const status = await getModelStatus();
  res.json(status);
});

// Model prediction (proxies to Python FastAPI Joblib model, never invents predictions)
app.post('/api/model/predict', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const featureVector: Record<string, number | null> = {};
  const missingFeatures: string[] = [];

  for (const key of EXPECTED_MODEL_FEATURES) {
    const val = body[key];
    if (val === undefined || val === null || val === '') {
      featureVector[key] = null;
      missingFeatures.push(key);
    } else {
      const num = Number(val);
      if (!Number.isFinite(num)) {
        res.status(400).json({ error: `Feature "${key}" must be a valid finite number or null.` });
        return;
      }
      featureVector[key] = num;
    }
  }

  if (missingFeatures.length > 0) {
    res.status(422).json({
      available: false,
      status: 'missing_features',
      error: `Missing required engineered features: ${missingFeatures.join(', ')}. PedSafely never fabricates unavailable speed or direction values.`,
      expected_features: [...EXPECTED_MODEL_FEATURES],
      received: featureVector,
      missing_features: missingFeatures,
    });
    return;
  }

  const pyRes = await fetchPythonBackend<Record<string, unknown>>('/api/model/predict', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(featureVector),
    timeoutMs: 8000,
  });

  if (pyRes.ok && pyRes.data) {
    logEvent('model_prediction', { features: featureVector, result: pyRes.data });
    res.json(pyRes.data);
    return;
  }

  const modelStatus = await getModelStatus();
  res.status(503).json({
    available: false,
    status: modelStatus.status,
    error: modelStatus.error,
    expected_features: [...EXPECTED_MODEL_FEATURES],
    received: featureVector,
    disclaimer: modelStatus.disclaimer,
  });
});

// Upload video
app.post('/api/video/upload', (req: Request, res: Response) => {
  upload.single('video')(req, res, async (err: unknown) => {
    if (err) {
      const msg = err instanceof Error ? err.message : 'Invalid video upload.';
      res.status(400).json({ error: msg });
      return;
    }
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'No video file received. Attach a file using the "video" field.' });
      return;
    }

    const settings = getAllSettings();
    const maxBytes = Math.max(10, Math.min(200, Number(settings.max_upload_mb ?? 100))) * 1024 * 1024;
    if (file.size > maxBytes) {
      fs.unlink(file.path, () => {});
      res.status(413).json({
        error: `File exceeds configured upload limit of ${Math.round(maxBytes / 1024 / 1024)} MB.`,
      });
      return;
    }

    try {
      const meta = await probeVideo(file.path);
      const jobId = `JOB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const thumbName = `${jobId}_thumb.jpg`;
      const thumbPath = path.join(FRAMES_DIR, thumbName);
      const hasThumb = await extractThumbnail(file.path, thumbPath, Math.min(0.4, (meta.duration_sec ?? 1) * 0.15));

      const ts = nowIso();
      db.prepare(`
        INSERT INTO video_jobs (
          id, filename, original_name, file_size, mime_type, status, progress,
          status_message, processor_backend, duration_sec, width, height, fps, codec,
          frame_count, thumbnail_filename, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        jobId,
        file.filename,
        file.originalname,
        file.size,
        file.mimetype || 'video/mp4',
        'uploaded',
        0,
        'Video validated and ready for processing.',
        'pending',
        meta.duration_sec,
        meta.width,
        meta.height,
        meta.fps,
        meta.codec,
        meta.frame_count,
        hasThumb ? thumbName : null,
        ts,
      );

      logEvent('video_uploaded', {
        job_id: jobId,
        original_name: file.originalname,
        file_size: file.size,
        duration_sec: meta.duration_sec,
        resolution: meta.width && meta.height ? `${meta.width}x${meta.height}` : null,
      });

      const row = db.prepare('SELECT * FROM video_jobs WHERE id = ?').get(jobId) as Record<string, unknown>;
      res.status(201).json(formatJobRow(row));
    } catch (probeErr) {
      fs.unlink(file.path, () => {});
      res.status(400).json({
        error: probeErr instanceof Error ? probeErr.message : 'Unable to decode uploaded video file.',
      });
    }
  });
});

// Start async video processing job
app.post('/api/video/process', (req: Request, res: Response) => {
  const jobId = String((req.body as Record<string, unknown> | undefined)?.job_id || '').trim();
  if (!jobId) {
    res.status(400).json({ error: 'Missing required field "job_id".' });
    return;
  }
  const existing = db.prepare('SELECT * FROM video_jobs WHERE id = ?').get(jobId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: `Video job "${jobId}" not found.` });
    return;
  }
  if (activeJobsSet.has(jobId)) {
    res.status(202).json({ job_id: jobId, status: 'processing', message: 'Job is already running.' });
    return;
  }
  updateJob(jobId, { status: 'queued', progress: 2, status_message: 'Queued for background processing…', error_message: null });
  setImmediate(() => {
    void runVideoProcessingJob(jobId);
  });
  res.status(202).json({ job_id: jobId, status: 'queued', message: 'Background processing started.' });
});

// Video jobs list
app.get('/api/video/jobs', (_req: Request, res: Response) => {
  const rows = db.prepare('SELECT * FROM video_jobs ORDER BY created_at DESC LIMIT 50').all() as Array<Record<string, unknown>>;
  res.json({ jobs: rows.map(formatJobRow) });
});

// Video status polling
app.get('/api/video/status/:jobId', (req: Request, res: Response) => {
  const jobId = String(req.params.jobId || '').trim();
  const row = db
    .prepare(
      'SELECT id, status, progress, status_message, error_message, processor_backend, frames_analyzed, vehicle_count, pedestrian_count, alert_count, completed_at FROM video_jobs WHERE id = ?',
    )
    .get(jobId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: `Video job "${jobId}" not found.` });
    return;
  }
  res.json(row);
});

// Full video result
app.get('/api/video/result/:jobId', (req: Request, res: Response) => {
  const jobId = String(req.params.jobId || '').trim();
  const row = db.prepare('SELECT * FROM video_jobs WHERE id = ?').get(jobId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: `Video job "${jobId}" not found.` });
    return;
  }
  res.json(formatJobRow(row));
});

// Delete video job and files
app.delete('/api/video/:jobId', (req: Request, res: Response) => {
  const jobId = String(req.params.jobId || '').trim();
  const row = db.prepare('SELECT * FROM video_jobs WHERE id = ?').get(jobId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: `Video job "${jobId}" not found.` });
    return;
  }
  const up = safeResolveWithin(UPLOADS_DIR, String(row.filename || ''));
  if (up && fs.existsSync(up)) fs.unlinkSync(up);
  if (row.processed_filename) {
    const proc = safeResolveWithin(PROCESSED_DIR, String(row.processed_filename));
    if (proc && fs.existsSync(proc)) fs.unlinkSync(proc);
  }
  if (row.thumbnail_filename) {
    const th = safeResolveWithin(FRAMES_DIR, String(row.thumbnail_filename));
    if (th && fs.existsSync(th)) fs.unlinkSync(th);
  }
  if (typeof row.keyframes_json === 'string') {
    try {
      const kfs = JSON.parse(row.keyframes_json) as Array<{ filename?: string }>;
      for (const kf of kfs) {
        if (kf.filename) {
          const p = safeResolveWithin(FRAMES_DIR, kf.filename);
          if (p && fs.existsSync(p)) fs.unlinkSync(p);
        }
      }
    } catch {
      // ignore
    }
  }
  db.prepare('DELETE FROM alerts WHERE job_id = ?').run(jobId);
  db.prepare('DELETE FROM video_jobs WHERE id = ?').run(jobId);
  logEvent('video_deleted', { job_id: jobId });
  res.json({ deleted: true, job_id: jobId });
});

// Safe video / thumbnail streaming with Range header support
app.get('/api/video/stream/:scope/:filename', (req: Request, res: Response) => {
  const scope = String(req.params.scope);
  const filename = String(req.params.filename);
  const baseDir = scope === 'uploads' ? UPLOADS_DIR : scope === 'processed' ? PROCESSED_DIR : scope === 'frames' ? FRAMES_DIR : null;
  if (!baseDir) {
    res.status(400).json({ error: 'Invalid media scope.' });
    return;
  }
  const filePath = safeResolveWithin(baseDir, filename);
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Media file not found.' });
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const mimeMap: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.avi': 'video/x-msvideo',
    '.mkv': 'video/x-matroska',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
  };
  const contentType = mimeMap[ext] || 'application/octet-stream';
  const stat = fs.statSync(filePath);
  const range = req.headers.range;

  if (range && contentType.startsWith('video/')) {
    const match = /bytes=(\d+)-(\d*)/.exec(range);
    if (!match) {
      res.status(416).end();
      return;
    }
    const start = Number(match[1]);
    const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
    if (start >= stat.size || start > end) {
      res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
      return;
    }
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
      'Content-Type': contentType,
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Length': stat.size,
    'Content-Type': contentType,
    'Accept-Ranges': contentType.startsWith('video/') ? 'bytes' : 'none',
  });
  fs.createReadStream(filePath).pipe(res);
});

// Download processed video
app.get('/api/video/download/:jobId', (req: Request, res: Response) => {
  const jobId = String(req.params.jobId || '').trim();
  const row = db.prepare('SELECT processed_filename, original_name FROM video_jobs WHERE id = ?').get(jobId) as
    | { processed_filename: string | null; original_name: string }
    | undefined;
  if (!row || !row.processed_filename) {
    res.status(404).json({ error: 'Processed video not available for this job.' });
    return;
  }
  const filePath = safeResolveWithin(PROCESSED_DIR, row.processed_filename);
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Processed video file missing on disk.' });
    return;
  }
  const safeBase = path.basename(row.original_name, path.extname(row.original_name)).replace(/[^a-zA-Z0-9_-]/g, '_');
  res.download(filePath, `pedsafely_${safeBase}.mp4`);
});

// Voice generation (enforces cooldown)
app.post('/api/voice/generate', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const settings = getAllSettings();
  if (!settings.voice_enabled) {
    res.status(409).json({
      ok: false,
      status: 'muted',
      error: 'Voice alerts are disabled in Settings. Enable voice alerts to synthesize warnings.',
    });
    return;
  }
  const message = String(body.message || '').trim();
  const language = body.language === 'ta-IN' ? 'ta-IN' : body.language === 'en-IN' ? 'en-IN' : settings.language === 'ta-IN' ? 'ta-IN' : 'en-IN';
  const alertId = body.alert_id ? String(body.alert_id) : null;

  if (!message || message.length > 500) {
    res.status(400).json({ error: 'Voice message must be between 1 and 500 characters.' });
    return;
  }

  const result = await synthesizeWithSarvam({ text: message, language, skipCooldown: false, alertId });
  res.status(result.httpStatus).json(result);
});

// Voice test (bypasses cooldown so users can verify Sarvam connection)
app.post('/api/voice/test', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const settings = getAllSettings();
  const language = body.language === 'ta-IN' ? 'ta-IN' : body.language === 'en-IN' ? 'en-IN' : settings.language === 'ta-IN' ? 'ta-IN' : 'en-IN';
  const defaultMsg =
    language === 'ta-IN'
      ? 'எச்சரிக்கை! அருகில் வாகனம் வருகிறது. தயவுசெய்து கவனமாக இருங்கள்.'
      : 'Warning! A vehicle is approaching nearby. Please stay alert.';
  const message = String(body.message || defaultMsg).trim().slice(0, 500);

  const result = await synthesizeWithSarvam({ text: message, language, skipCooldown: true, alertId: null });
  res.status(result.httpStatus).json(result);
});

// Voice history
app.get('/api/voice/history', (_req: Request, res: Response) => {
  const rows = db.prepare('SELECT * FROM voice_history ORDER BY created_at DESC LIMIT 60').all() as Array<Record<string, unknown>>;
  res.json({
    history: rows.map((r) => ({
      id: r.id,
      alert_id: r.alert_id,
      language: r.language,
      message: r.message,
      provider: r.provider,
      model: r.model,
      speaker: r.speaker,
      status: r.status,
      error_message: r.error_message,
      audio_url: r.audio_filename ? `/api/voice/audio/${encodeURIComponent(String(r.audio_filename))}` : null,
      created_at: r.created_at,
    })),
    sarvam_api_configured: Boolean(process.env.SARVAM_API_KEY?.trim()),
    backup_tts_configured: Boolean(audioAi),
  });
});

// Stream generated voice audio safely
app.get('/api/voice/audio/:filename', (req: Request, res: Response) => {
  const filePath = safeResolveWithin(AUDIO_DIR, String(req.params.filename || ''));
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Audio file not found.' });
    return;
  }
  res.setHeader('Content-Type', 'audio/wav');
  fs.createReadStream(filePath).pipe(res);
});

// Log browser fallback speech event honestly
app.post('/api/voice/fallback-log', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const language = body.language === 'ta-IN' ? 'ta-IN' : 'en-IN';
  const message = String(body.message || '').trim().slice(0, 500);
  if (!message) {
    res.status(400).json({ error: 'Message required.' });
    return;
  }
  const historyId = `VOC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  db.prepare(`
    INSERT INTO voice_history (id, alert_id, language, message, provider, model, speaker, status, error_message, audio_filename, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    historyId,
    null,
    language,
    message,
    'browser_speech_fallback',
    'Web Speech API',
    'System Voice',
    'fallback_played',
    'Sarvam AI was unavailable; played locally via browser speech synthesis.',
    null,
    nowIso(),
  );
  logEvent('voice_fallback_played', { history_id: historyId, language });
  res.status(201).json({ id: historyId, status: 'fallback_played' });
});

// Query alerts with search, category, and date filtering
function queryFilteredAlerts(query: Record<string, unknown>) {
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (typeof query.category === 'string' && query.category && query.category !== 'all') {
    conditions.push('category = ?');
    params.push(query.category);
  }
  if (typeof query.severity === 'string' && query.severity && query.severity !== 'all') {
    conditions.push('severity = ?');
    params.push(query.severity);
  }
  if (typeof query.from === 'string' && query.from) {
    conditions.push('timestamp >= ?');
    params.push(query.from);
  }
  if (typeof query.to === 'string' && query.to) {
    conditions.push('timestamp <= ?');
    params.push(`${query.to}T23:59:59.999Z`);
  }
  if (typeof query.search === 'string' && query.search.trim()) {
    const pattern = `%${query.search.trim().toLowerCase()}%`;
    conditions.push(
      '(LOWER(id) LIKE ? OR LOWER(category) LIKE ? OR LOWER(detected_objects_json) LIKE ? OR LOWER(COALESCE(notes, \'\')) LIKE ? OR LOWER(COALESCE(voice_message, \'\')) LIKE ? OR LOWER(COALESCE(tracking_id, \'\')) LIKE ?)',
    );
    params.push(pattern, pattern, pattern, pattern, pattern, pattern);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const sql = `SELECT * FROM alerts ${whereSql} ORDER BY timestamp DESC LIMIT 250`;
  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  return rows.map(formatAlertRow);
}

app.get('/api/alerts', (req: Request, res: Response) => {
  const alerts = queryFilteredAlerts(req.query as Record<string, unknown>);
  res.json({ alerts, total: alerts.length });
});

app.get('/api/alerts/export', (req: Request, res: Response) => {
  const alerts = queryFilteredAlerts(req.query as Record<string, unknown>);
  const header = [
    'Event ID',
    'Timestamp',
    'Alert Category',
    'Severity',
    'Detected Objects',
    'Proximity (px)',
    'Proximity Ratio',
    'Proximity Note',
    'Tracking ID',
    'Model Classification',
    'Voice Language',
    'Voice Status',
    'Notes',
  ];
  const lines = [
    header.map(csvSafeCell).join(','),
    ...alerts.map((a) =>
      [
        a.id,
        a.timestamp,
        a.category,
        a.severity,
        a.detected_objects.join('; '),
        a.proximity_px ?? '',
        a.proximity_ratio ?? '',
        a.proximity_label ?? '',
        a.tracking_id ?? '',
        a.model_classification ?? '',
        a.voice_language ?? '',
        a.voice_status,
        a.notes ?? '',
      ]
        .map(csvSafeCell)
        .join(','),
    ),
  ];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="pedsafely_alerts.csv"');
  res.send(lines.join('\r\n'));
});

// Real analytics derived strictly from SQLite records
app.get('/api/analytics', (_req: Request, res: Response) => {
  const jobs = db.prepare('SELECT * FROM video_jobs ORDER BY created_at ASC').all() as Array<Record<string, unknown>>;
  const alerts = db.prepare('SELECT * FROM alerts ORDER BY timestamp ASC').all() as Array<Record<string, unknown>>;
  const voiceRows = db.prepare('SELECT * FROM voice_history ORDER BY created_at DESC LIMIT 20').all() as Array<Record<string, unknown>>;

  let totalVehicles = 0;
  let totalPedestrians = 0;
  let processedVideos = 0;
  const categoryDist: Record<string, number> = {};
  const predictionDist: Record<string, number> = {};
  const activityTimeline: Array<{ label: string; vehicles: number; pedestrians: number; alerts: number; motion_avg: number }> = [];

  for (const job of jobs) {
    if (job.status === 'completed') processedVideos += 1;
    const v = Number(job.vehicle_count ?? 0);
    const p = Number(job.pedestrian_count ?? 0);
    const a = Number(job.alert_count ?? 0);
    totalVehicles += v;
    totalPedestrians += p;

    if (typeof job.category_counts_json === 'string') {
      try {
        const parsed = JSON.parse(job.category_counts_json) as Record<string, number>;
        for (const [k, cnt] of Object.entries(parsed)) {
          categoryDist[k] = (categoryDist[k] ?? 0) + Number(cnt || 0);
        }
      } catch {
        // ignore
      }
    }

    if (typeof job.model_prediction_json === 'string') {
      try {
        const pred = JSON.parse(job.model_prediction_json) as { label?: string };
        const key = pred.label || 'Pending';
        predictionDist[key] = (predictionDist[key] ?? 0) + 1;
      } catch {
        // ignore
      }
    } else if (job.status === 'completed') {
      predictionDist['Pending'] = (predictionDist['Pending'] ?? 0) + 1;
    }

    let motionAvg = 0;
    if (typeof job.motion_profile_json === 'string') {
      try {
        const mp = JSON.parse(job.motion_profile_json) as Array<{ motion_index?: number }>;
        if (mp.length > 0) {
          motionAvg = Number((mp.reduce((acc, item) => acc + Number(item.motion_index ?? 0), 0) / mp.length).toFixed(2));
        }
      } catch {
        // ignore
      }
    }

    activityTimeline.push({
      label: String(job.original_name || job.id).slice(0, 18),
      vehicles: v,
      pedestrians: p,
      alerts: a,
      motion_avg: motionAvg,
    });
  }

  const alertFrequencyMap: Record<string, number> = {};
  let proximityAlerts = 0;
  let highSeverityCount = 0;
  let mediumSeverityCount = 0;

  for (const al of alerts) {
    const cat = String(al.category || 'Other');
    alertFrequencyMap[cat] = (alertFrequencyMap[cat] ?? 0) + 1;
    if (cat === 'Proximity concern' || cat === 'Vehicle approaching') proximityAlerts += 1;
    if (al.severity === 'high') highSeverityCount += 1;
    if (al.severity === 'medium') mediumSeverityCount += 1;
  }

  // Honest traffic status assessment
  let trafficStatus: 'low' | 'medium' | 'high' | 'insufficient' = 'insufficient';
  let trafficStatusLabel = 'Insufficient data';
  if (totalVehicles + totalPedestrians > 0) {
    if (highSeverityCount > 0) {
      trafficStatus = 'high';
      trafficStatusLabel = 'High proximity concern';
    } else if (mediumSeverityCount > 0 || proximityAlerts > 0) {
      trafficStatus = 'medium';
      trafficStatusLabel = 'Medium proximity concern';
    } else {
      trafficStatus = 'low';
      trafficStatusLabel = 'Low proximity concern';
    }
  }

  res.json({
    summary: {
      total_vehicles: totalVehicles,
      total_pedestrians: totalPedestrians,
      total_alerts: alerts.length,
      proximity_alerts: proximityAlerts,
      processed_videos: processedVideos,
      total_videos: jobs.length,
      active_jobs: activeJobsSet.size,
      traffic_status: trafficStatus,
      traffic_status_label: trafficStatusLabel,
      last_voice_warning: voiceRows[0]
        ? {
            id: voiceRows[0].id,
            language: voiceRows[0].language,
            message: voiceRows[0].message,
            status: voiceRows[0].status,
            provider: voiceRows[0].provider,
            created_at: voiceRows[0].created_at,
          }
        : null,
    },
    vehicle_category_distribution: Object.entries(categoryDist).map(([name, count]) => ({ name, count })),
    alert_frequency: Object.entries(alertFrequencyMap).map(([category, count]) => ({ category, count })),
    activity_timeline: activityTimeline,
    model_prediction_distribution: Object.entries(predictionDist).map(([label, count]) => ({ label, count })),
    video_stats: jobs.slice().reverse().map((j) => ({
      id: j.id,
      original_name: j.original_name,
      status: j.status,
      processor_backend: j.processor_backend,
      duration_sec: j.duration_sec,
      frames_analyzed: j.frames_analyzed,
      vehicle_count: j.vehicle_count,
      pedestrian_count: j.pedestrian_count,
      alert_count: j.alert_count,
      created_at: j.created_at,
    })),
    disclaimer: SAFETY_DISCLAIMER,
  });
});

// Settings
app.get('/api/settings', async (_req: Request, res: Response) => {
  const settings = getAllSettings();
  const [pyHealth, modelStatus] = await Promise.all([
    fetchPythonBackend<Record<string, unknown>>('/api/health', { timeoutMs: 1200 }),
    getModelStatus(),
  ]);
  res.json({
    settings,
    connections: {
      sarvam_api_configured: Boolean(process.env.SARVAM_API_KEY?.trim()),
      python_backend_connected: pyHealth.ok,
      model_status: modelStatus.status,
      model_available: Boolean(modelStatus.available),
      model_file_present: Boolean(modelStatus.model_file_present),
    },
  });
});

app.post('/api/settings', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const sanitized: Record<string, string | number | boolean> = {};

  if (body.language === 'en-IN' || body.language === 'ta-IN') sanitized.language = body.language;
  if (typeof body.voice_enabled === 'boolean') sanitized.voice_enabled = body.voice_enabled;
  if (typeof body.enable_tracking === 'boolean') sanitized.enable_tracking = body.enable_tracking;
  if (body.cooldown_seconds !== undefined) {
    const v = Number(body.cooldown_seconds);
    if (Number.isFinite(v)) sanitized.cooldown_seconds = Math.max(0, Math.min(120, Math.round(v)));
  }
  if (body.confidence_threshold !== undefined) {
    const v = Number(body.confidence_threshold);
    if (Number.isFinite(v)) sanitized.confidence_threshold = Number(Math.max(0.1, Math.min(0.95, v)).toFixed(2));
  }
  if (body.proximity_threshold !== undefined) {
    const v = Number(body.proximity_threshold);
    if (Number.isFinite(v)) sanitized.proximity_threshold = Number(Math.max(0.05, Math.min(0.8, v)).toFixed(2));
  }
  if (body.max_upload_mb !== undefined) {
    const v = Number(body.max_upload_mb);
    if (Number.isFinite(v)) sanitized.max_upload_mb = Math.max(10, Math.min(200, Math.round(v)));
  }
  if (body.frame_stride !== undefined) {
    const v = Number(body.frame_stride);
    if (Number.isFinite(v)) sanitized.frame_stride = Math.max(1, Math.min(30, Math.round(v)));
  }
  if (body.sarvam_model === 'bulbul:v4-flash' || body.sarvam_model === 'bulbul:v3') {
    sanitized.sarvam_model = body.sarvam_model;
  }
  if (typeof body.sarvam_speaker_ta === 'string' && /^[a-zA-Z0-9_-]{2,48}$/.test(body.sarvam_speaker_ta)) {
    sanitized.sarvam_speaker_ta = body.sarvam_speaker_ta;
  }
  if (typeof body.sarvam_speaker_en === 'string' && /^[a-zA-Z0-9_-]{2,48}$/.test(body.sarvam_speaker_en)) {
    sanitized.sarvam_speaker_en = body.sarvam_speaker_en;
  }
  if (typeof body.python_backend_url === 'string' && body.python_backend_url.trim()) {
    const checked = getAllowedPythonBackendUrl(body.python_backend_url.trim());
    if (!checked) {
      res.status(400).json({ error: 'Python backend URL must be a valid loopback URL (localhost or 127.0.0.1) or match PYTHON_BACKEND_URL.' });
      return;
    }
    sanitized.python_backend_url = checked;
  }

  const updated = saveSettings(sanitized);
  res.json({ settings: updated, saved: true });
});

// Structured JSON event logs
app.get('/api/logs', (_req: Request, res: Response) => {
  try {
    if (!fs.existsSync(EVENT_LOG_PATH)) {
      res.json({ logs: [] });
      return;
    }
    const content = fs.readFileSync(EVENT_LOG_PATH, 'utf8').trim();
    if (!content) {
      res.json({ logs: [] });
      return;
    }
    const lines = content.split('\n').slice(-80).reverse();
    const logs = lines
      .map((line) => {
        try {
          return JSON.parse(line) as Record<string, unknown>;
        } catch {
          return null;
        }
      })
      .filter((item): item is Record<string, unknown> => item !== null);
    res.json({ logs });
  } catch {
    res.json({ logs: [] });
  }
});

// Fallback for unknown /api/* routes
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// ---------------------------------------------------------------------------
// Mount Vite middlewares in dev / static dist in production
// ---------------------------------------------------------------------------
async function startServer(): Promise<void> {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    logEvent('server_started', { port: PORT, mode: process.env.NODE_ENV || 'development' });
    console.log(`PedSafely server running at http://0.0.0.0:${PORT}`);
  });
}

void startServer();
