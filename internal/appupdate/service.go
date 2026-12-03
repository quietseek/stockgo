package appupdate

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"runtime/debug"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"

	"stockgo/internal/update"
)

// EventNameUpdateProgress is emitted during in-app update download and installation.
const EventNameUpdateProgress = "update:progress"

// AppInfo exposes application build & runtime metadata to the About dialog.
type AppInfo struct {
	Name        string `json:"name"`
	Version     string `json:"version"`
	Wails       string `json:"wails"`
	Go          string `json:"go"`
	Platform    string `json:"platform"`
	Arch        string `json:"arch"`
	Homepage    string `json:"homepage"`
	ReleasesURL string `json:"releasesUrl"`
	InstallKind string `json:"installKind"`
}

// UpdateProgress describes the current download or install stage.
type UpdateProgress struct {
	Phase    string `json:"phase"` // "download" | "install"
	Received int64  `json:"received"`
	Total    int64  `json:"total"`
}

// InstallResult reports whether starting the update installation succeeded.
type InstallResult struct {
	OK    bool   `json:"ok"`
	Error string `json:"error,omitempty"`
}

// Service manages application info, external link opening, and MarkGo-style in-app updates.
type Service struct {
	mu       sync.Mutex
	app      *application.App
	appName  string
	version  string
	checker  *update.Checker
	updating atomic.Bool
	relaunch atomic.Bool
}

// NewService creates a new appupdate Service with persisted update metadata caching.
func NewService(appName, version string) *Service {
	cachePath := ""
	if cfgDir, err := os.UserConfigDir(); err == nil && cfgDir != "" {
		cachePath = filepath.Join(cfgDir, appName, "update-cache.json")
	}
	return &Service{
		appName: appName,
		version: version,
		checker: update.NewChecker(cachePath),
	}
}

// BindApp attaches the Wails3 application for event emission, browser opening, and quitting.
func (s *Service) BindApp(app *application.App) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.app = app
}

// GetAppInfo returns version, runtime, and repository links for the About dialog.
func (s *Service) GetAppInfo() AppInfo {
	wailsVer := "v3"
	if bi, ok := debug.ReadBuildInfo(); ok {
		for _, dep := range bi.Deps {
			if dep.Path == "github.com/wailsapp/wails/v3" && dep.Version != "" {
				wailsVer = dep.Version
				break
			}
		}
	}
	return AppInfo{
		Name:        s.appName,
		Version:     s.version,
		Wails:       wailsVer,
		Go:          strings.TrimPrefix(runtime.Version(), "go"),
		Platform:    runtime.GOOS,
		Arch:        runtime.GOARCH,
		Homepage:    update.RepoURL,
		ReleasesURL: update.RepoURL + "/releases",
		InstallKind: string(installKind()),
	}
}

// OpenExternal opens an http(s) URL in the OS default browser.
func (s *Service) OpenExternal(rawURL string) error {
	trimmed := strings.TrimSpace(rawURL)
	if !strings.HasPrefix(trimmed, "https://") && !strings.HasPrefix(trimmed, "http://") {
		return errors.New("仅支持打开 http/https 链接")
	}
	s.mu.Lock()
	app := s.app
	s.mu.Unlock()
	if app != nil {
		return app.Browser.OpenURL(trimmed)
	}
	return errors.New("应用尚未初始化")
}

// CheckUpdate checks for a newer StockGo release (using 6h cache for background checks).
func (s *Service) CheckUpdate(manual bool, customURL string) update.Check {
	return s.checker.Check(s.version, installKind(), manual, customURL)
}

// InstallUpdate downloads and installs the latest release, then exits & relaunches the app.
func (s *Service) InstallUpdate(customURL string) InstallResult {
	if !s.updating.CompareAndSwap(false, true) {
		return InstallResult{Error: "正在更新中"}
	}
	if err := s.installUpdate(customURL); err != nil {
		s.updating.Store(false)
		return InstallResult{Error: err.Error()}
	}
	go func() {
		time.Sleep(300 * time.Millisecond)
		s.mu.Lock()
		app := s.app
		s.mu.Unlock()
		if app != nil {
			app.Quit()
		}
	}()
	return InstallResult{OK: true}
}

// RelaunchIfRequested restarts the updated binary after Wails finishes shutting down (macOS/Linux).
func (s *Service) RelaunchIfRequested() {
	if !s.relaunch.Load() {
		return
	}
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

func (s *Service) emitProgress(p UpdateProgress) {
	s.mu.Lock()
	app := s.app
	s.mu.Unlock()
	if app != nil {
		app.Event.Emit(EventNameUpdateProgress, p)
	}
}

func (s *Service) installUpdate(customURL string) error {
	kind := installKind()
	c := s.checker.Check(s.version, kind, true, customURL)
	switch {
	case !c.OK:
		return errors.New(c.Error)
	case !c.HasUpdate:
		return errors.New("已是最新版本")
	case c.Asset == nil:
		return errors.New("当前安装方式不支持自动更新，请前往下载页手动安装")
	}

	dir, err := os.MkdirTemp("", "stockgo-update-")
	if err != nil {
		return err
	}
	dest := filepath.Join(dir, filepath.Base(c.Asset.Name))
	err = update.Download(c.Asset.URL, dest, func(received, total int64) {
		s.emitProgress(UpdateProgress{Phase: "download", Received: received, Total: total})
	})
	if err != nil {
		_ = os.RemoveAll(dir)
		return err
	}

	s.emitProgress(UpdateProgress{Phase: "install"})
	time.Sleep(600 * time.Millisecond)

	switch kind {
	case update.KindWindows:
		return installWindows(dest)
	case update.KindMac:
		if err := installMac(dest); err != nil {
			return err
		}
	case update.KindDeb:
		if out, err := exec.Command("pkexec", "dpkg", "-i", dest).CombinedOutput(); err != nil {
			return fmt.Errorf("安装失败：%s", strings.TrimSpace(string(out)+" "+err.Error()))
		}
	}
	s.relaunch.Store(true)
	return nil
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
