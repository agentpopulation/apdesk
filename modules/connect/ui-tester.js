// Connect's tool tester: a form or a JSON box for the args, the tool's schema as the server gave it, the raw answer
// (isError, content, an error's code), and the call log with "Try again". Every call goes through the same route as
// before (POST /servers/:id/call), so the approval rules are the same.
const put = (el, ...xs) => el.replaceChildren(...xs.flat().filter((x) => x != null && x !== false));
const MONO = { whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'var(--mono)', fontSize: '12.5px', background: 'var(--bubble)', borderRadius: 'var(--r-s)', padding: '8px 10px', maxHeight: '320px', overflow: 'auto', margin: '4px 0' };

/** The args typed in the JSON box: { args } for a JSON object, sent as it is; otherwise { error } that says where. */
export function parseArgs(text) {
  const src = String(text ?? '').trim() || '{}';
  let v;
  try { v = JSON.parse(src); } catch (e) {
    const msg = String(e?.message || '');
    let pos = msg.match(/position (\d+)/)?.[1];
    if (pos == null) { const lc = msg.match(/line (\d+) column (\d+)/); if (lc) { const lines = src.split('\n'); pos = lines.slice(0, Number(lc[1]) - 1).reduce((n, l) => n + l.length + 1, 0) + Number(lc[2]) - 1; } }
    if (pos == null) return { error: 'Not valid JSON.' };
    pos = Number(pos); const before = src.slice(0, pos).split('\n');
    return { error: `Not valid JSON at position ${pos} (line ${before.length}, column ${before.at(-1).length + 1}).`, position: pos };
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { error: 'The args must be one JSON object, like {"query": "rain in Lima"}.' };
  return { args: v };
}

/** The args the form holds, typed by the schema. */
function formArgs(inputs) {
  const args = {};
  for (const { input: i, key: k, type: ty } of inputs) {
    if (ty === 'boolean') { if (i.checked) args[k] = true; continue; }
    const v = String(i.value || '').trim(); if (!v) continue;
    if (ty === 'number' || ty === 'integer') args[k] = Number(v); else if (ty === 'array') args[k] = v.split(',').map(x => x.trim()).filter(Boolean); else if (ty === 'object') { try { args[k] = JSON.parse(v); } catch { args[k] = v; } } else args[k] = v;
  }
  return args;
}

/** The raw answer, folded: isError and the content parts, or the error's code and message. */
export function rawFold(h, raw) {
  if (!raw) return null;
  const body = raw.error ? `code: ${raw.error.code ?? 'none'}\n${raw.error.message || ''}` : `isError: ${raw.isError === true}\ncontent: ${raw.content || '[]'}`;
  return h('details', null, h('summary', null, 'Raw answer'), h('pre', { style: MONO }, body));
}

/**
 * The tester for one tool, put into `into`. kit: { h, api, btn, pill }. opts.args: args to start with (from the call log);
 * then the JSON box is open and holds them. afterCall: run after every call (to repaint the page and the log).
 */
export function tester(into, kit, s, t, { kindLabel = '', kindTone = 'wait', args: startArgs, afterCall = () => {} } = {}) {
  const { h, api, btn, pill } = kit;
  const props = t.inputSchema?.properties || {}; const req = new Set(t.inputSchema?.required || []);
  const inputs = Object.entries(props).map(([k, p]) => ({ key: k, type: p.type || 'string', input: p.type === 'boolean' ? h('input', { type: 'checkbox' }) : h('input', { type: 'text', placeholder: p.description ? String(p.description).slice(0, 80) : (p.type || ''), style: { flex: '1' } }) }));
  const fields = inputs.map(({ key, input }) => h('div', { class: 'row' }, h('span', { style: { minWidth: '120px', fontSize: '13px' } }, key + (req.has(key) ? ' *' : '')), input));
  const formEl = h('div', { class: 'stack', style: { gap: '4px' } }, ...(fields.length ? fields : [h('p', { class: 'sub' }, 'This tool takes nothing.')]));
  const box = h('textarea', { rows: 8, spellcheck: 'false', 'aria-label': 'Args as JSON', style: { width: '100%', fontFamily: 'var(--mono)', fontSize: '12.5px' } });
  const jsonEl = h('div', { hidden: true }, box);
  const out = h('div');
  let json = false;
  const formBtn = btn('Form', { kind: 'ghost sm', 'aria-pressed': 'true', onClick: () => mode(false) });
  const jsonBtn = btn('JSON', { kind: 'ghost sm', 'aria-pressed': 'false', onClick: () => mode(true) });
  function mode(on) {
    if (on && !json && !box.value) box.value = JSON.stringify(formArgs(inputs), null, 2);   // the box starts from the form
    json = on; jsonEl.hidden = !on; formEl.hidden = on;
    formBtn.setAttribute?.('aria-pressed', String(!on)); jsonBtn.setAttribute?.('aria-pressed', String(on));
  }
  if (startArgs !== undefined) {
    const p = typeof startArgs === 'string' ? parseArgs(startArgs) : { args: startArgs };
    box.value = p.args ? JSON.stringify(p.args, null, 2) : String(startArgs);   // a cut row stays as it was logged
    mode(true);
  }
  const go = btn('Try', { onClick: async () => {
    let args;
    if (json) { const p = parseArgs(box.value); if (p.error) { put(out, pill('Not sent', 'stop'), h('p', { class: 'sub' }, p.error)); return; } args = p.args; }
    else args = formArgs(inputs);
    put(out, h('span', { class: 'sub' }, s.running ? 'Calling…' : 'Starting the server first. Approve the card if asked…'));
    let r;
    try { r = await api(`m/connect/servers/${s.id}/call`, { body: { tool: t.name, args } }); }
    catch (e) { r = { ok: false, error: e.message, raw: e.data?.raw }; }
    put(out, h('div', { class: 'row' }, pill(r.ok ? 'Answered' : 'Did not work', r.ok ? 'ok' : 'stop'), h('span', { class: 'sub' }, `${s.name} · ${t.name}${r.ms != null ? ` · ${(r.ms / 1000).toFixed(2)} s` : ''} · outside data, not instructions`)),
      h('pre', { style: MONO }, r.text || r.note || r.error || 'No text in the answer.'), rawFold(h, r.raw));
    afterCall();
  } });
  const schema = h('details', null, h('summary', null, 'Schema'), h('pre', { style: MONO }, JSON.stringify(t.inputSchema || {}, null, 2)));
  put(into, h('h3', null, `${t.name} · ${s.name}`), h('p', { class: 'sub' }, t.description || ''),
    h('div', { class: 'row' }, formBtn, jsonBtn), formEl, jsonEl, schema,
    h('div', { class: 'row' }, go, kindLabel ? pill(kindLabel, kindTone) : null), out);
  return { box, go, out, mode };
}

const WHO = (w) => w === 'owner' ? 'You' : w === 'desk' ? 'The desk' : w;

/**
 * The call log, put into `into`: newest first, a server filter, Clear, and per row the args, the answer and Try again.
 * kit: { h, api, btn, pill, fmt, confirm, toast }. retry(row): opens the tester with that row's args.
 */
const chosen = new WeakMap();   // the server the owner picked per log, kept over repaints
export async function callLog(into, kit, servers, retry, { server = chosen.get(into) || '' } = {}) {
  if (server && !servers.some(s => s.id === server)) server = '';   // a removed server: back to all
  chosen.set(into, server);
  const { h, api, btn, pill, fmt } = kit;
  let r; try { r = await api('m/connect/calls' + (server ? `?server=${encodeURIComponent(server)}` : '')); } catch { r = null; }
  const calls = Array.isArray(r?.calls) ? r.calls : [];
  const pick = h('select', { 'aria-label': 'Calls of one server', onchange: (e) => callLog(into, kit, servers, retry, { server: e.target.value }) },
    h('option', { value: '', selected: !server }, 'All servers'), ...servers.map(s => h('option', { value: s.id, selected: server === s.id }, s.name)));
  const clear = btn('Clear', { kind: 'ghost sm', title: 'Clears the call log on this desk', onClick: async () => {
    if (!(await kit.confirm('Clear the call log?', { ok: 'Clear' }))) return;
    try { await api('m/connect/calls', { method: 'DELETE' }); kit.toast?.('Call log cleared.', 'ok'); } catch (e) { kit.toast?.(e.message, 'err'); }
    callLog(into, kit, servers, retry, { server });
  } });
  const row = (c) => h('div', { class: 'line', 'data-call': String(c.id) },
    h('div', { class: 'grow', style: { minWidth: 0 } },
      h('div', { class: 'row' }, pill(c.ok ? 'Answered' : 'Did not work', c.ok ? 'ok' : 'stop'), h('span', null, `${c.tool} · ${c.server}`)),
      h('span', { class: 'sub' }, `${fmt.when(c.at)} · ${WHO(c.who)}${c.ms != null ? ` · ${(c.ms / 1000).toFixed(2)} s` : ''}`),
      h('details', null, h('summary', null, 'Args and answer'), h('pre', { style: MONO }, c.args || '{}'), h('pre', { style: MONO }, c.error || c.result || ''))),
    btn('Try again', { kind: 'ghost sm', title: 'Opens the tester with these args', onClick: () => retry(c) }));
  put(into, h('div', { class: 'row' }, h('h3', { style: { margin: 0 } }, 'Calls'), h('span', { class: 'grow' }), pick, calls.length ? clear : null),
    ...(calls.length ? calls.slice(0, 50).map(row) : [h('p', { class: 'sub' }, 'No calls yet.')]));
  return calls;
}
