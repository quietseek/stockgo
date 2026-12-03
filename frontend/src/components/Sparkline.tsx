import React from 'react';
import type { TimelinePoint } from '../types/domain';

interface SparklineProps {
  points: TimelinePoint[];
  prevClose?: number;
  trend: 'is-up' | 'is-down' | 'is-flat';
  width?: number;
  height?: number;
}

export const Sparkline: React.FC<SparklineProps> = ({
  points,
  prevClose,
  trend,
  width = 68,
  height = 26,
}) => {
  if (!points || points.length < 2) {
    return (
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
        <line
          x1={2}
          y1={height / 2}
          x2={width - 2}
          y2={height / 2}
          stroke="var(--border-strong)"
          strokeWidth={1.2}
          strokeDasharray="2 3"
        />
      </svg>
    );
  }

  const values = points.map((p) => p.price);
  const minVal = Math.min(...values, ...(prevClose && prevClose > 0 ? [prevClose] : []));
  const maxVal = Math.max(...values, ...(prevClose && prevClose > 0 ? [prevClose] : []));
  const range = maxVal - minVal || 1;
  const pad = 2;

  const coords = values.map((v, i) => {
    const x = pad + (i / (values.length - 1)) * (width - pad * 2);
    const y = pad + (1 - (v - minVal) / range) * (height - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const stroke =
    trend === 'is-up' ? 'var(--up)' : trend === 'is-down' ? 'var(--down)' : 'var(--text-muted)';
  const refY =
    prevClose && prevClose > 0
      ? pad + (1 - (prevClose - minVal) / range) * (height - pad * 2)
      : null;

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {refY !== null && (
        <line
          x1={pad}
          y1={refY}
          x2={width - pad}
          y2={refY}
          stroke="var(--border-strong)"
          strokeWidth={0.8}
          strokeDasharray="2 2"
        />
      )}
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth={1.5}
        strokeLinejoin="round"
        strokeLinecap="round"
        points={coords.join(' ')}
      />
    </svg>
  );
};
