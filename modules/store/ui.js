// Settings › Modules: the Module Store. Replaces the shell's plain list (same section id).
// Built-in and custom modules, a filter, Add a module, Build your own module and Add a skill from a file (ui-add.js).
// The look is template t4 (the board) and lives in ui.css, every rule under .view.stg .mst: a card per module with its
// icon, its name, its switch (or the Core lock), at most one status chip and its Details (a round "i"). A status the group
// heading already says (Core) is not repeated on each card.
import { placeIcon, PLACE_ICONS } from '/ui/icons.js';
import { sectionIcon } from '/ui/pages/settings.js';
import { GROUPS, merge, FILTERS, passes, listed, groupOf } from './ui-catalog.js';
import { addModule, buildOwn, addSkill, removeModule, showResult } from './ui-add.js';
import { renderHub } from './ui-hub.js';
import { exportModule } from './ui-export.js';

const OFFICIAL_PAGES = { chat: 'Chat', research: 'Research', tasks: 'Tasks', sales: 'Sales', files: 'Files', agents: 'Agents', models: 'Models' };
/** What the module says of how far it works, in the State words every page uses (SIGNALS sign 1). */
const STATUS = { works: 'Ready' };
const CSS_ID = 'store-look-css';
/** The caution behind the "i" beside the trust line (one sentence; with the desk's own line, two). In full in the Add a module dialog. */
export const CAUTION = 'A check reads the files but cannot prove a module is harmless, so the Admin of this PC approves each one.';
/** The trust line in plain sight (at most 6 words). */
export const TRUST = 'Add only modules you trust';

/** The ONE status a card says, as [state word, its spoken name, what it needs]. What went wrong first, else what it
 *  waits for, else whether it is off, else Ready for a built-in module that says it works; otherwise no chip. */
function status(m, all) {
  const name = (id) => all.find((x) => x.id === id)?.name || id;
  const missing = (m.requires || []).filter((r) => !all.find((x) => x.id === r)?.on).map(name);
  const needs = missing.length ? 'needs ' + missing.join(', ') : '';
  if (m.error) return ['Failed', 'Failed to start', ''];
  if (m.restart) return ['Waiting', 'Waiting: restart the desk to run the new copy', 'restart'];
  const wait = missing.length ? missing.join(', ') : 'another module';
  if (m.wanted && !m.on) return ['Waiting', `Waiting for ${wait}`, needs || ''];
  if (!m.on && m.kind !== 'core') return ['Off', needs ? `Off: ${needs} switched on first` : null, needs];
  // "works" is what a module says of itself: the desk says Ready only for its own built-in modules; a custom module's
  // claim is drawn as not checked here (SIGNALS sign 9)
  if (m.custom && m.status === 'works') return [UNCHECKED, MAKER_SAYS, ''];
  return STATUS[m.status] === 'Ready' ? ['Ready', 'Ready: built in and switched on', ''] : [null, null, ''];
}
const UNCHECKED = 'Not checked'; const MAKER_SAYS = 'Its maker says it works; not checked here';
/** The state sign of a card or sheet: the State words, or the dashed not-checked sign for a custom module's own claim. */
const stateOf = (ui, st, title) => st === UNCHECKED ? ui.untried(UNCHECKED, { label: title || MAKER_SAYS }) : ui.stateSign(st, { title });
/** Built-in modules with no place of their own, by what they are (one icon, one meaning). */
const OWN_ICON = { browser: 'monitor', office: 'file', council: 'council', flows: 'calendar', memory: 'memory', safety: 'shield', backup: 'backup', search: 'search' };
/** The module's own place icon (its menu place, else its page, else its Settings section), else a neutral one. */
function iconOf(m) {
  const ids = [...(m.menu || []).map((it) => it.id), ...(m.pages || []), m.id];
  const id = ids.find((x) => PLACE_ICONS[x]);
  if (id) return placeIcon(id);
  if (OWN_ICON[m.id]) return OWN_ICON[m.id];
  // a module that adds only a Settings section: that section's icon
  const sec = (m.settings || []).map((s) => sectionIcon(s.id)).find((n) => n !== 'settings');
  return sec || 'grid';
}

