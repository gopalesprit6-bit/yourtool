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
  form.anonDailyLimit.value = settings.ads.anonDailyLimit;
  form.freeDailyLimit.value = settings.ads.freeDailyLimit;
  form.premiumDailyLimit.value = settings.ads.premiumDailyLimit;
  // Advertising (AdSense + custom ad code): everything defaults to
  // empty/off — a missing field (older database) reads as such, so
  // the form never shows a value the server does not have.
  const adsenseForm = document.getElementById('adsense-form');
  adsenseForm.adsenseEnabled.checked = settings.ads.adsenseEnabled === true;
  adsenseForm.adsensePublisherId.value = settings.ads.adsensePublisherId || '';
  adsenseForm.adsenseAutoAds.checked = settings.ads.adsenseAutoAds === true;
  adsenseForm.adsenseSlotHome.value = settings.ads.adsenseSlotHome || '';
  adsenseForm.adsenseSlotTool.value = settings.ads.adsenseSlotTool || '';
  adsenseForm.adsenseSlotConvert.value = settings.ads.adsenseSlotConvert || '';
  adsenseForm.customAdCodeHead.value = settings.ads.customAdCodeHead || '';
  adsenseForm.customAdCodeBody.value = settings.ads.customAdCodeBody || '';
  // Advertising sales ("Advertise With Us" page): everything
  // defaults to empty/off — a missing field (older database) reads
  // as such, so the form never shows a value the server does not
  // have. An empty rate means "Contact for pricing" on the page.
  const adsalesForm = document.getElementById('adsales-form');
  adsalesForm.adsSalesEnabled.checked = settings.ads.adsSalesEnabled === true;
  adsalesForm.adsContactEmail.value = settings.ads.adsContactEmail || '';
  adsalesForm.adsUpiId.value = settings.ads.adsUpiId || '';
  // A rate of 0 (or a missing one) means "Contact for pricing" on
  // the page, so the field shows empty for both — 0 is never a
  // price a visitor sees.
  const adRate = (value) => (Number.isFinite(value) && value > 0 ? value : '');
  adsalesForm.adsRateHomeWeek.value = adRate(settings.ads.adsRateHomeWeek);
  adsalesForm.adsRateToolWeek.value = adRate(settings.ads.adsRateToolWeek);
  adsalesForm.adsRatePanelWeek.value = adRate(settings.ads.adsRatePanelWeek);
  // Business & pricing: the live values from the settings table.
  // The GET response carries them top-level (and inside ads too);
  // either shape fills the form.
  const businessForm = document.getElementById('business-form');
  businessForm.supportEmail.value = settings.supportEmail ?? settings.ads.supportEmail ?? '';
  businessForm.businessAddress.value =
    settings.businessAddress ?? settings.ads.businessAddress ?? '';
  businessForm.premiumMonthlyRupees.value =
    settings.premiumMonthlyRupees ?? settings.ads.premiumMonthlyRupees ?? '';
  businessForm.premiumYearlyRupees.value =
    settings.premiumYearlyRupees ?? settings.ads.premiumYearlyRupees ?? '';
  const emailStatus = document.getElementById('email-status');
  if (!settings.mailConfigured) {
    emailStatus.textContent =
      'Email sending is not set up yet — the button below will say so. Use the CSV download in the Users section and mail users from your own Gmail instead.';
  }
}

// Users: every registered email, in one place. The table is
// admin-only.
function formatDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString();
}

