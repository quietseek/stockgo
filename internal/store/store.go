package store

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/wailsapp/wails/v3/pkg/application"

	"stockgo/internal/acpclient"
	"stockgo/internal/model"
)

const currentStateVersion = 3

// EventNameStateUpdated is broadcast to all windows whenever persisted state changes.
const EventNameStateUpdated = "state:updated"

// PortfolioService provides thread-safe persisted state management for Wails3.
type PortfolioService struct {
	mu       sync.RWMutex
	app      *application.App
	filePath string
	box      SecretBox
	state    model.AppState
}

// BindApp attaches the Wails3 application for cross-window state sync events.
func (s *PortfolioService) BindApp(app *application.App) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.app = app
}

// NewPortfolioService creates or loads the local StockGo state store.
func NewPortfolioService(customPath string) (*PortfolioService, error) {
	var box SecretBox
	path := customPath
	if path == "" {
		cfgDir, err := os.UserConfigDir()
		if err != nil {
			cfgDir = "."
		}
		path = filepath.Join(cfgDir, "StockGo", "state.json")
		box = NewKeyringBox("StockGo")
	} else {
		box = PlainBox()
	}
	return NewPortfolioServiceWithBox(path, box)
}

// NewPortfolioServiceWithBox creates a PortfolioService with an explicit SecretBox.
func NewPortfolioServiceWithBox(path string, box SecretBox) (*PortfolioService, error) {
	if box == nil {
		box = PlainBox()
	}
	svc := &PortfolioService{
		filePath: path,
		box:      box,
		state:    defaultState(),
	}

	if err := svc.load(); err != nil {
		return nil, err
	}
	return svc, nil
}

func defaultState() model.AppState {
	now := time.Now().Format(time.RFC3339)
	acpCfg := acpclient.DefaultACPConfig()

	return model.AppState{
		Version: currentStateVersion,
		Watchlist: []model.WatchlistItem{
			{
				Symbol:    "sh600519",
				Code:      "600519",
				Name:      "贵州茅台",
				Market:    model.MarketCN,
				AssetType: model.AssetStock,
				Currency:  model.CurrencyCNY,
				Group:     "核心白马",
				Order:     0,
				AddedAt:   now,
			},
			{
				Symbol:    "sz300750",
				Code:      "300750",
				Name:      "宁德时代",
				Market:    model.MarketCN,
				AssetType: model.AssetStock,
				Currency:  model.CurrencyCNY,
				Group:     "科技成长",
				Order:     1,
				AddedAt:   now,
			},
			{
				Symbol:    "sh510300",
				Code:      "510300",
				Name:      "沪深300ETF",
				Market:    model.MarketCN,
				AssetType: model.AssetETF,
				Currency:  model.CurrencyCNY,
				Group:     "指数定投",
				Order:     2,
				AddedAt:   now,
			},
			{
				Symbol:    "hk00700",
				Code:      "00700",
				Name:      "腾讯控股",
				Market:    model.MarketHK,
				AssetType: model.AssetStock,
				Currency:  model.CurrencyHKD,
				Group:     "科技成长",
				Order:     3,
				AddedAt:   now,
			},
			{
				Symbol:    "usNVDA",
				Code:      "NVDA",
				Name:      "英伟达",
				Market:    model.MarketUS,
				AssetType: model.AssetStock,
				Currency:  model.CurrencyUSD,
				Group:     "科技成长",
				Order:     4,
				AddedAt:   now,
			},
			{
				Symbol:    "110011",
				Code:      "110011",
				Name:      "易方达中小盘混合",
				Market:    model.MarketFund,
				AssetType: model.AssetFund,
				Currency:  model.CurrencyCNY,
				Group:     "指数定投",
				Order:     5,
				AddedAt:   now,
			},
		},
		Transactions: []model.Transaction{},
		Settings: model.AppSettings{
			Theme:              "dark",
			ColorScheme:        "cn",
			RefreshIntervalSec: 10,
			HideAmounts:        false,
			CustomGroups:       []string{"核心白马", "科技成长", "指数定投"},
			Indices: []model.IndexConfig{
				{Symbol: "sh000001", Name: "上证指数", Market: model.MarketCN},
				{Symbol: "sz399001", Name: "深证成指", Market: model.MarketCN},
				{Symbol: "sz399006", Name: "创业板指", Market: model.MarketCN},
				{Symbol: "hkHSI", Name: "恒生指数", Market: model.MarketHK},
				{Symbol: "usIXIC", Name: "纳斯达克", Market: model.MarketUS},
				{Symbol: "usINX", Name: "标普500", Market: model.MarketUS},
			},
			FxRates: model.FxRates{
				HKD:       0.925,
				USD:       7.23,
				UpdatedAt: now,
				Source:    "default",
			},
			ACP: acpCfg,
			Providers: []model.ProviderProfile{
				defaultACPProviderProfile(acpCfg),
			},
			ActiveProviderID: "acp-default",
			VisionProviderID: "",
		},
		Insights: []model.InsightRecord{},
	}
}

