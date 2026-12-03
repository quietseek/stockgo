import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  Moon,
  Pin,
  Plus,
  Search,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import type {
  ACPEvent,
  ACPStatus,
  AppSettings,
  AppState,
  DetectedEnvironment,
  LiveQuote,
  Transaction,
  WatchlistItem,
  WindowState,
} from './types/domain';
import { backend } from './services/wailsBridge';
import {
  fetchIndexQuotes,
  fetchWatchlistQuotes,
} from './services/marketService';
import { computePortfolioSummary } from './engine/ledger';
import { normalizeSymbolKey } from './utils/format';
import { IndexRibbon } from './components/IndexRibbon';
import { PortfolioHero } from './components/PortfolioHero';
import { WatchlistTable } from './components/WatchlistTable';
import { MiniWidgetView } from './components/MiniWidgetView';
import { SearchStockModal } from './components/SearchStockModal';
import { TransactionModal } from './components/TransactionModal';
import { SettingsModal } from './components/SettingsModal';
import { ImageImportModal } from './components/ImageImportModal';
import { TrafficLights } from './components/TrafficLights';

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

const ASSET_COLLAPSED_STORAGE_KEY = 'stockgo:asset-strip-collapsed';

export function App() {
  const [appState, setAppState] = useState<AppState | null>(null);
  const [windowState, setWindowState] = useState<WindowState>({
    miniMode: false,
    alwaysOnTop: false,
    maximised: false,
  });

  // Live market data
  const [indices, setIndices] = useState<LiveQuote[]>([]);
  const [quotes, setQuotes] = useState<Record<string, LiveQuote>>({});
  const [quotesLoading, setQuotesLoading] = useState(false);
  const [fxRefreshing, setFxRefreshing] = useState(false);
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);

  // Phone shell local state
  const [searchText, setSearchText] = useState('');
  const [searchModalKeyword, setSearchModalKeyword] = useState('');
  const [assetCollapsed, setAssetCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(ASSET_COLLAPSED_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  // Modals
  const [searchOpen, setSearchOpen] = useState(false);
  const [imageImportOpen, setImageImportOpen] = useState(false);
  const [pastedImageFile, setPastedImageFile] = useState<File | null>(null);
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [txDefaultItem, setTxDefaultItem] = useState<WatchlistItem | null>(null);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // ACP status (mirrored for settings & topbar indicator)
  const [detectedEnv, setDetectedEnv] = useState<DetectedEnvironment | null>(null);
  const [acpStatus, setAcpStatus] = useState<ACPStatus>(DEFAULT_ACP_STATUS);

  const [toast, setToast] = useState('');
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(''), 2800);
  }, []);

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
      backend.getACPStatus(),
      backend.detectACPEnvironment(),
    ])
      .then(([st, win, status, env]) => {
        if (!active) return;
        setAppState(st);
        setWindowState(win);
        setAcpStatus(status);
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

  // 2. Cross-window state sync & ACP status sync
  useEffect(() => {
    const unsubState = backend.onStateUpdated((nextState) => {
      setAppState(nextState);
    });
    const unsubACP = backend.onACPEvent((evt: ACPEvent) => {
      if (evt.type === 'status' && evt.status) {
        setAcpStatus(evt.status);
      }
    });
    return () => {
      unsubState();
      unsubACP();
    };
  }, []);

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

  // 5. Market data polling via chengzuopeng/stock-sdk
  const refreshQuotes = useCallback(async () => {
    if (!appState) return;
    setQuotesLoading(true);
    try {
      const [idxList, quoteMap] = await Promise.all([
        fetchIndexQuotes(appState.settings.indices),
        fetchWatchlistQuotes(appState.watchlist),
      ]);
      setIndices(idxList);
      setQuotes((prev) => ({ ...prev, ...quoteMap }));
    } catch (err) {
      console.error('Quote polling failed:', err);
    } finally {
      setQuotesLoading(false);
    }
  }, [appState?.watchlist, appState?.settings.indices]);

  useEffect(() => {
    if (!appState) return;
    refreshQuotes();
    const intervalMs = Math.max(3, appState.settings.refreshIntervalSec || 10) * 1000;
    const timer = setInterval(refreshQuotes, intervalMs);
    return () => clearInterval(timer);
  }, [refreshQuotes, appState?.settings.refreshIntervalSec]);

  // 6. Portfolio ledger computation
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

  const existingSymbolSet = useMemo(() => {
    const s = new Set<string>();
    for (const w of appState?.watchlist ?? []) {
      s.add(normalizeSymbolKey(w.symbol));
    }
    return s;
  }, [appState?.watchlist]);

  const selectedItem = useMemo(() => {
    if (!appState || !selectedSymbol) return null;
    const key = normalizeSymbolKey(selectedSymbol);
    return appState.watchlist.find((w) => normalizeSymbolKey(w.symbol) === key) ?? null;
  }, [appState, selectedSymbol]);

  // --- Mutations ---
  const updateSettings = async (patch: Partial<AppSettings>) => {
    if (!appState) return;
    const saved = await backend.saveSettings({ ...appState.settings, ...patch });
    setAppState(saved);
  };

  const handleRefreshFX = async () => {
    if (!appState) return;
    setFxRefreshing(true);
    try {
      const fx = await backend.fetchFXRates();
      const saved = await backend.saveSettings({ ...appState.settings, fxRates: fx });
      setAppState(saved);
      showToast(`已更新汇率 USD ${fx.USD} · HKD ${fx.HKD}`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : '汇率刷新失败');
    } finally {
      setFxRefreshing(false);
    }
  };

  const handleAddWatchlist = async (item: WatchlistItem, openTxAfter?: boolean) => {
    const saved = await backend.addWatchlistItem(item);
    setAppState(saved);
    setSelectedSymbol(item.symbol);
    showToast(`已添加 ${item.name}`);
    if (openTxAfter) {
      setTxDefaultItem(item);
      setEditingTx(null);
      setTxModalOpen(true);
    }
  };

  const handleRemoveWatchlist = async (symbol: string) => {
    const saved = await backend.removeWatchlistItem(symbol);
    setAppState(saved);
    if (selectedSymbol && normalizeSymbolKey(selectedSymbol) === normalizeSymbolKey(symbol)) {
      setSelectedSymbol(saved.watchlist[0]?.symbol ?? null);
    }
    showToast('已移出自选');
  };

  const handleSaveTransaction = async (tx: Transaction, isEdit: boolean) => {
    const saved = isEdit ? await backend.updateTransaction(tx) : await backend.addTransaction(tx);
    setAppState(saved);
    setSelectedSymbol(tx.symbol);
    showToast(isEdit ? '流水已更新' : '已记账');
  };

  const handleLoadDemoTransactions = async () => {
    const saved = await backend.loadDemoTransactions();
    setAppState(saved);
    showToast('已载入演示流水');
  };

  const handleToggleMiniMode = async (enabled: boolean) => {
    const nextWin = await backend.setMiniMode(enabled);
    setWindowState(nextWin);
  };

  const handleTogglePin = async () => {
    const next = await backend.setAlwaysOnTop(!windowState.alwaysOnTop);
    setWindowState(next);
    showToast(next.alwaysOnTop ? '已置顶窗口' : '已取消置顶');
  };

  const handleExportJSON = async () => {
    const raw = await backend.exportStateJSON();
    const blob = new Blob([raw], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stockgo-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('已导出备份');
  };

  if (!appState) {
    return (
      <div className="app-shell" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <div className="empty-state">加载中...</div>
      </div>
    );
  }

  // --- Mini Always-on-Top Floating Card Mode (if externally toggled) ---
  if (windowState.miniMode) {
    return (
      <div className="app-shell">
        <MiniWidgetView
          indices={indices}
          watchlist={appState.watchlist}
          quotes={quotes}
          summary={summary}
          hideAmounts={appState.settings.hideAmounts}
          alwaysOnTop={windowState.alwaysOnTop}
          refreshing={quotesLoading}
          onToggleHide={() => updateSettings({ hideAmounts: !appState.settings.hideAmounts })}
          onTogglePin={handleTogglePin}
          onRefresh={refreshQuotes}
          onExpand={(sym) => {
            if (sym) {
              setSelectedSymbol(sym);
              void backend.openInspector(sym, 'detail', '');
            } else {
              void handleToggleMiniMode(false);
            }
          }}
          onClose={() => backend.closeWindow()}
          onMinimise={() => backend.minimiseWindow()}
        />
      </div>
    );
  }

  // --- Phone-Screen Compact Main Window ---
  return (
    <div className="app-shell phone-shell">
      {/* Slim Draggable Window Titlebar */}
      <header
        className="phone-topbar"
        onDoubleClick={() => {
          backend.toggleMaximiseWindow().then(setWindowState).catch(() => {});
        }}
      >
        <TrafficLights
          onClose={() => backend.closeWindow()}
          onMinimise={() => backend.minimiseWindow()}
          onMaximise={() => {
            backend.toggleMaximiseWindow().then(setWindowState).catch(() => {});
          }}
        />

        <span className="phone-brand">StockGo</span>

        <div className="topbar-actions">
          <button
            type="button"
            className={`chrome-icon-btn ${windowState.alwaysOnTop ? 'is-pinned' : ''}`}
            onClick={handleTogglePin}
            title={windowState.alwaysOnTop ? '取消置顶' : '窗口置顶'}
          >
            <Pin size={13} />
          </button>

          <button
            type="button"
            className="chrome-icon-btn"
            onClick={() =>
              updateSettings({
                theme: appState.settings.theme === 'dark' ? 'light' : 'dark',
              })
            }
            title="切换明暗主题"
          >
            {appState.settings.theme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
          </button>

          <button
            type="button"
            className="chrome-icon-btn"
            onClick={() => setSettingsOpen(true)}
            title="设置与 ACP 状态"
          >
            <span
              className={`acp-dot ${
                acpStatus.busy ? 'is-busy' : acpStatus.connected ? 'is-online' : ''
              }`}
            />
            <Settings size={13} />
          </button>
        </div>
      </header>

      {/* Reference-style Capsule Search Bar + Image Import Trigger */}
      <div className="phone-search-row">
        <div className="phone-search-box">
          <Search size={15} className="phone-search-icon" />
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
          className="phone-image-btn"
          onClick={() => setImageImportOpen(true)}
          title="识图导入持仓或自选 (支持 Ctrl+V)"
        >
          <Image size={19} strokeWidth={1.75} />
        </button>
      </div>

      {/* Compact Market Index Strip */}
      <IndexRibbon indices={indices} loading={quotesLoading} />

      {/* Main Vertical Stack: Slim Collapsible Asset Strip + 3-Col Watchlist */}
      <main className="phone-workspace">
        <PortfolioHero
          summary={summary}
          watchlist={appState.watchlist}
          fxRates={appState.settings.fxRates}
          hideAmounts={appState.settings.hideAmounts}
          collapsed={assetCollapsed}
          onToggleCollapse={toggleAssetCollapsed}
          onToggleHide={() => updateSettings({ hideAmounts: !appState.settings.hideAmounts })}
          onAddTransaction={() => {
            setTxDefaultItem(selectedItem || appState.watchlist[0] || null);
            setEditingTx(null);
            setTxModalOpen(true);
          }}
          onReviewPortfolioAI={() => {
            void backend.openInspector(selectedSymbol || '', 'ai', '');
          }}
          onRefreshFX={handleRefreshFX}
          fxRefreshing={fxRefreshing}
        />

        <WatchlistTable
          watchlist={appState.watchlist}
          customGroups={appState.settings.customGroups}
          quotes={quotes}
          summary={summary}
          selectedSymbol={selectedSymbol}
          hideAmounts={appState.settings.hideAmounts}
          hasAnyTransactions={appState.transactions.length > 0}
          quotesLoading={quotesLoading}
          filterText={searchText}
          onRefresh={refreshQuotes}
          onSelect={(sym) => {
            setSelectedSymbol(sym);
            void backend.openInspector(sym, 'detail', '');
          }}
          onOpenSearch={(kw) => openSearchModal(kw || '')}
          onAddTransactionFor={(item) => {
            setTxDefaultItem(item);
            setEditingTx(null);
            setTxModalOpen(true);
          }}
          onDiagnoseAI={(item) => {
            setSelectedSymbol(item.symbol);
            void backend.openInspector(item.symbol, 'ai', '');
          }}
          onRemoveItem={handleRemoveWatchlist}
          onLoadDemoTransactions={handleLoadDemoTransactions}
        />
      </main>

      {/* Modals */}
      <ImageImportModal
        open={imageImportOpen}
        acpConfig={appState.settings.acp}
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
        quotes={quotes}
        defaultItem={txDefaultItem}
        editingTx={editingTx}
        onClose={() => setTxModalOpen(false)}
        onSave={handleSaveTransaction}
      />

      <SettingsModal
        open={settingsOpen}
        settings={appState.settings}
        detectedEnv={detectedEnv}
        acpStatus={acpStatus}
        onClose={() => setSettingsOpen(false)}
        onSaveSettings={async (next) => {
          const saved = await backend.saveSettings(next);
          setAppState(saved);
        }}
        onConnectACP={async (cfg) => {
          const st = await backend.connectACP(cfg);
          setAcpStatus(st);
        }}
        onDisconnectACP={async () => {
          await backend.disconnectACP();
          setAcpStatus(DEFAULT_ACP_STATUS);
        }}
        onRefreshFX={handleRefreshFX}
        onExportJSON={handleExportJSON}
        onImportJSON={async (raw) => {
          const saved = await backend.importStateJSON(raw);
          setAppState(saved);
          showToast('备份已恢复');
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

export default App;
