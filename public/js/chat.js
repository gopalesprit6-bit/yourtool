// Chat widget: a floating button, bottom right, on every page.
// Opens a small panel that talks to POST /api/ai/chat. The Gemini
// key stays on the server — this file only ever sends the user's
// message and the recent history. History is kept in localStorage
// (last 30 messages) so a conversation survives a reload. No login
// is needed to chat; the daily message cap depends on the tier
// (anonymous 10, free account 30, Premium 200).

const STORAGE_KEY = 'pdfkaro_chat_history';
const MAX_STORED = 30;

function loadHistory() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(saved) ? saved.slice(-MAX_STORED) : [];
  } catch {
    return [];
  }
}

function saveHistory(history) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(history.slice(-MAX_STORED)));
  } catch {
    // Private mode, or storage full — the chat still works, it just
    // won't remember anything after a reload.
  }
}

function buildWidget() {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'chat-fab';
  button.setAttribute('aria-label', 'Chat with PDFKaro assistant');
  button.textContent = '💬';

  const panel = document.createElement('div');
  panel.className = 'chat-panel';
  panel.hidden = true;
  panel.innerHTML =
    '<div class="chat-head"><strong>PDFKaro Assistant</strong>' +
    '<button type="button" aria-label="Close chat">✕</button></div>' +
    '<div class="chat-messages"></div>' +
    '<form class="chat-form"><input type="text" placeholder="Ask about any PDF tool…" autocomplete="off" maxlength="2000">' +
    '<button type="submit">Send</button></form>';

  document.body.append(button, panel);
  return { button, panel };
}

const { button, panel } = buildWidget();
const messagesEl = panel.querySelector('.chat-messages');
const form = panel.querySelector('.chat-form');
const input = form.querySelector('input');
const closeBtn = panel.querySelector('.chat-head button');

let history = loadHistory();

function addMessage(role, text) {
  const bubble = document.createElement('div');
  bubble.className = `chat-msg ${role}`;
  bubble.textContent = text;
  messagesEl.appendChild(bubble);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return bubble;
}

function renderHistory() {
  messagesEl.innerHTML = '';
  if (history.length === 0) {
    addMessage(
      'bot',
      'Hi! I can help with any PDFKaro tool — merging, splitting, compressing, converting to Word, OCR, and more. What do you want to do?',
    );
    return;
  }
  for (const item of history) addMessage(item.role === 'model' ? 'bot' : 'user', item.text);
}

button.addEventListener('click', () => {
  panel.hidden = !panel.hidden;
  if (!panel.hidden) {
    renderHistory();
    input.focus();
  }
});

closeBtn.addEventListener('click', () => {
  panel.hidden = true;
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  history.push({ role: 'user', text });
  addMessage('user', text);
  saveHistory(history);
  const typing = addMessage('bot', 'Typing…');
  typing.classList.add('typing');
  try {
    const res = await fetch('/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: text,
        history: history.slice(0, -1).map((item) => ({ role: item.role, text: item.text })),
      }),
    });
    const data = await res.json().catch(() => ({}));
    typing.remove();
    let reply;
    if (res.ok) {
      reply = data.reply;
    } else if (res.status === 429) {
      reply =
        (data.error || "You've used today's AI messages.") +
        (data.upgrade === 'signup'
          ? ' Sign up free for 30 messages a day.'
          : ' Upgrade to Premium for 200 messages a day.');
    } else if (res.status === 503) {
      reply = 'AI chat is not set up yet. Please try again later.';
    } else {
      reply = data.error || 'Sorry, something went wrong. Please try again.';
    }
    history.push({ role: 'model', text: reply });
    addMessage('bot', reply);
    saveHistory(history);
  } catch {
    typing.remove();
    const reply = 'Sorry, I could not reach the server. Check your connection and try again.';
    history.push({ role: 'model', text: reply });
    addMessage('bot', reply);
    saveHistory(history);
  }
});
