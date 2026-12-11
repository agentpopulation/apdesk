// The Your company page (template t3, list + detail): one story in five steps. 1 who you are, 2 your agent looks you up,
// 3 your own files, 4 the AI chat you already use, 5 your company file. The five steps are the list on the left, each with
// one status; the open step is the detail on the right (a row of numbered capsules above it at narrow widths).
// Each step says what will happen before it happens (short lines in sight, the rest behind "i") and what happened after.
// Steps 3 and 4 (SLOTS) take the owner's own files and the answer from his other AI chat (learn.js on the server);
// findingsBlock() is the one way any step shows findings. The look is ./ui.css, every rule under #view.cov.
const API = 'm/company/';
export const STEP_NAMES = ['Tell us who you are', 'Let your agent look you up', 'Add your own files', 'Ask the AI you already use', 'Your company file'];
/** The step names in the list (the detail carries the full name). */
const SHORT = ['Who you are', 'Look-up', 'Your files', 'Your AI chat', 'Company file'];
/** Steps 3 and 4: the group of findings each shows, and what it is for, in a line. */
export const SLOTS = {
  files: { step: 3, line: 'Add slides, documents and sheets from this PC, so your agent learns your facts and the rules you work by.' },
  chat: { step: 4, line: 'Ask the AI chat you already use what it knows about your company, and paste its answer here.' },
};
const FILE_STATUS = { waiting: 'Waiting', reading: 'Reading', done: 'Done', failed: 'Could not read', stopped: 'Stopped', gone: 'Not read', local_failed: 'Waiting for you', not_read: 'Not read' };
const FILE_KIND = { reading: 'run', done: 'live', failed: 'fail', local_failed: 'slow', waiting: 'idle', stopped: 'off', gone: 'off', not_read: 'off' };
let draft = '';   // the answer being pasted in step 4, kept while the page redraws
let typed = null; // step 1 as typed and not yet saved, kept while the page redraws
let open = null;  // the step the owner opened (null: the page picks the one that needs him)
const STATUS_WORDS = { waiting: 'Next', running: 'Working', done: 'Done', skipped: 'Skipped', failed: 'Did not finish', stopped: 'Stopped', held: 'Held' };
const STATUS_KIND = { waiting: 'idle', running: 'info', done: 'live', skipped: 'off', failed: 'fail', stopped: 'off', held: 'slow' };
/** The three look-up steps an online model may work in: the step, its row's label, the id of its select. */
const MODEL_STEPS = [['site', 'Own site by', 'co-m-site'], ['competitors', 'Competitors by', 'co-m-competitors'], ['market', 'Market lines by', 'co-market']];
/** The sign on a line that is its quote alone, as written on its page or in its file. */
export const QUOTE_ONLY = 'Quote only, not summarised';
export const KIND_WORDS = { profile: 'Profile line', fact: 'Fact', competitor: 'Competitor', market: 'Market', rule: 'Rule', note: 'Note' };
/** The kinds a row names: the group heading already says the others. */
const KIND_SHOWN = new Set(['profile', 'rule', 'note']);
const GROUPS_OF = { 2: ['company', 'competitors', 'market'], 3: ['files'], 4: ['chat'] };

