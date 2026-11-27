import { Router } from 'express';
import crypto from 'node:crypto';
import {
  SESSION_COOKIE,
  createLoginGuard,
  createSession,
  deleteSession,
  readSessionCookie,
  requireUser,
  sessionCookieOptions,
  verifySession,
} from './auth.js';
import {
  createUser,
  findUserByEmail,
  findUserByGoogleId,
  findUserById,
  hashUserPassword,
  isValidEmail,
  isValidPhone,
  normalizePhone,
  updateLastActive,
  updatePhone,
  userPublic,
  verifyUserPassword,
} from './users.js';
import { recordToolUse, resolveIdentity, toolRemaining, totalUsedToday, aiRemaining } from './tiers.js';
import { TOOL_SLUGS } from './tools.js';

const genericLoginError = 'Invalid email or password';

// User accounts: email + password signup/login, Google sign-in, and
// the per-tool usage ping the browser tools call before they run.
// Sessions live in the same table as the admin sessions, with a user
// id attached — a user session can never open the admin area.

// Reads one named cookie from the header. Express has no cookie
// parser here — the session cookie is read the same way in auth.js.
function readCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

function signInUser(db, secret, res, user) {
  updateLastActive(db, user.id);
  const session = createSession(db, secret, user.id);
  res.cookie(SESSION_COOKIE, session.cookieValue, sessionCookieOptions());
  return session;
}

function redirectUri(req) {
  // The Google console needs this exact address registered, so it is
  // an env var on a live host. Locally it is built from the request,
  // which is http://localhost:3000/api/auth/google/callback.
  return (
    process.env.GOOGLE_REDIRECT_URI ||
    `${req.protocol}://${req.get('host')}/api/auth/google/callback`
  );
}

