package provider

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"golang.org/x/text/encoding/simplifiedchinese"
)

// ToolDefinition describes a built-in read-only market tool exposed to cloud HTTP Providers.
type ToolDefinition struct {
	Name        string
	Description string
	Parameters  map[string]any
}

// MarketToolDefs returns the read-only market data tools available to cloud HTTP Providers.
func MarketToolDefs() []ToolDefinition {
	return []ToolDefinition{
		{
			Name:        "search_stock",
			Description: "按名称或代码模糊搜索 A股、港股、美股、ETF 或公募基金，返回标准标的 symbol（如 sh600519、hk00700、usNVDA）。",
			Parameters: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"query": map[string]any{
						"type":        "string",
						"description": "股票或基金名称、拼音或代码，例如：比亚迪、00700、AAPL",
					},
				},
				"required": []string{"query"},
			},
		},
		{
			Name:        "get_quotes",
			Description: "查询 1 到 10 只股票/ETF 的实时行情报价（最新价、涨跌幅、今开、最高、最低、成交额、市盈率、总市值）。",
			Parameters: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"symbols": map[string]any{
						"type":        "array",
						"items":       map[string]any{"type": "string"},
						"description": "标准标的列表，例如 [\"sh600519\", \"sz002594\", \"hk00700\", \"usNVDA\"]",
					},
				},
				"required": []string{"symbols"},
			},
		},
		{
			Name:        "get_kline",
			Description: "获取单只标的近期 K 线（日K/周K/月K）及 MA5/MA10/MA20 均线摘要。",
			Parameters: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"symbol": map[string]any{
						"type":        "string",
						"description": "标准标的 symbol，例如 sh600519、sz300750、hk00700、usAAPL",
					},
					"period": map[string]any{
						"type":        "string",
						"enum":        []string{"daily", "weekly", "monthly"},
						"description": "K线周期：daily(日K)、weekly(周K)、monthly(月K)，默认 daily",
					},
					"count": map[string]any{
						"type":        "integer",
						"description": "返回最近多少根 K 线，默认 20，最大 60",
					},
				},
				"required": []string{"symbol"},
			},
		},
		{
			Name:        "get_fund_flow",
			Description: "获取 A 股近期主力资金、超大单、大单、散户净流入情况。",
			Parameters: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"symbol": map[string]any{
						"type":        "string",
						"description": "A 股 symbol，例如 sh600519、sz300750",
					},
				},
				"required": []string{"symbol"},
			},
		},
		{
			Name:        "get_market_indices",
			Description: "获取全球核心大盘指数最新点位与涨跌幅（上证、深证、创业板、恒生指数、纳斯达克、标普500）。",
			Parameters: map[string]any{
				"type":       "object",
				"properties": map[string]any{},
			},
		},
		{
			Name:        "get_stock_news",
			Description: "获取个股最新公告或 7×24 财经市场快讯。传入 A 股 symbol 时返回该股近期公告；不传 symbol 时返回最新 7×24 市场快讯。",
			Parameters: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"symbol": map[string]any{
						"type":        "string",
						"description": "可选。标准标的 symbol（如 sh600519、sz300750）；留空则获取最新 7×24 市场快讯。",
					},
					"limit": map[string]any{
						"type":        "integer",
						"description": "返回条数，默认 8，最大 15。",
					},
				},
			},
		},
		{
			Name:        "get_financial_summary",
			Description: "获取股票最近 4 期核心财务指标摘要（营业收入及同比、归母净利润及同比、ROE、毛利率、资产负债率、每股收益），支持 A股、港股、美股。",
			Parameters: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"symbol": map[string]any{
						"type":        "string",
						"description": "标准标的 symbol，例如 sh600519、sz300750、hk00700、usAAPL",
					},
				},
				"required": []string{"symbol"},
			},
		},
		{
			Name:        "get_sector_rank",
			Description: "获取 A 股行业板块或概念板块实时涨跌幅与主力资金净流入排行，用于把握市场主线与板块强弱。",
			Parameters: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"kind": map[string]any{
						"type":        "string",
						"enum":        []string{"industry", "concept"},
						"description": "板块类型：industry(行业板块) 或 concept(概念板块)，默认 industry",
					},
					"order": map[string]any{
						"type":        "string",
						"enum":        []string{"top", "bottom"},
						"description": "排序方向：top(领涨排行) 或 bottom(领跌排行)，默认 top",
					},
					"limit": map[string]any{
						"type":        "integer",
						"description": "返回数量，默认 10，最大 20",
					},
				},
			},
		},
		{
			Name:        "get_fund_holdings",
			Description: "获取公募基金或场内 ETF 最新披露的前十大重仓股及持仓占比，用于底层资产穿透分析。",
			Parameters: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"symbol": map[string]any{
						"type":        "string",
						"description": "6 位基金或 ETF 代码，例如 005827、jj110011、sh510300",
					},
				},
				"required": []string{"symbol"},
			},
		},
	}
}

const marketDefaultUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) StockGo/1.0"

var marketHTTPClient = &http.Client{
	Timeout: 10 * time.Second,
}

func decodeGB18030(b []byte) string {
	decoded, err := simplifiedchinese.GB18030.NewDecoder().Bytes(b)
	if err != nil {
		return string(b)
	}
	return string(decoded)
}

// ExecuteMarketTool runs one of the built-in read-only market tools and returns a compact JSON string.
func ExecuteMarketTool(ctx context.Context, name string, argsJSON string) (string, error) {
	var args map[string]any
	if strings.TrimSpace(argsJSON) != "" {
		_ = json.Unmarshal([]byte(argsJSON), &args)
	}
	if args == nil {
		args = map[string]any{}
	}

	switch name {
	case "search_stock":
		q, _ := args["query"].(string)
		return execSearchStock(ctx, strings.TrimSpace(q))
	case "get_quotes":
		syms := extractStringSlice(args["symbols"])
		if len(syms) == 0 {
			if single, ok := args["symbol"].(string); ok && strings.TrimSpace(single) != "" {
				syms = []string{strings.TrimSpace(single)}
			}
		}
		return execGetQuotes(ctx, syms)
	case "get_kline":
		sym, _ := args["symbol"].(string)
		period, _ := args["period"].(string)
		count := 20
		if v, ok := args["count"].(float64); ok && v > 0 {
			count = int(v)
		}
		return execGetKline(ctx, strings.TrimSpace(sym), strings.TrimSpace(period), count)
	case "get_fund_flow":
		sym, _ := args["symbol"].(string)
		return execGetFundFlow(ctx, strings.TrimSpace(sym))
	case "get_market_indices":
		return execGetQuotes(ctx, []string{"sh000001", "sz399001", "sz399006", "hkHSI", "usIXIC", "usINX"})
	case "get_stock_news":
		sym, _ := args["symbol"].(string)
		limit := 8
		if v, ok := args["limit"].(float64); ok && v > 0 {
			limit = int(v)
		}
		return execGetStockNews(ctx, strings.TrimSpace(sym), limit)
	case "get_financial_summary":
		sym, _ := args["symbol"].(string)
		return execGetFinancialSummary(ctx, strings.TrimSpace(sym))
	case "get_sector_rank":
		kind, _ := args["kind"].(string)
		order, _ := args["order"].(string)
		limit := 10
		if v, ok := args["limit"].(float64); ok && v > 0 {
			limit = int(v)
		}
		return execGetSectorRank(ctx, strings.TrimSpace(kind), strings.TrimSpace(order), limit)
	case "get_fund_holdings":
		sym, _ := args["symbol"].(string)
		return execGetFundHoldings(ctx, strings.TrimSpace(sym))
	default:
		return "", fmt.Errorf("未知行情工具: %s", name)
	}
}

