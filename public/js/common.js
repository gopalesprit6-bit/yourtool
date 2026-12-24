// Shared helpers for every tool page: file picking, downloads, toasts,
// and anonymous usage reporting. No file content ever leaves the browser.

import { englishReady, t } from './i18n.js';

export const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50 MB per file

const ACCEPTED = {
  pdf: ['application/pdf', '.pdf'],
  image: ['image/jpeg', 'image/png', '.jpg', '.jpeg', '.png'],
};

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function readFileBytes(file) {
  const buffer = await file.arrayBuffer();
  return new Uint8Array(buffer);
}

function fileMatches(file, kinds) {
  const wanted = kinds.flatMap((kind) => ACCEPTED[kind] || []);
  const name = file.name.toLowerCase();
  return wanted.some((entry) =>
    entry.startsWith('.') ? name.endsWith(entry) : file.type === entry,
  );
}

// Wires up a drop zone + hidden file input. Returns a small controller:
// getFiles() for the current selection, clear() to reset it.
// onChange is called whenever the selection changes (e.g. to enable the
// run button). Rejected files are reported with a toast, not silently dropped.
export function setupDropZone({ zone, input, kinds = ['pdf'], multiple = false, reorderable = false, onChange }) {
  let files = [];

  function renderList() {
    const list = zone.querySelector('.file-list');
    if (!list) return;
    list.innerHTML = '';
    files.forEach((file, index) => {
      const item = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = `${file.name} (${formatBytes(file.size)})`;
      item.appendChild(label);
      if (reorderable && files.length > 1) {
        for (const [symbol, delta] of [['↑', -1], ['↓', 1]]) {
          const move = document.createElement('button');
          move.type = 'button';
          move.textContent = symbol;
          move.setAttribute('aria-label', delta < 0 ? t('common.moveUp') : t('common.moveDown'));
          move.disabled = (delta < 0 && index === 0) || (delta > 0 && index === files.length - 1);
          move.addEventListener('click', (event) => {
            event.stopPropagation();
            const next = index + delta;
            [files[index], files[next]] = [files[next], files[index]];
            renderList();
            onChange?.(files);
          });
          item.appendChild(move);
        }
      }
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = t('common.remove');
      remove.addEventListener('click', (event) => {
        event.stopPropagation();
        files.splice(index, 1);
        renderList();
        onChange?.(files);
      });
      item.append(remove);
      list.appendChild(item);
    });
  }

  function addFiles(picked) {
    const fresh = [];
    for (const file of picked) {
      if (!fileMatches(file, kinds)) {
        showToast(t('common.fileNotSupported', { name: file.name }), 'error');
        continue;
      }
      if (file.size > MAX_FILE_SIZE) {
        showToast(t('common.fileTooBig', { name: file.name }), 'error');
        continue;
      }
      fresh.push(file);
    }
    files = multiple ? [...files, ...fresh] : fresh.slice(0, 1);
    renderList();
    onChange?.(files);
  }

  zone.addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    addFiles(input.files);
    input.value = '';
  });

  for (const eventName of ['dragenter', 'dragover']) {
    zone.addEventListener(eventName, (event) => {
      event.preventDefault();
      zone.classList.add('dragging');
    });
  }
  for (const eventName of ['dragleave', 'drop']) {
    zone.addEventListener(eventName, (event) => {
      event.preventDefault();
      zone.classList.remove('dragging');
    });
  }
  zone.addEventListener('drop', (event) => addFiles(event.dataTransfer.files));

  return {
    getFiles: () => [...files],
    clear() {
      files = [];
      renderList();
      onChange?.(files);
    },
  };
}

export function downloadBytes(bytes, filename) {
  const blob = new Blob([bytes], { type: 'application/pdf' });
  downloadBlob(blob, filename);
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

let toastTimer = null;

export function showToast(message, kind = 'info') {
  document.querySelector('.toast')?.remove();
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  if (kind === 'error') toast.style.background = '#b3261e';
  document.body.appendChild(toast);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.remove(), 4000);
}

export function setStatus(element, message, kind = '') {
  if (!element) return;
  element.textContent = message;
  element.className = `status ${kind}`.trim();
}