export function authRouter(db, { sessionSecret = '' } = {}) {
  const router = Router();
  const loginGuard = createLoginGuard();

  function currentUser(req) {
    const session = verifySession(db, readSessionCookie(req), sessionSecret);
    if (!session || !session.user_id) return null;
    return findUserById(db, session.user_id);
  }

  router.post('/auth/signup', async (req, res) => {
    const { name, email, password, phone } = req.body ?? {};
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) {
      return res.status(400).json({ error: 'Please enter your name.' });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (typeof password !== 'string' || password.length < 10) {
      return res.status(400).json({ error: 'Password must be at least 10 characters.' });
    }
    if (!isValidPhone(phone)) {
      return res.status(400).json({ error: 'That phone number does not look right.' });
    }
    if (findUserByEmail(db, email)) {
      return res.status(409).json({ error: 'An account with this email already exists. Try signing in.' });
    }
    const user = createUser(db, {
      name: name.trim(),
      email,
      passwordHash: await hashUserPassword(password),
      provider: 'email',
      phone: phone ? normalizePhone(phone) : null,
    });
    signInUser(db, sessionSecret, res, user);
    res.status(201).json({ ok: true, user: userPublic(user) });
  });

  router.post('/auth/login', async (req, res) => {
    if (!loginGuard.allowed(req.ip)) {
      return res.status(429).json({ error: 'Too many login attempts. Try again later.' });
    }
    const { email, password } = req.body ?? {};
    const user =
      typeof email === 'string' &&
      typeof password === 'string' &&
      (await verifyUserPassword(db, email, password));
    if (!user) {
      loginGuard.failed(req.ip);
      return res.status(401).json({ error: genericLoginError });
    }
    loginGuard.succeeded(req.ip);
    signInUser(db, sessionSecret, res, user);
    res.json({ ok: true, user: userPublic(user) });
  });

  router.post('/auth/logout', (req, res) => {
    deleteSession(db, readSessionCookie(req));
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  router.get('/auth/me', (req, res) => {
    const user = currentUser(req);
    if (!user) return res.json({ signedIn: false });
    updateLastActive(db, user.id);
    const identity = resolveIdentity(db, req, sessionSecret);
    const ai = aiRemaining(db, identity);
    res.json({
      signedIn: true,
      user: userPublic(user),
      phone: user.phone || null,
      usedToday: totalUsedToday(db, identity),
      aiUsedToday: ai.used,
      aiLimit: ai.limit,
    });
  });

  // Lets a signed-in user add or change their phone number from the
  // account page. Google sign-ups have no phone at signup, so this is
  // how they add one. Empty clears it.
  router.post('/auth/me/phone', requireUser(db, sessionSecret), (req, res) => {
    const { phone } = req.body ?? {};
    if (!isValidPhone(phone)) {
      return res.status(400).json({ error: 'That phone number does not look right.' });
    }
    const user = updatePhone(db, req.userId, phone);
    res.json({ ok: true, phone: user.phone || null });
  });

  // --- Google sign-in ---

  // Starts the Google flow. Needs GOOGLE_CLIENT_ID (and the secret,
  // at the callback) in .env; without them the button on the login
  // page is hidden and this returns 503.
  router.get('/auth/google', (req, res) => {
    if (!process.env.GOOGLE_CLIENT_ID) {
      return res.status(503).json({ error: 'Google sign-in is not set up yet.' });
    }
    const state = crypto.randomBytes(16).toString('hex');
    res.cookie('pdfkaro_oauth_state', state, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 10 * 60 * 1000,
    });
    const params = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID,
      redirect_uri: redirectUri(req),
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    });
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
  });

  router.get('/auth/google/callback', async (req, res) => {
    const { code, state } = req.query;
    const savedState = readCookie(req, 'pdfkaro_oauth_state');
    if (!code || !state || state !== savedState) {
      return res.status(400).send('Google sign-in failed. Please try again.');
    }
    res.clearCookie('pdfkaro_oauth_state', { path: '/' });
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
      return res.status(503).send('Google sign-in is not set up yet.');
    }
    try {
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: process.env.GOOGLE_CLIENT_ID,
          client_secret: process.env.GOOGLE_CLIENT_SECRET,
          redirect_uri: redirectUri(req),
          grant_type: 'authorization_code',
        }),
      });
      if (!tokenRes.ok) throw new Error('Token exchange failed');
      const tokens = await tokenRes.json();
      const meRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      if (!meRes.ok) throw new Error('Could not read Google profile');
      const profile = await meRes.json();
      if (!profile.sub || !isValidEmail(profile.email)) {
        throw new Error('Google did not return an email address');
      }
      // Same Google account as before, or the same email from an
      // email signup — either way it is one account, not two.
      let user = findUserByGoogleId(db, profile.sub) || findUserByEmail(db, profile.email);
      if (user) {
        if (!user.google_id) {
          db.prepare('UPDATE users SET google_id = ?, auth_provider = ? WHERE id = ?').run(
            profile.sub,
            'google',
            user.id,
          );
          user = findUserById(db, user.id);
        }
      } else {
        user = createUser(db, {
          name: profile.name || profile.email.split('@')[0],
          email: profile.email,
          provider: 'google',
          googleId: profile.sub,
        });
      }
      signInUser(db, sessionSecret, res, user);
      res.redirect('/account.html?google=1');
    } catch (err) {
      console.error('Google sign-in failed:', err.message);
      res.status(502).send('Google sign-in failed. Please try again.');
    }
  });

  // --- Tool usage ping (browser tools) ---

  // The browser tools run locally, so the server cannot count them
  // itself. Each tool calls this once, before it starts work, and the
  // server checks the daily allowance and records the use. A 429
  // means the day's allowance for that tool is gone — the frontend
  // shows an upgrade prompt instead of running the tool.
  router.post('/use/:tool', (req, res) => {
    const tool = req.params.tool;
    if (!TOOL_SLUGS.has(tool)) {
      return res.status(400).json({ error: 'Unknown tool' });
    }
    const identity = resolveIdentity(db, req, sessionSecret);
    const result = toolRemaining(db, identity, tool);
    if (!result.allowed) {
      return res.status(429).json({
        error: `Daily limit reached for this tool (${result.limit} per day). Try again tomorrow.`,
        upgrade: identity.kind === 'anon' ? 'signup' : 'premium',
        limit: result.limit,
      });
    }
    recordToolUse(db, identity, tool);
    res.json({ ok: true, remaining: result.remaining - 1, limit: result.limit });
  });

  return router;
}
