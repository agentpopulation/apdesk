// Clock: the time very large, as if cut from glass, with the five accents caught inside; under it the city (only when
// Settings carry one) and the date; under that one line of status words. The brand tile sits top left.
import { mark } from '../icons.js';
import { restDrift } from './common.js';

const NS = 'http://www.w3.org/2000/svg';
const W = 1500, BASE = 330;   // the digits' box in its own units (1 unit = 1 px at 1920x1080), and their baseline
// the glass digits are seven copies of one text: shadow, accent tint, ink (light), body, lower rim, top light, rim
const LAYERS = ['shadow', 'tint', 'ink', 'body', 'lower', 'bevel', 'rimline'];
const DEFS = `<defs>
  <linearGradient id="rs-body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="g0"/><stop offset=".5" class="g1"/><stop offset="1" class="g2"/></linearGradient>
  <linearGradient id="rs-tint" x1="0" y1="0" x2="1" y2="0.4"><stop offset="0" class="f-live"/><stop offset=".3" class="f-mark"/><stop offset=".62" class="f-machine"/><stop offset="1" class="f-signal"/></linearGradient>
  <linearGradient id="rs-under" x1="0" y1="0" x2="0" y2="1"><stop offset=".45" class="u0"/><stop offset="1" class="u1"/></linearGradient>
  <filter id="rs-soft" x="-20%" y="-20%" width="140%" height="160%"><feGaussianBlur stdDeviation="22"/></filter>
  <filter id="rs-bev" x="-5%" y="-10%" width="110%" height="120%">
    <feGaussianBlur in="SourceAlpha" stdDeviation="9" result="b"/>
    <feSpecularLighting in="b" surfaceScale="5" specularConstant="1" specularExponent="18" result="s"><feDistantLight azimuth="235" elevation="50"/></feSpecularLighting>
    <feGaussianBlur in="s" stdDeviation="2.5" result="s2"/><feComposite in="s2" in2="SourceAlpha" operator="in"/>
  </filter>
  <linearGradient id="rs-rim" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" class="r0"/><stop offset=".4" class="r1"/><stop offset=".75" class="r2"/><stop offset="1" class="r3"/></linearGradient>
</defs>`;

export function clockDesign({ h, el, statusEl, still }) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'rs-digits'); svg.setAttribute('viewBox', `0 0 ${W} 360`); svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = DEFS + LAYERS.map((c) => `<text class="t ${c}" x="${W / 2}" y="${c === 'shadow' ? BASE + 30 : BASE}" text-anchor="middle"></text>`).join('') + `<text class="period" y="${BASE}"></text>`;
  const texts = [...svg.querySelectorAll('text.t')], period = svg.querySelector('text.period'), rim = svg.querySelector('text.rimline');
  const city = h('span', { class: 'city' }), dot = h('span', { class: 'dot', 'aria-hidden': 'true' }), date = h('span', { class: 'date' });
  const place = h('div', { class: 'rs-place' }, city, dot, date);
  const status = statusEl(['working', 'waiting', 'done'], 'rs-glass');
  const clock = h('div', { class: 'rs-time', role: 'timer', 'aria-live': 'off' }, svg, place);
  const col = h('div', { class: 'rs-col' }, clock, status);
  const tile = mark(); tile.classList.add('rs-brand');
  const drift = restDrift(clock);
  return {
    parts: [tile, col],
    time({ main, period: p, date: d, city: c }) {
      for (const t of texts) t.textContent = main;
      period.textContent = p;
      // the clock is centred on the digits alone; am/pm hangs after them, on their baseline
      try { const b = rim.getBBox(); period.setAttribute('x', String(b.x + b.width + 18)); } catch { period.setAttribute('x', String(W / 2 + 560)); }
      city.textContent = c; city.hidden = dot.hidden = !c;
      date.textContent = d;
      clock.setAttribute('aria-label', [main, p, c, d].filter(Boolean).join(' '));
    },
    // the minute changes with a short fade (none with reduced motion)
    swap(paint, quiet) { if (quiet) return paint(); clock.classList.add('swap'); setTimeout(() => { paint(); clock.classList.remove('swap'); }, 900); },
    set({ counts }) { status.paint(counts || {}); },
    tick(t) { if (!still) drift(t); },
  };
}
