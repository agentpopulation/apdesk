// The shell: top bar, the official menu, theme, Panic, approvals, Home, onboarding, Settings frame, module pages.
import * as kit from '/ui/kit.js';
import { homePage, ROLES, applyRole, teamFor, hiresFor, STARTING_TEAM } from '/ui/pages/home.js';
import { settingsPage, coreSettingsSections, ABOUT_MAX, ABOUT_HELP, placeChoice, placeOptions, modernZone } from '/ui/pages/settings.js';
import { trackerPage, trackerBody } from '/ui/pages/tracker.js';
import { MENU_KEY, cleanMenu, arrangeMenu, firstPlace, placeName, tabTitle, cutPlaces, menuEnds } from '/ui/menus.js';
import { mergeJob, runningCount, needsYou, updateReady, leftWords, popShowsDownloads, whoAsks, jobWho, trackWriting, writingWords, setAgentLine, agentLineOf } from '/ui/tracker-data.js';
import { showChooser, switcherMenu, personAvatar, takeEntryNotice } from '/ui/people.js';
import { usualFor } from '/ui/place-usual.js';
import { icon, mark, placeIcon } from '/ui/icons.js';
const { $, $$, h, api, toast } = kit;

const OFFICIAL = [['chat', 'Chat'], ['research', 'Research'], ['tasks', 'Tasks'], ['sales', 'Sales'], ['files', 'Files'], ['agents', 'Agents'], ['models', 'Models'], ['settings', 'Settings']];
const state = { settings: {}, security: {}, panic: { halted: false }, modules: [], agents: [], jobs: {}, pendingApprovals: [], stoppedApprovals: [], route: { page: 'chat', parts: [], params: {} }, me: null, people: [], multi: false };
const listeners = new Map();          // event type -> Set(fn)
let pageCleanup = [];                 // unsubscribe + unmount for the page on screen
const loaded = new Map();             // module id -> ui.js exports

const ui = {
  ...kit, state,
  go(page, ...parts) { location.hash = '#/' + [page, ...parts.filter(x => x != null && x !== '')].map(encodeURIComponent).join('/'); },
  /** Listen to a server event while this page is on screen. Any type the server emits: job, approval, chat, panic, modules, agents, settings, security, models, toast, and whatever a module emits with ctx.events.emit. */
  on(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); const off = () => listeners.get(type)?.delete(fn); pageCleanup.push(off); return off; },
  /** Run when the page leaves the screen (timers, streams). */
  onLeave(fn) { pageCleanup.push(fn); },
  moduleOn: (id) => state.modules.some(m => m.id === id && m.on),
  agent: (id) => state.agents.find(a => a.id === id) || null,
  /** The one line that names an agent on screen ("Kent · Secretary", or the role alone): pass the agent or its id. */
  agentLine: (a) => agentLineOf(typeof a === 'string' ? state.agents.find(x => x.id === a) || null : a),
  whoAsks: (a) => whoAsks(state.agents, a),
  label: (page, fallback) => ownName(page) || roleLabel(page, fallback),
  /** The owner's name for a menu place (his own name, else the default), for a module's own texts; null when it is not a place. */
  placeName: (id) => placeName(basePlaces(), state.settings[MENU_KEY], id),
  /** Every menu place in the default order with its default name (Settings › Menu lists these). */
  menuPlaces: () => basePlaces(),
  /** Keep the owner's menu (names, order, hidden, first place) for this desk; null is the default menu. */
  async saveMenu(menu) { const r = await api('settings', { body: { [MENU_KEY]: menu == null ? null : cleanMenu(menu) } }); state.settings[MENU_KEY] = r.settings[MENU_KEY] ?? null; paintMenu(); return state.settings[MENU_KEY]; },
  refresh: () => refresh(),
  render: () => render(),
  async setLevel(level) { state.security = await api('settings/security', { body: { level } }); paintChrome(); return state.security; },
  async setAutoApprove(window) { state.security = await api('settings/auto-approve', { body: { window } }); paintChrome(); return state.security; },
  async setOnline(online) { await api('settings', { body: { online } }); state.settings.online = online; emitLocal('settings', { online }); return online; },
  async decide(id, decision) { const r = await api(`approvals/${id}/${decision}`, { method: 'POST' }); await refreshApprovals(); return r; },
  openApprovals: () => showApprovals(true),
  /** Approvals Panic cancelled, until the owner dismisses them (fresh from the desk), and the section that lists them. */
  refreshStopped: () => refreshStopped(), stoppedSection: () => stoppedSection(),
  /** Open a workspace file in Files (the folder opens with the file selected). The one link format for file cards. */
  openFile(path) { location.hash = '#/files?path=' + encodeURIComponent(String(path || '')); },
  panic: () => panic(true),
  // People (contracts/PEOPLE.md): the chooser, the switcher, locking and the per-window token.
  openChooser: (mode) => showChooser(ui, { mode }),
  closeModal() { const m = document.getElementById('modal'); if (m && typeof m._close === 'function') m._close(undefined); },
  async lockWindow() { try { await api('people/leave', { method: 'POST' }); } catch {} kit.setSession(''); location.reload(); },
  switcher: () => switcherMenu(ui),
  refreshWho: () => refreshWho(),
  /** A folder path as boxes that end at each / or \\: it wraps at the separators, the text itself is unchanged. */
  pathText: (p) => pathText(p),
  /** A tab bar wider than its box: the side that goes on fades, and the open tab is scrolled into view. */
  tabbarEdges: (bar) => tabbarEdges(bar),
};
function pathText(p) { return String(p ?? '').split(/(?<=[\\/])/).filter(Boolean).map(part => h('span', { class: 'pseg' }, part)); }
function tabbarEdges(bar) {
  const mark = () => {
    const more = bar.scrollWidth > bar.clientWidth + 1;
    bar.classList.toggle('more-l', more && bar.scrollLeft > 1);
    bar.classList.toggle('more-r', more && bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 1);
  };
  const show = () => { const on = bar.querySelector('[aria-selected=true],[aria-current=page],[aria-pressed=true]'); if (on && bar.scrollWidth > bar.clientWidth + 1) bar.scrollLeft = Math.max(0, on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2); mark(); };
  if (!bar._edges) {
    bar._edges = true;
    bar.addEventListener('scroll', mark, { passive: true });
    bar.addEventListener('click', () => requestAnimationFrame(show));
    if (window.ResizeObserver) new ResizeObserver(mark).observe(bar);
  }
  requestAnimationFrame(show);
  return bar;
}
// Every page's calls go through here; the Doctor page's check result is kept, so the top bar's Doctor icon can show a
// mark when the last check found a problem (the Doctor module itself is not changed for it).
ui.api = async (path, opts) => { const r = await api(path, opts); if (/^\/?(api\/)?m\/doctor\/check(\?|$)/.test(String(path))) doctorSeen(r); return r; };
window.apd = ui;       // for the console and for acceptance checks

function emitLocal(type, data) { for (const fn of listeners.get(type) || []) { try { fn(data); } catch (e) { console.error(e); } } }
const globalOn = (type, fn) => { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); };

// ---------- role labels and menu
const role = () => state.settings.role ? ROLES[state.settings.role] : null;
const roleLabel = (page, fallback) => role()?.labels?.[page] || fallback;
// Places that live in the top bar as an icon, not in the menu (their page still opens by its address)
const IN_BAR = new Set(['doctor']);
function basePlaces() {
  const extra = [];
  for (const m of state.modules) if (m.on) for (const it of m.menu || []) if (!OFFICIAL.some(o => o[0] === it.id) && !IN_BAR.has(it.id)) extra.push({ ...it, module: m.id });
  extra.sort((a, b) => (a.order || 100) - (b.order || 100));
  return [...OFFICIAL.map(([id, label]) => ({ id, label: roleLabel(id, label), official: true })), ...extra];
}
// the owner's menu (Settings › Menu): his names and order; a hidden place leaves the menu but its address still opens it
const menuItems = () => arrangeMenu(basePlaces(), state.settings[MENU_KEY]).filter(x => !x.hidden);
const ownName = (page) => cleanMenu(state.settings[MENU_KEY]).names[page] || null;
const openingPlace = () => firstPlace(basePlaces(), state.settings[MENU_KEY], role()?.off || []);
// ---------- a job finished: a notice that stays a while, a count on the menu place, a desktop notification
const badges = new Map();          // menu place -> finished jobs not yet looked at
const toldJobs = new Set();
const placeOf = (kind) => { const k = String(kind || ''); return k.startsWith('research') ? 'research' : (k.startsWith('sales') || k.startsWith('leads')) ? 'sales' : 'tasks'; };
/** The menu places whose page holds an approval: a chat's ask is Chat's, a job's ask is its job's place (those pages draw
 *  the card); an ask with neither goes to the asking module's own menu place when it has one; anything else only rings the bell. */
const waitingPlaces = (approvals, jobs, placeOfKind, placeOfModule = () => null) => new Set((approvals || []).map(a => (a.chatId ? 'chat' : a.jobId && jobs?.get?.(a.jobId) ? placeOfKind(jobs.get(a.jobId).kind) : null) || (a.module && placeOfModule(a.module))).filter(Boolean));
/** A module's own place in the owner's menu (the first shown item it adds), or null: a hidden place falls back as before. */
const modulePlace = (id) => menuItems().find(x => x.module === id)?.id || null;
function jobFinished(j) {
  if (!j || !['done', 'failed'].includes(j.status) || toldJobs.has(j.id + j.status)) return;
  if (j.quiet && j.status === 'done') return;   // the desk's own upkeep: listed under Housekeeping in Tasks, told only when it fails
  toldJobs.add(j.id + j.status);
  if (state.settings.notifications === false) return;
  const ok = j.status === 'done'; const text = `${ok ? 'Finished' : 'Failed'}: ${j.title || 'a job'}`;
  toast(text, ok ? 'ok' : 'err', 9000);
  const place = placeOf(j.kind);
  if (state.route.page !== place || document.hidden) { badges.set(place, (badges.get(place) || 0) + 1); paintMenu(); }
  if (document.hidden) {
    const n = [...badges.values()].reduce((a, b) => a + b, 0); document.title = `(${n}) ${titleNow()}`;
    try { if ('Notification' in window && Notification.permission === 'granted') new Notification(appName(), { body: text, tag: j.id }); } catch {}
  }
}
// a job went to waiting: in a background window, once per job, a desktop notification says it needs the owner
const toldWaiting = new Set();
function jobNeedsYou(j) {
  if (!needsYou(j, toldWaiting) || state.settings.notifications === false || !document.hidden) return;
  try { if ('Notification' in window && Notification.permission === 'granted') new Notification(appName(), { body: `Needs you: ${j.title || 'a job'}`, tag: j.id + '-waiting' }); } catch {}
}
const appName = () => String(state.settings.appName || '').trim() || 'AP Desk';
// the tab says where the owner is, by his own name for the place: "<place> · <desk name>"
const PAGE_WORDS = { home: 'Home', tracker: 'Tracker' };
const titleNow = () => { const pg = state.route.page; return tabTitle(placeName(basePlaces(), state.settings[MENU_KEY], pg) || PAGE_WORDS[pg] || ownerOf(pg)?.name || null, appName()); };
const paintTitle = () => { if (!document.hidden && document.title !== titleNow()) document.title = titleNow(); };
document.addEventListener('visibilitychange', paintTitle);
function paintMenu() {
  const off = role()?.off || [];
  // at each end that hides places an arrow says so and moves the menu by a view (shown by menuEdges)
  const more = (side) => h('button', { class: 'more ' + side, tabindex: '-1', 'aria-label': 'More places', title: 'More places', onclick: () => { const m = $('#menu'); m.scrollBy({ left: (side === 'l' ? -1 : 1) * Math.max(60, m.clientWidth - 2 * MENU_FADE), behavior: 'smooth' }); } }, icon(side === 'l' ? 'left' : 'right'));
  // Home first: the same place the brand mark opens; it is not one of the owner's places, so his order and names are untouched
  const home = h('button', { class: 'nav', 'data-v': 'home', 'aria-current': state.route.page === 'home' ? 'page' : null, onclick: () => ui.go('home') }, icon('home'), h('span', { class: 'lbl' }, 'Home'));
  // every place opens for every role (nothing is greyed); a place whose page holds an approval wears a small dot
  const waits = waitingPlaces(state.pendingApprovals, tracked.jobs, placeOf, modulePlace);
  $('#menu').replaceChildren(more('l'), home, ...menuItems().map(it => h('button', { class: 'nav', 'data-v': it.id, 'aria-current': it.id === state.route.page ? 'page' : null, onclick: () => ui.go(it.id) }, icon(placeIcon(it.id)), h('span', { class: 'lbl' }, it.label), badges.get(it.id) ? h('span', { class: 'badge', title: 'Finished since you last looked' }, String(badges.get(it.id))) : null, it.id === 'models' && callDot(off) ? h('span', { class: 'calldot', 'data-apd': 'models-dot', role: 'img', 'aria-label': CALL_WORDS, title: CALL_WORDS }) : waits.has(it.id) && !badges.get(it.id) ? h('span', { class: 'placedot', 'data-apd': 'place-dot', 'aria-hidden': 'true' }) : null)), more('r'));
  fitMenu();
  paintTitle();
}
// ---------- the breathing dot on Models: shown until an online model key is saved, or until the owner ticks "I will stay
// with the model on this PC" on Get more from your desk ('ui.stayLocal'). Not shown while it is not known, while Models is
// off for the role, or when Models is hidden from the menu (then there is no place for it).
const CALL_WORDS = 'Add a key or a model here at any time';
const keyDot = { known: false, keyed: false };
const callDot = (off) => keyDot.known && !keyDot.keyed && state.settings['ui.stayLocal'] !== true && !off.includes('models');
async function loadKeyDot() {
  // Models answers yes or no (LM Studio on this PC is not an online key); without it, the door's own list
  try { const k = await api('m/models/online-key').catch(() => null); const r = k ? null : await api('model/active'); keyDot.keyed = k ? k.yes === true : (r.active || []).some(p => p.kind === 'keyed'); keyDot.known = true; } catch { return; }
  paintMenu();
}
globalOn('models', (c) => { if (!c || c.change === 'key' || !c.change) loadKeyDot(); });
globalOn('settings', (ch) => { if (ch && 'ui.stayLocal' in ch) { state.settings['ui.stayLocal'] = ch['ui.stayLocal']; paintMenu(); } });
// ---------- small top bar icons: thin outlines from the desk's icon set, in the text colour (the theme and download icons stay
// dull until hovered). put() swaps an icon button's drawing and keeps what follows it (a count, a dot).
const put = (b, name, ...rest) => b.replaceChildren(icon(name), ...rest);
function paintTheme() {
  // the icon shows what a press switches to: a sun while the black theme is on, a moon while the white theme is on
  const dark = document.documentElement.dataset.theme === 'dark', b = $('#theme');
  const name = dark ? 'Switch to the light theme' : 'Switch to the dark theme';
  if (b.dataset.icon !== (dark ? 'sun' : 'moon')) { put(b, dark ? 'sun' : 'moon'); b.dataset.icon = dark ? 'sun' : 'moon'; }
  b.setAttribute('aria-label', name); b.title = name;
}
function paintChrome() {
  paintTheme(); paintDownloads(); paintNet(); paintTracker(); paintUpdate(); paintDoctor(); paintFoot();
  const nameEl = document.querySelector('.bar .name'); if (nameEl && nameEl.textContent !== appName()) nameEl.textContent = appName();
  const halted = !!state.panic.halted;
  document.body.classList.toggle('halted', halted);
  $('#halt').hidden = !halted; const pw = halted ? 'Stopped' : 'Panic'; if ($('#panic').textContent !== pw || !$('#panic').firstElementChild) $('#panic').replaceChildren(icon('panic'), h('span', null, pw));
  const n = state.pendingApprovals.length, st = state.stoppedApprovals.length;
  $('#waiting').hidden = n === 0 && st === 0;
  // a round tool: the bell with a pink dot; the count and the words are its name and hover text (the pop-up and Home say the number)
  const words = n ? `${n} waiting for you` : `${st} cancelled by Panic`;   // the count is approvals only (waiting jobs are counted on Tasks)
  if ($('#waiting').getAttribute('aria-label') !== words || !$('#waiting').firstChild) { put($('#waiting'), 'bell', h('span', { class: 'wdot', 'aria-hidden': 'true' })); $('#waiting').setAttribute('aria-label', words); $('#waiting').title = words; }
  paintMenu();
}
// Dark is the main theme and what a fresh desk opens in. The owner's own choice (the sun or moon, Settings › Appearance)
// is kept and marked as his ('ui.themeChosen'), so the stored default ('light') of a desk set up before is not taken for one.
const themeOf = (settings, mine) => (settings?.['ui.themeChosen'] || mine === 'dark') && (mine === 'light' || mine === 'dark') ? mine : 'dark';
function applyTheme(th) { if (th !== document.documentElement.dataset.theme) document.documentElement.dataset.theme = th; try { localStorage.setItem('apd-theme', th); } catch {} }
// before anything is drawn: a browser that has no theme kept yet opens dark (boot.js gives it light)
try { if (!localStorage.getItem('apd-theme')) applyTheme('dark'); } catch { document.documentElement.dataset.theme = 'dark'; }
async function setTheme(dark) {
  applyTheme(dark ? 'dark' : 'light');
  state.settings.theme = dark ? 'dark' : 'light'; state.settings['ui.themeChosen'] = true; paintChrome();
  return api('settings', { body: { theme: state.settings.theme, 'ui.themeChosen': true } });   // Settings › Appearance shows the tick or the reason
}
ui.setTheme = setTheme;

