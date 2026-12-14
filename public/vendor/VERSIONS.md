# Third-party files (pinned)

| File | Package | Version | License |
|---|---|---|---|
| `pdfjs/pdf.min.mjs`, `pdfjs/pdf.worker.min.mjs` | pdfjs-dist (Mozilla PDF.js) | 4.10.38 | Apache-2.0 (`pdfjs/LICENSE`) |
| `tesseract/tesseract.min.js`, `tesseract/worker.min.js` | tesseract.js | 7.0.0 | Apache-2.0 (`tesseract/LICENSE`) |
| `tesseract/tesseract-core-simd-lstm.wasm.js`, `tesseract/tesseract-core-lstm.wasm.js` | tesseract.js-core | 7.0.0 | Apache-2.0 (`tesseract/LICENSE-core`) |
| `tesseract/lang/spa.traineddata.gz` | @tesseract.js-data/spa (4.0.0_best_int, from tesseract-ocr/tessdata) | 1.0.0 | Apache-2.0 (tessdata); package MIT |
| `../assets/fonts/plex-sans-latin-wght.woff2` | @fontsource-variable/ibm-plex-sans | 5.3.0 | OFL-1.1 (`../assets/fonts/LICENSE-ibm-plex-sans.txt`) |
| `../assets/fonts/source-serif-4-latin-wght.woff2` | @fontsource-variable/source-serif-4 | 5.3.1 | OFL-1.1 (`../assets/fonts/LICENSE-source-serif-4.txt`) |
| `../assets/fonts/figtree-latin-wght.woff2`, `../assets/fonts/fraunces-latin-opsz-wght.woff2` (the site's fonts; Plex and Source Serif are used only by `tools/make_images.py`) | @fontsource-variable/figtree, @fontsource-variable/fraunces | not recorded | OFL-1.1 (`../assets/fonts/LICENSE-figtree.txt`, `LICENSE-fraunces.txt`) |

PDF.js is loaded with `isEvalSupported: false`, once the page is idle (so a conversion also works with the network off). The .xlsx file is written by
`/xlsx-lite.js` (no third-party code).

Tesseract (character recognition) is loaded only when a PDF has no text (a scan or a picture statement). It runs in a
worker of the page; its files get their own Content-Security-Policy with 'wasm-unsafe-eval' (see `_headers`), the pages do not.
