import { describe, expect, it } from 'vitest';
import {
  extractActionProposalsFromMarkdown,
  stripActionProposalsFence,
} from './actionProposals';

describe('actionProposals parser', () => {
  it('extracts add_watchlist, record_transaction, and create_alert proposals and strips fence', () => {
    const md = [
      '好的，已为你准备好以下操作提案，请确认后执行：',
      '',
      '```stockgo-actions',
      JSON.stringify([
        { type: 'add_watchlist', symbol: 'usNVDA', name: '英伟达', market: 'US', group: 'AI' },
        {
          type: 'record_transaction',
          symbol: 'sh600519',
          name: '贵州茅台',
          market: 'CN',
          txType: 'buy',
          shares: 100,
          price: 1500,
          fee: 15,
          executedAt: '2026-12-04T10:30',
        },
        {
          type: 'create_alert',
          symbol: 'sh600519',
          name: '贵州茅台',
          kind: 'price_below',
          threshold: 1450,
          note: '支撑位防守',
        },
      ]),
      '```',
    ].join('\n');

    const actions = extractActionProposalsFromMarkdown(md);
    expect(actions).toHaveLength(3);
    expect(actions[0].type).toBe('add_watchlist');
    expect(actions[1].type).toBe('record_transaction');
    expect(actions[2].type).toBe('create_alert');

    const cleaned = stripActionProposalsFence(md);
    expect(cleaned).not.toContain('stockgo-actions');
    expect(cleaned).toContain('请确认后执行');
  });
});
