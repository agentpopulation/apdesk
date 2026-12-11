// "Every…": the card that makes a finished ask regular. Chat and Tasks import it lazily and call
// openRegular({ ui, text, agentId, title, chatId }) or openRegular(ui, { text, agentId, title, chatId }).
// Nothing is saved until the owner presses Save; the time is read by rules on the desk (POST /api/m/flows/regular), never by a model.
const CHOICES = [['Every day', 'day'], ['Every weekday', 'weekday'], ['Every week', 'week'], ['Every month', 'month'], ['Own words', 'words']];

function style() {
  if (typeof document === 'undefined' || !document?.head || document.getElementById('flows-regular-style')) return;
  const s = document.createElement('style'); s.id = 'flows-regular-style';
  s.textContent = `.fl-reg{display:flex;flex-direction:column;gap:10px;width:100%}.fl-reg label{display:flex;flex-direction:column;gap:4px;font-size:13px;color:var(--dim)}
.fl-reg input,.fl-reg textarea{width:100%;box-sizing:border-box}.fl-reg textarea{min-height:64px}.fl-reg .seg{flex-wrap:wrap}.fl-reg-next{font-size:12.5px;color:var(--dim);min-height:1.2em}`;
  document.head.append(s);
}

/** Resolves to { ok: true, line, schedule } after Save, { ok: false, cancelled: true } on Cancel, or { ok: false, line } when Schedules is off. */
export function openRegular(a, b) {
  const { ui, text = '', agentId = 'coordinator', title = '', chatId = null } = b ? { ...b, ui: a } : (a || {});
  const place = ui.placeName?.('flows') || 'Schedules';   // his own name for the place, when he renamed it
  if (!ui.moduleOn?.('flows')) {
    const line = `${place} is off. Switch on ${place} to make this regular.`;
    ui.toast?.(line); return Promise.resolve({ ok: false, line });
  }
  style();
  const { h, api, fmt } = ui;
  return new Promise((resolve) => {
    let settled = false; const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    let choice = 'day'; let reading = null; let seq = 0; let saving = false; let closed = false;
    const ask = h('textarea', { 'aria-label': 'Ask' }, String(text)); ask.value = String(text);
    const time = h('input', { type: 'time', value: '09:00', 'aria-label': 'Time' }); time.value = '09:00';
    const words = h('input', { type: 'text', placeholder: 'every Monday at 9', 'aria-label': 'How often, in your words' });
    const timeRow = h('label', null, 'Time', time);
    const wordsRow = h('label', null, 'Your words', words); wordsRow.hidden = true;
    const next = h('div', { class: 'fl-reg-next', 'aria-live': 'polite' });
    const who = ui.agentLine?.(agentId) || 'Manager';

    async function read() {
      const mine = ++seq;
      const body = choice === 'words' ? { choice, words: words.value, time: time.value } : { choice, time: time.value };
      if (choice === 'words' && !words.value.trim()) { reading = null; next.textContent = ''; return; }
      try {
        const r = await api('m/flows/regular', { body });
        if (mine !== seq) return;
        reading = r;
        next.textContent = r.ok ? `${r.text} · next ${fmt.when(r.next[0])}${r.next.length > 1 ? ' · then ' + r.next.slice(1).map(fmt.when).join(', ') : ''}` : r.error;
      } catch (e) { if (mine === seq) { reading = null; next.textContent = ui.plainError ? ui.plainError(e) : String(e?.message || e); } }
    }
    // an edit drops the old reading at once, so Save never posts a time the card no longer shows
    let timer = null; const soon = () => { reading = null; next.textContent = ''; clearTimeout(timer); timer = setTimeout(read, 300); };
    words.addEventListener('input', soon); time.addEventListener('input', soon); time.addEventListener('change', soon);
    const how = ui.seg(CHOICES.map(c => c[0]), 0, (_, i) => { choice = CHOICES[i][1]; wordsRow.hidden = choice !== 'words'; timeRow.hidden = choice === 'words'; reading = null; next.textContent = ''; if (choice === 'words') { soon(); setTimeout(() => words.focus?.(), 30); } else read(); });

    const body = h('div', { class: 'fl-reg' },
      h('label', null, 'Ask', ask),
      h('label', null, 'How often', how), timeRow, wordsRow, next,
      h('label', null, 'Done by', h('span', null, who)),
      h('div', { class: 'fl-reg-next' }, 'Anything it sends to a person still asks you first.'));

    const save = async () => {
      if (saving) return false;   // one press, one schedule
      const prompt = String(ask.value || '').trim();
      if (!prompt) { next.textContent = 'Say what should happen when it runs.'; return false; }
      saving = true;
      if (!reading) { clearTimeout(timer); await read(); }   // pressed before the fresh reading came: read it now
      if (!reading?.ok) { saving = false; if (!next.textContent) next.textContent = 'Pick how often it runs.'; return false; }
      try {
        const s = await api('m/flows/schedules', { body: { regular: true, cron: reading.cron, when: reading.text, prompt, agentId, title: String(title || '').trim() || prompt.slice(0, 60), ...(chatId ? { chatId } : {}) } });
        const line = `Saved. It shows in ${place}.`;
        ui.toast(h('span', null, 'Saved. It shows in ', h('a', { href: '#/flows' }, place), '.'), 'ok');
        done({ ok: true, line, schedule: s });
        return true;
      } catch (e) { saving = false; next.textContent = ui.plainError ? ui.plainError(e) : String(e?.message || e); if (closed) done({ ok: false, line: next.textContent }); return false; }
    };
    ui.modal({ title: 'Make it regular', body, actions: [{ label: 'Cancel' }, { label: 'Save', kind: ' ', onClick: save }], onClose: () => { closed = true; clearTimeout(timer); if (!saving) done({ ok: false, cancelled: true }); } });
    read();
  });
}
