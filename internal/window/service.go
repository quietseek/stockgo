//go:build !ios && !android

package window

import (
	"log"
	"math"
	"strings"
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"

	"stockgo/internal/model"
)

const (
	defaultBossKey = "Alt+Q"
	minMiniOpacity = 0.35
	maxMiniOpacity = 1.0

	compactDefaultW = 420
	compactDefaultH = 748
	compactMinW     = 360
	compactMinH     = 540

	expandedDefaultW = 940
	expandedDefaultH = 748
	expandedMinW     = 640

	miniDefaultW  = 328
	miniDefaultH  = 320
	miniMinW      = 264
	miniMinH      = 180
	miniMaxAutoH  = 560
	miniStripMinW = 264
	miniStripDefW = 380
	miniStripH    = 48
)

// WindowService manages the single-window adaptive desktop layout (compact watchlist,
// expanded dual-pane / AI focus with collapsible sidebar, and mini floating widget).
type WindowService struct {
	mu               sync.Mutex
	app              *application.App
	win              *application.WebviewWindow
	tray             *application.SystemTray
	hotkeyMgr        *bossHotkeyManager
	miniMode         bool
	miniCompact      bool
	miniOpacity      float64
	bossHidden       bool
	bossKey          string
	alwaysOnTop      bool
	expanded         bool
	sidebarCollapsed bool
	wasExpanded      bool
	wasMax           bool

	compactW  int
	compactH  int
	expandedW int
	expandedH int

	miniW       int
	miniH       int
	hasMiniSize bool
	miniStripW  int
	miniX       int
	miniY       int
	hasMiniPos  bool

	savedX      int
	savedY      int
	hasSavedPos bool
}

// NewWindowService creates a WindowService with sensible compact and expanded defaults.
func NewWindowService() *WindowService {
	return &WindowService{
		hotkeyMgr:   newBossHotkeyManager(),
		miniOpacity: maxMiniOpacity,
		bossKey:     defaultBossKey,
		compactW:    compactDefaultW,
		compactH:    compactDefaultH,
		expandedW:   expandedDefaultW,
		expandedH:   expandedDefaultH,
		miniW:       miniDefaultW,
		miniH:       miniDefaultH,
		miniStripW:  miniStripDefW,
	}
}

func clampOpacity(v float64) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) || v <= 0 {
		return maxMiniOpacity
	}
	if v < minMiniOpacity {
		return minMiniOpacity
	}
	if v > maxMiniOpacity {
		return maxMiniOpacity
	}
	return math.Round(v*100) / 100
}

func normalizeBossKey(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return defaultBossKey
	}
	if strings.EqualFold(trimmed, "off") || strings.EqualFold(trimmed, "none") {
		return "off"
	}
	return trimmed
}

