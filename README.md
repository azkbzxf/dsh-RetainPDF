# dsh-RetainPDF

为 [DeepSeek Harness](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 开发的保留版式 PDF 文档翻译插件。扫描页在本地用 **PP-OCRv6** 识别；翻译、审校、Agent 与排版**直接运行固定版本的 [RetainPDF](https://github.com/wxyhgk/retain-pdf) 原版算法**，模型请求仍经 DSH 已配置的 `llm` 路由，插件不保存 API Key。

> **v2.1.0 功能移植更新**：在 v2.0.0 翻译/渲染核心迁移的基础上，（v2.3.1 已按需求移除自研 `Typst`/`rpr`，仅保留原版 Typst 排版；以下保留 v2.1 历史记录）接入自研引擎、Agent 翻译引擎、译前准备、上下文/术语/记忆策略、审校与编辑部精修入口、翻译/表格/目录 Agent 包、版式 Word 导出、扩展术语表语法及完整渲染参数。v1.x 的独立 JS 翻译/排版核心已移除。
>
> 固定上游：`wxyhgk/retain-pdf@f358e606185c823505c5e00d33b9e2cdbba29d51`（MIT）。自研 rpr 排版引擎已在 v2.3.1 按需求移除，仅保留原版 Typst 排版。

![RetainPDF 工作台：选择 PDF、目标语言与模型](docs/screenshot-1.png)

![RetainPDF 会话标题栏入口：与相邻工具图标同高同排的圆角图标按钮](docs/entry.png)

## v2.5.0：放宽任务并发与 OCR 并行识别

- **同时运行任务默认从 2 提升到 16**（`maxParallelJobs` / `RETAINPDF_MAX_PARALLEL_JOBS` 可调，范围 1–256）；**运行或排队任务默认从 8 提升到 128**（`maxPendingJobs` / `RETAINPDF_MAX_PENDING_JOBS`，上限 1024）。超出的任务仍按 FIFO 排队。
- **OCR/版面提取支持多进程并行**：取消 `JobManager` 单一本地 worker 串行门禁，默认最多 **4** 个任务同时执行 PDF.js/PP-OCRv6 本地识别（`extractionConcurrency` / `RETAINPDF_EXTRACTION_WORKERS` 可调 1–32；默认取 `min(4, maxParallelJobs)`）。每个任务在独立子进程中拥有自己的 PDF 会话、ONNX 检测/识别会话和 OCR 引擎，取消/关闭只回收该任务子进程，不互相阻塞。
- **OCR 内部多线程**：每个子进程的 ONNX Runtime 检测和识别会话使用 `intraOpNumThreads = max(1, min(4, floor(CPU逻辑核数 / 2)))` 的 CPU 线程并行；多任务多进程之间与单任务内部线程同时生效。单页内的检测框识别仍按框顺序执行，单任务内多页 OCR 仍按页顺序执行，以控制内存和避免无界并发。
- **Agent 工具并发安全**：`retainpdf_translate_pdf` 的 `isConcurrencySafe()` 改为 `true`，模型可在同一轮同时为多篇文献发起多个翻译任务，分别等待各自结果。
- **验证**：`tasks-smoke.mjs` 新增默认/上限断言和 `extractionActive` 峰值断言（2 个任务同时 OCR/提取，实测峰值 2）；Agent 工具测试断言可并发调用。
## v2.4.0## v2.4.0：Agent 模型可直接调用翻译工具，任务历史与 Token 用量

- **内置 Agent 工具 `retainpdf_translate_pdf`**：插件启用后自动注册到 DSH `ctx.tools`，模型遇到用户翻译 PDF/文献需求时可直接调用，按插件默认设置创建任务并等待导出完成，返回 `jobId`、导出文件绝对路径（译文 PDF、Word、双语 Markdown）、页数/文本块统计、警告与 Token 用量。
  - 必填 `pdfPath`（源 PDF，最多 120 MB；绝对路径优先，相对路径按当前执行工作区解析；必须 `.pdf`）；可选 `pages`（默认 `"1-3"` 与插件界面默认一致；整篇文献传 `"all"`）。
  - 其余全部使用默认设置：目标语言自动（简体中文）、模式 auto、OCR 服务商默认（离线内嵌 PP-OCRv6，已配置云端默认则按默认）、翻译引擎 Legacy、模式 `sci`、并发 50、批大小 8、原版 Typst 排版、编译并发 8、自动渲染、字号 0.95/行距 1.08 等。
  - 工具调用经过同一个 `JobManager`，在插件历史记录中显示为普通任务并带“模型工具调用”标记；任务成功/失败产生的导出和日志同样保留。
- **每条任务记录 Token 消耗**：网关累计每次 DSH 模型请求最终返回的 `usage`，记录 `inputTokens`、`outputTokens`、`totalTokens`、缓存读/写、推理 Token 和模型请求次数。累计值写入任务统计、历史 `meta.json` 顶层 `tokenUsage`（失败前已消耗的部分同样保留）与 `GET /history`；任务结果页、历史任务卡片、运行/错误任务均展示总量，悬停可看输入/输出/缓存/推理/请求次数明细。未收到 usage 的旧任务或服务商显示 0，不估算虚构用量。
- **自动测试**：新增 `scripts/agent-tool-smoke.mjs`，验证工具注册/schema/输出渲染、默认选项真实翻译导出 PDF+Word+Markdown、相对路径、任务历史 source 标记与 Token 累计；`smoke.mjs` 的 mock 模型逐个请求返回 usage 并断言按请求累加。`npm run check`、`npm test` 全通过。
## v2.3.1## v2.3.1：高级设置对齐原版默认值、一键恢复默认、仅保留原版 Typst 排版

- **高级设置默认值对齐固定上游前端**：翻译模式默认“科研增强（sci）”（原版 `DEFAULT_MODE=sci`），请求并发默认 **50**，每批文本块默认 **8**，排版编译并发默认 **8**；正文字号 0.95、行距 1.08、字体统一 `role_min`、渲染主路径 `auto`、原文清理 `pikepdf_text_strip`、图片压缩 DPI 0 与原版一致。请求并发/每批/编译并发的插件校验范围分别放宽至 1–128、1–32、0–32。
- **一键恢复默认设置**：展开“术语表与高级设置”后顶部提供“恢复默认设置”按钮，一键把“原版翻译引擎”和“原版排版与渲染”的所有高级参数恢复为上述默认值；保留用户输入的目标语言、页码、术语表、翻译模型和 OCR 服务商。
- **仅保留原版 Typst 排版引擎**：删除自研 `rpr_fit`/`rpr` 引擎源码、运行时复制、依赖（`fontkit`、`mathjax-full`）与界面选项；排版引擎固定为原版 **Typst（稳定）**，不再回退到自研引擎。渲染主路径、字体统一、清理策略、字号/行距/DPI/编译并发等原版 Typst 参数仍可调整，并原样传给上游 `RenderStageSpec`。
- **测试**：更新 `smoke.mjs` 断言：非法/旧排版引擎值回退为 `typst`；缺省翻译模式为 `sci`、并发为 `50`；确认自研 `rendering-engine` 不再随包；真实翻译/Agent/精修/Word/OCR/并行任务/history 全部在 Typst 渲染器下通过。
## v2.3.0## v2.3.0 新增：内嵌 PP-OCRv6 离线兜底 + 原版云端 OCR 接入

- **离线内置模型**：随插件分发官方 PaddlePaddle PP-OCRv6 Medium/Small/Tiny 三档 det+rec ONNX 模型（12 个文件，约 168 MiB），默认使用内置 Medium，无需安装 STranslate、联网或配置 Token。权重未修改，来源/大小/SHA-256 见 `assets/ocr/models-manifest.json`，许可为 Apache-2.0（`assets/ocr/LICENSE-Apache-2.0.txt`、`THIRD_PARTY_NOTICES.md`）。
- **接入原版云端 OCR**：OCR 服务商目录读取自固定上游 `backend/config/ocr_providers.json`；云端执行直接复用 vendored 原版 Python 驱动及其产物归一化：MinerU（`mineru_provider`）、PaddleOCR 云端（`paddle_runner` / official_http，含模型别名如 `paddleocr-vl` → `PaddleOCR-VL-1.6`）、GLM-OCR（同步分片请求与重试），以及原版驱动的错误语义。插件只负责选择/配置与本机任务编排，不另写云端协议。
- **类似原版的 OCR 设置**：上传设置页新增“OCR 服务商 / 模型”下拉与“配置 OCR 云端服务”。可按服务商填写 API Token、模型版本、文档语言、公式/表格开关、Paddle 云端模型与 API 地址、传输方式；支持保存、保存并设为默认、设为默认、清除已保存 Token，以及直接使用原版环境变量 `RETAIN_MINERU_API_TOKEN` / `RETAIN_PADDLE_API_TOKEN` / `RETAIN_GLM_OCR_API_TOKEN`。每个任务可用默认服务或在“OCR 服务商 / 模型”中临时覆盖；任务运行时由原版 sidecar 驱动产出 normalized document 后继续原版翻译/精修/渲染/Word 流程。结果统计与历史记录保存所用服务商/模型名称。
- **Token 边界**：仅界面保存的 Token 存在本机 `runtime/ocr-providers.json`（尽力限制为仅当前用户可读写）；环境变量 Token 不落盘。Token 不写入任务元数据、历史、日志或 sidecar 计划文件，只通过子进程环境变量传给原版驱动；API 返回目录时永不回显 Token。清除当前默认服务的 Token 会自动回退内置 PP-OCRv6 离线兜底。
- **不包含自建本地配置管理**：不提供自定义 ONNX 目录/阈值/探针配置库；内置模型直接可用。
- **测试**：`npm test` 包含 `scripts/ocr-providers-smoke.mjs`（上游目录解析、Token/参数保存与重载、环境变量回退、Token 不出现在目录、Paddle 模型别名与非法选项校验、清除 Token 回退离线内置、JobManager 未配置 Token 前置报错）；`RETAINPDF_TEST_OCR=1 npm test` 还实测内置 PP-OCRv6 的强制 OCR 提取，`tasks-smoke` 验证多任务并行/历史未回归。云端真实账号调用未在自动测试中执行（需要用户自己的 MinerU/PaddleOCR/GLM Token，且可能产生费用）。
## v2.2.0 新增：多任务并行与历史任务中心

- **多任务并行**：默认最多同时运行 **16** 个 PDF 翻译任务（可通过 `RETAINPDF_MAX_PARALLEL_JOBS` 或配置 `maxParallelJobs` 调为 1–256），最多 **128** 个任务运行或排队（`RETAINPDF_MAX_PENDING_JOBS` 可调，上限 1024）；默认最多 4 个任务并行执行本地 OCR/版面提取（`RETAINPDF_EXTRACTION_WORKERS` 可调 1–32）。超过并发上限的任务进入 FIFO 队列，运行中任务完成/失败/取消后自动启动下一个；每个任务可单独取消、查看进度与切换。原版高级设置中的 `workers` 仍是单任务内部并发，与多任务并发独立。
- **任务中心与历史列表**：工作台标题栏新增“任务中心”按钮及运行中数量徽标；任务中心显示运行中/排队中/已完成/失败/已取消状态、进度条、模型、页码、队列位置、耗时与导出统计，可按“全部 / 进行中 / 已完成 / 未完成”筛选。点击任一任务即可切换到它当前的进度、错误详情、原文/译文对照结果，或返回新建任务。
- **持久化本地历史**：任务元数据与产物保存在插件本地 `runtime/history/<jobId>/`（`meta.json` 原子写入 + `input.pdf`、`translated.pdf`、`translated.docx`、`bilingual.md`），**关闭插件、重载插件或重启 DSH 后历史仍在**。默认保留最近 **50** 条、最长 **30 天**（`RETAINPDF_HISTORY_ROOT` / 配置 `historyDir`、`maxHistoryJobs`、`historyTtlHours` 可调），超过限制自动清理最旧已结束任务。历史任务的原文/译文页面预览按需重新渲染（不把大图写进历史元数据），可再次下载 PDF / Word / Markdown。
- **历史管理**：已完成/失败/取消的任务可逐条删除（需二次确认）或“清空已结束记录”（二次确认，不影响运行中和排队任务）。运行中的任务需先取消才能删除。断开/插件重载时尚未完成的任务会保留为明确的“已中断”失败历史，清理未完成的上游临时目录；不会误显示为成功，也不会有缺失产物下载链接。
- **稳定性与资源**：翻译/排版/Word 导出在独立 Python sidecar 中并行；本地 PDF.js/OCR/预览通过**单个持久化隔离 Node 子进程**串行执行（避免并发原生 canvas/ONNX worker 线程在 Host 内崩溃），所以多任务同时进入翻译/渲染阶段，而本地版面识别短暂排队；`docs`/下载/任务中心操作不阻塞 DSH 主线程。网关端口/任务目录按 job 隔离，取消只终止目标任务的 Python sidecar 与排队状态。
- **实测**：新增 `scripts/tasks-smoke.mjs`（纳入 `npm test`）：真实 JobManager + mock DSH 模型生成 PDF，验证峰值并行 2、第三个任务排队位置 1；3 个任务均完成并产出 PDF/Word/Markdown；释放 manager 后新 manager 从历史恢复 3 条完成任务，译文文本、下载文件和按需预览均可用；中断的运行中任务在卸载时记录为失败/中断；历史条数上限淘汰最旧目录；运行中拒绝删除（HTTP 409）、取消后可清空历史。连续 4 次压力运行均通过且进程正常退出。

## v2.1.0：尽可能移植原版能力

### 1. 原版排版引擎与渲染选项

- **排版引擎（v2.3.1 起）**：仅保留原版 **Typst** 排版引擎；已移除自研 `rpr_fit`/`rpr` 源码、运行时复制、界面选项及 `fontkit` / `mathjax-full` 依赖。思源宋体与原版 Typst 排版渲染参数仍随包提供。
- **随插件提供原版思源宋体**：`SourceHanSerifSC-Regular.otf`、`SourceHanSerifSC-Bold.otf`（OFL 1.1，未修改，取自固定上游 `resources/fonts`，SHA-256 与上游 README 一致）。rpr 引擎的原生字族为 `Source Han Serif SC`；Typst 回退也使用同一字族。
- **高级设置可调**：排版引擎 `Typst` / `rpr` / `typst`、渲染主路径 `auto/overlay/typst/typst_visual/dual`、正文字号倍率、行距倍率、字体统一 `role_min/off`、原文清理策略 `pikepdf_text_strip/typst_fill/bbox_text_strip/legacy/redact_restore_formulas`、PDF 图片压缩 DPI（`0` 关闭，支持 1–600）、Typst 编译并发。
- **原版 Word 导出**：翻译完成后调用原版 `retainpdf_pipeline` 的 `layout-docx` 导出器和 `retainpdf2doc`（VisualTeX 的 LaTeX → MathJax → MathML → OMML 管线、DrawingML 文本框、内嵌字体），工作台提供 **下载版式 Word**；导出失败不影响译文 PDF，只显示提醒。

### 2. 翻译引擎与高级策略

高级设置面板（“术语表与高级设置”）可选项，默认值尽量保持原版行为：

| 选项 | 可选值（默认加粗） | 说明 |
| --- | --- | --- |
| 翻译引擎 | **legacy** / agent | agent 走原版 `retainpdf_translation_agent_engine.agent_flow`：通读全文、统一标题/术语、逐页翻译并审校。 |
| 翻译模式 | **fast** / sci | sci 启用原版科研模式，含领域识别与科研规则适配。 |
| 译前准备 | **off** / artifacts_only / terms / terms+style / editorial | 原版 `preparation`：生成并冻结全书术语库与风格指南，按档位注入或做编辑部术语审定。 |
| 翻译精修 | **off** / review_only / review_and_fix / editorial | 原版渲染前精修：审校挑错、定点修复或编辑部多轮流程；报告写入 `artifacts/refine_report.v1.json`，结果页显示审校块数/发现数/修正数。 |
| 上下文注入 | **needed** / all / off | 原版 `context_mode`。 |
| 术语注入策略 | **matched** / all / off | 原版 `glossary_mode`。 |
| 翻译记忆 | **matched** / broad / off | 原版 `memory_mode`。 |
| 请求并发 / 每批块数 | **1** / 1–8 | 原版 `workers` / `batch_size`；DSH 网关支持并发回环请求，UI 限制到 8 以免压垮 DSH 路由。 |
| 目录与符号表 | **agent** / translate | 原版目录/符号 Agent 定译入口；见已知限制中的输入块前提。 |
| 表格处理 | **keep** / translate | 原版表格 Agent（正文完成后再翻表，复用正文术语记忆）；见已知限制。 |

- **回环网关兼容多种协议**：为 loopback 地址显式登记 OpenAI 协议；render 精修通过非敏感的环境占位凭据 `env:RETAINPDF_GATEWAY_TOKEN` 解析（值固定为 `dsh-local-gateway`，网关不校验且不保存真实 Key）。
- **精修/审校报告**：桥接读取原版报告并统计 reviewed/findings/fixed/requests/status/stopped_reason；审校未生成报告时结果里明确提醒，不静默失败。

### 3. 扩展术语表语法

每行一条，基础 `原文=译文`（原版 preferred、不区分大小写），可用 `|` 追加原版 `GlossaryEntry` 支持的字段：

```text
biodiversity=生物多样性
Climate=气候|note=全文统一译法
GPT=GPT|level=preserve|match=exact|note=保留模型名称
species=物种|level=canonical|context=ecology
\d+=数字|match=regex
```

- `level`: `preferred` / `canonical` / `preserve`
- `match`: `exact` / `case_insensitive` / `regex`
- `context=...`：适用语境；`note=...`：备注（原版 preferred 指引会带上 note）。

### 4. 端到端实测（v2.1.0）

- `npm run check`：通过。
- `npm test`：通过；自包含 mock DSH 模型覆盖：
  - 真实 PP-OCRv6/文本提取 worker；
  - legacy 翻译 + 默认原生 **Typst 实际生效**（非回退）且 `fit_report` 为 rpr 格式；
  - **Word 导出**生成 OOXML，`word/document.xml` 含中文译文；
  - **agent 翻译**实际调用原版通读员、逐页翻译 agent；
  - **review_only 精修**调用原版审校员并生成 completed 报告；
  - 扩展术语表（level/canonical/context/note）传入上游。
- `RETAINPDF_TEST_OCR=1 npm test`：通过，本地 PP-OCRv6 返回文本块。
- 真实 DSH + `workbuddy/deepseek-v4.1-flash`：
  - 论文 `[20]_Kinosian2020.pdf` 首页：legacy/fast、默认原生 `Typst`，25/25 块完成，约 1 分 41 秒；`pipeline_summary.render_engine.effective=Typst`，译文 PDF 可提取中文并渲染预览；rpr `fit_report` 标记 20 块缩小、1 块碰撞/溢出提醒。
  - 短验证文档：工作台选择 **Agent 翻译 + review_only 精修**，实际完成通读、4/4 块翻译与审校（`refine_report.status=completed, reviewed_item_count=4, requests=1`），生成译文 PDF、版式 Word 与双语 Markdown；结果页出现“版式 Word”按钮。
  - 修复了 Windows 下 Python sidecar 无法写入用户 Temp 的问题：任务目录固定在插件本地 `runtime/tmp`；同时为 Word 导出器显式配置思源宋体路径。

## 保留的 v2.0.0 核心能力

- **直接复用的原版翻译包**：`retainpdf-translation`、`retainpdf-translation-classic`；原版提示词、公式/代码保护、占位符校验、重试/修复、未翻译检测、术语偏好与质检。
- **直接复用的原版可选包**：`retainpdf-translation-agent`（Agent 翻译）、`retainpdf-table-agent`（表格）、`retainpdf-toc-agent`（目录/符号表），均来自同一固定提交并附 MIT 许可。
- **直接复用的原版渲染/导出**：`retainpdf-pipeline.render`（文档分析、源文字层清理、rpr/ Typst 排版、pikepdf 合并、字体嵌入）、`word` 导出器、`retainpdf2doc`。
- **本地 OCR**：PP-OCRv6 det + rec ONNX，支持自动/强制 OCR/仅文本层（v2.3.0 起三档模型随插件内嵌分发，并支持自定义模型配置）。
- **DSH 模型路由**：默认当前会话模型，可切换 DSH 已配置的其他对话模型；只经 `ctx.llm.stream` 转发。
- **对照工作台**：并排原文/译文、逐段文本、提醒、译文 PDF / 版式 Word / 双语 Markdown 下载；关闭工作台后任务继续；支持取消、队列、临时目录清理。
- **英文/中文界面**、术语表与高级设置、结果统计徽章（翻译引擎、精修统计、排版引擎）。

## 安装与运行时

插件要求 DSH `engines.dsh: ^0.3.0-rc.3`；当前在 DSH `0.3.0-rc.3`、Windows 11、Node.js 24 上验证。

1. `npm install` 安装固定 npm 依赖。
2. `postinstall` 执行 `scripts/setup-upstream.mjs --if-needed --optional`：
   - 用本机 [uv](https://docs.astral.sh/uv/) 创建 `runtime/venv`（Python 3.11）；
   - 安装固定 wheel：`PyMuPDF==1.26.5`、`pikepdf==10.13.0.post1`、`Pillow==10.4.0`、`requests==2.32.5`、`urllib3==2.5.0`、`lxml==6.2.1`、`packaging==26.4`、`typst==0.15.2`（默认清华 PyPI 镜像，`RETAINPDF_PIP_INDEX` 可覆盖）；
   - 生成 `runtime/bin/typst.cmd`（PyPI Typst 0.15.2 绑定到原版调用的 `compile/eval/query` CLI）；
   - 复制 `upstream/typst-cache/` 中预置的 `cmarker 0.1.10`、`mitex 0.2.7`；
   - （v2.3.1 起不再安装自研 rpr 引擎；仅准备原版 Typst 运行时与字体。）
3. Python `runtime/` 实测约 **151 MB**（文档估算 140–200 MB）；另打包思源宋体约 50 MB、retainpdf2doc 两个 bundle 约 6 MB。`runtime/` 不进 git/npm 包。

若自动安装未运行或失败，在插件目录执行：

```powershell
npm run setup:upstream
node scripts/setup-upstream.mjs --if-needed   # 只补齐 launcher/rpr 引擎
node scripts/setup-upstream.mjs --force       # 清空重建 venv
```

> `postinstall` 为 optional：没有 `uv`/网络时不会让 npm 安装整个失败，但任务开始前需先执行 `npm run setup:upstream`，否则工作台会提示运行时缺失。

## OCR 模型与服务配置

**离线默认**：插件内嵌 PP-OCRv6 三档模型于 `assets/ocr/`，v2.3.0 起无需手动准备；默认使用内置 Medium，可直接“自动/强制 OCR/仅文本层”处理扫描件。

**云端 OCR（原版驱动）**：工作台上传设置页 →“OCR 服务商 / 模型”→“配置 OCR 云端服务”，选择 MinerU、PaddleOCR 云端或 GLM-OCR 填写 Token 和所需参数，可“保存并设为默认”。已配置的服务会出现在上传页下拉中，默认可跟随全局设置，也可为单个任务临时选择。Token 自动读取原版环境变量（界面保存值优先），也可在界面填写后保存在本机 `runtime/ocr-providers.json`。云端 OCR 仅处理所选页面的子集，之后交给原版翻译/精修/渲染/Word；插件不上传页面给 DSH 或其他翻译模型，但所选云 OCR 服务商会收到该 PDF 页面（请自行确认其隐私条款）。服务商对应原版目录与文档链接见设置面板。
## 使用方法

1. 点击会话标题栏的 RetainPDF 图标打开工作台。
2. 拖入/选择 `.pdf`（≤120 MB）。
3. 设置：
   - **目标语言**：自动检测 / 简体中文（上游经典引擎固定简体中文）。
   - **翻译页码**：默认 `1-3`（不足自动全部）；支持 `2,5,8`、`2-4`、`all`；单任务最多 60 页。
   - **文字识别方式**：自动 / 强制 OCR / 仅文本层。
   - **OCR 服务商 / 模型**：默认离线内置 PP-OCRv6；配置 Token 后可为本次任务选择原版 MinerU / PaddleOCR 云端 / GLM-OCR。点击“配置 OCR 云端服务”填写 Token/模型版本/语言/公式与表格开关等，可保存、设为默认或清除本机 Token；修改默认只影响之后新建任务。
   - **翻译模型**：当前会话模型或 DSH 已配置的其他对话模型。
   - **术语表与高级设置**：术语表 + 上表列出的翻译/精修/排版参数。高级设置会显著改变耗时和模型调用次数；首次建议默认值。
4. 点击“开始翻译”。界面显示解析版面 → 翻译/Agent → 精修与排版/Word 导出进度；可关闭窗口后台继续。
5. 完成后并排对照、逐段查看、下载译文 PDF / 版式 Word / 双语 Markdown。结果页徽章显示实际使用的翻译引擎、精修统计与排版引擎。
6. **多任务**：上传并启动一个任务后，可直接再次打开工作台（或在运行页/标题栏点击“任务中心”）→“新建任务”继续上传另一个 PDF；任务会自动并行/排队。随时打开任务中心点击其他任务查看进度/结果；历史任务在插件重载、DSH 重启后仍可查看与下载。

![RetainPDF 结果页：原文与译文并排对照](docs/screenshot-2.png)

## 工作方式与数据边界

- `src/options.mjs` 对前端高级选项做白名单/范围校验；`src/jobs.mjs` 管理队列并在建任务时解析 OCR 服务商（仅冻结服务商 id 与参数，不保存 Token）；`src/ocr-providers.mjs` 读取上游服务商目录并管理本机选中的服务商/Token/参数；`src/ocr.mjs` 执行本地 PP-OCRv6 离线兜底；`src/upstream.mjs` 把翻译/渲染与 OCR 服务商选项写入 sidecar 计划并启动原版 Python；`upstream/bridge.py` 对云端任务直接调用 vendored 原版 OCR 驱动产出 normalized document，再接原版翻译/渲染/Word；`src/pipeline-worker.mjs` 负责本地 OCR/预览。
- `upstream/bridge.py` 只做适配：PDF 选页 → normalized document → 调原版翻译入口 → 映射译文 → 构造 `render.spec.json` → 调原版 render-only 工作流 → 调原版 Word 导出 → 合并未选页。
- 模型请求由原版引擎发往回环 `http://127.0.0.1:<随机端口>/v1/chat/completions`；`src/dsh-gateway.mjs` 交给 `ctx.llm.stream`。只发送原版实际构造的文本块/上下文/术语/审校或 Agent 提示；PDF 字节、页面图、OCR 模型不上传。插件不存凭据。
- 临时任务产物（含上游 manifest、checkpoint、fit/refine 报告、Word）位于 `runtime/tmp/<pid>-<随机>/<job>/`，按 TTL/插件卸载清理；已完成任务另有 `runtime/history/` 持久化副本（见 v2.2 说明）。云端 OCR 配置与用户输入的 Token 只保存在本机 `runtime/ocr-providers.json`（不写入历史、日志、计划文件、不通过 API 回显）；选择云 OCR 时仅向该服务商发送所选页 PDF。

## 已知限制 / 尚未移植的桌面能力

- **仅简体中文**：上游经典与 agent 提示词固定译入简体中文。
- **输入块适配仍是本地简化版**：OCR/文本层适配层目前只产生 `paragraph` / `heading` 块。因此 `tables=translate`、`toc=agent` 虽已接入原版包与阶段，普通 PDF 若未被标注为原版 `table` / `toc_entry` 结构，表格 Agent / 目录 Agent 不会被触发，表格图片也不会被结构化为可编辑格；这两个开关目前属于“已接线、实验性”，复杂表格/目录的完整上游结构识别尚未移植。
- **编辑部/精修验证范围**：UI 已暴露 `review_and_fix`、`editorial`、`preparation=editorial` 等全部原版档位并原样传入上游；自动测试与真实 DSH 实测覆盖了 `review_only`、agent 翻译、Typst、Word。更长、多轮编辑部流程未做大规模真实模型质量评估，耗时/token 消耗也更高；目前审校与翻译共用同一个 DSH 模型，没有单独选择 reviewer 模型的 UI。
- **高级渲染组合**：`Typst` 已实测原生生效；`dual` 等特殊 render_mode、`pdfCompressDpi>0` 的压缩效果、非默认字号/行距/清理策略仅完成参数接线与校验，未逐一做视觉回归。旋转页仍明确拒绝；CropBox 非零原点未旋转页已归一化。
- **未移植的桌面应用功能**：图书馆/书架/合集、跨设备同步与备份、独立术语库管理/导入导出、可编辑译文与修订历史 UI、多版本对比、渲染后 HTML/Markdown 阅读器与 AI 提问、HTML 导出、水印/压缩独立工具、Rust API/CLI、局域网分享等。v2.2 已提供本地任务历史中心，但不等同于桌面端带封面/元数据的图书馆或可编辑工作区。
- **表格/公式输入质量**：扫描质量决定本地 OCR；图片型复杂公式和复杂表格仍受适配层限制。Word 导出保留版式背景图与文本框，公式转原生 OMML 依赖上游 `retainpdf2doc`；若源 OCR 没有公式结构，则无法产生公式对象。
- **OCR 服务范围**：离线使用内嵌 PP-OCRv6；云端使用原版 MinerU / PaddleOCR 云端 / GLM-OCR 驱动，需要用户自己的有效 Token 与余额。未提供自建本地模型目录/阈值管理；原版 local_command（服务器运维命令）未在 UI 暴露。
- **依赖与许可**：运行时依赖 PyMuPDF（AGPL-3.0 / Artifex 商业双许可）；原版上游包 MIT；思源宋体 OFL 1.1；retainpdf2doc vendored VisualTeX 许可见 `THIRD_PARTY_NOTICES.md`。开发依赖 `esbuild`、`fflate`、`@xmldom/xmldom` 仅用于构建 Word bundle，不参与运行时。
- **模型响应**：网关单次模型调用总超时 240 秒；原版重试/修复仍会生效。Agent 模式通过 OpenAI 文本工具适配，模型需按提示返回 JSON/`@@ 块号` 文本；真实 DSH 模型已验证短文档，长文档可能更慢或触发截断重试。

## 与 RetainPDF 原版的关系

本插件是 DSH 的上游集成层，不是桌面端完整复刻。原版 `wxyhgk/retain-pdf` 的 Python 翻译、Agent、表格/目录、精修、渲染引擎、Word 导出被固定在 `vendor/retain-pdf/` 下直接运行；插件只提供 OCR/版面输入适配、DSH 模型网关、选项校验、任务 UI 与导出下载。云端 OCR 直接调用固定上游的 Python 驱动（MinerU / PaddleOCR / GLM-OCR）和 OCR 服务商目录，未在插件中重写云端协议；插件仅提供 DSH 设置界面、本机 Token 保存与任务编排。离线 PP-OCRv6 为已有本地 ONNX 适配。未移植的桌面壳/Rust API/数据库功能见上节。上游版权与许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## 开发与测试

```powershell
cd dsh-RetainPDF
npm install                               # 依赖 + postinstall 准备 runtime
npm run setup:upstream                    # 手动准备/检查原版运行时
npm run check                             # 语法检查（含 src/options.mjs）
npm test                                  # 单任务 smoke + 并行/历史 tasks-smoke + OCR 服务商配置 ocr-providers-smoke（mock DSH llm，无真实云端调用）
$env:RETAINPDF_TEST_OCR='1'; npm test     # 另用嵌入字体的生成页实测强制 OCR
```

`npm test` 会实际调用 vendored 原版 legacy + agent 翻译、review_only 精修、原版 Typst、Word 导出；`scripts/tasks-smoke.mjs` 用临时 `.tasks-smoke-*` 目录验证并行队列与持久化历史；`scripts/ocr-providers-smoke.mjs` 用临时 `.ocr-providers-smoke-*` 目录验证上游 OCR 服务商目录/参数/Token 隐私/回退与 JobManager 前置校验，不触碰用户真实配置与历史。测试结束自动清理。重新打包 Word bundle 可在 `vendor/retain-pdf/backend/packages/retainpdf2doc` 执行 `node scripts/build.mjs`（需 devDependencies）。

目录结构（v2.1 关键新增粗体说明）：

```text
index.js                     Host 路由/上传/预览/下载（PDF、Markdown、Word）
client.js                    标题栏入口、高级设置、进度、结果与下载
src/options.mjs              原版高级选项校验/默认值
src/jobs.mjs                 队列、进度、结果统计、Word 产物/下载
src/ocr-providers.mjs        原版 OCR 服务商目录、Token/参数本机保存与默认选择
scripts/tasks-smoke.mjs      并行调度与持久化历史自动测试
scripts/ocr-providers-smoke.mjs  原版 OCR 服务商配置/回退自动测试
vendor/retain-pdf/backend/config/ocr_providers.json  原版 OCR 服务商目录（vendored unmodified）
src/upstream.mjs             适配 normalized document、sidecar 环境/启动
src/dsh-gateway.mjs          回环 OpenAI-compatible 网关 → DSH llm
src/pipeline-worker.mjs      文本层/OCR/预览 worker
src/translator.mjs           DSH 模型目录过滤、双语 Markdown
upstream/bridge.py           原版翻译/精修/渲染/Word 桥接（含字体环境）
upstream/typst_shim.py       Typst Python 绑定 CLI shim
upstream/typst-cache/        cmarker / mitex 预置包
assets/fonts/source-han-serif/ 原版思源宋体 Regular/Bold + OFL
assets/ocr/                  内嵌 PP-OCRv6 det+rec 三档模型、权重清单与 Apache-2.0 许可
vendor/retain-pdf/           固定上游 Python/JS 源码、retainpdf2doc 及构建产物（自研 rpr 引擎已删除）
scripts/setup-upstream.mjs   安装 Python venv、Typst launcher
scripts/smoke.mjs            扩展自包含 smoke
docs/                        截图与详情图
```

环境变量：`RETAINPDF_OCR_PROVIDERS_FILE`（覆盖云端 OCR 设置文件位置，默认 `runtime/ocr-providers.json`）、`RETAIN_MINERU_API_TOKEN`、`RETAIN_PADDLE_API_TOKEN`、`RETAIN_GLM_OCR_API_TOKEN`（原版 OCR Token）、`RETAINPDF_OCR_DET_DIR`、`RETAINPDF_OCR_REC_DIR`（旧本地模型路径兼容）、`RETAINPDF_PIP_INDEX`、`RETAINPDF_NODE_BIN`（开发时指定 Node/Electron 可执行文件覆盖）；任务并发/历史：`RETAINPDF_MAX_PARALLEL_JOBS`（1–6，默认 2）、`RETAINPDF_MAX_PENDING_JOBS`（默认 8）、`RETAINPDF_HISTORY_ROOT`；路径覆盖 `RETAINPDF_UPSTREAM_ROOT`、`RETAINPDF_PYTHON`、`RETAINPDF_TYPST_BIN`、`RETAINPDF_TYPST_PACKAGE_CACHE` 仅供开发。

## English overview

dsh-RetainPDF adds a RetainPDF button to the DSH session header for layout-preserving PDF translation. Drop in a PDF, choose pages (first 3 by default, up to 60 per job, 120 MB max), recognition mode and a chat model already configured in DSH. Scanned pages use local PP-OCRv6. Translation, refinement and rendering execute in a pinned upstream RetainPDF sidecar (`f358e606`, MIT): legacy and Agent engines, fast/scientific modes, pre-translation term/style preparation, context/glossary/memory modes, review-only/review-and-fix/editorial refinement, and the optional translation/table/TOC agent packages. The native upstream `Typst` layout engine is the default renderer, with automatic Typst fallback; both use bundled Source Han Serif SC. The original `layout-docx`/`retainpdf2doc` pipeline exports a layout-preserving Word document alongside the translated PDF and bilingual Markdown. A loopback gateway forwards upstream OpenAI-compatible requests to DSH `ctx.llm.stream` without storing API keys. The Python 3.11 runtime (~150 MB) is provisioned with `uv` on install. v2.2 adds parallel task scheduling (default 2 concurrently, configurable 1–6; FIFO queue) and a persistent local Task Center: switch between running/queued/historical jobs, inspect live progress, reopen completed results with on-demand previews, and re-download PDF/Word/Markdown after plugin reload or DSH restart. History lives under `runtime/history`, defaults to 50 records / 30 days, and supports per-item delete and clear-finished with confirmation. v2.3 bundles official PaddlePaddle PP-OCRv6 Medium/Small/Tiny det+rec ONNX models (Apache-2.0, ~168 MiB) as the offline default and reuses the upstream MinerU, PaddleOCR cloud and GLM-OCR Python drivers for cloud OCR: configure API tokens/options in the UI or via upstream environment variables, choose a default provider or per-job override, with tokens kept out of job history/logs/plans. Known boundaries: output is Simplified Chinese; the local OCR/text-layer adapter currently emits paragraph/heading blocks only, so table/TOC agents are wired but experimental until richer upstream structure is emitted; local bundled OCR remains offline; cloud OCR needs the users own provider token; desktop-only library collections, sync, editable revisions/version comparison and reader chat are not ported.

## License

Plugin code: [MIT](LICENSE). Bundled upstream RetainPDF Python/JS packages and upstream Python/JS packages: MIT, Copyright RetainPDF contributors. Source Han Serif: SIL OFL 1.1 (`assets/fonts/source-han-serif/LICENSE-OFL-1.1.txt`). Noto Sans SC remains for OCR/legacy assets under its OFL. Other third-party licenses are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
