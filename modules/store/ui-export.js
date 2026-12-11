// Export a module (a custom one, or one that comes with the desk as it is now): the files that go in the zip, what is left out, and what the scan found, before it is saved.
// A saved key found in a file needs its own tick. The server refuses the save without it too (export-routes.js).
const API = 'm/store/';
const SCROLL = { maxHeight: 'min(58vh, 600px)', overflowY: 'auto', paddingRight: '4px' };
const WARN = { color: 'var(--warn)' };
// the same words as export-routes.js SCAN_LIMITS (that file is not served to the page; a test keeps them equal)
const SCAN_LIMITS = 'The scan looks for each saved key and password exactly as saved. It does not see one split up, in other capitals or encoded, or a Vault password while the Vault is locked.';

/** The scan's hits as plain lines, with the ticks they need. -> { el, ready() } */
export function scanView(ui, hits, onChange) {
  const { h } = ui;
  if (!hits) return { el: h('p', { class: 'sub', 'data-scan': 'off' }, 'The Store is off, so the text was not scanned for your saved keys.'), ready: () => true };
  // what the scan cannot see is said every time, found or not (the server's words, export-routes.js SCAN_LIMITS)
  const limits = h('p', { class: 'sub', 'data-scan-limits': '' }, SCAN_LIMITS);
  if (!hits.length) return { el: h('div', { class: 'stack', 'data-scan': '' }, h('p', { class: 'sub' }, 'The scan found none of your saved keys and passwords, your name or your mail addresses.'), limits), ready: () => true };
  const keys = hits.some((x) => x.kind === 'key');
  const read = h('input', { type: 'checkbox', 'data-scan-read': '' });
  const withKey = keys ? h('input', { type: 'checkbox', 'data-scan-keys': '' }) : null;
  for (const b of [read, withKey]) b?.addEventListener('change', onChange);
  const el = h('div', { class: 'stack', 'data-scan': '' },
    h('b', null, `What the scan found (${hits.length})`),
    ...hits.map((x) => h('p', { class: 'sub', style: x.kind === 'key' ? WARN : null }, x.file ? `${x.file}: ${x.text}` : x.text)),
    h('label', { class: 'row', style: { gap: '6px' } }, read, h('span', null, 'I read what the scan found')),
    limits,
    keys ? h('label', { class: 'row', style: { gap: '6px', ...WARN } }, withKey, h('span', null, 'Save it with my saved key in it')) : null);
  return { el, ready: () => read.checked && (!withKey || withKey.checked), keys: () => !!withKey?.checked };
}

/** Hand the browser a file to save. */
export function saveBlob(ui, blob, name) {
  const a = ui.h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function exportModule(ui, m, after) {
  const { h } = ui;
  let r; try { r = await ui.api(API + 'export/' + encodeURIComponent(m.id), { body: {} }); } catch (e) { ui.toast(e.message, 'err'); return; }
  let saveBtn = null;
  const scan = scanView(ui, r.hits, () => { if (saveBtn) saveBtn.disabled = !scan.ready(); });
  const body = h('div', { class: 'stack mst-dlg', 'data-export': '', style: SCROLL },
    h('p', { class: 'sub' }, `${r.builtIn ? 'The zip holds its files as they are now.' : 'The zip holds the files the Admin added.'} Anyone you give it to can read every file in it.`),
    r.words.builtIn ? h('p', { class: 'sub', 'data-export-builtin': '', style: { color: 'var(--fail)' } }, r.words.builtIn) : null,
    r.words.tests ? h('p', { class: 'sub', 'data-export-tests': '' }, r.words.tests) : null,
    r.old ? h('p', { class: 'sub', 'data-export-old': '' }, r.old) : null,
    scan.el,
    ...r.words.changed.map((w) => h('p', { class: 'sub', 'data-export-changed': '', style: WARN }, w)),
    r.words.written ? h('p', { class: 'sub', 'data-export-written': '' }, `${r.words.written}: ${r.written.join(', ')}.`) : null,
    r.words.notPlain ? h('p', { class: 'sub' }, `${r.words.notPlain}: ${r.notPlain.join(', ')}.`) : null,
    r.words.sig ? h('p', { class: 'sub' }, r.words.sig) : null,
    h('b', null, `Files in the zip (${r.files.length}, ${ui.fmt.bytes(r.size)})`),
    h('div', { 'data-export-files': '' }, ...r.files.map((f) => h('p', { class: 'sub', style: { margin: '2px 0' } }, `${f.path} · ${ui.fmt.bytes(f.size)}`))));
  const dlg = ui.modal({ title: `Export ${r.name}`, wide: true, body, actions: [{ label: 'Cancel', kind: 'quiet' }, { label: 'Save the zip', kind: '', onClick: async () => {
    if (!scan.ready()) return false;
    try {
      const res = await ui.api(API + 'export/' + encodeURIComponent(m.id), { body: { save: true, keys: !!scan.keys?.() }, raw: true });
      if (!res.ok) { let e = null; try { e = (await res.json()).error; } catch {} ui.toast(e || 'It was not exported.', 'err'); return false; }
      saveBlob(ui, await res.blob(), `${r.id}.zip`);
      ui.toast(`Saved ${r.id}.zip`, 'ok'); after?.();
    } catch (e) { ui.toast(e.message, 'err'); return false; }
  } }] });
  saveBtn = [...dlg.box.querySelectorAll('.row button')].pop();
  if (saveBtn) saveBtn.disabled = !scan.ready();
}
