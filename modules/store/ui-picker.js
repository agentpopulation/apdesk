// The one model picker for writing (a skill, an agent's words, a module): three lists from the Coding kind's build picks,
// joined with this PC and this desk by the server (GET /api/m/store/draft/models). On this PC in three sizes and what is
// installed; online free; online paid with its list price in the owner's currency. An entry that cannot be used now says
// why and is not pickable. And "Write it with a model": the owner's ask, the picker, a draft he reads and saves himself.

const SIZES = [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']];

const TRAINS = /may train|improve our products/i;
/** "Your ask goes to <host>", with what that host keeps when its own page says so. */
export const goesTo = (e) => `Your ask goes to ${e.providerName}${TRAINS.test(e.note || '') ? ', which may keep it and learn from it' : ''}`;

/** modelPicker(ui, { value: { provider, model } | null, onPick(value, entry) }) -> element; element.value() is the pick.
 *  Under the lists, in sight: what the desk default may do while nothing is picked, or where the ask goes once a model is
 *  picked, and "Use the desk default" to go back. onPick(null, null) when the owner goes back. */
export function modelPicker(ui, { value, onPick }) {
  const { h } = ui;
  let cur = value?.provider ? { provider: value.provider, model: value.model ?? null } : null;
  let curEntry = null;
  const el = h('div', { class: 'stack', 'data-apd': 'model-picker', role: 'group', 'aria-label': 'Model' }, ui.spinner());
  el.value = () => cur;
  const same = (e) => !!cur && e.provider === cur.provider && (e.model ?? null) === cur.model;
  let data = null;
  const entry = (e) => {
    const name = e.providerName ? `${e.providerName} · ${e.model}` : e.model;
    const facts = h('span', { class: 'row', style: { gap: '8px' } },
      e.listed ? h('span', { class: 'sub' }, `Listed on ${ui.fmt.day(e.listed)}`) : h('span', { class: 'sub' }, 'On this PC, not on the list'),
      e.provider === 'ollama' && e.listed ? ui.fit({ state: e.fits === true ? (e.usable === false ? 'slow' : 'fits') : e.fits === false ? 'big' : null, needGb: e.gb, roomGb: data.hardware?.budgetGb, seconds: e.waitS }) : null,
      e.free ? ui.cost({ free: true }) : e.price ? ui.cost({ inAmt: e.price.inMinor, outAmt: e.price.outMinor, currency: data.currency }) : e.costNote ? h('span', { class: 'sub' }, e.costNote) : null);
    // the licence note and what a host keeps are in plain sight, not only in a hover title
    const words = h('span', { class: 'nm', style: { whiteSpace: 'normal', ...(e.pick ? {} : { color: 'var(--dim)' }) } }, h('div', null, name), facts,
      e.note ? h('div', { class: 'sub' }, e.note) : null,
      e.provider !== 'ollama' && e.provider !== 'llama' && TRAINS.test(e.note || '') ? ui.safety('It may keep your ask and learn from it', 'slow') : null,
      e.why ? h('div', { class: 'sub' }, e.why) : null);
    const r = ui.row({ name: '', lead: e.provider === 'ollama' || e.provider === 'llama' ? 'chip' : 'online', current: same(e), title: e.said || null,
      ...(e.pick ? { onClick: () => { cur = { provider: e.provider, model: e.model ?? null }; curEntry = e; paint(); onPick?.(cur, e); }, 'aria-pressed': String(same(e)) } : { 'aria-disabled': 'true' }) });
    r.querySelector('.nm')?.replaceWith(words);
    // the source link sits beside the row, never inside its button: a click on it opens the source and picks nothing
    if (!e.source) return r;
    r.style.flex = '1 1 auto'; r.style.width = 'auto';
    return h('div', { class: 'row', style: { gap: '6px', flexWrap: 'nowrap', alignItems: 'center' } }, r, ui.source({ url: e.source }));
  };
  const group = (label, list, open, ...head) => list.length ? ui.fold({ label, range: String(list.length), open: open || list.some(same), children: () => [...head, h('div', { class: 'nrows' }, list.map(entry))] }) : null;
  /** The line under the lists: the desk default's line while nothing is picked, else where the ask goes and the way back. */
  function said() {
    if (!cur) return data.noPick ? (data.noPick.warn ? ui.safety(data.noPick.text, 'slow') : h('p', { class: 'sub' }, data.noPick.text)) : null;
    const back = ui.btn('Use the desk default', { kind: 'quiet sm', onClick: () => { cur = null; curEntry = null; paint(); onPick?.(null, null); } });
    return h('div', { class: 'row', style: { gap: '8px' }, 'data-picked': '' }, curEntry?.providerName ? ui.safety(goesTo(curEntry), 'slow') : null, back);
  }
  function paint() {
    const d = data;
    const local = SIZES.map(([id, word]) => [word, d.local.filter((e) => e.size === id)]).filter(([, l]) => l.length);
    const mine = d.local.filter((e) => !e.listed);
    const here = ui.fold({ label: 'On this PC', range: String(d.local.length), open: d.local.some(same), children: () => [
      ...local.flatMap(([word, l]) => [ui.section(word), h('div', { class: 'nrows' }, l.map(entry))]),
      ...(mine.length ? [ui.section('Already on this PC'), h('div', { class: 'nrows' }, mine.map(entry))] : []),
      d.hardware?.line ? h('p', { class: 'sub' }, d.hardware.line) : null] });
    el.replaceChildren(here,
      ...(d.online ? [group('Online, free', d.free, false),
        group('Online, paid', d.paid, false, ui.safety('Each answer costs money', 'slow', 'coins'), h('p', { class: 'sub' }, 'List price in US dollars per million tokens, converted to your currency.'))]
        : [h('p', { class: 'sub' }, 'The desk is offline: only models on this PC are listed.')]),
      h('div', { 'data-no-pick': '' }, said()));
  }
  ui.api('m/store/draft/models').then((d) => { data = d; curEntry = [...d.local, ...d.free, ...d.paid].find(same) || null; paint(); }).catch((e) => el.replaceChildren(h('p', { class: 'sub' }, ui.plainError(e))));
  return el;
}

/** "Write it with a model" for one field. what: 'skill' | 'personality' | 'instructions'. current(): the text there is now
 *  (for a skill { title, description, body }). onDraft(draft): the page puts the draft in its boxes; its own Save keeps it. */
export function writeWith(ui, { what, current, onDraft }) {
  const { h, btn, icon } = ui;
  let pick = null;
  const ask = h('textarea', { rows: 2, maxlength: 2000, placeholder: what === 'skill' ? 'Compare two supplier quotes and say which is cheaper in total' : what === 'personality' ? 'Warm and short, like a good shop assistant' : 'Answer customers in Spanish and English; never promise a delivery day' });
  const out = h('div', { class: 'stack', role: 'status', 'aria-live': 'polite' });
  // the picker says under its lists what the desk default may do, or where the ask goes (goesTo)
  const picker = modelPicker(ui, { value: null, onPick: (v) => { pick = v; } });
  const go = btn([icon('spark'), 'Write'], { kind: 'sm', onClick: async () => {
    const text = ask.value.trim(); if (!text) { ask.focus(); return; }
    go.disabled = true; out.replaceChildren(h('div', { class: 'row' }, ui.spinner(), h('span', { class: 'sub' }, 'Writing…')));
    try {
      const d = await ui.api('m/store/draft', { body: { what, ask: text, current: current?.() ?? '', ...(pick ? pick : {}) } });
      onDraft?.(d);
      out.replaceChildren(h('p', { class: 'sub' }, `Written by ${d.by || 'the model'}. It is in the box now: read it, change it, then Save. Nothing is kept until you do.`),
        ...(d.lines || []).map((l) => (l.level === 'red' ? ui.safety(l.text, 'slow', 'warning') : h('p', { class: 'sub' }, l.text))));
    } catch (e) { out.replaceChildren(h('p', { class: 'sub' }, ui.plainError(e))); }
    finally { go.disabled = false; }
  } });
  const panel = h('div', { class: 'stack', hidden: true },
    h('label', { class: 'f' }, 'What should it say?', ask), picker,
    h('div', { class: 'row' }, go), out);
  const open = btn([icon('spark'), 'Write it with a model'], { kind: 'ghost sm', 'aria-expanded': 'false', onClick: () => { panel.hidden = !panel.hidden; open.setAttribute('aria-expanded', String(!panel.hidden)); if (!panel.hidden) ask.focus(); } });
  return h('div', { class: 'stack', 'data-apd': 'write-with', style: { flex: '1 1 100%', gap: '10px' } }, h('div', { class: 'row' }, open), panel);
}
