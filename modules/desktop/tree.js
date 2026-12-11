// The window's accessibility tree as the model sees it: visible, enabled controls with a name or a field to fill, one
// numbered line each, under about 6000 characters. The model sees numbers only; refs stay on the server.
// A node from the helper: { ref, role, name, value?, enabled?, offscreen?, password?, children? } (macOS may say title for
// name and secure for password; hidden for offscreen).
export const MAX_CHARS = 6000;
const MORE = '(more controls are not shown)';
const FIELD = /edit|text|combo|document|AXTextField|AXTextArea|AXComboBox/i;

const one = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const q = (s) => `"${s.replace(/"/g, "'")}"`;

/** @returns {{ text: string, refs: Map<number, { ref: any, role: string, name: string, password: boolean }> }} */
export function numbered(tree) {
  const refs = new Map();
  if (!tree || typeof tree !== 'object') return { text: '', refs };
  const roots = Array.isArray(tree) ? tree : [tree];
  const lines = []; let size = 0; let full = false;
  const head = Array.isArray(tree) ? '' : `${one(tree.role, 40) || 'Window'} ${q(one(tree.name ?? tree.title, 160))}`;
  if (head) { lines.push(head); size = head.length + 1; }
  const walk = (node, top) => {
    if (full || !node || typeof node !== 'object') return;
    if (node.offscreen || node.hidden || node.enabled === false) return;
    if (!top) {
      const role = one(node.role, 40) || 'Control';
      const name = one(node.name ?? node.title, 120);
      const password = !!(node.password || node.isPassword || node.secure);
      if (name || node.value != null && node.value !== '' || FIELD.test(role)) {
        const n = refs.size + 1;
        const value = password ? ' (password)' : node.value != null && node.value !== '' ? ` = ${q(one(node.value, 80))}` : '';
        const line = `[${n}] ${role} ${q(name)}${value}`;
        if (size + line.length + 1 + MORE.length > MAX_CHARS) { full = true; return; }
        lines.push(line); size += line.length + 1;
        refs.set(n, { ref: node.ref, role, name, password });
      }
    }
    for (const c of Array.isArray(node.children) ? node.children : []) walk(c, false);
  };
  for (const r of roots) walk(r, !Array.isArray(tree));
  if (full) lines.push(MORE);
  return { text: lines.join('\n'), refs };
}
