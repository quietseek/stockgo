import { describe, expect, it } from 'vitest';
import {
  appendStreamChunk,
  extractTurnMarkdown,
  insightRecordsToTurns,
  selectLastSessionRecords,
  upsertToolBlock,
} from './chatStream';
import type { ChatTurn, InsightRecord } from '../types/domain';

describe('chatStream chronological timeline', () => {
  it('preserves strict chronological order across thought, text, and tool calls', () => {
    let turns: ChatTurn[] = [
      { id: 'u1', role: 'user', content: '诊断茅台', createdAt: '2026-12-02T14:00:00Z' },
      { id: 'a1', role: 'assistant', content: '', blocks: [], streaming: true, createdAt: '2026-12-02T14:00:00Z' },
    ];

    turns = appendStreamChunk(turns, 'thought', '先核对');
    turns = appendStreamChunk(turns, 'thought', '日线数据');
    turns = appendStreamChunk(turns, 'text', '我会先核验行情');
    turns = upsertToolBlock(turns, {
      toolCallId: 't1',
      title: 'mcp.stock-sdk.get_kline',
      toolKind: 'mcp',
      status: 'running',
      detail: '输入: {"symbol":"sh600519"}',
    });
    turns = upsertToolBlock(turns, {
      toolCallId: 't1',
      title: '',
      toolKind: '',
      status: 'completed',
    });
    turns = appendStreamChunk(turns, 'text', '核验完成，');
    turns = appendStreamChunk(turns, 'text', '结论如下');

    const blocks = turns[1].blocks!;
    expect(blocks.map((b) => b.kind)).toEqual(['thought', 'text', 'tool', 'text']);
    expect(blocks[0].kind === 'thought' && blocks[0].text).toBe('先核对日线数据');
    expect(blocks[1].kind === 'text' && blocks[1].text).toBe('我会先核验行情');
    expect(blocks[2].kind === 'tool' && blocks[2].title).toBe('mcp.stock-sdk.get_kline');
    expect(blocks[2].kind === 'tool' && blocks[2].detail).toBe('输入: {"symbol":"sh600519"}');
    expect(blocks[2].kind === 'tool' && blocks[2].status).toBe('completed');
    expect(blocks[3].kind === 'text' && blocks[3].text).toBe('核验完成，结论如下');
    expect(extractTurnMarkdown(blocks)).toBe('我会先核验行情\n\n核验完成，结论如下');
  });

  it('restores all turns from the most recent sessionId in chronological order', () => {
    const records: InsightRecord[] = [
      {
        id: 'r3',
        sessionId: 'sess-2',
        title: '追问止损位',
        scope: 'stock',
        symbol: 'sh601058',
        prompt: '止损位看哪里',
        response: '跌破 11.40 减仓',
        agentName: 'Codex',
        createdAt: '2026-12-02T14:20:00Z',
      },
      {
        id: 'r2',
        sessionId: 'sess-2',
        title: '深度诊断 · 赛轮轮胎',
        scope: 'stock',
        symbol: 'sh601058',
        prompt: '诊断赛轮轮胎',
        response: '震荡偏弱',
        agentName: 'Codex',
        createdAt: '2026-12-02T14:18:00Z',
      },
      {
        id: 'r1',
        sessionId: 'sess-1',
        title: '旧会话',
        scope: 'portfolio',
        symbol: '',
        prompt: '复盘组合',
        response: '旧记录',
        agentName: 'Codex',
        createdAt: '2026-12-01T10:00:00Z',
      },
    ];

    const lastSess = selectLastSessionRecords(records);
    expect(lastSess.map((r) => r.id)).toEqual(['r3', 'r2']);
    const turns = insightRecordsToTurns(lastSess);
    expect(turns.map((t) => `${t.role}:${t.insightId}`)).toEqual([
      'user:r2',
      'assistant:r2',
      'user:r3',
      'assistant:r3',
    ]);
  });
});
