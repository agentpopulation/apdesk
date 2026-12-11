// App settings: one table, defaults here. Security level and auto-approve are owned by approval-door.js and only
// written through core/settings-routes.js. Everything else is plain.
export const DEFAULTS = Object.freeze({
  theme: 'light',                 // 'light' | 'dark'
  role: null,                     // onboarding: 'sales' | 'entrepreneur' | 'host' | 'educator' | 'student' | null (everything)
  onboarded: false,
  online: true,
  ownerName: '',
  appName: 'AP Desk',   // shown in the top bar and the window title; the owner may rename the desk
  companyName: '',                    // the owner's business, for agents that write in its name
  'business.about': '',               // what he sells, who buys it and where, in his own words (up to 600 characters)
  'business.site': '',                // his company's website as he gave it (up to 200 characters); every module reads this one
  notifications: true,                // tell the owner when a job finishes: notice, menu badge, desktop notification
  // country, currency, timeZone and locale: taken from this computer on a fresh desk (systemPlace below), never assumed
  'router.enabled': true, 'router.baseUrl': 'http://127.0.0.1:8787/v1', 'router.builtin': true,
  'ollama.baseUrl': 'http://127.0.0.1:11434',
  'ollama.contextTokens': 0,        // the context window a local Ollama model gets; 0 = worked out from this PC's memory
  'model.defaultChain': ['router', 'ollama', 'keyed'],
  'model.small': '',                // the owner's small helper model { provider, model }, tried first for small jobs; '' = none
  'ocr.model': '',                  // the Ollama model that reads scans and pictures; '' = none picked
  'spend.paidModels': false,         // "Paid model calls": off = no key that costs money is called (guarded route, the Admin's, whole PC)
  'openrouter.allowPaid': false,     // the older OpenRouter-only switch: kept in step with spend.paidModels for one release
  // spend.perItem, spend.perDay, spend.perMonth: in hundredths of the currency's main unit; when the owner has set none,
  // the usual amounts for his currency (spendDefaults below)
  'security.level': 'careful',    // a new desk starts at Careful. Read here; the owner changes it only through approval-door via settings-routes. The one other write: once, at the first start of this version, a desk made before keeps the 'open' it ran at (Settings below)
  'security.autoApproveUntil': null,
  'files.allowedFolders': [],
  'network.lanNodes': [],
});

const PLACE_KEYS = ['country', 'currency', 'timeZone', 'locale'];
/** Set once a desk has been opened by a build whose new desks start at Careful: from then on a missing level is the default. */
const LEVEL_CHECKED = 'security.levelChecked';
function madeBefore(s, iso) {
  let first = null;
  for (const sql of ['SELECT MIN(created) AS t FROM agents', 'SELECT MIN(at) AS t FROM activity', 'SELECT MIN(created) AS t FROM approvals', 'SELECT MIN(created) AS t FROM jobs']) {
    try { const t = s.get(sql)?.t; if (t && (!first || t < first)) first = t; } catch {}
  }
  return !!first && first < iso;
}
/** The usual currency of a country. Any other country gets USD on a fresh desk; first start shows it and asks "Is this right?". */
const CURRENCY = { US: 'USD', GB: 'GBP', CA: 'CAD', AU: 'AUD', NZ: 'NZD', IE: 'EUR', DE: 'EUR', FR: 'EUR', ES: 'EUR', IT: 'EUR', NL: 'EUR', BE: 'EUR', AT: 'EUR', PT: 'EUR', FI: 'EUR', GR: 'EUR', LU: 'EUR', SK: 'EUR', SI: 'EUR', EE: 'EUR', LV: 'EUR', LT: 'EUR', MT: 'EUR', CY: 'EUR', HR: 'EUR',
  CH: 'CHF', SE: 'SEK', NO: 'NOK', DK: 'DKK', IS: 'ISK', PL: 'PLN', CZ: 'CZK', HU: 'HUF', RO: 'RON', BG: 'BGN', RS: 'RSD', UA: 'UAH', RU: 'RUB', BY: 'BYN', TR: 'TRY', IL: 'ILS',
  JP: 'JPY', CN: 'CNY', HK: 'HKD', TW: 'TWD', KR: 'KRW', SG: 'SGD', MY: 'MYR', ID: 'IDR', PH: 'PHP', TH: 'THB', VN: 'VND', KH: 'KHR', MM: 'MMK', KZ: 'KZT', UZ: 'UZS',
  AE: 'AED', SA: 'SAR', QA: 'QAR', KW: 'KWD', BH: 'BHD', OM: 'OMR', JO: 'JOD', EG: 'EGP', MA: 'MAD', DZ: 'DZD', TN: 'TND', IN: 'INR', PK: 'PKR', BD: 'BDT', LK: 'LKR', NP: 'NPR',
  ZA: 'ZAR', NG: 'NGN', KE: 'KES', GH: 'GHS', TZ: 'TZS', UG: 'UGX', ET: 'ETB', BR: 'BRL', MX: 'MXN', AR: 'ARS', CL: 'CLP', CO: 'COP', PE: 'PEN', UY: 'UYU', EC: 'USD', PR: 'USD', DO: 'DOP', CR: 'CRC', GT: 'GTQ' };

