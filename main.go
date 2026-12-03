package main

import (
	"embed"
	"log"

	"github.com/wailsapp/wails/v3/pkg/application"

	"stockgo/internal/acpclient"
	"stockgo/internal/model"
	"stockgo/internal/proxy"
	"stockgo/internal/store"
	"stockgo/internal/window"
)

// Version 应用版本，发布时与 build/config.yml、frontend/package.json、build/linux/nfpm/nfpm.yaml 保持一致
const Version = "0.1.0"

const appName = "StockGo"

//go:embed all:frontend/dist
var assets embed.FS

//go:embed build/appicon.png
var appIcon []byte

func init() {
	application.RegisterEvent[model.ACPEvent](acpclient.EventNameACP)
	application.RegisterEvent[model.AppState](store.EventNameStateUpdated)
	application.RegisterEvent[model.InspectorOpenPayload](window.EventNameInspectorOpen)
}

func main() {
	portfolioSvc, err := store.NewPortfolioService("")
	if err != nil {
		log.Fatalf("init portfolio store: %v", err)
	}

	acpSvc := acpclient.NewACPService()
	windowSvc := window.NewWindowService()
	proxySvc := proxy.NewProxyService()

	app := application.New(application.Options{
		Name:        appName,
		Description: "iTab 风格自选股收益看板与 ACP AI 洞察桌面应用",
		Icon:        appIcon,
		Services: []application.Service{
			application.NewService(portfolioSvc),
			application.NewService(acpSvc),
			application.NewService(windowSvc),
			application.NewService(proxySvc),
		},
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(assets),
		},
		Mac: application.MacOptions{
			ApplicationShouldTerminateAfterLastWindowClosed: true,
		},
		Linux: application.LinuxOptions{
			ProgramName: "stockgo",
		},
		OnShutdown: func() {
			acpSvc.Shutdown()
		},
	})

	portfolioSvc.BindApp(app)
	acpSvc.BindApp(app)
	windowSvc.BindApp(app)

	mainWindow := app.Window.NewWithOptions(application.WebviewWindowOptions{
		Name:      "main",
		Title:     "StockGo",
		Width:     416,
		Height:    748,
		MinWidth:  360,
		MinHeight: 540,
		Frameless: true,
		Mac: application.MacWindow{
			InvisibleTitleBarHeight: 40,
			Backdrop:                application.MacBackdropTranslucent,
			TitleBar:                application.MacTitleBarHiddenInset,
		},
		BackgroundColour: application.NewRGB(19, 20, 22),
		URL:              "/",
	})

	windowSvc.BindWindow(mainWindow)

	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}
