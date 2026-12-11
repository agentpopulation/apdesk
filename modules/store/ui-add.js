// The Module Store's dialogs: Add a module (a zip), Build your own module (here, or with another agent), Write the rest
// with a model, Remove an added module, and Add a skill from a file. Every check result is shown as a label in plain
// words, with every red and yellow line and the closing paragraph; nothing is added until the Admin approves it.
const API = 'm/store/';
// the same words as findings.js on the server (that file is not served to the page; a test keeps them equal)
const HONEST = 'It runs inside the desk with the desk\'s own powers: your files, your saved keys, the network.';
const ACT_AS_YOU = 'With these findings it can act as you on this desk, including approving its own next module and resuming after Panic.';
const NOT_READ_HEAD = 'The check did not read these files. They can do anything.';
const ALSO_HEAD = 'The check also found';
const FAIL = { color: 'var(--fail)' };
const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** A dialog body that scrolls inside the dialog, so its buttons stay on a small screen. */
const SCROLL = { maxHeight: 'min(58vh, 600px)', overflowY: 'auto', paddingRight: '4px' };
/** A file well that is itself the button: the browser's own control is hidden (still focusable, still named) and the
 *  well shows the chosen file's name. */
function fileWell(ui, input, name, words) {
  const { h } = ui;
  input.classList.add('vh');
  const said = h('span', { class: 'mst-fname' }, words);
  input.addEventListener('change', () => { const f = [...(input.files || [])]; said.textContent = !f.length ? words : f.length === 1 ? f[0].name : `${f.length} files`; });
  return h('label', { class: 'mst-file' }, ui.icon(name), said, ui.icon('upload'), input);
}

/** Every finding, under two headings, in the dialog's own scrolling list; nothing is cut or left out. Text only, never markup. */
export function findingsView(ui, g) {
  const { h } = ui;
  if (!g) return null;
  const total = g.notRead.length + g.alsoRed.length + g.yellow.length;
  if (!total) return h('p', { class: 'sub', 'data-findings': '' }, 'No findings and no yellow lines.');
  const line = (t, red) => h('p', { class: 'sub', style: red ? FAIL : null, ...(red ? { 'data-red': '' } : { 'data-yellow': '' }) }, t);
  return h('div', { class: 'stack', 'data-findings': '' },
    h('b', null, [g.red ? many(g.red, 'finding') : null, g.yellow.length ? many(g.yellow.length, 'yellow line') : null].filter(Boolean).join(' and ')),
    h('div', { class: 'stack', style: { flexShrink: 0 } },
      g.notRead.length ? [h('b', { style: FAIL }, NOT_READ_HEAD), ...g.notRead.map((t) => line(t, true))] : null,
      g.alsoRed.length || g.yellow.length ? [h('b', null, ALSO_HEAD), ...g.alsoRed.map((t) => line(t, true)), ...g.yellow.map((t) => line(t, false))] : null));
}

/** The label of a check: what it can do, the outside addresses, the tools, the signature, the honest line, every finding. */
export function labelView(ui, r, { honest }) {
  const { h } = ui;
  const rep = r.request || r.report || {};
  const label = rep.label || {};
  const row = (title, text) => h('div', { class: 'line' }, h('div', null, h('span', null, title), h('span', { class: 'd' }, text)));
  const list = (items, empty) => (items && items.length ? items.join(', ') : empty);
  return h('div', { class: 'stack mst-dlg', 'data-label': '', style: { maxHeight: 'min(48vh, 520px, calc(40vh + 8vw))', overflowY: 'auto', paddingRight: '4px' } },
    h('h3', null, label.name || 'This module'),
    // the maker's own words, quoted as his, never in the desk's voice (the server marks hidden characters in them)
    label.description ? h('p', { class: 'sub', 'data-maker': '' }, 'Its maker says: ', h('q', null, label.description)) : null,
    r.refused ? h('div', { class: 'stack', 'data-refused': '' }, ...(r.hard || []).map((x) => h('p', { style: { ...FAIL, margin: 0 } }, `Not added: ${x.why}`, x.text ? h('span', { class: 'sub', style: { display: 'block' } }, x.text) : null))) : null,
    // with findings, the check's "can" list is not the whole truth: it never says "nothing beyond showing a page" then
    row('What it can do', list([...(label.can || []).filter((x) => !(rep.red && /^nothing the checker could see/.test(x))), ...(rep.red ? ['more than the check could read: see the findings'] : [])], 'nothing the check could see')),
    row('Outside addresses it names', list(label.hosts, 'none')),
    row('Tools it adds for agents', list(label.tools, 'none')),
    row('Signed', label.signed || 'Not signed.'),
    r.request?.replaces ? h('p', { class: 'sub' }, `A module called ${label.name || 'this'} is already here. Adding this one keeps the old one beside it, asleep.${r.request.replacesOn ? ' The old one is on, so the desk needs a restart to run the new one.' : ''}`) : null,
    r.refused ? null : h('p', { class: 'sub', 'data-honest': '', style: { margin: 0 } }, HONEST, rep.red ? ' ' + ACT_AS_YOU : ''),
    r.refused ? null : findingsView(ui, rep.findings),
    h('p', { class: 'sub', style: { borderTop: '1px solid var(--line)', paddingTop: '8px' } }, honest));
}

