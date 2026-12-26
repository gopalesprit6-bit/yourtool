// i18n (22 languages), dark mode wiring and PWA. Starts the real app
// on an ephemeral port with a temporary database — never the real .env
// or the real data/yourtool.db. Exits non-zero if any check fails.
//
//   node tests/test-i18n-pwa.mjs
//
// Legal-body fallback (documented in public/i18n/README.md): the 31 long
// Privacy/Terms body-paragraph keys are shown in English in every language
// except en/hi. Headings, ledes and all other legal text ARE translated.
// The test enforces that those 31 keys equal the English text outside
// en/hi, and that every other key is translated (not equal to English).
import { mkdtemp, rm, readdir, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server/server.js';
import { detectLanguage } from '../public/js/i18n.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const i18nDir = path.join(root, 'public', 'i18n');

const failures = [];
function check(name, actual, expected) {
  const passed = actual === expected;
  console.log(
    `${passed ? 'PASS' : 'FAIL'}  ${name} (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`,
  );
  if (!passed) failures.push(name);
}

// The 31 legal-body keys that intentionally stay in English outside en/hi.
const LEGAL_BODY = new Set([
  'privacy.accountText', 'privacy.adsTitle', 'privacy.adsText1', 'privacy.adsText2', 'privacy.cookiesLi1', 'privacy.cookiesLi2', 'privacy.cookiesLi3',
  'privacy.cookiesLi4', 'privacy.cookiesNote', 'privacy.cookiesText', 'privacy.filesText1',
  'privacy.filesText2', 'privacy.grievanceHtml', 'privacy.keepHtml', 'privacy.keepText1',
  'privacy.paymentsText', 'privacy.rightsHtml', 'privacy.thirdLi1', 'privacy.thirdLi2',
  'privacy.thirdLi3', 'privacy.thirdText', 'privacy.usageText', 'terms.acceptableText',
  'terms.accountsHtml', 'terms.changesText', 'terms.deliveryText', 'terms.lawText',
  'terms.liabilityText', 'terms.passwordsText', 'terms.premiumText', 'terms.usingText',
]);

// Strings that legitimately equal the English text in every language:
// "File Converter" is the feature name, "Premium" the tier name, "₹0" a
// price, and the format-name titles ("PDF to Word", "JPG to PNG", …) are
// format tokens that stay as-is. "UPI ID:" is the payment-system token.
const SAME_OK_ANY = new Set([
  'conv.pageTitle', 'hub.title', 'landing.converterTitle', 'landing.freePrice',
  'account.planPremium', 'landing.premiumTitle', 'terms.premiumTitle',
  'advertise.upiLabel',
  'page.jpgToPdf.title', 'page.pdfToJpg.title', 'page.pdfToWord.title',
  'tool.jpgToPdf.title', 'tool.pdfToJpg.title', 'tool.pdfToWord.title',
  'pop.csvToExcel.title', 'pop.excelToCsv.title', 'pop.filesToZip.title',
  'pop.jpgToPng.title', 'pop.mp3ToWav.title', 'pop.mp4ToGif.title', 'pop.mp4ToMp3.title',
  'pop.pdfToPpt.title', 'pop.pdfToTxt.title', 'pop.pdfToWord.title', 'pop.pngToJpg.title',
  'pop.pngToWebp.title', 'pop.pptToPdf.title', 'pop.pptToWord.title', 'pop.wordToPdf.title',
  'pop.wordToTxt.title',
]);

// Words that are spelled the same in the target language, or are the
// standard loanword that language's own interfaces use (e.g. "Privacy"
// and "Home" in Italian and Dutch UIs, "Email" in Indonesian/Vietnamese,
// "Password" in Italian, "Plan:" in Spanish/Turkish, "Support:" in German).
const SAME_OK_BY_LANG = {
  de: ['footer.supportLine'],
  es: ['account.planLabel'],
  fr: ['contact.title', 'footer.contact', 'opt.fmtBoth', 'opt.pages', 'opt.rotation', 'refund.questionsTitle'],
  id: ['auth.email', 'contact.emailTitle'],
  it: ['auth.password', 'opt.password', 'footer.privacy', 'privacy.title', 'nav.account', 'nav.home'],
  nl: ['contact.title', 'footer.contact', 'footer.privacy', 'privacy.title', 'nav.account', 'nav.home', 'nav.converter', 'terms.accountsTitle', 'conv.transcript', 'footer.supportLine'],
  tr: ['account.planLabel'],
  vi: ['auth.email', 'contact.emailTitle'],
};

const en = JSON.parse(await readFile(path.join(i18nDir, 'en.json'), 'utf8'));
const enKeys = new Set(Object.keys(en.strings));
const langList = JSON.parse(await readFile(path.join(i18nDir, 'languages.json'), 'utf8')).languages;
const supported = langList.map((l) => l.code);

// --- Language list -------------------------------------------------------
check('language list has 22 entries', langList.length, 22);
check('language list codes unique', new Set(supported).size, 22);
for (const code of ['en', 'hi', 'es', 'fr', 'de', 'pt', 'ar', 'ru', 'zh', 'ja', 'bn', 'ta', 'te', 'mr', 'ur', 'id', 'tr', 'it', 'nl', 'ko', 'vi', 'th']) {
  check(`language list has ${code}`, supported.includes(code), true);
}
for (const lang of langList) {
  check(`${lang.code} dir is rtl iff ar/ur`, lang.dir, (lang.code === 'ar' || lang.code === 'ur') ? 'rtl' : 'ltr');
}

// --- Every i18n JSON parses, matches en's keys, meta and placeholders ----
const placeholders = (s) => [...(s.match(/\{[^}]+\}/g) || [])].sort().join(',');
for (const lang of langList) {
  const file = JSON.parse(await readFile(path.join(i18nDir, `${lang.code}.json`), 'utf8'));
  const keys = Object.keys(file.strings);
  check(`${lang.code} key count`, keys.length, enKeys.size);
  const missing = [...enKeys].filter((k) => !(k in file.strings));
  const extra = keys.filter((k) => !enKeys.has(k));
  check(`${lang.code} no missing keys`, missing.length, 0);
  if (missing.length) console.log(`  missing in ${lang.code}:`, missing.slice(0, 5));
  check(`${lang.code} no extra keys`, extra.length, 0);
  check(`${lang.code} meta matches languages.json`, JSON.stringify(file.meta), JSON.stringify(lang));
  const empty = keys.filter((k) => typeof file.strings[k] !== 'string' || !file.strings[k].trim());
  check(`${lang.code} no empty strings`, empty.length, 0);
  const phBad = keys.filter((k) => placeholders(file.strings[k]) !== placeholders(en.strings[k]));
  check(`${lang.code} placeholders match en`, phBad.length, 0);
  if (phBad.length) console.log(`  placeholder mismatch in ${lang.code}:`, phBad.slice(0, 5));
  if (lang.code !== 'en' && lang.code !== 'hi') {
    const legalDiff = [...LEGAL_BODY].filter((k) => file.strings[k] !== en.strings[k]);
    check(`${lang.code} legal-body keys stay English`, legalDiff.length, 0);
    if (legalDiff.length) console.log(`  legal-body differs in ${lang.code}:`, legalDiff.slice(0, 5));
    // Phase 7 SEO prose (seo.* keys): English + Hindi are real
    // translations; the other 20 languages carry the English text
    // as a documented fallback (same reasoning as the legal body —
    // translating SEO prose into 20 languages in one pass would
    // risk garbled text). See public/i18n/README.md.
    const seoDiff = keys.filter(
      (k) => k.startsWith('seo.') && file.strings[k] !== en.strings[k],
    );
    check(`${lang.code} seo keys stay English (fallback)`, seoDiff.length, 0);
    if (seoDiff.length) console.log(`  seo differs in ${lang.code}:`, seoDiff.slice(0, 5));
    // "Advertise With Us" sales-page strings (advertise.* +
    // footer.advertise): English + Hindi are real translations; the
    // other 20 languages carry the English text as a documented
    // fallback (same reasoning as the legal body and seo.* —
    // translating sales copy into 20 languages in one pass would
    // risk garbled text). See public/i18n/README.md. "UPI ID:" is
    // a technical token, not a translation (see SAME_OK_ANY).
    const advertiseDiff = keys.filter(
      (k) =>
        (k.startsWith('advertise.') || k === 'footer.advertise') &&
        k !== 'advertise.upiLabel' &&
        file.strings[k] !== en.strings[k],
    );
    check(`${lang.code} advertise keys stay English (fallback)`, advertiseDiff.length, 0);
    if (advertiseDiff.length) console.log(`  advertise differs in ${lang.code}:`, advertiseDiff.slice(0, 5));
    const untranslated = keys.filter(
      (k) =>
        !LEGAL_BODY.has(k) &&
        !k.startsWith('seo.') &&
        !k.startsWith('advertise.') &&
        k !== 'footer.advertise' &&
        !SAME_OK_ANY.has(k) &&
        !(SAME_OK_BY_LANG[lang.code] || []).includes(k) &&
        file.strings[k] === en.strings[k],
    );
    check(`${lang.code} no untranslated non-legal strings`, untranslated.length, 0);
    if (untranslated.length) console.log(`  untranslated in ${lang.code}:`, untranslated.slice(0, 5));
  }
}
// hi translates the legal body too.
const hi = JSON.parse(await readFile(path.join(i18nDir, 'hi.json'), 'utf8'));
const hiLegalSame = [...LEGAL_BODY].filter((k) => hi.strings[k] === en.strings[k]);
check('hi legal-body keys differ from English', hiLegalSame.length, 0);
// hi translates the SEO prose too — every seo.* key must differ.
const hiSeoSame = Object.keys(en.strings).filter(
  (k) => k.startsWith('seo.') && hi.strings[k] === en.strings[k],
);
check('hi seo keys differ from English', hiSeoSame.length, 0);
if (hiSeoSame.length) console.log('  seo same in hi:', hiSeoSame.slice(0, 5));
// hi translates the advertise strings too — every advertise.* key
// must differ (except the "UPI ID:" token, which stays as-is).
const hiAdvertiseSame = Object.keys(en.strings).filter(
  (k) =>
    (k.startsWith('advertise.') || k === 'footer.advertise') &&
    k !== 'advertise.upiLabel' &&
    hi.strings[k] === en.strings[k],
);
check('hi advertise keys differ from English', hiAdvertiseSame.length, 0);
if (hiAdvertiseSame.length) console.log('  advertise same in hi:', hiAdvertiseSame.slice(0, 5));

