import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownUp,
  Check,
  ChevronDown,
  Minus,
  PencilLine,
  Plus,
  PlusCircle,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  LiveQuote,
  Market,
  PortfolioSummary,
  WatchlistItem,
} from '../types/domain';
import { isMobilePlatform } from '../services/wailsBridge';
import { BACK_PRIORITY, useBackHandler } from '../utils/mobileBack';
import {
  formatMoney,
  formatPercent,
  formatPrice,
  formatShares,
  normalizeSymbolKey,
  trendClass,
} from '../utils/format';

interface WatchlistTableProps {
  watchlist: WatchlistItem[];
  customGroups: string[];
  quotes: Record<string, LiveQuote>;
  summary: PortfolioSummary;
  selectedSymbol: string | null;
  hideAmounts: boolean;
  quotesLoading: boolean;
  filterText: string;
  onRefresh: () => void;
  onSelect: (symbol: string) => void;
  onOpenSearch: (initialKeyword?: string) => void;
  onAddTransactionFor: (item: WatchlistItem) => void;
  onDiagnoseAI: (item: WatchlistItem) => void;
  onRemoveItem: (symbol: string) => void;
}

type SortKey = 'order' | 'changePercent' | 'price' | 'unrealizedPnl';

function compactMarketTag(market: Market): string | null {
  switch (market) {
    case 'HK':
      return 'HK';
    case 'US':
      return 'US';
    case 'FUND':
      return '基';
    default:
      return null;
  }
}

