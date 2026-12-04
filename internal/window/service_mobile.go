//go:build ios || android

package window

import (
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"

	"stockgo/internal/model"
)

// WindowService provides mobile-safe no-op implementations for desktop window
// management RPCs so Wails bindings remain identical across desktop and mobile.
type WindowService struct {
	mu  sync.Mutex
	app *application.App
	win *application.WebviewWindow
}

// NewWindowService creates a mobile no-op WindowService.
func NewWindowService() *WindowService {
	return &WindowService{}
}

// BindApp attaches the Wails3 application.
func (s *WindowService) BindApp(app *application.App) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.app = app
}

// BindWindow attaches the primary Wails3 window after creation.
func (s *WindowService) BindWindow(w *application.WebviewWindow) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.win = w
}

// BindTray is a no-op on mobile platforms.
func (s *WindowService) BindTray(_ *application.SystemTray) {}

// ConfigureDefaults is a no-op on mobile platforms.
func (s *WindowService) ConfigureDefaults(_ float64, _ string) {}

// Shutdown is a no-op on mobile platforms.
func (s *WindowService) Shutdown() {}

// GetWindowState returns a static mobile window state.
func (s *WindowService) GetWindowState() model.WindowState {
	return model.WindowState{}
}

// SetExpanded is a no-op on mobile platforms.
func (s *WindowService) SetExpanded(_ bool, _ bool) model.WindowState {
	return model.WindowState{}
}

// SyncExpanded is a no-op on mobile platforms.
func (s *WindowService) SyncExpanded(_ bool) model.WindowState {
	return model.WindowState{}
}

// SetSidebarCollapsed is a no-op on mobile platforms.
func (s *WindowService) SetSidebarCollapsed(_ bool) model.WindowState {
	return model.WindowState{}
}

// SetMiniMode is a no-op on mobile platforms.
func (s *WindowService) SetMiniMode(_ bool) model.WindowState {
	return model.WindowState{}
}

// SetMiniLayout is a no-op on mobile platforms.
func (s *WindowService) SetMiniLayout(_ bool, _ int) model.WindowState {
	return model.WindowState{}
}

// FitMiniHeight is a no-op on mobile platforms.
func (s *WindowService) FitMiniHeight(_ int, _ bool) model.WindowState {
	return model.WindowState{}
}

// SetMiniOpacity is a no-op on mobile platforms.
func (s *WindowService) SetMiniOpacity(_ float64) model.WindowState {
	return model.WindowState{}
}

// SetBossKey is a no-op on mobile platforms.
func (s *WindowService) SetBossKey(_ string) model.WindowState {
	return model.WindowState{}
}

// ToggleBossHide is a no-op on mobile platforms.
func (s *WindowService) ToggleBossHide() model.WindowState {
	return model.WindowState{}
}

// HideToTray is a no-op on mobile platforms.
func (s *WindowService) HideToTray() model.WindowState {
	return model.WindowState{}
}

// SetAlwaysOnTop is a no-op on mobile platforms.
func (s *WindowService) SetAlwaysOnTop(_ bool) model.WindowState {
	return model.WindowState{}
}

// Minimise is a no-op on mobile platforms.
func (s *WindowService) Minimise() {}

// ToggleMaximise is a no-op on mobile platforms.
func (s *WindowService) ToggleMaximise() model.WindowState {
	return model.WindowState{}
}

// Close is a no-op on mobile platforms (iOS/Android manage app lifecycle natively).
func (s *WindowService) Close() {}
