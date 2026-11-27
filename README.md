# PDFKaro

Free PDF tools. Twelve of them run entirely in your browser — merge, split, compress, rotate, convert, watermark, number, protect, unlock, extract, and reorder PDFs, no uploads, no accounts. Two more, PDF to Word and OCR, run on the server (see below).

## Run it

```sh
npm install   # also copies the browser libraries into public/vendor/
npm start     # serves the site on http://localhost:3000
```

Open http://localhost:3000 and pick a tool.

For a production run (a host, or a PC left running as a server), use
`node scripts/start-prod.js` instead of `npm start` — it sets
`NODE_ENV=production` and starts the same server. See "Deploy it" below.

## How the tools work

Every tool runs 100% in the browser. A file is read into memory, processed with JavaScript, and the result downloads straight back to you. Nothing is uploaded, and the server never sees your files.

Two tools are the exception: PDF to Word and OCR upload your file to the server, because rebuilding a .docx and reading text from images can't be done well with the browser libraries. The upload lives in memory only — it is never written to disk — and is gone as soon as the conversion finishes.

- `public/js/pdf-ops.js` — the twelve operations as pure async functions (bytes in, bytes out). It uses `@cantoo/pdf-lib` for editing PDFs and `pdfjs-dist` for rendering pages to images (compress, PDF to JPG).
- `public/js/common.js` — shared page helpers: drag-and-drop file picking, downloads, toasts, and the anonymous usage ping (`POST /api/events` with only `{tool, ok}`).
- `public/js/tools/*.js` — one small glue file per tool page: wire the inputs to an operation, show progress and errors, download the result.
- `public/vendor/` — browser copies of pdf-lib, pdf.js, and JSZip, copied from `node_modules` by `scripts/vendor-copy.js`. Gitignored; rebuilt on every `npm install`.
- `server/routes-convert.js` — the two server-side tools: `POST /api/convert/pdf-to-word` (pdfjs-dist + `docx`) and `POST /api/ocr` (tesseract.js, `eng`/`hin`). Both are rate-limited (20 requests/hour/IP, `CONVERT_RATE_LIMIT_PER_HOUR`) and check the tools table first.

## Server-side tools (PDF to Word and OCR)

PDF to Word keeps paragraphs, headings, and page breaks, and rebuilds simple column-aligned tables where it can spot them. Complex tables, merged cells, and exact page layout may not survive — that is a limit of rebuilding a document from extracted text.

OCR reads JPG/PNG images directly and renders PDF pages (up to 10) to images first. It uses tesseract.js, which is pure JavaScript/WebAssembly: no binary, no key, no cloud service. The language data downloads on first use and is cached after that, so the first OCR request is slower than the rest.

Both tools are capped per visitor per day — 5 conversions a day on the free tier, 100 when premium mode is on (see "Ads & premium" below). The count is keyed by a hash of the visitor's IP address and the date, so no raw IP is ever stored.

## Ads & premium

This is scaffolding, not a finished business: no ad network is wired in, there are no user accounts, and no payments are taken.

- Ad slots: every tool page has one placeholder slot (`<div class="ad-slot">`). It stays hidden until ads are switched on in the admin dashboard. When the time comes, paste the network's snippet into that slot — one place per page, or fill it from `public/js/common.js` in one go.
- Custom ad (Firebase): your own poster or video, controlled from Firebase, not from the admin dashboard. The panel (`public/js/custom-ad.js`, slot `<div class="custom-ad">` on the homepage and every tool page) reads one Firestore document — collection `site`, document `ads` — with fields `enabled` (boolean), `type` (`image` or `video`), `mediaUrl` (public https link to the poster/video), `linkUrl` (where a click goes), `title`. When the document is enabled with a usable media URL the panel shows it; otherwise it renders nothing — no empty box. The Firebase web config lives in `public/js/firebase-config.js` (public keys by design, never in `.env`); the Firestore rules must keep the document publicly readable and writable by nobody (write: `if false`) so only the Firebase console can change it. To run an ad: upload the poster/video somewhere public (Firebase Storage works, any public https link works), paste the link into `mediaUrl`, set `enabled` to true — the panel updates the next time any page loads.
- Premium: the admin dashboard ("Ads & Premium") switches premium mode on or off and sets the two daily limits (free and premium) for the server-side tools. With no accounts, "premium mode" is a single site-wide switch — real per-user premium needs accounts plus a payment gateway, which is a separate piece of work.

### AdSense readiness (for later — nothing wired in yet)

