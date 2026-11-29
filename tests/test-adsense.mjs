// AdSense client checks: the pure helpers from public/js/adsense.js
// (config normalising, page-type detection, slot picking, id
// validation). No browser, no network — the DOM parts (script
// loading, slot filling, consent gating) are covered by
// e2e/verify-ads.mjs instead. Exits non-zero if any check fails.
//
//   node tests/test-adsense.mjs

import {
  isPublisherId,
  isSlotId,
  normalizeAdConfig,
  pageTypeForPath,
  pickSlotId,
} from '../public/js/adsense.js';

const failures = [];
function check(name, actual, expected) {
  const passed = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(
    `${passed ? 'PASS' : 'FAIL'}  ${name} (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`,
  );
  if (!passed) failures.push(name);
}

// --- Publisher / slot ids -------------------------------------------
check('real publisher id ok', isPublisherId('ca-pub-1234567890123456'), true);
check('publisher id without prefix rejected', isPublisherId('1234567890123456'), false);
check('publisher id with letters rejected', isPublisherId('ca-pub-abc'), false);
check('empty publisher id rejected', isPublisherId(''), false);
check('publisher id with spaces trimmed', isPublisherId('  ca-pub-123  '), true);
check('non-string publisher id rejected', isPublisherId(123), false);
check('digits-only slot id ok', isSlotId('1234567890'), true);
check('slot id with letters rejected', isSlotId('slot-1'), false);
check('empty slot id rejected', isSlotId(''), false);

// --- Config normalising ---------------------------------------------
// A missing or misshaped /api/site answer means "ads off", never a crash.
check('null site -> all off/empty', normalizeAdConfig(null), {
  enabled: false,
  publisherId: '',
  autoAds: false,
  slotHome: '',
  slotTool: '',
  slotConvert: '',
  customHead: '',
  customBody: '',
});
check('empty site -> all off/empty', normalizeAdConfig({}), {
  enabled: false,
  publisherId: '',
  autoAds: false,
  slotHome: '',
  slotTool: '',
  slotConvert: '',
  customHead: '',
  customBody: '',
});
check('full config comes through', normalizeAdConfig({
  adsense: {
    enabled: true,
    publisherId: 'ca-pub-1234567890123456',
    autoAds: true,
    slotHome: '1111111111',
    slotTool: '2222222222',
    slotConvert: '3333333333',
  },
  customAdCode: { head: '<script src="https://example.com/a.js"></script>', body: '' },
}), {
  enabled: true,
  publisherId: 'ca-pub-1234567890123456',
  autoAds: true,
  slotHome: '1111111111',
  slotTool: '2222222222',
  slotConvert: '3333333333',
  customHead: '<script src="https://example.com/a.js"></script>',
  customBody: '',
});
// A bad publisher id or slot id is treated as "not set", not passed on.
check('bad publisher id -> empty', normalizeAdConfig({
  adsense: { enabled: true, publisherId: 'ca-pub-abc', slotTool: 'slot-1' },
}).publisherId, '');
check('bad slot id -> empty', normalizeAdConfig({
  adsense: { enabled: true, publisherId: 'ca-pub-123', slotTool: 'slot-1' },
}).slotTool, '');
check('enabled must be a real boolean', normalizeAdConfig({
  adsense: { enabled: 'yes', publisherId: 'ca-pub-123' },
}).enabled, false);
check('non-string custom code -> empty', normalizeAdConfig({
  customAdCode: { head: 42, body: null },
}).customHead, '');

// --- Page type --------------------------------------------------------
check('root is home', pageTypeForPath('/'), 'home');
check('index.html is home', pageTypeForPath('/index.html'), 'home');
check('tool page is tool', pageTypeForPath('/tools/merge.html'), 'tool');
check('converter family page is convert', pageTypeForPath('/tools/convert.html'), 'convert');
check('pretty pdf-to-word is convert', pageTypeForPath('/pdf-to-word'), 'convert');
check('pretty word-to-pdf is convert', pageTypeForPath('/word-to-pdf'), 'convert');
check('convert hub is tool (no slot there)', pageTypeForPath('/convert.html'), 'tool');
check('legal page is tool', pageTypeForPath('/privacy.html'), 'tool');
check('empty path is tool', pageTypeForPath(''), 'tool');

// --- Slot picking -----------------------------------------------------
const config = { slotHome: '111', slotTool: '222', slotConvert: '333' };
check('home picks home slot', pickSlotId('home', config), '111');
check('tool picks tool slot', pickSlotId('tool', config), '222');
check('convert picks convert slot', pickSlotId('convert', config), '333');
// A missing slot for the page type falls back to the tool slot.
check('home without home slot falls back to tool', pickSlotId('home', { slotHome: '', slotTool: '222', slotConvert: '' }), '222');
check('convert without convert slot falls back to tool', pickSlotId('convert', { slotHome: '', slotTool: '222', slotConvert: '' }), '222');
// With no slot id at all, nothing is picked — the slot stays hidden.
check('no slots at all -> empty', pickSlotId('home', { slotHome: '', slotTool: '', slotConvert: '' }), '');

if (failures.length > 0) {
  console.log(`\nadsense: ${failures.length} failure(s): ${failures.join(', ')}`);
  process.exit(1);
}
console.log('\nadsense: all checks passed.');