/** Save a file the desk hands out (the page fetches it with its session, then gives it to the browser). */
async function saveFile(ui, blob, name) {
  const url = URL.createObjectURL(blob);
  const a = ui.h('a', { download: name, style: { display: 'none' } }); a.href = url;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

async function ask(ui, rid, done, n = 0) {
  try { const r = await ui.api(API + `requests/${rid}/ask`, { body: n ? { acceptFindings: n } : {} }); ui.toast(r.message, 'ok'); done?.(); return true; }
  catch (e) { ui.toast(e.message, 'err'); return false; }
}

/** "I read the N findings": the box the ask waits for, and the dialog's last button kept off until it is ticked. */
function readBox(ui, n) {
  if (!n) return { el: null, ok: () => true, hold: () => {} };
  const box = ui.h('input', { type: 'checkbox', 'data-accept-findings': '' });
  return { el: ui.h('label', { class: 'row', style: { gap: '6px' } }, box, ui.h('span', null, `I read the ${n} finding${n === 1 ? '' : 's'}`)), ok: () => box.checked,
    hold: (dlg) => { const b = [...dlg.box.querySelectorAll('.row button')].pop(); if (!b) return; b.disabled = true; box.addEventListener('change', () => { b.disabled = !box.checked; }); } };
}

/** The result of a check in a dialog: the honest line, every finding, then the ask (with findings, once they are read). */
export function showResult(ui, r, st, after, { title, top } = {}) {
  const n = r.request?.red || 0;
  const read = readBox(ui, n);
  const actions = [{ label: 'Close', kind: 'quiet' }];
  if (!r.refused && r.request) actions.push({ label: n ? 'Ask the Admin to add it anyway' : 'Ask the Admin to add it', kind: '', onClick: () => (read.ok() ? ask(ui, r.request.rid, after, n) : false) });
  const dlg = ui.modal({ title: title || (r.refused ? 'Not added' : 'The check'), wide: true, body: ui.h('div', { class: 'stack' }, top || null, labelView(ui, r, st), read.el), actions });
  if (!r.refused && r.request) read.hold(dlg);
}
/** For a button elsewhere (Files, a coding app's result): the answer of POST /api/m/store/check-folder, shown as above. */
export function showFolderCheck(ui, r, after) { showResult(ui, r, { honest: r.honest }, after); }

export function addModule(ui, st, after) {
  const { h } = ui;
  const input = h('input', { type: 'file', accept: '.zip,application/zip', 'aria-label': 'Choose a module zip' });
  const said = h('p', { class: 'sub' }, `A module comes as one zip file, at most ${Math.round(st.limits.zip / 1048576)} MB. The desk unpacks it in its own temp folder and checks it. Nothing is added until the Admin approves it.`);
  // the caution stays here in full, in sight, before anything is chosen
  const m = ui.modal({ title: 'Add a module', body: h('div', { class: 'stack mst-dlg', 'data-caution': '' },
    ui.safety('It runs someone else\'s program on this PC', 'slow', 'warning'),
    h('p', { class: 'sub' }, [st.onlyFrom, 'A check reads the files; it cannot prove a module is harmless. Anyone at this desk may ask; the Admin of this PC approves every module before it is added.'].filter(Boolean).join(' ')),
    said, fileWell(ui, input, 'archive', 'Choose a module zip')), actions: [{ label: 'Cancel', kind: 'quiet' }] });
  input.addEventListener('change', async () => {
    const f = input.files?.[0]; if (!f) return;
    said.textContent = 'Checking ' + f.name + '...';
    let r;
    try { r = await ui.api(API + 'check', { body: new Blob([f], { type: 'application/zip' }) }); }   // the type says it is a file, not JSON
    catch (e) { said.textContent = e.message; return; }
    m.close(); showResult(ui, r, st, after);
  });
}

const FIELDS = [
  ['purpose', 'What it is for', 'Keep the quotes my suppliers send and compare them', true],
  ['page', 'The name of its page', 'Supplier quotes', false],
  ['keeps', 'What it keeps', 'quotes: supplier, item, price, date', false],
  ['tools', 'The tools it gives the agents (one a line)', 'add a quote\nlist the quotes for an item', true],
  ['leaves', 'What leaves the PC (addresses it calls, or nothing)', 'nothing', false],
];
function formFields(ui, values = {}) {
  const { h } = ui;
  const inputs = {};
  const rows = FIELDS.map(([k, label, ph, multi]) => {
    inputs[k] = multi ? h('textarea', { rows: 2, placeholder: ph, 'aria-label': label }) : h('input', { type: 'text', placeholder: ph, 'aria-label': label, style: { width: '100%' } });
    if (values[k]) inputs[k].value = values[k];
    return h('label', { class: 'stack', style: { gap: '4px' } }, h('span', { class: 'sub' }, label), inputs[k]);
  });
  return { el: h('div', { class: 'stack' }, ...rows), value: () => Object.fromEntries(Object.entries(inputs).map(([k, x]) => [k, x.value])) };
}

/** One entry, two equal choices. */
export function buildOwn(ui, st, after) {
  const { h, btn } = ui;
  const choice = (title, text, label, go, name) => h('div', { class: 'card mst-choice' }, h('div', { class: 'mst-ch' }, h('span', { class: 'ti brand' }, ui.icon(name)), h('h3', null, title)), h('p', { class: 'sub' }, text), h('span', { class: 'grow' }), btn([ui.icon(name), label], { kind: 'ghost', onClick: go }));
  const m = ui.modal({ title: 'Build your own module', wide: true, actions: [{ label: 'Cancel', kind: 'quiet' }], body: h('div', { class: 'stack mst-dlg', style: SCROLL },
    h('div', { class: 'row', style: { gap: '10px', flexWrap: 'wrap', alignItems: 'stretch' } },
      choice('Build it here', 'Answer five short questions. The desk makes a working starter module at once, with no model, and checks it. Then, if you like, a model you choose writes the rest.', 'Build it here', () => { m.close(); buildHere(ui, st, after); }, 'code'),
      choice('Build it with another agent', 'Download the module kit and a task sheet made from your answers. Hand both to any coding agent, get a zip back, and add it here.', 'Build it with another agent', () => { m.close(); withAgent(ui, st); }, 'users')),
    ui.safety('Same check, the Admin approves', 'live', 'check')) });
}

function buildHere(ui, st, after) {
  const { h } = ui;
  const form = formFields(ui);
  const said = h('p', { class: 'sub' });
  ui.modal({ title: 'Build it here', wide: true, body: h('div', { class: 'stack mst-dlg', style: SCROLL }, form.el, said), actions: [{ label: 'Cancel', kind: 'quiet' }, { label: 'Make the starter', kind: '', onClick: async () => {
    let r;
    try { r = await ui.api(API + 'build', { body: form.value() }); }
    catch (e) { said.textContent = e.message; return false; }
    setTimeout(() => showStarter(ui, r, st, after));   // after this dialog has closed
    return true;
  } }] });
}

function showStarter(ui, r, st, after) {
  const { h } = ui;
  const actions = [{ label: 'Close', kind: 'quiet' }];
  // The model step has not yet made a module that passes the check on a free model, so it is not a main button: a small
  // link, under its honest label, for an owner who wants to try it.
  let tryModel = null;
  if (!r.refused && r.request) {
    actions.push({ label: 'Ask the Admin to add it', kind: '', onClick: () => ask(ui, r.request.rid, after, r.request.red) });
    tryModel = h('p', { class: 'sub' }, h('a', { href: '#', 'data-model-step': '', onclick: (e) => { e.preventDefault(); writeWithModel(ui, r.request, st, after); } }, 'Try the new model step'),
      ' (a model writes the rest; its work may not pass the check, and the starter stays as it is either way).');
  }
  ui.modal({ title: 'Your starter module', wide: true, body: h('div', { class: 'stack mst-dlg' },
    h('p', { class: 'sub' }, 'A working starter: a page that saves and lists items, and the tools you named, each saving the text it is given. The rest of what you asked for is left for you or a model to write.'),
    labelView(ui, r, st), tryModel), actions });
}

async function writeWithModel(ui, req, st, after) {
  const { h } = ui;
  const said = h('p', { class: 'sub' });
  // the one picker of models (ui-picker.js): the three lists, with cost, fit, key and paid state on each entry; under them
  // what the desk default may do while nothing is picked (a desk with no key and no local model still can), or where the
  // form, the starter and the kit go once an online model is picked, and the way back to the desk default
  let pick = null;
  const sel = (await import('./ui-picker.js')).modelPicker(ui, { value: null, onPick: (v) => { pick = v; said.textContent = ''; } });
  ui.modal({ title: 'Write the rest with a model', wide: true, body: h('div', { class: 'stack mst-dlg', style: SCROLL },
    h('p', { class: 'sub', 'data-new': '' }, 'New: what a model writes may not work, and may not pass the check. The desk checks it the same way and shows what changed. Your starter stays as it is either way, and nothing is added until the Admin approves it.'),
    h('div', { class: 'stack', style: { gap: '4px' } }, h('span', { class: 'sub' }, 'The model that writes it'), sel),
    said),
  actions: [{ label: 'Cancel', kind: 'quiet' }, { label: 'Start writing', kind: '', onClick: async () => {
    try {
      const r = await ui.api(API + `requests/${req.rid}/write`, { body: pick ? { provider: pick.provider, model: pick.model } : {} });
      ui.toast(r.message);
      ui.on('job', async (j) => {
        if (j?.id !== r.jobId || ['running', 'waiting'].includes(j.status)) return;
        if (j.status !== 'done') { ui.toast(j.status === 'stopped' ? 'Stopped.' : 'The model did not finish: ' + (j.error || 'no reason was given'), 'err'); return; }
        const o = j.output || {};
        after?.();
        const fresh = o.rid ? (await ui.api(API + 'state')).requests.find((x) => x.rid === o.rid) : null;
        const top = h('div', { class: 'stack' },
          h('p', { class: 'sub' }, o.by ? `Written by ${o.by}. ${o.text || ''}` : (o.text || '')),
          ...((o.changes || []).length ? [h('b', null, 'What changed'), ...o.changes.map((c) => h('p', { class: 'sub' }, c))] : []),
          fresh?.skipped?.length ? h('p', { class: 'sub' }, fresh.skipped.join(' ')) : null);
        if (!fresh && !o.report) { ui.modal({ title: 'Not kept', wide: true, body: top, actions: [{ label: 'Close', kind: 'quiet' }] }); return; }
        showResult(ui, fresh ? { request: fresh } : { refused: true, report: o.report, hard: o.hard }, st, after, { title: fresh ? 'What the model wrote' : 'Not kept', top });
      });
      return true;
    } catch (e) { said.textContent = e.message; return false; }
  } }] });
}

function withAgent(ui, st) {
  const { h, btn } = ui;
  const form = formFields(ui);
  const said = h('p', { class: 'sub' });
  const kit = btn([ui.icon('download'), 'Download the kit'], { kind: 'ghost', onClick: async () => {
    try { const r = await ui.api(API + 'kit', { raw: true }); if (!r.ok) throw new Error('The kit could not be downloaded.'); await saveFile(ui, await r.blob(), 'apdesk-module-kit-0.1.zip'); said.textContent = 'The kit is in your downloads.'; }
    catch (e) { said.textContent = e.message; }
  } });
  const sheet = btn([ui.icon('download'), 'Download the task sheet'], { kind: 'ghost', onClick: async () => {
    try { const r = await ui.api(API + 'task-sheet', { body: form.value() }); await saveFile(ui, new Blob([r.text], { type: 'text/markdown' }), r.name); said.textContent = 'The task sheet is in your downloads.'; }
    catch (e) { said.textContent = e.message; }
  } });
  ui.modal({ title: 'Build it with another agent', wide: true, actions: [{ label: 'Close', kind: 'quiet' }], body: h('div', { class: 'stack mst-dlg', style: SCROLL },
    h('ol', { class: 'sub', style: { margin: 0, paddingLeft: '20px' } },
      h('li', null, 'Hand the kit and the task sheet to any coding agent.'),
      h('li', null, 'Get a zip of the module back.'),
      h('li', null, 'Press Add a module here and choose that zip.')),
    form.el, h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } }, kit, sheet), said,
    h('p', { class: 'sub' }, st.kit ? `The kit is ${ui.fmt.bytes(st.kit.size)}: a guide, the rules and the same check the desk runs.` : 'The kit is not in this copy of the desk.')) });
}

