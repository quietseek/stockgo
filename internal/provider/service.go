package provider

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/wailsapp/wails/v3/pkg/application"

	"stockgo/internal/acpclient"
	"stockgo/internal/model"
)

// EventNameProvider is the unified Wails3 event channel for all Provider streaming events.
const EventNameProvider = "provider:event"

const defaultMarketSystemPrompt = `你是 StockGo 内置的跨市场（A股 / 港股 / 美股 / ETF / 公募基金）投研与收益复盘助手。
回答请保持精炼、结构化（中文 Markdown），重点给出趋势判断、关键价位、仓位风控与风险提示。
严禁编造实时价格或财务数据；若当前支持行情工具，可按需调用工具核验最新报价、K 线、资金流向、财务摘要、公告快讯、行业/概念板块排行或基金重仓股。
若上下文中包含用户的「个人投资风格画像」或「买入逻辑档案」，务必严格结合其仓位红线、风险偏好与既定纪律给出个性化建议。
当且仅当用户明确要求「加入自选」「记一笔交易流水」或「创建价格/涨跌幅/成本线/回撤提醒」时，可在回答末尾附带一个 ` + "```stockgo-actions" + ` JSON 数组代码块供用户确认执行（不会自动修改账本）：
- 加自选: {"type":"add_watchlist","symbol":"usNVDA","name":"英伟达","market":"US","group":"科技"}
- 记流水: {"type":"record_transaction","symbol":"sh600519","name":"贵州茅台","market":"CN","txType":"buy","shares":100,"price":1500,"fee":15,"executedAt":"2026-12-04T10:30","note":"分批建仓"}
- 设预警: {"type":"create_alert","symbol":"sh600519","name":"贵州茅台","kind":"price_below","threshold":1450,"note":"跌破关键支撑提醒"}
（kind 可选 price_above / price_below / change_up_pct / change_down_pct / below_cost / portfolio_drawdown_pct）。`

// ProviderService unifies local ACP agents (desktop) and cloud HTTP APIs (desktop + mobile)
// behind a single streaming interface.
type ProviderService struct {
	mu          sync.Mutex
	app         *application.App
	acp         *acpclient.ACPService
	active      model.ProviderProfile
	status      model.ProviderStatus
	httpHistory []chatMsg
	httpCancel  context.CancelFunc
}

// NewProviderService constructs a ProviderService wrapping an ACPService.
func NewProviderService(acpSvc *acpclient.ACPService) *ProviderService {
	if acpSvc == nil {
		acpSvc = acpclient.NewACPService()
	}
	ps := &ProviderService{
		acp: acpSvc,
	}
	acpSvc.SetEventSink(ps.forwardACPEvent)
	return ps
}

// BindApp attaches the Wails3 application for event delivery.
func (s *ProviderService) BindApp(app *application.App) {
	s.mu.Lock()
	s.app = app
	s.mu.Unlock()
	s.acp.BindApp(app)
}

// Shutdown cleanly stops any active stream or local ACP subprocess.
func (s *ProviderService) Shutdown() {
	s.mu.Lock()
	cancel := s.httpCancel
	s.httpCancel = nil
	s.mu.Unlock()
	if cancel != nil {
		cancel()
	}
	s.acp.Shutdown()
}

// DetectEnvironment scans local ACP CLIs and stock-sdk MCP availability.
func (s *ProviderService) DetectEnvironment() model.DetectedEnvironment {
	return s.acp.DetectEnvironment()
}

// GetStatus returns the live connection and busy state of the active Provider.
func (s *ProviderService) GetStatus() model.ProviderStatus {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.status
}

