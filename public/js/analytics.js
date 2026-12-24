// Visitor analytics: Google Analytics 4, GoatCounter or Plausible,
// chosen in public/js/site-config.js (analytics.provider / .id).
//
// Off by default. While the provider or id is empty — or the id does
// not look like a real one for that provider — nothing loads and
// nothing is measured. Even when configured, the provider script is
// only loaded after the visitor accepts the cookie banner, the same
// promise the ad code keeps (see common.js): no non-essential
// third-party request before consent. Visitors who decline are not
// counted; the admin page and the Privacy page both say so plainly.
//
// What is measured, once enabled and consented:
//   - Page views (the provider's own automatic measurement).
//   - pwa_install: the app was installed (with the visitor's OS).
//   - pwa_install_prompt: the install prompt was accepted/dismissed.
//   - visit_os: once per session, the visitor's operating system, so
//     the owner can see the OS breakdown in the provider's reports.
//     (GA4 also reports OS by itself under Reports > Tech.)
//
// Events fired before consent (an install can happen first) are kept
// in a small in-memory queue and sent if and when analytics starts.
// They are never stored on the device.

import { getCookieChoice } from './common.js';

const PROVIDERS = ['ga4', 'goatcounter', 'plausible'];

// A GA4 measurement ID looks like G- followed by letters/digits. A
// GoatCounter id is the site code (the part before .goatcounter.com).
// A Plausible id is the domain registered with Plausible. Anything
// else is treated as "not set" — a half-pasted id must never load a
// script for somebody else's account.
export function normalizeAnalytics(config) {
  const raw = config && typeof config === 'object' ? config : {};
  const provider = typeof raw.provider === 'string' ? raw.provider.trim().toLowerCase() : '';
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!PROVIDERS.includes(provider) || !id) return null;
  if (provider === 'ga4' && !/^G-[A-Z0-9]{4,}$/i.test(id)) return null;
  if (provider === 'goatcounter' && !/^[a-z0-9][a-z0-9-]*$/i.test(id)) return null;
  if (provider === 'plausible' && !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(id)) return null;
  return { provider, id };
}

// The visitor's operating system, from the user-agent string. Kept
// coarse on purpose (no version fingerprinting): Android, iOS,
// Windows, macOS, Linux, ChromeOS or Other.
export function osName(userAgent, platform) {
  const ua = String(userAgent || '');
  const plat = String(platform || '');
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';
  // iPads in desktop mode report as Macintosh but have touch points;
  // the platform check keeps plain Macs on macOS.
  if (/Mac/i.test(ua) && /iPad/i.test(plat)) return 'iOS';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/CrOS/i.test(ua)) return 'ChromeOS';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'macOS';
  if (/Linux/i.test(ua)) return 'Linux';
  return 'Other';
}

function currentOs() {
  try {
    return osName(navigator.userAgent, navigator.platform);
  } catch {
    return 'Other';
  }
}

let active = null; // { provider, id } once the script has been injected
const queue = [];

function loadScript(src, attrs) {
  const script = document.createElement('script');
  script.async = true;
  script.src = src;
  for (const [name, value] of Object.entries(attrs || {})) {
    script.setAttribute(name, value);
  }
  document.head.appendChild(script);
  return script;
}

function startProvider({ provider, id }) {
  if (provider === 'ga4') {
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function gtag() { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    window.gtag('config', id);
    loadScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`);
  } else if (provider === 'goatcounter') {
    loadScript('https://gc.zgo.at/count.js', {
      'data-goatcounter': `https://${id}.goatcounter.com/count`,
    });
  } else if (provider === 'plausible') {
    window.plausible = window.plausible || function plausible() {
      (window.plausible.q = window.plausible.q || []).push(arguments);
    };
    loadScript('https://plausible.io/js/script.js', { 'data-domain': id });
  }
}

function sendEvent(name, params) {
  if (!active) return;
  const os = params && params.os ? params.os : currentOs();
  try {
    if (active.provider === 'ga4' && typeof window.gtag === 'function') {
      window.gtag('event', name, { ...params, os });
    } else if (active.provider === 'goatcounter' && window.goatcounter?.count) {
      // GoatCounter events are counted by path; the OS rides along in
      // the title so the breakdown is visible in its dashboard.
      window.goatcounter.count({ path: name, title: `${name} (${os})`, event: true });
    } else if (active.provider === 'plausible' && typeof window.plausible === 'function') {
      window.plausible(name, { props: { ...params, os } });
    }
  } catch {
    // Analytics must never break a tool.
  }
}

// Record an event. Safe to call any time: before analytics is
// configured or consented to, the event is queued in memory only and
// dropped when the page closes.
export function trackEvent(name, params) {
  if (active) sendEvent(name, params || {});
  else queue.push([name, params || {}]);
}

let started = false;

// Called from site.js with SITE_CONFIG.analytics. No-op when not
// configured, on admin pages, or until the visitor accepts cookies.
export function initAnalytics(config) {
  if (typeof document === 'undefined' || started) return;
  const settings = normalizeAnalytics(config);
  if (!settings) return;
  if (window.location.pathname.includes('/admin')) return;

  const start = () => {
    if (started || getCookieChoice() !== 'accepted') return;
    started = true;
    active = settings;
    startProvider(settings);
    // OS breakdown: once per browser session.
    try {
      if (!sessionStorage.getItem('yourtool_os_sent')) {
        sessionStorage.setItem('yourtool_os_sent', '1');
        sendEvent('visit_os', { os: currentOs() });
      }
    } catch {
      sendEvent('visit_os', { os: currentOs() });
    }
    while (queue.length) {
      const [name, params] = queue.shift();
      sendEvent(name, params);
    }
  };

  start();
  document.addEventListener('yourtool:cookies-accepted', start);
}
