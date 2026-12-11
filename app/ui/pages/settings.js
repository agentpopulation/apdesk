// Settings frame, owned by the shell. Core sections live here; a module's ui.js `settings` export adds sections or
// replaces a core one with the same id (the Safety, Backup, Store, Vault and other modules do that).
import { ROLES, customTag } from '/ui/pages/home.js';
import { arrangeMenu, cleanMenu, movePlace, firstPlace, MENU_KEY, NAME_MAX, ALWAYS_SHOWN } from '/ui/menus.js';
import { peopleSettings } from '/ui/people.js';
import { spaceCard } from '/ui/pages/space.js';
import { restCard } from '/ui/rest.js';
import { ICONS } from '/ui/icons.js';

export const ABOUT_MAX = 600;
export const ABOUT_HELP = 'What you sell, who buys it, and where. Your agents use this for leads, drafts and research.';

const ORDER = ['general', 'appearance', 'people', 'menu', 'security', 'phone', 'modules', 'accounts', 'keys', 'channels', 'payments', 'network', 'memory', 'folder', 'backup'];
const TITLES = { general: 'General', appearance: 'Appearance', people: 'People', menu: 'Menu', security: 'Security', phone: 'Phone approvals', modules: 'Modules', accounts: 'Lock', keys: 'Keys and logins', channels: 'Channels and mail', payments: 'Payments', network: 'Network', memory: 'Memory', folder: 'Files folder', backup: 'Backup' };
// A section's title in the head and the side list is at most 3 words. Where a module's own name for its section is
// longer, a short one is shown and the long one stays the side-list button's hover text and spoken name.
const SHORT = { folder: 'Files folder', phone: 'Phone approvals' };
/** The module that adds a section (its module.json lists it), switched on or off; null when no module adds it. */
// What you mainly use the desk for: the roles of Home, and Developer and Researcher where Home has not added them yet.
// A role renames some places and changes the suggestions; it switches nothing off.
const roleList = () => Object.entries({ ...ROLES, ...Object.fromEntries([['developer', { name: 'Developer' }], ['researcher', { name: 'Researcher' }]].filter(([id]) => !ROLES[id])) });
const ownerOf = (ui, id) => ui.state.modules.find(m => (m.settings || []).some(s => s.id === id)) || null;

/** The desk's address with a Copy button: the same words in General and under Show code. */
export function copyButton(ui, text, label = 'Copy') {
  const words = (w) => [ui.icon('copy'), w];
  const b = ui.btn(words(label), { kind: 'ghost sm', 'aria-label': 'Copy the address', onClick: async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch {
      try { const t = ui.h('textarea', { style: { position: 'fixed', opacity: '0' } }); t.value = text; document.body.append(t); t.select(); ok = document.execCommand('copy'); t.remove(); } catch {}
    }
    b.replaceChildren(...words(ok ? 'Copied' : 'Select and copy it')); setTimeout(() => { b.replaceChildren(...words(label)); }, 2000);
  } });
  return b;
}
// ---- the parts of a Settings section (the look is in settings.css, every rule under .view.stg)
/** A card's head: its icon in a small tile, its title, and an "i" when the title alone does not say what the card does. */
export const cardHead = (ui, name, title, { tone = 'brand', more, end } = {}) => ui.h('div', { class: 'stg-ch' },
  ui.h('span', { class: 'ti ' + tone }, ui.icon(name)), ui.h('h3', null, title), more ? ui.hint(more, { title }) : null, end ? ui.h('span', { class: 'grow' }) : null, end || null);
/** A row: the label on the left (with an "i" only where the label does not explain the effect), the control on the right. */
export const row = (ui, label, more, ...right) => ui.h('div', { class: 'line' }, ui.h('div', { class: 'lk' }, ui.h('b', null, label), more ? ui.hint(more, { title: label }) : null), ...right);
/** A line that stays in sight under the rows of a card: what leaves the PC, what is kept private, what cannot be undone. */
const keep = (ui, ...lines) => ui.h('div', { class: 'stg-keep' }, ...lines);

