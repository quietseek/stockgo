import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Loader2, RefreshCw, Search, X } from 'lucide-react';
import type { ProviderModel } from '../../types/domain';
import { isMobilePlatform } from '../../services/wailsBridge';
import { BACK_PRIORITY, useBackHandler } from '../../utils/mobileBack';

export interface ModelComboboxProps {
  value: string;
  placeholder?: string;
  models: ProviderModel[];
  fetched: boolean;
  loading: boolean;
  error?: string;
  openSignal?: number;
  disabled?: boolean;
  onChange: (value: string, immediate?: boolean) => void;
  onFetch: () => Promise<void> | void;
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

export function filterProviderModels(models: ProviderModel[], rawQuery: string): ProviderModel[] {
  const tokens = rawQuery
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return models;
  return models.filter((m) => {
    const haystack = `${m.id} ${m.displayName || ''} ${m.ownedBy || ''}`.toLowerCase();
    return tokens.every((t) => haystack.includes(t));
  });
}

/**
 * Editable model input paired with a searchable remote model picker:
 * - Desktop: body-portaled popover with search input & auto viewport flipping.
 * - Mobile: Bottom Picker Sheet with search bar and touch-friendly rows.
 * - Always preserves manual text editing as fallback if the endpoint doesn't expose /models.
 */
export const ModelCombobox: React.FC<ModelComboboxProps> = ({
  value,
  placeholder = 'gpt-4o-mini',
  models,
  fetched,
  loading,
  error,
  openSignal = 0,
  disabled = false,
  onChange,
  onFetch,
}) => {
  const [open, setOpen] = useState(false);
  const [sheetMode, setSheetMode] = useState(false);
  const [menuPos, setMenuPos] = useState<MenuPos | null>(null);
  const [query, setQuery] = useState('');

  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const dragStartYRef = useRef<number | null>(null);
  const lastSignalRef = useRef<number>(openSignal);

  useBackHandler(open, () => setOpen(false), BACK_PRIORITY.OVERLAY);

  // Allow parent ("获取模型" button) to open the picker right when fetch starts/finishes.
  useEffect(() => {
    if (openSignal !== lastSignalRef.current) {
      lastSignalRef.current = openSignal;
      if (openSignal > 0) {
        setQuery('');
        setOpen(true);
      }
    }
  }, [openSignal]);

  const filteredModels = useMemo(() => filterProviderModels(models, query), [models, query]);

  const updatePosition = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    const rect = root.getBoundingClientRect();
    const margin = 10;
    const gap = 4;
    const desiredHeight = 300;
    const spaceBelow = window.innerHeight - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openUpward = spaceBelow < 220 && spaceAbove > spaceBelow;

    const width = Math.max(rect.width, 260);
    const clampedLeft = Math.max(
      margin,
      Math.min(rect.left, window.innerWidth - width - margin)
    );

    if (openUpward) {
      setMenuPos({
        left: clampedLeft,
        width,
        bottom: window.innerHeight - rect.top + gap,
        maxHeight: Math.max(150, Math.min(desiredHeight, spaceAbove - gap)),
      });
    } else {
      setMenuPos({
        left: clampedLeft,
        width,
        top: rect.bottom + gap,
        maxHeight: Math.max(150, Math.min(desiredHeight, spaceBelow - gap)),
      });
    }
  }, []);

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
    if (!open || sheetMode) return;
    const raf = requestAnimationFrame(() => {
      searchInputRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(raf);
  }, [open, sheetMode]);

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
    const onViewportChange = (e: Event) => {
      if (e.type === 'scroll' && e.target instanceof Node && menuRef.current?.contains(e.target)) {
        return;
      }
      updatePosition();
    };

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

  const handleOpenPicker = () => {
    if (disabled) return;
    if (open) {
      setOpen(false);
      return;
    }
    setQuery('');
    setOpen(true);
    if (!fetched && !loading) {
      void onFetch();
    }
  };

  const handleSelectModel = (modelId: string) => {
    onChange(modelId, true);
    setOpen(false);
  };

  const trimmedQuery = query.trim();

  const renderPickerBody = (isSheet: boolean) => (
    <>
      <div className="mg-model-search-bar">
        <Search size={13} className="mg-model-search-icon" />
        <input
          ref={searchInputRef}
          type="text"
          className="mg-model-search-input"
          value={query}
          placeholder="搜索模型名称…"
          onChange={(e) => setQuery(e.target.value)}
        />
        {query && (
          <button
            type="button"
            className="mg-model-search-clear"
            title="清空搜索"
            onClick={() => setQuery('')}
          >
            <X size={12} />
          </button>
        )}
        <button
          type="button"
          className="mg-icon-btn"
          style={{ width: 24, height: 24, minWidth: 24, padding: 0 }}
          title="重新从接口获取模型列表"
          disabled={loading}
          onClick={() => void onFetch()}
        >
          <RefreshCw size={12} className={loading ? 'spin' : ''} />
        </button>
      </div>

      <div className={isSheet ? 'mg-picker-list' : 'mg-model-list'}>
        {loading && models.length === 0 ? (
          <div className="mg-model-empty">
            <Loader2 size={15} className="spin" />
            <span>正在从接口获取模型列表…</span>
          </div>
        ) : error && models.length === 0 ? (
          <div className="mg-model-empty is-error">
            <span>{error}</span>
            <button
              type="button"
              className="btn btn-sm"
              disabled={loading}
              onClick={() => void onFetch()}
            >
              重试
            </button>
            <span className="mg-model-empty-sub">也可以直接在输入框手动填写模型名称</span>
          </div>
        ) : filteredModels.length > 0 ? (
          <>
            {error && <div className="mg-model-inline-err">{error}</div>}
            {filteredModels.map((m) => {
              const active = m.id === value;
              const hint = m.displayName || m.ownedBy || '';
              return (
                <button
                  key={m.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  title={m.id}
                  className={
                    isSheet
                      ? `mg-picker-option ${active ? 'is-active' : ''}`
                      : `mg-select-item ${active ? 'is-active' : ''}`
                  }
                  onClick={() => handleSelectModel(m.id)}
                >
                  <span className={isSheet ? 'mg-picker-option-text' : 'mg-select-item-text'}>
                    <span
                      className={`${isSheet ? 'mg-picker-option-label' : 'mg-select-item-label'} mono`}
                    >
                      {m.id}
                    </span>
                    {hint && (
                      <span className={isSheet ? 'mg-picker-option-hint' : 'mg-select-item-hint'}>
                        {hint}
                      </span>
                    )}
                  </span>
                  {active && <Check size={isSheet ? 16 : 13} className="mg-select-check" />}
                </button>
              );
            })}
          </>
        ) : (
          <div className="mg-model-empty">
            <span>
              {trimmedQuery ? `未找到匹配「${trimmedQuery}」的模型` : '暂无可用模型'}
            </span>
            {trimmedQuery && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => handleSelectModel(trimmedQuery)}
              >
                使用「{trimmedQuery}」
              </button>
            )}
          </div>
        )}
      </div>

      {models.length > 0 && (
        <div className="mg-model-foot">
          <span>
            {trimmedQuery
              ? `匹配 ${filteredModels.length} / ${models.length} 个模型`
              : `共 ${models.length} 个可用模型`}
          </span>
          {loading && <span>刷新中…</span>}
        </div>
      )}
    </>
  );

  return (
    <div ref={rootRef} className={`mg-model-combo ${open ? 'is-open' : ''}`}>
      <input
        className="input mono mg-model-combo-input"
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value.trim(), false)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            handleOpenPicker();
          }
        }}
      />
      <button
        type="button"
        className="mg-model-combo-toggle"
        disabled={disabled}
        title="从接口选择模型"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={handleOpenPicker}
      >
        {loading ? (
          <Loader2 size={13} className="spin" />
        ) : (
          <ChevronDown size={13} className="mg-select-caret" />
        )}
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
                  className="mg-picker-sheet mg-model-sheet"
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
                    <div className="mg-picker-title">选择模型</div>
                  </div>
                  {renderPickerBody(true)}
                </div>
              </div>,
              document.body
            )
          : menuPos &&
            createPortal(
              <div
                ref={menuRef}
                className="mg-select-menu mg-select-menu-portal mg-model-popover"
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
                {renderPickerBody(false)}
              </div>,
              document.body
            ))}
    </div>
  );
};
