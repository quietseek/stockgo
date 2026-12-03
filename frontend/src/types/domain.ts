export type Market = 'CN' | 'HK' | 'US' | 'FUND';
export type AssetType = 'stock' | 'etf' | 'fund' | 'index';
export type Currency = 'CNY' | 'HKD' | 'USD';
export type TransactionType = 'buy' | 'sell' | 'dividend' | 'fee';

export interface WatchlistItem {
  symbol: string;
  code: string;
  name: string;
  market: Market;
  assetType: AssetType;
  currency: Currency;
  group: string;
  note: string;
  order: number;
  addedAt: string;
}

export interface Transaction {
  id: string;
  symbol: string;
  name: string;
  market: Market;
  type: TransactionType;
  shares: number;
  price: number;
  amount: number;
  fee: number;
  currency: Currency;
  executedAt: string;
  note: string;
}

export interface IndexConfig {
  symbol: string;
  name: string;
  market: Market;
}

export interface FxRates {
  HKD: number;
  USD: number;
  updatedAt: string;
  source: string;
}

export interface ACPConfig {
  agentPreset: string;
  command: string;
  args: string[];
  workDir: string;
  env: Record<string, string | undefined>;
  attachStockMcp: boolean;
  stockMcpCommand: string;
  stockMcpArgs: string[];
  autoApproveReadTools: boolean;
}

export interface AppSettings {
  theme: 'dark' | 'light';
  colorScheme: 'cn' | 'us';
  refreshIntervalSec: number;
  hideAmounts: boolean;
  customGroups: string[];
  indices: IndexConfig[];
  fxRates: FxRates;
  acp: ACPConfig;
}

export interface InsightRecord {
  id: string;
  sessionId?: string;
  title: string;
  scope: 'stock' | 'portfolio' | 'market' | 'chat';
  symbol: string;
  prompt: string;
  response: string;
  blocks?: AssistantBlock[];
  agentName: string;
  createdAt: string;
}

export interface AppState {
  version: number;
  watchlist: WatchlistItem[];
  transactions: Transaction[];
  settings: AppSettings;
  insights: InsightRecord[];
}

export interface DetectedAgent {
  id: string;
  name: string;
  command: string;
  args: string[];
  path: string;
  available: boolean;
  description: string;
}

export interface DetectedEnvironment {
  agents: DetectedAgent[];
  stockMcpAvailable: boolean;
  stockMcpCommand: string;
  stockMcpArgs: string[];
  defaultWorkDir: string;
}

export interface ACPStatus {
  connected: boolean;
  busy: boolean;
  agentName: string;
  agentVersion: string;
  command: string;
  sessionId: string;
  mcpAttached: boolean;
  lastError: string;
}

export interface ACPPermissionOption {
  optionId: string;
  name: string;
  kind: string;
}

export interface ACPEvent {
  type: string;
  sessionId?: string;
  text?: string;
  toolCallId?: string;
  toolTitle?: string;
  toolKind?: string;
  toolStatus?: string;
  toolDetail?: string;
  stopReason?: string;
  error?: string;
  permissionId?: string;
  permissionOptions?: ACPPermissionOption[];
  status?: ACPStatus | null;
}

export interface WindowState {
  miniMode: boolean;
  alwaysOnTop: boolean;
  maximised: boolean;
}

export interface InspectorOpenPayload {
  symbol: string;
  tab: 'detail' | 'ai';
  autoAction: '' | 'diagnose' | 'portfolio' | 'market';
  requestId: string;
}

export interface LiveQuote {
  symbol: string;
  code: string;
  name: string;
  market: Market;
  assetType: AssetType;
  currency: Currency;
  price: number;
  prevClose: number;
  open: number;
  high: number;
  low: number;
  change: number;
  changePercent: number;
  volume: number;
  amount: number;
  turnoverRate: number | null;
  pe: number | null;
  pb: number | null;
  marketCap: number | null; // 亿元 (or native unit for HK/US)
  high52w: number | null;
  low52w: number | null;
  time: string;
  navDate?: string;
  accNav?: number;
  source?: string;
}