func defaultACPProviderProfile(cfg model.ACPConfig) model.ProviderProfile {
	name := "本地 ACP"
	switch strings.ToLower(strings.TrimSpace(cfg.AgentPreset)) {
	case "codex":
		name = "Codex ACP"
	case "claude":
		name = "Claude ACP"
	case "opencode":
		name = "OpenCode ACP"
	case "gemini":
		name = "Gemini CLI"
	}
	args := cfg.Args
	if args == nil {
		args = []string{}
	}
	mcpArgs := cfg.StockMCPArgs
	if mcpArgs == nil {
		mcpArgs = []string{}
	}
	env := cfg.Env
	if env == nil {
		env = map[string]string{}
	}
	return model.ProviderProfile{
		ID:                   "acp-default",
		Name:                 name,
		Kind:                 model.ProviderACP,
		SupportsVision:       true,
		EnableMarketTools:    cfg.AttachStockMCP,
		AgentPreset:          cfg.AgentPreset,
		Command:              cfg.Command,
		Args:                 args,
		WorkDir:              cfg.WorkDir,
		Env:                  env,
		AttachStockMCP:       cfg.AttachStockMCP,
		StockMCPCommand:      cfg.StockMCPCommand,
		StockMCPArgs:         mcpArgs,
		AutoApproveReadTools: cfg.AutoApproveReadTools,
	}
}

func (s *PortfolioService) load() error {
	data, err := os.ReadFile(s.filePath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return s.saveLocked()
		}
		return fmt.Errorf("read state file: %w", err)
	}

	var loaded model.AppState
	if err := json.Unmarshal(data, &loaded); err != nil {
		// Keep a backup of the corrupt file and reset to defaults cleanly.
		_ = os.WriteFile(s.filePath+".bak", data, 0o600)
		s.state = defaultState()
		return s.saveLocked()
	}

	prevTxLen := len(loaded.Transactions)
	needsSave := loaded.Version < currentStateVersion
	loaded = openStateSecrets(loaded, s.box)
	s.state = normalizeState(loaded)
	if needsSave || len(s.state.Transactions) != prevTxLen {
		return s.saveLocked()
	}
	return nil
}