func marketToolDisplayTitle(name string, argsJSON string) string {
	var args map[string]any
	_ = json.Unmarshal([]byte(argsJSON), &args)
	switch name {
	case "search_stock":
		if q, _ := args["query"].(string); q != "" {
			return fmt.Sprintf("搜索标的: %s", q)
		}
		return "搜索标的"
	case "get_quotes":
		syms := extractStringSlice(args["symbols"])
		if len(syms) > 0 {
			return fmt.Sprintf("查询实时行情: %s", strings.Join(syms, ", "))
		}
		return "查询实时行情"
	case "get_kline":
		sym, _ := args["symbol"].(string)
		period, _ := args["period"].(string)
		if period == "" {
			period = "daily"
		}
		return fmt.Sprintf("查询 K 线: %s (%s)", sym, period)
	case "get_fund_flow":
		sym, _ := args["symbol"].(string)
		return fmt.Sprintf("查询资金流向: %s", sym)
	case "get_market_indices":
		return "查询核心大盘指数"
	case "get_stock_news":
		if sym, _ := args["symbol"].(string); strings.TrimSpace(sym) != "" {
			return fmt.Sprintf("查询公告与资讯: %s", strings.TrimSpace(sym))
		}
		return "查询 7×24 市场快讯"
	case "get_financial_summary":
		sym, _ := args["symbol"].(string)
		return fmt.Sprintf("查询财务摘要: %s", strings.TrimSpace(sym))
	case "get_sector_rank":
		kind, _ := args["kind"].(string)
		order, _ := args["order"].(string)
		kLabel := "行业板块"
		if strings.EqualFold(kind, "concept") {
			kLabel = "概念板块"
		}
		oLabel := "领涨"
		if strings.EqualFold(order, "bottom") {
			oLabel = "领跌"
		}
		return fmt.Sprintf("查询%s%s排行", kLabel, oLabel)
	case "get_fund_holdings":
		sym, _ := args["symbol"].(string)
		return fmt.Sprintf("查询基金重仓: %s", strings.TrimSpace(sym))
	default:
		return name
	}
}

func extractStringSlice(v any) []string {
	arr, ok := v.([]any)
	if !ok {
		return nil
	}
	out := make([]string, 0, len(arr))
	for _, item := range arr {
		if s, ok := item.(string); ok && strings.TrimSpace(s) != "" {
			out = append(out, strings.TrimSpace(s))
		}
	}
	return out
}

func httpGetBytes(ctx context.Context, rawURL string, headers map[string]string) ([]byte, error) {
	const maxAttempts = 2
	var lastErr error
	for attempt := 0; attempt < maxAttempts; attempt++ {
		if attempt > 0 {
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(150 * time.Millisecond):
			}
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("User-Agent", marketDefaultUA)
		req.Header.Set("Accept", "application/json, text/plain, */*")
		for k, v := range headers {
			req.Header.Set(k, v)
		}
		resp, err := marketHTTPClient.Do(req)
		if err != nil {
			lastErr = err
			if ctx.Err() != nil {
				return nil, err
			}
			continue
		}
		if resp.StatusCode != http.StatusOK {
			resp.Body.Close()
			lastErr = fmt.Errorf("HTTP %d", resp.StatusCode)
			if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode >= 500 {
				continue
			}
			return nil, lastErr
		}
		body, readErr := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
		resp.Body.Close()
		if readErr != nil {
			lastErr = readErr
			if ctx.Err() != nil {
				return nil, readErr
			}
			continue
		}
		return body, nil
	}
	return nil, lastErr
}

func execSearchStock(ctx context.Context, query string) (string, error) {
	if query == "" {
		return `{"results":[]}`, nil
	}
	if out, err := execSearchStockEastmoney(ctx, query); err == nil {
		return out, nil
	} else {
		if fbOut, fbErr := execSearchStockTencent(ctx, query); fbErr == nil {
			return fbOut, nil
		}
		return "", err
	}
}

