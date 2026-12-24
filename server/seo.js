// SEO deep links, sitemap and robots for YourTool.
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
// Phase 7 adds, on top of that: a "When to use it" paragraph and 3
// unique FAQs per tool page and per top pair page (server-rendered,
// so a crawler sees them without JavaScript), FAQPage / HowTo /
// BreadcrumbList structured data, related-tool links, hreflang, and
// server-rendered translations — the <title>, meta, H1, lede and FAQ
// text all come out of the server in the visitor's language, from
// the same public/i18n/*.json files the browser loader uses. The
// prose lives in those JSON files (seo.* keys); server/seo-content.js
// holds only structure (which keys, which related links).
//
// Honest limit: these pages are only indexable once the site lives on
// a public domain. Until then this is the groundwork — see the
// go-live checklist in the README. SITE_URL is the public address the
// canonical URLs and the sitemap use (default: the planned domain).
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { readBrand } from './brand.js';
import { readSettings } from './limits.js';
import { CONVERTER_FAMILIES } from './routes-convert.js';
import { deepUrlFor, pairLabel, pairRank, EXT_NAME } from './convert-urls.js';
import { TOOL_SEO, PAIR_SEO, hindiPairTitle, hindiPairMeta, HI_FORMAT_NAME } from './seo-content.js';
import { projectRoot } from './paths.js';

// IndexNow key (SEO pass, 29 Nov 2026): a random 32-hex string.
// Crawlers that support IndexNow (Bing, Yandex — and through Bing,
// DuckDuckGo) fetch https://gopalesprit6-bit.github.io/yourtool/public/<key>.txt to prove the site
// owns the key; scripts/indexnow-submit.mjs then tells them about
// changed URLs. The key is public by design (it is served at a
// public URL), not a secret — but it must stay the same across
// deploys, so it lives here in code, not in a generated file.
export const INDEXNOW_KEY = '519f2ca239d79108412b79564d48a947';

const publicDir = path.join(projectRoot, 'public');

// Languages the site ships, from public/i18n/languages.json — the
// same list the browser loader and the tests read. Adding a language
// is one JSON file + one entry there; the server picks it up without
// a code change.
let languageListCache = null;
function supportedLanguages() {
  if (languageListCache) return languageListCache;
  try {
    const data = JSON.parse(
      fs.readFileSync(path.join(publicDir, 'i18n/languages.json'), 'utf8'),
    );
    languageListCache = Array.isArray(data.languages) ? data.languages : [];
  } catch {
    languageListCache = [{ code: 'en', dir: 'ltr' }];
  }
  return languageListCache;
}

// The i18n strings, read from the same JSON files the browser loader
// fetches (public/i18n/<lang>.json). Cached per language; a missing or
// broken file falls back to English, so a bad translation can never
// take a page down. The seo.* keys in those files are English in every
// language except en/hi (documented fallback — see public/i18n/README.md).
const stringsCache = new Map();
export function loadStrings(lang) {
  if (stringsCache.has(lang)) return stringsCache.get(lang);
  let strings = {};
  try {
    strings = JSON.parse(
      fs.readFileSync(path.join(publicDir, 'i18n', `${lang}.json`), 'utf8'),
    ).strings || {};
  } catch {
    strings = {};
  }
  stringsCache.set(lang, strings);
  return strings;
}

function tFor(lang, key) {
  const strings = loadStrings(lang);
  if (typeof strings[key] === 'string') return strings[key];
  if (lang !== 'en') {
    const en = loadStrings('en');
    if (typeof en[key] === 'string') return en[key];
  }
  return null;
}

// decodeURIComponent throws on a malformed %-sequence (a cookie
// like yourtool_lang=%E0%A4%A). A bad cookie must never take a page
// — or the process — down, so decode defensively: null means
// "no usable value", and the caller falls back to the next source.
export function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

// The visitor's language, for the server-rendered page. ?lang=xx wins
// (it is what the hreflang links point at, so a crawler asking for
// the Hindi variant really gets Hindi), then the yourtool_lang cookie,
// then the browser's Accept-Language header; anything unsupported
// falls back to English. The browser loader reads ?lang= the same
// way and saves the choice, so the two agree.
export function detectServerLanguage(req) {
  const list = supportedLanguages();
  const codes = new Set(list.map((entry) => entry.code));
  const queryLang = String(req.query?.lang || '').toLowerCase();
  if (queryLang && codes.has(queryLang)) return queryLang;
  const cookie = String(req.headers?.cookie || '');
  const cookieMatch = /(?:^|;\s*)yourtool_lang=([^;]*)/.exec(cookie);
  const cookieLang = cookieMatch && safeDecode(cookieMatch[1]);
  if (cookieLang && codes.has(cookieLang)) return cookieLang;
  const accept = String(req.headers?.['accept-language'] || '');
  for (const part of accept.split(',')) {
    const tag = part.split(';')[0].trim().toLowerCase();
    if (codes.has(tag)) return tag;
    const base = tag.split('-')[0];
    if (base && codes.has(base)) return base;
  }
  return 'en';
}

// Sets <html lang> and dir on a served page. Deep URLs never change
// — language is a UI preference, never a URL change (except the
// ?lang= query the hreflang links use, which only selects the
// rendering language; the canonical stays the clean URL).
export function localiseHtml(html, req) {
  const lang = detectServerLanguage(req || { headers: {} });
  const entry = supportedLanguages().find((item) => item.code === lang) || { dir: 'ltr' };
  return html.replace(
    '<html lang="en">',
    `<html lang="${lang}" dir="${entry.dir || 'ltr'}">`,
  );
}

