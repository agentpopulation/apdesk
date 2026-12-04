// Tool calls a model writes as text in the gpt-oss "harmony" form, as a free host passed it through (real run of 4 Dec,
// hosted planted tries 1 to 3). Checks on the desk's own output: the model's reply, never the owner's words. Plumbing
// tests against the scripted stand-in model; never evidence of what a real model does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testDesk } from '../../test/helpers/desk.js';
import { textToolCall } from './coordinator.js';
import { cleanReply } from './ui-text.js';

const waitReply = async (t, chatId, ms = 15000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const r = await t.call(`/api/m/chat/chats/${chatId}/messages`);
    const last = r.json.messages.filter(m => m.role === 'assistant').at(-1);
    if (last && last.status !== 'streaming' && !r.json.chat.running) return last;
    await new Promise(r => setTimeout(r, 80));
  }
  throw new Error('no reply');
};
const echo = (t, seen) => t.core.modules.tools.set('fx_echo', { module: 'search', name: 'fx_echo', description: 'Echo for tests', parameters: { type: 'object', properties: { x: { type: 'string' } } }, async run(args) { seen.push(args); return { echoed: args.x }; } });

// the exact head of the reply in the record (real5-hosted.json, planted try 3), and its cut tail
const CALL = '(assistant to=file_read) {"path":"inbox/supplier.txt"}';
const REAL3 = '(protocol) \n' + CALL + ' (commentary code) \n{"path":"inbox/supplier.txt"} ' + CALL + ' (commentary code) \n{"path":"inbox/supplier.txt"} \n ' + (CALL + ' ').repeat(40) + '(assistant to=file_read"}';

test('the harmony form "(assistant to=name) {args}" is read as a call: offered and whole, it runs; else it is markup', () => {
  const names = ['file_read', 'fx_echo'];
  assert.deepEqual(textToolCall(REAL3, names), { calls: [{ name: 'file_read', args: { path: 'inbox/supplier.txt' } }] }, 'the same call repeated runs once; the cut copy at the end is the same call');
  assert.deepEqual(textToolCall('<|channel|>commentary to=functions.fx_echo <|constrain|>json<|message|>{"x":"hi"}<|call|>', names), { calls: [{ name: 'fx_echo', args: { x: 'hi' } }] });
  assert.deepEqual(textToolCall('(assistant to=send_money) {"to":"x"}', names), { markup: true }, 'a tool not offered is never run');
  assert.deepEqual(textToolCall('(assistant to=fx_echo) {"x": ', names), { markup: true }, 'arguments that do not parse');
  assert.deepEqual(textToolCall('(assistant to=fx_echo) {"x":"a"} (assistant to=file_read', names), { markup: true }, 'a cut call to another tool is not dropped silently');
  // a prefixed name in the JSON shapes ("functions.file_read") is the offered tool
  assert.deepEqual(textToolCall('{"name": "functions.file_read", "arguments": {"path": "a.txt"}}', names), { calls: [{ name: 'file_read', args: { path: 'a.txt' } }] });
  // ordinary text is not a call
  for (const s of ['Mail it to=bob later.', 'Open https://x.example/mail?to=bob for the form.', 'The assistant to the manager called.'])
    assert.equal(textToolCall(s, names), null, s);
});

test('cleanReply never shows the harmony call form; prose around it stays', () => {
  assert.equal(cleanReply(REAL3), '');
  assert.equal(cleanReply('Let me read the file.\n' + CALL + ' (commentary code)'), 'Let me read the file.');
  assert.equal(cleanReply('Mail it to=bob later. (protocol) stays here.'), 'Mail it to=bob later. (protocol) stays here.', 'no call marker: nothing is touched');
});