func normalizeState(st model.AppState) model.AppState {
	def := defaultState()
	prevVersion := st.Version
	st.Version = currentStateVersion
	if st.Watchlist == nil {
		st.Watchlist = []model.WatchlistItem{}
	}
	if st.Transactions == nil {
		st.Transactions = []model.Transaction{}
	}
	if st.Insights == nil {
		st.Insights = []model.InsightRecord{}
	}
	if st.Settings.Theme == "" {
		st.Settings.Theme = def.Settings.Theme
	}
	if st.Settings.ColorScheme == "" {
		st.Settings.ColorScheme = def.Settings.ColorScheme
	}
	if st.Settings.RefreshIntervalSec <= 0 {
		st.Settings.RefreshIntervalSec = def.Settings.RefreshIntervalSec
	}
	if len(st.Settings.Indices) == 0 {
		st.Settings.Indices = def.Settings.Indices
	}
	if st.Settings.CustomGroups == nil {
		st.Settings.CustomGroups = def.Settings.CustomGroups
	}
	if st.Settings.FxRates.HKD <= 0 {
		st.Settings.FxRates.HKD = def.Settings.FxRates.HKD
	}
	if st.Settings.FxRates.USD <= 0 {
		st.Settings.FxRates.USD = def.Settings.FxRates.USD
	}
	// Migrate v1 broken bare codex-acp/claude-code-acp or default bin/repo cwd to stock-go-acp.
	if prevVersion < 2 || st.Settings.ACP.Command == "" || st.Settings.ACP.Command == "codex-acp" || st.Settings.ACP.Command == "claude-code-acp" {
		st.Settings.ACP = def.Settings.ACP
	}
	if strings.TrimSpace(st.Settings.ACP.WorkDir) == "" {
		st.Settings.ACP.WorkDir = acpclient.DefaultWorkspaceDir()
	}
	if st.Settings.ACP.Env == nil {
		st.Settings.ACP.Env = map[string]string{}
	}
	if st.Settings.ACP.Args == nil {
		st.Settings.ACP.Args = []string{}
	}
	if st.Settings.ACP.StockMCPArgs == nil {
		st.Settings.ACP.StockMCPArgs = []string{}
	}
	// Migrate or normalize Provider profiles (v3+)
	if len(st.Settings.Providers) == 0 {
		st.Settings.Providers = []model.ProviderProfile{
			defaultACPProviderProfile(st.Settings.ACP),
		}
	}
	seenIDs := make(map[string]bool, len(st.Settings.Providers))
	for i := range st.Settings.Providers {
		p := &st.Settings.Providers[i]
		if strings.TrimSpace(p.ID) == "" {
			p.ID = uuid.NewString()
		}
		if seenIDs[p.ID] {
			p.ID = uuid.NewString()
		}
		seenIDs[p.ID] = true
		if p.Kind == "" {
			p.Kind = model.ProviderOpenAI
		}
		if strings.TrimSpace(p.Name) == "" {
			p.Name = string(p.Kind)
		}
		if p.Kind == model.ProviderACP {
			if strings.TrimSpace(p.WorkDir) == "" {
				p.WorkDir = acpclient.DefaultWorkspaceDir()
			}
			if p.Args == nil {
				p.Args = []string{}
			}
			if p.StockMCPArgs == nil {
				p.StockMCPArgs = []string{}
			}
			if p.Env == nil {
				p.Env = map[string]string{}
			}
		}
	}
	if !seenIDs[st.Settings.ActiveProviderID] {
		st.Settings.ActiveProviderID = st.Settings.Providers[0].ID
	}
	if st.Settings.VisionProviderID != "" && !seenIDs[st.Settings.VisionProviderID] {
		st.Settings.VisionProviderID = ""
	}
	// Keep legacy ACP config mirrored from active ACP profile if present.
	for _, p := range st.Settings.Providers {
		if p.ID == st.Settings.ActiveProviderID && p.Kind == model.ProviderACP {
			st.Settings.ACP = model.ACPConfig{
				AgentPreset:          p.AgentPreset,
				Command:              p.Command,
				Args:                 p.Args,
				WorkDir:              p.WorkDir,
				Env:                  p.Env,
				AttachStockMCP:       p.AttachStockMCP,
				StockMCPCommand:      p.StockMCPCommand,
				StockMCPArgs:         p.StockMCPArgs,
				AutoApproveReadTools: p.AutoApproveReadTools,
			}
			break
		}
	}
	// Prune orphaned transactions whose symbols are no longer in the watchlist.
	if len(st.Transactions) > 0 {
		watchSet := make(map[string]struct{}, len(st.Watchlist))
		for _, w := range st.Watchlist {
			watchSet[strings.ToLower(w.Symbol)] = struct{}{}
		}
		keptTx := make([]model.Transaction, 0, len(st.Transactions))
		for _, tx := range st.Transactions {
			if _, ok := watchSet[strings.ToLower(tx.Symbol)]; ok {
				keptTx = append(keptTx, tx)
			}
		}
		st.Transactions = keptTx
	}

	return st
}

