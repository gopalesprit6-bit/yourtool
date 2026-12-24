# SEO launch checklist

Site: https://gopalesprit6-bit.github.io/yourtool/ (GitHub Pages, static).
IndexNow key file: `d8aefdc7709cbd412e4f0204b24f0c53.txt` at the site root; submit with
`node scripts/indexnow-submit-pages.mjs` after deploys.

## Before submitting anywhere
- [ ] Replace every `{{...}}` template placeholder in the static HTML
      (brand name, tagline, prices) — Pages serves files as-is, there is
      no server to fill them in.
- [ ] Fix root-absolute paths (`/css/...`, `/js/...`, `/merge-pdf`) for the
      `/yourtool/public/` prefix, or move the site to the repo root.
- [ ] Point canonical and Open Graph URLs at the live address (they still
      say yourtool.app).
- [ ] Remove or rewrite claims about server processing, accounts and
      Premium until those features actually run on the static site.

## Google Search Console
- [ ] Add a URL-prefix property for the live address.
- [ ] Verify with the HTML meta tag (add it to the homepage head).
- [ ] Submit sitemap.xml, then request indexing for the homepage and
      the main tool pages.

## Bing Webmaster Tools
- [ ] Import the site from Google Search Console (fastest verification).
- [ ] Submit the sitemap; confirm the IndexNow key is detected.

## Custom domain (after Student Pack approval)
- [ ] Claim one free domain (Name.com extensions, Namecheap .me, or .TECH).
- [ ] Add the domain in repo Settings > Pages, set DNS records at the
      registrar, wait for the HTTPS certificate, then enable Enforce HTTPS.
- [ ] Update canonicals, sitemap, robots.txt and the IndexNow script to
      the new domain in one commit.

## Getting found
- [ ] List the site on a few genuine directories (Product Hunt, AlternativeTo,
      tool directories) with honest descriptions.
- [ ] Share tool pages where they genuinely help (forums, communities) —
      no spam, no bought links.

## Google AdSense (monetisation)
Ads stay OFF (`ads.enabled: false` in `public/js/site-config.js`) until a real
publisher ID exists. Never invent a publisher ID or paste ad code early —
showing ads before approval, or on an unapproved domain, risks a ban.

Order matters:
1. [ ] Custom domain first. AdSense generally does not approve sites on
       shared subdomains like `github.io`, so connect the free Student Pack
       domain (see above) and update canonicals/sitemap before applying.
2. [ ] Owner signs up at https://adsense.google.com with his own Google
       account (the account that will receive payment). Identity, address,
       tax and bank/payment details are entered by the owner himself —
       never share them in chat or commit them to this repo.
3. [ ] Add the custom domain as a site in AdSense. Google gives a
       verification snippet/meta tag; we insert it into the homepage head
       and commit, then the owner clicks Verify / Request review.
4. [ ] Wait for review. Approval typically takes a few days to 2-4 weeks.
       Keep publishing real tools/content meanwhile; do not click your own
       ads ever, and do not ask friends/family to click — invalid clicks
       are the fastest way to lose the account permanently.
5. [ ] After approval, add `ads.txt` at the domain root (repo root file
       `ads.txt`, served as `https://<domain>/ads.txt`) with exactly one
       line, replacing the placeholder with the real publisher ID:

       google.com, pub-XXXXXXXXXXXXXXXX, DIRECT, f08c47fec0942fa0

       The `f08c47fec0942fa0` part is Google's fixed certification ID and
       never changes. Without a correct ads.txt, Google may stop serving
       ads or mark the inventory unauthorised.
6. [ ] Create ad units in AdSense (or enable Auto ads), paste the code
       into the `belowTool` / `homepage` slots in
       `public/js/site-config.js`, set `ads.enabled: true`, commit.
       Keep at most one slot per page and never place ads so close to
       buttons that users click them by accident.
7. [ ] Payouts: India threshold is US$100. When the balance reaches
       US$10, Google mails a PIN to the owner's postal address; he enters
       it in AdSense to verify the address. Payment is by bank transfer
       (EFT) once the threshold is met, usually around the 21st-26th of
       the following month. Complete the tax information form in AdSense
       when asked.
8. [ ] Privacy policy already discloses AdSense cookies and opt-out
       links (Google Ads Settings, aboutads.info). If ad partners or
       personalised ads change, update `public/privacy.html` first.
