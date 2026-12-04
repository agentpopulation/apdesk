// Chat shows the door's own lines as they are: a notice that another model answered (one line under the reply), and the
// too-much-text failure. Plumbing only, against the fake model; never evidence that a real model works.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testDesk } from '../../test/helpers/desk.js';
import { ModelError } from '../../app/core/model-door.js';

const waitReply = async (t, chatId, ms = 15000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const last = (await t.call(`/api/m/chat/chats/${chatId}/messages`)).json.messages.filter(m => m.role === 'assistant').at(-1);
    if (last && last.status !== 'streaming') return last;
    await new Promise(r => setTimeout(r, 50));
  }
  throw new Error('no reply in time');
};
const NOTICE = 'Ollama · qwen3:8b could not take this much text at once, so Free API answered.';

test('a model result that carries a notice: the reply keeps it as one plain line (meta.notice)', async () => {
  const t = await testDesk({ modules: ['chat', 'agents'], script: () => 'Paris is the capital of France.' });
  try {
    const real = t.core.model.chat.bind(t.core.model);
    t.core.model.chat = async (o) => ({ ...(await real(o)), notice: NOTICE });
    await t.call('/api/m/chat/chats/dm-scout/send', { body: { text: 'What is the capital of France?' } });
    const last = await waitReply(t, 'dm-scout');
    assert.equal(last.status, 'done', JSON.stringify(last));
    assert.equal(last.meta.notice, NOTICE);
    assert.doesNotMatch(last.text, /could not take this much text/, 'the notice sits under the reply, not inside it');
  } finally { await t.close(); }
});

test('a ModelError with why too_long: its own message shows as it is', async () => {
  const t = await testDesk({ modules: ['chat', 'agents'], script: () => 'unused' });
  try {
    const msg = 'No model answered: this ask holds more text than your models can take at once. Start a new chat, or ask about a shorter part.';
    t.core.model.chat = async () => { throw new ModelError('all_failed', msg, { why: 'too_long', attempts: [] }); };
    await t.call('/api/m/chat/chats/dm-scout/send', { body: { text: 'Summarise all of this.' } });
    const last = await waitReply(t, 'dm-scout');
    assert.equal(last.status, 'error');
    assert.ok(last.text.endsWith(msg), last.text);
  } finally { await t.close(); }
});
