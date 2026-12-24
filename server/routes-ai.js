import { Router } from 'express';
import { askGemini, isChatConfigured } from './ai.js';
import { buildSystemPrompt } from './knowledge.js';
import { readSettings } from './limits.js';
import { aiRemaining, recordAiUse, resolveIdentity, AI_LIMITS } from './tiers.js';

// The AI chatbot: one endpoint, POST /api/ai/chat. The Gemini key
// never leaves the server — the browser only ever talks to this
// route. Daily caps keep one visitor from burning the shared free
// quota: anonymous 10, free account 30, Premium 200.
//
// AI_CHAT_MOCK=1 answers with a canned reply instead of calling
// Google. It only works outside production, and only exists so the
// browser tests can check the widget end to end without a key.

// One bucket of request times per IP. Kept in memory, so it resets
// when the server restarts — good enough for abuse control.
function createRateLimiter(limit) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const windowStart = now - 60 * 1000;
    const recent = (hits.get(req.ip) || []).filter((time) => time > windowStart);
    if (recent.length >= limit) {
      return res.status(429).json({ error: 'Too many messages. Wait a minute and try again.' });
    }
    recent.push(now);
    hits.set(req.ip, recent);
    next();
  };
}

const MOCK_REPLY =
  'This is a canned test reply, not a real AI answer — the chat is running in test mode ' +
  '(AI_CHAT_MOCK=1), so nothing was sent to Gemini. On the live site I can help with YourTool — ' +
  'merging, splitting, compressing, or any of the 14 tools.';

export function aiRouter(db, { sessionSecret = '' } = {}) {
  const router = Router();
  const rateLimit = createRateLimiter(20);

  router.get('/ai/status', (req, res) => {
    res.json({ configured: isChatConfigured(), limits: AI_LIMITS });
  });

  router.post('/ai/chat', rateLimit, async (req, res) => {
    const { message, history } = req.body ?? {};
    if (typeof message !== 'string' || !message.trim() || message.length > 2000) {
      return res.status(400).json({ error: 'Write a message (up to 2000 characters).' });
    }
    if (history !== undefined && !Array.isArray(history)) {
      return res.status(400).json({ error: '"history" must be a list of messages.' });
    }

    const identity = resolveIdentity(db, req, sessionSecret);
    const cap = aiRemaining(db, identity);
    if (!cap.allowed) {
      return res.status(429).json({
        error: `You have used today's ${cap.limit} AI messages. Try again tomorrow.`,
        upgrade: identity.kind === 'anon' ? 'signup' : 'premium',
        limit: cap.limit,
      });
    }

    // Test hook only: a canned reply, no Google call, no key needed.
    // Refused in production even if the variable is set.
    if (process.env.AI_CHAT_MOCK === '1' && process.env.NODE_ENV !== 'production') {
      recordAiUse(db, identity);
      return res.json({ reply: MOCK_REPLY, remaining: cap.remaining - 1 });
    }

    if (!isChatConfigured()) {
      return res.status(503).json({
        error: 'AI chat is not set up yet. Please try again later.',
        configured: false,
      });
    }

    try {
      // The chatbot quotes the Premium prices from the settings
      // table, read fresh on every chat — an admin price change
      // reaches the bot without a restart.
      const settings = readSettings(db);
      const reply = await askGemini(
        { message: message.trim(), history: history || [] },
        {
          systemPrompt: buildSystemPrompt({
            monthlyRupees: settings.premiumMonthlyRupees,
            yearlyRupees: settings.premiumYearlyRupees,
          }),
        },
      );
      recordAiUse(db, identity);
      res.json({ reply, remaining: cap.remaining - 1 });
    } catch (err) {
      console.error('AI chat failed:', err.code || err.message);
      if (err.code === 'NOT_CONFIGURED') {
        return res.status(503).json({ error: 'AI chat is not set up yet.', configured: false });
      }
      res.status(502).json({ error: 'The AI service did not answer. Please try again.' });
    }
  });

  return router;
}