// --- detectLanguage (pure, DOM-free) --------------------------------------
check('detect saved wins', detectLanguage(['hi'], 'fr', supported), 'fr');
check('detect browser order', detectLanguage(['xx', 'de', 'fr'], '', supported), 'de');
check('detect region subtag hi-IN', detectLanguage(['hi-IN'], '', supported), 'hi');
check('detect region subtag pt-BR', detectLanguage(['pt-BR'], '', supported), 'pt');

// The converter page renders translated text itself (pairs list,
// mode buttons), and its module runs before site.js finishes
// loading the strings — without waiting, the pairs list briefly
// showed raw keys (conv.anyFiles) and the e2e archive check read
// them (29 Nov 2026, e2e 22/23). i18n.js must export a promise
// that resolves once the English strings are in, and convert.js
// must wait on it before its first render.
const i18nSrc = await readFile(path.join(root, 'public', 'js', 'i18n.js'), 'utf8');
const convertSrc = await readFile(path.join(root, 'public', 'js', 'tools', 'convert.js'), 'utf8');
check('i18n.js exports englishReady', /export const englishReady/.test(i18nSrc), true);
check('initI18n resolves englishReady', /resolveEnglishReady\(\)/.test(i18nSrc), true);
check('convert.js imports englishReady', /import \{[^}]*englishReady[^}]*\} from '\.\.\/i18n\.js'/.test(convertSrc), true);
check(
  'convert.js awaits englishReady before renderPairsList',
  convertSrc.indexOf('englishReady') !== -1 &&
    convertSrc.indexOf('englishReady') < convertSrc.indexOf('renderPairsList(family)'),
  true,
);
check('detect underscore tag zh_CN', detectLanguage(['zh_CN'], '', supported), 'zh');
check('detect unsupported falls back to en', detectLanguage(['xx', 'yy'], '', supported), 'en');
check('detect empty falls back to en', detectLanguage([], '', supported), 'en');
check('detect saved unsupported ignored', detectLanguage(['ta'], 'xx', supported), 'ta');
check('detect rtl ar', detectLanguage(['ar-EG'], '', supported), 'ar');

