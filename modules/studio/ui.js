// Studio page: Site builder (brief -> a one-page site or a page that does things, previewed in a sandboxed frame with no
// desk origin), Eval replay (one ask, two models), Write by hand (a short note drawn as handwriting on this PC, ui-hand.js),
// and the making tabs Picture, Video, Speech, Music and Gallery (ui-make.js, through the media door).
// #/studio/view?path=<workspace folder> shows one preview full size (Open in a new tab).
import { writeByHand } from './ui-hand.js';
import { makeTab, galleryTab } from './ui-make.js';
const TABS = [['sites', 'Site builder', 'globe'], ['replay', 'Eval replay', 'council'], ['hand', 'Write by hand', 'pen'], ['picture', 'Picture', 'brush'], ['video', 'Video', 'video'], ['speech', 'Speech', 'speaker'], ['music', 'Music', 'note'], ['gallery', 'Gallery', 'grid']];
const put = (el, ...xs) => el.replaceChildren(...xs.flat().filter((x) => x != null && x !== false));
const VIEW_LINE = 'Scripts run here. The page cannot load from or send to the internet, and its outside links do not open here.';
const ONLINE_LINE = 'Scripts run here. The page may load from and send to any https address, a device at home too.';
const FRAME = '/modules/studio/ui/frame.html';   // holds nothing; the joined page is sent into it once it has loaded
const FRAME_ONLINE = '/modules/studio/ui/frame-online.html';   // the same guards, with the https policy of "May go online"
export const pages = {
  studio: {
    title: 'Studio',
    async render(el, ui, route) {
      const { h, api, card, btn, pill, toast, fmt, empty, md, seg, line, sw } = ui;
      const body = h('div', { style: { flex: '1', minHeight: '0', display: 'flex', flexDirection: 'column', gap: '14px' } });
      // a job that ended before the page listened (a quick model) is read once as well
      const waitJob = (jobId) => new Promise((resolve) => { const off = ui.on('job', async (j) => { if (j?.id !== jobId || ['running', 'waiting'].includes(j.status)) return; off(); resolve(await api('jobs/' + jobId)); }); api('jobs/' + jobId).then((j) => { if (!['running', 'waiting'].includes(j?.status)) { off(); resolve(j); } }).catch(() => {}); });
      const tab = Math.max(0, TABS.findIndex(([id]) => id === route?.parts?.[0]));
      // the page in its sandbox: the folder joined into one document by the desk, sent into a frame that has no desk origin.
      // "May go online" starts off each time; the desk decides (its stored yes, Offline, Panic) and says which it gave.
      const showPage = async (wrap, folder, frameStyle, online = false) => {
        let r; try { r = await api('m/studio/view?path=' + encodeURIComponent(folder) + (online ? '&online=1' : '')); } catch (e) { put(wrap, h('p', { class: 'sub' }, e.message)); return; }
        const frame = h('iframe', { sandbox: 'allow-scripts', allow: '', referrerpolicy: 'no-referrer', title: 'Preview of ' + r.name, src: r.online ? FRAME_ONLINE : FRAME, style: { flex: '1', width: '100%', border: '1px solid var(--line)', borderRadius: 'var(--r-s)', colorScheme: 'light', background: 'Canvas', ...frameStyle } });   // the browser's own page colour, as the page expects
        frame.addEventListener('load', () => frame.contentWindow?.postMessage(r.html, '*'), { once: true });
        const again = (on) => showPage(wrap, folder, frameStyle, on);
        const go = sw(r.online, 'May go online', async (on) => { await api('m/studio/view/online', { body: { path: folder, on } }); again(on); });
        for (const off of wrap.offs || []) off();
        wrap.offs = r.online ? [ui.on('panic', (st) => { if (st?.halted) again(false); }), ui.on('settings', (c) => { if (c?.online === false) again(false); })] : [];
        put(wrap, frame, h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } }, go, h('span', { style: { whiteSpace: 'nowrap' } }, 'May go online'), h('p', { class: 'sub', style: { margin: 0 } }, r.online ? ONLINE_LINE : VIEW_LINE)));   // the line only under a page that shows
      };
      const openFolder = (folder) => (ui.openFile ? ui.openFile(folder) : ui.go('files', folder));
      const zip = async (folder) => {
        try {
          const r = await api('m/files/zip?root=home&path=' + encodeURIComponent(folder), { raw: true });
          if (!r.ok) { let line = 'Could not make the zip.'; try { line = (await r.json()).error || line; } catch {} return toast(line, 'err'); }
          const u = URL.createObjectURL(await r.blob()); const a = h('a', { href: u, download: folder.split('/').pop() + '.zip' }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000);
        } catch (e) { toast(e.message, 'err'); }
      };
      if (route?.parts?.[0] === 'view') {
        const folder = String(route?.params?.path || '');
        const wrap = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px', margin: '14px 0 10px' } });
        el.append(h('div', { class: 'row' }, h('h2', { style: { margin: 0 } }, folder.split('/').pop() || 'Preview'), h('span', { class: 'grow' }), btn('Open folder', { kind: 'ghost sm', onClick: () => openFolder(folder) }), btn('Download as zip', { kind: 'ghost sm', onClick: () => zip(folder) })),
          wrap);
        return showPage(wrap, folder, { flex: 'none', height: 'calc(100vh - 330px)', minHeight: '320px' });
      }
      ui.linkCss('studio-make-css', '/modules/studio/ui-make.css');
      const bar = ui.tabs(TABS.map(([, label, icon]) => ({ label, icon })), tab, (_, i) => { ui.go('studio', TABS[i][0]); });
      el.append(h('h2', { style: { margin: 0 } }, 'Studio'), bar, body);
      ui.tabbarEdges?.(bar); bar.children[tab]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      const id = TABS[tab][0];
      if (id === 'sites') await sites(); else if (id === 'replay') await replay(); else if (id === 'hand') await writeByHand(ui, body);
      else if (id === 'gallery') await galleryTab(ui, body); else await makeTab(ui, body, id, route);

      async function sites() {
        const brief = h('textarea', { placeholder: 'A short brief, for example "A one-page site for a neighbourhood bakery: fresh bread and cakes, open 7 to 7, order by phone."', style: { minHeight: '110px' } });
        const name = h('input', { type: 'text', placeholder: 'Folder name (optional)' });
        let kind = 'site';
        const kinds = seg(['A one-page site', 'A page that does things (a game, a quiz)'], 0, (_, i) => { kind = i ? 'app' : 'site'; });
        Object.assign(kinds.style, { flexWrap: 'wrap', gap: '2px', borderRadius: 'var(--r)', maxWidth: '100%' });   // at phone width each choice keeps its own pill
        const status = h('div');
        const list = h('div', { class: 'stack' });
        const frameWrap = h('div', { style: { flex: '1', minHeight: '420px', display: 'flex', flexDirection: 'column', gap: '10px' } }, empty('Build a site or pick one to preview it here.'));
        const head = h('div', { class: 'row' });
        const shareBox = h('div');
        let current = null; let shared = [];
        ui.on('studio', (d) => { if (d && 'share' in d) paintList(); });   // Panic, a rebuild or a new address stopped a share
        // Share at home: he picks the adapter, sees the files, what is left out and the key check, then shares
        const shareView = async (s) => {
          const on = shared.find((x) => x.site === s.name);
          if (on) return put(shareBox, h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } }, pill('At home', 'ok'), h('a', { href: on.url, target: '_blank', rel: 'noreferrer' }, on.url.replace(/\/$/, '')), h('span', { class: 'sub' }, on.adapter), h('span', { class: 'grow' }),
            btn('Stop sharing', { kind: 'ghost sm', onClick: async () => { await api('m/studio/share/' + encodeURIComponent(s.name), { body: { on: false } }); paintList(); } })));
          let look; try { look = await api('m/studio/share/' + encodeURIComponent(s.name)); } catch (e) { return put(shareBox, h('p', { class: 'sub' }, e.message)); }
          if (!look.adapters.length) return put(shareBox, h('p', { class: 'sub' }, 'No home network found.'));
          const pick = h('select', { 'aria-label': 'Network' }, h('option', { value: '' }, 'Pick a network'), look.adapters.map((a, i) => h('option', { value: i }, `${a.name} · ${a.address}`)));
          const tick = h('input', { type: 'checkbox' });
          const go = btn('Share', { kind: 'sm', onClick: async () => {
            const a = look.adapters[pick.value]; if (!a) return toast('Pick a network first.', 'err');
            try { await api('m/studio/share/' + encodeURIComponent(s.name), { body: { on: true, adapter: a.name, address: a.address, look: look.look, tick: tick.checked } }); paintList(); }
            catch (e) { toast(e.message, 'err'); }
          } });
          put(shareBox, h('div', { class: 'stack', style: { gap: '6px' } },
            h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } }, pick, h('span', { class: 'sub' }, `${look.files.length} files`), h('span', { class: 'grow' }), go, btn('Close', { kind: 'ghost sm', onClick: () => put(shareBox) })),
            look.left.length ? h('details', null, h('summary', { class: 'sub' }, `Left out: ${look.left.length}`), look.left.map((x) => h('div', { class: 'sub' }, `${x.path} · ${x.why}`))) : null,
            look.hits.map((x) => h('div', { class: 'sub' }, `${x.file}, line ${x.line}: ${x.text}`)),
            look.needsTick ? h('label', { class: 'row', style: { gap: '6px' } }, tick, h('span', null, look.scanned ? 'Share anyway' : 'Share without the key check'), look.scanNote ? h('span', { class: 'sub' }, look.scanNote) : null) : null,
            h('p', { class: 'sub', style: { margin: 0 } }, 'Static files only. If your PC asks, allow private networks only.')));
        };
        const preview = (s) => {
          current = s.name;
          put(head, h('h3', { style: { margin: 0 } }, s.name), pill(s.label || ''), h('span', { class: 'grow' }),
            btn('Open folder', { kind: 'ghost sm', onClick: () => openFolder(s.folder) }),
            btn('Open in a new tab', { kind: 'ghost sm', onClick: () => window.open('#/studio/view?path=' + encodeURIComponent(s.folder)) }),
            btn('Download as zip', { kind: 'ghost sm', onClick: () => zip(s.folder) }),
            btn('Share at home', { kind: 'ghost sm', onClick: () => shareView(s) }));
          put(shareBox); if (shared.some((x) => x.site === s.name)) shareView(s);
          showPage(frameWrap, s.folder, { minHeight: '420px' });
          paintList();
        };
        async function paintList() {
          const { sites } = await api('m/studio/sites');
          try { shared = (await api('m/studio/share')).shared; } catch { shared = []; }
          const cur = sites.find((s) => s.name === current); if (cur && shareBox.childNodes.length) shareView(cur);
          put(list, ...(sites.length ? sites.map(s => h('button', { class: 'nav', style: { textAlign: 'left', display: 'block', width: '100%' }, 'aria-current': s.name === current ? 'page' : null, onclick: () => preview(s) }, h('b', null, s.name), shared.some((x) => x.site === s.name) ? pill('At home', 'ok') : null, h('span', { class: 'sub', style: { display: 'block' } }, `${fmt.when(s.at)} · ${s.label} · ${s.files.map(f => `${f.name} ${fmt.bytes(f.size)}`).join(', ')}`))) : [empty('No sites yet.')]));
          return sites;
        }
        const go = btn('Build', { onClick: async () => {
          go.disabled = true; put(status, h('div', { class: 'row' }, ui.spinner(), h('span', { class: 'sub' }, 'A model is writing the page. Files are written through your approval rules.')));
          try { const { jobId } = await api('m/studio/sites', { body: { brief: brief.value, name: name.value || undefined, kind } }); const j = await waitJob(jobId); if (j.status === 'done') { put(status, h('span', { class: 'sub' }, `Written by ${j.output.label} into Workspace › ${j.output.folder}.`)); const all = await paintList(); preview(all.find(s => s.name === j.output.name)); } else put(status, h('p', { class: 'sub' }, 'Failed: ' + (j.error || j.status))); }
          catch (e) { toast(e.message, 'err'); put(status, ); } finally { go.disabled = false; }
        } });
        body.append(h('div', { class: 'cols', style: { flex: '1', minHeight: '0' } },
          h('div', { class: 'stack' }, card(h('h3', null, 'Brief'), kinds, brief, h('div', { class: 'row' }, name, h('span', { class: 'grow' }), go), status), card(h('h3', null, 'Your sites'), list)),
          card({ style: { display: 'flex', flexDirection: 'column', gap: '10px', minHeight: '0' } }, head, shareBox, frameWrap)));
        const all = await paintList(); if (all[0]) preview(all[0]);
      }

      async function replay() {
        const [{ models }, asks] = await Promise.all([api('m/studio/models'), api('m/studio/asks')]);
        const ask = h('textarea', { placeholder: 'The ask to replay', style: { minHeight: '90px' } });
        const sel = (i) => h('select', { 'aria-label': 'Model ' + (i + 1) }, models.map((m, k) => h('option', { value: k, selected: k === Math.min(i, models.length - 1) }, m.label)));
        const sa = sel(0), sb = sel(1);
        const out = h('div', { class: 'two' });
        const saved = h('div', { class: 'stack' });
        const paintSaved = async () => { const a = await api('m/studio/asks'); put(saved, ...(a.saved.length ? a.saved.map(s => line(s.text.slice(0, 90), fmt.when(s.at), btn('Use', { kind: 'ghost sm', onClick: () => { ask.value = s.text; } }), btn('Remove', { kind: 'ghost sm', onClick: async () => { await api('m/studio/asks/' + s.id, { method: 'DELETE' }); paintSaved(); } }))) : [empty('No saved asks yet.')]), ...(a.recent.length ? [h('span', { class: 'sub' }, 'Recent in chat'), ...a.recent.map(t => line(t.slice(0, 90), '', btn('Use', { kind: 'ghost sm', onClick: () => { ask.value = t; } })))] : [])); };
        const col = (r) => card(h('div', { class: 'row' }, pill(r.label || 'Model', r.ok ? 'ok' : 'stop'), h('span', { class: 'grow' }), h('span', { class: 'sub' }, `${(r.ms / 1000).toFixed(1)} s`)), r.ok ? md(r.text) : h('p', { class: 'sub' }, r.error));
        const run = btn('Replay', { onClick: async () => {
          if (!models.length) return toast('No model is active.', 'err');
          run.disabled = true; put(out, card(h('span', { class: 'sub' }, 'Asking both models…')), card(h('span', { class: 'sub' }, '…')));
          try { const { jobId } = await api('m/studio/replay', { body: { ask: ask.value, a: models[sa.value], b: models[sb.value] } }); const j = await waitJob(jobId); if (j.status === 'done') put(out, ...j.output.results.map(col)); else put(out, card(h('p', { class: 'sub' }, j.error || j.status))); }
          catch (e) { toast(e.message, 'err'); } finally { run.disabled = false; }
        } });
        body.append(h('div', { class: 'cols' },
          card(h('h3', null, 'Ask'), ask, h('div', { class: 'row' }, sa, h('span', { class: 'sub' }, 'against'), sb, h('span', { class: 'grow' }), btn('Save ask', { kind: 'ghost sm', onClick: async () => { try { await api('m/studio/asks', { body: { text: ask.value } }); paintSaved(); } catch (e) { toast(e.message, 'err'); } } }), run)),
          card(h('h3', null, 'Saved asks'), saved)), out);
        paintSaved();
      }
    },
  },
};
