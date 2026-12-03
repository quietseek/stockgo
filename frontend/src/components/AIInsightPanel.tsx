import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertCircle,
  ArrowUp,
  Check,
  ChevronDown,
  History,
  Loader2,
  Paperclip,
  Settings,
  ShieldAlert,
  Sparkles,
  Square,
  SquarePen,
  Trash2,
  Wrench,
} from 'lucide-react';
import type {
  AssistantBlock,
  ChatTurn,
  InsightRecord,
  PendingPermission,
  ProviderProfile,
  ProviderStatus,
  WatchlistItem,
} from '../types/domain';
import { isMobilePlatform } from '../services/wailsBridge';
import { normalizeSymbolKey } from '../utils/format';

interface AIInsightPanelProps {
  providers: ProviderProfile[];
  activeProvider: ProviderProfile | null;
  providerStatus: ProviderStatus;
  providerSwitching: boolean;
  selectedItem: WatchlistItem | null;
  turns: ChatTurn[];
  pendingPermission: PendingPermission | null;
  savedInsights: InsightRecord[];
  onQuickStockDiagnose: () => void;
  onQuickPortfolioReview: () => void;
  onQuickMarketBriefing: () => void;
  onSendMessage: (text: string, includeSelectedContext: boolean) => void;
  onCancelPrompt: () => void;
  onNewSession: () => void;
  onSwitchProvider: (profile: ProviderProfile) => void;
  onOpenProviderSettings: () => void;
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
                {block.title || block.toolKind || '行情查询'}
              </span>
            </span>
            <span className="ai-tool-status">
              {isDone ? (
                <Check size={12} style={{ color: '#16a34a' }} />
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
  providers,
  activeProvider,
  providerStatus,
  providerSwitching,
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
  onSwitchProvider,
  onOpenProviderSettings,
  onRespondPermission,
  onLoadInsight,
  onDeleteInsight,
}) => {
  const mobile = isMobilePlatform();
  const [input, setInput] = useState('');
  const [includeContext, setIncludeContext] = useState(true);
  const [showHistory, setShowHistory] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<'current' | 'all'>('current');
  const [menuOpen, setMenuOpen] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const visibleProviders = useMemo(
    () =>
      providers.filter((p) => {
        if (mobile && p.kind === 'acp') return false;
        if (p.kind === 'acp' && p.installed === false && p.id !== activeProvider?.id) return false;
        return true;
      }),
    [providers, mobile, activeProvider?.id]
  );

  const selectedKey = selectedItem ? normalizeSymbolKey(selectedItem.symbol) : '';

  // Close popovers and reset filter when switching target stock
  useEffect(() => {
    setShowHistory(false);
    setMenuOpen(false);
    setHistoryFilter(selectedKey ? 'current' : 'all');
  }, [selectedKey]);

  const filteredInsights = useMemo(() => {
    if (historyFilter === 'current' && selectedKey) {
      return savedInsights.filter((rec) => normalizeSymbolKey(rec.symbol) === selectedKey);
    }
    return savedInsights;
  }, [savedInsights, historyFilter, selectedKey]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns, pendingPermission]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [menuOpen]);

