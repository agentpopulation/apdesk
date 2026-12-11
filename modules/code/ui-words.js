// Run words, shared by the desk (apps.js) and the Code page (ui.js), so what the page shows is what the desk saves.
/** The owner's run words as typed: split on spaces; a quote at the start of a word keeps it whole until the same quote. */
export function splitWords(line) {
  const out = []; let cur = ''; let q = null; let any = false;
  for (const ch of String(line || '')) {
    if (q) { if (ch === q) q = null; else cur += ch; continue; }
    if ((ch === '"' || ch === "'") && !cur && !any) { q = ch; any = true; continue; }
    if (/\s/.test(ch)) { if (cur || any) out.push(cur); cur = ''; any = false; continue; }
    cur += ch;
  }
  if (cur || any) out.push(cur);
  return out;
}
/** One word as the owner would type it again: quoted when it holds a space or a quote, or is empty. */
export const quoteWord = (w) => (/[\s"']/.test(w) || w === '' ? (w.includes('"') ? `'${w}'` : `"${w}"`) : w);
