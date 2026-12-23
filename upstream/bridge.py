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
        for rel in ("base", "math", "translation", "translation-classic", "pipeline"):
            candidate = str((backend / rel).resolve())
            if candidate not in sys.path:
                sys.path.insert(0, candidate)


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
    """Convert the workbench's ``source=target`` lines into upstream terms."""
    from retainpdf_translation.services.terms import GlossaryEntry

    entries = []
    seen = set()
    for raw_line in str(raw_text or "").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        source, target = (part.strip() for part in line.split("=", 1))
        if not source or not target:
            continue
        key = (source.casefold(), target.casefold())
        if key in seen:
            continue
        seen.add(key)
        entries.append(
            GlossaryEntry(
                source=source,
                target=target,
                level="preferred",
                match_mode="case_insensitive",
            )
        )
    return entries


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

    # ---- Upstream translation engine (prompts, protection, validation, repair) ----
    from retainpdf_translation.workflow.execution import TranslationExecutionRequest, execute_translation_request

    glossary_entries = build_glossary_entries(plan.get("glossary") or "")
    request = TranslationExecutionRequest(
        source_json_path=doc_path,
        output_dir=translated_dir,
        api_key="dsh-local-gateway",
        start_page=0,
        end_page=len(page_numbers) - 1,
        batch_size=max(1, int(plan.get("batchSize") or 1)),
        workers=max(1, int(plan.get("workers") or 1)),
        mode=str(plan.get("mode") or "fast"),
        math_mode="direct_typst",
        skip_title_translation=False,
        model=str(plan.get("model") or "dsh-selected-model"),
        base_url=str(plan["gatewayUrl"]),
        source_pdf_path=source_pdf,
        rule_profile_name="general_sci",
        glossary_name="DSH workbench glossary" if glossary_entries else "",
        glossary_inline_entry_count=len(glossary_entries),
        glossary_entries=glossary_entries,
        context_mode="needed",
        glossary_mode="matched",
        memory_mode="matched",
        invocation={"source": "dsh-retainpdf", "target_language": plan.get("targetLanguage") or "zh-CN"},
        preparation="off",
        engine="legacy",
    )
    emit("translating", 0.03, "原版翻译引擎正在翻译文本块…")
    execution = execute_translation_request(request)
    emit("translating", 0.78, "原版翻译引擎已完成校验与提交，正在读取译文…", translatedItems=int(execution.get("translated_items") or 0))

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

    # ---- Upstream rendering engine (Typst layout fitting + pikepdf overlay) ----
    emit("rendering", 0.80, "原版排版渲染引擎正在生成译文 PDF…")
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
            "body_font_size_factor": 0.95,
            "body_leading_factor": 1.08,
            "compile_workers": 1,
            "credential_ref": "",
            "end_page": -1,
            "font_unify_mode": "role_min",
            "inner_bbox_dense_shrink_x": 0.0,
            "inner_bbox_dense_shrink_y": 0.0,
            "inner_bbox_shrink_x": 0.0,
            "inner_bbox_shrink_y": 0.0,
            "model": str(plan.get("model") or "dsh-selected-model"),
            "pdf_compress_dpi": 0,
            "render_mode": "auto",
            "source_cleanup_strategy": "pikepdf_text_strip",
            "start_page": 0,
            "thinking": "auto",
            "translated_pdf_name": "upstream-translated.pdf",
            "typst_font_family": "Noto Sans SC",
        },
    }
    render_spec_path.write_text(json.dumps(render_spec, ensure_ascii=False, indent=2), encoding="utf-8")
    # Validate with the upstream contract before entering its workflow.
    RenderStageSpec.load(render_spec_path)

    from retainpdf_pipeline.render.workflow import render_only

    old_argv = sys.argv
    try:
        sys.argv = ["render-only", "--spec", str(render_spec_path)]
        render_only.main()
    finally:
        sys.argv = old_argv

    rendered_pdf = job_root / "rendered" / "upstream-translated.pdf"
    if not rendered_pdf.is_file():
        raise RuntimeError("upstream renderer did not produce upstream-translated.pdf")
    output_pdf.parent.mkdir(parents=True, exist_ok=True)
    assemble_final_pdf(original_pdf, rendered_pdf, page_numbers, output_pdf)

    fit_summary = {}
    fit_path = job_root / "artifacts" / "fit_report.v1.json"
    if fit_path.is_file():
        try:
            fit_summary = (json.loads(fit_path.read_text(encoding="utf-8")).get("summary") or {})
        except Exception:
            fit_summary = {}
    emit("rendering", 1.0, "原版排版渲染已完成")
    result({
        "ok": True,
        "translations": translations,
        "translatedBlocks": translated_count,
        "upstreamTranslatedItems": int(execution.get("translated_items") or 0),
        "outputFile": str(output_pdf),
        "sourcePdf": str(source_pdf),
        "renderedPdf": str(rendered_pdf),
        "fitSummary": fit_summary,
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
