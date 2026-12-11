// Found on this PC, drawn the same way in the first-start greeting and on Get more from your desk: one line per model
// server that answers at its usual address on this PC, with one button. Nothing is used without that press; every press
// answers back in plain words. Model names are outside content and are only ever set as text.
import { foundLines } from '/modules/start/ui-rows.js';

/** The Custom provider needs some key; LM Studio asks for none. The same stand-in the Models page uses for LiteLLM. */
const NO_KEY = 'sk-no-key-needed';
const PILL = { working: 'ok', added: 'wait', failed: 'stop' };

/** The press of Use these models, the same for the greeting and the page: the server's answer, and for LM Studio the
 *  Custom key it names, added through Models. Returns { ok, say } in plain words. */
export async function useFound(api, p) {
  try {
    const r = await api('m/start/found/use', { body: { which: p.id } });
    if (r.add) { await api('m/models/keys', { body: { provider: r.add.provider, value: NO_KEY, label: r.add.label, baseUrl: r.add.baseUrl, model: r.add.model } }); return { ok: true, say: `Added. Chat can use ${r.add.model} in LM Studio. Nothing was downloaded. It says Working after the first real answer.` }; }
    return { ok: true, say: r.say || 'Added.' };
  } catch (e) { return { ok: false, say: 'Nothing was added: ' + (e?.message || 'the desk did not answer.') }; }
}
/** One short real call through the model door's own test, the same for the greeting and the page. */
export async function tryModel(api, t) {
  try { const r = await api('m/models/test', { body: { provider: t.provider, ...(t.keyId ? { keyId: t.keyId } : {}) } }); return r.ok ? 'It answered.' : `It did not answer: ${r.error || 'no reason was given.'}`; }
  catch (e) { return 'Failed: ' + (e?.message || 'the desk did not answer.'); }
}

/** foundBlock({ h, btn, api, when, into, quiet }): fills `into` and returns refresh(). quiet: the greeting (no "not found" row). */
export function foundBlock({ h, btn, api, when = null, into, quiet = false }) {
  const said = h('span', { class: 'd', role: 'status', 'aria-live': 'polite', 'data-apd': 'found-said' });
  const tell = (t) => { said.textContent = t; };
  async function use(p, b) {
    b.disabled = true; tell(`Adding ${p.name}…`);
    const r = await useFound(api, p);
    tell(r.say);
    if (!r.ok) { b.disabled = false; return; }
    await refresh().catch(() => {});
  }
  async function tryIt(t, b) {
    b.disabled = true; tell('Trying it now with one short real call…');
    tell(await tryModel(api, t));
    await refresh().catch(() => {});
  }
  async function refresh() {
    const f = await api('m/start/found');
    const w = foundLines(f);
    const byId = new Map((f.places || []).map(p => [p.id, p]));
    const rows = w.rows.map(r => {
      const p = byId.get(r.id.slice(6));
      const b = r.use ? btn(r.use, { kind: 'sm', 'data-apd': 'found-use', onClick: (e) => use(p, e.currentTarget) }) : null;
      const pill = r.state ? h('span', { class: 'pill ' + (PILL[r.state.kind] || ''), 'data-apd': 'found-state' }, r.state.word + (r.state.at && when ? ` · ${r.state.kind === 'working' ? 'answered' : 'tried'} ${when(r.state.at)}` : '')) : null;
      const t = r.tryIt ? btn('Try it now', { kind: 'ghost sm', 'data-apd': 'found-try', onClick: (e) => tryIt(r.tryIt, e.currentTarget) }) : null;
      return h('div', { class: 'found-row', 'data-apd': 'found-row', 'data-row': r.id },
        h('span', { class: 'found-main' }, h('span', null, r.line), r.names ? h('span', { class: 'd' }, r.names) : null), pill, b, t);
    });
    const none = !quiet && w.none ? h('div', { class: 'found-row', 'data-apd': 'found-none' }, h('span', { class: 'found-main' }, h('span', null, w.none.title), h('span', { class: 'd' }, w.none.say))) : null;
    into.replaceChildren(...rows, ...(none ? [none] : []), said);
    into.hidden = !rows.length && !none;
  }
  return refresh;
}
