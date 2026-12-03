package provider

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"

	"stockgo/internal/model"
)

const (
	defaultOpenAIBaseURL    = "https://api.openai.com/v1"
	defaultAnthropicBaseURL = "https://api.anthropic.com"
	defaultGeminiBaseURL    = "https://generativelanguage.googleapis.com"
	maxToolRounds           = 5
)

type chatMsg struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type httpToolCall struct {
	ID        string
	Name      string
	Arguments string
}

var llmHTTPClient = &http.Client{
	Timeout: 5 * time.Minute,
}

func effectiveBaseURL(profile model.ProviderProfile) string {
	u := strings.TrimRight(strings.TrimSpace(profile.BaseURL), "/")
	if u != "" {
		return u
	}
	switch profile.Kind {
	case model.ProviderAnthropic:
		return defaultAnthropicBaseURL
	case model.ProviderGemini:
		return defaultGeminiBaseURL
	default:
		return defaultOpenAIBaseURL
	}
}

func effectiveModel(profile model.ProviderProfile) string {
	m := strings.TrimSpace(profile.Model)
	if m != "" {
		return m
	}
	switch profile.Kind {
	case model.ProviderAnthropic:
		return "claude-sonnet-4-20250514"
	case model.ProviderGemini:
		return "gemini-2.5-flash"
	default:
		return "gpt-4o-mini"
	}
}

func streamHTTPChat(
	ctx context.Context,
	profile model.ProviderProfile,
	history []chatMsg,
	systemPrompt string,
	sessionID string,
	emit func(model.ProviderEvent),
) (string, error) {
	switch profile.Kind {
	case model.ProviderOpenAI:
		return streamOpenAI(ctx, profile, history, systemPrompt, sessionID, emit)
	case model.ProviderAnthropic:
		return streamAnthropic(ctx, profile, history, systemPrompt, sessionID, emit)
	case model.ProviderGemini:
		return streamGemini(ctx, profile, history, systemPrompt, sessionID, emit)
	default:
		return "", fmt.Errorf("不支持的 HTTP Provider 类型: %s", profile.Kind)
	}
}

// ---------- OpenAI-compatible SSE Streaming + Tool Calling ----------

