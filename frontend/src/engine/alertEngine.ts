import type {
  AlertRule,
  AlertRuleKind,
  LiveQuote,
  PortfolioSummary,
  WatchlistItem,
} from '../types/domain';
import { formatPercent, formatPrice, normalizeSymbolKey } from '../utils/format';

export const ALERT_KIND_LABELS: Record<AlertRuleKind, string> = {
  price_above: '价格上穿',
  price_below: '价格跌破',
  change_up_pct: '日内涨幅 ≥',
  change_down_pct: '日内跌幅 ≥',
  below_cost: '跌破持仓成本线',
  portfolio_drawdown_pct: '组合当日回撤 ≥',
};

export interface TriggeredAlertEvent {
  id: string;
  ruleId?: string;
  source: 'rule' | 'anomaly';
  symbol: string;
  name: string;
  headline: string;
  detail: string;
  changePercent?: number;
  price?: number;
  triggeredAt: string;
}

const DEFAULT_COOLDOWN_MS = 30 * 60 * 1000; // 30 minutes per rule

/** Evaluates enabled AlertRules against live quotes and portfolio metrics with cooldown deduping. */
export function evaluateAlertRules(params: {
  rules: AlertRule[];
  quotes: Record<string, LiveQuote>;
  summary: PortfolioSummary;
  nowMs?: number;
  cooldownMs?: number;
}): TriggeredAlertEvent[] {
  const { rules, quotes, summary, nowMs = Date.now(), cooldownMs = DEFAULT_COOLDOWN_MS } = params;
  const triggered: TriggeredAlertEvent[] = [];
  const nowIso = new Date(nowMs).toISOString();

  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (rule.lastTriggeredAt) {
      const lastMs = Date.parse(rule.lastTriggeredAt);
      if (Number.isFinite(lastMs) && nowMs - lastMs < cooldownMs) {
        continue;
      }
    }

    if (rule.kind === 'portfolio_drawdown_pct') {
      const thr = Math.abs(rule.threshold || 0);
      if (thr > 0 && summary.holdingCount > 0 && summary.todayPnlPct <= -thr) {
        triggered.push({
          id: `rule-${rule.id}-${nowMs}`,
          ruleId: rule.id,
          source: 'rule',
          symbol: '',
          name: '组合整体',
          headline: `组合当日回撤触发 (${formatPercent(summary.todayPnlPct)})`,
          detail: `当前组合当日盈亏率 ${formatPercent(summary.todayPnlPct)}，已触及 -${thr.toFixed(1)}% 回撤警戒线`,
          changePercent: summary.todayPnlPct,
          triggeredAt: nowIso,
        });
      }
      continue;
    }

    const key = normalizeSymbolKey(rule.symbol);
    const q = quotes[key];
    if (!q || q.price <= 0) continue;

    let hit = false;
    let headline = '';
    let detail = '';

    switch (rule.kind) {
      case 'price_above':
        if (rule.threshold > 0 && q.price >= rule.threshold) {
          hit = true;
          headline = `${rule.name || q.name} 突破 ${formatPrice(rule.threshold)}`;
          detail = `现价 ${formatPrice(q.price)} (${formatPercent(q.changePercent)})，高于预警价 ${formatPrice(rule.threshold)}`;
        }
        break;
      case 'price_below':
        if (rule.threshold > 0 && q.price <= rule.threshold) {
          hit = true;
          headline = `${rule.name || q.name} 跌破 ${formatPrice(rule.threshold)}`;
          detail = `现价 ${formatPrice(q.price)} (${formatPercent(q.changePercent)})，低于预警价 ${formatPrice(rule.threshold)}`;
        }
        break;
      case 'change_up_pct': {
        const thr = Math.abs(rule.threshold || 0);
        if (thr > 0 && q.changePercent >= thr) {
          hit = true;
          headline = `${rule.name || q.name} 急涨 ${formatPercent(q.changePercent)}`;
          detail = `日内涨幅已达到 +${thr.toFixed(1)}% 阈值，现价 ${formatPrice(q.price)}`;
        }
        break;
      }
      case 'change_down_pct': {
        const thr = Math.abs(rule.threshold || 0);
        if (thr > 0 && q.changePercent <= -thr) {
          hit = true;
          headline = `${rule.name || q.name} 急跌 ${formatPercent(q.changePercent)}`;
          detail = `日内跌幅已超过 -${thr.toFixed(1)}% 阈值，现价 ${formatPrice(q.price)}`;
        }
        break;
      }
      case 'below_cost': {
        const pos = summary.positions[key];
        if (pos?.hasPosition && pos.avgCost > 0 && q.price <= pos.avgCost) {
          hit = true;
          headline = `${rule.name || q.name} 跌破持仓成本线`;
          detail = `现价 ${formatPrice(q.price)} 已低于移动加权成本 ${formatPrice(pos.avgCost)}（浮盈亏 ${formatPercent(pos.unrealizedPnlPct)}）`;
        }
        break;
      }
    }

    if (hit) {
      triggered.push({
        id: `rule-${rule.id}-${nowMs}`,
        ruleId: rule.id,
        source: 'rule',
        symbol: rule.symbol,
        name: rule.name || q.name,
        headline,
        detail: rule.note ? `${detail} · 备注: ${rule.note}` : detail,
        changePercent: q.changePercent,
        price: q.price,
        triggeredAt: nowIso,
      });
    }
  }

  return triggered;
}

