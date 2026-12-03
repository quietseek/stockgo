import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Pin, Sparkles } from 'lucide-react';
import type {
  ACPConfig,
  ACPEvent,
  ACPStatus,
  AppState,
  ChatTurn,
  DetectedAgent,
  DetectedEnvironment,
  LiveQuote,
  PendingPermission,
  Transaction,
  WatchlistItem,
} from './types/domain';
import { backend } from './services/wailsBridge';
import {
  fetchIndexQuotes,
  fetchStockDetailBundle,
  fetchWatchlistQuotes,
  type StockDetailData,
} from './services/marketService';
import { computePortfolioSummary } from './engine/ledger';
import { normalizeSymbolKey } from './utils/format';
import {
  buildMarketBriefingPrompt,
  buildPortfolioReviewPrompt,
  buildStockDiagnosisPrompt,
} from './utils/promptBuilder';
import {
  appendStreamChunk,
  extractTurnMarkdown,
  finishAssistantTurn,
  insightRecordsToTurns,
  selectLastSessionRecords,
  upsertPlanBlock,
  upsertToolBlock,
} from './utils/chatStream';
import { TrafficLights } from './components/TrafficLights';
import { StockDetailPanel } from './components/StockDetailPanel';
import { AIInsightPanel } from './components/AIInsightPanel';
import { TransactionModal } from './components/TransactionModal';

const DEFAULT_ACP_STATUS: ACPStatus = {
  connected: false,
  busy: false,
  agentName: '',
  agentVersion: '',
  command: '',
  sessionId: '',
  mcpAttached: false,
  lastError: '',
};

