package acpclient

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"

	acp "github.com/coder/acp-go-sdk"
	"github.com/google/uuid"
	"github.com/wailsapp/wails/v3/pkg/application"

	"stockgo/internal/model"
)

// EventNameACP is the Wails3 event channel emitted for all ACP streaming updates.
const EventNameACP = "acp:event"

// DefaultACPProjectName is the dedicated ACP workspace folder name.
const DefaultACPProjectName = "stock-go-acp"

type permissionWaiter struct {
	ch chan acp.RequestPermissionResponse
}

// ACPService manages the lifecycle of a local Agent Client Protocol (ACP) subprocess
// and bridges streaming agent responses, tool calls, and permission prompts to the UI.
type ACPService struct {
	mu           sync.Mutex
	app          *application.App
	cmd          *exec.Cmd
	conn         *acp.ClientSideConnection
	procCancel   context.CancelFunc
	promptCancel context.CancelFunc
	cfg          model.ACPConfig
	status       model.ACPStatus
	permissions  map[string]*permissionWaiter
	collectors   map[string]*strings.Builder
	recentStderr []string
}

// NewACPService creates a new ACPService.
func NewACPService() *ACPService {
	return &ACPService{
		permissions: make(map[string]*permissionWaiter),
		collectors:  make(map[string]*strings.Builder),
	}
}

// DefaultWorkspaceDir returns and initializes the dedicated `stock-go-acp` project directory.
func DefaultWorkspaceDir() string {
	cfgDir, err := os.UserConfigDir()
	if err != nil || cfgDir == "" {
		if cwd, cerr := os.Getwd(); cerr == nil {
			return filepath.Join(cwd, DefaultACPProjectName)
		}
		return DefaultACPProjectName
	}
	dir := filepath.Join(cfgDir, "StockGo", DefaultACPProjectName)
	_ = ensureWorkspaceScaffold(dir)
	return dir
}

func ensureWorkspaceScaffold(dir string) error {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	agentsMD := filepath.Join(dir, "AGENTS.md")
	if _, err := os.Stat(agentsMD); errors.Is(err, os.ErrNotExist) {
		content := `# stock-go-acp

这是 StockGo 桌面应用的专用 ACP 投研项目工作区。

## 角色定位
- 你是用户的个人量化与跨市场（A 股 / 港股 / 美股 / 基金）投研助手。
- 所有回答请保持精炼、结构化（中文 Markdown），重点给出趋势判断、关键价位、仓位风控与风险提示。
- 如当前会话已挂载 stock-sdk MCP 工具，优先使用工具核验最新行情、K 线或资金流向，严禁编造实时价格。
`
		_ = os.WriteFile(agentsMD, []byte(content), 0o644)
	}
	return nil
}

// BindApp attaches the Wails3 application instance for emitting real-time events.
func (s *ACPService) BindApp(app *application.App) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.app = app
}

// Shutdown cleanly terminates any running ACP subprocess on application exit.
func (s *ACPService) Shutdown() {
	_ = s.Disconnect()
}

