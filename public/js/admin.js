// Admin dashboard: loads stats, tools and settings, and wires up the
// toggles and the change-password form. Every request goes to /api/admin/*
// with the session cookie (credentials: 'same-origin'). A 401 means the
// session is gone, so the dashboard sends the admin back to sign in.
async function api(path, options = {}) {
  const res = await fetch(`/api/admin${path}`, { credentials: 'same-origin', ...options });
  if (res.status === 401) {
    window.location.href = '/admin/login.html';
    throw new Error('Signed out');
  }
  return res;
}

function showRate(rate) {
  if (rate === null || rate === undefined) return '—';
  return `${Math.round(rate * 100)}%`;
}

async function loadStats() {
  const res = await api('/stats');
  const stats = await res.json();
  const sum = (counts) => Object.values(counts).reduce((total, n) => total + n, 0);
  document.getElementById('total-uses').textContent = stats.totalEvents;
  document.getElementById('week-uses').textContent = sum(stats.last7Days);
  document.getElementById('month-uses').textContent = sum(stats.last30Days);

  const recent = document.getElementById('recent');
  recent.innerHTML = '';
  if (stats.recent.length === 0) {
    recent.innerHTML = '<li>No tool uses recorded yet.</li>';
  }
  for (const event of stats.recent) {
    const item = document.createElement('li');
    item.textContent = `${event.tool} — ${event.ok ? 'completed' : 'failed'} — ${new Date(event.time).toLocaleString()}`;
    recent.appendChild(item);
  }
  return stats;
}

async function loadTools(stats) {
  const res = await api('/tools');
  const tools = await res.json();
  const rows = document.getElementById('tool-rows');
  rows.innerHTML = '';
  for (const tool of tools) {
    const row = document.createElement('tr');

    const name = document.createElement('td');
    name.textContent = tool.name;
    const month = document.createElement('td');
    month.textContent = stats.last30Days[tool.slug] ?? 0;
    const week = document.createElement('td');
    week.textContent = stats.last7Days[tool.slug] ?? 0;
    const rate = document.createElement('td');
    rate.textContent = showRate(stats.successRate[tool.slug]);

    const toggleCell = document.createElement('td');
    const label = document.createElement('label');
    label.className = 'switch';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = tool.enabled;
    checkbox.setAttribute('aria-label', `Enable ${tool.name}`);
    checkbox.addEventListener('change', async () => {
      const errorBox = document.getElementById('tools-error');
      errorBox.hidden = true;
      const update = await api(`/tools/${tool.slug}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: checkbox.checked }),
      });
      if (!update.ok) {
        checkbox.checked = !checkbox.checked;
        const data = await update.json().catch(() => ({}));
        errorBox.textContent = data.error || 'Could not update the tool.';
        errorBox.hidden = false;
      }
    });
    label.append(checkbox, document.createTextNode(checkbox.checked ? 'On' : 'Off'));
    checkbox.addEventListener('change', () => {
      label.lastChild.textContent = checkbox.checked ? 'On' : 'Off';
    });
    toggleCell.appendChild(label);

    row.append(name, month, week, rate, toggleCell);
    rows.appendChild(row);
  }
}

async function loadSettings() {
  const res = await api('/settings');
  const settings = await res.json();
  const list = document.getElementById('settings');
  const entries = [
    ['Brand', settings.brand.name],
    ['Tagline', settings.brand.tagline],
    ['Port', settings.port],
    ['Database', settings.dbPath],
    ['Tools', settings.toolsCount],
  ];
  list.innerHTML = '';
  for (const [term, value] of entries) {
    const dt = document.createElement('dt');
    dt.textContent = term;
    const dd = document.createElement('dd');
    dd.textContent = value;
    list.append(dt, dd);
  }
  const form = document.getElementById('ads-form');
  form.adsEnabled.checked = settings.ads.adsEnabled;
  form.premiumEnabled.checked = settings.ads.premiumEnabled;
  form.freeDailyLimit.value = settings.ads.freeDailyLimit;
  form.premiumDailyLimit.value = settings.ads.premiumDailyLimit;
}

document.getElementById('ads-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const message = document.getElementById('ads-message');
  message.hidden = true;
  const form = event.target;
  const res = await api('/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      adsEnabled: form.adsEnabled.checked,
      premiumEnabled: form.premiumEnabled.checked,
      freeDailyLimit: Number(form.freeDailyLimit.value),
      premiumDailyLimit: Number(form.premiumDailyLimit.value),
    }),
  });
  const data = await res.json().catch(() => ({}));
  message.textContent = res.ok ? 'Settings saved.' : data.error || 'Could not save settings.';
  message.className = res.ok ? 'note ok' : 'note error';
  message.hidden = false;
});

async function loadMe() {
  const res = await api('/me');
  const me = await res.json();
  document.getElementById('signed-in').textContent = me.username
    ? `Signed in as ${me.username}`
    : '';
}

document.getElementById('logout').addEventListener('click', async () => {
  await api('/logout', { method: 'POST' });
  window.location.href = '/admin/login.html';
});

document.getElementById('password-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const message = document.getElementById('password-message');
  message.hidden = true;
  const form = new FormData(event.target);
  const res = await api('/password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      currentPassword: form.get('currentPassword'),
      newPassword: form.get('newPassword'),
    }),
  });
  const data = await res.json().catch(() => ({}));
  message.textContent = res.ok
    ? 'Password changed. You have been signed out everywhere — please sign in again.'
    : data.error || 'Could not change the password.';
  message.className = res.ok ? 'note ok' : 'note error';
  message.hidden = false;
  if (res.ok) {
    event.target.reset();
    setTimeout(() => {
      window.location.href = '/admin/login.html';
    }, 1500);
  }
});

(async () => {
  await loadMe();
  const stats = await loadStats();
  await loadTools(stats);
  await loadSettings();
})();
