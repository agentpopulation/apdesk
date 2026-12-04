// The Companies tab for an owner who weighs up companies: a board by engagement stage, a table, filters (kind, our
// person, stage), "This week" since Monday in the owner's zone, and one page per company (brief, kinds, our person,
// team, contacts, suggestions waiting, engagement history with files, news, mail). Owner-only data; nothing here sends
// anything. A route that is not there yet (404) shows "not available yet" for its part only.

/** The same words as crm.js KIND_WORDS (a test keeps the two equal); this file runs in the browser. */
export const KIND_WORDS = { buyer: 'Buyer (customer)', seller: 'Seller (supplier)', partner: 'Partner', investor: 'Investor', competitor: 'Competitor', other: 'Other' };
export const KINDS = Object.keys(KIND_WORDS);
/** The engagement stages as crm.js ENGAGEMENT_STAGES has them, used only when the desk did not send its own (renamed) labels. */
export const ENGAGEMENT = [
  { id: 'first_talk', label: 'First talk' }, { id: 'nda', label: 'NDA' }, { id: 'mou', label: 'MoU' }, { id: 'proposal', label: 'Proposal' },
  { id: 'negotiation', label: 'Negotiation' }, { id: 'signed', label: 'Contract signed' }, { id: 'live', label: 'Live' },
  { id: 'closed_lost', label: 'Closed: lost' }, { id: 'closed_ended', label: 'Closed: ended' },
];
const CLOSED = ['closed_lost', 'closed_ended'];
/** The fixed people sentence (people-find.js PEOPLE_RULE when that file is there; these words otherwise). */
export const PEOPLE_WORDS = 'People are found only on public pages this desk read: the company\'s own pages, press pages, public filings and news. The desk does not guess mail addresses from a name, does not use services that get around a site\'s blocks, does not sign in to any network to copy its members, and does not reach inside phone apps. Each person is a suggestion: nothing is saved until you press Keep. You are responsible for contacting people lawfully.';
export const TEAM_LINE = 'Your team list is names only. They do not get access to this desk.';
const NOT_YET = 'not available yet';
const FILTER_KEY = 'apd.sales.companies';

export const COMPANIES_STYLE = `
.salesv .co-view{flex:1;min-height:0;display:flex;flex-direction:column;gap:10px;overflow:auto}
.salesv .co-filters{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.salesv .co-filters select,.salesv .co-filters input{flex:1 1 150px;min-width:0;max-width:100%}
.salesv .coboard{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(180px,1fr);gap:10px;overflow-x:auto;padding-bottom:4px;align-items:start}
.salesv .coboard .lane{display:flex;flex-direction:column;gap:8px;min-width:0}
.salesv .coboard .lane header{font-size:12.5px;color:var(--dim);display:flex;justify-content:space-between;gap:6px}
.salesv .cocard{all:unset;box-sizing:border-box;cursor:pointer;display:flex;flex-direction:column;gap:3px;padding:8px 10px;border:1px solid var(--line);border-radius:10px;background:var(--card,var(--bg));overflow-wrap:anywhere;font-size:13px}
.salesv .cocard:focus-visible,.salesv .cocard:hover{border-color:var(--accent)}
.salesv .co-kinds{display:flex;flex-wrap:wrap;gap:4px}
.salesv .co-kinds .pill{font-size:11.5px}
.salesv .co-week{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:10px}
.salesv .co-page{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:10px;align-items:start}
.salesv .co-page .card,.salesv .co-week .card{display:flex;flex-direction:column;gap:6px;min-width:0}
.salesv .co-page h4,.salesv .co-week h4{margin:0}
.salesv .co-item{font-size:13.5px;padding:4px 0;border-bottom:1px dashed var(--line);overflow-wrap:anywhere;display:flex;flex-direction:column;gap:3px}
.salesv .co-item:last-child{border-bottom:0}
.salesv .co-item q{color:var(--dim)}
.salesv .co-toggle{display:flex;flex-wrap:wrap;gap:6px}
.salesv .co-toggle button[aria-pressed=true]{border-color:var(--accent);background:var(--accent-soft)}
.salesv .co-form{display:flex;flex-wrap:wrap;gap:6px;align-items:flex-end}
.salesv .co-form > *{flex:1 1 140px;min-width:0}
.salesv .co-form select,.salesv .co-form input{width:100%;max-width:100%}
.salesv .co-head{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.salesv .co-head h3{margin:0;overflow-wrap:anywhere;min-width:0}
@media (max-width:600px){.salesv .coboard{grid-auto-flow:row;grid-auto-columns:auto;overflow:visible}}
`;

// ---------------- days in the owner's zone (pure, tested)
const pad = (n) => String(n).padStart(2, '0');
const okZone = (tz) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return tz; } catch { return undefined; } };
/** Today as YYYY-MM-DD in this zone. */
export function todayInZone(tz, at = new Date()) { return at.toLocaleDateString('en-CA', { timeZone: okZone(tz) }); }
const addDays = (day, n) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
/** { today, monday, sunday } of the week holding today, in this zone (weeks start on Monday). */
export function weekOfZone(tz, at = new Date()) {
  const today = todayInZone(tz, at); const dow = new Date(today + 'T00:00:00Z').getUTCDay();
  const monday = addDays(today, -((dow + 6) % 7));
  return { today, monday, sunday: addDays(monday, 6) };
}
/** The moment a day starts in this zone, as an ISO time (for comparing with stored read times). */
export function zoneStartIso(day, tz) {
  const z = okZone(tz); const guess = Date.parse(day + 'T00:00:00Z');
  const off = (t) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: z, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(t)).map(x => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - t; };
  let t = guess - off(guess); t = guess - off(t);
  return new Date(t).toISOString();
}

