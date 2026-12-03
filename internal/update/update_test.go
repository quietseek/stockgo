package update

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
)

func TestCompareVersions(t *testing.T) {
	cases := []struct {
		a, b string
		want int
	}{
		{"0.2.0", "0.1.0", 1},
		{"0.1.0", "0.1.0", 0},
		{"0.1.0", "0.2.0", -1},
		{"v1.0.0", "0.9.9", 1},
	}
	for _, tc := range cases {
		got := CompareVersions(tc.a, tc.b)
		if (got > 0 && tc.want <= 0) || (got < 0 && tc.want >= 0) || (got == 0 && tc.want != 0) {
			t.Fatalf("CompareVersions(%q, %q) = %d, want sign %d", tc.a, tc.b, got, tc.want)
		}
	}
}

func TestCheckerWithMockServer(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"tag_name": "v0.2.0",
			"html_url": "https://github.com/quietseek/stockgo/releases/tag/v0.2.0",
			"body":     "### 新增功能\n- 专业行情图表",
			"assets": []map[string]any{
				{
					"name":                 "StockGo-0.2.0-win-x64-setup.exe",
					"browser_download_url": "https://github.com/quietseek/stockgo/releases/download/v0.2.0/StockGo-0.2.0-win-x64-setup.exe",
					"size":                 8200000,
				},
			},
		})
	}))
	defer srv.Close()

	cachePath := filepath.Join(t.TempDir(), "update-cache.json")
	c := NewChecker(cachePath)
	c.urls = []string{srv.URL}

	res := c.Check("0.1.0", KindWindows, true, "")
	if !res.OK {
		t.Fatalf("expected OK check, got error: %s", res.Error)
	}
	if !res.HasUpdate || res.Latest != "0.2.0" {
		t.Fatalf("unexpected version result: %+v", res)
	}
	if !res.Installable || res.Asset == nil {
		t.Fatalf("expected installable windows asset, got %+v", res)
	}
}
