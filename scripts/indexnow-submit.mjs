// Submits the site's URLs to IndexNow (Bing, Yandex — and through
// Bing, DuckDuckGo) after a deploy, so changed pages are picked up
// without waiting for the next crawl.
//
//   node scripts/indexnow-submit.mjs
//
// The key is the one in server/seo.js (INDEXNOW_KEY), which is
// served at https://gopalesprit6-bit.github.io/yourtool/public/<key>.txt — IndexNow checks that
// file to prove the submission comes from the site owner. The key
// itself is verified at go-live in Bing Webmaster Tools; until the
// domain is live this script has nothing to prove against, so run
// it after every deploy once the site is on yourtool.app.
//
// The URL list comes from seoUrls() — the same list the sitemap
// serves — so the submission and the sitemap can never disagree.
// IndexNow takes up to 10,000 URLs per request; the site has under
// 300, so this is one batch, but the loop is there for growth.
// Each batch prints its HTTP status; the script exits non-zero if
// any batch fails, so a deploy pipeline can notice.
import { seoUrls, INDEXNOW_KEY, siteUrl } from '../server/seo.js';

const host = new URL(siteUrl()).hostname;
const keyLocation = `${siteUrl()}/${INDEXNOW_KEY}.txt`;
const urls = seoUrls().map((url) => `${siteUrl()}${url}`);

const BATCH_SIZE = 10000;
let failed = false;
for (let i = 0; i < urls.length; i += BATCH_SIZE) {
  const batch = urls.slice(i, i + BATCH_SIZE);
  const res = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ host, key: INDEXNOW_KEY, keyLocation, urlList: batch }),
  });
  console.log(`IndexNow batch ${i / BATCH_SIZE + 1}: ${batch.length} URLs -> ${res.status}`);
  if (!res.ok) {
    failed = true;
    console.error(`  ${await res.text().catch(() => '')}`);
  }
}
if (failed) {
  console.error('IndexNow submission failed for at least one batch.');
  process.exit(1);
}
console.log(`IndexNow: submitted ${urls.length} URLs for ${host}.`);