// ---------- the switcher: a small avatar at the top right, shown only when the desk has more than one person or anyone
// has a PIN (with one person and no PIN the desk is "open" and no avatar shows, exactly as before).
async function refreshWho() {
  try { const r = await api('people'); state.people = r.people; } catch { state.people = []; }
  state.multi = state.people.length > 1 || state.people.some(p => p.hasPin);
  try { const r = await api('people/me'); state.me = r.person ? { ...r.person, incognito: !!r.incognito, space: r.space } : null; } catch { state.me = null; }
  paintWho();
}
function paintWho() {
  paintIncognito();
  const b = $('#who'); if (!b) return;
  const show = !!(state.multi && state.me);
  b.hidden = !show;
  if (!show) return;
  b.replaceChildren(personAvatar(state.me, 'bar'));
  const name = `${state.me.name}${state.me.keeper ? ', admin of this PC' : ''}. Switch person, lock the window`;
  b.setAttribute('aria-label', name); b.title = name;
}
// An Incognito window wears a plain mark in the top bar: nothing is saved here. Shown only while this window is in
// Incognito; removed the moment it leaves. The desk's own words, no emoji.
function paintIncognito() {
  const on = !!(state.me && state.me.incognito);
  let pill = document.getElementById('incog');
  if (!on) { if (pill) pill.hidden = true; return; }
  if (!pill) {
    pill = h('span', { class: 'incog', id: 'incog', role: 'status' }, 'Incognito', h('span', { class: 'tail' }, ' — nothing is saved'));
    $('.bar > div:first-child')?.append(pill);
  }
  pill.hidden = false;
  const name = 'You are in Incognito. Nothing is saved on this desk.';
  pill.setAttribute('aria-label', name); pill.title = name;
}
$('#who').onclick = () => switcherMenu(ui);

// ---------- Panic: one button, every screen
async function panic(on) {
  try { state.panic = on ? await api('panic', { body: { reason: 'Panic button' } }) : await api('panic/resume', { method: 'POST' }); }
  catch (e) { toast(e.message, 'err'); }
  paintChrome(); emitLocal('panic', state.panic);
}
$('#panic').onclick = () => panic(!state.panic.halted);
$('#resume').onclick = () => panic(false);
$('#theme').onclick = () => setTheme(document.documentElement.dataset.theme !== 'dark').catch(e => toast('The theme was not kept: ' + e.message, 'err'));
$('#home').replaceChildren(mark());   // the brand mark in place of the house; the button keeps its name, Home
$('#home').onclick = () => ui.go('home');
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && e.shiftKey) panic(true); });

// ---------- approvals: the badge, the list, the decision
async function refreshApprovals() { const r = await api('approvals'); state.pendingApprovals = keepTyped(r.pending); await refreshStopped(); paintChrome(); if (popKind() === 'approvals') paintPop(); }
// ---------- approvals Panic cancelled: listed until the owner dismisses them. They cannot be approved: the work was stopped.
async function refreshStopped() {
  try { state.stoppedApprovals = ui.moduleOn('safety') ? (await api('m/safety/stopped')).items : []; } catch { state.stoppedApprovals = []; }
  return state.stoppedApprovals;
}
async function dismissStopped(body) { try { await api('m/safety/stopped/dismiss', { body }); } catch (e) { toast(e.message, 'err'); } await refreshApprovals().catch(() => {}); }
function stoppedSection() {
  const list = state.stoppedApprovals; if (!list.length) return null;
  const one = list.length === 1;
  // Panic said once, as the no-undo mark (words.mjs): the door dropped these yeses and they stay dropped after a restart
  return h('div', { class: 'card', 'data-apd': 'stopped', style: { marginBottom: '8px' } },
    h('div', { class: 'row' }, kit.mark('undo', `${list.length} cancelled by Panic · Ask again`), h('span', { class: 'grow' }), one ? null : kit.btn([icon('close'), 'Dismiss all'], { kind: 'ghost sm', onClick: () => dismissStopped({ all: true }) })),
    ...list.map(a => kit.line(a.title, `${jobWho(state.agents, a)} · ${((a.action === 'install' || a.action === 'custom') && typeof a.payload?.doing === 'string' ? a.payload.doing : (ACTION_WORDS[a.action] || 'Action'))} · stopped ${kit.fmt.when(a.decided)}`,
      kit.btn([icon('close'), 'Dismiss'], { kind: 'ghost sm', onClick: () => dismissStopped({ id: a.id }) }))));
}
// The rows of an approval card in plain words: a key becomes words ("toAddress" reads "To address"), a size in bytes
// reads "2.1 GB". A download's own bookkeeping (its kind, the engine name, the checksum) stays off the card: its title
// says what and how big, its detail line says where from and that it is checked.
const ROW_WORDS = { diff: 'Change', review: 'Read by', diffTooLarge: 'Change', url: 'From', file: 'Saved as', size: 'Size', to: 'To', cc: 'Copy to', subject: 'Subject', body: 'Text', path: 'File', folder: 'Folder', cmd: 'Command', cwd: 'In the folder', amount: 'Amount', currency: 'Currency',
  minutes: 'Time limit (minutes)', reads: 'Window text read on', verb: 'Will', chars: 'Characters' };
const rowWords = (key) => { const last = String(key).split('.').pop(); return ROW_WORDS[last] || (last.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase())); };
const DOWNLOAD_BOOKKEEPING = new Set(['kind', 'what', 'sha256']);
// a program's binding (window handle, process number, path, start time) is never drawn: the grant check reads it whole;
// the session's time limit and reading place are in its line, and a hold's title already says the act and the count
const desktopBinding = (a, k) => String(a.action).startsWith('desktop.') && (/^binding(\.|$)/.test(k) || (a.action === 'desktop.session' ? k === 'minutes' || k === 'reads' : k === 'verb' || k === 'chars'));
// a held typing step: the exact text he approves (memory only, never stored), as plain text. A control character, a line
// break, a direction or zero-width mark is drawn as a visible sign, so what he reads is what would be typed.
const visibleText = (t) => String(t).replace(/\r\n|[\n\u0085\u2028\u2029]/g, '↵\n').replace(/\t/g, '\u2409').replace(/[\u0000-\u0008\u000b-\u001f]/g, (c) => String.fromCharCode(0x2400 + c.charCodeAt(0))).replace(/\u007f/g, '\u2421').replace(/(?!\n)(?:[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}]|\p{Default_Ignorable_Code_Point}|[\u00a0\u2000-\u200a\u202f\u205f\u3000])/gu, (c) => `⟨U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}⟩`);
// its lines, so a short text with many line breaks still gets the "scroll" line
// The text sits in this map by approval id, never in state: every module page reads ui.state.
const typedText = new Map();
const keepTyped = (list) => { typedText.clear(); return (list || []).map(a => { if (typeof a.shown !== 'string') return a; typedText.set(a.id, a.shown); const { shown, ...rest } = a; return rest; }); };
const typedOf = (a) => a.action === 'desktop.hold' ? typedText.get(a.id) : undefined;
const typedLines = (a) => typeof typedOf(a) === 'string' ? typedOf(a).split(/\r\n|[\n\u0085\u2028\u2029]/).length : 0;
const typedRow = (a) => typeof typedOf(a) === 'string' ? h('div', { class: 'appr-row', 'data-apd': 'appr-typed' }, h('span', { class: 'sub', style: { display: 'block' } }, 'Text'), h('div', { class: 'draft', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'var(--mono)', maxHeight: '160px', overflow: 'auto' } }, visibleText(typedOf(a)))) : null;
/** A held typing step whose text this listing does not carry: it is decided only where the text is on the card. */
const typedUnseen = (a) => a.action === 'desktop.hold' && (a.payload?.verb === 'type' || a.payload?.verb === 'set') && typeof typedOf(a) !== 'string';
const UNSEEN_LINE = 'The text is not on this card, so it can only be denied.';
function approvalCard(a, i = 0) {
  // Everything the approval covers is shown, in full: long text scrolls inside its box, nothing is cut or left out.
  // In a list only the first card's Approve carries the orange fill (one orange fill per view); the rest are quiet.
  const rows = []; const walk = (obj, prefix) => { for (const [k, v] of Object.entries(obj || {})) { if (v == null) continue; if (typeof v === 'object') walk(v, prefix + k + '.'); else rows.push([prefix + k, String(v)]); } };
  // the file-write card's own rows (the rows Files sends): the change as a diff, its size when too large to send, and the second read
  const SPECIAL = new Set(['diff', 'diffTooLarge', 'review']);
  if (a.payload && typeof a.payload === 'object') walk(Object.fromEntries(Object.entries(a.payload).filter(([k]) => !SPECIAL.has(k))), ''); else if (a.payload != null) rows.push(['', String(a.payload)]);
  const download = a.payload?.kind === 'download';
  // the address stays off an install or a download whose own line already names the host ("From example.org, ...")
  const hostNamed = (a.action === 'install' || download) && /^From \S/.test(a.detail || '');
  // a set of downloads (Your kit) names each item, size and licence in its own line: its bookkeeping rows stay off the card
  const setOfDownloads = a.action === 'install' && a.payload?.set === true;
  const shown = rows.filter(([k]) => !(download && DOWNLOAD_BOOKKEEPING.has(k)) && !(hostNamed && k === 'url') && !((a.action === 'install' || a.action === 'custom') && typeof a.payload?.doing === 'string' && k === 'doing') && !(setOfDownloads && /^(set$|keys\.|items\.)/.test(k)) && !desktopBinding(a, k)).map(([k, v]) => [k, /(^|\.)(size|bytes)$/i.test(k) && /^\d+$/.test(v) ? kit.fmt.bytes(Number(v)) : v]);
  const word = (a.action === 'install' || a.action === 'custom') && typeof a.payload?.doing === 'string' ? a.payload.doing : (ACTION_WORDS[a.action] || 'Action');
  const total = shown.reduce((n, r) => n + r[1].length, 0) + (typeof a.payload?.diff === 'string' ? a.payload.diff.length : 0) + (typedOf(a)?.length || 0);
  const extra = [...devRows(a.payload), typedRow(a)].filter(Boolean);
  const body = shown.length || extra.length ? h('div', { class: 'draft', style: { marginTop: '8px', maxHeight: '260px', overflow: 'auto' } },
    shown.map(([k, v]) => h('div', { style: { marginBottom: '6px' } }, k ? h('span', { class: 'sub', style: { display: 'block' } }, rowWords(k) + (v.length > 400 ? ` (${v.length} characters)` : '')) : null, h('div', { style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: /code|command|script|body|text|content/i.test(k) && v.length > 120 ? 'var(--mono)' : null, fontSize: v.length > 600 ? '12.5px' : null } }, v))), extra) : null;
  return h('div', { class: 'card appr', style: { marginBottom: '8px' } },
    h('div', { class: 'row' }, h('b', { class: 'appr-t' }, a.title), kit.pill(word, 'wait')),
    h('div', { class: 'sub' }, `${whoAsks(state.agents, a)}${a.detail ? ' · ' + a.detail : ''}${a.amount ? ' · ' + kit.fmt.money(a.amount, a.currency) : ''}`),
    body, total > 1500 || typedLines(a) > 8 ? h('div', { class: 'sub', style: { marginTop: '4px' } }, `Scroll to read all of it: ${total} characters. What you approve is exactly this.`) : null,
    h('div', { class: 'row', style: { marginTop: '8px' } }, typedUnseen(a) ? h('span', { class: 'sub grow', 'data-apd': 'appr-unseen' }, UNSEEN_LINE) : h('span', { class: 'grow' }),
      kit.btn([icon('close'), a.action === 'desktop.session' ? 'Not now' : 'Deny'], { kind: 'ghost sm', onClick: () => ui.decide(a.id, 'deny').catch(e => toast(e.message, 'err')) }),
      typedUnseen(a) ? null : kit.btn([icon(a.action === 'send.person' ? 'send' : 'check'), a.action === 'send.person' ? 'Approve and send' : a.action === 'desktop.session' ? 'Allow this session' : 'Approve'], { kind: i > 0 ? 'sm' : 'go sm', onClick: () => ui.decide(a.id, 'approve').catch(e => toast(e.message, 'err')) })));
}
/** The dev rows: a unified diff in monospace (+ and - lines in the live and stop colours), one size line for a change too
 *  large to send, and who read it ("Read by"). Each is a row like the others: its label first, then its value. */
