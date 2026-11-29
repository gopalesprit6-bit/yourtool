// Shared auth helpers for the public pages: who is signed in, and
// the upgrade banner a tool page shows when a daily limit is hit.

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
export async function showUpgradePrompt(allowance) {
  document.querySelector('.upgrade-banner')?.remove();
  const banner = document.createElement('div');
  banner.className = 'upgrade-banner';
  const text = document.createElement('p');
  const action = document.createElement('a');
  action.className = 'btn-primary';
  if (allowance.upgrade === 'premium') {
    // The price comes from /api/site (the settings table) — never
    // hardcoded here. If the site answer is unreachable, the banner
    // just leaves the price out instead of quoting a stale one.
    let priceLine = 'Go Premium for 100 uses a day.';
    try {
      const site = await (await fetch('/api/site')).json();
      if (Number.isInteger(site.premiumMonthlyRupees) && Number.isInteger(site.premiumYearlyRupees)) {
        priceLine =
          `Go Premium for 100 uses a day — ₹${site.premiumMonthlyRupees} a month or ` +
          `₹${site.premiumYearlyRupees} a year.`;
      }
    } catch {
      // Price unknown; the generic line above stands.
    }
    text.textContent = `You've used today's free uses of this tool. ${priceLine}`;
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
