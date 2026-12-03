//go:build ios || android

package store

import (
	"crypto/rand"
	"encoding/base64"
	"os"
	"path/filepath"
	"strings"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// defaultDataDir returns the private app sandbox directory on iOS/Android via Wails Mobile API.
func defaultDataDir() string {
	if base := strings.TrimSpace(application.Mobile.StoragePath()); base != "" {
		return filepath.Join(base, "StockGo")
	}
	if cfgDir, err := os.UserConfigDir(); err == nil && cfgDir != "" {
		return filepath.Join(cfgDir, "StockGo")
	}
	return filepath.Join(os.TempDir(), "StockGo")
}

// NewKeyringBox returns a SecretBox backed by native mobile secure storage
// (iOS Keychain / Android Keystore EncryptedSharedPreferences), with an isolated
// 0600 sandbox keyfile fallback if native secure storage is unavailable.
func NewKeyringBox(service string) SecretBox {
	keyID := strings.ToLower(strings.TrimSpace(service))
	if keyID == "" {
		keyID = "stockgo"
	}
	storageKey := keyID + ".secrets.master_key"

	if encoded, found, err := application.Mobile.SecureGet(storageKey); err == nil && found {
		if key, decErr := base64.StdEncoding.DecodeString(strings.TrimSpace(encoded)); decErr == nil && len(key) == 32 {
			return newAESGCMBox(key)
		}
	}

	key := make([]byte, 32)
	if _, err := rand.Read(key); err != nil {
		return plainBox{}
	}
	encoded := base64.StdEncoding.EncodeToString(key)
	if err := application.Mobile.SecureSet(storageKey, encoded); err == nil {
		return newAESGCMBox(key)
	}

	// Fallback: isolated sandbox keyfile inside app-private storage (mode 0600).
	keyPath := filepath.Join(defaultDataDir(), ".secret.key")
	if raw, err := os.ReadFile(keyPath); err == nil {
		if existing, decErr := base64.StdEncoding.DecodeString(strings.TrimSpace(string(raw))); decErr == nil && len(existing) == 32 {
			return newAESGCMBox(existing)
		}
	}
	if err := os.MkdirAll(filepath.Dir(keyPath), 0o700); err == nil {
		if err := os.WriteFile(keyPath, []byte(encoded), 0o600); err == nil {
			return newAESGCMBox(key)
		}
	}
	return plainBox{}
}
