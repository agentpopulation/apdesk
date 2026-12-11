// Citations for a report's sources: BibTeX, RIS and APA, made from what the pages said. An author or a date the page did
// not give is never filled in: no author puts the title first, no date says (n.d.). The accessed day is in the owner's zone.
import { reportDate } from './deep.js';

const one = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The date a page gave, as written: "2024-03-05", "2024-03" or "2024" at the start (an ISO time after it is ignored); else null. */
export function pageDate(published) {
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?(?![\d])/.exec(one(published));
  if (!m) return null;
  const y = Number(m[1]), mo = m[2] ? Number(m[2]) : null, d = m[3] ? Number(m[3]) : null;
  if (y < 1000 || (mo && (mo < 1 || mo > 12)) || (d && (d < 1 || d > 31))) return null;
  if (mo && d && new Date(Date.UTC(y, mo - 1, d)).getUTCDate() !== d) return null;
  return { y, m: mo, d };
}
/** The names a byline gives. "By" is taken off; names are split only on the word "and", and only when every part has two
 *  words or more and no comma; otherwise ("Ramos & Hijos Ltd", "Okafor, Ngozi") the byline is kept whole. */
export function authorsOf(byline) {
  const b = one(byline).replace(/^by\s+/i, '').replace(/[.,;]+$/, '').trim();
  if (!b) return [];
  const parts = b.split(/\s+and\s+/i).map((x) => x.trim()).filter(Boolean);
  return parts.some((x) => x.includes(',') || x.includes('&') || x.split(/\s+/).length < 2) ? [b] : parts;
}
/** A day as YYYY-MM-DD in the owner's zone (the computer's own zone when the stored one is not accepted). */
export function dayIn(when, timeZone) {
  const at = new Date(when || Date.now()); const t = isNaN(at) ? new Date() : at;
  for (const z of [timeZone, undefined]) { try { return new Intl.DateTimeFormat('en-CA', { timeZone: z || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).format(t); } catch {} }
  return t.toISOString().slice(0, 10);
}
const pad = (n) => String(n).padStart(2, '0');
const isoOf = (d) => (d ? [d.y, d.m && pad(d.m), d.m && d.d && pad(d.d)].filter(Boolean).join('-') : '');

// ---- BibTeX (@online, as biblatex reads it)
const BIB_WORD = { '\\': '\\textbackslash{}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}' };
const bibEsc = (s) => one(s).replace(/[\\{}%&$#_~^]/g, (ch) => BIB_WORD[ch] || '\\' + ch);
export function bibKey(s) { const d = pageDate(s.published); return `${String(s.host || 'source').toLowerCase().replace(/[^a-z0-9]+/g, '')}${d ? d.y : 'nd'}_${s.n}`; }
export function toBibTeX(sources, { timeZone, accessed } = {}) {
  return sources.map((s) => {
    const d = pageDate(s.published); const au = authorsOf(s.byline);
    const f = [['title', bibEsc(s.title)], ...(au.length ? [['author', au.map((a) => `{${bibEsc(a)}}`).join(' and ')]] : []), ...(d ? [['date', isoOf(d)]] : []),
      ['url', one(s.url).replace(/([%#{}\\])/g, '\\$1')], ['urldate', dayIn(s.accessed || accessed, timeZone)], ['organization', bibEsc(s.host)]];
    return `@online{${bibKey(s)},\n${f.map(([k, v]) => `  ${k} = {${v}}`).join(',\n')}\n}\n`;
  }).join('\n');
}

// ---- RIS
const risVal = (s) => one(s).replace(/\r|\n/g, ' ');
export function toRIS(sources, { timeZone, accessed } = {}) {
  return sources.map((s) => {
    const d = pageDate(s.published); const au = authorsOf(s.byline);
    const rows = [['TY', 'ELEC'], ['TI', risVal(s.title)], ...au.map((a) => ['AU', risVal(a)]), ...(d ? [['PY', String(d.y)]] : []), ...(d?.m ? [['DA', `${d.y}/${pad(d.m)}/${d.d ? pad(d.d) : ''}`]] : []),
      ['UR', risVal(s.url)], ['Y2', dayIn(s.accessed || accessed, timeZone).replace(/-/g, '/')], ['PB', risVal(s.host)], ['ER', '']];
    return rows.map(([k, v]) => `${k}  - ${v}`.trimEnd() + (k === 'ER' ? ' ' : '')).join('\r\n') + '\r\n';
  }).join('\r\n');
}

// ---- APA 7, web page: Author. (Year, Month Day). Title. Site. Retrieved <day>, from URL
const stop = (s) => (/[.?!]$/.test(s) ? s : s + '.');
const names = (au) => (au.length < 2 ? au[0] : au.length === 2 ? `${au[0]} & ${au[1]}` : `${au.slice(0, -1).join(', ')}, & ${au.at(-1)}`);
const apaDate = (d) => (d ? `(${d.y}${d.m ? ', ' + MONTHS[d.m - 1] + (d.d ? ' ' + d.d : '') : ''})` : '(n.d.)');
export function apaEntry(s, { timeZone, locale, accessed } = {}) {
  const d = pageDate(s.published); const au = authorsOf(s.byline); const title = one(s.title) || one(s.host);
  const when = new Date(s.accessed || accessed || Date.now());
  const got = `Retrieved ${reportDate({ locale, timeZone }, isNaN(when) ? new Date() : when)}, from ${one(s.url)}`;
  const site = one(s.host);
  return au.length ? `${stop(names(au))} ${apaDate(d)}. ${stop(title)} ${stop(site)} ${got}` : `${stop(title)} ${apaDate(d)}. ${stop(site)} ${got}`;
}
export function toAPA(sources, opts = {}) {
  return sources.map((s) => apaEntry(s, opts)).sort((a, b) => a.localeCompare(b)).join('\n\n') + '\n';
}

export const FORMATS = {
  bib: { make: toBibTeX, ext: 'bib', type: 'application/x-bibtex; charset=utf-8' },
  ris: { make: toRIS, ext: 'ris', type: 'application/x-research-info-systems; charset=utf-8' },
  apa: { make: toAPA, ext: 'txt', type: 'text/plain; charset=utf-8' },
};
