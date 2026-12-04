import type { PortfolioSummary, WatchlistItem } from '../types/domain';
import { normalizeSymbolKey } from '../utils/format';

export interface FundHoldingEntry {
  code: string;
  name: string;
  weightPct: number;
  changeType?: string;
}

export interface FundHoldingsPayload {
  fundCode: string;
  reportDate: string;
  holdings: FundHoldingEntry[];
}

export interface LookthroughExposure {
  code: string;
  name: string;
  directValueCNY: number;
  indirectValueCNY: number;
  totalValueCNY: number;
  effectiveWeightPct: number;
  sources: Array<{ label: string; valueCNY: number; isDirect: boolean }>;
}

export interface PortfolioLookthroughReport {
  totalPortfolioCNY: number;
  directStockValueCNY: number;
  fundAndEtfValueCNY: number;
  parsedFundCount: number;
  topExposures: LookthroughExposure[];
  overlappingExposures: LookthroughExposure[];
}

function normalizeUnderlyingKey(code: string): string {
  const s = (code || '').trim().toUpperCase();
  const stripped = s.replace(/^(SH|SZ|BJ|HK|US)/, '');
  return stripped || s;
}

/**
 * Combines direct equity holdings with mutual fund / ETF top-10 stock holdings
 * to expose true deduplicated underlying stock concentrations and hidden overlaps.
 */
export function computePortfolioLookthrough(params: {
  watchlist: WatchlistItem[];
  summary: PortfolioSummary;
  fundHoldingsBySymbol: Record<string, FundHoldingsPayload>;
}): PortfolioLookthroughReport {
  const { watchlist, summary, fundHoldingsBySymbol } = params;
  const totalPortfolioCNY = summary.totalMarketValueCNY;

  const map = new Map<string, LookthroughExposure>();
  let directStockValueCNY = 0;
  let fundAndEtfValueCNY = 0;
  let parsedFundCount = 0;

  const addExposure = (
    rawCode: string,
    name: string,
    valueCNY: number,
    sourceLabel: string,
    isDirect: boolean
  ) => {
    if (!Number.isFinite(valueCNY) || valueCNY <= 0) return;
    const key = normalizeUnderlyingKey(rawCode);
    if (!key) return;
    let entry = map.get(key);
    if (!entry) {
      entry = {
        code: key,
        name: name || key,
        directValueCNY: 0,
        indirectValueCNY: 0,
        totalValueCNY: 0,
        effectiveWeightPct: 0,
        sources: [],
      };
      map.set(key, entry);
    }
    if (isDirect) {
      entry.directValueCNY += valueCNY;
    } else {
      entry.indirectValueCNY += valueCNY;
    }
    entry.totalValueCNY += valueCNY;
    entry.sources.push({ label: sourceLabel, valueCNY, isDirect });
  };

  for (const w of watchlist) {
    const key = normalizeSymbolKey(w.symbol);
    const pos = summary.positions[key];
    if (!pos || !pos.hasPosition || pos.marketValueCNY <= 0) continue;

    const isFundOrEtf = w.market === 'FUND' || w.assetType === 'fund' || w.assetType === 'etf';
    if (isFundOrEtf) {
      fundAndEtfValueCNY += pos.marketValueCNY;
      const payload = fundHoldingsBySymbol[key] || fundHoldingsBySymbol[w.symbol];
      if (payload && payload.holdings.length > 0) {
        parsedFundCount += 1;
        for (const h of payload.holdings) {
          if (h.weightPct <= 0) continue;
          const equivalentCNY = (pos.marketValueCNY * h.weightPct) / 100;
          addExposure(h.code, h.name, equivalentCNY, `${w.name}(${h.weightPct.toFixed(1)}%)`, false);
        }
      }
    } else {
      directStockValueCNY += pos.marketValueCNY;
      addExposure(w.code || w.symbol, w.name, pos.marketValueCNY, '直接持仓', true);
    }
  }

  const all = Array.from(map.values())
    .map((e) => ({
      ...e,
      effectiveWeightPct: totalPortfolioCNY > 0 ? (e.totalValueCNY / totalPortfolioCNY) * 100 : 0,
    }))
    .sort((a, b) => b.totalValueCNY - a.totalValueCNY);

  const overlappingExposures = all.filter((e) => e.sources.length >= 2);

  return {
    totalPortfolioCNY,
    directStockValueCNY,
    fundAndEtfValueCNY,
    parsedFundCount,
    topExposures: all.slice(0, 12),
    overlappingExposures,
  };
}
