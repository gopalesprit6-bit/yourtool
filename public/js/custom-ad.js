// Custom ad panel: shows Gopal's own poster or video, controlled from
// Firebase. The ad is one Firestore document — collection "site",
// document "ads" — with these fields:
//
//   enabled  boolean   turn the ad on or off
//   type     "image" | "video"
//   mediaUrl string    public URL of the poster image or video file
//   linkUrl  string    where a click goes (may be empty)
//   title    string    short label for the ad (alt text / caption)
//
// The panel stays hidden unless the document exists, is enabled, and
// has a usable media URL. Anything missing or wrong means no ad at
// all — never an empty box, and never an error shown to the visitor.
//
// The Firebase SDK is vendored, not loaded from a CDN: the compat
// builds live in public/vendor/ (copied there by scripts/vendor-copy.js
// on npm install), so the panel works even where Google's CDN is
// unreachable. The pages load firebase-app-compat.js and then
// firebase-firestore-compat.js before this file.

import { FIREBASE_CONFIG } from './firebase-config.js';

// True when the config holds a real project. The live config in
// firebase-config.js points at the pdfkaro-4d9c3 project, so this is
// true on the live site; it is false only if the config is ever
// cleared back to empty values.
export function isConfigured(config = FIREBASE_CONFIG) {
  return (
    config &&
    typeof config.projectId === 'string' &&
    config.projectId !== '' &&
    config.projectId !== 'YOUR_PROJECT_ID'
  );
}

// Checks one ad document and returns a clean copy, or null when the
// ad must not be shown. Keeps bad data (wrong type, non-https media)
// from ever reaching the page.
export function normalizeAd(data) {
  if (!data || typeof data !== 'object') return null;
  if (data.enabled !== true) return null;
  const type = data.type === 'video' ? 'video' : 'image';
  if (typeof data.mediaUrl !== 'string') return null;
  const mediaUrl = data.mediaUrl.trim();
  if (!/^https:\/\//.test(mediaUrl)) return null;
  let linkUrl = '';
  if (typeof data.linkUrl === 'string' && /^https?:\/\//.test(data.linkUrl.trim())) {
    linkUrl = data.linkUrl.trim();
  }
  const title = typeof data.title === 'string' ? data.title.trim().slice(0, 120) : '';
  return { type, mediaUrl, linkUrl, title };
}

// Builds the ad element: a small "Ad" label over the media, wrapped
// in a link when the ad has one. Video plays muted on a loop.
export function buildAdElement(ad) {
  const card = document.createElement('figure');
  card.className = 'custom-ad-card';
  const badge = document.createElement('span');
  badge.className = 'custom-ad-badge';
  badge.textContent = 'Ad';
  card.appendChild(badge);

  let media;
  if (ad.type === 'video') {
    media = document.createElement('video');
    media.src = ad.mediaUrl;
    media.autoplay = true;
    media.muted = true;
    media.loop = true;
    media.playsInline = true;
    media.setAttribute('aria-label', ad.title || 'Advertisement');
  } else {
    media = document.createElement('img');
    media.src = ad.mediaUrl;
    media.alt = ad.title || 'Advertisement';
    media.loading = 'lazy';
  }
  card.appendChild(media);

  if (ad.linkUrl) {
    const link = document.createElement('a');
    link.href = ad.linkUrl;
    link.target = '_blank';
    link.rel = 'sponsored noopener';
    link.appendChild(card);
    return link;
  }
  return card;
}

async function loadAd() {
  if (!isConfigured()) return null;
  const firebase = window.firebase;
  if (!firebase || !firebase.firestore) return null;
  if (!firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG);
  const snapshot = await firebase.firestore().collection('site').doc('ads').get();
  if (!snapshot.exists) return null;
  return normalizeAd(snapshot.data());
}

// Fills every .custom-ad slot on the page. Runs once on load; a slot
// with no ad stays hidden, so a disabled ad leaves no trace.
async function showCustomAd() {
  const slots = document.querySelectorAll('.custom-ad');
  if (slots.length === 0) return;
  let ad = null;
  try {
    ad = await loadAd();
  } catch {
    // Firebase unreachable, bad config, no permission — the page works
    // fine without an ad, so swallow the error and stay hidden.
    ad = null;
  }
  if (!ad) return;
  for (const slot of slots) {
    slot.replaceChildren(buildAdElement(ad));
    slot.hidden = false;
  }
}

// Only auto-run in a browser. Importing this file from Node (tests)
// just gives the helpers above.
if (typeof document !== 'undefined') {
  showCustomAd();
}
