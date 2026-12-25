// Site boot: theme, language, branding and the installable app.
// Loaded on every public page.
//
// Theme: light is the default and keeps the existing brand teal.
// Dark is a CSS-variable override (see style.css [data-theme="dark"]).
// The choice is saved in localStorage; with no saved choice the OS
// preference (prefers-color-scheme) decides. A tiny inline script in
// <head> applies the saved/OS theme before first paint, so the page
// never flashes the wrong theme — this module only handles toggling.
//
// Branding: the YT logo mark is added next to the YourTool wordmark in
// the header and footer, an apple-touch-icon link is added for iOS
// home screens, and an Advertise link is added to the footer. Doing
// it here means every page (including all tool pages) stays in step
// without editing each page by hand — the same reason the header
// controls are built by i18n.js.
//
// PWA: registers the service worker (app shell precached, pages
// cached as they are visited, so the browser tools work offline),
// shows the "Install app" button when the browser offers the install
// prompt, shows add-to-home-screen instructions on iOS (which has no
// install prompt), and offers an update when a new service worker is
// waiting. The manifest and service worker paths are resolved
// relative to this file, so they work under any folder the site is
// served from (today /yourtool/public/, later the custom domain).
//
// Analytics and advertising are controlled by js/site-config.js,
// which only the repository owner can edit. Both are off by default;
// while they are off, nothing extra loads.

import {
  initI18n,
  setHeaderThemeButton,
  showInstallButton,
  t,
} from './i18n.js';
import { initAnalytics, trackEvent } from './analytics.js';
import { getCookieChoice, showCookieBanner } from './common.js';
import { initCampaigns } from './campaigns.js';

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

// Paths relative to this module (public/js/), so they are correct
// from the homepage, from public/tools/* and from the admin folder.
function siteUrl(path) {
  return new URL(path, import.meta.url).href;
}

function addBranding() {
  // Let the layout use the full screen (notch included) in the
  // installed app; the CSS pads with safe-area insets to match.
  const viewport = document.querySelector('meta[name="viewport"]');
  if (viewport && !viewport.content.includes('viewport-fit')) {
    viewport.content += ', viewport-fit=cover';
  }
  // Tool search in the header, prominent on phones (its own row) and
  // beside the nav on larger screens. It submits to the Tools Hub,
  // which reads the q parameter. Skipped on the hub itself, which
  // has its own larger search box.
  const header = document.querySelector('.site-header');
  if (header && !document.getElementById('hub-search') &&
      !header.querySelector('.site-search')) {
    const form = document.createElement('form');
    form.className = 'site-search';
    form.action = siteUrl('../tools-hub.html');
    form.method = 'get';
    form.setAttribute('role', 'search');
    const input = document.createElement('input');
    input.type = 'search';
    input.name = 'q';
    input.placeholder = 'Search tools…';
    input.setAttribute('aria-label', 'Search tools');
    form.appendChild(input);
    const controls = header.querySelector('.header-controls');
    if (controls) controls.before(form);
    else header.appendChild(form);
  }
  // YT mark beside the wordmark, header and footer.
  document.querySelectorAll('.logo').forEach((logo) => {
    if (logo.querySelector('.logo-mark')) return;
    const img = document.createElement('img');
    img.className = 'logo-mark';
    img.src = siteUrl('../logo.svg');
    img.alt = '';
    img.width = 30;
    img.height = 30;
    logo.prepend(img);
  });
  // iOS home-screen icon (pages that already link one keep theirs).
  if (!document.querySelector('link[rel="apple-touch-icon"]')) {
    const link = document.createElement('link');
    link.rel = 'apple-touch-icon';
    link.href = siteUrl('../icons/apple-touch-icon.png');
    document.head.appendChild(link);
  }
  // Copyright notice in the footer, on every page.
  const rights = document.querySelector('.footer-bottom span');
  if (rights) rights.textContent = '© 2026 Gopal Kumar. All rights reserved.';
  // Advertise link in the footer's YourTool column.
  const footerLinks = document.querySelector('.site-footer .footer-col:last-of-type ul');
  if (footerLinks && !footerLinks.querySelector('a[href$="advertise.html"]')) {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = siteUrl('../advertise.html');
    link.textContent = 'Advertise';
    item.appendChild(link);
    footerLinks.appendChild(item);
  }
}

// The offline banner: when the browser goes offline the banner says
// so plainly instead of letting a tool fail silently. Tools already
// loaded keep working offline — the banner says that too.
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

function isStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

