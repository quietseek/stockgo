import { afterEach, describe, expect, it, vi } from 'vitest';
import { computePortfolioSummary } from '../engine/ledger';
import type { FxRates, Transaction, WatchlistItem } from '../types/domain';
import {
  computeFundQuoteMetrics,
  fetchWatchlistQuotes,
  searchSecurities,
  stockSDK,
} from './marketService';

describe('computeFundQuoteMetrics', () => {
  it('treats Tencent v_jj field t[7] (SDK FundQuote.change) as daily changePercent and derives prevClose & NAV change', () => {
    // 513010 on 2026-12-03: prevNav 0.4596 -> nav 0.4566, change -0.0030, dailyReturn -0.6527%
    const etfDown = computeFundQuoteMetrics(0.4566, -0.6527);
    expect(etfDown.changePercent).toBeCloseTo(-0.6527, 4);
    expect(etfDown.prevClose).toBeCloseTo(0.4596, 4);
    expect(etfDown.change).toBeCloseTo(-0.003, 4);

    // 159263 on 2026-12-03: prevNav 1.1179 -> nav 1.1199, change +0.0020, dailyReturn +0.1789%
    const etfUp = computeFundQuoteMetrics(1.1199, 0.1789);
    expect(etfUp.changePercent).toBeCloseTo(0.1789, 4);
    expect(etfUp.prevClose).toBeCloseTo(1.1179, 4);
    expect(etfUp.change).toBeCloseTo(0.002, 4);

    // 000001 on 2026-12-03: prevNav 1.0610 -> nav 1.0480, change -0.0130, dailyReturn -1.2253%
    const mutualDown = computeFundQuoteMetrics(1.048, -1.2253);
    expect(mutualDown.changePercent).toBeCloseTo(-1.2253, 4);
    expect(mutualDown.prevClose).toBeCloseTo(1.061, 4);
    expect(mutualDown.change).toBeCloseTo(-0.013, 4);
  });

  it('handles zero and invalid inputs safely', () => {
    expect(computeFundQuoteMetrics(1.2345, 0)).toEqual({
      prevClose: 1.2345,
      change: 0,
      changePercent: 0,
    });
    expect(computeFundQuoteMetrics(0, -1.5)).toEqual({
      prevClose: 0,
      change: 0,
      changePercent: -1.5,
    });
    expect(computeFundQuoteMetrics(1.0, -100)).toEqual({
      prevClose: 1.0,
      change: 0,
      changePercent: -100,
    });
  });
});

describe('fetchWatchlistQuotes (FUND)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('produces accurate quote changePercent and ledger todayPnl for FUND holdings', async () => {
    const fundSpy = vi.spyOn(stockSDK.quotes, 'fund').mockResolvedValue([
      {
        code: '513010',
        name: '易方达恒生科技ETF(QDII)',
        nav: 0.4566,
        accNav: 0.4566,
        change: -0.6527, // Tencent t[7] daily percentage change
        navDate: '2026-12-03',
        timestamp: 1796227200000,
        tz: 'Asia/Shanghai',
        market: 'CN',
        assetType: 'fund',
        source: 'tencent',
      },
      {
        code: '110011',
        name: '易方达优质精选混合(QDII)A',
        nav: 4.0339,
        accNav: 5.8239,
        change: -0.057,
        navDate: '2026-12-03',
        timestamp: 1796227200000,
        tz: 'Asia/Shanghai',
        market: 'CN',
        assetType: 'fund',
        source: 'tencent',
      },
    ]);

    const watchlist: WatchlistItem[] = [
      {
        symbol: '513010',
        code: '513010',
        name: '易方达恒生科技ETF(QDII)',
        market: 'FUND',
        assetType: 'fund',
        currency: 'CNY',
        group: '默认自选',
        note: '',
        order: 0,
        addedAt: '2026-01-01',
      },
      {
        symbol: 'jj110011',
        code: '110011',
        name: '易方达优质精选混合(QDII)A',
        market: 'FUND',
        assetType: 'fund',
        currency: 'CNY',
        group: '默认自选',
        note: '',
        order: 1,
        addedAt: '2026-01-01',
      },
    ];

    const quotes = await fetchWatchlistQuotes(watchlist);
    // Verifies legacy jj-prefixed symbols are stripped when querying stockSDK.quotes.fund
    expect(fundSpy).toHaveBeenCalledWith(['513010', '110011']);

    const q513010 = quotes['513010'];
    expect(q513010).toBeDefined();
    expect(q513010.price).toBeCloseTo(0.4566, 4);
    expect(q513010.prevClose).toBeCloseTo(0.4596, 4);
    expect(q513010.change).toBeCloseTo(-0.003, 4);
    expect(q513010.changePercent).toBeCloseTo(-0.6527, 4);

    // Legacy jj-prefixed item maps back to its original watchlist symbol key
    expect(quotes['jj110011']).toBeDefined();
    expect(quotes['jj110011'].changePercent).toBeCloseTo(-0.057, 4);

    const txs: Transaction[] = [
      {
        id: 'tx-1',
        symbol: '513010',
        name: '易方达恒生科技ETF(QDII)',
        market: 'FUND',
        currency: 'CNY',
        type: 'buy',
        shares: 56688,
        price: 0.5814,
        amount: 0,
        fee: 0,
        executedAt: '2026-10-10T10:00',
        note: '',
      },
    ];
    const fx: FxRates = { HKD: 0.92, USD: 7.2, updatedAt: '2026-12-03', source: 'test' };
    const summary = computePortfolioSummary(watchlist, txs, quotes, fx, '2026-12-04');
    const pos = summary.positions['513010'];

    expect(pos.todayPnl).toBeCloseTo(56688 * -0.003, 0);
    expect(pos.todayPnlPct).toBeCloseTo(-0.6527, 3);
  });
});

describe('searchSecurities', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('classifies exchange-traded ETFs/LOFs under CN and off-exchange jj funds under FUND without jj prefix', async () => {
    vi.spyOn(stockSDK, 'search').mockResolvedValue([
      { code: 'sh513010', name: '恒生科技ETF易方达', market: 'sh', type: 'QDII-ETF', category: 'fund' },
      { code: 'sz159263', name: '价值ETF易方达', market: 'sz', type: 'ETF', category: 'fund' },
      { code: 'sz161725', name: '白酒基金LOF', market: 'sz', type: 'LOF', category: 'fund' },
      { code: 'jj110011', name: '易方达优质精选混合(QDII)A', market: 'jj', type: 'QDII', category: 'fund' },
    ] as any);

    const results = await searchSecurities('test');
    expect(results).toEqual([
      expect.objectContaining({
        symbol: 'sh513010',
        code: '513010',
        market: 'CN',
        assetType: 'etf',
      }),
      expect.objectContaining({
        symbol: 'sz159263',
        code: '159263',
        market: 'CN',
        assetType: 'etf',
      }),
      expect.objectContaining({
        symbol: 'sz161725',
        code: '161725',
        market: 'CN',
        assetType: 'etf',
      }),
      expect.objectContaining({
        symbol: '110011',
        code: '110011',
        market: 'FUND',
        assetType: 'fund',
      }),
    ]);
  });
});
