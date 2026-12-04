import { describe, expect, it } from 'vitest';
import type { LiveQuote, PortfolioSummary, WatchlistItem } from '../types/domain';
import {
  computeIntradayPositionPct,
  computeMiniBreadth,
  computeMiniIdealHeight,
  filterAndSortMiniWatchlist,
  formatMiniRowMetric,
  getNextMiniMetricMode,
  getNextMiniSortMode,
} from './miniWidget';

const baseItem = (overrides: Partial<WatchlistItem>): WatchlistItem => ({
  symbol: 'sz002130',
  code: '002130',
  name: '沃尔核材',
  market: 'CN',
  assetType: 'stock',
  currency: 'CNY',
  group: '',
  note: '',
  order: 0,
  addedAt: '2026-01-01',
  ...overrides,
});

const baseQuote = (overrides: Partial<LiveQuote>): LiveQuote => ({
  symbol: 'sz002130',
  code: '002130',
  name: '沃尔核材',
  market: 'CN',
  assetType: 'stock',
  currency: 'CNY',
  price: 13.85,
  prevClose: 14.3,
  open: 14.1,
  high: 14.35,
  low: 13.7,
  change: -0.45,
  changePercent: -3.15,
  volume: 100000,
  amount: 1400000,
  turnoverRate: 3.2,
  pe: 25,
  pb: 3,
  marketCap: 180,
  high52w: 18,
  low52w: 9,
  time: '14:30:00',
  ...overrides,
});

const emptySummary: PortfolioSummary = {
  totalMarketValueCNY: 20000,
  totalCostBasisCNY: 19000,
  todayPnlCNY: -500,
  todayPnlPct: -2.44,
  unrealizedPnlCNY: 1000,
  unrealizedPnlPct: 5.26,
  realizedPnlCNY: 0,
  totalPnlCNY: 1000,
  totalDividendCNY: 0,
  totalFeeCNY: 0,
  holdingCount: 1,
  clearedCount: 0,
  byCurrency: {
    CNY: { currency: 'CNY', fxRateToCNY: 1, marketValue: 20000, costBasis: 19000, todayPnl: -500, unrealizedPnl: 1000, realizedPnl: 0, totalPnl: 1000, holdingCount: 1 },
    HKD: { currency: 'HKD', fxRateToCNY: 0.92, marketValue: 0, costBasis: 0, todayPnl: 0, unrealizedPnl: 0, realizedPnl: 0, totalPnl: 0, holdingCount: 0 },
    USD: { currency: 'USD', fxRateToCNY: 7.2, marketValue: 0, costBasis: 0, todayPnl: 0, unrealizedPnl: 0, realizedPnl: 0, totalPnl: 0, holdingCount: 0 },
  },
  positions: {
    sz002130: {
      symbol: 'sz002130',
      currency: 'CNY',
      shares: 1000,
      avgCost: 12.85,
      dilutedCost: 12.85,
      costBasis: 12850,
      marketValue: 13850,
      marketValueCNY: 13850,
      todayPnl: -450,
      todayPnlCNY: -450,
      todayPnlPct: -3.15,
      unrealizedPnl: 1000,
      unrealizedPnlCNY: 1000,
      unrealizedPnlPct: 7.78,
      realizedPnl: 0,
      realizedPnlCNY: 0,
      totalPnl: 1000,
      totalPnlCNY: 1000,
      totalDividend: 0,
      totalFee: 0,
      txCount: 1,
      hasPosition: true,
      isCleared: false,
      weightPct: 100,
    },
  },
};