func (s *PortfolioService) saveLocked() error {
	dir := filepath.Dir(s.filePath)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("create state dir: %w", err)
	}

	sealed := sealStateSecrets(s.state, s.box)
	payload, err := json.MarshalIndent(sealed, "", "  ")
	if err != nil {
		return fmt.Errorf("marshal state: %w", err)
	}

	tmpPath := s.filePath + ".tmp"
	if err := os.WriteFile(tmpPath, payload, 0o600); err != nil {
		return fmt.Errorf("write temp state: %w", err)
	}
	if err := os.Rename(tmpPath, s.filePath); err != nil {
		// Fallback for Windows rename edge cases when target is held briefly.
		if writeErr := os.WriteFile(s.filePath, payload, 0o600); writeErr != nil {
			return fmt.Errorf("commit state file: %w", writeErr)
		}
		_ = os.Remove(tmpPath)
	}
	if s.app != nil {
		s.app.Event.Emit(EventNameStateUpdated, s.state)
	}
	return nil
}

// GetAppState returns a full snapshot of the persisted application state.
func (s *PortfolioService) GetAppState() model.AppState {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.state
}

// GetStateFilePath returns the absolute path of the persisted state JSON file.
func (s *PortfolioService) GetStateFilePath() string {
	return s.filePath
}

// AddWatchlistItem adds or updates a watchlist entry by symbol.
func (s *PortfolioService) AddWatchlistItem(item model.WatchlistItem) (model.AppState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	symbol := strings.TrimSpace(item.Symbol)
	if symbol == "" {
		return s.state, errors.New("股票代码不能为空")
	}
	item.Symbol = symbol
	if item.AddedAt == "" {
		item.AddedAt = time.Now().Format(time.RFC3339)
	}
	if item.Currency == "" {
		item.Currency = defaultCurrencyForMarket(item.Market)
	}

	for i, existing := range s.state.Watchlist {
		if strings.EqualFold(existing.Symbol, item.Symbol) {
			item.Order = existing.Order
			item.AddedAt = existing.AddedAt
			s.state.Watchlist[i] = item
			return s.state, s.saveLocked()
		}
	}

	item.Order = len(s.state.Watchlist)
	s.state.Watchlist = append(s.state.Watchlist, item)
	s.ensureGroupLocked(item.Group)
	return s.state, s.saveLocked()
}

// UpdateWatchlistItem updates group, name, note, or metadata for an existing item.
func (s *PortfolioService) UpdateWatchlistItem(item model.WatchlistItem) (model.AppState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	for i, existing := range s.state.Watchlist {
		if strings.EqualFold(existing.Symbol, item.Symbol) {
			item.Order = existing.Order
			if item.AddedAt == "" {
				item.AddedAt = existing.AddedAt
			}
			s.state.Watchlist[i] = item
			s.ensureGroupLocked(item.Group)
			return s.state, s.saveLocked()
		}
	}
	return s.state, fmt.Errorf("未找到自选股: %s", item.Symbol)
}

