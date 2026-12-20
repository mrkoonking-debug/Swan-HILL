import React, { useRef, useState, useEffect, useLayoutEffect, useCallback } from 'react';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
  badge?: string | number;
}

export interface LiquidSegmentedControlProps<T extends string> {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  variant?: 'glass' | 'emerald' | 'dark' | 'light';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  fullWidth?: boolean;
}

export function LiquidSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  variant = 'light',
  size = 'md',
  className = '',
  fullWidth = false,
}: LiquidSegmentedControlProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [pillStyle, setPillStyle] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  const updatePillPosition = useCallback(() => {
    const activeIndex = options.findIndex((o) => o.value === value);
    const activeButton = buttonRefs.current[activeIndex];
    const container = containerRef.current;

    if (activeButton && container) {
      const containerRect = container.getBoundingClientRect();
      const buttonRect = activeButton.getBoundingClientRect();
      
      const left = buttonRect.left - containerRect.left;
      const width = buttonRect.width;

      setPillStyle({
        left,
        width,
        ready: true,
      });
    }
  }, [options, value]);

  useLayoutEffect(() => {
    updatePillPosition();
  }, [updatePillPosition]);

  useEffect(() => {
    const handleResize = () => updatePillPosition();
    window.addEventListener('resize', handleResize);
    const timeout = setTimeout(updatePillPosition, 50);

    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      observer = new ResizeObserver(() => updatePillPosition());
      observer.observe(containerRef.current);
      buttonRefs.current.forEach((btn) => {
        if (btn) observer?.observe(btn);
      });
    }

    return () => {
      window.removeEventListener('resize', handleResize);
      clearTimeout(timeout);
      observer?.disconnect();
    };
  }, [updatePillPosition]);

  // Clean, flat original styling dimensions
  const sizeClasses = {
    sm: 'p-1 text-xs',
    md: 'p-1 text-xs',
    lg: 'p-1.5 text-sm',
  }[size];

  const buttonPadding = {
    sm: 'px-2.5 py-1 gap-1',
    md: 'px-3 py-1.5 gap-1.5',
    lg: 'px-3.5 py-2 gap-2',
  }[size];

  // Apple-minimal capsule container styles
  const variantTrackClasses = {
    light: 'bg-[#f2f2f7] border border-black/[0.06] rounded-full',
    glass: 'bg-[#f2f2f7] border border-black/[0.06] rounded-full',
    emerald: 'bg-[#f2f2f7] border border-black/[0.06] rounded-full',
    dark: 'bg-[#1d1d1f] border border-white/10 rounded-full',
  }[variant];

  // Sliding active capsule pill styles
  const variantPillClasses = {
    light: 'bg-[#fbfbfd] text-[#1d1d1f] shadow-[0_1px_4px_rgba(0,0,0,0.08)] border border-black/[0.06] rounded-full',
    glass: 'bg-[#fbfbfd] text-[#1d1d1f] shadow-[0_1px_4px_rgba(0,0,0,0.08)] border border-black/[0.06] rounded-full',
    emerald: 'bg-[#1d1d1f] text-[#fbfbfd] shadow-xs rounded-full',
    dark: 'bg-white/15 text-white rounded-full',
  }[variant];

  return (
    <div
      ref={containerRef}
      className={`relative inline-flex items-center select-none transition-all tabular-nums ${
        fullWidth ? 'w-full flex' : ''
      } ${sizeClasses} ${variantTrackClasses} ${className}`}
      style={{ WebkitTapHighlightColor: 'transparent' }}
    >
      {/* Sliding Active Pill (smooth horizontal slide + width resize) */}
      {pillStyle.ready && (
        <div
          className={`absolute top-1 bottom-1 left-0 pointer-events-none will-change-[transform,width] ${variantPillClasses}`}
          style={{
            transform: `translateX(${pillStyle.left}px)`,
            width: `${pillStyle.width}px`,
            opacity: pillStyle.width > 0 ? 1 : 0,
            transition: 'transform 280ms cubic-bezier(0.25, 1, 0.5, 1), width 280ms cubic-bezier(0.25, 1, 0.5, 1)',
          }}
        />
      )}

      {/* Option Buttons */}
      {options.map((option, idx) => {
        const isActive = option.value === value;

        let textColorClass = 'text-[#6e6e73] hover:text-[#1d1d1f] font-semibold';
        if (isActive) {
          if (variant === 'emerald' || variant === 'dark') {
            textColorClass = 'text-[#fbfbfd] font-semibold';
          } else {
            textColorClass = 'text-[#1d1d1f] font-semibold';
          }
        } else if (variant === 'dark') {
          textColorClass = 'text-neutral-400 hover:text-white font-semibold';
        }

        return (
          <button
            key={option.value}
            ref={(el) => {
              buttonRefs.current[idx] = el;
            }}
            type="button"
            onClick={() => onChange(option.value)}
            className={`relative z-10 inline-flex items-center justify-center whitespace-nowrap transition-colors duration-150 cursor-pointer rounded-full active:scale-[0.98] ${buttonPadding} ${textColorClass} ${
              fullWidth ? 'flex-1 min-w-0' : ''
            }`}
          >
            {option.icon && (
              <span className="shrink-0">
                {option.icon}
              </span>
            )}
            <span className="truncate">{option.label}</span>
            {option.badge !== undefined && (
              <span
                className={`ml-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold tabular-nums shrink-0 ${
                  isActive
                    ? variant === 'emerald'
                      ? 'bg-white/20 text-[#fbfbfd]'
                      : 'bg-[#edf8f0] text-[#1d6f3a]'
                    : 'bg-black/[0.06] text-[#6e6e73]'
                }`}
              >
                {option.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
