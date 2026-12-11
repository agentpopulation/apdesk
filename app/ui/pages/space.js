// Settings › Files folder, first card: AI space on this PC. The folder agents keep their files in (Open, Change), how
// much room the desk takes by kind, the free space on each drive it writes to, and the owner's optional warning. Read
// from /api/space-use (app/core/space-use-routes.js). It never deletes, moves or cleans anything.
const isOn = (ui, id) => !!ui.state?.modules?.find((m) => m.id === id && m.on);
export const SECTIONS_CSS = ['apd-settings-sections-css', '/ui/pages/settings-sections.css'];

/** "3.2 GB" or "at least 3.2 GB" (a count cut short). */
export const amount = (fmt, bytes, more) => (more ? 'at least ' : '') + fmt.bytes(bytes);

/** The sentence under the folder: a chosen folder that cannot be reached is said first (the usual one is then in use). */
export const folderAbout = (f) => f.missing ? 'The folder you chose cannot be reached right now, so files go to the usual folder until it is back.'
  : f.usual ? 'This is the usual folder, inside the desk\'s data folder.' : 'A folder you chose.';

export function spaceCard(ui) {
  const { h, api, btn, toast, fmt } = ui;
  ui.linkCss?.(...SECTIONS_CSS);
  const head = (more, end) => ui.formHead('drive', 'AI space', { tone: 'info', more, end });
  const box = h('div', { class: 'card ss ss-space', 'data-space': '' }, head(), ui.empty('Counting…', 'drive'));
  const status = h('p', { class: 'ss-status', role: 'status', 'aria-live': 'polite' });
  const mono = (t) => h('div', { class: 'ss-path', 'data-space-folder': '' }, ...(ui.pathText ? ui.pathText(t) : [t]));

  const paint = (s, f) => {
    const about = s.whole ? 'What AP Desk keeps on this PC: the models, your files and the desk\'s own records.' : 'Your own space on this desk. The Admin of this PC sees the whole desk, models included.';
    const counted = `Counted ${fmt.when(s.at)}.${s.links ? ` ${ui.plural(s.links, 'link')} inside these folders ${s.links === 1 ? 'was' : 'were'} not followed.` : ''} Models kept by Ollama are in Ollama's own folder and are not counted here.`;
    const again = ui.iconBtn('refresh', 'Count again', { kind: 'sm', 'data-space-count': '', onClick: (e) => load(true, e.currentTarget) });
    const kids = [head(about + ' ' + counted, h('span', { class: 'ss-headend' }, h('span', { title: 'Counted' }, fmt.when(s.at)), again)), ui.keep(ui.safety('Never deleted or moved by itself', 'live', 'shield'))];
    if (f) {
      kids.push(h('div', { class: 'line ss-where' }, h('div', { class: 'lk' }, h('b', null, 'Agents\' files'), ui.hint(folderAbout(f), { title: 'Agents\' files' })),
        h('span', { class: 'field' }, mono(f.folder),
          isOn(ui, 'files') ? btn([ui.icon('open'), 'Open'], { kind: 'ghost sm', 'data-space-open': '', onClick: () => ui.go('files') }) : null,
          btn([ui.icon('edit'), 'Change'], { kind: 'ghost sm', 'data-space-change': '', onClick: () => {
            const input = document.getElementById('wf-path');
            if (input) { input.scrollIntoView({ block: 'center' }); input.focus(); status.textContent = 'Write the new folder below and press Check this folder. Nothing is moved until you choose.'; }
            else status.textContent = 'The folder is changed with the Backup module, which is switched off. Switch it on in Settings › Modules.';
          } }))),
      f.missing ? ui.keep(ui.safety('The folder you chose cannot be reached', 'slow', 'warning')) : null);
    }
    // the room by kind, two by two when there is room; a kind that could not be read all says so behind its "i"
    // a label's bracketed list ("Everything else (browser profiles of agents, …)") goes behind the "i"
    const kind = (k) => { const [, name, inner] = /^(.*?)\s*(?:\(([^)]*)\))?$/.exec(k.label);
      const more = [inner ? inner.charAt(0).toUpperCase() + inner.slice(1) + '.' : null, k.unreadable ? `${ui.plural(k.unreadable, 'folder')} could not be read, so ${k.unreadable === 1 ? 'it is' : 'they are'} left out.` : null].filter(Boolean).join(' ');
      return h('div', { class: 'line' }, h('div', { class: 'lk' }, h('b', null, name), more ? ui.hint(more, { title: name }) : null),
      h('span', { class: 'val', 'data-kind': k.id }, amount(fmt, k.bytes, k.more))); };
    kids.push(h('div', { class: 'ss-kinds', 'data-space-kinds': '' }, ...s.kinds.map(kind),
      h('div', { class: 'line ss-total' }, h('div', { class: 'lk' }, h('b', null, 'Total'), s.cut ? ui.hint('The count stopped before it read everything, so the desk stayed quick. Figures marked "at least" may be more.', { title: 'Total' }) : null),
        h('span', { class: 'val', 'data-kind': 'total' }, amount(fmt, s.total.bytes, s.total.more)))));
    for (const d of s.drives) kids.push(ui.formRow('Free on this drive', `${d.label.charAt(0).toUpperCase() + d.label.slice(1)} ${d.label.includes(' and ') ? 'are' : 'is'} on this drive.`, h('span', { class: 'val' }, `${fmt.bytes(d.free)} of ${fmt.bytes(d.total)}`)));
    for (const m of s.drivesMissed || []) kids.push(h('p', { class: 'ss-sub' }, `The free space of the drive for ${m} could not be read.`));
    // the owner's warning: informs, never blocks, never cleans
    if (s.limit.canSet) {
      const field = h('input', { type: 'number', min: '0', step: '1', inputmode: 'decimal', id: 'space-limit', 'aria-label': 'Warn me when AP Desk uses more than this many GB', value: s.limit.gb ?? '' });
      const save = async (b) => {
        b.disabled = true; status.textContent = 'Saving…';
        try {
          const r = await api('space-use/limit', { body: { gb: field.value.trim() === '' ? null : field.value.trim() } });
          toast(r.limit.gb ? `Saved. The desk warns you above ${r.limit.gb} GB.` : 'Saved. No warning about space.', 'ok');
          paint(r, f); status.textContent = r.limit.gb ? `Saved. The desk warns you above ${r.limit.gb} GB. It never deletes anything by itself.` : 'Saved. No warning about space.';
        } catch (e) { status.textContent = 'Nothing was saved: ' + (e.message || e); b.disabled = false; }
      };
      kids.push(ui.formRow('Warn above', 'The desk warns you when AP Desk uses more than this. Empty means no warning. A download that would go above it says so on its approval card; the choice stays yours.',
        h('span', { class: 'field' }, h('label', { for: 'space-limit', class: 'vh' }, 'Warn me when AP Desk uses more than'), field, h('span', { class: 'val' }, 'GB'),
          btn([ui.icon('save'), 'Save'], { kind: 'ghost sm', 'data-space-limit-save': '', onClick: (e) => save(e.currentTarget) }))));
    } else kids.push(ui.formRow('Warn above', 'The Admin of this PC sets this warning, for the whole desk.', h('span', { class: 'val' }, 'Set by the Admin')));
    if (s.limit.line) kids.push(ui.keep(h('span', { class: 'safe' + (s.limit.over ? '' : ' live'), 'data-space-limit-line': '', 'data-over': s.limit.over ? '1' : '0' }, ui.icon(s.limit.over ? 'warning' : 'drive'), s.limit.line)));
    kids.push(status);
    box.replaceChildren(...kids.filter(Boolean));   // replaceChildren would write a null as the word "null"
  };

  let folder = null;
  const load = async (force = false, b = null) => {
    if (b) { b.disabled = true; b.title = 'Counting…'; b.setAttribute('aria-label', 'Counting…'); }
    try {
      const [s, f] = await Promise.all([api(force ? 'space-use/count' : 'space-use', force ? { body: {} } : {}), folder ? folder : api('ai-folder').catch(() => null)]);
      folder = f; paint(s, f);
      // the Saved files card below says "Same as Agents' files" instead of the same path again; it reads this, nothing is asked twice
      if (f?.folder && box.dataset.aiFolder !== f.folder) { box.dataset.aiFolder = f.folder; box.dispatchEvent(new CustomEvent('apd-ai-folder', { bubbles: true, detail: f.folder })); }
      if (force) { status.textContent = `Counted again ${fmt.when(s.at)}.`; toast('Counted again.', 'ok'); }
    } catch (e) {
      if (b) { b.disabled = false; b.title = 'Count again'; b.setAttribute('aria-label', 'Count again'); }
      box.replaceChildren(head(), ui.empty('The space could not be counted: ' + (e.message || e), 'warning'), btn([ui.icon('retry'), 'Try again'], { kind: 'ghost sm', onClick: (ev) => load(true, ev.currentTarget) }));
    }
  };
  load();
  return box;
}
