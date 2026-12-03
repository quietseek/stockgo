package store

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"stockgo/internal/model"
)

type fakeSecretBox struct{}

func (fakeSecretBox) Seal(s string) string {
	if s == "" || strings.HasPrefix(s, "enc:") {
		return s
	}
	return "enc:SEALED_" + s
}

func (fakeSecretBox) Open(s string) string {
	return strings.TrimPrefix(s, "enc:SEALED_")
}

func TestStoreSecretsSealExportAndPreserveOnImport(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "state.json")

	svc, err := NewPortfolioServiceWithBox(path, fakeSecretBox{})
	if err != nil {
		t.Fatalf("init store: %v", err)
	}

	st := svc.GetAppState()
	st.Settings.Providers = append(st.Settings.Providers, model.ProviderProfile{
		ID:                "openai-main",
		Name:              "OpenAI",
		Kind:              model.ProviderOpenAI,
		BaseURL:           "https://api.openai.com/v1",
		APIKey:            "sk-super-secret-123",
		Model:             "gpt-4o-mini",
		SupportsVision:    true,
		EnableMarketTools: true,
	})
	st.Settings.ActiveProviderID = "openai-main"

	if _, err := svc.SaveSettings(st.Settings); err != nil {
		t.Fatalf("SaveSettings: %v", err)
	}

	// Verify disk file is sealed and does not contain raw APIKey.
	rawDisk, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read disk: %v", err)
	}
	if !strings.Contains(string(rawDisk), "enc:SEALED_sk-super-secret-123") {
		t.Fatalf("expected sealed API key on disk, got: %s", string(rawDisk))
	}

	// Reload from disk and verify plaintext is restored in memory.
	reloaded, err := NewPortfolioServiceWithBox(path, fakeSecretBox{})
	if err != nil {
		t.Fatalf("reload store: %v", err)
	}
	var foundKey string
	for _, p := range reloaded.GetAppState().Settings.Providers {
		if p.ID == "openai-main" {
			foundKey = p.APIKey
		}
	}
	if foundKey != "sk-super-secret-123" {
		t.Fatalf("expected decrypted key on reload, got %q", foundKey)
	}

	// Verify ExportStateJSON strips API keys completely.
	exported, err := reloaded.ExportStateJSON()
	if err != nil {
		t.Fatalf("ExportStateJSON: %v", err)
	}
	if strings.Contains(exported, "sk-super-secret-123") || strings.Contains(exported, "enc:SEALED_") {
		t.Fatalf("export must not leak API key: %s", exported)
	}

	// Verify ImportStateJSON preserves local API key when backup omits it.
	afterImport, err := reloaded.ImportStateJSON(exported)
	if err != nil {
		t.Fatalf("ImportStateJSON: %v", err)
	}
	var preservedKey string
	for _, p := range afterImport.Settings.Providers {
		if p.ID == "openai-main" {
			preservedKey = p.APIKey
		}
	}
	if preservedKey != "sk-super-secret-123" {
		t.Fatalf("expected local key preserved after sanitized import, got %q", preservedKey)
	}
}
