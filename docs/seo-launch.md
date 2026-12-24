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
