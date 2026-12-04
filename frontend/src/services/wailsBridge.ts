import { Events } from '@wailsio/runtime';
import * as PortfolioBinding from '../../bindings/stockgo/internal/store/portfolioservice';
import * as ProviderBinding from '../../bindings/stockgo/internal/provider/providerservice';
import * as WindowBinding from '../../bindings/stockgo/internal/window/windowservice';
import * as ProxyBinding from '../../bindings/stockgo/internal/proxy/proxyservice';
import * as AppUpdateBinding from '../../bindings/stockgo/internal/appupdate/service';
import pkg from '../../package.json';
import type {
  AlertRule as GoAlertRule,
  AppSettings as GoAppSettings,
  BatchImportPayload as GoBatchImportPayload,
  ChatMessage as GoChatMessage,
  InsightRecord as GoInsightRecord,
  ProviderProfile as GoProviderProfile,
  Transaction as GoTransaction,
  WatchlistItem as GoWatchlistItem,
} from '../../bindings/stockgo/internal/model/models';

import type {
  AlertRule,
  AppInfo,
  AppSettings,
  AppState,
  BatchImportPayload,
  ChatMessage,
  DetectedEnvironment,
  FxRates,
  ImageImportResult,
  InsightRecord,
  InstallResult,
  ProviderEvent,
  ProviderModel,
  ProviderProfile,
  ProviderStatus,
  Transaction,
  UpdateCheck,
  UpdateProgress,
  WatchlistItem,
  WindowState,
} from '../types/domain';

const FALLBACK_KEY = 'stockgo_browser_preview_state_v2';

export function isWailsRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    _wails?: { environment?: { OS?: string } };
    wails?: unknown;
    chrome?: { webview?: unknown };
    webkit?: { messageHandlers?: { external?: unknown } };
  };
  return Boolean(
    w._wails?.environment?.OS ||
      w.wails ||
      w.chrome?.webview ||
      w.webkit?.messageHandlers?.external ||
      window.location.protocol === 'wails:' ||
      window.location.hostname === 'wails.localhost'
  );
}

export function isMobilePlatform(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as { _wails?: { environment?: { OS?: string } } };
  const os = (w._wails?.environment?.OS || '').toLowerCase();
  if (os === 'ios' || os === 'android') return true;
  if (typeof navigator !== 'undefined') {
    if (/iPhone|iPad|iPod|Android/i.test(navigator.userAgent)) {
      return true;
    }
    if (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) {
      return true;
    }
  }
  return false;
}

