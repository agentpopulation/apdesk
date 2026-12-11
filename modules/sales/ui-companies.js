// The Companies tab for an owner who weighs up companies: a board by engagement stage, a table, filters (kind, our
// person, stage), "This week" since Monday in the owner's zone, and one page per company (brief, kinds, our person,
// team, contacts, suggestions waiting, engagement history with files, news, mail). Owner-only data; nothing here sends
// anything. A route that is missing (404) says the part is off, for that part only.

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
/** The billing stages as crm.js BILLING_STAGES has them, used only when the desk did not send its own list. */
export const BILLING = [{ id: 'onboarding', label: 'Onboarding' }, { id: 'invoiced', label: 'Invoiced' }, { id: 'paid', label: 'Paid' }, { id: 'renewal', label: 'Renewal' }];
/** The fixed people sentence (people-find.js PEOPLE_RULE when that file is there; these words otherwise). */
export const PEOPLE_WORDS = 'People are found only on public pages this desk read: the company\'s own pages, press pages, public filings and news. The desk does not guess mail addresses from a name, does not use services that get around a site\'s blocks, does not sign in to any network to copy its members, and does not reach inside phone apps. Each person is a suggestion: nothing is saved until you press Keep. You are responsible for contacting people lawfully.';
export const TEAM_LINE = 'Your team list is names only. They do not get access to this desk.';
const NOT_YET = 'off';
const FILTER_KEY = 'apd.sales.companies';

