//go:build windows

package acpclient

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
)

var npmCmdTargetRe = regexp.MustCompile(`"%dp0%\\([^"]+)"`)

// resolveWindowsExecutable prefers native .exe binaries over .cmd/.ps1 shims on PATH.
func resolveWindowsExecutable(command string) string {
	trimmed := strings.TrimSpace(command)
	if trimmed == "" {
		return trimmed
	}
	// Direct path provided
	if strings.ContainsAny(trimmed, `\/:`) {
		return trimmed
	}

	pathEnv := os.Getenv("PATH")
	dirs := filepath.SplitList(pathEnv)

	// Pass 1: Prefer native .exe across all PATH entries (e.g. C:\Scoop\shims\opencode.exe over opencode.cmd)
	if !strings.HasSuffix(strings.ToLower(trimmed), ".exe") {
		exeName := trimmed + ".exe"
		for _, dir := range dirs {
			if dir == "" {
				continue
			}
			cand := filepath.Join(dir, exeName)
			if st, err := os.Stat(cand); err == nil && !st.IsDir() {
				return cand
			}
		}
	}

	// Pass 2: Standard LookPath
	if p, err := exec.LookPath(trimmed); err == nil {
		return p
	}
	return trimmed
}

func buildPlatformCommand(ctx context.Context, command string, args []string) *exec.Cmd {
	resolved := resolveWindowsExecutable(command)
	ext := strings.ToLower(filepath.Ext(resolved))

	var cmd *exec.Cmd
	switch ext {
	case ".cmd", ".bat":
		// Unwrap standard npm/npx .cmd shims directly to node.exe so NDJSON stdio pipes stay clean.
		if nodeExe, scriptPath, ok := unwrapNodeCmdShim(resolved); ok {
			nodeArgs := append([]string{scriptPath}, args...)
			cmd = exec.CommandContext(ctx, nodeExe, nodeArgs...)
		} else {
			cmdArgs := append([]string{"/d", "/s", "/c", resolved}, args...)
			cmd = exec.CommandContext(ctx, "cmd.exe", cmdArgs...)
		}
	case ".ps1":
		psArgs := append([]string{"-NoProfile", "-ExecutionPolicy", "Bypass", "-File", resolved}, args...)
		cmd = exec.CommandContext(ctx, "powershell.exe", psArgs...)
	default:
		cmd = exec.CommandContext(ctx, resolved, args...)
	}

	cmd.SysProcAttr = &syscall.SysProcAttr{
		HideWindow: true,
	}
	return cmd
}

func unwrapNodeCmdShim(cmdPath string) (string, string, bool) {
	dir := filepath.Dir(cmdPath)
	nodeExe := filepath.Join(dir, "node.exe")
	if _, err := os.Stat(nodeExe); err != nil {
		p, err := exec.LookPath("node")
		if err != nil {
			return "", "", false
		}
		nodeExe = p
	}

	base := strings.ToLower(filepath.Base(cmdPath))
	if base == "npx.cmd" {
		npxCLI := filepath.Join(dir, "node_modules", "npm", "bin", "npx-cli.js")
		if _, err := os.Stat(npxCLI); err == nil {
			return nodeExe, npxCLI, true
		}
	}

	data, err := os.ReadFile(cmdPath)
	if err != nil {
		return "", "", false
	}
	m := npmCmdTargetRe.FindSubmatch(data)
	if len(m) == 2 {
		target := filepath.Join(dir, filepath.FromSlash(string(m[1])))
		if _, err := os.Stat(target); err == nil {
			return nodeExe, target, true
		}
	}
	return "", "", false
}
