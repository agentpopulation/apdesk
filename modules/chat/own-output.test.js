// The checks that stay after the clean-up read the desk's own output and state, never the owner's words. Plumbing tests
// against the scripted stand-in model; never evidence of what a real model does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testDesk } from '../../test/helpers/desk.js';

const PLAN = /You plan how the desk answers/;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const waitReply = async (t, chatId, ms = 15000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const r = await t.call(`/api/m/chat/chats/${chatId}/messages`);
    const last = r.json.messages.filter(m => m.role === 'assistant').at(-1);
    if (last && last.status !== 'streaming' && !r.json.chat.running) return last;
    await sleep(80);
  }
  throw new Error('no reply');
};
const tool = (t, name, module, run) => t.core.modules.tools.set(name, { module, name, description: `Stand-in for ${name}.`, parameters: { type: 'object', properties: {} }, run });
/** One job turn (a background task's), as the tasks module runs it: { out, job }. */
const jobTurn = async (t, agentId, text) => {
  let out;
  const job = await t.core.jobs.start({ kind: 'tasks.run', title: 'Task', agentId, chatId: 'dm-' + agentId, run: async (j) => { out = await t.core.modules.api('chat').ask({ agentId, text, signal: j.signal }); return { text: out.text }; } });
  return { out, job: await t.core.jobs.wait(job.id, 15000), get o() { return out; } };
};

// ---------- the tool check reads only the model's reply
for (const [name, text] of [['find', 'Thanks, I find this very useful.'], ['weather', 'The weather was lovely, thanks.']]) {
  test(`a tool name inside the owner's words ("${name}") does not throw away the model's plain answer`, async () => {
    const log = [];
    const t = await testDesk({ modules: ['chat', 'agents'], script: (b) => {
      const json = /ONE JSON object/.test(String(b.messages[0].content)); log.push(json ? 'json' : 'native');
      return json ? '{"answer":"JSON-PATH REPLY"}' : 'You are welcome, glad it helps.';
    } });
    try {
      tool(t, name, 'finder', async () => ({ ok: true }));
      await t.call('/api/m/chat/chats/dm-coordinator/send', { body: { text } });
      const last = await waitReply(t, 'dm-coordinator');
      assert.equal(last.text, 'You are welcome, glad it helps.'); assert.deepEqual(log, ['native']);
    } finally { await t.close(); }
  });
}
test('a reply that talks about calling a tool by name still goes to the JSON path (a check on the model\'s own reply)', async () => {
  const log = [];
  const t = await testDesk({ modules: ['chat', 'agents'], script: (b) => {
    const json = /ONE JSON object/.test(String(b.messages[0].content)); log.push(json ? 'json' : 'native');
    return json ? '{"answer":"From the JSON path."}' : 'I will call find(query) for you.';
  } });
  try {
    tool(t, 'find', 'finder', async () => ({ ok: true }));
    await t.call('/api/m/chat/chats/dm-coordinator/send', { body: { text: 'Look for my invoice.' } });
    const last = await waitReply(t, 'dm-coordinator');
    assert.equal(last.text, 'From the JSON path.'); assert.deepEqual(log, ['native', 'json']);
  } finally { await t.close(); }
});

// ---------- a Word document is not refused because of the owner's words
test('a Word document asked with a year and "cost" in the words is made at once: no "read pages first" refusal, never hidden', async () => {
  const made = []; const offered = [];
  const t = await testDesk({ modules: ['chat', 'agents'], script: (b) => {
    if (PLAN.test(String(b.messages?.[0]?.content || ''))) return '{"needsFacts": false, "parts": []}';
    if ((b.tools || []).length) offered.push(b.tools.map(x => x.function.name));
    if (b.messages.some(m => m.role === 'tool')) return 'Your plan is saved as a Word document.';
    return (b.tools || []).some(x => x.function.name === 'doc_file') ? { toolCalls: [{ name: 'doc_file', args: { title: 'Plan 2027', markdown: '# Plan\nOpen a second shop in Pune. It will cost about 40 lakh.' } }] } : 'No tool.';
  } });
  try {
    tool(t, 'web_search', 'search', async () => ({ results: [] }));
    tool(t, 'doc_file', 'office', async (args) => { made.push(args); return { ok: true, path: 'reports/plan-2027.docx', name: 'plan-2027.docx' }; });
    await t.call('/api/m/chat/chats/dm-coder/send', { body: { text: 'Write my plan for 2027 as a Word document: open a second shop in Pune. What will it cost?' } });
    const last = await waitReply(t, 'dm-coder');
    assert.equal(made.length, 1);
    assert.ok(!last.meta.steps.some(s => s.status === 'refused'), JSON.stringify(last.meta.steps));
    assert.ok(offered.length && offered.every(o => o.includes('doc_file')));
    assert.equal(last.meta.unfinished, undefined);
  } finally { await t.close(); }
});