const FROM = { file: 'Added from a file', folder: 'Added from a workspace folder', 'built here': 'Built here in the Store', 'built with a model': 'Built here, written with a model', 'by hand': 'Put in the modules folder by hand' };
/** The quiet tag beside a custom module's name: small, not bold. */
const customTag = (ui) => { const c = ui.chip('Custom', { kind: 'plain', icon: 'layers' }); c.setAttribute('data-custom-tag', ''); c.setAttribute('data-apd', 'custom-tag'); return c; };
/** The marks a card may carry, each with its colour and its one icon (SIGNALS signs 4 to 8): warm for what leaves the PC,
 *  waits for a yes or costs; red only for what cannot be undone; green only for a promise the desk keeps. */
const MARK = { leaves: ['slow', 'eye'], asks: ['slow', 'wait'], cost: ['slow', 'coins'], undo: ['stop', 'panic'], here: ['live', 'lock'], safe: ['live', 'shield'] };
const WARNS = ['leaves', 'asks', 'cost', 'undo'];

/** The mark on the card's face: what leaves the PC or waits for a yes (module.json sendsOut, SIGNALS 4.2). A custom
 *  module's own words are shown only when they warn: the desk cannot check a promise from someone else's code, and what
 *  the desk knows itself (the addresses it may reach) comes first. */
export function faceMark(m) {
  const hosts = m.custom ? (m.hosts || []) : [];
  if (hosts.length) return { kind: 'leaves', line: hosts.includes('*') ? 'Reaches any address you type' : hosts.length === 1 ? `Reaches ${hosts[0]}` : `Reaches ${hosts.length} outside addresses` };
  const s = m.sendsOut; if (!s?.line) return null;
  if (m.custom && !['leaves', 'asks'].includes(s.kind)) return null;
  return { kind: s.kind, line: s.line };
}
/** Every mark on the face, in order: the one above, then module.json sendsOut.also where one line cannot carry the truth
 *  (a wall the desk does not have, a cost, a second place it goes). A custom module's extra lines are shown only when they warn. */
export function faceMarks(m) {
  const first = faceMark(m);
  const also = (m.sendsOut?.also || []).filter((x) => x?.line && MARK[x.kind] && (!m.custom || WARNS.includes(x.kind)));
  return [first, ...also.map((x) => ({ kind: x.kind, line: x.line }))].filter(Boolean);
}
/** One mark as drawn on the face (kit.safety, the same pill kit.mark draws; this one also takes cost and the longer
 *  lines SIGNALS lists, which a cap must never cut). */
const drawMark = (ui, { kind, line }) => { const [c, i] = MARK[kind] || MARK.leaves; const el = ui.safety(line, c, i); el.dataset.mark = kind; return el; };


/** What the module adds, as small chips for the sheet: its pages, Settings sections, agent tabs and the number of tools. */
function addsOf(m, ui) {
  const out = []; const inMenu = new Set((m.menu || []).map((it) => it.id));
  for (const pg of m.pages || []) if (!inMenu.has(pg)) out.push(ui.chip(OFFICIAL_PAGES[pg] ? `${OFFICIAL_PAGES[pg]} page` : 'A page', { kind: 'idle', icon: 'grid' }));
  for (const it of m.menu || []) out.push(ui.chip(`${it.label} page`, { kind: 'idle', icon: 'grid' }));
  for (const s of m.settings || []) out.push(ui.chip(s.label, { kind: 'idle', icon: 'settings' }));
  for (const t of m.agentTabs || []) out.push(ui.chip(`Agent tab: ${t[0].toUpperCase() + t.slice(1)}`, { kind: 'idle', icon: 'agents' }));
  const n = (m.tools || []).length;
  if (n) out.push(ui.num(n, { icon: 'wrench', unit: n === 1 ? 'agent tool' : 'agent tools', label: `${n} tool${n === 1 ? '' : 's'} for agents` }));
  return out;
}

