// AdSense + generic ad-network rendering. AdSense loads nothing
// until two things are true: the admin has switched advertising on,
// and the visitor has accepted the cookie banner. Custom ad code
// (another network's snippet) needs only the visitor's consent.
// That is the same promise the Firebase custom-ad panel keeps (see
// custom-ad.js) — no non-essential third-party request before consent.
//
// How it works, once both are true:
//   - The AdSense loader (pagead2.googlesyndication.com) is fetched
//     exactly once, with the publisher id from GET /api/site.
//   - With Auto ads on, Google places the ads itself and this file
//     does nothing more.
//   - With Auto ads off, each .ad-slot on the page is filled with
//     one <ins class="adsbygoogle"> for the slot id that matches
//     the page (home / tool / convert), then pushed to adsbygoogle.
//     A slot with no slot id stays hidden and empty.
//   - Custom ad code (any other network's snippet, pasted in the
//     admin portal) is injected only with consent: head code into
//     <head>, body code at the end of <body>. Scripts pasted in
//     that code are recreated as real <script> elements, because
//     scripts added with innerHTML never run.
//
// The publisher id and slot ids are public by design — they appear
// in the page source anyway — so /api/site returns them as-is.
// Nothing here runs on admin pages (/admin/*).

import { getCookieChoice } from './common.js';

const ADSENSE_URL = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js';

// A publisher id looks like ca-pub- followed by digits. Anything
// else is treated as "not set" — a half-pasted id must never load
// a script for somebody else's account.
export function isPublisherId(value) {
  return typeof value === 'string' && /^ca-pub-\d+$/.test(value.trim());
}

// A slot id is digits only (that is what the admin form accepts).
// Anything else is treated as "not set".
export function isSlotId(value) {
  return typeof value === 'string' && /^\d+$/.test(value.trim());
}

// Pulls the ad settings out of a GET /api/site answer, with safe
// defaults when the server sends nothing yet (an older database, or
// a failed fetch). Never throws on a missing or misshaped answer.
export function normalizeAdConfig(site) {
  const adsense = site && typeof site === 'object' ? site.adsense || {} : {};
  const custom = site && typeof site === 'object' ? site.customAdCode || {} : {};
  const text = (value) => (typeof value === 'string' ? value.trim() : '');
  const slot = (value) => {
    const cleaned = text(value);
    return isSlotId(cleaned) ? cleaned : '';
  };
  return {
    enabled: adsense.enabled === true,
    publisherId: isPublisherId(adsense.publisherId) ? text(adsense.publisherId) : '',
    autoAds: adsense.autoAds === true,
    slotHome: slot(adsense.slotHome),
    slotTool: slot(adsense.slotTool),
    slotConvert: slot(adsense.slotConvert),
    customHead: text(custom.head),
    customBody: text(custom.body),
  };
}

// Which kind of page this is, for picking a slot id. A page says so
// itself with data-ad-page on its .ad-slot (home / tool / convert);
// without that, the address decides: '/' is home, a converter
// address ('-to-' pretty URLs, /tools/convert) is convert, and
// anything else is a tool page.
export function pageTypeForPath(pathname) {
  const path = String(pathname || '');
  if (path === '/' || path === '/index.html') return 'home';
  if (path.includes('-to-') || path.startsWith('/tools/convert')) return 'convert';
  return 'tool';
}

// The slot id for one page type. When that type has no slot id, the
// tool slot is the fallback — so a site with only one slot id still
// shows an ad everywhere instead of an empty box on some pages.
export function pickSlotId(pageType, config) {
  const slots = {
    home: config.slotHome,
    tool: config.slotTool,
    convert: config.slotConvert,
  };
  return slots[pageType] || slots.tool || '';
}

// GET /api/site, fetched once and shared between the first run and
// the run after the visitor accepts the banner. common.js fetches
// the same endpoint for the brand, but it does not keep the answer
// anywhere this module can reuse, so this is a second small fetch
// rather than a new dependency between the two files.
let sitePromise = null;
function loadSite() {
  if (!sitePromise) {
    sitePromise = fetch('/api/site')
      .then((res) => (res.ok ? res.json() : {}))
      .catch(() => ({}));
  }
  return sitePromise;
}

