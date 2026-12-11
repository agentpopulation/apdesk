// Settings › Backup: back up, restore, activity log, updates and about.
import { restartHelp } from './ui-restart.js';
const CORE_WORDS = { settings: 'Settings', agents: 'Agents', jobs: 'Tasks and jobs', approvals: 'Approvals', activity: 'Activity log', secrets: 'Keys and logins', calls: 'Model calls', modules: 'Module switches', kv: 'Module settings', migrations: 'Database versions' };
const HOW = { level: 'allowed by the level', auto: 'auto-approved', 'owner approve': 'you approved', 'owner deny': 'you denied', owner: 'you', timeout: 'timed out', halted: 'stopped by Panic', aborted: 'cancelled' };
const ISO = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z/g;

function groupTables(tables, ui) {
  const groups = new Map();
  for (const t of tables) {
    const m = /^m_([a-z0-9]+)_/.exec(t.name);
    const label = m ? (ui.state.modules.find(x => x.id === m[1])?.name || m[1][0].toUpperCase() + m[1].slice(1)) : (CORE_WORDS[t.name] || t.name);
    const g = groups.get(label) || { label, backup: 0, now: 0 };
    g.backup += t.backup || 0; g.now += t.now || 0; groups.set(label, g);
  }
  return [...groups.values()].filter(g => g.backup || g.now).sort((a, b) => b.backup - a.backup);
}

async function waitForRestart(ui, note) {
  const t0 = Date.now(); let wentDown = false;
  for (;;) {
    await new Promise(r => setTimeout(r, 1000));
    let up = false;
    try { const r = await fetch('/api/panic', { cache: 'no-store' }); up = r.ok; } catch { up = false; }
    if (!up) wentDown = true;
    if (wentDown && up) { location.reload(); return; }
    if (Date.now() - t0 > 30000) { note.textContent = restartHelp(navigator.userAgentData?.platform || navigator.platform); return; }
  }
}

const CSS = ['apd-settings-sections-css', '/ui/pages/settings-sections.css'];
const say = (h, kind, ...kids) => h('div', { class: 'ss-say ' + kind, 'data-kind': kind }, ...kids);

