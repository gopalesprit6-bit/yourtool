// SEO deep links, sitemap and robots. Starts the real app on an
// ephemeral port with a temporary database — never the real .env or
// the real data/yourtool.db. Exits non-zero if any check fails.
//
//   node tests/test-seo.mjs
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/server.js';
import { seoUrls, INDEXNOW_KEY } from '../server/seo.js';

// The i18n strings the server renders from — the tests below check
// the served HTML against these, not against hardcoded copies.
const enStrings = JSON.parse(
  await readFile(new URL('../public/i18n/en.json', import.meta.url), 'utf8'),
).strings;
const hiStrings = JSON.parse(
  await readFile(new URL('../public/i18n/hi.json', import.meta.url), 'utf8'),
).strings;

const failures = [];
function check(name, actual, expected) {
  const passed = actual === expected;
  console.log(
    `${passed ? 'PASS' : 'FAIL'}  ${name} (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`,
  );
  if (!passed) failures.push(name);
}

async function startApp(dbPath, secret) {
  const app = createApp({ dbPath, sessionSecret: secret });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  return { app, server, base: `http://127.0.0.1:${server.address().port}` };
}

async function stopApp({ app, server }) {
  await new Promise((resolve) => server.close(resolve));
  app.locals.db.close();
}

const tmp = await mkdtemp(path.join(os.tmpdir(), 'yourtool-seo-'));
const { app, server, base } = await startApp(path.join(tmp, 'test.db'), 'seo-test-secret');

async function get(pathname, headers = {}) {
  const res = await fetch(`${base}${pathname}`, { headers });
  return { status: res.status, type: res.headers.get('content-type') || '', body: await res.text() };
}

