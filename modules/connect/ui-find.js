// Connect's Find: pick a list (our picks, the official registry, the owner's own list addresses), search it, and press
// Add on a row. Add only fills the add form on the Servers tab (fill(form)); the owner still presses the form's own Add,
// and every start or connect still asks him. A list's words are shown as plain text; refused entries are counted, not shown.
const put = (el, ...xs) => el.replaceChildren(...xs.flat().filter((x) => x != null && x !== false));
export const FIRST_ROWS = 4;     // rows on the first screen (the 90-word budget); "Show more" adds MORE_ROWS
export const MORE_ROWS = 20;

/** The signs of one row, exceptions only (running on this PC is the usual case and is not drawn): sends data online,
 *  needs a key, and the pinned version. Free is said once for our picks, in the list's head. */
export function signs(ui, e) {
  const { chip } = ui;
  const named = (el, said) => { if (el && el.setAttribute) { el.setAttribute('title', said); el.setAttribute('aria-label', said); } return el; };
  const online = e.runs === 'web' || e.sendsData;
  return [
    online ? ui.mark('leaves', 'Sends data online') : null,
    e.needsKey ? named(chip('Needs a key', { kind: 'idle', icon: 'key' }), 'Needs a key you type; the list gives none') : null,
    e.version ? named(chip(e.version, { kind: 'idle' }), `Pinned version ${e.version}`) : null,
  ];
}

/** How many entries were left out, in one plain line; the reasons are behind a fold. */
export const leftOutLine = (n) => n > 0 ? `${n} left out: they start in a way the desk does not use from a list.` : '';

