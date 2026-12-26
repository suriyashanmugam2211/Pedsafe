import { useEffect, useRef, useState } from 'react';
import {
  Download,
  FileVideo,
  Play,
  Trash2,
  Upload,
  AlertCircle,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../services/api';
import type { HealthResponse, PedSafelySettings, VideoJob } from '../types';

interface VideoMonitoringPageProps {
  jobs: VideoJob[];
  health: HealthResponse | null;
  settings: PedSafelySettings | null;
  onRefreshAll: () => Promise<void>;
}

const ACCEPTED_EXTENSIONS = ['.mp4', '.webm', '.mov', '.avi', '.mkv'];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function VideoMonitoringPage({
  jobs,
  health,
  settings,
  onRefreshAll,
}: VideoMonitoringPageProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(jobs[0]?.id ?? null);
  const [selectedJob, setSelectedJob] = useState<VideoJob | null>(jobs[0] ?? null);
  const [uploading, setUploading] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [videoTime, setVideoTime] = useState(0);
  const [showOverlay, setShowOverlay] = useState(true);
  const [viewSource, setViewSource] = useState<'processed' | 'original'>('processed');

  useEffect(() => {
    if (!selectedJobId && jobs.length > 0) {
      setSelectedJobId(jobs[0].id);
      setSelectedJob(jobs[0]);
    } else if (selectedJobId) {
      const match = jobs.find((j) => j.id === selectedJobId) ?? null;
      if (match) setSelectedJob(match);
    }
  }, [jobs, selectedJobId]);

  // Poll active processing job
  useEffect(() => {
    if (!processingId) return;
    let active = true;
    const timer = window.setInterval(async () => {
      try {
        const st = await api.getJobStatus(processingId);
        if (!active) return;
        setSelectedJob((prev) =>
          prev && prev.id === processingId
            ? {
                ...prev,
                status: st.status,
                progress: st.progress,
                status_message: st.status_message,
                error_message: st.error_message,
                processor_backend: st.processor_backend,
              }
            : prev,
        );
        if (st.status === 'completed' || st.status === 'failed') {
          window.clearInterval(timer);
          setProcessingId(null);
          const full = await api.getJobResult(processingId);
          if (active) setSelectedJob(full);
          await onRefreshAll();
          if (st.status === 'completed') {
            setNotice('Video processing finished. Results and event logs are saved to SQLite.');
            setViewSource('processed');
          } else {
            setError(st.error_message || 'Video processing failed.');
          }
        }
      } catch (err) {
        window.clearInterval(timer);
        setProcessingId(null);
        setError(err instanceof Error ? err.message : 'Lost connection while polling processing status.');
      }
    }, 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [processingId, onRefreshAll]);

  async function handleFileSelect(file: File | null) {
    if (!file) return;
    setError(null);
    setNotice(null);

    const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
    if (!ACCEPTED_EXTENSIONS.includes(ext)) {
      setError(`Unsupported format "${ext}". Please upload MP4, WebM, MOV, AVI, or MKV.`);
      return;
    }

    const maxMb = settings?.max_upload_mb ?? 100;
    if (file.size > maxMb * 1024 * 1024) {
      setError(`File exceeds the configured ${maxMb} MB upload limit.`);
      return;
    }

    setUploading(true);
    try {
      const created = await api.uploadVideo(file);
      setSelectedJobId(created.id);
      setSelectedJob(created);
      setViewSource('original');
      setNotice(`Uploaded "${created.original_name}" and verified stream metadata via ffprobe.`);
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Video upload failed.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleProcess(job: VideoJob) {
    setError(null);
    setNotice(null);
    try {
      await api.processVideo(job.id);
      setSelectedJobId(job.id);
      setProcessingId(job.id);
      setSelectedJob({ ...job, status: 'queued', progress: 2, status_message: 'Queued for processing…' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start processing job.');
    }
  }

  async function handleDelete(job: VideoJob) {
    setError(null);
    setNotice(null);
    try {
      await api.deleteJob(job.id);
      if (selectedJobId === job.id) {
        const next = jobs.find((j) => j.id !== job.id) ?? null;
        setSelectedJobId(next?.id ?? null);
        setSelectedJob(next);
      }
      setNotice(`Deleted job ${job.id} and associated files.`);
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete job.');
    }
  }

  const activeDetections =
    selectedJob && selectedJob.detections.length > 0
      ? selectedJob.detections.filter((d) => Math.abs(d.timestamp_sec - videoTime) <= 0.45)
      : [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">Video Monitoring</h1>
          <p className="mt-1 text-sm text-slate-400">
            Upload, inspect, process, and review traffic footage with detection &amp; proximity event logging.
          </p>
        </div>
        <div className="text-xs text-slate-400">
          {health?.python_backend_connected
            ? 'Active pipeline: OpenCV + pretrained YOLO COCO + ByteTrack'
            : 'Active pipeline: FFmpeg video inspector (connect Python backend for YOLO + ByteTrack)'}
        </div>
      </div>

      {/* Feedback alerts */}
      {error && (
        <div className="flex items-start gap-2.5 rounded-lg border border-red-500/35 bg-red-950/30 px-4 py-3 text-xs text-red-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-start gap-2.5 rounded-lg border border-emerald-500/35 bg-emerald-950/25 px-4 py-3 text-xs text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {/* Upload Dropzone */}
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const f = e.dataTransfer.files?.[0] ?? null;
          void handleFileSelect(f);
        }}
        className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#24385D] bg-[#0B1324] px-6 py-8 text-center transition-colors hover:border-cyan-400/50"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".mp4,.webm,.mov,.avi,.mkv,video/*"
          className="hidden"
          onChange={(e) => void handleFileSelect(e.target.files?.[0] ?? null)}
        />
        {uploading ? (
          <Loader2 className="h-7 w-7 animate-spin text-cyan-400" aria-hidden="true" />
        ) : (
          <Upload className="h-7 w-7 text-cyan-400" aria-hidden="true" />
        )}
        <p className="mt-3 text-sm font-medium text-slate-100">
          {uploading ? 'Validating video stream…' : 'Drop a traffic video here or browse'}
        </p>
        <p className="mt-1 text-xs text-slate-400">
          Supported: MP4, WebM, MOV, AVI, MKV · Max {settings?.max_upload_mb ?? 100} MB · Targets Person, Bicycle, Car, Motorcycle, Bus, Truck
        </p>
        <button
          type="button"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
          className="mt-4 rounded-lg bg-cyan-400 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-300 disabled:opacity-50"
        >
          Select Video File
        </button>
      </div>

      {/* Jobs list + Viewer split */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Uploaded videos queue */}
        <div className="rounded-xl border border-[#1B2A47] bg-[#0B1324] overflow-hidden">
          <div className="border-b border-[#172540] px-5 py-3.5">
            <h2 className="text-sm font-semibold text-slate-100">Uploaded Videos ({jobs.length})</h2>
          </div>
          {jobs.length === 0 ? (
            <div className="px-5 py-10 text-center text-xs text-slate-500">
              No videos uploaded yet.
            </div>
          ) : (
            <div className="divide-y divide-[#172540] max-h-[540px] overflow-y-auto">
              {jobs.map((job) => {
                const isSelected = selectedJob?.id === job.id;
                return (
                  <button
                    key={job.id}
                    type="button"
                    onClick={() => {
                      setSelectedJobId(job.id);
                      setSelectedJob(job);
                      setViewSource(job.processed_url ? 'processed' : 'original');
                      setVideoTime(0);
                    }}
                    className={`flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors ${
                      isSelected ? 'bg-[#111F38]' : 'hover:bg-[#0D172B]'
                    }`}
                  >
                    <FileVideo
                      className={`mt-0.5 h-4 w-4 shrink-0 ${isSelected ? 'text-cyan-300' : 'text-slate-500'}`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-slate-100">{job.original_name}</p>
                      <p className="mt-0.5 text-xs text-slate-400 font-mono tabular-nums">
                        {job.status} · {formatBytes(job.file_size)} · {job.duration_sec ? `${job.duration_sec}s` : '—'}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Active Job Workspace */}
        <div className="xl:col-span-2 space-y-6">
          {selectedJob ? (
            <>
              <div className="rounded-xl border border-[#1B2A47] bg-[#0B1324] overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#172540] px-5 py-3.5">
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-semibold text-slate-100">
                      {selectedJob.original_name}
                    </h2>
                    <p className="text-xs text-slate-400 font-mono tabular-nums">
                      {selectedJob.id} · {selectedJob.processor_backend} ·{' '}
                      {selectedJob.width && selectedJob.height ? `${selectedJob.width}×${selectedJob.height}` : '—'} ·{' '}
                      {selectedJob.fps ? `${selectedJob.fps} fps` : '—'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {selectedJob.processed_url && (
                      <div className="flex items-center rounded-lg bg-[#080F1E] p-0.5 border border-[#1B2A47]">
                        <button
                          type="button"
                          onClick={() => setViewSource('processed')}
                          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                            viewSource === 'processed' ? 'bg-cyan-500/15 text-cyan-200' : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          Processed
                        </button>
                        <button
                          type="button"
                          onClick={() => setViewSource('original')}
                          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                            viewSource === 'original' ? 'bg-cyan-500/15 text-cyan-200' : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          Original
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={selectedJob.status === 'processing' || selectedJob.status === 'queued'}
                      onClick={() => void handleProcess(selectedJob)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-400 px-3 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-300 disabled:opacity-50 whitespace-nowrap"
                    >
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{selectedJob.status === 'completed' ? 'Re-process' : 'Process Video'}</span>
                    </button>
                    {selectedJob.download_url && (
                      <a
                        href={selectedJob.download_url}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#24385D] bg-[#0F1A30] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-400/40 whitespace-nowrap"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Download</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDelete(selectedJob)}
                      aria-label="Delete video job"
                      className="rounded-lg border border-[#24385D] bg-[#0F1A30] p-1.5 text-slate-400 hover:border-red-500/40 hover:text-red-300"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Progress Bar */}
                {(selectedJob.status === 'queued' || selectedJob.status === 'processing') && (
                  <div className="border-b border-[#172540] bg-[#080F1E] px-5 py-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-cyan-200">{selectedJob.status_message || 'Processing…'}</span>
                      <span className="font-mono tabular-nums text-cyan-300">{selectedJob.progress}%</span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#15233E]">
                      <div
                        className="h-full bg-cyan-400 transition-all duration-300"
                        style={{ width: `${Math.max(3, selectedJob.progress)}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Video Player with optional live SVG detection overlay */}
                <div className="relative bg-black">
                  <video
                    key={`${selectedJob.id}-${viewSource}`}
                    src={viewSource === 'processed' && selectedJob.processed_url ? selectedJob.processed_url : selectedJob.uploaded_url}
                    poster={selectedJob.thumbnail_url || undefined}
                    controls
                    playsInline
                    onTimeUpdate={(e) => setVideoTime(e.currentTarget.currentTime)}
                    className="max-h-[420px] w-full object-contain"
                  />
                  {showOverlay && activeDetections.length > 0 && selectedJob.width && selectedJob.height && (
                    <svg
                      viewBox={`0 0 ${selectedJob.width} ${selectedJob.height}`}
                      className="pointer-events-none absolute inset-0 h-full w-full"
                    >
                      {activeDetections.map((det, idx) => {
                        const [x1, y1, x2, y2] = det.bbox;
                        const isPed = det.class_name === 'Person';
                        const stroke = isPed ? '#22d3ee' : '#3b82f6';
                        return (
                          <g key={`${det.frame_index}-${idx}`}>
                            <rect
                              x={x1}
                              y={y1}
                              width={Math.max(4, x2 - x1)}
                              height={Math.max(4, y2 - y1)}
                              fill="none"
                              stroke={stroke}
                              strokeWidth={Math.max(2, selectedJob.width! / 320)}
                            />
                            <text
                              x={x1 + 4}
                              y={Math.max(18, y1 - 6)}
                              fill={stroke}
                              fontSize={Math.max(14, selectedJob.width! / 48)}
                              fontFamily="JetBrains Mono, monospace"
                            >
                              {det.class_name}
                              {det.tracking_id !== null ? ` #${det.tracking_id}` : ''} {(det.confidence * 100).toFixed(0)}%
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  )}
                </div>

                {/* Metadata strip */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#172540] bg-[#080F1E] px-5 py-3 text-xs text-slate-400">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
                    <span>Frames analyzed: {selectedJob.frames_analyzed}</span>
                    <span aria-hidden="true">·</span>
                    <span>Vehicles: {selectedJob.vehicle_count}</span>
                    <span aria-hidden="true">·</span>
                    <span>Pedestrians: {selectedJob.pedestrian_count}</span>
                    <span aria-hidden="true">·</span>
                    <span>Events: {selectedJob.alert_count}</span>
                  </div>
                  {selectedJob.detections.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowOverlay((v) => !v)}
                      className="text-xs font-medium text-cyan-300 hover:text-cyan-200"
                    >
                      {showOverlay ? 'Hide bounding boxes' : 'Show bounding boxes'}
                    </button>
                  )}
                </div>

                {selectedJob.status_message && selectedJob.status === 'completed' && (
                  <div className="border-t border-[#172540] px-5 py-3 text-xs text-slate-300">
                    {selectedJob.status_message}
                  </div>
                )}
              </div>

              {/* Frame motion delta chart (real FFmpeg frame analysis) */}
              {selectedJob.motion_profile.length > 0 && (
                <div className="rounded-xl border border-[#1B2A47] bg-[#0B1324] p-5">
                  <h3 className="text-sm font-semibold text-slate-100">Frame-to-Frame Motion Delta Profile</h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Measured from decoded grayscale frames via FFmpeg (not object speed or physical distance).
                  </p>
                  <div className="mt-4 h-48 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={selectedJob.motion_profile}>
                        <CartesianGrid stroke="#172540" strokeDasharray="3 3" />
                        <XAxis dataKey="label" stroke="#64748b" tick={{ fontSize: 11 }} />
                        <YAxis stroke="#64748b" tick={{ fontSize: 11 }} unit="%" />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#0B1324',
                            border: '1px solid #1E3152',
                            borderRadius: '8px',
                            fontSize: '12px',
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="motion_index"
                          name="Pixel motion delta"
                          stroke="#22D3EE"
                          fill="#22D3EE"
                          fillOpacity={0.14}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {/* Sampled Keyframes */}
              {selectedJob.keyframes.length > 0 && (
                <div className="rounded-xl border border-[#1B2A47] bg-[#0B1324] p-5">
                  <h3 className="text-sm font-semibold text-slate-100">Extracted Keyframes</h3>
                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {selectedJob.keyframes.map((kf) => (
                      <div key={kf.filename} className="overflow-hidden rounded-lg border border-[#172540] bg-[#060B16]">
                        <img
                          src={kf.url}
                          alt={`Frame at ${kf.timestamp_sec} seconds`}
                          className="aspect-video w-full object-cover"
                        />
                        <p className="px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-400">
                          t = {kf.timestamp_sec.toFixed(2)}s
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Proximity / Detection Details Table */}
              <div className="rounded-xl border border-[#1B2A47] bg-[#0B1324] p-5">
                <h3 className="text-sm font-semibold text-slate-100">Detection &amp; Proximity Results</h3>
                <p className="mt-1 text-xs text-slate-400">
                  YOLO uses standard pretrained COCO weights unless separately fine-tuned (not claimed to be trained on INDRA). Image-space distances are approximate visual measurements, not metres.
                </p>
                {selectedJob.proximity_events.length > 0 ? (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#172540] text-slate-400">
                        <tr>
                          <th className="py-2 pr-4 font-medium">Time</th>
                          <th className="py-2 pr-4 font-medium">Objects</th>
                          <th className="py-2 pr-4 font-medium">Track ID</th>
                          <th className="py-2 pr-4 font-medium">Image-Space Distance</th>
                          <th className="py-2 font-medium">Concern Level</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#172540] font-mono tabular-nums text-slate-200">
                        {selectedJob.proximity_events.map((ev, i) => (
                          <tr key={i}>
                            <td className="py-2.5 pr-4">{ev.timestamp_sec?.toFixed(2) ?? '—'}s</td>
                            <td className="py-2.5 pr-4 font-sans">{ev.objects.join(' + ')}</td>
                            <td className="py-2.5 pr-4">{ev.tracking_id || '—'}</td>
                            <td className="py-2.5 pr-4">
                              {ev.distance_px}px ({(ev.normalized_distance * 100).toFixed(1)}% diag)
                            </td>
                            <td className="py-2.5 font-sans capitalize">{ev.severity} proximity concern</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="mt-4 text-xs text-slate-500">
                    {selectedJob.processor_backend === 'python-fastapi-yolo'
                      ? 'No pedestrian-vehicle proximity events crossed the configured threshold in this video.'
                      : 'No COCO bounding-box detections were run because the standalone Python FastAPI backend (Ultralytics YOLO + ByteTrack) is not connected. Start backend/main.py locally to unlock live object detection and tracking.'}
                  </p>
                )}
              </div>
            </>
          ) : (
            <div className="flex min-h-[340px] flex-col items-center justify-center rounded-xl border border-[#1B2A47] bg-[#0B1324] px-6 py-12 text-center">
              <FileVideo className="h-8 w-8 text-slate-600" aria-hidden="true" />
              <p className="mt-3 text-sm font-medium text-slate-200">Select or upload a video</p>
              <p className="mt-1 text-xs text-slate-400">
                Real metadata, keyframes, motion profiles, and detections will appear here.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
