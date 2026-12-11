// The Research page (template t2, conversation): Deep research, Council and Swarm as capsule tabs; the ask is ONE composer
// at the foot of the column (the question, the choices that change cost and time, one tinted start); the work and the
// result sit in the same column above it; earlier work is a slim list beside it at wide widths, behind "history" at
// narrow ones. The column and the list are placed as one centred pair, so the head stays put on every tab; the Council
// panel takes the width of the pair. The look is ./ui.css, every rule under #view.researchv.
// a run the owner stopped is not a failure: it is said in the quiet colour, red is kept for failed and interrupted
const STATUS = { running: ['Working', 'run'], waiting: ['Waiting for you', 'slow'], done: ['Ready', 'live'], failed: ['Failed', 'fail'], stopped: ['Stopped', 'off'], interrupted: ['Interrupted', 'fail'] };
// the steps of a deep research, at the progress where deep.js starts each one; the row that is working says the desk's own step
const STAGES = [[0, 'Plan'], [0.08, 'Search the web'], [0.22, 'Read pages'], [0.55, 'Pick passages'], [0.63, 'Write the report'], [0.88, 'Check sources'], [0.92, 'Save files']];
const WIDE = '(min-width: 1280px)';
// ready asks for an empty Research page: each fills Chat's box (kit.readyAsks); market questions that need web search
const RESEARCH_ASKS = [
  { icon: 'research', label: 'Size a market', needs: 'search', text: 'How big is the market for e-bike rentals in Lisbon, Nairobi and Melbourne, and who are the three largest players in each? Cite the pages you read.' },
  { icon: 'globe', label: 'Compare two markets', needs: 'search', text: 'Compare the market for plant-based snacks in Brazil and South Korea: demand, usual prices and the main sellers, with a source for each point.' },
  { icon: 'search', label: 'Find what changed', needs: 'search', text: 'What changed in the home solar market in Germany, Mexico and Kenya over the last year? List each change with the page that says it.' },
];
let cleanup = [];

function css() {
  if (typeof document !== 'undefined' && !document.getElementById('research-look-css')) document.head.append(Object.assign(document.createElement('link'), { id: 'research-look-css', rel: 'stylesheet', href: '/modules/research/ui.css' }));
}

export const pages = {
  research: {
    title: 'Research',
    async render(view, ui, route) {
      const { h } = ui;
      css(); view.classList.add('researchv');
      const parts = route?.parts || [];
      const tabIndex = parts[0] === 'council' ? 1 : parts[0] === 'swarm' ? 2 : 0;
      const tabs = ui.tabs([{ label: 'Deep research', icon: 'research' }, { label: 'Council', icon: 'council' }, { label: 'Swarm', icon: 'swarm' }], tabIndex, (o, i) => ui.go('research', ['', 'council', 'swarm'][i]));
      tabs.setAttribute('aria-label', 'Kind of research');
      const tools = h('div', { class: 'rs-tools' }, searchChip(ui));
      const body = h('div', { class: 'rs-body' });
      const main = h('div', { class: 'rs-main' + (tabIndex === 1 ? ' rs-wide' : '') }, h('div', { class: 'rs-head' }, ui.pageTitle('Research'), tabs, h('span', { class: 'grow' }), tools), body);
      view.replaceChildren(main);
      if (tabIndex === 1) return councilTab(ui, body);
      if (tabIndex === 2) return swarmTab(ui, view, body, tools, parts[1]);
      return deepTab(ui, view, body, tools, parts[0]);
    },
    unmount() { for (const f of cleanup.splice(0)) { try { f(); } catch {} } },
  },
};

