package appupdate

import (
	"errors"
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
	return &Service{
		appName: appName,
		version: version,
		checker: update.NewChecker(updateCachePath(appName)),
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
	return openExternalURL(app, trimmed)
}

// CheckUpdate checks for a newer StockGo release (using 6h cache for background checks).
func (s *Service) CheckUpdate(manual bool, customURL string) update.Check {
	return s.checker.Check(s.version, installKind(), manual, customURL)
}

// InstallUpdate downloads and installs the latest release.
// On desktop it exits & relaunches the app; on Android it hands off the APK to the system installer.
func (s *Service) InstallUpdate(customURL string) InstallResult {
	if !s.updating.CompareAndSwap(false, true) {
		return InstallResult{Error: "正在更新中"}
	}
	shouldQuit, err := s.installUpdate(customURL)
	if err != nil {
		s.updating.Store(false)
		return InstallResult{Error: err.Error()}
	}
	if !shouldQuit {
		s.updating.Store(false)
		return InstallResult{OK: true}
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
	relaunchUpdatedApp()
}

func (s *Service) emitProgress(p UpdateProgress) {
	s.mu.Lock()
	app := s.app
	s.mu.Unlock()
	if app != nil {
		app.Event.Emit(EventNameUpdateProgress, p)
	}
}

func (s *Service) installUpdate(customURL string) (bool, error) {
	kind := installKind()
	c := s.checker.Check(s.version, kind, true, customURL)
	switch {
	case !c.OK:
		return false, errors.New(c.Error)
	case !c.HasUpdate:
		return false, errors.New("已是最新版本")
	case c.Asset == nil:
		return false, errors.New("当前安装方式不支持自动更新，请前往下载页手动安装")
	}

	dest, cleanupOnErr, err := prepareDownloadDest(filepath.Base(c.Asset.Name))
	if err != nil {
		return false, err
	}
	err = update.Download(c.Asset.URL, dest, func(received, total int64) {
		s.emitProgress(UpdateProgress{Phase: "download", Received: received, Total: total})
	})
	if err != nil {
		if cleanupOnErr != nil {
			cleanupOnErr()
		}
		return false, err
	}

	s.emitProgress(UpdateProgress{Phase: "install"})
	if kind != update.KindAndroidArm64 {
		time.Sleep(600 * time.Millisecond)
	}

	shouldQuit, needsRelaunch, err := runPlatformInstall(kind, dest)
	if err != nil {
		return false, err
	}
	if needsRelaunch {
		s.relaunch.Store(true)
	}
	return shouldQuit, nil
}
