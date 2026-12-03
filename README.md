# StockGo

基于 **Wails3 + React + TypeScript + [chengzuopeng/stock-sdk](https://github.com/chengzuopeng/stock-sdk) + ACP (Agent Client Protocol)** 构建的桌面端自选股收益看板与 AI 洞察工具。界面视觉参考 **iTab 股市组件**（毛玻璃圆角卡片、等宽数字对齐、红绿强弱色块胶囊、支持桌面完整看板与迷你置顶小窗一键切换）。

## 核心特性

- **iTab 风格双形态窗口**
  - **完整桌面看板**：顶部全球核心指数横条（上证/深证/创业板/恒指/纳指/标普500）+ 跨市场资产总览卡 + 分组自选股与实时分时 Sparkline + 右侧交互式分时/K线图、流水时间轴与 AI 洞察工作室。
  - **一键迷你置顶小窗**：收起为 `368 × 548` 置顶悬浮卡片，适合日常盯盘，点击任意标的即可展开至完整视图。
  - **主题与习惯**：暗夜琉璃 / 云雾清透双主题、红涨绿跌 / 绿涨红跌一键切换、隐私金额隐藏模式（`****`）。
- **多市场实时行情与指标（`chengzuopeng/stock-sdk`）**
  - 支持 **A 股、港股、美股、ETF / 公募基金** 模糊搜索与实时行情轮询。
  - 内置交互式 **分时 / 日K / 周K / 月K** 图表，叠加 **MA5/MA10/MA20**、成交量柱、**MACD / RSI**、技术形态信号及 A 股主力资金流向。
- **交易流水收益引擎（移动加权平均法）**
  - 支持记录 **买入、卖出、现金分红 / 送转股、税费调整** 流水。
  - 自动推算 **移动加权成本价、摊薄成本价、当日预估盈亏（精确区分隔夜持仓与当日新买/卖出）、持有浮盈亏、累计已实现盈亏、仓位占比与清仓归档**。
  - 支持 **CNY / HKD / USD** 多币种持仓，并按实时参考汇率折算为人民币总览。
- **ACP 协议 AI 洞察（`coder/acp-go-sdk`）**
  - Go 后端直接作为标准 **ACP Client** 启动并连接本地 ACP Agent（支持自动探测 `opencode acp`、`claude-code-acp`、`gemini --experimental-acp`、`codex-acp` 或自定义命令）。
  - 支持在会话建立时自动挂载 **`stock-sdk` MCP Server**，让 Agent 按需主动查询全市场行情、K 线、资金流与板块强弱。
  - 内置一键场景：**单股深度诊断**、**持仓组合复盘**、**今日盘面速报**，支持流式 Markdown 输出、工具调用进度追踪、交互式权限确认与洞察收藏归档。

## 开发与构建

### 1. 安装依赖

```bash
go mod tidy
pnpm --dir frontend install
```

### 2. 开发模式运行

```bash
wails3 dev
```

### 3. 构建生产版桌面程序

```bash
pnpm --dir frontend run build
go build -tags production -ldflags "-H windowsgui" -o bin/stockgo.exe .
```

### 4. 运行测试

```bash
go test -v ./...
pnpm --dir frontend exec vitest run
```

## 本地数据持久化

自选股、交易流水、偏好设置与 AI 洞察归档默认原子写入至：
- Windows: `%APPDATA%\StockGo\state.json`
- macOS / Linux: `~/.config/StockGo/state.json`

同时支持在「设置」中一键导出 / 导入 JSON 备份文件。