/**
 * Detects notable intraday anomalies across the user's watchlist (large intraday swing >= thresholdPct
 * or rapid pulse jump between polling snapshots >= pulsePct).
 */
export function detectIntradayAnomalies(params: {
  watchlist: WatchlistItem[];
  quotes: Record<string, LiveQuote>;
  prevQuotes?: Record<string, LiveQuote>;
  swingThresholdPct?: number;
  pulseThresholdPct?: number;
  nowMs?: number;
}): TriggeredAlertEvent[] {
  const {
    watchlist,
    quotes,
    prevQuotes = {},
    swingThresholdPct = 4.5,
    pulseThresholdPct = 2.0,
    nowMs = Date.now(),
  } = params;
  const nowIso = new Date(nowMs).toISOString();
  const out: TriggeredAlertEvent[] = [];

  for (const w of watchlist) {
    if (w.market === 'FUND') continue;
    const key = normalizeSymbolKey(w.symbol);
    const q = quotes[key];
    if (!q || q.price <= 0) continue;

    const prev = prevQuotes[key];
    const pulseDelta = prev && prev.price > 0 ? q.changePercent - prev.changePercent : 0;

    if (Math.abs(pulseDelta) >= pulseThresholdPct) {
      const dir = pulseDelta > 0 ? '短时急拉' : '短时跳水';
      out.push({
        id: `anom-pulse-${key}`,
        source: 'anomaly',
        symbol: w.symbol,
        name: q.name || w.name,
        headline: `${q.name || w.name} ${dir} (${formatPercent(q.changePercent)})`,
        detail: `较上次刷新快速变动 ${pulseDelta >= 0 ? '+' : ''}${pulseDelta.toFixed(2)}%，现价 ${formatPrice(q.price, w.assetType)}`,
        changePercent: q.changePercent,
        price: q.price,
        triggeredAt: nowIso,
      });
    } else if (Math.abs(q.changePercent) >= swingThresholdPct) {
      const dir = q.changePercent > 0 ? '放量领涨' : '大幅回调';
      out.push({
        id: `anom-swing-${key}`,
        source: 'anomaly',
        symbol: w.symbol,
        name: q.name || w.name,
        headline: `${q.name || w.name} ${dir} ${formatPercent(q.changePercent)}`,
        detail: `当日波动超过 ${swingThresholdPct}%，现价 ${formatPrice(q.price, w.assetType)}`,
        changePercent: q.changePercent,
        price: q.price,
        triggeredAt: nowIso,
      });
    }
  }

  out.sort((a, b) => Math.abs(b.changePercent ?? 0) - Math.abs(a.changePercent ?? 0));
  return out;
}
