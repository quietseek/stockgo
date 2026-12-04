import { describe, expect, it } from 'vitest';
import type { PortfolioSummary, WatchlistItem } from '../types/domain';
import { computePortfolioLookthrough } from './lookthrough';

describe('portfolio lookthrough engine', () => {
  it('merges direct stock holdings with fund top-10 exposures and detects hidden overlaps', () => {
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
      {
        symbol: 'jj005827',
        code: '005827',
        name: '易方达蓝筹精选',
        market: 'FUND',
        assetType: 'fund',
        currency: 'CNY',
        group: '',
        note: '',
        order: 1,
        addedAt: '2026-01-01',
      },
      {
        symbol: 'jj110011',
        code: '110011',
        name: '易方达中小盘',
        market: 'FUND',
        assetType: 'fund',
        currency: 'CNY',
        group: '',
        note: '',
        order: 2,
        addedAt: '2026-01-01',
      },
    ];

    const makePos = (symbol: string, mv: number) => ({
      symbol,
      currency: 'CNY' as const,
      shares: 100,
      avgCost: mv / 100,
      dilutedCost: mv / 100,
      costBasis: mv,
      marketValue: mv,
      marketValueCNY: mv,
      todayPnl: 0,
      todayPnlCNY: 0,
      todayPnlPct: 0,
      unrealizedPnl: 0,
      unrealizedPnlCNY: 0,
      unrealizedPnlPct: 0,
      realizedPnl: 0,
      realizedPnlCNY: 0,
      totalPnl: 0,
      totalPnlCNY: 0,
      totalDividend: 0,
      totalFee: 0,
      txCount: 1,
      hasPosition: true,
      isCleared: false,
      weightPct: (mv / 300000) * 100,
    });

    const summary = {
      totalMarketValueCNY: 300000,
      positions: {
        sh600519: makePos('sh600519', 100000),
        jj005827: makePos('jj005827', 100000),
        jj110011: makePos('jj110011', 100000),
      },
    } as unknown as PortfolioSummary;

    const report = computePortfolioLookthrough({
      watchlist,
      summary,
      fundHoldingsBySymbol: {
        jj005827: {
          fundCode: '005827',
          reportDate: '2026-09-30',
          holdings: [
            { code: '600519', name: '贵州茅台', weightPct: 10 },
            { code: '00700', name: '腾讯控股', weightPct: 9 },
          ],
        },
        jj110011: {
          fundCode: '110011',
          reportDate: '2026-09-30',
          holdings: [{ code: '600519', name: '贵州茅台', weightPct: 9.5 }],
        },
      },
    });

    expect(report.parsedFundCount).toBe(2);
    expect(report.topExposures[0].code).toBe('600519');
    expect(report.topExposures[0].directValueCNY).toBe(100000);
    expect(report.topExposures[0].indirectValueCNY).toBe(19500);
    expect(report.topExposures[0].totalValueCNY).toBe(119500);
    expect(report.topExposures[0].effectiveWeightPct).toBeCloseTo(39.83, 1);
    expect(report.overlappingExposures).toHaveLength(1);
    expect(report.overlappingExposures[0].sources).toHaveLength(3);
  });
});
