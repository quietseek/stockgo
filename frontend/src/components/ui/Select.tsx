import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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

interface MenuPos {
  left: number;
  width: number;
  maxHeight: number;
  top?: number;
  bottom?: number;
}

/**
 * MarkGo-style custom dropdown select rendered in a body portal with automatic
 * upward/downward viewport flipping so it is never clipped inside Bottom Sheets or modals.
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
  const [menuPos, setMenuPos] = useState<MenuPos | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const selected = options.find((o) => o.value === value);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const margin = 10;
    const gap = 4;
    const estimatedHeight = Math.min(240, options.length * 40 + 12);
    const spaceBelow = window.innerHeight - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openUpward = spaceBelow < Math.min(estimatedHeight, 180) && spaceAbove > spaceBelow;

    const width = Math.max(rect.width, 132);
    const clampedLeft = Math.max(
      margin,
      Math.min(rect.left, window.innerWidth - width - margin)
    );

    if (openUpward) {
      setMenuPos({
        left: clampedLeft,
        width,
        bottom: window.innerHeight - rect.top + gap,
        maxHeight: Math.max(110, Math.min(240, spaceAbove - gap)),
      });
    } else {
      setMenuPos({
        left: clampedLeft,
        width,
        top: rect.bottom + gap,
        maxHeight: Math.max(110, Math.min(240, spaceBelow - gap)),
      });
    }
  }, [options.length]);

  useLayoutEffect(() => {
    if (!open) {
      setMenuPos(null);
      return;
    }
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (rootRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onViewportChange = () => updatePosition();

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [open, updatePosition]);

  return (
    <div ref={rootRef} className={`mg-select ${open ? 'is-open' : ''} ${className}`}>
      <button
        ref={triggerRef}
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

      {open &&
        menuPos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            className="mg-select-menu mg-select-menu-portal"
            role="listbox"
            style={{
              left: menuPos.left,
              width: menuPos.width,
              top: menuPos.top,
              bottom: menuPos.bottom,
              maxHeight: menuPos.maxHeight,
            }}
            onClick={(e) => e.stopPropagation()}
          >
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
          </div>,
          document.body
        )}
    </div>
  );
};
