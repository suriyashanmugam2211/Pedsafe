import { Fragment, useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Download, Search } from 'lucide-react';
import { api } from '../services/api';
import type { AlertItem } from '../types';

const CATEGORIES = [
  'all',
  'Pedestrian detected',
  'Vehicle approaching',
  'Proximity concern',
  'High traffic activity',
  'Insufficient detection information',
];

export function AlertsPage() {
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getAlerts({
        search: search.trim() || undefined,
        category,
        from: fromDate || undefined,
        to: toDate || undefined,
      });
      setAlerts(res.alerts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load alerts.');
    } finally {
      setLoading(false);
    }
  }, [search, category, fromDate, toDate]);

  useEffect(() => {
    void loadAlerts();
  }, [loadAlerts]);

  const exportUrl = api.getAlertsExportUrl({
    search: search.trim() || undefined,
    category,
    from: fromDate || undefined,
    to: toDate || undefined,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">Alerts &amp; Events</h1>
          <p className="mt-1 text-sm text-slate-400">
            Searchable event history stored in SQLite with CSV export.
          </p>
        </div>
        <a
          href={exportUrl}
          className="inline-flex items-center gap-2 rounded-lg border border-cyan-400/35 bg-cyan-500/10 px-4 py-2 text-xs font-medium text-cyan-200 transition-colors hover:bg-cyan-500/20 whitespace-nowrap self-start sm:self-auto"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Export CSV</span>
        </a>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#1B2A47] bg-[#0B1324] p-4 md:grid-cols-4">
        <div className="relative md:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" aria-hidden="true" />
          <input
            type="text"
            placeholder="Search event ID, object, tracking ID, or notes…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-lg border border-[#1E3152] bg-[#060B16] pl-9 pr-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
          />
        </div>
        <select
          aria-label="Filter by category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="rounded-lg border border-[#1E3152] bg-[#060B16] px-3 py-2 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
        >
          {CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {cat === 'all' ? 'All categories' : cat}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-2">
          <input
            type="date"
            aria-label="From date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="w-full rounded-lg border border-[#1E3152] bg-[#060B16] px-2.5 py-2 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
          />
          <input
            type="date"
            aria-label="To date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="w-full rounded-lg border border-[#1E3152] bg-[#060B16] px-2.5 py-2 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/35 bg-red-950/30 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* Alerts Table */}
      <div className="rounded-xl border border-[#1B2A47] bg-[#0B1324] overflow-hidden">
        {loading ? (
          <div className="px-5 py-12 text-center text-xs text-slate-400">Loading events…</div>
        ) : alerts.length === 0 ? (
          <div className="px-5 py-12 text-center text-xs text-slate-500">
            No monitoring events match the current filters. Process a traffic video to populate alerts.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#172540] text-slate-400">
                <tr>
                  <th className="w-8 px-3 py-3" />
                  <th className="px-4 py-3 font-medium">Event ID</th>
                  <th className="px-4 py-3 font-medium">Timestamp</th>
                  <th className="px-4 py-3 font-medium">Category</th>
                  <th className="px-4 py-3 font-medium">Objects</th>
                  <th className="px-4 py-3 font-medium">Proximity (image-space)</th>
                  <th className="px-4 py-3 font-medium">Voice Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#172540]">
                {alerts.map((al) => {
                  const isOpen = expandedId === al.id;
                  return (
                    <Fragment key={al.id}>
                      <tr
                        onClick={() => setExpandedId(isOpen ? null : al.id)}
                        className="cursor-pointer hover:bg-[#0E1930]"
                      >
                        <td className="px-3 py-3 text-slate-500">
                          {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                        </td>
                        <td className="px-4 py-3 font-mono text-cyan-300 whitespace-nowrap">{al.id}</td>
                        <td className="px-4 py-3 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                          {new Date(al.timestamp).toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-slate-100 whitespace-nowrap">{al.category}</td>
                        <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                          {al.detected_objects.length > 0 ? al.detected_objects.join(', ') : 'None'}
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                          {al.proximity_px !== null
                            ? `${al.proximity_px}px`
                            : '—'}
                        </td>
                        <td className="px-4 py-3 text-slate-400 whitespace-nowrap">{al.voice_status}</td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-[#080F1E]">
                          <td colSpan={7} className="px-6 py-4 text-xs text-slate-300 space-y-1.5">
                            <div className="flex flex-wrap gap-x-6 gap-y-1 font-mono text-slate-400">
                              <span>Tracking ID: {al.tracking_id || '—'}</span>
                              <span>Model classification: {al.model_classification || '—'}</span>
                              <span>Voice language: {al.voice_language || '—'}</span>
                              <span>Severity: {al.severity}</span>
                            </div>
                            {al.proximity_label && <p className="text-slate-400">{al.proximity_label}</p>}
                            {al.notes && <p className="text-slate-200">{al.notes}</p>}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
