# 更新日志

每个版本发布时，GitHub Release 的说明取自本文件对应版本的小节，按「修复问题、新增功能、优化改进、下载地址」组织，没有内容的小节不写。发版前请先在这里补充内容。

## v0.4.2

<!-- 亮点：重构 AI 分析页为独立多会话模式，实现前后端会话上下文严格隔离，新任务自动开新对话并支持按会话聚合与恢复历史 -->

### 修复问题

- **修复不同标的与全局分析在同一对话中串台的问题**：后端 `ProviderService` 由单一全局历史改为按 `sessionId` 严格隔离的会话上下文，云端 HTTP 模型与本地 ACP Agent 在切换会话或开启新对话时均不再混入其它标的的历史记录；同步修复「组合复盘」「盘面速报」「标的 PK」「智能选股」等全局分析被错误归属到当前选中股票名下的问题。

### 优化改进

- **分析页独立多会话与顶部会话栏**：新增紧凑顶部会话栏，展示当前会话标签、主题标题、轮数及显眼的「新对话」「历史」入口；深度诊断、组合复盘、盘面速报、行为体检、逻辑回溯、交易前评估、卡片解读、标的 PK、选股点评、策略回测、异动归因、持仓穿透与研报速读等独立任务默认自动开启新会话，手动输入框提问则继续在当前会话中多轮追问。
- **历史面板升级为按会话聚合与恢复**：历史列表按 `sessionId` 聚合展示完整多轮会话，新增「全部 / 当前标的 / 全局」筛选与空态「最近会话」快捷恢复入口，点击即可加载整段多轮上下文继续追问，并支持按整段会话一键删除（本地持久化分析记录上限提升至 200 条）。

### 下载地址

