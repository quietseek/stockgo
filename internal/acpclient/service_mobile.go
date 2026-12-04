//go:build ios || android

package acpclient

import (
	"errors"

	"github.com/wailsapp/wails/v3/pkg/application"

	"stockgo/internal/model"
)

// EventNameACP is the Wails3 event channel emitted for all ACP streaming updates.
const EventNameACP = "acp:event"

// DefaultACPProjectName is the dedicated ACP workspace folder name.
const DefaultACPProjectName = "stock-go-acp"

var errACPUnsupportedMobile = errors.New("移动端不支持本地 ACP 子进程，请在设置中切换为云端 HTTP 供应商")

// ACPService is a mobile stub; local ACP subprocesses are unavailable on iOS/Android.
type ACPService struct{}

// NewACPService creates a mobile stub ACPService.
func NewACPService() *ACPService {
	return &ACPService{}
}

// DefaultWorkspaceDir returns an empty workspace path on mobile platforms.
func DefaultWorkspaceDir() string {
	return ""
}

// SyncInvestorProfileToWorkspace is a no-op on mobile platforms.
func SyncInvestorProfileToWorkspace(_ string, _ *model.InvestorProfile) {}

// DefaultACPConfig returns an empty default ACP configuration on mobile.
func DefaultACPConfig() model.ACPConfig {
	return model.ACPConfig{
		Args:         []string{},
		Env:          map[string]string{},
		StockMCPArgs: []string{},
	}
}

// BindApp is a no-op on mobile platforms.
func (s *ACPService) BindApp(_ *application.App) {}

// Shutdown is a no-op on mobile platforms.
func (s *ACPService) Shutdown() {}

// SetEventSink is a no-op on mobile platforms.
func (s *ACPService) SetEventSink(_ func(model.ACPEvent)) {}

// DetectEnvironment reports no local ACP CLIs on mobile platforms.
func (s *ACPService) DetectEnvironment() model.DetectedEnvironment {
	return model.DetectedEnvironment{
		Agents:            []model.DetectedAgent{},
		StockMCPAvailable: false,
		StockMCPArgs:      []string{},
		DefaultWorkDir:    "",
	}
}

// GetStatus returns a disconnected status on mobile platforms.
func (s *ACPService) GetStatus() model.ACPStatus {
	return model.ACPStatus{
		Connected: false,
		LastError: errACPUnsupportedMobile.Error(),
	}
}

// Connect always returns errACPUnsupportedMobile on mobile platforms.
func (s *ACPService) Connect(_ model.ACPConfig) (model.ACPStatus, error) {
	return s.GetStatus(), errACPUnsupportedMobile
}

// NewSession always returns errACPUnsupportedMobile on mobile platforms.
func (s *ACPService) NewSession() (model.ACPStatus, error) {
	return s.GetStatus(), errACPUnsupportedMobile
}

// Disconnect is a no-op on mobile platforms.
func (s *ACPService) Disconnect() error { return nil }

// SendPrompt always returns errACPUnsupportedMobile on mobile platforms.
func (s *ACPService) SendPrompt(_ string) error { return errACPUnsupportedMobile }

// CancelPrompt is a no-op on mobile platforms.
func (s *ACPService) CancelPrompt() error { return nil }

// RespondPermission always returns errACPUnsupportedMobile on mobile platforms.
func (s *ACPService) RespondPermission(_, _ string, _ bool) error { return errACPUnsupportedMobile }

// ExtractPortfolioFromImage always returns errACPUnsupportedMobile on mobile platforms.
func (s *ACPService) ExtractPortfolioFromImage(_ model.ACPConfig, _, _, _ string) (model.ImageImportResult, error) {
	return model.ImageImportResult{}, errACPUnsupportedMobile
}