// SelectProvider switches to and initializes the given Provider profile.
func (s *ProviderService) SelectProvider(profile model.ProviderProfile) (model.ProviderStatus, error) {
	if profile.Kind == "" {
		profile.Kind = model.ProviderOpenAI
	}

	// Cancel any in-flight HTTP request when switching.
	s.mu.Lock()
	if s.httpCancel != nil {
		s.httpCancel()
		s.httpCancel = nil
	}
	s.active = profile
	s.mu.Unlock()

	if profile.Kind == model.ProviderACP {
		acpCfg := profileToACPConfig(profile)
		st, err := s.acp.Connect(acpCfg)
		if err != nil {
			ps := model.ProviderStatus{
				ProviderID:   profile.ID,
				ProviderName: profile.Name,
				Kind:         model.ProviderACP,
				Connected:    false,
				LastError:    err.Error(),
			}
			s.setStatus(ps)
			return ps, err
		}
		ps := acpStatusToProviderStatus(profile, st)
		s.setStatus(ps)
		return ps, nil
	}

	// Cloud HTTP Provider: disconnect any running ACP child process if user switched away?
	// Keep ACP idle or ready; mark HTTP provider ready immediately if configured.
	if strings.TrimSpace(profile.APIKey) == "" && !isLocalBaseURL(profile.BaseURL) {
		ps := model.ProviderStatus{
			ProviderID:   profile.ID,
			ProviderName: profile.Name,
			Kind:         profile.Kind,
			Connected:    false,
			Model:        effectiveModel(profile),
			ToolsEnabled: profile.EnableMarketTools,
			LastError:    "请先在设置中填写 API Key",
		}
		s.setStatus(ps)
		return ps, errors.New(ps.LastError)
	}

	s.mu.Lock()
	s.httpHistory = nil
	sid := "http-" + uuid.NewString()[:8]
	ps := model.ProviderStatus{
		ProviderID:   profile.ID,
		ProviderName: profile.Name,
		Kind:         profile.Kind,
		Connected:    true,
		Model:        effectiveModel(profile),
		SessionID:    sid,
		ToolsEnabled: profile.EnableMarketTools,
	}
	s.status = ps
	s.mu.Unlock()
	s.emitStatus(ps)
	return ps, nil
}

// Disconnect terminates the current Provider connection or resets HTTP session state.
func (s *ProviderService) Disconnect() error {
	s.mu.Lock()
	kind := s.active.Kind
	cancel := s.httpCancel
	s.httpCancel = nil
	s.httpHistory = nil
	profile := s.active
	s.mu.Unlock()

	if cancel != nil {
		cancel()
	}
	if kind == model.ProviderACP {
		_ = s.acp.Disconnect()
	}

	ps := model.ProviderStatus{
		ProviderID:   profile.ID,
		ProviderName: profile.Name,
		Kind:         profile.Kind,
		Connected:    false,
	}
	s.setStatus(ps)
	return nil
}

// NewSession starts a fresh conversation session on the active Provider.
func (s *ProviderService) NewSession() (model.ProviderStatus, error) {
	s.mu.Lock()
	profile := s.active
	s.mu.Unlock()

	if profile.Kind == model.ProviderACP {
		st, err := s.acp.NewSession()
		if err != nil {
			return s.GetStatus(), err
		}
		ps := acpStatusToProviderStatus(profile, st)
		s.setStatus(ps)
		return ps, nil
	}

	s.mu.Lock()
	s.httpHistory = nil
	s.status.SessionID = "http-" + uuid.NewString()[:8]
	s.status.LastError = ""
	ps := s.status
	s.mu.Unlock()
	s.emitStatus(ps)
	return ps, nil
}

