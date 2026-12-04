import React from 'react';
import { Bell, Eye, EyeOff, Maximize2, Pin, RefreshCw, Sparkles } from 'lucide-react';
import type { LiveQuote, PortfolioSummary, WatchlistItem } from '../types/domain';
import type { TriggeredAlertEvent } from '../engine/alertEngine';
import {
  formatMoney,
  formatPercent,
  formatPrice,
  normalizeSymbolKey,
  trendClass,
} from '../utils/format';
import { TrafficLights } from './TrafficLights';

interface MiniWidgetViewProps {
  indices: LiveQuote[];
  watchlist: WatchlistItem[];
  quotes: Record<string, LiveQuote>;
  summary: PortfolioSummary;
  topAlert?: TriggeredAlertEvent | null;
  hideAmounts: boolean;
  alwaysOnTop: boolean;
  refreshing: boolean;
  onToggleHide: () => void;
  onTogglePin: () => void;
  onRefresh: () => void;
  onExpand: (symbol?: string) => void;
  onExplainAlertAI?: (ev: TriggeredAlertEvent) => void;
  onClose: () => void;
  onMinimise: () => void;
}

export const MiniWidgetView: React.FC<MiniWidgetViewProps> = ({
  indices,
  watchlist,
  quotes,
  summary,
  topAlert,
  hideAmounts,
  alwaysOnTop,
  refreshing,
  onToggleHide,
  onTogglePin,
  onRefresh,
  onExpand,
  onExplainAlertAI,
  onClose,
  onMinimise,
}) => {
  const topIndices = indices.slice(0, 3);

  return (
    <div className="mini-shell">
      <div className="glass-card mini-header drag-region">
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
          <TrafficLights
            onClose={onClose}
            onMinimise={onMinimise}
            onMaximise={() => onExpand()}
            maximiseTitle="展开"
          />
          <div className={`num ${trendClass(summary.todayPnlCNY)}`} style={{ fontSize: 12, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {formatMoney(summary.todayPnlCNY, 'CNY', { signed: true, hide: hideAmounts })}
          </div>
        </div>

        <div className="no-drag" style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
          <button
            className="icon-action"
            title={alwaysOnTop ? '取消置顶' : '置顶'}
            onClick={onTogglePin}
            style={{ color: alwaysOnTop ? 'var(--accent-text)' : undefined }}
          >
            <Pin size={13} />
          </button>
          <button className="icon-action" title={hideAmounts ? '显示' : '隐藏'} onClick={onToggleHide}>
            {hideAmounts ? <EyeOff size={13} /> : <Eye size={13} />}
          </button>
          <button className="icon-action" title="刷新" onClick={onRefresh}>
            <RefreshCw size={13} className={refreshing ? 'spin' : ''} />
          </button>
          <button className="icon-action" title="展开" onClick={() => onExpand()}>
            <Maximize2 size={13} />
          </button>
        </div>
      </div>

      {/* Compact 3-Index Grid */}
      <div className="mini-index-grid">
        {topIndices.map((idx) => {
          const cls = trendClass(idx.changePercent);
          return (
            <div key={idx.symbol} className="mini-index-card">
              <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>{idx.name}</span>
              <span className={`num ${cls}`} style={{ fontSize: 12.5, fontWeight: 700 }}>
                {idx.price > 0 ? formatPrice(idx.price) : '--'}
              </span>
              <span className={`num ${cls}`} style={{ fontSize: 10.5, fontWeight: 600 }}>
                {idx.price > 0 ? formatPercent(idx.changePercent) : '--'}
              </span>
            </div>
          );
        })}
      </div>

      {/* Live Anomaly / Alert AI Attribution Strip */}
      {topAlert && onExplainAlertAI && (
        <button
          type="button"
          className="glass-card"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
            padding: '6px 9px',
            borderRadius: 10,
            border: '1px solid var(--up)',
            background: 'var(--up-soft)',
            cursor: 'pointer',
            width: '100%',
            textAlign: 'left',
          }}
          onClick={() => onExplainAlertAI(topAlert)}
          title="点击展开并用 AI 归因异动原因"
        >
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 11,
              fontWeight: 600,
              color: 'var(--up)',
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            <Bell size={11.5} style={{ flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{topAlert.headline}</span>
          </span>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              fontSize: 10.5,
              fontWeight: 600,
              color: 'var(--accent)',
              flexShrink: 0,
            }}
          >
            <Sparkles size={11} /> 归因
          </span>
        </button>
      )}

      {/* Compact Watchlist Card */}
      <div className="glass-card mini-list">
        {watchlist.map((item) => {
          const key = normalizeSymbolKey(item.symbol);
          const q = quotes[key];
          const pos = summary.positions[key];
          const cls = trendClass(q?.changePercent);

          return (
            <div
              key={item.symbol}
              className="mini-row"
              onClick={() => onExpand(item.symbol)}
              title="点击展开查看详情与分析"
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <span
                    style={{
                      fontSize: 13,
                      fontWeight: 600,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {q?.name || item.name}
                  </span>
                  {pos?.hasPosition && (
                    <span className="group-chip" style={{ fontSize: 9.5 }}>
                      持
                    </span>
                  )}
                </div>
                <div className="num" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                  {item.code}
                  {pos?.hasPosition && (
                    <span className={trendClass(pos.todayPnl)}>
                      {' '}· 今 {formatMoney(pos.todayPnl, pos.currency, { signed: true, hide: hideAmounts })}
                    </span>
                  )}
                </div>
              </div>

              <div style={{ textAlign: 'right', marginRight: 6 }}>
                <div className={`num ${cls}`} style={{ fontSize: 13, fontWeight: 700 }}>
                  {q ? formatPrice(q.price, item.assetType) : '--'}
                </div>
              </div>

              <span className={`change-pill num ${cls}`} style={{ minWidth: 62, height: 24, fontSize: 11.5 }}>
                {q ? formatPercent(q.changePercent) : '--'}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
