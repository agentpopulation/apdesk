// Team at rest: one glass orb for each starting agent the desk has, with its role icon and no names, on an ellipse round a
// glass disc that carries the brand mark as line glyphs. A working orb glows green, one that waits for the owner orange,
// an idle one is clear glass. The team swings 30 degrees and back over 120 s. The time sits large in the bottom left,
// the status words in the bottom right.
const ROLE_ICON = { coordinator: 'route', scout: 'research', closer: 'sales', operator: 'window', coder: 'code' };
const ORBIT = { cx: 960, cy: 470, rx: 500, ry: 235, swing: 15 * Math.PI / 180, loop: 120000 };
const GLYPH = '<svg class="glyph" viewBox="0 0 64 64" aria-hidden="true"><g transform="translate(-0.5 2)"><circle cx="18" cy="24" r="10.5"/><rect x="35.5" y="13.5" width="21" height="21" rx="6"/><circle class="dotf" cx="32" cy="45" r="4.2"/></g></svg>';
const RING = '<svg class="orbit" viewBox="0 0 1920 1080" aria-hidden="true"><ellipse class="o1" cx="960" cy="470" rx="500" ry="235"/><ellipse class="o2" cx="960" cy="470" rx="270" ry="127"/></svg>';

export function teamDesign({ h, icon, statusEl, still }) {
  const core = h('div', { class: 'core', 'aria-hidden': 'true', html: '<div class="pool"></div><div class="disc rs-glass"></div>' + GLYPH });
  const team = h('div', { class: 'team' });
  const stage = h('div', { class: 'rs-stage', html: RING }, core, team);
  const hm = h('div', { class: 'hm' }), where = h('div', { class: 'where' });
  const time = h('div', { class: 'rs-corner', role: 'timer', 'aria-live': 'off' }, hm, where);
  const status = statusEl(['working', 'waiting'], 'rs-glass rs-right');
  let faces = [], said = '';
  const place = (t) => {
    const phi = still ? 0 : -ORBIT.swing * Math.cos((2 * Math.PI * t) / ORBIT.loop);
    for (const f of faces) {
      const a = f.base + phi, depth = Math.sin(a), k = 1 + 0.14 * depth;
      const x = ORBIT.cx + ORBIT.rx * Math.cos(a), y = ORBIT.cy + ORBIT.ry * depth;
      f.el.style.transform = `translate(${(x - 170).toFixed(2)}px,${(y - 170).toFixed(2)}px) scale(${k.toFixed(4)})`;
    }
  };
  let lastT = 35000;
  return {
    parts: [stage, time, status],
    time({ main, period, date, city }) {
      hm.replaceChildren(main, period ? h('small', null, period) : '');
      where.replaceChildren(...(city ? [h('span', null, city), ' · '] : []), date);
      time.setAttribute('aria-label', [main, period, city, date].filter(Boolean).join(' '));
    },
    set({ counts, team: list = [] }) {
      status.paint(counts || {});
      const key = list.map((a) => a.id + a.state).join();
      if (key === said) return;
      said = key;
      const n = list.length;
      faces = list.map((a, i) => {
        const base = (i / n) * Math.PI * 2 + Math.PI / 2;   // the first agent at the front
        const el = h('div', { class: 'face ' + a.state, style: { zIndex: String(Math.round(10 + Math.sin(base) * 5)) } },
          h('div', { class: 'halo' }), h('div', { class: 'orb', role: 'img', 'aria-label': `${a.role}, ${a.state === 'waiting' ? 'waiting for you' : a.state}` }, icon(ROLE_ICON[a.id] || 'users')));
        return { el, base };
      });
      team.replaceChildren(...faces.map((f) => f.el));
      place(lastT);
    },
    tick(t) { lastT = t; place(t); },
  };
}
