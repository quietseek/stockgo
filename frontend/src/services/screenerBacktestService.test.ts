import { describe, expect, it } from 'vitest';
import type { KlinePoint } from '../types/domain';
import {
  filterScreenerRows,
  parseNaturalLanguageScreener,
  runKlineBacktest,
  type ScreenerResultRow,
} from './screenerBacktestService';

describe('screenerBacktestService', () => {
  it('filters and sorts rows using stock-sdk/screener', () => {
    const rows: ScreenerResultRow[] = [
      {
        symbol: 'sh600519',
        code: '600519',
        name: '贵州茅台',
        market: 'CN',
        price: 1500,
        changePercent: 2.1,
        pe: 21,
        pb: 8,
        marketCap: 19000,
        turnoverRate: 0.5,
        amount: 5_000_000_000,
      },
      {
        symbol: 'sz000858',
        code: '000858',
        name: '五粮液',
        market: 'CN',
        price: 135,
        changePercent: 3.4,
        pe: 16,
        pb: 4,
        marketCap: 5200,
        turnoverRate: 1.2,
        amount: 3_200_000_000,
      },
      {
        symbol: 'sz300001',
        code: '300001',
        name: '高估值标的',
        market: 'CN',
        price: 20,
        changePercent: 6.5,
        pe: 85,
        pb: 6,
        marketCap: 150,
        turnoverRate: 8.5,
        amount: 800_000_000,
      },
    ];

    const criteria = parseNaturalLanguageScreener('找 PE<25 市值大于1000 涨幅大于1 的股票');
    const filtered = filterScreenerRows(rows, criteria);
    expect(filtered.map((r) => r.symbol)).toEqual(['sz000858', 'sh600519']);
  });

  it('runs MA crossover, RSI reversion, and periodic DCA backtests cleanly', () => {
    // Construct a clear 40-bar wave series with MA5/MA20 and RSI6
    const klines: KlinePoint[] = [];
    for (let i = 0; i < 40; i++) {
      const wave = 100 + Math.sin(i / 4) * 15 + i * 0.4;
      const ma5 = 100 + Math.sin((i - 1) / 4) * 12 + i * 0.4;
      const ma20 = 100 + i * 0.35;
      const rsi6 = 50 + Math.sin(i / 4) * 35;
      klines.push({
        date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`,
        open: wave - 0.5,
        close: wave,
        high: wave + 1,
        low: wave - 1,
        volume: 10000,
        amount: 1000000,
        ma5,
        ma20,
        rsi6,
        bollLower: 92 + i * 0.3,
        bollUpper: 112 + i * 0.3,
      });
    }

    const maRes = runKlineBacktest('sh600519', '测试标的', 'CN', klines, { id: 'ma_cross' });
    expect(maRes.barsCount).toBe(40);
    expect(maRes.tradeCount).toBeGreaterThan(0);
    expect(Number.isFinite(maRes.totalReturnPct)).toBe(true);
    expect(maRes.maxDrawdownPct).toBeGreaterThanOrEqual(0);

    const rsiRes = runKlineBacktest('sh600519', '测试标的', 'CN', klines, {
      id: 'rsi_reversion',
      rsiBuy: 30,
      rsiSell: 70,
    });
    expect(rsiRes.tradeCount).toBeGreaterThan(0);

    const dcaRes = runKlineBacktest('sh600519', '测试标的', 'CN', klines, {
      id: 'dca_periodic',
      dcaIntervalBars: 5,
    });
    expect(dcaRes.tradeCount).toBe(8);
    expect(dcaRes.finalEquity).toBeGreaterThan(0);
  });
});
