import React from 'react';
import type { LiveQuote } from '../types/domain';
import { formatPercent, formatPrice, trendClass } from '../utils/format';

interface IndexRibbonProps {
  indices: LiveQuote[];
  loading: boolean;
  variant?: 'ticker' | 'strip';
}

export const IndexRibbon: React.FC<IndexRibbonProps> = ({
  indices,
  loading,
  variant = 'ticker',
}) => {
  if (indices.length === 0 && !loading) return null;

  const renderItem = (idx: LiveQuote, keyPrefix: string) => {
    const cls = trendClass(idx.changePercent);
    return (
      <span
        key={`${keyPrefix}-${idx.symbol}`}
        className="mg-ticker-item"
        title={`${idx.name} (${idx.symbol})`}
      >
        <span className="mg-ticker-name">{idx.name}</span>
        <span className={`mg-ticker-price num ${cls}`}>
          {idx.price > 0 ? formatPrice(idx.price) : loading ? '...' : '--'}
        </span>
        <span className={`mg-ticker-pct num ${cls}`}>
          {idx.price > 0 ? formatPercent(idx.changePercent) : '--'}
        </span>
      </span>
    );
  };

  if (variant === 'strip') {
    return (
      <div className="mg-ticker-strip" aria-label="主要指数行情">
        {indices.map((idx) => renderItem(idx, 's'))}
      </div>
    );
  }

  return (
    <div className="mg-ticker" aria-label="主要指数行情">
      <div className="mg-ticker-track">
        <div className="mg-ticker-group">
          {indices.map((idx) => renderItem(idx, 'a'))}
        </div>
        <div className="mg-ticker-group" aria-hidden="true">
          {indices.map((idx) => renderItem(idx, 'b'))}
        </div>
      </div>
    </div>
  );
};
