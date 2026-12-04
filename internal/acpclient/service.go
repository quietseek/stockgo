//go:build !ios && !android

package acpclient

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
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

type cachedToolInfo struct {
	Title  string
	Kind   string
	Status string
	Detail string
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
	tools        map[string]cachedToolInfo
	recentStderr []string
	eventSink    func(model.ACPEvent)
	connectGen   uint64
}

// NewACPService creates a new ACPService.
func NewACPService() *ACPService {
	return &ACPService{
		permissions: make(map[string]*permissionWaiter),
		collectors:  make(map[string]*strings.Builder),
		tools:       make(map[string]cachedToolInfo),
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

const investorProfileStartMarker = "<!-- stockgo:investor-profile:start -->"
const investorProfileEndMarker = "<!-- stockgo:investor-profile:end -->"

// SyncInvestorProfileToWorkspace updates the managed Investor Profile section inside
// the ACP workspace AGENTS.md without clobbering user customizations outside the markers.
func SyncInvestorProfileToWorkspace(workDir string, profile *model.InvestorProfile) {
	dir := strings.TrimSpace(workDir)
	if dir == "" {
		dir = DefaultWorkspaceDir()
	}
	if dir == "" {
		return
	}
	if err := ensureWorkspaceScaffold(dir); err != nil {
		return
	}
	agentsMD := filepath.Join(dir, "AGENTS.md")
	raw, err := os.ReadFile(agentsMD)
	if err != nil {
		return
	}
	existing := string(raw)
	if start := strings.Index(existing, investorProfileStartMarker); start >= 0 {
		if end := strings.Index(existing[start:], investorProfileEndMarker); end >= 0 {
			endIdx := start + end + len(investorProfileEndMarker)
			existing = strings.TrimRight(existing[:start], "\r\n") + strings.TrimLeft(existing[endIdx:], "\r\n")
		}
	}

	section := buildInvestorProfileMarkdown(profile)
	var next string
	if section == "" {
		next = strings.TrimRight(existing, "\r\n") + "\n"
	} else {
		next = strings.TrimRight(existing, "\r\n") + "\n\n" +
			investorProfileStartMarker + "\n" +
			section + "\n" +
			investorProfileEndMarker + "\n"
	}
	_ = os.WriteFile(agentsMD, []byte(next), 0o644)
}

func buildInvestorProfileMarkdown(p *model.InvestorProfile) string {
	if p == nil {
		return ""
	}
	styleMap := map[string]string{
		"value":    "价值红利 / 低估长持",
		"growth":   "成长趋势 / 景气赛道",
		"swing":    "波段交易 / 量价择时",
		"dca":      "指数 / ETF 定期定投",
		"balanced": "核心-卫星均衡配置",
	}
	riskMap := map[string]string{
		"conservative": "保守型（严控回撤优先）",
		"moderate":     "稳健型（收益与回撤平衡）",
		"aggressive":   "进取型（可承受较高波动）",
	}
	var lines []string
	if lbl, ok := styleMap[p.Style]; ok {
		lines = append(lines, "- 投资风格: "+lbl)
	}
	if lbl, ok := riskMap[p.RiskTolerance]; ok {
		lines = append(lines, "- 风险偏好: "+lbl)
	}
	if p.MaxSingleWeightPct > 0 {
		lines = append(lines, fmt.Sprintf("- 单票仓位红线: %.0f%%", p.MaxSingleWeightPct))
	}
	if strings.TrimSpace(p.StopLossRule) != "" {
		lines = append(lines, "- 止损与风控纪律: "+strings.TrimSpace(p.StopLossRule))
	}
	if strings.TrimSpace(p.CustomPrompt) != "" {
		lines = append(lines, "- 补充偏好: "+strings.TrimSpace(p.CustomPrompt))
	}
	if len(lines) == 0 {
		return ""
	}
	return "## 个人投资风格画像（由 StockGo 自动同步）\n" + strings.Join(lines, "\n")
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
		if cachedJS := findValidCachedNpxPackageBin("@agentclientprotocol/codex-acp"); cachedJS != "" {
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

var knownNpxPackageBins = map[string]string{
	"@agentclientprotocol/codex-acp":        "codex-acp",
	"@agentclientprotocol/claude-agent-acp": "claude-agent-acp",
	"@google/gemini-cli":                    "gemini",
	"opencode-ai":                           "opencode",
	"@qwen-code/qwen-code":                  "qwen",
	"@github/copilot":                       "copilot",
}

func npmCacheNpxRoots() []string {
	var cacheRoots []string
	if localApp := os.Getenv("LOCALAPPDATA"); localApp != "" {
		cacheRoots = append(cacheRoots, filepath.Join(localApp, "npm-cache", "_npx"))
	}
	if home, err := os.UserHomeDir(); err == nil && home != "" {
		cacheRoots = append(cacheRoots, filepath.Join(home, ".npm", "_npx"))
	}
	return cacheRoots
}

func findCachedNpxPackageEntry(scope, pkg, relEntry string) string {
	for _, root := range npmCacheNpxRoots() {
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

// findValidCachedNpxPackageBin locates the newest intact cached JS bin entry for an npm package
// inside npm's `_npx` cache so repeated connects avoid network revalidation and huge re-downloads.
func findValidCachedNpxPackageBin(pkgName string) string {
	return findValidCachedNpxPackageBinInRoots(pkgName, npmCacheNpxRoots())
}

func findValidCachedNpxPackageBinInRoots(pkgName string, roots []string) string {
	pkgRel := filepath.FromSlash(pkgName)
	var bestPath string
	var bestMod time.Time

	for _, root := range roots {
		entries, err := os.ReadDir(root)
		if err != nil {
			continue
		}
		for _, e := range entries {
			if !e.IsDir() {
				continue
			}
			cacheDir := filepath.Join(root, e.Name())
			pkgDir := filepath.Join(cacheDir, "node_modules", pkgRel)
			pkgJSONPath := filepath.Join(pkgDir, "package.json")
			st, err := os.Stat(pkgJSONPath)
			if err != nil || st.IsDir() {
				continue
			}
			entry := resolvePackageBinEntry(pkgDir, pkgJSONPath)
			if entry == "" {
				continue
			}
			if pkgName == "@agentclientprotocol/codex-acp" && !hasIntactCodexBinary(cacheDir) {
				continue
			}
			if bestPath == "" || st.ModTime().After(bestMod) {
				bestPath = entry
				bestMod = st.ModTime()
			}
		}
	}
	return bestPath
}

func resolvePackageBinEntry(pkgDir, pkgJSONPath string) string {
	data, err := os.ReadFile(pkgJSONPath)
	if err != nil {
		return ""
	}
	var meta struct {
		Bin  json.RawMessage `json:"bin"`
		Main string          `json:"main"`
	}
	if err := json.Unmarshal(data, &meta); err != nil {
		return ""
	}

	var candidates []string
	if len(meta.Bin) > 0 {
		var single string
		if err := json.Unmarshal(meta.Bin, &single); err == nil && strings.TrimSpace(single) != "" {
			candidates = append(candidates, single)
		} else {
			var mapped map[string]string
			if err := json.Unmarshal(meta.Bin, &mapped); err == nil {
				for _, v := range mapped {
					if strings.TrimSpace(v) != "" {
						candidates = append(candidates, v)
					}
				}
			}
		}
	}
	if strings.TrimSpace(meta.Main) != "" {
		candidates = append(candidates, meta.Main)
	}

	for _, rel := range candidates {
		full := filepath.Join(pkgDir, filepath.FromSlash(strings.TrimSpace(rel)))
		if st, err := os.Stat(full); err == nil && !st.IsDir() {
			return full
		}
	}
	return ""
}

// hasIntactCodexBinary verifies that @openai/codex's platform native binary is fully extracted
// so we never fast-path into a half-extracted or corrupted `_npx` cache directory.
func hasIntactCodexBinary(cacheDir string) bool {
	nodeModules := filepath.Join(cacheDir, "node_modules")
	platformPkg, targetTriple, binName := codexPlatformTarget(runtime.GOOS, runtime.GOARCH)
	if platformPkg == "" {
		return true
	}

	// Modern @openai/codex installs a platform optional package (e.g. @openai/codex-win32-x64).
	platDir := filepath.Join(nodeModules, "@openai", platformPkg)
	platPkgJSON := filepath.Join(platDir, "package.json")
	platBin := filepath.Join(platDir, "vendor", targetTriple, "bin", binName)
	if st1, err1 := os.Stat(platPkgJSON); err1 == nil && !st1.IsDir() {
		if st2, err2 := os.Stat(platBin); err2 == nil && !st2.IsDir() {
			return true
		}
	}

	// Legacy @openai/codex bundled vendor/<triple>/bin/codex directly inside @openai/codex.
	legacyBin := filepath.Join(nodeModules, "@openai", "codex", "vendor", targetTriple, "bin", binName)
	if st, err := os.Stat(legacyBin); err == nil && !st.IsDir() {
		return true
	}
	return false
}

func codexPlatformTarget(goos, goarch string) (pkgSuffix, triple, binName string) {
	switch goos {
	case "windows":
		switch goarch {
		case "amd64":
			return "codex-win32-x64", "x86_64-pc-windows-msvc", "codex.exe"
		case "arm64":
			return "codex-win32-arm64", "aarch64-pc-windows-msvc", "codex.exe"
		}
	case "darwin":
		switch goarch {
		case "amd64":
			return "codex-darwin-x64", "x86_64-apple-darwin", "codex"
		case "arm64":
			return "codex-darwin-arm64", "aarch64-apple-darwin", "codex"
		}
	case "linux":
		switch goarch {
		case "amd64":
			return "codex-linux-x64", "x86_64-unknown-linux-musl", "codex"
		case "arm64":
			return "codex-linux-arm64", "aarch64-unknown-linux-musl", "codex"
		}
	}
	return "", "", ""
}

// splitSimpleCommandLine splits a single-line command without shell metacharacters into executable + args.
func splitSimpleCommandLine(input string) (string, []string, bool) {
	s := strings.TrimSpace(input)
	if s == "" {
		return "", nil, false
	}
	if strings.ContainsAny(s, "|&;<>`%$\r\n") {
		return "", nil, false
	}

	var tokens []string
	var cur strings.Builder
	inSingle := false
	inDouble := false
	hasToken := false

	for i := 0; i < len(s); i++ {
		c := s[i]
		switch {
		case inSingle:
			if c == '\'' {
				inSingle = false
			} else {
				cur.WriteByte(c)
			}
		case inDouble:
			if c == '"' {
				inDouble = false
			} else {
				cur.WriteByte(c)
			}
		default:
			switch c {
			case '\'':
				inSingle = true
				hasToken = true
			case '"':
				inDouble = true
				hasToken = true
			case ' ', '\t':
				if hasToken {
					tokens = append(tokens, cur.String())
					cur.Reset()
					hasToken = false
				}
			default:
				cur.WriteByte(c)
				hasToken = true
			}
		}
	}
	if inSingle || inDouble {
		return "", nil, false
	}
	if hasToken {
		tokens = append(tokens, cur.String())
	}
	if len(tokens) == 0 {
		return "", nil, false
	}
	return tokens[0], tokens[1:], true
}

func isNpxCommand(cmd string) bool {
	base := strings.ToLower(filepath.Base(strings.TrimSpace(cmd)))
	return base == "npx" || base == "npx.cmd" || base == "npx.exe"
}

func parseUnpinnedNpxPackage(args []string) (pkgName string, extraArgs []string, ok bool) {
	idx := 0
	for idx < len(args) {
		a := args[idx]
		switch a {
		case "-y", "--yes", "-q", "--quiet", "--no", "--no-install":
			idx++
		case "--":
			idx++
			goto doneFlags
		default:
			if strings.HasPrefix(a, "-") {
				return "", nil, false
			}
			goto doneFlags
		}
	}

doneFlags:
	if idx >= len(args) {
		return "", nil, false
	}
	spec := strings.TrimSpace(args[idx])
	if spec == "" {
		return "", nil, false
	}
	// If user explicitly pinned a version/tag (e.g. pkg@latest or @scope/pkg@2.13.0), keep npx.
	checkFrom := 0
	if strings.HasPrefix(spec, "@") {
		slash := strings.IndexByte(spec, '/')
		if slash <= 1 || slash == len(spec)-1 {
			return "", nil, false
		}
		checkFrom = slash + 1
	}
	if strings.Contains(spec[checkFrom:], "@") {
		return "", nil, false
	}
	return spec, append([]string(nil), args[idx+1:]...), true
}

func (s *ACPService) resolveLaunchCommand(rawCmd string, rawArgs []string) (string, []string) {
	cmdName := strings.TrimSpace(rawCmd)
	args := append([]string(nil), rawArgs...)

	// Split single-line MarkGo-style commands (e.g. "npx -y @agentclientprotocol/codex-acp")
	// so we can apply local fast-path resolution and clean non-shell stdio launching.
	splitFromSingleLine := false
	origSingleLine := cmdName
	if len(args) == 0 && strings.ContainsAny(cmdName, " \t") {
		if splitExe, splitArgs, ok := splitSimpleCommandLine(cmdName); ok {
			cmdName = splitExe
			args = splitArgs
			splitFromSingleLine = true
		}
	}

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
					args = append([]string(nil), ag.Args...)
					break
				}
			}
		}
	}

	// Fast-path `npx -y <pkg>` to a globally installed binary or intact `_npx` cache JS entry
	// so cold starts stay sub-second and don't silently hang downloading multi-100MB updates.
	if isNpxCommand(cmdName) {
		if pkgName, extraArgs, ok := parseUnpinnedNpxPackage(args); ok {
			if binName, hasBin := knownNpxPackageBins[pkgName]; hasBin {
				if p, err := exec.LookPath(binName); err == nil {
					return p, extraArgs
				}
			}
			if nodePath, err := exec.LookPath("node"); err == nil {
				if cachedEntry := findValidCachedNpxPackageBin(pkgName); cachedEntry != "" {
					return nodePath, append([]string{cachedEntry}, extraArgs...)
				}
			}
		}
	}

	// On non-Windows desktop launchers (e.g. macOS Finder), if a single-line command's executable
	// isn't on the stripped GUI PATH, keep the original string so proc_other.go runs via login shell.
	if splitFromSingleLine && runtime.GOOS != "windows" {
		if _, err := exec.LookPath(cmdName); err != nil {
			return origSingleLine, nil
		}
	}

	return cmdName, args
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
	myGen := s.disconnectAndBumpGen()

	cmdName, args := s.resolveLaunchCommand(cfg.Command, cfg.Args)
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
	if s.connectGen != myGen {
		s.mu.Unlock()
		return s.GetStatus(), context.Canceled
	}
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

	// Register the running subprocess immediately so Disconnect / Shutdown / a newer Connect
	// can cancel and terminate it even while Initialize or NewSession is still in flight.
	s.mu.Lock()
	if s.connectGen != myGen {
		s.mu.Unlock()
		procCancel()
		killProcessTree(cmd)
		go func() { _ = cmd.Wait() }()
		return s.GetStatus(), context.Canceled
	}
	s.cmd = cmd
	s.procCancel = procCancel
	s.mu.Unlock()

	go s.streamStderr(stderr)

	bridge := &clientBridge{svc: s}
	conn := acp.NewClientSideConnection(bridge, stdin, stdout)

	initCtx, initCancel := context.WithTimeout(procCtx, 120*time.Second)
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
		return s.abortConnect(myGen, procCancel, cmd, fmt.Errorf("ACP Initialize 失败: %w%s", err, s.stderrTail()))
	}

	mcpServers, mcpAttached := resolveMCPServers(cfg)
	sessCtx, sessCancel := context.WithTimeout(procCtx, 45*time.Second)
	defer sessCancel()

	sessResp, err := conn.NewSession(sessCtx, acp.NewSessionRequest{
		Cwd:        workDir,
		McpServers: mcpServers,
	})
	if err != nil && mcpAttached && procCtx.Err() == nil {
		// Graceful fallback without MCP using a fresh timeout context in case MCP startup timed out.
		fallbackCtx, fallbackCancel := context.WithTimeout(procCtx, 30*time.Second)
		defer fallbackCancel()
		sessResp, err = conn.NewSession(fallbackCtx, acp.NewSessionRequest{
			Cwd:        workDir,
			McpServers: []acp.McpServer{},
		})
		if err == nil {
			mcpAttached = false
		}
	}
	if err != nil {
		return s.abortConnect(myGen, procCancel, cmd, fmt.Errorf("ACP NewSession 失败: %w%s", err, s.stderrTail()))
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
	if s.connectGen != myGen {
		s.mu.Unlock()
		procCancel()
		killProcessTree(cmd)
		go func() { _ = cmd.Wait() }()
		return s.GetStatus(), context.Canceled
	}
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

func (s *ACPService) abortConnect(gen uint64, procCancel context.CancelFunc, cmd *exec.Cmd, err error) (model.ACPStatus, error) {
	if procCancel != nil {
		procCancel()
	}
	if cmd != nil && cmd.Process != nil {
		killProcessTree(cmd)
		go func() { _ = cmd.Wait() }()
	}

	s.mu.Lock()
	stillCurrent := s.connectGen == gen
	if stillCurrent {
		if s.cmd == cmd {
			s.cmd = nil
		}
		s.conn = nil
		s.procCancel = nil
	}
	s.mu.Unlock()

	if !stillCurrent {
		return s.GetStatus(), context.Canceled
	}
	return s.setErrorStatus(err)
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
		fallbackCtx, fallbackCancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer fallbackCancel()
		sessResp, err = conn.NewSession(fallbackCtx, acp.NewSessionRequest{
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
	s.tools = make(map[string]cachedToolInfo)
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
	_ = s.disconnectAndBumpGen()
	return nil
}

func (s *ACPService) disconnectAndBumpGen() uint64 {
	s.mu.Lock()
	s.connectGen++
	gen := s.connectGen
	procCancel := s.procCancel
	promptCancel := s.promptCancel
	cmd := s.cmd
	waiters := s.permissions
	s.permissions = make(map[string]*permissionWaiter)
	s.tools = make(map[string]cachedToolInfo)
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
		killProcessTree(cmd)
	}

	s.emit(model.ACPEvent{
		Type:   "status",
		Status: &statusCopy,
	})
	return gen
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

// SetEventSink registers an optional callback to observe all emitted ACP events (used by ProviderService).
func (s *ACPService) SetEventSink(fn func(model.ACPEvent)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.eventSink = fn
}

func (s *ACPService) emit(evt model.ACPEvent) {
	s.mu.Lock()
	app := s.app
	sink := s.eventSink
	s.mu.Unlock()
	if sink != nil {
		sink(evt)
	}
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
		callID := string(u.ToolCall.ToolCallId)
		name := ""
		if u.ToolCall.Name != nil {
			name = strings.TrimSpace(*u.ToolCall.Name)
		}
		kind := string(u.ToolCall.Kind)
		status := string(u.ToolCall.Status)
		title := resolveToolTitle(u.ToolCall.Title, name, kind, callID, u.ToolCall.RawInput)
		detail := summarizeToolDetail(u.ToolCall.RawInput, u.ToolCall.RawOutput, u.ToolCall.Content)

		b.svc.mu.Lock()
		if b.svc.tools == nil {
			b.svc.tools = make(map[string]cachedToolInfo)
		}
		b.svc.tools[callID] = cachedToolInfo{
			Title:  title,
			Kind:   kind,
			Status: status,
			Detail: detail,
		}
		b.svc.mu.Unlock()

		b.svc.emit(model.ACPEvent{
			Type:       "tool_call",
			SessionID:  sid,
			ToolCallID: callID,
			ToolTitle:  title,
			ToolKind:   kind,
			ToolStatus: status,
			ToolDetail: detail,
		})
	case u.ToolCallUpdate != nil:
		callID := string(u.ToolCallUpdate.ToolCallId)
		status := ""
		if st, ok := u.ToolCallUpdate.Status.Value(); ok {
			status = string(st)
		}
		rawTitle := ""
		if t, ok := u.ToolCallUpdate.Title.Value(); ok {
			rawTitle = strings.TrimSpace(t)
		}
		rawName := ""
		if nm, ok := u.ToolCallUpdate.Name.Value(); ok {
			rawName = strings.TrimSpace(nm)
		}
		rawKind := ""
		if k, ok := u.ToolCallUpdate.Kind.Value(); ok {
			rawKind = string(k)
		}
		var rawIn, rawOut json.RawMessage
		if in, ok := u.ToolCallUpdate.RawInput.Value(); ok {
			rawIn = in
		}
		if out, ok := u.ToolCallUpdate.RawOutput.Value(); ok {
			rawOut = out
		}
		var content []acp.ToolCallContent
		if c, ok := u.ToolCallUpdate.Content.Value(); ok {
			content = c
		}

		b.svc.mu.Lock()
		if b.svc.tools == nil {
			b.svc.tools = make(map[string]cachedToolInfo)
		}
		prev := b.svc.tools[callID]
		kind := prev.Kind
		if rawKind != "" {
			kind = rawKind
		}
		title := prev.Title
		if rawTitle != "" || rawName != "" {
			title = resolveToolTitle(rawTitle, rawName, kind, callID, rawIn)
		} else if title == "" {
			title = resolveToolTitle("", "", kind, callID, rawIn)
		}
		if status == "" {
			status = prev.Status
		}
		detail := summarizeToolDetail(rawIn, rawOut, content)
		if detail == "" {
			detail = prev.Detail
		}
		b.svc.tools[callID] = cachedToolInfo{
			Title:  title,
			Kind:   kind,
			Status: status,
			Detail: detail,
		}
		b.svc.mu.Unlock()

		b.svc.emit(model.ACPEvent{
			Type:       "tool_update",
			SessionID:  sid,
			ToolCallID: callID,
			ToolTitle:  title,
			ToolKind:   kind,
			ToolStatus: status,
			ToolDetail: detail,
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

func resolveToolTitle(title, name, kind, callID string, rawInput json.RawMessage) string {
	clean := func(s string) string {
		s = strings.TrimSpace(s)
		if s == "" {
			return ""
		}
		for _, prefix := range []string{"mcp__stock-sdk__", "mcp.stock-sdk.", "stock-sdk:"} {
			if strings.HasPrefix(strings.ToLower(s), prefix) {
				s = "stock-sdk · " + strings.TrimSpace(s[len(prefix):])
				break
			}
		}
		return s
	}
	if t := clean(title); t != "" {
		return t
	}
	if n := clean(name); n != "" {
		return n
	}
	if len(rawInput) > 0 {
		var m map[string]any
		if json.Unmarshal(rawInput, &m) == nil {
			for _, key := range []string{"command", "cmd", "tool", "query", "symbol", "path"} {
				if v, ok := m[key].(string); ok && strings.TrimSpace(v) != "" {
					return truncateRunes(strings.TrimSpace(v), 72)
				}
			}
		}
	}
	lowerID := strings.ToLower(strings.TrimSpace(callID))
	if strings.HasPrefix(lowerID, "guardian_assessment") {
		return "安全评估"
	}
	switch strings.ToLower(strings.TrimSpace(kind)) {
	case "read":
		return "读取数据"
	case "fetch":
		return "拉取行情"
	case "search":
		return "检索信息"
	case "execute":
		return "执行命令"
	case "think":
		return "推理校验"
	case "edit":
		return "编辑文件"
	default:
		return "工具调用"
	}
}

func summarizeToolDetail(rawInput, rawOutput json.RawMessage, content []acp.ToolCallContent) string {
	var parts []string
	if s := compactRawJSON(rawInput, 360); s != "" {
		parts = append(parts, "输入: "+s)
	}
	for _, c := range content {
		if c.Content != nil && c.Content.Content.Text != nil {
			txt := strings.TrimSpace(c.Content.Content.Text.Text)
			if txt != "" {
				parts = append(parts, truncateRunes(txt, 500))
				break
			}
		}
	}
	if len(parts) <= 1 {
		if s := compactRawJSON(rawOutput, 420); s != "" {
			parts = append(parts, "输出: "+s)
		}
	}
	return strings.Join(parts, "\n")
}

func compactRawJSON(raw json.RawMessage, maxRunes int) string {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" || trimmed == "null" || trimmed == "{}" || trimmed == "[]" {
		return ""
	}
	var obj any
	if err := json.Unmarshal(raw, &obj); err == nil {
		if b, err := json.Marshal(obj); err == nil {
			trimmed = string(b)
		}
	}
	return truncateRunes(trimmed, maxRunes)
}

func truncateRunes(s string, max int) string {
	r := []rune(s)
	if len(r) <= max {
		return s
	}
	return string(r[:max]) + "…"
}
