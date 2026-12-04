import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Edit2, Plus, Sparkles, Trash2 } from 'lucide-react';
import { isMobilePlatform } from '../services/wailsBridge';
import type {
  AdjustMode,
  ChartMode,
  ChipSnapshot,
  DailyFundFlowPoint,
  FundProfileSummary,
  LargeOrderInfo,
  LiveQuote,
  MarketStatusKind,
  PositionMetrics,
  StockDailyHeatPoint,
  StockThesis,
  Transaction,
  WatchlistItem,
} from '../types/domain';
import type { StockDetailData } from '../services/marketService';
import {
  formatCompactNumber,
  formatMoney,
  formatPercent,
  formatPrice,
  formatShares,
  marketLabel,
  trendClass,
} from '../utils/format';
import { StockChart, type MainOverlayMode, type SubIndicatorMode } from './StockChart';
import { SegmentedControl } from './ui/SegmentedControl';

interface StockDetailPanelProps {
  item: WatchlistItem | null;
  quote?: LiveQuote;
  position?: PositionMetrics;
  transactions: Transaction[];
  detail: StockDetailData | null;
  detailLoading: boolean;
  chartMode: ChartMode;
  adjustMode: AdjustMode;
  hideAmounts: boolean;
  onChangeChartMode: (mode: ChartMode) => void;
  onChangeAdjustMode: (mode: AdjustMode) => void;
  onAddTransaction: (item: WatchlistItem) => void;
  onEditTransaction: (tx: Transaction) => void;
  onDeleteTransaction: (id: string) => void;
  onDiagnoseAI: (item: WatchlistItem) => void;
  onUpdateThesis?: (item: WatchlistItem, thesis: StockThesis) => Promise<void> | void;
  onReviewThesisAI?: (item: WatchlistItem) => void;
  onClearPriceLevels?: (item: WatchlistItem) => Promise<void> | void;
  onExplainCardAI?: (item: WatchlistItem, cardTitle: string, snapshotText: string) => void;
}

const TX_TYPE_LABELS: Record<Transaction['type'], string> = {
  buy: '买入',
  sell: '卖出',
  dividend: '分红',
  fee: '费用',
};

const MARKET_STATUS_META: Record<MarketStatusKind, { label: string; live: boolean }> = {
  open: { label: '交易中', live: true },
  pre_market: { label: '盘前竞价', live: true },
  lunch_break: { label: '午间休市', live: false },
  after_hours: { label: '盘后', live: false },
  closed: { label: '已休市', live: false },
};

/** 5-Level Order Book + Inner/Outer + Large Order Breakdown (CN A-share) */
const OrderBookPanel: React.FC<{
  quote: LiveQuote;
  assetType: string;
  largeOrder: LargeOrderInfo | null;
  onExplainAI?: () => void;
}> = ({ quote, assetType, largeOrder, onExplainAI }) => {
  const asks = (quote.ask || []).slice(0, 5);
  const bids = (quote.bid || []).slice(0, 5);
  const asksReversed = [...asks].reverse();

  const maxVol = Math.max(
    1,
    ...asks.map((a) => a.volume || 0),
    ...bids.map((b) => b.volume || 0)
  );
  const totalBidVol = bids.reduce((s, b) => s + (b.volume || 0), 0);
  const totalAskVol = asks.reduce((s, a) => s + (a.volume || 0), 0);
  const totalBook = totalBidVol + totalAskVol;
  const weiBi = totalBook > 0 ? ((totalBidVol - totalAskVol) / totalBook) * 100 : 0;
  const weiCha = totalBidVol - totalAskVol;

  const outerVol = quote.outerVolume ?? 0;
  const innerVol = quote.innerVolume ?? 0;
  const totalIO = outerVol + innerVol;
  const outerPct = totalIO > 0 ? (outerVol / totalIO) * 100 : 50;

  return (
    <div className="mg-depth-card">
      <div className="mg-depth-head">
        <span className="mg-card-title">五档盘口</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {totalBook > 0 && (
            <span className={`num mg-depth-weibi ${trendClass(weiBi)}`}>
              委比 {weiBi >= 0 ? '+' : ''}
              {weiBi.toFixed(1)}%
            </span>
          )}
          {onExplainAI && (
            <button
              type="button"
              className="mg-icon-btn"
              style={{ width: 22, height: 22 }}
              title="AI 解读五档盘口与内外盘"
              onClick={onExplainAI}
            >
              <Sparkles size={11.5} />
            </button>
          )}
        </div>
      </div>

      {/* Ask 5 -> Ask 1 */}
      <div className="mg-ob-list">
        {asksReversed.map((lvl, idx) => {
          const rank = asks.length - idx;
          const barW = Math.min(100, (lvl.volume / maxVol) * 100);
          return (
            <div key={`ask-${rank}`} className="mg-ob-row">
              <span className="mg-ob-bar is-ask" style={{ width: `${barW}%` }} />
              <span className="mg-ob-lvl">卖{rank}</span>
              <span className={`mg-ob-price num ${trendClass(lvl.price - quote.prevClose)}`}>
                {formatPrice(lvl.price, assetType)}
              </span>
              <span className="mg-ob-vol num">{formatCompactNumber(lvl.volume)}</span>
            </div>
          );
        })}
      </div>

      {/* Current Price Mid Divider */}
      <div className="mg-ob-mid num">
        <span className={trendClass(quote.change)}>
          现价 {formatPrice(quote.price, assetType)}
        </span>
        {quote.avgPrice != null && quote.avgPrice > 0 && (
          <span className="mg-leg-dim">均 {formatPrice(quote.avgPrice, assetType)}</span>
        )}
      </div>

      {/* Bid 1 -> Bid 5 */}
      <div className="mg-ob-list">
        {bids.map((lvl, idx) => {
          const rank = idx + 1;
          const barW = Math.min(100, (lvl.volume / maxVol) * 100);
          return (
            <div key={`bid-${rank}`} className="mg-ob-row">
              <span className="mg-ob-bar is-bid" style={{ width: `${barW}%` }} />
              <span className="mg-ob-lvl">买{rank}</span>
              <span className={`mg-ob-price num ${trendClass(lvl.price - quote.prevClose)}`}>
                {formatPrice(lvl.price, assetType)}
              </span>
              <span className="mg-ob-vol num">{formatCompactNumber(lvl.volume)}</span>
            </div>
          );
        })}
      </div>

      {/* Inner vs Outer Volume Bar */}
      {totalIO > 0 && (
        <div className="mg-io-block">
          <div className="mg-io-labels num">
            <span className="up">外盘 {formatCompactNumber(outerVol)}</span>
            <span className="mg-leg-dim">委差 {weiCha >= 0 ? '+' : ''}{formatCompactNumber(weiCha)}</span>
            <span className="down">内盘 {formatCompactNumber(innerVol)}</span>
          </div>
          <div className="mg-ratio-track">
            <div className="mg-ratio-up" style={{ width: `${outerPct}%` }} />
            <div className="mg-ratio-down" style={{ width: `${100 - outerPct}%` }} />
          </div>
        </div>
      )}

      {/* Panel Large Order Breakdown */}
      {largeOrder && (
        <div className="mg-io-block">
          <div className="mg-io-labels num">
            <span className="up">买大 {largeOrder.buyLargeRatio.toFixed(0)}%</span>
            <span className="mg-leg-dim">大单占比</span>
            <span className="down">卖大 {largeOrder.sellLargeRatio.toFixed(0)}%</span>
          </div>
          <div className="mg-ratio-track">
            <div className="mg-ratio-up" style={{ width: `${largeOrder.buyLargeRatio}%` }} />
            <div
              className="mg-ratio-up-soft"
              style={{ width: `${largeOrder.buySmallRatio}%` }}
            />
            <div
              className="mg-ratio-down-soft"
              style={{ width: `${largeOrder.sellSmallRatio}%` }}
            />
            <div className="mg-ratio-down" style={{ width: `${largeOrder.sellLargeRatio}%` }} />
          </div>
        </div>
      )}
    </div>
  );
};

