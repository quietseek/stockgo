//go:build !ios && !android

package acpclient

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	acp "github.com/coder/acp-go-sdk"

	"stockgo/internal/model"
)

// ExtractPortfolioFromImage uses the connected (or auto-connected) ACP agent's multimodal
// image capability to parse a broker/watchlist screenshot into structured import rows.
func (s *ACPService) ExtractPortfolioFromImage(
	cfg model.ACPConfig,
	imageBase64 string,
	mimeType string,
	modeHint string,
) (model.ImageImportResult, error) {
	cleanB64, detectedMime := normalizeImageBase64(imageBase64, mimeType)
	if cleanB64 == "" {
		return model.ImageImportResult{}, errors.New("图片数据为空")
	}

	// Reuse active warm ACP connection if connected; otherwise auto-connect.
	s.mu.Lock()
	conn := s.conn
	connected := s.status.Connected
	workDir := strings.TrimSpace(s.cfg.WorkDir)
	s.mu.Unlock()

	if !connected || conn == nil {
		if _, err := s.Connect(cfg); err != nil {
			return model.ImageImportResult{}, fmt.Errorf("连接 ACP Agent 失败: %w", err)
		}
		s.mu.Lock()
		conn = s.conn
		connected = s.status.Connected
		workDir = strings.TrimSpace(s.cfg.WorkDir)
		s.mu.Unlock()
	}
	if !connected || conn == nil {
		return model.ImageImportResult{}, errors.New("ACP 未连接")
	}
	if workDir == "" {
		workDir = DefaultWorkspaceDir()
	}

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()

	// Create a lightweight ephemeral session (no MCP needed for pure image OCR) so main chat is untouched.
	sessResp, err := conn.NewSession(ctx, acp.NewSessionRequest{
		Cwd:        workDir,
		McpServers: []acp.McpServer{},
	})
	if err != nil {
		return model.ImageImportResult{}, fmt.Errorf("创建识图会话失败: %w", err)
	}

	sid := string(sessResp.SessionId)
	buf := &strings.Builder{}

	s.mu.Lock()
	s.collectors[sid] = buf
	s.mu.Unlock()
	defer func() {
		s.mu.Lock()
		delete(s.collectors, sid)
		s.mu.Unlock()
	}()

	promptText := ImageExtractPrompt(modeHint)

	_, err = conn.Prompt(ctx, acp.PromptRequest{
		SessionId: sessResp.SessionId,
		Prompt: []acp.ContentBlock{
			acp.ImageBlock(cleanB64, detectedMime),
			acp.TextBlock(promptText),
		},
	})
	if err != nil {
		return model.ImageImportResult{}, fmt.Errorf("AI 识图请求失败: %w", err)
	}

	s.mu.Lock()
	rawText := strings.TrimSpace(buf.String())
	s.mu.Unlock()

	if rawText == "" {
		return model.ImageImportResult{}, errors.New("Agent 未返回识别结果")
	}

	parsed, err := parseImageImportJSON(rawText)
	if err != nil {
		return model.ImageImportResult{RawText: rawText}, fmt.Errorf("解析识别 JSON 失败: %w", err)
	}
	parsed.RawText = rawText
	return parsed, nil
}
