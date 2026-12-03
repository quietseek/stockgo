package window

import (
	"sync"

	"github.com/google/uuid"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	"stockgo/internal/model"
)

// EventNameInspectorOpen notifies the dedicated Inspector window to switch symbol/tab/action.
const EventNameInspectorOpen = "inspector:open"

const (
	normalDefaultW = 416
	normalDefaultH = 748
	normalMinW     = 360
	normalMinH     = 540

	miniDefaultW = 336
	miniDefaultH = 480
	miniMinW     = 300
	miniMinH     = 340

	inspectorDefaultW = 460
	inspectorDefaultH = 748
	inspectorMinW     = 380
	inspectorMinH     = 500
)

// WindowService manages the compact main window, mini floating widget, and the dedicated
// secondary Detail + AI Insight inspector window.
type WindowService struct {
	mu               sync.Mutex
	app              *application.App
	win              *application.WebviewWindow
	inspector        *application.WebviewWindow
	inspectorPinned  bool
	lastInspectorReq model.InspectorOpenPayload
	miniMode         bool
	alwaysOnTop      bool
	savedW           int
	savedH           int
	savedX           int
	savedY           int
	hasSavedPos      bool
	wasMax           bool
}

// NewWindowService creates a WindowService instance.
func NewWindowService() *WindowService {
	return &WindowService{
		savedW: normalDefaultW,
		savedH: normalDefaultH,
	}
}

// BindApp attaches the Wails3 application for spawning secondary windows and emitting events.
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

// GetWindowState returns the current mini-mode and pin state.
func (s *WindowService) GetWindowState() model.WindowState {
	s.mu.Lock()
	defer s.mu.Unlock()
	maximised := false
	if s.win != nil {
		maximised = s.win.IsMaximised()
	}
	return model.WindowState{
		MiniMode:    s.miniMode,
		AlwaysOnTop: s.alwaysOnTop,
		Maximised:   maximised,
	}
}

// SetMiniMode toggles between the compact main window and the iTab mini floating widget.
func (s *WindowService) SetMiniMode(enabled bool) model.WindowState {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.win == nil {
		s.miniMode = enabled
		return model.WindowState{MiniMode: s.miniMode, AlwaysOnTop: s.alwaysOnTop}
	}

	if enabled && !s.miniMode {
		s.wasMax = s.win.IsMaximised()
		if s.wasMax {
			s.win.UnMaximise()
		}
		w, h := s.win.Size()
		if w >= normalMinW && h >= normalMinH {
			s.savedW, s.savedH = w, h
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
		s.win.SetMinSize(normalMinW, normalMinH)
		targetW, targetH := s.savedW, s.savedH
		if targetW < normalMinW {
			targetW = normalDefaultW
		}
		if targetH < normalMinH {
			targetH = normalDefaultH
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
	}

	return model.WindowState{
		MiniMode:    s.miniMode,
		AlwaysOnTop: s.alwaysOnTop,
		Maximised:   s.win.IsMaximised(),
	}
}

// SetAlwaysOnTop pins or unpins the main window above other desktop windows.
func (s *WindowService) SetAlwaysOnTop(pin bool) model.WindowState {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.alwaysOnTop = pin
	if s.win != nil {
		s.win.SetAlwaysOnTop(pin)
	}
	maximised := false
	if s.win != nil {
		maximised = s.win.IsMaximised()
	}
	return model.WindowState{
		MiniMode:    s.miniMode,
		AlwaysOnTop: s.alwaysOnTop,
		Maximised:   maximised,
	}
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

// ToggleMaximise toggles main window maximised state in full mode.
func (s *WindowService) ToggleMaximise() model.WindowState {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.win != nil && !s.miniMode {
		s.win.ToggleMaximise()
	}
	maximised := false
	if s.win != nil {
		maximised = s.win.IsMaximised()
	}
	return model.WindowState{
		MiniMode:    s.miniMode,
		AlwaysOnTop: s.alwaysOnTop,
		Maximised:   maximised,
	}
}

// Close terminates the application cleanly (closing both main and inspector windows).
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

// OpenInspector opens (or shows & focuses) the dedicated Stock Detail + AI Insight window.
func (s *WindowService) OpenInspector(symbol string, tab string, autoAction string) model.InspectorOpenPayload {
	if tab != "ai" {
		tab = "detail"
	}
	payload := model.InspectorOpenPayload{
		Symbol:     symbol,
		Tab:        tab,
		AutoAction: autoAction,
		RequestID:  uuid.NewString(),
	}

	s.mu.Lock()
	s.lastInspectorReq = payload
	app := s.app
	mainWin := s.win
	insp := s.inspector
	s.mu.Unlock()

	if app == nil {
		return payload
	}

	if insp == nil {
		opts := application.WebviewWindowOptions{
			Name:      "inspector",
			Title:     "StockGo · 行情与洞察",
			Width:     inspectorDefaultW,
			Height:    inspectorDefaultH,
			MinWidth:  inspectorMinW,
			MinHeight: inspectorMinH,
			Frameless: true,
			Mac: application.MacWindow{
				InvisibleTitleBarHeight: 40,
				Backdrop:                application.MacBackdropTranslucent,
				TitleBar:                application.MacTitleBarHiddenInset,
			},
			BackgroundColour: application.NewRGB(19, 20, 22),
			URL:              "/?view=inspector",
		}
		insp = app.Window.NewWithOptions(opts)
		insp.RegisterHook(events.Common.WindowClosing, func(e *application.WindowEvent) {
			s.mu.Lock()
			if s.inspector == insp {
				s.inspector = nil
			}
			s.mu.Unlock()
		})

		if mainWin != nil {
			mx, my := mainWin.Position()
			mw, _ := mainWin.Size()
			if mx >= 0 && my >= 0 {
				insp.SetPosition(mx+mw+10, my)
			}
		}

		s.mu.Lock()
		s.inspector = insp
		s.mu.Unlock()
	} else {
		insp.Show()
		insp.Focus()
	}

	app.Event.Emit(EventNameInspectorOpen, payload)
	return payload
}

// GetInspectorContext returns the most recent symbol/tab/action requested for the Inspector window.
func (s *WindowService) GetInspectorContext() model.InspectorOpenPayload {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.lastInspectorReq
}

// CloseInspector hides the dedicated Inspector window for instant reopening without cold-start flicker.
func (s *WindowService) CloseInspector() {
	s.mu.Lock()
	insp := s.inspector
	s.mu.Unlock()
	if insp != nil {
		insp.Hide()
	}
}

// MinimiseInspector minimises the dedicated Inspector window.
func (s *WindowService) MinimiseInspector() {
	s.mu.Lock()
	insp := s.inspector
	s.mu.Unlock()
	if insp != nil {
		insp.Minimise()
	}
}

// ToggleMaximiseInspector toggles maximised state of the dedicated Inspector window.
func (s *WindowService) ToggleMaximiseInspector() {
	s.mu.Lock()
	insp := s.inspector
	s.mu.Unlock()
	if insp != nil {
		insp.ToggleMaximise()
	}
}

// SetInspectorAlwaysOnTop pins or unpins the Inspector window.
func (s *WindowService) SetInspectorAlwaysOnTop(pin bool) bool {
	s.mu.Lock()
	s.inspectorPinned = pin
	insp := s.inspector
	s.mu.Unlock()
	if insp != nil {
		insp.SetAlwaysOnTop(pin)
	}
	return pin
}
