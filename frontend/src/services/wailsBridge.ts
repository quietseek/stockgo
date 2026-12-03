import { Events } from '@wailsio/runtime';
import * as PortfolioBinding from '../../bindings/stockgo/internal/store/portfolioservice';
import * as ACPBinding from '../../bindings/stockgo/internal/acpclient/acpservice';
import * as WindowBinding from '../../bindings/stockgo/internal/window/windowservice';
import * as ProxyBinding from '../../bindings/stockgo/internal/proxy/proxyservice';
import type {
  ACPConfig as GoACPConfig,
  AppSettings as GoAppSettings,
  BatchImportPayload as GoBatchImportPayload,
  InsightRecord as GoInsightRecord,
  Transaction as GoTransaction,
  WatchlistItem as GoWatchlistItem,
} from '../../bindings/stockgo/internal/model/models';

import type {
  ACPConfig,
  ACPEvent,
  ACPStatus,
  AppSettings,
  AppState,
  BatchImportPayload,
  DetectedEnvironment,
  FxRates,
  ImageImportResult,
  InsightRecord,
  InspectorOpenPayload,
  Transaction,
  WatchlistItem,
  WindowState,
} from '../types/domain';

const FALLBACK_KEY = 'stockgo_browser_preview_state_v1';

export function isWailsRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    _wails?: { environment?: { OS?: string } };
    chrome?: { webview?: unknown };
    webkit?: { messageHandlers?: { external?: unknown } };
  };
  return Boolean(
    w._wails?.environment?.OS ||
      w.chrome?.webview ||
      w.webkit?.messageHandlers?.external ||
      window.location.protocol === 'wails:'
  );
}

function getFallbackState(): AppState {
  try {
    const raw = localStorage.getItem(FALLBACK_KEY);
    if (raw) return JSON.parse(raw) as AppState;
  } catch {
    // ignore storage errors
  }
  const now = new Date().toISOString();
  return {
    version: 1,
    watchlist: [
      { symbol: 'sh600519', code: '600519', name: '贵州茅台', market: 'CN', assetType: 'stock', currency: 'CNY', group: '核心白马', note: '', order: 0, addedAt: now },
      { symbol: 'sz300750', code: '300750', name: '宁德时代', market: 'CN', assetType: 'stock', currency: 'CNY', group: '科技成长', note: '', order: 1, addedAt: now },
      { symbol: 'sh510300', code: '510300', name: '沪深300ETF', market: 'CN', assetType: 'etf', currency: 'CNY', group: '指数定投', note: '', order: 2, addedAt: now },
      { symbol: 'hk00700', code: '00700', name: '腾讯控股', market: 'HK', assetType: 'stock', currency: 'HKD', group: '科技成长', note: '', order: 3, addedAt: now },
      { symbol: 'usNVDA', code: 'NVDA', name: '英伟达', market: 'US', assetType: 'stock', currency: 'USD', group: '科技成长', note: '', order: 4, addedAt: now },
      { symbol: '110011', code: '110011', name: '易方达中小盘混合', market: 'FUND', assetType: 'fund', currency: 'CNY', group: '指数定投', note: '', order: 5, addedAt: now },
    ],
    transactions: [],
    settings: {
      theme: 'dark',
      colorScheme: 'cn',
      refreshIntervalSec: 10,
      hideAmounts: false,
      customGroups: ['核心白马', '科技成长', '指数定投'],
      indices: [
        { symbol: 'sh000001', name: '上证指数', market: 'CN' },
        { symbol: 'sz399001', name: '深证成指', market: 'CN' },
        { symbol: 'sz399006', name: '创业板指', market: 'CN' },
        { symbol: 'hkHSI', name: '恒生指数', market: 'HK' },
        { symbol: 'usIXIC', name: '纳斯达克', market: 'US' },
        { symbol: 'usINX', name: '标普500', market: 'US' },
      ],
      fxRates: { HKD: 0.925, USD: 7.23, updatedAt: now, source: 'default' },
      acp: {
        agentPreset: 'opencode',
        command: 'opencode',
        args: ['acp'],
        workDir: '',
        env: {},
        attachStockMcp: true,
        stockMcpCommand: '',
        stockMcpArgs: [],
        autoApproveReadTools: true,
      },
    },
    insights: [],
  };
}

function saveFallbackState(st: AppState): AppState {
  try {
    localStorage.setItem(FALLBACK_KEY, JSON.stringify(st));
  } catch {
    // ignore
  }
  return st;
}

