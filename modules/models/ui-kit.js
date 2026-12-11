// Your kit (SIGNALS.md section 7): the first tab of Models. One row per need of the owner's work: its icon and name, ONE
// state, what covers it now, then a Minimum and a Recommended pick for this PC (name, size, Fit sign), with a tick box only
// where the desk can fetch it. The optional needs fold into one row. One total, "Each download asks first", one brand
// button "Get kit": the ticked picks go to the starter set's one approval. Every rule of its look is in ui.css under
// .view.mdlc .yk-*. The view asks the server once (GET local-engine/kit); ticking, the switches and the fold redraw locally.

/** The owner's choice (SIGNALS.md 5, owner choice 1): the optional needs folded into one row. true draws them open. */
export const OPTIONAL_OPEN = false;
const DAY = (ui, iso) => (ui.fmt.day ? ui.fmt.day(iso) : ui.fmt.date(iso));
const DAY_LONG = (ui, iso) => (ui.fmt.day ? ui.fmt.day(iso, { long: true }) : ui.fmt.date(iso));
const COLS = ['Minimum', 'Recommended'];

/** host: the tab body. ctx: { st (the page's state), jobs (the page's job map), onKey(providerId), redraw }. */
export async function tabKit(ui, ctx) {
  const st = ctx.st;
  st.kit = await ui.api('local-engine/kit');
  st.kitPick ||= new Set(st.kit.ticked || []);
  st.kitOpt ||= new Set();
  return drawKit(ui, ctx);
}

/** Redraw the kit and keep the keyboard where it was: the same tick box, switch, fold or button gets focus back (a redraw
 *  rebuilds the rows, so without this focus would fall to the page and the next Tab would start at the top). */