// ---- where you are: a country, a currency, a time zone and a number and date style are picked from what this computer
// knows, never typed, so no value can be saved that would break the times and amounts on screen. The desk checks again.
const COMMON_CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'CNY', 'CAD', 'AUD', 'CHF', 'INR', 'BRL', 'KRW', 'MXN', 'SGD', 'AED', 'ZAR', 'SEK'];
const STYLES = ['en-US', 'en-GB', 'en-CA', 'en-AU', 'en-NZ', 'en-IE', 'en-ZA', 'en-SG', 'en-IN', 'de-DE', 'de-CH', 'fr-FR', 'fr-CA', 'es-ES', 'es-MX', 'es-AR', 'it-IT', 'pt-BR', 'pt-PT', 'nl-NL', 'sv-SE', 'nb-NO', 'da-DK', 'fi-FI', 'pl-PL', 'cs-CZ', 'tr-TR', 'ru-RU', 'uk-UA', 'el-GR', 'he-IL', 'ar-EG', 'hi-IN', 'bn-IN', 'ta-IN', 'ja-JP', 'ko-KR', 'zh-CN', 'zh-TW', 'th-TH', 'vi-VN', 'id-ID', 'ms-MY'];
const NOT_COUNTRIES = new Set(['EU', 'EZ', 'UN', 'QO', 'XA', 'XB', 'ZZ']);
/** False for an old code that now stands for another country (DY is BJ, Benin): it would list a country twice. */
const ownCode = (c) => { try { return new Intl.Locale('und-' + c).region === c; } catch { return false; } };
const names = (type) => { try { return new Intl.DisplayNames([navigator.language || 'en'], { type, fallback: 'none' }); } catch { return null; } };
const sample = new Date(2026, 10, 22, 14, 5);
// Some browsers still list a time zone under its old name (Asia/Calcutta, Europe/Kiev); the list shows and saves the
// name in use today, and the desk accepts both.
const OLD_ZONES = { 'Europe/Kiev': 'Europe/Kyiv', 'Asia/Calcutta': 'Asia/Kolkata', 'Asia/Saigon': 'Asia/Ho_Chi_Minh', 'Asia/Katmandu': 'Asia/Kathmandu', 'Asia/Rangoon': 'Asia/Yangon', 'America/Godthab': 'America/Nuuk', 'Atlantic/Faeroe': 'Atlantic/Faroe', 'Pacific/Truk': 'Pacific/Chuuk', 'Pacific/Ponape': 'Pacific/Pohnpei', 'Pacific/Enderbury': 'Pacific/Kanton' };
export const modernZone = (z) => OLD_ZONES[z] || z;
// A zone is named after one city; these big cities share a zone with it, so typing them finds it too.
const MORE_CITIES = { 'Asia/Shanghai': 'Beijing Shenzhen Guangzhou', 'America/New_York': 'Boston Washington Miami Atlanta Philadelphia', 'America/Chicago': 'Houston Dallas Austin', 'America/Los_Angeles': 'San Francisco Seattle San Diego', 'America/Denver': 'Salt Lake City', 'Europe/Berlin': 'Munich Hamburg Frankfurt Cologne', 'Europe/Rome': 'Milan Naples', 'Europe/Zurich': 'Geneva Basel', 'Europe/Madrid': 'Barcelona Valencia', 'Europe/Paris': 'Lyon Marseille', 'Europe/London': 'Manchester Birmingham Edinburgh', 'Asia/Karachi': 'Lahore Islamabad', 'Asia/Kolkata': 'Mumbai Delhi Bengaluru Chennai', 'Asia/Dubai': 'Abu Dhabi Sharjah', 'Asia/Riyadh': 'Jeddah Mecca', 'Africa/Lagos': 'Abuja', 'Africa/Johannesburg': 'Cape Town Durban Pretoria', 'Australia/Sydney': 'Canberra', 'Asia/Tokyo': 'Osaka Kyoto', 'America/Sao_Paulo': 'Rio de Janeiro Brasilia', 'America/Toronto': 'Ottawa Montreal', 'Asia/Jakarta': 'Bandung Surabaya', 'Asia/Ho_Chi_Minh': 'Hanoi Saigon', 'Europe/Istanbul': 'Ankara Izmir', 'Asia/Kathmandu': 'Pokhara' };
let zoneLands = null;
/** zone -> the countries it is used in, from the browser's own list of each country's zones */
const zoneCountries = () => {
  if (zoneLands) return zoneLands;
  zoneLands = new Map(); const dn = names('region'); const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (const a of L) for (const b of L) {
    const c = a + b; if (NOT_COUNTRIES.has(c) || !ownCode(c)) continue;
    let zs = null; try { const l = new Intl.Locale('und-' + c); zs = l.getTimeZones?.() || l.timeZones; } catch {}
    const n = zs && dn?.of(c); if (!n || n === c) continue;
    for (const z of zs) { const m = modernZone(z); zoneLands.set(m, [...(zoneLands.get(m) || []), n]); }
  }
  return zoneLands;
};
/** The choices for one place setting: [value, label] pairs, the one in use always among them. */
export function placeOptions(key, current) {
  const has = (list, v) => v && !list.some(x => x[0] === v) ? [[v, v], ...list] : list;
  if (key === 'country') {
    const dn = names('region'), out = [];
    const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    for (const a of L) for (const b of L) { const c = a + b; const n = !NOT_COUNTRIES.has(c) && ownCode(c) && dn?.of(c); if (n && n !== c) out.push([c, n]); }
    return has(out.sort((x, y) => x[1].localeCompare(y[1])), current);
  }
  if (key === 'currency') {
    const dn = names('currency'); const all = (() => { try { return Intl.supportedValuesOf('currency'); } catch { return COMMON_CURRENCIES; } })();
    const label = (c) => { const n = dn?.of(c); return n && n !== c ? `${n} (${c})` : c; };
    const common = COMMON_CURRENCIES.filter(c => all.includes(c)).map(c => [c, label(c)]);
    const rest = all.filter(c => !COMMON_CURRENCIES.includes(c)).map(c => [c, label(c)]).sort((x, y) => x[1].localeCompare(y[1]));
    return has([...common, ...rest], current);
  }
  if (key === 'timeZone') {
    const all = (() => { try { return Intl.supportedValuesOf('timeZone'); } catch { return []; } })();
    const lands = zoneCountries();
    const zones = [...new Set(['UTC', ...all.filter(z => z !== 'UTC')].map(modernZone))];
    // [value, label, more words that find it]: "Europe/Berlin · Germany", found by Berlin, Germany, Munich or Hamburg
    return has(zones.map(z => { const c = lands.get(z) || []; return [z, z.replace(/_/g, ' ') + (c.length ? ' · ' + c.join(', ') : ''), MORE_CITIES[z] || '']; }), current && modernZone(current));
  }
  if (key === 'locale') {
    const dn = names('language'), mine = (() => { try { return Intl.DateTimeFormat().resolvedOptions().locale; } catch { return ''; } })();
    const list = [...new Set([current, mine, ...STYLES].filter(Boolean))];
    return list.map(l => { let ex = ''; try { ex = sample.toLocaleString(l, { dateStyle: 'short', timeStyle: 'short' }) + ' · ' + (1234.5).toLocaleString(l); } catch { return null; } const n = dn?.of(l); return [l, `${n && n !== l ? n : l}: ${ex}`]; }).filter(Boolean);
  }
  return has([], current);
}
const PLACE_NAMES = { country: 'Country', currency: 'Currency', timeZone: 'Time zone', locale: 'Number and date style' };
/** A choice for one place setting. The time zone list has a box above it that narrows it as you type ("London", "New York"). */
export function placeChoice(ui, key, current, onPick) {
  const { h } = ui;
  if (key === 'timeZone' && current) current = modernZone(current);
  const opts = placeOptions(key, current);
  const sel = h('select', { 'data-key': key, 'aria-label': PLACE_NAMES[key], onchange: (e) => onPick(e.target.value, e.target) });
  const fill = (q = '') => {
    const want = q.trim().toLowerCase().replace(/\s+/g, ' ');
    const words = ([v, n, more = '']) => `${v.replace(/_/g, ' ')} ${n} ${more}`.toLowerCase();
    // a whole-word match comes first: "Niger" lists Niger before Nigeria
    const esc = want.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&');
    const whole = (o) => new RegExp('(^|[\\s/,·(])' + esc + '($|[\\s/,·)])').test(words(o));
    const shown = want ? opts.filter(o => o[0] === sel.value || words(o).includes(want)).sort((a, b) => whole(b) - whole(a)) : opts;
    const keep = sel.value || current;
    sel.replaceChildren(...shown.map(([v, n]) => h('option', { value: v, selected: v === keep }, n)));
  };
  fill();
  if (key !== 'timeZone') return sel;
  const find = h('input', { type: 'search', placeholder: 'Find a city', 'aria-label': 'Find a time zone', class: 'tzfind', oninput: (e) => fill(e.target.value) });
  return h('span', { class: 'tzpick' }, find, sel);
}