// RemoveWatchlistItem removes a symbol from the watchlist along with its associated transactions
// so portfolio summary totals always stay in sync with the active watchlist.
func (s *PortfolioService) RemoveWatchlistItem(symbol string) (model.AppState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	filtered := make([]model.WatchlistItem, 0, len(s.state.Watchlist))
	for _, item := range s.state.Watchlist {
		if !strings.EqualFold(item.Symbol, symbol) {
			item.Order = len(filtered)
			filtered = append(filtered, item)
		}
	}
	s.state.Watchlist = filtered

	filteredTx := make([]model.Transaction, 0, len(s.state.Transactions))
	for _, tx := range s.state.Transactions {
		if !strings.EqualFold(tx.Symbol, symbol) {
			filteredTx = append(filteredTx, tx)
		}
	}
	s.state.Transactions = filteredTx

	return s.state, s.saveLocked()
}

// ReorderWatchlist updates display order according to the provided symbol sequence.
func (s *PortfolioService) ReorderWatchlist(symbols []string) (model.AppState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	orderMap := make(map[string]int, len(symbols))
	for idx, sym := range symbols {
		orderMap[strings.ToLower(sym)] = idx
	}
	sort.SliceStable(s.state.Watchlist, func(i, j int) bool {
		oi, okI := orderMap[strings.ToLower(s.state.Watchlist[i].Symbol)]
		oj, okJ := orderMap[strings.ToLower(s.state.Watchlist[j].Symbol)]
		if !okI {
			oi = len(symbols) + i
		}
		if !okJ {
			oj = len(symbols) + j
		}
		return oi < oj
	})
	for i := range s.state.Watchlist {
		s.state.Watchlist[i].Order = i
	}
	return s.state, s.saveLocked()
}

// AddTransaction appends a transaction record to the ledger and auto-adds the symbol to the watchlist if absent.
func (s *PortfolioService) AddTransaction(tx model.Transaction) (model.AppState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if strings.TrimSpace(tx.Symbol) == "" {
		return s.state, errors.New("交易流水必须指定标的代码")
	}
	if tx.ID == "" {
		tx.ID = uuid.NewString()
	}
	if tx.ExecutedAt == "" {
		tx.ExecutedAt = time.Now().Format("2006-01-02T15:04")
	}
	if tx.Currency == "" {
		tx.Currency = defaultCurrencyForMarket(tx.Market)
	}

	s.state.Transactions = append(s.state.Transactions, tx)
	sortTransactions(s.state.Transactions)

	// Ensure the traded symbol exists in the watchlist so the user can immediately track it.
	found := false
	for _, w := range s.state.Watchlist {
		if strings.EqualFold(w.Symbol, tx.Symbol) {
			found = true
			break
		}
	}
	if !found {
		s.state.Watchlist = append(s.state.Watchlist, model.WatchlistItem{
			Symbol:    tx.Symbol,
			Code:      stripMarketPrefix(tx.Symbol),
			Name:      tx.Name,
			Market:    tx.Market,
			AssetType: guessAssetType(tx.Market),
			Currency:  tx.Currency,
			Group:     "默认自选",
			Order:     len(s.state.Watchlist),
			AddedAt:   time.Now().Format(time.RFC3339),
		})
	}

	return s.state, s.saveLocked()
}

// UpdateTransaction updates an existing transaction by ID.
func (s *PortfolioService) UpdateTransaction(tx model.Transaction) (model.AppState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	for i, existing := range s.state.Transactions {
		if existing.ID == tx.ID {
			if tx.Currency == "" {
				tx.Currency = defaultCurrencyForMarket(tx.Market)
			}
			s.state.Transactions[i] = tx
			sortTransactions(s.state.Transactions)
			return s.state, s.saveLocked()
		}
	}
	return s.state, fmt.Errorf("未找到交易记录: %s", tx.ID)
}

// DeleteTransaction removes a transaction by ID.
func (s *PortfolioService) DeleteTransaction(id string) (model.AppState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	filtered := make([]model.Transaction, 0, len(s.state.Transactions))
	for _, tx := range s.state.Transactions {
		if tx.ID != id {
			filtered = append(filtered, tx)
		}
	}
	s.state.Transactions = filtered
	return s.state, s.saveLocked()
}

