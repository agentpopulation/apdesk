// Where a provider's plan (providers.json "plans") is offered. For showing only: the model door, its router and its key
// pool never read this to decide which model answers or which provider is called.

/** What "EEA" stands for in a plan's notOfferedIn: one fixed list. */
export const EEA = Object.freeze(['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO']);
export const EEA_SOURCE = 'The 27 EU member states plus Iceland, Liechtenstein and Norway (the EEA Agreement).';

/** Whether a country (a two-letter code from settings) is in a list of region codes, with "EEA" opened out. No country: no. */
export function inRegions(list, country) {
  const c = String(country || '').toUpperCase(); if (!c) return false;
  return (list || []).some(r => r === c || (r === 'EEA' && EEA.includes(c)));
}

/** Whether a plan is offered in the owner's country. A plan that is not there is not offered; a country not set withholds nothing. */
export const planOffered = (plan, country) => !!plan && !inRegions(plan.notOfferedIn, country);

const LIMITS = ['perMin', 'perDay', 'perDayAfter', 'perMonth'];
/** A plan's stated limits for one model, or null. A plan with "limitsCover" states them only for the models it names (a
 *  publisher prefix such as "openai/" is not part of the name); any other model of that provider gets none from the plan. */
export function planLimits(plan, model) {
  if (!plan) return null;
  const name = String(model || '').split('/').pop().toLowerCase();
  if (plan.limitsCover && !plan.limitsCover.some(m => m.toLowerCase() === name)) return null;
  const out = {}; for (const k of LIMITS) if (plan[k] != null) out[k] = plan[k];
  return Object.keys(out).length ? out : null;
}
