# 更新日志

每个版本发布时，GitHub Release 的说明取自本文件对应版本的小节，按「修复问题、新增功能、优化改进、下载地址」组织，没有内容的小节不写。发版前请先在这里补充内容。

## v0.1.0

<!-- 亮点：首个多平台桌面发布版，支持 iTab 风格双形态看板、多市场实时行情与 ACP AI 洞察 -->

### 新增功能

- **iTab 风格双形态桌面看板**：支持完整桌面看板与迷你置顶悬浮小窗一键切换，内置暗夜琉璃 / 云雾清透双主题、红涨绿跌 / 绿涨红跌切换以及隐私金额隐藏模式。
- **多市场实时行情与图表**：支持 A 股、港股、美股、ETF 与公募基金模糊搜索和实时轮询，提供交互式分时 / 日K / 周K / 月K 图表、MA5/10/20、成交量、MACD / RSI 及 A 股主力资金流向。
- **移动加权收益引擎**：支持买入、卖出、分红送转与税费流水记录，自动计算移动加权成本、摊薄成本、当日预估盈亏、持有浮盈亏、累计已实现盈亏与多币种（CNY / HKD / USD）汇率折算。
- **ACP 协议 AI 洞察与持仓图识别**：原生接入本地 ACP Agent（支持 `opencode`、`claude-code-acp`、`gemini`、`codex-acp` 等），可自动挂载 `stock-sdk` MCP Server，支持单股诊断、持仓复盘、盘面速报与截图识别批量导入持仓。
- **独立详情与洞察检视窗**：点击标的或 AI 按钮可独立弹出检视窗，实时同步应用状态与偏好设置。

### 下载地址

| 系统 | 安装包 |
| --- | --- |
| macOS（Apple 芯片与 Intel 通用） | [StockGo-0.1.0-mac-universal.dmg](https://github.com/quietseek/stockgo/releases/download/v0.1.0/StockGo-0.1.0-mac-universal.dmg) |
| Windows 10 / 11 | [StockGo-0.1.0-win-x64-setup.exe](https://github.com/quietseek/stockgo/releases/download/v0.1.0/StockGo-0.1.0-win-x64-setup.exe) |
| Linux（Debian / Ubuntu） | [StockGo-0.1.0-linux-amd64.deb](https://github.com/quietseek/stockgo/releases/download/v0.1.0/StockGo-0.1.0-linux-amd64.deb) |

> Windows 需要 WebView2 运行时（系统通常已自带，安装程序会自动补装）；Linux 需要 GTK 4 与 WebKitGTK 6.0（Ubuntu 24.04+ / Debian 13+）。
