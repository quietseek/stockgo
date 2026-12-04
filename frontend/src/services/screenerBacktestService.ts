import { backtest, screen, type BacktestReport, type Strategy } from 'stock-sdk/screener';
import type { KlinePoint, LiveQuote, Market, WatchlistItem } from '../types/domain';
import { normalizeSymbolKey } from '../utils/format';
import { stockSDK } from './marketService';

export type ScreenerScope = 'watchlist' | 'cn_market';
export type ScreenerSortField = 'changePercent' | 'amount' | 'pe' | 'turnoverRate' | 'marketCap';

export interface ScreenerCriteria {
  scope: ScreenerScope;
  keyword?: string;
  minChangePct?: number | null;
  maxChangePct?: number | null;
  minPE?: number | null;
  maxPE?: number | null;
  minPB?: number | null;
  maxPB?: number | null;
  minMarketCap?: number | null; // 亿元
  maxMarketCap?: number | null; // 亿元
  minTurnoverRate?: number | null; // %
  sortBy: ScreenerSortField;
  sortDir: 'desc' | 'asc';
  limit: number;
}

export interface ScreenerResultRow {
  symbol: string;
  code: string;
  name: string;
  market: Market;
  price: number;
  changePercent: number;
  pe: number | null;
  pb: number | null;
  marketCap: number | null; // 亿元
  turnoverRate: number | null;
  amount: number; // 元
}

export type BacktestStrategyId = 'ma_cross' | 'rsi_reversion' | 'boll_band' | 'dca_periodic';

export interface BacktestStrategyConfig {
  id: BacktestStrategyId;
  initialCapital?: number;
  rsiBuy?: number;
  rsiSell?: number;
  dcaIntervalBars?: number;
}

export interface BacktestSummary {
  strategyId: BacktestStrategyId;
  strategyLabel: string;
  symbol: string;
  name: string;
  startDate: string;
  endDate: string;
  barsCount: number;
  initialCapital: number;
  finalEquity: number;
  totalReturnPct: number;
  buyHoldReturnPct: number;
  excessReturnPct: number;
  maxDrawdownPct: number;
  winRatePct: number;
  tradeCount: number;
  report?: BacktestReport;
}

export const BACKTEST_STRATEGY_LABELS: Record<BacktestStrategyId, string> = {
  ma_cross: '双均线交叉 (MA5 / MA20)',
  rsi_reversion: 'RSI 超买超卖均值回归',
  boll_band: '布林带下轨低吸 / 上轨止盈',
  dca_periodic: '定期定投 (每 5 交易日等额)',
};

/** Pure in-memory screener built on stock-sdk/screener `screen()`. */
export function filterScreenerRows(
  rows: readonly ScreenerResultRow[],
  criteria: ScreenerCriteria
): ScreenerResultRow[] {
  let builder = screen(rows);
  const kw = (criteria.keyword || '').trim().toLowerCase();
  if (kw) {
    builder = builder.where(
      (r) =>
        r.name.toLowerCase().includes(kw) ||
        r.code.toLowerCase().includes(kw) ||
        r.symbol.toLowerCase().includes(kw)
    );
  }
  if (criteria.minChangePct != null && Number.isFinite(criteria.minChangePct)) {
    const v = criteria.minChangePct;
    builder = builder.where((r) => Number.isFinite(r.changePercent) && r.changePercent >= v);
  }
  if (criteria.maxChangePct != null && Number.isFinite(criteria.maxChangePct)) {
    const v = criteria.maxChangePct;
    builder = builder.where((r) => Number.isFinite(r.changePercent) && r.changePercent <= v);
  }
  if (criteria.minPE != null && Number.isFinite(criteria.minPE)) {
    const v = criteria.minPE;
    builder = builder.where((r) => r.pe != null && Number.isFinite(r.pe) && r.pe >= v);
  }
  if (criteria.maxPE != null && Number.isFinite(criteria.maxPE)) {
    const v = criteria.maxPE;
    builder = builder.where((r) => r.pe != null && Number.isFinite(r.pe) && r.pe > 0 && r.pe <= v);
  }
  if (criteria.minPB != null && Number.isFinite(criteria.minPB)) {
    const v = criteria.minPB;
    builder = builder.where((r) => r.pb != null && Number.isFinite(r.pb) && r.pb >= v);
  }
  if (criteria.maxPB != null && Number.isFinite(criteria.maxPB)) {
    const v = criteria.maxPB;
    builder = builder.where((r) => r.pb != null && Number.isFinite(r.pb) && r.pb > 0 && r.pb <= v);
  }
  if (criteria.minMarketCap != null && Number.isFinite(criteria.minMarketCap)) {
    const v = criteria.minMarketCap;
    builder = builder.where((r) => r.marketCap != null && r.marketCap >= v);
  }
  if (criteria.maxMarketCap != null && Number.isFinite(criteria.maxMarketCap)) {
    const v = criteria.maxMarketCap;
    builder = builder.where((r) => r.marketCap != null && r.marketCap > 0 && r.marketCap <= v);
  }
  if (criteria.minTurnoverRate != null && Number.isFinite(criteria.minTurnoverRate)) {
    const v = criteria.minTurnoverRate;
    builder = builder.where((r) => r.turnoverRate != null && r.turnoverRate >= v);
  }

  builder = builder.sortBy((r) => {
    switch (criteria.sortBy) {
      case 'amount':
        return r.amount;
      case 'pe':
        return r.pe;
      case 'turnoverRate':
        return r.turnoverRate;
      case 'marketCap':
        return r.marketCap;
      default:
        return r.changePercent;
    }
  }, criteria.sortDir);

  return builder.top(Math.max(1, Math.min(50, criteria.limit || 15)));
}

