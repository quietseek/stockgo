import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp,
  Bell,
  ChevronDown,
  ChevronUp,
  ChevronsDownUp,
  Droplet,
  Eye,
  EyeOff,
  Ghost,
  LineChart,
  Maximize2,
  PanelTopClose,
  PanelTopOpen,
  Pin,
  PlusCircle,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import type { LiveQuote, Market, PortfolioSummary, WatchlistItem } from '../types/domain';
import type { TriggeredAlertEvent } from '../engine/alertEngine';
import {
  formatCompactNumber,
  formatMoney,
  formatPercent,
  formatPrice,
  formatShares,
  normalizeSymbolKey,
  trendClass,
} from '../utils/format';
import {
  computeIntradayPositionPct,
  computeMiniBreadth,
  computeMiniIdealHeight,
  filterAndSortMiniWatchlist,
  formatMiniRowMetric,
  getNextMiniMetricMode,
  getNextMiniSortMode,
  MINI_METRIC_LABELS,
  MINI_SORT_LABELS,
  type MiniFilterTab,
  type MiniMetricMode,
  type MiniPnlDisplay,
  type MiniSortMode,
} from '../utils/miniWidget';
import { TrafficLights } from './TrafficLights';

const MINI_PREFS_STORAGE_KEY = 'stockgo:mini-widget-prefs-v1';

interface MiniWidgetPrefs {
  filter: MiniFilterTab;
  sort: MiniSortMode;
  metricMode: MiniMetricMode;
  pnlDisplay: MiniPnlDisplay;
  indexCollapsed: boolean;
}

const DEFAULT_PREFS: MiniWidgetPrefs = {
  filter: 'ALL',
  sort: 'order',
  metricMode: 'changePct',
  pnlDisplay: 'today',
  indexCollapsed: false,
};

