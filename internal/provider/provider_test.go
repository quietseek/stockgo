package provider

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"stockgo/internal/model"
)

func TestStreamOpenAI_ThoughtAndText(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/chat/completions" {
			t.Errorf("unexpected path: %s", r.URL.Path)
		}
		if got := r.Header.Get("Authorization"); got != "Bearer test-key" {
			t.Errorf("unexpected auth header: %s", got)
		}
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = w.Write([]byte(
			"data: {\"choices\":[{\"delta\":{\"reasoning_content\":\"先看均线\"}}]}\n\n" +
				"data: {\"choices\":[{\"delta\":{\"content\":\"趋势偏多，\"}}]}\n\n" +
				"data: {\"choices\":[{\"delta\":{\"content\":\"注意控制仓位。\"}}]}\n\n" +
				"data: [DONE]\n\n",
		))
	}))
	defer srv.Close()

	profile := model.ProviderProfile{
		ID:      "oai-1",
		Name:    "OpenAI Test",
		Kind:    model.ProviderOpenAI,
		BaseURL: srv.URL,
		APIKey:  "test-key",
		Model:   "gpt-4o-mini",
	}

	var events []model.ProviderEvent
	reply, err := streamHTTPChat(
		context.Background(),
		profile,
		[]chatMsg{{Role: "user", Content: "诊断茅台"}},
		"系统提示",
		"sess-1",
		func(e model.ProviderEvent) { events = append(events, e) },
	)
	if err != nil {
		t.Fatalf("streamHTTPChat failed: %v", err)
	}
	if reply != "趋势偏多，注意控制仓位。" {
		t.Fatalf("unexpected reply: %q", reply)
	}
	var gotThought, gotText bool
	for _, e := range events {
		if e.Type == "thought_chunk" && e.Text == "先看均线" {
			gotThought = true
		}
		if e.Type == "agent_chunk" && strings.Contains(e.Text, "趋势偏多") {
			gotText = true
		}
	}
	if !gotThought || !gotText {
		t.Fatalf("expected thought and text events, got: %+v", events)
	}
}

func TestStreamAnthropic_ThoughtAndText(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/messages" {
			t.Errorf("unexpected path: %s", r.URL.Path)
		}
		if got := r.Header.Get("x-api-key"); got != "ant-key" {
			t.Errorf("unexpected api key header: %s", got)
		}
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = w.Write([]byte(
			"data: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"thinking_delta\",\"thinking\":\"分析盈利\"}}\n\n" +
				"data: {\"type\":\"content_block_delta\",\"index\":1,\"delta\":{\"type\":\"text_delta\",\"text\":\"建议分批止盈。\"}}\n\n",
		))
	}))
	defer srv.Close()

	profile := model.ProviderProfile{
		ID:      "ant-1",
		Name:    "Claude Test",
		Kind:    model.ProviderAnthropic,
		BaseURL: srv.URL,
		APIKey:  "ant-key",
		Model:   "claude-sonnet-4-20250514",
	}

	var thoughts, texts strings.Builder
	reply, err := streamHTTPChat(
		context.Background(),
		profile,
		[]chatMsg{{Role: "user", Content: "复盘持仓"}},
		"",
		"sess-2",
		func(e model.ProviderEvent) {
			if e.Type == "thought_chunk" {
				thoughts.WriteString(e.Text)
			}
			if e.Type == "agent_chunk" {
				texts.WriteString(e.Text)
			}
		},
	)
	if err != nil {
		t.Fatalf("streamAnthropic failed: %v", err)
	}
	if thoughts.String() != "分析盈利" || reply != "建议分批止盈。" {
		t.Fatalf("unexpected anthropic output: thought=%q reply=%q", thoughts.String(), reply)
	}
}

