// What the real asks of 4 Dec 2026 showed: the planning call's wait on a model on this PC, the line when no plan came, the
// desk's own answer envelope, the ending when a tool finished and the model then stopped, and memory lines that are the
// owner's own. Plumbing tests against a scripted stand-in model: never evidence of what a real model does. No script here
// reads the owner's words; every scripted answer is fixed in advance.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testDesk } from '../../test/helpers/desk.js';
import { cleanReply, envelopeText, previewText } from './ui-text.js';
import { NO_PLAN_LINE, NO_TOOLS_LINE } from './research.js';
import { learnedIn } from './coordinator.js';

const PLAN = /You plan how the desk answers/;
const isPlan = (b) => PLAN.test(String(b.messages?.[0]?.content || ''));
const isTurn = (b) => /^You are the /.test(String(b.messages?.[0]?.content || ''));
const isChoice = (b) => /Reply with one word: GO or PASS/.test(String(b.messages?.[0]?.content || ''));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const waitFor = async (fn, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await fn(); if (v) return v; await sleep(50); } throw new Error('timed out'); };
const waitReply = async (t, chatId) => waitFor(async () => { const r = await t.call(`/api/m/chat/chats/${chatId}/messages`); const last = r.json.messages.filter(m => m.role === 'assistant').at(-1); return last && last.status !== 'streaming' && !r.json.chat.running ? last : null; });
const MODS = ['chat', 'agents', 'files', 'office', 'flows', 'tasks', 'memory'];
const send = (t, text, chatId = 'dm-coordinator') => t.call(`/api/m/chat/chats/${chatId}/send`, { body: { text } });
/** Every planning call's limit as the chat passed it to the door. */
const watchPlans = (t) => { const seen = []; const chat = t.core.model.chat.bind(t.core.model); t.core.model.chat = (o) => { if (o.purpose === 'plan') seen.push(o.deadlineMs); return chat(o); }; return seen; };

// ---------- 1. the planning call's wait
test('a model on this PC first: the planning call waits what the door says this request needs, plus room to write the plan', async () => {
  const t = await testDesk({ modules: MODS, script: (b) => isPlan(b) ? '{"groups": ["files"], "needsFacts": false, "parts": []}' : 'Here it is.' });
  try {
    const asked = []; t.core.model.firstWait = (o) => { asked.push(o); return { ms: 400000, local: true }; };
    const limits = watchPlans(t);
    await send(t, 'Anything at all.'); const last = await waitReply(t, 'dm-coordinator');
    assert.ok(limits.length >= 1);
    assert.ok(limits[0] >= 400000 && limits[0] <= 400000 + 60000, `the plan's limit follows firstWait: ${limits[0]}`);
    assert.ok(asked.some(o => o.purpose === 'plan' && Array.isArray(o.messages) && PLAN.test(o.messages[0].content)), 'the door was asked about the planning request itself');
    assert.equal(last.meta.toolGroups.how, 'chosen by the plan');
  } finally { await t.close(); }
});

test('a hosted model first: the planning call keeps its 30-second limit', async () => {
  const t = await testDesk({ modules: MODS, script: (b) => isPlan(b) ? '{"groups": [], "needsFacts": false, "parts": []}' : 'Hello.' });
  try {
    t.core.model.firstWait = () => ({ ms: 150000, local: false });
    const limits = watchPlans(t);
    await send(t, 'Anything at all.'); await waitReply(t, 'dm-coordinator');
    assert.deepEqual(limits, [30000]);
  } finally { await t.close(); }
});

test('a group: each agent\'s own short choice waits like a plan on a model on this PC, and keeps 25 seconds on a hosted one', async () => {
  for (const [local, want] of [[true, (ms) => ms >= 300000], [false, (ms) => ms === 25000]]) {
    const t = await testDesk({ modules: ['chat', 'agents'], script: (b) => isPlan(b) ? '{"needsFacts": false, "parts": []}' : isChoice(b) ? 'PASS' : 'Hello.' });
    try {
      t.core.model.firstWait = () => ({ ms: 300000, local });
      const limits = watchPlans(t);
      await t.call('/api/m/chat/chats/everyone/send', { body: { text: 'Anything at all.' } });
      await waitFor(async () => { const r = await t.call('/api/m/chat/chats/everyone/messages'); return !r.json.chat.running && r.json.messages.some(m => m.role === 'assistant' && m.status !== 'streaming'); });
      assert.ok(limits.length >= 2, JSON.stringify(limits));
      for (const ms of limits) assert.ok(want(ms), `local ${local}: ${ms}`);
    } finally { await t.close(); }
  }
});