func clampInt(v, lo, hi int) int {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

func (s *WindowService) saveMiniGeometryLocked() {
	if s.win == nil {
		return
	}
	x, y := s.win.Position()
	s.miniX, s.miniY = x, y
	s.hasMiniPos = true

	w, h := s.win.Size()
	if s.miniCompact {
		if w >= miniStripMinW {
			s.miniStripW = w
		}
		return
	}
	if w >= miniMinW && h >= miniMinH {
		s.miniW, s.miniH = w, h
		s.hasMiniSize = true
	}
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

// BindTray attaches the desktop system tray so tooltip stays synced with the active boss key.
func (s *WindowService) BindTray(tray *application.SystemTray) {
	s.mu.Lock()
	s.tray = tray
	key := s.bossKey
	s.mu.Unlock()
	s.updateTrayTooltip(tray, key)
}

// ConfigureDefaults seeds persisted mini opacity and registers the initial global boss key at startup.
func (s *WindowService) ConfigureDefaults(miniOpacity float64, bossKey string) {
	s.mu.Lock()
	s.miniOpacity = clampOpacity(miniOpacity)
	normalized := normalizeBossKey(bossKey)
	s.bossKey = normalized
	tray := s.tray
	s.mu.Unlock()

	s.applyBossKeyRegistration(normalized)
	s.updateTrayTooltip(tray, normalized)
}

// Shutdown unregisters the global hotkey and stops native background message loops cleanly.
func (s *WindowService) Shutdown() {
	if s.hotkeyMgr != nil {
		s.hotkeyMgr.Stop()
	}
}

func (s *WindowService) updateTrayTooltip(tray *application.SystemTray, bossKey string) {
	if tray == nil {
		return
	}
	if bossKey == "" || bossKey == "off" {
		tray.SetTooltip("StockGo — 点击显示/隐藏窗口")
		return
	}
	tray.SetTooltip("StockGo — 点击显示/隐藏 (" + bossKey + ")")
}

func (s *WindowService) applyBossKeyRegistration(shortcut string) {
	if s.hotkeyMgr == nil {
		return
	}
	if shortcut == "" || shortcut == "off" {
		s.hotkeyMgr.Stop()
		return
	}
	_, err := s.hotkeyMgr.Register(shortcut, func() {
		application.InvokeAsync(func() {
			s.ToggleBossHide()
		})
	})
	if err != nil {
		log.Printf("boss hotkey %q unavailable: %v", shortcut, err)
	}
}

func (s *WindowService) snapshotLocked() model.WindowState {
	maximised := false
	if s.win != nil {
		maximised = s.win.IsMaximised()
	}
	return model.WindowState{
		MiniMode:         s.miniMode,
		MiniCompact:      s.miniCompact,
		MiniOpacity:      s.miniOpacity,
		OpacitySupported: nativeOpacitySupported(),
		BossHidden:       s.bossHidden,
		BossKey:          s.bossKey,
		AlwaysOnTop:      s.alwaysOnTop,
		Maximised:        maximised,
		Expanded:         s.expanded,
		SidebarCollapsed: s.sidebarCollapsed,
	}
}

// GetWindowState returns the current adaptive window state.
func (s *WindowService) GetWindowState() model.WindowState {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.snapshotLocked()
}

// SetExpanded toggles between the compact vertical watchlist and the expanded dual-pane workspace,
// remembering the user's manually dragged dimensions for each mode.
func (s *WindowService) SetExpanded(expanded bool, sidebarCollapsed bool) model.WindowState {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.miniMode && expanded {
		// Exit mini mode before expanding into full workspace, preserving mini window geometry.
		s.saveMiniGeometryLocked()
		s.miniMode = false
		s.alwaysOnTop = false
		if s.win != nil {
			s.win.SetAlwaysOnTop(false)
			s.win.SetMinSize(compactMinW, compactMinH)
			setNativeWindowOpacity(s.win, maxMiniOpacity)
		}
	}

	if s.win == nil {
		s.expanded = expanded
		s.sidebarCollapsed = expanded && sidebarCollapsed
		return s.snapshotLocked()
	}

	if expanded && !s.expanded {
		if !s.win.IsMaximised() {
			w, h := s.win.Size()
			if w >= compactMinW && w < expandedMinW && h >= compactMinH {
				s.compactW, s.compactH = w, h
			}
			// Only resize the window when it is currently narrower than expandedMinW.
			if w < expandedMinW {
				targetW := s.expandedW
				if targetW < expandedMinW {
					targetW = expandedDefaultW
				}
				targetH := s.expandedH
				if targetH < compactMinH {
					targetH = h
				}
				if targetH < compactMinH {
					targetH = expandedDefaultH
				}
				s.win.SetMinSize(compactMinW, compactMinH)
				s.win.SetSize(targetW, targetH)
			}
		}
		s.expanded = true
		s.sidebarCollapsed = sidebarCollapsed
	} else if !expanded && s.expanded {
		if s.win.IsMaximised() {
			s.win.UnMaximise()
		} else {
			w, h := s.win.Size()
			if w >= expandedMinW && h >= compactMinH {
				s.expandedW, s.expandedH = w, h
			}
		}
		targetW := s.compactW
		if targetW < compactMinW {
			targetW = compactDefaultW
		}
		targetH := s.compactH
		if targetH < compactMinH {
			targetH = compactDefaultH
		}
		s.win.SetMinSize(compactMinW, compactMinH)
		s.win.SetSize(targetW, targetH)
		s.expanded = false
		s.sidebarCollapsed = false
	} else {
		s.sidebarCollapsed = expanded && sidebarCollapsed
	}

	return s.snapshotLocked()
}

// SyncExpanded syncs the logical expanded layout flag when the user manually resizes
// or snaps/maximises the window via the OS, without overriding the window size.
func (s *WindowService) SyncExpanded(expanded bool) model.WindowState {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.miniMode {
		return s.snapshotLocked()
	}

	s.expanded = expanded
	if !expanded {
		s.sidebarCollapsed = false
	}
	if s.win != nil && !s.win.IsMaximised() {
		w, h := s.win.Size()
		if expanded && w >= expandedMinW && h >= compactMinH {
			s.expandedW, s.expandedH = w, h
		} else if !expanded && w >= compactMinW && w < expandedMinW && h >= compactMinH {
			s.compactW, s.compactH = w, h
		}
	}
	return s.snapshotLocked()
}

// SetSidebarCollapsed toggles the collapsible left watchlist sidebar while expanded.
func (s *WindowService) SetSidebarCollapsed(collapsed bool) model.WindowState {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.expanded {
		s.sidebarCollapsed = collapsed
	}
	return s.snapshotLocked()
}

// SetMiniMode toggles between the desktop workspace and the compact always-on-top floating widget.
func (s *WindowService) SetMiniMode(enabled bool) model.WindowState {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.win == nil {
		s.miniMode = enabled
		return s.snapshotLocked()
	}

	if enabled && !s.miniMode {
		s.wasMax = s.win.IsMaximised()
		s.wasExpanded = s.expanded
		if s.wasMax {
			s.win.UnMaximise()
		}
		w, h := s.win.Size()
		if s.expanded && w >= expandedMinW && h >= compactMinH {
			s.expandedW, s.expandedH = w, h
		} else if !s.expanded && w >= compactMinW && h >= compactMinH {
			s.compactW, s.compactH = w, h
		}
		x, y := s.win.Position()
		s.savedX, s.savedY = x, y
		s.hasSavedPos = true

		if s.miniCompact {
			targetW := s.miniStripW
			if targetW < miniStripMinW {
				targetW = miniStripDefW
			}
			s.win.SetMinSize(miniStripMinW, miniStripH)
			s.win.SetSize(targetW, miniStripH)
		} else {
			targetW := s.miniW
			if targetW < miniMinW {
				targetW = miniDefaultW
			}
			targetH := s.miniH
			if targetH < miniMinH {
				targetH = miniDefaultH
			}
			s.win.SetMinSize(miniMinW, miniMinH)
			s.win.SetSize(targetW, targetH)
		}
		if s.hasMiniPos {
			s.win.SetPosition(s.miniX, s.miniY)
		}
		s.win.SetAlwaysOnTop(true)
		setNativeWindowOpacity(s.win, s.miniOpacity)
		s.miniMode = true
		s.alwaysOnTop = true
	} else if !enabled && s.miniMode {
		s.saveMiniGeometryLocked()
		setNativeWindowOpacity(s.win, maxMiniOpacity)
		s.win.SetAlwaysOnTop(false)
		s.win.SetMinSize(compactMinW, compactMinH)
		var targetW, targetH int
		if s.wasExpanded {
			targetW, targetH = s.expandedW, s.expandedH
			if targetW < expandedMinW {
				targetW = expandedDefaultW
			}
		} else {
			targetW, targetH = s.compactW, s.compactH
			if targetW < compactMinW {
				targetW = compactDefaultW
			}
		}
		if targetH < compactMinH {
			targetH = compactDefaultH
		}
		s.win.SetSize(targetW, targetH)
		if s.hasSavedPos {
			s.win.SetPosition(s.savedX, s.savedY)
		} else {
			s.win.Center()
		}
		if s.wasMax {
			s.win.Maximise()
		}
		s.miniMode = false
		s.alwaysOnTop = false
		s.expanded = s.wasExpanded
	}

	return s.snapshotLocked()
}

// SetMiniLayout toggles between the standard mini board and the ultra-compact single-row ticker strip.
func (s *WindowService) SetMiniLayout(compact bool, preferredHeight int) model.WindowState {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.win == nil || !s.miniMode {
		s.miniCompact = compact
		return s.snapshotLocked()
	}

	if compact && !s.miniCompact {
		w, h := s.win.Size()
		if w >= miniMinW && h >= miniMinH {
			s.miniW, s.miniH = w, h
			s.hasMiniSize = true
		}
		targetW := s.miniStripW
		if targetW < miniStripMinW {
			targetW = miniStripDefW
		}
		if w > targetW {
			targetW = w
		}
		s.win.SetMinSize(miniStripMinW, miniStripH)
		s.win.SetSize(targetW, miniStripH)
		s.miniCompact = true
	} else if !compact && s.miniCompact {
		w, _ := s.win.Size()
		if w >= miniStripMinW {
			s.miniStripW = w
		}
		targetW := s.miniW
		if targetW < miniMinW {
			targetW = miniDefaultW
		}
		targetH := s.miniH
		if !s.hasMiniSize && preferredHeight > 0 {
			targetH = clampInt(preferredHeight, miniMinH, miniMaxAutoH)
		} else if targetH < miniMinH {
			if preferredHeight > 0 {
				targetH = clampInt(preferredHeight, miniMinH, miniMaxAutoH)
			} else {
				targetH = miniDefaultH
			}
		}
		s.win.SetMinSize(miniMinW, miniMinH)
		s.win.SetSize(targetW, targetH)
		s.miniCompact = false
	}

	return s.snapshotLocked()
}

// FitMiniHeight adjusts the mini board height to match current content without disturbing width.
// When force is false, it skips resizing if the user has already customized the mini board size.
func (s *WindowService) FitMiniHeight(preferredHeight int, force bool) model.WindowState {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.win == nil || !s.miniMode || s.miniCompact || preferredHeight <= 0 {
		return s.snapshotLocked()
	}
	if !force && s.hasMiniSize {
		return s.snapshotLocked()
	}

	w, _ := s.win.Size()
	if w < miniMinW {
		w = s.miniW
		if w < miniMinW {
			w = miniDefaultW
		}
	}
	targetH := clampInt(preferredHeight, miniMinH, miniMaxAutoH)
	s.win.SetSize(w, targetH)
	s.miniW = w
	s.miniH = targetH
	if force {
		s.hasMiniSize = true
	}
	return s.snapshotLocked()
}

// SetMiniOpacity sets the mini floating window opacity (0.35..1.0) and applies it immediately when in mini mode.
func (s *WindowService) SetMiniOpacity(opacity float64) model.WindowState {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.miniOpacity = clampOpacity(opacity)
	if s.win != nil && s.miniMode {
		setNativeWindowOpacity(s.win, s.miniOpacity)
	}
	return s.snapshotLocked()
}

// SetBossKey updates and re-registers the global boss key shortcut ("off" disables it).
func (s *WindowService) SetBossKey(shortcut string) model.WindowState {
	normalized := normalizeBossKey(shortcut)

	s.mu.Lock()
	s.bossKey = normalized
	tray := s.tray
	snap := s.snapshotLocked()
	s.mu.Unlock()

	s.applyBossKeyRegistration(normalized)
	s.updateTrayTooltip(tray, normalized)
	return snap
}

// HideToTray hides the window immediately (boss key / quick stealth action).
func (s *WindowService) HideToTray() model.WindowState {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.win != nil {
		s.win.Hide()
	}
	s.bossHidden = true
	return s.snapshotLocked()
}

// ToggleBossHide toggles window visibility for the global boss key and system tray click.
func (s *WindowService) ToggleBossHide() model.WindowState {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.win == nil {
		s.bossHidden = !s.bossHidden
		return s.snapshotLocked()
	}

	if !s.bossHidden && s.win.IsVisible() {
		s.win.Hide()
		s.bossHidden = true
	} else {
		s.win.Show()
		s.win.UnMinimise()
		s.win.Focus()
		s.win.SetAlwaysOnTop(s.alwaysOnTop)
		if s.miniMode {
			setNativeWindowOpacity(s.win, s.miniOpacity)
		} else {
			setNativeWindowOpacity(s.win, maxMiniOpacity)
		}
		s.bossHidden = false
	}
	return s.snapshotLocked()
}

// SetAlwaysOnTop pins or unpins the main window above other desktop windows.
func (s *WindowService) SetAlwaysOnTop(pin bool) model.WindowState {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.alwaysOnTop = pin
	if s.win != nil {
		s.win.SetAlwaysOnTop(pin)
	}
	return s.snapshotLocked()
}

// Minimise minimises the main window.
func (s *WindowService) Minimise() {
	s.mu.Lock()
	win := s.win
	s.mu.Unlock()
	if win != nil {
		win.Minimise()
	}
}

// ToggleMaximise toggles main window maximised state when not in mini mode.
// Maximising automatically expands the right detail/AI pane so the workspace never shows a lone wide sidebar.
func (s *WindowService) ToggleMaximise() model.WindowState {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.win != nil && !s.miniMode {
		wasMax := s.win.IsMaximised()
		if !wasMax {
			w, h := s.win.Size()
			if !s.expanded && w >= compactMinW && w < expandedMinW && h >= compactMinH {
				s.compactW, s.compactH = w, h
			} else if s.expanded && w >= expandedMinW && h >= compactMinH {
				s.expandedW, s.expandedH = w, h
			}
		}
		s.win.ToggleMaximise()
		if s.win.IsMaximised() {
			s.expanded = true
		} else {
			w, _ := s.win.Size()
			if w > 0 && w < expandedMinW {
				s.expanded = false
				s.sidebarCollapsed = false
			} else if w >= expandedMinW {
				s.expanded = true
			}
		}
	}
	return s.snapshotLocked()
}

// Close terminates the application cleanly.
func (s *WindowService) Close() {
	s.mu.Lock()
	app := s.app
	win := s.win
	s.mu.Unlock()

	if app != nil {
		app.Quit()
		return
	}
	if win != nil {
		win.Close()
	}
}
