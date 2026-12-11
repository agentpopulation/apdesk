// Files page: the explorer mounted on the shell kit.
import { mountFileExplorer } from './ui/explorer.js';
import { showWhereLinksGo } from './ui/links.js';
export { reviewRow } from './ui-review.js';   // the online-review yes, drawn under a review that says "Not read" until he says yes

const SESSION = () => document.querySelector('meta[name="apd-session"]')?.content || '';
let current = null;
let folderOnce = null;   // the files folder, asked once: it does not change while the desk runs

function cssOnce() {
  if (document.getElementById('apd-files-css')) return;
  document.head.append(Object.assign(document.createElement('link'), { id: 'apd-files-css', rel: 'stylesheet', href: '/modules/files/ui/explorer.css' }));
}

/** The kit's api, answering { ok, status, data } the way the ported explorer expects. */
async function call(ui, path, opts = {}) {
  try { return { ok: true, status: 200, data: await ui.api(path, opts) }; }
  catch (e) { return { ok: false, status: e.status || 0, data: e.data || { error: e.message } }; }
}
async function rawFetch(href) {
  const r = await fetch(href, { headers: { 'x-apd-session': SESSION() } });
  if (!r.ok) return null;
  return r;
}

async function uploadInto(ui, explorer, files) {
  const { root, path } = explorer.state.loc;
  if (!files?.length) return;
  let n = 0;
  for (const f of files) {
    const q = new URLSearchParams({ root, path: path || '', name: f.name });
    const r = await fetch('/api/m/files/upload?' + q, { method: 'POST', headers: { 'x-apd-session': SESSION(), 'content-type': 'application/octet-stream' }, body: f });
    if (r.ok) n++; else { let e = null; try { e = await r.json(); } catch {} ui.toast(`${f.name}: ${e?.error || 'could not be added'}`, 'err'); }
  }
  if (n) ui.toast(n === 1 ? 'Added 1 file.' : `Added ${n} files.`, 'ok');
  await explorer.refresh();
  if (n && root === 'home' && /^knowledge(\/|$)/.test(path || '')) explorer.recountKnowledge();
}

// ---- Read the text of a picture or a scanned PDF (the OCR door). On this PC by default; "Read with an online model"
// first names the model and says the file leaves this PC, and only the owner's second click sends it. ----
const OCR_EXT = /\.(png|jpe?g|gif|webp|pdf)$/i;
const readResults = new Map();   // item key -> { busy, line, text, err, ask } kept while the pane redraws

/** A PDF whose own text is next to nothing (a scan), or any picture the desk takes. */
function wantsOcr(detail) {
  const item = detail?.item;
  if (!item || item.source !== 'fs' || item.kind !== 'file' || !OCR_EXT.test(item.name || '')) return false;
  if (!/\.pdf$/i.test(item.name)) return true;
  if (detail.loading) return false;
  const p = detail.preview;
  return !p || p.kind === 'none' || ((p.text || '').match(/[\p{L}\p{N}]/gu) || []).length < 20;
}

function ocrBox(ui, explorer, item, redraw) {
  const st = readResults.get(item.key) || {};
  const set = (patch) => { readResults.set(item.key, { ...(readResults.get(item.key) || {}), ...patch }); redraw(); };
  const read = async (online) => {
    set({ busy: true, ask: null, err: null, text: null, line: online ? 'Reading the text with the online model. This can take a minute.' : 'Reading the text on this PC. This can take a minute.' });
    const r = await call(ui, '/api/m/files/ocr', { method: 'POST', body: { root: item.root, path: item.path, online } });
    if (!r.ok) return set({ busy: false, line: null, err: (r.data?.message || r.data?.error || 'The text could not be read.') });
    const d = r.data;
    const where = d.local ? 'Read on this PC' : 'Read online, so this file left this PC';
    set({ busy: false, err: null, text: d.text || '(no text was found)', line: `${where}, by ${d.label}.${d.cut ? ' Only the first 30 pages were read; choose fewer pages for the rest.' : ''}` });
  };
  const askOnline = async () => {
    const keep = readResults.get(item.key)?.text ? readResults.get(item.key).line : null;   // the line that names who read the text shown
    set({ busy: true, err: null, line: 'Looking for an online model that can read pictures.' });
    const r = await call(ui, '/api/m/files/ocr/online');
    if (!r.ok || r.data?.none) return set({ busy: false, line: keep, err: r.data?.line || r.data?.error || 'No online model that can read pictures is set up.' });
    set({ busy: false, line: keep, ask: r.data.line });
  };
  // Read the text: on this PC first. "Read online" says in sight that the file would leave this PC; the server's own line
  // then names the model, and only the owner's second press (the orange Send and read) sends it.
  const btn = (label, icon, onClick, kind = 'ghost sm') => ui.btn([ui.icon(icon), label], { kind, disabled: st.busy || null, onClick });
  const box = ui.h('div', { class: 'fx-ocr', dataset: { apd: 'ocr' } });
  box.append(ui.h('div', { class: 'fx-ocr-row' },
    btn('Read text', 'scan', () => void read(false)),
    btn('Read online', 'globe', () => void askOnline()),
    ui.safety('Online reading sends the file', 'slow', 'eye')));
  if (st.ask) {
    box.append(ui.h('p', { class: 'fx-ocr-line' }, st.ask),
      ui.h('div', { class: 'fx-ocr-row' }, btn('Send and read', 'send', () => void read(true), 'go sm'), btn('Cancel', 'close', () => set({ ask: null }))));
  }
  if (st.line) box.append(ui.h('p', { class: 'fx-ocr-line', role: 'status' }, st.line));
  if (st.err) box.append(ui.h('p', { class: 'fx-ocr-err', role: 'alert' }, st.err));
  if (st.text) {
    box.append(ui.h('pre', { class: 'fx-preview-text is-pdf fx-ocr-text' }, st.text),
      ui.h('div', null, btn('Copy text', 'copy', async () => { try { await navigator.clipboard.writeText(st.text); ui.toast('Copied.', 'ok'); } catch { ui.toast('Could not copy. Select the text and copy it by hand.', 'err'); } })));
  }
  return box;
}