func execSearchStockEastmoney(ctx context.Context, query string) (string, error) {
	endpoint := "https://searchapi.eastmoney.com/api/suggest/get?input=" +
		url.QueryEscape(query) +
		"&type=14&token=D43BF722C8E33BDC906FB84D85E326E8&count=8"
	body, err := httpGetBytes(ctx, endpoint, nil)
	if err != nil {
		return "", err
	}
	var payload struct {
		QuotationCodeTable struct {
			Data []struct {
				Code             string `json:"Code"`
				Name             string `json:"Name"`
				MktNum           string `json:"MktNum"`
				SecurityTypeName string `json:"SecurityTypeName"`
			} `json:"Data"`
		} `json:"QuotationCodeTable"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return "", err
	}
	type item struct {
		Symbol string `json:"symbol"`
		Code   string `json:"code"`
		Name   string `json:"name"`
		Market string `json:"market"`
		Type   string `json:"type"`
	}
	out := make([]item, 0, len(payload.QuotationCodeTable.Data))
	for _, d := range payload.QuotationCodeTable.Data {
		sym, mkt := eastmoneyMktToSymbol(d.MktNum, d.Code)
		if sym == "" {
			continue
		}
		out = append(out, item{
			Symbol: sym,
			Code:   d.Code,
			Name:   d.Name,
			Market: mkt,
			Type:   d.SecurityTypeName,
		})
	}
	b, _ := json.Marshal(map[string]any{"results": out})
	return string(b), nil
}

func execSearchStockTencent(ctx context.Context, query string) (string, error) {
	endpoint := "https://smartbox.gtimg.cn/s3/?v=2&q=" + url.QueryEscape(query) + "&t=all"
	body, err := httpGetBytes(ctx, endpoint, map[string]string{
		"Referer": "https://gu.qq.com/",
	})
	if err != nil {
		return "", err
	}
	raw := strings.TrimSpace(string(body))
	start := strings.IndexByte(raw, '"')
	end := strings.LastIndexByte(raw, '"')
	if start < 0 || end <= start {
		return `{"results":[]}`, nil
	}
	inner := raw[start+1 : end]
	if unquoted, uerr := strconv.Unquote(`"` + inner + `"`); uerr == nil {
		inner = unquoted
	}
	type item struct {
		Symbol string `json:"symbol"`
		Code   string `json:"code"`
		Name   string `json:"name"`
		Market string `json:"market"`
		Type   string `json:"type"`
	}
	out := make([]item, 0, 8)
	for _, entry := range strings.Split(inner, "^") {
		parts := strings.Split(entry, "~")
		if len(parts) < 5 {
			continue
		}
		mktRaw := strings.ToLower(strings.TrimSpace(parts[0]))
		codeRaw := strings.TrimSpace(parts[1])
		name := strings.TrimSpace(parts[2])
		secType := strings.TrimSpace(parts[4])
		if codeRaw == "" || name == "" {
			continue
		}
		var sym, mkt, cleanCode string
		switch mktRaw {
		case "sh", "sz", "bj":
			cleanCode = codeRaw
			sym = mktRaw + cleanCode
			mkt = "CN"
		case "hk":
			cleanCode = strings.ToUpper(codeRaw)
			sym = "hk" + cleanCode
			mkt = "HK"
		case "us":
			cleanCode = strings.ToUpper(codeRaw)
			if dot := strings.IndexByte(cleanCode, '.'); dot > 0 {
				cleanCode = cleanCode[:dot]
			}
			sym = "us" + cleanCode
			mkt = "US"
		default:
			continue
		}
		out = append(out, item{
			Symbol: sym,
			Code:   cleanCode,
			Name:   name,
			Market: mkt,
			Type:   secType,
		})
		if len(out) >= 8 {
			break
		}
	}
	b, _ := json.Marshal(map[string]any{"results": out})
	return string(b), nil
}

func eastmoneyMktToSymbol(mktNum, code string) (string, string) {
	code = strings.TrimSpace(code)
	if code == "" {
		return "", ""
	}
	switch mktNum {
	case "1":
		return "sh" + code, "CN"
	case "0":
		if strings.HasPrefix(code, "8") || strings.HasPrefix(code, "4") || strings.HasPrefix(code, "92") {
			return "bj" + code, "CN"
		}
		return "sz" + code, "CN"
	case "116":
		return "hk" + code, "HK"
	case "105", "106", "107":
		return "us" + strings.ToUpper(code), "US"
	default:
		return "", ""
	}
}

func symbolToEastmoneySecID(sym string) (string, error) {
	s := strings.TrimSpace(sym)
	lower := strings.ToLower(s)
	switch {
	case strings.HasPrefix(lower, "sh"):
		return "1." + s[2:], nil
	case strings.HasPrefix(lower, "sz"):
		return "0." + s[2:], nil
	case strings.HasPrefix(lower, "bj"):
		return "0." + s[2:], nil
	case strings.HasPrefix(lower, "hk"):
		return "116." + strings.ToUpper(s[2:]), nil
	case strings.HasPrefix(lower, "us"):
		code := strings.ToUpper(s[2:])
		return "105." + code, nil
	default:
		// Bare 6-digit CN stock code fallback
		if len(s) == 6 && isDigitsOnly(s) {
			if strings.HasPrefix(s, "6") || strings.HasPrefix(s, "5") {
				return "1." + s, nil
			}
			return "0." + s, nil
		}
		return "", fmt.Errorf("无法识别的标的代码: %s", sym)
	}
}

func normalizeTencentCode(sym string) string {
	s := strings.TrimSpace(sym)
	lower := strings.ToLower(s)
	switch {
	case strings.HasPrefix(lower, "sh"), strings.HasPrefix(lower, "sz"), strings.HasPrefix(lower, "bj"):
		return lower
	case strings.HasPrefix(lower, "hk"):
		return "hk" + strings.ToUpper(s[2:])
	case strings.HasPrefix(lower, "us"):
		return "us" + strings.ToUpper(s[2:])
	default:
		if len(s) == 6 && isDigitsOnly(s) {
			if strings.HasPrefix(s, "6") || strings.HasPrefix(s, "5") {
				return "sh" + s
			}
			return "sz" + s
		}
		return s
	}
}

type quoteOut struct {
	Symbol        string  `json:"symbol"`
	Name          string  `json:"name"`
	Price         float64 `json:"price"`
	Change        float64 `json:"change"`
	ChangePercent float64 `json:"changePercent"`
	Open          float64 `json:"open"`
	PrevClose     float64 `json:"prevClose"`
	High          float64 `json:"high"`
	Low           float64 `json:"low"`
	Amount        float64 `json:"amount"`
	PE            float64 `json:"pe,omitempty"`
	PB            float64 `json:"pb,omitempty"`
	MarketCap     float64 `json:"marketCap,omitempty"`
}

func toTencentQuoteCode(sym string) string {
	s := strings.TrimSpace(sym)
	lower := strings.ToLower(s)
	switch {
	case strings.HasPrefix(lower, "sh"), strings.HasPrefix(lower, "sz"), strings.HasPrefix(lower, "bj"):
		return lower
	case strings.HasPrefix(lower, "hk"):
		code := strings.ToUpper(s[2:])
		if isDigitsOnly(code) {
			for len(code) < 5 {
				code = "0" + code
			}
		}
		return "r_hk" + code
	case strings.HasPrefix(lower, "us"):
		code := strings.ToUpper(s[2:])
		switch code {
		case "IXIC", ".IXIC":
			return "us.IXIC"
		case "INX", ".INX":
			return "us.INX"
		case "DJI", ".DJI":
			return "us.DJI"
		case "NDX", ".NDX":
			return "us.NDX"
		default:
			return "us" + code
		}
	default:
		if len(s) == 6 && isDigitsOnly(s) {
			if strings.HasPrefix(s, "6") || strings.HasPrefix(s, "5") {
				return "sh" + s
			}
			if strings.HasPrefix(s, "8") || strings.HasPrefix(s, "4") || strings.HasPrefix(s, "92") {
				return "bj" + s
			}
			return "sz" + s
		}
		return ""
	}
}

func execGetQuotes(ctx context.Context, symbols []string) (string, error) {
	if len(symbols) == 0 {
		return `{"quotes":[]}`, nil
	}
	if len(symbols) > 10 {
		symbols = symbols[:10]
	}
	// Primary: Tencent qt.gtimg.cn (reliable, avoids Eastmoney push2 WAF EOF drops).
	if out, err := execGetQuotesTencent(ctx, symbols); err == nil {
		return out, nil
	} else {
		// Fallback: Eastmoney push2 ulist.
		if fbOut, fbErr := execGetQuotesEastmoney(ctx, symbols); fbErr == nil {
			return fbOut, nil
		}
		return "", err
	}
}

func execGetQuotesTencent(ctx context.Context, symbols []string) (string, error) {
	queryCodes := make([]string, 0, len(symbols))
	keyToSymbol := make(map[string]string, len(symbols))
	for _, s := range symbols {
		qCode := toTencentQuoteCode(s)
		if qCode == "" {
			continue
		}
		if _, dup := keyToSymbol[qCode]; dup {
			continue
		}
		queryCodes = append(queryCodes, qCode)
		keyToSymbol[qCode] = normalizeTencentCode(s)
	}
	if len(queryCodes) == 0 {
		return `{"quotes":[]}`, nil
	}
	endpoint := "https://qt.gtimg.cn/q=" + strings.Join(queryCodes, ",")
	body, err := httpGetBytes(ctx, endpoint, map[string]string{
		"Referer": "https://gu.qq.com/",
	})
	if err != nil {
		return "", err
	}
	text := decodeGB18030(body)
	parsed := make(map[string]quoteOut, len(queryCodes))
	for _, stmt := range strings.Split(text, ";") {
		stmt = strings.TrimSpace(stmt)
		if stmt == "" {
			continue
		}
		eq := strings.IndexByte(stmt, '=')
		if eq < 0 {
			continue
		}
		key := strings.TrimPrefix(strings.TrimSpace(stmt[:eq]), "v_")
		if key == "" || key == "pv_none_match" {
			continue
		}
		val := strings.Trim(strings.TrimSpace(stmt[eq+1:]), `"`)
		if val == "" {
			continue
		}
		parts := strings.Split(val, "~")
		if len(parts) < 38 {
			continue
		}
		mktCode := strings.TrimSpace(parts[0])
		isCN := mktCode == "1" || mktCode == "51" || mktCode == "62"
		amount := toFloat(parts[37])
		if isCN {
			// parts[35] has "price/volume/amountInYuan" for CN stocks; parts[37] is in 万元.
			if sub := strings.Split(parts[35], "/"); len(sub) >= 3 && toFloat(sub[2]) > 0 {
				amount = toFloat(sub[2])
			} else {
				amount = amount * 10000
			}
		}
		var pe, pb, mcap float64
		if len(parts) > 39 {
			pe = toFloat(parts[39])
		}
		if len(parts) > 45 && toFloat(parts[45]) > 0 {
			mcap = round2(toFloat(parts[45]) * 1e8)
		}
		if isCN && len(parts) > 46 {
			pb = toFloat(parts[46])
		}
		sym := keyToSymbol[key]
		if sym == "" {
			sym = strings.TrimPrefix(key, "r_")
		}
		parsed[key] = quoteOut{
			Symbol:        sym,
			Name:          strings.TrimSpace(parts[1]),
			Price:         toFloat(parts[3]),
			PrevClose:     toFloat(parts[4]),
			Open:          toFloat(parts[5]),
			Change:        toFloat(parts[31]),
			ChangePercent: toFloat(parts[32]),
			High:          toFloat(parts[33]),
			Low:           toFloat(parts[34]),
			Amount:        round2(amount),
			PE:            pe,
			PB:            pb,
			MarketCap:     mcap,
		}
	}
	results := make([]quoteOut, 0, len(queryCodes))
	for _, qc := range queryCodes {
		if q, ok := parsed[qc]; ok {
			results = append(results, q)
		}
	}
	if len(results) == 0 {
		return "", errors.New("腾讯行情未返回有效报价")
	}
	b, _ := json.Marshal(map[string]any{"quotes": results})
	return string(b), nil
}

