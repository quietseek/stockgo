//go:build !windows && !ios && !android

package acpclient

import (
	"context"
	"os"
	"os/exec"
	"strings"
	"syscall"
	"time"
)

func buildPlatformCommand(ctx context.Context, command string, args []string) *exec.Cmd {
	trimmed := strings.TrimSpace(command)
	// Launch single-line MarkGo-style commands through a login shell so Finder/desktop launchers find npx & node.
	if len(args) == 0 && strings.ContainsAny(trimmed, " \t") {
		shell := os.Getenv("SHELL")
		if shell == "" {
			shell = "/bin/bash"
		}
		cmd := exec.CommandContext(ctx, shell, "-lc", trimmed)
		cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
		return cmd
	}
	cmd := exec.CommandContext(ctx, trimmed, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	return cmd
}

func killProcessTree(cmd *exec.Cmd) {
	if cmd == nil || cmd.Process == nil {
		return
	}
	pid := cmd.Process.Pid
	_ = syscall.Kill(-pid, syscall.SIGTERM)
	go func() {
		time.Sleep(2 * time.Second)
		_ = syscall.Kill(-pid, syscall.SIGKILL)
	}()
}
