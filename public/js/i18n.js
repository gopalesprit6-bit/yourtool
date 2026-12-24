// Language support for YourTool.
//
// How it works: every public page marks its translatable text with
// data-i18n="some.key" (plain text), data-i18n-html="some.key" (text
// that contains a link), data-i18n-list="some.step1,some.step2" (an
// <ol> whose <li> items map to keys in order), or
// data-i18n-attr="placeholder:some.key" (attributes). This module
// fetches public/i18n/<lang>.json, fills those in, sets <html lang>
// and dir, and builds the language selector in the header.
//
// Adding a language later is two steps, nothing else:
//   1. Add one file public/i18n/<code>.json with the same keys as
//      en.json (meta.code, meta.dir, meta.name, meta.nativeName,
//      plus every key in en.json's "strings").
//   2. Add one entry to public/i18n/languages.json.
// The selector, the auto-detect, the server-side <html lang> and
// the tests all read that list, so there is nothing else to wire up.
//
// Detection order: a saved choice (localStorage + cookie, so the
// server-rendered page matches) wins, then the browser language
// (navigator.language / navigator.languages), then English. Only
// languages in languages.json are ever picked; anything else falls
// back to English. The brand name YourTool and technical terms (PDF,
// MB, ZIP...) are never translated — they stay as-is in every file.

export const LANG_STORAGE_KEY = 'yourtool_lang';
export const LANG_COOKIE = 'yourtool_lang';
export const DEFAULT_LANG = 'en';

let languageList = null; // [{code, name, nativeName, dir}]
let englishStrings = {};
let currentStrings = {};
let currentLang = DEFAULT_LANG;
let currentDir = 'ltr';
let siteVars = {}; // {brand, monthly, yearly, priceMonthly, priceYearly, legal}

// Pages that build translated text themselves (the converter page)
// must not render before the English strings arrive, or visitors
// briefly see raw keys like conv.anyFiles. This promise resolves
// once initI18n has the English strings — or right away if loading
// them failed, so a page never hangs on it.
let resolveEnglishReady = null;
export const englishReady = new Promise((resolve) => {
  resolveEnglishReady = resolve;
});

// Pure: pick the best supported language from a list of browser
// language tags (e.g. navigator.languages) plus a saved choice.
// Kept free of DOM access so the Node tests can import it.
export function detectLanguage(browserLangs, saved, supportedCodes) {
  const supported = new Set(supportedCodes || []);
  const pick = (tag) => {
    if (!tag) return null;
    const lower = String(tag).toLowerCase().replace('_', '-');
    if (supported.has(lower)) return lower;
    const base = lower.split('-')[0];
    if (supported.has(base)) return base;
    return null;
  };
  return pick(saved) || (browserLangs || []).map(pick).find(Boolean) || DEFAULT_LANG;
}

function readCookie(name) {
  try {
    for (const part of document.cookie.split(';')) {
      const [key, ...rest] = part.trim().split('=');
      if (key === name) return decodeURIComponent(rest.join('='));
    }
  } catch {
    // No cookie access; detection just skips the saved choice.
  }
  return '';
}

