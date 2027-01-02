import React from 'react';
import { Check, AlertCircle } from 'lucide-react';

interface PosDynamicCapsuleProps {
  toast: { type: 'ok' | 'err'; text: string } | null;
  onDismiss?: () => void;
}

/**
 * Apple Dynamic Island–style Minimal Capsule notification floating at top-center.
 * Clean, calm, high-contrast, unmistakable scan/action feedback.
 */
export const PosDynamicCapsule: React.FC<PosDynamicCapsuleProps> = ({
  toast,
  onDismiss,
}) => {
  if (!toast) return null;

  const isOk = toast.type === 'ok';

  return (
    <div
      role="status"
      aria-live="polite"
      onClick={onDismiss}
      className="fixed top-[max(0.75rem,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-[120] max-w-[calc(100vw-1.5rem)] pointer-events-auto cursor-pointer font-['Prompt']"
      style={{
        animation: 'posCapsuleDrop 260ms cubic-bezier(0.22, 1, 0.36, 1)',
      }}
    >
      <style>{`
        @keyframes posCapsuleDrop {
          0% { opacity: 0; transform: translate(-50%, -14px) scale(0.92); }
          100% { opacity: 1; transform: translate(-50%, 0) scale(1); }
        }
      `}</style>
      <div className="flex items-center gap-2.5 pl-2.5 pr-4 py-2 rounded-full bg-[#111318]/92 text-white backdrop-blur-xl border border-white/15 shadow-[0_16px_38px_-10px_rgba(0,0,0,0.45)]">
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
          {toast.text}
        </span>
      </div>
    </div>
  );
};