/** The look moved to ./ui.css (every rule under .view.salesv); kept for importers. */
export const COMPANIES_STYLE = '';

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
/** A company's open engagements, oldest first: with two or more, a mail or a paper asks which one. */
export function openEngagements(companyId, deals) {
  return deals.filter(d => d.companyId === companyId && d.track === 'engagement' && d.open !== false && !CLOSED.includes(d.stage));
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
  const { h, btn, fmt, api, toast } = ui;
  const st = crm.st;
  /** A button with its icon; its words stay its name (a narrow window shows the icon alone, named by aria-label and title). */
  const ibtn = (text, { icon: n, kind = 'ghost sm', title, ...o } = {}) => btn(n ? [ui.icon(n), h('span', { class: 'sl-lb' }, text)] : text, { kind, title: title || (n ? text : undefined), 'aria-label': n ? text : undefined, ...o });
  const emptyWith = (text, icon, ...acts) => h('div', { class: 'sl-empty' }, ui.empty(text, icon), ...acts);
  const cs = st.co || (st.co = { view: 0, part: 'brief', filters: { kind: '', person: '', stage: '', q: '', ...pick(loadFilters()) }, openId: null, extra: null, extraFor: null, page: null, poll: null });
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
  const billing = () => st.data.billingStages || BILLING;
  const team = () => st.data.team || cs.extra?.team || [];
  const plural = (n, one, many) => (ui.plural ? ui.plural(n, one, many) : `${n} ${n === 1 ? one : many || one + 's'}`);
  /** A read of one part: { ok, data }, or { notYet: true } when its route is off (404), or { failed: words }. */
  const read = async (path) => { try { return { ok: true, data: await api(path) } } catch (e) { return routeMissing(e) ? { notYet: true } : { failed: ui.plainError ? ui.plainError(e) : e.message }; } };
  /** A change: toast the answer, reload, and repaint; a missing route says the part is off. */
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
    const filters = h('div', { class: 'co-filters' }, h('span', { class: 'sl-find' }, ui.icon('search'), q),
      sel('Kind', f.kind, [['', 'Any kind'], ...KINDS.map(k => [k, KIND_WORDS[k]])], 'kind'),
      sel('Our person', f.person, [['', 'Anyone on our side'], ['-', 'Our person not set'], ...team().map(p => [p.id, p.words || p.name])], 'person'),
      sel('Stage', f.stage, [['', 'Any stage'], ['none', 'No engagement'], ...stages().map(s => [s.id, s.label])], 'stage'),
      h('span', { class: 'crm-count' }, rows.length === all.length ? plural(all.length, 'company', 'companies') : `${rows.length} of ${all.length}`));
    const add = ibtn('Add company', { icon: 'add', kind: 'tint sm', onClick: () => crm.companyDialog() });
    const head = h('div', { class: 'crm-tools' },
      ui.seg(['Board', 'Table', 'This week'], cs.view, (o, i) => { cs.view = i; crm.repaint(); }), h('span', { class: 'grow' }),
      ibtn('Team', { icon: 'users', title: 'The people on your side', onClick: teamDialog }),
      ibtn('Import customers', { icon: 'upload', title: 'A CSV or .xlsx file. You match the columns and see every row before anything is saved.', onClick: crm.importDialog }),
      imports.length ? ibtn(`Imports (${imports.length})`, { icon: 'file', onClick: crm.importsDialog }) : null,
      ibtn('Export CSV', { icon: 'download', onClick: () => crm.exportCsv('companies') }), all.length ? add : null);
    let body;
    if (!all.length) body = emptyWith('No companies yet', 'companies', add);
    else if (cs.view === 2) body = weekView(x);
    else if (!rows.length) body = ui.empty('No company fits these filters', 'filter');
    else body = cs.view === 0 ? boardView(rows) : tableView(rows);
    pane.replaceChildren(h('div', { class: 'co-view' }, head, cs.view === 2 || !all.length ? null : filters, body));
    // when the lanes run past the right edge, the edge fades so it shows the board goes on sideways
    if (body?.classList?.contains('coboard')) {
      const edge = () => body.classList.toggle('sl-more-r', body.scrollLeft + body.clientWidth < body.scrollWidth - 2);
      body.addEventListener('scroll', edge, { passive: true });
      if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(() => { if (!body.isConnected) ro.disconnect(); else edge(); }); ro.observe(body); }
      else if (typeof requestAnimationFrame === 'function') requestAnimationFrame(edge);
    }
  }
  function nextText(r) { return r.nextStep ? h('span', { class: r.due === 'overdue' ? 'due' : '' }, r.nextStep + (r.nextDate ? ` · ${day(r.nextDate)}` : '') + (r.due === 'overdue' ? ' (late)' : '')) : ''; }
  function boardView(rows) {
    const lanes = [{ id: '', label: 'No engagement' }, ...stages()];
    return h('div', { class: 'coboard', role: 'list' }, lanes.map(l => {
      const here = rows.filter(r => r.stage === l.id);
      if (!here.length && CLOSED.includes(l.id)) return null;   // a closed lane shows only when a company is in it
      return h('section', { class: 'lane', role: 'listitem', 'aria-label': l.label, dataset: { stage: l.id || 'none' } },
        h('header', null, h('span', null, l.label), h('span', null, String(here.length))),
        ...here.map(r => { const kw = kindWords(r.company);
          // a card: the name, one chip (its first kind), and one more fact (the next step, else their contact)
          return h('button', { class: 'cocard', type: 'button', dataset: { company: r.company.name }, title: kw.join(', ') || null, onclick: () => open(r.company) },
            h('span', { class: 'co-nm' }, r.company.name),
            kw.length ? h('span', { class: 'co-kinds' }, ui.chip(kw[0] + (kw.length > 1 ? ` +${kw.length - 1}` : ''), { kind: 'plain' })) : null,
            r.nextStep ? h('span', { class: 'sub' }, nextText(r)) : r.contact ? dim(r.contact) : null); }));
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
    // a quiet chip row: where the week starts (each part's count is in its own title)
    return h('div', { class: 'stack' }, h('div', { class: 'co-chips' }, ui.chip(`Since Monday ${day(w.monday)}`, { kind: 'idle', icon: 'calendar' }), ui.hint(`Weeks start on Monday in your time zone. Today is ${day(w.today)}.`, { title: 'This week' })),
      h('div', { class: 'co-week' },
        box('Stage moves', x.stepsWhy, items.moves, (s) => h('div', { class: 'co-item' }, h('span', null, `${s.companyName || s.dealTitle}: ${s.fromLabel ? s.fromLabel + ' to ' : ''}${s.toLabel}`),
          dim([day(s.at), s.by ? `by ${s.by}` : '', s.file ? fileWords(s) : '', s.nextStep ? `next: ${s.nextStep}${s.nextDate ? ' by ' + day(s.nextDate) : ''}` : ''].filter(Boolean).join(' · '))), 'No stage moves yet'),
        box('News', x.newsWhy, items.news, (n) => h('div', goTo(n.companyId), h('span', null, coName(n.companyId) ? `${coName(n.companyId)}: ` : '', link(n.url, n.title)),
          dim(`${n.host || hostOf(n.url)} · ${n.published ? day(n.published) : 'date not shown'} · read ${readDay(n.readAt)}`)), 'No news yet'),
        box('Suggestions waiting', x.waitingWhy, items.waiting, (s) => h('div', goTo(s.companyId), h('span', null, `${s.data?.name || s.data?.email || s.data?.title || 'A suggestion'}${s.data?.role ? ', ' + s.data.role : ''}`),
          dim(`${coName(s.companyId)} · read ${readDay(s.readAt)}`)), 'Nothing waiting'),
        box('Next steps due by Sunday', '', items.due, (d) => h('div', goTo(d.companyId), h('span', { class: d.due === 'overdue' ? 'due' : '' }, `${d.nextStep || 'Next step not written'} · ${day(d.nextDate)}${d.due === 'overdue' ? ' (late)' : ''}`),
          dim([d.companyName, d.title, d.stageLabel].filter(Boolean).join(' · '))), 'Nothing due this week')));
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
    const add = btn([ui.icon('add'), 'Add to team'], { kind: 'sm', onClick: async () => {
      if (!name.value.trim()) return ui.needs(name, 'Type the name.');
      const r = await act(() => api('m/sales/crm/team', { body: { name: name.value.trim(), role: role.value.trim() } }), (x) => `${x?.member?.name || name.value.trim()} is on your team list.`);
      if (r) { name.value = ''; role.value = ''; refresh(); }
    } });
    draw(team(), ''); refresh();
    ui.modal({ title: 'Your team', body: h('div', { class: 'stack salesm' }, h('p', { class: 'sub' }, TEAM_LINE), list, h('div', { class: 'co-form' }, name, role, add)), actions: [{ label: 'Close' }] });
  }

  // ---------------- one company's page
  function stopPoll() { if (cs.poll) { clearTimeout(cs.poll); cs.poll = null; } }
  // the company's parts, each behind its own tab: [key, tab words, icon]
  const PARTS = [['brief', 'Brief', 'file'], ['kinds', 'Kinds', 'kind'], ['contacts', 'Contacts', 'contact'], ['suggestions', 'Waiting', 'wait'], ['history', 'History', 'calendar'], ['news', 'News', 'globe'], ['mail', 'Mail', 'mail']];
  function paintPage(pane, c) {
    extras();   // the team list for "our person"
    const back = btn([ui.icon('back'), 'All companies'], { kind: 'ghost sm', onClick: () => { cs.openId = null; stopPoll(); crm.repaint(); } });
    const where = [c.city, c.country].filter(Boolean).join(', ');
    const head = h('div', { class: 'co-head' }, back, h('h3', null, c.name), c.site ? link(/^https?:/i.test(c.site) ? c.site : 'https://' + c.host, c.host) : dim('no site yet'), where ? dim(where) : null,
      h('span', { class: 'grow' }), ui.iconBtn('edit', 'Edit company', { kind: 'sm', onClick: () => crm.companyDialog(c) }),
      ibtn('Add contact', { icon: 'contact', onClick: () => crm.contactDialog(null, { companyId: c.id }) }), ibtn('New engagement', { icon: 'add', kind: 'tint sm', onClick: () => engagementDialog(c) }));
    // fact tiles: what the desk holds for it (its first kind, our person, where it stands); counts ride on the tabs
    const kw = kindWords(c); const place = placeOf(c.id, st.data.deals, stages());
    const fact = (icon, tone, value, label) => h('div', { class: 'sl-fact' }, h('span', { class: 'ti ' + tone }, ui.icon(icon)), h('div', { class: 'sl-fbody' }, h('div', { class: 'sl-fval' }, value), h('div', { class: 'sl-flab' }, label)));
    const facts = h('div', { class: 'sl-facts' }, fact('kind', 'brand', kw.length ? kw[0] + (kw.length > 1 ? ` +${kw.length - 1}` : '') : 'not set', 'Kind'),
      fact('user', 'info', c.ourPerson || 'not set', 'Our person'), fact('forward', 'live', place.stage ? (stages().find(s => s.id === place.stage)?.label || place.deal.stageLabel) : 'No engagement', 'Stage'));
    const grid = h('div', { class: 'co-page' });
    pane.replaceChildren(h('div', { class: 'co-view' }, head, facts, grid));
    // the page's own extras; kept for repaints of the same company, read again after a change
    const key = st.data;
    const draw = (p) => {
      if (cs.openId !== c.id || !grid.isConnected) return;
      const nodes = [briefCard(c), kindsCard(c), contactsCard(c, p), suggestionsCard(c, p), historyCard(c, p), newsCard(c, p), mailCard(c, p)];
      const at = Math.max(0, PARTS.findIndex(x => x[0] === cs.part));
      nodes.forEach((n, i) => { n.classList.add('co-part'); n.dataset.part = PARTS[i][0]; n.setAttribute('role', 'tabpanel'); n.setAttribute('aria-label', PARTS[i][1]); n.hidden = i !== at; });
      // a part's count (when the desk gave one) rides on its tab
      const tabs = ui.tabs(PARTS.map(([, label, icon], i) => ({ label: Number(nodes[i].dataset.n) > 0 ? [label, h('span', { class: 'co-n' }, nodes[i].dataset.n)] : label, icon })), at,
        (o, i) => { cs.part = PARTS[i][0]; nodes.forEach((n, k) => { n.hidden = k !== i; }); });
      grid.replaceChildren(tabs, h('div', { class: 'co-parts' }, ...nodes));
    };
    if (cs.page && cs.page.id === c.id && cs.page.key === key) return draw(cs.page.p);
    draw(null);
    pageData(c).then((p) => { cs.page = { id: c.id, key, p }; draw(p); });
  }
  /** Everything the company page shows; a part whose route is missing stays undefined and says so. */
  async function pageData(c) {
    const deals = st.data.deals.filter(d => d.companyId === c.id);
    const [pg, sg, nw, ml, ng, ...stp] = await Promise.all([read(`m/sales/crm/companies/${c.id}/page`), read(`m/sales/crm/suggestions?companyId=${encodeURIComponent(c.id)}&status=waiting`),
      read(`m/sales/crm/companies/${c.id}/news`), read(`m/sales/crm/companies/${c.id}/mail`), read('m/sales/crm/nudges'), ...deals.map(d => read(`m/sales/crm/deals/${d.id}/steps`))]);
    if (!pg.ok) return { failed: pg.notYet ? `This page is ${NOT_YET} on this desk.` : pg.failed };
    return { ...pg.data, suggestions: sg.ok ? sg.data.suggestions || [] : undefined, news: nw.ok ? nw.data.news || [] : undefined,
      mail: ml.ok ? ml.data.mail || [] : undefined, mailAdded: ml.ok ? ml.data.added || [] : [], mailAsks: ml.ok ? ml.data.asks || [] : [], mailLeftOut: ml.ok ? ml.data.leftOut || null : null, mailOn: ml.ok ? !!ml.data.mailOn : false,
      nudges: ng.ok ? new Map((ng.data.deals || []).filter(f => f.companyId === c.id).map(f => [f.dealId, f])) : null,
      steps: stp.every(x => x.ok) ? stp.flatMap((x, i) => (x.data.steps || []).map(s => ({ ...s, dealId: s.dealId || deals[i].id }))) : undefined };
  }
  /** A part of the company page: its tab says what it is; a count the desk gave rides on the tab (data-n). */
  const card = (title, ...kids) => { const n = String(title).match(/\((\d+)\)$/)?.[1]; return h('div', { class: 'card', dataset: n ? { n } : null }, ...kids); };
  const quiet = (text, more, title) => h('div', { class: 'sl-mline' }, dim(text), more ? ui.hint(more, { title }) : null);
  const loading = (p) => (!p ? [ui.spinner()] : p.failed ? [dim(p.failed)] : null);
  const notYet = (what) => dim(`${what} ${NOT_YET} on this desk.`);

  function briefCard(c) {
    const box = card('Brief');
    const start = btn([ui.icon('research'), h('span', null, c.briefId ? 'Research again' : 'Research this company')], { kind: 'ghost sm', onClick: async () => {
      start.disabled = true; start.lastChild.textContent = 'Starting…';
      try {
        const r = await api('m/research/company', { body: { name: c.name, site: c.site || c.host || '' } });
        try { await api(`m/sales/crm/companies/${c.id}/brief`, { body: { reportId: r.reportId } }); }
        catch (e) { if (!routeMissing(e)) throw e; }   // not kept on the record yet: shown on this page until the desk restarts
        toast('Research started. It reads its own site and news pages; the brief shows here when done. You can keep working.', 'ok');
        cs.briefFor = { ...(cs.briefFor || {}), [c.id]: r.reportId };
        await crm.load();
      } catch (e) { toast(routeMissing(e) ? 'Research is switched off. Switch it on in Settings › Modules.' : e.message, 'err'); start.disabled = false; start.lastChild.textContent = 'Research this company'; }
    } });
    const id = c.briefId || cs.briefFor?.[c.id];
    // no brief yet: one icon, one line, the action beside it, and how a brief is made behind the "i"
    if (!id) { box.append(h('div', { class: 'sl-empty' }, ui.empty('No brief yet', 'file'), start, ui.hint('The desk reads the company\'s own site and news that names it, and keeps a line only when a page says it. Nothing goes into the record by itself.', { title: 'Brief' }))); return box; }
    const body = h('div', { class: 'stack', style: { gap: '6px' } });
    box.append(body, h('div', { class: 'row' }, start));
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
      h('div', { class: 'row' }, ibtn('Team', { icon: 'users', onClick: teamDialog }), h('span', { class: 'sl-note' }, ui.icon('lock'), TEAM_LINE)),
      h('div', { class: 'row' }, follow, h('span', null, 'Follow news'), c.host ? null : quiet('Add its site first', 'So news about a company with the same name is not mixed in.', 'Follow news')));
  }
  function contactsCard(c, p) {
    const l = loading(p); if (l) return card('Contacts', ...l);
    const list = p.contacts || [];
    return card(`Contacts (${list.length})`, ...(list.length ? list.slice(0, 50).map(x => {
      const mail = (x.sources || []).find(s => s.from === 'from mail') ? ((p.mailAdded || []).find(a => !a.undone && a.email && a.email === x.email) || {}) : null;
      return h('div', { class: 'co-item' }, h('span', null, `${x.name || x.email}${x.role ? ' · ' + x.role : ''}`), dim([x.name && x.email, x.phone].filter(Boolean).join(' · ')),
        mail ? h('div', { class: 'row' }, ui.chip('Added from mail', { kind: 'info', icon: 'mail' }), mail.undo ? ibtn('Undo', { icon: 'undo', onClick: async () => {
          try { const r = await api(`m/sales/crm/mail-added/${encodeURIComponent(mail.undo)}/undo`, { body: {} }); if (r.removed) toast(`Taken back: ${r.name} is no longer a contact.`, 'ok'); else toast(r.why || 'It was not taken back.', 'err'); await crm.load(); }
          catch (e) { toast(routeMissing(e) ? `Undo is ${NOT_YET} on this desk.` : e.message, 'err'); }
        } }) : null) : null);
    }) : [ui.empty('No contacts yet', 'contact')]), list.length > 50 ? dim(`and ${list.length - 50} more: search the Contacts tab.`) : null);
  }
  function suggestionsCard(c, p) {
    // the lawful-use line stays in sight; the full rule of how people are found is behind its "i"
    const rule = h('div', { class: 'lawful sl-mline' }, ui.safety(st.data.lawful || 'You are responsible for contacting people lawfully.', 'slow', 'user'), ui.hint(st.data.peopleRule || PEOPLE_WORDS, { title: 'Finding people' }));
    const find = ibtn('Find people', { icon: 'search', title: 'Reads its own public pages, press pages and news that names it', onClick: async () => {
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
      h('div', { class: 'row' }, btn([ui.icon('check'), 'Keep'], { kind: 'sm', onClick: () => decide(s, 'keep') }), btn([ui.icon('close'), 'Drop'], { kind: 'ghost sm', onClick: () => decide(s, 'drop') })))) : [c.host ? quiet('Nothing waiting', 'Find people reads its public pages and puts each person here.', 'Suggestions') : quiet('Nothing waiting. Add its site first.', 'Add its site with Edit first, so people at a company with the same name are not mixed in.', 'Suggestions')]),
      c.host ? h('div', { class: 'row' }, find) : null);
  }
  function historyCard(c, p) {
    const deals = st.data.deals.filter(d => d.companyId === c.id);
    const l = loading(p); if (l) return card('Engagement history', ...l);
    if (!deals.length) return card('Engagement history', quiet('No engagement yet', 'Press New engagement to start one at First talk.', 'Engagement history'));
    const steps = p.steps;
    // each engagement: its name and stage, its billing line and mail count as signs, its own people, its moves
    return card('Engagement history', h('div', { class: 'row co-eng-tools' }, h('span', { class: 'grow' }), ibtn('Billing stages', { icon: 'coins', onClick: billingStagesDialog })),
      ...deals.map(d => h('div', { class: 'co-item co-eng' },
      h('div', { class: 'co-eng-h' }, h('b', null, `${d.title} · ${d.stageLabel}`), ...billSigns(d), ...nudgeSigns(d, p),
        d.mail?.length ? h('span', { title: plural(d.mail.length, 'mail') }, ui.chip(String(d.mail.length), { kind: 'plain', icon: 'mail' })) : null),
      dim([d.ourPerson ? `our person: ${d.ourPerson}` : '', !d.people && d.contactName ? `their contact: ${d.contactName}` : '', d.nextStep ? `next: ${d.nextStep}${d.nextDate ? ' by ' + day(d.nextDate) : ''}` : ''].filter(Boolean).join(' · ')),
      d.people ? peopleRow(d, p) : null,
      ...(!steps ? [notYet('The step history is')] : steps.filter(s => s.dealId === d.id).map(s => h('span', { class: s.kind === 'billing' ? 'co-step-bill' : null }, s.kind === 'billing' ? ui.icon('coins') : null, `${day(s.at)}: ${s.fromLabel ? s.fromLabel + ' to ' : ''}${s.toLabel}`,
        dim([s.by ? ` · by ${s.by}` : '', s.file ? ` · ${fileWords(s)}` : '', s.note ? ` · ${s.note}` : ''].join(''))))),
      h('div', { class: 'row' }, d.open ? btn([ui.icon('forward'), 'Move stage'], { kind: 'ghost sm', onClick: () => moveDialog(d) }) : null, d.billing ? ibtn('Billing', { icon: 'coins', onClick: () => billingDialog(d) }) : null,
        ibtn('Papers', { icon: 'doc', onClick: () => papersDialog(d) })))));
  }
  /** Days in stage and the reasons code found (nudges.js), as signs: the days when the stage has a usual limit, then each
   *  reason other than a past-due invoice (billSigns shows that one). */
  function nudgeSigns(d, p) {
    const f = p?.nudges?.get(d.id); if (!f) return [];
    const tone = { step_overdue: 'slow', over_limit: 'slow', mail_draft: 'info', step_today: 'info' };
    const days = f.limit != null && !f.over ? h('span', { title: `Usual ${f.limit} days in ${f.stageLabel}` }, ui.chip(`${f.days} d`, { kind: 'plain', icon: 'clock' })) : null;
    return [days, ...(f.reasons || []).filter(r => r.code !== 'invoice_past_due').map(r => h('span', { class: 'rd-nudge', title: r.at ? day(r.at) : null }, ui.chip(r.label, { kind: tone[r.code] || 'plain', icon: r.icon })))];
  }
  /** The papers of one engagement by day: files kept on its steps with their key terms (each with the quote found in that
   *  file; a waiting term is kept or dropped by his press), and papers that came by mail and wait in Mail. */
  function papersDialog(d) {
    const list = h('div', { class: 'stack' }, ui.spinner()); const foot = h('div');
    const refresh = async () => {
      let r; try { r = await api(`m/sales/crm/deals/${d.id}/papers`); }
      catch (e) { list.replaceChildren(dim(routeMissing(e) ? `Papers are ${NOT_YET} on this desk.` : (ui.plainError ? ui.plainError(e) : e.message))); return; }
      foot.replaceChildren(r.draftLine && r.papers?.length ? ui.safety(r.draftLine, 'slow', 'warning') : '');
      list.replaceChildren(...(r.papers?.length ? r.papers.map(paperRow) : [h('div', { class: 'sl-empty' }, ui.empty('No papers yet', 'doc'))]));
    };
    const paperRow = (x) => h('div', { class: 'pp-row' },
      h('div', { class: 'pp-h' }, ui.icon(x.kind === 'mail' ? 'mail' : 'doc'), h('span', { class: 'grow' }, x.name), dim([day(x.at), x.stage].filter(Boolean).join(' · ')),
        x.kind === 'mail' ? ui.chip('Waiting in Mail', { kind: 'slow', icon: 'wait' }) : x.fileGone ? ui.chip('Moved or deleted', { kind: 'plain' })
          : ibtn(x.terms?.length ? 'Read again' : 'Key terms', { icon: 'scan', onClick: () => readTerms(x) })),
      ...(x.terms || []).filter(t => t.state !== 'dropped').map(termRow));
    const termRow = (t) => h('div', { class: 'pp-term', dataset: { term: t.id } },
      h('span', null, h('b', null, t.term), t.value ? `: ${t.value}` : ''), h('q', null, t.quote),
      t.state === 'waiting' ? h('div', { class: 'row' }, btn([ui.icon('check'), 'Keep'], { kind: 'sm', onClick: () => decideTerm(t, 'keep') }), btn([ui.icon('close'), 'Drop'], { kind: 'ghost sm', onClick: () => decideTerm(t, 'drop') }))
        : ui.chip('Kept', { kind: 'live', icon: 'check' }));
    async function decideTerm(t, how) {
      try { await api(`m/sales/crm/paper-terms/${t.id}/${how}`, { method: 'POST' }); await refresh(); }
      catch (e) { toast(ui.plainError ? ui.plainError(e) : e.message, 'err'); }
    }
    // the model on this PC reads first; before the text goes to an online model, the card says where, and only his Yes sends it
    async function readTerms(x) {
      toast('Reading the key terms…', '');
      try { const r = await api(`m/sales/crm/deals/${d.id}/papers/terms`, { body: { file: x.file } }); toast(r.found ? `${plural(r.found, 'term')} found${r.dropped ? `; ${r.dropped} left out (not in the file as written)` : ''}.` : 'No key term was found in the file as written.', r.found ? 'ok' : ''); }
      catch (e) {
        const ask = e?.data?.code === 'needs_yes' && e.data.ask;
        if (!ask) { toast(ui.plainError ? ui.plainError(e) : e.message, 'err'); return; }
        if (!(await ui.confirm(h('div', { class: 'stack salesm' }, h('p', null, ask.text)), { ok: 'Yes, send', title: 'Send the paper text?' }))) return;
        try { await api('m/sales/crm/papers/yes', { body: { dealId: d.id, file: x.file, key: ask.key } }); } catch (e2) { toast(ui.plainError ? ui.plainError(e2) : e2.message, 'err'); return; }
        return readTerms(x);
      }
      await refresh();
    }
    refresh();
    ui.modal({ title: `Papers: ${d.title}`, wide: true, body: h('div', { class: 'stack salesm' }, list, foot), actions: [{ label: 'Close' }] });
  }
  /** The billing line as signs: the stage with its amount, and "Past due" (decided by the desk in the owner's zone). */
  function billSigns(d) {
    const b = d.billing; if (!b?.stage) return [];
    const amt = b.value != null ? ` · ${fmt.money(b.value, b.currency || d.currency)}` : '';
    return [h('span', { title: b.due ? `Due ${day(b.due)}` : 'Billing' }, ui.chip(`${b.label || b.stage}${amt}`, { kind: 'info', icon: 'coins' })), b.pastDue ? ui.chip('Past due', { kind: 'slow', icon: 'warning' }) : null];
  }
  /** The people of one engagement, each with a role word; added and taken off on that engagement only. */
  function peopleRow(d, p) {
    return h('div', { class: 'row co-people', role: 'list', 'aria-label': `People on ${d.title}` }, h('span', { class: 'ti', 'aria-hidden': 'true' }, ui.icon('users')),
      ...d.people.map(x => h('span', { class: 'co-person', role: 'listitem' }, x.name, x.role ? dim(` · ${x.role}`) : null,
        ui.iconBtn('close', `Take ${x.name} off ${d.title}`, { kind: 'sm quiet', onClick: () => act(() => api(`m/sales/crm/deals/${d.id}/people/${encodeURIComponent(x.contactId)}`, { method: 'DELETE' }), `${x.name} is off ${d.title}.`) }))),
      ui.iconBtn('add', `Add a person to ${d.title}`, { kind: 'sm', onClick: () => personDialog(d, p) }));
  }
  function newsCard(c, p) {
    const l = loading(p); if (l) return card('News', ...l);
    if (!p.news) return card('News', notYet('News is'));
    return card(`News (${p.news.length})`, ...(p.news.length ? p.news.slice(0, 30).map(n => h('div', { class: 'co-item' }, h('span', null, n.seen ? null : ui.chip('new', { kind: 'sig' }), ' ', link(n.url, n.title)),
      dim(`${n.host || hostOf(n.url)} · ${n.published ? day(n.published) : 'date not shown'} · read ${readDay(n.readAt)}`), n.quote ? h('q', null, n.quote) : null))
      : [c.follow ? quiet('Nothing found yet', 'News is checked once a day for the companies you follow.', 'News') : quiet('Not followed', 'Switch on Follow news (under Kinds) to have the desk look for news about it.', 'News')]));
  }
  function mailCard(c, p) {
    const l = loading(p); if (l) return card('Mail', ...l);
    if (!p.mail) return card('Mail', notYet('Mail for a company is'));
    const asks = (p.mailAsks || []).filter(a => a.status === 'waiting');
    // with two or more open engagements the desk asks which one the paper is for: the owner picks, then it moves that one
    const answer = async (a, how) => {
      try { const r = await api(`m/sales/crm/mail-asks/${a.id}/${how}`, { body: {} }); toast(r?.text || (how === 'keep' ? 'Moved.' : 'Left as it was.'), 'ok'); await crm.load(); }
      catch (e) {
        const choices = e?.status === 409 && e.data?.field === 'dealId' ? e.data.choices || [] : [];
        if (!choices.length) { toast(routeMissing(e) ? `This is ${NOT_YET} on this desk.` : e.message, 'err'); return; }
        whichDialog(`Move to ${a.stageLabel}`, choices, 'Move', (dealId) => act(() => api(`m/sales/crm/mail-asks/${a.id}/keep`, { body: { dealId } }), (r) => r?.text || 'Moved.'));
      }
    };
    // a mail on no engagement while two or more are open asks which one; a placed one can be moved
    const live = openEngagements(c.id, st.data.deals);
    const place = (m) => (live.length > 1 ? h('select', { 'aria-label': 'Engagement', onchange: (e) => act(() => api(`m/sales/crm/mail-links/${m.id}/deal`, { method: 'PUT', body: { dealId: e.target.value || null } }), 'Placed.') },
      h('option', { value: '', selected: !m.dealId }, 'Which engagement?'), live.map(d => h('option', { value: d.id, selected: d.id === m.dealId }, d.title))) : null);
    const lo = p.mailLeftOut;
    const leftLine = lo ? dim(`So many mails came from this company that some were left out: ${[lo.asks ? `${lo.asks} paper ${lo.asks === 1 ? 'question' : 'questions'}` : '', lo.adds ? `${lo.adds} ${lo.adds === 1 ? 'sender' : 'senders'} not added as contacts` : ''].filter(Boolean).join(' and ')}. They are still in Mail.`) : null;
    return card(`Mail (${p.mail.length})`,
      ...(leftLine ? [leftLine] : []),
      ...asks.map(a => h('div', { class: 'co-item' }, h('span', null, `A mail carries "${a.file}". Move the engagement to ${a.stageLabel}?`), dim([a.from, a.subject, a.date ? fmt.when(a.date) : ''].filter(Boolean).join(' · ')),
        h('div', { class: 'row' }, btn([ui.icon('forward'), `Move to ${a.stageLabel}`], { kind: 'sm', onClick: () => answer(a, 'keep') }), btn('Leave it', { kind: 'ghost sm', onClick: () => answer(a, 'drop') })))),
      ...(p.mail.length ? p.mail.slice(0, 30).map(m => h('div', { class: 'co-item' + (live.length > 1 && !m.dealId ? ' co-pick' : '') }, h('span', null, m.subject || '(no subject)'),
        dim([m.kind === 'attachment' ? 'attachment' : '', m.from, m.date ? fmt.when(m.date) : ''].filter(Boolean).join(' · ')), place(m))) : [p.mailOn ? quiet('No mail linked yet', 'Mail from addresses on its own site shows here.', 'Mail') : quiet('No mail linked', 'Connect your mail in Mail; mail from addresses on its own site then shows here.', 'Mail')]));
  }

  // ---------------- dialogs: a new engagement; a stage move with a paper made from the owner's template
  function engagementDialog(c) {
    const title = h('input', { type: 'text', value: `${c.name} engagement`, 'aria-label': 'Name' });
    ui.modal({ title: `New engagement with ${c.name}`, body: h('div', { class: 'stack salesm' }, h('label', { class: 'f' }, 'Name', title), h('div', { class: 'sl-mline' }, dim(`Starts at ${stages()[0].label}`), ui.hint('Each move later is kept with its day, who made it and the paper.', { title: 'Engagement' }))), actions: [{ label: 'Cancel' },
      { label: 'Start', kind: '', onClick: async () => { const r = await act(() => api('m/sales/crm/deals', { body: { title: title.value.trim(), companyId: c.id, track: 'engagement', ownerId: c.ownerId || undefined } }), `Started: ${title.value.trim() || c.name} is at ${stages()[0].label}.`); return r ? undefined : false; } }] });
  }
  /** "Which one?": a pick among the company's open engagements, then go(dealId). */
  function whichDialog(title, choices, ok, go) {
    const sel = h('select', { 'aria-label': 'Engagement' }, choices.map(x => h('option', { value: x.id }, x.title)));
    ui.modal({ title, body: h('div', { class: 'stack salesm' }, h('label', { class: 'f' }, 'Engagement', sel)), actions: [{ label: 'Cancel' }, { label: ok, kind: '', onClick: async () => ((await go(sel.value)) ? undefined : false) }] });
  }
  /** A contact of the company joins one engagement, with a role word. */
  function personDialog(d, p) {
    const on = new Set((d.people || []).map(x => x.contactId));
    const list = (p?.contacts || []).filter(x => !on.has(x.id));
    if (!list.length) { ui.modal({ title: `People on ${d.title}`, body: h('div', { class: 'sl-empty' }, ui.empty('Every contact is on it', 'users'), ibtn('Add contact', { icon: 'contact', onClick: () => { document.getElementById('modal')?._close?.(); crm.contactDialog(null, { companyId: d.companyId }); } })), actions: [{ label: 'Close' }] }); return; }
    const who = h('select', { 'aria-label': 'Person' }, list.map(x => h('option', { value: x.id }, x.name || x.email)));
    const role = h('input', { type: 'text', 'aria-label': 'Role', placeholder: 'Role, for example Buyer or Legal', maxlength: '60' });
    ui.modal({ title: `Add to ${d.title}`, body: h('div', { class: 'stack salesm' }, h('label', { class: 'f' }, 'Person', who), h('label', { class: 'f' }, 'Role', role)), actions: [{ label: 'Cancel' },
      { label: 'Add', kind: '', onClick: async () => { const name = list.find(x => x.id === who.value)?.name || 'They'; const r = await act(() => api(`m/sales/crm/deals/${d.id}/people`, { body: { contactId: who.value, role: role.value.trim() } }), `${name} is on ${d.title}.`); return r ? undefined : false; } }] });
  }
  /** Move the billing line: a stage, and when he gives them the amount and due day. The desk only records it. */
  function billingDialog(d) {
    const b = d.billing || {}; const cur = b.currency || d.currency || st.data.currency || '';
    const to = h('select', { 'aria-label': 'Billing stage' }, billing().filter(s => s.id !== b.stage).map(s => h('option', { value: s.id }, s.label)));
    const amount = h('input', { type: 'number', min: '0', step: 'any', 'aria-label': 'Amount', value: b.value == null ? '' : String(b.value / 100) });
    const due = h('input', { type: 'date', 'aria-label': 'Due', value: b.due || '' });
    const note = h('input', { type: 'text', 'aria-label': 'Note', placeholder: 'Note (optional)' });
    ui.modal({ title: d.title, body: h('div', { class: 'stack salesm' }, b.label ? h('div', { class: 'sl-mline' }, ui.chip(b.label, { kind: 'info', icon: 'coins' })) : null,
      h('div', { class: 'co-form' }, h('label', { class: 'f' }, 'Billing stage', to), h('label', { class: 'f' }, cur ? `Amount (${cur})` : 'Amount', amount), h('label', { class: 'f' }, 'Due', due)),
      h('label', { class: 'f' }, 'Note', note), ui.safety('Nothing is billed or sent from here', 'live', 'shield')),
    actions: [{ label: 'Cancel' }, { label: 'Save', kind: '', onClick: async () => {
      const v = String(amount.value).trim(); if (v !== '' && !(Number(v) >= 0)) return ui.needs(amount, 'An amount is a number of zero or more.');
      const body = { to: to.value };
      if (v !== '' && Math.round(Number(v) * 100) !== b.value) body.valueMinor = Math.round(Number(v) * 100);
      if (due.value !== (b.due || '')) body.due = due.value;
      if (note.value.trim()) body.note = note.value.trim();
      const label = billing().find(s => s.id === to.value)?.label || '';
      const r = await act(() => api(`m/sales/crm/deals/${d.id}/billing`, { body }), `${d.title}: ${label}.`); return r ? undefined : false;
    } }] });
  }
  /** The billing stages: every name can change; his own stages can go while no deal or history row uses them. */
  function billingStagesDialog() {
    const list = h('div', { class: 'stack co-bill-list' });
    const draw = (stages) => list.replaceChildren(...stages.map(s => h('div', { class: 'row co-bill' }, h('input', { type: 'text', value: s.label, maxlength: '40', 'aria-label': `Name of ${s.label}`, dataset: { id: s.id } }),
      s.own ? ui.iconBtn('delete', `Remove ${s.label}`, { kind: 'sm quiet', onClick: async () => { const r = await act(() => api(`m/sales/crm/billing-stages/${encodeURIComponent(s.id)}`, { method: 'DELETE' }), `${s.label} is gone.`); if (r?.stages) draw(r.stages); } }) : null)));
    draw(billing());
    const name = h('input', { type: 'text', maxlength: '40', 'aria-label': 'New stage', placeholder: 'For example Deposit' });
    const add = ibtn('Add', { icon: 'add', onClick: async () => { if (!name.value.trim()) return ui.needs(name, 'Type the name.'); const r = await act(() => api('m/sales/crm/billing-stages', { body: { label: name.value.trim() } }), `${name.value.trim()} is added.`); if (r?.stages) { name.value = ''; draw(r.stages); } } });
    ui.modal({ title: 'Billing stages', body: h('div', { class: 'stack salesm' }, list, h('div', { class: 'co-form' }, name, add)), actions: [{ label: 'Cancel' },
      { label: 'Save', kind: '', onClick: async () => { const labels = Object.fromEntries([...list.querySelectorAll('input')].map(i => [i.dataset.id, i.value.trim()])); const r = await act(() => api('m/sales/crm/billing-stages', { method: 'PUT', body: { labels } }), 'Saved.'); return r ? undefined : false; } }] });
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
    ui.modal({ title: `Move ${d.title}`, wide: true, body: h('div', { class: 'stack salesm' }, h('div', { class: 'sl-mline' }, dim(`Now at ${d.stageLabel}`), ui.hint('The move is kept with today\'s day and you as who made it.', { title: 'Move' })),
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
