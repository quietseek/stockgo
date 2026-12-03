//go:build !windows && !ios && !android

package appupdate

import "os/exec"

func hideConsole(_ *exec.Cmd) {}
