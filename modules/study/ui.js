// Study page: pick a PDF in Knowledge and its pages, see which model reads them, make a guide and flashcards. Each point
// and card names its page; the ones whose quote was not on their page are only counted. The look is ./ui.css, every rule
// under #view.studyv, colours from the tokens in app/ui/shell.css.
const put = (el, ...xs) => el.replaceChildren(...xs.flat().filter((x) => x != null && x !== false));
const iso = (ms) => (ms ? new Date(ms).toISOString() : '');

/** Where the pages go, as one line: this PC, the owner's network, or online. */
export const whereLine = (pick) => `${pick.label} · ${pick.local ? (pick.onPc === false ? 'on your network' : 'on this PC') : 'pages leave this PC'}`;

export const pages = {
  study: {
    title: 'Study',
    async render(el, ui) {
      const { h, api, btn, toast, icon, plural } = ui;
      ui.linkCss?.('study-look-css', '/modules/study/ui.css');
      el.classList.add('studyv');
      const side = h('div', { class: 'st-side' }); const main = h('div', { class: 'st-main' });
      put(el, h('div', { class: 'st-head' }, ui.pageTitle(ui.label?.('study', 'Study') || 'Study')), h('div', { class: 'st-body' }, side, main));
      let state = null; let open = null; let tab = 0;
      const offs = new Set(); this._offs = offs;   // job listeners of sets being made; unmount drops them
      const p = (t, cls = 'sub') => h('p', { class: cls }, t);

      async function paintSide() {
        try { state = await api('m/study/state'); } catch (e) { return put(side, p(ui.plainError(e))); }
        if (state.files !== 'ok') {
          const on = state.files === 'off';
          return put(side, ui.card({ class: 'st-make' }, ui.empty('Pages come from Files.', 'files'),
            h('div', { class: 'row st-act' }, on ? btn('Switch on Files', { onClick: async () => { try { await api('modules/files/on', { method: 'POST' }); await ui.refresh?.(); paintSide(); } catch (e) { toast(e.message, 'err'); } } }) : btn('Open Files', { kind: 'ghost', onClick: () => ui.go('files') }))));
        }
        if (!state.pdfs.length) return put(side, ui.card({ class: 'st-make' }, ui.empty('Put a PDF in Knowledge.', 'file'), h('div', { class: 'row st-act' }, btn('Open Files', { kind: 'ghost', onClick: () => ui.go('files') }))));
        const file = h('select', { 'aria-label': 'PDF' }, state.pdfs.map((f) => h('option', { value: f.path }, f.name)));
        const from = h('input', { type: 'number', min: 1, value: 1, 'aria-label': 'First page', class: 'st-num' });
        const to = h('input', { type: 'number', min: 1, value: 10, 'aria-label': 'Last page', class: 'st-num' });
        let pick = state.readers.find((r) => r.id === state.pick) || null;
        const who = h('div', { class: 'st-who' });
        const paintWho = () => put(who, !pick ? ui.safety('Needs a model on this PC or the Free API', 'stop', 'models')
          : pick.local ? ui.safety(whereLine(pick), 'ok', 'lock') : ui.safety(whereLine(pick), 'slow', 'online'));
        const readers = state.readers.length > 1 ? ui.seg(state.readers.map((r) => (r.local ? (r.onPc === false ? 'Your network' : 'This PC') : r.label)), state.readers.indexOf(pick), (o, i) => { pick = state.readers[i]; paintWho(); }) : null;
        paintWho();
        const go = btn([icon('spark'), 'Make set'], { disabled: !pick, onClick: () => make() });
        const status = h('div', { class: 'st-status', 'aria-live': 'polite' });
        async function make(again = false) {
          const body = { path: file.value, from: Number(from.value), to: Number(to.value), reader: pick?.id };
          go.disabled = true; put(status, ui.spinner(), h('span', null, 'Reading pages'));
          try {
            const r = await api('m/study/sets', { body });
            const off = ui.on('job', async (j) => {
              if (j?.id !== r.jobId) return;
              if (['running', 'waiting'].includes(j.status)) return put(status, ui.spinner(), h('span', null, j.detail || 'Reading pages'));
              off(); offs.delete(off); go.disabled = false;
              if (j.status === 'done') { put(status); await paintSets(); showSet(j.output.setId); }
              else put(status, ui.safety(j.error || 'Stopped', 'stop', 'warning'));
            });
            offs.add(off);
          } catch (e) {
            go.disabled = false; put(status);
            if (e.status === 409 && e.data?.code === 'needs_yes' && !again) return askYes(e.data, () => make(true));
            toast(e.message, 'err');
          }
        }
        put(side, ui.card({ class: 'st-make' },
          h('label', { class: 'st-f' }, h('span', null, 'PDF'), file),
          h('div', { class: 'st-pages' }, h('label', { class: 'st-f' }, h('span', null, 'From page'), from), h('label', { class: 'st-f' }, h('span', null, 'To'), to)),
          readers, who, h('div', { class: 'row st-act' }, go, h('span', { class: 'sub' }, `${state.maxPages} pages at most`)), status),
          h('div', { class: 'st-sets' }));
        paintSets();
      }

      // what is sent and where, before the first online read; the yes is kept by the owner-only route
      function askYes(d, then) {
        const body = h('div', { class: 'stack' },
          h('div', { class: 'st-kv' }, h('span', null, 'Sends'), h('b', null, d.sends)),
          h('div', { class: 'st-kv' }, h('span', null, 'To'), h('b', null, `${d.to}${d.hosts?.length ? ` (${d.hosts.join(', ')})` : ''}`)));
        ui.modal({ title: 'Send these pages online?', body, actions: [{ label: 'Cancel' }, { label: 'Yes, send', kind: '', onClick: async () => { try { await api('m/study/yes', { body: { provider: d.provider, hosts: d.hosts } }); then(); } catch (e) { toast(e.message, 'err'); } } }] });
      }

      async function paintSets() {
        const box = side.querySelector('.st-sets'); if (!box) return;
        let sets = []; try { ({ sets } = await api('m/study/sets')); } catch {}
        put(box, sets.length ? h('div', { class: 'st-list' }, ui.section('Sets'), sets.slice(0, 12).map((s) => h('button', { type: 'button', class: 'st-row' + (open?.id === s.id ? ' on' : ''), onclick: () => showSet(s.id) },
          h('span', { class: 'st-rn' }, s.name), h('span', { class: 'st-rf' }, `p. ${s.from}–${s.to} · ${plural(s.cards, 'card')} · ${ui.fmt.when(iso(s.at))}`)))) : null);
      }

      async function showSet(id) {
        try { open = await api('m/study/sets/' + id); } catch (e) { return toast(e.message, 'err'); }
        paintSets(); paintMain();
      }

      function paintMain() {
        main.classList.toggle('has', !!open);
        if (!open) return put(main, ui.empty('Pick a PDF and its pages. Each card names its page.', 'file'));
        const s = open; const body = h('div', { class: 'st-pane' });
        const save = (kind) => async () => { try { await api(`m/study/sets/${s.id}/export`, { body: { kind } }); toast('Asked to save. Approve it in Waiting.', 'ok'); } catch (e) { toast(e.message, 'err'); } };
        const chips = h('div', { class: 'chips' }, ui.chip(plural(s.cards.length, 'card'), { icon: 'table' }), ui.chip(plural(s.points.length, 'point'), { icon: 'tasks' }),
          s.left ? h('span', { class: 'st-left' }, ui.chip(`${s.left} left out`, { kind: 'idle', icon: 'filter' }), ui.hint('Their quote was not on the page they named.', { title: 'Left out' })) : null,
          ui.chip(s.model, { kind: 'idle', icon: 'models' }));
        const head = h('div', { class: 'st-sethead' }, h('div', { class: 'st-t' }, h('h3', null, s.name), h('span', { class: 'sub' }, `Pages ${s.from}–${s.to}`)), h('span', { class: 'grow' }),
          ui.iconBtn('download', 'Save the guide (Markdown)', { onClick: save('md') }), ui.iconBtn('table', 'Save the cards (CSV)', { onClick: save('csv') }),
          ui.iconBtn('delete', 'Delete this set', { onClick: async () => { if (!(await ui.confirm('Delete this set and its cards?', { ok: 'Delete', kind: 'stop' }))) return; await api('m/study/sets/' + s.id, { method: 'DELETE' }); open = null; paintMain(); paintSets(); } }));
        const tb = ui.tabs([{ label: 'Cards', icon: 'copy' }, { label: 'Guide', icon: 'tasks' }], tab, (o, i) => { tab = i; paintTab(); });
        const paintTab = () => put(body, tab === 0 ? cards(s) : guide(s));
        put(main, head, chips, tb, body); paintTab();
      }

      function guide(s) {
        if (!s.points.length) return ui.empty('No points were kept from these pages.', 'tasks');
        return h('ol', { class: 'st-guide' }, s.points.map((x) => h('li', null, h('span', { class: 'st-pt' }, x.text), h('span', { class: 'st-pg' }, `p. ${x.page}`), h('q', { class: 'st-q' }, x.quote))));
      }

      function cards(s) {
        if (!s.cards.length) return ui.empty('No cards were kept from these pages.', 'copy');
        let i = Math.max(0, s.cards.findIndex((c) => c.mark !== 'know')); let flipped = false;
        const wrap = h('div', { class: 'st-deck' });
        const paint = () => {
          const c = s.cards[i];
          const face = h('button', { type: 'button', class: 'st-card', 'aria-pressed': String(flipped), 'aria-label': flipped ? 'Show the question' : 'Show the answer', onclick: () => { flipped = !flipped; paint(); } },
            h('span', { class: 'st-pg' }, `p. ${c.page}`),
            flipped ? [h('span', { class: 'st-back' }, c.back), h('q', { class: 'st-q' }, c.quote)] : h('span', { class: 'st-front' }, c.front));
          const mark = (m) => async () => { try { const r = await api(`m/study/cards/${c.id}/mark`, { body: { mark: m } }); c.mark = r.mark; } catch (e) { return toast(e.message, 'err'); } i = (i + 1) % s.cards.length; flipped = false; paint(); };
          const known = s.cards.filter((x) => x.mark === 'know').length;
          put(wrap, face, h('div', { class: 'st-marks' },
            ui.iconBtn('left', 'Previous card', { onClick: () => { i = (i - 1 + s.cards.length) % s.cards.length; flipped = false; paint(); } }),
            btn([icon('retry'), 'Again'], { kind: 'ghost' + (c.mark === 'again' ? ' on' : ''), onClick: mark('again') }),
            h('span', { class: 'st-count' }, `${i + 1} / ${s.cards.length}`),
            btn([icon('check'), 'Know'], { kind: c.mark === 'know' ? 'ok' : '', onClick: mark('know') }),
            ui.iconBtn('right', 'Next card', { onClick: () => { i = (i + 1) % s.cards.length; flipped = false; paint(); } })),
            ui.meter(known / s.cards.length));
        };
        paint();
        return wrap;
      }

      paintMain(); await paintSide();
      const off = ui.on('study', () => paintSets());
      this._off = off;
    },
    unmount() { try { this._off?.(); } catch {} for (const off of this._offs || []) { try { off(); } catch {} } this._offs?.clear(); },
  },
};
