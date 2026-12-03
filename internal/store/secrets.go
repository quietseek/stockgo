package store

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"strings"
)

// SecretBox encrypts sensitive fields (such as Provider API keys) before writing state to disk.
type SecretBox interface {
	Seal(secret string) string
	Open(stored string) string
}

const secretPrefix = "enc:"

type plainBox struct{}

// PlainBox is a no-op SecretBox used when system keyring is unavailable or in unit tests.
func PlainBox() SecretBox { return plainBox{} }

func (plainBox) Seal(s string) string { return s }

func (plainBox) Open(s string) string {
	if strings.HasPrefix(s, secretPrefix) {
		return ""
	}
	return s
}

// aesGCMBox encrypts secrets with AES-256-GCM using a 32-byte key held in OS secure storage
// (desktop Keychain/Credential Manager/Secret Service, or iOS Keychain / Android Keystore).
type aesGCMBox struct {
	aead cipher.AEAD
}

func newAESGCMBox(key []byte) SecretBox {
	if len(key) != 32 {
		return plainBox{}
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return plainBox{}
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return plainBox{}
	}
	return &aesGCMBox{aead: aead}
}

func (b *aesGCMBox) Seal(secret string) string {
	if secret == "" {
		return ""
	}
	if strings.HasPrefix(secret, secretPrefix) {
		return secret
	}
	nonce := make([]byte, b.aead.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return secret
	}
	return secretPrefix + base64.StdEncoding.EncodeToString(b.aead.Seal(nonce, nonce, []byte(secret), nil))
}

func (b *aesGCMBox) Open(stored string) string {
	if !strings.HasPrefix(stored, secretPrefix) {
		return stored
	}
	raw, err := base64.StdEncoding.DecodeString(stored[len(secretPrefix):])
	n := b.aead.NonceSize()
	if err != nil || len(raw) < n {
		return ""
	}
	plain, err := b.aead.Open(nil, raw[:n], raw[n:], nil)
	if err != nil {
		return ""
	}
	return string(plain)
}