func TestStreamGemini_Text(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.Contains(r.URL.Path, "gemini-2.5-flash:streamGenerateContent") {
			t.Errorf("unexpected gemini path: %s", r.URL.Path)
		}
		if got := r.Header.Get("x-goog-api-key"); got != "gem-key" {
			t.Errorf("unexpected gemini key header: %s", got)
		}
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = w.Write([]byte(
			"data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"先看大盘\",\"thought\":true}]}}]}\n\n" +
				"data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"大盘震荡上行。\"}]}}]}\n\n",
		))
	}))
	defer srv.Close()

	profile := model.ProviderProfile{
		ID:      "gem-1",
		Name:    "Gemini Test",
		Kind:    model.ProviderGemini,
		BaseURL: srv.URL,
		APIKey:  "gem-key",
		Model:   "gemini-2.5-flash",
	}

	var thoughts strings.Builder
	reply, err := streamHTTPChat(
		context.Background(),
		profile,
		[]chatMsg{{Role: "user", Content: "今日盘面"}},
		"",
		"sess-3",
		func(e model.ProviderEvent) {
			if e.Type == "thought_chunk" {
				thoughts.WriteString(e.Text)
			}
		},
	)
	if err != nil {
		t.Fatalf("streamGemini failed: %v", err)
	}
	if thoughts.String() != "先看大盘" || reply != "大盘震荡上行。" {
		t.Fatalf("unexpected gemini output: thought=%q reply=%q", thoughts.String(), reply)
	}
}

func TestExtractPortfolioFromImage_OpenAI(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		resp := map[string]any{
			"choices": []map[string]any{
				{
					"message": map[string]any{
						"content": `{"kind":"holdings","items":[{"name":"贵州茅台","code":"600519","market":"CN","assetType":"stock","txType":"buy","shares":100,"price":1500,"currency":"CNY"}]}`,
					},
				},
			},
		}
		_ = json.NewEncoder(w).Encode(resp)
	}))
	defer srv.Close()

	svc := NewProviderService(nil)
	profile := model.ProviderProfile{
		ID:             "vision-1",
		Name:           "Vision OpenAI",
		Kind:           model.ProviderOpenAI,
		BaseURL:        srv.URL,
		APIKey:         "sk-vision",
		Model:          "gpt-4o",
		SupportsVision: true,
	}

	res, err := svc.ExtractPortfolioFromImage(profile, "data:image/png;base64,iVBORw0KGgo=", "image/png", "holdings")
	if err != nil {
		t.Fatalf("ExtractPortfolioFromImage failed: %v", err)
	}
	if res.Kind != "holdings" || len(res.Items) != 1 || res.Items[0].Code != "600519" {
		t.Fatalf("unexpected image result: %+v", res)
	}
}

func TestListModels_OpenAI(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			t.Errorf("expected GET, got %s", r.Method)
		}
		if r.URL.Path != "/v1/models" {
			t.Errorf("unexpected path: %s", r.URL.Path)
		}
		if got := r.Header.Get("Authorization"); got != "Bearer sk-list" {
			t.Errorf("unexpected auth header: %s", got)
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"data": []map[string]any{
				{"id": "gpt-4o", "owned_by": "openai"},
				{"id": "deepseek-v4.1-flash", "owned_by": "deepseek"},
				{"id": "gpt-4o", "owned_by": "openai"},
			},
		})
	}))
	defer srv.Close()

	svc := NewProviderService(nil)
	models, err := svc.ListModels(model.ProviderProfile{
		Kind:    model.ProviderOpenAI,
		BaseURL: srv.URL + "/v1",
		APIKey:  "sk-list",
	})
	if err != nil {
		t.Fatalf("ListModels OpenAI failed: %v", err)
	}
	if len(models) != 2 || models[0].ID != "deepseek-v4.1-flash" || models[1].ID != "gpt-4o" {
		t.Fatalf("unexpected models: %+v", models)
	}
}

