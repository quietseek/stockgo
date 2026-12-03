package acpclient

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	acp "github.com/coder/acp-go-sdk"

	"stockgo/internal/model"
)

const imageExtractSystemPrompt = `你是一个高精度的股票/基金持仓与交易截图结构化提取引擎。
请仔细识别上传的券商或行情软件截图（可能是同花顺、东方财富、雪球、富途、老虎、招商/华泰等券商持仓页、交割单/成交记录、或自选股列表），提取其中**所有可见的标的或交易记录**。

只输出**纯 JSON 对象**，不要包含任何解释、前后缀文字或多余内容。JSON 结构必须严格遵循：
{
  "kind": "holdings" | "transactions" | "watchlist",
  "items": [
    {
      "name": "股票或基金名称（如 贵州茅台 / 腾讯控股 / 英伟达 / 沪深300ETF）",
      "code": "股票或基金代码（如 600519 / 00700 / NVDA / 510300，截图中未显示可留空字符串）",
      "market": "CN" | "HK" | "US" | "FUND",
      "assetType": "stock" | "etf" | "fund",
      "txType": "buy" | "sell" | "dividend" | "fee" | "watch",
      "shares": 100,
      "price": 1480.5,
      "amount": 0,
      "fee": 0,
      "currency": "CNY" | "HKD" | "USD",
      "executedAt": "YYYY-MM-DDTHH:mm",
      "note": "简短备注（如 截图导入）"
    }
  ]
}

提取规则：
1. 如果是【持仓总览截图】（有持仓股数与成本价/摊薄成本）：
   - kind 填 "holdings"，每条记录的 txType 填 "buy"，shares 填当前持仓数量，price 填成本价（注意不是现价！如果没有成本价只有现价则填现价并在 note 注明"按现价估算"）。
   - 如果某只标的持仓数量为 0，txType 填 "watch"。
2. 如果是【成交记录/交割单截图】（含买入/卖出/分红/手续费明细）：
   - kind 填 "transactions"，按实际方向填 txType ("buy"/"sell"/"dividend"/"fee")，提取成交数量、成交均价、手续费/印花税和成交时间。
3. 如果是【自选股列表截图】（仅有名称/代码/涨跌幅，无持仓与买卖）：
   - kind 填 "watchlist"，txType 填 "watch"，shares/price 填 0。
4. 市场与币种判断：
   - 6位数字（6/0/3/8/4开头）股票或51/56/58/15/16开头ETF -> market="CN", currency="CNY"
   - 场外公募基金（常见名称含混合/指数/债/联接/QDII，或6位基金代码） -> market="FUND", assetType="fund", currency="CNY"
   - 5位数字或明确港股（如腾讯/美团/小米/阿里等港币计价） -> market="HK", currency="HKD"
   - 英文 Ticker 或美元计价美股（如 NVDA/AAPL/TSLA/QQQ） -> market="US", currency="USD"
5. 所有数值字段必须是纯数字（不要带逗号、元、股、$ 等单位），不要遗漏任何一行，不要编造截图中不存在的标的。`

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

	promptText := imageExtractSystemPrompt
	switch strings.ToLower(strings.TrimSpace(modeHint)) {
	case "holdings":
		promptText += "\n\n用户提示：这是一张【持仓列表截图】，请重点提取股票名称/代码、持仓股数与成本价。"
	case "transactions":
		promptText += "\n\n用户提示：这是一张【交易记录/交割单截图】，请重点提取买卖方向、成交数量、成交均价、手续费与时间。"
	case "watchlist":
		promptText += "\n\n用户提示：这是一张【自选股列表截图】，请提取所有股票/基金名称与代码（txType 设为 watch）。"
	}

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

// ImageExtractPrompt builds the structured extraction prompt for broker/watchlist screenshots.
func ImageExtractPrompt(modeHint string) string {
	promptText := imageExtractSystemPrompt
	switch strings.ToLower(strings.TrimSpace(modeHint)) {
	case "holdings":
		promptText += "\n\n用户提示：这是一张【持仓列表截图】，请重点提取股票名称/代码、持仓股数与成本价。"
	case "transactions":
		promptText += "\n\n用户提示：这是一张【交易记录/交割单截图】，请重点提取买卖方向、成交数量、成交均价、手续费与时间。"
	case "watchlist":
		promptText += "\n\n用户提示：这是一张【自选股列表截图】，请提取所有股票/基金名称与代码（txType 设为 watch）。"
	}
	return promptText
}

// NormalizeImageBase64 strips data-URI headers and whitespace from base64 image input.
func NormalizeImageBase64(raw, mimeType string) (string, string) {
	return normalizeImageBase64(raw, mimeType)
}

// ParseImageImportJSON parses and normalizes the JSON returned by a vision model.
func ParseImageImportJSON(raw string) (model.ImageImportResult, error) {
	return parseImageImportJSON(raw)
}