| 系统 | 安装包 |
| --- | --- |
| macOS（Apple 芯片与 Intel 通用） | [StockGo-0.4.2-mac-universal.dmg](https://github.com/quietseek/stockgo/releases/download/v0.4.2/StockGo-0.4.2-mac-universal.dmg) |
| Windows 10 / 11 | [StockGo-0.4.2-win-x64-setup.exe](https://github.com/quietseek/stockgo/releases/download/v0.4.2/StockGo-0.4.2-win-x64-setup.exe) |
| Linux（Debian / Ubuntu） | [StockGo-0.4.2-linux-amd64.deb](https://github.com/quietseek/stockgo/releases/download/v0.4.2/StockGo-0.4.2-linux-amd64.deb) |
| Android（ARM64 正式签名安装包） | [StockGo-0.4.2-android-arm64.apk](https://github.com/quietseek/stockgo/releases/download/v0.4.2/StockGo-0.4.2-android-arm64.apk) |
| iOS（Simulator 测试包） | [StockGo-0.4.2-ios-simulator.app.zip](https://github.com/quietseek/stockgo/releases/download/v0.4.2/StockGo-0.4.2-ios-simulator.app.zip) |

> Windows 需要 WebView2 运行时；Linux 需要 GTK 4 与 WebKitGTK 6.0；Android 支持从 `v0.3.0`（正式签名版）起直接覆盖升级，也可在「设置 → 关于」中应用内一键在线更新。

## v0.4.1

<!-- 亮点：修复 AI 行情工具频繁调用失败（EOF 断连）问题，接入腾讯/新浪/东财多源主备兜底与瞬时重试，并支持展开查看工具失败详情 -->

### 修复问题

- **修复 AI 内置行情工具频繁失败被跳过的问题**：针对东方财富 `push2` / `push2his` 网关频繁主动断连（`EOF`）导致实时行情、大盘指数、K 线、资金流向与板块排行调用失败的问题，重构为多数据源主备链路——实时行情与大盘指数主用腾讯行情（`qt.gtimg.cn`）、K 线主用腾讯复权 K 线（`web.ifzq.gtimg.cn`，覆盖 A/港/美股日周月 K 线）、资金流向与板块排行主用新浪资金流接口，并全部保留东财等备用源自动回退。
- **修复基金重仓接口限流时静默返回空持仓及东财行情分支越界隐患**：校验基金持仓接口返回码（`ErrCode != 0` 时返回明确错误），并修正东财批量行情中存在无效代码时的切片索引对齐问题。

### 优化改进

- **工具请求瞬时重试与失败详情透传**：行情工具底层 HTTP 请求新增对 `EOF` / 连接重置 / 429 / 5xx 的自动重试，搜索工具补充腾讯 `smartbox` 备用源；OpenAI / Anthropic / Gemini 三个流式通道在工具失败时均透传 `ToolDetail`，支持在对话工具卡片中点击展开查看具体报错原因。

### 下载地址

| 系统 | 安装包 |
| --- | --- |
| macOS（Apple 芯片与 Intel 通用） | [StockGo-0.4.1-mac-universal.dmg](https://github.com/quietseek/stockgo/releases/download/v0.4.1/StockGo-0.4.1-mac-universal.dmg) |
| Windows 10 / 11 | [StockGo-0.4.1-win-x64-setup.exe](https://github.com/quietseek/stockgo/releases/download/v0.4.1/StockGo-0.4.1-win-x64-setup.exe) |
| Linux（Debian / Ubuntu） | [StockGo-0.4.1-linux-amd64.deb](https://github.com/quietseek/stockgo/releases/download/v0.4.1/StockGo-0.4.1-linux-amd64.deb) |
| Android（ARM64 正式签名安装包） | [StockGo-0.4.1-android-arm64.apk](https://github.com/quietseek/stockgo/releases/download/v0.4.1/StockGo-0.4.1-android-arm64.apk) |
| iOS（Simulator 测试包） | [StockGo-0.4.1-ios-simulator.app.zip](https://github.com/quietseek/stockgo/releases/download/v0.4.1/StockGo-0.4.1-ios-simulator.app.zip) |

> Windows 需要 WebView2 运行时；Linux 需要 GTK 4 与 WebKitGTK 6.0；Android 支持从 `v0.3.0`（正式签名版）起直接覆盖升级，也可在「设置 → 关于」中应用内一键在线更新。

## v0.4.0

<!-- 亮点：AI 全链路投研工具箱（选股回测/多标的 PK/基金穿透/研报速读/受控动作卡片）、K 线 AI 价位联动、桌面双模式迷你浮窗与老板键、供应商模型下拉检索 -->

### 修复问题

- **修复 Markdown 链接在应用内直接打开的问题**：统一拦截分析面板与关于页中的 Markdown 外部链接点击，改由系统默认浏览器打开，避免直接跳转覆盖当前应用界面。

### 新增功能

- **AI 全链路投研工具箱**：集成 **多标的横向 PK**、**自然语言选股（基于 `stock-sdk/screener`）**、**轻量策略回测（双均线 / RSI / 布林带 / 定投）**、**股票 + ETF + 基金底层持仓穿透体检**、**财报/研报文档速读（TXT / MD / PDF）**，以及 **每日早报与收盘复盘定时提醒**。
- **受控动作确认卡片与盘中语义预警**：支持在对话中通过自然语言生成加自选、记流水、设预警等受控 Action 卡片并经人工确认后写入；新增自定义语义预警规则与盘中异动 AI 归因，并与桌面迷你小窗联动提醒。
- **K 线 AI 价位联动与盘面局部解读入口**：单股 AI 诊断支持将关键支撑位、阻力位、止损位与目标位一键画到 K 线图；五档盘口、筹码分布、资金流与基金卡片均新增「AI 解读」微入口。
- **扩充 AI 投研工具链、个人投资画像与交易试算**：新增公告快讯、财务摘要、板块排行与基金重仓等只读投研工具，同步支持个人投资风格画像配置、记账前成本/仓位影响试算、交易行为体检与买入逻辑回溯。
- **桌面迷你浮窗双模式升级与全局老板键**：新增列表浮窗与紧凑悬浮条双模式切换、内容自适应高度、迷你窗透明度调节（35%–100%）、多维筛选/排序/指标列切换，以及系统托盘菜单与全局老板键（默认 `Alt+Q`）一键隐藏/恢复。
- **云端供应商模型列表拉取与检索选择**：支持在线拉取供应商可用模型列表，并提供可检索的模型下拉选择组件。

### 优化改进

- **文档与测试完善**：同步更新 `README.md` 中的桌面迷你浮窗与全链路 AI 投研能力说明，并补充前后端核心引擎与窗口状态单元测试。

### 下载地址

| 系统 | 安装包 |
| --- | --- |
| macOS（Apple 芯片与 Intel 通用） | [StockGo-0.4.0-mac-universal.dmg](https://github.com/quietseek/stockgo/releases/download/v0.4.0/StockGo-0.4.0-mac-universal.dmg) |
| Windows 10 / 11 | [StockGo-0.4.0-win-x64-setup.exe](https://github.com/quietseek/stockgo/releases/download/v0.4.0/StockGo-0.4.0-win-x64-setup.exe) |
| Linux（Debian / Ubuntu） | [StockGo-0.4.0-linux-amd64.deb](https://github.com/quietseek/stockgo/releases/download/v0.4.0/StockGo-0.4.0-linux-amd64.deb) |
| Android（ARM64 正式签名安装包） | [StockGo-0.4.0-android-arm64.apk](https://github.com/quietseek/stockgo/releases/download/v0.4.0/StockGo-0.4.0-android-arm64.apk) |
| iOS（Simulator 测试包） | [StockGo-0.4.0-ios-simulator.app.zip](https://github.com/quietseek/stockgo/releases/download/v0.4.0/StockGo-0.4.0-ios-simulator.app.zip) |

> Windows 需要 WebView2 运行时；Linux 需要 GTK 4 与 WebKitGTK 6.0；Android 支持从 `v0.3.0`（正式签名版）起直接覆盖升级，也可在「设置 → 关于」中应用内一键在线更新。

## v0.3.2

<!-- 亮点：Android 应用内一键覆盖升级、移动端系统返回导航栈、修复公募基金涨跌幅与今日盈亏计算及 ETF/基金搜索分类 -->

### 修复问题

- **修复公募基金涨跌幅与今日盈亏计算错误**：修正腾讯 `v_jj` 基金行情中涨跌幅字段的解析方式，按当日净值与真实涨跌幅反推昨日净值，解决基金当日涨跌幅与今日盈亏异常的问题。
- **优化场内 ETF 与场外基金搜索分类**：区分沪深北交所场内 ETF/LOF 与场外公募基金（`jj`），避免搜索结果将场内 ETF 误归类为场外基金。

### 新增功能

- **支持 Android 应用内在线更新**：Android (`arm64`) 端现支持在「设置 → 关于」中直接下载新版 APK，按需引导授予安装未知来源应用权限，并通过 `FileProvider` 拉起系统安装器完成覆盖升级。
- **移动端系统返回导航栈**：接入 Android 返回键 / 边缘返回手势分发机制，按层级依次关闭底部选项抽屉、弹窗、设置二级页与标的详情/分析视图。

### 优化改进

- **更新日志 Markdown 渲染与移动端界面细节打磨**：关于页更新说明改为 Markdown 渲染并自动清理注释内容，同步优化移动端按钮、图表与分析面板排版，并在版本号校验脚本中新增 Android `versionCode` 校验。
- **完善项目文档**：全面更新 `README.md`，补充多端自适应形态、专业盘面图表、统一 AI 供应商、移动端原生构建与本地加密存储说明。

### 下载地址

| 系统 | 安装包 |
| --- | --- |
| macOS（Apple 芯片与 Intel 通用） | [StockGo-0.3.2-mac-universal.dmg](https://github.com/quietseek/stockgo/releases/download/v0.3.2/StockGo-0.3.2-mac-universal.dmg) |
| Windows 10 / 11 | [StockGo-0.3.2-win-x64-setup.exe](https://github.com/quietseek/stockgo/releases/download/v0.3.2/StockGo-0.3.2-win-x64-setup.exe) |
| Linux（Debian / Ubuntu） | [StockGo-0.3.2-linux-amd64.deb](https://github.com/quietseek/stockgo/releases/download/v0.3.2/StockGo-0.3.2-linux-amd64.deb) |
| Android（ARM64 正式签名安装包） | [StockGo-0.3.2-android-arm64.apk](https://github.com/quietseek/stockgo/releases/download/v0.3.2/StockGo-0.3.2-android-arm64.apk) |
| iOS（Simulator 测试包） | [StockGo-0.3.2-ios-simulator.app.zip](https://github.com/quietseek/stockgo/releases/download/v0.3.2/StockGo-0.3.2-ios-simulator.app.zip) |

> Windows 需要 WebView2 运行时；Linux 需要 GTK 4 与 WebKitGTK 6.0；Android 支持从 `v0.3.0`（正式签名版）起直接覆盖升级，并支持在本版本及之后通过应用内在线更新一键升级。

## v0.3.1

<!-- 亮点：Android 固定正式签名无缝覆盖升级、标的详情页移动端首屏优化与按钮比例收敛、移动端零 ACP 干扰 -->

### 修复问题

- **修复移动端「分析」面板误显示本地 ACP 的问题**：移动端不再预置或回退至本地 ACP 供应商，未配置云端 API 时直接提示「配置供应商」，同时修复空供应商列表初始化保护。
- **支持 Android 固定正式签名无缝覆盖升级**：接入仓库级永久 Release Keystore 签名，从 `v0.3.0`（正式签名版）起可直接覆盖升级，不再出现签名不一致报错（`-7`）。

### 优化改进

- **移动端标的详情页首屏与按钮比例打磨**：
  - 精细收敛移动端按钮尺寸层级（弹框主操作 `40px`、常规按钮 `34px`、行内小按钮 `29px`、分段胶囊 `27px`、指标按钮 `24px`）；
  - 指标栏默认展示 6 项核心指标（3×2 紧凑排布）并支持「更多指标」展开，首屏即可直出 K 线图；
  - K 线控制栏由 4 行压缩为 2 行横向可滚动工具条，热力图移动端优化为近 20 周可点击大格，主力资金流向 4 档改为 2×2 网格。
- **文案与设置进一步精简**：全界面「行情详情」统一改为「行情」，详情页「AI 诊断」改为「分析」，移除多余的「识图专用」与「视觉识图」单独开关（默认全部按多模态跟随当前供应商），流水空态精简为「暂无流水」。

### 下载地址

| 系统 | 安装包 |
| --- | --- |
| macOS（Apple 芯片与 Intel 通用） | [StockGo-0.3.1-mac-universal.dmg](https://github.com/quietseek/stockgo/releases/download/v0.3.1/StockGo-0.3.1-mac-universal.dmg) |
| Windows 10 / 11 | [StockGo-0.3.1-win-x64-setup.exe](https://github.com/quietseek/stockgo/releases/download/v0.3.1/StockGo-0.3.1-win-x64-setup.exe) |
| Linux（Debian / Ubuntu） | [StockGo-0.3.1-linux-amd64.deb](https://github.com/quietseek/stockgo/releases/download/v0.3.1/StockGo-0.3.1-linux-amd64.deb) |
| Android（ARM64 正式签名安装包） | [StockGo-0.3.1-android-arm64.apk](https://github.com/quietseek/stockgo/releases/download/v0.3.1/StockGo-0.3.1-android-arm64.apk) |
| iOS（Simulator 测试包） | [StockGo-0.3.1-ios-simulator.app.zip](https://github.com/quietseek/stockgo/releases/download/v0.3.1/StockGo-0.3.1-ios-simulator.app.zip) |

> Windows 需要 WebView2 运行时；Linux 需要 GTK 4 与 WebKitGTK 6.0；Android 支持从 `v0.3.0`（正式签名版）直接覆盖升级。

## v0.3.0

<!-- 亮点：接入 Android / iOS 原生打包、全面移动端触控交互重构、修复 AI 分析工具显示与思考过程展开 -->

### 修复问题

- **修复分析面板工具名全部显示「行情工具」的问题**：保留并按 `toolCallId` 缓存合并 ACP 工具真实名称、类型与入参/输出摘要，点击可展开查看调用细节。
- **修复分析面板思考过程展开显示不全与字号偏大**：将思考过程改为可控折叠 Markdown 区块并修正 Flex 压缩截断，正文统一调整为更易读的 `13px` 排版规范。
- **修复详情页技术信号中文乱码与窄屏截断**：修正 `SIGNAL_META` 14 项技术信号编码乱码，并调整窄屏指标网格列宽避免配对数值被省略号截断。
- **修复 Android 15 状态栏安全区重叠**：在 `MainActivity` 接入 `WindowInsetsCompat`（`systemBars | displayCutout | ime`）边距适配，避免页面顶入状态栏或被软键盘遮挡。

### 新增功能

- **Wails v3 移动端（Android / iOS）原生打包与 CI 产出**：完成 Go build tag 平台隔离（移动端沙箱目录 + Keychain / Keystore 原生加密存储）、`build/android` Gradle 工程与图标资产、`build/ios` 构建任务，以及 GitHub Actions 自动产出 Android APK 与 iOS 模拟器包。
- **移动端底部选项抽屉（Bottom Picker Sheet）**：全面移除原生 `<select>`，所有下拉选择、自选分类筛选与供应商切换在移动端自动以全宽底部选项抽屉呈现。
- **移动端纵向分组设置页**：设置页在移动端改为纵向分组卡片列表 + 二级页面返回导航，取代横向分类栏。

### 优化改进

- **全新安装零演示数据**：移除内置默认自选股与演示持仓流水，新安装启动即为干净空态。
- **移动端表单与弹层打磨**：统一移动端输入框、选择器与按钮为 `42px` 触控高度，隐藏底部弹框多余的 `×` 关闭图标并支持下滑手势关闭，云端供应商表单窄屏单列排布。
- **文案精简与统一命名**：全界面「AI 洞察」统一更名为「分析」，精简设置项、分析空态、识图弹窗与关于页的冗余提示文字。

### 下载地址

| 系统 | 安装包 |
| --- | --- |
| macOS（Apple 芯片与 Intel 通用） | [StockGo-0.3.0-mac-universal.dmg](https://github.com/quietseek/stockgo/releases/download/v0.3.0/StockGo-0.3.0-mac-universal.dmg) |
| Windows 10 / 11 | [StockGo-0.3.0-win-x64-setup.exe](https://github.com/quietseek/stockgo/releases/download/v0.3.0/StockGo-0.3.0-win-x64-setup.exe) |
| Linux（Debian / Ubuntu） | [StockGo-0.3.0-linux-amd64.deb](https://github.com/quietseek/stockgo/releases/download/v0.3.0/StockGo-0.3.0-linux-amd64.deb) |
| Android（ARM64 真机安装包） | [StockGo-0.3.0-android-arm64.apk](https://github.com/quietseek/stockgo/releases/download/v0.3.0/StockGo-0.3.0-android-arm64.apk) |
| iOS（Simulator 测试包） | [StockGo-0.3.0-ios-simulator.app.zip](https://github.com/quietseek/stockgo/releases/download/v0.3.0/StockGo-0.3.0-ios-simulator.app.zip) |

> Windows 需要 WebView2 运行时（安装程序会自动补装）；Linux 需要 GTK 4 与 WebKitGTK 6.0（Ubuntu 24.04+ / Debian 13+）；Android 需允许安装未知来源 APK。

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
