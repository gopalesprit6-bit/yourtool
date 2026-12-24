# YourTool store listing draft and rejection hardening (24 Dec 2026)

Use this text (adapted per store) for Play, Microsoft, Samsung, Huawei,
PhonePe/Indus and other listings. Professional English, honest claims only.

## ASO titles (search terms people actually type, policy-safe)
- Play title (30 chars max): YourTool: PDF & Photo Tools
- Microsoft Store name: YourTool — PDF, Photo & Document Tools
- Samsung / Huawei / PhonePe (Indus) title: YourTool: PDF & Photo Tools
- Keyword/tag fields where a store offers them: pdf tools, merge pdf,
  compress pdf, image to pdf, word to pdf, pdf to word, photo resize,
  ocr, qr generator, emi calculator, cgpa calculator.
  No competitor names, no repetition stuffing (metadata policy).

## Short description (80 chars)
Merge, compress & convert PDF, photos and documents. Works offline.

## Full description
Merge PDF files, compress a PDF to 100KB for a form, convert image to
PDF, turn Word to PDF or PDF to Word, resize a photo for an online
application, scan text with OCR, generate a QR code, or calculate EMI,
CGPA, percentage and age — YourTool puts 549 everyday tools in one app:
merge, split, protect, sign and edit PDFs; open and convert Word,
Excel, PowerPoint, ZIP and EPUB files; and much more.

Everything runs on your device. Files are never uploaded, there is no
account to create, and the tools you use keep working offline. The
most-used tools are available offline from the first launch.

App features:
- Open files straight from other apps: YourTool appears in the
  "Open with" list for PDF, Word, Excel, PowerPoint, photo, audio,
  video, ZIP and EPUB files, and accepts files shared to it.
- Home-screen shortcuts for Merge PDF, Compress PDF, Open a File and
  Image Compressor.
- Works offline: priority tools are cached at install; any tool you
  open once keeps working without a connection.
- Search understands misspellings and many languages, so "exel to pdf"
  or a search in Hindi still finds the right tool.
- Dark and light themes, 22 interface languages, phone, tablet and
  desktop layouts.
- No account, no sign-up, no file uploads. Your documents stay yours.

Contains advertising. No in-app purchases.

## Why this is not a website wrapper (reviewer notes)
- Packaged as a Trusted Web Activity (Bubblewrap), not a WebView shell,
  with Digital Asset Links on the custom domain.
- Offline-first: service worker precaches the app shell and 20 priority
  tools with their scripts; runtime cache is bounded (300 entries).
- Native integration: file handlers / intent filters for 20+ file
  types, share target, launcher shortcuts, splash screen, standalone
  display, install prompt.
- All 549 tools are functional in-app with no login wall; reviewers can
  test every tool immediately.
- Minimal permissions: internet and the system file picker. Camera or
  microphone only at the point of use in tools that need them.

## Measured size and performance (24 Dec 2026 audit)
- Whole site: about 7.9 MB of static files; the app itself (TWA) is a
  small shell, well under typical store limits.
- Median tool page: 7.2 KB HTML. Largest page: 12 KB.
- Shared tool script: 1.17 MB raw, about 348 KB gzipped, cached by the
  service worker after first load; heavy libraries (PDF, OCR, office
  parsers) load on demand only in the tools that need them.
- No eager third-party scripts on tool pages.
- House-ad poster: 219 KB (compress before a paid campaign if possible).

## Content quality (repetitive-content risk)
- Every tool page has its own title, meta description (no duplicates in
  the 24 Dec audit), canonical URL, structured data, how-to steps,
  use-case text, FAQ matching the visible questions, and related-tool
  internal links.
- 23 priority tools additionally carry a hand-written worked example
  and honest limits section. Remaining thinner pages are the next
  enrichment batch; do not submit to AdSense until the top-traffic
  pages are enriched and the custom domain is live.
- Sitemap: 556 URLs, no duplicates. No broken internal links found in
  the 24 Dec audit of 567 pages.

## Remaining risks (honest)
1. PNG icons referenced by the manifest are not yet in the repo
   (connector cannot push binaries). Upload icon-192.png, icon-512.png,
   icon-maskable-512.png and apple-touch-icon.png via the GitHub web UI
   before store submission; installability and TWA packaging need them.
2. Custom domain (yourtool.app, claim ~27 Dec 2026) is required for
   Digital Asset Links, ads.txt and AdSense. Until then the app cannot
   be packaged as a verified TWA.
3. GitHub Pages is not a commercial hosting platform; move to a host
   that permits commercial use (for example Cloudflare Pages) before
   revenue starts.
4. AdSense low-value-content rejection is possible if reviewers see the
   long tail of thinner tool pages first. Enrichment is in progress;
   rejection is not a strike and reapplication is allowed.
5. Never click your own ads: invalid clicks can permanently end an
   AdSense account.
6. Target API level, 64-bit AAB and Data safety declarations must be
   confirmed in Play Console at submission time (API 35+ for 2026).