/** The detail sheet of one module, in the fixed order of SIGNALS: head, facts, the maker's words, why, action. */
function moduleSheet(m, all, ui, repaint, [st, stTitle], closeSheet) {
  const { h, btn, fmt } = ui;
  const name = (id) => all.find((x) => x.id === id)?.name || id;
  const adds = addsOf(m, ui);
  // what goes where: a plain list in the text colour, with the one eye on the row (the face already carries the marks)
  const out = m.sendsOut?.items?.length && (!m.custom || ['leaves', 'asks'].includes(m.sendsOut.kind)) ? h('div', { class: 'mst-out' }, ui.icon('eye'), h('ul', null, m.sendsOut.items.map((x) => h('li', null, x)))) : null;
  const hosts = m.custom ? (m.hosts || []) : [];
  const parts = (m.attribution || []).length;
  const rows = [
    ['Adds', adds.length ? adds : (m.installed ? 'Works in the background' : null)],
    ['Needs', (m.requires || []).length ? m.requires.map((r) => ui.chip(name(r), { kind: all.find((x) => x.id === r)?.on ? 'idle' : 'slow', icon: 'plug' })) : null],
    ['When on', m.installed && !m.on && m.kind !== 'core' && STATUS[m.status] && STATUS[m.status] !== st ? (m.custom && m.status === 'works' ? stateOf(ui, UNCHECKED) : ui.stateSign(STATUS[m.status])) : null],
    ['Sends out', out],
    ['Reaches', hosts.length ? (hosts.includes('*') ? 'Any address you type in' : hosts.join(', ')) : null],
    ['Findings', m.custom && m.added?.findings ? `${m.added.findings} finding${m.added.findings === 1 ? '' : 's'}, accepted by the Admin when it was added` : null],
    ['Changed', m.custom && m.added?.changed?.length ? `Changed since the Admin added it: ${m.added.changed.join(', ')}` : null],
    ['Added', m.custom ? h('span', { 'data-added': m.id }, [FROM[m.added?.from] || FROM['by hand'], m.added?.at ? fmt.when(m.added.at) : null, m.added?.label?.signed || (m.added?.signedBy ? `Signed by ${m.added.signedBy}.` : 'Not signed.')].filter(Boolean).join(' · ')) : null],
    ['Open source', parts ? h('a', { href: '#/settings/backup', class: 'mst-src', title: 'Licences and credits, under Settings, Backup' }, ui.icon('doc'), `${parts} open-source part${parts === 1 ? '' : 's'}`) : null],
  ];
  // the why: the desk's own description of a built-in module; a custom module's description is its maker's words, quoted
  const why = [m.custom ? null : m.description, m.error ? 'Why it did not start: ' + m.error : null, m.restart ? 'A new copy is in place: restart the desk to run it.' : null].filter(Boolean).join(' ');
  const remove = m.custom && !ui.storeState?.incognito ? btn([ui.icon('delete'), 'Remove'], { kind: 'ghost sm', 'data-remove': m.id, 'aria-label': `Remove ${m.name}`, title: `Remove ${m.name}`, onClick: () => { closeSheet?.(); removeModule(ui, m, repaint); } }) : null;
  const sec = !remove && m.on && (m.settings || [])[0] ? h('a', { class: 'btn ghost sm mst-go', href: '#/settings/' + m.settings[0].id }, ui.icon('open'), m.settings[0].label) : null;
  const exp = !ui.storeState?.incognito && ui.storeState?.mainSpace !== false ? btn([ui.icon('download'), 'Export'], { kind: 'ghost sm', 'data-export': m.id, 'aria-label': `Export ${m.name}`, title: `Export ${m.name}`, onClick: () => { closeSheet?.(); exportModule(ui, m); } }) : null;
  const el = ui.sheet({ icon: iconOf(m), name: m.name, state: st === UNCHECKED ? null : st, facts: rows, said: m.custom && m.description ? { text: m.description, who: 'Its maker' } : null, why: why || null, action: remove || (exp && sec) ? h('div', { class: 'row', style: { gap: '6px' } }, exp, remove || sec) : exp || sec });
  const c = el.querySelector('.dsheet-h [data-state]');
  if (c && stTitle) { c.setAttribute('title', stTitle); c.setAttribute('role', 'img'); c.setAttribute('aria-label', stTitle); }
  if (st === UNCHECKED) el.querySelector('.dsheet-h h3')?.after(stateOf(ui, st, stTitle));
  return el;
}

/** One card, by the owner's rule: icon, name, one line of at most 10 words, one status, the switch or Core, and its
 *  sends-out mark; everything longer is in the sheet behind its "i". */