function devRows(p) {
  if (!p || typeof p !== 'object') return [];
  const out = [], label = (w) => h('span', { class: 'sub', style: { display: 'block' } }, w);
  if (typeof p.diff === 'string' && p.diff) out.push(h('div', { class: 'appr-row', 'data-apd': 'appr-diff' }, label(rowWords('diff')),
    h('pre', { class: 'appr-diff' }, ...p.diff.replace(/\n$/, '').split('\n').map(l => h('span', { class: /^(\+\+\+|---)( |$)/.test(l) ? 'df-file' : l[0] === '+' ? 'df-add' : l[0] === '-' ? 'df-del' : l.startsWith('@@') ? 'df-hunk' : null }, l + '\n')))));
  const big = p.diffTooLarge;
  if (big && typeof big === 'object') out.push(h('div', { class: 'appr-row', 'data-apd': 'appr-diff-size' }, label(rowWords('diffTooLarge')),
    h('div', null, [Number(big.bytes) > 0 ? kit.fmt.bytes(Number(big.bytes)) : null, Number(big.lines) > 0 ? kit.plural(Number(big.lines), 'line') : null].filter(Boolean).join(' · '))));
  const rv = p.review;
  if (rv && typeof rv === 'object' && typeof rv.by === 'string' && rv.by) out.push(h('div', { class: 'appr-row', 'data-apd': 'appr-review' }, label(rowWords('review')),
    h('div', { style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, [rv.by, typeof rv.verdict === 'string' && rv.verdict ? rv.verdict : null].filter(Boolean).join(' · ') + (typeof rv.notes === 'string' && rv.notes ? '\n' + rv.notes : ''))));
  // a change no model read yet (only an online one is there): the line, and Files' own row for the owner's yes to that reading
  else if (rv && typeof rv === 'object' && typeof rv.notRead === 'string' && rv.notRead) { const row = h('div', { class: 'appr-row', 'data-apd': 'appr-review' }, label('Second read'), h('div', null, rv.notRead)); out.push(row); void moduleUi('files').then((m) => { const y = m?.reviewRow?.(ui, rv); if (y) row.append(y); }); }
  return out;
}
const ACTION_WORDS = { 'file.write': 'Write a file', 'file.delete': 'Delete a file', 'file.read.outside': 'Open a folder', 'shell.run': 'Run a command', 'code.run': 'Run a program', 'browser.open': 'Open a site', 'browser.act': 'Act in the browser', 'net.post': 'Send data', 'send.person': 'Send to a person', spend: 'Spend money', 'module.toggle': 'Switch a module', install: 'Install', login: 'Sign in', 'calendar.write': 'Change the calendar', 'record.change': 'Change your records', 'schedule.repeat': 'Repeating schedule', 'memory.lesson': 'Standing instruction', 'desktop.session': 'Use a program', 'desktop.hold': 'Act in a program', custom: 'Action' };
ui.approvalCard = approvalCard; ui.ACTION_WORDS = ACTION_WORDS; ui.typedUnseen = typedUnseen; ui.TYPED_UNSEEN_LINE = UNSEEN_LINE;
// ---------- one pop-up under the top bar: what waits for the owner, the downloads, or the network
const POP_BUTTON = { approvals: 'waiting', downloads: 'dl', network: 'net', tracker: 'trk' };
const popKind = () => $('#pop').hidden ? null : $('#pop').dataset.kind;
function showPop(kind, open) {
  const pop = $('#pop');
  if (!open) { if (kind && popKind() !== kind) return; const was = popKind(); pop.hidden = true; delete pop.dataset.kind; paintExpanded(); return was; }
  pop.dataset.kind = kind; pop.hidden = false; paintPop(); paintExpanded();
}
function paintExpanded() { for (const [k, id] of Object.entries(POP_BUTTON)) { const b = document.getElementById(id); if (b) { b.setAttribute('aria-expanded', String(popKind() === k)); b.setAttribute('aria-controls', 'pop'); } } }
const popHead = (title, kind) => h('div', { class: 'row', style: { marginBottom: '8px' } }, h('h3', null, title), h('span', { class: 'grow' }), kit.btn(icon('close'), { kind: 'ghost sm ico', 'aria-label': 'Close', title: 'Close', onClick: () => closePop(kind) }));
function closePop(kind) { const was = showPop(kind, false); if (was && POP_BUTTON[was]) document.getElementById(POP_BUTTON[was])?.focus({ preventScroll: true }); }
function paintPop() {
  const pop = $('#pop'), kind = pop.dataset.kind;
  // redrawn on every live update: a focused button inside keeps the focus (same row, same words)
  const f = pop.contains(document.activeElement) ? document.activeElement : null;
  const rowOf = (x) => { const r = x.closest('[data-dl],[data-job]'); return r ? (r.dataset.dl || 'job:' + r.dataset.job) : ''; };
  const key = f ? [rowOf(f), f.textContent] : null;
  drawPop(pop, kind);
  if (key) { const n = [...pop.querySelectorAll('button')].find(x => rowOf(x) === key[0] && x.textContent === key[1]); (n || pop.querySelector('button'))?.focus({ preventScroll: true }); }
}
function drawPop(pop, kind) {
  // native replaceChildren writes a null child as the word "null": every list is filtered first
  const put = (...kids) => pop.replaceChildren(...kids.flat().filter(x => x != null && x !== false));
  if (kind === 'approvals') put(popHead('Waiting for you', kind), state.pendingApprovals.length ? state.pendingApprovals.map(approvalCard) : [kit.empty('Nothing is waiting.', 'check')], stoppedSection());
  else if (kind === 'downloads') put(popHead('Downloads', kind), downloadRows());
  else if (kind === 'network') put(popHead('Network', kind), netRows());
  else if (kind === 'tracker') put(popHead('Tracker', kind), trackerBody(ui));
}
function showApprovals(open) { if (open) showPop('approvals', true); else showPop('approvals', false); }
const togglePop = (kind) => popKind() === kind ? closePop(kind) : showPop(kind, true);
$('#waiting').onclick = () => togglePop('approvals');
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.shiftKey && popKind() && document.getElementById('modal')?.hidden !== false) closePop(); });
// a press anywhere else closes the downloads and network pop-ups (the approvals list stays until Close)
document.addEventListener('pointerdown', (e) => { const k = popKind(); if (k === 'downloads' || k === 'network' || k === 'tracker') { if (!e.target.closest?.('#pop, #dl, #net, #trk')) showPop(k, false); } }, true);

// ---------- downloads in the top bar: shown while any is not finished, live from the desk's 'downloads' events
const dls = { list: [], summary: { active: 0, total: 0 }, told: new Set(), loaded: false };
const OPEN_DL = new Set(['waiting', 'queued', 'running', 'paused']);
function dlWords(d) {
  if (d.state === 'paused') return /panic/i.test(d.reason || '') ? 'Paused by Panic' : /offline|internet/i.test(d.reason || '') ? 'Waiting for the internet' : 'Paused';
  return { waiting: 'Waiting for you to approve', queued: 'Waiting to start', running: 'Downloading', done: 'Done', failed: 'Did not finish', cancelled: 'Cancelled' }[d.state] || d.state;
}
async function loadDownloads() {
  try {
    const r = await api('downloads'); dls.list = r.downloads || []; dls.summary = r.summary || dls.summary;
    if (!dls.loaded) { for (const d of dls.list) if (!OPEN_DL.has(d.state)) dls.told.add(d.id); dls.loaded = true; }
  } catch {}
  paintDownloads();
}
function paintDownloads() {
  const b = $('#dl'); if (!b) return;
  const { active = 0, total = 0, stuck = 0 } = dls.summary || {};
  b.hidden = total === 0;
  if (b.hidden) { if (popShowsDownloads(popKind())) paintPop(); return; }
  // a download that stopped on an error says so, in the warning colour, instead of "0 of 1" moving
  const text = stuck ? `${stuck} stopped` : `${active} of ${total}`;
  if (b.dataset.text !== text) { put(b, 'download', h('span', null, text)); b.dataset.text = text; }
  b.classList.toggle('warn', stuck > 0);
  const name = stuck ? `Downloads: ${kit.plural(stuck, 'download')} stopped on an error, ${active} of ${total} moving. Show the list` : `Downloads: ${active} of ${total} moving. Show the list`;
  b.setAttribute('aria-label', name); b.title = name;
  if (popShowsDownloads(popKind())) paintPop();
}
function downloadRows() {
  const recent = (d) => d.finished && Date.now() - new Date(d.finished).getTime() < 15 * 60000;
  const list = dls.list.filter(d => OPEN_DL.has(d.state) || recent(d));
  if (!list.length) return [kit.empty('Nothing is downloading.', 'download')];
  const act = (d, what) => api(`downloads/${encodeURIComponent(d.id)}/${what}`, { method: 'POST' }).then(loadDownloads).catch(e => toast(e.message, 'err'));
  return list.map(d => {
    const open = OPEN_DL.has(d.state), p = d.total ? d.done / d.total : 0;
    const bits = [`${d.doneText} of ${d.totalText}`]; if (d.state === 'running' && d.speedText) bits.push(d.speedText); if (d.state === 'running' && d.secondsLeft != null) bits.push(leftWords(d.secondsLeft));
    return h('div', { class: 'card dlrow', 'data-dl': d.id, style: { marginBottom: '8px' } },
      h('div', { class: 'row' }, h('b', { style: { minWidth: 0, overflowWrap: 'anywhere' } }, d.title), h('span', { class: 'grow' }), kit.pill(dlWords(d), d.state === 'running' ? 'run' : d.state === 'done' ? 'ok' : d.state === 'failed' ? 'stop' : d.state === 'cancelled' ? '' : 'wait')),
      kit.meter(p, { live: d.state === 'running', style: { margin: '8px 0 4px' } }),
      h('div', { class: 'sub' }, bits.join(' · ')),
      d.reason && d.state !== 'waiting' ? h('div', { class: 'sub' }, d.reason) : null,
      open ? h('div', { class: 'row', style: { marginTop: '6px' } }, h('span', { class: 'grow' }),
        d.state === 'waiting' ? kit.btn([icon('eye'), 'Review'], { kind: 'ghost sm', onClick: () => showApprovals(true) }) : null,
        ['running', 'queued', 'waiting'].includes(d.state) ? kit.btn([icon('pause'), 'Pause'], { kind: 'ghost sm', onClick: () => act(d, 'pause') }) : null,
        d.state === 'paused' ? kit.btn([icon('play'), 'Resume'], { kind: 'sm', onClick: () => act(d, 'resume') }) : null,
        kit.btn([icon('stop'), 'Cancel'], { kind: 'ghost sm', onClick: () => act(d, 'cancel') })) : null);
  });
}
$('#dl').onclick = () => togglePop('downloads');

// ---------- the agent tracker in the top bar: the count of running jobs, live from the desk's 'job' events (read once at start)
const tracked = { jobs: new Map(), loaded: null };
function loadJobs() {
  tracked.loaded = api('jobs?limit=100').then(r => { for (const j of r.jobs || []) if (!tracked.jobs.has(j.id) || tracked.jobs.get(j.id).updated <= j.updated) mergeJob(tracked.jobs, j); }).catch(() => {}).then(() => { paintTracker(); });
  return tracked.loaded;
}
ui.tracker = {
  jobs: () => [...tracked.jobs.values()],
  ready: () => tracked.loaded || loadJobs(),
  downloadRows: () => downloadRows(),
  stop: (id) => api(`jobs/${encodeURIComponent(id)}/stop`, { method: 'POST' }).then(j => { mergeJob(tracked.jobs, j); paintTracker(); return j; }),
};
function paintTracker() {
  const b = $('#trk'); if (!b) return;
  const n = runningCount(tracked.jobs.values());
  // something runs: a small green dot on the gauge; the number is in its name and hover text, and on Home's "Running now" tile
  const text = n ? String(n) : '';
  if (b.dataset.text !== text || !b.firstChild) { put(b, 'tracker', n ? h('span', { class: 'rdot', 'aria-hidden': 'true' }) : ''); b.dataset.text = text; }
  const name = `Tracker: ${n === 0 ? 'no job running' : n === 1 ? '1 job running' : n + ' jobs running'}. Show what your agents are doing`;
  b.setAttribute('aria-label', name); b.title = name;
  if (popKind() === 'tracker') paintPop();
}
$('#trk').onclick = () => togglePop('tracker');

// ---------- a checked update can be installed: a small dot on an icon that opens Settings › Backup › Updates. Nothing installs from it.
let updateOk = false;
function paintUpdate() {
  const b = $('#upd'); if (!b) return;
  b.hidden = !updateOk;
  if (updateOk && !b.firstChild) { put(b, 'update', h('span', { class: 'newdot', 'aria-hidden': 'true' })); }
  const name = 'A new version can be installed. Open Settings, Backup, Updates';
  b.setAttribute('aria-label', name); b.title = name;
}
$('#upd').onclick = () => { location.hash = '#/settings/backup?at=updates'; };

