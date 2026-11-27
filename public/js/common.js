// Shared helpers for every tool page: file picking, downloads, toasts,
// and anonymous usage reporting. No file content ever leaves the browser.

export const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50 MB per file

const ACCEPTED = {
  pdf: ['application/pdf', '.pdf'],
  image: ['image/jpeg', 'image/png', '.jpg', '.jpeg', '.png'],
};

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function readFileBytes(file) {
  const buffer = await file.arrayBuffer();
  return new Uint8Array(buffer);
}

function fileMatches(file, kinds) {
  const wanted = kinds.flatMap((kind) => ACCEPTED[kind] || []);
  const name = file.name.toLowerCase();
  return wanted.some((entry) =>
    entry.startsWith('.') ? name.endsWith(entry) : file.type === entry,
  );
}

// Wires up a drop zone + hidden file input. Returns a small controller:
// getFiles() for the current selection, clear() to reset it.
// onChange is called whenever the selection changes (e.g. to enable the
// run button). Rejected files are reported with a toast, not silently dropped.
export function setupDropZone({ zone, input, kinds = ['pdf'], multiple = false, reorderable = false, onChange }) {
  let files = [];

  function renderList() {
    const list = zone.querySelector('.file-list');
    if (!list) return;
    list.innerHTML = '';
    files.forEach((file, index) => {
      const item = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = `${file.name} (${formatBytes(file.size)})`;
      item.appendChild(label);
      if (reorderable && files.length > 1) {
        for (const [symbol, delta] of [['↑', -1], ['↓', 1]]) {
          const move = document.createElement('button');
          move.type = 'button';
          move.textContent = symbol;
          move.setAttribute('aria-label', delta < 0 ? 'Move up' : 'Move down');
          move.disabled = (delta < 0 && index === 0) || (delta > 0 && index === files.length - 1);
          move.addEventListener('click', (event) => {
            event.stopPropagation();
            const next = index + delta;
            [files[index], files[next]] = [files[next], files[index]];
            renderList();
            onChange?.(files);
          });
          item.appendChild(move);
        }
      }
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = 'Remove';
      remove.addEventListener('click', (event) => {
        event.stopPropagation();
        files.splice(index, 1);
        renderList();
        onChange?.(files);
      });
      item.append(remove);
      list.appendChild(item);
    });
  }

  function addFiles(picked) {
    const fresh = [];
    for (const file of picked) {
      if (!fileMatches(file, kinds)) {
        showToast(`"${file.name}" is not a supported file type here.`, 'error');
        continue;
      }
      if (file.size > MAX_FILE_SIZE) {
        showToast(`"${file.name}" is over the 50 MB limit.`, 'error');
        continue;
      }
      fresh.push(file);
    }
    files = multiple ? [...files, ...fresh] : fresh.slice(0, 1);
    renderList();
    onChange?.(files);
  }

  zone.addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    addFiles(input.files);
    input.value = '';
  });

  for (const eventName of ['dragenter', 'dragover']) {
    zone.addEventListener(eventName, (event) => {
      event.preventDefault();
      zone.classList.add('dragging');
    });
  }
  for (const eventName of ['dragleave', 'drop']) {
    zone.addEventListener(eventName, (event) => {
      event.preventDefault();
      zone.classList.remove('dragging');
    });
  }
  zone.addEventListener('drop', (event) => addFiles(event.dataTransfer.files));

  return {
    getFiles: () => [...files],
    clear() {
      files = [];
      renderList();
      onChange?.(files);
    },
  };
}

export function downloadBytes(bytes, filename) {
  const blob = new Blob([bytes], { type: 'application/pdf' });
  downloadBlob(blob, filename);
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

let toastTimer = null;

export function showToast(message, kind = 'info') {
  document.querySelector('.toast')?.remove();
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  if (kind === 'error') toast.style.background = '#b3261e';
  document.body.appendChild(toast);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.remove(), 4000);
}