export function removeModule(ui, m, after) {
  const { h } = ui;
  const box = h('input', { type: 'checkbox', id: 'store-rm-data' });
  ui.modal({ title: `Remove ${m.name}`, body: h('div', { class: 'stack mst-dlg' },
    h('p', { class: 'sub' }, 'The Admin of this PC approves this first. The module is switched off everywhere and its files are kept in the desk\'s data folder.'),
    h('label', { class: 'row', style: { gap: '6px' } }, box, h('span', null, 'Also remove its data')),
    h('p', { class: 'sub' }, 'Without the tick, what it saved stays, in case you add it again.')),
  actions: [{ label: 'Cancel', kind: 'quiet' }, { label: 'Ask to remove it', kind: 'stop', onClick: async () => {
    try { const r = await ui.api(API + `remove/${encodeURIComponent(m.id)}`, { body: { data: box.checked } }); ui.toast(r.message, 'ok'); after?.(); }
    catch (e) { ui.toast(e.message, 'err'); return false; }
  } }] });
}

/** A skill from a file: a SKILL.md, a folder that holds one, or one .md file. Text only; the Agents module adds it. */
export function addSkill(ui, st) {
  const { h } = ui;
  const one = h('input', { type: 'file', accept: '.md,text/markdown', 'aria-label': 'Choose a SKILL.md or one .md file' });
  const folder = h('input', { type: 'file', webkitdirectory: true, 'aria-label': 'Choose a skill folder' });
  const said = h('p', { class: 'sub' });
  const m = ui.modal({ title: 'Add a skill from a file', wide: true, actions: [{ label: 'Cancel', kind: 'quiet' }], body: h('div', { class: 'stack mst-dlg', style: SCROLL },
    h('p', { class: 'sub' }, 'A skill is text an agent reads and follows. The desk keeps the text only: scripts and other files that come with it are left out and never run.'),
    fileWell(ui, one, 'file', 'A SKILL.md or one .md file'),
    fileWell(ui, folder, 'folder', 'Or a skill folder'), said) });
  const go = async (files) => {
    if (!files.length) return;
    said.textContent = 'Reading...';
    const list = [];
    for (const f of files) { if (f.size > 512 * 1024) { said.textContent = `${f.name} is too large for a skill.`; return; } list.push({ path: f.webkitRelativePath || f.name, text: /\.(md|txt|json|ya?ml|csv)$/i.test(f.name) ? await f.text() : '' }); }
    let r; try { r = await ui.api(API + 'skill-check', { body: { files: list } }); } catch (e) { said.textContent = e.message; return; }
    m.close(); showSkill(ui, r);
  };
  one.addEventListener('change', () => go([...one.files]));
  folder.addEventListener('change', () => go([...folder.files]));
}

