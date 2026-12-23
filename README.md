# dsh-RetainPDF

为 [DeepSeek Harness](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 开发的 PDF 文档翻译插件：**尽量保留原页面版式**，扫描页在本地用 **PP-OCRv6** 识别，翻译直接复用 **DSH 里已配置好的模型**，再把译文写回原页面，并给出原文/译文并排对照。

> 本项目受 [RetainPDF](https://github.com/wxyhgk/retain-pdf) 的“保留版式文档翻译”理念启发，是面向 DSH 的独立插件实现，并非 RetainPDF 桌面应用的完整移植。入口与插件图标沿用 RetainPDF 原版的“折角文档 + R + 阅读线”文件标识，按 DSH 标题栏控件习惯做成圆角方形图标按钮；原标识经 MIT 许可使用，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

![RetainPDF 工作台：选择 PDF、目标语言与模型](docs/screenshot-1.png)

![RetainPDF 会话标题栏入口：与相邻工具图标同高同排的圆角图标按钮](docs/entry.png)

## 功能

- **会话标题栏入口**：在 DSH 会话标题栏点击 `RetainPDF` 打开全屏工作台。
- **本地 OCR**：使用指定的 `PP-OCRv6_medium_det_onnx_infer` 检测模型；自动查找同目录缓存中的 `PP-OCRv6_medium_rec_onnx_infer` 识别模型。无需 Python 或额外的 OCR 服务。
- **复用 DSH 模型**：默认选中当前会话正在使用的模型，也可切换到 DSH 中已配置的其他对话模型；插件不保存、不读取 API Key。
- **三种识别方式**：`自动`（有文本层直接读取，扫描页自动 OCR）、`强制 OCR`、`仅文本层`。
- **版式写回**：尽量保留页面尺寸、图片、图表、分栏位置和其它未处理区域；把译文嵌入原页面排版中，生成可搜索、可复制的译文 PDF。
- **公式与代码保护**：行内公式（`$...$`、`\(...\)`）、独立公式（`$$...$$`、`\[...\]`、`equation`/`align` 等 LaTeX 环境）、裸 LaTeX 命令（如 `\alpha`、`\frac{x}{y}`）、行内/围栏代码、URL、DOI、邮箱和方括号引用会先替换为受校验的占位符，模型不得翻译、改写或重排；明显属于代码或公式块的文本保留原文，不送去翻译。
- **学术翻译策略**：提示模型忠实、自然地翻译学术文本，保持专业术语、变量、基因/蛋白名、化学式、单位、数字与引用语义，不添加解释或补写缺失内容；可在高级设置中提供术语表统一译名。
- **对照与导出**：完成后可并排查看原文与译文、逐页/逐段核对，并下载译文 PDF 与双语 Markdown。
- **后台任务**：关闭工作台不打断已开始的任务；支持进度显示与取消；OCR 与 PDF 处理在独立工作线程中执行，不阻塞 DSH 界面。

## 安装

要求运行中的 DSH 版本满足 `engines.dsh: ^0.3.0-rc.3`（当前在 DSH `0.3.0-rc.3`、Windows 11、Node.js 24 上验证）。

从 GitHub 安装到指定 profile：

```powershell
dsh plugin --profile desktop add github:azkbzxf/dsh-RetainPDF
```

也可以在 DSH 的插件管理器中添加 `azkbzxf/dsh-RetainPDF`，或从 Release 下载预构建包后安装。首次安装会拉取 `onnxruntime-node`、`@napi-rs/canvas` 等依赖；若本机是全新环境，请确保 DSH 能正常执行依赖安装。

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

工作台顶部的状态标签会显示 OCR 是否就绪；扫描页不可用但文本层 PDF 仍可选择“仅文本层”。

## 使用方法

1. 在任意会话的标题栏点击 `RetainPDF`。
2. 拖入或选择一个 `.pdf` 文件（最大 **120 MB**）。
3. 设置：
   - **目标语言**：自动检测，或指定简体中文、繁體中文、English、日本語、한국어、Deutsch、Français、Español、Русский、Português。
   - **翻译页码**：默认 `1-3`，不足 3 页时自动取全部页；页码框旁有 **“前 3 页”** 与 **“整个文档”** 两个快捷按钮，点击“整个文档”即可一键选择全部页码（即 `all`，无需手动输入）。也可手动填写 `2,5,8`、`2-4` 或 `all`。每个任务最多 **60 页**；超过时请分段翻译，如 `1-60`、`61-120`。
   - **文字识别方式**：`自动` / `强制 OCR` / `仅文本层`。
   - **翻译模型**：默认当前会话模型，可切换为 DSH 已配置的其他对话模型。
   - **术语表与高级设置**：可选，每行一条 `原文=译文`，最多 8,000 字符，会随翻译请求一起发送给所选模型。
4. 点击“开始翻译”。工作台显示解析版面 → 模型翻译 → 写回 PDF 三个阶段；关闭窗口后任务继续，重新打开可查看进度。最多同时运行 1 个任务，排队/运行中的任务合计最多 4 个。
5. 完成后在结果页查看并排对照、逐段文本、提醒信息，下载译文 PDF 或双语 Markdown。点击“新建任务”可重新上传。

![RetainPDF 结果页：原文与译文并排对照](docs/screenshot-2.png)

## 工作方式与数据边界

- 每个任务启动一个独立工作线程，负责 PDF 解析、页面渲染、ONNX OCR 与 PDF 回写；Host 主线程只做路由、进度与模型调用编排。
- 文本型页面通过 PDF 文本层提取行与段落；扫描页先用 `@napi-rs/canvas` 渲染为图像，再运行 PP-OCRv6 检测与识别。
- 只把待翻译的**文本块**（以及文件名、页码、目标语言、术语表）通过 DSH 的 `llm` 服务发送给所选模型；PDF 原始字节、页面图像和 OCR 模型都不会上传。API 凭据由 DSH 管理，插件不存储凭据。
- 翻译请求使用 JSON 批量返回，每一块有独立 id；公式（`$...$`、`\(...\)`）、行内代码、URL、DOI、邮箱和方括号引用会被占位符保护，模型若遗漏、重复或重排占位符，会单独重试一次；仍失败则保留原文并记录提醒。
- 译文使用随插件分发的 **Noto Sans SC** 字体子集嵌入 PDF，`pdf-lib` 写回原页面。
- 临时文件保存在系统临时目录的独立进程目录 `dsh-retainpdf/<pid>-<随机>/` 下：任务被淘汰、完成后超过 30 分钟（在下一次创建任务时清理）、插件禁用/卸载，或下次启动超过 24 小时的历史目录会被清理。插件不会长期保存任务历史。

## 已知限制

- **页面旋转**：当前会明确拒绝 `/Rotate` 非 0 的页面，避免把译文画错位置；请先用 PDF 工具把页面旋转规范化后再翻译。裁剪框原点非 `(0,0)`（但未旋转）的页面已做坐标归一化，可正常回填。
- **复杂版面**：分栏、标题、段落的识别是启发式规则；表格、跨页续接、图内文字、竖排/旋转文字无法保证正确翻译或原位还原。可提取为文本的行内公式会被占位保护并随译文写回，但本插件不重建 MathType/LaTeX 排版引擎，扫描件或图片型公式、多行推导和公式编号无法保证识别或原位还原。
- **白底遮盖**：写回时用白色矩形覆盖源文字行，穿过文字区域的表格线、底纹、下划线或图片局部可能被遮盖；页面其它区域保持不变。
- **重叠文本框**：若文本抽取得到的多个块彼此重叠（例如双栏排版的页眉小字或叠加水印），为避免译文跨栏覆盖相邻区域，写回时会保留这些块的原样并在进度结果中给出提醒；对应译文仍可在逐段对照和双语 Markdown 中查看。
- **字体覆盖**：译文使用随插件分发的 Noto Sans SC；模型若输出该字体不支持的修饰字母，会先归一化为等价的普通字符（如 `ᵃ` → `a`），仍无法显示的符号以 `?` 代替。
- **超长译文**：优先缩小字号（最低约为原字号的 58%）；仍放不下时会截断并加省略号，同时给出提醒，不会覆盖下一文本块。
- **扫描识别质量**：取决于扫描清晰度、页面语言与 PP-OCRv6 识别模型词典；手写体、低质量扫描和特殊符号可能识别错误。
- **模型返回**：模型可能调用失败、被限流、超时或返回不合法的批量结果；单块失败会保留原文并提醒，整体失败会在界面显示原因。默认每次模型调用空闲超时 90 秒、总超时 180 秒，瞬态错误最多重试 3 次。
- **任务有效期**：任务结果只保存在当前 DSH 进程内；重启或插件重新加载后，旧任务及临时文件不可用，需要重新翻译。
- 插件只提供 DSH 内的工作台与当前任务结果，不包含 RetainPDF 原版的图书馆管理、可编辑版本、术语库管理等桌面端功能。

## 与 RetainPDF 原版的关系

RetainPDF 原版 README 强调扫描件翻译、行内公式强保留、代码不误翻、表格控制、术语与规则配置、双语/Markdown 对照以及桌面端图书馆和 Agent 全书翻译。本插件在 DSH 内实现其中的核心翻译管线：本地 PP-OCRv6 扫描识别、DSH 模型复用、受保护公式/代码/引用、术语表、原页写回、逐段对照和双语 Markdown；并额外提供工作线程隔离与 DSH 内任务队列。桌面端图书馆、可编辑译文、一键重排、译文版本对比、整书 Agent 编排和独立 OCR 语言包管理不属于本插件的实现范围，详见下方“已知限制”。

## 开发与测试

```powershell
cd dsh-RetainPDF
npm install                 # 已有 node_modules 可跳过
npm run check               # 所有运行时脚本语法检查
npm test                    # 自包含 smoke：清单、文档、占位符、模型过滤、真实 worker PDF 流程
$env:RETAINPDF_TEST_OCR='1'; npm test   # 额外实测本地 PP-OCRv6（需已安装模型）
```

测试不访问网络、不使用模型 API Key、不会上传文件；生成的临时 PDF 在测试结束时删除。

目录结构：

```text
index.js                 Host 入口：循环访问路由、健康检查、上传、下载、预览
client.js                Client 入口：标题栏启动器与全屏工作台（无构建步骤）
src/jobs.mjs             任务队列、工作线程 RPC、翻译编排、统计与清理
src/pipeline-worker.mjs  Worker：PDF 解析/渲染、OCR、字体嵌入与写回
src/worker-client.mjs    Worker RPC 客户端
src/pdfdoc.mjs           pdf.js 文本提取、页面渲染、OCR 调度
src/ocr.mjs              PP-OCRv6 ONNX 检测/识别与 CTC 解码
src/layout.mjs           行/段落/分栏、占位符保护
src/translator.mjs       DSH llm 模型目录、分批翻译、重试、双语 Markdown
src/pdfout.mjs           pdf-lib 文字覆盖/换行/字体嵌入与溢出处理
src/fontkit-adapter.mjs  现代 fontkit 子集化与 pdf-lib 的兼容桥
scripts/smoke.mjs        自包含 smoke 测试
docs/                    插件详情页图片与市场截图
```

环境变量：`RETAINPDF_OCR_DET_DIR`、`RETAINPDF_OCR_REC_DIR` 可覆盖 OCR 模型目录；`RETAINPDF_TEST_OCR=1` 仅用于开发测试。

## English overview

dsh-RetainPDF adds a `RetainPDF` button to the DSH session header. Drop in a PDF, pick the target language, pages (first 3 by default, up to 60 per job, 120 MB max), recognition mode and one of the chat models already configured in DSH. Scanned pages are processed locally with PP-OCRv6, text blocks are translated through DSH's `llm` service, and the translation is drawn back into the original page geometry with an embedded Noto Sans SC subset. Results include side-by-side page previews, paragraph pairs, a translated PDF and bilingual Markdown.

Only text blocks (plus file name, page number, target language and optional glossary) are sent to the chosen model. API credentials stay inside DSH. PDF parsing, rasterisation, OCR and PDF rebuilding run in a dedicated worker thread so the DSH window stays responsive. Temporary files are isolated per process and removed on job expiry or plugin unload.

Known limits: pages with non-zero `/Rotate` are rejected rather than misrendered (shifted CropBox origins are handled); complex tables, rotated text, formulas and cross-page layouts are not guaranteed; white patches over source glyph rows can cover table rules or shading; OCR depends on the installed PP-OCRv6 models and scan quality; job results live only in the running DSH process.

## License

[MIT](LICENSE). Third-party components, fonts and the RetainPDF-derived brand artwork are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Noto Sans SC is distributed under the SIL Open Font License 1.1 (see `assets/OFL-NotoSansSC.txt`).
