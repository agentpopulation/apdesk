// The Radar on the desk side: the same lanes the Radar tab draws (ui-radar.js radarLanes, pure), built by code from the
// CRM and the nudge reasons (nudges.js), no model. For Home and other modules: radar(crm, { kv }); GET /crm/radar, owner only.
import { radarLanes } from './ui-radar.js';
import { allFacts, REASONS } from './nudges.js';

/** { lanes: [{ kind, label, icon, items }], reasons } for today in the owner's zone. */
export function radar(crm, { kv, clock } = {}) {
  return { lanes: radarLanes({ companies: crm.companies(), facts: allFacts(crm, { kv, clock }), order: REASONS.map((r) => r.code) }), reasons: REASONS };
}

/** GET /crm/radar (owner only). server.js calls radarRoute(ctx, crm) once. */
export function radarRoute(ctx, crm) {
  ctx.route('GET', '/crm/radar', (req, res, { owner }) => (owner ? ctx.json(res, radar(crm, { kv: ctx.kv })) : ctx.json(res, { error: 'Only the owner at this desk can do that.' }, 403)));
}