// SendPrompt dispatches a user prompt to either the active local ACP agent or a cloud HTTP Provider.
func (s *ProviderService) SendPrompt(profile model.ProviderProfile, prompt string, systemContext string) error {
	prompt = strings.TrimSpace(prompt)
	if prompt == "" {
		return errors.New("消息不能为空")
	}

	if profile.Kind == model.ProviderACP {
		// Ensure ACP is connected if switching or cold.
		s.mu.Lock()
		sameACP := s.active.Kind == model.ProviderACP && s.active.ID == profile.ID && s.status.Connected
		s.active = profile
		s.mu.Unlock()
		if !sameACP {
			if _, err := s.SelectProvider(profile); err != nil {
				return err
			}
		}
		fullPrompt := prompt
		if strings.TrimSpace(systemContext) != "" && !strings.Contains(prompt, systemContext) {
			fullPrompt = systemContext + "\n\n" + prompt
		}
		return s.acp.SendPrompt(fullPrompt)
	}

	if strings.TrimSpace(profile.APIKey) == "" && !isLocalBaseURL(profile.BaseURL) {
		return errors.New("请先在设置中为当前 Provider 填写 API Key")
	}

	s.mu.Lock()
	if s.status.Busy {
		s.mu.Unlock()
		return errors.New("当前已有分析正在进行中")
	}
	if s.active.ID != profile.ID || s.active.Kind != profile.Kind {
		s.httpHistory = nil
		s.status.SessionID = "http-" + uuid.NewString()[:8]
	}
	if s.status.SessionID == "" {
		s.status.SessionID = "http-" + uuid.NewString()[:8]
	}
	s.active = profile
	sessionID := s.status.SessionID
	s.httpHistory = append(s.httpHistory, chatMsg{Role: "user", Content: prompt})
	if len(s.httpHistory) > 20 {
		s.httpHistory = append([]chatMsg(nil), s.httpHistory[len(s.httpHistory)-20:]...)
	}
	historyCopy := append([]chatMsg(nil), s.httpHistory...)

	ctx, cancel := context.WithCancel(context.Background())
	s.httpCancel = cancel
	ps := model.ProviderStatus{
		ProviderID:   profile.ID,
		ProviderName: profile.Name,
		Kind:         profile.Kind,
		Connected:    true,
		Busy:         true,
		Model:        effectiveModel(profile),
		SessionID:    sessionID,
		ToolsEnabled: profile.EnableMarketTools,
	}
	s.status = ps
	s.mu.Unlock()
	s.emitStatus(ps)

	sysPrompt := defaultMarketSystemPrompt
	if strings.TrimSpace(systemContext) != "" {
		sysPrompt = sysPrompt + "\n\n【当前行情与持仓上下文】\n" + strings.TrimSpace(systemContext)
	}

	go func() {
		defer cancel()
		reply, err := streamHTTPChat(ctx, profile, historyCopy, sysPrompt, sessionID, s.emit)

		s.mu.Lock()
		s.httpCancel = nil
		s.status.Busy = false
		if err != nil {
			if errors.Is(ctx.Err(), context.Canceled) {
				s.status.LastError = ""
			} else {
				s.status.LastError = err.Error()
			}
		} else {
			s.status.LastError = ""
			if strings.TrimSpace(reply) != "" {
				s.httpHistory = append(s.httpHistory, chatMsg{Role: "assistant", Content: reply})
			}
		}
		finalStatus := s.status
		s.mu.Unlock()

		s.emitStatus(finalStatus)
		if err != nil {
			if errors.Is(ctx.Err(), context.Canceled) {
				s.emit(model.ProviderEvent{Type: "prompt_done", SessionID: sessionID, StopReason: "cancelled"})
			} else {
				s.emit(model.ProviderEvent{Type: "prompt_error", SessionID: sessionID, Error: err.Error()})
			}
		} else {
			s.emit(model.ProviderEvent{Type: "prompt_done", SessionID: sessionID, StopReason: "end_turn"})
		}
	}()

	return nil
}

// CancelPrompt cancels the currently running ACP or HTTP streaming turn.
func (s *ProviderService) CancelPrompt() error {
	s.mu.Lock()
	kind := s.active.Kind
	cancel := s.httpCancel
	s.mu.Unlock()

	if kind == model.ProviderACP {
		return s.acp.CancelPrompt()
	}
	if cancel != nil {
		cancel()
	}
	return nil
}

// RespondPermission responds to a local ACP permission prompt.
func (s *ProviderService) RespondPermission(permissionID, optionID string, cancelled bool) error {
	return s.acp.RespondPermission(permissionID, optionID, cancelled)
}

