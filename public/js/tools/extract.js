// Extract tool page: keeps only the listed pages, in the order listed.
import {
  applyBrand,
  checkToolUse,
  enforceToolEnabled,
  isToolOff,
  showUpgradePrompt,
  downloadBytes,
  readFileBytes,
  reportEvent,
  setStatus,
  setupDropZone,
} from '../common.js';
import { extractPdf, parsePageList } from '../pdf-ops.js';

const statusEl = document.getElementById('status');
const runBtn = document.getElementById('run-btn');

const picker = setupDropZone({
  zone: document.getElementById('drop-zone'),
  input: document.getElementById('file-input'),
  kinds: ['pdf'],
  onChange: (files) => {
    runBtn.disabled = files.length === 0 || isToolOff('extract');
  },
});

enforceToolEnabled('extract', runBtn, statusEl);

runBtn.addEventListener('click', async () => {
  const files = picker.getFiles();
  if (!files.length) return;
  const allowance = await checkToolUse('extract');
  if (!allowance.allowed) {
    showUpgradePrompt(allowance);
    return;
  }
  runBtn.disabled = true;
  setStatus(statusEl, 'Extracting pages…');
  try {
    const bytes = await readFileBytes(files[0]);
    const pages = parsePageList(document.getElementById('pages').value);
    const out = await extractPdf(bytes, pages);
    downloadBytes(out, 'extracted.pdf');
    setStatus(statusEl, 'Done — your extracted PDF has downloaded.', 'ok');
    reportEvent('extract', true);
  } catch (err) {
    setStatus(statusEl, err.message, 'error');
    reportEvent('extract', false);
  } finally {
    runBtn.disabled = picker.getFiles().length === 0;
  }
});

applyBrand();