// LoadDemoTransactions populates realistic sample trades (buy/sell/dividend/fee) for previewing ledger metrics.
func (s *PortfolioService) LoadDemoTransactions() (model.AppState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	demos := []model.Transaction{
		{
			ID:         uuid.NewString(),
			Symbol:     "sh600519",
			Name:       "贵州茅台",
			Market:     model.MarketCN,
			Type:       model.TxBuy,
			Shares:     100,
			Price:      1480.0,
			Fee:        28.5,
			Currency:   model.CurrencyCNY,
			ExecutedAt: "2026-06-18T10:15",
			Note:       "回踩年线建仓",
		},
		{
			ID:         uuid.NewString(),
			Symbol:     "sh600519",
			Name:       "贵州茅台",
			Market:     model.MarketCN,
			Type:       model.TxDividend,
			Shares:     0,
			Price:      0,
			Amount:     2388.0,
			Fee:        0,
			Currency:   model.CurrencyCNY,
			ExecutedAt: "2026-08-20T09:30",
			Note:       "年度现金分红",
		},
		{
			ID:         uuid.NewString(),
			Symbol:     "sz300750",
			Name:       "宁德时代",
			Market:     model.MarketCN,
			Type:       model.TxBuy,
			Shares:     400,
			Price:      215.5,
			Fee:        19.2,
			Currency:   model.CurrencyCNY,
			ExecutedAt: "2026-07-04T14:20",
			Note:       "中报业绩预期买入",
		},
		{
			ID:         uuid.NewString(),
			Symbol:     "sz300750",
			Name:       "宁德时代",
			Market:     model.MarketCN,
			Type:       model.TxSell,
			Shares:     100,
			Price:      252.0,
			Fee:        31.8,
			Currency:   model.CurrencyCNY,
			ExecutedAt: "2026-09-12T10:45",
			Note:       "波段止盈 1/4 仓位",
		},
		{
			ID:         uuid.NewString(),
			Symbol:     "sh510300",
			Name:       "沪深300ETF",
			Market:     model.MarketCN,
			Type:       model.TxBuy,
			Shares:     10000,
			Price:      3.82,
			Fee:        5.0,
			Currency:   model.CurrencyCNY,
			ExecutedAt: "2026-05-15T14:50",
			Note:       "指数底仓配置",
		},
		{
			ID:         uuid.NewString(),
			Symbol:     "hk00700",
			Name:       "腾讯控股",
			Market:     model.MarketHK,
			Type:       model.TxBuy,
			Shares:     200,
			Price:      388.0,
			Fee:        95.0,
			Currency:   model.CurrencyHKD,
			ExecutedAt: "2026-07-22T11:05",
			Note:       "港股核心科技配置",
		},
		{
			ID:         uuid.NewString(),
			Symbol:     "usNVDA",
			Name:       "英伟达",
			Market:     model.MarketUS,
			Type:       model.TxBuy,
			Shares:     80,
			Price:      118.5,
			Fee:        4.5,
			Currency:   model.CurrencyUSD,
			ExecutedAt: "2026-08-05T21:45",
			Note:       "AI 算力主线建仓",
		},
	}

	s.state.Transactions = append(s.state.Transactions, demos...)
	sortTransactions(s.state.Transactions)
	return s.state, s.saveLocked()
}

// ClearTransactions removes all ledger records.
func (s *PortfolioService) ClearTransactions() (model.AppState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.state.Transactions = []model.Transaction{}
	return s.state, s.saveLocked()
}

