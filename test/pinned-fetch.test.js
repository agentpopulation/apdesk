// ctx.fetch with publicOnly (a page read for an agent) connects only to a public address, the one it checked; without it,
// the owner's own servers on this PC (a model server) still answer. Loopback only.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { testDesk } from './helpers/desk.js';

async function site(handler) {
  const seen = [];
  const srv = http.createServer((req, res) => { seen.push(req.url); handler(req, res); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { seen, port: srv.address().port, close: () => new Promise((r) => { srv.closeAllConnections?.(); srv.close(r); }) };
}

test('ctx.fetch with publicOnly refuses this PC; without it a local model server still answers', async () => {
  const s = await site((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"models":[]}'); });
  const t = await testDesk({ modules: ['search'] });
  try {
    const ctx = t.core.modules.context({ id: 'search', dir: '.' }, {});
    for (const u of [`http://localhost:${s.port}/`, `http://127.0.0.1:${s.port}/`, `http://[::1]:${s.port}/`]) await assert.rejects(ctx.fetch(u, { publicOnly: true }), (e) => e.code === 'private', u);
    assert.deepEqual(s.seen, []);
    assert.equal((await ctx.fetch(`http://127.0.0.1:${s.port}/api/tags`)).status, 200, 'the owner\'s own servers are not pinned');
    t.core.settings.set('online', false);
    await assert.rejects(ctx.fetch('https://example.com/', { publicOnly: true }), (e) => e.code === 'offline');
    t.core.settings.set('online', true);
    await t.core.panic.stopAll('test');
    await assert.rejects(ctx.fetch('https://example.com/', { publicOnly: true }), (e) => e.code === 'halted');
    t.core.panic.resume();
  } finally { await t.close(); await s.close(); }
});