function isIos() {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

// iOS has no beforeinstallprompt: Safari installs web apps through
// Share > Add to Home Screen. Show the same Install button, and on
// tap explain those steps instead of doing nothing.
function showIosInstallHelp() {
  if (document.getElementById('install-help')) return;
  const help = document.createElement('div');
  help.id = 'install-help';
  help.className = 'install-help';
  help.setAttribute('role', 'dialog');
  help.setAttribute('aria-label', 'Install YourTool');
  const text = document.createElement('p');
  text.textContent =
    'To install YourTool on this device: tap the Share button in ' +
    'Safari, then choose "Add to Home Screen". The tools then open ' +
    'like an app and keep working offline.';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'btn-secondary';
  close.textContent = 'Close';
  close.addEventListener('click', () => help.remove());
  help.append(text, close);
  document.body.appendChild(help);
}

// Install prompt: the browser fires beforeinstallprompt when the
// app is installable. We keep the event, show the header button,
// and prompt from the button click (browsers only allow the prompt
// from a user gesture). Installs are reported to analytics when it
// is switched on (see analytics.js); with analytics off, nothing is
// recorded anywhere.
let deferredPrompt = null;
function watchInstallPrompt() {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
    showInstallButton(async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice.catch(() => null);
      if (choice) {
        trackEvent('pwa_install_prompt', { outcome: choice.outcome });
      }
      deferredPrompt = null;
      const btn = document.getElementById('install-btn');
      if (btn) btn.hidden = true;
    });
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    trackEvent('pwa_install', {});
    const btn = document.getElementById('install-btn');
    if (btn) btn.hidden = true;
  });
  if (isIos() && !isStandalone()) {
    showInstallButton(showIosInstallHelp);
  }
}

// When a new service worker is waiting, offer the update instead of
// reloading under the visitor: a tool may hold unsaved work. Tapping
// Update tells the waiting worker to take over, then the page
// reloads once, onto the new version.
function offerUpdate(registration) {
  if (document.getElementById('update-banner')) return;
  // The cookie notice comes first: a first-time visitor must see
  // Accept/Decline clearly, not have it covered or crowded out by
  // the update bar. Offer the update once they have answered.
  if (!getCookieChoice()) {
    document.addEventListener(
      'yourtool:cookies-choice',
      () => offerUpdate(registration),
      { once: true },
    );
    return;
  }
  const banner = document.createElement('div');
  banner.id = 'update-banner';
  banner.className = 'update-banner';
  banner.setAttribute('role', 'status');
  const text = document.createElement('span');
  text.textContent = 'A new version of YourTool is ready.';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn-primary';
  button.textContent = 'Update';
  button.addEventListener('click', () => {
    if (registration.waiting) {
      registration.waiting.postMessage({ type: 'SKIP_WAITING' });
    }
    banner.remove();
  });
  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.className = 'btn-secondary';
  dismiss.textContent = 'Later';
  dismiss.addEventListener('click', () => banner.remove());
  banner.append(text, button, dismiss);
  document.body.appendChild(banner);
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  let reloading = false;
  // On a first install the worker claiming the page also fires
  // controllerchange; that is not an update, so do not reload then.
  let hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) {
      hadController = true;
      return;
    }
    if (reloading) return;
    reloading = true;
    window.location.reload();
  });
  const register = async () => {
    try {
      // Resolved from this module, so the worker (and its scope)
      // always sits at the site root folder, wherever that is.
      const registration = await navigator.serviceWorker.register(
        new URL('../sw.js', import.meta.url),
      );
      if (registration.waiting && navigator.serviceWorker.controller) {
        offerUpdate(registration);
      }
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            offerUpdate(registration);
          }
        });
      });
      // Check for a newer worker on each visit, so updates are
      // offered promptly instead of on the browser's own schedule.
      registration.update().catch(() => {});
    } catch {
      // Offline support is a bonus; the site works without it.
    }
  };
  // This module top-level-awaits the language load, so by the time
  // this runs the window load event may already have fired — in that
  // case register now instead of waiting for a load that never comes.
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register);
}

