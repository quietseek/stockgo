import {
  StockSDK,
  calcBOLL,
  calcKDJ,
  calcMA,
  calcMACD,
  calcRSI,
} from 'stock-sdk';
import type {
  AdjustMode,
  AssetType,
  ChartMode,
  ChipSnapshot,
  Currency,
  DailyFundFlowPoint,
  DividendRecord,
  FundProfileSummary,
  IndexConfig,
  KlinePoint,
  LargeOrderInfo,
  LiveQuote,
  Market,
  MarketStatusKind,
  StockAnomalyItem,
  StockDailyHeatPoint,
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

export interface StockDetailExtras {
  signals: StockSignalBadge[];
  fundFlowSummary: {
    mainNet: number;
    mainNetRatio: number;
    retailNet: number;
    date: string;
  } | null;
  fundFlowDaily: DailyFundFlowPoint[];
  largeOrder: LargeOrderInfo | null;
  chip: ChipSnapshot | null;
  anomalies: StockAnomalyItem[];
  dividends: DividendRecord[];
  fundProfile: FundProfileSummary | null;
  dailyHeatmap: StockDailyHeatPoint[];
  marketStatus: MarketStatusKind;
}

export interface StockDetailData extends StockDetailExtras {
  timeline: TimelinePoint[];
  kline: KlinePoint[];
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

function stripFundPrefix(sym: string): string {
  return sym.trim().replace(/^(jj|sh|sz|bj)/i, '');
}

function toSDKFundCode(symbol: string): string {
  return stripFundPrefix(symbol);
}

/**
 * Converts Tencent's `v_jj` fund quote fields into consistent NAV metrics.
 * `stock-sdk`'s `FundQuote.change` parses Tencent field `t[7]`, which is the
 * daily percentage change (e.g. `-0.6527` means `-0.6527%`), NOT the absolute
 * NAV delta in CNY.
 */
export function computeFundQuoteMetrics(
  nav: number,
  rawChangePercent: number
): { prevClose: number; change: number; changePercent: number } {
  const safeNav = Number.isFinite(nav) && nav > 0 ? nav : 0;
  const pct = Number.isFinite(rawChangePercent) ? rawChangePercent : 0;
  if (safeNav <= 0) {
    return { prevClose: 0, change: 0, changePercent: pct };
  }
  const denom = 1 + pct / 100;
  if (denom <= 0) {
    return { prevClose: safeNav, change: 0, changePercent: pct };
  }
  const prevClose = safeNav / denom;
  const change = safeNav - prevClose;
  return { prevClose, change, changePercent: pct };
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
            pe: q.peDynamic ?? q.peStatic ?? q.pe ?? null,
            peStatic: q.peStatic ?? null,
            peDynamic: q.peDynamic ?? null,
            pb: q.pb ?? null,
            marketCap: q.totalMarketCap ?? null,
            circulatingMarketCap: q.circulatingMarketCap ?? null,
            high52w: q.high52w ?? null,
            low52w: q.low52w ?? null,
            limitUp: q.limitUp ?? null,
            limitDown: q.limitDown ?? null,
            volumeRatio: q.volumeRatio ?? null,
            amplitude: q.amplitude ?? null,
            avgPrice: q.avgPrice ?? null,
            outerVolume: Number.isFinite(q.outerVolume) ? q.outerVolume : null,
            innerVolume: Number.isFinite(q.innerVolume) ? q.innerVolume : null,
            bid: Array.isArray(q.bid) ? q.bid.filter((l) => l.price > 0) : undefined,
            ask: Array.isArray(q.ask) ? q.ask.filter((l) => l.price > 0) : undefined,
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
            circulatingMarketCap: q.circulatingMarketCap ?? null,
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
            amplitude: q.amplitude ?? null,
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
          const clean = stripFundPrefix(q.code);
          const matched = fundMap.get(clean);
          const sym = matched?.symbol ?? clean;
          const key = normalizeSymbolKey(sym);
          const { prevClose, change, changePercent } = computeFundQuoteMetrics(q.nav, q.change);
          result[key] = {
            symbol: sym,
            code: clean,
            name: q.name || matched?.name || clean,
            market: 'FUND',
            assetType: 'fund',
            currency: 'CNY',
            price: q.nav,
            prevClose,
            open: q.nav,
            high: q.nav,
            low: q.nav,
            change,
            changePercent,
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

    const isExchangeCN = mktLower === 'sh' || mktLower === 'sz' || mktLower === 'bj';
    const isOffExchangeFund =
      mktLower === 'jj' || rawType === 'JJ' || (!isExchangeCN && cat === 'fund');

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
    } else if (isOffExchangeFund) {
      market = 'FUND';
      assetType = 'fund';
      currency = 'CNY';
      symbol = stripFundPrefix(item.code);
    } else {
      market = 'CN';
      currency = 'CNY';
      symbol = toSDKCNCode(item.code);
      if (cat === 'etf' || cat === 'fund' || rawType.includes('ETF') || rawType === 'LOF' || /^(51|56|58|15|16)/.test(stripPrefix(item.code))) {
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

const SIGNAL_META: Record<
  string,
  { label: string; direction: 'bullish' | 'bearish' | 'neutral' }
> = {
  ma_golden_cross: { label: 'MA 金叉', direction: 'bullish' },
  ma_death_cross: { label: 'MA 死叉', direction: 'bearish' },
  macd_golden_cross: { label: 'MACD 金叉', direction: 'bullish' },
  macd_death_cross: { label: 'MACD 死叉', direction: 'bearish' },
  kdj_golden_cross: { label: 'KDJ 金叉', direction: 'bullish' },
  kdj_death_cross: { label: 'KDJ 死叉', direction: 'bearish' },
  kdj_overbought: { label: 'KDJ 超买', direction: 'bearish' },
  kdj_oversold: { label: 'KDJ 超卖', direction: 'bullish' },
  rsi_overbought: { label: 'RSI 超买', direction: 'bearish' },
  rsi_oversold: { label: 'RSI 超卖', direction: 'bullish' },
  boll_break_upper: { label: '突破布林上轨', direction: 'bullish' },
  boll_break_lower: { label: '跌破布林下轨', direction: 'bearish' },
  sar_reversal_up: { label: 'SAR 翻多', direction: 'bullish' },
  sar_reversal_down: { label: 'SAR 翻空', direction: 'bearish' },
};

function enrichIndicatorsLocally(rawBars: KlinePoint[]): KlinePoint[] {
  if (rawBars.length === 0) return [];
  const closes = rawBars.map((b) => b.close);
  const ohlcv = rawBars.map((b) => ({
    open: b.open,
    high: b.high,
    low: b.low,
    close: b.close,
    volume: b.volume,
  }));
  const ma = calcMA(closes, { periods: [5, 10, 20, 60] });
  const boll = calcBOLL(closes, { period: 20, stdDev: 2 });
  const macd = calcMACD(closes);
  const kdj = calcKDJ(ohlcv);
  const rsi = calcRSI(closes, { periods: [6, 12, 24] });

  return rawBars.map((b, i) => ({
    ...b,
    ma5: ma[i]?.ma5 ?? null,
    ma10: ma[i]?.ma10 ?? null,
    ma20: ma[i]?.ma20 ?? null,
    ma60: ma[i]?.ma60 ?? null,
    bollUpper: boll[i]?.upper ?? null,
    bollMid: boll[i]?.mid ?? null,
    bollLower: boll[i]?.lower ?? null,
    macdDif: macd[i]?.dif ?? null,
    macdDea: macd[i]?.dea ?? null,
    macdBar: macd[i]?.macd ?? null,
    kdjK: kdj[i]?.k ?? null,
    kdjD: kdj[i]?.d ?? null,
    kdjJ: kdj[i]?.j ?? null,
    rsi6: rsi[i]?.rsi6 ?? null,
    rsi12: rsi[i]?.rsi12 ?? null,
    rsi24: rsi[i]?.rsi24 ?? null,
  }));
}

/**
 * Fetches K-line candles (minute / daily / weekly / monthly) with MA, BOLL, MACD, KDJ, RSI indicators via stock-sdk.
 */
export async function fetchKlineData(
  symbol: string,
  market: Market,
  mode: Exclude<ChartMode, 'timeline'> = 'daily',
  adjust: AdjustMode = 'qfq'
): Promise<KlinePoint[]> {
  try {
    if (market === 'FUND') {
      const nav = await stockSDK.fund.navHistory(toSDKFundCode(symbol));
      const slice = (nav.items || []).filter((p) => p.nav !== null && p.nav > 0).slice(-140);
      const raw: KlinePoint[] = slice.map((p, idx) => {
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
      return enrichIndicatorsLocally(raw);
    }

    // Minute K-line (5m / 15m / 60m)
    if (mode === '5m' || mode === '15m' || mode === '60m') {
      const minPeriod = mode === '5m' ? '5' : mode === '15m' ? '15' : '60';
      const rawList =
        market === 'HK'
          ? await stockSDK.kline.hkMinute(toSDKHKCode(symbol), { period: minPeriod, adjust })
          : market === 'US'
            ? await stockSDK.kline.usMinute(toSDKUSCode(symbol), { period: minPeriod, adjust })
            : await stockSDK.kline.cnMinute(toSDKCNCode(symbol), { period: minPeriod, adjust });

      const valid: KlinePoint[] = rawList
        .filter((b) => b.close !== null && b.open !== null && b.high !== null && b.low !== null)
        .map((b) => {
          const rec = b as unknown as Record<string, any>;
          return {
            date: String(b.time || ''),
            open: b.open as number,
            close: b.close as number,
            high: b.high as number,
            low: b.low as number,
            volume: b.volume ?? 0,
            amount: rec.amount ?? null,
            turnoverRate: rec.turnoverRate ?? null,
            changePercent: rec.changePercent ?? null,
          };
        });

      const enriched = enrichIndicatorsLocally(valid);
      return enriched.slice(-160);
    }

    const sdkMarket = market === 'HK' ? 'HK' : market === 'US' ? 'US' : 'A';
    const sdkSymbol =
      market === 'HK' ? toSDKHKCode(symbol) : market === 'US' ? toSDKUSCode(symbol) : toSDKCNCode(symbol);

    const startDate = computeStartDate(mode);
    const bars = await stockSDK.kline.withIndicators(sdkSymbol, {
      market: sdkMarket,
      period: mode,
      adjust,
      startDate,
      indicators: {
        ma: { periods: [5, 10, 20, 60] },
        boll: true,
        macd: true,
        kdj: true,
        rsi: { periods: [6, 12, 24] },
      },
    });

    return bars
      .filter((b) => b.close !== null && b.open !== null && b.high !== null && b.low !== null)
      .slice(-160)
      .map((b) => {
        const ind = b as unknown as Record<string, any>;
        return {
          date: b.date,
          open: b.open as number,
          close: b.close as number,
          high: b.high as number,
          low: b.low as number,
          volume: b.volume ?? 0,
          amount: b.amount ?? null,
          turnoverRate: b.turnoverRate ?? null,
          changePercent: b.changePercent ?? null,
          ma5: ind.ma?.ma5 ?? null,
          ma10: ind.ma?.ma10 ?? null,
          ma20: ind.ma?.ma20 ?? null,
          ma60: ind.ma?.ma60 ?? null,
          bollUpper: ind.boll?.upper ?? null,
          bollMid: ind.boll?.mid ?? null,
          bollLower: ind.boll?.lower ?? null,
          macdDif: ind.macd?.dif ?? null,
          macdDea: ind.macd?.dea ?? null,
          macdBar: ind.macd?.macd ?? null,
          kdjK: ind.kdj?.k ?? null,
          kdjD: ind.kdj?.d ?? null,
          kdjJ: ind.kdj?.j ?? null,
          rsi6: ind.rsi?.rsi6 ?? null,
          rsi12: ind.rsi?.rsi12 ?? null,
          rsi24: ind.rsi?.rsi24 ?? null,
        };
      });
  } catch {
    return [];
  }
}

/**
 * Fetches rich stock profile extras (signals, fund flow history, large orders, chip distribution,
 * intraday anomalies, dividend history, fund profile) once per selected stock.
 */
export async function fetchStockExtras(
  symbol: string,
  market: Market
): Promise<StockDetailExtras> {
  const sdkMarket = market === 'HK' ? 'HK' : market === 'US' ? 'US' : 'A';
  const sdkSymbol =
    market === 'HK'
      ? toSDKHKCode(symbol)
      : market === 'US'
        ? toSDKUSCode(symbol)
        : market === 'FUND'
          ? toSDKFundCode(symbol)
          : toSDKCNCode(symbol);

  const marketStatus: MarketStatusKind =
    market === 'FUND' ? 'closed' : stockSDK.calendar.marketStatus(sdkMarket);

  if (market === 'FUND') {
    const [profileRes, navRes] = await Promise.allSettled([
      stockSDK.fund.profile(sdkSymbol),
      stockSDK.fund.navHistory(sdkSymbol),
    ]);
    let fundProfile: FundProfileSummary | null = null;
    if (profileRes.status === 'fulfilled' && profileRes.value) {
      const p = profileRes.value;
      const latestAlloc = p.assetAllocation?.[0] ?? null;
      fundProfile = {
        rate: p.rate,
        minSubscription: p.minSubscription,
        managers: (p.managers || []).slice(0, 3).map((m) => ({
          name: m.name,
          workTime: m.workTime,
          star: m.star,
        })),
        allocation: latestAlloc
          ? {
              date: latestAlloc.date,
              stockRatio: latestAlloc.stockRatio,
              bondRatio: latestAlloc.bondRatio,
              cashRatio: latestAlloc.cashRatio,
              otherRatio: latestAlloc.otherRatio,
              netAsset: latestAlloc.netAsset,
            }
          : null,
        stageReturns: {
          oneMonth: p.stageReturns?.oneMonth ?? null,
          threeMonth: p.stageReturns?.threeMonth ?? null,
          sixMonth: p.stageReturns?.sixMonth ?? null,
          oneYear: p.stageReturns?.oneYear ?? null,
        },
        topHoldings: (p.holdings || []).slice(0, 10),
      };
    }
    const dailyHeatmap: StockDailyHeatPoint[] = [];
    if (navRes.status === 'fulfilled' && navRes.value?.items) {
      const valid = navRes.value.items.filter((x) => x.nav != null && x.nav > 0).slice(-200);
      for (let i = 0; i < valid.length; i++) {
        const cur = valid[i];
        const prev = i > 0 ? (valid[i - 1].nav as number) : (cur.nav as number);
        const pct =
          cur.dailyReturn != null
            ? cur.dailyReturn
            : prev > 0
              ? (((cur.nav as number) - prev) / prev) * 100
              : 0;
        dailyHeatmap.push({
          date: cur.date.slice(0, 10),
          close: cur.nav as number,
          changePercent: pct,
          amount: 0,
          turnoverRate: null,
        });
      }
    }
    return {
      signals: [],
      fundFlowSummary: null,
      fundFlowDaily: [],
      largeOrder: null,
      chip: null,
      anomalies: [],
      dividends: [],
      fundProfile,
      dailyHeatmap,
      marketStatus,
    };
  }

  const cnCode = market === 'CN' ? toSDKCNCode(symbol) : '';
  const heatStart = (() => {
    const d = new Date();
    d.setDate(d.getDate() - 285);
    return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  })();

  const [
    signalsRes,
    flowRes,
    flowDailyRes,
    largeOrderRes,
    chipRes,
    anomaliesRes,
    dividendsRes,
    heatKlineRes,
  ] = await Promise.allSettled([
    stockSDK.kline.signals(sdkSymbol, {
      market: sdkMarket,
      period: 'daily',
      startDate: computeStartDate('daily'),
    }),
    market === 'CN' ? stockSDK.quotes.fundFlow([cnCode]) : Promise.resolve([]),
    market === 'CN' ? stockSDK.fundFlow.individual(cnCode) : Promise.resolve([]),
    market === 'CN' ? stockSDK.quotes.largeOrder([cnCode]) : Promise.resolve([]),
    market === 'CN'
      ? stockSDK.chips.cn(cnCode, { days: 1, includeHistogram: 'last' })
      : market === 'HK'
        ? stockSDK.chips.hk(sdkSymbol, { days: 1, includeHistogram: 'last' })
        : stockSDK.chips.us(sdkSymbol, { days: 1, includeHistogram: 'last' }),
    market === 'CN' ? stockSDK.marketEvent.individualChanges(cnCode) : Promise.resolve([]),
    stockSDK.reference.dividendDetail(sdkSymbol),
    market === 'CN'
      ? stockSDK.kline.cn(cnCode, { period: 'daily', adjust: 'qfq', startDate: heatStart })
      : market === 'HK'
        ? stockSDK.kline.hk(sdkSymbol, { period: 'daily', adjust: 'qfq', startDate: heatStart })
        : stockSDK.kline.us(sdkSymbol, { period: 'daily', adjust: 'qfq', startDate: heatStart }),
  ]);

  const signals: StockSignalBadge[] =
    signalsRes.status === 'fulfilled'
      ? (signalsRes.value || []).slice(-10).map((sig) => {
          const meta = SIGNAL_META[sig.type] || {
            label: sig.type,
            direction: 'neutral' as const,
          };
          return {
            type: sig.type,
            direction: meta.direction,
            date: String(sig.date || ''),
            close: sig.close ?? null,
            description: meta.label,
          };
        })
      : [];

  let fundFlowSummary: StockDetailExtras['fundFlowSummary'] = null;
  if (flowRes.status === 'fulfilled' && flowRes.value && flowRes.value.length > 0) {
    const f = flowRes.value[0];
    fundFlowSummary = {
      mainNet: f.mainNet,
      mainNetRatio: f.mainNetRatio,
      retailNet: f.retailNet,
      date: f.date,
    };
  }

  const fundFlowDaily: DailyFundFlowPoint[] =
    flowDailyRes.status === 'fulfilled'
      ? (flowDailyRes.value || []).slice(-15).map((d) => ({
          date: d.date,
          close: d.close,
          changePercent: d.changePercent,
          mainNetInflow: d.mainNetInflow,
          mainNetInflowPercent: d.mainNetInflowPercent,
          superLargeNetInflow: d.superLargeNetInflow,
          superLargeNetInflowPercent: d.superLargeNetInflowPercent,
          largeNetInflow: d.largeNetInflow,
          largeNetInflowPercent: d.largeNetInflowPercent,
          mediumNetInflow: d.mediumNetInflow,
          mediumNetInflowPercent: d.mediumNetInflowPercent,
          smallNetInflow: d.smallNetInflow,
          smallNetInflowPercent: d.smallNetInflowPercent,
        }))
      : [];

  let largeOrder: LargeOrderInfo | null = null;
  if (largeOrderRes.status === 'fulfilled' && largeOrderRes.value && largeOrderRes.value.length > 0) {
    const lo = largeOrderRes.value[0];
    if (
      lo.buyLargeRatio + lo.buySmallRatio + lo.sellLargeRatio + lo.sellSmallRatio > 0
    ) {
      largeOrder = {
        buyLargeRatio: lo.buyLargeRatio,
        buySmallRatio: lo.buySmallRatio,
        sellLargeRatio: lo.sellLargeRatio,
        sellSmallRatio: lo.sellSmallRatio,
      };
    }
  }

  let chip: ChipSnapshot | null = null;
  if (chipRes.status === 'fulfilled' && chipRes.value && chipRes.value.length > 0) {
    const lastChip = chipRes.value[chipRes.value.length - 1];
    if (lastChip && (lastChip.profitRatio != null || lastChip.avgCost != null)) {
      chip = {
        date: lastChip.date,
        profitRatio: lastChip.profitRatio,
        avgCost: lastChip.avgCost,
        cost90Low: lastChip.cost90Low,
        cost90High: lastChip.cost90High,
        concentration90: lastChip.concentration90,
        cost70Low: lastChip.cost70Low,
        cost70High: lastChip.cost70High,
        concentration70: lastChip.concentration70,
        histogram: lastChip.histogram,
      };
    }
  }

  const anomalies: StockAnomalyItem[] =
    anomaliesRes.status === 'fulfilled'
      ? (anomaliesRes.value || []).slice(-12).reverse().map((a) => ({
          time: a.time,
          type: String(a.changeType),
          label: a.changeTypeLabel || String(a.changeType),
          price: a.price,
          changePercent: a.changePercent,
          info: a.info || '',
        }))
      : [];

  const dividends: DividendRecord[] =
    dividendsRes.status === 'fulfilled'
      ? (dividendsRes.value || [])
          .filter((d) => d.dividendDesc || d.dividendPerShare != null || d.dividendPretax != null)
          .slice(0, 6)
          .map((d) => ({
            reportDate: d.reportDate || d.planNoticeDate || '',
            dividendDesc:
              d.dividendDesc ||
              (d.dividendPerShare != null
                ? `姣忚偂娲?${d.dividendPerShare} ${d.currency || ''}`.trim()
                : ''),
            dividendYield: d.dividendYield,
            exDividendDate: d.exDividendDate || '',
            assignProgress: d.assignProgress || '',
          }))
      : [];

  const dailyHeatmap: StockDailyHeatPoint[] = [];
  if (heatKlineRes.status === 'fulfilled' && heatKlineRes.value) {
    const valid = heatKlineRes.value.filter((b) => b.close != null && b.close > 0);
    for (let i = 0; i < valid.length; i++) {
      const b = valid[i];
      const prevClose = i > 0 ? (valid[i - 1].close as number) : (b.open ?? (b.close as number));
      const pct =
        b.changePercent != null
          ? b.changePercent
          : prevClose > 0
            ? (((b.close as number) - prevClose) / prevClose) * 100
            : 0;
      dailyHeatmap.push({
        date: b.date.slice(0, 10),
        close: b.close as number,
        changePercent: pct,
        amount: b.amount ?? 0,
        turnoverRate: b.turnoverRate ?? null,
      });
    }
  }

  return {
    signals,
    fundFlowSummary,
    fundFlowDaily,
    largeOrder,
    chip,
    anomalies,
    dividends,
    fundProfile: null,
    dailyHeatmap,
    marketStatus,
  };
}

/**
 * Fetches complete detail bundle (timeline + K-line w/ indicators + extras).
 */
export async function fetchStockDetailBundle(
  symbol: string,
  market: Market,
  chartMode: ChartMode = 'daily',
  adjust: AdjustMode = 'qfq'
): Promise<StockDetailData> {
  const klineMode: Exclude<ChartMode, 'timeline'> =
    chartMode === 'timeline' ? 'daily' : chartMode;

  const [timelineRes, klineRes, extrasRes] = await Promise.allSettled([
    fetchIntradayTimeline(symbol, market),
    fetchKlineData(symbol, market, klineMode, adjust),
    fetchStockExtras(symbol, market),
  ]);

  const timeline = timelineRes.status === 'fulfilled' ? timelineRes.value : [];
  const kline = klineRes.status === 'fulfilled' ? klineRes.value : [];
  const extras: StockDetailExtras =
    extrasRes.status === 'fulfilled'
      ? extrasRes.value
      : {
          signals: [],
          fundFlowSummary: null,
          fundFlowDaily: [],
          largeOrder: null,
          chip: null,
          anomalies: [],
          dividends: [],
          fundProfile: null,
          dailyHeatmap: [],
          marketStatus: 'closed',
        };

  return { timeline, kline, ...extras };
}

function computeStartDate(period: 'daily' | 'weekly' | 'monthly'): string {
  const d = new Date();
  if (period === 'daily') d.setDate(d.getDate() - 260);
  else if (period === 'weekly') d.setFullYear(d.getFullYear() - 3);
  else d.setFullYear(d.getFullYear() - 8);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}${mm}${dd}`;
}
