"""Upstream RetainPDF worker bridge used by dsh-RetainPDF.

All translation prompt construction, placeholder protection, batching,
validation/repair, layout fitting and PDF rendering are executed by the pinned
upstream RetainPDF Python packages. This file is only the adapter between the
DSH plugin job directory and those upstream entrypoints.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
import traceback
from pathlib import Path

PROGRESS_PREFIX = "RETAINPDF_PROGRESS "
RESULT_PREFIX = "RETAINPDF_RESULT "


def emit(stage: str, progress: float, message: str, **extra) -> None:
    payload = {"stage": stage, "progress": progress, "message": message, **extra}
    print(PROGRESS_PREFIX + json.dumps(payload, ensure_ascii=False), flush=True)


def result(payload: dict) -> None:
    print(RESULT_PREFIX + json.dumps(payload, ensure_ascii=False), flush=True)


def configure_upstream_paths() -> None:
    root = os.environ.get("RETAINPDF_UPSTREAM_ROOT", "")
    if root:
        backend = Path(root) / "backend"
        for rel in ("base", "math", "translation", "translation-classic", "pipeline", "translation-agent", "table-agent", "toc-agent"):
            candidate = str((backend / rel).resolve())
            if candidate not in sys.path:
                sys.path.insert(0, candidate)
    plugin_root = os.environ.get("RETAINPDF_PLUGIN_ROOT", "")
    if plugin_root:
        font_dir = Path(plugin_root) / "assets" / "fonts" / "source-han-serif"
        regular = font_dir / "SourceHanSerifSC-Regular.otf"
        bold = font_dir / "SourceHanSerifSC-Bold.otf"
        if regular.is_file():
            os.environ.setdefault("RETAIN_PDF_FONTS_DIR", str(font_dir))
            os.environ.setdefault("RETAIN_PDF_FONT_PATH", str(regular))
            os.environ.setdefault("RETAIN_PDF_TITLE_REGULAR_FONT_PATH", str(regular))
            if bold.is_file():
                os.environ.setdefault("RETAIN_PDF_TITLE_BOLD_FONT_PATH", str(bold))


def build_selected_source(original_path: Path, page_numbers: list[int], destination: Path) -> None:
    import fitz  # PyMuPDF, an upstream RetainPDF dependency

    original = fitz.open(str(original_path))
    selected = fitz.open()
    try:
        for page_number in page_numbers:
            index = int(page_number) - 1
            if index < 0 or index >= original.page_count:
                raise ValueError(f"page {page_number} is outside the source PDF")
            selected.insert_pdf(original, from_page=index, to_page=index)
        selected.save(str(destination), garbage=0, deflate=False)
    finally:
        selected.close()
        original.close()


def assemble_final_pdf(original_path: Path, rendered_path: Path, page_numbers: list[int], output_path: Path) -> None:
    import fitz

    original = fitz.open(str(original_path))
    rendered = fitz.open(str(rendered_path))
    try:
        if page_numbers == list(range(1, original.page_count + 1)):
            rendered_path.replace(output_path) if False else shutil.copyfile(str(rendered_path), str(output_path))
            return
        if rendered.page_count != len(page_numbers):
            raise RuntimeError(
                f"upstream rendered {rendered.page_count} pages, expected {len(page_numbers)} selected pages"
            )
        mapping = {int(page): pos for pos, page in enumerate(page_numbers)}
        result_doc = fitz.open()
        try:
            for index in range(original.page_count):
                page_number = index + 1
                if page_number in mapping:
                    pos = mapping[page_number]
                    result_doc.insert_pdf(rendered, from_page=pos, to_page=pos)
                else:
                    result_doc.insert_pdf(original, from_page=index, to_page=index)
            result_doc.save(str(output_path), garbage=0, deflate=False)
        finally:
            result_doc.close()
    finally:
        rendered.close()
        original.close()


def build_glossary_entries(raw_text: str):
    """Convert workbench lines into upstream terms.

    Basic: ``source=target``. Optional pipe modifiers mirror the upstream
    GlossaryEntry contract: ``level=preserve|canonical|preferred``,
    ``match=exact|regex|case_insensitive``, ``context=...`` and ``note=...``.
    """
    from retainpdf_translation.services.terms import GlossaryEntry

    entries = []
    seen = set()
    for line_number, raw_line in enumerate(str(raw_text or "").splitlines(), start=1):
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        parts = [part.strip() for part in line.split("|")]
        if "=" not in parts[0]:
            continue
        source, target = (part.strip() for part in parts[0].split("=", 1))
        level = "preferred"
        match_mode = "case_insensitive"
        context = None
        note = ""
        for modifier in parts[1:]:
            if "=" not in modifier:
                continue
            key, value = (part.strip() for part in modifier.split("=", 1))
            key = key.lower()
            if key == "level" and value in ("preserve", "canonical", "preferred"):
                level = value
            elif key in ("match", "match_mode") and value in ("exact", "regex", "case_insensitive"):
                match_mode = value
            elif key == "context" and value:
                context = value
            elif key == "note" and value:
                note = value
        if level == "preserve" and not target:
            target = source
        if not source or not target:
            continue
        key = (source.casefold(), target.casefold(), level, match_mode, context or "")
        if key in seen:
            continue
        seen.add(key)
        entries.append(
            GlossaryEntry(
                source=source,
                target=target,
                level=level,
                match_mode=match_mode,
                context=context,
                note=note,
            )
        )
    return entries


def run_upstream_cloud_ocr(plan: dict, job_root: Path, source_pdf: Path) -> Path:
    """Delegate cloud OCR to the original RetainPDF provider drivers.

    The drivers, normalization adapters and provider catalog all come from the
    vendored upstream source. The API token is read from the sidecar process
    environment (never written into the plan or job history).
    """
    from types import SimpleNamespace

    cloud = plan.get("cloudOcr") or {}
    provider = str(cloud.get("provider") or "").strip().lower()
    options = dict(cloud.get("options") or {})
    token = str(os.environ.get("RETAINPDF_OCR_TOKEN") or "").strip()
    if not token:
        raise RuntimeError(f"OCR provider {provider} has no API token in the job environment")
    args = SimpleNamespace(
        workflow="translate", provider=provider,
        file_path=str(source_pdf), file_url="",
        mineru_token=token if provider == "mineru" else "",
        paddle_token=token if provider == "paddle" else "",
        ocr_credential=token,
        model_version=str(options.get("model_version") or "vlm"),
        paddle_api_url=str(options.get("paddle_api_url") or ""),
        paddle_model=str(options.get("paddle_model") or ""),
        is_ocr=True,
        disable_formula=bool(options.get("disable_formula", False)),
        disable_table=bool(options.get("disable_table", False)),
        language=str(options.get("language") or "ch"),
        page_ranges="", stream_pages=False, data_id="", no_cache=False, cache_tolerance=0,
        extra_formats="", poll_interval=2, poll_timeout=3600,
        ocr_provider_options=options,
        job_root=str(job_root), source_dir=str(job_root / "source"), ocr_dir=str(job_root / "ocr"),
        translated_dir=str(job_root / "translated"), rendered_dir=str(job_root / "rendered"),
        artifacts_dir=str(job_root / "artifacts"), logs_dir=str(job_root / "logs"),
    )
    emit("translating", 0.02, f"正在调用原版 RetainPDF {provider} OCR 驱动处理所选页面…")
    from retainpdf_pipeline.ocr.ocr_provider.provider_pipeline import run_paddle_provider
    from retainpdf_pipeline.ocr.ocr_provider.drivers import run_registered_ocr_provider
    try:
        if provider == "paddle":
            result = run_paddle_provider(args)
        else:
            result = run_registered_ocr_provider(provider, args, paddle_driver=run_paddle_provider)
    except Exception as error:
        first = str(error).strip().splitlines()[0] if str(error).strip() else type(error).__name__
        raise RuntimeError(f"{provider} 云端 OCR 失败：{first}") from error
    normalized = Path(result.normalized_json_path).resolve()
    if not normalized.is_file():
        raise RuntimeError(f"{provider} provider did not produce normalized document.v1.json")
    emit("translating", 0.06, f"原版 {provider} OCR 已完成并产出 normalized document，开始翻译…")
    return normalized


def run(plan_path: Path) -> int:
    configure_upstream_paths()
    plan = json.loads(Path(plan_path).read_text(encoding="utf-8"))
    job_root = Path(plan["jobRoot"]).resolve()
    doc_path = Path(plan["docPath"]).resolve()
    original_pdf = Path(plan["originalFile"]).resolve()
    output_pdf = Path(plan["outputFile"]).resolve()
    page_numbers = [int(value) for value in plan.get("pageNumbers") or []]
    if not page_numbers:
        raise ValueError("no selected pages to translate")
    source_pdf = (job_root / "source" / "source.pdf").resolve()
    translated_dir = (job_root / "translated").resolve()
    translated_dir.mkdir(parents=True, exist_ok=True)

    emit("translating", 0.0, "准备原版 RetainPDF 翻译引擎…")
    build_selected_source(original_pdf, page_numbers, source_pdf)
    if plan.get("cloudOcr"):
        doc_path = run_upstream_cloud_ocr(plan, job_root, source_pdf)

    # ---- Upstream translation engine (prompts, protection, validation, repair) ----
    from retainpdf_translation.workflow.execution import TranslationExecutionRequest, execute_translation_request

    translation_options = dict(plan.get("translation") or {})
    # Backward compatibility with the simple v2.0.0 bridge plan.
    for key in ("mode", "workers", "batchSize"):
        if key not in translation_options and key in plan:
            translation_options[key] = plan.get(key)
    engine = str(translation_options.get("engine") or "legacy")
    translation_mode = str(translation_options.get("mode") or "fast")
    preparation = str(translation_options.get("preparation") or "off")
    context_mode = str(translation_options.get("contextMode") or "needed")
    glossary_mode = str(translation_options.get("glossaryMode") or "matched")
    memory_mode = str(translation_options.get("memoryMode") or "matched")
    workers = max(1, min(8, int(translation_options.get("workers") or 1)))
    batch_size = max(1, min(8, int(translation_options.get("batchSize") or 1)))
    tables_mode = str(translation_options.get("tables") or "keep")
    toc_mode = str(translation_options.get("toc") or "agent")
    gateway_token = "dsh-local-gateway"
    model_name = str(plan.get("model") or "dsh-selected-model")
    gateway_url = str(plan["gatewayUrl"])
    # Agent transport only selects its OpenAI adapter when the stage entry
    # registered the connection. Our loopback gateway is OpenAI compatible.
    from retainpdf_translation.llm.shared import model_wire

    model_wire.register_connection(base_url=gateway_url, model=model_name, protocol="openai", thinking="auto")
    glossary_entries = build_glossary_entries(plan.get("glossary") or "")
    from retainpdf_pipeline.translate.toc_stage import toc_fixed_translations_fn

    fixed_translations_fn = toc_fixed_translations_fn(
        mode=toc_mode,
        output_dir=translated_dir,
        api_key=gateway_token,
        model=model_name,
        base_url=gateway_url,
        glossary_entries=glossary_entries,
        skip_titles=False,
    )
    request = TranslationExecutionRequest(
        source_json_path=doc_path,
        output_dir=translated_dir,
        api_key=gateway_token,
        start_page=0,
        end_page=len(page_numbers) - 1,
        batch_size=batch_size,
        workers=workers,
        mode=translation_mode,
        math_mode="direct_typst",
        skip_title_translation=False,
        model=model_name,
        base_url=gateway_url,
        source_pdf_path=source_pdf,
        rule_profile_name="general_sci",
        glossary_name="DSH workbench glossary" if glossary_entries else "",
        glossary_inline_entry_count=len(glossary_entries),
        glossary_entries=glossary_entries,
        context_mode=context_mode,
        glossary_mode=glossary_mode,
        memory_mode=memory_mode,
        invocation={"source": "dsh-retainpdf", "target_language": plan.get("targetLanguage") or "zh-CN"},
        preparation=preparation,
        engine=engine,
        fixed_translations_fn=fixed_translations_fn,
    )
    stage_label = "原版 Agent 翻译引擎" if engine == "agent" else "原版翻译引擎"
    emit("translating", 0.03, f"{stage_label}正在翻译文本块…")
    execution = execute_translation_request(request)
    emit("translating", 0.78, f"{stage_label}已完成校验与提交，正在读取译文…", translatedItems=int(execution.get("translated_items") or 0))
    tables_summary = {}
    if tables_mode == "translate":
        emit("translating", 0.80, "原版表格 Agent 正在翻译表格…")
        from retainpdf_pipeline.translate.tables_stage import translate_tables

        tables_summary = translate_tables(
            source_json_path=doc_path,
            source_pdf_path=source_pdf,
            output_dir=translated_dir,
            api_key=gateway_token,
            model=model_name,
            base_url=gateway_url,
            glossary_entries=glossary_entries,
            start_page=0,
            end_page=len(page_numbers) - 1,
        )
        execution["tables"] = tables_summary

    manifest_path = translated_dir / "translation-manifest.json"
    if not manifest_path.is_file():
        raise RuntimeError("upstream translation engine did not write translation-manifest.json")
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    translations: dict[str, dict[str, str]] = {}
    translated_count = 0
    for page_entry in manifest.get("pages") or []:
        page_index = int(page_entry.get("page_index", -1))
        if page_index < 0 or page_index >= len(page_numbers):
            continue
        page_path = translated_dir / str(page_entry.get("path") or "")
        if not page_path.is_file():
            continue
        actual_page = str(page_numbers[page_index])
        page_map: dict[str, str] = {}
        for item in json.loads(page_path.read_text(encoding="utf-8")):
            block_index = int(item.get("block_idx", -1))
            if block_index < 0:
                continue
            text = str(item.get("translated_text") or "").strip()
            if not text:
                text = str(item.get("source_text") or "")
            if not text:
                continue
            page_map[f"b{block_index}"] = text
            translated_count += 1
        translations[actual_page] = page_map

    # ---- Upstream render workflow (optional refine/editorial + layout + QA) ----
    render_options = dict(plan.get("render") or {})
    refine_mode = str(translation_options.get("refine") or "off")
    # This plugin intentionally exposes only the original Typst layout engine.
    render_engine = "typst"
    emit("rendering", 0.81, "原版精修与排版引擎正在处理译文…" if refine_mode != "off" else "原版排版渲染引擎正在生成译文 PDF…")
    import retainpdf_base
    from retainpdf_pipeline.foundation.shared.stage_specs import RenderStageSpec

    render_spec_path = (job_root / "specs" / "render.spec.json").resolve()
    render_spec = {
        "schema_version": "render.stage.v1",
        "stage": "render",
        "job": {"job_id": "dsh-retainpdf", "job_root": str(job_root).replace("\\", "/"), "workflow": "book"},
        "inputs": {
            "source_pdf": str(source_pdf).replace("\\", "/"),
            "translation_manifest": str(manifest_path).replace("\\", "/"),
            "translations_dir": str(translated_dir).replace("\\", "/"),
        },
        "params": {
            "api_protocol": "openai",
            "base_url": str(plan["gatewayUrl"]),
            "body_font_size_factor": float(render_options.get("bodyFontSizeFactor", 0.95)),
            "body_leading_factor": float(render_options.get("bodyLeadingFactor", 1.08)),
            "compile_workers": int(render_options.get("compileWorkers", 1)),
            "credential_ref": "env:RETAINPDF_GATEWAY_TOKEN",
            "engine": render_engine,
            "end_page": -1,
            "font_unify_mode": str(render_options.get("fontUnifyMode") or "role_min"),
            "inner_bbox_dense_shrink_x": 0.0,
            "inner_bbox_dense_shrink_y": 0.0,
            "inner_bbox_shrink_x": 0.0,
            "inner_bbox_shrink_y": 0.0,
            "model": model_name,
            "pdf_compress_dpi": int(render_options.get("pdfCompressDpi", 0)),
            "refine": {
                "mode": refine_mode,
                "trigger": "auto",
                "max_items": int(translation_options.get("refineMaxItems", 300)),
                "max_tokens": int(translation_options.get("refineMaxTokens", 400000)),
            },
            "render_mode": str(render_options.get("mode") or "auto"),
            "source_cleanup_strategy": str(render_options.get("sourceCleanupStrategy") or "pikepdf_text_strip"),
            "start_page": 0,
            "thinking": "auto",
            "translated_pdf_name": "upstream-translated.pdf",
            "typst_font_family": str(render_options.get("fontFamily") or "Source Han Serif SC"),
        },
    }
    render_spec_path.write_text(json.dumps(render_spec, ensure_ascii=False, indent=2), encoding="utf-8")
    # Validate with the upstream contract before entering its workflow.
    RenderStageSpec.load(render_spec_path)

    from retainpdf_pipeline.runtime.pipeline import render_only_pipeline

    old_argv = sys.argv
    try:
        sys.argv = ["render-only", "--spec", str(render_spec_path)]
        render_only_pipeline.main()
    finally:
        sys.argv = old_argv

    rendered_pdf = job_root / "rendered" / "upstream-translated.pdf"
    if not rendered_pdf.is_file():
        raise RuntimeError("upstream renderer did not produce upstream-translated.pdf")
    output_pdf.parent.mkdir(parents=True, exist_ok=True)
    assemble_final_pdf(original_pdf, rendered_pdf, page_numbers, output_pdf)

    word_path = None
    word_error = ""
    try:
        emit("rendering", 0.96, "原版排版导出器正在生成 Word 文档…")
        from retainpdf_pipeline.render.output.word.exporter import export_layout_docx

        word_target = (job_root.parent / "translated.docx").resolve()
        export_layout_docx(
            job_root=job_root,
            output_path=word_target,
            dpi=180,
            font_family="Source Han Serif SC",
            source_pdf=source_pdf,
            translated_pdf=rendered_pdf,
        )
        if word_target.is_file():
            word_path = word_target
        else:
            word_error = "upstream Word exporter did not write translated.docx"
    except Exception as exc:  # Word export is optional; a failure must not hide the translated PDF
        word_error = f"{type(exc).__name__}: {exc}"
        print(f"word export skipped: {word_error}"[:1000], flush=True)

    fit_summary = {}
    fit_path = job_root / "artifacts" / "fit_report.v1.json"
    if fit_path.is_file():
        try:
            fit_summary = (json.loads(fit_path.read_text(encoding="utf-8")).get("summary") or {})
        except Exception:
            fit_summary = {}
    refine_summary = {}
    refine_report_path = job_root / "artifacts" / "refine_report.v1.json"
    if refine_report_path.is_file():
        try:
            refine_report = json.loads(refine_report_path.read_text(encoding="utf-8"))
            review = refine_report.get("review") if isinstance(refine_report.get("review"), dict) else {}
            fix_summary = refine_report.get("fix_summary") if isinstance(refine_report.get("fix_summary"), dict) else {}
            usage = refine_report.get("token_usage") if isinstance(refine_report.get("token_usage"), dict) else {}
            editorial = refine_report.get("editorial") if isinstance(refine_report.get("editorial"), dict) else {}
            refine_summary = {
                "mode": refine_report.get("mode") or refine_mode,
                "status": refine_report.get("status") or "",
                "stoppedReason": refine_report.get("stopped_reason") or "",
                "summary": {
                    "reviewedItems": int(review.get("reviewed_item_count") or 0),
                    "findings": int((review.get("summary") or {}).get("finding_count") or 0),
                    "fixApplied": int(fix_summary.get("applied") or 0),
                    "fixRejected": int(fix_summary.get("rejected") or 0),
                    "requests": int(usage.get("requests") or 0),
                },
                "review": review.get("summary") or {},
                "fix": fix_summary,
                "tokenUsage": usage,
                "has_editorial": bool(editorial),
                "editorialSummary": {
                    key: editorial.get(key)
                    for key in ("rounds", "term_changes", "disputes", "escalated")
                    if key in editorial
                } if editorial else {},
            }
        except Exception:
            refine_summary = {}
    emit("rendering", 1.0, "原版排版渲染已完成")
    result({
        "ok": True,
        "translations": translations,
        "translatedBlocks": translated_count,
        "upstreamTranslatedItems": int(execution.get("translated_items") or 0),
        "outputFile": str(output_pdf),
        "sourcePdf": str(source_pdf),
        "renderedPdf": str(rendered_pdf),
        "wordFile": str(word_path) if word_path is not None else "",
        "wordError": word_error,
        "fitSummary": fit_summary,
        "refineSummary": refine_summary,
        "requestedEngine": engine,
        "requestedTranslationMode": translation_mode,
        "requestedPreparation": preparation,
        "requestedRefine": refine_mode,
        "requestedRenderEngine": render_engine,
        "requestedTables": tables_mode,
        "requestedToc": toc_mode,
        "tablesSummary": tables_summary if isinstance(tables_summary, dict) else {"status": str(tables_summary)},
        "warnings": [],
    })
    return 0


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["run"])
    parser.add_argument("--plan", required=True)
    args = parser.parse_args()
    try:
        if args.command == "run":
            return run(Path(args.plan))
        return 2
    except Exception as exc:  # structured failure for the Node adapter
        traceback.print_exc()
        result({"ok": False, "error": f"{type(exc).__name__}: {exc}"})
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
