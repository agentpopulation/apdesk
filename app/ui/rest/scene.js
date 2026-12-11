// The three rest screens drawn by the desk's own code: Clock, Team at rest and Glass mark. Nothing is downloaded, no
// graphics card is needed and nothing reaches the network. Each design gives its parts; this file holds what they share:
// the colour field, the scale to the window, the minute clock, the status words and the pace.
import { restPace, restFps, restTime, restStatus, stillAsked } from './common.js';
import { restField } from './field.js';
import { clockDesign } from './clock.js';
import { teamDesign } from './team.js';
import { markDesign } from './mark.js';

const DESIGNS = { clock: clockDesign, team: teamDesign, mark: markDesign };

/** restScene(kind, ui) -> { el, start(), set({ counts, team }), stop() }. el is put in the rest screen by rest.js. */
export function restScene(kind, ui) {
  const { h, icon } = ui;
  const view = h('canvas', { class: 'rs-field', 'aria-hidden': 'true' });
  const el = h('div', { class: 'rs rs-' + kind, 'data-rest': kind }, view);
  const still = stillAsked();
  if (still) el.classList.add('still');
  // the status line: icon, number and words for each count above zero; with nothing to count it is not shown
  const statusEl = (kinds, cls = '') => {
    const box = h('div', { class: 'rs-status ' + cls, role: 'status', hidden: true });
    let last = null;
    box.paint = (counts) => {
      const items = restStatus(counts, kinds);
      // the same counts as last time: nothing is rebuilt, so a screen reader does not read the line again every check
      const key = items.map((s) => s.k + s.n).join();
      if (key === last) return;
      last = key;
      box.hidden = !items.length;
      box.replaceChildren(...items.map((s) => h('span', { class: 'st ' + s.tone }, icon(s.icon), h('b', null, String(s.n)), h('span', null, s.text.slice(String(s.n).length + 1)))));
    };
    return box;
  };
  const d = DESIGNS[kind]({ h, icon, el, statusEl, still });
  el.append(...d.parts);

  // the stage: the design's drawing, made for 1920x1080, scaled to fit the window; the words size themselves (rest.css)
  const fit = () => el.style.setProperty('--k', String(Math.min(innerWidth / 1920, innerHeight / 1080)));
  fit(); addEventListener('resize', fit);

  let field = null, unpace = null, minute = 0;
  const paintTime = () => d.time(restTime(ui.state?.settings || {}));
  const nextMinute = () => { minute = setTimeout(() => { d.swap ? d.swap(paintTime, still) : paintTime(); nextMinute(); }, 60000 - (Date.now() % 60000) + 40); };
  return {
    el,
    start() {
      fit(); paintTime(); nextMinute();
      field = restField(el, view);
      d.lenses?.(field);
      unpace = restPace(el, restFps(), (t) => { field.draw(t); d.tick?.(t); });
      document.fonts?.ready?.then(() => { if (el.isConnected) paintTime(); });   // am/pm is placed after the digits once the font is in
    },
    set(v) { d.set(v || {}); },
    stop() { clearTimeout(minute); removeEventListener('resize', fit); unpace?.(); field?.stop(); d.stop?.(); },
  };
}
