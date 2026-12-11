// Desktop control, what the person sees: the agent page's own Desktop tab (one line per step, Stop, the hand-back line,
// the once-per-session online-reading card) and the thin band "<agent> is using <program>" in every desk window while a
// session runs. The two approval cards (desktop.session, desktop.hold) are drawn by the shell from their payload rows.
// Routes (the Desktop module's own): GET /sessions, GET /sessions/:id, POST /sessions/:id/stop | continue | online.
// A route that answers 404 hides its part. The look is ./ui.css: tokens only, every rule under .dkt or #apd-desktop-band.
const BASE = '/api/m/desktop/sessions';

/** One step in plain words: "Clicked Save", "Typed 12 characters in Total". Typed text itself is never kept or shown. */
export function stepWords(s = {}) {
  const c = s.control ? String(s.control) : '';
  const n = Math.max(0, Number(s.chars) || 0);
  const chars = `${n.toLocaleString()} character${n === 1 ? '' : 's'}`;
  const at = (w) => (c ? `${w} ${c}` : w);
  switch (s.verb) {
    case 'look': return s.sent ? `Read the window, sent to ${s.sent}` : 'Read the window';
    case 'click': return at('Clicked');
    case 'set': case 'type': return c ? `Typed ${chars} in ${c}` : `Typed ${chars}`;
    case 'key': return `Pressed ${s.key || c || 'a key'}`;
    case 'scroll': return at('Scrolled');
    case 'end': return 'Finished';
    default: return at('Acted on');
  }
}

/** Why a session handed back or ended, as one sign line. kind: 'turn' (his move, then Continue in the same session), 'stop' (it ended), 'done'. */
export function reasonLine(code, program = '') {
  const p = program || 'this program';
  const R = {
    password: ['turn', 'Your turn: sign in, then press Continue.'],
    front: ['turn', `Click in ${p} to go on.`],
    human: ['stop', 'A human check: yours to answer.'],
    refused: ['stop', `Agents never use ${p}.`],
    moved: ['stop', 'The window changed.'],
    unreadable: ['stop', 'This window cannot be read.'],
    locked: ['stop', 'The screen locked.'],
    closed: ['stop', 'The window closed.'],
    time: ['stop', 'Time limit reached.'],
    panic: ['stop', 'Stopped by Panic.'],
    stop: ['stop', 'Stopped.'],
    restart: ['stop', 'The desk restarted.'],
    offline: ['stop', 'Offline.'],
    incognito: ['stop', 'Not in Incognito'],
    nomodel: ['stop', 'No model on this PC can read programs.'],
    steps: ['stop', 'Step limit reached.'],
    no: ['stop', 'You said no.'],
    sleep: ['stop', 'The PC slept.'],
    key: ['stop', 'That key stays with you.'],
    clipboard: ['stop', 'The clipboard stays with you.'],
    done: ['done', 'Done.'],
  };
  // a stop travels as its code; any code without words here reads "Stopped."
  return R[code] ? { kind: R[code][0], text: R[code][1] } : { kind: 'stop', text: 'Stopped.' };
}
/** Who is using what, for the band: the agent's own name, else its role, else the name the desk sent. */
export function bandWords(s, ui) {
  const a = s?.agentId && ui?.agent ? ui.agent(s.agentId) : null;
  const name = (a && ui.agentLine ? String(ui.agentLine(a)).split(' · ')[0] : '') || s?.agentName || 'An agent';
  return `${name} ${s?.state === 'asking' ? 'asks to use' : 'is using'} ${s?.program || 'a program'}`;
}
const live = (s) => s && s.state !== 'ended' && !s.endedAt;
const css = (ui) => ui.linkCss?.('apd-desktop-css', '/modules/desktop/ui.css');
const minsLeft = (s) => { const t = Date.parse(s?.endsAt || ''); return Number.isFinite(t) ? Math.max(0, Math.ceil((t - Date.now()) / 60000)) : null; };

