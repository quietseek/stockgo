package provider

import (
	"encoding/json"
	"strings"
	"testing"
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
}
