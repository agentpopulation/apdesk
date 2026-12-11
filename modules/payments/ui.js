// Settings › Payments: limits, what was spent, the paid-models switch, the spend log.
const CSS = ['apd-settings-sections-css', '/ui/pages/settings-sections.css'];
const DECISION = { approved: ['Allowed', 'live'], denied: ['Refused', 'stop'], waiting: ['Waiting for you', 'slow'], timeout: ['Nobody decided', 'idle'], halted: ['Stopped', 'idle'], aborted: ['Cancelled', 'idle'], recorded: ['Recorded', 'plain'] };

export const settings = {
  payments: {
    title: 'Payments',
    async render(el, ui) {
      const { h, api, card, btn, toast, fmt, meter, table } = ui;
      ui.linkCss(...CSS);
      const row = ui.formRow;
      const cur = ui.state.settings.currency || undefined;   // none set: plain numbers, no guessed symbol
      const inputs = {}; const spentBox = h('div'); const logBox = h('div'); const paidBox = h('div');
      // the owner's currency is named by its code beside each limit; every amount on the page goes through fmt.money
      const field = (k, label) => { inputs[k] = h('input', { type: 'text', inputmode: 'numeric', 'aria-label': label }); return h('span', { class: 'field' }, cur ? h('span', { class: 'ss-cur' }, cur) : null, inputs[k]); };
      const save = btn([ui.icon('save'), 'Save limits'], { onClick: async () => {
        const body = {}; for (const k of ['perItem', 'perDay', 'perMonth']) { const v = Number(String(inputs[k].value).replace(/[^\d.]/g, '')); if (!(v >= 0)) return toast('Limits are amounts like 2000.', 'err'); body[k] = Math.round(v * 100); }
        try { ui.state.security = await api('settings/spend', { body }); toast('Limits saved', 'ok'); paint(); } catch (e) { toast(e.message, 'err'); }
      } });
      el.append(
        card({ class: 'ss ss-pay' }, ui.formHead('coins', 'Spend limits', { tone: 'slow', more: 'Above any of these the desk always asks you, even inside an auto-approve window.' }),
          ui.keep(ui.safety('Above these, the desk always asks', 'slow', 'coins')),
          row('Per item', null, field('perItem', 'Per item')), row('Per day', null, field('perDay', 'Per day')), row('Per month', 'All purchases this month, paid model calls included.', field('perMonth', 'Per month')),
          h('div', { class: 'ss-foot' }, h('span', { class: 'grow' }), save)),
        card({ class: 'ss ss-pay' }, ui.formHead('bars', 'Spent', { tone: 'info' }), spentBox,
          ui.keep(ui.safety('The desk never pays by itself', 'live', 'shield'), ui.hint('The desk never pays. An allowed spend means you agreed to it; you make the payment yourself.', { title: 'Payments' }))),
        card({ class: 'ss ss-pay' }, ui.formHead('models', 'Paid models', { tone: '' }), paidBox),
        card({ class: 'ss ss-pay' }, ui.formHead('history', 'Spend log', { tone: '', more: 'Every spend an agent asked for, and what you decided.' }), logBox));
      // one switch for every key that costs money, for every person on this PC: the Admin's, changed only from this window
      const notAdmin = !!(ui.state.multi && ui.state.me && !ui.state.me.keeper);
      function paintPaid(on) {
        paidBox.replaceChildren(row('Paid model calls', (on ? 'On: paid keys may be called. Your spend limits still apply.' : 'Off: no paid model key is called. Free models on the Free API, models on this PC, keys you marked Free tier and your own servers on this PC or your network still are.') + (notAdmin ? ' The Admin of this PC switches this.' : ''),
          notAdmin ? ui.chip(on ? 'On' : 'Off', { kind: on ? 'slow' : 'live' }) : ui.sw(on, 'Paid model calls', async (next) => {
            if (next && !await ui.confirm('This switches on paid calls for every key at once. They are billed by the providers. Your spend limits still apply.', { title: 'Switch on paid model calls?', ok: 'Switch on' })) return false;
            await api('settings/paid-models', { body: { on: next } }); ui.state.settings['spend.paidModels'] = next; paintPaid(next);
          }, { 'data-apd': 'paid-switch' })),
          ui.keep(on ? ui.safety('Paid calls on; limits still apply', 'slow', 'coins') : ui.safety('No paid model key is called', 'live', 'shield')));
      }
      paintPaid(ui.state.settings['spend.paidModels'] === true);
      ui.on('settings', (c) => { if (c && 'spend.paidModels' in c) { ui.state.settings['spend.paidModels'] = c['spend.paidModels']; paintPaid(c['spend.paidModels'] === true); } });
      async function paint() {
        try {
          const s = await api('security'); const l = s.limits;
          for (const k of ['perItem', 'perDay', 'perMonth']) if (document.activeElement !== inputs[k]) inputs[k].value = String(Math.round((l[k] || 0) / 100));
          const r = await api('/api/m/payments/log');
          // some of today's model calls may have a cost the desk cannot know; they still count toward the limit at list price
          const unk = r.unknownToday || { minor: 0, calls: 0 };
          spentBox.replaceChildren(
            ...[
              row('Today', null, h('span', { class: 'field' }, meter(l.perDay ? s.spentToday / l.perDay : 0), h('span', { class: 'val' }, `${fmt.money(s.spentToday, cur)} of ${fmt.money(l.perDay, cur)}`))),
              row('This month', null, h('span', { class: 'field' }, meter(l.perMonth ? s.spentMonth / l.perMonth : 0), h('span', { class: 'val' }, `${fmt.money(s.spentMonth, cur)} of ${fmt.money(l.perMonth, cur)}`))),
              // a day or month limit of 0 is no limit set: the model door makes no paid call (contracts/MODEL-DOOR.md)
              l.perDay === 0 || l.perMonth === 0 ? ui.keep(h('span', { class: 'safe', 'data-apd': 'paid-off' }, ui.icon('coins'), 'No limits set: no paid model is called'), ui.hint('No limits are set, so a payment asks you every time and no paid model is called. Free and local models work.', { title: 'No limits' })) : null,
              unk.calls ? ui.keep(h('span', { class: 'safe', 'data-apd': 'unknown-spend' }, ui.icon('coins'), `${unk.calls} call${unk.calls === 1 ? '' : 's'} today had an unknown cost`), ui.hint(`About ${fmt.money(unk.minor, cur)} at the providers' list price is counted toward your daily limit for ${unk.calls === 1 ? 'it' : 'them'}, so no limit is passed unseen.`, { title: 'Unknown cost' })) : null,
            ].filter(Boolean));
          logBox.replaceChildren(table([
            { key: 'at', label: 'When', render: (x) => fmt.when(x.at) },
            { key: 'what', label: 'What', render: (x) => x.url ? h('a', { href: x.url, target: '_blank', rel: 'noopener noreferrer' }, x.what) : x.what },
            { key: 'agentId', label: 'Who asked', render: (x) => ui.agent(x.agentId)?.name || x.agentId || 'You' },
            { key: 'amount', label: 'Amount', render: (x) => fmt.money(x.amount, x.currency || cur) },
            { key: 'decision', label: 'Decision', render: (x) => { const [w, k] = DECISION[x.decision] || [x.decision, 'plain']; return ui.chip(w + (x.how === 'auto' ? ' (auto)' : x.how === 'level' ? ' (within limits)' : ''), { kind: k }); } },
          ], r.items, { empty: 'No spend requests yet' }));
        } catch (e) { toast(e.message, 'err'); }
      }
      paint(); ui.on('payments', paint); ui.on('approval', paint); ui.on('security', paint);
    },
  },
};
