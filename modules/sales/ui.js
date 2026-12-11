// Sales page (template t3, list + detail, with the board of t4): the head (title, tabs, the one reassurance), the totals as
// tiles, a quiet coach note, the pipeline board (drag and drop, Move, or the stage box from the keyboard) or the table or
// Outreach, and the picked lead beside it (a drawer over the board at narrow widths).
// Tabs: Leads (all of the above), Contacts, Companies, Deals (ui-crm.js), Radar (ui-radar.js). The look is ./ui.css, every rule under .view.salesv.
import { mountCrm, narrow, drawerOn, drawerOff, focusSoon } from './ui-crm.js';
import { mountRadar } from './ui-radar.js';
// The Sales expert's own avatar beside the coach note, drawn by the Agents page's helper (the role avatar when that page is not there)
let agentAvatar = null; import('/modules/agents/ui.js').then((m) => { agentAvatar = m.avatarEl || null; }, () => {});
const STAGES = [['new', 'New'], ['researched', 'Researched'], ['drafted', 'Drafted'], ['talks', 'In talks']];
const S_IDX = Object.fromEntries(STAGES.map(([id], i) => [id, i]));
const CHANNEL = { email: 'Email draft', linkedin: 'LinkedIn message', whatsapp: 'WhatsApp message', text: 'Text' };
// the one status of a draft: its words and its chip kind
const STATUS = { copy: ['Copy only', 'plain'], waiting: ['Waiting for you', 'slow'], approved: ['Approved, not sent', 'slow'], sent: ['Sent', 'live'], 'not sent': ['Not sent', 'stop'] };
const chanIcon = (c) => (c === 'email' ? 'mail' : 'message');
// ready asks while there are no leads: each fills Chat's box (kit.readyAsks); nothing is sent from them
const SALES_ASKS = [
  { icon: 'search', label: 'Find ten leads', needs: 'search', needsBusiness: true, text: 'Find ten leads for what I sell: independent cafes and bakeries in Toronto, Accra and Kuala Lumpur, with the page that names each one.' },
  { icon: 'mail', label: 'Draft a first mail', needsBusiness: true, text: 'Draft a short first mail to Ana Souza, buyer for a hotel group in São Paulo, about what I sell. Under 120 words, friendly and plain.' },
  { icon: 'edit', label: 'Write a follow-up', text: 'Write a polite follow-up to Kenji Watanabe in Osaka, who has not answered my first mail from last week.' },
];

function css() {
  if (typeof document === 'undefined' || document.getElementById('sales-css')) return;
  document.head.append(Object.assign(document.createElement('link'), { id: 'sales-css', rel: 'stylesheet', href: '/modules/sales/ui.css' }));
}

let st = { mode: 0, pick: null, data: null, job: null, tab: 0, drawer: false };
const TABS = [{ label: 'Leads', icon: 'sales' }, { label: 'Contacts', icon: 'contact' }, { label: 'Companies', icon: 'companies' }, { label: 'Deals', icon: 'deal' }, { label: 'Radar', icon: 'route' }];

/**
 * "Approve and send", from any screen. Fetches the draft as stored now, hands it to onFresh (so a card can repaint),
 * shows all of what will be sent (To, subject, full body) and only that confirm's "Send" approves: the shown values go
 * back with the press and the server refuses if the stored draft no longer matches. Returns the decided approval row,
 * or null when the owner cancels. Throws with the reason when nothing was approved.
 */
export async function confirmAndSend(ui, draftId, { onFresh } = {}) {
  const { h, api } = ui;
  const r = await api(`m/sales/drafts/${draftId}`);
  onFresh?.(r.draft, r.send);
  const s = r.send;
  if (!s) throw new Error('This text is for copying. It cannot be sent from here.');
  if (!s.to) throw new Error('This draft has no address yet. Add an address first.');
  // the send check (code, no model): a hard stop asks nothing; warnings sit above the text the owner approves
  if (r.check?.stops?.length) throw new Error(`${r.check.stops.join('. ')}. Nothing was sent.`);
  const warns = r.check?.warns || [];
  const shown = h('div', { class: 'stack salesm' },
    warns.length ? h('div', { class: 'sl-warns' }, warns.map(w => h('div', { class: 'sl-warn' }, '! ', w.text))) : null,
    h('div', null, h('b', null, 'To: '), s.to),
    h('div', null, h('b', null, 'Subject: '), s.subject),
    h('div', { class: 'draft', style: { whiteSpace: 'pre-wrap' } }, s.body),
    r.mailOn ? null : h('div', { class: 'sub' }, 'Mail is off, so it will be marked approved but not sent.'));
  if (!(await ui.confirm(shown, { ok: 'Send', title: 'Send this mail?' }))) return null;
  const p = await api(`m/sales/drafts/${draftId}/send`, { body: { to: s.to, subject: s.subject, body: s.body } });
  const row = p.approvalId ? await ui.decide(p.approvalId, 'approve') : null;
  if (row?.status !== 'approved') throw new Error('The draft changed. Look at it again.');
  return row;
}

/** What a place on the Home feed opens (#/sales/drafts/<id>, #/sales/companies/<id>, #/sales/outreach, #/sales/radar); null for the page itself. */
export function routeView(parts = []) {
  const [where, id] = parts || [];
  if (where === 'drafts' || where === 'outreach') return { tab: 0, mode: 2, draftId: where === 'drafts' && id ? id : null, companyId: null };
  if (where === 'companies') return { tab: 2, mode: null, draftId: null, companyId: id || null };
  if (where === 'radar') return { tab: 4, mode: null, draftId: null, companyId: null };
  return null;
}

