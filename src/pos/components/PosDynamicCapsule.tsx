import React, { useState } from 'react';
import { Check, AlertCircle } from 'lucide-react';

interface PosDynamicCapsuleProps {
  toast: { type: 'ok' | 'err'; text: string } | null;
  onDismiss?: () => void;
}

/**
 * Apple Dynamic Island–style Minimal Capsule notification:
 * always centered dead-middle at the top edge, smoothly slides straight down on show
 * and smoothly slides straight back up on dismiss (zero horizontal jump).
 */
export const PosDynamicCapsule: React.FC<PosDynamicCapsuleProps> = ({
  toast,
  onDismiss,
}) => {
  const [lastToast, setLastToast] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(toast);

  if (toast && toast !== lastToast) {
    setLastToast(toast);
  }

  const display = toast || lastToast;
  const isVisible = Boolean(toast);
  const isOk = display?.type !== 'err';

  return (
    <div
      role="status"
      aria-live="polite"
      aria-hidden={!isVisible}
      className="fixed top-[max(0.75rem,env(safe-area-inset-top))] inset-x-0 z-[120] px-3 flex justify-center pointer-events-none font-['Prompt']"
    >
      <div
        onClick={isVisible ? onDismiss : undefined}
        className={`max-w-full flex items-center gap-2.5 pl-2.5 pr-4 py-2 rounded-full bg-[#111318]/92 text-white backdrop-blur-xl border border-white/15 shadow-[0_16px_38px_-10px_rgba(0,0,0,0.45)] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isVisible
            ? 'pointer-events-auto cursor-pointer opacity-100 translate-y-0 scale-100'
            : 'pointer-events-none opacity-0 -translate-y-8 scale-95'
        }`}
      >
        <span
          className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
            isOk
              ? 'bg-[#30D158]/20 text-[#30D158] ring-1 ring-[#30D158]/40'
              : 'bg-[#FF453A]/20 text-[#FF6961] ring-1 ring-[#FF453A]/40'
          }`}
        >
          {isOk ? (
            <Check className="w-3.5 h-3.5 stroke-[3]" />
          ) : (
            <AlertCircle className="w-3.5 h-3.5 stroke-[2.5]" />
          )}
        </span>
        <span className="text-xs sm:text-[13px] font-medium leading-snug line-clamp-2">
          {display?.text || ''}
        </span>
      </div>
    </div>
  );
};