// ---------- offline: the desk's state goes in the prompt; the model's reply is not rewritten
for (const ask of ['Write a short poem about the latest monsoon rain.', 'Write a short poem about the monsoon rain.']) {
  test(`offline, "${ask}": the reply is the model's own, and the note in the prompt depends only on the desk's state`, async () => {
    const sys = [];
    const t = await testDesk({ modules: ['chat', 'agents'], script: (b) => { sys.push(String(b.messages?.[0]?.content || '')); return 'Rain on tin roofs, the river climbs, the town sleeps.'; } });
    try {
      t.core.settings.set('ollama.baseUrl', t.fake.ollamaUrl); t.core.settings.set('online', false);
      tool(t, 'web_search', 'search', async () => ({ results: [] }));
      await t.call('/api/m/chat/chats/dm-coordinator/send', { body: { text: ask } });
      const last = await waitReply(t, 'dm-coordinator');
      assert.equal(last.text, 'Rain on tin roofs, the river climbs, the town sleeps.');
      assert.ok(sys.some(s => /The desk is OFFLINE/.test(s)), 'the note is there whatever the words');
      assert.ok(!sys.some(s => /first sentence/.test(s)), 'no forced opening');
    } finally { await t.close(); }
  });
}

// ---------- the line on when to use tools names only tools that are offered
test('the line on when to use tools names only offered tools; a group member that is not solo does not get it', async () => {
  const seen = [];
  const t = await testDesk({ modules: ['chat', 'agents'], script: (b) => {
    const sys = String(b.messages?.[0]?.content || '');
    if (PLAN.test(sys)) return '{"needsFacts": false, "parts": []}';
    if (!(b.tools || []).length) return /GO or PASS/.test(sys) || /GO or PASS/.test(JSON.stringify(b.messages)) ? 'GO' : 'Noted.';
    seen.push({ sys, tools: b.tools.map(x => x.function.name) });
    return 'PASS';
  } });
  try {
    const { WHEN_TOOLS, whenTools } = await import('./coordinator.js');
    tool(t, 'fx_echo', 'search', async () => ({ ok: true }));
    tool(t, 'leads_find', 'sales', async () => ({ ok: true }));
    tool(t, 'schedule_create', 'flows', async () => ({ ok: true }));
    // the function itself: each sentence only for the tools named
    assert.doesNotMatch(whenTools(['fx_echo']), /schedule_create|table_file|doc_file|file_write|agent_update/);
    assert.match(whenTools(['schedule_create']), /call schedule_create/);
    assert.match(whenTools(['doc_file']), /\(doc_file\)/); assert.doesNotMatch(whenTools(['doc_file']), /table_file|file_write/);
    assert.ok(whenTools(['fx_echo']).startsWith(WHEN_TOOLS));
    await t.call('/api/m/chat/chats/dm-scout/send', { body: { text: 'remind me in 10 minutes to call Ravi' } });
    await waitReply(t, 'dm-scout');
    for (const o of seen) for (const n of ['table_file', 'doc_file', 'file_write', 'schedule_create', 'agent_update']) if (o.sys.includes(n)) assert.ok(o.tools.includes(n), `${n} is named but not offered`);
    assert.ok(seen.some(o => o.sys.includes(WHEN_TOOLS)), 'a direct chat keeps the line');
    // a group turn: an expert answering from its role (not solo) gets its own tools line, not this one
    seen.length = 0;
    await t.call('/api/m/chat/chats/everyone/send', { body: { text: 'In 10 minutes, find 5 bakeries in Pune that could buy from us.' } });
    await waitReply(t, 'everyone', 20000);
    const members = seen.filter(o => /You chose to answer because your role adds something/.test(o.sys));
    assert.ok(members.length > 0, 'an expert answered from its role');
    for (const o of members) assert.ok(!o.sys.includes(WHEN_TOOLS), 'a group member that is not solo does not get the line');
  } finally { await t.close(); }
});