/** Adds the read buttons to the details pane whenever the explorer draws it for a picture or a scanned PDF. */
function watchPaneForOcr(ui, explorer, host) {
  let drawing = false;
  const place = () => {
    if (drawing) return;
    const acts = host.querySelector('.fx-pane-acts');
    const detail = explorer.state.detail;
    if (!acts || !wantsOcr(detail)) return;
    const old = acts.parentNode.querySelector(':scope > .fx-ocr');
    drawing = true;
    try { const box = ocrBox(ui, explorer, detail.item, () => { host.querySelector('.fx-ocr')?.remove(); place(); const b = host.querySelector('.fx-ocr'); b?.lastElementChild?.scrollIntoView?.({ block: 'nearest' }); }); if (old) old.replaceWith(box); else acts.after(box); }
    finally { drawing = false; }
  };
  const mo = new MutationObserver(() => { if (!host.querySelector('.fx-ocr')) place(); });
  mo.observe(host, { childList: true, subtree: true });
  ui.onLeave?.(() => mo.disconnect());
}

// ready asks while the top folder holds no files, under its "No files yet" line: each fills Chat's box (kit.readyAsks)
const FILES_ASKS = [
  { icon: 'file', label: 'Summarise a file', text: 'Summarise the file I attach in five short lines: what it is, who it is from, the dates and amounts, and what it asks of me.' },
  { icon: 'search', label: 'Find a clause', text: 'In the supplier contract I attach, find the termination clause and the notice period, and quote the exact lines.' },
];
// every space gets these folders and README.txt on first use (layout.js LAYOUT and MODULE_FOLDERS): a top folder holding
// only them has no file of his own yet, so the asks show above the list too
const DESK_FOLDERS = new Set(['reports', 'tables', 'drafts', 'inbox', 'documents', 'mail', 'deals', 'templates', 'meetings', 'knowledge', 'playbooks', 'sites', 'voice', 'sandbox']);
const freshTop = (items) => Array.isArray(items) && items.length > 0 && items.every((it) => (it?.kind === 'folder' ? DESK_FOLDERS.has(it.name) : it?.name === 'README.txt'));
function watchEmptyForAsks(ui, explorer, host) {
  const place = () => {
    const box = host.querySelector('.fx-empty'), loc = explorer.state.loc || {};
    const top = loc.root === 'home' && !loc.path && !loc.q;
    if (box && top && !box.querySelector('.ready-asks') && box.querySelector('[data-act="add-empty"]')) { const row = ui.readyAsks?.(FILES_ASKS, { ui }); if (row) box.append(row); }
    const list = host.querySelector('.fx-list'), old = host.querySelector('.fx-asks-top');
    if (!top || explorer.state.loading || explorer.state.error || !list || !freshTop(explorer.state.items)) { old?.remove(); return; }
    if (old) return;
    const row = ui.readyAsks?.(FILES_ASKS, { ui }); if (row) { row.classList.add('fx-asks-top'); list.before(row); }
  };
  const mo = new MutationObserver(place);
  mo.observe(host, { childList: true, subtree: true });
  ui.onLeave?.(() => mo.disconnect());
  place();
}

