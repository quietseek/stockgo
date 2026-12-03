//go:build !windows

package appupdate

import "os/exec"

func hideConsole(_ *exec.Cmd) {}
