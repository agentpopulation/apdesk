// Write by hand: which characters the PenGPT model can write. Used by the Studio page (before it starts the model) and by
// the server (modules/studio/hand-svg.js, /hand/draw and /hand/save), so both hold the same rule. No imports: served to the page.
/** What the model can write, said under the note. Its program turns each byte into a token; outside printable ASCII it
 *  draws Latin-looking scrawl (seen with non-Latin scripts and emoji), so those notes are refused, not drawn. */
export const HAND_LETTERS = 'It writes English letters, numbers and common punctuation.';
/** The characters of a note the model cannot write, each once, in order. Spaces, tabs and line breaks only part words. */
export function handCannot(text) {
  return [...new Set([...String(text ?? '')].filter((c) => !/^[\x20-\x7e]$/.test(c) && !/^\s$/.test(c)))];
}
/** The plain line for a note it cannot write, or null. */
export function handCannotLine(text) {
  const all = handCannot(text), shown = all.filter((c) => !/^\p{M}$/u.test(c));   // vowel signs alone read as noise
  const bad = shown.length ? shown : all;
  return bad.length ? `This model writes English letters only, so it cannot write: ${bad.slice(0, 12).join(', ')}${bad.length > 12 ? ' and more' : ''}.` : null;
}