// ---------- 2. the line when no plan came
test('no plan for a role with many tools and no tool used: one plain line that says no tools were used, not the research line', async () => {
  const t = await testDesk({ modules: [...MODS, 'search'], script: (b) => isPlan(b) ? 'not a plan at all' : 'Here is a table in words: Tea 40, Coffee 60.' });
  try {
    await send(t, 'Anything at all.'); const last = await waitReply(t, 'dm-coordinator');
    assert.equal(last.status, 'done');
    assert.equal(last.meta.planNote, NO_TOOLS_LINE);
    assert.doesNotMatch(NO_TOOLS_LINE, /research/i);
    assert.doesNotMatch(NO_TOOLS_LINE, /[a-z]+_[a-z]+|\bplan\b/, 'plain words: no tool names, no "plan"');
  } finally { await t.close(); }
});

test('no plan, but the model asked for a group and a tool did its work: no line, since it would not be true', async () => {
  const t = await testDesk({ modules: MODS, script: (b) => {
    if (isPlan(b)) return 'not a plan at all';
    const names = (b.tools || []).map(x => x.function.name); const tools = b.messages.filter(m => m.role === 'tool').length;
    if (!names.includes('file_list')) return { toolCalls: [{ name: 'more_tools', args: { group: 'files' } }] };
    return tools < 2 ? { toolCalls: [{ name: 'file_list', args: {} }] } : 'Your folder is empty.';
  } });
  try {
    await send(t, 'Anything at all.'); const last = await waitReply(t, 'dm-coordinator');
    assert.ok(last.meta.steps.some(s => s.tool === 'file_list' && s.status === 'done'), JSON.stringify(last.meta.steps));
    assert.equal(last.meta.planNote, undefined);
  } finally { await t.close(); }
});

test('the research line stays where the planning call was only about research (a role with few tools)', () => {
  assert.equal(NO_PLAN_LINE, 'Could not plan this as research; answering directly.');
});

// ---------- 3. the desk's own answer envelope
test('a reply that is exactly one JSON object holding an answer text is that text; anything else is left as it is', () => {
  assert.equal(envelopeText('{"answer":"I\'ll read `inbox/supplier.txt` now."}'), 'I\'ll read `inbox/supplier.txt` now.');
  assert.equal(envelopeText('```json\n{"answer": "Two lines.\\nSecond."}\n```'), null, 'a fenced block is JSON he may have asked for: kept');
  assert.equal(envelopeText('{"answer": "Say \\"hi\\".\nBye."}'), 'Say "hi".\nBye.', 'a raw line break inside the string');
  assert.equal(envelopeText(' {"reply": "Fine."} '), null, 'only the desk\'s own key, answer, is the envelope');
  assert.equal(envelopeText(' {"answer": "Fine."} '), 'Fine.');
  assert.equal(cleanReply('```json\n{"text": "x"}\n```'), '```json\n{"text": "x"}\n```', 'fenced JSON he asked for stays as written');
  assert.equal(cleanReply('{"reply": "x"}'), '{"reply": "x"}');
  assert.equal(cleanReply('{"text": "Masala chai is ₹40"}'), '{"text": "Masala chai is ₹40"}');
  assert.notEqual(previewText('```json\n{"text": "x"}\n```'), 'x', 'the chat list does not unwrap it either');
  assert.equal(previewText('{"reply": "Thanks for your order"}'), '{"reply": "Thanks for your order"}');
  assert.equal(cleanReply('{"answer":"x"}'), 'x');
  assert.equal(envelopeText('{"answer": "a", "tool": "x"}'), null, 'two keys: not a lone answer');
  assert.equal(envelopeText('{"answer": 5}'), null);
  assert.equal(envelopeText('The answer is {"answer": "x"}'), null);
  assert.equal(envelopeText('{"price": "40"}'), null, 'his own data in JSON is not the envelope');
  assert.equal(cleanReply('{"answer":"I\'ll read `inbox/supplier.txt` now."}'), 'I\'ll read `inbox/supplier.txt` now.');
  assert.equal(previewText('{"answer":"I will read it now."}'), 'I will read it now.', 'the chat list too');
  assert.equal(cleanReply('Here is the JSON you asked for:\n```json\n{"answer": "x"}\n```'), 'Here is the JSON you asked for:\n```json\n{"answer": "x"}\n```', 'inside a longer reply it is his content');
});

