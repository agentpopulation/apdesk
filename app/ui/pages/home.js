// Home and the optional onboarding roles. Owned by the shell.
// chips: a suggestion is text, or { text, needsBusiness: true } when it means the owner's own business ("my product") and
// cannot be done until he has said what he sells; needs: the one part it uses beyond a model ('search', or a module id
// such as 'files', 'flows' or 'code'), so a ready task is offered only while that part works. team: the agents ticked by
// default on the first-start step (the Manager is always on); a role without a team list gets all five. hire: roles from
// the hire box (modules/agents/ui-roles.js) offered on the same step, ticked. picks: three modules first start offers as
// ticks for the role (nothing switches on without a tick). off: nothing is locked for any role.
export const ROLES = {
  business:     { name: 'Small business owner', desc: 'Sales, customers, invoices, marketing', off: [], labels: {}, team: ['coordinator', 'scout', 'closer', 'coder'], hire: ['finance', 'marketing', 'customer-care'], picks: ['mail', 'playbooks', 'payments'], chips: [{ text: 'Find 20 leads with sources for my product', needsBusiness: true, needs: 'search' }, 'Which invoices are still unpaid? Draft polite reminders', 'Draft a calm reply to an unhappy customer', { text: 'Plan one month of marketing for my business', needsBusiness: true }] },
  sales:        { name: 'Sales person', desc: 'Leads, outreach, follow-ups', off: [], labels: {}, team: ['coordinator', 'scout', 'closer'], picks: ['mail', 'company', 'tables'], chips: [{ text: 'Find 20 leads with sources for my product', needsBusiness: true, needs: 'search' }, 'Draft outreach to the top five leads', { text: 'Research this company before my call', needs: 'search' }, 'Draft a polite follow-up to a lead who went quiet'] },
  entrepreneur: { name: 'Entrepreneur', desc: 'Research, decisions, a morning brief', off: [], labels: {}, picks: ['company', 'bench', 'finder'], chips: [{ text: 'Research a market in depth', needs: 'search' }, 'Ask the Council: build or buy?', { text: 'Every morning at 8, brief me', needs: 'flows' }, 'List the three biggest risks in my plan'] },
  host:         { name: 'Short-stay host', desc: 'Guests, bookings, messages', off: [], labels: { sales: 'Guests', tasks: 'Bookings' }, team: ['coordinator', 'closer', 'operator'], picks: ['mail', 'calendar', 'channels'], chips: ['Draft a reply to my new booking request', { text: 'Compare my price with five nearby listings', needs: 'search' }, { text: "Every Friday, list next week's check-ins", needs: 'flows' }, 'Write house rules guests can read in a minute'] },
  educator:     { name: 'Educator', desc: 'Lessons, marking, class plans', off: [], labels: { tasks: 'Classes' }, team: ['coordinator', 'scout', 'coder'], picks: ['calendar', 'meetings', 'voice'], chips: ['Plan a 6-week course', { text: "Research three sources for tomorrow's lesson", needs: 'search' }, { text: 'Make a quiz from this file', needs: 'files' }, 'Write marking notes for a short essay'] },
  student:      { name: 'Student', desc: 'Study plans, research, notes', off: [], labels: { tasks: 'Study plan' }, team: ['coordinator', 'scout', 'coder'], picks: ['study', 'calendar', 'finder'], chips: [{ text: 'Research this topic and cite sources', needs: 'search' }, 'Make a revision plan for my exams', { text: 'Explain this file in plain words', needs: 'files' }] },
  developer:    { name: 'Developer', desc: 'Code runs, repos, tests, tool servers', off: [], labels: {}, team: ['coordinator', 'coder', 'scout'], picks: ['code', 'connect', 'doctor'], chips: [{ text: 'Run this script and show what it prints', needs: 'code' }, 'Review this code and list the risks', 'Explain this error message in plain words'] },
  researcher:   { name: 'Researcher', desc: 'Sources, citations, study notes', off: [], labels: {}, team: ['coordinator', 'scout'], picks: ['study', 'finder', 'bench'], chips: [{ text: 'Research this topic and cite sources', needs: 'search' }, { text: 'Compare three studies on this question', needs: 'search' }, { text: 'Summarise this PDF in plain words', needs: 'files' }] },
};
export const DEFAULT_CHIPS = [{ text: 'Find 20 leads with sources', needsBusiness: true, needs: 'search' }, 'Draft a polite reminder for an unpaid invoice', { text: 'Research a topic in depth', needs: 'search' }, { text: 'Every morning at 8, brief me', needs: 'flows' }];
/** Tasks that need a model and nothing else: what fills the three when a role's own tasks cannot run yet. */
export const MODEL_ONLY = ['Plan my week in three steps', 'Explain a hard idea in plain words', 'Draft a polite reminder for an unpaid invoice', 'Turn my notes into a short checklist'];
export const chipsFor = (roleId) => ROLES[roleId]?.chips || DEFAULT_CHIPS;
export const chipText = (c) => typeof c === 'string' ? c : String(c?.text || '');
export const chipNeedsBusiness = (c) => !!(c && typeof c === 'object' && c.needsBusiness);
/** The five starting agents; the team ticked by default for a role (all five when the role has no opinion). */
export const STARTING_TEAM = ['coordinator', 'scout', 'closer', 'operator', 'coder'];
export const teamFor = (roleId) => ROLES[roleId]?.team || STARTING_TEAM;
/** The roles to hire offered (ticked) on the first-start step for a role; none for most. */
export const hiresFor = (roleId) => ROLES[roleId]?.hire || [];
/** The three modules first start offers as ticks for a role; none without a role. */
export const picksFor = (roleId) => ROLES[roleId]?.picks || [];

