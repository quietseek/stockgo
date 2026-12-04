export type Market = 'CN' | 'HK' | 'US' | 'FUND';
export type AssetType = 'stock' | 'etf' | 'fund' | 'index';
export type Currency = 'CNY' | 'HKD' | 'USD';
export type TransactionType = 'buy' | 'sell' | 'dividend' | 'fee';

export type PriceLevelKind = 'support' | 'resistance' | 'stop_loss' | 'target';

export interface PriceLevel {
  id: string;
  price: number;
  kind: PriceLevelKind;
  label: string;
  source: 'ai' | 'user';
  createdAt?: string;
}

export interface StockThesis {
  summary: string;
  catalysts?: string;
  invalidation?: string;
  updatedAt?: string;
}

export type InvestorStyle = '' | 'value' | 'growth' | 'swing' | 'dca' | 'balanced';
export type RiskTolerance = '' | 'conservative' | 'moderate' | 'aggressive';

export interface InvestorProfile {
  style: InvestorStyle;
  riskTolerance: RiskTolerance;
  maxSingleWeightPct: number;
  stopLossRule?: string;
  customPrompt?: string;
}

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
  thesis?: StockThesis;
  priceLevels?: PriceLevel[];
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

export type ProviderKind = 'acp' | 'openai' | 'anthropic' | 'gemini';

export interface ProviderProfile {
  id: string;
  name: string;
  kind: ProviderKind;
  // Cloud HTTP API fields
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  supportsVision?: boolean;
  enableMarketTools?: boolean;
  // Local ACP fields
  agentPreset?: string;
  command?: string;
  args?: string[];
  installed?: boolean;
  workDir?: string;
  env?: Record<string, string | undefined>;
  attachStockMcp?: boolean;
  stockMcpCommand?: string;
  stockMcpArgs?: string[];
  autoApproveReadTools?: boolean;
}

export interface ACPAgentPreset {
  id: string;
  name: string;
  command: string;
  description: string;
}

/** Built-in ACP Agent presets aligned with MarkGo's zero-config single-command pattern. */
export const ACP_AGENT_PRESETS: ACPAgentPreset[] = [
  { id: 'claude', name: 'Claude Code', command: 'npx -y @agentclientprotocol/claude-agent-acp', description: 'Anthropic 的编程 Agent' },
  { id: 'codex', name: 'Codex', command: 'npx -y @agentclientprotocol/codex-acp', description: 'OpenAI 的编程 Agent' },
  { id: 'gemini', name: 'Gemini CLI', command: 'npx -y @google/gemini-cli --acp', description: 'Google 的命令行 Agent' },
  { id: 'opencode', name: 'OpenCode', command: 'npx -y opencode-ai acp', description: '开源的终端编程 Agent' },
  { id: 'qwen', name: 'Qwen Code', command: 'npx -y @qwen-code/qwen-code --acp', description: '通义千问编程 Agent' },
  { id: 'copilot', name: 'GitHub Copilot', command: 'npx -y @github/copilot --acp', description: 'GitHub 的编程 Agent' },
  { id: 'goose', name: 'Goose', command: 'goose acp', description: 'Block 开源的本地 Agent' },
];

export interface AppInfo {
  name: string;
  version: string;
  wails: string;
  go: string;
  platform: string;
  arch: string;
  homepage: string;
  releasesUrl: string;
  installKind: string;
}

export interface UpdateCheck {
  ok: boolean;
  current?: string;
  latest?: string;
  hasUpdate?: boolean;
  url?: string;
  releaseNotes?: string;
  error?: string;
  installable?: boolean;
}

export interface UpdateProgress {
  phase:
    | 'download'
    | 'install'
    | 'permission'
    | 'permission_denied'
    | 'installer_opened'
    | 'installer_failed'
    | string;
  received: number;
  total: number;
}

