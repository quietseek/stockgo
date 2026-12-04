import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { isMobilePlatform } from '../../services/wailsBridge';
import { BACK_PRIORITY, useBackHandler } from '../../utils/mobileBack';

export interface SelectOption {
  value: string;
  label: string;
  hint?: string;
  disabled?: boolean;
}

interface SelectProps {
  value: string;
  options: SelectOption[];
  title?: string;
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

function shouldUseBottomSheet(): boolean {
  if (isMobilePlatform()) return true;
  if (typeof window !== 'undefined' && window.innerWidth <= 640) return true;
  return false;
}

/**
 * Adaptive custom select:
 * - Desktop: body-portaled popover with automatic upward/downward viewport flipping.
 * - Mobile: native-feel full-width Bottom Picker Sheet with large touch targets.
 */
export const Select: React.FC<SelectProps> = ({
  value,
  options,
  title,
  placeholder = '请选择',
  disabled = false,
  className = '',
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const [sheetMode, setSheetMode] = useState(false);
  const [menuPos, setMenuPos] = useState<MenuPos | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const dragStartYRef = useRef<number | null>(null);

  useBackHandler(open, () => setOpen(false), BACK_PRIORITY.OVERLAY);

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
    const mobileSheet = shouldUseBottomSheet();
    setSheetMode(mobileSheet);
    if (!mobileSheet) {
      updatePosition();
    }
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    if (sheetMode) {
      return () => document.removeEventListener('keydown', onKey);
    }

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (rootRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onViewportChange = () => updatePosition();

    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [open, sheetMode, updatePosition]);

  const handleToggle = () => {
    if (disabled) return;
    setOpen((v) => !v);
  };

  const handleSelect = (opt: SelectOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
  };

  return (
    <div ref={rootRef} className={`mg-select ${open ? 'is-open' : ''} ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        className="mg-select-trigger"
        disabled={disabled}
        onClick={handleToggle}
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
        typeof document !== 'undefined' &&
        (sheetMode
          ? createPortal(
              <div
                className="mg-picker-backdrop"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(false);
                }}
              >
                <div
                  ref={menuRef}
                  className="mg-picker-sheet"
                  role="listbox"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div
                    className="mg-picker-header"
                    onTouchStart={(e) => {
                      dragStartYRef.current = e.touches[0]?.clientY ?? null;
                    }}
                    onTouchEnd={(e) => {
                      const startY = dragStartYRef.current;
                      dragStartYRef.current = null;
                      const endY = e.changedTouches[0]?.clientY;
                      if (startY != null && endY != null && endY - startY > 48) {
                        setOpen(false);
                      }
                    }}
                  >
                    <div className="mg-picker-handle" aria-hidden="true" />
                    <div className="mg-picker-title">{title || placeholder}</div>
                  </div>
                  <div className="mg-picker-list">
                    {options.map((opt) => {
                      const active = opt.value === value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="option"
                          aria-selected={active}
                          disabled={opt.disabled}
                          className={`mg-picker-option ${active ? 'is-active' : ''}`}
                          onClick={() => handleSelect(opt)}
                        >
                          <span className="mg-picker-option-text">
                            <span className="mg-picker-option-label">{opt.label}</span>
                            {opt.hint && <span className="mg-picker-option-hint">{opt.hint}</span>}
                          </span>
                          {active && <Check size={16} className="mg-select-check" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>,
              document.body
            )
          : menuPos &&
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
                      onClick={() => handleSelect(opt)}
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
            ))}
    </div>
  );
};
