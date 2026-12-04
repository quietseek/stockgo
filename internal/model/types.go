package model

// Market identifies the trading venue for a security.
type Market string

const (
	MarketCN   Market = "CN"
	MarketHK   Market = "HK"
	MarketUS   Market = "US"
	MarketFund Market = "FUND"
)

// AssetType distinguishes equities, ETFs, indices, and mutual funds.
type AssetType string

const (
	AssetStock AssetType = "stock"
	AssetETF   AssetType = "etf"
	AssetFund  AssetType = "fund"
	AssetIndex AssetType = "index"
)

// Currency represents the settlement currency of a market or transaction.
type Currency string

const (
	CurrencyCNY Currency = "CNY"
	CurrencyHKD Currency = "HKD"
	CurrencyUSD Currency = "USD"
)

// PriceLevel represents an AI-suggested or user-marked key price line rendered on K-line charts.
type PriceLevel struct {
	ID        string  `json:"id"`
	Price     float64 `json:"price"`
	Kind      string  `json:"kind"`   // "support" | "resistance" | "stop_loss" | "target"
	Label     string  `json:"label"`
	Source    string  `json:"source"` // "ai" | "user"
	CreatedAt string  `json:"createdAt,omitempty"`
}

// StockThesis stores the user's investment thesis and invalidation criteria for a tracked security.
type StockThesis struct {
	Summary      string `json:"summary"`
	Catalysts    string `json:"catalysts,omitempty"`
	Invalidation string `json:"invalidation,omitempty"`
	UpdatedAt    string `json:"updatedAt,omitempty"`
}

// InvestorProfile describes the user's personal investment style and risk guardrails injected into AI prompts.
type InvestorProfile struct {
	Style              string  `json:"style"`              // "value" | "growth" | "swing" | "dca" | "balanced" | ""
	RiskTolerance      string  `json:"riskTolerance"`      // "conservative" | "moderate" | "aggressive" | ""
	MaxSingleWeightPct float64 `json:"maxSingleWeightPct"` // e.g. 25 means 25% max per single security
	StopLossRule       string  `json:"stopLossRule,omitempty"`
	CustomPrompt       string  `json:"customPrompt,omitempty"`
}

// WatchlistItem represents one tracked security in the user's watchlist.
type WatchlistItem struct {
	Symbol      string       `json:"symbol"`
	Code        string       `json:"code"`
	Name        string       `json:"name"`
	Market      Market       `json:"market"`
	AssetType   AssetType    `json:"assetType"`
	Currency    Currency     `json:"currency"`
	Group       string       `json:"group"`
	Note        string       `json:"note"`
	Order       int          `json:"order"`
	AddedAt     string       `json:"addedAt"`
	Thesis      *StockThesis `json:"thesis,omitempty"`
	PriceLevels []PriceLevel `json:"priceLevels,omitempty"`
}

// TransactionType enumerates supported ledger operations.
type TransactionType string

const (
	TxBuy      TransactionType = "buy"
	TxSell     TransactionType = "sell"
	TxDividend TransactionType = "dividend"
	TxFee      TransactionType = "fee"
)

// Transaction represents a single buy/sell/dividend/fee ledger entry.
type Transaction struct {
	ID         string          `json:"id"`
	Symbol     string          `json:"symbol"`
	Name       string          `json:"name"`
	Market     Market          `json:"market"`
	Type       TransactionType `json:"type"`
	Shares     float64         `json:"shares"`     // Shares bought/sold (or bonus shares for stock dividend)
	Price      float64         `json:"price"`      // Per-share execution price
	Amount     float64         `json:"amount"`     // Cash dividend amount or explicit amount override
	Fee        float64         `json:"fee"`        // Commission + stamp duty + transfer fee
	Currency   Currency        `json:"currency"`   // CNY / HKD / USD
	ExecutedAt string          `json:"executedAt"` // ISO-8601 date or datetime string (YYYY-MM-DDTHH:mm)
	Note       string          `json:"note"`
}

// IndexConfig describes a market index displayed in the top iTab ribbon.
type IndexConfig struct {
	Symbol string `json:"symbol"`
	Name   string `json:"name"`
	Market Market `json:"market"`
}

// FxRates stores exchange rates converting foreign currencies to CNY.
type FxRates struct {
	HKD       float64 `json:"HKD"`
	USD       float64 `json:"USD"`
	UpdatedAt string  `json:"updatedAt"`
	Source    string  `json:"source"`
}

