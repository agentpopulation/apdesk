// A provider's plan (providers.json "plans", as the server sends them) drawn as signs: one privacy mark and the stated
// limit. The privacy words are the ones the Downloads cards carry (ui-downloads.js privacyOf); the two say a plan the
// same way. Only what the plan states: a plan with no statement is "No statement · treat as kept", never a softer word.

/** One privacy mark from the plan's keeps and trains. */
export function privacyOf(ui, plan, planId) {
  if (!plan) return ui.mark('leaves', 'No statement · treat as kept');
  const { keeps, trains, logsDays } = plan;
  if (trains === 'yes') return ui.mark('leaves', planId === 'free' ? 'Trains on free use' : 'Trains on what you send');
  if (keeps === 'yes' || keeps === 'may') {
    const text = logsDays ? `Logs up to ${logsDays} days` : keeps === 'yes' ? 'Keeps prompts · No customer data' : 'May keep prompts · No customer data';
    const el = ui.mark('leaves', text); if (el && trains == null) el.title = `${text} · training not stated`; return el;
  }
  if (trains === 'may') return ui.mark('leaves', 'May train on prompts');
  if (keeps === 'no' && trains === 'no') return ui.mark('safe', 'Not kept, not trained on');
  return ui.mark('leaves', 'No statement · treat as kept');
}

/** The plan's limits in words, and the one number drawn on a face. A plan that states its limits only for some of its
 *  models ("limitsCover") has no limit for the provider as a whole: nothing is drawn. */
export function limitOf(ui, plan) {
  if (!plan || plan.limitsCover) return null;
  const n = (v) => Number(v).toLocaleString(ui.state?.settings?.locale || undefined);
  const said = [plan.perMin != null ? `${n(plan.perMin)} requests a minute` : null, plan.perDay != null ? `${n(plan.perDay)} a day` : null,
    plan.perDayAfter ? `${n(plan.perDayAfter.n)} a day after ${plan.perDayAfter.when}` : null, plan.perMonth != null ? `${n(plan.perMonth)} a month` : null].filter(Boolean).join(', ');
  const face = plan.perDay != null ? [n(plan.perDay), 'asks/day'] : plan.perMonth != null ? [n(plan.perMonth), 'asks/month'] : plan.perMin != null ? [n(plan.perMin), 'asks/min'] : null;
  return face ? { el: ui.num(face[0], { unit: face[1], label: `Stated limit: ${said}${plan.read ? ', read ' + ui.fmt.day(plan.read, { long: true }) : ''}` }), said } : null;
}

/** The plan a provider row draws: its free plan for a free-with-sign-up provider, else its paid plan. */
export const planOf = (plans, p) => { const pl = plans?.[p.id]; if (!pl) return [null, null]; const id = p.tier === 'free-signup' && pl.free ? 'free' : pl.paid ? 'paid' : Object.keys(pl)[0]; return [pl[id] || null, id]; };
