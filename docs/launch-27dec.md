# YourTool — 27 December 2026 launch runbook

Prepared 25 Dec 2026 so the domain claim day is execution only.
Site today: https://gopalesprit6-bit.github.io/yourtool/ (549 tool pages,
sitemap 556 URLs). Target domain: **yourtool.app** (checked available
24 Dec; yourtool.dev was taken). Backups: getyourtool.dev, useyourtool.dev.

Legend: [READY] prepared in repo · [GOPAL] only the owner can do it ·
[MUSE] can be done for the owner once the step before it is done.

---

## 0. Verified ready now (25 Dec audit)

- [READY] 549 tool pages, sitemap 556 URLs, no duplicate meta descriptions,
  canonical/OG/JSON-LD/FAQ schema, internal related links.
- [READY] Privacy / Terms / Contact / About / Advertise pages live and
  linked. Privacy discloses on-device processing, no accounts, local
  storage, AdSense cookies + opt-out, analytics off-by-default and
  consent-gated, direct ads labelled "Advertisement".
- [READY] AdSense code slot OFF (`ads.enabled: false` in
  `public/js/site-config.js`), no invented publisher ID. Direct-ad
  system live (poster/video upload to `public/ads/`, top placement,
  cache-busted so replacements show everywhere in minutes).
- [READY] GA4 slot ready: `analytics: { provider: '', id: '' }` in
  site-config.js; loads only after cookie-banner consent; `pwa_install`
  and `visit_os` events wired; admin page explains where numbers live.
- [READY] Search Console: URL-prefix property for the github.io address
  verified (meta tag in root + public index), sitemap submitted.
  Recheck scheduled 26 Dec (initial "Couldn't fetch").
- [READY] IndexNow key file `d8aefdc7709cbd412e4f0204b24f0c53.txt` at
  site root + submit script `scripts/indexnow-submit-pages.mjs`.
- [READY] PWA manifest: standalone, shortcuts, file handlers (20+ types),
  share target; service worker precaches shell + 20 priority tools.
- [READY] Store listing draft `docs/store-listing.md` (ASO title
  "YourTool: PDF & Photo Tools", short/full description, reviewer
  notes, keyword map `docs/aso-seo-keyword-map.md`).
- [READY] TWA config `docs/twa-manifest.json`, Digital Asset Links
  template `docs/assetlinks.template.json`, policy checklist
  `docs/policy-compliance.md`, free-store order `docs/free-stores.md`,
  account guide `docs/launch-accounts.md`, store-update guide
  `docs/store-update-guide.md`.
- [READY] Proprietary LICENSE (All rights reserved, Gopal Kumar),
  NOTICE with open-source credits, copyright in footer/Terms.
- [WAITING] PNG icons referenced by manifest are not in repo
  (icon-192.png, icon-512.png, icon-maskable-512.png,
  apple-touch-icon.png). Connector cannot push binaries; upload via
  GitHub web UI (files prepared in workspace yourtool-launch/icons-to-upload)
  or generate from logo.svg. Blocks full installability + TWA packaging.
- [WAITING] ~349 thinner tool pages (under 250 words) — enrichment
  continues; AdSense low-value-content rejection is possible (not a
  strike; fix and reapply). Do not submit AdSense before domain live.

## 1. Domain claim + DNS + HTTPS — 27 Dec [GOPAL ~15 min, then MUSE]

1. [GOPAL] education.github.com/pack → confirm benefits unlocked
   (Student Pack approved 24 Dec; ~72h unlock ≈ 27 Dec). Also confirms
   GitHub Pro is active (needed for private-repo Pages, §8).
2. [GOPAL] Name.com offer from the pack → claim **yourtool.app**
   (1 year free). Unique address on the Name.com account. Turn
   auto-renew OFF, WHOIS privacy ON, note renewal (~$26.99/yr;
   consider Cloudflare Registrar transfer before renewal).
   Payment card may be requested for verification — owner's step;
   stop if charged for the free year.
3. [MUSE/GOPAL] Repo Settings → Pages → Custom domain:
   `yourtool.app` → Save (creates CNAME). Do this BEFORE DNS.
4. [GOPAL] Name.com DNS records:
   - A @ 185.199.108.153
   - A @ 185.199.109.153
   - A @ 185.199.110.153
   - A @ 185.199.111.153
   - CNAME www → gopalesprit6-bit.github.io
   - (Optional AAAA: 2606:50c0:8000::153, 2606:50c0:8001::153,
     2606:50c0:8002::153, 2606:50c0:8003::153)