// ---------- the network icon: green online, red no internet, grey when the owner set the desk Offline.
// What it knows costs nothing outside: the browser's own online state, the model door's last real calls, and, with the
// Network module on, that module's stored summary (it never calls out to answer).
const net = { summary: null, lastCall: null };
const NET_FAIL = /fetch failed|network|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|timed? ?out|getaddrinfo|socket/i;
function netState() {
  if (state.settings.online === false) return 'off';
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'down';
  if (net.summary && net.summary.online === false) return 'down';
  if (net.lastCall && !net.lastCall.ok && NET_FAIL.test(net.lastCall.error || '')) return 'down';
  return 'up';
}
const NET_WORDS = { up: 'Online', down: 'No internet', off: 'Offline by your choice' };
function paintNet() {
  const b = $('#net'); if (!b) return;
  const st = netState();
  if (b.dataset.state !== st) { put(b, st === 'up' ? 'online' : 'offline'); b.dataset.state = st; }
  const name = `Network: ${NET_WORDS[st]}. Show details`;
  b.setAttribute('aria-label', name); b.title = NET_WORDS[st];
  if (popKind() === 'network') paintPop();
}
async function loadNet({ calls = false } = {}) {
  if (ui.moduleOn('network')) { try { net.summary = await api('m/network/summary'); } catch { net.summary = null; } } else net.summary = null;
  if (calls) {
    try {
      const r = await api('model/active');
      const lasts = (r.active || []).map(p => p.last).filter(x => x && x.at).sort((a, b) => String(b.at).localeCompare(String(a.at)));
      net.lastCall = lasts[0] || null;
    } catch {}
  }
  paintNet();
}
function netRows() {
  const st = netState(), s = net.summary, rows = [];
  const why = st === 'off' ? 'The desk is set to Offline, by your choice. Agents make no outside calls until you switch Online back on.'
    : st === 'up' ? 'This PC is online.' + (s?.viaLastCheckAt ? ` Last checked ${kit.fmt.ago(s.viaLastCheckAt)}.` : '')
    : navigator.onLine === false ? 'This PC has no internet connection right now.'
    : s?.online === false ? 'The last check found no internet.' : `The last call to an outside service did not get through${net.lastCall?.at ? ' (' + kit.fmt.ago(net.lastCall.at) + ')' : ''}.`;
  rows.push(h('p', { class: 'netstate', 'data-state': st }, h('span', { class: 'ico-dot', 'aria-hidden': 'true' }), h('b', null, NET_WORDS[st] + '. '), why));
  if (s?.latencyMs != null) rows.push(kit.line('Latency', null, h('span', { class: 'val' }, `${Math.round(s.latencyMs)} ms`)));
  if (s && s.down != null) rows.push(kit.line('Watched sites down', null, h('span', { class: 'val' }, String(s.down))));
  const m = state.modules.find(x => x.id === 'network');
  if (m) rows.push(h('div', { class: 'row', style: { marginTop: '8px' } }, h('span', { class: 'grow' }),
    !m.on && m.kind !== 'core' ? kit.btn([icon('play'), 'Switch on Network'], { kind: 'ghost sm', onClick: () => { showPop('network', false); location.hash = '#/settings/modules?module=network'; } }) : null,
    kit.btn([icon('globe'), 'Open Network'], { kind: 'sm', onClick: () => { showPop('network', false); ui.go('network'); } })));
  return rows;
}
$('#net').onclick = () => { togglePop('network'); if (popKind() === 'network') loadNet({ calls: true }); };
window.addEventListener('online', () => paintNet()); window.addEventListener('offline', () => paintNet());

// ---------- Doctor in the top bar: a quiet outline icon beside the network icon; a small mark when its last check found a
// problem. A press opens the Doctor page. Shown while the Doctor module is on.
function doctorSeen(r) {
  if (!r || !Array.isArray(r.checks)) return;
  const last = { problems: Number(r.problems) || 0, at: r.at || new Date().toISOString() };
  state.settings['ui.doctorLast'] = last; paintDoctor();
  api('settings', { body: { 'ui.doctorLast': last } }).catch(() => {});
}
function paintDoctor() {
  const b = $('#doc'); if (!b) return;
  b.hidden = !ui.moduleOn('doctor');
  if (b.hidden) return;
  const last = state.settings['ui.doctorLast'], n = Number(last?.problems) || 0;
  const key = n ? 'p' : 'f';
  if (b.dataset.mark !== key || !b.firstChild) { put(b, 'doctor', n ? h('span', { class: 'probdot', 'aria-hidden': 'true' }) : ''); b.dataset.mark = key; }
  const name = n ? `Check-up: the last check found ${n === 1 ? 'a problem' : n + ' problems'}${last.at ? ' (' + kit.fmt.when(last.at) + ')' : ''}. Open Check-up` : last ? 'Check-up: the last check found no problem. Open Check-up' : 'Check-up: check your desk';
  b.setAttribute('aria-label', name); b.title = name;
  b.toggleAttribute('aria-current', state.route.page === 'doctor');
}
$('#doc').onclick = () => ui.go('doctor');

// ---------- the footer line: at the left what the desk is doing now (an activity a page announced, a running job, a
// download; else Ready), at the right the count of running jobs and the version. One line; a press opens the Tracker.
const writing = new Map();   // chat messages being written now, from the chat's own events
function footWords() {
  if (state.panic.halted) return { text: 'Everything is stopped', busy: false };
  const acts = kit.activities(); if (acts.length) return { text: acts.at(-1).text, busy: true };
  const wr = writingWords(state.agents, writing); if (wr) return { text: wr, busy: true };
  const run = [...tracked.jobs.values()].filter(j => j.status === 'running' && !j.quiet).sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || '')));
  if (run.length) return { text: `${jobWho(state.agents, run[0])}: ${run[0].title || 'a job'}`, busy: true };
  const d = dls.list.find(x => x.state === 'running');
  if (d) return { text: `Downloading ${d.title}${d.total ? ', ' + Math.round((d.done / d.total) * 100) + '%' : ''}`, busy: true };
  return { text: 'Ready', busy: false };
}
/** The footer's right end: "Version x" on Home, the owner's time elsewhere. */
const footRight = (page, ver, time) => page === 'home' ? (/^\d/.test(ver) ? 'Version ' + ver : '') : time || '';
function paintFoot() {
  const f = $('#foot'); if (!f) return;
  const { text, busy } = footWords(), n = runningCount(tracked.jobs.values());
  const ver = state.version || document.querySelector('meta[name="apd-version"]')?.content || '';
  const jobs = n ? (n === 1 ? '1 job running' : `${n} jobs running`) : '';
  if ($('#foot-now').textContent !== text) $('#foot-now').textContent = text;
  // busy: the turning ring; resting: a tick in the live colour (a stop mark while Panic holds everything)
  const look = busy ? 'busy' : state.panic.halted ? 'halt' : 'ok';
  if (f.dataset.look !== look) {
    f.dataset.busy = busy ? '1' : '0'; f.dataset.look = look;
    // resting: the green dot (red while Panic holds everything)
    const mk = h('span', { class: busy ? 'fspin' : look === 'halt' ? 'fdot halt' : 'fdot', 'aria-hidden': 'true' });
    f.querySelector('.now').firstElementChild.replaceWith(mk);
  }
  $('#foot-jobs').textContent = jobs;
  // the version on Home only; on every other page the owner's own time (his zone and style from Settings)
  const right = footRight(state.route.page, ver, kit.fmt.time(new Date().toISOString()));
  if ($('#foot-ver').textContent !== right) $('#foot-ver').textContent = right;
  const name = `${text}.${jobs ? ' ' + jobs + '.' : ''} Open the Tracker`;
  f.setAttribute('aria-label', name); f.title = name;
}
$('#foot').onclick = () => ui.go('tracker');
setInterval(() => { if (!document.hidden) paintFoot(); }, 30000);   // the time on the right keeps up (a repaint of one line, nothing is read)
kit.onActivity(() => paintFoot());