/** Open and close a pop-over from its button; Escape closes it (focus back on its button) and on a press outside it. */
function popover(button, pop, { active = () => true, onOpen } = {}) {
  const onKey = (e) => { if (e.key === 'Escape' && !pop.hidden && active()) { e.preventDefault(); e.stopImmediatePropagation(); close(true); } };
  const onDown = (e) => { if (!pop.hidden && active() && !button.contains(e.target) && !pop.contains(e.target)) close(); };
  const close = (focus) => { pop.hidden = true; button.setAttribute('aria-expanded', 'false'); if (focus === true) button.focus({ preventScroll: true }); };
  const open = () => { pop.hidden = false; button.setAttribute('aria-expanded', 'true'); onOpen?.(); };
  button.addEventListener('click', (e) => { e.stopPropagation(); if (pop.hidden) open(); else close(); });
  document.addEventListener('keydown', onKey, true); document.addEventListener('pointerdown', onDown, true);
  cleanup.push(() => { document.removeEventListener('keydown', onKey, true); document.removeEventListener('pointerdown', onDown, true); });
  return { open, close };
}

/** The web search services as one chip (its state said once); each service's last real outcome and Check now in its pop-over. */
function searchChip(ui) {
  const { h } = ui;
  const word = h('span', null, 'Search');
  const b = h('button', { type: 'button', class: 'chip plain rs-sch', 'aria-expanded': 'false', 'aria-controls': 'rs-search-pop', title: 'Web search services' }, ui.icon('globe'), word);
  const list = h('div', { class: 'rs-plist' });
  const pop = h('div', { class: 'rs-pop', id: 'rs-search-pop', role: 'group', 'aria-label': 'Web search services', hidden: true }, h('div', { class: 'rs-ph' }, ui.icon('globe'), 'Web search'), list);
  popover(b, pop);
  const set = (text, kind) => { word.textContent = text; b.className = 'chip rs-sch ' + kind; };
  async function fill(probe = false) {
    set('Checking search…', 'plain');
    let s; try { s = await ui.api('m/search/status' + (probe ? '' : '?cached=1')); } catch { set('Search', 'plain'); list.replaceChildren(); return; }
    if (s.offline) { set('Search offline', 'stop'); const o = ui.statusChip('Offline', 'fail'); o.title = s.note || ''; list.replaceChildren(o); return; }
    // each line is the provider's last real outcome: works, failing since a time, or not tried yet
    const pill = (p) => { const el = p.state === 'works' ? ui.statusChip(`${p.label}: works`, 'live')
      : p.state === 'failing' ? ui.statusChip(`${p.label}: failing since ${ui.fmt.when(p.since)} (${/bot check/.test(p.note) ? 'bot check' : p.note})`, 'fail')
      : ui.statusChip(p.label, 'off');
      el.title = p.state === 'works' || p.state === 'failing' ? p.note || '' : 'Press Check now.';
      // today, in the owner's zone: how many asks it answered, bot checks counted apart
      const d = s.today?.byProvider?.[p.id];
      if (d?.asked) el.append(` · answered ${d.answered} of ${d.asked} today` + (d.botCheck ? `, ${d.botCheck} bot check${d.botCheck === 1 ? '' : 's'}` : ''));
      return el; };
    const live = (s.providers || []).filter((p) => p.configured);
    const off = (s.providers || []).filter((p) => !p.configured);
    const offEl = off.length ? ui.statusChip(`${off.length} not set up`, 'off') : null;
    if (offEl) offEl.title = off.map((p) => `${p.label}: ${p.note || 'not set up'}`).join('\n');
    list.replaceChildren(...[...live.map(pill), offEl, ui.btn([ui.icon('retry'), 'Check now'], { kind: 'ghost sm', onClick: () => fill(true).catch((e) => ui.toast(e.message, 'err')) }), guideStrip(ui, s.guide)].filter(Boolean));
    if (live.some((p) => p.state === 'works')) set('Search works', 'live');
    else if (live.some((p) => p.state === 'failing')) set('Search failing', 'stop');
    else set('Search', 'plain');
  }
  fill().catch(() => {});
  return h('div', { class: 'rs-popw' }, b, pop);
}

/** Keyless search answered little today: three steps to a free search key of the owner's choosing, in his own browser.
 *  Nothing is signed up for him; each service says its own free note. */