// ExtractPortfolioFromImage extracts watchlist/holdings/transactions from a broker screenshot
// using either a local ACP agent or a cloud vision-capable HTTP Provider.
func (s *ProviderService) ExtractPortfolioFromImage(
	profile model.ProviderProfile,
	imageBase64 string,
	mimeType string,
	modeHint string,
) (model.ImageImportResult, error) {
	if profile.Kind == model.ProviderACP {
		return s.acp.ExtractPortfolioFromImage(profileToACPConfig(profile), imageBase64, mimeType, modeHint)
	}

	cleanB64, detectedMime := acpclient.NormalizeImageBase64(imageBase64, mimeType)
	if cleanB64 == "" {
		return model.ImageImportResult{}, errors.New("图片数据为空")
	}
	if strings.TrimSpace(profile.APIKey) == "" && !isLocalBaseURL(profile.BaseURL) {
		return model.ImageImportResult{}, errors.New("请先在设置中为识图 Provider 填写 API Key")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()

	promptText := acpclient.ImageExtractPrompt(modeHint)
	rawText, err := extractImageHTTP(ctx, profile, cleanB64, detectedMime, promptText)
	if err != nil {
		return model.ImageImportResult{}, fmt.Errorf("AI 识图请求失败: %w", err)
	}
	rawText = strings.TrimSpace(rawText)
	if rawText == "" {
		return model.ImageImportResult{}, errors.New("模型未返回识别结果")
	}
	parsed, err := acpclient.ParseImageImportJSON(rawText)
	if err != nil {
		return model.ImageImportResult{RawText: rawText}, fmt.Errorf("解析识别 JSON 失败: %w", err)
	}
	parsed.RawText = rawText
	return parsed, nil
}

// TestProvider verifies connectivity for a Provider profile (ACP connect check or HTTP ping).
func (s *ProviderService) TestProvider(profile model.ProviderProfile) (string, error) {
	if profile.Kind == model.ProviderACP {
		st, err := s.SelectProvider(profile)
		if err != nil {
			return "", err
		}
		return fmt.Sprintf("连接成功（%s）", st.ProviderName), nil
	}
	if strings.TrimSpace(profile.APIKey) == "" && !isLocalBaseURL(profile.BaseURL) {
		return "", errors.New("请先填写 API Key")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	return testHTTPProvider(ctx, profile)
}

// ListModels fetches available model IDs from a cloud HTTP Provider's model list endpoint.
func (s *ProviderService) ListModels(profile model.ProviderProfile) ([]model.ProviderModel, error) {
	if profile.Kind == "" {
		profile.Kind = model.ProviderOpenAI
	}
	if profile.Kind == model.ProviderACP {
		return nil, errors.New("本地 ACP Agent 无需拉取云端模型列表")
	}
	if strings.TrimSpace(profile.APIKey) == "" && !isLocalBaseURL(profile.BaseURL) {
		return nil, errors.New("请先填写 API Key")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	return listHTTPModels(ctx, profile)
}

// GetFundHoldingsJSON fetches top-10 stock holdings for a mutual fund / ETF via backend HTTP
// (avoiding WebView CORS restrictions) for portfolio look-through analysis.
func (s *ProviderService) GetFundHoldingsJSON(symbol string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
	defer cancel()
	return execGetFundHoldings(ctx, strings.TrimSpace(symbol))
}

func (s *ProviderService) forwardACPEvent(evt model.ACPEvent) {
	s.mu.Lock()
	active := s.active
	if active.Kind != model.ProviderACP {
		s.mu.Unlock()
		return
	}
	var mappedStatus *model.ProviderStatus
	if evt.Status != nil {
		ps := acpStatusToProviderStatus(active, *evt.Status)
		s.status = ps
		mappedStatus = &ps
	}
	s.mu.Unlock()

	s.emit(model.ProviderEvent{
		Type:              evt.Type,
		SessionID:         evt.SessionID,
		Text:              evt.Text,
		ToolCallID:        evt.ToolCallID,
		ToolTitle:         evt.ToolTitle,
		ToolKind:          evt.ToolKind,
		ToolStatus:        evt.ToolStatus,
		ToolDetail:        evt.ToolDetail,
		StopReason:        evt.StopReason,
		Error:             evt.Error,
		PermissionID:      evt.PermissionID,
		PermissionOptions: evt.PermissionOptions,
		Status:            mappedStatus,
	})
}

func (s *ProviderService) setStatus(ps model.ProviderStatus) {
	s.mu.Lock()
	s.status = ps
	s.mu.Unlock()
	s.emitStatus(ps)
}

func (s *ProviderService) emitStatus(ps model.ProviderStatus) {
	cp := ps
	s.emit(model.ProviderEvent{
		Type:      "status",
		SessionID: ps.SessionID,
		Status:    &cp,
	})
}

func (s *ProviderService) emit(evt model.ProviderEvent) {
	s.mu.Lock()
	app := s.app
	s.mu.Unlock()
	if app != nil {
		app.Event.Emit(EventNameProvider, evt)
	}
}

func profileToACPConfig(p model.ProviderProfile) model.ACPConfig {
	return model.ACPConfig{
		AgentPreset:          p.AgentPreset,
		Command:              p.Command,
		Args:                 p.Args,
		WorkDir:              p.WorkDir,
		Env:                  p.Env,
		AttachStockMCP:       p.AttachStockMCP || p.EnableMarketTools,
		StockMCPCommand:      p.StockMCPCommand,
		StockMCPArgs:         p.StockMCPArgs,
		AutoApproveReadTools: true,
	}
}

func acpStatusToProviderStatus(p model.ProviderProfile, st model.ACPStatus) model.ProviderStatus {
	name := p.Name
	if name == "" {
		name = st.AgentName
	}
	return model.ProviderStatus{
		ProviderID:   p.ID,
		ProviderName: name,
		Kind:         model.ProviderACP,
		Connected:    st.Connected,
		Busy:         st.Busy,
		Model:        st.AgentName,
		SessionID:    st.SessionID,
		ToolsEnabled: st.MCPAttached,
		LastError:    st.LastError,
	}
}

func isLocalBaseURL(u string) bool {
	lower := strings.ToLower(strings.TrimSpace(u))
	return strings.HasPrefix(lower, "http://localhost") ||
		strings.HasPrefix(lower, "http://127.0.0.1") ||
		strings.HasPrefix(lower, "http://[::1]")
}
