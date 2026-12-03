import { describe, expect, it } from 'vitest';
import { computePortfolioSummary } from './ledger';
import type { FxRates, LiveQuote, Transaction, WatchlistItem } from '../types/domain';

const fx: FxRates = {
  HKD: 0.92,
  USD: 7.2,
  updatedAt: '2026-12-02T00:00:00Z',
  source: 'test',
};

const watchlist: WatchlistItem[] = [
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

const quotes: Record<string, LiveQuote> = {
  sh600519: {
    symbol: 'sh600519',
    code: '600519',
    name: '贵州茅台',
    market: 'CN',
    assetType: 'stock',
    currency: 'CNY',
    price: 1600,
    prevClose: 1580,
    open: 1585,
    high: 1610,
    low: 1575,
    change: 20,
    changePercent: 1.27,
    volume: 10000,
    amount: 160000000,
    turnoverRate: 0.5,
    pe: 22,
    pb: 8,
    marketCap: 20000,
    high52w: 1750,
    low52w: 1300,
    time: '2026-12-02 11:00:00',
  },
  usnvda: {
    symbol: 'usNVDA',
    code: 'NVDA',
    name: '英伟达',
    market: 'US',
    assetType: 'stock',
    currency: 'USD',
    price: 140,
    prevClose: 135,
    open: 136,
    high: 142,
    low: 134,
    change: 5,
    changePercent: 3.7,
    volume: 500000,
    amount: 70000000,
    turnoverRate: 1.1,
    pe: 45,
    pb: 30,
    marketCap: 34000,
    high52w: 150,
    low52w: 85,
    time: '2026-12-02 10:00:00',
  },
};

describe('computePortfolioSummary (Transaction Ledger Engine)', () => {
  it('computes moving weighted average cost, partial sell realized P&L, cash dividend, and FX consolidation', () => {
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
        fee: 20,
        currency: 'CNY',
        executedAt: '2026-06-01T10:00',
        note: '',
      },
      {
        id: '2',
        symbol: 'sh600519',
        name: '贵州茅台',
        market: 'CN',
        type: 'buy',
        shares: 100,
        price: 1500,
        amount: 0,
        fee: 20,
        currency: 'CNY',
        executedAt: '2026-07-01T10:00',
        note: '',
      },
      {
        id: '3',
        symbol: 'sh600519',
        name: '贵州茅台',
        market: 'CN',
        type: 'sell',
        shares: 50,
        price: 1550,
        amount: 0,
        fee: 30,
        currency: 'CNY',
        executedAt: '2026-08-01T10:00',
        note: '',
      },
      {
        id: '4',
        symbol: 'sh600519',
        name: '贵州茅台',
        market: 'CN',
        type: 'dividend',
        shares: 0,
        price: 0,
        amount: 2000,
        fee: 0,
        currency: 'CNY',
        executedAt: '2026-09-01T09:30',
        note: '现金分红',
      },
      {
        id: '5',
        symbol: 'usNVDA',
        name: '英伟达',
        market: 'US',
        type: 'buy',
        shares: 10,
        price: 120,
        amount: 0,
        fee: 2,
        currency: 'USD',
        executedAt: '2026-08-10T21:30',
        note: '',
      },
    ];

    const summary = computePortfolioSummary(watchlist, txs, quotes, fx, '2026-12-02');
    const mt = summary.positions['sh600519'];
    const nvda = summary.positions['usnvda'];

    // 200 shares cost = 140020 + 150020 = 290040 -> avgCost = 1450.2
    expect(mt.shares).toBe(150);
    expect(mt.avgCost).toBeCloseTo(1450.2, 4);
    expect(mt.costBasis).toBeCloseTo(1450.2 * 150, 2);
    expect(mt.marketValue).toBeCloseTo(150 * 1600, 2);
    // Sold 50 @ 1550 - 30 fee = 77470; soldCost = 50 * 1450.2 = 72510 -> sell gain 4960 + 2000 dividend = 6960
    expect(mt.realizedPnl).toBeCloseTo(6960, 2);
    expect(mt.todayPnl).toBeCloseTo(150 * 20, 2);
    expect(mt.hasPosition).toBe(true);
    expect(mt.isCleared).toBe(false);

    // NVDA: 10 shares @ 120 + 2 = 1202 USD; MV = 1400 USD -> CNY MV = 1400 * 7.2 = 10080
    expect(nvda.marketValue).toBeCloseTo(1400, 2);
    expect(nvda.marketValueCNY).toBeCloseTo(10080, 2);
    expect(nvda.todayPnlCNY).toBeCloseTo(10 * 5 * 7.2, 2);

    // Total CNY market value = 240000 + 10080 = 250080
    expect(summary.totalMarketValueCNY).toBeCloseTo(250080, 2);
    expect(mt.weightPct + nvda.weightPct).toBeCloseTo(100, 4);
  });

  it('tracks cleared positions and intraday buy today P&L accurately', () => {
    const txs: Transaction[] = [
      {
        id: '10',
        symbol: 'sh600519',
        name: '贵州茅台',
        market: 'CN',
        type: 'buy',
        shares: 100,
        price: 1500,
        amount: 0,
        fee: 10,
        currency: 'CNY',
        executedAt: '2026-10-01T10:00',
        note: '',
      },
      {
        id: '11',
        symbol: 'sh600519',
        name: '贵州茅台',
        market: 'CN',
        type: 'sell',
        shares: 100,
        price: 1560,
        amount: 0,
        fee: 15,
        currency: 'CNY',
        executedAt: '2026-11-01T10:00',
        note: '清仓',
      },
      {
        id: '12',
        symbol: 'usNVDA',
        name: '英伟达',
        market: 'US',
        type: 'buy',
        shares: 10,
        price: 138,
        amount: 0,
        fee: 0,
        currency: 'USD',
        executedAt: '2026-12-02T22:00',
        note: '当日买入',
      },
    ];

    const summary = computePortfolioSummary(watchlist, txs, quotes, fx, '2026-12-02');
    const mt = summary.positions['sh600519'];
    const nvda = summary.positions['usnvda'];

    expect(mt.hasPosition).toBe(false);
    expect(mt.isCleared).toBe(true);
    expect(mt.realizedPnl).toBeCloseTo(6000 - 25, 2);
    expect(summary.clearedCount).toBe(1);

    // Bought today @ 138, live price 140 -> today P&L should be (140 - 138) * 10 = 20 USD
    expect(nvda.todayPnl).toBeCloseTo(20, 2);
  });

  it('drops deleted watchlist symbols from portfolio summary immediately', () => {
    const txs: Transaction[] = [
      {
        id: '20',
        symbol: 'sh600519',
        name: '贵州茅台',
        market: 'CN',
        type: 'buy',
        shares: 100,
        price: 1500,
        amount: 0,
        fee: 0,
        currency: 'CNY',
        executedAt: '2026-10-01T10:00',
        note: '',
      },
    ];

    const emptySummary = computePortfolioSummary([], txs, quotes, fx, '2026-12-02');
    expect(emptySummary.holdingCount).toBe(0);
    expect(emptySummary.totalMarketValueCNY).toBe(0);
    expect(emptySummary.todayPnlCNY).toBe(0);
    expect(emptySummary.realizedPnlCNY).toBe(0);
  });
});