/** Price Range & Position Gauge Side Panel (for HK / US / Index without 5-level book) */
const RangeGaugePanel: React.FC<{
  quote?: LiveQuote;
  assetType: string;
  chip: ChipSnapshot | null;
}> = ({ quote, assetType, chip }) => {
  const dayPct =
    quote && quote.high > quote.low
      ? Math.max(0, Math.min(100, ((quote.price - quote.low) / (quote.high - quote.low)) * 100))
      : 50;
  const has52w = quote?.high52w != null && quote?.low52w != null && quote.high52w > quote.low52w;
  const w52Pct =
    has52w && quote
      ? Math.max(
          0,
          Math.min(
            100,
            ((quote.price - (quote.low52w as number)) /
              ((quote.high52w as number) - (quote.low52w as number))) *
              100
          )
        )
      : 50;

  return (
    <div className="mg-depth-card">
      <div className="mg-depth-head">
        <span className="mg-card-title">区间定位与筹码</span>
      </div>

      {quote && quote.high > 0 && quote.low > 0 && (
        <div className="mg-gauge-block">
          <div className="mg-gauge-head">
            <span>今日振幅区间</span>
            <span className="num">{dayPct.toFixed(0)}% 分位</span>
          </div>
          <div className="mg-gauge-track">
            <div className="mg-gauge-fill" style={{ width: `${dayPct}%` }} />
            <span className="mg-gauge-dot" style={{ left: `${dayPct}%` }} />
          </div>
          <div className="mg-gauge-ends num">
            <span>低 {formatPrice(quote.low, assetType)}</span>
            <span>高 {formatPrice(quote.high, assetType)}</span>
          </div>
        </div>
      )}

      {has52w && quote && (
        <div className="mg-gauge-block">
          <div className="mg-gauge-head">
            <span>52 周价格区间</span>
            <span className="num">{w52Pct.toFixed(0)}% 分位</span>
          </div>
          <div className="mg-gauge-track">
            <div className="mg-gauge-fill" style={{ width: `${w52Pct}%` }} />
            <span className="mg-gauge-dot" style={{ left: `${w52Pct}%` }} />
          </div>
          <div className="mg-gauge-ends num">
            <span>{formatPrice(quote.low52w as number, assetType)}</span>
            <span>{formatPrice(quote.high52w as number, assetType)}</span>
          </div>
        </div>
      )}

      {chip && (
        <div className="mg-gauge-chip-summary">
          <div className="mg-gauge-stat">
            <span>获利筹码比例</span>
            <strong className={`num ${chip.profitRatio != null && chip.profitRatio >= 0.5 ? 'up' : 'down'}`}>
              {chip.profitRatio != null ? `${(chip.profitRatio * 100).toFixed(1)}%` : '--'}
            </strong>
          </div>
          <div className="mg-gauge-stat">
            <span>筹码平均成本</span>
            <strong className="num">
              {chip.avgCost != null ? formatPrice(chip.avgCost, assetType) : '--'}
            </strong>
          </div>
          <div className="mg-gauge-stat">
            <span>90% 集中度</span>
            <strong className="num">
              {chip.concentration90 != null ? `${(chip.concentration90 * 100).toFixed(1)}%` : '--'}
            </strong>
          </div>
        </div>
      )}
    </div>
  );
};

