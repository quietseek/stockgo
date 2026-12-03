import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertCircle,
  ArrowUp,
  Check,
  ChevronUp,
  Cpu,
  History,
  Loader2,
  Plug,
  Power,
  ShieldAlert,
  Sparkles,
  Square,
  SquarePen,
  Trash2,
  Wrench,
} from 'lucide-react';
import type {
  ACPConfig,
  ACPStatus,
  AssistantBlock,
  ChatTurn,
  DetectedAgent,
  DetectedEnvironment,
  InsightRecord,
  PendingPermission,
  WatchlistItem,
} from '../types/domain';
import { normalizeSymbolKey } from '../utils/format';

interface AIInsightPanelProps {
  acpStatus: ACPStatus;
  acpConfig: ACPConfig;
  detectedEnv: DetectedEnvironment | null;
  acpConnecting: boolean;
  selectedItem: WatchlistItem | null;
  turns: ChatTurn[];
  pendingPermission: PendingPermission | null;
  savedInsights: InsightRecord[];
  onQuickStockDiagnose: () => void;
  onQuickPortfolioReview: () => void;
  onQuickMarketBriefing: () => void;
  onSendMessage: (text: string) => void;
  onCancelPrompt: () => void;
  onNewSession: () => void;
  onSelectAgent: (agent: DetectedAgent) => void;
  onToggleMCP: (enabled: boolean) => void;
  onConnectDefault: () => void;
  onDisconnectACP: () => void;
  onRespondPermission: (permissionId: string, optionId: string, cancelled: boolean) => void;
  onLoadInsight: (record: InsightRecord) => void;
  onDeleteInsight: (id: string) => void;
}

