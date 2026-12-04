// Mail on a company page, when the Mail module is on ("If emails are connected we can add those data too"). After each
// finished mail check, messages whose confirmed sender's domain is a company's own site are linked to that company, and
// the sender is added as a contact through the store's one mail path (the owner chose "Auto-add contacts too"), with an
// undo kept for each. A document attached by such a sender whose name or first text names an NDA, MoU, proposal or
// contract becomes a waiting question "move the engagement to <stage>?": a stage never moves by itself. Mail text is
// data: it is only matched by code here, never given to a model.

const flat = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const DOCS = new Set(['pdf', 'docx', 'doc', 'odt', 'rtf', 'txt', 'text']);
const SEEN_MAX = 3000; const LIST_MAX = 300; const TEXT_READS = 5;

/** The engagement stage a paper's name or first text points to, or null. A contract counts as signed only when it says so. */
export function paperStage(text) {
  const t = String(text || '').replace(/[_\-.]+/g, ' ');
  if (/\bNDA\b|non\s*disclosure/i.test(t)) return { stage: 'nda', word: 'NDA' };
  if (/\bMoU\b|memorandum of understanding/i.test(t)) return { stage: 'mou', word: 'MoU' };
  if (/\bproposals?\b/i.test(t)) return { stage: 'proposal', word: 'proposal' };
  if (/\bcontracts?\b|\bagreements?\b/i.test(t)) return /\b(signed|executed|countersigned)\b/i.test(t) ? { stage: 'signed', word: 'signed contract' } : { stage: 'negotiation', word: 'contract' };
  return null;
}
const unwrap = (s) => String(s || '').replace(/<<[^<>]*>>/g, ' ');   // Mail's own data markers

/**
 * mailLink({ crm, mail, kv, halted, offline, activity }) -> { run, asks, keepAsk, dropAsk, adds, undo, onEvent }
 * mail(): Mail's door or null. kv: the module's own store (get, set). halted(), offline(): Panic and Offline.
 */
