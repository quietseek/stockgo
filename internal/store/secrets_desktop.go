//go:build !ios && !android

package store

import (
	"crypto/rand"
	"encoding/base64"
	"os"
	"path/filepath"

	"github.com/zalando/go-keyring"
)

func defaultDataDir() string {
	cfgDir, err := os.UserConfigDir()
	if err != nil || cfgDir == "" {
		cfgDir = "."
	}
	return filepath.Join(cfgDir, "StockGo")
}

// NewKeyringBox returns a SecretBox backed by the desktop OS keyring, falling back gracefully to PlainBox.
func NewKeyringBox(service string) SecretBox {
	const user = "stockgo-secrets-key"
	encoded, err := keyring.Get(service, user)
	key, decodeErr := base64.StdEncoding.DecodeString(encoded)
	if err != nil || decodeErr != nil || len(key) != 32 {
		key = make([]byte, 32)
		if _, err := rand.Read(key); err != nil {
			return plainBox{}
		}
		if keyring.Set(service, user, base64.StdEncoding.EncodeToString(key)) != nil {
			return plainBox{}
		}
	}
	return newAESGCMBox(key)
}
