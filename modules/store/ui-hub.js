// Settings › Modules › Browse skills: skills in the SKILL.md format from public sources. Every name, description and
// text here came from outside: it is shown as text (never as markup), and a skill is added only after the desk's check
// and the Admin's yes. Times are shown in the owner's zone (ui.fmt.when).
import { findingsView } from './ui-add.js';
const API = 'm/store/hub';
const SCROLL = { maxHeight: 'min(55vh, 560px)', overflowY: 'auto', paddingRight: '4px' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A calendar day (2026-12-08) as "8 Dec 2026": a date only, so no zone applies. */
const day = (d) => { const [y, m, n] = String(d).split('-').map(Number); return y && m && n ? `${n} ${MONTHS[m - 1]} ${y}` : String(d); };
const HTTP = { 401: 'it asked for a sign-in the desk does not have', 403: 'it refused the request', 404: 'the list is not there', 429: 'too many requests in a short time' };
/** An outside "(it said 401)" in plain words, kept next to the number so it can be checked. */
const plain = (line) => String(line || '').replace(/\(it said (\d{3})\)/, (m, n) => `(it said ${n}: ${HTTP[n] || (n >= 500 ? 'a fault on its side' : 'no list')})`);
/**
 * The line after a read: how many lists were read, and which were not and why, from the sources the desk sent back.
 * since is when this read started: a list read before it is said as kept from an earlier read, not as read now.
 */
export function readLine(sources, since) {
  const all = sources || []; const t0 = Date.parse(since) || 0;
  const ok = all.filter((s) => s.readAt && !s.error);
  const now = ok.filter((s) => Date.parse(s.readAt) >= t0).length;
  const bad = all.filter((s) => !ok.includes(s));
  const n = all.length; const lists = (k) => `${k} list${k === 1 ? '' : 's'}`;
  const head = !n ? 'There are no lists to read.' : !ok.length ? (n === 1 ? 'The list could not be read.' : `None of the ${lists(n)} could be read.`) : bad.length ? `${ok.length} of the ${lists(n)} ${ok.length === 1 ? 'is' : 'are'} read.` : n === 1 ? 'The list is read.' : `All ${lists(n)} are read.`;
  const kept = ok.length - now ? ` ${ok.length - now === ok.length ? (ok.length === 1 ? 'It was' : 'They were') : `${ok.length - now} of them ${ok.length - now === 1 ? 'was' : 'were'}`} read earlier today and kept.` : '';
  const why = new Map(); for (const s of bad) { const w = s.error ? plain(s.error) : 'It was not read yet.'; why.set(w, [...(why.get(w) || []), s.name]); }
  const notRead = [...why].map(([w, names]) => `Not read: ${names.join(', ')}. ${w}`).join(' ');
  return [head + kept, notRead].filter(Boolean).join(' ');
}
const CHANGE = { same: 'Same as at the source', changed: 'Changed at the source', gone: 'No longer at the source', unread: 'Could not be compared just now', off: 'Its source is switched off' };

/**
 * The Browse skills tab, drawn into el; find goes into bar, and Read again and Check changes into act (the head line,
 * beside the tabs). The board: what is read from the network and from where, in sight; tiles of what the desk counted;
 * the skills added; the community sources; then a card per skill (icon, name, Check, Details), grouped by source. What
 * is the same for a whole source (whose source it is) is said once in its heading; "not tried" once, under the top line.
 * How many lists were read is said once, by the tile; a list that was not read says why under its own heading.
 */
export async function renderHub(el, ui, { bar, act } = {}) {
  const { h, btn, toast, sw } = ui;
  let st = null; let reading = false;
  const said = h('p', { class: 'mst-said', 'aria-live': 'polite', 'data-hub-said': '' });
  const q = h('input', { type: 'search', placeholder: 'Find a skill', 'aria-label': 'Find a skill' });
  const list = h('div', { class: 'mst-groups', 'data-hub-list': '' });
  const top = h('div', { class: 'mst-line' });
  const tiles = h('div', { class: 'tilerow mst-tiles' });
  const ctl = h('div', { class: 'mst-act' });
  const community = h('div', { class: 'mst-com', 'data-hub-community': '' });
  const mine = h('div', { class: 'mst-req', 'data-hub-added': '' });
  // quiet: the line after a read stays for screen readers (and is announced), but is not shown: the tile and the
  // headings below already say it. Every other message (a check, a source added, a fault) is shown.
  const say = (t, quiet = false) => { said.textContent = t || ''; said.classList.toggle('vh', quiet); };

  async function load(read = false, force = false) {
    const since = new Date().toISOString();
    if (read) { reading = true; say(force ? 'Reading the lists again...' : 'Reading the lists...'); paint(); }
    try { st = read ? await ui.api(API + '/read', { body: { force } }) : await ui.api(API); say(read ? readLine(st.sources, since) : '', read); }
    catch (e) { say(e.message); }
    reading = false; paint();
  }
  const readWords = (s) => (s.readAt ? `List read ${ui.fmt.when(s.readAt)}` : 'List not read yet');
  const limitWords = (s) => (s.limitedUntil ? `${st.limitLine} Read the lists again after ${ui.fmt.when(s.limitedUntil)}.${st.token ? '' : ' A GitHub token, added with the other keys on the Models page, gives a higher allowance.'}` : s.error);
  const isAdded = (s, sk) => (st.added || []).some((a) => a.source === s.name && a.title === sk.title);

  // one row-shaped card per skill: icon, name, Added when it is, Check, and its "i"; the skill's own words, who said them
  // and what else came with it are in the sheet behind the "i"
  function skillCard(s, sk) {
    const added = isAdded(s, sk);
    const sheet = () => ui.sheet({ icon: 'cap', name: sk.title, state: null,
      facts: [['From', s.name], ['Licence', sk.licence ? `The skill says: ${sk.licence}` : null], ['Left out', sk.files ? `${sk.files} other file${sk.files === 1 ? '' : 's'} with it` : null], ['Added', added ? ui.chip('Added', { kind: 'live', icon: 'check' }) : null]],
      said: sk.description ? { text: sk.description, who: `Its description, from ${s.name}` } : null, why: sk.description ? null : 'Its description could not be read.' });
    return h('div', { class: 'mst-c mst-sk', 'data-hub-skill': '', 'data-face': '' },
      h('span', { class: 'ti brand' }, ui.icon('cap')),
      h('h3', { class: 'mst-nm' }, sk.title),
      added ? ui.chip('Added', { kind: 'live', dot: true }) : null,
      btn([ui.icon('eye'), h('span', null, 'Check')], { kind: 'ghost sm', 'aria-label': `Check ${sk.title}`, title: 'Reads and checks it; the Admin says yes before it is added', onClick: () => check(s, sk) }),
      ui.sheetButton(sk.title, sheet));
  }
  function paint() {
    if (!st) { list.replaceChildren(ui.empty(reading ? 'Reading the lists...' : 'The lists could not be shown just now.', 'cap')); return; }
    // what is fetched, and from where, in plain sight; the explanation behind the "i"
    const wheres = [...new Set(st.sources.map((s) => s.where).filter(Boolean))];
    top.replaceChildren(
      wheres.length ? ui.safety('Reads skill lists from ' + wheres.join(', '), 'slow', 'globe') : null,
      ui.safety('The Admin approves each skill', 'live', 'check'),
      st.notTried ? h('span', { class: 'mst-fact' }, ui.icon('info'), st.notTried) : null,
      ui.hint('Skills are instructions an agent reads, in the SKILL.md format many agent apps share. These lists come from the makers\' own public sources. Reading a list adds nothing: a skill is added only after the desk\'s check and the Admin\'s yes,.', { title: 'Skills' }));
    ctl.replaceChildren(
      btn([ui.icon('retry'), h('span', null, reading ? 'Reading...' : 'Read again')], { kind: 'quiet', disabled: reading, 'aria-label': 'Read the lists again', title: 'Read the lists again', onClick: () => load(true, true) }),
      btn([ui.icon('update'), h('span', null, 'Check changes')], { kind: 'quiet', disabled: reading, 'aria-label': 'Check for changes', title: 'Check for changes', onClick: changes }));
    const ok = st.sources.filter((s) => s.readAt && !s.error).length;
    tiles.replaceChildren(...[
      ui.tile({ icon: 'globe', value: st.sources.length ? `${ok} of ${st.sources.length}` : null, label: 'Lists read', tone: 'info' }),
      ui.tile({ icon: 'cap', value: st.sources.reduce((n, s) => n + s.skills.length, 0), label: 'Skills listed', tone: 'brand' }),
      ui.tile({ icon: 'check', value: (st.added || []).length, label: 'Skills added', tone: 'live' }),
    ].filter(Boolean));
    const text = q.value.trim().toLowerCase();
    list.replaceChildren(...st.sources.map((s) => {
      const shown = s.skills.filter((sk) => !text || (sk.title + ' ' + sk.description).toLowerCase().includes(text));
      const about = [s.trusted ? `${s.where}, the maker's own source.` : `${s.where}, a community source.`,
        s.licence ? `Licence, as the repository states it: ${s.licence}.` : s.kind === 'github' && s.readAt ? 'The repository states no licence at its top; a skill may name its own.' : null,
        readWords(s) + '.', s.words ? `In its own words: ${s.words}` : null,
        s.truncated ? 'GitHub sent only part of this list: the repository is large.' : null,
        s.capped ? `The source has more skills than the desk lists: the first ${s.skills.length} are shown.` : null].filter(Boolean).join(' ');
      // a list never read has no count: "0" would say it has no skills, which the desk did not say
      const n = s.readAt && s.skills.length ? s.skills.length : 0;
      return h('section', { class: 'mst-grp', 'data-hub-source': s.id },
        h('div', { class: 'mst-gh' }, h('h3', null, s.name), n ? h('span', { class: 'mst-n', 'aria-label': `${n} skills`, title: `${n} skills` }, String(n)) : null,
          h('span', { class: 'mst-fact' }, ui.icon(s.trusted ? 'shield' : 'users'), s.trusted ? 'The maker\'s own source' : 'A community source'), ui.hint(about, { title: s.name }),
          !s.trusted ? btn([ui.icon('close'), 'Take off the list'], { kind: 'quiet sm', onClick: () => drop(s) }) : null),
        s.error ? h('p', { class: 'mst-err', 'data-hub-error': '' }, ui.icon('warning'), h('span', null, limitWords(s))) : null,
        shown.length ? h('div', { class: 'mst-cards mst-skc' }, shown.slice(0, 60).map((sk) => skillCard(s, sk)))
          : text ? h('p', { class: 'mst-none' }, 'No skill here matches.') : s.error ? null : h('p', { class: 'mst-none' }, s.readAt ? 'No skill listed.' : 'Not read yet.'),
        shown.length > 60 ? h('p', { class: 'mst-none' }, `${shown.length - 60} more: type in Find a skill to narrow the list.`) : null);
    }));
    paintCommunity(); paintMine();
  }
  q.addEventListener('input', paint);

  function paintCommunity() {
    const c = st.community; const w = c.warning;
    const input = h('input', { type: 'text', placeholder: 'owner/name, or https://...', 'aria-label': 'A community source', title: 'A community source is a GitHub repository (owner/name), the address of one SKILL.md, or a site that lists its skills at /.well-known/skills/index.json.' });
    community.replaceChildren(...[   // replaceChildren prints a null as the text "null": the empty parts are left out
      h('div', { class: 'mst-gh' }, h('span', { class: 'ti brand' }, ui.icon('users')), h('h3', null, 'Community sources'),
        ui.safety(c.on ? 'On: every skill still checked' : 'Off until you switch them on', c.on ? 'slow' : 'live', c.on ? 'eye' : 'shield'),
        h('span', { class: 'grow' }),
        sw(c.on, c.on ? 'Switch community sources off' : 'Switch community sources on', async (on) => {
          if (on && !(await ui.confirm(h('div', { class: 'stack mst-dlg' }, h('p', null, w.text), h('p', { class: 'sub' }, `Source: ${w.source}, read on ${day(w.read)}.`), h('p', null, w.decision)), { title: 'Switch on community sources?', ok: 'Switch them on' }))) return false;
          try { const r = await ui.api(API + '/community', { body: { on } }); st = r; toast(r.message, 'ok'); paint(); } catch (e) { toast(e.message, 'err'); return false; }
        })),
      h('details', { class: 'mst-warn' }, h('summary', null, ui.icon('warning'), h('span', null, 'Harmful skills were reported')),
        h('p', { class: 'mst-fine', 'data-hub-warning': '' }, w.text, ' Source: ', h('a', { href: w.source, target: '_blank', rel: 'noopener noreferrer' }, 'Unit 42, Palo Alto Networks'), `, read on ${day(w.read)}. ${c.on ? 'You switched community sources on; switch them off here at any time.' : 'Community sources are off until you switch them on.'} ${w.decision}`)),
      c.on ? h('div', { class: 'mst-addsrc' }, input,
        btn([ui.icon('add'), 'Add this source'], { kind: 'ghost', onClick: async () => {
          say('Reading ' + input.value.trim() + '...');
          try { const r = await ui.api(API + '/sources', { body: { address: input.value } }); st = r; say(r.message); input.value = ''; paint(); } catch (e) { say(e.message); }
        } })) : null].filter(Boolean));
  }
  function paintMine() {
    mine.replaceChildren(...(st.added.length ? [h('div', { class: 'mst-gh' }, h('h3', null, 'Added from these sources'), h('span', { class: 'mst-n' }, String(st.added.length))), h('div', { class: 'mst-rows' }, ...st.added.map((a) => h('div', { class: 'mst-row', 'data-hub-mine': a.aid },
      h('span', { class: 'ti brand' }, ui.icon('cap')),
      h('div', { class: 'mst-rn' }, h('span', { class: 'nm' }, a.title), h('span', { class: 'mst-fine' }, [`From ${a.source}`, `added ${ui.fmt.when(a.addedAt)}`, a.updatedAt ? `updated ${ui.fmt.when(a.updatedAt)}` : null].filter(Boolean).join(' · '))),
      CHANGE[a.state] ? ui.chip(CHANGE[a.state], { kind: a.state === 'same' ? 'live' : a.state === 'changed' ? 'slow' : 'idle', dot: true }) : null,
      a.state === 'changed' ? btn([ui.icon('eye'), 'See the change'], { kind: 'ghost sm', onClick: () => update(a) }) : null)))] : []));
  }

  async function drop(s) { try { const r = await ui.api(`${API}/sources/${encodeURIComponent(s.id)}/drop`, { method: 'POST' }); st = r; say(r.message); paint(); } catch (e) { say(e.message); } }
  async function changes() { say('Comparing what you added with the sources...'); try { const r = await ui.api(API + '/changes', { method: 'POST' }); st = r; say(r.message); paint(); } catch (e) { say(e.message); } }
  async function check(s, sk) {
    say(`Reading ${sk.title} and checking it...`);
    let r; try { r = await ui.api(API + '/check', { body: { source: s.id, key: sk.key } }); } catch (e) { say(e.message); return; }
    say(''); showCheck(ui, r, after);
  }
  async function update(a) {
    say(`Reading the new version of ${a.title} and checking it...`);
    let r; try { r = await ui.api(`${API}/added/${encodeURIComponent(a.aid)}/update`, { method: 'POST' }); } catch (e) { say(e.message); return; }
    say(''); showCheck(ui, r, after);
  }
  const after = (m) => { if (m) say(m); };
  const find = h('label', { class: 'mst-find' }, ui.icon('search'), q);
  if (bar) { bar.replaceChildren(find); (act || bar).append(ctl); } else el.append(h('div', { class: 'mst-ctl' }, find, ctl));
  el.append(top, said, tiles, mine, community, list);
  await load();
  if (!st?.incognito && st?.sources.some((s) => !s.readAt || Date.now() - Date.parse(s.readAt) > 864e5)) await load(true);
  ui.on('store', (e) => { if (e?.hub) load(); });
}

/** The check of one skill: where it is from, the difference (for an update), every red and yellow line, the whole text. */
export function showCheck(ui, r, after) {
  const { h } = ui;
  const n = r.red || 0;
  const box = n ? h('input', { type: 'checkbox', 'data-accept-findings': '' }) : null;
  const body = h('div', { class: 'stack mst-dlg', style: SCROLL },
    h('h3', null, r.title || 'This skill'),
    h('p', { class: 'sub' }, [`From ${r.source}, ${r.where}${r.trusted ? ', the maker\'s own source' : ', a community source'}`, r.licence ? `licence of the repository: ${r.licence}` : null, r.skillLicence ? `the skill says of its licence: ${r.skillLicence}` : null, r.notTried].filter(Boolean).join(' · ') + '.'),
    r.diff ? h('div', { class: 'stack', 'data-hub-diff': '' }, h('span', { style: { fontWeight: '600' } }, 'What changed at the source: ' + r.diff.words),
      ...r.diff.added.map((l) => h('p', { class: 'sub', style: { margin: 0 } }, 'Added: ' + l)), ...r.diff.removed.map((l) => h('p', { class: 'sub', style: { margin: 0 } }, 'Taken out: ' + l))) : null,
    h('p', { class: 'sub' }, r.limit),
    findingsView(ui, r.findings),
    h('p', { class: 'sub' }, r.hiddenRemoved ? `${r.hiddenRemoved} hidden character${r.hiddenRemoved === 1 ? ' was' : 's were'} taken out.` : 'No hidden characters.'),
    r.leftOut.length ? h('p', { class: 'sub' }, 'Left out, never run: ' + r.leftOut.join(', ') + '.') : null,
    r.cut ? h('p', { class: 'sub' }, 'The text is longer than a skill holds; it is cut where the line above says.') : null,
    h('span', { style: { fontWeight: '600' } }, 'The whole text, as it would be added'),
    h('pre', { 'data-skill-text': '', style: { whiteSpace: 'pre-wrap', margin: 0, padding: '8px', background: 'var(--well)', borderRadius: '8px', fontSize: '12.5px' } }, r.body),
    h('p', { class: 'sub' }, r.honest));
  const actions = [{ label: 'Close', kind: 'quiet' }, { label: (r.updates ? 'Ask the Admin to update it' : 'Ask the Admin to add it') + (n ? ' anyway' : ''), kind: '', onClick: async () => {
    if (box && !box.checked) return false;
    try { const x = await ui.api(`${API}/checked/${encodeURIComponent(r.cid)}/ask`, { body: n ? { acceptFindings: n } : {} }); ui.toast(x.message, 'ok'); after?.(x.message); }
    catch (e) { ui.toast(e.message, 'err'); return false; }
  } }];
  const dlg = ui.modal({ title: r.updates ? 'The new version, checked' : 'The skill check', wide: true, body: h('div', { class: 'stack' }, body, box ? h('label', { class: 'row', style: { gap: '6px' } }, box, h('span', null, `I read the ${n} finding${n === 1 ? '' : 's'}`)) : null), actions });
  const go = box ? [...dlg.box.querySelectorAll('.row button')].pop() : null;
  if (go) { go.disabled = true; box.addEventListener('change', () => { go.disabled = !box.checked; }); }
}
