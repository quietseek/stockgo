package provider

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"

	"golang.org/x/text/encoding/simplifiedchinese"
)

func TestMarketToolDefs_IncludesPhase1Tools(t *testing.T) {
	defs := MarketToolDefs()
	names := make(map[string]bool, len(defs))
	for _, d := range defs {
		names[d.Name] = true
	}
	for _, want := range []string{
		"search_stock",
		"get_quotes",
		"get_kline",
		"get_fund_flow",
		"get_market_indices",
		"get_stock_news",
		"get_financial_summary",
		"get_sector_rank",
		"get_fund_holdings",
	} {
		if !names[want] {
			t.Errorf("expected tool %q in MarketToolDefs", want)
		}
	}
}

func TestMarketToolDisplayTitle_NewTools(t *testing.T) {
	cases := []struct {
		name string
		args string
		want string
	}{
		{"get_stock_news", `{"symbol":"sh600519"}`, "查询公告与资讯: sh600519"},
		{"get_stock_news", `{}`, "查询 7×24 市场快讯"},
		{"get_financial_summary", `{"symbol":"hk00700"}`, "查询财务摘要: hk00700"},
		{"get_sector_rank", `{"kind":"concept","order":"bottom"}`, "查询概念板块领跌排行"},
		{"get_sector_rank", `{}`, "查询行业板块领涨排行"},
		{"get_fund_holdings", `{"symbol":"005827"}`, "查询基金重仓: 005827"},
	}
	for _, tc := range cases {
		if got := marketToolDisplayTitle(tc.name, tc.args); got != tc.want {
			t.Errorf("marketToolDisplayTitle(%q, %q) = %q, want %q", tc.name, tc.args, got, tc.want)
		}
	}
}

func TestSymbolToEastmoneySecuCode(t *testing.T) {
	cases := []struct {
		in     string
		code   string
		market string
	}{
		{"sh600519", "600519.SH", "CN"},
		{"sz300750", "300750.SZ", "CN"},
		{"bj830799", "830799.BJ", "CN"},
		{"600036", "600036.SH", "CN"},
		{"hk00700", "00700.HK", "HK"},
		{"hk700", "00700.HK", "HK"},
		{"usNVDA", "NVDA", "US"},
	}
	for _, tc := range cases {
		code, mkt, err := symbolToEastmoneySecuCode(tc.in)
		if err != nil {
			t.Fatalf("symbolToEastmoneySecuCode(%q) error: %v", tc.in, err)
		}
		if code != tc.code || mkt != tc.market {
			t.Errorf("symbolToEastmoneySecuCode(%q) = (%q, %q), want (%q, %q)", tc.in, code, mkt, tc.code, tc.market)
		}
	}
}

func TestParseStockAnnouncementsAndFastNews(t *testing.T) {
	annBody := []byte(`{"data":{"list":[{"title":"贵州茅台2025年年度报告摘要","notice_date":"2026-03-28 00:00:00","columns":[{"column_name":"定期报告"}]}]}}`)
	out, err := parseStockAnnouncementsJSON("sh600519", annBody)
	if err != nil {
		t.Fatalf("parseStockAnnouncementsJSON failed: %v", err)
	}
	if !strings.Contains(out, "贵州茅台2025年年度报告摘要") || !strings.Contains(out, "2026-03-28") {
		t.Fatalf("unexpected announcements output: %s", out)
	}

	fastBody := []byte(`{"data":{"fastNewsList":[{"title":"央行开展逆回购操作","digest":"为维护银行体系流动性合理充裕","showTime":"2026-12-04 09:20:00"}]}}`)
	fastOut, err := parseFastNewsJSON("", fastBody)
	if err != nil {
		t.Fatalf("parseFastNewsJSON failed: %v", err)
	}
	if !strings.Contains(fastOut, "央行开展逆回购操作") || !strings.Contains(fastOut, "market_7x24_fastnews") {
		t.Fatalf("unexpected fast news output: %s", fastOut)
	}
}

