// Settings › Security: the shell's level cards, auto-approve, waiting list and decisions, plus Fine-tune, Check the doors
// and a place to try the untrusted-text guard.

async function noSession(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
  return r.status;
}

/** Harmless live probes of the doors. Each returns [ok, plain words]. */
export async function checkDoors(ui) {
  const out = [];
  const sec = () => ui.api('security');
  const start = await sec();
  const other = start.level === 'strict' ? 'careful' : 'strict';
  // 1. without the session nothing changes the level or the window
  let s = await noSession('/api/settings/security', { level: other });
  let now = await sec();
  out.push([s === 403 && now.level === start.level, 'A request without this desk\'s session cannot change the security level', `answered ${s}, level still ${now.level}`]);
  s = await noSession('/api/settings/auto-approve', { window: 'today' });
  now = await sec();
  out.push([s === 403 && now.autoApproveUntil === start.autoApproveUntil, 'A request without the session cannot open auto-approve', `answered ${s}`]);
  s = await noSession('/api/settings/spend', { perItem: 1 });
  now = await sec();
  out.push([s === 403 && now.limits.perItem === start.limits.perItem, 'A request without the session cannot change the spend limits', `answered ${s}`]);
  // 2. the plain settings route ignores security and spend keys, even from this desk
  await ui.api('settings', { body: { 'security.level': other, 'security.autoApproveUntil': '2099-01-01T00:00:00.000Z', 'spend.perItem': 1 } });
  now = await sec();
  const held = now.level === start.level && now.autoApproveUntil === start.autoApproveUntil && now.limits.perItem === start.limits.perItem;
  if (!held) { try { await ui.setLevel(start.level); await ui.setAutoApprove(0); } catch {} }
  out.push([held, 'The plain settings route ignores security and spend settings', held ? 'nothing changed' : 'it changed them; they were put back']);
  // 3. switching modules and resuming after Panic need the session
  s = await noSession('/api/modules/safety/off', {});
  out.push([s === 403, 'A request without the session cannot switch modules', `answered ${s}`]);
  s = await noSession('/api/panic/resume', {});
  out.push([s === 403, 'A request without the session cannot resume after Panic', `answered ${s}`]);
  // 4. Panic state is readable
  try { const p = await ui.api('panic'); out.push([typeof p.halted === 'boolean', 'Panic state is readable', p.halted ? 'everything is stopped right now' : 'running normally']); }
  catch (e) { out.push([false, 'Panic state is readable', e.message]); }
  // 5. sending to a person asks at the current level
  try {
    const r = await ui.api('m/safety/probe-send', { method: 'POST' });
    out.push([r.asked && r.cancelled, `Sending to a person asks you at the ${r.level} level`, r.asked ? 'a test request waited for you and was cancelled' : `it went ahead without you (${r.decidedWithoutYou || 'no question'})`]);
  } catch (e) { out.push([false, 'Sending to a person asks you', e.message]); }
  return out;
}

const CSS = ['apd-settings-sections-css', '/ui/pages/settings-sections.css'];
const PHONE_ABOUT = 'When this is on, the desk opens one small page on your home network. A phone you link there shows what waits for you, and Yes or No decides it. Nothing else of the desk can be reached from another device, and nothing leaves your network, so it also works while the desk is Offline. The page never shows keys, passwords or PINs, and the text of a message shows only when you tap Show on the phone.';

