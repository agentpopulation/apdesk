// PDF text reader over unpdf (Mozilla pdf.js, pure JavaScript).
// SPDX-License-Identifier: Apache-2.0
/**
 * Text of a PDF for previews, file_read and Knowledge. pdf.js decodes every font through its own
 * ToUnicode map, kerning arrays and stream filters. A scanned PDF has no text to find here: the caller
 * says so plainly, or reads it through the OCR door (ocr.js) with a model that can see. Nothing leaves the PC here.
 */

function pdfError(code, message) {
  return Object.assign(new Error(message), { code });
}

/** A page's text with control characters and runs of spaces taken out (ocr-worker.js uses it too). */
export const cleanText = (text) => String(text || '')
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
  .split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

/** The PDF text limits: more pages than this, or more text than this, is refused with one plain sentence. */
export const MAX_TEXT_PAGES = 2000;
export const MAX_TEXT_CHARS = 20_000_000;

/** One page's text, as unpdf's extractText makes it. Runs inside the worker (ocr-worker.js). */
export async function pageText(doc, n) {
  const content = await (await doc.getPage(n)).getTextContent();
  return cleanText(content.items.filter((i) => i.str != null).map((i) => i.str + (i.hasEOL ? '\n' : '')).join(''));
}

/** The page texts of a PDF, inside the worker: refused before any page is read when it has too many pages. */
export async function readPdfPages(bytes) {
  const { getDocumentProxy } = await import('unpdf');
  let doc;
  try { doc = await getDocumentProxy(new Uint8Array(bytes)); } catch (err) {
    if (err?.name === 'PasswordException') throw pdfError('encrypted', 'The document is password-protected.');
    throw pdfError('malformed', 'This is not a readable PDF.');
  }
  if (doc.numPages > MAX_TEXT_PAGES) throw pdfError('too_large', `This PDF has ${doc.numPages.toLocaleString('en')} pages, more than the ${MAX_TEXT_PAGES.toLocaleString('en')} the desk reads, so it was not read.`);
  const pages = []; let chars = 0;
  for (let n = 1; n <= doc.numPages; n++) {
    let t; try { t = await pageText(doc, n); } catch { throw pdfError('malformed', 'This is not a readable PDF.'); }
    chars += t.length;
    if (chars > MAX_TEXT_CHARS) throw pdfError('too_large', 'This PDF holds more text than the desk reads at once, so it was not read.');
    pages.push(t);
  }
  return pages;
}

/**
 * Text of a PDF; a file of more than one page marks each page "[page N]" (knowledge.js pageRegions).
 * The PDF is read in a worker thread with a page cap, a time limit and a memory budget (ocr.js runWorker), so a hostile
 * file cannot fill or freeze the desk. opts (all optional): { signal, timeoutMs, budgetMb }.
 * @throws code 'encrypted' (password-protected), 'malformed' (not a PDF), 'pdfNoText' (no text found),
 *   'too_large' (too many pages, too much text, or more memory than one read may use), 'timeout', 'aborted', 'failed'
 */
export async function pdfToText(bytes, { signal = null, timeoutMs = 60_000, budgetMb } = {}) {
  const { runWorker } = await import('./ocr.js');
  const pages = await runWorker({ mode: 'text', bytes: new Uint8Array(bytes) }, { signal, timeoutMs, memoryMb: 512, ...(budgetMb ? { budgetMb } : {}), msg: {
    slow: `Reading the text of this PDF took more than ${Math.round(timeoutMs / 1000)} seconds, so it was stopped.`,
    big: 'This PDF needs more memory than one read may use, so it was stopped.',
    failed: 'This is not a readable PDF.',
  } });
  if (!pages.some((t) => /[\p{L}\p{N}]{3}/u.test(t))) {
    throw pdfError('pdfNoText', 'Could not read the text of this PDF (it may be a scan, or its fonts hide the text). Nothing was sent off this PC.');
  }
  return pages.length > 1 ? pages.map((t, i) => `[page ${i + 1}]\n${t}`).join('\n\n') : pages[0];
}