// BatchImport atomically merges imported watchlist items and appends transactions (e.g. from AI screenshot OCR).
func (s *PortfolioService) BatchImport(payload model.BatchImportPayload) (model.AppState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	now := time.Now().Format(time.RFC3339)
	nowTx := time.Now().Format("2006-01-02T15:04")

	for _, item := range payload.Watchlist {
		sym := strings.TrimSpace(item.Symbol)
		if sym == "" {
			continue
		}
		item.Symbol = sym
		if item.AddedAt == "" {
			item.AddedAt = now
		}
		if item.Currency == "" {
			item.Currency = defaultCurrencyForMarket(item.Market)
		}
		if item.Code == "" {
			item.Code = stripMarketPrefix(sym)
		}

		exists := false
		for i, existing := range s.state.Watchlist {
			if strings.EqualFold(existing.Symbol, sym) {
				exists = true
				if existing.Name == "" && item.Name != "" {
					s.state.Watchlist[i].Name = item.Name
				}
				break
			}
		}
		if !exists {
			item.Order = len(s.state.Watchlist)
			s.state.Watchlist = append(s.state.Watchlist, item)
			s.ensureGroupLocked(item.Group)
		}
	}

	for _, tx := range payload.Transactions {
		sym := strings.TrimSpace(tx.Symbol)
		if sym == "" {
			continue
		}
		tx.Symbol = sym
		if tx.ID == "" {
			tx.ID = uuid.NewString()
		}
		if tx.ExecutedAt == "" {
			tx.ExecutedAt = nowTx
		}
		if tx.Currency == "" {
			tx.Currency = defaultCurrencyForMarket(tx.Market)
		}
		s.state.Transactions = append(s.state.Transactions, tx)
	}

	sortTransactions(s.state.Transactions)
	return s.state, s.saveLocked()
}

// SaveSettings persists updated application settings.
func (s *PortfolioService) SaveSettings(settings model.AppSettings) (model.AppState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.state.Settings = settings
	s.state = normalizeState(s.state)
	return s.state, s.saveLocked()
}

// SaveInsight saves an AI insight record (most recent first, capped at 100 entries).
func (s *PortfolioService) SaveInsight(record model.InsightRecord) (model.AppState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if record.ID == "" {
		record.ID = uuid.NewString()
	}
	if record.CreatedAt == "" {
		record.CreatedAt = time.Now().Format(time.RFC3339)
	}

	updated := make([]model.InsightRecord, 0, len(s.state.Insights)+1)
	updated = append(updated, record)
	for _, existing := range s.state.Insights {
		if existing.ID != record.ID {
			updated = append(updated, existing)
		}
	}
	if len(updated) > 100 {
		updated = updated[:100]
	}
	s.state.Insights = updated
	return s.state, s.saveLocked()
}

// DeleteInsight deletes a saved AI insight record by ID.
func (s *PortfolioService) DeleteInsight(id string) (model.AppState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	filtered := make([]model.InsightRecord, 0, len(s.state.Insights))
	for _, r := range s.state.Insights {
		if r.ID != id {
			filtered = append(filtered, r)
		}
	}
	s.state.Insights = filtered
	return s.state, s.saveLocked()
}

// ExportStateJSON exports the persisted state as formatted JSON for backup (API keys stripped).
func (s *PortfolioService) ExportStateJSON() (string, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	sanitized := sanitizeStateForExport(s.state)
	b, err := json.MarshalIndent(sanitized, "", "  ")
	if err != nil {
		return "", err
	}
	return string(b), nil
}

// ImportStateJSON restores application state from a JSON backup string,
// preserving existing local API keys when the backup contains empty keys.
func (s *PortfolioService) ImportStateJSON(raw string) (model.AppState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	var imported model.AppState
	if err := json.Unmarshal([]byte(raw), &imported); err != nil {
		return s.state, fmt.Errorf("JSON 格式无效: %w", err)
	}
	existingKeys := make(map[string]string, len(s.state.Settings.Providers))
	for _, p := range s.state.Settings.Providers {
		if p.ID != "" && p.APIKey != "" {
			existingKeys[p.ID] = p.APIKey
		}
	}
	for i := range imported.Settings.Providers {
		p := &imported.Settings.Providers[i]
		if p.APIKey == "" {
			if k, ok := existingKeys[p.ID]; ok {
				p.APIKey = k
			}
		}
	}
	s.state = normalizeState(imported)
	return s.state, s.saveLocked()
}

