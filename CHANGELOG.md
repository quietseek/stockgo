# 更新日志

每个版本发布时，GitHub Release 的说明取自本文件对应版本的小节，按「修复问题、新增功能、优化改进、下载地址」组织，没有内容的小节不写。发版前请先在这里补充内容。

## v0.2.0

<!-- 亮点：单窗自适应工作台、本地 ACP + 云端 API 统一供应商体系、lightweight-charts 专业盘面图表与应用内在线更新 -->

### 修复问题

- **修复 Codex ACP 一直显示「连接中…」的问题**：单行 `npx -y <pkg>` 预置命令现优先解析全局 CLI 或经过完整性校验的本地 `_npx` 缓存入口直连 `node.exe` 启动，避免每次连接触发联网重检与大体积二进制包下载阻塞。
- **修复 ACP 连接中断与降级会话隐患**：在子进程启动后立即登记进程句柄与连接代次，确保断开、重连或退出应用时立刻清理进程树不再残留孤儿 `npx` 进程；无 MCP 降级 `NewSession` 改用独立超时上下文，避免复用已过期 context 导致失败。

### 新增功能

- **统一 AI 供应商管理（本地 ACP + 云端 API）**：支持 OpenAI 兼容 / Anthropic / Gemini 云端 HTTP API 与本地 ACP Agent 统一管理与一键切换，支持单独指定识图 Provider，API Key 经系统钥匙串安全加密存储并在 JSON 备份导出时自动脱敏。
- **专业行情图表与深度盘面数据**：图表升级为 `lightweight-charts`，支持主图 MA / BOLL 叠加、副图 MACD / KDJ / RSI 切换及交易流水打点；详情面板新增五档盘口、筹码分布 (CYQ)、主力资金流向与大单占比、基金档案与业绩、技术信号、盘口异动与分红派息明细。
- **应用内在线更新**：新增「关于」弹窗与 6 小时缓存的在线更新检测，支持 Windows / macOS / Linux (deb) 一键下载安装与自动重启。

### 优化改进

- **单窗自适应工作台重构**：将原独立检视窗整合为单窗口自适应展开 / 收起工作台，优化设置中心与按标的绑定的 AI 洞察对话体验，并兼容窄屏视图。
- **一键预置本地 ACP Agent**：内置 Claude Code、Codex、Gemini CLI、OpenCode、Qwen Code、GitHub Copilot、Goose 等单行命令预设，支持零配置自动挂载 `stock-sdk` 行情工具。

### 下载地址

| 系统 | 安装包 |
| --- | --- |
| macOS（Apple 芯片与 Intel 通用） | [StockGo-0.2.0-mac-universal.dmg](https://github.com/quietseek/stockgo/releases/download/v0.2.0/StockGo-0.2.0-mac-universal.dmg) |
| Windows 10 / 11 | [StockGo-0.2.0-win-x64-setup.exe](https://github.com/quietseek/stockgo/releases/download/v0.2.0/StockGo-0.2.0-win-x64-setup.exe) |
| Linux（Debian / Ubuntu） | [StockGo-0.2.0-linux-amd64.deb](https://github.com/quietseek/stockgo/releases/download/v0.2.0/StockGo-0.2.0-linux-amd64.deb) |

> Windows 需要 WebView2 运行时（系统通常已自带，安装程序会自动补装）；Linux 需要 GTK 4 与 WebKitGTK 6.0（Ubuntu 24.04+ / Debian 13+）。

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