// DetectEnvironment scans PATH and local caches for ACP agents and stock-sdk MCP runtime.
func (s *ACPService) DetectEnvironment() model.DetectedEnvironment {
	defaultWorkDir := DefaultWorkspaceDir()
	npxPath, npxErr := exec.LookPath("npx")
	nodePath, nodeErr := exec.LookPath("node")

	// Detect cached @agentclientprotocol/codex-acp entrypoint for fast cold start.
	codexCmd := "npx"
	codexArgs := []string{"-y", "@agentclientprotocol/codex-acp"}
	codexPath := npxPath
	codexAvail := npxErr == nil
	if p, err := exec.LookPath("codex-acp"); err == nil {
		codexCmd = "codex-acp"
		codexArgs = []string{}
		codexPath = p
		codexAvail = true
	} else if nodeErr == nil {
		if cachedJS := findCachedNpxPackageEntry("@agentclientprotocol", "codex-acp", filepath.Join("dist", "index.js")); cachedJS != "" {
			codexCmd = nodePath
			codexArgs = []string{cachedJS}
			codexPath = cachedJS
			codexAvail = true
		}
	}

	opencodePath, opencodeErr := exec.LookPath("opencode")
	claudePath, claudeErr := exec.LookPath("claude-agent-acp")
	if claudeErr != nil {
		claudePath, claudeErr = exec.LookPath("claude-code-acp")
	}
	geminiPath, geminiErr := exec.LookPath("gemini")

	agents := []model.DetectedAgent{
		{
			ID:          "codex",
			Name:        "Codex ACP",
			Command:     codexCmd,
			Args:        codexArgs,
			Path:        codexPath,
			Available:   codexAvail,
			Description: "OpenAI Codex ACP 适配器",
		},
		{
			ID:          "opencode",
			Name:        "OpenCode",
			Command:     "opencode",
			Args:        []string{"acp"},
			Path:        opencodePath,
			Available:   opencodeErr == nil,
			Description: "OpenCode 原生 ACP 模式",
		},
		{
			ID:          "claude",
			Name:        "Claude ACP",
			Command:     "npx",
			Args:        []string{"-y", "@agentclientprotocol/claude-agent-acp"},
			Path:        firstNonEmpty(claudePath, npxPath),
			Available:   claudeErr == nil || npxErr == nil,
			Description: "Claude Agent ACP 适配器",
		},
		{
			ID:          "gemini",
			Name:        "Gemini CLI",
			Command:     "gemini",
			Args:        []string{"--experimental-acp"},
			Path:        geminiPath,
			Available:   geminiErr == nil,
			Description: "Gemini CLI ACP 模式",
		},
	}

	mcpCmd, mcpArgs, mcpOK := detectStockMCPCommand()

	return model.DetectedEnvironment{
		Agents:            agents,
		StockMCPAvailable: mcpOK,
		StockMCPCommand:   mcpCmd,
		StockMCPArgs:      mcpArgs,
		DefaultWorkDir:    defaultWorkDir,
	}
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if strings.TrimSpace(v) != "" {
			return v
		}
	}
	return ""
}

func findCachedNpxPackageEntry(scope, pkg, relEntry string) string {
	cacheRoots := []string{}
	if localApp := os.Getenv("LOCALAPPDATA"); localApp != "" {
		cacheRoots = append(cacheRoots, filepath.Join(localApp, "npm-cache", "_npx"))
	}
	if home, err := os.UserHomeDir(); err == nil && home != "" {
		cacheRoots = append(cacheRoots, filepath.Join(home, ".npm", "_npx"))
	}

	for _, root := range cacheRoots {
		entries, err := os.ReadDir(root)
		if err != nil {
			continue
		}
		for _, e := range entries {
			if !e.IsDir() {
				continue
			}
			cand := filepath.Join(root, e.Name(), "node_modules", scope, pkg, relEntry)
			if st, err := os.Stat(cand); err == nil && !st.IsDir() {
				return cand
			}
		}
	}
	return ""
}

func detectStockMCPCommand() (string, []string, bool) {
	cwd, _ := os.Getwd()
	nodePath, nodeErr := exec.LookPath("node")
	if nodeErr == nil {
		localCandidates := []string{}
		// Walk up from cwd (up to 3 levels) to locate frontend/node_modules/stock-sdk/dist/cli.js
		dir := cwd
		for i := 0; i < 4 && dir != ""; i++ {
			localCandidates = append(localCandidates,
				filepath.Join(dir, "frontend", "node_modules", "stock-sdk", "dist", "cli.js"),
				filepath.Join(dir, "node_modules", "stock-sdk", "dist", "cli.js"),
			)
			parent := filepath.Dir(dir)
			if parent == dir {
				break
			}
			dir = parent
		}
		if exePath, err := os.Executable(); err == nil {
			exeDir := filepath.Dir(exePath)
			localCandidates = append(localCandidates,
				filepath.Join(exeDir, "frontend", "node_modules", "stock-sdk", "dist", "cli.js"),
				filepath.Join(exeDir, "..", "frontend", "node_modules", "stock-sdk", "dist", "cli.js"),
				filepath.Join(exeDir, "stock-sdk", "cli.js"),
			)
		}
		for _, candidate := range localCandidates {
			if st, err := os.Stat(candidate); err == nil && !st.IsDir() {
				return nodePath, []string{candidate, "mcp"}, true
			}
		}
	}

	if npxPath, err := exec.LookPath("npx"); err == nil {
		// On Windows, prefer direct node.exe + npx-cli.js over npx.cmd for clean stdio MCP transport.
		if nodeErr == nil {
			npxCLI := filepath.Join(filepath.Dir(npxPath), "node_modules", "npm", "bin", "npx-cli.js")
			if st, err := os.Stat(npxCLI); err == nil && !st.IsDir() {
				return nodePath, []string{npxCLI, "-y", "stock-sdk", "mcp"}, true
			}
		}
		return npxPath, []string{"-y", "stock-sdk", "mcp"}, true
	}

	return "npx", []string{"-y", "stock-sdk", "mcp"}, false
}