/** Fund Side Profile Panel (Stage returns & Asset allocation) */
const FundSidePanel: React.FC<{ profile: FundProfileSummary; onExplainAI?: () => void }> = ({
  profile,
  onExplainAI,
}) => {
  const stages = [
    { label: '近 1 月', val: profile.stageReturns.oneMonth },
    { label: '近 3 月', val: profile.stageReturns.threeMonth },
    { label: '近 6 月', val: profile.stageReturns.sixMonth },
    { label: '近 1 年', val: profile.stageReturns.oneYear },
  ];
  const alloc = profile.allocation;

  return (
    <div className="mg-depth-card">
      <div className="mg-depth-head">
        <span className="mg-card-title">基金档案与业绩</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {profile.rate != null && <span className="mg-tag num">费率 {profile.rate}%</span>}
          {onExplainAI && (
            <button
              type="button"
              className="mg-icon-btn"
              style={{ width: 22, height: 22 }}
              title="AI 解读基金业绩与配置"
              onClick={onExplainAI}
            >
              <Sparkles size={11.5} />
            </button>
          )}
        </div>
      </div>

      <div className="mg-fund-stage-grid">
        {stages.map((st) => (
          <div key={st.label} className="mg-pos-cell">
            <span>{st.label}</span>
            <strong className={`num ${trendClass(st.val)}`}>
              {st.val != null ? formatPercent(st.val) : '--'}
            </strong>
          </div>
        ))}
      </div>

      {alloc && (
        <div className="mg-io-block">
          <div className="mg-io-labels">
            <span>资产配置 ({alloc.date})</span>
            <span className="num">规模 {alloc.netAsset.toFixed(1)}亿</span>
          </div>
          <div className="mg-ratio-track">
            <div className="mg-ratio-up" style={{ width: `${alloc.stockRatio}%` }} title={`股票 ${alloc.stockRatio}%`} />
            <div className="mg-ratio-bond" style={{ width: `${alloc.bondRatio}%` }} title={`债券 ${alloc.bondRatio}%`} />
            <div className="mg-ratio-cash" style={{ width: `${alloc.cashRatio}%` }} title={`现金 ${alloc.cashRatio}%`} />
          </div>
          <div className="mg-io-labels num" style={{ fontSize: 10.5 }}>
            <span>股 {alloc.stockRatio.toFixed(1)}%</span>
            <span>债 {alloc.bondRatio.toFixed(1)}%</span>
            <span>现 {alloc.cashRatio.toFixed(1)}%</span>
          </div>
        </div>
      )}

      {profile.managers.length > 0 && (
        <div className="mg-fund-managers">
          {profile.managers.map((m) => (
            <div key={m.name} className="mg-fund-mgr-row">
              <strong>{m.name}</strong>
              <span>{m.workTime || '--'}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/** Horizontal Chip Distribution Peak Histogram Card */
const ChipDistributionCard: React.FC<{
  chip: ChipSnapshot;
  currentPrice: number;
  assetType: string;
  onExplainAI?: () => void;
}> = ({ chip, currentPrice, assetType, onExplainAI }) => {
  const bins = useMemo(() => {
    const hist = chip.histogram;
    if (!hist || hist.prices.length === 0) return [];
    const targetBins = 36;
    const step = Math.max(1, Math.floor(hist.prices.length / targetBins));
    const out: Array<{ price: number; ratio: number }> = [];
    for (let i = 0; i < hist.prices.length; i += step) {
      let sumRatio = 0;
      let sumPrice = 0;
      let count = 0;
      for (let j = i; j < Math.min(hist.prices.length, i + step); j++) {
        sumRatio += hist.ratios[j] || 0;
        sumPrice += hist.prices[j] || 0;
        count++;
      }
      if (count > 0) {
        out.push({ price: sumPrice / count, ratio: sumRatio });
      }
    }
    return out.reverse(); // highest price at top
  }, [chip.histogram]);

  const maxRatio = Math.max(0.0001, ...bins.map((b) => b.ratio));
  const topPrice = bins[0]?.price ?? 0;
  const bottomPrice = bins[bins.length - 1]?.price ?? 0;
  const priceSpan = Math.max(0.0001, topPrice - bottomPrice);
  const toY = (p: number) => Math.max(0, Math.min(100, ((topPrice - p) / priceSpan) * 100));

  return (
    <section className="mg-detail-card">
      <div className="mg-card-head">
        <span className="mg-card-title">筹码分布 (CYQ)</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span className="num mg-leg-dim" style={{ fontSize: 11 }}>
            {chip.date}
          </span>
          {onExplainAI && (
            <button
              type="button"
              className="mg-icon-btn"
              style={{ width: 22, height: 22 }}
              title="AI 解读筹码分布"
              onClick={onExplainAI}
            >
              <Sparkles size={11.5} />
            </button>
          )}
        </div>
      </div>

      {bins.length > 0 && (
        <div className="mg-chip-viz">
          <div className="mg-chip-axis num">
            <span>{formatPrice(topPrice, assetType)}</span>
            <span>{formatPrice((topPrice + bottomPrice) / 2, assetType)}</span>
            <span>{formatPrice(bottomPrice, assetType)}</span>
          </div>
          <div className="mg-chip-bars-wrap">
            {bins.map((b, idx) => {
              const isProfit = currentPrice > 0 ? b.price <= currentPrice : true;
              const widthPct = Math.max(1.5, (b.ratio / maxRatio) * 100);
              return (
                <div key={idx} className="mg-chip-bar-row" title={`价格 ${formatPrice(b.price, assetType)} · 占比 ${(b.ratio * 100).toFixed(2)}%`}>
                  <div
                    className={`mg-chip-bar ${isProfit ? 'is-profit' : 'is-trapped'}`}
                    style={{ width: `${widthPct}%` }}
                  />
                </div>
              );
            })}
            {currentPrice >= bottomPrice && currentPrice <= topPrice && (
              <div className="mg-chip-marker is-cur" style={{ top: `${toY(currentPrice)}%` }}>
                <span className="num">现价 {formatPrice(currentPrice, assetType)}</span>
              </div>
            )}
            {chip.avgCost != null && chip.avgCost >= bottomPrice && chip.avgCost <= topPrice && (
              <div className="mg-chip-marker is-avg" style={{ top: `${toY(chip.avgCost)}%` }}>
                <span className="num">均成本 {formatPrice(chip.avgCost, assetType)}</span>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="mg-pos-grid">
        <div className="mg-pos-cell">
          <span>获利比例</span>
          <strong className={`num ${chip.profitRatio != null && chip.profitRatio >= 0.5 ? 'up' : 'down'}`}>
            {chip.profitRatio != null ? `${(chip.profitRatio * 100).toFixed(1)}%` : '--'}
          </strong>
        </div>
        <div className="mg-pos-cell">
          <span>平均成本</span>
          <strong className="num">
            {chip.avgCost != null ? formatPrice(chip.avgCost, assetType) : '--'}
          </strong>
        </div>
        <div className="mg-pos-cell">
          <span>90% 成本区间</span>
          <strong className="num">
            {chip.cost90Low != null && chip.cost90High != null
              ? `${formatPrice(chip.cost90Low, assetType)} ~ ${formatPrice(chip.cost90High, assetType)}`
              : '--'}
          </strong>
        </div>
        <div className="mg-pos-cell">
          <span>集中度 (90% / 70%)</span>
          <strong className="num">
            {chip.concentration90 != null ? `${(chip.concentration90 * 100).toFixed(1)}%` : '--'}
            {' / '}
            {chip.concentration70 != null ? `${(chip.concentration70 * 100).toFixed(1)}%` : '--'}
          </strong>
        </div>
      </div>
    </section>
  );
};

/** Multi-Day Capital Flow Breakdown + 10-Day Bar Chart */
const CapitalFlowCard: React.FC<{
  summary: StockDetailData['fundFlowSummary'];
  daily: DailyFundFlowPoint[];
  onExplainAI?: () => void;
}> = ({ summary, daily, onExplainAI }) => {
  const recent = daily.slice(-10);
  const latest = recent[recent.length - 1];
  const sum10d = recent.reduce((acc, d) => acc + (d.mainNetInflow || 0), 0);
  const maxAbs = Math.max(1, ...recent.map((d) => Math.abs(d.mainNetInflow || 0)));

  const tiers = latest
    ? [
        { label: '超大单', val: latest.superLargeNetInflow, pct: latest.superLargeNetInflowPercent },
        { label: '大单', val: latest.largeNetInflow, pct: latest.largeNetInflowPercent },
        { label: '中单', val: latest.mediumNetInflow, pct: latest.mediumNetInflowPercent },
        { label: '小单', val: latest.smallNetInflow, pct: latest.smallNetInflowPercent },
      ]
    : [];

  return (
    <section className="mg-detail-card">
      <div className="mg-card-head">
        <span className="mg-card-title">主力资金流向</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span className="num mg-leg-dim" style={{ fontSize: 11 }}>
            {latest?.date || summary?.date || ''}
          </span>
          {onExplainAI && (
            <button
              type="button"
              className="mg-icon-btn"
              style={{ width: 22, height: 22 }}
              title="AI 解读主力资金流向"
              onClick={onExplainAI}
            >
              <Sparkles size={11.5} />
            </button>
          )}
        </div>
      </div>

      {summary && (
        <div className="mg-flow-grid">
          <div className="mg-pos-cell">
            <span>今日主力净流入</span>
            <strong className={`num ${trendClass(summary.mainNet)}`}>
              {summary.mainNet >= 0 ? '+' : ''}
              {formatCompactNumber(summary.mainNet)} ({summary.mainNetRatio.toFixed(1)}%)
            </strong>
          </div>
          <div className="mg-pos-cell">
            <span>{recent.length > 0 ? `近 ${recent.length} 日主力累计` : '散户净流入'}</span>
            <strong className={`num ${trendClass(recent.length > 0 ? sum10d : summary.retailNet)}`}>
              {recent.length > 0
                ? `${sum10d >= 0 ? '+' : ''}${formatCompactNumber(sum10d)}`
                : `${summary.retailNet >= 0 ? '+' : ''}${formatCompactNumber(summary.retailNet)}`}
            </strong>
          </div>
        </div>
      )}

      {tiers.length > 0 && (
        <div className="mg-tier-grid">
          {tiers.map((t) => (
            <div key={t.label} className="mg-tier-cell">
              <span className="mg-tier-k">{t.label}</span>
              <strong className={`num ${trendClass(t.val)}`}>
                {t.val != null ? `${t.val >= 0 ? '+' : ''}${formatCompactNumber(t.val)}` : '--'}
              </strong>
              {t.pct != null && (
                <span className="mg-tier-pct num">{t.pct >= 0 ? '+' : ''}{t.pct.toFixed(1)}%</span>
              )}
            </div>
          ))}
        </div>
      )}

      {recent.length >= 2 && (
        <div className="mg-flow-chart">
          <div className="mg-flow-chart-head">
            <span>近 {recent.length} 日主力净额趋势</span>
            <span className="num mg-leg-dim">单位: 元</span>
          </div>
          <div className="mg-flow-bars">
            {recent.map((d) => {
              const val = d.mainNetInflow || 0;
              const hPct = Math.max(6, (Math.abs(val) / maxAbs) * 100);
              const isPos = val >= 0;
              return (
                <div
                  key={d.date}
                  className="mg-flow-bar-col"
                  title={`${d.date} 主力净额 ${val >= 0 ? '+' : ''}${formatCompactNumber(val)} (${d.mainNetInflowPercent?.toFixed(1) ?? '--'}%)`}
                >
                  <div className="mg-flow-bar-half is-top">
                    {isPos && <div className="mg-flow-bar is-up" style={{ height: `${hPct}%` }} />}
                  </div>
                  <div className="mg-flow-bar-half is-bottom">
                    {!isPos && <div className="mg-flow-bar is-down" style={{ height: `${hPct}%` }} />}
                  </div>
                  <span className="mg-flow-bar-date num">{d.date.slice(5)}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};

/** Wide Panoramic Stock Performance Heatmap Card (36 weeks x 5 weekdays, 1:1 rounded squares) */
const DETAIL_HEATMAP_WEEKS = 36;

function formatYMDLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function shortMD(ymd: string): string {
  return ymd.slice(5).replace('-', '/');
}

const StockHeatmapCard: React.FC<{
  points: StockDailyHeatPoint[];
  quote?: LiveQuote;
  assetType: string;
  isFund: boolean;
}> = ({ points, quote, assetType, isFund }) => {
  const [mode, setMode] = useState<'pct' | 'amount' | 'turnover'>('pct');
  const [hovered, setHovered] = useState<{ date: string; pt?: StockDailyHeatPoint } | null>(null);

  const effectiveMode = isFund ? 'pct' : mode;
  const isCompactMobile =
    isMobilePlatform() || (typeof window !== 'undefined' && window.innerWidth <= 640);
  const weekCount = isCompactMobile ? 20 : DETAIL_HEATMAP_WEEKS;

  const { weeks, axisLabels, stats, maxAmount, maxTurnover } = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayStr = formatYMDLocal(today);

    const byDate = new Map<string, StockDailyHeatPoint>();
    for (const p of points) {
      byDate.set(p.date, p);
    }
    // Overlay today's live quote so the latest square updates in real time
    if (quote && quote.price > 0) {
      const existing = byDate.get(todayStr);
      byDate.set(todayStr, {
        date: todayStr,
        close: quote.price,
        changePercent: quote.changePercent,
        amount: quote.amount > 0 ? quote.amount : (existing?.amount ?? 0),
        turnoverRate: quote.turnoverRate ?? existing?.turnoverRate ?? null,
      });
    }

    const dayOfWeek = today.getDay();
    const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const thisMonday = new Date(today);
    thisMonday.setDate(today.getDate() + mondayOffset);
    const startMonday = new Date(thisMonday);
    startMonday.setDate(thisMonday.getDate() - (weekCount - 1) * 7);

    const cols: Array<Array<{ date: string; isFuture: boolean; isToday: boolean; pt?: StockDailyHeatPoint }>> = [];
    let upDays = 0;
    let downDays = 0;
    let maxGain = -Infinity;
    let maxAmt = 0;
    let maxTurn = 0;

    for (let w = 0; w < weekCount; w++) {
      const col: Array<{ date: string; isFuture: boolean; isToday: boolean; pt?: StockDailyHeatPoint }> = [];
      for (let d = 0; d < 5; d++) {
        const cur = new Date(startMonday);
        cur.setDate(startMonday.getDate() + w * 7 + d);
        const dateStr = formatYMDLocal(cur);
        const pt = dateStr <= todayStr ? byDate.get(dateStr) : undefined;
        if (pt) {
          if (pt.changePercent > 0.01) upDays++;
          else if (pt.changePercent < -0.01) downDays++;
          if (pt.changePercent > maxGain) maxGain = pt.changePercent;
          if (pt.amount > maxAmt) maxAmt = pt.amount;
          if (pt.turnoverRate != null && pt.turnoverRate > maxTurn) maxTurn = pt.turnoverRate;
        }
        col.push({
          date: dateStr,
          isFuture: dateStr > todayStr,
          isToday: dateStr === todayStr,
          pt,
        });
      }
      cols.push(col);
    }

    const tickIndices = isCompactMobile
      ? [0, 5, 10, 15, weekCount - 1]
      : [0, 6, 12, 18, 24, 30, weekCount - 1];
    const labels = tickIndices.map((idx, i) =>
      i === tickIndices.length - 1 ? shortMD(todayStr) : shortMD(cols[idx][0].date)
    );

    const activeDays = upDays + downDays;
    return {
      weeks: cols,
      axisLabels: labels,
      maxAmount: maxAmt,
      maxTurnover: maxTurn,
      stats: {
        upDays,
        downDays,
        winRate: activeDays > 0 ? (upDays / activeDays) * 100 : 0,
        maxGain: Number.isFinite(maxGain) ? maxGain : null,
      },
    };
  }, [points, quote, weekCount, isCompactMobile]);

  const cellClass = (pt?: StockDailyHeatPoint): string => {
    if (!pt) return 'lv-0';
    if (effectiveMode === 'pct') {
      const abs = Math.abs(pt.changePercent);
      if (abs < 0.08) return 'lv-0';
      const lvl = abs >= 5 ? 4 : abs >= 2.5 ? 3 : abs >= 1.0 ? 2 : 1;
      return pt.changePercent > 0 ? `lv-up-${lvl}` : `lv-dn-${lvl}`;
    }
    if (effectiveMode === 'amount') {
      if (pt.amount <= 0 || maxAmount <= 0) return 'lv-0';
      const r = pt.amount / maxAmount;
      const lvl = r >= 0.72 ? 4 : r >= 0.45 ? 3 : r >= 0.22 ? 2 : 1;
      return `lv-blue-${lvl}`;
    }
    if (pt.turnoverRate == null || pt.turnoverRate <= 0 || maxTurnover <= 0) return 'lv-0';
    const r = pt.turnoverRate / maxTurnover;
    const lvl = r >= 0.72 ? 4 : r >= 0.45 ? 3 : r >= 0.22 ? 2 : 1;
    return `lv-blue-${lvl}`;
  };

  const hasTurnover = points.some((p) => p.turnoverRate != null && p.turnoverRate > 0);
  const hasAmount = points.some((p) => p.amount > 0);

  return (
    <section className="mg-detail-card mg-detail-heatmap-card" onMouseLeave={() => setHovered(null)}>
      <div className="mg-card-head">
        <div className="mg-dhm-title-wrap">
          <span className="mg-card-title">表现热力图</span>
          <span className="mg-dhm-telemetry num">
            {hovered ? (
              hovered.pt ? (
                <>
                  <span>{hovered.date.replace(/-/g, '/')}</span>
                  <span className={trendClass(hovered.pt.changePercent)}>
                    {formatPercent(hovered.pt.changePercent)}
                  </span>
                  <span>收 {formatPrice(hovered.pt.close, assetType)}</span>
                  {hovered.pt.amount > 0 && <span>额 {formatCompactNumber(hovered.pt.amount)}</span>}
                  {hovered.pt.turnoverRate != null && (
                    <span>换 {hovered.pt.turnoverRate.toFixed(2)}%</span>
                  )}
                </>
              ) : (
                <span className="mg-leg-dim">{hovered.date.replace(/-/g, '/')} · 休市 / 无数据</span>
              )
            ) : stats.upDays + stats.downDays > 0 ? (
              <>
                <span className="up">涨 {stats.upDays}天</span>
                <span className="down">跌 {stats.downDays}天</span>
                <span>胜率 {stats.winRate.toFixed(0)}%</span>
                {stats.maxGain != null && (
                  <span className={trendClass(stats.maxGain)}>
                    单日最高 {formatPercent(stats.maxGain)}
                  </span>
                )}
              </>
            ) : (
              <span className="mg-leg-dim">近 {weekCount} 周</span>
            )}
          </span>
        </div>

        {!isFund && (
          <div className="mg-hm-switch" role="tablist" aria-label="热力图维度">
            <button
              type="button"
              className={`mg-hm-tab ${effectiveMode === 'pct' ? 'is-active' : ''}`}
              onClick={() => setMode('pct')}
            >
              涨跌幅
            </button>
            {hasAmount && (
              <button
                type="button"
                className={`mg-hm-tab ${effectiveMode === 'amount' ? 'is-active' : ''}`}
                onClick={() => setMode('amount')}
              >
                成交额
              </button>
            )}
            {hasTurnover && (
              <button
                type="button"
                className={`mg-hm-tab ${effectiveMode === 'turnover' ? 'is-active' : ''}`}
                onClick={() => setMode('turnover')}
              >
                换手率
              </button>
            )}
          </div>
        )}
      </div>

      <div
        className="mg-dhm-grid"
        style={{ gridTemplateColumns: `repeat(${weekCount}, minmax(0, 1fr))` }}
        role="img"
        aria-label={`近${weekCount}周标的每日表现热力图`}
      >
        {weeks.map((col, ci) => (
          <div key={ci} className="mg-dhm-col">
            {col.map((cell) => (
              <span
                key={cell.date}
                className={`mg-hm-cell ${cell.isFuture ? 'lv-0 is-future' : cellClass(cell.pt)} ${cell.isToday ? 'is-today' : ''}`}
                onMouseEnter={() => !cell.isFuture && setHovered({ date: cell.date, pt: cell.pt })}
                onClick={() => !cell.isFuture && setHovered({ date: cell.date, pt: cell.pt })}
              />
            ))}
          </div>
        ))}
      </div>

      <div className="mg-hm-axis num">
        {axisLabels.map((lbl, i) => (
          <span key={`${lbl}-${i}`}>{lbl}</span>
        ))}
      </div>
    </section>
  );
};

export const StockDetailPanel: React.FC<StockDetailPanelProps> = ({
  item,
  quote,
  position,
  transactions,
  detail,
  detailLoading,
  chartMode,
  adjustMode,
  hideAmounts,
  onChangeChartMode,
  onChangeAdjustMode,
  onAddTransaction,
  onEditTransaction,
  onDeleteTransaction,
  onDiagnoseAI,
  onUpdateThesis,
  onReviewThesisAI,
  onClearPriceLevels,
  onExplainCardAI,
}) => {
  const [overlay, setOverlay] = useState<MainOverlayMode>('ma');
  const [showVolume, setShowVolume] = useState(true);
  const [showCostLine, setShowCostLine] = useState(true);
  const [showTradeMarkers, setShowTradeMarkers] = useState(true);
  const [showAILevels, setShowAILevels] = useState(true);
  const [subIndicator, setSubIndicator] = useState<SubIndicatorMode>('macd');
  const [eventTab, setEventTab] = useState<'signals' | 'anomalies' | 'dividends'>('signals');
  const [metricsExpanded, setMetricsExpanded] = useState(false);
  const [editingThesis, setEditingThesis] = useState(false);
  const [thesisSummary, setThesisSummary] = useState('');
  const [thesisInvalidation, setThesisInvalidation] = useState('');

  useEffect(() => {
    setEditingThesis(false);
  }, [item?.symbol]);

  const isCompactMobile =
    isMobilePlatform() || (typeof window !== 'undefined' && window.innerWidth <= 640);

  if (!item) {
    return (
      <div className="mg-detail-scroll">
        <div className="empty-state" style={{ marginTop: 64 }}>
          <span>选择标的查看行情</span>
        </div>
      </div>
    );
  }

  const pctCls = trendClass(quote?.changePercent);
  const isKline = chartMode !== 'timeline';
  const isFund = item.market === 'FUND';
  const hasPositionCard = Boolean(position && (position.hasPosition || position.isCleared));
  const hasOrderBook = Boolean(
    quote && item.market === 'CN' && ((quote.bid && quote.bid.length > 0) || (quote.ask && quote.ask.length > 0))
  );
  const statusMeta = detail?.marketStatus ? MARKET_STATUS_META[detail.marketStatus] : null;
  const hasBuySellTx = transactions.some((t) => t.type === 'buy' || t.type === 'sell');

  const chartPeriodOptions: Array<{ value: ChartMode; label: string }> = isFund
    ? [
        { value: 'timeline', label: '净值走势' },
        { value: 'daily', label: '净值K线' },
      ]
    : [
        { value: 'timeline', label: '分时' },
        { value: '5m', label: '5分' },
        { value: '15m', label: '15分' },
        { value: '60m', label: '60分' },
        { value: 'daily', label: '日K' },
        { value: 'weekly', label: '周K' },
        { value: 'monthly', label: '月K' },
      ];

  const metricItems: Array<{ label: string; value: string; cls?: string }> = isFund
    ? [
        {
          label: '最新净值',
          value: quote ? formatPrice(quote.price, item.assetType) : '--',
          cls: pctCls,
        },
        {
          label: '累计净值',
          value: quote?.accNav != null ? formatPrice(quote.accNav, item.assetType) : '--',
        },
        {
          label: '净值日期',
          value: quote?.navDate || quote?.time || '--',
        },
        {
          label: '申购费率',
          value: detail?.fundProfile?.rate != null ? `${detail.fundProfile.rate}%` : '--',
        },
        {
          label: '基金规模',
          value:
            detail?.fundProfile?.allocation?.netAsset != null
              ? `${detail.fundProfile.allocation.netAsset.toFixed(1)}亿`
              : '--',
        },
        {
          label: '近一年收益',
          value:
            detail?.fundProfile?.stageReturns?.oneYear != null
              ? formatPercent(detail.fundProfile.stageReturns.oneYear)
              : '--',
          cls: trendClass(detail?.fundProfile?.stageReturns?.oneYear),
        },
      ]
    : [
        {
          label: '今开',
          value: quote && quote.open > 0 ? formatPrice(quote.open, item.assetType) : '--',
          cls: quote && quote.prevClose > 0 ? trendClass(quote.open - quote.prevClose) : '',
        },
        {
          label: '昨收',
          value: quote && quote.prevClose > 0 ? formatPrice(quote.prevClose, item.assetType) : '--',
        },
        {
          label: '最高',
          value: quote && quote.high > 0 ? formatPrice(quote.high, item.assetType) : '--',
          cls: quote && quote.prevClose > 0 ? trendClass(quote.high - quote.prevClose) : '',
        },
        {
          label: '最低',
          value: quote && quote.low > 0 ? formatPrice(quote.low, item.assetType) : '--',
          cls: quote && quote.prevClose > 0 ? trendClass(quote.low - quote.prevClose) : '',
        },
        {
          label: '成交额',
          value: quote && quote.amount > 0 ? formatCompactNumber(quote.amount) : '--',
        },
        {
          label: '换手率',
          value: quote?.turnoverRate != null ? `${quote.turnoverRate.toFixed(2)}%` : '--',
        },
        {
          label: '量比',
          value: quote?.volumeRatio != null ? quote.volumeRatio.toFixed(2) : '--',
        },
        {
          label: '振幅',
          value: quote?.amplitude != null ? `${quote.amplitude.toFixed(2)}%` : '--',
        },
        {
          label: '市盈率 PE',
          value: quote?.pe != null ? quote.pe.toFixed(2) : '--',
        },
        {
          label: '市净率 PB',
          value: quote?.pb != null ? quote.pb.toFixed(2) : '--',
        },
        {
          label: '总市值 / 流通',
          value:
            quote?.marketCap != null && quote.marketCap > 0
              ? quote.circulatingMarketCap != null && quote.circulatingMarketCap > 0
                ? `${quote.marketCap.toFixed(0)} / ${quote.circulatingMarketCap.toFixed(0)}亿`
                : `${quote.marketCap.toFixed(1)}亿`
              : '--',
        },
        {
          label: quote?.limitUp && quote?.limitDown ? '涨停 / 跌停' : '52周区间',
          value:
            quote?.limitUp && quote?.limitDown
              ? `${formatPrice(quote.limitUp, item.assetType)} / ${formatPrice(quote.limitDown, item.assetType)}`
              : quote?.low52w != null && quote?.high52w != null
                ? `${formatPrice(quote.low52w, item.assetType)} ~ ${formatPrice(quote.high52w, item.assetType)}`
                : '--',
        },
      ];

  const signals = detail?.signals ?? [];
  const anomalies = detail?.anomalies ?? [];
  const dividends = detail?.dividends ?? [];
  const hasFundFlow = Boolean(detail?.fundFlowSummary || (detail?.fundFlowDaily && detail.fundFlowDaily.length > 0));

  return (
    <div className="mg-detail-scroll">
      <div className="mg-detail-inner">
        {/* Hero Price & Quick Actions Header */}
        <div className="mg-detail-hero">
          <div className="mg-detail-identity">
            <div className="mg-detail-name-row">
              <h2 className="mg-detail-name">{quote?.name || item.name}</h2>
              <span className={`market-badge m-${item.market}`}>{marketLabel(item.market)}</span>
              {!isFund && statusMeta && (
                <span className={`mg-market-status ${statusMeta.live ? 'is-live' : ''}`}>
                  <span className="mg-status-dot" />
                  {statusMeta.label}
                </span>
              )}
              {item.group && <span className="mg-tag">{item.group}</span>}
            </div>
            <div className="mg-detail-sub num">
              {item.symbol} · {item.currency}
              {quote?.time ? ` · ${quote.time}` : ''}
            </div>
          </div>

          <div className="mg-detail-quote-cta">
            <div className="mg-detail-price-group">
              <div className={`mg-detail-price num ${pctCls}`}>
                {quote ? formatPrice(quote.price, item.assetType) : '--'}
              </div>
              <div className={`mg-detail-change num ${pctCls}`}>
                {quote
                  ? `${quote.change >= 0 ? '+' : ''}${formatPrice(quote.change, item.assetType)} (${formatPercent(quote.changePercent)})`
                  : '--'}
              </div>
            </div>

            <div className="mg-detail-actions">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onAddTransaction(item)}
              >
                <Plus size={13} /> 记一笔
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => onDiagnoseAI(item)}
              >
                <Sparkles size={13} /> 分析
              </button>
            </div>
          </div>
        </div>

        {/* Adaptive Metric Quote Strip (Compact 6 + Expandable on Mobile) */}
        <div className="mg-metrics-wrap">
          <div className={`mg-metrics-strip ${isCompactMobile && !metricsExpanded ? 'is-compact-mobile' : ''}`}>
            {(isCompactMobile && !metricsExpanded && metricItems.length > 6
              ? metricItems.slice(0, 6)
              : metricItems
            ).map((m) => (
              <div
                key={m.label}
                className={`mg-metric-cell ${m.label.includes('/') ? 'is-wide-pair' : ''}`}
              >
                <span className="mg-metric-k">{m.label}</span>
                <span className={`mg-metric-v num ${m.cls || ''}`}>{m.value}</span>
              </div>
            ))}
          </div>
          {isCompactMobile && metricItems.length > 6 && (
            <button
              type="button"
              className="mg-metrics-toggle"
              onClick={() => setMetricsExpanded((v) => !v)}
            >
              {metricsExpanded ? (
                <>
                  收起指标 <ChevronUp size={13} />
                </>
              ) : (
                <>
                  更多指标 <ChevronDown size={13} />
                </>
              )}
            </button>
          )}
        </div>

        {/* Pro Chart + Live Order Book / Depth Side Stage */}
        <div className="mg-chart-stage">
          <section className="mg-chart-section">
            <div className="mg-chart-toolbar">
              <div className="mg-chart-periods-scroll">
                <SegmentedControl
                  value={chartMode}
                  options={chartPeriodOptions}
                  onChange={onChangeChartMode}
                />
              </div>

              {!isCompactMobile && isKline && !isFund && (
                <div className="mg-chart-adjust">
                  {(['qfq', 'hfq', ''] as AdjustMode[]).map((adj) => (
                    <button
                      key={adj || 'raw'}
                      type="button"
                      className={`mg-ind-btn ${adjustMode === adj ? 'is-active' : ''}`}
                      onClick={() => onChangeAdjustMode(adj)}
                    >
                      {adj === 'qfq' ? '前复权' : adj === 'hfq' ? '后复权' : '不复权'}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="mg-chart-subbar">
              <div className="mg-chart-indicators">
                {isCompactMobile && isKline && !isFund && (
                  <>
                    {(['qfq', 'hfq', ''] as AdjustMode[]).map((adj) => (
                      <button
                        key={adj || 'raw'}
                        type="button"
                        className={`mg-ind-btn ${adjustMode === adj ? 'is-active' : ''}`}
                        onClick={() => onChangeAdjustMode(adj)}
                      >
                        {adj === 'qfq' ? '前复权' : adj === 'hfq' ? '后复权' : '不复权'}
                      </button>
                    ))}
                    <span className="mg-ind-divider" aria-hidden="true" />
                  </>
                )}
                {isKline && (
                  <>
                    <button
                      type="button"
                      className={`mg-ind-btn ${overlay === 'ma' ? 'is-active' : ''}`}
                      onClick={() => setOverlay((v) => (v === 'ma' ? 'none' : 'ma'))}
                    >
                      MA
                    </button>
                    <button
                      type="button"
                      className={`mg-ind-btn ${overlay === 'boll' ? 'is-active' : ''}`}
                      onClick={() => setOverlay((v) => (v === 'boll' ? 'none' : 'boll'))}
                    >
                      BOLL
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className={`mg-ind-btn ${showVolume ? 'is-active' : ''}`}
                  onClick={() => setShowVolume((v) => !v)}
                >
                  成交量
                </button>
                {position?.hasPosition && position.avgCost > 0 && (
                  <button
                    type="button"
                    className={`mg-ind-btn ${showCostLine ? 'is-active' : ''}`}
                    onClick={() => setShowCostLine((v) => !v)}
                  >
                    成本线
                  </button>
                )}
                {isKline && hasBuySellTx && (
                  <button
                    type="button"
                    className={`mg-ind-btn ${showTradeMarkers ? 'is-active' : ''}`}
                    onClick={() => setShowTradeMarkers((v) => !v)}
                  >
                    买卖点
                  </button>
                )}
                {isKline && item.priceLevels && item.priceLevels.length > 0 && (
                  <>
                    <button
                      type="button"
                      className={`mg-ind-btn ${showAILevels ? 'is-active' : ''}`}
                      onClick={() => setShowAILevels((v) => !v)}
                      title="显隐 AI 关键支撑/阻力/止损位参考线"
                    >
                      AI价位({item.priceLevels.length})
                    </button>
                    {onClearPriceLevels && (
                      <button
                        type="button"
                        className="mg-ind-btn"
                        title="清除 AI 价位线"
                        onClick={() => void onClearPriceLevels(item)}
                      >
                        清除
                      </button>
                    )}
                  </>
                )}
                {isCompactMobile && isKline && (
                  <>
                    <span className="mg-ind-divider" aria-hidden="true" />
                    {(['macd', 'kdj', 'rsi', 'none'] as SubIndicatorMode[]).map((ind) => (
                      <button
                        key={ind}
                        type="button"
                        className={`mg-ind-btn ${subIndicator === ind ? 'is-active' : ''}`}
                        onClick={() => setSubIndicator(ind)}
                      >
                        {ind === 'none' ? '关副图' : ind.toUpperCase()}
                      </button>
                    ))}
                  </>
                )}
              </div>

              {!isCompactMobile && isKline && (
                <div className="mg-chart-indicators">
                  <span className="mg-ind-label">副图</span>
                  {(['macd', 'kdj', 'rsi', 'none'] as SubIndicatorMode[]).map((ind) => (
                    <button
                      key={ind}
                      type="button"
                      className={`mg-ind-btn ${subIndicator === ind ? 'is-active' : ''}`}
                      onClick={() => setSubIndicator(ind)}
                    >
                      {ind === 'none' ? '关' : ind.toUpperCase()}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <StockChart
              mode={chartMode}
              timeline={detail?.timeline ?? []}
              kline={detail?.kline ?? []}
              prevClose={quote?.prevClose}
              costPrice={position?.hasPosition ? position.avgCost : undefined}
              transactions={transactions}
              priceLevels={item.priceLevels ?? []}
              assetType={item.assetType}
              loading={detailLoading}
              overlay={overlay}
              showVolume={showVolume}
              showCostLine={showCostLine}
              showTradeMarkers={showTradeMarkers}
              showAILevels={showAILevels}
              subIndicator={subIndicator}
            />
          </section>

          {/* Right Side Depth / Order Book / Fund Profile */}
          <aside className="mg-depth-col">
            {hasOrderBook && quote ? (
              <OrderBookPanel
                quote={quote}
                assetType={item.assetType}
                largeOrder={detail?.largeOrder ?? null}
                onExplainAI={
                  onExplainCardAI
                    ? () => {
                        const asks = (quote.ask || [])
                          .slice(0, 5)
                          .map((a, i) => `卖${i + 1}: ${a.price} (${a.volume})`)
                          .join(' | ');
                        const bids = (quote.bid || [])
                          .slice(0, 5)
                          .map((b, i) => `买${i + 1}: ${b.price} (${b.volume})`)
                          .join(' | ');
                        const lo = detail?.largeOrder
                          ? `\n大单占比: 买大 ${detail.largeOrder.buyLargeRatio.toFixed(1)}% / 卖大 ${detail.largeOrder.sellLargeRatio.toFixed(1)}%`
                          : '';
                        onExplainCardAI(
                          item,
                          '五档盘口与内外盘',
                          `- 卖盘: ${asks || '无'}\n- 买盘: ${bids || '无'}\n- 外盘: ${quote.outerVolume ?? 0} / 内盘: ${quote.innerVolume ?? 0}${lo}`
                        );
                      }
                    : undefined
                }
              />
            ) : isFund && detail?.fundProfile ? (
              <FundSidePanel
                profile={detail.fundProfile}
                onExplainAI={
                  onExplainCardAI
                    ? () => {
                        const p = detail.fundProfile!;
                        const ret = `近1月 ${p.stageReturns.oneMonth ?? '--'}%, 近3月 ${p.stageReturns.threeMonth ?? '--'}%, 近6月 ${p.stageReturns.sixMonth ?? '--'}%, 近1年 ${p.stageReturns.oneYear ?? '--'}%`;
                        const alloc = p.allocation
                          ? `股票 ${p.allocation.stockRatio ?? '--'}% / 债券 ${p.allocation.bondRatio ?? '--'}% / 现金 ${p.allocation.cashRatio ?? '--'}%`
                          : '无资产配置数据';
                        onExplainCardAI(item, '基金档案与业绩', `- 阶段收益: ${ret}\n- 资产配置: ${alloc}\n- 费率: ${p.rate ?? '--'}%`);
                      }
                    : undefined
                }
              />
            ) : (
              <RangeGaugePanel
                quote={quote}
                assetType={item.assetType}
                chip={detail?.chip ?? null}
              />
            )}
          </aside>
        </div>

        {/* Wide Panoramic Stock Performance Heatmap */}
        <StockHeatmapCard
          points={detail?.dailyHeatmap ?? []}
          quote={quote}
          assetType={item.assetType}
          isFund={isFund}
        />

        {/* Adaptive 2-Column Analytical Lower Workspace */}
        <div className="mg-detail-lower">
          <div className="mg-detail-col">
            {/* Position & Cost Breakdown Card */}
            {hasPositionCard && position && (
              <section className="mg-detail-card">
                <div className="mg-card-head">
                  <span className="mg-card-title">持仓与成本分析</span>
                  <span className="mg-tag num">
                    {position.hasPosition ? `仓位 ${position.weightPct.toFixed(1)}%` : '已清仓'}
                  </span>
                </div>
                <div className="mg-pos-grid">
                  <div className="mg-pos-cell">
                    <span>持仓数量</span>
                    <strong className="num">{formatShares(position.shares, hideAmounts)} 股</strong>
                  </div>
                  <div className="mg-pos-cell">
                    <span>移动加权成本</span>
                    <strong className="num">{formatPrice(position.avgCost, item.assetType)}</strong>
                  </div>
                  <div className="mg-pos-cell">
                    <span>摊薄成本价</span>
                    <strong className="num">
                      {position.hasPosition ? formatPrice(position.dilutedCost, item.assetType) : '--'}
                    </strong>
                  </div>
                  <div className="mg-pos-cell">
                    <span>当前市值</span>
                    <strong className="num">
                      {formatMoney(position.marketValue, position.currency, { hide: hideAmounts })}
                    </strong>
                  </div>
                  <div className="mg-pos-cell">
                    <span>持有浮盈亏</span>
                    <strong className={`num ${trendClass(position.unrealizedPnl)}`}>
                      {formatMoney(position.unrealizedPnl, position.currency, { signed: true, hide: hideAmounts })}
                      <small style={{ marginLeft: 4 }}>{formatPercent(position.unrealizedPnlPct)}</small>
                    </strong>
                  </div>
                  <div className="mg-pos-cell">
                    <span>累计总盈亏</span>
                    <strong className={`num ${trendClass(position.totalPnl)}`}>
                      {formatMoney(position.totalPnl, position.currency, { signed: true, hide: hideAmounts })}
                    </strong>
                  </div>
                </div>
              </section>
            )}

            {/* Chip Distribution Peak Card */}
            {detail?.chip && (
              <ChipDistributionCard
                chip={detail.chip}
                currentPrice={quote?.price ?? 0}
                assetType={item.assetType}
                onExplainAI={
                  onExplainCardAI
                    ? () => {
                        const c = detail.chip!;
                        onExplainCardAI(
                          item,
                          '筹码分布 (CYQ)',
                          `- 日期: ${c.date}\n- 获利比例: ${c.profitRatio != null ? `${(c.profitRatio * 100).toFixed(1)}%` : '--'}\n- 筹码平均成本: ${c.avgCost ?? '--'}\n- 90% 成本区间: ${c.cost90Low ?? '--'} ~ ${c.cost90High ?? '--'}（集中度 ${c.concentration90 != null ? `${(c.concentration90 * 100).toFixed(1)}%` : '--'}）\n- 70% 集中度: ${c.concentration70 != null ? `${(c.concentration70 * 100).toFixed(1)}%` : '--'}`
                        );
                      }
                    : undefined
                }
              />
            )}

            {/* Deep Multi-Day Capital Flow Card */}
            {hasFundFlow && (
              <CapitalFlowCard
                summary={detail?.fundFlowSummary ?? null}
                daily={detail?.fundFlowDaily ?? []}
                onExplainAI={
                  onExplainCardAI
                    ? () => {
                        const s = detail?.fundFlowSummary;
                        const recent = (detail?.fundFlowDaily ?? []).slice(-5);
                        const lines = [
                          s
                            ? `- 今日主力净流入: ${s.mainNet}（占比 ${s.mainNetRatio.toFixed(2)}%），散户净流入: ${s.retailNet}`
                            : '',
                          ...recent.map(
                            (d) =>
                              `- ${d.date}: 收 ${d.close} (${formatPercent(d.changePercent)}) | 主力净流入 ${d.mainNetInflow}（超大单 ${d.superLargeNetInflow} / 大单 ${d.largeNetInflow}）`
                          ),
                        ].filter(Boolean);
                        onExplainCardAI(item, '主力资金流向', lines.join('\n'));
                      }
                    : undefined
                }
              />
            )}
          </div>

          <div className="mg-detail-col">
            {/* Technical Signals / Intraday Anomalies / Dividends Tabbed Card */}
            {!isFund && (
              <section className="mg-detail-card">
                <div className="mg-card-head">
                  <SegmentedControl
                    value={eventTab}
                    options={[
                      { value: 'signals', label: `技术信号 (${signals.length})` },
                      { value: 'anomalies', label: `盘口异动 (${anomalies.length})` },
                      { value: 'dividends', label: `分红派息 (${dividends.length})` },
                    ]}
                    onChange={setEventTab}
                  />
                </div>

                {eventTab === 'signals' && (
                  signals.length === 0 ? (
                    <div className="mg-empty-inline">近期无明显均线 / MACD / KDJ / 布林带交叉信号</div>
                  ) : (
                    <div className="mg-signal-list">
                      {[...signals].reverse().map((sig, idx) => (
                        <span
                          key={`${sig.date}-${sig.type}-${idx}`}
                          className={`mg-signal-pill ${
                            sig.direction === 'bullish' ? 'is-up' : sig.direction === 'bearish' ? 'is-down' : ''
                          }`}
                        >
                          <strong>{sig.description}</strong>
                          <span className="num">
                            {sig.date}
                            {sig.close != null ? ` · 收 ${formatPrice(sig.close, item.assetType)}` : ''}
                          </span>
                        </span>
                      ))}
                    </div>
                  )
                )}

                {eventTab === 'anomalies' && (
                  anomalies.length === 0 ? (
                    <div className="mg-empty-inline">今日暂无盘口大笔异动记录（仅支持 A 股交易日）</div>
                  ) : (
                    <div className="mg-event-list">
                      {anomalies.map((a, idx) => (
                        <div key={`${a.time}-${idx}`} className="mg-event-row">
                          <span className="mg-event-time num">{a.time}</span>
                          <span className={`mg-event-label ${trendClass(a.changePercent)}`}>
                            {a.label}
                          </span>
                          <span className="mg-event-meta num">
                            {a.price != null ? formatPrice(a.price, item.assetType) : '--'}
                            {a.changePercent != null ? ` (${formatPercent(a.changePercent)})` : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  )
                )}

                {eventTab === 'dividends' && (
                  dividends.length === 0 ? (
                    <div className="mg-empty-inline">暂无公开分红派息历史记录</div>
                  ) : (
                    <div className="mg-div-list">
                      {dividends.map((d, idx) => (
                        <div key={`${d.reportDate}-${idx}`} className="mg-div-row">
                          <div className="mg-div-main">
                            <span className="mg-div-desc">{d.dividendDesc || '--'}</span>
                            <span className="mg-div-sub num">
                              {d.reportDate ? `报告期 ${d.reportDate}` : ''}
                              {d.exDividendDate ? ` · 除权日 ${d.exDividendDate}` : ''}
                              {d.assignProgress ? ` · ${d.assignProgress}` : ''}
                            </span>
                          </div>
                          {d.dividendYield != null && d.dividendYield > 0 && (
                            <span className="mg-tag num">股息率 {d.dividendYield.toFixed(2)}%</span>
                          )}
                        </div>
                      ))}
                    </div>
                  )
                )}
              </section>
            )}

            {/* Investment Thesis Card */}
            {onUpdateThesis && (
              <section className="mg-detail-card">
                <div className="mg-card-head">
                  <span className="mg-card-title">买入逻辑档案</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {onReviewThesisAI && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onReviewThesisAI(item)}
                        title="让 AI 对照财务与新闻核验逻辑是否完整"
                      >
                        <Sparkles size={12} /> AI 回溯
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        if (!editingThesis) {
                          setThesisSummary(item.thesis?.summary || '');
                          setThesisInvalidation(item.thesis?.invalidation || '');
                          setEditingThesis(true);
                        } else {
                          setEditingThesis(false);
                        }
                      }}
                    >
                      {editingThesis ? '取消' : item.thesis?.summary ? '编辑' : '记录逻辑'}
                    </button>
                  </div>
                </div>

                {editingThesis ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div className="field">
                      <label>核心买入逻辑</label>
                      <textarea
                        rows={2}
                        className="input"
                        placeholder="为什么买入或关注这只标的？（业绩增速 / 估值低位 / 景气反转等）"
                        value={thesisSummary}
                        onChange={(e) => setThesisSummary(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label>证伪 / 退出条件（可选）</label>
                      <input
                        type="text"
                        className="input"
                        placeholder="出现什么信号说明逻辑破灭？（如：毛利率下滑 / 跌破关键支撑）"
                        value={thesisInvalidation}
                        onChange={(e) => setThesisInvalidation(e.target.value)}
                      />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={async () => {
                          await onUpdateThesis(item, {
                            summary: thesisSummary.trim(),
                            invalidation: thesisInvalidation.trim(),
                            updatedAt: new Date().toISOString(),
                          });
                          setEditingThesis(false);
                        }}
                      >
                        保存逻辑
                      </button>
                    </div>
                  </div>
                ) : item.thesis?.summary || item.thesis?.invalidation ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
                    {item.thesis.summary && (
                      <div style={{ color: 'var(--text-primary)', lineHeight: 1.55 }}>
                        <strong style={{ color: 'var(--text-secondary)' }}>核心逻辑：</strong>
                        {item.thesis.summary}
                      </div>
                    )}
                    {item.thesis.invalidation && (
                      <div style={{ color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                        <strong>证伪条件：</strong>
                        {item.thesis.invalidation}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="mg-empty-inline">
                    <span>记录买入理由与退出条件后，AI 诊断和回溯将自动对照核验</span>
                  </div>
                )}
              </section>
            )}

            {/* Transaction Ledger Card */}
            <section className="mg-detail-card">
              <div className="mg-card-head">
                <span className="mg-card-title">交易流水 ({transactions.length})</span>
                <button type="button" className="btn btn-sm" onClick={() => onAddTransaction(item)}>
                  <Plus size={12} /> 新增
                </button>
              </div>

              {transactions.length === 0 ? (
                <div className="mg-empty-inline">
                  <span>暂无流水</span>
                </div>
              ) : (
                <div className="tx-list">
                  {[...transactions].reverse().map((tx) => (
                    <div key={tx.id} className="tx-item">
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span className={`tx-badge t-${tx.type}`}>{TX_TYPE_LABELS[tx.type]}</span>
                          <span className="num" style={{ fontSize: 12.5, fontWeight: 600 }}>
                            {tx.type === 'buy' || tx.type === 'sell'
                              ? `${formatShares(tx.shares, hideAmounts)}股 @ ${formatPrice(tx.price, item.assetType)}`
                              : tx.type === 'dividend'
                                ? tx.amount > 0
                                  ? `现金 ${formatMoney(tx.amount, tx.currency, { hide: hideAmounts })}`
                                  : `送转 ${formatShares(tx.shares, hideAmounts)}股`
                                : `费用 ${formatMoney(tx.fee || tx.amount, tx.currency, { hide: hideAmounts })}`}
                          </span>
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          <span className="num">{tx.executedAt.replace('T', ' ')}</span>
                          {tx.fee > 0 && tx.type !== 'fee' && (
                            <span className="num"> · 费 {formatMoney(tx.fee, tx.currency, { hide: hideAmounts })}</span>
                          )}
                          {tx.note && <span> · {tx.note}</span>}
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: 3 }}>
                        <button
                          type="button"
                          className="mg-icon-btn"
                          title="编辑流水"
                          onClick={() => onEditTransaction(tx)}
                        >
                          <Edit2 size={12} />
                        </button>
                        <button
                          type="button"
                          className="mg-icon-btn"
                          title="删除流水"
                          onClick={() => onDeleteTransaction(tx.id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};
