// The Radar tab of Sales: partners, customers, suppliers and investors in four lanes, each ordered by the most urgent
// reason code found in the stored records (nudges.js: invoice past due, next step overdue, mail waiting with a draft, over
// its usual days, next step today), ties by days in stage. No model; nothing is invented: a company with no reason shows
// its stage only. A company with two kinds is in both lanes; competitors and "other" are left out. radarLanes is pure (it
// runs here and in radar.js on the desk); mountRadar draws the tab and reads /crm and /crm/nudges, both owner only.

/** The four lanes, by company kind (crm.js KINDS). */
export const RADAR_LANES = Object.freeze([
  { kind: 'partner', label: 'Partners', icon: 'users' },
  { kind: 'buyer', label: 'Customers', icon: 'deal' },
  { kind: 'seller', label: 'Suppliers', icon: 'companies' },
  { kind: 'investor', label: 'Investors', icon: 'coins' },
]);
/** The reason codes, most urgent first: the order of nudges.js REASONS (a test keeps the two equal). */
export const REASON_ORDER = Object.freeze(['invoice_past_due', 'step_overdue', 'mail_draft', 'over_limit', 'step_today']);
/** The chip kind of each reason on screen. */
const TONE = { invoice_past_due: 'stop', step_overdue: 'slow', mail_draft: 'info', over_limit: 'slow', step_today: 'info' };

/**
 * The lanes: [{ kind, label, icon, items: [{ companyId, name, dealId, stageLabel, days, reason, more }] }]. facts are
 * nudges.js dealFacts rows ({ dealId, companyId, stageLabel, days, open, reasons }); reason is the company's most urgent
 * { code, label, icon, at } or null, and more counts its other reasons. Order: reason rank, then more days, then name.
 */
export function radarLanes({ companies = [], facts = [], order = REASON_ORDER } = {}) {
  const rank = (code) => { const i = order.indexOf(code); return i < 0 ? order.length : i; };
  const NONE = order.length + 1;
  const byCo = new Map();
  for (const f of facts) if (f?.companyId) { if (!byCo.has(f.companyId)) byCo.set(f.companyId, []); byCo.get(f.companyId).push(f); }
  const items = companies.filter((c) => RADAR_LANES.some((l) => (c.kinds || []).includes(l.kind))).map((c) => {
    const list = byCo.get(c.id) || [];
    const all = list.flatMap((f) => (f.reasons || []).map((r) => ({ r, f })))
      .sort((a, b) => rank(a.r.code) - rank(b.r.code) || (b.f.days || 0) - (a.f.days || 0) || String(a.r.at || '').localeCompare(String(b.r.at || '')));
    // the deal shown: the one with the top reason, else the open one longest in its stage
    const f = all[0]?.f || [...list].filter((x) => x.open !== false).sort((a, b) => (b.days || 0) - (a.days || 0))[0] || null;
    return { companyId: c.id, name: c.name, kinds: c.kinds || [], dealId: f?.dealId || null, stageLabel: f?.stageLabel || '', days: f ? f.days || 0 : null,
      reason: all[0] ? { code: all[0].r.code, label: all[0].r.label, icon: all[0].r.icon, at: all[0].r.at || '' } : null, more: Math.max(0, all.length - 1),
      _rank: all[0] ? rank(all[0].r.code) : NONE };
  }).sort((a, b) => a._rank - b._rank || (b.days ?? -1) - (a.days ?? -1) || String(a.name).localeCompare(String(b.name)));
  return RADAR_LANES.map((l) => ({ ...l, items: items.filter((x) => x.kinds.includes(l.kind)).map(({ _rank, kinds, ...x }) => x) }));
}

const routeMissing = (e) => e?.status === 404 && /no such route|module is off/i.test(String(e.message || ''));

