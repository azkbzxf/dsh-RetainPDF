# Third-party notices

dsh-RetainPDF is an independent DeepSeek Harness plugin. Its layout-preserving
PDF translation workflow was inspired by
[RetainPDF](https://github.com/wxyhgk/retain-pdf) (MIT License, Copyright (c)
2026 RetainPDF contributors). No RetainPDF application code is bundled.

## Bundled assets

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
