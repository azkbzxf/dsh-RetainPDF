# Third-party notices

dsh-RetainPDF is a DeepSeek Harness integration layer around
[RetainPDF](https://github.com/wxyhgk/retain-pdf). Unlike v1.x, the v2 plugin
directly bundles and executes upstream RetainPDF Python source code. The
upstream project is MIT-licensed, Copyright (c) 2026 RetainPDF contributors.

## Bundled upstream source and assets

- **RetainPDF Python packages** in `vendor/retain-pdf/backend/`:
  `retainpdf-translation`, `retainpdf-translation-classic`,
  `retainpdf-pipeline`, `retainpdf-base`, `retainpdf-math`,
  `retainpdf-translation-agent` (+ `_engine`), `retainpdf-table-agent`
  (+ `_engine`) and `retainpdf-toc-agent` (+ `_engine`), pinned to
  [commit `f358e606185c823505c5e00d33b9e2cdbba29d51`](https://github.com/wxyhgk/retain-pdf/tree/f358e606185c823505c5e00d33b9e2cdbba29d51)
  (date 2026-12-03). Source is vendored unmodified except for omitted
  `__pycache__` files; see `vendor/retain-pdf/UPSTREAM.json`. Licensed under
  the MIT License, Copyright (c) 2026 RetainPDF contributors.
- **rpr rendering engine** (`vendor/retain-pdf/backend/rendering-engine/`):
  copied from the same upstream commit's `backend/rendering-engine`, which
  mirrors [`retain-pdf-rendering`](https://github.com/wxyhgk/retain-pdf-rendering)
  commit `aba7be899676190c3e6b64ebbc2d85f9c7335be9` (see its `UPSTREAM` and
  `engine/COMMIT`). MIT License; the upstream `engine/LICENSE` is retained.
  Runtime Node dependencies are pinned to `fontkit 2.0.4` and
  `mathjax-full 3.2.2` in the plugin `package.json`.
- **retainpdf2doc / VisualTeX** (`vendor/retain-pdf/backend/packages/retainpdf2doc/`):
  copied from the upstream commit; MIT package with vendored VisualTeX
  (`LICENSE-VISUALTEX`, `NOTICE.md`) and Latin Modern Math fonts/notices
  (`vendor/retainpdf2doc/assets/fonts/GUST-FONT-LICENSE.txt`,
  `MANIFEST-Latin-Modern-Math.txt`, `README-Latin-Modern-Math.txt`).
  `dist/cli.mjs` and `dist/index.mjs` are generated locally by its upstream
  `scripts/build.mjs`; the bundles inline its dependencies including
  `mathjax-full` (Apache-2.0), `fflate` (MIT) and `@xmldom/xmldom` (MIT).
- **RetainPDF brand mark and app icon** (`icon.svg`, `assets/icon-180.png`,
  `assets/icon-512.png`, and the in-app vector mark in `client.js`): adapted
  from the upstream logo and app icon (`frontend/desktop/svg/RetainPDF_1024x1024.svg`
  and `frontend/desktop/build/icon.png`). Licensed under the MIT License.

The full MIT license for the above upstream source and artwork is:

```text
MIT License

Copyright (c) 2026 RetainPDF contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

- **Noto Sans SC** (`assets/NotoSansSC-VF.ttf`): Copyright (c) 2014-2021 Adobe
  (http://www.adobe.com/), with Reserved Font Name "Source". Licensed under
  the SIL Open Font License, Version 1.1. Complete text:
  `assets/OFL-NotoSansSC.txt`.
- **Source Han Serif SC** (`assets/fonts/source-han-serif/SourceHanSerifSC-Regular.otf`
  and `SourceHanSerifSC-Bold.otf`): unmodified Adobe Source Han Serif 2.003R
  fonts copied from pinned upstream `resources/fonts`; licensed under SIL
  Open Font License 1.1. Complete text and SHA-256 manifest:
  `assets/fonts/source-han-serif/LICENSE-OFL-1.1.txt` and `README.md`.
- **Typst packages** in `upstream/typst-cache/preview/`:
  - `cmarker` 0.1.10, MIT, Copyright 2023 Sabrina Jewson; its `LICENSE` file
    is kept beside the package.
  - `mitex` 0.2.7, Apache License 2.0; its `LICENSE` file is kept beside the
    package.

## npm dependencies

Installed from npm when the plugin is installed; not rebundled in the plugin
source. `pdf-lib` is a development/test dependency only (smoke-test fixture
generation) after v2 removed the JS PDF writer.

| Package | Version | License | Project |
| --- | --- | --- | --- |
| `@napi-rs/canvas` | 0.1.80 | MIT | https://github.com/Brooooooklyn/canvas |
| `onnxruntime-node` | 1.31.1 | MIT | https://github.com/microsoft/onnxruntime |
| `pdfjs-dist` | 4.10.38 | Apache-2.0 | https://github.com/mozilla/pdf.js |
| `yaml` | 2.8.1 | ISC | https://github.com/eemeli/yaml |
| `fontkit` | 2.0.4 | MIT | https://github.com/foliojs/fontkit |
| `mathjax-full` | 3.2.2 | Apache-2.0 | https://github.com/mathjax/MathJax-src |
| `pdf-lib` (dev/test only) | 1.17.1 | MIT | https://github.com/Hopding/pdf-lib |
| `esbuild` (dev/build only) | 0.28.0 | MIT | https://github.com/evanw/esbuild |
| `fflate` (dev/build only; bundled into retainpdf2doc dist) | 0.8.2 | MIT | https://github.com/101arrowz/fflate |
| `@xmldom/xmldom` (dev/build only; bundled into retainpdf2doc dist) | 0.9.10 | MIT | https://github.com/xmldom/xmldom |

## Python and Typst runtime installed by `scripts/setup-upstream.mjs`

These wheels are installed from PyPI into the plugin-local `runtime/venv`
when provisioning the upstream sidecar; they are not stored in the git/npm
package and their licenses are those published on PyPI:

| Package | Pinned version | License reported by package |
| --- | --- | --- |
| `PyMuPDF` | 1.26.5 | Dual-licensed GNU AGPL-3.0 or Artifex commercial |
| `pikepdf` | 10.13.0.post1 | MPL-2.0 |
| `Pillow` | 10.4.0 | HPND |
| `requests` | 2.32.5 | Apache-2.0 |
| `urllib3` | 2.5.0 | MIT |
| `lxml` | 6.2.1 | BSD-3-Clause |
| `packaging` | 26.4 | Apache-2.0 OR BSD-2-Clause |
| `typst` | 0.15.2 | Apache-2.0 |

**AGPL note:** upstream RetainPDF pins PyMuPDF. If you redistribute or deploy
a modified plugin, review PyMuPDF's AGPL-3.0 terms or obtain an Artifex
commercial license as appropriate for your distribution.

## OCR models

Since v2.3.0 the plugin bundles the official **PaddlePaddle / PaddleOCR
PP-OCRv6 ONNX** detection and recognition models for three tiers:
`medium` (default), `small`, and `tiny`. They are distributed unmodified
under `assets/ocr/PP-OCRv6_<tier>_{det,rec}_onnx_infer/`
(`inference.onnx` + `inference.yml`, 12 files, about 168 MiB total).

- Upstream model repositories (Hugging Face):
  [PaddlePaddle/PP-OCRv6_medium_det_onnx](https://huggingface.co/PaddlePaddle/PP-OCRv6_medium_det_onnx),
  [PaddlePaddle/PP-OCRv6_medium_rec_onnx](https://huggingface.co/PaddlePaddle/PP-OCRv6_medium_rec_onnx),
  and the corresponding `small` / `tiny` `_det_onnx` / `_rec_onnx` repositories.
  Model cards declare `license: apache-2.0`.
- Upstream project: [PaddlePaddle/PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR),
  licensed under the Apache License 2.0. The complete license text is included
  at `assets/ocr/LICENSE-Apache-2.0.txt`.
- Provenance, per-file byte sizes and SHA-256 digests are recorded in
  `assets/ocr/models-manifest.json`. The weights and their YAML configurations
  are unmodified copies from the local official ONNX cache; no model was
  retrained, converted or modified by this plugin.

The model files are loaded only on the local machine by ONNX Runtime; they are
not uploaded to DSH or any translation model. Locally discovered STranslate
cache models and user-registered custom model directories remain subject to
their respective publishers' licenses.
