//go:build ios || android

package appupdate

import (
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/wailsapp/wails/v3/pkg/application"

	"stockgo/internal/update"
)

const androidInstallURIPrefix = "stockgo-install://apk?name="

func updateCachePath(appName string) string {
	if base := strings.TrimSpace(application.Mobile.StoragePath()); base != "" {
		return filepath.Join(base, appName, "update-cache.json")
	}
	if tmp := os.TempDir(); tmp != "" {
		return filepath.Join(tmp, appName, "update-cache.json")
	}
	return ""
}

func openExternalURL(app *application.App, rawURL string) error {
	application.Mobile.OpenURL(rawURL)
	if app != nil {
		return nil
	}
	return nil
}

func installKind() update.Kind {
	if runtime.GOOS == "android" && runtime.GOARCH == "arm64" {
		return update.KindAndroidArm64
	}
	return ""
}

func prepareDownloadDest(filename string) (string, func(), error) {
	base := strings.TrimSpace(application.Mobile.StoragePath())
	if base == "" {
		return "", nil, errors.New("无法获取应用存储目录，请前往发布页手动更新")
	}
	safeName := filepath.Base(strings.TrimSpace(filename))
	if safeName == "" || safeName == "." || safeName == ".." || !strings.HasSuffix(strings.ToLower(safeName), ".apk") {
		return "", nil, errors.New("安装包文件名无效")
	}

	updatesDir := filepath.Join(base, "updates")
	if err := os.MkdirAll(updatesDir, 0o755); err != nil {
		return "", nil, err
	}
	// Clean up stale APK files from previous update attempts to save storage.
	if entries, err := os.ReadDir(updatesDir); err == nil {
		for _, entry := range entries {
			if entry.IsDir() {
				continue
			}
			if strings.HasSuffix(strings.ToLower(entry.Name()), ".apk") {
				_ = os.Remove(filepath.Join(updatesDir, entry.Name()))
			}
		}
	}

	dest := filepath.Join(updatesDir, safeName)
	return dest, func() { _ = os.Remove(dest) }, nil
}

func runPlatformInstall(kind update.Kind, dest string) (bool, bool, error) {
	if kind != update.KindAndroidArm64 {
		return false, false, errors.New("当前移动平台不支持应用内覆盖安装，请前往发布页手动更新")
	}
	info, err := os.Stat(dest)
	if err != nil || info.IsDir() || info.Size() <= 0 {
		return false, false, errors.New("安装包不存在或已损坏，请重试")
	}
	installURI := androidInstallURIPrefix + url.QueryEscape(filepath.Base(dest))
	application.Mobile.OpenURL(installURI)
	return false, false, nil
}

func relaunchUpdatedApp() {}