export function setStatus(element, message, kind = '') {
  if (!element) return;
  element.textContent = message;
  element.className = `status ${kind}`.trim();
}

// Anonymous usage ping: only the tool name and whether it worked.
// No file names, sizes, or content are ever sent. Fire-and-forget —
// a failed ping must never block the tool or show an error to the user.
export function reportEvent(tool, ok) {
  try {
    fetch('/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool, ok: !!ok }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Reporting is best-effort; ignore everything.
  }
}

// Asks the server how many uses of this tool are left today, and
// records one use when there is allowance. Called by the browser
// tools BEFORE they run — a tool that has hit its limit never starts.
// The server-side tools (PDF to Word, OCR) enforce this themselves,
// so they do not call this. A failed ping never blocks a tool: the
// tools work locally, and the server tools still enforce their own
// limits when the file reaches them.
export async function checkToolUse(tool) {
  try {
    const res = await fetch(`/api/use/${tool}`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return { allowed: true, remaining: data.remaining, limit: data.limit };
    return {
      allowed: false,
      upgrade: data.upgrade || 'signup',
      limit: data.limit,
      message: data.error || 'Daily limit reached for this tool.',
    };
  } catch {
    return { allowed: true };
  }
}

// Shows a dismissible banner with the right next step: sign up free
// (anonymous visitors, 5 uses a day) or go Premium (free accounts,
// 15 uses a day). Placed under the status line when the page has one,
// otherwise at the top of the page.
export function showUpgradePrompt(allowance) {
  document.querySelector('.upgrade-banner')?.remove();
  const banner = document.createElement('div');
  banner.className = 'upgrade-banner';
  const text = document.createElement('p');
  const action = document.createElement('a');
  action.className = 'btn-primary';
  if (allowance.upgrade === 'premium') {
    text.textContent =
      "You've used today's free uses of this tool. Go Premium for 100 uses a day — ₹99 a month or ₹799 a year.";
    action.href = '/account.html#pricing';
    action.textContent = 'Go Premium';
  } else {
    text.textContent =
      "You've used today's 5 free uses of this tool. Sign up free — it takes a minute — for 15 uses a day.";
    action.href = '/signup.html';
    action.textContent = 'Sign up free';
  }
  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.className = 'dismiss';
  dismiss.setAttribute('aria-label', 'Dismiss');
  dismiss.textContent = '✕';
  dismiss.addEventListener('click', () => banner.remove());
  banner.append(text, action, dismiss);
  const status = document.getElementById('status');
  if (status && status.parentNode) status.parentNode.insertBefore(banner, status.nextSibling);
  else document.querySelector('main')?.prepend(banner);
}

// Who is signed in right now, or null. Used by the account page and
// by the header, which shows "Account" either way and the user's name
// once they are in.
export async function fetchMe() {
  try {
    const res = await fetch('/api/auth/me');
    if (!res.ok) return null;
    const data = await res.json();
    return data.signedIn ? data : null;
  } catch {
    return null;
  }
}

// Fills in the brand name/tagline from the server. Pages ship with
// {{BRAND_NAME}} placeholders that the server replaces at serve time;
// this covers anything rendered after load. It also shows the ad slots
// when the admin has switched ads on (they stay hidden otherwise).
export async function applyBrand() {
  try {
    const response = await fetch('/api/site');
    if (!response.ok) return;
    const site = await response.json();
    document.querySelectorAll('[data-brand-name]').forEach((el) => {
      el.textContent = site.name || el.textContent;
    });
    document.querySelectorAll('[data-brand-tagline]').forEach((el) => {
      el.textContent = site.tagline || el.textContent;
    });
    document.querySelectorAll('.ad-slot').forEach((el) => {
      el.hidden = !site.adsEnabled;
    });
    if (site.name) document.title = document.title.replace('{{BRAND_NAME}}', site.name);
  } catch {
    // Brand is cosmetic; the page works without it.
  }
}