/**
 * Runs a structured screener either against the user's current watchlist
 * or across the live A-share universe via `stockSDK.batch.cn`.
 */
export async function runMarketScreener(
  criteria: ScreenerCriteria,
  watchlist: WatchlistItem[],
  quotes: Record<string, LiveQuote>
): Promise<{ totalScanned: number; results: ScreenerResultRow[] }> {
  if (criteria.scope === 'watchlist') {
    const rows: ScreenerResultRow[] = watchlist
      .map((w) => {
        const q = quotes[normalizeSymbolKey(w.symbol)];
        if (!q || q.price <= 0) return null;
        return {
          symbol: w.symbol,
          code: w.code,
          name: q.name || w.name,
          market: w.market,
          price: q.price,
          changePercent: q.changePercent,
          pe: q.pe,
          pb: q.pb,
          marketCap: q.marketCap,
          turnoverRate: q.turnoverRate,
          amount: q.amount,
        };
      })
      .filter((x): x is ScreenerResultRow => Boolean(x));

    return {
      totalScanned: rows.length,
      results: filterScreenerRows(rows, criteria),
    };
  }

  // Full A-share scan via stock-sdk batch API (cached internally by SDK)
  const batch = await stockSDK.batch.cn({ concurrency: 5 });
  const rows: ScreenerResultRow[] = [];
  for (const q of batch) {
    if (!q || !q.price || q.price <= 0) continue;
    const rawCode = String(q.code || '').trim();
    const digits = rawCode.replace(/^(sh|sz|bj)/i, '');
    const sym = /^(sh|sz|bj)\d{6}$/i.test(rawCode)
      ? rawCode.toLowerCase()
      : digits.startsWith('6') || digits.startsWith('5')
        ? `sh${digits}`
        : digits.startsWith('8') || digits.startsWith('4') || digits.startsWith('92')
          ? `bj${digits}`
          : `sz${digits}`;
    rows.push({
      symbol: sym,
      code: digits || rawCode,
      name: q.name || sym,
      market: 'CN',
      price: q.price,
      changePercent: Number(q.changePercent) || 0,
      pe: q.peDynamic ?? q.peStatic ?? q.pe ?? null,
      pb: q.pb ?? null,
      marketCap: q.totalMarketCap ?? null,
      turnoverRate: q.turnoverRate ?? null,
      amount: Number(q.amount) || 0,
    });
  }

  return {
    totalScanned: rows.length,
    results: filterScreenerRows(rows, criteria),
  };
}

/**
 * Parses common Chinese natural-language screening conditions into structured criteria
 * (instant local parsing with zero extra LLM round-trip).
 */