// ProviderKind identifies the protocol used by a configured Provider profile.
type ProviderKind string

const (
	ProviderACP       ProviderKind = "acp"
	ProviderOpenAI    ProviderKind = "openai"
	ProviderAnthropic ProviderKind = "anthropic"
	ProviderGemini    ProviderKind = "gemini"
)

// ProviderProfile represents a named AI provider configuration (local ACP or cloud HTTP API).
type ProviderProfile struct {
	ID   string       `json:"id"`
	Name string       `json:"name"`
	Kind ProviderKind `json:"kind"` // "acp" | "openai" | "anthropic" | "gemini"

	// Cloud HTTP API fields (openai / anthropic / gemini)
	BaseURL           string `json:"baseUrl,omitempty"`
	APIKey            string `json:"apiKey,omitempty"`
	Model             string `json:"model,omitempty"`
	SupportsVision    bool   `json:"supportsVision,omitempty"`
	EnableMarketTools bool   `json:"enableMarketTools,omitempty"`

	// Local ACP fields (kind == "acp")
	AgentPreset          string            `json:"agentPreset,omitempty"`
	Command              string            `json:"command,omitempty"`
	Args                 []string          `json:"args,omitempty"`
	Installed            bool              `json:"installed,omitempty"`
	WorkDir              string            `json:"workDir,omitempty"`
	Env                  map[string]string `json:"env,omitempty"`
	AttachStockMCP       bool              `json:"attachStockMcp,omitempty"`
	StockMCPCommand      string            `json:"stockMcpCommand,omitempty"`
	StockMCPArgs         []string          `json:"stockMcpArgs,omitempty"`
	AutoApproveReadTools bool              `json:"autoApproveReadTools,omitempty"`
}

// ACPConfig holds local ACP agent and optional stock-sdk MCP settings (kept for compatibility).
type ACPConfig struct {
	AgentPreset          string            `json:"agentPreset"` // "opencode" | "claude" | "custom"
	Command              string            `json:"command"`
	Args                 []string          `json:"args"`
	WorkDir              string            `json:"workDir"`
	Env                  map[string]string `json:"env"`
	AttachStockMCP       bool              `json:"attachStockMcp"`
	StockMCPCommand      string            `json:"stockMcpCommand"`
	StockMCPArgs         []string          `json:"stockMcpArgs"`
	AutoApproveReadTools bool              `json:"autoApproveReadTools"`
}

// AppSettings stores user preferences and configuration.
type AppSettings struct {
	Theme              string            `json:"theme"`              // "dark" | "light"
	ColorScheme        string            `json:"colorScheme"`        // "cn" (red up) | "us" (green up)
	RefreshIntervalSec int               `json:"refreshIntervalSec"` // Polling interval in seconds
	HideAmounts        bool              `json:"hideAmounts"`        // Privacy / stealth mode
	AutoCheckUpdate    *bool             `json:"autoCheckUpdate,omitempty"`
	UpdateManifestURL  string            `json:"updateManifestUrl,omitempty"`
	CustomGroups       []string          `json:"customGroups"`
	Indices            []IndexConfig     `json:"indices"`
	FxRates            FxRates           `json:"fxRates"`
	ACP                ACPConfig         `json:"acp"`
	Providers          []ProviderProfile `json:"providers"`
	ActiveProviderID   string            `json:"activeProviderId"`
	VisionProviderID   string            `json:"visionProviderId"`
	InvestorProfile    *InvestorProfile  `json:"investorProfile,omitempty"`
	BriefingSchedule   *BriefingSchedule `json:"briefingSchedule,omitempty"`
	MiniOpacity        float64           `json:"miniOpacity,omitempty"`
	BossKey            string            `json:"bossKey,omitempty"`
}

// BriefingSchedule configures daily morning & market-close AI briefing prompts.
type BriefingSchedule struct {
	Enabled         bool   `json:"enabled"`
	MorningTime     string `json:"morningTime"` // HH:MM, e.g. "09:15"
	CloseTime       string `json:"closeTime"`   // HH:MM, e.g. "15:15"
	LastMorningDate string `json:"lastMorningDate,omitempty"`
	LastCloseDate   string `json:"lastCloseDate,omitempty"`
}