func streamOpenAI(
	ctx context.Context,
	profile model.ProviderProfile,
	history []chatMsg,
	systemPrompt string,
	sessionID string,
	emit func(model.ProviderEvent),
) (string, error) {
	baseURL := effectiveBaseURL(profile)
	endpoint := baseURL + "/chat/completions"
	if strings.HasSuffix(baseURL, "/chat/completions") {
		endpoint = baseURL
	}

	msgs := make([]map[string]any, 0, len(history)+1)
	if strings.TrimSpace(systemPrompt) != "" {
		msgs = append(msgs, map[string]any{"role": "system", "content": systemPrompt})
	}
	for _, h := range history {
		msgs = append(msgs, map[string]any{"role": h.Role, "content": h.Content})
	}

	var tools []map[string]any
	if profile.EnableMarketTools {
		for _, td := range MarketToolDefs() {
			tools = append(tools, map[string]any{
				"type": "function",
				"function": map[string]any{
					"name":        td.Name,
					"description": td.Description,
					"parameters":  td.Parameters,
				},
			})
		}
	}

	var fullText strings.Builder
	for round := 0; round < maxToolRounds; round++ {
		bodyMap := map[string]any{
			"model":    effectiveModel(profile),
			"messages": msgs,
			"stream":   true,
		}
		if len(tools) > 0 {
			bodyMap["tools"] = tools
		}

		payload, _ := json.Marshal(bodyMap)
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
		if err != nil {
			return fullText.String(), err
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Accept", "text/event-stream")
		if strings.TrimSpace(profile.APIKey) != "" {
			req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(profile.APIKey))
		}

		resp, err := llmHTTPClient.Do(req)
		if err != nil {
			return fullText.String(), err
		}
		if resp.StatusCode >= 400 {
			errBody, _ := io.ReadAll(io.LimitReader(resp.Body, 8192))
			resp.Body.Close()
			return fullText.String(), fmt.Errorf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(errBody)))
		}

		var roundText strings.Builder
		toolAcc := map[int]*httpToolCall{}
		toolOrder := []int{}

		scanner := bufio.NewScanner(resp.Body)
		scanner.Buffer(make([]byte, 0, 64*1024), 2*1024*1024)
		for scanner.Scan() {
			line := strings.TrimSpace(scanner.Text())
			if !strings.HasPrefix(line, "data:") {
				continue
			}
			data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
			if data == "" || data == "[DONE]" {
				continue
			}
			var chunk struct {
				Choices []struct {
					Delta struct {
						Content          string `json:"content"`
						ReasoningContent string `json:"reasoning_content"`
						Reasoning        string `json:"reasoning"`
						ToolCalls        []struct {
							Index    int    `json:"index"`
							ID       string `json:"id"`
							Function struct {
								Name      string `json:"name"`
								Arguments string `json:"arguments"`
							} `json:"function"`
						} `json:"tool_calls"`
					} `json:"delta"`
				} `json:"choices"`
			}
			if err := json.Unmarshal([]byte(data), &chunk); err != nil {
				continue
			}
			if len(chunk.Choices) == 0 {
				continue
			}
			d := chunk.Choices[0].Delta
			thought := d.ReasoningContent
			if thought == "" {
				thought = d.Reasoning
			}
			if thought != "" {
				emit(model.ProviderEvent{
					Type:      "thought_chunk",
					SessionID: sessionID,
					Text:      thought,
				})
			}
			if d.Content != "" {
				roundText.WriteString(d.Content)
				fullText.WriteString(d.Content)
				emit(model.ProviderEvent{
					Type:      "agent_chunk",
					SessionID: sessionID,
					Text:      d.Content,
				})
			}
			for _, tc := range d.ToolCalls {
				acc, exists := toolAcc[tc.Index]
				if !exists {
					acc = &httpToolCall{}
					toolAcc[tc.Index] = acc
					toolOrder = append(toolOrder, tc.Index)
				}
				if tc.ID != "" {
					acc.ID = tc.ID
				}
				if tc.Function.Name != "" {
					acc.Name += tc.Function.Name
				}
				if tc.Function.Arguments != "" {
					acc.Arguments += tc.Function.Arguments
				}
			}
		}
		scanErr := scanner.Err()
		resp.Body.Close()
		if scanErr != nil && !errors.Is(ctx.Err(), context.Canceled) {
			return fullText.String(), scanErr
		}

		if len(toolOrder) == 0 {
			return fullText.String(), nil
		}

		// Execute requested market tools and append tool results to conversation for next round.
		assistantToolCalls := make([]map[string]any, 0, len(toolOrder))
		toolMsgs := make([]map[string]any, 0, len(toolOrder))
		for _, idx := range toolOrder {
			tc := toolAcc[idx]
			if tc.ID == "" {
				tc.ID = "call_" + uuid.NewString()[:8]
			}
			assistantToolCalls = append(assistantToolCalls, map[string]any{
				"id":   tc.ID,
				"type": "function",
				"function": map[string]any{
					"name":      tc.Name,
					"arguments": tc.Arguments,
				},
			})

			title := marketToolDisplayTitle(tc.Name, tc.Arguments)
			emit(model.ProviderEvent{
				Type:       "tool_call",
				SessionID:  sessionID,
				ToolCallID: tc.ID,
				ToolTitle:  title,
				ToolKind:   "market",
				ToolStatus: "running",
			})
			resStr, toolErr := ExecuteMarketTool(ctx, tc.Name, tc.Arguments)
			status := "completed"
			if toolErr != nil {
				status = "failed"
				resStr = fmt.Sprintf(`{"error":%q}`, toolErr.Error())
			}
			emit(model.ProviderEvent{
				Type:       "tool_update",
				SessionID:  sessionID,
				ToolCallID: tc.ID,
				ToolTitle:  title,
				ToolKind:   "market",
				ToolStatus: status,
			})
			toolMsgs = append(toolMsgs, map[string]any{
				"role":         "tool",
				"tool_call_id": tc.ID,
				"content":      resStr,
			})
		}

		msgs = append(msgs, map[string]any{
			"role":       "assistant",
			"content":    roundText.String(),
			"tool_calls": assistantToolCalls,
		})
		msgs = append(msgs, toolMsgs...)
	}

	return fullText.String(), nil
}