export function parseNaturalLanguageScreener(
  text: string,
  defaultScope: ScreenerScope = 'cn_market'
): ScreenerCriteria {
  const s = text.trim();
  const criteria: ScreenerCriteria = {
    scope: s.includes('自选') ? 'watchlist' : defaultScope,
    sortBy: 'changePercent',
    sortDir: 'desc',
    limit: 15,
  };

  const peMax = s.match(/(?:pe|市盈率)\s*(?:<|<=|小于|低于|不超过)\s*(\d+(?:\.\d+)?)/i);
  if (peMax) criteria.maxPE = Number(peMax[1]);
  const peMin = s.match(/(?:pe|市盈率)\s*(?:>|>=|大于|高于)\s*(\d+(?:\.\d+)?)/i);
  if (peMin) criteria.minPE = Number(peMin[1]);

  const pbMax = s.match(/(?:pb|市净率)\s*(?:<|<=|小于|低于|不超过)\s*(\d+(?:\.\d+)?)/i);
  if (pbMax) criteria.maxPB = Number(pbMax[1]);

  const capMin = s.match(/(?:市值)\s*(?:>|>=|大于|超过|高于)\s*(\d+(?:\.\d+)?)/i);
  if (capMin) criteria.minMarketCap = Number(capMin[1]);
  const capMax = s.match(/(?:市值)\s*(?:<|<=|小于|低于|不超过)\s*(\d+(?:\.\d+)?)/i);
  if (capMax) criteria.maxMarketCap = Number(capMax[1]);

  const chgMin = s.match(/(?:涨幅|涨跌幅)\s*(?:>|>=|大于|超过|高于)\s*(-?\d+(?:\.\d+)?)/i);
  if (chgMin) criteria.minChangePct = Number(chgMin[1]);
  const chgMax = s.match(/(?:涨幅|涨跌幅)\s*(?:<|<=|小于|低于)\s*(-?\d+(?:\.\d+)?)/i);
  if (chgMax) criteria.maxChangePct = Number(chgMax[1]);

  const turnMin = s.match(/(?:换手率?)\s*(?:>|>=|大于|超过|高于)\s*(\d+(?:\.\d+)?)/i);
  if (turnMin) criteria.minTurnoverRate = Number(turnMin[1]);

  if (s.includes('低估') || s.includes('低市盈')) {
    if (criteria.maxPE == null) criteria.maxPE = 20;
    criteria.sortBy = 'pe';
    criteria.sortDir = 'asc';
  }
  if (s.includes('大盘') || s.includes('蓝筹') || s.includes('龙头')) {
    if (criteria.minMarketCap == null) criteria.minMarketCap = 500;
  }
  if (s.includes('活跃') || s.includes('放量') || s.includes('成交额')) {
    criteria.sortBy = 'amount';
    criteria.sortDir = 'desc';
  }
  if (s.includes('高换手')) {
    if (criteria.minTurnoverRate == null) criteria.minTurnoverRate = 5;
    criteria.sortBy = 'turnoverRate';
    criteria.sortDir = 'desc';
  }
  if (s.includes('超跌') || s.includes('跌幅')) {
    criteria.sortBy = 'changePercent';
    criteria.sortDir = 'asc';
  }

  return criteria;
}

/**
 * Executes a local strategy backtest on historical K-line bars using `stock-sdk/screener`.
 */
