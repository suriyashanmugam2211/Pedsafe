import { Mic } from 'lucide-react';

interface VoiceWaveIconProps {
  active: boolean;
  muted?: boolean;
  size?: 'sm' | 'lg';
}

export function VoiceWaveIcon({ active, muted = false, size = 'lg' }: VoiceWaveIconProps) {
  const outer = size === 'lg' ? 'h-24 w-24' : 'h-12 w-12';
  const inner = size === 'lg' ? 'h-14 w-14' : 'h-8 w-8';
  const iconCls = size === 'lg' ? 'h-6 w-6' : 'h-4 w-4';

  return (
    <div className={`relative flex items-center justify-center ${outer} shrink-0`} aria-hidden="true">
      {active && !muted && (
        <>
          <span className="voice-ring absolute inset-0 rounded-full border border-cyan-400/40" />
          <span
            className="voice-ring absolute inset-2 rounded-full border border-cyan-400/25"
            style={{ animationDelay: '0.6s' }}
          />
        </>
      )}
      <div
        className={`relative z-10 flex items-center justify-center rounded-full border transition-colors ${inner} ${
          muted
            ? 'border-slate-700 bg-slate-900 text-slate-500'
            : active
              ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-300'
              : 'border-[#1B2A47] bg-[#0F1A30] text-cyan-400'
        }`}
      >
        <Mic className={iconCls} />
      </div>
    </div>
  );
}
