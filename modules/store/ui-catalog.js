// Every module that ships with the desk, by number, with its name: used by the Module Store to show a built-in module
// whose folder is not in this build. A test checks it against modules/shipped.json (the one list of built-in
// modules), so a new built-in module cannot be left out. Custom modules are not in it: they come from GET /api/modules.
export const CATALOG = [
  [1, 'chat', 'Chat', 'core'], [2, 'models', 'Models', 'core'], [3, 'search', 'Search', 'core'],
  [4, 'research', 'Research', 'core'], [5, 'browser', 'Browser', 'core'], [6, 'files', 'Files', 'core'],
  [7, 'office', 'Office', 'core'], [8, 'agents', 'Agents', 'core'], [9, 'memory', 'Memory', 'core'],
  [10, 'council', 'Council', 'core'], [11, 'tasks', 'Tasks', 'core'], [12, 'flows', 'Schedules', 'core'],
  [13, 'sales', 'Sales', 'core'], [14, 'safety', 'Safety', 'core'], [15, 'backup', 'Backup', 'core'], [16, 'store', 'Module Store', 'core'],
  [17, 'mail', 'Mail', 'switch-on'], [18, 'calendar', 'Calendar', 'switch-on'], [19, 'social', 'Social', 'switch-on'],
  [20, 'channels', 'Channels', 'switch-on'], [21, 'voice', 'Voice', 'switch-on'], [22, 'vault', 'Vault', 'switch-on'],
  [23, 'accounts', 'Lock', 'switch-on'], [24, 'payments', 'Payments', 'switch-on'], [25, 'code', 'Code', 'switch-on'],
  [26, 'connect', 'Outside tools', 'switch-on'], [27, 'network', 'Network', 'switch-on'], [28, 'life', 'Everyday', 'switch-on'],
  [29, 'studio', 'Studio', 'switch-on'], [30, 'looks', 'Looks', 'parked'],
  [31, 'bench', 'While away', 'switch-on'], [32, 'finder', 'Wide search', 'switch-on'], [34, 'apis', 'Public data', 'switch-on'],
  [35, 'tables', 'Table watch', 'switch-on'], [36, 'start', 'Add more', 'switch-on'], [38, 'doctor', 'Check-up', 'switch-on'],
  [39, 'playbooks', 'Playbooks', 'switch-on'], [40, 'scorecard', 'Scorecard', 'switch-on'], [41, 'meetings', 'Meeting notes', 'switch-on'], [42, 'company', 'Your company', 'switch-on'],
  [43, 'study', 'Study', 'switch-on'], [44, 'desktop', 'Desktop', 'switch-on'],
].map(([number, id, name, kind]) => ({ number, id, name, kind }));

export const GROUPS = [
  ['core', 'On from the first run', 'Part of the desk. They start with it and stay on.'],
  ['switch-on', 'Switch on when you want them', 'Switch one on and its places, settings and tools appear at once. Switch it off and they go; what it saved stays.'],
];
/** A card is drawn for a custom module always, and for a built-in one in this build that a group holds and that does more than stand in. */
export const listed = (m) => !!m.custom || (!!m.installed && GROUPS.some(([k]) => k === (m.kind || 'switch-on')) && m.status !== 'stub');
/** The group a card is drawn in: a custom module is always one a person switches on, whatever its manifest says. */
export const groupOf = (m) => m.custom ? 'switch-on' : m.kind || 'switch-on';

/** The Store's filter: All, Built in, Custom. A module is custom only when the desk says so (not in shipped.json). */
export const FILTERS = [['all', 'All'], ['built-in', 'Built in'], ['custom', 'Custom']];
export const passes = (m, filter) => filter === 'custom' ? m.custom === true : filter === 'built-in' ? m.custom !== true : true;

/** Merge what the desk reports (GET /api/modules) with the catalog: every catalog number appears once. */
/** findings.js clean() for the page: hidden, control and direction characters become a visible <U+XXXX> mark. */
const mark = (t) => String(t ?? '').replace(/[\u0000-\u001F\u007F-\u009F\p{Cf}\u034F\u115F\u1160\u3164\uFFA0\u2028\u2029]/gu, (c) => `<U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}>`);
export function merge(live) {
  const byId = new Map(live.map(m => [m.id, m]));
  const out = CATALOG.map(c => { const m = byId.get(c.id); byId.delete(c.id); return m ? { ...m, kind: m.kind || c.kind, installed: true } : { ...c, installed: false, on: false, menu: [], settings: [], agentTabs: [], tools: [], requires: [], attribution: [] }; });
  // a custom module, or a test fixture; an added module's name is its maker's: hidden and direction characters are marked
  for (const m of byId.values()) out.push({ ...m, ...(m.custom ? { name: mark(m.name), description: m.description == null ? m.description : mark(m.description) } : {}), installed: true });
  return out.sort((a, b) => (a.number ?? 999) - (b.number ?? 999));
}
