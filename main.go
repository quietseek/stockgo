package main

import (
	"embed"
	"log"

	"github.com/wailsapp/wails/v3/pkg/application"

	"stockgo/internal/acpclient"
	"stockgo/internal/appupdate"
	"stockgo/internal/model"
	"stockgo/internal/provider"
	"stockgo/internal/proxy"
	"stockgo/internal/store"
	"stockgo/internal/window"
)

// Version 应用版本，发布时与 build/config.yml、frontend/package.json、build/linux/nfpm/nfpm.yaml 保持一致
const Version = "0.3.2"

const appName = "StockGo"

//go:embed all:frontend/dist
var assets embed.FS

//go:embed build/appicon.png
var appIcon []byte

func init() {
	application.RegisterEvent[model.ACPEvent](acpclient.EventNameACP)
	application.RegisterEvent[model.ProviderEvent](provider.EventNameProvider)
	application.RegisterEvent[model.AppState](store.EventNameStateUpdated)
	application.RegisterEvent[appupdate.UpdateProgress](appupdate.EventNameUpdateProgress)
}

func main() {
	portfolioSvc, err := store.NewPortfolioService("")
	if err != nil {
		log.Fatalf("init portfolio store: %v", err)
	}

	acpSvc := acpclient.NewACPService()
	providerSvc := provider.NewProviderService(acpSvc)
	windowSvc := window.NewWindowService()
	proxySvc := proxy.NewProxyService()
	updateSvc := appupdate.NewService(appName, Version)

	opts := application.Options{
		Name:        appName,
		Description: "跨市场自选股收益看板与 AI 洞察应用",
		Icon:        appIcon,
		Services: []application.Service{
			application.NewService(portfolioSvc),
			application.NewService(providerSvc),
			application.NewService(windowSvc),
			application.NewService(proxySvc),
			application.NewService(updateSvc),
		},
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(assets),
		},
		OnShutdown: func() {
			windowSvc.Shutdown()
			providerSvc.Shutdown()
		},
		PostShutdown: updateSvc.RelaunchIfRequested,
	}
	configurePlatformAppOptions(&opts)

	app := application.New(opts)

	portfolioSvc.BindApp(app)
	providerSvc.BindApp(app)
	windowSvc.BindApp(app)
	updateSvc.BindApp(app)

	mainWindow := createMainWindow(app)

	windowSvc.BindWindow(mainWindow)
	setupPlatformTray(app, appIcon, windowSvc)
	initSettings := portfolioSvc.GetAppState().Settings
	windowSvc.ConfigureDefaults(initSettings.MiniOpacity, initSettings.BossKey)

	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}