/** The agent's Desktop tab. */
export function renderDesktop(el, ui, agent) {
  const { h, btn, api, fmt, icon } = ui;
  css(ui);
  const id = agent?.id || null;
  const root = h('div', { class: 'dkt', 'data-apd': 'desktop-tab' });
  el.append(root);
  if (ui.state?.me?.incognito) { root.append(h('div', { class: 'dkt-sign' }, ui.safety('Not in Incognito', 'slow', 'lock'))); return () => {}; }
  let alive = true; let gone = false; let timer = null;
  // a 404 on a session's own route means it has ended or is not this person's: the next read shows what is true
  const post = async (sid, what, body) => {
    try { await api(`${BASE}/${encodeURIComponent(sid)}/${what}`, { method: 'POST', body: body ?? {} }); }
    catch (e) { if (e?.status !== 404) ui.toast?.(e, 'err'); }
    load();
  };

  function head(s) {
    const left = minsLeft(s);
    const word = s.state === 'held' ? ui.chip('Held', { kind: 'slow', icon: 'wait' }) : s.state === 'asking' || s.state === 'yours' || (s.online && !s.online.yes) ? ui.stateSign('Waiting') : ui.stateSign('Running');
    return h('div', { class: 'dkt-head' },
      h('span', { class: 'dkt-prog' }, icon('window'), h('b', null, s.program || ''), s.window ? h('span', { class: 'sub' }, s.window) : null),
      h('span', { class: 'grow' }), word,
      left != null ? ui.num(left, { icon: 'clock', unit: 'min', label: `${left} minutes left` }) : null,
      btn([icon('stop'), 'Stop'], { kind: 'stop sm', 'data-apd': 'desktop-stop', onClick: () => post(s.id, 'stop') }));
  }
  function handback(s) {
    if (!s.reason || s.state !== 'yours') return null;
    const r = reasonLine(s.reason, s.program);
    const cont = r.kind === 'turn' ? btn([icon('play'), 'Continue'], { kind: 'go sm', 'data-apd': 'desktop-continue', onClick: () => post(s.id, 'continue') }) : null;
    return h('div', { class: 'dkt-sign', 'data-reason': s.reason }, ui.safety(r.text, 'slow', 'wait'), cont);
  }
  // the window text that would go online, the service named, once for this window and this session
  function online(s) {
    if (!s.online || s.online.yes || typeof s.online.text !== 'string' || !s.online.text) return null;   // nothing is asked before the text can be shown
    const svc = s.online.service || 'the online model';
    return h('div', { class: 'card appr dkt-online', 'data-apd': 'desktop-online' },
      h('div', { class: 'dkt-oh' }, icon('globe'), h('b', null, `Read this window with ${svc}?`)),
      h('div', { class: 'draft dkt-text' }, String(s.online.text || '')),
      ui.safety(`This text goes to ${svc}. Your yes covers this window, this session.`, 'slow', 'eye'),
      h('div', { class: 'row' }, h('span', { class: 'grow' }),
        btn([icon('close'), 'No, stop'], { kind: 'ghost sm', onClick: () => post(s.id, 'stop') }),
        btn([icon('send'), `Send to ${svc}`], { kind: 'go sm', 'data-apd': 'desktop-online-yes', onClick: () => post(s.id, 'online', { yes: true }) })));
  }
  const stepLine = (st, program) => {
    const res = st.result === 'held' ? ui.chip('Held', { kind: 'slow' }) : st.result === 'yes' ? ui.chip('You approved', { kind: 'live' }) : st.result === 'no' ? ui.chip('You said no', { kind: 'idle' })
      : st.result === 'failed' ? ui.stateSign('Failed') : st.result === 'stopped' ? ui.chip(reasonLine(st.reason, program).text.replace(/\.$/, ''), { kind: 'idle' }) : null;
    return h('li', { class: 'dkt-step', 'data-result': st.result || 'done' }, h('span', { class: 'dkt-at' }, fmt.time(st.at)), h('span', null, stepWords(st)), res);
  };
  const pastLine = (s) => { const r = reasonLine(s.reason || 'done', s.program); return h('li', { class: 'dkt-past' }, h('span', { class: 'dkt-at' }, fmt.when(s.endedAt || s.startedAt)), h('span', null, s.program || ''), s.said ? h('span', { class: 'sub' }, s.said) : null, h('span', { class: 'grow' }), ui.chip(r.text.replace(/\.$/, ''), { kind: r.kind === 'done' ? 'live' : 'idle' })); };
  const marks = (s, near) => h('div', { class: 'dkt-marks' },
    s && s.online?.yes ? ui.mark('leaves', `Window text read by ${s.online.service}`) : s && s.online ? ui.mark('here', 'Window text stays here until your yes') : ui.mark('here', (s?.near ?? near) === 'network' ? 'Window text read on your network' : 'Window text read on this PC'),
    ui.mark('here', 'Typed text is never kept'), ui.mark('safe', 'Panic stops it'));

  async function load() {
    if (!alive) return;
    clearTimeout(timer);
    let list;
    try { list = await api(BASE); } catch (e) { if (e?.status === 404) { gone = true; root.replaceChildren(); return; } list = null; }
    if (!alive || gone) return;
    const r0 = list?.running;
    const run = r0 && (r0.mine === false || !id || r0.agentId === id) ? r0 : null;   // another person's session: the band line only
    const past = (list?.last || []).filter(s => !id || s.agentId === id).slice(0, 5);
    let steps = [];
    if (run && run.mine !== false && run.id) {
      try { const r = await api(`${BASE}/${encodeURIComponent(run.id)}`); steps = r?.steps || []; } catch {}
    }
    // how the last session ended, as one sign line, for ten minutes after it ended
    const lastEnd = !run && past[0] && past[0].reason && past[0].reason !== 'done' && Date.now() - Date.parse(past[0].endedAt || 0) < 600000 ? reasonLine(past[0].reason, past[0].program) : null;
    const parts = [];
    if (run && run.mine === false) parts.push(h('div', { class: 'dkt-sign' }, ui.safety(bandWords(run, ui), 'slow', 'window')));
    else if (run) {
      parts.push(head(run), run.goal ? h('div', { class: 'sub dkt-goal' }, run.goal) : null, handback(run), online(run),
        h('ol', { class: 'dkt-steps', 'data-apd': 'desktop-steps' }, steps.map((st) => stepLine(st, run.program))));
    } else if (lastEnd) parts.push(h('div', { class: 'dkt-sign', 'data-reason': past[0].reason }, ui.safety(lastEnd.text, 'slow', 'wait')));
    else parts.push(ui.empty('Ask in chat, for example: "Put my invoice totals into my spreadsheet."', 'window'));
    if (past.length) parts.push(ui.section('Earlier'), h('ol', { class: 'dkt-steps' }, past.map(pastLine)));
    parts.push(marks(run, list?.near));
    root.replaceChildren(...parts.filter(Boolean));
    if (live(run)) timer = setTimeout(load, 1500);
  }
  load();
  ui.on?.('desktop', () => load());
  ui.on?.('panic', () => load());
  const cleanup = () => { alive = false; clearTimeout(timer); };
  ui.onLeave?.(cleanup);
  return cleanup;
}

