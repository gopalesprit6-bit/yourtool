import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

export const SESSION_COOKIE = 'yourtool_session';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // sessions last 24 hours

// A bcrypt hash of a random string, made once at startup. Used when
// someone logs in with an unknown username, so that case costs the same
// as a real password check and doesn't leak whether the user exists.
const dummyHash = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 10);

// The cookie is id.token. Only the sha256 of the token is stored —
// combined with the server secret, so a stolen database alone can't
// be used to forge a session.
export function hashToken(token, secret = '') {
  return crypto.createHash('sha256').update(`${secret}:${token}`).digest('hex');
}

export function hashPassword(password) {
  return bcrypt.hash(password, 12);
}

// bcrypt silently truncates passwords past 72 bytes — a 100-byte
// password would really be its first 72 bytes, so the password the
// user typed would not be the password stored. Reject those
// outright instead; the signup, reset and admin password routes all
// check this before hashing.
export const BCRYPT_PASSWORD_MAX_BYTES = 72;
export function passwordTooLong(password) {
  return Buffer.byteLength(password, 'utf8') > BCRYPT_PASSWORD_MAX_BYTES;
}

// True when the username exists and the password matches. Deliberately
// gives no hint about which half was wrong.
export async function verifyAdminPassword(db, username, password) {
  const admin = db.prepare('SELECT password_hash FROM admin WHERE username = ?').get(username);
  return bcrypt.compare(password, admin ? admin.password_hash : dummyHash);
}

export function createSession(db, secret = '', userId = null) {
  const id = crypto.randomUUID();
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  db.prepare('INSERT INTO sessions (id, token_hash, expires_at, user_id) VALUES (?, ?, ?, ?)').run(
    id,
    hashToken(token, secret),
    expiresAt,
    userId,
  );
  return { cookieValue: `${id}.${token}`, expiresAt };
}

// Returns the session row when the cookie holds a valid, unexpired
// token, otherwise null. Expired rows are cleaned up when seen.
// user_id is null for an admin session and a user id for a user
// session — the two are never interchangeable.
export function verifySession(db, cookieValue, secret = '') {
  if (typeof cookieValue !== 'string') return null;
  const [id, token] = cookieValue.split('.');
  if (!id || !token) return null;
  const row = db
    .prepare('SELECT token_hash, expires_at, user_id FROM sessions WHERE id = ?')
    .get(id);
  if (!row) return null;
  if (Date.now() > Date.parse(row.expires_at)) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
    return null;
  }
  const expected = Buffer.from(row.token_hash, 'utf8');
  const actual = Buffer.from(hashToken(token, secret), 'utf8');
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    return null;
  }
  return row;
}

export function deleteSession(db, cookieValue) {
  if (typeof cookieValue !== 'string') return;
  const [id] = cookieValue.split('.');
  if (id) db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
}

export function readSessionCookie(req) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === SESSION_COOKIE) {
      // A malformed %-sequence throws in decodeURIComponent — treat
      // the cookie as absent rather than taking the request down.
      try {
        return decodeURIComponent(rest.join('='));
      } catch {
        return null;
      }
    }
  }
  return null;
}

// Cookie flags: httpOnly so page scripts can't read the token, Lax so
// top-level navigation to /admin still sends it. Secure is on in
// production (the live site runs over https) — without it the cookie
// would travel in cleartext on any plain-http request and could be
// stolen. Local development runs over plain http, so it stays off
// there; the server refuses to start in production without a session
// secret (see server.js), and the same rule applies here.
export function sessionCookieOptions() {
  const secure = process.env.NODE_ENV === 'production';
  return { httpOnly: true, sameSite: 'lax', path: '/', secure, maxAge: SESSION_TTL_MS };
}

// The same flags, for clearing the cookie: a clear without Secure
// would not remove a Secure cookie in the browser.
export function clearSessionCookieOptions() {
  return { httpOnly: true, sameSite: 'lax', path: '/', secure: process.env.NODE_ENV === 'production' };
}

// Middleware for /api/admin/* (except login): rejects the request
// unless the session cookie checks out as an ADMIN session. A user
// session (user_id set) is not an admin session, even though both
// live in the same table and share the cookie name.
export function requireAdmin(db, secret = '') {
  return (req, res, next) => {
    const session = verifySession(db, readSessionCookie(req), secret);
    if (!session || session.user_id) {
      return res.status(401).json({ error: 'Not signed in' });
    }
    next();
  };
}

// Middleware for user-only endpoints: rejects unless the cookie
// holds a valid USER session, and puts the user id on the request.
export function requireUser(db, secret = '') {
  return (req, res, next) => {
    const session = verifySession(db, readSessionCookie(req), secret);
    if (!session || !session.user_id) {
      return res.status(401).json({ error: 'Please sign in' });
    }
    req.userId = session.user_id;
    next();
  };
}

// A generic per-key rate limiter for POST endpoints that must not
// be hammered (signup, password reset, payment order/verify). Same
// shape as the login guard: N attempts per key per window, counted
// in memory, reset on restart. Keys are usually the visitor's IP,
// or the user id once signed in.
export function createRateLimiter({ maxAttempts = 10, windowMs = 60 * 60 * 1000 } = {}) {
  const attempts = new Map(); // key -> { count, firstAt }
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of attempts) {
      if (now - entry.firstAt > windowMs) attempts.delete(key);
    }
  }, 60 * 60 * 1000);
  sweep.unref();

  function entryFor(key) {
    const entry = attempts.get(key);
    if (!entry) return null;
    if (Date.now() - entry.firstAt > windowMs) {
      attempts.delete(key);
      return null;
    }
    return entry;
  }

  return {
    allowed(key) {
      const entry = entryFor(key);
      return !entry || entry.count < maxAttempts;
    },
    hit(key) {
      const entry = entryFor(key);
      if (entry) entry.count += 1;
      else attempts.set(key, { count: 1, firstAt: Date.now() });
    },
    reset(key) {
      attempts.delete(key);
    },
  };
}

// Login rate limiting, kept in memory: 5 failed attempts from one IP
// within 15 minutes, then the door stays shut until the window passes.
// A successful login clears the count.
export function createLoginGuard() {
  const attempts = new Map(); // ip -> { count, firstAt }
  const maxAttempts = 5;
  const windowMs = 15 * 60 * 1000;

  // Expired entries would otherwise sit in the map forever — sweep
  // them once an hour. unref() so the timer never keeps a test
  // process (or the server, on its own) alive.
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [ip, entry] of attempts) {
      if (now - entry.firstAt > windowMs) attempts.delete(ip);
    }
  }, 60 * 60 * 1000);
  sweep.unref();

  function entryFor(ip) {
    const entry = attempts.get(ip);
    if (!entry) return null;
    if (Date.now() - entry.firstAt > windowMs) {
      attempts.delete(ip);
      return null;
    }
    return entry;
  }

  return {
    allowed(ip) {
      const entry = entryFor(ip);
      return !entry || entry.count < maxAttempts;
    },
    failed(ip) {
      const entry = entryFor(ip);
      if (entry) entry.count += 1;
      else attempts.set(ip, { count: 1, firstAt: Date.now() });
    },
    succeeded(ip) {
      attempts.delete(ip);
    },
  };
}
