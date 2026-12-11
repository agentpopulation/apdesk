// The colour field: the site's five accents as soft blobs, drawn into one small canvas (320x180) that CSS stretches over
// the window. Soft colour loses nothing at that size, and each picture costs a few thousand pixels of work instead of
// five full-screen layers. A lens (a glass shape) bends the same field by drawing a mirrored, shrunk copy of a second
// small canvas inside its own outline, so nothing full-size is ever copied or masked. Colours come from the tokens.
import { tokenReader, tone } from './common.js';

export const FIELD_W = 320, FIELD_H = 180;
const FIELD_K = 1920 / FIELD_W;   // design pixels (1920x1080) per field pixel

// Each blob: token, centre and size in design pixels, loop length in seconds, keys along the loop [fraction, dx, dy, scale].
const FIELD_BLOBS = [
  { c: '--brand', x: 1580, y: 80, d: 1200, s: 96, keys: [[0, 0, 0, 1], [0.33, -260, 140, 1.08], [0.66, -90, 260, 0.94], [1, 0, 0, 1]] },
  { c: '--brand-2', x: 1720, y: 800, d: 1000, s: 118, keys: [[0, 0, 0, 1], [0.4, -320, -160, 1.1], [0.75, -120, 60, 0.92], [1, 0, 0, 1]] },
  { c: '--signal', x: 970, y: 970, d: 900, s: 84, keys: [[0, 0, 0, 1], [0.3, 320, -120, 0.9], [0.7, 120, -260, 1.12], [1, 0, 0, 1]] },
  { c: '--slow', x: 1850, y: 90, d: 700, s: 72, keys: [[0, 0, 0, 1], [0.5, -360, 240, 1.15], [1, 0, 0, 1]] },
  { c: '--live', x: 150, y: 210, d: 820, s: 108, keys: [[0, 0, 0, 1], [0.45, 300, 220, 1.1], [0.8, 120, 80, 0.95], [1, 0, 0, 1]] },
];

function fieldAt(b, t) {
  const u = ((t / 1000) % b.s) / b.s;
  let i = 0; while (u > b.keys[i + 1][0]) i++;
  const [a0, x0, y0, s0] = b.keys[i], [a1, x1, y1, s1] = b.keys[i + 1];
  const k = (1 - Math.cos(Math.PI * ((u - a0) / (a1 - a0)))) / 2;
  return [b.x + x0 + (x1 - x0) * k, b.y + y0 + (y1 - y0) * k, b.d * (s0 + (s1 - s0) * k)];
}

/** root: the element whose tokens are read; view: the canvas on screen. Returns { draw(t), rich, addLens(fn), stop() }. */
export function restField(root, view) {
  view.width = FIELD_W; view.height = FIELD_H;
  const rich = document.createElement('canvas'); rich.width = FIELD_W; rich.height = FIELD_H;   // for lenses: full strength
  const rgb = tokenReader(document);
  let tok = null, last = null;
  const read = () => {
    const cs = getComputedStyle(root), v = (n) => cs.getPropertyValue(n).trim();
    tok = { desk: v('--desk'), desk2: v('--desk-2'), a: +v('--field-a') || 0.45, ra: +v('--lens-a') || 1, blobs: FIELD_BLOBS.map((b) => rgb(v(b.c))) };
  };
  const watch = new MutationObserver(() => { read(); if (last != null) draw(last); });
  watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  read();

  function paint(ctx, t, alpha) {
    const w = FIELD_W, h = FIELD_H;
    const ang = 145 * Math.PI / 180, dx = Math.sin(ang), dy = -Math.cos(ang), len = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
    const g = ctx.createLinearGradient(w / 2 - dx * len, h / 2 - dy * len, w / 2 + dx * len, h / 2 + dy * len);
    g.addColorStop(0, tok.desk); g.addColorStop(1, tok.desk2); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    FIELD_BLOBS.forEach((b, i) => {
      const [x, y, d] = fieldAt(b, t), c = tok.blobs[i];
      const cx = x / FIELD_K, cy = y / FIELD_K, rad = d / 2 / FIELD_K;
      const r = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      r.addColorStop(0, tone(c, alpha)); r.addColorStop(0.4, tone(c, alpha * 0.55)); r.addColorStop(1, tone(c, 0));
      ctx.fillStyle = r; ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
    });
  }
  const vctx = view.getContext('2d', { alpha: false }), rctx = rich.getContext('2d');   // the field is opaque: nothing under it is drawn
  const lenses = [];
  function draw(t) {
    last = t;
    paint(vctx, t, tok.a);
    if (lenses.length) { paint(rctx, t, tok.ra); for (const l of lenses) l(rich); }
  }
  return { draw, rich, addLens: (fn) => lenses.push(fn), stop: () => watch.disconnect() };
}

/** A lens: a canvas over a glass shape, half the design resolution, that shows the field mirrored and shrunk by k (a thick
 *  glass rod turns the picture behind it over). shape(ctx, s) traces the outline (s = scale); off moves the patch of field
 *  it gathers (design pixels), so two lenses can carry different colour. */
export function restLens(field, canvas, { box, centre, k = -0.47, off = [0, 0], res = 0.5, shape, glaze }) {
  const [L, T, W, H] = box;
  canvas.width = Math.round(W * res); canvas.height = Math.round(H * res);
  const ctx = canvas.getContext('2d');
  const a = res * k * FIELD_K;
  const bx = res * (centre[0] - L) - res * k * (centre[0] + off[0]);
  const by = res * (centre[1] - T) - res * k * (centre[1] + off[1]);
  field.addLens((src) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save(); ctx.beginPath(); shape(ctx, res); ctx.clip('evenodd');
    ctx.setTransform(a, 0, 0, a, bx, by); ctx.drawImage(src, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    glaze?.(ctx, res);
    ctx.restore();
  });
}
