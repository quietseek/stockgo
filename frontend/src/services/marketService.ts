import { StockSDK } from 'stock-sdk';
import type {
  AssetType,
  Currency,
  IndexConfig,
  KlinePoint,
  LiveQuote,
  Market,
  StockSignalBadge,
  TimelinePoint,
  WatchlistItem,
} from '../types/domain';
import { normalizeSymbolKey } from '../utils/format';

// Singleton StockSDK instance preserves internal caches (symbol tables, calendars, etc.).
export const stockSDK = new StockSDK({
  timeout: 12000,
});

export interface SearchSuggestion {
  symbol: string;
  code: string;
  name: string;
  market: Market;
  assetType: AssetType;
  currency: Currency;
  rawType: string;
}

export interface StockDetailData {
  timeline: TimelinePoint[];
  kline: KlinePoint[];
  signals: StockSignalBadge[];
  fundFlowSummary?: {
    mainNet: number;
    mainNetRatio: number;
    retailNet: number;
    date: string;
  } | null;
}

function stripPrefix(sym: string): string {
  return sym.replace(/^(sh|sz|bj|hk|us)/i, '');
}

function toSDKCNCode(symbol: string): string {
  const s = symbol.trim();
  if (/^(sh|sz|bj)\d{6}$/i.test(s)) return s.toLowerCase();
  const digits = stripPrefix(s);
  if (digits.startsWith('6') || digits.startsWith('5')) return `sh${digits}`;
  if (digits.startsWith('8') || digits.startsWith('4') || digits.startsWith('92')) return `bj${digits}`;
  return `sz${digits}`;
}

function toSDKHKCode(symbol: string): string {
  const s = stripPrefix(symbol.trim());
  if (/^[A-Za-z]+$/.test(s)) return s.toUpperCase(); // HSI, HSCEI, HSTECH
  return s.padStart(5, '0');
}

function toSDKUSCode(symbol: string): string {
  return stripPrefix(symbol.trim()).toUpperCase();
}

function toSDKFundCode(symbol: string): string {
  return stripPrefix(symbol.trim());
}

/**
 * Fetches live quotes for mixed CN / HK / US / FUND watchlist items in parallel via chengzuopeng/stock-sdk.
 */
