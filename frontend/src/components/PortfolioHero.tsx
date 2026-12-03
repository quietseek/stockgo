import React, { useMemo } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Plus,
} from 'lucide-react';
import type { FxRates, PortfolioSummary, WatchlistItem } from '../types/domain';
import { formatMoney, formatPercent, normalizeSymbolKey, trendClass } from '../utils/format';

interface PortfolioHeroProps {
  summary: PortfolioSummary;
  watchlist: WatchlistItem[];
  fxRates: FxRates;
  hideAmounts: boolean;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onToggleHide: () => void;
  onAddTransaction: () => void;
  onReviewPortfolioAI: () => void;
  onRefreshFX: () => void;
  fxRefreshing: boolean;
}

const ALLOCATION_COLORS = ['#64748b', '#8b5cf6', '#10b981', '#f59e0b', '#ec4899', '#06b6d4'];

/**
 * Ultra-slim Total Market Value card positioned at the bottom of the watchlist sidebar (Zone ③).
 */
export const PortfolioHero: React.FC<PortfolioHeroProps> = ({
  summary,
  watchlist,
  hideAmounts,
  collapsed,
  onToggleCollapse,
  onToggleHide,
  onAddTransaction,
}) => {
  const holdings = useMemo(
    () =>
      watchlist
        .map((w) => ({
          item: w,
          pos: summary.positions[normalizeSymbolKey(w.symbol)],
        }))
        .filter((x) => x.pos && x.pos.hasPosition && x.pos.weightPct > 0)
        .sort((a, b) => (b.pos?.weightPct ?? 0) - (a.pos?.weightPct ?? 0)),
    [watchlist, summary.positions]
  );

  const topSegments = holdings.slice(0, 5);
  const otherWeight = holdings.slice(5).reduce((acc, x) => acc + (x.pos?.weightPct ?? 0), 0);

  return (
    <section className="mg-asset-card" aria-label="账户总览卡片">
      <div className="mg-asset-compact-top">
        <div className="mg-asset-compact-left">
          <span className="mg-asset-value num">
            {formatMoney(summary.totalMarketValueCNY, 'CNY', { hide: hideAmounts })}
          </span>
          <span className={`mg-asset-today num ${trendClass(summary.todayPnlCNY)}`}>
            今 {formatMoney(summary.todayPnlCNY, 'CNY', {
              signed: true,
              hide: hideAmounts,
              compact: Math.abs(summary.todayPnlCNY) >= 1e5,
            })}
            <small>{formatPercent(summary.todayPnlPct)}</small>
          </span>
        </div>

        <div className="mg-asset-tools">
          <button
            type="button"
            className="mg-asset-btn"
            onClick={onToggleHide}
            title={hideAmounts ? '显示金额' : '隐藏金额'}
          >
            {hideAmounts ? <EyeOff size={12} /> : <Eye size={12} />}
          </button>
          <button
            type="button"
            className="mg-asset-btn"
            onClick={onAddTransaction}
            title="记一笔交易流水"
          >
            <Plus size={12.5} />
          </button>
          <button
            type="button"
            className="mg-asset-btn"
            onClick={onToggleCollapse}
            title={collapsed ? '展开持仓明细' : '收起持仓明细'}
          >
            {collapsed ? <ChevronUp size={12.5} /> : <ChevronDown size={12.5} />}
          </button>
        </div>
      </div>

      <div className="mg-asset-subline num">
        <span className="mg-leg-dim">
          总市值 CNY · {summary.holdingCount} 持仓
        </span>
        <span className={trendClass(summary.unrealizedPnlCNY)}>
          浮 {formatMoney(summary.unrealizedPnlCNY, 'CNY', {
            signed: true,
            hide: hideAmounts,
            compact: Math.abs(summary.unrealizedPnlCNY) >= 1e5,
          })}
        </span>
      </div>

      {!collapsed && (
        <div className="mg-asset-extra">
          <div className="mg-asset-extra-row">
            <span>持有成本</span>
            <span className="num">
              {formatMoney(summary.totalCostBasisCNY, 'CNY', { hide: hideAmounts })}
            </span>
          </div>
          <div className="mg-asset-extra-row">
            <span>累计已实现</span>
            <span className={`num ${trendClass(summary.realizedPnlCNY)}`}>
              {formatMoney(summary.realizedPnlCNY, 'CNY', { signed: true, hide: hideAmounts })}
            </span>
          </div>

          {topSegments.length > 0 && (
            <div className="asset-alloc-bar" style={{ marginTop: 3 }} aria-label="持仓仓位分布">
              {topSegments.map((seg, i) => (
                <div
                  key={seg.item.symbol}
                  className="allocation-seg"
                  style={{
                    width: `${seg.pos!.weightPct}%`,
                    background: ALLOCATION_COLORS[i % ALLOCATION_COLORS.length],
                  }}
                  title={`${seg.item.name}: ${seg.pos!.weightPct.toFixed(1)}%`}
                />
              ))}
              {otherWeight > 0.2 && (
                <div
                  className="allocation-seg"
                  style={{ width: `${otherWeight}%`, background: '#64748b' }}
                  title={`其他持仓: ${otherWeight.toFixed(1)}%`}
                />
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
