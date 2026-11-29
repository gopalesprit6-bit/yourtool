import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { readSettings } from './limits.js';

// User accounts: email + password, or Google sign-in. A user has a
// plan — 'free' or 'premium' — and a Premium plan has an expiry date.
// When the expiry passes, the account falls back to free automatically;
// nothing needs a cron job, the check happens on every request.

// Premium plans, as sold on the pricing page. The prices are NOT
// hardcoded here: they come from the `settings` table (keys
// premium_monthly_rupees / premium_yearly_rupees), which the admin
// portal edits — see the seed comment in server/db.js. Only the
// durations (30 / 365 days) are fixed, because a price change must
// never change how long a plan lasts. Amounts are in paise, because
// that is what Razorpay charges in. Same shape as the old PLANS
// constant ({key, days, amountPaise, price, label}) so callers do
// not change.
export function getPlans(db) {
  const settings = readSettings(db);
  return {
    monthly: {
      key: 'monthly',
      days: 30,
      amountPaise: settings.premiumMonthlyRupees * 100,
      price: `₹${settings.premiumMonthlyRupees}`,
      label: 'Premium — 1 month',
    },
    yearly: {
      key: 'yearly',
      days: 365,
      amountPaise: settings.premiumYearlyRupees * 100,
      price: `₹${settings.premiumYearlyRupees}`,
      label: 'Premium — 1 year',
    },
  };
}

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

// New passwords are hashed at cost 12. Hashes made earlier at cost 10
// keep verifying as-is — bcrypt reads the cost out of the hash.
export function hashUserPassword(password) {
  return bcrypt.hash(password, 12);
}

export function createUser(db, { name, email, passwordHash = null, provider = 'email', googleId = null, termsAcceptedAt = null }) {
  const now = new Date().toISOString();
  const result = db
    .prepare(
      'INSERT INTO users (name, email, password_hash, auth_provider, google_id, plan, plan_started_at, plan_expires_at, last_active_at, created_at, terms_accepted_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      name,
      normalizeEmail(email),
      passwordHash,
      provider,
      googleId,
      'free',
      null,
      null,
      now,
      now,
      termsAcceptedAt,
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
// never the password hash. The expiry is only shown while the user
// is actually premium: an expired plan must not leave a stale
// "Premium until <date>" line under a "Plan: Free" heading.
export function userPublic(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    plan: planName(user),
    planExpiresAt: isPremium(user) ? user.plan_expires_at : null,
    createdAt: user.created_at,
  };
}

// The row the admin Users table shows. Admin-only.
export function userAdminRow(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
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

// Switches a user to Premium for the given plan (monthly/yearly).
// Renewing early never discards days already paid for: the new plan
// runs from whichever is later, today or the old expiry date. A
// first-time buyer just starts from today.
export function activatePlan(db, userId, planKey) {
  const plan = getPlans(db)[planKey];
  if (!plan) throw new Error('Unknown plan');
  const now = new Date();
  const user = findUserById(db, userId);
  const startFrom =
    user && isPremium(user) && user.plan_expires_at
      ? new Date(Math.max(now.getTime(), Date.parse(user.plan_expires_at)))
      : now;
  const expires = new Date(startFrom.getTime() + plan.days * 24 * 60 * 60 * 1000);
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