export const WatchlistTable: React.FC<WatchlistTableProps> = ({
  watchlist,
  customGroups,
  quotes,
  summary,
  selectedSymbol,
  hideAmounts,
  quotesLoading,
  filterText,
  onRefresh,
  onSelect,
  onOpenSearch,
  onAddTransactionFor,
  onDiagnoseAI,
  onRemoveItem,
}) => {
  const [activeTab, setActiveTab] = useState<string>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('order');
  const [sortDesc, setSortDesc] = useState<boolean>(true);
  const [editMode, setEditMode] = useState<boolean>(false);
  const [filterMenuOpen, setFilterMenuOpen] = useState<boolean>(false);
  const filterMenuRef = useRef<HTMLDivElement | null>(null);

  useBackHandler(filterMenuOpen, () => setFilterMenuOpen(false), BACK_PRIORITY.OVERLAY);
  useBackHandler(editMode, () => setEditMode(false), BACK_PRIORITY.SUBVIEW);

  useEffect(() => {
    if (!filterMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('.mg-picker-sheet')) return;
      if (filterMenuRef.current && !filterMenuRef.current.contains(target)) {
        setFilterMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFilterMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [filterMenuOpen]);

  const handleSort = (key: SortKey) => {
    if (key === 'order') {
      setSortKey('order');
      return;
    }
    if (sortKey === key) {
      if (sortDesc) {
        setSortDesc(false);
      } else {
        setSortKey('order');
        setSortDesc(true);
      }
    } else {
      setSortKey(key);
      setSortDesc(true);
    }
  };

  const rows = useMemo(() => {
    const qLower = filterText.trim().toLowerCase();

    const filtered = watchlist.filter((w) => {
      const key = normalizeSymbolKey(w.symbol);
      const pos = summary.positions[key];

      if (qLower) {
        const hit =
          w.name.toLowerCase().includes(qLower) ||
          w.code.toLowerCase().includes(qLower) ||
          w.symbol.toLowerCase().includes(qLower);
        if (!hit) return false;
      }

      if (activeTab === 'ALL') return true;
      if (activeTab === 'HOLDING') return Boolean(pos?.hasPosition);
      if (activeTab === 'CLEARED') return Boolean(pos?.isCleared);
      if (activeTab === 'CN' || activeTab === 'HK' || activeTab === 'US' || activeTab === 'FUND') {
        return w.market === activeTab;
      }
      return w.group === activeTab;
    });

    return [...filtered].sort((a, b) => {
      if (sortKey === 'order') return a.order - b.order;
      const ka = normalizeSymbolKey(a.symbol);
      const kb = normalizeSymbolKey(b.symbol);
      const qa = quotes[ka];
      const qb = quotes[kb];
      const pa = summary.positions[ka];
      const pb = summary.positions[kb];

      const getVal = (q?: LiveQuote, p?: PortfolioSummary['positions'][string]): number => {
        switch (sortKey) {
          case 'changePercent':
            return q?.changePercent ?? -9999;
          case 'price':
            return q?.price ?? 0;
          case 'unrealizedPnl':
            return p?.hasPosition ? p.unrealizedPnlCNY : p?.isCleared ? p.realizedPnlCNY : -9e12;
          default:
            return 0;
        }
      };

      const diff = getVal(qa, pa) - getVal(qb, pb);
      return sortDesc ? -diff : diff;
    });
  }, [watchlist, quotes, summary, activeTab, sortKey, sortDesc, filterText]);

  const activeGroups = useMemo(() => {
    const used = new Set(watchlist.map((w) => w.group).filter(Boolean));
    return customGroups.filter((g) => used.has(g));
  }, [watchlist, customGroups]);

  const hasAnyHoldingOrCleared = summary.holdingCount > 0 || summary.clearedCount > 0;

  const tabs: Array<{ id: string; label: string; group?: string }> = [
    { id: 'ALL', label: '全部自选', group: '视图' },
    ...(summary.holdingCount > 0 ? [{ id: 'HOLDING', label: `持仓中 (${summary.holdingCount})`, group: '视图' }] : []),
    ...(summary.clearedCount > 0 ? [{ id: 'CLEARED', label: `已清仓 (${summary.clearedCount})`, group: '视图' }] : []),
    { id: 'CN', label: 'A 股', group: '市场' },
    { id: 'HK', label: '港股', group: '市场' },
    { id: 'US', label: '美股', group: '市场' },
    { id: 'FUND', label: '基金', group: '市场' },
    ...activeGroups.map((g) => ({ id: g, label: g, group: '分组' })),
  ];

  const activeTabLabel = tabs.find((t) => t.id === activeTab)?.label || '全部自选';

  const trimmedQuery = filterText.trim();

  return (
    <section className="phone-watchlist mg-watchlist">
      {/* MarkGo-style Sidebar Header: Category Dropdown on Left + Quiet Action Icons on Right */}
      <div className="mg-wl-header">
        <div className="mg-wl-filter" ref={filterMenuRef}>
          <button
            type="button"
            className={`mg-wl-filter-btn ${filterMenuOpen ? 'is-open' : ''}`}
            onClick={() => setFilterMenuOpen((v) => !v)}
            aria-haspopup="listbox"
            aria-expanded={filterMenuOpen}
            title="筛选自选分类"
          >
            <span className="mg-wl-filter-label">{activeTabLabel}</span>
            <span className="mg-wl-filter-count num">{rows.length}</span>
            <ChevronDown size={12} className="mg-wl-filter-caret" />
          </button>

          {filterMenuOpen &&
            (isMobilePlatform() || (typeof window !== 'undefined' && window.innerWidth <= 640)
              ? createPortal(
                  <div
                    className="mg-picker-backdrop"
                    onClick={(e) => {
                      e.stopPropagation();
                      setFilterMenuOpen(false);
                    }}
                  >
                    <div
                      className="mg-picker-sheet"
                      role="listbox"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="mg-picker-header">
                        <div className="mg-picker-handle" aria-hidden="true" />
                        <div className="mg-picker-title">筛选分类</div>
                      </div>
                      <div className="mg-picker-list">
                        {tabs.map((t, idx) => {
                          const prevGroup = idx > 0 ? tabs[idx - 1].group : undefined;
                          const showGroup = t.group && t.group !== prevGroup;
                          const isActive = activeTab === t.id;
                          return (
                            <React.Fragment key={t.id}>
                              {showGroup && <div className="mg-picker-group-label">{t.group}</div>}
                              <button
                                type="button"
                                role="option"
                                aria-selected={isActive}
                                className={`mg-picker-option ${isActive ? 'is-active' : ''}`}
                                onClick={() => {
                                  setActiveTab(t.id);
                                  setFilterMenuOpen(false);
                                }}
                              >
                                <span className="mg-picker-option-label">{t.label}</span>
                                {isActive && <Check size={16} className="mg-select-check" />}
                              </button>
                            </React.Fragment>
                          );
                        })}
                      </div>
                    </div>
                  </div>,
                  document.body
                )
              : (
                  <div className="mg-wl-filter-menu" role="listbox">
                    {tabs.map((t, idx) => {
                      const prevGroup = idx > 0 ? tabs[idx - 1].group : undefined;
                      const showGroup = t.group && t.group !== prevGroup;
                      const isActive = activeTab === t.id;
                      return (
                        <React.Fragment key={t.id}>
                          {showGroup && <div className="mg-dropdown-section">{t.group}</div>}
                          <button
                            type="button"
                            role="option"
                            aria-selected={isActive}
                            className={`mg-dropdown-item ${isActive ? 'is-active' : ''}`}
                            onClick={() => {
                              setActiveTab(t.id);
                              setFilterMenuOpen(false);
                            }}
                          >
                            <span>{t.label}</span>
                            {isActive && <Check size={12} />}
                          </button>
                        </React.Fragment>
                      );
                    })}
                  </div>
                ))}
        </div>

        <div className="mg-wl-actions">
          <button
            type="button"
            className="mg-icon-btn"
            onClick={() => onOpenSearch('')}
            title="添加自选 (Ctrl+K)"
          >
            <Plus size={14} />
          </button>
          <button
            type="button"
            className={`mg-icon-btn ${editMode ? 'is-active' : ''}`}
            onClick={() => setEditMode((v) => !v)}
            title={editMode ? '完成编辑' : '管理自选'}
          >
            {editMode ? <Check size={13.5} /> : <PencilLine size={13} />}
          </button>
          <button
            type="button"
            className="mg-icon-btn"
            onClick={onRefresh}
            title="刷新行情"
          >
            <RefreshCw size={13} className={quotesLoading ? 'spin' : ''} />
          </button>
        </div>
      </div>

      {/* Subtle 3-Column Sort Header */}
      <div className={`pw-col-head ${editMode ? 'is-editing' : ''}`}>
        <button
          type="button"
          className={`pw-col-btn ${sortKey === 'order' ? 'is-active' : ''}`}
          onClick={() => handleSort('order')}
          title="恢复默认排序"
        >
          标的
        </button>

        <button
          type="button"
          className={`pw-col-btn text-right ${sortKey === 'unrealizedPnl' ? 'is-active' : ''}`}
          onClick={() => handleSort('unrealizedPnl')}
          title="按持有盈亏排序"
        >
          {hasAnyHoldingOrCleared ? '持有 / 今日' : '持仓盈亏'}
          <ArrowDownUp size={10} />
        </button>

        {editMode ? (
          <span className="pw-col-btn text-right">管理</span>
        ) : (
          <button
            type="button"
            className={`pw-col-btn text-right ${sortKey === 'changePercent' ? 'is-active' : ''}`}
            onClick={() => handleSort('changePercent')}
            title="按涨跌幅排序"
          >
            涨跌 / 现价
            <ArrowDownUp size={10} />
          </button>
        )}
      </div>

      {/* Scrollable Stock List */}
      <div className="pw-list-scroll">
        {rows.length === 0 ? (
          <div className="empty-state pw-empty">
            <span>{trimmedQuery ? `自选中未找到「${trimmedQuery}」` : '暂无自选标的'}</span>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => onOpenSearch(trimmedQuery)}
            >
              {trimmedQuery ? (
                <>
                  <Search size={12.5} /> 全市场搜索并添加
                </>
              ) : (
                <>
                  <Plus size={13} /> 添加自选股
                </>
              )}
            </button>
          </div>
        ) : (
          <>
            {rows.map((item) => {
              const key = normalizeSymbolKey(item.symbol);
              const quote = quotes[key];
              const pos = summary.positions[key];
              const isSelected = selectedSymbol
                ? normalizeSymbolKey(selectedSymbol) === key
                : false;
              const pctTrend = trendClass(quote?.changePercent);
              const mTag = compactMarketTag(item.market);

              const holdingTooltip = pos?.hasPosition
                ? `持仓 ${formatShares(pos.shares, hideAmounts)} 股 · 均价 ${formatPrice(pos.avgCost, item.assetType)} · 市值 ${formatMoney(pos.marketValue, pos.currency, { hide: hideAmounts })} (${pos.weightPct.toFixed(1)}%)`
                : undefined;

              return (
                <div
                  key={item.symbol}
                  className={`pw-row ${isSelected ? 'is-selected' : ''} ${editMode ? 'is-editing' : ''}`}
                  onClick={() => {
                    if (!editMode) onSelect(item.symbol);
                  }}
                >
                  {/* Column 1: Name + Code */}
                  <div className="pw-col-identity">
                    <div className="pw-stock-name">{quote?.name || item.name}</div>
                    <div className="pw-stock-sub">
                      {mTag && <span className={`pw-mkt-tag m-${item.market}`}>{mTag}</span>}
                      <span className="pw-stock-code num">{item.code}</span>
                      {pos?.hasPosition && (
                        <span className="pw-pos-dot" title={holdingTooltip} />
                      )}
                    </div>
                  </div>

                  {/* Column 2: Holding Unrealized PnL / Today PnL */}
                  <div className="pw-col-pnl" title={holdingTooltip}>
                    {pos?.hasPosition ? (
                      <>
                        <span className={`pw-pnl-main num ${trendClass(pos.unrealizedPnl)}`}>
                          {formatMoney(pos.unrealizedPnl, pos.currency, {
                            signed: true,
                            hide: hideAmounts,
                            compact: true,
                          })}
                        </span>
                        <span className="pw-pnl-sub">
                          <span className="pw-pnl-tag">今</span>
                          <span className={`num ${trendClass(pos.todayPnl)}`}>
                            {formatMoney(pos.todayPnl, pos.currency, {
                              signed: true,
                              hide: hideAmounts,
                              compact: true,
                            })}
                          </span>
                        </span>
                      </>
                    ) : pos?.isCleared ? (
                      <>
                        <span className={`pw-pnl-main num ${trendClass(pos.realizedPnl)}`}>
                          {formatMoney(pos.realizedPnl, pos.currency, {
                            signed: true,
                            hide: hideAmounts,
                            compact: true,
                          })}
                        </span>
                        <span className="pw-pnl-sub">已清仓</span>
                      </>
                    ) : (
                      <span className="pw-pnl-empty" />
                    )}
                  </div>

                  {/* Column 3: Trend Pill + Price (or Edit Actions) */}
                  {editMode ? (
                    <div className="pw-edit-actions" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="icon-action"
                        title="记一笔交易流水"
                        onClick={() => onAddTransactionFor(item)}
                      >
                        <PlusCircle size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-action"
                        title="AI 深度诊断"
                        onClick={() => onDiagnoseAI(item)}
                      >
                        <Sparkles size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-action btn-danger"
                        title="从自选移除"
                        onClick={() => onRemoveItem(item.symbol)}
                      >
                        <Trash2 size={13.5} />
                      </button>
                    </div>
                  ) : (
                    <div className="pw-col-quote">
                      <span className={`pw-change-pill num ${pctTrend}`}>
                        {quote &&
                          (pctTrend === 'is-up' ? (
                            <TrendingUp size={12} strokeWidth={2.2} />
                          ) : pctTrend === 'is-down' ? (
                            <TrendingDown size={12} strokeWidth={2.2} />
                          ) : (
                            <Minus size={11} strokeWidth={2.2} />
                          ))}
                        <span>{quote ? formatPercent(quote.changePercent) : '--'}</span>
                      </span>
                      <span className="pw-price num">
                        {quote ? formatPrice(quote.price, item.assetType) : '--'}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}

            {trimmedQuery && (
              <button
                type="button"
                className="pw-search-more-btn"
                onClick={() => onOpenSearch(trimmedQuery)}
              >
                <Search size={13} />
                <span>在全市场搜索「{trimmedQuery}」并添加</span>
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
};
