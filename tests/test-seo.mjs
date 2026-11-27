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

async function get(pathname) {
  const res = await fetch(`${base}${pathname}`);
  return { status: res.status, type: res.headers.get('content-type') || '', body: await res.text() };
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
    check('/pdf-to-word h1', body.includes('<h1>PDF to Word</h1>'), true);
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
    check('homepage nav converter', body.includes('href="/convert.html">Converter</a>'), true);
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
} finally {
  await stopApp({ app, server });
  await rm(tmp, { recursive: true, force: true });
}

if (failures.length) {
  console.log(`\n${failures.length} SEO check(s) failed: ${failures.join(', ')}`);
  process.exit(1);
}
console.log('\nall SEO checks passed');