export const pages = {
  sales: {
    title: 'Sales',
    async render(el, ui, route) {
      const { h, fmt, api, toast } = ui;
      css();
      el.classList.add('salesv');
      st.drawer = false;
      const goTo = routeView(route?.parts);
      if (goTo) { st.tab = goTo.tab; if (goTo.mode != null) st.mode = goTo.mode; st.wantDraft = goTo.draftId; }
      /** A button with its icon; its words stay its name (a narrow window shows the icon alone, named by aria-label and title). */
      const btn = (text, { icon: n, kind = 'ghost', title, ...o } = {}) => ui.btn(n ? [ui.icon(n), h('span', { class: 'sl-lb' }, text)] : text, { kind, title: title || (n ? text : undefined), 'aria-label': n ? text : undefined, ...o });
      const title = ui.label('sales', 'Sales');
      const money = (minor, cur) => (minor == null ? 'value not set' : fmt.money(minor, cur));
      const contactUrl = (l) => (String(l.contactOther || '').match(/https?:\/\/\S+/) || [])[0] || '';
      const contact = (l) => l.contactName ? `${l.contactName}${l.contactRole ? ' · ' + l.contactRole : ''}` : (l.email || (contactUrl(l) ? h('a', { href: contactUrl(l), target: '_blank', rel: 'noopener noreferrer', onclick: (e) => e.stopPropagation() }, 'Contact page') : 'Contact not checked'));
      const ini = (s) => String(s || '?').split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase();
      const open = (l) => (l.unchecked || []).length > 0;          // a found lead no page placed or showed selling what was asked
      const openText = (l) => (l.unchecked || []).join(' · ');
      // the not-checked group says it once, as a short label; the reason is behind its "i" (on the first group only)
      const OPEN_GROUP = 'Not checked'; const OPEN_WHY = 'No page read said where these are or what they sell.';
      const checkedFirst = (ls) => [...ls].sort((a, b) => open(a) - open(b));
      const dot = (stage) => h('i', { class: `dot s${S_IDX[stage] ?? 0}` });
      const statusChip = (dr) => { const [word, kind] = STATUS[dr.status] || [dr.status, 'plain']; return ui.chip(word, { kind }); };

      // ---- the head: title, the four tabs (the chosen one is remembered while the desk runs), the one reassurance
      // a narrow window shows the tab icons alone: each word stays the tab's name (read out, and its hover text)
      const tabs = ui.tabs(TABS.map(t => ({ icon: t.icon, label: h('span', { class: 'sl-tl' }, t.label) })), st.tab, (o, i) => { st.tab = i; layout(); });
      [...tabs.children].forEach((b, i) => { b.title = TABS[i].label; });
      const head = h('div', { class: 'sl-head' }, h('h2', { class: 'ptitle' }, title), tabs, h('span', { class: 'grow' }), ui.safety('Nothing is sent without you', 'live', 'shield'));
      const seg = ui.seg(['Pipeline', 'Table', 'Outreach'], st.mode, (o, i) => { st.mode = i; paint(); });
      const jobLine = h('span', { class: 'sl-job', role: 'status' });
      const leadBar = h('div', { class: 'sl-bar' }, seg, jobLine, h('span', { class: 'grow' }),
        btn('Your offer', { icon: 'edit', title: 'What you sell: your Sales expert uses it in drafts', onClick: offerDialog }), btn('Sending', { icon: 'shield', title: 'Footer, daily cap, send hours, follow-ups, Never contact', onClick: sendingDialog }), btn('Find leads', { icon: 'search', onClick: findDialog }), btn('Add lead', { icon: 'add', kind: 'tint', onClick: () => leadDialog() }));
      const tiles = h('div', { class: 'tilerow sl-tiles' });
      const coachBox = h('div', { class: 'card coach' });
      const main = h('div', { class: 's-main' });
      const det = h('div', { class: 'card stack s-det', tabindex: '-1' });
      const leadsBody = h('div', { class: 'sl-split' }, main, det);
      const crmPane = h('div', { class: 'crm-pane' });
      const crmTabs = mountCrm(crmPane, ui);
      if (goTo?.companyId) crmTabs.openCompany(goTo.companyId);
      // the Radar: a press on a company opens its page on the Companies tab
      const radarPane = h('div', { class: 'crm-pane rd-pane' });
      const radar = mountRadar(radarPane, ui, { openCompany: (id) => { crmTabs.openCompany(id); tabs.children[2]?.click(); } });
      el.replaceChildren(head, leadBar, tiles, coachBox, leadsBody, crmPane, radarPane);
      function layout() {
        const leads = st.tab === 0;
        if (st.drawer) closeDrawer(false);
        for (const x of [leadBar, tiles, coachBox, leadsBody]) x.hidden = !leads;
        crmPane.hidden = leads || st.tab === 4; radarPane.hidden = st.tab !== 4;
        if (st.tab === 4) radar.show(); else if (!leads) crmTabs.show(['', 'contacts', 'companies', 'deals'][st.tab]);
      }
      layout();
      // at narrow widths the lead panel is a drawer over the board: it opens when a lead is picked and takes the focus; its
      // Close button, Escape or a press on the dimmed board closes it and gives the focus back to the card
      const cardOf = (id) => id && main.querySelector(`[data-id="${CSS.escape(id)}"]`);
      function closeDrawer(focusBack = true) { st.drawer = false; leadsBody.classList.remove('open'); drawerOff(el); if (focusBack) focusSoon(() => cardOf(st.pick)); }
      const pickLead = (id) => {
        st.pick = id; st.drawer = narrow(); paint();
        // wide, the panel beside the board is drawn and the focus stays on the picked card (in the table or outreach: the panel)
        focusSoon(() => (st.drawer ? det.querySelector('h3') : cardOf(id) || det.querySelector('h3')));
      };

      async function load() {
        st.data = await api('m/sales/state');
        const want = st.wantDraft && st.data.drafts.find(d => d.id === st.wantDraft); st.wantDraft = null; if (want?.leadId) st.pick = want.leadId;
        if (!st.pick || !st.data.leads.some(l => l.id === st.pick)) st.pick = st.data.leads[0]?.id || null; paint();
        if (want && !want.leadId) reviewDraft(want); }      // a nudge draft is a deal's: its own review, not a lead panel
      const draftsFor = (id) => st.data.drafts.filter(d => d.leadId === id);
      const leadById = (id) => st.data.leads.find(l => l.id === id);

      function paint() {
        const d = st.data; if (!d) return;
        const t = d.totals;
        // the desk's own totals, money through the desk's own formatter in the currency it names
        // the pipeline value takes the whole row at phone width (ui.css), so a long amount is never cut
        const pv = ui.tile({ icon: 'deal', value: fmt.money(t.pipelineMinor, t.currency), label: 'Pipeline value', tone: 'info', action: t.valued < t.leads ? ui.chip(`${t.valued} of ${t.leads} valued`, { kind: 'plain' }) : null });
        pv?.classList.add('sl-money');
        tiles.replaceChildren(...[
          ui.tile({ icon: 'sales', value: t.leads, label: 'Leads', tone: 'brand' }),
          pv,
          ui.tile({ icon: 'wait', value: t.draftsWaiting, label: 'Drafts waiting', tone: 'slow' }),
          ui.tile({ icon: 'meetings', value: t.inTalks, label: 'In talks', tone: 'live' })].filter(Boolean));
        paintCoach();
        // a repaint keeps the focus where it was: on the same card, or on the same control of the panel
        const a = document.activeElement; const onCard = a?.closest?.('.lead')?.dataset.id; const inDet = det.contains(a) && a !== det ? (a.getAttribute('aria-label') || '') : null;
        if (st.mode === 0) paintBoard(); else if (st.mode === 1) paintTable(); else paintOutreach();
        paintDetail();
        if (st.drawer && !leadById(st.pick)) st.drawer = false;
        leadsBody.classList.toggle('open', !!st.drawer);
        if (st.drawer) drawerOn(el, det, closeDrawer); else drawerOff(el);
        if (onCard && !main.contains(document.activeElement)) focusSoon(() => cardOf(onCard));
        else if (inDet != null) focusSoon(() => (inDet && det.querySelector(`[aria-label="${CSS.escape(inDet)}"]`)) || det.querySelector('h3'));
      }
      function paintCoach() {
        const c = st.data.coach;
        const av = agentAvatar && ui.agent('closer') ? agentAvatar(ui.agent('closer'), 's') : ui.agentAv('sal', { size: 'sm', label: 'Sales expert' });
        const text = c?.text ? h('p', { class: 'sl-coach-t' }, c.text) : h('p', { class: 'sl-coach-t sub' }, 'Ask your Sales expert what to do next.');
        // which model wrote it and when: said small, once
        const meta = c?.text ? h('span', { class: 'sl-meta' }, `${c.label} · ${fmt.ago(c.at)}`) : null;
        const more = h('button', { class: 'sl-more', type: 'button', hidden: true, 'aria-expanded': 'false', onclick: () => { const on = coachBox.classList.toggle('full'); more.textContent = on ? 'less' : 'more'; more.setAttribute('aria-expanded', String(on)); } }, 'more');
        const ask = btn(c?.text ? 'Ask again' : 'Ask Sales expert', { icon: 'retry', kind: 'ghost sm', onClick: async (e) => { const b = e.currentTarget; b.disabled = true; b.replaceChildren(ui.spinner(), ' Thinking'); try { st.data.coach = await api('m/sales/coach', { method: 'POST' }); } catch (x) { toast(x.message, 'err'); } paintCoach(); } });
        coachBox.classList.remove('full');
        coachBox.replaceChildren(av, h('div', { class: 'sl-coach-b' }, text, h('div', { class: 'sl-coach-m' }, meta, more)), ask);
        // a long note folds to two lines; "more" opens the rest (looked at again when the window changes width)
        foldWatch(text, more, coachBox);
      }
      function leadCard(l) {
        const dr = draftsFor(l.id)[0];
        // one status: the draft's. A lead a page did not place sits under the lane's "Not checked" label, which says it once.
        const chip = dr ? statusChip(dr) : null;
        const c = h('button', { class: 'lead' + (l.id === st.pick ? ' sel' : '') + (open(l) ? ' sl-nc' : ''), type: 'button', draggable: 'true', dataset: { id: l.id }, 'aria-current': l.id === st.pick ? 'true' : null, onclick: () => pickLead(l.id) },
          h('span', { class: 'top' }, h('b', null, l.company), h('span', { class: 'amt' }, l.value == null ? '' : fmt.money(l.value, l.currency))),
          h('span', { class: 'sub' }, contact(l)),
          chip ? h('span', { class: 'sl-cf' }, chip) : null);
        c.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', l.id); e.dataTransfer.effectAllowed = 'move'; c.classList.add('dragging'); });
        c.addEventListener('dragend', () => c.classList.remove('dragging'));
        return c;
      }
      const askRow = () => (st.data.leads.length ? [] : [ui.readyAsks?.(SALES_ASKS, { ui })].filter(Boolean));
      function paintBoard() {
        let why = true;   // the reason rides on the first group's "i" only
        const group = () => { const g = h('div', { class: 'grp' }, ui.icon('warning'), h('span', null, OPEN_GROUP), why ? ui.hint(OPEN_WHY, { title: OPEN_GROUP }) : null); why = false; return g; };
        main.replaceChildren(h('div', { class: 'board' }, STAGES.map(([id, label], k) => {
          const ls = checkedFirst(st.data.leads.filter(l => l.stage === id));
          const items = ls.flatMap((l, i) => open(l) && (i === 0 || !open(ls[i - 1])) ? [group(), leadCard(l)] : [leadCard(l)]);
          // one sum per currency, the owner's own first: a lead in another currency is never added into the wrong total
          const cur = st.data.totals.currency; const sums = new Map();
          for (const l of ls) if (l.value) sums.set(l.currency || cur, (sums.get(l.currency || cur) || 0) + l.value);
          const sum = [...sums].sort(([x], [y]) => (x === cur ? -1 : y === cur ? 1 : String(x).localeCompare(String(y)))).map(([c, v]) => fmt.money(v, c)).join(' + ');
          const lane = h('div', { class: 'lane', dataset: { stage: id } },
            h('header', null, h('i', { class: `dot s${k}` }), label, h('span', null, `${ls.length}${sum ? ' · ' + sum : ''}`)),
            h('div', { class: 'cards' }, ls.length ? items : [h('div', { class: 'sl-drop' }, k === 0 ? 'No new leads yet' : 'Drop a lead here'), ...(k === 0 ? askRow() : [])]));
          lane.addEventListener('dragover', (e) => { e.preventDefault(); lane.classList.add('over'); });
          lane.addEventListener('dragleave', () => lane.classList.remove('over'));
          lane.addEventListener('drop', (e) => { e.preventDefault(); lane.classList.remove('over'); const lid = e.dataTransfer.getData('text/plain'); if (lid) move(lid, id); });
          return lane;
        })));
      }
      function paintTable() {
        main.replaceChildren(h('div', { class: 'card s-list' }, ui.table([
          { label: 'Company', render: (l) => h('b', null, l.company) }, { label: 'Contact', render: contact },
          { label: 'Stage', render: (l) => h('span', { class: 'sl-stage' }, dot(l.stage), l.stageLabel) }, { label: 'Value', render: (l) => money(l.value, l.currency) },
          { label: 'Next', render: (l) => l.nextStep || l.need || '' },
          { label: 'Not checked', render: (l) => openText(l) },
          { label: 'CRM', render: (l) => inCrm(l) ? ui.chip('In the CRM', { kind: 'live' }) : '' },
          { label: 'Source', render: (l) => l.sources[0] ? h('a', { href: l.sources[0].url, target: '_blank', rel: 'noopener noreferrer', onclick: (e) => e.stopPropagation() }, l.sources[0].title) : 'none' },
        ], checkedFirst(st.data.leads), { onRow: (l) => pickLead(l.id), empty: 'No leads yet' })), ...askRow());
      }
      function paintOutreach() {
        const ds = st.data.drafts;
        // what waits for the owner first: "asked to stop" questions, then a bounce pause; then the drafts
        const asks = (st.data.asks || []).map(a => h('div', { class: 'line fitem sl-ask' }, h('span', { class: 'ti slow' }, ui.icon('warning')),
          h('div', { class: 'fi-t' }, h('span', { class: 'fi-n' }, `${a.company}: add to Never contact?`), h('span', { class: 'fi-f' }, `${a.address} wrote "${a.words}" · ${fmt.when(a.date)} · sends to it are held`)),
          h('span', { class: 'fi-a' }, btn('Never contact', { icon: 'minus', kind: 'sm', onClick: () => answer(a.id, 'keep') }), btn('Clear', { kind: 'ghost sm', title: 'Sends to this address wait for your yes as before', onClick: () => answer(a.id, 'drop') }))));
        const paused = st.data.paused ? h('div', { class: 'line fitem sl-ask' }, h('span', { class: 'ti stop' }, ui.icon('pause')), h('div', { class: 'fi-t' }, h('span', { class: 'fi-n' }, 'Sales mail is paused'), h('span', { class: 'fi-f' }, 'Too many came back undelivered. Check the addresses.')),
          h('span', { class: 'fi-a' }, btn('Resume', { icon: 'play', kind: 'sm', onClick: resume }))) : null;
        const tools = h('div', { class: 'sl-acts' }, btn('Write follow-ups', { icon: 'mail', kind: 'ghost sm', title: 'One follow-up draft for each mail with no reply in the working days set under Sending', onClick: runFollowUps }));
        main.replaceChildren(h('div', { class: 'stack sl-outq' }, asks.length || paused ? h('div', { class: 'card' }, paused, ...asks) : null, tools, h('div', { class: 'card s-list' }, ds.length ? h('div', { class: 'nrows' }, ds.map(dr => { const l = leadById(dr.leadId); const ofDeal = !dr.leadId && dr.dealId;
          return ui.row({ name: l?.company || (ofDeal && dr.company) || 'Removed lead', lead: chanIcon(dr.channel), status: statusChip(dr), current: !!dr.leadId && dr.leadId === st.pick, title: `Review: ${CHANNEL[dr.channel] || 'Draft'}${dr.subject ? ', ' + dr.subject : ''}`, onClick: () => (ofDeal ? reviewDraft(dr) : pickLead(dr.leadId)) }); }))
          : ui.empty('No drafts yet', 'mail'))));
      }
      async function answer(id, what) { try { const r = await api(`m/sales/stop-asks/${id}/${what}`, { method: 'POST' }); toast(r.text, 'ok'); await load(); } catch (e) { toast(e.message, 'err'); } }
      async function resume() { try { await api('m/sales/pace/resume', { method: 'POST' }); toast('Sales mail resumed', 'ok'); await load(); } catch (e) { toast(e.message, 'err'); } }
      async function runFollowUps(e) { const b = e?.currentTarget; if (b) b.disabled = true; try { const r = await api('m/sales/followups/run', { method: 'POST' }); toast(r.text, r.skipped ? '' : 'ok'); await load(); } catch (x) { toast(x.message, 'err'); } if (b) b.disabled = false; }
      // ---- the picked lead
      const fact = (icon, value, label, tone = '') => h('div', { class: 'sl-fact' }, h('span', { class: 'ti ' + tone }, ui.icon(icon)), h('div', { class: 'sl-fbody' }, h('div', { class: 'sl-fval' }, value), h('div', { class: 'sl-flab' }, label)));
      const kv = (label, value) => (value ? h('div', { class: 'sl-kv' }, h('span', { class: 'sl-kl' }, label), h('span', { class: 'sl-kd' }, value)) : null);
      function paintDetail() {
        const l = leadById(st.pick);
        if (!l) { det.replaceChildren(emptyWith('No leads yet', 'sales', btn('Add lead', { icon: 'add', onClick: () => leadDialog() }))); return; }
        const dr = draftsFor(l.id)[0];
        const sel = h('select', { 'aria-label': 'Move to stage', onchange: (e) => move(l.id, e.target.value) }, STAGES.map(([id, label]) => h('option', { value: id, selected: id === l.stage }, label)));
        const next = STAGES[S_IDX[l.stage] + 1];
        const host = (u) => String(u || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
        // the draft's main action and its safety line come before the body, so both are in sight without scrolling
        const acts = h('div', { class: 'sl-acts' },
          // a draft with no address cannot be sent: the button opens the edit box with the To field ready instead
          dr && dr.status !== 'sent' && dr.channel === 'email' ? (dr.to || l.email ? btn('Approve and send', { icon: 'send', kind: 'go', onClick: () => approveSend(dr) }) : btn('Add an address', { icon: 'mail', onClick: () => editDraft(dr, { focusTo: true }) })) : null,
          dr && dr.status !== 'sent' ? btn('Edit', { icon: 'edit', onClick: () => editDraft(dr) }) : null,
          dr && dr.status !== 'sent' ? btn('Change a part', { icon: 'edit', onClick: () => changePart(dr) }) : null,
          dr ? btn('Copy text', { icon: 'copy', onClick: () => copy(dr.channel === 'email' ? `Subject: ${dr.subject}\n\n${dr.body}` : dr.body) }) : null,
          next ? btn('Move on', { icon: 'forward', title: 'Move to ' + next[1], onClick: () => move(l.id, next[0]) }) : null);
        // a long body folds to a few lines; "more" opens the rest
        const body = dr ? h('div', { class: 'draft sl-fold', style: { whiteSpace: 'pre-wrap' } }, dr.body) : null;
        const more = body ? h('button', { class: 'sl-more', type: 'button', hidden: true, 'aria-expanded': 'false', onclick: () => { const on = body.classList.toggle('full'); more.textContent = on ? 'less' : 'more'; more.setAttribute('aria-expanded', String(on)); } }, 'more') : null;
        det.replaceChildren(...[
          h('div', { class: 'sl-dhead' }, h('span', { class: 'sl-mono', 'aria-hidden': 'true' }, ini(l.company)),
            h('div', { class: 'sl-dt' }, h('h3', { tabindex: '-1' }, l.company), h('div', { class: 'sub' }, contact(l))),
            ui.iconBtn('edit', 'Edit lead', { kind: 'sm', onClick: () => leadDialog(l) }),
            ui.iconBtn('close', 'Close', { kind: 'sm quiet sl-x', onClick: () => closeDrawer() })),
          h('div', { class: 'sl-facts' },
            fact('sales', h('span', { class: 'sl-stage' }, dot(l.stage), l.stageLabel), 'Stage', 'brand'),
            fact('deal', money(l.value, l.currency), 'Value', 'info'),
            fact('globe', String(l.sources.length), l.sources.length === 1 ? 'Source' : 'Sources', 'live')),
          h('div', { class: 'sl-dline' }, inCrm(l) ? ui.chip('In the CRM', { kind: 'live', icon: 'check' }) : btn('Add to CRM', { icon: 'companies', kind: 'ghost sm', title: 'Save this company and contact in Companies and Contacts', onClick: (e) => addToCrm(l, e.currentTarget) }),
            l.email ? h('a', { class: 'sl-link', href: 'mailto:' + l.email }, ui.icon('mail'), l.email) : null,
            l.website ? h('a', { class: 'sl-link', href: l.website, target: '_blank', rel: 'noopener noreferrer' }, ui.icon('globe'), host(l.website)) : null,
            contactUrl(l) ? h('a', { class: 'sl-link', href: contactUrl(l), target: '_blank', rel: 'noopener noreferrer' }, ui.icon('link'), 'contact page') : null),
          addrLine(l),
          h('div', { class: 'sl-draft' }, ui.section('Draft'), dr ? h('div', { class: 'stack', style: { gap: '8px' } },
            h('div', { class: 'sl-dr-h' }, h('span', { class: 'ti' }, ui.icon(chanIcon(dr.channel), { label: CHANNEL[dr.channel] || 'Draft' })), h('b', null, dr.channel === 'email' ? dr.subject : `${CHANNEL[dr.channel]}: copy and paste`), dr.step === 2 ? ui.chip('Follow-up', { kind: 'plain' }) : null, statusChip(dr)),
            dr.channel === 'email' && dr.status !== 'sent' ? ui.safety('Sends from your mail', 'slow', 'mail') : null,
            checkSigns(st.data.checks?.[dr.id]),
            acts, body, more,
            h('div', { class: 'sl-meta' }, `${dr.label ? 'Written by ' + dr.label : ''}${dr.note ? ' · ' + dr.note : ''}${dr.channel !== 'email' ? ' · for pasting, cannot be sent from here' : dr.to ? ' · to ' + dr.to : ' · no address yet'}`))
            : emptyWith('No draft yet', 'mail', btn('Draft outreach', { icon: 'edit', onClick: () => draftFor(l.id) }))),
          dr ? null : (acts.childElementCount ? acts : null),
          // which fields no page said: named once, the reason behind its "i"
          open(l) ? h('div', { class: 'sl-mline' }, ui.safety(openText(l), 'slow', 'warning'), ui.hint('No page read said it. Check it before you rely on it.', { title: 'Not checked' })) : null,
          whyLead(l),
          h('div', { class: 'sl-kvs' }, kv('Found', l.findings || l.need || 'Nothing yet.'), kv('Need', l.findings && l.need ? l.need : ''), kv('Next', l.nextStep), kv('Found by', `${l.foundBy || 'You'} · ${fmt.ago(l.updated)}`)),
          l.sources.length ? h('div', { class: 'srcs' }, ui.section('Sources'), l.sources.map((s, i) => h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer', title: s.url }, `${i + 1} · ${s.title}`))) : null,
          readNotes(l),
          h('div', { class: 'sl-acts' }, h('label', { class: 'sl-move' }, 'Move', sel), h('span', { class: 'grow' }), l.email ? (onNever(l.email) ? ui.chip('Never contact', { kind: 'stop', icon: 'minus' }) : btn('Never contact', { icon: 'minus', kind: 'ghost sm', title: 'Nothing will be sent to this address or its domain', onClick: () => neverDialog(l) })) : null, btn('Remove', { icon: 'delete', kind: 'danger sm', onClick: () => removeLead(l) })),
          h('div', { class: 'timeline' }, ui.section('Timeline'), h('div', { class: 'tl' }, ui.spinner()))].filter(Boolean));
        if (more) foldWatch(body, more, body);
        api(`m/sales/leads/${l.id}`).then(r => { const tl = det.querySelector('.tl'); if (tl) tl.replaceChildren(...(r.activity.length ? r.activity.map(a => h('div', { class: 'sl-tli' }, h('span', null, a.text), h('span', { class: 'sl-meta' }, `${a.who} · ${fmt.when(a.at)}`))) : [h('span', { class: 'sub' }, 'Nothing yet.')])); }).catch(() => {});
      }
      // ---- the outreach guards on the lead panel: the address status, the send check, why this lead, what could not be read
      const ADDR = { page: ['live', 'check'], role: ['slow', 'users'], typed: ['plain', 'user'], none: ['plain', 'minus'], open: ['slow', 'warning'] };
      function addrLine(l) {
        const a = st.data.addr?.[l.id]; if (!a) return null;
        const [kind, icon] = ADDR[a.kind] || ADDR.open;
        // one quiet line: the sign, then the words (a link to the page that wrote the address, when there is one)
        return h('div', { class: 'sl-addr ' + kind }, ui.icon(icon), a.url ? h('a', { href: a.url, target: '_blank', rel: 'noopener noreferrer', title: a.url }, a.text) : h('span', null, a.text));
      }
      function checkSigns(c) {
        if (!c || (!c.stops.filter(x => x !== 'No address').length && !c.warns.length)) return null;
        return h('div', { class: 'sl-warns' }, c.stops.filter(x => x !== 'No address').map(x => ui.safety(x, 'stop', 'stop')), c.warns.map(w => ui.chip(w.text, { kind: 'slow', icon: 'warning' })));
      }
      function whyLead(l) {
        if (!l.signals?.length) return null;
        return h('div', { class: 'sl-why' }, ui.section('Why this lead'), l.signals.map(x => h('div', { class: 'sl-sig' }, ui.chip(x.label, { kind: 'info', icon: 'spark' }),
          h('q', null, x.quote), x.url ? h('a', { class: 'sl-link', href: x.url, target: '_blank', rel: 'noopener noreferrer', title: x.url }, ui.icon('link')) : null)));
      }
      function readNotes(l) {
        if (!l.failures?.length) return null;
        return h('div', { class: 'sl-why' }, ui.section('Not read'), l.failures.map(f => h('div', { class: 'sl-sig' }, ui.chip(f.what, { kind: /Human/.test(f.what) ? 'slow' : 'plain', icon: /Human/.test(f.what) ? 'user' : 'minus' }),
          f.url ? h('a', { class: 'sl-link', href: f.url, target: '_blank', rel: 'noopener noreferrer', title: f.url }, ui.icon('open'), String(f.url).replace(/^https?:\/\//, '').replace(/\/$/, '')) : null)));
      }
      const onNever = (addr) => { const a = String(addr || '').toLowerCase(); const d = a.split('@')[1] || ''; return (st.data.never || []).some(e => (e.kind === 'address' && e.value === a) || (e.kind === 'domain' && d && (d === e.value || d.endsWith('.' + e.value)))); };
      function neverDialog(l) {
        const a = String(l.email || '').toLowerCase(); const d = a.split('@')[1] || '';
        const pick = (v) => async () => { try { await api('m/sales/never', { body: { value: v, why: l.company } }); toast(`${v} is on Never contact`, 'ok'); await load(); } catch (e) { toast(e.message, 'err'); return false; } };
        ui.modal({ title: 'Never contact', body: h('div', { class: 'stack salesm' }, h('div', { class: 'sl-mline' }, ui.safety('Nothing is sent to it again', 'stop', 'minus'), ui.hint('Drafts stay. Approve and send refuses, and Mail refuses again right before any send. Remove it in Sending.', { title: 'Never contact' }))),
          actions: [{ label: 'Cancel' }, d ? { label: `All of ${d}`, kind: 'ghost', onClick: pick(d) } : null, { label: a, kind: '', onClick: pick(a) }].filter(Boolean) });
      }
      async function sendingDialog() {
        let o; try { o = await api('m/sales/outreach'); } catch (e) { toast(e.message, 'err'); return; }
        const f = o.settings.footer || {}; const p = o.pace || {};
        const inp = (label, v, attrs = {}) => { const i = h('input', { type: 'text', value: v ?? '', style: { width: '100%' }, ...attrs }); return [h('label', { class: 'f' }, label, i), i]; };
        const [lBiz, biz] = inp('Business name', f.business, { placeholder: 'For example: Lumen Works' });
        const [lAdr, adr] = inp('Postal address', f.address, { placeholder: 'For example: 4 Rua Augusta, Lisboa 1100-048 or 21 Jalan Ampang, Kuala Lumpur 50450' });
        const [lStop, stop] = inp('Stop line', f.stop, { placeholder: o.stopLine });
        const num = (label, v, min, max) => inp(label, v, { type: 'number', min: String(min), max: String(max), style: { width: '6.5em' } });
        const [lCap, cap] = num('Sales mails a day, per mailbox', p.cap ?? 20, 1, 500);
        const [lFrom, from] = num('Send from (hour)', p.start ?? 9, 0, 23); const [lTo, to] = num('until (hour)', p.end ?? 18, 1, 24);
        const [lBr, br] = num('Pause above this bounce rate (%)', p.bounceRate ?? 5, 1, 50);
        let fu = o.settings.followUps;
        const [lDays, days] = num('Working days with no reply', o.settings.followDays ?? 5, 2, 15);
        const picked = new Set(o.settings.signals || []);
        const sigs = h('div', { class: 'sl-sigpick' }, o.signals.map(x => h('label', { class: 'sl-chk' }, h('input', { type: 'checkbox', checked: picked.has(x.id), onchange: (e) => { if (e.target.checked) picked.add(x.id); else picked.delete(x.id); } }), x.label)));
        const never = h('div', { class: 'sl-never' });
        const paintNever = (list) => never.replaceChildren(...(list.length ? list.map(e => h('div', { class: 'sl-sig' }, ui.chip(e.value, { kind: 'stop', icon: 'minus' }), h('span', { class: 'sub' }, e.why || ''), h('span', { class: 'grow' }),
          ui.iconBtn('close', `Remove ${e.value}`, { kind: 'sm quiet', onClick: async () => { try { paintNever((await api(`m/sales/never/${e.id}`, { method: 'DELETE' })).never); await load(); } catch (x) { toast(x.message, 'err'); } } }))) : [h('span', { class: 'sub' }, 'Nobody yet.')]));
        paintNever(o.never);
        const [lAdd, add] = inp('Add an address or domain', '', { placeholder: 'name@company.com or company.com' });
        const addBtn = btn('Add', { icon: 'add', kind: 'ghost sm', onClick: async () => { if (!add.value.trim()) return; try { paintNever((await api('m/sales/never', { body: { value: add.value.trim() } })).never); add.value = ''; await load(); } catch (x) { toast(x.message, 'err'); } } });
        ui.modal({ title: 'Sending', wide: true, body: h('div', { class: 'stack salesm sl-sending' },
          ui.section('Footer'), h('div', { class: 'sl-mline' }, h('span', { class: 'sub' }, 'Added under each new email draft, before you approve it.')), lBiz, lAdr, lStop,
          ui.section('Pace'), h('div', { class: 'sl-row3' }, lCap, lFrom, lTo, lBr), h('div', { class: 'sl-mline' }, ui.safety("In the recipient's hours when their country is known", 'live', 'clock')),
          ui.section('Follow-ups'), h('div', { class: 'sl-mline' }, ui.sw(fu, 'Follow-up drafts', (v) => { fu = v; }), h('span', null, 'One follow-up draft per lead'), ui.hint('It waits for your yes like any draft. A reply or Never contact stops it. On adds one daily schedule in Schedules; Off takes it away.', { title: 'Follow-ups' })), h('div', { class: 'sl-row3' }, lDays),
          ui.section('Why this lead'), h('div', { class: 'sl-mline' }, h('span', { class: 'sub' }, 'Signals read from the pages of new lead searches, each with its quote.')), sigs,
          ui.section('Never contact'), never, h('div', { class: 'sl-row3' }, lAdd, addBtn)),
          actions: [{ label: 'Cancel' }, { label: 'Save', kind: '', onClick: async () => {
            const n = Number(days.value); if (o.settings.followDays !== undefined && !(Number.isInteger(n) && n >= 2 && n <= 15)) return ui.needs(days, 'Say a number of working days from 2 to 15.');
            try { await api('m/sales/outreach', { body: { footer: { business: biz.value, address: adr.value, stop: stop.value }, followUps: fu, ...(o.settings.followDays === undefined ? {} : { followDays: n }), signals: [...picked], pace: { cap: cap.value, start: from.value, end: to.value, bounceRate: br.value } } }); toast('Saved', 'ok'); await load(); } catch (e) { toast(e.message, 'err'); return false; }
          } }] });
      }
      /** "more" shows only while the folded text runs past its fold; an opened fold (on, with class "full") keeps it. */
      function foldWatch(text, more, on) {
        const look = () => { if (!text.isConnected) { ro?.disconnect(); return; } if (!on.classList.contains('full')) more.hidden = !(text.scrollHeight > text.clientHeight + 2); };
        const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(look) : null;
        if (ro) ro.observe(text); else if (typeof requestAnimationFrame === 'function') requestAnimationFrame(look);
      }
      /** An empty state: one icon, one line, and the action as a button beside it. */
      function emptyWith(text, icon, action) { return h('div', { class: 'sl-empty' }, ui.empty(text, icon), action || null); }

      const inCrm = (l) => (st.data.crmLeads || []).includes(l.id);
      async function addToCrm(l, b) {
        b.disabled = true;
        try { const r = await api(`m/sales/crm/from-lead/${l.id}`, { method: 'POST' }); toast(r.already ? `${l.company} is already in the CRM` : `${r.company.name} added to Companies${r.contact ? ' and Contacts' : ''}`, 'ok'); await load(); crmTabs.refresh(); }
        catch (e) { toast(e.message, 'err'); b.disabled = false; }
      }
      async function move(id, stage) { try { await api(`m/sales/leads/${id}/move`, { body: { stage } }); await load(); } catch (e) { toast(e.message, 'err'); } }
      async function draftFor(id) { try { const r = await api('m/sales/draft', { body: { leadIds: [id] } }); toast(r.text || 'Writing the draft'); } catch (e) { toast(e.message, 'err'); } }
      async function approveSend(dr) {
        try { if (await confirmAndSend(ui, dr.id)) setTimeout(load, 600); }
        catch (e) { toast(e.message, 'err'); load().catch(() => {}); }
      }
      /** "Change this part" (app/ui/part-change.js): select a span, say what to change; "Use this" saves through the draft's
       *  PATCH, which withdraws an open send ask, so Approve and send asks again. */
      async function changePart(dr) {
        const host = h('div');
        ui.modal({ title: 'Change a part', wide: true, body: host, actions: [{ label: 'Close' }] });
        try { const { partChange } = await import('/ui/part-change.js');
          partChange(host, { route: 'm/sales', id: dr.id, text: dr.body, ui, onUse: async (text) => { await api(`m/sales/drafts/${dr.id}`, { method: 'PATCH', body: { body: text } }); toast('Changed. Approve and send asks again.', 'ok'); await load(); } }); }
        catch (e) { toast(e.message, 'err'); }
      }
      /** A draft of a deal (a nudge, no lead): all of it, with its actions, in one review. */
      function reviewDraft(dr) {
        const email = dr.channel === 'email'; const live = dr.status !== 'sent';
        const go = (f) => () => { setTimeout(f, 0); };     // after this review closes: the next one is a dialog of its own
        ui.modal({ title: dr.company || 'Draft', wide: true, body: h('div', { class: 'stack salesm' },
          h('div', { class: 'row' }, statusChip(dr), dr.note ? h('span', { class: 'sub' }, dr.note) : null),
          email ? h('div', null, h('b', null, 'To: '), dr.to || 'No address yet') : null,
          email ? h('div', null, h('b', null, 'Subject: '), dr.subject) : null,
          h('div', { class: 'draft', style: { whiteSpace: 'pre-wrap' } }, dr.body)),
        actions: [{ label: 'Close' },
          ...(live ? [{ label: 'Change a part', onClick: go(() => changePart(dr)) }, { label: 'Edit', onClick: go(() => editDraft(dr)) }] : []),
          ...(live && email && dr.to ? [{ label: 'Approve and send', kind: '', onClick: go(() => approveSend(dr)) }] : []),
          ...(email ? [] : [{ label: 'Copy text', onClick: go(() => copy(dr.body)) }])] });
      }
      function editDraft(dr, { focusTo = false } = {}) {
        const subj = h('input', { type: 'text', value: dr.subject, style: { width: '100%' } });
        const to = h('input', { type: 'email', value: dr.to || leadById(dr.leadId)?.email || '', placeholder: 'Address (optional)', style: { width: '100%' } });
        const body = h('textarea', { rows: 10 }, dr.body);
        ui.modal({ title: 'Edit draft', wide: true, body: h('div', { class: 'stack salesm' }, dr.channel === 'email' ? h('label', { class: 'f' }, 'To', to) : null, dr.channel === 'email' ? h('label', { class: 'f' }, 'Subject', subj) : null, h('label', { class: 'f' }, 'Text', body)),
          actions: [{ label: 'Cancel' }, { label: 'Save', kind: '', onClick: async () => { try { await api(`m/sales/drafts/${dr.id}`, { method: 'PATCH', body: dr.channel === 'email' ? { subject: subj.value, body: body.value, to: to.value } : { body: body.value } }); await load(); } catch (e) { toast(e.message, 'err'); return false; } } }] });
        if (focusTo && dr.channel === 'email') setTimeout(() => to.focus(), 50);
      }
      async function copy(text) { try { await navigator.clipboard.writeText(text); toast('Copied', 'ok'); } catch { ui.modal({ title: 'Copy text', body: h('textarea', { rows: 10 }, text), actions: [{ label: 'Close' }] }); } }
      async function removeLead(l) { if (!(await ui.confirm(`Remove ${l.company} and its drafts?`, { ok: 'Remove', kind: 'stop' }))) return; try { await api(`m/sales/leads/${l.id}`, { method: 'DELETE' }); st.pick = null; st.drawer = false; await load(); } catch (e) { toast(e.message, 'err'); } }
      function leadDialog(l = null) {
        const cur = ui.state.settings?.currency || '';
        const f = (label, key, v = '', type = 'text') => { const i = h('input', { type, value: v ?? '', style: { width: '100%' }, dataset: { key } }); return h('label', { class: 'f' }, label, i); };
        const box = h('div', { class: 'stack salesm' }, f('Company', 'company', l?.company), f('Contact name', 'contactName', l?.contactName), f('Role', 'contactRole', l?.contactRole), f('Mail address', 'email', l?.email, 'email'),
          f(cur ? `Value (${cur})` : 'Value', 'value', l?.value == null ? '' : String(l.value / 100), 'number'), f('Need', 'need', l?.need), f('Next step', 'nextStep', l?.nextStep), l ? null : f('Source address (optional)', 'source', '', 'url'));
        ui.modal({ title: l ? 'Edit lead' : 'Add lead', body: box, actions: [{ label: 'Cancel' }, { label: l ? 'Save' : 'Add', kind: '', onClick: async () => {
          const v = Object.fromEntries([...box.querySelectorAll('input')].map(i => [i.dataset.key, i.value.trim()]));
          if (!v.company) { toast('A lead needs a company name.', 'err'); return false; }
          const body = { company: v.company, contactName: v.contactName, contactRole: v.contactRole, email: v.email, need: v.need, nextStep: v.nextStep, valueMinor: v.value === '' ? null : Math.round(Number(v.value) * 100), currency: l?.currency || cur || undefined };
          if (!l && v.source) body.sources = [{ title: v.source, url: v.source }];
          try { const r = l ? await api(`m/sales/leads/${l.id}`, { method: 'PATCH', body }) : await api('m/sales/leads', { body }); st.pick = r.lead.id; await load(); } catch (e) { toast(e.message, 'err'); return false; }
        } }] });
      }
      function offerDialog() {
        const t = h('textarea', { rows: 4, 'aria-label': 'What you sell', placeholder: 'For example: We build PLC panels and retrofit packaging lines for mid-size plants.' }, st.data.offer || '');
        ui.modal({ title: 'What you sell', body: h('div', { class: 'stack salesm' }, h('div', { class: 'sl-mline' }, h('span', { class: 'sub' }, 'Your Sales expert writes drafts from this.'), ui.hint('Drafts use this and what the pages said. Without it, drafts leave a gap for you to fill.', { title: 'What you sell' })), t),
          actions: [{ label: 'Cancel' }, { label: 'Save', kind: '', onClick: async () => { try { const r = await api('m/sales/offer', { body: { offer: t.value } }); st.data.offer = r.offer; toast('Saved', 'ok'); } catch (e) { toast(e.message, 'err'); return false; } } }] });
      }
      function findDialog() {
        if (ui.state.settings?.online === false) { ui.modal({ title: 'Find leads', body: 'The desk is offline. Finding leads needs the internet.', actions: [{ label: 'Close' }] }); return; }
        if (!st.data.searchOn) { ui.modal({ title: 'Find leads', body: 'Search is switched off, so your Sales expert cannot look on the web. Switch on Search in Settings › Modules, or add a lead by hand.', actions: [{ label: 'Close' }] }); return; }
        const q = h('textarea', { rows: 3, placeholder: 'For example: companies in my city that make packaging machines' });
        const n = h('input', { type: 'number', value: '20', min: '1', max: '50' });
        // a big search on a keyed search service says how many searches it may use, before it starts
        const cost = h('div', { class: 'sl-mline sl-cost' });
        const costFor = async () => { try { const r = await api(`m/sales/find/cost?count=${Number(n.value) || 20}`); cost.replaceChildren(...(r.line ? [ui.chip(r.line, { kind: 'slow', icon: 'coins' })] : [])); } catch { cost.replaceChildren(); } };
        n.addEventListener('change', costFor); costFor();
        ui.modal({ title: 'Find leads', body: h('div', { class: 'stack salesm' }, h('label', { class: 'f' }, 'Who are you looking for?', q), h('label', { class: 'f' }, 'How many', n),
          h('div', { class: 'sl-mline' }, ui.safety('Nothing is sent', 'live', 'shield'), ui.hint('Your Sales expert searches several ways, reads the pages and keeps only companies a page names.', { title: 'Find leads' })), cost),
          actions: [{ label: 'Cancel' }, { label: 'Start search', kind: '', onClick: async () => { if (!q.value.trim()) return false; try { const r = await api('m/sales/find', { body: { query: q.value.trim(), count: Number(n.value) || 20 } }); if (!r.ok) toast(r.text, 'err'); else { st.job = r.jobId; jobLine.textContent = 'Finding leads…'; } } catch (e) { toast(e.message, 'err'); } } }] });
      }

      ui.on('sales', (d) => { if (d?.change === 'crm') st.crmDirty = true; clearTimeout(st.t); st.t = setTimeout(() => { load().catch(() => {}); if (st.crmDirty) { st.crmDirty = false; crmTabs.refresh(); } }, 250); });
      ui.on('job', (j) => { if (!j || !String(j.kind || '').startsWith('sales.')) return; jobLine.textContent = j.status === 'running' ? `${j.title.split(':')[0]}: ${j.detail || ''}` : j.status === 'done' ? '' : `${j.title.split(':')[0]}: ${j.status}`; if (j.status !== 'running') load().catch(() => {}); });
      ui.on('modules', () => load().catch(() => {}));
      await load();
    },
  },
};

// Chat cards for Sales drafts. An email draft: "Approve and send" asks for the approval only on that press and resolves it
// with the same click. Any other channel is copy-only: the text and a Copy button; nothing can send it.
export const chatCards = {
  'sales.draft': (c, ui) => {
    const { h, btn, pill, api, toast } = ui;
    const state = pill(c.copyOnly ? 'Copy only' : 'Waiting for you', c.copyOnly ? '' : 'wait');
    const copy = async () => { const text = c.copyOnly ? c.body : `Subject: ${c.subject}\n\n${c.body}`; try { await navigator.clipboard.writeText(text); toast('Copied', 'ok'); } catch { ui.modal({ title: 'Copy text', body: h('textarea', { rows: 10 }, text), actions: [{ label: 'Close' }] }); } };
    const addr = () => (c.to && c.to !== 'no address yet' ? c.to : '');
    const toLine = h('div', { class: 'sub', style: { marginTop: '4px' } });
    const paintTo = () => toLine.replaceChildren([addr() ? 'To ' + addr() : 'No address yet', c.subject].filter(Boolean).join(' · '));
    // a draft with no address cannot be sent: "Add an address" opens its edit box with the To field ready
    const addAddress = () => {
      const to = h('input', { type: 'email', value: '', placeholder: 'name@company.com', style: { width: '100%' } });
      const subj = h('input', { type: 'text', value: c.subject || '', style: { width: '100%' } });
      const body = h('textarea', { rows: 10 }, c.body || '');
      ui.modal({ title: 'Edit draft', wide: true, body: h('div', { class: 'stack' }, h('label', { class: 'f' }, 'To', to), h('label', { class: 'f' }, 'Subject', subj), h('label', { class: 'f' }, 'Text', body)),
        actions: [{ label: 'Cancel' }, { label: 'Save', kind: '', onClick: async () => {
          if (!to.value.trim()) { toast('Write an address first.', 'err'); return false; }
          try { const r = await api(`m/sales/drafts/${c.draftId}`, { method: 'PATCH', body: { to: to.value.trim(), subject: subj.value, body: body.value } }); Object.assign(c, { to: r.draft.to, subject: r.draft.subject, body: r.draft.body, noAddress: !r.draft.to }); bodyEl.textContent = c.body; paintTo(); paintActs(); } catch (e) { toast(e.message, 'err'); return false; }
        } }] });
      setTimeout(() => to.focus(), 50);
    };
    const send = async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      // the card can be stale (edited in Sales or Mail): repaint it from the stored draft before the confirm
      const fresh = (d, s) => { if (!s) return; if (s.to !== addr() || s.subject !== c.subject || s.body !== c.body) { Object.assign(c, { to: s.to, subject: s.subject, body: s.body, noAddress: !s.to }); bodyEl.textContent = c.body; paintTo(); paintActs(); } };
      try { if (!(await confirmAndSend(ui, c.draftId, { onFresh: fresh }))) { b.disabled = false; return; } state.textContent = 'Approved'; setTimeout(async () => { try { const s = await api('m/sales/state'); const d = s.drafts.find(x => x.id === c.draftId); if (d) state.textContent = d.status === 'sent' ? 'Sent' : d.note || d.status; } catch {} }, 900); }
      catch (x) { toast(x.message, 'err'); b.disabled = false; }
    };
    const bodyEl = h('div', { class: 'draft', style: { marginTop: '8px', whiteSpace: 'pre-wrap' } }, c.body || '');
    const acts = h('div', { class: 'row', style: { marginTop: '8px' } });
    const paintActs = () => acts.replaceChildren(...[
      c.copyOnly ? null : addr() ? btn('Approve and send', { kind: 'sm', onClick: send }) : btn('Add an address', { kind: 'sm', onClick: addAddress }),
      btn('Copy text', { kind: c.copyOnly ? 'sm' : 'ghost sm', onClick: copy }),
      btn('Open Sales', { kind: 'ghost sm', onClick: () => ui.go('sales') })].filter(Boolean));
    if (!c.copyOnly) paintTo();
    paintActs();
    return h('div', { class: 'card' },
      h('div', { class: 'row' }, h('b', null, c.title || 'Draft'), state),
      !c.copyOnly ? toLine : null,
      bodyEl,
      c.note ? h('div', { class: 'sub', style: { marginTop: '6px' } }, c.note) : null,
      // the send check, made by code when the draft was written: stops and warnings, nothing changed in the text
      !c.copyOnly && c.check ? [...(c.check.stops || []).filter(x => x !== 'No address').map(x => h('div', { class: 'sub sl-warn', style: { marginTop: '4px' } }, 'Held: ', x)), ...(c.check.warns || []).map(w => h('div', { class: 'sub sl-warn', style: { marginTop: '4px' } }, '! ', w.text))] : null,
      acts);
  },
};
