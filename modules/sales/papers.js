// Papers for a deal (NDA, MoU, proposal): the owner's own template from Files › templates, filled by code only. Each
// {{blank}} gets the value the CRM or Settings holds, or "[to fill]" when none does. No model reads, writes or changes a
// word. Saved through Office's makeDoc (which asks the file.write approval) as <Paper>-<Company>-DRAFT, under
// Files › deals › <Company>, and recorded on the deal's step when the owner moves it to a stage with the paper.
import fs from 'node:fs/promises';
import path from 'node:path';
import { todayIn } from './crm.js';

export const DRAFT_LINE = 'DRAFT made from your template. The desk does not give legal advice. Have it checked before anyone signs.';
export const TO_FILL = '[to fill]';
export const TEMPLATE_FOLDER = 'templates';
export const NO_TEMPLATE = 'No template yet. Put your own NDA, MoU or proposal as a plain text or Markdown file (.txt or .md) in Files › templates, with blanks like {{their_company}}, {{our_person}} and {{date}}. The desk offers no ready-made legal text.';
/** The blanks a template may use, with what fills each. Shown on the page so the owner knows what to write. */
export const BLANKS = Object.freeze({
  their_company: 'the company\'s name', their_site: 'its site', their_city: 'its city', their_country: 'its country',
  their_contact: 'the deal\'s contact', their_contact_role: 'that contact\'s role', their_contact_email: 'that contact\'s mail address',
  our_company: 'your business name (Settings)', our_person: 'your person on the deal', our_person_role: 'that person\'s role',
  date: 'today, in your time zone', deal_title: 'the deal\'s name', deal_value: 'the deal\'s value', next_step: 'the next step', next_date: 'its day', paper: 'the paper\'s name',
});
const TEMPLATE_EXT = /\.(md|markdown|txt)$/i;
const BLANK = /\{\{\s*([A-Za-z][A-Za-z0-9_ ]{0,40}?)\s*\}\}/g;
const MAX_TEMPLATE = 200_000;
const fail = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });

/** The longest value put into one blank. */
export const VALUE_MAX = 200;
/**
 * A value as plain words in the paper: control and direction-changing characters out, one line, at most VALUE_MAX
 * characters, and every Markdown sign (ASCII punctuation, braces aside) escaped, so a name such as
 * "Lena [(sign here)](https://x.example)" is printed as written and never becomes a link, a heading, a list or bold text.
 */
