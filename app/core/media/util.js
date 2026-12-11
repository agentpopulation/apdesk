// Small helpers the media adapters share. No adapter reads a key or a setting itself: the media door hands them in.
export const fail = (message, code = 'provider', extra = {}) => Object.assign(new Error(message), { code, ...extra });

/** A provider said no: one plain line with the provider's name and the HTTP status, never its raw body. 401/403 is the key. */
export async function httpFail(r, name) {
  await r.text().catch(() => '');
  if (r.status === 401 || r.status === 403) return fail(`${name} did not accept the key.`, 'key_refused', { status: 409 });
  if (r.status === 402) return fail(`${name} says the account has no credit for this.`, 'no_credit', { status: 402 });
  if (r.status === 429) return fail(`${name} says its limit is reached for now.`, 'limit', { status: 429 });
  return fail(`${name} could not make it (HTTP ${r.status}).`, 'provider', { status: 502 });
}

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/ogg': 'ogg', 'audio/flac': 'flac', 'video/mp4': 'mp4', 'video/webm': 'webm' };
export const extOf = (mime, fallback = 'bin') => EXT[String(mime || '').split(';')[0].trim().toLowerCase()] || fallback;
const MIME = Object.fromEntries(Object.entries(EXT).map(([m, e]) => [e, m]));
export const mimeOf = (ext) => MIME[String(ext || '').toLowerCase()] || 'application/octet-stream';

/** A data URL ("data:image/png;base64,...") as { data: Buffer, ext }. */
export function fromDataUrl(u) {
  const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(String(u || ''));
  if (!m) return null;
  return { data: m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3])), ext: extOf(m[1]) };
}

/** Raw 16-bit PCM (what Gemini speech sends: audio/L16, 24 kHz, mono) wrapped in a WAV header so any player opens it. */
export function pcmToWav(pcm, rate = 24000, channels = 1) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(channels, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * channels * 2, 28);
  h.writeUInt16LE(channels * 2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

/** "1024x768" -> { width, height }; a size that is not two numbers gives the default. Kept between 64 and 4096. */
export function sizeOf(size, d = 1024) {
  const m = /^(\d{2,4})\s*[x×]\s*(\d{2,4})$/i.exec(String(size || ''));
  const clamp = (n) => Math.max(64, Math.min(4096, Math.round(n / 8) * 8));
  return m ? { width: clamp(Number(m[1])), height: clamp(Number(m[2])) } : { width: d, height: d };
}
