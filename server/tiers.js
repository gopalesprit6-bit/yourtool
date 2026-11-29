import { hashIp, readSettings, todayIst } from './limits.js';
import { isPremium } from './users.js';
import { readSessionCookie, verifySession } from './auth.js';

// Who is making this request, and what may they do today?
//   anonymous — no account, keyed by a hash of the IP address.
//   user      — signed in, keyed by the user id, with a plan.
//
// Tool limits (per tool, per day, day ends at midnight IST):
//   anonymous 5, signed-up free 15, Premium 100.
// AI chat limits (per day): anonymous 10, signed-up free 30,
// Premium 200 (fair use — the Gemini free tier is shared by everyone).

export const AI_LIMITS = { anon: 10, free: 30, premium: 200 };

// Reads the session cookie and returns the identity. A missing or
// invalid cookie just means anonymous — never an error.
export function resolveIdentity(db, req, secret = '') {
  const cookie = readSessionCookie(req);
  const session = cookie ? verifySession(db, cookie, secret) : null;
  if (session && session.user_id) {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(session.user_id);
    if (user) {
      return { kind: 'user', userId: user.id, plan: isPremium(user) ? 'premium' : 'free' };
    }
  }
  return { kind: 'anon', ipHash: hashIp(req.ip) };
}

function toolLimit(settings, identity) {
  // The admin can switch Premium off (premium_enabled in settings).
  // When it is off, Premium users get the free allowance and no new
  // Premium can be bought (the payments route checks the same flag) —
  // the toggle used to control nothing at all.
  if (identity.kind === 'user') {
    if (identity.plan === 'premium' && settings.premiumEnabled) {
      return settings.premiumDailyLimit;
    }
    return settings.freeDailyLimit;
  }
  return settings.anonDailyLimit;
}

function scopeOf(identity) {
  return identity.kind === 'user'
    ? { scope: 'user', scopeId: String(identity.userId) }
    : { scope: 'ip', scopeId: identity.ipHash };
}

function usedToday(db, identity, tool) {
  const { scope, scopeId } = scopeOf(identity);
  const row = db
    .prepare('SELECT count FROM tool_usage WHERE day = ? AND scope = ? AND scope_id = ? AND tool = ?')
    .get(todayIst(), scope, scopeId, tool);
  return row ? row.count : 0;
}

// How much of today's allowance is left for this tool. Read-only:
// checking never consumes anything.
export function toolRemaining(db, identity, tool) {
  const settings = readSettings(db);
  const limit = toolLimit(settings, identity);
  const used = usedToday(db, identity, tool);
  return { allowed: used < limit, remaining: Math.max(0, limit - used), used, limit };
}

// Records one use. Call only after the work is done — a failed
// request must not eat into the daily allowance.
export function recordToolUse(db, identity, tool) {
  const { scope, scopeId } = scopeOf(identity);
  db.prepare(
    'INSERT INTO tool_usage (day, scope, scope_id, tool, count) VALUES (?, ?, ?, ?, 1) ' +
      'ON CONFLICT(day, scope, scope_id, tool) DO UPDATE SET count = count + 1',
  ).run(todayIst(), scope, scopeId, tool);
}

// Total tool uses today across all tools, for the account page.
export function totalUsedToday(db, identity) {
  const { scope, scopeId } = scopeOf(identity);
  const row = db
    .prepare('SELECT COALESCE(SUM(count), 0) AS n FROM tool_usage WHERE day = ? AND scope = ? AND scope_id = ?')
    .get(todayIst(), scope, scopeId);
  return row.n;
}

// Middleware for the server-side tools (PDF to Word, OCR): blocks the
// request once the visitor's daily allowance for that tool is gone.
// The 429 body tells the frontend which upgrade to offer — sign up
// when anonymous, Premium when already signed up free.
export function requireToolLimit(db, secret, slug) {
  return (req, res, next) => {
    const identity = resolveIdentity(db, req, secret);
    const result = toolRemaining(db, identity, slug);
    if (!result.allowed) {
      return res.status(429).json({
        error: `Daily limit reached for this tool (${result.limit} per day). Try again tomorrow.`,
        upgrade: identity.kind === 'anon' ? 'signup' : 'premium',
        limit: result.limit,
      });
    }
    req.toolIdentity = identity;
    next();
  };
}

// --- AI chat limits ---

function aiKey(identity) {
  return identity.kind === 'user' ? `user:${identity.userId}` : `ip:${identity.ipHash}`;
}

function aiLimit(db, identity) {
  // Same rule as the tool limits: when the admin switches Premium
  // off, Premium users fall back to the free AI allowance.
  if (identity.kind === 'user' && identity.plan === 'premium') {
    return readSettings(db).premiumEnabled ? AI_LIMITS.premium : AI_LIMITS.free;
  }
  return AI_LIMITS[identity.kind === 'user' ? 'free' : 'anon'];
}

export function aiRemaining(db, identity) {
  const limit = aiLimit(db, identity);
  const row = db.prepare('SELECT count FROM ai_usage WHERE day = ? AND key = ?').get(todayIst(), aiKey(identity));
  const used = row ? row.count : 0;
  return { allowed: used < limit, remaining: Math.max(0, limit - used), used, limit };
}

export function recordAiUse(db, identity) {
  db.prepare(
    'INSERT INTO ai_usage (day, key, count) VALUES (?, ?, 1) ' +
      'ON CONFLICT(day, key) DO UPDATE SET count = count + 1',
  ).run(todayIst(), aiKey(identity));
}
