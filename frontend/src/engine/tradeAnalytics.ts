import type {
  Currency,
  FxRates,
  LiveQuote,
  Market,
  PortfolioSummary,
  Transaction,
  WatchlistItem,
} from '../types/domain';
import { normalizeSymbolKey } from '../utils/format';
import { computePortfolioSummary, getFxRateToCNY } from './ledger';

const EPS = 1e-8;

export interface ClosedTradeStat {
  symbol: string;
  name: string;
  market: Market;
  executedAt: string;
  shares: number;
  sellPrice: number;
  avgCostBefore: number;
  realizedPnlCNY: number;
  returnPct: number;
  holdingDays: number | null;
}

export interface MarketAttribution {
  market: Market;
  holdingCount: number;
  marketValueCNY: number;
  weightPct: number;
  totalPnlCNY: number;
  realizedPnlCNY: number;
  unrealizedPnlCNY: number;
}

export interface MonthlyActivityStat {
  month: string; // YYYY-MM
  buyCount: number;
  sellCount: number;
  realizedPnlCNY: number;
  feeCNY: number;
}

export interface TradeBehaviorReport {
  totalTxCount: number;
  buyCount: number;
  sellCount: number;
  dividendCount: number;
  closedTradeCount: number;
  winCount: number;
  lossCount: number;
  winRatePct: number | null;
  avgWinCNY: number;
  avgLossCNY: number;
  profitLossRatio: number | null;
  avgHoldingDays: number | null;
  totalFeeCNY: number;
  totalDividendCNY: number;
  totalRealizedPnlCNY: number;
  totalUnrealizedPnlCNY: number;
  totalPnlCNY: number;
  feeToTurnoverPct: number | null;
  maxPositionSymbol: string | null;
  maxPositionName: string | null;
  maxPositionWeightPct: number;
  marketAttributions: MarketAttribution[];
  monthlyStats: MonthlyActivityStat[];
  topWinners: { symbol: string; name: string; totalPnlCNY: number; returnPct: number }[];
  topLosers: { symbol: string; name: string; totalPnlCNY: number; returnPct: number }[];
  behaviorFlags: string[];
}

export interface TradeImpactSimulation {
  valid: boolean;
  reason?: string;
  symbol: string;
  type: Transaction['type'];
  currency: Currency;
  beforeShares: number;
  afterShares: number;
  beforeAvgCost: number;
  afterAvgCost: number;
  avgCostDelta: number;
  avgCostDeltaPct: number | null;
  beforeWeightPct: number;
  afterWeightPct: number;
  weightDeltaPct: number;
  tradeValue: number;
  estimatedRealizedPnl: number | null;
  maxSingleWeightPct: number;
  exceedsMaxWeight: boolean;
}

export interface TargetCostPlan {
  feasible: boolean;
  reason?: string;
  additionalShares: number;
  additionalCapital: number;
  afterShares: number;
  afterAvgCost: number;
  afterWeightPct: number | null;
}

