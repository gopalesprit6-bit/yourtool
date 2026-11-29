// Page numbers tool page: stamps "N" or "N / total" at the bottom of each page.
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
import { addPageNumbers } from '../pdf-ops.js';

const statusEl = document.getElementById('status');
const runBtn = document.getElementById('run-btn');

const picker = setupDropZone({
  zone: document.getElementById('drop-zone'),
  input: document.getElementById('file-input'),
  kinds: ['pdf'],
  onChange: (files) => {
    runBtn.disabled = files.length === 0 || isToolOff('page-numbers');
  },
});

enforceToolEnabled('page-numbers', runBtn, statusEl);

runBtn.addEventListener('click', async () => {
  const files = picker.getFiles();
  if (!files.length) return;
  const allowance = await checkToolUse('page-numbers');
  if (!allowance.allowed) {
    showUpgradePrompt(allowance);
    return;
  }
  runBtn.disabled = true;
  setStatus(statusEl, 'Adding page numbers…');
  try {
    const bytes = await readFileBytes(files[0]);
    const out = await addPageNumbers(bytes, document.getElementById('format').value);
    downloadBytes(out, 'numbered.pdf');
    setStatus(statusEl, 'Done — your numbered PDF has downloaded.', 'ok');
    reportEvent('page-numbers', true);
  } catch (err) {
    setStatus(statusEl, err.message, 'error');
    reportEvent('page-numbers', false);
  } finally {
    runBtn.disabled = picker.getFiles().length === 0;
  }
});

applyBrand();
