// Search health: which engines answered today, counted per day in the owner's zone (kv 'search.today'), and when the
// engines that need no key answer too little, the three steps to a free search key of the owner's choosing.

/** The day of `at` in the zone, as 2026-12-10; an unknown zone falls back to the PC's own. */
export function dayIn(zone, at = Date.now()) {
  const f = (tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
  try { return f(zone || undefined); } catch { return f(undefined); }
}

const ZERO = () => ({ asked: 0, answered: 0, results: 0, botCheck: 0, failed: 0 });
const isBotCheck = (a) => /bot check/i.test(String(a.note || ''));

/** The tally `prev` with one search's attempts added; a tally of another day starts again at nothing. */
export function addAttempts(prev, attempts, day) {
  const t = prev && prev.day === day ? { day, byProvider: { ...prev.byProvider } } : { day, byProvider: {} };
  for (const a of attempts || []) {
    if (!a || a.notTried || !a.provider) continue;
    const c = { ...ZERO(), ...(t.byProvider[a.provider] || {}) };
    c.asked++;
    if (a.ok) { c.answered++; c.results += Number(a.n) || 0; } else if (isBotCheck(a)) c.botCheck++; else c.failed++;
    t.byProvider[a.provider] = c;
  }
  return t;
}

/** Today's tally (nothing when it is of another day), with the sum over every engine. */
export function todayOf(saved, day) {
  const byProvider = saved && saved.day === day ? saved.byProvider || {} : {};
  const total = ZERO();
  for (const c of Object.values(byProvider)) for (const k of Object.keys(total)) total[k] += Number(c[k]) || 0;
  return { day, byProvider, total };
}

/** Keyless search is thin today: the engines that need no key answered fewer than half of at least two asks, or met a
 *  bot check three times, and no keyed service answered today. kinds: provider id -> 'keyless' | 'sidecar' | 'keyed'. */
export function thin(today, kinds) {
  const by = today?.byProvider || {};
  const free = ZERO(); let keyedAnswered = 0;
  for (const [id, c] of Object.entries(by)) {
    if (kinds[id] === 'keyed') { keyedAnswered += Number(c.answered) || 0; continue; }
    for (const k of Object.keys(free)) free[k] += Number(c[k]) || 0;
  }
  if (keyedAnswered > 0) return false;
  return (free.asked >= 2 && free.answered * 2 < free.asked) || free.botCheck >= 3;
}

/** The order the guide offers the search services in: monthly free plans first, then sign-up credits. */
export const GUIDE_ORDER = ['brave', 'tavily', 'serper', 'exa', 'jina'];

/** The search services the guide offers, from the core's service list: name, own free note, sign-up page, and the id
 *  (never the value) of a key already added, for Try it. */
export function guideServices(list) {
  const rows = (list || []).filter((s) => s && s.kind === 'search' && s.built !== false && GUIDE_ORDER.includes(s.id));
  rows.sort((a, b) => GUIDE_ORDER.indexOf(a.id) - GUIDE_ORDER.indexOf(b.id));
  return rows.map((s) => { const k = (s.keys || []).find((x) => x.enabled) || null;
    return { id: s.id, name: s.name, free: s.free || null, spends: s.spends || null, signup: /^https:\/\//.test(String(s.signup || '')) ? s.signup : null, keyId: k ? k.id : null }; });
}
