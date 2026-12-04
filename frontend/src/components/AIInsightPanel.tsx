import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowUp,
  Bell,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileText,
  History,
  LineChart,
  Loader2,
  MessageSquare,
  Paperclip,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Square,
  SquarePen,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import type {
  AssistantBlock,
  ChatTurn,
  InsightScope,
  InsightSessionSummary,
  PendingPermission,
  PriceLevel,
  ProviderProfile,
  ProviderStatus,
  WatchlistItem,
} from '../types/domain';
import { isMobilePlatform } from '../services/wailsBridge';
import { normalizeSymbolKey } from '../utils/format';
import { BACK_PRIORITY, useBackHandler } from '../utils/mobileBack';
import {
  extractPriceLevelsFromMarkdown,
  PRICE_LEVEL_META,
  stripPriceLevelsFence,
} from '../utils/priceLevels';
import {
  extractActionProposalsFromMarkdown,
  stripActionProposalsFence,
  type AIActionProposal,
} from '../utils/actionProposals';
import { readReportDocumentFile, type AttachedReportDoc } from '../utils/docReader';
import { ALERT_KIND_LABELS } from '../engine/alertEngine';
import type { QuantToolTab } from './AIQuantToolsModal';
import { MarkdownContent } from './ui/MarkdownContent';

function cleanAssistantMarkdown(text: string): string {
  return stripActionProposalsFence(stripPriceLevelsFence(text));
}

function describeActionProposal(act: AIActionProposal): { badge: string; title: string; detail: string } {
  if (act.type === 'add_watchlist') {
    return {
      badge: '加自选',
      title: `${act.name} (${act.symbol})`,
      detail: `市场 ${act.market}${act.group ? ` · 分组「${act.group}」` : ''}`,
    };
  }
  if (act.type === 'record_transaction') {
    const dir =
      act.txType === 'buy' ? '买入' : act.txType === 'sell' ? '卖出' : act.txType === 'dividend' ? '分红' : '税费';
    return {
      badge: `记${dir}`,
      title: `${act.name} (${act.symbol})`,
      detail:
        act.txType === 'buy' || act.txType === 'sell'
          ? `${act.shares} 股 @ ${act.price} ${act.currency} · 费用 ${act.fee} · ${act.executedAt.replace('T', ' ')}`
          : `金额 ${act.amount || act.fee} ${act.currency} · ${act.executedAt.replace('T', ' ')}`,
    };
  }
  return {
    badge: '设预警',
    title: `${act.name}${act.symbol ? ` (${act.symbol})` : ''}`,
    detail: `${ALERT_KIND_LABELS[act.kind]} ${act.threshold > 0 ? act.threshold : ''}${act.note ? ` · ${act.note}` : ''}`,
  };
}

export interface ActiveSessionHeaderInfo {
  sessionId: string;
  title: string;
  scope: InsightScope;
  symbol: string;
}

