# YourTool

Free PDF tools. Twelve of them run entirely in your browser — merge, split, compress, rotate, convert, watermark, number, protect, unlock, extract, and reorder PDFs, no uploads. PDF to Word and OCR run on the server (see below), and so does the universal file converter: documents, spreadsheets, images, audio, video, archives, design files, maps, subtitles, fonts, and speech to text. Free accounts get 15 uses of every tool a day (5 without an account); Premium gets 100.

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

Two tools are the exception: PDF to Word and OCR upload your file to the server, because rebuilding a .docx and reading text from images can't be done well with the browser libraries. The upload lives in memory only — it is never written to disk — and is gone as soon as the conversion finishes. The universal file converter (below) is the third exception: its uploads are held in memory or in a per-request temp dir that is deleted afterwards.

- `public/js/pdf-ops.js` — the twelve operations as pure async functions (bytes in, bytes out). It uses `@cantoo/pdf-lib` for editing PDFs and `pdfjs-dist` for rendering pages to images (compress, PDF to JPG).
- `public/js/common.js` — shared page helpers: drag-and-drop file picking, downloads, toasts, the anonymous usage ping (`POST /api/events` with only `{tool, ok}`), and the daily-limit check (`POST /api/use/:tool`) plus the upgrade banner the tool pages show when a limit is hit.
- `public/js/tools/*.js` — one small glue file per tool page: wire the inputs to an operation, show progress and errors, download the result.
- `public/vendor/` — browser copies of pdf-lib, pdf.js, and JSZip, copied from `node_modules` by `scripts/vendor-copy.js`. Gitignored; rebuilt on every `npm install`.
- `server/routes-convert.js` — the two server-side tools: `POST /api/convert/pdf-to-word` (pdfjs-dist + `docx`) and `POST /api/ocr` (tesseract.js, `eng`/`hin`). Both are rate-limited (20 requests/hour/IP, `CONVERT_RATE_LIMIT_PER_HOUR`) and check the tools table first.

## Server-side tools (PDF to Word and OCR)

PDF to Word keeps paragraphs, headings, and page breaks, and rebuilds simple column-aligned tables where it can spot them. Complex tables, merged cells, and exact page layout may not survive — that is a limit of rebuilding a document from extracted text.

OCR reads JPG/PNG images directly and renders PDF pages (up to 10) to images first. It uses tesseract.js, which is pure JavaScript/WebAssembly: no binary, no key, no cloud service. The language data downloads on first use and is cached after that, so the first OCR request is slower than the rest.

Both tools are capped per visitor per day by tier — anonymous 5, signed-up free 15, Premium 100 a day (see "Accounts, AI chat & Premium" below). The count is keyed by a hash of the visitor's IP address (anonymous) or the user id (signed in) and the date, so no raw IP is ever stored.

## Universal file converter (Phase 4)

One upload → pick a target format → download. Hub page `/convert.html`, one category page per family at `/tools/convert.html?cat=<slug>`, driven by `GET /api/convert/supported` (every family, its pairs, and whether the admin has it on). The generic endpoint is `POST /api/convert` (form fields `file` + `to`); archives also get `POST /api/convert/archive` (several files → one archive) and `POST /api/convert/extract` (one archive → its contents as a zip); images and video get `POST /api/convert/compress-image` and `POST /api/convert/compress-video`; speech gets `POST /api/convert/speech` (form field `format`: `json`, `txt` or `docx`). OCR also gained a `format` parameter: `docx` or `txt` downloads the text as a file instead of JSON.

Limits: 100 MB per upload (archives: 100 files / 100 MB in, 500 files / 200 MB out), 20 requests/hour/IP, and the usual daily tier limits — counted per family, not per format pair (anonymous 5, free 15, Premium 100 a day). The admin can switch each family off separately. Engines live in `server/converters/<family>.js`; every one exports `SUPPORTED` (`[{from, to, mime}]`, each pair verified with a real fixture) and `convertFile({buffer, fromExt, toExt})`. The engines need tools on the machine that runs the server — install them there, not just on the build machine:

| Engine | Needs on the server |
| --- | --- |
| Documents & spreadsheets (`documents.js`) | LibreOffice (`soffice` on PATH, or `SOFFICE_BIN`) |
| Images (`images.js`) | `sharp` (npm) + `bmp-js` (npm); HEIC input needs `heif-convert` (libheif) on PATH |
| Subtitles & fonts (`text.js`, `fonts.js`) | Python 3 + `pip install fontTools brotli` (brotli only for WOFF2) |
| Audio & video (`media.js`) | `ffmpeg` + `ffprobe` on PATH (or `FFMPEG_BIN` / `FFPROBE_BIN`) |
| Archives (`archives.js`) | `7z` on PATH (or `SEVEN_ZIP_BIN`) |
| Design (`design.js`) | `sharp`, `ag-psd`, `@napi-rs/canvas`, `pdfjs-dist` (npm); SVG→PDF needs LibreOffice |
| Maps (`maps.js`) | Nothing extra (pure JS) |
| Speech (`speech.js`) | Python 3.10+ + `pip install faster-whisper`; first run downloads a ~75 MB model |

What works and what does not (each engine file says why):

