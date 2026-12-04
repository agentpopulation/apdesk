// The heavy part of OCR, run in a worker thread with memory and time limits (ocr.js runWorker): a PDF's page texts,
// and for a page with almost no text the picture on it (unpdf.extractImages, which decodes JPEG scans too), scaled to a
// 1600 px long side and written as PNG. A picture file is scaled the same way. mode 'text': the page texts alone, for
// pdf-text.js pdfToText. No model and no network here.
import { parentPort, workerData } from 'node:worker_threads';
import { encodePng, decodePng, scaleDown } from './png.js';
import { pageText, readPdfPages } from './pdf-text.js';
import { parsePages, pictureSize, checkPicture, NO_PICTURE, MAX_PIXELS, enoughText } from './ocr.js';

const MIME = { png: 'image/png', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

/** A one-page PDF around a JPEG, so pdf.js (inside unpdf) decodes it: no picture package is needed. */
function jpegInPdf(jpeg, { width, height }) {
  let comps = 3;
  for (let i = 2; i + 9 < jpeg.length;) {
    if (jpeg[i] !== 0xff) { i++; continue; }
    const m = jpeg[i + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { comps = jpeg[i + 9]; break; }
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
    i += 2 + jpeg.readUInt16BE(i + 2);
  }
  const space = comps === 1 ? '/DeviceGray' : comps === 4 ? '/DeviceCMYK' : '/DeviceRGB';
  const content = `q ${width} 0 0 ${height} 0 0 cm /Im0 Do Q`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  const parts = [Buffer.from('%PDF-1.4\n')]; const offsets = [];
  let size = parts[0].length;
  const add = (b) => { parts.push(b); size += b.length; };
  objs.forEach((o, i) => { offsets.push(size); add(Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`)); });
  offsets.push(size);
  add(Buffer.from(`5 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace ${space} /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`));
  add(jpeg); add(Buffer.from('\nendstream\nendobj\n'));
  const xref = size;
  add(Buffer.from(`xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
  return Buffer.concat(parts);
}

async function biggestPicture(unpdf, doc, n) {
  const imgs = await unpdf.extractImages(doc, n);
  const best = imgs.filter((i) => i.width > 0 && i.height > 0).sort((a, b) => b.width * b.height - a.width * a.height)[0];
  if (!best) return null;
  if (best.width * best.height > MAX_PIXELS) return { tooLarge: true };
  return { width: best.width, height: best.height, channels: best.channels, data: Buffer.from(best.data.buffer, best.data.byteOffset, best.data.length) };
}
const asPng = (img, maxSide) => ({ image: encodePng(scaleDown(img, maxSide)), mime: 'image/png' });

async function run({ bytes, kind, pages, maxSide }) {
  const buf = Buffer.from(bytes);
  const unpdf = await import('unpdf');
  if (kind !== 'pdf') {
    if (!pictureSize(buf)) throw Object.assign(new Error('This picture could not be read.'), { code: 'unreadable' });
    const size = checkPicture(buf);   // the size every decoder below will use, at most MAX_PIXELS, before anything is decoded
    let page = null;
    if (Math.max(size.width, size.height) <= maxSide) page = { image: buf, mime: MIME[size.kind] };
    else if (size.kind === 'png') { const img = decodePng(buf, { maxPixels: MAX_PIXELS }); page = img ? asPng(img, maxSide) : { image: buf, mime: MIME.png }; }
    else if (size.kind === 'jpeg') {
      try { const doc = await unpdf.getDocumentProxy(new Uint8Array(jpegInPdf(buf, size))); const img = await biggestPicture(unpdf, doc, 1); page = img && !img.tooLarge ? asPng(img, maxSide) : null; } catch { page = null; }
      if (!page) page = { image: buf, mime: MIME.jpeg };
    } else page = { image: buf, mime: MIME[size.kind] };
    return { pageCount: 1, cut: false, pages: [{ n: 1, ...page }] };
  }
  let doc;
  try { doc = await unpdf.getDocumentProxy(new Uint8Array(buf)); }
  catch (e) { throw Object.assign(new Error(e?.name === 'PasswordException' ? 'The document is password-protected.' : 'This is not a readable PDF.'), { code: e?.name === 'PasswordException' ? 'encrypted' : 'malformed' }); }
  const want = parsePages(pages, doc.numPages);   // only the pages asked for (at most 30) are read, however many the file has
  const out = [];
  for (const n of want.list) {
    let text = ''; try { text = await pageText(doc, n); } catch { text = ''; }
    if (enoughText(text)) { out.push({ n, text }); continue; }
    let img = null; try { img = await biggestPicture(unpdf, doc, n); } catch { img = null; }
    if (!img) out.push({ n, why: NO_PICTURE });
    else if (img.tooLarge) out.push({ n, why: 'the picture on this page is too large to read' });
    else out.push({ n, ...asPng(img, maxSide) });
  }
  return { pageCount: doc.numPages, cut: want.cut, pages: out };
}

(workerData.mode === 'text' ? readPdfPages(workerData.bytes) : run(workerData)).then(
  (r) => parentPort.postMessage({ ok: true, r }),
  (e) => parentPort.postMessage({ ok: false, code: e?.code || 'failed', message: e?.code ? e.message : 'This file could not be turned into pictures.' }),
);