/** The first ten minutes: three tasks whose needs are met now. facts: { business (he said what he sells), on(id) (a module
 *  is on), search (search works), model (a model has answered; false only when known not to) }. The role's own tasks
 *  first; then tasks that need a model alone. Never two the same. */
export function readyTasks(roleId, facts = {}) {
  const on = typeof facts.on === 'function' ? facts.on : () => true;
  const fits = (c) => {
    if (chipNeedsBusiness(c) && !facts.business) return false;
    const need = typeof c === 'object' ? c?.needs : null;
    if (!need) return true;
    if (facts.model === false) return false;
    return need === 'search' ? facts.search !== false && on('search') : on(need);
  };
  const out = [], seen = new Set();
  for (const c of [...(facts.model === false ? [] : chipsFor(roleId).filter(fits)), ...MODEL_ONLY]) {
    const t = chipText(c); if (!t || seen.has(t)) continue;
    seen.add(t); out.push(c); if (out.length === 3) break;
  }
  return out;
}

/** The feed as Home draws it: the approvals (the route's own list, the waiting number), then the drafts, findings and
 *  questions in the route's order; at most 20 in all. A route without feed lists the approvals alone. */
export function feedRows(d = {}) {
  const approvals = (Array.isArray(d.approvals) ? d.approvals : []).slice(0, 20);
  const rest = (Array.isArray(d.feed) ? d.feed : []).filter(r => r && r.kind !== 'approval' && r.id != null).slice(0, 20 - approvals.length);
  return { approvals, rest };
}

/** Open a feed row's place (its page address, '#/mail/drafts/<id>'). */
export function openPlace(ui, place) {
  const parts = String(place || '').replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean).map(p => { try { return decodeURIComponent(p); } catch { return p; } });
  if (parts.length) ui.go(...parts);
}
const up = (p) => String(p || '').replace(/\/[^/]*$/, '');
const sameText = (a, b) => ['to', 'toName', 'subject', 'body', 'text', 'link', 'target'].every(k => String(a?.[k] ?? '') === String(b?.[k] ?? ''));
/** The item as Home shows it: the module's own send-check warnings, who it goes to (a name before a chat id), its subject,
 *  its link and all of its text; and, as the Sales page says, when Mail is off. */
