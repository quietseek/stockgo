//go:build !ios && !android

package main

import (
	"github.com/wailsapp/wails/v3/pkg/application"

	"stockgo/internal/window"
)

func configurePlatformAppOptions(opts *application.Options) {
	opts.Mac = application.MacOptions{
		ApplicationShouldTerminateAfterLastWindowClosed: true,
	}
	opts.Linux = application.LinuxOptions{
		ProgramName: "stockgo",
	}
}

func createMainWindow(app *application.App) *application.WebviewWindow {
	return app.Window.NewWithOptions(application.WebviewWindowOptions{
		Name:      "main",
		Title:     "StockGo",
		Width:     420,
		Height:    748,
		MinWidth:  360,
		MinHeight: 540,
		Frameless: true,
		Mac: application.MacWindow{
			InvisibleTitleBarHeight: 40,
			Backdrop:                application.MacBackdropTranslucent,
			TitleBar:                application.MacTitleBarHiddenInset,
		},
		BackgroundColour: application.NewRGB(27, 28, 31),
		URL:              "/",
	})
}

func setupPlatformTray(app *application.App, icon []byte, windowSvc *window.WindowService) {
	tray := app.SystemTray.New()
	if len(icon) > 0 {
		tray.SetIcon(icon)
	}
	tray.SetTooltip("StockGo — 点击显示/隐藏窗口")
	tray.OnClick(func() {
		windowSvc.ToggleBossHide()
	})

	menu := application.NewMenu()
	menu.Add("显示 / 隐藏窗口").OnClick(func(_ *application.Context) {
		windowSvc.ToggleBossHide()
	})
	menu.AddSeparator()
	menu.Add("退出 StockGo").OnClick(func(_ *application.Context) {
		windowSvc.Close()
	})
	tray.SetMenu(menu)
	windowSvc.BindTray(tray)
}
