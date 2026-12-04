// The starting team on a fresh desk: unticked agents are retired the Agents page's way, the rooms follow, hiring brings
// a room back; work meant for a retired agent is done by the Coordinator with one plain line. Fake model, plumbing only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testDesk } from '../../test/helpers/desk.js';
/** These tests are about the Coordinator's own turn: their group chats are set to "Who answers: The Coordinator". */
const coordinatorAnswers = async (t) => { for (const id of ['everyone', 'sales-room', 'build-room']) await t.call(`/api/m/chat/chats/${id}`, { method: 'PATCH', body: { settings: { whoAnswers: 'coordinator' } } }); };

const chatIds = async (t) => (await t.call('/api/m/chat/chats')).json.chats.map(c => c.id);
const settle = async (t, chatId, ms = 15000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const r = await t.call(`/api/m/chat/chats/${chatId}/messages`);
    const last = r.json.messages.filter(m => m.role === 'assistant').at(-1);
    if (last && last.status !== 'streaming' && !r.json.chat.running) return last;
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('no reply');
};

test('fresh desk, Sales person with the ticked team: three agents, Everyone and Sales room, no Build room; hiring brings it back', async () => {
  const t = await testDesk({ modules: ['chat', 'agents'] });
  try {
    await chatIds(t);   // the chat page was open behind the first-start step: own chats exist already
    for (const id of ['operator', 'coder']) assert.equal((await t.call(`/api/m/agents/agents/${id}`, { method: 'DELETE' })).status, 200);
    const fit = (await t.call('/api/m/chat/rooms/fit', { method: 'POST' })).json;
    assert.deepEqual(fit.rooms.sort(), ['everyone', 'sales-room']);
    assert.deepEqual(t.core.agents.list().map(a => a.id), ['coordinator', 'scout', 'closer']);
    let ids = await chatIds(t);
    assert.ok(ids.includes('everyone') && ids.includes('sales-room') && !ids.includes('build-room'), ids.join());
    assert.ok(!ids.includes('dm-coder') && !ids.includes('dm-operator'), ids.join());
    const everyone = (await t.call('/api/m/chat/chats/everyone')).json; assert.deepEqual(everyone.members, ['coordinator', 'scout', 'closer']);
    assert.equal((await t.call('/api/m/chat/rooms/fit', { method: 'POST', session: false })).status, 403);
    // one builder hired back: Coder is on, the Build room still needs a second of its agents
    await t.call('/api/m/agents/hire', { body: { name: 'Coder' } });
    ids = await chatIds(t); assert.ok(t.core.agents.get('coder') && ids.includes('dm-coder') && !ids.includes('build-room'), ids.join());
    await t.call('/api/m/agents/hire', { body: { name: 'Operator' } });
    ids = await chatIds(t); assert.ok(ids.includes('build-room'), ids.join());
  } finally { await t.close(); }
});

test('Skip, and a desk that is already set up: five agents and three groups, untouched', async () => {
  const t = await testDesk({ modules: ['chat', 'agents'] });
  try {
    t.core.settings.set('onboarded', true);   // nothing calls rooms/fit on Skip or on a set-up desk
    const ids = await chatIds(t);
    for (const id of ['everyone', 'sales-room', 'build-room']) assert.ok(ids.includes(id), id);
    assert.equal(t.core.agents.list().length, 5);
    // a set-up desk whose owner retired one agent by hand keeps its rooms: only the first-start step leaves rooms out
    await t.call('/api/m/agents/agents/coder', { method: 'DELETE' });
    assert.ok((await chatIds(t)).includes('build-room'));
  } finally { await t.close(); }
});

test('work meant for a retired agent: the Coordinator does it and says so in one plain line, no error', async () => {
  const t = await testDesk({ modules: ['chat', 'agents'], script: (b) => b.messages.at(-1).role === 'tool' ? 'The research has started.' : ((b.tools || []).some(x => x.function.name === 'fx_research') ? { toolCalls: [{ name: 'fx_research', args: { q: 'edge data centres' } }] } : 'no tool') });
  try {
    await coordinatorAnswers(t);
    const ran = [];
    t.core.modules.tools.set('fx_research', { module: 'research', name: 'fx_research', description: 'research for tests', parameters: { type: 'object', properties: { q: { type: 'string' } } }, async run(args, call) { ran.push(call.agentId); return { ok: true, text: 'started' }; } });
    await t.call('/api/m/agents/agents/scout', { method: 'DELETE' });
    await t.call('/api/m/chat/chats/everyone/send', { body: { text: 'Look into edge data centres' } });
    const last = await settle(t, 'everyone');
    assert.equal(last.status, 'done'); assert.deepEqual(ran, ['coordinator']);
    assert.match(last.text, /The Researcher is not on your team, so I did this myself\. Hire the Researcher on the Agents page to hand this work over\.$/);
  } finally { await t.close(); }
});

test('C1, A3 and C4: agents are told the real team; a file ask in Everyone with no Coder hired is made by the Manager, not handed to the Coder', async () => {
  const made = []; const sys = {};
  const ASK = 'Make me an Excel table of my price list: Masala chai ₹40, Filter coffee ₹60, Samosa ₹25 and Veg sandwich ₹90.';
  const t = await testDesk({ modules: ['chat', 'agents'], script: (b) => {
    const s = String(b.messages[0].content);
    if (/You plan how the desk answers/.test(s)) return '{"needsFacts": false, "parts": []}';
    if (/GO or PASS/.test(s)) return /^You are the Sales expert/.test(s) && /price list/.test(String(b.messages.at(-1).content)) ? 'GO' : 'PASS';
    if (/You sum up a group chat turn/.test(s)) return 'Sales expert: a note. Manager: the file.';
    const who = (s.match(/^You are the (.+?) on the owner's team/) || [])[1] || '?';
    sys[who] = s;
    if (b.messages.some(m => m.role === 'tool')) return 'The table file is ready.';
    if ((b.tools || []).some(x => x.function.name === 'table_file')) return { toolCalls: [{ name: 'table_file', args: { title: 'Price list', columns: ['Item', 'Price (₹)'], rows: [['Masala chai', '40'], ['Filter coffee', '60'], ['Samosa', '25'], ['Veg sandwich', '90']] } }] };
    return 'Prices look fine for a tea stall.';
  } });
  try {
    t.core.modules.tools.set('table_file', { module: 'office', name: 'table_file', description: 't', parameters: { type: 'object', properties: {} }, async run(args) { made.push(args); return { ok: true, path: 'tables/price-list.xlsx' }; } });
    for (const id of ['operator', 'coder']) await t.call(`/api/m/agents/agents/${id}`, { method: 'DELETE' });
    // the greeting: the Manager answers alone and is told the real team
    await t.call('/api/m/chat/chats/everyone/send', { body: { text: 'Hello team' } });
    await settle(t, 'everyone');
    assert.ok(sys.Manager, 'the Manager answered');
    assert.doesNotMatch(sys.Manager, /\bCoder\b|Operations expert/, 'no role that is not hired is named to the Manager');
    assert.match(sys.Manager, /Your team: .*Researcher.*Sales expert/);
    // the file ask: the Sales expert goes, the file tool's own role is not hired, so the Manager makes the file itself
    await t.call('/api/m/chat/chats/everyone/send', { body: { text: ASK } });
    await settle(t, 'everyone');
    assert.equal(made.length, 1, 'the file was made');
    assert.match(sys['Sales expert'], /Your team: /); assert.doesNotMatch(sys['Sales expert'], /\bCoder\b/);
  } finally { await t.close(); }
});