// DefaultACPConfig returns the recommended ACP configuration targeting the stock-go-acp workspace.
func DefaultACPConfig() model.ACPConfig {
	svc := NewACPService()
	env := svc.DetectEnvironment()

	preset := "codex"
	cmd := "npx"
	args := []string{"-y", "@agentclientprotocol/codex-acp"}
	for _, ag := range env.Agents {
		if ag.Available {
			preset = ag.ID
			cmd = ag.Command
			args = ag.Args
			break
		}
	}

	return model.ACPConfig{
		AgentPreset:          preset,
		Command:              cmd,
		Args:                 args,
		WorkDir:              env.DefaultWorkDir,
		Env:                  map[string]string{},
		AttachStockMCP:       true,
		StockMCPCommand:      "",
		StockMCPArgs:         []string{},
		AutoApproveReadTools: true,
	}
}

// GetStatus returns the current ACP connection state.
func (s *ACPService) GetStatus() model.ACPStatus {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.status
}

// Connect starts the configured ACP agent subprocess, performs Initialize, and creates a session.
func (s *ACPService) Connect(cfg model.ACPConfig) (model.ACPStatus, error) {
	_ = s.Disconnect()

	cmdName := strings.TrimSpace(cfg.Command)
	args := cfg.Args
	// Auto-resolve legacy bare preset names (codex-acp / claude-code-acp) when not directly on PATH.
	if cmdName == "codex-acp" || cmdName == "claude-code-acp" || cmdName == "" {
		if cmdName == "" || func() bool { _, err := exec.LookPath(cmdName); return err != nil }() {
			env := s.DetectEnvironment()
			wantID := "codex"
			if cmdName == "claude-code-acp" {
				wantID = "claude"
			}
			for _, ag := range env.Agents {
				if ag.Available && (cmdName == "" || ag.ID == wantID) {
					cmdName = ag.Command
					args = ag.Args
					break
				}
			}
		}
	}
	if cmdName == "" {
		return s.GetStatus(), errors.New("未配置 ACP Agent 命令")
	}

	workDir := strings.TrimSpace(cfg.WorkDir)
	if workDir == "" {
		workDir = DefaultWorkspaceDir()
	}
	if !filepath.IsAbs(workDir) {
		if abs, err := filepath.Abs(workDir); err == nil {
			workDir = abs
		}
	}
	if err := ensureWorkspaceScaffold(workDir); err != nil {
		return s.setErrorStatus(fmt.Errorf("初始化工作目录失败 (%s): %w", workDir, err))
	}

	s.mu.Lock()
	s.recentStderr = nil
	s.mu.Unlock()

	procCtx, procCancel := context.WithCancel(context.Background())
	cmd := buildPlatformCommand(procCtx, cmdName, args)
	cmd.Dir = workDir
	cmd.Env = append(os.Environ(),
		"NO_COLOR=1",
		"NPM_CONFIG_UPDATE_NOTIFIER=false",
		"NPM_CONFIG_FUND=false",
		"NPM_CONFIG_AUDIT=false",
	)
	for k, v := range cfg.Env {
		if strings.TrimSpace(k) != "" {
			cmd.Env = append(cmd.Env, fmt.Sprintf("%s=%s", k, v))
		}
	}

	stdin, err := cmd.StdinPipe()
	if err != nil {
		procCancel()
		return s.setErrorStatus(fmt.Errorf("打开 Agent stdin 失败: %w", err))
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		procCancel()
		return s.setErrorStatus(fmt.Errorf("打开 Agent stdout 失败: %w", err))
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		procCancel()
		return s.setErrorStatus(fmt.Errorf("打开 Agent stderr 失败: %w", err))
	}

	if err := cmd.Start(); err != nil {
		procCancel()
		return s.setErrorStatus(fmt.Errorf("启动 ACP Agent 失败 (%s): %w", cmdName, err))
	}

	go s.streamStderr(stderr)

	bridge := &clientBridge{svc: s}
	conn := acp.NewClientSideConnection(bridge, stdin, stdout)

	initCtx, initCancel := context.WithTimeout(procCtx, 60*time.Second)
	defer initCancel()

	initResp, err := conn.Initialize(initCtx, acp.InitializeRequest{
		ProtocolVersion: acp.ProtocolVersionNumber,
		ClientCapabilities: acp.ClientCapabilities{
			Fs: acp.FileSystemCapabilities{
				ReadTextFile:  true,
				WriteTextFile: false,
			},
			Terminal: false,
		},
		ClientInfo: &acp.Implementation{
			Name:    "StockGo",
			Version: "1.0.0",
		},
	})
	if err != nil {
		procCancel()
		_ = cmd.Process.Kill()
		return s.setErrorStatus(fmt.Errorf("ACP Initialize 失败: %w%s", err, s.stderrTail()))
	}

	mcpServers, mcpAttached := resolveMCPServers(cfg)
	sessCtx, sessCancel := context.WithTimeout(procCtx, 45*time.Second)
	defer sessCancel()

	sessResp, err := conn.NewSession(sessCtx, acp.NewSessionRequest{
		Cwd:        workDir,
		McpServers: mcpServers,
	})
	if err != nil && mcpAttached {
		// Graceful fallback without MCP if the target agent rejects MCP startup.
		sessResp, err = conn.NewSession(sessCtx, acp.NewSessionRequest{
			Cwd:        workDir,
			McpServers: []acp.McpServer{},
		})
		if err == nil {
			mcpAttached = false
		}
	}
	if err != nil {
		procCancel()
		_ = cmd.Process.Kill()
		return s.setErrorStatus(fmt.Errorf("ACP NewSession 失败: %w%s", err, s.stderrTail()))
	}

	agentName := filepath.Base(cmdName)
	agentVersion := ""
	if initResp.AgentInfo != nil {
		if initResp.AgentInfo.Title != nil && *initResp.AgentInfo.Title != "" {
			agentName = *initResp.AgentInfo.Title
		} else if initResp.AgentInfo.Name != "" {
			agentName = initResp.AgentInfo.Name
		}
		agentVersion = initResp.AgentInfo.Version
	}

	cfg.Command = cmdName
	cfg.Args = args
	cfg.WorkDir = workDir

	s.mu.Lock()
	s.cmd = cmd
	s.conn = conn
	s.procCancel = procCancel
	s.cfg = cfg
	s.status = model.ACPStatus{
		Connected:    true,
		Busy:         false,
		AgentName:    agentName,
		AgentVersion: agentVersion,
		Command:      strings.TrimSpace(cmdName + " " + strings.Join(args, " ")),
		SessionID:    string(sessResp.SessionId),
		MCPAttached:  mcpAttached,
		LastError:    "",
	}
	statusCopy := s.status
	s.mu.Unlock()

	s.emit(model.ACPEvent{
		Type:      "status",
		SessionID: statusCopy.SessionID,
		Status:    &statusCopy,
	})

	go s.watchConnection(conn, cmd)

	return statusCopy, nil
}

