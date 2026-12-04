// Package update 检查新版本并从 GitHub Releases / 静态清单下载安装包。
package update

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const Repo = "quietseek/stockgo"

var RepoURL = "https://github.com/" + Repo

type Check struct {
	OK           bool   `json:"ok"`
	Current      string `json:"current,omitempty"`
	Latest       string `json:"latest,omitempty"`
	HasUpdate    bool   `json:"hasUpdate"`
	URL          string `json:"url,omitempty"`
	ReleaseNotes string `json:"releaseNotes,omitempty"`
	Error        string `json:"error,omitempty"`
	// 本机的安装方式有对应的安装包，可在应用内自动更新
	Installable bool `json:"installable"`
	// 自动更新使用的安装包（不发给前端，安装时重新查询）
	Asset *Asset `json:"-"`
}

type Asset struct {
	Name string `json:"name"`
	URL  string `json:"browser_download_url"`
	Size int64  `json:"size"`
}

// Kind 安装方式：mac（.app）、windows（NSIS 安装包）、deb、android-arm64（APK）；空字符串表示不支持自动更新
type Kind string

const (
	KindMac          Kind = "mac"
	KindWindows      Kind = "windows"
	KindDeb          Kind = "deb"
	KindAndroidArm64 Kind = "android-arm64"
)

// 各安装方式对应的 Release 安装包后缀（与 .github/workflows/build.yml 的命名一致）
var assetSuffix = map[Kind]string{
	KindMac:          "-mac-universal.dmg",
	KindWindows:      "-win-x64-setup.exe",
	KindDeb:          "-linux-amd64.deb",
	KindAndroidArm64: "-android-arm64.apk",
}

// PickAsset 按安装方式选出安装包
func PickAsset(assets []Asset, kind Kind) *Asset {
	suffix, ok := assetSuffix[kind]
	if !ok {
		return nil
	}
	for i := range assets {
		if strings.HasSuffix(assets[i].Name, suffix) {
			return &assets[i]
		}
	}
	return nil
}

var versionSep = regexp.MustCompile(`[.-]`)

// CompareVersions 比较 x.y.z 版本号：a > b 返回正数
func CompareVersions(a, b string) int {
	pa, pb := versionSep.Split(strings.TrimPrefix(strings.TrimSpace(a), "v"), -1),
		versionSep.Split(strings.TrimPrefix(strings.TrimSpace(b), "v"), -1)
	num := func(parts []string, i int) int {
		if i >= len(parts) {
			return 0
		}
		n, _ := strconv.Atoi(parts[i])
		return n
	}
	for i := 0; i < 3; i++ {
		if d := num(pa, i) - num(pb, i); d != 0 {
			return d
		}
	}
	return 0
}

// Download 下载安装包到 dest，progress 报告已下载与总字节数（总数未知时为 0）
func Download(url, dest string, progress func(received, total int64)) error {
	req, err := http.NewRequest(http.MethodGet, url, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "StockGo-Updater")

	res, err := (&http.Client{Timeout: 30 * time.Minute}).Do(req)
	if err != nil {
		return fmt.Errorf("下载失败：%v", err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("下载失败：服务器返回 %d", res.StatusCode)
	}
	f, err := os.Create(dest)
	if err != nil {
		return err
	}
	total := res.ContentLength
	if total < 0 {
		total = 0
	}
	var received int64
	buf := make([]byte, 256<<10)
	last := time.Time{}
	for {
		n, rerr := res.Body.Read(buf)
		if n > 0 {
			if _, werr := f.Write(buf[:n]); werr != nil {
				f.Close()
				return werr
			}
			received += int64(n)
			if progress != nil && time.Since(last) > 150*time.Millisecond {
				last = time.Now()
				progress(received, total)
			}
		}
		if errors.Is(rerr, io.EOF) {
			break
		}
		if rerr != nil {
			f.Close()
			return fmt.Errorf("下载失败：%v", rerr)
		}
	}
	if err := f.Close(); err != nil {
		return err
	}
	if total > 0 && received != total {
		return fmt.Errorf("下载不完整：%d / %d 字节", received, total)
	}
	if progress != nil {
		progress(received, total)
	}
	return nil
}