export interface TimelinePoint {
  time: string;
  price: number;
  avgPrice?: number | null;
  volume: number;
}

export interface KlinePoint {
  date: string;
  open: number;
  close: number;
  high: number;
  low: number;
  volume: number;
  changePercent?: number | null;
  ma5?: number | null;
  ma10?: number | null;
  ma20?: number | null;
  macdDif?: number | null;
  macdDea?: number | null;
  macdBar?: number | null;
  rsi6?: number | null;
  rsi12?: number | null;
}

export interface StockSignalBadge {
  type: string;
  direction: 'bullish' | 'bearish' | 'neutral';
  date: string;
  description: string;
}

export interface PositionMetrics {
  symbol: string;
  currency: Currency;
  shares: number;
  avgCost: number; // 移动加权平均成本价
  dilutedCost: number; // 摊薄成本价（计入已实现盈亏与分红）
  costBasis: number; // 当前持仓总成本
  marketValue: number; // 当前持仓市值（原币种）
  marketValueCNY: number; // 当前持仓市值（人民币）
  todayPnl: number; // 当日盈亏（原币种）
  todayPnlCNY: number; // 当日盈亏（人民币）
  todayPnlPct: number;
  unrealizedPnl: number; // 持有浮盈亏（原币种）
  unrealizedPnlCNY: number;
  unrealizedPnlPct: number;
  realizedPnl: number; // 累计已实现盈亏（卖出盈亏 + 分红 - 费用）
  realizedPnlCNY: number;
  totalPnl: number; // 持有浮盈亏 + 已实现盈亏
  totalPnlCNY: number;
  totalDividend: number;
  totalFee: number;
  txCount: number;
  hasPosition: boolean;
  isCleared: boolean; // 曾经有交易且当前已清仓
  weightPct: number; // 占组合总市值比例 %
}

export interface CurrencySubtotal {
  currency: Currency;
  fxRateToCNY: number;
  marketValue: number;
  costBasis: number;
  todayPnl: number;
  unrealizedPnl: number;
  realizedPnl: number;
  totalPnl: number;
  holdingCount: number;
}

export interface PortfolioSummary {
  totalMarketValueCNY: number;
  totalCostBasisCNY: number;
  todayPnlCNY: number;
  todayPnlPct: number;
  unrealizedPnlCNY: number;
  unrealizedPnlPct: number;
  realizedPnlCNY: number;
  totalPnlCNY: number;
  totalDividendCNY: number;
  totalFeeCNY: number;
  holdingCount: number;
  clearedCount: number;
  byCurrency: Record<Currency, CurrencySubtotal>;
  positions: Record<string, PositionMetrics>;
}

export interface ToolCallTrace {
  id: string;
  title: string;
  kind: string;
  status: string;
}

export interface PendingPermission {
  permissionId: string;
  toolCallId: string;
  toolTitle: string;
  toolKind: string;
  options: ACPPermissionOption[];
}

export type AssistantBlock =
  | { id: string; kind: 'thought'; text: string }
  | { id: string; kind: 'text'; text: string }
  | { id: string; kind: 'plan'; text: string }
  | { id: string; kind: 'tool'; toolCallId: string; title: string; toolKind: string; status: string };

export interface ChatTurn {
  id: string;
  insightId?: string;
  role: 'user' | 'assistant';
  title?: string;
  content: string;
  blocks?: AssistantBlock[];
  agentName?: string;
  streaming?: boolean;
  error?: string;
  createdAt: string;
}

export interface ExtractedImportItem {
  name: string;
  code: string;
  market: Market;
  assetType: AssetType;
  txType: 'buy' | 'sell' | 'dividend' | 'fee' | 'watch';
  shares: number;
  price: number;
  amount: number;
  fee: number;
  currency: Currency;
  executedAt: string;
  note: string;
}

export interface ImageImportResult {
  kind: 'holdings' | 'transactions' | 'watchlist' | string;
  items: ExtractedImportItem[];
  rawText: string;
}

export interface BatchImportPayload {
  watchlist: WatchlistItem[];
  transactions: Transaction[];
}
