import React from 'react';
import type { LiveQuote } from '../types/domain';
import { formatPercent, formatPrice, trendClass } from '../utils/format';

interface IndexRibbonProps {
  indices: LiveQuote[];
  loading: boolean;
}

export const IndexRibbon: React.FC<IndexRibbonProps> = ({ indices, loading }) => {
  if (indices.length === 0 && !loading) return null;

  return (
    <div className="index-strip" aria-label="主要指数行情">
      {indices.map((idx) => {
        const cls = trendClass(idx.changePercent);
        return (
          <div key={idx.symbol} className="index-chip" title={`${idx.name} (${idx.symbol})`}>
            <span className="index-chip-name">{idx.name}</span>
            <span className={`index-chip-price num ${cls}`}>
              {idx.price > 0 ? formatPrice(idx.price) : loading ? '...' : '--'}
            </span>
            <span className={`index-chip-pct num ${cls}`}>
              {idx.price > 0 ? formatPercent(idx.changePercent) : '--'}
            </span>
          </div>
        );
      })}
    </div>
  );
};
