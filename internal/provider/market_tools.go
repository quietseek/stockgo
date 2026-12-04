package provider

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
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

var marketHTTPClient = &http.Client{Timeout: 10 * time.Second}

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
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) StockGo/1.0")
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	resp, err := marketHTTPClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	return io.ReadAll(io.LimitReader(resp.Body, 2<<20))
}

func execSearchStock(ctx context.Context, query string) (string, error) {
	if query == "" {
		return `{"results":[]}`, nil
	}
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
				Code       string `json:"Code"`
				Name       string `json:"Name"`
				MktNum     string `json:"MktNum"`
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

func execGetQuotes(ctx context.Context, symbols []string) (string, error) {
	if len(symbols) == 0 {
		return `{"quotes":[]}`, nil
	}
	if len(symbols) > 10 {
		symbols = symbols[:10]
	}
	codes := make([]string, 0, len(symbols))
	for _, s := range symbols {
		if c := normalizeTencentCode(s); c != "" {
			codes = append(codes, c)
		}
	}
	// Use Eastmoney ulist batch API (pure UTF-8 JSON, avoids GBK decoding issues).
	secids := make([]string, 0, len(symbols))
	for _, s := range symbols {
		if id, err := symbolToEastmoneySecID(s); err == nil {
			secids = append(secids, id)
		}
	}
	if len(secids) == 0 {
		return `{"quotes":[]}`, nil
	}
	// Handle well-known global indices explicitly for Eastmoney secids.
	for i, s := range symbols {
		switch strings.ToLower(strings.TrimSpace(s)) {
		case "hkhsi":
			secids[i] = "100.HSI"
		case "usixic":
			secids[i] = "100.NDX"
		case "usinx":
			secids[i] = "100.SPX"
		}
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
	secid, err := symbolToEastmoneySecID(symbol)
	if err != nil {
		return "", err
	}
	if count <= 0 {
		count = 20
	}
	if count > 60 {
		count = 60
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
	for i := range allBars {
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
		"name":   payload.Data.Name,
		"period": period,
		"bars":   allBars,
	})
	return string(b), nil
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

func execGetFundFlow(ctx context.Context, symbol string) (string, error) {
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
	type flowRow struct {
		Date       string  `json:"date"`
		MainNet    float64 `json:"mainNet"`
		SmallNet   float64 `json:"smallNet"`
		MediumNet  float64 `json:"mediumNet"`
		LargeNet   float64 `json:"largeNet"`
		SuperLarge float64 `json:"superLargeNet"`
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
	fs := "m:90+t:2+f:!50"
	kindNorm := "industry"
	if strings.EqualFold(kind, "concept") {
		fs = "m:90+t:3+f:!50"
		kindNorm = "concept"
	}
	po := "1"
	orderNorm := "top"
	if strings.EqualFold(order, "bottom") {
		po = "0"
		orderNorm = "bottom"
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
	return parseSectorRankJSON(kindNorm, orderNorm, body)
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