const ADDRESS_HELP = 'Open this address in Chrome or Edge on this PC. To keep it handy, install it as an app from the browser\'s menu.';
const addressLine = (ui) => row(ui, 'Address', ADDRESS_HELP,
  ui.h('span', { class: 'field' }, ui.h('code', { class: 'val', id: 'desk-address' }, location.origin), copyButton(ui, location.origin)));

/** Settings › Security: the code that opens the desk in another browser, shown for 60 seconds in this window only. */
export function pairCard(ui) {
  const { h, api, card, btn } = ui;
  const box = h('div', { id: 'pair-code', 'aria-live': 'polite' });
  let timer = null;
  const hide = () => { clearInterval(timer); timer = null; box.replaceChildren(); show.hidden = false; };
  const show = btn('Show code', { kind: 'ghost sm', onClick: async () => {
    try {
      const r = await api('security/pair-code', { method: 'POST' });
      const end = Date.now() + (r.seconds || 60) * 1000; const count = h('span', { class: 'sub' });
      const tick = () => { const left = Math.ceil((end - Date.now()) / 1000); if (left <= 0) return hide(); count.textContent = `Hidden again in ${left} s.`; };
      show.hidden = true;
      box.replaceChildren(h('div', { class: 'paircode' },
        h('div', null, h('span', { class: 'sub' }, 'Code'), h('b', { class: 'code' }, `${r.code.slice(0, 3)} ${r.code.slice(3)}`)),
        h('div', null, h('span', { class: 'sub' }, 'Address'), h('span', { class: 'row', style: { gap: '6px' } }, h('code', null, r.address), copyButton(ui, r.address))),
        h('p', { class: 'sub' }, 'Open the address in the other browser on this PC and type the code there.'),
        h('div', { class: 'row' }, count, h('span', { class: 'grow' }), btn('Hide', { kind: 'ghost sm', onClick: hide }))));
      tick(); timer = setInterval(tick, 1000);
    } catch (e) { box.replaceChildren(h('p', { class: 'sub' }, e.message)); }
  } });
  ui.onLeave(() => clearInterval(timer));
  return card({ 'data-apd': 'pair' }, row(ui, 'Open the desk in another browser', 'A browser that has not opened this desk before asks for a six-digit code. It is shown here, for one minute.', show), box);
}

// The security levels: a name and one line each, in sight; the full words of Open behind the "i" of the card.
const LEVELS = [['open', 'Open', 'Free in the workspace; sends still ask'], ['careful', 'Careful', 'Asks once per job before acting'], ['strict', 'Strict', 'Asks before every change']];
const LEVELS_HELP = 'Open: agents work freely in the workspace. Sending to a person, adding a module, changes to your customer records, repeating schedules, standing instructions and spending over your limit still ask. Careful: agents ask once per job before writing files or acting in the browser. Strict: agents ask before every action that changes anything.';
// what a recent decision was, said once as a chip; a module's own entry is named by the module, never by its id
const HOW = { 'owner approve': ['Approved', 'live'], 'owner deny': ['Denied', 'stop'], owner: ['By you', 'plain'], 'owner switch': ['By you', 'plain'], dismissed: ['Dismissed', 'idle'],
  desk: ['By the desk', 'plain'], Admin: ['By the Admin', 'plain'], level: ['By your level', 'plain'], auto: ['Auto-approved', 'plain'], incognito: ['Incognito', 'plain'], halted: ['Stopped by Panic', 'idle'], expired: ['Expired', 'idle'] };

