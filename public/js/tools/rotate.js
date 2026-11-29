// Rotate tool page: rotates all pages, or just the ones listed.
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
import { parsePageList, rotatePdf } from '../pdf-ops.js';

const statusEl = document.getElementById('status');
const runBtn = document.getElementById('run-btn');

const picker = setupDropZone({
  zone: document.getElementById('drop-zone'),
  input: document.getElementById('file-input'),
  kinds: ['pdf'],
  onChange: (files) => {
    runBtn.disabled = files.length === 0 || isToolOff('rotate');
  },
});

enforceToolEnabled('rotate', runBtn, statusEl);

runBtn.addEventListener('click', async () => {
  const files = picker.getFiles();
  if (!files.length) return;
  const allowance = await checkToolUse('rotate');
  if (!allowance.allowed) {
    showUpgradePrompt(allowance);
    return;
  }
  runBtn.disabled = true;
  setStatus(statusEl, 'Rotating…');
  try {
    const bytes = await readFileBytes(files[0]);
    const rotation = Number(document.getElementById('degrees').value);
    const pagesText = document.getElementById('pages').value.trim();
    const pageNumbers = pagesText ? parsePageList(pagesText) : undefined;
    const out = await rotatePdf(bytes, rotation, pageNumbers);
    downloadBytes(out, 'rotated.pdf');
    setStatus(statusEl, 'Done — your rotated PDF has downloaded.', 'ok');
    reportEvent('rotate', true);
  } catch (err) {
    setStatus(statusEl, err.message, 'error');
    reportEvent('rotate', false);
  } finally {
    runBtn.disabled = picker.getFiles().length === 0;
  }
});

applyBrand();