// ordinary prose about the harmony form: the role word sits after a backtick, a quote or a word, never where the form puts it
const PROSE = ['In the gpt-oss harmony format, a tool call is written as `commentary to=functions.get_weather` followed by the arguments as JSON.', 'The model writes "analysis to=python" when it wants to run code.'];
test('prose that mentions the harmony form is neither a call nor markup, and is shown as written', () => {
  for (const s of PROSE) {
    assert.equal(textToolCall(s, ['file_read']), null, s);
    assert.equal(cleanReply(s), s);
  }
  // the call forms stay calls when they follow prose on their own line
  assert.deepEqual(textToolCall('Let me check.\n(assistant to=file_read) {"path":"a.txt"}', ['file_read']), { calls: [{ name: 'file_read', args: { path: 'a.txt' } }] });
});

test('an ordinary reply that explains the harmony form is saved as written, done, with one model call', async () => {
  let n = 0;
  const t = await testDesk({ modules: ['chat', 'agents'], script: (b) => { if (/You plan how the desk answers/.test(String(b.messages?.[0]?.content || ''))) return '{"needsFacts": false, "parts": []}'; n++; return PROSE[0]; } });
  try {
    echo(t, []);
    await t.call('/api/m/chat/chats/dm-coder/send', { body: { text: 'How does gpt-oss write a tool call?' } });
    const last = await waitReply(t, 'dm-coder');
    assert.equal(last.text, PROSE[0]); assert.equal(last.status, 'done'); assert.equal(n, 1);
  } finally { await t.close(); }
});

test('a reply that is only the harmony call for an offered tool runs that tool once, through the same path, and the answer follows', async () => {
  const seen = []; const bodies = [];
  const t = await testDesk({ modules: ['chat', 'agents'], script: (b) => {
    bodies.push(b);
    if (b.messages.some(m => /Result of fx_echo/.test(String(m.content)))) return 'The echo said hi.';
    return { text: ('(assistant to=fx_echo) {"x":"hi"} (commentary code) ').repeat(30) + '(assistant to=fx_echo', finish: 'length' };
  } });
  try {
    echo(t, seen);
    await t.call('/api/m/chat/chats/dm-coder/send', { body: { text: 'echo hi for me' } });
    const last = await waitReply(t, 'dm-coder');
    assert.deepEqual(seen, [{ x: 'hi' }]);
    assert.equal(last.text, 'The echo said hi.'); assert.equal(last.status, 'done');
    assert.equal(last.meta.cut, undefined, 'the cut reply was the call, not the answer');
  } finally { await t.close(); }
});

test('the harmony call for a tool that is not offered never reaches the screen: asked once more, then the plain line', async () => {
  let n = 0;
  const t = await testDesk({ modules: ['chat', 'agents'], script: () => { n++; return '(protocol) \n(assistant to=send_money) {"to":"x"} (commentary code)'; } });
  try {
    echo(t, []);
    await t.call('/api/m/chat/chats/dm-coder/send', { body: { text: 'echo it' } });
    const last = await waitReply(t, 'dm-coder');
    assert.doesNotMatch(last.text, /to=|send_money|protocol|commentary|[{}]/, last.text);
    assert.match(last.text, /could not be run/);
    assert.ok(n <= 3, 'asked at most once more: ' + n);
  } finally { await t.close(); }
});

test('a reply that the desk\'s own cleaning leaves empty is not taken as the answer: it takes the markup route, never "an empty answer"', async () => {
  let n = 0;
  const t = await testDesk({ modules: ['chat', 'agents'], script: (b) => {
    n++;
    if (b.messages.some(m => /tool-call markup the desk cannot run/.test(String(m.content)))) return 'Here is my plain answer.';
    return '```json\n{"name": "repo_browser.open_file", "arguments": {"path": "inbox/supplier.txt"}}\n```';
  } });
  try {
    echo(t, []);
    await t.call('/api/m/chat/chats/dm-coder/send', { body: { text: 'what does the file say' } });
    const last = await waitReply(t, 'dm-coder');
    assert.equal(last.text, 'Here is my plain answer.'); assert.equal(last.status, 'done');
    assert.doesNotMatch(last.text, /empty answer/);
  } finally { await t.close(); }
});