export interface InstallResult {
  ok: boolean;
  error?: string;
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

export interface BriefingSchedule {
  enabled: boolean;
  morningTime: string;
  closeTime: string;
  lastMorningDate?: string;
  lastCloseDate?: string;
}

export type AlertRuleKind =
  | 'price_above'
  | 'price_below'
  | 'change_up_pct'
  | 'change_down_pct'
  | 'below_cost'
  | 'portfolio_drawdown_pct';

export interface AlertRule {
  id: string;
  symbol: string;
  name: string;
  kind: AlertRuleKind;
  threshold: number;
  enabled: boolean;
  note?: string;
  lastTriggeredAt?: string;
  createdAt?: string;
}

export interface AppSettings {
  theme: 'dark' | 'light';
  colorScheme: 'cn' | 'us';
  refreshIntervalSec: number;
  hideAmounts: boolean;
  autoCheckUpdate?: boolean;
  updateManifestUrl?: string;
  customGroups: string[];
  indices: IndexConfig[];
  fxRates: FxRates;
  acp: ACPConfig;
  providers: ProviderProfile[];
  activeProviderId: string;
  visionProviderId: string;
  investorProfile?: InvestorProfile;
  briefingSchedule?: BriefingSchedule;
  miniOpacity?: number;
  bossKey?: string;
}

export type InsightScope =
  | 'stock'
  | 'portfolio'
  | 'market'
  | 'chat'
  | 'behavior'
  | 'compare'
  | 'screener'
  | 'backtest'
  | 'alert';

export interface InsightRecord {
  id: string;
  sessionId?: string;
  title: string;
  scope: InsightScope;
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
  alerts?: AlertRule[];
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

export interface ProviderModel {
  id: string;
  displayName?: string;
  ownedBy?: string;
}

export interface ProviderStatus {
  providerId: string;
  providerName: string;
  kind: ProviderKind;
  connected: boolean;
  busy: boolean;
  model: string;
  sessionId: string;
  toolsEnabled: boolean;
  lastError: string;
}

export interface ProviderEvent {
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
  status?: ProviderStatus | null;
}

export interface WindowState {
  miniMode: boolean;
  miniCompact?: boolean;
  miniOpacity?: number;
  opacitySupported?: boolean;
  bossHidden?: boolean;
  bossKey?: string;
  alwaysOnTop: boolean;
  maximised: boolean;
  expanded: boolean;
  sidebarCollapsed: boolean;
}

export interface InspectorOpenPayload {
  symbol: string;
  tab: 'detail' | 'ai';
  autoAction: '' | 'diagnose' | 'portfolio' | 'market';
  requestId: string;
}

export type ChartMode = 'timeline' | '5m' | '15m' | '60m' | 'daily' | 'weekly' | 'monthly';
export type AdjustMode = 'qfq' | 'hfq' | '';
export type MarketStatusKind = 'pre_market' | 'open' | 'lunch_break' | 'after_hours' | 'closed';

export interface OrderBookLevel {
  price: number;
  volume: number;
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
  peStatic?: number | null;
  peDynamic?: number | null;
  pb: number | null;
  marketCap: number | null; // 亿元 (or native unit for HK/US)
  circulatingMarketCap?: number | null;
  high52w: number | null;
  low52w: number | null;
  limitUp?: number | null;
  limitDown?: number | null;
  volumeRatio?: number | null;
  amplitude?: number | null;
  avgPrice?: number | null;
  outerVolume?: number | null;
  innerVolume?: number | null;
  bid?: OrderBookLevel[];
  ask?: OrderBookLevel[];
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
  amount?: number | null;
  turnoverRate?: number | null;
  changePercent?: number | null;
  ma5?: number | null;
  ma10?: number | null;
  ma20?: number | null;
  ma60?: number | null;
  bollUpper?: number | null;
  bollMid?: number | null;
  bollLower?: number | null;
  macdDif?: number | null;
  macdDea?: number | null;
  macdBar?: number | null;
  kdjK?: number | null;
  kdjD?: number | null;
  kdjJ?: number | null;
  rsi6?: number | null;
  rsi12?: number | null;
  rsi24?: number | null;
}

export interface StockSignalBadge {
  type: string;
  direction: 'bullish' | 'bearish' | 'neutral';
  date: string;
  close?: number | null;
  description: string;
}

export interface LargeOrderInfo {
  buyLargeRatio: number;
  buySmallRatio: number;
  sellLargeRatio: number;
  sellSmallRatio: number;
}

export interface DailyFundFlowPoint {
  date: string;
  close: number | null;
  changePercent: number | null;
  mainNetInflow: number | null;
  mainNetInflowPercent: number | null;
  superLargeNetInflow: number | null;
  superLargeNetInflowPercent: number | null;
  largeNetInflow: number | null;
  largeNetInflowPercent: number | null;
  mediumNetInflow: number | null;
  mediumNetInflowPercent: number | null;
  smallNetInflow: number | null;
  smallNetInflowPercent: number | null;
}

export interface ChipSnapshot {
  date: string;
  profitRatio: number | null;
  avgCost: number | null;
  cost90Low: number | null;
  cost90High: number | null;
  concentration90: number | null;
  cost70Low: number | null;
  cost70High: number | null;
  concentration70: number | null;
  histogram?: {
    prices: number[];
    ratios: number[];
  };
}

export interface StockAnomalyItem {
  time: string;
  type: string;
  label: string;
  price: number | null;
  changePercent: number | null;
  info: string;
}

export interface DividendRecord {
  reportDate: string;
  dividendDesc: string;
  dividendYield: number | null;
  exDividendDate: string;
  assignProgress: string;
}

export interface FundProfileSummary {
  rate: number | null;
  minSubscription: number | null;
  managers: Array<{ name: string; workTime: string | null; star: number | null }>;
  allocation: {
    date: string;
    stockRatio: number;
    bondRatio: number;
    cashRatio: number;
    otherRatio: number;
    netAsset: number;
  } | null;
  stageReturns: {
    oneMonth: number | null;
    threeMonth: number | null;
    sixMonth: number | null;
    oneYear: number | null;
  };
  topHoldings: Array<{ code: string; marketId: string }>;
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

export interface StockDailyHeatPoint {
  date: string; // YYYY-MM-DD
  close: number;
  changePercent: number;
  amount: number;
  turnoverRate: number | null;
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
  | {
      id: string;
      kind: 'tool';
      toolCallId: string;
      title: string;
      toolKind: string;
      status: string;
      detail?: string;
    };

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

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface InsightSessionSummary {
  sessionId: string;
  title: string;
  scope: InsightScope;
  symbol: string;
  turnCount: number;
  agentName: string;
  createdAt: string;
  updatedAt: string;
  records: InsightRecord[];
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
