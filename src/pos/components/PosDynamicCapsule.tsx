import React, { useState } from 'react';
import { Check, AlertCircle } from 'lucide-react';

export interface PosCapsuleToast {
  type: 'ok' | 'err';
  text: string;
  id?: number;
}

interface PosDynamicCapsuleProps {
  toast: PosCapsuleToast | null;
  onDismiss?: () => void;
}

/**
 * Apple Dynamic Island–style Minimal Capsule notification:
 * - Centered dead-middle at the top edge, smooth 60fps GPU slide-down & slide-up.
 * - Larger, clearer typography for counter distance.
 * - Snappy spring pop pulse on every rapid-fire scan (triggered via toast.id / text change).
 */
export const PosDynamicCapsule: React.FC<PosDynamicCapsuleProps> = ({
  toast,
  onDismiss,
}) => {
  const [lastToast, setLastToast] = useState<PosCapsuleToast | null>(toast);

  if (toast && toast !== lastToast) {
    setLastToast(toast);
  }

  const display = toast || lastToast;
  const isVisible = Boolean(toast);
  const isOk = display?.type !== 'err';
  const pulseKey = display?.id ?? display?.text ?? 'idle';

  return (
    <div
      role="status"
      aria-live="polite"
      aria-hidden={!isVisible}
      className="fixed top-[max(0.75rem,env(safe-area-inset-top))] inset-x-0 z-[120] px-3 flex justify-center pointer-events-none font-['Prompt']"
    >
      <style>{`
        @keyframes posCapsulePulse {
          0% { transform: scale(0.95); }
          50% { transform: scale(1.045); }
          100% { transform: scale(1); }
        }
      `}</style>
      <div
        onClick={isVisible ? onDismiss : undefined}
        className={`max-w-full will-change-transform transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isVisible
            ? 'pointer-events-auto cursor-pointer opacity-100 translate-y-0 scale-100'
            : 'pointer-events-none opacity-0 -translate-y-8 scale-95'
        }`}
      >
        <div
          key={isVisible ? pulseKey : 'hidden'}
          style={
            isVisible
              ? {
                  animation:
                    'posCapsulePulse 190ms cubic-bezier(0.22, 1, 0.36, 1)',
                }
              : undefined
          }
          className={`flex items-center gap-3 pl-3 pr-5 py-2.5 rounded-full bg-[#12141A]/96 text-white backdrop-blur-md shadow-[0_18px_40px_-10px_rgba(0,0,0,0.48)] border ${
            isOk ? 'border-[#30D158]/35' : 'border-[#FF453A]/40'
          }`}
        >
          <span
            className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
              isOk
                ? 'bg-[#30D158]/22 text-[#30D158] ring-1 ring-[#30D158]/50'
                : 'bg-[#FF453A]/22 text-[#FF6961] ring-1 ring-[#FF453A]/50'
            }`}
          >
            {isOk ? (
              <Check className="w-4 h-4 stroke-[3]" />
            ) : (
              <AlertCircle className="w-4 h-4 stroke-[2.5]" />
            )}
          </span>
          <span className="text-sm sm:text-[15px] font-semibold leading-snug line-clamp-2 tabular-nums">
            {display?.text || ''}
          </span>
        </div>
      </div>
    </div>
  );
};
