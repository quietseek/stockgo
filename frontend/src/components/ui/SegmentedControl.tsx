import React from 'react';

export interface SegmentOption<T extends string = string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
}

interface SegmentedControlProps<T extends string = string> {
  value: T;
  options: SegmentOption<T>[];
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  className?: string;
  onChange: (value: T) => void;
}

export function SegmentedControl<T extends string = string>({
  value,
  options,
  size = 'sm',
  fullWidth = false,
  className = '',
  onChange,
}: SegmentedControlProps<T>) {
  return (
    <div
      className={`mg-segmented mg-segmented-${size} ${fullWidth ? 'is-full' : ''} ${className}`}
      role="tablist"
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            className={`mg-seg-btn ${active ? 'is-active' : ''}`}
            onClick={() => onChange(opt.value)}
          >
            {opt.icon}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
