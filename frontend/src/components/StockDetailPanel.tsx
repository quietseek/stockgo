import React from 'react';
import { Edit2, Plus, Sparkles, Trash2 } from 'lucide-react';
import type {
  LiveQuote,
  PositionMetrics,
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
import { StockChart } from './StockChart';

interface StockDetailPanelProps {
  item: WatchlistItem | null;
  quote?: LiveQuote;
  position?: PositionMetrics;
  transactions: Transaction[];
  detail: StockDetailData | null;
  detailLoading: boolean;
  chartMode: 'timeline' | 'daily' | 'weekly' | 'monthly';
  hideAmounts: boolean;
  onChangeChartMode: (mode: 'timeline' | 'daily' | 'weekly' | 'monthly') => void;
  onAddTransaction: (item: WatchlistItem) => void;
  onEditTransaction: (tx: Transaction) => void;
  onDeleteTransaction: (id: string) => void;
  onDiagnoseAI: (item: WatchlistItem) => void;
}

const TX_TYPE_LABELS: Record<Transaction['type'], string> = {
  buy: '买入',
  sell: '卖出',
  dividend: '分红',
  fee: '费用',
};

export const StockDetailPanel: React.FC<StockDetailPanelProps> = ({
  item,
  quote,
  position,
  transactions,
  detail,
  detailLoading,
  chartMode,
  hideAmounts,
  onChangeChartMode,
  onAddTransaction,
  onEditTransaction,
  onDeleteTransaction,
  onDiagnoseAI,
}) => {
  if (!item) {
    return (
      <div className="inspector-body">
        <div className="empty-state" style={{ marginTop: 48 }}>
          <span>选择标的查看详情</span>
        </div>
      </div>
    );
  }

  const pctCls = trendClass(quote?.changePercent);
  const latestBar = detail?.kline?.[detail.kline.length - 1];

  return (
    <div className="inspector-body">
      {/* Header */}
      <div className="detail-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <h2 style={{ fontSize: 16, fontWeight: 700 }}>{quote?.name || item.name}</h2>
            <span className={`market-badge m-${item.market}`}>{marketLabel(item.market)}</span>
          </div>
          <div className="num" style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
            {item.symbol} · {item.currency}
            {quote?.time ? ` · ${quote.time}` : ''}
          </div>
        </div>

        <div style={{ textAlign: 'right' }}>
          <div className={`detail-price-big num ${pctCls}`}>
            {quote ? formatPrice(quote.price, item.assetType) : '--'}
          </div>
          <div className={`num ${pctCls}`} style={{ fontSize: 12, fontWeight: 600 }}>
            {quote
              ? `${quote.change >= 0 ? '+' : ''}${formatPrice(quote.change, item.assetType)} (${formatPercent(quote.changePercent)})`
              : '--'}
          </div>
        </div>
      </div>

      {/* Quick CTAs */}
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn btn-sm btn-primary" style={{ flex: 1 }} onClick={() => onAddTransaction(item)}>
          <Plus size={13} /> 记一笔
        </button>
        <button className="btn btn-sm btn-ai" style={{ flex: 1 }} onClick={() => onDiagnoseAI(item)}>
          <Sparkles size={13} /> AI 洞察
        </button>
      </div>

      {/* Interactive Chart Card */}
      <div className="chart-card">
        <div className="chart-tabs">
          <div className="segmented">
            {(
              [
                ['timeline', item.market === 'FUND' ? '净值' : '分时'],
                ['daily', '日K'],
                ['weekly', '周K'],
                ['monthly', '月K'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                className={chartMode === k ? 'is-active' : ''}
                onClick={() => onChangeChartMode(k)}
              >
                {label}
              </button>
            ))}
          </div>

          {latestBar?.rsi6 != null && (
            <span className="num" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
              RSI6 {latestBar.rsi6.toFixed(1)} · DIF {latestBar.macdDif?.toFixed(2) ?? '--'}
            </span>
          )}
        </div>

        <StockChart
          mode={chartMode}
          timeline={detail?.timeline ?? []}
          kline={detail?.kline ?? []}
          prevClose={quote?.prevClose}
          assetType={item.assetType}
          loading={detailLoading}
        />

        {/* Signals & CN Fund Flow */}
        {(detail?.signals?.length || detail?.fundFlowSummary) ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, paddingTop: 4 }}>
            {detail?.fundFlowSummary && (
              <span
                className={`fx-chip num ${trendClass(detail.fundFlowSummary.mainNet)}`}
                title={`主力净流入日期: ${detail.fundFlowSummary.date}`}
              >
                主力净流 {detail.fundFlowSummary.mainNet >= 0 ? '+' : ''}
                {formatCompactNumber(detail.fundFlowSummary.mainNet)} ({detail.fundFlowSummary.mainNetRatio.toFixed(1)}%)
              </span>
            )}
            {detail?.signals?.slice(-3).map((sig, idx) => (
              <span
                key={`${sig.date}-${idx}`}
                className={`fx-chip ${sig.direction === 'bullish' ? 'is-up' : sig.direction === 'bearish' ? 'is-down' : ''}`}
              >
                {sig.description}
              </span>
            ))}
          </div>
        ) : null}
      </div>

      {/* Quote Stats Grid */}
      <div className="stats-grid">
        <div className="stat-box">
          <div className="stat-box-label">今开 / 昨收</div>
          <div className="stat-box-val num">
            {quote ? `${formatPrice(quote.open, item.assetType)} / ${formatPrice(quote.prevClose, item.assetType)}` : '--'}
          </div>
        </div>
        <div className="stat-box">
          <div className="stat-box-label">最高 / 最低</div>
          <div className="stat-box-val num">
            {quote ? `${formatPrice(quote.high, item.assetType)} / ${formatPrice(quote.low, item.assetType)}` : '--'}
          </div>
        </div>
        <div className="stat-box">
          <div className="stat-box-label">市盈率 / 换手</div>
          <div className="stat-box-val num">
            {quote?.pe != null ? quote.pe.toFixed(1) : '--'} / {quote?.turnoverRate != null ? `${quote.turnoverRate.toFixed(2)}%` : '--'}
          </div>
        </div>
      </div>

      {/* Position Summary Card */}
      {position && (position.hasPosition || position.isCleared) && (
        <div className="chart-card" style={{ gap: 10 }}>
          <div className="section-header">
            <span className="section-title">持仓明细</span>
            <span className="num" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              {position.hasPosition ? `仓位 ${position.weightPct.toFixed(1)}%` : '已清仓'}
            </span>
          </div>
          <div className="stats-grid">
            <div className="stat-box">
              <div className="stat-box-label">持仓 / 加权成本</div>
              <div className="stat-box-val num">
                {formatShares(position.shares, hideAmounts)} · {formatPrice(position.avgCost, item.assetType)}
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-box-label">摊薄成本价</div>
              <div className="stat-box-val num">
                {position.hasPosition ? formatPrice(position.dilutedCost, item.assetType) : '--'}
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-box-label">当前市值</div>
              <div className="stat-box-val num">
                {formatMoney(position.marketValue, position.currency, { hide: hideAmounts, compact: true })}
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-box-label">持有浮盈亏</div>
              <div className={`stat-box-val num ${trendClass(position.unrealizedPnl)}`}>
                {formatMoney(position.unrealizedPnl, position.currency, { signed: true, hide: hideAmounts })}
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-box-label">已实现盈亏</div>
              <div className={`stat-box-val num ${trendClass(position.realizedPnl)}`}>
                {formatMoney(position.realizedPnl, position.currency, { signed: true, hide: hideAmounts })}
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-box-label">累计总盈亏</div>
              <div className={`stat-box-val num ${trendClass(position.totalPnl)}`}>
                {formatMoney(position.totalPnl, position.currency, { signed: true, hide: hideAmounts })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Per-Stock Transaction Ledger Timeline */}
      <div className="ledger-section">
        <div className="section-header">
          <span className="section-title">交易流水 ({transactions.length})</span>
          <button className="btn btn-sm" onClick={() => onAddTransaction(item)}>
            <Plus size={12} /> 新增
          </button>
        </div>

        {transactions.length === 0 ? (
          <div className="empty-state" style={{ padding: '14px 10px' }}>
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
                    className="icon-action"
                    title="编辑流水"
                    onClick={() => onEditTransaction(tx)}
                  >
                    <Edit2 size={12} />
                  </button>
                  <button
                    className="icon-action btn-danger"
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
      </div>
    </div>
  );
};
