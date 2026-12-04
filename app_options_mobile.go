//go:build ios || android

package main

import (
	"runtime"

	"github.com/wailsapp/wails/v3/pkg/application"

	"stockgo/internal/window"
)

func configurePlatformAppOptions(opts *application.Options) {
	// Disable default signal handler on iOS to prevent signal-related crashes
	// inside UIKit / WKWebView lifecycle.
	if runtime.GOOS == "ios" {
		opts.DisableDefaultSignalHandler = true
	}
}

func createMainWindow(app *application.App) *application.WebviewWindow {
	return app.Window.NewWithOptions(application.WebviewWindowOptions{
		Name:             "main",
		Title:            "StockGo",
		BackgroundColour: application.NewRGB(27, 28, 31),
		URL:              "/",
	})
}

func setupPlatformTray(_ *application.App, _ []byte, _ *window.WindowService) {}
