# PDFKaro

Free PDF tools that run entirely in your browser. Merge, split, compress, rotate, convert, watermark, number, protect, unlock, extract, and reorder PDFs — no uploads, no accounts.

## Run it

```sh
npm install   # also copies the browser libraries into public/vendor/
npm start     # serves the site on http://localhost:3000
```

Open http://localhost:3000 and pick a tool.

## How the tools work

Every tool runs 100% in the browser. A file is read into memory, processed with JavaScript, and the result downloads straight back to you. Nothing is uploaded, and the server never sees your files.

- `public/js/pdf-ops.js` — the twelve operations as pure async functions (bytes in, bytes out). It uses `@cantoo/pdf-lib` for editing PDFs and `pdfjs-dist` for rendering pages to images (compress, PDF to JPG).
- `public/js/common.js` — shared page helpers: drag-and-drop file picking, downloads, toasts, and the anonymous usage ping (`POST /api/events` with only `{tool, ok}`).
- `public/js/tools/*.js` — one small glue file per tool page: wire the inputs to an operation, show progress and errors, download the result.
- `public/vendor/` — browser copies of pdf-lib, pdf.js, and JSZip, copied from `node_modules` by `scripts/vendor-copy.js`. Gitignored; rebuilt on every `npm install`.

## Project layout

```
config/brand.json        brand name, tagline, description (single source of truth)
public/                  the site: index, tool pages, css, js
public/vendor/           browser libraries (built by npm install, gitignored)
scripts/vendor-copy.js   copies libraries from node_modules into public/vendor/
server/                  backend (admin portal, /api/site, /api/events)
tests/                   fixtures + the Node test suite for pdf-ops.js
```

## Brand

The brand lives in one place: `config/brand.json`. HTML pages use `{{BRAND_NAME}}` and `{{BRAND_TAGLINE}}` placeholders, which the server replaces when serving a page. JavaScript reads the brand from `GET /api/site` (see `applyBrand()` in `public/js/common.js`). Never hardcode the brand name anywhere else.

## Tests

```sh
npm test
```

Runs `tests/test-pdf-ops.mjs`, which exercises all twelve operations in Node against fixtures in `tests/fixtures/` (built by `tests/make-fixtures.mjs` if missing). pdf.js runs on its legacy build with the worker disabled, and `@napi-rs/canvas` (a dev-only dependency) provides the canvas it renders into — so compress and PDF-to-JPG are genuinely tested, not stubbed.

## Add a new tool

1. Add the operation to `public/js/pdf-ops.js` (bytes in, bytes out).
2. Add a page in `public/tools/<name>.html`, copying the layout of an existing tool page. Keep the same element ids (`drop-zone`, `file-input`, `file-list`, `run-btn`, `status`, `result`) so the shared helpers fit.
3. Add a glue file in `public/js/tools/<name>.js` (under ~120 lines).
4. Add a card to `public/index.html` and a case to `tests/test-pdf-ops.mjs`.
