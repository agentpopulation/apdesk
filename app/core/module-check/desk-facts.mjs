// What AP Desk 0.3.6 already uses, read from modules/shipped.json, its modules/*/module.json and app/ui/shell.js.
// The checks refuse an added module that takes one of these ids or official menu places. The numbers only order the lists:
// a module whose number is taken is still added, with a free one.
export const DESK_VERSION = '0.3.6';
export const OFFICIAL_PLACES = ['chat', 'research', 'tasks', 'sales', 'files', 'agents', 'models', 'settings'];
export const DESK_MODULES = ['accounts', 'agents', 'apis', 'backup', 'bench', 'browser', 'calendar', 'channels', 'chat', 'code', 'company', 'connect', 'council', 'desktop', 'doctor', 'files', 'finder', 'flows', 'life', 'looks', 'mail', 'meetings', 'memory', 'models', 'network', 'office', 'payments', 'playbooks', 'research', 'safety', 'sales', 'scorecard', 'search', 'social', 'start', 'store', 'studio', 'study', 'tables', 'tasks', 'vault', 'voice'];
export const DESK_NUMBERS = [...Array.from({ length: 32 }, (_, i) => i + 1), 34, 35, 36, 38, 39, 40, 41, 42, 43, 44];
/** The desk keeps an owner's own skill to these sizes (modules/agents/server.js, addSkill). */
export const SKILL_LIMITS = { title: 80, body: 4000, description: 160 };
/** Quiet the one warning Node prints when node:sqlite loads, so reports stay readable. Other warnings still print. */
export function quietSqliteWarning() {
  process.removeAllListeners('warning');
  process.on('warning', (w) => { if (w.name !== 'ExperimentalWarning') console.warn(w.name + ': ' + w.message); });
}
