import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChevronLeft,
  Image,
  Info,
  Minimize2,
  Moon,
  PanelLeft,
  Pin,
  Plus,
  Search,
  Settings,
  Sparkles,
  Sun,
  TrendingUp,
  X,
} from 'lucide-react';
import type {
  AdjustMode,
  AlertRule,
  AppSettings,
  AppState,
  ChartMode,
  ChatTurn,
  DetectedEnvironment,
  InsightScope,
  InsightSessionSummary,
  LiveQuote,
  PendingPermission,
  PriceLevel,
  ProviderEvent,
  ProviderProfile,
  ProviderStatus,
  Transaction,
  UpdateCheck,
  WatchlistItem,
  WindowState,
} from './types/domain';
import { backend, isMobilePlatform, isWailsRuntime } from './services/wailsBridge';
import {
  fetchIndexQuotes,
  fetchIntradayTimeline,
  fetchKlineData,
  fetchStockDetailBundle,
  fetchStockExtras,
  fetchWatchlistQuotes,
  type StockDetailData,
  type StockDetailExtras,
} from './services/marketService';
import { computePortfolioSummary } from './engine/ledger';
import { computeTradeBehaviorReport, type TradeImpactSimulation } from './engine/tradeAnalytics';
import {
  detectIntradayAnomalies,
  evaluateAlertRules,
  type TriggeredAlertEvent,
} from './engine/alertEngine';
import type { PortfolioLookthroughReport } from './engine/lookthrough';
import type { AIActionProposal } from './utils/actionProposals';
import type { AttachedReportDoc } from './utils/docReader';
import { formatMoney, formatPercent, formatPrice, normalizeSymbolKey } from './utils/format';
import { BACK_PRIORITY, useBackHandler } from './utils/mobileBack';
import {
  buildAnomalyAttributionPrompt,
  buildCompareStocksPrompt,
  buildInlineCardExplainPrompt,
  buildLookthroughReviewPrompt,
  buildMarketBriefingPrompt,
  buildPortfolioReviewPrompt,
  buildPreTradeEvaluationPrompt,
  buildReportDocSummaryPrompt,
  buildScheduledBriefingPrompt,
  buildStockDiagnosisPrompt,
  buildThesisReviewPrompt,
  buildTradeBehaviorPrompt,
  formatInvestorProfileContext,
  type CompareStockEntry,
} from './utils/promptBuilder';
import type { BacktestSummary, ScreenerResultRow } from './services/screenerBacktestService';
import {
  appendStreamChunk,
  buildHistoryMessagesFromTurns,
  createSessionId,
  extractTurnMarkdown,
  finishAssistantTurn,
  groupInsightsIntoSessions,
  insightRecordsToTurns,
  upsertPlanBlock,
  upsertToolBlock,
} from './utils/chatStream';
import { IndexRibbon } from './components/IndexRibbon';
import { PortfolioHero } from './components/PortfolioHero';
import { WatchlistTable } from './components/WatchlistTable';
import { MiniWidgetView } from './components/MiniWidgetView';
import { StockDetailPanel } from './components/StockDetailPanel';
import { AIInsightPanel } from './components/AIInsightPanel';
import { AIQuantToolsModal, type QuantToolTab } from './components/AIQuantToolsModal';
import { SearchStockModal } from './components/SearchStockModal';
import { TransactionModal } from './components/TransactionModal';
import { SettingsModal, SettingsView, type SettingsTab } from './components/SettingsModal';
import { AboutDialog, type UpdateState } from './components/AboutDialog';
import { ImageImportModal } from './components/ImageImportModal';
import { TrafficLights } from './components/TrafficLights';
import { SegmentedControl } from './components/ui/SegmentedControl';

const DEFAULT_PROVIDER_STATUS: ProviderStatus = {
  providerId: '',
  providerName: '',
  kind: 'acp',
  connected: false,
  busy: false,
  model: '',
  sessionId: '',
  toolsEnabled: false,
  lastError: '',
};

const ASSET_COLLAPSED_STORAGE_KEY = 'stockgo:asset-strip-collapsed';
const AUTO_EXPAND_WIDTH = 680;
const AUTO_COLLAPSE_WIDTH = 580;

interface PendingTurnMeta {
  sessionId: string;
  title: string;
  scope: InsightScope;
  symbol: string;
  prompt: string;
  agentName: string;
}

interface ActiveChatSession {
  sessionId: string;
  title: string;
  scope: InsightScope;
  symbol: string;
  turns: ChatTurn[];
}

