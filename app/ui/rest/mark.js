// Glass mark: the brand mark drawn large. Its circle and rounded square are two rings of thick glass and the sky dot a clear
// glass bead; each is a small canvas that shows the colour field mirrored and gathered from a wider patch, so the colour
// flows through the glass the opposite way to the field. One line at the bottom: the time, the city (only when Settings
// carry one) and the status words. Colours are read from the tokens.
import { restDrift, tokenReader, tone } from './common.js';
import { restLens } from './field.js';

const LIGHT = `<svg class="light-svg" viewBox="440 90 1040 780" aria-hidden="true"><defs>
  <linearGradient id="rs-hl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="w95"/><stop offset=".35" class="w20"/><stop offset=".7" class="w05"/><stop offset="1" class="w50"/></linearGradient>
  <linearGradient id="rs-hl2" x1="1" y1="1" x2="0" y2="0"><stop offset="0" class="w75"/><stop offset=".35" class="w10"/><stop offset="1" class="w30"/></linearGradient></defs>
  <circle class="outline" cx="736" cy="352" r="208.5"/><rect class="outline" x="975.5" y="143.5" width="417" height="417" rx="136.5"/>
  <circle class="edge" cx="736" cy="352" r="207" stroke="url(#rs-hl)"/><circle class="edge" cx="736" cy="352" r="129" stroke="url(#rs-hl2)"/>
  <rect class="edge" x="977" y="145" width="414" height="414" rx="135" stroke="url(#rs-hl)"/><rect class="edge" x="1055" y="223" width="258" height="258" rx="57" stroke="url(#rs-hl2)"/>
  <circle class="beadrim" cx="960" cy="712" r="59"/><circle class="edge" cx="960" cy="712" r="58" stroke="url(#rs-hl)"/></svg>`;
const BOX = [440, 90], PAD = 60;   // the mark's box in the 1920x1080 design, and the room its shadows take around it

const dark = () => document.documentElement.dataset.theme !== 'light';

export function markDesign({ h, el, statusEl }) {
  const c = (cls) => h('canvas', { class: 'lens ' + cls });
  const ring = c('c-ring'), square = c('s-ring'), bead = c('bead');
  const shade = h('canvas', { class: 'shade' });
  const box = h('div', { class: 'mark-big', 'aria-hidden': 'true' }, shade, ring, square, h('div', { class: 'beadglow' }), bead);
  box.insertAdjacentHTML('beforeend', LIGHT);
  const stage = h('div', { class: 'rs-stage' }, box);
  const hm = h('span', { class: 'hm' }), city = h('span', { class: 'city' }), bar = h('span', { class: 'rs-bar', 'aria-hidden': 'true' });
  const status = statusEl(['working', 'waiting']);
  const foot = h('div', { class: 'rs-foot' }, hm, city, bar, status);
  const drift = restDrift(box);
  const rgb = tokenReader(document);
  let tok = null;
  const read = () => { const cs = getComputedStyle(el), v = (n) => rgb(cs.getPropertyValue(n).trim()); tok = { white: v('--on-brand'), fg: v('--fg'), faint: v('--faint'), deep: v('--logo-tile') }; };

  // the glass: a wash, one broad top light at the same angle on every shape, and a darker lower inside edge
  function glaze(ctx, w, h) {
    const d = dark();
    let g = ctx.createLinearGradient(0, 0, w * 0.36, h);
    g.addColorStop(0, d ? tone(tok.fg, 0.24) : tone(tok.white, 0.5)); g.addColorStop(0.5, d ? tone(tok.faint, 0.04) : tone(tok.white, 0.1)); g.addColorStop(1, d ? tone(tok.faint, 0.14) : tone(tok.white, 0.26));
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    g = ctx.createLinearGradient(0, 0, w * 0.5, h * 0.5);
    g.addColorStop(0, tone(tok.white, d ? 0.3 : 0.55)); g.addColorStop(0.55, tone(tok.white, 0));
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    g = ctx.createLinearGradient(w, h, w * 0.55, h * 0.55);
    g.addColorStop(0, d ? tone(tok.deep, 0.22) : tone(tok.fg, 0.1)); g.addColorStop(1, tone(tok.deep, 0));
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  }
  // the soft shadows under the glass: drawn once into a still canvas of their own (redrawn only when the theme changes),
  // so no blur is ever worked out again on screen
  const S = 0.5;
  function drawShade() {
    const d = dark(), ctx = shade.getContext('2d');
    shade.width = Math.round((1040 + PAD * 2) * S); shade.height = Math.round((780 + PAD * 2) * S);
    const at = (x, y) => [(x - BOX[0] + PAD) * S, (y - BOX[1] + PAD) * S];
    const ring = (blur, dy, alpha, w) => {
      ctx.filter = `blur(${blur * S}px)`; ctx.strokeStyle = d ? tone(tok.deep, Math.min(1, alpha * 2.4)) : tone(tok.fg, alpha); ctx.lineWidth = w * S;
      ctx.beginPath(); ctx.arc(...at(736, 352 + dy), 168 * S, 0, 7); ctx.stroke();
      ctx.beginPath(); ctx.roundRect(...at(1016, 184 + dy), 336 * S, 336 * S, 96 * S); ctx.stroke();
    };
    ring(26, 34, 0.16, 80);
    if (!d) ring(7, 10, 0.12, 70);
    ctx.filter = `blur(${18 * S}px)`; ctx.fillStyle = d ? tone(tok.deep, 0.4) : tone(tok.fg, 0.14);
    ctx.beginPath(); ctx.arc(...at(960, 734), 52 * S, 0, 7); ctx.fill();
  }
  const watch = new MutationObserver(() => { read(); drawShade(); });
  return {
    parts: [stage, foot],
    lenses(field) {
      read(); drawShade();
      watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
      // the circle gathers from lower right, the square from a little below itself: both carry about the same colour.
      // Each patch (centre + off, radius = half the box / -k) stays inside the 1920x1080 field.
      restLens(field, ring, { box: [528, 144, 416, 416], centre: [736, 352], off: [380, 240],
        shape: (x, s) => { x.arc(208 * s, 208 * s, 208 * s, 0, 7); x.moveTo(336 * s, 208 * s); x.arc(208 * s, 208 * s, 128 * s, 0, 7); },
        glaze: (x, s) => glaze(x, 416 * s, 416 * s) });
      restLens(field, square, { box: [976, 144, 416, 416], centre: [1184, 352], off: [0, 130],
        shape: (x, s) => { x.roundRect(0, 0, 416 * s, 416 * s, 136 * s); x.roundRect(80 * s, 80 * s, 256 * s, 256 * s, 56 * s); },
        glaze: (x, s) => glaze(x, 416 * s, 416 * s) });
      restLens(field, bead, { box: [900, 652, 120, 120], centre: [960, 712], k: -0.3, res: 1, off: [120, 140],
        shape: (x, s) => x.arc(60 * s, 60 * s, 59 * s, 0, 7),
        glaze: (x, s) => glaze(x, 120 * s, 120 * s) });
    },
    time({ main, period, city: c }) {
      hm.replaceChildren(main, period ? h('small', null, period) : '');
      city.textContent = c; city.hidden = !c;
      foot.setAttribute('aria-label', [main, period, c].filter(Boolean).join(' '));
    },
    set({ counts }) { status.paint(counts || {}); bar.hidden = status.hidden; },
    tick(t) { drift(t); },
    stop() { watch.disconnect(); },
  };
}
