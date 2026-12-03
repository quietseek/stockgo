//go:build !ios && !android

package acpclient

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"stockgo/internal/model"
)

func TestDetectEnvironmentAndWorkspace(t *testing.T) {
	svc := NewACPService()
	env := svc.DetectEnvironment()
	if len(env.Agents) == 0 {
		t.Fatalf("expected detected agent presets")
	}
	t.Logf("DefaultWorkDir: %s", env.DefaultWorkDir)
	for _, a := range env.Agents {
		t.Logf("Agent: id=%s available=%v cmd=%s args=%v path=%s", a.ID, a.Available, a.Command, a.Args, a.Path)
	}
	t.Logf("StockMCP: available=%v cmd=%s args=%v", env.StockMCPAvailable, env.StockMCPCommand, env.StockMCPArgs)
}

func TestSplitSimpleCommandLine(t *testing.T) {
	exe, args, ok := splitSimpleCommandLine("npx -y @agentclientprotocol/codex-acp")
	if !ok || exe != "npx" || len(args) != 2 || args[0] != "-y" || args[1] != "@agentclientprotocol/codex-acp" {
		t.Fatalf("unexpected split result: ok=%v exe=%q args=%v", ok, exe, args)
	}

	exe, args, ok = splitSimpleCommandLine(`"C:\Program Files\nodejs\node.exe" "C:\my app\index.js" --acp`)
	if !ok || exe != `C:\Program Files\nodejs\node.exe` || len(args) != 2 || args[0] != `C:\my app\index.js` || args[1] != "--acp" {
		t.Fatalf("unexpected quoted split result: ok=%v exe=%q args=%v", ok, exe, args)
	}

	if _, _, ok := splitSimpleCommandLine("echo hi && npx -y @agentclientprotocol/codex-acp"); ok {
		t.Fatalf("expected shell expression with && to fall back to shell")
	}
}

func TestParseUnpinnedNpxPackage(t *testing.T) {
	pkg, extra, ok := parseUnpinnedNpxPackage([]string{"-y", "@agentclientprotocol/codex-acp"})
	if !ok || pkg != "@agentclientprotocol/codex-acp" || len(extra) != 0 {
		t.Fatalf("unexpected parse: ok=%v pkg=%q extra=%v", ok, pkg, extra)
	}

	pkg, extra, ok = parseUnpinnedNpxPackage([]string{"-y", "@google/gemini-cli", "--acp"})
	if !ok || pkg != "@google/gemini-cli" || len(extra) != 1 || extra[0] != "--acp" {
		t.Fatalf("unexpected parse with extra args: ok=%v pkg=%q extra=%v", ok, pkg, extra)
	}

	if _, _, ok := parseUnpinnedNpxPackage([]string{"-y", "@agentclientprotocol/codex-acp@latest"}); ok {
		t.Fatalf("expected pinned @latest spec to skip fast-path")
	}
}

