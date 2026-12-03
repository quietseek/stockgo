//go:build !windows

package acpclient

import (
	"context"
	"os/exec"
)

func buildPlatformCommand(ctx context.Context, command string, args []string) *exec.Cmd {
	return exec.CommandContext(ctx, command, args...)
}
