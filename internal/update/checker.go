package update

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

const (
	GitHubLatestAPI    = "https://api.github.com/repos/" + Repo + "/releases/latest"
	DefaultManifestURL = "https://quietseek.github.io/stockgo/latest.json"
	automaticInterval  = 6 * time.Hour
	manualInterval     = time.Minute
	maxManifestBytes   = 1 << 20
)

type release struct {
	TagName string  `json:"tag_name"`
	HTMLURL string  `json:"html_url"`
	Body    string  `json:"body,omitempty"`
	Assets  []Asset `json:"assets"`
}

type cachedRelease struct {
	CheckedAt time.Time `json:"checkedAt"`
	Release   release   `json:"release"`
}

// Checker 负责检查最新版本并本地持久化缓存，避免频繁请求。
type Checker struct {
	mu          sync.Mutex
	urls        []string
	cachePath   string
	loaded      bool
	cached      cachedRelease
	lastAttempt time.Time
	lastError   error
}

func NewChecker(cachePath string) *Checker {
	return &Checker{
		urls:      []string{GitHubLatestAPI, DefaultManifestURL},
		cachePath: cachePath,
	}
}

// Check 检查更新；自动检查复用 6 小时缓存，手动检查有 1 分钟节流。
func (c *Checker) Check(current string, kind Kind, manual bool, customURL string) Check {
	c.mu.Lock()
	defer c.mu.Unlock()

	if !c.loaded {
		c.load()
		c.loaded = true
	}

	custom := strings.TrimSpace(customURL)
	now := time.Now()
	if custom == "" {
		if age := now.Sub(c.cached.CheckedAt); !manual && !c.cached.CheckedAt.IsZero() && age >= 0 && age < automaticInterval {
			return c.cached.Release.check(current, kind)
		}
		if age := now.Sub(c.lastAttempt); !c.lastAttempt.IsZero() && age >= 0 && age < manualInterval {
			if c.lastError != nil {
				return Check{Error: c.lastError.Error()}
			}
			if c.cached.Release.TagName != "" {
				return c.cached.Release.check(current, kind)
			}
		}
	}

	urls := c.urls
	if custom != "" {
		urls = []string{custom}
	}

	r, err := c.fetchAny(urls, manual)
	c.lastAttempt, c.lastError = time.Now(), err
	if err != nil {
		return Check{Error: err.Error()}
	}
	if custom == "" {
		c.cached = cachedRelease{CheckedAt: c.lastAttempt, Release: r}
		c.save()
	}
	return r.check(current, kind)
}

func (r release) check(current string, kind Kind) Check {
	latest := strings.TrimPrefix(r.TagName, "v")
	var asset *Asset
	if picked := PickAsset(r.Assets, kind); picked != nil {
		cp := *picked
		asset = &cp
	}
	pageURL := strings.TrimSpace(r.HTMLURL)
	if pageURL == "" {
		pageURL = RepoURL + "/releases/tag/" + r.TagName
	}
	return Check{
		OK:           true,
		Current:      current,
		Latest:       latest,
		HasUpdate:    CompareVersions(latest, current) > 0,
		URL:          pageURL,
		ReleaseNotes: strings.TrimSpace(r.Body),
		Installable:  asset != nil,
		Asset:        asset,
	}
}

var stableTag = regexp.MustCompile(`^v[0-9]+\.[0-9]+\.[0-9]+$`)

func (r release) validate() error {
	if !stableTag.MatchString(r.TagName) {
		return errors.New("更新信息中的版本号无效，请稍后重试")
	}
	for _, asset := range r.Assets {
		if asset.Name == "" || asset.Size <= 0 || (!strings.HasPrefix(asset.URL, "https://") && !strings.HasPrefix(asset.URL, "http://")) {
			return errors.New("安装包信息无效，请稍后重试")
		}
	}
	return nil
}

func (c *Checker) fetchAny(urls []string, manual bool) (release, error) {
	var lastErr error
	allNotFound := true
	for _, u := range urls {
		r, status, err := c.fetchOne(u, manual)
		if err == nil {
			return r, nil
		}
		if status != http.StatusNotFound {
			allNotFound = false
		}
		lastErr = err
	}
	if allNotFound {
		return release{}, errors.New("未找到公开发布版本（如为私有仓库，请前往 GitHub Releases 查看或配置自定义更新源）")
	}
	return release{}, lastErr
}

func (c *Checker) fetchOne(targetURL string, manual bool) (release, int, error) {
	req, err := http.NewRequest(http.MethodGet, targetURL, nil)
	if err != nil {
		return release{}, 0, err
	}
	req.Header.Set("Accept", "application/vnd.github+json, application/json")
	req.Header.Set("User-Agent", "StockGo-Updater")
	if manual {
		req.Header.Set("Cache-Control", "no-cache")
	}
	res, err := (&http.Client{Timeout: 15 * time.Second}).Do(req)
	if err != nil {
		return release{}, 0, fmt.Errorf("检查更新失败，请检查网络或代理：%w", err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return release{}, res.StatusCode, fmt.Errorf("更新服务暂不可用（HTTP %d）", res.StatusCode)
	}
	raw, err := io.ReadAll(io.LimitReader(res.Body, maxManifestBytes+1))
	if err != nil {
		return release{}, res.StatusCode, fmt.Errorf("读取更新信息失败：%w", err)
	}
	var r release
	if len(raw) > maxManifestBytes || json.Unmarshal(raw, &r) != nil {
		return release{}, res.StatusCode, errors.New("更新信息无法解析，请稍后重试")
	}
	if err := r.validate(); err != nil {
		return release{}, res.StatusCode, err
	}
	return r, res.StatusCode, nil
}

func (c *Checker) load() {
	if c.cachePath == "" {
		return
	}
	f, err := os.Open(c.cachePath)
	if err != nil {
		return
	}
	defer f.Close()
	var cache cachedRelease
	if json.NewDecoder(io.LimitReader(f, maxManifestBytes)).Decode(&cache) != nil || cache.Release.validate() != nil {
		return
	}
	age := time.Since(cache.CheckedAt)
	if cache.CheckedAt.IsZero() || age < 0 || age >= automaticInterval {
		return
	}
	c.cached, c.lastAttempt = cache, cache.CheckedAt
}

func (c *Checker) save() {
	if c.cachePath == "" {
		return
	}
	dir := filepath.Dir(c.cachePath)
	if os.MkdirAll(dir, 0o755) != nil {
		return
	}
	f, err := os.CreateTemp(dir, ".update-cache-*")
	if err != nil {
		return
	}
	defer os.Remove(f.Name())
	err = json.NewEncoder(f).Encode(c.cached)
	closeErr := f.Close()
	if err == nil && closeErr == nil {
		_ = os.Rename(f.Name(), c.cachePath)
	}
}
