// Plumbing tests against the fake model: figures the owner gave are his, never "not checked". Not evidence of model behaviour.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testDesk } from '../../test/helpers/desk.js';

const waitReply = async (t, chatId, ms = 15000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const r = await t.call(`/api/m/chat/chats/${chatId}/messages`);
    const last = r.json.messages.filter(m => m.role === 'assistant').at(-1);
    if (last && last.status !== 'streaming' && !r.json.chat.running) return { last, all: r.json.messages };
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('no reply');
};
const webAndTable = (t, made) => {
  t.core.modules.tools.set('web_search', { module: 'search', name: 'web_search', description: 's', parameters: { type: 'object', properties: { query: { type: 'string' } } }, async run() { return { results: [] }; } });
  t.core.modules.tools.set('web_read', { module: 'search', name: 'web_read', description: 'r', parameters: { type: 'object', properties: { url: { type: 'string' } } }, async run() { return { ok: false, error: 'blocked' }; } });
  t.core.modules.tools.set('table_file', { module: 'office', name: 'table_file', description: 't', parameters: { type: 'object', properties: {} }, async run(args) { made.push(args); return { ok: true, path: 'tables/price-list.xlsx', name: 'price-list.xlsx' }; } });
};
const ASK = 'Make me an Excel table of my price list: Masala chai ₹40, Filter coffee ₹60, Samosa ₹25 and Veg sandwich ₹90.';
const ARGS = { title: 'Price list', columns: ['Item', 'Price (₹)'], rows: [['Masala chai', '40'], ['Filter coffee', '60'], ['Samosa', '25'], ['Veg sandwich', '90']] };

test('C4: a table file of the prices the owner typed keeps every price; it is made at once, with no web round, and the reply says they are his', async () => {
  const made = [];
  const t = await testDesk({ modules: ['chat', 'agents'], script: (b) => {
    if (b.messages.some(m => m.role === 'tool')) return 'Done.';
    return { toolCalls: [{ name: 'table_file', args: ARGS }] };
  } });
  try {
    webAndTable(t, made);
    await t.call('/api/m/chat/chats/dm-coordinator/send', { body: { text: ASK } });
    const { last, all } = await waitReply(t, 'dm-coordinator');
    assert.equal(made.length, 1, JSON.stringify(last.meta.steps.map(s => [s.tool, s.status])));
    assert.deepEqual(made[0].rows, ARGS.rows, 'none of his prices is replaced');
    assert.ok(!last.meta.steps.some(s => s.status === 'refused'), 'no "read pages first" for his own figures');
    assert.doesNotMatch(last.text, /not checked|Could not confirm/);
    assert.match(last.text, /figures you gave/);
    const where = all.flatMap(m => m.cards || []).find(c => c.title === 'Where each value came from');
    if (where) assert.ok(where.rows.every(r => !/undefined/.test(r.join(' '))), 'no raw "undefined" in the card');
  } finally { await t.close(); }
});

test('C2 and CRM 43: a sum or margin the desk worked out from the owner\'s own figures is not "not checked"; an outside figure still is', async () => {
  const t = await testDesk({ modules: ['chat', 'agents'], script: () => 'Your margin is ₹650 per lamp, which is 36.1% of the price. Price and cost together are ₹2,950. Shops in your area usually keep 42% (a guess).' });
  try {
    t.core.settings.set('currency', 'INR');
    await t.call('/api/m/chat/chats/dm-coordinator/send', { body: { text: 'I sell a lamp at ₹1,800 and it costs me ₹1,150. What is my margin?' } });
    const { last } = await waitReply(t, 'dm-coordinator');
    assert.match(last.text, /₹650 per lamp/); assert.doesNotMatch(last.text, /650 \(not checked\)|36\.1% \(not checked\)|2,950 \(not checked\)/);
    assert.match(last.text, /42% \(not checked\)/, 'a figure nobody gave is still marked');
  } finally { await t.close(); }
});

test('C10: the wait counter keeps the time the reply started waiting; a second model call in the same reply does not set it back to 0 s', async () => {
  let n = 0;
  const t = await testDesk({ modules: ['chat', 'agents'], script: () => { n++; return n === 1 ? { toolCalls: [{ name: 'fx_slow', args: {} }] } : { text: 'The answer after the step. '.repeat(10), chunkDelayMs: 40 }; } });
  try {
    t.core.modules.tools.set('fx_slow', { module: 'search', name: 'fx_slow', description: 'slow step', parameters: { type: 'object', properties: {} }, async run() { await new Promise(r => setTimeout(r, 400)); return { ok: true }; } });
    const since = new Set();
    await t.call('/api/m/chat/chats/dm-scout/send', { body: { text: 'Use fx_slow please' } });
    const t0 = Date.now();
    while (Date.now() - t0 < 10000) {
      const r = await t.call('/api/m/chat/chats/dm-scout/messages');
      const last = r.json.messages.filter(m => m.role === 'assistant').at(-1);
      if (last?.meta?.wait?.since) since.add(last.meta.wait.since);
      if (last && last.status !== 'streaming' && !r.json.chat.running) break;
      await new Promise(r => setTimeout(r, 20));
    }
    assert.ok(n >= 2, 'two model calls in one reply');
    assert.equal(since.size, 1, [...since].join(', '));
  } finally { await t.close(); }
});

test('C9: a reply that says a catalogue is attached, when no step made or attached a file, loses that sentence and says so', async () => {
  const t = await testDesk({ modules: ['chat', 'agents'], script: () => 'Here is a reply for the buyer:\n\nDear Mr Weber, thank you for asking. I\'ve attached our current catalogue (PDF, about 15 MB). Delivery takes three weeks.' });
  try {
    await t.call('/api/m/chat/chats/dm-closer/send', { body: { text: 'Draft a reply to the Hamburg buyer who asked about our lamps.' } });
    const { last } = await waitReply(t, 'dm-closer');
    assert.doesNotMatch(last.text, /attached our current catalogue/); assert.match(last.text, /Delivery takes three weeks/);
    assert.match(last.text, /No file is attached/);
  } finally { await t.close(); }
});
