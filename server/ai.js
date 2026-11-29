import { buildSystemPrompt } from './knowledge.js';

// Talks to Google Gemini (free tier) for the chat widget. The API key
// lives only in .env and only on the server — the browser never sees
// it, and this module never logs it. The fetch implementation can be
// swapped in tests, so no test ever calls Google.

// Default model: gemini-3.5-flash-lite. The full flash model allows
// only about 20 free requests a day for the whole site, which cannot
// cover the advertised caps (10/30/200 AI messages a day). The lite
// model allows about 500 free requests a day — same answers for short
// help questions, far more headroom. Set GEMINI_MODEL in .env to
// switch back, or enable billing in Google Cloud for the higher
// paid-tier limits.
export const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const GEMINI_URL = (model) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

export function isChatConfigured() {
  return Boolean(process.env.GEMINI_API_KEY);
}

// Asks Gemini one question. history is an array of {role, text}
// pairs for the conversation so far — the newest question is
// message, and history holds everything before it. The role on a
// history item is ignored (see below: everything is sent as 'user'),
// so callers can pass the conversation through as they keep it.
// Throws an Error with a short, user-safe message when Gemini cannot
// be reached or the key is missing.
export async function askGemini({ message, history = [] }, { fetchImpl = fetch, systemPrompt = null } = {}) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error('AI chat is not set up yet');
    err.code = 'NOT_CONFIGURED';
    throw err;
  }
  // The browser sends the conversation so far, but it is not
  // trusted to say who said what: a client could pass role 'model'
  // items and put words in the assistant's mouth, steering the next
  // answer. Every history item is therefore sent as 'user' — the
  // past turns are the visitor's side of the conversation, and the
  // model only ever speaks through its own replies.
  const contents = [
    ...history
      .filter((item) => item && typeof item.text === 'string' && item.text.trim())
      .slice(-10)
      .map((item) => ({
        role: 'user',
        // One history item is capped, so a single pasted wall of text
        // cannot smuggle a huge prompt past the 100 KB body limit.
        parts: [{ text: item.text.slice(0, 2000) }],
      })),
    { role: 'user', parts: [{ text: message }] },
  ];
  const res = await fetchImpl(GEMINI_URL(process.env.GEMINI_MODEL || GEMINI_MODEL), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: systemPrompt ?? buildSystemPrompt() }] },
      contents,
      generationConfig: { temperature: 0.7, maxOutputTokens: 600 },
    }),
  });
  if (!res.ok) {
    // The body may hold a Google error message — log it server-side
    // in the caller, never send it to the browser as-is.
    const err = new Error('The AI service did not answer');
    err.code = 'AI_FAILED';
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  const reply = data?.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || '')
    .join('')
    .trim();
  if (!reply) {
    const err = new Error('The AI service gave an empty answer');
    err.code = 'AI_EMPTY';
    throw err;
  }
  return reply;
}