function css() {
  if (typeof document === 'undefined' || document.getElementById('company-css')) return;
  document.head.append(Object.assign(document.createElement('link'), { id: 'company-css', rel: 'stylesheet', href: '/modules/company/ui.css' }));
}
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const safeHref = (u) => (/^https?:\/\//i.test(String(u || '')) ? u : null);
const took = (ms) => { if (ms == null) return ''; const s = Math.round(ms / 1000); if (s < 60) return `took ${s} second${s === 1 ? '' : 's'}`; const m = Math.floor(s / 60), r = s % 60; return `took ${m} minute${m === 1 ? '' : 's'}${r ? ` ${r} second${r === 1 ? '' : 's'}` : ''}`; };
const usedWords = (u) => { if (!u) return ''; const n = (k, one, many = one + 's') => (k ? `${k} ${k === 1 ? one : many}` : `no ${many}`); return `used ${n(u.pages, 'page')}, ${n(u.searches, 'web search', 'web searches')}, ${n(u.calls, 'model answer')}`; };
const waitingIn = (s, ids) => s.groups.filter((g) => ids.includes(g.id)).reduce((n, g) => n + g.findings.length, 0);

/** Each step's one status, from what the desk said: [{ key, word, kind }]. key: done | now | wait | run | off | fail | todo. */
export function stepStates(s) {
  const r = s.run; const F = s.files || { status: 'idle', files: [] }; const d = s.doc || {};
  const one = s.settings.name || s.settings.site ? 'done' : 'todo';
  const two = r?.status === 'running' ? 'run' : r?.status === 'needs_site' || waitingIn(s, GROUPS_OF[2]) ? 'wait' : r?.status === 'done' ? 'done'
    : r?.status === 'stopped' || r?.status === 'interrupted' ? 'off' : r?.status === 'failed' ? 'fail' : 'todo';
  const three = F.status === 'running' ? 'run' : waitingIn(s, GROUPS_OF[3]) || F.files.some((f) => ['local_failed', 'waiting', 'not_read'].includes(f.status)) ? 'wait'
    : F.status === 'done' && F.files.length ? 'done' : F.status === 'stopped' ? 'off' : 'todo';
  const four = waitingIn(s, GROUPS_OF[4]) ? 'wait' : s.kept.some((f) => f.group === 'chat') ? 'done' : 'todo';
  const five = d.state === 'written' ? 'done' : d.state === 'writing' ? 'run' : d.state === 'failed' ? 'fail' : d.state === 'refused' || d.state === 'off' ? 'off' : 'todo';
  const keys = [one, two, three, four, five]; const first = keys.indexOf('todo');
  return keys.map((k, i) => {
    const key = k === 'todo' && i === first ? 'now' : k;
    const word = { done: 'Done', now: 'Now', wait: 'Waiting', run: 'Working', todo: 'Not started', off: i === 4 ? 'Not written' : 'Stopped', fail: i === 4 ? 'Not written' : 'Did not finish' }[key];
    return { key, word, kind: { done: 'live', now: 'brand', wait: 'slow', run: 'run', todo: 'off', off: 'off', fail: 'fail' }[key] };
  });
}

/** The text "What you do" would become with these profile lines, as the owner sees it before he saves. */
export function aboutWith(current, lines) {
  const add = lines.map((l) => String(l).replace(/\.$/, '') + '.').join(' ');
  return [String(current || '').trim(), add].filter(Boolean).join(' ').slice(0, 600);
}

/** Ask the owner for the "What you do" text these profile lines make; null when he cancels. */
async function aboutBox(ui, lines) {
  const { h, modal } = ui;
  return new Promise((resolve) => {
    const ta = h('textarea', { class: 'co-about', maxlength: '600', 'aria-label': 'What you do' }); ta.value = aboutWith(ui.state.settings['business.about'], lines);
    const left = h('span', { class: 'sub', 'aria-live': 'polite' }); const count = () => { left.textContent = `${ta.value.length} of 600 characters`; }; ta.addEventListener('input', count); count();
    let done = false; const end = (v) => { if (done) return; done = true; resolve(v); };
    modal({ title: 'What you do', body: h('div', null, h('p', { class: 'sub' }, 'This is what "What you do" in Settings will say. Your agents read it. Change it if you like, then Save.'), ta, left),
      actions: [{ label: 'Cancel', kind: 'ghost', onClick: () => end(null) }, { label: 'Save', onClick: () => end(ta.value.trim() || null) }], onClose: () => end(null) });
  });
}

/** Numbers for the sources of one view: the same page keeps the same number everywhere in it. */
const numbering = () => { const m = new Map(); return (key) => { if (!m.has(key)) m.set(key, m.size + 1); return m.get(key); }; };

/**
 * findingsBlock(ui, group, { onChange, num, chatLabel }) -> element. The one way the page shows proposed findings: each a
 * slim row with its claim, its numbered source chip, a "Not checked" mark where the desk says so, and Keep, Drop (and
 * Correct for a profile line); "Keep all" beside the group's heading. group: { id, title, findings }.
 */
export function findingsBlock(ui, group, { onChange = () => {}, num = numbering(), chatLabel = '' } = {}) {
  const { h, toast } = ui;
  const said = (r) => toast((r?.said || []).join(' ') || 'Kept.', 'ok', 8000);
  // the button is disabled only around the call: while the "What you do" box is open it stays enabled, so Escape or Cancel
  // gives focus back to it
  const keep = async (f, b) => {
    try {
      let about;
      if (f.kind === 'profile') { about = await aboutBox(ui, [f.line]); if (about == null) { b.focus?.({ preventScroll: true }); return; } }
      b.disabled = true;
      const r = await ui.api(`${API}findings/${encodeURIComponent(f.id)}/keep`, { body: about ? { about } : {} });
      if (about) ui.state.settings['business.about'] = about;
      said(r); onChange();
    } catch (e) { toast(e.message, 'err'); b.disabled = false; }
  };
  const drop = async (f, b) => { b.disabled = true; try { await ui.api(`${API}findings/${encodeURIComponent(f.id)}/drop`, { body: {} }); toast('Dropped. It is not kept anywhere.', 'ok'); onChange(); } catch (e) { toast(e.message, 'err'); b.disabled = false; } };
  const keepAll = async (b) => {
    try {
      const prof = group.findings.filter((f) => f.kind === 'profile'); let about;
      if (prof.length) { about = await aboutBox(ui, prof.map((f) => f.line)); if (about == null) { b.focus?.({ preventScroll: true }); return; } }
      b.disabled = true;
      const r = await ui.api(`${API}groups/${encodeURIComponent(group.id)}/keep`, { body: about ? { about } : {} });
      if (about) ui.state.settings['business.about'] = about;
      toast(`Kept ${r.kept}. ${(r.said || []).join(' ')}`, 'ok', 9000); onChange();
    } catch (e) { toast(e.message, 'err'); b.disabled = false; }
  };
  const allUnchecked = uncheckedAll(group.findings);
  const rows = group.findings.map((f) => {
    const short = String(f.line).slice(0, 80);
    const act = (icon, word, fn) => { const b = ui.iconBtn(icon, word, { kind: 'sm', onClick: () => fn(f, b) }); b.setAttribute('aria-label', `${word}: ${short}`); return b; };
    // Keep on a profile line opens the "What you do" box to read and change before it is saved
    return findingRow(ui, f, { num, chatLabel, acts: [act('check', 'Keep', keep), act('close', 'Drop', drop)], groupUnchecked: allUnchecked });
  });
  const all = group.findings.length > 1 ? ui.btn([ui.icon('check'), 'Keep all'], { kind: 'quiet sm', title: 'Keep all in this group', onClick: () => keepAll(all) }) : null;
  return h('div', { class: 'co-group', 'data-group': group.id },
    h('div', { class: 'co-gh' }, h('h4', null, group.title), h('span', { class: 'co-n', 'aria-label': `${group.findings.length} waiting` }, String(group.findings.length)), allUnchecked ? notChecked(ui) : null, h('span', { class: 'grow' }), all), ...rows);
}
/** True when no line of a group is checked: the group heading then says "Not checked" once, not each row. */
const uncheckedAll = (list) => list.length > 1 && list.every((f) => !f.checked);
const notChecked = (ui) => ui.h('span', { class: 'co-unchecked' }, ui.icon('unchecked'), 'Not checked');
/** One finding as a slim row: the claim (a pasted block as it is), its kind where it matters, where it came from, the actions. */
function findingRow(ui, f, { num, chatLabel, acts, groupUnchecked = false }) {
  const { h } = ui;
  const text = f.kind === 'note' && f.data?.text ? h('div', { class: 'co-block' }, f.data.text) : h('span', { class: 'co-claim' }, f.line);
  return h('div', { class: 'co-f', 'data-kind': f.kind },
    h('div', { class: 'co-txt' }, text, h('div', { class: 'co-src' }, KIND_SHOWN.has(f.kind) ? ui.chip(KIND_WORDS[f.kind], { kind: 'idle' }) : null,
      f.quoteOnly ? h('span', { class: 'co-qo' }, ui.icon('doc'), QUOTE_ONLY) : null, ...source(ui, f, num, chatLabel, groupUnchecked))),
    h('div', { class: 'co-acts' }, ...acts.filter(Boolean)));
}
/** Where a finding came from: a numbered chip that opens the page (its words and read day in its name), or the file and the
 *  place in it; its own site when one was read; "Not checked" where the desk says so, and any warning it gave, in sight. */
function source(ui, f, num, chatLabel = '', groupUnchecked = false) {
  const { h } = ui; const out = [];
  const href = safeHref(f.url);
  if (href) {
    const u = new URL(href); const shown = hostOf(href) + (u.pathname.length > 1 ? u.pathname : '');
    const more = [f.readOn ? `read ${f.readOn}` : '', f.quote ? `the words found: "${f.quote}"` : ''].filter(Boolean).join('; ');
    out.push(srcChip(ui, num(href), hostOf(href), href, `${shown}${more ? ', ' + more : ''}`));
  } else if (f.title) out.push(h('span', { class: 'co-chip', title: f.quote ? `The words found: "${f.quote}"` : null }, ui.icon('file'), h('span', null, `${f.title}${f.place ? ', ' + f.place : ''}`)));
  if (f.data?.own?.quote && safeHref(f.data.own.url)) out.push(srcChip(ui, num(f.data.own.url), hostOf(f.data.own.url), f.data.own.url, `its own site, ${hostOf(f.data.own.url)}, says: "${f.data.own.quote}"`));
  else if (f.data?.ownWhy) out.push(h('span', { class: 'co-why' }, `Its own site: ${f.data.ownWhy}.`));
  if (!f.checked && !groupUnchecked) out.push(notChecked(ui));
  // a label the desk gave besides "not checked" (a warning, or why a pasted block is one block) stays in sight
  const label = String(f.label || ''); const rest = chatLabel && label.startsWith(chatLabel) ? label.slice(chatLabel.length).replace(/^\.\s*/, '') : f.checked || !chatLabel ? label : '';
  if (rest) out.push(h('span', { class: 'co-warn' }, ui.icon('warning'), rest));
  return out;
}
const srcChip = (ui, n, host, href, name) => ui.h('a', { class: 'co-chip co-s', href, target: '_blank', rel: 'noopener noreferrer', title: name, 'aria-label': `Source ${n}, ${name}, opens the page` },
  ui.h('span', { class: 'co-sn', 'aria-hidden': 'true' }, String(n)), ui.h('span', null, host));

async function renderPage(el, ui) {
  const { h, btn, card, toast } = ui; css(); el.classList.add('cov');
  let s = null;
  const load = async () => { try { s = await ui.api(API + 'state'); } catch (e) { el.replaceChildren(ui.pageTitle('Your company'), ui.empty('The page could not be read just now: ' + e.message, 'warning')); return false; } return true; };
  /** A button with its icon; its words stay its name (at phone width the icon alone, named by aria-label and title). */
  const ib = (icon, text, o = {}) => btn([ui.icon(icon), h('span', { class: 'co-bl' }, text)], { title: text, 'aria-label': typeof text === 'string' ? text : undefined, ...o });
  const line = (kind, icon, words) => ui.safety(words, kind, icon);
  // a note that warns is orange; a stopped thing or an information note is quiet (no warning colour)
  const note = (icon, words, ...more) => h('div', { class: 'co-note' + (icon === 'warning' ? ' warn' : ''), role: 'status' }, ui.icon(icon), h('span', null, words), ...more);
  const paint = () => {
    const st = stepStates(s);
    const pick = open || (st.findIndex((x) => x.key === 'wait') + 1) || (st.findIndex((x) => x.key === 'run') + 1) || (st.findIndex((x) => x.key === 'now') + 1) || 5;
    const focused = document.activeElement?.closest?.('.co-list [data-n]')?.dataset.n;
    const waiting = s.groups.reduce((n, g) => n + g.findings.length, 0);
    // the head: the title and its one sub-line (each step's status is said once, by its row in the list)
    const top = h('div', { class: 'co-head' }, ui.pageTitle('Your company', 'Teach your agents your business'));
    const tiles = h('div', { class: 'tilerow co-tiles' },
      ui.tile({ icon: 'wait', value: waiting, label: 'Waiting for you', tone: 'slow' }),
      ui.tile({ icon: 'check', value: s.kept.length, label: 'Lines kept', tone: 'live' }));
    const list = h('nav', { class: 'co-list', 'aria-label': 'The five steps' }, ...st.map((x, i) => {
      const n = i + 1;
      const b = h('button', { type: 'button', class: 'co-pick ' + x.key, 'data-n': String(n), 'aria-current': n === pick ? 'step' : null, title: `${STEP_NAMES[i]}: ${x.word}`, 'aria-label': `Step ${n}, ${SHORT[i]}: ${x.word}`,
        onclick: () => { open = n; paint(); } },
      h('span', { class: 'co-num', 'aria-hidden': 'true' }, x.key === 'done' ? ui.icon('check') : String(n)), h('span', { class: 'co-nm' }, SHORT[i]),
      // a capsule at a narrow pane keeps a status dot; its word is the chip (shown on the open step and on a waiting one)
      h('span', { class: 'co-dot', 'aria-hidden': 'true' }), ui.chip(x.word, { kind: { brand: 'brand', slow: 'slow', run: 'info', fail: 'stop' }[x.kind] || 'idle', dot: x.key === 'run' }));
      return b;
    }));
    const det = h('section', { class: 'co-det', 'aria-label': STEP_NAMES[pick - 1] }, [stepOne, stepTwo, stepThree, stepFour, stepFive][pick - 1]());
    el.replaceChildren(top, tiles, h('div', { class: 'co-two' }, list, det));
    if (focused) list.querySelector(`[data-n="${focused}"]`)?.focus({ preventScroll: true });
  };
  const again = async () => { if (await load()) paint(); };
  /** A step's heading: its number and its one short title. */
  const head = (n) => h('div', { class: 'co-dh' }, h('span', { class: 'co-num big', 'aria-hidden': 'true' }, String(n)), h('h3', null, STEP_NAMES[n - 1]));
  const withHint = (hd, text) => { hd.append(ui.hint(text, { title: hd.querySelector('h3').textContent })); return hd; };
  /** A field: its label (with an "i" where the label does not say enough) above its control. */
  const field = (label, control, more) => h('div', { class: 'co-field' }, h('div', { class: 'co-fl' }, h('label', { for: control.id }, label), more || null), control);

  // ---- 1. who you are
  function stepOne() {
    const v = typed || { name: s.settings.name, site: s.settings.site, country: s.settings.country };
    const name = h('input', { id: 'co-name', type: 'text', maxlength: '120', value: v.name, placeholder: 'Your company name', autocomplete: 'organization' });
    const site = h('input', { id: 'co-site', type: 'text', maxlength: '200', value: v.site, placeholder: 'yourcompany.com', inputmode: 'url' });
    const country = h('select', { id: 'co-country' }, h('option', { value: s.settings.country }, s.countryName || s.settings.country));
    const keepTyped = () => { typed = { name: name.value, site: site.value, country: country.value }; };
    for (const x of [name, site]) x.addEventListener('input', keepTyped); country.addEventListener('change', keepTyped);
    import('/ui/pages/settings.js').then((m) => { country.replaceChildren(...m.placeOptions('country', s.settings.country).map(([val, label]) => h('option', { value: val }, label))); country.value = v.country || s.settings.country; }).catch(() => {});
    const mark = ui.savedMark();
    const save = ib('save', 'Save', { id: 'co-save', kind: 'tint', onClick: () => mark.run(async () => {
      const body = { companyName: name.value.trim(), 'business.site': site.value.trim() };
      if (country.value && country.value !== s.settings.country) body.country = country.value;
      const r = await ui.api('settings', { body }); ui.state.settings = r.settings; typed = null; open = null; await again();
    }, { word: 'Saved. Your agents will use these.' }) });
    return card({ class: 'co-step', 'data-step': '1' }, withHint(head(1), 'Your company name, its website and your country. They are kept in Settings, where every agent can read them.'),
      h('div', { class: 'co-form' },
        h('div', { class: 'co-fields' },
          field('Company name', name),
          field('Website', site, ui.hint('Optional. No website? Leave it empty: the desk searches for your name and country and shows the sites it found; you pick yours, or none. It never guesses one.', { title: 'Website' })),
          field('Country', country)),
        h('div', { class: 'co-row' }, save, mark)));
  }

  // ---- 2. the look-up
  function stepTwo() {
    const r = s.run; const running = r?.status === 'running';
    const where = s.countryName || 'your country';
    const num = numbering();
    // what will happen, in sight: what goes to web search, and who gets the text of the pages read
    const blocks = [withHint(head(2), 'Your agent looks your company up on this PC. The model on this PC does each step; an online model works in a step only after you read what that step sends and say yes, and never a paid model unless Paid model calls is on. It reads pages only through the desk\'s own reader, so your website rules, Offline and Panic apply. No message goes to any person, and nothing is saved until you press Keep.'),
      h('div', { class: 'co-lines' }, line('slow', 'globe', 'Searches go to web search'), line('slow', 'eye', 'Online models get the page text'))];
    // the plan before a run; the same three parts with their one status once it ran
    if (!r) blocks.push(h('ol', { class: 'co-plan' },
      planRow('Your own site', s.budgets.site), planRow(`Your competitors in ${where}`, s.budgets.competitors), planRow('Your market', s.budgets.market)));
    blocks.push(stepChoices());
    // what stands in the way, each with its own line and a way on
    const block = !s.online ? 'The desk is offline, so it cannot read web pages. Switch Online on in the top bar, then come back.'
      : s.halted ? 'Everything is stopped. Press Resume in the top bar first.'
      : !s.modelReady ? 'No model is ready: there is no model on this PC and no free model is switched on.'
      : !s.settings.name && !s.settings.site ? 'Write your company name in step 1 first, and save it.' : '';
    const go = ib('search', r && !running ? 'Research my company again' : 'Research my company', { id: 'co-go', kind: 'tint', disabled: running || !!block, onClick: async () => {
      go.disabled = true;
      try { await ui.api(API + 'research', { body: {} }); open = 2; toast('Your agent is looking up your company. You can watch it here or in Tasks.', 'ok', 7000); await again(); }
      catch (e) { toast(e.message, 'err', 9000); go.disabled = false; }
    } });
    const stop = running ? ib('stop', 'Stop', { kind: 'ghost', onClick: async () => { stop.disabled = true; try { await ui.api(API + 'stop', { body: {} }); toast('Stopped.', 'ok'); await again(); } catch (e) { toast(e.message, 'err'); stop.disabled = false; } } }) : null;
    const waiting = waitingIn(s, GROUPS_OF[2]);
    // what a new look-up does to the findings still waiting is not in the state the desk gives the page, so it is said
    // carefully, behind the "i" (run.replaces)
    blocks.push(h('div', { class: 'co-row' }, go, stop, ui.hint(`You can also watch it or stop it in Tasks.${r && !running && waiting ? ' A new look-up can replace findings that still wait here.' : ''} Each finding shows the page it came from, the day it was read and the words found there; a price, address or phone number no page said is never written.`, { title: 'While it runs' })));
    if (block) blocks.push(note('warning', block, !s.modelReady && s.online && !s.halted ? ib('models', 'Open Models', { kind: 'ghost sm', onClick: () => ui.go('models') }) : null));
    if (r) {
      const more = (st) => [st.line, took(st.ms), usedWords(st.used)].filter(Boolean).join(' · ');
      // a look-up that ended with every part done is one short result row: when it finished, and its parts (what each did
      // is their hover text and name); otherwise a row each, with why a part stopped, failed or was skipped in sight
      // (the parts are not controls: what each did is one "i" on the row, not a tab stop each)
      if (r.status === 'done' && r.steps.every((st) => st.status === 'done')) blocks.push(h('div', { class: 'co-sum', role: 'status', 'aria-live': 'polite' },
        h('span', { class: 'co-si', 'aria-hidden': 'true' }, ui.icon('check')), h('span', { class: 't' }, `Finished ${ui.fmt.when(r.updated)}`),
        ui.hint(r.steps.map((st) => `${st.title}: ${more(st)}.`).join(' '), { title: 'What each part did' }),
        ...r.steps.map((st) => h('span', { class: 'co-chip co-part', 'data-status': st.status, title: more(st) }, ui.icon('check'), h('span', null, st.title)))));
      else blocks.push(h('ol', { class: 'co-run', 'aria-live': 'polite' }, ...r.steps.map((st) => {
        const why = ['failed', 'skipped', 'held'].includes(st.status) || st.status === 'running';
        // a look-up that was stopped says so once (its row in the list): a part that stopped with it carries no chip
        const ended = st.status === 'stopped' && (r.status === 'stopped' || r.status === 'interrupted');
        return h('li', { class: 'co-st', 'data-status': st.status, title: why ? null : more(st) || null },
          h('span', { class: 'co-si', 'aria-hidden': 'true' }, ui.icon(st.status === 'done' ? 'check' : st.status === 'failed' ? 'warning' : st.status === 'stopped' || st.status === 'skipped' ? 'stop' : st.status === 'running' ? 'clock' : st.status === 'held' ? 'wait' : 'minus')),
          h('span', { class: 't' }, st.title),
          why || st.status === 'done' ? h('span', { class: 's' }, st.line) : h('span', { class: 'grow' }),
          ended ? null : ui.chip(STATUS_WORDS[st.status] || st.status, { kind: STATUS_KIND[st.status] || 'idle', dot: st.status === 'running' }));
      })));
      if (r.status === 'needs_site') blocks.push(pickSite(r));
      if (r.status === 'done' && !waiting) blocks.push(h('p', { class: 'co-done', role: 'status' }, ui.icon('check'), 'Nothing waits', ui.hint('Every finding was kept or dropped, or none could be checked on its page.', { title: 'Nothing waits' })));
      if (r.status === 'stopped' && waiting) blocks.push(note('wait', 'What was found before it stopped waits below.'));
      if (r.status === 'interrupted') blocks.push(note('stop', 'The desk was closed while it ran. Press Research my company to run it again.'));
    }
    for (const g of s.groups.filter((x) => GROUPS_OF[2].includes(x.id) && x.findings.length)) blocks.push(findingsBlock(ui, g, { onChange: again, num, chatLabel: s.chat?.label }));
    return card({ class: 'co-step', 'data-step': '2' }, ...blocks);
  }
  /** One part of the look-up before it runs: its name, and what it reads behind its "i". */
  function planRow(name, budget) { return h('li', { class: 'co-st' }, h('span', { class: 'co-si', 'aria-hidden': 'true' }, ui.icon('globe')), h('span', { class: 't' }, name), h('span', { class: 'grow' }), ui.hint(budget[0].toUpperCase() + budget.slice(1) + '.', { title: name })); }
  /** Who works in each look-up step: the model on this PC (the default) or one online model, chosen after reading exactly
   *  what that step sends (its own card). One compact row per step; with no model on this PC a step without a yes is held. */
  function stepChoices() {
    const all = s.steps || { market: s.market };
    const rows = MODEL_STEPS.filter(([id]) => all[id]).map(([id, label, elId]) => modelRow(id, label, elId, all[id]));
    const held = MODEL_STEPS.some(([id]) => all[id]?.held);
    return h('div', { class: 'co-market' }, ...rows,
      held ? h('div', { class: 'co-lines', role: 'status' }, line('slow', 'wait', 'No model here: steps wait')) : null,
      all.market?.none ? note('info', all.market.none) : null);
  }
  function modelRow(id, label, elId, M) {
    const pcWord = M.local === false ? 'This PC (no model here)' : 'This PC';
    const sel = h('select', { id: elId, 'aria-label': label }, h('option', { value: 'pc' }, pcWord),
      ...M.choices.map((c) => h('option', { value: c.key }, `${c.label}, online, ${c.paid ? 'paid' : 'free'}`)));
    sel.value = M.where === 'online' && M.chosen ? M.chosen.key : 'pc';
    const before = sel.value;
    sel.addEventListener('change', async () => {
      const c = M.choices.find((x) => x.key === sel.value);
      try {
        // the card shows the exact sentence the desk stores with the yes; the server takes the yes only with that sentence
        if (c && !(await ui.confirm(c.sent, { ok: 'Use it for this step', title: `An online model: ${label.replace(/ by$/, '')}` }))) { sel.value = before; toast('Nothing changed.', 'ok'); return; }
        const r = await ui.api(API + 'market-model', { body: c ? { step: id, where: 'online', key: c.key, sent: c.sent } : { step: id, where: 'pc' } });
        toast(r.said, 'ok', 8000); await again();
      } catch (e) { toast(e.message, 'err', 9000); sel.value = before; await again(); }
    });
    const goneWhy = M.goneWhy === 'offline' ? 'The desk is offline, so it is not used now.'
      : M.goneWhy === 'hosts' ? `The hosts behind ${M.chosen?.label || 'it'} have changed since you chose it, so it is not used. Choose it again to read who gets the text now.`
      : M.goneWhy === 'changed' ? 'What this step sends has changed since you chose it, so it is not used. Choose it again to read it.'
      : 'It cannot be used now.';
    const online = M.where === 'online' && M.chosen;
    const hint = online ? `Chosen ${ui.fmt.when(M.at)}: ${M.chosen.label} gets what this step sends. Every line is still checked against its page.`
      : M.gone && M.chosen ? `You chose ${M.chosen.label} ${ui.fmt.when(M.at)}. ${goneWhy}`
      : M.held ? 'There is no model on this PC, so this step waits until you choose an online model and read what it sends.'
      : 'The model on this PC does this step.';
    const icon = online ? 'eye' : M.gone || M.held ? 'wait' : 'chip';
    return h('div', { class: 'co-mk', 'data-model-step': id, 'data-where': online ? 'online' : M.held ? 'held' : 'pc' },
      h('span', { class: 'co-si', 'aria-hidden': 'true' }, ui.icon(icon)), h('label', { for: elId, class: 't' }, label),
      ui.hint(hint, { title: label }), h('span', { class: 'grow' }), sel);
  }
  function pickSite(r) {
    const list = r.candidates || [];
    const pick = (body) => async () => { try { await ui.api(API + 'pick', { body }); toast(body.none ? 'Going on without a site.' : `Saved ${body.site} as your website. Your agent reads it now.`, 'ok'); await again(); } catch (e) { toast(e.message, 'err'); } };
    return h('div', { class: 'co-sites' },
      h('div', { class: 'co-gh' }, h('h4', null, list.length ? 'Is one of these yours?' : 'No site was found'),
        ui.hint(list.length ? `No website was given, so the desk searched for "${r.name}" in ${s.countryName || 'your country'}. Nothing was read yet.` : `No site was found for "${r.name}". Write your website in step 1, or go on without one.`, { title: 'Your website' })),
      ...list.map((c) => h('div', { class: 'co-f' }, h('div', { class: 'co-txt' }, h('span', { class: 'co-claim' }, c.title), h('div', { class: 'co-src' }, h('span', { class: 'co-chip' }, ui.icon('globe'), h('span', null, c.site)))),
        h('div', { class: 'co-acts' }, ib('check', 'This is mine', { kind: 'ghost sm', onClick: pick({ site: c.site }) })))),
      h('div', { class: 'co-row' }, ib('close', list.length ? 'None of these' : 'Go on without a site', { kind: 'quiet sm', onClick: pick({ none: true }) }),
        ui.hint('Without a site, your agent looks up competitors and your market from what you wrote in What you do.', { title: 'Without a site' })));
  }

  // ---- 3. the owner's own files: read on this PC, one model pass each, findings with the file and the place
  function stepThree() {
    const F = s.files; const W = F.words; const running = F.status === 'running';
    const g = s.groups.find((x) => x.id === 'files');
    const keepBox = h('input', { id: 'co-files-keep', type: 'checkbox' });
    const picker = h('input', { id: 'co-files-pick', type: 'file', multiple: true, accept: F.ext.join(','), hidden: true, tabindex: '-1', 'aria-hidden': 'true', 'aria-label': 'Choose files' });
    const busy = h('span', { class: 'sub', role: 'status', 'aria-live': 'polite' });
    const blocked = s.halted ? 'Everything is stopped. Press Resume in the top bar first.' : !s.modelReady ? 'No model is ready: there is no model on this PC and no free model is switched on.' : '';
    const add = ib('upload', 'Add files', { id: 'co-files-add', kind: running || F.files.some((f) => ['waiting', 'not_read'].includes(f.status)) ? 'ghost' : 'tint', disabled: running || !!blocked, onClick: () => picker.click() });
    // before file text leaves this PC the desk sends one card: the files and the online model; no sends nothing
    const readAsk = async (path, n) => {
      try { await ui.api(path, { body: {} }); toast(`Reading ${n === 1 ? 'your file' : `your ${n} files`} on this PC. You can watch it here or in Tasks.`, 'ok', 7000); }
      catch (e) {
        const a = e.status === 409 && e.data?.code === 'confirm' ? e.data.ask : null;
        if (!a) toast(e.message, 'err', 9000);
        else if (await ui.confirm(a.text, { ok: 'Send and read', cancel: 'Do not send', title: 'Send file text to an online model' })) {
          try { await ui.api(API + 'files/read', { body: { yes: { key: a.key, ids: a.ids } } }); toast(`Reading with ${a.label}. The text of ${a.files.length === 1 ? 'the file' : 'these files'} is sent to it.`, 'ok', 7000); } catch (e2) { toast(e2.message, 'err', 9000); }
        } else {
          try { await ui.api(API + 'files/not-online', { body: { ids: a.ids } }); toast(a.files.length === 1 ? 'Nothing was sent. The file is added but not read.' : 'Nothing was sent. The files are added but not read.', 'ok', 8000); } catch (e2) { toast(e2.message, 'err', 9000); }
        }
      }
      await again();
    };
    const startRead = (n) => readAsk(API + 'files/read', n);
    picker.addEventListener('change', async () => {
      const list = [...picker.files]; picker.value = '';
      if (!list.length) return;
      if (list.length > F.maxFiles) { toast(`Up to ${F.maxFiles} files at once. Pick ${F.maxFiles} or fewer.`, 'err', 8000); return; }
      add.disabled = true; let n = 0;
      for (const f of list) {
        if (f.size > F.maxMb * 1024 * 1024) { toast(`${f.name} is larger than ${F.maxMb} MB, so it was not added.`, 'err', 8000); continue; }
        busy.textContent = `Adding ${f.name}`;
        try { await ui.api(`${API}files/add?${new URLSearchParams({ name: f.name, keep: keepBox.checked ? '1' : '0' })}`, { body: new Blob([f], { type: 'application/octet-stream' }) }); n++; }
        catch (e) { toast(e.message, 'err', 9000); }
      }
      busy.textContent = '';
      if (!n) { toast('No file was added.', 'err'); add.disabled = false; return; }
      await startRead(n);
    });
    // the owner's choice for one file the model on this PC did not answer: a free model reads it, and its text is sent
    const askFree = (f) => { const b = btn('Ask the free model (the text of this file is sent to it)', { kind: 'ghost sm', onClick: async () => { b.disabled = true; await readAsk(`${API}files/${encodeURIComponent(f.id)}/online`, 1); } }); return b; };
    const waiting = F.files.filter((f) => ['waiting', 'not_read'].includes(f.status)).length;
    const stop = running ? ib('stop', 'Stop', { kind: 'ghost', onClick: async () => { stop.disabled = true; try { await ui.api(API + 'files/stop', { body: {} }); toast('Stopped. Files not read yet are not kept.', 'ok'); await again(); } catch (e) { toast(e.message, 'err'); stop.disabled = false; } } }) : null;
    const readNow = !running && waiting ? ib('play', waiting === 1 ? 'Read the file' : `Read the ${waiting} files`, { kind: 'tint', disabled: !!blocked, onClick: () => startRead(waiting) }) : null;
    const clear = !running && F.files.length && !F.files.some((f) => f.status === 'waiting') ? ib('close', 'Clear list', { kind: 'quiet sm', onClick: async () => { try { await ui.api(API + 'files/clear', { body: {} }); await again(); } catch (e) { toast(e.message, 'err'); } } }) : null;
    // where the text of a file is read, as the desk says it: on this PC when a model on this PC is ready (market.local and
    // market.here), on his network when only a node there is;
    // without one, the desk asks before any text leaves this PC. Nothing is said when the desk did not say.
    const local = s.market?.local;
    const where = local === true ? (s.market?.here === false ? line('slow', 'eye', 'Read on your network') : line('live', 'chip', 'Read on this PC')) : local === false ? line('slow', 'eye', 'Asks before text goes online') : null;
    const blocks = [withHint(head(3), SLOTS.files.line),
      h('div', { class: 'co-lines' }, where, ui.hint(`${W.how} ${W.check}`, { title: 'How your files are read' })),
      // the keep choice is read when a file is added, so it comes before the button
      h('div', { class: 'co-check' }, keepBox, h('label', { for: 'co-files-keep' }, W.keep), ui.hint(W.keepWhy, { title: W.keep })),
      h('div', { class: 'co-row' }, add, picker, readNow, stop, busy, ui.hint(`${W.what} ${W.scan}`, { title: 'Which files' }))];
    if (blocked) blocks.push(note('warning', blocked, !s.modelReady && !s.halted ? ib('models', 'Open Models', { kind: 'ghost sm', onClick: () => ui.go('models') }) : null));
    else if (!s.online) blocks.push(note('offline', 'The desk is offline, so only a model on this PC can propose findings from your files.'));
    if (F.files.length) {
      blocks.push(h('ol', { class: 'co-run', 'aria-live': 'polite', 'aria-label': 'Your files' }, ...F.files.map((f) => {
        // why a file was not read stays in sight; for a read file, whether its text left this PC is in sight and the rest
        // (what was found, which model) is behind its "i"
        const why = f.status !== 'done';
        return h('li', { class: 'co-st', 'data-status': f.status, title: took(f.ms) || null },
          h('span', { class: 'co-si', 'aria-hidden': 'true' }, ui.icon('file')), h('span', { class: 't' }, f.name),
          why && f.line ? h('span', { class: 's' }, f.line) : h('span', { class: 'grow' }),
          !why ? (f.local === false ? line('slow', 'eye', f.yes ? 'Sent online after your yes' : 'Text went online') : f.here === true ? line('live', 'chip', 'Read on this PC') : f.here === false ? line('slow', 'eye', 'Read on your network') : null) : null,
          !why && f.line ? ui.hint([f.line, took(f.ms)].filter(Boolean).join(' · '), { title: f.name }) : null,
          f.status === 'local_failed' && !running ? askFree(f) : null,
          ui.chip(FILE_STATUS[f.status] || f.status, { kind: FILE_KIND[f.status] || 'idle', dot: f.status === 'reading' }));
      })), clear ? h('div', { class: 'co-row' }, clear) : null);
      if (F.status === 'done' && !(g?.findings.length)) blocks.push(h('p', { class: 'co-done', role: 'status' }, ui.icon('check'), 'Done. Nothing from your files waits.'));
    }
    if (g && g.findings.length) blocks.push(findingsBlock(ui, g, { onChange: again, chatLabel: s.chat?.label }));
    return card({ class: 'co-step', 'data-step': '3' }, ...blocks);
  }

  // ---- 4. the AI chat the owner already uses: two prompts to copy, his paste split by the desk's own headings
  function stepFour() {
    const C = s.chat; const named = !!s.settings.name;
    const g = s.groups.find((x) => x.id === 'chat');
    const copyText = async (ta) => {
      try { await navigator.clipboard.writeText(ta.value); return true; }
      catch { try { ta.focus(); ta.select(); return document.execCommand('copy'); } catch { return false; } }
    };
    const box = (key, id, what) => {
      const p = C.prompts[key];
      const ta = h('textarea', { class: 'co-prompt', readonly: true, 'aria-label': `The prompt ${p.title}` }); ta.value = p.text;
      const copy = btn([ui.icon('copy'), 'Copy'], { id, kind: 'ghost sm', title: `Copy the prompt ${p.title}`, disabled: !named, onClick: async () => { const ok = await copyText(ta); toast(ok ? 'Copied. Paste it into the AI chat you already use.' : 'The desk could not copy it. Select the text in the box and copy it yourself.', ok ? 'ok' : 'err', 7000); } });
      return h('div', { class: 'co-pbox' }, h('div', { class: 'co-gh' }, h('h4', null, p.title), ui.hint(what, { title: p.title }), h('span', { class: 'grow' }), copy), ta);
    };
    const paste = h('textarea', { id: 'co-chat-paste', class: 'co-paste', maxlength: String(C.maxChars), 'aria-label': 'Paste its answer here' }); paste.value = draft;
    const left = h('span', { class: 'sub', 'aria-live': 'polite' }); const count = () => { left.textContent = `${paste.value.length.toLocaleString('en')} of ${C.maxChars.toLocaleString('en')} characters`; };
    paste.addEventListener('input', () => { draft = paste.value; count(); }); count();
    const read = ib('check', 'Read it', { id: 'co-chat-read', kind: 'tint', onClick: async () => {
      if (!paste.value.trim()) { toast('Paste the answer from your other AI chat first.', 'err'); return; }
      read.disabled = true;
      try { const r = await ui.api(API + 'chat/read', { body: { text: paste.value } }); toast(r.said, r.count || !r.followed ? 'ok' : 'err', 9000); draft = ''; await again(); }
      catch (e) { toast(e.message, 'err', 9000); read.disabled = false; }
    } });
    return card({ class: 'co-step', 'data-step': '4' }, withHint(head(4), C.words.intro),
      h('div', { class: 'co-lines' }, line('live', 'shield', 'You paste it yourself'), line('slow', 'eye', 'The prompt holds name, site, country'), ui.hint(C.words.holds, { title: 'What the prompt holds' })),
      named ? null : note('warning', 'Write your company name in step 1 first, and save it. The prompts use it.'),
      // the points read from his paste come first once there are any: they are what waits for him
      g && g.findings.length ? findingsBlock(ui, g, { onChange: again, chatLabel: C.label }) : null,
      h('div', { class: 'co-pboxes' },
        box('know', 'co-chat-know', 'It writes what it knows about your company under the desk\'s headings, and "not sure" where it does not know.'),
        box('interview', 'co-chat-interview', 'It asks you up to ten short questions, one at a time, then writes the summary under the same headings.')),
      h('div', { class: 'co-gh' }, h('label', { for: 'co-chat-paste' }, h('h4', null, 'Paste its answer here')), ui.hint(C.words.read, { title: 'Reading the answer' })),
      paste, h('div', { class: 'co-row' }, read, left));
  }

  // ---- 5. the company file
  function stepFive() {
    const d = s.doc || {};
    const docLine = d.state === 'written' ? `Updated ${ui.fmt.when(d.at)}` : d.state === 'writing' ? 'Being written now'
      : d.state === 'refused' ? 'Not written: you said no when the desk asked. It is written again the next time you keep or remove a line.'
      : d.state === 'failed' ? `Could not be written: ${d.why || 'the Files module did not answer'}.` : d.state === 'off' ? 'Files is off, so it is not written. Switch Files on in Settings, Modules.' : 'Written the first time you keep a line';
    const openBtn = ib('open', 'Open the document', { kind: 'tint', disabled: d.state !== 'written', onClick: () => ui.openFile(s.doc.path) });
    const groups = [...new Set(s.kept.map((f) => f.group))];
    const num = numbering();
    const remove = async (f, b) => { b.disabled = true; try { const r = await ui.api(`${API}kept/${encodeURIComponent(f.id)}/remove`, { body: {} }); toast(r.said.join(' '), 'ok', 8000); await again(); } catch (e) { toast(e.message, 'err'); b.disabled = false; } };
    const file = h('article', { class: 'co-doc' },
      h('div', { class: 'co-dochead' }, h('span', { class: 'co-docic', 'aria-hidden': 'true' }, ui.icon('doc')),
        h('div', { class: 'co-docw' }, h('span', { class: 'co-path' }, s.doc.path), h('span', { class: 'co-docst ' + (['failed', 'refused', 'off'].includes(d.state) ? 'bad' : ''), role: 'status' }, docLine)),
        h('span', { class: 'grow' }), openBtn),
      ...(s.kept.length ? groups.map((g) => {
        const rows = s.kept.filter((f) => f.group === g); const un = uncheckedAll(rows);
        return h('div', { class: 'co-group' }, h('div', { class: 'co-gh' }, h('h4', null, (s.groups.find((x) => x.id === g)?.title) || g), h('span', { class: 'co-n', 'aria-label': `${rows.length} kept` }, String(rows.length)), un ? notChecked(ui) : null),
          ...rows.map((f) => { const b = ui.iconBtn('bin', 'Remove', { kind: 'sm', onClick: () => remove(f, b) }); b.setAttribute('aria-label', `Remove: ${String(f.line).slice(0, 80)}`); return findingRow(ui, f, { num, chatLabel: s.chat?.label, acts: [b], groupUnchecked: un }); }));
      }) : [ui.empty('Nothing kept yet', 'doc')]));
    return card({ class: 'co-step', 'data-step': '5' }, withHint(head(5), 'Everything you kept, each line with where it came from. It is also one document, "Your company.md", in the Knowledge folder, so every agent that can open your files can read it. Kept lines are also in Memory.'),
      file, watchRow());
  }
  /** One button when a competitor is kept: open the weekly competitor watch with them filled in. Nothing is scheduled by it. */
  function watchRow() {
    const W = s.watch || {}; if (!W.count) return null;
    if (!W.playbook) return note('info', 'Playbooks is off, so the weekly competitor watch cannot be opened. Switch Playbooks on in Settings, Modules.');
    return h('div', { class: 'co-row co-watch', 'data-apd': 'company-watch' },
      ib('calendar', 'Watch these competitors every week', { kind: 'ghost', onClick: () => { location.hash = '#/playbooks?open=competitor-watch'; } }),
      line('live', 'shield', 'Nothing is scheduled by this'),
      ui.hint(`This opens the playbook Weekly competitor watch with the ${W.count === 1 ? 'competitor' : W.count + ' competitors'} you kept filled in, each with its site and the page that named it. The watch runs only when you press Run now there, or after you set a schedule on the Playbooks page. A competitor you remove here leaves the list the next time you open or run it.`, { title: 'Weekly competitor watch' }));
  }

  if (!(await load())) return;
  paint();
  let timer = null;
  ui.on('company', () => { clearTimeout(timer); timer = setTimeout(again, 250); });
  // what was typed and not saved, and the step picked, do not outlive the visit
  ui.onLeave(() => { clearTimeout(timer); typed = null; open = null; });
}

export const pages = { company: { title: 'Your company', render: renderPage, unmount() {} } };
