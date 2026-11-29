// Split tool page: one output file per range, offered as download links.
// (Browsers often block several automatic downloads from one click,
// so the user downloads each part from its link instead.)
import {
  applyBrand,
  checkToolUse,
  enforceToolEnabled,
  isToolOff,
  showUpgradePrompt,
  readFileBytes,
  reportEvent,
  setStatus,
  setupDropZone,
} from '../common.js';
import { splitPdf } from '../pdf-ops.js';

const statusEl = document.getElementById('status');
const resultEl = document.getElementById('result');
const runBtn = document.getElementById('run-btn');

const picker = setupDropZone({
  zone: document.getElementById('drop-zone'),
  input: document.getElementById('file-input'),
  kinds: ['pdf'],
  onChange: (files) => {
    runBtn.disabled = files.length === 0 || isToolOff('split');
  },
});

enforceToolEnabled('split', runBtn, statusEl);

runBtn.addEventListener('click', async () => {
  const files = picker.getFiles();
  if (!files.length) return;
  const ranges = document.getElementById('ranges').value;
  const allowance = await checkToolUse('split');
  if (!allowance.allowed) {
    showUpgradePrompt(allowance);
    return;
  }
  runBtn.disabled = true;
  setStatus(statusEl, 'Splitting your PDF…');
  resultEl.hidden = true;
  resultEl.innerHTML = '';
  try {
    const bytes = await readFileBytes(files[0]);
    const parts = await splitPdf(bytes, ranges);
    const heading = document.createElement('p');
    heading.textContent = `${parts.length} file${parts.length > 1 ? 's' : ''} ready:`;
    resultEl.appendChild(heading);
    for (const part of parts) {
      const url = URL.createObjectURL(new Blob([part.bytes], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = part.name;
      link.textContent = part.name;
      const line = document.createElement('p');
      line.appendChild(link);
      resultEl.appendChild(line);
    }
    resultEl.hidden = false;
    setStatus(statusEl, 'Done — download the parts below.', 'ok');
    reportEvent('split', true);
  } catch (err) {
    setStatus(statusEl, err.message, 'error');
    reportEvent('split', false);
  } finally {
    runBtn.disabled = picker.getFiles().length === 0;
  }
});

applyBrand();
