import type { AssistantBlock, ChatTurn, InsightRecord } from '../types/domain';

function makeId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function ensureAssistantTurn(turns: ChatTurn[]): ChatTurn[] {
  if (turns.length === 0 || turns[turns.length - 1].role !== 'assistant') {
    return [
      ...turns,
      {
        id: makeId(),
        role: 'assistant',
        content: '',
        blocks: [],
        streaming: true,
        createdAt: new Date().toISOString(),
      },
    ];
  }
  return [...turns];
}

/**
 * Appends a streamed text or thought chunk chronologically.
 * Merges into the last block only if it has the same kind; if a tool call or other block
 * occurred in between, starts a fresh block right after it.
 */
export function appendStreamChunk(
  turns: ChatTurn[],
  kind: 'text' | 'thought',
  chunk: string
): ChatTurn[] {
  if (!chunk) return turns;
  const copy = ensureAssistantTurn(turns);
  const last = { ...copy[copy.length - 1] };
  const blocks: AssistantBlock[] = [...(last.blocks || [])];
  const tail = blocks[blocks.length - 1];

  if (tail && tail.kind === kind) {
    blocks[blocks.length - 1] = { ...tail, text: tail.text + chunk };
  } else {
    blocks.push({ id: makeId(), kind, text: chunk });
  }

  last.blocks = blocks;
  if (kind === 'text') {
    last.content = extractTurnMarkdown(blocks);
  }
  copy[copy.length - 1] = last;
  return copy;
}

/**
 * Inserts a tool call block at its exact chronological position, or updates an existing
 * tool block in-place when status/title updates arrive.
 */
export function upsertToolBlock(
  turns: ChatTurn[],
  trace: { toolCallId: string; title: string; toolKind: string; status: string; detail?: string }
): ChatTurn[] {
  const copy = ensureAssistantTurn(turns);
  const last = { ...copy[copy.length - 1] };
  const blocks: AssistantBlock[] = [...(last.blocks || [])];

  const existingIdx = trace.toolCallId
    ? blocks.findIndex((b) => b.kind === 'tool' && b.toolCallId === trace.toolCallId)
    : -1;

  if (existingIdx >= 0) {
    const existing = blocks[existingIdx];
    if (existing.kind === 'tool') {
      blocks[existingIdx] = {
        ...existing,
        title: trace.title || existing.title,
        toolKind: trace.toolKind || existing.toolKind,
        status: trace.status || existing.status,
        detail: trace.detail || existing.detail,
      };
    }
  } else {
    blocks.push({
      id: makeId(),
      kind: 'tool',
      toolCallId: trace.toolCallId || makeId(),
      title: trace.title || trace.toolKind || '工具调用',
      toolKind: trace.toolKind || '',
      status: trace.status || 'running',
      ...(trace.detail ? { detail: trace.detail } : {}),
    });
  }

  last.blocks = blocks;
  copy[copy.length - 1] = last;
  return copy;
}

/**
 * Appends or updates the most recent plan block in chronological order.
 */
export function upsertPlanBlock(turns: ChatTurn[], text: string): ChatTurn[] {
  if (!text) return turns;
  const copy = ensureAssistantTurn(turns);
  const last = { ...copy[copy.length - 1] };
  const blocks: AssistantBlock[] = [...(last.blocks || [])];
  const tail = blocks[blocks.length - 1];

  if (tail && tail.kind === 'plan') {
    blocks[blocks.length - 1] = { ...tail, text };
  } else {
    blocks.push({ id: makeId(), kind: 'plan', text });
  }

  last.blocks = blocks;
  copy[copy.length - 1] = last;
  return copy;
}

export function finishAssistantTurn(turns: ChatTurn[], error?: string): ChatTurn[] {
  if (turns.length === 0 || turns[turns.length - 1].role !== 'assistant') return turns;
  const copy = [...turns];
  const last = copy[copy.length - 1];
  copy[copy.length - 1] = {
    ...last,
    content: last.blocks ? extractTurnMarkdown(last.blocks) : last.content,
    streaming: false,
    ...(error ? { error } : {}),
  };
  return copy;
}

export function extractTurnMarkdown(blocks: AssistantBlock[]): string {
  return blocks
    .filter((b): b is Extract<AssistantBlock, { kind: 'text' }> => b.kind === 'text')
    .map((b) => b.text.trim())
    .filter(Boolean)
    .join('\n\n');
}

/**
 * Extracts all records belonging to the most recent session (by sessionId if present,
 * otherwise the single latest record). Input records are stored newest-first.
 */
export function selectLastSessionRecords(records: InsightRecord[]): InsightRecord[] {
  if (records.length === 0) return [];
  const latest = records[0];
  if (latest.sessionId) {
    return records.filter((r) => r.sessionId === latest.sessionId);
  }
  return [latest];
}

/**
 * Converts persisted InsightRecord entries (stored newest-first) into chronological
 * ChatTurn pairs (oldest-first so the latest insight sits at the bottom of the thread).
 */
export function insightRecordsToTurns(records: InsightRecord[]): ChatTurn[] {
  const chronological = [...records].reverse();
  const turns: ChatTurn[] = [];
  for (const rec of chronological) {
    turns.push({
      id: `${rec.id}-user`,
      insightId: rec.id,
      role: 'user',
      title: rec.title,
      content: rec.prompt || rec.title,
      createdAt: rec.createdAt,
    });
    const blocks: AssistantBlock[] =
      rec.blocks && rec.blocks.length > 0
        ? rec.blocks
        : rec.response
        ? [{ id: `${rec.id}-text`, kind: 'text', text: rec.response }]
        : [];
    turns.push({
      id: `${rec.id}-assistant`,
      insightId: rec.id,
      role: 'assistant',
      content: rec.response,
      blocks,
      agentName: rec.agentName,
      streaming: false,
      createdAt: rec.createdAt,
    });
  }
  return turns;
}