export async function fetchWatchlistQuotes(items: WatchlistItem[]): Promise<Record<string, LiveQuote>> {
  const result: Record<string, LiveQuote> = {};
  if (items.length === 0) return result;

  const cnMap = new Map<string, WatchlistItem>();
  const hkMap = new Map<string, WatchlistItem>();
  const usMap = new Map<string, WatchlistItem>();
  const fundMap = new Map<string, WatchlistItem>();

  for (const item of items) {
    if (item.market === 'CN') {
      cnMap.set(toSDKCNCode(item.symbol), item);
    } else if (item.market === 'HK') {
      hkMap.set(toSDKHKCode(item.symbol), item);
    } else if (item.market === 'US') {
      usMap.set(toSDKUSCode(item.symbol), item);
    } else if (item.market === 'FUND') {
      fundMap.set(toSDKFundCode(item.symbol), item);
    }
  }

  const tasks: Promise<void>[] = [];

  if (cnMap.size > 0) {
    tasks.push(
      stockSDK.quotes.cn(Array.from(cnMap.keys())).then((quotes) => {
        for (const q of quotes) {
          const matched =
            cnMap.get(q.code.toLowerCase()) ||
            cnMap.get(toSDKCNCode(q.code)) ||
            Array.from(cnMap.values()).find((it) => stripPrefix(it.symbol) === stripPrefix(q.code));
          const sym = matched?.symbol ?? toSDKCNCode(q.code);
          const key = normalizeSymbolKey(sym);
          result[key] = {
            symbol: sym,
            code: stripPrefix(q.code),
            name: q.name || matched?.name || sym,
            market: 'CN',
            assetType: matched?.assetType ?? 'stock',
            currency: 'CNY',
            price: q.price,
            prevClose: q.prevClose,
            open: q.open,
            high: q.high,
            low: q.low,
            change: q.change,
            changePercent: q.changePercent,
            volume: q.volume,
            amount: q.amount,
            turnoverRate: q.turnoverRate ?? null,
            pe: q.peDynamic ?? q.peStatic ?? null,
            pb: q.pb ?? null,
            marketCap: q.totalMarketCap ?? null,
            high52w: q.high52w ?? null,
            low52w: q.low52w ?? null,
            time: q.time || '',
            source: String(q.source ?? ''),
          };
        }
      })
    );
  }

  if (hkMap.size > 0) {
    tasks.push(
      stockSDK.quotes.hk(Array.from(hkMap.keys())).then((quotes) => {
        for (const q of quotes) {
          const clean = stripPrefix(q.code);
          const matched =
            hkMap.get(clean) ||
            hkMap.get(clean.padStart(5, '0')) ||
            Array.from(hkMap.values()).find((it) => stripPrefix(it.symbol).toUpperCase() === clean.toUpperCase());
          const sym = matched?.symbol ?? `hk${clean}`;
          const key = normalizeSymbolKey(sym);
          result[key] = {
            symbol: sym,
            code: clean,
            name: q.name || matched?.name || sym,
            market: 'HK',
            assetType: q.assetType === 'index' ? 'index' : matched?.assetType ?? 'stock',
            currency: 'HKD',
            price: q.price,
            prevClose: q.prevClose,
            open: q.open,
            high: q.high,
            low: q.low,
            change: q.change,
            changePercent: q.changePercent,
            volume: q.volume,
            amount: q.amount,
            turnoverRate: null,
            pe: null,
            pb: null,
            marketCap: q.totalMarketCap ?? null,
            high52w: null,
            low52w: null,
            time: q.time || '',
            source: String(q.source ?? ''),
          };
        }
      })
    );
  }

  if (usMap.size > 0) {
    tasks.push(
      stockSDK.quotes.us(Array.from(usMap.keys())).then((quotes) => {
        for (const q of quotes) {
          const clean = stripPrefix(q.code).toUpperCase();
          const matched =
            usMap.get(clean) ||
            Array.from(usMap.values()).find((it) => stripPrefix(it.symbol).toUpperCase() === clean);
          const sym = matched?.symbol ?? `us${clean}`;
          const key = normalizeSymbolKey(sym);
          result[key] = {
            symbol: sym,
            code: clean,
            name: matched?.name || q.name || clean,
            market: 'US',
            assetType: q.assetType === 'index' ? 'index' : matched?.assetType ?? 'stock',
            currency: 'USD',
            price: q.price,
            prevClose: q.prevClose,
            open: q.open,
            high: q.high,
            low: q.low,
            change: q.change,
            changePercent: q.changePercent,
            volume: q.volume,
            amount: q.amount,
            turnoverRate: q.turnoverRate ?? null,
            pe: q.pe ?? null,
            pb: q.pb ?? null,
            marketCap: q.totalMarketCap ?? null,
            high52w: q.high52w ?? null,
            low52w: q.low52w ?? null,
            time: q.time || '',
            source: String(q.source ?? ''),
          };
        }
      })
    );
  }

  if (fundMap.size > 0) {
    tasks.push(
      stockSDK.quotes.fund(Array.from(fundMap.keys())).then((quotes) => {
        for (const q of quotes) {
          const clean = stripPrefix(q.code);
          const matched = fundMap.get(clean);
          const sym = matched?.symbol ?? clean;
          const key = normalizeSymbolKey(sym);
          const prevNav = q.nav - q.change;
          const pct = prevNav > 0 ? (q.change / prevNav) * 100 : 0;
          result[key] = {
            symbol: sym,
            code: clean,
            name: q.name || matched?.name || clean,
            market: 'FUND',
            assetType: 'fund',
            currency: 'CNY',
            price: q.nav,
            prevClose: prevNav > 0 ? prevNav : q.nav,
            open: q.nav,
            high: q.nav,
            low: q.nav,
            change: q.change,
            changePercent: pct,
            volume: 0,
            amount: 0,
            turnoverRate: null,
            pe: null,
            pb: null,
            marketCap: null,
            high52w: null,
            low52w: null,
            time: q.navDate || '',
            navDate: q.navDate,
            accNav: q.accNav,
            source: String(q.source ?? ''),
          };
        }
      })
    );
  }

  await Promise.allSettled(tasks);
  return result;
}

/**
 * Fetches live quotes for the top market index ribbon (A-share / HK / US indices).
 */
export async function fetchIndexQuotes(indices: IndexConfig[]): Promise<LiveQuote[]> {
  const pseudoItems: WatchlistItem[] = indices.map((idx, i) => ({
    symbol: idx.symbol,
    code: stripPrefix(idx.symbol),
    name: idx.name,
    market: idx.market,
    assetType: 'index',
    currency: idx.market === 'HK' ? 'HKD' : idx.market === 'US' ? 'USD' : 'CNY',
    group: '',
    note: '',
    order: i,
    addedAt: '',
  }));

  const map = await fetchWatchlistQuotes(pseudoItems);
  return indices.map((idx) => {
    const q = map[normalizeSymbolKey(idx.symbol)];
    if (q) {
      return { ...q, name: idx.name || q.name };
    }
    return {
      symbol: idx.symbol,
      code: stripPrefix(idx.symbol),
      name: idx.name,
      market: idx.market,
      assetType: 'index',
      currency: idx.market === 'HK' ? 'HKD' : idx.market === 'US' ? 'USD' : 'CNY',
      price: 0,
      prevClose: 0,
      open: 0,
      high: 0,
      low: 0,
      change: 0,
      changePercent: 0,
      volume: 0,
      amount: 0,
      turnoverRate: null,
      pe: null,
      pb: null,
      marketCap: null,
      high52w: null,
      low52w: null,
      time: '',
    };
  });
}

