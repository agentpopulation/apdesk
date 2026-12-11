// Downloads (SIGNALS.md sections 1-5, REWRITE pair 2): the kinds grid, one stamp per view, and the model cards drawn with
// the shared signs. A card keeps what the owner decides by (name, size, Fit, its exceptions, one action; online: cost, limit,
// one privacy mark); its "i" opens the rest in the sheet's fixed order. A fact every card of a section shares is said once,
// in that section's head. Every rule of its look is in ui.css under .view.mdlc .dlv-*. Nothing here decides which model
// answers, which provider is called or what a download fetches: the presses send the same requests as before, and every
// download asks first on the server's own approval card.

const API = 'm/models/';
const GROUP_NAMES = { words: 'Words', read: 'Read, hear', make: 'Make' };
const USE_WORDS = { works: 'Works with the desk', 'after-build': 'Works after a desk update', 'download-only': 'Can be downloaded', 'link-only': "Opens on its maker's page" };
/** A note as it is shown: a clause that says what the desk does not do yet is left out (the note itself, and the mark it
 *  backs, stay in categories.json for the desk and for us). */
const NOT_YET = /\byet\b|\bthe desk does not run it\b/i;
const shownNote = (t) => String(t || '').split(/(?<=\.)\s+/).map(x => x.split(/;\s+/).filter(y => !NOT_YET.test(y)).join('; '))
  .filter(Boolean).map(x => /[.!?]$/.test(x) ? x : x + '.').join(' ') || null;
/** [the note's own words, key, face, spoken name, drawn as not checked]: a mark only where the pick's note says it. */
const NOTE_MARKS = [
  [/Ask a person who reads the language to check/, 'reader-check', 'Have a reader check it', 'Ask a person who reads the language to check anything important', true],
  [/\bNot on Ollama\b/, 'not-on-ollama', 'Not on Ollama', 'Not on Ollama, as its note says', false],
  [/languages its \d+ pairs cover is not confirmed/, 'languages-unchecked', 'Language list not checked', 'Language list not checked: which languages it covers is not confirmed', true],
  [/Long input needs more memory/, 'long-memory', 'Long input needs more memory', 'Long input needs more memory than the download size', true],
];
const LICENCE_CHIPS = new Set(['personal-use-only', 'licence-limits-business', 'licence-check', 'licence-not-read']);

/** Read once when the tab opens: the list, the built-in engine and its plan (for the family sizes). */
export async function tabDownloads(ui, ctx) {
  const { st } = ctx;
  [st.dl, st.eng, st.dlPlan] = await Promise.all([ui.api(API + 'categories'), ui.api('local-engine').catch(() => null), ui.api('local-engine/plan').catch(() => null)]);
  return drawDownloads(ui, ctx);
}