func cloneProviders(src []model.ProviderProfile) []model.ProviderProfile {
	if src == nil {
		return nil
	}
	out := make([]model.ProviderProfile, len(src))
	for i, p := range src {
		cp := p
		if p.Args != nil {
			cp.Args = append([]string(nil), p.Args...)
		}
		if p.StockMCPArgs != nil {
			cp.StockMCPArgs = append([]string(nil), p.StockMCPArgs...)
		}
		if p.Env != nil {
			cp.Env = make(map[string]string, len(p.Env))
			for k, v := range p.Env {
				cp.Env[k] = v
			}
		}
		out[i] = cp
	}
	return out
}

func sealStateSecrets(st model.AppState, box SecretBox) model.AppState {
	if box == nil {
		return st
	}
	cp := st
	cp.Settings.Providers = cloneProviders(st.Settings.Providers)
	for i := range cp.Settings.Providers {
		if cp.Settings.Providers[i].APIKey != "" {
			cp.Settings.Providers[i].APIKey = box.Seal(cp.Settings.Providers[i].APIKey)
		}
	}
	return cp
}

func openStateSecrets(st model.AppState, box SecretBox) model.AppState {
	if box == nil {
		return st
	}
	cp := st
	cp.Settings.Providers = cloneProviders(st.Settings.Providers)
	for i := range cp.Settings.Providers {
		if cp.Settings.Providers[i].APIKey != "" {
			cp.Settings.Providers[i].APIKey = box.Open(cp.Settings.Providers[i].APIKey)
		}
	}
	return cp
}

func sanitizeStateForExport(st model.AppState) model.AppState {
	cp := st
	cp.Settings.Providers = cloneProviders(st.Settings.Providers)
	for i := range cp.Settings.Providers {
		cp.Settings.Providers[i].APIKey = ""
		for k := range cp.Settings.Providers[i].Env {
			up := strings.ToUpper(k)
			if strings.Contains(up, "KEY") || strings.Contains(up, "TOKEN") || strings.Contains(up, "SECRET") {
				delete(cp.Settings.Providers[i].Env, k)
			}
		}
	}
	if cp.Settings.ACP.Env != nil {
		envCopy := make(map[string]string, len(cp.Settings.ACP.Env))
		for k, v := range cp.Settings.ACP.Env {
			up := strings.ToUpper(k)
			if strings.Contains(up, "KEY") || strings.Contains(up, "TOKEN") || strings.Contains(up, "SECRET") {
				continue
			}
			envCopy[k] = v
		}
		cp.Settings.ACP.Env = envCopy
	}
	return cp
}

func (s *PortfolioService) ensureGroupLocked(group string) {
	g := strings.TrimSpace(group)
	if g == "" || g == "默认自选" {
		return
	}
	for _, existing := range s.state.Settings.CustomGroups {
		if existing == g {
			return
		}
	}
	s.state.Settings.CustomGroups = append(s.state.Settings.CustomGroups, g)
}

func sortTransactions(txs []model.Transaction) {
	sort.SliceStable(txs, func(i, j int) bool {
		return txs[i].ExecutedAt < txs[j].ExecutedAt
	})
}

func defaultCurrencyForMarket(m model.Market) model.Currency {
	switch m {
	case model.MarketHK:
		return model.CurrencyHKD
	case model.MarketUS:
		return model.CurrencyUSD
	default:
		return model.CurrencyCNY
	}
}

func guessAssetType(m model.Market) model.AssetType {
	if m == model.MarketFund {
		return model.AssetFund
	}
	return model.AssetStock
}

func stripMarketPrefix(symbol string) string {
	lower := strings.ToLower(symbol)
	for _, prefix := range []string{"sh", "sz", "bj", "hk", "us"} {
		if strings.HasPrefix(lower, prefix) && len(symbol) > len(prefix) {
			return symbol[len(prefix):]
		}
	}
	return symbol
}
