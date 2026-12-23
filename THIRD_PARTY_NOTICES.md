# Third-party notices

dsh-RetainPDF is an independent DeepSeek Harness plugin. Its layout-preserving
PDF translation workflow was inspired by
[RetainPDF](https://github.com/wxyhgk/retain-pdf) (MIT License, Copyright (c)
2026 RetainPDF contributors). No RetainPDF application code is bundled.

## Bundled assets

- **RetainPDF brand mark and app icon** (`icon.svg`, `assets/icon-180.png`,
  `assets/icon-512.png`, and the in-app vector mark in `client.js`): adapted
  from the original RetainPDF logo and app-icon vector
  (`frontend/desktop/svg/RetainPDF_1024x1024.svg` and
  `frontend/desktop/build/icon.png`) from
  [wxyhgk/retain-pdf](https://github.com/wxyhgk/retain-pdf). We reuse the
  distinctive folded-page / R / reading-lines mark in a rounded tile; only the
  artwork is adapted, not the desktop application code. Licensed under the MIT
  License, reproduced below:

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
  the SIL Open Font License, Version 1.1. The complete license text is in
  `assets/OFL-NotoSansSC.txt`.

## Runtime dependencies

The following packages are installed from npm when the plugin is installed;
they are not modified or rebundled by this repository.

| Package | Version | License | Project |
| --- | --- | --- | --- |
| `@napi-rs/canvas` | 0.1.80 | MIT | https://github.com/Brooooooklyn/canvas |
| `fontkit` | 3.1.1 | MIT | https://github.com/foliojs/fontkit |
| `onnxruntime-node` | 1.31.1 | MIT | https://github.com/microsoft/onnxruntime |
| `pdf-lib` | 1.17.1 | MIT | https://github.com/Hopding/pdf-lib |
| `pdfjs-dist` | 4.10.38 | Apache-2.0 | https://github.com/mozilla/pdf.js |
| `yaml` | 2.8.1 | ISC | https://github.com/eemeli/yaml |

## OCR models

The PP-OCRv6 detection and recognition models are not included in this
repository. At runtime the plugin reads the copy already present on the user's
machine (for example STranslate's plugin cache) or the path configured through
`RETAINPDF_OCR_DET_DIR` / `RETAINPDF_OCR_REC_DIR`. Their licenses and terms are
those of their respective publishers.
