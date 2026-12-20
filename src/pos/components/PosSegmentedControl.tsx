import React from 'react';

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

  return (
    <div
      role="tablist"
      className={`p-1 gap-0.5 rounded-xl bg-[#E5E8EE] items-center ${
        fullWidth ? 'flex w-full' : 'inline-flex max-w-full overflow-x-auto no-scrollbar'
      } ${className}`}
    >
      {options.map((opt) => {
        const isActive = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(opt.value)}
            className={`${heightClass} ${
              fullWidth ? 'flex-1' : 'shrink-0'
            } px-4 rounded-lg inline-flex items-center justify-center gap-1.5 text-center whitespace-nowrap font-semibold transition-colors cursor-pointer select-none ${
              isActive
                ? 'bg-white text-[#1d1d1f] shadow-[0_1px_3px_rgba(0,0,0,0.10),0_1px_2px_rgba(0,0,0,0.06)]'
                : 'bg-transparent text-[#667085] hover:text-[#1d1d1f]'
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