func resolveMCPServers(cfg model.ACPConfig) ([]acp.McpServer, bool) {
	if !cfg.AttachStockMCP {
		return []acp.McpServer{}, false
	}

	mcpCmd := strings.TrimSpace(cfg.StockMCPCommand)
	mcpArgs := cfg.StockMCPArgs
	if mcpCmd == "" {
		detectedCmd, detectedArgs, ok := detectStockMCPCommand()
		if !ok {
			return []acp.McpServer{}, false
		}
		mcpCmd = detectedCmd
		mcpArgs = detectedArgs
	}
	if mcpArgs == nil {
		mcpArgs = []string{}
	}

	return []acp.McpServer{
		{
			Stdio: &acp.McpServerStdio{
				Name:    "stock-sdk",
				Command: mcpCmd,
				Args:    mcpArgs,
				Env:     []acp.EnvVariable{},
			},
		},
	}, true
}

// NewSession starts a fresh ACP conversation session on the existing connection.
func (s *ACPService) NewSession() (model.ACPStatus, error) {
	s.mu.Lock()
	conn := s.conn
	cfg := s.cfg
	connected := s.status.Connected
	s.mu.Unlock()

	if !connected || conn == nil {
		return s.GetStatus(), errors.New("ACP Agent 尚未连接")
	}

	workDir := strings.TrimSpace(cfg.WorkDir)
	if workDir == "" {
		workDir = DefaultWorkspaceDir()
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	mcpServers, mcpAttached := resolveMCPServers(cfg)
	sessResp, err := conn.NewSession(ctx, acp.NewSessionRequest{
		Cwd:        workDir,
		McpServers: mcpServers,
	})
	if err != nil && mcpAttached {
		sessResp, err = conn.NewSession(ctx, acp.NewSessionRequest{
			Cwd:        workDir,
			McpServers: []acp.McpServer{},
		})
		if err == nil {
			mcpAttached = false
		}
	}
	if err != nil {
		return s.GetStatus(), fmt.Errorf("新建会话失败: %w", err)
	}

	s.mu.Lock()
	s.status.SessionID = string(sessResp.SessionId)
	s.status.MCPAttached = mcpAttached
	s.status.LastError = ""
	statusCopy := s.status
	s.mu.Unlock()

	s.emit(model.ACPEvent{
		Type:      "status",
		SessionID: statusCopy.SessionID,
		Status:    &statusCopy,
	})
	return statusCopy, nil
}

// Disconnect terminates the ACP agent subprocess and clears active state.
func (s *ACPService) Disconnect() error {
	s.mu.Lock()
	procCancel := s.procCancel
	promptCancel := s.promptCancel
	cmd := s.cmd
	waiters := s.permissions
	s.permissions = make(map[string]*permissionWaiter)
	s.cmd = nil
	s.conn = nil
	s.procCancel = nil
	s.promptCancel = nil
	s.status = model.ACPStatus{}
	statusCopy := s.status
	s.mu.Unlock()

	for _, w := range waiters {
		select {
		case w.ch <- acp.RequestPermissionResponse{
			Outcome: acp.RequestPermissionOutcome{
				Cancelled: &acp.RequestPermissionOutcomeCancelled{},
			},
		}:
		default:
		}
	}

	if promptCancel != nil {
		promptCancel()
	}
	if procCancel != nil {
		procCancel()
	}
	if cmd != nil && cmd.Process != nil {
		_ = cmd.Process.Kill()
	}

	s.emit(model.ACPEvent{
		Type:   "status",
		Status: &statusCopy,
	})
	return nil
}

// SendPrompt dispatches a prompt asynchronously; streamed chunks arrive via "acp:event".
func (s *ACPService) SendPrompt(prompt string) error {
	trimmed := strings.TrimSpace(prompt)
	if trimmed == "" {
		return errors.New("提示词不能为空")
	}

	s.mu.Lock()
	if !s.status.Connected || s.conn == nil || s.status.SessionID == "" {
		s.mu.Unlock()
		return errors.New("ACP 未连接")
	}
	if s.status.Busy {
		s.mu.Unlock()
		return errors.New("正在生成中")
	}

	conn := s.conn
	sessionID := s.status.SessionID
	pCtx, pCancel := context.WithTimeout(context.Background(), 5*time.Minute)
	s.promptCancel = pCancel
	s.status.Busy = true
	s.status.LastError = ""
	statusCopy := s.status
	s.mu.Unlock()

	s.emit(model.ACPEvent{
		Type:      "status",
		SessionID: sessionID,
		Status:    &statusCopy,
	})

	go func() {
		defer pCancel()
		resp, err := conn.Prompt(pCtx, acp.PromptRequest{
			SessionId: acp.SessionId(sessionID),
			Prompt:    []acp.ContentBlock{acp.TextBlock(trimmed)},
		})

		s.mu.Lock()
		s.status.Busy = false
		s.promptCancel = nil
		if err != nil {
			s.status.LastError = err.Error()
		}
		doneStatus := s.status
		s.mu.Unlock()

		s.emit(model.ACPEvent{
			Type:      "status",
			SessionID: sessionID,
			Status:    &doneStatus,
		})

		if err != nil {
			s.emit(model.ACPEvent{
				Type:      "prompt_error",
				SessionID: sessionID,
				Error:     err.Error(),
			})
			return
		}

		s.emit(model.ACPEvent{
			Type:       "prompt_done",
			SessionID:  sessionID,
			StopReason: string(resp.StopReason),
		})
	}()

	return nil
}

// CancelPrompt requests cancellation of the active ACP prompt turn.
func (s *ACPService) CancelPrompt() error {
	s.mu.Lock()
	conn := s.conn
	sessionID := s.status.SessionID
	pCancel := s.promptCancel
	s.mu.Unlock()

	if conn != nil && sessionID != "" {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = conn.Cancel(ctx, acp.CancelNotification{
			SessionId: acp.SessionId(sessionID),
		})
	}
	if pCancel != nil {
		pCancel()
	}
	return nil
}

// RespondPermission resolves a pending ACP tool-permission dialog from the UI.
func (s *ACPService) RespondPermission(permissionID string, optionID string, cancelled bool) error {
	s.mu.Lock()
	waiter, ok := s.permissions[permissionID]
	if ok {
		delete(s.permissions, permissionID)
	}
	s.mu.Unlock()

	if !ok {
		return fmt.Errorf("权限请求已失效: %s", permissionID)
	}

	var outcome acp.RequestPermissionOutcome
	if cancelled || optionID == "" {
		outcome = acp.RequestPermissionOutcome{
			Cancelled: &acp.RequestPermissionOutcomeCancelled{},
		}
	} else {
		outcome = acp.RequestPermissionOutcome{
			Selected: &acp.RequestPermissionOutcomeSelected{
				OptionId: acp.PermissionOptionId(optionID),
			},
		}
	}

	select {
	case waiter.ch <- acp.RequestPermissionResponse{Outcome: outcome}:
	default:
	}
	return nil
}

func (s *ACPService) stderrTail() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.recentStderr) == 0 {
		return ""
	}
	return " | stderr: " + strings.Join(s.recentStderr, " / ")
}

