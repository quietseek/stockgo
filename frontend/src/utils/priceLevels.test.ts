import { describe, expect, it } from 'vitest';
import { extractPriceLevelsFromMarkdown, stripPriceLevelsFence } from './priceLevels';

describe('priceLevels parser', () => {
  it('parses structured stockgo-levels JSON fence and strips it cleanly', () => {
    const md = [
      '### 诊断结论',
      '趋势偏多，关注 20 日均线支撑。',
      '',
      '```stockgo-levels',
      '[{"kind":"support","price":1480.5,"label":"MA20支撑"},{"kind":"resistance","price":1580,"label":"前高压力"},{"kind":"stop_loss","price":1420,"label":"跌破止损"}]',
      '```',
    ].join('\n');

    const levels = extractPriceLevelsFromMarkdown(md, 1510);
    expect(levels).toHaveLength(3);
    expect(levels[0].kind).toBe('support');
    expect(levels[0].price).toBe(1480.5);
    expect(levels[0].label).toBe('MA20支撑');
    expect(levels[2].kind).toBe('stop_loss');

    const cleaned = stripPriceLevelsFence(md);
    expect(cleaned).not.toContain('stockgo-levels');
    expect(cleaned).toContain('诊断结论');
  });

  it('falls back to Chinese regex extraction and rejects implausible outliers', () => {
    const md = [
      '- 支撑位：145.5 元附近',
      '- 压力位：162.0 元',
      '- 止损位：138 元',
      '- 目标价：18000 元（异常值应被过滤）',
    ].join('\n');

    const levels = extractPriceLevelsFromMarkdown(md, 150);
    expect(levels.map((l) => [l.kind, l.price])).toEqual([
      ['support', 145.5],
      ['resistance', 162],
      ['stop_loss', 138],
    ]);
  });
});
