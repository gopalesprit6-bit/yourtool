// Compress tool page: renders pages to JPEG and rebuilds a smaller PDF.
import {
  applyBrand,
  checkToolUse,
  enforceToolEnabled,
  isToolOff,
  showUpgradePrompt,
  downloadBytes,
  formatBytes,
  readFileBytes,
  reportEvent,
  setStatus,
  setupDropZone,
} from '../common.js';
import { compressPdf } from '../pdf-ops.js';

const statusEl = document.getElementById('status');
const runBtn = document.getElementById('run-btn');
const qualityInput = document.getElementById('quality');
const qualityValue = document.getElementById('quality-value');

qualityInput.addEventListener('input', () => {
  qualityValue.textContent = `${Math.round(qualityInput.value * 100)}%`;
});

const picker = setupDropZone({
  zone: document.getElementById('drop-zone'),
  input: document.getElementById('file-input'),
  kinds: ['pdf'],
  onChange: (files) => {
    runBtn.disabled = files.length === 0 || isToolOff('compress');
  },
});

enforceToolEnabled('compress', runBtn, statusEl);

runBtn.addEventListener('click', async () => {
  const files = picker.getFiles();
  if (!files.length) return;
  const allowance = await checkToolUse('compress');
  if (!allowance.allowed) {
    showUpgradePrompt(allowance);
    return;
  }
  runBtn.disabled = true;
  setStatus(statusEl, 'Compressing — this can take a few seconds for long PDFs…');
  try {
    const bytes = await readFileBytes(files[0]);
    const out = await compressPdf(bytes, Number(qualityInput.value), (done, total) => setStatus(statusEl, `Compressing page ${done} of ${total}…`));
    downloadBytes(out, 'compressed.pdf');
    setStatus(
      statusEl,
      `Done — ${formatBytes(files[0].size)} became ${formatBytes(out.length)}.`,
      'ok',
    );
    reportEvent('compress', true);
  } catch (err) {
    setStatus(statusEl, err.message, 'error');
    reportEvent('compress', false);
  } finally {
    runBtn.disabled = picker.getFiles().length === 0;
  }
});

applyBrand();
