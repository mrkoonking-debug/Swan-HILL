import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface PosSelectOption {
  value: string;
  label: string;
  sublabel?: string;
}

interface PosSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: PosSelectOption[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  buttonClassName?: string;
}

export const PosSelect: React.FC<PosSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = '-- เลือกรายการ --',
  disabled = false,
  className = '',
  buttonClassName = '',
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  return (
    <div ref={containerRef} className={`relative w-full ${className}`}>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`w-full h-11 px-4 rounded-full bg-[#F2F4F7] hover:bg-[#EAECEF] focus:bg-white border border-black/[0.06] focus:border-[#007AFF]/50 text-left text-sm text-[#1d1d1f] flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed outline-none ${buttonClassName}`}
      >
        <span
          className={`truncate ${
            selected ? 'text-[#1d1d1f] font-medium' : 'text-[#667085]'
          }`}
        >
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-[#667085] shrink-0 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 mt-1.5 z-50 bg-white rounded-2xl border border-black/[0.06] shadow-[0_14px_38px_-10px_rgba(15,23,42,0.22)] p-1.5 max-h-64 overflow-y-auto"
        >
          {options.length === 0 ? (
            <div className="px-3.5 py-3 text-xs text-[#667085] text-center">
              ไม่มีตัวเลือก
            </div>
          ) : (
            options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`w-full px-3.5 py-2.5 rounded-xl text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#EEF5FF] text-[#0055B8]'
                      : 'text-[#1d1d1f] hover:bg-[#F2F4F7]'
                  }`}
                >
                  <div className="min-w-0">
                    <p
                      className={`text-sm truncate ${
                        isSelected ? 'font-semibold' : 'font-medium'
                      }`}
                    >
                      {opt.label}
                    </p>
                    {opt.sublabel && (
                      <p className="text-[11px] text-[#667085] truncate">
                        {opt.sublabel}
                      </p>
                    )}
                  </div>
                  {isSelected && (
                    <Check className="w-4 h-4 text-[#007AFF] shrink-0" />
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
