import { createHash, timingSafeEqual } from 'node:crypto';

const MAX_INPUT_CHARS = 24000;
const MAX_BODY_BYTES = 160000;
const MAX_CALLS_PER_MINUTE = 12;
const recentCalls = [];

function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

function digest(value) {
  return createHash('sha256').update(value).digest();
}

async function readPayload(request) {
  if (Number(request.headers.get('content-length')) > MAX_BODY_BYTES) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

function validMessages(messages) {
  if (!Array.isArray(messages) || messages.length > 11 || messages.length % 2 !== 1) return false;
  let chars = 0;
  return messages.every((message, index) => {
    const role = index % 2 ? 'assistant' : 'user';
    if (message?.role !== role || typeof message.content !== 'string' || !message.content.trim()) return false;
    chars += message.content.length;
    return chars <= MAX_INPUT_CHARS && (role !== 'user' || message.content.length <= 4000);
  });
}

export async function POST(request) {
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    return json({ error: 'Chat requests must use JSON.' }, 415);
  }
  const apiKey = process.env.OPENAI_API_KEY;
  const expectedCode = process.env.CHAT_PASSCODE;
  if (!apiKey || !expectedCode?.trim()) return json({ error: 'Chat setup is incomplete.' }, 503);

  const payload = await readPayload(request);
  if (!payload || typeof payload !== 'object') return json({ error: 'Invalid chat request.' }, 400);
  if (typeof payload.passcode !== 'string' || !timingSafeEqual(digest(payload.passcode), digest(expectedCode))) {
    return json({ error: 'Incorrect chat passcode.' }, 401);
  }
  if (payload.action === 'unlock') return json({ unlocked: true });
  if (payload.action !== 'chat' || !validMessages(payload.messages)) {
    return json({ error: 'Send a shorter message or start a new chat.' }, 400);
  }

  const now = Date.now();
  while (recentCalls.length && recentCalls[0] <= now - 60000) recentCalls.shift();
  if (recentCalls.length >= MAX_CALLS_PER_MINUTE) {
    return json({ error: 'Chat is busy. Try again in a minute.' }, 429, { 'Retry-After': '60' });
  }
  recentCalls.push(now);

  const timeout = AbortSignal.timeout(105000);
  try {
    // Construct the provider request from scratch. Browser headers and the chat passcode stay here.
    const upstream = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      redirect: 'error',
      signal: AbortSignal.any([request.signal, timeout]),
      body: JSON.stringify({
        model: 'gpt-6.2-astra',
        input: payload.messages.map(({ role, content }) => ({ role, content })),
        max_output_tokens: 4096,
        store: false
      })
    });
    if (upstream.status === 429) return json({ error: 'The model has reached its current usage limit.' }, 429);
    if (!upstream.ok) return json({ error: 'The model is unavailable. Check the server’s API access.' }, 502);
    const result = await upstream.json();
    if (!['completed', 'incomplete'].includes(result.status)) return json({ error: 'The model could not complete the reply.' }, 502);
    const reply = (result.output || [])
      .filter(item => item.type === 'message' && item.role === 'assistant')
      .flatMap(item => item.content || [])
      .map(part => part.type === 'output_text' ? part.text : part.type === 'refusal' ? part.refusal : '')
      .filter(Boolean).join('\n');
    if (!reply.trim()) return json({ error: 'No text was returned. Try a shorter question.' }, 502);
    return json({ reply, incomplete: result.status === 'incomplete' });
  } catch {
    return timeout.aborted
      ? json({ error: 'The model took too long. Try a shorter question.' }, 504)
      : json({ error: 'The model connection was interrupted. Please retry.' }, 502);
  }
}