// ---------- routing and pages
function parseHash() {
  const raw = location.hash.replace(/^#\/?/, ''); const [pathPart, q] = raw.split('?');
  const parts = pathPart.split('/').filter(Boolean).map(decodeURIComponent);
  // Files has one address form: #/files?path=<workspace path>. A link written as #/files/<path> is turned into it.
  if (parts[0] === 'files' && parts.length > 1 && !q) { history.replaceState(null, '', '#/files?path=' + encodeURIComponent(parts.slice(1).join('/'))); return { page: 'files', parts: [], params: { path: parts.slice(1).join('/') } }; }
  return { page: parts[0] || openingPlace(), parts: parts.slice(1), params: Object.fromEntries(new URLSearchParams(q || '')) };
}
async function moduleUi(id) {
  if (loaded.has(id)) return loaded.get(id);
  try { const mod = await import(`/modules/${id}/ui.js`); loaded.set(id, mod); return mod; }
  catch (e) { console.error('module ui failed', id, e); loaded.set(id, { error: e }); return loaded.get(id); }
}
ui.moduleUi = moduleUi;
/** Which module renders a page id. */
function ownerOf(page) { return state.modules.find(m => (m.pages || []).includes(page)) || state.modules.find(m => m.id === page); }
let renderSeq = 0;
async function render() {
  const seq = ++renderSeq;
  for (const fn of pageCleanup.splice(0)) { try { fn(); } catch {} }
  state.route = parseHash();
  const { page } = state.route;
  badges.delete(page);   // the owner is looking at this place now
  keptFocus = null;
  // Each render draws into a fresh element, so a slower earlier render can never add to the page on screen.
  const old = $('#view'); const view = document.createElement('section'); view.id = 'view'; view.className = 'view'; old.replaceWith(view);
  const stale = () => seq !== renderSeq; $('#pane').scrollTop = 0; showPop(null, false);
  paintMenu(); paintDoctor(); paintFoot();
  // behind the lock the desk answers nothing: a page drawn now could only fail and leave a "locked" line. The lock
  // draws the page when it opens (it reads the state again, then the address).
  if (state.locked) return;
  try {
    if (page === 'home') return await homePage(view, ui);
    if (page === 'settings') return await settingsPage(view, ui);
    if (page === 'tracker') return await trackerPage(view, ui);
    const m = ownerOf(page);
    if (!m) return view.replaceChildren(offNote('This place is not part of the desk.', null));
    if (!m.on) return view.replaceChildren(offNote(`${ownName(page) || m.name} is switched off.`, m));
    if (!m.hasUi) return view.replaceChildren(offNote(`${m.name} is on; it has no page.`, null));
    const mod = await moduleUi(m.id);
    if (stale()) return;
    const def = mod.pages?.[page];
    if (mod.error || !def) return view.replaceChildren(offNote(`${m.name} could not open its screen${mod.error ? ': ' + mod.error.message : ''}.`, null));
    ownHeading(view, page);
    await def.render(view, ui, state.route);
    if (def.unmount) pageCleanup.push(() => def.unmount());
  } catch (e) { console.error(e); view.replaceChildren(offNote('This screen hit an error: ' + e.message, null)); }
}
/** A renamed place: the page's own heading says the owner's name too, whenever the page draws it with the default one. */
function ownHeading(view, page) {
  const it = arrangeMenu(basePlaces(), state.settings[MENU_KEY]).find(x => x.id === page);
  if (!it?.renamed) return;
  const was = [it.defaultLabel, OFFICIAL.find(o => o[0] === page)?.[1], ownerOf(page)?.menu?.find(x => x.id === page)?.label].filter(Boolean);
  const fix = () => { for (const h2 of view.querySelectorAll('h2')) if (was.includes(h2.textContent.trim()) && h2.textContent !== it.label) h2.textContent = it.label; };
  const mo = new MutationObserver(fix); mo.observe(view, { childList: true, subtree: true }); pageCleanup.push(() => mo.disconnect()); fix();
}
// A control that a page redraws in place (a module switch in Settings) keeps the keyboard focus: when the focused
// element leaves the page and nothing else took the focus, its new copy (same data-module or id) gets it back.
let keptFocus = null;
document.addEventListener('focusin', (e) => {
  const t = e.target; if (!(t instanceof Element) || !t.closest('#view')) { keptFocus = null; return; }
  const key = t.getAttribute('data-module') ? `[data-module="${CSS.escape(t.getAttribute('data-module'))}"]` : t.id ? '#' + CSS.escape(t.id) : null;
  keptFocus = key ? { key, el: t } : null;
});
new MutationObserver(() => {
  if (!keptFocus || keptFocus.el.isConnected) return;
  if (document.activeElement && document.activeElement !== document.body) { keptFocus = null; return; }
  const n = $('#view')?.querySelector(keptFocus.key); if (n) n.focus({ preventScroll: true });
}).observe($('#pane'), { childList: true, subtree: true });
function offNote(text, m) {
  return h('div', { class: 'offnote' }, h('b', null, text), m && m.kind !== 'core' ? kit.btn(`Switch on ${m.name}`, { onClick: async () => { try { await api(`modules/${m.id}/on`, { method: 'POST' }); await refresh(); render(); } catch (e) { toast(e.message, 'err'); } } }) : null, m ? h('span', { class: 'sub' }, 'Modules are switched in Settings › Modules.') : null);
}
// The menu never shows half a word: it snaps to whole places (shell.css), a place across an edge or under a fade is not
// drawn, and the current place is brought wholly into view only when the owner moves (or the window is resized), never
// on a repaint, so a live event does not undo his own scrolling.
const MENU_FADE = 32;   // the width of the "more places" arrow at each end in shell.css (.menu .more)
let menuShown = null;
function fitMenu(move = false) {
  const menu = $('#menu'); if (!menu) return;
  const over = menu.scrollWidth > menu.clientWidth + 1;
  menu.classList.toggle('over', over);
  if (over && (move || menuShown !== state.route.page)) {
    const cur = menu.querySelector('[aria-current="page"]');
    if (cur) {
      const m = menu.getBoundingClientRect(), c = cur.getBoundingClientRect();
      if (c.left < m.left + MENU_FADE || c.right > m.right - MENU_FADE) menu.scrollLeft += c.left - (m.left + MENU_FADE);
    }
  }
  menuShown = state.route.page;
  menuEdges();
  placeNotice();
  if (!menu._wheel) { menu._wheel = true; menu.addEventListener('wheel', (e) => { if (menu.scrollWidth > menu.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) { menu.scrollBy({ left: e.deltaY }); e.preventDefault(); } }, { passive: false }); window.addEventListener('resize', () => fitMenu(true)); menu.addEventListener('scroll', menuEdges, { passive: true }); }
}
/** Which ends of the menu hide places: only those ends show the arrow. A place across an edge or under an arrow is not drawn. */
function menuEdges() {
  const menu = $('#menu'); if (!menu) return;
  const over = menu.classList.contains('over');
  const { l: fl, r: fr } = over ? menuEnds(menu) : { l: false, r: false };
  menu.classList.toggle('fl', fl); menu.classList.toggle('fr', fr);
  const navs = [...menu.querySelectorAll('.nav')], m = menu.getBoundingClientRect();
  const cut = new Set(over ? cutPlaces(navs.map(n => { const r = n.getBoundingClientRect(); return { l: r.left, r: r.right }; }), { l: m.left + (fl ? MENU_FADE : 0), r: m.right - (fr ? MENU_FADE : 0) }, { l: m.left, r: m.right }) : []);
  navs.forEach((n, i) => n.classList.toggle('part', cut.has(i)));
}
// ---------- notices: in the top bar's free room right of the menu, else one slim line under the bar (the page moves down for it)
function placeNotice() {
  const box = $('#toasts'), t = box.lastElementChild, win = $('#win');
  if (!t) { win.classList.remove('noting'); return; }
  for (const x of box.children) if (!x.title) x.title = x.textContent;
  const bar = $('.bar').getBoundingClientRect(), menu = $('#menu').getBoundingClientRect();
  const menuRight = Math.min(menu.right, Math.max(menu.left, ...$$('#menu .nav').map(n => n.getBoundingClientRect().right)));
  const ctl = [...$('.bar>div:last-child').children].find(e => e.offsetWidth);
  const ctlLeft = ctl ? ctl.getBoundingClientRect().left : bar.right - 12;
  const ownRow = ctl && menu.top >= ctl.getBoundingClientRect().bottom - 1;   // phone width: the menu has its own row, so no room beside it
  const room = ownRow ? 0 : Math.min(360, ctlLeft - menuRight - 20);
  const ctx = placeNotice.ctx || (placeNotice.ctx = document.createElement('canvas').getContext('2d'));
  ctx.font = '12.5px ' + getComputedStyle(t).fontFamily;
  const side = room >= Math.min(ctx.measureText(t.textContent).width + 26, 220);
  box.classList.toggle('under', !side); win.classList.toggle('noting', !side);
  Object.assign(box.style, side ? { top: bar.top + 'px', height: bar.height + 'px', left: (ctlLeft - 10 - room) + 'px', width: room + 'px' }
    : { top: (bar.bottom - 1) + 'px', height: '', left: bar.left + 'px', width: bar.width + 'px' });
  // under the bar the notice floats in its own slot over the pane's top edge: the page never moves for it
}
new MutationObserver(placeNotice).observe($('#toasts'), { childList: true });
window.addEventListener('resize', placeNotice);
window.addEventListener('hashchange', () => {
  // a pop-up opened on one page must not sit over the next one (it blocked the whole desk)
  const m = document.getElementById('modal');
  if (m && !m.hidden && m._hash !== location.hash) { try { m._close ? m._close(undefined) : (m.hidden = true, m.replaceChildren()); } catch { m.hidden = true; m.replaceChildren(); } }
  render();
});

// ---------- onboarding (optional; Skip shows everything). Step one: the role, under one row that says where the desk
// thinks the owner is (country, currency, time zone, under "Where you are"), changed there before anything is saved. Step two,
// one screen, only on a fresh desk: what he does, his starting team, and which models answer. Save or Skip; Skip leaves
// everything as a fresh desk has it. Step two stays open ('ui.firstStep': 'open') until it is saved or skipped, so a
// reload or a closed window brings it back.
const place = { country: null, currency: null, timeZone: null };
const placeTouched = {};   // a choice made with Change in the row: kept as chosen
function placeRow() {
  // The order: what settings hold wins (a value saved there, or else the PC's own guess made on the server side). Two
  // exceptions, both so the line shows what step one will save and never a guess that contradicts the rest of it: the
  // server's bare UTC (what it falls back to when it finds no zone) gives way to the browser's own zone, which is the
  // same PC; and a currency that is not the country's own (the server guesses it from the PC's language, not from a
  // country saved since) gives way to the country's usual one. Nothing here names any one country.
  const s = state.settings;
  for (const k of ['country', 'currency']) place[k] = place[k] || s[k] || null;
  const usual = usualFor(place.country);
  if (usual.currency && place.currency !== usual.currency && !placeTouched.currency) place.currency = usual.currency;
  let tz = modernZone(s.timeZone || '');
  try { const mine = modernZone(Intl.DateTimeFormat().resolvedOptions().timeZone); if (/^(Etc\/)?UTC$/.test(tz || 'UTC') && mine && !/^(Etc\/)?UTC$/.test(mine) && placeOptions('timeZone', null).some(([v]) => v === mine)) tz = mine; } catch {}
  place.timeZone = modernZone(place.timeZone || tz || '') || null;
  const nameOf = (k, v) => (placeOptions(k, v).find(([x]) => x === v) || [v, v])[1];
  const words = h('span', { class: 'd', id: 'onb-place-words' });
  // short words: the country, the currency's code and the zone by its city ("Dubai time"); a zone of UTC says GMT. Only the
  // words are short: what is saved is the same country, currency and zone. The full zone name is in the row's hover text.
  const zoneWords = (z) => !z ? null : /^(Etc\/)?(UTC|GMT|UCT|Zulu|Universal)$/.test(z) ? 'GMT' : /^Etc\//.test(z) ? nameOf('timeZone', z) : z.split('/').pop().replace(/_/g, ' ') + ' time';
  const sayIt = () => {
    words.textContent = [place.country && nameOf('country', place.country), place.currency, zoneWords(place.timeZone)].filter(Boolean).join(' · ');
    words.title = [place.country && nameOf('country', place.country), place.currency && nameOf('currency', place.currency), place.timeZone && nameOf('timeZone', place.timeZone).replace(/_/g, ' ')].filter(Boolean).join(' · ');
  };
  // picking a country offers its usual currency and time zone at once; each can still be changed before anything is saved
  const labels = {};
  const pick = (k) => labels[k] = h('label', { class: 'f' }, { country: 'Country', currency: 'Currency', timeZone: 'Time zone' }[k], placeChoice(ui, k, place[k], (v) => {
    place[k] = v; placeTouched[k] = true;
    if (k === 'country') {
      const u = usualFor(v, modernZone(Intl.DateTimeFormat().resolvedOptions().timeZone));
      for (const j of ['currency', 'timeZone']) if (u[j]) { place[j] = u[j]; const old = labels[j]; pick(j); old.replaceWith(labels[j]); }
    }
    sayIt();
  }));
  const edit = h('div', { class: 'placeedit', hidden: true }, pick('country'), pick('currency'), pick('timeZone'));
  const change = h('button', { type: 'button', class: 'btn quiet sm fs-change', 'aria-expanded': 'false', onclick: () => { edit.hidden = !edit.hidden; change.setAttribute('aria-expanded', String(!edit.hidden)); change.textContent = edit.hidden ? 'Change' : 'Done'; } }, 'Change');
  sayIt();
  return h('div', { class: 'onbplace fs-place', id: 'onb-place', 'data-apd': 'place' },
    h('div', { class: 'fs-row' }, h('span', { class: 'fs-l' }, words), change), edit);
}
// the look of first start lives in its own sheet, linked once by the first-start code
// while the first-start box is up it is a dialog: the desk behind it is inert, so the keyboard and a screen reader stay in the box
function onbModal() {
  const on = !$('#onb').hidden, panic = $('#panic');   // Panic stays reachable by keyboard: everything around it goes inert, it does not
  for (const el of $$('#win>.bar>*,#pane,#foot')) { if (el.contains(panic)) { for (const c of el.children) if (c !== panic) c.inert = on; } else el.inert = on; }
}
new MutationObserver(onbModal).observe($('#onb'), { attributes: true, attributeFilter: ['hidden'] });
const asDialog = (card, labelId) => { card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-labelledby', labelId); onbModal(); };
const firstLook = () => { if (!document.getElementById('first-start-css')) document.head.append(Object.assign(document.createElement('link'), { id: 'first-start-css', rel: 'stylesheet', href: '/ui/first-start.css' })); };
/** An icon-only chip on first start: its words are its name for a screen reader and its hover text. */
const iconChip = (name, words, kind) => { const c = kit.chip('', { kind, icon: name }); c.classList.add('fs-ichip'); c.setAttribute('role', 'img'); c.setAttribute('aria-label', words); c.title = words; return c; };
/** A section head on first start: an icon tile, a short title and, where the title alone does not say it, an "i". */
const fsSection = (name, title, more, id) => h('div', { class: 'fs-sec' }, h('span', { class: 'ti brand' }, icon(name)), h('h3', { id: id || null }, title), more ? kit.hint(more, { title }) : null);
// the owner's own line, word for word; the gradient takes the part after the colon
const HERO = 'Meet your super-intelligent digital twin: 30x your output, 365 days a year, privately on your PC.';
const USE_HELP = 'This only arranges the desk for you. You can change it or switch everything on in Settings.';
const ROLE_ICONS = { business: 'company', sales: 'sales', entrepreneur: 'spark', host: 'bed', educator: 'cap', student: 'user', developer: 'code', researcher: 'research' };
function paintOnboarding() {
  const open = state.settings['ui.firstStep'] === 'open';
  $('#onb').hidden = !!state.settings.onboarded && !open;
  if (state.settings.onboarded) { if (open) firstStep(state.settings.role); return; }
  firstLook();
  const card = $('#onb .card'), roles = $('#roles'), skip = $('#onb-skip');
  // each tile still saves its role at once (as before); what it covers is its hover text
  roles.setAttribute('role', 'group'); roles.setAttribute('aria-labelledby', 'onb-use');
  roles.replaceChildren(...Object.entries(ROLES).map(([id, r]) => h('button', { class: 'role', type: 'button', 'data-role': id, title: r.desc, onclick: () => chooseRole(id) }, h('span', { class: 'ti brand' }, icon(ROLE_ICONS[id] || 'spark')), h('span', { class: 'nm' }, r.name))));
  skip.className = 'btn quiet'; skip.textContent = 'Skip for now'; skip.title = 'Skip, show everything';
  // the question and its sentence from the page: the question is the section's title, the sentence sits behind the "i"
  card.classList.add('fs', 'fs-one');
  card.replaceChildren(h('div', { class: 'fs-col fs-hero-col' }, greeting()),
    h('div', { class: 'fs-col' }, fsSection('location', 'Where you are'), placeRow(), fsSection('grid', 'Your main use', USE_HELP, 'onb-use'), roles, h('div', { class: 'fs-foot' }, skip)));
  asDialog(card, 'onb-title');
  roles.querySelector('.role')?.focus({ preventScroll: true });
}
async function chooseRole(id) {
  const fresh = !state.settings.onboarded;
  try {
    // a fresh desk keeps the place shown in the row above (as detected, or as changed there), and step two opens
    await applyRole(ui, id, fresh ? { 'ui.firstStep': 'open', ...Object.fromEntries(Object.entries(place).filter(([, v]) => v)) } : {});
  } catch (e) { toast('That did not save: ' + e.message, 'err'); return; }
  // the folder chosen in the greeting is saved with step one; the desk then starts again and step two opens after it
  if (fresh && pendingFolder && await useFolder()) return;
  if (fresh) { kit.setPrefs({ timeZone: state.settings.timeZone, locale: state.settings.locale, currency: state.settings.currency }); return firstStep(id); }
  $('#onb').hidden = true; paintChrome(); render();
}
$('#onb-skip').onclick = () => chooseRole(null);
ui.chooseRole = chooseRole;
/** Back to step one from Get more from your desk, while first start is not finished (the greeting is still there). */
ui.showFirstStart = () => { if (!state.settings.onboarded) $('#onb').hidden = false; };

// ---------- the greeting at the top of step one (first start only; it never comes back after): lines that are true for
// this desk now, read from its state, and the folder the agents use, which can be changed here before any file is saved
let pendingFolder = null;   // { path, confirmNetwork }: checked in the greeting, saved with step one
function greeting() {
  pendingFolder = null;
  // each line: its icon and its words (the words are what the lines below fill in)
  const chatWords = h('span', null, 'Checking which model can answer…');
  const chat = h('li', { 'data-apd': 'hello-chat' }, icon('models'), chatWords);
  // the chat line stays in sight (which model answers, what it costs, what failed); on the free models it is the short cost
  // fact, and the set-up list's own sentence is behind its "i"; with no model yet, only its first sentence is in sight
  const SLOW = ' They need no key but can be slow.';
  const folder = h('li', { 'data-apd': 'hello-folder' }, icon('folder'), h('span', null, 'Reading which folder your agents use…'));
  const found = h('li', { 'data-apd': 'hello-found', hidden: true });
  if (ui.moduleOn('start') && !document.getElementById('start-css')) document.head.append(Object.assign(document.createElement('link'), { id: 'start-css', rel: 'stylesheet', href: '/modules/start/ui.css' }));
  // the ask: one quiet button to the list of what to add (the same click); its two words say what it does
  const ask = ui.moduleOn('start') ? h('div', { class: 'hello-ask', 'data-apd': 'hello-ask' },
    kit.btn([icon('store'), 'Add more'], { kind: 'quiet', 'data-apd': 'hello-see', onClick: () => { $('#onb').hidden = true; ui.go('start'); } })) : null;
  const cut = HERO.indexOf(': ') + 2;
  // the headline breaks only between its phrases ("30x your output," "365 days a year," "privately on your PC.")
  const glow = HERO.slice(cut).split(/(?<=,) /).flatMap((p, i) => i ? [' ', h('span', { class: 'fs-nw' }, p)] : [h('span', { class: 'fs-nw' }, p)]);
  const box = h('div', { class: 'hello', id: 'onb-hello', 'data-apd': 'hello' },
    h('div', { class: 'fs-brand' }, mark({ size: 44 })),
    h('h2', { class: 'fs-hero', id: 'onb-title' }, ...HERO.slice(0, cut).split(/(\S+-\S+)/).map((p, i) => i % 2 ? h('span', { class: 'fs-nw' }, p) : p), h('span', { class: 'fs-glow' }, ...glow)),
    h('ul', { class: 'hello-lines' }, chat, found, folder), ask);
  // Ollama or LM Studio already running on this PC: one line and one button (Get more from your desk draws the same);
  // nothing found, nothing shown here
  if (ui.moduleOn('start')) import('/modules/start/ui-found.js').then(m => m.foundBlock({ h, btn: kit.btn, api, when: kit.fmt.when, into: found, quiet: true })()).catch(() => found.remove());
  // the chat line: the same words as the set-up list, from the model door's own chain; left out if it cannot be read
  (ui.moduleOn('start') ? Promise.all([api('m/start/state'), import('/modules/start/ui-rows.js')]) : Promise.reject(new Error('off')))
    .then(([f, rows]) => {
      const all = rows.chatLine(f.chat, kit.fmt.when) + (f.chat.now === 'none' ? ' The next step offers both.' : '');
      const slow = all.endsWith(SLOW), none = !f.chat || f.chat.now === 'none', cut = all.indexOf('. ') + 1;
      const KEYS = 'Search works with no key, and you can add keys and models at any time under Models.';
      // on the free models the service that answers stays in sight, by the name the line itself gives
      const who = (/ free models of the ([^.]+)\./.exec(all) || [])[1];
      chatWords.replaceChildren(slow ? (who ? `${who}, free models. No key needed.` : 'Free models. No key needed.') : none ? all.slice(0, cut) : all, ' ', kit.hint(slow ? all.slice(0, -SLOW.length) + SLOW + ' ' + KEYS
        : none ? all.slice(cut + 1) : KEYS, { title: 'Models' }));
    })
    .catch(() => chat.remove());
  api('ai-folder').then(st => folder.replaceWith(folderLine(st))).catch(() => folder.remove());
  return box;
}
function folderLine(st) {
  const say = h('span', { class: 'd', role: 'status', 'data-apd': 'hello-folder-say' });
  const about = st.missing ? 'The folder you chose cannot be reached right now, so files go to the usual folder until it is back.'
    : st.usual ? (st.empty ? 'This is the usual folder, inside the desk\'s data folder. ' + (st.readme ? 'It already exists and holds only the desk\'s own README.txt and empty folders.' : 'It already exists and is still empty.') : 'This is the usual folder, inside the desk\'s data folder.') : 'A folder you chose.';
  const input = h('input', { type: 'text', id: 'onb-folder', placeholder: 'A folder on this PC', 'aria-label': 'Another folder for your agents\' files', autocomplete: 'off' });
  const net = h('input', { type: 'checkbox', id: 'onb-folder-net' });
  const netRow = h('label', { class: 'tick', hidden: true }, net, h('span', null, 'I understand: this folder is on another computer or drive, and files there are only as safe as that place.'));
  const check = async () => {
    const path = input.value.trim(); pendingFolder = null;
    if (!path) { say.textContent = 'Write a folder first, or keep the usual one.'; return; }
    say.textContent = 'Checking this folder…';
    try {
      const r = await api('ai-folder/check', { body: { path, confirmNetwork: net.checked } });
      if (r.ok && r.same) { say.textContent = 'That is the folder in use now. Nothing changes.'; return; }
      if (r.ok) { pendingFolder = { path: r.path, confirmNetwork: net.checked }; say.textContent = `This folder can be used: ${r.path}. It is saved when you choose below. Nothing is moved or deleted.`; return; }
      netRow.hidden = !r.network; say.textContent = (r.reason || 'This folder cannot be used.') + (r.network ? ' Tick I understand, then check it again.' : '');
    } catch (e) { say.textContent = 'It was not checked: ' + e.message; }
  };
  const edit = h('div', { class: 'hello-edit', hidden: true }, h('div', { class: 'row' }, input, kit.btn('Check this folder', { kind: 'ghost sm', 'data-apd': 'hello-folder-check', onClick: check })), netRow);
  const change = st.files === 0 ? h('button', { type: 'button', class: 'btn quiet sm fs-change', 'data-apd': 'hello-folder-change', 'aria-expanded': 'false', onclick: () => {
    edit.hidden = !edit.hidden; change.setAttribute('aria-expanded', String(!edit.hidden)); change.textContent = edit.hidden ? 'Change' : (st.usual ? 'Keep the usual folder' : 'Keep this folder');
    if (edit.hidden) { pendingFolder = null; input.value = ''; say.textContent = 'The folder stays as it is.'; } else input.focus();
  } }, 'Change') : null;
  // the folder in sight as its own short name (the last two parts of its path) and Change; the whole path is its hover text
  // and opens the "i", with what the folder is and where else to change it; a folder that cannot be reached is said in sight
  const more = about + (st.files === 0 ? '' : ' To change it, use Settings › Files folder.');
  const where = 'Your agents keep their files in: ' + (st.folder || 'the usual folder') + '.';
  const short = st.folder ? String(st.folder).replace(/[\\/]+$/, '').split(/(?=[\\/])/).slice(-2).join('').replace(/^[\\/]/, '') : 'the usual folder';
  return h('li', { 'data-apd': 'hello-folder' }, icon('folder'), h('div', null, h('span', { class: 'fs-say' },
    h('span', { class: 'fs-lbl' }, 'Files in'), h('span', { class: 'hello-path', title: st.folder || null }, short), kit.hint(st.missing ? where : where + ' ' + more, { title: 'Your files' }), change),
    st.missing ? h('span', { class: 'd' }, more) : null, edit, say));
}
/** Save the folder chosen in the greeting (the house's own check runs again). True when the desk is starting again for it. */
async function useFolder() {
  const want = pendingFolder; pendingFolder = null;
  try {
    const r = await api('ai-folder', { body: want });
    if (!r.restarting) { if (!r.unchanged) toast('Saved: your agents keep their files in the folder you chose.', 'ok', 8000); return false; }
    const note = h('p', { class: 'sub', role: 'status' }, 'Your answers are saved. The desk starts again so that it uses the folder you chose. Nothing was moved or deleted. This takes a few seconds.');
    $('#onb .card').classList.remove('fs-one');
    $('#onb .card').replaceChildren(h('h2', null, 'Starting again with your folder'), note);
    waitRestart(note); return true;
  } catch (e) { toast('The folder was not changed: ' + e.message + ' You can change it later in Settings › Files folder.', 'err', 12000); return false; }
}
async function waitRestart(note) {
  const t0 = Date.now(); let down = false;
  for (;;) {
    await new Promise(r => setTimeout(r, 1000));
    let up = false; try { up = (await fetch('/api/panic', { cache: 'no-store' })).ok; } catch { up = false; }
    if (!up) down = true;
    if (down && up) { location.reload(); return; }
    if (Date.now() - t0 > 30000) { note.textContent = 'The desk has not started again yet. Start AP Desk again the way you usually do; your answers are kept.'; return; }
  }
}

/** True when a keyed provider, a local model or a LAN model can answer: then the free-model note is not needed. */
async function hasFastModel() {
  try { const r = await api('model/active'); return (r.active || []).some(p => (p.kind === 'keyed' && p.keys) || (p.kind === 'local' && p.ok && (p.models || []).length) || p.kind === 'lan'); } catch { return false; }
}
/** The first-start offer of a local model: what /api/local-engine/plan says fits this PC, ticked when it can be had.
 *  Nothing is fetched here; Save asks the desk to start the downloads, and each one still asks the owner first.
 *  There is always a choice: every model in the list is shown with its size and the memory it needs. One too large
 *  for this PC can still be picked, after one plain warning. Memory free right now is a note, never a refusal. */
function localModelBox({ openModels } = {}) {
  const cb = h('input', { type: 'checkbox', class: 'fs-sw', id: 'onb-local', disabled: true, 'aria-describedby': 'onb-local-d' });
  const what = h('span', { class: 'd', id: 'onb-local-d' }, 'Checking what fits this PC…');
  const choose = h('button', { type: 'button', class: 'link', hidden: true, 'aria-expanded': 'false' }, 'Choose another');
  // memory free now changes from minute to minute: after closing programs the owner can read it again
  const again = h('button', { type: 'button', class: 'link', hidden: true }, 'Check again');
  // Models is where the owner can look further; it saves this step with the model he ticked, or says plainly none was started
  const models = h('button', { type: 'button', class: 'link', hidden: true, 'data-apd': 'local-model-open' }, 'Open Models');
  const note = h('span', { class: 'd', 'data-apd': 'local-model-note', hidden: true });
  const free = h('span', { class: 'd', 'data-apd': 'local-model-free', hidden: true });   // plan.freeNote: "Close some programs before you use it: …"
  const warn = h('span', { class: 'd', 'data-apd': 'local-model-warn', role: 'status', hidden: true });
  const more = h('span', { class: 'd', 'data-apd': 'local-model-more', hidden: true });   // where the models this box does not offer are
  const list = h('div', { class: 'choices', hidden: true, role: 'radiogroup', 'aria-label': 'Local model' });
  // why this model was offered (plan.note) and where the larger ones are chosen are explanations: they sit behind one "i"
  // after the model's name and size (first-start.css keeps the note and the larger-models lines out of sight)
  const whyHint = h('span', { class: 'fs-why-i' });
  // the download, its size and what it needs stay in plain sight; "runs on this PC" is said as a reassurance
  const box = h('div', { class: 'localbox', 'data-apd': 'local-model' },
    h('label', { class: 'tick fs-lm', for: 'onb-local' }, h('span', { class: 'ti' }, icon('download')), h('span', { class: 'fs-l' }, h('b', null, 'Download a local model'), h('span', { class: 'fs-what' }, what, whyHint),
      h('span', { class: 'd safe live' }, icon('lock'), 'Runs on this PC, works offline'), note, free, warn, more), cb), h('div', { class: 'row fs-links' }, choose, again, models), list);
  const pick = { id: null, ok: false };
  const off = (why, retry = false) => { whyHint.replaceChildren(); again.hidden = !retry; models.hidden = true; note.hidden = free.hidden = warn.hidden = more.hidden = true; cb.checked = false; cb.disabled = true; pick.ok = false; what.textContent = why; choose.hidden = true; list.hidden = true; box.classList.add('off'); };
  const line = (c) => c.fits ? `${c.sizeText} download, needs about ${c.needsGb} GB of memory.${c.why ? ' ' + c.why[0].toUpperCase() + c.why.slice(1) + '.' : ''}` : `${c.sizeText} download. ${c.notFit || `Needs about ${c.needsGb} GB, more than this PC has.`}`;
  const show = (plan, picked = false) => {
    if (state.settings.online === false) return off('Not now: the desk is Offline. Switch it online first, then get it on the Models page.');
    if (state.panic.halted) return off('Not now: everything is stopped. Press Resume first.');
    // only the models the desk may pick by itself, plus the one already chosen (it must show as the checked radio); the larger ones are chosen on Models, Downloads
    const choices = (plan.choices || []).filter(c => c.auto !== false || c.id === plan.model?.id);
    const fams = (plan.families || []).map(f => f.name).filter(Boolean);
    more.textContent = `Larger models${fams.length ? ', such as ' + fams.join(' and ') : ''}, are chosen on Models, Downloads.`;
    more.hidden = !(plan.choices || []).some(c => c.auto === false);
    if ((!plan.ok || !plan.model) && !choices.length) return off(plan.reason || 'No local model fits this PC.');
    if (plan.model && !plan.totalBytes) return off(`${plan.model.name} is already on this PC.`);
    list.replaceChildren(...choices.map(c => h('label', { class: 'tick' }, h('input', { type: 'radio', name: 'onb-model', value: c.id, checked: c.id === plan.model?.id, 'data-fits': String(!!c.fits), onchange: () => choice(c.id) }),
      h('span', null, h('b', null, c.name + (c.id === plan.recommended ? ' (suggested for this PC)' : '')), h('span', { class: 'd' }, line(c))))));
    choose.hidden = choices.length < 2; box.classList.remove('off');
    if (!plan.ok || !plan.model) {
      // nothing recommended: unticked, why in one line, the list open, and Models one press away
      pick.ok = false; cb.checked = false; cb.disabled = true; what.textContent = plan.reason || 'No model is recommended for this PC.';
      note.hidden = free.hidden = warn.hidden = again.hidden = true; whyHint.replaceChildren(...(more.hidden ? [] : [kit.hint(more.textContent, { title: 'Larger models' })])); models.hidden = false; list.hidden = false; choose.setAttribute('aria-expanded', 'true');
      return;
    }
    pick.id = plan.model.id; pick.ok = true; models.hidden = plan.recommended != null;
    // nothing that downloads gigabytes is ticked for the owner: it is offered with its size, and only his own tick (or his pick from the list) starts it
    if (picked) { cb.disabled = false; cb.checked = true; } else if (cb.disabled) { cb.disabled = false; cb.checked = false; }
    what.textContent = `${plan.model.name}${plan.engineBytes ? ' + engine' : ''} · ${plan.totalText}`;
    note.textContent = plan.note || ''; note.hidden = !plan.note;
    const why = [plan.note, more.hidden ? '' : more.textContent].filter(Boolean).join(' ');
    whyHint.replaceChildren(...(why ? [kit.hint(why, { title: plan.note ? 'Why this model' : 'Larger models' })] : []));
    free.textContent = plan.freeNote || ''; free.hidden = !plan.freeNote; again.hidden = !plan.lowMemory;
    warn.textContent = plan.warning || ''; warn.hidden = !plan.warning;
  };
  const read = async (id, fresh = false) => { const q = [id && 'model=' + encodeURIComponent(id), fresh && 'fresh=1'].filter(Boolean).join('&'); const [plan, eng] = await Promise.all([api('local-engine/plan' + (q ? '?' + q : '')), api('local-engine').catch(() => null)]); if (eng && eng.on === false) return off('The local engine is switched off on the Models page.'); show(plan, !!id && !fresh); };
  const choice = (id) => { what.textContent = 'Checking…'; read(id).catch(e => off('Could not check it now: ' + e.message)); };
  again.onclick = () => { again.hidden = true; what.textContent = 'Checking…'; read(pick.id, true).catch(e => off('Could not check it now: ' + e.message, true)); };
  choose.onclick = () => { list.hidden = !list.hidden; choose.setAttribute('aria-expanded', String(!list.hidden)); };
  models.onclick = () => openModels?.();
  read(null).catch(e => off('Could not check what fits this PC: ' + e.message));
  return { el: box, wanted: () => pick.ok && cb.checked && !cb.disabled ? pick.id : null };
}

async function firstStep(roleId, { again = false } = {}) {
  const box = $('#onb .card'); const done = () => { $('#onb').hidden = true; setUp.again = false; paintChrome(); render(); };
  const role = ROLES[roleId];
  const help = roleId === 'business' ? 'What you sell, who buys it, and where. Your agents use this for customers, invoices, leads and posts.' : roleId === 'sales' ? 'What you sell, who buys it, and where. Your agents use this for leads, drafts and research.' : ABOUT_HELP;
  const about = h('textarea', { id: 'onb-about', rows: 3, maxlength: String(ABOUT_MAX), 'aria-label': 'What do you do?', placeholder: 'For example: a bakery for nearby offices' });
  if (again) about.value = state.settings['business.about'] || '';   // set up again: what he wrote before is kept and shown
  // the company: name, website (optional) and country, kept where every module reads them; the look-up starts only on his own tick
  const S0 = state.settings; const companyOn = ui.moduleOn('company');
  // a form row: the label on the left, its control on the right
  const field = (label, el) => h('label', { class: 'fs-row fs-field' }, h('span', { class: 'fs-l' }, label), el);
  const coName = h('input', { id: 'onb-company', type: 'text', maxlength: '120', value: S0.companyName || '', placeholder: 'Your company name', autocomplete: 'organization', style: { width: '100%' } });
  const coSite = h('input', { id: 'onb-site', type: 'text', maxlength: '200', value: S0['business.site'] || '', placeholder: 'yourcompany.com (optional)', inputmode: 'url', style: { width: '100%' } });
  const coCountry = h('select', { id: 'onb-country', style: { width: '100%' } }, placeOptions('country', S0.country).map(([v, l]) => h('option', { value: v }, l))); coCountry.value = S0.country || '';
  const lookCb = h('input', { type: 'checkbox', id: 'onb-lookup' });
  lookCb.classList.add('fs-sw');
  // the look-up reads the web and saves nothing until Keep: that stays in sight, short; the rest is behind the "i"
  const company = h('div', { class: 'fs-block' }, fsSection('company', 'Your company', 'Optional. The desk never guesses a website.'),
    h('div', { class: 'fs-rows' }, field('Company name', coName), field('Website', coSite), field('Country', coCountry),
      companyOn ? h('div', { class: 'fs-look' }, h('label', { class: 'fs-row' }, h('span', { class: 'fs-l' }, 'Look up my company'), lookCb),
        h('div', { class: 'fs-say' }, kit.safety('Reads the web. Saved only on Keep.', 'slow', 'globe'), kit.hint('Your agent reads your own site, your competitors and your market, on this PC first, and shows what it found on the Your company page. Nothing is saved until you press Keep.', { title: 'Look up my company' }))) : null));
  // the team: the agents a fresh desk has, ticked from the role; the Manager is always on
  const want = new Set(teamFor(roleId));
  // a row each: its avatar, its name, a toggle; what it does is the row's hover text
  const AV = { coordinator: 'mgr', scout: 'res', closer: 'sal', operator: 'ops', coder: 'cod' };
  const ticks = state.agents.filter(a => STARTING_TEAM.includes(a.id)).map(a => {
    const always = a.id === 'coordinator';
    const cb = h('input', { type: 'checkbox', class: 'fs-sw', value: a.id, checked: always || want.has(a.id) || again, disabled: always, 'aria-label': ui.agentLine(a) });   // set up again: his team as it is
    // the Manager says "Always on" once, as a lock chip named so: its toggle stays in the page for Save to read, out of sight
    return h('label', { class: 'fs-row fs-agent' + (always ? ' always' : ''), title: always ? 'Always on. It sums up every group. ' + a.role : a.role }, kit.agentAv(AV[a.id] || 'grp', { size: 'sm' }), h('span', { class: 'fs-l' }, ui.agentLine(a)), always ? iconChip('lock', 'Always on', 'live') : null, cb);
  });
  // roles to hire for this kind of work, ticked; one whose module is off says which module to switch on, unticked
  const hireTicks = hiresFor(roleId).map(id => hireRoles.find(r => r.id === id)).filter(Boolean).filter(r => !state.agents.some(a => a.id === r.id)).map(r => {
    const off = r.module && !ui.moduleOn(r.module) ? (state.modules.find(m => m.id === r.module)?.name || r.module) : null;
    const cb = h('input', { type: 'checkbox', class: 'fs-sw', value: r.id, checked: !off, disabled: !!off, 'data-hire': r.id, 'aria-label': r.label });
    // a blocked hire still says why and where to switch it on, in sight
    return h('label', { class: 'fs-row fs-agent' + (off ? ' blocked' : ''), title: r.line }, kit.agentAv('grp', { size: 'sm' }),
      h('span', { class: 'fs-l' }, r.label, off ? h('span', { class: 'd' }, `Switch on ${off} in Settings › Modules first.`) : null), off ? null : iconChip('add', 'To hire', 'info'), cb);
  });
  const picks = pickRows(roleId);
  const team = ui.moduleOn('agents') && ticks.length > 1 ? h('div', { class: 'fs-block' }, fsSection('users', 'Your team', 'Ticked for ' + (role ? role.name.toLowerCase() : 'everything') + '. You can hire or retire agents later on the Agents page.'), h('div', { class: 'fs-rows' }, ticks, hireTicks)) : null;
  // the model note comes in when the desk has said whether a fast model is there; the screen does not wait for it
  const noteSeen = !!state.settings['ui.modelNoteSeen'];
  const noteSlot = h('div', { hidden: true });
  let note = null;
  // Open Models (in the local box or the model note): this step is saved first, with the ticked local model, then Models opens
  const toModels = async () => { if (await finish(true, { toModels: true })) ui.go('models'); };
  const local = localModelBox({ openModels: toModels });
  // the spend limits that hold from now on, in the currency just confirmed, and where to change them
  const lim = state.settings, money = (k) => kit.fmt.money(lim[k], lim.currency);
  // the cost line stays in sight, short, with its icon; when the limits hold and where to change them is behind its "i"
  const limits = Number(lim['spend.perItem']) > 0;
  const spend = h('p', { class: 'safe fs-spend', 'data-apd': 'spend-limits' }, icon('warning'), h('span', null, limits
    ? `Spends up to ${money('spend.perItem')} an item · ${money('spend.perDay')} a day · ${money('spend.perMonth')} a month`
    : 'No limits set: no paid model is called'), kit.hint(limits ? 'Once Payments is on, agents may spend this without asking you. Change it in Settings › Payments.'
    : `Spending: the desk has no usual limits for ${lim.currency}: no paid model is called without spend limits. Set them in Settings › Payments. Free and local models work.`, { title: 'Spending' }));
  const err = h('p', { class: 'sub', role: 'status' });
  const skipBtn = kit.btn('Skip for now', { kind: 'quiet', onClick: () => again ? closeSetUp() : finish(false) }), saveBtn = kit.btn([icon('check'), 'Save'], { kind: 'tint', onClick: () => finish(true) });
  async function finish(saveIt, { withLocal = saveIt, toModels = false } = {}) {
    skipBtn.disabled = saveBtn.disabled = true; err.textContent = saveIt ? 'Saving…' : '';
    try {
      const body = again ? {} : { 'ui.firstStep': saveIt ? 'saved' : 'skipped' };
      if (note) body['ui.modelNoteSeen'] = true;
      if (saveIt && about.value.trim()) body['business.about'] = about.value;
      if (saveIt) { body.companyName = coName.value.trim(); body['business.site'] = coSite.value.trim(); if (coCountry.value && coCountry.value !== S0.country) body.country = coCountry.value; }
      const r = await api('settings', { body }); state.settings = r.settings;
      // the role's picks: only the ones he ticked, switched on by the Module Store's own route, after this press
      if (saveIt && picks) await switchPicks(picks.el);
      if (saveIt && team) {
        // an agent left unticked is retired the way the Agents page retires it; the rooms then follow the team
        const off = ticks.map(t => t.querySelector('input')).filter(cb => !cb.checked && !cb.disabled).map(cb => cb.value);
        for (const id of off) await api(`m/agents/agents/${encodeURIComponent(id)}`, { method: 'DELETE' });
        // a ticked role to hire joins by its role (no own name yet: its hello note offers "Give me a name")
        const hires = hireTicks.map(t => t.querySelector('input')).filter(cb => cb.checked && !cb.disabled).map(cb => cb.value);
        const missed = [];
        for (const roleId of hires) { try { await api('m/agents/hire', { body: { roleId } }); } catch (e) { missed.push(hireRoles.find(r => r.id === roleId)?.label || roleId); } }
        if (missed.length) toast(`Not hired: ${missed.join(', ')}. You can hire them on the Agents page.`, 'err', 9000);
        if ((off.length || hires.length) && ui.moduleOn('chat')) api('m/chat/rooms/fit', { method: 'POST' }).catch(() => {});   // the rooms follow in the background
        if (off.length || hires.length) state.agents = (await api('agents')).agents;
      }
      // the local model: only on Save, only when ticked. Each download then asks the owner, as every download does.
      const modelId = saveIt && withLocal ? local.wanted() : null;
      if (modelId) {
        try { await api('local-engine/get', { body: { model: modelId } }); toast('The local model downloads once you allow it.', 'ok', 7000); }
        catch (e) { toast('The local model did not start: ' + e.message, 'err'); }
      } else if (toModels) toast('No local model was started. You can get one on the Models page.', '', 7000);
      // the look-up of his company: only on Save, only when he ticked it; it runs as one job he can watch and stop in Tasks
      if (saveIt && companyOn && lookCb.checked) {
        try { await api('m/company/research', { body: {} }); toast('Your agent is looking up your company. Follow it on the Your company page.', 'ok', 8000); }
        catch (e) { toast('The look-up did not start: ' + e.message + ' You can start it on the Your company page.', 'err', 10000); }
      }
      done(); return true;
    } catch (e) { err.textContent = 'That did not save: ' + e.message; skipBtn.disabled = saveBtn.disabled = false; return false; }
  }
  // native replaceChildren writes a null child (no team to pick) as the word "null": empty ones are left out
  // two columns on a wide window: what he does, his company and a local model; his team (left out when there is none); what may be spent is in the button row
  // the head, the two columns (they scroll when the window is short) and the buttons, which stay in the same glass
  const columns = (about, company, team, note, model) => h('div', { class: 'fs-body' },
    // the local model (what is downloaded and how big) comes before the company, so it is in sight on a 768-high window
    h('div', { class: 'fs-col' }, h('div', { class: 'fs-block' }, fsSection('user', 'What you do', help), about), note, h('div', { class: 'fs-block' }, fsSection('chip', 'Local model'), model), (company.classList.add('fs-last'), company)),
    h('div', { class: 'fs-col' }, ...[picks?.el, team && (team.classList.add('fs-last'), team)].filter(Boolean)));
  firstLook();
  box.classList.remove('fs-one');
  box.replaceChildren(...[
    h('div', { class: 'fs-head' }, mark({ size: 36 }), h('h2', { id: 'onb-title2' }, 'Shape your desk'), again ? closeX() : null),
    columns(about, company, team, noteSlot, local.el), err,
    // the spend line sits in the button row, so it is in sight at every window height
    h('div', { class: 'row fs-foot' }, spend, h('span', { class: 'grow' }), skipBtn, saveBtn)].filter(Boolean));
  box.classList.add('fs', 'fs-two', 'step2');
  asDialog(box, 'onb-title2');
  about.focus();
  if (!noteSeen) hasFastModel().then((fast) => {
    if (fast || !noteSlot.isConnected) return;
    note = h('div', { class: 'note fs-note', id: 'model-note' }, h('span', { class: 'fs-say' }, icon('bolt'), 'Free models answer by default.', kit.hint('They need no key but can be slow. For faster answers add a free key or a local model in Models.', { title: 'Free models' })),
      h('span', { class: 'row' }, kit.btn('Open Models', { kind: 'ghost sm', onClick: toModels }), kit.btn('Got it', { kind: 'ghost sm', onClick: () => { note.remove(); api('settings', { body: { 'ui.modelNoteSeen': true } }).catch(() => {}); } })));
    noteSlot.replaceWith(note);
  });
}

// ---------- Jump (Ctrl+K, Cmd+K on a Mac): one box to go to any place or start an ask. Enter on words that name no place
// fills Chat's box (the same path Home's chips use) and never sends. Escape closes. Not while a field of an approval card has focus.
/** The places Jump offers: Home, every menu place (hidden ones too: their address still opens), the Tracker. */
const jumpPlaces = (places) => { const seen = new Set(); return [{ id: 'home', label: 'Home' }, ...places, { id: 'tracker', label: 'Tracker' }].filter(p => p && p.id && !seen.has(p.id) && seen.add(p.id)); };
/** The rows for what he typed: the places whose name (or address) holds it, then the ask with his own words. */
const jumpRows = (places, q) => { const t = String(q || '').trim(), l = t.toLowerCase(); const hit = places.filter(p => !l || String(p.label).toLowerCase().includes(l) || p.id.toLowerCase().includes(l)); return t ? [...hit, { ask: t }] : hit; };
const jumpBlocked = (el) => !!(el && el.closest?.('.appr') && el.matches?.('input, textarea, select, [contenteditable=""], [contenteditable="true"]'));
let jumpEl = null;
function closeJump() { if (!jumpEl) return; const back = jumpEl._back; jumpEl.remove(); jumpEl = null; try { back?.focus?.({ preventScroll: true }); } catch {} }
function openJump() {
  if (jumpEl) { jumpEl.querySelector('input').focus(); return; }
  if (state.locked || !$('#onb').hidden || document.getElementById('modal')?.hidden === false || jumpBlocked(document.activeElement)) return;
  const places = jumpPlaces(arrangeMenu(basePlaces(), state.settings[MENU_KEY]).map(x => ({ id: x.id, label: x.label })));
  let rows = [], at = 0;
  const input = h('input', { type: 'text', class: 'jin', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'jump-list', 'aria-autocomplete': 'list', 'aria-label': 'Go to a place or ask', placeholder: 'Go to or ask', autocomplete: 'off', spellcheck: 'false' });
  const list = h('div', { class: 'jl', id: 'jump-list', role: 'listbox', 'aria-label': 'Places' });
  const go = (r) => {
    closeJump();
    if (r.ask) { try { sessionStorage.setItem('apd-prefill', r.ask); sessionStorage.removeItem('apd-prefill-chip'); } catch {} if (state.route.page === 'chat') render(); else ui.go('chat'); return; }
    if (state.route.page === r.id && !state.route.parts.length) return; ui.go(r.id);
  };
  const paint = () => {
    rows = jumpRows(places, input.value); at = Math.min(at, Math.max(0, rows.length - 1));
    list.replaceChildren(...rows.map((r, i) => h('div', { class: 'jo' + (r.ask ? ' ask' : ''), role: 'option', id: 'jump-o' + i, 'aria-selected': String(i === at), 'aria-label': r.ask ? 'Ask: ' + r.ask : r.label, onpointerdown: (e) => { e.preventDefault(); go(r); } },
      icon(r.ask ? 'chat' : r.id === 'tracker' ? 'tracker' : placeIcon(r.id)), h('span', { class: 'jt' }, r.ask || r.label))));
    input.setAttribute('aria-activedescendant', rows.length ? 'jump-o' + at : '');
    list.querySelector('[aria-selected=true]')?.scrollIntoView?.({ block: 'nearest' });
  };
  input.addEventListener('input', () => { at = 0; paint(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (rows.length) { at = (at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length; paint(); } }
    else if (e.key === 'Enter') { e.preventDefault(); if (rows[at]) go(rows[at]); }
    else if (e.key === 'Escape') { if (!e.shiftKey) { e.preventDefault(); e.stopPropagation(); } closeJump(); }   // Shift+Escape goes on to Panic
  });
  jumpEl = h('div', { class: 'jump', id: 'jump', 'data-apd': 'jump', onpointerdown: (e) => { if (e.target === jumpEl) closeJump(); } },
    h('div', { class: 'jbox', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Jump' }, h('div', { class: 'jrow' }, icon('search'), input), list));
  jumpEl._back = document.activeElement;
  document.body.append(jumpEl); paint(); input.focus();
}
document.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || String(e.key).toLowerCase() !== 'k') return;
  if (jumpBlocked(document.activeElement)) return;   // he is writing in an approval card: the keys are his text's
  e.preventDefault(); openJump();
});
ui.openJump = openJump;

// ---------- Picks at first start: step two offers the role's three modules (ROLES[role].picks in home.js) as tick rows,
// each its name and its card line. Nothing is ticked for him; nothing switches on until he ticks and presses Save.
function pickRows(roleId) {
  const ids = Array.isArray(ROLES[roleId]?.picks) ? ROLES[roleId].picks : [];
  const mods = ids.map(id => state.modules.find(m => m.id === id)).filter(Boolean).slice(0, 3);
  if (!mods.length) return null;   // no picks for this role (or none of them in this build): the step is as before
  const rows = mods.map(m => {
    const cb = h('input', { type: 'checkbox', class: 'fs-sw', value: m.id, 'data-pick': m.id, checked: !!m.on, disabled: !!m.on, 'aria-label': m.name });
    // the name only, as the team rows: the card line is in the row's title
    return h('label', { class: 'fs-row fs-agent fs-pick', title: m.short || m.description || null }, h('span', { class: 'ti' }, icon(placeIcon(m.id))),
      h('span', { class: 'fs-l' }, m.name), m.on ? iconChip('check', 'On', 'live') : null, cb);
  });
  return { el: h('div', { class: 'fs-block', 'data-apd': 'first-picks' }, fsSection('store', 'For your work'), h('div', { class: 'fs-rows' }, rows)) };
}
async function switchPicks(el) {
  const ids = [...el.querySelectorAll('input[data-pick]')].filter(cb => cb.checked && !cb.disabled).map(cb => cb.value);
  const missed = [];
  for (const id of ids) { try { await api(`modules/${id}/on`, { method: 'POST' }); } catch (e) { missed.push(state.modules.find(m => m.id === id)?.name || id); } }
  if (missed.length) toast(`Not switched on: ${missed.join(', ')}. Switch them on in Settings › Modules.`, 'err', 9000);
  if (ids.length) { try { await refresh(); } catch {} }
}

// ---------- Set up again (Settings draws the row): the first-start steps for a desk that finished them. All data stays;
// each step saves only on its own button, Skip moves on, and Close (or Escape) saves nothing.
const setUp = { again: false };
const closeX = () => kit.btn(icon('close'), { kind: 'ghost sm ico', 'aria-label': 'Close', title: 'Close', 'data-apd': 'setup-close', onClick: closeSetUp });
function closeSetUp() { $('#onb').hidden = true; setUp.again = false; }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && setUp.again && !$('#onb').hidden) { e.preventDefault(); closeSetUp(); } });
export function setUpAgain() {
  if (!state.settings.onboarded) { $('#onb').hidden = false; return; }   // first start is not finished: it is still there
  setUp.again = true; firstLook();
  const card = $('#onb .card'); let pick = state.settings.role || null;
  // the row starts from what Settings holds, each saved value kept as chosen: Next sends only what he changes
  for (const k of Object.keys(place)) { place[k] = state.settings[k] || null; placeTouched[k] = !!state.settings[k]; }
  const tiles = Object.entries(ROLES).map(([id, r]) => h('button', { class: 'role', type: 'button', 'data-role': id, 'aria-pressed': String(id === pick), title: r.desc, onclick: () => { pick = id; for (const t of tiles) t.setAttribute('aria-pressed', String(t.dataset.role === pick)); } },
    h('span', { class: 'ti brand' }, icon(ROLE_ICONS[id] || 'spark')), h('span', { class: 'nm' }, r.name)));
  const err = h('p', { class: 'sub', role: 'status' });
  const next = kit.btn([icon('check'), 'Next'], { kind: 'tint', 'data-apd': 'setup-next', onClick: async () => {
    // the role and the place as now shown; only what differs from Settings is sent
    const body = Object.fromEntries(Object.entries(place).filter(([k, v]) => v && v !== state.settings[k]));
    try { if (pick !== (state.settings.role || null) || Object.keys(body).length) await applyRole(ui, pick, body); } catch (e) { err.textContent = 'That did not save: ' + e.message; return; }
    kit.setPrefs({ timeZone: state.settings.timeZone, locale: state.settings.locale, currency: state.settings.currency });
    firstStep(pick, { again: true });
  } });
  const skip = kit.btn('Skip', { kind: 'quiet', 'data-apd': 'setup-skip', onClick: () => firstStep(state.settings.role, { again: true }) });
  card.classList.remove('fs-two', 'step2'); card.classList.add('fs', 'fs-one', 'fs-again');
  card.replaceChildren(h('div', { class: 'fs-col' }, h('div', { class: 'fs-head' }, mark({ size: 36 }), h('h2', { id: 'onb-title-again' }, 'Set up again'), closeX()),
    fsSection('location', 'Where you are'), placeRow(), fsSection('grid', 'Your main use', USE_HELP), h('div', { class: 'roles', role: 'group' }, tiles), err, h('div', { class: 'fs-foot' }, skip, next)));
  $('#onb').hidden = false;
  asDialog(card, 'onb-title-again');
  (tiles.find(t => t.getAttribute('aria-pressed') === 'true') || tiles[0])?.focus({ preventScroll: true });
}
ui.setUpAgain = setUpAgain;