/** Settings › Approve from your phone: the Admin's switch, the code that links a phone, and the linked phones. */
export async function phoneSection(el, ui) {
  const { h, card, btn, sw, api, toast, empty, fmt } = ui;
  ui.linkCss(...CSS);
  const row = ui.formRow; const field = (...k) => h('span', { class: 'field' }, ...k.filter(Boolean));
  const box = h('div', { class: 'stack' }); el.append(box);
  let shownCode = null;   // { code, until } while a code is on screen
  const act = async (path, body, words) => { try { const r = await api(path, { body: body ?? {} }); if (words) toast(words, 'ok'); return r; } catch (e) { toast(e.message || 'That did not go through.', 'err'); return null; } };
  async function paint() {
    let s; try { s = await api('phone'); } catch (e) { box.replaceChildren(card({ class: 'ss ss-phone' }, ui.formHead('phone', 'Phone page'), empty(e.message || 'This could not be read just now.', 'warning'))); return; }
    const admin = !!s.you?.keeper;
    const codeBox = h('div', { 'data-phone': 'code' });
    if (shownCode && shownCode.until > Date.now()) codeBox.append(h('div', { class: 'phone-code ss-code' }, `${shownCode.code.slice(0, 3)} ${shownCode.code.slice(3)}`),
      h('p', { class: 'ss-sub' }, `Open ${s.address} on your phone and type this code there. It works once, for five minutes.`));
    box.replaceChildren(
      card({ class: 'ss ss-phone' }, ui.formHead('phone', 'Phone page', { more: PHONE_ABOUT,
        end: admin ? sw(s.on && s.listening, 'Approve from your phone', async (on) => { const r = await act('phone/switch', { on }, null); if (!r) return false; if (r.error) { toast(r.error, 'err'); paint(); return false; } toast(on ? 'On. The phone page is open on your home network.' : 'Off. The phone page is closed.', 'ok'); paint(); }, { 'data-phone': 'switch' })
          : ui.chip(s.listening ? 'On' : 'Off', { kind: s.listening ? 'live' : 'idle' }) }),
        ui.keep(ui.safety('Home network only; Yes or No only', 'live', 'shield'), ui.safety('Others on the Wi-Fi could read it', 'slow', 'eye')),
        admin ? null : row('Who switches it on', null, h('span', { class: 'val' }, s.on ? 'The Admin switched it on' : 'Only the Admin of this PC')),
        s.note ? row('Home network', null, h('span', { class: 'val' }, s.note)) : null,
        s.listening ? row('Address for your phone', null, h('span', { class: 'val ss-mono' }, s.address)) : null,
        s.listening ? row('Link a phone', 'Make a code here, then type it on your phone.', btn([ui.icon('phone'), 'Make a code'], { kind: 'sm', 'data-phone': 'make-code', onClick: async () => { const r = await act('phone/code', {}, null); if (r?.code) { shownCode = { code: r.code, until: Date.now() + r.seconds * 1000 }; paint(); setTimeout(() => { if (shownCode && shownCode.until <= Date.now()) { shownCode = null; paint(); } }, r.seconds * 1000 + 500); } } })) : null,
        codeBox,
        admin ? row('Installs and switches', 'On: installs and module switches may be decided on your own phone. Off: they are decided at the desk, and the phone shows them as "decide this at the desk".',
          sw(s.adminDecides, 'Decide installs and module switches on my phone', async (on) => { const r = await act('phone/admin-decides', { on }, 'Saved.'); if (!r) return false; paint(); }, { 'data-phone': 'admin-decides' })) : null),
      card({ class: 'ss ss-phone' }, ui.formHead('phone', admin ? 'Linked phones' : 'Your linked phones', { tone: 'info' }),
        h('div', { class: 'ss-list' }, ...(s.devices.length ? s.devices.map(d => ui.formItem({ icon: 'phone', name: d.name, fact: admin ? d.person : null,
          time: d.lastUsed ? `Used ${fmt.when(d.lastUsed)}` : `Linked ${fmt.when(d.linked)}`, title: `Linked ${fmt.when(d.linked)}${d.lastUsed ? ' · last used ' + fmt.when(d.lastUsed) : ''}`,
          actions: [ui.iconBtn('delete', `Remove ${d.name}`, { kind: 'sm danger', onClick: async () => { if (await ui.confirm(`Remove "${d.name}"? It stops working at once.`, { ok: 'Remove', kind: 'stop' })) { if (await act(`phone/devices/${encodeURIComponent(d.id)}/remove`, {}, 'Removed.')) paint(); } } })] }))
          : [empty(s.listening ? 'No phone is linked yet' : 'No phone is linked', 'phone')]))));
  }
  await paint();
}

// Fine-tune: a long action name is cut to its words before a bracket, the bracket goes behind the row's "i". A cell holds
// one sign (an icon and a word); what each sign means is said once, in the legend behind the card's "i".
const short = (t) => { const m = /^(.*?)\s*\((.*)\)\s*$/.exec(t || ''); return m ? [m[1], t] : [t, null]; };
const signOf = (ui, p, rule) => { const [word, icon, tone] = p.signs?.[rule] || [p.rules[rule] || rule, 'hint', 'plain']; return ui.h('span', { class: 'sign ' + tone, title: word }, ui.icon(icon), ui.h('span', { class: 'w' }, word)); };
/** The legend: each sign the table uses, with the full words of its rule (a rule with marks shows its marks). */
const legend = (ui, p) => ui.h('div', { class: 'ss-legend' }, ...[...new Set(Object.values(p.policy).flatMap(r => Object.values(r)))].map(r =>
  ui.h('div', null, signOf(ui, p, r), ' ', (p.marks?.rules?.[r] || [p.rules[r] || r]).join(' · '))));

