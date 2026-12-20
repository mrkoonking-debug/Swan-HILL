import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface PosSegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
}

interface PosSegmentedControlProps<T extends string> {
  options: PosSegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  className?: string;
}

export function PosSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  size = 'md',
  fullWidth = false,
  className = '',
}: PosSegmentedControlProps<T>) {
  const heightClass = size === 'sm' ? 'h-9 text-xs' : 'h-10 text-[13px]';
  const trackRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [thumb, setThumb] = useState<{ left: number; width: number; ready: boolean }>({
    left: 4,
    width: 0,
    ready: false,
  });

  const activeIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );

  const measure = useCallback(() => {
    const btn = btnRefs.current[activeIndex];
    if (!btn) return;
    setThumb({
      left: btn.offsetLeft,
      width: btn.offsetWidth,
      ready: true,
    });
  }, [activeIndex]);

  useLayoutEffect(() => {
    measure();
  }, [measure, options.length]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(track);
    return () => ro.disconnect();
  }, [measure]);

  return (
    <div
      ref={trackRef}
      role="tablist"
      className={`relative p-1 rounded-full bg-[#E5E8EE] items-center ${
        fullWidth ? 'flex w-full' : 'inline-flex max-w-full overflow-x-auto no-scrollbar'
      } ${className}`}
    >
      {/* Silky iPhone Sliding Capsule Pill */}
      {thumb.ready && thumb.width > 0 && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1 bottom-1 left-0 rounded-full bg-white shadow-[0_2px_8px_rgba(15,23,42,0.12),0_1px_2px_rgba(15,23,42,0.06)] transition-[transform,width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{
            width: `${thumb.width}px`,
            transform: `translate3d(${thumb.left}px, 0, 0)`,
          }}
        />
      )}

      {options.map((opt, idx) => {
        const isActive = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(opt.value)}
            className={`relative z-10 ${heightClass} ${
              fullWidth ? 'flex-1' : 'shrink-0'
            } px-4 rounded-full inline-flex items-center justify-center gap-1.5 text-center whitespace-nowrap font-semibold transition-colors duration-200 cursor-pointer select-none ${
              isActive
                ? 'text-[#1d1d1f]'
                : 'text-[#667085] hover:text-[#1d1d1f]'
            }`}
          >
            {opt.icon && <span className="shrink-0 flex items-center">{opt.icon}</span>}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