func normalizeImageBase64(raw, mimeType string) (string, string) {
	trimmed := strings.TrimSpace(raw)
	mime := strings.TrimSpace(mimeType)

	if strings.HasPrefix(trimmed, "data:") {
		if comma := strings.Index(trimmed, ","); comma > 0 {
			header := trimmed[5:comma]
			if semi := strings.Index(header, ";"); semi > 0 {
				if m := strings.TrimSpace(header[:semi]); m != "" {
					mime = m
				}
			}
			trimmed = trimmed[comma+1:]
		}
	}
	if mime == "" {
		mime = "image/png"
	}
	// Strip whitespace/newlines from base64 data
	trimmed = strings.Map(func(r rune) rune {
		if r == '\n' || r == '\r' || r == ' ' || r == '\t' {
			return -1
		}
		return r
	}, trimmed)
	return trimmed, mime
}

func parseImageImportJSON(raw string) (model.ImageImportResult, error) {
	candidate := extractJSONObject(raw)
	if candidate == "" {
		return model.ImageImportResult{}, errors.New("返回内容中未找到 JSON 对象")
	}

	var res model.ImageImportResult
	if err := json.Unmarshal([]byte(candidate), &res); err != nil {
		// Fallback: handle plain array of items if agent returned `[...]` directly.
		var items []model.ExtractedImportItem
		if arrErr := json.Unmarshal([]byte(candidate), &items); arrErr == nil {
			res = model.ImageImportResult{
				Kind:  "holdings",
				Items: items,
			}
		} else {
			return model.ImageImportResult{}, err
		}
	}

	nowStr := time.Now().Format("2006-01-02T15:04")
	cleaned := make([]model.ExtractedImportItem, 0, len(res.Items))
	for _, item := range res.Items {
		item.Name = strings.TrimSpace(item.Name)
		item.Code = strings.TrimSpace(item.Code)
		if item.Name == "" && item.Code == "" {
			continue
		}
		item.Market = normalizeExtractedMarket(item.Market, item.Code, item.AssetType)
		if item.AssetType == "" {
			if item.Market == model.MarketFund {
				item.AssetType = model.AssetFund
			} else {
				item.AssetType = model.AssetStock
			}
		}
		if item.Currency == "" {
			switch item.Market {
			case model.MarketHK:
				item.Currency = model.CurrencyHKD
			case model.MarketUS:
				item.Currency = model.CurrencyUSD
			default:
				item.Currency = model.CurrencyCNY
			}
		}
		switch strings.ToLower(strings.TrimSpace(item.TxType)) {
		case "buy", "sell", "dividend", "fee", "watch":
			item.TxType = strings.ToLower(strings.TrimSpace(item.TxType))
		default:
			if item.Shares > 0 {
				item.TxType = "buy"
			} else {
				item.TxType = "watch"
			}
		}
		if item.ExecutedAt == "" {
			item.ExecutedAt = nowStr
		}
		if item.Note == "" {
			item.Note = "截图导入"
		}
		cleaned = append(cleaned, item)
	}

	res.Items = cleaned
	if res.Kind == "" {
		res.Kind = "holdings"
	}
	return res, nil
}

func extractJSONObject(raw string) string {
	s := strings.TrimSpace(raw)
	// Strip markdown code fences if present
	if idx := strings.Index(s, "```"); idx >= 0 {
		rest := s[idx+3:]
		if nl := strings.Index(rest, "\n"); nl >= 0 {
			rest = rest[nl+1:]
		}
		if end := strings.Index(rest, "```"); end >= 0 {
			s = strings.TrimSpace(rest[:end])
		}
	}

	objStart := strings.Index(s, "{")
	objEnd := strings.LastIndex(s, "}")
	arrStart := strings.Index(s, "[")
	arrEnd := strings.LastIndex(s, "]")

	if objStart >= 0 && objEnd > objStart && (arrStart < 0 || objStart < arrStart) {
		return s[objStart : objEnd+1]
	}
	if arrStart >= 0 && arrEnd > arrStart {
		return s[arrStart : arrEnd+1]
	}
	return ""
}

func normalizeExtractedMarket(m model.Market, code string, asset model.AssetType) model.Market {
	switch strings.ToUpper(string(m)) {
	case "CN", "A", "SH", "SZ", "BJ":
		if asset == model.AssetFund {
			return model.MarketFund
		}
		return model.MarketCN
	case "HK":
		return model.MarketHK
	case "US":
		return model.MarketUS
	case "FUND", "JJ":
		return model.MarketFund
	}

	c := strings.TrimSpace(code)
	if len(c) == 5 && isAllDigits(c) {
		return model.MarketHK
	}
	if c != "" && isAlphaTicker(c) {
		return model.MarketUS
	}
	if asset == model.AssetFund {
		return model.MarketFund
	}
	return model.MarketCN
}

func isAllDigits(s string) bool {
	if s == "" {
		return false
	}
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}

func isAlphaTicker(s string) bool {
	hasLetter := false
	for _, r := range s {
		if (r >= 'A' && r <= 'Z') || (r >= 'a' && r <= 'z') {
			hasLetter = true
			continue
		}
		if r == '.' || r == '-' {
			continue
		}
		return false
	}
	return hasLetter
}
