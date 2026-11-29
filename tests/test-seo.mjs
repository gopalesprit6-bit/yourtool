// SEO deep links, sitemap and robots. Starts the real app on an
// ephemeral port with a temporary database — never the real .env or
// the real data/pdfkaro.db. Exits non-zero if any check fails.
//
//   node tests/test-seo.mjs
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/server.js';
import { seoUrls } from '../server/seo.js';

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

const tmp = await mkdtemp(path.join(os.tmpdir(), 'pdfkaro-seo-'));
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
    check(`${url} title`, body.includes(`<title>${h1} — Free Online | PDFKaro</title>`), true);
    check(`${url} canonical`, body.includes(`<link rel="canonical" href="https://pdfkaro.app${url}">`), true);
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
      body.includes('<title>PDF to Word Converter — Free Online | PDFKaro</title>'),
      true,
    );
    check(
      '/pdf-to-word canonical',
      body.includes('<link rel="canonical" href="https://pdfkaro.app/pdf-to-word">'),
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
    check(
      '/convert/pdf-to-word canonical',
      body.includes('<link rel="canonical" href="https://pdfkaro.app/convert/pdf-to-word">'),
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
    check(`${url} canonical`, body.includes(`<link rel="canonical" href="https://pdfkaro.app${url}">`), true);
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
      body.includes('<link rel="canonical" href="https://pdfkaro.app/word-to-ppt">'),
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
      (url) => !body.includes(`<loc>https://pdfkaro.app${url.replace(/&/g, '&amp;')}</loc>`),
    );
    check('sitemap has every seo url', missing.length, 0);
    if (missing.length) console.log('  missing from sitemap:', missing.slice(0, 5));
    const count = (body.match(/<url>/g) || []).length;
    check('sitemap url count', count, urls.length);
    // No query-string URLs (category filter views) and no daily
    // lastmod in the sitemap.
    check('sitemap has no query urls', urls.some((url) => url.includes('?')), false);
    check('sitemap has no lastmod', body.includes('<lastmod>'), false);
    for (const page of ['/refund.html', '/contact.html', '/forgot.html', '/reset.html']) {
      check(`sitemap has ${page}`, urls.includes(page), true);
    }
  }

  // robots.txt points at the sitemap and keeps the admin + API out.
  {
    const { status, body } = await get('/robots.txt');
    check('robots status', status, 200);
    check('robots sitemap', body.includes('Sitemap: https://pdfkaro.app/sitemap.xml'), true);
    check('robots disallow admin', body.includes('Disallow: /admin'), true);
    check('robots disallow api', body.includes('Disallow: /api/'), true);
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
    check(`${url} hreflang en`, body.includes(`hreflang="en" href="https://pdfkaro.app${url}?lang=en"`), true);
    check(`${url} hreflang hi`, body.includes(`hreflang="hi" href="https://pdfkaro.app${url}?lang=hi"`), true);
    check(`${url} hreflang x-default`, body.includes(`hreflang="x-default" href="https://pdfkaro.app${url}"`), true);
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
    check(`${url} hreflang hi`, body.includes(`hreflang="hi" href="https://pdfkaro.app${url}?lang=hi"`), true);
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
    check('merge-pdf hi title', body.includes('<title>PDF Merge Kaise Kare'), true);
    check('merge-pdf hi meta query', body.includes('PDF merge kaise kare'), true);
    check('merge-pdf hi h1', body.includes('>PDF मर्ज करें</h1>'), true);
    check('merge-pdf hi faq in raw html', body.includes('क्या PDF मर्ज करना मुफ्त है?'), true);
    check('merge-pdf hi faq json-ld', body.includes('"@type":"FAQPage"') && body.includes('क्या PDF मर्ज करना मुफ्त है?'), true);
    check('merge-pdf hi uses in raw html', body.includes('रिपोर्ट के अलग-अलग चैप्टर'), true);
    check('merge-pdf hi canonical stays clean', body.includes('<link rel="canonical" href="https://pdfkaro.app/merge-pdf">'), true);
  }
  {
    const { body } = await get('/merge-pdf?lang=hi');
    check('merge-pdf ?lang=hi title', body.includes('<title>PDF Merge Kaise Kare'), true);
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
    check('home hi hreflang', body.includes('hreflang="hi" href="https://pdfkaro.app/?lang=hi"'), true);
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