// ---------- the unfinished check: an exact list of the tools that make something
for (const [name, module, run] of [
  ['mail_read', 'mail', async () => ({ ok: false, error: 'That message is not here.' })],
  ['schedule_list', 'flows', async () => { throw new Error('the list could not be read'); }],
  ['code_run', 'code', async () => ({ ok: false, error: 'It stopped with an error.' })],
  ['lead_add', 'sales', async () => ({ ok: false, text: 'I could not add it.' })],
]) {
  test(`a task whose ${name} did not work is not marked as a thing not made`, async () => {
    const t = await testDesk({ modules: ['chat', 'agents'], script: (b) => {
      if (PLAN.test(String(b.messages?.[0]?.content || ''))) return '{"needsFacts": false, "parts": []}';
      if (b.messages.some(m => m.role === 'tool')) return 'Here is what I found in your notes instead.';
      return (b.tools || []).some(x => x.function.name === name) ? { toolCalls: [{ name, args: {} }] } : 'No tool.';
    } });
    try {
      tool(t, name, module, run);
      const r = await jobTurn(t, 'coordinator', 'Look through my mail and notes for the supplier price.');
      assert.equal(r.job.status, 'done');
      assert.equal(r.o.unfinished, null, String(r.o.unfinished));
    } finally { await t.close(); }
  });
}
test('a binary file name sent to the plain file tool is a pointer to the right tool, not a failure of the task', async () => {
  const t = await testDesk({ modules: ['chat', 'agents', 'files'], script: (b) => {
    if (PLAN.test(String(b.messages?.[0]?.content || ''))) return '{"needsFacts": false, "parts": []}';
    if (b.messages.some(m => m.role === 'tool')) return 'The bicycle began in 1817 with the draisine. ' + 'word '.repeat(40);
    return (b.tools || []).some(x => x.function.name === 'file_write') ? { toolCalls: [{ name: 'file_write', args: { path: 'brief.docx', content: 'x' } }] } : 'No tool.';
  } });
  try {
    const r = await jobTurn(t, 'coder', 'Write a short brief on the history of the bicycle.');
    assert.equal(r.job.status, 'done'); assert.equal(r.o.unfinished, null, String(r.o.unfinished));
  } finally { await t.close(); }
});
test('a file tool that ran and failed still marks the task unfinished, in one sentence with one full stop', async () => {
  const t = await testDesk({ modules: ['chat', 'agents'], script: (b) => {
    if (PLAN.test(String(b.messages?.[0]?.content || ''))) return '{"needsFacts": false, "parts": []}';
    if (b.messages.some(m => m.role === 'tool')) return 'Here is the comparison: C is lighter, D is cheaper.';
    return (b.tools || []).some(x => x.function.name === 'table_file') ? { toolCalls: [{ name: 'table_file', args: { title: 'CD', columns: ['Phone'], rows: [['C'], ['D']] } }] } : 'No tool.';
  } });
  try {
    tool(t, 'table_file', 'office', async () => ({ ok: false, error: 'The disk is full.' }));
    const r = await jobTurn(t, 'coder', 'Compare C and D in a table file.');
    assert.match(String(r.o.unfinished), /^The file was not saved\. The agent tried once, but it did not work: The disk is full\.$/);
    assert.doesNotMatch(String(r.o.unfinished), /\.\./);
  } finally { await t.close(); }
});