function loadAdSenseScript(publisherId) {
  const src = `${ADSENSE_URL}?client=${publisherId}`;
  if (document.querySelector(`script[src="${src}"]`)) return Promise.resolve();
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.src = src;
    // A failed load (no network, sandbox) is not an error the
    // visitor should ever see — the slot simply stays empty.
    script.onload = () => resolve();
    script.onerror = () => resolve();
    document.head.appendChild(script);
  });
}

// Injects one pasted code fragment, keeping the pasted order.
// Script elements are recreated as real scripts (copied src, inline
// text and async/defer/type attributes) so they actually run;
// everything else is moved in as-is.
export function injectCodeFragment(code, parent) {
  const template = document.createElement('template');
  template.innerHTML = code;
  for (const node of [...template.content.childNodes]) {
    if (node.nodeName === 'SCRIPT') {
      const script = document.createElement('script');
      for (const attr of node.attributes || []) {
        script.setAttribute(attr.name, attr.value);
      }
      script.text = node.textContent;
      parent.appendChild(script);
    } else {
      parent.appendChild(node);
    }
  }
}

let customInjected = false;
function injectCustomCode(config) {
  if (customInjected) return;
  customInjected = true;
  if (config.customHead) injectCodeFragment(config.customHead, document.head);
  if (config.customBody) injectCodeFragment(config.customBody, document.body);
}

// Fills one slot with its AdSense unit and shows it. A slot with no
// slot id for this page is left exactly as it was: hidden and empty.
function fillSlot(slot, config) {
  if (slot.dataset.adsFilled) return;
  const pageType = slot.dataset.adPage || pageTypeForPath(window.location.pathname);
  const slotId = pickSlotId(pageType, config);
  if (!slotId) return;
  const ins = document.createElement('ins');
  ins.className = 'adsbygoogle';
  ins.style.display = 'block';
  ins.setAttribute('data-ad-client', config.publisherId);
  ins.setAttribute('data-ad-slot', slotId);
  ins.setAttribute('data-ad-format', 'auto');
  ins.setAttribute('data-full-width-responsive', 'true');
  slot.replaceChildren(ins);
  // Reserve the slot's height BEFORE showing it: the stylesheet
  // already reserves 90px (50px on a narrow phone), and this sets
  // the same value inline so the space is held from the first
  // paint of the slot, before the creative loads and sizes itself.
  slot.style.minHeight = window.matchMedia('(max-width: 480px)').matches ? '50px' : '90px';
  slot.hidden = false;
  slot.dataset.adsFilled = '1';
  (window.adsbygoogle = window.adsbygoogle || []).push({});
}

// The actual run. AdSense itself is gated on the master switch,
// then on consent, then on a valid publisher id. Custom ad code
// needs only consent — it is another network's snippet, not an
// AdSense unit, so the AdSense switch and publisher id do not gate
// it; a generic network must be usable before AdSense approval.
// A first-time visitor has not answered the banner yet when this
// runs, so initAds also calls this when they accept (common.js
// fires 'yourtool:cookies-accepted') instead of waiting for a reload.
let adsStarted = false;
async function runAds() {
  if (adsStarted) return;
  if (window.location.pathname.startsWith('/admin')) return;
  const config = normalizeAdConfig(await loadSite());
  if (getCookieChoice() !== 'accepted') return;
  injectCustomCode(config);
  if (!config.enabled) return;
  if (!config.publisherId) return;
  await loadAdSenseScript(config.publisherId);
  adsStarted = true;
  // Auto ads: Google places the ads itself, so there is nothing
  // more to do — in particular, do not fill the manual slots.
  if (config.autoAds) return;
  for (const slot of document.querySelectorAll('.ad-slot')) {
    fillSlot(slot, config);
  }
}

// Runs once now, and again if the visitor accepts the cookie banner
// after the page loaded. The in-flight guard keeps two overlapping
// runs (boot + banner accept in the same moment) from loading the
// script twice; runAds itself is idempotent, so a later run after a
// consent-less first run simply picks up where it left off.
let startInFlight = null;
function startAds() {
  if (startInFlight) return startInFlight;
  startInFlight = runAds()
    .catch(() => {})
    .finally(() => {
      startInFlight = null;
    });
  return startInFlight;
}

// Called from site.js, which runs on every public page (and the
// admin portal, where this is a no-op — see the pathname check in
// runAds). Kept as an explicit init instead of auto-running on
// import so tests can import the helpers without starting anything.
export function initAds() {
  if (typeof document === 'undefined') return;
  startAds();
  document.addEventListener('yourtool:cookies-accepted', startAds);
}
