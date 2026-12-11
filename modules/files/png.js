// A small PNG reader and writer on node:zlib, and a box-filter scale-down. Enough for page pictures sent to a model:
// 8-bit grey, grey+alpha, RGB, RGBA and palette pictures, not interlaced. Nothing here touches the disk or the network.
import zlib from 'node:zlib';

const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type, data) {
  const t = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}

/** { width, height, channels: 1|2|3|4, data } (8 bits a sample, rows top to bottom) -> PNG bytes. */
export function encodePng({ width, height, channels, data }) {
  const type = { 1: 0, 2: 4, 3: 2, 4: 6 }[channels];
  if (type == null) throw new Error('A picture needs 1 to 4 channels.');
  const row = width * channels;
  const raw = Buffer.alloc((row + 1) * height);
  for (let y = 0; y < height; y++) { raw[y * (row + 1)] = 0; Buffer.from(data.buffer, data.byteOffset + y * row, row).copy(raw, y * (row + 1) + 1); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = type; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}

const paeth = (a, b, c) => { const p = a + b - c; const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };

/**
 * PNG bytes -> { width, height, channels, data }, or null for a kind this reader does not take (16-bit, interlaced, 1-4 bit),
 * for a header that is not the one a size check reads (IHDR not the first chunk, or a second IHDR), and for more than
 * maxPixels dots. Every limit is checked before anything is inflated or allocated.
 */
export function decodePng(bytes, { maxPixels = 40_000_000 } = {}) {
  const b = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  if (b.length < 33 || !b.subarray(0, 8).equals(SIG)) return null;
  let off = 8; let ihdr = null; let plte = null; let trns = null; const idat = [];
  while (off + 8 <= b.length) {
    const len = b.readUInt32BE(off); const type = b.toString('ascii', off + 4, off + 8); const data = b.subarray(off + 8, off + 8 + len);
    if ((off === 8) !== (type === 'IHDR')) return null;   // the header is the first chunk, and there is only one
    if (type === 'IHDR') { if (len !== 13) return null; ihdr = { width: data.readUInt32BE(0), height: data.readUInt32BE(4), depth: data[8], color: data[9], interlace: data[12] }; }
    else if (type === 'PLTE') plte = data; else if (type === 'tRNS') trns = data; else if (type === 'IDAT') idat.push(data); else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (!ihdr || ihdr.depth !== 8 || ihdr.interlace) return null;
  const inCh = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ihdr.color]; if (!inCh) return null;
  const { width, height } = ihdr; const row = width * inCh;
  if (!(width > 0 && height > 0) || width * height > maxPixels) return null;
  const raw = zlib.inflateSync(Buffer.concat(idat), { maxOutputLength: (row + 1) * height });
  const out = Buffer.alloc(row * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (row + 1)]; const src = y * (row + 1) + 1; const dst = y * row;
    for (let x = 0; x < row; x++) {
      const v = raw[src + x]; const a = x >= inCh ? out[dst + x - inCh] : 0; const up = y ? out[dst - row + x] : 0; const c = y && x >= inCh ? out[dst - row + x - inCh] : 0;
      out[dst + x] = (f === 0 ? v : f === 1 ? v + a : f === 2 ? v + up : f === 3 ? v + ((a + up) >> 1) : paeth(a, up, c) + v) & 255;
    }
  }
  if (ihdr.color !== 3) return { width, height, channels: inCh, data: out };
  if (!plte) return null;
  const alpha = !!trns; const ch = alpha ? 4 : 3; const pal = Buffer.alloc(width * height * ch);
  for (let i = 0; i < width * height; i++) { const k = out[i]; pal[i * ch] = plte[k * 3] || 0; pal[i * ch + 1] = plte[k * 3 + 1] || 0; pal[i * ch + 2] = plte[k * 3 + 2] || 0; if (alpha) pal[i * ch + 3] = k < trns.length ? trns[k] : 255; }
  return { width, height, channels: ch, data: pal };
}

/** Scale a picture down (box filter) so its long side is at most maxSide. A smaller picture comes back as it is. */
export function scaleDown(img, maxSide = 1600) {
  const { width: w, height: h, channels: ch, data } = img;
  const long = Math.max(w, h);
  if (long <= maxSide) return img;
  const k = maxSide / long; const nw = Math.max(1, Math.round(w * k)); const nh = Math.max(1, Math.round(h * k));
  const out = Buffer.alloc(nw * nh * ch); const sums = new Float64Array(ch);
  for (let y = 0; y < nh; y++) {
    const y0 = Math.floor(y * h / nh); const y1 = Math.max(y0 + 1, Math.floor((y + 1) * h / nh));
    for (let x = 0; x < nw; x++) {
      const x0 = Math.floor(x * w / nw); const x1 = Math.max(x0 + 1, Math.floor((x + 1) * w / nw));
      sums.fill(0);
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const i = (yy * w + xx) * ch; for (let c = 0; c < ch; c++) sums[c] += data[i + c]; }
      const n = (y1 - y0) * (x1 - x0); const o = (y * nw + x) * ch;
      for (let c = 0; c < ch; c++) out[o + c] = Math.round(sums[c] / n);
    }
  }
  return { width: nw, height: nh, channels: ch, data: out };
}
