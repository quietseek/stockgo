package acpclient

import (
	"testing"

	"stockgo/internal/model"
)

func TestParseImageImportJSON(t *testing.T) {
	raw := "```json\n" + `{
  "kind": "holdings",
  "items": [
    {
      "name": "贵州茅台",
      "code": "600519",
      "market": "CN",
      "assetType": "stock",
      "txType": "buy",
      "shares": 100,
      "price": 1488.5,
      "fee": 12.5
    },
    {
      "name": "腾讯控股",
      "code": "00700",
      "shares": 200,
      "price": 392.0
    },
    {
      "name": "英伟达",
      "code": "NVDA",
      "txType": "watch"
    }
  ]
}` + "\n```"

	res, err := parseImageImportJSON(raw)
	if err != nil {
		t.Fatalf("parseImageImportJSON failed: %v", err)
	}
	if res.Kind != "holdings" || len(res.Items) != 3 {
		t.Fatalf("unexpected parsed result: %+v", res)
	}
	if res.Items[1].Market != model.MarketHK || res.Items[1].Currency != model.CurrencyHKD || res.Items[1].TxType != "buy" {
		t.Fatalf("expected HK/HKD/buy inference, got %+v", res.Items[1])
	}
	if res.Items[2].Market != model.MarketUS || res.Items[2].Currency != model.CurrencyUSD || res.Items[2].TxType != "watch" {
		t.Fatalf("expected US/USD/watch inference, got %+v", res.Items[2])
	}
}

func TestNormalizeImageBase64(t *testing.T) {
	b64, mime := normalizeImageBase64("data:image/jpeg;base64, YWJj\nMTIz ", "")
	if b64 != "YWJjMTIz" || mime != "image/jpeg" {
		t.Fatalf("unexpected normalize result: b64=%q mime=%q", b64, mime)
	}
}
