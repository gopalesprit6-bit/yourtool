# PDFKaro

Free PDF tools. Twelve of them run entirely in your browser — merge, split, compress, rotate, convert, watermark, number, protect, unlock, extract, and reorder PDFs, no uploads. Two more, PDF to Word and OCR, run on the server (see below). Free accounts get 15 uses of every tool a day (5 without an account); Premium gets 100.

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
- `public/js/common.js` — shared page helpers: drag-and-drop file picking, downloads, toasts, the anonymous usage ping (`POST /api/events` with only `{tool, ok}`), and the daily-limit check (`POST /api/use/:tool`) plus the upgrade banner the tool pages show when a limit is hit.
- `public/js/tools/*.js` — one small glue file per tool page: wire the inputs to an operation, show progress and errors, download the result.
- `public/vendor/` — browser copies of pdf-lib, pdf.js, and JSZip, copied from `node_modules` by `scripts/vendor-copy.js`. Gitignored; rebuilt on every `npm install`.
- `server/routes-convert.js` — the two server-side tools: `POST /api/convert/pdf-to-word` (pdfjs-dist + `docx`) and `POST /api/ocr` (tesseract.js, `eng`/`hin`). Both are rate-limited (20 requests/hour/IP, `CONVERT_RATE_LIMIT_PER_HOUR`) and check the tools table first.

## Server-side tools (PDF to Word and OCR)

PDF to Word keeps paragraphs, headings, and page breaks, and rebuilds simple column-aligned tables where it can spot them. Complex tables, merged cells, and exact page layout may not survive — that is a limit of rebuilding a document from extracted text.

OCR reads JPG/PNG images directly and renders PDF pages (up to 10) to images first. It uses tesseract.js, which is pure JavaScript/WebAssembly: no binary, no key, no cloud service. The language data downloads on first use and is cached after that, so the first OCR request is slower than the rest.

Both tools are capped per visitor per day by tier — anonymous 5, signed-up free 15, Premium 100 a day (see "Accounts, AI chat & Premium" below). The count is keyed by a hash of the visitor's IP address (anonymous) or the user id (signed in) and the date, so no raw IP is ever stored.

## Ads & premium

- Ad slots: every tool page has one placeholder slot (`<div class="ad-slot">`). It stays hidden until ads are switched on in the admin dashboard. When the time comes, paste the network's snippet into that slot — one place per page, or fill it from `public/js/common.js` in one go.
- Custom ad (Firebase): your own poster or video, controlled from Firebase, not from the admin dashboard. The panel (`public/js/custom-ad.js`, slot `<div class="custom-ad">` on the homepage and every tool page) reads one Firestore document — collection `site`, document `ads` — with fields `enabled` (boolean), `type` (`image` or `video`), `mediaUrl` (public https link to the poster/video), `linkUrl` (where a click goes), `title`. When the document is enabled with a usable media URL the panel shows it; otherwise it renders nothing — no empty box. The Firebase web config lives in `public/js/firebase-config.js` (public keys by design, never in `.env`); the Firestore rules must keep the document publicly readable and writable by nobody (write: `if false`) so only the Firebase console can change it. To run an ad: upload the poster/video somewhere public (Firebase Storage works, any public https link works), paste the link into `mediaUrl`, set `enabled` to true — the panel updates the next time any page loads.
- Daily limits are per tool, per day (the day ends at midnight IST), and depend on the tier: anonymous 5, signed-up free 15, Premium 100. The admin dashboard ("Ads & Premium") sets all three limits. The `premium_enabled` switch from Phase 2 is gone — Premium is now per user, not a site-wide switch.

### AdSense readiness (for later — nothing wired in yet)

