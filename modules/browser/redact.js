// Redaction before anything the browser captured is stored, shown, returned or given to a model: cookie and sign-in
// headers are dropped, and so are address parts and record fields whose names say they carry a secret.
// A name is cut into words (snake_case, kebab-case, camelCase, dots); a secret word anywhere in it drops it.

const WORDS = new Set(['key', 'apikey', 'token', 'tokens', 'sig', 'signature', 'session', 'sessionid', 'sessid', 'sid', 'jsessionid', 'phpsessid',
  'password', 'passwd', 'pwd', 'pass', 'passcode', 'auth', 'authorization', 'authtoken', 'accesstoken', 'secret', 'credential', 'credentials',
  'jwt', 'bearer', 'otp', 'cookie', 'csrf', 'xsrf']);
const HEADERS = new Set(['cookie', 'set-cookie', 'authorization', 'proxy-authorization', 'www-authenticate', 'proxy-authenticate']);

/** Does this field, header or parameter name say it carries a secret? */
export function secretName(name) {
  const words = String(name || '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  // a csrf or xsrf word with more after it (csrftoken, xsrfcookie) is still one
  return words.some(w => WORDS.has(w) || /^(?:csrf|xsrf)/.test(w)) || WORDS.has(words.join(''));
}

/** A value that is a signed token whatever its name (a JSON web token). */
export const secretValue = (v) => /^eyJ[\w-]{6,}\.[\w-]{6,}\.[\w-]*$/.test(String(v || '').trim());

/** Headers without cookies, sign-in headers and any header named like a secret. Keys come back in lower case. */
export function redactHeaders(headers = {}) {
  const out = {};
  for (const [k, v] of Object.entries(headers || {})) { const n = String(k).toLowerCase(); if (!HEADERS.has(n) && !secretName(n)) out[n] = v; }
  return out;
}

/** An address without a user name or password, without the part after #, and without query values named like a secret.
 *  An address with nothing to drop comes back exactly as it was given. Not an address: ''. */
export function redactUrl(raw) {
  const s = String(raw ?? ''); let u;
  try { u = new URL(s); } catch { return ''; }
  if (!/^(https?|wss?):$/.test(u.protocol)) return /^(about|data|blob|chrome-error):/.test(u.protocol) ? s.split(/[?#]/)[0] : '';
  let dropped = false;
  if (u.username || u.password) { u.username = ''; u.password = ''; dropped = true; }
  if (u.hash) { u.hash = ''; dropped = true; }
  // an OAuth answer carries a one-time code next to its state: the code is dropped there, a plain "code" (a country) is kept
  const oauth = u.searchParams.has('state') && u.searchParams.has('code');
  for (const k of [...new Set(u.searchParams.keys())]) if (secretName(k) || (oauth && k === 'code') || u.searchParams.getAll(k).some(secretValue)) { u.searchParams.delete(k); dropped = true; }
  // a secret in the path itself in the shape name=value or name:value (matrix parameters)
  const path = u.pathname.replace(/;([^;/=]+)=[^;/]*/g, (m, k) => (secretName(k) ? ((dropped = true), '') : m));
  if (path !== u.pathname) u.pathname = path;
  return dropped ? u.href : s;
}

/** A copy of a record (one row of a list) without fields named like a secret, or holding a signed token, at any depth. */
export function redactRecord(v, depth = 0) {
  if (Array.isArray(v)) return depth > 6 ? [] : v.map(x => redactRecord(x, depth + 1));
  if (!v || typeof v !== 'object') return v;
  if (depth > 6) return {};
  const out = {};
  for (const [k, x] of Object.entries(v)) if (!secretName(k) && !(typeof x === 'string' && secretValue(x))) out[k] = redactRecord(x, depth + 1);
  return out;
}