/** Where this computer says it is: its time zone and locale, the locale's country and that country's currency.
 *  system: { timeZone, locale, env } for tests; by default Intl and the process environment. */
export function systemPlace(system = {}) {
  let o = {}; try { o = Intl.DateTimeFormat().resolvedOptions(); } catch {}
  const env = system.env || process.env;
  let locale = system.locale || o.locale || 'en-US';
  // Intl falls back to en-US when it finds nothing; on Unix the environment may still name the owner's locale
  const fromEnv = String(env.LC_ALL || env.LC_MESSAGES || env.LANG || '').replace(/\..*$/, '').replace('_', '-');
  if (!system.locale && locale === 'en-US' && /^[a-z]{2,3}-[A-Z]{2}$/.test(fromEnv)) locale = fromEnv;
  if (!checkPlace('locale', locale).ok) locale = 'en-US';
  let country = '';
  try { const l = new Intl.Locale(locale); country = l.region || l.maximize().region || ''; } catch {}
  let timeZone = system.timeZone || o.timeZone || 'UTC';
  if (!checkPlace('timeZone', timeZone).ok) timeZone = 'UTC';
  return { country: country || 'US', currency: CURRENCY[country] || 'USD', timeZone, locale };
}

// Not countries, though Intl gives them a name
const NOT_COUNTRIES = new Set(['EU', 'EZ', 'UN', 'QO', 'XA', 'XB', 'ZZ']);
let regionNames = null;
const regionName = (code) => { try { regionNames ||= new Intl.DisplayNames(['en'], { type: 'region' }); const n = regionNames.of(code); return n && n !== code && n !== 'Unknown Region' ? n : null; } catch { return null; } };
/** Is this a country, currency, time zone or number and date style the computer can use? { ok, value } with the value in
 *  its usual spelling, or { ok: false, reason } in plain words. Times and money are drawn with these on every screen, so
 *  nothing else is ever stored for them. */
export function checkPlace(key, raw) {
  const v = typeof raw === 'string' ? raw.trim() : '';
  if (key === 'timeZone') {
    try { if (v) { new Intl.DateTimeFormat('en-US', { timeZone: v }); return { ok: true, value: v }; } } catch {}
    return { ok: false, reason: 'That is not a time zone this computer knows. Pick one from the list.' };
  }
  if (key === 'locale') {
    try { const c = Intl.getCanonicalLocales(v)[0]; if (c && Intl.DateTimeFormat.supportedLocalesOf(c).length && Intl.NumberFormat.supportedLocalesOf(c).length) return { ok: true, value: c }; } catch {}
    return { ok: false, reason: 'That is not a number and date style this computer knows. Pick one from the list.' };
  }
  if (key === 'currency') {
    const c = v.toUpperCase();
    if (/^[A-Z]{3}$/.test(c) && Intl.supportedValuesOf('currency').includes(c)) return { ok: true, value: c };
    return { ok: false, reason: 'That is not a currency this computer knows. Pick one from the list.' };
  }
  if (key === 'country') {
    const c = v.toUpperCase();
    if (/^[A-Z]{2}$/.test(c) && !NOT_COUNTRIES.has(c) && regionName(c)) return { ok: true, value: c };
    return { ok: false, reason: 'That is not a country this computer knows. Pick one from the list.' };
  }
  return { ok: true, value: raw };
}