function getFallbackState(): AppState {
  try {
    const raw = localStorage.getItem(FALLBACK_KEY);
    if (raw) return JSON.parse(raw) as AppState;
  } catch {
    // ignore storage errors
  }
  const now = new Date().toISOString();
  const defaultACP: ProviderProfile = {
    id: 'acp-default',
    name: 'OpenCode ACP',
    kind: 'acp',
    agentPreset: 'opencode',
    command: 'opencode',
    args: ['acp'],
    workDir: '',
    env: {},
    attachStockMcp: true,
    stockMcpCommand: '',
    stockMcpArgs: [],
    autoApproveReadTools: true,
    supportsVision: true,
    enableMarketTools: true,
  };
  return {
    version: 3,
    watchlist: [],
    transactions: [],
    settings: {
      theme: 'dark',
      colorScheme: 'cn',
      refreshIntervalSec: 10,
      hideAmounts: false,
      customGroups: [],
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
      providers: [defaultACP],
      activeProviderId: defaultACP.id,
      visionProviderId: '',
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

  async deleteInsightSession(sessionId: string): Promise<AppState> {
    if (!isWailsRuntime()) {
      const st = getFallbackState();
      st.insights = st.insights.filter(
        (i) => !(i.sessionId === sessionId || (!i.sessionId && i.id === sessionId))
      );
      return saveFallbackState(st);
    }
    const res = await PortfolioBinding.DeleteInsightSession(sessionId);
    return res as unknown as AppState;
  },

  async saveAlertRule(rule: AlertRule): Promise<AppState> {
    if (!isWailsRuntime()) {
      const st = getFallbackState();
      const nextRule: AlertRule = {
        ...rule,
        id: rule.id || crypto.randomUUID(),
        createdAt: rule.createdAt || new Date().toISOString(),
      };
      const existing = st.alerts ?? [];
      const idx = existing.findIndex((a) => a.id === nextRule.id);
      st.alerts =
        idx >= 0
          ? existing.map((a) => (a.id === nextRule.id ? nextRule : a))
          : [nextRule, ...existing];
      return saveFallbackState(st);
    }
    const res = await PortfolioBinding.SaveAlertRule(rule as unknown as GoAlertRule);
    return res as unknown as AppState;
  },

  async deleteAlertRule(id: string): Promise<AppState> {
    if (!isWailsRuntime()) {
      const st = getFallbackState();
      st.alerts = (st.alerts ?? []).filter((a) => a.id !== id);
      return saveFallbackState(st);
    }
    const res = await PortfolioBinding.DeleteAlertRule(id);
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

  // --- Window controls (single-window adaptive desktop) ---
  async getWindowState(): Promise<WindowState> {
    if (!isWailsRuntime()) {
      return { miniMode: false, miniCompact: false, alwaysOnTop: false, maximised: false, expanded: false, sidebarCollapsed: false };
    }
    return (await WindowBinding.GetWindowState()) as unknown as WindowState;
  },

  async setExpanded(expanded: boolean, sidebarCollapsed = false): Promise<WindowState> {
    if (!isWailsRuntime()) {
      return { miniMode: false, miniCompact: false, alwaysOnTop: false, maximised: false, expanded, sidebarCollapsed: expanded && sidebarCollapsed };
    }
    return (await WindowBinding.SetExpanded(expanded, sidebarCollapsed)) as unknown as WindowState;
  },

  async syncExpanded(expanded: boolean): Promise<WindowState> {
    if (!isWailsRuntime()) {
      return { miniMode: false, miniCompact: false, alwaysOnTop: false, maximised: false, expanded, sidebarCollapsed: false };
    }
    return (await WindowBinding.SyncExpanded(expanded)) as unknown as WindowState;
  },

  async setSidebarCollapsed(collapsed: boolean): Promise<WindowState> {
    if (!isWailsRuntime()) {
      return { miniMode: false, miniCompact: false, alwaysOnTop: false, maximised: false, expanded: true, sidebarCollapsed: collapsed };
    }
    return (await WindowBinding.SetSidebarCollapsed(collapsed)) as unknown as WindowState;
  },

  async setMiniMode(enabled: boolean): Promise<WindowState> {
    if (!isWailsRuntime()) {
      return { miniMode: enabled, miniCompact: false, alwaysOnTop: enabled, maximised: false, expanded: false, sidebarCollapsed: false };
    }
    return (await WindowBinding.SetMiniMode(enabled)) as unknown as WindowState;
  },

  async setMiniLayout(compact: boolean, preferredHeight = 0): Promise<WindowState> {
    if (!isWailsRuntime()) {
      return { miniMode: true, miniCompact: compact, alwaysOnTop: true, maximised: false, expanded: false, sidebarCollapsed: false };
    }
    return (await WindowBinding.SetMiniLayout(compact, preferredHeight)) as unknown as WindowState;
  },

  async fitMiniHeight(preferredHeight: number, force = false): Promise<WindowState> {
    if (!isWailsRuntime()) {
      return { miniMode: true, miniCompact: false, miniOpacity: 1, opacitySupported: true, bossKey: 'Alt+Q', alwaysOnTop: true, maximised: false, expanded: false, sidebarCollapsed: false };
    }
    return (await WindowBinding.FitMiniHeight(preferredHeight, force)) as unknown as WindowState;
  },

  async setMiniOpacity(opacity: number): Promise<WindowState> {
    if (!isWailsRuntime()) {
      return { miniMode: true, miniCompact: false, miniOpacity: opacity, opacitySupported: true, bossKey: 'Alt+Q', alwaysOnTop: true, maximised: false, expanded: false, sidebarCollapsed: false };
    }
    return (await WindowBinding.SetMiniOpacity(opacity)) as unknown as WindowState;
  },

  async setBossKey(shortcut: string): Promise<WindowState> {
    if (!isWailsRuntime()) {
      return { miniMode: false, miniCompact: false, miniOpacity: 1, opacitySupported: true, bossKey: shortcut || 'Alt+Q', alwaysOnTop: false, maximised: false, expanded: false, sidebarCollapsed: false };
    }
    return (await WindowBinding.SetBossKey(shortcut)) as unknown as WindowState;
  },

  async hideToTray(): Promise<WindowState> {
    if (!isWailsRuntime()) {
      return { miniMode: true, miniCompact: false, miniOpacity: 1, opacitySupported: true, bossHidden: true, bossKey: 'Alt+Q', alwaysOnTop: true, maximised: false, expanded: false, sidebarCollapsed: false };
    }
    return (await WindowBinding.HideToTray()) as unknown as WindowState;
  },

  async toggleBossHide(): Promise<WindowState> {
    if (!isWailsRuntime()) {
      return { miniMode: false, miniCompact: false, miniOpacity: 1, opacitySupported: true, bossHidden: false, bossKey: 'Alt+Q', alwaysOnTop: false, maximised: false, expanded: false, sidebarCollapsed: false };
    }
    return (await WindowBinding.ToggleBossHide()) as unknown as WindowState;
  },

  async setAlwaysOnTop(pin: boolean): Promise<WindowState> {
    if (!isWailsRuntime()) {
      return { miniMode: false, miniCompact: false, alwaysOnTop: pin, maximised: false, expanded: false, sidebarCollapsed: false };
    }
    return (await WindowBinding.SetAlwaysOnTop(pin)) as unknown as WindowState;
  },

  async minimiseWindow(): Promise<void> {
    if (!isWailsRuntime()) return;
    await WindowBinding.Minimise();
  },

  async toggleMaximiseWindow(): Promise<WindowState> {
    if (!isWailsRuntime()) {
      return { miniMode: false, alwaysOnTop: false, maximised: false, expanded: false, sidebarCollapsed: false };
    }
    return (await WindowBinding.ToggleMaximise()) as unknown as WindowState;
  },

  async closeWindow(): Promise<void> {
    if (!isWailsRuntime()) {
      window.close();
      return;
    }
    await WindowBinding.Close();
  },

  onStateUpdated(handler: (state: AppState) => void): () => void {
    if (!isWailsRuntime()) return () => {};
    return Events.On('state:updated', (ev: { data?: unknown }) => {
      if (ev && ev.data) handler(ev.data as AppState);
    });
  },

  // --- FX & Proxy ---
  async fetchFXRates(): Promise<FxRates> {
    if (!isWailsRuntime()) {
      return { HKD: 0.925, USD: 7.23, updatedAt: new Date().toISOString(), source: 'browser-default' };
    }
    return (await ProxyBinding.FetchFXRates()) as unknown as FxRates;
  },

  // --- Unified Provider (Local ACP + Cloud HTTP API) ---
  async detectEnvironment(): Promise<DetectedEnvironment> {
    if (!isWailsRuntime()) {
      return {
        agents: [
          { id: 'opencode', name: 'OpenCode', command: 'opencode', args: ['acp'], path: '', available: false, description: 'OpenCode 原生 ACP 模式' },
        ],
        stockMcpAvailable: false,
        stockMcpCommand: 'npx',
        stockMcpArgs: ['-y', 'stock-sdk', 'mcp'],
        defaultWorkDir: '',
      };
    }
    return (await ProviderBinding.DetectEnvironment()) as unknown as DetectedEnvironment;
  },

  async getProviderStatus(): Promise<ProviderStatus> {
    if (!isWailsRuntime()) {
      return { providerId: '', providerName: '', kind: 'openai', connected: false, busy: false, model: '', sessionId: '', toolsEnabled: false, lastError: '' };
    }
    return (await ProviderBinding.GetStatus()) as unknown as ProviderStatus;
  },

  async selectProvider(profile: ProviderProfile): Promise<ProviderStatus> {
    if (!isWailsRuntime()) {
      throw new Error('请在桌面或移动端应用内连接 Provider');
    }
    return (await ProviderBinding.SelectProvider(profile as unknown as GoProviderProfile)) as unknown as ProviderStatus;
  },

  async disconnectProvider(): Promise<void> {
    if (!isWailsRuntime()) return;
    await ProviderBinding.Disconnect();
  },

  async newProviderSession(): Promise<ProviderStatus> {
    if (!isWailsRuntime()) {
      return { providerId: '', providerName: '', kind: 'openai', connected: false, busy: false, model: '', sessionId: '', toolsEnabled: false, lastError: '' };
    }
    return (await ProviderBinding.NewSession()) as unknown as ProviderStatus;
  },

  async sendProviderPrompt(profile: ProviderProfile, prompt: string, systemContext = ''): Promise<void> {
    if (!isWailsRuntime()) {
      throw new Error('请在桌面或移动端应用内发送分析请求');
    }
    await ProviderBinding.SendPrompt(profile as unknown as GoProviderProfile, prompt, systemContext);
  },

  async sendProviderSessionPrompt(
    profile: ProviderProfile,
    sessionId: string,
    history: ChatMessage[],
    prompt: string,
    systemContext = ''
  ): Promise<void> {
    if (!isWailsRuntime()) {
      throw new Error('请在桌面或移动端应用内发送分析请求');
    }
    await ProviderBinding.SendSessionPrompt(
      profile as unknown as GoProviderProfile,
      sessionId,
      history as unknown as GoChatMessage[],
      prompt,
      systemContext
    );
  },

  async cancelProviderPrompt(): Promise<void> {
    if (!isWailsRuntime()) return;
    await ProviderBinding.CancelPrompt();
  },

  async respondProviderPermission(permissionId: string, optionId: string, cancelled: boolean): Promise<void> {
    if (!isWailsRuntime()) return;
    await ProviderBinding.RespondPermission(permissionId, optionId, cancelled);
  },

  async testProvider(profile: ProviderProfile): Promise<string> {
    if (!isWailsRuntime()) {
      throw new Error('请在应用内测试 Provider 连接');
    }
    return ProviderBinding.TestProvider(profile as unknown as GoProviderProfile);
  },

  async listProviderModels(profile: ProviderProfile): Promise<ProviderModel[]> {
    if (!isWailsRuntime()) {
      throw new Error('请在应用内获取模型列表');
    }
    const res = await ProviderBinding.ListModels(profile as unknown as GoProviderProfile);
    return (res || []) as unknown as ProviderModel[];
  },

  async extractPortfolioFromImage(
    profile: ProviderProfile,
    imageBase64: string,
    mimeType: string,
    modeHint: string
  ): Promise<ImageImportResult> {
    if (!isWailsRuntime()) {
      throw new Error('图片 AI 识别需要在应用中调用已配置的 Provider');
    }
    return (await ProviderBinding.ExtractPortfolioFromImage(
      profile as unknown as GoProviderProfile,
      imageBase64,
      mimeType,
      modeHint
    )) as unknown as ImageImportResult;
  },

  onProviderEvent(handler: (evt: ProviderEvent) => void): () => void {
    if (!isWailsRuntime()) return () => {};
    return Events.On('provider:event', (ev: { data?: unknown }) => {
      if (ev && ev.data) {
        handler(ev.data as ProviderEvent);
      }
    });
  },

  async getFundHoldingsJSON(symbol: string): Promise<string> {
    if (!isWailsRuntime()) {
      return JSON.stringify({ fundCode: symbol, reportDate: '', holdings: [] });
    }
    return ProviderBinding.GetFundHoldingsJSON(symbol);
  },

  // --- App Info, External Links & Online Update ---
  async getAppInfo(): Promise<AppInfo> {
    if (!isWailsRuntime()) {
      return {
        name: 'StockGo',
        version: pkg.version,
        wails: 'v3',
        go: '1.26',
        platform: 'web',
        arch: 'preview',
        homepage: 'https://github.com/quietseek/stockgo',
        releasesUrl: 'https://github.com/quietseek/stockgo/releases',
        installKind: '',
      };
    }
    return (await AppUpdateBinding.GetAppInfo()) as unknown as AppInfo;
  },

  async checkUpdate(manual = true, customUrl = ''): Promise<UpdateCheck> {
    if (!isWailsRuntime()) {
      return { ok: true, current: pkg.version, latest: pkg.version, hasUpdate: false, installable: false };
    }
    return (await AppUpdateBinding.CheckUpdate(manual, customUrl)) as unknown as UpdateCheck;
  },

  async installUpdate(customUrl = ''): Promise<InstallResult> {
    if (!isWailsRuntime()) {
      return { ok: false, error: '浏览器预览模式不支持应用内自动更新' };
    }
    return (await AppUpdateBinding.InstallUpdate(customUrl)) as unknown as InstallResult;
  },

  async openExternal(url: string): Promise<void> {
    if (!isWailsRuntime()) {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    await AppUpdateBinding.OpenExternal(url);
  },

  onUpdateProgress(handler: (p: UpdateProgress) => void): () => void {
    if (!isWailsRuntime()) return () => {};
    return Events.On('update:progress', (ev: { data?: unknown }) => {
      if (ev && ev.data) {
        handler(ev.data as UpdateProgress);
      }
    });
  },
};
