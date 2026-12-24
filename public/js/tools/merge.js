// Merge tool page: wires the drop zone to mergePdfs and downloads the result.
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
import { mergePdfs } from '../pdf-ops.js';

const statusEl = document.getElementById('status');
const runBtn = document.getElementById('run-btn');

const picker = setupDropZone({
  zone: document.getElementById('drop-zone'),
  input: document.getElementById('file-input'),
  kinds: ['pdf'],
  multiple: true,
  reorderable: true,
  onChange: (files) => {
    runBtn.disabled = files.length < 2 || isToolOff('merge');
  },
});

enforceToolEnabled('merge', runBtn, statusEl);

runBtn.addEventListener('click', async () => {
  const files = picker.getFiles();
  if (files.length < 2) return;
  const allowance = await checkToolUse('merge');
  if (!allowance.allowed) {
    showUpgradePrompt(allowance);
    return;
  }
  runBtn.disabled = true;
  setStatus(statusEl, 'Merging your PDFs…');
  try {
    const bytes = await Promise.all(files.map(readFileBytes));
    const out = await mergePdfs(bytes, (done, total) => setStatus(statusEl, `Merging file ${done} of ${total}…`));
    downloadBytes(out, 'merged.pdf');
    setStatus(statusEl, 'Done — your merged PDF has downloaded.', 'ok');
    reportEvent('merge', true);
  } catch (err) {
    setStatus(statusEl, err.message, 'error');
    reportEvent('merge', false);
  } finally {
    runBtn.disabled = picker.getFiles().length < 2;
  }
});

applyBrand();
