// Protect tool page: encrypts the PDF with AES-256. The password is only
// used in the browser to encrypt — it is never sent anywhere.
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
  showToast,
} from '../common.js';
import { protectPdf } from '../pdf-ops.js';

const statusEl = document.getElementById('status');
const runBtn = document.getElementById('run-btn');

const picker = setupDropZone({
  zone: document.getElementById('drop-zone'),
  input: document.getElementById('file-input'),
  kinds: ['pdf'],
  onChange: (files) => {
    runBtn.disabled = files.length === 0 || isToolOff('protect');
  },
});

enforceToolEnabled('protect', runBtn, statusEl);

runBtn.addEventListener('click', async () => {
  const files = picker.getFiles();
  if (!files.length) return;
  const userPassword = document.getElementById('user-password').value;
  const ownerPassword = document.getElementById('owner-password').value;
  if (!userPassword) {
    showToast('Enter a password first.', 'error');
    return;
  }
  const allowance = await checkToolUse('protect');
  if (!allowance.allowed) {
    showUpgradePrompt(allowance);
    return;
  }
  runBtn.disabled = true;
  setStatus(statusEl, 'Protecting your PDF…');
  try {
    const bytes = await readFileBytes(files[0]);
    const out = await protectPdf(bytes, userPassword, ownerPassword || undefined);
    downloadBytes(out, 'protected.pdf');
    setStatus(statusEl, 'Done — your protected PDF has downloaded.', 'ok');
    reportEvent('protect', true);
  } catch (err) {
    setStatus(statusEl, err.message, 'error');
    reportEvent('protect', false);
  } finally {
    runBtn.disabled = picker.getFiles().length === 0;
  }
});

applyBrand();