func execGetQuotesEastmoney(ctx context.Context, symbols []string) (string, error) {
	secids := make([]string, 0, len(symbols))
	codes := make([]string, 0, len(symbols))
	for _, s := range symbols {
		id, err := symbolToEastmoneySecID(s)
		if err != nil {
			continue
		}
		switch strings.ToLower(strings.TrimSpace(s)) {
		case "hkhsi":
			id = "100.HSI"
		case "usixic", "us.ixic":
			id = "100.NDX"
		case "usinx", "us.inx":
			id = "100.SPX"
		}
		secids = append(secids, id)
		codes = append(codes, normalizeTencentCode(s))
	}
	if len(secids) == 0 {
		return `{"quotes":[]}`, nil
	}
	endpoint := "https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&invt=2&fields=f2,f3,f4,f5,f6,f9,f12,f13,f14,f15,f16,f17,f18,f20,f23&secids=" +
		url.QueryEscape(strings.Join(secids, ","))
	body, err := httpGetBytes(ctx, endpoint, map[string]string{
		"Referer": "https://quote.eastmoney.com/",
	})
	if err != nil {
		return "", err
	}
	var payload struct {
		Data struct {
			Diff []map[string]any `json:"diff"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return "", err
	}
	results := make([]quoteOut, 0, len(payload.Data.Diff))
	for i, d := range payload.Data.Diff {
		sym := ""
		if i < len(codes) {
			sym = codes[i]
		}
		if sym == "" {
			sym, _ = d["f12"].(string)
		}
		name, _ := d["f14"].(string)
		results = append(results, quoteOut{
			Symbol:        sym,
			Name:          name,
			Price:         toFloat(d["f2"]),
			ChangePercent: toFloat(d["f3"]),
			Change:        toFloat(d["f4"]),
			Amount:        toFloat(d["f6"]),
			PE:            toFloat(d["f9"]),
			High:          toFloat(d["f15"]),
			Low:           toFloat(d["f16"]),
			Open:          toFloat(d["f17"]),
			PrevClose:     toFloat(d["f18"]),
			MarketCap:     toFloat(d["f20"]),
			PB:            toFloat(d["f23"]),
		})
	}
	b, _ := json.Marshal(map[string]any{"quotes": results})
	return string(b), nil
}

type klineBar struct {
	Date      string  `json:"date"`
	Open      float64 `json:"open"`
	Close     float64 `json:"close"`
	High      float64 `json:"high"`
	Low       float64 `json:"low"`
	Volume    float64 `json:"volume"`
	ChangePct float64 `json:"changePct"`
	MA5       float64 `json:"ma5,omitempty"`
	MA10      float64 `json:"ma10,omitempty"`
	MA20      float64 `json:"ma20,omitempty"`
}

func execGetKline(ctx context.Context, symbol, period string, count int) (string, error) {
	if _, err := symbolToEastmoneySecID(symbol); err != nil {
		return "", err
	}
	if period == "" {
		period = "daily"
	}
	if count <= 0 {
		count = 20
	}
	if count > 60 {
		count = 60
	}
	// Primary: Tencent web.ifzq.gtimg.cn (pure UTF-8 JSON, avoids push2his EOF drops).
	if out, err := execGetKlineTencent(ctx, symbol, period, count); err == nil {
		return out, nil
	} else {
		// Fallback 1: Sina CN daily K-line.
		if strings.EqualFold(period, "daily") {
			if sinaOut, sinaErr := execGetKlineSina(ctx, symbol, count); sinaErr == nil {
				return sinaOut, nil
			}
		}
		// Fallback 2: Eastmoney push2his.
		if emOut, emErr := execGetKlineEastmoney(ctx, symbol, period, count); emErr == nil {
			return emOut, nil
		}
		return "", err
	}
}

func finalizeKlineOutput(symbol, name, period string, allBars []klineBar, count int) string {
	for i := range allBars {
		if i > 0 && allBars[i].ChangePct == 0 && allBars[i-1].Close > 0 {
			allBars[i].ChangePct = round2((allBars[i].Close - allBars[i-1].Close) / allBars[i-1].Close * 100)
		}
		if i >= 4 {
			allBars[i].MA5 = round2(avgClose(allBars[i-4 : i+1]))
		}
		if i >= 9 {
			allBars[i].MA10 = round2(avgClose(allBars[i-9 : i+1]))
		}
		if i >= 19 {
			allBars[i].MA20 = round2(avgClose(allBars[i-19 : i+1]))
		}
	}
	if len(allBars) > count {
		allBars = allBars[len(allBars)-count:]
	}
	b, _ := json.Marshal(map[string]any{
		"symbol": symbol,
		"name":   name,
		"period": period,
		"bars":   allBars,
	})
	return string(b)
}

func resolveTencentUSKlineCode(ctx context.Context, usSym string) string {
	code := strings.ToUpper(strings.TrimPrefix(strings.TrimPrefix(strings.TrimSpace(usSym), "us"), "US"))
	if strings.Contains(code, ".") {
		return "us" + code
	}
	body, err := httpGetBytes(ctx, "https://qt.gtimg.cn/q=us"+url.QueryEscape(code), map[string]string{
		"Referer": "https://gu.qq.com/",
	})
	if err == nil {
		text := decodeGB18030(body)
		if eq := strings.IndexByte(text, '='); eq >= 0 {
			val := strings.Trim(strings.TrimSuffix(strings.TrimSpace(text[eq+1:]), ";"), `"`)
			if parts := strings.Split(val, "~"); len(parts) > 2 && strings.Contains(parts[2], ".") {
				return "us" + strings.ToUpper(strings.TrimSpace(parts[2]))
			}
		}
	}
	return "us" + code + ".OQ"
}

func toTencentKlineCode(ctx context.Context, sym string) string {
	s := strings.TrimSpace(sym)
	lower := strings.ToLower(s)
	switch {
	case strings.HasPrefix(lower, "sh"), strings.HasPrefix(lower, "sz"), strings.HasPrefix(lower, "bj"):
		return lower
	case strings.HasPrefix(lower, "hk"):
		code := strings.ToUpper(s[2:])
		if isDigitsOnly(code) {
			for len(code) < 5 {
				code = "0" + code
			}
		}
		return "hk" + code
	case strings.HasPrefix(lower, "us"):
		return resolveTencentUSKlineCode(ctx, s)
	default:
		return normalizeTencentCode(s)
	}
}