describe('miniWidget helpers', () => {
  const items = [
    baseItem({ symbol: 'sz002130', code: '002130', name: '沃尔核材', market: 'CN', order: 0 }),
    baseItem({ symbol: 'sh601058', code: '601058', name: '赛轮轮胎', market: 'CN', order: 1 }),
    baseItem({ symbol: 'usNVDA', code: 'NVDA', name: '英伟达', market: 'US', currency: 'USD', order: 2 }),
  ];

  const quotes: Record<string, LiveQuote> = {
    sz002130: baseQuote({ symbol: 'sz002130', changePercent: -3.15, change: -0.45 }),
    sh601058: baseQuote({ symbol: 'sh601058', code: '601058', name: '赛轮轮胎', changePercent: 2.4, change: 0.28 }),
    usnvda: baseQuote({ symbol: 'usNVDA', code: 'NVDA', name: '英伟达', market: 'US', currency: 'USD', changePercent: 0, change: 0 }),
  };

  it('filters by HOLDING and market, and sorts by changePercent', () => {
    expect(filterAndSortMiniWatchlist(items, quotes, emptySummary, 'HOLDING', 'order').map((i) => i.code)).toEqual([
      '002130',
    ]);
    expect(filterAndSortMiniWatchlist(items, quotes, emptySummary, 'US', 'order').map((i) => i.code)).toEqual([
      'NVDA',
    ]);
    expect(filterAndSortMiniWatchlist(items, quotes, emptySummary, 'ALL', 'change_desc').map((i) => i.code)).toEqual([
      '601058',
      'NVDA',
      '002130',
    ]);
    expect(filterAndSortMiniWatchlist(items, quotes, emptySummary, 'ALL', 'change_asc').map((i) => i.code)).toEqual([
      '002130',
      'NVDA',
      '601058',
    ]);
  });

  it('cycles metric modes cleanly and skips todayPnl when hideAmounts is true', () => {
    expect(getNextMiniMetricMode('change', true, false)).toBe('todayPnl');
    expect(getNextMiniMetricMode('change', true, true)).toBe('unrealizedPct');
    expect(getNextMiniMetricMode('change', false, false)).toBe('changePct');
    expect(getNextMiniSortMode('change_asc', true)).toBe('pnl_desc');
    expect(getNextMiniSortMode('change_asc', false)).toBe('order');
  });

  it('formats row metrics and intraday position safely', () => {
    const pos = emptySummary.positions.sz002130;
    expect(formatMiniRowMetric('changePct', quotes.sz002130, pos, items[0], false)).toEqual({
      text: '-3.15%',
      trend: 'is-down',
    });
    expect(formatMiniRowMetric('change', quotes.sh601058, undefined, items[1], false)).toEqual({
      text: '+0.28',
      trend: 'is-up',
    });
    expect(formatMiniRowMetric('unrealizedPct', quotes.sz002130, pos, items[0], true)).toEqual({
      text: '+7.78%',
      trend: 'is-up',
    });
    expect(formatMiniRowMetric('unrealizedPct', quotes.sh601058, undefined, items[1], true)).toEqual({
      text: '未持',
      trend: 'is-flat',
      isFallback: true,
    });

    const pct = computeIntradayPositionPct(quotes.sz002130);
    expect(pct).not.toBeNull();
    expect(pct!).toBeGreaterThan(20);
    expect(pct!).toBeLessThan(30);
    expect(computeIntradayPositionPct(baseQuote({ high: 10, low: 10, price: 10 }))).toBeNull();
  });

  it('computes breadth and compact ideal height without dead void', () => {
    expect(computeMiniBreadth(items, quotes)).toEqual({ up: 1, down: 1, flat: 1 });
    const h2 = computeMiniIdealHeight({
      rowCount: 2,
      showIndices: true,
      hasAlert: false,
      hasExpandedDrawer: false,
      showFilterBar: true,
    });
    expect(h2).toBeLessThan(260);
    expect(h2).toBeGreaterThan(210);

    const hMax = computeMiniIdealHeight({
      rowCount: 30,
      showIndices: true,
      hasAlert: true,
      hasExpandedDrawer: true,
      showFilterBar: true,
    });
    expect(hMax).toBe(560);
  });
});
