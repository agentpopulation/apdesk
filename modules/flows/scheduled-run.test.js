// A scheduled run whose stored work still names a time: the model may try to schedule it again; the desk refuses that with its
// own marker, and the run is not marked unfinished for it. Plumbing test against the scripted stand-in model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testDesk } from '../../test/helpers/desk.js';

test('a scheduled run that tries to schedule itself again is refused with a marker and still ends done', async () => {
  const t = await testDesk({ modules: ['chat', 'agents', 'flows'], script: (b) => {
    if (/You plan how the desk answers/.test(String(b.messages?.[0]?.content || ''))) return '{"needsFacts": false, "parts": []}';
    if (b.messages.some(m => m.role === 'tool')) return 'Three tips: keep the shelves full, greet every buyer, and post prices clearly.';
    return (b.tools || []).some(x => x.function.name === 'schedule_create') ? { toolCalls: [{ name: 'schedule_create', args: { when: 'in 10 minutes', prompt: 'tips for my shop' } }] } : 'Three tips.';
  } });
  try {
    const flows = t.core.modules.api('flows');
    const s = await flows.schedule({ title: 'Shop tips', when: 'in 10 minutes', prompt: 'In 10 minutes, give me tips for my shop', chatId: 'dm-coordinator', agentId: 'coordinator' });
    const job = await flows.runNow(s.id, { byOwner: true });
    const done = await t.core.jobs.wait(job.id, 15000);
    assert.equal(done.status, 'done', String(done.error));
    const steps = t.core.modules.api('chat').messagesSince('', 50).filter(m => m.role === 'assistant').flatMap(m => m.meta?.steps || []);
    const st = steps.find(x => x.tool === 'schedule_create');
    assert.ok(st, 'the model tried');
    assert.equal(st.result?.refused, 'already a scheduled run');
    assert.equal(flows.list().length, 1, 'no second schedule');
  } finally { await t.close(); }
});
