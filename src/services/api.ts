import type {
  AlertItem,
  AnalyticsResponse,
  EventLogEntry,
  HealthResponse,
  ModelPrediction,
  ModelStatusResponse,
  PedSafelySettings,
  SettingsResponse,
  SupportedLanguage,
  VideoJob,
  VoiceHistoryItem,
  VoiceResponse,
} from '../types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const errMsg =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed with HTTP ${res.status}`;
    const error = new Error(errMsg) as Error & { status?: number; payload?: unknown };
    error.status = res.status;
    error.payload = data;
    throw error;
  }
  return data as T;
}

export const api = {
  getHealth: () => requestJson<HealthResponse>('/api/health'),
  getModelStatus: () => requestJson<ModelStatusResponse>('/api/model/status'),
  predictModel: async (features: Record<string, number | null>): Promise<{ ok: boolean; status: number; data: ModelPrediction & { error?: string; missing_features?: string[] } }> => {
    const res = await fetch('/api/model/predict', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(features),
    });
    const data = (await res.json()) as ModelPrediction & { error?: string; missing_features?: string[] };
    return { ok: res.ok, status: res.status, data };
  },
  listJobs: () => requestJson<{ jobs: VideoJob[] }>('/api/video/jobs'),
  uploadVideo: (file: File) => {
    const form = new FormData();
    form.append('video', file);
    return requestJson<VideoJob>('/api/video/upload', {
      method: 'POST',
      body: form,
    });
  },
  processVideo: (jobId: string) =>
    requestJson<{ job_id: string; status: string; message: string }>('/api/video/process', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ job_id: jobId }),
    }),
  getJobStatus: (jobId: string) =>
    requestJson<{
      id: string;
      status: VideoJob['status'];
      progress: number;
      status_message: string | null;
      error_message: string | null;
      processor_backend: string;
    }>(`/api/video/status/${encodeURIComponent(jobId)}`),
  getJobResult: (jobId: string) => requestJson<VideoJob>(`/api/video/result/${encodeURIComponent(jobId)}`),
  deleteJob: (jobId: string) =>
    requestJson<{ deleted: boolean }>(`/api/video/${encodeURIComponent(jobId)}`, { method: 'DELETE' }),
  generateVoice: async (payload: { message: string; language: SupportedLanguage; alert_id?: string | null }): Promise<{ status: number; data: VoiceResponse }> => {
    const res = await fetch('/api/voice/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as VoiceResponse;
    return { status: res.status, data };
  },
  testVoice: async (payload: { message?: string; language: SupportedLanguage }): Promise<{ status: number; data: VoiceResponse }> => {
    const res = await fetch('/api/voice/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as VoiceResponse;
    return { status: res.status, data };
  },
  logVoiceFallback: (payload: { message: string; language: SupportedLanguage }) =>
    requestJson<{ id: string }>('/api/voice/fallback-log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  getVoiceHistory: () =>
    requestJson<{ history: VoiceHistoryItem[]; sarvam_api_configured: boolean }>('/api/voice/history'),
  getAlerts: (params: { search?: string; category?: string; severity?: string; from?: string; to?: string }) => {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.category && params.category !== 'all') qs.set('category', params.category);
    if (params.severity && params.severity !== 'all') qs.set('severity', params.severity);
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson<{ alerts: AlertItem[]; total: number }>(`/api/alerts${suffix}`);
  },
  getAlertsExportUrl: (params: { search?: string; category?: string; severity?: string; from?: string; to?: string }) => {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.category && params.category !== 'all') qs.set('category', params.category);
    if (params.severity && params.severity !== 'all') qs.set('severity', params.severity);
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    return `/api/alerts/export${qs.toString() ? `?${qs.toString()}` : ''}`;
  },
  getAnalytics: () => requestJson<AnalyticsResponse>('/api/analytics'),
  getSettings: () => requestJson<SettingsResponse>('/api/settings'),
  saveSettings: (updates: Partial<PedSafelySettings>) =>
    requestJson<{ settings: PedSafelySettings; saved: boolean }>('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    }),
  getLogs: () => requestJson<{ logs: EventLogEntry[] }>('/api/logs'),
};
