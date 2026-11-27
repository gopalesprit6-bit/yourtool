// SEO deep links, sitemap and robots for PDFKaro.
//
// Every tool and every converter pair gets its own direct URL:
//   /merge-pdf            -> the Merge PDF tool page
//   /pdf-to-word          -> the PDF to Word tool page
//   /word-to-pdf          -> the Document Converter, with Word picked
//                            as the target before any file is uploaded
//   /convert/pdf-to-word  -> the same pair, under /convert/
//   /files-to-zip         -> the Archive Converter, Create mode, ZIP
//                            pre-selected
// Each page is served with a per-task <title>, meta description,
// canonical URL, Open Graph tags and JSON-LD, so a search result can
// point straight at the task instead of the homepage.
//
// Honest limit: these pages are only indexable once the site lives on
// a public domain. Until then this is the groundwork — see the
// go-live checklist in the README. SITE_URL is the public address the
// canonical URLs and the sitemap use (default: the planned domain).
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { readBrand } from './brand.js';
import { CONVERTER_FAMILIES } from './routes-convert.js';
import { deepUrlFor, pairLabel, pairRank, EXT_NAME } from './convert-urls.js';
import { projectRoot } from './paths.js';

const publicDir = path.join(projectRoot, 'public');

export function siteUrl() {
  return (process.env.SITE_URL || 'https://pdfkaro.app').replace(/\/$/, '');
}

// Pretty URL per tool slug, and the static file it serves.
const TOOL_PRETTY = {
  merge: ['merge-pdf', 'tools/merge.html'],
  split: ['split-pdf', 'tools/split.html'],
  compress: ['compress-pdf', 'tools/compress.html'],
  rotate: ['rotate-pdf', 'tools/rotate.html'],
  'jpg-to-pdf': ['jpg-to-pdf', 'tools/jpg-to-pdf.html'],
  'pdf-to-jpg': ['pdf-to-jpg', 'tools/pdf-to-jpg.html'],
  watermark: ['watermark-pdf', 'tools/watermark.html'],
  'page-numbers': ['page-numbers', 'tools/page-numbers.html'],
  protect: ['protect-pdf', 'tools/protect.html'],
  unlock: ['unlock-pdf', 'tools/unlock.html'],
  extract: ['extract-pages', 'tools/extract.html'],
  reorder: ['reorder-pages', 'tools/reorder.html'],
  'pdf-to-word': ['pdf-to-word', 'tools/pdf-to-word.html'],
  ocr: ['ocr', 'tools/ocr.html'],
};

// Archive creation is a mode, not a pair — it gets its own direct
// links anyway, because "Files to ZIP" is one of the most asked-for
// conversions.
const ARCHIVE_CREATE = [
  { format: 'zip', path: '/files-to-zip', label: 'ZIP' },
  { format: '7z', path: '/files-to-7z', label: '7Z' },
  { format: 'tar', path: '/files-to-tar', label: 'TAR' },
  { format: 'gz', path: '/files-to-gz', label: 'TAR.GZ' },
];

function esc(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function applyBrand(html) {
  const brand = readBrand();
  return html
    .replaceAll('{{BRAND_NAME}}', brand.name)
    .replaceAll('{{BRAND_TAGLINE}}', brand.tagline);
}

function jsonLd({ name, description, url }) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name,
    description,
    url,
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'Web',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' },
    provider: { '@type': 'Organization', name: '{{BRAND_NAME}}' },
  };
}

function seoHead({ title, description, canonical }) {
  return (
    `<link rel="canonical" href="${canonical}">\n` +
    `  <meta property="og:title" content="${esc(title)}">\n` +
    `  <meta property="og:description" content="${esc(description)}">\n` +
    `  <meta property="og:type" content="website">\n` +
    `  <meta property="og:url" content="${canonical}">\n` +
    `  <script type="application/ld+json">${JSON.stringify(
      jsonLd({ name: title, description, url: canonical }),
    )}</script>`
  );
}

// One entry per deep link: the URL path and what to serve there.
// Two pairs can share a slug (doc and docx are both "Word"); the
// everyday format wins and the other pair stays reachable at
// /tools/convert.html?cat=<family>&from=<ext>&to=<ext>. A pair whose
// slug is a tool's pretty URL (/pdf-to-word) keeps shortTaken set:
// the tool page owns the short URL and the pair lives at
// /convert/<slug> instead.
function buildPairPages() {
  const byPath = new Map();
  const taken = new Set(Object.values(TOOL_PRETTY).map(([slug]) => `/${slug}`));
  for (const family of CONVERTER_FAMILIES) {
    for (const pair of family.pairs) {
      const urlPath = deepUrlFor(pair.from, pair.to);
      const isSpeech = family.slug === 'speech-to-text';
      const title = `${pairLabel(pair.from, pair.to)} Converter`;
      const description = isSpeech
        ? `Turn ${EXT_NAME[pair.from] || pair.from} audio or video into a written transcript (.txt) online for free with {{BRAND_NAME}} — upload your file and download the result.`
        : `Convert ${EXT_NAME[pair.from] || pair.from} to ${EXT_NAME[pair.to] || pair.to} (.${pair.to}) online for free with {{BRAND_NAME}} — upload your file and download the result. No sign-up needed.`;
      const page = {
        path: urlPath,
        shortTaken: taken.has(urlPath),
        cat: family.slug,
        from: pair.from,
        to: pair.to,
        mode: isSpeech ? 'speech' : 'convert',
        format: isSpeech ? pair.to : '',
        title,
        h1: title,
        description,
      };
      const existing = byPath.get(urlPath);
      if (!existing || pairRank(pair.from, pair.to) < pairRank(existing.from, existing.to)) {
        byPath.set(urlPath, page);
      }
    }
  }
  return [...byPath.values()];
}

