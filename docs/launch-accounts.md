# YourTool launch accounts — setup guide

Everything below is prepared in the code already (logo, installable PWA,
analytics slot, direct-ad campaigns, Advertise page). What remains needs
accounts, identity checks or payments, so those steps are for the site
owner personally. Nothing in this list has been created or paid for yet.

Do the steps **in this order** — later steps depend on the domain and on
traffic data from earlier ones.

Current site: https://gopalesprit6-bit.github.io/yourtool/public/
Owner Google account for AdSense/analytics: gopalkumar7967184@gmail.com

---

## 1. Custom domain (Name.com, after 27 December 2026)

Wait until after 27 December 2026, then claim the free domain from the
GitHub Student Developer Pack.

1. Open https://education.github.com/pack and sign in with the GitHub
   account (gopalesprit6-bit). Confirm the Student Pack is active.
2. Find the **Name.com** offer in the pack and follow its link. It gives
   one free domain for a year on selected extensions. Pick a short,
   easy-to-spell name (for example a `.live`, `.studio` or similar
   extension the offer covers) and register it in your own name. The
   registration details are yours to enter — never share them in chat
   or commit them to this repo.
3. Turn on auto-renew only if you are happy to pay the renewal price
   next year; note the renewal date either way.
4. In this repo: **Settings → Pages → Custom domain**, enter the domain
   and save. GitHub creates a `CNAME` file.
5. At Name.com, add the DNS records GitHub Pages asks for:
   - Apex domain (`example.com`): four `A` records pointing to
     185.199.108.153, 185.199.109.153, 185.199.110.153, 185.199.111.153.
   - `www` subdomain: a `CNAME` record pointing to
     `gopalesprit6-bit.github.io`.
6. Wait for DNS to spread (minutes to a few hours), then in
   **Settings → Pages** enable **Enforce HTTPS** once the certificate
   is issued.
7. One follow-up commit (can be done for you): update canonicals,
   sitemap, robots.txt, Open Graph URLs, the IndexNow script and the
   analytics/AdSense site addresses from the github.io address to the
   new domain. Decide at the same time whether the site stays under
   `/public/` or moves to the domain root — root is cleaner for
   AdSense, `ads.txt` and app packaging (see §7).

## 2. Bing Webmaster Tools (free, ~10 minutes)

Do this once the domain is live (it also works on the github.io
address, but importing again later is wasted effort).

1. Go to https://www.bing.com/webmasters and sign in.
2. Choose **Import from Google Search Console** — the fastest
   verification, since Search Console is already verified.
3. Submit `sitemap.xml` and confirm the IndexNow key file is detected.
4. After each big deploy, submit changed URLs with
   `node scripts/indexnow-submit-pages.mjs`.

## 3. Google Analytics 4 (free)

The code slot is ready: `analytics: { provider: '', id: '' }` in
`public/js/site-config.js`. It stays off until an ID is pasted in.

1. Go to https://analytics.google.com and sign in with
   gopalkumar7967184@gmail.com.
2. Create an account (name: YourTool), then a property (name:
   YourTool, time zone: India, currency: INR).
3. Add a **Web** data stream for the site address (custom domain if
   ready, otherwise the github.io address; the stream address can be
   edited later, the Measurement ID stays the same).
4. Copy the Measurement ID (`G-XXXXXXXXXX`).
5. Edit `public/js/site-config.js`: set `provider: 'ga4'` and
   `id: 'G-XXXXXXXXXX'`, commit. That one change turns analytics on
   for the website and the installed app together.
6. Verify: visit the site, accept the cookie banner, and look at
   GA4 **Reports → Realtime**. Daily visitors appear under
   **Reports → Engagement**; app installs are the `pwa_install`
   event; operating systems are under **Reports → Tech → Tech
   details** (and the `visit_os` event). The admin page
   (`/public/admin/`) summarises where each number lives.

Note: analytics only loads after a visitor accepts the cookie banner,
so counts miss visitors who decline. Alternatives with the same
one-line switch: GoatCounter (`provider: 'goatcounter'`, id = your
site code) or Plausible (`provider: 'plausible'`, id = your domain).
Both are cookieless.

## 4. Google AdSense (free to join; identity/bank/PIN are owner's)

Order matters: **custom domain first** — AdSense generally does not
approve `github.io` subdomains.

1. After the domain is connected and canonicals point to it, go to
   https://adsense.google.com and sign up with
   gopalkumar7967184@gmail.com (the account that will receive
   payment).
2. Add the domain as a site. Google gives a verification snippet or
   meta tag — that goes into the homepage head in one commit, then
   click **Verify / Request review** in AdSense.
3. Complete the identity verification, address and tax information
   AdSense asks for. These are personal details: enter them yourself
   in AdSense only, never in chat or in this repo.
4. Wait for review (typically a few days to a few weeks). Keep the
   site as it is meanwhile; never click your own ads and never ask
   anyone else to — invalid clicks are the fastest way to lose the
   account permanently.
