import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BaselineSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { RotateCcw } from 'lucide-react';
import type {
  ChartMode,
  KlinePoint,
  PriceLevel,
  TimelinePoint,
  Transaction,
} from '../types/domain';
import { formatCompactNumber, formatPercent, formatPrice, trendClass } from '../utils/format';
import { PRICE_LEVEL_META } from '../utils/priceLevels';

export type MainOverlayMode = 'ma' | 'boll' | 'none';
export type SubIndicatorMode = 'none' | 'macd' | 'kdj' | 'rsi';

interface StockChartProps {
  mode: ChartMode;
  timeline: TimelinePoint[];
  kline: KlinePoint[];
  prevClose?: number;
  costPrice?: number;
  transactions?: Transaction[];
  priceLevels?: PriceLevel[];
  assetType?: string;
  loading: boolean;
  overlay?: MainOverlayMode;
  showVolume?: boolean;
  showCostLine?: boolean;
  showTradeMarkers?: boolean;
  showAILevels?: boolean;
  subIndicator?: SubIndicatorMode;
  height?: number;
}

interface HoverTelemetry {
  label: string;
  price?: number;
  avgPrice?: number | null;
  open?: number;
  high?: number;
  low?: number;
  close?: number;
  changePct?: number | null;
  turnoverRate?: number | null;
  volume?: number;
  ma5?: number | null;
  ma10?: number | null;
  ma20?: number | null;
  ma60?: number | null;
  bollUpper?: number | null;
  bollMid?: number | null;
  bollLower?: number | null;
  dif?: number | null;
  dea?: number | null;
  macdBar?: number | null;
  kdjK?: number | null;
  kdjD?: number | null;
  kdjJ?: number | null;
  rsi6?: number | null;
  rsi12?: number | null;
  rsi24?: number | null;
}

function readThemePalette() {
  const cs = getComputedStyle(document.documentElement);
  const theme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  const get = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;
  return {
    theme,
    bg: 'transparent',
    text: get('--text-muted', theme === 'dark' ? '#7c7f86' : '#888888'),
    border: get('--border-subtle', theme === 'dark' ? '#2b2d32' : '#eeeeee'),
    grid: theme === 'dark' ? 'rgba(255, 255, 255, 0.04)' : 'rgba(15, 23, 42, 0.05)',
    crosshair: theme === 'dark' ? 'rgba(255, 255, 255, 0.26)' : 'rgba(15, 23, 42, 0.25)',
    labelBg: theme === 'dark' ? '#2a2c31' : '#e8eaef',
    up: get('--up', '#ef4b52'),
    down: get('--down', '#16b873'),
  };
}

function withAlpha(hexOrRgb: string, alpha: number): string {
  const s = hexOrRgb.trim();
  if (s.startsWith('#') && (s.length === 7 || s.length === 4)) {
    const full =
      s.length === 4
        ? `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`
        : s;
    const r = parseInt(full.slice(1, 3), 16);
    const g = parseInt(full.slice(3, 5), 16);
    const b = parseInt(full.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return s;
}

/** Converts HH:MM (or YYYY-MM-DD HH:MM) to strictly ascending UTC seconds for intraday axis. */
function parseTimelineTimestamp(raw: string, index: number): UTCTimestamp {
  const clean = raw.trim();
  const timePart = clean.includes(' ') ? clean.split(' ').pop() || clean : clean;
  const m = timePart.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (m) {
    const hh = Number(m[1]);
    const mm = Number(m[2]);
    const ss = m[3] ? Number(m[3]) : 0;
    return (Date.UTC(2026, 0, 2, hh, mm, ss) / 1000) as UTCTimestamp;
  }
  const parsed = Date.parse(clean);
  if (Number.isFinite(parsed)) {
    return Math.floor(parsed / 1000) as UTCTimestamp;
  }
  return (Date.UTC(2026, 0, 2, 9, 30, 0) / 1000 + index * 60) as UTCTimestamp;
}

/** Converts YYYY-MM-DD HH:MM (market wall-clock) to UTC seconds so axis renders exact local market time. */
function parseMinuteTimestamp(raw: string): UTCTimestamp | null {
  const m = raw.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (m) {
    const ms = Date.UTC(
      Number(m[1]),
      Number(m[2]) - 1,
      Number(m[3]),
      Number(m[4]),
      Number(m[5]),
      m[6] ? Number(m[6]) : 0
    );
    return Math.floor(ms / 1000) as UTCTimestamp;
  }
  const parsed = Date.parse(raw);
  if (Number.isFinite(parsed)) {
    return Math.floor(parsed / 1000) as UTCTimestamp;
  }
  return null;
}

/** Converts YYYY-MM-DD (or YYYYMMDD) to YYYY-MM-DD business day string for lightweight-charts. */
function normalizeBusinessDay(raw: string): string | null {
  const s = raw.trim().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 8) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
  }
  return null;
}