export function guideStrip(ui, guide) {
  const list = guide?.services || []; if (!list.length) return null;
  const { h } = ui;
  const pick = h('select', { 'aria-label': 'Search service' }, ...list.map((x) => h('option', { value: x.id }, x.free ? `${x.name} · ${x.free}` : x.name)));
  const cur = () => list.find((x) => x.id === pick.value) || list[0];
  const sign = h('a', { class: 'btn ghost sm', target: '_blank', rel: 'noopener noreferrer', 'data-step': '1' }, ui.icon('open'), '1 Open sign-up');
  const paste = ui.btn([ui.icon('key'), '2 Paste the key'], { kind: 'ghost sm', 'data-step': '2', onClick: () => { location.hash = '#/models?open=' + encodeURIComponent('svc:' + cur().id); } });
  const tryIt = ui.btn([ui.icon('play'), '3 Try it'], { kind: 'ghost sm', 'data-step': '3', onClick: async () => {
    const x = cur(); if (!x.keyId) return;
    try { const r = await ui.api(`m/models/services/${encodeURIComponent(x.id)}/keys/${encodeURIComponent(x.keyId)}/test`, { method: 'POST' }); ui.toast(r.ok ? 'It answered.' : `It did not answer: ${r.error || 'no reason was given.'}`, r.ok ? 'ok' : 'err'); }
    catch (e) { ui.toast(ui.plainError(e), 'err'); }
  } });
  const set = () => { const x = cur(); if (x.signup) sign.href = x.signup; else sign.removeAttribute('href'); tryIt.disabled = !x.keyId; tryIt.title = x.keyId ? x.spends || '' : 'Paste the key first.'; };
  pick.addEventListener('change', set); set();
  return h('div', { class: 'rs-guide', 'data-apd': 'search-guide', role: 'group', 'aria-label': 'A free search key' }, ui.section('A free search key'), pick, sign, paste, tryIt);
}

const bubble = (ui, text) => ui.h('div', { class: 'rs-ask' }, text);
/** The started time in the owner's zone and the minutes since. */
const since = (ui, iso) => { const t = Date.parse(iso); if (!Number.isFinite(t)) return ''; const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return `${ui.fmt.time(iso)} · ${m} min`; };
const stopBtn = (ui, jobId) => ui.btn([ui.icon('stop'), 'Stop'], { kind: 'ghost sm', onClick: () => ui.api('m/research/stop/' + jobId, { method: 'POST' }).catch((e) => ui.toast(e.message, 'err')) });
/** " [3]" -> <sup>3</sup> right after its value, digits only, after the kit has escaped everything; "(not checked ...)" as the
 *  desk wrote it, in a quiet style. */
function cite(el) { el.innerHTML = el.innerHTML.replace(/ *\[(\d{1,3})\]/g, '<sup>$1</sup>').replace(/<i>(\(not checked[^<]*\))<\/i>/g, '<i class="nc">$1</i>'); return el; }
/** The numbered sources as chips that open their page; the name read out starts with what the chip shows. The supporting
 *  passages are in the full report (the Sources "i" says so), not in a tooltip only a mouse can reach. */
function sourceChips(ui, sources) {
  const { h } = ui;
  return h('div', { class: 'rs-srcs' }, ...sources.map((s) => { const shown = (s.host || hostOf(s.url) || s.title || '') + (s.kind === 'pdf' ? ' · PDF' : '');
    return h('a', { class: 'chip rs-src', href: s.url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `${s.n}, ${shown}${s.title && s.title !== shown ? ': ' + s.title : ''}, opens the page`, title: s.title || null },
      h('span', { class: 'k' }, String(s.n)), h('span', { class: 'hn' }, shown)); }));
}

/** Earlier work: a slim list beside the column at wide widths; below them a pop-over behind the history button, which takes
 *  focus to the open row. With nothing earlier the list shows only its label (the column says it is empty, once). */