func TestParseFinancialSummaryJSON(t *testing.T) {
	cnBody := []byte(`{"result":{"data":[{"SECURITY_NAME_ABBR":"贵州茅台","REPORT_DATE_NAME":"2025年报","TOTALOPERATEREVE":170000000000,"TOTALOPERATEREVETZ":15.23,"PARENTNETPROFIT":85000000000,"PARENTNETPROFITTZ":14.8,"ROEJQ":34.5,"XSMLL":91.8,"ZCFZL":19.2,"EPSJB":68.12}]}}`)
	out, err := parseFinancialSummaryJSON("sh600519", "CN", cnBody)
	if err != nil {
		t.Fatalf("parseFinancialSummaryJSON CN failed: %v", err)
	}
	var decoded struct {
		Name    string               `json:"name"`
		Periods []financialPeriodOut `json:"periods"`
	}
	if err := json.Unmarshal([]byte(out), &decoded); err != nil {
		t.Fatalf("unmarshal failed: %v", err)
	}
	if decoded.Name != "贵州茅台" || len(decoded.Periods) != 1 || decoded.Periods[0].ROEPct != 34.5 {
		t.Fatalf("unexpected financial decoded: %+v", decoded)
	}
}

func TestParseSectorRankJSON(t *testing.T) {
	body := []byte(`{"data":{"diff":[{"f12":"BK1036","f14":"半导体","f3":3.45,"f62":2850000000,"f184":6.12,"f128":"中芯国际","f136":7.81}]}}`)
	out, err := parseSectorRankJSON("industry", "top", body)
	if err != nil {
		t.Fatalf("parseSectorRankJSON failed: %v", err)
	}
	if !strings.Contains(out, "半导体") || !strings.Contains(out, "中芯国际") {
		t.Fatalf("unexpected sector output: %s", out)
	}
}

func TestParseFundHoldingsJSON(t *testing.T) {
	body := []byte(`{"Expansion":"2026-09-30","Datas":{"fundStocks":[{"GPDM":"600519","GPJC":"贵州茅台","JZBL":"9.85","PCTNVCHG":"新增"}]}}`)
	out, err := parseFundHoldingsJSON("005827", body)
	if err != nil {
		t.Fatalf("parseFundHoldingsJSON failed: %v", err)
	}
	var decoded struct {
		FundCode   string           `json:"fundCode"`
		ReportDate string           `json:"reportDate"`
		Holdings   []fundHoldingOut `json:"holdings"`
	}
	if err := json.Unmarshal([]byte(out), &decoded); err != nil {
		t.Fatalf("unmarshal failed: %v", err)
	}
	if decoded.FundCode != "005827" || decoded.ReportDate != "2026-09-30" || len(decoded.Holdings) != 1 || decoded.Holdings[0].WeightPct != 9.85 {
		t.Fatalf("unexpected fund holdings decoded: %+v", decoded)
	}
	if _, err := parseFundHoldingsJSON("005827", []byte(`{"ErrCode":61136403,"ErrMsg":"网络繁忙，请稍后重试！","Datas":null}`)); err == nil {
		t.Fatalf("expected error when fundmobapi returns non-zero ErrCode")
	}
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) {
	return f(r)
}

func withMockMarketTransport(t *testing.T, fn roundTripFunc) {
	t.Helper()
	orig := marketHTTPClient.Transport
	marketHTTPClient.Transport = fn
	t.Cleanup(func() {
		marketHTTPClient.Transport = orig
	})
}

func makeHTTPResp(status int, body []byte) *http.Response {
	return &http.Response{
		StatusCode: status,
		Header:     make(http.Header),
		Body:       io.NopCloser(bytes.NewReader(body)),
	}
}

func encodeGBK(t *testing.T, s string) []byte {
	t.Helper()
	out, err := simplifiedchinese.GB18030.NewEncoder().Bytes([]byte(s))
	if err != nil {
		t.Fatalf("encodeGBK failed: %v", err)
	}
	return out
}

