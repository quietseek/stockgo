import type {
  Currency,
  CurrencySubtotal,
  FxRates,
  LiveQuote,
  PortfolioSummary,
  PositionMetrics,
  Transaction,
  WatchlistItem,
} from '../types/domain';
import { normalizeSymbolKey } from '../utils/format';

const EPS = 1e-8;

export function getFxRateToCNY(currency: Currency, fx: FxRates): number {
  if (currency === 'HKD') return fx.HKD > 0 ? fx.HKD : 0.925;
  if (currency === 'USD') return fx.USD > 0 ? fx.USD : 7.23;
  return 1;
}

function defaultCurrencyForMarket(market: string): Currency {
  if (market === 'HK') return 'HKD';
  if (market === 'US') return 'USD';
  return 'CNY';
}

function getDatePrefix(iso: string): string {
  return (iso || '').slice(0, 10);
}

/**
 * Pure Moving-Weighted-Average Transaction Ledger Engine.
 * Computes holding shares, weighted cost, diluted cost, unrealized P&L,
 * realized P&L (sales + dividends - fees), today's P&L (handling intraday buys),
 * and multi-currency CNY-consolidated portfolio totals.
 */
export function computePortfolioSummary(
  watchlist: WatchlistItem[],
  transactions: Transaction[],
  quotes: Record<string, LiveQuote>,
  fxRates: FxRates,
  todayDateOverride?: string
): PortfolioSummary {
  const todayStr = todayDateOverride ?? new Date().toISOString().slice(0, 10);

  // Group transactions by normalized symbol key and sort chronologically.
  const txBySymbol = new Map<string, Transaction[]>();
  for (const tx of transactions) {
    const key = normalizeSymbolKey(tx.symbol);
    const list = txBySymbol.get(key) ?? [];
    list.push(tx);
    txBySymbol.set(key, list);
  }
  for (const list of txBySymbol.values()) {
    list.sort((a, b) => (a.executedAt || '').localeCompare(b.executedAt || ''));
  }

  // Scope portfolio summary strictly to active watchlist symbols so deleting a watchlist item
  // immediately synchronizes hero totals and holding counts.
  const symbolMeta = new Map<string, { symbol: string; currency: Currency }>();
  for (const w of watchlist) {
    symbolMeta.set(normalizeSymbolKey(w.symbol), {
      symbol: w.symbol,
      currency: w.currency || defaultCurrencyForMarket(w.market),
    });
  }

  const positions: Record<string, PositionMetrics> = {};

  const byCurrency: Record<Currency, CurrencySubtotal> = {
    CNY: createEmptyCurrencySubtotal('CNY', 1),
    HKD: createEmptyCurrencySubtotal('HKD', getFxRateToCNY('HKD', fxRates)),
    USD: createEmptyCurrencySubtotal('USD', getFxRateToCNY('USD', fxRates)),
  };

  let totalMarketValueCNY = 0;
  let totalCostBasisCNY = 0;
  let todayPnlCNY = 0;
  let totalPrevDayValueCNY = 0;
  let unrealizedPnlCNY = 0;
  let realizedPnlCNY = 0;
  let totalDividendCNY = 0;
  let totalFeeCNY = 0;
  let holdingCount = 0;
  let clearedCount = 0;

  for (const [key, meta] of symbolMeta.entries()) {
    const txs = txBySymbol.get(key) ?? [];
    const quote = quotes[key];
    const currency = quote?.currency || meta.currency;
    const fx = getFxRateToCNY(currency, fxRates);

    let shares = 0;
    let costBasis = 0;
    let realizedPnl = 0;
    let totalDividend = 0;
    let totalFee = 0;

    // Track intraday shares & cashflows for accurate today's P&L.
    let overnightShares = 0;
    let todayBuyShares = 0;
    let todayBuyCost = 0;
    let todaySellPnlDelta = 0;

    for (const tx of txs) {
      const fee = Math.max(0, Number(tx.fee) || 0);
      const txShares = Math.max(0, Number(tx.shares) || 0);
      const txPrice = Math.max(0, Number(tx.price) || 0);
      const txAmount = Math.max(0, Number(tx.amount) || 0);
      const isToday = getDatePrefix(tx.executedAt) === todayStr;

      totalFee += fee;

      switch (tx.type) {
        case 'buy': {
          const gross = txAmount > 0 && txShares === 0 ? txAmount : txShares * txPrice;
          const totalBuyCost = gross + fee;
          shares += txShares;
          costBasis += totalBuyCost;
          if (isToday) {
            todayBuyShares += txShares;
            todayBuyCost += totalBuyCost;
          } else {
            overnightShares += txShares;
          }
          break;
        }
        case 'sell': {
          const sellQty = Math.min(txShares, shares);
          const avgCostBefore = shares > EPS ? costBasis / shares : 0;
          const soldCost = avgCostBefore * sellQty;
          const proceeds = (txAmount > 0 && txPrice === 0 ? txAmount : sellQty * txPrice) - fee;
          realizedPnl += proceeds - soldCost;
          shares -= sellQty;
          costBasis -= soldCost;

          if (isToday && quote && quote.prevClose > 0) {
            // Intraday sold shares realized gain relative to previous close.
            todaySellPnlDelta += proceeds - sellQty * quote.prevClose;
            overnightShares = Math.max(0, overnightShares - sellQty);
          } else if (!isToday) {
            overnightShares = Math.max(0, overnightShares - sellQty);
          }

          if (shares <= EPS) {
            shares = 0;
            costBasis = 0;
          }
          break;
        }
        case 'dividend': {
          if (txShares > 0 && txAmount === 0) {
            // Stock / bonus dividend increases shares without adding cost.
            shares += txShares;
            if (!isToday) overnightShares += txShares;
          } else {
            const cash = txAmount > 0 ? txAmount : txShares * txPrice;
            const netDiv = cash - fee;
            totalDividend += cash;
            realizedPnl += netDiv;
          }
          break;
        }
        case 'fee': {
          const extraFee = fee > 0 ? fee : txAmount;
          if (fee === 0 && txAmount > 0) {
            totalFee += txAmount;
          }
          realizedPnl -= extraFee;
          break;
        }
      }
    }

    const hasPosition = shares > EPS;
    const isCleared = !hasPosition && txs.length > 0;
    const avgCost = hasPosition ? costBasis / shares : 0;
    const livePrice = quote?.price && quote.price > 0 ? quote.price : avgCost;
    const marketValue = hasPosition ? shares * livePrice : 0;
    const unrealizedPnl = hasPosition ? marketValue - costBasis : 0;
    const unrealizedPnlPct = hasPosition && costBasis > EPS ? (unrealizedPnl / costBasis) * 100 : 0;
    const totalPnl = unrealizedPnl + realizedPnl;
    const dilutedCost = hasPosition ? Math.max(0, (costBasis - realizedPnl) / shares) : 0;

    // Calculate today's P&L accurately across overnight shares + intraday buys/sells.
    let todayPnl = 0;
    let prevDayBase = 0;
    if (quote && quote.price > 0) {
      const effectiveOvernight = Math.min(overnightShares, shares);
      const effectiveIntradayBuy = Math.max(0, shares - effectiveOvernight);

      if (effectiveOvernight > EPS) {
        todayPnl += effectiveOvernight * quote.change;
        prevDayBase += effectiveOvernight * (quote.prevClose > 0 ? quote.prevClose : quote.price - quote.change);
      }
      if (effectiveIntradayBuy > EPS && todayBuyShares > EPS) {
        const ratio = Math.min(1, effectiveIntradayBuy / todayBuyShares);
        const intradayCost = todayBuyCost * ratio;
        todayPnl += effectiveIntradayBuy * quote.price - intradayCost;
        prevDayBase += intradayCost;
      }
      todayPnl += todaySellPnlDelta;
    }

    const todayPnlPct = prevDayBase > EPS ? (todayPnl / prevDayBase) * 100 : quote?.changePercent ?? 0;

    const mvCNY = marketValue * fx;
    const cbCNY = costBasis * fx;
    const tdCNY = todayPnl * fx;
    const unCNY = unrealizedPnl * fx;
    const reCNY = realizedPnl * fx;
    const totCNY = totalPnl * fx;

    const metrics: PositionMetrics = {
      symbol: meta.symbol,
      currency,
      shares,
      avgCost,
      dilutedCost,
      costBasis,
      marketValue,
      marketValueCNY: mvCNY,
      todayPnl,
      todayPnlCNY: tdCNY,
      todayPnlPct,
      unrealizedPnl,
      unrealizedPnlCNY: unCNY,
      unrealizedPnlPct,
      realizedPnl,
      realizedPnlCNY: reCNY,
      totalPnl,
      totalPnlCNY: totCNY,
      totalDividend,
      totalFee,
      txCount: txs.length,
      hasPosition,
      isCleared,
      weightPct: 0, // filled in second pass once totalMarketValueCNY is known
    };

    positions[key] = metrics;

    if (hasPosition) {
      holdingCount += 1;
      byCurrency[currency].holdingCount += 1;
      byCurrency[currency].marketValue += marketValue;
      byCurrency[currency].costBasis += costBasis;
      byCurrency[currency].todayPnl += todayPnl;
      byCurrency[currency].unrealizedPnl += unrealizedPnl;
      totalMarketValueCNY += mvCNY;
      totalCostBasisCNY += cbCNY;
      totalPrevDayValueCNY += prevDayBase * fx;
    } else if (isCleared) {
      clearedCount += 1;
    }

    byCurrency[currency].realizedPnl += realizedPnl;
    byCurrency[currency].totalPnl += totalPnl;

    todayPnlCNY += tdCNY;
    unrealizedPnlCNY += unCNY;
    realizedPnlCNY += reCNY;
    totalDividendCNY += totalDividend * fx;
    totalFeeCNY += totalFee * fx;
  }

  // Second pass: compute position weight % relative to total portfolio market value in CNY.
  if (totalMarketValueCNY > EPS) {
    for (const pos of Object.values(positions)) {
      if (pos.hasPosition) {
        pos.weightPct = (pos.marketValueCNY / totalMarketValueCNY) * 100;
      }
    }
  }

  const totalPnlCNY = unrealizedPnlCNY + realizedPnlCNY;
  const unrealizedPnlPct = totalCostBasisCNY > EPS ? (unrealizedPnlCNY / totalCostBasisCNY) * 100 : 0;
  const todayPnlPct = totalPrevDayValueCNY > EPS ? (todayPnlCNY / totalPrevDayValueCNY) * 100 : 0;

  return {
    totalMarketValueCNY,
    totalCostBasisCNY,
    todayPnlCNY,
    todayPnlPct,
    unrealizedPnlCNY,
    unrealizedPnlPct,
    realizedPnlCNY,
    totalPnlCNY,
    totalDividendCNY,
    totalFeeCNY,
    holdingCount,
    clearedCount,
    byCurrency,
    positions,
  };
}

function createEmptyCurrencySubtotal(currency: Currency, fxRateToCNY: number): CurrencySubtotal {
  return {
    currency,
    fxRateToCNY,
    marketValue: 0,
    costBasis: 0,
    todayPnl: 0,
    unrealizedPnl: 0,
    realizedPnl: 0,
    totalPnl: 0,
    holdingCount: 0,
  };
}