export function keepFocus(redraw) {
  const a = document.activeElement; let sel = null;
  if (a && a.closest?.('.yk')) {
    const q = (v) => String(v).replace(/["\\]/g, '\\$&');
    const key = a.closest('[data-key]')?.dataset.key; const need = a.closest('[data-need]')?.dataset.need;
    if (a.matches('input[type=checkbox]') && key) sel = `[data-key="${q(key)}"] input[type=checkbox]`;
    else if (a.matches('button.sw') && need) sel = `[data-need="${q(need)}"] button.sw`;
    else if (a.matches('.fold-r')) sel = '.yk-fold .fold-r';
    else if (a.dataset?.apd === 'starter-get') sel = '[data-apd=starter-get]';
    else if (a.matches('button') && a.closest('[data-provider]')) sel = `[data-provider="${q(a.closest('[data-provider]').dataset.provider)}"] button`;
  }
  redraw();
  const t = sel ? document.querySelector('.yk ' + sel) : null;
  if (t && !t.disabled) t.focus({ preventScroll: true });
}

/** The view from the kit already read: never asks the server again. */
export function drawKit(ui, ctx) {
  const { st } = ctx; const k = st.kit; const h = ui.h;
  if (!k || !Array.isArray(k.rows)) return [ui.empty('The kit could not be worked out.', 'kit')];
  const pick = st.kitPick; const opt = st.kitOpt;
  const redraw = () => keepFocus(() => ctx.redraw());
  const isOn = (r) => !r.optional || opt.has(r.id);

  // ----- small parts built here (none of them exists in kit.js)
  const sizeNum = (x) => ui.num(x.size, { icon: 'download', label: `Download ${x.size.replace(/ GB$/, ' gigabytes').replace(/ MB$/, ' megabytes')}` });
  const fitSign = (x) => ui.fit({ state: x.fit, needGb: x.needGb, roomGb: k.room, fastGb: k.fastGb, seconds: x.seconds, timed: x.timed });
  /** A state chip with its day on the face ("Ready · 9 Dec"); a need not checked yet draws no chip (its row keeps its action). */
  const stateOf = (s, what) => {
    if (!s || s.word === 'Not checked') return null;
    const c = ui.stateSign(s.word); if (!c) return null;
    if (s.at) { c.append(h('span', { class: 'yk-day' }, ' · ' + DAY(ui, s.at))); const said = `${what}: ${s.word}, ${s.said || ''} ${DAY_LONG(ui, s.at)}`.replace(/\s+/g, ' ');
      c.setAttribute('role', 'img'); c.setAttribute('aria-label', said); c.title = said; }
    return c;
  };
  /** A part's state with its short name on the face ("Text, PDF" with a check); a word the kit does not draw draws nothing. */
  const partState = (pt) => {
    if (!pt.state || !ui.STATES?.[pt.state.word]) return null;
    const face = pt.state.word === 'Ready' ? pt.short : `${pt.short}: ${pt.state.word}`;
    const kind = ui.STATES?.[pt.state.word]?.[0] || 'idle'; const icon = ui.STATES?.[pt.state.word]?.[1];
    const c = ui.chip(face, { kind, icon }); c.dataset.state = pt.state.word;
    const said = `${pt.name}: ${pt.state.word}${pt.state.said ? ', ' + pt.state.said : ''}`;
    c.setAttribute('role', 'img'); c.setAttribute('aria-label', said); c.title = said; return c;
  };
  const coveredOf = (kind) => kind ? ui.covered(kind) : null;
  const jobOf = (x) => x.key?.startsWith('ollama:') ? Object.values(ctx.jobs || {}).find(j => j.kind === 'models.pull' && j.input?.model === x.key.slice(7) && ['running', 'waiting'].includes(j.status)) : null;

  /** One pick: tick (where the desk can fetch it), name, size, Fit sign, and the reason it cannot be ticked. */
  const pickCell = (x, need, col) => {
    if (!x) return null;
    const job = jobOf(x);
    const can = !!x.key && x.fit === 'fits' && !x.installed && !x.why && k.online && !job;
    const said = `${need}, ${col}: ${x.name}, ${x.size}, licence ${String(x.licence || '').replace(/^[^:]*:\s*/, '')}`;
    const box = can ? h('input', { type: 'checkbox', checked: pick.has(x.key), 'aria-label': said, 'data-apd': 'starter-tick' }) : null;
    if (box) box.onchange = () => {
      if (box.checked) { if (x.engine) for (const o of [...pick]) if (o.startsWith('engine:')) pick.delete(o); pick.add(x.key); } else pick.delete(x.key);
      redraw();
    };
    const why = x.installed ? ui.covered('here')
      : job ? (job.status === 'waiting' ? ui.stateSign('Waiting') : ui.chip(`Downloading ${ui.fmt.pct(job.progress)}`, { kind: 'info', icon: 'download' }))
      : x.why === 'ollama-first' ? ui.covered('program', 'Ollama first')
      : x.why === 'engine-off' ? ui.covered('program', 'Engine off')
      : x.why === 'by-hand' ? ui.covered('by-hand') : null;
    // the stamp carries the list's day: a by-hand pick draws its own source only when it was read on another day
    const src = x.why === 'by-hand' && x.source && x.read && x.read !== k.read ? ui.source({ url: x.source, read: x.read }) : null;
    const title = [x.file ? `File: ${x.file}` : null, `Licence: ${x.licence}`, x.why === 'by-hand' && x.source && !src ? `Source: ${x.source}` : null].filter(Boolean).join(' · ');
    const name = h('span', { class: 'yk-nm', 'data-apd': 'starter-licence', title }, x.name);
    const cls = 'yk-pick' + (can && pick.has(x.key) ? ' on' : '') + (can ? ' can' : '');
    const inner = [h('span', { class: 'yk-cap', 'aria-hidden': 'true' }, col), name, h('span', { class: 'yk-facts' }, sizeNum(x), fitSign(x), why, src)];
    return can ? h('label', { class: cls, 'data-apd': 'starter-item', 'data-kind': need.toLowerCase(), 'data-key': x.key }, box, h('span', { class: 'yk-pb' }, ...inner))
      : h('div', { class: cls, 'data-apd': 'starter-item', 'data-kind': need.toLowerCase(), 'data-key': x.key || '' }, h('span', { class: 'yk-box', 'aria-hidden': 'true' }), h('span', { class: 'yk-pb' }, ...inner));
  };
  /** Minimum and Recommended; one pick ("Only one fits"); none quick here (the smallest, Slow); nothing to fetch. */
  const picksOf = (pk, need, label) => {
    if (!pk) return [];
    if (pk.min) return [pickCell(pk.min, need, COLS[0]), pickCell(pk.rec, need, COLS[1])];
    if (pk.only) return [h('div', { class: 'yk-span yk-only' }, pickCell(pk.only, need, label || 'Only one fits'), h('span', { class: 'yk-note' }, 'Only one fits'))];
    if (pk.none) return [h('div', { class: 'yk-span yk-none' }, h('span', { class: 'yk-note' }, ui.icon('minus'), 'None quick here. Smallest:'), h('span', { class: 'yk-nm', title: `Licence: ${pk.smallest.licence}` }, pk.smallest.name), sizeNum(pk.smallest), fitSign(pk.smallest),
      pk.smallest.why === 'by-hand' ? ui.covered('by-hand') : null)];
    return [h('div', { class: 'yk-span yk-none' }, h('span', { class: 'yk-note' }, ui.icon('minus'), 'None on the desk\'s list'))];
  };

  // ----- one row per need
  const row = (r) => {
    const on = isOn(r);
    // an Optional need switched on says the state it has, never "Off" beside its green switch
    const rs = r.optional ? (on ? r.stateOn : r.state) : r.state;
    const sw = r.optional ? ui.sw(on, `Show ${r.name} in your kit`, (v) => { if (v) opt.add(r.id); else opt.delete(r.id); redraw(); }, { title: `Show ${r.name} in your kit` }) : null;
    const head = h('div', { class: 'yk-need' }, sw, h('span', { class: 'ti' + (on ? ' brand' : '') }, ui.icon(r.icon)), h('span', { class: 'yk-n' }, r.name));
    const now = h('div', { class: 'yk-now' });
    const add = (...xs) => now.append(...xs.filter(Boolean));   // a part with no state draws nothing, never "null"
    let picks = [];
    if (!on) {
      add(ui.stateSign('Off'));
    } else if (r.parts) {
      add(stateOf(rs, r.name), ...r.parts.filter(p => p.state).map(partState));
      const cov = [...new Set(r.parts.map(p => p.covered).filter(Boolean))]; add(...cov.map(coveredOf));
      if (r.mark) add(ui.mark(r.mark[0], r.mark[1]));
      picks = [h('div', { class: 'yk-parts' }, ...r.parts.filter(p => p.pick).map(p => h('div', { class: 'yk-part' },
        h('span', { class: 'yk-pn' }, p.name), h('div', { class: 'yk-cells' }, ...picksOf(p.pick, r.name + ' ' + p.name)), p.mark ? h('div', { class: 'yk-pm' }, ui.mark(p.mark[0], p.mark[1])) : null)))];
    } else if (r.providers) {
      add(stateOf(rs, r.name), ui.num(`${r.count.have} of ${r.count.of}`, { unit: 'keys', label: `${r.count.have} of ${r.count.of} free keys saved` }));
      picks = [h('div', { class: 'yk-span yk-provs' }, ...r.providers.map(p => h('div', { class: 'yk-prov' + (p.offered ? '' : ' off'), 'data-provider': p.id },
        h('span', { class: 'yk-pv' }, p.name),
        !p.offered ? h('span', { class: 'yk-pend' }, ui.stateSign('Not offered here', { title: `${p.name}: free plan not offered in your country` }))
          : [ui.mark('leaves', p.mark), h('span', { class: 'yk-pend' }, p.keys ? (p.held ? stateOf({ word: 'Off', at: null, said: 'held while Paid model calls is off' }, p.name) : p.ready ? stateOf({ word: 'Ready', at: p.ready, said: 'key tested' }, p.name)
            : p.failed ? stateOf({ word: 'Failed', at: p.failed, said: 'key test failed' }, p.name)
            : ui.btn([ui.icon('key'), 'Open keys'], { kind: 'ghost sm', title: `Open the ${p.name} keys`, onClick: () => ctx.onKey(p.id) }))
            : ui.btn([ui.icon('key'), 'Add key'], { kind: 'ghost sm', title: `Add a ${p.name} key`, onClick: () => ctx.onKey(p.id) }))])))];
    } else if (r.id === 'research') {
      add(stateOf(rs, r.name), coveredOf(r.covered));
      picks = [h('div', { class: 'yk-span yk-none' }, h('span', { class: 'yk-note' }, ui.icon('check'), 'No model needed'), r.mark ? ui.mark(r.mark[0], r.mark[1]) : null,
        ui.moduleOn?.('doctor') ? ui.btn([ui.icon('doctor'), 'Open Check-up'], { kind: 'ghost sm', title: 'Check-up tests that the internet answers', onClick: () => ui.go('doctor') }) : null)];
    } else {
      add(stateOf(rs, r.name), coveredOf(r.covered));
      if (r.mark) add(ui.mark(r.mark[0], r.mark[1]));
      picks = picksOf(r.pick, r.name);
    }
    return h('div', { class: 'yk-row' + (on ? '' : ' off') + (r.optional ? ' opt' : ''), 'data-need': r.id }, head, now, on ? h('div', { class: 'yk-cells yk-main' }, ...picks) : h('div', { class: 'yk-cells yk-main' }));
  };

  const main = k.rows.filter(r => !r.optional);
  const optional = k.rows.filter(r => r.optional);
  const optOn = optional.filter(r => opt.has(r.id));
  const recHint = ui.hint('Fits this PC by the desk\'s rule: room in memory and an answer within 5 minutes.', { title: 'Recommended' });
  const colHead = h('div', { class: 'yk-row yk-colh' }, h('span', null, 'Need'), h('span', null, 'Now'), h('div', { class: 'yk-cells yk-main' }, h('span', null, COLS[0]), h('span', null, COLS[1], recHint)));
  st.kitFold ??= OPTIONAL_OPEN;
  const foldEl = optional.length ? ui.fold({ label: 'Optional', range: `${optional.map(r => r.name).join(', ')} · ${optOn.length ? optOn.length + ' on' : 'Off'}`, open: st.kitFold,
    onToggle: (o) => { st.kitFold = o; }, children: () => optional.map(row) }) : null;
  if (foldEl) foldEl.classList.add('yk-fold');

  // ----- the footer: the ticked total against free disk, "Each download asks first", one brand button
  const can = new Map();
  for (const r of k.rows) if (isOn(r)) for (const pk of [r.pick, ...(r.parts || []).map(p => p.pick)]) for (const x of [pk?.min, pk?.rec, pk?.only]) if (x?.key && x.fit === 'fits' && !x.installed && !x.why && k.online) can.set(x.key, x);
  const ticked = [...pick].filter(x => can.has(x)).map(x => can.get(x));
  // the engine program comes once with an engine pick: said on the face, so the total adds up
  const withEngine = ticked.some(x => x.engine) && k.engineBytes > 0;
  const total = ticked.reduce((n, x) => n + x.bytes, 0) + (withEngine ? k.engineBytes : 0);
  const gb = (b) => b < 1024 ** 3 ? `${Math.round(b / 1024 ** 2)} MB` : `${Math.round(b / 1024 ** 3 * 10) / 10} GB`;
  const need = total ? total + Math.max(512 * 1024 ** 2, Math.round(total * 0.05)) : 0;   // the desk's own disk rule (kit.js diskNeed): 5% spare, at least 512 MB
  const short = k.freeBytes != null && need > k.freeBytes;
  const sum = h('span', { class: 'yk-sum', 'data-apd': 'starter-total' }, ticked.length ? h('b', null, gb(total)) : 'Nothing ticked', k.freeBytes != null ? ` of ${gb(k.freeBytes)} free` : ticked.length ? ' · free space not checked' : null);
  const eng = withEngine ? Object.assign(ui.num(`${gb(k.engineBytes)}`, { icon: 'download', unit: 'engine', label: `With the desk's engine program (llama.cpp), ${gb(k.engineBytes)}` }), { title: "The desk's engine program (llama.cpp) comes with it" }) : null;
  // short of disk: ONE status, the chip; the bar is left out (no second red, and red is for Panic and Failed)
  const shortChip = short ? Object.assign(ui.chip('Not enough disk', { kind: 'stop', icon: 'warning' }), { title: `Needs about ${gb(need)} with room to spare` }) : null;
  const bar = k.freeBytes && !short ? ui.meter(Math.min(1, need / k.freeBytes), { live: false }) : null;
  const off = !ticked.length || !k.online || short;
  const get = ui.btn([ui.icon('download'), 'Get kit'], { 'data-apd': 'starter-get', disabled: off, title: !k.online ? 'The desk is offline' : short ? 'Not enough free disk space' : null });
  get.onclick = async () => {
    get.disabled = true;
    try { const r = await ui.api('local-engine/kit', { body: { keys: ticked.map(x => x.key) } }); ui.toast(r.line || 'Waiting for your approval.', 'ok'); }
    catch (e) { ui.toast(`Not started: ${e.message}`, 'err'); } finally { get.disabled = off; }
  };
  const failed = k.last && k.last.ok === false && !/You said no|Not allowed/.test(k.last.line || '') ? h('p', { class: 'yk-fail' }, ui.stateSign('Failed'), k.last.line) : null;
  const foot = h('div', { class: 'yk-foot' }, h('div', { class: 'yk-tot' + (short ? ' short' : '') }, sum, eng, shortChip, bar), ui.mark('asks', 'Each download asks first'), get);

  // ----- the head: title, one sub-line; the stamp said once
  const head = h('div', { class: 'yk-head' }, h('span', { class: 'ti brand', 'aria-hidden': 'true' }, ui.icon('kit')),
    h('div', null, h('h3', { class: 'yk-t' }, 'Your kit'), h('p', { class: 'yk-sub' }, k.for ? `For ${k.for}, on this PC` : 'On this PC')));
  // the room is the page head's tile ("Room for a model"), said there once; the stamp leaves it out
  const stamp = ui.stamp({ read: k.read ? [k.read, k.read] : null, estimates: true, marks: [ui.mark('leaves', 'Free API may keep prompts')] });
  return [h('div', { class: 'yk', 'data-apd': 'starter', role: 'region', 'aria-label': 'Your kit' }, head, stamp,
    h('div', { class: 'yk-list' }, colHead, ...main.map(row)), foldEl, foot, failed)];
}