// ---------- Anthropic Messages SSE Streaming + Tool Calling ----------

func streamAnthropic(
	ctx context.Context,
	profile model.ProviderProfile,
	history []chatMsg,
	systemPrompt string,
	sessionID string,
	emit func(model.ProviderEvent),
) (string, error) {
	baseURL := effectiveBaseURL(profile)
	endpoint := baseURL + "/v1/messages"
	if strings.HasSuffix(baseURL, "/v1") {
		endpoint = baseURL + "/messages"
	} else if strings.HasSuffix(baseURL, "/messages") {
		endpoint = baseURL
	}

	msgs := make([]map[string]any, 0, len(history))
	for _, h := range history {
		msgs = append(msgs, map[string]any{"role": h.Role, "content": h.Content})
	}

	var tools []map[string]any
	if profile.EnableMarketTools {
		for _, td := range MarketToolDefs() {
			tools = append(tools, map[string]any{
				"name":         td.Name,
				"description":  td.Description,
				"input_schema": td.Parameters,
			})
		}
	}

	var fullText strings.Builder
	for round := 0; round < maxToolRounds; round++ {
		bodyMap := map[string]any{
			"model":      effectiveModel(profile),
			"max_tokens": 4096,
			"messages":   msgs,
			"stream":     true,
		}
		if strings.TrimSpace(systemPrompt) != "" {
			bodyMap["system"] = systemPrompt
		}
		if len(tools) > 0 {
			bodyMap["tools"] = tools
		}

		payload, _ := json.Marshal(bodyMap)
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
		if err != nil {
			return fullText.String(), err
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Accept", "text/event-stream")
		req.Header.Set("anthropic-version", "2023-06-01")
		if strings.TrimSpace(profile.APIKey) != "" {
			req.Header.Set("x-api-key", strings.TrimSpace(profile.APIKey))
		}

		resp, err := llmHTTPClient.Do(req)
		if err != nil {
			return fullText.String(), err
		}
		if resp.StatusCode >= 400 {
			errBody, _ := io.ReadAll(io.LimitReader(resp.Body, 8192))
			resp.Body.Close()
			return fullText.String(), fmt.Errorf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(errBody)))
		}

		var roundText strings.Builder
		toolByBlock := map[int]*httpToolCall{}
		toolOrder := []int{}

		scanner := bufio.NewScanner(resp.Body)
		scanner.Buffer(make([]byte, 0, 64*1024), 2*1024*1024)
		for scanner.Scan() {
			line := strings.TrimSpace(scanner.Text())
			if !strings.HasPrefix(line, "data:") {
				continue
			}
			data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
			if data == "" {
				continue
			}
			var evt struct {
				Type         string `json:"type"`
				Index        int    `json:"index"`
				ContentBlock struct {
					Type string `json:"type"`
					ID   string `json:"id"`
					Name string `json:"name"`
				} `json:"content_block"`
				Delta struct {
					Type        string `json:"type"`
					Text        string `json:"text"`
					Thinking    string `json:"thinking"`
					PartialJSON string `json:"partial_json"`
				} `json:"delta"`
			}
			if err := json.Unmarshal([]byte(data), &evt); err != nil {
				continue
			}
			switch evt.Type {
			case "content_block_start":
				if evt.ContentBlock.Type == "tool_use" {
					toolByBlock[evt.Index] = &httpToolCall{
						ID:   evt.ContentBlock.ID,
						Name: evt.ContentBlock.Name,
					}
					toolOrder = append(toolOrder, evt.Index)
				}
			case "content_block_delta":
				switch evt.Delta.Type {
				case "thinking_delta":
					if evt.Delta.Thinking != "" {
						emit(model.ProviderEvent{Type: "thought_chunk", SessionID: sessionID, Text: evt.Delta.Thinking})
					}
				case "text_delta":
					if evt.Delta.Text != "" {
						roundText.WriteString(evt.Delta.Text)
						fullText.WriteString(evt.Delta.Text)
						emit(model.ProviderEvent{Type: "agent_chunk", SessionID: sessionID, Text: evt.Delta.Text})
					}
				case "input_json_delta":
					if tc, ok := toolByBlock[evt.Index]; ok {
						tc.Arguments += evt.Delta.PartialJSON
					}
				}
			}
		}
		scanErr := scanner.Err()
		resp.Body.Close()
		if scanErr != nil && !errors.Is(ctx.Err(), context.Canceled) {
			return fullText.String(), scanErr
		}

		if len(toolOrder) == 0 {
			return fullText.String(), nil
		}

		assistantBlocks := make([]map[string]any, 0, len(toolOrder)+1)
		if roundText.Len() > 0 {
			assistantBlocks = append(assistantBlocks, map[string]any{"type": "text", "text": roundText.String()})
		}
		userResultBlocks := make([]map[string]any, 0, len(toolOrder))

		for _, idx := range toolOrder {
			tc := toolByBlock[idx]
			if tc.ID == "" {
				tc.ID = "toolu_" + uuid.NewString()[:8]
			}
			var inputObj any = map[string]any{}
			if strings.TrimSpace(tc.Arguments) != "" {
				_ = json.Unmarshal([]byte(tc.Arguments), &inputObj)
			}
			assistantBlocks = append(assistantBlocks, map[string]any{
				"type":  "tool_use",
				"id":    tc.ID,
				"name":  tc.Name,
				"input": inputObj,
			})

			title := marketToolDisplayTitle(tc.Name, tc.Arguments)
			emit(model.ProviderEvent{
				Type:       "tool_call",
				SessionID:  sessionID,
				ToolCallID: tc.ID,
				ToolTitle:  title,
				ToolKind:   "market",
				ToolStatus: "running",
			})
			resStr, toolErr := ExecuteMarketTool(ctx, tc.Name, tc.Arguments)
			status := "completed"
			isError := false
			if toolErr != nil {
				status = "failed"
				isError = true
				resStr = fmt.Sprintf(`{"error":%q}`, toolErr.Error())
			}
			emit(model.ProviderEvent{
				Type:       "tool_update",
				SessionID:  sessionID,
				ToolCallID: tc.ID,
				ToolTitle:  title,
				ToolKind:   "market",
				ToolStatus: status,
			})
			userResultBlocks = append(userResultBlocks, map[string]any{
				"type":        "tool_result",
				"tool_use_id": tc.ID,
				"content":     resStr,
				"is_error":    isError,
			})
		}

		msgs = append(msgs,
			map[string]any{"role": "assistant", "content": assistantBlocks},
			map[string]any{"role": "user", "content": userResultBlocks},
		)
	}
	return fullText.String(), nil
}

