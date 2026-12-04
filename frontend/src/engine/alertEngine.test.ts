import { describe, expect, it } from 'vitest';
import type { AlertRule, LiveQuote, PortfolioSummary, WatchlistItem } from '../types/domain';
import { detectIntradayAnomalies, evaluateAlertRules } from './alertEngine';

const QUOTE_MT: LiveQuote = {
  symbol: 'sh600519',
  code: '600519',
  name: '贵州茅台',
  market: 'CN',
  assetType: 'stock',
  currency: 'CNY',
  price: 1420,
  prevClose: 1500,
  open: 1495,
  high: 1500,
  low: 1415,
  change: -80,
  changePercent: -5.33,
  volume: 10000,
  amount: 142000000,
  turnoverRate: 0.8,
  pe: 20,
  pb: 7,
  marketCap: 18000,
  high52w: 1700,
  low52w: 1350,
  time: '2026-12-04 14:00:00',
};

const SUMMARY: PortfolioSummary = {
  totalMarketValueCNY: 142000,
  totalCostBasisCNY: 150000,
  todayPnlCNY: -6000,
  todayPnlPct: -4.05,
  unrealizedPnlCNY: -8000,
  unrealizedPnlPct: -5.33,
  realizedPnlCNY: 0,
  totalPnlCNY: -8000,
  totalDividendCNY: 0,
  totalFeeCNY: 0,
  holdingCount: 1,
  clearedCount: 0,
  byCurrency: {
    CNY: { currency: 'CNY', fxRateToCNY: 1, marketValue: 142000, costBasis: 150000, todayPnl: -6000, unrealizedPnl: -8000, realizedPnl: 0, totalPnl: -8000, holdingCount: 1 },
    HKD: { currency: 'HKD', fxRateToCNY: 0.92, marketValue: 0, costBasis: 0, todayPnl: 0, unrealizedPnl: 0, realizedPnl: 0, totalPnl: 0, holdingCount: 0 },
    USD: { currency: 'USD', fxRateToCNY: 7.2, marketValue: 0, costBasis: 0, todayPnl: 0, unrealizedPnl: 0, realizedPnl: 0, totalPnl: 0, holdingCount: 0 },
  },
  positions: {
    sh600519: {
      symbol: 'sh600519',
      currency: 'CNY',
      shares: 100,
      avgCost: 1500,
      dilutedCost: 1500,
      costBasis: 150000,
      marketValue: 142000,
      marketValueCNY: 142000,
      todayPnl: -6000,
      todayPnlCNY: -6000,
      todayPnlPct: -4.05,
      unrealizedPnl: -8000,
      unrealizedPnlCNY: -8000,
      unrealizedPnlPct: -5.33,
      realizedPnl: 0,
      realizedPnlCNY: 0,
      totalPnl: -8000,
      totalPnlCNY: -8000,
      totalDividend: 0,
      totalFee: 0,
      txCount: 1,
      hasPosition: true,
      isCleared: false,
      weightPct: 100,
    },
  },
};

describe('alertEngine', () => {
  it('evaluates price_below, below_cost, and portfolio_drawdown_pct with cooldown', () => {
    const now = Date.parse('2026-12-04T14:00:00Z');
    const rules: AlertRule[] = [
      { id: 'r1', symbol: 'sh600519', name: '贵州茅台', kind: 'price_below', threshold: 1450, enabled: true },
      { id: 'r2', symbol: 'sh600519', name: '贵州茅台', kind: 'below_cost', threshold: 0, enabled: true },
      { id: 'r3', symbol: '', name: '组合', kind: 'portfolio_drawdown_pct', threshold: 3, enabled: true },
      {
        id: 'r4',
        symbol: 'sh600519',
        name: '贵州茅台',
        kind: 'change_down_pct',
        threshold: 3,
        enabled: true,
        lastTriggeredAt: '2026-12-04T13:55:00Z', // within 30m cooldown
      },
    ];

    const hits = evaluateAlertRules({
      rules,
      quotes: { sh600519: QUOTE_MT },
      summary: SUMMARY,
      nowMs: now,
    });

    expect(hits.map((h) => h.ruleId)).toEqual(['r1', 'r2', 'r3']);
  });

  it('detects intraday swing and rapid pulse anomalies', () => {
    const watchlist: WatchlistItem[] = [
      {
        symbol: 'sh600519',
        code: '600519',
        name: '贵州茅台',
        market: 'CN',
        assetType: 'stock',
        currency: 'CNY',
        group: '',
        note: '',
        order: 0,
        addedAt: '2026-01-01',
      },
    ];

    const anoms = detectIntradayAnomalies({
      watchlist,
      quotes: { sh600519: QUOTE_MT },
      swingThresholdPct: 4.5,
    });
    expect(anoms).toHaveLength(1);
    expect(anoms[0].symbol).toBe('sh600519');
    expect(anoms[0].headline).toContain('大幅回调');
  });
});