func (s *ACPService) setErrorStatus(err error) (model.ACPStatus, error) {
	s.mu.Lock()
	s.status.Connected = false
	s.status.Busy = false
	s.status.LastError = err.Error()
	st := s.status
	s.mu.Unlock()

	s.emit(model.ACPEvent{
		Type:   "status",
		Error:  err.Error(),
		Status: &st,
	})
	return st, err
}

func (s *ACPService) watchConnection(conn *acp.ClientSideConnection, cmd *exec.Cmd) {
	<-conn.Done()
	_ = cmd.Wait()

	s.mu.Lock()
	if s.conn != conn {
		s.mu.Unlock()
		return
	}
	s.conn = nil
	s.cmd = nil
	s.status.Connected = false
	s.status.Busy = false
	st := s.status
	s.mu.Unlock()

	s.emit(model.ACPEvent{
		Type:   "status",
		Status: &st,
	})
}

func (s *ACPService) streamStderr(r io.Reader) {
	scanner := bufio.NewScanner(r)
	buf := make([]byte, 0, 64*1024)
	scanner.Buffer(buf, 512*1024)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		s.mu.Lock()
		s.recentStderr = append(s.recentStderr, line)
		if len(s.recentStderr) > 6 {
			s.recentStderr = s.recentStderr[len(s.recentStderr)-6:]
		}
		s.mu.Unlock()

		s.emit(model.ACPEvent{
			Type: "stderr",
			Text: line,
		})
	}
}

