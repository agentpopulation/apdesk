// The most one media item can cost, by kind, from the list in prices.json: what a made item whose cost is not known
// counts toward the day and month limits. Only the limit reads it; it is never written as the item's cost.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PRICES = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'prices.json'), 'utf8')).prices;
/** The kinds the media door writes as a call's purpose. */
export const MEDIA_PURPOSES = Object.freeze(['picture', 'edit', 'video', 'speech', 'music', 'listen']);
// one item at its largest: a clip of the door's default length, and the longest text the door sends (5000 characters)
const UNITS = { picture: 1, clip: 1, second: 8, '1000 characters': 5 };
const itemOf = (p) => p.each * (UNITS[p.per] ?? 1);

/** The highest list price of one item of this kind, converted to the owner's currency, in minor units rounded up. A kind with no price on the list (listen) counts at the highest item on the whole list.
 *  rates: { USD: 1, EUR: ... } as in providers.json. -> number, or null when the kind is not a media kind. */
export function mediaCeiling(kind, currency, rates) {
  if (!MEDIA_PURPOSES.includes(kind)) return null;
  const priced = PRICES.filter(p => p.each > 0);
  const rows = priced.filter(p => p.kind === kind);
  const best = (rows.length ? rows : priced).reduce((a, p) => {
    const v = itemOf(p) / (rates?.[p.currency || 'USD'] || 1);   // in USD
    return v > a ? v : a;
  }, 0);
  return Math.ceil(best * (rates?.[currency] || 1) * 100);
}
