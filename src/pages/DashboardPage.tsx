import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  AreaChart,
  Area,
} from 'recharts';
import { ArrowRight, Upload, Volume2 } from 'lucide-react';
import type {
  AnalyticsResponse,
  HealthResponse,
  PageId,
  PedSafelySettings,
  VideoJob,
  VoiceHistoryItem,
} from '../types';
import { VoiceWaveIcon } from '../components/VoiceWaveIcon';

interface DashboardPageProps {
  analytics: AnalyticsResponse | null;
  health: HealthResponse | null;
  jobs: VideoJob[];
  voiceHistory: VoiceHistoryItem[];
  settings: PedSafelySettings | null;
  loading: boolean;
  onNavigate: (page: PageId) => void;
}

export function DashboardPage({
  analytics,
  health,
  jobs,
  voiceHistory,
  settings,
  loading,
  onNavigate,
}: DashboardPageProps) {
  const summary = analytics?.summary;
  const latestJob = useMemo(
    () => jobs.find((j) => j.status === 'completed') ?? jobs[0] ?? null,
    [jobs],
  );
  const lastVoice = voiceHistory[0] ?? null;

  const trafficStatusColor =
    summary?.traffic_status === 'high'
      ? 'text-red-400'
      : summary?.traffic_status === 'medium'
        ? 'text-amber-400'
        : summary?.traffic_status === 'low'
          ? 'text-emerald-400'
          : 'text-slate-300';

  const kpis = [
    {
      label: 'Total vehicles detected',
      value: summary ? String(summary.total_vehicles) : '0',
      sub: health?.python_backend_connected ? 'YOLO + ByteTrack' : 'Requires YOLO backend',
    },
    {
      label: 'Total pedestrians detected',
      value: summary ? String(summary.total_pedestrians) : '0',
      sub: health?.python_backend_connected ? 'Person class' : 'Requires YOLO backend',
    },
    {
      label: 'Proximity alerts',
      value: summary ? String(summary.proximity_alerts) : '0',
      sub: `${summary?.total_alerts ?? 0} total events logged`,
    },
    {
      label: 'Monitoring status',
      value: summary && summary.active_jobs > 0 ? 'Processing' : 'Idle',
      sub: `${summary?.active_jobs ?? 0} active job${(summary?.active_jobs ?? 0) === 1 ? '' : 's'}`,
    },
    {
      label: 'Processed videos',
      value: summary ? String(summary.processed_videos) : '0',
      sub: `${summary?.total_videos ?? 0} uploaded total`,
    },
  ];

  const hasChartData = (analytics?.activity_timeline.length ?? 0) > 0;
  const hasCategoryData = (analytics?.vehicle_category_distribution.length ?? 0) > 0;
  const hasAlertData = (analytics?.alert_frequency.length ?? 0) > 0;

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            Traffic Intelligence Overview
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            All metrics are queried directly from the SQLite backend.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-400">
          <span>{health?.python_backend_connected ? 'YOLO backend connected' : 'FFmpeg inspector active'}</span>
          {health?.model_available && (
            <>
              <span aria-hidden="true">·</span>
              <span>ML model loaded</span>
            </>
          )}
          {health?.sarvam_api_configured && (
            <>
              <span aria-hidden="true">·</span>
              <span>Sarvam voice ready</span>
            </>
          )}
        </div>
      </div>

      {/* Overview KPI strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {kpis.map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-[#1B2A47] bg-[#0B1324] px-5 py-4"
          >
            <p className="text-xs font-medium text-slate-400">{item.label}</p>
            <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-100">
              {loading ? '—' : item.value}
            </p>
            <p className="mt-1.5 text-xs text-slate-500">{item.sub}</p>
          </div>
        ))}
      </div>

      {/* Primary Monitoring Split */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3 items-stretch">
        {/* Live Monitoring Panel */}
        <div className="xl:col-span-2 flex flex-col rounded-xl border border-[#1B2A47] bg-[#0B1324] overflow-hidden">
          <div className="flex items-center justify-between gap-4 border-b border-[#172540] px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Monitoring Preview</h2>
              <p className="text-xs text-slate-400">
                {latestJob
                  ? `${latestJob.original_name} · ${latestJob.processor_backend} · ${latestJob.status}`
                  : 'No traffic video uploaded yet'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('video')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/35 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-200 transition-colors hover:bg-cyan-500/20 whitespace-nowrap shrink-0"
            >
              <span>Open Video Module</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="relative flex-1 bg-[#050A14] min-h-[300px] flex items-center justify-center">
            {latestJob ? (
              <div className="w-full">
                <video
                  src={latestJob.processed_url || latestJob.uploaded_url}
                  poster={latestJob.thumbnail_url || undefined}
                  controls
                  playsInline
                  className="max-h-[360px] w-full object-contain bg-black"
                />
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[#172540] bg-[#080F1E] px-5 py-2.5 text-xs text-slate-400 font-mono tabular-nums">
                  <span>
                    Resolution: {latestJob.width && latestJob.height ? `${latestJob.width}×${latestJob.height}` : 'Unknown'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>FPS: {latestJob.fps ?? '—'}</span>
                  <span aria-hidden="true">·</span>
                  <span>Vehicles: {latestJob.vehicle_count}</span>
                  <span aria-hidden="true">·</span>
                  <span>Pedestrians: {latestJob.pedestrian_count}</span>
                  <span aria-hidden="true">·</span>
                  <span>Detections: {latestJob.detections.length}</span>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <Upload className="h-8 w-8 text-slate-600" aria-hidden="true" />
                <h3 className="mt-4 text-sm font-medium text-slate-200">
                  No traffic footage loaded
                </h3>
                <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-400">
                  Upload an MP4, WebM, MOV, AVI, or MKV traffic video to inspect metadata, extract keyframes, measure motion deltas, or run YOLO detection and ByteTrack tracking when the Python backend is connected.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('video')}
                  className="mt-5 rounded-lg bg-cyan-400 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-300"
                >
                  Upload Traffic Video
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right column: Traffic Status + Voice Agent Status */}
        <div className="flex flex-col gap-6">
          <div className="rounded-xl border border-[#1B2A47] bg-[#0B1324] p-5">
            <h2 className="text-sm font-semibold text-slate-100">Traffic Status</h2>
            <p className={`mt-3 text-xl font-semibold tracking-tight ${trafficStatusColor}`}>
              {summary?.traffic_status_label || 'Insufficient data'}
            </p>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              {summary && summary.total_vehicles + summary.total_pedestrians > 0
                ? 'Assessment reflects recorded image-space proximity events only. Never guarantees safe crossing.'
                : 'Insufficient detection data. Process a video with the Python YOLO + ByteTrack backend to evaluate proximity concern.'}
            </p>
            <div className="mt-4 border-t border-[#172540] pt-3 grid grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-slate-500">Confidence threshold</span>
                <p className="mt-0.5 font-mono tabular-nums text-slate-200">
                  {settings ? settings.confidence_threshold.toFixed(2) : '0.45'}
                </p>
              </div>
              <div>
                <span className="text-slate-500">Proximity ratio</span>
                <p className="mt-0.5 font-mono tabular-nums text-slate-200">
                  {settings ? settings.proximity_threshold.toFixed(2) : '0.22'}
                </p>
              </div>
            </div>
          </div>

          <div className="flex-1 flex flex-col justify-between rounded-xl border border-[#1B2A47] bg-[#0B1324] p-5">
            <div>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">Voice Agent Status</h2>
                  <p className="mt-1 text-xs text-slate-400">
                    {settings?.language === 'ta-IN' ? 'Tamil (ta-IN)' : 'Indian English (en-IN)'}
                    <span aria-hidden="true"> · </span>
                    {health?.sarvam_api_configured
                      ? 'Sarvam AI ready'
                      : health?.backup_tts_configured
                        ? 'Backup TTS ready'
                        : 'Pending voice setup'}
                  </p>
                </div>
                <VoiceWaveIcon
                  active={Boolean(health?.voice_tts_ready && settings?.voice_enabled)}
                  muted={!settings?.voice_enabled}
                  size="sm"
                />
              </div>

              <div className="mt-4 border-t border-[#172540] pt-3">
                <p className="text-xs text-slate-500">Last spoken warning</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-200 line-clamp-3">
                  {lastVoice ? lastVoice.message : 'No voice warning generated yet.'}
                </p>
                {lastVoice && (
                  <p className="mt-1.5 text-xs text-slate-500 font-mono">
                    {lastVoice.provider} · {lastVoice.status}
                  </p>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('voice')}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#24385D] bg-[#0F1A30] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-cyan-400/40 hover:text-cyan-200"
            >
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Open Voice Assistant</span>
            </button>
          </div>
        </div>
      </div>

      {/* Analytics snapshot charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Traffic Activity Over Time */}
        <div className="lg:col-span-2 rounded-xl border border-[#1B2A47] bg-[#0B1324] p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Traffic Activity Over Processed Videos</h2>
              <p className="text-xs text-slate-400">Vehicles, pedestrians, and mean motion index per job</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="text-xs font-medium text-cyan-300 hover:text-cyan-200 whitespace-nowrap"
            >
              Full Analytics
            </button>
          </div>
          {hasChartData ? (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={analytics?.activity_timeline}>
                  <CartesianGrid stroke="#172540" strokeDasharray="3 3" />
                  <XAxis dataKey="label" stroke="#64748b" tick={{ fontSize: 11 }} />
                  <YAxis stroke="#64748b" tick={{ fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0B1324',
                      border: '1px solid #1E3152',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Area type="monotone" dataKey="vehicles" name="Vehicles" stroke="#22D3EE" fill="#22D3EE" fillOpacity={0.14} />
                  <Area type="monotone" dataKey="pedestrians" name="Pedestrians" stroke="#3B82F6" fill="#3B82F6" fillOpacity={0.14} />
                  <Area type="monotone" dataKey="motion_avg" name="Motion delta (%)" stroke="#F59E0B" fill="#F59E0B" fillOpacity={0.08} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex h-56 items-center justify-center rounded-lg border border-dashed border-[#1B2A47] text-xs text-slate-500">
              No processed video data yet. Upload and process footage to populate this timeline.
            </div>
          )}
        </div>

        {/* Alert Frequency & Categories */}
        <div className="rounded-xl border border-[#1B2A47] bg-[#0B1324] p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-slate-100">Alert & Category Summary</h2>
            <p className="text-xs text-slate-400">
              {hasCategoryData ? 'Vehicle category distribution' : 'Alert frequency by category'}
            </p>
          </div>
          {hasCategoryData || hasAlertData ? (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={
                    hasCategoryData
                      ? (analytics?.vehicle_category_distribution ?? [])
                      : (analytics?.alert_frequency ?? []).map((item) => ({
                          name: item.category,
                          count: item.count,
                        }))
                  }
                  layout="vertical"
                  margin={{ left: 8, right: 16 }}
                >
                  <CartesianGrid stroke="#172540" strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} stroke="#64748b" tick={{ fontSize: 11 }} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={120}
                    stroke="#94a3b8"
                    tick={{ fontSize: 11 }}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0B1324',
                      border: '1px solid #1E3152',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="count" name="Count" fill="#22D3EE" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex h-56 items-center justify-center rounded-lg border border-dashed border-[#1B2A47] text-xs text-slate-500 text-center px-4">
              No detections or monitoring events logged yet.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