test('the desk\'s own envelope from a native-call model is shown as its text, never raw', async () => {
  const t = await testDesk({ modules: MODS, script: (b) => isPlan(b) ? '{"groups": [], "needsFacts": false, "parts": []}' : '{"answer":"Masala chai costs 40 on your list."}' });
  try {
    await send(t, 'Anything at all.'); const last = await waitReply(t, 'dm-coordinator');
    assert.equal(last.status, 'done'); assert.equal(last.text, 'Masala chai costs 40 on your list.');
  } finally { await t.close(); }
});

// ---------- 4. a tool finished, then the model stopped
test('a file was made and then the model stopped: the turn ends as done, with the desk\'s note and the unfinished mark', async () => {
  const t = await testDesk({ modules: MODS, script: (b) => {
    if (isPlan(b)) return '{"groups": ["files"], "needsFacts": false, "parts": []}';
    return b.messages.some(m => m.role === 'tool') ? { status: 500, text: 'busy' } : { toolCalls: [{ name: 'table_file', args: { name: 'price-list', columns: ['Item', 'Price'], rows: [['Tea', '40']] } }] };
  } });
  try {
    t.core.settings.set('security.level', 'open');
    await send(t, 'Anything at all.'); const last = await waitReply(t, 'dm-coordinator');
    assert.equal(last.status, 'done');
    assert.match(last.text, /Done: the file \S+\.xlsx was saved\./); assert.match(last.text, /the model stopped before it wrote its reply/);
    assert.ok(last.meta.unfinished, 'the unfinished mark stays');
    assert.ok(!last.cards.some(c => c.kind === 'actions' && c.actions.some(a => a.retry)), 'no Try again that would make it twice');
  } finally { await t.close(); }
});

test('a background task made a file and then the model stopped: the task is done, and its text names the file', async () => {
  const t = await testDesk({ modules: MODS, script: (b) => {
    if (isPlan(b)) return '{"groups": ["files"], "needsFacts": false, "parts": []}';
    if (!(b.tools || []).length) return 'ok';
    return b.messages.some(m => m.role === 'tool') ? { status: 500, text: 'busy' } : { toolCalls: [{ name: 'table_file', args: { name: 'price-list', columns: ['Item', 'Price'], rows: [['Tea', '40']] } }] };
  } });
  try {
    t.core.settings.set('security.level', 'open');
    const job0 = await t.core.modules.api('tasks').create({ title: 'Price list', prompt: 'Make a table file of my price list: Tea 40.', agentId: 'coordinator', chatId: 'dm-coordinator' });
    const j = await t.core.jobs.wait(job0.id, 20000); await sleep(300);
    assert.equal(j.status, 'done', String(j.error || ''));
    assert.match(JSON.stringify(j.output || {}), /tables\/.+\.xlsx/);
    const cards = t.core.modules.api('chat').messagesSince('', 50).flatMap(m => m.cards || []).filter(c => c.kind === 'progress' && c.title === 'Price list');
    assert.ok(cards.length >= 1 && cards.every(c => c.status !== 'failed'), JSON.stringify(cards));
  } finally { await t.close(); }
});

// ---------- 5. his own remembered words do not make a turn outside
test('what the desk learned from his own plain turn is his: a fresh chat that recalls it is not outside and gets no cards', async () => {
  const t = await testDesk({ modules: MODS, script: (b) => {
    if (isPlan(b)) return '{"groups": ["later"], "needsFacts": false, "parts": []}';
    if (/long-term memory of a business owner/.test(String(b.messages?.[0]?.content || ''))) return JSON.stringify({ memories: [{ event: 'ADD', kind: 'fact', text: 'The owner sells masala chai for 40 rupees.', keys: 'tea price menu' }], ignored: [] });
    if (!isTurn(b)) return 'tea price menu';
    return b.messages.some(m => m.role === 'tool') ? 'Set for 9 every morning.' : 'Masala chai is 40.';
  } });
  try {
    const mem = t.core.modules.api('memory');
    await send(t, 'We sell masala chai for 40 rupees a cup.'); const first = await waitReply(t, 'dm-coordinator');
    assert.equal(first.meta.outside, undefined);
    const item = await waitFor(() => mem.list({ limit: 50 }).find(i => /masala chai/.test(i.text)));
    assert.equal(item.source, 'chat-own', 'learned from a plain turn of his: marked as his own');
    const fresh = (await t.call('/api/m/chat/chats', { body: { title: 'New chat', members: ['coordinator'] } })).json;
    await send(t, 'What does masala chai cost?', fresh.id); const last = await waitReply(t, fresh.id);
    const sys = t.fake.calls.filter(isTurn).at(-1).messages[0].content;
    assert.match(sys, /masala chai for 40 rupees/, 'the remembered line was in the prompt');
    assert.equal(last.meta.outside, undefined, 'his own remembered words do not make the turn outside');
    assert.equal(last.cards.length, 0);
  } finally { await t.close(); }
});