export function siteUrl() {
  return (process.env.SITE_URL || 'https://gopalesprit6-bit.github.io/yourtool/public').replace(/\/$/, '');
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

// Fills the {{...}} placeholders in a served HTML page. Name,
// tagline and legal name come from config/brand.json (read fresh
// every call). The support email, business address and Premium
// prices come from the database `settings` table when a db handle
// is passed — that table is the live source of truth (see the seed
// comment in server/db.js), so an admin price change shows up on
// the pages without a restart and without touching brand.json.
// Without a db (direct calls, old callers) the shipped brand.json
// values and the Rs 99 / Rs 799 defaults are used instead.
export function applyBrand(html, db = null) {
  const brand = readBrand();
  const settings = db ? readSettings(db) : null;
  const supportEmail = settings ? settings.supportEmail : brand.supportEmail;
  const address = settings ? settings.businessAddress : brand.address;
  const monthlyRupees = settings ? settings.premiumMonthlyRupees : 99;
  const yearlyRupees = settings ? settings.premiumYearlyRupees : 799;
  // Brand values are owner-controlled, but they land in <title>, meta
  // tags and a JSON-LD <script> block — escape them like any other
  // text going into HTML, so a stray quote can never break the page.
  // The legal-name/email/address lines are hidden by the pages
  // themselves (data-requires) when the value is empty.
  return html
    .replaceAll('{{BRAND_NAME}}', esc(brand.name))
    .replaceAll('{{BRAND_TAGLINE}}', esc(brand.tagline))
    .replaceAll('{{LEGAL_NAME}}', esc(brand.legalName || brand.name))
    .replaceAll('{{SUPPORT_EMAIL}}', esc(supportEmail))
    .replaceAll('{{BUSINESS_ADDRESS}}', esc(address))
    .replaceAll('{{PREMIUM_MONTHLY_RUPEES}}', esc(String(monthlyRupees)))
    .replaceAll('{{PREMIUM_YEARLY_RUPEES}}', esc(String(yearlyRupees)))
    .replaceAll('{{PREMIUM_MONTHLY_PRICE}}', esc(`₹${monthlyRupees}`))
    .replaceAll('{{PREMIUM_YEARLY_PRICE}}', esc(`₹${yearlyRupees}`));
}

// --- Server-side i18n rendering -----------------------------------------
// The browser loader (public/js/i18n.js) fills data-i18n elements
// after load — too late for a search crawler, which reads the raw
// HTML. So the server fills the same elements from the same JSON
// files before sending the page. A string that still has an
// unresolved {placeholder} (e.g. {monthly}, which needs the settings
// table) is skipped, exactly as the browser loader skips it, so the
// page keeps its English fallback text instead of a raw placeholder.
// Elements whose content has child tags (e.g. "or <span>choose
// files</span>") are left for the browser loader — their English
// fallback text is one word, and the loader fills them on arrival.
export function applyServerI18n(html, lang) {
  const unresolved = (value) => typeof value === 'string' && /\{\w+\}/.test(value);
  const textOf = (key) => {
    const value = tFor(lang, key);
    return value && !unresolved(value) ? esc(value) : null;
  };
  // data-i18n="key" on an element whose content is plain text.
  html = html.replace(
    /<([a-zA-Z][a-zA-Z0-9]*)((?:[^>"']|"[^"]*"|'[^']*')*?)\sdata-i18n="([^"]+)"((?:[^>"']|"[^"]*"|'[^']*')*)>([^<]*)<\/\1>/g,
    (match, tag, before, key, after, inner) => {
      const value = textOf(key);
      if (value === null) return match;
      return `<${tag}${before} data-i18n="${key}"${after}>${value}</${tag}>`;
    },
  );
  // data-i18n-title="key": the loader sets textContent from it.
  html = html.replace(
    /<([a-zA-Z][a-zA-Z0-9]*)((?:[^>"']|"[^"]*"|'[^']*')*?)\sdata-i18n-title="([^"]+)"((?:[^>"']|"[^"]*"|'[^']*')*)>([^<]*)<\/\1>/g,
    (match, tag, before, key, after, inner) => {
      const value = textOf(key);
      if (value === null) return match;
      return `<${tag}${before} data-i18n-title="${key}"${after}>${value}</${tag}>`;
    },
  );
  // data-i18n-html="key": the string itself contains a link.
  html = html.replace(
    /<([a-zA-Z][a-zA-Z0-9]*)((?:[^>"']|"[^"]*"|'[^']*')*?)\sdata-i18n-html="([^"]+)"((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/\1>/g,
    (match, tag, before, key, after) => {
      const raw = tFor(lang, key);
      if (!raw || unresolved(raw)) return match;
      return `<${tag}${before} data-i18n-html="${key}"${after}>${raw}</${tag}>`;
    },
  );
  // data-i18n-list="k1,k2,k3" on an <ol>: one <li> per key, in order.
  html = html.replace(
    /<ol((?:[^>"']|"[^"]*"|'[^']*')*?)\sdata-i18n-list="([^"]+)"((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/ol>/g,
    (match, before, keysAttr, after, inner) => {
      const keys = keysAttr.split(',').map((s) => s.trim());
      const values = keys.map((key) => textOf(key));
      if (values.some((v) => v === null)) return match;
      let i = 0;
      const filled = inner.replace(/<li>([^<]*)<\/li>/g, () => `<li>${values[i++]}</li>`);
      return `<ol${before} data-i18n-list="${keysAttr}"${after}>${filled}</ol>`;
    },
  );
  // data-i18n-attr="attr:key,attr:key": translated attributes.
  html = html.replace(
    /<([a-zA-Z][a-zA-Z0-9]*)((?:[^>"']|"[^"]*"|'[^']*')*?)\sdata-i18n-attr="([^"]+)"((?:[^>"']|"[^"]*"|'[^']*')*)>/g,
    (match, tag, before, pairsAttr, after) => {
      let tagHtml = `<${tag}${before} data-i18n-attr="${pairsAttr}"${after}>`;
      for (const pair of pairsAttr.split(',')) {
        const [attr, key] = pair.split(':').map((s) => s.trim());
        if (!attr || !key) continue;
        const value = textOf(key);
        if (value === null) continue;
        const attrRe = new RegExp(`(${attr})="[^"]*"`);
        tagHtml = attrRe.test(tagHtml)
          ? tagHtml.replace(attrRe, `$1="${value}"`)
          : tagHtml.replace('>', ` ${attr}="${value}">`);
      }
      return tagHtml;
    },
  );
  return html;
}

// --- hreflang -------------------------------------------------------------
// Language is a UI preference, not separate URLs — so there are no
// /hi/merge-pdf style addresses to point hreflang at. What does
// exist is ?lang=xx, which the server honours (see
// detectServerLanguage) and which renders that language server-side.
// Every hreflang href therefore points at the same canonical URL
// with ?lang=<code>, and the canonical itself stays the clean URL —
// so the language variants never split ranking signals across
// duplicate pages. x-default is the clean URL (English by default).
// A crawler that follows the Hindi hreflang gets Hindi in the raw
// HTML, which is the whole point: Hindi queries can surface the
// Hindi rendering.
export function hreflangLinks(canonical) {
  const codes = supportedLanguages().map((entry) => entry.code);
  // A canonical that already carries a query string (the category
  // pages, /tools/convert.html?cat=...) takes &lang=, not a second ?.
  const sep = canonical.includes('?') ? '&' : '?';
  const links = codes.map(
    (code) =>
      `  <link rel="alternate" hreflang="${code}" href="${esc(`${canonical}${sep}lang=${code}`)}">`,
  );
  links.unshift(`  <link rel="alternate" hreflang="x-default" href="${esc(canonical)}">`);
  return links.join('\n');
}

export function addHreflang(html, canonical) {
  if (html.includes('hreflang=')) return html;
  return html.replace('</head>', `${hreflangLinks(canonical)}\n</head>`);
}

// --- Rich content sections + structured data ----------------------------
// The section the server injects on tool pages and top pair pages.
// Every string is a data-i18n reference into the i18n JSON files
// (English fallback text inside, so the page is complete even before
// the browser loader runs); applyServerI18n then fills the visitor's
// language into the raw HTML. Related-link labels reuse the existing
// page.*.title keys when given, or a plain format name.
// A readable label for a deep URL, for the rare related link that
// has no label of its own. Never a raw slug: "/word-to-pdf" reads
// "Word to PDF", "/mp3-to-txt" reads "MP3 to Text". Acronyms stay
// upper-case; "to" stays lower-case; anything else is capitalised.
const ACRONYMS = new Set([
  'pdf', 'jpg', 'png', 'mp3', 'mp4', 'txt', 'docx', 'doc', 'ppt', 'pptx',
  'ocr', 'zip', 'gif', 'csv', 'html', 'svg', 'ai', 'psd', 'wav', 'mkv',
  'avi', 'mov', 'wmv', 'webm', 'aac', 'flac', 'ogg', 'm4a', 'ttf', 'otf',
  'woff', 'woff2', 'kml', 'kmz', 'gpx', 'obj', 'stl', 'srt', 'vtt', 'ass',
  'eml', 'md', 'rtf', 'odt', 'epub', 'xls', 'xlsx', 'json', 'xml', 'sql',
  'bmp', 'tiff', 'webp', 'heic', 'tar', 'gz', '7z', 'rar',
]);
export function slugLabel(href) {
  return String(href)
    .replace(/^\//, '')
    .split('-')
    .map((part) => {
      if (part === 'to') return 'to';
      if (ACRONYMS.has(part)) return part.toUpperCase();
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join(' ');
}

function seoSectionHtml(prefix, related, lang) {
  const en = loadStrings('en');
  const text = (key) => esc(tFor(lang, key) || en[key] || '');
  const links = (related || [])
    .map(([href, labelKey, plainLabel]) => {
      const label = labelKey ? text(labelKey) : esc(plainLabel || slugLabel(href));
      const attr = labelKey ? ` data-i18n="${labelKey}"` : '';
      return `      <li><a href="${esc(href)}"${attr}>${label}</a></li>`;
    })
    .join('\n');
  const faqs = [1, 2, 3]
    .map(
      (n) =>
        `      <h3 data-i18n="seo.${prefix}.faq${n}q">${esc(en[`seo.${prefix}.faq${n}q`] || '')}</h3>\n` +
        `      <p data-i18n="seo.${prefix}.faq${n}a">${esc(en[`seo.${prefix}.faq${n}a`] || '')}</p>`,
    )
    .join('\n');
  return (
    `    <section class="seo-content">\n` +
    `      <h2 data-i18n="seo.usesTitle">${text('seo.usesTitle')}</h2>\n` +
    `      <p data-i18n="seo.${prefix}.uses">${esc(en[`seo.${prefix}.uses`] || '')}</p>\n` +
    `      <h2 data-i18n="seo.faqTitle">${text('seo.faqTitle')}</h2>\n` +
    `      <div class="faq">\n${faqs}\n      </div>\n` +
    `      <nav class="related" aria-label="Related tools">\n` +
    `      <h2 data-i18n="seo.relatedTitle">${text('seo.relatedTitle')}</h2>\n` +
    `      <ul>\n${links}\n      </ul>\n      </nav>\n` +
    `    </section>`
  );
}

function relatedOnlyHtml(related, lang) {
  const text = (key) => esc(tFor(lang, key) || loadStrings('en')[key] || '');
  const links = (related || [])
    .map(([href, plainLabel]) => `      <li><a href="${esc(href)}">${esc(plainLabel || slugLabel(href))}</a></li>`)
    .join('\n');
  return (
    `    <section class="seo-content">\n` +
    `      <nav class="related" aria-label="Related tools">\n` +
    `      <h2 data-i18n="seo.relatedTitle">${text('seo.relatedTitle')}</h2>\n` +
    `      <ul>\n${links}\n      </ul>\n      </nav>\n` +
    `    </section>`
  );
}

function jsonLdScript(obj) {
  return `  <script type="application/ld+json">${JSON.stringify(obj)}</script>`;
}

function faqJsonLd(prefix, lang) {
  const questions = [1, 2, 3].map((n) => ({
    '@type': 'Question',
    name: tFor(lang, `seo.${prefix}.faq${n}q`),
    acceptedAnswer: { '@type': 'Answer', text: tFor(lang, `seo.${prefix}.faq${n}a`) },
  }));
  return { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: questions };
}

function howToJsonLd(stepKeys, lang) {
  const steps = stepKeys
    .map((key, i) => ({ '@type': 'HowToStep', position: i + 1, text: tFor(lang, key) }))
    .filter((step) => step.text);
  if (!steps.length) return null;
  return { '@context': 'https://schema.org', '@type': 'HowTo', step: steps };
}

// Pair-specific HowTo steps (SEO pass, 29 Nov 2026): the ~240 pair
// pages used to share the same three generic steps ("Add your
// file. / Choose the format you want. / Click the button ...") in
// the visible <ol> and in the HowTo JSON-LD. These are built from
// the pair's own from/to names instead, so each pair page says what
// its own conversion does. The same three strings go into the
// visible <ol> and the JSON-LD — they must match string for string,
// so servePairPage builds them once here and uses them for both.
// English for every language except Hindi, which gets the same
// three steps in Hindi (other languages keep the English fallback,
// the same rule as the rest of the seo.* strings).
export function pairSteps(page, lang) {
  const fromName = EXT_NAME[page.from] || String(page.from || '').toUpperCase();
  const toName = EXT_NAME[page.to] || String(page.to || '').toUpperCase();
  const toExt = String(page.to || '').toUpperCase();
  if (lang === 'hi') {
    const fromHi = HI_FORMAT_NAME[page.from] || fromName;
    const toHi = HI_FORMAT_NAME[page.to] || toName;
    if (page.mode === 'create') {
      const label = ARCHIVE_CREATE.find((a) => a.path === page.path)?.label || toName;
      return [
        'पैक करने वाली फ़ाइलें जोड़ें।',
        `${label} को आर्काइव फॉर्मैट के रूप में चुनें।`,
        `Create पर क्लिक करें — ${label} आर्काइव सीधे डाउनलोड हो जाएगा।`,
      ];
    }
    if (page.mode === 'speech') {
      return [
        `अपनी ${fromHi} ऑडियो या वीडियो फ़ाइल जोड़ें।`,
        `${toHi} को ट्रांसक्रिप्ट फॉर्मैट के रूप में चुनें।`,
        'Convert पर क्लिक करें — ट्रांसक्रिप्ट सीधे डाउनलोड हो जाएगी।',
      ];
    }
    return [
      `अपनी ${fromHi} फ़ाइल जोड़ें।`,
      `${toHi} को आउटपुट फॉर्मैट के रूप में चुनें।`,
      `Convert पर क्लिक करें — ${toHi} फ़ाइल सीधे डाउनलोड हो जाएगी।`,
    ];
  }
  if (page.mode === 'create') {
    const label = ARCHIVE_CREATE.find((a) => a.path === page.path)?.label || toName;
    return [
      'Add the files you want to pack.',
      `Choose ${label} as the archive format.`,
      `Click Create — the ${label} archive downloads straight to you.`,
    ];
  }
  if (page.mode === 'speech') {
    return [
      `Add your ${fromName} audio or video file.`,
      `Choose ${toExt} as the transcript format.`,
      'Click Convert — the transcript downloads straight to you.',
    ];
  }
  return [
    `Add your ${fromName} file.`,
    `Choose ${toExt} as the output format.`,
    `Click Convert — the ${toName} file downloads straight to you.`,
  ];
}

function howToJsonLdFromSteps(steps) {
  if (!steps || !steps.length) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    step: steps.map((text, i) => ({ '@type': 'HowToStep', position: i + 1, text })),
  };
}

function breadcrumbJsonLd(canonical, pageTitle, lang) {
  const home = tFor(lang, 'nav.home') || 'Home';
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: home, item: `${siteUrl()}/` },
      { '@type': 'ListItem', position: 2, name: pageTitle, item: canonical },
    ],
  };
}

function jsonLd({ name, description, url }) {
  const brand = readBrand();
  return {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name,
    description,
    url,
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'Web',
    // The tools themselves are free; Premium is a separate paid
    // upgrade and is not what this offer describes.
    offers: {
      '@type': 'Offer',
      name: 'Free tools',
      price: '0',
      priceCurrency: 'INR',
    },
    provider: { '@type': 'Organization', name: brand.legalName || brand.name },
  };
}

function seoHead({ title, description, canonical }) {
  return (
    `<link rel="canonical" href="${canonical}">\n` +
    `  <meta property="og:title" content="${esc(title)}">\n` +
    `  <meta property="og:description" content="${esc(description)}">\n` +
    `  <meta property="og:type" content="website">\n` +
    `  <meta property="og:url" content="${canonical}">\n` +
    `  <meta property="og:image" content="${siteUrl()}/og.png">\n` +
    `  <meta name="twitter:card" content="summary_large_image">\n` +
    `  <script type="application/ld+json">${JSON.stringify(
      jsonLd({ name: title, description, url: canonical }),
    )}</script>`
  );
}

// One distinct description per converter family, so the ~240 pair
// pages do not all share the same templated sentence. Each one says
// what that family actually does.
const FAMILY_BLURBS = {
  'convert-documents':
    'Word, PowerPoint, text, HTML, Markdown and email files between PDF, Word, PowerPoint, text, HTML and EPUB',
  'convert-spreadsheets':
    'Excel and CSV files to PDF and back, and JSON, XML and SQL tables to CSV or Excel',
  'convert-images':
    'photos and pictures between JPG, PNG, WebP, TIFF, BMP and GIF, plus HEIC photos in',
  'convert-media':
    'video between MP4, MKV, AVI, MOV, WMV and WebM, audio between MP3, WAV, AAC, FLAC, OGG and M4A, and video to MP3 or GIF',
  'convert-archives':
    'files packed into ZIP, 7Z, TAR or TAR.GZ, and archives opened or converted between formats',
  'convert-design':
    'Photoshop files, SVG graphics and PDF-based Illustrator files to PNG, JPG or PDF',
  'convert-maps':
    'map files between KML, KMZ and GPX or to CSV, and OBJ 3D models to STL',
  'convert-subtitles':
    'subtitles between SRT, VTT and ASS, or out to plain text or Word',
  'convert-fonts': 'fonts between TTF, OTF, WOFF and WOFF2',
  'speech-to-text': 'spoken audio or video turned into a written transcript',
};

// One distinct title/meta/H1 per converter family, for the
// category page (/tools/convert.html?cat=<family>). The ten family
// views used to share the file's single generic title — ten copies
// of the same page, as far as a search engine is concerned. The
// description is the family's own, from routes-convert.js.
export function categorySeo(cat) {
  const family = CONVERTER_FAMILIES.find((entry) => entry.slug === cat);
  if (!family) return null;
  const brand = readBrand().name;
  return {
    title: `${family.name} — Free Online | ${brand}`,
    meta: `${family.description} Convert online for free with ${brand} — no sign-up needed.`,
    h1: family.name,
    description: family.description,
  };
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
      const blurb = FAMILY_BLURBS[family.slug] || 'files between formats';
      const description = isSpeech
        ? `Turn ${EXT_NAME[pair.from] || pair.from} audio or video into a written transcript (.txt) online for free with {{BRAND_NAME}} — upload your file and download the result.`
        : `Convert ${EXT_NAME[pair.from] || pair.from} to ${EXT_NAME[pair.to] || pair.to} (.${pair.to}) online for free with {{BRAND_NAME}} — ${blurb}. No sign-up needed.`;
      const page = {
        path: urlPath,
        shortTaken: taken.has(urlPath),
        cat: family.slug,
        from: pair.from,
        to: pair.to,
        mode: isSpeech ? 'speech' : 'convert',
        format: isSpeech ? pair.to : '',
        // The /convert/pdf-to-word pair page used to share its
        // <title> word for word with the /pdf-to-word tool page
        // ("PDF to Word Converter — Free Online | YourTool") — two
        // different pages, one title. The pair page gets its own
        // title; the H1 stays "PDF to Word Converter" so the page
        // still reads as the same task. The " — Free Online |
        // YourTool" tail is appended in servePairPage, so the title
        // here carries no "Online" of its own — an earlier version
        // had it twice ("... (DOCX) Online — Free Online | ...").
        title:
          pair.from === 'pdf' && pair.to === 'docx'
            ? 'Convert PDF to Word (DOCX)'
            : title,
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

// The localised <title> / meta / H1 for a pair page. English keeps
// the existing values. Hindi uses the hand-written seo.pair.*
// title/meta for the 6 top pairs, and the generic Hindi template
// (hindiPairTitle / hindiPairMeta) for the rest — so every pair page
// still gets a real Hindi title server-side. Other languages use the
// English values (the seo.* fallback in their i18n file).
function localisedPairText(page, lang) {
  if (lang === 'en') {
    return { title: page.title, meta: page.description, h1: page.h1 };
  }
  const pairSeo = PAIR_SEO[page.path];
  if (pairSeo) {
    const title = tFor(lang, `seo.${pairSeo.prefix}.title`) || page.title;
    const meta = tFor(lang, `seo.${pairSeo.prefix}.meta`) || page.description;
    // The H1 is the title up to the first " — " (the rest is the
    // "Free Online | YourTool" tail, which belongs in <title> only).
    const h1 = title.split(' — ')[0];
    return { title, meta, h1 };
  }
  if (page.mode === 'create') {
    const label = ARCHIVE_CREATE.find((a) => a.path === page.path)?.label || page.to.toUpperCase();
    if (lang === 'hi') {
      return {
        title: `Files को ${label} बनाएँ — कई फाइलों को ${label} में पैक करें मुफ्त ऑनलाइन | YourTool`,
        meta: `Files ko ${label} kaise banaye — 100 फाइलों तक, कुल 100 MB, मुफ्त ऑनलाइन ${label} में पैक करें। बिना साइन-अप।`,
        h1: `Files को ${label} बनाएँ`,
      };
    }
    return { title: page.title, meta: page.description, h1: page.h1 };
  }
  if (lang === 'hi') {
    const title = hindiPairTitle(page.from, page.to);
    return { title, meta: hindiPairMeta(page.from, page.to), h1: title.replace(/ — मुफ्त ऑनलाइन \| YourTool$/, '') };
  }
  return { title: page.title, meta: page.description, h1: page.h1 };
}

// Serves the converter category page with this task's SEO baked in
// and the pair embedded as data attributes, so the page script can
// pre-select it before any file is picked. canonicalPath is the URL
// the page was opened at — the short pair URL, or its /convert/
// alias when a tool page owns the short one.
//
// The data-deep-title/desc attributes carry the LOCALISED title and
// description: public/js/tools/convert.js overwrites the H1 and lede
// from them on load, so leaving them in English would flip a Hindi
// server-rendered H1 back to English the moment the script runs.
function servePairPage(res, page, canonicalPath, db, req, pairPaths) {
  const file = path.join(publicDir, 'tools/convert.html');
  let html = fs.readFileSync(file, 'utf8');
  const canonical = `${siteUrl()}${canonicalPath}`;
  const lang = detectServerLanguage(req);
  const loc = localisedPairText(page, lang);
  // The static file's title/meta are the generic converter ones;
  // replace them with this pair's (localised) title and description.
  // For English the values are the same as before this phase.
  const fullTitle = lang === 'en' ? `${page.title} — Free Online | {{BRAND_NAME}}` : loc.title;
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${esc(fullTitle)}</title>`);
  html = html.replace(
    /<meta name="description" content="[^"]*">/,
    `<meta name="description" content="${esc(loc.meta)}">`,
  );
  const headExtras = [
    seoHead({ title: fullTitle, description: loc.meta, canonical }),
    hreflangLinks(canonical),
  ];
  const pairSeo = PAIR_SEO[canonicalPath] || PAIR_SEO[page.path];
  if (pairSeo) {
    headExtras.push(jsonLdScript(faqJsonLd(pairSeo.prefix, lang)));
  }
  // Pair-specific steps (see pairSteps): the visible <ol> and this
  // HowTo block carry the same three strings.
  const steps = pairSteps(page, lang);
  const howTo = howToJsonLdFromSteps(steps);
  if (howTo) headExtras.push(jsonLdScript(howTo));
  headExtras.push(jsonLdScript(breadcrumbJsonLd(canonical, loc.h1, lang)));
  html = html.replace('</head>', `${headExtras.join('\n  ')}\n</head>`);
  html = html.replace(
    '<h1 id="family-name">File Converter</h1>',
    `<h1 id="family-name">${esc(loc.h1)}</h1>`,
  );
  html = html.replace(
    /<p class="lede" id="family-desc">[^<]*<\/p>/,
    `<p class="lede" id="family-desc">${esc(loc.meta)}</p>`,
  );
  const data =
    ` data-deep-cat="${page.cat}"` +
    ` data-deep-from="${page.from}"` +
    ` data-deep-to="${page.to}"` +
    ` data-deep-mode="${page.mode}"` +
    ` data-deep-format="${page.format}"` +
    ` data-deep-title="${esc(loc.h1)}"` +
    ` data-deep-desc="${esc(loc.meta)}"`;
  html = html.replace('<body>', `<body${data}>`);
  // Rich content: full uses + FAQs for the top pairs; related links
  // only for the rest (templated FAQs would be duplicate content).
  let section = '';
  if (pairSeo) {
    const related = pairSeo.related.map(([href, label]) => [href, null, label]);
    section = seoSectionHtml(pairSeo.prefix, related, lang);
  } else {
    const related = [];
    const reverse = deepUrlFor(page.to, page.from);
    if (pairPaths.has(reverse) && reverse !== page.path) {
      related.push([reverse, `${pairLabel(page.to, page.from)}`]);
    }
    for (const [href, label] of [
      ['/pdf-to-word', 'PDF to Word'],
      ['/word-to-pdf', 'Word to PDF'],
      ['/merge-pdf', 'Merge PDF'],
    ]) {
      if (href !== page.path && !related.some(([h]) => h === href)) related.push([href, label]);
    }
    // The PDF→Word pair is the site's most-searched conversion and
    // its canonical is the tool page, so its related links carry
    // the tools a visitor is most likely to need next.
    if (page.from === 'pdf' && page.to === 'docx') {
      for (const [href, label] of [
        ['/compress-pdf', 'Compress PDF'],
        ['/ocr', 'OCR — Image to Text'],
        ['/pdf-to-txt', 'PDF to Text'],
      ]) {
        if (!related.some(([h]) => h === href)) related.push([href, label]);
      }
    }
    section = relatedOnlyHtml(related, lang);
  }
  if (section) html = html.replace('</main>', `${section}\n  </main>`);
  html = injectAdvertiseFooterLink(html, db);
  html = applyServerI18n(html, lang);
  // The visible HowTo <ol> gets the same pair-specific steps as the
  // JSON-LD block above. The data-i18n-list attribute is dropped
  // with it, so the browser loader does not overwrite the steps
  // with the generic conv.step1-3 strings on arrival. This runs
  // after applyServerI18n, which would otherwise fill the <ol>
  // with those generic steps.
  html = html.replace(
    /<ol data-i18n-list="conv\.step1,conv\.step2,conv\.step3">[\s\S]*?<\/ol>/,
    `<ol>\n        <li>${esc(steps[0])}</li>\n        <li>${esc(steps[1])}</li>\n        <li>${esc(steps[2])}</li>\n      </ol>`,
  );
  res.type('html');
  res.setHeader('Vary', 'Accept-Language, Cookie');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.send(localiseHtml(applyBrand(html, db), req));
}

function serveToolPage(res, relFile, slug, db, req) {
  let html = fs.readFileSync(path.join(publicDir, relFile), 'utf8');
  const meta = TOOL_SEO[slug];
  const lang = detectServerLanguage(req);
  const canonical = `${siteUrl()}/${slug}`;
  // Single source of truth for the description (SEO pass, 29 Nov
  // 2026): the i18n seo.<prefix>.meta string, for the served
  // language, is injected as the page's meta description, its
  // og:description AND the WebApplication description in the
  // static JSON-LD block — overriding whatever the static file
  // says, so the three can never drift apart again. The static
  // files are kept in step too (defence in depth), but this
  // injection is what a crawler actually sees.
  if (meta) {
    const description = tFor(lang, `seo.${meta.prefix}.meta`);
    if (description) {
      html = html.replace(
        /(<meta name="description" content=")[^"]*(")/,
        `$1${esc(description)}$2`,
      );
      html = html.replace(
        /(<meta property="og:description" content=")[^"]*(")/,
        `$1${esc(description)}$2`,
      );
      html = html.replace(
        /(<script type="application\/ld\+json">\{[^<]*?"description":")[^"]*(",)/,
        `$1${esc(description)}$2`,
      );
    }
  }
  // Localised <title> / OG title for non-English renders. English
  // keeps the static values already in the file (seo.*.title in
  // English matches them). The static JSON-LD block's name is
  // swapped too, so the Hindi page does not claim an English name
  // in its structured data.
  if (lang !== 'en' && meta) {
    const title = tFor(lang, `seo.${meta.prefix}.title`);
    if (title) {
      html = html.replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`);
      html = html.replace(
        /(<meta property="og:title" content=")[^"]*(")/,
        `$1${esc(title)}$2`,
      );
    }
    html = html.replace(
      /(<script type="application\/ld\+json">\{[^<]*?"name":")[^"]*(",)/,
      `$1${esc(title || '')}$2`,
    );
  }
  if (meta) {
    const headExtras = [hreflangLinks(canonical)];
    headExtras.push(jsonLdScript(faqJsonLd(meta.prefix, lang)));
    const stepKeys = ['page', 'page', 'page'].map((_, i) => `page.${meta.prefix}.step${i + 1}`);
    const howTo = howToJsonLd(stepKeys, lang);
    if (howTo) headExtras.push(jsonLdScript(howTo));
    const h1 = tFor(lang, `page.${meta.prefix}.title`) || meta.prefix;
    headExtras.push(jsonLdScript(breadcrumbJsonLd(canonical, h1, lang)));
    html = html.replace('</head>', `${headExtras.join('\n  ')}\n</head>`);
    const related = meta.related.map(([href, labelKey, plainLabel]) => [href, labelKey, plainLabel || null]);
    html = html.replace('</main>', `${seoSectionHtml(meta.prefix, related, lang)}\n  </main>`);
  } else {
    html = addHreflang(html, canonical);
  }
  html = injectAdvertiseFooterLink(html, db);
  html = applyServerI18n(html, lang);
  res.type('html');
  res.setHeader('Vary', 'Accept-Language, Cookie');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.send(localiseHtml(applyBrand(html, db), req));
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
    '/refund.html',
    '/contact.html',
    '/advertise',
    '/signup.html',
    '/login.html',
    '/forgot.html',
    '/reset.html',
    '/account.html',
  ]) {
    urls.add(page);
  }
  for (const [slug] of Object.values(TOOL_PRETTY)) {
    urls.add(`/${slug}`);
  }
  for (const page of buildPairPages()) {
    // A pair whose short URL is a tool page lives only under /convert/.
    // Except PDF→Word: its canonical is the /pdf-to-word tool page
    // itself, so the pair is not a separate sitemap entry at all.
    if (page.from === 'pdf' && page.to === 'docx') continue;
    urls.add(page.shortTaken ? `/convert${page.path}` : page.path);
  }
  for (const { path: urlPath } of ARCHIVE_CREATE) {
    urls.add(urlPath);
  }
  // The ten converter category pages are real pages with their own
  // title/meta/H1 per family (see categorySeo), so they belong in
  // the sitemap — one entry each, with the family in the query.
  for (const family of CONVERTER_FAMILIES) {
    urls.add(`/tools/convert.html?cat=${family.slug}`);
  }
  return [...urls];
}

// --- Category pages (server-rendered extras) --------------------------
// The category page (/tools/convert.html?cat=<family>) is served by
// the HTML middleware in server/server.js, which already injects its
// canonical + hreflang. These two helpers give it the rest of what
// a real page needs, so the middleware stays thin:
//
//   categoryHeadExtras(canonical, catSlug, lang) — og:url + og:title
//     + og:description + WebApplication + BreadcrumbList JSON-LD.
//   categoryPairsHtml(catSlug) — the family's pair links as a
//     server-rendered <ul>, grouped by input format exactly as the
//     browser renders them (see renderPairsList in
//     public/js/tools/convert.js). A crawler that never runs
//     JavaScript still sees the outbound links; the browser script
//     re-renders the same list on load, so nothing is shown twice.
export function categoryHeadExtras(canonical, catSlug, lang) {
  const seo = categorySeo(catSlug);
  if (!seo) return '';
  const webApp = jsonLd({ name: seo.title, description: seo.meta, url: canonical });
  const crumbs = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: tFor(lang, 'nav.home') || 'Home', item: `${siteUrl()}/` },
      { '@type': 'ListItem', position: 2, name: 'File Converter', item: `${siteUrl()}/convert.html` },
      { '@type': 'ListItem', position: 3, name: seo.h1, item: canonical },
    ],
  };
  return (
    `  <meta property="og:title" content="${esc(seo.title)}">\n` +
    `  <meta property="og:description" content="${esc(seo.meta)}">\n` +
    `  <meta property="og:type" content="website">\n` +
    `  <meta property="og:url" content="${esc(canonical)}">\n` +
    `  <meta property="og:image" content="${siteUrl()}/og.png">\n` +
    `  <meta name="twitter:card" content="summary_large_image">\n` +
    jsonLdScript(webApp) +
    '\n' +
    jsonLdScript(crumbs)
  );
}

export function categoryPairsHtml(catSlug) {
  const family = CONVERTER_FAMILIES.find((entry) => entry.slug === catSlug);
  if (!family) return '';
  const byFrom = new Map();
  for (const pair of family.pairs) {
    if (!byFrom.has(pair.from)) byFrom.set(pair.from, []);
    byFrom.get(pair.from).push(pair);
  }
  const items = [];
  for (const [from, pairs] of byFrom) {
    const links = pairs
      .map((pair) => `<a href="${esc(deepUrlFor(pair.from, pair.to))}">.${esc(pair.to)}</a>`)
      .join(', ');
    items.push(`      <li>.${esc(from)} → ${links}</li>`);
  }
  if (family.modes.includes('create')) {
    items.push(
      '      <li>Any files → <a href="/files-to-zip">.zip, .7z, .tar, .tar.gz</a> — pack several files into one archive</li>',
    );
  }
  if (family.modes.includes('extract')) {
    items.push(
      '      <li>.zip, .7z, .tar, .tar.gz, .rar → extracted files (as a .zip)</li>',
    );
  }
  if (family.modes.includes('speech')) {
    items.push(
      '      <li>Audio or video → transcript (.txt or Word)</li>',
    );
  }
  return `    <ul id="pairs-ul">\n${items.join('\n')}\n    </ul>`;
}

// --- Localised title/meta for the plain static pages -------------------
// The body of /, /privacy.html, /about.html, /contact.html,
// /terms.html and /refund.html is already server-translated, but
// their <title> and meta description stayed English for every
// language. These keys (seo.<page>.title / seo.<page>.meta in the
// i18n files, English + Hindi) give the HTML middleware in
// server/server.js a localised title/meta to serve. Any other
// language falls back to English, the documented fallback.
const STATIC_PAGE_SEO = {
  '/': 'home',
  '/privacy.html': 'privacy',
  '/about.html': 'about',
  '/contact.html': 'contact',
  '/terms.html': 'terms',
  '/refund.html': 'refund',
  // The Advertise page has two addresses — the pretty /advertise
  // and the /advertise.html file — but one canonical, so both keys
  // map to the same seo.advertise.* strings.
  '/advertise.html': 'advertise',
  '/advertise': 'advertise',
};

export function localisedStaticPageSeo(page, lang) {
  const prefix = STATIC_PAGE_SEO[page];
  if (!prefix) return null;
  const title = tFor(lang, `seo.${prefix}.title`);
  const meta = tFor(lang, `seo.${prefix}.meta`);
  if (!title && !meta) return null;
  // Escaped here: the middleware drops these straight into <title>
  // and a meta content attribute.
  return { title: title ? esc(title) : null, meta: meta ? esc(meta) : null };
}

// --- "Advertise With Us" page -------------------------------------------
// Footer link injection: the footer links paragraph is hardcoded in
// every public HTML file (About / Privacy / Terms / Refund /
// Contact), so the "Advertise" link is injected at serve time
// instead of edited into each file. It appears only when the admin
// has switched ads_sales_enabled on — when off, the raw HTML
// carries no trace of it. The anchor is inserted BEFORE
// applyServerI18n runs, so the data-i18n="footer.advertise" text
// fills from the i18n files (until that key ships, the English
// "Advertise" in the file stays — applyServerI18n leaves an
// element alone when its key is missing). The Contact anchor is
// the same string in every page, so one replace covers all of
// them; a page that already carries the link is left alone.
export function injectAdvertiseFooterLink(html, db) {
  if (!db || typeof html !== 'string') return html;
  let enabled = false;
  try {
    enabled = readSettings(db).adsSalesEnabled;
  } catch {
    return html;
  }
  if (!enabled) return html;
  const anchor = '<a href="/contact.html" data-i18n="footer.contact">Contact</a></p>';
  if (!html.includes(anchor) || html.includes('href="/advertise"')) return html;
  return html.replace(
    anchor,
    '<a href="/contact.html" data-i18n="footer.contact">Contact</a>' +
      '<a href="/advertise" data-i18n="footer.advertise">Advertise</a></p>',
  );
}

// WebPage + BreadcrumbList JSON-LD for /advertise, following the
// categoryHeadExtras pattern. The title/meta come from the
// seo.advertise.* i18n keys; until those ship, the English
// fallback keeps the page valid instead of serving empty strings.
export function advertiseHeadExtras(canonical, lang) {
  const title = tFor(lang, 'seo.advertise.title') || 'Advertise With Us';
  const meta = tFor(lang, 'seo.advertise.meta') || '';
  const webPage = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: title,
    description: meta,
    url: canonical,
  };
  const crumbs = breadcrumbJsonLd(canonical, title, lang);
  const og =
    `  <meta property="og:title" content="${esc(title)}">\n` +
    `  <meta property="og:description" content="${esc(meta)}">\n` +
    `  <meta property="og:type" content="website">\n` +
    `  <meta property="og:url" content="${esc(canonical)}">\n` +
    `  <meta property="og:image" content="${siteUrl()}/og.png">\n` +
    `  <meta name="twitter:card" content="summary_large_image">`;
  return `${og}\n${jsonLdScript(webPage)}\n${jsonLdScript(crumbs)}`;
}

// Serve public/advertise.html under the pretty /advertise URL.
// Returns false when the file is not there yet, so the router
// falls through to the 404 instead of crashing on a missing file.
// /advertise.html is served by the static middleware in
// server/server.js, which forces the same canonical — one page,
// one canonical, whichever URL opened it (the pair-page alias
// pattern).
function serveAdvertisePage(res, canonicalPath, db, req) {
  let html;
  try {
    html = fs.readFileSync(path.join(publicDir, 'advertise.html'), 'utf8');
  } catch {
    return false;
  }
  const canonical = `${siteUrl()}${canonicalPath}`;
  const lang = detectServerLanguage(req);
  const seo = localisedStaticPageSeo(canonicalPath, lang);
  // Only override the file's own title/meta when the localised
  // seo.advertise.* strings exist; otherwise the file's title
  // stands (the JSON-LD/OG below carry the English fallback).
  if (seo?.title) {
    html = html.replace(/<title>[^<]*<\/title>/, `<title>${seo.title}</title>`);
  }
  if (seo?.meta) {
    html = html.replace(
      /<meta name="description" content="[^"]*">/,
      `<meta name="description" content="${seo.meta}">`,
    );
  }
  // The head extras carry a full OG set, so drop any the file
  // already has — one set per page, never two.
  html = html.replace(/<meta property="og:(title|description|type|url|image)"[^>]*>\n?/g, '');
  html = html.replace(/<meta name="twitter:card"[^>]*>\n?/g, '');
  const headExtras = [hreflangLinks(canonical), advertiseHeadExtras(canonical, lang)];
  html = html.replace('</head>', `${headExtras.join('\n  ')}\n</head>`);
  const canonicalTag = `<link rel="canonical" href="${canonical}">`;
  html = /<link rel="canonical" href="[^"]+">/.test(html)
    ? html.replace(/<link rel="canonical" href="[^"]+">/, canonicalTag)
    : html.replace('</head>', `${canonicalTag}\n</head>`);
  html = injectAdvertiseFooterLink(html, db);
  html = applyServerI18n(html, lang);
  res.type('html');
  res.setHeader('Vary', 'Accept-Language, Cookie');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.send(localiseHtml(applyBrand(html, db), req));
  return true;
}

export function seoRouter(db = null) {
  const router = Router();
  const pairPages = buildPairPages();
  const archivePages = buildArchivePages();
  const pairPaths = new Set(pairPages.map((p) => p.path));

  // "Advertise With Us": the pretty /advertise URL serves the same
  // public/advertise.html file as /advertise.html, under the one
  // canonical https://gopalesprit6-bit.github.io/yourtool/public/advertise (the pair-page alias
  // pattern). A missing file falls through to the 404.
  router.get('/advertise', (req, res, next) => {
    if (!serveAdvertisePage(res, '/advertise', db, req)) next();
  });

  for (const [slug, relFile] of Object.values(TOOL_PRETTY)) {
    router.get(`/${slug}`, (req, res) => serveToolPage(res, relFile, slug, db, req));
  }
  for (const page of [...pairPages, ...archivePages]) {
    if (!page.shortTaken) {
      router.get(page.path, (req, res) => servePairPage(res, page, page.path, db, req, pairPaths));
    }
    // Same pair under /convert/ — the pattern the user named first.
    // For pairs whose short URL is a tool page, this is the only
    // home and the canonical stays here. For the rest, the short
    // URL is the one true address and the /convert/ copy is just
    // an alias, so it serves the SAME canonical — one pair, one
    // canonical, whichever URL opened it. One exception: PDF→Word,
    // whose canonical is the /pdf-to-word tool page (the pair is
    // the same task as the tool, not a second page for it).
    router.get(`/convert${page.path}`, (req, res) =>
      servePairPage(
        res,
        page,
        page.from === 'pdf' && page.to === 'docx'
          ? '/pdf-to-word'
          : page.shortTaken
            ? `/convert${page.path}`
            : page.path,
        db,
        req,
        pairPaths,
      ),
    );
  }

  // IndexNow key file: https://gopalesprit6-bit.github.io/yourtool/public/<key>.txt must answer
  // with the key itself, plain text, so Bing/Yandex can verify the
  // site owns the key before accepting URL submissions (see
  // scripts/indexnow-submit.mjs).
  router.get(`/${INDEXNOW_KEY}.txt`, (req, res) => {
    res.type('text/plain').send(INDEXNOW_KEY);
  });

  // Branded 404 for unknown /convert/<slug> addresses (e.g.
  // /convert/merge-pdf — merge is a tool, not a pair). Express's
  // bare "Cannot GET ..." page is what a visitor used to see, with
  // a bare <title>Error</title>. This one carries the site header
  // and footer, a "page not found" message and a link home, and a
  // noindex so a wrong address is never indexed. It sits after the
  // pair routes above, so only genuinely unknown /convert/ paths
  // reach it. (JSON 404s for /api/* are separate — untouched.)
  router.get('/convert/:slug', (req, res) => {
    let html;
    try {
      html = fs.readFileSync(path.join(publicDir, '404.html'), 'utf8');
    } catch {
      return res.status(404).send('Page not found');
    }
    res.status(404);
    res.type('html');
    res.setHeader('Vary', 'Accept-Language, Cookie');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(
      localiseHtml(
        applyServerI18n(
          injectAdvertiseFooterLink(applyBrand(html, db), db),
          detectServerLanguage(req),
        ),
        req,
      ),
    );
  });

  router.get('/sitemap.xml', (req, res) => {
    // No <lastmod>: every page would carry today's date, which
    // tells a crawler nothing and makes the file change daily
    // for no reason.
    const body = seoUrls()
      .map((url) => `  <url><loc>${siteUrl()}${esc(url)}</loc></url>`)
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
