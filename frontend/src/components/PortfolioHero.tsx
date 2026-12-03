import React from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Plus,
  RefreshCw,
  Sparkles,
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

const ALLOCATION_COLORS = ['#4f8bff', '#8b5cf6', '#10b981', '#f59e0b', '#ec4899', '#06b6d4'];

export const PortfolioHero: React.FC<PortfolioHeroProps> = ({
  summary,
  watchlist,
  fxRates,
  hideAmounts,
  collapsed,
  onToggleCollapse,
  onToggleHide,
  onAddTransaction,
  onReviewPortfolioAI,
  onRefreshFX,
  fxRefreshing,
}) => {
  const holdings = watchlist
    .map((w) => ({
      item: w,
      pos: summary.positions[normalizeSymbolKey(w.symbol)],
    }))
    .filter((x) => x.pos && x.pos.hasPosition && x.pos.weightPct > 0)
    .sort((a, b) => (b.pos?.weightPct ?? 0) - (a.pos?.weightPct ?? 0));

  const topSegments = holdings.slice(0, 5);
  const otherWeight = holdings.slice(5).reduce((acc, x) => acc + (x.pos?.weightPct ?? 0), 0);

  if (collapsed) {
    return (
      <section className="asset-strip is-collapsed">
        <button
          type="button"
          className="asset-collapsed-summary"
          onClick={onToggleCollapse}
          title="展开资产概览"
        >
          <span className="asset-mini-label">总资产</span>
          <span className="asset-mini-value num">
            {formatMoney(summary.totalMarketValueCNY, 'CNY', {
              hide: hideAmounts,
              compact: summary.totalMarketValueCNY >= 1e6,
            })}
          </span>
          <span className={`asset-mini-pnl num ${trendClass(summary.todayPnlCNY)}`}>
            今 {formatMoney(summary.todayPnlCNY, 'CNY', { signed: true, hide: hideAmounts, compact: true })}
          </span>
        </button>

        <div className="asset-quick-actions">
          <button
            type="button"
            className="asset-icon-btn"
            onClick={onToggleHide}
            title={hideAmounts ? '显示金额' : '隐藏金额'}
          >
            {hideAmounts ? <EyeOff size={13} /> : <Eye size={13} />}
          </button>
          <button
            type="button"
            className="asset-icon-btn"
            onClick={onAddTransaction}
            title="记一笔"
          >
            <Plus size={14} />
          </button>
          <button
            type="button"
            className="asset-icon-btn"
            onClick={onReviewPortfolioAI}
            title="AI 洞察"
          >
            <Sparkles size={13} />
          </button>
          <button
            type="button"
            className="asset-icon-btn"
            onClick={onToggleCollapse}
            title="展开资产概览"
          >
            <ChevronDown size={14} />
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="asset-strip">
      <div className="asset-strip-head">
        <div className="asset-title-group">
          <span className="asset-label">总市值 (CNY)</span>
          <button
            type="button"
            className="asset-icon-btn is-subtle"
            onClick={onToggleHide}
            title={hideAmounts ? '显示金额' : '隐藏金额'}
          >
            {hideAmounts ? <EyeOff size={12.5} /> : <Eye size={12.5} />}
          </button>
          <button
            type="button"
            className="asset-fx-btn num"
            onClick={onRefreshFX}
            title={`刷新汇率 · USD ${fxRates.USD.toFixed(2)} / HKD ${fxRates.HKD.toFixed(3)}`}
          >
            <RefreshCw size={10} className={fxRefreshing ? 'spin' : ''} />
            <span>{fxRates.USD.toFixed(2)}</span>
          </button>
        </div>

        <div className="asset-quick-actions">
          <button
            type="button"
            className="asset-pill-btn"
            onClick={onAddTransaction}
            title="记一笔交易流水"
          >
            <Plus size={12} />
            <span>记一笔</span>
          </button>
          <button
            type="button"
            className="asset-icon-btn"
            onClick={onReviewPortfolioAI}
            title="AI 组合洞察"
          >
            <Sparkles size={13} />
          </button>
          <button
            type="button"
            className="asset-icon-btn"
            onClick={onToggleCollapse}
            title="折叠资产条"
          >
            <ChevronUp size={14} />
          </button>
        </div>
      </div>

      <div className="asset-value-row">
        <div className="asset-total-value num">
          {formatMoney(summary.totalMarketValueCNY, 'CNY', { hide: hideAmounts })}
        </div>
        <span className="asset-holding-badge num">
          {summary.holdingCount > 0 ? `${summary.holdingCount} 持仓` : '暂无持仓'}
        </span>
      </div>

      <div className="asset-metrics-grid">
        <div className="asset-metric">
          <span className="asset-metric-label">
            当日盈亏
            <span className={`num ${trendClass(summary.todayPnlCNY)}`}>
              {formatPercent(summary.todayPnlPct)}
            </span>
          </span>
          <span className={`asset-metric-val num ${trendClass(summary.todayPnlCNY)}`}>
            {formatMoney(summary.todayPnlCNY, 'CNY', {
              signed: true,
              hide: hideAmounts,
              compact: Math.abs(summary.todayPnlCNY) >= 1e5,
            })}
          </span>
        </div>

        <div className="asset-metric">
          <span className="asset-metric-label">
            持有浮盈
            <span className={`num ${trendClass(summary.unrealizedPnlCNY)}`}>
              {formatPercent(summary.unrealizedPnlPct)}
            </span>
          </span>
          <span className={`asset-metric-val num ${trendClass(summary.unrealizedPnlCNY)}`}>
            {formatMoney(summary.unrealizedPnlCNY, 'CNY', {
              signed: true,
              hide: hideAmounts,
              compact: Math.abs(summary.unrealizedPnlCNY) >= 1e5,
            })}
          </span>
        </div>

        <div className="asset-metric">
          <span className="asset-metric-label">
            已实现
            {summary.clearedCount > 0 && <span className="num">清{summary.clearedCount}</span>}
          </span>
          <span className={`asset-metric-val num ${trendClass(summary.realizedPnlCNY)}`}>
            {formatMoney(summary.realizedPnlCNY, 'CNY', {
              signed: true,
              hide: hideAmounts,
              compact: Math.abs(summary.realizedPnlCNY) >= 1e5,
            })}
          </span>
        </div>
      </div>

      {topSegments.length > 0 && (
        <div className="asset-alloc-bar" aria-label="持仓仓位分布">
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
    </section>
  );
};