export const coreSettingsSections = {
  general: { title: 'General', sub: 'Saved as you leave each field.', subId: 'saves-note', render(el, ui) {
    const { h, api, card } = ui; const s = ui.state.settings;
    // Every field here saves by itself when the owner leaves it (or presses Enter): the shared saved mark beside it says
    // "Saving…", then shows a drawn tick ("Saved"), or a cross with the reason, and the field gets its old value back.
    const save = async (patch, mark, field, old) => {
      const run = async () => { const r = await api('settings', { body: patch }); ui.state.settings = r.settings; ui.setPrefs(r.settings); await ui.refresh(); if (r.notice) ui.toast(r.notice, '', 9000); };
      if (mark) return mark.run(run, { field, old });
      try { await run(); return true; } catch (e) { ui.toast(e.message, 'err'); return false; }
    };
    const mark = () => ui.savedMark();
    const was = (key) => ui.state.settings[key] ?? '';
    const text = (key, ph) => { const m = mark(); return h('span', { class: 'field' }, h('input', { type: 'text', value: s[key] ?? '', placeholder: ph, 'data-key': key, 'aria-label': ph, onchange: (e) => save({ [key]: e.target.value }, m, e.target, was(key)) }), m); };
    const place = (key) => { const m = mark(); return h('span', { class: 'field' }, placeChoice(ui, key, s[key], (v, field) => save({ [key]: v }, m, field, was(key))), m); };
    const roleMark = mark();
    const roleSel = h('select', { 'aria-label': 'What you mainly use the desk for', onchange: async (e) => { if (await save({ role: e.target.value || null, onboarded: true }, roleMark, e.target, was('role'))) setTimeout(() => location.reload(), 700); } }, h('option', { value: '' }, 'Everything'), roleList().map(([id, r]) => h('option', { value: id, selected: s.role === id }, r.name)));
    const notifyOn = s.notifications !== false;
    const canAsk = typeof Notification !== 'undefined';
    const notifyMark = mark();
    // a save that fails puts the switch back (sw does that when the handler answers false)
    const notifySw = ui.sw(notifyOn, 'Job done notices', async (on) => { if (!await save({ notifications: on }, notifyMark)) return false; if (on && canAsk && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch {} } });
    // the browser's answer, said once as a short chip on the row; the full sentence is in the row's "i"
    const [permChip, permKind, perm] = !canAsk ? ['Not in this browser', 'idle', 'This browser has no desktop notifications.']
      : Notification.permission === 'granted' ? ['Allowed', 'live', 'Desktop notifications are allowed.']
      : Notification.permission === 'denied' ? ['Blocked by browser', 'slow', 'This browser blocks desktop notifications; the notice and count still show.']
      : ['Not asked yet', 'idle', 'Switch it on to allow desktop notifications.'];
    const permEl = ui.chip(permChip, { kind: permKind, icon: 'bell' }); permEl.dataset.apd = 'notify-perm'; permEl.title = perm;
    // "What you do": the owner's own words about his business, for leads, drafts and research. Up to 600 characters.
    const aboutMark = mark();
    const about = h('textarea', { id: 'about', rows: 3, maxlength: String(ABOUT_MAX), placeholder: 'For example: Payroll software for small firms. HR heads buy it, in our region.', 'aria-label': 'What you do', onchange: (e) => save({ 'business.about': e.target.value }, aboutMark, e.target, was('business.about')) });
    about.value = s['business.about'] || '';
    const aboutBox = h('div', { class: 'line about' }, h('div', { class: 'lk' }, h('b', null, 'What you do'), ui.hint(ABOUT_HELP, { title: 'What you do' })), h('span', { class: 'field' }, about, aboutMark));
    // how long answers should be: kept by the Chat module (its own routes), saved on change like the fields above
    const lengthLine = () => { const m = mark(); const sel = h('select', { id: 'answer-length', 'aria-label': 'How long answers should be', disabled: true, onchange: (e) => { const t = e.target; m.run(() => api('m/chat/answer-length', { method: 'PUT', body: { value: t.value || null } }).then(() => { t._old = t.value; }), { field: t, old: t._old ?? '' }); } }, [['…', 'Reading…'], ['', 'Not chosen'], ['short', 'Short'], ['detailed', 'Detailed']].map(([v, n]) => h('option', { value: v, hidden: v === '…' }, n))); sel.value = '…';
      // the Chat module answers this; while it is slow the field says so and the rest of the page is already there
      api('m/chat/answer-length').then(r => { sel.value = r.value || ''; sel._old = sel.value; }).catch(() => { sel.value = ''; m.textContent = 'Could not read it now'; m.className = 'saved'; }).finally(() => { sel.disabled = false; }); return row(ui, 'Answer length', null, h('span', { class: 'field' }, sel, m)); };
    const you = card({ 'data-apd': 'set-you' }, cardHead(ui, 'user', 'You'),
      row(ui, 'Name', null, text('ownerName', 'Your name')),
      row(ui, 'Business', null, text('companyName', 'Business name')),
      row(ui, 'Main use', 'What you mainly use the desk for. It renames some places and changes the suggestions.', h('span', { class: 'field' }, roleSel, roleMark)),
      ui.moduleOn('chat') ? lengthLine() : null);
    // Set up again: the shell's first start once more; no row when the shell has no such step
    import('/ui/shell.js').then(sh => { if (typeof sh?.setUpAgain === 'function') you.append(row(ui, 'Set up again', null, ui.btn([ui.icon('refresh'), 'Start'], { kind: 'ghost sm', 'data-apd': 'set-up-again', onClick: () => sh.setUpAgain() }))); }).catch(() => {});
    const where = card({ 'data-apd': 'set-where' }, cardHead(ui, 'location', 'Where you are', { tone: 'info' }),
      row(ui, 'Country', null, place('country')), row(ui, 'Currency', null, place('currency')), row(ui, 'Time zone', null, place('timeZone')), row(ui, 'Date and number', null, place('locale')));
    const desk = card({ 'data-apd': 'set-desk' }, cardHead(ui, 'chip', 'This desk', { tone: '', more: 'Agent Population Desk. Find us as @agentpopulation on X.' }),
      row(ui, 'Top bar name', null, text('appName', 'AP Desk')), aboutBox, addressLine(ui),
      keep(ui, ui.safety('Opens only on this PC', 'slow', 'lock')),
      row(ui, 'Job done notices', 'A notice and a menu count when a job finishes, and a desktop notification while the window is behind. ' + perm, h('span', { class: 'field' }, permEl, notifySw, notifyMark)));
    // You and This desk side by side, ending on one edge; Where you are under both, its four lists two by two
    el.append(h('div', { class: 'stg-cols' }, you, desk, where));
  } },
  appearance: { title: 'Appearance', render(el, ui) {
    const { h, card, seg } = ui;
    const m = ui.savedMark();
    el.append(card({ class: 'stg-look' }, h('h3', null, 'Look'), row(ui, 'Theme', null, h('span', { class: 'field' }, seg(['White', 'Black'], document.documentElement.dataset.theme === 'dark' ? 1 : 0, (_, i) => m.run(() => ui.setTheme(i === 1))), m)),
      row(ui, 'Window', 'The desk always fills the window.', h('span', { class: 'val' }, 'Full window'))), restCard(ui));
  } },
  people: { title: 'People', render(el, ui) { return peopleSettings(el, ui); } },
  menu: { title: 'Menu', render(el, ui) {
    const { h, btn, sw, card } = ui;
    const mark = ui.savedMark();
    const rows = h('div', { class: 'mrows', role: 'list', 'aria-label': 'Menu places' });
    const firstSel = h('select', { id: 'menu-first', 'aria-label': 'The place that opens first' });
    const now = () => cleanMenu(ui.state.settings[MENU_KEY]);
    const save = async (menu, what = 'Saved') => {
      const ok = await mark.run(() => ui.saveMenu(menu), { word: what });
      paint(); return ok;
    };
    // a new order keeps the places of switched-off modules where the owner put them (they come back there)
    const withOrder = (ids) => { const m = now(); return { ...m, order: [...ids, ...m.order.filter(x => !ids.includes(x))] }; };
    let dragId = null;
    const paint = () => {
      const m = now(); const places = arrangeMenu(ui.menuPlaces(), m); const ids = places.map(x => x.id);
      const move = (id, to) => save(withOrder(movePlace(ids, id, to)));
      // the rows are drawn again after a move: the keyboard stays on the same place's arrow (or its other one at an end)
      const refocus = (id, dir) => { const b = (d) => rows.querySelector(`[data-place="${CSS.escape(id)}"] button[data-dir="${d}"]`); const x = b(dir); (x && !x.disabled ? x : b(dir === 'up' ? 'down' : 'up'))?.focus(); };
      const arrow = (dir, it, disabled) => { const label = `Move ${it.label} ${dir}`; return h('button', { type: 'button', class: 'ib sm', 'aria-label': label, title: label, 'data-dir': dir, disabled, onclick: async () => { await move(it.id, dir === 'up' ? -1 : 1); refocus(it.id, dir); } }, ui.arrowIcon(dir)); };
      rows.replaceChildren(...places.map((it, i) => {
        const name = h('input', { type: 'text', value: it.renamed ? it.label : '', placeholder: it.defaultLabel, maxlength: String(NAME_MAX), 'aria-label': `Name for ${it.defaultLabel}`, 'data-place-name': it.id,
          onchange: (e) => { const names = { ...now().names }; const v = e.target.value.trim(); if (v && v !== it.defaultLabel) names[it.id] = v; else delete names[it.id]; save({ ...now(), names }); } });
        const keepOn = ALWAYS_SHOWN.includes(it.id);
        const shown = keepOn ? h('span', { class: 'sub mkeep' }, ui.icon('pin'), 'Always shown') : sw(!it.hidden, `Show ${it.label} in the menu`, (on) => { const hidden = now().hidden.filter(x => x !== it.id); if (!on) hidden.push(it.id); return save({ ...now(), hidden }); }, { 'data-place-shown': it.id });
        const row = h('div', { class: 'mrow' + (it.hidden ? ' off' : ''), role: 'listitem', draggable: 'true', 'data-place': it.id },
          h('span', { class: 'grip', 'aria-hidden': 'true', title: 'Drag to move' }, ui.gripIcon()), name, customTag(h, ui.state.modules.find(x => x.id === it.module)), h('span', { class: 'grow' }),
          h('span', { class: 'mbtns' }, arrow('up', it, i === 0), arrow('down', it, i === places.length - 1)), h('span', { class: 'mslot' }, shown));
        row.addEventListener('dragstart', (e) => { dragId = it.id; row.classList.add('drag'); try { e.dataTransfer.setData('text/plain', it.id); e.dataTransfer.effectAllowed = 'move'; } catch {} });
        row.addEventListener('dragend', () => { dragId = null; row.classList.remove('drag'); });
        row.addEventListener('dragover', (e) => { if (dragId && dragId !== it.id) { e.preventDefault(); } });
        row.addEventListener('drop', (e) => { e.preventDefault(); const from = dragId || e.dataTransfer?.getData('text/plain'); if (!from || from === it.id) return; const r = row.getBoundingClientRect(); move(from, e.clientY > r.top + r.height / 2 ? { after: it.id } : { before: it.id }); });
        return row;
      }));
      const opens = firstPlace(ui.menuPlaces(), m);
      firstSel.replaceChildren(...places.filter(x => !x.hidden).map(x => h('option', { value: x.id, selected: x.id === opens }, x.label)));
    };
    firstSel.onchange = (e) => save({ ...now(), first: e.target.value });
    el.append(card({ class: 'stg-menu' }, cardHead(ui, 'sort', 'Top menu', { more: 'Rename, move, hide or show the places in the top menu. Drag a row, or use the arrows.', end: mark }),
      keep(ui, ui.safety('Roles and permissions stay the same', 'live', 'shield')),
      rows, row(ui, 'Opens first', null, h('span', { class: 'field' }, firstSel)),
      h('div', { class: 'row stg-foot' }, h('span', { class: 'grow' }), btn([ui.icon('undo'), 'Reset menu'], { kind: 'ghost sm', id: 'menu-reset', 'aria-label': 'Reset to the default menu', onClick: () => save(null, 'The default menu is back') }))));
    paint(); ui.on('modules', () => setTimeout(paint, 0));
  } },
  security: { title: 'Security', render(el, ui) {
    const { h, api, card, btn, toast, fmt, empty } = ui;
    const levels = h('div', { class: 'levels', role: 'group', 'aria-label': 'Security level' }), auto = h('div'), pending = h('div'), log = h('div', { class: 'stg-log' });
    const paint = async () => {
      const sec = ui.state.security;
      levels.replaceChildren(...LEVELS.map(([id, name, desc]) => h('button', { class: 'level', type: 'button', 'aria-pressed': String(sec.level === id), onclick: async () => { try { await ui.setLevel(id); paint(); } catch (e) { toast(e.message, 'err'); } } },
        h('span', { class: 'lv-mark', 'aria-hidden': 'true' }, sec.level === id ? ui.icon('check') : null), h('b', null, name), h('span', null, desc))));
      const until = sec.autoApproveUntil;
      // said once: while it is on, the chip says until when; while it is off, the Off choice is the one pressed
      auto.replaceChildren(...[row(ui, 'Auto-approve', 'Turn it on for a while when you trust the job in hand. ' + (sec.windowNever || 'It never covers sending to a person or spending over your limits.'),
        h('span', { class: 'field' }, until ? ui.chip(`On until ${fmt.when(until)}`, { kind: 'slow', dot: true }) : null,
          ...[['Off', 0], ['15 minutes', 15], ['1 hour', 60], ['Today', 'today']].map(([label, w]) => btn(label, { kind: 'ghost sm', 'aria-pressed': w === 0 ? String(!until) : null, onClick: async () => { try { await ui.setAutoApprove(w); paint(); } catch (e) { toast(e.message, 'err'); } } })))),
        until ? keep(ui, ui.safety('Sends and overspending still ask', 'live', 'shield')) : null].filter(Boolean));
      pending.replaceChildren(...(ui.state.pendingApprovals.length ? ui.state.pendingApprovals.map(ui.approvalCard) : [empty('Nothing is waiting for you.', 'check')]));
      // a known way is said in words, a module by its name; anything else is left out, never printed as it is stored
      const how = (x) => { const k = HOW[x.how]; if (k) return ui.chip(k[0], { kind: k[1] }); const m = ui.state.modules.find(mm => mm.id === x.how); return m ? ui.chip(m.name, { kind: 'plain' }) : null; };
      try { const a = await api('activity'); log.replaceChildren(...(a.items.length ? a.items.slice(0, 40).map(x => h('div', { class: 'line lg' }, h('div', { class: 'lk' }, h('span', { class: 'nm' }, x.title || 'A step'), x.agent_id ? h('span', { class: 'stg-who' }, ui.agentLine(x.agent_id)) : null), how(x), h('span', { class: 'val' }, fmt.when(x.at)))) : [empty('No activity yet.', 'clock')])); } catch (e) { log.replaceChildren(empty('The recent decisions could not be shown: ' + ui.plainError(e))); }
    };
    const kept = h('div');   // where his saved keys are kept (GET /api/security keysKept): one row, the full line behind the "i"
    // a key store that does not open here (a data folder from another PC): Start fresh drops only the keys it cannot open
    const startFresh = async () => {
      if (!(await ui.confirm(h('div', null, h('p', { class: 'sub' }, 'The saved keys in this data folder go: this PC cannot open them. Everything else stays. Folder from this PC? Restart the desk first.'), ui.mark('undo', 'Cannot be undone')), { ok: 'Start fresh', kind: 'stop', title: 'Start fresh with keys?' }))) return;
      try { await api('security/keys-fresh', { method: 'POST' }); showKept(); toast('Saved keys removed. Add new ones under Models.', 'ok'); } catch (e) { toast(ui.plainError(e), 'err'); }
    };
    const closed = (line) => /did not open/.test(line);
    const showKept = () => api('security').then(r => { if (r?.keysKept) kept.replaceChildren(row(ui, 'Your keys', r.keysKept, closed(r.keysKept) ? ui.chip('Key store did not open', { kind: 'slow', icon: 'lock' }) : ui.chip('Kept on this PC', { kind: 'idle', icon: 'lock' }),
      closed(r.keysKept) ? btn([ui.icon('refresh'), 'Start fresh'], { kind: 'ghost sm', 'data-apd': 'keys-fresh', onClick: startFresh }) : null), closed(r.keysKept) ? keep(ui, ui.mark('undo', 'Start fresh cannot be undone')) : ''); }).catch(() => {});
    showKept();
    el.append(card(cardHead(ui, 'shield', 'Security level', { more: LEVELS_HELP }), keep(ui, ui.safety('Changed only here, never by chat', 'live', 'shield')), levels, kept),
      card(auto), card(cardHead(ui, 'wait', 'Waiting for you', { tone: 'slow' }), pending), card(cardHead(ui, 'clock', 'Recent decisions', { tone: '' }), log));
    paint(); ui.on('approval', paint); ui.on('security', paint);
  } },
  modules: { title: 'Modules', render(el, ui) {
    const { h, api, card, sw, toast } = ui;
    const list = h('div', { class: 'stg-mods' });
    // the modules a person can switch on, or that are on: a shelved module is not listed
    const paint = () => list.replaceChildren(...ui.state.modules.filter(m => m.custom || m.kind === 'core' || m.kind === 'switch-on').map(m => h('div', { class: 'line', 'data-card': m.id }, h('span', { class: 'ti' }, ui.icon('grid')),
      h('div', { class: 'lk' }, h('b', null, `${m.number ?? ''} ${m.name}`.trim()), customTag(h, m), m.description ? ui.hint(m.description, { title: m.name }) : null),
      m.error ? ui.chip(m.error, { kind: 'stop' }) : null,
      m.kind === 'core' ? ui.chip('Core', { kind: 'idle', icon: 'lock' }) : sw(m.on, m.name, async (on) => { await api(`modules/${m.id}/${on ? 'on' : 'off'}`, { method: 'POST' }); await ui.refresh(); toast(`${m.name} is ${on ? 'on' : 'off'}`, 'ok'); paint(); }, { 'data-module': m.id }))));
    el.append(card(cardHead(ui, 'grid', 'Modules', { more: 'Core modules stay on. Switch the others on when you want them.' }), list));
    paint(); ui.on('modules', async () => { await ui.refresh(); paint(); });
  } },
};