interface AIInsightPanelProps {
  providers: ProviderProfile[];
  activeProvider: ProviderProfile | null;
  providerStatus: ProviderStatus;
  providerSwitching: boolean;
  watchlist: WatchlistItem[];
  selectedItem: WatchlistItem | null;
  sessionTargetItem: WatchlistItem | null;
  sessionTargetPrice?: number;
  activeSession: ActiveSessionHeaderInfo | null;
  turns: ChatTurn[];
  pendingPermission: PendingPermission | null;
  sessions: InsightSessionSummary[];
  onQuickStockDiagnose: () => void;
  onQuickPortfolioReview: () => void;
  onQuickMarketBriefing: () => void;
  onQuickBehaviorReview: () => void;
  onQuickThesisReview?: () => void;
  onOpenQuantTools?: (tab: QuantToolTab) => void;
  onApplyPriceLevels?: (levels: PriceLevel[], targetItem: WatchlistItem) => void;
  onExecuteActionProposal?: (action: AIActionProposal) => Promise<void> | void;
  onSendReportDoc?: (doc: AttachedReportDoc, question: string) => void;
  activeAlertCount?: number;
  pendingBriefing?: 'morning' | 'close' | null;
  onTriggerScheduledBriefing?: (kind: 'morning' | 'close') => void;
  onDismissScheduledBriefing?: () => void;
  onSendMessage: (text: string, includeTargetContext: boolean) => void;
  onCancelPrompt: () => void;
  onNewSession: () => void;
  onSwitchProvider: (profile: ProviderProfile) => void;
  onOpenProviderSettings: () => void;
  onRespondPermission: (permissionId: string, optionId: string, cancelled: boolean) => void;
  onSelectSession: (session: InsightSessionSummary) => void;
  onDeleteSession: (sessionId: string) => void;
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

function scopeBadgeLabel(
  scope: InsightScope,
  symbol: string,
  stockNameBySymbol: Map<string, string>
): string {
  if (symbol) {
    return stockNameBySymbol.get(normalizeSymbolKey(symbol)) || symbol;
  }
  if (scope === 'portfolio') return '组合';
  if (scope === 'market') return '盘面';
  if (scope === 'behavior') return '行为';
  if (scope === 'compare') return '对比';
  if (scope === 'screener') return '选股';
  if (scope === 'backtest') return '回测';
  if (scope === 'alert') return '异动';
  return '全局';
}

const ThoughtBlockView: React.FC<{ text: string }> = ({ text }) => {
  const [open, setOpen] = useState(false);
  const cleaned = text.trim();
  if (!cleaned) return null;

  return (
    <div className="ai-thought-block">
      <button
        type="button"
        className={`ai-thought-toggle ${open ? 'is-open' : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <Brain size={12} />
        <span>思考过程</span>
        <ChevronRight size={12} className="ai-thought-caret" />
      </button>
      {open && (
        <div className="ai-thought-body">
          <MarkdownContent>{cleaned}</MarkdownContent>
        </div>
      )}
    </div>
  );
};

const ToolBlockView: React.FC<{
  block: Extract<AssistantBlock, { kind: 'tool' }>;
}> = ({ block }) => {
  const [open, setOpen] = useState(false);
  const st = (block.status || '').toLowerCase();
  const isDone = st === 'completed' || st === 'done' || st === 'succeeded';
  const isErr = st === 'failed' || st === 'error' || st === 'cancelled';
  const hasDetail = Boolean(block.detail && block.detail.trim());

  return (
    <div className={`ai-tool-card ${open ? 'is-open' : ''}`}>
      <div
        className={`ai-tool-row ${hasDetail ? 'is-clickable' : ''}`}
        onClick={hasDetail ? () => setOpen((v) => !v) : undefined}
        role={hasDetail ? 'button' : undefined}
        tabIndex={hasDetail ? 0 : undefined}
        onKeyDown={
          hasDetail
            ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setOpen((v) => !v);
                }
              }
            : undefined
        }
      >
        <span className="ai-tool-name">
          <Wrench size={11} style={{ flexShrink: 0, opacity: 0.7 }} />
          <span className="num ai-tool-title">
            {block.title || block.toolKind || '工具调用'}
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
          {hasDetail && (
            <ChevronRight size={11} className={`ai-tool-caret ${open ? 'is-open' : ''}`} />
          )}
        </span>
      </div>
      {open && hasDetail && <pre className="ai-tool-detail num">{block.detail}</pre>}
    </div>
  );
};

const TimelineBlocks: React.FC<{ blocks: AssistantBlock[] }> = ({ blocks }) => (
  <div className="ai-timeline">
    {blocks.map((block) => {
      if (block.kind === 'thought') {
        return <ThoughtBlockView key={block.id} text={block.text} />;
      }
      if (block.kind === 'tool') {
        return <ToolBlockView key={block.id} block={block} />;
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
          <MarkdownContent>{cleanAssistantMarkdown(block.text)}</MarkdownContent>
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
  watchlist,
  selectedItem,
  sessionTargetItem,
  sessionTargetPrice,
  activeSession,
  turns,
  pendingPermission,
  sessions,
  onQuickStockDiagnose,
  onQuickPortfolioReview,
  onQuickMarketBriefing,
  onQuickBehaviorReview,
  onQuickThesisReview,
  onOpenQuantTools,
  onApplyPriceLevels,
  onExecuteActionProposal,
  onSendReportDoc,
  activeAlertCount = 0,
  pendingBriefing = null,
  onTriggerScheduledBriefing,
  onDismissScheduledBriefing,
  onSendMessage,
  onCancelPrompt,
  onNewSession,
  onSwitchProvider,
  onOpenProviderSettings,
  onRespondPermission,
  onSelectSession,
  onDeleteSession,
}) => {
  const mobile = isMobilePlatform();
  const [input, setInput] = useState('');
  const [includeContext, setIncludeContext] = useState(true);
  const [showHistory, setShowHistory] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'current' | 'global'>('all');
  const [menuOpen, setMenuOpen] = useState(false);
  const [attachedDoc, setAttachedDoc] = useState<AttachedReportDoc | null>(null);
  const [docError, setDocError] = useState('');
  const [actionStates, setActionStates] = useState<Record<string, 'done' | 'dismissed' | 'busy'>>({});

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);

  useBackHandler(menuOpen, () => setMenuOpen(false), BACK_PRIORITY.OVERLAY);
  useBackHandler(showHistory, () => setShowHistory(false), BACK_PRIORITY.SUBVIEW);

  const visibleProviders = useMemo(
    () =>
      providers.filter((p) => {
        if (mobile && p.kind === 'acp') return false;
        if (p.kind === 'acp' && p.installed === false && p.id !== activeProvider?.id) return false;
        return true;
      }),
    [providers, mobile, activeProvider?.id]
  );

  const stockNameBySymbol = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of watchlist) {
      map.set(normalizeSymbolKey(item.symbol), item.name);
    }
    return map;
  }, [watchlist]);

  const selectedKey = selectedItem ? normalizeSymbolKey(selectedItem.symbol) : '';
  const isGlobalActiveSession = Boolean(activeSession && turns.length > 0 && !activeSession.symbol);

  // Align context toggle cleanly when switching between stock-bound, global, and fresh sessions
  useEffect(() => {
    if (isGlobalActiveSession) {
      setIncludeContext(false);
    } else if (sessionTargetItem) {
      setIncludeContext(true);
    }
  }, [activeSession?.sessionId, isGlobalActiveSession, sessionTargetItem?.symbol]);

  useEffect(() => {
    setMenuOpen(false);
    if (!selectedKey && historyFilter === 'current') {
      setHistoryFilter('all');
    }
  }, [selectedKey, historyFilter]);

  const filteredSessions = useMemo(() => {
    if (historyFilter === 'current' && selectedKey) {
      return sessions.filter((s) => normalizeSymbolKey(s.symbol) === selectedKey);
    }
    if (historyFilter === 'global') {
      return sessions.filter((s) => !s.symbol);
    }
    return sessions;
  }, [sessions, historyFilter, selectedKey]);

  const recentSessions = useMemo(() => sessions.slice(0, 3), [sessions]);
  const roundCount = useMemo(
    () => turns.filter((t) => t.role === 'user').length,
    [turns]
  );

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns, pendingPermission]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('.mg-picker-sheet')) return;
      if (menuRef.current && !menuRef.current.contains(target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [menuOpen]);

  const handleSubmit = () => {
    const trimmed = input.trim();
    if (providerStatus.busy) return;
    if (attachedDoc && onSendReportDoc) {
      onSendReportDoc(attachedDoc, trimmed);
      setAttachedDoc(null);
      setDocError('');
      setInput('');
      setShowHistory(false);
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
      return;
    }
    if (!trimmed) return;
    onSendMessage(trimmed, includeContext);
    setInput('');
    setShowHistory(false);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleSelectReportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setDocError('');
    try {
      const parsed = await readReportDocumentFile(file);
      setAttachedDoc(parsed);
    } catch (err) {
      setDocError(err instanceof Error ? err.message : '读取文档失败');
    }
  };

  const dotStatusClass = providerStatus.busy || providerSwitching
    ? 'is-busy'
    : providerStatus.connected || (activeProvider && activeProvider.kind !== 'acp' && activeProvider.apiKey)
      ? 'is-online'
      : providerStatus.lastError
        ? 'is-error'
        : '';

  const contextDisplayItem = sessionTargetItem;
  const activeScopeBadge =
    activeSession && turns.length > 0
      ? scopeBadgeLabel(activeSession.scope, activeSession.symbol, stockNameBySymbol)
      : '';

  return (
    <div className="mg-ai-panel">
      {/* Compact Session Bar: Clearly shows active thread, New Chat, and Session History */}
      <div className="mg-ai-sessionbar">
        <div className="mg-ai-session-info">
          {showHistory ? (
            <span className="mg-ai-session-title" style={{ fontWeight: 600 }}>
              历史会话 ({sessions.length})
            </span>
          ) : turns.length > 0 && activeSession ? (
            <>
              <span className="mg-tag">{activeScopeBadge}</span>
              <span className="mg-ai-session-title" title={activeSession.title}>
                {activeSession.title}
              </span>
              {roundCount > 0 && (
                <span className="mg-ai-session-rounds num">{roundCount}轮</span>
              )}
            </>
          ) : (
            <span className="mg-ai-session-title is-muted">
              新对话{selectedItem ? ` · ${selectedItem.name}` : ''}
            </span>
          )}
        </div>

        <div className="mg-ai-session-actions">
          <button
            type="button"
            className="mg-session-action-btn"
            onClick={() => {
              setShowHistory(false);
              onNewSession();
            }}
            disabled={providerStatus.busy || (!showHistory && turns.length === 0)}
            title="开启独立新对话"
          >
            <SquarePen size={12.5} />
            <span>新对话</span>
          </button>
          <button
            type="button"
            className={`mg-session-action-btn ${showHistory ? 'is-active' : ''}`}
            onClick={() => setShowHistory((v) => !v)}
            title="切换历史会话"
          >
            <History size={12.5} />
            <span>历史{sessions.length > 0 ? ` (${sessions.length})` : ''}</span>
          </button>
        </div>
      </div>

      {/* Main Scroll Area: Grouped Session History or Active Thread Timeline */}
      {showHistory ? (
        <div className="mg-ai-scroll">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ display: 'flex', gap: 4, minWidth: 0, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`mg-icon-btn mg-history-filter-btn ${historyFilter === 'all' ? 'is-active' : ''}`}
                onClick={() => setHistoryFilter('all')}
              >
                全部 ({sessions.length})
              </button>
              {selectedItem && (
                <button
                  type="button"
                  className={`mg-icon-btn mg-history-stock-btn ${historyFilter === 'current' ? 'is-active' : ''}`}
                  onClick={() => setHistoryFilter('current')}
                  title={selectedItem.name}
                >
                  <span className="mg-truncate-text">{selectedItem.name}</span>
                </button>
              )}
              <button
                type="button"
                className={`mg-icon-btn mg-history-filter-btn ${historyFilter === 'global' ? 'is-active' : ''}`}
                onClick={() => setHistoryFilter('global')}
              >
                全局
              </button>
            </div>
            <button
              type="button"
              className="mg-icon-btn"
              onClick={() => setShowHistory(false)}
              title="返回对话"
            >
              <X size={13} />
            </button>
          </div>

          {filteredSessions.length === 0 ? (
            <div className="mg-ai-empty">
              <div className="mg-ai-empty-tip">暂无历史会话</div>
            </div>
          ) : (
            <div className="mg-provider-list">
              {filteredSessions.map((sess) => {
                const isCurrent = activeSession?.sessionId === sess.sessionId && turns.length > 0;
                return (
                  <div
                    key={sess.sessionId}
                    className={`mg-provider-card ${isCurrent ? 'is-active-session' : ''}`}
                    onClick={() => {
                      onSelectSession(sess);
                      setShowHistory(false);
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span className="mg-tag">
                          {scopeBadgeLabel(sess.scope, sess.symbol, stockNameBySymbol)}
                        </span>
                        <span
                          style={{
                            fontSize: 12.5,
                            fontWeight: 500,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {sess.title}
                        </span>
                      </div>
                      <div className="num" style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 3 }}>
                        {sess.turnCount} 轮 · {sess.agentName} · {formatShortTime(sess.updatedAt)}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="mg-icon-btn"
                      title="删除整段会话"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteSession(sess.sessionId);
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="mg-ai-scroll">
          {turns.length === 0 ? (
            <div className="mg-ai-empty">
              <Sparkles size={26} strokeWidth={1.4} className="mg-ai-empty-icon" />
              {selectedItem && (
                <div className="mg-ai-empty-tip">
                  {selectedItem.name} · {selectedItem.code}
                </div>
              )}

              <div className="mg-pill-actions">
                {selectedItem && (
                  <button
                    type="button"
                    className="mg-pill-btn is-primary"
                    disabled={providerStatus.busy}
                    onClick={onQuickStockDiagnose}
                    title={`在新会话中深度诊断 ${selectedItem.name}`}
                  >
                    <Sparkles size={12} style={{ flexShrink: 0 }} />
                    <span className="mg-pill-btn-label">深度诊断 {selectedItem.name}</span>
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
                <button
                  type="button"
                  className="mg-pill-btn"
                  disabled={providerStatus.busy}
                  onClick={onQuickBehaviorReview}
                >
                  行为体检
                </button>
                {selectedItem && onQuickThesisReview && (
                  <button
                    type="button"
                    className="mg-pill-btn"
                    disabled={providerStatus.busy}
                    onClick={onQuickThesisReview}
                  >
                    逻辑回溯
                  </button>
                )}
                {onOpenQuantTools && (
                  <>
                    <button
                      type="button"
                      className="mg-pill-btn"
                      disabled={providerStatus.busy}
                      onClick={() => onOpenQuantTools('compare')}
                    >
                      标的 PK
                    </button>
                    <button
                      type="button"
                      className="mg-pill-btn"
                      disabled={providerStatus.busy}
                      onClick={() => onOpenQuantTools('screener')}
                    >
                      智能选股
                    </button>
                    <button
                      type="button"
                      className="mg-pill-btn"
                      disabled={providerStatus.busy}
                      onClick={() => onOpenQuantTools('backtest')}
                    >
                      策略回测
                    </button>
                    <button
                      type="button"
                      className="mg-pill-btn"
                      disabled={providerStatus.busy}
                      onClick={() => onOpenQuantTools('lookthrough')}
                    >
                      持仓穿透
                    </button>
                    <button
                      type="button"
                      className="mg-pill-btn"
                      disabled={providerStatus.busy}
                      onClick={() => onOpenQuantTools('alerts')}
                    >
                      预警异动{activeAlertCount > 0 ? ` (${activeAlertCount})` : ''}
                    </button>
                  </>
                )}
              </div>

              {pendingBriefing && onTriggerScheduledBriefing && (
                <div
                  className="mg-provider-editor"
                  style={{ marginTop: 6, maxWidth: 360, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
                >
                  <span style={{ fontSize: 12, fontWeight: 500 }}>
                    {pendingBriefing === 'morning' ? '🌅 今日盘前早报时间已到' : '🌇 今日收盘复盘时间已到'}
                  </span>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={providerStatus.busy}
                      onClick={() => onTriggerScheduledBriefing(pendingBriefing)}
                    >
                      一键生成
                    </button>
                    {onDismissScheduledBriefing && (
                      <button
                        type="button"
                        className="mg-icon-btn"
                        onClick={onDismissScheduledBriefing}
                        title="稍后"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {recentSessions.length > 0 && (
                <div className="mg-recent-sessions">
                  <div className="mg-recent-sessions-head">
                    <span>最近会话</span>
                    {sessions.length > 3 && (
                      <button
                        type="button"
                        className="mg-recent-sessions-more"
                        onClick={() => setShowHistory(true)}
                      >
                        查看全部
                      </button>
                    )}
                  </div>
                  <div className="mg-recent-sessions-list">
                    {recentSessions.map((sess) => (
                      <button
                        key={sess.sessionId}
                        type="button"
                        className="mg-recent-session-item"
                        onClick={() => onSelectSession(sess)}
                      >
                        <MessageSquare size={12} style={{ flexShrink: 0, opacity: 0.65 }} />
                        <span className="mg-tag">
                          {scopeBadgeLabel(sess.scope, sess.symbol, stockNameBySymbol)}
                        </span>
                        <span className="mg-recent-session-title">{sess.title}</span>
                        <span className="mg-recent-session-meta num">
                          {sess.turnCount}轮 · {formatShortTime(sess.updatedAt)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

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
              {turns.map((turn) => {
                const fullText =
                  turn.blocks && turn.blocks.length > 0
                    ? turn.blocks
                        .filter(
                          (b): b is Extract<AssistantBlock, { kind: 'text' }> => b.kind === 'text'
                        )
                        .map((b) => b.text)
                        .join('\n')
                    : turn.content || '';
                const levelTarget = sessionTargetItem;
                const detectedLevels =
                  turn.role === 'assistant' && !turn.streaming && levelTarget && onApplyPriceLevels
                    ? extractPriceLevelsFromMarkdown(fullText, sessionTargetPrice)
                    : [];
                const detectedActions =
                  turn.role === 'assistant' && !turn.streaming && onExecuteActionProposal
                    ? extractActionProposalsFromMarkdown(fullText)
                    : [];

                return (
                  <div key={turn.id} className={`ai-turn is-${turn.role}`}>
                    {turn.role === 'user' ? (
                      <div className="ai-user-bubble">{turn.title || turn.content}</div>
                    ) : (
                      <div className="ai-assistant-body">
                        {turn.blocks && turn.blocks.length > 0 ? (
                          <TimelineBlocks blocks={turn.blocks} />
                        ) : turn.content ? (
                          <div className="ai-markdown">
                            <MarkdownContent>{cleanAssistantMarkdown(turn.content)}</MarkdownContent>
                          </div>
                        ) : turn.streaming ? (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-muted)' }}>
                            <Loader2 size={13} className="spin" /> 分析中...
                          </div>
                        ) : null}

                        {detectedActions.length > 0 && onExecuteActionProposal && (
                          <div
                            className="mg-provider-editor"
                            style={{ marginTop: 8, padding: '8px 10px', gap: 6 }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5, fontWeight: 600 }}>
                              <ShieldAlert size={13} style={{ color: 'var(--amber)' }} />
                              <span>待确认操作提案（点击确认后才会写入本地账本）</span>
                            </div>
                            {detectedActions.map((act) => {
                              const actKey = `${turn.id}:${act.id}`;
                              const st = actionStates[actKey];
                              const desc = describeActionProposal(act);
                              return (
                                <div
                                  key={actKey}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: 8,
                                    padding: '6px 8px',
                                    borderRadius: 7,
                                    background: 'var(--surface-1)',
                                    border: '1px solid var(--border-subtle)',
                                  }}
                                >
                                  <div style={{ minWidth: 0, flex: 1 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                      <span className="mg-tag">{desc.badge}</span>
                                      <strong style={{ fontSize: 12 }}>{desc.title}</strong>
                                    </div>
                                    <div className="num" style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                                      {desc.detail}
                                    </div>
                                  </div>
                                  {st === 'done' ? (
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, color: '#16a34a', fontWeight: 600 }}>
                                      <CheckCircle2 size={13} /> 已执行
                                    </span>
                                  ) : st === 'dismissed' ? (
                                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>已忽略</span>
                                  ) : (
                                    <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                                      <button
                                        type="button"
                                        className="btn btn-sm btn-primary"
                                        disabled={st === 'busy'}
                                        onClick={async () => {
                                          setActionStates((m) => ({ ...m, [actKey]: 'busy' }));
                                          try {
                                            await onExecuteActionProposal(act);
                                            setActionStates((m) => ({ ...m, [actKey]: 'done' }));
                                          } catch {
                                            setActionStates((m) => {
                                              const cp = { ...m };
                                              delete cp[actKey];
                                              return cp;
                                            });
                                          }
                                        }}
                                      >
                                        确认执行
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-sm btn-ghost"
                                        onClick={() => setActionStates((m) => ({ ...m, [actKey]: 'dismissed' }))}
                                      >
                                        忽略
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {detectedLevels.length > 0 && onApplyPriceLevels && levelTarget && (
                          <div
                            className="mg-provider-editor"
                            style={{ marginTop: 8, padding: '8px 10px', gap: 8 }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.5, fontWeight: 600 }}>
                                <LineChart size={13} style={{ color: 'var(--accent)' }} />
                                识别到 {detectedLevels.length} 个关键价位（{levelTarget.name}）
                              </span>
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                onClick={() => onApplyPriceLevels(detectedLevels, levelTarget)}
                              >
                                画到 K 线图
                              </button>
                            </div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                              {detectedLevels.map((lvl) => {
                                const meta = PRICE_LEVEL_META[lvl.kind] || PRICE_LEVEL_META.support;
                                return (
                                  <span
                                    key={lvl.id}
                                    className="mg-tag num"
                                    style={{
                                      borderColor: meta.color,
                                      color: meta.color,
                                      background: 'transparent',
                                    }}
                                  >
                                    {lvl.label || meta.shortLabel} {lvl.price}
                                  </span>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {turn.error && (
                          <div style={{ marginTop: 6, fontSize: 12, color: 'var(--up)' }}>{turn.error}</div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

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

      {/* Unified Floating Rounded Composer */}
      <div className="mg-composer-wrap">
        {attachedDoc && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '5px 10px',
              marginBottom: 6,
              borderRadius: 8,
              background: 'var(--accent-soft)',
              border: '1px solid var(--accent)',
              fontSize: 11.5,
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
              <FileText size={12.5} style={{ color: 'var(--accent)', flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {attachedDoc.name} ({Math.max(1, Math.round(attachedDoc.text.length / 1000))}k 字
                {attachedDoc.truncated ? '·已截断' : ''}) · 将自动开新会话
              </span>
            </span>
            <button
              type="button"
              className="mg-icon-btn"
              style={{ width: 20, height: 20 }}
              onClick={() => setAttachedDoc(null)}
              title="移除文档"
            >
              <X size={12} />
            </button>
          </div>
        )}
        {docError && (
          <div style={{ fontSize: 11.5, color: 'var(--up)', marginBottom: 6, padding: '0 4px' }}>
            {docError}
          </div>
        )}
        <div className="mg-composer">
          <input
            ref={docInputRef}
            type="file"
            accept=".txt,.md,.csv,.json,.pdf"
            style={{ display: 'none' }}
            onChange={(e) => void handleSelectReportFile(e)}
          />
          <textarea
            ref={textareaRef}
            rows={2}
            placeholder={
              attachedDoc
                ? `针对《${attachedDoc.name}》提问，或直接回车开启新会话速读...`
                : turns.length > 0
                  ? '继续追问当前分析，或点上方「新对话」开启新主题...'
                  : selectedItem
                    ? `问问 ${selectedItem.name}，或说“帮我记一笔 / 设提醒”...`
                    : '输入投研问题，或上传财报/研报文档...'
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
                  title={mobile ? '切换供应商' : '切换供应商 / ACP'}
                >
                  <span className={`mg-dot ${dotStatusClass}`} />
                  <span className="mg-composer-provider-name">
                    {providerSwitching ? '连接中…' : activeProvider?.name || '配置供应商'}
                  </span>
                  <ChevronDown size={12} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                </button>

                {menuOpen &&
                  (mobile || (typeof window !== 'undefined' && window.innerWidth <= 640)
                    ? createPortal(
                        <div
                          className="mg-picker-backdrop"
                          onClick={(e) => {
                            e.stopPropagation();
                            setMenuOpen(false);
                          }}
                        >
                          <div
                            className="mg-picker-sheet"
                            role="listbox"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="mg-picker-header">
                              <div className="mg-picker-handle" aria-hidden="true" />
                              <div className="mg-picker-title">切换供应商</div>
                            </div>
                            <div className="mg-picker-list">
                              {visibleProviders.map((p) => {
                                const active = activeProvider?.id === p.id;
                                return (
                                  <button
                                    key={p.id}
                                    type="button"
                                    className={`mg-picker-option ${active ? 'is-active' : ''}`}
                                    onClick={() => {
                                      setMenuOpen(false);
                                      onSwitchProvider(p);
                                    }}
                                  >
                                    <span className="mg-picker-option-text">
                                      <span className="mg-picker-option-label">{p.name}</span>
                                      <span className="mg-picker-option-hint num">
                                        {p.kind === 'acp' ? '本地 ACP' : p.model || p.kind}
                                      </span>
                                    </span>
                                    {active && <Check size={16} className="mg-select-check" />}
                                  </button>
                                );
                              })}
                              <div className="mg-picker-divider" />
                              <button
                                type="button"
                                className="mg-picker-option"
                                onClick={() => {
                                  setMenuOpen(false);
                                  onOpenProviderSettings();
                                }}
                              >
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                                  <Settings size={15} /> 管理供应商
                                </span>
                              </button>
                            </div>
                          </div>
                        </div>,
                        document.body
                      )
                    : (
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
                              <Settings size={12} /> 管理供应商
                            </span>
                          </button>
                        </div>
                      ))}
              </div>

              {contextDisplayItem && !isGlobalActiveSession && (
                <button
                  type="button"
                  className={`mg-context-pill ${includeContext ? 'is-active' : ''}`}
                  onClick={() => setIncludeContext((v) => !v)}
                  title={
                    includeContext
                      ? `已引用 ${contextDisplayItem.name}，点击取消附带实时行情与持仓摘要`
                      : `点击在提问时自动附带 ${contextDisplayItem.name} 的实时行情与持仓摘要`
                  }
                >
                  <Paperclip size={11} className="mg-context-pill-icon" />
                  <span className="mg-context-pill-label">
                    {includeContext ? contextDisplayItem.name : '未引用'}
                  </span>
                </button>
              )}
            </div>

            <div className="mg-composer-right">
              {onSendReportDoc && (
                <button
                  type="button"
                  className={`mg-composer-tool-btn ${attachedDoc ? 'is-active' : ''}`}
                  onClick={() => docInputRef.current?.click()}
                  disabled={providerStatus.busy}
                  title="上传财报 / 公告 / 研报文档速读 (TXT / MD / PDF)"
                >
                  <FileText size={13.5} />
                </button>
              )}
              {onOpenQuantTools && (
                <button
                  type="button"
                  className={`mg-composer-tool-btn ${activeAlertCount > 0 ? 'is-active' : ''}`}
                  onClick={() => onOpenQuantTools(activeAlertCount > 0 ? 'alerts' : 'compare')}
                  disabled={providerStatus.busy}
                  title="AI 投研工具箱（标的 PK / 选股 / 回测 / 预警 / 穿透）"
                >
                  {activeAlertCount > 0 ? <Bell size={13.5} /> : <SlidersHorizontal size={13.5} />}
                </button>
              )}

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
                  disabled={!input.trim() && !attachedDoc}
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