Real Google ads need three things, none of which exist yet: (1) the site live on a public domain (`pdfkaro.app`, not localhost — AdSense does not approve localhost sites); (2) an AdSense account with the site approved (sign up at adsense.google.com, add the site, wait for Google's review); (3) the AdSense ad code pasted into the `.ad-slot` divs and ads switched on in the admin dashboard. The slots, the admin switch, and the CSP are already in place — only the account, approval, and snippet are missing.

## Accounts, AI chat & Premium (Phase 3)

### Accounts

Users sign up with an email + password (`/signup.html`) or with Google (`/api/auth/google`), and sign in at `/login.html`. Their account page (`/account.html`) shows the plan, the Premium expiry date, today's tool uses, and today's AI messages, and lets them add or change a phone number. Sessions are httpOnly cookies in the same `sessions` table as the admin login — a user session can never open `/admin`.

- Signup asks for an optional phone number (default country code +91). It is stored digits-only with the country code (`919876543210`), which is exactly what a `https://wa.me/<number>` link needs.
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

A floating chat button (bottom right, every page) talks to `POST /api/ai/chat`, which proxies Google Gemini (free tier, model `gemini-2.5-flash` by default, `GEMINI_MODEL` to change it). The key lives only in `.env` and only on the server — the browser never sees it. The bot's knowledge is `server/knowledge.js`: the 14 tools, the tiers, the prices, how-tos, and the FAQ. It answers in the user's language (Hindi, Hinglish, English) and refuses off-topic questions.

To switch it on: create a free API key at Google AI Studio (aistudio.google.com) under the site's Google account and put it in `.env` as `GEMINI_API_KEY`. Until then the chat answers "AI chat is not set up yet". `AI_CHAT_MOCK=1` (never in production) answers with a canned reply instead of calling Google — it exists only so the browser tests can check the widget without a key.

### Google sign-in

To switch it on:

1. In Google Cloud Console (console.cloud.google.com), under the site's Google account, create a project (or reuse the Firebase project), enable the Google Identity API, and create an OAuth client ID (Web application).
2. In the client, add the authorised redirect URI — the site's address plus `/api/auth/google/callback` (locally `http://localhost:3000/api/auth/google/callback`).
3. Put the client ID and secret in `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, restart the server. The "Continue with Google" button appears on the signup and login pages.

### Admin: Users, CSV export, email

The admin portal has a **Users** section: every registered user in one table — name, email, phone (with a one-tap `wa.me` link that opens a WhatsApp chat), signup method (Google / Email), plan, plan expiry, last active, signup date — with search. A **Download CSV** button exports name, email, phone, method, plan, expiry, and signup date for mailing from your own Gmail.

**Email users** (in the admin portal) sends one email to every registered user, all addresses in BCC. It only works when SMTP is configured in `.env`:

```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=<your Gmail address>
SMTP_PASS=<a Gmail app password, never the Gmail password>
SMTP_FROM=<the Gmail address>
```

The free way: a Gmail account with 2-step verification and an app password (Google Account → Security → App passwords). Gmail's free limit is 500 recipients a day. Until SMTP is set up, the compose box says so and points at the CSV export instead.

Privacy: user emails and phone numbers are visible **only** inside the admin portal (admin login required) — never on public pages, never in the repo, never in logs. They are for website-related messages only.

**WhatsApp:** the admin table has a per-user `wa.me` link for one-to-one chats. There is no automated bulk WhatsApp sending — that needs the WhatsApp Business API (a Meta business account, a business phone number, template approval, and a per-message cost). That is a future step, not built here.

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
| `GEMINI_API_KEY` | Google Gemini API key for the AI chat (free tier, from Google AI Studio). Without it the chat answers "not set up yet". Never in code or Git. |
| `GEMINI_MODEL` | Gemini model for the chat (default `gemini-3.5-flash`). `gemini-3.8-flash` was overloaded (503) when the key was wired; set this to switch models. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth client for "Continue with Google". Without them the button is hidden. `GOOGLE_REDIRECT_URI` overrides the callback address (default: the site's own address + `/api/auth/google/callback`). While the OAuth consent screen is in Testing mode, only listed test users can sign in. When the domain goes live, add the production redirect URI `https://pdfkaro.app/api/auth/google/callback` to the OAuth client in Google Cloud Console (APIs & Services → Credentials), or Google sign-in will fail on the live site. |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | Razorpay merchant keys for Premium checkout. Without them payments stay switched off. |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | SMTP for the admin "Email users" box (Gmail app password is the free way). Without them the box says so and the CSV export is the way to mail users. |
| `AI_CHAT_MOCK` | Set to `1` (never in production) to answer chat with a canned reply instead of calling Google — for browser tests only. |

Things that do not survive a fresh deploy (they live outside Git by design): the SQLite database (`data/pdfkaro.db` — admin user, tool toggles, usage stats, ads/premium settings) and the tesseract language data cache (re-downloads on first OCR). If the host wipes its disk on every deploy, attach a persistent disk for `data/` or the stats and settings reset each time.

## Add a new tool

1. Add the operation to `public/js/pdf-ops.js` (bytes in, bytes out).
2. Add a page in `public/tools/<name>.html`, copying the layout of an existing tool page. Keep the same element ids (`drop-zone`, `file-input`, `file-list`, `run-btn`, `status`, `result`) so the shared helpers fit. Include the ad slot block before the how-it-works section, copied from any other tool page.
3. Add a glue file in `public/js/tools/<name>.js` (under ~120 lines).
4. Add a card to `public/index.html` and a case to `tests/test-pdf-ops.mjs`.
5. Add the slug to `server/tools.js` so it appears in `GET /api/tools` and the admin toggles.

A tool that needs the server (like PDF to Word and OCR) goes in `server/routes-convert.js` instead: multipart upload, memory storage only, check the tool is enabled, rate-limit it, and record the event. See the two existing routes before adding a third.
