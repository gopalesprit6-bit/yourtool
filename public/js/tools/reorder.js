// Reorder tool page: rebuilds the PDF in the page order listed.
// Pages left out of the list are deleted.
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
import { parsePageList, reorderPdf } from '../pdf-ops.js';

const statusEl = document.getElementById('status');
const runBtn = document.getElementById('run-btn');

const picker = setupDropZone({
  zone: document.getElementById('drop-zone'),
  input: document.getElementById('file-input'),
  kinds: ['pdf'],
  onChange: (files) => {
    runBtn.disabled = files.length === 0 || isToolOff('reorder');
  },
});

enforceToolEnabled('reorder', runBtn, statusEl);

runBtn.addEventListener('click', async () => {
  const files = picker.getFiles();
  if (!files.length) return;
  const allowance = await checkToolUse('reorder');
  if (!allowance.allowed) {
    showUpgradePrompt(allowance);
    return;
  }
  runBtn.disabled = true;
  setStatus(statusEl, 'Reordering pages…');
  try {
    const bytes = await readFileBytes(files[0]);
    const order = parsePageList(document.getElementById('order').value);
    const out = await reorderPdf(bytes, order);
    downloadBytes(out, 'reordered.pdf');
    setStatus(statusEl, 'Done — your reordered PDF has downloaded.', 'ok');
    reportEvent('reorder', true);
  } catch (err) {
    setStatus(statusEl, err.message, 'error');
    reportEvent('reorder', false);
  } finally {
    runBtn.disabled = picker.getFiles().length === 0;
  }
});

applyBrand();