function sideList(ui, view, tools, label) {
  const { h } = ui;
  const listEl = h('div', { class: 'nrows' });
  const side = h('aside', { class: 'rs-side', id: 'rs-side', 'aria-label': label }, ui.section(label), listEl);
  const histBtn = ui.iconBtn('history', label, { 'aria-expanded': 'false', 'aria-controls': 'rs-side' });
  tools.append(histBtn); view.append(side);
  const pop = popover(histBtn, side, { active: () => side.classList.contains('pop'), onOpen: () => (side.querySelector('.nrow[aria-current]') || side.querySelector('.nrow'))?.focus({ preventScroll: true }) });
  const mq = window.matchMedia ? window.matchMedia(WIDE) : null;
  let some = false;
  const fit = () => { const wide = !mq || mq.matches; histBtn.hidden = wide || !some; side.classList.toggle('pop', !wide); if (wide) side.hidden = false; else pop.close(); };
  fit(); mq?.addEventListener?.('change', fit); cleanup.push(() => mq?.removeEventListener?.('change', fit));
  return {
    paint(rows) { some = rows.length > 0; listEl.replaceChildren(...rows); fit(); },
    picked() { if (side.classList.contains('pop')) pop.close(); },
  };
}
const rowStatus = (ui, r) => r.status === 'done' ? ui.h('span', { class: 'st' }, ui.fmt.when(r.created)) : ui.statusChip(...(STATUS[r.status] || ['', 'off']));