func (s *ACPService) emit(evt model.ACPEvent) {
	s.mu.Lock()
	app := s.app
	s.mu.Unlock()
	if app != nil {
		app.Event.Emit(EventNameACP, evt)
	}
}

// clientBridge implements acp.Client callbacks for the Go ACP SDK.
type clientBridge struct {
	svc *ACPService
}

var _ acp.Client = (*clientBridge)(nil)

func (b *clientBridge) RequestPermission(ctx context.Context, p acp.RequestPermissionRequest) (acp.RequestPermissionResponse, error) {
	if len(p.Options) == 0 {
		return acp.RequestPermissionResponse{
			Outcome: acp.RequestPermissionOutcome{
				Cancelled: &acp.RequestPermissionOutcomeCancelled{},
			},
		}, nil
	}

	b.svc.mu.Lock()
	autoApprove := b.svc.cfg.AutoApproveReadTools
	b.svc.mu.Unlock()

	toolTitle := ""
	if title, ok := p.ToolCall.Title.Value(); ok {
		toolTitle = title
	}
	toolKind := ""
	if kind, ok := p.ToolCall.Kind.Value(); ok {
		toolKind = string(kind)
	}

	if autoApprove && isSafeReadKind(toolKind, toolTitle) {
		for _, opt := range p.Options {
			if opt.Kind == acp.PermissionOptionKindAllowOnce || opt.Kind == acp.PermissionOptionKindAllowAlways {
				return acp.RequestPermissionResponse{
					Outcome: acp.RequestPermissionOutcome{
						Selected: &acp.RequestPermissionOutcomeSelected{OptionId: opt.OptionId},
					},
				}, nil
			}
		}
	}

	permID := uuid.NewString()
	waiter := &permissionWaiter{ch: make(chan acp.RequestPermissionResponse, 1)}

	b.svc.mu.Lock()
	b.svc.permissions[permID] = waiter
	b.svc.mu.Unlock()

	opts := make([]model.ACPPermissionOption, 0, len(p.Options))
	for _, opt := range p.Options {
		opts = append(opts, model.ACPPermissionOption{
			OptionID: string(opt.OptionId),
			Name:     opt.Name,
			Kind:     string(opt.Kind),
		})
	}

	b.svc.emit(model.ACPEvent{
		Type:              "permission_request",
		SessionID:         string(p.SessionId),
		PermissionID:      permID,
		ToolCallID:        string(p.ToolCall.ToolCallId),
		ToolTitle:         toolTitle,
		ToolKind:          toolKind,
		PermissionOptions: opts,
	})

	select {
	case resp := <-waiter.ch:
		return resp, nil
	case <-ctx.Done():
		b.svc.mu.Lock()
		delete(b.svc.permissions, permID)
		b.svc.mu.Unlock()
		return acp.RequestPermissionResponse{
			Outcome: acp.RequestPermissionOutcome{
				Cancelled: &acp.RequestPermissionOutcomeCancelled{},
			},
		}, nil
	}
}

