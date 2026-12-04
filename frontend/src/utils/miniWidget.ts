import type { LiveQuote, Market, PortfolioSummary, PositionMetrics, WatchlistItem } from '../types/domain';
import { formatMoney, formatPercent, normalizeSymbolKey, trendClass } from './format';

export type MiniFilterTab = 'ALL' | 'HOLDING' | Market;
export type MiniSortMode = 'order' | 'change_desc' | 'change_asc' | 'pnl_desc';
export type MiniMetricMode = 'changePct' | 'change' | 'todayPnl' | 'unrealizedPct';
export type MiniPnlDisplay = 'today' | 'unrealized';

export interface MiniMetricDisplay {
  text: string;
  trend: 'is-up' | 'is-down' | 'is-flat';
  isFallback?: boolean;
}

export const MINI_METRIC_LABELS: Record<MiniMetricMode, string> = {
  changePct: '涨跌幅',
  change: '涨跌额',
  todayPnl: '今盈亏',
  unrealizedPct: '持仓%',
};

export const MINI_SORT_LABELS: Record<MiniSortMode, string> = {
  order: '默认',
  change_desc: '涨幅↓',
  change_asc: '跌幅↑',
  pnl_desc: '盈亏↓',
};

export function filterAndSortMiniWatchlist(
  watchlist: WatchlistItem[],
  quotes: Record<string, LiveQuote>,
  summary: PortfolioSummary,
  filter: MiniFilterTab,
  sort: MiniSortMode
): WatchlistItem[] {
  const filtered = watchlist.filter((item) => {
    if (filter === 'ALL') return true;
    if (filter === 'HOLDING') {
      return Boolean(summary.positions[normalizeSymbolKey(item.symbol)]?.hasPosition);
    }
    return item.market === filter;
  });

  if (sort === 'order') {
    return [...filtered].sort((a, b) => a.order - b.order);
  }

  return [...filtered].sort((a, b) => {
    const ka = normalizeSymbolKey(a.symbol);
    const kb = normalizeSymbolKey(b.symbol);
    const qa = quotes[ka];
    const qb = quotes[kb];

    if (sort === 'change_desc' || sort === 'change_asc') {
      const hasA = qa !== undefined && Number.isFinite(qa.changePercent);
      const hasB = qb !== undefined && Number.isFinite(qb.changePercent);
      if (hasA !== hasB) return hasA ? -1 : 1;
      if (!hasA && !hasB) return a.order - b.order;
      const diff = (qa?.changePercent ?? 0) - (qb?.changePercent ?? 0);
      return sort === 'change_desc' ? -diff : diff;
    }

    // pnl_desc: holdings by today's PnL (CNY) desc, then non-holdings by changePercent desc
    const pa = summary.positions[ka];
    const pb = summary.positions[kb];
    const holdA = Boolean(pa?.hasPosition);
    const holdB = Boolean(pb?.hasPosition);
    if (holdA !== holdB) return holdA ? -1 : 1;
    if (holdA && holdB) {
      return (pb?.todayPnlCNY ?? 0) - (pa?.todayPnlCNY ?? 0);
    }
    return (qb?.changePercent ?? -9999) - (qa?.changePercent ?? -9999);
  });
}

export function getNextMiniSortMode(current: MiniSortMode, hasHoldings: boolean): MiniSortMode {
  const order: MiniSortMode[] = hasHoldings
    ? ['order', 'change_desc', 'change_asc', 'pnl_desc']
    : ['order', 'change_desc', 'change_asc'];
  const idx = order.indexOf(current);
  return order[(idx + 1) % order.length];
}

export function getNextMiniMetricMode(
  current: MiniMetricMode,
  hasHoldings: boolean,
  hideAmounts: boolean
): MiniMetricMode {
  const order: MiniMetricMode[] = hasHoldings
    ? hideAmounts
      ? ['changePct', 'change', 'unrealizedPct']
      : ['changePct', 'change', 'todayPnl', 'unrealizedPct']
    : ['changePct', 'change'];
  const idx = order.indexOf(current);
  return order[(idx + 1) % order.length];
}

