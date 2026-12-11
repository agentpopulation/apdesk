// Found on this PC: a plain read of the usual loopback addresses of Ollama and LM Studio, and of no other address. It runs
// only when the greeting or the set-up page asks, with a short time limit, and never more often than once a minute.
// Every name a server gives is outside content: cleaned for the screen, never followed, never used for a path.

export const PLACES = Object.freeze([
  Object.freeze({ id: 'ollama', name: 'Ollama', base: 'http://127.0.0.1:11434', list: '/api/tags' }),
  Object.freeze({ id: 'lmstudio', name: 'LM Studio', base: 'http://127.0.0.1:1234', list: '/v1/models' }),
]);
const EMBED = /embed|bge|minilm|nomic/i;   // the model door's own test for an embedding model

/** A model name as plain text for the screen: control and direction marks removed, spaces folded, at most 80 characters. */
export function cleanName(x) {
  if (typeof x !== 'string') return null;
  const s = x.replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '').trim();
  if (!s) return null;
  return s.length > 80 ? s.slice(0, 79) + '…' : s;
}

function namesOf(id, j) {
  const raw = id === 'ollama' ? (Array.isArray(j?.models) ? j.models.map(m => m?.name) : null) : (Array.isArray(j?.data) ? j.data.map(m => m?.id) : null);
  if (!raw) return null;
  return [...new Set(raw.map(cleanName).filter(Boolean))];
}

/** A real model list is a few KB; an answer past this is not read further and counts as not found. */
export const CAP = 4 * 1024 * 1024;
async function readJson(r, cap) {
  const said = Number(r.headers.get('content-length'));
  if (!r.body || (Number.isFinite(said) && said > cap)) { r.body?.cancel().catch(() => {}); return null; }
  const reader = r.body.getReader(); const parts = []; let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > cap) { reader.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { return null; }
}

/** look() -> { at, places: [{ id, name, looked, found, count, models, chat }] }. One read per minute at most.
 *  halted(): true while the desk itself has stopped everything (Panic); such a look claims nothing and is not kept. */
export function makeLook({ fetch, clock = Date.now, places = PLACES, ttl = 60_000, ms = 1500, cap = CAP, halted = () => false }) {
  let last = null; let running = null;
  async function one(p) {
    try {
      // a redirect is never followed: the look stays at the two loopback addresses (a 3xx is an error here)
      const r = await fetch(p.base + p.list, { redirect: 'error', signal: AbortSignal.timeout(ms) });
      if (!r.ok) { r.body?.cancel().catch(() => {}); return { looked: true, found: false }; }
      const names = namesOf(p.id, await readJson(r, cap));
      if (!names) return { looked: true, found: false };
      return { looked: true, found: true, count: names.length, models: names.slice(0, 50), chat: names.find(n => !EMBED.test(n)) || null };
    } catch (e) {
      // refused by the desk itself (Offline, everything stopped): not looked, so the screen claims nothing
      // a Panic aborts the read with the plain reason 'halted' (or 'closed' when a space closes), not an error with a code
      // Offline is a setting, not a stop: not looked, but kept for the minute like any other look
      if (e?.code === 'offline') return { looked: false, found: false, offline: true };
      if (e?.code === 'halted' || e === 'halted' || e === 'closed' || e?.cause === 'halted' || halted()) return { looked: false, found: false };
      return { looked: true, found: false };
    }
  }
  return async function look() {
    if (last && clock() - last.at < ttl) return last.v;
    if (running) return running;
    running = (async () => {
      const at = clock();
      const out = await Promise.all(places.map(async p => ({ id: p.id, name: p.name, count: 0, models: [], chat: null, ...(await one(p)) })));
      const v = { at: new Date(at).toISOString(), places: out };
      if (out.every(p => p.looked || p.offline)) last = { at, v };   // a look the desk stopped is not kept: after Resume it looks again
      return v;
    })().finally(() => { running = null; });
    return running;
  };
}
