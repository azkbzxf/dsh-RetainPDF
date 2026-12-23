# dsh-RetainPDF

为 [DeepSeek Harness](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 开发的保留版式 PDF 文档翻译插件。扫描页在本地用 **PP-OCRv6** 识别，翻译与排版**直接运行固定版本的 [RetainPDF](https://github.com/wxyhgk/retain-pdf) 原版算法**，模型调用仍走 DSH 已配置的 `llm` 路由。

> **v2.0.0 架构变更**：v1.x 的独立 JS 翻译/排版核心已移除。当前插件在 `vendor/retain-pdf/` 内固定原版 `wxyhgk/retain-pdf@f358e606185c823505c5e00d33b9e2cdbba29d51`（MIT）的 `retainpdf-translation`、`retainpdf-translation-classic`、`retainpdf-pipeline`、`retainpdf-base`、`retainpdf-math` 源码，并通过插件自带的 Python 3.11 sidecar 执行原版翻译提示词、占位符保护/校验/修复和 Typst + pikepdf 排版写回。入口与图标沿用原版标识，经 MIT 许可使用，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

![RetainPDF 工作台：选择 PDF、目标语言与模型](docs/screenshot-1.png)

![RetainPDF 会话标题栏入口：与相邻工具图标同高同排的圆角图标按钮](docs/entry.png)

## 直接复用的原版算法

- **翻译引擎**：`retainpdf_translation` 与 `retainpdf_translation_classic`。提示词模板、术语/上下文策略、公式与代码保护、占位符检查、重试、乱码修复、未翻译检测、术语表偏好、质检与输出协议都由原版代码执行。
- **排版渲染**：`retainpdf_pipeline.render`。原版负责文档分析、源文字层清理、文本块布局适配（Typst fit-probe/缩小/溢出兜底）、Typst overlay 生成、pikepdf 合并及字体嵌入。
- **字体与 Typst 包**：使用随插件分发的 Noto Sans SC 字体作为 Typst 字体；原版所需的 `cmarker` / `mitex` Typst 包已随插件放在 `upstream/typst-cache/`。
- **仅适配层为插件代码**：`upstream/bridge.py` 把本地 PP-OCRv6 / PDF 文本层结果转换成上游 `normalized_document_v1`，调用原版入口并将译文映射回插件；`src/dsh-gateway.mjs` 提供回环 OpenAI-compatible 端点，把上游发出的请求转发给 DSH `ctx.llm.stream`。插件不包含自写翻译提示词、占位符校验、PDF 排版或字体子集写回逻辑。

## 功能

- **会话标题栏入口**：在 DSH 会话标题栏点击 RetainPDF 图标打开全屏工作台。
- **本地 OCR**：使用指定的 `PP-OCRv6_medium_det_onnx_infer` 检测模型，以及同目录缓存中的 `PP-OCRv6_medium_rec_onnx_infer` 识别模型；无需额外 OCR 服务。
- **复用 DSH 模型**：默认选中当前会话模型，也可切换到 DSH 已配置的其他对话模型；插件不保存、不读取 API Key，所有模型请求经 `ctx.llm` 转发。
- **原版翻译策略**：由原版 RetainPDF 构造提示词并保护公式/代码/引用，执行重试、修复、质检与提交；支持在高级设置中填写术语表（每行 `原文=译文`，以原版 preferred 术语条目注入）。
- **原版排版写回**：由原版 Typst/pikepdf 渲染器重建译文页面，尽力保留页面尺寸、图片、图表、分栏位置及未处理区域，输出可搜索、可复制的译文 PDF。
- **对照与导出**：并排查看原文与译文、逐段文本和提醒，下载译文 PDF 与双语 Markdown。
- **后台任务**：关闭工作台不打断已开始的任务；支持进度与取消；OCR/页面预览在独立 worker 线程中运行，翻译/排版在单独 Python sidecar 进程中运行。

## 安装与运行时

插件要求 DSH 满足 `engines.dsh: ^0.3.0-rc.3`；当前在 DSH `0.3.0-rc.3`、Windows 11、Node.js 24 上验证。

从 GitHub 或本地安装时，`postinstall` 会执行 `scripts/setup-upstream.mjs --if-needed`，自动准备原版运行所需的第三方 Python 运行时：

- 使用本机 `uv` 创建插件目录内 `runtime/venv`（Python **3.11**；若 `uv` 尚不存在，请先安装 [uv](https://docs.astral.sh/uv/)）。
- 安装固定版本的第三方轮子：`PyMuPDF==1.26.5`、`pikepdf==10.13.0.post1`、`Pillow==10.4.0`、`requests==2.32.5`、`urllib3==2.5.0`、`lxml==6.2.1`、`packaging==26.4`、`typst==0.15.2`。默认从清华 PyPI 镜像下载，可用 `RETAINPDF_PIP_INDEX` 覆盖镜像。
- 安装完成后生成 `runtime/bin/typst.cmd`，以 Typst Python 绑定实现原版渲染器调用的 `typst compile/eval/query` 子命令；Typst 编译与排版逻辑仍是 PyPI 发布的上游 Typst 0.15.2 编译器，**不是**插件自写排版。
- 运行时约占 **140–200 MB** 磁盘空间；`runtime/` 不进 git 与 npm 发布包，首次安装/升级时生成。

如果自动安装未运行或失败，在插件目录执行：

```powershell
npm run setup:upstream
```

仅更新运行时依赖可执行 `node scripts/setup-upstream.mjs --if-needed`；需要清空重装时执行 `node scripts/setup-upstream.mjs --force`。

## OCR 模型准备

插件**不打包** OCR 模型，运行时按以下顺序查找：

1. 插件配置 `ocrDetDir` / `ocrRecDir`；
2. 环境变量 `RETAINPDF_OCR_DET_DIR` / `RETAINPDF_OCR_REC_DIR`；
3. Windows 上 `%APPDATA%\STranslate\Cache\Plugins\STranslate.Plugin.Ocr.Paddle_*\Models\PP-OCRv6_medium_det_onnx_infer`，以及同级的 `PP-OCRv6_medium_rec_onnx_infer`。

每个模型目录需要包含 `inference.onnx`，识别模型目录还需要含 `character_dict` 的 `inference.yml`。例如本机使用的组合：

```text
C:\Users\24037\AppData\Roaming\STranslate\Cache\Plugins\STranslate.Plugin.Ocr.Paddle_c5914774d4854623ad11912676c7007b\Models\PP-OCRv6_medium_det_onnx_infer\
C:\Users\24037\AppData\Roaming\STranslate\Cache\Plugins\STranslate.Plugin.Ocr.Paddle_c5914774d4854623ad11912676c7007b\Models\PP-OCRv6_medium_rec_onnx_infer\
```

工作台顶部状态会显示 OCR 是否就绪；扫描页不可用但文本型 PDF 仍可选择“仅文本层”。

## 使用方法

1. 在任意会话标题栏点击 RetainPDF。
2. 拖入或选择一个 `.pdf` 文件（最大 **120 MB**）。
3. 设置：
   - **目标语言**：自动检测 / 简体中文。原版 `retainpdf-translation-classic` 当前固定输出简体中文。
   - **翻译页码**：默认 `1-3`，不足 3 页时自动取全部页；页码框旁有 **“前 3 页”** 与 **“整个文档”** 快捷按钮，也可手动填写 `2,5,8`、`2-4` 或 `all`。每个任务最多 **60 页**；超过时请分段翻译，例如 `1-60`、`61-120`。
   - **文字识别方式**：`自动` / `强制 OCR` / `仅文本层`。
   - **翻译模型**：默认当前会话模型，可切换为 DSH 已配置的其他对话模型。
   - **术语表与高级设置**：可选，每行一条 `原文=译文`，最多 8,000 字符，桥接为原版 preferred 术语条目参与注入。
4. 点击“开始翻译”。工作台显示解析版面 → 原版翻译 → 原版排版渲染阶段；关闭窗口后任务继续。最多同时运行 1 个任务，排队/运行中的任务合计最多 4 个。
5. 完成后查看原文/译文并排预览、逐段文本与提醒，下载译文 PDF 或双语 Markdown。

![RetainPDF 结果页：原文与译文并排对照](docs/screenshot-2.png)

## 工作方式与数据边界

- `src/jobs.mjs` 管理 DSH 内任务队列，`pipeline-worker.mjs` 负责 OCR 和预览渲染，`src/upstream.mjs` 为每次翻译启动一个独立的原版 Python sidecar 进程。
- 文本层页面由 pdf.js 提取行并按相邻字体/位置归为块；扫描页用 `@napi-rs/canvas` 渲染后运行本地 PP-OCRv6。OCR 行/块的本地适配分组只用于构造上游 `document.v1.json` 的输入块，不参与翻译决策或最终排版。
- 上游翻译引擎在 sidecar 内构造并向回环 `http://127.0.0.1:<随机端口>/v1/chat/completions` 发出模型请求；DSH 网关把同一请求交给 `ctx.llm.stream`，只把原版引擎实际发出的文本块（及文件名/上下文/术语）发送给所选模型。PDF 字节、页面图像和 OCR 模型不上传，插件不存储凭据。
- 选定页由 PyMuPDF 切片后作为原版渲染输入；原版输出译文页再与未选页面合成最终 PDF，保持整本页序与页面几何。未选页保持原文。
- 翻译/排版产物、原版 checkpoint、manifest、fit report 与日志位于插件本地任务临时目录 `runtime/tmp/<pid>-<随机>/<job>/upstream-job/`（避免 Windows 用户 Temp 目录对 Python sidecar 的写入限制），按既有清理策略删除。插件不会保存任务历史或把产物发给第三方服务。

## 已知限制

- **目标语言**：固定为原版普通翻译引擎默认的简体中文；原版请求对象未暴露其他目标语言。
- **运行时重量级**：需要 Python 3.11 第三方包及 Typst 运行时，安装阶段需联网下载约 140–200 MB；无网离线环境需预置 `runtime/venv`。
- **翻译模式**：当前桥接使用原版 `legacy` 引擎的 `fast` 模式、单并发/单批（`workers=1, batch_size=1`）以保持 DSH 流式路由稳定；原版可选的 agent/editorial/预处理/审校等高级模式及 Rust 桌面编排不在桥接范围内。
- **术语表**：每行 `原文=译文` 映射为原版 preferred 条目，匹配模式为不区分大小写；原版库支持的 JSON 术语级别/正则/上下文等高级字段未在 UI 暴露。
- **页面旋转**：仍拒绝 `/Rotate` 非 0 的页面，避免排版错位；CropBox 非零原点的未旋转页面已归一化处理。
- **OCR 与复杂版面**：扫描质量决定 OCR 结果；多栏/表格/脚注的输入块划分仍受本地 OCR/文本提取质量影响。原版渲染器会尽力保留版式，但不保证桌面端全部高级功能（图书馆、可编辑版本、术语库管理、整书 Agent 编排、PDF 压缩工具等）。
- **字体**：上游渲染要求指定字族，桥接将 `typst_font_family` 设为 `Noto Sans SC` 并传入插件内字体；未测试其他字族。
- **模型返回**：模型调用失败或超时时原版引擎负责重试/修复并最终报错；错误会在工作台显示。DSH 网关总超时为 240 秒。
- **任务有效期**：结果只保存在当前 DSH 进程内；重启或插件重新加载后需重新翻译。

## 与 RetainPDF 原版的关系

本插件是 DSH 的上游集成层，不是桌面端应用。算法与提示词来自固定版本的 RetainPDF（MIT，Copyright (c) 2026 RetainPDF contributors），原版项目另包含 Rust API/jobs、数据库、桌面壳与完整配置管理；本插件只携带翻译/渲染必需的 Python 包，并通过 DSH 自己的模型路由与本地 PP-OCRv6 完成集成。

## 开发与测试

```powershell
cd dsh-RetainPDF
npm install                               # postinstall 会准备 runtime/venv
npm run setup:upstream                    # 手动准备/检查原版运行时
npm run check                             # 语法检查
npm test                                  # 真实 worker OCR 提取 + 原版翻译/渲染（mock DSH llm，无网络）
$env:RETAINPDF_TEST_OCR='1'; npm test     # 额外实测本地 PP-OCRv6（需已装模型）
```

`npm test` 会实际调用 vendored 原版翻译引擎和原版 Typst/pikepdf 渲染器，验证生成的 PDF 文本包含模拟 DSH 模型返回的中文译文。测试临时目录位于插件根目录 `.smoke-*` 并在结束时删除。

目录结构：

```text
index.js                  Host 入口：路由、上传、下载、预览
client.js                 Client 入口：标题栏启动器与工作台
src/jobs.mjs              任务队列、进度、原版 sidecar 调用与结果统计
src/upstream.mjs          normalized document 适配、sidecar 启动与路径配置
src/dsh-gateway.mjs       DSH llm → 回环 OpenAI-compatible 网关
src/pipeline-worker.mjs   Worker：PDF 解析/OCR/预览渲染
src/pdfdoc.mjs            pdf.js 文本提取、页面渲染、OCR 调度
src/ocr.mjs               PP-OCRv6 ONNX 检测/识别与 CTC 解码
src/layout.mjs            OCR/文本层行与输入块预分组
src/translator.mjs        DSH 模型目录过滤与双语 Markdown 导出
upstream/bridge.py        调用原版翻译/渲染入口的桥接
upstream/typst_shim.py    Typst Python 绑定到 CLI 的兼容启动器
upstream/typst-cache/     预置 cmarker/mitex Typst 包
vendor/retain-pdf/        固定上游 MIT Python 源码与许可
scripts/setup-upstream.mjs 运行时安装脚本
scripts/smoke.mjs         自包含 smoke 测试
docs/                     插件详情页图片与市场截图
```

环境变量：`RETAINPDF_OCR_DET_DIR`、`RETAINPDF_OCR_REC_DIR` 覆盖 OCR 模型目录；`RETAINPDF_PIP_INDEX` 覆盖运行时镜像；`RETAINPDF_UPSTREAM_ROOT` / `RETAINPDF_PYTHON` / `RETAINPDF_TYPST_BIN` / `RETAINPDF_TYPST_PACKAGE_CACHE` 仅用于开发时覆盖运行时路径。

## English overview

dsh-RetainPDF adds a RetainPDF button to the DSH session header. Drop in a PDF, pick pages (first 3 by default, up to 60 per job, 120 MB max), recognition mode and a chat model already configured in DSH. Scanned pages are processed locally with PP-OCRv6; translation and layout rendering are executed by the pinned upstream RetainPDF Python pipeline (`retainpdf-translation`, `retainpdf-translation-classic`, `retainpdf-pipeline`). A loopback gateway forwards the upstream engine's OpenAI-compatible requests to DSH's `llm` service, so the original prompts, placeholder protection, validation/repair and Typst/pikepdf renderer are reused without storing API keys. The upstream engine currently targets Simplified Chinese. The Python 3.11 sidecar runtime is provisioned on install with `uv` (~140–200 MB) and can be refreshed with `npm run setup:upstream`.

## License

Plugin code: [MIT](LICENSE). Bundled upstream RetainPDF Python packages: MIT, Copyright (c) 2026 RetainPDF contributors. Third-party components, fonts, Typst packages and brand artwork are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Noto Sans SC is licensed under the SIL Open Font License 1.1 (`assets/OFL-NotoSansSC.txt`).
