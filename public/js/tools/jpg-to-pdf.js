// JPG to PDF tool page: one A4 page per image, in the order listed.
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
import { jpgToPdf } from '../pdf-ops.js';

const statusEl = document.getElementById('status');
const runBtn = document.getElementById('run-btn');

const picker = setupDropZone({
  zone: document.getElementById('drop-zone'),
  input: document.getElementById('file-input'),
  kinds: ['image'],
  multiple: true,
  reorderable: true,
  onChange: (files) => {
    runBtn.disabled = files.length === 0 || isToolOff('jpg-to-pdf');
  },
});

enforceToolEnabled('jpg-to-pdf', runBtn, statusEl);

runBtn.addEventListener('click', async () => {
  const files = picker.getFiles();
  if (!files.length) return;
  const allowance = await checkToolUse('jpg-to-pdf');
  if (!allowance.allowed) {
    showUpgradePrompt(allowance);
    return;
  }
  runBtn.disabled = true;
  setStatus(statusEl, 'Building your PDF…');
  try {
    const bytes = await Promise.all(files.map(readFileBytes));
    const out = await jpgToPdf(bytes);
    downloadBytes(out, 'images.pdf');
    setStatus(statusEl, 'Done — your PDF has downloaded.', 'ok');
    reportEvent('jpg-to-pdf', true);
  } catch (err) {
    setStatus(statusEl, err.message, 'error');
    reportEvent('jpg-to-pdf', false);
  } finally {
    runBtn.disabled = picker.getFiles().length === 0;
  }
});

applyBrand();