// Anonymous usage ping: only the tool name and whether it worked.
// No file names, sizes, or content are ever sent. Fire-and-forget —
// a failed ping must never block the tool or show an error to the user.
export function reportEvent(tool, ok) {
  try {
    fetch('/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool, ok: !!ok }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Reporting is best-effort; ignore everything.
  }
}

// Asks the server how many uses of this tool are left today, and
// records one use when there is allowance. Called by the browser
// tools BEFORE they run — a tool that has hit its limit never starts.
// The server-side tools (PDF to Word, OCR) enforce this themselves,
// so they do not call this. A failed ping never blocks a tool: the
// tools work locally, and the server tools still enforce their own
// limits when the file reaches them.
export async function checkToolUse(tool) {
  // Offline: the browser tools run locally and use nothing on the
  // server, so there is no usage to count — let them run. (The
  // server-side tools enforce their own limits when the file
  // reaches them, and the service worker answers their calls with
  // a clean offline message until the network is back.)
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { allowed: true };
  }
  try {
    const res = await fetch(`/api/use/${tool}`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return { allowed: true, remaining: data.remaining, limit: data.limit };
    return {
      allowed: false,
      upgrade: data.upgrade || 'signup',
      limit: data.limit,
      message: data.error || 'Daily limit reached for this tool.',
    };
  } catch {
    return { allowed: true };
  }
}

// Tools the admin has switched off (GET /api/tools). Tool pages
// check this in their onChange handler so a disabled Run button
// stays disabled when the file selection changes.
const toolsOff = new Set();
export function isToolOff(slug) {
  return toolsOff.has(slug);
}

// Defence in depth for the admin's per-tool switch: a tool page
// disables its Run button when GET /api/tools says the tool is off.
// The server still refuses the work, so this only saves the visitor
// a wasted click. A failed check changes nothing — the page works
// offline, and the server enforces the switch when it can.
export async function enforceToolEnabled(slug, runBtn, statusEl) {
  try {
    const res = await fetch('/api/tools');
    if (!res.ok) return;
    const tools = await res.json();
    const tool = (Array.isArray(tools) ? tools : []).find((item) => item.slug === slug);
    if (!tool || tool.enabled !== false) return;
    toolsOff.add(slug);
    if (runBtn) runBtn.disabled = true;
    setStatus(statusEl, t('common.toolDisabled'), 'error');
  } catch {
    // Offline or unreachable: leave the tool alone.
  }
}

// Shows a dismissible banner with the right next step: sign up free
// (anonymous visitors, 5 uses a day) or go Premium (free accounts,
// 15 uses a day). Placed under the status line when the page has one,
// otherwise at the top of the page.
export async function showUpgradePrompt(allowance) {
  document.querySelector('.upgrade-banner')?.remove();
  const banner = document.createElement('div');
  banner.className = 'upgrade-banner';
  const text = document.createElement('p');
  const action = document.createElement('a');
  action.className = 'btn-primary';
  // When the server (or the caller) explained the refusal, show that
  // explanation instead of the generic limit text — the generic line
  // used to claim the visitor had "used today's 5 free uses" even
  // when they had used none. The action button is set by the upgrade
  // type either way, so a message never leaves it empty.
  if (allowance.upgrade === 'premium') {
    // The price comes from /api/site (the settings table) — never
    // hardcoded here. If the site answer is unreachable, the banner
    // just leaves the price out instead of quoting a stale one.
    let priceLine = t('common.upgradePremium');
    try {
      const site = await (await fetch('/api/site')).json();
      if (Number.isInteger(site.premiumMonthlyRupees) && Number.isInteger(site.premiumYearlyRupees)) {
        priceLine =
          `${t('common.upgradePremium').replace(/\.$/, '')} — ₹${site.premiumMonthlyRupees} a month or ` +
          `₹${site.premiumYearlyRupees} a year.`;
      }
    } catch {
      // Price unknown; the generic line above stands.
    }
    text.textContent = allowance.message || priceLine;
    action.href = '/account.html#pricing';
    action.textContent = t('common.goPremium');
  } else {
    text.textContent = allowance.message || t('common.upgradeAnon');
    action.href = '/signup.html';
    action.textContent = t('common.signupFree');
  }
  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.className = 'dismiss';
  dismiss.setAttribute('aria-label', t('common.dismiss'));
  dismiss.textContent = '✕';
  dismiss.addEventListener('click', () => banner.remove());
  banner.append(text, action, dismiss);
  const status = document.getElementById('status');
  if (status && status.parentNode) status.parentNode.insertBefore(banner, status.nextSibling);
  else document.querySelector('main')?.prepend(banner);
}

// Who is signed in right now, or null. Used by the account page and
// by the header, which shows "Account" either way and the user's name
// once they are in.
export async function fetchMe() {
  try {
    const res = await fetch('/api/auth/me');
    if (!res.ok) return null;
    const data = await res.json();
    return data.signedIn ? data : null;
  } catch {
    return null;
  }
}

// Fills in the brand name/tagline from the server. Pages ship with
// {{BRAND_NAME}} placeholders that the server replaces at serve time;
// this covers anything rendered after load. Ad slots are not touched
// here — adsense.js (started from site.js) owns them and unhides
// only a slot it has actually filled.
//
// The legal details come from the same /api/site answer: the legal
// name, the support email, and the business address. Until the
// support mailbox and the postal address exist, the server sends
// empty strings for them, and anything that needs one of those values
// hides itself instead of showing a blank line. (Elements that need a
// value carry data-requires="support-email" or data-requires="address";
// the matching {{...}} placeholder is filled in when the value exists.)
export async function applyBrand() {
  try {
    const response = await fetch('/api/site');
    if (!response.ok) return;
    const site = await response.json();
    document.querySelectorAll('[data-brand-name]').forEach((el) => {
      el.textContent = site.name || el.textContent;
    });
    document.querySelectorAll('[data-brand-tagline]').forEach((el) => {
      el.textContent = site.tagline || el.textContent;
    });
    // Ad slots are owned by adsense.js now, not by this function:
    // it unhides only a slot it has actually filled, so an empty
    // slot never shows as a dashed box. (The old adsEnabled switch
    // used to unhide every slot at once, which both showed empty
    // boxes and raced the ad fill — whichever /api/site fetch
    // finished last decided whether a filled slot stayed visible.)
    // The switch itself still exists in the admin dashboard, but
    // it no longer controls slot visibility on its own.
    if (site.name) document.title = document.title.replace('{{BRAND_NAME}}', site.name);
    fillBrandPlaceholders(site);
  } catch {
    // Brand is cosmetic; the page works without it.
  } finally {
    // The banner does not depend on the brand answer: show it even
    // when /api/site is unreachable, so the first-visit notice is
    // never lost to a failed fetch.
    showCookieBanner();
  }
}

// Replaces the legal placeholders in the page text, or hides the
// blocks that need a value we do not have yet. Runs after the server
// has already replaced {{BRAND_NAME}} / {{BRAND_TAGLINE}} at serve
// time; this is the client-side half for values that may arrive later.
function fillBrandPlaceholders(site) {
  const values = {
    '{{LEGAL_NAME}}': site.legalName || '',
    '{{SUPPORT_EMAIL}}': site.supportEmail || '',
    '{{BUSINESS_ADDRESS}}': site.address || site.businessAddress || '',
    // Prices, from /api/site (the settings table). Only filled
    // when the server has not already replaced them at serve time.
    '{{PREMIUM_MONTHLY_RUPEES}}': Number.isInteger(site.premiumMonthlyRupees)
      ? String(site.premiumMonthlyRupees)
      : '',
    '{{PREMIUM_YEARLY_RUPEES}}': Number.isInteger(site.premiumYearlyRupees)
      ? String(site.premiumYearlyRupees)
      : '',
    '{{PREMIUM_MONTHLY_PRICE}}': Number.isInteger(site.premiumMonthlyRupees)
      ? `₹${site.premiumMonthlyRupees}`
      : '',
    '{{PREMIUM_YEARLY_PRICE}}': Number.isInteger(site.premiumYearlyRupees)
      ? `₹${site.premiumYearlyRupees}`
      : '',
  };
  const requiredBy = {
    '{{LEGAL_NAME}}': 'legal-name',
    '{{SUPPORT_EMAIL}}': 'support-email',
    '{{BUSINESS_ADDRESS}}': 'address',
  };
  for (const [placeholder, value] of Object.entries(values)) {
    const need = requiredBy[placeholder];
    document.querySelectorAll(`[data-requires="${need}"]`).forEach((el) => {
      if (value) {
        el.textContent = el.textContent.replaceAll(placeholder, value);
        el.hidden = false;
      } else {
        hideWithEmptyParent(el);
      }
    });
  }
  // Placeholders that sit outside a data-requires block (the legal
  // name in running text, for example) are filled in the same way;
  // with no value, the placeholder text itself is dropped so the
  // page never shows a raw {{...}} to a visitor.
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const textNodes = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode);
  for (const node of textNodes) {
    for (const [placeholder, value] of Object.entries(values)) {
      if (node.nodeValue.includes(placeholder)) {
        node.nodeValue = node.nodeValue.replaceAll(placeholder, value);
      }
    }
  }
}