async function loadUsers() {
  const errorBox = document.getElementById('users-error');
  errorBox.hidden = true;
  const search = document.getElementById('users-search').value.trim();
  const res = await api(`/users${search ? `?search=${encodeURIComponent(search)}` : ''}`);
  const data = await res.json();
  const rows = document.getElementById('user-rows');
  rows.innerHTML = '';
  document.getElementById('users-empty').hidden = data.users.length > 0;
  document.getElementById('users-count').textContent =
    data.users.length === 1 ? '1 user.' : `${data.users.length} users.`;
  for (const user of data.users) {
    const row = document.createElement('tr');

    const name = document.createElement('td');
    name.textContent = user.name;
    const email = document.createElement('td');
    email.textContent = user.email;
    const method = document.createElement('td');
    method.textContent = user.method;
    const plan = document.createElement('td');
    plan.textContent = user.plan === 'premium' ? 'Premium' : 'Free';
    const expires = document.createElement('td');
    expires.textContent = formatDate(user.planExpiresAt);
    const active = document.createElement('td');
    active.textContent = formatDate(user.lastActiveAt);
    const created = document.createElement('td');
    created.textContent = formatDate(user.createdAt);

    const actions = document.createElement('td');
    const planSelect = document.createElement('select');
    planSelect.setAttribute('aria-label', `Plan for ${user.name}`);
    for (const [value, label] of [['free', 'Free'], ['premium', 'Premium']]) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      if (user.plan === value) option.selected = true;
      planSelect.appendChild(option);
    }
    const daysInput = document.createElement('input');
    daysInput.type = 'number';
    daysInput.min = '1';
    daysInput.max = '3650';
    daysInput.value = '30';
    daysInput.style.width = '64px';
    daysInput.title = 'Days of Premium (only when changing to Premium)';
    daysInput.setAttribute('aria-label', 'Days of Premium');
    const applyBtn = document.createElement('button');
    applyBtn.type = 'button';
    applyBtn.className = 'secondary';
    applyBtn.textContent = 'Set plan';
    applyBtn.addEventListener('click', async () => {
      const update = await api(`/users/${user.id}/plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plan: planSelect.value,
          days: Number(daysInput.value) || 30,
        }),
      });
      if (!update.ok) {
        const data = await update.json().catch(() => ({}));
        errorBox.textContent = data.error || 'Could not change the plan.';
        errorBox.hidden = false;
        return;
      }
      await loadUsers();
    });
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'secondary';
    resetBtn.textContent = 'Reset password';
    resetBtn.addEventListener('click', async () => {
      const next = window.prompt(`New password for ${user.name} (at least 12 characters):`);
      if (next === null) return;
      const update = await api(`/users/${user.id}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword: next }),
      });
      if (!update.ok) {
        const data = await update.json().catch(() => ({}));
        errorBox.textContent = data.error || 'Could not reset the password.';
        errorBox.hidden = false;
        return;
      }
      errorBox.textContent = `Password reset for ${user.name}. Tell them the new password yourself — it is not emailed.`;
      errorBox.className = 'note ok';
      errorBox.hidden = false;
    });
    actions.append(planSelect, daysInput, applyBtn, resetBtn);

    row.append(name, email, method, plan, expires, active, created, actions);
    rows.appendChild(row);
  }
}

// Orders: every Razorpay order with its buyer, and a refund button
// for paid ones. A refund returns the money to the buyer's original
// payment method and drops the plan back to Free.
function formatAmount(paise) {
  return `Rs ${(paise / 100).toFixed(0)}`;
}

async function loadOrders() {
  const errorBox = document.getElementById('orders-error');
  errorBox.hidden = true;
  const res = await api('/orders');
  const data = await res.json();
  const rows = document.getElementById('order-rows');
  rows.innerHTML = '';
  document.getElementById('orders-empty').hidden = data.orders.length > 0;
  for (const order of data.orders) {
    const row = document.createElement('tr');

    const buyer = document.createElement('td');
    buyer.textContent = order.email
      ? `${order.name || ''} (${order.email})`.trim()
      : `User ${order.userId}`;
    const plan = document.createElement('td');
    plan.textContent = order.plan === 'yearly' ? 'Premium (yearly)' : 'Premium (monthly)';
    const amount = document.createElement('td');
    amount.textContent = formatAmount(order.amountPaise);
    const status = document.createElement('td');
    status.textContent = order.status;
    const payment = document.createElement('td');
    payment.textContent = order.razorpayPaymentId ?? '—';
    const created = document.createElement('td');
    created.textContent = formatDate(order.createdAt);

    const actions = document.createElement('td');
    if (order.status === 'paid') {
      const refundBtn = document.createElement('button');
      refundBtn.type = 'button';
      refundBtn.className = 'secondary';
      refundBtn.textContent = 'Refund';
      refundBtn.addEventListener('click', async () => {
        if (
          !window.confirm(
            `Refund ${formatAmount(order.amountPaise)} to ${order.email || `user ${order.userId}`}? The money goes back to the original payment method and the plan returns to Free.`,
          )
        ) {
          return;
        }
        const refund = await api(`/orders/${order.id}/refund`, { method: 'POST' });
        if (!refund.ok) {
          const data = await refund.json().catch(() => ({}));
          errorBox.textContent = data.error || 'Could not process the refund.';
          errorBox.hidden = false;
          return;
        }
        await loadOrders();
      });
      actions.appendChild(refundBtn);
    }

    row.append(buyer, plan, amount, status, payment, created, actions);
    rows.appendChild(row);
  }
}

document.getElementById('users-search-btn').addEventListener('click', loadUsers);
document.getElementById('users-search').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    loadUsers();
  }
});