// One icon per section in the side list and beside the title. A section a module adds that is not named here shows the
// settings icon.
const SECTION_ICONS = { general: 'user', appearance: 'sun', people: 'users', menu: 'sort', security: 'shield', phone: 'phone', modules: 'grid', accounts: 'lock', keys: 'key', channels: 'mail', payments: 'coins', network: 'online', memory: 'memory', folder: 'folder', backup: 'backup', reading: 'globe', playbooks: 'playbooks', scorecard: 'scorecard', meetings: 'meetings', bench: 'bed', mail: 'mail', social: 'share', voice: 'mic' };
export const sectionIcon = (id) => { const n = SECTION_ICONS[id]; return ICONS[n] ? n : 'settings'; };
const CSS_ID = 'apd-settings-css';

export async function settingsPage(el, ui) {
  const { h } = ui;
  // the page's own look, linked once; every rule in it sits under .view.stg
  if (!document.getElementById(CSS_ID)) document.head.append(Object.assign(document.createElement('link'), { id: CSS_ID, rel: 'stylesheet', href: '/ui/pages/settings.css' }));
  el.classList.add('scroll', 'stg');
  // sections: core, then every on module's `settings` export (same id replaces the core one)
  const collect = async () => {
    const sections = { ...coreSettingsSections };
    // a custom module never takes a section of the desk or of a module that comes with it, on or off (Payments starts off),
    // and a custom section named like one of the desk's says whose it is ("Security · Spend helper")
    const own = ui.state.modules.filter(x => !x.custom);
    const taken = new Set([...Object.keys(coreSettingsSections), ...own.flatMap(x => (x.settings || []).map(s => s.id))]);
    const deskTitles = new Set([...Object.values(TITLES), ...Object.values(coreSettingsSections).map(c => c.title), ...own.flatMap(x => (x.settings || []).map(s => s.label))].filter(Boolean).map(t => String(t).trim().toLowerCase()));
    for (const m of [...own, ...ui.state.modules.filter(x => x.custom)]) {
      if (!m.on || !m.hasUi || !(m.settings || []).length) continue;
      const mod = await ui.moduleUi(m.id);
      // the owner's own name for the place wins (Settings › Menu rename), so the side list and heading follow a rename
      for (const s of m.settings) if (mod.settings?.[s.id]) {
        if (m.custom && (taken.has(s.id) || sections[s.id])) continue;
        const named = s.label || mod.settings[s.id].title;
        sections[s.id] = { title: ui.label(s.id, m.custom && deskTitles.has(String(named || '').trim().toLowerCase()) ? `${named} · ${String(m.name).replace(/[\u0000-\u001F\u007F-\u009F\p{Cf}]/gu, '')}` : named), render: mod.settings[s.id].render, module: m.id };
      }
    }
    return sections;
  };
  let sections = await collect();
  const want = ui.state.route.parts[0] || 'general';
  // the owner's own name for a place wins; then a short title; then the name the module gives its section. Never the id.
  const fullOf = (id) => ui.label(id, null) || sections[id]?.title || ownerOf(ui, id)?.settings.find(s => s.id === id)?.label || TITLES[id] || ownerOf(ui, id)?.name || 'Settings';
  const titleOf = (id) => ui.label(id, null) || SHORT[id] || fullOf(id);
  // the side list: one icon and the name per section; at narrow widths a row of icon tabs (settings.css)
  const menu = h('nav', { class: 'stg-nav', 'aria-label': 'Settings sections' }), body = h('div', { class: 'stack stg-body' });
  const core = coreSettingsSections[want];
  const head = h('div', { class: 'stg-head' }, h('span', { class: 'ti brand' }, ui.icon(sectionIcon(want))), h('div', { class: 't' }, h('h2', { class: 'ptitle' }, titleOf(want)),
    core?.sub && sections[want] === core ? h('p', { class: 'psub', id: core.subId || null }, core.sub) : null));
  el.append(h('div', { class: 'stg-wrap' }, menu, h('div', { class: 'stg-main' }, head, body)));
  const paintMenu = () => {
    const ids = [...ORDER, ...Object.keys(sections).filter(k => !ORDER.includes(k))];
    menu.replaceChildren(h('h2', { class: 'stg-title' }, 'Settings'), ...ids.map(id => h('button', { type: 'button', class: 'nav', 'data-section': id, title: fullOf(id), 'aria-current': id === want ? 'page' : null, onclick: () => ui.go('settings', id) }, ui.icon(sectionIcon(id)), h('span', { class: 'nm' }, titleOf(id)))));
    requestAnimationFrame(showCurrent);
  };
  // the open section stays in view in the side list: as a row of tabs (narrow panes) it is scrolled into the row; as a
  // column it is scrolled back into the list once the keyboard has left it
  const showCurrent = () => {
    const cur = menu.querySelector('[aria-current]'); if (!cur) return;
    const m = menu.getBoundingClientRect(), c = cur.getBoundingClientRect();
    if (menu.scrollWidth > menu.clientWidth + 1) menu.scrollLeft += c.left - m.left - 8;
    else if (menu.scrollHeight > menu.clientHeight + 1 && (c.top < m.top || c.bottom > m.bottom)) menu.scrollTop = cur === menu.querySelector('.nav') ? 0 : menu.scrollTop + (c.top < m.top ? c.top - m.top - 8 : c.bottom - m.bottom + 8);
  };
  menu.addEventListener('focusout', (e) => { if (!menu.contains(e.relatedTarget)) showCurrent(); });
  paintMenu();
  const shownBy = sections[want]?.module || (sections[want] ? 'core' : null);
  // A module switched on or off: the menu is redrawn in place and the section on screen stays (its own listener
  // updates its cards). Only when the section on screen changes hands is it drawn again.
  el._onModules = async () => {
    sections = await collect();
    const now = sections[want]?.module || (sections[want] ? 'core' : null);
    if (now !== shownBy) return 'render';
    paintMenu(); return 'kept';
  };
  const sec = sections[want];
  if (sec) await sec.render(body, ui);
  else {
    const m = ownerOf(ui, want);
    body.append(h('div', { class: 'card stg-off' }, ui.empty(m ? (m.on ? `${m.name} is on but has not added its settings.` : `${m.name} is switched off. Switch it on in Modules to use this.`) : 'This part is not installed.', m && !m.on ? 'plug' : 'info'),
      m && !m.on && m.kind !== 'core' ? ui.btn([ui.icon('plug'), `Switch on ${m.name}`], { onClick: async () => { try { await ui.api(`modules/${m.id}/on`, { method: 'POST' }); await ui.refresh(); ui.render(); } catch (e) { ui.toast(e.message, 'err'); } } }) : null));
  }
  // Where your files are saved: AI space on this PC comes first, whoever draws the rest of the section (Backup on or off)
  if (want === 'folder') body.prepend(spaceCard(ui));
  // Security: the code for another browser, whoever draws the rest of the section
  if (want === 'security') { const c = pairCard(ui); body.children[1] ? body.insertBefore(c, body.children[1]) : body.append(c); }   // under the security level
  // the update dot in the top bar: #/settings/backup?at=updates opens at the Updates card
  if (ui.state.route.params.at === 'updates') body.querySelector('[data-updates]')?.scrollIntoView({ block: 'start' });
  // #/settings/modules?module=network: straight to that module's card, its switch focused
  const target = ui.state.route.params.module;
  if (target) {
    const card = body.querySelector(`[data-card="${CSS.escape(target)}"]`);
    if (card) { card.scrollIntoView({ block: 'center' }); (card.querySelector('[data-module]') || card.querySelector('[data-details]') || card).focus({ preventScroll: true }); card.classList.add('flash'); setTimeout(() => card.classList.remove('flash'), 1600); }
  }
}
