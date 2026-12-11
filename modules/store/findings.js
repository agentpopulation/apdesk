// The check's red and yellow lines as findings the Admin reads and decides on. Only the few things in HARD stop a module
// (the desk staying sound); every other line is shown, in full, and the Admin may add it anyway. A line carries names
// the module's author chose (file names, ids, quoted text): before it is kept or shown, hidden, control and
// direction characters become a visible <U+XXXX> mark, a quoted name is cut to 60 characters and the line to 300.

/** On every add, with or without findings: a module with no finding still runs with the desk's own powers. */
export const HONEST = 'It runs inside the desk with the desk\'s own powers: your files, your saved keys, the network.';
export const ACT_AS_YOU = 'With these findings it can act as you on this desk, including approving its own next module and resuming after Panic.';
export const NOT_READ_HEAD = 'The check did not read these files. They can do anything.';
export const ALSO_HEAD = 'The check also found';
/** The Agents module checks the Admin's yes in its own space; a person's space cannot read the Admin's approvals yet. */
export const SKILL_MAIN_ONLY = 'Skills from Browse or a file are added in the Admin\'s own space. Ask the Admin to add it there.';

/** check.mjs's own words for a file it did not read (depth, node_modules, hidden file, not plain, file kind, test host,
 *  does not parse, could not read). A line goes under NOT_READ_HEAD only on one of these, never by a guess. */
const NOT_READ = [
  /: folders nested \d+ deep; at most \d+\./,
  /^It holds a node_modules folder \(/,
  / is a hidden file or folder\.$/,
  / is not a plain file\.$/,
  /: a module may hold only js, mjs, json, md, css, svg and png files\.$/,
  /^testhost\.js is not this kit's test host\./,
  / does not parse: /,
  /: the checker could not read this file the way Node does /,
];

/** What still stops a module or a skill, each with the one line the owner reads (PLAN section 3). */
const HARD = [
  [/^There is no module\.json in the folder\.$|^module\.json is not valid JSON: |^module\.json has no "id"\.$|^The id "[\s\S]*" must be lower-case letters, digits and single dashes\.$/, 'It is not a module: the id becomes its folder, tables and address.'],
  [/ is a link\. Links are refused: they can point anywhere on the PC\.$| is not a plain file\.$/, 'The desk would copy whatever the link points to.'],
  [/^The id "[\s\S]*" is already a module of the desk\.$|^The menu place "[\s\S]*" is one of the official places; |^The menu place "[\s\S]*" belongs to a module of the desk\.$/, 'It would hide or replace one of your own pages.'],
  [/^"menu" must be a list\.$|^"tools" must be a list of tool names\.$|^"(requires|pages)" must be a list of names\.$/, 'A wrong shape breaks your menu.'],
  [/^This skill has \d+ files; the desk named only \d+, so it cannot be checked\.$/, 'It was not read, so nothing can be shown.'],
];

const HIDDEN = /[\u0000-\u001F\u007F-\u009F\p{Cf}\u034F\u115F\u1160\u3164\uFFA0\u2028\u2029]/gu;
/** One line, safe to keep and show as text. */
export function clean(text) {
  const cut = (s, n) => { const c = [...s]; return c.length > n ? c.slice(0, n).join('') + '...' : s; };
  const s = String(text ?? '').replace(/"([^"]*)"/g, (m, q) => `"${cut(q, 60)}"`)
    .replace(HIDDEN, (c) => `<U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}>`);
  return cut(s, 300);
}

const reds = (lines) => (lines || []).filter((l) => l?.level === 'red').map((l) => String(l.text ?? ''));
/** The hard lines among a check's lines, each with its plain reason (cleaned). Empty: nothing stops it. */
export function hardOf(lines) {
  const out = [];
  for (const t of reds(lines)) { const h = HARD.find(([re]) => re.test(t)); if (h) out.push({ text: clean(t), why: h[1] }); }
  return out;
}

/** Cleaned lines with the same wording after "<where>: " as one line that names every place, in order; nothing is lost.
 *  "a.cjs: x" and "b.cjs: x" -> "2 files (a.cjs, b.cjs): x". */
function together(lines) {
  const out = []; const by = new Map();
  for (const t of lines) {
    const i = t.indexOf(': '); if (i < 1) { out.push({ one: t }); continue; }
    const words = t.slice(i + 2); const g = by.get(words);
    if (g) g.where.push(t.slice(0, i)); else { const n = { words, where: [t.slice(0, i)] }; by.set(words, n); out.push(n); }
  }
  return out.map((g) => (g.one != null ? g.one : g.where.length === 1 ? `${g.where[0]}: ${g.words}`
    : `${g.where.length} ${g.where.some((w) => / line \d+$/.test(w)) ? 'places' : 'files'} (${g.where.join(', ')}): ${g.words}`));
}

/** A report's sections (or a flat list of lines) as the two groups the page and the card show, every line kept. */
export function groups(sectionsOrLines) {
  const lines = (sectionsOrLines || []).flatMap((s) => (Array.isArray(s?.lines) ? s.lines : [s]));
  const notRead = []; const alsoRed = []; const yellow = [];
  for (const t of reds(lines)) (NOT_READ.some((re) => re.test(t)) ? notRead : alsoRed).push(clean(t));
  for (const l of lines) if (l?.level === 'yellow') yellow.push(clean(l.text));
  return { notRead, alsoRed, yellow, red: notRead.length + alsoRed.length };
}

/** The same groups with lines of the same wording after "<where>: " joined into one line that names every place, in
 *  order; nothing is lost. "a.cjs: x" and "b.cjs: x" -> "2 files (a.cjs, b.cjs): x". For a card that would be too large. */
export function joined(g) {
  const together = (lines) => {
    const out = []; const by = new Map();
    for (const t of lines) {
      const i = t.indexOf(': '); if (i < 1) { out.push({ one: t }); continue; }
      const words = t.slice(i + 2); const x = by.get(words);
      if (x) x.where.push(t.slice(0, i)); else { const n = { words, where: [t.slice(0, i)] }; by.set(words, n); out.push(n); }
    }
    return out.map((x) => (x.one != null ? x.one : x.where.length === 1 ? `${x.where[0]}: ${x.words}`
      : `${x.where.length} ${x.where.some((w) => / line \d+$/.test(w)) ? 'places' : 'files'} (${x.where.join(', ')}): ${x.words}`));
  };
  return { ...g, notRead: together(g.notRead), alsoRed: together(g.alsoRed) };
}

/** The findings as one text for the Admin's card (the grant binds exactly this), or null when there is none. */
export function cardText(g) {
  if (!g.red) return null;
  return [g.notRead.length ? [NOT_READ_HEAD, ...g.notRead.map((t) => '- ' + t)] : [], g.alsoRed.length ? [ALSO_HEAD, ...g.alsoRed.map((t) => '- ' + t)] : []].flat().join('\n');
}