  const handleSubmit = () => {
    const trimmed = input.trim();
    if (!trimmed || providerStatus.busy) return;
    onSendMessage(trimmed, includeContext);
    setInput('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const dotStatusClass = providerStatus.busy || providerSwitching
    ? 'is-busy'
    : providerStatus.connected || (activeProvider && activeProvider.kind !== 'acp' && activeProvider.apiKey)
      ? 'is-online'
      : providerStatus.lastError
        ? 'is-error'
        : '';

  return (
    <div className="mg-ai-panel">
      {/* Main Scroll Area: History View or Stock-Bound Chat Timeline (no redundant topbar) */}
      {showHistory ? (
        <div className="mg-ai-scroll">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <strong style={{ fontSize: 12.5 }}>历史洞察 ({filteredInsights.length})</strong>
            <div style={{ display: 'flex', gap: 4 }}>
              {selectedItem && (
                <button
                  type="button"
                  className={`mg-icon-btn ${historyFilter === 'current' ? 'is-active' : ''}`}
                  onClick={() => setHistoryFilter('current')}
                >
                  {selectedItem.name}
                </button>
              )}
              <button
                type="button"
                className={`mg-icon-btn ${historyFilter === 'all' ? 'is-active' : ''}`}
                onClick={() => setHistoryFilter('all')}
              >
                全部
              </button>
            </div>
          </div>

          {filteredInsights.length === 0 ? (
            <div className="mg-ai-empty">
              <div className="mg-ai-empty-tip">
                {historyFilter === 'current' && selectedItem
                  ? `暂无 ${selectedItem.name} 的历史洞察记录`
                  : '暂无历史洞察归档'}
              </div>
            </div>
          ) : (
            <div className="mg-provider-list">
              {filteredInsights.map((rec) => (
                <div
                  key={rec.id}
                  className="mg-provider-card"
                  onClick={() => {
                    onLoadInsight(rec);
                    setShowHistory(false);
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span className="mg-tag">{scopeBadgeLabel(rec)}</span>
                      <span
                        style={{
                          fontSize: 12.5,
                          fontWeight: 500,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {rec.title}
                      </span>
                    </div>
                    <div className="num" style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 3 }}>
                      {rec.agentName} · {formatShortTime(rec.createdAt)}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="mg-icon-btn"
                    title="删除记录"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteInsight(rec.id);
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="mg-ai-scroll">
          {turns.length === 0 ? (
            <div className="mg-ai-empty">
              <Sparkles size={26} strokeWidth={1.4} className="mg-ai-empty-icon" />
              <div className="mg-ai-empty-tip">
                {selectedItem
                  ? `尚未对「${selectedItem.name} (${selectedItem.code})」生成洞察，点击下方快捷指令或直接提问。`
                  : '选择快捷分析指令或直接输入投研问题，系统将结合实时行情与持仓流水流式作答。'}
              </div>

              <div className="mg-pill-actions">
                {selectedItem && (
                  <button
                    type="button"
                    className="mg-pill-btn is-primary"
                    disabled={providerStatus.busy}
                    onClick={onQuickStockDiagnose}
                  >
                    <Sparkles size={12} /> 深度诊断 {selectedItem.name}
                  </button>
                )}
                <button
                  type="button"
                  className="mg-pill-btn"
                  disabled={providerStatus.busy}
                  onClick={onQuickPortfolioReview}
                >
                  组合复盘
                </button>
                <button
                  type="button"
                  className="mg-pill-btn"
                  disabled={providerStatus.busy}
                  onClick={onQuickMarketBriefing}
                >
                  盘面速报
                </button>
              </div>

              {providerStatus.lastError && (
                <div
                  style={{
                    marginTop: 4,
                    padding: '6px 10px',
                    borderRadius: 7,
                    fontSize: 11.5,
                    color: 'var(--up)',
                    background: 'var(--up-soft)',
                    maxWidth: 340,
                  }}
                >
                  {providerStatus.lastError}
                </div>
              )}
            </div>
          ) : (
            <>
              {turns.map((turn) => (
                <div key={turn.id} className={`ai-turn is-${turn.role}`}>
                  {turn.role === 'user' ? (
                    <div className="ai-user-bubble">{turn.title || turn.content}</div>
                  ) : (
                    <div className="ai-assistant-body">
                      {turn.blocks && turn.blocks.length > 0 ? (
                        <TimelineBlocks blocks={turn.blocks} />
                      ) : turn.content ? (
                        <div className="ai-markdown">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>{turn.content}</ReactMarkdown>
                        </div>
                      ) : turn.streaming ? (
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-muted)' }}>
                          <Loader2 size={13} className="spin" /> 思考与拉取行情中...
                        </div>
                      ) : null}
                      {turn.error && (
                        <div style={{ marginTop: 6, fontSize: 12, color: 'var(--up)' }}>{turn.error}</div>
                      )}
                    </div>
                  )}
                </div>
              ))}

              {pendingPermission && (
                <div className="mg-provider-editor">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600 }}>
                    <ShieldAlert size={14} style={{ color: 'var(--amber)' }} />
                    <span>请求执行权限：{pendingPermission.toolTitle}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {pendingPermission.options.map((opt) => (
                      <button
                        key={opt.optionId}
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => onRespondPermission(pendingPermission.permissionId, opt.optionId, false)}
                      >
                        {opt.name}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onRespondPermission(pendingPermission.permissionId, '', true)}
                    >
                      拒绝
                    </button>
                  </div>
                </div>
              )}

              <div ref={bottomRef} />
            </>
          )}
        </div>
      )}

      {/* Unified Floating Rounded Composer with Integrated Provider Switcher, New Chat & History */}
      <div className="mg-composer-wrap">
        <div className="mg-composer">
          <textarea
            ref={textareaRef}
            rows={2}
            placeholder={
              selectedItem
                ? `向 ${activeProvider?.name || 'AI'} 提问，如分析 ${selectedItem.name} 的支撑位与仓位建议...`
                : `向 ${activeProvider?.name || 'AI'} 提问或输入分析指令...`
            }
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              e.target.style.height = 'auto';
              e.target.style.height = `${Math.min(e.target.scrollHeight, 132)}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
          />

          <div className="mg-composer-foot">
            <div className="mg-composer-left">
              {/* Upward Provider / ACP Switcher */}
              <div className="mg-provider-picker" ref={menuRef}>
                <button
                  type="button"
                  className="mg-composer-provider-btn"
                  onClick={() => setMenuOpen((v) => !v)}
                  title="切换供应商 / ACP"
                >
                  <span className={`mg-dot ${dotStatusClass}`} />
                  <span className="mg-composer-provider-name">
                    {providerSwitching ? '连接中…' : activeProvider?.name || '配置供应商'}
                  </span>
                  <ChevronDown size={12} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                </button>

                {menuOpen && (
                  <div className="mg-provider-dropdown is-upward">
                    <div className="mg-dropdown-section">切换供应商</div>
                    {visibleProviders.map((p) => {
                      const active = activeProvider?.id === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          className={`mg-dropdown-item ${active ? 'is-active' : ''}`}
                          onClick={() => {
                            setMenuOpen(false);
                            onSwitchProvider(p);
                          }}
                        >
                          <span style={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {p.name}
                            </span>
                            <span className="num" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                              {p.kind === 'acp' ? '本地 ACP' : p.model || p.kind}
                            </span>
                          </span>
                          {active && <Check size={13} />}
                        </button>
                      );
                    })}
                    <div className="mg-dropdown-divider" />
                    <button
                      type="button"
                      className="mg-dropdown-item"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenProviderSettings();
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <Settings size={12} /> 管理供应商配置
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {selectedItem && (
                <button
                  type="button"
                  className={`mg-context-pill ${includeContext ? 'is-active' : ''}`}
                  onClick={() => setIncludeContext((v) => !v)}
                  title="点击切换是否在提问时自动附带当前标的实时行情与持仓摘要"
                >
                  <Paperclip size={11} />
                  <span>{includeContext ? selectedItem.name : `未引用`}</span>
                </button>
              )}
            </div>

            <div className="mg-composer-right">
              <button
                type="button"
                className="mg-composer-tool-btn"
                onClick={onNewSession}
                disabled={providerStatus.busy}
                title="新对话"
              >
                <SquarePen size={13.5} />
              </button>
              <button
                type="button"
                className={`mg-composer-tool-btn ${showHistory ? 'is-active' : ''}`}
                onClick={() => setShowHistory((v) => !v)}
                title="历史对话"
              >
                <History size={13.5} />
              </button>

              {providerStatus.busy ? (
                <button
                  type="button"
                  className="mg-send-btn is-stop"
                  onClick={onCancelPrompt}
                  title="停止生成"
                >
                  <Square size={11} fill="currentColor" />
                </button>
              ) : (
                <button
                  type="button"
                  className="mg-send-btn"
                  disabled={!input.trim()}
                  onClick={handleSubmit}
                  title="发送 (Enter)"
                >
                  <ArrowUp size={15} />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
