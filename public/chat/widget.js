// This widget shares the site's origin and keeps its conversation in tab memory.
const root = document.querySelector('jica-chat').attachShadow({ mode: 'open' });
root.innerHTML = `
  <link rel="stylesheet" href="${new URL('./widget.css', import.meta.url).href}">
  <button class="launcher" type="button" aria-label="Open Astra chat" aria-expanded="false" aria-controls="panel">
    <span class="bubble-icon" aria-hidden="true"></span>
  </button>
  <section id="panel" role="dialog" aria-labelledby="chat-title" hidden>
    <header>
      <div><h2 id="chat-title">Astra chat</h2><p>GPT-6.2 Astra</p></div>
      <div class="actions">
        <button type="button" id="reset" hidden>New chat</button>
        <button type="button" id="close" aria-label="Close chat">×</button>
      </div>
    </header>
    <form id="gate">
      <label for="code">Chat passcode</label>
      <input id="code" type="password" autocomplete="off" maxlength="512" required>
      <button class="primary" type="submit">Unlock chat</button>
    </form>
    <div id="conversation" role="log" aria-label="Conversation" aria-live="polite" hidden></div>
    <p id="status" role="status"></p>
    <form id="composer" hidden>
      <label class="sr-only" for="draft">Message</label>
      <textarea id="draft" rows="2" maxlength="4000" placeholder="Message Astra…" required></textarea>
      <button class="primary" type="submit">Send</button>
    </form>
  </section>`;

const $ = selector => root.querySelector(selector);
const launcher = $('.launcher');
const panel = $('#panel');
const gate = $('#gate');
const code = $('#code');
const composer = $('#composer');
const draft = $('#draft');
const log = $('#conversation');
const status = $('#status');
const reset = $('#reset');
let passcode = '';
let history = [];
let busy = false;

function setOpen(open) {
  panel.hidden = !open;
  launcher.setAttribute('aria-expanded', String(open));
  launcher.setAttribute('aria-label', open ? 'Close Astra chat' : 'Open Astra chat');
  (open ? (passcode ? draft : code) : launcher).focus();
}

function setUnlocked(unlocked) {
  gate.hidden = unlocked;
  composer.hidden = !unlocked;
  log.hidden = !unlocked;
  reset.hidden = !unlocked;
  if (!panel.hidden) (unlocked ? draft : code).focus();
}

function setBusy(value) {
  busy = value;
  gate.querySelector('button').disabled = value;
  composer.querySelector('button').disabled = value;
  reset.disabled = value;
  draft.readOnly = value;
  code.readOnly = value;
}

async function request(data) {
  const response = await fetch('/api/chat', {
    method: 'POST', mode: 'same-origin', redirect: 'error', cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('The chat service is unavailable on this host.');
  }
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401) {
      passcode = '';
      setUnlocked(false);
    }
    throw new Error(result.error || 'Could not send the request. Please retry.');
  }
  return result;
}

function showMessage(role, text) {
  const row = document.createElement('div');
  row.className = 'message ' + role;
  const name = document.createElement('strong');
  name.textContent = role === 'user' ? 'You' : 'Astra';
  const body = document.createElement('p');
  body.textContent = text;
  row.append(name, body);
  log.append(row);
  log.scrollTop = log.scrollHeight;
  return row;
}

function recentContext(message) {
  const context = [message];
  let length = message.content.length;
  for (let i = history.length - 2; i >= 0 && context.length < 11; i -= 2) {
    length += history[i].content.length + history[i + 1].content.length;
    if (length > 24000) break;
    context.unshift(history[i], history[i + 1]);
  }
  return context;
}

launcher.addEventListener('click', () => setOpen(panel.hidden));
$('#close').addEventListener('click', () => setOpen(false));
panel.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    event.stopPropagation();
    setOpen(false);
  }
});

gate.addEventListener('submit', async event => {
  event.preventDefault();
  if (busy || !code.value) return;
  const entered = code.value;
  setBusy(true);
  status.textContent = 'Checking passcode…';
  try {
    const result = await request({ action: 'unlock', passcode: entered });
    if (result.unlocked !== true) throw new Error('Chat could not be unlocked.');
    passcode = entered;
    code.value = '';
    setUnlocked(true);
    status.textContent = '';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    setBusy(false);
  }
});

composer.addEventListener('submit', async event => {
  event.preventDefault();
  const text = draft.value.trim();
  if (busy || !passcode || !text) return;
  const user = { role: 'user', content: text };
  const pending = showMessage('user', text);
  draft.value = '';
  status.textContent = 'Astra is thinking…';
  setBusy(true);
  try {
    const result = await request({ action: 'chat', passcode, messages: recentContext(user) });
    if (typeof result.reply !== 'string' || !result.reply.trim()) throw new Error('The reply was empty. Please retry.');
    showMessage('assistant', result.reply);
    history.push(user, { role: 'assistant', content: result.reply });
    status.textContent = result.incomplete ? 'Reply stopped early. You can ask Astra to continue.' : '';
  } catch (error) {
    pending.remove();
    draft.value = text;
    status.textContent = error.message;
  } finally {
    setBusy(false);
    if (!panel.hidden && passcode && (root.activeElement === composer.querySelector('button') || !root.activeElement)) draft.focus();
  }
});

draft.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    composer.requestSubmit();
  }
});

reset.addEventListener('click', () => {
  history = [];
  log.replaceChildren();
  status.textContent = '';
  draft.value = '';
  draft.focus();
});
