// PDF to JPG tool page: renders every page to JPEG and zips the images.
// JSZip ships no ESM build, so it is loaded as a classic script —
// only when the tool actually runs, not on page load.
let zipPromise = null;
function loadZip() {
  if (window.JSZip) return Promise.resolve(window.JSZip);
  if (!zipPromise) {
    zipPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/jszip@3.10.2/dist/jszip.min.js';
      script.onload = () => resolve(window.JSZip);
      script.onerror = () => { zipPromise = null; reject(new Error('Could not load the ZIP library. Check your connection and try again.')); };
      document.head.appendChild(script);
    });
  }
  return zipPromise;
}
import {
  applyBrand,
  checkToolUse,
  enforceToolEnabled,
  isToolOff,
  showUpgradePrompt,
  downloadBlob,
  readFileBytes,
  reportEvent,
  setStatus,
  setupDropZone,
} from '../common.js';
import { pdfToJpg } from '../pdf-ops.js';

const statusEl = document.getElementById('status');
const runBtn = document.getElementById('run-btn');

const picker = setupDropZone({
  zone: document.getElementById('drop-zone'),
  input: document.getElementById('file-input'),
  kinds: ['pdf'],
  onChange: (files) => {
    runBtn.disabled = files.length === 0 || isToolOff('pdf-to-jpg');
  },
});

enforceToolEnabled('pdf-to-jpg', runBtn, statusEl);

runBtn.addEventListener('click', async () => {
  const files = picker.getFiles();
  if (!files.length) return;
  const allowance = await checkToolUse('pdf-to-jpg');
  if (!allowance.allowed) {
    showUpgradePrompt(allowance);
    return;
  }
  runBtn.disabled = true;
  setStatus(statusEl, 'Rendering pages to JPG…');
  try {
    const bytes = await readFileBytes(files[0]);
    const pages = await pdfToJpg(bytes, 2, (done, total) =>
      setStatus(statusEl, `Rendering page ${done} of ${total}…`));
    const JSZip = await loadZip();
    const zip = new JSZip();
    for (const { page, blob } of pages) {
      zip.file(`page-${page}.jpg`, blob);
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(zipBlob, 'pdf-images.zip');
    setStatus(statusEl, `Done — ${pages.length} JPGs zipped and downloaded.`, 'ok');
    reportEvent('pdf-to-jpg', true);
  } catch (err) {
    setStatus(statusEl, err.message, 'error');
    reportEvent('pdf-to-jpg', false);
  } finally {
    runBtn.disabled = picker.getFiles().length === 0;
  }
});

applyBrand();