// ---------- Gemini SSE Streaming + Tool Calling ----------

func streamGemini(
	ctx context.Context,
	profile model.ProviderProfile,
	history []chatMsg,
	systemPrompt string,
	sessionID string,
	emit func(model.ProviderEvent),
) (string, error) {
	baseURL := effectiveBaseURL(profile)
	modelName := effectiveModel(profile)
	endpoint := fmt.Sprintf("%s/v1beta/models/%s:streamGenerateContent?alt=sse", baseURL, modelName)
	if strings.Contains(baseURL, "/v1beta") {
		endpoint = fmt.Sprintf("%s/models/%s:streamGenerateContent?alt=sse", baseURL, modelName)
	}

	contents := make([]map[string]any, 0, len(history))
	for _, h := range history {
		role := "user"
		if h.Role == "assistant" {
			role = "model"
		}
		contents = append(contents, map[string]any{
			"role":  role,
			"parts": []map[string]any{{"text": h.Content}},
		})
	}

	var funcDecls []map[string]any
	if profile.EnableMarketTools {
		for _, td := range MarketToolDefs() {
			funcDecls = append(funcDecls, map[string]any{
				"name":        td.Name,
				"description": td.Description,
				"parameters":  td.Parameters,
			})
		}
	}

	var fullText strings.Builder
	for round := 0; round < maxToolRounds; round++ {
		bodyMap := map[string]any{
			"contents": contents,
		}
		if strings.TrimSpace(systemPrompt) != "" {
			bodyMap["systemInstruction"] = map[string]any{
				"parts": []map[string]any{{"text": systemPrompt}},
			}
		}
		if len(funcDecls) > 0 {
			bodyMap["tools"] = []map[string]any{{"functionDeclarations": funcDecls}}
		}

		payload, _ := json.Marshal(bodyMap)
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
		if err != nil {
			return fullText.String(), err
		}
		req.Header.Set("Content-Type", "application/json")
		if strings.TrimSpace(profile.APIKey) != "" {
			req.Header.Set("x-goog-api-key", strings.TrimSpace(profile.APIKey))
		}

		resp, err := llmHTTPClient.Do(req)
		if err != nil {
			return fullText.String(), err
		}
		if resp.StatusCode >= 400 {
			errBody, _ := io.ReadAll(io.LimitReader(resp.Body, 8192))
			resp.Body.Close()
			return fullText.String(), fmt.Errorf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(errBody)))
		}

		var pendingCalls []httpToolCall
		scanner := bufio.NewScanner(resp.Body)
		scanner.Buffer(make([]byte, 0, 64*1024), 2*1024*1024)
		for scanner.Scan() {
			line := strings.TrimSpace(scanner.Text())
			if !strings.HasPrefix(line, "data:") {
				continue
			}
			data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
			if data == "" {
				continue
			}
			var chunk struct {
				Candidates []struct {
					Content struct {
						Parts []struct {
							Text         string `json:"text"`
							Thought      bool   `json:"thought"`
							FunctionCall *struct {
								Name string         `json:"name"`
								Args map[string]any `json:"args"`
							} `json:"functionCall"`
						} `json:"parts"`
					} `json:"content"`
				} `json:"candidates"`
			}
			if err := json.Unmarshal([]byte(data), &chunk); err != nil {
				continue
			}
			if len(chunk.Candidates) == 0 {
				continue
			}
			for _, part := range chunk.Candidates[0].Content.Parts {
				if part.Text != "" {
					if part.Thought {
						emit(model.ProviderEvent{Type: "thought_chunk", SessionID: sessionID, Text: part.Text})
					} else {
						fullText.WriteString(part.Text)
						emit(model.ProviderEvent{Type: "agent_chunk", SessionID: sessionID, Text: part.Text})
					}
				}
				if part.FunctionCall != nil && part.FunctionCall.Name != "" {
					argBytes, _ := json.Marshal(part.FunctionCall.Args)
					pendingCalls = append(pendingCalls, httpToolCall{
						ID:        "gcall_" + uuid.NewString()[:8],
						Name:      part.FunctionCall.Name,
						Arguments: string(argBytes),
					})
				}
			}
		}
		scanErr := scanner.Err()
		resp.Body.Close()
		if scanErr != nil && !errors.Is(ctx.Err(), context.Canceled) {
			return fullText.String(), scanErr
		}

		if len(pendingCalls) == 0 {
			return fullText.String(), nil
		}

		modelParts := make([]map[string]any, 0, len(pendingCalls))
		respParts := make([]map[string]any, 0, len(pendingCalls))
		for _, tc := range pendingCalls {
			var argsObj map[string]any
			_ = json.Unmarshal([]byte(tc.Arguments), &argsObj)
			if argsObj == nil {
				argsObj = map[string]any{}
			}
			modelParts = append(modelParts, map[string]any{
				"functionCall": map[string]any{
					"name": tc.Name,
					"args": argsObj,
				},
			})

			title := marketToolDisplayTitle(tc.Name, tc.Arguments)
			emit(model.ProviderEvent{
				Type:       "tool_call",
				SessionID:  sessionID,
				ToolCallID: tc.ID,
				ToolTitle:  title,
				ToolKind:   "market",
				ToolStatus: "running",
			})
			resStr, toolErr := ExecuteMarketTool(ctx, tc.Name, tc.Arguments)
			status := "completed"
			if toolErr != nil {
				status = "failed"
				resStr = fmt.Sprintf(`{"error":%q}`, toolErr.Error())
			}
			emit(model.ProviderEvent{
				Type:       "tool_update",
				SessionID:  sessionID,
				ToolCallID: tc.ID,
				ToolTitle:  title,
				ToolKind:   "market",
				ToolStatus: status,
			})
			var parsedRes map[string]any
			if json.Unmarshal([]byte(resStr), &parsedRes) != nil {
				parsedRes = map[string]any{"output": resStr}
			}
			respParts = append(respParts, map[string]any{
				"functionResponse": map[string]any{
					"name":     tc.Name,
					"response": parsedRes,
				},
			})
		}

		contents = append(contents,
			map[string]any{"role": "model", "parts": modelParts},
			map[string]any{"role": "user", "parts": respParts},
		)
	}

	return fullText.String(), nil
}