function moduleCard(m, all, ui, repaint) {
  const { h, toast, api } = ui;
  const [st, stTitle, need] = status(m, all);
  const live = listed(m);
  const onToggle = live && m.kind !== 'core' ? async (on) => {
    try { await api(`modules/${m.id}/${on ? 'on' : 'off'}`, { method: 'POST' }); }
    catch (e) { toast(e.message, 'err'); await ui.refresh(); repaint(); return false; }
    await ui.refresh(); toast(`${m.name} is ${on ? 'on' : 'off'}`, 'ok'); repaint();
  } : null;
  // the marks are drawn here, not by modCard: a card may carry more than one (a wall, a cost), and none is ever cut
  const card = ui.modCard({ icon: iconOf(m), name: m.name, short: m.short || null, status: st === UNCHECKED ? null : st, mark: null, locked: live && m.kind === 'core', on: !!m.on,
    onToggle, details: () => moduleSheet(m, all, ui, repaint, [st, stTitle], () => i?.close?.(true)), id: m.id });
  if (m.custom) card.querySelector('.ti')?.classList.replace('brand', 'info');
  const sw = card.querySelector('.mst-top>.sw'); sw?.setAttribute('data-module', m.id);
  const i = card.querySelector('.sheet-i'); i?.setAttribute('data-details', m.id);
  // the state chip carries what is missing, and its full meaning in its name
  const foot = card.querySelector('.sg-foot');
  if (st === UNCHECKED) foot?.prepend(stateOf(ui, st, stTitle));
  // one plain line under a module that did not start; its reason (the server's words) stays in the sheet
  if (m.error) foot?.before(h('p', { class: 'mst-why' }, 'Did not start · reason in its details'));
  foot?.append(...faceMarks(m).map((x) => drawMark(ui, x)));
  const chip = card.querySelector('.sg-foot>[data-state]');
  if (chip) { chip.classList.add('mst-st'); if (stTitle) { chip.setAttribute('title', stTitle); chip.setAttribute('role', 'img'); chip.setAttribute('aria-label', stTitle); } if (need) chip.append(h('span', { class: 'mst-need' }, ' · ' + need)); }
  // whether someone else's program is signed is a trust fact: an unsigned custom module says so on its face
  if (m.custom && !m.added?.signedBy) card.querySelector('.sg-foot')?.append(ui.safety('Not signed', 'slow', 'warning'));
  // what the Admin accepted, and what changed since, from the Store's own record (the module cannot rewrite it)
  const fnd = m.custom ? m.added?.findings || 0 : 0; const chg = m.custom ? m.added?.changed || [] : [];
  if (fnd) { const x = ui.safety(`Added with ${fnd} finding${fnd === 1 ? '' : 's'}`, 'slow', 'warning'); x.setAttribute('data-added-findings', ''); foot?.append(x); }
  if (chg.length) { const x = ui.safety(`Changed since the Admin added it: ${chg.length === 1 ? chg[0] : chg.length + ' files'}`, 'slow', 'warning'); x.setAttribute('data-changed', ''); foot?.append(x); }
  // whose it is, last and quiet: the top line keeps room for the "i" and the switch at every width
  if (m.custom) card.querySelector('.sg-foot')?.append(customTag(ui));
  return card;
}

/** The look, linked once (the way the Chat page links its own). */
function linkCss() {
  if (!document.getElementById(CSS_ID)) document.head.append(Object.assign(document.createElement('link'), { id: CSS_ID, rel: 'stylesheet', href: '/modules/store/ui.css' }));
}
const findBox = (ui, label) => { const q = ui.h('input', { type: 'search', placeholder: label, 'aria-label': label }); return { q, el: ui.h('label', { class: 'mst-find' }, ui.icon('search'), q) }; };

