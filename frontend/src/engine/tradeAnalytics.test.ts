import { describe, expect, it } from 'vitest';
import type { FxRates, LiveQuote, Transaction, WatchlistItem } from '../types/domain';
import { computePortfolioSummary } from './ledger';
import {
  computeTradeBehaviorReport,
  simulateTargetCostPlan,
  simulateTradeImpact,
} from './tradeAnalytics';

const FX: FxRates = { HKD: 0.92, USD: 7.2, updatedAt: '2026-12-04', source: 'test' };

const WATCHLIST: WatchlistItem[] = [
  {
    symbol: 'sh600519',
    code: '600519',
    name: '贵州茅台',
    market: 'CN',
    assetType: 'stock',
    currency: 'CNY',
    group: '核心',
    note: '',
    order: 0,
    addedAt: '2026-01-01',
  },
  {
    symbol: 'usNVDA',
    code: 'NVDA',
    name: '英伟达',
    market: 'US',
    assetType: 'stock',
    currency: 'USD',
    group: '科技',
    note: '',
    order: 1,
    addedAt: '2026-01-01',
  },
];

const QUOTES: Record<string, LiveQuote> = {
  sh600519: {
    symbol: 'sh600519',
    code: '600519',
    name: '贵州茅台',
    market: 'CN',
    assetType: 'stock',
    currency: 'CNY',
    price: 1500,
    prevClose: 1480,
    open: 1490,
    high: 1510,
    low: 1480,
    change: 20,
    changePercent: 1.35,
    volume: 1000,
    amount: 1500000,
    turnoverRate: 0.4,
    pe: 22,
    pb: 8,
    marketCap: 19000,
    high52w: 1750,
    low52w: 1300,
    time: '2026-12-04 11:00:00',
  },
  usnvda: {
    symbol: 'usNVDA',
    code: 'NVDA',
    name: '英伟达',
    market: 'US',
    assetType: 'stock',
    currency: 'USD',
    price: 120,
    prevClose: 118,
    open: 119,
    high: 121,
    low: 118,
    change: 2,
    changePercent: 1.69,
    volume: 5000,
    amount: 600000,
    turnoverRate: 1.2,
    pe: 45,
    pb: 30,
    marketCap: 29000,
    high52w: 150,
    low52w: 80,
    time: '2026-12-04 11:00:00',
  },
};

describe('tradeAnalytics', () => {
  it('computes win rate, profit/loss ratio, holding days, and flags', () => {
    const txs: Transaction[] = [
      {
        id: '1',
        symbol: 'sh600519',
        name: '贵州茅台',
        market: 'CN',
        type: 'buy',
        shares: 100,
        price: 1400,
        amount: 0,
        fee: 50,
        currency: 'CNY',
        executedAt: '2026-01-10T10:00',
        note: '',
      },
      {
        id: '2',
        symbol: 'sh600519',
        name: '贵州茅台',
        market: 'CN',
        type: 'sell',
        shares: 50,
        price: 1600,
        amount: 0,
        fee: 40,
        currency: 'CNY',
        executedAt: '2026-01-25T10:00',
        note: '',
      },
      {
        id: '3',
        symbol: 'usNVDA',
        name: '英伟达',
        market: 'US',
        type: 'buy',
        shares: 20,
        price: 150,
        amount: 0,
        fee: 5,
        currency: 'USD',
        executedAt: '2026-02-01T10:00',
        note: '',
      },
      {
        id: '4',
        symbol: 'usNVDA',
        name: '英伟达',
        market: 'US',
        type: 'sell',
        shares: 10,
        price: 130,
        amount: 0,
        fee: 5,
        currency: 'USD',
        executedAt: '2026-02-11T10:00',
        note: '',
      },
    ];

    const report = computeTradeBehaviorReport(WATCHLIST, txs, QUOTES, FX, 50);
    expect(report.buyCount).toBe(2);
    expect(report.sellCount).toBe(2);
    expect(report.closedTradeCount).toBe(2);
    expect(report.winCount).toBe(1);
    expect(report.lossCount).toBe(1);
    expect(report.winRatePct).toBeCloseTo(50, 1);
    expect(report.profitLossRatio).toBeGreaterThan(5);
    expect(report.avgHoldingDays).toBeCloseTo(12.5, 1);
    expect(report.maxPositionSymbol).toBe('sh600519');
    expect(report.behaviorFlags.some((f) => f.includes('单票集中度偏高'))).toBe(true);
  });

  it('simulates pre-trade cost and portfolio weight impact accurately', () => {
    const txs: Transaction[] = [
      {
        id: '1',
        symbol: 'sh600519',
        name: '贵州茅台',
        market: 'CN',
        type: 'buy',
        shares: 100,
        price: 1600,
        amount: 0,
        fee: 0,
        currency: 'CNY',
        executedAt: '2026-01-10T10:00',
        note: '',
      },
      {
        id: '2',
        symbol: 'usNVDA',
        name: '英伟达',
        market: 'US',
        type: 'buy',
        shares: 100,
        price: 120,
        amount: 0,
        fee: 0,
        currency: 'USD',
        executedAt: '2026-01-10T10:00',
        note: '',
      },
    ];
    const summary = computePortfolioSummary(WATCHLIST, txs, QUOTES, FX);

    const sim = simulateTradeImpact({
      watchlist: WATCHLIST,
      transactions: txs,
      quotes: QUOTES,
      fxRates: FX,
      summary,
      maxSingleWeightPct: 70,
      proposedTx: {
        id: '',
        symbol: 'sh600519',
        name: '贵州茅台',
        market: 'CN',
        type: 'buy',
        shares: 100,
        price: 1400,
        amount: 0,
        fee: 0,
        currency: 'CNY',
        executedAt: '2026-12-04T10:00',
        note: '',
      },
    });

    expect(sim.valid).toBe(true);
    expect(sim.beforeAvgCost).toBeCloseTo(1600, 2);
    expect(sim.afterAvgCost).toBeCloseTo(1500, 2);
    expect(sim.afterShares).toBe(200);
    expect(sim.afterWeightPct).toBeGreaterThan(70);
    expect(sim.exceedsMaxWeight).toBe(true);
  });

  it('calculates exact shares needed to average down to a target cost', () => {
    const plan = simulateTargetCostPlan({
      currentShares: 100,
      currentAvgCost: 180,
      buyPrice: 120,
      targetAvgCost: 150,
    });
    expect(plan.feasible).toBe(true);
    expect(plan.additionalShares).toBeCloseTo(100, 4);
    expect(plan.additionalCapital).toBeCloseTo(12000, 2);
    expect(plan.afterShares).toBeCloseTo(200, 4);
  });
});
