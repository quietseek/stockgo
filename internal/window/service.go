//go:build !ios && !android

package window

import (
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"

	"stockgo/internal/model"
)

const (
	compactDefaultW = 420
	compactDefaultH = 748
	compactMinW     = 360
	compactMinH     = 540

	expandedDefaultW = 940
	expandedDefaultH = 748
	expandedMinW     = 640

	miniDefaultW = 336
	miniDefaultH = 480
	miniMinW     = 300
	miniMinH     = 340
)

// WindowService manages the single-window adaptive desktop layout (compact watchlist,
// expanded dual-pane / AI focus with collapsible sidebar, and mini floating widget).
type WindowService struct {
	mu               sync.Mutex
	app              *application.App
	win              *application.WebviewWindow
	miniMode         bool
	alwaysOnTop      bool
	expanded         bool
	sidebarCollapsed bool
	wasExpanded      bool
	wasMax           bool

	compactW  int
	compactH  int
	expandedW int
	expandedH int

	savedX      int
	savedY      int
	hasSavedPos bool
}

// NewWindowService creates a WindowService with sensible compact and expanded defaults.
func NewWindowService() *WindowService {
	return &WindowService{
		compactW:  compactDefaultW,
		compactH:  compactDefaultH,
		expandedW: expandedDefaultW,
		expandedH: expandedDefaultH,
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

func (s *WindowService) snapshotLocked() model.WindowState {
	maximised := false
	if s.win != nil {
		maximised = s.win.IsMaximised()
	}
	return model.WindowState{
		MiniMode:         s.miniMode,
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
		// Exit mini mode before expanding into full workspace.
		s.miniMode = false
		s.alwaysOnTop = false
		if s.win != nil {
			s.win.SetAlwaysOnTop(false)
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

		s.win.SetMinSize(miniMinW, miniMinH)
		s.win.SetSize(miniDefaultW, miniDefaultH)
		s.win.SetAlwaysOnTop(true)
		s.miniMode = true
		s.alwaysOnTop = true
	} else if !enabled && s.miniMode {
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
