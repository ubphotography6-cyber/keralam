import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
}

interface ScrollableSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
}

export const ScrollableSelect: React.FC<ScrollableSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = '',
  disabled = false,
  ariaLabel,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const selected = options.find((opt) => opt.value === value);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const timer = window.setTimeout(() => {
      listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 40);
    return () => window.clearTimeout(timer);
  }, [open]);

  return (
    <div ref={containerRef} className="w-full">
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
        className={`w-full rounded-xl border border-[#D4DCD7] px-3.5 py-2.5 text-sm min-h-[44px] flex items-center justify-between gap-2 text-left transition-colors ${
          disabled
            ? 'bg-[#F7F8F6] text-[#5C6963] cursor-not-allowed'
            : open
            ? 'bg-white border-[#0B5D46] text-[#111916]'
            : 'bg-white text-[#111916] hover:border-[#0B5D46]/60'
        }`}
      >
        <span className={`truncate ${selected ? 'text-[#111916]' : 'text-[#5C6963]'}`}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-[#5C6963] shrink-0 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && !disabled && (
        <div
          ref={listRef}
          role="listbox"
          className="mt-1.5 w-full rounded-xl border border-[#D4DCD7] bg-white shadow-sm max-h-56 overflow-y-auto overscroll-contain touch-pan-y divide-y divide-[#F1F4F2]"
        >
          {options.map((opt) => {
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
                className={`w-full px-3.5 py-2.5 text-sm text-left flex items-center justify-between gap-2 min-h-[44px] transition-colors ${
                  isSelected
                    ? 'bg-[#0B5D46]/10 text-[#0B5D46] font-semibold'
                    : 'text-[#111916] hover:bg-[#F7F8F6]'
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {isSelected && <Check className="w-4 h-4 text-[#0B5D46] shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
