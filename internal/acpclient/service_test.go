package acpclient

import (
	"os"
	"path/filepath"
	"testing"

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

func TestConnectCodexACPLive(t *testing.T) {
	if os.Getenv("STOCKGO_LIVE_ACP_TEST") != "1" {
		t.Skip("set STOCKGO_LIVE_ACP_TEST=1 to run live codex-acp handshake test")
	}

	svc := NewACPService()
	env := svc.DetectEnvironment()

	var codex *model.DetectedAgent
	for i := range env.Agents {
		if env.Agents[i].ID == "codex" && env.Agents[i].Available {
			codex = &env.Agents[i]
			break
		}
	}
	if codex == nil {
		t.Skip("codex-acp not available on this machine")
	}

	workDir := filepath.Join(t.TempDir(), DefaultACPProjectName)
	status, err := svc.Connect(model.ACPConfig{
		AgentPreset:          "codex",
		Command:              codex.Command,
		Args:                 codex.Args,
		WorkDir:              workDir,
		AttachStockMCP:       true,
		AutoApproveReadTools: true,
	})
	if err != nil {
		t.Fatalf("Connect(codex) failed: %v", err)
	}
	defer svc.Disconnect()

	t.Logf("Connected! agent=%s version=%s sessionId=%s mcpAttached=%v",
		status.AgentName, status.AgentVersion, status.SessionID, status.MCPAttached)
	if !status.Connected || status.SessionID == "" {
		t.Fatalf("expected connected status with sessionId, got %+v", status)
	}
}