// Every <script type="application/ld+json"> on the page must parse
// as JSON, and every FAQPage block must have 3 questions.
function jsonLdBlocks(body) {
  const blocks = [...body.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  return blocks.map((m) => JSON.parse(m[1]));
}

try {
  // Deep links: one URL per conversion, served with that task's SEO
  // and the pair embedded for the page script.
  for (const { url, h1, from, to } of [
    { url: '/word-to-ppt', h1: 'Word to PowerPoint Converter', from: 'docx', to: 'pptx' },
    { url: '/pdf-to-txt', h1: 'PDF to Text Converter', from: 'pdf', to: 'txt' },
    { url: '/mp4-to-mp3', h1: 'MP4 to MP3 Converter', from: 'mp4', to: 'mp3' },
    { url: '/jpg-to-png', h1: 'JPG to PNG Converter', from: 'jpg', to: 'png' },
  ]) {
    const { status, body } = await get(url);
    check(`${url} status`, status, 200);
    check(`${url} h1`, body.includes(`<h1 id="family-name">${h1}</h1>`), true);
    check(`${url} title`, body.includes(`<title>${h1} — Free Online | YourTool</title>`), true);
    check(`${url} canonical`, body.includes(`<link rel="canonical" href="https://gopalesprit6-bit.github.io/yourtool/public${url}">`), true);
    check(`${url} deep from`, body.includes(`data-deep-from="${from}"`), true);
    check(`${url} deep to`, body.includes(`data-deep-to="${to}"`), true);
    check(`${url} json-ld`, body.includes('"@type":"WebApplication"'), true);
  }

  // /pdf-to-word is the dedicated tool page (the tool owns the short
  // URL); the converter pair lives under /convert/pdf-to-word.
  {
    const { status, body } = await get('/pdf-to-word');
    check('/pdf-to-word status', status, 200);
    // The h1 carries a data-i18n attribute now, so match the text + close tag.
    check('/pdf-to-word h1', body.includes('>PDF to Word</h1>'), true);
    check(
      '/pdf-to-word title',
      body.includes('<title>PDF to Word Converter — Free Online | YourTool</title>'),
      true,
    );
    check(
      '/pdf-to-word canonical',
      body.includes('<link rel="canonical" href="https://gopalesprit6-bit.github.io/yourtool/public/pdf-to-word">'),
      true,
    );
  }
  {
    const { status, body } = await get('/convert/pdf-to-word');
    check('/convert/pdf-to-word status', status, 200);
    check(
      '/convert/pdf-to-word h1',
      body.includes('<h1 id="family-name">PDF to Word Converter</h1>'),
      true,
    );
    check('/convert/pdf-to-word deep from', body.includes('data-deep-from="pdf"'), true);
    check('/convert/pdf-to-word deep to', body.includes('data-deep-to="docx"'), true);
    // The pair canonicalises to the tool page (same task, not a
    // second page) — and is out of the sitemap (see below).
    check(
      '/convert/pdf-to-word canonical is tool page',
      body.includes('<link rel="canonical" href="https://gopalesprit6-bit.github.io/yourtool/public/pdf-to-word">'),
      true,
    );
  }

  // Tool pretty URLs serve the tool pages with their own SEO.
  for (const { url, titlePart } of [
    { url: '/merge-pdf', titlePart: 'Merge PDF Online' },
    { url: '/split-pdf', titlePart: 'Split PDF Online' },
    { url: '/ocr', titlePart: 'OCR' },
  ]) {
    const { status, body } = await get(url);
    check(`${url} status`, status, 200);
    check(`${url} title`, body.includes(titlePart), true);
    check(`${url} canonical`, body.includes(`<link rel="canonical" href="https://gopalesprit6-bit.github.io/yourtool/public${url}">`), true);
    check(`${url} json-ld`, body.includes('"@type":"WebApplication"'), true);
  }

  // Archive creation and speech deep links open the right mode.
  {
    const { status, body } = await get('/files-to-zip');
    check('/files-to-zip status', status, 200);
    check('/files-to-zip mode', body.includes('data-deep-mode="create"'), true);
    check('/files-to-zip format', body.includes('data-deep-format="zip"'), true);
    check('/files-to-zip h1', body.includes('<h1 id="family-name">Files to ZIP</h1>'), true);
  }
  {
    const { status, body } = await get('/mp3-to-txt');
    check('/mp3-to-txt status', status, 200);
    check('/mp3-to-txt mode', body.includes('data-deep-mode="speech"'), true);
  }

  // The /convert/ alias of a pair page points at the short URL as
  // its canonical — one pair, one address.
  {
    const { status, body } = await get('/convert/word-to-ppt');
    check('/convert/word-to-ppt status', status, 200);
    check(
      '/convert/word-to-ppt canonical is short url',
      body.includes('<link rel="canonical" href="https://gopalesprit6-bit.github.io/yourtool/public/word-to-ppt">'),
      true,
    );
    check('/convert/word-to-ppt deep from', body.includes('data-deep-from="docx"'), true);
    check('/convert/word-to-ppt deep to', body.includes('data-deep-to="pptx"'), true);
  }

  // Sitemap: every canonical URL, and nothing else is required.
  {
    const { status, type, body } = await get('/sitemap.xml');
    check('sitemap status', status, 200);
    check('sitemap content type', type.includes('xml'), true);
    const urls = seoUrls();
    const missing = urls.filter(
      (url) => !body.includes(`<loc>https://gopalesprit6-bit.github.io/yourtool/public${url.replace(/&/g, '&amp;')}</loc>`),
    );
    check('sitemap has every seo url', missing.length, 0);
    if (missing.length) console.log('  missing from sitemap:', missing.slice(0, 5));
    const count = (body.match(/<url>/g) || []).length;
    check('sitemap url count', count, urls.length);
    // 280 URLs: 270 as before, minus /convert/pdf-to-word (its
    // canonical is the tool page), plus the 10 category pages and
    // the /advertise sales page.
    check('sitemap url count is 280', count, 280);
    check(
      'sitemap has /advertise once',
      (body.match(/<loc>https:\/\/yourtool\.app\/advertise<\/loc>/g) || []).length,
      1,
    );
    check('sitemap excludes /convert/pdf-to-word', body.includes('<loc>https://gopalesprit6-bit.github.io/yourtool/public/convert/pdf-to-word</loc>'), false);
    // The only query-string URLs are the ten category pages;
    // nothing else (no ?lang=, no ?from=&to=) is listed.
    check(
      'sitemap query urls are categories only',
      urls.every((url) => !url.includes('?') || /^\/tools\/convert\.html\?cat=[a-z-]+$/.test(url)),
      true,
    );
    check('sitemap has no lastmod', body.includes('<lastmod>'), false);
    for (const page of ['/refund.html', '/contact.html', '/forgot.html', '/reset.html']) {
      check(`sitemap has ${page}`, urls.includes(page), true);
    }
  }

  // robots.txt points at the sitemap and keeps the admin + API out.
  {
    const { status, body } = await get('/robots.txt');
    check('robots status', status, 200);
    check('robots sitemap', body.includes('Sitemap: https://gopalesprit6-bit.github.io/yourtool/public/sitemap.xml'), true);
    check('robots disallow admin', body.includes('Disallow: /admin'), true);
    check('robots disallow api', body.includes('Disallow: /api/'), true);
  }

  // "Advertise With Us": the pretty /advertise URL serves the page
  // with WebPage + BreadcrumbList JSON-LD. (Status, canonical and
  // the fallback content are covered by the advertise-page block at
  // the end of this file, so they are not repeated here.)
  {
    const page = await get('/advertise');
    const blocks = jsonLdBlocks(page.body);
    check('/advertise has WebPage JSON-LD', blocks.some((b) => b['@type'] === 'WebPage'), true);
    check(
      '/advertise WebPage url',
      blocks.find((b) => b['@type'] === 'WebPage')?.url,
      'https://gopalesprit6-bit.github.io/yourtool/public/advertise',
    );
    check(
      '/advertise has BreadcrumbList JSON-LD',
      blocks.some((b) => b['@type'] === 'BreadcrumbList'),
      true,
    );
    const filePage = await get('/advertise.html');
    check(
      '/advertise.html has no self canonical',
      filePage.body.includes('href="https://gopalesprit6-bit.github.io/yourtool/public/advertise.html"'),
      false,
    );
  }

  // Footer "Advertise" link: injected at serve time on every
  // public page (static pages, tool pages, pair pages) only while
  // ads_sales_enabled is on; absent from the raw HTML while off.
  {
    const db = app.locals.db;
    const setAdSales = (value) =>
      db.prepare("UPDATE settings SET value = ? WHERE key = 'ads_sales_enabled'").run(value);
    setAdSales('1');
    for (const page of ['/', '/merge-pdf', '/pdf-to-word']) {
      const { body } = await get(page);
      check(`footer advertise link on ${page} when on`, body.includes('href="/advertise"'), true);
      check(
        `footer advertise i18n on ${page} when on`,
        body.includes('data-i18n="footer.advertise"'),
        true,
      );
    }
    setAdSales('0');
    for (const page of ['/', '/merge-pdf']) {
      const { body } = await get(page);
      check(`footer advertise link absent on ${page} when off`, body.includes('href="/advertise"'), false);
    }
  }

  // Homepage: all ten family cards, popular-pair cards, a view-all
  // link, and Converter in the nav — the converter is not buried.
  {
    const { status, body } = await get('/');
    check('homepage status', status, 200);
    for (const cat of [
      'convert-documents',
      'convert-spreadsheets',
      'convert-images',
      'convert-media',
      'convert-archives',
      'convert-design',
      'convert-maps',
      'convert-subtitles',
      'convert-fonts',
      'speech-to-text',
    ]) {
      check(
        `homepage family card ${cat}`,
        body.includes(`href="/tools/convert.html?cat=${cat}"`),
        true,
      );
    }
    for (const href of ['/pdf-to-word', '/word-to-pdf', '/pdf-to-ppt', '/mp4-to-mp3', '/files-to-zip']) {
      check(`homepage pair card ${href}`, body.includes(`href="${href}"`), true);
    }
    check('homepage view all', body.includes('View all converters'), true);
    // The nav link carries a data-i18n attribute now, so match the href
    // and the link text separately.
    check(
      'homepage nav converter',
      body.includes('href="/convert.html"') && body.includes('>Converter</a>'),
      true,
    );
  }

  // The ?from=&to= query form still works (and does not 404).
  {
    const { status } = await get('/tools/convert.html?cat=convert-documents&from=pdf&to=docx');
    check('query form status', status, 200);
  }

  // A malformed yourtool_lang cookie (%E0%A4%A is not valid UTF-8
  // after %-decoding) used to throw inside decodeURIComponent and
  // kill the process. It must now fall back to English, answer
  // normally, and leave the server alive for the next request.
  {
    const bad = await get('/', { Cookie: 'yourtool_lang=%E0%A4%A' });
    check('malformed lang cookie answered', bad.status, 200);
    const after = await get('/');
    check('server alive after malformed cookie', after.status, 200);
  }

  // Converter category pages: one distinct title/meta/H1 per
  // family, a canonical that carries the family, and hreflang
  // pointing at that same canonical (with &lang=, not a second ?).
  for (const { cat, title, h1 } of [
    { cat: 'convert-documents', title: 'Document Converter — Free Online | YourTool', h1: 'Document Converter' },
    { cat: 'convert-images', title: 'Image Converter — Free Online | YourTool', h1: 'Image Converter' },
  ]) {
    const { status, body } = await get(`/tools/convert.html?cat=${cat}`);
    check(`category ${cat} status`, status, 200);
    check(`category ${cat} title`, body.includes(`<title>${title}</title>`), true);
    check(`category ${cat} h1`, body.includes(`<h1 id="family-name">${h1}</h1>`), true);
    check(
      `category ${cat} canonical`,
      body.includes(`<link rel="canonical" href="https://gopalesprit6-bit.github.io/yourtool/public/tools/convert.html?cat=${cat}">`),
      true,
    );
    check(
      `category ${cat} hreflang hi`,
      body.includes(`hreflang="hi" href="https://gopalesprit6-bit.github.io/yourtool/public/tools/convert.html?cat=${cat}&amp;lang=hi"`),
      true,
    );
    check(
      `category ${cat} one canonical`,
      (body.match(/<link rel="canonical" /g) || []).length,
      1,
    );
  }
  {
    // The two family titles are actually different, not one shared title.
    const docs = await get('/tools/convert.html?cat=convert-documents');
    const imgs = await get('/tools/convert.html?cat=convert-images');
    const docsTitle = docs.body.match(/<title>([^<]*)<\/title>/)?.[1];
    const imgsTitle = imgs.body.match(/<title>([^<]*)<\/title>/)?.[1];
    check('category titles differ per family', docsTitle !== imgsTitle, true);
    check(
      'category meta is the family description',
      docs.body.includes('Word, PowerPoint, text, HTML, Markdown and email files'),
      true,
    );
  }
  {
    // The bare converter page is the same hub as /convert.html,
    // which is the canonical — so the bare address redirects
    // there permanently instead of serving a second copy.
    const res = await fetch(`${base}/tools/convert.html`, { redirect: 'manual' });
    check('bare converter redirects', res.status, 301);
    check('bare converter redirect target', res.headers.get('location'), '/convert.html');
    // A ?cat= family view (and the ?from=&to= query form) still serve.
    const { status, body } = await get('/tools/convert.html?cat=convert-documents');
    check('category converter status', status, 200);
    check('category converter canonical', body.includes('<link rel="canonical" href="https://gopalesprit6-bit.github.io/yourtool/public/tools/convert.html?cat=convert-documents">'), true);
  }
  {
    // The hub ignores ?cat=, so a ?cat= on /convert.html redirects
    // to the hub itself instead of serving identical content twice.
    const res = await fetch(`${base}/convert.html?cat=convert-documents`, { redirect: 'manual' });
    check('hub cat redirects', res.status, 301);
    check('hub cat redirect target', res.headers.get('location'), '/convert.html');
    const { status } = await get('/convert.html');
    check('hub bare status', status, 200);
  }
  {
    // An unknown ?cat= is not a page: redirect to the converter hub.
    const res = await fetch(`${base}/tools/convert.html?cat=not-a-family`, { redirect: 'manual' });
    check('unknown cat redirects', res.status, 302);
    check('unknown cat redirect target', res.headers.get('location'), '/convert.html');
  }

  // The /convert/pdf-to-word pair page has its own title now — it
  // used to share the /pdf-to-word tool page's title word for word,
  // and before that it doubled "Online" ("... (DOCX) Online —
  // Free Online | ...").
  {
    const pair = await get('/convert/pdf-to-word');
    check(
      '/convert/pdf-to-word distinct title',
      pair.body.includes('<title>Convert PDF to Word (DOCX) — Free Online | YourTool</title>'),
      true,
    );
    check('/convert/pdf-to-word title has no doubled Online', pair.body.includes('(DOCX) Online'), false);
    check(
      '/convert/pdf-to-word h1 unchanged',
      pair.body.includes('<h1 id="family-name">PDF to Word Converter</h1>'),
      true,
    );
    const tool = await get('/pdf-to-word');
    check(
      '/pdf-to-word tool title unchanged',
      tool.body.includes('<title>PDF to Word Converter — Free Online | YourTool</title>'),
      true,
    );
  }

  // Unknown /api/* paths answer JSON, not Express's HTML 404 page.
  {
    const res = await fetch(`${base}/api/no-such-endpoint`);
    check('unknown api path is 404', res.status, 404);
    check('unknown api path is json', (res.headers.get('content-type') || '').includes('json'), true);
    check('unknown api path error', (await res.json()).error, 'Not found');
  }

  // An unknown pretty URL is a 404, not a converter page.
  {
    const { status } = await get('/not-a-real-tool');
    check('unknown deep url 404', status, 404);
  }

  // --- Phase 7: rich content, structured data, hreflang, Hindi SSR --
  // All 14 tool pages: FAQPage + HowTo + BreadcrumbList JSON-LD (all
  // valid JSON), an hreflang set, a canonical, a uses paragraph and
  // related-tool links — in the raw HTML, no JavaScript needed.
  const toolUrls = [
    '/merge-pdf', '/split-pdf', '/compress-pdf', '/rotate-pdf',
    '/jpg-to-pdf', '/pdf-to-jpg', '/watermark-pdf', '/page-numbers',
    '/protect-pdf', '/unlock-pdf', '/extract-pages', '/reorder-pages',
    '/pdf-to-word', '/ocr',
  ];
  const faqFirstQuestions = [];
  for (const url of toolUrls) {
    const { status, body } = await get(url);
    check(`${url} status`, status, 200);
    let blocks = [];
    try {
      blocks = jsonLdBlocks(body);
      check(`${url} json-ld all parse`, true, true);
    } catch (err) {
      check(`${url} json-ld all parse (${err.message})`, false, true);
    }
    const types = blocks.map((b) => b['@type']);
    check(`${url} has FAQPage`, types.includes('FAQPage'), true);
    check(`${url} has HowTo`, types.includes('HowTo'), true);
    check(`${url} has BreadcrumbList`, types.includes('BreadcrumbList'), true);
    const faq = blocks.find((b) => b['@type'] === 'FAQPage');
    if (faq) {
      check(`${url} FAQ has 3 questions`, (faq.mainEntity || []).length, 3);
      faqFirstQuestions.push(faq.mainEntity[0]?.name);
      const answered = (faq.mainEntity || []).every(
        (q) => q.name && q.acceptedAnswer?.text,
      );
      check(`${url} FAQ questions answered`, answered, true);
    }
    check(`${url} hreflang en`, body.includes(`hreflang="en" href="https://gopalesprit6-bit.github.io/yourtool/public${url}?lang=en"`), true);
    check(`${url} hreflang hi`, body.includes(`hreflang="hi" href="https://gopalesprit6-bit.github.io/yourtool/public${url}?lang=hi"`), true);
    check(`${url} hreflang x-default`, body.includes(`hreflang="x-default" href="https://gopalesprit6-bit.github.io/yourtool/public${url}"`), true);
    check(`${url} seo section`, body.includes('<section class="seo-content">'), true);
    check(`${url} related links`, (body.match(/<li><a href="\/[a-z0-9-]+"/g) || []).length >= 3, true);
  }
  // No duplicated first FAQ question across the tool pages: each
  // page's FAQs are written for that tool, not copied boilerplate.
  check(
    'tool FAQ first questions unique',
    new Set(faqFirstQuestions).size,
    faqFirstQuestions.length,
  );

  // Top pair pages: the same rich treatment (uses + 3 FAQs).
  for (const url of ['/word-to-pdf', '/pdf-to-ppt', '/mp4-to-mp3', '/jpg-to-png', '/pdf-to-txt', '/files-to-zip']) {
    const { status, body } = await get(url);
    check(`${url} status`, status, 200);
    const blocks = jsonLdBlocks(body);
    const types = blocks.map((b) => b['@type']);
    check(`${url} has FAQPage`, types.includes('FAQPage'), true);
    check(`${url} has HowTo`, types.includes('HowTo'), true);
    check(`${url} hreflang hi`, body.includes(`hreflang="hi" href="https://gopalesprit6-bit.github.io/yourtool/public${url}?lang=hi"`), true);
    check(`${url} seo section`, body.includes('<section class="seo-content">'), true);
    const faq = blocks.find((b) => b['@type'] === 'FAQPage');
    if (faq) faqFirstQuestions.push(faq.mainEntity[0]?.name);
  }
  check(
    'tool + top-pair FAQ first questions unique',
    new Set(faqFirstQuestions).size,
    faqFirstQuestions.length,
  );

  // A non-top pair gets related links but NO templated FAQ — the
  // same FAQ on 240 pages would be duplicate content.
  {
    const { status, body } = await get('/csv-to-excel');
    check('/csv-to-excel status', status, 200);
    check('/csv-to-excel no FAQPage', body.includes('"@type":"FAQPage"'), false);
    check('/csv-to-excel related links', body.includes('href="/pdf-to-word"'), true);
    check('/csv-to-excel has HowTo', body.includes('"@type":"HowTo"'), true);
  }

  // Hindi, server-rendered: a crawler asking with Accept-Language: hi
  // (or ?lang=hi) gets Hindi in the RAW HTML — title, meta, H1, FAQ.
  {
    const { status, body } = await get('/merge-pdf', { 'Accept-Language': 'hi' });
    check('merge-pdf hi status', status, 200);
    check('merge-pdf hi title', body.includes('<title>PDF को मर्ज करें'), true);
    check('merge-pdf hi meta query', body.includes('PDF को मर्ज करें — कई PDF फाइलों को'), true);
    check('merge-pdf hi h1', body.includes('>PDF मर्ज करें</h1>'), true);
    check('merge-pdf hi faq in raw html', body.includes('क्या PDF मर्ज करना मुफ्त है?'), true);
    check('merge-pdf hi faq json-ld', body.includes('"@type":"FAQPage"') && body.includes('क्या PDF मर्ज करना मुफ्त है?'), true);
    check('merge-pdf hi uses in raw html', body.includes('रिपोर्ट के अलग-अलग चैप्टर'), true);
    check('merge-pdf hi canonical stays clean', body.includes('<link rel="canonical" href="https://gopalesprit6-bit.github.io/yourtool/public/merge-pdf">'), true);
  }
  {
    const { body } = await get('/merge-pdf?lang=hi');
    check('merge-pdf ?lang=hi title', body.includes('<title>PDF को मर्ज करें'), true);
  }
  {
    const { body } = await get('/merge-pdf?lang=xx');
    check('merge-pdf ?lang=xx falls back to en', body.includes('<title>Merge PDF Online'), true);
  }
  {
    // The pair H1 must be Hindi too — and data-deep-title must carry
    // the Hindi title, because convert.js overwrites the H1 from it.
    const { body } = await get('/word-to-pdf', { 'Accept-Language': 'hi' });
    check('word-to-pdf hi title', body.includes('<title>Word को PDF में बदलें'), true);
    check('word-to-pdf hi h1', body.includes('<h1 id="family-name">Word को PDF में बदलें</h1>'), true);
    check('word-to-pdf hi deep-title', body.includes('data-deep-title="Word को PDF में बदलें"'), true);
    check('word-to-pdf hi faq', body.includes('क्या मेरी Word फाइल PDF में एक जैसी दिखेगी?'), true);
  }
  {
    // A non-top pair still gets a real Hindi title server-side, from
    // the generic Hindi template — not the English title.
    const { body } = await get('/csv-to-excel', { 'Accept-Language': 'hi' });
    check('csv-to-excel hi title', body.includes('<title>CSV को Excel में बदलें'), true);
    check('csv-to-excel hi h1', body.includes('<h1 id="family-name">CSV को Excel में बदलें</h1>'), true);
  }
  {
    // The homepage is server-rendered in Hindi too.
    const { body } = await get('/', { 'Accept-Language': 'hi' });
    check('home hi hreflang', body.includes('hreflang="hi" href="https://gopalesprit6-bit.github.io/yourtool/public/?lang=hi"'), true);
    check('home hi lede in raw html', body.includes('बिना अपनी फ़ाइलें कहीं अपलोड किए'), true);
  }

  // Sitemap: no duplicates, no ?lang= URLs (language variants are
  // not separate canonical pages), every seo url present.
  {
    const { body } = await get('/sitemap.xml');
    const locs = [...body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    check('sitemap locs unique', new Set(locs).size, locs.length);
    check('sitemap has no ?lang= urls', locs.some((u) => u.includes('?lang=')), false);
    const urls = seoUrls();
    check('sitemap count matches seo urls', locs.length, urls.length);
    for (const cat of ['convert-documents', 'convert-images', 'speech-to-text']) {
      check(`sitemap has category ${cat}`, urls.includes(`/tools/convert.html?cat=${cat}`), true);
    }
  }

  // --- SEO pass (29 Nov 2026) -------------------------------------------
  // IndexNow: the key file answers with the key itself, plain text.
  {
    const { status, type, body } = await get(`/${INDEXNOW_KEY}.txt`);
    check('indexnow key status', status, 200);
    check('indexnow key content type', type.includes('text/plain'), true);
    check('indexnow key body', body, INDEXNOW_KEY);
    check('indexnow key is 32 hex', /^[0-9a-f]{32}$/.test(INDEXNOW_KEY), true);
  }

  // Category pages: og:url + WebApplication + BreadcrumbList, and
  // the family's pair links server-rendered (a crawler sees them
  // without JavaScript).
  {
    const { status, body } = await get('/tools/convert.html?cat=convert-documents');
    check('category og:url', status, 200);
    check(
      'category og:url value',
      body.includes('<meta property="og:url" content="https://gopalesprit6-bit.github.io/yourtool/public/tools/convert.html?cat=convert-documents">'),
      true,
    );
    const blocks = jsonLdBlocks(body);
    const types = blocks.map((b) => b['@type']);
    check('category has WebApplication', types.includes('WebApplication'), true);
    check('category has BreadcrumbList', types.includes('BreadcrumbList'), true);
    check('category pairs-list visible', body.includes('<section id="pairs-list">'), true);
    check('category pairs-list has pair links', body.includes('<a href="/pdf-to-word">.docx</a>'), true);
    check('category pairs-list has ppt link', body.includes('<a href="/pdf-to-ppt">.pptx</a>'), true);
  }

  // Static pages localise <title> + meta for ?lang=: the Hindi
  // title differs from English and matches hi.json.
  for (const [page, key] of [
    ['/', 'home'],
    ['/privacy.html', 'privacy'],
    ['/about.html', 'about'],
  ]) {
    const en = await get(page);
    const hi = await get(`${page}?lang=hi`);
    const enTitle = en.body.match(/<title>([^<]*)<\/title>/)?.[1];
    const hiTitle = hi.body.match(/<title>([^<]*)<\/title>/)?.[1];
    check(`${page} en title matches i18n`, enTitle, enStrings[`seo.${key}.title`]);
    check(`${page} hi title matches i18n`, hiTitle, hiStrings[`seo.${key}.title`]);
    check(`${page} hi title differs from en`, hiTitle !== enTitle, true);
    const hiMeta = hi.body.match(/<meta name="description" content="([^"]*)">/)?.[1];
    check(`${page} hi meta matches i18n`, hiMeta, hiStrings[`seo.${key}.meta`]);
  }

  // Page Numbers is bottom-only everywhere now: no "top or bottom"
  // in the meta, the og description or the JSON-LD description.
  {
    const { body } = await get('/page-numbers');
    check('page-numbers meta has no top-or-bottom', body.includes('top or bottom'), false);
    check('page-numbers meta is bottom-only', body.includes('centred at the bottom'), true);
  }

  // Single source of truth for tool descriptions: meta description
  // AND the WebApplication description equal the i18n seo.*.meta
  // value, in English and in Hindi.
  for (const [url, prefix] of [
    ['/merge-pdf', 'merge'],
    ['/page-numbers', 'pageNumbers'],
    ['/ocr', 'ocr'],
    ['/pdf-to-word', 'pdfToWord'],
  ]) {
    for (const [lang, strings] of [['en', enStrings], ['hi', hiStrings]]) {
      const { body } = await get(lang === 'en' ? url : `${url}?lang=hi`);
      const meta = body.match(/<meta name="description" content="([^"]*)">/)?.[1];
      check(`${url} ${lang} meta equals i18n`, meta, strings[`seo.${prefix}.meta`]);
      const webApp = jsonLdBlocks(body).find((b) => b['@type'] === 'WebApplication');
      check(`${url} ${lang} json-ld description equals i18n`, webApp?.description, strings[`seo.${prefix}.meta`]);
    }
  }

  // Related links: no raw-slug anchor text anywhere, and the
  // missing relations are present — including the converter hub on
  // every tool page.
  for (const url of toolUrls) {
    const { body } = await get(url);
    const nav = body.match(/<nav class="related"[\s\S]*?<\/nav>/)?.[0] || '';
    const texts = [...nav.matchAll(/<a href="[^"]*"[^>]*>([^<]*)<\/a>/g)].map((m) => m[1]);
    const rawSlugs = texts.filter((t) => /^[a-z0-9-]+$/.test(t));
    check(`${url} related has no raw-slug text (${rawSlugs.join(',')})`, rawSlugs.length, 0);
    check(`${url} related links to hub`, nav.includes('href="/convert.html"'), true);
  }
  {
    const { body } = await get('/pdf-to-word');
    const nav = body.match(/<nav class="related"[\s\S]*?<\/nav>/)?.[0] || '';
    check('pdf-to-word related has compress', nav.includes('href="/compress-pdf"'), true);
    check('pdf-to-word related has merge', nav.includes('href="/merge-pdf"'), true);
  }
  {
    const { body } = await get('/convert/pdf-to-word');
    const nav = body.match(/<nav class="related"[\s\S]*?<\/nav>/)?.[0] || '';
    check('convert/pdf-to-word related has compress', nav.includes('href="/compress-pdf"'), true);
    check('convert/pdf-to-word related has ocr', nav.includes('href="/ocr"'), true);
    check('convert/pdf-to-word related has pdf-to-txt', nav.includes('href="/pdf-to-txt"'), true);
    // The pair page is not thin any more: uses + 3 FAQs of its own.
    const blocks = jsonLdBlocks(body);
    check('convert/pdf-to-word has FAQPage', blocks.map((b) => b['@type']).includes('FAQPage'), true);
    check('convert/pdf-to-word faq is pair-specific', body.includes('What happens to my formatting when a PDF becomes a Word file?'), true);
    const webApp = blocks.find((b) => b['@type'] === 'WebApplication');
    check('convert/pdf-to-word webapp name matches title', webApp?.name, 'Convert PDF to Word (DOCX) — Free Online | YourTool');
  }

  // Homepage + hub link to pretty URLs, never to /tools/<tool>.html.
  {
    const { body } = await get('/');
    const toolFiles = ['merge', 'split', 'compress', 'rotate', 'jpg-to-pdf', 'pdf-to-jpg', 'watermark', 'page-numbers', 'protect', 'unlock', 'extract', 'reorder', 'pdf-to-word', 'ocr'];
    const pretty = ['merge-pdf', 'split-pdf', 'compress-pdf', 'rotate-pdf', 'jpg-to-pdf', 'pdf-to-jpg', 'watermark-pdf', 'page-numbers', 'protect-pdf', 'unlock-pdf', 'extract-pages', 'reorder-pages', 'pdf-to-word', 'ocr'];
    for (const slug of pretty) {
      check(`homepage links to /${slug}`, body.includes(`href="/${slug}"`), true);
    }
    for (const file of toolFiles) {
      check(`homepage has no /tools/${file}.html link`, body.includes(`href="/tools/${file}.html"`), false);
    }
  }

  // Branded 404 for unknown /convert/<slug> addresses.
  for (const slug of ['/convert/merge-pdf', '/convert/not-a-real-pair']) {
    const res = await fetch(`${base}${slug}`);
    const body = await res.text();
    check(`${slug} is 404`, res.status, 404);
    check(`${slug} is branded`, body.includes('Page not found'), true);
    check(`${slug} is noindex`, body.includes('content="noindex"'), true);
    check(`${slug} links home`, body.includes('href="/"'), true);
    check(`${slug} is not bare Express 404`, body.includes('Cannot GET'), false);
  }

  // Pair HowTo steps are pair-specific, and the visible <ol> and
  // the JSON-LD HowTo carry the same three strings.
  for (const [url, lang, fromName, toExt] of [
    ['/word-to-pdf', 'en', 'Word', 'PDF'],
    ['/csv-to-excel', 'en', 'CSV', 'XLSX'],
    ['/word-to-pdf', 'hi', 'Word', 'PDF'],
  ]) {
    const { body } = await get(lang === 'en' ? url : `${url}?lang=hi`);
    const ol = body.match(/<section class="how-it-works">[\s\S]*?<ol>([\s\S]*?)<\/ol>/)?.[1] || '';
    const liTexts = [...ol.matchAll(/<li>([^<]*)<\/li>/g)].map((m) => m[1]);
    const howTo = jsonLdBlocks(body).find((b) => b['@type'] === 'HowTo');
    const stepTexts = (howTo?.step || []).map((s) => s.text);
    check(`${url} ${lang} ol has 3 pair steps`, liTexts.length, 3);
    check(`${url} ${lang} ol names the input`, liTexts[0]?.includes(fromName), true);
    check(`${url} ${lang} ol names the output`, liTexts[1]?.includes(toExt), true);
    check(`${url} ${lang} ol has no generic steps`, liTexts.some((t) => t === 'Add your file.'), false);
    check(`${url} ${lang} ol matches HowTo json-ld`, JSON.stringify(liTexts), JSON.stringify(stepTexts));
  }

  // Ad slots stay hidden while ads are off — no reserved space
  // shows as an empty gap.
  {
    const { body } = await get('/');
    check('home ad-slot hidden', body.includes('<div class="ad-slot"'), true);
    check('home ad-slot has hidden attr', /<div class="ad-slot"[^>]*hidden/.test(body), true);
    check('home custom-ad hidden', /<div class="custom-ad"[^>]*hidden/.test(body), true);
  }

  // --- Advertise page (ad-sales frontend) ---------------------------
  // Served at /advertise (and /advertise.html) with the canonical
  // https://gopalesprit6-bit.github.io/yourtool/public/advertise. The page fills its rates from
  // /api/site in the browser, so the raw HTML carries the honest
  // fallbacks: "Contact for pricing" for every package, and the
  // "payment details are added soon" line with the UPI pay block
  // hidden — never a ₹0 price or a broken upi:// link.
  for (const url of ['/advertise', '/advertise.html']) {
    const { status, body } = await get(url);
    check(`${url} status`, status, 200);
    check(`${url} title`, body.includes(`<title>${enStrings['seo.advertise.title']}</title>`), true);
    check(`${url} canonical`, body.includes('<link rel="canonical" href="https://gopalesprit6-bit.github.io/yourtool/public/advertise">'), true);
    check(`${url} h1`, body.includes('data-i18n="advertise.title"'), true);
    check(`${url} rates fall back to contact pricing`, body.includes('Contact for pricing'), true);
    check(`${url} no zero price`, body.includes('₹0'), false);
    check(`${url} no empty upi link`, body.includes('upi://pay?pa=&'), false);
    check(`${url} pay block hidden until a UPI ID is set`, /<div id="ads-pay-block"[^>]*hidden/.test(body), true);
    check(`${url} pay-soon line present`, body.includes('data-i18n="advertise.paySoon"'), true);
    check(`${url} razorpay note present`, body.includes('data-i18n="advertise.razorpayNote"'), true);
  }
  {
    // Hindi, server-rendered: the title comes from seo.advertise.
    const { body } = await get('/advertise?lang=hi');
    check(
      'advertise hi title matches i18n',
      body.includes(`<title>${hiStrings['seo.advertise.title']}</title>`),
      true,
    );
  }
} finally {
  await stopApp({ app, server });
  await rm(tmp, { recursive: true, force: true });
}

if (failures.length) {
  console.log(`\n${failures.length} SEO check(s) failed: ${failures.join(', ')}`);
  process.exit(1);
}
console.log('\nall SEO checks passed');
