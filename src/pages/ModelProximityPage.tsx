import { useState } from 'react';
import { AlertCircle, CheckCircle2, Play, RefreshCw } from 'lucide-react';
import { api } from '../services/api';
import type { EventLogEntry, ModelPrediction, ModelStatusResponse } from '../types';

interface ModelProximityPageProps {
  modelStatus: ModelStatusResponse | null;
  logs: EventLogEntry[];
  onRefreshAll: () => Promise<void>;
}

const FEATURE_KEYS = [
  'vehicle_count',
  'avg_speed',
  'max_speed',
  'min_speed',
  'avg_direction',
  'direction_negative',
  'direction_positive',
  'direction_unknown',
] as const;

export function ModelProximityPage({ modelStatus, logs, onRefreshAll }: ModelProximityPageProps) {
  const [featureInputs, setFeatureInputs] = useState<Record<string, string>>(
    Object.fromEntries(FEATURE_KEYS.map((k) => [k, ''])),
  );
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<ModelPrediction | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  async function handleTestPredict(e: React.FormEvent) {
    e.preventDefault();
    setTesting(true);
    setResult(null);
    setTestError(null);

    const payload: Record<string, number | null> = {};
    for (const key of FEATURE_KEYS) {
      const raw = featureInputs[key].trim();
      payload[key] = raw === '' ? null : Number(raw);
    }

    try {
      const res = await api.predictModel(payload);
      if (res.ok && res.data.available) {
        setResult(res.data);
      } else {
        setTestError(res.data.error || `Prediction could not be completed (HTTP ${res.status}).`);
      }
      await onRefreshAll();
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            Model &amp; Proximity Inspector
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Diagnostics for PedSafely_Final_Model.pkl, exact 8-feature schema validation, and image-space proximity geometry.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onRefreshAll()}
          className="inline-flex items-center gap-2 rounded-lg border border-[#24385D] bg-[#0B1324] px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-400/40 whitespace-nowrap self-start sm:self-auto"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Recheck Status</span>
        </button>
      </div>

      {/* Model Status Card */}
      <div className="rounded-xl border border-[#1B2A47] bg-[#0B1324] p-6 space-y-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between border-b border-[#172540] pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">PedSafely_Final_Model.pkl (Random Forest)</h2>
            <p className="mt-1 font-mono text-xs text-slate-400">
              Expected path: {modelStatus?.model_file || 'model/PedSafely_Final_Model.pkl'}
              <span aria-hidden="true"> · </span>
              Loader: Joblib (Python backend)
            </p>
          </div>
          <div className="text-xs font-medium">
            {modelStatus?.available ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-400">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                Model loaded
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-slate-400">
                <AlertCircle className="h-4 w-4" aria-hidden="true" />
                {modelStatus?.status === 'python_runtime_offline'
                  ? 'Awaiting Python runtime'
                  : 'Awaiting configuration'}
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div>
            <span className="text-slate-500">Model file present</span>
            <p className="mt-1 font-mono text-slate-200">{modelStatus?.model_file_present ? 'Yes' : 'No'}</p>
          </div>
          <div>
            <span className="text-slate-500">Python FastAPI connected</span>
            <p className="mt-1 font-mono text-slate-200">{modelStatus?.python_backend_connected ? 'Yes' : 'No'}</p>
          </div>
          <div>
            <span className="text-slate-500">Model version</span>
            <p className="mt-1 font-mono text-slate-200">{modelStatus?.model_version || '—'}</p>
          </div>
          <div>
            <span className="text-slate-500">Classes</span>
            <p className="mt-1 text-slate-200">0 = Outside safe interval · 1 = Inside safe interval</p>
          </div>
        </div>

        {modelStatus?.error && modelStatus?.available === false && modelStatus?.model_file_present && (
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-950/20 px-4 py-3 text-xs text-amber-100/90">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <span>{modelStatus.error}</span>
          </div>
        )}

        <p className="text-xs leading-relaxed text-slate-400">
          {modelStatus?.disclaimer ||
            'Experimental safe-interval classification derived from dataset features and provisional labels. Not a validated collision prediction model and never guarantees safe crossing.'}
        </p>
      </div>

      {/* Feature Vector Validation Form */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <form onSubmit={(e) => void handleTestPredict(e)} className="rounded-xl border border-[#1B2A47] bg-[#0B1324] p-6 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">8-Feature Vector Validator &amp; Experimental Inference</h2>
            <p className="mt-1 text-xs text-slate-400">
              Submit exact engineered traffic features in training order. Leave unknown values blank—missing features are rejected rather than fabricated.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {FEATURE_KEYS.map((key, idx) => (
              <div key={key}>
                <label htmlFor={`feat-${key}`} className="block text-xs text-slate-400 font-mono">
                  {idx + 1}. {key}
                </label>
                <input
                  id={`feat-${key}`}
                  type="number"
                  step="any"
                  placeholder="Leave blank if unknown"
                  value={featureInputs[key]}
                  onChange={(e) => setFeatureInputs((prev) => ({ ...prev, [key]: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-[#1E3152] bg-[#060B16] px-3 py-1.5 font-mono text-xs tabular-nums text-slate-100 placeholder:text-slate-600 focus:border-cyan-400 focus:outline-none"
                />
              </div>
            ))}
          </div>

          {testError && (
            <div className="rounded-lg border border-red-500/35 bg-red-950/30 px-3.5 py-2.5 text-xs text-red-200">
              {testError}
            </div>
          )}

          {result && (
            <div className="rounded-lg border border-cyan-400/35 bg-cyan-950/25 px-4 py-3 text-xs space-y-1">
              <p className="font-semibold text-cyan-200">
                Experimental classification: {result.label} (Class {result.class_id})
              </p>
              {result.probability !== null && result.probability !== undefined && (
                <p className="font-mono tabular-nums text-slate-300">
                  Confidence probability: {(result.probability * 100).toFixed(1)}%
                </p>
              )}
              <p className="text-slate-400">
                This output uses provisional safe-interval labels and never guarantees safe crossing.
              </p>
            </div>
          )}

          <button
            type="submit"
            disabled={testing}
            className="inline-flex items-center gap-2 rounded-lg bg-cyan-400 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-300 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{testing ? 'Validating…' : 'Run Feature Check & Predict'}</span>
          </button>
        </form>

        {/* Image-space Proximity Geometry Explainer */}
        <div className="rounded-xl border border-[#1B2A47] bg-[#0B1324] p-6 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">Image-Space Proximity Method</h2>
            <p className="mt-1 text-xs text-slate-400">
              Approximate visual distance computed between bounding-box centres relative to the video diagonal—not physical distance in metres.
            </p>
          </div>
          <svg
            viewBox="0 0 420 220"
            className="w-full rounded-lg border border-[#172540] bg-[#060B16]"
            role="img"
            aria-label="Diagram showing bounding-box centers for pedestrian and vehicle with approximate image-space pixel distance"
          >
            <defs>
              <pattern id="grid" width="28" height="28" patternUnits="userSpaceOnUse">
                <path d="M 28 0 L 0 0 0 28" fill="none" stroke="#111E36" strokeWidth="1" />
              </pattern>
            </defs>
            <rect width="420" height="220" fill="url(#grid)" />
            {/* Pedestrian box */}
            <rect x="64" y="68" width="54" height="106" fill="#22D3EE" fillOpacity="0.08" stroke="#22D3EE" strokeWidth="1.5" />
            <circle cx="91" cy="121" r="4" fill="#22D3EE" />
            <text x="64" y="59" fill="#67E8F9" fontSize="11" fontFamily="JetBrains Mono, monospace">Person #1</text>
            {/* Vehicle box */}
            <rect x="234" y="84" width="128" height="74" fill="#3B82F6" fillOpacity="0.08" stroke="#3B82F6" strokeWidth="1.5" />
            <circle cx="298" cy="121" r="4" fill="#3B82F6" />
            <text x="234" y="75" fill="#93C5FD" fontSize="11" fontFamily="JetBrains Mono, monospace">Car #4</text>
            {/* Connector */}
            <line x1="95" y1="121" x2="294" y2="121" stroke="#F59E0B" strokeWidth="1.5" strokeDasharray="5 4" />
            <text x="195" y="111" textAnchor="middle" fill="#FCD34D" fontSize="11" fontFamily="JetBrains Mono, monospace">
              d_px / frame_diagonal
            </text>
            <text x="210" y="198" textAnchor="middle" fill="#64748B" fontSize="10" fontFamily="Plus Jakarta Sans, sans-serif">
              Approximate visual proximity only — not calibrated physical metres or collision safety proof
            </text>
          </svg>
          <p className="text-xs leading-relaxed text-slate-400">
            Perspective distortion, camera elevation, and focal length prevent uncalibrated 2D bounding boxes from yielding physical metres or reliable vehicle speeds. PedSafely therefore reports pixel distance and frame-diagonal ratios only.
          </p>
        </div>
      </div>

      {/* Structured JSON Event Logs */}
      <div className="rounded-xl border border-[#1B2A47] bg-[#0B1324] overflow-hidden">
        <div className="border-b border-[#172540] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-100">Structured JSON Event Log (logs/events.jsonl)</h2>
        </div>
        {logs.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-slate-500">No events logged yet.</div>
        ) : (
          <div className="max-h-72 overflow-y-auto divide-y divide-[#172540] font-mono text-xs">
            {logs.slice(0, 30).map((entry) => (
              <div key={entry.id} className="px-5 py-2.5 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-cyan-300">{entry.event_type}</span>
                <span className="text-slate-500 tabular-nums">{new Date(entry.timestamp).toLocaleString()}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
