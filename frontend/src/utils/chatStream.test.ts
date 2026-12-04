import { describe, expect, it } from 'vitest';
import {
  appendStreamChunk,
  buildHistoryMessagesFromTurns,
  extractTurnMarkdown,
  groupInsightsIntoSessions,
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

  it('groups insight records into distinct sessions preserving original topic and latest timestamp', () => {
    const records: InsightRecord[] = [
      {
        id: 'r4',
        sessionId: 'sess-stock',
        title: '跌破支撑怎么应对？',
        scope: 'stock',
        symbol: 'sh600519',
        prompt: '跌破 1450 怎么办',
        response: '减仓观察',
        agentName: 'Claude',
        createdAt: '2026-12-03T10:05:00Z',
      },
      {
        id: 'r3',
        sessionId: 'sess-global',
        title: '持仓组合复盘',
        scope: 'portfolio',
        symbol: '',
        prompt: '复盘组合',
        response: '仓位较集中',
        agentName: 'Codex',
        createdAt: '2026-12-03T10:02:00Z',
      },
      {
        id: 'r2',
        sessionId: 'sess-stock',
        title: '诊断 贵州茅台',
        scope: 'stock',
        symbol: 'sh600519',
        prompt: '诊断贵州茅台',
        response: '关键支撑 1450',
        agentName: 'Codex',
        createdAt: '2026-12-03T10:00:00Z',
      },
      {
        id: 'r1',
        title: '旧版无 sessionId 记录',
        scope: 'market',
        symbol: '',
        prompt: '盘面',
        response: '震荡',
        agentName: 'Codex',
        createdAt: '2026-12-02T09:00:00Z',
      },
    ];

    const sessions = groupInsightsIntoSessions(records);
    expect(sessions.map((s) => s.sessionId)).toEqual(['sess-stock', 'sess-global', 'r1']);
    expect(sessions[0]).toMatchObject({
      sessionId: 'sess-stock',
      title: '诊断 贵州茅台',
      scope: 'stock',
      symbol: 'sh600519',
      turnCount: 2,
      agentName: 'Claude',
      updatedAt: '2026-12-03T10:05:00Z',
    });
    expect(sessions[1]).toMatchObject({
      sessionId: 'sess-global',
      title: '持仓组合复盘',
      scope: 'portfolio',
      symbol: '',
      turnCount: 1,
    });
  });

  it('builds compact history messages excluding streaming and errored turns', () => {
    const turns: ChatTurn[] = [
      { id: 'u1', role: 'user', content: '诊断茅台', createdAt: '2026-12-03T10:00:00Z' },
      {
        id: 'a1',
        role: 'assistant',
        content: '',
        blocks: [
          { id: 'b1', kind: 'thought', text: '思考中' },
          { id: 'b2', kind: 'text', text: '支撑位 1450' },
        ],
        streaming: false,
        createdAt: '2026-12-03T10:00:05Z',
      },
      { id: 'u2', role: 'user', content: '出错的一轮', createdAt: '2026-12-03T10:01:00Z' },
      { id: 'a2', role: 'assistant', content: '半截', error: '网络超时', streaming: false, createdAt: '2026-12-03T10:01:02Z' },
      { id: 'a3', role: 'assistant', content: '正在生成', streaming: true, createdAt: '2026-12-03T10:02:00Z' },
    ];

    const msgs = buildHistoryMessagesFromTurns(turns);
    expect(msgs).toEqual([
      { role: 'user', content: '诊断茅台' },
      { role: 'assistant', content: '支撑位 1450' },
      { role: 'user', content: '出错的一轮' },
    ]);
  });
});
