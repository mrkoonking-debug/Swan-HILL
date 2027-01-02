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
  const hasAnimatedRef = useRef(false);
  const [thumb, setThumb] = useState<{
    left: number;
    width: number;
    ready: boolean;
    animate: boolean;
  }>({
    left: 4,
    width: 0,
    ready: false,
    animate: false,
  });

  const activeIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );

  const measure = useCallback(
    (allowAnimate: boolean) => {
      const btn = btnRefs.current[activeIndex];
      const track = trackRef.current;
      if (!btn || !track) return;
      // Use offsetLeft relative to the track (stable even inside scrolling containers)
      const left = btn.offsetLeft;
      const width = btn.offsetWidth;
      if (width <= 0) return;
      setThumb({
        left,
        width,
        ready: true,
        animate: allowAnimate && hasAnimatedRef.current,
      });
      if (!hasAnimatedRef.current) {
        requestAnimationFrame(() => {
          hasAnimatedRef.current = true;
        });
      }
    },
    [activeIndex]
  );

  useLayoutEffect(() => {
    measure(true);
  }, [measure, options.length]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const ro = new ResizeObserver(() => measure(false));
    ro.observe(track);
    const onResize = () => measure(false);
    window.addEventListener('resize', onResize);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [measure]);

  return (
    <div
      ref={trackRef}
      role="tablist"
      className={`relative p-1 rounded-full bg-[#E5E8EE] items-center shrink-0 ${
        fullWidth ? 'flex w-full' : 'inline-flex max-w-full overflow-x-auto no-scrollbar'
      } ${className}`}
      style={{ WebkitTapHighlightColor: 'transparent' }}
    >
      {/* Single Silky iPhone Sliding Capsule Pill */}
      {thumb.ready && thumb.width > 0 && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1 bottom-1 left-0 rounded-full bg-white shadow-[0_2px_8px_rgba(15,23,42,0.12),0_1px_2px_rgba(15,23,42,0.06)] will-change-transform"
          style={{
            width: `${thumb.width}px`,
            transform: `translate3d(${thumb.left}px, 0, 0)`,
            transition: thumb.animate
              ? 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1), width 300ms cubic-bezier(0.22, 1, 0.36, 1)'
              : 'none',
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
            } px-4 rounded-full inline-flex items-center justify-center gap-1.5 text-center whitespace-nowrap font-semibold cursor-pointer select-none ${
              isActive
                ? 'text-[#1d1d1f]'
                : 'text-[#667085] hover:text-[#1d1d1f]'
            }`}
            style={{ transition: 'color 200ms ease' }}
          >
            {opt.icon && <span className="shrink-0 flex items-center">{opt.icon}</span>}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
