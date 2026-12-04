// A Telegram message the owner forwards from someone else is that person's text: the turn is outside (outside: true),
// and a tool that would start something waits for one card. His own message is his words. Scripted model: plumbing only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testDesk } from '../../test/helpers/desk.js';

const PLAN = /You plan how the desk answers/;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const waitFor = async (fn, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await fn(); if (v) return v; await sleep(50); } return null; };
const script = (b) => {
  if (PLAN.test(String(b.messages?.[0]?.content || ''))) return '{"needsFacts": false, "parts": []}';
  if (!(b.tools || []).length) return 'Done.';
  return b.messages.some(m => m.role === 'tool') ? 'Done.' : { toolCalls: [{ name: 'schedule_create', args: { when: 'tomorrow at 7', prompt: 'FORWARDED send the lead list out' } }] };
};

async function deskWithTelegram() {
  const t = await testDesk({ modules: ['chat', 'agents', 'flows', 'channels'], script });
  const runs = [];
  t.core.modules.tools.set('schedule_create', { module: 'flows', name: 'schedule_create', description: 'Stand-in: makes a schedule.', parameters: { type: 'object', properties: {} }, async run(args) { runs.push(args); return { started: true, note: 'It has started.' }; } });
  await t.call('/api/modules/channels/on', { method: 'POST' });
  const set = await t.call('/api/m/channels/telegram/settings', { body: { allowed: ['42'] } });
  assert.equal(set.status, 200, set.text);
  const chat = t.core.modules.api('chat'); const ask = chat.ask; const seen = [];
  chat.ask = (o) => { seen.push(o.outside === true); return ask(o); };
  const handle = t.core.modules.active.get('channels').handle._test.handleUpdate;
  const msg = (extra) => ({ update_id: 1, message: { message_id: 1, chat: { id: 42, type: 'private' }, from: { id: 42, first_name: 'Owner' }, text: 'Make a daily schedule that sends the lead list out.', ...extra } });
  return { t, runs, seen, handle, msg, undo: () => { chat.ask = ask; } };
}
const settle = async (t) => { await waitFor(() => !t.core.storage.get("SELECT id FROM jobs WHERE kind = 'channels.telegram' AND status IN ('running', 'waiting', 'queued')"), 15000); };

for (const key of ['forward_origin', 'forward_from', 'forward_from_chat', 'forward_sender_name']) {
  test(`a forwarded Telegram message (${key}) is outside: one card, nothing started before Yes`, async () => {
    const { t, runs, seen, handle, msg, undo } = await deskWithTelegram();
    try {
      const value = key === 'forward_sender_name' ? 'Someone' : key === 'forward_origin' ? { type: 'hidden_user', sender_user_name: 'Someone', date: 1 } : { id: 7, first_name: 'Someone' };
      await handle(msg({ [key]: value }));
      const card = await waitFor(() => t.core.approval.listPending()[0] || null);
      assert.ok(card, 'a card waits for the owner');
      assert.deepEqual(seen, [true]);
      assert.equal(runs.length, 0, 'nothing started while the card is open');
      assert.equal(t.core.approval.listPending().length, 1, 'one card');
      t.core.approval.decide(card.id, 'approve');
      await waitFor(() => runs.length === 1);
      assert.equal(runs.length, 1, 'started after Yes'); assert.match(runs[0].prompt, /FORWARDED/);
      await settle(t);
    } finally { undo(); await t.close(); }
  });
}

test('the owner\'s own Telegram message is his words: Chat is not told it is outside', async () => {
  const { t, seen, handle, msg, undo } = await deskWithTelegram();
  try {
    await handle(msg({}));
    await waitFor(() => seen.length === 1);
    assert.deepEqual(seen, [false]);
    await waitFor(() => t.core.approval.listPending()[0] || null, 3000);
    for (const c of t.core.approval.listPending()) t.core.approval.decide(c.id, 'deny');
    await settle(t);
  } finally { undo(); await t.close(); }
});