export function InspectorWindow() {
  const [appState, setAppState] = useState<AppState | null>(null);
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'detail' | 'ai'>('detail');
  const [pinned, setPinned] = useState(false);

  const [indices, setIndices] = useState<LiveQuote[]>([]);
  const [quotes, setQuotes] = useState<Record<string, LiveQuote>>({});
  const [chartMode, setChartMode] = useState<'timeline' | 'daily' | 'weekly' | 'monthly'>('timeline');
  const [detailData, setDetailData] = useState<StockDetailData | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Transaction modal inside inspector
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [txDefaultItem, setTxDefaultItem] = useState<WatchlistItem | null>(null);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  // ACP state
  const [detectedEnv, setDetectedEnv] = useState<DetectedEnvironment | null>(null);
  const [acpStatus, setAcpStatus] = useState<ACPStatus>(DEFAULT_ACP_STATUS);
  const [acpConnecting, setAcpConnecting] = useState(false);
  const [chatTurns, setChatTurns] = useState<ChatTurn[]>([]);
  const [pendingPermission, setPendingPermission] = useState<PendingPermission | null>(null);

  const [toast, setToast] = useState('');
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const chatTurnsRef = useRef<ChatTurn[]>([]);
  const acpStatusRef = useRef<ACPStatus>(DEFAULT_ACP_STATUS);
  const activePromptMetaRef = useRef<{
    title: string;
    scope: 'stock' | 'portfolio' | 'market' | 'chat';
    symbol: string;
    prompt: string;
  } | null>(null);
  const activeSessionKeyRef = useRef<string>('');
  const hasRestoredLastSessionRef = useRef<boolean>(false);

  useEffect(() => {
    chatTurnsRef.current = chatTurns;
  }, [chatTurns]);

  useEffect(() => {
    acpStatusRef.current = acpStatus;
  }, [acpStatus]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(''), 2800);
  }, []);

  // 1. Bootstrap state + inspector context + ACP status + detected local agents
  useEffect(() => {
    let active = true;
    Promise.all([
      backend.getAppState(),
      backend.getInspectorContext(),
      backend.getACPStatus(),
      backend.detectACPEnvironment(),
    ])
      .then(([st, ctx, status, env]) => {
        if (!active) return;
        setAppState(st);
        setAcpStatus(status);
        setDetectedEnv(env);
        if (ctx.tab === 'ai' || ctx.tab === 'detail') {
          setActiveTab(ctx.tab);
        }
        if (ctx.symbol) {
          setSelectedSymbol(ctx.symbol);
        } else if (st.watchlist.length > 0) {
          setSelectedSymbol(st.watchlist[0].symbol);
        }
        // Always restore the last saved session on open without auto-sending any message.
        if (!hasRestoredLastSessionRef.current && st.insights.length > 0) {
          hasRestoredLastSessionRef.current = true;
          const lastSession = selectLastSessionRecords(st.insights);
          activeSessionKeyRef.current = lastSession[0]?.sessionId || '';
          setChatTurns(insightRecordsToTurns(lastSession));
        }
      })
      .catch(console.error);

    return () => {
      active = false;
    };
  }, []);

  // 2. Listen for cross-window state sync & inspector open commands (never auto-sends prompts)
  useEffect(() => {
    const unsubState = backend.onStateUpdated((nextState) => {
      setAppState(nextState);
    });
    const unsubOpen = backend.onInspectorOpen((payload) => {
      if (payload.tab === 'ai' || payload.tab === 'detail') {
        setActiveTab(payload.tab);
      }
      if (payload.symbol) {
        setSelectedSymbol(payload.symbol);
      }
    });
    return () => {
      unsubState();
      unsubOpen();
    };
  }, []);

  // 3. Sync theme & color scheme CSS attributes
  useEffect(() => {
    if (!appState) return;
    document.documentElement.dataset.theme = appState.settings.theme || 'dark';
    document.documentElement.dataset.colorScheme = appState.settings.colorScheme || 'cn';
  }, [appState?.settings.theme, appState?.settings.colorScheme]);

  // 4. Subscribe to real-time ACP events
  useEffect(() => {
    const unsub = backend.onACPEvent((evt: ACPEvent) => {
      switch (evt.type) {
        case 'status':
          if (evt.status) setAcpStatus(evt.status);
          break;
        case 'agent_chunk':
          if (evt.text) setChatTurns((prev) => appendStreamChunk(prev, 'text', evt.text!));
          break;
        case 'thought_chunk':
          if (evt.text) setChatTurns((prev) => appendStreamChunk(prev, 'thought', evt.text!));
          break;
        case 'tool_call':
          setChatTurns((prev) =>
            upsertToolBlock(prev, {
              toolCallId: evt.toolCallId || crypto.randomUUID(),
              title: evt.toolTitle || evt.toolKind || '工具调用',
              toolKind: evt.toolKind || '',
              status: evt.toolStatus || 'running',
            })
          );
          break;
        case 'tool_update':
          setChatTurns((prev) =>
            upsertToolBlock(prev, {
              toolCallId: evt.toolCallId || '',
              title: evt.toolTitle || '',
              toolKind: evt.toolKind || '',
              status: evt.toolStatus || 'completed',
            })
          );
          break;
        case 'plan':
          if (evt.text) setChatTurns((prev) => upsertPlanBlock(prev, evt.text!));
          break;
        case 'permission_request':
          if (evt.permissionId) {
            setPendingPermission({
              permissionId: evt.permissionId,
              toolCallId: evt.toolCallId || '',
              toolTitle: evt.toolTitle || '',
              toolKind: evt.toolKind || '',
              options: evt.permissionOptions || [],
            });
          }
          break;
        case 'prompt_done': {
          setPendingPermission(null);
          const finalized = finishAssistantTurn(chatTurnsRef.current);
          setChatTurns(finalized);

          const lastTurn = finalized[finalized.length - 1];
          const meta = activePromptMetaRef.current;
          activePromptMetaRef.current = null;

          if (lastTurn && lastTurn.role === 'assistant') {
            const blocks = lastTurn.blocks || [];
            const responseText = lastTurn.content || extractTurnMarkdown(blocks);
            if (responseText || blocks.length > 0) {
              const insightId = crypto.randomUUID();
              const sessionKey =
                activeSessionKeyRef.current ||
                acpStatusRef.current.sessionId ||
                crypto.randomUUID();
              activeSessionKeyRef.current = sessionKey;

              backend
                .saveInsight({
                  id: insightId,
                  sessionId: sessionKey,
                  title: meta?.title || 'AI 洞察',
                  scope: meta?.scope || 'chat',
                  symbol: meta?.symbol || '',
                  prompt: meta?.prompt || '',
                  response: responseText,
                  blocks,
                  agentName: acpStatusRef.current.agentName || 'ACP',
                  createdAt: new Date().toISOString(),
                })
                .then((saved) => {
                  setAppState(saved);
                  setChatTurns((prev) =>
                    prev.map((t, idx) => (idx >= prev.length - 2 ? { ...t, insightId } : t))
                  );
                })
                .catch(console.error);
            }
          }
          break;
        }
        case 'prompt_error':
          setPendingPermission(null);
          activePromptMetaRef.current = null;
          setChatTurns((prev) => finishAssistantTurn(prev, evt.error || '生成中断'));
          break;
      }
    });
    return () => unsub();
  }, []);

  // 5. Poll quotes for selected stock & portfolio context
  const refreshQuotes = useCallback(async () => {
    if (!appState) return;
    try {
      const [idxList, quoteMap] = await Promise.all([
        fetchIndexQuotes(appState.settings.indices),
        fetchWatchlistQuotes(appState.watchlist),
      ]);
      setIndices(idxList);
      setQuotes((prev) => ({ ...prev, ...quoteMap }));
    } catch {
      // ignore transient errors
    }
  }, [appState?.watchlist, appState?.settings.indices]);

  useEffect(() => {
    if (!appState) return;
    refreshQuotes();
    const intervalMs = Math.max(5, appState.settings.refreshIntervalSec || 10) * 1000;
    const timer = setInterval(refreshQuotes, intervalMs);
    return () => clearInterval(timer);
  }, [refreshQuotes, appState?.settings.refreshIntervalSec]);

  const selectedItem = useMemo(() => {
    if (!appState) return null;
    if (selectedSymbol) {
      const key = normalizeSymbolKey(selectedSymbol);
      const found = appState.watchlist.find((w) => normalizeSymbolKey(w.symbol) === key);
      if (found) return found;
    }
    return appState.watchlist[0] ?? null;
  }, [appState, selectedSymbol]);

  // 6. Fetch detail bundle (timeline + K-line w/ indicators + signals + fund flow)
  useEffect(() => {
    if (!selectedItem) {
      setDetailData(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    const period = chartMode === 'timeline' ? 'daily' : chartMode;

    fetchStockDetailBundle(selectedItem.symbol, selectedItem.market, period)
      .then((bundle) => {
        if (!cancelled) setDetailData(bundle);
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedItem?.symbol, selectedItem?.market, chartMode]);

  const summary = useMemo(() => {
    if (!appState) {
      return computePortfolioSummary([], [], {}, { HKD: 0.925, USD: 7.23, updatedAt: '', source: '' });
    }
    return computePortfolioSummary(
      appState.watchlist,
      appState.transactions,
      quotes,
      appState.settings.fxRates
    );
  }, [appState, quotes]);

  const selectedTransactions = useMemo(() => {
    if (!appState || !selectedItem) return [];
    const key = normalizeSymbolKey(selectedItem.symbol);
    return appState.transactions.filter((t) => normalizeSymbolKey(t.symbol) === key);
  }, [appState?.transactions, selectedItem]);

  // --- ACP Helpers ---
  const connectWithConfig = useCallback(
    async (cfg: ACPConfig): Promise<boolean> => {
      setAcpConnecting(true);
      try {
        const st = await backend.connectACP(cfg);
        setAcpStatus(st);
        showToast(`已连接 ${st.agentName}${st.mcpAttached ? ' · MCP' : ''}`);
        return true;
      } catch (e) {
        const msg = e instanceof Error ? e.message : '连接失败';
        showToast(msg);
        setAcpStatus((prev) => ({ ...prev, lastError: msg }));
        return false;
      } finally {
        setAcpConnecting(false);
      }
    },
    [showToast]
  );

  const ensureACPConnected = useCallback(async (): Promise<boolean> => {
    if (acpStatusRef.current.connected) return true;
    if (!appState) return false;
    return connectWithConfig(appState.settings.acp);
  }, [appState, connectWithConfig]);

  const handleSelectAgent = useCallback(
    async (agent: DetectedAgent) => {
      if (!appState) return;
      const nextACP: ACPConfig = {
        ...appState.settings.acp,
        agentPreset: agent.id,
        command: agent.command,
        args: agent.args,
        workDir: appState.settings.acp.workDir || detectedEnv?.defaultWorkDir || '',
      };
      const saved = await backend.saveSettings({ ...appState.settings, acp: nextACP });
      setAppState(saved);
      await connectWithConfig(nextACP);
    },
    [appState, connectWithConfig, detectedEnv?.defaultWorkDir]
  );

  const handleToggleMCP = useCallback(
    async (enabled: boolean) => {
      if (!appState) return;
      const nextACP: ACPConfig = {
        ...appState.settings.acp,
        attachStockMcp: enabled,
      };
      const saved = await backend.saveSettings({ ...appState.settings, acp: nextACP });
      setAppState(saved);
      if (acpStatusRef.current.connected) {
        await connectWithConfig(nextACP);
      }
    },
    [appState, connectWithConfig]
  );

  const handleDisconnectACP = useCallback(async () => {
    await backend.disconnectACP();
    setAcpStatus(DEFAULT_ACP_STATUS);
    showToast('已断开 ACP');
  }, [showToast]);

  const dispatchACPPrompt = useCallback(
    async (
      prompt: string,
      meta: { title?: string; scope: 'stock' | 'portfolio' | 'market' | 'chat'; symbol: string }
    ) => {
      setActiveTab('ai');
      const ok = await ensureACPConnected();
      if (!ok) return;

      if (!activeSessionKeyRef.current) {
        activeSessionKeyRef.current = acpStatusRef.current.sessionId || crypto.randomUUID();
      }

      activePromptMetaRef.current = {
        title: meta.title || prompt.slice(0, 48),
        scope: meta.scope,
        symbol: meta.symbol,
        prompt,
      };

      const now = new Date().toISOString();
      setChatTurns((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'user',
          title: meta.title,
          content: prompt,
          createdAt: now,
        },
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: '',
          blocks: [],
          agentName: acpStatusRef.current.agentName || 'ACP',
          streaming: true,
          createdAt: now,
        },
      ]);

      try {
        await backend.sendACPPrompt(prompt);
      } catch (e) {
        activePromptMetaRef.current = null;
        setChatTurns((prev) => finishAssistantTurn(prev, e instanceof Error ? e.message : '发送失败'));
      }
    },
    [ensureACPConnected]
  );

  const handleDiagnoseStockAI = useCallback(
    async (target?: WatchlistItem) => {
      const item = target || selectedItem;
      if (!item || !appState) return;
      const key = normalizeSymbolKey(item.symbol);
      const bundle = await fetchStockDetailBundle(item.symbol, item.market, 'daily');
      const liveQuotes = quotes[key] ? quotes : await fetchWatchlistQuotes([item]);
      const txs = appState.transactions.filter((t) => normalizeSymbolKey(t.symbol) === key);

      const prompt = buildStockDiagnosisPrompt({
        item,
        quote: liveQuotes[key],
        position: summary.positions[key],
        transactions: txs,
        kline: bundle.kline,
        signals: bundle.signals,
        fundFlow: bundle.fundFlowSummary,
        mcpAttached: acpStatusRef.current.mcpAttached,
      });

      await dispatchACPPrompt(prompt, {
        title: `深度诊断 · ${item.name} (${item.symbol})`,
        scope: 'stock',
        symbol: item.symbol,
      });
    },
    [appState, dispatchACPPrompt, quotes, selectedItem, summary.positions]
  );

  const handleReviewPortfolioAI = useCallback(async () => {
    if (!appState) return;
    const liveQuotes =
      Object.keys(quotes).length > 0 ? quotes : await fetchWatchlistQuotes(appState.watchlist);
    const liveSummary = computePortfolioSummary(
      appState.watchlist,
      appState.transactions,
      liveQuotes,
      appState.settings.fxRates
    );
    const prompt = buildPortfolioReviewPrompt({
      watchlist: appState.watchlist,
      quotes: liveQuotes,
      summary: liveSummary,
      mcpAttached: acpStatusRef.current.mcpAttached,
    });
    await dispatchACPPrompt(prompt, {
      title: '持仓组合复盘',
      scope: 'portfolio',
      symbol: '',
    });
  }, [appState, dispatchACPPrompt, quotes]);

  const handleMarketBriefingAI = useCallback(async () => {
    if (!appState) return;
    const [liveIdx, liveQuotes] = await Promise.all([
      indices.length > 0 ? Promise.resolve(indices) : fetchIndexQuotes(appState.settings.indices),
      Object.keys(quotes).length > 0 ? Promise.resolve(quotes) : fetchWatchlistQuotes(appState.watchlist),
    ]);
    const prompt = buildMarketBriefingPrompt({
      indices: liveIdx,
      watchlist: appState.watchlist,
      quotes: liveQuotes,
      summary,
      mcpAttached: acpStatusRef.current.mcpAttached,
    });
    await dispatchACPPrompt(prompt, {
      title: '今日盘面速报',
      scope: 'market',
      symbol: '',
    });
  }, [appState, dispatchACPPrompt, indices, quotes, summary]);

  if (!appState) {
    return (
      <div className="app-shell" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <div className="empty-state">加载中...</div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      {/* Frameless Inspector Topbar */}
      <header
        className="topbar"
        style={{ paddingBottom: 8, borderBottom: '1px solid var(--border-subtle)' }}
        onDoubleClick={() => backend.toggleMaximiseInspector()}
      >
        <TrafficLights
          onClose={() => backend.closeInspector()}
          onMinimise={() => backend.minimiseInspector()}
          onMaximise={() => backend.toggleMaximiseInspector()}
        />

        <div className="no-drag" style={{ flex: 1, minWidth: 0, maxWidth: 190 }}>
          {appState.watchlist.length > 0 && (
            <select
              className="select"
              style={{ height: 28, fontSize: 12 }}
              value={selectedItem?.symbol || ''}
              onChange={(e) => setSelectedSymbol(e.target.value)}
            >
              {appState.watchlist.map((w) => (
                <option key={w.symbol} value={w.symbol}>
                  {w.name} ({w.code})
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="segmented no-drag">
          <button
            type="button"
            className={activeTab === 'detail' ? 'is-active' : ''}
            onClick={() => setActiveTab('detail')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            <Activity size={12} /> 行情
          </button>
          <button
            type="button"
            className={activeTab === 'ai' ? 'is-active' : ''}
            onClick={() => setActiveTab('ai')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            <Sparkles size={12} /> 洞察
          </button>
        </div>

        <button
          className="btn btn-icon no-drag"
          title={pinned ? '取消置顶' : '置顶'}
          onClick={async () => {
            const next = await backend.setInspectorAlwaysOnTop(!pinned);
            setPinned(next);
          }}
          style={{ color: pinned ? 'var(--text-primary)' : 'var(--text-muted)' }}
        >
          <Pin size={13} />
        </button>
      </header>

      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {activeTab === 'detail' ? (
          <StockDetailPanel
            item={selectedItem}
            quote={selectedItem ? quotes[normalizeSymbolKey(selectedItem.symbol)] : undefined}
            position={
              selectedItem ? summary.positions[normalizeSymbolKey(selectedItem.symbol)] : undefined
            }
            transactions={selectedTransactions}
            detail={detailData}
            detailLoading={detailLoading}
            chartMode={chartMode}
            hideAmounts={appState.settings.hideAmounts}
            onChangeChartMode={setChartMode}
            onAddTransaction={(item) => {
              setTxDefaultItem(item);
              setEditingTx(null);
              setTxModalOpen(true);
            }}
            onEditTransaction={(tx) => {
              setEditingTx(tx);
              setTxModalOpen(true);
            }}
            onDeleteTransaction={async (id) => {
              const saved = await backend.deleteTransaction(id);
              setAppState(saved);
              showToast('已删除流水');
            }}
            onDiagnoseAI={() => setActiveTab('ai')}
          />
        ) : (
          <AIInsightPanel
            acpStatus={acpStatus}
            acpConfig={appState.settings.acp}
            detectedEnv={detectedEnv}
            acpConnecting={acpConnecting}
            selectedItem={selectedItem}
            turns={chatTurns}
            pendingPermission={pendingPermission}
            savedInsights={appState.insights}
            onQuickStockDiagnose={() => handleDiagnoseStockAI()}
            onQuickPortfolioReview={handleReviewPortfolioAI}
            onQuickMarketBriefing={handleMarketBriefingAI}
            onSendMessage={(text) =>
              dispatchACPPrompt(text, {
                scope: selectedItem ? 'stock' : 'chat',
                symbol: selectedItem?.symbol || '',
              })
            }
            onCancelPrompt={() => backend.cancelACPPrompt()}
            onNewSession={async () => {
              activeSessionKeyRef.current = crypto.randomUUID();
              setChatTurns([]);
              if (acpStatusRef.current.connected) {
                try {
                  const st = await backend.newACPSession();
                  setAcpStatus(st);
                  activeSessionKeyRef.current = st.sessionId || activeSessionKeyRef.current;
                } catch (e) {
                  showToast(e instanceof Error ? e.message : '新建会话失败');
                  return;
                }
              }
              showToast('已开启新会话');
            }}
            onSelectAgent={handleSelectAgent}
            onToggleMCP={handleToggleMCP}
            onConnectDefault={() => ensureACPConnected()}
            onDisconnectACP={handleDisconnectACP}
            onRespondPermission={async (pid, oid, cancelled) => {
              setPendingPermission(null);
              await backend.respondACPPermission(pid, oid, cancelled);
            }}
            onLoadInsight={(rec) => {
              if (rec.symbol) setSelectedSymbol(rec.symbol);
              const sessionGroup = rec.sessionId
                ? appState.insights.filter((r) => r.sessionId === rec.sessionId)
                : [rec];
              activeSessionKeyRef.current = rec.sessionId || '';
              setChatTurns(insightRecordsToTurns(sessionGroup));
            }}
            onDeleteInsight={async (id) => {
              const saved = await backend.deleteInsight(id);
              setAppState(saved);
              setChatTurns((prev) => prev.filter((t) => t.insightId !== id));
              showToast('已删除记录');
            }}
          />
        )}
      </div>

      <TransactionModal
        open={txModalOpen}
        watchlist={appState.watchlist}
        quotes={quotes}
        defaultItem={txDefaultItem}
        editingTx={editingTx}
        onClose={() => setTxModalOpen(false)}
        onSave={async (tx, isEdit) => {
          const saved = isEdit ? await backend.updateTransaction(tx) : await backend.addTransaction(tx);
          setAppState(saved);
          showToast(isEdit ? '流水已更新' : '已记账');
        }}
      />

      {toast && (
        <div className="toast-pill" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
