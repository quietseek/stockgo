//go:build !ios && !android

package window

import "testing"

func TestClampInt(t *testing.T) {
	if got := clampInt(120, 180, 560); got != 180 {
		t.Fatalf("clampInt below min = %d, want 180", got)
	}
	if got := clampInt(300, 180, 560); got != 300 {
		t.Fatalf("clampInt in range = %d, want 300", got)
	}
	if got := clampInt(720, 180, 560); got != 560 {
		t.Fatalf("clampInt above max = %d, want 560", got)
	}
}

func TestWindowServiceMiniStateWithoutWindow(t *testing.T) {
	svc := NewWindowService()

	st := svc.SetMiniMode(true)
	if !st.MiniMode {
		t.Fatalf("expected MiniMode=true")
	}
	if st.MiniCompact {
		t.Fatalf("expected MiniCompact=false initially")
	}

	st = svc.SetMiniLayout(true, 0)
	if !st.MiniCompact {
		t.Fatalf("expected MiniCompact=true after SetMiniLayout(true)")
	}

	st = svc.SetMiniLayout(false, 260)
	if st.MiniCompact {
		t.Fatalf("expected MiniCompact=false after SetMiniLayout(false)")
	}

	st = svc.FitMiniHeight(260, true)
	if !st.MiniMode {
		t.Fatalf("expected MiniMode=true after FitMiniHeight")
	}

	st = svc.SetMiniMode(false)
	if st.MiniMode {
		t.Fatalf("expected MiniMode=false after exiting mini mode")
	}
}

func TestMiniOpacityAndBossHideState(t *testing.T) {
	svc := NewWindowService()
	defer svc.Shutdown()

	if got := clampOpacity(0); got != 1.0 {
		t.Fatalf("clampOpacity(0) = %v, want 1.0", got)
	}
	if got := clampOpacity(0.1); got != minMiniOpacity {
		t.Fatalf("clampOpacity(0.1) = %v, want %v", got, minMiniOpacity)
	}
	if got := clampOpacity(0.764); got != 0.76 {
		t.Fatalf("clampOpacity(0.764) = %v, want 0.76", got)
	}
	if got := normalizeBossKey(""); got != defaultBossKey {
		t.Fatalf("normalizeBossKey('') = %q, want %q", got, defaultBossKey)
	}
	if got := normalizeBossKey("off"); got != "off" {
		t.Fatalf("normalizeBossKey('off') = %q, want 'off'", got)
	}

	st := svc.SetMiniOpacity(0.68)
	if st.MiniOpacity != 0.68 {
		t.Fatalf("MiniOpacity = %v, want 0.68", st.MiniOpacity)
	}

	st = svc.HideToTray()
	if !st.BossHidden {
		t.Fatalf("expected BossHidden=true after HideToTray")
	}

	st = svc.ToggleBossHide()
	if st.BossHidden {
		t.Fatalf("expected BossHidden=false after ToggleBossHide")
	}

	st = svc.SetBossKey("off")
	if st.BossKey != "off" {
		t.Fatalf("BossKey = %q, want 'off'", st.BossKey)
	}
}
