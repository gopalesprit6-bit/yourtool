// Site boot: theme, language and the installable app. Loaded on
// every public page (and the admin portal, for the theme).
//
// Theme: light is the default and keeps the existing brand teal.
// Dark is a CSS-variable override (see style.css [data-theme="dark"]).
// The choice is saved in localStorage; with no saved choice the OS
// preference (prefers-color-scheme) decides. A tiny inline script in
// <head> applies the saved/OS theme before first paint, so the page
// never flashes the wrong theme — this module only handles toggling.
//
// PWA: registers the service worker (app shell + static assets
// cached, so the browser tools work offline after the first visit),
// and shows the "Install app" button when the browser offers the
// install prompt. Full installability needs HTTPS, which only
// exists after go-live on the domain — localhost counts as a secure
// context, so the same code works there.

import {
  initI18n,
  setHeaderThemeButton,
  showInstallButton,
  t,
} from './i18n.js';

const THEME_KEY = 'yourtool_theme';

export function savedTheme() {
  try {
    return localStorage.getItem(THEME_KEY) || '';
  } catch {
    return '';
  }
}

export function osPrefersDark() {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

export function currentTheme() {
  return document.documentElement.dataset.theme || 'light';
}

export function applyTheme(theme) {
  const picked = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = picked;
  try {
    localStorage.setItem(THEME_KEY, picked);
  } catch {
    // Storage blocked; the theme just lasts for this visit.
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', picked === 'dark' ? '#0a2e31' : '#0f5257');
  setHeaderThemeButton(picked === 'dark');
}

function toggleTheme() {
  applyTheme(currentTheme() === 'dark' ? 'light' : 'dark');
}

// The offline banner: server-side tools (convert, OCR, PDF to Word)
// need the network, so when the browser goes offline the banner says
// so plainly instead of letting a conversion fail silently. The
// browser tools keep working offline — the banner says that too.
function buildOfflineBanner() {
  const banner = document.createElement('div');
  banner.id = 'offline-banner';
  banner.className = 'offline-banner';
  banner.setAttribute('role', 'status');
  banner.hidden = true;
  banner.textContent = t('common.offline');
  document.body.appendChild(banner);
  const update = () => {
    const offline = !navigator.onLine;
    banner.hidden = !offline;
    if (offline) banner.textContent = t('common.offline');
  };
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  document.addEventListener('yourtool:language', update);
  update();
}

// Install prompt: the browser fires beforeinstallprompt when the
// app is installable. We keep the event, show the header button,
// and prompt from the button click (browsers only allow the prompt
// from a user gesture).
let deferredPrompt = null;
function watchInstallPrompt() {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
    showInstallButton(async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      await deferredPrompt.userChoice.catch(() => {});
      deferredPrompt = null;
      const btn = document.getElementById('install-btn');
      if (btn) btn.hidden = true;
    });
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    const btn = document.getElementById('install-btn');
    if (btn) btn.hidden = true;
  });
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const register = () => {
    navigator.serviceWorker.register(new URL('../sw.js', import.meta.url)).catch(() => {
      // Offline support is a bonus; the site works without it.
    });
  };
  // This module top-level-awaits the language load, so by the time
  // this runs the window load event may already have fired — in that
  // case register now instead of waiting for a load that never comes.
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register);
}

await initI18n({ onThemeToggle: toggleTheme });
// Ads (AdSense + pasted network code) start here, not from a
// per-page script tag: site.js already runs on every public page,
// so one call covers the home page, every tool page and the legal
// pages — the same pages the slots live on. initAds is a no-op on
// /admin (the portal loads site.js only for the theme) and does
// nothing until the admin switches ads on and the visitor accepts
// the cookie banner (see adsense.js).
buildOfflineBanner();
watchInstallPrompt();
registerServiceWorker();

// Ads: controlled by js/site-config.js, which only the repository
// owner can edit. While ads are off (the default) nothing loads.
async function initAdsFromConfig() {
  try {
    const { SITE_CONFIG } = await import('./site-config.js');
    const ads = SITE_CONFIG.ads;
    if (!ads?.enabled) return;
    const isHome = /(^|\/)(index\.html)?$/.test(location.pathname) && !location.pathname.includes('/tools/');
    const code = (isHome ? ads.slots.homepage : ads.slots.belowTool) || '';
    if (!code.trim()) return;
    const slot = document.createElement('div');
    slot.className = 'ad-slot';
    slot.innerHTML = code;
    const footer = document.querySelector('.site-footer');
    if (footer) footer.before(slot);
    else document.body.appendChild(slot);
    // Scripts pasted via innerHTML do not run; re-create them so the
    // ad network code the owner pasted actually executes.
    slot.querySelectorAll('script').forEach((old) => {
      const script = document.createElement('script');
      [...old.attributes].forEach((attr) => script.setAttribute(attr.name, attr.value));
      script.textContent = old.textContent;
      old.replaceWith(script);
    });
  } catch {
    // Ads are optional; a config problem must never break a tool.
  }
}
initAdsFromConfig();