export const StockChart: React.FC<StockChartProps> = ({
  mode,
  timeline,
  kline,
  prevClose,
  costPrice,
  transactions = [],
  priceLevels = [],
  assetType,
  loading,
  overlay = 'ma',
  showVolume = true,
  showCostLine = true,
  showTradeMarkers = true,
  showAILevels = true,
  subIndicator = 'macd',
  height = 330,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const [hoverInfo, setHoverInfo] = useState<HoverTelemetry | null>(null);
  const [themeRevision, setThemeRevision] = useState(0);

  const isTimeline = mode === 'timeline';
  const isMinuteKline = mode === '5m' || mode === '15m' || mode === '60m';

  // Observe dark/light theme and CN/US color-scheme attribute toggles on <html>.
  useEffect(() => {
    const obs = new MutationObserver(() => setThemeRevision((v) => v + 1));
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-color-scheme'],
    });
    return () => obs.disconnect();
  }, []);

  // Deduplicated, strictly ascending prepared datasets
  const preparedTimeline = useMemo(() => {
    const map = new Map<number, TimelinePoint>();
    timeline.forEach((pt, idx) => {
      if (!Number.isFinite(pt.price) || pt.price <= 0) return;
      const ts = parseTimelineTimestamp(pt.time, idx);
      map.set(Number(ts), pt);
    });
    return Array.from(map.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([ts, pt]) => ({ ts: ts as UTCTimestamp, pt }));
  }, [timeline]);

  const preparedKline = useMemo(() => {
    if (isMinuteKline) {
      const map = new Map<number, KlinePoint>();
      for (const bar of kline) {
        if (!Number.isFinite(bar.close)) continue;
        const ts = parseMinuteTimestamp(bar.date);
        if (ts == null) continue;
        map.set(Number(ts), bar);
      }
      return Array.from(map.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([ts, bar]) => ({ time: ts as Time, key: String(ts), bar }));
    }

    const map = new Map<string, KlinePoint>();
    for (const bar of kline) {
      const day = normalizeBusinessDay(bar.date);
      if (!day || !Number.isFinite(bar.close)) continue;
      map.set(day, bar);
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([day, bar]) => ({ time: day as Time, key: day, bar }));
  }, [kline, isMinuteKline]);

  const hasData = isTimeline ? preparedTimeline.length >= 2 : preparedKline.length >= 2;
  const hasSubPane = !isTimeline && subIndicator !== 'none';
  const effectiveHeight = hasSubPane ? height + 114 : height;

  // Default telemetry (latest point when not hovering)
  const defaultTelemetry = useMemo<HoverTelemetry | null>(() => {
    if (isTimeline) {
      const last = preparedTimeline[preparedTimeline.length - 1]?.pt;
      if (!last) return null;
      const ref = prevClose && prevClose > 0 ? prevClose : preparedTimeline[0].pt.price;
      const pct = ref > 0 ? ((last.price - ref) / ref) * 100 : 0;
      return {
        label: last.time,
        price: last.price,
        avgPrice: last.avgPrice,
        changePct: pct,
        volume: last.volume,
      };
    }
    const last = preparedKline[preparedKline.length - 1]?.bar;
    if (!last) return null;
    return {
      label: last.date,
      open: last.open,
      high: last.high,
      low: last.low,
      close: last.close,
      changePct:
        last.changePercent ?? (last.open > 0 ? ((last.close - last.open) / last.open) * 100 : 0),
      turnoverRate: last.turnoverRate,
      volume: last.volume,
      ma5: last.ma5,
      ma10: last.ma10,
      ma20: last.ma20,
      ma60: last.ma60,
      bollUpper: last.bollUpper,
      bollMid: last.bollMid,
      bollLower: last.bollLower,
      dif: last.macdDif,
      dea: last.macdDea,
      macdBar: last.macdBar,
      kdjK: last.kdjK,
      kdjD: last.kdjD,
      kdjJ: last.kdjJ,
      rsi6: last.rsi6,
      rsi12: last.rsi12,
      rsi24: last.rsi24,
    };
  }, [isTimeline, preparedTimeline, preparedKline, prevClose]);

  useEffect(() => {
    setHoverInfo(null);
    const el = containerRef.current;
    if (!el || !hasData) return;

    const palette = readThemePalette();
    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: palette.bg },
        textColor: palette.text,
        fontFamily: 'JetBrains Mono, SF Mono, Consolas, ui-monospace, monospace',
        fontSize: 11,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: palette.grid },
        horzLines: { color: palette.grid },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: palette.crosshair,
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: palette.labelBg,
        },
        horzLine: {
          color: palette.crosshair,
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: palette.labelBg,
        },
      },
      rightPriceScale: {
        borderColor: palette.border,
        scaleMargins: {
          top: 0.08,
          bottom: showVolume ? 0.22 : 0.08,
        },
      },
      timeScale: {
        borderColor: palette.border,
        timeVisible: isTimeline || isMinuteKline,
        secondsVisible: false,
        rightOffset: isTimeline ? 0 : 2,
        fixLeftEdge: true,
        fixRightEdge: true,
        barSpacing: isTimeline ? 3.5 : 8.5,
        minBarSpacing: 1.5,
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: false,
      },
      handleScale: {
        axisPressedMouseMove: true,
        mouseWheel: true,
        pinch: true,
      },
    });
    chartRef.current = chart;

    const precision = assetType === 'fund' || assetType === 'etf' ? 3 : 2;
    const minMove = precision === 3 ? 0.001 : 0.01;

    if (isTimeline) {
      const refPrice =
        prevClose && prevClose > 0 ? prevClose : preparedTimeline[0]?.pt.price || 0;

      const baseSeries = chart.addSeries(BaselineSeries, {
        baseValue: { type: 'price', price: refPrice },
        topLineColor: palette.up,
        topFillColor1: withAlpha(palette.up, 0.22),
        topFillColor2: withAlpha(palette.up, 0.02),
        bottomLineColor: palette.down,
        bottomFillColor1: withAlpha(palette.down, 0.02),
        bottomFillColor2: withAlpha(palette.down, 0.22),
        lineWidth: 2,
        priceFormat: { type: 'price', precision, minMove },
      });

      baseSeries.setData(
        preparedTimeline.map(({ ts, pt }) => ({
          time: ts,
          value: pt.price,
        }))
      );

      if (refPrice > 0) {
        baseSeries.createPriceLine({
          price: refPrice,
          color: palette.text,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: '昨收',
        });
      }

      if (showCostLine && costPrice && costPrice > 0) {
        baseSeries.createPriceLine({
          price: costPrice,
          color: '#f59e0b',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: '成本',
        });
      }

      // Intraday average price line
      const avgData = preparedTimeline
        .filter(({ pt }) => pt.avgPrice != null && Number.isFinite(pt.avgPrice) && pt.avgPrice > 0)
        .map(({ ts, pt }) => ({ time: ts, value: pt.avgPrice as number }));
      if (avgData.length >= 2) {
        const avgSeries = chart.addSeries(LineSeries, {
          color: '#f59e0b',
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        });
        avgSeries.setData(avgData);
      }

      if (showVolume) {
        const volSeries = chart.addSeries(HistogramSeries, {
          priceFormat: { type: 'volume' },
          priceScaleId: 'vol',
          lastValueVisible: false,
          priceLineVisible: false,
        });
        chart.priceScale('vol').applyOptions({
          scaleMargins: { top: 0.82, bottom: 0 },
          visible: false,
        });
        volSeries.setData(
          preparedTimeline.map(({ ts, pt }, idx) => {
            const prevP = idx > 0 ? preparedTimeline[idx - 1].pt.price : refPrice;
            const isUp = pt.price >= prevP;
            return {
              time: ts,
              value: Math.max(0, pt.volume || 0),
              color: withAlpha(isUp ? palette.up : palette.down, 0.38),
            };
          })
        );
      }

      const byTs = new Map<number, TimelinePoint>(
        preparedTimeline.map(({ ts, pt }) => [Number(ts), pt])
      );
      chart.subscribeCrosshairMove((param) => {
        if (!param.time) {
          setHoverInfo(null);
          return;
        }
        const pt = byTs.get(Number(param.time));
        if (!pt) return;
        const pct = refPrice > 0 ? ((pt.price - refPrice) / refPrice) * 100 : 0;
        setHoverInfo({
          label: pt.time,
          price: pt.price,
          avgPrice: pt.avgPrice,
          changePct: pct,
          volume: pt.volume,
        });
      });
    } else {
      // K-line Candlestick Series
      const candleSeries = chart.addSeries(CandlestickSeries, {
        upColor: palette.up,
        downColor: palette.down,
        borderUpColor: palette.up,
        borderDownColor: palette.down,
        wickUpColor: palette.up,
        wickDownColor: palette.down,
        priceFormat: { type: 'price', precision, minMove },
      });

      candleSeries.setData(
        preparedKline.map(({ time, bar }) => ({
          time,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
        }))
      );

      // User holding average cost line
      if (showCostLine && costPrice && costPrice > 0) {
        candleSeries.createPriceLine({
          price: costPrice,
          color: '#f59e0b',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: '持仓成本',
        });
      }

      if (showAILevels && priceLevels.length > 0) {
        for (const lvl of priceLevels) {
          if (!Number.isFinite(lvl.price) || lvl.price <= 0) continue;
          const meta = PRICE_LEVEL_META[lvl.kind] || PRICE_LEVEL_META.support;
          candleSeries.createPriceLine({
            price: lvl.price,
            color: meta.color,
            lineWidth: 1,
            lineStyle: lvl.kind === 'stop_loss' ? LineStyle.Dotted : LineStyle.LargeDashed,
            axisLabelVisible: true,
            title: lvl.label || meta.shortLabel,
          });
        }
      }

      // User Buy/Sell trade markers on daily/weekly/monthly candlesticks
      if (showTradeMarkers && !isMinuteKline && transactions.length > 0 && preparedKline.length > 0) {
        const barDays = preparedKline.map((k) => k.key);
        const markers: SeriesMarker<Time>[] = [];
        for (const tx of transactions) {
          if (tx.type !== 'buy' && tx.type !== 'sell') continue;
          const txDay = normalizeBusinessDay(tx.executedAt);
          if (!txDay) continue;
          // Match exact bar date or first trading bar on/after txDay within chart range
          if (txDay < barDays[0] || txDay > barDays[barDays.length - 1]) continue;
          const matchedDay = barDays.find((d) => d >= txDay);
          if (!matchedDay) continue;
          markers.push({
            time: matchedDay as Time,
            position: tx.type === 'buy' ? 'belowBar' : 'aboveBar',
            color: tx.type === 'buy' ? palette.up : palette.down,
            shape: tx.type === 'buy' ? 'arrowUp' : 'arrowDown',
            text: tx.type === 'buy' ? 'B' : 'S',
          });
        }
        if (markers.length > 0) {
          markers.sort((a, b) => String(a.time).localeCompare(String(b.time)));
          createSeriesMarkers(candleSeries, markers);
        }
      }

      // Main chart overlay: MA(5/10/20/60) or BOLL(Upper/Mid/Lower)
      if (overlay === 'ma') {
        const maConfigs: Array<{ key: 'ma5' | 'ma10' | 'ma20' | 'ma60'; color: string }> = [
          { key: 'ma5', color: '#f59e0b' },
          { key: 'ma10', color: '#3b82f6' },
          { key: 'ma20', color: '#a855f7' },
          { key: 'ma60', color: '#06b6d4' },
        ];
        for (const cfg of maConfigs) {
          const pts = preparedKline
            .filter(({ bar }) => bar[cfg.key] != null && Number.isFinite(bar[cfg.key]))
            .map(({ time, bar }) => ({ time, value: bar[cfg.key] as number }));
          if (pts.length >= 2) {
            const s = chart.addSeries(LineSeries, {
              color: cfg.color,
              lineWidth: 1,
              priceLineVisible: false,
              lastValueVisible: false,
              crosshairMarkerVisible: false,
            });
            s.setData(pts);
          }
        }
      } else if (overlay === 'boll') {
        const bollConfigs: Array<{
          key: 'bollUpper' | 'bollMid' | 'bollLower';
          color: string;
          style: LineStyle;
        }> = [
          { key: 'bollUpper', color: '#f59e0b', style: LineStyle.Solid },
          { key: 'bollMid', color: '#3b82f6', style: LineStyle.Dashed },
          { key: 'bollLower', color: '#a855f7', style: LineStyle.Solid },
        ];
        for (const cfg of bollConfigs) {
          const pts = preparedKline
            .filter(({ bar }) => bar[cfg.key] != null && Number.isFinite(bar[cfg.key]))
            .map(({ time, bar }) => ({ time, value: bar[cfg.key] as number }));
          if (pts.length >= 2) {
            const s = chart.addSeries(LineSeries, {
              color: cfg.color,
              lineWidth: 1,
              lineStyle: cfg.style,
              priceLineVisible: false,
              lastValueVisible: false,
              crosshairMarkerVisible: false,
            });
            s.setData(pts);
          }
        }
      }

      if (showVolume) {
        const volSeries = chart.addSeries(HistogramSeries, {
          priceFormat: { type: 'volume' },
          priceScaleId: 'vol',
          lastValueVisible: false,
          priceLineVisible: false,
        });
        chart.priceScale('vol').applyOptions({
          scaleMargins: { top: 0.82, bottom: 0 },
          visible: false,
        });
        volSeries.setData(
          preparedKline.map(({ time, bar }) => ({
            time,
            value: Math.max(0, bar.volume || 0),
            color: withAlpha(bar.close >= bar.open ? palette.up : palette.down, 0.42),
          }))
        );
      }

      // Synchronized Sub-Indicator Pane (paneIndex = 1): MACD / KDJ / RSI
      if (subIndicator === 'macd') {
        const macdBars = preparedKline
          .filter(({ bar }) => bar.macdBar != null && Number.isFinite(bar.macdBar))
          .map(({ time, bar }) => ({
            time,
            value: bar.macdBar as number,
            color: withAlpha((bar.macdBar as number) >= 0 ? palette.up : palette.down, 0.72),
          }));
        const difPts = preparedKline
          .filter(({ bar }) => bar.macdDif != null && Number.isFinite(bar.macdDif))
          .map(({ time, bar }) => ({ time, value: bar.macdDif as number }));
        const deaPts = preparedKline
          .filter(({ bar }) => bar.macdDea != null && Number.isFinite(bar.macdDea))
          .map(({ time, bar }) => ({ time, value: bar.macdDea as number }));

        if (macdBars.length >= 2) {
          const macdHist = chart.addSeries(
            HistogramSeries,
            { priceLineVisible: false, lastValueVisible: false },
            1
          );
          macdHist.setData(macdBars);

          if (difPts.length >= 2) {
            const difLine = chart.addSeries(
              LineSeries,
              {
                color: '#f59e0b',
                lineWidth: 1,
                priceLineVisible: false,
                lastValueVisible: false,
                crosshairMarkerVisible: false,
              },
              1
            );
            difLine.setData(difPts);
          }
          if (deaPts.length >= 2) {
            const deaLine = chart.addSeries(
              LineSeries,
              {
                color: '#3b82f6',
                lineWidth: 1,
                priceLineVisible: false,
                lastValueVisible: false,
                crosshairMarkerVisible: false,
              },
              1
            );
            deaLine.setData(deaPts);
          }
          const panes = chart.panes();
          if (panes.length > 1) {
            panes[1].setHeight(102);
          }
        }
      } else if (subIndicator === 'kdj') {
        const kPts = preparedKline
          .filter(({ bar }) => bar.kdjK != null && Number.isFinite(bar.kdjK))
          .map(({ time, bar }) => ({ time, value: bar.kdjK as number }));
        const dPts = preparedKline
          .filter(({ bar }) => bar.kdjD != null && Number.isFinite(bar.kdjD))
          .map(({ time, bar }) => ({ time, value: bar.kdjD as number }));
        const jPts = preparedKline
          .filter(({ bar }) => bar.kdjJ != null && Number.isFinite(bar.kdjJ))
          .map(({ time, bar }) => ({ time, value: bar.kdjJ as number }));

        if (kPts.length >= 2) {
          const kLine = chart.addSeries(
            LineSeries,
            {
              color: '#f59e0b',
              lineWidth: 1,
              priceLineVisible: false,
              lastValueVisible: false,
              crosshairMarkerVisible: false,
            },
            1
          );
          kLine.setData(kPts);
          kLine.createPriceLine({
            price: 80,
            color: withAlpha(palette.up, 0.4),
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: false,
            title: '',
          });
          kLine.createPriceLine({
            price: 20,
            color: withAlpha(palette.down, 0.4),
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: false,
            title: '',
          });

          if (dPts.length >= 2) {
            const dLine = chart.addSeries(
              LineSeries,
              {
                color: '#3b82f6',
                lineWidth: 1,
                priceLineVisible: false,
                lastValueVisible: false,
                crosshairMarkerVisible: false,
              },
              1
            );
            dLine.setData(dPts);
          }
          if (jPts.length >= 2) {
            const jLine = chart.addSeries(
              LineSeries,
              {
                color: '#a855f7',
                lineWidth: 1,
                priceLineVisible: false,
                lastValueVisible: false,
                crosshairMarkerVisible: false,
              },
              1
            );
            jLine.setData(jPts);
          }
          const panes = chart.panes();
          if (panes.length > 1) {
            panes[1].setHeight(102);
          }
        }
      } else if (subIndicator === 'rsi') {
        const r6Pts = preparedKline
          .filter(({ bar }) => bar.rsi6 != null && Number.isFinite(bar.rsi6))
          .map(({ time, bar }) => ({ time, value: bar.rsi6 as number }));
        const r12Pts = preparedKline
          .filter(({ bar }) => bar.rsi12 != null && Number.isFinite(bar.rsi12))
          .map(({ time, bar }) => ({ time, value: bar.rsi12 as number }));
        const r24Pts = preparedKline
          .filter(({ bar }) => bar.rsi24 != null && Number.isFinite(bar.rsi24))
          .map(({ time, bar }) => ({ time, value: bar.rsi24 as number }));

        if (r6Pts.length >= 2) {
          const r6Line = chart.addSeries(
            LineSeries,
            {
              color: '#f59e0b',
              lineWidth: 1,
              priceLineVisible: false,
              lastValueVisible: false,
              crosshairMarkerVisible: false,
            },
            1
          );
          r6Line.setData(r6Pts);
          r6Line.createPriceLine({
            price: 70,
            color: withAlpha(palette.up, 0.4),
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: false,
            title: '',
          });
          r6Line.createPriceLine({
            price: 30,
            color: withAlpha(palette.down, 0.4),
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: false,
            title: '',
          });

          if (r12Pts.length >= 2) {
            const r12Line = chart.addSeries(
              LineSeries,
              {
                color: '#3b82f6',
                lineWidth: 1,
                priceLineVisible: false,
                lastValueVisible: false,
                crosshairMarkerVisible: false,
              },
              1
            );
            r12Line.setData(r12Pts);
          }
          if (r24Pts.length >= 2) {
            const r24Line = chart.addSeries(
              LineSeries,
              {
                color: '#a855f7',
                lineWidth: 1,
                priceLineVisible: false,
                lastValueVisible: false,
                crosshairMarkerVisible: false,
              },
              1
            );
            r24Line.setData(r24Pts);
          }
          const panes = chart.panes();
          if (panes.length > 1) {
            panes[1].setHeight(102);
          }
        }
      }

      const byKey = new Map<string, KlinePoint>(
        preparedKline.map(({ key, bar }) => [key, bar])
      );
      chart.subscribeCrosshairMove((param) => {
        if (!param.time) {
          setHoverInfo(null);
          return;
        }
        const bar = byKey.get(String(param.time));
        if (!bar) return;
        setHoverInfo({
          label: bar.date,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          changePct:
            bar.changePercent ?? (bar.open > 0 ? ((bar.close - bar.open) / bar.open) * 100 : 0),
          turnoverRate: bar.turnoverRate,
          volume: bar.volume,
          ma5: bar.ma5,
          ma10: bar.ma10,
          ma20: bar.ma20,
          ma60: bar.ma60,
          bollUpper: bar.bollUpper,
          bollMid: bar.bollMid,
          bollLower: bar.bollLower,
          dif: bar.macdDif,
          dea: bar.macdDea,
          macdBar: bar.macdBar,
          kdjK: bar.kdjK,
          kdjD: bar.kdjD,
          kdjJ: bar.kdjJ,
          rsi6: bar.rsi6,
          rsi12: bar.rsi12,
          rsi24: bar.rsi24,
        });
      });
    }

    chart.timeScale().fitContent();

    return () => {
      chartRef.current = null;
      chart.remove();
    };
  }, [
    hasData,
    isTimeline,
    isMinuteKline,
    preparedTimeline,
    preparedKline,
    prevClose,
    costPrice,
    transactions,
    priceLevels,
    assetType,
    overlay,
    showVolume,
    showCostLine,
    showTradeMarkers,
    showAILevels,
    subIndicator,
    themeRevision,
  ]);

  if (loading && !hasData) {
    return (
      <div className="mg-chart-empty" style={{ height: effectiveHeight }}>
        正在加载专业行情图表...
      </div>
    );
  }

  if (!hasData) {
    return (
      <div className="mg-chart-empty" style={{ height: effectiveHeight }}>
        暂无{isTimeline ? '分时' : 'K线'}行情数据
      </div>
    );
  }

  const telemetry = hoverInfo || defaultTelemetry;

  return (
    <div className="mg-tv-chart-wrap">
      {/* Live Crosshair OHLCV + Indicator Legend */}
      <div className="mg-chart-legend-stack">
        <div className="mg-chart-legend num">
          <div className="mg-chart-legend-left">
            {telemetry && isTimeline && (
              <>
                <span className="mg-leg-dim">{telemetry.label}</span>
                {telemetry.price != null && (
                  <span>
                    价 <strong className={trendClass(telemetry.changePct)}>{formatPrice(telemetry.price, assetType)}</strong>
                  </span>
                )}
                {telemetry.avgPrice != null && telemetry.avgPrice > 0 && (
                  <span style={{ color: '#f59e0b' }}>
                    均 {formatPrice(telemetry.avgPrice, assetType)}
                  </span>
                )}
                {telemetry.changePct != null && (
                  <span className={trendClass(telemetry.changePct)}>
                    {formatPercent(telemetry.changePct)}
                  </span>
                )}
                {telemetry.volume != null && telemetry.volume > 0 && (
                  <span className="mg-leg-dim">量 {formatCompactNumber(telemetry.volume)}</span>
                )}
              </>
            )}

            {telemetry && !isTimeline && (
              <>
                <span className="mg-leg-dim">{telemetry.label}</span>
                {telemetry.open != null && (
                  <span>开 {formatPrice(telemetry.open, assetType)}</span>
                )}
                {telemetry.high != null && (
                  <span>高 {formatPrice(telemetry.high, assetType)}</span>
                )}
                {telemetry.low != null && (
                  <span>低 {formatPrice(telemetry.low, assetType)}</span>
                )}
                {telemetry.close != null && (
                  <span className={trendClass(telemetry.changePct)}>
                    收 <strong>{formatPrice(telemetry.close, assetType)}</strong>
                  </span>
                )}
                {telemetry.changePct != null && (
                  <span className={trendClass(telemetry.changePct)}>
                    {formatPercent(telemetry.changePct)}
                  </span>
                )}
                {telemetry.turnoverRate != null && (
                  <span className="mg-leg-dim">换 {telemetry.turnoverRate.toFixed(2)}%</span>
                )}
                {telemetry.volume != null && telemetry.volume > 0 && (
                  <span className="mg-leg-dim">量 {formatCompactNumber(telemetry.volume)}</span>
                )}
              </>
            )}
          </div>

          <button
            type="button"
            className="mg-chart-reset"
            title="重置缩放与视野"
            onClick={() => chartRef.current?.timeScale().fitContent()}
          >
            <RotateCcw size={12} />
          </button>
        </div>

        {/* Line 2: Colored Indicator Values */}
        {telemetry && !isTimeline && (overlay !== 'none' || subIndicator !== 'none') && (
          <div className="mg-chart-ind-legend num">
            {overlay === 'ma' && (
              <>
                {telemetry.ma5 != null && (
                  <span style={{ color: '#f59e0b' }}>MA5 {formatPrice(telemetry.ma5, assetType)}</span>
                )}
                {telemetry.ma10 != null && (
                  <span style={{ color: '#3b82f6' }}>MA10 {formatPrice(telemetry.ma10, assetType)}</span>
                )}
                {telemetry.ma20 != null && (
                  <span style={{ color: '#a855f7' }}>MA20 {formatPrice(telemetry.ma20, assetType)}</span>
                )}
                {telemetry.ma60 != null && (
                  <span style={{ color: '#06b6d4' }}>MA60 {formatPrice(telemetry.ma60, assetType)}</span>
                )}
              </>
            )}
            {overlay === 'boll' && (
              <>
                {telemetry.bollUpper != null && (
                  <span style={{ color: '#f59e0b' }}>
                    BOLL上 {formatPrice(telemetry.bollUpper, assetType)}
                  </span>
                )}
                {telemetry.bollMid != null && (
                  <span style={{ color: '#3b82f6' }}>
                    中 {formatPrice(telemetry.bollMid, assetType)}
                  </span>
                )}
                {telemetry.bollLower != null && (
                  <span style={{ color: '#a855f7' }}>
                    下 {formatPrice(telemetry.bollLower, assetType)}
                  </span>
                )}
              </>
            )}

            {subIndicator === 'macd' && telemetry.dif != null && (
              <span className={`mg-chart-subind-legend ${overlay !== 'none' ? 'has-divider' : ''}`}>
                <span style={{ color: '#f59e0b' }}>DIF {telemetry.dif.toFixed(2)}</span>
                {telemetry.dea != null && (
                  <span style={{ color: '#3b82f6' }}>DEA {telemetry.dea.toFixed(2)}</span>
                )}
                {telemetry.macdBar != null && (
                  <span className={trendClass(telemetry.macdBar)}>
                    MACD {telemetry.macdBar.toFixed(2)}
                  </span>
                )}
              </span>
            )}

            {subIndicator === 'kdj' && telemetry.kdjK != null && (
              <span className={`mg-chart-subind-legend ${overlay !== 'none' ? 'has-divider' : ''}`}>
                <span style={{ color: '#f59e0b' }}>K {telemetry.kdjK.toFixed(1)}</span>
                {telemetry.kdjD != null && (
                  <span style={{ color: '#3b82f6' }}>D {telemetry.kdjD.toFixed(1)}</span>
                )}
                {telemetry.kdjJ != null && (
                  <span style={{ color: '#a855f7' }}>J {telemetry.kdjJ.toFixed(1)}</span>
                )}
              </span>
            )}

            {subIndicator === 'rsi' && telemetry.rsi6 != null && (
              <span className={`mg-chart-subind-legend ${overlay !== 'none' ? 'has-divider' : ''}`}>
                <span style={{ color: '#f59e0b' }}>RSI6 {telemetry.rsi6.toFixed(1)}</span>
                {telemetry.rsi12 != null && (
                  <span style={{ color: '#3b82f6' }}>RSI12 {telemetry.rsi12.toFixed(1)}</span>
                )}
                {telemetry.rsi24 != null && (
                  <span style={{ color: '#a855f7' }}>RSI24 {telemetry.rsi24.toFixed(1)}</span>
                )}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Lightweight Charts Auto-Resizing HiDPI Canvas */}
      <div
        ref={containerRef}
        className="mg-tv-canvas"
        style={{ height: effectiveHeight }}
      />
    </div>
  );
};