function parseDateMs(iso: string): number | null {
  const s = (iso || '').trim();
  if (!s) return null;
  const ms = Date.parse(s.length === 10 ? `${s}T00:00:00` : s);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Analyzes local transaction history and portfolio snapshot to produce
 * quantitative behavioral diagnostics (win rate, P/L ratio, holding duration,
 * fee drag, market attribution, and behavioral risk flags).
 */
export function computeTradeBehaviorReport(
  watchlist: WatchlistItem[],
  transactions: Transaction[],
  quotes: Record<string, LiveQuote>,
  fxRates: FxRates,
  maxSingleWeightPct = 0
): TradeBehaviorReport {
  const summary = computePortfolioSummary(watchlist, transactions, quotes, fxRates);

  const watchByKey = new Map<string, WatchlistItem>();
  for (const w of watchlist) {
    watchByKey.set(normalizeSymbolKey(w.symbol), w);
  }

  // Group chronologically per symbol
  const txBySymbol = new Map<string, Transaction[]>();
  for (const tx of transactions) {
    const key = normalizeSymbolKey(tx.symbol);
    if (!watchByKey.has(key)) continue;
    const arr = txBySymbol.get(key) ?? [];
    arr.push(tx);
    txBySymbol.set(key, arr);
  }
  for (const arr of txBySymbol.values()) {
    arr.sort((a, b) => (a.executedAt || '').localeCompare(b.executedAt || ''));
  }

  let buyCount = 0;
  let sellCount = 0;
  let dividendCount = 0;
  let totalTurnoverCNY = 0;
  const closedTrades: ClosedTradeStat[] = [];
  const monthMap = new Map<string, MonthlyActivityStat>();

  const ensureMonth = (iso: string): MonthlyActivityStat | null => {
    const m = (iso || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(m)) return null;
    let row = monthMap.get(m);
    if (!row) {
      row = { month: m, buyCount: 0, sellCount: 0, realizedPnlCNY: 0, feeCNY: 0 };
      monthMap.set(m, row);
    }
    return row;
  };

  for (const [key, txs] of txBySymbol.entries()) {
    const item = watchByKey.get(key)!;
    const fx = getFxRateToCNY(item.currency || 'CNY', fxRates);
    let shares = 0;
    let costBasis = 0;
    let openTimestampMs: number | null = null;

    for (const tx of txs) {
      const fee = Math.max(0, Number(tx.fee) || 0);
      const txShares = Math.max(0, Number(tx.shares) || 0);
      const txPrice = Math.max(0, Number(tx.price) || 0);
      const txAmount = Math.max(0, Number(tx.amount) || 0);
      const txFx = getFxRateToCNY(tx.currency || item.currency || 'CNY', fxRates);
      const mRow = ensureMonth(tx.executedAt);
      if (mRow) {
        mRow.feeCNY += fee * txFx;
      }

      if (tx.type === 'buy') {
        buyCount += 1;
        if (mRow) mRow.buyCount += 1;
        const gross = txAmount > 0 && txShares === 0 ? txAmount : txShares * txPrice;
        totalTurnoverCNY += gross * txFx;
        if (shares <= EPS) {
          openTimestampMs = parseDateMs(tx.executedAt);
        }
        shares += txShares;
        costBasis += gross + fee;
      } else if (tx.type === 'sell') {
        sellCount += 1;
        if (mRow) mRow.sellCount += 1;
        const sellQty = Math.min(txShares, shares);
        const avgCostBefore = shares > EPS ? costBasis / shares : 0;
        const soldCost = avgCostBefore * sellQty;
        const gross = txAmount > 0 && txPrice === 0 ? txAmount : sellQty * txPrice;
        totalTurnoverCNY += gross * txFx;
        const proceeds = gross - fee;
        const realized = proceeds - soldCost;
        const realizedCNY = realized * fx;
        if (mRow) mRow.realizedPnlCNY += realizedCNY;

        if (sellQty > EPS) {
          const sellMs = parseDateMs(tx.executedAt);
          const holdingDays =
            openTimestampMs != null && sellMs != null && sellMs >= openTimestampMs
              ? Math.max(0, Math.round((sellMs - openTimestampMs) / 86_400_000))
              : null;
          closedTrades.push({
            symbol: item.symbol,
            name: item.name,
            market: item.market,
            executedAt: tx.executedAt,
            shares: sellQty,
            sellPrice: txPrice > 0 ? txPrice : sellQty > EPS ? gross / sellQty : 0,
            avgCostBefore,
            realizedPnlCNY: realizedCNY,
            returnPct: soldCost > EPS ? (realized / soldCost) * 100 : 0,
            holdingDays,
          });
        }

        shares -= sellQty;
        costBasis -= soldCost;
        if (shares <= EPS) {
          shares = 0;
          costBasis = 0;
          openTimestampMs = null;
        }
      } else if (tx.type === 'dividend') {
        dividendCount += 1;
        if (txShares > 0 && txAmount === 0) {
          shares += txShares;
        }
      }
    }
  }

  let winCount = 0;
  let lossCount = 0;
  let winSum = 0;
  let lossSum = 0;
  let holdingDaysSum = 0;
  let holdingDaysCount = 0;

  for (const c of closedTrades) {
    if (c.realizedPnlCNY > 0.01) {
      winCount += 1;
      winSum += c.realizedPnlCNY;
    } else if (c.realizedPnlCNY < -0.01) {
      lossCount += 1;
      lossSum += Math.abs(c.realizedPnlCNY);
    }
    if (c.holdingDays != null) {
      holdingDaysSum += c.holdingDays;
      holdingDaysCount += 1;
    }
  }

  const decidedCount = winCount + lossCount;
  const winRatePct = decidedCount > 0 ? (winCount / decidedCount) * 100 : null;
  const avgWinCNY = winCount > 0 ? winSum / winCount : 0;
  const avgLossCNY = lossCount > 0 ? lossSum / lossCount : 0;
  const profitLossRatio = avgLossCNY > EPS && avgWinCNY > 0 ? avgWinCNY / avgLossCNY : null;
  const avgHoldingDays = holdingDaysCount > 0 ? holdingDaysSum / holdingDaysCount : null;
  const feeToTurnoverPct = totalTurnoverCNY > EPS ? (summary.totalFeeCNY / totalTurnoverCNY) * 100 : null;

  // Market attribution & top winners / losers
  const mktMap = new Map<Market, MarketAttribution>();
  const pnlRank: { symbol: string; name: string; totalPnlCNY: number; returnPct: number }[] = [];
  let maxPositionSymbol: string | null = null;
  let maxPositionName: string | null = null;
  let maxPositionWeightPct = 0;

  for (const w of watchlist) {
    const pos = summary.positions[normalizeSymbolKey(w.symbol)];
    if (!pos || (!pos.hasPosition && !pos.isCleared)) continue;

    if (pos.hasPosition && pos.weightPct > maxPositionWeightPct) {
      maxPositionWeightPct = pos.weightPct;
      maxPositionSymbol = w.symbol;
      maxPositionName = w.name;
    }

    let m = mktMap.get(w.market);
    if (!m) {
      m = {
        market: w.market,
        holdingCount: 0,
        marketValueCNY: 0,
        weightPct: 0,
        totalPnlCNY: 0,
        realizedPnlCNY: 0,
        unrealizedPnlCNY: 0,
      };
      mktMap.set(w.market, m);
    }
    if (pos.hasPosition) {
      m.holdingCount += 1;
      m.marketValueCNY += pos.marketValueCNY;
    }
    m.totalPnlCNY += pos.totalPnlCNY;
    m.realizedPnlCNY += pos.realizedPnlCNY;
    m.unrealizedPnlCNY += pos.unrealizedPnlCNY;

    pnlRank.push({
      symbol: w.symbol,
      name: w.name,
      totalPnlCNY: pos.totalPnlCNY,
      returnPct: pos.unrealizedPnlPct,
    });
  }

  const marketAttributions = Array.from(mktMap.values()).map((m) => ({
    ...m,
    weightPct: summary.totalMarketValueCNY > EPS ? (m.marketValueCNY / summary.totalMarketValueCNY) * 100 : 0,
  }));
  marketAttributions.sort((a, b) => b.marketValueCNY - a.marketValueCNY);

  const topWinners = [...pnlRank]
    .filter((x) => x.totalPnlCNY > 0)
    .sort((a, b) => b.totalPnlCNY - a.totalPnlCNY)
    .slice(0, 3);
  const topLosers = [...pnlRank]
    .filter((x) => x.totalPnlCNY < 0)
    .sort((a, b) => a.totalPnlCNY - b.totalPnlCNY)
    .slice(0, 3);

  const monthlyStats = Array.from(monthMap.values())
    .sort((a, b) => a.month.localeCompare(b.month))
    .slice(-6);

  // Behavioral flags
  const behaviorFlags: string[] = [];
  const weightLimit = maxSingleWeightPct > 0 ? maxSingleWeightPct : 35;
  if (maxPositionWeightPct > weightLimit && maxPositionName) {
    behaviorFlags.push(
      `单票集中度偏高：${maxPositionName} 占组合 ${maxPositionWeightPct.toFixed(1)}%（高于 ${weightLimit.toFixed(0)}% 红线）`
    );
  }
  if (winRatePct != null && profitLossRatio != null && winRatePct < 45 && profitLossRatio < 1.2) {
    behaviorFlags.push(
      `已实现交易胜率 (${winRatePct.toFixed(0)}%) 与盈亏比 (${profitLossRatio.toFixed(2)}) 偏低，建议复盘止盈止损纪律`
    );
  }
  if (summary.realizedPnlCNY > 0 && summary.unrealizedPnlCNY < -summary.realizedPnlCNY * 1.2) {
    behaviorFlags.push('存在明显「盈利早落袋、亏损久持有」（处置效应）特征，浮亏规模超过已实现盈利');
  }
  if (feeToTurnoverPct != null && feeToTurnoverPct > 0.35 && buyCount + sellCount >= 8) {
    behaviorFlags.push(`交易摩擦成本偏高（费用占成交额 ${feeToTurnoverPct.toFixed(2)}%），可关注换手频率`);
  }
  if (avgHoldingDays != null && avgHoldingDays < 5 && closedTrades.length >= 4) {
    behaviorFlags.push(`平均持仓周期较短（约 ${avgHoldingDays.toFixed(1)} 天），偏高频短线风格`);
  }

  return {
    totalTxCount: buyCount + sellCount + dividendCount,
    buyCount,
    sellCount,
    dividendCount,
    closedTradeCount: closedTrades.length,
    winCount,
    lossCount,
    winRatePct,
    avgWinCNY,
    avgLossCNY,
    profitLossRatio,
    avgHoldingDays,
    totalFeeCNY: summary.totalFeeCNY,
    totalDividendCNY: summary.totalDividendCNY,
    totalRealizedPnlCNY: summary.realizedPnlCNY,
    totalUnrealizedPnlCNY: summary.unrealizedPnlCNY,
    totalPnlCNY: summary.totalPnlCNY,
    feeToTurnoverPct,
    maxPositionSymbol,
    maxPositionName,
    maxPositionWeightPct,
    marketAttributions,
    monthlyStats,
    topWinners,
    topLosers,
    behaviorFlags,
  };
}

/**
 * Simulates the exact portfolio & position impact of a prospective buy/sell transaction
 * before the user commits it to the local ledger.
 */
export function simulateTradeImpact(params: {
  watchlist: WatchlistItem[];
  transactions: Transaction[];
  quotes: Record<string, LiveQuote>;
  fxRates: FxRates;
  summary: PortfolioSummary;
  proposedTx: Transaction;
  editingTxId?: string | null;
  maxSingleWeightPct?: number;
}): TradeImpactSimulation {
  const {
    watchlist,
    transactions,
    quotes,
    fxRates,
    summary,
    proposedTx,
    editingTxId,
    maxSingleWeightPct = 0,
  } = params;

  const key = normalizeSymbolKey(proposedTx.symbol);
  const beforePos = summary.positions[key];
  const beforeShares = beforePos?.shares ?? 0;
  const beforeAvgCost = beforePos?.avgCost ?? 0;
  const beforeWeightPct = beforePos?.weightPct ?? 0;

  if (proposedTx.type !== 'buy' && proposedTx.type !== 'sell') {
    return {
      valid: false,
      reason: '仅支持买入/卖出试算',
      symbol: proposedTx.symbol,
      type: proposedTx.type,
      currency: proposedTx.currency,
      beforeShares,
      afterShares: beforeShares,
      beforeAvgCost,
      afterAvgCost: beforeAvgCost,
      avgCostDelta: 0,
      avgCostDeltaPct: null,
      beforeWeightPct,
      afterWeightPct: beforeWeightPct,
      weightDeltaPct: 0,
      tradeValue: 0,
      estimatedRealizedPnl: null,
      maxSingleWeightPct,
      exceedsMaxWeight: false,
    };
  }

  const shares = Math.max(0, Number(proposedTx.shares) || 0);
  const price = Math.max(0, Number(proposedTx.price) || 0);
  const fee = Math.max(0, Number(proposedTx.fee) || 0);

  if (shares <= EPS || price <= EPS) {
    return {
      valid: false,
      reason: '请输入有效的数量与成交均价',
      symbol: proposedTx.symbol,
      type: proposedTx.type,
      currency: proposedTx.currency,
      beforeShares,
      afterShares: beforeShares,
      beforeAvgCost,
      afterAvgCost: beforeAvgCost,
      avgCostDelta: 0,
      avgCostDeltaPct: null,
      beforeWeightPct,
      afterWeightPct: beforeWeightPct,
      weightDeltaPct: 0,
      tradeValue: 0,
      estimatedRealizedPnl: null,
      maxSingleWeightPct,
      exceedsMaxWeight: false,
    };
  }

  const nextTransactions = editingTxId
    ? transactions.map((t) => (t.id === editingTxId ? proposedTx : t))
    : [...transactions, { ...proposedTx, id: '__sim__' }];

  const nextSummary = computePortfolioSummary(watchlist, nextTransactions, quotes, fxRates);
  const afterPos = nextSummary.positions[key];
  const afterShares = afterPos?.shares ?? 0;
  const afterAvgCost = afterPos?.avgCost ?? 0;
  const afterWeightPct = afterPos?.weightPct ?? 0;

  const avgCostDelta = afterAvgCost - beforeAvgCost;
  const avgCostDeltaPct =
    beforeAvgCost > EPS && afterAvgCost > EPS ? (avgCostDelta / beforeAvgCost) * 100 : null;

  const tradeValue =
    proposedTx.type === 'buy' ? shares * price + fee : Math.max(0, shares * price - fee);

  const estimatedRealizedPnl =
    proposedTx.type === 'sell'
      ? (afterPos?.realizedPnl ?? 0) - (beforePos?.realizedPnl ?? 0)
      : null;

  const exceedsMaxWeight =
    proposedTx.type === 'buy' && maxSingleWeightPct > 0 && afterWeightPct > maxSingleWeightPct;

  return {
    valid: true,
    symbol: proposedTx.symbol,
    type: proposedTx.type,
    currency: proposedTx.currency,
    beforeShares,
    afterShares,
    beforeAvgCost,
    afterAvgCost,
    avgCostDelta,
    avgCostDeltaPct,
    beforeWeightPct,
    afterWeightPct,
    weightDeltaPct: afterWeightPct - beforeWeightPct,
    tradeValue,
    estimatedRealizedPnl,
    maxSingleWeightPct,
    exceedsMaxWeight,
  };
}

/**
 * Calculates how many shares and how much capital are needed at `buyPrice`
 * to bring an existing position's average cost down to `targetAvgCost`.
 */
export function simulateTargetCostPlan(params: {
  currentShares: number;
  currentAvgCost: number;
  buyPrice: number;
  targetAvgCost: number;
  currentTotalPortfolioCNY?: number;
  fxRateToCNY?: number;
}): TargetCostPlan {
  const {
    currentShares,
    currentAvgCost,
    buyPrice,
    targetAvgCost,
    currentTotalPortfolioCNY = 0,
    fxRateToCNY = 1,
  } = params;

  if (currentShares <= EPS || currentAvgCost <= EPS) {
    return {
      feasible: false,
      reason: '当前无持仓，无需摊低成本',
      additionalShares: 0,
      additionalCapital: 0,
      afterShares: 0,
      afterAvgCost: 0,
      afterWeightPct: null,
    };
  }
  if (buyPrice <= EPS || targetAvgCost <= EPS) {
    return {
      feasible: false,
      reason: '请输入有效的补仓价与目标成本价',
      additionalShares: 0,
      additionalCapital: 0,
      afterShares: currentShares,
      afterAvgCost: currentAvgCost,
      afterWeightPct: null,
    };
  }
  if (buyPrice >= currentAvgCost) {
    return {
      feasible: false,
      reason: '补仓价高于或等于当前成本价，无法向下摊薄成本',
      additionalShares: 0,
      additionalCapital: 0,
      afterShares: currentShares,
      afterAvgCost: currentAvgCost,
      afterWeightPct: null,
    };
  }
  if (targetAvgCost <= buyPrice || targetAvgCost >= currentAvgCost) {
    return {
      feasible: false,
      reason: '目标成本价必须严格介于补仓价与当前成本价之间',
      additionalShares: 0,
      additionalCapital: 0,
      afterShares: currentShares,
      afterAvgCost: currentAvgCost,
      afterWeightPct: null,
    };
  }

  const additionalShares = (currentShares * (currentAvgCost - targetAvgCost)) / (targetAvgCost - buyPrice);
  const additionalCapital = additionalShares * buyPrice;
  const afterShares = currentShares + additionalShares;
  const afterPosValueCNY = afterShares * buyPrice * fxRateToCNY;
  const totalAfterCNY =
    currentTotalPortfolioCNY > EPS
      ? currentTotalPortfolioCNY + additionalCapital * fxRateToCNY
      : afterPosValueCNY;
  const afterWeightPct = totalAfterCNY > EPS ? (afterPosValueCNY / totalAfterCNY) * 100 : null;

  return {
    feasible: true,
    additionalShares,
    additionalCapital,
    afterShares,
    afterAvgCost: targetAvgCost,
    afterWeightPct,
  };
}