function showSkill(ui, r) {
  const { h } = ui;
  const n = r.red || 0;
  const read = readBox(ui, n);
  const body = h('div', { class: 'stack mst-dlg', style: { maxHeight: 'min(55vh, 560px)', overflowY: 'auto', paddingRight: '4px' } },
    h('h3', null, r.title || 'This skill'),
    h('p', { class: 'sub' }, r.limit),
    findingsView(ui, r.findings),
    h('p', { class: 'sub' }, r.hiddenRemoved ? `${r.hiddenRemoved} hidden character${r.hiddenRemoved === 1 ? ' was' : 's were'} taken out.` : 'No hidden characters.'),
    r.leftOut.length ? h('p', { class: 'sub' }, 'Left out, never run: ' + r.leftOut.join(', ') + '.') : null,
    r.cut ? h('p', { class: 'sub' }, 'The text is longer than a skill holds; it is cut where the line above says.') : null,
    h('b', null, 'The whole text, as it would be added'),
    h('pre', { 'data-skill-text': '', style: { whiteSpace: 'pre-wrap', margin: 0, padding: '8px', background: 'var(--well)', borderRadius: '8px', fontSize: '12.5px' } }, r.body),
    h('p', { class: 'sub' }, r.honest));
  const actions = [{ label: 'Close', kind: 'quiet' }, { label: n ? 'Ask the Admin to add it anyway' : 'Ask the Admin to add it', kind: '', onClick: async () => {
    if (!read.ok()) return false;
    if (!ui.moduleOn('agents')) { ui.toast('Switch on Agents first.', 'err'); return false; }
    try { const x = await ui.api(API + `skill-checked/${encodeURIComponent(r.cid)}/ask`, { body: n ? { acceptFindings: n } : {} }); ui.toast(x.message, 'ok'); }
    catch (e) { ui.toast(e.message, 'err'); return false; }
  } }];
  read.hold(ui.modal({ title: 'The skill check', wide: true, body: ui.h('div', { class: 'stack' }, body, read.el), actions }));
}
