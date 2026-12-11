// Code and Sandbox page: editor, Run, output, history (the owner's runs and the agents').
import { quoteWord } from '/modules/code/ui-words.js';
import { repoPanel } from '/modules/code/ui-repo.js';
const put = (el, ...xs) => el.replaceChildren(...xs.flat().filter((x) => x != null && x !== false));
const SAMPLE = {
  javascript: '// A small program. Print what you want to see.\nconst nums = [3, 1, 4, 1, 5, 9, 2, 6];\nconsole.log("sorted:", [...nums].sort((a, b) => a - b).join(", "));\nconsole.log("sum:", nums.reduce((a, b) => a + b, 0));\n',
  python: '# A small program. Print what you want to see.\nnums = [3, 1, 4, 1, 5, 9, 2, 6]\nprint("sorted:", ", ".join(map(str, sorted(nums))))\nprint("sum:", sum(nums))\n',
};
const STATUS = { done: ['Finished', 'ok'], failed: ['Failed', 'stop'], denied: ['Not allowed', 'stop'], stopped: ['Stopped', 'stop'], running: ['Running', 'run'], asking: ['Waiting for you', 'wait'], queued: ['Starting', 'run'], unknown: ['Outcome unknown', 'stop'] };
const BOXES = ['process', 'public', 'container'];
const LANG = { javascript: 'JavaScript', python: 'Python' };