// Spend limits an agent may use without asking (once Payments is on), per item, day and month, in the currency's main
// unit. Round amounts of about the same worth. A currency not listed has no usual amounts: every spend then asks the owner
// and paid model calls are off until he sets his own limits (Settings › Payments). Stored limits are always hundredths of the main unit.
const SPEND_USUAL = {
  USD: [25, 50, 200], EUR: [25, 50, 200], GBP: [20, 50, 200], CHF: [25, 50, 200], CAD: [30, 75, 250], AUD: [40, 80, 300], NZD: [40, 80, 300], INR: [2000, 5000, 20000],
  JPY: [3000, 8000, 30000], CNY: [200, 400, 1500], HKD: [200, 400, 1500], SGD: [30, 75, 250], KRW: [30000, 70000, 250000], SEK: [300, 600, 2000], NOK: [300, 600, 2000], DKK: [200, 400, 1500],
  PLN: [100, 200, 800], BRL: [150, 300, 1000], MXN: [500, 1000, 4000], ZAR: [500, 1000, 4000], AED: [100, 200, 750],
};
export const SPEND_KEYS = ['spend.perItem', 'spend.perDay', 'spend.perMonth'];
/** The usual limits for a currency, in hundredths of its main unit; all 0 (every spend asks, paid model calls off) for one with no usual amounts. */
export function spendDefaults(currency) {
  const u = SPEND_USUAL[String(currency || '').toUpperCase()] || [0, 0, 0];
  return Object.fromEntries(SPEND_KEYS.map((k, i) => [k, u[i] * 100]));
}

// Kept by the house for every space (contracts/PEOPLE.md): a space other than the main one reads these from the house's
// settings and cannot write them. Online and offline is one switch for the whole desk; the local model addresses (Ollama,
// the model boxes on the owner's network) are what Offline still lets through, so they are the keeper's alone too.
// "Paid model calls" is one switch for the whole PC: the Admin's yes, for every person (its route is the Admin's alone).
const HOUSE_KEYS = new Set(['online', 'ollama.baseUrl', 'network.lanNodes', 'spend.paidModels', 'openrouter.allowPaid']);
const PLACE_WORDS = { country: 'country', currency: 'currency', timeZone: 'time zone', locale: 'number and date style' };


