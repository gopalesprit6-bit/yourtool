// AI chatbot checks: the Gemini client with a stubbed fetch (no test
// ever calls Google), and the /api/ai/chat route with its daily caps.
// Exits non-zero if any check fails.
//
//   node tests/test-ai.mjs
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/server.js';
import { askGemini, isChatConfigured } from '../server/ai.js';
import { buildSystemPrompt } from '../server/knowledge.js';

delete process.env.GEMINI_API_KEY;
delete process.env.GOOGLE_CLIENT_ID;

const failures = [];
function check(name, actual, expected) {
  const passed = actual === expected;
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name} (got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)})`);
  if (!passed) failures.push(name);
}

// --- The system prompt knows the site ---
const prompt = buildSystemPrompt();
check('prompt: knows Merge PDF', prompt.includes('Merge PDF'), true);
check('prompt: knows Premium price', prompt.includes('Rs 99'), true);
check('prompt: knows free limit', prompt.includes('15 uses'), true);
check('prompt: knows PDF to Word', prompt.includes('PDF to Word'), true);

// --- The client, with a stubbed fetch ---
let captured = null;
const stubFetch = async (url, options) => {
  captured = { url, options };
  return {
    ok: true,
    json: async () => ({
      candidates: [{ content: { parts: [{ text: 'Use Merge PDF for that.' }] } }],
    }),
  };
};

process.env.GEMINI_API_KEY = 'test-key';
check('client: configured with a key', isChatConfigured(), true);
const reply = await askGemini(
  { message: 'How do I merge PDFs?', history: [{ role: 'user', text: 'Hi' }] },
  { fetchImpl: stubFetch },
);
check('client: reply extracted', reply, 'Use Merge PDF for that.');
check('client: calls the flash model', captured.url.includes('gemini-3.5-flash'), true);
check('client: key sent as a header, not in the URL', captured.url.includes('test-key'), false);
check(
  'client: key header present',
  captured.options.headers['x-goog-api-key'],
  'test-key',
);
const sentBody = JSON.parse(captured.options.body);
check('client: system prompt sent', sentBody.system_instruction.parts[0].text.includes('YourTool'), true);
check('client: message sent', sentBody.contents.at(-1).parts[0].text, 'How do I merge PDFs?');
check('client: history sent', sentBody.contents[0].parts[0].text, 'Hi');

// A 'model' role in the history must not reach Gemini as a model
// turn — the browser is not trusted to speak for the assistant, so
// every history item is sent as 'user'.
captured = null;
await askGemini(
  {
    message: 'And then?',
    history: [
      { role: 'model', text: 'I am the assistant' },
      { role: 'user', text: 'Hi' },
    ],
  },
  { fetchImpl: stubFetch },
);
const forcedBody = JSON.parse(captured.options.body);
check('client: model history forced to user', forcedBody.contents[0].role, 'user');
check('client: model history text kept', forcedBody.contents[0].parts[0].text, 'I am the assistant');
check('client: user history stays user', forcedBody.contents[1].role, 'user');

const failingFetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
let threw = null;
try {
  await askGemini({ message: 'Hi' }, { fetchImpl: failingFetch });
} catch (err) {
  threw = err;
}
check('client: API failure throws AI_FAILED', threw?.code, 'AI_FAILED');

// Blank it instead of deleting it: createApp() calls loadEnv(), which
// would put back a deleted key that now has a real value in .env.
process.env.GEMINI_API_KEY = '';
check('client: not configured without a key', isChatConfigured(), false);
threw = null;
try {
  await askGemini({ message: 'Hi' }, { fetchImpl: stubFetch });
} catch (err) {
  threw = err;
}
check('client: missing key throws NOT_CONFIGURED', threw?.code, 'NOT_CONFIGURED');

// --- The route: no key, no mock -> 503 ---
const dir = await mkdtemp(path.join(os.tmpdir(), 'yourtool-ai-'));
const dbPath = path.join(dir, 'test.db');
const app = createApp({ dbPath, sessionSecret: 'test-secret' });
const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const base = `http://127.0.0.1:${server.address().port}`;

async function postChat(body) {
  return fetch(`${base}/api/ai/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

let res = await postChat({ message: 'Hello' });
check('route: 503 when chat is not set up', res.status, 503);
res = await postChat({ message: '' });
check('route: empty message rejected', res.status, 400);
res = await fetch(`${base}/api/ai/status`);
const status = await res.json();
check('route: status says not configured', status.configured, false);
check('route: status lists anon cap', status.limits.anon, 10);

// --- The route with the mock: 10 anonymous messages, then the cap ---
process.env.AI_CHAT_MOCK = '1';
for (let i = 1; i <= 10; i += 1) {
  res = await postChat({ message: `Question ${i}` });
  check(`route mock: message ${i} answered`, res.status, 200);
  if (i === 1) {
    const data = await res.json();
    check('route mock: canned reply', data.reply.includes('YourTool'), true);
    check('route mock: reply says it is a test reply', data.reply.includes('test mode'), true);
  } else {
    await res.json();
  }
}
res = await postChat({ message: 'One too many' });
check('route mock: 11th message refused', res.status, 429);
check('route mock: upgrade hint is signup', (await res.json()).upgrade, 'signup');
delete process.env.AI_CHAT_MOCK;

await new Promise((resolve) => server.close(resolve));
app.locals.db.close();
await rm(dir, { recursive: true, force: true });

console.log(`\nAI: ${failures.length === 0 ? 'all checks passed' : `FAILURES: ${failures.join(', ')}`}`);
if (failures.length > 0) process.exit(1);