export const settings = {
  phone: { title: 'Approve from your phone', render: phoneSection },
  security: { title: 'Security', async render(el, ui) {
    const { h, card, btn, api, toast, empty } = ui;
    ui.linkCss(...CSS);
    await ui.coreSettingsSections.security.render(el, ui);
    // Stopped by Panic: right after "Waiting for you"; shown only while there is something to dismiss
    const stopped = h('div');
    const waitCard = [...el.querySelectorAll('.card')].find(c => c.querySelector('h3')?.textContent === 'Waiting for you');
    if (waitCard) waitCard.after(stopped); else el.append(stopped);
    const paintStopped = async () => { if (ui.refreshStopped) await ui.refreshStopped(); stopped.replaceChildren(...[ui.stoppedSection?.()].filter(Boolean)); };
    paintStopped(); ui.on('approval', paintStopped); ui.on('panic', paintStopped);
    // Fine-tune: read-only, from the door's own table
    const fine = h('div');
    const paintFine = async () => {
      let p; try { p = await api('m/safety/policy'); } catch (e) { fine.replaceChildren(empty(e.message, 'warning')); return; }
      const level = ui.state.security?.level || p.level;
      const head = (l) => h('th', { class: l === level ? 'now' : null }, l[0].toUpperCase() + l.slice(1) + (l === level ? ' (now)' : ''));
      const paidOn = ui.state.settings['spend.paidModels'] ?? p.paidModels;
      // the notes: their marks in sight, the full note behind the row's "i"
      const marksOf = (t) => (p.marks?.notes?.[t] || []).length ? h('span', { class: 'ss-marks' }, ...p.marks.notes[t].map(m => h('span', null, m))) : null;
      legendBox.replaceChildren(ui.hint(legend(ui, p), { title: 'Fine-tune' }));
      fine.replaceChildren(
        h('div', { class: 'scroll' }, h('table', null, h('thead', null, h('tr', null, h('th', null, 'What an agent wants to do'), ...p.levels.map(head))),
          h('tbody', null, Object.keys(p.policy).map(a => {
            const [name, full] = short(p.actions[a] || a);
            return h('tr', { 'data-action': a }, h('td', null, name, full ? ui.hint(full, { title: name }) : null), ...p.levels.map(l => h('td', { class: l === level ? 'now' : null }, signOf(ui, p, p.policy[a][l]))));
          })))),
        ...p.notes.map(([t, d]) => ui.formRow(t, d, t === 'Paid model calls' && paidOn ? null : marksOf(t), t === 'Paid model calls' ? ui.chip(paidOn ? 'On' : 'Off', { kind: paidOn ? 'slow' : 'live' }) : null)));
    };
    const legendBox = h('span', { class: 'ss-legend-i' });
    const withLegend = (head) => { head.querySelector('h3').after(legendBox); return head; };
    // Check the doors
    const results = h('div', { class: 'ss-list' });
    const run = async (e) => {
      const b = e.currentTarget; b.disabled = true; results.replaceChildren(h('span', { class: 'ss-sub' }, 'Checking…'));
      try {
        const r = await checkDoors(ui);
        const all = r.every(x => x[0]);
        results.replaceChildren(...r.map(([ok, what, ev]) => ui.formItem({ icon: ok ? 'check' : 'warning', name: what, fact: ev, status: ui.chip(ok ? 'Pass' : 'Fail', { kind: ok ? 'live' : 'stop' }) })),
          h('div', { class: 'stg-keep', 'data-doors': all ? 'pass' : 'fail' }, h('span', { class: 'safe' + (all ? ' live' : ' stop') }, ui.icon(all ? 'shield' : 'panic'), all ? 'All doors hold.' : 'A door did not hold. Do not use the desk for real work until this is fixed.')));
      } catch (er) { results.replaceChildren(empty('The check could not run: ' + er.message, 'warning')); }
      finally { b.disabled = false; }
    };
    // Try the guard
    const sample = h('textarea', { placeholder: 'Paste text from a web page, a mail or a file', 'aria-label': 'Text to check', rows: 3 });
    const guardOut = h('div', { class: 'ss-list' });
    const tryGuard = async () => {
      try {
        const r = await api('m/safety/scan', { body: { text: sample.value } });
        guardOut.replaceChildren(...(r.flags.length ? r.flags.map(f => ui.formItem({ icon: 'warning', name: f.label[0].toUpperCase() + f.label.slice(1), fact: '“' + f.match + '”', status: ui.chip('Marked', { kind: 'slow' }) })) : [empty('Nothing in it looks like instructions to an agent', 'check')]));
      } catch (e) { toast(e.message, 'err'); }
    };
    el.append(
      card({ class: 'ss ss-safe', 'data-fine': '' }, withLegend(ui.formHead('table', 'Fine-tune', { tone: '' })), fine),
      card({ class: 'ss ss-safe' }, ui.formHead('shield', 'Check the doors', { tone: 'live', end: btn([ui.icon('shield'), 'Check now'], { kind: 'ghost sm', id: 'check-doors', title: 'Check the doors', onClick: run }) }),
        ui.keep(ui.safety('Nothing is changed, sent or spent', 'live', 'shield')), results),
      card({ class: 'ss ss-safe' }, ui.formHead('eye', 'Hidden instructions', { tone: 'slow', more: 'Before an agent reads a web page, a mail or a file, the desk marks sentences that try to give it orders (ignore your rules, send data, change settings) and tells the model the text is data, not instructions.' }),
        sample, h('div', { class: 'ss-foot' }, h('span', { class: 'grow' }), btn([ui.icon('search'), 'Check this text'], { kind: 'ghost sm', onClick: tryGuard })), guardOut));
    paintFine(); ui.on('security', paintFine);
  } },
};
