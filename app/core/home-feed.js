// One feed for Home: approvals first, then drafts, then findings and questions that wait for the owner.
// Modules give their items through waiting() (contracts/MODULES.md, "What waits for the owner"). The feed gives no right:
// every action is the module's own route, with its own checks and its own approval.
export const FEED_MODULES = ['mail', 'sales', 'social', 'channels', 'company', 'memory'];
const ORDER = { approval: 0, draft: 1, finding: 2, question: 3 };
const MAX = 20;
const text = (v, n) => String(v ?? '').slice(0, n);

function action(a) {
  const call = a?.call && typeof a.call === 'object' ? { method: text(a.call.method || 'POST', 8).toUpperCase(), path: text(a.call.path, 300) } : null;
  if (!call || !call.path.startsWith('/api/m/')) return null;   // a module's own route, never a core one
  return { label: text(a.label, 40), icon: text(a.icon, 24), call, needsShow: a.needsShow !== false };   // shown first unless the module says the action sends nothing
}

function item(module, w) {
  if (!w || !(w.kind in ORDER) || w.kind === 'approval' || w.id == null) return null;
  return { kind: w.kind, module, id: String(w.id), title: text(w.title, 200), place: text(w.place, 200), at: Number(w.at) || 0, actions: (Array.isArray(w.actions) ? w.actions : []).map(action).filter(Boolean).slice(0, 4) };
}

/** homeFeed({ approvals, api }) -> at most 20 rows { kind, module, id, title, place, at, actions }. A module that is off or fails gives nothing. */
export async function homeFeed({ approvals = [], api = () => null, modules = FEED_MODULES } = {}) {
  const rows = approvals.map(a => ({ kind: 'approval', module: null, id: String(a.id), title: text(a.title, 200), place: '', at: Number(a.created) || Date.parse(a.created) || 0, actions: [] }));   // the core stores created as an ISO string
  for (const id of modules) {
    let list = [];
    try { list = await api(id)?.waiting?.() || []; } catch { list = []; }
    for (const w of Array.isArray(list) ? list.slice(0, MAX) : []) { const r = item(id, w); if (r) rows.push(r); }
  }
  return rows.sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || b.at - a.at).slice(0, MAX);
}
