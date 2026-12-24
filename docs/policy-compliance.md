# YourTool policy compliance audit (24 Dec 2026)

Checked before AdSense/store launch. This is a practical checklist, not legal advice.

## Already compliant
- Privacy, Terms, Contact and About pages are live and linked. Privacy discloses on-device processing, no accounts, local storage, future AdSense cookies with opt-out links, analytics off by default and consent-gated, and direct advertising.
- No account, no payment, no in-app purchases. Files are processed on the device; nothing is uploaded.
- House/direct ads are labelled Advertisement, dismissible, max one per page. AdSense code is OFF (ads.enabled=false) with no invented publisher ID.
- No YouTube/Facebook/Instagram/TikTok downloader, no plagiarism/AI-detector claims, no fake premium/account claims. Unlock PDF requires the file password the user knows; tools must only be used on files the user owns or has rights to (Terms).
- Proprietary LICENSE (All rights reserved) + NOTICE crediting permissive open-source libraries.

## Fix before AdSense application
1. Custom domain first: AdSense generally does not approve github.io project subdomains. Claim yourtool.app (27 Dec 2026), connect Pages + HTTPS, move canonicals/sitemap/robots to the domain, add ads.txt at domain root only after approval with the real publisher ID.
2. Low-value/templated content risk: 549 tool pages must each have genuine unique help text (how to use, limits, FAQ) - keep expanding below-tool content; do not submit while pages look like thin doorway pages.
3. Ad placement: network ads must not sit where accidental clicks are likely (tight against Download/Convert buttons or navigation). House poster at top is labelled; when AdSense is enabled prefer below-tool placement, max 1-2 slots, never click own ads or ask others to.
4. Keep privacy policy updated the day AdSense/analytics switch on; add a cookie consent banner for EEA/UK visitors (Google-certified CMP) before serving personalised ads there.

## Fix before Play Store
1. TWA (Bubblewrap) is the accepted wrapper route - a plain WebView shell risks minimum-functionality rejection. 549 working offline-capable tools, file handlers and shortcuts give distinct value; reviewers must reach tools with no login.
2. Digital Asset Links on the custom domain, real package ID (not com.example), target API level current for 2026 (API 35+; confirm in Play Console), 64-bit AAB, PNG icons uploaded (manifest references icons/icon-192.png etc - verify they exist).
3. Privacy policy URL in listing + in app; Data safety form: no data collected/shared by the app itself; declare ads (house ads = contains ads), declare no account/no IAP. Age rating questionnaire honestly (Everyone expected; arbitrary file opening may rate up - never Kids category).
4. Permissions minimal: internet + file picker only; camera/mic only at point of use for tools that need them. No broad storage, location, contacts.
5. AdSense must NOT run inside a plain WebView/MSIX wrapper - web/TWA only per Google policy; in other store builds use house ads only.
6. Remove/redirect legacy login/signup/account/refund pages so reviewers do not think accounts/payments exist.

## Per-store verdict
- Microsoft Store: BEST first. Free individual registration, PWA/MSIX officially supported, privacy URL + IARC age rating, declare ads, no IAP, 4+ screenshots 1366x768+.
- Huawei AppGallery: viable APK. Free, identity verification. Rejects mere website collections - bundle/offline tools, test without Google services, in-app privacy link, declare ads, no external payment links, avoid mainland China release.
- Samsung Galaxy Store: viable but seller friction. Free, commercial seller status even for free apps, business email/financial verification may be needed; target API 33+ (build 35), 64-bit, declare ads, 4-8 screenshots. New policy-compliance section from 6 Jan 2027.
- Amazon Appstore: LAST/skip. Android phone store discontinued; Fire tablets/TV only, poor fit for file tools, privacy labels + rating questionnaire, Amazon IAP mandatory if purchases ever added.
- Play Store: after domain + $25 account (owner identity step), 2-3 days after free stores per owner plan.

## Strike risks (honest)
- Biggest: AdSense low-value content rejection (not a strike, reapply after fixes); invalid clicks = permanent AdSense ban - never click own ads.
- Store rejection for webview-wrapper/thin functionality if tools do not work offline/in package; privacy/data-safety mismatch; ads not declared; target API too low; missing PNG icons.
- Copyright: only own/permissive-licensed code with credit; never clone Adobe/Canva/Sejda/Jellykit; house ad posters must be own/licensed.
- Unlock/edit tools: keep wording own-file/rights-only, never market as cracking/bypassing.

## Free stores/directories priority
See docs/free-stores.md.