// ---------- Multimodal Vision Extraction via Cloud HTTP API ----------

func extractImageHTTP(
	ctx context.Context,
	profile model.ProviderProfile,
	cleanB64 string,
	mimeType string,
	promptText string,
) (string, error) {
	baseURL := effectiveBaseURL(profile)
	modelName := effectiveModel(profile)

	switch profile.Kind {
	case model.ProviderOpenAI:
		endpoint := baseURL + "/chat/completions"
		if strings.HasSuffix(baseURL, "/chat/completions") {
			endpoint = baseURL
		}
		body := map[string]any{
			"model": modelName,
			"messages": []map[string]any{
				{
					"role": "user",
					"content": []map[string]any{
						{"type": "text", "text": promptText},
						{
							"type": "image_url",
							"image_url": map[string]any{
								"url": fmt.Sprintf("data:%s;base64,%s", mimeType, cleanB64),
							},
						},
					},
				},
			},
		}
		raw, err := doJSONPost(ctx, endpoint, body, map[string]string{
			"Authorization": bearerOrEmpty(profile.APIKey),
		})
		if err != nil {
			return "", err
		}
		var out struct {
			Choices []struct {
				Message struct {
					Content string `json:"content"`
				} `json:"message"`
			} `json:"choices"`
		}
		if err := json.Unmarshal(raw, &out); err != nil {
			return "", err
		}
		if len(out.Choices) == 0 {
			return "", errors.New("模型未返回识别结果")
		}
		return out.Choices[0].Message.Content, nil

	case model.ProviderAnthropic:
		endpoint := baseURL + "/v1/messages"
		if strings.HasSuffix(baseURL, "/v1") {
			endpoint = baseURL + "/messages"
		} else if strings.HasSuffix(baseURL, "/messages") {
			endpoint = baseURL
		}
		body := map[string]any{
			"model":      modelName,
			"max_tokens": 4096,
			"messages": []map[string]any{
				{
					"role": "user",
					"content": []map[string]any{
						{
							"type": "image",
							"source": map[string]any{
								"type":       "base64",
								"media_type": mimeType,
								"data":       cleanB64,
							},
						},
						{"type": "text", "text": promptText},
					},
				},
			},
		}
		raw, err := doJSONPost(ctx, endpoint, body, map[string]string{
			"anthropic-version": "2023-06-01",
			"x-api-key":         strings.TrimSpace(profile.APIKey),
		})
		if err != nil {
			return "", err
		}
		var out struct {
			Content []struct {
				Type string `json:"type"`
				Text string `json:"text"`
			} `json:"content"`
		}
		if err := json.Unmarshal(raw, &out); err != nil {
			return "", err
		}
		var sb strings.Builder
		for _, c := range out.Content {
			if c.Type == "text" {
				sb.WriteString(c.Text)
			}
		}
		return sb.String(), nil

	case model.ProviderGemini:
		endpoint := fmt.Sprintf("%s/v1beta/models/%s:generateContent", baseURL, modelName)
		if strings.Contains(baseURL, "/v1beta") {
			endpoint = fmt.Sprintf("%s/models/%s:generateContent", baseURL, modelName)
		}
		body := map[string]any{
			"contents": []map[string]any{
				{
					"role": "user",
					"parts": []map[string]any{
						{
							"inline_data": map[string]any{
								"mime_type": mimeType,
								"data":      cleanB64,
							},
						},
						{"text": promptText},
					},
				},
			},
		}
		raw, err := doJSONPost(ctx, endpoint, body, map[string]string{
			"x-goog-api-key": strings.TrimSpace(profile.APIKey),
		})
		if err != nil {
			return "", err
		}
		var out struct {
			Candidates []struct {
				Content struct {
					Parts []struct {
						Text string `json:"text"`
					} `json:"parts"`
				} `json:"content"`
			} `json:"candidates"`
		}
		if err := json.Unmarshal(raw, &out); err != nil {
			return "", err
		}
		if len(out.Candidates) == 0 {
			return "", errors.New("模型未返回识别结果")
		}
		var sb strings.Builder
		for _, p := range out.Candidates[0].Content.Parts {
			sb.WriteString(p.Text)
		}
		return sb.String(), nil

	default:
		return "", fmt.Errorf("不支持的识图 Provider 类型: %s", profile.Kind)
	}
}

