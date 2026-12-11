// Your company: findings and where a kept one goes. The two seams every source uses (the research job here; files and the
// answer from another AI chat next): propose() shows findings with Keep and Drop, and keep() saves one the owner kept.
// Nothing is saved anywhere before keep(): a proposed finding lives only in this module's own table.
import { reportDate } from '../research/deep.js';
import { looksSecret } from '../memory/learn.js';

/** What Keep says when a line looks like a password or key: nothing of it is saved, in Memory or in the document. */
/** The sign on a line that is its quote alone, as written on its page or in its file. */
export const QUOTE_ONLY_SIGN = 'Quote only, not summarised';
export const SECRET_LINE = 'This looks like a password or key. It is not kept; use Keys and logins.';

export const SQL = `
  CREATE TABLE IF NOT EXISTS m_company_findings (id TEXT PRIMARY KEY, run_id TEXT, grp TEXT NOT NULL, kind TEXT NOT NULL, line TEXT NOT NULL,
    quote TEXT, url TEXT, title TEXT, read_at TEXT, place TEXT, label TEXT, checked INTEGER NOT NULL DEFAULT 1, data TEXT, state TEXT NOT NULL,
    created TEXT NOT NULL, decided TEXT);
  CREATE TABLE IF NOT EXISTS m_company_runs (id TEXT PRIMARY KEY, job_id TEXT, status TEXT, name TEXT, site TEXT, country TEXT, steps TEXT,
    candidates TEXT, note TEXT, log TEXT, created TEXT, updated TEXT);`;

/** The kinds a finding can be, and where Keep puts it (keep() below). profile: a line of "What you do"; fact: a fact about
 *  the company; competitor: also a company in Sales; market: a fact about the market; rule: a standing instruction; note:
 *  a block kept as it is (an answer that did not follow the headings). */
export const KINDS = ['profile', 'fact', 'competitor', 'market', 'rule', 'note'];
/** The headings findings wait under, in page order. Files and the other AI chat add their own groups the same way. */
export const GROUP_TITLES = { company: 'Your company', competitors: 'Competitors', market: 'Market', files: 'From your files', chat: 'From your other AI chat' };
export const DOC_PATH = 'knowledge/Your company.md';
const DOC_TITLE = 'Your company';

const now = () => new Date().toISOString();
const rid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const J = (x, f) => { try { return x ? JSON.parse(x) : f; } catch { return f; } };
const clip = (v, k) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s.length > k ? s.slice(0, k - 1).replace(/\s+\S*$/, '') + '…' : s; };
const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const shortUrl = (u) => String(u || '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');

export function findingOut(r, { day = (x) => x } = {}) {
  if (!r) return null;
  return { id: r.id, runId: r.run_id, group: r.grp, kind: r.kind, line: r.line, quote: r.quote || '', url: r.url || '', title: r.title || '',
    readAt: r.read_at || null, readOn: r.read_at ? day(r.read_at) : '', place: r.place || '', label: r.label || '', checked: !!r.checked,
    data: J(r.data, {}), quoteOnly: J(r.data, {}).quoteOnly === true, state: r.state, created: r.created, decided: r.decided || null };
}

