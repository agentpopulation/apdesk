// The usual currency and time zone of a country, offered at once when the owner picks a country at first start.
// A small copy of the table the desk uses to guess a place (app/core/settings.js); the owner can still change each one before saving.
const CURRENCY = { US: 'USD', GB: 'GBP', CA: 'CAD', AU: 'AUD', NZ: 'NZD', CH: 'CHF', SE: 'SEK', NO: 'NOK', DK: 'DKK', IS: 'ISK', PL: 'PLN', CZ: 'CZK', HU: 'HUF', RO: 'RON', BG: 'BGN', RS: 'RSD', UA: 'UAH', RU: 'RUB', BY: 'BYN', TR: 'TRY', IL: 'ILS',
  JP: 'JPY', CN: 'CNY', HK: 'HKD', TW: 'TWD', KR: 'KRW', SG: 'SGD', MY: 'MYR', ID: 'IDR', PH: 'PHP', TH: 'THB', VN: 'VND', KH: 'KHR', MM: 'MMK', KZ: 'KZT', UZ: 'UZS',
  AE: 'AED', SA: 'SAR', QA: 'QAR', KW: 'KWD', BH: 'BHD', OM: 'OMR', JO: 'JOD', EG: 'EGP', MA: 'MAD', DZ: 'DZD', TN: 'TND', IN: 'INR', PK: 'PKR', BD: 'BDT', LK: 'LKR', NP: 'NPR',
  ZA: 'ZAR', NG: 'NGN', KE: 'KES', GH: 'GHS', TZ: 'TZS', UG: 'UGX', ET: 'ETB', BR: 'BRL', MX: 'MXN', AR: 'ARS', CL: 'CLP', CO: 'COP', PE: 'PEN', UY: 'UYU', EC: 'USD', PR: 'USD', DO: 'DOP', CR: 'CRC', GT: 'GTQ' };
for (const c of 'IE DE FR ES IT NL BE AT PT FI GR LU SK SI EE LV LT MT CY HR'.split(' ')) CURRENCY[c] = 'EUR';
/** For a country that spans many zones, the one most of its people live in (the browser lists them alphabetically). */
const MAIN_ZONE = { US: 'America/New_York', CA: 'America/Toronto', AU: 'Australia/Sydney', BR: 'America/Sao_Paulo', MX: 'America/Mexico_City', RU: 'Europe/Moscow', CN: 'Asia/Shanghai', ID: 'Asia/Jakarta', KZ: 'Asia/Almaty', AR: 'America/Argentina/Buenos_Aires', CL: 'America/Santiago', PT: 'Europe/Lisbon', ES: 'Europe/Madrid', DE: 'Europe/Berlin', UA: 'Europe/Kyiv', IN: 'Asia/Kolkata', NZ: 'Pacific/Auckland' };
const NEW_NAME = { 'Europe/Kiev': 'Europe/Kyiv', 'Asia/Calcutta': 'Asia/Kolkata' };

/** The usual currency and time zone of a country code: { currency, timeZone }, each '' when the desk has no good guess.
 *  mine: this computer's own zone; it wins when it is one of the country's zones. */
export function usualFor(country, mine = '') {
  const c = String(country || '').toUpperCase();
  let zones = [];
  try { const l = new Intl.Locale('und-' + c); zones = (l.getTimeZones?.() || l.timeZones || []).map(z => NEW_NAME[z] || z); } catch {}
  const here = NEW_NAME[mine] || mine;
  const timeZone = zones.includes(here) ? here : MAIN_ZONE[c] || zones[0] || '';
  return { currency: CURRENCY[c] || '', timeZone };
}
