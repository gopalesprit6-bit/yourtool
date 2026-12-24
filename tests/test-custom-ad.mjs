// Custom ad checks: the Firestore document validator and the config
// check from public/js/custom-ad.js. Pure functions — no browser, no
// Firebase needed. Exits non-zero if any check fails.
//
//   node tests/test-custom-ad.mjs

import { isConfigured, normalizeAd } from '../public/js/custom-ad.js';
import { FIREBASE_CONFIG } from '../public/js/firebase-config.js';

const failures = [];
function check(name, actual, expected) {
  const passed = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(
    `${passed ? 'PASS' : 'FAIL'}  ${name} (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`,
  );
  if (!passed) failures.push(name);
}

// No document, or not an object, means no ad.
check('null document -> null', normalizeAd(null), null);
check('undefined document -> null', normalizeAd(undefined), null);
check('empty document -> null', normalizeAd({}), null);

// A disabled ad never shows, even with a good media URL.
check(
  'disabled ad -> null',
  normalizeAd({ enabled: false, mediaUrl: 'https://example.com/poster.jpg' }),
  null,
);

// A missing or non-https media URL never shows.
check('no mediaUrl -> null', normalizeAd({ enabled: true }), null);
check(
  'http mediaUrl -> null',
  normalizeAd({ enabled: true, mediaUrl: 'http://example.com/poster.jpg' }),
  null,
);
check(
  'non-URL mediaUrl -> null',
  normalizeAd({ enabled: true, mediaUrl: 'poster.jpg' }),
  null,
);

// A good image ad comes through cleaned up.
check('valid image ad', normalizeAd({
  enabled: true,
  type: 'image',
  mediaUrl: '  https://example.com/poster.jpg  ',
  linkUrl: 'https://example.com/shop',
  title: '  Summer sale  ',
}), {
  type: 'image',
  mediaUrl: 'https://example.com/poster.jpg',
  linkUrl: 'https://example.com/shop',
  title: 'Summer sale',
});

// Video is kept as video; anything else falls back to image.
check('video type kept', normalizeAd({
  enabled: true,
  type: 'video',
  mediaUrl: 'https://example.com/ad.mp4',
}).type, 'video');
check('unknown type falls back to image', normalizeAd({
  enabled: true,
  type: 'banner',
  mediaUrl: 'https://example.com/poster.jpg',
}).type, 'image');

// A bad or missing link just means no link — the ad still shows.
check('bad linkUrl -> empty', normalizeAd({
  enabled: true,
  mediaUrl: 'https://example.com/poster.jpg',
  linkUrl: 'not-a-url',
}).linkUrl, '');
check('missing linkUrl -> empty', normalizeAd({
  enabled: true,
  mediaUrl: 'https://example.com/poster.jpg',
}).linkUrl, '');

// Titles are trimmed and capped so a long title cannot blow up the page.
check(
  'title capped at 120 chars',
  normalizeAd({
    enabled: true,
    mediaUrl: 'https://example.com/poster.jpg',
    title: 'x'.repeat(200),
  }).title.length,
  120,
);

// Config: placeholder values count as "not set up yet".
check('placeholder config -> not configured', isConfigured({
  apiKey: 'YOUR_API_KEY',
  authDomain: 'YOUR_PROJECT_ID.firebaseapp.com',
  projectId: 'YOUR_PROJECT_ID',
  storageBucket: 'YOUR_PROJECT_ID.appspot.com',
  messagingSenderId: 'YOUR_SENDER_ID',
  appId: 'YOUR_APP_ID',
}), false);
// The live file now holds the real project, so it counts as configured.
check('live config -> configured', isConfigured(FIREBASE_CONFIG), true);
check('empty config -> not configured', isConfigured({}), false);
check('empty projectId -> not configured', isConfigured({ projectId: '' }), false);
check('real-looking config -> configured', isConfigured({ projectId: 'yourtool' }), true);

if (failures.length > 0) {
  console.log(`\ncustom-ad: ${failures.length} failure(s): ${failures.join(', ')}`);
  process.exit(1);
}
console.log('\ncustom-ad: all checks passed.');