function loadMiniPrefs(): MiniWidgetPrefs {
  try {
    const raw = localStorage.getItem(MINI_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<MiniWidgetPrefs>;
    return {
      filter: parsed.filter || 'ALL',
      sort: parsed.sort || 'order',
      metricMode: parsed.metricMode || 'changePct',
      pnlDisplay: parsed.pnlDisplay || 'today',
      indexCollapsed: Boolean(parsed.indexCollapsed),
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function shortenIndexName(name: string): string {
  const map: Record<string, string> = {
    上证指数: '上证',
    深证成指: '深证',
    创业板指: '创业板',
    科创50: '科创50',
    沪深300: '沪深300',
    恒生指数: '恒指',
    恒生科技: '恒科',
    纳斯达克: '纳指',
    标普500: '标普',
    道琼斯: '道指',
  };
  if (map[name]) return map[name];
  return name.length > 5 ? name.slice(0, 4) : name;
}

function marketTagText(market: Market): string | null {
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

function marketFilterLabel(market: Market): string {
  switch (market) {
    case 'CN':
      return 'A股';
    case 'HK':
      return '港';
    case 'US':
      return '美';
    case 'FUND':
      return '基';
  }
}

const OPACITY_PRESETS = [0.5, 0.7, 0.85, 1] as const;

function clampMiniOpacity(v: number): number {
  if (!Number.isFinite(v) || v <= 0) return 1;
  return Math.round(Math.max(0.35, Math.min(1, v)) * 100) / 100;
}

function nextCycleOpacity(current: number): number {
  const steps = [1, 0.85, 0.65, 0.45];
  const cur = clampMiniOpacity(current);
  for (const s of steps) {
    if (cur > s + 0.03) return s;
  }
  return 1;
}

interface MiniWidgetViewProps {
  indices: LiveQuote[];
  watchlist: WatchlistItem[];
  quotes: Record<string, LiveQuote>;
  summary: PortfolioSummary;
  topAlert?: TriggeredAlertEvent | null;
  lastQuoteAt: string;
  hideAmounts: boolean;
  alwaysOnTop: boolean;
  compactStrip: boolean;
  miniOpacity: number;
  opacitySupported: boolean;
  bossKey: string;
  refreshing: boolean;
  onToggleHide: () => void;
  onTogglePin: () => void;
  onToggleCompact: (nextCompact: boolean, preferredHeight: number) => void;
  onFitHeight: (preferredHeight: number, force?: boolean) => void;
  onChangeOpacity: (nextOpacity: number) => void;
  onBossHide: () => void;
  onRefresh: () => void;
  onExpand: (symbol?: string, targetTab?: 'detail' | 'ai') => void;
  onAddTransactionFor?: (item: WatchlistItem) => void;
  onExplainAlertAI?: (ev: TriggeredAlertEvent) => void;
  onClose: () => void;
  onMinimise: () => void;
}

export const MiniWidgetView: React.FC<MiniWidgetViewProps> = ({
  indices,
  watchlist,
  quotes,
  summary,
  topAlert,
  lastQuoteAt,
  hideAmounts,
  alwaysOnTop,
  compactStrip,
  miniOpacity,
  opacitySupported,
  bossKey,
  refreshing,
  onToggleHide,
  onTogglePin,
  onToggleCompact,
  onFitHeight,
  onChangeOpacity,
  onBossHide,
  onRefresh,
  onExpand,
  onAddTransactionFor,
  onExplainAlertAI,
  onClose,
  onMinimise,
}) => {
  const [prefs, setPrefs] = useState<MiniWidgetPrefs>(() => loadMiniPrefs());
  const [expandedSymbol, setExpandedSymbol] = useState<string | null>(null);
  const [opacityOpen, setOpacityOpen] = useState(false);
  const indexTrackRef = useRef<HTMLDivElement | null>(null);
  const stripTrackRef = useRef<HTMLDivElement | null>(null);
  const autoFittedRef = useRef(false);

  const opacityPct = Math.round(clampMiniOpacity(miniOpacity) * 100);
  const bossHint = bossKey && bossKey !== 'off' ? `一键隐身 (${bossKey} 隐藏/恢复)` : '一键隐身至系统托盘';

  const updatePrefs = useCallback((patch: Partial<MiniWidgetPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(MINI_PREFS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const hasHoldings = summary.holdingCount > 0;

  // Present markets in watchlist (show market pills only when user tracks multiple markets)
  const presentMarkets = useMemo<Market[]>(() => {
    const order: Market[] = ['CN', 'HK', 'US', 'FUND'];
    const set = new Set(watchlist.map((w) => w.market));
    return order.filter((m) => set.has(m));
  }, [watchlist]);

  // Effective filter falls back to ALL if previously selected tab is now empty
  const effectiveFilter: MiniFilterTab = useMemo(() => {
    if (prefs.filter === 'HOLDING' && !hasHoldings) return 'ALL';
    if (
      (prefs.filter === 'CN' || prefs.filter === 'HK' || prefs.filter === 'US' || prefs.filter === 'FUND') &&
      !presentMarkets.includes(prefs.filter)
    ) {
      return 'ALL';
    }
    return prefs.filter;
  }, [prefs.filter, hasHoldings, presentMarkets]);

  const effectiveMetric: MiniMetricMode = useMemo(() => {
    if (prefs.metricMode === 'todayPnl' && (!hasHoldings || hideAmounts)) {
      return 'changePct';
    }
    if (prefs.metricMode === 'unrealizedPct' && !hasHoldings) {
      return 'changePct';
    }
    return prefs.metricMode;
  }, [prefs.metricMode, hasHoldings, hideAmounts]);

  const effectiveSort: MiniSortMode = useMemo(() => {
    if (prefs.sort === 'pnl_desc' && !hasHoldings) return 'order';
    return prefs.sort;
  }, [prefs.sort, hasHoldings]);

  const rows = useMemo(
    () => filterAndSortMiniWatchlist(watchlist, quotes, summary, effectiveFilter, effectiveSort),
    [watchlist, quotes, summary, effectiveFilter, effectiveSort]
  );

  const breadth = useMemo(() => computeMiniBreadth(rows, quotes), [rows, quotes]);

  const showIndices = indices.length > 0 && !prefs.indexCollapsed;
  const showFilterBar = watchlist.length > 0 || (indices.length > 0 && prefs.indexCollapsed);

  const idealHeight = useMemo(
    () =>
      computeMiniIdealHeight({
        rowCount: rows.length,
        showIndices,
        hasAlert: Boolean(topAlert && onExplainAlertAI),
        hasExpandedDrawer: Boolean(expandedSymbol),
        showFilterBar,
      }),
    [rows.length, showIndices, topAlert, onExplainAlertAI, expandedSymbol, showFilterBar]
  );

  // Auto-fit window height once upon entering mini board mode (skipped by backend if user resized manually)
  useEffect(() => {
    if (compactStrip || autoFittedRef.current) return;
    autoFittedRef.current = true;
    onFitHeight(idealHeight, false);
  }, [compactStrip, idealHeight, onFitHeight]);

  // Reset auto-fit gate if component unmounts
  useEffect(() => {
    return () => {
      autoFittedRef.current = false;
    };
  }, []);

  // Keyboard shortcuts inside mini window
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === 'escape') {
        e.preventDefault();
        if (opacityOpen) {
          setOpacityOpen(false);
        } else if (expandedSymbol) {
          setExpandedSymbol(null);
        } else {
          onExpand();
        }
      } else if (key === 'r') {
        e.preventDefault();
        onRefresh();
      } else if (key === 'h') {
        e.preventDefault();
        onToggleHide();
      } else if (key === 'p') {
        e.preventDefault();
        onTogglePin();
      } else if (key === 'm') {
        e.preventDefault();
        onToggleCompact(!compactStrip, idealHeight);
      } else if (opacitySupported && key === '[') {
        e.preventDefault();
        onChangeOpacity(clampMiniOpacity(miniOpacity - 0.05));
      } else if (opacitySupported && key === ']') {
        e.preventDefault();
        onChangeOpacity(clampMiniOpacity(miniOpacity + 0.05));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    opacityOpen,
    expandedSymbol,
    compactStrip,
    idealHeight,
    opacitySupported,
    miniOpacity,
    onExpand,
    onRefresh,
    onToggleHide,
    onTogglePin,
    onToggleCompact,
    onChangeOpacity,
  ]);

  // Horizontal mouse-wheel helper for index strip & ticker strip
  const handleWheelHorizontal = (ref: React.RefObject<HTMLDivElement | null>) => (e: React.WheelEvent) => {
    const el = ref.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
    }
  };

  const handleCycleMetric = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    updatePrefs({
      metricMode: getNextMiniMetricMode(effectiveMetric, hasHoldings, hideAmounts),
    });
  };

  const handleCycleSort = () => {
    updatePrefs({
      sort: getNextMiniSortMode(effectiveSort, hasHoldings),
    });
  };

  const handleTogglePnlDisplay = () => {
    updatePrefs({
      pnlDisplay: prefs.pnlDisplay === 'today' ? 'unrealized' : 'today',
    });
  };

  // Portfolio header summary values
  const pnlVal = prefs.pnlDisplay === 'today' ? summary.todayPnlCNY : summary.unrealizedPnlCNY;
  const pnlPct = prefs.pnlDisplay === 'today' ? summary.todayPnlPct : summary.unrealizedPnlPct;
  const pnlTag = prefs.pnlDisplay === 'today' ? '今' : '浮';
  const pnlCls = trendClass(pnlVal);

  // ==================== ULTRA-COMPACT 48px STRIP MODE ====================
  if (compactStrip) {
    const stripStocks = rows.length > 0 ? rows : watchlist;
    return (
      <div className="mg-mini-strip drag-region" role="region" aria-label="极简悬浮行情条">
        <div className="mg-mini-strip-left no-drag">
          <button
            type="button"
            className={`mg-mini-btn ${alwaysOnTop ? 'is-pinned' : ''}`}
            title={alwaysOnTop ? '取消置顶 (P)' : '窗口置顶 (P)'}
            onClick={onTogglePin}
            aria-label={alwaysOnTop ? '取消置顶' : '窗口置顶'}
          >
            <Pin size={12} />
          </button>

          {hasHoldings ? (
            <button
              type="button"
              className="mg-mini-pulse-chip is-compact"
              onClick={handleTogglePnlDisplay}
              title={`点击切换今日盈亏 / 持仓浮盈 · 当前：${prefs.pnlDisplay === 'today' ? '今日' : '累计浮盈'}`}
            >
              <span className="mg-mini-pulse-tag">{pnlTag}</span>
              <span className={`num ${pnlCls}`}>
                {hideAmounts
                  ? formatPercent(pnlPct)
                  : formatMoney(pnlVal, 'CNY', { signed: true, compact: true })}
              </span>
            </button>
          ) : indices[0] ? (
            <div className="mg-mini-pulse-chip is-compact" title={indices[0].name}>
              <span className="mg-mini-pulse-tag">{shortenIndexName(indices[0].name)}</span>
              <span className={`num ${trendClass(indices[0].changePercent)}`}>
                {indices[0].price > 0 ? formatPercent(indices[0].changePercent) : '--'}
              </span>
            </div>
          ) : null}
        </div>

        <div
          ref={stripTrackRef}
          className="mg-mini-strip-track"
          onWheel={handleWheelHorizontal(stripTrackRef)}
        >
          {stripStocks.length > 0 ? (
            stripStocks.map((item) => {
              const key = normalizeSymbolKey(item.symbol);
              const q = quotes[key];
              const cls = trendClass(q?.changePercent);
              return (
                <button
                  key={item.symbol}
                  type="button"
                  className="mg-mini-strip-item no-drag"
                  onClick={() => {
                    setExpandedSymbol(item.symbol);
                    onToggleCompact(false, idealHeight);
                  }}
                  onDoubleClick={() => onExpand(item.symbol, 'detail')}
                  title={`${q?.name || item.name} (${item.code}) · 单击展开快览，双击打开详情`}
                >
                  <span className="mg-mini-strip-name">{q?.name || item.name}</span>
                  <span className={`num mg-mini-strip-price ${cls}`}>
                    {q ? formatPrice(q.price, item.assetType) : '--'}
                  </span>
                  <span className={`num mg-mini-strip-pct ${cls}`}>
                    {q ? formatPercent(q.changePercent) : '--'}
                  </span>
                </button>
              );
            })
          ) : (
            indices.map((idx) => {
              const cls = trendClass(idx.changePercent);
              return (
                <span key={idx.symbol} className="mg-mini-strip-item no-drag" title={idx.name}>
                  <span className="mg-mini-strip-name">{shortenIndexName(idx.name)}</span>
                  <span className={`num mg-mini-strip-price ${cls}`}>
                    {idx.price > 0 ? formatPrice(idx.price) : '--'}
                  </span>
                  <span className={`num mg-mini-strip-pct ${cls}`}>
                    {idx.price > 0 ? formatPercent(idx.changePercent) : '--'}
                  </span>
                </span>
              );
            })
          )}
        </div>

        <div className="mg-mini-strip-right no-drag">
          {opacitySupported && (
            <button
              type="button"
              className={`mg-mini-btn ${opacityPct < 100 ? 'is-active' : ''}`}
              title={`透明度 ${opacityPct}%（点击切换，滚轮微调）`}
              onClick={() => onChangeOpacity(nextCycleOpacity(miniOpacity))}
              onWheel={(e) => {
                e.preventDefault();
                const delta = e.deltaY < 0 ? 0.05 : -0.05;
                onChangeOpacity(clampMiniOpacity(miniOpacity + delta));
              }}
              aria-label="调节窗口透明度"
            >
              <Droplet size={12} />
            </button>
          )}
          <button
            type="button"
            className="mg-mini-btn"
            title={bossHint}
            onClick={onBossHide}
            aria-label="老板键一键隐身"
          >
            <Ghost size={12} />
          </button>
          <button
            type="button"
            className="mg-mini-btn"
            title="刷新行情 (R)"
            onClick={onRefresh}
            aria-label="刷新行情"
          >
            <RefreshCw size={12} className={refreshing ? 'spin' : ''} />
          </button>
          <button
            type="button"
            className="mg-mini-btn"
            title="展开迷你看板 (M)"
            onClick={() => onToggleCompact(false, idealHeight)}
            aria-label="展开迷你看板"
          >
            <PanelTopOpen size={12.5} />
          </button>
          <button
            type="button"
            className="mg-mini-btn"
            title="返回主窗口 (Esc)"
            onClick={() => onExpand()}
            aria-label="返回主窗口"
          >
            <Maximize2 size={12} />
          </button>
        </div>
      </div>
    );
  }

  // ==================== STANDARD MINI BOARD MODE ====================
  const filterTabs: Array<{ id: MiniFilterTab; label: string }> = [
    { id: 'ALL', label: `全部` },
    ...(hasHoldings ? [{ id: 'HOLDING' as MiniFilterTab, label: `持仓` }] : []),
    ...(presentMarkets.length > 1
      ? presentMarkets.map((m) => ({ id: m as MiniFilterTab, label: marketFilterLabel(m) }))
      : []),
  ];

  return (
    <div className="mg-mini-shell" role="region" aria-label="迷你行情浮窗">
      {/* 1. Ultra-Clean Frameless Titlebar (Consistent with MarkGo main titlebar) */}
      <header className="mg-mini-header drag-region">
        <div className="mg-mini-header-left">
          {hasHoldings ? (
            <button
              type="button"
              className="mg-mini-pulse-chip no-drag"
              onClick={handleTogglePnlDisplay}
              title={`点击切换今日盈亏 / 持仓浮盈`}
            >
              <span className="mg-mini-pulse-tag">{pnlTag}</span>
              {hideAmounts ? (
                <span className={`num mg-mini-pulse-val ${pnlCls}`}>{formatPercent(pnlPct)}</span>
              ) : (
                <>
                  <span className={`num mg-mini-pulse-val ${pnlCls}`}>
                    {formatMoney(pnlVal, 'CNY', { signed: true, compact: true })}
                  </span>
                  <span className={`num mg-mini-pulse-sub ${pnlCls}`}>
                    {formatPercent(pnlPct)}
                  </span>
                </>
              )}
            </button>
          ) : (
            <div className="mg-mini-breadth-chip" title="当前列表涨跌统计">
              <span className="is-up num">涨 {breadth.up}</span>
              <span className="mg-mini-sep">/</span>
              <span className="is-down num">跌 {breadth.down}</span>
            </div>
          )}
        </div>

        <div className="mg-mini-header-right no-drag">
          <button
            type="button"
            className={`mg-mini-btn ${alwaysOnTop ? 'is-pinned' : ''}`}
            title={alwaysOnTop ? '取消置顶 (P)' : '窗口置顶 (P)'}
            onClick={onTogglePin}
            aria-label={alwaysOnTop ? '取消置顶' : '窗口置顶'}
          >
            <Pin size={12.5} />
          </button>
          <button
            type="button"
            className={`mg-mini-btn ${hideAmounts ? 'is-active' : ''}`}
            title={hideAmounts ? '显示金额 (H)' : '隐藏金额 (H)'}
            onClick={onToggleHide}
            aria-label={hideAmounts ? '显示金额' : '隐藏金额'}
          >
            {hideAmounts ? <EyeOff size={12.5} /> : <Eye size={12.5} />}
          </button>
          <button
            type="button"
            className="mg-mini-btn"
            title="极简悬浮条模式 (M)"
            onClick={() => onToggleCompact(true, idealHeight)}
            aria-label="极简悬浮条模式"
          >
            <PanelTopClose size={12.5} />
          </button>
          <button
            type="button"
            className="mg-mini-btn"
            title="返回主窗口 (Esc)"
            onClick={() => onExpand()}
            aria-label="返回主窗口"
          >
            <Maximize2 size={12} />
          </button>
          <span className="mg-mini-divider" aria-hidden="true" />
          <TrafficLights
            onClose={onClose}
            onMinimise={onMinimise}
            onMaximise={() => onExpand()}
            maximiseTitle="返回主窗口"
          />
        </div>
      </header>

      {/* 2. Collapsible All-Index Horizontal Strip (Wheel-Scrollable) */}
      {showIndices && (
        <div className="mg-mini-indices-wrap">
          <div
            ref={indexTrackRef}
            className="mg-mini-indices-track"
            onWheel={handleWheelHorizontal(indexTrackRef)}
            aria-label="主要指数行情"
          >
            {indices.map((idx) => {
              const cls = trendClass(idx.changePercent);
              return (
                <div
                  key={idx.symbol}
                  className="mg-mini-idx-tile"
                  title={`${idx.name} (${idx.symbol}) · 现价 ${idx.price > 0 ? formatPrice(idx.price) : '--'} (${idx.price > 0 ? formatPercent(idx.changePercent) : '--'})`}
                >
                  <div className="mg-mini-idx-top">
                    <span className="mg-mini-idx-name">{shortenIndexName(idx.name)}</span>
                    <span className={`num mg-mini-idx-pct ${cls}`}>
                      {idx.price > 0 ? formatPercent(idx.changePercent) : '--'}
                    </span>
                  </div>
                  <div className={`num mg-mini-idx-price ${cls}`}>
                    {idx.price > 0 ? formatPrice(idx.price) : '--'}
                  </div>
                </div>
              );
            })}
          </div>
          <button
            type="button"
            className="mg-mini-idx-toggle"
            title="收起指数条"
            onClick={() => updatePrefs({ indexCollapsed: true })}
            aria-label="收起指数条"
          >
            <ChevronUp size={11.5} />
          </button>
        </div>
      )}

      {/* 3. Live Anomaly / Alert AI Attribution Strip */}
      {topAlert && onExplainAlertAI && (
        <button
          type="button"
          className="mg-mini-alert"
          onClick={() => onExplainAlertAI(topAlert)}
          title="点击展开并用 AI 归因异动原因"
        >
          <span className="mg-mini-alert-msg">
            <Bell size={11} style={{ flexShrink: 0 }} />
            <span className="mg-mini-alert-text">{topAlert.headline}</span>
          </span>
          <span className="mg-mini-alert-cta">
            <Sparkles size={10.5} /> 归因
          </span>
        </button>
      )}

      {/* 4. Micro Filter / Sort / Metric Toolbar */}
      {showFilterBar && (
        <div className="mg-mini-toolbar">
          <div className="mg-mini-tabs" role="tablist" aria-label="自选筛选">
            {filterTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={effectiveFilter === tab.id}
                className={`mg-mini-tab ${effectiveFilter === tab.id ? 'is-active' : ''}`}
                onClick={() => updatePrefs({ filter: tab.id })}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="mg-mini-toolbar-right">
            {prefs.indexCollapsed && indices.length > 0 && (
              <button
                type="button"
                className="mg-mini-chip-btn"
                onClick={() => updatePrefs({ indexCollapsed: false })}
                title="展开指数条"
              >
                指数 <ChevronDown size={10} />
              </button>
            )}
            <button
              type="button"
              className={`mg-mini-chip-btn ${effectiveSort !== 'order' ? 'is-active' : ''}`}
              onClick={handleCycleSort}
              title="切换排序方式"
            >
              <ArrowDownUp size={10} />
              <span>{MINI_SORT_LABELS[effectiveSort]}</span>
            </button>
            <button
              type="button"
              className={`mg-mini-chip-btn ${effectiveMetric !== 'changePct' ? 'is-active' : ''}`}
              onClick={handleCycleMetric}
              title="切换右侧指标（也可直接点击行内涨跌标签）"
            >
              <span>{MINI_METRIC_LABELS[effectiveMetric]}</span>
            </button>
          </div>
        </div>
      )}

      {/* 5. High-Density Watchlist with Inline Quick-Peek Drawer */}
      <div className="mg-mini-list">
        {rows.length === 0 ? (
          <div className="mg-mini-empty">
            <span>{watchlist.length === 0 ? '暂无自选股' : '当前筛选下无标的'}</span>
            {effectiveFilter !== 'ALL' ? (
              <button
                type="button"
                className="mg-mini-empty-btn"
                onClick={() => updatePrefs({ filter: 'ALL' })}
              >
                显示全部自选
              </button>
            ) : (
              <button
                type="button"
                className="mg-mini-empty-btn"
                onClick={() => onExpand()}
              >
                返回主窗添加
              </button>
            )}
          </div>
        ) : (
          rows.map((item) => {
            const key = normalizeSymbolKey(item.symbol);
            const q = quotes[key];
            const pos = summary.positions[key];
            const cls = trendClass(q?.changePercent);
            const metric = formatMiniRowMetric(effectiveMetric, q, pos, item, hideAmounts);
            const intradayPct = computeIntradayPositionPct(q);
            const isOpen = expandedSymbol === item.symbol;
            const mTag = marketTagText(item.market);

            return (
              <div key={item.symbol} className={`mg-mini-item ${isOpen ? 'is-open' : ''}`}>
                <div
                  className="mg-mini-row"
                  onClick={(e) => {
                    const opening = expandedSymbol !== item.symbol;
                    setExpandedSymbol(opening ? item.symbol : null);
                    if (opening) {
                      const container = e.currentTarget.parentElement;
                      requestAnimationFrame(() => {
                        container?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
                      });
                    }
                  }}
                  onDoubleClick={() => onExpand(item.symbol, 'detail')}
                  title="单击展开快览 · 双击直达详情与K线"
                >
                  <div className="mg-mini-row-left">
                    <div className="mg-mini-name-line">
                      <span className="mg-mini-name">{q?.name || item.name}</span>
                      {mTag && <span className={`mg-mini-mtag m-${item.market}`}>{mTag}</span>}
                      {pos?.hasPosition && <span className="mg-mini-hold-tag">持</span>}
                    </div>
                    <div className="mg-mini-sub-line num">
                      <span>{item.code}</span>
                      {pos?.hasPosition && (
                        <span className={trendClass(hideAmounts ? pos.unrealizedPnlPct : pos.todayPnl)}>
                          {hideAmounts
                            ? ` · 浮 ${formatPercent(pos.unrealizedPnlPct)}`
                            : ` · 今 ${formatMoney(pos.todayPnl, pos.currency, { signed: true, compact: true })}`}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mg-mini-row-right">
                    <span className={`num mg-mini-price ${cls}`}>
                      {q ? formatPrice(q.price, item.assetType) : '--'}
                    </span>
                    <button
                      type="button"
                      className={`mg-mini-pill num ${metric.trend} ${metric.isFallback ? 'is-fallback' : ''}`}
                      onClick={handleCycleMetric}
                      title={`当前：${MINI_METRIC_LABELS[effectiveMetric]}（点击切换）`}
                    >
                      {metric.text}
                    </button>
                  </div>

                  {intradayPct !== null && (
                    <div className="mg-mini-range-track" aria-hidden="true">
                      <div
                        className={`mg-mini-range-fill ${cls}`}
                        style={{ width: `${Math.max(4, intradayPct)}%` }}
                      />
                    </div>
                  )}
                </div>

                {/* Inline Quick-Peek Drawer */}
                {isOpen && (
                  <div className="mg-mini-drawer">
                    <div className="mg-mini-drawer-grid">
                      <div className="mg-mini-kv">
                        <span className="mg-mini-k">今开</span>
                        <span className="mg-mini-v num">
                          {q && q.open > 0 ? formatPrice(q.open, item.assetType) : '--'}
                        </span>
                      </div>
                      <div className="mg-mini-kv">
                        <span className="mg-mini-k">最高</span>
                        <span className="mg-mini-v num is-up">
                          {q && q.high > 0 ? formatPrice(q.high, item.assetType) : '--'}
                        </span>
                      </div>
                      <div className="mg-mini-kv">
                        <span className="mg-mini-k">最低</span>
                        <span className="mg-mini-v num is-down">
                          {q && q.low > 0 ? formatPrice(q.low, item.assetType) : '--'}
                        </span>
                      </div>
                      <div className="mg-mini-kv">
                        <span className="mg-mini-k">
                          {q?.turnoverRate !== null && q?.turnoverRate !== undefined ? '换手' : '成交'}
                        </span>
                        <span className="mg-mini-v num">
                          {q?.turnoverRate !== null && q?.turnoverRate !== undefined
                            ? `${q.turnoverRate.toFixed(2)}%`
                            : q && q.amount > 0
                              ? formatCompactNumber(q.amount)
                              : '--'}
                        </span>
                      </div>
                    </div>

                    {pos?.hasPosition && (
                      <div className="mg-mini-drawer-pos num">
                        <span>
                          持仓 {formatShares(pos.shares, hideAmounts)} · 均价{' '}
                          {formatPrice(pos.avgCost, item.assetType)}
                        </span>
                        <span className={trendClass(pos.unrealizedPnl)}>
                          {hideAmounts
                            ? `浮 ${formatPercent(pos.unrealizedPnlPct)}`
                            : `${formatMoney(pos.unrealizedPnl, pos.currency, { signed: true, compact: true })} (${formatPercent(pos.unrealizedPnlPct)})`}
                        </span>
                      </div>
                    )}

                    <div className="mg-mini-drawer-actions">
                      <button
                        type="button"
                        className="mg-mini-act-btn is-primary"
                        onClick={() => onExpand(item.symbol, 'detail')}
                      >
                        <LineChart size={11.5} />
                        <span>详情 / K线</span>
                      </button>
                      <button
                        type="button"
                        className="mg-mini-act-btn"
                        onClick={() => onExpand(item.symbol, 'ai')}
                      >
                        <Sparkles size={11.5} />
                        <span>AI 诊断</span>
                      </button>
                      {onAddTransactionFor && (
                        <button
                          type="button"
                          className="mg-mini-act-btn"
                          onClick={() => onAddTransactionFor(item)}
                        >
                          <PlusCircle size={11.5} />
                          <span>记一笔</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* 5.5 Inline Opacity Slider Bar */}
      {opacitySupported && opacityOpen && (
        <div className="mg-mini-opacity-bar">
          <span className="mg-mini-opacity-label num">{opacityPct}%</span>
          <input
            type="range"
            className="mg-mini-opacity-slider"
            min={35}
            max={100}
            step={5}
            value={opacityPct}
            onChange={(e) => onChangeOpacity(Number(e.target.value) / 100)}
            aria-label="窗口不透明度"
          />
          <div className="mg-mini-opacity-presets">
            {OPACITY_PRESETS.map((preset) => {
              const pct = Math.round(preset * 100);
              return (
                <button
                  key={pct}
                  type="button"
                  className={`mg-mini-opacity-preset num ${Math.abs(opacityPct - pct) <= 2 ? 'is-active' : ''}`}
                  onClick={() => onChangeOpacity(preset)}
                >
                  {pct}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 6. Micro Status Footer */}
      <footer className="mg-mini-footer">
        <div className="mg-mini-footer-left">
          <span className={`mg-mini-live-dot ${refreshing ? 'is-busy' : ''}`} aria-hidden="true" />
          <span className="num">{lastQuoteAt || '--:--:--'}</span>
          {rows.length > 0 && (
            <span className="mg-mini-footer-breadth num">
              <span className="is-up">{breadth.up}涨</span>
              <span>·</span>
              <span className="is-down">{breadth.down}跌</span>
            </span>
          )}
        </div>

        <div className="mg-mini-footer-right">
          {opacitySupported && (
            <button
              type="button"
              className={`mg-mini-foot-pill num ${opacityOpen || opacityPct < 100 ? 'is-active' : ''}`}
              title={`透明度 ${opacityPct}%（点击展开调节，滚轮或 [ ] 微调）`}
              onClick={() => setOpacityOpen((v) => !v)}
              onWheel={(e) => {
                e.preventDefault();
                const delta = e.deltaY < 0 ? 0.05 : -0.05;
                onChangeOpacity(clampMiniOpacity(miniOpacity + delta));
              }}
              aria-label="窗口透明度"
            >
              <Droplet size={10.5} />
              {opacityPct < 100 && <span>{opacityPct}%</span>}
            </button>
          )}
          <button
            type="button"
            className="mg-mini-foot-btn"
            title={bossHint}
            onClick={onBossHide}
            aria-label="老板键一键隐身"
          >
            <Ghost size={11.5} />
          </button>
          <button
            type="button"
            className="mg-mini-foot-btn"
            title="窗口高度贴合当前列表"
            onClick={() => onFitHeight(idealHeight, true)}
            aria-label="贴合高度"
          >
            <ChevronsDownUp size={11.5} />
          </button>
          <button
            type="button"
            className="mg-mini-foot-btn"
            title="刷新行情 (R)"
            onClick={onRefresh}
            aria-label="刷新行情"
          >
            <RefreshCw size={11.5} className={refreshing ? 'spin' : ''} />
          </button>
        </div>
      </footer>
    </div>
  );
};