func TestListModels_Anthropic(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/models" {
			t.Errorf("unexpected path: %s", r.URL.Path)
		}
		if got := r.Header.Get("x-api-key"); got != "ant-list" {
			t.Errorf("unexpected api key header: %s", got)
		}
		if got := r.Header.Get("anthropic-version"); got != "2023-06-01" {
			t.Errorf("unexpected anthropic-version: %s", got)
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"data": []map[string]any{
				{"id": "claude-sonnet-4-20250514", "display_name": "Claude Sonnet 4"},
				{"id": "claude-3-5-haiku-20241022", "display_name": "Claude 3.5 Haiku"},
			},
		})
	}))
	defer srv.Close()

	svc := NewProviderService(nil)
	models, err := svc.ListModels(model.ProviderProfile{
		Kind:    model.ProviderAnthropic,
		BaseURL: srv.URL,
		APIKey:  "ant-list",
	})
	if err != nil {
		t.Fatalf("ListModels Anthropic failed: %v", err)
	}
	if len(models) != 2 || models[0].ID != "claude-3-5-haiku-20241022" || models[1].DisplayName != "Claude Sonnet 4" {
		t.Fatalf("unexpected anthropic models: %+v", models)
	}
}

func TestListModels_Gemini(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1beta/models" {
			t.Errorf("unexpected path: %s", r.URL.Path)
		}
		if got := r.Header.Get("x-goog-api-key"); got != "gem-list" {
			t.Errorf("unexpected gemini key: %s", got)
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"models": []map[string]any{
				{
					"name":                       "models/gemini-2.5-flash",
					"displayName":                "Gemini 2.5 Flash",
					"supportedGenerationMethods": []string{"generateContent", "countTokens"},
				},
				{
					"name":                       "models/text-embedding-004",
					"displayName":                "Text Embedding",
					"supportedGenerationMethods": []string{"embedContent"},
				},
			},
		})
	}))
	defer srv.Close()

	svc := NewProviderService(nil)
	models, err := svc.ListModels(model.ProviderProfile{
		Kind:    model.ProviderGemini,
		BaseURL: srv.URL,
		APIKey:  "gem-list",
	})
	if err != nil {
		t.Fatalf("ListModels Gemini failed: %v", err)
	}
	if len(models) != 1 || models[0].ID != "gemini-2.5-flash" || models[0].DisplayName != "Gemini 2.5 Flash" {
		t.Fatalf("unexpected gemini models: %+v", models)
	}
}

func TestListModels_Validation(t *testing.T) {
	svc := NewProviderService(nil)
	if _, err := svc.ListModels(model.ProviderProfile{Kind: model.ProviderOpenAI, BaseURL: "https://api.openai.com/v1"}); err == nil {
		t.Fatalf("expected error when api key is empty for remote url")
	}
	if _, err := svc.ListModels(model.ProviderProfile{Kind: model.ProviderACP}); err == nil {
		t.Fatalf("expected error for ACP provider")
	}
}

func TestStreamOpenAI_ToolFailureEmitsToolDetail(t *testing.T) {
	round := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		round++
		w.Header().Set("Content-Type", "text/event-stream")
		if round == 1 {
			_, _ = w.Write([]byte(
				"data: {\"choices\":[{\"delta\":{\"tool_calls\":[{\"index\":0,\"id\":\"call_1\",\"function\":{\"name\":\"unknown_tool\",\"arguments\":\"{}\"}}]}}]}\n\n" +
					"data: [DONE]\n\n",
			))
			return
		}
		_, _ = w.Write([]byte(
			"data: {\"choices\":[{\"delta\":{\"content\":\"已处理\"}}]}\n\n" +
				"data: [DONE]\n\n",
		))
	}))
	defer srv.Close()

	profile := model.ProviderProfile{
		ID:                "oai-tool-err",
		Name:              "OpenAI Tool Test",
		Kind:              model.ProviderOpenAI,
		BaseURL:           srv.URL,
		APIKey:            "test-key",
		Model:             "gpt-4o-mini",
		EnableMarketTools: true,
	}

	var events []model.ProviderEvent
	_, err := streamHTTPChat(
		context.Background(),
		profile,
		[]chatMsg{{Role: "user", Content: "测试工具报错"}},
		"",
		"sess-tool",
		func(e model.ProviderEvent) { events = append(events, e) },
	)
	if err != nil {
		t.Fatalf("streamHTTPChat failed: %v", err)
	}
	var gotFailedDetail bool
	for _, e := range events {
		if e.Type == "tool_update" && e.ToolStatus == "failed" && strings.Contains(e.ToolDetail, "未知行情工具") {
			gotFailedDetail = true
		}
	}
	if !gotFailedDetail {
		t.Fatalf("expected failed tool_update event to include ToolDetail, got: %+v", events)
	}
}

