// Submit YourTool URLs to IndexNow (Bing, Yandex and other participating engines).
// Run after a deploy:  node scripts/indexnow-submit-pages.mjs
// The key file must stay reachable at the site root. When a custom domain
// replaces the github.io address, update HOST and BASE below and move the
// key file to the new root.
const HOST = "gopalesprit6-bit.github.io";
const BASE = "https://gopalesprit6-bit.github.io/yourtool";
const KEY = "d8aefdc7709cbd412e4f0204b24f0c53";
const paths = [
  "public/",
  "public/tools-hub.html",
  "public/about.html",
  "public/contact.html",
  "public/privacy.html",
  "public/terms.html",
  "public/tools/merge.html",
  "public/tools/split.html",
  "public/tools/compress.html",
  "public/tools/rotate.html",
  "public/tools/reorder.html",
  "public/tools/extract.html",
  "public/tools/page-numbers.html",
  "public/tools/watermark.html",
  "public/tools/protect.html",
  "public/tools/unlock.html",
  "public/tools/jpg-to-pdf.html",
  "public/tools/pdf-to-jpg.html",
  "public/tools/pdf-to-word.html",
  "public/tools/ocr.html",
  "public/tools/convert.html"
];
const res = await fetch("https://api.indexnow.org/indexnow", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    host: HOST,
    key: KEY,
    keyLocation: `${BASE}/${KEY}.txt`,
    urlList: paths.map((p) => `${BASE}/${p}`),
  }),
});
console.log("IndexNow response:", res.status);
if (!res.ok) { console.error(await res.text()); process.exit(1); }