func TestFindValidCachedNpxPackageBinSkipsCorruptCodexCache(t *testing.T) {
	root := t.TempDir()

	// Cache 1: Half-extracted codex-win32-x64 missing package.json
	corruptDir := filepath.Join(root, "corrupt")
	corruptPkg := filepath.Join(corruptDir, "node_modules", "@agentclientprotocol", "codex-acp")
	if err := os.MkdirAll(filepath.Join(corruptPkg, "dist"), 0o755); err != nil {
		t.Fatal(err)
	}
	_ = os.WriteFile(filepath.Join(corruptPkg, "package.json"), []byte(`{"name":"@agentclientprotocol/codex-acp","bin":{"codex-acp":"dist/index.js"}}`), 0o644)
	_ = os.WriteFile(filepath.Join(corruptPkg, "dist", "index.js"), []byte("console.log('hi')"), 0o644)

	if got := findValidCachedNpxPackageBinInRoots("@agentclientprotocol/codex-acp", []string{root}); got != "" {
		t.Fatalf("expected corrupt codex-acp cache without native binary to be skipped, got %q", got)
	}

	// Cache 2: Intact codex-acp with platform binary + package.json
	goodDir := filepath.Join(root, "good")
	goodPkg := filepath.Join(goodDir, "node_modules", "@agentclientprotocol", "codex-acp")
	if err := os.MkdirAll(filepath.Join(goodPkg, "dist"), 0o755); err != nil {
		t.Fatal(err)
	}
	_ = os.WriteFile(filepath.Join(goodPkg, "package.json"), []byte(`{"name":"@agentclientprotocol/codex-acp","bin":{"codex-acp":"dist/index.js"}}`), 0o644)
	wantEntry := filepath.Join(goodPkg, "dist", "index.js")
	_ = os.WriteFile(wantEntry, []byte("console.log('hi')"), 0o644)

	platPkg, triple, binName := codexPlatformTarget(runtime.GOOS, runtime.GOARCH)
	if platPkg != "" {
		platDir := filepath.Join(goodDir, "node_modules", "@openai", platPkg)
		if err := os.MkdirAll(filepath.Join(platDir, "vendor", triple, "bin"), 0o755); err != nil {
			t.Fatal(err)
		}
		_ = os.WriteFile(filepath.Join(platDir, "package.json"), []byte(`{"name":"@openai/`+platPkg+`"}`), 0o644)
		_ = os.WriteFile(filepath.Join(platDir, "vendor", triple, "bin", binName), []byte("stub"), 0o644)
	}

	got := findValidCachedNpxPackageBinInRoots("@agentclientprotocol/codex-acp", []string{root})
	if got != wantEntry {
		t.Fatalf("expected intact entry %q, got %q", wantEntry, got)
	}
}

func TestDisconnectCancelsInFlightConnect(t *testing.T) {
	svc := NewACPService()
	workDir := filepath.Join(t.TempDir(), DefaultACPProjectName)

	// Start a silent long-lived subprocess that never answers ACP initialize.
	cmd := "node"
	args := []string{"-e", "setInterval(() => {}, 10000)"}
	if _, err := os.Stat(workDir); err == nil {
		_ = os.RemoveAll(workDir)
	}

	errCh := make(chan error, 1)
	go func() {
		_, err := svc.Connect(model.ACPConfig{
			AgentPreset: "custom",
			Command:     cmd,
			Args:        args,
			WorkDir:     workDir,
		})
		errCh <- err
	}()

	// Wait briefly for subprocess to register, then Disconnect while Initialize is in flight.
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		svc.mu.Lock()
		started := svc.cmd != nil
		svc.mu.Unlock()
		if started {
			break
		}
		time.Sleep(25 * time.Millisecond)
	}

	if err := svc.Disconnect(); err != nil {
		t.Fatalf("Disconnect returned error: %v", err)
	}

	select {
	case err := <-errCh:
		if err == nil {
			t.Fatalf("expected in-flight Connect to fail after Disconnect")
		}
	case <-time.After(5 * time.Second):
		t.Fatalf("Connect did not abort promptly after Disconnect")
	}
}

func TestConnectCodexACPLive(t *testing.T) {
	if os.Getenv("STOCKGO_LIVE_ACP_TEST") != "1" {
		t.Skip("set STOCKGO_LIVE_ACP_TEST=1 to run live codex-acp handshake test")
	}

	svc := NewACPService()
	workDir := filepath.Join(t.TempDir(), DefaultACPProjectName)

	// Exercise the exact MarkGo-style single-line command persisted in user settings.
	start := time.Now()
	status, err := svc.Connect(model.ACPConfig{
		AgentPreset:          "codex",
		Command:              "npx -y @agentclientprotocol/codex-acp",
		Args:                 []string{},
		WorkDir:              workDir,
		AttachStockMCP:       true,
		AutoApproveReadTools: true,
	})
	if err != nil {
		t.Fatalf("Connect(codex) failed after %v: %v", time.Since(start), err)
	}
	defer svc.Disconnect()

	t.Logf("Connected in %v! agent=%s version=%s cmd=%s sessionId=%s mcpAttached=%v",
		time.Since(start), status.AgentName, status.AgentVersion, status.Command, status.SessionID, status.MCPAttached)
	if !status.Connected || status.SessionID == "" {
		t.Fatalf("expected connected status with sessionId, got %+v", status)
	}
	if strings.Contains(strings.ToLower(status.Command), "cmd.exe") {
		t.Fatalf("expected direct fast-path without cmd.exe wrapper, got %q", status.Command)
	}
}
