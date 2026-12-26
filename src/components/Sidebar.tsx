import {
  Activity,
  BarChart3,
  Bell,
  Cpu,
  LayoutDashboard,
  Mic,
  Settings,
  Video,
  X,
} from 'lucide-react';
import type { PageId } from '../types';

interface SidebarProps {
  activePage: PageId;
  onSelect: (page: PageId) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  activeJobs: number;
  alertCount: number;
}

const NAV_ITEMS: Array<{ id: PageId; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'video', label: 'Video Monitoring', icon: Video },
  { id: 'voice', label: 'Voice Assistant', icon: Mic },
  { id: 'alerts', label: 'Alerts & Events', icon: Bell },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'model', label: 'Model & Proximity', icon: Cpu },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function Sidebar({
  activePage,
  onSelect,
  mobileOpen,
  onCloseMobile,
  activeJobs,
  alertCount,
}: SidebarProps) {
  const content = (
    <div className="flex h-full flex-col bg-[#080F1E] border-r border-[#172540]">
      {/* Brand mark */}
      <div className="flex h-16 items-center justify-between px-5 border-b border-[#172540]">
        <button
          type="button"
          onClick={() => {
            onSelect('dashboard');
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 rounded-md"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-cyan-400/40 bg-cyan-500/10 text-cyan-300">
            <Activity className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="text-base font-semibold tracking-tight text-slate-100 whitespace-nowrap">
            PedSafely
          </span>
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="rounded-md p-1.5 text-slate-400 hover:bg-[#111E36] hover:text-slate-100 lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Navigation links */}
      <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto px-3 py-5 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelect(item.id);
                onCloseMobile();
              }}
              className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                isActive
                  ? 'bg-cyan-500/12 text-cyan-200 border border-cyan-400/30'
                  : 'border border-transparent text-slate-400 hover:bg-[#0E1930] hover:text-slate-100'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon
                  className={`h-4 w-4 shrink-0 ${isActive ? 'text-cyan-300' : 'text-slate-500'}`}
                  aria-hidden="true"
                />
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'video' && activeJobs > 0 && (
                <span className="font-mono text-xs tabular-nums text-cyan-300">{activeJobs}</span>
              )}
              {item.id === 'alerts' && alertCount > 0 && (
                <span className="font-mono text-xs tabular-nums text-slate-400">{alertCount}</span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Quiet bottom notice */}
      <div className="border-t border-[#172540] px-5 py-4 text-xs text-slate-500 leading-relaxed">
        Experimental traffic awareness console. Not a certified safety controller.
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-64">
        {content}
      </aside>

      {/* Mobile overlay drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/65 backdrop-blur-[2px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[82vw]">{content}</aside>
        </div>
      )}
    </>
  );
}
