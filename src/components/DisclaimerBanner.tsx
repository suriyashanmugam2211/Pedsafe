import { ShieldAlert } from 'lucide-react';

export function DisclaimerBanner() {
  return (
    <div
      role="note"
      className="flex items-start gap-3 rounded-lg border border-amber-500/25 bg-amber-950/20 px-4 py-3 text-xs leading-relaxed text-amber-100/90"
    >
      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
      <p>
        <span className="font-semibold text-amber-300">Experimental safety notice:</span>{' '}
        PedSafely is an experimental AI-based traffic awareness system. Its detections and predictions may be inaccurate. Always observe traffic conditions and follow official pedestrian signals and road rules.
      </p>
    </div>
  );
}
