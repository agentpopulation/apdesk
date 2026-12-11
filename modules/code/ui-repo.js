// The Repo panel on the Code page: status, diff, commit (asks), push (always asks) and test runs (asks), for one workspace folder.
const put = (el, ...xs) => el.replaceChildren(...xs.flat().filter((x) => x != null && x !== false));
const KIND = { changed: 'Changed', added: 'Added', deleted: 'Deleted', renamed: 'Renamed', new: 'New', conflict: 'Conflict' };

export function repoPanel(ui) {
  const { h, api, btn, pill, toast, empty } = ui;
  const mono = { fontFamily: 'var(--mono)', fontSize: '12.5px', whiteSpace: 'pre', overflow: 'auto', maxHeight: '320px', background: 'var(--bubble)', borderRadius: 'var(--r-s)', padding: '8px 10px', margin: 0 };
  const folder = h('input', { type: 'text', placeholder: 'Repo folder, e.g. projects/shop', 'aria-label': 'Repo folder', style: { flex: '1' } });
  const head = h('div', { class: 'row' }); const list = h('div', { class: 'stack' }); const shown = h('div'); const result = h('div');
  const msg = h('textarea', { placeholder: 'Commit message', 'aria-label': 'Commit message', style: { minHeight: '70px', width: '100%' } });
  let ticked = new Set();
  const q = () => encodeURIComponent(folder.value.trim());
  const fail = (e) => toast(e.message, 'err');
  async function open() {
    try {
      const s = await api(`m/code/repo/status?folder=${q()}`);
      ticked = new Set(s.files.map((f) => f.path));
      put(head, pill(s.branch || 'No branch', 'ok'), s.upstream ? h('span', { class: 'sub' }, `${s.ahead} ahead · ${s.behind} behind`) : null);
      put(list, s.files.length ? s.files.map((f) => h('label', { class: 'row' },
        h('input', { type: 'checkbox', checked: true, 'aria-label': f.path, onchange: (ev) => { if (ev.target.checked) ticked.add(f.path); else ticked.delete(f.path); } }),
        h('span', { style: { fontFamily: 'var(--mono)', fontSize: '12.5px' } }, f.path), pill(KIND[f.kind] || f.kind))) : [empty('No changes.')]);
      put(shown);
    } catch (e) { put(head); put(list); fail(e); }
  }
  async function showDiff() {
    try {
      const d = await api(`m/code/repo/diff?folder=${q()}`);
      put(shown, d.note ? h('p', { class: 'sub' }, d.note) : null, d.files.length ? h('pre', { style: mono }, d.files.map((f) => f.diff).join('')) : h('p', { class: 'sub' }, 'No changes in tracked files.'));
    } catch (e) { fail(e); }
  }
  const go = (path, body, said) => async () => { try { await api(path, { body }); toast(said, 'ok'); } catch (e) { fail(e); } };
  const draft = btn('Draft', { kind: 'ghost sm', title: 'A model on this PC writes it', onClick: async () => { draft.disabled = true; try { const r = await api('m/code/repo/message', { body: { folder: folder.value.trim(), files: [...ticked] } }); msg.value = r.message; } catch (e) { fail(e); } finally { draft.disabled = false; } } });
  const el = h('div', { class: 'stack' },
    h('div', { class: 'row' }, folder, btn('Open', { kind: 'ghost sm', onClick: open })),
    head, list,
    h('div', { class: 'row' }, btn('Diff', { kind: 'ghost sm', onClick: showDiff }), h('span', { class: 'grow' }),
      btn('Run tests', { kind: 'ghost sm', onClick: () => go('m/code/tests/run', { folder: folder.value.trim() }, 'Approve the card to run the tests.')() })),
    shown, msg,
    h('div', { class: 'row' }, draft, h('span', { class: 'grow' }),
      btn('Commit', { kind: 'ghost sm', onClick: () => go('m/code/repo/commit', { folder: folder.value.trim(), files: [...ticked], message: msg.value }, 'Approve the card to commit.')() }),
      btn('Push', { kind: 'ghost sm', onClick: () => go('m/code/repo/push', { folder: folder.value.trim() }, 'Push always asks. Approve the card to send.')() })),
    result);
  ui.on('job', (j) => {
    if (!['code.commit', 'code.push', 'code.tests'].includes(j?.kind) || !['done', 'failed', 'stopped'].includes(j.status)) return;
    const o = j.output || {};
    const word = j.status !== 'done' ? ['Failed', 'stop'] : o.reason ? ['Not allowed', 'stop'] : o.ok ? ['Done', 'ok'] : ['Failed', 'stop'];
    const line = j.kind === 'code.commit' && o.ok ? `Committed ${o.commit}` : j.kind === 'code.push' && o.ok ? `Pushed to ${o.remote}` : j.kind === 'code.tests' && o.command ? `${o.command} · exit code ${o.exitCode}` : j.title;
    put(result, h('div', { class: 'stack' }, h('div', { class: 'row' }, pill(word[0], word[1]), h('span', { class: 'sub' }, line)), j.error ? h('p', { class: 'sub' }, j.error) : null,
      o.failures?.length ? o.failures.map((f) => ui.line(f.name, [f.file && `${f.file}${f.line ? ':' + f.line : ''}`, f.message].filter(Boolean).join(' · '))) : null,
      j.kind === 'code.tests' && o.output && !o.failures?.length && !o.ok ? h('pre', { style: mono }, o.output.slice(-6000)) : null));
    if (j.kind === 'code.commit' && o.ok) { msg.value = ''; open(); }
  });
  return el;
}