// Camera capture for photo tools. On phones the normal file
// picker often opens Google Photos, and camera photos that were
// never backed up do not appear there — so a visitor cannot pick
// a photo they just took. Every file input that accepts images
// (image to PDF, compressor, editor, passport photo, OCR, the
// universal opener and the rest) therefore also gets a separate
// "Take photo" button. On phones it opens the camera directly
// through a capture="environment" input, which needs no account,
// no backup setting and no storage permission. Desktop browsers
// ignore the capture attribute and would just open the file
// picker, so on a computer the button opens a webcam view
// instead (live preview, Capture, Cancel) using getUserMedia;
// if there is no camera or permission is refused, it falls back
// to choosing a file. Either way the captured photo is handed to
// the tool's own input, so the tool works exactly as if the
// photo had been chosen from files. Choosing from files stays as
// it was. Inputs that only take PDFs, audio or other non-image
// files are left alone. Tools render their inputs at different
// times (some are static HTML, the hub builds its UI after
// load), so new inputs are watched for and enhanced as they
// appear.
function acceptsImages(input) {
  const accept = (input.getAttribute('accept') || '').toLowerCase();
  if (!accept || accept.includes('*/*') || accept.includes('image')) {
    return true;
  }
  return /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif|tiff?)\b/.test(accept);
}

function cameraLabel() {
  const label = t('common.takePhoto');
  return label === 'common.takePhoto' ? 'Take photo' : label;
}

// Phones and tablets honour capture="environment" and open the
// real camera app; desktop browsers ignore it. A coarse pointer
// with touch is the reliable sign of the first group — a laptop
// with a touchscreen still reports a fine primary pointer.
function prefersNativeCamera() {
  const coarse =
    typeof matchMedia === 'function' &&
    matchMedia('(pointer: coarse)').matches;
  const touch = (navigator.maxTouchPoints || 0) > 0;
  const mobileUa = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
  return (coarse && touch) || mobileUa;
}

function deliverPhotos(input, files) {
  if (!files.length) return false;
  try {
    const transfer = new DataTransfer();
    files.forEach((file) => transfer.items.add(file));
    input.files = transfer.files;
  } catch {
    // A browser too old to set input.files cannot receive the
    // photo this way; choosing from files still works there.
    return false;
  }
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

// One webcam dialog shared by every photo tool on the page.
let webcam = null;

function closeWebcam() {
  if (!webcam) return;
  webcam.stream?.getTracks().forEach((track) => track.stop());
  webcam.overlay.remove();
  document.removeEventListener('keydown', webcam.onKey, true);
  webcam = null;
}

function openWebcam(input, fallbackInput) {
  closeWebcam();

  const overlay = document.createElement('div');
  overlay.className = 'webcam-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', cameraLabel());
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;' +
    'justify-content:center;padding:16px;background:rgba(0,0,0,.72)';

  const card = document.createElement('div');
  card.style.cssText =
    'width:min(560px,100%);background:#111827;color:#f9fafb;border-radius:14px;' +
    'padding:16px;box-shadow:0 18px 50px rgba(0,0,0,.45);text-align:center';

  const title = document.createElement('p');
  title.textContent = cameraLabel();
  title.style.cssText = 'margin:0 0 12px;font-size:18px;font-weight:600';

  const video = document.createElement('video');
  video.autoplay = true;
  video.muted = true;
  video.playsInline = true;
  video.style.cssText =
    'width:100%;max-height:60vh;background:#000;border-radius:10px;display:block';

  const status = document.createElement('p');
  status.textContent = 'Starting your camera…';
  status.setAttribute('role', 'status');
  status.style.cssText = 'margin:12px 0 0;font-size:14px;opacity:.85';

  const row = document.createElement('div');
  row.style.cssText =
    'display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:14px';

  const captureBtn = document.createElement('button');
  captureBtn.type = 'button';
  captureBtn.className = 'btn-primary';
  captureBtn.textContent = 'Capture';
  captureBtn.disabled = true;

  const fileBtn = document.createElement('button');
  fileBtn.type = 'button';
  fileBtn.className = 'btn-secondary';
  fileBtn.textContent = 'Choose a file instead';
  fileBtn.hidden = true;

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn-secondary';
  cancelBtn.textContent = 'Cancel';

  row.append(captureBtn, fileBtn, cancelBtn);
  card.append(title, video, status, row);
  overlay.append(card);
  document.body.append(overlay);

  const state = { overlay, stream: null, onKey: null };
  webcam = state;
  state.onKey = (event) => {
    if (event.key === 'Escape') closeWebcam();
  };
  document.addEventListener('keydown', state.onKey, true);
  overlay.addEventListener('click', (event) => {
    event.stopPropagation();
    if (event.target === overlay) closeWebcam();
  });
  cancelBtn.addEventListener('click', closeWebcam);
  fileBtn.addEventListener('click', () => {
    closeWebcam();
    fallbackInput.click();
  });
  cancelBtn.focus();

  const showFallback = (message) => {
    status.textContent = message;
    captureBtn.hidden = true;
    fileBtn.hidden = false;
    fileBtn.focus();
  };

  if (!navigator.mediaDevices?.getUserMedia) {
    showFallback('This browser cannot open a camera here. You can choose a photo file instead.');
    return;
  }

  navigator.mediaDevices
    .getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
    .then((stream) => {
      if (webcam !== state) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      state.stream = stream;
      video.srcObject = stream;
      return video.play();
    })
    .then(() => {
      if (webcam !== state || !state.stream) return;
      status.textContent = 'Line up your photo, then tap Capture.';
      captureBtn.disabled = false;
      captureBtn.focus();
    })
    .catch(() => {
      if (webcam !== state) return;
      state.stream?.getTracks().forEach((track) => track.stop());
      state.stream = null;
      showFallback(
        'The camera could not be opened — it may be missing, busy, or permission was not allowed. You can choose a photo file instead.',
      );
    });

  captureBtn.addEventListener('click', () => {
    if (!video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          showFallback('That photo could not be saved. Please try again, or choose a photo file instead.');
          return;
        }
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const photo = new File([blob], `photo-${stamp}.jpg`, {
          type: 'image/jpeg',
          lastModified: Date.now(),
        });
        closeWebcam();
        deliverPhotos(input, [photo]);
      },
      'image/jpeg',
      0.92,
    );
  });
}