// ---------- state and live events
let onbWaits = false;   // first start not drawn yet: the desk started locked
async function refresh() {
  const s = await api('state');
  state.locked = !!s.locked;
  Object.assign(state, { settings: s.settings, security: s.security, panic: s.panic, modules: s.modules, agents: s.agents, jobs: s.jobs, pendingApprovals: keepTyped(s.pendingApprovals), tools: s.tools, version: s.version });
  kit.setPrefs({ timeZone: s.settings.timeZone, locale: s.settings.locale, currency: s.settings.currency });
  applyTheme(themeOf(s.settings, s.settings.theme));
  await refreshStopped();
  paintChrome();
  // first start is drawn from the real settings only: behind the lock the state holds no spend limits and no agents,
  // so a desk that started locked draws it once the lock opens
  if (onbWaits && !state.locked) { onbWaits = false; paintOnboarding(); }
}
function connect() {
  // an event stream cannot send a header, so this window's token goes in the address; its space's events only
  const es = new EventSource('/api/events' + (kit.session() ? '?session=' + encodeURIComponent(kit.session()) : ''));
  es.addEventListener('apd', (ev) => { let m = null; try { m = JSON.parse(ev.data); } catch { return; } if (m?.type) emitLocal(m.type, m.data || {}); });
  es.onerror = () => { /* the browser reconnects on its own */ };
  let opened = false; es.onopen = () => { if (opened) { loadDownloads(); loadJobs(); } opened = true; };   // events missed while away
}
globalOn('panic', (st) => { if (st && 'halted' in st) { state.panic = st; paintChrome(); if (!st.halted) refreshApprovals().catch(() => {}); } });
// an approval asked while the desk's window is in front opens its card at once (unless he has another pop-up open);
// the focus stays where the owner is typing
globalOn('approval', async (a) => {
  const asked = a?.status === 'pending';
  if (asked) toast(`Waiting for you: ${a.title}`);
  try { await refreshApprovals(); } catch { return; }
  if (asked && !document.hidden && !popKind() && state.pendingApprovals.some(x => x.id === a.id)) showApprovals(true);   // another pop-up he opened stays
});
globalOn('modules', async () => {
  loaded.clear(); await refresh(); bootModules();
  // Settings updates in place (its menu, the cards): the owner stays where he was, at the same scroll and focus
  const v = $('#view');
  if (state.route.page === 'settings' && typeof v?._onModules === 'function') { try { if (await v._onModules() !== 'render') return; } catch (e) { console.error(e); } }
  const m = ownerOf(state.route.page); if (state.route.page === 'settings' || (m && !m.on) || !m) render();
});
globalOn('agents', () => api('agents').then(r => { state.agents = r.agents; }).catch(() => {}));
globalOn('security', (s) => { if (s?.level) { state.security = s; paintChrome(); } });
globalOn('toast', (t) => toast(t.text || String(t), t.kind || ''));
globalOn('job', jobFinished);
globalOn('job', (j) => { mergeJob(tracked.jobs, j); paintTracker(); paintFoot(); });
globalOn('job', jobNeedsYou);
globalOn('chat', (d) => { trackWriting(writing, d); paintFoot(); });
globalOn('panic', (st) => { if (st?.halted) { writing.clear(); paintFoot(); } });
globalOn('update', (st) => { updateOk = updateReady(st); paintUpdate(); });
globalOn('downloads', ({ download, summary } = {}) => {
  if (download?.id) {
    const i = dls.list.findIndex(x => x.id === download.id); if (i >= 0) dls.list[i] = download; else dls.list.unshift(download);
    if (download.state === 'done' && !dls.told.has(download.id)) { dls.told.add(download.id); if (state.settings.notifications !== false) toast(`Downloaded: ${download.title}`, 'ok', 9000); }
    else if (OPEN_DL.has(download.state)) dls.told.delete(download.id);
  }
  if (summary) dls.summary = summary;
  paintDownloads(); paintFoot();
});
globalOn('settings', (ch) => { if (ch && 'online' in ch) { state.settings.online = ch.online; paintNet(); } });
globalOn('network', () => loadNet());
globalOn('modules', () => loadNet());