function backupSection(el, ui) {
  const { h, api, card, btn, toast, fmt, empty, confirm, modal } = ui;
  ui.linkCss(...CSS);
  // with keys and logins: a switch that keeps the old checkbox's id and answers to .checked, as the button reads it
  const keys = ui.sw(false, 'Include keys', null, { id: 'bk-keys' });
  Object.defineProperty(keys, 'checked', { get: () => keys.getAttribute('aria-pressed') === 'true' });
  // the password seals this one backup; it is never kept here or on the desk, and is typed again to restore
  const pw = h('input', { type: 'password', id: 'bk-pass', autocomplete: 'new-password', placeholder: 'Password', 'aria-label': 'Password' });
  const pw2 = h('input', { type: 'password', id: 'bk-pass2', autocomplete: 'new-password', placeholder: 'Type it again', 'aria-label': 'Type the password again' });
  const listEl = h('div', { class: 'ss-list' }), status = h('span', { class: 'ss-status', role: 'status', 'aria-live': 'polite' });
  const file = h('input', { type: 'file', accept: '.zip,.sealed,application/zip', hidden: true, onchange: () => upload() });

  const paint = async () => {
    let d; try { d = await api('m/backup/list'); } catch (e) { listEl.replaceChildren(empty(e.message, 'warning')); return; }
    listEl.replaceChildren(...(d.items.length ? d.items.map(b => ui.formItem({ icon: 'archive', name: fmt.when(b.at),
      fact: `${fmt.bytes(b.size)} · ${b.sealed ? 'Sealed with your password' : 'No password: anyone with the file can read it'} · ${b.keys === false ? 'Keys not included' : b.keys ? 'Holds keys' : 'May hold keys'}${/before-restore/.test(b.name) ? ' · made before a restore' : /uploaded/.test(b.name) ? ' · uploaded' : ''}`,
      actions: [ui.iconBtn('download', 'Download', { kind: 'sm', onClick: () => download(b.name) }),
        ui.iconBtn('restore', 'Restore', { kind: 'sm danger', 'data-restore': b.name, onClick: () => restore(b) }),
        ui.iconBtn('delete', 'Delete', { kind: 'sm danger', onClick: async () => { if (!await confirm(`Delete the backup from ${fmt.when(b.at)}? This cannot be undone.`, { ok: 'Delete', kind: 'stop' })) return; try { await api('m/backup/' + encodeURIComponent(b.name), { method: 'DELETE' }); toast('Backup deleted', 'ok'); paint(); } catch (e) { toast(e.message, 'err'); } } })] }))
      : [empty('No backups yet', 'backup')]));
  };
  const download = async (name) => {
    try {
      const r = await api('m/backup/download/' + encodeURIComponent(name), { raw: true });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Download failed');
      const url = URL.createObjectURL(await r.blob());
      const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (e) { toast(e.message, 'err'); }
  };
  const upload = async () => {
    const f = file.files?.[0]; file.value = ''; if (!f) return;
    status.textContent = 'Checking the file…';
    try { const r = await api('m/backup/upload', { body: new Blob([f], { type: 'application/zip' }) }); status.textContent = ''; toast('The backup is in the list. Press Restore beside it.', 'ok'); await paint(); }
    catch (e) { status.textContent = ''; toast(e.message, 'err'); }
  };
  const askPassword = () => new Promise((resolve) => {
    const input = h('input', { type: 'password', id: 'bk-open-pass', autocomplete: 'off', 'aria-label': 'Password', style: { width: '100%' } });
    modal({ title: 'This backup is sealed', body: h('div', { class: 'stack' }, h('p', { class: 'sub' }, 'Type the password it was made with.'), input),
      actions: [{ label: 'Cancel', onClick: () => resolve(null) }, { label: 'Open', kind: '', onClick: () => resolve(input.value) }], onClose: () => resolve(null) });
    setTimeout(() => input.focus(), 30);
  });
  const restore = async (b) => {
    let password;
    if (b.sealed) { password = await askPassword(); if (!password) return; }
    let p; try { p = await api('m/backup/preview/' + encodeURIComponent(b.name), b.sealed ? { body: { password } } : {}); } catch (e) { return toast(e.message, 'err'); }
    const wipe = h('input', { type: 'checkbox', id: 'bk-wipe' });
    const trust = h('input', { type: 'checkbox', id: 'bk-trust' });
    const groups = groupTables(p.tables, ui);
    const sens = (p.sensitive || []).length ? h('div', { 'data-sensitive': '' }, ...p.sensitive.map(x => ui.line(x.what, x.detail))) : h('p', { class: 'sub' }, 'Nothing about model connections, folder access, allow-lists, accounts or agents\' instructions differs.');
    const origin = p.madeHere
      ? h('p', { class: 'sub', 'data-origin': 'here' }, `Made on this desk ${fmt.when(p.created)}${p.version ? ' by version ' + p.version : ''}. Everything below is replaced by what the backup holds. Your security level, spend limits and paid-model switch stay as they are now. ${p.includeKeys ? 'It holds keys and logins: they replace the ones here.' : 'It holds no keys or logins: the ones here are kept.'}`)
      : h('div', { class: 'card', 'data-origin': 'elsewhere', style: { borderColor: 'var(--warn)' } },
          h('b', null, 'This backup was not made on this desk'),
          h('p', { class: 'sub' }, 'It may come from another PC, or from someone else. Chats, leads, tasks, memory, files and other work come back. These stay as they are on this desk, because a backup from elsewhere could quietly change them: model connections (the router address, Ollama, other PCs), folders outside the workspace agents may open, allow-lists and accounts that reach people or the outside (Telegram, mail, social, connected tool servers, saved logins), module settings and switches, keys, and your agents\' instructions, tone, models and tools. Schedules arrive paused. Your security level and spend limits never change.'),
          h('label', { class: 'row' }, trust, 'Also bring these in: I trust where this backup came from'));
    const body = h('div', { class: 'stack' }, origin,
      ui.table([{ key: 'label', label: 'Part' }, { key: 'backup', label: 'In the backup' }, { key: 'now', label: 'On the desk now' }], groups),
      h('b', null, p.madeHere ? 'What changes in connections, access and agents' : 'What differs in connections, access and agents (held back unless you tick the box)'), sens,
      h('p', { class: 'sub' }, `Files: ${ui.plural(p.files.inBackup, 'file')} in the backup; ${p.files.replace === 1 ? '1 of them replaces a file' : `${p.files.replace} of them replace a file`} of the same name.`),
      p.files.extra.length ? h('label', { class: 'row' }, wipe, `Also move the ${p.files.extra.length === 1 ? 'one file that is' : `${p.files.extra.length} files that are`} not in the backup to the bin`) : null,
      h('p', { class: 'sub' }, 'A copy of the desk as it is now is made first. The desk restarts when the restore is done.'));
    modal({ title: 'Restore this backup?', body, wide: true, actions: [{ label: 'Cancel' }, { label: 'Restore', kind: 'stop', onClick: async () => {
      const note = h('p', { class: 'sub' }, 'Restoring…');
      modal({ title: 'Restoring', body: note });
      try {
        const r = await api('m/backup/restore/' + encodeURIComponent(b.name), { body: { wipeExtra: wipe.checked, previewId: p.previewId, trustAll: !p.madeHere && trust.checked, password } });
        note.textContent = `Restored ${ui.plural(r.files.copied, 'file')} into ${r.folder}${r.files.movedToBin ? ' and moved ' + r.files.movedToBin + ' to the bin' : ''}.${r.files.skippedLinks ? ` ${ui.plural(r.files.skippedLinks, 'file')} not written, because a link stands in ${r.files.skippedLinks === 1 ? 'its' : 'their'} place in your folder.` : ''}${r.heldBack?.length ? ' Kept as they were here: ' + r.heldBack.join('; ') + '.' : ''}${r.keysInBackup ? '' : ' Keys were not in this backup. Any key not already on this desk must be entered again.'} The desk is restarting; this page reloads by itself.`;
        waitForRestart(ui, note);
      } catch (e) { note.textContent = 'The restore did not happen: ' + e.message; }
      return false;        // keep the Restoring box open (the kit closes the host after onClick otherwise)
    } }] });
  };

  el.append(h('div', { class: 'ss-cols' }, card({ class: 'ss ss-bk' }, ui.formHead('backup', 'Back up', { more: 'One file with the database and your files folder (Settings › Files folder), kept in the backups folder outside your data folder. Agents\' browser profiles are never included.' }),
    ui.keep(ui.safety('Kept outside your data folder', 'live', 'shield')),
    ui.formRow('Password', 'Seals the whole backup: nothing in it can be read without the password. It is not kept anywhere; you type it again to restore. If it is lost, the backup cannot be opened.', h('span', { class: 'field' }, pw, pw2)),
    ui.formRow('Include keys', 'Put the saved keys and logins in the backup. Without them, a restore keeps the ones on the desk.', h('span', { class: 'field' }, keys)),
    h('p', { class: 'ss-sub' }, 'Keys need a password, so no one else can read them.'),
    ui.formRow('Restore from a file', 'A backup from another PC or a USB stick. It is checked before anything changes.', h('span', { class: 'field' }, file, btn([ui.icon('upload'), 'Choose a file'], { kind: 'ghost sm', onClick: () => file.click() }))),
    h('div', { class: 'ss-foot' }, status, h('span', { class: 'grow' }),
      btn([ui.icon('backup'), 'Back up now'], { id: 'bk-now', onClick: async (e) => { const b = e.currentTarget;
        if (keys.checked && !pw.value) { status.textContent = 'Keys need a password, so no one else can read them.'; pw.focus(); return; }
        if (pw.value !== pw2.value) { status.textContent = 'The two passwords are not the same.'; pw2.focus(); return; }
        b.disabled = true; status.textContent = 'Backing up…'; try { const r = await api('m/backup/now', { body: { includeKeys: keys.checked, ...(pw.value ? { password: pw.value } : {}) } }); pw.value = ''; pw2.value = ''; status.textContent = `Backup made (${fmt.bytes(r.size)}), with the files from ${r.folder}.`; toast(`Backup made (${fmt.bytes(r.size)})`, 'ok'); paint(); } catch (er) { status.textContent = ''; toast(er.message, 'err'); } finally { b.disabled = false; } } }))),
  card({ class: 'ss ss-bk' }, ui.formHead('archive', 'Your backups', { tone: 'info' }), ui.keep(ui.safety('Restore and Delete cannot be undone', 'stop')), listEl)));
  paint(); ui.on('backup', paint);
}

function activitySection(el, ui) {
  const { h, api, card, fmt, empty, btn } = ui;
  const q = h('input', { type: 'search', placeholder: 'Search the log', 'aria-label': 'Search the log' });
  const kind = h('select', { 'aria-label': 'Kind' }, [['', 'Everything'], ['decide', 'Approvals'], ['security', 'Security and spend'], ['panic', 'Panic'], ['backup', 'Backups']].map(([v, l]) => h('option', { value: v }, l)));
  const when = h('select', { 'aria-label': 'When' }, [['all', 'Any time'], ['1', 'Today'], ['7', 'Last 7 days'], ['30', 'Last 30 days']].map(([v, l]) => h('option', { value: v }, l)));
  const who = h('select', { 'aria-label': 'Who' }, h('option', { value: '' }, 'Anyone'));
  const out = h('div'); let items = [];
  const words = (x) => String(x.title || x.action).replace(ISO, (m) => fmt.when(m));
  const filtered = () => {
    const text = q.value.trim().toLowerCase(); const days = when.value === 'all' ? null : Number(when.value);
    const since = days ? (() => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (days - 1)); return d.getTime(); })() : 0;
    return items.filter(x => {
      if (since && new Date(x.at).getTime() < since) return false;
      if (who.value && (x.agent_id || 'you') !== who.value) return false;
      if (kind.value === 'decide' && !(x.how in HOW) ) return false;
      if (kind.value === 'decide' && (x.action.startsWith('security.') || x.action.startsWith('spend.') || x.action === 'panic' || x.action.startsWith('backup.'))) return false;
      if (kind.value === 'security' && !(x.action.startsWith('security.') || x.action.startsWith('spend.'))) return false;
      if (kind.value === 'panic' && x.action !== 'panic') return false;
      if (kind.value === 'backup' && !x.action.startsWith('backup.')) return false;
      if (text && !(words(x) + ' ' + (x.detail || '')).toLowerCase().includes(text)) return false;
      return true;
    });
  };
  const paintList = () => {
    const rows = filtered();
    out.replaceChildren(rows.length ? ui.table([
      { label: 'When', render: (x) => fmt.when(x.at) },
      { label: 'Who', render: (x) => x.agent_id ? ui.agentLine(x.agent_id) : 'You or the desk' },
      { label: 'What', render: (x) => h('span', null, words(x), x.detail ? h('span', { class: 'sub' }, ' · ' + String(x.detail).replace(ISO, (m) => fmt.when(m))) : null) },
      { label: 'How', render: (x) => HOW[x.how] || x.how || '' },
    ], rows.slice(0, 200)) : empty(items.length ? 'Nothing matches' : 'No activity yet', 'history'));
  };
  const load = async () => {
    try { items = (await api('activity')).items; } catch (e) { out.replaceChildren(empty(e.message, 'warning')); return; }
    const agents = [...new Set(items.map(x => x.agent_id).filter(Boolean))];
    who.replaceChildren(h('option', { value: '' }, 'Anyone'), h('option', { value: 'you' }, 'You or the desk'), ...agents.map(a => h('option', { value: a }, ui.agentLine(a))));
    paintList();
  };
  const csv = () => {
    const cell = (s) => '"' + String(s ?? '').replace(/"/g, '""') + '"';
    const text = ['When,Who,What,How,Detail', ...filtered().map(x => [fmt.when(x.at), x.agent_id ? ui.agentLine(x.agent_id) : 'You or the desk', words(x), HOW[x.how] || x.how || '', x.detail || ''].map(cell).join(','))].join('\r\n');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); const a = h('a', { href: url, download: 'activity.csv' }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  for (const c of [q, kind, when, who]) c.addEventListener('input', paintList);
  el.append(card({ class: 'ss ss-log' }, ui.formHead('history', 'Activity log', { tone: '', more: 'Every approval decision, Panic, and change to security, spend and backups. Times are in your time zone.', end: btn([ui.icon('download'), 'Save as CSV'], { kind: 'ghost sm', onClick: csv }) }),
    h('div', { class: 'ss-filters' }, q, kind, when, who), out));
  load(); ui.on('approval', load); ui.on('security', load); ui.on('panic', load); ui.on('backup', load);
}

// The Updates card: signed releases from GitHub (contracts/UPDATES.md). The desk does every check; this only shows it.
// Release notes are plain text: each line goes in as a text node, never as markup.
export async function updatesSection(el, ui) {
  const { h, api, card, btn, toast, fmt, empty, sw, seg } = ui;
  ui.linkCss?.(...CSS);
  const row = (label, more, ...right) => ui.formRow(label, more, ...right);
  const head = () => ui.formHead('update', 'Updates', { tone: 'info' });
  const box = card({ class: 'ss ss-upd', 'data-updates': '' }, head(), empty('Loading…', 'update'));
  el.append(box);
  const notes = (list) => list?.length ? h('ul', null, ...list.map(n => h('li', null, n))) : null;
  let waiting = false;
  const paint = (st) => {
    const built = st.installed.built ? `Built ${fmt.date(st.installed.built)}` : st.layout === 'git' ? 'A Git checkout' : 'A source copy';
    const busy = !!st.busy;
    const check = st.canCheck || busy ? btn([ui.icon('refresh'), st.busy === 'checking' ? 'Checking…' : 'Check for updates'], { kind: 'ghost sm', id: 'upd-check', disabled: busy, onClick: async (e) => { e.currentTarget.disabled = true; try { paint(await api('update/check', { body: {} })); } catch (er) { toast(er.message, 'err'); e.currentTarget.disabled = false; } } }) : null;
    const install = st.canInstall ? btn([ui.icon('download'), 'Update now'], { id: 'upd-install', onClick: async (e) => { e.currentTarget.disabled = true; try { paint(await api('update/install', { body: {} })); toast('Approve the update in the card at the top to go on.', 'ok'); } catch (er) { toast(er.message, 'err'); e.currentTarget.disabled = false; } } }) : null;
    const setUp = st.setUp && st.layout !== 'git';
    box.replaceChildren(...[head(),
      row('Installed version', built, h('span', { class: 'val' }, st.installed.version)),
      st.justUpdated ? h('div', { class: 'ss-say ok', 'data-kind': 'ok' }, h('b', null, ui.icon('check'), st.justUpdated.line), notes(st.justUpdated.notes)) : null,
      st.failed ? h('div', { class: 'ss-say warn', 'data-kind': 'warn' }, h('b', null, ui.icon('warning'), st.failed)) : null,
      h('div', { class: 'line', 'data-update-line': st.release && st.canInstall ? 'ready' : st.layout === 'git' ? 'git' : !st.setUp ? 'not-set-up' : '' },
        h('div', { class: 'lk' }, h('b', null, st.line)), st.checkedAt && !busy && st.canCheck ? h('span', { class: 'val', title: 'Checked' }, fmt.when(st.checkedAt)) : null,
        check || install ? h('span', { class: 'field' }, ...[check, install].filter(Boolean)) : null),
      st.note ? h('div', { class: 'ss-say warn', 'data-kind': 'warn' }, h('b', null, ui.icon('warning'), `Not installed: ${st.note}`)) : null,
      st.download && setUp ? h('p', { class: 'ss-sub', 'data-update-download': st.download.state }, st.download.line) : null,
      st.release && st.canInstall ? h('div', { 'data-update-notes': '' }, h('h4', null, `What is new in ${st.release.version}${st.release.channel === 'preview' ? ' (preview)' : ''}`), notes(st.release.notes),
        ui.keep(ui.safety('Backs up your data first, then restarts', 'live', 'shield'), ui.hint('Update now makes a backup of your data first, then puts the new version in place and restarts the desk. Your data, backups and keys stay as they are.', { title: 'Update now' }))) : null,
      st.backup ? h('p', { class: 'ss-sub' }, `Backup made first: ${st.backup}`) : null,
      setUp ? row('Check once a day', 'One quiet check a day while the desk is on and Online.', sw(st.daily, 'Check once a day', async (on) => { paint(await api('update/daily', { body: { on } })); })) : null,
      setUp ? ui.keep(ui.safety('Nothing about you is sent', 'live', 'shield')) : null,
      setUp ? row('Download in background', 'When a new version is found, download it and check it, so it is ready. It shows in Downloads. Installing still asks you.', sw(st.background, 'Download updates in the background', async (on) => { paint(await api('update/background', { body: { on } })); })) : null,
      setUp && seg ? row('Versions', 'Stable is for everyday use. Preview also gets test versions before they are stable.', seg(['Stable', 'Preview'], st.channel === 'preview' ? 1 : 0, async (_, i) => { try { paint(await api('update/channel', { body: { channel: i ? 'preview' : 'stable' } })); } catch (er) { toast(er.message, 'err'); } })) : null].filter(Boolean));
    if (st.busy === 'restarting' && !waiting) { waiting = true; const n = h('p', { class: 'ss-sub' }, 'The desk is restarting; this page reloads by itself.'); box.append(n); waitForRestart(ui, n); }
  };
  try { paint(await api('update')); } catch (e) { box.replaceChildren(head(), empty(e.message, 'warning')); return; }
  ui.on('update', (st) => { if (st?.installed) paint(st); });
  // the background download moves in the downloads service; the card asks again when it changes state
  let lastDl = null;
  ui.on('downloads', async (e) => { const d = e?.download; if (d?.kind !== 'desk-update' || d.state === lastDl) return; lastDl = d.state; try { paint(await api('update')); } catch {} });
}

async function aboutSection(el, ui) {
  const { h, api, card, empty } = ui;
  const head = () => ui.formHead('info', 'About', { tone: '' });
  const box = card({ class: 'ss ss-about' }, head(), empty('Loading…', 'info'));
  el.append(box);
  let a; try { a = await api('m/backup/about'); } catch (e) { box.replaceChildren(head(), empty(e.message, 'warning')); return; }
  const mono = (t) => h('span', { class: 'val ss-path' }, t);
  box.replaceChildren(head(),
    ui.formRow('Version', 'AP Desk (Agent Population Desk)', h('span', { class: 'val' }, a.version)),
    ui.formRow('Your data', 'The database and the workspace, in the data folder of the desk. Backups are kept beside it, outside the data folder.'),
    h('details', { 'data-details': 'folders' }, h('summary', null, 'Details'),
      ui.formRow('Your data', 'The database and the workspace', mono(a.folders.data)),
      ui.formRow('Backups', 'Outside the data folder', mono(a.folders.backups)),
      ui.formRow('Installed in', null, mono(a.folders.install))),
    h('details', null, h('summary', null, 'The folders of the desk'), ...a.layout.map(([n, d]) => ui.formRow(n, d))),
    a.attribution ? h('details', null, h('summary', null, 'Licences and credits'), ui.md(a.attribution)) : null);
}

// Settings › Files folder: the folder in full, and the owner's choice of another folder on this PC.
function folderSection(el, ui) {
  const { h, api, card, btn, toast, fmt, empty } = ui;
  ui.linkCss(...CSS);
  const mono = (t) => h('div', { class: 'ss-path', 'data-folder-path': '' }, t);
  const head = () => ui.formHead('folder', 'Saved files', { more: 'Every report, table, draft and document the desk or your agents save goes into this folder.' });
  const box = card({ class: 'ss ss-folder', 'data-folder': '' }, head(), empty('Loading…', 'folder'));
  el.append(box);
  const input = h('input', { type: 'text', id: 'wf-path', 'aria-label': 'Folder path', spellcheck: 'false' });
  const result = h('div', { 'aria-live': 'polite' });
  let st = null;

  // the AI space card above (app/ui/pages/space.js) names the agents' folder; when it is this same folder its path is not
  // printed twice. Read from that card, so nothing is asked of the desk again.
  const aiFolder = () => document.querySelector('[data-space][data-ai-folder]')?.dataset.aiFolder || null;
  const where = () => {
    const same = aiFolder() === st.folder;
    return h('div', { class: 'line ss-where' + (same ? ' same' : '') }, h('div', { class: 'lk' }, h('b', null, st.chosen && !st.missing ? 'A folder you chose' : 'The desk\'s own folder')),
      h('span', { class: 'field' }, same ? h('span', { class: 'val ss-same', title: st.folder }, 'Same as Agents\' files') : mono(st.folder), h('span', { class: 'val ss-count' }, `${ui.plural(st.files, 'file')}, ${fmt.bytes(st.bytes)}`)));
  };
  const onAi = () => { if (!box.isConnected) return document.removeEventListener('apd-ai-folder', onAi); const w = box.querySelector('.ss-where'); if (st && w) w.replaceWith(where()); };
  document.addEventListener('apd-ai-folder', onAi);
  const paint = async () => {
    try { st = await api('m/backup/folder'); } catch (e) { box.replaceChildren(head(), empty(e.message, 'warning')); return; }
    input.placeholder = st.suggest;
    box.replaceChildren(...[head(),
      ui.keep(ui.safety('Backups include this folder', 'live', 'backup')),
      where(),
      st.missing ? say(h, 'warn', h('b', null, ui.icon('warning'), 'The folder you chose cannot be reached right now'), h('p', { class: 'ss-sub' }, 'Maybe its drive is not plugged in. Until it is back, files are saved in the desk\'s own folder above. Once it is back, restart the desk.')) : null,
      h('div', { class: 'line ss-move' }, h('div', { class: 'lk' }, h('b', null, 'Another folder'), ui.hint('Write the whole path. A folder that does not exist yet is made. Each person on this PC chooses their own.', { title: 'Another folder' })),
        h('span', { class: 'field' }, input, btn([ui.icon('search'), 'Check this folder'], { kind: 'ghost sm', id: 'wf-check', onClick: () => check(false) }))),
      st.chosen ? ui.formRow('The desk\'s own folder', null, btn([ui.icon('undo'), 'Use the desk\'s own folder'], { kind: 'ghost sm', onClick: () => { input.value = st.appFolder; check(false); } })) : null,
      result].filter(Boolean));   // replaceChildren would write a null as the word "null"
  };

  const check = async (confirmNetwork) => {
    const p = input.value.trim();
    if (!p) { result.replaceChildren(say(h, 'warn', h('b', null, ui.icon('warning'), 'Write the folder path first.'))); input.focus(); return; }
    result.replaceChildren(h('p', { class: 'ss-sub' }, 'Checking the folder…'));
    let c; try { c = await api('m/backup/folder/check', { body: { path: p, confirmNetwork } }); } catch (e) { result.replaceChildren(say(h, 'warn', h('b', null, ui.icon('warning'), e.message))); return; }
    if (!c.ok) {
      const ok = c.network ? h('label', { class: 'row', style: { gap: '6px' } }, h('input', { type: 'checkbox', onchange: (e) => { if (e.target.checked) check(true); } }), 'I understand') : null;
      result.replaceChildren(say(h, 'warn', h('b', null, ui.icon('warning'), 'This folder cannot be used'), h('p', { class: 'ss-sub' }, c.reason), ok));
      return;
    }
    if (c.same) { result.replaceChildren(say(h, 'ok', h('b', null, ui.icon('check'), 'Your files are already saved there. Nothing to change.'))); return; }
    const go = (copy) => btn(copy ? [ui.icon('copy'), 'Copy and switch'] : [ui.icon('switch'), 'Switch only'], { kind: copy ? '' : 'ghost', 'data-switch': copy ? 'copy' : 'plain', title: copy ? 'Copy my files there and switch' : 'Switch without copying', onClick: (e) => doSwitch(c.path, copy, confirmNetwork, e.currentTarget) });
    result.replaceChildren(say(h, 'ok', h('b', null, ui.icon('check'), 'This folder can be used', ui.hint(`${c.exists ? 'It is there already.' : 'It will be made.'} Copy: every file is copied and checked (count and sizes) before the switch. If anything does not match, nothing changes. Switch only: the new folder starts empty and your old files stay where they are.`, { title: 'This folder' })), mono(c.path),
      ui.keep(ui.safety('Stops running jobs, then restarts the desk', 'slow', 'warning'), ui.safety('Nothing is deleted', 'live', 'shield')),
      h('p', { class: 'ss-sub' }, `Your files now in ${st.folder} stay there as they are.`),
      h('div', { class: 'row' }, go(true), go(false))));
  };

  const doSwitch = async (target, copy, confirmNetwork, b) => {
    for (const x of result.querySelectorAll('button')) x.disabled = true;
    const note = h('p', { class: 'ss-sub' }, copy ? 'Copying and checking your files…' : 'Switching…');
    result.append(note);
    try {
      const r = await api('m/backup/folder/switch', { body: { path: target, copy, confirmNetwork } });
      if (r.unchanged) { note.textContent = 'Your files are already saved there. Nothing changed.'; return; }
      result.replaceChildren(say(h, 'ok', h('b', null, ui.icon('check'), 'Saved. Your files now go to'), mono(r.folder),
        h('p', { class: 'ss-sub' }, `${r.copied ? `${ui.plural(r.copied.files, 'file')} (${fmt.bytes(r.copied.bytes)}) copied and checked. ` : 'Nothing was copied. '}${r.copied?.links ? `${ui.plural(r.copied.links, 'link')} to other places ${r.copied.links === 1 ? 'was' : 'were'} not copied: links are never followed. ` : ''}The old folder is still at ${r.old}; delete it yourself once you are sure you do not need it.${r.jobsStopped ? ` ${ui.plural(r.jobsStopped, 'job')} stopped.` : ''}`),
        note));
      note.textContent = 'The desk is restarting; this page reloads by itself.';
      toast('Folder changed. The desk is restarting.', 'ok');
      waitForRestart(ui, note);
    } catch (e) {
      note.textContent = 'Nothing changed: ' + e.message;
      for (const x of result.querySelectorAll('button')) x.disabled = false;
    }
  };
  paint();
}

export const settings = {
  folder: { title: 'Files folder', render(el, ui) { folderSection(el, ui); } },
  backup: { title: 'Backup', async render(el, ui) { backupSection(el, ui); activitySection(el, ui); await updatesSection(el, ui); await aboutSection(el, ui); } },
};
