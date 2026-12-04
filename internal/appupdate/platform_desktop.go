//go:build !ios && !android

package appupdate

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/wailsapp/wails/v3/pkg/application"

	"stockgo/internal/update"
)

func updateCachePath(appName string) string {
	if cfgDir, err := os.UserConfigDir(); err == nil && cfgDir != "" {
		return filepath.Join(cfgDir, appName, "update-cache.json")
	}
	return ""
}

func openExternalURL(app *application.App, rawURL string) error {
	if app != nil {
		return app.Browser.OpenURL(rawURL)
	}
	return errors.New("应用尚未初始化")
}

func relaunchUpdatedApp() {
	if runtime.GOOS == "darwin" {
		if bundle := appBundle(); bundle != "" {
			_ = exec.Command("open", "-n", bundle).Start()
			return
		}
	}
	if exe, err := os.Executable(); err == nil && exe != "" {
		_ = exec.Command(exe).Start()
	}
}

func prepareDownloadDest(filename string) (string, func(), error) {
	dir, err := os.MkdirTemp("", "stockgo-update-")
	if err != nil {
		return "", nil, err
	}
	dest := filepath.Join(dir, filepath.Base(filename))
	return dest, func() { _ = os.RemoveAll(dir) }, nil
}

func runPlatformInstall(kind update.Kind, dest string) (bool, bool, error) {
	switch kind {
	case update.KindWindows:
		return true, false, installWindows(dest)
	case update.KindMac:
		if err := installMac(dest); err != nil {
			return false, false, err
		}
		return true, true, nil
	case update.KindDeb:
		if out, err := exec.Command("pkexec", "dpkg", "-i", dest).CombinedOutput(); err != nil {
			return false, false, fmt.Errorf("安装失败：%s", strings.TrimSpace(string(out)+" "+err.Error()))
		}
		return true, true, nil
	default:
		return false, false, errors.New("当前安装方式不支持自动更新，请前往下载页手动安装")
	}
}

func appBundle() string {
	exe, err := os.Executable()
	if err != nil {
		return ""
	}
	if i := strings.Index(exe, ".app/"); i >= 0 {
		return exe[:i+4]
	}
	return ""
}

func installKind() update.Kind {
	exe, err := os.Executable()
	if err != nil {
		return ""
	}
	switch runtime.GOOS {
	case "darwin":
		if appBundle() != "" {
			return update.KindMac
		}
	case "windows":
		if _, err := os.Stat(filepath.Join(filepath.Dir(exe), "uninstall.exe")); err == nil {
			return update.KindWindows
		}
	case "linux":
		if strings.HasPrefix(exe, "/usr/") {
			if _, err := exec.LookPath("dpkg"); err == nil {
				return update.KindDeb
			}
		}
	}
	return ""
}

func installWindows(setup string) error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	q := func(s string) string { return "'" + strings.ReplaceAll(s, "'", "''") + "'" }
	script := fmt.Sprintf(
		"Wait-Process -Id %d -Timeout 30 -ErrorAction SilentlyContinue; try { Start-Process -FilePath %s -ArgumentList '/S' -WindowStyle Hidden -Wait } finally { if (Test-Path -LiteralPath %s) { Start-Process -FilePath %s } }",
		os.Getpid(), q(setup), q(exe), q(exe),
	)
	cmd := exec.Command("powershell", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script)
	hideConsole(cmd)
	if err := cmd.Start(); err != nil {
		return err
	}
	return cmd.Process.Release()
}

func installMac(dmg string) error {
	target := appBundle()
	if target == "" {
		return errors.New("找不到当前应用的位置")
	}
	mount, err := os.MkdirTemp("", "stockgo-dmg-")
	if err != nil {
		return err
	}
	if out, err := exec.Command("hdiutil", "attach", "-nobrowse", "-readonly", "-noautoopen", "-mountpoint", mount, dmg).CombinedOutput(); err != nil {
		return fmt.Errorf("无法打开安装包：%s", strings.TrimSpace(string(out)))
	}
	defer exec.Command("hdiutil", "detach", "-force", mount).Run()
	apps, _ := filepath.Glob(filepath.Join(mount, "*.app"))
	if len(apps) == 0 {
		return errors.New("安装包中没有找到应用")
	}
	staging, old := target+".update", target+".old"
	_ = os.RemoveAll(staging)
	_ = os.RemoveAll(old)
	if out, err := exec.Command("ditto", apps[0], staging).CombinedOutput(); err != nil {
		_ = os.RemoveAll(staging)
		return fmt.Errorf("没有权限写入 %s，请手动安装：%s", filepath.Dir(target), strings.TrimSpace(string(out)))
	}
	if err := os.Rename(target, old); err != nil {
		_ = os.RemoveAll(staging)
		return fmt.Errorf("无法替换应用：%v", err)
	}
	if err := os.Rename(staging, target); err != nil {
		_ = os.Rename(old, target)
		return fmt.Errorf("无法替换应用：%v", err)
	}
	_ = os.RemoveAll(old)
	_ = exec.Command("xattr", "-dr", "com.apple.quarantine", target).Run()
	return nil
}
