// Models, the built-in engine's plan: fitting in memory is not the same as usable. On a processor-only PC with 15 GB and
// 4 cores (the machine the desk measured, 4 Dec 2026), the 27B pick fits in memory but would take about 11 minutes per
// answer, and the plan says so in plain words; the 3B pick says about 3 minutes. Real pins, a stand-in hardware scan.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testDesk } from '../../test/helpers/desk.js';
import { LocalEngine } from './local-engine.js';
import { answerWait, CPU_SPEED, minutesWords } from './hardware.js';

const PC = async () => ({ ramGb: 15, ramFreeGb: 12, gpu: null, cpu: { cores: 4, threads: 4 }, line: 'Test PC with 15 GB of RAM.' });

test('answerWait: the wait per answer from the file size and the cores; a graphics card gets no made-up figure', () => {
  assert.deepEqual(answerWait(2.24, { cpu: { cores: 4 } }).usable, true);
  assert.equal(answerWait(7.67, { cpu: { cores: 4 } }).usable, false);
  assert.ok(answerWait(7.67, { cpu: { cores: 16 } }).seconds < answerWait(7.67, { cpu: { cores: 4 } }).seconds, 'more cores, a shorter wait');
  const g = answerWait(7.67, { gpu: { name: 'Card', vramGb: 12 } });
  assert.equal(g.seconds, null); assert.equal(g.usable, null); assert.match(g.line, /has not measured/);
  assert.equal(minutesWords(40), 'under a minute'); assert.equal(minutesWords(188), 'about 3 minutes'); assert.equal(minutesWords(70), 'about 1 minute');
  assert.equal(CPU_SPEED.usableS, 300);
});

test('the engine plan on a 15 GB, 4-core PC without a graphics card: the 27B pick fits in memory and is marked too slow', async () => {
  const t = await testDesk();
  try {
    const old = t.core.localEngine; await old.close();
    const e = new LocalEngine({ storage: t.core.storage, panic: t.core.panic, events: t.core.events, downloads: t.core.downloads, dataDir: t.dataDir, hardware: PC, platform: 'linux', arch: 'x64' });
    const p = await e.plan();
    assert.equal(p.recommended, 'granite-4.2-3b');
    const by = Object.fromEntries(p.choices.map(c => [c.id, c]));
    const big = by['ternary-bonsai-2.5-27b'];
    assert.equal(big.fits, true, 'it fits in memory (9 GB of about 9 GB)');
    assert.equal(big.usable, false);
    assert.match(big.wait, /^Fits in memory, but too slow to use on this PC's processor \(4 cores\): an ask with the desk's tools would take about 11 minutes per answer\.$/);
    assert.equal(by['granite-4.2-3b'].usable, true);
    assert.match(by['granite-4.2-3b'].wait, /takes about 3 minutes per answer/);
    assert.match(p.model.wait, /about 3 minutes per answer/, 'the recommended model says its wait too');
    for (const c of p.choices) if (c.wait) assert.doesNotMatch(c.wait, /\p{Extended_Pictographic}|\$|UTC/u);
    await e.close();
  } finally { await t.close(); }
});