// AlertRule defines a user-configured price, intraday move, cost-line, or portfolio drawdown alert.
type AlertRule struct {
	ID              string  `json:"id"`
	Symbol          string  `json:"symbol"`
	Name            string  `json:"name"`
	Kind            string  `json:"kind"` // "price_above" | "price_below" | "change_up_pct" | "change_down_pct" | "below_cost" | "portfolio_drawdown_pct"
	Threshold       float64 `json:"threshold"`
	Enabled         bool    `json:"enabled"`
	Note            string  `json:"note,omitempty"`
	LastTriggeredAt string  `json:"lastTriggeredAt,omitempty"`
	CreatedAt       string  `json:"createdAt,omitempty"`
}

// InsightBlock persists a single chronological timeline item (thought/text/tool/plan) in an AI insight.
type InsightBlock struct {
	ID         string `json:"id"`
	Kind       string `json:"kind"` // "thought" | "text" | "tool" | "plan"
	Text       string `json:"text,omitempty"`
	ToolCallID string `json:"toolCallId,omitempty"`
	Title      string `json:"title,omitempty"`
	ToolKind   string `json:"toolKind,omitempty"`
	Status     string `json:"status,omitempty"`
	Detail     string `json:"detail,omitempty"`
}

// InsightRecord stores a saved AI insight conversation or report.
type InsightRecord struct {
	ID        string         `json:"id"`
	SessionID string         `json:"sessionId,omitempty"`
	Title     string         `json:"title"`
	Scope     string         `json:"scope"` // "stock" | "portfolio" | "market" | "chat"
	Symbol    string         `json:"symbol"`
	Prompt    string         `json:"prompt"`
	Response  string         `json:"response"`
	Blocks    []InsightBlock `json:"blocks,omitempty"`
	AgentName string         `json:"agentName"`
	CreatedAt string         `json:"createdAt"`
}

// AppState is the complete persisted state of StockGo.
type AppState struct {
	Version      int             `json:"version"`
	Watchlist    []WatchlistItem `json:"watchlist"`
	Transactions []Transaction   `json:"transactions"`
	Settings     AppSettings     `json:"settings"`
	Insights     []InsightRecord `json:"insights"`
	Alerts       []AlertRule     `json:"alerts"`
}

// DetectedAgent describes an ACP-compatible CLI found on the local machine.
type DetectedAgent struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Command     string   `json:"command"`
	Args        []string `json:"args"`
	Path        string   `json:"path"`
	Available   bool     `json:"available"`
	Description string   `json:"description"`
}

// DetectedEnvironment summarizes detected local ACP agents and stock-sdk MCP runtime.
type DetectedEnvironment struct {
	Agents             []DetectedAgent `json:"agents"`
	StockMCPAvailable  bool            `json:"stockMcpAvailable"`
	StockMCPCommand    string          `json:"stockMcpCommand"`
	StockMCPArgs       []string        `json:"stockMcpArgs"`
	DefaultWorkDir     string          `json:"defaultWorkDir"`
}

// ACPStatus describes the live state of the ACP client connection.
type ACPStatus struct {
	Connected      bool   `json:"connected"`
	Busy           bool   `json:"busy"`
	AgentName      string `json:"agentName"`
	AgentVersion   string `json:"agentVersion"`
	Command        string `json:"command"`
	SessionID      string `json:"sessionId"`
	MCPAttached    bool   `json:"mcpAttached"`
	LastError      string `json:"lastError"`
}

// ACPPermissionOption mirrors an ACP permission choice shown to the user.
type ACPPermissionOption struct {
	OptionID string `json:"optionId"`
	Name     string `json:"name"`
	Kind     string `json:"kind"`
}

// ACPEvent is emitted to the frontend over Wails3 events ("acp:event").
type ACPEvent struct {
	Type              string                `json:"type"` // status | agent_chunk | thought_chunk | tool_call | tool_update | plan | permission_request | prompt_done | prompt_error | stderr
	SessionID         string                `json:"sessionId,omitempty"`
	Text              string                `json:"text,omitempty"`
	ToolCallID        string                `json:"toolCallId,omitempty"`
	ToolTitle         string                `json:"toolTitle,omitempty"`
	ToolKind          string                `json:"toolKind,omitempty"`
	ToolStatus        string                `json:"toolStatus,omitempty"`
	ToolDetail        string                `json:"toolDetail,omitempty"`
	StopReason        string                `json:"stopReason,omitempty"`
	Error             string                `json:"error,omitempty"`
	PermissionID      string                `json:"permissionId,omitempty"`
	PermissionOptions []ACPPermissionOption `json:"permissionOptions,omitempty"`
	Status            *ACPStatus            `json:"status,omitempty"`
}