function addCameraButton(input) {
  if (input.dataset.cameraButton || input.hasAttribute('capture')) return;
  if (!acceptsImages(input)) return;
  input.dataset.cameraButton = '1';

  const capture = document.createElement('input');
  capture.type = 'file';
  capture.accept = 'image/*';
  capture.setAttribute('capture', 'environment');
  capture.hidden = true;
  capture.dataset.cameraButton = '1';
  capture.setAttribute('aria-hidden', 'true');
  capture.tabIndex = -1;

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn-secondary camera-btn';
  button.style.margin = '10px 4px 4px';
  button.textContent = cameraLabel();
  button.setAttribute('aria-label', cameraLabel());
  document.addEventListener('yourtool:language', () => {
    button.textContent = cameraLabel();
    button.setAttribute('aria-label', cameraLabel());
  });

  // The drop zone opens the file picker on any click inside it,
  // so neither this button nor the capture input may let a click
  // reach the zone, or the file picker would open over the camera.
  capture.addEventListener('click', (event) => event.stopPropagation());
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    // Phones open their camera app through the capture input.
    // Computers ignore that attribute, so they get the webcam
    // view, with the same input as the choose-a-file fallback.
    if (prefersNativeCamera()) capture.click();
    else openWebcam(input, capture);
  });

  capture.addEventListener('change', () => {
    const picked = [...capture.files];
    capture.value = '';
    deliverPhotos(input, picked);
  });

  const zone = input.closest('.drop-zone, .dropzone, .upload-zone, .file-drop');
  if (zone) {
    const list = zone.querySelector('.file-list');
    if (list) list.before(button, capture);
    else zone.append(button, capture);
  } else {
    const label = input.closest('label');
    (label || input).after(button, capture);
  }
}

function addCameraButtons() {
  document
    .querySelectorAll('input[type="file"]')
    .forEach(addCameraButton);
  // Hub tools and editors build their inputs after this module
  // runs; enhance each one as it is added to the page.
  let queued = false;
  const observer = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      document
        .querySelectorAll('input[type="file"]:not([data-camera-button])')
        .forEach(addCameraButton);
    });
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

await initI18n({ onThemeToggle: toggleTheme });
addBranding();
addCameraButtons();
// First-visit cookie notice (Accept/Decline). Analytics and ad
// code stay off until the visitor accepts; the choice is stored
// so the banner shows only once. This call was missing, so the
// banner never appeared and analytics never started.
showCookieBanner();
buildOfflineBanner();
watchInstallPrompt();
registerServiceWorker();

// Analytics, direct campaigns and ad-network slots all read the one
// config file. Each is off by default and independent: analytics
// needs a provider + id, a campaign needs its own enabled flag, and
// network ad code needs ads.enabled plus pasted slot code.
async function initFromConfig() {
  try {
    const { SITE_CONFIG } = await import('./site-config.js');
    initAnalytics(SITE_CONFIG.analytics);
    initCampaigns(SITE_CONFIG.ads);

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
    // Analytics and ads are optional; a config problem must never
    // break a tool.
  }
}
initFromConfig();