export function plainValue(v) {
  const t = String(v ?? '').replace(/[\p{Cc}\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/gu, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(t).slice(0, VALUE_MAX).join('').trim().replace(/[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`|~]/g, '\\$&');
}

/** Fill every {{blank}} once, left to right; a value is never read again for blanks. Returns { text, blanks, filled }. */
export function fillTemplate(text, values = {}) {
  const blanks = new Set(); const filled = new Set();
  const out = String(text ?? '').replace(BLANK, (m, k) => {
    const key = k.trim().toLowerCase().replace(/\s+/g, '_');
    const v = plainValue(values[key]);
    if (!v) { blanks.add(key); return TO_FILL; }
    filled.add(key); return v;
  });
  return { text: out, blanks: [...blanks], filled: [...filled] };
}

/** "NDA template.md" -> "NDA"; "mou.txt" -> "mou". The paper's name as the owner wrote it, without the word template. */
export function paperName(file) {
  const stem = path.basename(String(file || '')).replace(TEMPLATE_EXT, '');
  return stem.replace(/[\s_-]*template[\s_-]*/gi, ' ').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'Paper';
}
/** A name that is safe in a file or folder name on Windows and Linux, as written (case kept). */
const namePart = (s, fallback) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '') || fallback;

/** The values the CRM and Settings hold for a deal's paper. A value nobody gave stays out (the blank reads [to fill]). */
export function paperValues(crm, deal, { settings, paper = '', at = new Date() } = {}) {
  const get = (k) => { try { return settings?.get?.(k) || ''; } catch { return ''; } };
  const locale = get('locale') || undefined; const zone = get('timeZone') || '';
  const longDay = (d) => { if (!d) return ''; try { return new Date(d + 'T00:00:00Z').toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); } catch { return d; } };
  const co = deal?.companyId ? crm.getCompany(deal.companyId) : null;
  const ct = deal?.contactId ? crm.getContact?.(deal.contactId) : null;
  const ownerId = deal?.ownerId || co?.ownerId || null;
  const our = ownerId ? (crm.team?.() || []).find(t => t.id === ownerId) : null;
  // "You" on the team list is the owner: his own name from Settings, or a blank to fill
  const ourName = our ? (our.you ? get('ownerName') : our.name) : '';
  let value = '';
  if (deal?.value != null) { try { value = new Intl.NumberFormat(locale, deal.currency ? { style: 'currency', currency: deal.currency } : {}).format(Number(deal.value) / 100); } catch { value = String(Number(deal.value) / 100); } }
  return {
    their_company: co?.name || '', their_site: co?.host || co?.site || '', their_city: co?.city || '', their_country: co?.country || '',
    their_contact: ct?.name || deal?.contactName || '', their_contact_role: ct?.role || '', their_contact_email: ct?.email || '',
    our_company: get('companyName'), our_person: ourName, our_person_role: our?.role || '',
    date: longDay(todayIn(zone, at)), deal_title: deal?.title || '', deal_value: value, next_step: deal?.nextStep || '', next_date: longDay(deal?.nextDate), paper,
  };
}

const templatesDir = (ctx) => ctx.workspacePath(TEMPLATE_FOLDER);
/** The owner's templates in Files › templates: [{ file, paper }]. None, or no folder yet: []. */
export async function listTemplates(ctx) {
  const dir = templatesDir(ctx);
  const items = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  return items.filter(d => d.isFile() && !d.name.startsWith('.') && TEMPLATE_EXT.test(d.name)).map(d => ({ file: d.name, paper: paperName(d.name) }))
    .sort((a, b) => a.file.localeCompare(b.file));
}
/** One template's text: only a file name inside Files › templates (no folder, no link out of it), text or Markdown. */
export async function readTemplate(ctx, file) {
  const name = String(file || '');
  if (!name || name !== path.basename(name) || /[\\/]|\.\./.test(name) || !TEMPLATE_EXT.test(name)) throw fail(400, 'Pick a template from the list: a .txt or .md file in Files › templates.', { field: 'template' });
  const dir = templatesDir(ctx);
  const real = await fs.realpath(path.join(dir, name)).catch(() => null);
  const realDir = await fs.realpath(dir).catch(() => null);
  if (!real || !realDir || path.dirname(real) !== realDir) throw fail(404, `${name} is not in Files › templates any more.`, { field: 'template' });
  const st = await fs.stat(real);
  if (st.size > MAX_TEMPLATE) throw fail(413, `${name} is too long for a template (200 KB at most).`, { field: 'template' });
  return fs.readFile(real, 'utf8');
}

const halted = (ctx) => !!ctx.panic?.halted || ctx.panic?.signal?.aborted === true;

/**
 * draftPaper(ctx, crm, { dealId, template, to, who }) -> { path, name, paper, blanks, step, moved, already }
 * template: a file name in Files › templates. to: a stage of the deal's track to record the paper on (optional); when the
 * deal is already there, the file is saved and no step is added (already: true).
 */
export async function draftPaper(ctx, crm, { dealId, template, to = '', who = {} } = {}) {
  if (halted(ctx)) throw fail(409, 'Everything is stopped. Nothing was made.', { code: 'halted' });
  const deal = crm.getDeal(String(dealId || ''));
  if (!deal) throw fail(404, 'That deal is not in the CRM.');
  if (!template) {
    if (!(await listTemplates(ctx)).length) throw fail(409, NO_TEMPLATE, { code: 'no_template' });
    throw fail(400, 'Pick the template to fill.', { field: 'template' });
  }
  if (to && !crm.stageOk(to, deal.track)) throw fail(400, 'That stage does not exist.', { field: 'stage' });
  const office = ctx.modules?.api?.('office');
  if (!office?.makeDoc) throw fail(409, 'Making a Word file needs the Office module. Switch it on in Settings › Modules.', { code: 'no_office' });
  const text = await readTemplate(ctx, template);
  const paper = paperName(template);
  const values = paperValues(crm, deal, { settings: ctx.settings, paper });
  const filled = fillTemplate(text, values);
  const co = values.their_company;
  const title = `${paper}-${namePart(co, 'No-company')}-DRAFT`;
  const markdown = `# ${title}\n\n${DRAFT_LINE}\n\n${filled.text.trim()}\n`;
  const r = await office.makeDoc({ title, fileName: title, markdown, format: 'docx', dir: `deals/${namePart(co, 'No-company')}` }, who);
  if (halted(ctx)) return { path: r.path, name: r.name, paper, blanks: filled.blanks, step: null, moved: false, already: false };
  let step = null; let already = false;
  if (to) {
    if (to === crm.getDeal(deal.id)?.stage) already = true;
    else step = crm.moveStage(deal.id, { to, file: r.path }).step;
  }
  return { path: r.path, name: r.name, paper, blanks: filled.blanks, step, moved: !!step, already };
}

/** Steps with fileGone: true when their file is no longer in Files (moved or deleted); a step with no file is left as it is. */
export async function filesThere(ctx, steps = []) {
  return Promise.all(steps.map(async (s) => {
    if (!s.file) return s;
    let ok = false;
    try { await fs.access(ctx.workspacePath(...String(s.file).split('/').filter(Boolean))); ok = true; } catch {}
    return { ...s, fileGone: !ok };
  }));
}

/** The papers routes, owner only. server.js calls paperRoutes(ctx, crm, { mailAsks }) once. */
export function paperRoutes(ctx, crm, { mailAsks = () => [] } = {}) {
  const route = (method, p, fn) => ctx.route(method, p, async (req, res, arg) => {
    if (!arg.owner) return ctx.json(res, { error: 'Only the owner at this desk can do that.' }, 403);
    try { ctx.json(res, await fn(arg)); }
    catch (e) {
      if (e.code === 'not_approved') return ctx.json(res, { error: e.message, code: e.code }, 403);
      if (e.status) return ctx.json(res, { error: e.message, field: e.field, code: e.code, ...(e.ask ? { ask: e.ask } : {}) }, e.status);
      throw e;
    }
  });
  route('GET', '/crm/papers/templates', async () => ({ templates: await listTemplates(ctx), folder: TEMPLATE_FOLDER, draftLine: DRAFT_LINE, noTemplate: NO_TEMPLATE, blanks: BLANKS }));
  route('POST', '/crm/deals/:id/paper', async ({ params, body }) => draftPaper(ctx, crm, { dealId: params.id, template: body?.template, to: body?.to || '' }));
  // the papers timeline and their key terms (paper-terms.js, loaded on first use: it reads files with Your company's readers)
  const terms = () => import('./paper-terms.js');
  route('GET', '/crm/deals/:id/papers', async ({ params }) => { const rows = (await terms()).timeline(crm, mailAsks, params.id); if (!rows) throw fail(404, 'That deal is not in the CRM.'); return { papers: await filesThere(ctx, rows), draftLine: DRAFT_LINE }; });
  route('POST', '/crm/deals/:id/papers/terms', async ({ params, body }) => (await terms()).readTerms(ctx, crm, { dealId: params.id, file: body?.file }));
  route('POST', '/crm/papers/yes', async ({ body }) => (await terms()).sayYes(ctx, crm, { dealId: body?.dealId, file: body?.file, key: body?.key }));
  route('POST', '/crm/paper-terms/:id/keep', async ({ params }) => ({ term: crm.decideTerm(params.id, 'kept') }));
  route('POST', '/crm/paper-terms/:id/drop', async ({ params }) => ({ term: crm.decideTerm(params.id, 'dropped') }));
}
