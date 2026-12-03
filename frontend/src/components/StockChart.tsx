import React, { useMemo, useState } from 'react';
import type { KlinePoint, TimelinePoint } from '../types/domain';
import { formatPercent, formatPrice } from '../utils/format';

interface StockChartProps {
  mode: 'timeline' | 'daily' | 'weekly' | 'monthly';
  timeline: TimelinePoint[];
  kline: KlinePoint[];
  prevClose?: number;
  assetType?: string;
  loading: boolean;
}

export const StockChart: React.FC<StockChartProps> = ({
  mode,
  timeline,
  kline,
  prevClose,
  assetType,
  loading,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 372;
  const height = 186;
  const priceHeight = 132;
  const volTop = 144;
  const volHeight = 32;
  const padX = 6;
  const padTop = 10;

  const isTimeline = mode === 'timeline';

  const chartData = useMemo(() => {
    if (isTimeline) {
      if (timeline.length < 2) return null;
      const prices = timeline.map((p) => p.price);
      const ref = prevClose && prevClose > 0 ? prevClose : prices[0];
      const maxDev = Math.max(
        ...prices.map((p) => Math.abs(p - ref)),
        ref * 0.004
      );
      const minP = ref - maxDev * 1.15;
      const maxP = ref + maxDev * 1.15;
      const maxVol = Math.max(...timeline.map((p) => p.volume || 0), 1);
      return { minP, maxP, ref, maxVol, count: timeline.length };
    } else {
      if (kline.length < 2) return null;
      const highs = kline.flatMap((k) => [k.high, k.ma5 ?? k.high, k.ma10 ?? k.high, k.ma20 ?? k.high]);
      const lows = kline.flatMap((k) => [k.low, k.ma5 ?? k.low, k.ma10 ?? k.low, k.ma20 ?? k.low]);
      const minP = Math.min(...lows) * 0.992;
      const maxP = Math.max(...highs) * 1.008;
      const maxVol = Math.max(...kline.map((k) => k.volume || 0), 1);
      return { minP, maxP, ref: kline[0].open, maxVol, count: kline.length };
    }
  }, [isTimeline, timeline, kline, prevClose]);

  if (loading && !chartData) {
    return (
      <div className="empty-state" style={{ height }}>
        <span>加载中...</span>
      </div>
    );
  }

  if (!chartData) {
    return (
      <div className="empty-state" style={{ height }}>
        <span>暂无数据</span>
      </div>
    );
  }

  const { minP, maxP, ref, maxVol, count } = chartData;
  const rangeP = maxP - minP || 1;
  const xFor = (i: number) =>
    padX + (count > 1 ? (i / (count - 1)) * (width - padX * 2) : 0);
  const yFor = (p: number) =>
    padTop + (1 - (p - minP) / rangeP) * (priceHeight - padTop);

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const idx = Math.round(((relX - padX) / (width - padX * 2)) * (count - 1));
    setHoverIdx(Math.max(0, Math.min(count - 1, idx)));
  };

  const activeTimeline = isTimeline && hoverIdx !== null ? timeline[hoverIdx] : null;
  const activeBar = !isTimeline && hoverIdx !== null ? kline[hoverIdx] : kline[kline.length - 1];

  const buildLinePath = (vals: Array<number | null | undefined>) => {
    let d = '';
    vals.forEach((v, i) => {
      if (v === null || v === undefined || !Number.isFinite(v)) return;
      const cmd = d === '' ? 'M' : 'L';
      d += `${cmd}${xFor(i).toFixed(1)},${yFor(v).toFixed(1)} `;
    });
    return d;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {/* Hover Telemetry Strip */}
      <div
        className="num"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 10.5,
          color: 'var(--text-secondary)',
          minHeight: 16,
          gap: 6,
          flexWrap: 'wrap',
        }}
      >
        {isTimeline ? (
          activeTimeline ? (
            <>
              <span>{activeTimeline.time}</span>
              <span>价 {formatPrice(activeTimeline.price, assetType)}</span>
              {activeTimeline.avgPrice ? <span>均 {formatPrice(activeTimeline.avgPrice, assetType)}</span> : null}
              <span className={activeTimeline.price >= ref ? 'is-up' : 'is-down'}>
                {ref > 0 ? formatPercent(((activeTimeline.price - ref) / ref) * 100) : '--'}
              </span>
            </>
          ) : (
            <>
              <span>高 {formatPrice(maxP, assetType)}</span>
              <span>昨收 {formatPrice(ref, assetType)}</span>
              <span>低 {formatPrice(minP, assetType)}</span>
            </>
          )
        ) : activeBar ? (
          <>
            <span>{activeBar.date}</span>
            <span>开 {formatPrice(activeBar.open, assetType)}</span>
            <span>收 {formatPrice(activeBar.close, assetType)}</span>
            <span style={{ color: '#f59e0b' }}>MA5 {activeBar.ma5 ? activeBar.ma5.toFixed(2) : '--'}</span>
            <span style={{ color: '#38bdf8' }}>MA10 {activeBar.ma10 ? activeBar.ma10.toFixed(2) : '--'}</span>
            <span style={{ color: '#c084fc' }}>MA20 {activeBar.ma20 ? activeBar.ma20.toFixed(2) : '--'}</span>
          </>
        ) : null}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 'auto', display: 'block', cursor: 'crosshair' }}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id="stockgoAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Horizontal grid lines */}
        {[0.2, 0.5, 0.8].map((ratio) => {
          const y = padTop + ratio * (priceHeight - padTop);
          return (
            <line
              key={ratio}
              x1={padX}
              y1={y}
              x2={width - padX}
              y2={y}
              stroke="var(--border-subtle)"
              strokeWidth={0.8}
            />
          );
        })}

        {isTimeline ? (
          <>
            {/* Previous close dashed baseline */}
            <line
              x1={padX}
              y1={yFor(ref)}
              x2={width - padX}
              y2={yFor(ref)}
              stroke="var(--border-strong)"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
            {/* Area fill */}
            <path
              d={`${buildLinePath(timeline.map((p) => p.price))} L${xFor(count - 1).toFixed(1)},${priceHeight} L${xFor(0).toFixed(1)},${priceHeight} Z`}
              fill="url(#stockgoAreaGrad)"
            />
            {/* Avg price yellow curve */}
            <path
              d={buildLinePath(timeline.map((p) => p.avgPrice))}
              fill="none"
              stroke="#f59e0b"
              strokeWidth={1}
              opacity={0.75}
            />
            {/* Intraday main line */}
            <path
              d={buildLinePath(timeline.map((p) => p.price))}
              fill="none"
              stroke="var(--accent)"
              strokeWidth={1.7}
              strokeLinejoin="round"
            />
            {/* Volume bars */}
            {timeline.map((p, i) => {
              const h = ((p.volume || 0) / maxVol) * volHeight;
              const prev = i > 0 ? timeline[i - 1].price : ref;
              return (
                <rect
                  key={i}
                  x={xFor(i) - 0.8}
                  y={volTop + (volHeight - h)}
                  width={Math.max(1.2, (width - padX * 2) / count - 0.6)}
                  height={Math.max(0.5, h)}
                  fill={p.price >= prev ? 'var(--up)' : 'var(--down)'}
                  opacity={0.45}
                />
              );
            })}
          </>
        ) : (
          <>
            {/* Candlesticks + volume */}
            {kline.map((bar, i) => {
              const cx = xFor(i);
              const isRise = bar.close >= bar.open;
              const color = isRise ? 'var(--up)' : 'var(--down)';
              const candleW = Math.max(2, Math.min(7, ((width - padX * 2) / count) * 0.65));
              const bodyTop = yFor(Math.max(bar.open, bar.close));
              const bodyBot = yFor(Math.min(bar.open, bar.close));
              const volH = ((bar.volume || 0) / maxVol) * volHeight;

              return (
                <g key={bar.date}>
                  <line
                    x1={cx}
                    y1={yFor(bar.high)}
                    x2={cx}
                    y2={yFor(bar.low)}
                    stroke={color}
                    strokeWidth={1}
                  />
                  <rect
                    x={cx - candleW / 2}
                    y={bodyTop}
                    width={candleW}
                    height={Math.max(1.2, bodyBot - bodyTop)}
                    fill={color}
                    rx={0.8}
                  />
                  <rect
                    x={cx - candleW / 2}
                    y={volTop + (volHeight - volH)}
                    width={candleW}
                    height={Math.max(0.6, volH)}
                    fill={color}
                    opacity={0.45}
                  />
                </g>
              );
            })}

            {/* Moving Averages */}
            <path d={buildLinePath(kline.map((k) => k.ma5))} fill="none" stroke="#f59e0b" strokeWidth={1.1} />
            <path d={buildLinePath(kline.map((k) => k.ma10))} fill="none" stroke="#38bdf8" strokeWidth={1.1} />
            <path d={buildLinePath(kline.map((k) => k.ma20))} fill="none" stroke="#c084fc" strokeWidth={1.1} />
          </>
        )}

        {/* Interactive Crosshair */}
        {hoverIdx !== null && (
          <line
            x1={xFor(hoverIdx)}
            y1={padTop}
            x2={xFor(hoverIdx)}
            y2={volTop + volHeight}
            stroke="var(--text-muted)"
            strokeWidth={0.9}
            strokeDasharray="3 3"
          />
        )}
      </svg>
    </div>
  );
};
