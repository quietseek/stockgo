//go:build !ios && !android

package main

import "github.com/wailsapp/wails/v3/pkg/application"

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