5. After approval, add `ads.txt` at the domain root (repo root file
   `ads.txt`, served as `https://<domain>/ads.txt`) with exactly one
   line, using your real publisher ID:
   `google.com, pub-XXXXXXXXXXXXXXXX, DIRECT, f08c47fec0942fa0`
6. Create ad units (or enable Auto ads), paste the code into the
   `belowTool` / `homepage` slots in `public/js/site-config.js`, set
   `ads.enabled: true`, commit. Keep at most one slot per page.
7. Payouts: India threshold is US$100. At US$10 Google mails a PIN to
   your postal address; enter it in AdSense to verify the address.
   Payment is by bank transfer (EFT), usually around the 21st–26th of
   the following month, once the threshold is met.

Direct ads you sell yourself need no AdSense approval: add a campaign
to `ads.campaigns` in the same config file (see the comments there)
and it shows on web and PWA together. An example campaign for the
gopalesprit YouTube channel is already running this way; the full
guide to changing, pausing or removing a custom ad (text, image or
video) is `docs/custom-ads.md`. The public Advertise page
already explains placements; its rate card is a placeholder until
analytics gives real traffic numbers to price from.

## 5. Google Play (US$25 one-time; identity check is owner's)

Only worth it once the custom domain is live, because the app is a
Trusted Web Activity (TWA) wrapper around the PWA and needs Digital
Asset Links on that domain.

1. Create a Play Console developer account at
   https://play.google.com/console — US$25 one-time registration fee,
   paid by the owner, plus Google's identity verification (government
   ID). Use the Google account that should own the listing.
2. Prepare the TWA with Bubblewrap (config template ready in
   `docs/twa-manifest.json` — replace the placeholder domain, package
   ID and signing details):
   - `npm install -g @bubblewrap/cli`
   - `bubblewrap init --manifest https://<domain>/public/manifest.json`
     (or the root manifest if the site moves to the domain root)
   - `bubblewrap build` produces a signed AAB for Play and an APK for
     direct testing. Keep the signing keystore and its passwords
     backed up privately — losing them means losing the ability to
     update the app. Never commit the keystore to this repo.
3. Publish Digital Asset Links: Bubblewrap prints the SHA-256
   fingerprint; put it in `/.well-known/assetlinks.json` on the
   domain (template: `docs/assetlinks.template.json`). Without this
   file the app shows a browser address bar.
4. Store listing draft:
   - **Title:** YourTool — PDF & Everyday Tools
   - **Short description:** Merge, split and compress PDFs and use
     everyday tools, free in your browser. Files never leave your
     device.
   - **Full description:** YourTool is a free set of PDF tools (merge,
     split, compress, rotate, protect, convert) and everyday
     utilities (image tools, calculators, text tools and more).
     Everything runs on your device: your files are never uploaded,
     there is no account to create, and tools you have opened keep
     working offline. No sign-up, no watermarks added to your files.
   - **Category:** Tools. **Contains ads:** declare honestly — yes if
     AdSense or direct campaigns are running at submission time.
   - **Privacy policy URL:** `https://<domain>/public/privacy.html`
     (update the path if the site moves to the root).
   - **Data safety form:** no data collected by the app itself; if
     analytics/AdSense are on, declare what those SDKs collect
     (device identifiers, approximate location from IP, app
     interactions) exactly as Google's form asks.
5. Screenshot checklist (take on a real phone, light theme, no
   personal files visible):
   - [ ] Home screen with the tool grid
   - [ ] Merge PDF with two sample files added
   - [ ] Compress PDF result screen
   - [ ] Tools Hub search
   - [ ] A calculator tool (for example EMI or percentage)
   - [ ] Offline banner / installed-app view
   - [ ] Feature graphic 1024×500 (can be made from
         `public/og-image.png` artwork)
   - [ ] App icon 512×512 (`public/icons/icon-512.png`, generated)

## 6. Other app stores (free)

The same signed APK/AAB from Bubblewrap (§5) can be listed in several
stores. None of these need the Play account, but all of them need the
custom domain first (asset links), and each seller/developer account
is the owner's to create, with its own identity check where asked.

### Samsung Galaxy Store (free)

1. Create a seller account at https://seller.samsungapps.com —
   free, but Samsung asks for identity verification (the owner does
   this step himself).
2. Submit the signed APK/AAB from the Bubblewrap build. Galaxy Store
   accepts Android app bundles; keep the same package ID and signing
   key as Play so updates stay consistent.
3. Reuse the Play listing text and screenshots (§5). Review usually
   takes a few days.

### Amazon Appstore (free)

1. Create a developer account at https://developer.amazon.com — free.
2. Note: since August 2025 the Amazon Appstore serves Amazon Fire
   devices only (the Android version was discontinued). The audience
   is therefore Fire tablet/TV users, but the listing is free and the
   same APK can be submitted, so prepare it anyway once the APK
   exists.
3. Check the app on a Fire-sized screen: TWA needs Chrome or a
   compatible browser on the device; where no compatible browser
   exists the app falls back to a Custom Tab or fails to open, so
   test before submitting and note any limitation in the listing.