func execGetKlineTencent(ctx context.Context, symbol, period string, count int) (string, error) {
	tPeriod := "day"
	switch strings.ToLower(period) {
	case "weekly":
		tPeriod = "week"
	case "monthly":
		tPeriod = "month"
	}
	lmt := count + 20
	tCode := toTencentKlineCode(ctx, symbol)
	if tCode == "" {
		return "", fmt.Errorf("无法识别的标的代码: %s", symbol)
	}
	endpoint := fmt.Sprintf(
		"https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=%s,%s,,,%d,qfq",
		url.QueryEscape(tCode), tPeriod, lmt,
	)
	body, err := httpGetBytes(ctx, endpoint, map[string]string{
		"Referer": "https://gu.qq.com/",
	})
	if err != nil {
		return "", err
	}
	var payload struct {
		Code int                        `json:"code"`
		Data map[string]json.RawMessage `json:"data"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return "", err
	}
	rawStock, ok := payload.Data[tCode]
	if !ok {
		for _, v := range payload.Data {
			rawStock = v
			ok = true
			break
		}
	}
	if !ok || len(rawStock) == 0 {
		return "", fmt.Errorf("腾讯 K 线返回空数据: %s", symbol)
	}
	var stockMap map[string]json.RawMessage
	if err := json.Unmarshal(rawStock, &stockMap); err != nil {
		return "", err
	}
	var rawBars json.RawMessage
	for _, key := range []string{"qfq" + tPeriod, tPeriod} {
		if v, exists := stockMap[key]; exists && len(v) > 2 {
			rawBars = v
			break
		}
	}
	if len(rawBars) == 0 {
		return "", fmt.Errorf("腾讯 K 线无 %s 数据: %s", tPeriod, symbol)
	}
	var rows [][]any
	if err := json.Unmarshal(rawBars, &rows); err != nil {
		return "", err
	}
	if len(rows) == 0 {
		return "", fmt.Errorf("腾讯 K 线为空: %s", symbol)
	}
	name := ""
	if qtRaw, exists := stockMap["qt"]; exists {
		var qtMap map[string][]any
		if json.Unmarshal(qtRaw, &qtMap) == nil {
			for _, arr := range qtMap {
				if len(arr) > 1 {
					if s, ok := arr[1].(string); ok && strings.TrimSpace(s) != "" {
						name = strings.TrimSpace(s)
						break
					}
				}
			}
		}
	}
	allBars := make([]klineBar, 0, len(rows))
	for _, row := range rows {
		if len(row) < 6 {
			continue
		}
		dateStr, _ := row[0].(string)
		if dateStr == "" {
			continue
		}
		allBars = append(allBars, klineBar{
			Date:   dateStr,
			Open:   toFloat(row[1]),
			Close:  toFloat(row[2]),
			High:   toFloat(row[3]),
			Low:    toFloat(row[4]),
			Volume: toFloat(row[5]),
		})
	}
	if len(allBars) == 0 {
		return "", fmt.Errorf("腾讯 K 线解析为空: %s", symbol)
	}
	return finalizeKlineOutput(symbol, name, period, allBars, count), nil
}

func execGetKlineSina(ctx context.Context, symbol string, count int) (string, error) {
	cnCode, ok := toCNCanonicalCode(symbol)
	if !ok {
		return "", fmt.Errorf("新浪 K 线仅支持 A 股: %s", symbol)
	}
	lmt := count + 20
	endpoint := fmt.Sprintf(
		"https://quotes.sina.cn/cn/api/json_v2.php/CN_MarketDataService.getKLineData?symbol=%s&scale=240&ma=no&datalen=%d",
		url.QueryEscape(cnCode), lmt,
	)
	body, err := httpGetBytes(ctx, endpoint, map[string]string{
		"Referer": "https://finance.sina.com.cn/",
	})
	if err != nil {
		return "", err
	}
	var rows []struct {
		Day    string `json:"day"`
		Open   string `json:"open"`
		High   string `json:"high"`
		Low    string `json:"low"`
		Close  string `json:"close"`
		Volume string `json:"volume"`
	}
	if err := json.Unmarshal(body, &rows); err != nil {
		return "", err
	}
	if len(rows) == 0 {
		return "", fmt.Errorf("新浪 K 线为空: %s", symbol)
	}
	allBars := make([]klineBar, 0, len(rows))
	for _, r := range rows {
		allBars = append(allBars, klineBar{
			Date:   r.Day,
			Open:   toFloat(r.Open),
			Close:  toFloat(r.Close),
			High:   toFloat(r.High),
			Low:    toFloat(r.Low),
			Volume: toFloat(r.Volume),
		})
	}
	return finalizeKlineOutput(symbol, "", "daily", allBars, count), nil
}

func execGetKlineEastmoney(ctx context.Context, symbol, period string, count int) (string, error) {
	secid, err := symbolToEastmoneySecID(symbol)
	if err != nil {
		return "", err
	}
	klt := "101"
	switch strings.ToLower(period) {
	case "weekly":
		klt = "102"
	case "monthly":
		klt = "103"
	}
	// Fetch extra 20 bars to compute MA20 accurately.
	lmt := count + 20
	endpoint := fmt.Sprintf(
		"https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=%s&fields1=f1,f2,f3&fields2=f51,f52,f53,f54,f55,f56,f59&klt=%s&fqt=1&end=20500101&lmt=%d",
		url.QueryEscape(secid), klt, lmt,
	)
	body, err := httpGetBytes(ctx, endpoint, map[string]string{
		"Referer": "https://quote.eastmoney.com/",
	})
	if err != nil {
		return "", err
	}
	var payload struct {
		Data struct {
			Code   string   `json:"code"`
			Name   string   `json:"name"`
			Klines []string `json:"klines"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return "", err
	}
	allBars := make([]klineBar, 0, len(payload.Data.Klines))
	for _, line := range payload.Data.Klines {
		parts := strings.Split(line, ",")
		if len(parts) < 7 {
			continue
		}
		o, _ := strconv.ParseFloat(parts[1], 64)
		c, _ := strconv.ParseFloat(parts[2], 64)
		h, _ := strconv.ParseFloat(parts[3], 64)
		l, _ := strconv.ParseFloat(parts[4], 64)
		v, _ := strconv.ParseFloat(parts[5], 64)
		pct, _ := strconv.ParseFloat(parts[6], 64)
		allBars = append(allBars, klineBar{
			Date:      parts[0],
			Open:      o,
			Close:     c,
			High:      h,
			Low:       l,
			Volume:    v,
			ChangePct: pct,
		})
	}
	return finalizeKlineOutput(symbol, payload.Data.Name, period, allBars, count), nil
}

func avgClose(bars []klineBar) float64 {
	var sum float64
	for _, b := range bars {
		sum += b.Close
	}
	if len(bars) == 0 {
		return 0
	}
	return sum / float64(len(bars))
}

type flowRow struct {
	Date       string  `json:"date"`
	MainNet    float64 `json:"mainNet"`
	SmallNet   float64 `json:"smallNet"`
	MediumNet  float64 `json:"mediumNet"`
	LargeNet   float64 `json:"largeNet"`
	SuperLarge float64 `json:"superLargeNet"`
}

func toCNCanonicalCode(sym string) (string, bool) {
	s := strings.TrimSpace(sym)
	lower := strings.ToLower(s)
	switch {
	case strings.HasPrefix(lower, "sh"), strings.HasPrefix(lower, "sz"), strings.HasPrefix(lower, "bj"):
		code := s[2:]
		if len(code) == 6 && isDigitsOnly(code) {
			return lower[:2] + code, true
		}
	default:
		if len(s) == 6 && isDigitsOnly(s) {
			if strings.HasPrefix(s, "6") || strings.HasPrefix(s, "5") {
				return "sh" + s, true
			}
			if strings.HasPrefix(s, "8") || strings.HasPrefix(s, "4") || strings.HasPrefix(s, "92") {
				return "bj" + s, true
			}
			return "sz" + s, true
		}
	}
	return "", false
}

func execGetFundFlow(ctx context.Context, symbol string) (string, error) {
	if _, err := symbolToEastmoneySecID(symbol); err != nil {
		return "", err
	}
	// Primary: Sina MoneyFlow historical daily fund flow (avoids push2his WAF EOF drops).
	if out, err := execGetFundFlowSina(ctx, symbol); err == nil {
		return out, nil
	} else {
		// Fallback: Eastmoney push2his fflow.
		if fbOut, fbErr := execGetFundFlowEastmoney(ctx, symbol); fbErr == nil {
			return fbOut, nil
		}
		return "", err
	}
}