func TestHTTPGetBytes_RetriesTransientEOF(t *testing.T) {
	attempts := 0
	withMockMarketTransport(t, func(r *http.Request) (*http.Response, error) {
		attempts++
		if attempts == 1 {
			return nil, io.EOF
		}
		return makeHTTPResp(http.StatusOK, []byte(`{"ok":true}`)), nil
	})

	body, err := httpGetBytes(context.Background(), "https://example.test/retry", nil)
	if err != nil {
		t.Fatalf("expected retry to recover from transient EOF, got err: %v", err)
	}
	if attempts < 2 {
		t.Fatalf("expected at least 2 attempts, got %d", attempts)
	}
	if string(body) != `{"ok":true}` {
		t.Fatalf("unexpected body: %s", string(body))
	}
}

func TestExecuteMarketTool_SucceedsWhenEastmoneyPush2DropsWithEOF(t *testing.T) {
	withMockMarketTransport(t, func(r *http.Request) (*http.Response, error) {
		host := r.URL.Hostname()
		if strings.Contains(host, "push2.eastmoney.com") || strings.Contains(host, "push2his.eastmoney.com") {
			return nil, io.EOF
		}
		switch host {
		case "qt.gtimg.cn":
			raw := `v_sz002130="51~沃尔核材~002130~13.76~14.30~14.28~314601~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~20261204161430~-0.54~-3.78~14.46~13.76~13.76/314601/442939281~314601~44294~2.72~16.06~~14.46~13.76~4.90~158.86~192.62~2.02~";` + "\n" +
				`v_r_hk00700="100~腾讯控股~00700~334.400~341.800~339.000~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~20261204~-7.400~-2.17~346.000~334.200~0~0~8369057535.560~0~12.21~~0~0~0~0~30405.8043~TENCENT~";` + "\n" +
				`v_usNVDA="200~英伟达~NVDA.OQ~150.57~151.72~146.17~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~2026-12-03~-1.15~-0.76~152.33~146.10~USD~0~39741023330~0~16.17~~0~0~0~0~36358.13~Nvidia~";` + "\n" +
				`v_sh000001="1~上证指数~000001~3618.69~3664.02~3685.62~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~20261204~-45.33~-1.24~3685.62~3607.62~3618.69/1/934160268200~0~93416027~0~16.55~~0~0~0~0~634650.67~0.00~";` + "\n" +
				`v_r_hkHSI="100~恒生指数~HSI~22272.52~22536.62~22461.09~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~20261204~-264.10~-1.17~22590.36~22223.08~0~0~25543141~0~0~~0~0~0~0~0~HSI~";` + "\n" +
				`v_us.IXIC="200~纳斯达克~.IXIC~24773.02~24689.01~24566.87~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~2026-12-03~84.01~0.34~24865.43~24506.61~USD~0~1000~0~~~0~0~0~0~~Nasdaq~";`
			return makeHTTPResp(http.StatusOK, encodeGBK(t, raw)), nil

		case "web.ifzq.gtimg.cn":
			param := r.URL.Query().Get("param")
			if strings.HasPrefix(param, "sz002130,") {
				return makeHTTPResp(http.StatusOK, []byte(`{"code":0,"data":{"sz002130":{"qfqday":[["2026-12-01","14.00","14.10","14.20","13.90","100000"],["2026-12-02","14.10","14.20","14.30","14.00","110000"],["2026-12-03","14.20","14.30","14.40","14.10","120000"],["2026-12-04","14.28","13.76","14.46","13.76","314601"]],"qt":{"sz002130":["51","沃尔核材"]}}}}`)), nil
			}
			if strings.HasPrefix(param, "usNVDA.OQ,") {
				return makeHTTPResp(http.StatusOK, []byte(`{"code":0,"data":{"usNVDA.OQ":{"day":[["2026-12-02","150.00","151.72","152.00","149.00","1000000"],["2026-12-03","146.17","150.57","152.33","146.10","2000000"]],"qt":{"usNVDA.OQ":["200","英伟达"]}}}}`)), nil
			}
			return makeHTTPResp(http.StatusOK, []byte(`{"code":0,"data":{}}`)), nil

		case "vip.stock.finance.sina.com.cn":
			if strings.Contains(r.URL.Path, "MoneyFlow.ssl_qsfx_lscjfb") {
				return makeHTTPResp(http.StatusOK, []byte(`[{"opendate":"2026-12-04","r0_net":"8416149.60","r1_net":"-19354844.39","r2_net":"-12145076.54","r3_net":"-8272643.42"},{"opendate":"2026-12-03","r0_net":"34382178.45","r1_net":"1000000.00","r2_net":"-5000000.00","r3_net":"-20000000.00"}]`)), nil
			}
			if strings.Contains(r.URL.Path, "MoneyFlow.ssl_bkzj_bk") {
				return makeHTTPResp(http.StatusOK, []byte(`[{"category":"gn_bjgn","name":"白酒概念","avg_changeratio":"0.0200716","netamount":"2628624629.30","ratioamount":"0.117149","ts_name":"金徽酒","ts_changeratio":"0.0997442"}]`)), nil
			}
		}
		return makeHTTPResp(http.StatusNotFound, nil), nil
	})

	// 1. get_quotes (CN + HK + US)
	qOut, err := ExecuteMarketTool(context.Background(), "get_quotes", `{"symbols":["sz002130","hk00700","usNVDA"]}`)
	if err != nil {
		t.Fatalf("get_quotes failed under push2 EOF: %v", err)
	}
	if !strings.Contains(qOut, "沃尔核材") || !strings.Contains(qOut, "腾讯控股") || !strings.Contains(qOut, "英伟达") {
		t.Fatalf("unexpected get_quotes output: %s", qOut)
	}

	// 2. get_market_indices
	idxOut, err := ExecuteMarketTool(context.Background(), "get_market_indices", `{}`)
	if err != nil {
		t.Fatalf("get_market_indices failed under push2 EOF: %v", err)
	}
	if !strings.Contains(idxOut, "上证指数") || !strings.Contains(idxOut, "恒生指数") || !strings.Contains(idxOut, "纳斯达克") {
		t.Fatalf("unexpected get_market_indices output: %s", idxOut)
	}

	// 3. get_kline (CN + US)
	kOut, err := ExecuteMarketTool(context.Background(), "get_kline", `{"symbol":"sz002130","period":"daily","count":4}`)
	if err != nil {
		t.Fatalf("get_kline CN failed under push2his EOF: %v", err)
	}
	if !strings.Contains(kOut, "沃尔核材") || !strings.Contains(kOut, "2026-12-04") {
		t.Fatalf("unexpected get_kline CN output: %s", kOut)
	}
	kUSOut, err := ExecuteMarketTool(context.Background(), "get_kline", `{"symbol":"usNVDA","period":"daily","count":2}`)
	if err != nil {
		t.Fatalf("get_kline US failed under push2his EOF: %v", err)
	}
	if !strings.Contains(kUSOut, "2026-12-03") || !strings.Contains(kUSOut, "150.57") {
		t.Fatalf("unexpected get_kline US output: %s", kUSOut)
	}

	// 4. get_fund_flow
	ffOut, err := ExecuteMarketTool(context.Background(), "get_fund_flow", `{"symbol":"sz002130"}`)
	if err != nil {
		t.Fatalf("get_fund_flow failed under push2his EOF: %v", err)
	}
	if !strings.Contains(ffOut, "2026-12-04") || !strings.Contains(ffOut, "2026-12-03") {
		t.Fatalf("unexpected get_fund_flow output: %s", ffOut)
	}

	// 5. get_sector_rank
	secOut, err := ExecuteMarketTool(context.Background(), "get_sector_rank", `{"kind":"concept","order":"top","limit":5}`)
	if err != nil {
		t.Fatalf("get_sector_rank failed under push2 EOF: %v", err)
	}
	if !strings.Contains(secOut, "白酒概念") || !strings.Contains(secOut, "金徽酒") {
		t.Fatalf("unexpected get_sector_rank output: %s", secOut)
	}
}

