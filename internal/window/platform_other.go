//go:build !windows && !ios && !android

package window

import "github.com/wailsapp/wails/v3/pkg/application"

func nativeOpacitySupported() bool {
	return false
}

func setNativeWindowOpacity(_ *application.WebviewWindow, _ float64) bool {
	return false
}

type bossHotkeyManager struct{}

func newBossHotkeyManager() *bossHotkeyManager {
	return &bossHotkeyManager{}
}

func (m *bossHotkeyManager) Register(_ string, _ func()) (bool, error) {
	return false, nil
}

func (m *bossHotkeyManager) Stop() {}