/**
 * Fuzzy search across CN / HK / US / ETF / Funds via stock-sdk.
 */
export async function searchSecurities(keyword: string): Promise<SearchSuggestion[]> {
  const q = keyword.trim();
  if (!q) return [];
  const raw = await stockSDK.search(q);
  const out: SearchSuggestion[] = [];
  const seen = new Set<string>();

  for (const item of raw) {
    const mktLower = (item.market || '').toLowerCase();
    const cat = (item.category || '').toLowerCase();
    const rawType = (item.type || '').toUpperCase();

    let market: Market = 'CN';
    let assetType: AssetType = 'stock';
    let currency: Currency = 'CNY';
    let symbol = item.code;

    if (mktLower === 'hk') {
      market = 'HK';
      currency = 'HKD';
      const clean = stripPrefix(item.code);
      symbol = `hk${clean}`;
      if (cat === 'index' || rawType.includes('ZS')) assetType = 'index';
    } else if (mktLower === 'us') {
      market = 'US';
      currency = 'USD';
      const clean = stripPrefix(item.code).toUpperCase();
      symbol = `us${clean}`;
      if (cat === 'index') assetType = 'index';
    } else if (cat === 'fund' || rawType === 'JJ' || mktLower === 'jj') {
      market = 'FUND';
      assetType = 'fund';
      currency = 'CNY';
      symbol = stripPrefix(item.code);
    } else {
      market = 'CN';
      currency = 'CNY';
      symbol = toSDKCNCode(item.code);
      if (cat === 'etf' || rawType.includes('ETF') || rawType === 'LOF' || /^(51|56|58|15|16)/.test(stripPrefix(item.code))) {
        assetType = 'etf';
      } else if (cat === 'index' || rawType === 'ZS') {
        assetType = 'index';
      }
    }

    const dedupeKey = normalizeSymbolKey(symbol);
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    out.push({
      symbol,
      code: stripPrefix(symbol),
      name: item.name,
      market,
      assetType,
      currency,
      rawType: item.type || item.category || market,
    });
  }

  return out.slice(0, 20);
}

/**
 * Fetches intraday timeline points (used both for sparklines and the detail chart).
 */
export async function fetchIntradayTimeline(symbol: string, market: Market): Promise<TimelinePoint[]> {
  try {
    if (market === 'CN') {
      const resp = await stockSDK.quotes.timeline(toSDKCNCode(symbol));
      return (resp.data || [])
        .filter((d) => Number.isFinite(d.price) && d.price > 0)
        .map((d) => ({
          time: d.time,
          price: d.price,
          avgPrice: d.avgPrice ?? null,
          volume: d.volume ?? 0,
        }));
    }
    if (market === 'HK') {
      const list = await stockSDK.kline.hkMinute(toSDKHKCode(symbol), { period: '1', ndays: 1 });
      return list
        .filter((d) => d.close !== null && d.close > 0)
        .map((d) => ({
          time: d.time.slice(-5),
          price: d.close as number,
          avgPrice: 'avgPrice' in d ? (d.avgPrice ?? null) : null,
          volume: d.volume ?? 0,
        }));
    }
    if (market === 'US') {
      const list = await stockSDK.kline.usMinute(toSDKUSCode(symbol), { period: '1', ndays: 1 });
      return list
        .filter((d) => d.close !== null && d.close > 0)
        .map((d) => ({
          time: d.time.slice(-5),
          price: d.close as number,
          avgPrice: 'avgPrice' in d ? (d.avgPrice ?? null) : null,
          volume: d.volume ?? 0,
        }));
    }
    if (market === 'FUND') {
      const nav = await stockSDK.fund.navHistory(toSDKFundCode(symbol));
      const pts = (nav.items || []).slice(-60);
      return pts
        .filter((p) => p.nav !== null && Number.isFinite(p.nav) && p.nav > 0)
        .map((p) => ({
          time: p.date,
          price: p.nav as number,
          avgPrice: null,
          volume: 0,
        }));
    }
  } catch {
    return [];
  }
  return [];
}

/**
 * Fetches K-line candles with MA5/MA10/MA20, MACD, RSI indicators via stock-sdk.
 */