func testHTTPProvider(ctx context.Context, profile model.ProviderProfile) (string, error) {
	baseURL := effectiveBaseURL(profile)
	modelName := effectiveModel(profile)

	switch profile.Kind {
	case model.ProviderOpenAI:
		endpoint := baseURL + "/chat/completions"
		if strings.HasSuffix(baseURL, "/chat/completions") {
			endpoint = baseURL
		}
		body := map[string]any{
			"model":      modelName,
			"max_tokens": 16,
			"messages":   []map[string]any{{"role": "user", "content": "ping"}},
		}
		if _, err := doJSONPost(ctx, endpoint, body, map[string]string{
			"Authorization": bearerOrEmpty(profile.APIKey),
		}); err != nil {
			return "", err
		}
		return fmt.Sprintf("连接成功（%s）", modelName), nil

	case model.ProviderAnthropic:
		endpoint := baseURL + "/v1/messages"
		if strings.HasSuffix(baseURL, "/v1") {
			endpoint = baseURL + "/messages"
		} else if strings.HasSuffix(baseURL, "/messages") {
			endpoint = baseURL
		}
		body := map[string]any{
			"model":      modelName,
			"max_tokens": 16,
			"messages":   []map[string]any{{"role": "user", "content": "ping"}},
		}
		if _, err := doJSONPost(ctx, endpoint, body, map[string]string{
			"anthropic-version": "2023-06-01",
			"x-api-key":         strings.TrimSpace(profile.APIKey),
		}); err != nil {
			return "", err
		}
		return fmt.Sprintf("连接成功（%s）", modelName), nil

	case model.ProviderGemini:
		endpoint := fmt.Sprintf("%s/v1beta/models/%s:generateContent", baseURL, modelName)
		if strings.Contains(baseURL, "/v1beta") {
			endpoint = fmt.Sprintf("%s/models/%s:generateContent", baseURL, modelName)
		}
		body := map[string]any{
			"contents": []map[string]any{{"role": "user", "parts": []map[string]any{{"text": "ping"}}}},
		}
		if _, err := doJSONPost(ctx, endpoint, body, map[string]string{
			"x-goog-api-key": strings.TrimSpace(profile.APIKey),
		}); err != nil {
			return "", err
		}
		return fmt.Sprintf("连接成功（%s）", modelName), nil

	default:
		return "", fmt.Errorf("不支持的 Provider 类型: %s", profile.Kind)
	}
}

func doJSONPost(ctx context.Context, endpoint string, body any, headers map[string]string) ([]byte, error) {
	payload, err := json.Marshal(body)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	for k, v := range headers {
		if v != "" {
			req.Header.Set(k, v)
		}
	}
	resp, err := llmHTTPClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(raw)))
	}
	return raw, nil
}

func bearerOrEmpty(apiKey string) string {
	k := strings.TrimSpace(apiKey)
	if k == "" {
		return ""
	}
	return "Bearer " + k
}
