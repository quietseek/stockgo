import type { Currency, Market } from '../types/domain';

export function currencySymbol(currency: Currency): string {
  switch (currency) {
    case 'USD':
      return '$';
    case 'HKD':
      return 'HK$';
    default:
      return '¥';
  }
}

export function marketLabel(market: Market): string {
  switch (market) {
    case 'CN':
      return 'A股';
    case 'HK':
      return '港股';
    case 'US':
      return '美股';
    case 'FUND':
      return '基金';
  }
}

export function formatPrice(value: number | null | undefined, assetType?: string): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '--';
  const digits = assetType === 'fund' || assetType === 'etf' ? (value < 10 ? 4 : 3) : value >= 1000 ? 2 : value < 10 ? 3 : 2;
  return value.toFixed(digits);
}

export function formatMoney(
  value: number | null | undefined,
  currency: Currency = 'CNY',
  options?: { signed?: boolean; hide?: boolean; compact?: boolean }
): string {
  if (options?.hide) return `${currencySymbol(currency)}****`;
  if (value === null || value === undefined || !Number.isFinite(value)) return '--';

  const sign = options?.signed ? (value > 0 ? '+' : value < 0 ? '-' : '') : value < 0 ? '-' : '';
  const abs = Math.abs(value);
  const sym = currencySymbol(currency);

  if (options?.compact) {
    if (abs >= 1e8) return `${sign}${sym}${(abs / 1e8).toFixed(2)}亿`;
    if (abs >= 1e4) return `${sign}${sym}${(abs / 1e4).toFixed(2)}万`;
  }

  return `${sign}${sym}${abs.toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatPercent(value: number | null | undefined, signed = true): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '--';
  const prefix = signed && value > 0 ? '+' : '';
  return `${prefix}${value.toFixed(2)}%`;
}

export function formatShares(shares: number, hide = false): string {
  if (hide) return '****';
  if (!Number.isFinite(shares)) return '0';
  if (Math.abs(shares - Math.round(shares)) < 1e-6) {
    return Math.round(shares).toLocaleString('zh-CN');
  }
  return shares.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
}

export function formatCompactNumber(value: number | null | undefined, unit = ''): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '--';
  const abs = Math.abs(value);
  if (abs >= 1e8) return `${(value / 1e8).toFixed(2)}亿${unit}`;
  if (abs >= 1e4) return `${(value / 1e4).toFixed(2)}万${unit}`;
  return `${value.toFixed(2)}${unit}`;
}

export function trendClass(value: number | null | undefined): 'is-up' | 'is-down' | 'is-flat' {
  if (value === null || value === undefined || !Number.isFinite(value) || Math.abs(value) < 1e-6) {
    return 'is-flat';
  }
  return value > 0 ? 'is-up' : 'is-down';
}

export function normalizeSymbolKey(symbol: string): string {
  return symbol.trim().toLowerCase();
}
