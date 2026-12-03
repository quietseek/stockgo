//go:build ios || android

package appupdate

import (
	"errors"
	"os"
	"path/filepath"
	"strings"

	"github.com/wailsapp/wails/v3/pkg/application"

	"stockgo/internal/update"
)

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
	return ""
}

func runPlatformInstall(_ update.Kind, _ string) (bool, error) {
	return false, errors.New("移动端不支持应用内覆盖安装，请前往发布页手动更新")
}

func relaunchUpdatedApp() {}