// Hides an element, and its parent paragraph too when the element was
// the paragraph's only content — so a hidden support line leaves no
// empty line behind in the footer or on the contact page.
function hideWithEmptyParent(el) {
  el.hidden = true;
  const parent = el.parentElement;
  if (
    parent &&
    parent.tagName === 'P' &&
    [...parent.childNodes].every(
      (node) => node === el || (node.nodeType === Node.TEXT_NODE && node.nodeValue.trim() === ''),
    )
  ) {
    parent.hidden = true;
  }
}

const COOKIE_CHOICE_KEY = 'yourtool_cookie_choice';

// The visitor's stored cookie answer: 'accepted', 'declined', or
// null when they have not answered yet. Firebase and the ad panel
// read this before loading anything (see custom-ad.js) — no
// non-essential script loads until the answer is 'accepted'.
export function getCookieChoice() {
  try {
    return localStorage.getItem(COOKIE_CHOICE_KEY);
  } catch {
    return null;
  }
}

// First-visit cookie notice. Plain text, no third-party consent
// manager, no tracking: the site loads no non-essential third-party
// script before consent, and nothing here changes that. The choice
// (accepted or not) is kept in localStorage so the banner only ever
// appears once. "Details" goes to the Privacy Policy, which lists
// every cookie and what it is for.
export async function showCookieBanner() {
  if (document.querySelector('.cookie-banner')) return;
  try {
    if (localStorage.getItem(COOKIE_CHOICE_KEY)) return;
  } catch {
    // localStorage unavailable (private mode, blocked storage): show
    // the banner every visit rather than assuming consent.
  }
  // The banner text comes from the language strings, which load
  // asynchronously: site.js awaits initI18n while this page's own
  // script (and the /api/site fetch in applyBrand) runs in parallel,
  // so the banner used to be built before the strings arrived and
  // t() fell back to the raw key — first-time visitors saw
  // "common.cookieText" instead of the notice. Wait for the English
  // strings first (they are the fallback for every language). The
  // 3-second backstop is only for a page that never runs initI18n at
  // all: then the banner still appears, and the language-change
  // listener below re-fills it with real text once the strings land.
  await Promise.race([
    englishReady,
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);
  if (document.querySelector('.cookie-banner')) return;
  try {
    if (localStorage.getItem(COOKIE_CHOICE_KEY)) return;
  } catch {
    // Same as above: no stored choice, show the banner.
  }
  const banner = document.createElement('div');
  banner.className = 'cookie-banner';
  banner.setAttribute('role', 'region');
  banner.setAttribute('aria-label', 'Cookie notice');
  const text = document.createElement('p');
  const actions = document.createElement('p');
  actions.className = 'cookie-actions';
  const accept = document.createElement('button');
  accept.type = 'button';
  accept.className = 'btn-primary';
  accept.addEventListener('click', () => rememberCookieChoice('accepted'));
  const decline = document.createElement('button');
  decline.type = 'button';
  decline.className = 'btn-secondary';
  decline.addEventListener('click', () => rememberCookieChoice('declined'));
  const details = document.createElement('a');
  details.href = '/privacy.html';
  // Fills the banner text from the current language. Runs once at
  // build time and again whenever the visitor switches language
  // while the banner is still up, so it never stays in the old
  // language (or stuck on raw keys if it was built early).
  const fillText = () => {
    text.textContent = t('common.cookieText');
    accept.textContent = t('common.cookieAccept');
    decline.textContent = t('common.cookieDecline');
    details.textContent = t('common.cookieDetails');
  };
  fillText();
  document.addEventListener('yourtool:language', fillText);
  actions.append(accept, decline, details);
  banner.append(text, actions);
  document.body.appendChild(banner);

  function rememberCookieChoice(choice) {
    try {
      localStorage.setItem(COOKIE_CHOICE_KEY, choice);
    } catch {
      // Choice cannot be stored; the banner simply goes away for
      // this visit and shows again next time.
    }
    document.removeEventListener('yourtool:language', fillText);
    banner.remove();
    // Accepting after the page loaded is the only moment the ad
    // panel can start: custom-ad.js listens for this and loads
    // Firebase then, instead of waiting for a reload.
    if (choice === 'accepted') {
      document.dispatchEvent(new Event('yourtool:cookies-accepted'));
    }
  }
}