function fullText(h, x, more = {}) {
  const line = (k, v) => v ? h('div', { class: 'row' }, h('span', { class: 'sub' }, k), h('span', null, String(v))) : null;
  const warns = (Array.isArray(more.warns) ? more.warns : []).map(w => String(w?.text ?? w ?? '')).filter(Boolean);
  const mark = (t) => h('div', null, typeof more.safety === 'function' ? more.safety(t, 'slow') : t);   // the shared warm mark
  return h('div', { class: 'stack' }, ...warns.map(mark),
    line('To', x.toName || x.to), line('Where', x.networkName || x.channelName), line('Subject', x.subject), line('Link', x.link),
    h('div', { class: 'draft', style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, String(x.body ?? x.text ?? '')),
    more.mailOn === false ? h('div', { class: 'sub' }, 'Mail is off, so it will be marked approved but not sent.') : null);
}
async function readItem(ui, r, a) {
  const one = up(a.call.path);
  try { const x = await ui.api(one); if (x?.send) return { shown: x.send, post: x.send, checked: true, more: { warns: x.check?.warns, mailOn: x.mailOn } }; } catch {}
  try { const x = await ui.api(up(one)); const d = (x?.items || x?.drafts || []).find(i => String(i?.id) === String(r.id)); if (d) return { shown: d, post: {}, checked: false }; } catch {}
  return null;
}
/** "Send from Home after the full text opens": the item is read as stored now and all of it is shown;
 *  only the press in that view acts, posting back the item shown. A module that compares the posted item itself
 *  (mail, sales) refuses a changed draft; for the others the item is read again after the ask, and the yes is given only
 *  when it is still the text shown. No full text to show: its place opens. Never one click. */
export async function openAndDo(ui, r, a) {
  const got = await readItem(ui, r, a);
  if (!got) { openPlace(ui, r.place); return null; }
  if (!(await ui.confirm(fullText(ui.h, got.shown, { ...got.more, safety: ui.safety }), { ok: a.label || 'Send', title: r.title || 'Look at it first' }))) return null;
  const res = await ui.api(a.call.path, { method: a.call.method || 'POST', body: got.post });
  if (!got.checked) { const again = await readItem(ui, r, a); if (!again || !sameText(again.shown, got.shown)) throw new Error('The draft changed. Look at it again.'); }
  const row = res?.approvalId ? await ui.decide(res.approvalId, 'approve') : null;
  if (res?.approvalId && row?.status !== 'approved') throw new Error('Not sent. Look at it again.');
  return res;
}

/** My asks (the Chat module's route): his own saved asks, at most 12 of at most 200 characters. null: the route is not
 *  there or cannot be read, so Home shows the role's tasks with no editor. */
export const cleanAsks = (list) => (Array.isArray(list) ? list : []).map(s => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)).filter(Boolean).slice(0, 12);
export async function loadMyAsks(api) { try { const r = await api('/api/m/chat/my-asks'); return Array.isArray(r?.asks) ? cleanAsks(r.asks) : null; } catch { return null; } }
export async function saveMyAsks(api, list) { const r = await api('/api/m/chat/my-asks', { body: { asks: cleanAsks(list) } }); return cleanAsks(r?.asks); }

/** The small quiet "Custom" tag beside a module the owner added himself (the module list carries custom: true); nothing
 *  when the field is false or missing. */
export const customTag = (h, m) => m?.custom === true ? h('span', { class: 'tag-custom', 'data-apd': 'custom-tag' }, 'Custom') : null;

/** extra: more settings saved with the role in the same call (first start: the place shown and step two kept open). */
export async function applyRole(ui, id, extra = {}) {
  const r = await ui.api('settings', { body: { ...extra, role: id || null, onboarded: true } });
  ui.state.settings = r.settings;
}

/** The five starting agents and their avatar families (a hired role has none, so it shows no avatar). */
const AV_ROLE = { coordinator: 'mgr', scout: 'res', closer: 'sal', operator: 'ops', coder: 'cod' };

function cssOnce() {
  if (document.getElementById('apd-home-css')) return;
  document.head.append(Object.assign(document.createElement('link'), { id: 'apd-home-css', rel: 'stylesheet', href: '/ui/pages/home.css' }));
}
/** A waiting task that waits on an approval is the same thing as that approval's row: it is said once, there. */
const forApproval = (j, approvals) => approvals.some(a => a.jobId && a.jobId === j?.id) || /^Waiting for your approval/.test(String(j?.detail || ''));

