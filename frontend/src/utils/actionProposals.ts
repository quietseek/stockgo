import type { AlertRuleKind, Currency, Market, TransactionType } from '../types/domain';

export type AIActionProposal =
  | {
      id: string;
      type: 'add_watchlist';
      symbol: string;
      name: string;
      market: Market;
      group?: string;
    }
  | {
      id: string;
      type: 'record_transaction';
      symbol: string;
      name: string;
      market: Market;
      txType: TransactionType;
      shares: number;
      price: number;
      amount: number;
      fee: number;
      currency: Currency;
      executedAt: string;
      note?: string;
    }
  | {
      id: string;
      type: 'create_alert';
      symbol: string;
      name: string;
      kind: AlertRuleKind;
      threshold: number;
      note?: string;
    };

const ACTION_FENCE_RE = /```stockgo-actions\s*([\s\S]*?)```/gi;

function normalizeMarket(raw: string, symbol: string): Market {
  const s = (raw || '').trim().toUpperCase();
  if (s === 'CN' || s === 'HK' || s === 'US' || s === 'FUND') return s;
  const low = (symbol || '').trim().toLowerCase();
  if (low.startsWith('hk')) return 'HK';
  if (low.startsWith('us')) return 'US';
  if (low.startsWith('jj')) return 'FUND';
  return 'CN';
}

function defaultCurrency(market: Market): Currency {
  if (market === 'HK') return 'HKD';
  if (market === 'US') return 'USD';
  return 'CNY';
}

function normalizeAlertKind(raw: string): AlertRuleKind | null {
  const s = (raw || '').trim().toLowerCase();
  if (
    s === 'price_above' ||
    s === 'price_below' ||
    s === 'change_up_pct' ||
    s === 'change_down_pct' ||
    s === 'below_cost' ||
    s === 'portfolio_drawdown_pct'
  ) {
    return s;
  }
  return null;
}

/**
 * Extracts user-confirmable write actions proposed inside ```stockgo-actions [...] ``` fences.
 * Never mutates state directly; UI renders confirmation cards first.
 */
export function extractActionProposalsFromMarkdown(markdown: string): AIActionProposal[] {
  if (!markdown || !markdown.trim()) return [];
  const out: AIActionProposal[] = [];
  let seq = 0;

  for (const match of markdown.matchAll(ACTION_FENCE_RE)) {
    const body = (match[1] || '').trim();
    if (!body) continue;
    try {
      const parsed = JSON.parse(body);
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.actions)
          ? parsed.actions
          : parsed && typeof parsed === 'object'
            ? [parsed]
            : [];

      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const type = String(item.type || '').trim();
        const symbol = String(item.symbol || '').trim();
        const name = String(item.name || symbol).trim();
        seq += 1;

        if (type === 'add_watchlist' && symbol) {
          const market = normalizeMarket(String(item.market || ''), symbol);
          out.push({
            id: `act-${seq}-${symbol}`,
            type: 'add_watchlist',
            symbol,
            name: name || symbol,
            market,
            group: item.group ? String(item.group).trim() : undefined,
          });
        } else if (type === 'record_transaction' && symbol) {
          const market = normalizeMarket(String(item.market || ''), symbol);
          const rawTx = String(item.txType || 'buy').trim().toLowerCase();
          const txType: TransactionType =
            rawTx === 'sell' || rawTx === 'dividend' || rawTx === 'fee' ? rawTx : 'buy';
          const shares = Math.max(0, Number(item.shares) || 0);
          const price = Math.max(0, Number(item.price) || 0);
          const amount = Math.max(0, Number(item.amount) || 0);
          const fee = Math.max(0, Number(item.fee) || 0);
          const rawCur = String(item.currency || '').trim().toUpperCase();
          const currency: Currency =
            rawCur === 'HKD' || rawCur === 'USD' || rawCur === 'CNY'
              ? rawCur
              : defaultCurrency(market);
          if ((txType === 'buy' || txType === 'sell') && (shares <= 0 || price <= 0)) {
            continue;
          }
          out.push({
            id: `act-${seq}-${symbol}-${txType}`,
            type: 'record_transaction',
            symbol,
            name: name || symbol,
            market,
            txType,
            shares,
            price,
            amount,
            fee,
            currency,
            executedAt: String(item.executedAt || new Date().toISOString().slice(0, 16)),
            note: item.note ? String(item.note).trim() : undefined,
          });
        } else if (type === 'create_alert') {
          const kind = normalizeAlertKind(String(item.kind || ''));
          const threshold = Number(item.threshold) || 0;
          if (!kind) continue;
          if (kind !== 'portfolio_drawdown_pct' && !symbol) continue;
          out.push({
            id: `act-${seq}-${symbol || 'portfolio'}-${kind}`,
            type: 'create_alert',
            symbol: kind === 'portfolio_drawdown_pct' ? '' : symbol,
            name: kind === 'portfolio_drawdown_pct' ? '组合整体' : name || symbol,
            kind,
            threshold,
            note: item.note ? String(item.note).trim() : undefined,
          });
        }
      }
    } catch {
      // Ignore malformed JSON block
    }
  }

  return out.slice(0, 6);
}

/** Removes raw ```stockgo-actions ... ``` blocks from rendered Markdown prose. */
export function stripActionProposalsFence(markdown: string): string {
  if (!markdown) return '';
  return markdown.replace(ACTION_FENCE_RE, '').trimEnd();
}
