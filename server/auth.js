import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

export const SESSION_COOKIE = 'pdfkaro_session';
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
  return bcrypt.hash(password, 10);
}

// True when the username exists and the password matches. Deliberately
// gives no hint about which half was wrong.
export async function verifyAdminPassword(db, username, password) {
  const admin = db.prepare('SELECT password_hash FROM admin WHERE username = ?').get(username);
  return bcrypt.compare(password, admin ? admin.password_hash : dummyHash);
}

export function createSession(db, secret = '') {
  const id = crypto.randomUUID();
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  db.prepare('INSERT INTO sessions (id, token_hash, expires_at) VALUES (?, ?, ?)').run(
    id,
    hashToken(token, secret),
    expiresAt,
  );
  return { cookieValue: `${id}.${token}`, expiresAt };
}

// Returns the session row when the cookie holds a valid, unexpired
// token, otherwise null. Expired rows are cleaned up when seen.
export function verifySession(db, cookieValue, secret = '') {
  if (typeof cookieValue !== 'string') return null;
  const [id, token] = cookieValue.split('.');
  if (!id || !token) return null;
  const row = db.prepare('SELECT token_hash, expires_at FROM sessions WHERE id = ?').get(id);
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
    if (key === SESSION_COOKIE) return decodeURIComponent(rest.join('='));
  }
  return null;
}

// Cookie flags: httpOnly so page scripts can't read the token, Lax so
// top-level navigation to /admin still sends it. Secure is false here
// because local development runs over plain http — turn it on (and serve
// over https) before exposing the admin area on the public internet.
export function sessionCookieOptions() {
  return { httpOnly: true, sameSite: 'lax', path: '/', secure: false, maxAge: SESSION_TTL_MS };
}

// Middleware for /api/admin/* (except login): rejects the request
// unless the session cookie checks out.
export function requireAdmin(db, secret = '') {
  return (req, res, next) => {
    if (!verifySession(db, readSessionCookie(req), secret)) {
      return res.status(401).json({ error: 'Not signed in' });
    }
    next();
  };
}

// Login rate limiting, kept in memory: 5 failed attempts from one IP
// within 15 minutes, then the door stays shut until the window passes.
// A successful login clears the count.
export function createLoginGuard() {
  const attempts = new Map(); // ip -> { count, firstAt }
  const maxAttempts = 5;
  const windowMs = 15 * 60 * 1000;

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