export const agentTabs = { desktop: { title: 'Desktop', async render(el, ui, agent) { return renderDesktop(el, ui, agent); } } };

// ---------- the band: in every desk window while a session runs, for every person; detail only for the one who started it
let band = null; let bandTimer = null; let bandOff = false; let bandSeq = 0;
async function paintBand(ui) {
  clearTimeout(bandTimer);
  if (bandOff || typeof document === 'undefined') return;
  const seq = ++bandSeq;
  let s = null;
  try { s = (await ui.api(BASE))?.running || null; }
  catch (e) { if (e?.status === 404) { bandOff = true; band?.remove(); band = null; return; } }
  if (seq !== bandSeq) return;   // a newer paint is on its way
  if (!band || !band.isConnected) {
    band = ui.h('div', { id: 'apd-desktop-band', role: 'status', hidden: true });
    const pane = document.getElementById('pane');
    if (pane) pane.prepend(band); else document.body.prepend(band);
  }
  const on = live(s);
  band.hidden = !on;
  if (on) {
    const mine = s.mine !== false && s.agentId;
    band.replaceChildren(ui.icon('window'), ui.h('span', null, bandWords(s, ui)),
      mine ? ui.btn('Open', { kind: 'ghost sm', 'aria-label': 'Open the Desktop tab', onClick: () => ui.go('agents', s.agentId, 'desktop') }) : null);
  } else band.replaceChildren();
  if (!document.hidden) bandTimer = setTimeout(() => paintBand(ui), on ? 2000 : 5000);
  else bandTimer = setTimeout(() => paintBand(ui), 15000);
}
/** Called by the shell at start (the manifest says "boot": true): the band shows in every window while a session runs. */
export function boot(ui) { css(ui); bandOff = false; paintBand(ui); }