// ---------------- Deep research
async function deepTab(ui, view, body, tools, pickId) {
  const { h } = ui;
  const input = h('input', { type: 'text', placeholder: 'What should I research in depth?', 'aria-label': 'Research question' });
  const start = async () => {
    const q = input.value.trim(); if (!q) return input.focus();
    try { const r = await ui.api('m/research/deep', { body: { question: q } }); ui.toast('Deep research started'); ui.go('research', r.reportId); }
    catch (e) { ui.toast(e.message, 'err'); }
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') start(); });
  const col = h('div', { class: 'rs-col' });
  const feed = h('div', { class: 'rs-feed' }, col);
  const dock = h('div', { class: 'rs-dock' },
    h('div', { class: 'rs-compose' }, ui.icon('research'), input, ui.btn([ui.icon('play'), 'Start research'], { kind: 'tint', title: 'Start research', onClick: start })),
    h('div', { class: 'rs-under' },
      ui.chip('Many model calls, slower', { kind: 'idle', icon: 'clock' }),
      ui.hint('It plans, searches, reads many pages and checks each claim against its page. You can close this window; the work goes on.', { title: 'Deep research' }),
      h('span', { class: 'grow' }), ui.safety('Your question goes to web search', 'slow', 'globe')));
  body.replaceChildren(feed, dock);

  // earlier research: a side column at wide widths, a pop-over behind the history button at narrow ones
  const side = sideList(ui, view, tools, 'Earlier research');
  let list = (await ui.api('m/research/reports')).reports;
  let current = pickId || list[0]?.id || null;
  const paintList = () => side.paint(list.map((r) => ui.row({ name: r.title || r.question, status: rowStatus(ui, r), current: r.id === current, title: r.question,
    onClick: () => { side.picked(); ui.go('research', r.id); } })));
  paintList();

  let tick = null;
  async function paint() {
    clearInterval(tick); tick = null;
    if (!current) { col.dataset.rsStatus = ''; col.replaceChildren(ui.empty('Ask a question to start', 'research'), ...(list.length ? [] : [ui.readyAsks?.(RESEARCH_ASKS, { ui })].filter(Boolean))); return; }
    let r; try { r = await ui.api('m/research/reports/' + encodeURIComponent(current)); } catch (e) { col.replaceChildren(ui.empty(ui.plainError(e), 'warning')); return; }
    col.dataset.rsStatus = r.status || '';
    const items = [bubble(ui, r.question)];
    if (r.status === 'running' || r.status === 'waiting') items.push(runCard(r));
    if (r.markdown) items.push(reportCard(r));
    else if (r.status !== 'running' && r.status !== 'waiting') items.push(endCard(r));
    col.replaceChildren(...items);
  }
  function runCard(r) {
    const company = /^Company brief: /.test(r.question || '');
    const now = STAGES.reduce((k, [p], i) => ((r.progress || 0) >= p ? i : k), 0);
    const row = (label, state, status) => h('li', { class: 'rs-step ' + state },
      h('span', { class: 'si' }, state === 'done' ? ui.icon('check', { label: 'Done' }) : state === 'now' ? ui.spinner() : h('span', { class: 'dot', 'aria-hidden': 'true' })),
      h('span', { class: 'nm' }, label), h('span', { class: 'st', role: state === 'now' ? 'status' : null }, status || ''));
    const steps = company ? [row('Read and write', 'now', r.step)] : STAGES.map(([, label], i) => row(label, i < now ? 'done' : i === now ? 'now' : 'next', i === now ? r.step : ''));
    const when = h('span', { class: 'rs-when' }, ui.icon('clock'), h('span', null, since(ui, r.created)));
    tick = setInterval(() => { when.lastChild.textContent = since(ui, r.created); }, 30000);
    return h('section', { class: 'rs-run', 'aria-label': 'Research in progress' },
      h('div', { class: 'rs-rh' }, h('span', { class: 'rs-live' }, company ? 'Company brief' : 'Deep research'), h('span', { class: 'grow' }), when,
        ui.hint('You can close this window; the work goes on. The report opens here when it is written.', { title: 'While it works' }),
        r.jobId ? stopBtn(ui, r.jobId) : null),
      ui.meter(r.progress || 0, { live: true }),
      h('ol', { class: 'rs-steps' }, ...steps));
  }
  function reportCard(r) {
    const md = cite(ui.md(r.markdown.replace(/^# .*\n/, '').replace(/\n## Sources\n[\s\S]*?(?=\n## Left out|\n\*Written by|$)/, '\n')));   // the sources sit in the chips below
    const files = r.files || {};
    const anyFile = files.md || files.pdf || files.docx;
    return h('article', { class: 'card report rs-report' },
      h('h3', { class: 'rs-title' }, r.title || r.question),
      md,
      h('div', { class: 'rs-srch' }, h('span', { class: 'rs-lb' }, 'Sources'), r.counts ? h('span', { class: 'rs-cnt' }, `${r.counts.cited} cited · ${r.counts.read} read`) : null,
        ui.hint('Each source was read in full. Its chip opens the page; its passages are in the full report.', { title: 'Sources' })),
      r.sources?.length ? sourceChips(ui, r.sources) : h('p', { class: 'rs-none' }, r.status === 'running' ? 'Sources show when the report is written.' : 'No sources.'),
      r.uncited?.length ? h('details', { class: 'rs-also' }, h('summary', null, `Also read, not cited (${r.uncited.length})`),
        h('div', { class: 'rs-srcs' }, ...r.uncited.map((u) => h('a', { class: 'chip rs-src quiet', href: u.url, target: '_blank', rel: 'noopener noreferrer', title: u.title }, h('span', { class: 'hn' }, hostOf(u.url) || u.title))))) : null,
      r.offTopic?.length ? h('details', { class: 'rs-also rs-off' }, h('summary', null, `Read but off the question (${r.offTopic.length})`),
        h('ul', null, ...r.offTopic.map((o) => h('li', null, o.text, ' ', ...(o.sources || []).map((u) => h('a', { class: 'chip rs-src quiet', href: u.url, target: '_blank', rel: 'noopener noreferrer', title: u.title }, h('span', { class: 'hn' }, u.host || hostOf(u.url)))))))) : null,
      h('div', { class: 'rs-acts' },
        ui.btn([ui.icon('open'), 'Full report'], { kind: 'ghost sm', onClick: () => ui.modal({ title: r.title, wide: true, body: h('div', { class: 'report', style: { maxHeight: '70vh', overflow: 'auto' } }, cite(ui.md(r.markdown.replace(/^# .*\n/, '')))), actions: [{ label: 'Close' }] }) }),
        ...[['pdf', 'PDF'], ['docx', 'Word'], ['md', 'Markdown']].map(([f, label]) => ui.btn([ui.icon('download'), label], { kind: 'ghost sm', disabled: !files[f], title: files[f] ? `Workspace › ${files[f]}` : 'Not made', onClick: () => download(ui, r.id, f) })),
        r.sources?.length ? ui.btn([ui.icon('doc'), 'Cite'], { kind: 'ghost sm', title: 'BibTeX, RIS or APA', onClick: () => citeMenu(ui, r.id) }) : null,
        anyFile && ui.moduleOn('files') ? ui.btn([ui.icon('folder'), 'In Files'], { kind: 'ghost sm', title: `Workspace › ${anyFile}`, onClick: () => (ui.openFile ? ui.openFile(anyFile) : ui.go('files')) }) : null,
        h('span', { class: 'grow' }),
        r.labels?.length ? h('span', { class: 'rs-by', title: 'Models that did the work' }, ui.icon('models'), 'Models: ' + r.labels.join(', ')) : null));
  }
  function endCard(r) {
    const stopped = r.status === 'stopped';
    return h('section', { class: 'rs-run rs-end' + (stopped ? ' stopped' : '') },
      h('div', { class: 'rs-rh' }, ui.icon(stopped ? 'stop' : 'warning'), h('b', null, r.status === 'stopped' ? 'This research was stopped.' : 'This research did not finish.')),
      r.error && r.status !== 'stopped' ? h('p', { class: 'rs-why' }, r.error) : null,
      h('div', { class: 'rs-acts' }, ui.btn([ui.icon('retry'), 'Try again'], { kind: 'ghost sm', onClick: async () => { try { const x = await ui.api('m/research/deep', { body: { question: r.question } }); ui.go('research', x.reportId); } catch (e) { ui.toast(e.message, 'err'); } } })));
  }
  await paint();
  let pending = null;
  const off = ui.on('research', (e) => {
    if (e?.kind !== 'report') return;
    const i = list.findIndex((x) => x.id === e.id);
    if (i >= 0) Object.assign(list[i], { status: e.status, step: e.step, progress: e.progress, title: e.title }); else ui.api('m/research/reports').then((x) => { list = x.reports; paintList(); }).catch(() => {});
    if (e.id === current && !pending) pending = setTimeout(() => { pending = null; paint().then(() => { if (e.status !== 'running') ui.api('m/research/reports').then((x) => { list = x.reports; paintList(); }).catch(() => {}); }); }, 600);
    else paintList();
  });
  cleanup.push(off, () => clearTimeout(pending), () => clearInterval(tick));
}
/** The three citation formats of a report's sources, each downloaded as a file made on the fly. */
function citeMenu(ui, id) {
  const close = () => ui.closeModal?.();
  const b = (fmt, label) => ui.btn([ui.icon('download'), label], { kind: 'ghost sm', onClick: () => { close(); download(ui, id, fmt, 'cite'); } });
  ui.modal({ title: 'Cite', body: ui.h('div', { class: 'rs-acts' }, b('bib', 'BibTeX'), b('ris', 'RIS'), b('apa', 'APA')), actions: [{ label: 'Close' }] });
}
async function download(ui, id, fmt, kind = 'file') {
  try {
    const r = await ui.api(`/api/m/research/reports/${encodeURIComponent(id)}/${kind}/${fmt}`, { raw: true });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Could not get the file.');
    const name = (r.headers.get('content-disposition') || '').match(/filename="([^"]+)"/)?.[1] || `report.${fmt}`;
    const url = URL.createObjectURL(await r.blob()); const a = ui.h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  } catch (e) { ui.toast(e.message, 'err'); }
}

// ---------------- Council
async function councilTab(ui, body) {
  const el = ui.h('div', { class: 'stack rs-council' });
  body.replaceChildren(el);
  if (!ui.moduleOn('council')) { el.replaceChildren(ui.h('div', { class: 'offnote' }, ui.h('b', null, 'The Council is switched off.'), ui.h('span', { class: 'sub' }, 'Switch it on in Settings › Modules to let three seats argue a question and give one verdict.'))); return; }
  try {
    const panel = (await ui.moduleUi('council'))?.pages?.council;
    if (!panel?.render) throw new Error('it has no panel yet');
    await panel.render(el, ui);
    if (panel.unmount) cleanup.push(() => panel.unmount());
  } catch (e) { el.replaceChildren(ui.h('div', { class: 'offnote' }, ui.h('b', null, 'The Council could not open its panel.'), ui.h('span', { class: 'sub' }, ui.plainError(e)))); }
}

// ---------------- Swarm
async function swarmTab(ui, view, body, tools, pickId) {
  const { h } = ui;
  let n = 12;
  try { n = Number(localStorage.getItem('apd-swarm-n')) || 12; } catch {}
  const label = h('b');
  const task = h('input', { type: 'text', placeholder: 'What should the swarm do? For example: compare ten CRM tools for a small team', 'aria-label': 'Swarm job' });
  const range = h('input', { type: 'range', min: '1', max: '50', value: String(n), 'aria-label': 'Number of agents' });
  const grid = h('div', { class: 'swg' });
  const col = h('div', { class: 'rs-col' });
  const setLabel = () => { label.textContent = ui.plural(n, 'agent'); };
  const each = h('span', null, 'Each takes one part of the job.');
  ui.api('m/research/swarm-size').then((r) => { if (Number(r?.atOnce) > 0) each.textContent = `Each takes one part of the job; up to ${r.atOnce} work at once, the rest wait their turn.`; }).catch(() => {});
  let showing = null;
  const empty = () => { col.dataset.rsStatus = ''; col.replaceChildren(ui.empty('Split one big job across agents', 'swarm')); };
  range.addEventListener('input', () => { n = Number(range.value); setLabel(); try { localStorage.setItem('apd-swarm-n', String(n)); } catch {} if (!showing || showing.status !== 'running') { showing = null; empty(); } });
  const start = async () => {
    const t = task.value.trim(); if (!t) return task.focus();
    try { const r = await ui.api('m/research/swarm', { body: { task: t, agents: n } }); ui.toast(`Swarm of ${n} started`); ui.go('research', 'swarm', r.swarmId); }
    catch (e) { ui.toast(e.message, 'err'); }
  };
  task.addEventListener('keydown', (e) => { if (e.key === 'Enter') start(); });
  setLabel();
  body.replaceChildren(h('div', { class: 'rs-feed' }, col),
    h('div', { class: 'rs-dock' },
      h('div', { class: 'rs-compose' }, ui.icon('swarm'), task, ui.btn([ui.icon('play'), 'Start swarm'], { kind: 'tint', title: 'Start swarm', onClick: start })),
      h('div', { class: 'rs-under' },
        h('label', { class: 'chip idle rs-n' }, ui.icon('users'), label, range),
        ui.chip('More agents, more model calls', { kind: 'idle', icon: 'clock' }),
        ui.hint(each, { title: 'Swarm size' }),
        h('span', { class: 'grow' }), ui.safety('The job goes to web search', 'slow', 'globe'))));

  const paintTiles = (tiles) => grid.replaceChildren(...tiles.map((t) => h('div', { class: 'tile', title: t.query || '' }, h('b', null, t.agent), h('span', { class: 'tt' }, t.title),
    h('span', { class: 'td' }, t.status === 'waiting' ? 'Waiting · ' + (t.detail || '') : t.detail || t.status),
    h('div', { class: 'meter' }, h('b', { class: t.status === 'running' ? 'live' : '', style: { width: Math.round((t.progress || 0) * 100) + '%', background: t.status === 'failed' || t.status === 'stopped' ? 'var(--stop)' : t.status === 'done' ? 'var(--ok)' : null } })))));
  async function paint(id) {
    let s; try { s = await ui.api('m/research/swarms/' + encodeURIComponent(id)); } catch { return; }
    showing = s;
    col.dataset.rsStatus = s.status || '';
    const [word, kind] = STATUS[s.status] || ['', 'off'];
    const done = (s.tiles || []).filter((t) => t.status === 'done').length;
    if (s.tiles?.length) paintTiles(s.tiles); else grid.replaceChildren();
    const run = h('section', { class: 'rs-run', 'aria-label': 'The swarm' },
      h('div', { class: 'rs-rh' }, ui.statusChip(word, kind), h('span', { class: 'rs-live' }, `${done} of ${s.tiles?.length || s.agents} parts done`), h('span', { class: 'grow' }),
        // the minutes only while it runs; a finished run shows when it started
        h('span', { class: 'rs-when' }, ui.icon('clock'), h('span', null, s.status === 'running' ? since(ui, s.created) : ui.fmt.when(s.created))),
        s.status === 'running' && s.jobId ? stopBtn(ui, s.jobId) : null),
      grid);
    const items = [bubble(ui, s.task), run];
    if (s.answer) items.push(h('article', { class: 'card report rs-report' }, h('h3', { class: 'rs-title' }, 'Merged answer'), cite(ui.md(s.answer)),
      s.sources?.length ? h('div', { class: 'rs-srch' }, h('span', { class: 'rs-lb' }, 'Sources')) : null, s.sources?.length ? sourceChips(ui, s.sources) : null,
      s.label ? h('div', { class: 'rs-acts' }, h('span', { class: 'grow' }), h('span', { class: 'rs-by', title: 'The model that merged the parts' }, ui.icon('models'), 'Merged by ' + s.label)) : null));
    else if (s.error && s.status !== 'stopped') items.push(h('section', { class: 'rs-run rs-end' }, h('div', { class: 'rs-rh' }, ui.icon('warning'), h('b', null, 'The swarm did not finish.')), h('p', { class: 'rs-why' }, s.error),
      h('div', { class: 'rs-acts' }, ui.btn([ui.icon('retry'), 'Try again'], { kind: 'ghost sm', onClick: async () => { try { const x = await ui.api('m/research/swarm', { body: { task: s.task, agents: s.agents } }); ui.go('research', 'swarm', x.swarmId); } catch (e) { ui.toast(e.message, 'err'); } } }))));
    col.replaceChildren(...items);
  }
  // earlier swarms beside the column, as earlier research is on the first tab (the same list the page already reads)
  const side = sideList(ui, view, tools, 'Earlier swarms');
  let swarms = (await ui.api('m/research/swarms')).swarms || [];
  const latest = pickId || swarms[0]?.id;
  const paintList = () => side.paint(swarms.map((x) => ui.row({ name: x.task, status: rowStatus(ui, x), current: x.id === (showing?.id || latest), title: x.task,
    onClick: () => { side.picked(); ui.go('research', 'swarm', x.id); } })));
  paintList();
  if (latest) await paint(latest); else empty();
  paintList();
  let pending = null;
  const off = ui.on('research', (e) => {
    if (e?.kind !== 'swarm' || (showing && e.id !== showing.id && showing.status === 'running')) return;
    if (showing?.id === e.id && e.tiles && !e.done) { paintTiles(e.tiles); return; }
    if (!pending) pending = setTimeout(() => { pending = null; paint(e.id).then(() => ui.api('m/research/swarms')).then((x) => { if (x?.swarms) { swarms = x.swarms; paintList(); } }).catch(() => {}); }, 400);
  });
  cleanup.push(off, () => clearTimeout(pending));
}
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
