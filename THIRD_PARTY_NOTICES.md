# Third-party notices

dsh-RetainPDF is a DeepSeek Harness integration layer around
[RetainPDF](https://github.com/wxyhgk/retain-pdf). Unlike v1.x, the v2 plugin
directly bundles and executes upstream RetainPDF Python source code. The
upstream project is MIT-licensed, Copyright (c) 2026 RetainPDF contributors.

## Bundled upstream source and assets

- **RetainPDF Python packages** in `vendor/retain-pdf/backend/`:
  `retainpdf-translation`, `retainpdf-translation-classic`,
  `retainpdf-pipeline`, `retainpdf-base` and `retainpdf-math`, pinned to
  [commit `f358e606185c823505c5e00d33b9e2cdbba29d51`](https://github.com/wxyhgk/retain-pdf/tree/f358e606185c823505c5e00d33b9e2cdbba29d51)
  (date 2026-12-03). Source is vendored unmodified except for omitted
  `__pycache__` files; see `vendor/retain-pdf/UPSTREAM.json`. Licensed under
  the MIT License, Copyright (c) 2026 RetainPDF contributors.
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
| `pdf-lib` (dev/test only) | 1.17.1 | MIT | https://github.com/Hopding/pdf-lib |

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

The PP-OCRv6 detection and recognition models are not included in this
repository. At runtime the plugin reads the copy already present on the user's
machine (for example STranslate's plugin cache) or the paths configured through
`RETAINPDF_OCR_DET_DIR` / `RETAINPDF_OCR_REC_DIR`. Their licenses and terms are
those of their respective publishers.