// ProviderModel describes one selectable model returned by a Provider's model list endpoint.
type ProviderModel struct {
	ID          string `json:"id"`
	DisplayName string `json:"displayName,omitempty"`
	OwnedBy     string `json:"ownedBy,omitempty"`
}

// ChatMessage represents a single prior conversation turn passed when resuming a session.
type ChatMessage struct {
	Role    string `json:"role"` // "user" | "assistant"
	Content string `json:"content"`
}

// ProviderStatus describes the live state of the active Provider (local ACP or cloud HTTP API).
type ProviderStatus struct {
	ProviderID   string       `json:"providerId"`
	ProviderName string       `json:"providerName"`
	Kind         ProviderKind `json:"kind"`
	Connected    bool         `json:"connected"`
	Busy         bool         `json:"busy"`
	Model        string       `json:"model"`
	SessionID    string       `json:"sessionId"`
	ToolsEnabled bool         `json:"toolsEnabled"`
	LastError    string       `json:"lastError"`
}

// ProviderEvent is emitted to the frontend over Wails3 events ("provider:event") for all providers.
type ProviderEvent struct {
	Type              string                `json:"type"` // status | agent_chunk | thought_chunk | tool_call | tool_update | plan | permission_request | prompt_done | prompt_error | stderr
	SessionID         string                `json:"sessionId,omitempty"`
	Text              string                `json:"text,omitempty"`
	ToolCallID        string                `json:"toolCallId,omitempty"`
	ToolTitle         string                `json:"toolTitle,omitempty"`
	ToolKind          string                `json:"toolKind,omitempty"`
	ToolStatus        string                `json:"toolStatus,omitempty"`
	ToolDetail        string                `json:"toolDetail,omitempty"`
	StopReason        string                `json:"stopReason,omitempty"`
	Error             string                `json:"error,omitempty"`
	PermissionID      string                `json:"permissionId,omitempty"`
	PermissionOptions []ACPPermissionOption `json:"permissionOptions,omitempty"`
	Status            *ProviderStatus       `json:"status,omitempty"`
}

// WindowState represents the current desktop single-window adaptive & mini-widget state.
type WindowState struct {
	MiniMode         bool    `json:"miniMode"`
	MiniCompact      bool    `json:"miniCompact"`
	MiniOpacity      float64 `json:"miniOpacity"`
	OpacitySupported bool    `json:"opacitySupported"`
	BossHidden       bool    `json:"bossHidden"`
	BossKey          string  `json:"bossKey"`
	AlwaysOnTop      bool    `json:"alwaysOnTop"`
	Maximised        bool    `json:"maximised"`
	Expanded         bool    `json:"expanded"`
	SidebarCollapsed bool    `json:"sidebarCollapsed"`
}

// InspectorOpenPayload carries target symbol, active tab, and optional one-click action
// when opening or focusing the dedicated Stock Detail + AI Insight window.
type InspectorOpenPayload struct {
	Symbol     string `json:"symbol"`
	Tab        string `json:"tab"`        // "detail" | "ai"
	AutoAction string `json:"autoAction"` // "" | "diagnose" | "portfolio" | "market"
	RequestID  string `json:"requestId"`
}

// ProxyResponse is returned by ProxyService.FetchURL.
type ProxyResponse struct {
	Status int    `json:"status"`
	Body   string `json:"body"`
}

// ExtractedImportItem represents one security or transaction recognized from a screenshot.
type ExtractedImportItem struct {
	Name       string    `json:"name"`
	Code       string    `json:"code"`
	Market     Market    `json:"market"`
	AssetType  AssetType `json:"assetType"`
	TxType     string    `json:"txType"` // "buy" | "sell" | "dividend" | "fee" | "watch"
	Shares     float64   `json:"shares"`
	Price      float64   `json:"price"`
	Amount     float64   `json:"amount"`
	Fee        float64   `json:"fee"`
	Currency   Currency  `json:"currency"`
	ExecutedAt string    `json:"executedAt"`
	Note       string    `json:"note"`
}

// ImageImportResult is returned by ACPService.ExtractPortfolioFromImage.
type ImageImportResult struct {
	Kind    string                `json:"kind"` // "holdings" | "transactions" | "watchlist"
	Items   []ExtractedImportItem `json:"items"`
	RawText string                `json:"rawText"`
}

// BatchImportPayload holds watchlist entries and transactions to commit atomically.
type BatchImportPayload struct {
	Watchlist    []WatchlistItem `json:"watchlist"`
	Transactions []Transaction   `json:"transactions"`
}