export function mailLink({ crm, mail, kv, halted = () => false, offline = () => false, activity = () => {}, now = () => new Date().toISOString() }) {
  const get = (k, d) => { try { return kv.get(k, d) ?? d; } catch { return d; } };
  const put = (k, v) => kv.set(k, v);
  let running = null; let again = false;

  async function runOnce() {
    const out = { linked: 0, added: 0, notAdded: [], asks: 0, text: '' };
    if (halted()) { out.text = 'Everything is stopped. Mail was not linked.'; return out; }
    const m = mail();
    if (!m || typeof m.search !== 'function') { out.text = 'Mail is off, so no mail was linked.'; return out; }
    let list = []; try { list = await m.search('', { limit: 100 }) || []; } catch { out.text = 'Mail could not be read just now.'; return out; }
    const seen = new Set(get('mailLink:seen', []));
    const adds = get('mailLink:adds', []); const asks = get('mailLink:asks', []);
    let textReads = 0;
    for (const msg of list) {
      if (halted()) break;
      if (!msg?.id || seen.has(msg.id)) continue;
      seen.add(msg.id);
      if (!msg.confirmed) continue;                                     // the receiving server did not confirm the sender
      let co = null; try { co = crm.companyForMail(msg.from); } catch {} if (!co) continue;   // no company on that domain
      const link = crm.linkMail({ companyId: co.id, messageId: msg.id, from: msg.from, subject: msg.subject, date: msg.date, kind: 'mail' });
      if (!link.already) out.linked++;
      const r = crm.addContactFromMail({ companyId: co.id, name: msg.name, email: msg.from, messageId: msg.id, senderConfirmed: msg.confirmed === true });
      if (r.added) { out.added++; adds.unshift({ undo: r.undo, name: r.contact.name || r.contact.email, email: r.contact.email, companyId: co.id, companyName: co.name, at: now(), undone: false }); activity(`Added ${r.contact.name || r.contact.email} to ${co.name} from your mail`, 'Undo is on the company page.'); }
      else if (!/already in the CRM/.test(r.why)) out.notAdded.push({ from: msg.from, why: r.why });
      if (!msg.hasAttachments || typeof m.attachments !== 'function') continue;
      let atts = []; try { atts = await m.attachments(msg.id) || []; } catch {}
      for (const a of atts) {
        if (!DOCS.has(String(a.foundType || '').toLowerCase()) || a.state === 'mismatch') continue;
        let hit = paperStage(a.nameGiven || a.nameSafe);
        // the first text, only for a document Mail has read already and only while online (it is fetched again)
        if (!hit && a.readBy && typeof m.readAttachment === 'function' && textReads < TEXT_READS && !offline()) {
          textReads++; try { const t = await m.readAttachment(a.id, { module: 'sales' }); hit = paperStage(unwrap(t?.text).slice(0, 3000)); } catch {}
        }
        if (!hit) continue;
        crm.linkMail({ companyId: co.id, messageId: msg.id, from: msg.from, subject: flat(a.nameSafe || a.nameGiven), date: msg.date, kind: 'attachment' });
        if (asks.some(x => x.companyId === co.id && x.messageId === msg.id && x.stage === hit.stage)) continue;
        asks.unshift({ id: 'ma_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), companyId: co.id, companyName: co.name, stage: hit.stage, word: hit.word,
          file: flat(a.nameSafe || a.nameGiven).slice(0, 200), messageId: msg.id, from: msg.from, subject: flat(msg.subject).slice(0, 300), date: msg.date || '', status: 'waiting', created: now(), decided: null });
        out.asks++;
      }
    }
    put('mailLink:seen', [...seen].slice(-SEEN_MAX)); put('mailLink:adds', adds.slice(0, LIST_MAX)); put('mailLink:asks', asks.slice(0, LIST_MAX));
    const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
    out.text = `${n(out.linked, 'mail', 'mails')} linked to companies, ${n(out.added, 'contact', 'contacts')} added from mail, ${n(out.asks, 'paper', 'papers')} waiting for you to say whether the engagement moves.`;
    return out;
  }
  /** One run at a time; a mail check that ends while one runs gives one more run after it. */
  async function run() {
    if (running) { again = true; return running; }
    running = (async () => { try { let r; do { again = false; r = await runOnce(); } while (again && !halted()); return r; } finally { running = null; } })();
    return running;
  }
  const asks = (companyId) => get('mailLink:asks', []).filter(x => !companyId || x.companyId === companyId).map(x => ({ ...x, stageLabel: crm.stages('engagement').find(s => s.id === x.stage)?.label || x.stage }));
  const decide = (id, status) => {
    const list = get('mailLink:asks', []); const x = list.find(a => a.id === id);
    if (!x) throw Object.assign(new Error('That question is gone.'), { status: 404 });
    if (x.status !== 'waiting') throw Object.assign(new Error(`You already answered it (${x.status}).`), { status: 409 });
    return { list, x, done: () => { x.status = status; x.decided = now(); put('mailLink:asks', list); } };
  };
  /** The owner's yes: the company's one open engagement moves to that stage, with the paper's name as the note. */
  function keepAsk(id, { dealId = '' } = {}) {
    const { x, done } = decide(id, 'kept');
    if (!crm.getCompany(x.companyId)) throw Object.assign(new Error('That company is no longer in the CRM.'), { status: 404 });
    const open = crm.deals().filter(d => d.companyId === x.companyId && d.track === 'engagement' && d.open);
    let deal = dealId ? open.find(d => d.id === dealId) : open.length === 1 ? open[0] : null;
    if (dealId && !deal) throw Object.assign(new Error('That engagement is not open for this company.'), { status: 404 });
    if (!deal && open.length > 1) throw Object.assign(new Error(`${x.companyName} has ${open.length} open engagements. Pick the one this paper is for.`), { status: 409, field: 'dealId', choices: open.map(d => ({ id: d.id, title: d.title, stage: d.stageLabel })) });
    if (!deal) deal = crm.addDeal({ companyId: x.companyId, track: 'engagement', title: x.companyName });
    const note = `From the mail "${x.subject || 'no subject'}" with ${x.file}`.slice(0, 900);
    const r = deal.stage === x.stage ? { deal, step: null } : crm.moveStage(deal.id, { to: x.stage, note });
    done();
    return { ask: { ...x, status: 'kept' }, deal: r.deal, step: r.step, text: r.step ? `${r.deal.title} moved from ${r.step.fromLabel} to ${r.step.toLabel}.` : `${r.deal.title} is already at that stage. Nothing changed.` };
  }
  function dropAsk(id) { const { x, done } = decide(id, 'dropped'); done(); return { ask: { ...x, status: 'dropped' }, text: 'Left as it was. This paper will not be asked about again.' }; }
  const adds = (companyId) => get('mailLink:adds', []).filter(x => !companyId || x.companyId === companyId);
  function undo(token) {
    const list = get('mailLink:adds', []); const x = list.find(a => a.undo === token);
    const r = crm.undoContactFromMail(token);
    if (x && r.removed) { x.undone = true; put('mailLink:adds', list); }
    return r;
  }
  const onEvent = (type, d) => { if (type === 'mail' && d?.change === 'inbox') run().catch(() => {}); };
  return { run, asks, keepAsk, dropAsk, adds, undo, onEvent };
}