export async function fetchKlineData(
  symbol: string,
  market: Market,
  period: 'daily' | 'weekly' | 'monthly' = 'daily'
): Promise<KlinePoint[]> {
  try {
    if (market === 'FUND') {
      const nav = await stockSDK.fund.navHistory(toSDKFundCode(symbol));
      const slice = (nav.items || []).filter((p) => p.nav !== null && p.nav > 0).slice(-90);
      return slice.map((p, idx) => {
        const cur = p.nav as number;
        const prev = idx > 0 ? (slice[idx - 1].nav as number) : cur;
        return {
          date: p.date,
          open: prev,
          close: cur,
          high: Math.max(prev, cur),
          low: Math.min(prev, cur),
          volume: 0,
          changePercent: p.dailyReturn ?? (prev > 0 ? ((cur - prev) / prev) * 100 : 0),
        };
      });
    }

    const sdkMarket = market === 'HK' ? 'HK' : market === 'US' ? 'US' : 'A';
    const sdkSymbol =
      market === 'HK' ? toSDKHKCode(symbol) : market === 'US' ? toSDKUSCode(symbol) : toSDKCNCode(symbol);

    const startDate = computeStartDate(period);
    const bars = await stockSDK.kline.withIndicators(sdkSymbol, {
      market: sdkMarket,
      period,
      adjust: 'qfq',
      startDate,
      indicators: {
        ma: { periods: [5, 10, 20] },
        macd: true,
        rsi: { periods: [6, 12] },
      },
    });

    return bars
      .filter((b) => b.close !== null && b.open !== null && b.high !== null && b.low !== null)
      .slice(-90)
      .map((b) => {
        const ind = b as unknown as Record<string, any>;
        return {
          date: b.date,
          open: b.open as number,
          close: b.close as number,
          high: b.high as number,
          low: b.low as number,
          volume: b.volume ?? 0,
          changePercent: b.changePercent ?? null,
          ma5: ind.ma?.ma5 ?? null,
          ma10: ind.ma?.ma10 ?? null,
          ma20: ind.ma?.ma20 ?? null,
          macdDif: ind.macd?.dif ?? null,
          macdDea: ind.macd?.dea ?? null,
          macdBar: ind.macd?.macd ?? null,
          rsi6: ind.rsi?.rsi6 ?? null,
          rsi12: ind.rsi?.rsi12 ?? null,
        };
      });
  } catch {
    return [];
  }
}

/**
 * Fetches complete detail bundle (timeline + daily K-line w/ indicators + signals + CN fund flow).
 */
export async function fetchStockDetailBundle(
  symbol: string,
  market: Market,
  klinePeriod: 'daily' | 'weekly' | 'monthly' = 'daily'
): Promise<StockDetailData> {
  const [timelineRes, klineRes, signalsRes, flowRes] = await Promise.allSettled([
    fetchIntradayTimeline(symbol, market),
    fetchKlineData(symbol, market, klinePeriod),
    market !== 'FUND'
      ? stockSDK.kline.signals(
          market === 'HK' ? toSDKHKCode(symbol) : market === 'US' ? toSDKUSCode(symbol) : toSDKCNCode(symbol),
          {
            market: market === 'HK' ? 'HK' : market === 'US' ? 'US' : 'A',
            period: 'daily',
            startDate: computeStartDate('daily'),
          }
        )
      : Promise.resolve([]),
    market === 'CN' ? stockSDK.quotes.fundFlow([toSDKCNCode(symbol)]) : Promise.resolve([]),
  ]);

  const timeline = timelineRes.status === 'fulfilled' ? timelineRes.value : [];
  const kline = klineRes.status === 'fulfilled' ? klineRes.value : [];

  const signals: StockSignalBadge[] =
    signalsRes.status === 'fulfilled'
      ? (signalsRes.value || []).slice(-6).map((sig: any) => ({
          type: String(sig.type || sig.signal || ''),
          direction: sig.direction === 'bullish' || sig.direction === 'bearish' ? sig.direction : 'neutral',
          date: String(sig.date || ''),
          description: String(sig.description || sig.label || sig.type || ''),
        }))
      : [];

  let fundFlowSummary: StockDetailData['fundFlowSummary'] = null;
  if (flowRes.status === 'fulfilled' && flowRes.value && flowRes.value.length > 0) {
    const f = flowRes.value[0];
    fundFlowSummary = {
      mainNet: f.mainNet,
      mainNetRatio: f.mainNetRatio,
      retailNet: f.retailNet,
      date: f.date,
    };
  }

  return { timeline, kline, signals, fundFlowSummary };
}

function computeStartDate(period: 'daily' | 'weekly' | 'monthly'): string {
  const d = new Date();
  if (period === 'daily') d.setDate(d.getDate() - 160);
  else if (period === 'weekly') d.setFullYear(d.getFullYear() - 2);
  else d.setFullYear(d.getFullYear() - 6);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}${mm}${dd}`;
}
