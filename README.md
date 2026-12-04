# StockGo

基于 **Wails v3 + React + TypeScript + [lightweight-charts](https://github.com/tradingview/lightweight-charts) + [chengzuopeng/stock-sdk](https://github.com/chengzuopeng/stock-sdk)** 构建的跨平台（**macOS / Windows / Linux / Android / iOS**）自选股收益看板与 AI 行情分析应用。界面视觉融合 **iTab 股市组件** 质感（毛玻璃圆角卡片、等宽数字对齐、红绿强弱色块胶囊），兼顾桌面端轻量盯盘与移动端触控体验。

## 核心特性

### 1. 多端自适应形态与交互

- **桌面端单窗自适应工作台**：默认紧凑竖屏自选看板（`420 × 748`），点击标的或「分析」按钮可平滑展开为双栏工作台（`940 × 748`，支持侧边栏折叠），并记住各形态下的窗口尺寸。
- **桌面迷你置顶小窗与老板键**：支持列表浮窗与紧凑悬浮条双模式切换、自适应高度、窗口透明度调节（35%–100%）、筛选/排序/指标列切换，以及系统托盘菜单与全局老板键（默认 `Alt+Q`）一键隐匿或恢复，点击任意标的即可展开查看详情。
- **移动端原生体验（Android / iOS）**：基于 Wails v3 Mobile 原生打包，适配 Android 15 状态栏 / 挖孔屏 / 软键盘安全区（`WindowInsetsCompat`）、系统返回手势导航栈、底部选项抽屉（Bottom Picker Sheet）、纵向分组设置页与移动端紧凑首屏。
- **主题与个性化**：支持暗夜琉璃 / 云雾清透双主题、红涨绿跌 / 绿涨红跌一键切换、隐私金额隐藏模式（`****`）、自定义自选分组与行情轮询频率（5s–60s），全新安装零演示数据。

### 2. 多市场实时行情与专业盘面图表

- **跨市场搜索与实时轮询（`chengzuopeng/stock-sdk`）**：支持 **A 股、港股、美股、场内 ETF 与场外公募基金** 模糊搜索分类与实时行情更新；顶部常驻全球核心大盘指数（上证、深证、创业板、恒生指数、纳斯达克、标普 500）。
- **专业交互式图表（`lightweight-charts`）**：
  - 支持 **分时 / 5分 / 15分 / 60分 / 日K / 周K / 月K** 周期切换，以及 **前复权 / 后复权 / 不复权** 选项；
  - 主图支持叠加 **MA 均线 / BOLL 布林带**、成交量柱、**持仓成本线** 与 **交易流水买卖打点**；
  - 副图支持切换 **MACD / KDJ / RSI** 技术指标。
- **深度盘面数据**：提供 **五档盘口（含委比与内外盘）**、**筹码分布 (CYQ)**、**主力资金流向与大单占比**、**表现热力图**、**技术形态信号**、**基金档案与业绩**、**盘口异动** 与 **分红派息明细**。

### 3. 交易流水收益引擎（移动加权平均法）

- 支持记录 **买入、卖出、现金分红 / 送转股、费用调整** 流水，并在 K 线图上直观标出历史买卖点。
- 自动推算 **移动加权成本价、摊薄成本价、当日预估盈亏（精确区分隔夜持仓与当日买卖）、持有浮盈亏、累计已实现盈亏、仓位占比与清仓归档**。
- 支持 **CNY / HKD / USD** 多币种持仓，按实时参考或自定义汇率折算为人民币总览。

### 4. 统一 AI 供应商与全链路智能投研

- **云端 HTTP API（桌面端 + 移动端）**：支持 **OpenAI 兼容 API**（OpenAI / DeepSeek / Kimi / Ollama 等）、**Anthropic (Claude)** 与 **Gemini API**，内置 9 项只读投研工具（`search_stock`、`get_quotes`、`get_kline`、`get_fund_flow`、`get_market_indices`、`get_stock_news`、`get_financial_summary`、`get_sector_rank`、`get_fund_holdings`）供模型按需核验行情、财务、公告快讯、板块强弱与基金重仓。
- **本地 ACP Agent（桌面端，`coder/acp-go-sdk`）**：Go 后端作为标准 ACP Client，内置 **Claude Code、Codex、Gemini CLI、OpenCode、Qwen Code、GitHub Copilot、Goose** 等单行命令预设与自定义命令支持，自动挂载 **`stock-sdk` MCP Server** 并同步个人投资画像至 `AGENTS.md`。
- **分析工作台与图表联动**：内置 **单股诊断（支持 AI 关键支撑/阻力/止损/目标位一键画到 K 线图）**、**持仓组合复盘**、**今日盘面速报**、**交易行为体检**、**买入逻辑回溯** 及多轮自由对话；盘口/筹码/资金流/基金卡片均配备局部「AI 解读」微入口，并支持 **受控动作确认卡片**（一句话加自选、记流水、设预警，需人工确认后写入）与 **财报/研报文档速读**（TXT / MD / PDF）。
- **AI 投研工具箱与主动盯盘**：集成 **多标的横向 PK**、**自然语言选股（基于 `stock-sdk/screener`）**、**轻量策略回测（双均线 / RSI / 布林带 / 定投）**、**股票+ETF+基金底层持仓穿透体检**、**自定义预警规则与盘中异动 AI 归因（含桌面迷你小窗联动）**，以及 **个人投资风格画像**、**记账前成本/仓位影响试算** 与 **每日早报/收盘复盘定时提醒**。
- **AI 持仓截图识别导入**：上传券商或基金 App 的持仓/交割单截图，通过多模态模型提取标的、份额与成本并自动匹配 `stock-sdk` 代码，确认后一键批量导入。

### 5. 应用内在线更新

- 「设置 → 关于」支持在线检查更新（内置 6 小时缓存）并渲染 Markdown 更新日志。
- 支持 **Windows（NSIS 安装包）、macOS（Universal `.dmg`）、Linux（`.deb`）与 Android（`arm64` 正式签名 `.apk`）** 应用内直接下载并拉起安装或自动重启覆盖升级。

## 下载与运行要求

前往 [GitHub Releases](https://github.com/quietseek/stockgo/releases) 下载对应平台的安装包：

| 平台 | 产物说明 | 运行要求 |
| --- | --- | --- |
| macOS | `StockGo-<ver>-mac-universal.dmg` | Apple Silicon / Intel 通用 |
| Windows | `StockGo-<ver>-win-x64-setup.exe` | Windows 10 / 11，需 WebView2 运行时（安装包自动补装） |
| Linux | `StockGo-<ver>-linux-amd64.deb` | Debian 13+ / Ubuntu 24.04+，需 GTK 4 与 WebKitGTK 6.0 |
| Android | `StockGo-<ver>-android-arm64.apk` | Android 5.0+（API 21+），正式签名版支持直接覆盖升级 |
| iOS | `StockGo-<ver>-ios-simulator.app.zip` | iOS 15.0+ 模拟器测试包（真机 IPA 需自行配置 Apple 签名证书构建） |

## 开发、构建与测试

### 环境要求

- **Go** `1.26+`
- **Node.js** `24+` 与 **pnpm** `11+`
- **Wails CLI** `v3.0.0`：`go install github.com/wailsapp/wails/v3/cmd/wails3@v3.0.0`
- **Linux** 开发或打包需安装：`libgtk-4-dev`、`libwebkitgtk-6.0-dev`
- **Android** 打包需安装 JDK 21、Android SDK（Platform 35 / Build-Tools 35.0.0）与 NDK（`26.3.11579264`）
- **iOS** 打包需 macOS 与 Xcode

### 1. 安装依赖

```bash
go mod tidy
pnpm --dir frontend install
```

### 2. 开发模式运行

```bash
wails3 task dev
```

### 3. 各平台打包构建

```bash
# Windows (需已安装 NSIS)
wails3 task windows:package

# macOS (Universal DMG)
wails3 task darwin:package:universal
wails3 task darwin:create:dmg

# Linux (Debian / Ubuntu .deb)
wails3 task linux:create:deb

# Android (arm64 APK)
wails3 task android:package ARCH=arm64

# iOS (Simulator .app)
wails3 task ios:package IOS_PLATFORM=simulator
```

### 4. 运行测试与校验

```bash
# 版本号一致性校验（含 Android versionCode）
node scripts/check-version.mjs

# 前端类型检查与单元测试
pnpm --dir frontend run typecheck
pnpm --dir frontend test

# 后端静态检查与单元测试
go vet ./...
go test -race ./...
```

## 本地数据存储与密钥安全

自选股、交易流水、偏好设置与分析记录默认原子写入至本地 `state.json`：

- **Windows**：`%APPDATA%\StockGo\state.json`
- **macOS**：`~/Library/Application Support/StockGo/state.json`
- **Linux**：`$XDG_CONFIG_HOME/StockGo/state.json`（默认 `~/.config/StockGo/state.json`）
- **Android / iOS**：应用私有沙箱目录 `<StoragePath>/StockGo/state.json`

安全与备份机制：

- **密钥加密**：云端供应商 API Key 使用 AES-GCM 加密后落盘，主密钥托管于系统凭据库（桌面端通过 `go-keyring`，移动端通过 iOS Keychain / Android Keystore）。
- **备份与迁移**：支持在「设置 → 数据备份」中一键导出 / 导入 JSON 备份文件，导出时自动脱敏隐藏 API Key。
- **ACP 工作区（桌面端）**：默认在配置目录同级创建 `stock-go-acp/` 并初始化 `AGENTS.md`，作为本地 ACP Agent 的专用投研工作目录。

## 项目结构

```text
.
├── main.go                     # Wails v3 应用入口与服务注册
├── app_options_*.go            # 桌面端 / 移动端平台窗口与配置隔离
├── internal/
│   ├── store/                  # 持久化状态管理、AES-GCM 密钥存储与导入导出
│   ├── provider/               # 统一 AI 供应商（云端 HTTP API + 内置行情工具 + ACP 桥接）
│   ├── acpclient/              # 本地 ACP Agent 进程管理、MCP 挂载与识图导入
│   ├── window/                 # 桌面端单窗自适应布局与迷你置顶窗口控制
│   ├── appupdate/ & update/    # 跨平台在线更新检测、下载与安装
│   ├── proxy/                  # 行情接口本地 HTTP 代理
│   └── model/                  # 前后端共享领域模型
├── frontend/                   # React 18 + TypeScript + Vite + lightweight-charts + stock-sdk
├── build/                      # Wails v3 多平台构建配置与 Android / iOS 原生工程
└── scripts/                    # 版本号一致性校验与 CHANGELOG 发版说明提取脚本
```

## 更新日志

详见 [CHANGELOG.md](./CHANGELOG.md)。