// ---------- a direct chat: a make-tool that did not work shows the desk's own note and Try again; the reply stands
test('direct chat: a file tool that failed leaves the model\'s reply as written, with the desk\'s note and Try again below it', async () => {
  const t = await testDesk({ modules: ['chat', 'agents'], script: (b) => {
    if (PLAN.test(String(b.messages?.[0]?.content || ''))) return '{"needsFacts": false, "parts": []}';
    if (b.messages.some(m => m.role === 'tool')) return 'Here is the comparison: C is lighter, D is cheaper.';
    return (b.tools || []).some(x => x.function.name === 'table_file') ? { toolCalls: [{ name: 'table_file', args: { title: 'CD', columns: ['Phone'], rows: [['C'], ['D']] } }] } : 'No tool.';
  } });
  try {
    tool(t, 'table_file', 'office', async () => ({ ok: false, error: 'disk full' }));
    await t.call('/api/m/chat/chats/dm-coder/send', { body: { text: 'Compare C and D in a table file.' } });
    const last = await waitReply(t, 'dm-coder');
    assert.equal(last.text, 'Here is the comparison: C is lighter, D is cheaper.', 'the model\'s own text is not edited');
    assert.equal(last.meta.missedNote, 'The file was not saved. The agent tried once, but it did not work: disk full.');
    assert.ok((last.cards || []).some(c => c.kind === 'actions' && c.actions.some(a => a.retry)), 'Try again');
  } finally { await t.close(); }
});
test('direct chat: a file made after one failed try shows no note and no Try again', async () => {
  let n = 0;
  const t = await testDesk({ modules: ['chat', 'agents'], script: (b) => {
    if (PLAN.test(String(b.messages?.[0]?.content || ''))) return '{"needsFacts": false, "parts": []}';
    const tries = b.messages.filter(m => m.role === 'tool').length;
    if (tries >= 2) return 'Saved as tables/cd.xlsx.';
    return { toolCalls: [{ name: 'table_file', args: { title: 'CD', columns: ['Phone'], rows: [['C'], ['D' + tries]] } }] };
  } });
  try {
    tool(t, 'table_file', 'office', async () => (++n === 1 ? { ok: false, error: 'disk full' } : { ok: true, path: 'tables/cd.xlsx', name: 'cd.xlsx' }));
    await t.call('/api/m/chat/chats/dm-coder/send', { body: { text: 'Compare C and D in a table file.' } });
    const last = await waitReply(t, 'dm-coder');
    assert.equal(last.meta.missedNote, undefined);
    assert.ok(!(last.cards || []).some(c => c.kind === 'actions' && c.actions.some(a => a.retry)));
  } finally { await t.close(); }
});

// ---------- true endings and Try again, after the second review
test('spend denied, then the model call fails: the ending has no "Done:" line, says no model answered, and offers Try again', async () => {
  const t = await testDesk({ modules: ['chat', 'agents', 'payments'], script: (b) => {
    if (PLAN.test(String(b.messages?.[0]?.content || ''))) return '{"needsFacts": false, "parts": [], "groups": ["money"]}';
    if (!(b.tools || []).length) return 'ok';
    return b.messages.some(m => m.role === 'tool') ? { status: 500, text: 'boom' } : { toolCalls: [{ name: 'spend_request', args: { what: 'A printer', price: 4500, why: 'office' } }] };
  } });
  try {
    await t.core.modules.set('payments', true);
    await t.call('/api/m/chat/chats/dm-coordinator/send', { body: { text: 'Please ask to buy a printer for the office.' } });
    const t0 = Date.now(); while (Date.now() - t0 < 10000 && !t.core.approval.listPending().length) await sleep(50);
    const p = t.core.approval.listPending()[0]; assert.equal(p.action, 'spend'); t.core.approval.decide(p.id, 'deny');
    const last = await waitReply(t, 'dm-coordinator');
    assert.equal(last.meta.steps.find(s => s.tool === 'spend_request').status, 'refused', 'the owner said no: the step made nothing');
    assert.doesNotMatch(last.text, /Done:/);
    assert.match(last.text, /No model answered/);
    assert.ok(last.cards.some(c => (c.actions || []).some(a => a.retry)), 'Try again is offered: nothing was made');
  } finally { await t.close(); }
});

test('a step whose tool only has its description to go by is recorded as "one step of this ask", never as the description', async () => {
  const { doneOf } = await import('./coordinator.js');
  const lines = doneOf([{ tool: 'some_tool', status: 'done' }], () => 'Ask the owner to allow a purchase: say what you want to buy.');
  assert.deepEqual(lines, ['Done: one step of this ask.']);
});