export function App() {
  const [appState, setAppState] = useState<AppState | null>(null);
  const [windowState, setWindowState] = useState<WindowState>({
    miniMode: false,
    miniCompact: false,
    miniOpacity: 1,
    opacitySupported: true,
    bossHidden: false,
    bossKey: 'Alt+Q',
    alwaysOnTop: false,
    maximised: false,
    expanded: false,
    sidebarCollapsed: false,
  });

  // Detect mobile runtime or narrow non-Wails mobile browser preview
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 960
  );
  const mobileMode = useMemo(() => {
    if (isMobilePlatform()) return true;
    return !isWailsRuntime() && viewportWidth <= 640;
  }, [viewportWidth]);

  // Desktop right-pane state & Mobile tab/push navigation
  const [rightTab, setRightTab] = useState<'detail' | 'ai'>('detail');
  const [mobileTab, setMobileTab] = useState<'market' | 'ai' | 'settings'>('market');
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  // Live market data
  const [indices, setIndices] = useState<LiveQuote[]>([]);
  const [quotes, setQuotes] = useState<Record<string, LiveQuote>>({});
  const [quotesLoading, setQuotesLoading] = useState(false);
  const [lastQuoteAt, setLastQuoteAt] = useState('');
  const [fxRefreshing, setFxRefreshing] = useState(false);
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);

  // Stock detail & K-line state
  const [chartMode, setChartMode] = useState<ChartMode>('daily');
  const [adjustMode, setAdjustMode] = useState<AdjustMode>('qfq');
  const [detailData, setDetailData] = useState<StockDetailData | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Watchlist search & collapsible asset strip
  const [searchText, setSearchText] = useState('');
  const [searchModalKeyword, setSearchModalKeyword] = useState('');
  const [assetCollapsed, setAssetCollapsed] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(ASSET_COLLAPSED_STORAGE_KEY);
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });

  // Modals / Bottom Sheets
  const [searchOpen, setSearchOpen] = useState(false);
  const [imageImportOpen, setImageImportOpen] = useState(false);
  const [pastedImageFile, setPastedImageFile] = useState<File | null>(null);
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [txDefaultItem, setTxDefaultItem] = useState<WatchlistItem | null>(null);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [quantModalOpen, setQuantModalOpen] = useState(false);
  const [quantInitialTab, setQuantInitialTab] = useState<QuantToolTab>('compare');
  const [triggeredAlerts, setTriggeredAlerts] = useState<TriggeredAlertEvent[]>([]);
  const [pendingBriefing, setPendingBriefing] = useState<'morning' | 'close' | null>(null);
  const prevQuotesRef = useRef<Record<string, LiveQuote>>({});
  const briefingDismissedRef = useRef<string>('');
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab>('appearance');
  const [mobileSettingsSection, setMobileSettingsSection] = useState<SettingsTab | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [updateState, setUpdateState] = useState<UpdateState>({ checking: false });

  // Unified Provider & Isolated Multi-Session AI chat state
  const [detectedEnv, setDetectedEnv] = useState<DetectedEnvironment | null>(null);
  const [providerStatus, setProviderStatus] = useState<ProviderStatus>(DEFAULT_PROVIDER_STATUS);
  const [providerSwitching, setProviderSwitching] = useState(false);
  const [activeSessionId, setActiveSessionId] = useState<string>(() => createSessionId());
  const [sessionsById, setSessionsById] = useState<Record<string, ActiveChatSession>>({});
  const [pendingPermission, setPendingPermission] = useState<PendingPermission | null>(null);

  const [toast, setToast] = useState('');
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastBackExitPromptRef = useRef<number>(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const pendingMetaRef = useRef<PendingTurnMeta | null>(null);
  const streamingSessionIdRef = useRef<string>('');
  const prevViewportWidthRef = useRef<number>(
    typeof window !== 'undefined' ? window.innerWidth : 960
  );
  const suppressAutoCollapseUntilRef = useRef<number>(0);

  const updateSessionTurns = useCallback(
    (sessionId: string, updater: (prev: ChatTurn[]) => ChatTurn[]) => {
      setSessionsById((map) => {
        const existing = map[sessionId];
        if (!existing) return map;
        return {
          ...map,
          [sessionId]: {
            ...existing,
            turns: updater(existing.turns),
          },
        };
      });
    },
    []
  );

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Automatically expand/collapse the right detail workspace based on desktop window width
  // (e.g. maximising or dragging wider always opens the right pane instead of stretching a lone sidebar).
  useEffect(() => {
    const prevWidth = prevViewportWidthRef.current;
    prevViewportWidthRef.current = viewportWidth;

    if (!appState || mobileMode || windowState.miniMode) return;

    if (viewportWidth >= AUTO_EXPAND_WIDTH && !windowState.expanded) {
      if (!selectedSymbol && appState.watchlist.length > 0) {
        setSelectedSymbol(appState.watchlist[0].symbol);
      }
      setWindowState((prev) => ({ ...prev, expanded: true }));
      void backend.syncExpanded(true).then(setWindowState).catch(console.error);
    } else if (
      viewportWidth < AUTO_COLLAPSE_WIDTH &&
      prevWidth >= AUTO_COLLAPSE_WIDTH &&
      windowState.expanded &&
      !windowState.sidebarCollapsed &&
      Date.now() > suppressAutoCollapseUntilRef.current
    ) {
      setWindowState((prev) => ({ ...prev, expanded: false, sidebarCollapsed: false }));
      void backend.syncExpanded(false).then(setWindowState).catch(console.error);
    }
  }, [
    appState,
    mobileMode,
    viewportWidth,
    windowState.miniMode,
    windowState.expanded,
    windowState.sidebarCollapsed,
    selectedSymbol,
  ]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(''), 2800);
  }, []);

  // Reset double-back exit timer whenever mobile navigation or modal state changes
  useEffect(() => {
    lastBackExitPromptRef.current = 0;
  }, [mobileTab, mobileDetailOpen, mobileSettingsSection, searchOpen, imageImportOpen, txModalOpen, aboutOpen, searchText]);

  // Mobile hardware / edge-swipe back navigation stack
  useBackHandler(
    mobileMode && imageImportOpen,
    () => {
      setImageImportOpen(false);
      setPastedImageFile(null);
    },
    BACK_PRIORITY.MODAL
  );
  useBackHandler(
    mobileMode && searchOpen,
    () => {
      setSearchOpen(false);
      setSearchModalKeyword('');
    },
    BACK_PRIORITY.MODAL
  );
  useBackHandler(
    mobileMode && txModalOpen,
    () => {
      setTxModalOpen(false);
    },
    BACK_PRIORITY.MODAL
  );
  useBackHandler(
    mobileMode && mobileDetailOpen,
    () => {
      setMobileDetailOpen(false);
    },
    BACK_PRIORITY.SUBVIEW
  );
  useBackHandler(
    mobileMode,
    () => {
      if (mobileTab !== 'market') {
        setMobileSettingsSection(null);
        setMobileTab('market');
        return true;
      }
      if (searchText) {
        setSearchText('');
        return true;
      }
      const now = Date.now();
      if (now - lastBackExitPromptRef.current < 2000) {
        lastBackExitPromptRef.current = 0;
        return false;
      }
      lastBackExitPromptRef.current = now;
      showToast('再按一次返回退出应用');
      return true;
    },
    BACK_PRIORITY.ROOT
  );

  // Online update check (MarkGo-style 6h background cache + manual refresh)
  const checkUpdate = useCallback(
    async (manual = true) => {
      setUpdateState((prev) => ({ ...prev, checking: true }));
      const customUrl = appState?.settings.updateManifestUrl || '';
      try {
        const res = await backend.checkUpdate(manual, customUrl);
        setUpdateState({ checking: false, result: res });
        return res;
      } catch (err) {
        const fallback: UpdateCheck = {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
        setUpdateState({ checking: false, result: fallback });
        return fallback;
      }
    },
    [appState?.settings.updateManifestUrl]
  );

  const autoCheckEnabled = appState ? appState.settings.autoCheckUpdate !== false : false;
  useEffect(() => {
    if (!appState || !autoCheckEnabled) return;
    const run = async () => {
      const r = await checkUpdate(false);
      if (r.ok && r.hasUpdate) {
        const entry = mobileMode ? '「设置 → 关于」' : '「关于」';
        showToast(
          `发现新版本 v${r.latest}，${r.installable ? `可在${entry}中一键更新` : `可在${entry}中前往下载`}`
        );
      }
    };
    const timer = window.setTimeout(() => void run(), 5000);
    const interval = window.setInterval(() => void run(), 6 * 60 * 60 * 1000);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
    };
  }, [appState, mobileMode, autoCheckEnabled, checkUpdate, showToast]);

  const hasUpdate = Boolean(updateState.result?.ok && updateState.result.hasUpdate);

  const openSearchModal = useCallback((keyword = '') => {
    setSearchModalKeyword(keyword);
    setSearchOpen(true);
  }, []);

  const toggleAssetCollapsed = useCallback(() => {
    setAssetCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(ASSET_COLLAPSED_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  // 1. Initial load
  useEffect(() => {
    let active = true;
    Promise.all([
      backend.getAppState(),
      backend.getWindowState(),
      backend.getProviderStatus(),
      backend.detectEnvironment(),
    ])
      .then(([st, win, status, env]) => {
        if (!active) return;
        setAppState(st);
        setWindowState(win);
        setProviderStatus(status);
        setDetectedEnv(env);
        if (st.watchlist.length > 0) {
          setSelectedSymbol(st.watchlist[0].symbol);
        }
      })
      .catch(console.error);

    return () => {
      active = false;
    };
  }, []);

  // 2. State sync & Unified Provider streaming events
  useEffect(() => {
    const unsubState = backend.onStateUpdated((nextState) => {
      setAppState(nextState);
    });

    const unsubProvider = backend.onProviderEvent((evt: ProviderEvent) => {
      if (evt.type === 'status' && evt.status) {
        setProviderStatus(evt.status);
        return;
      }
      const targetSessionId = streamingSessionIdRef.current || evt.sessionId || '';
      if (!targetSessionId) return;
      if (evt.type === 'thought_chunk' && evt.text) {
        updateSessionTurns(targetSessionId, (prev) => appendStreamChunk(prev, 'thought', evt.text || ''));
        return;
      }
      if (evt.type === 'agent_chunk' && evt.text) {
        updateSessionTurns(targetSessionId, (prev) => appendStreamChunk(prev, 'text', evt.text || ''));
        return;
      }
      if (evt.type === 'tool_call' || evt.type === 'tool_update') {
        updateSessionTurns(targetSessionId, (prev) =>
          upsertToolBlock(prev, {
            toolCallId: evt.toolCallId || '',
            title: evt.toolTitle || '',
            toolKind: evt.toolKind || '',
            status: evt.toolStatus || (evt.type === 'tool_call' ? 'running' : 'completed'),
            detail: evt.toolDetail || '',
          })
        );
        return;
      }
      if (evt.type === 'plan' && evt.text) {
        updateSessionTurns(targetSessionId, (prev) => upsertPlanBlock(prev, evt.text || ''));
        return;
      }
      if (evt.type === 'permission_request' && evt.permissionId) {
        setPendingPermission({
          permissionId: evt.permissionId,
          toolCallId: evt.toolCallId || '',
          toolTitle: evt.toolTitle || '执行工具',
          toolKind: evt.toolKind || '',
          options: evt.permissionOptions || [],
        });
        return;
      }
      if (evt.type === 'prompt_done' || evt.type === 'prompt_error') {
        setPendingPermission(null);
        streamingSessionIdRef.current = '';
        const errMsg = evt.type === 'prompt_error' ? evt.error || '分析请求失败' : undefined;
        updateSessionTurns(targetSessionId, (prev) => {
          const next = finishAssistantTurn(prev, errMsg);
          const meta = pendingMetaRef.current;
          pendingMetaRef.current = null;
          if (meta && !errMsg) {
            const last = next[next.length - 1];
            const markdown = last?.blocks ? extractTurnMarkdown(last.blocks) : last?.content || '';
            if (markdown.trim()) {
              void backend
                .saveInsight({
                  id: '',
                  sessionId: meta.sessionId,
                  title: meta.title,
                  scope: meta.scope,
                  symbol: meta.symbol,
                  prompt: meta.prompt,
                  response: markdown,
                  blocks: last?.blocks,
                  agentName: meta.agentName,
                  createdAt: new Date().toISOString(),
                })
                .then(setAppState)
                .catch(console.error);
            }
          }
          return next;
        });
      }
    });

    return () => {
      unsubState();
      unsubProvider();
    };
  }, [updateSessionTurns]);

  // 3. Sync theme & color scheme CSS attributes
  useEffect(() => {
    if (!appState) return;
    document.documentElement.dataset.theme = appState.settings.theme || 'dark';
    document.documentElement.dataset.colorScheme = appState.settings.colorScheme || 'cn';
  }, [appState?.settings.theme, appState?.settings.colorScheme]);

  // 4. Global Ctrl+K search & Ctrl+V screenshot paste -> instant AI import
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openSearchModal(searchText.trim());
      }
    };
    const onPaste = (e: ClipboardEvent) => {
      if (imageImportOpen) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            setPastedImageFile(file);
            setImageImportOpen(true);
            break;
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('paste', onPaste);
    };
  }, [imageImportOpen, openSearchModal, searchText]);

  // 5. Market data polling via stock-sdk
  const refreshQuotes = useCallback(async () => {
    if (!appState) return;
    setQuotesLoading(true);
    try {
      const [idxList, quoteMap] = await Promise.all([
        fetchIndexQuotes(appState.settings.indices),
        fetchWatchlistQuotes(appState.watchlist),
      ]);
      setIndices(idxList);
      setQuotes(quoteMap);
      const now = new Date();
      setLastQuoteAt(
        `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`
      );
    } catch (err) {
      console.error('quote polling failed:', err);
    } finally {
      setQuotesLoading(false);
    }
  }, [appState?.settings.indices, appState?.watchlist]);

  useEffect(() => {
    if (!appState) return;
    void refreshQuotes();
    const intervalMs = Math.max(5, appState.settings.refreshIntervalSec || 10) * 1000;
    const timer = setInterval(() => {
      void refreshQuotes();
    }, intervalMs);
    return () => clearInterval(timer);
  }, [refreshQuotes, appState?.settings.refreshIntervalSec]);

  // Refresh FX rates once on startup if stale
  const handleRefreshFX = useCallback(async () => {
    if (!appState) return;
    setFxRefreshing(true);
    try {
      const rates = await backend.fetchFXRates();
      const nextSettings: AppSettings = { ...appState.settings, fxRates: rates };
      const saved = await backend.saveSettings(nextSettings);
      setAppState(saved);
      showToast(`汇率已更新: USD=${rates.USD.toFixed(4)} / HKD=${rates.HKD.toFixed(4)}`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : '汇率刷新失败');
    } finally {
      setFxRefreshing(false);
    }
  }, [appState, showToast]);

  const fxInitRef = useRef(false);
  useEffect(() => {
    if (!appState || fxInitRef.current) return;
    fxInitRef.current = true;
    const updatedAt = appState.settings.fxRates.updatedAt ? Date.parse(appState.settings.fxRates.updatedAt) : 0;
    if (!updatedAt || Date.now() - updatedAt > 6 * 3600 * 1000) {
      void backend
        .fetchFXRates()
        .then(async (rates) => {
          const saved = await backend.saveSettings({ ...appState.settings, fxRates: rates });
          setAppState(saved);
        })
        .catch(() => {});
    }
  }, [appState]);

  // Derived portfolio metrics & selected item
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

  const selectedItem = useMemo(() => {
    if (!appState) return null;
    if (selectedSymbol) {
      const found = appState.watchlist.find(
        (w) => normalizeSymbolKey(w.symbol) === normalizeSymbolKey(selectedSymbol)
      );
      if (found) return found;
    }
    return appState.watchlist[0] || null;
  }, [appState, selectedSymbol]);

  // Grouped historical sessions & current active isolated session
  const savedSessions = useMemo<InsightSessionSummary[]>(
    () => groupInsightsIntoSessions(appState?.insights ?? []),
    [appState?.insights]
  );

  const activeSession = sessionsById[activeSessionId] ?? null;
  const activeChatTurns = activeSession?.turns ?? [];

  // Target stock for the active session: stock-bound sessions lock to their own symbol,
  // global sessions do not hijack selectedItem, and fresh empty sessions follow selectedItem.
  const sessionTargetItem = useMemo<WatchlistItem | null>(() => {
    if (activeSession && activeSession.turns.length > 0) {
      if (!activeSession.symbol) return null;
      return (
        appState?.watchlist.find(
          (w) => normalizeSymbolKey(w.symbol) === normalizeSymbolKey(activeSession.symbol)
        ) || null
      );
    }
    return selectedItem;
  }, [activeSession, appState?.watchlist, selectedItem]);

  const sessionTargetQuote = sessionTargetItem
    ? quotes[normalizeSymbolKey(sessionTargetItem.symbol)]
    : undefined;

  const selectedQuote = selectedItem ? quotes[normalizeSymbolKey(selectedItem.symbol)] : undefined;
  const selectedPosition = selectedItem ? summary.positions[normalizeSymbolKey(selectedItem.symbol)] : undefined;

  const selectedTransactions = useMemo(() => {
    if (!appState || !selectedItem) return [];
    const k = normalizeSymbolKey(selectedItem.symbol);
    return appState.transactions.filter((t) => normalizeSymbolKey(t.symbol) === k);
  }, [appState, selectedItem]);

  // Fetch rich stock extras (signals, chips, fund flow, anomalies, dividends) once per selected symbol
  const detailVisible = mobileMode ? mobileDetailOpen : windowState.expanded && rightTab === 'detail';
  const EMPTY_EXTRAS: StockDetailExtras = useMemo(
    () => ({
      signals: [],
      fundFlowSummary: null,
      fundFlowDaily: [],
      largeOrder: null,
      chip: null,
      anomalies: [],
      dividends: [],
      fundProfile: null,
      dailyHeatmap: [],
      marketStatus: 'closed',
    }),
    []
  );

  useEffect(() => {
    if (!selectedItem || !detailVisible) return;
    if (selectedItem.market === 'FUND' && chartMode !== 'timeline' && chartMode !== 'daily') {
      setChartMode('daily');
    }
    let active = true;
    setDetailData({ timeline: [], kline: [], ...EMPTY_EXTRAS });
    fetchStockExtras(selectedItem.symbol, selectedItem.market)
      .then((extras) => {
        if (!active) return;
        setDetailData((prev) => ({
          timeline: prev?.timeline ?? [],
          kline: prev?.kline ?? [],
          ...extras,
        }));
      })
      .catch(console.error);
    return () => {
      active = false;
    };
  }, [selectedItem?.symbol, selectedItem?.market, detailVisible, EMPTY_EXTRAS]);

  // Fetch active chart series (timeline or minute/daily/weekly/monthly K-line) without re-fetching extras
  useEffect(() => {
    if (!selectedItem || !detailVisible) return;
    let active = true;
    setDetailLoading(true);

    if (chartMode === 'timeline') {
      fetchIntradayTimeline(selectedItem.symbol, selectedItem.market)
        .then((timeline) => {
          if (!active) return;
          setDetailData((prev) => ({
            ...(prev ?? { kline: [], ...EMPTY_EXTRAS }),
            timeline,
          }));
        })
        .catch(console.error)
        .finally(() => {
          if (active) setDetailLoading(false);
        });
    } else {
      fetchKlineData(selectedItem.symbol, selectedItem.market, chartMode, adjustMode)
        .then((kline) => {
          if (!active) return;
          setDetailData((prev) => ({
            ...(prev ?? { timeline: [], ...EMPTY_EXTRAS }),
            kline,
          }));
        })
        .catch(console.error)
        .finally(() => {
          if (active) setDetailLoading(false);
        });
    }

    return () => {
      active = false;
    };
  }, [selectedItem?.symbol, selectedItem?.market, chartMode, adjustMode, detailVisible, EMPTY_EXTRAS]);

  // Active Provider resolution
  const activeProvider = useMemo<ProviderProfile | null>(() => {
    if (!appState) return null;
    const list = appState.settings.providers || [];
    const filtered = mobileMode ? list.filter((p) => p.kind !== 'acp') : list;
    return (
      filtered.find((p) => p.id === appState.settings.activeProviderId) ||
      filtered[0] ||
      null
    );
  }, [appState, mobileMode]);

  const existingSymbolSet = useMemo(
    () => new Set((appState?.watchlist || []).map((w) => normalizeSymbolKey(w.symbol))),
    [appState?.watchlist]
  );

  // Settings helper
  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      if (!appState) return;
      const saved = await backend.saveSettings({ ...appState.settings, ...patch });
      setAppState(saved);
    },
    [appState]
  );

  // Single-window expand/collapse helpers
  const openRightPane = useCallback(
    async (tab: 'detail' | 'ai', sym?: string) => {
      if (sym) setSelectedSymbol(sym);
      if (mobileMode) {
        if (tab === 'ai') {
          setMobileDetailOpen(false);
          setMobileTab('ai');
        } else {
          setMobileDetailOpen(true);
        }
        return;
      }
      setRightTab(tab);
      suppressAutoCollapseUntilRef.current = Date.now() + 650;
      const next = await backend.setExpanded(true, windowState.sidebarCollapsed);
      setWindowState(next);
    },
    [mobileMode, windowState.sidebarCollapsed]
  );

  const closeRightPane = useCallback(async () => {
    const next = await backend.setExpanded(false, false);
    setWindowState(next);
  }, []);

  const toggleLeftSidebar = useCallback(async () => {
    if (!windowState.expanded) return;
    const next = await backend.setSidebarCollapsed(!windowState.sidebarCollapsed);
    setWindowState(next);
  }, [windowState.expanded, windowState.sidebarCollapsed]);

  // Watchlist & Transaction handlers
  const handleAddWatchlist = async (item: WatchlistItem) => {
    const saved = await backend.addWatchlistItem(item);
    setAppState(saved);
    setSelectedSymbol(item.symbol);
    showToast(`已添加 ${item.name} (${item.code})`);
  };

  const handleRemoveWatchlist = async (symbol: string) => {
    const saved = await backend.removeWatchlistItem(symbol);
    setAppState(saved);
    showToast('已移除自选');
  };

  const handleSaveTransaction = async (tx: Transaction) => {
    const saved = tx.id ? await backend.updateTransaction(tx) : await backend.addTransaction(tx);
    setAppState(saved);
    showToast(tx.id ? '流水已更新' : '交易流水已记录');
  };

  const handleDeleteTransaction = async (id: string) => {
    const saved = await backend.deleteTransaction(id);
    setAppState(saved);
    showToast('流水已删除');
  };

  const handleExportJSON = async () => {
    const raw = await backend.exportStateJSON();
    const blob = new Blob([raw], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stockgo-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('已导出脱敏 JSON 备份（不含 API Key）');
  };

  // Unified Provider Actions
  const handleSwitchProvider = async (profile: ProviderProfile) => {
    setProviderSwitching(true);
    try {
      const st = await backend.selectProvider(profile);
      setProviderStatus(st);
      if (appState) {
        const normalized: ProviderProfile =
          profile.kind === 'acp' ? { ...profile, installed: true, args: [] } : profile;
        const exists = appState.settings.providers.some((p) => p.id === normalized.id);
        const providers = exists
          ? appState.settings.providers.map((p) => (p.id === normalized.id ? normalized : p))
          : [...appState.settings.providers, normalized];
        await updateSettings({ providers, activeProviderId: normalized.id });
      }
      showToast(`已连接 ${profile.name}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '连接 Provider 失败';
      showToast(msg);
      throw err;
    } finally {
      setProviderSwitching(false);
    }
  };

  const dispatchPrompt = useCallback(
    async (
      displayTitle: string,
      promptText: string,
      scope: PendingTurnMeta['scope'],
      symbol: string,
      systemContext = '',
      options: { startNewSession?: boolean } = {}
    ) => {
      if (!activeProvider) {
        showToast('请先在设置中配置 Provider');
        setSettingsInitialTab('provider');
        if (mobileMode) {
          setMobileSettingsSection('provider');
          setMobileTab('settings');
        } else {
          setSettingsOpen(true);
        }
        return;
      }

      if (providerStatus.busy) {
        showToast('当前已有分析正在进行中，请稍候或先停止');
        return;
      }

      const existingSession = sessionsById[activeSessionId];
      const shouldCreateNew = Boolean(options.startNewSession) && Boolean(existingSession && existingSession.turns.length > 0);
      const targetSessionId = shouldCreateNew ? createSessionId() : activeSessionId;
      const priorTurns = shouldCreateNew ? [] : existingSession?.turns ?? [];
      const historyPayload = buildHistoryMessagesFromTurns(priorTurns);
      const resolvedSymbol = shouldCreateNew || priorTurns.length === 0 ? symbol : existingSession?.symbol ?? symbol;
      const resolvedScope = shouldCreateNew || priorTurns.length === 0 ? scope : existingSession?.scope ?? scope;
      const resolvedTitle = shouldCreateNew || priorTurns.length === 0 ? displayTitle : existingSession?.title || displayTitle;

      if (shouldCreateNew) {
        setActiveSessionId(targetSessionId);
      }
      streamingSessionIdRef.current = targetSessionId;

      const now = new Date().toISOString();
      pendingMetaRef.current = {
        sessionId: targetSessionId,
        title: displayTitle,
        scope: resolvedScope,
        symbol: resolvedSymbol,
        prompt: promptText,
        agentName: activeProvider.name,
      };

      setSessionsById((map) => {
        const cur = shouldCreateNew ? undefined : map[targetSessionId];
        const baseTurns = cur?.turns ?? [];
        return {
          ...map,
          [targetSessionId]: {
            sessionId: targetSessionId,
            title: cur?.title || resolvedTitle,
            scope: cur?.scope || resolvedScope,
            symbol: cur ? cur.symbol : resolvedSymbol,
            turns: [
              ...baseTurns,
              {
                id: crypto.randomUUID(),
                role: 'user',
                title: displayTitle,
                content: promptText,
                createdAt: now,
              },
              {
                id: crypto.randomUUID(),
                role: 'assistant',
                content: '',
                blocks: [],
                agentName: activeProvider.name,
                streaming: true,
                createdAt: now,
              },
            ],
          },
        };
      });

      const profileCtx = formatInvestorProfileContext(appState?.settings.investorProfile);
      let finalSystemContext = systemContext.trim();
      if (profileCtx && !promptText.includes('【个人投资风格画像】') && !finalSystemContext.includes('【个人投资风格画像】')) {
        finalSystemContext = finalSystemContext ? `${finalSystemContext}\n\n${profileCtx}` : profileCtx;
      }

      try {
        await backend.sendProviderSessionPrompt(
          activeProvider,
          targetSessionId,
          historyPayload,
          promptText,
          finalSystemContext
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : '发送失败';
        pendingMetaRef.current = null;
        streamingSessionIdRef.current = '';
        updateSessionTurns(targetSessionId, (prev) => finishAssistantTurn(prev, msg));
        showToast(msg);
      }
    },
    [
      activeProvider,
      providerStatus.busy,
      activeSessionId,
      sessionsById,
      mobileMode,
      appState?.settings.investorProfile,
      showToast,
      updateSessionTurns,
    ]
  );

  const buildContextSummaryForItem = useCallback(
    (item: WatchlistItem | null) => {
      if (!item) return '';
      const key = normalizeSymbolKey(item.symbol);
      const q = quotes[key];
      const pos = summary.positions[key];
      const lines = [
        `当前关联标的: ${item.name} (${item.symbol}, ${item.market})`,
      ];
      if (q) {
        lines.push(
          `实时价: ${formatPrice(q.price, item.assetType)} ${q.currency} | 涨跌幅: ${formatPercent(q.changePercent)}`
        );
      }
      if (pos && pos.hasPosition) {
        lines.push(
          `持仓: ${pos.shares} 股 | 成本: ${formatPrice(pos.avgCost)} | 浮盈: ${formatMoney(pos.unrealizedPnl, pos.currency, { signed: true })} (${formatPercent(pos.unrealizedPnlPct)})`
        );
      }
      return lines.join('\n');
    },
    [quotes, summary.positions]
  );

  const handleQuickStockDiagnose = useCallback(
    async (overrideItem?: WatchlistItem) => {
      const target = overrideItem || selectedItem;
      if (!target || !appState) return;
      const key = normalizeSymbolKey(target.symbol);
      const isSameAsSelected = selectedItem && normalizeSymbolKey(selectedItem.symbol) === key;
      let bundle = isSameAsSelected ? detailData : null;
      if (!bundle) {
        try {
          bundle = await fetchStockDetailBundle(target.symbol, target.market, 'daily');
          if (isSameAsSelected) setDetailData(bundle);
        } catch {
          bundle = null;
        }
      }
      const targetTxs = appState.transactions.filter((t) => normalizeSymbolKey(t.symbol) === key);
      const prompt = buildStockDiagnosisPrompt({
        item: target,
        quote: quotes[key],
        position: summary.positions[key],
        transactions: targetTxs,
        kline: bundle?.kline || [],
        signals: bundle?.signals || [],
        fundFlow: bundle?.fundFlowSummary || null,
        mcpAttached: Boolean(activeProvider?.enableMarketTools),
        investorProfile: appState.settings.investorProfile,
      });
      await dispatchPrompt(`诊断 ${target.name}`, prompt, 'stock', target.symbol, '', {
        startNewSession: true,
      });
    },
    [
      selectedItem,
      appState,
      detailData,
      quotes,
      summary.positions,
      activeProvider,
      dispatchPrompt,
    ]
  );

  const handleQuickPortfolioReview = useCallback(async () => {
    if (!appState) return;
    const prompt = buildPortfolioReviewPrompt({
      watchlist: appState.watchlist,
      quotes,
      summary,
      mcpAttached: Boolean(activeProvider?.enableMarketTools),
      investorProfile: appState.settings.investorProfile,
    });
    await dispatchPrompt('持仓组合复盘', prompt, 'portfolio', '', '', { startNewSession: true });
  }, [appState, quotes, summary, activeProvider, dispatchPrompt]);

  const handleQuickMarketBriefing = useCallback(async () => {
    if (!appState) return;
    const prompt = buildMarketBriefingPrompt({
      indices,
      watchlist: appState.watchlist,
      quotes,
      summary,
      mcpAttached: Boolean(activeProvider?.enableMarketTools),
      investorProfile: appState.settings.investorProfile,
    });
    await dispatchPrompt('今日盘面速报', prompt, 'market', '', '', { startNewSession: true });
  }, [appState, indices, quotes, summary, activeProvider, dispatchPrompt]);

  const handleQuickBehaviorReview = useCallback(async () => {
    if (!appState) return;
    const report = computeTradeBehaviorReport(
      appState.watchlist,
      appState.transactions,
      quotes,
      appState.settings.fxRates,
      appState.settings.investorProfile?.maxSingleWeightPct ?? 0
    );
    const prompt = buildTradeBehaviorPrompt({
      report,
      investorProfile: appState.settings.investorProfile,
    });
    await dispatchPrompt('交易行为体检', prompt, 'behavior', '', '', { startNewSession: true });
  }, [appState, quotes, dispatchPrompt]);

  const handleQuickThesisReview = useCallback(
    async (overrideItem?: WatchlistItem) => {
      const target = overrideItem || selectedItem;
      if (!appState || !target) return;
      const key = normalizeSymbolKey(target.symbol);
      const targetTxs = appState.transactions.filter((t) => normalizeSymbolKey(t.symbol) === key);
      const prompt = buildThesisReviewPrompt({
        item: target,
        quote: quotes[key],
        position: summary.positions[key],
        transactions: targetTxs,
        investorProfile: appState.settings.investorProfile,
        mcpAttached: Boolean(activeProvider?.enableMarketTools),
      });
      await dispatchPrompt(`逻辑回溯 ${target.name}`, prompt, 'stock', target.symbol, '', {
        startNewSession: true,
      });
    },
    [appState, selectedItem, quotes, summary.positions, activeProvider, dispatchPrompt]
  );

  const handleEvaluatePreTrade = useCallback(
    async (item: WatchlistItem, proposedTx: Transaction, sim: TradeImpactSimulation) => {
      if (!appState) return;
      await openRightPane('ai', item.symbol);
      const q = quotes[normalizeSymbolKey(item.symbol)];
      const prompt = buildPreTradeEvaluationPrompt({
        item,
        proposedTx,
        sim,
        quote: q,
        investorProfile: appState.settings.investorProfile,
        mcpAttached: Boolean(activeProvider?.enableMarketTools),
      });
      const label = proposedTx.type === 'buy' ? '买入前评估' : '卖出前评估';
      await dispatchPrompt(`${label} ${item.name}`, prompt, 'stock', item.symbol, '', {
        startNewSession: true,
      });
    },
    [appState, openRightPane, quotes, activeProvider, dispatchPrompt]
  );

  const handleApplyPriceLevels = useCallback(
    async (levels: PriceLevel[], targetItem?: WatchlistItem) => {
      const target = targetItem || sessionTargetItem || selectedItem;
      if (!target) return;
      const saved = await backend.updateWatchlistItem({
        ...target,
        priceLevels: levels,
      });
      setAppState(saved);
      showToast(`已将 ${levels.length} 个 AI 关键价位同步到 ${target.name} K 线图`);
    },
    [sessionTargetItem, selectedItem, showToast]
  );

  const handleClearPriceLevels = useCallback(
    async (item: WatchlistItem) => {
      const saved = await backend.updateWatchlistItem({
        ...item,
        priceLevels: [],
      });
      setAppState(saved);
      showToast(`已清除 ${item.name} 的 AI 价位线`);
    },
    [showToast]
  );

  const handleExplainCardAI = useCallback(
    async (item: WatchlistItem, cardTitle: string, snapshotText: string) => {
      if (!appState) return;
      await openRightPane('ai', item.symbol);
      const key = normalizeSymbolKey(item.symbol);
      const prompt = buildInlineCardExplainPrompt({
        item,
        cardTitle,
        snapshotText,
        quote: quotes[key],
        position: summary.positions[key],
        investorProfile: appState.settings.investorProfile,
      });
      await dispatchPrompt(`解读 ${item.name} · ${cardTitle}`, prompt, 'stock', item.symbol, '', {
        startNewSession: true,
      });
    },
    [appState, openRightPane, quotes, summary.positions, dispatchPrompt]
  );

  const handleRunCompareAI = useCallback(
    async (items: WatchlistItem[]) => {
      if (!appState || items.length < 2) return;
      await openRightPane('ai');
      const entries: CompareStockEntry[] = await Promise.all(
        items.map(async (item) => {
          const key = normalizeSymbolKey(item.symbol);
          let change20dPct: number | null = null;
          let volatility20dPct: number | null = null;
          try {
            const bars = await fetchKlineData(item.symbol, item.market, 'daily', 'qfq');
            const recent = bars.slice(-21);
            if (recent.length >= 2 && recent[0].close > 0) {
              const first = recent[0].close;
              const last = recent[recent.length - 1].close;
              change20dPct = ((last - first) / first) * 100;
              const rets: number[] = [];
              for (let i = 1; i < recent.length; i++) {
                if (recent[i - 1].close > 0) {
                  rets.push((recent[i].close - recent[i - 1].close) / recent[i - 1].close);
                }
              }
              if (rets.length >= 2) {
                const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
                const variance = rets.reduce((a, r) => a + (r - mean) ** 2, 0) / rets.length;
                volatility20dPct = Math.sqrt(variance) * Math.sqrt(252) * 100;
              }
            }
          } catch {
            // Optional enrichment
          }
          return {
            item,
            quote: quotes[key],
            position: summary.positions[key],
            change20dPct,
            volatility20dPct,
          };
        })
      );
      const prompt = buildCompareStocksPrompt({
        entries,
        investorProfile: appState.settings.investorProfile,
        mcpAttached: Boolean(activeProvider?.enableMarketTools),
      });
      const title = `对比 ${items.map((x) => x.name).join(' vs ')}`.slice(0, 40);
      await dispatchPrompt(title, prompt, 'compare', '', '', { startNewSession: true });
    },
    [appState, openRightPane, quotes, summary.positions, activeProvider, dispatchPrompt]
  );

  const handleReviewScreenerAI = useCallback(
    async (queryText: string, rows: ScreenerResultRow[]) => {
      if (!appState || rows.length === 0) return;
      await openRightPane('ai');
      const table = rows.slice(0, 12).map(
        (r) =>
          `| ${r.name}(${r.symbol}) | ${formatPrice(r.price)} | ${formatPercent(r.changePercent)} | ${r.pe != null ? r.pe.toFixed(1) : '--'} | ${r.marketCap != null ? `${r.marketCap.toFixed(0)}亿` : '--'} | ${r.turnoverRate != null ? `${r.turnoverRate.toFixed(1)}%` : '--'} |`
      );
      const prompt = [
        `我用选股条件「**${queryText}**」筛选出以下候选标的，请你帮我做一次专业二次精选与排雷：`,
        '',
        '| 标的 | 现价 | 涨跌幅 | PE | 总市值 | 换手率 |',
        '| --- | --- | --- | --- | --- | --- |',
        ...table,
        '',
        '请输出：1) 从估值、动量与风险角度挑出最值得进一步跟踪的 Top 3 并说明理由；2) 指出候选名单中可能存在价值陷阱或高位追涨风险的标的。',
      ].join('\n');
      await dispatchPrompt(`选股点评：${queryText.slice(0, 24)}`, prompt, 'screener', '', '', {
        startNewSession: true,
      });
    },
    [appState, openRightPane, dispatchPrompt]
  );

  const handleReviewBacktestAI = useCallback(
    async (item: WatchlistItem, bt: BacktestSummary) => {
      if (!appState) return;
      await openRightPane('ai', item.symbol);
      const prompt = [
        `我刚在本地对 **${item.name} (${item.symbol})** 执行了轻量策略回测，请你帮我深度复盘其有效性与实盘风险：`,
        '',
        `- 策略模型: **${bt.strategyLabel}**`,
        `- 回测区间: ${bt.startDate} ~ ${bt.endDate}（共 ${bt.barsCount} 根前复权日 K）`,
        `- 策略总收益率: **${formatPercent(bt.totalReturnPct)}**（同期买入持有基准 ${formatPercent(bt.buyHoldReturnPct)}，超额收益 ${formatPercent(bt.excessReturnPct)}）`,
        `- 最大回撤: **-${bt.maxDrawdownPct.toFixed(2)}%**`,
        `- 交易次数: ${bt.tradeCount} 次 | 胜率: ${bt.winRatePct.toFixed(1)}%`,
        '',
        '请从：1) 策略在该标的历史行情（趋势/震荡）中的适配度；2) 过拟合、滑点与震荡磨损风险；3) 参数优化或与基本面/止损规则结合的实战改进建议三个维度给出精炼分析。',
      ].join('\n');
      await dispatchPrompt(`回测复盘 ${item.name} · ${bt.strategyLabel}`, prompt, 'backtest', item.symbol, '', {
        startNewSession: true,
      });
    },
    [appState, openRightPane, dispatchPrompt]
  );

  // Phase 3: Alerts, Intraday Anomaly Attribution, Look-Through, Report Doc & Action Execution
  const handleSaveAlertRule = useCallback(
    async (rule: AlertRule) => {
      const saved = await backend.saveAlertRule(rule);
      setAppState(saved);
      showToast(rule.id ? '预警规则已更新' : '已添加预警规则');
    },
    [showToast]
  );

  const handleDeleteAlertRule = useCallback(
    async (id: string) => {
      const saved = await backend.deleteAlertRule(id);
      setAppState(saved);
      showToast('已删除预警规则');
    },
    [showToast]
  );

  const handleExplainAnomalyAI = useCallback(
    async (ev: TriggeredAlertEvent) => {
      if (!appState) return;
      if (!mobileMode && windowState.miniMode) {
        await backend.setMiniMode(false);
      }
      await openRightPane('ai', ev.symbol || undefined);
      const key = ev.symbol ? normalizeSymbolKey(ev.symbol) : '';
      const prompt = buildAnomalyAttributionPrompt({
        event: ev,
        quote: key ? quotes[key] : undefined,
        position: key ? summary.positions[key] : undefined,
        investorProfile: appState.settings.investorProfile,
        mcpAttached: Boolean(activeProvider?.enableMarketTools),
      });
      await dispatchPrompt(`异动归因：${ev.name}`, prompt, 'alert', ev.symbol || '', '', {
        startNewSession: true,
      });
    },
    [
      appState,
      mobileMode,
      windowState.miniMode,
      openRightPane,
      quotes,
      summary.positions,
      activeProvider,
      dispatchPrompt,
    ]
  );

  const handleReviewLookthroughAI = useCallback(
    async (report: PortfolioLookthroughReport) => {
      if (!appState) return;
      await openRightPane('ai');
      const prompt = buildLookthroughReviewPrompt({
        report,
        investorProfile: appState.settings.investorProfile,
      });
      await dispatchPrompt('底层持仓穿透体检', prompt, 'portfolio', '', '', { startNewSession: true });
    },
    [appState, openRightPane, dispatchPrompt]
  );

  const handleSendReportDoc = useCallback(
    async (doc: AttachedReportDoc, question: string) => {
      if (!appState) return;
      const prompt = buildReportDocSummaryPrompt({
        doc,
        userQuestion: question,
        item: selectedItem,
        quote: selectedQuote,
        position: selectedPosition,
        investorProfile: appState.settings.investorProfile,
      });
      const title = question.trim() ? `研报问答：${doc.name}` : `文档速读：${doc.name}`;
      await dispatchPrompt(
        title.slice(0, 38),
        prompt,
        selectedItem ? 'stock' : 'chat',
        selectedItem ? selectedItem.symbol : '',
        '',
        { startNewSession: true }
      );
    },
    [appState, selectedItem, selectedQuote, selectedPosition, dispatchPrompt]
  );

  const handleExecuteActionProposal = useCallback(
    async (act: AIActionProposal) => {
      if (!appState) return;
      if (act.type === 'add_watchlist') {
        await handleAddWatchlist({
          symbol: act.symbol,
          code: act.symbol.replace(/^(sh|sz|bj|hk|us|jj)/i, ''),
          name: act.name,
          market: act.market,
          assetType: act.market === 'FUND' ? 'fund' : 'stock',
          currency: act.market === 'HK' ? 'HKD' : act.market === 'US' ? 'USD' : 'CNY',
          group: act.group || '默认自选',
          note: '',
          order: appState.watchlist.length,
          addedAt: new Date().toISOString(),
        });
      } else if (act.type === 'record_transaction') {
        await handleSaveTransaction({
          id: '',
          symbol: act.symbol,
          name: act.name,
          market: act.market,
          type: act.txType,
          shares: act.shares,
          price: act.price,
          amount: act.amount,
          fee: act.fee,
          currency: act.currency,
          executedAt: act.executedAt,
          note: act.note || '',
        });
      } else if (act.type === 'create_alert') {
        await handleSaveAlertRule({
          id: '',
          symbol: act.symbol,
          name: act.name,
          kind: act.kind,
          threshold: act.threshold,
          enabled: true,
          note: act.note || '',
          createdAt: new Date().toISOString(),
        });
      }
    },
    [appState, handleSaveAlertRule]
  );

  const handleTriggerScheduledBriefing = useCallback(
    async (kind: 'morning' | 'close') => {
      if (!appState) return;
      const today = new Date().toISOString().slice(0, 10);
      setPendingBriefing(null);
      const sched = appState.settings.briefingSchedule;
      if (sched) {
        void updateSettings({
          briefingSchedule: {
            ...sched,
            ...(kind === 'morning' ? { lastMorningDate: today } : { lastCloseDate: today }),
          },
        });
      }
      await openRightPane('ai');
      const prompt = buildScheduledBriefingPrompt({
        kind,
        indices,
        watchlist: appState.watchlist,
        quotes,
        summary,
        mcpAttached: Boolean(activeProvider?.enableMarketTools),
        investorProfile: appState.settings.investorProfile,
      });
      await dispatchPrompt(
        kind === 'morning' ? '每日盘前早报' : '每日收盘复盘',
        prompt,
        'market',
        '',
        '',
        { startNewSession: true }
      );
    },
    [appState, updateSettings, openRightPane, indices, quotes, summary, activeProvider, dispatchPrompt]
  );

  // Evaluate custom alert rules and detect intraday anomalies whenever quotes update
  useEffect(() => {
    if (!appState || Object.keys(quotes).length === 0) return;
    const ruleHits = evaluateAlertRules({
      rules: appState.alerts ?? [],
      quotes,
      summary,
    });
    const anomalies = detectIntradayAnomalies({
      watchlist: appState.watchlist,
      quotes,
      prevQuotes: prevQuotesRef.current,
    });
    prevQuotesRef.current = quotes;

    const merged: TriggeredAlertEvent[] = [...ruleHits];
    const seenSym = new Set(ruleHits.map((r) => normalizeSymbolKey(r.symbol)));
    for (const a of anomalies) {
      const k = normalizeSymbolKey(a.symbol);
      if (!seenSym.has(k)) {
        seenSym.add(k);
        merged.push(a);
      }
    }
    setTriggeredAlerts(merged);

    if (ruleHits.length > 0) {
      showToast(`预警触发：${ruleHits[0].headline}`);
      const nowIso = new Date().toISOString();
      for (const hit of ruleHits) {
        if (!hit.ruleId) continue;
        const rule = (appState.alerts ?? []).find((r) => r.id === hit.ruleId);
        if (rule) {
          void backend.saveAlertRule({ ...rule, lastTriggeredAt: nowIso }).then(setAppState).catch(() => {});
        }
      }
    }
  }, [quotes, summary, appState?.watchlist, appState?.alerts, showToast]);

  // Lightweight 60s checker for scheduled morning / market-close briefing prompt
  useEffect(() => {
    const check = () => {
      const sched = appState?.settings.briefingSchedule;
      if (!sched?.enabled) {
        setPendingBriefing(null);
        return;
      }
      const now = new Date();
      const day = now.getDay();
      if (day === 0 || day === 6) return; // Skip weekends
      const today = now.toISOString().slice(0, 10);
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const closeTime = sched.closeTime || '15:15';
      const morningTime = sched.morningTime || '09:15';

      if (hhmm >= closeTime && sched.lastCloseDate !== today && briefingDismissedRef.current !== `close:${today}`) {
        setPendingBriefing('close');
      } else if (
        hhmm >= morningTime &&
        hhmm < closeTime &&
        sched.lastMorningDate !== today &&
        briefingDismissedRef.current !== `morning:${today}`
      ) {
        setPendingBriefing('morning');
      }
    };
    check();
    const timer = setInterval(check, 60_000);
    return () => clearInterval(timer);
  }, [appState?.settings.briefingSchedule]);

  const handleSendChat = useCallback(
    async (text: string, includeTargetContext: boolean) => {
      const inExistingSession = Boolean(activeSession && activeSession.turns.length > 0);
      const targetItem = inExistingSession ? sessionTargetItem : includeTargetContext ? selectedItem : null;
      const ctx = includeTargetContext && targetItem ? buildContextSummaryForItem(targetItem) : '';
      const scope: InsightScope = inExistingSession
        ? activeSession!.scope
        : targetItem
          ? 'stock'
          : 'chat';
      const symbol = inExistingSession ? activeSession!.symbol : targetItem ? targetItem.symbol : '';
      await dispatchPrompt(text.slice(0, 36), text, scope, symbol, ctx, { startNewSession: false });
    },
    [activeSession, sessionTargetItem, selectedItem, buildContextSummaryForItem, dispatchPrompt]
  );

  const handleNewSession = useCallback(async () => {
    if (providerStatus.busy) return;
    setActiveSessionId(createSessionId());
    setPendingPermission(null);
    try {
      const st = await backend.newProviderSession();
      setProviderStatus(st);
    } catch {
      // Ignore if provider has not been initialized yet
    }
  }, [providerStatus.busy]);

  const handleSelectSession = useCallback(
    (sess: InsightSessionSummary) => {
      setSessionsById((map) => ({
        ...map,
        [sess.sessionId]: {
          sessionId: sess.sessionId,
          title: sess.title,
          scope: sess.scope,
          symbol: sess.symbol,
          turns: insightRecordsToTurns(sess.records),
        },
      }));
      setActiveSessionId(sess.sessionId);
      if (sess.symbol && appState) {
        const exists = appState.watchlist.find(
          (w) => normalizeSymbolKey(w.symbol) === normalizeSymbolKey(sess.symbol)
        );
        if (exists) setSelectedSymbol(exists.symbol);
      }
    },
    [appState]
  );

  const handleDeleteSession = useCallback(
    async (sessionId: string) => {
      const saved = await backend.deleteInsightSession(sessionId);
      setAppState(saved);
      setSessionsById((map) => {
        const next = { ...map };
        delete next[sessionId];
        return next;
      });
      if (activeSessionId === sessionId) {
        setActiveSessionId(createSessionId());
      }
    },
    [activeSessionId]
  );

  const handleToggleMiniCompact = useCallback(async (nextCompact: boolean, preferredHeight: number) => {
    const next = await backend.setMiniLayout(nextCompact, preferredHeight);
    setWindowState(next);
  }, []);

  const handleFitMiniHeight = useCallback((preferredHeight: number, force = false) => {
    void backend.fitMiniHeight(preferredHeight, force).then(setWindowState).catch(console.error);
  }, []);

  const opacitySaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleChangeMiniOpacity = useCallback(
    (nextOpacity: number) => {
      setWindowState((prev) => ({ ...prev, miniOpacity: nextOpacity }));
      void backend.setMiniOpacity(nextOpacity).then(setWindowState).catch(console.error);
      if (opacitySaveTimerRef.current) clearTimeout(opacitySaveTimerRef.current);
      opacitySaveTimerRef.current = setTimeout(() => {
        void updateSettings({ miniOpacity: nextOpacity });
      }, 280);
    },
    [updateSettings]
  );

  const handleBossHide = useCallback(() => {
    void backend.hideToTray().then(setWindowState).catch(console.error);
  }, []);

  useEffect(() => {
    return () => {
      if (opacitySaveTimerRef.current) clearTimeout(opacitySaveTimerRef.current);
    };
  }, []);

  if (!appState) {
    return (
      <div className="mg-shell" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ color: 'var(--text-muted)', fontSize: 12.5 }}>正在加载 StockGo...</span>
      </div>
    );
  }

  // Mini Floating Always-On-Top Widget (Desktop)
  if (!mobileMode && windowState.miniMode) {
    const resolvedOpacity =
      windowState.miniOpacity && windowState.miniOpacity > 0
        ? windowState.miniOpacity
        : appState.settings.miniOpacity && appState.settings.miniOpacity > 0
          ? appState.settings.miniOpacity
          : 1;
    const resolvedBossKey = windowState.bossKey || appState.settings.bossKey || 'Alt+Q';
    return (
      <MiniWidgetView
        indices={indices}
        watchlist={appState.watchlist}
        quotes={quotes}
        summary={summary}
        topAlert={triggeredAlerts[0] || null}
        lastQuoteAt={lastQuoteAt}
        hideAmounts={appState.settings.hideAmounts}
        alwaysOnTop={windowState.alwaysOnTop}
        compactStrip={Boolean(windowState.miniCompact)}
        miniOpacity={resolvedOpacity}
        opacitySupported={windowState.opacitySupported !== false}
        bossKey={resolvedBossKey}
        refreshing={quotesLoading}
        onToggleHide={() => void updateSettings({ hideAmounts: !appState.settings.hideAmounts })}
        onTogglePin={async () => {
          const next = await backend.setAlwaysOnTop(!windowState.alwaysOnTop);
          setWindowState(next);
        }}
        onToggleCompact={handleToggleMiniCompact}
        onFitHeight={handleFitMiniHeight}
        onChangeOpacity={handleChangeMiniOpacity}
        onBossHide={handleBossHide}
        onRefresh={refreshQuotes}
        onExpand={async (sym?: string, targetTab?: 'detail' | 'ai') => {
          if (sym) {
            setSelectedSymbol(sym);
            setRightTab(targetTab || 'detail');
            suppressAutoCollapseUntilRef.current = Date.now() + 650;
            await backend.setMiniMode(false);
            const next = await backend.setExpanded(true, false);
            setWindowState(next);
          } else {
            const next = await backend.setMiniMode(false);
            setWindowState(next);
          }
        }}
        onAddTransactionFor={async (item) => {
          setSelectedSymbol(item.symbol);
          setTxDefaultItem(item);
          setEditingTx(null);
          const next = await backend.setMiniMode(false);
          setWindowState(next);
          setTxModalOpen(true);
        }}
        onExplainAlertAI={(ev) => void handleExplainAnomalyAI(ev)}
        onMinimise={() => void backend.minimiseWindow()}
        onClose={() => void backend.closeWindow()}
      />
    );
  }

  // Shared Watchlist Column Content: Zone ① Search + Image -> Zone ② Dropdown + List -> Zone ③ Simple Asset Card
  const watchlistColumn = (
    <>
      {/* Zone ①: Search Input + Image Import Trigger */}
      <div className="mg-sidebar-search">
        <div className="phone-search-box">
          <Search size={14} className="phone-search-icon" />
          <input
            ref={searchInputRef}
            className="phone-search-input"
            placeholder="搜索股票名称、代码"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                openSearchModal(searchText.trim());
              } else if (e.key === 'Escape' && searchText) {
                setSearchText('');
              }
            }}
          />
          {searchText ? (
            <button
              type="button"
              className="phone-search-clear"
              onClick={() => setSearchText('')}
              title="清空"
            >
              <X size={13} />
            </button>
          ) : (
            <button
              type="button"
              className="phone-search-add"
              onClick={() => openSearchModal('')}
              title="添加自选 (Ctrl+K)"
            >
              <Plus size={14} />
            </button>
          )}
        </div>

        <button
          type="button"
          className="mg-icon-btn"
          style={{ width: 32, height: 32, flexShrink: 0 }}
          onClick={() => setImageImportOpen(true)}
          title="识图导入持仓或自选 (支持 Ctrl+V)"
        >
          <Image size={16} strokeWidth={1.7} />
        </button>
      </div>

      {/* Zone ②: Category Dropdown + Scrollable Watchlist */}
      <div className="mg-sidebar-list">
        <WatchlistTable
          watchlist={appState.watchlist}
          customGroups={appState.settings.customGroups}
          quotes={quotes}
          summary={summary}
          selectedSymbol={selectedSymbol}
          hideAmounts={appState.settings.hideAmounts}
          quotesLoading={quotesLoading}
          filterText={searchText}
          onRefresh={refreshQuotes}
          onSelect={(sym) => {
            void openRightPane(!mobileMode && windowState.expanded && rightTab === 'ai' ? 'ai' : 'detail', sym);
          }}
          onOpenSearch={(kw) => openSearchModal(kw || '')}
          onAddTransactionFor={(item) => {
            setTxDefaultItem(item);
            setEditingTx(null);
            setTxModalOpen(true);
          }}
          onDiagnoseAI={(item) => {
            if (
              !providerStatus.busy &&
              activeSession &&
              activeSession.turns.length > 0 &&
              normalizeSymbolKey(activeSession.symbol) !== normalizeSymbolKey(item.symbol)
            ) {
              setActiveSessionId(createSessionId());
            }
            void openRightPane('ai', item.symbol);
          }}
          onRemoveItem={handleRemoveWatchlist}
        />
      </div>

      {/* Zone ③: Ultra-Slim Total Market Value Card */}
      <div className="mg-sidebar-asset">
        <PortfolioHero
          summary={summary}
          watchlist={appState.watchlist}
          fxRates={appState.settings.fxRates}
          hideAmounts={appState.settings.hideAmounts}
          collapsed={assetCollapsed}
          onToggleCollapse={toggleAssetCollapsed}
          onToggleHide={() => void updateSettings({ hideAmounts: !appState.settings.hideAmounts })}
          onAddTransaction={() => {
            setTxDefaultItem(selectedItem || appState.watchlist[0] || null);
            setEditingTx(null);
            setTxModalOpen(true);
          }}
          onReviewPortfolioAI={() => {
            if (!providerStatus.busy && activeSession && activeSession.turns.length > 0 && activeSession.symbol) {
              setActiveSessionId(createSessionId());
            }
            void openRightPane('ai');
          }}
          onRefreshFX={handleRefreshFX}
          fxRefreshing={fxRefreshing}
        />
      </div>
    </>
  );

  const aiPanelNode = (
    <AIInsightPanel
      providers={appState.settings.providers}
      activeProvider={activeProvider}
      providerStatus={providerStatus}
      providerSwitching={providerSwitching}
      watchlist={appState.watchlist}
      selectedItem={selectedItem}
      sessionTargetItem={sessionTargetItem}
      sessionTargetPrice={sessionTargetQuote?.price}
      activeSession={
        activeSession
          ? {
              sessionId: activeSession.sessionId,
              title: activeSession.title,
              scope: activeSession.scope,
              symbol: activeSession.symbol,
            }
          : null
      }
      turns={activeChatTurns}
      pendingPermission={pendingPermission}
      sessions={savedSessions}
      onQuickStockDiagnose={() => void handleQuickStockDiagnose()}
      onQuickPortfolioReview={() => void handleQuickPortfolioReview()}
      onQuickMarketBriefing={() => void handleQuickMarketBriefing()}
      onQuickBehaviorReview={() => void handleQuickBehaviorReview()}
      onQuickThesisReview={() => void handleQuickThesisReview()}
      onOpenQuantTools={(tab) => {
        setQuantInitialTab(tab);
        setQuantModalOpen(true);
      }}
      onApplyPriceLevels={(levels, target) => void handleApplyPriceLevels(levels, target)}
      onExecuteActionProposal={handleExecuteActionProposal}
      onSendReportDoc={(doc, q) => void handleSendReportDoc(doc, q)}
      activeAlertCount={triggeredAlerts.length}
      pendingBriefing={pendingBriefing}
      onTriggerScheduledBriefing={(k) => void handleTriggerScheduledBriefing(k)}
      onDismissScheduledBriefing={() => {
        if (pendingBriefing) {
          briefingDismissedRef.current = `${pendingBriefing}:${new Date().toISOString().slice(0, 10)}`;
          setPendingBriefing(null);
        }
      }}
      onSendMessage={(text, inc) => void handleSendChat(text, inc)}
      onCancelPrompt={() => void backend.cancelProviderPrompt()}
      onNewSession={() => void handleNewSession()}
      onSwitchProvider={(p) => void handleSwitchProvider(p).catch(() => {})}
      onOpenProviderSettings={() => {
        setSettingsInitialTab('provider');
        if (mobileMode) {
          setMobileSettingsSection('provider');
          setMobileTab('settings');
        } else {
          setSettingsOpen(true);
        }
      }}
      onRespondPermission={(pid, oid, cancelled) => {
        setPendingPermission(null);
        void backend.respondProviderPermission(pid, oid, cancelled);
      }}
      onSelectSession={handleSelectSession}
      onDeleteSession={(sid) => void handleDeleteSession(sid)}
    />
  );

  const detailPanelNode = (
    <StockDetailPanel
      item={selectedItem}
      quote={selectedQuote}
      position={selectedPosition}
      transactions={selectedTransactions}
      detail={detailData}
      detailLoading={detailLoading}
      chartMode={chartMode}
      adjustMode={adjustMode}
      hideAmounts={appState.settings.hideAmounts}
      onChangeChartMode={setChartMode}
      onChangeAdjustMode={setAdjustMode}
      onAddTransaction={(item) => {
        setTxDefaultItem(item);
        setEditingTx(null);
        setTxModalOpen(true);
      }}
      onEditTransaction={(tx) => {
        setTxDefaultItem(selectedItem);
        setEditingTx(tx);
        setTxModalOpen(true);
      }}
      onDeleteTransaction={handleDeleteTransaction}
      onDiagnoseAI={async (item) => {
        setSelectedSymbol(item.symbol);
        if (mobileMode) {
          setMobileDetailOpen(false);
          setMobileTab('ai');
        } else {
          setRightTab('ai');
        }
        await handleQuickStockDiagnose(item);
      }}
      onUpdateThesis={async (item, thesis) => {
        const saved = await backend.updateWatchlistItem({ ...item, thesis });
        setAppState(saved);
        showToast('买入逻辑已保存');
      }}
      onReviewThesisAI={async (item) => {
        await openRightPane('ai', item.symbol);
        await handleQuickThesisReview(item);
      }}
      onClearPriceLevels={handleClearPriceLevels}
      onExplainCardAI={(item, cardTitle, snapshotText) =>
        void handleExplainCardAI(item, cardTitle, snapshotText)
      }
    />
  );

  const sharedModals = (
    <>
      <ImageImportModal
        open={imageImportOpen}
        providers={appState.settings.providers}
        activeProviderId={appState.settings.activeProviderId}
        customGroups={appState.settings.customGroups}
        initialFile={pastedImageFile}
        onClose={() => {
          setImageImportOpen(false);
          setPastedImageFile(null);
        }}
        onImport={async (payload) => {
          const saved = await backend.batchImport(payload);
          setAppState(saved);
          if (payload.watchlist.length > 0) {
            setSelectedSymbol(payload.watchlist[0].symbol);
          }
          showToast(`已导入 ${payload.watchlist.length} 只标的 / ${payload.transactions.length} 笔流水`);
        }}
      />

      <SearchStockModal
        open={searchOpen}
        initialKeyword={searchModalKeyword}
        existingSymbols={existingSymbolSet}
        customGroups={appState.settings.customGroups}
        onClose={() => {
          setSearchOpen(false);
          setSearchModalKeyword('');
        }}
        onAdd={handleAddWatchlist}
      />

      <TransactionModal
        open={txModalOpen}
        watchlist={appState.watchlist}
        transactions={appState.transactions}
        quotes={quotes}
        fxRates={appState.settings.fxRates}
        summary={summary}
        maxSingleWeightPct={appState.settings.investorProfile?.maxSingleWeightPct ?? 25}
        defaultItem={txDefaultItem}
        editingTx={editingTx}
        onClose={() => setTxModalOpen(false)}
        onSave={handleSaveTransaction}
        onEvaluateWithAI={(item, tx, sim) => void handleEvaluatePreTrade(item, tx, sim)}
      />

      <AIQuantToolsModal
        open={quantModalOpen}
        initialTab={quantInitialTab}
        watchlist={appState.watchlist}
        quotes={quotes}
        summary={summary}
        alerts={appState.alerts ?? []}
        triggeredEvents={triggeredAlerts}
        selectedItem={selectedItem}
        onClose={() => setQuantModalOpen(false)}
        onRunCompareAI={(items) => void handleRunCompareAI(items)}
        onAddWatchlistFromScreener={async (row) => {
          await handleAddWatchlist({
            symbol: row.symbol,
            code: row.code,
            name: row.name,
            market: row.market,
            assetType: 'stock',
            currency: row.market === 'HK' ? 'HKD' : row.market === 'US' ? 'USD' : 'CNY',
            group: '选股池',
            note: '',
            order: appState.watchlist.length,
            addedAt: new Date().toISOString(),
          });
        }}
        onReviewScreenerAI={(q, rows) => void handleReviewScreenerAI(q, rows)}
        onReviewBacktestAI={(item, bt) => void handleReviewBacktestAI(item, bt)}
        onSaveAlertRule={handleSaveAlertRule}
        onDeleteAlertRule={handleDeleteAlertRule}
        onExplainAnomalyAI={(ev) => void handleExplainAnomalyAI(ev)}
        onReviewLookthroughAI={(rep) => void handleReviewLookthroughAI(rep)}
      />

      {!mobileMode && (
        <SettingsModal
          open={settingsOpen}
          settings={appState.settings}
          detectedEnv={detectedEnv}
          providerStatus={providerStatus}
          initialTab={settingsInitialTab}
          updateState={updateState}
          hasUpdate={hasUpdate}
          onCheckUpdate={() => void checkUpdate(true)}
          onClose={() => setSettingsOpen(false)}
          onSaveSettings={async (next) => {
            const saved = await backend.saveSettings(next);
            setAppState(saved);
          }}
          onSelectProvider={handleSwitchProvider}
          onRefreshFX={handleRefreshFX}
          onExportJSON={handleExportJSON}
          onImportJSON={async (raw) => {
            const saved = await backend.importStateJSON(raw);
            setAppState(saved);
            showToast('备份已恢复');
          }}
        />
      )}

      <AboutDialog
        open={aboutOpen}
        update={updateState}
        customManifestUrl={appState.settings.updateManifestUrl || ''}
        onCheck={() => void checkUpdate(true)}
        onClose={() => setAboutOpen(false)}
      />

      {toast && (
        <div className="toast-pill" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </>
  );

  // ==================== MOBILE 3-TAB SHELL ====================
  if (mobileMode) {
    return (
      <div className="mg-shell">
        <header className="mg-mobile-header">
          <span className="mg-mobile-title">
            {mobileTab === 'market' ? 'StockGo' : mobileTab === 'ai' ? '分析' : '设置'}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button
              type="button"
              className="mg-icon-btn"
              onClick={() =>
                void updateSettings({ theme: appState.settings.theme === 'dark' ? 'light' : 'dark' })
              }
              title="切换深浅主题"
            >
              {appState.settings.theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          </div>
        </header>

        <div className="mg-mobile-body">
          {mobileTab === 'market' && (
            <>
              <div className="mg-mobile-ticker-bar">
                <IndexRibbon indices={indices} loading={quotesLoading} variant="ticker" />
              </div>
              {watchlistColumn}
            </>
          )}
          {mobileTab === 'ai' && aiPanelNode}
          {mobileTab === 'settings' && (
            <SettingsView
              settings={appState.settings}
              detectedEnv={detectedEnv}
              providerStatus={providerStatus}
              initialTab={settingsInitialTab}
              mobileLayout
              mobileInitialSection={mobileSettingsSection}
              onMobileSectionChange={setMobileSettingsSection}
              updateState={updateState}
              hasUpdate={hasUpdate}
              onCheckUpdate={() => void checkUpdate(true)}
              onSaveSettings={async (next) => {
                const saved = await backend.saveSettings(next);
                setAppState(saved);
              }}
              onSelectProvider={handleSwitchProvider}
              onRefreshFX={handleRefreshFX}
              onExportJSON={handleExportJSON}
              onImportJSON={async (raw) => {
                const saved = await backend.importStateJSON(raw);
                setAppState(saved);
                showToast('备份已恢复');
              }}
            />
          )}
        </div>

        <nav className="mg-mobile-tabbar" aria-label="主导航">
          <button
            type="button"
            className={`mg-mobile-tab ${mobileTab === 'market' ? 'is-active' : ''}`}
            onClick={() => setMobileTab('market')}
          >
            <TrendingUp size={19} />
            <span>行情</span>
          </button>
          <button
            type="button"
            className={`mg-mobile-tab ${mobileTab === 'ai' ? 'is-active' : ''}`}
            onClick={() => setMobileTab('ai')}
          >
            <Sparkles size={19} />
            <span>分析</span>
          </button>
          <button
            type="button"
            className={`mg-mobile-tab ${mobileTab === 'settings' ? 'is-active' : ''}`}
            onClick={() => {
              setMobileSettingsSection(null);
              setMobileTab('settings');
            }}
          >
            <Settings size={19} />
            <span>设置</span>
          </button>
        </nav>

        {/* Mobile Push Detail Page */}
        {mobileDetailOpen && (
          <div className="mg-push-page">
            <header className="mg-mobile-header">
              <button
                type="button"
                className="mg-icon-btn"
                onClick={() => setMobileDetailOpen(false)}
              >
                <ChevronLeft size={18} />
                <span>返回</span>
              </button>
              <span className="mg-mobile-title">{selectedItem?.name || '标的详情'}</span>
              <button
                type="button"
                className="mg-icon-btn"
                onClick={() => {
                  setMobileDetailOpen(false);
                  setMobileTab('ai');
                }}
                title="分析"
              >
                <Sparkles size={16} />
              </button>
            </header>
            <div className="mg-mobile-body">{detailPanelNode}</div>
          </div>
        )}

        {sharedModals}
      </div>
    );
  }

  // ==================== DESKTOP SINGLE-WINDOW ADAPTIVE SHELL (MARKGO LAYOUT) ====================
  return (
    <div
      className={`mg-shell ${windowState.expanded ? 'is-expanded' : ''} ${
        windowState.sidebarCollapsed ? 'is-sidebar-collapsed' : ''
      }`}
    >
      {/* Ultra-Clean Top Titlebar: ① Window Controls (Sidebar / Mini / Pin) | ② Full-Width Rolling Index Ticker | Traffic Lights */}
      <header className="mg-titlebar drag-region">
        <div className="mg-titlebar-left">
          <button
            type="button"
            className={`mg-icon-btn ${
              windowState.expanded && windowState.sidebarCollapsed ? 'is-active' : ''
            }`}
            onClick={() => {
              if (!windowState.expanded) {
                void openRightPane('detail');
              } else {
                void toggleLeftSidebar();
              }
            }}
            title={
              !windowState.expanded
                ? '展开右侧行情/AI 面板'
                : windowState.sidebarCollapsed
                  ? '展开左侧自选栏'
                  : '折叠左侧自选栏（全宽阅读）'
            }
          >
            <PanelLeft size={15} />
          </button>
          <button
            type="button"
            className="mg-icon-btn"
            onClick={async () => {
              const next = await backend.setMiniMode(true);
              setWindowState(next);
            }}
            title="迷你置顶小窗"
          >
            <Minimize2 size={13.5} />
          </button>
          <button
            type="button"
            className={`mg-icon-btn ${windowState.alwaysOnTop ? 'is-active' : ''}`}
            onClick={async () => {
              const next = await backend.setAlwaysOnTop(!windowState.alwaysOnTop);
              setWindowState(next);
            }}
            title={windowState.alwaysOnTop ? '取消窗口置顶' : '窗口置顶'}
          >
            <Pin size={13.5} />
          </button>
        </div>

        <div className="mg-titlebar-ticker">
          <IndexRibbon indices={indices} loading={quotesLoading} variant="ticker" />
        </div>

        <div className="mg-titlebar-right">
          <TrafficLights
            onClose={() => void backend.closeWindow()}
            onMinimise={() => void backend.minimiseWindow()}
            onMaximise={async () => {
              const next = await backend.toggleMaximiseWindow();
              setWindowState(next);
            }}
          />
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="mg-workspace">
        {/* Left Sidebar: ① Search+Image -> ② Dropdown+Watchlist -> ③ Asset Card -> ④ App Actions */}
        <aside className="mg-left-pane">
          {watchlistColumn}

          {/* Zone ④: Clean App Actions (Settings / Theme / About / AI Insight) */}
          <div className="mg-sidebar-foot">
            <button
              type="button"
              className="mg-icon-btn"
              onClick={() => {
                setSettingsInitialTab('appearance');
                setSettingsOpen(true);
              }}
              title="设置"
            >
              <Settings size={14} />
            </button>
            <button
              type="button"
              className="mg-icon-btn"
              onClick={() =>
                void updateSettings({ theme: appState.settings.theme === 'dark' ? 'light' : 'dark' })
              }
              title="切换深浅主题"
            >
              {appState.settings.theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
            </button>
            <button
              type="button"
              className="mg-icon-btn mg-has-badge"
              onClick={() => setAboutOpen(true)}
              title={hasUpdate ? `发现新版本 v${updateState.result?.latest}` : '关于与更新'}
            >
              <Info size={14} />
              {hasUpdate && <span className="mg-update-dot" />}
            </button>

            <span className="mg-foot-grow" />

            <button
              type="button"
              className={`mg-icon-btn ${windowState.expanded && rightTab === 'ai' ? 'is-active' : ''}`}
              onClick={() => void openRightPane('ai')}
              title="打开分析"
            >
              <Sparkles size={14} />
            </button>
          </div>
        </aside>

        {/* Right Detail / AI Workspace */}
        {windowState.expanded && (
          <section className="mg-right-pane">
            {/* Aligned Sub-Toolbar matching MarkGo's Editor Toolbar */}
            <div className="mg-right-toolbar">
              <SegmentedControl
                value={rightTab}
                options={[
                  { value: 'detail', label: '行情', icon: <Activity size={12} /> },
                  { value: 'ai', label: '分析', icon: <Sparkles size={12} /> },
                ]}
                onChange={(v) => setRightTab(v)}
              />
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                {selectedItem && (
                  <span className="mg-right-stock-chip num">
                    {selectedItem.name} · {selectedItem.code}
                  </span>
                )}
                <button
                  type="button"
                  className="mg-icon-btn"
                  onClick={() => void closeRightPane()}
                  title="收起右侧面板"
                >
                  <X size={14} />
                </button>
              </div>
            </div>

            <div className="mg-right-content">
              {rightTab === 'detail' ? detailPanelNode : aiPanelNode}
            </div>

            {/* Aligned Bottom Status Bar matching Zone ④ height */}
            <footer className="mg-right-statusbar">
              <div className="mg-status-group">
                {windowState.sidebarCollapsed && (
                  <button
                    type="button"
                    className="mg-status-btn"
                    onClick={() => {
                      setSettingsInitialTab('appearance');
                      setSettingsOpen(true);
                    }}
                    title="设置"
                  >
                    <Settings size={12.5} />
                  </button>
                )}
                <span className="mg-status-item num">
                  {quotesLoading ? '行情更新中...' : lastQuoteAt ? `行情 ${lastQuoteAt}` : '等待行情'}
                </span>
                <button
                  type="button"
                  className="mg-status-btn num"
                  onClick={() => void handleRefreshFX()}
                  title="点击刷新实时汇率"
                >
                  USD {appState.settings.fxRates.USD.toFixed(2)} · HKD {appState.settings.fxRates.HKD.toFixed(2)}
                </button>
              </div>

              <div className="mg-status-group">
                <button
                  type="button"
                  className="mg-status-btn"
                  onClick={() => {
                    setSettingsInitialTab('provider');
                    setSettingsOpen(true);
                  }}
                  title="配置 AI Provider"
                >
                  <span
                    className={`mg-dot ${
                      providerStatus.busy
                        ? 'is-busy'
                        : providerStatus.connected ||
                            (activeProvider && activeProvider.kind !== 'acp' && activeProvider.apiKey)
                          ? 'is-online'
                          : providerStatus.lastError
                            ? 'is-error'
                            : ''
                    }`}
                  />
                  <span>{activeProvider ? activeProvider.name : '未配置 Provider'}</span>
                </button>
              </div>
            </footer>
          </section>
        )}
      </div>

      {sharedModals}
    </div>
  );
}

export default App;
