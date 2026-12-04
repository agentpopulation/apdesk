// Plumbing: a browser task asked for after the chat turn read outside content starts as a job that asks before every action
// (the approval door's strict-job rule), whatever the security level. A plain ask starts it as before. No model, no page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testDesk } from '../../test/helpers/desk.js';

for (const outside of [true, false]) {
  test(`browser_task with outside ${outside}: the job ${outside ? 'asks before every action' : 'goes by the security level as before'}`, async () => {
    const t = await testDesk({ modules: ['browser'] });
    try {
      const out = await t.core.modules.runTool('browser_task', { goal: 'open the page and read the title', startUrl: 'http://127.0.0.1:9/' }, { agentId: 'operator', ...(outside ? { outside: true } : {}) });
      assert.equal(out.started, true);
      const job = t.core.jobs.get(out.jobId);
      assert.equal(job.strictApprovals, outside, 'the job record');
      if (job.status === 'running') assert.equal(t.core.approval.strictJob(out.jobId), outside, 'the door treats it as strict while it runs');
      try { t.core.jobs.stop(out.jobId); } catch {}
    } finally { await t.close(); }
  });
}