export const settings = {
  modules: { title: 'Modules', async render(el, ui) {
    linkCss();
    const { h, btn, seg } = ui;
    const { q, el: find } = findBox(ui, 'Find a module');
    const body = h('div', { class: 'mst-groups' });
    let filter = 'all';
    const filterSeg = seg(FILTERS.map(f => f[1]), 0, (o, i) => { filter = FILTERS[i][0]; repaint(); });
    filterSeg.setAttribute('aria-label', 'Show');
    const tools = h('div', { class: 'mst-act', 'data-store-add': '' });
    const trust = h('div', { class: 'mst-trust' });
    const tiles = h('div', { class: 'tilerow mst-tiles' });
    const requests = h('div', { class: 'mst-req', 'data-requests': '' });
    let st = { incognito: false, requests: [], honest: '', onlyFrom: '', kit: null, limits: { zip: 5242880 } };
    const load = async () => { try { st = await ui.api('m/store/state'); } catch { /* the Store's own routes are part of the core; the list still shows */ } ui.storeState = st; paintTools(); paintTiles(); };
    const after = async () => { await ui.refresh(); await load(); repaint(); };
    const WORDS = { checked: 'Checked, not asked yet', waiting: 'Waiting for the Admin', added: 'Added', denied: 'The Admin said no', ended: 'Ended when the desk restarted', failed: 'Could not be added' };
    const KIND = { checked: 'brand', waiting: 'slow', added: 'live', denied: 'idle', ended: 'idle', failed: 'stop' };
    function paintTools() {
      tools.replaceChildren(...(st.incognito ? [] : [
        btn([ui.icon('code'), h('span', null, 'Build your own')], { kind: 'quiet', 'aria-label': 'Build your own module', title: 'Build your own module', onClick: () => buildOwn(ui, st, after) }),
        btn([ui.icon('file'), h('span', null, 'Add a skill')], { kind: 'quiet', 'aria-label': 'Add a skill from a file', title: 'Add a skill from a file', onClick: () => addSkill(ui, st) }),
        btn([ui.icon('add'), h('span', null, 'Add a module')], { kind: 'tint', 'aria-label': 'Add a module', title: 'Add a module', onClick: () => addModule(ui, st, after) })]));
      trust.replaceChildren(st.incognito
        ? h('div', { class: 'mst-line', 'data-incognito': '' }, ui.safety('Incognito: nothing is added here', 'live', 'eye'), ui.hint('You are in Incognito: modules and skills are not added, built or removed here, because Incognito keeps nothing. Leave Incognito to add one.', { title: 'Incognito' }))
        : h('div', { class: 'mst-line', 'data-only-from': '' }, ui.safety(TRUST, 'slow', 'shield'), ui.safety('The Admin approves each one', 'live', 'check'),
          ui.hint([st.onlyFrom, CAUTION].filter(Boolean).join(' '), { title: 'Adding a module' })));
      const open = st.requests.filter(r => r.state !== 'added' || r.restart);
      requests.replaceChildren(...(open.length ? [h('div', { class: 'mst-gh' }, h('h3', null, 'Your requests'), h('span', { class: 'mst-n' }, String(open.length))), h('div', { class: 'mst-rows' }, ...open.map(r => {
        const extra = [r.state === 'added' && r.restart ? 'restart the desk to run the new copy' : null, r.red ? `${r.red} finding${r.red === 1 ? '' : 's'}` : null, r.yellow ?`${r.yellow} yellow line${r.yellow === 1 ? '' : 's'}` : null, r.why].filter(Boolean).join(' · ');
        return h('div', { class: 'mst-row', 'data-request': r.rid },
          h('span', { class: 'ti brand' }, ui.icon('grid')),
          h('div', { class: 'mst-rn' }, h('span', { class: 'nm' }, r.name), extra ? h('span', { class: 'mst-fine' }, extra) : null),
          ui.chip(WORDS[r.state] || r.state, { kind: KIND[r.state] || 'idle', dot: true }),
          ['checked', 'denied', 'ended'].includes(r.state) ? btn([ui.icon('eye'), 'Show the check'], { kind: 'ghost sm', onClick: () => showResult(ui, { refused: false, request: r }, st, after) }) : null,
          r.state !== 'waiting' && r.state !== 'added' ? btn([ui.icon('close'), 'Take off the list'], { kind: 'quiet sm', onClick: async () => { try { await ui.api(`m/store/requests/${r.rid}/drop`, { method: 'POST' }); await load(); } catch (e) { ui.toast(e.message, 'err'); } } }) : null);
      }))] : []));
    }
    // status tiles: only values the desk gives (the module list). A request waiting for the Admin is said once, on its row.
    function paintTiles() {
      const all = merge(ui.state.modules).filter(listed);
      tiles.replaceChildren(...[
        ui.tile({ icon: 'plug', value: all.filter((m) => m.on).length, label: 'Modules on', tone: 'live' }),
        ui.tile({ icon: 'grid', value: all.filter((m) => !m.on).length, label: 'Switched off', tone: 'brand' }),
        ui.tile({ icon: 'layers', value: all.filter((m) => m.custom === true).length, label: 'Custom', tone: 'info' }),
      ].filter(Boolean));
    }
    const repaint = () => {
      // a switch pressed by keyboard keeps the focus when its card is drawn again
      const had = document.activeElement?.getAttribute?.('data-module');
      paintTiles();
      const all = merge(ui.state.modules);
      const text = q.value.trim().toLowerCase();
      const shown = all.filter(m => listed(m) && passes(m, filter) && (!text || (m.name + ' ' + (m.short || '') + ' ' + (m.description || '')).toLowerCase().includes(text)));
      if (!shown.length) { const e = filter === 'custom' && !text ? ui.empty('No custom modules yet', 'layers') : ui.empty('No module matches', 'search'); e.setAttribute('data-empty', ''); body.replaceChildren(e); return; }
      body.replaceChildren(...GROUPS.map(([kind, title, desc]) => {
        const list = shown.filter(m => groupOf(m) === kind);
        const total = filter === 'all' && !text ? all.filter(m => listed(m) && groupOf(m) === kind).length : list.length;
        if (!list.length) return null;
        return h('section', { class: 'mst-grp', 'data-group': kind },
          h('div', { class: 'mst-gh' }, h('h3', null, title), h('span', { class: 'mst-n', 'aria-label': `${total} modules`, title: `${total} modules` }, String(total)),
            kind === 'core' ? h('span', { class: 'mst-fact' }, ui.icon('lock'), 'Core: stays on') : null, ui.hint(desc, { title })),
          h('div', { class: 'mst-cards' }, list.map(m => moduleCard(m, all, ui, repaint))));
      }).filter(Boolean));
      if (had) body.querySelector(`[data-module="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
    };
    q.addEventListener('input', repaint);
    // two tabs: the modules, and Browse skills (ui-hub.js), drawn the first time it is opened. The tabs stay first in
    // the one row of controls on both tabs, so the head starts at the same place; each tab brings its own controls.
    const modulesTab = h('div', { class: 'mst-tab', 'data-tab': 'modules' });
    const hubTab = h('div', { class: 'mst-tab', 'data-tab': 'skills', hidden: true });
    // the head line: the tabs, then the open tab's actions on the right; the filter and find on the line under it
    const modCtl = h('div', { class: 'mst-ctl' }, filterSeg, find);
    const hubCtl = h('div', { class: 'mst-ctl', hidden: true });
    const hubAct = h('div', { class: 'mst-act', hidden: true });
    let hubDrawn = false;
    const tabs = ui.tabs([{ label: 'Catalogue', icon: 'grid' }, { label: 'Browse skills', icon: 'cap' }], 0, (o, i) => {
      modulesTab.hidden = i !== 0; modCtl.hidden = i !== 0; tools.hidden = i !== 0; hubTab.hidden = i !== 1; hubCtl.hidden = i !== 1; hubAct.hidden = i !== 1;
      if (i === 1 && !hubDrawn) { hubDrawn = true; renderHub(hubTab, ui, { bar: hubCtl, act: hubAct }).catch((e) => ui.toast(e.message, 'err')); }
    });
    tabs.setAttribute('aria-label', 'Module Store');
    modulesTab.append(trust, tiles, requests, body);
    el.append(h('div', { class: 'mst' }, h('div', { class: 'mst-bar' }, h('div', { class: 'mst-head' }, tabs, tools, hubAct), modCtl, hubCtl), modulesTab, hubTab));
    repaint(); await load();
    ui.on('modules', async () => { await ui.refresh(); await load(); repaint(); });
    // a request waits for the Admin, who may decide in another window: the desk sends 'store' the moment he does
    ui.on('store', () => after());
  } },
};