- Documents: Word, PowerPoint, text, HTML, Markdown, email → PDF/Word/PowerPoint/text/HTML/EPUB; PDF → Word/text/PowerPoint (image slides). Word ↔ PowerPoint keeps editable text (headings become slide titles). EPUB and MSG cannot be read in; MOBI is not offered. PowerPoint → HTML is not offered (LibreOffice writes a frameset, not a page); spreadsheets cannot become Word files.
- Spreadsheets & data: Excel/CSV → PDF/HTML/text/each other; JSON/XML/SQL tables → CSV/Excel/PDF/text.
- Images: JPG/PNG/WebP/TIFF/BMP/GIF both ways; HEIC in only (no HEIC output); animated GIFs convert from the first frame.
- Audio & video: all 30 video pairs and 30 audio pairs, video→MP3, video→GIF (first 10 s); videos up to 10 minutes, audio up to 60.
- Archives: ZIP/7Z/TAR/TAR.GZ both ways; RAR opens but cannot be created; ISO cannot be created. Files → ZIP/7Z/TAR/TAR.GZ packs several files into one archive (the archive page's Create mode).
- Design: PSD/SVG/PDF-based AI → PNG/JPG/PDF. EPS, CDR, Figma and DWG cannot be converted. DXF is not offered: LibreCAD's console converter hangs headless (a guarded `dxfToPdf()` exists in `design.js` but is unverified — verify it on the target machine before ever registering it).
- Maps & 3D: KML/KMZ/GPX between each other or to CSV; OBJ → STL. FBX is not supported.
- Subtitles: SRT/VTT/ASS between each other or to text/Word (ASS styling is dropped).
- Fonts: TTF/OTF/WOFF/WOFF2 between each other, except TTF→OTF.
- Speech to text: audio/video → transcript. The pipeline works, but word accuracy on real speech is unverified — treat the first real-speech results as a smoke test.
- Python → EXE/APK/IPA is not offered (needs full SDKs and signing).

Phone numbers: the site used to collect an optional phone number at signup so the owner could message users on WhatsApp. That was removed (27 Nov 2026): no phone field on signup, no phone column or WhatsApp button in the admin Users list, no phone in the CSV export, and the `phone` column is dropped from the `users` table (with a migration for existing databases). The admin "Email users" box and CSV export are the way to reach users now.

## SEO: deep links, sitemap, robots (Phase 5)

Every tool and every converter pair has its own direct URL, so a
search result can land on the task itself instead of the homepage:

- Tools: `/merge-pdf`, `/split-pdf`, `/compress-pdf`, `/rotate-pdf`,
  `/jpg-to-pdf`, `/pdf-to-jpg`, `/watermark-pdf`, `/page-numbers`,
  `/protect-pdf`, `/unlock-pdf`, `/extract-pages`, `/reorder-pages`,
  `/pdf-to-word`, `/ocr` — each serves its tool page.
- Converter pairs: `/word-to-pdf`, `/pdf-to-ppt`, `/ppt-to-word`,
  `/pdf-to-txt`, `/jpg-to-png`, `/mp4-to-mp3`, … — one per pair (255
  of them), each opening the converter with that pair already
  selected. The same pair also works under `/convert/` (e.g.
  `/convert/pdf-to-word`). Files to an archive have their own links
  too: `/files-to-zip`, `/files-to-7z`, `/files-to-tar`,
  `/files-to-gz`.
- The query form works as well:
  `/tools/convert.html?cat=convert-documents&from=pdf&to=docx`.

Each deep link carries its own `<title>`, meta description, H1,
canonical URL, Open Graph tags and JSON-LD (`WebApplication`). The
pair URLs are built from the same pair list the converter itself
uses (`server/convert-urls.js` is the single place that turns a
pair into a slug), so the sitemap, the `/api/convert/supported`
response and the pair links on the category pages can never drift
apart. Two pairs can share a slug (doc and docx are both "Word") —
the everyday format wins the pretty URL and the other pair stays
reachable through the query form.

- `GET /sitemap.xml` lists every canonical URL (tools, pairs,
  plain pages) plus the ten converter category pages
  (`/tools/convert.html?cat=<family>`, 279 URLs in total). `GET
  /robots.txt` allows crawling, keeps `/admin` and `/api/` out, and
  points at the sitemap.
- **IndexNow.** After a deploy, `node scripts/indexnow-submit.mjs`
  sends the sitemap URLs to Bing/Yandex (and through Bing,
  DuckDuckGo) so changed pages are picked up without waiting for
  the next crawl. The key is `INDEXNOW_KEY` in `server/seo.js`,
  served as plain text at `https://gopalesprit6-bit.github.io/yourtool/public/<key>.txt` — the
  key is public by design (it is a verification file, not a
  secret) and must not change between deploys. Verify it at
  go-live in Bing Webmaster Tools (see the checklist below).
- The homepage shows all ten converter families as cards (like the
  PDF tool cards), plus popular conversion cards, a "View all
  converters" link, and "Converter" in the nav on every page — the
  converter is no longer behind one button.

## SEO: rich pages, Hindi, hreflang (Phase 7)

Phase 5 gave every page its own title and URL. Phase 7 gives the
pages something worth ranking for:

- **Rich tool pages.** All 14 tool pages and the 6 most-searched
  pair pages (`/word-to-pdf`, `/pdf-to-ppt`, `/mp4-to-mp3`,
  `/jpg-to-png`, `/pdf-to-txt`, `/files-to-zip`) have a "When to use
  it" paragraph and 3 unique FAQs each, written for that tool — no
  duplicated boilerplate. The prose lives in `public/i18n/*.json`
  under `seo.*` keys (English + Hindi are real translations; the
  other 20 languages carry the English text as a documented
  fallback, same as the 28 legal-body keys — see
  `public/i18n/README.md`). Structure (which keys, which related
  links) lives in `server/seo-content.js`. The other ~240 pair pages
  get related links only — the same FAQ on 240 pages would be
  duplicate content, which ranks worse than no FAQ.
- **Structured data.** Every tool and top-pair page serves FAQPage,
  HowTo and BreadcrumbList JSON-LD alongside the existing
  WebApplication block. All of it is in the raw HTML.
- **Internal linking.** Every tool page links to 4 related tools or
  pairs (e.g. PDF to Word links to Word to PDF, PDF to Text, PDF to
  PowerPoint and OCR); every pair page links to its reverse pair and
  neighbours. All links use the existing deep URLs.
- **Server-rendered language.** The `<title>`, meta description,
  H1, lede, uses paragraph and FAQs are rendered by the server in
  the visitor's language — from the same i18n JSON files the browser
  loader uses — so a crawler sees Hindi without running JavaScript.
  Verified by test: fetch `/merge-pdf` with `Accept-Language: hi`
  and the raw HTML contains the Hindi title, H1 and FAQs.
- **Hindi / regional SEO.** Hindi titles and metas target the
  queries people actually type: "pdf merge kaise kare", "pdf ko word
  me badle", "jpg se pdf banaye", "pdf ko text me badle", "files ko
  zip kaise banaye". Every pair page gets a Hindi title server-side
  (hand-written for the top 6, a generic Hindi template for the
  rest). This is the realistic early ranking path: the big
  English-first sites are weak on Hindi queries.
- **hreflang.** Every page carries hreflang for all 22 languages
  plus x-default. Language is a UI preference, not separate URLs, so
  each hreflang href is the same canonical URL with `?lang=<code>`
  — a real, crawlable rendering (the server honours `?lang=`, the
  browser loader reads it too and saves the choice) — while the
  canonical stays the clean URL, so the variants never split ranking
  signals. The sitemap lists only canonical URLs, never `?lang=`
  variants, and never duplicates.
- **Performance (Core Web Vitals).** Nothing new on the pages costs
  speed: no webfonts (system font stack), no images in the content,
  one 16 KB stylesheet (about 4 KB gzipped), no render-blocking
  script in `<head>` except the tiny theme snippet that stops the
  theme flashing. The SEO sections are plain server-rendered HTML.
  HTML pages now send `Cache-Control: public, max-age=300` with
  `Vary: Accept-Language, Cookie`, and the service-worker cache was
  bumped to `yourtool-v2` so the new stylesheet is not served stale.
  Measured on the build machine only — there is no live VPS to
  measure against yet, so real Core Web Vitals (LCP/CLS/INP) must be
  read from Search Console's Page Experience report after go-live.

What code cannot do: no page, however well built, outranks
iLovePDF or Smallpdf for generic English "pdf to word" on launch —
that needs backlinks and authority, which only time, real usage and
content earn. The realistic early wins are Hindi/regional queries,
long-tail English ("pdf to word converter free online", "merge pdf
online free no upload"), and brand queries ("yourtool", "yourtool
merge pdf"). Nobody can promise #1 for "pdf to word" in English,
and this README does not.

### Go-live checklist (when the domain + hosting are ready)

The site currently runs on localhost, which Google cannot index.
This phase is the groundwork; on go-live day:

1. Buy the domain (`yourtool.app`) and point its DNS at the host.
2. Deploy the site (see "Deploy it" below) and set `SITE_URL` to
   the live address (e.g. `https://gopalesprit6-bit.github.io/yourtool/public`) — canonical URLs
   and the sitemap use it. Until it is set they default to
   `https://gopalesprit6-bit.github.io/yourtool/public`.
3. In Google Search Console, add the site and submit
   `https://gopalesprit6-bit.github.io/yourtool/public/sitemap.xml`. Full steps (Gopal's action at
   go-live, free — do not sign up for anything before the site is
   live):
   a. Go to search.google.com/search-console and sign in with the
      Google account that owns the site. Add property →
      URL prefix → `https://gopalesprit6-bit.github.io/yourtool/public` → Continue.
   b. Verify ownership by DNS: Search Console shows a TXT record —
      add it at the domain registrar (Hostinger → DNS / Zone Editor
      → add TXT record, host `@`, value as shown), then click Verify.
      (HTML-file upload also works, but the DNS record survives
      redeploys; the HTML file would need re-uploading.)
   c. Left menu → Sitemaps → enter `sitemap.xml` → Submit. Status
      should turn to "Success" and show 279 URLs discovered. If it
      shows errors, check `https://gopalesprit6-bit.github.io/yourtool/public/sitemap.xml` opens
      and every `<loc>` returns 200.
   d. Wait for the first crawl (usually 1–3 days), then check
      Pages → "Why pages aren't indexed" and fix whatever it lists
      (it will list the real reasons — e.g. a page Google chose not
      to index — rather than guessing).
   e. To speed up the first pages, use URL Inspection: paste a URL
      (start with `/`, `/merge-pdf`, `/pdf-to-word`,
      `/word-to-pdf`), click "Request indexing". Do the top 10–20
      pages this way; do not request all 270 at once — Google
      rate-limits it and the sitemap already lists them.
   f. After a week, check Performance → Queries to see which queries
      already show the site (expect Hindi and long-tail queries
      first — see the Phase 7 section), and Experience → Core Web
      Vitals for the real LCP/CLS numbers from visitors.
   g. Bing Webmaster Tools (free, same idea, about 15 minutes):
      bing.com/webmasters → Add site → import from Google Search
      Console (one click, copies the verification) or verify by the
      same DNS TXT record → submit the same sitemap URL under
      Sitemaps. Bing also feeds DuckDuckGo, so this covers more than
      Bing alone. Then verify the IndexNow key: in Bing Webmaster
      Tools the key file `https://gopalesprit6-bit.github.io/yourtool/public/<key>.txt` (key in
      `server/seo.js`, `INDEXNOW_KEY`) must answer with the key
      itself — and after every deploy run `node
      scripts/indexnow-submit.mjs` so Bing learns about changed
      URLs at once instead of at the next crawl.
   h. Do not pay anyone for "SEO submission" or "guaranteed #1
      ranking" — both submissions above are free, and no one can
      guarantee #1 (see the Phase 7 section).
4. Publish the Google OAuth app (it is still in Testing mode — only
   the test user can sign in) and add the production redirect URI
   `https://gopalesprit6-bit.github.io/yourtool/public/api/auth/google/callback` to the OAuth
   client (see the `GOOGLE_CLIENT_ID` row below). Then sign in once
   with a Google account that is NOT the test user, to prove it
   works end to end.
5. In the Razorpay Dashboard → Settings → Webhooks, add
   `https://gopalesprit6-bit.github.io/yourtool/public/api/payments/webhook` (tick
   `payment.captured` and `payment.failed`) and put the webhook
   secret in `.env` as `RAZORPAY_WEBHOOK_SECRET`. Without this, a
   payment whose browser tab closes mid-checkout takes the money
   and never activates Premium.
6. Set `SESSION_SECRET` to a random string of at least 32
   characters — the server refuses to start in production without
   one.
7. Run the first backup and test the restore once:
   `node scripts/backup-db.mjs`, then copy the newest file in
   `data/backups/` over a scratch copy and open it (see the script
   header). After that, back up daily — Task Scheduler on Windows,
   cron on Linux — and keep a copy off the machine (a second drive
   or Backblaze B2, free for the first 10 GB).
8. Add a free uptime monitor (UptimeRobot, free tier: 50 monitors,
   5-minute checks) on `https://gopalesprit6-bit.github.io/yourtool/public/api/health`, so a
   crashed server is noticed in minutes instead of days.
9. Optional: upgrade Firebase to Blaze (no base fee — it only bills
   above the free quotas, about $0.45 a month at 100,000 page views
   a day) so the ad panel does not silently stop at 50,000
   Firestore reads a day.

No ranking is promised: where a page lands depends on the live
domain, time, and competition. What is promised is that every page
is reachable, has its own title and description, and is listed in
the sitemap from day one.

## SEO pass (29 Nov 2026)

Four read-only audits, then the fixes — no strategy change, just
the gaps the audits found in code:

- **IndexNow** (`server/seo.js` `INDEXNOW_KEY`, `scripts/indexnow-submit.mjs`):
  the key file is served at `/<key>.txt`; run the script after every
  deploy (see the go-live checklist).
- **No duplicate pair page.** `/convert/pdf-to-word` canonicalises
  to the `/pdf-to-word` tool page and is out of the sitemap (269
  pair/tool/plain URLs before categories); the pair view itself got
  its own uses + 3 FAQs (`PAIR_SEO['/pdf-to-word']`, prefix
  `pair.pdfToWord`) so it is not a thin alias.
- **Category pages are real pages now:** all ten are in the sitemap
  (279 URLs total), and each serves og:url + WebApplication +
  BreadcrumbList JSON-LD plus its pair links server-rendered, so a
  crawler sees the outbound links without JavaScript.
- **One source of truth for tool descriptions:** `serveToolPage()`
  injects the i18n `seo.*.meta` string as the meta description,
  og:description and WebApplication description at serve time, for
  the served language; the static files match it too.
- **Internal links use pretty URLs** everywhere (homepage tool
  cards, nav on every page, converter hub) — the `/tools/*.html`
  files still serve, with canonicals to the pretty URLs.
- **Redirects:** bare `/tools/convert.html` → 301 to `/convert.html`;
  any `?cat=` on `/convert.html` → 301 to `/convert.html`.
- **Branded 404** (`public/404.html`, noindex) for unknown
  `/convert/<slug>` addresses.
- **Pair HowTo steps are pair-specific** (from/to names, English +
  Hindi), with the visible `<ol>` and the JSON-LD HowTo carrying
  the same three strings. The generic family description tail
  (`FAMILY_BLURBS`) is a known limitation, left as-is.
- **Performance:** pdf-lib loads lazily on first tool use (it was
  ~89% of a tool page's first load); ad slots reserve their height
  (90px, 50px under 480px) before the ad appears; the jszip script
  on the PDF-to-JPG page is deferred; the i18n loader fetches
  languages + English strings + `/api/site` in parallel; the
  service-worker cache is `yourtool-v5`.
- **Hindi fixes** (en+hi only): `landing.privateTitle`,
  `landing.converterTitle`, `seo.merge.faq3a` (Hindi button label),
  `seo.merge.uses` (no `(arrows)` gloss), `seo.pdfToWord.faq2a`,
  and the Roman-first seo titles/metas made Devanagari-led like
  `seo.pdfToWord.title`. The 20-language seo.* translation stays
  deferred.

Known limitation: the pair pages' generic family description tail
is still templated per family, not per pair.

## Heavy traffic (Phase 6)

What happens when many people convert at once:

- The twelve browser tools never touch the server, so they cost
  nothing no matter how many people use them. The load is the
  server-side work: PDF to Word, OCR, the converter, speech.
- One queue for all of it (`server/queue.js`): 2 conversions run at
  a time, the rest wait in line (20 max). When the line is full the
  server answers 503 "Server is busy right now — please try again
  in a minute" instead of piling up until it runs out of memory or
  stops answering. A request turned away costs the visitor nothing
  — no daily allowance is used, and the tool page shows the message
  as-is.
- Every job has a hard timeout (6 minutes; speech 11). The engines
  kill their own tools sooner (LibreOffice 2 min, ffmpeg 5 min,
  Python 30 s); the queue timeout is the backstop for work that
  hangs in plain JavaScript. Temp files are deleted after every job,
  win or lose (each engine deletes its temp dir in a finally block).
- One rate-limit bucket shared by every heavy endpoint: 20
  requests/hour/IP (`CONVERT_RATE_LIMIT_PER_HOUR`). Before this
  phase each endpoint had its own bucket, so one IP could fire 20 an
  hour at each of the seven routes. The daily tier limits (anon 5 /
  free 15 / Premium 100 per family) are unchanged.
- Responses are gzipped (`compression`) and static files carry cache
  headers (CSS/JS 1 hour, the browser libraries in `public/vendor/`
  7 days — they only change when a dependency is bumped).
- `GET /api/health` answers `{ ok, uptimeSeconds, queue: { active,
  queued, maxConcurrent, maxQueue, completed, timedOut,
  rejectedBusy } }`. The admin dashboard has a "Server load"
  section that reads it every 10 seconds.

Measured on the build machine (a VM with 1.5 shared vCPUs, 6 GB RAM
— slower than the VPS): 20 concurrent txt→pdf conversions
(LibreOffice, the heaviest path) all finished in ~21 seconds, about
1 conversion a second, and the server stayed up throughout. On the
1-vCPU VPS the number will be in the same range; small conversions
(images, fonts, subtitles) are much faster.

Honest limits: one 4 GB box handles roughly 1 LibreOffice
conversion a second sustained — about 3,600 an hour if the queue
never empties. In practice the daily tier limits (5/15/100 per
visitor) cap real usage far below that, and most conversions are not
LibreOffice. What one box cannot do: a sudden burst of hundreds of
simultaneous video conversions (ffmpeg is the hungriest engine), or
unlimited growth. When traffic outgrows one box, the next steps in
order are: (1) a bigger VPS (Hostinger KVM 2: 2 vCPU / 8 GB — same
setup, raise `CONVERT_MAX_CONCURRENT` to 4); (2) a second server
behind a load balancer with a shared database — a bigger change, the
in-memory rate limiter and queue would need Redis, and that is not
built yet.

### Putting Cloudflare in front (free, at go-live)

Cloudflare's free plan adds a CDN (static files served from servers
near the visitor) and DDoS protection in front of the site, with no
code changes — the site is already ready for it (gzip on, cache
headers on, `/api/health` for monitoring, real visitor IPs via
`X-Forwarded-For` when `NODE_ENV=production`):

1. Create a free account at cloudflare.com and add the domain
   (yourtool.app) — Cloudflare scans the DNS records; check it found
   the ones the host needs.
2. Point the domain's A record at the VPS IP (the host gives it).
   Keep the record proxied (orange cloud) so traffic flows through
   Cloudflare.
3. In Cloudflare → SSL/TLS, set the mode to Full (strict) once the
   server has a certificate (Caddy or nginx + Let's Encrypt on the
   VPS — see "Deploy it").
4. Optional: in Cloudflare → Caching, set Browser Cache TTL to
   "Respect Existing Headers" so the site's own cache headers rule.
5. Nothing to change in the site's code. The rate limiter still sees
   real visitor IPs because the server trusts one proxy hop
   (`NODE_ENV=production`).

### Keeping it running (PM2 / systemd)

On the VPS the server must restart itself if it crashes or the
machine reboots. Two ways — pick one:

PM2 (simpler — the repo ships `ecosystem.config.cjs`, which runs
`scripts/start-prod.js` with `NODE_ENV=production`, one process,
auto-restart after 3 seconds up to 10 times, and a restart if the
process ever grows past 512 MB):

```sh
npm install -g pm2
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup   # Linux only — prints a command that makes PM2 start on boot. On Windows it does not apply: after a reboot run `pm2 resurrect` from the project folder instead.
pm2 install pm2-logrotate   # keeps the logs from growing forever
pm2 set pm2-logrotate:max_size 10M
pm2 status    # shows the process; pm2 logs yourtool shows the log
pm2 restart yourtool   # after a code update
```

Deploying a new version under PM2:

```sh
git pull
pm2 restart yourtool
```

One process only (`instances: 1`, fork mode): the conversion queue,
rate limits and daily counters live in memory, so two processes
would each enforce half the limits and queue half the work.

systemd (no extra install — copy `scripts/yourtool.service` to
`/etc/systemd/system/yourtool.service`, fix the paths inside, then):

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now yourtool
sudo systemctl status yourtool
sudo systemctl restart yourtool   # after a code update
```

On the PC the server runs under PM2 too (`pm2 start
ecosystem.config.cjs` from the project folder, which runs
`scripts/start-prod.js` with `NODE_ENV=production`), so a crash
restarts itself after 3 seconds (verified 29 Nov 2026: killing the
node process brought it back under PM2, restarts: 1, status online).
If the PC itself restarts, run `pm2 resurrect` once from the project
folder — the process list is saved (`pm2 save`), so it comes back.
A Task Scheduler logon task for this could NOT be created from the
agent session (Windows answered "Access is denied" for an ONLOGON
trigger); create it by hand from an elevated prompt if wanted, or
just run `pm2 resurrect` after a reboot. The old way (`npm start`
in a console window) is dev mode: no HSTS, no Secure cookies, and no
auto-restart — do not use it any more.

## Ads & premium

- Ad slots: every tool page and the home page have one slot (`<div class="ad-slot">`). It stays hidden and takes no space until `public/js/adsense.js` fills it with a real ad — an empty slot never shows. The slot ids and the on/off switch live in the admin dashboard ("Advertising (AdSense)"), not in the page HTML.
- Custom ad code: any other ad network's snippet can be pasted in the same admin section (head and body fields, up to 20,000 characters each). It runs on every page, but only after the visitor accepts the cookie banner. Only paste code from a network you trust — bad code can break the site or show scammy ads. Other networks' snippets may also be blocked by the site's Content-Security-Policy, which only allows Google's ad domains (plus Razorpay and Firebase): if a network's ads do not show, its domains have to be added to the policy in `server/server.js` first.
- Custom ad (Firebase): your own poster or video, controlled from Firebase, not from the admin dashboard. The panel (`public/js/custom-ad.js`, slot `<div class="custom-ad">` on the homepage and every tool page) reads one Firestore document — collection `site`, document `ads` — with fields `enabled` (boolean), `type` (`image` or `video`), `mediaUrl` (public https link to the poster/video), `linkUrl` (where a click goes), `title`. When the document is enabled with a usable media URL the panel shows it; otherwise it renders nothing — no empty box. The Firebase web config lives in `public/js/firebase-config.js` (public keys by design, never in `.env`); the Firestore rules must keep the document publicly readable and writable by nobody (write: `if false`) so only the Firebase console can change it. To run an ad: upload the poster/video somewhere public (Firebase Storage works, any public https link works), paste the link into `mediaUrl`, set `enabled` to true — the panel updates the next time any page loads.
- Daily limits are per tool, per day (the day ends at midnight IST), and depend on the tier: anonymous 5, signed-up free 15, Premium 100. The admin dashboard ("Ads & Premium") sets all three limits. The `premium_enabled` switch from Phase 2 is gone — Premium is now per user, not a site-wide switch.

### AdSense readiness (wired in — needs a live site + approval)

Google AdSense is wired in (`public/js/adsense.js`, admin dashboard → "Advertising (AdSense)", CSP in `server/server.js` already allows Google's ad domains). What is still missing is all on Google's side, and it only works once the site is live:

- **Approval: the site must be live on its domain first.** AdSense does not approve localhost sites. Once `yourtool.app` is live, sign up at adsense.google.com, add the site, and wait for Google's review of the live site — approval typically takes days (sometimes longer), and Google can refuse a site with too little content or traffic. Only after approval does Google give a publisher ID (`ca-pub-…`) and slot IDs to paste into the admin dashboard.
- **How the code runs.** With the publisher ID and slot IDs saved and advertising enabled, the AdSense loader runs only for visitors who accepted the cookie banner — no ad request happens before consent, and declining the banner means no ads at all. With Auto ads on, Google places the ads itself and the slot IDs are ignored; with Auto ads off, each page's `.ad-slot` is filled with the slot ID for that page type (home / tool / converter), falling back to the tool slot when a type has no ID.
- **Honest earnings note.** Ads pay per 1,000 views (RPM), and India traffic RPM is low — a small tools site earns very little, and zero traffic means zero earnings. AdSense pays by bank transfer only after the balance reaches the $100 threshold, which can take a long time at low traffic. The bank details and PAN are entered by the owner in his own AdSense account — never by Muse, and never in this repo or in chat.
- **Video ads need video content.** A tools site earns from display/banner ads, not video ads — there is no video on the site for a video ad to play in. With Auto ads on, Google can also show vignette/interstitial ads (full-screen ads between page views). The YouTube channel earns separately through the YouTube Partner Programme, not through this site — the two never mix.

### Advertising sales (direct ads from companies)

Separate from AdSense: a company can buy space directly, through the "Advertise With Us" page (`/advertise`, linked from the footer once the switch below is on). Three placements, each sold for one week at a time: a home-page banner below the tools grid, a banner on tool pages, and a full takeover of the custom ad panel (the Firebase panel from the "Custom ad" bullet above). How a company ad goes live:

1. The owner sets the details in the admin dashboard ("Advertising sales"): the weekly rate for each placement (empty = "Contact for pricing" on the page), the advertising contact email, and the UPI ID for payment. The "Show an Advertise link in the footer" switch puts the page in the footer.
2. The company writes to the advertising email; owner and company agree on the placement and the dates.
3. The company pays by UPI — the UPI ID is shown on the page with a copy button and a "Pay via UPI" link that opens the visitor's UPI app. Until the UPI ID is set, the page says payment details are added soon instead of showing a broken payment link.
4. The owner puts the creative in the Firebase custom-ad panel (`site/ads` document — `enabled`, `type`, `mediaUrl`, `linkUrl`, as above) for the agreed dates. The panel updates the next time any page loads.

Card and UPI payment links via Razorpay come later, after Razorpay activation — the page says so until then. No rates, email or UPI ID are ever filled in by default; the fields ship empty for the owner to fill, and no passwords or secrets go in this section.

## Accounts, AI chat & Premium (Phase 3)

### Accounts

Users sign up with an email + password (`/signup.html`) or with Google (`/api/auth/google`), and sign in at `/login.html`. Their account page (`/account.html`) shows the plan, the Premium expiry date, today's tool uses, and today's AI messages. Sessions are httpOnly cookies in the same `sessions` table as the admin login — a user session can never open `/admin`.

- There is no password-reset email yet. The admin can set a new password for any user from the admin portal (Users section → Reset password), which also signs that user out everywhere.

### Tiers and limits

| Tier | Tool uses (per tool, per day) | AI chat messages (per day) |
| --- | --- | --- |
| Anonymous (no account) | 5 | 10 |
| Free account | 15 | 30 |
| Premium | 100 | 200 |

The browser tools call `POST /api/use/:tool` before they run; a 429 shows an upgrade banner (sign up free, or go Premium). The server-side tools (PDF to Word, OCR) enforce the same limits on the server. Counts reset at midnight IST.

### Premium and Razorpay

Premium costs ₹99 for 1 month (30 days) or ₹799 for 1 year (365 days). The plan is tied to the account's email and runs from the payment date; when it expires the account falls back to free automatically. The admin can also set or clear a plan from the Users section.

Payments run through Razorpay (India, UPI/cards). The checkout is built but **switched off** until the keys are in `.env` — no real payment is ever taken without them, and no test keys are used to collect money. To switch it on:

1. Create a Razorpay merchant account and finish KYC (razorpay.com).
2. Copy the Key ID and Key Secret (Dashboard → Settings → API Keys) into `.env` as `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` — via the Secure Vault, never in chat or in code.
3. Restart the server. The upgrade buttons on the account page appear, and a payment activates Premium only after its signature checks out server-side.

### AI chat

A floating chat button (bottom right, every page) talks to `POST /api/ai/chat`, which proxies Google Gemini (free tier, model `gemini-3.5-flash-lite` by default, `GEMINI_MODEL` to change it). The key lives only in `.env` and only on the server — the browser never sees it. The bot's knowledge is `server/knowledge.js`: the 14 tools, the tiers, the prices, how-tos, and the FAQ. It answers in the user's language (Hindi, Hinglish, English) and refuses off-topic questions.

**AI chat limits — read this before promising the caps.** The free Gemini key is shared across the whole site: `gemini-3.5-flash-lite` allows about 15 requests a minute and 500 a day, site-wide. That is enough for the advertised caps (anonymous 10, free 30, Premium 200 a day) at the traffic a new site gets, because one visitor rarely uses their whole allowance. The old default, `gemini-3.5-flash`, allowed only about 20 requests a day for the whole site — one Premium user alone would have used it up, so it was changed. If the chat ever starts failing with quota errors at real traffic, the fix is to enable billing on the Google Cloud project (about $0.005 a chat message; roughly $30 a month at 200 messages a day) — not to raise the caps.

To switch it on: create a free API key at Google AI Studio (aistudio.google.com) under the site's Google account and put it in `.env` as `GEMINI_API_KEY`. Until then the chat answers "AI chat is not set up yet". `AI_CHAT_MOCK=1` (never in production) answers with a canned reply instead of calling Google — it exists only so the browser tests can check the widget without a key.

### Google sign-in

To switch it on:

1. In Google Cloud Console (console.cloud.google.com), under the site's Google account, create a project (or reuse the Firebase project), enable the Google Identity API, and create an OAuth client ID (Web application).
2. In the client, add the authorised redirect URI — the site's address plus `/api/auth/google/callback` (locally `http://localhost:3000/api/auth/google/callback`).
3. Put the client ID and secret in `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, restart the server. The "Continue with Google" button appears on the signup and login pages.

### Admin: Users, CSV export, email

The admin portal has a **Users** section: every registered user in one table — name, email, signup method (Google / Email), plan, plan expiry, last active, signup date — with search. A **Download CSV** button exports name, email, method, plan, expiry, and signup date for mailing from your own Gmail.

**Email users** (in the admin portal) sends one email to every registered user, all addresses in BCC. It only works when SMTP is configured in `.env`:

```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=<your Gmail address>
SMTP_PASS=<a Gmail app password, never the Gmail password>
SMTP_FROM=<the Gmail address>
```

The free way: a Gmail account with 2-step verification and an app password (Google Account → Security → App passwords). Gmail's free limit is 500 recipients a day. Until SMTP is set up, the compose box says so and points at the CSV export instead.

Privacy: user emails are visible **only** inside the admin portal (admin login required) — never on public pages, never in the repo, never in logs. They are for website-related messages only.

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
scripts/backup-db.mjs    daily backup of data/pdfkaro.db to data/backups/ (keeps 7 days)
server/                  backend (admin portal, /api/site, /api/events)
server/limits.js         ads/premium settings + the daily conversion allowance
server/routes-convert.js the server-side tools (PDF to Word, OCR, file converter)
server/queue.js          the conversion queue: 2 at a time, the rest wait, full line answers "busy" (Phase 6)
server/seo.js         pretty URLs per tool/pair, sitemap.xml, robots.txt (Phase 5)
server/convert-urls.js  pair → pretty-URL slug + display names (single source of truth)
server/converters/     converter engines, one file per family (see "Universal file converter")
tests/                   fixtures + the Node test suite
e2e/                     Playwright browser checks (all 14 tools + converter hub and pages)
```

## Brand

The brand lives in one place: `config/brand.json`. HTML pages use `{{BRAND_NAME}}` and `{{BRAND_TAGLINE}}` placeholders, which the server replaces when serving a page. JavaScript reads the brand from `GET /api/site` (see `applyBrand()` in `public/js/common.js`). Never hardcode the brand name anywhere else.

## Tests

```sh
npm test
```

Runs `tests/test-pdf-ops.mjs`, which exercises all twelve browser operations in Node against fixtures in `tests/fixtures/` (built by `tests/make-fixtures.mjs` if missing), `tests/test-admin.mjs` for the admin API, and `tests/test-server-tools.mjs`, which starts the real server and checks both new endpoints, including the disabled-tool and rate-limit behaviour. The OCR check needs the tesseract language data download; if that is unavailable it fails loudly rather than passing quietly. pdf.js runs on its legacy build with the worker disabled, and `@napi-rs/canvas` provides the canvas it renders into — so compress and PDF-to-JPG are genuinely tested, not stubbed. The converter suites (`tests/test-convert-*.mjs`) check every engine pair against real fixtures plus the HTTP routes; engine checks skip gracefully on a machine without LibreOffice / ffmpeg / 7z, and the speech endpoint is not covered by an automated test (it needs a model download — verified manually instead).

```sh
npm run e2e   # needs the server running on :3000; drives all 14 tool pages plus the converter hub and category pages in Chromium
```

```sh
node e2e/mobile-check.mjs   # phone/tablet layout: 4 viewports x 6 pages, checks horizontal overflow, console errors and the cookie banner text, with screenshots in ~/workspace/yourtool-ops/mobile-shots/
```

Service-worker cache discipline: the app shell and static assets are
cached under a versioned name (`CACHE` in `public/sw.js`, currently
`yourtool-v5`). **Bump that version on any change to the shell or a
static asset** (HTML, CSS, JS, icons) — the version is the only
invalidation, so a deploy without a bump serves visitors the old
files from cache. Only `res.ok` responses are cached, so a failed
fetch never poisons the cache.

## Deploy it

Nothing here buys or signs up for anything — this is the checklist for when the site is ready to go live. Pick one host and follow its row; the site itself needs no changes, only environment variables.

| Host | How |
| --- | --- |
| Render | New Web Service → connect the repo → Build Command `npm install` → Start Command `node scripts/start-prod.js` → set the env vars below. Free tier sleeps when idle; the first visit after a nap is slow. |
| Railway | New Project → deploy from the repo → same build/start commands and env vars. |
| Plain VPS | Install Node 22+, copy the project, `npm install`, create `.env` (below), then run it under PM2 (`pm2 start ecosystem.config.cjs`) or a systemd service (`scripts/yourtool.service`). Put nginx or Caddy in front for HTTPS. The pick is Hostinger KVM 1 (1 vCPU / 4 GB RAM) — India billing, UPI and RuPay work (DigitalOcean needs an international Visa/Mastercard, which is why it is not the pick). The ₹599/mo rate is the 24-month upfront term — check the 1-month price at checkout, since the plan is to pay monthly, not yearly. |

Environment variables (set these on the host; locally they live in `.env`, which is never committed):

| Variable | What it does |
| --- | --- |
| `SITE_URL` | Public address the canonical URLs and sitemap use (default `https://gopalesprit6-bit.github.io/yourtool/public`). Set it to the live domain on go-live. |
| `ADMIN_USER` / `ADMIN_PASSWORD` | Admin login for `/admin`. Set both, then run `node scripts/setup-admin.js` once on the host (or once locally — the admin lives in `data/pdfkaro.db`, which is not in Git, so a fresh host needs its own setup run). |
| `SESSION_SECRET` | Random string mixed into session token hashes — at least 32 characters in production; the server refuses to start without one. Generate with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Changing it signs everyone out. |
| `PORT` | Port to listen on (hosts usually set this themselves; default 3000). |
| `HOST` | Address to bind to (default `0.0.0.0`). `127.0.0.1` keeps the site local-only. |
| `CONVERT_RATE_LIMIT_PER_HOUR` | Per-IP hourly cap shared by every heavy endpoint (PDF to Word, OCR, converter, archives, speech) — one bucket, not one per endpoint (default 20). |
| `CONVERT_MAX_CONCURRENT` | How many heavy conversions run at once (default 2 — safe on a 4 GB box; raise to 4 on a 2-vCPU box). |
| `CONVERT_MAX_QUEUE` | How many conversions may wait in line before the server answers "busy" (default 20). |
| `CONVERT_JOB_TIMEOUT_MS` | Hard cap on one conversion job in ms (default 360000 = 6 min; speech gets 660000). |
| `SOFFICE_BIN` / `FFMPEG_BIN` / `FFPROBE_BIN` / `SEVEN_ZIP_BIN` | Where the converter engines find LibreOffice, ffmpeg/ffprobe and 7z when they are not on PATH (default: `soffice`, `ffmpeg`, `ffprobe`, `7z`). |
| `NODE_ENV` | Set to `production` on a host (the start-prod script does this). The server then trusts one proxy hop, so rate limits see real visitor IPs. |
| `GEMINI_API_KEY` | Google Gemini API key for the AI chat (free tier, from Google AI Studio). Without it the chat answers "not set up yet". Never in code or Git. |
| `GEMINI_MODEL` | Gemini model for the chat (default `gemini-3.5-flash-lite`). The old default `gemini-3.5-flash` allows only about 20 free requests a day for the whole site, so it was changed — `flash-lite` allows about 15 a minute / 500 a day. Set this to switch models. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth client for "Continue with Google". Without them the button is hidden. `GOOGLE_REDIRECT_URI` overrides the callback address (default: the site's own address + `/api/auth/google/callback`). While the OAuth consent screen is in Testing mode, only listed test users can sign in. When the domain goes live, add the production redirect URI `https://gopalesprit6-bit.github.io/yourtool/public/api/auth/google/callback` to the OAuth client in Google Cloud Console (APIs & Services → Credentials), or Google sign-in will fail on the live site. |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | Razorpay merchant keys for Premium checkout. Without them payments stay switched off. |
| `RAZORPAY_WEBHOOK_SECRET` | Razorpay webhook secret (Dashboard → Settings → Webhooks, URL `https://gopalesprit6-bit.github.io/yourtool/public/api/payments/webhook`, tick `payment.captured` + `payment.failed`). Without it, a payment whose browser tab closes mid-checkout takes the money and never activates Premium. |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | SMTP for the admin "Email users" box and for password-reset emails (Gmail app password is the free way). Without them the email box says so and the CSV export is the way to mail users, and the "Forgot password?" form tells the user to contact the admin instead. |
| `AI_CHAT_MOCK` | Set to `1` (never in production) to answer chat with a canned reply instead of calling Google — for browser tests only. |

Things that do not survive a fresh deploy (they live outside Git by design): the SQLite database (`data/pdfkaro.db` — admin user, tool toggles, usage stats, ads/premium settings) and the tesseract language data cache (re-downloads on first OCR). **Back the database up daily** — `node scripts/backup-db.mjs` writes a dated copy to `data/backups/` and keeps the last 7; run it from Task Scheduler on Windows or cron on Linux, and keep a copy off the machine (a second drive or Backblaze B2, free for the first 10 GB). On Windows the daily task is one command (runs 03:00 every day): `schtasks /Create /TN "YourTool daily database backup" /TR "cmd /c cd /d C:\Users\gopal\Documents\YourTool && node scripts\backup-db.mjs" /SC DAILY /ST 03:00 /F` — check it with `schtasks /Query /TN "YourTool daily database backup"`. The script writes to a temp name and renames over the same-day file (a second run the same day works), runs `integrity_check` on every backup it writes, and exits loudly if the backup is bad. Once a week, copy the newest file from `data/backups/` off the machine (Google Drive, OneDrive, or an external drive) and keep at least the last two weekly copies there — a backup on the same disk does not help if the disk dies. A backup is only useful if the restore was tried once — test it as the script header explains. The converter engines also need their tools on the host (LibreOffice, ffmpeg, 7z, Python with fontTools/faster-whisper — see "Universal file converter" above); a fresh host without them serves the converter pages but every conversion fails with a clear error. If the host wipes its disk on every deploy, attach a persistent disk for `data/` or the stats and settings reset each time.

## Add a new tool

1. Add the operation to `public/js/pdf-ops.js` (bytes in, bytes out).
2. Add a page in `public/tools/<name>.html`, copying the layout of an existing tool page. Keep the same element ids (`drop-zone`, `file-input`, `file-list`, `run-btn`, `status`, `result`) so the shared helpers fit. Include the ad slot block before the how-it-works section, copied from any other tool page.
3. Add a glue file in `public/js/tools/<name>.js` (under ~120 lines).
4. Add a card to `public/index.html` and a case to `tests/test-pdf-ops.mjs`.
5. Add the slug to `server/tools.js` so it appears in `GET /api/tools` and the admin toggles.

A tool that needs the server (like PDF to Word and OCR) goes in `server/routes-convert.js` instead: multipart upload, memory storage only, check the tool is enabled, rate-limit it, and record the event. See the two existing routes before adding a third.

## Copyright and licence

Copyright © 2026 Gopal Kumar. All rights reserved.

YourTool is proprietary software, not open source. No copying, redistribution, cloning, scraping, hosting or commercial use of this code, design, text or branding is permitted without prior written permission from Gopal Kumar. See [LICENSE](LICENSE). Third-party open-source libraries used by some tools remain under their own licences; see [NOTICE](NOTICE) and [docs/open-source-credits.md](docs/open-source-credits.md).