func execGetFundFlowSina(ctx context.Context, symbol string) (string, error) {
	cnCode, ok := toCNCanonicalCode(symbol)
	if !ok {
		return "", fmt.Errorf("资金流向仅支持 A 股代码: %s", symbol)
	}
	endpoint := fmt.Sprintf(
		"https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/MoneyFlow.ssl_qsfx_lscjfb?page=1&num=10&sort=opendate&asc=0&daima=%s",
		url.QueryEscape(cnCode),
	)
	body, err := httpGetBytes(ctx, endpoint, map[string]string{
		"Referer": "https://finance.sina.com.cn/",
	})
	if err != nil {
		return "", err
	}
	var rawRows []struct {
		OpenDate string `json:"opendate"`
		R0Net    string `json:"r0_net"`
		R1Net    string `json:"r1_net"`
		R2Net    string `json:"r2_net"`
		R3Net    string `json:"r3_net"`
	}
	if err := json.Unmarshal(body, &rawRows); err != nil {
		return "", err
	}
	if len(rawRows) == 0 {
		return "", fmt.Errorf("新浪资金流向返回空数据: %s", symbol)
	}
	rows := make([]flowRow, 0, len(rawRows))
	for i := len(rawRows) - 1; i >= 0; i-- {
		r := rawRows[i]
		superN := round2(toFloat(r.R0Net))
		largeN := round2(toFloat(r.R1Net))
		medN := round2(toFloat(r.R2Net))
		smallN := round2(toFloat(r.R3Net))
		rows = append(rows, flowRow{
			Date:       r.OpenDate,
			MainNet:    round2(superN + largeN),
			SmallNet:   smallN,
			MediumNet:  medN,
			LargeNet:   largeN,
			SuperLarge: superN,
		})
	}
	b, _ := json.Marshal(map[string]any{
		"symbol": symbol,
		"unit":   "元",
		"days":   rows,
	})
	return string(b), nil
}