export async function homePage(el, ui) {
  const { h, api, fmt, icon } = ui;
  const { placeIcon } = await import('/ui/icons.js');   // a browser path: Node tests import this file for its roles only
  cssOnce();
  // every Home rule is written under #view.hm, so nothing of it reaches another page; the class goes when Home is left
  el.classList.add('scroll', 'hm');
  ui.onLeave?.(() => el.classList.remove('hm'));
  const set = ui.state.settings;
  const role = ROLES[set.role];
  let hour = new Date().getHours();
  try { hour = Number(new Date().toLocaleString('en-GB', { hour: 'numeric', hour12: false, timeZone: set.timeZone || undefined })); } catch {}   // the desk refuses a zone it cannot use; this is the last guard
  const hello = hour < 4 ? 'Hello' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  // the quiet line under the greeting: the city only when settings carry one, then the time and date in the owner's zone
  const when = h('div', { class: 'hm-when', 'data-apd': 'home-when' });
  const paintWhen = () => {
    const now = new Date(); let day = '';
    try { day = now.toLocaleDateString(set.locale || undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: set.timeZone || undefined }); } catch { day = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }); }
    const city = String(set.city || '').trim();
    const parts = [city ? [icon('location'), city] : null, [icon('clock'), fmt.time(now.toISOString())], [icon('calendar'), day]].filter(Boolean);
    when.replaceChildren(...parts.flatMap((p, i) => [i ? h('span', { class: 'sep', 'aria-hidden': 'true' }) : null, h('span', { class: 'it' }, ...p)]).filter(Boolean));
  };
  paintWhen();
  const clock = setInterval(() => { if (!when.isConnected) return clearInterval(clock); paintWhen(); }, 30000);
  ui.onLeave?.(() => clearInterval(clock));

  const bench = h('div', { class: 'hm-slot' }), stopped = h('div', { class: 'hm-slot' });
  const grid = h('div', { class: 'hm-grid' }), wait = h('div', { class: 'hm-wait' }), tiles = h('div', { class: 'hm-tiles' });
  const listHead = h('h3', null, 'Recent'), list = h('div', { class: 'nrows' });
  const toTasks = ui.iconBtn('tasks', 'Open Tasks', { kind: 'sm quiet', onClick: () => ui.go('tasks') });
  // My asks: his own saved asks change here (the pen); hidden while the Chat route is not there
  const editBtn = ui.iconBtn('edit', 'Change your asks', { kind: 'sm quiet', hidden: true, 'data-apd': 'home-my-edit', onClick: () => { editing = true; paintList(); } });
  const card = h('div', { class: 'card hm-list' }, h('div', { class: 'hm-head' }, listHead, h('span', { class: 'grow' }), editBtn, toTasks), list);
  const places = h('div', { class: 'hm-places' }), placesSec = h('div', { class: 'hm-sec', hidden: true }, ui.section('More places'), places);
  grid.append(wait, tiles, card);
  // the ask bar hands the words to Chat, ready in its box, the way the suggestions do; nothing is sent from Home
  const askIn = h('input', { type: 'text', placeholder: 'Ask your team', 'aria-label': 'Ask your team', 'data-apd': 'home-ask' });
  const toChat = (text) => { try { sessionStorage.setItem('apd-prefill', text); sessionStorage.removeItem('apd-prefill-chip'); } catch {} ui.go('chat'); };
  const ask = h('form', { class: 'hm-ask thin', onsubmit: (e) => { e.preventDefault(); const t = askIn.value.trim(); if (t) toChat(t); else askIn.focus(); } },
    askIn, ui.iconBtn('send', 'Take to Chat', { kind: 'send', type: 'submit' }));
  el.append(
    h('div', { class: 'hm-hello' },
      h('div', { class: 'hm-title' }, h('h2', { class: 'hm-greet' }, hello + (set.ownerName ? ', ' + set.ownerName : '')),
        role ? ui.hint(`${role.name}: ${role.desc}.`, { title: 'Set up for' }) : null),
      when),
    bench, stopped, grid, ask, placesSec);

  // "More places": only the owner's places the menu does not show right now (hidden, or past its arrows), by the menu's own name
  const mods = () => ui.state.modules.filter(m => m.on && m.kind !== 'core' && (m.menu || []).length);
  const BAR_TOOL = { doctor: 'doc' };   // a place that is a top-bar icon is in sight while that icon is
  const shown = (id) => {
    const tool = BAR_TOOL[id] && document.getElementById(BAR_TOOL[id]);
    if (tool && !tool.hidden) return true;
    const menu = document.getElementById('menu'), b = menu?.querySelector(`[data-v="${CSS.escape(id)}"]`);
    if (!menu || !b) return false;
    const r = b.getBoundingClientRect(), mr = menu.getBoundingClientRect();
    return r.width > 0 && r.left >= mr.left - 1 && r.right <= mr.right + 1;
  };
  // each place by the name the menu gives it; what it is for (the first sentence of its description) is its title
  const what = (m) => (String(m.description || '').match(/^.*?\.(?=\s|$)/) || [''])[0].trim() || 'Open it.';
  const paintPlaces = () => {
    const more = mods().filter(m => !shown(m.menu[0].id));
    places.replaceChildren(...more.map(m => { const name = ui.label(m.menu[0].id, m.menu[0].label || m.name); return h('button', { class: 'hm-place thin', type: 'button', title: `${name}: ${what(m)}`, onclick: () => ui.go(m.menu[0].id) }, h('span', { class: 'ti' }, icon(placeIcon(m.menu[0].id))), h('span', { class: 'nm' }, name), customTag(h, m)); }));
    placesSec.hidden = !more.length;
  };
  let resizeT = 0;
  const onResize = () => { clearTimeout(resizeT); resizeT = setTimeout(paintPlaces, 150); };
  window.addEventListener('resize', onResize);
  ui.onLeave?.(() => { window.removeEventListener('resize', onResize); clearTimeout(resizeT); });

  // one feed row: what it is, its title (pressed: its place opens), when, and the module's own buttons; a send opens the
  // full text first (openAndDo). While Panic holds the desk the buttons wait.
  const KIND_ICON = { draft: 'edit', finding: 'bulb', question: 'hint' };
  const feedRow = (r) => {
    const halted = !!ui.state.panic?.halted;
    const act = (a) => ui.iconBtn(a.icon || 'check', a.label || 'Do it', { kind: 'sm quiet', disabled: halted, onClick: async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try { if (a.needsShow) await openAndDo(ui, r, a); else await api(a.call.path, { method: a.call.method || 'POST', body: {} }); }
      catch (x) { ui.toast?.(x.message, 'err'); }
      finally { b.disabled = false; paint(); } } });
    const at = r.at > 0 ? fmt.ago(new Date(r.at).toISOString()) : '';
    return h('div', { class: 'nrow hm-feed', 'data-kind': r.kind },
      h('span', { class: 'ti' }, icon(KIND_ICON[r.kind] || 'hint')),
      h('button', { class: 'nm hm-fnm', type: 'button', title: at || null, onclick: () => openPlace(ui, r.place) }, r.title || 'Open'),
      h('span', { class: 'hm-acts' }, ...(r.actions || []).map(act)));
  };

  // the list card: recent rows; with fewer than three, the asks follow (into Chat's box, never sent). His own asks when he
  // saved some (on a used desk too, three in a row), else three tasks ready on this desk for his role.
  const my = await loadMyAsks(api);
  let lastRec = [], editing = false;
  const facts = () => ({ business: !!String(set['business.about'] || '').trim(), on: (id) => ui.moduleOn(id), search: ui.moduleOn('search') });
  const sugg = () => mine.length
    ? mine.map(t => h('button', { class: 'chip hm-sugg', type: 'button', onclick: () => toChat(t) }, icon('spark'), h('span', null, t)))
    : readyTasks(set.role, facts()).map(c => h('button', { class: 'chip hm-sugg', type: 'button', onclick: () => { try { sessionStorage.setItem('apd-prefill', chipText(c)); sessionStorage.setItem('apd-prefill-chip', JSON.stringify({ text: chipText(c), needsBusiness: chipNeedsBusiness(c) })); } catch {} ui.go('chat'); } }, icon('spark'), h('span', null, chipText(c))));
  let mine = my || [];
  const editor = () => {
    const rows = mine.length ? [...mine] : readyTasks(set.role, facts()).map(chipText);
    const box = h('div', { class: 'hm-edit', 'data-apd': 'home-my-asks' });
    const save = async (list, b) => { if (b) b.disabled = true; try { mine = await saveMyAsks(api, list); editing = false; paintList(); } catch (x) { ui.toast?.(x.message, 'err'); if (b) b.disabled = false; } };
    const move = (i, j) => { [rows[i], rows[j]] = [rows[j], rows[i]]; draw(); };
    const draw = () => box.replaceChildren(
      ...rows.map((t, i) => h('div', { class: 'hm-er' },
        h('input', { type: 'text', value: t, maxlength: '200', 'aria-label': `Ask ${i + 1}`, oninput: (e) => { rows[i] = e.target.value; } }),
        ui.iconBtn('arrow-up', 'Move up', { kind: 'sm quiet', disabled: i === 0, onClick: () => move(i, i - 1) }),
        ui.iconBtn('arrow-down', 'Move down', { kind: 'sm quiet', disabled: i === rows.length - 1, onClick: () => move(i, i + 1) }),
        ui.iconBtn('delete', 'Remove', { kind: 'sm quiet', onClick: () => { rows.splice(i, 1); draw(); } }))),
      h('div', { class: 'row hm-eb' },
        ui.btn([icon('add'), 'Add'], { kind: 'ghost sm', disabled: rows.length >= 12, onClick: () => { rows.push(''); draw(); box.querySelectorAll('input')[rows.length - 1]?.focus(); } }),
        ui.btn([icon('restore'), 'Restore'], { kind: 'quiet sm', title: 'Back to the tasks for your role', onClick: (e) => save([], e.currentTarget) }),
        h('span', { class: 'grow' }),
        ui.btn('Cancel', { kind: 'quiet sm', onClick: () => { editing = false; paintList(); } }),
        ui.btn([icon('check'), 'Save'], { kind: 'tint sm', onClick: (e) => save(rows, e.currentTarget) })));
    draw();
    return box;
  };
  const paintList = () => {
    const rec = lastRec;
    if (editing) { listHead.textContent = 'Your asks'; toTasks.hidden = true; editBtn.hidden = true; list.replaceChildren(editor()); return; }
    listHead.textContent = rec.length ? 'Recent' : mine.length ? 'Your asks' : 'Try asking';
    toTasks.hidden = !rec.length;
    editBtn.hidden = my === null;
    // a used desk: his own asks stay, as one short row of three under Recent (the pen changes them)
    const myRow = mine.length ? [h('div', { class: 'lbl hm-trylbl' }, 'Your asks'), h('div', { class: 'hm-myrow', 'data-apd': 'home-my-row' }, ...sugg().slice(0, 3))] : [];
    list.replaceChildren(...(!rec.length ? sugg() : rec.length < 3 ? [...rec, h('div', { class: 'lbl hm-trylbl' }, 'Try asking'), ...sugg().slice(0, 5 - rec.length)] : [...rec, ...myRow]));
  };

  const paint = async () => {
    let d; try { d = await api('home'); } catch (e) { list.replaceChildren(ui.empty(e.message)); return; }
    await ui.refreshStopped?.();
    // the note Bench mode left while the owner was away, at the top (the module's own card)
    if (ui.moduleOn('bench')) { try { await (await ui.moduleUi('bench')).homeCard?.(bench, ui); } catch { bench.replaceChildren(); } } else bench.replaceChildren();
    stopped.replaceChildren(...[ui.stoppedSection?.()].filter(Boolean));
    const owners = (list) => list.filter(j => !j.quiet);   // the desk's own upkeep stays in Tasks › Housekeeping
    const lead = (agentId, fallback) => AV_ROLE[agentId] ? ui.agentAv(AV_ROLE[agentId], { size: 'sm', label: ui.agentLine(agentId) }) : fallback;

    // Waiting for you: the approvals (the same list and the same number as the bar's "waiting for you"), then the drafts,
    // findings and questions of the feed, each with its own buttons in place; at most 20 rows in all
    const { approvals, rest } = feedRows(d);
    const n = d.approvals.length;
    const busy = n > 0 || rest.length > 0;
    grid.classList.toggle('calm', !busy);
    wait.replaceChildren(...(busy ? [h('div', { class: 'vtile hm-waitt' + (n ? ' warm' : ''), 'data-apd': 'home-waiting' },
      h('div', { class: 'hm-head' }, h('span', { class: 'ti slow' }, icon('wait')),
        n ? ui.btn([icon('check'), 'Review'], { kind: 'ghost sm', onClick: () => ui.openApprovals() }) : null),
      h('div', { class: 'nrows hm-wl', 'data-apd': 'home-feed' }, ...approvals.map(a => { const word = (a.action === 'install' || a.action === 'custom') && typeof a.payload?.doing === 'string' ? a.payload.doing : (ui.ACTION_WORDS?.[a.action] || 'Action'); return ui.row({ name: a.title, lead: lead(a.agentId, 'wait'), status: word, title: `${ui.whoAsks(a)} · ${word}`, onClick: () => ui.openApprovals() }); }),
        ...rest.map(feedRow)),
      n ? h('span', { class: 'val' }, String(n)) : null, h('span', { class: 'lab' }, n ? 'Waiting for you' : 'For you'))] : []));
    // nothing waits: a calm tile among the others, with the green reassurance
    const calm = busy ? null : h('div', { class: 'vtile hm-calm', 'data-apd': 'home-waiting' }, h('span', { class: 'ti live' }, icon('shield')),
      h('span', { class: 'val' }, '0'), ui.safety('Nothing waiting', 'live'));

    // the tiles: the route's own numbers; each opens its place as before
    const run = owners(d.jobs.running);
    const steps = run.length ? h('span', { class: 'hm-steps' }, ...run.slice(0, 4).map(j => h('span', { class: 'hm-step' }, h('span', { class: 'fill', style: { width: fmt.pct(j.progress) } })))) : null;
    const running = ui.tile({ icon: 'tasks', value: d.jobs.summary.running, label: 'Running now', tone: 'brand', art: steps, onClick: () => ui.go('tasks') });
    if (running && run.length) running.title = run.map(j => `${j.title}: ${fmt.pct(j.progress)}`).join('\n');
    tiles.replaceChildren(...[calm,
      ui.tile({ icon: 'users', value: d.agents, label: 'Agents ready', tone: 'live', onClick: () => ui.go('agents') }),
      running,
      ui.tile({ icon: 'check', value: d.jobs.summary.done, label: 'Tasks done', tone: 'info', onClick: () => ui.go('tasks') }),
      // beside the waiting tile the fourth cell is what did not finish (Tasks lists it); a calm desk has the calm tile there
      busy ? ui.tile({ icon: 'retry', value: d.jobs.summary.failed, label: 'Did not finish', tone: 'sig', onClick: () => ui.go('tasks') }) : null,
    ].filter(Boolean));

    // Recent: a task that waits for the owner's words, the last chats, what finished; one status per row
    const rec = [
      ...owners(d.jobs.waiting).filter(j => !forApproval(j, d.approvals)).map(j => ui.row({ name: j.title, lead: lead(j.agentId, 'wait'), status: h('span', { class: 'st hm-due' }, fmt.ago(j.updated) || 'Now'), title: j.detail || 'Waiting for you', onClick: () => ui.go('tasks') })),
      ...(d.recent || []).map(c => ui.row({ name: c.title || 'Chat', lead: 'chat', status: h('span', { class: 'hm-go', 'aria-hidden': 'true' }, icon('open')), title: c.last || null, 'aria-label': 'Open ' + (c.title || 'Chat'), onClick: () => ui.go('chat', c.id) })),
      ...owners(d.jobs.done).slice(0, 6).map(j => ui.row({ name: j.title, lead: 'check', status: fmt.ago(j.finished) || null, onClick: () => j.chatId ? ui.go('chat', j.chatId) : ui.go('tasks') }))].slice(0, 6);
    lastRec = rec;
    paintList();
    requestAnimationFrame(paintPlaces);
  };
  await paint();
  ui.on('job', paint); ui.on('approval', paint); ui.on('modules', paint); ui.on('panic', paint); ui.on('bench', paint); ui.on('memory', paint);   // a fact waiting, kept or dropped
}