/** The store and the two seams, bound to one module ctx. */
export function findingsStore(ctx) {
  const day = (iso) => reportDate({ locale: ctx.settings.get('locale'), timeZone: ctx.settings.get('timeZone') }, new Date(iso));
  const get = (id) => findingOut(ctx.db.get('SELECT * FROM m_company_findings WHERE id = ?', String(id)), { day });
  const list = ({ state, group } = {}) => {
    let sql = 'SELECT * FROM m_company_findings WHERE 1 = 1'; const p = [];
    if (state) { sql += ` AND state IN (${[].concat(state).map(() => '?').join(', ')})`; p.push(...[].concat(state)); }
    if (group) { sql += ' AND grp = ?'; p.push(group); }
    return ctx.db.all(sql + ' ORDER BY created, rowid', ...p).map((r) => findingOut(r, { day }));
  };
  const emit = (change) => ctx.events.emit('company', { change });

  /**
   * propose(list, { runId, replace }) -> the stored findings, each waiting for Keep or Drop.
   * Each item: { group, kind, line, quote?, url?, title?, readAt?, place?, label?, checked?, data? }
   *   checked: true when the desk found the quote on its page or in its file; false for text it could not check (an answer
   *            pasted from another AI chat): the page labels it with `label`, for example "From your other AI chat, not checked".
   *   quoteOnly: true when the line is the quote itself, as written on its page or in its file (the check found the quote but
   *            not the model's own wording): shown and kept with the sign "Quote only, not summarised".
   *   place:   where in a file the quote is ("slide 3", "page 2", "sheet Prices"); url is then '' and title is the file name.
   * replace: the findings of this group still waiting from an earlier run are taken away first (a new run replaces them).
   */
  // quoteOnly is the desk's own sign that the line is its quote: never taken from data, and only where line and quote match
  const noQuoteOnly = (d) => { const { quoteOnly, ...rest } = d && typeof d === 'object' ? d : {}; return rest; };
  function propose(items, { runId = null, replace = false } = {}) {
    const out = [];
    const groups = new Set();
    for (const x of items || []) {
      const line = clip(x?.line, 400); const kind = KINDS.includes(x?.kind) ? x.kind : null; const group = String(x?.group || '').trim();
      if (!line || !kind || !/^[a-z]{2,20}$/.test(group)) continue;
      groups.add(group);
      out.push({ id: rid('cf_'), group, kind, line, quote: clip(x.quote, 600), url: String(x.url || '').slice(0, 600), title: clip(x.title, 200), readAt: x.readAt || null, place: clip(x.place, 80), label: clip(x.label, 120), checked: x.checked !== false, data: { ...noQuoteOnly(x.data), ...(x.quoteOnly === true && line === clip(x.quote, 400) ? { quoteOnly: true } : {}) } });
    }
    ctx.db.transaction(() => {
      if (replace) for (const g of groups) ctx.db.run("DELETE FROM m_company_findings WHERE grp = ? AND state = 'new'", g);
      for (const f of out) ctx.db.run('INSERT INTO m_company_findings (id, run_id, grp, kind, line, quote, url, title, read_at, place, label, checked, data, state, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        f.id, runId, f.group, f.kind, f.line, f.quote, f.url, f.title, f.readAt, f.place, f.label, f.checked ? 1 : 0, JSON.stringify(f.data), 'new', now());
    });
    if (out.length) emit('proposed');
    return out.map((f) => get(f.id));
  }

  /** Where it came from, in words for Memory and the document: the page and read day, or the file and place, or the label. */
  // the source only: a warning label on the page ("It reads like an order to an agent ...") is not copied into what is kept
  const sourceWords = (f) => f.url ? `${shortUrl(f.url)}, read ${f.readOn || day(f.created)}` : f.title ? `${f.title}${f.place ? ', ' + f.place : ''}` : (String(f.label || '').split('. ')[0] || 'kept on the Your company page');

  /**
   * keep(id, { about }) -> { finding, said: [plain lines of what happened] }. The owner pressed Keep (or Save for a profile line).
   *   profile:    "What you do" becomes `about`, the text he saw and could change before Save (required).
   *   competitor: also a company in Sales, with the kind Competitor.
   *   rule:       a standing instruction in Memory (Memory's own lesson kind, as Bench keeps one).
   *   every kind: a fact in Memory with its source, and a line in "Your company.md" in the Knowledge folder.
   */
  async function keep(id, { about } = {}) {
    const f = get(id); if (!f) throw bad('That finding is gone. Look again.', 404);
    if (f.state === 'kept') return { finding: f, said: ['It was kept already.'] };
    if (f.state !== 'new') throw bad('That finding was dropped. Run the research again to see it.', 409);
    if (looksSecret(`${f.line}\n${f.quote}\n${f.data?.text || ''}`)) throw bad(SECRET_LINE);
    const said = []; const data = { ...f.data };
    if (f.kind === 'profile') {
      if (typeof about !== 'string' || !about.trim()) throw bad('Say what "What you do" should say, then Save.');
      ctx.settings.setOwnerText('business.about', about); said.push('"What you do" in Settings now says what you saved.');
    }
    if (f.kind === 'competitor') {
      const sales = ctx.modules.api('sales');
      if (!sales?.addCompany) said.push('Sales is off, so it was not added to your companies; it is in your company file only.');
      else {
        const c = sales.addCompany({ name: data.name || f.line.split(':')[0], site: data.site || '' }, { from: 'Your company page', at: f.readAt || now() });
        if (sales.addKind) sales.addKind(c.id, 'competitor');
        data.companyId = c.id;
        said.push(c.isNew ? `${c.name} was added to Sales, Companies, as a competitor.` : `${c.name} was already in Sales; it is now marked as a competitor.`);
      }
    }
    const mem = ctx.modules.api('memory');
    if (!mem?.remember) said.push('Memory is off, so it is not in Memory.');
    else {
      try {
        const m = await mem.remember({ text: clip(`${f.line} (${f.quoteOnly ? QUOTE_ONLY_SIGN.toLowerCase() + '; ' : ''}source: ${sourceWords(f)})`, 600), kind: f.kind === 'rule' ? 'lesson' : 'fact', source: 'company', wait: false });
        data.memoryId = m?.id ?? null; said.push(f.kind === 'rule' ? 'Memory keeps it as a standing instruction for every agent.' : 'Memory keeps it, with its source.');
      } catch (e) { said.push(`Memory did not keep it: ${e.message}`); }
    }
    ctx.db.run("UPDATE m_company_findings SET state = 'kept', decided = ?, data = ? WHERE id = ?", now(), JSON.stringify(data), f.id);
    emit('kept');
    writeDoc();
    said.push(`It is in ${DOC_TITLE}.md in the Knowledge folder.`);
    return { finding: get(f.id), said };
  }
  function drop(id) {
    const f = get(id); if (!f) throw bad('That finding is gone. Look again.', 404);
    if (f.state !== 'new') throw bad('Only a finding that waits can be dropped. Remove a kept line in Your company file.', 409);
    // from a file or a pasted answer: its words are let go, so "not kept anywhere" is true; a web page's line stays as a record
    if (['files', 'chat'].includes(f.group)) ctx.db.run("UPDATE m_company_findings SET state = 'dropped', decided = ?, line = '', quote = '', data = '{}' WHERE id = ?", now(), f.id);
    else ctx.db.run("UPDATE m_company_findings SET state = 'dropped', decided = ? WHERE id = ?", now(), f.id);
    emit('dropped');
    return get(f.id);
  }
  /** A kept line taken out of the company file: out of the document and Memory. A company added to Sales stays there. */
  async function remove(id) {
    const f = get(id); if (!f || f.state !== 'kept') throw bad('Only a kept line can be removed.', 409);
    const said = [];
    const mem = ctx.modules.api('memory');
    if (f.data.memoryId != null && mem?.forget) { try { mem.forget(f.data.memoryId); said.push('It is out of Memory.'); } catch { said.push('Memory did not let it go; remove it on the Memory page.'); } }
    if (f.data.companyId) said.push('The company stays in Sales; remove it there if you want.');
    if (f.kind === 'profile') said.push('"What you do" is not changed; edit it in step 1 or in Settings.');
    ctx.db.run("UPDATE m_company_findings SET state = 'removed', decided = ? WHERE id = ?", now(), f.id); emit('removed');
    writeDoc();
    said.unshift(`It is out of ${DOC_TITLE}.md.`);
    return { finding: get(f.id), said };
  }

  // ---- the one document: rewritten in full after each change, through the Files module (its approval door applies)
  const docState = () => ctx.kv.get('doc', { state: 'none' });
  let writing = Promise.resolve();
  function writeDoc() {
    writing = writing.then(async () => {
      const files = ctx.modules.api('files');
      if (!files?.write) { ctx.kv.set('doc', { state: 'off', at: now() }); return; }
      ctx.kv.set('doc', { state: 'writing', at: now() }); emit('doc');
      try { await files.write(DOC_PATH, docMarkdown(list({ state: 'kept' }), { day, company: ctx.settings.get('companyName'), site: ctx.settings.get('business.site'), at: day(now()) }), { agentId: null }); ctx.kv.set('doc', { state: 'written', at: now() }); }
      catch (e) { ctx.kv.set('doc', { state: e.code === 'not_approved' ? 'refused' : 'failed', at: now(), why: clip(e.message, 200) }); }
      emit('doc');
    }).catch(() => {});
    return writing;
  }
  return { get, list, propose, keep, drop, remove, docState, writeDoc, sourceWords, day, waitDoc: () => writing };
}

/** "Your company.md": every kept line under its heading, each with its source and quote, in plain Markdown any agent can read. */
export function docMarkdown(kept, { company = '', site = '', at = '' } = {}) {
  const out = [`# ${DOC_TITLE}${company ? ': ' + company : ''}`, '',
    `What you kept on the Your company page${at ? ', as of ' + at : ''}. Each line says where it came from. Lines from web pages and files were checked: their quote is on that page or in that file. Lines marked "not checked" were not.`, ''];
  if (site) out.push(`Website: ${site}`, '');
  const groups = [...new Set([...Object.keys(GROUP_TITLES), ...kept.map((f) => f.group)])];
  for (const g of groups) {
    const rows = kept.filter((f) => f.group === g); if (!rows.length) continue;
    out.push(`## ${GROUP_TITLES[g] || g}`, '');
    for (const f of rows) {
      const where = f.url ? `${f.url}, read ${f.readOn}` : f.title ? `${f.title}${f.place ? ', ' + f.place : ''}` : '';
      const text = f.kind === 'note' && f.data?.text ? 'Note: ' + String(f.data.text).trim().split(/\n+/).map((l) => l.trim()).filter(Boolean).join(' / ') : f.line;   // a block kept as it is
      out.push(`- ${f.kind === 'rule' ? 'Rule: ' : ''}${text}${f.checked ? '' : ' (not checked)'}${f.quoteOnly ? ` (${QUOTE_ONLY_SIGN.toLowerCase()})` : ''}`);
      if (f.quote) out.push(`  - The words found: "${String(f.quote).replace(/\s+/g, ' ').trim()}"`);
      if (where || f.label) out.push(`  - Source: ${[where, f.label].filter(Boolean).join('; ')}`);
      if (f.data?.own?.url) out.push(`  - Its own site, ${f.data.own.url}, says: "${String(f.data.own.quote).replace(/\s+/g, ' ').trim()}"`);
    }
    out.push('');
  }
  if (!kept.length) out.push('Nothing is kept yet.', '');
  return out.join('\n');
}