func execGetFundFlowEastmoney(ctx context.Context, symbol string) (string, error) {
	secid, err := symbolToEastmoneySecID(symbol)
	if err != nil {
		return "", err
	}
	endpoint := fmt.Sprintf(
		"https://push2his.eastmoney.com/api/qt/stock/fflow/daykline/get?secid=%s&lmt=10&fields1=f1,f2,f3&fields2=f51,f52,f53,f54,f55,f56",
		url.QueryEscape(secid),
	)
	body, err := httpGetBytes(ctx, endpoint, map[string]string{
		"Referer": "https://data.eastmoney.com/",
	})
	if err != nil {
		return "", err
	}
	var payload struct {
		Data struct {
			Name   string   `json:"name"`
			Klines []string `json:"klines"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return "", err
	}
	rows := make([]flowRow, 0, len(payload.Data.Klines))
	for _, line := range payload.Data.Klines {
		parts := strings.Split(line, ",")
		if len(parts) < 6 {
			continue
		}
		mainN, _ := strconv.ParseFloat(parts[1], 64)
		smallN, _ := strconv.ParseFloat(parts[2], 64)
		medN, _ := strconv.ParseFloat(parts[3], 64)
		largeN, _ := strconv.ParseFloat(parts[4], 64)
		superN, _ := strconv.ParseFloat(parts[5], 64)
		rows = append(rows, flowRow{
			Date:       parts[0],
			MainNet:    mainN,
			SmallNet:   smallN,
			MediumNet:  medN,
			LargeNet:   largeN,
			SuperLarge: superN,
		})
	}
	b, _ := json.Marshal(map[string]any{
		"symbol": symbol,
		"name":   payload.Data.Name,
		"unit":   "元",
		"days":   rows,
	})
	return string(b), nil
}

// ---------- New Phase 1 Read-Only Research Tools ----------

func extractCNCode6(sym string) (string, bool) {
	s := strings.TrimSpace(sym)
	lower := strings.ToLower(s)
	switch {
	case strings.HasPrefix(lower, "sh"), strings.HasPrefix(lower, "sz"), strings.HasPrefix(lower, "bj"):
		code := s[2:]
		if len(code) == 6 && isDigitsOnly(code) {
			return code, true
		}
	default:
		if len(s) == 6 && isDigitsOnly(s) {
			return s, true
		}
	}
	return "", false
}

func extractFundCode6(sym string) (string, bool) {
	s := strings.TrimSpace(sym)
	lower := strings.ToLower(s)
	for _, prefix := range []string{"jj", "sh", "sz", "bj", "of"} {
		if strings.HasPrefix(lower, prefix) {
			s = s[len(prefix):]
			break
		}
	}
	if len(s) == 6 && isDigitsOnly(s) {
		return s, true
	}
	return "", false
}

// symbolToEastmoneySecuCode returns (secuCode, marketKind) e.g. ("600519.SH", "CN"), ("00700.HK", "HK"), ("AAPL", "US").
func symbolToEastmoneySecuCode(sym string) (string, string, error) {
	s := strings.TrimSpace(sym)
	lower := strings.ToLower(s)
	switch {
	case strings.HasPrefix(lower, "sh"):
		return s[2:] + ".SH", "CN", nil
	case strings.HasPrefix(lower, "sz"):
		return s[2:] + ".SZ", "CN", nil
	case strings.HasPrefix(lower, "bj"):
		return s[2:] + ".BJ", "CN", nil
	case strings.HasPrefix(lower, "hk"):
		code := strings.ToUpper(s[2:])
		for len(code) < 5 && isDigitsOnly(code) {
			code = "0" + code
		}
		return code + ".HK", "HK", nil
	case strings.HasPrefix(lower, "us"):
		return strings.ToUpper(s[2:]), "US", nil
	default:
		if len(s) == 6 && isDigitsOnly(s) {
			if strings.HasPrefix(s, "6") || strings.HasPrefix(s, "5") {
				return s + ".SH", "CN", nil
			}
			if strings.HasPrefix(s, "8") || strings.HasPrefix(s, "4") || strings.HasPrefix(s, "92") {
				return s + ".BJ", "CN", nil
			}
			return s + ".SZ", "CN", nil
		}
		return "", "", fmt.Errorf("无法识别的标的代码: %s", sym)
	}
}

type newsItemOut struct {
	Time     string `json:"time"`
	Title    string `json:"title"`
	Category string `json:"category,omitempty"`
	Summary  string `json:"summary,omitempty"`
}

func execGetStockNews(ctx context.Context, symbol string, limit int) (string, error) {
	if limit <= 0 {
		limit = 8
	}
	if limit > 15 {
		limit = 15
	}
	if code6, ok := extractCNCode6(symbol); ok {
		endpoint := fmt.Sprintf(
			"https://np-anotice-stock.eastmoney.com/api/security/ann?page_size=%d&page_index=1&ann_type=A&stock_list=%s",
			limit, url.QueryEscape(code6),
		)
		body, err := httpGetBytes(ctx, endpoint, map[string]string{
			"Referer": "https://data.eastmoney.com/",
		})
		if err == nil {
			if out, perr := parseStockAnnouncementsJSON(symbol, body); perr == nil {
				return out, nil
			}
		}
	}
	// Fallback or empty symbol: 7x24 market fast news.
	endpoint := fmt.Sprintf(
		"https://np-listapi.eastmoney.com/comm/web/getFastNewsList?client=web&biz=web_724&fastColumn=102&sortEnd=&pageSize=%d&req_trace=1",
		limit,
	)
	body, err := httpGetBytes(ctx, endpoint, map[string]string{
		"Referer": "https://kuaixun.eastmoney.com/",
	})
	if err != nil {
		return "", err
	}
	return parseFastNewsJSON(symbol, body)
}

func parseStockAnnouncementsJSON(symbol string, body []byte) (string, error) {
	var payload struct {
		Data struct {
			List []struct {
				Title      string `json:"title"`
				NoticeDate string `json:"notice_date"`
				Columns    []struct {
					ColumnName string `json:"column_name"`
				} `json:"columns"`
			} `json:"list"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return "", err
	}
	items := make([]newsItemOut, 0, len(payload.Data.List))
	for _, row := range payload.Data.List {
		cat := ""
		if len(row.Columns) > 0 {
			cat = row.Columns[0].ColumnName
		}
		dateStr := row.NoticeDate
		if len(dateStr) >= 10 {
			dateStr = dateStr[:10]
		}
		items = append(items, newsItemOut{
			Time:     dateStr,
			Title:    strings.TrimSpace(row.Title),
			Category: cat,
		})
	}
	b, _ := json.Marshal(map[string]any{
		"source": "stock_announcements",
		"symbol": symbol,
		"items":  items,
	})
	return string(b), nil
}

func parseFastNewsJSON(symbol string, body []byte) (string, error) {
	var payload struct {
		Data struct {
			FastNewsList []struct {
				Title    string `json:"title"`
				Digest   string `json:"digest"`
				ShowTime string `json:"showTime"`
			} `json:"fastNewsList"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return "", err
	}
	items := make([]newsItemOut, 0, len(payload.Data.FastNewsList))
	for _, row := range payload.Data.FastNewsList {
		summary := strings.TrimSpace(row.Digest)
		if runes := []rune(summary); len(runes) > 120 {
			summary = string(runes[:120]) + "…"
		}
		items = append(items, newsItemOut{
			Time:    row.ShowTime,
			Title:   strings.TrimSpace(row.Title),
			Summary: summary,
		})
	}
	b, _ := json.Marshal(map[string]any{
		"source": "market_7x24_fastnews",
		"symbol": symbol,
		"items":  items,
	})
	return string(b), nil
}

type financialPeriodOut struct {
	Period          string  `json:"period"`
	Revenue         float64 `json:"revenue,omitempty"`
	RevenueYoYPct   float64 `json:"revenueYoYPct,omitempty"`
	NetProfit       float64 `json:"netProfit,omitempty"`
	NetProfitYoYPct float64 `json:"netProfitYoYPct,omitempty"`
	ROEPct          float64 `json:"roePct,omitempty"`
	GrossMarginPct  float64 `json:"grossMarginPct,omitempty"`
	DebtRatioPct    float64 `json:"debtRatioPct,omitempty"`
	EPS             float64 `json:"eps,omitempty"`
}

func execGetFinancialSummary(ctx context.Context, symbol string) (string, error) {
	secuCode, mkt, err := symbolToEastmoneySecuCode(symbol)
	if err != nil {
		return "", err
	}
	var endpoint string
	switch mkt {
	case "CN":
		filter := fmt.Sprintf(`(SECUCODE="%s")`, secuCode)
		endpoint = "https://datacenter.eastmoney.com/securities/api/data/v1/get?reportName=RPT_F10_FINANCE_MAINFINADATA" +
			"&columns=SECURITY_CODE,SECURITY_NAME_ABBR,REPORT_DATE_NAME,TOTALOPERATEREVE,TOTALOPERATEREVETZ,PARENTNETPROFIT,PARENTNETPROFITTZ,ROEJQ,XSMLL,ZCFZL,EPSJB" +
			"&filter=" + url.QueryEscape(filter) + "&pageNumber=1&pageSize=4&sortTypes=-1&sortColumns=REPORT_DATE"
	case "HK":
		filter := fmt.Sprintf(`(SECUCODE="%s")`, secuCode)
		endpoint = "https://datacenter.eastmoney.com/securities/api/data/v1/get?reportName=RPT_HKF10_FN_MAININDICATOR" +
			"&columns=SECURITY_CODE,SECURITY_NAME_ABBR,REPORT_DATE,OPERATE_INCOME,OPERATE_INCOME_YOY,HOLDER_PROFIT,HOLDER_PROFIT_YOY,ROE_AVG,GROSS_PROFIT_RATIO,DEBT_ASSET_RATIO,BASIC_EPS" +
			"&filter=" + url.QueryEscape(filter) + "&pageNumber=1&pageSize=4&sortTypes=-1&sortColumns=REPORT_DATE"
	case "US":
		filter := fmt.Sprintf(`(SECURITY_CODE="%s")`, secuCode)
		endpoint = "https://datacenter.eastmoney.com/securities/api/data/v1/get?reportName=RPT_USF10_FN_GMAININDICATOR" +
			"&columns=SECURITY_CODE,SECURITY_NAME_ABBR,REPORT_DATE,OPERATE_INCOME,OPERATE_INCOME_YOY,PARENT_HOLDER_NETPROFIT,PARENT_HOLDER_NETPROFIT_YOY,ROE_AVG,GROSS_PROFIT_RATIO,DEBT_ASSET_RATIO,BASIC_EPS" +
			"&filter=" + url.QueryEscape(filter) + "&pageNumber=1&pageSize=4&sortTypes=-1&sortColumns=REPORT_DATE"
	default:
		return "", fmt.Errorf("暂不支持该市场的财务摘要查询: %s", symbol)
	}

	body, err := httpGetBytes(ctx, endpoint, map[string]string{
		"Referer": "https://emweb.securities.eastmoney.com/",
	})
	if err != nil {
		return "", err
	}
	return parseFinancialSummaryJSON(symbol, mkt, body)
}

func parseFinancialSummaryJSON(symbol, market string, body []byte) (string, error) {
	var payload struct {
		Result struct {
			Data []map[string]any `json:"data"`
		} `json:"result"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return "", err
	}
	name := ""
	periods := make([]financialPeriodOut, 0, len(payload.Result.Data))
	for _, row := range payload.Result.Data {
		if name == "" {
			if s, ok := row["SECURITY_NAME_ABBR"].(string); ok {
				name = s
			}
		}
		switch market {
		case "CN":
			period, _ := row["REPORT_DATE_NAME"].(string)
			periods = append(periods, financialPeriodOut{
				Period:          period,
				Revenue:         round2(toFloat(row["TOTALOPERATEREVE"])),
				RevenueYoYPct:   round2(toFloat(row["TOTALOPERATEREVETZ"])),
				NetProfit:       round2(toFloat(row["PARENTNETPROFIT"])),
				NetProfitYoYPct: round2(toFloat(row["PARENTNETPROFITTZ"])),
				ROEPct:          round2(toFloat(row["ROEJQ"])),
				GrossMarginPct:  round2(toFloat(row["XSMLL"])),
				DebtRatioPct:    round2(toFloat(row["ZCFZL"])),
				EPS:             round2(toFloat(row["EPSJB"])),
			})
		case "HK":
			period, _ := row["REPORT_DATE"].(string)
			if len(period) >= 10 {
				period = period[:10]
			}
			periods = append(periods, financialPeriodOut{
				Period:          period,
				Revenue:         round2(toFloat(row["OPERATE_INCOME"])),
				RevenueYoYPct:   round2(toFloat(row["OPERATE_INCOME_YOY"])),
				NetProfit:       round2(toFloat(row["HOLDER_PROFIT"])),
				NetProfitYoYPct: round2(toFloat(row["HOLDER_PROFIT_YOY"])),
				ROEPct:          round2(toFloat(row["ROE_AVG"])),
				GrossMarginPct:  round2(toFloat(row["GROSS_PROFIT_RATIO"])),
				DebtRatioPct:    round2(toFloat(row["DEBT_ASSET_RATIO"])),
				EPS:             round2(toFloat(row["BASIC_EPS"])),
			})
		default: // US
			period, _ := row["REPORT_DATE"].(string)
			if len(period) >= 10 {
				period = period[:10]
			}
			periods = append(periods, financialPeriodOut{
				Period:          period,
				Revenue:         round2(toFloat(row["OPERATE_INCOME"])),
				RevenueYoYPct:   round2(toFloat(row["OPERATE_INCOME_YOY"])),
				NetProfit:       round2(toFloat(row["PARENT_HOLDER_NETPROFIT"])),
				NetProfitYoYPct: round2(toFloat(row["PARENT_HOLDER_NETPROFIT_YOY"])),
				ROEPct:          round2(toFloat(row["ROE_AVG"])),
				GrossMarginPct:  round2(toFloat(row["GROSS_PROFIT_RATIO"])),
				DebtRatioPct:    round2(toFloat(row["DEBT_ASSET_RATIO"])),
				EPS:             round2(toFloat(row["BASIC_EPS"])),
			})
		}
	}
	b, _ := json.Marshal(map[string]any{
		"symbol":  symbol,
		"name":    name,
		"market":  market,
		"unit":    "原币种元（同比与比率为%）",
		"periods": periods,
	})
	return string(b), nil
}

type sectorRankOut struct {
	Code               string  `json:"code"`
	Name               string  `json:"name"`
	ChangePercent      float64 `json:"changePercent"`
	MainNetInflow      float64 `json:"mainNetInflow"`
	MainNetRatioPct    float64 `json:"mainNetRatioPct"`
	LeadStock          string  `json:"leadStock,omitempty"`
	LeadStockChangePct float64 `json:"leadStockChangePct,omitempty"`
}

func execGetSectorRank(ctx context.Context, kind, order string, limit int) (string, error) {
	if limit <= 0 {
		limit = 10
	}
	if limit > 20 {
		limit = 20
	}
	kindNorm := "industry"
	if strings.EqualFold(kind, "concept") {
		kindNorm = "concept"
	}
	orderNorm := "top"
	if strings.EqualFold(order, "bottom") {
		orderNorm = "bottom"
	}
	// Primary: Sina MoneyFlow sector rank (pure UTF-8 JSON, avoids push2 WAF EOF drops).
	if out, err := execGetSectorRankSina(ctx, kindNorm, orderNorm, limit); err == nil {
		return out, nil
	} else {
		// Fallback: Eastmoney push2 clist.
		if fbOut, fbErr := execGetSectorRankEastmoney(ctx, kindNorm, orderNorm, limit); fbErr == nil {
			return fbOut, nil
		}
		return "", err
	}
}

func execGetSectorRankSina(ctx context.Context, kind, order string, limit int) (string, error) {
	fenlei := "0"
	if kind == "concept" {
		fenlei = "1"
	}
	asc := "0"
	if order == "bottom" {
		asc = "1"
	}
	endpoint := fmt.Sprintf(
		"https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/MoneyFlow.ssl_bkzj_bk?page=1&num=%d&sort=avg_changeratio&asc=%s&fenlei=%s",
		limit, asc, fenlei,
	)
	body, err := httpGetBytes(ctx, endpoint, map[string]string{
		"Referer": "https://finance.sina.com.cn/",
	})
	if err != nil {
		return "", err
	}
	var rawRows []struct {
		Category       string `json:"category"`
		Name           string `json:"name"`
		AvgChangeRatio string `json:"avg_changeratio"`
		NetAmount      string `json:"netamount"`
		RatioAmount    string `json:"ratioamount"`
		TSName         string `json:"ts_name"`
		TSChangeRatio  string `json:"ts_changeratio"`
	}
	if err := json.Unmarshal(body, &rawRows); err != nil {
		return "", err
	}
	if len(rawRows) == 0 {
		return "", errors.New("新浪板块排行返回空数据")
	}
	rows := make([]sectorRankOut, 0, len(rawRows))
	for _, r := range rawRows {
		rows = append(rows, sectorRankOut{
			Code:               r.Category,
			Name:               r.Name,
			ChangePercent:      round2(toFloat(r.AvgChangeRatio) * 100),
			MainNetInflow:      round2(toFloat(r.NetAmount)),
			MainNetRatioPct:    round2(toFloat(r.RatioAmount) * 100),
			LeadStock:          r.TSName,
			LeadStockChangePct: round2(toFloat(r.TSChangeRatio) * 100),
		})
	}
	b, _ := json.Marshal(map[string]any{
		"kind":    kind,
		"order":   order,
		"unit":    "主力净流入单位为元",
		"sectors": rows,
	})
	return string(b), nil
}

func execGetSectorRankEastmoney(ctx context.Context, kind, order string, limit int) (string, error) {
	fs := "m:90+t:2+f:!50"
	if kind == "concept" {
		fs = "m:90+t:3+f:!50"
	}
	po := "1"
	if order == "bottom" {
		po = "0"
	}
	endpoint := fmt.Sprintf(
		"https://push2.eastmoney.com/api/qt/clist/get?pn=1&pz=%d&po=%s&np=1&fltt=2&invt=2&fid=f3&fs=%s&fields=f12,f14,f2,f3,f62,f184,f128,f136",
		limit, po, url.QueryEscape(fs),
	)
	body, err := httpGetBytes(ctx, endpoint, map[string]string{
		"Referer": "https://quote.eastmoney.com/",
	})
	if err != nil {
		return "", err
	}
	return parseSectorRankJSON(kind, order, body)
}

func parseSectorRankJSON(kind, order string, body []byte) (string, error) {
	var payload struct {
		Data struct {
			Diff []map[string]any `json:"diff"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return "", err
	}
	rows := make([]sectorRankOut, 0, len(payload.Data.Diff))
	for _, d := range payload.Data.Diff {
		code, _ := d["f12"].(string)
		name, _ := d["f14"].(string)
		lead, _ := d["f128"].(string)
		rows = append(rows, sectorRankOut{
			Code:               code,
			Name:               name,
			ChangePercent:      round2(toFloat(d["f3"])),
			MainNetInflow:      round2(toFloat(d["f62"])),
			MainNetRatioPct:    round2(toFloat(d["f184"])),
			LeadStock:          lead,
			LeadStockChangePct: round2(toFloat(d["f136"])),
		})
	}
	b, _ := json.Marshal(map[string]any{
		"kind":    kind,
		"order":   order,
		"unit":    "主力净流入单位为元",
		"sectors": rows,
	})
	return string(b), nil
}

type fundHoldingOut struct {
	Code       string  `json:"code"`
	Name       string  `json:"name"`
	WeightPct  float64 `json:"weightPct"`
	ChangeType string  `json:"changeType,omitempty"`
}

func execGetFundHoldings(ctx context.Context, symbol string) (string, error) {
	code6, ok := extractFundCode6(symbol)
	if !ok {
		return "", fmt.Errorf("无法识别的 6 位基金/ETF 代码: %s", symbol)
	}
	endpoint := fmt.Sprintf(
		"https://fundmobapi.eastmoney.com/FundMNewApi/FundMNInverstPosition?FCODE=%s&deviceid=Wap&plat=Wap&product=EFund&version=2.0.0",
		url.QueryEscape(code6),
	)
	body, err := httpGetBytes(ctx, endpoint, map[string]string{
		"Referer": "https://fundf10.eastmoney.com/",
	})
	if err != nil {
		return "", err
	}
	return parseFundHoldingsJSON(code6, body)
}

func parseFundHoldingsJSON(code string, body []byte) (string, error) {
	var payload struct {
		ErrCode   int    `json:"ErrCode"`
		ErrMsg    string `json:"ErrMsg"`
		Expansion string `json:"Expansion"`
		Datas     struct {
			FundStocks []struct {
				GPDM     string `json:"GPDM"`
				GPJC     string `json:"GPJC"`
				JZBL     string `json:"JZBL"`
				PCTNVCHG string `json:"PCTNVCHG"`
			} `json:"fundStocks"`
		} `json:"Datas"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return "", err
	}
	if payload.ErrCode != 0 {
		msg := strings.TrimSpace(payload.ErrMsg)
		if msg == "" {
			msg = fmt.Sprintf("ErrCode %d", payload.ErrCode)
		}
		return "", fmt.Errorf("查询基金重仓失败: %s", msg)
	}
	holdings := make([]fundHoldingOut, 0, len(payload.Datas.FundStocks))
	for _, s := range payload.Datas.FundStocks {
		w, _ := strconv.ParseFloat(strings.TrimSpace(s.JZBL), 64)
		holdings = append(holdings, fundHoldingOut{
			Code:       strings.TrimSpace(s.GPDM),
			Name:       strings.TrimSpace(s.GPJC),
			WeightPct:  round2(w),
			ChangeType: strings.TrimSpace(s.PCTNVCHG),
		})
	}
	b, _ := json.Marshal(map[string]any{
		"fundCode":   code,
		"reportDate": payload.Expansion,
		"holdings":   holdings,
	})
	return string(b), nil
}

func toFloat(v any) float64 {
	switch n := v.(type) {
	case float64:
		return n
	case int:
		return float64(n)
	case string:
		f, _ := strconv.ParseFloat(n, 64)
		return f
	default:
		return 0
	}
}

func isDigitsOnly(s string) bool {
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

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}