export const pages = {
  code: {
    title: 'Code',
    async render(el, ui) {
      const { h, api, card, btn, pill, seg, toast, fmt, empty, modal, iconBtn } = ui;
      let st = await api('m/code/status');
      let lang = 'javascript', box = 'process', current = null;
      const container = st.sandboxes.find(s => s.id === 'container');
      const ta = h('textarea', { spellcheck: 'false', 'aria-label': 'Code', style: { fontFamily: 'var(--mono)', fontSize: '13px', minHeight: '260px', flex: '1' } }, SAMPLE.javascript);
      const boxNote = h('p', { class: 'sub' });
      const inUse = h('span');
      const out = h('div', { class: 'stack' }, empty('Press Run. The output shows here.'));
      const hist = h('div', { class: 'stack', style: { overflow: 'auto', maxHeight: '100%' } });
      const timeSel = h('select', { 'aria-label': 'Time limit' }, [5, 15, 30, 60].map(s => h('option', { value: s * 1000, selected: s === 15 }, `${s} s limit`)));
      const langSeg = seg(['JavaScript', 'Python'], 0, (_, i) => { const was = lang; lang = i ? 'python' : 'javascript'; if (ta.value.trim() === SAMPLE[was].trim() || !ta.value.trim()) ta.value = SAMPLE[lang]; if (lang === 'python' && container.available && container.images?.python) { box = 'container'; boxSeg.set(2); } paintBox(); });
      const boxSeg = seg(['Process sandbox', 'Public internet only', 'Container'], 0, (_, i) => { box = BOXES[i] || 'process'; paintBox(); });
      const runBtn = btn('Run', { onClick: () => go() });
      const imgBtn = btn('Get image', { kind: 'ghost sm', onClick: async () => { try { await api('m/code/image', { body: { language: lang } }); toast('Asked to download the image. Approve it to start.', 'ok'); } catch (e) { toast(e.message, 'err'); } } });
      function paintBox() {
        const s = st.sandboxes.find(x => x.id === box) || st.sandboxes[0];
        const pyMissing = lang === 'python' && box === 'process' && !st.languages.python.available;
        const imgMissing = box === 'container' && s.available && !s.images?.[lang];
        const jsOff = box === 'public' && lang === 'javascript' && s.javascript === false;
        const pyOff = lang === 'python' && box !== 'container' && st.pythonSwitch && !st.pythonSwitch.on;
        put(inUse, pill('In use: ' + s.label, box === 'container' ? 'ok' : 'wait'));
        put(boxNote, !s.available ? s.note : pyOff ? st.pythonSwitch.line : pyMissing ? st.languages.python.note : jsOff ? s.jsNote : s.note, imgMissing ? h('span', null, ' ', imgBtn) : '');
        runBtn.disabled = !s.available || pyOff || pyMissing || imgMissing || jsOff;
      }
      if (!container.available) { boxSeg.children[2].disabled = true; boxSeg.children[2].title = container.note; }
      async function go() {
        runBtn.disabled = true;
        try {
          const r = await api('m/code/run', { body: { language: lang, code: ta.value, sandbox: box, timeoutMs: Number(timeSel.value) } });
          current = r.runId; put(out, h('div', { class: 'row' }, pill('Waiting for you', 'wait'), h('span', { class: 'sub' }, 'Running code always asks you first. Approve the card to start.')));
          await paintHistory();
        } catch (e) { toast(e.message, 'err'); } finally { paintBox(); }
      }
      const preBox = (text, label) => h('div', null, h('span', { class: 'sub' }, label), h('pre', { style: { margin: '4px 0 0', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'var(--mono)', fontSize: '12.5px', background: 'var(--bubble)', borderRadius: 'var(--r-s)', padding: '8px 10px', maxHeight: '260px', overflow: 'auto' } }, text));
      function paintOut(r) {
        if (!r) return;
        const [word, kind] = STATUS[r.status] || [r.status, ''];
        const who = r.agentId ? (ui.agent?.(r.agentId)?.name || 'An agent') : 'You';
        put(out, 
          h('div', { class: 'row' }, pill(word, kind), h('span', { class: 'sub' }, `${LANG[r.language]} · ${r.sandboxLabel} · ${who} · ${fmt.when(r.at)}${r.ms != null ? ` · ${(r.ms / 1000).toFixed(2)} s` : ''}${r.exitCode != null ? ` · exit code ${r.exitCode}` : ''}`)),
          r.note ? h('p', { class: 'sub' }, r.note) : null,
          r.stdout ? preBox(r.stdout, 'Output') : (r.status === 'done' ? h('p', { class: 'sub' }, 'The program printed nothing.') : null),
          r.stderr ? preBox(r.stderr, 'Errors') : null,
          r.files?.length ? h('div', { class: 'row' }, h('span', { class: 'sub' }, `Files it made in ${r.folder}: ${r.files.map(f => `${f.name} (${fmt.bytes(f.size)})`).join(', ')}`), btn('Open in Files', { kind: 'ghost sm', onClick: () => (ui.openFile ? ui.openFile(r.folder) : ui.go('files', r.folder)) })) : null);
      }
      async function paintHistory() {
        const { runs } = await api('m/code/runs?limit=40');
        put(hist, ...(runs.length ? runs.map(r => {
          const [word, kind] = STATUS[r.status] || [r.status, ''];
          const first = (r.code.split('\n').find(l => l.trim() && !/^\s*(\/\/|#)/.test(l)) || r.code.split('\n')[0] || '').trim().slice(0, 60);
          return h('button', { class: 'nav', style: { textAlign: 'left', display: 'block', width: '100%' }, 'aria-current': r.id === current ? 'page' : null, onclick: () => { current = r.id; ta.value = r.code; lang = r.language; langSeg.set(lang === 'python' ? 1 : 0); paintBox(); paintOut(r); paintHistory(); } },
            h('div', { class: 'row' }, h('b', { style: { fontSize: '13px' } }, LANG[r.language]), pill(word, kind), h('span', { class: 'grow' }), h('span', { class: 'sub' }, fmt.when(r.at))),
            h('span', { class: 'sub', style: { fontFamily: 'var(--mono)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, (r.agentId ? (ui.agent?.(r.agentId)?.name || 'Agent') + ': ' : '') + first));
        }) : [empty('Your runs and your agents’ runs show here.')]));
        if (current) paintOut(runs.find(r => r.id === current));
      }
      // the owner's switch: Python with no container (the confirm ends "This is your decision.")
      const pySwitch = h('div');
      function paintSwitch() {
        const on = !!st.pythonSwitch?.on;
        put(pySwitch, ui.line('Python with no container', null, pill(on ? 'On' : 'Off', on ? 'wait' : ''), btn(on ? 'Turn off' : 'Turn on', { kind: 'ghost sm', onClick: async () => {
          if (!on && !(await ui.confirm(st.pythonSwitch.confirm, { ok: 'Turn on', title: 'Python with no container' }))) return;
          try { const r = await api('m/code/python-switch', { body: { on: !on } }); st.pythonSwitch.on = r.on; paintSwitch(); paintBox(); } catch (e) { toast(e.message, 'err'); }
        } })));
      }
      // helpers: Aider (optional sidecar) and the container
      const aider = h('div');
      api('m/code/aider').then(a => {
        const folder = h('input', { type: 'text', placeholder: 'Workspace folder, e.g. projects/site' }); const msg = h('input', { type: 'text', placeholder: 'What to change' });
        put(aider, ui.line('Aider', a.available ? `Found at ${a.path}. Edits a folder in the workspace using the desk’s own models. Asks you first.` : a.note, a.available ? null : pill('Not installed')),
          a.available ? h('div', { class: 'row' }, folder, msg, btn('Ask Aider', { kind: 'ghost sm', onClick: async () => { try { await api('m/code/aider', { body: { folder: folder.value, message: msg.value } }); toast('Aider is waiting for your approval. The result shows in Tasks.', 'ok'); } catch (e) { toast(e.message, 'err'); } } })) : null);
      }).catch(() => {});
      // coding apps on this PC: the owner adds one by name or full path and sets the words it starts with
      const apps = h('div', { class: 'stack' }); const lastApp = h('div');
      const field = (attrs) => h('input', { type: 'text', style: { width: '100%' }, ...attrs });
      const dialog = (title, body, label, send) => { const m = modal({ title, body, actions: [{ label: 'Cancel' }, { label, kind: '', onClick: async () => { try { await send(); return true; } catch (e) { toast(e.message, 'err'); return false; } } }] }); setTimeout(() => m.box.querySelector('input, textarea')?.focus(), 30); };
      function addApp() {
        const prog = field({ placeholder: 'A program name, or its full path', 'aria-label': 'Program' });
        dialog('Add another coding app', h('div', { class: 'stack' }, prog, h('p', { class: 'sub' }, 'The desk looks for the file. It does not start it.')), 'Add', async () => { await api('m/code/apps', { body: { program: prog.value } }); await paintApps(); });
      }
      function setWords(a) {
        const words = field({ value: (a.args || []).map(quoteWord).join(' '), placeholder: 'For example: run', 'aria-label': 'Run words' });
        let mode = a.taskMode === 'last' ? 'last' : 'stdin';
        const how = seg(['On its input', 'As the last word'], mode === 'last' ? 1 : 0, (_, i) => { mode = i ? 'last' : 'stdin'; });
        dialog(`Set its run words: ${a.name}`, h('div', { class: 'stack' }, words, h('p', { class: 'sub' }, 'The words it starts with, as its own help gives them. The task goes:'), how), 'Save', async () => { await api(`m/code/apps/${encodeURIComponent(a.id)}/words`, { body: { words: words.value, task: mode } }); await paintApps(); });
      }
      function runApp(a) {
        const folder = field({ placeholder: 'Workspace folder, e.g. projects/site', 'aria-label': 'Workspace folder' });
        const task = h('textarea', { placeholder: 'What it should do', 'aria-label': 'Task', style: { minHeight: '90px' } });
        dialog(`Run ${a.name}`, h('div', { class: 'stack' }, h('p', { class: 'sub' }, 'Workspace folder'), folder, h('p', { class: 'sub' }, 'What it should do'), task), 'Run', async () => { await api(`m/code/apps/${encodeURIComponent(a.id)}/run`, { body: { folder: folder.value, task: task.value } }); toast('Waiting for your approval. The result shows here and in Tasks.', 'ok'); });
      }
      async function paintApps() {
        let a; try { a = await api('m/code/apps'); } catch (e) { put(apps, h('p', { class: 'sub' }, e.message)); return; }
        const mine = new Set(a.saved.map(x => x.path));
        const missing = a.known.filter(k => !k.path).map(k => k.name);
        put(apps,
          h('p', { class: 'sub' }, `Programs on this PC that change a workspace folder. Every run asks you first and stops after ${a.minutes} min.`),
          a.saved.map(x => h('div', null, ui.line(x.name, h('span', null, `${x.path} · added on ${fmt.date(x.added)} · `, ...(x.args ? [...(x.args.length ? ['words: ', ...x.args.flatMap((w, i) => [i ? ' ' : '', h('code', { style: { whiteSpace: 'nowrap' } }, quoteWord(w))])] : ['no words']), `, task ${x.taskMode === 'last' ? 'as the last word' : 'on its input'}`] : ['run words not set']))),
          h('div', { class: 'row' }, btn('Set its run words', { kind: 'ghost sm', onClick: () => setWords(x) }),
            btn('Run', { kind: 'ghost sm', disabled: !x.args, title: x.args ? null : 'Set its run words first', onClick: () => runApp(x) }),
            iconBtn('delete', `Remove ${x.name} from the list`, { onClick: async () => { try { await api(`m/code/apps/${encodeURIComponent(x.id)}`, { method: 'DELETE' }); await paintApps(); } catch (e) { toast(e.message, 'err'); } } })))),
          a.known.filter(k => k.path && !mine.has(k.path)).map(k => ui.line(k.name, `Found at ${k.path}`, btn('Add', { kind: 'ghost sm', onClick: async () => { try { await api('m/code/apps', { body: { program: k.path } }); await paintApps(); } catch (e) { toast(e.message, 'err'); } } }))),
          missing.length ? h('p', { class: 'sub' }, `Not found on this PC: ${missing.join(', ')}.`) : null,
          h('div', { class: 'row' }, btn('Add another', { kind: 'ghost sm', onClick: addApp })), lastApp);
      }
      // your own API: a small client for an API you own and document; the key comes from the Vault by name at each run
      const own = h('div', { class: 'stack' });
      async function paintOwn() {
        let o; try { o = await api('m/code/own-api'); } catch (e) { put(own, h('p', { class: 'sub' }, e.message)); return; }
        const apiIn = field({ placeholder: 'Your API address, e.g. https://api.myshop.example/v1', 'aria-label': 'Your API address' });
        const docsIn = field({ placeholder: 'Its documentation: an address, or a workspace file', 'aria-label': 'Documentation' });
        const wantIn = field({ placeholder: 'What the client should do', 'aria-label': 'What the client should do' });
        const keySel = h('select', { 'aria-label': 'Key from the Vault' }, h('option', { value: '' }, 'Key from the Vault'), o.keys.map((k) => h('option', { value: k.id }, `${k.site} · ${k.user}`)));
        const mine = h('input', { type: 'checkbox', 'aria-label': 'This API is mine' });
        const shown = h('div');
        const write = btn('Write the client', { kind: 'ghost sm', onClick: async () => {
          const d = docsIn.value.trim(); write.disabled = true;
          try {
            const r = await api('m/code/own-api/draft', { body: { api: apiIn.value.trim(), key: keySel.value, mine: mine.checked, want: wantIn.value, ...(/^https?:\/\//i.test(d) ? { docsUrl: d } : { docsFile: d }) } });
            put(shown, h('p', { class: 'sub' }, `Saved as ${r.client.file}. Written by ${r.client.model}.`), preBox(r.code, 'Client')); await paintOwn();
          } catch (e) { put(shown, h('p', { class: 'sub' }, e.data?.problems ? e.data.problems.join(' ') : e.message)); } finally { write.disabled = false; }
        } });
        put(own, h('p', { class: 'sub' }, o.line), apiIn, docsIn, wantIn, h('div', { class: 'row' }, keySel, h('label', { class: 'row' }, mine, h('span', { class: 'sub' }, 'This API is mine')), write), shown,
          o.clients.map((c) => ui.line(new URL(c.base).hostname, `${c.file} · key: ${c.keySite} · written ${fmt.date(c.written)}`, btn('Run', { kind: 'ghost sm', onClick: async () => { try { const r = await api(`m/code/own-api/${encodeURIComponent(c.id)}/run`, { body: {} }); current = r.runId; toast('Approve the run card, then the key card.', 'ok'); await paintHistory(); } catch (e) { toast(e.message, 'err'); } } }))));
      }
      function paintAppJob(j) {
        const o = j.output || {};
        const [word, kind] = j.status === 'done' ? (o.ok ? ['Finished', 'ok'] : o.reason ? ['Not allowed', 'stop'] : ['Failed', 'stop']) : j.status === 'stopped' ? ['Stopped', 'stop'] : ['Failed', 'stop'];
        put(lastApp, h('div', { class: 'stack' }, h('div', { class: 'row' }, pill(word, kind), h('span', { class: 'sub' }, j.title)),
          j.error ? h('p', { class: 'sub' }, j.error) : null, o.output ? preBox(o.output, 'Last lines') : null,
          o.folder ? h('div', { class: 'row' }, h('span', { class: 'sub' }, `Files changed: ${o.changed}`), h('span', { class: 'grow' }),
            btn('Open in Files', { kind: 'ghost sm', onClick: () => (ui.openFile ? ui.openFile(o.folder) : ui.go('files', o.folder)) }),
            btn('Check this folder as a module', { kind: 'ghost sm', onClick: async () => { try { const r = await api('m/store/check-folder', { body: { path: o.folder } }); (await import('/modules/store/ui-add.js')).showFolderCheck(ui, r); } catch (e) { toast(e.message, 'err'); } } })) : null));
      }
      el.append(
        h('div', { class: 'row' }, h('h2', { style: { margin: 0 } }, 'Code'), inUse, h('span', { class: 'grow' }), h('span', { class: 'sub' }, `Each run gets its own folder under sandbox, a time limit and no keys. Output over ${fmt.bytes(st.limits.maxOutputBytes)} stops the run.`)),
        h('div', { class: 'cols', style: { flex: '1', minHeight: '0' } },
          h('div', { class: 'stack' },
            card({ style: { display: 'flex', flexDirection: 'column', gap: '10px' } }, h('div', { class: 'row' }, langSeg, boxSeg, h('span', { class: 'grow' }), timeSel, runBtn), boxNote, ta),
            card(h('h3', null, 'Output'), out),
            card(h('h3', null, 'Repo'), repoPanel(ui)),
            card(h('h3', null, 'Your own API'), own)),
          h('div', { class: 'stack', style: { minHeight: '0' } },
            card({ style: { display: 'flex', flexDirection: 'column', minHeight: '0', maxHeight: '520px' } }, h('h3', null, 'History'), hist),
            card(h('h3', null, 'Coding apps'), apps),
            card(h('h3', null, 'Helpers'), aider, ui.line('Container sandbox', container.note), st.pythonSwitch ? pySwitch : null))));
      paintSwitch(); paintBox(); await paintHistory(); await paintApps(); paintOwn().catch(() => {});
      ui.on('code', (r) => { if (r?.id === current) paintOut(r); paintHistory().catch(() => {}); });
      ui.on('job', async (j) => { if (j?.kind === 'code.image' && j.status === 'done') { st = await api('m/code/status?refresh=1'); paintBox(); } if (j?.kind === 'code.app' && ['done', 'failed', 'stopped'].includes(j.status)) paintAppJob(j); if (j?.kind === 'code.aider' && ['done', 'failed'].includes(j.status)) toast(j.status === 'done' ? 'Aider finished. See Tasks for what it changed.' : 'Aider failed: ' + (j.error || ''), j.status === 'done' ? 'ok' : 'err'); });
    },
  },
};
