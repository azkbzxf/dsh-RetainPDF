/**
 * dsh-RetainPDF — Client half.
 *
 * A compact "RetainPDF" launcher in the session header opens a frame-wide
 * translation workspace: drop a PDF, choose a target language and one of the
 * models already configured in DSH, follow live progress, then compare the
 * source and translated pages side by side and download the results.
 */
window.__ModuleLoader__.load({
  id: 'dsh-retainpdf',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useRef, useCallback, useReducer, useMemo } = React;

    const NS = 'retainpdf';
    const API = '/plugins/dsh-retainpdf';
    const LAUNCHER_SLOT = 'conversation.session.header.utilities';
    const OVERLAY_SLOT = 'shell.overlay';

    // --------------------------------------------------------------- locale --
    const dictionaries = {
      zh: {
        'brand.tag': '文档翻译 · 保留版式',
        'launcher.title': '用 RetainPDF 翻译 PDF，保留原始版面',
        'launcher.aria': '打开 RetainPDF 文档翻译',
        'status.ocrReady': 'PP-OCRv6 本地 OCR 就绪',
        'status.ocrMissing': 'OCR 模型未就绪',
        'status.modelsReady': '{count} 个可用模型',
        'status.connecting': '正在读取 DSH 配置…',
        'hero.eyebrow': 'RETAIN THE PAGE · TRANSLATE THE MEANING',
        'hero.title': '保留版式，读懂每一页',
        'hero.subtitle': '把论文、报告和扫描件译成你的语言。尽量保留图表、公式、引用和页面结构，只把文字换成译文。',
        'hero.featLayout': '原版式写回',
        'hero.featOcr': '扫描件 OCR',
        'hero.featModel': '复用 DSH 模型',
        'setup.dropTitle': '拖入 PDF，或点击选择文件',
        'setup.dropHint': '也可以把文件拖到这张卡片上',
        'setup.dropLimit': 'PDF · 最大 120 MB · 每个任务最多 60 页',
        'setup.selected': '已选择文档',
        'setup.replace': '更换',
        'setup.remove': '移除',
        'label.language': '目标语言',
        'target.auto': '自动检测',
        'label.pages': '翻译页码',
        'label.mode': '文字识别方式',
        'label.model': '翻译模型',
        'label.glossary': '术语表与高级设置',
        'pages.placeholder': '如 1-3、2,5,8 或 all',
        'pages.hint': '默认翻译前 3 页（不足 3 页时翻译全部）；点击“整个文档”可一键选择全部页码（单任务最多 60 页），也可手动填 2,5,8 或 all。',
        'pages.presets': '快捷选择翻译页码',
        'pages.first': '前 3 页',
        'pages.whole': '整个文档',
        'pages.wholeTitle': '一键选择整个文档（单任务最多 60 页）',
        'mode.auto': '自动',
        'mode.autoHint': '有文本层直接读取；扫描页自动 OCR',
        'mode.force': '强制 OCR',
        'mode.forceHint': '忽略文本层，将每页渲染后识别（更慢）',
        'mode.off': '仅文本层',
        'mode.offHint': '不运行 OCR；适合纯电子版 PDF',
        'glossary.placeholder': '每行一条，如：\nbiodiversity=生物多样性\nclimate change=气候变化',
        'glossary.hint': '术语表会随翻译请求注入。基础写法“原文=译文”；可追加 |level=preferred/canonical/preserve、|match=exact/case_insensitive/regex、|context=适用语境、|note=备注。',
        'adv.translationTitle': '原版翻译引擎',
        'adv.engine': '翻译引擎',
        'adv.engine.legacy': 'Legacy（逐块/批量翻译）',
        'adv.engine.agent': 'Agent（通读上下文、审校、重写）',
        'adv.toc': '目录与符号表',
        'adv.toc.agent': '目录/符号表 Agent 定译',
        'adv.toc.translate': '随正文普通翻译',
        'adv.tables': '表格处理',
        'adv.tables.keep': '保留原表格',
        'adv.tables.translate': '翻译表格（Agent，实验）',
        'adv.mode': '翻译模式',
        'adv.mode.fast': '快速',
        'adv.mode.sci': '科研增强（领域识别）',
        'adv.preparation': '译前准备',
        'adv.prep.off': '关闭',
        'adv.prep.artifacts_only': '仅生成术语库与风格指南',
        'adv.prep.terms': '生成并注入术语库',
        'adv.prep.terms+style': '术语库 + 风格指南注入',
        'adv.prep.editorial': '编辑部术语预审',
        'adv.contextMode': '上下文注入',
        'adv.context.needed': '按需',
        'adv.context.all': '全部',
        'adv.context.off': '关闭',
        'adv.glossaryMode': '术语注入策略',
        'adv.glossary.matched': '仅命中条目',
        'adv.glossary.all': '全部条目',
        'adv.glossary.off': '关闭',
        'adv.memoryMode': '翻译记忆',
        'adv.memory.matched': '匹配记忆',
        'adv.memory.broad': '广泛召回',
        'adv.memory.off': '关闭',
        'adv.refine': '翻译精修',
        'adv.refine.off': '关闭',
        'adv.refine.review_only': '只挑错（审校报告）',
        'adv.refine.review_and_fix': '挑错并定点修改',
        'adv.refine.editorial': '编辑部模式（审校/主编/复核）',
        'adv.workers': '请求并发',
        'adv.batchSize': '每批文本块',
        'adv.renderTitle': '原版排版与渲染',
        'adv.renderEngine': '排版引擎',
        'adv.renderEngine.typst': 'Typst（稳定）',
        'adv.renderEngine.rpr_fit': '原版 rpr_fit（自研测量排版）',
        'adv.renderEngine.rpr': '原版 rpr（保留规则）',
        'adv.renderMode': '渲染主路径',
        'adv.renderMode.auto': '自动选择',
        'adv.renderMode.overlay': 'overlay',
        'adv.renderMode.typst': 'typst',
        'adv.renderMode.typst_visual': 'typst_visual',
        'adv.renderMode.dual': 'dual',
        'adv.fontScale': '正文字号倍率',
        'adv.lineHeight': '正文行距倍率',
        'adv.fontUnify': '字体统一',
        'adv.fontUnify.role_min': '按角色统一',
        'adv.fontUnify.off': '关闭',
        'adv.cleanup': '原文清理策略',
        'adv.compressDpi': 'PDF 图片压缩 DPI',
        'adv.compileWorkers': '排版编译并发',
        'adv.resetTitle': '高级设置',
        'adv.reset': '恢复默认设置',
        'adv.resetHint': '一键恢复原版默认高级参数（不影响术语表、翻译模型、OCR 服务商和页码）',
        'adv.fieldHint': '默认值对齐原版：科研增强模式、请求并发 50、每批 8 块、排版编译并发 8、正文字号 0.95 / 行距 1.08、自动渲染、仅原版 Typst 排版引擎。科研增强、译前准备、精修和编辑部模式会额外调用所选 DSH 模型；文本块较多时请控制并发与页数。',
        'model.autoNote': '默认选中当前会话使用的模型，可在下拉框中切换为 DSH 里已配置的其他模型。',
        'model.none': 'DSH 中没有发现可用模型。请先在设置中配置模型，再回到这里。',
        'model.loadFailed': '读取模型列表失败：{msg}',
        'model.refresh': '刷新模型',
        'model.current': '当前会话模型',
        'model.unlisted': '当前',
        'btn.start': '开始翻译',
        'btn.starting': '正在上传 PDF…',
        'btn.cancel': '取消任务',
        'btn.cancelling': '正在取消…',
        'btn.newTask': '新建任务',
        'btn.retry': '修改设置后重试',
        'btn.close': '关闭',
        'btn.downloadPdf': '下载译文 PDF',
        'btn.downloadWord': '版式 Word',
        'btn.downloadMd': '双语 Markdown',
        'btn.back': '返回设置',
        'hint.local': '本地 OCR 与回写排版 · 仅文本块发送给 DSH 已配置的模型 · 无需额外 API Key',
        'err.nofile': '请先选择一个 PDF 文件。',
        'err.nopages': '请填写要翻译的页码。',
        'err.pdfOnly': '这里只支持 .pdf 文件。',
        'err.tooLarge': '文件超过 120 MB，请压缩或拆分后再试。',
        'err.nomodel': '没有可用模型，请先在 DSH 设置中配置模型。',
        'err.upload': '上传或创建任务失败：{msg}',
        'err.poll': '读取任务进度失败：{msg}',
        'err.cancel': '取消任务失败：{msg}',
        'err.expired': '任务已过期或不存在，请重新开始。',
        'steps.extract': '解析版面',
        'steps.translate': '模型翻译',
        'steps.render': '写回 PDF',
        'steps.extractDetail': '识别文本层、扫描页与段落结构',
        'steps.translateDetail': '只发送文本块，保留公式与引用',
        'steps.renderDetail': '嵌入中文字体，尽量把译文描回原位置',
        'progress.title': '正在翻译文档',
        'progress.extracting': '正在读懂页面布局…',
        'progress.translating': '正在逐段翻译…',
        'progress.rendering': '正在生成译文 PDF…',
        'progress.queued': '任务排队中…',
        'progress.done': '完成',
        'progress.cancelled': '已取消',
        'progress.page': '当前第 {page} 页',
        'progress.pages': '已选 {count} 页',
        'progress.blocks': '文本块 {done} / {total}',
        'progress.model': '模型',
        'progress.target': '译为',
        'progress.closeHint': '可以关闭窗口，任务会在后台继续；再次打开可查看结果。',
        'error.title': '这次没有翻译完成',
        'cancel.title': '任务已取消',
        'cancel.message': '没有生成译文文件。你可以调整设置后重新开始。',
        'result.title': '译文已生成',
        'result.subtitle': '页面尺寸、图片与图表尽量保持原样；译文由 DSH 已配置的模型生成，请对照原文核对。',
        'result.pagesStat': '{pages} 页',
        'result.blocksStat': '已翻译 {blocks} 块',
        'result.timeStat': '耗时 {time}',
        'result.ocrBadge': 'OCR',
        'result.ocrPages': '其中 {pages} 页使用了本地 OCR',
        'result.tokensStat': '消耗 {total} tokens（输入 {input} / 输出 {output}）',
        'result.tokensStatShort': '{total} tokens',
        'result.tokensTitle': '输入 {input} · 输出 {output} · 缓存读 {cacheRead} · 缓存写 {cacheWrite} · 推理 {reasoning} · 模型请求 {requests} 次',
        'result.engineAgent': '原版 Agent 翻译',
        'result.engineLegacy': '原版 Legacy 翻译',
        'result.refineInfo': '精修 · 审校 {reviewed} 块 · 发现 {findings} · 修正 {applied}',
        'result.refineMissing': '已请求精修（{mode}），报告未生成',
        'result.renderInfo': '排版 {engine}',
        'tasks.open': '任务中心与历史',
        'tasks.title': '任务中心',
        'tasks.eyebrow': '并行处理 · 本地历史',
        'tasks.subtitle': '同时运行多个 PDF 任务，等待队列自动接续。所有任务都保存在本机历史中，随时切换查看进度、结果与下载。',
        'tasks.setupSummary': '进行中 {active} · 任务共 {total}',
        'tasks.viewAll': '查看任务中心',
        'tasks.refresh': '刷新',
        'tasks.clear': '清空已结束记录',
        'tasks.runningNow': '运行中 · 并发上限 {max}',
        'tasks.queuedNow': '排队中',
        'tasks.doneNow': '已完成',
        'tasks.capacityNote': '最多同时运行 {max} 个任务 · 最多 {queueMax} 个任务运行或排队',
        'tasks.filter.all': '全部',
        'tasks.filter.active': '进行中',
        'tasks.filter.done': '已完成',
        'tasks.filter.failed': '未完成',
        'tasks.loadFailed': '无法读取该任务，请刷新任务列表后重试。',
        'tasks.refreshFailed': '任务列表刷新失败：{msg}',
        'tasks.clearConfirmTitle': '清空已结束的历史任务？',
        'tasks.clearConfirmBody': '将删除 {count} 条已完成、失败或已取消的任务记录及其本地译文产物；运行中和排队中的任务不受影响。此操作不可撤销。',
        'tasks.keep': '保留',
        'tasks.clearConfirm': '确认清空',
        'tasks.clearing': '清空中…',
        'tasks.status.queued': '排队中',
        'tasks.status.extracting': '解析版面',
        'tasks.status.translating': '翻译中',
        'tasks.status.rendering': '精修与排版',
        'tasks.status.done': '已完成',
        'tasks.status.error': '失败',
        'tasks.status.cancelled': '已取消',
        'tasks.emptyTitle': '还没有任务记录',
        'tasks.emptyBody': '上传一个 PDF 开始翻译。任务会并行调度，完成后可在这里回看历史结果并再次下载。',
        'tasks.emptyFilterTitle': '这个分类下暂无任务',
        'tasks.emptyFilterBody': '切换到“全部”查看其他状态的任务。',
        'tasks.emptyAction': '开始第一个任务',
        'tasks.pages': '页码 {pages}',
        'tasks.viewProgress': '查看进度',
        'tasks.viewResult': '查看结果',
        'tasks.viewDetail': '查看详情',
        'tasks.delete': '删除历史任务',
        'tasks.queuePosition': '当前排在第 {pos} 位；有任务结束或取消后会自动开始。',
        'tasks.deleteConfirmTitle': '删除历史任务？',
        'tasks.deleteConfirm': '确认删除“{name}”及其本地产物',
        'tasks.retention': '历史仅保存在本机：保留最近 {limit} 条、最多 {days} 天。可删除单条，或一键清空已结束记录；卸载插件不会删除历史。',
        'tasks.otherActive': '另有 {count} 个并行任务',
        'tasks.activeCount': '{count} 个运行中或排队',
        'tasks.sourceTool': '模型工具调用',
        'ocr.providerLabel': 'OCR 服务商 / 模型',
        'ocr.openSettings': '配置 OCR 云端服务',
        'ocr.closeSettings': '收起设置',
        'ocr.followDefault': '跟随默认设置 · {name}',
        'ocr.cloudTag': '云端 · 原版驱动',
        'ocr.modeOffHint': '仅文本层模式不使用 OCR 服务；自动/强制模式会按所选服务处理。',
        'ocr.providerHint': '默认使用离线内置 PP-OCRv6；配置 Token 后可为当前任务选择原版 MinerU、PaddleOCR 云端或 GLM-OCR 驱动。',
        'ocr.loadFailed': 'OCR 服务配置加载失败：{msg}',
        'ocr.title': 'OCR 云端服务设置（原版驱动）',
        'ocr.subtitle': '直接复用原版 RetainPDF 的 MinerU / PaddleOCR / GLM-OCR 驱动和协议。API Token 只保存在本机配置文件中，不写入任务历史或日志。',
        'ocr.refresh': '刷新',
        'ocr.defaultBadge': '当前默认',
        'ocr.builtinDesc': '插件内嵌 PP-OCRv6，离线可用，无需 API Token',
        'ocr.ready': '已配置，可用',
        'ocr.notConfigured': '尚未配置 Token',
        'ocr.docs': '获取 Token / 文档',
        'ocr.setDefault': '设为默认',
        'ocr.activated': '已设为默认 OCR 服务，新任务生效。',
        'ocr.configure': '配置',
        'ocr.cancel': '取消',
        'ocr.tokenLabel': 'API Token',
        'ocr.tokenFromEnv': '已由环境变量 {env} 提供；输入新 Token 可覆盖',
        'ocr.tokenSavedHint': '已在本机保存；留空则保持当前 Token，输入新值可替换',
        'ocr.clearToken': '清除已保存 Token',
        'ocr.tokenCleared': '已清除本机保存的 Token',
        'ocr.save': '保存参数',
        'ocr.saved': '已保存该服务配置',
        'ocr.saveDefault': '保存并设为默认',
        'ocr.savedActivated': '已保存 Token/参数并设为默认，新任务生效。',
        'ocr.tokenLocalNote': 'Token 仅存于本机 runtime/ocr-providers.json',
        'ocr.foot': '内置 PP-OCRv6 始终作为离线兜底保留；云端服务由原版 Python/HTTP 驱动执行，失败时任务会明确报错，不会静默改发到其他服务。环境变量：RETAIN_MINERU_API_TOKEN、RETAIN_PADDLE_API_TOKEN、RETAIN_GLM_OCR_API_TOKEN。',
        'ocr.opt.mineru.model_version': '模型版本（如 vlm / pipeline）',
        'ocr.opt.mineru.language': '文档语言（如 ch / en）',
        'ocr.opt.mineru.disable_formula': '关闭公式识别',
        'ocr.opt.mineru.disable_table': '关闭表格识别',
        'ocr.opt.paddle.transport': '传输方式',
        'ocr.opt.paddle.paddle_api_url': '自定义 Paddle API 地址（留空用官方地址）',
        'ocr.opt.paddle.paddle_model': 'PaddleOCR 云端模型',
        'result.warnings': '{count} 条提醒',
        'result.warningHint': '部分内容可能未被模型正确翻译、页面没有检测到文本，或译文过长被截断；未翻译的块保留原文。请对照原文核对。',
        'result.viewerSource': '原文',
        'result.viewerTarget': '译文',
        'result.view.side': '并排对照',
        'result.view.target': '仅看译文',
        'result.view.source': '仅看原文',
        'result.pageLabel': '第 {page} 页',
        'result.inspector': '逐段对照',
        'result.inspectorCount': '{count} 个文本块',
        'result.headingTag': '标题',
        'result.noBlocks': '本页没有可对照的文本块。',
        'result.sourceLabel': '原文',
        'result.targetLabel': '译文',
        'result.sourcePreviewAlt': '第 {page} 页原文预览',
        'result.targetPreviewAlt': '第 {page} 页译文预览',
        'result.footer': '对照预览由本机实时渲染。下载的译文 PDF 可继续搜索、复制和打印。',
        'a11y.close': '关闭 RetainPDF 工作台',
        'a11y.fileInput': '选择要翻译的 PDF',
        'a11y.refresh': '刷新模型列表',
        'a11y.openFile': '打开 PDF 文件选择器',
        'a11y.drop': '拖放 PDF 到此处上传',
        'a11y.page': '查看第 {page} 页',
        'a11y.progress': '翻译进度',
        'mode.forceOcrBadge': '强制 OCR',
        'mode.offBadge': '仅文本层',
        'result.targetGeneric': '目标语言',
        'status.healthFailed': 'OCR 状态读取失败',
        'status.modelsFailed': '模型列表读取失败',
      },
      en: {
        'brand.tag': 'Document translation, layout retained',
        'launcher.title': 'Translate a PDF with RetainPDF while keeping its layout',
        'launcher.aria': 'Open RetainPDF document translation',
        'status.ocrReady': 'Local PP-OCRv6 OCR ready',
        'status.ocrMissing': 'OCR model not ready',
        'status.modelsReady': '{count} models available',
        'status.connecting': 'Reading DSH configuration…',
        'hero.eyebrow': 'RETAIN THE PAGE · TRANSLATE THE MEANING',
        'hero.title': 'Keep the page. Read it in your language.',
        'hero.subtitle': 'Translate papers, reports and scans into your language. Figures, formulas, citations and page geometry are preserved as far as possible while the text becomes the translation.',
        'hero.featLayout': 'In-place layout',
        'hero.featOcr': 'Scan OCR',
        'hero.featModel': 'DSH-configured models',
        'setup.dropTitle': 'Drop a PDF here, or click to choose one',
        'setup.dropHint': 'You can also drag the file onto this card',
        'setup.dropLimit': 'PDF · up to 120 MB · up to 60 pages per job',
        'setup.selected': 'Selected document',
        'setup.replace': 'Replace',
        'setup.remove': 'Remove',
        'label.language': 'Target language',
        'target.auto': 'Auto-detect',
        'label.pages': 'Pages to translate',
        'label.mode': 'Text recognition',
        'label.model': 'Translation model',
        'label.glossary': 'Glossary & advanced options',
        'pages.placeholder': 'e.g. 1-3, 2,5,8 or all',
        'pages.hint': 'The first 3 pages are translated by default (or all pages if the PDF is shorter). Click "Whole document" to select every page at once (up to 60 pages per job), or type a range such as 2,5,8.',
        'pages.presets': 'Quick page selection',
        'pages.first': 'First 3 pages',
        'pages.whole': 'Whole document',
        'pages.wholeTitle': 'Select the whole document with one click (up to 60 pages per job)',
        'mode.auto': 'Auto',
        'mode.autoHint': 'Read the text layer; run OCR only on scanned pages',
        'mode.force': 'Force OCR',
        'mode.forceHint': 'Ignore the text layer and OCR every page (slower)',
        'mode.off': 'Text layer only',
        'mode.offHint': 'No OCR; suitable for born-digital PDFs',
        'glossary.placeholder': 'One pair per line, e.g.\nbiodiversity=生物多样性\nclimate change=气候变化',
        'glossary.hint': 'Injected into upstream translation requests. Basic form: source=target. Optional modifiers: |level=preferred/canonical/preserve, |match=exact/case_insensitive/regex, |context=..., |note=....',
        'adv.translationTitle': 'Original translation engine',
        'adv.engine': 'Translation engine',
        'adv.engine.legacy': 'Legacy (block/batch translation)',
        'adv.engine.agent': 'Agent (read context, review, rewrite)',
        'adv.toc': 'Contents & symbol table',
        'adv.toc.agent': 'TOC/symbol agent (fixed translations)',
        'adv.toc.translate': 'Translate with body text',
        'adv.tables': 'Tables',
        'adv.tables.keep': 'Keep original tables',
        'adv.tables.translate': 'Translate tables (agent, experimental)',
        'adv.mode': 'Translation mode',
        'adv.mode.fast': 'Fast',
        'adv.mode.sci': 'Scientific (domain inference)',
        'adv.preparation': 'Pre-translation preparation',
        'adv.prep.off': 'Off',
        'adv.prep.artifacts_only': 'Term base & style guide only',
        'adv.prep.terms': 'Build and inject term base',
        'adv.prep.terms+style': 'Inject term base + style guide',
        'adv.prep.editorial': 'Editorial term review',
        'adv.contextMode': 'Context injection',
        'adv.context.needed': 'As needed',
        'adv.context.all': 'All',
        'adv.context.off': 'Off',
        'adv.glossaryMode': 'Glossary injection',
        'adv.glossary.matched': 'Matched entries',
        'adv.glossary.all': 'All entries',
        'adv.glossary.off': 'Off',
        'adv.memoryMode': 'Translation memory',
        'adv.memory.matched': 'Matched memory',
        'adv.memory.broad': 'Broad recall',
        'adv.memory.off': 'Off',
        'adv.refine': 'Translation refinement',
        'adv.refine.off': 'Off',
        'adv.refine.review_only': 'Review only (report)',
        'adv.refine.review_and_fix': 'Review and fix targeted issues',
        'adv.refine.editorial': 'Editorial (review, chief editor, recheck)',
        'adv.workers': 'Request concurrency',
        'adv.batchSize': 'Items per batch',
        'adv.renderTitle': 'Original layout & render',
        'adv.renderEngine': 'Layout engine',
        'adv.renderEngine.typst': 'Typst (stable)',
        'adv.renderEngine.rpr_fit': 'Upstream rpr_fit (native measured fit)',
        'adv.renderEngine.rpr': 'Upstream rpr (retain rules)',
        'adv.renderMode': 'Render path',
        'adv.renderMode.auto': 'Automatic',
        'adv.renderMode.overlay': 'overlay',
        'adv.renderMode.typst': 'typst',
        'adv.renderMode.typst_visual': 'typst_visual',
        'adv.renderMode.dual': 'dual',
        'adv.fontScale': 'Body font scale',
        'adv.lineHeight': 'Body leading factor',
        'adv.fontUnify': 'Font unification',
        'adv.fontUnify.role_min': 'Per-role minimum',
        'adv.fontUnify.off': 'Off',
        'adv.cleanup': 'Source cleanup strategy',
        'adv.compressDpi': 'PDF image compression DPI',
        'adv.compileWorkers': 'Render compile concurrency',
        'adv.resetTitle': 'Advanced settings',
        'adv.reset': 'Restore defaults',
        'adv.resetHint': 'Restore the original default advanced parameters in one click (glossary, translation model, OCR provider and page range are kept)',
        'adv.fieldHint': 'Defaults match upstream: Scientific mode, 50 request workers, 8 items per batch, 8 render compile workers, font scale 0.95 / leading 1.08, automatic rendering, original Typst layout engine only. Scientific mode, preparation, refinement and editorial call the selected DSH model for extra work; keep pages and concurrency modest.',
        'model.autoNote': 'The model used by the current session is preselected. Choose any other model configured in DSH from the list.',
        'model.none': 'No models were found in DSH. Configure a model in Settings first, then return here.',
        'model.loadFailed': 'Could not load the model list: {msg}',
        'model.refresh': 'Refresh models',
        'model.current': 'Current session model',
        'model.unlisted': 'current',
        'btn.start': 'Translate PDF',
        'btn.starting': 'Uploading PDF…',
        'btn.cancel': 'Cancel job',
        'btn.cancelling': 'Cancelling…',
        'btn.newTask': 'New translation',
        'btn.retry': 'Adjust settings and retry',
        'btn.close': 'Close',
        'btn.downloadPdf': 'Download translated PDF',
        'btn.downloadWord': 'Layout Word',
        'btn.downloadMd': 'Bilingual Markdown',
        'btn.back': 'Back to settings',
        'hint.local': 'Local OCR and layout rendering · only text blocks go to the model configured in DSH · no extra API key',
        'err.nofile': 'Choose a PDF file first.',
        'err.nopages': 'Enter the pages you want to translate.',
        'err.pdfOnly': 'Only .pdf files are supported here.',
        'err.tooLarge': 'This file is larger than 120 MB. Compress or split it first.',
        'err.nomodel': 'No model is available. Configure one in DSH Settings first.',
        'err.upload': 'Could not create the job: {msg}',
        'err.poll': 'Could not read job progress: {msg}',
        'err.cancel': 'Could not cancel the job: {msg}',
        'err.expired': 'The job has expired or no longer exists. Start again.',
        'steps.extract': 'Read layout',
        'steps.translate': 'Translate blocks',
        'steps.render': 'Rebuild PDF',
        'steps.extractDetail': 'Text layers, scanned pages and paragraph structure',
        'steps.translateDetail': 'Only text blocks are sent; formulas and citations are protected',
        'steps.renderDetail': 'Embed the font and draw translations back into their original boxes',
        'progress.title': 'Translating your document',
        'progress.extracting': 'Reading the page layout…',
        'progress.translating': 'Translating paragraph by paragraph…',
        'progress.rendering': 'Building the translated PDF…',
        'progress.queued': 'Queued…',
        'progress.done': 'Done',
        'progress.cancelled': 'Cancelled',
        'progress.page': 'Page {page} in progress',
        'progress.pages': '{count} pages selected',
        'progress.blocks': 'Blocks {done} / {total}',
        'progress.model': 'Model',
        'progress.target': 'Into',
        'progress.closeHint': 'You may close this window; the job continues in the background. Reopen to see the result.',
        'error.title': 'The translation did not finish',
        'cancel.title': 'Job cancelled',
        'cancel.message': 'No translated file was produced. Adjust the settings and start again.',
        'result.title': 'Your translated PDF is ready',
        'result.subtitle': 'Page geometry, images and figures are preserved as far as possible; the translation comes from the model configured in DSH. Check it against the original.',
        'result.pagesStat': '{pages} pages',
        'result.blocksStat': '{blocks} blocks translated',
        'result.timeStat': '{time} elapsed',
        'result.ocrBadge': 'OCR',
        'result.ocrPages': 'Local OCR was used on {pages} of them',
        'result.tokensStat': '{total} tokens used ({input} input / {output} output)',
        'result.tokensStatShort': '{total} tokens',
        'result.tokensTitle': 'Input {input} · Output {output} · Cache read {cacheRead} · Cache write {cacheWrite} · Reasoning {reasoning} · {requests} model requests',
        'result.engineAgent': 'Upstream Agent translation',
        'result.engineLegacy': 'Upstream Legacy translation',
        'result.refineInfo': 'Refine · reviewed {reviewed} · findings {findings} · fixed {applied}',
        'result.refineMissing': 'Refinement requested ({mode}) but no report was produced',
        'result.renderInfo': 'Layout {engine}',
        'tasks.open': 'Task center & history',
        'tasks.title': 'Task center',
        'tasks.eyebrow': 'Parallel jobs · Local history',
        'tasks.subtitle': 'Run several PDF jobs at once while queued work starts automatically. Every task stays in local history so you can switch back to progress, results and downloads.',
        'tasks.setupSummary': '{active} active · {total} tasks',
        'tasks.viewAll': 'Open task center',
        'tasks.refresh': 'Refresh',
        'tasks.clear': 'Clear finished history',
        'tasks.runningNow': 'running · limit {max}',
        'tasks.queuedNow': 'queued',
        'tasks.doneNow': 'completed',
        'tasks.capacityNote': 'Up to {max} jobs run in parallel · up to {queueMax} running or queued jobs',
        'tasks.filter.all': 'All',
        'tasks.filter.active': 'Active',
        'tasks.filter.done': 'Completed',
        'tasks.filter.failed': 'Unfinished',
        'tasks.loadFailed': 'Could not load this task. Refresh the task list and try again.',
        'tasks.refreshFailed': 'Could not refresh tasks: {msg}',
        'tasks.clearConfirmTitle': 'Clear finished history?',
        'tasks.clearConfirmBody': 'This permanently deletes {count} completed, failed or cancelled records and their local output files. Active and queued jobs are not affected.',
        'tasks.keep': 'Keep',
        'tasks.clearConfirm': 'Clear history',
        'tasks.clearing': 'Clearing…',
        'tasks.status.queued': 'Queued',
        'tasks.status.extracting': 'Analyzing layout',
        'tasks.status.translating': 'Translating',
        'tasks.status.rendering': 'Refining & rendering',
        'tasks.status.done': 'Completed',
        'tasks.status.error': 'Failed',
        'tasks.status.cancelled': 'Cancelled',
        'tasks.emptyTitle': 'No tasks yet',
        'tasks.emptyBody': 'Upload a PDF to start translating. Jobs are scheduled in parallel, and completed results can be reopened and downloaded from this history.',
        'tasks.emptyFilterTitle': 'Nothing in this filter',
        'tasks.emptyFilterBody': 'Switch to “All” to see tasks in other states.',
        'tasks.emptyAction': 'Start your first task',
        'tasks.pages': 'Pages {pages}',
        'tasks.viewProgress': 'View progress',
        'tasks.viewResult': 'View result',
        'tasks.viewDetail': 'View details',
        'tasks.delete': 'Delete history item',
        'tasks.queuePosition': 'Queue position {pos}. It starts automatically when a running job finishes or is cancelled.',
        'tasks.deleteConfirmTitle': 'Delete this history item?',
        'tasks.deleteConfirm': 'Delete “{name}” and its local outputs',
        'tasks.retention': 'History stays on this device: keep the latest {limit} records for up to {days} days. Delete individual items or clear finished history at any time; uninstalling the plugin keeps history.',
        'tasks.otherActive': '{count} more parallel job(s)',
        'tasks.activeCount': '{count} running or queued',
        'tasks.sourceTool': 'Model tool call',
        'ocr.providerLabel': 'OCR provider / model',
        'ocr.openSettings': 'Configure cloud OCR',
        'ocr.closeSettings': 'Hide settings',
        'ocr.followDefault': 'Use default · {name}',
        'ocr.cloudTag': 'cloud · upstream driver',
        'ocr.modeOffHint': 'Text-layer-only mode does not use an OCR provider.',
        'ocr.providerHint': 'Offline PP-OCRv6 is the default. After configuring a token, this job can use the upstream MinerU, PaddleOCR cloud or GLM-OCR driver.',
        'ocr.loadFailed': 'Could not load OCR provider settings: {msg}',
        'ocr.title': 'Cloud OCR settings (upstream drivers)',
        'ocr.subtitle': 'Reuses the original RetainPDF MinerU / PaddleOCR / GLM-OCR drivers and protocols. API tokens are stored only in the local config file and never written to job history or logs.',
        'ocr.refresh': 'Refresh',
        'ocr.defaultBadge': 'Default',
        'ocr.builtinDesc': 'Bundled PP-OCRv6, works offline with no API token',
        'ocr.ready': 'Configured and ready',
        'ocr.notConfigured': 'Token not configured',
        'ocr.docs': 'Get token / docs',
        'ocr.setDefault': 'Set default',
        'ocr.activated': 'Default OCR provider updated for new jobs.',
        'ocr.configure': 'Configure',
        'ocr.cancel': 'Cancel',
        'ocr.tokenLabel': 'API Token',
        'ocr.tokenFromEnv': 'Provided by {env}; enter a new token to override',
        'ocr.tokenSavedHint': 'Saved locally; leave blank to keep it, enter a new value to replace',
        'ocr.clearToken': 'Clear saved token',
        'ocr.tokenCleared': 'Saved token cleared',
        'ocr.save': 'Save options',
        'ocr.saved': 'Provider settings saved',
        'ocr.saveDefault': 'Save & set default',
        'ocr.savedActivated': 'Token/options saved and set as default for new jobs.',
        'ocr.tokenLocalNote': 'Token stays in local runtime/ocr-providers.json',
        'ocr.foot': 'Bundled PP-OCRv6 always remains available offline. Cloud services run through the upstream Python/HTTP drivers; failures are reported explicitly and never silently sent to another provider. Environment variables: RETAIN_MINERU_API_TOKEN, RETAIN_PADDLE_API_TOKEN, RETAIN_GLM_OCR_API_TOKEN.',
        'ocr.opt.mineru.model_version': 'Model version (e.g. vlm / pipeline)',
        'ocr.opt.mineru.language': 'Document language (e.g. ch / en)',
        'ocr.opt.mineru.disable_formula': 'Disable formula recognition',
        'ocr.opt.mineru.disable_table': 'Disable table recognition',
        'ocr.opt.paddle.transport': 'Transport',
        'ocr.opt.paddle.paddle_api_url': 'Custom Paddle API URL (empty = official)',
        'ocr.opt.paddle.paddle_model': 'PaddleOCR cloud model',
        'result.warnings': '{count} notices',
        'result.warningHint': 'Some content may not have been translated correctly, a page may have had no detected text, or a long translation may have been shortened. Untranslated blocks keep their source text. Compare them with the original.',
        'result.viewerSource': 'Original',
        'result.viewerTarget': 'Translation',
        'result.view.side': 'Side by side',
        'result.view.target': 'Translation only',
        'result.view.source': 'Original only',
        'result.pageLabel': 'Page {page}',
        'result.inspector': 'Paragraph pairs',
        'result.inspectorCount': '{count} text blocks',
        'result.headingTag': 'Heading',
        'result.noBlocks': 'There are no text blocks to compare on this page.',
        'result.sourceLabel': 'Source',
        'result.targetLabel': 'Translation',
        'result.sourcePreviewAlt': 'Original preview of page {page}',
        'result.targetPreviewAlt': 'Translated preview of page {page}',
        'result.footer': 'The comparison is rendered live on this machine. The downloaded translated PDF remains searchable, copyable and printable.',
        'a11y.close': 'Close the RetainPDF workspace',
        'a11y.fileInput': 'Choose a PDF to translate',
        'a11y.refresh': 'Refresh the model list',
        'a11y.openFile': 'Open the PDF file picker',
        'a11y.drop': 'Drop a PDF here to upload',
        'a11y.page': 'View page {page}',
        'a11y.progress': 'Translation progress',
        'mode.forceOcrBadge': 'Force OCR',
        'mode.offBadge': 'Text layer only',
        'result.targetGeneric': 'Target language',
        'status.healthFailed': 'Could not read OCR status',
        'status.modelsFailed': 'Could not load models',
      },
    };

    function interpolate(template, params) {
      return String(template ?? '').replace(/\{(\w+)\}/g, (m, name) => (params && Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : m));
    }
    function makeT(t) {
      return (key, params) => {
        if (typeof t === 'function') {
          try {
            const value = t(key, params || {});
            if (typeof value === 'string' && value !== key) return value;
          } catch {}
        }
        return interpolate(dictionaries.zh[key] || dictionaries.en[key] || key, params || {});
      };
    }

    // ---------------------------------------------------------------- store --
    const defaultTranslationOptions = {
      engine: 'legacy', mode: 'fast', preparation: 'off', contextMode: 'needed', glossaryMode: 'matched', memoryMode: 'matched',
      workers: 50, batchSize: 8, refine: 'off', refineMaxItems: 300, refineMaxTokens: 400000, tables: 'keep', toc: 'agent',
    };
    const defaultRenderOptions = {
      engine: 'typst', mode: 'auto', fontFamily: 'Source Han Serif SC', bodyFontSizeFactor: 0.95, bodyLeadingFactor: 1.08,
      fontUnifyMode: 'role_min', sourceCleanupStrategy: 'pikepdf_text_strip', pdfCompressDpi: 0, compileWorkers: 8,
    };
    const initialOptions = { target: 'auto', pages: '1-3', mode: 'auto', provider: '', model: '', glossary: '', ocrProvider: '', translation: { ...defaultTranslationOptions }, render: { ...defaultRenderOptions } };
    function freshState(sessionId = null) {
      return {
        open: false, sessionId, phase: 'setup', jobId: null, job: null, result: null, error: null, file: null,
        options: { ...initialOptions }, selectedPage: null, viewMode: 'side',
        uploading: false, uploadError: null, cancelError: null, cancelling: false,
      };
    }
    let uploadController = null;
    const store = {
      state: freshState(),
      taskState: { jobs: [], limits: null, loaded: false, error: null, filter: 'all', actionId: null, actionError: null },
      sessionStates: new Map(),
      listeners: new Set(),
      set(patch) {
        this.state = { ...this.state, ...patch };
        for (const fn of [...this.listeners]) fn();
      },
      openFor(sessionId) {
        const sid = sessionId || this.state.sessionId;
        if (sid && sid !== this.state.sessionId) {
          if (uploadController) { uploadController.abort(); uploadController = null; }
          if (this.state.sessionId) {
            this.sessionStates.set(this.state.sessionId, { ...this.state, open: false, uploading: false, uploadError: null, cancelError: null, cancelling: false });
          }
          const saved = this.sessionStates.get(sid);
          this.state = saved ? { ...saved, open: true, sessionId: sid } : { ...freshState(sid), open: true };
          for (const fn of [...this.listeners]) fn();
          return;
        }
        if (sid) this.state = { ...this.state, sessionId: sid };
        this.set({ open: true });
      },
      subscribe(fn) {
        this.listeners.add(fn);
        return () => this.listeners.delete(fn);
      },
      setTasks(patch) {
        this.taskState = { ...this.taskState, ...patch };
        for (const fn of [...this.listeners]) fn();
      },
    };
    function useStore() {
      const [, force] = useReducer((x) => x + 1, 0);
      useEffect(() => store.subscribe(force), []);
      return { ...store.state, taskState: store.taskState };
    }
    function setOption(key, value) {
      store.set({ options: { ...store.state.options, [key]: value } });
    }

    // --------------------------------------------------------------- helpers --
    async function readJson(response) {
      const text = await response.text();
      try { return JSON.parse(text); } catch { return { ok: false, message: text || response.statusText }; }
    }
    async function apiGet(path) {
      const response = await fetch(API + path, { credentials: 'same-origin', headers: { accept: 'application/json' } });
      const data = await readJson(response);
      if (!response.ok || data.ok === false) throw new Error(data.message || data.error || `HTTP ${response.status}`);
      return data;
    }
    async function apiPost(path) {
      const response = await fetch(API + path, { method: 'POST', credentials: 'same-origin', headers: { accept: 'application/json' } });
      const data = await readJson(response);
      if (!response.ok || data.ok === false) throw new Error(data.message || data.error || `HTTP ${response.status}`);
      return data;
    }
    async function apiPostJson(path, payload) {
      const response = await fetch(API + path, { method: 'POST', credentials: 'same-origin', headers: { accept: 'application/json', 'content-type': 'application/json' }, body: JSON.stringify(payload || {}) });
      const data = await readJson(response);
      if (!response.ok || data.ok === false) throw new Error(data.message || data.error || `HTTP ${response.status}`);
      return data;
    }
    function formatBytes(bytes) {
      if (!Number.isFinite(bytes)) return '';
      if (bytes < 1024) return `${bytes} B`;
      if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
      return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    }
    function formatDuration(ms) {
      if (!Number.isFinite(ms) || ms < 0) return '—';
      const sec = Math.round(ms / 1000);
      if (sec < 60) return `${Math.max(1, sec)}s`;
      return `${Math.floor(sec / 60)}m ${sec % 60}s`;
    }
    function isTerminal(status) { return status === 'done' || status === 'error' || status === 'cancelled'; }
    function isActiveStatus(status) { return !isTerminal(status); }

    // ----------------------------------------------------------------- icons --
    // Original RetainPDF brand mark (folded page + R + reading lines), adapted
    // from wxyhgk/retain-pdf's MIT-licensed app-icon vector. Kept as one crisp
    // vector tile so it stays sharp in both the DSH header and plugin cards.
    const RETAINPDF_MARK = [
      'M604.809951,219.494033 C575.49689,219.494033 565.340707,194.29117 565.340707,178.53938 L565.340707,0 L67.4443679,0 C23.170698,0 0,35.0548926 0,64.5536993 L0,727.847257 C0,769.088304 37.8272288,792 69.9378024,792 L715.798202,792 C760.071875,792 792,762.272074 792,724.639617 L792,214.109785 L604.809951,219.207637 L604.809951,219.494033 Z M746.889764,705.389268 C746.889764,731.703065 721.416153,746.22294 702.125458,746.22294 L92.3663896,746.22294 C62.9975437,746.22294 49.8897638,721.578093 49.8897638,706.501903 L49.8897638,96.7784508 C49.8897638,73.6912945 68.8713129,56.2229402 91.3152938,56.2229402 L527.705429,56.2229402 L527.705429,197.471831 C527.705429,239.362503 567.832549,259.668074 606.723083,259.668074 L746.889764,259.668074 L746.889764,705.333637 L746.889764,705.389268 Z',
      'M630.121047,187 L792,187 L600,0 L600,146.398263 C600,170.121278 612.603433,187 630.121047,187 Z',
      'M392.389425,492.950126 L499,492.950126 L392.918364,364.282021 C438.99482,344.859321 463.737405,301.989395 463.737405,259.11947 C463.737405,202.542833 420.658271,142 341.963916,142 L170,142 L170,494 L254.806538,494 L254.806538,373.322618 L308.699535,373.322618 L397.44373,493.066775 L392.389425,492.950126 L392.389425,492.950126 Z M254.806538,202.776139 L329.15184,202.776139 C367.823151,202.776139 384.220257,236.255509 384.220257,261.160895 C384.220257,290.382436 361.064487,318.145816 330.738657,318.145816 L254.806538,318.145816 L254.806538,202.776139 L254.806538,202.776139 Z',
      'M659 580 L170 580 L170 613 L659 613 Z',
      'M452 667 L172 667 L172 695 L452 695 Z',
    ];
    function LogoMark({ size = 26 }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 36 36', 'aria-hidden': true, className: 'rp-logo' },
        h('rect', { x: 0, y: 0, width: 36, height: 36, rx: 8, fill: '#ffffff' }),
        h('rect', { x: 0.3, y: 0.3, width: 35.4, height: 35.4, rx: 7.7, fill: 'none', stroke: '#0f172a', strokeOpacity: 0.12, strokeWidth: 0.6 }),
        h('g', { transform: 'translate(4.1836 4.0781) scale(0.03515625)', fill: '#0a0a0a', stroke: '#0a0a0a', strokeWidth: 0.3 },
          ...RETAINPDF_MARK.map((d, i) => h('path', { key: i, d, fillRule: 'nonzero' })),
        ),
      );
    }
    function Icon({ name, size = 16, strokeWidth = 1.8 }) {
      const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
      if (name === 'upload') return h('svg', common, h('path', { d: 'M12 16V4' }), h('path', { d: 'm7 9 5-5 5 5' }), h('path', { d: 'M4 16.5v2A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5v-2' }));
      if (name === 'file') return h('svg', common, h('path', { d: 'M6 2.8h8l4 4V20a1.2 1.2 0 0 1-1.2 1.2H6A1.2 1.2 0 0 1 4.8 20V4A1.2 1.2 0 0 1 6 2.8z' }), h('path', { d: 'M14 2.8v4h4' }), h('path', { d: 'M8 12h8M8 15.5h8M8 19h5' }));
      if (name === 'sparkles') return h('svg', common, h('path', { d: 'm12 3 1.7 4.6L18 9.3l-4.3 1.7L12 15.5l-1.7-4.5L6 9.3l4.3-1.7L12 3Z' }), h('path', { d: 'm19 14 .8 2.2L22 17l-2.2.8L19 20l-.8-2.2L16 17l2.2-.8L19 14Z' }), h('path', { d: 'm5 15 .7 1.8L7.5 17.5l-1.8.7L5 20l-.7-1.8-1.8-.7 1.8-.7L5 15Z' }));
      if (name === 'close') return h('svg', common, h('path', { d: 'M6 6l12 12M18 6 6 18' }));
      if (name === 'download') return h('svg', common, h('path', { d: 'M12 4v11' }), h('path', { d: 'm7.5 10.5 4.5 4.5 4.5-4.5' }), h('path', { d: 'M4 19.5h16' }));
      if (name === 'refresh') return h('svg', common, h('path', { d: 'M20 11a8 8 0 0 0-14.3-4.9L4 8' }), h('path', { d: 'M4 4v4h4' }), h('path', { d: 'M4 13a8 8 0 0 0 14.3 4.9L20 16' }), h('path', { d: 'M20 20v-4h-4' }));
      if (name === 'check') return h('svg', common, h('path', { d: 'm5 12.5 4.2 4.2L19 7' }));
      if (name === 'alert') return h('svg', common, h('path', { d: 'M12 3.5 22 20H2L12 3.5Z' }), h('path', { d: 'M12 9.5v5M12 17.4v.1' }));
      if (name === 'lock') return h('svg', common, h('rect', { x: 4.5, y: 10, width: 15, height: 10.5, rx: 2 }), h('path', { d: 'M8 10V7a4 4 0 0 1 8 0v3' }));
      if (name === 'arrow') return h('svg', common, h('path', { d: 'M5 12h14' }), h('path', { d: 'm13 6 6 6-6 6' }));
      if (name === 'stop') return h('svg', common, h('rect', { x: 6, y: 6, width: 12, height: 12, rx: 2 }));
      if (name === 'layers') return h('svg', common, h('path', { d: 'm12 3 9 5-9 5-9-5 9-5Z' }), h('path', { d: 'm3 12 9 5 9-5' }), h('path', { d: 'm3 16 9 5 9-5' }));
      if (name === 'scan') return h('svg', common, h('path', { d: 'M4 8V5.2A1.2 1.2 0 0 1 5.2 4H8M16 4h2.8A1.2 1.2 0 0 1 20 5.2V8M20 16v2.8a1.2 1.2 0 0 1-1.2 1.2H16M8 20H5.2A1.2 1.2 0 0 1 4 18.8V16' }), h('path', { d: 'M7 12h10' }));
      if (name === 'type') return h('svg', common, h('path', { d: 'M5 6h14M12 6v13M8.5 19h7' }));
      if (name === 'chevron') return h('svg', common, h('path', { d: 'm6 9 6 6 6-6' }));
      if (name === 'history') return h('svg', common, h('path', { d: 'M3.5 12a8.5 8.5 0 1 0 2.3-5.8L3.5 8.4' }), h('path', { d: 'M3.5 4v4.4H8' }), h('path', { d: 'M12 7.5V12l3 1.8' }));
      if (name === 'trash') return h('svg', common, h('path', { d: 'M4 7h16M9 7V4.5h6V7M6.5 7l.8 12.1A1.4 1.4 0 0 0 8.7 20.5h6.6a1.4 1.4 0 0 0 1.4-1.4L17.5 7M10 11v5.5M14 11v5.5' }));
      if (name === 'text') return h('svg', common, h('path', { d: 'M5 5h14M5 10h14M5 15h9M5 20h11' }));
      if (name === 'shield') return h('svg', common, h('path', { d: 'M12 3 4.5 6v5.5c0 4.7 3.2 7.9 7.5 9.5 4.3-1.6 7.5-4.8 7.5-9.5V6L12 3Z' }), h('path', { d: 'm8.6 12 2.4 2.4 4.4-4.5' }));
      return h('svg', common, h('circle', { cx: 12, cy: 12, r: 8 }));
    }

    // --------------------------------------------------------------- launcher --
    function Launcher(props) {
      const state = useStore();
      const t = makeT(props.t);
      const open = () => {
        store.openFor(props.sessionId || store.state.sessionId);
      };
      const hasActive = (state.taskState?.jobs || []).some((job) => ['queued', 'extracting', 'translating', 'rendering'].includes(job.status));
      return h('button', {
        type: 'button', className: 'rp-launcher', onClick: open, title: t('launcher.title'), 'aria-label': t('launcher.aria'), 'aria-haspopup': 'dialog', 'aria-expanded': state.open ? 'true' : 'false',
      },
        h('span', { className: 'rp-launcher-icon' },
          h(LogoMark, { size: 26 }),
          (hasActive || (state.phase === 'running' && state.jobId)) ? h('span', { className: 'rp-launcher-live', 'aria-hidden': true }) : null,
        ),
      );
    }

    // ---------------------------------------------------------------- setup --
    function OcrProviderSettings({ t, catalog, error, onRefresh }) {
      const [editId, setEditId] = useState('');
      const [token, setToken] = useState('');
      const [values, setValues] = useState({});
      const [busy, setBusy] = useState('');
      const [message, setMessage] = useState('');
      const [failure, setFailure] = useState('');
      const providers = catalog?.providers || [];
      const openFor = (p) => { setEditId(p.id); setToken(''); setValues({ ...p.values }); setMessage(''); setFailure(''); };
      const request = async (payload, okMessage) => {
        if (busy) return;
        setBusy(payload.providerId || 'builtin'); setMessage(''); setFailure('');
        try {
          const data = await apiPostJson('/ocr-providers/manage', payload);
          onRefresh?.(); setMessage(okMessage);
          if (data.catalog) setEditId(payload.action === 'save' ? '' : editId);
        } catch (e) { setFailure(e.message || String(e)); } finally { setBusy(''); }
      };
      return h('div', { className: 'rp-ocr-settings' },
        h('div', { className: 'rp-ocr-settings-head' }, h('div', null, h('strong', null, t('ocr.title')), h('p', null, t('ocr.subtitle'))), h('button', { type: 'button', className: 'rp-icon-text-btn', onClick: onRefresh, disabled: Boolean(busy) }, h(Icon, { name: 'refresh', size: 13 }), t('ocr.refresh'))),
        error ? h('div', { className: 'rp-inline-error', role: 'alert' }, h(Icon, { name: 'alert', size: 14 }), h('span', null, error)) : null,
        message ? h('div', { className: 'rp-ocr-ok', role: 'status' }, h(Icon, { name: 'check', size: 13 }), h('span', null, message)) : null,
        failure ? h('div', { className: 'rp-inline-error', role: 'alert' }, h(Icon, { name: 'alert', size: 14 }), h('span', null, failure)) : null,
        providers.map((p) => h('div', { key: p.id, className: `rp-ocr-provider${p.id === catalog?.activeProvider ? ' is-active' : ''}` },
          h('div', { className: 'rp-ocr-provider-row' },
            h('div', null, h('div', { className: 'rp-ocr-provider-name' }, p.name, p.id === catalog?.activeProvider ? h('span', { className: 'rp-ocr-badge' }, t('ocr.defaultBadge')) : null), h('div', { className: 'rp-ocr-provider-meta' }, p.id === 'builtin' ? t('ocr.builtinDesc') : `${p.credential?.env || ''} · ${p.ready ? t('ocr.ready') : t('ocr.notConfigured')}`), p.docsUrl && p.id !== 'builtin' ? h('a', { className: 'rp-ocr-doc-link', href: p.docsUrl, target: '_blank', rel: 'noreferrer' }, t('ocr.docs')) : null),
            h('div', { className: 'rp-ocr-provider-actions' },
              p.id !== catalog?.activeProvider ? h('button', { type: 'button', className: 'rp-btn rp-btn-outline rp-btn-small', disabled: Boolean(busy) || !p.ready, onClick: () => request({ action: 'activate', providerId: p.id }, t('ocr.activated')) }, t('ocr.setDefault')) : null,
              p.id !== 'builtin' ? h('button', { type: 'button', className: 'rp-btn rp-btn-ghost rp-btn-small', disabled: Boolean(busy), onClick: () => (editId === p.id ? setEditId('') : openFor(p)) }, editId === p.id ? t('ocr.cancel') : t('ocr.configure')) : null,
            ),
          ),
          editId === p.id ? h('div', { className: 'rp-ocr-provider-form' },
            h('label', { className: 'rp-ocr-field' }, h('span', null, t('ocr.tokenLabel')), h('input', { className: 'rp-input', type: 'password', autoComplete: 'off', value: token, placeholder: p.credential?.source === 'env' && !p.credential?.saved ? t('ocr.tokenFromEnv', { env: p.credential.env }) : p.credential?.saved ? t('ocr.tokenSavedHint') : (p.credential?.env || ''), onChange: (e) => setToken(e.target.value), 'aria-label': `${p.name} ${t('ocr.tokenLabel')}` }),
              p.credential?.saved ? h('button', { type: 'button', className: 'rp-icon-text-btn', disabled: Boolean(busy), onClick: () => request({ action: 'save', providerId: p.id, options: values, token: '' }, t('ocr.tokenCleared')) }, t('ocr.clearToken')) : null,
            ),
            ...p.options.map((spec) => spec.type === 'boolean'
              ? h('label', { key: spec.name, className: 'rp-ocr-check' }, h('input', { type: 'checkbox', checked: Boolean(values[spec.name]), onChange: (e) => setValues((old) => ({ ...old, [spec.name]: e.target.checked })) }), h('span', null, t(`ocr.opt.${p.id}.${spec.name}`)))
              : h('label', { key: spec.name, className: 'rp-ocr-field' }, h('span', null, t(`ocr.opt.${p.id}.${spec.name}`)),
                  spec.choices ? h('select', { className: 'rp-input', value: values[spec.name] ?? '', onChange: (e) => setValues((old) => ({ ...old, [spec.name]: e.target.value })) }, spec.choices.map((c) => h('option', { key: c, value: c }, c)))
                    : h('input', { className: 'rp-input', type: spec.type === 'number' ? 'number' : 'text', value: values[spec.name] ?? '', placeholder: String(spec.default ?? ''), onChange: (e) => setValues((old) => ({ ...old, [spec.name]: e.target.value })) }),
                )),
            h('div', { className: 'rp-ocr-form-actions' },
              h('span', { className: 'rp-ocr-token-note' }, t('ocr.tokenLocalNote')),
              h('button', { type: 'button', className: 'rp-btn rp-btn-outline rp-btn-small', disabled: Boolean(busy), onClick: () => request({ action: 'save', providerId: p.id, options: values, ...(token ? { token } : {}) }, t('ocr.saved')) }, t('ocr.save')),
              h('button', { type: 'button', className: 'rp-btn rp-btn-primary rp-btn-small', disabled: Boolean(busy), onClick: () => request({ action: 'save', providerId: p.id, options: values, ...(token ? { token } : {}), activate: true }, t('ocr.savedActivated')) }, t('ocr.saveDefault')),
            ),
          ) : null,
        )),
        h('div', { className: 'rp-ocr-foot' }, t('ocr.foot')),
      );
    }
    function SetupView({ t, state, models, health, healthError, infoError, loadingInfo, onReloadModels }) {
      const [ocrCatalog, setOcrCatalog] = useState(null);
      const [ocrError, setOcrError] = useState(null);
      const [ocrOpen, setOcrOpen] = useState(false);
      const loadOcr = useCallback(() => { apiGet('/ocr-providers').then((data) => { setOcrCatalog(data); setOcrError(null); }).catch((e) => setOcrError(e.message || String(e))); }, []);
      useEffect(() => { loadOcr(); }, [loadOcr]);
      const inputRef = useRef(null);
      const [dragging, setDragging] = useState(false);
      const [glossaryOpen, setGlossaryOpen] = useState(Boolean(state.options.glossary));
      const [localError, setLocalError] = useState(null);
      const file = state.file;
      const options = state.options;
      const uploading = Boolean(state.uploading);
      const modelsList = models?.models || [];
      const providers = [];
      for (const model of modelsList) {
        let group = providers.find((p) => p.id === model.provider);
        if (!group) { group = { id: model.provider, name: model.providerName || model.provider, models: [] }; providers.push(group); }
        group.models.push(model);
      }
      const selectedValue = options.provider && options.model ? `${options.provider}\u0000${options.model}` : '';
      const transOptions = { ...defaultTranslationOptions, ...(options.translation || {}) };
      const renderOptions = { ...defaultRenderOptions, ...(options.render || {}) };
      const setTranslationOption = (key, value) => store.set({ options: { ...store.state.options, translation: { ...transOptions, [key]: value } } });
      const setRenderOption = (key, value) => store.set({ options: { ...store.state.options, render: { ...renderOptions, [key]: value } } });
      const resetAdvancedOptions = () => {
        const current = store.state.options;
        store.set({
          options: {
            ...current,
            translation: { ...defaultTranslationOptions },
            render: { ...defaultRenderOptions },
          },
        });
      };
      const advancedSelect = (labelKey, value, onChange, choices) => h('label', { className: 'rp-adv-field' },
        h('span', { className: 'rp-adv-label' }, t(labelKey)),
        h('span', { className: 'rp-select-wrap' },
          h('select', { className: 'rp-input rp-select rp-select-sm', value, 'aria-label': t(labelKey), onChange: (event) => onChange(event.target.value) },
            choices.map(([optionValue, translationKey]) => h('option', { key: optionValue, value: optionValue }, t(translationKey))),
          ),
          h(Icon, { name: 'chevron', size: 13 }),
        ),
      );
      const advancedNumber = (labelKey, value, onChange, min, max, step) => h('label', { className: 'rp-adv-field' },
        h('span', { className: 'rp-adv-label' }, t(labelKey)),
        h('input', { className: 'rp-input rp-select-sm', type: 'number', value, min, max, step, 'aria-label': t(labelKey), onChange: (event) => { const parsed = Number(event.target.value); if (Number.isFinite(parsed) && parsed >= min && parsed <= max) onChange(parsed); } }),
      );
      const pagesValue = String(options.pages || '').trim().toLowerCase();
      const isAllPages = pagesValue === 'all' || pagesValue === '全部';
      const isFirstPages = pagesValue === '1-3';
      const selectModel = (value) => {
        const [provider, ...rest] = value.split('\u0000');
        store.set({ options: { ...options, provider, model: rest.join('\u0000') } });
      };
      const chooseFile = (next) => {
        setLocalError(null);
        if (!next) return;
        if (!/\.pdf$/i.test(next.name) && next.type !== 'application/pdf') { setLocalError(t('err.pdfOnly')); return; }
        if (next.size > 120 * 1024 * 1024) { setLocalError(t('err.tooLarge')); return; }
        store.set({ file: next, phase: 'setup', error: null, uploadError: null });
      };
      const onDrop = (event) => {
        event.preventDefault();
        setDragging(false);
        const next = event.dataTransfer?.files?.[0];
        if (next) chooseFile(next);
      };
      const start = async () => {
        setLocalError(null);
        if (store.state.uploading) return;
        if (!file) { setLocalError(t('err.nofile')); return; }
        const modelValid = modelsList.some((m) => m.provider === options.provider && m.id === options.model);
        if (!modelValid) { setLocalError(t('err.nomodel')); return; }
        if (!options.pages.trim()) { setLocalError(t('err.nopages')); return; }
        const controller = new AbortController();
        uploadController = controller;
        store.set({ uploading: true, uploadError: null });
        try {
          const metadata = new TextEncoder().encode(JSON.stringify({
            filename: file.name, target: options.target, targetLanguage: options.target, pages: options.pages.trim(), mode: options.mode,
            provider: options.provider, model: options.model, glossary: options.glossary || '',
            ocrProvider: options.ocrProvider || '',
            translation: transOptions, render: renderOptions,
            sessionId: state.sessionId || '',
          }));
          const prefix = new Uint8Array(4);
          new DataView(prefix.buffer).setUint32(0, metadata.length, false);
          const body = new Blob([prefix, metadata, file], { type: 'application/vnd.dsh-retainpdf.job+pdf' });
          const response = await fetch(`${API}/jobs`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': body.type }, body, signal: controller.signal });
          const data = await readJson(response);
          if (!response.ok || !data.job) throw new Error(data.message || data.error || `HTTP ${response.status}`);
          if (data.job.status === 'error') {
            store.set({ phase: 'error', jobId: data.job.id, job: data.job, result: null, error: data.job.error || 'error', uploading: false });
          } else {
            store.set({ phase: 'running', jobId: data.job.id, job: data.job, result: null, error: null, uploading: false, uploadError: null });
          }
        } catch (error) {
          if (error?.name !== 'AbortError') store.set({ uploadError: t('err.upload', { msg: error.message || String(error) }) });
        } finally {
          if (uploadController === controller) uploadController = null;
          if (store.state.uploading) store.set({ uploading: false });
        }
      };
      const ocrReady = health?.ocr?.detReady && health?.ocr?.recReady;
      const modelsReady = modelsList.length > 0;
      const taskJobs = state.taskState?.jobs || [];
      const activeTaskCount = taskJobs.filter((j) => ['queued', 'extracting', 'translating', 'rendering'].includes(j.status)).length;
      return h('div', { className: 'rp-setup-scroll' },
        taskJobs.length ? h('div', { className: 'rp-setup-taskbar' },
          h('span', { className: 'rp-setup-taskinfo' }, h(Icon, { name: 'history', size: 14 }), t('tasks.setupSummary', { active: activeTaskCount, total: taskJobs.length })),
          h('button', { type: 'button', className: 'rp-btn rp-btn-ghost rp-btn-small', onClick: () => store.set({ phase: 'tasks' }) }, t('tasks.viewAll'), h(Icon, { name: 'arrow', size: 13 })),
        ) : null,
        h('div', { className: 'rp-hero' },
          h('div', { className: 'rp-hero-copy' },
            h('div', { className: 'rp-eyebrow' }, t('hero.eyebrow')),
            h('h2', { className: 'rp-hero-title' }, t('hero.title')),
            h('p', { className: 'rp-hero-sub' }, t('hero.subtitle')),
            h('div', { className: 'rp-feature-row' },
              h('span', { className: 'rp-feature' }, h(Icon, { name: 'layers', size: 14 }), t('hero.featLayout')),
              h('span', { className: 'rp-feature' }, h(Icon, { name: 'scan', size: 14 }), t('hero.featOcr')),
              h('span', { className: 'rp-feature' }, h(Icon, { name: 'sparkles', size: 14 }), t('hero.featModel')),
            ),
          ),
          h('div', { className: 'rp-hero-art', 'aria-hidden': true },
            h('div', { className: 'rp-art-card rp-art-back' }),
            h('div', { className: 'rp-art-card rp-art-front' },
              h('div', { className: 'rp-art-line rp-art-title' }),
              h('div', { className: 'rp-art-line', style: { width: '82%' } }),
              h('div', { className: 'rp-art-line', style: { width: '66%' } }),
              h('div', { className: 'rp-art-line', style: { width: '76%' } }),
              h('div', { className: 'rp-art-badge' }, h(LogoMark, { size: 32 })),
            ),
          ),
        ),
        h('div', { className: 'rp-setup-grid' },
          h('div', { className: 'rp-setup-main' },
            h('input', { ref: inputRef, type: 'file', accept: 'application/pdf,.pdf', className: 'rp-hidden-input', tabIndex: -1, 'aria-label': t('a11y.fileInput'), onChange: (e) => { chooseFile(e.target.files?.[0]); e.target.value = ''; } }),
            file
              ? h('div', { className: 'rp-file-card' },
                  h('div', { className: 'rp-file-icon' }, h(Icon, { name: 'file', size: 26 })),
                  h('div', { className: 'rp-file-meta' },
                    h('div', { className: 'rp-file-kicker' }, t('setup.selected')),
                    h('div', { className: 'rp-file-name', title: file.name }, file.name),
                    h('div', { className: 'rp-file-sub' }, `${formatBytes(file.size)} · PDF`),
                  ),
                  h('div', { className: 'rp-file-actions' },
                    h('button', { type: 'button', className: 'rp-btn rp-btn-ghost rp-btn-small', onClick: () => inputRef.current?.click() }, t('setup.replace')),
                    h('button', { type: 'button', className: 'rp-btn rp-btn-ghost rp-btn-small rp-danger-text', onClick: () => store.set({ file: null, uploadError: null }) }, t('setup.remove')),
                  ),
                )
              : h('button', {
                  type: 'button', className: `rp-dropzone${dragging ? ' is-dragging' : ''}`, onClick: () => inputRef.current?.click(), onDragOver: (e) => { e.preventDefault(); setDragging(true); }, onDragLeave: () => setDragging(false), onDrop,
                  'aria-label': t('a11y.openFile'),
                },
                  h('span', { className: 'rp-drop-icon' }, h(Icon, { name: 'upload', size: 26, strokeWidth: 1.6 })),
                  h('span', { className: 'rp-drop-title' }, t('setup.dropTitle')),
                  h('span', { className: 'rp-drop-hint' }, t('setup.dropHint')),
                  h('span', { className: 'rp-drop-limit' }, t('setup.dropLimit')),
                ),
            (localError || state.uploadError) ? h('div', { className: 'rp-inline-error', role: 'alert' }, h(Icon, { name: 'alert', size: 15 }), h('span', null, localError || state.uploadError)) : null,
          ),
          h('div', { className: 'rp-setup-panel' },
            h('div', { className: 'rp-field-row' },
              h('label', { className: 'rp-field' },
                h('span', { className: 'rp-label' }, t('label.language')),
                h('span', { className: 'rp-select-wrap' },
                  h('select', { className: 'rp-input rp-select', value: options.target, onChange: (e) => setOption('target', e.target.value) },
                    (models?.targets || [{ id: 'auto', name: '自动' }, { id: 'zh-CN', name: '简体中文' }, { id: 'zh-TW', name: '繁體中文' }, { id: 'en', name: 'English' }]).map((item) => h('option', { key: item.id, value: item.id }, item.id === 'auto' ? t('target.auto') : item.name)),
                  ),
                  h(Icon, { name: 'chevron', size: 14 }),
                ),
              ),
              h('div', { className: 'rp-field' },
                h('div', { className: 'rp-label-row' },
                  h('label', { className: 'rp-label', htmlFor: 'rp-pages-input' }, t('label.pages')),
                  h('div', { className: 'rp-pages-presets', role: 'group', 'aria-label': t('pages.presets') },
                    h('button', { type: 'button', className: `rp-page-preset${isFirstPages ? ' is-active' : ''}`, 'aria-pressed': isFirstPages ? 'true' : 'false', onClick: () => setOption('pages', '1-3') }, t('pages.first')),
                    h('button', { type: 'button', className: `rp-page-preset rp-page-preset-all${isAllPages ? ' is-active' : ''}`, 'aria-pressed': isAllPages ? 'true' : 'false', title: t('pages.wholeTitle'), onClick: () => setOption('pages', 'all') }, h(Icon, { name: 'layers', size: 12 }), t('pages.whole')),
                  ),
                ),
                h('input', { id: 'rp-pages-input', className: 'rp-input', type: 'text', value: options.pages, placeholder: t('pages.placeholder'), onChange: (e) => setOption('pages', e.target.value), spellCheck: false }),
              ),
            ),
            h('div', { className: 'rp-field' },
              h('span', { className: 'rp-label' }, t('label.mode')),
              h('div', { className: 'rp-segment', role: 'radiogroup', 'aria-label': t('label.mode') },
                [['auto', 'mode.auto', 'mode.autoHint'], ['force', 'mode.force', 'mode.forceHint'], ['off', 'mode.off', 'mode.offHint']].map(([value, labelKey, hintKey]) => h('button', {
                  key: value, type: 'button', role: 'radio', 'aria-checked': options.mode === value ? 'true' : 'false',
                  className: `rp-segment-btn${options.mode === value ? ' is-active' : ''}`, onClick: () => setOption('mode', value),
                }, t(labelKey))),
              ),
              h('div', { className: 'rp-field-hint' }, t(options.mode === 'auto' ? 'mode.autoHint' : options.mode === 'force' ? 'mode.forceHint' : 'mode.offHint')),
            ),
            h('div', { className: 'rp-field rp-ocr-field' },
              h('div', { className: 'rp-label-row' },
                h('span', { className: 'rp-label' }, t('ocr.providerLabel')),
                h('button', { type: 'button', className: 'rp-icon-text-btn', onClick: () => setOcrOpen(!ocrOpen), 'aria-expanded': ocrOpen ? 'true' : 'false' }, h(Icon, { name: 'shield', size: 13 }), ocrOpen ? t('ocr.closeSettings') : t('ocr.openSettings')),
              ),
              h('span', { className: 'rp-select-wrap' },
                h('select', { className: 'rp-input rp-select', 'aria-label': t('ocr.providerLabel'), value: options.ocrProvider || '', disabled: options.mode === 'off', onChange: (e) => setOption('ocrProvider', e.target.value) },
                  h('option', { value: '' }, t('ocr.followDefault', { name: ocrCatalog?.activeName || 'PP-OCRv6' })),
                  (ocrCatalog?.providers || []).filter((p) => p.ready).map((p) => h('option', { key: p.id, value: p.id }, p.id === 'builtin' ? `${p.name}` : `${p.name}（${t('ocr.cloudTag')}）`)),
                ),
                h(Icon, { name: 'chevron', size: 14 }),
              ),
              h('div', { className: 'rp-field-hint' }, options.mode === 'off' ? t('ocr.modeOffHint') : t('ocr.providerHint')),
              ocrError ? h('div', { className: 'rp-field-hint rp-field-error', role: 'alert' }, t('ocr.loadFailed', { msg: ocrError })) : null,
              ocrOpen ? h(OcrProviderSettings, { t, catalog: ocrCatalog, error: ocrError, onRefresh: () => { loadOcr(); onReloadModels?.(); } }) : null,
            ),
            h('div', { className: 'rp-field' },
              h('div', { className: 'rp-label-row' },
                h('span', { className: 'rp-label' }, t('label.model')),
                h('button', { type: 'button', className: 'rp-icon-text-btn', onClick: onReloadModels, title: t('model.refresh'), 'aria-label': t('a11y.refresh'), disabled: loadingInfo }, h(Icon, { name: 'refresh', size: 13 }), t('model.refresh')),
              ),
              modelsReady
                ? h('span', { className: 'rp-select-wrap' },
                    h('select', { className: 'rp-input rp-select rp-model-select', 'aria-label': t('label.model'), value: selectedValue, onChange: (e) => selectModel(e.target.value), disabled: loadingInfo },
                      selectedValue ? null : h('option', { value: '' }, loadingInfo ? t('status.connecting') : t('label.model')),
                      providers.map((group) => h('optgroup', { key: group.id, label: group.name },
                        group.models.map((model) => h('option', { key: `${model.provider}/${model.id}`, value: `${model.provider}\u0000${model.id}` }, model.name && model.name !== model.id ? `${model.name} · ${model.id}${model.unlisted ? ` (${t('model.unlisted')})` : ''}` : `${model.id}${model.unlisted ? ` (${t('model.unlisted')})` : ''}`)),
                      )),
                    ),
                    h(Icon, { name: 'chevron', size: 14 }),
                  )
                : h('div', { className: 'rp-models-empty' }, loadingInfo ? t('status.connecting') : infoError ? t('model.loadFailed', { msg: infoError }) : t('model.none')),
              infoError ? h('div', { className: 'rp-field-hint rp-field-error', role: 'alert' }, t('model.loadFailed', { msg: infoError })) : null,
              modelsReady ? h('div', { className: 'rp-field-hint' }, t('model.autoNote')) : null,
            ),
            h('div', { className: 'rp-glossary' },
              h('button', { type: 'button', className: 'rp-glossary-toggle', onClick: () => setGlossaryOpen(!glossaryOpen), 'aria-expanded': glossaryOpen ? 'true' : 'false' },
                h(Icon, { name: 'text', size: 14 }), h('span', null, t('label.glossary')), h('span', { className: `rp-chevron${glossaryOpen ? ' is-open' : ''}` }, h(Icon, { name: 'chevron', size: 14 })),
              ),
              glossaryOpen ? h('div', { className: 'rp-glossary-body' },
                h('textarea', { className: 'rp-input rp-textarea', rows: 4, maxLength: 8000, 'aria-label': t('label.glossary'), value: options.glossary, placeholder: t('glossary.placeholder'), onChange: (e) => setOption('glossary', e.target.value), spellCheck: false }),
                h('div', { className: 'rp-field-hint' }, t('glossary.hint')),
                h('div', { className: 'rp-adv-toolbar' },
                  h('div', { className: 'rp-adv-toolbar-title' }, h(Icon, { name: 'layers', size: 14 }), h('span', null, t('adv.resetTitle'))),
                  h('button', { type: 'button', className: 'rp-btn rp-btn-ghost rp-btn-small rp-adv-reset', onClick: resetAdvancedOptions, title: t('adv.resetHint'), 'aria-label': t('adv.resetHint') }, h(Icon, { name: 'refresh', size: 13 }), t('adv.reset')),
                ),
                h('div', { className: 'rp-adv-section' },
                  h('div', { className: 'rp-adv-title' }, t('adv.translationTitle')),
                  h('div', { className: 'rp-adv-grid' },
                    advancedSelect('adv.engine', transOptions.engine, (value) => setTranslationOption('engine', value), [['legacy', 'adv.engine.legacy'], ['agent', 'adv.engine.agent']]),
                    advancedSelect('adv.mode', transOptions.mode, (value) => setTranslationOption('mode', value), [['fast', 'adv.mode.fast'], ['sci', 'adv.mode.sci']]),
                    advancedSelect('adv.preparation', transOptions.preparation, (value) => setTranslationOption('preparation', value), [['off', 'adv.prep.off'], ['artifacts_only', 'adv.prep.artifacts_only'], ['terms', 'adv.prep.terms'], ['terms+style', 'adv.prep.terms+style'], ['editorial', 'adv.prep.editorial']]),
                    advancedSelect('adv.refine', transOptions.refine, (value) => setTranslationOption('refine', value), [['off', 'adv.refine.off'], ['review_only', 'adv.refine.review_only'], ['review_and_fix', 'adv.refine.review_and_fix'], ['editorial', 'adv.refine.editorial']]),
                    advancedSelect('adv.contextMode', transOptions.contextMode, (value) => setTranslationOption('contextMode', value), [['needed', 'adv.context.needed'], ['all', 'adv.context.all'], ['off', 'adv.context.off']]),
                    advancedSelect('adv.glossaryMode', transOptions.glossaryMode, (value) => setTranslationOption('glossaryMode', value), [['matched', 'adv.glossary.matched'], ['all', 'adv.glossary.all'], ['off', 'adv.glossary.off']]),
                    advancedSelect('adv.memoryMode', transOptions.memoryMode, (value) => setTranslationOption('memoryMode', value), [['matched', 'adv.memory.matched'], ['broad', 'adv.memory.broad'], ['off', 'adv.memory.off']]),
                    advancedNumber('adv.workers', transOptions.workers, (value) => setTranslationOption('workers', value), 1, 128, 1),
                    advancedNumber('adv.batchSize', transOptions.batchSize, (value) => setTranslationOption('batchSize', value), 1, 32, 1),
                    advancedSelect('adv.toc', transOptions.toc, (value) => setTranslationOption('toc', value), [['agent', 'adv.toc.agent'], ['translate', 'adv.toc.translate']]),
                    advancedSelect('adv.tables', transOptions.tables, (value) => setTranslationOption('tables', value), [['keep', 'adv.tables.keep'], ['translate', 'adv.tables.translate']]),
                  ),
                  h('div', { className: 'rp-field-hint' }, t('adv.fieldHint')),
                ),
                h('div', { className: 'rp-adv-section' },
                  h('div', { className: 'rp-adv-title' }, t('adv.renderTitle')),
                  h('div', { className: 'rp-adv-grid' },
                    advancedSelect('adv.renderEngine', renderOptions.engine, (value) => setRenderOption('engine', value), [['typst', 'adv.renderEngine.typst']]),
                    advancedSelect('adv.renderMode', renderOptions.mode, (value) => setRenderOption('mode', value), [['auto', 'adv.renderMode.auto'], ['overlay', 'adv.renderMode.overlay'], ['typst', 'adv.renderMode.typst'], ['typst_visual', 'adv.renderMode.typst_visual'], ['dual', 'adv.renderMode.dual']]),
                    advancedSelect('adv.fontUnify', renderOptions.fontUnifyMode, (value) => setRenderOption('fontUnifyMode', value), [['role_min', 'adv.fontUnify.role_min'], ['off', 'adv.fontUnify.off']]),
                    advancedSelect('adv.cleanup', renderOptions.sourceCleanupStrategy, (value) => setRenderOption('sourceCleanupStrategy', value), [['pikepdf_text_strip', 'pikepdf_text_strip'], ['typst_fill', 'typst_fill'], ['bbox_text_strip', 'bbox_text_strip'], ['legacy', 'legacy'], ['redact_restore_formulas', 'redact_restore_formulas']]),
                    advancedNumber('adv.fontScale', renderOptions.bodyFontSizeFactor, (value) => setRenderOption('bodyFontSizeFactor', value), 0.5, 1.5, 0.05),
                    advancedNumber('adv.lineHeight', renderOptions.bodyLeadingFactor, (value) => setRenderOption('bodyLeadingFactor', value), 0.7, 1.8, 0.02),
                    advancedNumber('adv.compressDpi', renderOptions.pdfCompressDpi, (value) => setRenderOption('pdfCompressDpi', value), 0, 600, 50),
                    advancedNumber('adv.compileWorkers', renderOptions.compileWorkers, (value) => setRenderOption('compileWorkers', value), 0, 32, 1),
                  ),
                ),
              ) : null,
            ),
            h('button', { type: 'button', className: 'rp-btn rp-btn-primary rp-start-btn', onClick: start, disabled: uploading || !modelsReady || !selectedValue || !file },
              uploading ? h('span', { className: 'rp-spinner rp-spinner-light' }) : h(Icon, { name: 'sparkles', size: 17 }),
              h('span', null, uploading ? t('btn.starting') : t('btn.start')),
              uploading ? null : h(Icon, { name: 'arrow', size: 16 }),
            ),
            h('div', { className: 'rp-privacy-line' },
              h('span', { className: `rp-health-dot${ocrReady ? ' is-ok' : ' is-warn'}` }),
              h('span', null, health ? (ocrReady ? t('status.ocrReady') : t('status.ocrMissing')) : healthError ? t('status.healthFailed') : t('status.connecting')),
              h('span', { className: 'rp-sep' }, '·'),
              h('span', null, modelsReady ? t('status.modelsReady', { count: modelsList.length }) : loadingInfo ? t('status.connecting') : infoError ? t('model.loadFailed', { msg: infoError }) : t('model.none')),
            ),
          ),
        ),
        h('div', { className: 'rp-setup-foot' }, h(Icon, { name: 'shield', size: 14 }), h('span', null, t('hint.local'))),
      );
    }

    // -------------------------------------------------------------- progress --
    function RunningView({ t, state }) {
      const job = state.job || {};
      const progress = job.progress || {};
      const stage = progress.stage || 'extracting';
      const overall = Math.max(0, Math.min(100, progress.overall || 0));
      const steps = [
        { id: 'extracting', label: t('steps.extract'), detail: t('steps.extractDetail') },
        { id: 'translating', label: t('steps.translate'), detail: t('steps.translateDetail') },
        { id: 'rendering', label: t('steps.render'), detail: t('steps.renderDetail') },
      ];
      const stageRank = { queued: -1, extracting: 0, translating: 1, rendering: 2, done: 3 }[stage] ?? 0;
      const heading = stage === 'translating' ? t('progress.translating') : stage === 'rendering' ? t('progress.rendering') : stage === 'queued' ? t('progress.queued') : stage === 'done' ? t('progress.done') : t('progress.extracting');
      const selection = job.selection || {};
      const otherActive = (state.taskState?.jobs || []).filter((j) => j.id !== job.id && isActiveStatus(j.status)).length;
      const cancel = async () => {
        if (!state.jobId || state.cancelling) return;
        store.set({ cancelling: true, cancelError: null });
        try {
          await apiPost(`/cancel?id=${encodeURIComponent(state.jobId)}`);
        } catch (error) {
          store.set({ cancelError: t('err.cancel', { msg: error.message || String(error) }) });
        } finally {
          store.set({ cancelling: false });
        }
      };
      return h('div', { className: 'rp-running-view' },
        h('div', { className: 'rp-running-card' },
          h('div', { className: 'rp-running-top' },
            h('div', { className: 'rp-running-doc' },
              h('div', { className: 'rp-running-fileicon' }, h(Icon, { name: 'file', size: 24 })),
              h('div', null,
                h('div', { className: 'rp-running-title' }, t('progress.title')),
                h('div', { className: 'rp-running-filename', title: job.filename }, job.filename || 'PDF'),
              ),
            ),
            h('div', { className: 'rp-running-pct' }, overall, h('span', null, '%')),
          ),
          h('div', { className: 'rp-progress-wrap', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': overall, 'aria-label': t('a11y.progress') },
            h('div', { className: 'rp-progress-track' }, h('div', { className: 'rp-progress-fill', style: { width: `${overall}%` } })),
          ),
          h('div', { className: 'rp-running-stage' }, heading),
          progress.message ? h('div', { className: 'rp-running-message' }, progress.message) : null,
          h('div', { className: 'rp-running-meta' },
            progress.currentPage ? h('span', { className: 'rp-meta-pill' }, t('progress.page', { page: progress.currentPage })) : null,
            progress.totalPages ? h('span', { className: 'rp-meta-pill' }, t('progress.pages', { count: progress.totalPages })) : null,
            progress.totalBlocks ? h('span', { className: 'rp-meta-pill' }, t('progress.blocks', { done: progress.doneBlocks || 0, total: progress.totalBlocks })) : null,
            selection.model ? h('span', { className: 'rp-meta-pill rp-meta-model', title: `${selection.provider}/${selection.model}` }, h(Icon, { name: 'sparkles', size: 12 }), `${selection.provider}/${selection.model}`) : null,
          ),
          h('div', { className: 'rp-steps' },
            steps.map((step, index) => {
              const done = stageRank > index;
              const active = stageRank === index;
              return h('div', { key: step.id, className: `rp-step${done ? ' is-done' : ''}${active ? ' is-active' : ''}` },
                h('div', { className: 'rp-step-marker' }, done ? h(Icon, { name: 'check', size: 14, strokeWidth: 2.4 }) : active ? h('span', { className: 'rp-spinner' }) : String(index + 1)),
                h('div', { className: 'rp-step-copy' }, h('div', { className: 'rp-step-label' }, step.label), h('div', { className: 'rp-step-detail' }, active && progress.totalBlocks && step.id === 'translating' ? t('progress.blocks', { done: progress.doneBlocks || 0, total: progress.totalBlocks }) : step.detail)),
              );
            }),
          ),
          state.cancelError ? h('div', { className: 'rp-inline-error', role: 'alert' }, h(Icon, { name: 'alert', size: 15 }), h('span', null, state.cancelError)) : null,
          h('div', { className: 'rp-running-foot' },
            h('span', { className: 'rp-running-hint' }, t('progress.closeHint')),
            h('div', { className: 'rp-running-actions' },
              otherActive ? h('button', { type: 'button', className: 'rp-btn rp-btn-ghost rp-btn-small', onClick: () => store.set({ phase: 'tasks' }) }, h(Icon, { name: 'history', size: 14 }), t('tasks.otherActive', { count: otherActive })) : null,
              h('button', { type: 'button', className: 'rp-btn rp-btn-ghost rp-danger-text', onClick: cancel, disabled: state.cancelling }, h(Icon, { name: 'stop', size: 14 }), state.cancelling ? t('btn.cancelling') : t('btn.cancel')),
            ),
          ),
        ),
      );
    }

    // ----------------------------------------------------------------- error --
    function ErrorView({ t, state }) {
      const cancelled = state.phase === 'cancelled';
      return h('div', { className: 'rp-state-view' },
        h('div', { className: `rp-state-card${cancelled ? ' is-cancel' : ''}` },
          h('div', { className: 'rp-state-icon' }, h(Icon, { name: cancelled ? 'stop' : 'alert', size: 28 })),
          h('h2', { className: 'rp-state-title' }, cancelled ? t('cancel.title') : t('error.title')),
          h('p', { className: 'rp-state-message' }, cancelled ? t('cancel.message') : (state.error || t('error.title'))),
          state.job?.filename ? h('div', { className: 'rp-state-file' }, h(Icon, { name: 'file', size: 14 }), h('span', null, state.job.filename)) : null,
          h('div', { className: 'rp-state-actions' },
            h('button', { type: 'button', className: 'rp-btn rp-btn-primary', onClick: () => store.set({ phase: 'setup', jobId: null, job: null, error: null, result: null }) }, h(Icon, { name: 'refresh', size: 15 }), t('btn.retry')),
            h('button', { type: 'button', className: 'rp-btn rp-btn-ghost', onClick: () => store.set({ phase: 'setup', jobId: null, job: null, error: null, result: null, file: null }) }, t('btn.newTask')),
          ),
        ),
      );
    }

    // ---------------------------------------------------------------- result --
    function ResultView({ t, state }) {
      const result = state.result;
      const pages = result?.pages || [];
      const [viewMode, setView] = [state.viewMode || 'side', (v) => store.set({ viewMode: v })];
      const selectedPage = state.selectedPage && pages.some((p) => p.pageNumber === state.selectedPage) ? state.selectedPage : pages[0]?.pageNumber;
      const page = pages.find((p) => p.pageNumber === selectedPage) || pages[0];
      const stats = result?.stats || {};
      const model = stats.model || result?.model || {};
      const warnings = result?.warnings || [];
      const showSource = viewMode !== 'target';
      const showTarget = viewMode !== 'source';
      const changePage = (n) => { store.set({ selectedPage: n }); };
      if (!page) return h(ErrorView, { t, state: { ...state, phase: 'error', error: t('err.expired') } });
      return h('div', { className: 'rp-result-view' },
        h('div', { className: 'rp-result-head' },
          h('div', { className: 'rp-result-heading' },
            h('div', { className: 'rp-result-check' }, h(Icon, { name: 'check', size: 18, strokeWidth: 2.4 })),
            h('div', null,
              h('h2', { className: 'rp-result-title' }, t('result.title')),
              h('p', { className: 'rp-result-sub' }, t('result.subtitle')),
            ),
          ),
   h('div', { className: 'rp-result-actions' },
   h('button', { type: 'button', className: 'rp-btn rp-btn-ghost rp-btn-small', onClick: () => store.set({ phase: 'setup', jobId: null, job: null, result: null, error: null }) }, t('btn.newTask')),
   result.downloads.word ? h('a', { className: 'rp-btn rp-btn-outline rp-btn-small', href: result.downloads.word, download: '' }, h(Icon, { name: 'download', size: 15 }), t('btn.downloadWord')) : null,
   result.downloads.markdown ? h('a', { className: 'rp-btn rp-btn-outline rp-btn-small', href: result.downloads.markdown, download: '' }, h(Icon, { name: 'download', size: 15 }), t('btn.downloadMd')) : null,
            h('a', { className: 'rp-btn rp-btn-primary rp-btn-small', href: result.downloads.pdf, download: '' }, h(Icon, { name: 'download', size: 15 }), t('btn.downloadPdf')),
          ),
        ),
        h('div', { className: 'rp-result-facts' },
          h('span', { className: 'rp-fact' }, h(Icon, { name: 'file', size: 13 }), result.filename),
          h('span', { className: 'rp-fact-pill' }, t('result.pagesStat', { pages: stats.pages ?? pages.length })),
          h('span', { className: 'rp-fact-pill' }, t('result.blocksStat', { blocks: stats.translatedBlocks ?? stats.totalBlocks ?? 0 })),
          h('span', { className: 'rp-fact-pill' }, t('result.timeStat', { time: formatDuration(stats.elapsedMs) })),
          h('span', { className: 'rp-fact-pill rp-fact-model' }, h(Icon, { name: 'sparkles', size: 12 }), `${model.provider || ''}/${model.model || ''}`),
          result.targetLabel ? h('span', { className: 'rp-fact-pill rp-fact-target' }, `${t('progress.target')} ${result.targetLabel}`) : null,
          stats.ocrPages?.length ? h('span', { className: 'rp-fact-pill rp-fact-ocr', title: stats.ocrPages.join(', ') }, t('result.ocrPages', { pages: stats.ocrPages.length })) : null,
          stats.upstreamEngine?.includes('translation-agent') ? h('span', { className: 'rp-fact-pill rp-fact-model' }, t('result.engineAgent')) : h('span', { className: 'rp-fact-pill' }, t('result.engineLegacy')),
          stats.refineMode && stats.refineMode !== 'off' ? h('span', { className: 'rp-fact-pill', title: stats.refineSummary?.stoppedReason || '' }, stats.refineSummary?.summary ? t('result.refineInfo', { reviewed: stats.refineSummary.summary.reviewedItems || 0, findings: stats.refineSummary.summary.findings || 0, applied: stats.refineSummary.summary.fixApplied || 0 }) : t('result.refineMissing', { mode: stats.refineMode })) : null,
          stats.renderEngine ? h('span', { className: 'rp-fact-pill' }, t('result.renderInfo', { engine: stats.renderEngine })) : null,
          stats.tokenUsage ? h('span', { className: 'rp-fact-pill rp-fact-tokens', title: t('result.tokensTitle', { input: stats.tokenUsage.inputTokens || 0, output: stats.tokenUsage.outputTokens || 0, cacheRead: stats.tokenUsage.cacheReadTokens || 0, cacheWrite: stats.tokenUsage.cacheWriteTokens || 0, reasoning: stats.tokenUsage.reasoningTokens || 0, requests: stats.tokenUsage.requests || 0 }) }, h(Icon, { name: 'sparkles', size: 12 }), t('result.tokensStat', { total: stats.tokenUsage.totalTokens || 0, input: stats.tokenUsage.inputTokens || 0, output: stats.tokenUsage.outputTokens || 0 })) : null,
        ),
        warnings.length ? h('details', { className: 'rp-warnings' },
          h('summary', null, h(Icon, { name: 'alert', size: 14 }), h('span', null, t('result.warnings', { count: warnings.length }))),
          h('div', { className: 'rp-warnings-body' }, h('p', null, t('result.warningHint')), h('ul', null, warnings.slice(0, 12).map((w, i) => h('li', { key: i }, w))), warnings.length > 12 ? h('p', null, `… +${warnings.length - 12}`) : null),
        ) : null,
        h('div', { className: 'rp-result-body' },
          h('div', { className: 'rp-viewer' },
            h('div', { className: 'rp-viewer-toolbar' },
              h('div', { className: 'rp-page-pills', role: 'tablist', 'aria-label': t('result.pageLabel', { page: '…' }) },
                pages.map((p) => h('button', { key: p.pageNumber, type: 'button', role: 'tab', 'aria-selected': p.pageNumber === page.pageNumber ? 'true' : 'false', 'aria-label': t('a11y.page', { page: p.pageNumber }), className: `rp-page-pill${p.pageNumber === page.pageNumber ? ' is-active' : ''}`, onClick: () => changePage(p.pageNumber) }, `${p.pageNumber}`, p.usedOcr ? h('span', { className: 'rp-page-ocr' }, 'OCR') : null)),
              ),
              h('div', { className: 'rp-view-tabs', role: 'tablist' },
                [['side', 'result.view.side'], ['target', 'result.view.target'], ['source', 'result.view.source']].map(([value, labelKey]) => h('button', { key: value, type: 'button', role: 'tab', 'aria-selected': viewMode === value ? 'true' : 'false', className: `rp-view-tab${viewMode === value ? ' is-active' : ''}`, onClick: () => setView(value) }, t(labelKey))),
              ),
            ),
            h('div', { className: 'rp-paper-stage' },
              h('div', { className: `rp-pages${viewMode === 'side' ? ' is-side' : ' is-single'}` },
                showSource ? h('figure', { className: 'rp-paper-figure', key: `src-${page.pageNumber}` },
                  h('figcaption', { className: 'rp-figure-label' }, t('result.viewerSource')),
                  h('div', { className: 'rp-paper' }, h('img', { src: page.sourceImageUrl, alt: t('result.sourcePreviewAlt', { page: page.pageNumber }), draggable: false })),
                ) : null,
                showTarget ? h('figure', { className: 'rp-paper-figure', key: `tgt-${page.pageNumber}` },
                  h('figcaption', { className: 'rp-figure-label rp-figure-label-target' }, t('result.viewerTarget')),
                  h('div', { className: 'rp-paper' }, h('img', { src: page.translatedImageUrl, alt: t('result.targetPreviewAlt', { page: page.pageNumber }), draggable: false })),
                ) : null,
              ),
            ),
            h('div', { className: 'rp-viewer-foot' }, h(Icon, { name: 'scan', size: 13 }), t('result.footer')),
          ),
          h('aside', { className: 'rp-inspector' },
            h('div', { className: 'rp-inspector-head' },
              h('div', { className: 'rp-inspector-title' }, t('result.inspector')),
              h('div', { className: 'rp-inspector-count' }, t('result.inspectorCount', { count: page.blocks.length })),
            ),
            h('div', { className: 'rp-inspector-list' },
              page.blocks.length === 0 ? h('div', { className: 'rp-inspector-empty' }, t('result.noBlocks')) : page.blocks.map((block) => h('div', { key: block.id, className: `rp-pair${block.kind === 'heading' ? ' is-heading' : ''}` },
                h('div', { className: 'rp-pair-label' }, `${block.kind === 'heading' ? t('result.headingTag') : t('result.sourceLabel')} · ${block.id}`),
                h('p', { className: 'rp-pair-source', lang: 'und' }, block.text),
                h('div', { className: 'rp-pair-divider' }, h(Icon, { name: 'arrow', size: 11 })),
                h('p', { className: 'rp-pair-target', lang: 'und' }, block.translation || block.text),
              )),
            ),
          ),
        ),
      );
    }

    // ------------------------------------------------------------ task center --
    function formatTaskTime(ts) {
      if (!Number.isFinite(ts)) return '';
      try {
        const lang = (typeof document !== 'undefined' && document.documentElement.lang || '').toLowerCase();
        return new Intl.DateTimeFormat(lang.startsWith('en') ? 'en-US' : 'zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ts));
      } catch { return new Date(ts).toLocaleString(); }
    }

    function TaskCenterView({ t, refreshTasks }) {
      const state = useStore();
      const ts = state.taskState || {};
      const jobs = ts.jobs || [];
      const limits = ts.limits || {};
      const filter = ts.filter || 'all';
      const [confirmClear, setConfirmClear] = useState(false);
      const [confirmId, setConfirmId] = useState(null);
      const busy = Boolean(ts.actionId);
      const runningCount = jobs.filter((j) => ['extracting', 'translating', 'rendering'].includes(j.status)).length;
      const queuedCount = jobs.filter((j) => j.status === 'queued').length;
      const activeCount = runningCount + queuedCount;
      const doneCount = jobs.filter((j) => j.status === 'done').length;
      const failedCount = jobs.filter((j) => j.status === 'error' || j.status === 'cancelled').length;
      const counts = { all: jobs.length, active: activeCount, done: doneCount, failed: failedCount };
      const filters = [['all', 'tasks.filter.all'], ['active', 'tasks.filter.active'], ['done', 'tasks.filter.done'], ['failed', 'tasks.filter.failed']];
      const visible = jobs.filter((job) => {
        if (filter === 'active') return isActiveStatus(job.status);
        if (filter === 'done') return job.status === 'done';
        if (filter === 'failed') return job.status === 'error' || job.status === 'cancelled';
        return true;
      });
      const doAction = async (id, task) => {
        if (busy) return;
        store.setTasks({ actionId: id, actionError: null });
        try {
          await task();
          if (refreshTasks) await refreshTasks();
        } catch (error) {
          store.setTasks({ actionError: error?.message || String(error) });
        } finally {
          store.setTasks({ actionId: null });
        }
      };
      const openTask = (id) => doAction(id, async () => {
        const data = await apiGet(`/job?id=${encodeURIComponent(id)}&include=result`);
        const job = data.job;
        if (!job) throw new Error(t('tasks.loadFailed'));
        if (job.status === 'done') {
          const pages = job.pages || [];
          store.set({ phase: 'done', jobId: job.id, job, result: job, error: null, selectedPage: pages[0]?.pageNumber, viewMode: 'side', file: null, cancelling: false, cancelError: null });
        } else if (job.status === 'error' || job.status === 'cancelled') {
          store.set({ phase: job.status, jobId: job.id, job, result: null, error: job.error || null, cancelling: false, cancelError: null });
        } else {
          store.set({ phase: 'running', jobId: job.id, job, result: null, error: null, cancelling: false, cancelError: null });
        }
      });
      const cancelTask = (id) => doAction(id, async () => { await apiPost(`/cancel?id=${encodeURIComponent(id)}`); });
      const deleteTask = (id) => doAction(id, async () => { await apiPost(`/delete?id=${encodeURIComponent(id)}`); setConfirmId(null); });
      const clearHistory = () => doAction('clear', async () => { await apiPost('/clear-history'); setConfirmClear(false); });
      const newTask = () => store.set({ phase: 'setup', jobId: null, job: null, result: null, error: null, cancelling: false, cancelError: null });
      return h('div', { className: 'rp-tasks-view' },
        h('div', { className: 'rp-tasks-top' },
          h('div', null,
            h('div', { className: 'rp-tasks-eyebrow' }, h(Icon, { name: 'history', size: 14 }), t('tasks.eyebrow')),
            h('h2', { className: 'rp-tasks-heading' }, t('tasks.title')),
            h('p', { className: 'rp-tasks-sub' }, t('tasks.subtitle')),
          ),
          h('div', { className: 'rp-tasks-top-actions' },
            h('button', { type: 'button', className: 'rp-btn rp-btn-ghost rp-btn-small', disabled: busy || ts.loading, onClick: () => refreshTasks && refreshTasks(), title: t('tasks.refresh') }, h(Icon, { name: 'refresh', size: 14 }), t('tasks.refresh')),
            h('button', { type: 'button', className: 'rp-btn rp-btn-ghost rp-btn-small rp-danger-text', disabled: busy || doneCount + failedCount === 0, onClick: () => { setConfirmClear(true); setConfirmId(null); } }, h(Icon, { name: 'trash', size: 14 }), t('tasks.clear')),
            h('button', { type: 'button', className: 'rp-btn rp-btn-primary rp-btn-small', disabled: busy, onClick: newTask }, h(Icon, { name: 'sparkles', size: 14 }), t('btn.newTask')),
          ),
        ),
        h('div', { className: 'rp-tasks-capacity' },
        h('div', { className: 'rp-capacity-pill is-running' }, h(Icon, { name: 'layers', size: 14 }), h('strong', null, runningCount), h('span', null, t('tasks.runningNow', { max: limits.maxParallelJobs || 16 }))),
          h('div', { className: 'rp-capacity-pill is-queued' }, h(Icon, { name: 'history', size: 14 }), h('strong', null, queuedCount), h('span', null, t('tasks.queuedNow'))),
          h('div', { className: 'rp-capacity-pill is-done' }, h(Icon, { name: 'check', size: 14 }), h('strong', null, doneCount), h('span', null, t('tasks.doneNow'))),
        h('div', { className: 'rp-capacity-note' }, t('tasks.capacityNote', { max: limits.maxParallelJobs || 16, queueMax: limits.maxUnfinishedJobs || 128 })),
        ),
        h('div', { className: 'rp-tasks-tabs', role: 'tablist', 'aria-label': t('tasks.title') },
          filters.map(([value, labelKey]) => h('button', {
            key: value, type: 'button', role: 'tab', 'aria-selected': filter === value ? 'true' : 'false',
            className: `rp-tasks-tab${filter === value ? ' is-active' : ''}`, onClick: () => { store.setTasks({ filter: value, actionError: null }); setConfirmId(null); },
          }, t(labelKey), h('span', { className: 'rp-tasks-tab-count' }, counts[value]))),
        ),
        ts.error ? h('div', { className: 'rp-inline-error', role: 'alert' }, h(Icon, { name: 'alert', size: 15 }), h('span', null, t('tasks.refreshFailed', { msg: ts.error }))) : null,
        ts.actionError ? h('div', { className: 'rp-inline-error', role: 'alert' }, h(Icon, { name: 'alert', size: 15 }), h('span', null, ts.actionError)) : null,
        confirmClear ? h('div', { className: 'rp-tasks-confirm-banner', role: 'alertdialog', 'aria-label': t('tasks.clearConfirmTitle') },
          h('div', null, h('strong', null, t('tasks.clearConfirmTitle')), h('p', null, t('tasks.clearConfirmBody', { count: doneCount + failedCount }))),
          h('div', { className: 'rp-tasks-confirm-actions' },
            h('button', { type: 'button', className: 'rp-btn rp-btn-ghost rp-btn-small', disabled: busy, onClick: () => setConfirmClear(false) }, t('tasks.keep')),
            h('button', { type: 'button', className: 'rp-btn rp-btn-danger rp-btn-small', disabled: busy, onClick: clearHistory }, busy ? t('tasks.clearing') : t('tasks.clearConfirm')),
          ),
        ) : null,
        h('div', { className: 'rp-tasks-list' },
          !ts.loaded && jobs.length === 0 ? h('div', { className: 'rp-tasks-empty' }, h('span', { className: 'rp-spinner' }), h('span', null, t('status.connecting'))) : null,
          ts.loaded && visible.length === 0 ? h('div', { className: 'rp-tasks-empty' },
            h('div', { className: 'rp-tasks-empty-icon' }, h(Icon, { name: filter === 'active' ? 'layers' : 'history', size: 26 })),
            h('h3', null, jobs.length === 0 ? t('tasks.emptyTitle') : t('tasks.emptyFilterTitle')),
            h('p', null, jobs.length === 0 ? t('tasks.emptyBody') : t('tasks.emptyFilterBody')),
            jobs.length === 0 ? h('button', { type: 'button', className: 'rp-btn rp-btn-primary rp-btn-small', onClick: newTask }, h(Icon, { name: 'upload', size: 14 }), t('tasks.emptyAction')) : null,
          ) : null,
          visible.map((job) => {
            const active = isActiveStatus(job.status);
            const progress = job.progress || {};
            const pct = Math.max(0, Math.min(100, Number(progress.overall) || 0));
            const stats = job.stats || {};
            const selection = job.selection || {};
            const modelText = selection.provider && selection.model ? `${selection.provider}/${selection.model}` : '';
            const downloading = ts.actionId === job.id;
            const statusLabel = t(`tasks.status.${job.status}`);
            return h('article', { key: job.id, className: `rp-task-card is-${job.status}`, 'aria-label': `${job.filename} · ${statusLabel}` },
              h('div', { className: 'rp-task-head' },
                h('div', { className: 'rp-task-icon' }, h(Icon, { name: job.status === 'done' ? 'check' : job.status === 'error' ? 'alert' : job.status === 'cancelled' ? 'stop' : 'file', size: 22 })),
                h('div', { className: 'rp-task-copy' },
                  h('div', { className: 'rp-task-name-row' },
                    h('div', { className: 'rp-task-name', title: job.filename }, job.filename),
                    h('span', { className: `rp-task-badge is-${job.status}` }, ['extracting', 'translating', 'rendering'].includes(job.status) ? h('span', { className: 'rp-spinner rp-spinner-tiny' }) : null, statusLabel),
                  ),
                  h('div', { className: 'rp-task-meta' },
                    h('span', null, h(Icon, { name: 'history', size: 12 }), formatTaskTime(job.createdAt)),
                    modelText ? h('span', { title: modelText }, h(Icon, { name: 'sparkles', size: 12 }), modelText) : null,
                    job.pagesRequested ? h('span', null, t('tasks.pages', { pages: job.pagesRequested })) : null,
                    job.source === 'agent-tool' ? h('span', { className: 'rp-task-source-tag' }, h(Icon, { name: 'scan', size: 12 }), t('tasks.sourceTool')) : null,
                    job.tokenUsage ? h('span', { title: t('result.tokensTitle', { input: job.tokenUsage.inputTokens || 0, output: job.tokenUsage.outputTokens || 0, cacheRead: job.tokenUsage.cacheReadTokens || 0, cacheWrite: job.tokenUsage.cacheWriteTokens || 0, reasoning: job.tokenUsage.reasoningTokens || 0, requests: job.tokenUsage.requests || 0 }) }, h(Icon, { name: 'sparkles', size: 12 }), t('result.tokensStatShort', { total: job.tokenUsage.totalTokens || 0 })) : null,
                  ),
                ),
                h('div', { className: 'rp-task-buttons' },
                  h('button', { type: 'button', className: 'rp-btn rp-btn-outline rp-btn-small', disabled: busy, onClick: () => openTask(job.id) }, downloading ? h('span', { className: 'rp-spinner rp-spinner-tiny' }) : h(Icon, { name: active ? 'arrow' : 'file', size: 14 }), active ? t('tasks.viewProgress') : job.status === 'done' ? t('tasks.viewResult') : t('tasks.viewDetail')),
                  active ? h('button', { type: 'button', className: 'rp-btn rp-btn-ghost rp-btn-small rp-danger-text', disabled: busy || downloading, onClick: () => cancelTask(job.id) }, h(Icon, { name: 'stop', size: 13 }), t('btn.cancel')) : h('button', { type: 'button', className: 'rp-icon-only-btn', disabled: busy, onClick: () => { setConfirmId(job.id); setConfirmClear(false); }, title: t('tasks.delete'), 'aria-label': t('tasks.delete') }, h(Icon, { name: 'trash', size: 15 })),
                ),
              ),
              active ? h('div', { className: 'rp-task-progress' },
                h('div', { className: 'rp-task-progress-head' }, h('span', null, progress.message || statusLabel), h('strong', null, `${pct}%`)),
                h('div', { className: 'rp-task-progress-track', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct }, h('div', { className: 'rp-task-progress-fill', style: { width: `${pct}%` } })),
                job.queuePosition ? h('div', { className: 'rp-task-queue-note' }, t('tasks.queuePosition', { pos: job.queuePosition })) : null,
              ) : null,
              job.status === 'done' ? h('div', { className: 'rp-task-result' },
                h('div', { className: 'rp-task-result-stats' },
                  h('span', null, t('result.pagesStat', { pages: stats.pages ?? (job.progress?.totalPages || 0) })),
                  h('span', null, t('result.blocksStat', { blocks: stats.translatedBlocks ?? stats.totalBlocks ?? 0 })),
                  stats.elapsedMs !== undefined ? h('span', null, t('result.timeStat', { time: formatDuration(stats.elapsedMs) })) : null,
                  stats.tokenUsage ? h('span', { title: t('result.tokensTitle', { input: stats.tokenUsage.inputTokens || 0, output: stats.tokenUsage.outputTokens || 0, cacheRead: stats.tokenUsage.cacheReadTokens || 0, cacheWrite: stats.tokenUsage.cacheWriteTokens || 0, reasoning: stats.tokenUsage.reasoningTokens || 0, requests: stats.tokenUsage.requests || 0 }) }, t('result.tokensStatShort', { total: stats.tokenUsage.totalTokens || 0 })) : null,
                ),
                h('div', { className: 'rp-task-downloads' },
                  h('a', { className: 'rp-btn rp-btn-ghost rp-btn-small', href: `${API}/file?job=${encodeURIComponent(job.id)}&kind=pdf`, download: '' }, h(Icon, { name: 'download', size: 13 }), 'PDF'),
                  stats.hasWord ? h('a', { className: 'rp-btn rp-btn-ghost rp-btn-small', href: `${API}/file?job=${encodeURIComponent(job.id)}&kind=word`, download: '' }, h(Icon, { name: 'download', size: 13 }), 'Word') : null,
                  h('a', { className: 'rp-btn rp-btn-ghost rp-btn-small', href: `${API}/file?job=${encodeURIComponent(job.id)}&kind=markdown`, download: '' }, h(Icon, { name: 'download', size: 13 }), 'Markdown'),
                ),
              ) : null,
              job.status === 'error' || job.status === 'cancelled' ? h('div', { className: 'rp-task-error' }, h(Icon, { name: job.status === 'cancelled' ? 'stop' : 'alert', size: 14 }), h('span', null, job.error || t('cancel.message'))) : null,
              confirmId === job.id ? h('div', { className: 'rp-task-delete-confirm', role: 'alertdialog', 'aria-label': t('tasks.deleteConfirmTitle') },
                h('span', null, t('tasks.deleteConfirm', { name: job.filename })),
                h('div', { className: 'rp-tasks-confirm-actions' },
                  h('button', { type: 'button', className: 'rp-btn rp-btn-ghost rp-btn-small', disabled: busy, onClick: () => setConfirmId(null) }, t('tasks.keep')),
                  h('button', { type: 'button', className: 'rp-btn rp-btn-danger rp-btn-small', disabled: busy, onClick: () => deleteTask(job.id) }, t('tasks.deleteConfirm')),
                ),
              ) : null,
            );
          }),
        ),
        h('div', { className: 'rp-tasks-foot' }, h(Icon, { name: 'shield', size: 14 }), h('span', null, t('tasks.retention', { limit: limits.maxHistoryJobs || 50, days: limits.historyTtlDays || 30 }))),
      );
    }

    // -------------------------------------------------------------- workspace --
    function Workspace(props) {
      const state = useStore();
      const t = useMemo(() => makeT(props.t), [props.t]);
      const tRef = useRef(t);
      tRef.current = t;
      const [health, setHealth] = useState(null);
      const [healthError, setHealthError] = useState(null);
      const [models, setModels] = useState(null);
      const [loadingInfo, setLoadingInfo] = useState(false);
      const [infoError, setInfoError] = useState(null);
      const [pollError, setPollError] = useState(null);
      const [reloadTick, setReloadTick] = useState(0);
      const refreshTasks = useCallback(async () => {
        try {
          const data = await apiGet('/history');
          store.setTasks({ jobs: data.jobs || [], limits: data.limits || null, loaded: true, error: null });
        } catch (error) {
          store.setTasks({ loaded: true, error: error?.message || String(error) });
        }
      }, []);
      const close = useCallback(() => {
        if (uploadController) { uploadController.abort(); uploadController = null; }
        store.set({ open: false, uploading: false });
      }, []);

      const loadInfo = useCallback(() => {
        let cancelled = false;
        setLoadingInfo(true);
        setInfoError(null);
        setHealthError(null);
        Promise.all([
          apiGet('/health').catch((error) => ({ ok: false, error: error.message })),
          apiGet(`/models?sessionId=${encodeURIComponent(state.sessionId || '')}`).catch((error) => ({ ok: false, error: error.message })),
        ]).then(([healthData, modelsData]) => {
          if (cancelled) return;
          if (healthData && healthData.ok) setHealth(healthData);
          else { setHealth(null); setHealthError(healthData?.error || healthData?.message || 'network error'); }
          if (modelsData && modelsData.ok) {
            setModels(modelsData);
            const current = store.state.options;
            const list = modelsData.models || [];
            const stillAvailable = list.some((m) => m.provider === current.provider && m.id === current.model);
            if (!stillAvailable) {
              const next = modelsData.default
                ? { provider: modelsData.default.provider, model: modelsData.default.model }
                : { provider: '', model: '' };
              if (next.provider !== current.provider || next.model !== current.model) {
                store.set({ options: { ...current, ...next } });
              }
            }
          } else {
            setInfoError(modelsData?.error || modelsData?.message || 'network error');
          }
        }).finally(() => { if (!cancelled) setLoadingInfo(false); });
        return () => { cancelled = true; };
      }, [state.sessionId]);

      useEffect(() => {
        if (!state.open) return undefined;
        return loadInfo();
      }, [state.open, reloadTick, loadInfo]);

      // Task center list is shared by the whole workspace and refreshed while
      // the workbench is open, including while viewing a result/history task.
      useEffect(() => {
        if (!state.open) return undefined;
        let stopped = false;
        let timer = null;
        const tick = async () => {
          if (stopped) return;
          await refreshTasks();
          if (!stopped) timer = setTimeout(tick, 1500);
        };
        timer = setTimeout(tick, 200);
        return () => { stopped = true; clearTimeout(timer); };
      }, [state.open, refreshTasks]);

      useEffect(() => {
        if (!state.open) return undefined;
        const onKey = (event) => {
          if (event.isComposing || event.keyCode === 229) return;
          if (event.key === 'Escape') close();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
      }, [state.open, close]);

      // Poll while open and running. The job keeps executing on the Host even
      // if the window is closed; reopening restarts this same polling effect.
      useEffect(() => {
        if (!state.open || !state.jobId) return undefined;
        if (state.phase !== 'running') return undefined;
        let stopped = false;
        let timer = null;
        const id = state.jobId;
        const tick = async () => {
          if (stopped) return;
          try {
            const data = await apiGet(`/job?id=${encodeURIComponent(id)}`);
            if (stopped) return;
            setPollError(null);
            const job = data.job;
            if (job.status === 'done') {
              try {
                const full = await apiGet(`/job?id=${encodeURIComponent(id)}&include=result`);
                if (stopped) return;
                const pages = full.job.pages || [];
                store.set({ job: full.job, result: full.job, phase: 'done', selectedPage: pages[0]?.pageNumber, viewMode: 'side', file: null, cancelling: false });
                return;
              } catch (error) {
                if (stopped) return;
                setPollError(tRef.current('err.poll', { msg: error.message }));
              }
            } else if (job.status === 'error' || job.status === 'cancelled') {
              store.set({ job, phase: job.status === 'cancelled' ? 'cancelled' : 'error', error: job.error || null, cancelling: false });
              return;
            } else {
              if (store.state.job?.updatedAt !== job.updatedAt || store.state.job?.progress?.message !== job.progress?.message) store.set({ job });
            }
          } catch (error) {
            if (stopped) return;
            if (/not found|expired|404/i.test(error.message || '')) {
              store.set({ phase: 'error', error: tRef.current('err.expired') });
              return;
            }
            setPollError(tRef.current('err.poll', { msg: error.message }));
          }
          if (!stopped) timer = setTimeout(tick, 1000);
        };
        timer = setTimeout(tick, 100);
        return () => { stopped = true; clearTimeout(timer); };
      }, [state.open, state.jobId, state.phase, state.sessionId]);

      if (!state.open) return null;
      const ocrReady = health?.ocr?.detReady && health?.ocr?.recReady;
      const modelCount = models?.models?.length || 0;
      const taskJobs = state.taskState?.jobs || [];
      const activeTaskCount = taskJobs.filter((job) => isActiveStatus(job.status)).length;
      const content = state.phase === 'tasks' ? h(TaskCenterView, { t, refreshTasks })
        : state.phase === 'running' ? h(RunningView, { t, state })
        : state.phase === 'done' ? h(ResultView, { t, state })
        : state.phase === 'error' || state.phase === 'cancelled' ? h(ErrorView, { t, state })
        : h(SetupView, { t, state, models, health, healthError, infoError, loadingInfo, onReloadModels: () => setReloadTick((x) => x + 1) });
      return h('div', { className: 'rp-backdrop', onMouseDown: (event) => { if (event.button === 0 && event.target === event.currentTarget) close(); } },
        h('div', { className: `rp-sheet rp-phase-${state.phase}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': 'RetainPDF · ' + t('brand.tag') },
          h('header', { className: 'rp-header' },
            h('div', { className: 'rp-brand' },
              h('div', { className: 'rp-brand-mark' }, h(LogoMark, { size: 34 })),
              h('div', { className: 'rp-brand-copy' },
                h('div', { className: 'rp-brand-line' }, h('span', { className: 'rp-brand-name' }, 'RetainPDF'), h('span', { className: 'rp-brand-badge' }, 'for DeepSeek Harness')),
                h('div', { className: 'rp-brand-sub' }, t('brand.tag')),
              ),
            ),
            h('div', { className: 'rp-header-right' },
              h('button', {
                type: 'button', className: `rp-tasks-toggle${state.phase === 'tasks' ? ' is-active' : ''}`,
                onClick: () => store.set({ phase: state.phase === 'tasks' ? 'setup' : 'tasks' }),
                title: t('tasks.open'), 'aria-label': `${t('tasks.title')} (${taskJobs.length})`, 'aria-pressed': state.phase === 'tasks' ? 'true' : 'false',
              },
                h(Icon, { name: 'history', size: 15 }),
                h('span', { className: 'rp-tasks-toggle-label' }, t('tasks.title')),
                activeTaskCount ? h('span', { className: 'rp-tasks-live-count', title: t('tasks.activeCount', { count: activeTaskCount }) }, activeTaskCount) : (taskJobs.length ? h('span', { className: 'rp-tasks-total-count' }, taskJobs.length) : null),
              ),
              h('div', { className: 'rp-status-chip' },
                h('span', { className: `rp-health-dot${health ? (ocrReady ? ' is-ok' : ' is-warn') : healthError ? ' is-warn' : ' is-idle'}` }),
                h('span', { className: 'rp-status-text' }, health ? (ocrReady ? t('status.ocrReady') : t('status.ocrMissing')) : healthError ? t('status.healthFailed') : t('status.connecting')),
                h('span', { className: 'rp-sep' }, '·'),
                h('span', { className: 'rp-status-text' }, models ? (modelCount ? t('status.modelsReady', { count: modelCount }) : t('model.none')) : loadingInfo ? t('status.connecting') : infoError ? t('status.modelsFailed') : t('model.none')),
              ),
              h('button', { type: 'button', className: 'rp-close-btn', autoFocus: true, onClick: close, title: t('btn.close'), 'aria-label': t('a11y.close') }, h(Icon, { name: 'close', size: 18 })),
            ),
          ),
          h('div', { className: 'rp-sheet-body' },
            content,
            pollError && state.phase === 'running' ? h('div', { className: 'rp-toast-error', role: 'alert' }, pollError) : null,
          ),
        ),
      );
    }

    // ----------------------------------------------------------------- style --
    const CSS = `
.rp-launcher{display:inline-flex;align-items:center;justify-content:center;flex:none;width:32px;height:32px;padding:0;border:1px solid transparent;border-radius:9px;background:transparent;color:var(--dsw-alias-label-secondary,#667085);font:inherit;line-height:0;cursor:pointer;transition:background .16s ease,border-color .16s ease}
.rp-launcher:hover,.rp-launcher[aria-expanded="true"]{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12));border-color:var(--dsw-alias-border-l1,rgba(127,127,127,.18))}
.rp-launcher:focus-visible,.rp-close-btn:focus-visible,.rp-btn:focus-visible,.rp-dropzone:focus-visible,.rp-segment-btn:focus-visible,.rp-page-pill:focus-visible,.rp-view-tab:focus-visible,.rp-icon-text-btn:focus-visible,.rp-glossary-toggle:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#2563eb);outline-offset:2px}
.rp-launcher-icon{position:relative;display:inline-flex;width:26px;height:26px;line-height:0}
.rp-launcher .rp-logo{flex:none;width:26px;height:26px;border-radius:6px;display:block;box-shadow:0 1px 2px rgba(15,23,42,.14)}
.rp-launcher-live{position:absolute;top:-2px;right:-2px;width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-state-success-primary,#16a36a);box-shadow:0 0 0 2px var(--dsw-alias-bg-base,#15171a),0 0 0 4px color-mix(in srgb,var(--dsw-alias-state-success-primary,#16a36a) 22%,transparent);animation:rpPulse 1.4s ease-in-out infinite}
.rp-backdrop{--rp-teal:#146f80;--rp-teal-deep:#0f5666;--rp-coral:#e65f45;position:fixed;inset:0;z-index:2147480000;display:flex;align-items:center;justify-content:center;padding:22px;background:rgba(7,18,28,.52);-webkit-backdrop-filter:blur(7px) saturate(.9);backdrop-filter:blur(7px) saturate(.9);animation:rpFade .16s ease;box-sizing:border-box;font-family:inherit;color:var(--dsw-alias-label-primary,#182230)}
.rp-backdrop *,.rp-backdrop *::before,.rp-backdrop *::after{box-sizing:border-box}
.rp-sheet{width:min(1280px,100%);height:min(880px,100%);min-height:0;display:flex;flex-direction:column;overflow:hidden;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.35));border-radius:24px;background:var(--dsw-alias-bg-overlay,var(--dsw-alias-bg-layer-1,#fff));box-shadow:0 32px 90px rgba(2,12,22,.46),0 2px 0 rgba(255,255,255,.35) inset;animation:rpRise .22s cubic-bezier(.2,.75,.25,1);color:var(--dsw-alias-label-primary,#182230)}
.rp-header{flex:none;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:16px 22px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.22));background:color-mix(in srgb,var(--dsw-alias-bg-layer-1,#fff) 90%,var(--dsw-alias-brand-primary,#16697a) 10%)}
.rp-brand{display:flex;align-items:center;gap:11px;min-width:0}
.rp-brand-mark{display:flex;flex:none;filter:drop-shadow(0 4px 9px rgba(11,48,64,.22))}
.rp-brand-copy{display:flex;flex-direction:column;gap:3px;min-width:0}
.rp-brand-line{display:flex;align-items:baseline;gap:9px;flex-wrap:wrap}
.rp-brand-name{font-size:19px;font-weight:700;letter-spacing:.01em;line-height:1.1}
.rp-brand-badge{font-size:10.5px;font-weight:600;letter-spacing:.02em;padding:2px 7px;border-radius:99px;color:var(--dsw-alias-label-secondary,#667085);background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.1));border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.2));white-space:nowrap}
.rp-brand-sub{font-size:12px;color:var(--dsw-alias-label-secondary,#667085);letter-spacing:.02em}
.rp-header-right{display:flex;align-items:center;gap:12px;flex:none}
.rp-status-chip{display:flex;align-items:center;gap:7px;font-size:11.5px;color:var(--dsw-alias-label-secondary,#667085);padding:6px 11px;border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.2));border-radius:99px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1,#fff) 78%,transparent);white-space:nowrap}
.rp-status-text{white-space:nowrap}
.rp-health-dot{width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-state-idle-primary,#98a2b3);flex:none}
.rp-health-dot.is-ok{background:var(--dsw-alias-state-success-primary,#12a36b);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-state-success-primary,#12a36b) 20%,transparent)}
.rp-health-dot.is-warn{background:var(--dsw-alias-state-warn-primary,#f59e0b)}
.rp-sep{opacity:.5}
.rp-close-btn{width:34px;height:34px;display:inline-flex;align-items:center;justify-content:center;border-radius:10px;border:1px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary,#667085);cursor:pointer;transition:background .15s ease,color .15s ease}
.rp-close-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.14));color:var(--dsw-alias-label-primary,#182230)}
.rp-sheet-body{flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column;position:relative;background:var(--dsw-alias-bg-layer-1,#fff)}
.rp-setup-scroll{flex:1;min-height:0;overflow:auto;padding:20px 24px 14px;display:flex;flex-direction:column;gap:16px;scrollbar-width:thin}
.rp-hero{position:relative;display:flex;align-items:center;justify-content:space-between;gap:24px;overflow:hidden;border-radius:18px;padding:21px 26px;min-height:136px;border:1px solid color-mix(in srgb,var(--rp-teal) 24%,var(--dsw-alias-border-l1,transparent));background:linear-gradient(118deg,color-mix(in srgb,var(--rp-teal) 13%,var(--dsw-alias-bg-layer-1,#fff)) 0%,var(--dsw-alias-bg-layer-1,#fff) 56%,color-mix(in srgb,var(--rp-coral) 9%,var(--dsw-alias-bg-layer-1,#fff)) 100%)}
.rp-hero::before{content:"";position:absolute;right:84px;top:-100px;width:260px;height:260px;border-radius:50%;border:1px solid color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 14%,transparent);pointer-events:none}
.rp-hero::after{content:"";position:absolute;right:26px;bottom:-120px;width:230px;height:230px;border-radius:50%;background:color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 7%,transparent);pointer-events:none}
.rp-hero-copy{position:relative;z-index:1;max-width:760px;display:flex;flex-direction:column;gap:7px}
.rp-eyebrow{font-size:10px;font-weight:700;letter-spacing:.16em;color:color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 78%,var(--dsw-alias-label-primary,#182230));opacity:.95}
.rp-hero-title{margin:0;font-size:clamp(22px,2.3vw,29px);line-height:1.18;font-weight:720;letter-spacing:-.015em;color:var(--dsw-alias-label-primary,#182230)}
.rp-hero-sub{margin:1px 0 3px;font-size:13px;line-height:1.62;color:var(--dsw-alias-label-secondary,#667085);max-width:700px}
.rp-feature-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:2px}
.rp-feature{display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:600;padding:3px 9px;border-radius:99px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1,#fff) 80%,transparent);border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.22));color:var(--dsw-alias-label-secondary,#667085)}
.rp-feature svg{color:var(--dsw-alias-brand-primary,#16697a)}
.rp-hero-art{position:relative;width:144px;height:110px;flex:none;z-index:1;margin-right:6px}
.rp-art-card{position:absolute;width:82px;height:102px;border-radius:10px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.3));box-shadow:0 12px 26px rgba(12,42,58,.16);background:var(--dsw-alias-bg-layer-1,#fff)}
.rp-art-back{right:4px;top:4px;transform:rotate(8deg);background:color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 12%,var(--dsw-alias-bg-layer-1,#fff))}
.rp-art-front{left:8px;top:1px;transform:rotate(-4deg);padding:15px 11px;display:flex;flex-direction:column;gap:7px}
.rp-art-line{height:5px;border-radius:99px;background:var(--dsw-alias-border-l2,rgba(127,127,127,.34))}
.rp-art-line.rp-art-title{height:7px;width:62%;background:var(--dsw-alias-brand-primary,#16697a);opacity:.8;margin-bottom:2px}
.rp-art-badge{margin-top:auto;align-self:flex-end;display:flex;filter:drop-shadow(0 5px 8px rgba(12,42,58,.22))}
.rp-setup-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.08fr);gap:18px;align-items:stretch}
.rp-setup-main{display:flex;flex-direction:column;gap:10px;min-width:0}
.rp-setup-panel{display:flex;flex-direction:column;gap:12px;min-width:0;padding:16px 17px;border-radius:16px;border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.22));background:color-mix(in srgb,var(--dsw-alias-bg-layer-2,rgba(127,127,127,.06)) 72%,var(--dsw-alias-bg-layer-1,#fff))}
.rp-hidden-input{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}
.rp-dropzone{flex:1;min-height:214px;width:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:7px;padding:24px 18px;border-radius:16px;border:1.5px dashed color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 38%,var(--dsw-alias-border-l2,rgba(127,127,127,.32)));background:radial-gradient(circle at 50% 32%,color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 7%,transparent),transparent 58%),var(--dsw-alias-bg-layer-2,rgba(127,127,127,.05));color:var(--dsw-alias-label-primary,#182230);font:inherit;cursor:pointer;transition:border-color .16s ease,background .16s ease,transform .16s ease}
.rp-dropzone:hover,.rp-dropzone.is-dragging{border-color:var(--dsw-alias-brand-primary,#16697a);background:color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 9%,var(--dsw-alias-bg-layer-1,#fff));transform:translateY(-1px)}
.rp-drop-icon{width:52px;height:52px;display:flex;align-items:center;justify-content:center;border-radius:16px;color:var(--dsw-alias-brand-primary,#16697a);background:color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 11%,var(--dsw-alias-bg-layer-1,#fff));border:1px solid color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 22%,transparent);box-shadow:0 6px 16px rgba(12,42,58,.08);margin-bottom:4px}
.rp-drop-title{font-size:14.5px;font-weight:650;letter-spacing:-.005em}
.rp-drop-hint{font-size:12px;color:var(--dsw-alias-label-secondary,#667085)}
.rp-drop-limit{font-size:10.5px;color:var(--dsw-alias-label-secondary,#667085);opacity:.82;margin-top:5px;padding:3px 9px;border-radius:99px;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.1))}
.rp-file-card{flex:1;min-height:214px;display:flex;align-items:center;gap:14px;padding:20px 18px;border-radius:16px;border:1px solid color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 34%,var(--dsw-alias-border-l1,transparent));background:linear-gradient(135deg,color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 8%,var(--dsw-alias-bg-layer-1,#fff)),var(--dsw-alias-bg-layer-1,#fff))}
.rp-file-icon{flex:none;width:62px;height:74px;display:flex;align-items:center;justify-content:center;border-radius:10px;color:var(--dsw-alias-brand-primary,#16697a);background:var(--dsw-alias-bg-layer-1,#fff);border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.22));box-shadow:0 10px 22px rgba(12,42,58,.1);position:relative}
.rp-file-icon::after{content:"PDF";position:absolute;left:50%;bottom:7px;transform:translateX(-50%);font-size:8px;font-weight:800;letter-spacing:.08em;color:#e9563f}
.rp-file-meta{min-width:0;display:flex;flex-direction:column;gap:4px;flex:1}
.rp-file-kicker{font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--dsw-alias-brand-primary,#16697a);opacity:.85}
.rp-file-name{font-size:15px;font-weight:650;color:var(--dsw-alias-label-primary,#182230);overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;word-break:break-word;line-height:1.35}
.rp-file-sub{font-size:11.5px;color:var(--dsw-alias-label-secondary,#667085)}
.rp-file-actions{display:flex;flex-direction:column;gap:6px;flex:none}
.rp-inline-error,.rp-toast-error{display:flex;align-items:flex-start;gap:7px;padding:9px 12px;border-radius:10px;font-size:12px;line-height:1.5;color:var(--dsw-alias-state-error-primary,#d92d20);background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d92d20) 8%,transparent);border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary,#d92d20) 22%,transparent)}
.rp-inline-error svg,.rp-toast-error svg{flex:none;margin-top:2px}
.rp-toast-error{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);z-index:5;box-shadow:0 8px 24px rgba(0,0,0,.14);background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d92d20) 8%,var(--dsw-alias-bg-layer-1,#fff));border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d92d20) 36%,transparent);max-width:calc(100% - 32px)}
.rp-field-row{display:grid;grid-template-columns:1fr 1fr;gap:11px}
.rp-field{display:flex;flex-direction:column;gap:6px;min-width:0}
.rp-label-row{display:flex;align-items:center;justify-content:space-between;gap:8px}
.rp-pages-presets{display:inline-flex;align-items:center;gap:4px}
.rp-page-preset{display:inline-flex;align-items:center;gap:3px;height:23px;padding:0 8px;border-radius:7px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.3));background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-secondary,#667085);font:inherit;font-size:10.5px;font-weight:600;line-height:1;cursor:pointer;white-space:nowrap;transition:background .15s ease,border-color .15s ease,color .15s ease}
.rp-page-preset:hover{border-color:var(--rp-teal,#146f80);color:var(--rp-teal,#146f80)}
.rp-page-preset.is-active{background:var(--rp-teal,#146f80);border-color:var(--rp-teal,#146f80);color:#fff}
.rp-page-preset.is-active:hover{color:#fff}
.rp-page-preset:focus-visible{outline:2px solid var(--rp-teal,#146f80);outline-offset:2px}
.rp-page-preset-all{padding:0 9px}
.rp-label{font-size:11.5px;font-weight:650;letter-spacing:.02em;color:var(--dsw-alias-label-secondary,#667085)}
.rp-input{width:100%;height:36px;padding:0 11px;border-radius:9px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.34));background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#182230);font:inherit;font-size:13px;line-height:1.4;outline:none;transition:border-color .15s ease,box-shadow .15s ease}
.rp-input:hover{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 42%,var(--dsw-alias-border-l2,transparent))}
.rp-input:focus{border-color:var(--dsw-alias-brand-primary,#16697a);box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 16%,transparent)}
.rp-input::placeholder{color:var(--dsw-alias-label-secondary,#667085);opacity:.66}
.rp-select-wrap{position:relative;display:block}
.rp-select{appearance:none;-webkit-appearance:none;padding-right:30px;cursor:pointer}
.rp-select-wrap>svg{position:absolute;right:10px;top:50%;transform:translateY(-50%);pointer-events:none;color:var(--dsw-alias-label-secondary,#667085)}
.rp-model-select{font-weight:550}
.rp-textarea{height:auto;min-height:88px;padding:9px 11px;resize:vertical;line-height:1.55;font-size:12.5px}
.rp-field-hint{font-size:11px;line-height:1.55;color:var(--dsw-alias-label-secondary,#667085);opacity:.9}
.rp-field-error{color:var(--dsw-alias-state-error-primary,#d92d20);opacity:1}
.rp-segment{display:grid;grid-template-columns:repeat(3,1fr);gap:3px;padding:3px;border-radius:10px;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.1));border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.18))}
.rp-segment-btn{border:0;height:30px;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#667085);font:inherit;font-size:12px;font-weight:600;cursor:pointer;transition:background .15s ease,color .15s ease,box-shadow .15s ease}
.rp-segment-btn:hover{color:var(--dsw-alias-label-primary,#182230)}
.rp-segment-btn.is-active{background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-brand-primary,#16697a);box-shadow:0 1px 4px rgba(15,23,42,.12)}
.rp-icon-text-btn{display:inline-flex;align-items:center;gap:4px;border:0;background:transparent;padding:2px 4px;border-radius:5px;color:var(--dsw-alias-label-secondary,#667085);font:inherit;font-size:10.5px;cursor:pointer}
.rp-icon-text-btn:hover{color:var(--dsw-alias-brand-primary,#16697a);background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.1))}
.rp-icon-text-btn:disabled{opacity:.5;cursor:default}
.rp-models-empty{font-size:12px;line-height:1.55;color:var(--dsw-alias-label-primary,#182230);padding:9px 11px;border-radius:9px;background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 10%,transparent);border:1px dashed color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 42%,transparent)}
.rp-glossary{border-top:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.16));padding-top:4px}
.rp-glossary-toggle{width:100%;display:flex;align-items:center;gap:6px;padding:5px 0;border:0;background:transparent;color:var(--dsw-alias-label-secondary,#667085);font:inherit;font-size:11.5px;font-weight:600;cursor:pointer;text-align:left}
.rp-glossary-toggle:hover{color:var(--dsw-alias-label-primary,#182230)}
.rp-glossary-toggle .rp-chevron{margin-left:auto;display:inline-flex;transition:transform .16s ease}
.rp-glossary-toggle .rp-chevron.is-open{transform:rotate(180deg)}
.rp-adv-toolbar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:4px;padding:7px 8px 7px 10px;border-radius:9px;border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.2));background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.04))}
.rp-adv-toolbar-title{display:inline-flex;align-items:center;gap:6px;font-size:11.5px;font-weight:650;color:var(--dsw-alias-label-primary,#182230)}
.rp-adv-toolbar-title svg{color:var(--rp-teal,#146f80)}
.rp-adv-reset{height:28px;gap:5px;padding:0 9px;font-size:11px;border-radius:7px;border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.24))}
.rp-glossary-body{display:flex;flex-direction:column;gap:6px;padding-top:5px}
.rp-adv-section{margin-top:7px;padding-top:8px;border-top:1px dashed var(--dsw-alias-border-l1,rgba(127,127,127,.22));display:flex;flex-direction:column;gap:7px}
.rp-adv-title{font-size:11.5px;font-weight:700;letter-spacing:.02em;color:var(--dsw-alias-label-primary,#182230)}
.rp-adv-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 10px}
.rp-adv-field{display:flex;flex-direction:column;gap:4px;min-width:0}
.rp-adv-label{font-size:10.5px;font-weight:600;color:var(--dsw-alias-label-secondary,#667085);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rp-select-sm{height:30px;font-size:11.5px;padding:0 8px;border-radius:7px}
@media (max-width:620px){.rp-adv-grid{grid-template-columns:1fr}}
.rp-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;height:36px;padding:0 15px;border-radius:10px;border:1px solid transparent;font:inherit;font-size:13px;font-weight:650;line-height:1;text-decoration:none;white-space:nowrap;cursor:pointer;transition:transform .14s ease,background .14s ease,box-shadow .14s ease,border-color .14s ease,opacity .14s ease;user-select:none}
.rp-btn:active{transform:translateY(1px)}
.rp-btn:disabled{opacity:.5;cursor:not-allowed;transform:none;box-shadow:none}
.rp-btn-small{height:32px;padding:0 12px;font-size:12px;border-radius:9px;gap:5px}
.rp-btn-primary{background:var(--rp-teal,#146f80);color:#ffffff;box-shadow:0 8px 18px color-mix(in srgb,var(--rp-teal,#146f80) 26%,transparent),0 1px 0 rgba(255,255,255,.25) inset}
.rp-btn-primary:hover{background:var(--rp-teal-deep,#0f5666);box-shadow:0 10px 24px color-mix(in srgb,var(--rp-teal,#146f80) 34%,transparent)}
.rp-btn-primary:disabled{opacity:.48;cursor:not-allowed;box-shadow:none;transform:none;filter:grayscale(.25)}
.rp-btn-outline{border-color:var(--dsw-alias-border-l2,rgba(127,127,127,.34));background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#182230)}
.rp-btn-outline:hover{border-color:var(--dsw-alias-brand-primary,#16697a);color:var(--dsw-alias-brand-primary,#16697a);background:color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 6%,var(--dsw-alias-bg-layer-1,#fff))}
.rp-btn-ghost{background:transparent;color:var(--dsw-alias-label-secondary,#667085);border-color:transparent}
.rp-btn-ghost:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.12));color:var(--dsw-alias-label-primary,#182230)}
.rp-danger-text{color:var(--dsw-alias-state-error-primary,#d92d20)!important}
.rp-danger-text:hover{background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d92d20) 8%,transparent)!important}
.rp-start-btn{height:42px;width:100%;border-radius:11px;font-size:14px;margin-top:1px;gap:8px}
.rp-start-btn>span:first-child{flex:none}
.rp-start-btn>svg:last-child{margin-left:2px;opacity:.9}
.rp-spinner{width:14px;height:14px;border-radius:50%;border:2px solid color-mix(in srgb,var(--dsw-alias-label-secondary,#667085) 28%,transparent);border-top-color:var(--dsw-alias-brand-primary,#16697a);animation:rpSpin .8s linear infinite;flex:none;display:inline-block}
.rp-spinner-light{border-color:color-mix(in srgb,var(--dsw-alias-bg-base,#fff) 35%,transparent);border-top-color:var(--dsw-alias-bg-base,#fff)}
.rp-privacy-line{display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:10.5px;color:var(--dsw-alias-label-secondary,#667085);min-height:18px}
.rp-setup-foot{flex:none;display:flex;align-items:center;justify-content:center;gap:6px;padding:9px 18px 11px;border-top:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.15));font-size:11px;color:var(--dsw-alias-label-secondary,#667085);text-align:center}
.rp-setup-foot svg{flex:none;color:var(--dsw-alias-state-success-primary,#12a36b)}
.rp-running-view{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;padding:28px;overflow:auto;background:radial-gradient(circle at 50% 0%,color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 12%,transparent),transparent 52%),var(--dsw-alias-bg-layer-1,#fff)}
.rp-running-card{width:min(760px,100%);display:flex;flex-direction:column;gap:14px;padding:26px 28px 20px;border-radius:20px;border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.22));background:var(--dsw-alias-bg-layer-1,#fff);box-shadow:0 20px 50px rgba(15,30,45,.1)}
.rp-running-top{display:flex;align-items:flex-start;justify-content:space-between;gap:18px}
.rp-running-doc{display:flex;align-items:center;gap:12px;min-width:0}
.rp-running-fileicon{flex:none;width:44px;height:44px;border-radius:12px;display:flex;align-items:center;justify-content:center;color:var(--dsw-alias-brand-primary,#16697a);background:color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 10%,var(--dsw-alias-bg-layer-1,#fff));border:1px solid color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 18%,transparent)}
.rp-running-title{font-size:18px;font-weight:700;letter-spacing:-.01em;line-height:1.25}
.rp-running-filename{font-size:12px;color:var(--dsw-alias-label-secondary,#667085);margin-top:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:440px}
.rp-running-pct{font-size:42px;line-height:1;font-weight:720;letter-spacing:-.04em;color:var(--dsw-alias-brand-primary,#16697a);font-variant-numeric:tabular-nums;flex:none}
.rp-running-pct span{font-size:17px;font-weight:600;margin-left:2px;opacity:.7;letter-spacing:0}
.rp-progress-track{height:9px;border-radius:99px;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.12));overflow:hidden;position:relative}
.rp-progress-fill{height:100%;border-radius:inherit;background:linear-gradient(90deg,var(--rp-teal,#146f80),#2fa39a);background-size:200% 100%;animation:rpShimmer 2.2s linear infinite;transition:width .55s cubic-bezier(.25,.8,.25,1);box-shadow:0 0 14px color-mix(in srgb,var(--rp-teal,#146f80) 30%,transparent)}
.rp-running-stage{font-size:13.5px;font-weight:600;color:var(--dsw-alias-label-primary,#182230);margin-top:-3px}
.rp-running-message{font-size:11.5px;line-height:1.55;color:var(--dsw-alias-label-secondary,#667085);word-break:break-word}
.rp-running-meta{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
.rp-meta-pill{display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:550;padding:4px 9px;border-radius:99px;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.08));color:var(--dsw-alias-label-secondary,#667085);max-width:320px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rp-meta-model{color:var(--dsw-alias-brand-primary,#16697a);background:color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 8%,transparent)}
.rp-steps{display:flex;flex-direction:column;gap:0;margin-top:4px;padding:5px 2px}
.rp-step{display:flex;align-items:flex-start;gap:11px;padding:9px 4px;position:relative;opacity:.55}
.rp-step.is-active,.rp-step.is-done{opacity:1}
.rp-step:not(:last-child)::before{content:"";position:absolute;left:17px;top:32px;bottom:-6px;width:1.5px;background:var(--dsw-alias-border-l1,rgba(127,127,127,.24))}
.rp-step.is-done:not(:last-child)::before{background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#12a36b) 42%,transparent)}
.rp-step-marker{flex:none;width:27px;height:27px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;color:var(--dsw-alias-label-secondary,#667085);background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.1));border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.22));z-index:1}
.rp-step.is-active .rp-step-marker{color:var(--dsw-alias-brand-primary,#16697a);background:color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 10%,var(--dsw-alias-bg-layer-1,#fff));border-color:color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 45%,transparent);box-shadow:0 0 0 4px color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 8%,transparent)}
.rp-step.is-done .rp-step-marker{color:#ffffff;background:#0f7a55;border-color:transparent}
.rp-step-copy{padding-top:3px;display:flex;flex-direction:column;gap:3px;min-width:0}
.rp-step-label{font-size:13px;font-weight:650;color:var(--dsw-alias-label-primary,#182230)}
.rp-step.is-active .rp-step-label{color:var(--dsw-alias-brand-primary,#16697a)}
.rp-step-detail{font-size:11.5px;color:var(--dsw-alias-label-secondary,#667085);line-height:1.5}
.rp-running-foot{display:flex;align-items:center;justify-content:space-between;gap:14px;padding-top:13px;border-top:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.16));margin-top:1px}
.rp-running-hint{font-size:11px;line-height:1.55;color:var(--dsw-alias-label-secondary,#667085)}
.rp-state-view{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;padding:28px;overflow:auto;background:radial-gradient(circle at 50% 0%,color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 8%,transparent),transparent 52%),var(--dsw-alias-bg-layer-1,#fff)}
.rp-state-card{width:min(560px,100%);display:flex;flex-direction:column;align-items:center;text-align:center;gap:11px;padding:32px 30px 28px;border-radius:20px;border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.22));background:var(--dsw-alias-bg-layer-1,#fff);box-shadow:0 18px 44px rgba(15,30,45,.09)}
.rp-state-icon{width:62px;height:62px;border-radius:18px;display:flex;align-items:center;justify-content:center;color:var(--dsw-alias-state-error-primary,#d92d20);background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d92d20) 9%,transparent);border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary,#d92d20) 20%,transparent)}
.rp-state-card.is-cancel .rp-state-icon{color:var(--dsw-alias-label-secondary,#667085);background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.1));border-color:var(--dsw-alias-border-l1,rgba(127,127,127,.22))}
.rp-state-title{margin:4px 0 0;font-size:22px;font-weight:720;letter-spacing:-.01em}
.rp-state-message{margin:0;font-size:13.5px;line-height:1.7;color:var(--dsw-alias-label-secondary,#667085);max-width:460px;word-break:break-word}
.rp-state-file{display:inline-flex;align-items:center;gap:6px;font-size:11.5px;color:var(--dsw-alias-label-secondary,#667085);padding:4px 10px;border-radius:99px;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.08));max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rp-state-actions{display:flex;align-items:center;gap:8px;margin-top:8px;flex-wrap:wrap;justify-content:center}
.rp-result-view{flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden}
.rp-result-head{flex:none;display:flex;align-items:center;justify-content:space-between;gap:14px;padding:13px 22px 10px;flex-wrap:wrap}
.rp-result-heading{display:flex;align-items:center;gap:10px;min-width:0}
.rp-result-check{flex:none;width:32px;height:32px;border-radius:10px;display:flex;align-items:center;justify-content:center;color:#ffffff;background:#0f7a55;box-shadow:0 6px 13px color-mix(in srgb,#0f7a55 25%,transparent)}
.rp-result-title{margin:0;font-size:17px;font-weight:720;letter-spacing:-.01em;line-height:1.25}
.rp-result-sub{font-size:11.5px;color:var(--dsw-alias-label-secondary,#667085);margin-top:2px;line-height:1.45}
.rp-result-actions{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.rp-result-facts{flex:none;display:flex;align-items:center;flex-wrap:wrap;gap:6px;padding:0 22px 10px}
.rp-fact{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary,#182230);max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-right:2px}
.rp-fact-pill{display:inline-flex;align-items:center;gap:4px;font-size:10.5px;font-weight:550;padding:3px 9px;border-radius:99px;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.08));border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.14));color:var(--dsw-alias-label-secondary,#667085);white-space:nowrap}
.rp-fact-model{color:var(--dsw-alias-brand-primary,#16697a);background:color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 8%,transparent);border-color:color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 16%,transparent)}
.rp-fact-target{color:var(--dsw-alias-brand-primary,#16697a)}
.rp-fact-ocr{color:var(--dsw-alias-label-primary,#182230);background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#12a36b) 12%,transparent)}
.rp-warnings{flex:none;margin:0 22px 9px;font-size:11px;border-radius:9px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 30%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f59e0b) 8%,transparent);color:var(--dsw-alias-label-primary,#182230);overflow:hidden}
.rp-warnings summary{display:flex;align-items:center;gap:6px;padding:7px 11px;cursor:pointer;font-weight:600;color:var(--dsw-alias-label-primary,#182230);list-style:none}
.rp-warnings summary::-webkit-details-marker{display:none}
.rp-warnings-body{padding:0 12px 9px 31px;font-size:11px;line-height:1.6;color:var(--dsw-alias-label-secondary,#667085);max-height:110px;overflow:auto}
.rp-warnings-body p{margin:0 0 4px}
.rp-warnings-body ul{margin:0;padding-left:16px}
.rp-result-body{flex:1;min-height:0;display:flex;border-top:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.18))}
.rp-viewer{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.07))}
.rp-viewer-toolbar{flex:none;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 16px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.13));background:color-mix(in srgb,var(--dsw-alias-bg-layer-1,#fff) 88%,transparent);overflow:hidden}
.rp-page-pills{display:flex;align-items:center;gap:5px;overflow-x:auto;scrollbar-width:thin;min-width:0;padding:1px}
.rp-page-pill{flex:none;display:inline-flex;align-items:center;gap:4px;height:27px;padding:0 9px;border-radius:8px;border:1px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary,#667085);font:inherit;font-size:11.5px;font-weight:600;cursor:pointer;white-space:nowrap;font-variant-numeric:tabular-nums}
.rp-page-pill:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.1));color:var(--dsw-alias-label-primary,#182230)}
.rp-page-pill.is-active{color:var(--dsw-alias-brand-primary,#16697a);background:color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 10%,transparent);border-color:color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 26%,transparent)}
.rp-page-ocr{font-size:8px;font-weight:700;letter-spacing:.03em;padding:1px 4px;border-radius:4px;background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#12a36b) 14%,transparent);color:var(--dsw-alias-label-primary,#182230)}
.rp-view-tabs{flex:none;display:flex;align-items:center;gap:2px;padding:2px;border-radius:8px;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.09));border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.15))}
.rp-view-tab{border:0;height:24px;padding:0 9px;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary,#667085);font:inherit;font-size:10.5px;font-weight:600;cursor:pointer;white-space:nowrap}
.rp-view-tab:hover{color:var(--dsw-alias-label-primary,#182230)}
.rp-view-tab.is-active{background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-brand-primary,#16697a);box-shadow:0 1px 4px rgba(15,23,42,.11)}
.rp-paper-stage{flex:1;min-height:0;overflow:auto;padding:18px 18px 20px;background-image:radial-gradient(color-mix(in srgb,var(--dsw-alias-border-l2,rgba(127,127,127,.3)) 36%,transparent) .65px,transparent .65px);background-size:15px 15px;scrollbar-width:thin}
.rp-pages{display:flex;align-items:flex-start;justify-content:center;gap:22px;min-height:100%}
.rp-pages.is-side .rp-paper-figure{width:calc(50% - 11px);max-width:440px}
.rp-pages.is-single .rp-paper-figure{width:min(100%,560px)}
.rp-paper-figure{margin:0;min-width:0;display:flex;flex-direction:column;gap:7px;animation:rpPaperIn .3s ease both}
.rp-paper-figure:nth-child(2){animation-delay:.05s}
.rp-figure-label{align-self:flex-start;display:inline-flex;align-items:center;gap:4px;font-size:10.5px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;padding:3px 9px;border-radius:99px;color:var(--dsw-alias-label-secondary,#667085);background:var(--dsw-alias-bg-layer-1,#fff);border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.2))}
.rp-figure-label-target{color:var(--dsw-alias-bg-base,#fff);background:var(--dsw-alias-brand-primary,#16697a);border-color:transparent}
.rp-paper{background:#fff;border-radius:4px;overflow:hidden;box-shadow:0 2px 3px rgba(15,30,45,.08),0 14px 34px rgba(15,30,45,.18);border:1px solid rgba(15,30,45,.08);line-height:0}
.rp-paper img{display:block;width:100%;height:auto;-webkit-user-drag:none}
.rp-viewer-foot{flex:none;display:flex;align-items:center;gap:5px;padding:6px 14px;border-top:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.13));font-size:10px;color:var(--dsw-alias-label-secondary,#667085);background:var(--dsw-alias-bg-layer-1,#fff);opacity:.9}
.rp-viewer-foot svg{flex:none;opacity:.75}
.rp-inspector{flex:none;width:306px;min-height:0;display:flex;flex-direction:column;border-left:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.2));background:var(--dsw-alias-bg-layer-1,#fff)}
.rp-inspector-head{flex:none;padding:12px 15px 9px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.14));display:flex;align-items:baseline;justify-content:space-between;gap:10px}
.rp-inspector-title{font-size:12.5px;font-weight:700;color:var(--dsw-alias-label-primary,#182230)}
.rp-inspector-count{font-size:10.5px;color:var(--dsw-alias-label-secondary,#667085);white-space:nowrap}
.rp-inspector-list{flex:1;min-height:0;overflow:auto;padding:10px 12px 16px;display:flex;flex-direction:column;gap:9px;scrollbar-width:thin}
.rp-inspector-empty{font-size:11.5px;color:var(--dsw-alias-label-secondary,#667085);padding:16px 4px;line-height:1.6}
.rp-pair{padding:9px 10px 10px;border-radius:11px;border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.2));background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.045));display:flex;flex-direction:column;gap:5px}
.rp-pair.is-heading{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 22%,transparent);background:color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 4%,var(--dsw-alias-bg-layer-1,#fff))}
.rp-pair-label{font-size:9px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--dsw-alias-label-secondary,#667085);opacity:.74}
.rp-pair-source{margin:0;font-size:11px;line-height:1.55;color:var(--dsw-alias-label-secondary,#667085);overflow-wrap:anywhere}
.rp-pair-divider{display:flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;color:var(--dsw-alias-brand-primary,#16697a);background:color-mix(in srgb,var(--dsw-alias-brand-primary,#16697a) 10%,transparent);margin-left:-2px}
.rp-pair-target{margin:0;font-size:12px;line-height:1.62;color:var(--dsw-alias-label-primary,#182230);overflow-wrap:anywhere;font-weight:500}
.rp-pair.is-heading .rp-pair-target{font-weight:680}
.rp-tasks-toggle{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 11px;border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.25));border-radius:10px;background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#182230);font:inherit;font-size:12px;font-weight:650;cursor:pointer;flex:none;white-space:nowrap;transition:border-color .16s ease,background .16s ease}
.rp-tasks-toggle:hover,.rp-tasks-toggle.is-active{border-color:var(--rp-teal,#146f80);color:var(--rp-teal,#146f80);background:color-mix(in srgb,var(--rp-teal,#146f80) 7%,var(--dsw-alias-bg-layer-1,#fff))}
.rp-tasks-live-count,.rp-tasks-total-count{display:inline-flex;align-items:center;justify-content:center;min-width:19px;height:19px;padding:0 5px;border-radius:99px;font-size:10.5px;font-weight:750;line-height:1;color:#fff;background:var(--rp-teal,#146f80)}
.rp-tasks-live-count{background:var(--dsw-alias-state-success-primary,#16a36a)}
.rp-tasks-total-count{background:var(--dsw-alias-label-secondary,#667085)}
.rp-tasks-toggle:focus-visible,.rp-tasks-tab:focus-visible,.rp-icon-only-btn:focus-visible,.rp-tasks-view .rp-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#2563eb);outline-offset:2px}
.rp-setup-taskbar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:7px 8px 7px 13px;margin-bottom:12px;border-radius:12px;border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.2));background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.045))}
.rp-setup-taskinfo{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-secondary,#667085)}
.rp-setup-taskinfo svg{color:var(--rp-teal,#146f80)}
.rp-running-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end}
.rp-tasks-view{flex:1;min-height:0;display:flex;flex-direction:column;gap:11px;padding:18px 24px 13px;overflow:hidden;background:linear-gradient(180deg,color-mix(in srgb,var(--rp-teal,#146f80) 5%,transparent),transparent 180px)}
.rp-tasks-top{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex-wrap:wrap;flex:none}
.rp-tasks-eyebrow{display:inline-flex;align-items:center;gap:5px;font-size:10px;font-weight:750;letter-spacing:.1em;text-transform:uppercase;color:var(--rp-teal,#146f80);margin-bottom:5px}
.rp-tasks-heading{margin:0;font-size:22px;line-height:1.2;letter-spacing:-.015em;color:var(--dsw-alias-label-primary,#182230)}
.rp-tasks-sub{margin:6px 0 0;font-size:12px;line-height:1.65;color:var(--dsw-alias-label-secondary,#667085);max-width:690px}
.rp-tasks-top-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end}
.rp-tasks-capacity{display:flex;align-items:center;gap:8px;flex-wrap:wrap;flex:none}
.rp-capacity-pill{display:inline-flex;align-items:center;gap:5px;height:29px;padding:0 10px;border-radius:99px;border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.22));background:var(--dsw-alias-bg-layer-1,#fff);font-size:11px;color:var(--dsw-alias-label-secondary,#667085);white-space:nowrap}
.rp-capacity-pill strong{font-size:13px;font-weight:750;color:var(--dsw-alias-label-primary,#182230)}
.rp-capacity-pill.is-running{color:var(--rp-teal,#146f80);border-color:color-mix(in srgb,var(--rp-teal,#146f80) 28%,transparent);background:color-mix(in srgb,var(--rp-teal,#146f80) 6%,var(--dsw-alias-bg-layer-1,#fff))}
.rp-capacity-pill.is-running strong{color:var(--rp-teal,#146f80)}
.rp-capacity-pill.is-done{color:var(--dsw-alias-state-success-primary,#16805a);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary,#16805a) 26%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#16805a) 5%,var(--dsw-alias-bg-layer-1,#fff))}
.rp-capacity-note{margin-left:auto;font-size:10.5px;color:var(--dsw-alias-label-secondary,#667085);opacity:.9}
.rp-tasks-tabs{display:flex;align-items:center;gap:3px;padding:3px;border-radius:11px;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.055));align-self:flex-start;flex:none;flex-wrap:wrap}
.rp-tasks-tab{display:inline-flex;align-items:center;gap:6px;height:29px;padding:0 12px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#667085);font:inherit;font-size:12px;font-weight:600;cursor:pointer}
.rp-tasks-tab:hover{color:var(--dsw-alias-label-primary,#182230)}
.rp-tasks-tab.is-active{background:var(--dsw-alias-bg-layer-1,#fff);color:var(--rp-teal,#146f80);box-shadow:0 1px 4px rgba(15,23,42,.1)}
.rp-tasks-tab-count{display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:17px;padding:0 4px;border-radius:99px;font-size:10px;font-weight:700;background:color-mix(in srgb,var(--dsw-alias-label-secondary,#667085) 11%,transparent)}
.rp-tasks-tab.is-active .rp-tasks-tab-count{background:color-mix(in srgb,var(--rp-teal,#146f80) 12%,transparent)}
.rp-tasks-list{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:9px;padding:2px 5px 5px 2px;scrollbar-width:thin}
.rp-task-card{flex:none;display:flex;flex-direction:column;gap:9px;padding:12px 13px;border-radius:14px;border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.2));background:var(--dsw-alias-bg-layer-1,#fff);box-shadow:0 1px 2px rgba(15,23,42,.035);transition:border-color .15s ease,box-shadow .15s ease}
.rp-task-card:hover{border-color:color-mix(in srgb,var(--rp-teal,#146f80) 28%,var(--dsw-alias-border-l1,rgba(127,127,127,.2)));box-shadow:0 4px 14px rgba(15,23,42,.06)}
.rp-task-card.is-extracting,.rp-task-card.is-translating,.rp-task-card.is-rendering{border-color:color-mix(in srgb,var(--rp-teal,#146f80) 23%,var(--dsw-alias-border-l1,rgba(127,127,127,.2)));background:color-mix(in srgb,var(--rp-teal,#146f80) 3%,var(--dsw-alias-bg-layer-1,#fff))}
.rp-task-head{display:flex;align-items:flex-start;gap:10px;min-width:0}
.rp-task-icon{flex:none;display:inline-flex;align-items:center;justify-content:center;width:38px;height:38px;border-radius:11px;color:var(--dsw-alias-label-secondary,#667085);background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.075))}
.rp-task-card.is-done .rp-task-icon{color:var(--dsw-alias-state-success-primary,#16805a);background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#16805a) 11%,transparent)}
.rp-task-card.is-error .rp-task-icon{color:var(--dsw-alias-state-error-primary,#d92d20);background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d92d20) 10%,transparent)}
.rp-task-card.is-extracting .rp-task-icon,.rp-task-card.is-translating .rp-task-icon,.rp-task-card.is-rendering .rp-task-icon{color:var(--rp-teal,#146f80);background:color-mix(in srgb,var(--rp-teal,#146f80) 11%,transparent)}
.rp-task-copy{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.rp-task-name-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}
.rp-task-name{font-size:13px;font-weight:700;line-height:1.4;color:var(--dsw-alias-label-primary,#182230);overflow-wrap:anywhere}
.rp-task-badge{display:inline-flex;align-items:center;gap:4px;height:21px;padding:0 7px;border-radius:99px;font-size:10px;font-weight:700;letter-spacing:.01em;white-space:nowrap;color:var(--dsw-alias-label-secondary,#667085);background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.09))}
.rp-task-badge.is-done{color:var(--dsw-alias-state-success-primary,#16805a);background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#16805a) 11%,transparent)}
.rp-task-badge.is-error{color:var(--dsw-alias-state-error-primary,#d92d20);background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d92d20) 10%,transparent)}
.rp-task-badge.is-queued,.rp-task-badge.is-cancelled{color:var(--dsw-alias-label-secondary,#667085);background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.11))}
.rp-task-badge.is-extracting,.rp-task-badge.is-translating,.rp-task-badge.is-rendering{color:var(--rp-teal,#146f80);background:color-mix(in srgb,var(--rp-teal,#146f80) 11%,transparent)}
.rp-task-meta{display:flex;align-items:center;gap:5px 12px;flex-wrap:wrap;font-size:10.5px;color:var(--dsw-alias-label-secondary,#667085);line-height:1.45}
.rp-task-meta span{display:inline-flex;align-items:center;gap:4px;min-width:0;overflow-wrap:anywhere}
.rp-task-meta svg{opacity:.7}
.rp-task-meta .rp-task-source-tag{padding:1px 6px;border-radius:99px;font-size:9.5px;font-weight:650;color:var(--rp-teal,#146f80);background:color-mix(in srgb,var(--rp-teal,#146f80) 9%,transparent)}
.rp-task-buttons{flex:none;display:flex;align-items:center;gap:5px;flex-wrap:wrap;justify-content:flex-end}
.rp-task-buttons .rp-btn{height:30px;padding:0 9px;font-size:11.5px;border-radius:8px}
.rp-icon-only-btn{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#667085);cursor:pointer;flex:none}
.rp-icon-only-btn:hover{color:var(--dsw-alias-state-error-primary,#d92d20);background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d92d20) 8%,transparent)}
.rp-icon-only-btn:disabled,.rp-tasks-view .rp-btn:disabled{opacity:.48;cursor:not-allowed}
.rp-spinner-tiny{width:11px;height:11px;border-width:1.5px}
.rp-task-progress{display:flex;flex-direction:column;gap:5px;padding-left:48px}
.rp-task-progress-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;font-size:11px;color:var(--dsw-alias-label-secondary,#667085);line-height:1.5}
.rp-task-progress-head span{overflow-wrap:anywhere}
.rp-task-progress-head strong{flex:none;font-size:11.5px;font-weight:700;color:var(--rp-teal,#146f80);font-variant-numeric:tabular-nums}
.rp-task-progress-track{height:6px;border-radius:99px;background:color-mix(in srgb,var(--dsw-alias-label-secondary,#667085) 13%,transparent);overflow:hidden}
.rp-task-progress-fill{height:100%;min-width:2px;border-radius:inherit;background:linear-gradient(90deg,var(--rp-teal,#146f80),#26a69a);transition:width .35s ease}
.rp-task-card.is-queued .rp-task-progress-fill{width:0!important;min-width:0}
.rp-task-queue-note{font-size:10.5px;color:var(--dsw-alias-label-secondary,#667085);opacity:.9}
.rp-task-result{display:flex;align-items:center;justify-content:space-between;gap:8px 14px;flex-wrap:wrap;padding-left:48px}
.rp-task-result-stats{display:flex;align-items:center;gap:5px 12px;flex-wrap:wrap;font-size:10.5px;color:var(--dsw-alias-label-secondary,#667085)}
.rp-task-result-stats span{padding-left:10px;border-left:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.22))}
.rp-task-result-stats span:first-child{padding-left:0;border-left:0}
.rp-task-downloads{display:flex;align-items:center;gap:3px;flex-wrap:wrap}
.rp-task-downloads .rp-btn{height:27px;padding:0 7px;font-size:11px;border-radius:7px;gap:3px;text-decoration:none}
.rp-task-error{display:flex;align-items:flex-start;gap:6px;padding:8px 10px 8px 48px;font-size:11px;line-height:1.6;color:var(--dsw-alias-state-error-primary,#d92d20);overflow-wrap:anywhere}
.rp-task-error svg{flex:none;margin-top:3px}
.rp-task-delete-confirm{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:8px 10px;border-radius:9px;background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d92d20) 7%,transparent);border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary,#d92d20) 20%,transparent);font-size:11.5px;color:var(--dsw-alias-label-primary,#182230)}
.rp-tasks-confirm-banner{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;padding:11px 13px;border-radius:12px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary,#d92d20) 24%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d92d20) 6%,var(--dsw-alias-bg-layer-1,#fff));flex:none}
.rp-tasks-confirm-banner strong{display:block;font-size:12.5px;color:var(--dsw-alias-label-primary,#182230);margin-bottom:2px}
.rp-tasks-confirm-banner p{margin:0;font-size:11px;line-height:1.55;color:var(--dsw-alias-label-secondary,#667085)}
.rp-tasks-confirm-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end}
.rp-btn-danger{background:var(--dsw-alias-state-error-primary,#d92d20);color:#fff;border-color:transparent}
.rp-btn-danger:hover{background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d92d20) 88%,#000);color:#fff}
.rp-tasks-empty{flex:1;min-height:220px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:7px;text-align:center;padding:28px 18px;color:var(--dsw-alias-label-secondary,#667085)}
.rp-tasks-empty-icon{display:flex;align-items:center;justify-content:center;width:58px;height:58px;border-radius:17px;color:var(--rp-teal,#146f80);background:color-mix(in srgb,var(--rp-teal,#146f80) 9%,transparent);margin-bottom:3px}
.rp-tasks-empty h3{margin:0;font-size:15px;font-weight:700;color:var(--dsw-alias-label-primary,#182230)}
.rp-tasks-empty p{margin:0 0 8px;font-size:12px;line-height:1.7;max-width:430px}
.rp-tasks-foot{flex:none;display:flex;align-items:flex-start;gap:6px;padding-top:9px;border-top:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.17));font-size:10.5px;line-height:1.55;color:var(--dsw-alias-label-secondary,#667085)}
.rp-tasks-foot svg{flex:none;margin-top:2px;opacity:.8}
.rp-ocr-settings{margin-top:4px;padding:10px;border-radius:11px;border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.22));background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.045));display:flex;flex-direction:column;gap:8px;max-height:330px;overflow:auto}
.rp-ocr-settings-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}
.rp-ocr-settings-head strong{font-size:12px;color:var(--dsw-alias-label-primary,#182230)}
.rp-ocr-settings-head p{margin:3px 0 0;font-size:10.5px;line-height:1.55;color:var(--dsw-alias-label-secondary,#667085)}
.rp-ocr-ok{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--dsw-alias-state-success-primary,#16805a)}
.rp-ocr-provider{padding:8px 9px;border-radius:9px;border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.18));background:var(--dsw-alias-bg-layer-1,#fff);display:flex;flex-direction:column;gap:7px}
.rp-ocr-provider.is-active{border-color:color-mix(in srgb,#146f80 40%,var(--dsw-alias-border-l1,rgba(127,127,127,.2)))}
.rp-ocr-provider-row{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;flex-wrap:wrap}
.rp-ocr-provider-name{font-size:11.5px;font-weight:700;color:var(--dsw-alias-label-primary,#182230);display:flex;align-items:center;gap:5px;flex-wrap:wrap}
.rp-ocr-badge{font-size:9.5px;padding:1px 6px;border-radius:99px;background:color-mix(in srgb,#146f80 12%,transparent);color:#146f80;font-weight:600}
.rp-ocr-provider-meta{font-size:10px;line-height:1.5;color:var(--dsw-alias-label-secondary,#667085);margin-top:2px;overflow-wrap:anywhere}
.rp-ocr-doc-link{font-size:10px;color:#146f80;margin-left:6px}
.rp-ocr-provider-actions{display:flex;align-items:center;gap:4px;flex-wrap:wrap}
.rp-ocr-provider-actions .rp-btn{height:26px;padding:0 8px;font-size:10.5px;border-radius:7px}
.rp-ocr-provider-form{display:grid;grid-template-columns:1fr 1fr;gap:7px 8px;padding-top:7px;border-top:1px dashed var(--dsw-alias-border-l1,rgba(127,127,127,.2))}
.rp-ocr-field{display:flex;flex-direction:column;gap:4px;min-width:0;font-size:10.5px;color:var(--dsw-alias-label-secondary,#667085)}
.rp-ocr-field .rp-input{font-size:11px;height:30px}
.rp-ocr-check{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--dsw-alias-label-primary,#182230);align-self:end;padding-bottom:6px}
.rp-ocr-form-actions{grid-column:1 / -1;display:flex;align-items:center;justify-content:flex-end;gap:6px;flex-wrap:wrap}
.rp-ocr-token-note{font-size:10px;color:var(--dsw-alias-label-secondary,#667085);margin-right:auto}
.rp-ocr-foot{font-size:10px;line-height:1.6;color:var(--dsw-alias-label-secondary,#667085)}
@media (max-width:1080px){.rp-inspector{width:268px}.rp-pages.is-side{gap:14px}.rp-pages.is-side .rp-paper-figure{width:calc(50% - 7px)}.rp-status-chip .rp-status-text:nth-of-type(2),.rp-status-chip .rp-sep{display:none}.rp-capacity-note{margin-left:0;width:100%}}
@media (max-width:900px){.rp-backdrop{padding:10px}.rp-sheet{border-radius:18px}.rp-hero-art{display:none}.rp-setup-grid{grid-template-columns:1fr}.rp-status-chip{display:none}.rp-launcher-label{display:none}.rp-result-body{flex-direction:column}.rp-inspector{width:auto;max-height:220px;border-left:0;border-top:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,.2))}.rp-result-head{padding:11px 14px 8px}.rp-result-facts{padding:0 14px 9px}.rp-running-card{padding:20px 18px 16px}.rp-running-foot{flex-direction:column;align-items:stretch}.rp-running-hint{text-align:center}.rp-setup-scroll{padding:14px}.rp-hero{padding:17px 18px}.rp-viewer-toolbar{padding:7px 10px}.rp-paper-stage{padding:12px}.rp-result-actions{width:100%;justify-content:flex-end}}
@media (max-width:620px){.rp-field-row{grid-template-columns:1fr}.rp-brand-badge{display:none}.rp-pages.is-side{flex-direction:column;align-items:center}.rp-pages.is-side .rp-paper-figure{width:min(100%,440px)}.rp-view-tabs{display:none}.rp-file-card{flex-wrap:wrap}.rp-file-actions{flex-direction:row;width:100%;justify-content:flex-end}.rp-result-sub{display:none}.rp-result-actions .rp-btn{flex:1}.rp-running-pct{font-size:34px}.rp-running-doc{align-items:flex-start}}
@media (max-width:900px){.rp-tasks-view{padding:12px}.rp-tasks-toggle-label{display:none}.rp-tasks-heading{font-size:19px}.rp-task-progress,.rp-task-result,.rp-task-error{padding-left:0}.rp-task-head{flex-wrap:wrap}.rp-task-buttons{margin-left:48px}.rp-task-card{padding:10px}.rp-running-actions{justify-content:center}}
@media (max-width:620px){.rp-tasks-top-actions{width:100%;justify-content:flex-start}.rp-tasks-capacity{gap:5px}.rp-capacity-pill{font-size:10px;padding:0 8px}.rp-task-buttons{width:100%;margin-left:0;justify-content:flex-start}.rp-task-icon{width:32px;height:32px}.rp-task-result-stats{flex-direction:column;align-items:flex-start;gap:2px}.rp-task-result-stats span{padding-left:0;border-left:0}}
@media (prefers-reduced-motion:reduce){.rp-backdrop,.rp-sheet,.rp-paper-figure,.rp-progress-fill,.rp-launcher-live,.rp-spinner,.rp-task-progress-fill{animation:none!important}.rp-progress-fill{background:var(--rp-teal,#146f80)}.rp-btn,.rp-dropzone{transition:none}}
@keyframes rpFade{from{opacity:0}to{opacity:1}}
@keyframes rpRise{from{opacity:0;transform:translateY(12px) scale(.985)}to{opacity:1;transform:none}}
@keyframes rpPaperIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@keyframes rpPulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.55;transform:scale(.8)}}
@keyframes rpSpin{to{transform:rotate(360deg)}}
@keyframes rpShimmer{0%{background-position:0 0}100%{background-position:-200% 0}}
`;
    function installStyles() {
      if (typeof document === 'undefined') return () => {};
      const id = 'dsh-retainpdf/workspace.css';
      const existing = document.querySelector('style[data-plugin-css=' + JSON.stringify(id) + ']');
      if (existing) return () => {};
      const tag = document.createElement('style');
      tag.dataset.plugin = 'dsh-retainpdf';
      tag.dataset.pluginCss = id;
      tag.textContent = CSS;
      document.head.appendChild(tag);
      return () => { tag.remove(); };
    }

    // ------------------------------------------------------------------ plugin --
    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(installStyles, 'dsh-retainpdf: styles');
        ctx.effect(() => ctx.locale.register(NS, dictionaries), 'dsh-retainpdf: dictionaries');
        ctx.slots.inject(LAUNCHER_SLOT, () => ctx.slots.register({ name: LAUNCHER_SLOT, id: 'retainpdf-launcher', order: 40, locale: NS }, Launcher));
        ctx.slots.inject(OVERLAY_SLOT, () => ctx.slots.register({ name: OVERLAY_SLOT, id: 'retainpdf-workspace', order: 60, locale: NS }, Workspace));
      },
    };
  },
});