export class Settings {
  constructor(storage, { system, house = null } = {}) {
    this.s = storage; this.listeners = new Set(); this.house = house;
    this.defaults = { ...DEFAULTS, ...systemPlace(system) };
    // a desk that already holds data, read before anything below writes: any setting, or any agent, job or approval row
    const existing = !this.stored(LEVEL_CHECKED) && (!!this.s.get('SELECT 1 AS x FROM settings LIMIT 1') || madeBefore(this.s, '9999-12-31'));
    // once: a desk made by an earlier build ran at the old default level, Open, when the owner never chose one. It keeps
    // Open; a level he saved is never touched; a new desk starts at the new default, Careful.
    if (!this.stored(LEVEL_CHECKED)) {
      if (existing && !this.stored('security.level')) this.set('security.level', 'open');
      this.set(LEVEL_CHECKED, true);
    }
    // one switch for every paid model call: a desk that had paid OpenRouter models on keeps paid calls on; any other desk
    // gets the new switch off (its default)
    if (!this.isHouseKey('spend.paidModels') && !this.stored('spend.paidModels') && this.stored('openrouter.allowPaid')) this.set('spend.paidModels', this.get('openrouter.allowPaid') === true);
    // a stored value the computer cannot use (typed by hand before Settings offered choices) would break every time and
    // amount on screen: it goes, the computer's own is used, and the owner is told once (the shell shows 'ui.placeNotice')
    const healed = [];
    for (const k of PLACE_KEYS) if (this.stored(k) && !checkPlace(k, this.get(k)).ok) { this.s.run('DELETE FROM settings WHERE key = ?', k); healed.push(k); }
    if (healed.length) this.set('ui.placeNotice', `Your ${healed.map(k => PLACE_WORDS[k]).join(' and ')} ${healed.length > 1 ? 'were' : 'was'} not one this computer knows, so the desk uses this computer's own: ${healed.map(k => this.get(k)).join(', ')}. You can change it in Settings › General.`);
  }
  /** True for a key only the main space (the keeper's desk) may write: another space reads the house's value. */
  isHouseKey(key) { return !!this.house && HOUSE_KEYS.has(key); }
  stored(key) { if (this.house && HOUSE_KEYS.has(key)) return this.house.stored(key); return !!this.s.get('SELECT 1 AS x FROM settings WHERE key = ?', key); }
  /** The number and date style when the owner has set none: the default style's language in the country he chose (en-CH
   *  for Switzerland groups 1'234'567), if this computer knows it; else the default. */
  localeDefault() {
    if (!this.stored('country')) return this.defaults.locale;
    try { const v = checkPlace('locale', `${new Intl.Locale(this.defaults.locale).language}-${this.get('country')}`); if (v.ok) return v.value; } catch {}
    return this.defaults.locale;
  }
  get(key) {
    if (this.house && HOUSE_KEYS.has(key)) return this.house.get(key);
    const r = this.s.get('SELECT value FROM settings WHERE key = ?', key);
    if (!r && key === 'locale') return this.localeDefault();
    if (!r) return SPEND_KEYS.includes(key) ? spendDefaults(this.get('currency'))[key] : this.defaults[key];
    try { return JSON.parse(r.value); } catch { return this.defaults[key]; }
  }
  all() {
    const out = { ...this.defaults, locale: this.localeDefault() };
    for (const r of this.s.all('SELECT key, value FROM settings')) { try { out[r.key] = JSON.parse(r.value); } catch {} }
    if (this.house) for (const k of HOUSE_KEYS) out[k] = this.house.get(k);
    for (const k of SPEND_KEYS) if (!(k in out)) out[k] = this.get(k);
    return out;
  }
  set(key, value) {
    if (this.house && HOUSE_KEYS.has(key)) throw Object.assign(new Error(key === 'online' ? 'Online and offline are set for the whole desk.' : key === 'spend.paidModels' || key === 'openrouter.allowPaid' ? 'Paid model calls are switched on or off for the whole PC, by the Admin.' : 'The local model addresses are set for the whole PC, on the Admin\'s own desk.'), { code: 'forbidden' });
    this.s.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value ?? null));
    for (const fn of this.listeners) { try { fn(key, value); } catch {} }
  }
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  /** Read-only view handed to modules. */
  readonly() { return { get: (k) => this.get(k), all: () => this.all(), onChange: (fn) => this.onChange(fn), setOwnerText: (k, v) => this.setOwnerText(k, v) }; }
  /** The one write a module may make: text the owner typed about his business ("What you do", when he answers the desk's
   *  question in a chat) or his company's website (typed in Bench). Only these keys, only text, capped. Nothing here can
   *  change security, spend or tools. */
  setOwnerText(key, value) {
    if (key === 'business.site') { const v = cleanSite(value); this.set(key, v); return v; }
    if (key !== 'business.about') throw new Error('Only the owner\'s business text can be saved this way.');
    const v = String(value ?? '').trim().slice(0, 600); this.set(key, v); return v;
  }
}

/** The company website as the owner typed it: trimmed, at most 200 characters, '' to clear. A value with spaces inside is
 *  not a web address, so it is refused in plain words and nothing is saved. */
export function cleanSite(value) {
  const v = String(value ?? '').trim().slice(0, 200);
  if (/\s/.test(v)) throw Object.assign(new Error('That is not a web address: a web address has no spaces, for example yourcompany.com.'), { status: 400 });
  return v;
}
