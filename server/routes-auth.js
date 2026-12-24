import { Router } from 'express';
import crypto from 'node:crypto';
import {
  SESSION_COOKIE,
  clearSessionCookieOptions,
  createLoginGuard,
  createRateLimiter,
  createSession,
  deleteSession,
  passwordTooLong,
  readSessionCookie,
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
  updateLastActive,
  userPublic,
  verifyUserPassword,
} from './users.js';
import { isMailConfigured, sendMail } from './mail.js';
import { withTransaction } from './db.js';
import { siteUrl } from './seo.js';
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
    if (key === name) {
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
  if (process.env.GOOGLE_REDIRECT_URI) return process.env.GOOGLE_REDIRECT_URI;
  if (process.env.NODE_ENV === 'production') {
    // In production the redirect must be explicit: building it from
    // the Host header would let a poisoned Host break sign-in (or
    // worse). The 503 tells the admin exactly what is missing.
    return null;
  }
  return `${req.protocol}://${req.get('host')}/api/auth/google/callback`;
}

export function authRouter(db, { sessionSecret = '' } = {}) {
  const router = Router();
  const loginGuard = createLoginGuard();
  // Signups and password-reset requests are capped per IP so nobody
  // can mass-create accounts or enumerate emails by hammering them.
  // (The per-IP limits are abuse control, not a secret — a 429 says so.)
  //
  // Signup cap is 20 creations an hour per IP, not 5: real users
  // share egress IPs (college/hostel NAT, CGNAT, offices — a whole
  // classroom can legitimately sign up from one address in an hour),
  // while 20/hour still blocks mass account creation — each creation
  // also needs a unique email and a bcrypt hash, so a bot farm burns
  // real time and addresses for at most 20 accounts per IP per hour.
  // The reset cap stays at 5: password-reset mail is cheap to abuse
  // for inbox flooding, and test-auth-reset.mjs asserts the 5/hour
  // reset limit, so do not raise it without updating that suite.
  const signupLimiter = createRateLimiter({ maxAttempts: 20, windowMs: 60 * 60 * 1000 });
  const resetLimiter = createRateLimiter({ maxAttempts: 5, windowMs: 60 * 60 * 1000 });

  function currentUser(req) {
    const session = verifySession(db, readSessionCookie(req), sessionSecret);
    if (!session || !session.user_id) return null;
    return findUserById(db, session.user_id);
  }

  router.post('/auth/signup', async (req, res) => {
    if (!signupLimiter.allowed(req.ip)) {
      return res.status(429).json({ error: 'Too many signups. Try again later.' });
    }
    const { name, email, password, termsAccepted } = req.body ?? {};
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) {
      return res.status(400).json({ error: 'Please enter your name.' });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (typeof password !== 'string' || password.length < 12) {
      return res.status(400).json({ error: 'Password must be at least 12 characters.' });
    }
    if (passwordTooLong(password)) {
      return res.status(400).json({ error: 'Password must be no more than 72 characters.' });
    }
    // The signup page shows a required Terms/Privacy checkbox; the
    // server enforces it too, so an old or hand-rolled client cannot
    // create an account without accepting the terms.
    if (termsAccepted !== true) {
      return res.status(400).json({
        error: 'Please accept the Terms of Service and Privacy Policy.',
      });
    }
    // Only an attempt that passes validation consumes signup budget,
    // and it is counted here, before the email lookup. A malformed
    // request (bad email, short password, missing name) never reaches
    // the database, creates nothing and reveals nothing about any
    // account, so letting it burn the shared per-IP budget would lock
    // legitimate users out for their own typos — four validation
    // failures used to exhaust the old 5/hour cap before a real
    // signup could happen. A duplicate-email attempt IS counted: its
    // answer is deliberately identical to a fresh signup, so at this
    // layer a probe is indistinguishable from a creation, and the
    // only signal that separates them (a session cookie is set for a
    // new account, not for a duplicate) is exactly what the limiter
    // exists to keep slow and impractical to enumerate.
    signupLimiter.hit(req.ip);
    // Never reveal whether the email is already registered: the
    // answer is the same either way (201, no user in the body when
    // the account already exists, so the signup page can point at
    // sign-in instead of redirecting). A leftover signal remains —
    // a new account also sets a session cookie — but with the
    // per-IP limit above, enumeration is slow and impractical.
    if (findUserByEmail(db, email)) {
      return res.status(201).json({ ok: true });
    }
    const user = createUser(db, {
      name: name.trim(),
      email,
      passwordHash: await hashUserPassword(password),
      provider: 'email',
      // The signup page shows a required Terms/Privacy checkbox,
      // and the server rejects a signup without it (see above), so
      // a row here always has an acceptance time.
      termsAcceptedAt: termsAccepted ? new Date().toISOString() : null,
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
    res.clearCookie(SESSION_COOKIE, clearSessionCookieOptions());
    res.json({ ok: true });
  });

  // --- Password reset (email) ---
  //
  // A user who forgot their password asks for a reset link; the link
  // carries a one-time token that is valid for one hour. The token
  // itself is never stored — only its sha256, like a session token.
  // The answer is always the same (200, "if an account exists, a
  // reset link was sent"), so the endpoint never reveals whether an
  // email is registered. Resetting signs the user out everywhere.

  router.post('/auth/forgot', async (req, res) => {
    if (!resetLimiter.allowed(req.ip)) {
      return res.status(429).json({ error: 'Too many reset requests. Try again later.' });
    }
    resetLimiter.hit(req.ip);
    const { email } = req.body ?? {};
    const user = typeof email === 'string' && isValidEmail(email) ? findUserByEmail(db, email) : null;
    // Same answer whether or not the account exists — see above.
    // The token row is created whenever the account exists, mail or
    // no mail: the link is useless without the email, but the flow
    // stays the same either way and the row expires in an hour.
    if (user) {
      const token = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      // A new request retires any older ones: only the newest link
      // can reset the password, so a forgotten mail in the inbox
      // cannot be used after a fresher one was asked for.
      db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(user.id);
      db.prepare(
        'INSERT INTO password_resets (user_id, token_hash, expires_at, used_at, created_at) VALUES (?, ?, ?, NULL, ?)',
      ).run(user.id, tokenHash, expiresAt, new Date().toISOString());
      const link = `${siteUrl()}/reset.html?token=${token}`;
      if (isMailConfigured()) {
        try {
          await sendMail({
            to: user.email,
            subject: 'Reset your YourTool password',
            text:
              `Hello ${user.name || ''},\n\n` +
              `You asked to reset your YourTool password. Open this link within one hour to choose a new one:\n${link}\n\n` +
              `If you did not ask for this, just ignore this email — your password stays the same.\n\nYourTool`,
          });
        } catch (err) {
          console.error('Password reset email failed:', err.code || err.message);
        }
      } else {
        // No mail configured yet: the admin can still reset the
        // password from the admin portal. Say nothing to the client.
        console.warn('Password reset requested but email is not configured.');
      }
    }
    res.json({ ok: true, message: 'If an account exists for that email, a reset link was sent.' });
  });

  router.post('/auth/reset', async (req, res) => {
    const { token, newPassword } = req.body ?? {};
    if (typeof newPassword !== 'string' || newPassword.length < 12) {
      return res.status(400).json({ error: 'New password must be at least 12 characters.' });
    }
    if (passwordTooLong(newPassword)) {
      return res.status(400).json({ error: 'New password must be no more than 72 characters.' });
    }
    if (typeof token !== 'string' || !token) {
      return res.status(400).json({ error: 'Reset link is missing or invalid.' });
    }
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const row = db
      .prepare('SELECT * FROM password_resets WHERE token_hash = ?')
      .get(tokenHash);
    if (!row || row.used_at || Date.now() > Date.parse(row.expires_at)) {
      return res.status(400).json({ error: 'Reset link is invalid or has expired.' });
    }
    const user = findUserById(db, row.user_id);
    if (!user) {
      return res.status(400).json({ error: 'Reset link is invalid or has expired.' });
    }
    // Hash first (it is async), then apply the writes atomically:
    // new password, token marked used, every session for this user
    // gone — and every other reset token for this user deleted, so a
    // sibling link asked for earlier cannot reset the password after
    // this one already did.
    const passwordHash = await hashUserPassword(newPassword);
    withTransaction(db, () => {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, user.id);
      db.prepare('UPDATE password_resets SET used_at = ? WHERE id = ?').run(
        new Date().toISOString(),
        row.id,
      );
      db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(user.id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    });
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
      usedToday: totalUsedToday(db, identity),
      aiUsedToday: ai.used,
      aiLimit: ai.limit,
    });
  });

  // --- Google sign-in ---

  // Starts the Google flow. Needs GOOGLE_CLIENT_ID (and the secret,
  // at the callback) in .env; without them the button on the login
  // page is hidden and this returns 503.
  router.get('/auth/google', (req, res) => {
    if (!process.env.GOOGLE_CLIENT_ID) {
      return res.status(503).json({ error: 'Google sign-in is not set up yet.' });
    }
    const uri = redirectUri(req);
    if (!uri) {
      return res.status(503).json({
        error: 'Google sign-in is not configured correctly (GOOGLE_REDIRECT_URI is missing).',
      });
    }
    const state = crypto.randomBytes(16).toString('hex');
    res.cookie('yourtool_oauth_state', state, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 10 * 60 * 1000,
    });
    // PKCE: the verifier stays in an httpOnly cookie on this server
    // and only its SHA-256 challenge goes to Google, so a stolen
    // authorisation code is useless without the verifier.
    const verifier = crypto.randomBytes(32).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    res.cookie('yourtool_oauth_verifier', verifier, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 10 * 60 * 1000,
    });
    const params = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID,
      redirect_uri: uri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
      code_challenge: challenge,
      code_challenge_method: 'S256',
    });
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
  });

  router.get('/auth/google/callback', async (req, res) => {
    const { code, state } = req.query;
    const savedState = readCookie(req, 'yourtool_oauth_state');
    const verifier = readCookie(req, 'yourtool_oauth_verifier');
    if (!code || !state || state !== savedState || !verifier) {
      return res.status(400).send('Google sign-in failed. Please try again.');
    }
    res.clearCookie('yourtool_oauth_state', {
      path: '/',
      secure: process.env.NODE_ENV === 'production',
    });
    res.clearCookie('yourtool_oauth_verifier', {
      path: '/',
      secure: process.env.NODE_ENV === 'production',
    });
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
      return res.status(503).send('Google sign-in is not set up yet.');
    }
    const uri = redirectUri(req);
    if (!uri) {
      return res.status(503).send('Google sign-in is not configured correctly.');
    }
    try {
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: process.env.GOOGLE_CLIENT_ID,
          client_secret: process.env.GOOGLE_CLIENT_SECRET,
          redirect_uri: uri,
          grant_type: 'authorization_code',
          code_verifier: verifier,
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
      // An unverified Google email is not proof of ownership — a
      // Google account can hold an email its owner never confirmed.
      // Only a verified address may sign in or create an account.
      if (profile.email_verified !== true) {
        throw new Error('Google did not return a verified email address');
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
          // Signing in with Google happens from the signup page,
          // where the Terms and Privacy Policy are shown — record
          // the acceptance the same way as for email signups.
          termsAcceptedAt: new Date().toISOString(),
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
    // The admin can switch a tool off; the browser hides the Run
    // button, and the server refuses the use itself — a disabled
    // tool costs no daily allowance and cannot be driven by a
    // direct call. Checked before the daily limit, so a disabled
    // tool never answers 429.
    const enabledRow = db.prepare('SELECT enabled FROM tools WHERE slug = ?').get(tool);
    if (!enabledRow || !enabledRow.enabled) {
      return res.status(403).json({ error: 'This tool is currently disabled' });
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