function buildArchivePages() {
  return ARCHIVE_CREATE.map(({ format, path: urlPath, label }) => ({
    path: urlPath,
    cat: 'convert-archives',
    from: '',
    to: format,
    mode: 'create',
    format,
    title: `Files to ${label}`,
    h1: `Files to ${label}`,
    description: `Pack your files into a ${label} archive online for free with {{BRAND_NAME}} — up to 100 files, 100 MB total. No sign-up needed.`,
  }));
}

// Serves the converter category page with this task's SEO baked in
// and the pair embedded as data attributes, so the page script can
// pre-select it before any file is picked. canonicalPath is the URL
// the page was opened at — the short pair URL, or its /convert/
// alias when a tool page owns the short one.
function servePairPage(res, page, canonicalPath) {
  const file = path.join(publicDir, 'tools/convert.html');
  let html = fs.readFileSync(file, 'utf8');
  const canonical = `${siteUrl()}${canonicalPath}`;
  html = html.replace(
    /<title>[^<]*<\/title>/,
    `<title>${esc(page.title)} — Free Online | {{BRAND_NAME}}</title>`,
  );
  html = html.replace(
    /<meta name="description" content="[^"]*">/,
    `<meta name="description" content="${esc(page.description)}">`,
  );
  html = html.replace('</head>', `${seoHead({ title: page.title, description: page.description, canonical })}\n</head>`);
  html = html.replace(
    '<h1 id="family-name">File Converter</h1>',
    `<h1 id="family-name">${esc(page.h1)}</h1>`,
  );
  html = html.replace(
    /<p class="lede" id="family-desc">[^<]*<\/p>/,
    `<p class="lede" id="family-desc">${esc(page.description)}</p>`,
  );
  const data =
    ` data-deep-cat="${page.cat}"` +
    ` data-deep-from="${page.from}"` +
    ` data-deep-to="${page.to}"` +
    ` data-deep-mode="${page.mode}"` +
    ` data-deep-format="${page.format}"` +
    ` data-deep-title="${esc(page.h1)}"` +
    ` data-deep-desc="${esc(page.description)}"`;
  html = html.replace('<body>', `<body${data}>`);
  res.type('html').send(applyBrand(html));
}

function serveToolPage(res, relFile) {
  const html = fs.readFileSync(path.join(publicDir, relFile), 'utf8');
  res.type('html').send(applyBrand(html));
}

// Every URL the sitemap lists: the canonical address of each page
// a search engine should find.
export function seoUrls() {
  const urls = new Set(['/']);
  for (const page of [
    '/convert.html',
    '/about.html',
    '/privacy.html',
    '/terms.html',
    '/signup.html',
    '/login.html',
    '/account.html',
  ]) {
    urls.add(page);
  }
  for (const family of CONVERTER_FAMILIES) {
    urls.add(`/tools/convert.html?cat=${family.slug}`);
  }
  for (const [slug] of Object.values(TOOL_PRETTY)) {
    urls.add(`/${slug}`);
  }
  for (const page of buildPairPages()) {
    // A pair whose short URL is a tool page lives only under /convert/.
    urls.add(page.shortTaken ? `/convert${page.path}` : page.path);
  }
  for (const { path: urlPath } of ARCHIVE_CREATE) {
    urls.add(urlPath);
  }
  return [...urls];
}

export function seoRouter() {
  const router = Router();
  const pairPages = buildPairPages();
  const archivePages = buildArchivePages();

  for (const [slug, relFile] of Object.values(TOOL_PRETTY)) {
    router.get(`/${slug}`, (req, res) => serveToolPage(res, relFile));
  }
  for (const page of [...pairPages, ...archivePages]) {
    if (!page.shortTaken) {
      router.get(page.path, (req, res) => servePairPage(res, page, page.path));
    }
    // Same pair under /convert/ — the pattern the user named first.
    // For pairs whose short URL is a tool page, this is the only home.
    router.get(`/convert${page.path}`, (req, res) =>
      servePairPage(res, page, `/convert${page.path}`),
    );
  }

  router.get('/sitemap.xml', (req, res) => {
    const today = new Date().toISOString().slice(0, 10);
    const body = seoUrls()
      .map(
        (url) =>
          `  <url><loc>${siteUrl()}${esc(url)}</loc><lastmod>${today}</lastmod></url>`,
      )
      .join('\n');
    res
      .type('application/xml')
      .send(
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>`,
      );
  });

  router.get('/robots.txt', (req, res) => {
    res.type('text/plain').send(
      'User-agent: *\n' +
        'Allow: /\n' +
        'Disallow: /admin\n' +
        'Disallow: /api/\n' +
        `Sitemap: ${siteUrl()}/sitemap.xml\n`,
    );
  });

  return router;
}