/** Draw Find into el. fill(form, listName) fills the add form and shows it. */
export async function find(el, ui, { fill }) {
  const { h, api, btn, toast, empty, fmt } = ui;
  let lists = []; let current = 'picks'; let shown = FIRST_ROWS; let timer = null; let seq = 0;
  const picker = h('div', { class: 'seg', role: 'group', 'aria-label': 'Lists', style: { maxWidth: '100%' } });
  const addBox = h('div', { class: 'row', hidden: true, style: { flexWrap: 'wrap' } });
  const search = h('input', { type: 'search', placeholder: 'Search', 'aria-label': 'Search this list', style: { flex: '1 1 160px', minWidth: '0' } });
  const tools = h('span', { class: 'row', style: { gap: '6px' } });
  const head = h('div', { class: 'stack', style: { gap: '4px' } });
  const rowsEl = h('div', { class: 'stack', style: { gap: '0' } });
  const footEl = h('div', { class: 'stack', style: { gap: '4px' } });
  const listOf = (id) => lists.find((l) => l.id === id) || null;
  const sub = (...xs) => h('p', { class: 'sub', style: { whiteSpace: 'normal', overflowWrap: 'anywhere', margin: '2px 0' } }, ...xs);

  async function loadLists() { try { ({ lists } = await api('m/connect/lists')); } catch (e) { lists = []; toast(e.message, 'err'); } paintPicker(); }
  function paintPicker() {
    put(picker, ...lists.map((l) => h('button', { type: 'button', 'aria-pressed': String(l.id === current), onclick: () => choose(l.id) }, l.name)),
      h('button', { type: 'button', 'aria-pressed': 'false', onclick: openAdd }, ui.icon ? ui.icon('add') : null, 'Add a list address'));
  }
  function choose(id) { current = id; search.value = ''; shown = FIRST_ROWS; addBox.hidden = true; paintPicker(); load(); }

  // the owner's own list address: read only when he presses Refresh
  const address = h('input', { type: 'url', placeholder: 'https://…', 'aria-label': 'List address', style: { flex: '1 1 220px', minWidth: '0' } });
  function openAdd() {
    addBox.hidden = false;
    put(addBox, address, btn('Add list', { kind: 'sm', onClick: async () => {
      try {
        const r = await api('m/connect/lists', { body: { add: address.value.trim() } });
        lists = r.lists; address.value = ''; addBox.hidden = true; current = r.added.id; paintPicker(); load();
      } catch (e) { toast(e.message, 'err'); }
    } }), btn('Cancel', { kind: 'ghost sm', onClick: () => { addBox.hidden = true; } }));
    address.focus?.();
  }

  async function load({ press = false } = {}) {
    const id = current; const q = search.value.trim(); const my = ++seq;
    if (id === 'registry' && q && q.length < 3) { put(rowsEl, sub('Type 3 letters or more.')); put(footEl); return; }
    put(rowsEl, sub('Reading…'));
    let r;
    try {
      r = press ? await api(`m/connect/lists/${encodeURIComponent(id)}/refresh`, { body: { search: q } })
        : await api(`m/connect/lists/${encodeURIComponent(id)}/entries${q ? '?search=' + encodeURIComponent(q) : ''}`);
    } catch (e) { if (my === seq) { put(rowsEl, sub(e.message)); put(footEl); } return; }
    if (my !== seq) return;   // a later search answered first
    paint(r);
  }

  function paint(r) {
    const l = r.list || listOf(current) || {};
    if (r.list) lists = lists.map((x) => (x.id === r.list.id ? { ...x, ...r.list } : x));
    put(tools,
      current !== 'picks' ? btn('Refresh', { kind: 'ghost sm', onClick: () => load({ press: true }) }) : null,
      l.kind === 'own' ? btn('Remove', { kind: 'ghost sm', onClick: async () => {
        if (!(await ui.confirm(`Remove the list ${l.name}?`, { ok: 'Remove' }))) return;
        try { ({ lists } = await api('m/connect/lists', { body: { remove: l.id } })); choose('picks'); } catch (e) { toast(e.message, 'err'); }
      } }) : null);
    put(head,
      l.source ? sub(l.source) : null,
      current === 'picks' ? h('div', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } }, ui.cost({ free: true }), ui.covered('here'), ui.chip('No key', { kind: 'idle', icon: 'key' })) : null,
      l.kind === 'own' ? sub(l.address) : null,
      r.error ? sub(ui.chip ? ui.chip('Failed', { kind: 'stop', icon: 'warning' }) : 'Failed', ' ', r.error) : null,
      r.note ? sub(r.note) : null,
      r.readAt ? sub(`Read ${fmt.when(r.readAt)}`) : null);
    const entries = r.entries || [];
    // a registry name without a title reads as owner/name: the row shows the last part only
    const shownName = (e) => (/^[\w.@-]+(?:\/[\w.@-]+)+$/.test(e.name) ? e.name.split('/').pop() : e.name);
    const row = (e) => h('div', { class: 'line', style: { flexWrap: 'wrap', gap: '8px 12px' } },
      h('div', { style: { flex: '1 1 220px', minWidth: '0' } }, h('b', null, shownName(e)), e.what ? h('span', { class: 'd' }, e.what) : null),
      h('span', { class: 'row', style: { gap: '6px', flexWrap: 'wrap' } }, ...signs(ui, e),
        btn('Add', { kind: 'sm', title: `Fill the form with ${shownName(e)}`, onClick: () => fill({ ...e.form, name: shownName(e) }, l.name) })));
    put(rowsEl, ...(entries.length ? entries.slice(0, shown).map(row)
      : [empty(r.search || search.value.trim() ? 'Nothing found.' : l.kind === 'own' && !r.readAt ? 'Press Refresh to read it.' : 'This list is empty.', 'search')]),
    entries.length > shown ? btn(`Show more (${entries.length - shown})`, { kind: 'ghost sm', onClick: () => { shown += MORE_ROWS; paint(r); } }) : null);
    const n = r.refusedCount || 0;
    put(footEl, n ? (ui.fold ? ui.fold({ label: leftOutLine(n), children: () => (r.refused || []).map((x) => sub(x)) }) : sub(leftOutLine(n))) : null);
  }

  search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { shown = FIRST_ROWS; load(); }, 350); });
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(timer); shown = FIRST_ROWS; load(); } });
  put(el, ui.card(h('div', { class: 'stack', style: { gap: '8px', minWidth: '0' } },
    picker, addBox, h('div', { class: 'row', style: { flexWrap: 'wrap' } }, search, tools), head, rowsEl, footEl)));
  await loadLists();
  await load();
  return { choose, load, search };
}