export const backend = {
  async getAppState(): Promise<AppState> {
    if (!isWailsRuntime()) return getFallbackState();
    const res = await PortfolioBinding.GetAppState();
    return res as unknown as AppState;
  },

  async addWatchlistItem(item: WatchlistItem): Promise<AppState> {
    if (!isWailsRuntime()) {
      const st = getFallbackState();
      const idx = st.watchlist.findIndex((w) => w.symbol.toLowerCase() === item.symbol.toLowerCase());
      if (idx >= 0) st.watchlist[idx] = item;
      else st.watchlist.push({ ...item, order: st.watchlist.length });
      return saveFallbackState(st);
    }
    const res = await PortfolioBinding.AddWatchlistItem(item as unknown as GoWatchlistItem);
    return res as unknown as AppState;
  },

  async updateWatchlistItem(item: WatchlistItem): Promise<AppState> {
    if (!isWailsRuntime()) return this.addWatchlistItem(item);
    const res = await PortfolioBinding.UpdateWatchlistItem(item as unknown as GoWatchlistItem);
    return res as unknown as AppState;
  },

  async removeWatchlistItem(symbol: string): Promise<AppState> {
    if (!isWailsRuntime()) {
      const st = getFallbackState();
      st.watchlist = st.watchlist.filter((w) => w.symbol.toLowerCase() !== symbol.toLowerCase());
      st.transactions = st.transactions.filter((t) => t.symbol.toLowerCase() !== symbol.toLowerCase());
      return saveFallbackState(st);
    }
    const res = await PortfolioBinding.RemoveWatchlistItem(symbol);
    return res as unknown as AppState;
  },

  async reorderWatchlist(symbols: string[]): Promise<AppState> {
    if (!isWailsRuntime()) return getFallbackState();
    const res = await PortfolioBinding.ReorderWatchlist(symbols);
    return res as unknown as AppState;
  },

  async addTransaction(tx: Transaction): Promise<AppState> {
    if (!isWailsRuntime()) {
      const st = getFallbackState();
      st.transactions.push({ ...tx, id: tx.id || crypto.randomUUID() });
      return saveFallbackState(st);
    }
    const res = await PortfolioBinding.AddTransaction(tx as unknown as GoTransaction);
    return res as unknown as AppState;
  },

  async updateTransaction(tx: Transaction): Promise<AppState> {
    if (!isWailsRuntime()) {
      const st = getFallbackState();
      st.transactions = st.transactions.map((t) => (t.id === tx.id ? tx : t));
      return saveFallbackState(st);
    }
    const res = await PortfolioBinding.UpdateTransaction(tx as unknown as GoTransaction);
    return res as unknown as AppState;
  },

  async deleteTransaction(id: string): Promise<AppState> {
    if (!isWailsRuntime()) {
      const st = getFallbackState();
      st.transactions = st.transactions.filter((t) => t.id !== id);
      return saveFallbackState(st);
    }
    const res = await PortfolioBinding.DeleteTransaction(id);
    return res as unknown as AppState;
  },

  async loadDemoTransactions(): Promise<AppState> {
    if (!isWailsRuntime()) {
      const st = getFallbackState();
      st.transactions = [
        { id: 'demo-1', symbol: 'sh600519', name: '贵州茅台', market: 'CN', type: 'buy', shares: 100, price: 1480, amount: 148000, fee: 35, currency: 'CNY', executedAt: '2026-01-15T10:30', note: '核心仓位建仓' },
        { id: 'demo-2', symbol: 'sz300750', name: '宁德时代', market: 'CN', type: 'buy', shares: 200, price: 245, amount: 49000, fee: 18, currency: 'CNY', executedAt: '2026-02-06T14:10', note: '回调加仓' },
        { id: 'demo-3', symbol: 'hk00700', name: '腾讯控股', market: 'HK', type: 'buy', shares: 100, price: 398, amount: 39800, fee: 42, currency: 'HKD', executedAt: '2026-02-20T11:00', note: '港股核心' },
      ];
      return saveFallbackState(st);
    }
    const res = await PortfolioBinding.LoadDemoTransactions();
    return res as unknown as AppState;
  },

  async clearTransactions(): Promise<AppState> {
    if (!isWailsRuntime()) {
      const st = getFallbackState();
      st.transactions = [];
      return saveFallbackState(st);
    }
    const res = await PortfolioBinding.ClearTransactions();
    return res as unknown as AppState;
  },

  async batchImport(payload: BatchImportPayload): Promise<AppState> {
    if (!isWailsRuntime()) {
      const st = getFallbackState();
      for (const w of payload.watchlist) {
        if (!st.watchlist.some((x) => x.symbol.toLowerCase() === w.symbol.toLowerCase())) {
          st.watchlist.push({ ...w, order: st.watchlist.length });
        }
      }
      for (const tx of payload.transactions) {
        st.transactions.push({ ...tx, id: tx.id || crypto.randomUUID() });
      }
      return saveFallbackState(st);
    }
    const res = await PortfolioBinding.BatchImport(payload as unknown as GoBatchImportPayload);
    return res as unknown as AppState;
  },

  async saveSettings(settings: AppSettings): Promise<AppState> {
    if (!isWailsRuntime()) {
      const st = getFallbackState();
      st.settings = settings;
      return saveFallbackState(st);
    }
    const res = await PortfolioBinding.SaveSettings(settings as unknown as GoAppSettings);
    return res as unknown as AppState;
  },

  async saveInsight(record: InsightRecord): Promise<AppState> {
    if (!isWailsRuntime()) {
      const st = getFallbackState();
      st.insights = [record, ...st.insights.filter((i) => i.id !== record.id)].slice(0, 100);
      return saveFallbackState(st);
    }
    const res = await PortfolioBinding.SaveInsight(record as unknown as GoInsightRecord);
    return res as unknown as AppState;
  },

  async deleteInsight(id: string): Promise<AppState> {
    if (!isWailsRuntime()) {
      const st = getFallbackState();
      st.insights = st.insights.filter((i) => i.id !== id);
      return saveFallbackState(st);
    }
    const res = await PortfolioBinding.DeleteInsight(id);
    return res as unknown as AppState;
  },

  async exportStateJSON(): Promise<string> {
    if (!isWailsRuntime()) return JSON.stringify(getFallbackState(), null, 2);
    return PortfolioBinding.ExportStateJSON();
  },

  async importStateJSON(raw: string): Promise<AppState> {
    if (!isWailsRuntime()) {
      return saveFallbackState(JSON.parse(raw) as AppState);
    }
    const res = await PortfolioBinding.ImportStateJSON(raw);
    return res as unknown as AppState;
  },

  // --- Window controls ---
  async getWindowState(): Promise<WindowState> {
    if (!isWailsRuntime()) return { miniMode: false, alwaysOnTop: false, maximised: false };
    return (await WindowBinding.GetWindowState()) as unknown as WindowState;
  },

  async setMiniMode(enabled: boolean): Promise<WindowState> {
    if (!isWailsRuntime()) return { miniMode: enabled, alwaysOnTop: enabled, maximised: false };
    return (await WindowBinding.SetMiniMode(enabled)) as unknown as WindowState;
  },

  async setAlwaysOnTop(pin: boolean): Promise<WindowState> {
    if (!isWailsRuntime()) return { miniMode: false, alwaysOnTop: pin, maximised: false };
    return (await WindowBinding.SetAlwaysOnTop(pin)) as unknown as WindowState;
  },

  async minimiseWindow(): Promise<void> {
    if (!isWailsRuntime()) return;
    await WindowBinding.Minimise();
  },

  async toggleMaximiseWindow(): Promise<WindowState> {
    if (!isWailsRuntime()) return { miniMode: false, alwaysOnTop: false, maximised: false };
    return (await WindowBinding.ToggleMaximise()) as unknown as WindowState;
  },

  async closeWindow(): Promise<void> {
    if (!isWailsRuntime()) {
      window.close();
      return;
    }
    await WindowBinding.Close();
  },

  async openInspector(
    symbol: string,
    tab: 'detail' | 'ai' = 'detail',
    autoAction: '' | 'diagnose' | 'portfolio' | 'market' = ''
  ): Promise<InspectorOpenPayload> {
    if (!isWailsRuntime()) {
      return { symbol, tab, autoAction, requestId: crypto.randomUUID() };
    }
    return (await WindowBinding.OpenInspector(symbol, tab, autoAction)) as unknown as InspectorOpenPayload;
  },

  async getInspectorContext(): Promise<InspectorOpenPayload> {
    if (!isWailsRuntime()) {
      return { symbol: '', tab: 'detail', autoAction: '', requestId: '' };
    }
    return (await WindowBinding.GetInspectorContext()) as unknown as InspectorOpenPayload;
  },

  async closeInspector(): Promise<void> {
    if (!isWailsRuntime()) return;
    await WindowBinding.CloseInspector();
  },

  async minimiseInspector(): Promise<void> {
    if (!isWailsRuntime()) return;
    await WindowBinding.MinimiseInspector();
  },

  async toggleMaximiseInspector(): Promise<void> {
    if (!isWailsRuntime()) return;
    await WindowBinding.ToggleMaximiseInspector();
  },

  async setInspectorAlwaysOnTop(pin: boolean): Promise<boolean> {
    if (!isWailsRuntime()) return pin;
    return WindowBinding.SetInspectorAlwaysOnTop(pin);
  },

  onStateUpdated(handler: (state: AppState) => void): () => void {
    if (!isWailsRuntime()) return () => {};
    return Events.On('state:updated', (ev: { data?: unknown }) => {
      if (ev && ev.data) handler(ev.data as AppState);
    });
  },

  onInspectorOpen(handler: (payload: InspectorOpenPayload) => void): () => void {
    if (!isWailsRuntime()) return () => {};
    return Events.On('inspector:open', (ev: { data?: unknown }) => {
      if (ev && ev.data) handler(ev.data as InspectorOpenPayload);
    });
  },

  // --- FX & Proxy ---
  async fetchFXRates(): Promise<FxRates> {
    if (!isWailsRuntime()) {
      return { HKD: 0.925, USD: 7.23, updatedAt: new Date().toISOString(), source: 'browser-default' };
    }
    return (await ProxyBinding.FetchFXRates()) as unknown as FxRates;
  },

  // --- ACP Client ---
  async detectACPEnvironment(): Promise<DetectedEnvironment> {
    if (!isWailsRuntime()) {
      return {
        agents: [
          { id: 'opencode', name: 'OpenCode (ACP)', command: 'opencode', args: ['acp'], path: '', available: false, description: '请在 Wails 桌面应用中连接本地 ACP Agent' },
        ],
        stockMcpAvailable: false,
        stockMcpCommand: 'npx',
        stockMcpArgs: ['-y', 'stock-sdk', 'mcp'],
        defaultWorkDir: '',
      };
    }
    return (await ACPBinding.DetectEnvironment()) as unknown as DetectedEnvironment;
  },

  async getACPStatus(): Promise<ACPStatus> {
    if (!isWailsRuntime()) {
      return { connected: false, busy: false, agentName: '', agentVersion: '', command: '', sessionId: '', mcpAttached: false, lastError: '' };
    }
    return (await ACPBinding.GetStatus()) as unknown as ACPStatus;
  },

  async connectACP(cfg: ACPConfig): Promise<ACPStatus> {
    if (!isWailsRuntime()) {
      throw new Error('ACP 协议需要通过 Wails 桌面后端启动本地 Agent 进程');
    }
    return (await ACPBinding.Connect(cfg as unknown as GoACPConfig)) as unknown as ACPStatus;
  },

  async disconnectACP(): Promise<void> {
    if (!isWailsRuntime()) return;
    await ACPBinding.Disconnect();
  },

  async newACPSession(): Promise<ACPStatus> {
    if (!isWailsRuntime()) {
      throw new Error('ACP 尚未连接');
    }
    return (await ACPBinding.NewSession()) as unknown as ACPStatus;
  },

  async sendACPPrompt(prompt: string): Promise<void> {
    if (!isWailsRuntime()) {
      throw new Error('ACP 协议需要通过 Wails 桌面后端发送消息');
    }
    await ACPBinding.SendPrompt(prompt);
  },

  async cancelACPPrompt(): Promise<void> {
    if (!isWailsRuntime()) return;
    await ACPBinding.CancelPrompt();
  },

  async respondACPPermission(permissionId: string, optionId: string, cancelled: boolean): Promise<void> {
    if (!isWailsRuntime()) return;
    await ACPBinding.RespondPermission(permissionId, optionId, cancelled);
  },

  async extractPortfolioFromImage(
    cfg: ACPConfig,
    imageBase64: string,
    mimeType: string,
    modeHint: string
  ): Promise<ImageImportResult> {
    if (!isWailsRuntime()) {
      throw new Error('图片 AI 识别需要在桌面应用中调用本地 ACP Agent');
    }
    return (await ACPBinding.ExtractPortfolioFromImage(
      cfg as unknown as GoACPConfig,
      imageBase64,
      mimeType,
      modeHint
    )) as unknown as ImageImportResult;
  },

  onACPEvent(handler: (evt: ACPEvent) => void): () => void {
    if (!isWailsRuntime()) return () => {};
    return Events.On('acp:event', (ev: { data?: unknown }) => {
      if (ev && ev.data) {
        handler(ev.data as ACPEvent);
      }
    });
  },
};
