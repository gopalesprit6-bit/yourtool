import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

// User accounts: email + password, or Google sign-in. A user has a
// plan — 'free' or 'premium' — and a Premium plan has an expiry date.
// When the expiry passes, the account falls back to free automatically;
// nothing needs a cron job, the check happens on every request.

// Premium plans, as sold on the pricing page. Amounts are in paise,
// because that is what Razorpay charges in.
export const PLANS = {
  monthly: { key: 'monthly', days: 30, amountPaise: 9900, price: '₹99', label: 'Premium — 1 month' },
  yearly: { key: 'yearly', days: 365, amountPaise: 79900, price: '₹799', label: 'Premium — 1 year' },
};

// A bcrypt hash of a random string, made once at startup. Used when
// someone logs in with an unknown email, so that case costs the same
// as a real password check and doesn't leak whether the account exists.
const dummyHash = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 10);

export function isValidEmail(email) {
  return (
    typeof email === 'string' &&
    email.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())
  );
}

export function normalizeEmail(email) {
  return email.trim().toLowerCase();
}

export function hashUserPassword(password) {
  return bcrypt.hash(password, 10);
}

// Phone numbers are optional, and they arrive in all shapes:
// "+91 98765 43210", "9876543210", "09876543210", "+919876543210".
// Normalised form is digits only, with the country code — that is
// exactly what a wa.me link needs. An Indian 10-digit number gets +91
// by default; anything else must already carry its country code.
// Returns the normalised digits, or null when the input is unusable.
export function normalizePhone(phone) {
  if (phone === null || phone === undefined) return null;
  const cleaned = String(phone).replace(/[\s\-()]/g, '');
  if (cleaned === '') return null;
  const digits = cleaned.startsWith('+') ? cleaned.slice(1) : cleaned;
  if (!/^\d+$/.test(digits)) return null;
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  if (digits.length >= 10 && digits.length <= 15) return digits;
  return null;
}

export function isValidPhone(phone) {
  if (phone === null || phone === undefined || String(phone).trim() === '') return true;
  return normalizePhone(phone) !== null;
}

export function createUser(db, { name, email, passwordHash = null, provider = 'email', googleId = null, phone = null }) {
  const now = new Date().toISOString();
  const result = db
    .prepare(
      'INSERT INTO users (name, email, password_hash, auth_provider, google_id, phone, plan, plan_started_at, plan_expires_at, last_active_at, created_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      name,
      normalizeEmail(email),
      passwordHash,
      provider,
      googleId,
      normalizePhone(phone),
      'free',
      null,
      null,
      now,
      now,
    );
  return findUserById(db, Number(result.lastInsertRowid));
}

export function findUserByEmail(db, email) {
  return db.prepare('SELECT * FROM users WHERE email = ?').get(normalizeEmail(email)) || null;
}

export function findUserById(db, id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) || null;
}

export function findUserByGoogleId(db, googleId) {
  return db.prepare('SELECT * FROM users WHERE google_id = ?').get(googleId) || null;
}

// The user row, or null. Gives no hint about which half was wrong.
export async function verifyUserPassword(db, email, password) {
  const user = findUserByEmail(db, email);
  const ok = await bcrypt.compare(password, user?.password_hash || dummyHash);
  return ok && user ? user : null;
}

// Premium only counts while the expiry date is still in the future.
// An expired Premium account is just a free account again.
export function isPremium(user) {
  if (!user || user.plan !== 'premium') return false;
  if (!user.plan_expires_at) return false;
  return Date.now() < Date.parse(user.plan_expires_at);
}

export function planName(user) {
  return isPremium(user) ? 'premium' : 'free';
}

// Only the fields the frontend (and the user themself) may see —
// never the password hash, and never the phone number: a phone
// number is shown only inside the admin portal, never to the user
// themself on a public page and never to anyone else.
export function userPublic(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    plan: planName(user),
    planExpiresAt: user.plan_expires_at,
    createdAt: user.created_at,
  };
}

// The row the admin Users table shows. Admin-only: it carries the
// phone number, which no public endpoint ever returns.
export function userAdminRow(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone || null,
    method: user.auth_provider === 'google' ? 'Google' : 'Email',
    plan: planName(user),
    planExpiresAt: user.plan_expires_at,
    lastActiveAt: user.last_active_at,
    createdAt: user.created_at,
  };
}

// Marks a user as active right now. Called on login and on /me, so
// the admin list has a rough "last seen" — it is not tracked on every
// request, only when the user signs in or opens their account page.
export function updateLastActive(db, userId) {
  db.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').run(
    new Date().toISOString(),
    userId,
  );
}

// Lets a user add or change their phone number later (from the
// account page). Google sign-ups have no phone at signup, so this is
// how they add one. Pass null or '' to clear it.
export function updatePhone(db, userId, phone) {
  const normalized = normalizePhone(phone);
  db.prepare('UPDATE users SET phone = ? WHERE id = ?').run(normalized, userId);
  return findUserById(db, userId);
}

// Switches a user to Premium for the given plan (monthly/yearly).
// The clock starts now, so a renewal extends from today, not from
// the old expiry date.
export function activatePlan(db, userId, planKey) {
  const plan = PLANS[planKey];
  if (!plan) throw new Error('Unknown plan');
  const now = new Date();
  const expires = new Date(now.getTime() + plan.days * 24 * 60 * 60 * 1000);
  db.prepare(
    'UPDATE users SET plan = ?, plan_started_at = ?, plan_expires_at = ? WHERE id = ?',
  ).run('premium', now.toISOString(), expires.toISOString(), userId);
  return findUserById(db, userId);
}

// Admin use: set any plan. A premium plan needs an expiry date;
// setting 'free' clears it.
export function setPlan(db, userId, plan, expiresAt = null) {
  const now = new Date().toISOString();
  if (plan === 'premium') {
    db.prepare(
      'UPDATE users SET plan = ?, plan_started_at = ?, plan_expires_at = ? WHERE id = ?',
    ).run('premium', now, expiresAt, userId);
  } else {
    db.prepare(
      'UPDATE users SET plan = ?, plan_started_at = ?, plan_expires_at = ? WHERE id = ?',
    ).run('free', null, null, userId);
  }
  return findUserById(db, userId);
}