/** Modules whose manifest says "boot": true add something to every screen (Voice's mic button, the lock overlay).
 *  Their ui.js is loaded at start and whenever modules change; an exported boot(ui) is called once per load. */
async function bootModules() {
  for (const m of state.modules) if (m.on && m.hasUi && m.boot) { try { const mod = await moduleUi(m.id); if (typeof mod.boot === 'function' && !mod.__booted) { await mod.boot(ui); } } catch (e) { console.error('boot failed', m.id, e); } }
}
// ---------- Bench mode: tell the desk the owner is here (a click, a key, the page opened or shown), at most once a minute.
// The desk sees only its own window; it never looks at the rest of the PC.
let hereAt = 0;
function ownerHere() {
  if (document.hidden || !ui.moduleOn('bench')) return;
  const t = Date.now(); if (t - hereAt < 60000) return; hereAt = t;
  api('m/bench/seen', { method: 'POST' }).catch(() => {});
}
for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, ownerHere, { capture: true, passive: true });
document.addEventListener('visibilitychange', ownerHere);
globalOn('modules', () => { hereAt = 0; ownerHere(); });
ui.coreSettingsSections = coreSettingsSections;

// The desk opens for a person. In the open desk (one person, no PIN) the page is served with that person's token, so it
// boots straight away as before. Otherwise this window needs a token: if it holds a live one (this window, kept across a
// reload) it boots as that person; if not, the chooser asks who is at the desk.
async function startDesk() {
  const token = kit.session();
  let me = null;
  if (token) { try { me = await api('people/me'); } catch { me = null; } }
  if (!me) { kit.setSession(''); return showChooser(ui, { mode: 'enter' }); }
  kit.setSession(token);          // keep this window on this person across a reload
  state.me = me.person;
  if (me.theme === 'dark') applyTheme('dark');   // a light theme waits for the settings: it may be only the stored default
  takeEntryNotice();              // wrong tries or a PIN reset, told once on entry
  await boot();
}
/** The Agents module's display line (one helper for every page); the stored name stays when it cannot be read. */
let hireRoles = [];   // the roles to hire (modules/agents/ui-roles.js), for the first-start step
async function loadAgentLine() { try { const m = await import('/modules/agents/ui-roles.js'); setAgentLine(m.agentLine); hireRoles = m.HIRE_ROLES || []; } catch { /* the stored name shows */ } }
async function boot() {
  await Promise.all([refresh(), loadAgentLine()]);
  await refreshWho();
  if (state.locked) onbWaits = true; else paintOnboarding();
  // a country, currency, zone or style stored before that this computer cannot use was replaced at start: said once
  const healed = state.settings['ui.placeNotice'];
  if (healed) { setTimeout(() => toast(String(healed), '', 12000), 600); api('settings', { body: { 'ui.placeNotice': null } }).then(r => { state.settings = r.settings; }).catch(() => {}); }
  connect();
  loadDownloads(); loadNet({ calls: true }); loadJobs(); loadKeyDot();
  // the Network module's stored summary, read again now and then while the window is shown (a read on this PC, never a call out)
  setInterval(() => { if (!document.hidden && ui.moduleOn('network')) loadNet(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) loadNet(); });
  bootModules();
  import('/ui/rest.js').then(m => m.restWatch(ui)).catch(() => {});   // the rest screen's idle watch (the Clock unless Settings say Off or another)
  ownerHere();
  if (!location.hash) location.hash = '#/' + openingPlace(); else render();
}
await startDesk();