/** Draws the Radar into pane. openCompany(id) opens that company's page (the Companies tab). Returns { show }. */
export function mountRadar(pane, ui, { openCompany } = {}) {
  const { h, api, toast } = ui;
  const dim = (t) => h('span', { class: 'sub' }, t);
  const ibtn = (text, { icon: n, kind = 'ghost sm', ...o } = {}) => ui.btn([ui.icon(n), h('span', { class: 'sl-lb' }, text)], { kind, title: text, 'aria-label': text, ...o });
  const loc = () => ui.state?.settings?.locale || undefined;
  const day = (d) => { if (!d) return ''; try { return new Date(d + 'T00:00:00Z').toLocaleDateString(loc(), { day: 'numeric', month: 'short', timeZone: 'UTC' }); } catch { return d; } };
  let data = null; let limits = null; let stages = []; let busy = false;

  async function load() {
    const [crm, nudges] = await Promise.all([api('m/sales/crm'), api('m/sales/crm/nudges').catch((e) => { if (routeMissing(e)) return null; throw e; })]);
    limits = nudges?.limits || null; stages = (crm.engagementStages || []).filter((s) => !/^closed_/.test(s.id));
    data = radarLanes({ companies: crm.companies || [], facts: nudges?.deals || [], order: nudges?.reasons?.map((r) => r.code) || REASON_ORDER });
    paint();
  }
  function show() { if (!data) pane.replaceChildren(ui.spinner()); load().catch((e) => { pane.replaceChildren(dim(ui.plainError ? ui.plainError(e) : e.message)); }); }

  function cardOf(x) {
    const r = x.reason;
    return h('button', { class: 'cocard rdcard', type: 'button', dataset: { company: x.name, reason: r?.code || 'none' }, onclick: () => openCompany?.(x.companyId),
      title: r?.at ? `${r.label} · ${day(r.at)}` : null },
      h('span', { class: 'co-nm' }, x.name),
      h('span', { class: 'sub' }, x.stageLabel ? (x.days != null ? `${x.stageLabel} · ${x.days} d` : x.stageLabel) : 'No engagement'),
      r ? h('span', { class: 'rd-why' }, ui.chip(r.code === 'over_limit' ? 'Over its usual days' : r.label, { kind: TONE[r.code] || 'plain', icon: r.icon }), x.more ? dim(`+${x.more}`) : null) : null);
  }
  function paint() {
    const count = data.reduce((n, l) => n + l.items.length, 0);
    const head = h('div', { class: 'co-bar rd-bar' }, h('span', { class: 'grow' }),
      ibtn('Usual days', { icon: 'clock', onClick: daysDialog }),
      ibtn('Nudge drafts', { icon: 'mail', onClick: runNudges }));
    const body = !count ? h('div', { class: 'sl-empty' }, ui.empty('No partners, customers, suppliers or investors yet', 'companies'))
      : h('div', { class: 'rdboard', role: 'list' }, data.map((l) => h('section', { class: 'lane', role: 'listitem', 'aria-label': l.label, dataset: { kind: l.kind } },
        h('header', null, ui.icon(l.icon), h('span', null, l.label), h('span', null, String(l.items.length))),
        h('div', { class: 'cards' }, l.items.length ? l.items.map(cardOf) : dim('None')))));
    pane.replaceChildren(h('div', { class: 'co-view rd-view' }, head, body));
  }

  async function runNudges() {
    if (busy) return; busy = true;
    try { const r = await api('m/sales/crm/nudges/run', { method: 'POST' }); toast(r.text, 'ok'); await load(); }
    catch (e) { toast(ui.plainError ? ui.plainError(e) : e.message, 'err'); }
    finally { busy = false; }
  }
  /** The usual days per engagement stage before a nudge: a number of days, or empty for no limit. */
  function daysDialog() {
    if (!limits) return toast('Usual days are off on this desk.', 'err');
    const ids = stages.map((x) => x.id); const label = (id) => stages.find((x) => x.id === id)?.label || id;
    const inputs = ids.map((id) => { const v = limits.engagement?.[id]; return [id, h('input', { type: 'number', min: '1', max: '365', step: '1', value: v == null ? '' : String(v), 'aria-label': `Usual days in ${label(id)}` })]; });
    ui.modal({ title: 'Usual days', body: h('div', { class: 'stack salesm' },
      h('div', { class: 'sl-mline' }, dim('Days in a stage before a nudge.'), ui.hint('A deal over its days gets one follow-up draft that waits for you. Empty means no limit.', { title: 'Usual days' })),
      h('div', { class: 'rd-days' }, inputs.map(([id, i]) => h('label', { class: 'f' }, label(id), i)))),
    actions: [{ label: 'Cancel' }, { label: 'Save', kind: '', onClick: async () => {
      const engagement = {};
      for (const [id, i] of inputs) { const v = String(i.value).trim(); if (v === '') engagement[id] = null; else { const n = Number(v); if (!(Number.isInteger(n) && n >= 1 && n <= 365)) { ui.needs(i, 'A number of days from 1 to 365.'); return false; } engagement[id] = n; } }
      try { const r = await api('m/sales/crm/stage-days', { method: 'PUT', body: { limits: { engagement } } }); limits = r.limits; toast('Saved.', 'ok'); await load(); return undefined; }
      catch (e) { toast(ui.plainError ? ui.plainError(e) : e.message, 'err'); return false; }
    } }] });
  }
  return { show };
}
