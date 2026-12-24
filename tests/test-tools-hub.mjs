// Static checks for the Tools Hub batch. Reads files only; runs no server.
import { readFileSync, existsSync } from 'node:fs';
import assert from 'node:assert';

const hub = readFileSync(new URL('../public/tools-hub.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../public/js/tools-hub.js', import.meta.url), 'utf8');
const index = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');

assert.ok(existsSync(new URL('../public/css/tools-hub.css', import.meta.url)), 'hub css exists');
assert.ok(hub.includes('id="hub-search"'), 'hub has search');
assert.ok(hub.includes('id="hub-cats"'), 'hub has categories');
assert.ok(index.includes('/tools-hub.html'), 'homepage links to hub');

const toolIds = [...js.matchAll(/\{ id: '([a-z0-9-]+)', cat:/g)].map((m) => m[1]);
assert.ok(toolIds.length >= 15, `at least 15 tools, got ${toolIds.length}`);
assert.equal(new Set(toolIds).size, toolIds.length, 'tool ids are unique');
for (const needed of ['image-compress', 'image-convert', 'image-resize', 'password',
  'word-counter', 'json', 'unit', 'color-picker', 'case-converter', 'yt-title',
  'hashtag', 'invoice']) {
  assert.ok(toolIds.includes(needed), `missing tool ${needed}`);
}
// Existing PDF tools stay linked from the hub.
for (const href of ['/merge-pdf', '/split-pdf', '/compress-pdf', '/convert.html']) {
  assert.ok(js.includes(href), `hub links existing ${href}`);
}
// Local processing: no network calls in hub code.
assert.ok(!/fetch\(|XMLHttpRequest|WebSocket/.test(js), 'hub tools make no network calls');

console.log(`tools-hub: ${toolIds.length} tools OK`);
