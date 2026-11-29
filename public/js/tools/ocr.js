// OCR page: uploads one image or PDF and shows the text it contains.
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
const resultEl = document.getElementById('result');
const textEl = document.getElementById('ocr-text');
const downloadBtn = document.getElementById('download-btn');
const langSelect = document.getElementById('lang-select');

const picker = setupDropZone({
  zone: document.getElementById('drop-zone'),
  input: document.getElementById('file-input'),
  kinds: ['pdf', 'image'],
  onChange: (files) => {
    runBtn.disabled = files.length !== 1;
  },
});

let lastText = '';
let lastName = '';

runBtn.addEventListener('click', async () => {
  const files = picker.getFiles();
  if (files.length !== 1) return;
  const file = files[0];
  if (file.size > MAX_BYTES) {
    setStatus(statusEl, 'That file is over the 25 MB limit.', 'error');
    return;
  }
  runBtn.disabled = true;
  setStatus(statusEl, 'Reading the text in your file…');
  try {
    const form = new FormData();
    form.append('file', file);
    form.append('lang', langSelect.value);
    const res = await fetch('/api/ocr', { method: 'POST', body: form });
    const body = await res.json();
    if (res.status === 429) {
      // Daily limit reached — the server says which upgrade applies.
      showUpgradePrompt({
        allowed: false,
        upgrade: body.upgrade || 'signup',
        limit: body.limit,
        message: body.error,
      });
      throw new Error(body.error || 'Daily limit reached for this tool');
    }
    if (!res.ok) throw new Error(body.error || 'Could not read any text');
    lastText = body.text || '';
    lastName = file.name.replace(/\.[^.]+$/, '') + '.txt';
    textEl.textContent = lastText || '(No text found in this file.)';
    resultEl.hidden = false;
    const pages = body.pages === 1 ? '1 page' : `${body.pages} pages`;
    setStatus(statusEl, `Done — read ${pages}.`, 'ok');
    reportEvent('ocr', true);
  } catch (err) {
    // A failed fetch throws TypeError ("Failed to fetch") — that is
    // the network being down, not a read error, so say so.
    setStatus(statusEl, err instanceof TypeError ? t('common.offline') : err.message, 'error');
    reportEvent('ocr', false);
  } finally {
    runBtn.disabled = picker.getFiles().length !== 1;
  }
});

downloadBtn.addEventListener('click', () => {
  downloadBlob(new Blob([lastText], { type: 'text/plain' }), lastName || 'ocr.txt');
});

applyBrand();