export function runKlineBacktest(
  symbol: string,
  name: string,
  market: Market,
  klines: readonly KlinePoint[],
  config: BacktestStrategyConfig
): BacktestSummary {
  const valid = klines.filter((k) => Number.isFinite(k.close) && k.close > 0);
  const initialCapital = config.initialCapital && config.initialCapital > 0 ? config.initialCapital : 100_000;
  const startDate = valid[0]?.date || '';
  const endDate = valid[valid.length - 1]?.date || '';

  if (valid.length < 5) {
    return {
      strategyId: config.id,
      strategyLabel: BACKTEST_STRATEGY_LABELS[config.id],
      symbol,
      name,
      startDate,
      endDate,
      barsCount: valid.length,
      initialCapital,
      finalEquity: initialCapital,
      totalReturnPct: 0,
      buyHoldReturnPct: 0,
      excessReturnPct: 0,
      maxDrawdownPct: 0,
      winRatePct: 0,
      tradeCount: 0,
    };
  }

  // Periodic Dollar-Cost Averaging (DCA) simulator
  if (config.id === 'dca_periodic') {
    const interval = Math.max(1, config.dcaIntervalBars || 5);
    const feeRate = market === 'CN' ? 0.0003 : 0.0005;
    const investIndices: number[] = [];
    for (let i = 0; i < valid.length; i += interval) {
      investIndices.push(i);
    }
    const perContribution = initialCapital / Math.max(1, investIndices.length);
    const investSet = new Set(investIndices);

    let cash = initialCapital;
    let shares = 0;
    let peak = initialCapital;
    let maxDD = 0;

    for (let i = 0; i < valid.length; i++) {
      const price = valid[i].close;
      if (investSet.has(i) && cash > 0) {
        const spend = Math.min(cash, perContribution);
        const net = spend * (1 - feeRate);
        shares += net / price;
        cash -= spend;
      }
      const equity = cash + shares * price;
      if (equity > peak) peak = equity;
      const dd = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
      if (dd > maxDD) maxDD = dd;
    }

    const finalEquity = cash + shares * valid[valid.length - 1].close;
    const totalReturnPct = ((finalEquity - initialCapital) / initialCapital) * 100;
    const buyHoldReturnPct = ((valid[valid.length - 1].close - valid[0].close) / valid[0].close) * 100;

    return {
      strategyId: config.id,
      strategyLabel: BACKTEST_STRATEGY_LABELS[config.id],
      symbol,
      name,
      startDate,
      endDate,
      barsCount: valid.length,
      initialCapital,
      finalEquity,
      totalReturnPct,
      buyHoldReturnPct,
      excessReturnPct: totalReturnPct - buyHoldReturnPct,
      maxDrawdownPct: maxDD,
      winRatePct: totalReturnPct > 0 ? 100 : 0,
      tradeCount: investIndices.length,
    };
  }

  let strategy: Strategy<KlinePoint>;
  if (config.id === 'rsi_reversion') {
    const rsiBuy = config.rsiBuy ?? 30;
    const rsiSell = config.rsiSell ?? 70;
    strategy = (bar) => {
      const r = bar.rsi6 ?? bar.rsi12;
      if (r == null || !Number.isFinite(r)) return 'hold';
      if (r <= rsiBuy) return 'buy';
      if (r >= rsiSell) return 'sell';
      return 'hold';
    };
  } else if (config.id === 'boll_band') {
    strategy = (bar) => {
      if (bar.bollLower != null && bar.close <= bar.bollLower) return 'buy';
      if (bar.bollUpper != null && bar.close >= bar.bollUpper) return 'sell';
      return 'hold';
    };
  } else {
    // ma_cross: MA5 / MA20 crossover
    strategy = (bar, idx, series) => {
      if (idx < 1) return 'hold';
      const prev = series[idx - 1];
      if (bar.ma5 == null || bar.ma20 == null || prev.ma5 == null || prev.ma20 == null) {
        return 'hold';
      }
      if (prev.ma5 <= prev.ma20 && bar.ma5 > bar.ma20) return 'buy';
      if (prev.ma5 >= prev.ma20 && bar.ma5 < bar.ma20) return 'sell';
      return 'hold';
    };
  }

  const report = backtest({
    klines: valid,
    strategy,
    initialCapital,
    fee: market === 'CN' ? { buy: 0.0003, sell: 0.0013 } : 0.0005,
    positionSize: 1,
    getClose: (b) => b.close,
    getDate: (b) => b.date,
  });

  return {
    strategyId: config.id,
    strategyLabel: BACKTEST_STRATEGY_LABELS[config.id],
    symbol,
    name,
    startDate,
    endDate,
    barsCount: report.validBars,
    initialCapital: report.initialCapital,
    finalEquity: report.finalEquity,
    totalReturnPct: report.totalReturn,
    buyHoldReturnPct: report.buyHoldReturn,
    excessReturnPct: report.totalReturn - report.buyHoldReturn,
    maxDrawdownPct: report.maxDrawdown,
    winRatePct: report.winRate,
    tradeCount: report.tradeCount,
    report,
  };
}