### Huawei AppGallery (free)

1. Create a developer account at https://developer.huawei.com —
   free, with identity verification by the owner.
2. Submit the same signed APK. Huawei devices without Google
   services still run TWAs through the default browser, but asset
   links verification behaviour can differ — test the installed app
   shows no address bar, and keep the listing text honest about
   needing an internet connection for first load.

### Microsoft Store (free)

1. Create a developer account at
   https://partner.microsoft.com/dashboard — registration is free
   for individuals.
2. Easiest route: submit the PWA itself. PWABuilder
   (https://www.pwabuilder.com) can package the site URL into a
   Microsoft Store package (MSIX) once the domain and manifest are
   live; the manifest already declares name, icons and standalone
   display.
3. Reuse the listing text and screenshots; add a wide screenshot
   (desktop window) to the set.

## 7. Direct APK download (no store)

Once the Bubblewrap build exists, the signed APK can also be offered
directly:

- Attach the APK to a **GitHub Release** on this repo (Releases →
  Draft a new release → upload the `.apk`), with the version number
  and a short changelog. Never upload the keystore.
- Link the release from the site (for example an "Android app"
  button near the install prompt) once it exists.
- Be honest on that page: installing outside a store means Android
  will warn about unknown apps, and updates are manual (download the
  new APK). The PWA install ("Add to Home Screen") needs none of
  that and updates itself, so keep it the main recommendation.
- **2027 Android developer verification:** Google has announced that
  from 2027, Android apps distributed outside Play may also need the
  developer to be verified, which can mean a Google developer
  account (the same US$25 registration as Play) even for direct APK
  distribution. Treat the direct APK as a bonus channel, not a way
  around the Play account, and re-check the rules before relying on
  it.

## 8. Install prompt ("Add to Home Screen")

Already in the code: an "Install app" button appears in the header
when the browser offers installation (Chrome/Edge/Android), and on
iPhone/iPad it explains Share → Add to Home Screen. Installs are
counted in analytics once it is connected (`pwa_install` event).
Keep the prompt prominent but honest: one button, no pop-ups that
block a tool, and the offline benefit stated plainly.

## 9. Apple App Store (optional, US$99/year)

Only if iOS distribution beyond the PWA is wanted. The PWA already
installs on iOS via Add to Home Screen, so this is genuinely
optional.

1. Apple Developer Program: https://developer.apple.com/programs —
   US$99 per year, identity verification by the owner.
2. A plain website wrapper is often rejected under App Store
   guideline 4.2 (minimum functionality); a wrapper would need
   native features to pass. Budget time for that, or skip iOS store
   distribution and rely on the PWA.

## 10. Product Hunt and AlternativeTo listing drafts

Submit only once the custom domain is live, with honest descriptions
and no invented user numbers.

### Product Hunt draft

- **Name:** YourTool
- **Tagline:** Free PDF and everyday tools that run in your browser
- **Description:** YourTool merges, splits, compresses and protects
  PDFs and offers everyday utilities — image tools, calculators,
  text tools — all running locally in your browser. Your files are
  never uploaded, there is no account to create, and it installs as
  an app that keeps working offline.
- **Topics:** Productivity, PDF, Web App, Privacy
- **First comment (maker):** Hi, I built YourTool because most free
  PDF sites upload your files to a server. Here everything happens
  on your device. It is free, needs no sign-up, and installs as an
  app. Feedback on which tools to add next is very welcome.

### AlternativeTo draft

- **Name:** YourTool
- **Short description:** Free browser-based PDF and everyday tools;
  files are processed on your device and never uploaded.
- **Long description:** YourTool is a free collection of PDF tools
  (merge, split, compress, rotate, protect, convert) and everyday
  utilities (image resizing/compression, calculators, JSON and text
  tools, QR codes and more). Everything runs locally in the browser:
  no uploads, no account, no watermarks. It can be installed as a
  progressive web app and used offline.
- **Licence:** Free. **Platforms:** Web, Android (PWA), iOS (PWA),
  Windows, Mac, Linux (browser).
- **Suggest as alternative to:** iLovePDF, Smallpdf, Sejda (only
  where the comparison is fair — the honest difference is local
  processing and no account).

---

## Order of operations (summary)

1. After 27 Dec 2026: claim Name.com domain, connect to GitHub Pages,
   enforce HTTPS, update site URLs to the domain.
2. Bing Webmaster import + sitemap.
3. GA4 account → paste Measurement ID into `site-config.js`.
4. AdSense signup with gopalkumar7967184@gmail.com → verification →
   review → `ads.txt` → paste ad code, switch ads on.
5. Direct campaigns whenever an advertiser books (config only).
6. Bubblewrap TWA build + asset links → Play (US$25) and the free
   stores (Samsung, Amazon, Huawei, Microsoft) → optional direct APK
   via GitHub Releases.
7. Product Hunt / AlternativeTo once the domain is live.
8. Apple Developer (US$99/year) only if iOS store presence is wanted.