// ---------------- where a company sits, and the rows of the table (pure, tested)
/** The engagement deal that places a company: its furthest open one; with none open, its latest closed one; else none. */
export function placeOf(companyId, deals, stages = ENGAGEMENT) {
  const order = new Map(stages.map((s, i) => [s.id, i]));
  const mine = deals.filter(d => d.companyId === companyId && d.track === 'engagement');
  const open = mine.filter(d => d.open !== false && !CLOSED.includes(d.stage));
  const pick = open.length ? open.reduce((a, b) => ((order.get(b.stage) ?? -1) > (order.get(a.stage) ?? -1) ? b : a))
    : mine.length ? mine.reduce((a, b) => (String(b.updated || '') > String(a.updated || '') ? b : a)) : null;
  return pick ? { stage: pick.stage, deal: pick } : { stage: '', deal: null };
}
/** The company rows with what the board and table show, filtered. filters: { kind, person ('' any, '-' not set, or a team id), stage ('' any, 'none', or a stage id), q }. */
export function companyRows({ companies = [], contacts = [], deals = [], news = [] }, filters = {}, stages = ENGAGEMENT) {
  const lastNews = new Map(); for (const n of news) { const d = n.published || String(n.readAt || '').slice(0, 10); if (d && (!lastNews.has(n.companyId) || d > lastNews.get(n.companyId))) lastNews.set(n.companyId, d); }
  const firstContact = new Map(); for (const c of contacts) if (c.companyId && !firstContact.has(c.companyId)) firstContact.set(c.companyId, c);
  const q = String(filters.q || '').trim().toLowerCase();
  return companies.map(c => {
    const place = placeOf(c.id, deals, stages); const d = place.deal;
    const fallback = deals.find(x => x.companyId === c.id && x.open !== false && x.nextStep);
    const next = d && d.nextStep ? d : fallback;
    const ct = d?.contactName ? d.contactName : (firstContact.get(c.id)?.name || firstContact.get(c.id)?.email || '');
    return { company: c, stage: place.stage, stageLabel: place.stage ? (stages.find(s => s.id === place.stage)?.label || d.stageLabel) : 'No engagement', deal: d,
      contact: ct, nextStep: next?.nextStep || '', nextDate: next?.nextDate || '', due: next?.due || '', lastNews: lastNews.get(c.id) || '' };
  }).filter(r => (!filters.kind || (r.company.kinds || []).includes(filters.kind))
    && (!filters.person || (filters.person === '-' ? !r.company.ownerId : r.company.ownerId === filters.person))
    && (!filters.stage || (filters.stage === 'none' ? !r.stage : r.stage === filters.stage))
    && (!q || [r.company.name, r.company.host, r.company.city, r.contact].some(x => String(x || '').toLowerCase().includes(q))));
}
/** "This week": moves on or after Monday, news read since Monday began in the owner's zone, suggestions waiting, and
 *  open next steps due by Sunday (late ones too). */
export function weekItems({ steps = [], news = [], waiting = [], deals = [] }, { monday, sunday, mondayAt }) {
  return {
    moves: steps.filter(s => String(s.at || '') >= monday),
    news: news.filter(n => String(n.readAt || '') >= mondayAt),
    waiting,
    due: deals.filter(d => d.open !== false && d.nextDate && d.nextDate <= sunday).sort((a, b) => a.nextDate.localeCompare(b.nextDate)),
  };
}

const loadFilters = () => { try { return JSON.parse(localStorage.getItem(FILTER_KEY) || '{}') || {}; } catch { return {}; } };
const saveFilters = (f) => { try { localStorage.setItem(FILTER_KEY, JSON.stringify(f)); } catch {} };
const routeMissing = (e) => e?.status === 404 && /no such route|module is off/i.test(String(e.message || ''));

/**
 * The Companies tab. crm: { st, load, companyDialog, contactDialog, importDialog, importsDialog, exportCsv } from ui-crm.js.
 * Returns { paint(pane) }.
 */
