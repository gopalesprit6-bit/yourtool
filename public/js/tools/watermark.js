// Watermark tool page: stamps diagonal text on every page.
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
import { watermarkPdf } from '../pdf-ops.js';

const statusEl = document.getElementById('status');
const runBtn = document.getElementById('run-btn');
const opacityInput = document.getElementById('opacity');
const opacityValue = document.getElementById('opacity-value');

opacityInput.addEventListener('input', () => {
  opacityValue.textContent = `${Math.round(opacityInput.value * 100)}%`;
});

const picker = setupDropZone({
  zone: document.getElementById('drop-zone'),
  input: document.getElementById('file-input'),
  kinds: ['pdf'],
  onChange: (files) => {
    runBtn.disabled = files.length === 0 || isToolOff('watermark');
  },
});

enforceToolEnabled('watermark', runBtn, statusEl);

runBtn.addEventListener('click', async () => {
  const files = picker.getFiles();
  if (!files.length) return;
  const allowance = await checkToolUse('watermark');
  if (!allowance.allowed) {
    showUpgradePrompt(allowance);
    return;
  }
  runBtn.disabled = true;
  setStatus(statusEl, 'Adding the watermark…');
  try {
    const bytes = await readFileBytes(files[0]);
    const out = await watermarkPdf(bytes, document.getElementById('watermark-text').value, {
      opacity: Number(opacityInput.value),
      size: Number(document.getElementById('size').value) || 48,
    });
    downloadBytes(out, 'watermarked.pdf');
    setStatus(statusEl, 'Done — your watermarked PDF has downloaded.', 'ok');
    reportEvent('watermark', true);
  } catch (err) {
    setStatus(statusEl, err.message, 'error');
    reportEvent('watermark', false);
  } finally {
    runBtn.disabled = picker.getFiles().length === 0;
  }
});

applyBrand();
