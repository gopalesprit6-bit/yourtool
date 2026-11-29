// Unlock tool page: removes the password from a protected PDF.
// Leave the password blank for a PDF that only has owner restrictions.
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
import { unlockPdf } from '../pdf-ops.js';

const statusEl = document.getElementById('status');
const runBtn = document.getElementById('run-btn');

const picker = setupDropZone({
  zone: document.getElementById('drop-zone'),
  input: document.getElementById('file-input'),
  kinds: ['pdf'],
  onChange: (files) => {
    runBtn.disabled = files.length === 0 || isToolOff('unlock');
  },
});

enforceToolEnabled('unlock', runBtn, statusEl);

runBtn.addEventListener('click', async () => {
  const files = picker.getFiles();
  if (!files.length) return;
  const allowance = await checkToolUse('unlock');
  if (!allowance.allowed) {
    showUpgradePrompt(allowance);
    return;
  }
  runBtn.disabled = true;
  setStatus(statusEl, 'Unlocking your PDF…');
  try {
    const bytes = await readFileBytes(files[0]);
    const password = document.getElementById('password').value || undefined;
    const out = await unlockPdf(bytes, password);
    downloadBytes(out, 'unlocked.pdf');
    setStatus(statusEl, 'Done — your unlocked PDF has downloaded.', 'ok');
    reportEvent('unlock', true);
  } catch (err) {
    setStatus(statusEl, err.message, 'error');
    reportEvent('unlock', false);
  } finally {
    runBtn.disabled = picker.getFiles().length === 0;
  }
});

applyBrand();
