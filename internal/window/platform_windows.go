//go:build windows

package window

import (
	"fmt"
	"math"
	"runtime"
	"strings"
	"sync"
	"syscall"
	"unsafe"

	"github.com/wailsapp/wails/v3/pkg/application"
)

var (
	user32DLL                      = syscall.NewLazyDLL("user32.dll")
	kernel32DLL                    = syscall.NewLazyDLL("kernel32.dll")
	procGetWindowLongPtrW          = user32DLL.NewProc("GetWindowLongPtrW")
	procSetWindowLongPtrW          = user32DLL.NewProc("SetWindowLongPtrW")
	procSetLayeredWindowAttributes = user32DLL.NewProc("SetLayeredWindowAttributes")
	procRegisterHotKey             = user32DLL.NewProc("RegisterHotKey")
	procUnregisterHotKey           = user32DLL.NewProc("UnregisterHotKey")
	procGetMessageW                = user32DLL.NewProc("GetMessageW")
	procPostThreadMessageW         = user32DLL.NewProc("PostThreadMessageW")
	procGetCurrentThreadId         = kernel32DLL.NewProc("GetCurrentThreadId")
)

const (
	gwlExStyle   = ^uintptr(19) // -20 as uintptr
	wsExLayered  = uintptr(0x00080000)
	lwaAlpha     = uintptr(0x00000002)
	modAlt       = uint32(0x0001)
	modControl   = uint32(0x0002)
	modShift     = uint32(0x0004)
	modNoRepeat  = uint32(0x4000)
	wmHotkey     = uint32(0x0312)
	wmQuit       = uint32(0x0012)
	bossHotkeyID = uintptr(0x5347) // 'SG'
)

type winMsg struct {
	HWND    uintptr
	Message uint32
	WParam  uintptr
	LParam  uintptr
	Time    uint32
	PtX     int32
	PtY     int32
}

func nativeOpacitySupported() bool {
	return true
}

func setNativeWindowOpacity(win *application.WebviewWindow, opacity float64) bool {
	if win == nil {
		return false
	}
	hwnd := uintptr(win.NativeWindow())
	if hwnd == 0 {
		return false
	}

	clamped := clampOpacity(opacity)
	alpha := uintptr(uint8(math.Round(clamped * 255)))

	exStyle, _, _ := procGetWindowLongPtrW.Call(hwnd, gwlExStyle)
	if exStyle&wsExLayered == 0 {
		procSetWindowLongPtrW.Call(hwnd, gwlExStyle, exStyle|wsExLayered)
	}
	ret, _, _ := procSetLayeredWindowAttributes.Call(hwnd, 0, alpha, lwaAlpha)
	return ret != 0
}

func parseWindowsHotKey(shortcut string) (mods uint32, vk uint32, ok bool) {
	raw := strings.TrimSpace(shortcut)
	if raw == "" || strings.EqualFold(raw, "off") || strings.EqualFold(raw, "none") {
		return 0, 0, false
	}
	parts := strings.Split(raw, "+")
	for _, p := range parts {
		token := strings.ToUpper(strings.TrimSpace(p))
		switch token {
		case "ALT":
			mods |= modAlt
		case "CTRL", "CONTROL":
			mods |= modControl
		case "SHIFT":
			mods |= modShift
		default:
			if len(token) == 1 && ((token[0] >= 'A' && token[0] <= 'Z') || (token[0] >= '0' && token[0] <= '9')) {
				vk = uint32(token[0])
			} else if strings.HasPrefix(token, "F") && len(token) >= 2 {
				var n int
				if _, err := fmt.Sscanf(token[1:], "%d", &n); err == nil && n >= 1 && n <= 12 {
					vk = uint32(0x70 + n - 1)
				}
			}
		}
	}
	if mods == 0 || vk == 0 {
		return 0, 0, false
	}
	return mods, vk, true
}

type bossHotkeyManager struct {
	mu       sync.Mutex
	threadID uint32
	done     chan struct{}
}

func newBossHotkeyManager() *bossHotkeyManager {
	return &bossHotkeyManager{}
}

func (m *bossHotkeyManager) Register(shortcut string, onTrigger func()) (registered bool, err error) {
	m.Stop()

	mods, vk, ok := parseWindowsHotKey(shortcut)
	if !ok {
		return false, nil
	}

	ready := make(chan error, 1)
	done := make(chan struct{})

	go func() {
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		defer close(done)

		tidRaw, _, _ := procGetCurrentThreadId.Call()
		tid := uint32(tidRaw)

		ret, _, callErr := procRegisterHotKey.Call(0, bossHotkeyID, uintptr(mods|modNoRepeat), uintptr(vk))
		if ret == 0 {
			ready <- fmt.Errorf("register hotkey %s failed: %w", shortcut, callErr)
			return
		}
		defer procUnregisterHotKey.Call(0, bossHotkeyID)

		m.mu.Lock()
		m.threadID = tid
		m.done = done
		m.mu.Unlock()

		ready <- nil

		var msg winMsg
		for {
			r, _, _ := procGetMessageW.Call(uintptr(unsafe.Pointer(&msg)), 0, 0, 0)
			// GetMessageW returns 0 on WM_QUIT, -1 (all 1s in uintptr) on error.
			if r == 0 || r == ^uintptr(0) {
				break
			}
			if msg.Message == wmHotkey && msg.WParam == bossHotkeyID && onTrigger != nil {
				onTrigger()
			}
		}
	}()

	if regErr := <-ready; regErr != nil {
		return false, regErr
	}
	return true, nil
}

func (m *bossHotkeyManager) Stop() {
	m.mu.Lock()
	tid := m.threadID
	done := m.done
	m.threadID = 0
	m.done = nil
	m.mu.Unlock()

	if tid != 0 {
		procPostThreadMessageW.Call(uintptr(tid), uintptr(wmQuit), 0, 0)
		if done != nil {
			<-done
		}
	}
}
