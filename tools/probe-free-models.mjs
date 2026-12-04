// Asks each free OpenRouter model one short question that needs one tool call, and records what really happened:
// answered or not, called the tool correctly or not, and the seconds it took. Free models only: an id that does not end
// in ":free", or whose listed prices are not zero, is never called.
//
//   OPENROUTER_API_KEY=... node tools/probe-free-models.mjs [--out result.json] [--gap 4] [--max 60]
//
// The key is read from the environment and never printed. The result goes to stdout as a table and, with --out, as JSON.
import fs from 'node:fs';

const BASE = 'https://openrouter.ai/api/v1';
const arg = (name, dflt) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : dflt; };
const OUT = arg('out', null);
const GAP_MS = Number(arg('gap', 4)) * 1000;          // OpenRouter allows 20 free requests a minute
const MAX = Number(arg('max', 60));
const TIMEOUT_MS = 60000;

const TOOL = { type: 'function', function: { name: 'get_weather', description: 'The current weather in a city.', parameters: { type: 'object', properties: { city: { type: 'string', description: 'The city name' } }, required: ['city'] } } };
const QUESTION = 'What is the weather in Paris right now? Use the get_weather tool.';

/** Is this listed model free to call? Its id ends in ":free" and every listed price is zero. */
export function isFreeListing(m) {
  if (!m || typeof m.id !== 'string' || !/:free$/.test(m.id)) return false;
  const p = m.pricing || {};
  return ['prompt', 'completion', 'request'].every(k => p[k] == null || Number(p[k]) === 0);
}
/** Did the reply call get_weather once, for Paris? */
export function toolCallRight(msg) {
  const calls = msg?.tool_calls || [];
  if (calls.length !== 1 || calls[0]?.function?.name !== 'get_weather') return false;
  let a = calls[0].function.arguments; try { if (typeof a === 'string') a = JSON.parse(a); } catch { return false; }
  return /paris/i.test(String(a?.city || ''));
}
/** Best first: called the tool right, then answered at all, then faster. */
export function rank(rows) {
  return [...rows].sort((a, b) => (b.toolOk - a.toolOk) || (b.answered - a.answered) || ((a.seconds ?? 1e9) - (b.seconds ?? 1e9)));
}

async function ask(key, id) {
  const t0 = Date.now(); const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(BASE + '/chat/completions', { method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key, 'x-title': 'AP Desk model check' }, body: JSON.stringify({ model: id, messages: [{ role: 'user', content: QUESTION }], tools: [TOOL], max_tokens: 400 }) });
    const seconds = Math.round((Date.now() - t0) / 100) / 10;
    const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch {}
    if (!r.ok || j?.error) {
      const msg = String(j?.error?.message || txt || '').replace(/\s+/g, ' ').slice(0, 120);
      return { answered: false, toolOk: false, seconds, status: r.ok ? (j?.error?.code || 'error') : r.status, note: msg };
    }
    const m = j?.choices?.[0]?.message || {};
    const answered = !!(m.content || m.tool_calls?.length);
    return { answered, toolOk: toolCallRight(m), seconds, status: 200, note: m.tool_calls?.length ? `tool: ${m.tool_calls.map(c => c.function?.name).join(', ')}` : answered ? 'text only, no tool call' : 'empty reply' };
  } catch (e) {
    return { answered: false, toolOk: false, seconds: Math.round((Date.now() - t0) / 100) / 10, status: e.name === 'AbortError' ? 'timeout' : 'network', note: e.name === 'AbortError' ? `no answer in ${TIMEOUT_MS / 1000} s` : 'could not reach OpenRouter' };
  } finally { clearTimeout(timer); }
}

async function main() {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) { console.error('No OPENROUTER_API_KEY in the environment: not checked.'); process.exit(2); }
  const list = await (await fetch(BASE + '/models')).json();
  const free = (list.data || []).filter(isFreeListing).map(m => m.id).sort().slice(0, MAX);
  console.error(`${free.length} free models listed.`);
  const rows = [];
  for (const [i, id] of free.entries()) {
    if (i) await new Promise(r => setTimeout(r, GAP_MS));
    const r = await ask(key, id); rows.push({ id, ...r });
    console.error(`${i + 1}/${free.length} ${id}: ${r.toolOk ? 'tool right' : r.answered ? 'answered' : 'no answer'} ${r.seconds} s`);
    // the key was refused, or the day's free allowance is used up: stop, the rest would say the same
    if (r.status === 401 || r.status === 403 || (r.status === 429 && /per day|daily|free-models-per-day/i.test(r.note))) { console.error('Stopped: ' + (r.status === 429 ? 'free allowance used up for today.' : 'the key was refused.')); break; }
  }
  const out = { at: new Date().toISOString(), question: QUESTION, listed: free.length, rows: rank(rows) };
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
  console.log('| Model | Answered | Tool call right | Seconds | Note |\n|---|---|---|---|---|');
  for (const r of out.rows) console.log(`| ${r.id} | ${r.answered ? 'yes' : 'no'} | ${r.toolOk ? 'yes' : 'no'} | ${r.seconds ?? ''} | ${String(r.note || '').replace(/\|/g, '/')} |`);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error('The check stopped: ' + e.message); process.exit(1); });