export function formatMiniRowMetric(
  mode: MiniMetricMode,
  quote: LiveQuote | undefined,
  pos: PositionMetrics | undefined,
  item: WatchlistItem,
  hideAmounts: boolean
): MiniMetricDisplay {
  if (mode === 'change') {
    if (!quote || !Number.isFinite(quote.change)) {
      return { text: '--', trend: 'is-flat' };
    }
    const sign = quote.change > 0 ? '+' : quote.change < 0 ? '-' : '';
    const refPrice = quote.price > 0 ? quote.price : quote.prevClose;
    const digits =
      item.assetType === 'fund' || item.assetType === 'etf'
        ? refPrice < 10
          ? 4
          : 3
        : refPrice >= 1000
          ? 2
          : refPrice > 0 && refPrice < 10
            ? 3
            : 2;
    return {
      text: `${sign}${Math.abs(quote.change).toFixed(digits)}`,
      trend: trendClass(quote.change),
    };
  }

  if (mode === 'todayPnl') {
    if (pos?.hasPosition) {
      return {
        text: formatMoney(pos.todayPnl, pos.currency, {
          signed: true,
          hide: hideAmounts,
          compact: true,
        }),
        trend: trendClass(pos.todayPnl),
      };
    }
    return {
      text: quote ? formatPercent(quote.changePercent) : '--',
      trend: trendClass(quote?.changePercent),
      isFallback: true,
    };
  }

  if (mode === 'unrealizedPct') {
    if (pos?.hasPosition) {
      return {
        text: formatPercent(pos.unrealizedPnlPct),
        trend: trendClass(pos.unrealizedPnlPct),
      };
    }
    return { text: '未持', trend: 'is-flat', isFallback: true };
  }

  return {
    text: quote ? formatPercent(quote.changePercent) : '--',
    trend: trendClass(quote?.changePercent),
  };
}

export function computeIntradayPositionPct(quote?: LiveQuote): number | null {
  if (!quote) return null;
  if (!Number.isFinite(quote.high) || !Number.isFinite(quote.low) || !Number.isFinite(quote.price)) {
    return null;
  }
  const span = quote.high - quote.low;
  if (span <= 1e-6 || quote.price <= 0) return null;
  const pct = ((quote.price - quote.low) / span) * 100;
  return Math.max(0, Math.min(100, pct));
}

export function computeMiniBreadth(
  items: WatchlistItem[],
  quotes: Record<string, LiveQuote>
): { up: number; down: number; flat: number } {
  let up = 0;
  let down = 0;
  let flat = 0;
  for (const item of items) {
    const q = quotes[normalizeSymbolKey(item.symbol)];
    if (!q || !Number.isFinite(q.changePercent)) continue;
    if (q.changePercent > 1e-6) up += 1;
    else if (q.changePercent < -1e-6) down += 1;
    else flat += 1;
  }
  return { up, down, flat };
}

export function computeMiniIdealHeight(opts: {
  rowCount: number;
  showIndices: boolean;
  hasAlert: boolean;
  hasExpandedDrawer: boolean;
  showFilterBar: boolean;
}): number {
  const headerH = 36;
  const indexH = opts.showIndices ? 48 : 0;
  const alertH = opts.hasAlert ? 32 : 0;
  const filterH = opts.showFilterBar ? 30 : 0;
  const visibleRows = Math.max(1, Math.min(opts.rowCount, 8));
  const listH = visibleRows * 46 + 10 + (opts.hasExpandedDrawer ? 106 : 0);
  const footerH = 26;
  const raw = headerH + indexH + alertH + filterH + listH + footerH;
  return Math.max(188, Math.min(560, raw));
}
