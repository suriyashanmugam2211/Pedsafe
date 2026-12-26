import { useCallback, useEffect, useState } from 'react';
import { Menu, Upload } from 'lucide-react';
import { api } from './services/api';
import type {
  AnalyticsResponse,
  EventLogEntry,
  HealthResponse,
  ModelStatusResponse,
  PageId,
  SettingsResponse,
  VideoJob,
  VoiceHistoryItem,
} from './types';
import { Sidebar } from './components/Sidebar';
import { DisclaimerBanner } from './components/DisclaimerBanner';
import { DashboardPage } from './pages/DashboardPage';
import { VideoMonitoringPage } from './pages/VideoMonitoringPage';
import { VoiceAssistantPage } from './pages/VoiceAssistantPage';
import { AlertsPage } from './pages/AlertsPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { ModelProximityPage } from './pages/ModelProximityPage';
import { SettingsPage } from './pages/SettingsPage';

const PAGE_TITLES: Record<PageId, string> = {
  dashboard: 'Dashboard',
  video: 'Video Monitoring',
  voice: 'Voice Assistant',
  alerts: 'Alerts & Events',
  analytics: 'Analytics',
  model: 'Model & Proximity',
  settings: 'Settings',
};

export default function App() {
  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [modelStatus, setModelStatus] = useState<ModelStatusResponse | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [jobs, setJobs] = useState<VideoJob[]>([]);
  const [voiceHistory, setVoiceHistory] = useState<VoiceHistoryItem[]>([]);
  const [settingsResponse, setSettingsResponse] = useState<SettingsResponse | null>(null);
  const [logs, setLogs] = useState<EventLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [backendError, setBackendError] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    try {
      const [h, m, a, j, v, s, l] = await Promise.all([
        api.getHealth(),
        api.getModelStatus(),
        api.getAnalytics(),
        api.listJobs(),
        api.getVoiceHistory(),
        api.getSettings(),
        api.getLogs(),
      ]);
      setHealth(h);
      setModelStatus(m);
      setAnalytics(a);
      setJobs(j.jobs);
      setVoiceHistory(v.history);
      setSettingsResponse(s);
      setLogs(l.logs);
      setBackendError(null);
    } catch (err) {
      setBackendError(
        err instanceof Error ? err.message : 'Unable to reach the PedSafely backend server.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  return (
    <div className="min-h-screen bg-[#060B16] text-slate-100">
      <Sidebar
        activePage={activePage}
        onSelect={setActivePage}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        activeJobs={analytics?.summary.active_jobs ?? 0}
        alertCount={analytics?.summary.total_alerts ?? 0}
      />

      <div className="lg:pl-64 flex min-h-screen flex-col">
        {/* Top bar */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-[#172540] bg-[#060B16]/95 px-4 backdrop-blur sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg border border-[#1B2A47] p-2 text-slate-300 hover:bg-[#0E1930] lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-500 whitespace-nowrap">PedSafely</span>
              <span className="hidden sm:inline text-slate-600" aria-hidden="true">/</span>
              <span className="font-medium text-slate-100 truncate">{PAGE_TITLES[activePage]}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActivePage('video')}
            className="inline-flex items-center gap-2 rounded-lg bg-cyan-400 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-300 whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Upload Video</span>
          </button>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-[1380px] space-y-6">
            <DisclaimerBanner />

            {backendError && (
              <div className="rounded-lg border border-red-500/40 bg-red-950/30 px-4 py-3 text-xs text-red-200">
                Backend connection error: {backendError}
              </div>
            )}

            {activePage === 'dashboard' && (
              <DashboardPage
                analytics={analytics}
                health={health}
                jobs={jobs}
                voiceHistory={voiceHistory}
                settings={settingsResponse?.settings ?? null}
                loading={loading}
                onNavigate={setActivePage}
              />
            )}

            {activePage === 'video' && (
              <VideoMonitoringPage
                jobs={jobs}
                health={health}
                settings={settingsResponse?.settings ?? null}
                onRefreshAll={refreshAll}
              />
            )}

            {activePage === 'voice' && (
              <VoiceAssistantPage
                health={health}
                settings={settingsResponse?.settings ?? null}
                voiceHistory={voiceHistory}
                onRefreshAll={refreshAll}
                onNavigate={setActivePage}
              />
            )}

            {activePage === 'alerts' && <AlertsPage />}

            {activePage === 'analytics' && (
              <AnalyticsPage analytics={analytics} onNavigate={setActivePage} />
            )}

            {activePage === 'model' && (
              <ModelProximityPage
                modelStatus={modelStatus}
                logs={logs}
                onRefreshAll={refreshAll}
              />
            )}

            {activePage === 'settings' && (
              <SettingsPage
                settingsResponse={settingsResponse}
                health={health}
                onRefreshAll={refreshAll}
              />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
