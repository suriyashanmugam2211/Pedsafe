import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Upload } from 'lucide-react';
import type { AnalyticsResponse, PageId } from '../types';

interface AnalyticsPageProps {
  analytics: AnalyticsResponse | null;
  onNavigate: (page: PageId) => void;
}

const CHART_COLORS = ['#22D3EE', '#3B82F6', '#10B981', '#F59E0B', '#64748B', '#EF4444'];

export function AnalyticsPage({ analytics, onNavigate }: AnalyticsPageProps) {
  const summary = analytics?.summary;
  const hasVideos = (analytics?.video_stats.length ?? 0) > 0;
  const hasCategories = (analytics?.vehicle_category_distribution.length ?? 0) > 0;
  const hasAlerts = (analytics?.alert_frequency.length ?? 0) > 0;
  const hasPredictions = (analytics?.model_prediction_distribution.length ?? 0) > 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-100">Analytics</h1>
        <p className="mt-1 text-sm text-slate-400">
          Real aggregates computed strictly from processed videos and SQLite alert records.
        </p>
      </div>

      {/* Totals strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-[#1B2A47] bg-[#0B1324] px-5 py-4">
          <p className="text-xs text-slate-400">Total vehicle detections</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-slate-100">
            {summary?.total_vehicles ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-[#1B2A47] bg-[#0B1324] px-5 py-4">
          <p className="text-xs text-slate-400">Total pedestrian detections</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-slate-100">
            {summary?.total_pedestrians ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-[#1B2A47] bg-[#0B1324] px-5 py-4">
          <p className="text-xs text-slate-400">Total logged alerts</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-slate-100">
            {summary?.total_alerts ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-[#1B2A47] bg-[#0B1324] px-5 py-4">
          <p className="text-xs text-slate-400">Processed videos</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-slate-100">
            {summary?.processed_videos ?? 0}
          </p>
        </div>
      </div>

      {!hasVideos && !hasAlerts ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#1B2A47] bg-[#0B1324] px-6 py-16 text-center">
          <Upload className="h-8 w-8 text-slate-600" aria-hidden="true" />
          <h2 className="mt-4 text-sm font-medium text-slate-200">No analytics data available yet</h2>
          <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-400">
            PedSafely never displays fabricated statistics. Upload and process traffic footage in Video Monitoring to generate real charts and video statistics.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('video')}
            className="mt-5 rounded-lg bg-cyan-400 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-300"
          >
            Go to Video Monitoring
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Traffic Activity Timeline */}
            <div className="rounded-xl border border-[#1B2A47] bg-[#0B1324] p-5">
              <h2 className="text-sm font-semibold text-slate-100">Traffic Activity Timeline</h2>
              <p className="mt-0.5 text-xs text-slate-400">Detections and mean motion index across processed videos</p>
              <div className="mt-4 h-64 w-full">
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
            </div>

            {/* Alert Frequency */}
            <div className="rounded-xl border border-[#1B2A47] bg-[#0B1324] p-5">
              <h2 className="text-sm font-semibold text-slate-100">Alert Frequency by Category</h2>
              <p className="mt-0.5 text-xs text-slate-400">Recorded monitoring events grouped by category</p>
              {hasAlerts ? (
                <div className="mt-4 h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics?.alert_frequency} layout="vertical" margin={{ left: 10, right: 16 }}>
                      <CartesianGrid stroke="#172540" strokeDasharray="3 3" horizontal={false} />
                      <XAxis type="number" allowDecimals={false} stroke="#64748b" tick={{ fontSize: 11 }} />
                      <YAxis type="category" dataKey="category" width={140} stroke="#94a3b8" tick={{ fontSize: 11 }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0B1324',
                          border: '1px solid #1E3152',
                          borderRadius: '8px',
                          fontSize: '12px',
                        }}
                      />
                      <Bar dataKey="count" name="Events" fill="#3B82F6" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="mt-4 flex h-64 items-center justify-center rounded-lg border border-dashed border-[#1B2A47] text-xs text-slate-500">
                  No alerts logged yet.
                </div>
              )}
            </div>

            {/* Vehicle Category Distribution */}
            <div className="rounded-xl border border-[#1B2A47] bg-[#0B1324] p-5">
              <h2 className="text-sm font-semibold text-slate-100">Vehicle Category Distribution</h2>
              <p className="mt-0.5 text-xs text-slate-400">Pretrained COCO detector classes (Bicycle, Car, Motorcycle, Bus, Truck)</p>
              {hasCategories ? (
                <div className="mt-4 h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics?.vehicle_category_distribution}>
                      <CartesianGrid stroke="#172540" strokeDasharray="3 3" />
                      <XAxis dataKey="name" stroke="#64748b" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} stroke="#64748b" tick={{ fontSize: 11 }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0B1324',
                          border: '1px solid #1E3152',
                          borderRadius: '8px',
                          fontSize: '12px',
                        }}
                      />
                      <Bar dataKey="count" name="Count" fill="#22D3EE" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="mt-4 flex h-64 items-center justify-center rounded-lg border border-dashed border-[#1B2A47] text-xs text-slate-500">
                  No YOLO object classifications recorded yet. Run backend/main.py for COCO class detection.
                </div>
              )}
            </div>

            {/* Model Prediction Distribution */}
            <div className="rounded-xl border border-[#1B2A47] bg-[#0B1324] p-5">
              <h2 className="text-sm font-semibold text-slate-100">Experimental Model Prediction Distribution</h2>
              <p className="mt-0.5 text-xs text-slate-400">Provisional safe-interval labels (never a crossing guarantee)</p>
              {hasPredictions ? (
                <div className="mt-4 h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={analytics?.model_prediction_distribution}
                        dataKey="count"
                        nameKey="label"
                        cx="50%"
                        cy="50%"
                        outerRadius={80}
                        label
                      >
                        {analytics?.model_prediction_distribution.map((entry, idx) => (
                          <Cell key={entry.label} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0B1324',
                          border: '1px solid #1E3152',
                          borderRadius: '8px',
                          fontSize: '12px',
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="mt-4 flex h-64 items-center justify-center rounded-lg border border-dashed border-[#1B2A47] text-xs text-slate-500">
                  No model predictions recorded yet.
                </div>
              )}
            </div>
          </div>

          {/* Video processing statistics table */}
          <div className="rounded-xl border border-[#1B2A47] bg-[#0B1324] overflow-hidden">
            <div className="border-b border-[#172540] px-5 py-3.5">
              <h2 className="text-sm font-semibold text-slate-100">Video Processing Statistics</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#172540] text-slate-400">
                  <tr>
                    <th className="px-5 py-3 font-medium">File</th>
                    <th className="px-5 py-3 font-medium">Backend</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 font-medium text-right">Duration</th>
                    <th className="px-5 py-3 font-medium text-right">Frames Analyzed</th>
                    <th className="px-5 py-3 font-medium text-right">Vehicles</th>
                    <th className="px-5 py-3 font-medium text-right">Pedestrians</th>
                    <th className="px-5 py-3 font-medium text-right">Alerts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#172540] font-mono tabular-nums">
                  {analytics?.video_stats.map((v) => (
                    <tr key={v.id} className="hover:bg-[#0E1930]">
                      <td className="px-5 py-3 font-sans text-slate-200 max-w-xs truncate">{v.original_name}</td>
                      <td className="px-5 py-3 text-slate-400 whitespace-nowrap">{v.processor_backend}</td>
                      <td className="px-5 py-3 text-slate-300 whitespace-nowrap">{v.status}</td>
                      <td className="px-5 py-3 text-right text-slate-300">{v.duration_sec ? `${v.duration_sec}s` : '—'}</td>
                      <td className="px-5 py-3 text-right text-slate-300">{v.frames_analyzed}</td>
                      <td className="px-5 py-3 text-right text-cyan-300">{v.vehicle_count}</td>
                      <td className="px-5 py-3 text-right text-blue-300">{v.pedestrian_count}</td>
                      <td className="px-5 py-3 text-right text-amber-300">{v.alert_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
