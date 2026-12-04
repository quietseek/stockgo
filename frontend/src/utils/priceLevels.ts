import type { PriceLevel, PriceLevelKind } from '../types/domain';

export const PRICE_LEVEL_META: Record<
  PriceLevelKind,
  { label: string; shortLabel: string; color: string }
> = {
  support: { label: '支撑位', shortLabel: '支撑', color: '#06b6d4' },
  resistance: { label: '阻力位', shortLabel: '阻力', color: '#a855f7' },
  stop_loss: { label: '止损位', shortLabel: '止损', color: '#f43f5e' },
  target: { label: '目标位', shortLabel: '目标', color: '#10b981' },
};

const FENCE_RE = /```stockgo-levels\s*([\s\S]*?)```/gi;

function normalizeKind(raw: string): PriceLevelKind | null {
  const s = (raw || '').trim().toLowerCase();
  if (s === 'support' || s.includes('支撑')) return 'support';
  if (s === 'resistance' || s.includes('阻力') || s.includes('压力')) return 'resistance';
  if (s === 'stop_loss' || s === 'stoploss' || s.includes('止损') || s.includes('防守')) return 'stop_loss';
  if (s === 'target' || s.includes('目标') || s.includes('止盈')) return 'target';
  return null;
}

function isPlausiblePrice(price: number, referencePrice?: number): boolean {
  if (!Number.isFinite(price) || price <= 0) return false;
  if (referencePrice && Number.isFinite(referencePrice) && referencePrice > 0) {
    return price >= referencePrice * 0.25 && price <= referencePrice * 4;
  }
  return true;
}

/**
 * Extracts structured AI-recommended price levels from an assistant Markdown reply.
 * Prefers an explicit ```stockgo-levels [...] ``` JSON fence, with a conservative
 * Chinese regex fallback for replies that omit the fence.
 */
export function extractPriceLevelsFromMarkdown(
  markdown: string,
  referencePrice?: number
): PriceLevel[] {
  if (!markdown || !markdown.trim()) return [];
  const now = new Date().toISOString();
  const dedup = new Map<string, PriceLevel>();

  // 1. Structured JSON fence
  const matches = Array.from(markdown.matchAll(FENCE_RE));
  for (const m of matches) {
    const body = (m[1] || '').trim();
    if (!body) continue;
    try {
      const parsed = JSON.parse(body);
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.levels)
          ? parsed.levels
          : [];
      for (const item of list) {
        const kind = normalizeKind(String(item?.kind ?? item?.type ?? ''));
        const price = Number(item?.price);
        if (!kind || !isPlausiblePrice(price, referencePrice)) continue;
        const key = `${kind}:${price.toFixed(4)}`;
        if (dedup.has(key)) continue;
        const label = String(item?.label || PRICE_LEVEL_META[kind].shortLabel).trim().slice(0, 16);
        dedup.set(key, {
          id: `ai-${kind}-${price.toFixed(2)}`,
          price,
          kind,
          label: label || PRICE_LEVEL_META[kind].shortLabel,
          source: 'ai',
          createdAt: now,
        });
      }
    } catch {
      // Ignore malformed JSON fence and allow fallback regex
    }
  }

  if (dedup.size > 0) {
    return Array.from(dedup.values()).slice(0, 8);
  }

  // 2. Conservative regex fallback for natural Chinese diagnostic output
  const patterns: Array<{ kind: PriceLevelKind; re: RegExp }> = [
    { kind: 'support', re: /(?:支撑位|强支撑|第一支撑|下方支撑)[^0-9\n]{0,10}(\d+(?:\.\d{1,4})?)/g },
    { kind: 'resistance', re: /(?:阻力位|压力位|强压力|第一阻力|上方压力)[^0-9\n]{0,10}(\d+(?:\.\d{1,4})?)/g },
    { kind: 'stop_loss', re: /(?:止损位|防守位|止损价|风控止损)[^0-9\n]{0,10}(\d+(?:\.\d{1,4})?)/g },
    { kind: 'target', re: /(?:目标位|目标价|第一目标|止盈位)[^0-9\n]{0,10}(\d+(?:\.\d{1,4})?)/g },
  ];

  for (const { kind, re } of patterns) {
    for (const m of markdown.matchAll(re)) {
      const price = Number(m[1]);
      if (!isPlausiblePrice(price, referencePrice)) continue;
      const key = `${kind}:${price.toFixed(4)}`;
      if (dedup.has(key)) continue;
      dedup.set(key, {
        id: `ai-${kind}-${price.toFixed(2)}`,
        price,
        kind,
        label: PRICE_LEVEL_META[kind].shortLabel,
        source: 'ai',
        createdAt: now,
      });
    }
  }

  return Array.from(dedup.values()).slice(0, 6);
}

/** Removes raw ```stockgo-levels ... ``` blocks from visible Markdown prose. */
export function stripPriceLevelsFence(markdown: string): string {
  if (!markdown) return '';
  return markdown.replace(FENCE_RE, '').trimEnd();
}