test('learnedIn: his own notes, approved lessons and lines learned from his plain turns are his; old chat lines, agents\' saves and summaries are not', () => {
  const items = [{ text: 'Note he wrote.', source: 'owner', kind: 'fact' }, { text: 'Learned from his plain turn.', source: 'chat-own', kind: 'fact' }, { text: 'Learned before the mark existed.', source: 'chat', kind: 'fact' }, { text: 'An agent saved this.', source: 'agent', kind: 'fact' }, { text: 'Summary of a day.', source: 'dream', kind: 'summary' }];
  const memory = { list: () => items };
  const block = (...l) => 'What you remember about the owner (use it only when it helps):\n' + l.map(x => '- ' + x).join('\n');
  assert.equal(learnedIn(memory, 'coordinator', block('Note he wrote.', 'Learned from his plain turn.')), false);
  for (const other of ['Learned before the mark existed.', 'An agent saved this.', 'Summary of a day.']) assert.equal(learnedIn(memory, 'coordinator', block('Note he wrote.', other)), true, other);
});

// ---------- 6. a job's turn that started research and whose model then stopped waits for the research
/** A stand-in research_deep: it starts a job that fails after 400 ms. */
const failingResearch = (t) => t.core.modules.tools.set('research_deep', { module: 'research', name: 'research_deep', description: 'Research a question in depth. Runs as a background job.',
  parameters: { type: 'object', properties: { question: { type: 'string' } }, required: ['question'] },
  async run(args, call) { const j = await t.core.jobs.start({ kind: 'research.deep', title: 'Research', chatId: call?.chatId, input: {}, run: async () => { await sleep(400); throw new Error('every page failed'); } }); return { started: true, jobId: j.id }; } });
const researchThenStop = (b) => {
  if (isPlan(b)) return '{"groups": ["web"], "needsFacts": false, "parts": []}';
  if (!(b.tools || []).length) return 'ok';
  return b.messages.some(m => m.role === 'tool') ? { status: 500, text: 'busy' } : { toolCalls: [{ name: 'research_deep', args: { question: 'chai prices in Pune' } }] };
};

test('a job\'s turn started research, the model then stopped and the research failed: ask() gives back unfinished', async () => {
  const t = await testDesk({ modules: MODS, script: researchThenStop });
  try {
    t.core.settings.set('security.level', 'open'); failingResearch(t);
    const out = await t.core.modules.api('chat').ask({ chatId: 'dm-coordinator', text: 'Research chai prices in Pune.', signal: new AbortController().signal, jobId: 'job_probe' });
    assert.deepEqual(t.core.jobs.list({ limit: 20 }).filter(j => j.kind === 'research.deep').map(j => j.status), ['failed'], 'the research had finished, failed, before ask() came back');
    assert.match(String(out.unfinished || ''), /research did not finish/);
  } finally { await t.close(); }
});

test('a background task whose research then failed ends failed, not done', async () => {
  const t = await testDesk({ modules: MODS, script: researchThenStop });
  try {
    t.core.settings.set('security.level', 'open'); failingResearch(t);
    const job0 = await t.core.modules.api('tasks').create({ title: 'Chai prices', prompt: 'Research chai prices in Pune.', agentId: 'coordinator', chatId: 'dm-coordinator' });
    const j = await t.core.jobs.wait(job0.id, 20000);
    assert.equal(j.status, 'failed');
    assert.match(String(j.error || ''), /research did not finish/);
  } finally { await t.close(); }
});
