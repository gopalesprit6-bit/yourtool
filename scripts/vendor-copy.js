// Copies the browser libraries out of node_modules into public/vendor/,
// so the tool pages can load them as plain ES modules with no bundler.
//
// Runs automatically after `npm install` (see the postinstall script).
// The vendor folder is gitignored — it is rebuilt on every install.

import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const vendorDir = join(root, 'public', 'vendor');

// [package path inside node_modules, file to publish as]
const files = [
  ['@cantoo/pdf-lib/dist/pdf-lib.esm.js', 'pdf-lib.esm.js'],
  ['pdfjs-dist/build/pdf.mjs', 'pdf.mjs'],
  ['pdfjs-dist/build/pdf.worker.mjs', 'pdf.worker.mjs'],
  // jszip ships no ESM build, so the UMD bundle is copied and loaded
  // with a plain <script> tag (window.JSZip) on the pages that need it.
  ['jszip/dist/jszip.min.js', 'jszip.min.js'],
  // Firebase compat builds: single-file UMD bundles, so the custom ad
  // panel loads them from our own origin instead of a CDN. The app
  // build must come first — firestore-compat needs window.firebase.
  ['firebase/firebase-app-compat.js', 'firebase-app-compat.js'],
  ['firebase/firebase-firestore-compat.js', 'firebase-firestore-compat.js'],
];

await mkdir(vendorDir, { recursive: true });

for (const [source, target] of files) {
  const from = join(root, 'node_modules', source);
  const to = join(vendorDir, target);
  await copyFile(from, to);
  console.log(`vendor: ${source} -> public/vendor/${target}`);
}

console.log('vendor: done');
