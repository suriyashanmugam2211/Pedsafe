import { useEffect, useState } from 'react';
import { CheckCircle2, Save, AlertCircle } from 'lucide-react';
import { api } from '../services/api';
import type { HealthResponse, PedSafelySettings, SettingsResponse } from '../types';

interface SettingsPageProps {
  settingsResponse: SettingsResponse | null;
  health: HealthResponse | null;
  onRefreshAll: () => Promise<void>;
}

export function SettingsPage({ settingsResponse, health, onRefreshAll }: SettingsPageProps) {
  const [form, setForm] = useState<PedSafelySettings | null>(settingsResponse?.settings ?? null);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (settingsResponse?.settings) {
      setForm(settingsResponse.settings);
    }
  }, [settingsResponse]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    setSavedNotice(null);
    setError(null);
    try {
      await api.saveSettings(form);
      await onRefreshAll();
      setSavedNotice('Settings saved to SQLite.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  }

  if (!form) {
    return <div className="py-12 text-center text-sm text-slate-400">Loading settings…</div>;
  }

  const conns = settingsResponse?.connections;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-100">Settings</h1>
        <p className="mt-1 text-sm text-slate-400">
          Configure detection thresholds, voice alert parameters, and backend endpoints. Secrets are never displayed here.
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 rounded-lg border border-red-500/35 bg-red-950/30 px-4 py-3 text-xs text-red-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {savedNotice && (
        <div className="flex items-start gap-2.5 rounded-lg border border-emerald-500/35 bg-emerald-950/25 px-4 py-3 text-xs text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
          <span>{savedNotice}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <form onSubmit={(e) => void handleSave(e)} className="xl:col-span-2 rounded-xl border border-[#1B2A47] bg-[#0B1324] p-6 space-y-6">
          {/* Voice Settings */}
          <div className="space-y-4">
            <h2 className="text-sm font-semibold text-slate-100">Voice &amp; Language</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="cfg-lang" className="block text-xs text-slate-400">Default language</label>
                <select
                  id="cfg-lang"
                  value={form.language}
                  onChange={(e) => setForm({ ...form, language: e.target.value as 'en-IN' | 'ta-IN' })}
                  className="mt-1 w-full rounded-lg border border-[#1E3152] bg-[#060B16] px-3 py-2 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
                >
                  <option value="en-IN">Indian English (en-IN)</option>
                  <option value="ta-IN">Tamil (ta-IN)</option>
                </select>
              </div>
              <div>
                <label htmlFor="cfg-sarvam-model" className="block text-xs text-slate-400">Sarvam AI TTS model</label>
                <select
                  id="cfg-sarvam-model"
                  value={form.sarvam_model}
                  onChange={(e) => setForm({ ...form, sarvam_model: e.target.value as 'bulbul:v4-flash' | 'bulbul:v3' })}
                  className="mt-1 w-full rounded-lg border border-[#1E3152] bg-[#060B16] px-3 py-2 text-xs font-mono text-slate-100 focus:border-cyan-400 focus:outline-none"
                >
                  <option value="bulbul:v4-flash">bulbul:v4-flash</option>
                  <option value="bulbul:v3">bulbul:v3</option>
                </select>
              </div>
              <div>
                <label htmlFor="cfg-cooldown" className="block text-xs text-slate-400">Alert cooldown (seconds)</label>
                <input
                  id="cfg-cooldown"
                  type="number"
                  min={0}
                  max={120}
                  value={form.cooldown_seconds}
                  onChange={(e) => setForm({ ...form, cooldown_seconds: Number(e.target.value) })}
                  className="mt-1 w-full rounded-lg border border-[#1E3152] bg-[#060B16] px-3 py-2 font-mono text-xs tabular-nums text-slate-100 focus:border-cyan-400 focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-3 pt-5">
                <input
                  id="cfg-voice-enabled"
                  type="checkbox"
                  checked={form.voice_enabled}
                  onChange={(e) => setForm({ ...form, voice_enabled: e.target.checked })}
                  className="h-4 w-4 accent-cyan-400"
                />
                <label htmlFor="cfg-voice-enabled" className="text-xs text-slate-200">
                  Enable voice alerts
                </label>
              </div>
            </div>
          </div>

          {/* Detection & Video Processing */}
          <div className="space-y-4 border-t border-[#172540] pt-6">
            <h2 className="text-sm font-semibold text-slate-100">Detection &amp; Video Processing</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="cfg-conf" className="block text-xs text-slate-400">
                  Confidence threshold (<span className="font-mono tabular-nums text-cyan-300">{form.confidence_threshold.toFixed(2)}</span>)
                </label>
                <input
                  id="cfg-conf"
                  type="range"
                  min={0.1}
                  max={0.95}
                  step={0.05}
                  value={form.confidence_threshold}
                  onChange={(e) => setForm({ ...form, confidence_threshold: Number(e.target.value) })}
                  className="mt-2 w-full accent-cyan-400"
                />
              </div>
              <div>
                <label htmlFor="cfg-prox" className="block text-xs text-slate-400">
                  Image-space proximity ratio (<span className="font-mono tabular-nums text-cyan-300">{form.proximity_threshold.toFixed(2)}</span>)
                </label>
                <input
                  id="cfg-prox"
                  type="range"
                  min={0.05}
                  max={0.8}
                  step={0.01}
                  value={form.proximity_threshold}
                  onChange={(e) => setForm({ ...form, proximity_threshold: Number(e.target.value) })}
                  className="mt-2 w-full accent-cyan-400"
                />
              </div>
              <div>
                <label htmlFor="cfg-max-mb" className="block text-xs text-slate-400">Max upload size (MB)</label>
                <input
                  id="cfg-max-mb"
                  type="number"
                  min={10}
                  max={200}
                  value={form.max_upload_mb}
                  onChange={(e) => setForm({ ...form, max_upload_mb: Number(e.target.value) })}
                  className="mt-1 w-full rounded-lg border border-[#1E3152] bg-[#060B16] px-3 py-2 font-mono text-xs tabular-nums text-slate-100 focus:border-cyan-400 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="cfg-stride" className="block text-xs text-slate-400">Frame stride (analyze every Nth frame)</label>
                <input
                  id="cfg-stride"
                  type="number"
                  min={1}
                  max={30}
                  value={form.frame_stride}
                  onChange={(e) => setForm({ ...form, frame_stride: Number(e.target.value) })}
                  className="mt-1 w-full rounded-lg border border-[#1E3152] bg-[#060B16] px-3 py-2 font-mono text-xs tabular-nums text-slate-100 focus:border-cyan-400 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="cfg-py-url" className="block text-xs text-slate-400">
                  Python FastAPI backend URL (loopback or PYTHON_BACKEND_URL env)
                </label>
                <input
                  id="cfg-py-url"
                  type="text"
                  value={form.python_backend_url}
                  onChange={(e) => setForm({ ...form, python_backend_url: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#1E3152] bg-[#060B16] px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-3">
                <input
                  id="cfg-tracking"
                  type="checkbox"
                  checked={form.enable_tracking}
                  onChange={(e) => setForm({ ...form, enable_tracking: e.target.checked })}
                  className="h-4 w-4 accent-cyan-400"
                />
                <label htmlFor="cfg-tracking" className="text-xs text-slate-200">
                  Enable ByteTrack persistent object IDs
                </label>
              </div>
            </div>
          </div>

          <div className="border-t border-[#172540] pt-4">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-cyan-400 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-300 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{saving ? 'Saving…' : 'Save Configuration'}</span>
            </button>
          </div>
        </form>

        {/* Connection & Model Status */}
        <div className="rounded-xl border border-[#1B2A47] bg-[#0B1324] p-6 space-y-4 h-fit">
          <h2 className="text-sm font-semibold text-slate-100">Connection &amp; Runtime Status</h2>
          <dl className="divide-y divide-[#172540] text-xs">
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-400">SQLite database</dt>
              <dd className={health?.sqlite ? 'text-emerald-400' : 'text-red-400'}>
                {health?.sqlite ? 'Connected' : 'Error'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-400">FFmpeg / FFprobe</dt>
              <dd className={health?.ffmpeg && health?.ffprobe ? 'text-emerald-400' : 'text-amber-400'}>
                {health?.ffmpeg && health?.ffprobe ? 'Available' : 'Partial'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-400">Sarvam AI API key</dt>
              <dd className={conns?.sarvam_api_configured ? 'text-emerald-400' : 'text-amber-400'}>
                {conns?.sarvam_api_configured ? 'Configured' : 'Not set'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-400">Python FastAPI (YOLO)</dt>
              <dd className={conns?.python_backend_connected ? 'text-emerald-400' : 'text-amber-400'}>
                {conns?.python_backend_connected ? 'Connected' : 'Offline'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-400">PedSafely_Final_Model.pkl</dt>
              <dd className={conns?.model_available ? 'text-emerald-400' : 'text-slate-400'}>
                {conns?.model_available
                  ? 'Loaded'
                  : conns?.model_file_present
                    ? 'Needs Python backend'
                    : 'Pending setup'}
              </dd>
            </div>
          </dl>
          <p className="text-xs leading-relaxed text-slate-500">
            Configure <span className="font-mono text-slate-400">SARVAM_API_KEY</span> via environment secrets only. API keys are never returned by backend endpoints.
          </p>
        </div>
      </div>
    </div>
  );
}