/** The view from what was read: never asks the server again. ctx: { st, redraw(), onKey(providerId) }. */
export function drawDownloads(ui, ctx) {
  const { st } = ctx; const h = ui.h;
  const settings = ui.state?.settings || {};
  if (!st.dl || !Array.isArray(st.dl.categories) || !st.dl.categories.length) return [ui.empty('No categories to show.')];
  // a pick nothing on the desk uses is not drawn (its mark stays in categories.json)
  const used = (p) => !(p.flags || []).includes('not-used-yet');
  const d = { ...st.dl, categories: st.dl.categories.map(c => ({ ...c, local: (c.local || []).filter(used), online: (c.online || []).filter(used) })) };
  const cat = d.categories.find(c => c.id === st.cat) || d.categories[0];
  st.cat = cat.id;
  // the room and the quick-enough tick for the Fit meter: the server's numbers, the same as Your kit's
  const room = d.roomGb ?? d.hardware?.budgetGb ?? null; const fastGb = d.fastGb ?? null;
  /** "Paid model calls" (the Admin's one switch, as the Providers tab reads it): while it is off no paid model key is called. */
  const paidOn = settings['spend.paidModels'] === true;
  const day = (iso) => ui.fmt.day ? ui.fmt.day(iso) : iso;
  const dayLong = (iso) => ui.fmt.day ? ui.fmt.day(iso, { long: true }) : iso;
  /** Prices are written in US dollars (priceUsd); in any other currency they are converted, so "about". */
  const converted = !!d.currency && d.currency !== 'USD';
  const named = (el, label) => { if (el && label) { el.setAttribute('role', 'img'); el.setAttribute('aria-label', label); el.title = label; } return el; };

  // ----- the kinds grid: grouped, icon + short name + how many fit and are quick
  const fitState = (p) => p.fits === true ? (p.usable === false ? 'slow' : 'fits') : p.fits === false ? 'big' : null;
  const famOf = (p) => p.family ? (st.dlPlan?.families || []).find(x => x.id === p.family) || null : null;
  const quick = (p) => { if (p.family) { const f = famOf(p); return !!f && f.picks.some(x => x.fits && x.usable !== false); } return fitState(p) === 'fits'; };
  // a build-only pick waits behind the Build chip (below) unless it is already on this PC
  const onFace = (p) => !p.buildOnly || p.installed === true;
  const order = ['words', 'read', 'make', null];
  const groups = order.map(g => ({ name: g ? GROUP_NAMES[g] : null, kinds: d.categories.filter(c => (c.group ?? null) === g)
    .map(c => ({ id: c.id, icon: c.icon, short: c.short || c.name, name: c.name, fit: c.local.filter(onFace).filter(quick).length })) })).filter(g => g.kinds.length);
  const grid = ui.kinds(groups, cat.id, (k) => { st.cat = k.id; fill(); });
  for (const b of grid?.querySelectorAll('button.kind-t') || []) b.setAttribute('data-apd', 'dl-chip');

  // The grid and the stamp are in the flow and scroll away with the page. Once they are out of sight a bar shows the
  // chosen group's row and the stamp. The bar sits in a sticky holder of no height, so showing it moves nothing: the line it
  // is decided by (the bottom of the grid and stamp) never moves when it appears or goes.
  const stampBox = h('div', { class: 'dlv-stb' });
  const top = h('div', { class: 'dlv-top' }, grid, stampBox);
  const bar = h('div', { class: 'dlv-bar', role: 'group', 'aria-label': 'Kinds and what they share' }); bar.hidden = true; bar.setAttribute('inert', '');
  const pin = h('div', { class: 'dlv-pin' }, bar);
  const list = h('div', { class: 'dlv-list' });
  const view = h('div', { class: 'dlv', role: 'region', 'aria-label': 'Downloads' }, top, pin, list);
  /** A row of kinds that scrolls sideways (phone width, or the bar) shows the chosen kind. */
  // only when the chosen one is not whole in sight, and then to that kind's own start: no kind is left cut at the left edge
  const showPressed = (box) => { const b = box.querySelector('.kind-t[aria-pressed="true"]'); const row = b?.parentElement; if (!row || row.scrollWidth <= row.clientWidth) return;
    const l = b.offsetLeft - row.offsetLeft, r = l + b.offsetWidth; if (l < row.scrollLeft || r > row.scrollLeft + row.clientWidth) row.scrollLeft = l; };
  let mkStamp = () => null;
  function barOn(on) {
    if (on === !bar.hidden) return;
    if (!on) {
      const had = bar.contains(document.activeElement);
      bar.hidden = true; bar.setAttribute('inert', ''); bar.replaceChildren();
      if (had) top.querySelector(`.kind-t[data-kind="${st.cat}"]`)?.focus({ preventScroll: true });
      return;
    }
    const g = groups.find(x => x.kinds.some(k => k.id === st.cat)) || groups[0];
    const row = ui.kinds([g], st.cat, (k) => {
      for (const b of grid?.querySelectorAll('button.kind-t') || []) b.setAttribute('aria-pressed', String(b.dataset.kind === k.id));
      st.cat = k.id; fill();
      // the new list starts just under the bar
      if (typeof list.scrollIntoView === 'function') list.scrollIntoView({ block: 'start' });
    });
    for (const b of row?.querySelectorAll('button.kind-t') || []) b.dataset.ctl = 'bar-kind:' + b.dataset.kind;
    bar.replaceChildren(...[row, h('div', { class: 'dlv-stb' }, mkStamp())].filter(Boolean));
    bar.hidden = false; bar.removeAttribute('inert'); showPressed(bar);
  }
  let tries = 0;
  setTimeout(function watch() {
    if (!top.isConnected) { if (++tries < 60) setTimeout(watch, 50); return; }
    showPressed(top);
    if (typeof IntersectionObserver !== 'function' || typeof getComputedStyle !== 'function') return;
    let root = view.parentElement; while (root && root !== document.body && !/(auto|scroll)/.test(getComputedStyle(root).overflowY)) root = root.parentElement;
    const io = new IntersectionObserver((es) => {
      if (!view.isConnected) return io.disconnect();
      const e = es[es.length - 1]; const edge = e.rootBounds ? e.rootBounds.top : 0;
      barOn(!e.isIntersecting && e.boundingClientRect.bottom <= edge + 1);
    }, { root: root && root !== document.body ? root : null, threshold: 0 });
    io.observe(top);
  }, 0);

  // ----- the Build chip (Coding): shut, the kind's own picks; open, only the picks the Store's writer suggests (build: true)
  const hasBuild = (c) => [...c.local, ...c.online].some(p => p.build === true);
  const shelf = (c) => !hasBuild(c) ? c : st.dlBuild
    ? { ...c, local: c.local.filter(p => p.build === true), online: c.online.filter(p => p.build === true) }
    : { ...c, local: c.local.filter(onFace), online: c.online.filter(p => !p.buildOnly) };
  function buildRow(c) {
    if (!hasBuild(c)) return null;
    const n = [...c.local, ...c.online].filter(p => p.build === true).length; const on = !!st.dlBuild;
    const said = `Build: the ${n} picks the Store suggests for writing a skill, an agent or a module`;
    const b = ui.btn([ui.icon(on ? 'check' : 'code'), h('span', { class: 'dlv-bt' }, 'Build')], { kind: 'ghost sm', 'data-apd': 'dl-build', 'data-ctl': 'build', 'aria-pressed': String(on), 'aria-label': said, title: said,
      onClick: () => { st.dlBuild = !st.dlBuild; fill(); list.querySelector('[data-apd=dl-build]')?.focus({ preventScroll: true }); } });
    return h('div', { class: 'dlv-h' }, b);
  }

  function fill() {
    const c0 = d.categories.find(x => x.id === st.cat) || cat;
    const c = shelf(c0);
    const parts = drawKind(c);
    mkStamp = parts.mkStamp;
    // only the stamp and the list are swapped: the grid stays, so a kind pressed by keyboard keeps the focus
    stampBox.replaceChildren(...[mkStamp()].filter(Boolean));
    if (!bar.hidden) bar.querySelector('.dlv-stb')?.replaceChildren(...[mkStamp()].filter(Boolean));
    list.replaceChildren(...[buildRow(c0), ...parts.body].filter(Boolean));
  }

  // ----- one kind
  function drawKind(c) {
    const timed = c.timed !== false;
    const ollamaOk = !!d.ollama?.ok; const online = d.online !== false;
    // the days the descriptions were read: every pick in the view, and the family's own day
    const daysAll = [...c.local, ...c.online].map(p => p.checked).concat(c.online.map(p => d.plans?.[p.provider]?.[p.plan || (p.free ? 'free' : 'paid')]?.read)).filter(Boolean).sort();
    const showsMinutes = timed && c.local.some(p => ['fits', 'slow'].includes(fitState(p)) && p.waitS) || c.local.some(p => famOf(p)?.picks.some(x => x.fits && x.waitSeconds));
    // the room, measured, once per view in the stamp (SIGNALS 2), with the scan's first sentence and its "rule of thumb" behind
    // the "i" (the whole paragraph is on the Local tab)
    const hwSaid = (() => { const ss = String(d.hardware?.line || '').split(/(?<=\.)\s+(?=[A-Z])/).filter(Boolean); if (!ss.length) return null;
      const thumb = ss.slice(1).find(x => /rule of thumb/i.test(x)); return [ss[0], thumb].filter(Boolean).join(' '); })();
    const mkHw = () => room != null || hwSaid ? h('span', { class: 'dlv-hw', 'data-apd': 'dl-hw', role: 'group', 'aria-label': 'This PC' },
      room != null ? ui.num(n(room), { icon: 'chip', unit: 'GB room', label: `This PC has about ${n(room)} GB of room for a model, measured` }) : null,
      hwSaid ? ui.hint(hwSaid, { title: 'This PC' }) : null) : null;
    // the stamp is drawn where the grid is and again in the bar while the grid is out of sight (never both in sight)
    const mkStamp = () => {
      const kindHint = h('span', { class: 'dlv-ki', 'data-apd': 'dl-what' }, ui.hint(`${c.say || ''}${c.note ? ' ' + c.note : ''} Every download asks you first and stops with Panic. Each pick's "i" shows its maker's own words and where they were read.`.trim(), { title: c.name }));
      const s = ui.stamp({ read: daysAll.length ? [daysAll[0], daysAll[daysAll.length - 1]] : null, estimates: !!showsMinutes, marks: [ui.mark('asks', 'Downloads ask first')], room: mkHw() });
      // the kind's "i" right after the stamp's words it explains; the room keeps its own "i" at the end
      const t = s?.querySelector('.stamp-t'); if (t) t.append(kindHint); else s?.querySelector('.stamp-in')?.append(kindHint); return s;
    };

    // ----- On this PC
    const face = c.local.filter(p => p.family ? (famOf(p) ? famOf(p).picks.some(x => x.fits) : true) : p.fits !== false);
    const big = c.local.filter(p => !face.includes(p));
    const cards = face.map(p => localCard(p, c));
    // a chip every face card carries is said once, in the head
    const common = cards.length >= 2 ? [...cards[0].keys].filter(k => cards.every(x => x.keys.has(k))) : [];
    for (const x of cards) for (const k of common) x.chips.get(k)?.remove();
    const commonEls = common.map(k => cards[0].chipOf(k)());
    const needOllama = c.local.some(p => p.canDownload && !p.installed) && !ollamaOk;
    const noOllama = h('span', { class: 'dlv-oll', 'data-apd': 'dl-no-ollama' },
      needOllama ? ui.covered('program', 'Ollama off') : null,
      ui.hint('Ollama is not needed for a pick marked for the built-in engine: it runs in the desk\'s own engine (llama.cpp). Ollama is a free extra program for the other picks; start it and their Get buttons work.', { title: 'Ollama' }));
    const localHead = h('div', { class: 'dlv-h' }, h('span', { class: 'dlv-hl' }, 'On this PC'), ...commonEls, h('span', { class: 'grow' }), noOllama);
    // in the unit the cards show: a family's sizes are bytes, shown 1024-based (sizeText); a pick's gb is as its maker lists it
    const bigRange = () => { const g = big.flatMap(p => p.family ? (famOf(p)?.picks || []).map(x => Number((x.size / 1024 ** 3).toFixed(1))) : [p.gb]).filter(v => v != null && Number.isFinite(v)); if (!g.length) return null;
      const lo = Math.floor(Math.min(...g)), hi = Math.ceil(Math.max(...g)); return lo === hi ? `${lo} GB` : `${lo}–${hi} GB`; };
    st.dlFold ||= {};
    const fold = big.length ? ui.fold({ label: `${big.length} too big`, range: bigRange(), open: !!st.dlFold[c.id], onToggle: (o) => { st.dlFold[c.id] = o; },
      children: () => big.map(p => localCard(p, c).el) }) : null;
    if (fold) { fold.classList.add('dlv-fold'); fold.querySelector('.fold-r')?.setAttribute('data-ctl', 'fold'); }
    const localSec = h('section', { class: 'dlv-sec', 'data-apd': 'dl-local', 'aria-label': 'On this PC' }, localHead,
      c.id === 'ocr' && d.ocr?.door ? ocrChoice() : null,
      ...(cards.length ? cards.map(x => x.el) : (big.length ? [] : [ui.empty(c.noneLocal || 'Nothing listed for this PC.', 'chip')])), fold);

    // ----- Online: grouped by provider and plan; what a plan says (limit, privacy, key) is said once in its group's head
    const plansKnown = !!d.plans;
    const groupsOn = [];
    for (const p of c.online) {
      const planId = p.plan || (p.free ? 'free' : 'paid'); const key = `${p.provider}:${planId}`;
      let g = groupsOn.find(x => x.key === key); if (!g) groupsOn.push(g = { key, provider: p.provider, name: p.providerName || p.provider, planId, plan: d.plans?.[p.provider]?.[planId] || null, picks: [] });
      g.picks.push(p);
    }
    const anyTokens = c.online.some(p => p.price && (p.price.inMinor != null || p.price.outMinor != null));
    const keyDrawn = new Set();   // one key part per provider in a view: a later group of the same provider draws none
    const onGroups = groupsOn.map(g => onlineGroup(g, plansKnown, keyDrawn));
    // "per million" is said once here; a converted price says its own "about" (kit.cost), on its face and in its name
    const onSub = anyTokens ? '· price per million' : '';
    const onHint = ui.hint('Each needs that service\'s key, added under Providers and keys. Paid ones stay inside your spend limits.', { title: 'Online' });
    const onlineSec = h('section', { class: 'dlv-sec', 'data-apd': 'dl-online', 'aria-label': 'Online' },
      h('div', { class: 'dlv-h' }, h('span', { class: 'dlv-hl' }, 'Online'), onSub ? h('span', { class: 'dlv-hs' }, onSub) : null, onHint, h('span', { class: 'grow' })),
      online ? null : h('p', { class: 'dlv-off' }, ui.stateSign('Off', { title: 'The desk is offline, so online models are not used now' }), 'Offline: not used now'),
      ...(onGroups.length ? onGroups : [c.noneOnline ? h('div', { class: 'dlv-none' }, ui.untried('No price found', { label: c.noneOnline })) : ui.empty('Nothing listed online.', 'globe')]));
    return { mkStamp, body: [localSec, onlineSec] };
  }

  // ----- the parts of a local card
  function sizeNum(gb) {
    if (gb == null) return null;
    const [v, u, w] = gb < 1 ? [String(Math.round(gb * 1000)), 'MB', 'megabytes'] : [String(gb), 'GB', 'gigabytes'];
    return ui.num(v, { icon: 'download', unit: u, label: `Download about ${v} ${w}` });
  }
  const chipFor = (id) => ui.pickChip(id);
  const flagMarks = (p) => (p.flags || []).filter(f => f !== 'licence-not-read' && f !== 'not-used-yet').map(id => [id, () => chipFor(id)]);
  /** The exception chips of a pick: its marks (licence ones first), its use when that is not the default. A licence the desk has not read gets no chip: the sheet's Licence row says it. */
  function chipsOf(p) {
    const flags = (p.flags || []).filter(f => f !== 'licence-not-read' && f !== 'not-used-yet');
    if (p.commercial === false && !flags.some(f => LICENCE_CHIPS.has(f))) flags.push('personal-use-only');
    const ids = flags.sort((a, b) => Number(LICENCE_CHIPS.has(b)) - Number(LICENCE_CHIPS.has(a)));
    const out = ids.map(id => [id, () => chipFor(id)]);
    if (p.use === 'link-only' && !ids.includes('not-run-here')) out.push(['not-run-here', () => chipFor('not-run-here')]);
    if (p.use === 'after-build') out.push(['after-build', () => named(ui.chip('After an update', { kind: 'idle' }), USE_WORDS['after-build'])]);
    return out.concat(noteMarks(p));
  }
  /** Honesty marks (REWRITE pair 2) drawn only where the pick's own note says them, word for word below. */
  function noteMarks(p) {
    const said = `${shownNote(p.note) || ''} ${p.said || ''}`;
    return NOTE_MARKS.filter(([re]) => re.test(said)).map(([, id, face, label, dashed]) => [id, () => {
      const el = dashed ? ui.untried(face, { label }) : named(ui.chip(face, { kind: 'idle' }), label); el.dataset.chip = id; return el; }]);
  }
  const jobOf = (p) => p.tag ? Object.values(ctx.st.jobs || {}).filter(j => j.kind === 'models.pull' && j.input?.model === p.tag).pop() || null : null;
  const inEngineOf = (id) => !!(id && st.eng?.model?.here && st.eng.model.id === id);
  function getBtn(p, { engine }) {
    const name = p.name || p.tag || p.file || p.repo;
    if (engine) {
      return ui.btn([ui.icon('download'), h('span', { class: 'dlv-bt' }, 'Get')], { kind: 'ghost sm', 'data-apd': 'dl-engine', 'data-ctl': `engine:${name}`, disabled: !d.online, 'aria-label': `Get ${name} for the built-in engine`,
        title: d.online ? 'Download for the built-in engine; it asks you first' : 'The desk is offline', onClick: () => getForEngine(p) });
    }
    return ui.btn([ui.icon('download'), h('span', { class: 'dlv-bt' }, 'Get')], { kind: 'ghost sm', 'data-apd': 'dl-get', 'data-ctl': `get:${name}`, disabled: !d.ollama?.ok || !d.online, 'aria-label': `Get ${name} with Ollama`,
      title: !d.online ? 'The desk is offline' : d.ollama?.ok ? 'Download with Ollama; it asks you first' : 'Start Ollama first', onClick: () => getModel(p.tag) });
  }
  /** The "i" of a card, with a steady key so a redraw gives the keyboard back to it. */
  const iBtn = (name, build) => { const b = ui.sheetButton(name, build); if (!b) return b; b.setAttribute('data-ctl', `i:${name}`); b.addEventListener('click', () => dock(b)); return b; };
  /** Every card here is full width, so the shared "beside its card" has no room: on a window wider than 720 the open sheet is
   *  docked at the right of the view, which leaves it a gutter, so the card stays in sight to its left. Its pointer is set
   *  level with the "i" when that is beside the sheet, else hidden. Focus, Escape and a press outside are the shared ones. */
  function dock(b) {
    if (b.getAttribute('aria-expanded') !== 'true' || (window.innerWidth || 1024) <= 720) return;
    const box = document.getElementById(b.getAttribute('aria-controls')); if (!box) return;
    view.classList.add('dlv-docked'); box.classList.add('dlv-dock');
    if (!b.__dockWatch && typeof MutationObserver === 'function') {
      b.__dockWatch = new MutationObserver(() => { if (b.getAttribute('aria-expanded') !== 'true' && !view.querySelector('.sheet-i[aria-expanded="true"]')) view.classList.remove('dlv-docked'); });
      b.__dockWatch.observe(b, { attributes: true, attributeFilter: ['aria-expanded'] });
    }
    try {
      b.closest('[data-face]')?.scrollIntoView?.({ block: 'nearest' });
      const vh = window.innerHeight || 768; const vr = view.getBoundingClientRect();
      let root = view.parentElement; while (root && root !== document.body && !/(auto|scroll)/.test(getComputedStyle(root).overflowY)) root = root.parentElement;
      const rt = root && root !== document.body ? root.getBoundingClientRect().top : 0;
      const w = box.offsetWidth || 380; const left = Math.round(vr.right - w); const top = Math.round(Math.max(12, rt + 8, vr.top));
      Object.assign(box.style, { left: left + 'px', top: top + 'px', maxHeight: Math.floor(vh - 12 - top) + 'px' });
      const ptr = document.querySelector('.dsheet-ptr'); if (!ptr) return;
      const ib = b.getBoundingClientRect(); const py = ib.top + ib.height / 2 - 7; const bh = Math.min(box.offsetHeight || 0, vh - 12 - top);
      if (py < top + 14 || py > top + bh - 28) { ptr.hidden = true; return; }
      ptr.className = 'dsheet-ptr l'; Object.assign(ptr.style, { top: Math.round(py) + 'px', left: (left - 6) + 'px' });
    } catch {}
  }
  const openLink = (p, words, label) => h('a', { class: 'btn ghost sm dlv-open', 'data-ctl': `open:${p.source}`, href: p.source, target: '_blank', rel: 'noopener noreferrer', 'aria-label': label, title: label }, ui.icon('open'), h('span', { class: 'dlv-bt' }, words));
  /** What the card does, and what it says it is doing: one action, or the state where the action was. */
  function actionOf(p) {
    const job = jobOf(p); const live = job && ['running', 'waiting'].includes(job.status);
    if (p.installed) return [ui.covered('here')];
    if (inEngineOf(p.engineId)) return [ui.covered('here', 'In the engine')];
    if (live) return [job.status === 'waiting' ? ui.stateSign('Waiting', { title: 'Waiting for your yes on its approval card' })
      : h('span', { class: 'dlv-prog' }, ui.chip(`Downloading ${ui.fmt.pct(job.progress)}`, { kind: 'info', icon: 'download' }), ui.meter(job.progress || 0, { live: true }))];
    const before = job?.status === 'failed' ? ui.stateSign('Failed', { title: `The download failed${job.error ? ': ' + job.error : ''}` })
      : job?.status === 'stopped' ? named(ui.chip('Stopped', { kind: 'idle', icon: 'minus' }), 'The download was stopped') : null;
    if (p.byHand) return [ui.covered('by-hand'), openLink(p, 'Open steps', `Open the steps for ${p.name || p.file}: its page`)];
    if (p.canEngine) return [before, getBtn(p, { engine: true })];
    if (p.canDownload) return [before, getBtn(p, { engine: false })];
    if (p.use === 'link-only' && p.fits !== false) return [openLink(p, 'Open page', `Open the page of ${p.name || p.tag || p.repo}`)];
    return [before];
  }
  function localCard(p, c) {
    if (p.family) return familyCard(p, c);
    const name = p.name || p.tag || p.file || p.repo;
    const timed = c.timed !== false;
    const fit = ui.fit({ state: fitState(p), needGb: p.needGb, roomGb: p.needGb ? room : undefined, fastGb, seconds: p.waitS, timed });
    const list = chipsOf(p); const chips = new Map(); const keys = new Set(list.map(x => x[0]));
    const chipEls = list.map(([k, make]) => { const el = make(); chips.set(k, el); return el; });
    const sheet = () => localSheet(p, c, name);
    const el = h('div', { class: 'dlv-c', 'data-apd': 'dl-row', 'data-face': '', 'data-pick': name },
      h('div', { class: 'dlv-r1' }, h('span', { class: 'dlv-nm', title: p.file ? `File: ${p.file}` : null }, name), iBtn(name, sheet), h('span', { class: 'grow' }), h('span', { class: 'dlv-act' }, ...actionOf(p))),
      h('div', { class: 'dlv-r2' }, sizeNum(p.gb), fit, ...chipEls));
    return { el, keys, chips, chipOf: (k) => list.find(x => x[0] === k)[1] };
  }
  function licenceLine(p) {
    return h('span', { 'data-apd': 'dl-licence' }, p.licence ? `${p.licence}${p.commercial === false ? ' · personal use only, per its maker' : ''}` : 'See its page');
  }
  const minutesText = (state, s) => { const m = ui.fitMinutes ? ui.fitMinutes(state, s) : null; return m ? `About ${m} minute${m === 1 ? '' : 's'}, the desk's estimate` : null; };
  const triedFact = (p) => p.tried ? `${dayLong(p.tried.on)}: ${p.tried.how}` : null;
  function localSheet(p, c, name) {
    const how = p.byHand ? 'by hand' : p.kind === 'ollama' ? 'through Ollama' : p.engineId ? 'for the built-in engine' : p.repo ? `from ${p.repo}` : null;
    const size = p.gb == null ? 'not listed' : p.gb < 1 ? `about ${Math.round(p.gb * 1000)} MB` : `about ${p.gb} GB`;
    const st0 = fitState(p);
    const facts = [
      // a pick the server gives no fit because it runs on macOS only (and this is not macOS) says why, from its own mark
      ['Fit', st0 ? ui.fit({ state: st0, needGb: p.needGb, roomGb: p.needGb ? room : undefined, fastGb, seconds: p.waitS, timed: c.timed !== false })
        : (p.flags || []).includes('macos-only') && !p.canDownload ? 'Runs on macOS only' : 'Not known'],
      ['Download', [size, how].filter(Boolean).join(', ') + (p.file ? ` (${p.file})` : '')],
      ['Room here', room != null ? (p.needGb ? `Needs ${n(p.needGb)} of ${n(room)} GB` : `${n(room)} GB for a model`) : null],
      ['Per answer', c.timed !== false && st0 && st0 !== 'big' ? minutesText(st0, p.waitS) : null],
      ['Licence', licenceLine(p)],
      ['Marks', chipsOf(p).map(([k, make]) => { const el = make(); return h('div', null, el, ' ', el.getAttribute('aria-label') || ''); })],
      ['Use', USE_WORDS[p.use] || p.use],
      ['Released', p.released ? dayLong(p.released) : null],
      ['Tried here', triedFact(p)],
      ['Before it starts', !p.byHand && (p.canDownload || p.canEngine) ? ui.mark('asks', 'Asks you first') : null],
    ];
    const why = [shownNote(p.note) ? h('span', null, shownNote(p.note)) : null, c.timed !== false && p.waitLine ? h('span', { 'data-apd': 'dl-wait' }, p.waitLine) : null].filter(Boolean);
    const acts = [];
    if (!p.byHand && !p.installed && !inEngineOf(p.engineId)) { if (p.canEngine) acts.push(getBtn(p, { engine: true })); if (p.canDownload) acts.push(getBtn(p, { engine: false })); }
    if (p.byHand || (p.use === 'link-only' && !acts.length)) acts.push(openLink(p, p.byHand ? 'Open steps' : 'Open page', `Open the page of ${name}`));
    return ui.sheet({ icon: c.icon, name, facts, said: p.said ? { text: p.said, who: p.maker ? `${p.maker}, its maker` : null } : null,
      source: { url: p.source, read: p.checked }, why: why.length ? why.flatMap((x, i) => i ? [' ', x] : [x]) : null, action: acts.length ? h('span', { class: 'dlv-sa' }, ...acts) : null });
  }

  // ----- one model in several sizes: one card, its sizes as a short choice, the fit of the chosen size
  function familyCard(p, c) {
    const f = famOf(p); const name = f?.name || p.repo;
    if (!f) {
      const el = h('div', { class: 'dlv-c', 'data-apd': 'dl-family', 'data-face': '' },
        h('div', { class: 'dlv-r1' }, h('span', { class: 'dlv-nm' }, name), iBtn(name, () => familySheet(p, c, null, name))),
        h('div', { class: 'dlv-r2' }, ui.untried('Not checked', { label: 'What fits this PC was not checked: the built-in engine did not answer' })));
      return { el, keys: new Set(), chips: new Map(), chipOf: () => null };
    }
    st.famSel ||= {};
    const pickOf = () => f.picks.find(x => x.id === st.famSel[f.id]) || f.picks.find(x => x.id === f.suggested) || f.picks[0];
    const sel = h('select', { class: 'dlv-sz', 'data-ctl': `size:${f.id}`, 'aria-label': `Size of ${name}`, title: `${f.picks.length} sizes of ${name}` },
      ...f.picks.map(x => h('option', { value: x.id, selected: x.id === pickOf()?.id }, `${x.sizeText} · ${x.label}`)));
    const live = h('span', { class: 'dlv-fl' }); const act = h('span', { class: 'dlv-act' });
    const draw = () => {
      const x = pickOf(); if (!x) return;
      const s = x.fits ? (x.usable === false ? 'slow' : 'fits') : 'big';
      live.replaceChildren(ui.fit({ state: s, needGb: x.needsGb, roomGb: st.dlPlan?.hardware?.budgetGb, seconds: x.waitSeconds, timed: c.timed !== false }) || '');
      act.replaceChildren(...(x.here ? [ui.covered('here', 'In the engine')] : x.fits ? [ui.btn([ui.icon('download'), h('span', { class: 'dlv-bt' }, 'Get')], { kind: 'ghost sm', 'data-apd': 'dl-engine', 'data-ctl': `engine:${f.id}`, disabled: !d.online,
        'aria-label': `Get ${name}, ${x.label.toLowerCase()}, for the built-in engine`, title: d.online ? 'Download for the built-in engine; it asks you first' : 'The desk is offline',
        onClick: () => getForEngine({ engineId: x.id, file: `${f.name}, ${x.label.toLowerCase()}` }) })] : []));
    };
    sel.addEventListener('change', () => { st.famSel[f.id] = sel.value; draw(); });
    draw();
    const el = h('div', { class: 'dlv-c dlv-fam', 'data-apd': 'dl-family', 'data-face': '' },
      h('div', { class: 'dlv-r1' }, h('span', { class: 'dlv-nm' }, name), iBtn(name, () => familySheet(p, c, f, name)), h('span', { class: 'grow' }), act),
      h('div', { class: 'dlv-r2' }, sel, live));
    return { el, keys: new Set(), chips: new Map(), chipOf: () => () => null };
  }
  function familySheet(p, c, f, name) {
    const pickRow = (x) => h('div', { 'data-apd': 'fam-pick', 'data-suggested': String(!!x.suggested), style: { padding: '6px 0' } },
      h('div', null, h('span', { 'data-apd': 'fam-label' }, x.label), ' ', h('span', { 'data-apd': 'fam-short', title: 'The file\'s own name on its publisher\'s page' }, x.short),
        x.suggested ? [' ', h('span', { 'data-apd': 'fam-suggested' }, ui.chip('Suggested for this PC', { kind: 'live', icon: 'check' }))] : null),
      h('div', null, [x.downloadText, x.fits ? 'fits this PC' : 'Too big for this PC'].join(' · ')),
      h('div', null, x.memoryText), x.diskText ? h('div', null, x.diskText) : null,
      !x.fits && x.notFit ? h('div', null, x.notFit) : null, x.fits && x.wait ? h('div', { 'data-apd': 'dl-wait' }, x.wait) : null,
      x.speedSaid ? h('div', null, x.speedSaid) : null, x.said ? h('div', null, x.said) : null);
    const facts = [
      ['Sizes', f ? h('div', null, ...f.picks.map(pickRow)) : null],
      ['Licence', licenceLine(p)],
      ['Tried here', triedFact(p)],
      ['Before it starts', f && f.picks.some(x => x.fits && !x.here) ? ui.mark('asks', 'Asks you first') : null],
    ];
    const why = [f ? h('span', { 'data-apd': 'fam-trade' }, f.trade) : null, f ? h('span', { 'data-apd': 'fam-notrun' }, f.notRun) : h('span', null, 'What fits this PC was not checked: the built-in engine did not answer.'), shownNote(p.note) ? h('span', null, shownNote(p.note)) : null].filter(Boolean);
    return ui.sheet({ icon: c.icon, name, facts, said: p.said ? { text: p.said, who: p.maker ? `${p.maker}, its maker` : null } : null, source: { url: p.source, read: p.checked }, why: why.flatMap((x, i) => i ? [' ', x] : [x]) });
  }

  // ----- online: the cost sign, the limit, the privacy mark from the provider's plan
  /** The units a priced use is listed in (priceUsd "per"); what follows the unit ("(1K size)") stays beside it. */
  const UNITS = ['hour of audio', 'minute of audio', 'second of video', '1,000 characters', 'picture'];
  function costOf(p) {
    const pr = p.price; const usd = d.currency === 'USD' && p.priceUsd ? p.priceUsd : null;
    // in US dollars the list price itself (exact to the cent it is written in); in any other currency converted, so "about"
    const amt = (k, uk) => usd && usd[uk] != null ? Number(usd[uk]) * 100 : pr?.[k];
    const money = { currency: d.currency, converted };
    if (!pr) return p.free ? ui.cost({ free: true }) : null;
    if (pr.eachMinor != null) {
      const per = String(pr.per || ''); const unit = UNITS.find(u => per.startsWith(u));
      if (!unit) return null;   // a unit the desk has no words for: no price is drawn rather than a wrong one
      const qualifier = per.slice(unit.length).trim() || undefined; const v = amt('eachMinor', 'each');
      return p.free ? ui.cost({ free: true, thenAmt: v, unit, qualifier, ...money }) : ui.cost({ amt: v, unit, qualifier, ...money });
    }
    if (p.free) return ui.cost({ free: true });
    return ui.cost({ inAmt: amt('inMinor', 'in'), outAmt: amt('outMinor', 'out'), ...money });
  }
  const n = (v) => Number(v).toLocaleString(settings.locale || undefined);
  function limitChip(l, read) {
    if (!l) return null;
    const said = [l.perMin != null ? `${n(l.perMin)} requests a minute` : null, l.perDay != null ? `${n(l.perDay)} a day` : null,
      l.perDayAfter ? `${n(l.perDayAfter.n)} a day after ${l.perDayAfter.when}` : null, l.perMonth != null ? `${n(l.perMonth)} a month` : null].filter(Boolean).join(', ');
    const face = l.perDay != null ? [n(l.perDay), 'asks/day'] : l.perMonth != null ? [n(l.perMonth), 'asks/month'] : l.perMin != null ? [n(l.perMin), 'asks/min'] : null;
    return face ? ui.num(face[0], { unit: face[1], label: `Stated limit: ${said}${read ? ', read ' + day(read) : ''}` }) : null;
  }
  /** One privacy mark from the plan's keeps and trains: only what the provider's own statement says. The desk holds a plan
   *  for every provider it lists; a plan with no statement (or a service with none) is "No statement · treat as kept".
   *  Only called when the server sent the plans: without them the page cannot know, and draws no privacy mark at all. */
  function privacyOf(plan, planId) {
    if (!plan) return ui.mark('leaves', 'No statement · treat as kept');
    const { keeps, trains, logsDays } = plan;
    if (trains === 'yes') return ui.mark('leaves', planId === 'free' ? 'Trains on free use' : 'Trains on what you send');
    if (keeps === 'yes' || keeps === 'may') {
      const text = logsDays ? `Logs up to ${logsDays} days` : keeps === 'yes' ? 'Keeps prompts · No customer data' : 'May keep prompts · No customer data';
      const el = ui.mark('leaves', text); if (el && trains == null) el.title = `${text} · training not stated`; return el;
    }
    if (trains === 'may') return ui.mark('leaves', 'May train on prompts');
    if (keeps === 'no' && trains === 'no') return ui.mark('safe', 'Not kept, not trained on');
    return ui.mark('leaves', 'No statement · treat as kept');
  }
  /** A paid group while "Paid model calls" is off: a reassurance, green with the shield as on the Providers tab; tied to the
   *  model, not the key (the same key may still call a provider's free models). */
  const heldSign = (name) => { const el = ui.safety('Paid calls off', 'live', 'shield'); return named(el, `Paid model calls are off: no paid model of ${name} is called`); };
  /** Settings › Payments, with the focus on its switch once that page has drawn it (the page says who switches it). */
  function openPayments() {
    location.hash = '#/settings/payments';
    let n = 0; const look = () => { const sw = document.querySelector('[data-apd=paid-switch]'); if (sw) { sw.scrollIntoView?.({ block: 'center' }); sw.focus?.({ preventScroll: true }); } else if (++n < 40) setTimeout(look, 50); };
    setTimeout(look, 0);
  }
  const TERMS = ['testingOnly', 'noPersonalText', 'where', 'someModelsPaid', 'oneAtATime'];
  /** Whether a plan is offered in the owner's country: only what the server worked out ("offered"); the page works out no
   *  region itself. true: offered; false: not offered here; null: not known (no plans sent, or a plan without the answer). */
  function offeredOf(g, plansKnown) {
    if (!plansKnown) return null;
    if (!g.plan) return true;   // the desk holds no plan for it, so nothing says it is withheld anywhere
    return typeof g.plan.offered === 'boolean' ? g.plan.offered : null;
  }
  function onlineGroup(g, plansKnown, keyDrawn = new Set()) {
    const prov = (st.data?.providers || []).find(x => x.id === g.provider) || null;
    const offered = offeredOf(g, plansKnown);
    // the plan's own terms that are safety, cost or where-it-goes lines: kept word for word, in sight
    const terms = g.plan && (TERMS.some(k => g.plan[k]) || g.plan.business === false) ? (g.plan.said || []).map(s => ui.safety(s, 'slow', 'eye')) : [];
    // a paid plan of a model provider while "Paid model calls" is off: no key of it is called, whatever key is saved; the
    // press goes where the switch is (Settings › Payments), not to a key
    const held = !!prov && g.planId === 'paid' && !paidOn;
    // the switch is the Admin's: another person is told who switches it (the Payments page says the same)
    const notAdmin = !!(ui.state?.multi && ui.state?.me && !ui.state.me.keeper);
    const keyOnce = !keyDrawn.has(g.provider);
    const keyPart = !prov ? ui.mark('leaves', `Sent to ${g.name} · your key`)
      // a provider the one switch holds (paid: 'switch'): the press opens that switch, under Providers and keys, where it is
      // always drawn; any other: Settings › Payments
      : held && prov.paid === 'switch' && ctx.onPaid ? ui.btn([ui.icon('settings'), h('span', { class: 'dlv-bt' }, 'Open switch')], { kind: 'ghost sm', 'data-ctl': `pay:${g.key}`,
        'aria-label': 'Open the Paid model calls switch, under Providers and keys',
        title: notAdmin ? 'Ask the Admin of this PC to switch on Paid model calls; the switch is under Providers and keys' : 'Paid model calls are switched on or off under Providers and keys', onClick: () => ctx.onPaid(g.provider) })
      : held ? ui.btn([ui.icon('settings'), h('span', { class: 'dlv-bt' }, 'Open Payments')], { kind: 'ghost sm', 'data-ctl': `pay:${g.key}`, 'aria-label': 'Open Payments in Settings',
        title: notAdmin ? 'Ask the Admin of this PC to switch on Paid model calls, in Settings › Payments' : 'Paid model calls are switched on or off in Settings › Payments', onClick: openPayments })
      : offered === false ? ui.stateSign('Not offered here', { title: g.plan?.notOfferedSaid || 'This plan is not offered in your country' })
      : !keyOnce ? null
      : prov.keys?.length ? named(ui.chip('Key saved', { kind: 'idle', icon: 'key' }), `A key for ${g.name} is saved`)
      : offered === true ? ui.btn([ui.icon('key'), h('span', { class: 'dlv-bt' }, 'Add key')], { kind: 'ghost sm', 'data-ctl': `key:${g.key}`, title: `Add a key for ${g.name}, under Providers and keys`, 'aria-label': `Add key for ${g.name}`, onClick: () => ctx.onKey(g.provider) })
      : null;
    if (keyPart && prov && !held && offered !== false) keyDrawn.add(g.provider);
    // the limit and the cost: on the head when every card has the same, else on each card
    // each pick's stated limits as the server worked them out (only the models a plan states them for); none made up here
    const lims = g.picks.map(p => plansKnown ? p.limits ?? null : null); const sameLim = lims.every(l => JSON.stringify(l) === JSON.stringify(lims[0]));
    const allFree = g.picks.every(p => p.free && !p.price);
    const paidNow = d.online !== false && g.picks.some(p => !p.free) && !held;
    // a sign-up provider (a key that may be on a free plan or billed): while paid calls are off a key not marked Free tier is
    // held, as the Providers tab says
    const signupHint = prov?.paid === 'account' && g.planId === 'free' && !paidOn ? ui.hint('Free with sign-up. A key not marked Free tier is called only while Paid model calls is on.', { title: g.name }) : null;
    // a mark every card of the group carries is said once, in its head
    const markLists = g.picks.map(p => flagMarks(p).concat(noteMarks(p)));
    const shared = markLists[0].map(([k]) => k).filter(k => g.picks.length > 1 && markLists.every(l => l.some(([x]) => x === k)));
    const head = h('div', { class: 'dlv-gh' }, h('span', { class: 'dlv-gn' }, g.name), signupHint,
      allFree ? ui.cost({ free: true }) : paidNow || held ? null : g.picks.some(p => !p.free) ? h('span', { class: 'dlv-gp' }, 'Paid') : null,
      paidNow ? ui.safety('Paid ones cost money per use', 'slow', 'coins') : held ? heldSign(g.name) : null,
      sameLim ? limitChip(lims[0], g.plan?.read) : null, plansKnown ? privacyOf(g.plan, g.planId) : null, ...terms,
      ...shared.map(k => markLists[0].find(([x]) => x === k)[1]()), h('span', { class: 'grow' }), keyPart);
    const cards = g.picks.map((p, i) => {
      const sheet = () => onlineSheet(p, g, offered, lims[i], plansKnown);
      return h('div', { class: 'dlv-c dlv-on' + (p.free ? '' : ' paid'), 'data-apd': 'dl-row', 'data-face': '', 'data-pick': p.model },
        h('div', { class: 'dlv-r1' }, h('span', { class: 'dlv-nm' }, p.model), iBtn(p.model, sheet)),
        h('div', { class: 'dlv-r2' }, allFree ? null : costOf(p), sameLim ? null : limitChip(lims[i], g.plan?.read), p.use === 'after-build' ? named(ui.chip('After an update', { kind: 'idle' }), USE_WORDS['after-build']) : null,
          ...markLists[i].filter(([k]) => !shared.includes(k)).map(([, make]) => make())));
    });
    return h('div', { class: 'dlv-g', 'data-provider': g.provider }, head, ...cards);
  }
  const wrapChip = (el) => { if (el) el.classList.add('dsheet-wrap'); return el; };
  function onlineSheet(p, g, offered, lim, plansKnown) {
    const pl = g.plan;
    const limitSaid = lim ? limitChip(lim)?.getAttribute('aria-label').replace(/^Stated limit: /, '') : null;
    const facts = [
      ['Provider', g.name],
      ['Plan', g.planId === 'free' ? 'Free plan' : converted ? 'Paid' : 'Paid, list price'],
      // the sheet is narrower than a card: a long price wraps inside its chip instead of running past the sheet's edge
      ['Price', wrapChip(costOf(p))],
      ['Limits', limitSaid ? [limitSaid, pl?.source ? ui.source({ url: pl.source, read: pl.read }) : pl?.read ? ` (read ${dayLong(pl.read)})` : null] : null],
      ['Privacy', plansKnown ? [privacyOf(pl, g.planId), pl?.logsDays ? ` Logs up to ${pl.logsDays} days.` : null,
        pl && pl.trains == null && (pl.keeps === 'yes' || pl.keeps === 'may') ? ' Training: no statement.' : null] : null],
      ['Offered', offered === false ? pl?.notOfferedSaid || 'Not offered in your country' : null],
      // the plan's own sentences; a free plan with none carries its provider's free-plan words, the ones it was read from
      ['Terms', pl?.said?.length ? pl.said.join(' ') : pl?.freeNote || null],
      ['Marks', flagMarks(p).concat(noteMarks(p)).map(([, make]) => { const el = make(); return h('div', null, el, ' ', el.getAttribute('aria-label') || ''); })],
      ['Use', USE_WORDS[p.use] || p.use],
      ['Tried here', triedFact(p)],
    ];
    return ui.sheet({ icon: 'globe', name: p.model, facts, said: p.said ? { text: p.said, who: p.maker ? `${p.maker}, its maker` : `${g.name}'s list` } : null,
      source: { url: p.source, read: p.checked }, why: shownNote(p.note) });
  }

  // ----- the presses: the same requests as before; the server's approval card asks first
  async function getModel(tag) {
    try { const j = await ui.api(API + 'ollama/pull', { body: { model: tag } }); st.jobs[j.id] = j; ui.toast(`Download of ${tag} is waiting for your approval.`); ctx.redraw(); }
    catch (e) { ui.toast(e.message, 'err'); }
  }
  /** The desk's own engine keeps one model: the one it has now is replaced once the new one is checked. Each download asks first. */
  async function getForEngine(p) {
    const had = st.eng?.model?.here && st.eng.model.id !== p.engineId ? st.eng.model.name : null;
    if (had && !await ui.confirm(`The built-in engine keeps one model. When this one is downloaded and checked, ${had} is removed to free its space.`, { title: 'Download for the built-in engine?', ok: 'Download' })) return;
    try { st.eng = await ui.api('local-engine/get', { body: { model: p.engineId } }); ui.toast(`${st.eng.stopped ? st.eng.stopped + ' ' : ''}Download of ${p.file || p.tag} for the built-in engine is waiting for your approval. You can keep working meanwhile.`, 'ok'); st.plan = null; }
    catch (e) { ui.toast(`Not started: ${e.message}`, 'err'); }
  }
  // Scans: which model on this PC reads them (saved through Settings)
  function ocrChoice() {
    const models = d.ollama?.models || [];
    const sel = h('select', { 'aria-label': 'Model on this PC that reads scans', 'data-apd': 'ocr-model', disabled: !d.ollama?.ok },
      h('option', { value: '', selected: !d.ocr?.model }, 'The desk chooses'),
      ...models.map(m => h('option', { value: m, selected: m === d.ocr?.model }, m)));
    sel.onchange = async () => {
      const v = sel.value;
      try { await ui.api('settings', { body: { 'ocr.model': v } }); d.ocr = st.dl.ocr = { ...d.ocr, model: v }; ui.toast(v ? `Saved. Scans are read by ${v} on this PC.` : 'Saved. The desk chooses the model that reads scans.', 'ok'); }
      catch (e) { sel.value = d.ocr?.model || ''; ui.toast(`Not saved: ${e.message}`, 'err'); }
    };
    const why = [d.ollama?.ok ? (models.length ? null : 'No Ollama model is installed yet; download one below.') : 'Start Ollama to choose a model.',
      'The desk chooses the first installed model that can read pictures.'].filter(Boolean).join(' ');
    return h('div', { class: 'dlv-ocr', 'data-apd': 'ocr-choice' },
      h('label', { class: 'dlv-ol' }, h('span', null, 'Reads scans'), sel), ui.hint(why, { title: 'Reads scans' }),
      ui.mark('asks', 'Online reading: chosen per file'));
  }

  fill();
  return [view];
}