// --- Live server: manifest, service worker, icons, html lang -------------
const tmp = await mkdtemp(path.join(os.tmpdir(), 'yourtool-i18n-'));
const app = createApp({ dbPath: path.join(tmp, 'test.db'), sessionSecret: 'i18n-test-secret' });
const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const base = `http://127.0.0.1:${server.address().port}`;

async function get(pathname, headers = {}) {
  const res = await fetch(`${base}${pathname}`, { headers });
  return { status: res.status, type: res.headers.get('content-type') || '', body: await res.text() };
}

try {
  // Manifest: valid, all required fields, icons present on disk and served.
  const manifestRes = await get('/manifest.json');
  check('manifest status', manifestRes.status, 200);
  const manifest = JSON.parse(manifestRes.body);
  check('manifest name', manifest.name, 'YourTool — Free PDF Tools');
  check('manifest short_name', manifest.short_name, 'YourTool');
  check('manifest description present', typeof manifest.description === 'string' && manifest.description.length > 0, true);
  check('manifest display', manifest.display, 'standalone');
  check('manifest theme_color', manifest.theme_color, '#0f5257');
  check('manifest background_color present', typeof manifest.background_color === 'string', true);
  check('manifest start_url', manifest.start_url, '/');
  check('manifest scope', manifest.scope, '/');
  const sizes = (manifest.icons || []).map((i) => `${i.sizes} ${i.purpose || 'any'}`);
  check('manifest has 192 icon', sizes.some((s) => s.startsWith('192x192')), true);
  check('manifest has 512 icon', sizes.some((s) => s.startsWith('512x512')), true);
  check('manifest has maskable icon', sizes.some((s) => s.includes('maskable')), true);
  for (const icon of manifest.icons || []) {
    const iconPath = path.join(root, 'public', icon.src.replace(/^\//, ''));
    const iconRes = await get(icon.src);
    check(`icon ${icon.src} served`, iconRes.status, 200);
    check(`icon ${icon.src} is png`, iconRes.type.includes('png'), true);
    void iconPath;
  }

  // Service worker: exists, has a cache name and a fetch handler, and is
  // served with a JS content type. Full offline behaviour needs a browser.
  const sw = await get('/sw.js');
  check('sw status', sw.status, 200);
  check('sw content type', sw.type.includes('javascript'), true);
  check('sw has cache name', /yourtool-v\d+/.test(sw.body), true);
  check('sw has fetch handler', sw.body.includes("addEventListener('fetch'"), true);
  check('sw has install handler', sw.body.includes("addEventListener('install'"), true);
  check('sw never caches api', sw.body.includes('/api/'), true);
  check('sw offline message', sw.body.includes('offline'), true);

  // Server-rendered <html lang> / dir from Accept-Language and cookie.
  const homeDefault = await get('/');
  check('home default lang en', homeDefault.body.includes('<html lang="en"'), true);
  const homeHi = await get('/', { 'Accept-Language': 'hi-IN,hi;q=0.9,en;q=0.8' });
  check('home Accept-Language hi', homeHi.body.includes('<html lang="hi" dir="ltr">'), true);
  const homeAr = await get('/', { 'Accept-Language': 'ar' });
  check('home Accept-Language ar rtl', homeAr.body.includes('<html lang="ar" dir="rtl">'), true);
  const homeXx = await get('/', { 'Accept-Language': 'xx' });
  check('home unsupported language falls back to en', homeXx.body.includes('<html lang="en"'), true);
  const homeCookie = await get('/', { Cookie: 'yourtool_lang=hi', 'Accept-Language': 'ar' });
  check('home cookie wins over Accept-Language', homeCookie.body.includes('<html lang="hi" dir="ltr">'), true);
  const toolHi = await get('/tools/merge.html', { 'Accept-Language': 'ta' });
  check('tool page Accept-Language ta', toolHi.body.includes('<html lang="ta" dir="ltr">'), true);

  // i18n JSON files are served as static assets.
  const hiJson = await get('/i18n/hi.json');
  check('hi.json served', hiJson.status, 200);
  check('hi.json parses', JSON.parse(hiJson.body).strings['nav.home'], 'होम');
  const langsJson = await get('/i18n/languages.json');
  check('languages.json served', langsJson.status, 200);
  check('languages.json has 22', JSON.parse(langsJson.body).languages.length, 22);

  // Every public HTML page wires in the boot script, the manifest and the
  // theme bootstrap, so language, theme and install work everywhere.
  async function walkHtml(dir) {
    const out = [];
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...(await walkHtml(full)));
      else if (entry.name.endsWith('.html')) out.push(full);
    }
    return out;
  }
  const pages = await walkHtml(path.join(root, 'public'));
  check('public html pages found', pages.length >= 29, true);
  for (const page of pages) {
    const html = await readFile(page, 'utf8');
    const rel = path.relative(path.join(root, 'public'), page);
    // Match the real tags, not a bare substring: the inline theme
    // bootstrap mentions /js/site.js in a comment, which used to
    // make this check pass while the script tag itself was missing
    // on 27 of 29 pages (caught by e2e, fixed 29 Nov 2026).
    check(`${rel} loads site.js`, /<script[^>]*src="\/js\/site\.js"/.test(html), true);
    check(`${rel} has manifest link`, /<link[^>]*rel="manifest"[^>]*href="\/manifest\.json"/.test(html), true);
    check(`${rel} has theme bootstrap`, html.includes("localStorage.getItem('yourtool_theme')"), true);
    check(`${rel} has lang attr`, html.includes('<html lang="en"'), true);
  }
} finally {
  await new Promise((resolve) => server.close(resolve));
  app.locals.db.close();
  await rm(tmp, { recursive: true, force: true });
}

if (failures.length) {
  console.log(`\n${failures.length} i18n/PWA check(s) failed: ${failures.join(', ')}`);
  process.exit(1);
}
console.log('\nall i18n/PWA checks passed');