export function mountCompanies(ui, crm) {
  const { h, btn, pill, fmt, api, toast } = ui;
  const st = crm.st;
  const cs = st.co || (st.co = { view: 0, filters: { kind: '', person: '', stage: '', q: '', ...pick(loadFilters()) }, openId: null, extra: null, extraFor: null, page: null, poll: null });
  function pick(f) { return { kind: KINDS.includes(f.kind) ? f.kind : '', person: typeof f.person === 'string' ? f.person : '', stage: typeof f.stage === 'string' ? f.stage : '' }; }
  const dim = (t) => h('span', { class: 'sub' }, t);
  const loc = () => ui.state?.settings?.locale || undefined;
  const zone = () => ui.state?.settings?.timeZone || undefined;
  const day = (d) => { if (!d) return ''; try { return new Date(d + 'T00:00:00Z').toLocaleDateString(loc(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); } catch { return d; } };
  const readDay = (iso) => (fmt.date ? fmt.date(iso) : String(iso).slice(0, 10));
  const link = (url, text) => h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', onclick: (e) => e.stopPropagation() }, text || String(url).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '').slice(0, 60));
  const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
  const kindWords = (c) => (c.kinds || []).map(k => KIND_WORDS[k]).filter(Boolean);
  const stages = () => st.data.engagementStages || ENGAGEMENT;
  const team = () => st.data.team || cs.extra?.team || [];
  const plural = (n, one, many) => (ui.plural ? ui.plural(n, one, many) : `${n} ${n === 1 ? one : many || one + 's'}`);
  /** A read that may not be there yet: { ok, data } or { notYet: true } (404 from a missing route) or { failed: words }. */
  const read = async (path) => { try { return { ok: true, data: await api(path) } } catch (e) { return routeMissing(e) ? { notYet: true } : { failed: ui.plainError ? ui.plainError(e) : e.message }; } };
  /** A change: toast the answer, reload, and repaint; a missing route says it is not available yet. */
  const act = async (fn, okText) => {
    try { const r = await fn(); const t = typeof okText === 'function' ? okText(r) : okText; if (t) toast(t, 'ok'); await crm.load(); return r; }
    catch (e) { toast(routeMissing(e) ? `This is ${NOT_YET} on this desk.` : e.message, 'err'); return null; }
  };

  // ---------------- the extras the list needs: news, this week's moves, suggestions waiting, the team (once per load)
  function extras() {
    if (cs.extraFor === st.data) return cs.extra;
    cs.extraFor = st.data; cs.extra = null;
    const { monday } = weekOfZone(zone());
    Promise.all([read('m/sales/crm/news'), read(`m/sales/crm/steps?since=${monday}`), read('m/sales/crm/suggestions'), st.data.team ? Promise.resolve({ ok: true, data: { team: st.data.team } }) : read('m/sales/crm/team')])
      .then(([n, s, w, t]) => {
        if (cs.extraFor !== crm.st.data) return;
        cs.extra = { news: n.ok ? n.data.news || [] : null, newsWhy: n.ok ? '' : n.notYet ? NOT_YET : n.failed,
          steps: s.ok ? s.data.steps || [] : null, stepsWhy: s.ok ? '' : s.notYet ? NOT_YET : s.failed,
          waiting: w.ok ? w.data.suggestions || [] : null, waitingWhy: w.ok ? '' : w.notYet ? NOT_YET : w.failed,
          team: t.ok ? t.data.team || [] : [] };
        if (st.tab === 'companies') crm.repaint();
      });
    return null;
  }

  function paint(pane) {
    if (cs.openId) {
      if (st.data.coById.get(cs.openId)) return paintPage(pane, st.data.coById.get(cs.openId));
      cs.openId = null;
    }
    stopPoll();
    paintList(pane);
  }
  const open = (c) => { cs.openId = c.id; cs.page = null; crm.repaint(); };

  // ---------------- the list: board, table, this week
  function paintList(pane) {
    const x = extras(); const f = cs.filters; const all = st.data.companies;
    const rows = companyRows({ ...st.data, news: x?.news || [] }, f, stages());
    const imports = st.data.imports || [];
    const setF = (k, v) => { f[k] = v; saveFilters({ kind: f.kind, person: f.person, stage: f.stage }); crm.repaint(); };
    const sel = (label, value, options, k) => { const s = h('select', { 'aria-label': label, onchange: () => setF(k, s.value) }, options.map(([v, t]) => h('option', { value: v, selected: v === value }, t))); return s; };
    const q = h('input', { type: 'search', placeholder: 'Search name, site, city or contact', value: f.q, 'aria-label': 'Search companies' });
    let t = null; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { f.q = q.value; crm.repaint(); const n = pane.querySelector('.co-filters input[type=search]'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 150); });
    const filters = h('div', { class: 'co-filters' }, q,
      sel('Kind', f.kind, [['', 'Any kind'], ...KINDS.map(k => [k, KIND_WORDS[k]])], 'kind'),
      sel('Our person', f.person, [['', 'Anyone on our side'], ['-', 'Our person not set'], ...team().map(p => [p.id, p.words || p.name])], 'person'),
      sel('Stage', f.stage, [['', 'Any stage'], ['none', 'No engagement'], ...stages().map(s => [s.id, s.label])], 'stage'),
      h('span', { class: 'crm-count' }, rows.length === all.length ? plural(all.length, 'company', 'companies') : `${rows.length} of ${all.length}`));
    const head = h('div', { class: 'row' }, h('h3', { style: { margin: 0 } }, 'Companies'),
      ui.seg(['Board', 'Table', 'This week'], cs.view, (o, i) => { cs.view = i; crm.repaint(); }), h('span', { class: 'grow' }),
      btn('Team', { kind: 'ghost sm', title: 'The people on your side', onClick: teamDialog }),
      btn('Import customers', { kind: 'ghost sm', title: 'A CSV or .xlsx file. You match the columns and see every row before anything is saved.', onClick: crm.importDialog }),
      imports.length ? btn(`Imports (${imports.length})`, { kind: 'ghost sm', onClick: crm.importsDialog }) : null,
      btn('Export CSV', { kind: 'ghost sm', onClick: () => crm.exportCsv('companies') }), btn('Add company', { kind: 'sm', onClick: () => crm.companyDialog() }));
    let body;
    if (!all.length) body = ui.empty('No companies yet. Add one, import customers, or press Add to CRM on a lead.');
    else if (cs.view === 2) body = weekView(x);
    else if (!rows.length) body = ui.empty('No company fits these filters. Change a filter above to see more.');
    else body = cs.view === 0 ? boardView(rows) : tableView(rows);
    pane.replaceChildren(h('div', { class: 'co-view' }, head, cs.view === 2 ? null : filters, body));
  }
  function nextText(r) { return r.nextStep ? h('span', { class: r.due === 'overdue' ? 'due' : '' }, r.nextStep + (r.nextDate ? ` · ${day(r.nextDate)}` : '') + (r.due === 'overdue' ? ' (late)' : '')) : ''; }
  function boardView(rows) {
    const lanes = [{ id: '', label: 'No engagement' }, ...stages()];
    return h('div', { class: 'coboard', role: 'list' }, lanes.map(l => {
      const here = rows.filter(r => r.stage === l.id);
      if (!here.length && CLOSED.includes(l.id)) return null;   // a closed lane shows only when a company is in it
      return h('section', { class: 'lane', role: 'listitem', 'aria-label': l.label, dataset: { stage: l.id || 'none' } },
        h('header', null, h('span', null, l.label), h('span', null, String(here.length))),
        ...here.map(r => h('button', { class: 'cocard', type: 'button', dataset: { company: r.company.name }, onclick: () => open(r.company) },
          h('span', null, r.company.name),
          kindWords(r.company).length ? h('span', { class: 'co-kinds' }, kindWords(r.company).map(k => pill(k))) : null,
          r.company.ourPerson ? dim(`Our person: ${r.company.ourPerson}`) : null,
          r.contact ? dim(`Their contact: ${r.contact}`) : null,
          r.nextStep ? h('span', { class: 'sub' }, nextText(r)) : null)));
    }));
  }
  function tableView(rows) {
    const cols = [
      ['Name', (r) => h('b', null, r.company.name)], ['Kinds', (r) => kindWords(r.company).join(', ')], ['Our person', (r) => r.company.ourPerson || dim('not set')],
      ['Their main contact', (r) => r.contact], ['Stage', (r) => r.stageLabel], ['Next step', nextText], ['Last news', (r) => (r.lastNews ? day(r.lastNews) : '')],
    ];
    return h('div', { class: 'card s-list', style: { padding: '4px 8px' } }, h('div', { class: 'scroll crm-stk' }, h('table', null,
      h('thead', null, h('tr', null, cols.map(([l]) => h('th', null, l)))),
      h('tbody', null, rows.map(r => h('tr', { class: 'pick', tabindex: '0', onclick: () => open(r.company), onkeydown: (e) => { if (e.key === 'Enter') open(r.company); } },
        cols.map(([l, f]) => h('td', { 'data-label': l }, h('span', { class: 'v' }, f(r))))))))));
  }
  function weekView(x) {
    const w = weekOfZone(zone()); const mondayAt = zoneStartIso(w.monday, zone());
    if (!x) return h('div', { class: 'co-week' }, ui.spinner());
    const items = weekItems({ steps: x.steps || [], news: x.news || [], waiting: x.waiting || [], deals: st.data.deals }, { ...w, mondayAt });
    const coName = (id) => st.data.coById.get(id)?.name || '';
    const box = (title, why, list, render, none) => h('div', { class: 'card' }, h('h4', null, why ? title : `${title} (${list.length})`),
      why ? dim(why === NOT_YET ? `This is ${NOT_YET} on this desk.` : why) : list.length ? list.slice(0, 50).map(render) : dim(none));
    const goTo = (id) => (id && st.data.coById.get(id) ? { onclick: () => open(st.data.coById.get(id)), class: 'co-item pick', tabindex: '0' } : { class: 'co-item' });
    return h('div', { class: 'stack' }, dim(`Since Monday ${day(w.monday)}, in your time zone. Today is ${day(w.today)}.`),
      h('div', { class: 'co-week' },
        box('Stage moves', x.stepsWhy, items.moves, (s) => h('div', { class: 'co-item' }, h('span', null, `${s.companyName || s.dealTitle}: ${s.fromLabel ? s.fromLabel + ' to ' : ''}${s.toLabel}`),
          dim([day(s.at), s.by ? `by ${s.by}` : '', s.file ? fileWords(s) : '', s.nextStep ? `next: ${s.nextStep}${s.nextDate ? ' by ' + day(s.nextDate) : ''}` : ''].filter(Boolean).join(' · '))), 'No stage moves since Monday.'),
        box('News', x.newsWhy, items.news, (n) => h('div', goTo(n.companyId), h('span', null, coName(n.companyId) ? `${coName(n.companyId)}: ` : '', link(n.url, n.title)),
          dim(`${n.host || hostOf(n.url)} · ${n.published ? day(n.published) : 'date not shown'} · read ${readDay(n.readAt)}`)), 'No news read since Monday.'),
        box('Suggestions waiting', x.waitingWhy, items.waiting, (s) => h('div', goTo(s.companyId), h('span', null, `${s.data?.name || s.data?.email || s.data?.title || 'A suggestion'}${s.data?.role ? ', ' + s.data.role : ''}`),
          dim(`${coName(s.companyId)} · read ${readDay(s.readAt)}. Open the company to keep or drop it.`)), 'Nothing waiting for your Keep or Drop.'),
        box('Next steps due by Sunday', '', items.due, (d) => h('div', goTo(d.companyId), h('span', { class: d.due === 'overdue' ? 'due' : '' }, `${d.nextStep || 'Next step not written'} · ${day(d.nextDate)}${d.due === 'overdue' ? ' (late)' : ''}`),
          dim([d.companyName, d.title, d.stageLabel].filter(Boolean).join(' · '))), 'No next step falls due this week.')));
  }
  function fileWords(s) { const name = String(s.file).split('/').pop(); return s.fileGone ? `${name}: file moved or deleted` : `file ${name}`; }

  // ---------------- the team: names only, typed by the owner
  function teamDialog() {
    const list = h('div', { class: 'stack', style: { gap: '4px' } });
    const draw = (people, why) => list.replaceChildren(...(why ? [dim(why)] : people.map(p => h('div', { class: 'row co-item', style: { flexDirection: 'row' } }, h('span', { class: 'grow' }, p.you ? 'You' : p.words || p.name),
      p.you ? dim('always on the list') : btn('Remove', { kind: 'ghost sm', onClick: async () => {
        if (!(await ui.confirm(`Take ${p.name} off your team list? Companies and deals with ${p.name} as our person will say "not set".`, { ok: 'Remove', kind: 'stop' }))) return;
        const r = await act(() => api(`m/sales/crm/team/${p.id}`, { method: 'DELETE' }), `${p.name} is off your team list.`); if (r) refresh();
      } })))));
    const refresh = async () => { const r = await read('m/sales/crm/team'); draw(r.ok ? r.data.team || [] : [], r.ok ? '' : r.notYet ? `The team list is ${NOT_YET} on this desk.` : r.failed); };
    const name = h('input', { type: 'text', 'aria-label': 'Name', placeholder: 'Name' }); const role = h('input', { type: 'text', 'aria-label': 'Role', placeholder: 'Role, for example Sales head' });
    const add = btn('Add to team', { kind: 'sm', onClick: async () => {
      if (!name.value.trim()) return ui.needs(name, 'Type the name.');
      const r = await act(() => api('m/sales/crm/team', { body: { name: name.value.trim(), role: role.value.trim() } }), (x) => `${x?.member?.name || name.value.trim()} is on your team list.`);
      if (r) { name.value = ''; role.value = ''; refresh(); }
    } });
    draw(team(), ''); refresh();
    ui.modal({ title: 'Your team', body: h('div', { class: 'stack' }, h('p', { class: 'sub' }, TEAM_LINE), list, h('div', { class: 'co-form' }, name, role, add)), actions: [{ label: 'Close' }] });
  }

  // ---------------- one company's page
  function stopPoll() { if (cs.poll) { clearTimeout(cs.poll); cs.poll = null; } }
  function paintPage(pane, c) {
    extras();   // the team list for "our person"
    const back = btn('All companies', { kind: 'ghost sm', onClick: () => { cs.openId = null; stopPoll(); crm.repaint(); } });
    const where = [c.city, c.country].filter(Boolean).join(', ');
    const head = h('div', { class: 'co-head' }, back, h('h3', null, c.name), c.site ? link(/^https?:/i.test(c.site) ? c.site : 'https://' + c.host, c.host) : dim('no site yet'), where ? dim(where) : null,
      h('span', { class: 'grow' }), btn('Edit', { kind: 'ghost sm', onClick: () => crm.companyDialog(c) }),
      btn('Add contact', { kind: 'ghost sm', onClick: () => crm.contactDialog(null, { companyId: c.id }) }), btn('New engagement', { kind: 'sm', onClick: () => engagementDialog(c) }));
    const grid = h('div', { class: 'co-page' });
    pane.replaceChildren(h('div', { class: 'co-view' }, head, grid));
    // the page's own extras; kept for repaints of the same company, read again after a change
    const key = st.data;
    const draw = (p) => { if (cs.openId !== c.id || !grid.isConnected) return; grid.replaceChildren(briefCard(c), kindsCard(c), contactsCard(c, p), suggestionsCard(c, p), historyCard(c, p), newsCard(c, p), mailCard(c, p)); };
    if (cs.page && cs.page.id === c.id && cs.page.key === key) return draw(cs.page.p);
    draw(null);
    pageData(c).then((p) => { cs.page = { id: c.id, key, p }; draw(p); });
  }
  /** Everything the company page shows; a part whose route is not there yet stays undefined and says so. */
  async function pageData(c) {
    const deals = st.data.deals.filter(d => d.companyId === c.id);
    const [pg, sg, nw, ml, ...stp] = await Promise.all([read(`m/sales/crm/companies/${c.id}/page`), read(`m/sales/crm/suggestions?companyId=${encodeURIComponent(c.id)}&status=waiting`),
      read(`m/sales/crm/companies/${c.id}/news`), read(`m/sales/crm/companies/${c.id}/mail`), ...deals.map(d => read(`m/sales/crm/deals/${d.id}/steps`))]);
    if (!pg.ok) return { failed: pg.notYet ? `This page is ${NOT_YET} on this desk.` : pg.failed };
    return { ...pg.data, suggestions: sg.ok ? sg.data.suggestions || [] : undefined, news: nw.ok ? nw.data.news || [] : undefined,
      mail: ml.ok ? ml.data.mail || [] : undefined, mailAdded: ml.ok ? ml.data.added || [] : [], mailAsks: ml.ok ? ml.data.asks || [] : [], mailLeftOut: ml.ok ? ml.data.leftOut || null : null, mailOn: ml.ok ? !!ml.data.mailOn : false,
      steps: stp.every(x => x.ok) ? stp.flatMap((x, i) => (x.data.steps || []).map(s => ({ ...s, dealId: s.dealId || deals[i].id }))) : undefined };
  }
  const card = (title, ...kids) => h('div', { class: 'card' }, h('h4', null, title), ...kids);
  const loading = (p) => (!p ? [ui.spinner()] : p.failed ? [dim(p.failed)] : null);
  const notYet = (what) => dim(`${what} ${NOT_YET} on this desk.`);

  function briefCard(c) {
    const box = card('Brief');
    const start = btn(c.briefId ? 'Research again' : 'Research this company', { kind: 'sm', onClick: async () => {
      start.disabled = true; start.textContent = 'Starting…';
      try {
        const r = await api('m/research/company', { body: { name: c.name, site: c.site || c.host || '' } });
        try { await api(`m/sales/crm/companies/${c.id}/brief`, { body: { reportId: r.reportId } }); }
        catch (e) { if (!routeMissing(e)) throw e; }   // not kept on the record yet: shown on this page until the desk restarts
        toast('Research started. It reads its own site and news pages; the brief shows here when done. You can keep working.', 'ok');
        cs.briefFor = { ...(cs.briefFor || {}), [c.id]: r.reportId };
        await crm.load();
      } catch (e) { toast(routeMissing(e) ? 'Research is switched off. Switch it on in Settings › Modules.' : e.message, 'err'); start.disabled = false; start.textContent = 'Research this company'; }
    } });
    const id = c.briefId || cs.briefFor?.[c.id];
    const body = h('div', { class: 'stack', style: { gap: '6px' } });
    box.append(body, h('div', { class: 'row' }, start));
    if (!id) { body.append(dim('No brief yet. The desk reads the company\'s own site and news that names it, and keeps a line only when a page says it. Nothing goes into the record by itself.')); return box; }
    body.append(ui.spinner());
    const fetchIt = () => api(`m/research/reports/${id}`).then((r) => {
      if (!body.isConnected) return;
      if (r.status === 'running') { start.disabled = true; body.replaceChildren(dim(`Research is running: ${r.step || 'reading pages'}. This page updates when it is done.`)); stopPoll(); cs.poll = setTimeout(() => { if (body.isConnected) fetchIt(); }, 5000); return; }
      start.disabled = false;
      if (r.status !== 'done') { body.replaceChildren(dim(r.status === 'stopped' ? 'The research was stopped before it finished.' : `The research did not finish. ${r.error || ''}`.trim())); return; }
      body.replaceChildren(...briefLines(r.brief, r.summary));
    }).catch((e) => body.isConnected && body.replaceChildren(dim(routeMissing(e) ? 'Research is switched off. Switch it on in Settings › Modules to read the brief.' : e?.status === 404 ? 'The brief report was removed. Press Research again.' : (ui.plainError ? ui.plainError(e) : e.message))));
    fetchIt();
    return box;
  }
  function briefLines(b, summary) {
    if (!b) return [dim(summary || 'The brief is ready in Research.')];
    if (b.status === 'needs_site') return [dim(b.note || 'Its site is needed first. Add the site with Edit, then press Research again.'), ...(b.candidates || []).map(x => h('div', { class: 'co-item' }, link(x.url, x.site), dim(x.title)))];
    return (b.lines || []).map(l => h('div', { class: 'co-item' }, h('b', null, l.label),
      ...(l.items?.length ? (l.key === 'sources'
        ? l.items.map(s => h('span', null, link(s.url), dim(s.read ? ` · read ${s.readOn || readDay(s.readAt)}${s.used === false && s.why ? `; left out: it ${s.why}` : ''}` : ` · ${s.why || 'not read'}`)))
        : l.items.map(it => h('span', null, it.text || it.title ? `${it.text || it.title}: ` : '', it.kind ? `${it.kind === 'sells' ? 'Sells' : it.kind === 'buys' ? 'Buys' : 'Works with partners'}: ` : '', h('q', null, it.quote), dim(' · '), link(it.url), dim(` · read ${it.readOn || readDay(it.readAt)}`))))
        : [dim(l.empty || 'not checked')])));
  }
  function kindsCard(c) {
    const kinds = new Set(c.kinds || []);
    const toggles = h('div', { class: 'co-toggle', role: 'group', 'aria-label': 'Kinds' }, KINDS.map(k => h('button', { type: 'button', class: 'btn ghost sm', 'aria-pressed': String(kinds.has(k)), onclick: async () => {
      const next = new Set(kinds); if (next.has(k)) next.delete(k); else next.add(k);
      await act(() => api(`m/sales/crm/companies/${c.id}/kinds`, { body: { kinds: KINDS.filter(x => next.has(x)) } }), () => (next.size ? `Saved. ${c.name} is: ${KINDS.filter(x => next.has(x)).map(x => KIND_WORDS[x]).join(', ')}.` : `Saved. ${c.name} has no kind now.`));
    } }, KIND_WORDS[k])));
    const person = h('select', { 'aria-label': 'Our person', onchange: async () => {
      const id = person.value || null; const who = team().find(p => p.id === id);
      await act(() => api(`m/sales/crm/companies/${c.id}`, { method: 'PATCH', body: { ownerId: id } }), id ? `Saved. Our person for ${c.name}: ${who?.words || who?.name || 'set'}.` : `Saved. Our person for ${c.name} is not set.`);
    } }, h('option', { value: '', selected: !c.ownerId }, 'Not set'), team().map(p => h('option', { value: p.id, selected: p.id === c.ownerId }, p.you ? 'You' : p.words || p.name)));
    const follow = ui.sw(!!c.follow, 'Follow news', async (on) => {
      const r = await act(() => api(`m/sales/crm/companies/${c.id}/follow`, { body: { on } }), (x) => x?.text || (on ? `Following news about ${c.name}. New items show on this page after the next check.` : `Stopped following news about ${c.name}.`));
      return r ? true : false;
    });
    return card('What it is to you', toggles, h('label', { class: 'f' }, 'Our person', person),
      h('div', { class: 'row' }, btn('Team', { kind: 'ghost sm', onClick: teamDialog }), dim(TEAM_LINE)),
      h('div', { class: 'row' }, follow, h('span', null, 'Follow news'), c.host ? null : dim('Add its site first, so news about a company with the same name is not mixed in.')));
  }
  function contactsCard(c, p) {
    const l = loading(p); if (l) return card('Contacts', ...l);
    const list = p.contacts || [];
    return card(`Contacts (${list.length})`, ...(list.length ? list.slice(0, 50).map(x => {
      const mail = (x.sources || []).find(s => s.from === 'from mail') ? ((p.mailAdded || []).find(a => !a.undone && a.email && a.email === x.email) || {}) : null;
      return h('div', { class: 'co-item' }, h('span', null, `${x.name || x.email}${x.role ? ' · ' + x.role : ''}`), dim([x.name && x.email, x.phone].filter(Boolean).join(' · ')),
        mail ? h('div', { class: 'row' }, pill('Added from mail'), mail.undo ? btn('Undo', { kind: 'ghost sm', onClick: async () => {
          try { const r = await api(`m/sales/crm/mail-added/${encodeURIComponent(mail.undo)}/undo`, { body: {} }); if (r.removed) toast(`Taken back: ${r.name} is no longer a contact.`, 'ok'); else toast(r.why || 'It was not taken back.', 'err'); await crm.load(); }
          catch (e) { toast(routeMissing(e) ? `Undo is ${NOT_YET} on this desk.` : e.message, 'err'); }
        } }) : null) : null);
    }) : [dim('None yet. Keep a suggestion below, or press Add contact.')]), list.length > 50 ? dim(`and ${list.length - 50} more: search the Contacts tab.`) : null);
  }
  function suggestionsCard(c, p) {
    const rule = h('p', { class: 'lawful' }, st.data.peopleRule || PEOPLE_WORDS);
    const find = btn('Find people', { kind: 'ghost sm', title: 'Reads its own public pages, press pages and news that names it', onClick: async () => {
      try { const r = await api(`m/sales/crm/companies/${c.id}/people`, { body: {} }); toast(r.text || 'Looking for people. Each one found waits here for your Keep.', r.ok === false ? 'err' : 'ok'); }
      catch (e) { toast(routeMissing(e) ? `Finding people is ${NOT_YET} on this desk.` : e.message, 'err'); }
    } });
    const l = loading(p); if (l) return card('Suggestions waiting', rule, ...l);
    if (!p.suggestions) return card('Suggestions waiting', rule, notYet('Suggestions are'));
    const list = p.suggestions.filter(s => s.status === 'waiting');
    const decide = (s, how) => act(() => api(`m/sales/crm/suggestions/${s.id}/${how}`, { body: {} }), (r) => {
      const who = s.data?.name || s.data?.email || 'It';
      return how === 'keep' ? (r?.contact ? `Kept: ${who} is now a contact of ${c.name}, with the page as the source.` : `Kept: ${who}.`) : `Dropped. ${who} will not be suggested again.`;
    });
    return card(`Suggestions waiting (${list.length})`, rule, ...(list.length ? list.map(s => h('div', { class: 'co-item' },
      h('span', null, [s.data?.name || s.data?.email || s.data?.title, s.data?.role].filter(Boolean).join(', ')),
      [s.data?.name && s.data?.email, s.data?.phone].some(Boolean) ? dim([s.data?.name && s.data?.email, s.data?.phone].filter(Boolean).join(' · ')) : null,
      h('q', null, s.quote), h('span', { class: 'sub' }, link(s.url), ` · read ${readDay(s.readAt)}`),
      h('div', { class: 'row' }, btn('Keep', { kind: 'sm', onClick: () => decide(s, 'keep') }), btn('Drop', { kind: 'ghost sm', onClick: () => decide(s, 'drop') })))) : [dim(c.host ? 'Nothing waiting. Find people reads its public pages and puts each person here.' : 'Nothing waiting. Add its site with Edit first, so people at a company with the same name are not mixed in.')]),
      c.host ? h('div', { class: 'row' }, find) : null);
  }
  function historyCard(c, p) {
    const deals = st.data.deals.filter(d => d.companyId === c.id);
    const l = loading(p); if (l) return card('Engagement history', ...l);
    if (!deals.length) return card('Engagement history', dim('No engagement yet. Press New engagement to start one at First talk.'));
    const steps = p.steps;
    return card('Engagement history', ...deals.map(d => h('div', { class: 'co-item' },
      h('b', null, `${d.title} · ${d.stageLabel}`), dim([d.ourPerson ? `our person: ${d.ourPerson}` : '', d.contactName ? `their contact: ${d.contactName}` : '', d.nextStep ? `next: ${d.nextStep}${d.nextDate ? ' by ' + day(d.nextDate) : ''}` : ''].filter(Boolean).join(' · ')),
      ...(!steps ? [notYet('The step history is')] : steps.filter(s => s.dealId === d.id).map(s => h('span', null, `${day(s.at)}: ${s.fromLabel ? s.fromLabel + ' to ' : ''}${s.toLabel}`,
        dim([s.by ? ` · by ${s.by}` : '', s.file ? ` · ${fileWords(s)}` : '', s.note ? ` · ${s.note}` : ''].join(''))))),
      d.open ? h('div', { class: 'row' }, btn('Move stage', { kind: 'ghost sm', onClick: () => moveDialog(d) })) : null)));
  }
  function newsCard(c, p) {
    const l = loading(p); if (l) return card('News', ...l);
    if (!p.news) return card('News', notYet('News is'));
    return card(`News (${p.news.length})`, ...(p.news.length ? p.news.slice(0, 30).map(n => h('div', { class: 'co-item' }, h('span', null, n.seen ? null : pill('new', 'ok'), ' ', link(n.url, n.title)),
      dim(`${n.host || hostOf(n.url)} · ${n.published ? day(n.published) : 'date not shown'} · read ${readDay(n.readAt)}`), n.quote ? h('q', null, n.quote) : null))
      : [dim(c.follow ? 'Nothing found yet. News is checked once a day for the companies you follow.' : 'Not followed. Switch on Follow news to have the desk look for news about it.')]));
  }
  function mailCard(c, p) {
    const l = loading(p); if (l) return card('Mail', ...l);
    if (!p.mail) return card('Mail', notYet('Mail for a company is'));
    const asks = (p.mailAsks || []).filter(a => a.status === 'waiting');
    const answer = (a, how) => act(() => api(`m/sales/crm/mail-asks/${a.id}/${how}`, { body: {} }), (r) => r?.text || (how === 'keep' ? 'Moved.' : 'Left as it was.'));
    const lo = p.mailLeftOut;
    const leftLine = lo ? dim(`So many mails came from this company that some were left out: ${[lo.asks ? `${lo.asks} paper ${lo.asks === 1 ? 'question' : 'questions'}` : '', lo.adds ? `${lo.adds} ${lo.adds === 1 ? 'sender' : 'senders'} not added as contacts` : ''].filter(Boolean).join(' and ')}. They are still in Mail.`) : null;
    return card(`Mail (${p.mail.length})`,
      ...(leftLine ? [leftLine] : []),
      ...asks.map(a => h('div', { class: 'co-item' }, h('span', null, `A mail carries "${a.file}". Move the engagement to ${a.stageLabel}?`), dim([a.from, a.subject, a.date ? fmt.when(a.date) : ''].filter(Boolean).join(' · ')),
        h('div', { class: 'row' }, btn(`Move to ${a.stageLabel}`, { kind: 'sm', onClick: () => answer(a, 'keep') }), btn('Leave it', { kind: 'ghost sm', onClick: () => answer(a, 'drop') })))),
      ...(p.mail.length ? p.mail.slice(0, 30).map(m => h('div', { class: 'co-item' }, h('span', null, m.subject || '(no subject)'),
        dim([m.kind === 'attachment' ? 'attachment' : '', m.from, m.date ? fmt.when(m.date) : ''].filter(Boolean).join(' · ')))) : [dim(p.mailOn ? 'No mail linked yet. Mail from addresses on its own site shows here.' : 'No mail linked. Connect your mail in Mail; mail from addresses on its own site then shows here.')]));
  }

  // ---------------- dialogs: a new engagement; a stage move with a paper made from the owner's template
  function engagementDialog(c) {
    const title = h('input', { type: 'text', value: `${c.name} engagement`, 'aria-label': 'Name' });
    ui.modal({ title: `New engagement with ${c.name}`, body: h('div', { class: 'stack' }, h('label', { class: 'f' }, 'Name', title), dim(`It starts at ${stages()[0].label}. Each move later is kept with its day, who and the paper.`)), actions: [{ label: 'Cancel' },
      { label: 'Start', kind: '', onClick: async () => { const r = await act(() => api('m/sales/crm/deals', { body: { title: title.value.trim(), companyId: c.id, track: 'engagement', ownerId: c.ownerId || undefined } }), `Started: ${title.value.trim() || c.name} is at ${stages()[0].label}.`); return r ? undefined : false; } }] });
  }
  function moveDialog(d) {
    const list = d.track === 'engagement' ? stages() : st.data.stages;
    const to = h('select', { 'aria-label': 'Move to' }, list.filter(s => s.id !== d.stage).map(s => h('option', { value: s.id }, s.label)));
    const paper = h('select', { 'aria-label': 'Paper' }, h('option', { value: '' }, 'No paper'));
    const paperNote = dim('Looking for your templates…');
    const next = h('input', { type: 'text', 'aria-label': 'Next step', placeholder: 'Next step, for example send to their legal' });
    const nextDate = h('input', { type: 'date', 'aria-label': 'Next step day' });
    const note = h('input', { type: 'text', 'aria-label': 'Note', placeholder: 'Note (optional)' });
    api('m/sales/crm/papers/templates').then((r) => {
      for (const t of r.templates || []) paper.append(h('option', { value: t.file }, `${t.paper} (from ${t.file})`));
      paperNote.textContent = r.templates?.length ? `A paper is filled from your own template by the desk, word for word, and saved in Files › deals as a DRAFT. ${r.draftLine}` : r.noTemplate;
    }).catch((e) => { paperNote.textContent = routeMissing(e) ? `Papers are ${NOT_YET} on this desk.` : (ui.plainError ? ui.plainError(e) : e.message); });
    ui.modal({ title: `Move ${d.title}`, wide: true, body: h('div', { class: 'stack' }, dim(`Now at ${d.stageLabel}. The move is kept with today's day and you as who did it.`),
      h('div', { class: 'co-form' }, h('label', { class: 'f' }, 'Move to', to), h('label', { class: 'f' }, 'Paper', paper)), paperNote,
      h('div', { class: 'co-form' }, h('label', { class: 'f' }, 'Next step', next), h('label', { class: 'f' }, 'By', nextDate)), h('label', { class: 'f' }, 'Note', note)),
    actions: [{ label: 'Cancel' }, { label: 'Move', kind: '', onClick: async () => {
      const label = list.find(s => s.id === to.value)?.label || to.value;
      const plan = { nextStep: next.value.trim() || undefined, nextDate: nextDate.value || undefined, note: note.value.trim() || undefined };
      if (paper.value) {
        toast('Making the draft. If the desk asks to save the file, say yes.', '');
        const r = await act(async () => {
          const x = await api(`m/sales/crm/deals/${d.id}/paper`, { body: { template: paper.value, to: to.value } });
          if (plan.nextStep || plan.nextDate) await api(`m/sales/crm/deals/${d.id}`, { method: 'PATCH', body: { ...(plan.nextStep ? { nextStep: plan.nextStep } : {}), ...(plan.nextDate ? { nextDate: plan.nextDate } : {}) } });
          return x;
        }, (x) => `Moved to ${label}. ${x.name} is saved in Files › ${String(x.path).split('/').slice(0, -1).join(' › ')}${x.blanks?.length ? `; ${plural(x.blanks.length, 'blank')} left [to fill]` : ''}. Have it checked before anyone signs.`);
        return r ? undefined : false;
      }
      const r = await act(() => api(`m/sales/crm/deals/${d.id}/move`, { body: { to: to.value, ...plan } }), `Moved to ${label}.`);
      return r ? undefined : false;
    } }] });
  }

  return { paint, open };
}