Real Google ads need three things, none of which exist yet: (1) the site live on a public domain (`pdfkaro.app`, not localhost — AdSense does not approve localhost sites); (2) an AdSense account with the site approved (sign up at adsense.google.com, add the site, wait for Google's review); (3) the AdSense ad code pasted into the `.ad-slot` divs and ads switched on in the admin dashboard. The slots, the admin switch, and the CSP are already in place — only the account, approval, and snippet are missing.

## Project layout

```
config/brand.json        brand name, tagline, description (single source of truth)
config/.env.example      every environment variable, with comments
public/                  the site: index, tool pages, css, js
public/js/custom-ad.js   Firebase custom ad panel (reads site/ads, shows poster/video)
public/js/firebase-config.js  Firebase web config (public keys; fill in from the console)
public/vendor/           browser libraries (built by npm install, gitignored)
scripts/vendor-copy.js   copies libraries from node_modules into public/vendor/
scripts/start-prod.js    production start (sets NODE_ENV=production, runs the server)
scripts/setup-admin.js   creates the admin user from .env
server/                  backend (admin portal, /api/site, /api/events)
server/limits.js         ads/premium settings + the daily conversion allowance
server/routes-convert.js the two server-side tools (PDF to Word, OCR)
tests/                   fixtures + the Node test suite
e2e/                     Playwright browser checks (all 14 tools)
```

## Brand

The brand lives in one place: `config/brand.json`. HTML pages use `{{BRAND_NAME}}` and `{{BRAND_TAGLINE}}` placeholders, which the server replaces when serving a page. JavaScript reads the brand from `GET /api/site` (see `applyBrand()` in `public/js/common.js`). Never hardcode the brand name anywhere else.

## Tests

```sh
npm test
```

Runs `tests/test-pdf-ops.mjs`, which exercises all twelve browser operations in Node against fixtures in `tests/fixtures/` (built by `tests/make-fixtures.mjs` if missing), `tests/test-admin.mjs` for the admin API, and `tests/test-server-tools.mjs`, which starts the real server and checks both new endpoints, including the disabled-tool and rate-limit behaviour. The OCR check needs the tesseract language data download; if that is unavailable it fails loudly rather than passing quietly. pdf.js runs on its legacy build with the worker disabled, and `@napi-rs/canvas` provides the canvas it renders into — so compress and PDF-to-JPG are genuinely tested, not stubbed.

```sh
npm run e2e   # needs the server running on :3000; drives all 14 tool pages in Chromium
```

## Deploy it

Nothing here buys or signs up for anything — this is the checklist for when the site is ready to go live. Pick one host and follow its row; the site itself needs no changes, only environment variables.

| Host | How |
| --- | --- |
| Render | New Web Service → connect the repo → Build Command `npm install` → Start Command `node scripts/start-prod.js` → set the env vars below. Free tier sleeps when idle; the first visit after a nap is slow. |
| Railway | New Project → deploy from the repo → same build/start commands and env vars. |
| Plain VPS | Install Node 22+, copy the project, `npm install`, create `.env` (below), then run it under PM2 (`pm2 start scripts/start-prod.js --name pdfkaro`) or a systemd service. Put nginx or Caddy in front for HTTPS. |

Environment variables (set these on the host; locally they live in `.env`, which is never committed):

| Variable | What it does |
| --- | --- |
| `ADMIN_USER` / `ADMIN_PASSWORD` | Admin login for `/admin`. Set both, then run `node scripts/setup-admin.js` once on the host (or once locally — the admin lives in `data/pdfkaro.db`, which is not in Git, so a fresh host needs its own setup run). |
| `SESSION_SECRET` | Random string mixed into session token hashes. Generate with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Changing it signs everyone out. |
| `PORT` | Port to listen on (hosts usually set this themselves; default 3000). |
| `HOST` | Address to bind to (default `0.0.0.0`). `127.0.0.1` keeps the site local-only. |
| `CONVERT_RATE_LIMIT_PER_HOUR` | Per-IP hourly cap for PDF to Word and OCR (default 20). |
| `NODE_ENV` | Set to `production` on a host (the start-prod script does this). The server then trusts one proxy hop, so rate limits see real visitor IPs. |

Things that do not survive a fresh deploy (they live outside Git by design): the SQLite database (`data/pdfkaro.db` — admin user, tool toggles, usage stats, ads/premium settings) and the tesseract language data cache (re-downloads on first OCR). If the host wipes its disk on every deploy, attach a persistent disk for `data/` or the stats and settings reset each time.

## Add a new tool

1. Add the operation to `public/js/pdf-ops.js` (bytes in, bytes out).
2. Add a page in `public/tools/<name>.html`, copying the layout of an existing tool page. Keep the same element ids (`drop-zone`, `file-input`, `file-list`, `run-btn`, `status`, `result`) so the shared helpers fit. Include the ad slot block before the how-it-works section, copied from any other tool page.
3. Add a glue file in `public/js/tools/<name>.js` (under ~120 lines).
4. Add a card to `public/index.html` and a case to `tests/test-pdf-ops.mjs`.
5. Add the slug to `server/tools.js` so it appears in `GET /api/tools` and the admin toggles.

A tool that needs the server (like PDF to Word and OCR) goes in `server/routes-convert.js` instead: multipart upload, memory storage only, check the tool is enabled, rate-limit it, and record the event. See the two existing routes before adding a third.