func isSafeReadKind(kind, title string) bool {
	k := strings.ToLower(kind)
	t := strings.ToLower(title)
	if k == "read" || k == "search" || k == "fetch" || k == "think" {
		return true
	}
	if strings.Contains(t, "stock-sdk") || strings.Contains(t, "quote") || strings.Contains(t, "kline") {
		return true
	}
	return false
}

func (b *clientBridge) SessionUpdate(ctx context.Context, n acp.SessionNotification) error {
	u := n.Update
	sid := string(n.SessionId)

	// Route silent background extraction sessions to their dedicated buffer without polluting chat UI.
	b.svc.mu.Lock()
	collector, isSilent := b.svc.collectors[sid]
	if isSilent && u.AgentMessageChunk != nil && u.AgentMessageChunk.Content.Text != nil {
		collector.WriteString(u.AgentMessageChunk.Content.Text.Text)
	}
	b.svc.mu.Unlock()
	if isSilent {
		return nil
	}

	switch {
	case u.AgentMessageChunk != nil:
		if u.AgentMessageChunk.Content.Text != nil {
			b.svc.emit(model.ACPEvent{
				Type:      "agent_chunk",
				SessionID: sid,
				Text:      u.AgentMessageChunk.Content.Text.Text,
			})
		}
	case u.AgentThoughtChunk != nil:
		if u.AgentThoughtChunk.Content.Text != nil {
			b.svc.emit(model.ACPEvent{
				Type:      "thought_chunk",
				SessionID: sid,
				Text:      u.AgentThoughtChunk.Content.Text.Text,
			})
		}
	case u.ToolCall != nil:
		b.svc.emit(model.ACPEvent{
			Type:       "tool_call",
			SessionID:  sid,
			ToolCallID: string(u.ToolCall.ToolCallId),
			ToolTitle:  u.ToolCall.Title,
			ToolKind:   string(u.ToolCall.Kind),
			ToolStatus: string(u.ToolCall.Status),
		})
	case u.ToolCallUpdate != nil:
		status := ""
		if st, ok := u.ToolCallUpdate.Status.Value(); ok {
			status = string(st)
		}
		title := ""
		if t, ok := u.ToolCallUpdate.Title.Value(); ok {
			title = t
		}
		b.svc.emit(model.ACPEvent{
			Type:       "tool_update",
			SessionID:  sid,
			ToolCallID: string(u.ToolCallUpdate.ToolCallId),
			ToolTitle:  title,
			ToolStatus: status,
		})
	case u.Plan != nil:
		var lines []string
		for _, entry := range u.Plan.Entries {
			lines = append(lines, fmt.Sprintf("[%s] %s", entry.Status, entry.Content))
		}
		b.svc.emit(model.ACPEvent{
			Type:      "plan",
			SessionID: sid,
			Text:      strings.Join(lines, "\n"),
		})
	}
	return nil
}