function formatShortTime(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

function scopeBadgeLabel(rec: InsightRecord): string {
  if (rec.symbol) return rec.symbol;
  if (rec.scope === 'portfolio') return '组合';
  if (rec.scope === 'market') return '盘面';
  return '对话';
}

const TimelineBlocks: React.FC<{ blocks: AssistantBlock[] }> = ({ blocks }) => (
  <div className="ai-timeline">
    {blocks.map((block) => {
      if (block.kind === 'thought') {
        return (
          <details key={block.id} className="ai-thought-block">
            <summary>思考过程</summary>
            <div className="ai-thought-body">{block.text}</div>
          </details>
        );
      }
      if (block.kind === 'tool') {
        const st = (block.status || '').toLowerCase();
        const isDone = st === 'completed' || st === 'done' || st === 'succeeded';
        const isErr = st === 'failed' || st === 'error' || st === 'cancelled';
        return (
          <div key={block.id} className="ai-tool-row">
            <span className="ai-tool-name">
              <Wrench size={11} style={{ flexShrink: 0, opacity: 0.7 }} />
              <span className="num" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {block.title || block.toolKind || '工具调用'}
              </span>
            </span>
            <span className="ai-tool-status">
              {isDone ? (
                <Check size={12} style={{ color: '#10b981' }} />
              ) : isErr ? (
                <AlertCircle size={12} style={{ color: 'var(--up)' }} />
              ) : (
                <Loader2 size={11} className="spin" style={{ color: 'var(--text-secondary)' }} />
              )}
            </span>
          </div>
        );
      }
      if (block.kind === 'plan') {
        return (
          <div key={block.id} className="ai-plan-block">
            {block.text}
          </div>
        );
      }
      return (
        <div key={block.id} className="ai-markdown">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{block.text}</ReactMarkdown>
        </div>
      );
    })}
  </div>
);

export const AIInsightPanel: React.FC<AIInsightPanelProps> = ({
  acpStatus,
  acpConfig,
  detectedEnv,
  acpConnecting,
  selectedItem,
  turns,
  pendingPermission,
  savedInsights,
  onQuickStockDiagnose,
  onQuickPortfolioReview,
  onQuickMarketBriefing,
  onSendMessage,
  onCancelPrompt,
  onNewSession,
  onSelectAgent,
  onToggleMCP,
  onConnectDefault,
  onDisconnectACP,
  onRespondPermission,
  onLoadInsight,
  onDeleteInsight,
}) => {
  const [input, setInput] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<'current' | 'all'>('all');
  const [acpMenuOpen, setAcpMenuOpen] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const selectedKey = selectedItem ? normalizeSymbolKey(selectedItem.symbol) : '';

  const stockInsights = useMemo(
    () =>
      selectedKey
        ? savedInsights.filter((r) => r.symbol && normalizeSymbolKey(r.symbol) === selectedKey)
        : [],
    [savedInsights, selectedKey]
  );

  const visibleHistory = historyFilter === 'current' && selectedKey ? stockInsights : savedInsights;

  const activeAgentLabel = useMemo(() => {
    if (acpStatus.connected && acpStatus.agentName) return acpStatus.agentName;
    const preset = detectedEnv?.agents.find((a) => a.id === acpConfig.agentPreset);
    if (preset) return preset.name;
    return acpConfig.command || 'ACP';
  }, [acpStatus.connected, acpStatus.agentName, detectedEnv?.agents, acpConfig.agentPreset, acpConfig.command]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns, pendingPermission]);

  // Auto-resize textarea height like Antigravity composer
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(148, Math.max(44, el.scrollHeight))}px`;
  }, [input]);

  // Close ACP selector menu on outside click
  useEffect(() => {
    if (!acpMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setAcpMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [acpMenuOpen]);

  const handleSend = () => {
    const trimmed = input.trim();
    if (!trimmed || acpStatus.busy) return;
    setInput('');
    setShowHistory(false);
    onSendMessage(trimmed);
  };

  return (
    <div className="ai-panel">
      {/* Main Feed or History Drawer */}
      {showHistory ? (
        <div className="ai-messages">
          <div className="section-header">
            <div className="segmented">
              {selectedItem && (
                <button
                  type="button"
                  className={historyFilter === 'current' ? 'is-active' : ''}
                  onClick={() => setHistoryFilter('current')}
                >
                  {selectedItem.name} ({stockInsights.length})
                </button>
              )}
              <button
                type="button"
                className={historyFilter === 'all' || !selectedItem ? 'is-active' : ''}
                onClick={() => setHistoryFilter('all')}
              >
                全部 ({savedInsights.length})
              </button>
            </div>
            <button className="btn btn-sm" onClick={() => setShowHistory(false)}>
              返回
            </button>
          </div>

          {visibleHistory.length === 0 ? (
            <div className="empty-state">暂无记录</div>
          ) : (
            visibleHistory.map((rec) => (
              <div
                key={rec.id}
                className="ai-bubble is-assistant"
                style={{ cursor: 'pointer' }}
                onClick={() => {
                  onLoadInsight(rec);
                  setShowHistory(false);
                }}
              >
                <div className="section-header" style={{ marginBottom: 6 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontWeight: 700, fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {rec.title}
                      </span>
                      <span className="group-chip num">{scopeBadgeLabel(rec)}</span>
                    </div>
                    <div className="num" style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 2 }}>
                      {rec.agentName} · {formatShortTime(rec.createdAt)}
                    </div>
                  </div>
                  <button
                    className="icon-action btn-danger"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteInsight(rec.id);
                    }}
                    title="删除"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
                <div
                  className="ai-markdown"
                  style={{
                    maxHeight: 96,
                    overflow: 'hidden',
                    WebkitMaskImage: 'linear-gradient(to bottom, #000 62%, transparent 100%)',
                    maskImage: 'linear-gradient(to bottom, #000 62%, transparent 100%)',
                  }}
                >
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{rec.response}</ReactMarkdown>
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="ai-messages">
          {turns.length === 0 ? (
            <div className="empty-state" style={{ marginTop: 64 }}>
              <Sparkles size={20} style={{ color: 'var(--text-muted)' }} />
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                选择下方指令或直接提问
              </span>
              {acpStatus.lastError && (
                <div style={{ color: 'var(--up)', fontSize: 11.5, maxWidth: 330, wordBreak: 'break-word' }}>
                  {acpStatus.lastError}
                </div>
              )}
            </div>
          ) : (
            turns.map((turn) => {
              if (turn.role === 'user') {
                return (
                  <div key={turn.id} className="ai-bubble is-user">
                    {turn.title ? (
                      <div style={{ fontWeight: 600, fontSize: 12.5 }}>{turn.title}</div>
                    ) : (
                      <div style={{ whiteSpace: 'pre-wrap' }}>{turn.content}</div>
                    )}
                  </div>
                );
              }

              const blocks =
                turn.blocks && turn.blocks.length > 0
                  ? turn.blocks
                  : turn.content
                  ? [{ id: `${turn.id}-text`, kind: 'text' as const, text: turn.content }]
                  : [];

              return (
                <div key={turn.id} className="ai-bubble is-assistant">
                  <div className="section-header" style={{ marginBottom: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)' }}>
                        {turn.agentName || acpStatus.agentName || 'ACP'} {turn.streaming ? '· 生成中...' : ''}
                      </span>
                      {!turn.streaming && turn.createdAt && (
                        <span className="num" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                          {formatShortTime(turn.createdAt)}
                        </span>
                      )}
                    </div>
                    {!turn.streaming && turn.insightId && (
                      <button
                        className="icon-action btn-danger"
                        title="删除"
                        onClick={() => onDeleteInsight(turn.insightId!)}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>

                  {blocks.length > 0 && <TimelineBlocks blocks={blocks} />}

                  {blocks.length === 0 && turn.streaming && !turn.error && (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>思考中...</div>
                  )}

                  {turn.error && (
                    <div style={{ color: 'var(--up)', fontSize: 12, marginTop: 6 }}>{turn.error}</div>
                  )}
                </div>
              );
            })
          )}

          {/* Interactive ACP Permission Request */}
          {pendingPermission && (
            <div className="permission-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700 }}>
                <ShieldAlert size={15} /> 权限确认
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-primary)' }}>
                {pendingPermission.toolTitle || pendingPermission.toolKind || '工具调用'}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {pendingPermission.options.map((opt) => (
                  <button
                    key={opt.optionId}
                    className="btn btn-sm btn-primary"
                    onClick={() => onRespondPermission(pendingPermission.permissionId, opt.optionId, false)}
                  >
                    {opt.name}
                  </button>
                ))}
                <button
                  className="btn btn-sm btn-danger"
                  onClick={() => onRespondPermission(pendingPermission.permissionId, '', true)}
                >
                  拒绝
                </button>
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      )}

      {/* Antigravity-Style Unified Composer Area */}
      <div className="ag-composer-wrap">
        {/* Compact Quick Prompt Chips */}
        <div className="ag-quick-row">
          <button
            type="button"
            className="ag-chip"
            disabled={acpStatus.busy || !selectedItem}
            onClick={() => {
              setShowHistory(false);
              onQuickStockDiagnose();
            }}
          >
            <Sparkles size={11} /> 诊断 {selectedItem ? selectedItem.name : '标的'}
          </button>
          <button
            type="button"
            className="ag-chip"
            disabled={acpStatus.busy}
            onClick={() => {
              setShowHistory(false);
              onQuickPortfolioReview();
            }}
          >
            组合复盘
          </button>
          <button
            type="button"
            className="ag-chip"
            disabled={acpStatus.busy}
            onClick={() => {
              setShowHistory(false);
              onQuickMarketBriefing();
            }}
          >
            盘面速报
          </button>
        </div>

        {/* Elevated Composite Input Box */}
        <div className="ag-composer-box">
          <textarea
            ref={textareaRef}
            rows={2}
            className="ag-composer-input"
            placeholder="提问行情、持仓策略，或点击上方快捷指令..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
          />

          <div className="ag-composer-bar">
            {/* Left: Inline ACP Agent Switcher + MCP */}
            <div className="ag-acp-anchor" ref={menuRef}>
              <button
                type="button"
                className="ag-acp-trigger"
                onClick={() => setAcpMenuOpen((o) => !o)}
                title="切换 ACP Agent 与 MCP"
              >
                <span
                  className={`acp-dot ${
                    acpConnecting || acpStatus.busy
                      ? 'is-busy'
                      : acpStatus.connected
                      ? 'is-online'
                      : ''
                  }`}
                />
                <span className="ag-acp-label">
                  {acpConnecting ? '连接中...' : activeAgentLabel}
                </span>
                {(acpStatus.connected ? acpStatus.mcpAttached : acpConfig.attachStockMcp) && (
                  <span className="ag-mcp-tag">MCP</span>
                )}
                <ChevronUp
                  size={12}
                  style={{
                    color: 'var(--text-muted)',
                    transform: acpMenuOpen ? 'rotate(180deg)' : 'none',
                    transition: 'transform 140ms ease',
                  }}
                />
              </button>

              {acpMenuOpen && (
                <div className="ag-acp-menu">
                  <div className="ag-menu-section">ACP Agent</div>
                  {(detectedEnv?.agents ?? []).map((ag) => {
                    const isSelected = acpConfig.agentPreset === ag.id;
                    return (
                      <button
                        key={ag.id}
                        type="button"
                        className={`ag-menu-item ${isSelected ? 'is-selected' : ''}`}
                        disabled={acpConnecting || acpStatus.busy}
                        onClick={() => {
                          setAcpMenuOpen(false);
                          onSelectAgent(ag);
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                          <Cpu size={12} style={{ opacity: ag.available ? 0.9 : 0.35, flexShrink: 0 }} />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {ag.name}
                          </span>
                        </span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 10.5, color: 'var(--text-muted)' }}>
                          {!ag.available && <span>未装</span>}
                          {isSelected && <Check size={12} style={{ color: 'var(--text-primary)' }} />}
                        </span>
                      </button>
                    );
                  })}

                  <div className="ag-menu-divider" />

                  <label className="ag-menu-toggle">
                    <span>stock-sdk MCP</span>
                    <input
                      type="checkbox"
                      checked={acpConfig.attachStockMcp}
                      disabled={acpConnecting || acpStatus.busy}
                      onChange={(e) => onToggleMCP(e.target.checked)}
                    />
                  </label>

                  <div className="ag-menu-divider" />

                  {acpStatus.connected ? (
                    <button
                      type="button"
                      className="ag-menu-item btn-danger"
                      onClick={() => {
                        setAcpMenuOpen(false);
                        onDisconnectACP();
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <Power size={12} /> 断开当前连接
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="ag-menu-item"
                      disabled={acpConnecting}
                      onClick={() => {
                        setAcpMenuOpen(false);
                        onConnectDefault();
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <Plug size={12} /> 连接 {activeAgentLabel}
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Right: History, New Session, Send/Stop */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <button
                type="button"
                className={`ag-tool-icon ${showHistory ? 'is-active' : ''}`}
                onClick={() => setShowHistory((h) => !h)}
                title={`历史记录 (${savedInsights.length})`}
              >
                <History size={13} />
                {savedInsights.length > 0 && (
                  <span className="num" style={{ fontSize: 10.5 }}>
                    {savedInsights.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                className="ag-tool-icon"
                disabled={acpStatus.busy}
                onClick={() => {
                  setShowHistory(false);
                  onNewSession();
                }}
                title="开启新会话"
              >
                <SquarePen size={13} />
              </button>

              {acpStatus.busy ? (
                <button
                  type="button"
                  className="ag-send-btn is-stop"
                  onClick={onCancelPrompt}
                  title="停止生成"
                >
                  <Square size={11} fill="currentColor" />
                </button>
              ) : (
                <button
                  type="button"
                  className="ag-send-btn"
                  disabled={!input.trim()}
                  onClick={handleSend}
                  title="发送 (Enter)"
                >
                  <ArrowUp size={14} strokeWidth={2.4} />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
