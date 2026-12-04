// The system prompt keeps its start the same from one ask to the next, so a local model can reuse what it already read:
// only the clock line and the memory block (different each turn) come at the end. Fake model: plumbing only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testDesk } from '../../test/helpers/desk.js';

const waitReply = async (t, chatId, n, ms = 15000) => {
  const t0 = performance.now();
  while (performance.now() - t0 < ms) {
    const r = await t.call(`/api/m/chat/chats/${chatId}/messages`);
    const done = r.json.messages.filter(m => m.role === 'assistant' && m.status !== 'streaming');
    if (done.length >= n && !r.json.chat.running) return;
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('no reply');
};

test('two prompts a minute apart for two different asks are the same up to the clock line and the memory block', async (tt) => {
  const prompts = [];
  const t = await testDesk({ modules: ['chat', 'agents', 'memory'], script: (b) => { if (b.messages[0]?.role === 'system' && /Now: /.test(b.messages[0].content)) prompts.push(b.messages[0].content); return 'ok'; } });
  try {
    await t.core.modules.api('memory').remember({ agentId: 'scout', text: 'The owner sells steel pipes from his Pune warehouse.', kind: 'fact', wait: false });
    tt.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-04T09:10:00Z').getTime() });
    await t.call('/api/m/chat/chats/dm-scout/send', { body: { text: 'what pipes do we sell from the warehouse' } }); await waitReply(t, 'dm-scout', 1);
    tt.mock.timers.tick(60000);
    await t.call('/api/m/chat/chats/dm-scout/send', { body: { text: 'hello' } }); await waitReply(t, 'dm-scout', 2);
    tt.mock.timers.reset();
    assert.ok(prompts.length >= 2, 'two prompts');
    const [a, b] = [prompts[0], prompts.at(-1)];
    assert.notEqual(a, b, 'the clock and the memory differ');
    assert.match(a, /steel pipes/, 'the memory block is in the first prompt');
    const cutA = a.indexOf('\nNow: '), cutB = b.indexOf('\nNow: ');
    assert.ok(cutA > 0 && cutB > 0, 'a clock line in each');
    assert.equal(a.slice(0, cutA), b.slice(0, cutB), 'the same start');
    assert.ok(a.indexOf('steel pipes') > cutA, 'the memory block comes after the clock line, at the end');
    assert.match(a.slice(0, cutA), /Your team: /, 'the steady parts come first');
  } finally { tt.mock.timers.reset(); await t.close(); }
});