func TestExecuteMarketTool_FallbacksToEastmoneyWhenTencentSinaFail(t *testing.T) {
	withMockMarketTransport(t, func(r *http.Request) (*http.Response, error) {
		switch r.URL.Hostname() {
		case "qt.gtimg.cn", "web.ifzq.gtimg.cn", "vip.stock.finance.sina.com.cn", "quotes.sina.cn":
			return nil, io.EOF
		case "push2.eastmoney.com":
			if strings.Contains(r.URL.Path, "ulist.np/get") {
				return makeHTTPResp(http.StatusOK, []byte(`{"data":{"diff":[{"f12":"002130","f14":"沃尔核材","f2":13.76,"f3":-3.78,"f4":-0.54}]}}`)), nil
			}
			if strings.Contains(r.URL.Path, "clist/get") {
				return makeHTTPResp(http.StatusOK, []byte(`{"data":{"diff":[{"f12":"BK1036","f14":"半导体","f3":3.45,"f62":2850000000,"f184":6.12,"f128":"中芯国际","f136":7.81}]}}`)), nil
			}
		case "push2his.eastmoney.com":
			if strings.Contains(r.URL.Path, "stock/kline/get") {
				return makeHTTPResp(http.StatusOK, []byte(`{"data":{"code":"002130","name":"沃尔核材","klines":["2026-12-04,14.28,13.76,14.46,13.76,314601,-3.78"]}}`)), nil
			}
			if strings.Contains(r.URL.Path, "fflow/daykline/get") {
				return makeHTTPResp(http.StatusOK, []byte(`{"data":{"name":"沃尔核材","klines":["2026-12-04,-50918970.0,58547162.0,-7628193.0,-35293772.0,-15625198.0"]}}`)), nil
			}
		}
		return makeHTTPResp(http.StatusNotFound, nil), nil
	})

	if out, err := ExecuteMarketTool(context.Background(), "get_quotes", `{"symbols":["invalid-sym","sz002130"]}`); err != nil || !strings.Contains(out, "沃尔核材") {
		t.Fatalf("get_quotes fallback to eastmoney failed: err=%v out=%s", err, out)
	}
	if out, err := ExecuteMarketTool(context.Background(), "get_kline", `{"symbol":"sz002130","period":"daily"}`); err != nil || !strings.Contains(out, "沃尔核材") {
		t.Fatalf("get_kline fallback to eastmoney failed: err=%v out=%s", err, out)
	}
	if out, err := ExecuteMarketTool(context.Background(), "get_fund_flow", `{"symbol":"sz002130"}`); err != nil || !strings.Contains(out, "沃尔核材") {
		t.Fatalf("get_fund_flow fallback to eastmoney failed: err=%v out=%s", err, out)
	}
	if out, err := ExecuteMarketTool(context.Background(), "get_sector_rank", `{"kind":"industry","order":"top"}`); err != nil || !strings.Contains(out, "半导体") {
		t.Fatalf("get_sector_rank fallback to eastmoney failed: err=%v out=%s", err, out)
	}
}

func TestExecuteMarketTool_SearchStockFallbackToTencent(t *testing.T) {
	withMockMarketTransport(t, func(r *http.Request) (*http.Response, error) {
		switch r.URL.Hostname() {
		case "searchapi.eastmoney.com":
			return nil, io.EOF
		case "smartbox.gtimg.cn":
			return makeHTTPResp(http.StatusOK, []byte(`v_hint="sz~002130~\u6c83\u5c14\u6838\u6750~wehc~GP-A^us~nvda.oq~\u82f1\u4f1f\u8fbe~ywd~GP"`)), nil
		}
		return makeHTTPResp(http.StatusNotFound, nil), nil
	})

	out, err := ExecuteMarketTool(context.Background(), "search_stock", `{"query":"沃尔核材"}`)
	if err != nil {
		t.Fatalf("search_stock fallback failed: %v", err)
	}
	if !strings.Contains(out, "sz002130") || !strings.Contains(out, "沃尔核材") || !strings.Contains(out, "usNVDA") {
		t.Fatalf("unexpected search_stock fallback output: %s", out)
	}
}
