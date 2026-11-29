// PDF to Word page: uploads one PDF and downloads the converted .docx.
import {
  applyBrand,
  downloadBlob,
  reportEvent,
  setStatus,
  setupDropZone,
  showUpgradePrompt,
} from '../common.js';
import { t } from '../i18n.js';

const MAX_BYTES = 25 * 1024 * 1024; // 25 MB, same as the server limit

const statusEl = document.getElementById('status');
const runBtn = document.getElementById('run-btn');

const picker = setupDropZone({
  zone: document.getElementById('drop-zone'),
  input: document.getElementById('file-input'),
  kinds: ['pdf'],
  onChange: (files) => {
    runBtn.disabled = files.length !== 1;
  },
});

runBtn.addEventListener('click', async () => {
  const files = picker.getFiles();
  if (files.length !== 1) return;
  const file = files[0];
  if (file.size > MAX_BYTES) {
    setStatus(statusEl, 'That file is over the 25 MB limit.', 'error');
    return;
  }
  runBtn.disabled = true;
  setStatus(statusEl, 'Converting your PDF…');
  try {
    const form = new FormData();
    form.append('file', file);
    const res = await fetch('/api/convert/pdf-to-word', { method: 'POST', body: form });
    if (res.status === 429) {
      // Daily limit reached — the server says which upgrade applies.
      const body = await res.json().catch(() => ({}));
      showUpgradePrompt({
        allowed: false,
        upgrade: body.upgrade || 'signup',
        limit: body.limit,
        message: body.error,
      });
      setStatus(statusEl, body.error || 'Daily limit reached for this tool.', 'error');
      reportEvent('pdf-to-word', false);
      return;
    }
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || 'Conversion failed');
    }
    const blob = await res.blob();
    downloadBlob(blob, file.name.replace(/\.pdf$/i, '') + '.docx');
    setStatus(statusEl, 'Done — your Word document has downloaded.', 'ok');
    reportEvent('pdf-to-word', true);
  } catch (err) {
    // A failed fetch throws TypeError ("Failed to fetch") — that is
    // the network being down, not a conversion error, so say so.
    setStatus(statusEl, err instanceof TypeError ? t('common.offline') : err.message, 'error');
    reportEvent('pdf-to-word', false);
  } finally {
    runBtn.disabled = picker.getFiles().length !== 1;
  }
});

applyBrand();