export const pages = {
  files: {
    title: 'Files',
    async render(view, ui, route) {
      cssOnce();
      view.classList.add('fxv');
      const host = ui.h('div', { class: 'fx-host' });
      // The drop target: shown while files from the PC are dragged over the page; they go into the folder shown.
      const drop = ui.h('div', { class: 'fx-drop', 'aria-hidden': 'true' }, ui.icon('upload'), ui.h('span', null, 'Drop to add here'));
      view.append(host);
      const picker = ui.h('input', { type: 'file', multiple: true, hidden: true });
      view.append(picker);
      const explorer = mountFileExplorer(host, {
        kit: ui,
        // where the files are kept, as the desk gives it (the owner's own screen gets the folder in full)
        where: async () => {
          if (!folderOnce) folderOnce = call(ui, '/api/ai-folder').then((r) => (r.ok ? r.data?.folder || null : null));
          const f = await folderOnce;
          if (!f) folderOnce = null;   // a failed answer is asked again next time, and nothing is drawn now
          return f;
        },
        knowledge: async () => { const r = await call(ui, '/api/m/files/knowledge'); return r.ok && r.data ? r.data.files : null; },
        api: (p, o) => call(ui, p, o),
        toast: (text, err) => ui.toast(text, err ? 'err' : ''),
        md: (text) => showWhereLinksGo(ui.md(text)),   // every link shows the address it goes to
        fmt: ui.fmt,
        agentLabel: (id) => (ui.agentLine ? ui.agentLine(id) : ui.agent(id)?.name) || 'An agent',
        decide: (id, d) => ui.decide(id, d),
        openChat: (chatId) => ui.go('chat', chatId),
        openAdd: () => picker.click(),
        reindex: async () => { const r = await call(ui, '/api/m/files/knowledge/reindex', { method: 'POST', body: {} }); ui.toast(r.ok ? `Knowledge: ${ui.plural(r.data.files, 'file')}, ${ui.plural(r.data.passages, 'passage')} ready for agents.` : (r.data?.error || 'Re-index failed.'), r.ok ? 'ok' : 'err'); },
        fetchText: async (href) => { const r = await rawFetch(href); return r ? r.text() : null; },
        blobUrl: async (href) => { const r = await rawFetch(href); if (!r) return null; const u = URL.createObjectURL(await r.blob()); ui.onLeave(() => URL.revokeObjectURL(u)); return u; },
        download: async (href, name) => { const r = await rawFetch(href); if (!r) return ui.toast('Could not download it.', 'err'); const u = URL.createObjectURL(await r.blob()); const a = ui.h('a', { href: u, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000); },
      });
      current = explorer;
      host.append(drop);
      watchPaneForOcr(ui, explorer, host);
      watchEmptyForAsks(ui, explorer, host);
      picker.addEventListener('change', async () => { await uploadInto(ui, explorer, [...picker.files]); picker.value = ''; });
      // Drop files from the PC onto the list: they go into the folder shown.
      host.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); host.classList.add('is-drop'); } });
      host.addEventListener('dragleave', (e) => { if (e.target === host || !host.contains(e.relatedTarget)) host.classList.remove('is-drop'); });
      host.addEventListener('drop', (e) => { if (!e.dataTransfer?.files?.length) return; e.preventDefault(); host.classList.remove('is-drop'); void uploadInto(ui, explorer, [...e.dataTransfer.files]); });
      // Live: files an agent writes show up without a refresh.
      let t = null;
      ui.on('files', () => { clearTimeout(t); t = setTimeout(() => { if (!explorer.state.renaming) explorer.refresh(); }, 400); });
      // #/files/reports/x.pdf or #/files?path=reports/x.pdf (a chat file card) opens the folder and selects the file.
      const target = route?.params?.path || (route?.parts?.length ? route.parts.join('/') : '');
      // A folder path opens that folder; a file path opens its folder with the file selected.
      if (target) {
        const rootId = route?.params?.root || 'home';
        const clean = String(target).replace(/^\/+|\/+$/g, '');
        const st = await call(ui, '/api/m/files/stat?' + new URLSearchParams({ root: rootId, path: clean }));
        if (st.ok && st.data?.kind === 'folder') explorer.open({ root: rootId, path: clean });
        else explorer.reveal(rootId, clean);
      }
    },
    unmount() { current = null; },
  },
};

/** A file card in chat: name, size, and Open in Files. */
export const chatCards = {
  file: (card, ui) => ui.h('div', { class: 'card', style: { display: 'flex', gap: '10px', alignItems: 'center', padding: '8px 12px' } },
    ui.h('div', { style: { flex: '1', minWidth: '0' } }, ui.h('b', { style: { overflowWrap: 'anywhere' } }, card.name || card.path), ui.h('span', { class: 'sub', style: { display: 'block' } }, [card.note, card.size != null ? ui.fmt.bytes(card.size) : null].filter(Boolean).join(' · '))),
    ui.btn('Open in Files', { kind: 'ghost sm', onClick: () => (ui.openFile ? ui.openFile(card.path || '') : (location.hash = '#/files?path=' + encodeURIComponent(card.path || ''))) })),
};