5. Wait DNS (minutes–hours), then Settings → Pages → Enforce HTTPS.
   .app requires HTTPS (HSTS preload) — site will not open on http.
6. [MUSE] One commit: canonicals, sitemap, robots.txt, OG URLs,
   IndexNow script, manifest scope, privacy/terms links, store docs
   from github.io address to https://yourtool.app. Decide root vs
   /public/ — root is cleaner for ads.txt/assetlinks; if staying in
   /public/, ads.txt and .well-known must still be at domain root
   (repo-root files), which GitHub Pages serves.

## 2. Search Console + Bing + IndexNow [GOPAL ~10 min, MUSE rest]

1. [GOPAL] Search Console (gopalkumar7967184@gmail.com): add Domain
   property `yourtool.app`, add the TXT record Google shows at
   Name.com DNS, verify.
2. [MUSE] Submit https://yourtool.app/sitemap.xml; keep old property
   for the redirect period; request indexing for homepage + top tools.
3. [GOPAL] bing.com/webmasters → Import from Google Search Console.
4. [MUSE] Submit sitemap in Bing; confirm IndexNow key detected;
   run IndexNow submit script after domain commit.

## 3. GA4 analytics [GOPAL ~10 min]

1. [GOPAL] analytics.google.com (gopalkumar7967184@gmail.com) →
   account "YourTool" → property "YourTool", timezone India,
   currency INR → Web stream https://yourtool.app → copy
   Measurement ID `G-XXXXXXXXXX` and give it to Muse (ID only,
   it is not a secret).
2. [MUSE] site-config.js: `provider: 'ga4'`, `id: 'G-...'`, commit.
3. Verify together: visit site, accept cookie banner, GA4 Realtime
   shows the visit. Daily visitors: Reports → Engagement; country:
   Reports → Demographics; device/OS: Reports → Tech; installs:
   `pwa_install` event. Counts miss visitors who decline consent —
   disclosed in Privacy.

## 4. AdSense [GOPAL signup/identity/bank/PIN; review days–weeks]

Checklist before applying:
- [ ] Custom domain live + HTTPS + canonicals moved (§1)
- [ ] Privacy/Terms/Contact/About live on the domain [READY]
- [ ] Original useful content on top pages [READY for 23 priority
      tools; long-tail enrichment ongoing — apply anyway once domain
      is live; rejection = fix + reapply, not a strike]
- [ ] No prohibited content, no downloaders, honest claims [READY]
- [ ] Ads labelled, not against Download buttons [READY: below-tool
      slot planned, max 1 network slot/page]

Steps:
1. [GOPAL] adsense.google.com → sign up with
   gopalkumar7967184@gmail.com → add site yourtool.app.
2. [MUSE] Insert verification meta/snippet Google gives into
   homepage head, commit; [GOPAL] click Verify / Request review.
3. [GOPAL] Identity, address, tax info in AdSense only — never in
   chat/repo. At $10 earnings Google mails a PIN; enter it.
   Bank (EFT) details in AdSense; payout threshold $100 (India),
   paid ~21st–26th of following month.
4. After approval [MUSE]: create repo-root `ads.txt` with exactly:
   `google.com, pub-XXXXXXXXXXXXXXXX, DIRECT, f08c47fec0942fa0`
   (real publisher ID), verify https://yourtool.app/ads.txt.
   Paste ad unit code into belowTool slot, `ads.enabled: true`.
   EEA/UK: enable Google-certified CMP consent message in AdSense
   before personalised ads there.
5. NEVER click own ads or ask others to — invalid clicks can end
   the account permanently. AdSense runs on web/TWA only, never
   inside plain WebView/MSIX store wrappers (house ads there).

## 5. App packaging (after domain) [MUSE, keystore = GOPAL custody]

1. Upload PNG icons (§0) — required for install/TWA.
2. Bubblewrap: init from https://yourtool.app/public/manifest.json
   (template docs/twa-manifest.json), package id e.g.
   app.yourtool.twa, target API 35/36, 64-bit AAB + APK.
3. [GOPAL] Keep signing keystore + passwords backed up privately,
   never in repo/chat. Losing it = cannot update the app.