function readStored() {
  try {
    return localStorage.getItem(LANG_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function getLanguage() {
  return currentLang;
}

export function getLanguageDir() {
  return currentDir;
}

// t('nav.home') -> the current language's string, with {name}
// placeholders filled from vars. Falls back to the English string,
// then to the key itself — the page never shows a blank.
export function t(key, vars = {}) {
  const raw = currentStrings[key] ?? englishStrings[key] ?? key;
  if (typeof raw !== 'string') return key;
  const all = { ...siteVars, ...vars };
  return raw.replace(/\{(\w+)\}/g, (_, name) =>
    all[name] !== undefined ? String(all[name]) : `{${name}}`,
  );
}

export function tList(keys) {
  return keys.map((key) => t(key));
}

async function loadJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url}`);
  return res.json();
}

export async function loadLanguages() {
  if (languageList) return languageList;
  try {
    const data = await loadJson('/i18n/languages.json');
    languageList = Array.isArray(data.languages) ? data.languages : [];
  } catch {
    languageList = [{ code: 'en', name: 'English', nativeName: 'English', dir: 'ltr' }];
  }
  return languageList;
}

async function loadStrings(code) {
  const data = await loadJson(`/i18n/${code}.json`);
  return data.strings || {};
}

function setVarsFromSite(site) {
  if (!site) return;
  siteVars = {
    brand: site.name || 'YourTool',
    legal: site.legalName || site.name || 'YourTool',
    monthly: Number.isInteger(site.premiumMonthlyRupees) ? site.premiumMonthlyRupees : 99,
    yearly: Number.isInteger(site.premiumYearlyRupees) ? site.premiumYearlyRupees : 799,
  };
  siteVars.priceMonthly = `₹${siteVars.monthly}`;
  siteVars.priceYearly = `₹${siteVars.yearly}`;
  siteVars.supportEmail = site.supportEmail || '';
}

// Fill every marked element on the page from the loaded strings.
// Direct text nodes are replaced (child elements such as <a>, <input>
// or <span> stay put); data-i18n-html replaces innerHTML for the
// few strings that contain a link; data-i18n-list fills an <ol>'s
// <li> items in order.
export function applyStrings() {
  // A value that still has an unresolved {placeholder} (e.g. the
  // support email when /api/site was unreachable) is skipped, so
  // the page keeps its server-rendered text instead of showing a
  // raw {placeholder} to the visitor.
  const unresolved = (value) => typeof value === 'string' && /\{\w+\}/.test(value);
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const value = t(el.getAttribute('data-i18n'));
    if (unresolved(value)) return;
    const textNodes = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE);
    if (textNodes.length === 0) {
      el.textContent = value;
      return;
    }
    textNodes[0].nodeValue = value;
    for (const extra of textNodes.slice(1)) extra.nodeValue = '';
  });
  document.querySelectorAll('[data-i18n-html]').forEach((el) => {
    const value = t(el.getAttribute('data-i18n-html'));
    if (unresolved(value)) return;
    el.innerHTML = value;
  });
  document.querySelectorAll('[data-i18n-list]').forEach((el) => {
    const keys = el.getAttribute('data-i18n-list').split(',').map((s) => s.trim());
    [...el.children].forEach((child, i) => {
      if (keys[i]) child.textContent = t(keys[i]);
    });
  });
  document.querySelectorAll('[data-i18n-attr]').forEach((el) => {
    for (const pair of el.getAttribute('data-i18n-attr').split(',')) {
      const [attr, key] = pair.split(':').map((s) => s.trim());
      if (attr && key) el.setAttribute(attr, t(key));
    }
  });
  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    el.textContent = t(el.getAttribute('data-i18n-title'));
  });
}

// The header controls: language selector, dark/light toggle and the
// install button. Built by JS so every public page gets the same
// controls without editing each header by hand. The toggle itself
// lives in site.js (it owns the theme); this module only builds the
// language <select> and hands the toggle button an id to hook.
export function buildHeaderControls({ onThemeToggle, themeLabel } = {}) {
  // Public pages have .site-header; the admin portal has a plain
  // <header> — the controls belong in either.
  const header = document.querySelector('.site-header') || document.querySelector('header');
  if (!header || document.querySelector('.header-controls')) return;
  const controls = document.createElement('div');
  controls.className = 'header-controls';

  const langLabel = document.createElement('label');
  langLabel.className = 'header-lang';
  langLabel.setAttribute('data-i18n-attr', 'aria-label:header.languageLabel');
  langLabel.setAttribute('aria-label', 'Language');
  const select = document.createElement('select');
  select.id = 'site-lang-select';
  select.setAttribute('aria-label', 'Language');
  for (const lang of languageList || []) {
    const option = document.createElement('option');
    option.value = lang.code;
    option.textContent = lang.nativeName;
    select.appendChild(option);
  }
  select.value = currentLang;
  select.addEventListener('change', () => setLanguage(select.value));
  langLabel.appendChild(select);
  controls.appendChild(langLabel);

  const themeBtn = document.createElement('button');
  themeBtn.type = 'button';
  themeBtn.id = 'theme-toggle';
  themeBtn.className = 'header-btn';
  themeBtn.textContent = document.documentElement.dataset.theme === 'dark' ? '☀' : '☾';
  themeBtn.setAttribute('aria-label', themeLabel || 'Switch to dark mode');
  themeBtn.addEventListener('click', () => onThemeToggle?.());
  controls.appendChild(themeBtn);

  const installBtn = document.createElement('button');
  installBtn.type = 'button';
  installBtn.id = 'install-btn';
  installBtn.className = 'header-btn';
  installBtn.hidden = true;
  installBtn.setAttribute('data-i18n', 'header.installApp');
  installBtn.textContent = 'Install app';
  controls.appendChild(installBtn);

  header.appendChild(controls);
}

export function setHeaderThemeButton(isDark) {
  const btn = document.getElementById('theme-toggle');
  if (!btn) return;
  btn.textContent = isDark ? '☀' : '☾';
  btn.setAttribute(
    'aria-label',
    isDark ? t('header.themeToLight') : t('header.themeToDark'),
  );
}

export function showInstallButton(onClick) {
  const btn = document.getElementById('install-btn');
  if (!btn) return;
  btn.hidden = false;
  btn.addEventListener('click', onClick, { once: true });
}

export async function setLanguage(code, { persist = true } = {}) {
  const list = await loadLanguages();
  const supported = list.map((l) => l.code);
  const picked = supported.includes(code) ? code : DEFAULT_LANG;
  const entry = list.find((l) => l.code === picked) || {
    code: 'en',
    dir: 'ltr',
  };
  try {
    currentStrings = picked === 'en' ? englishStrings : await loadStrings(picked);
  } catch {
    currentStrings = englishStrings;
  }
  currentLang = picked;
  currentDir = entry.dir || 'ltr';
  document.documentElement.lang = picked;
  document.documentElement.dir = currentDir;
  if (persist) {
    try {
      localStorage.setItem(LANG_STORAGE_KEY, picked);
    } catch {
      // Storage blocked; the cookie below still carries the choice.
    }
    try {
      document.cookie =
        `${LANG_COOKIE}=${encodeURIComponent(picked)}; max-age=31536000; path=/; SameSite=Lax`;
    } catch {
      // Cookie blocked; localStorage still carries the choice.
    }
  }
  const select = document.getElementById('site-lang-select');
  if (select) select.value = picked;
  applyStrings();
  setHeaderThemeButton(document.documentElement.dataset.theme === 'dark');
  document.dispatchEvent(new CustomEvent('yourtool:language', { detail: { lang: picked } }));
  return picked;
}

// Runs once per page load: works out the language, loads English
// (the fallback) and the page language, fills the page, and builds
// the header controls. Never throws — a failed fetch just leaves
// the page in English.
export async function initI18n({ onThemeToggle, themeLabel } = {}) {
  // The three loads do not depend on each other — the language list
  // (for detection), the English strings (the fallback) and /api/site
  // (for {monthly}/{yearly} placeholder values) — so they run in
  // parallel instead of one after another. Each keeps its old
  // failure behaviour: a failed English load leaves no strings, a
  // failed /api/site leaves the default prices.
  const [list, enStrings, site] = await Promise.all([
    loadLanguages(),
    loadStrings('en').catch(() => ({})),
    fetch('/api/site')
      .then((res) => res.json())
      .catch(() => null),
  ]);
  const supported = list.map((l) => l.code);
  englishStrings = enStrings;
  currentStrings = englishStrings;
  // The English strings are in (or the load failed and there are
  // none) — pages waiting on englishReady can render now.
  if (resolveEnglishReady) resolveEnglishReady();
  // Prices for {monthly}/{yearly} placeholders come from /api/site
  // (the settings table) — never hardcoded here.
  setVarsFromSite(site);
  const browserLangs =
    typeof navigator !== 'undefined'
      ? [...(navigator.languages || []), navigator.language].filter(Boolean)
      : [];
  // ?lang=xx in the address (what the hreflang links point at) wins
  // over the saved choice, so a visitor who follows a Hindi search
  // result actually sees Hindi — and the choice is then saved, so
  // the next page the server renders matches too.
  let urlLang = '';
  try {
    urlLang = new URLSearchParams(window.location.search).get('lang') || '';
  } catch {
    urlLang = '';
  }
  const picked = detectLanguage(
    browserLangs,
    urlLang || readStored() || readCookie(LANG_COOKIE),
    supported,
  );
  currentLang = picked;
  const entry = list.find((l) => l.code === picked) || { dir: 'ltr' };
  currentDir = entry.dir || 'ltr';
  document.documentElement.lang = picked;
  document.documentElement.dir = currentDir;
  if (urlLang && supported.includes(urlLang)) {
    // Persist a ?lang= choice, so the server renders the same
    // language on the next navigation (cookie + localStorage).
    try {
      localStorage.setItem(LANG_STORAGE_KEY, picked);
    } catch {
      // Storage blocked; the cookie below still carries the choice.
    }
    try {
      document.cookie =
        `${LANG_COOKIE}=${encodeURIComponent(picked)}; max-age=31536000; path=/; SameSite=Lax`;
    } catch {
      // Cookie blocked; localStorage still carries the choice.
    }
  }
  if (picked !== 'en') {
    try {
      currentStrings = await loadStrings(picked);
    } catch {
      currentStrings = englishStrings;
      currentLang = 'en';
    }
  }
  buildHeaderControls({ onThemeToggle, themeLabel });
  applyStrings();
  document.dispatchEvent(new CustomEvent('yourtool:language', { detail: { lang: currentLang } }));
  return currentLang;
}
