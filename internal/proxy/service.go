package proxy

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"stockgo/internal/model"
)

// ProxyService provides live FX rates and CORS-free HTTP fetching for Wails3 frontend.
type ProxyService struct {
	client *http.Client
}

// NewProxyService constructs a ProxyService with a sensible HTTP timeout.
func NewProxyService() *ProxyService {
	return &ProxyService{
		client: &http.Client{
			Timeout: 10 * time.Second,
		},
	}
}

// FetchFXRates retrieves up-to-date USD->CNY and HKD->CNY reference exchange rates.
func (p *ProxyService) FetchFXRates() (model.FxRates, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()

	// Primary: Frankfurter / ECB public FX endpoint (free, no key required).
	if rates, err := p.fetchOpenERAPI(ctx); err == nil {
		return rates, nil
	}
	if rates, err := p.fetchFrankfurter(ctx); err == nil {
		return rates, nil
	}

	return model.FxRates{
		HKD:       0.925,
		USD:       7.23,
		UpdatedAt: time.Now().Format(time.RFC3339),
		Source:    "fallback",
	}, fmt.Errorf("无法获取实时汇率，已使用参考汇率")
}

func (p *ProxyService) fetchOpenERAPI(ctx context.Context) (model.FxRates, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://open.er-api.com/v6/latest/CNY", nil)
	if err != nil {
		return model.FxRates{}, err
	}
	resp, err := p.client.Do(req)
	if err != nil {
		return model.FxRates{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return model.FxRates{}, fmt.Errorf("status %d", resp.StatusCode)
	}

	var payload struct {
		Result string             `json:"result"`
		Rates  map[string]float64 `json:"rates"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return model.FxRates{}, err
	}
	cnyToUSD := payload.Rates["USD"]
	cnyToHKD := payload.Rates["HKD"]
	if cnyToUSD <= 0 || cnyToHKD <= 0 {
		return model.FxRates{}, fmt.Errorf("incomplete FX rates")
	}

	return model.FxRates{
		USD:       round4(1.0 / cnyToUSD),
		HKD:       round4(1.0 / cnyToHKD),
		UpdatedAt: time.Now().Format(time.RFC3339),
		Source:    "open.er-api.com",
	}, nil
}

func (p *ProxyService) fetchFrankfurter(ctx context.Context) (model.FxRates, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://api.frankfurter.app/latest?from=CNY&to=USD,HKD", nil)
	if err != nil {
		return model.FxRates{}, err
	}
	resp, err := p.client.Do(req)
	if err != nil {
		return model.FxRates{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return model.FxRates{}, fmt.Errorf("status %d", resp.StatusCode)
	}

	var payload struct {
		Rates map[string]float64 `json:"rates"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return model.FxRates{}, err
	}
	cnyToUSD := payload.Rates["USD"]
	cnyToHKD := payload.Rates["HKD"]
	if cnyToUSD <= 0 || cnyToHKD <= 0 {
		return model.FxRates{}, fmt.Errorf("incomplete FX rates")
	}

	return model.FxRates{
		USD:       round4(1.0 / cnyToUSD),
		HKD:       round4(1.0 / cnyToHKD),
		UpdatedAt: time.Now().Format(time.RFC3339),
		Source:    "frankfurter.app",
	}, nil
}

// FetchURL performs an allowlisted GET request for public market data endpoints without browser CORS limits.
func (p *ProxyService) FetchURL(rawURL string, headers map[string]string) (model.ProxyResponse, error) {
	parsed, err := url.Parse(rawURL)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return model.ProxyResponse{}, fmt.Errorf("invalid URL")
	}

	host := strings.ToLower(parsed.Hostname())
	if !isAllowedMarketHost(host) {
		return model.ProxyResponse{}, fmt.Errorf("host not allowed: %s", host)
	}

	req, err := http.NewRequest(http.MethodGet, rawURL, nil)
	if err != nil {
		return model.ProxyResponse{}, err
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) StockGo/1.0")
	for k, v := range headers {
		req.Header.Set(k, v)
	}

	resp, err := p.client.Do(req)
	if err != nil {
		return model.ProxyResponse{}, err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return model.ProxyResponse{}, err
	}
	return model.ProxyResponse{
		Status: resp.StatusCode,
		Body:   string(body),
	}, nil
}

func isAllowedMarketHost(host string) bool {
	allowedSuffixes := []string{
		"gtimg.cn",
		"qq.com",
		"eastmoney.com",
		"sinajs.cn",
		"sina.com.cn",
		"1234567.com.cn",
		"frankfurter.app",
		"er-api.com",
	}
	for _, suffix := range allowedSuffixes {
		if host == suffix || strings.HasSuffix(host, "."+suffix) {
			return true
		}
	}
	return false
}

func round4(v float64) float64 {
	return float64(int(v*10000+0.5)) / 10000
}
