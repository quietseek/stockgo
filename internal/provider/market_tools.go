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