test('a Try again pressed under an older reply answers 409 with a plain line, and the work is not made again', async () => {
  let phase = 1;
  const t = await testDesk({ modules: ['chat', 'agents', 'tasks'], script: (b) => {
    if (PLAN.test(String(b.messages?.[0]?.content || ''))) return '{"needsFacts": false, "parts": [], "groups": ["later"]}';
    if (phase === 1) return { status: 500, text: 'down' };
    if (!(b.tools || []).length) return 'ok';
    return b.messages.some(m => m.role === 'tool') ? { status: 500, text: 'down' } : { toolCalls: [{ name: 'task_create', args: { prompt: 'Compare the three supplier quotes', title: 'Quotes' } }] };
  } });
  const tasks = () => t.core.storage.all("SELECT 1 FROM jobs WHERE kind LIKE 'task%'").length;
  try {
    await t.call('/api/m/chat/chats/dm-coordinator/send', { body: { text: 'Hello there' } });
    const a = await waitReply(t, 'dm-coordinator');
    assert.ok(a.cards.some(c => (c.actions || []).some(x => x.retry)), 'reply A keeps its Try again');
    phase = 2;
    await t.call('/api/m/chat/chats/dm-coordinator/send', { body: { text: 'Start a background task to compare the three supplier quotes.' } });
    const b = await waitReply(t, 'dm-coordinator');
    assert.ok(!b.cards.some(c => (c.actions || []).some(x => x.retry)), 'reply B made something: no Try again');
    assert.equal(tasks(), 1);
    const r = await t.call('/api/m/chat/chats/dm-coordinator/retry', { body: { replyId: a.id } });
    assert.equal(r.status, 409); assert.match(r.json.error, /older reply/); assert.doesNotMatch(r.json.error, /_|\{/);
    const r2 = await t.call('/api/m/chat/chats/dm-coordinator/retry', { body: {} });
    assert.equal(r2.status, 409, 'with no reply named, the newest reply made something: not run again');
    await sleep(300);
    assert.equal(tasks(), 1, 'the task count stays 1');
  } finally { await t.close(); }
});

test('a Try again under the newest reply that made nothing runs the ask again', async () => {
  let n = 0;
  const t = await testDesk({ modules: ['chat', 'agents'], script: (b) => {
    if (PLAN.test(String(b.messages?.[0]?.content || ''))) return '{"needsFacts": false, "parts": [], "groups": []}';
    n++; return n === 1 ? { status: 500, text: 'down' } : 'Hello.';
  } });
  try {
    await t.call('/api/m/chat/chats/dm-coordinator/send', { body: { text: 'Say hello' } });
    const a = await waitReply(t, 'dm-coordinator');
    const r = await t.call('/api/m/chat/chats/dm-coordinator/retry', { body: { replyId: a.id } });
    assert.equal(r.status, 200);
    await sleep(100); const b = await waitReply(t, 'dm-coordinator');
    assert.equal(b.text, 'Hello.');
  } finally { await t.close(); }
});

test('a table file ask holding a price and ₹, with a plan that needs no web facts: the table is made at once, nothing refused with "read pages first"', async () => {
  const t = await testDesk({ modules: ['chat', 'agents', 'files', 'office', 'search'], script: (b) => {
    if (PLAN.test(String(b.messages?.[0]?.content || ''))) return '{"needsFacts": false, "parts": [], "groups": ["files"]}';
    if (!(b.tools || []).length) return 'ok';
    return b.messages.some(m => m.role === 'tool') ? 'Your price list is saved.' : { toolCalls: [{ name: 'table_file', args: { name: 'price-list', columns: ['Item', 'Price'], rows: [['Masala chai', 'Rs 40 a cup'], ['Filter coffee', 'Rs 60 a cup']] } }] };
  } });
  try {
    await t.call('/api/m/chat/chats/dm-coordinator/send', { body: { text: 'Make me an Excel table of my price list: Masala chai ₹40, Filter coffee ₹60' } });
    const last = await waitReply(t, 'dm-coordinator');
    const st = last.meta.steps.filter(s => s.tool === 'table_file');
    assert.ok(st.length >= 1); assert.equal(st[0].status, 'done');
    assert.ok(!last.meta.steps.some(s => s.result?.refused === 'read pages first'));
  } finally { await t.close(); }
});
