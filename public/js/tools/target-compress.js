// Compress a PDF towards a target size (100 KB / 200 KB / 500 KB / 1 MB)
// by trying lower quality settings until the result fits or quality runs out.
import { compressPdf } from '../pdf-ops.js';

const targetKB = Number(document.body.dataset.targetKb || 200);
const body = document.getElementById('panel-body');
const file = document.createElement('input');
file.type = 'file'; file.accept = '.pdf';
const label = document.createElement('label'); label.textContent = 'PDF file';
const out = document.createElement('output');
out.textContent = 'Pick a PDF. It stays on your device — nothing is uploaded.';
const btn = document.createElement('button');
btn.className = 'primary'; btn.type = 'button';
btn.textContent = 'Compress to under ' + (targetKB >= 1024 ? (targetKB / 1024) + ' MB' : targetKB + ' KB');
body.append(label, file, btn, out);

btn.onclick = async () => {
  const f = file.files[0];
  if (!f) { out.textContent = 'Please pick a PDF first.'; return; }
  if (f.size > 50 * 1024 * 1024) { out.textContent = 'That file is over 50 MB — too large for browser processing.'; return; }
  btn.disabled = true;
  try {
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (f.size <= targetKB * 1024) {
      out.textContent = 'Good news — this PDF is already ' + (f.size / 1024).toFixed(0) + ' KB, under the limit. No compression needed.';
      return;
    }
    let best = null;
    for (const q of [0.6, 0.45, 0.32, 0.22, 0.14, 0.08]) {
      out.textContent = 'Compressing… trying quality ' + Math.round(q * 100) + '%';
      const result = await compressPdf(bytes, q, (done, total) => {
        out.textContent = 'Compressing page ' + done + ' of ' + total + '…';
      });
      best = result;
      if (result.length <= targetKB * 1024) break;
    }
    const blob = new Blob([best], { type: 'application/pdf' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = f.name.replace(/\.pdf$/i, '') + '-' + targetKB + 'kb.pdf';
    document.body.append(a); a.click(); a.remove();
    const kb = (best.length / 1024).toFixed(0);
    out.textContent = best.length <= targetKB * 1024
      ? 'Done — ' + (f.size / 1024).toFixed(0) + ' KB became ' + kb + ' KB, under the limit.'
      : 'Smallest we could reach is ' + kb + ' KB — still above ' + targetKB + ' KB. Long or image-heavy PDFs may not shrink that far; try splitting it first.';
  } catch (e) {
    out.textContent = 'Could not compress that PDF. It may be password-protected, or the library did not load — check your connection.';
  } finally {
    btn.disabled = false;
  }
};
