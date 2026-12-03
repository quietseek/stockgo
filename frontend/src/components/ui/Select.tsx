import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  hint?: string;
  disabled?: boolean;
}

interface SelectProps {
  value: string;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  onChange: (value: string) => void;
}

/**
 * MarkGo-style custom dropdown select avoiding inconsistent native <select> chrome.
 */
export const Select: React.FC<SelectProps> = ({
  value,
  options,
  placeholder = '请选择',
  disabled = false,
  className = '',
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={`mg-select ${open ? 'is-open' : ''} ${className}`}>
      <button
        type="button"
        className="mg-select-trigger"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="mg-select-label">
          {selected ? selected.label : placeholder}
        </span>
        {selected?.hint && <span className="mg-select-hint">{selected.hint}</span>}
        <ChevronDown size={13} className="mg-select-caret" />
      </button>

      {open && (
        <div className="mg-select-menu" role="listbox">
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={active}
                disabled={opt.disabled}
                className={`mg-select-item ${active ? 'is-active' : ''}`}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
              >
                <span className="mg-select-item-text">
                  <span className="mg-select-item-label">{opt.label}</span>
                  {opt.hint && <span className="mg-select-item-hint">{opt.hint}</span>}
                </span>
                {active && <Check size={13} className="mg-select-check" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