document.getElementById('email-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const message = document.getElementById('email-message');
  message.hidden = true;
  const form = new FormData(event.target);
  const res = await api('/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subject: form.get('subject'), message: form.get('message') }),
  });
  const data = await res.json().catch(() => ({}));
  message.textContent = res.ok
    ? `Sent to ${data.recipients} user${data.recipients === 1 ? '' : 's'}.`
    : data.error || 'Could not send the email.';
  message.className = res.ok ? 'note ok' : 'note error';
  message.hidden = false;
  if (res.ok) event.target.reset();
});

document.getElementById('business-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const message = document.getElementById('business-message');
  message.hidden = true;
  const form = event.target;
  const res = await api('/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      supportEmail: form.supportEmail.value.trim(),
      businessAddress: form.businessAddress.value,
      premiumMonthlyRupees: Number(form.premiumMonthlyRupees.value),
      premiumYearlyRupees: Number(form.premiumYearlyRupees.value),
    }),
  });
  const data = await res.json().catch(() => ({}));
  message.textContent = res.ok
    ? 'Business & pricing saved. Price changes apply to new purchases only.'
    : data.error || 'Could not save business & pricing.';
  message.className = res.ok ? 'note ok' : 'note error';
  message.hidden = false;
});

document.getElementById('adsense-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const message = document.getElementById('adsense-message');
  message.hidden = true;
  const form = event.target;
  const res = await api('/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      adsenseEnabled: form.adsenseEnabled.checked,
      adsensePublisherId: form.adsensePublisherId.value.trim(),
      adsenseAutoAds: form.adsenseAutoAds.checked,
      adsenseSlotHome: form.adsenseSlotHome.value.trim(),
      adsenseSlotTool: form.adsenseSlotTool.value.trim(),
      adsenseSlotConvert: form.adsenseSlotConvert.value.trim(),
      customAdCodeHead: form.customAdCodeHead.value,
      customAdCodeBody: form.customAdCodeBody.value,
    }),
  });
  const data = await res.json().catch(() => ({}));
  message.textContent = res.ok
    ? 'Advertising settings saved. Ads only show to visitors who accepted the cookie banner.'
    : data.error || 'Could not save advertising settings.';
  message.className = res.ok ? 'note ok' : 'note error';
  message.hidden = false;
});

document.getElementById('adsales-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const message = document.getElementById('adsales-message');
  message.hidden = true;
  const form = event.target;
  // An empty rate field means "Contact for pricing" on the page,
  // so it is sent as an empty string (the server stores it as
  // unset), never as 0 — the page never shows ₹0.
  const rate = (input) => (input.value.trim() === '' ? '' : Number(input.value));
  const res = await api('/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      adsSalesEnabled: form.adsSalesEnabled.checked,
      adsContactEmail: form.adsContactEmail.value.trim(),
      adsUpiId: form.adsUpiId.value.trim(),
      adsRateHomeWeek: rate(form.adsRateHomeWeek),
      adsRateToolWeek: rate(form.adsRateToolWeek),
      adsRatePanelWeek: rate(form.adsRatePanelWeek),
    }),
  });
  const data = await res.json().catch(() => ({}));
  message.textContent = res.ok
    ? 'Advertising sales saved. The Advertise page picks the new rates, UPI ID and contact email up on its next load.'
    : data.error || 'Could not save advertising sales.';
  message.className = res.ok ? 'note ok' : 'note error';
  message.hidden = false;
});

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
      anonDailyLimit: Number(form.anonDailyLimit.value),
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

// Server load, from the public /api/health endpoint (it only
// exposes counts, so no login is needed for it). Refreshes every
// 10 seconds so the owner can see at a glance whether the queue is
// keeping up with traffic.
function formatUptime(seconds) {
  if (typeof seconds !== 'number') return '—';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m`;
  return `${seconds}s`;
}

async function loadHealth() {
  const error = document.getElementById('load-error');
  try {
    const res = await fetch('/api/health');
    if (!res.ok) throw new Error('health check failed');
    const health = await res.json();
    const queue = health.queue || {};
    document.getElementById('load-uptime').textContent = formatUptime(health.uptimeSeconds);
    document.getElementById('load-active').textContent = `${queue.active ?? '—'} / ${queue.maxConcurrent ?? '—'}`;
    document.getElementById('load-queued').textContent = `${queue.queued ?? '—'} / ${queue.maxQueue ?? '—'}`;
    document.getElementById('load-done').textContent = queue.completed ?? '—';
    document.getElementById('load-busy').textContent = queue.rejectedBusy ?? '—';
    document.getElementById('load-timeout').textContent = queue.timedOut ?? '—';
    error.hidden = true;
  } catch {
    error.hidden = false;
  }
}

(async () => {
  await loadMe();
  const stats = await loadStats();
  await loadTools(stats);
  await loadSettings();
  await loadUsers();
  await loadOrders();
  await loadHealth();
  setInterval(loadHealth, 10000);
})();