func (b *clientBridge) ReadTextFile(ctx context.Context, p acp.ReadTextFileRequest) (acp.ReadTextFileResponse, error) {
	if !filepath.IsAbs(p.Path) {
		return acp.ReadTextFileResponse{}, fmt.Errorf("path must be absolute: %s", p.Path)
	}
	data, err := os.ReadFile(p.Path)
	if err != nil {
		return acp.ReadTextFileResponse{}, err
	}
	content := string(data)
	if p.Line != nil || p.Limit != nil {
		lines := strings.Split(content, "\n")
		start := 0
		if p.Line != nil && *p.Line > 0 {
			start = int(min(*p.Line-1, int64(len(lines))))
		}
		end := len(lines)
		if p.Limit != nil && *p.Limit > 0 {
			end = start + int(min(*p.Limit, int64(end-start)))
		}
		content = strings.Join(lines[start:end], "\n")
	}
	return acp.ReadTextFileResponse{Content: content}, nil
}

func (b *clientBridge) WriteTextFile(ctx context.Context, p acp.WriteTextFileRequest) (acp.WriteTextFileResponse, error) {
	return acp.WriteTextFileResponse{}, acp.NewMethodNotFound(acp.ClientMethodFsWriteTextFile)
}

func (b *clientBridge) CreateTerminal(ctx context.Context, p acp.CreateTerminalRequest) (acp.CreateTerminalResponse, error) {
	return acp.CreateTerminalResponse{}, acp.NewMethodNotFound(acp.ClientMethodTerminalCreate)
}

func (b *clientBridge) KillTerminal(ctx context.Context, p acp.KillTerminalRequest) (acp.KillTerminalResponse, error) {
	return acp.KillTerminalResponse{}, acp.NewMethodNotFound(acp.ClientMethodTerminalKill)
}

func (b *clientBridge) ReleaseTerminal(ctx context.Context, p acp.ReleaseTerminalRequest) (acp.ReleaseTerminalResponse, error) {
	return acp.ReleaseTerminalResponse{}, acp.NewMethodNotFound(acp.ClientMethodTerminalRelease)
}

func (b *clientBridge) TerminalOutput(ctx context.Context, p acp.TerminalOutputRequest) (acp.TerminalOutputResponse, error) {
	return acp.TerminalOutputResponse{}, acp.NewMethodNotFound(acp.ClientMethodTerminalOutput)
}

func (b *clientBridge) WaitForTerminalExit(ctx context.Context, p acp.WaitForTerminalExitRequest) (acp.WaitForTerminalExitResponse, error) {
	return acp.WaitForTerminalExitResponse{}, acp.NewMethodNotFound(acp.ClientMethodTerminalWaitForExit)
}

func (b *clientBridge) CreateElicitation(ctx context.Context, p acp.CreateElicitationRequest) (acp.CreateElicitationResponse, error) {
	return acp.CreateElicitationResponse{}, acp.NewMethodNotFound(acp.ClientMethodElicitationCreate)
}

func (b *clientBridge) CompleteElicitation(ctx context.Context, p acp.CompleteElicitationNotification) error {
	return nil
}