func TestSendSessionPrompt_IsolatesSessionsAndRestoresHistory(t *testing.T) {
	var seenBodies [][]map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var payload struct {
			Messages []map[string]any `json:"messages"`
		}
		if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
			t.Errorf("decode request failed: %v", err)
		}
		seenBodies = append(seenBodies, payload.Messages)

		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = w.Write([]byte("data: {\"choices\":[{\"delta\":{\"content\":\"收到\"}}]}\n\n" + "data: [DONE]\n\n"))
	}))
	defer srv.Close()

	svc := NewProviderService(nil)
	profile := model.ProviderProfile{
		ID:      "oai-sess",
		Name:    "OpenAI Session Test",
		Kind:    model.ProviderOpenAI,
		BaseURL: srv.URL,
		APIKey:  "sk-sess",
		Model:   "gpt-4o-mini",
	}

	waitIdle := func() {
		deadline := time.Now().Add(3 * time.Second)
		for time.Now().Before(deadline) {
			if !svc.GetStatus().Busy {
				return
			}
			time.Sleep(5 * time.Millisecond)
		}
		t.Fatalf("timed out waiting for provider to become idle")
	}

	// Turn 1 in session A
	if err := svc.SendSessionPrompt(profile, "sess-A", nil, "分析中芯国际", ""); err != nil {
		t.Fatalf("sess-A turn 1 failed: %v", err)
	}
	waitIdle()

	// Turn 1 in session B must NOT contain session A's messages
	if err := svc.SendSessionPrompt(profile, "sess-B", nil, "组合复盘", ""); err != nil {
		t.Fatalf("sess-B turn 1 failed: %v", err)
	}
	waitIdle()

	// Turn 2 in session A with explicit restored history
	resumedHistory := []model.ChatMessage{
		{Role: "user", Content: "分析中芯国际"},
		{Role: "assistant", Content: "中芯国际关键支撑 88.5"},
	}
	if err := svc.SendSessionPrompt(profile, "sess-A", resumedHistory, "跌破 88.5 怎么办？", ""); err != nil {
		t.Fatalf("sess-A turn 2 failed: %v", err)
	}
	waitIdle()

	if len(seenBodies) != 3 {
		t.Fatalf("expected 3 HTTP calls, got %d", len(seenBodies))
	}

	// Session B call should only have system + 1 user message ("组合复盘"), zero mention of 中芯国际
	rawB, _ := json.Marshal(seenBodies[1])
	if strings.Contains(string(rawB), "中芯国际") {
		t.Fatalf("session B leaked session A context: %s", string(rawB))
	}
	if len(seenBodies[1]) != 2 {
		t.Fatalf("expected 2 messages (system + user) in session B, got %d: %s", len(seenBodies[1]), string(rawB))
	}

	// Resumed Session A call should have system + 2 history + 1 new user = 4 messages, no "组合复盘"
	rawA2, _ := json.Marshal(seenBodies[2])
	if strings.Contains(string(rawA2), "组合复盘") {
		t.Fatalf("session A leaked session B context: %s", string(rawA2))
	}
	if len(seenBodies[2]) != 4 || !strings.Contains(string(rawA2), "中芯国际关键支撑 88.5") {
		t.Fatalf("expected restored history in session A, got %d msgs: %s", len(seenBodies[2]), string(rawA2))
	}
}