4. [MUSE] Publish `/.well-known/assetlinks.json` at domain root
   from docs/assetlinks.template.json with real package name +
   SHA-256 fingerprint (Play: use Play App Signing fingerprint).
   Verify no browser bar in installed app; file handlers/share
   target/shortcuts work; offline priority tools work.

## 6. Stores — free first, Play 2–3 days later

Listing text/screenshots/privacy URL reused everywhere
(docs/store-listing.md). Declare honestly everywhere: Contains
ads, No in-app purchases, privacy policy URL
https://yourtool.app/public/privacy.html (update if root move),
support email gopalesprit6@gmail.com, category Tools/Productivity,
age rating Everyone expected (never Kids).

1. Microsoft Store [GOPAL account ~15 min, free individual]:
   partner.microsoft.com → PWA/MSIX via PWABuilder from domain URL;
   name "YourTool — PDF, Photo & Document Tools", search terms from
   keyword map, 4+ screenshots 1366×768+, IARC rating, ads declared.
   House ads only in MSIX build.
2. PhonePe Appstore (formerly Indus) [GOPAL KYC/PAN, free]:
   developer.phonepeappstore.com → upload signed APK/AAB, listing,
   review 24–72h.
3. Huawei AppGallery [GOPAL identity, free]:
   developer.huawei.com → APK, test without Google services,
   avoid mainland-China release initially.
4. Samsung Galaxy Store [GOPAL seller verification, free]:
   seller.samsungapps.com → AAB/APK, same package/signing as Play.
5. OPPO App Market [GOPAL, free if individual route open — verify
   eligibility in console first].
6. Uptodown [GOPAL account, free]: developer console, APK,
   editorial review. APKPure [GOPAL account, free]: submission,
   review up to ~7 working days.
7. PWAStore.io + Product Hunt [GOPAL maker account, free]:
   list/launch after domain; draft in docs/launch-accounts.md §10.
   No invented user numbers, no fake reviews anywhere.
8. Play Store [GOPAL $25 + identity, 2–3 days after free stores]:
   play.google.com/console → create app, AAB (API 35/36), listing,
   Data safety (no data collected by app itself; declare ads +
   GA4/AdSense identifiers if on), content rating, target age,
   privacy URL. New personal account: closed test 12 testers
   opted-in continuously 14 days before production (recruit 15–18:
   friends/classmates + swap communities e.g. SwapTest,
   r/AndroidAppTesters; never pay for fake testers).
   Free app can never become paid later — monetisation is ads.
9. Skip: F-Droid (open-source only, we are proprietary), vivo
   (company-gated), Amazon phone store (discontinued; Fire only),
   Aptoide before Play (paid), APKMirror (mirror, not a store).
10. Direct APK via GitHub Releases as bonus channel; note 2027
    Android developer verification may require the Play account
    even outside Play.

## 7. Repo private [GOPAL 2 min, after Pro confirmed]

GitHub Pro (via Student Pack) allows Pages from a private repo;
site stays public, code hidden. Steps: repo Settings → Danger
Zone → Change visibility → Private. Verify Pages still serves
yourtool.app after the change before announcing. Caveats: when
student status/Pro ends, private-repo Pages unpublishes — then
make repo public again or buy Pro (~$4/mo). Page source remains
visible in browsers; licence (All rights reserved) is the legal
protection. Do this only after domain + HTTPS verified, so a
visibility hiccup cannot break launch day.

## 8. GOPAL-only steps in order (total hands-on ~1.5–2 hours)

1. 27 Dec: Name.com claim yourtool.app (~15 min) — §1
2. Name.com DNS records + Search Console TXT (~10 min) — §1–2
3. GA4 create + send Measurement ID (~10 min) — §3
4. AdSense signup + identity/address/tax (~20 min) — §4
   (PIN/bank later when Google asks; review is Google's time)
5. PNG icons upload via GitHub web UI (~5 min) — §0/§5
6. Microsoft + PhonePe + Huawei + Samsung accounts/KYC
   (~15 min each, spread over days) — §6
7. Play Console $25 + identity + 12 testers/14 days — §6.8
8. Repo → Private click (~2 min) — §7
Everything else (URL migration, verification tags, ads.txt,
assetlinks, packaging, listings, IndexNow) is prepared and can be
done for you the same day each owner step lands.
