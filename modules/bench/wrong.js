// "What went wrong": once a day, Bench reads the desk's own records since its last look (at most 7 days back), groups what
// went wrong by kind, and for the three largest kinds asks one model what happened, the likely cause and one lesson. The
// kinds come from the desk's own records only (status and outcome fields, error codes, tool names, the desk's own lines),
// never from the owner's words. A lesson is a Bench item; nothing changes until the owner presses Keep.
import { FAILURE_LINES, CALL_LINES } from '../../app/core/model-door.js';
import { zoneTime, zoneDay } from './extras.js';

export const WRONG_KINDS = Object.freeze({
  model_timeout: 'A model did not answer in time',
  model_busy: 'A free model host was busy',
  model_refused: 'A model provider refused the request',
  model_unreachable: 'A model could not be reached',
  model_failed: 'A model call failed for another reason',
  empty_answer: 'A model gave an empty or unusable answer',
  tool_failed: 'A tool was refused or failed',
  not_found: 'A file or folder was not found',
  promised: 'A step was promised and did not follow',
  unfinished: 'A reply or a task did not finish what it was asked',
  stopped: 'Something was stopped by you',
  closed: 'Work was cut off when the desk closed',
  download_failed: 'A download failed',
});
export const REVIEW_DAYS = 7;
const DAY = 24 * 3600000;

/** The model door's failure codes (FAILURE_LINES keys) as kinds. */
const BY_CODE = { timeout: 'model_timeout', busy: 'model_busy', refused: 'model_refused', no_credit: 'model_refused', not_online: 'model_unreachable', no_answer: 'model_unreachable', broke: 'model_unreachable', offline: 'model_unreachable', not_available: 'model_unreachable', provider_fault: 'model_failed', not_found: 'model_failed', failed: 'model_failed', too_long: 'model_failed', halted: 'stopped', stopped: 'stopped' };
/** The model door's lines for a whole call that no model took (its own CALL_LINES), each as the kind of its code. */
export const CALL_LINE_KIND = Object.fromEntries(Object.entries(CALL_LINES).map(([code, line]) => [line, BY_CODE[code] || 'model_failed']));
/** The desk's own lines, word for word, as kinds: the model door's failure lines and the Files module's "not there" lines. */
const LINE_KIND = new Map([...Object.entries(FAILURE_LINES).map(([code, line]) => [line, BY_CODE[code] || 'model_failed']), ...Object.entries(CALL_LINE_KIND),
  ...['Nothing is there.', 'Nothing is there. It may have moved.', 'That folder is not there.', 'The folder it goes in is not there.', 'That item is no longer in the Bin.'].map((l) => [l, 'not_found'])]);
const lineKind = (line) => LINE_KIND.get(String(line || '').trim()) || null;
/** A row of the model-call log: the door writes "No answer within N seconds: ..." for a wait that ran out, and
 *  "HTTP <status> ..." for a provider's answer; the status code decides, never the provider's words after it. */
export function callKind(error) {
  const e = String(error || '');
  if (e.startsWith('No answer within ')) return 'model_timeout';
  const m = /^HTTP (\d{3})\b/.exec(e);
  if (m) { const s = Number(m[1]); return s === 429 || s === 503 || s === 529 ? 'model_busy' : s === 401 || s === 402 || s === 403 ? 'model_refused' : s === 408 ? 'model_timeout' : 'model_failed'; }
  return lineKind(e) || 'model_failed';
}

const clip = (v, n) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; };
const toolWords = (t) => String(t || 'a tool').replace(/_/g, ' ');
const ms = (iso) => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? t : null; };
const most = (xs) => { const n = new Map(); for (const x of xs) n.set(x, (n.get(x) || 0) + 1); return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null; };
/** A model's name when the desk's own label is not given: the kind of place only, never the model's id. */
export const plainLabel = (provider) => provider === 'llama' ? 'the local model on this PC' : provider === 'ollama' ? 'Ollama on this PC' : 'an online model';
/** A task's reply and its job end within this many milliseconds of each other. */
const JOB_SLACK_MS = 5000;
const jobPlace = (j) => j.chatId ? `chat/${j.chatId}` : /^playbooks\./.test(j.kind || '') ? 'playbooks' : /^flows\./.test(j.kind || '') ? 'flows' : 'tasks';
const jobWord = (j) => /^playbooks\./.test(j.kind || '') ? 'Playbook' : /^flows\.schedule/.test(j.kind || '') ? 'Schedule' : /^flows\./.test(j.kind || '') ? 'Chain' : 'Task';

/**
 * Every record of something that went wrong between since and until (ms), each { kind, at, title, line, go, detail }.
 * messages: Chat's messagesSince rows; jobs: the desk's jobs; calls: rows of the model-call log; downloads: failed downloads.
 * title and line are the desk's own words; detail (for the model only, never shown) may carry a provider's error, with the
 * model's own id put as its label. label(provider, model): the desk's display name of a model (the model door's).
 * One run is one record: a model call that a chat reply already accounts for, and a reply whose job is listed, are not
 * counted again.
 */
export function gatherWrong({ messages = [], jobs = [], calls = [], downloads = [] }, { since, until, label = plainLabel }) {
  const inside = (t) => t != null && t > since && t <= until;
  const out = [];
  // a task's or a schedule's own turn: the job that ran it is the record, so the same stop or failure is not counted twice
  const listed = jobs.filter((j) => !j.quiet && ['failed', 'stopped', 'interrupted'].includes(j.status));
  const jobIds = new Set(listed.map((j) => j.id));
  // a task's turn that carries no jobOf: the job ran in that chat (its own, or its agent's direct chat) and ended within seconds of the reply
  const ranAsJob = (m, at) => listed.some((j) => (j.chatId || j.chat_id || ((j.agentId || j.agent_id) ? `dm-${j.agentId || j.agent_id}` : null)) === (m.chatId || m.chat_id) && Math.abs((ms(j.finished) ?? ms(j.updated) ?? Infinity) - at) <= JOB_SLACK_MS
    && (ms(j.created) == null || (ms(m.at) ?? at) >= ms(j.created) - JOB_SLACK_MS));
  // the model calls a reply already accounts for (its own attempts), in every reply, counted or not
  const accounted = new Set();
  for (const m of messages) {
    for (const id of Array.isArray(m.meta?.calls) ? m.meta.calls : []) if (id != null) accounted.add(Number(id));
    for (const a of Array.isArray(m.meta?.models) ? m.meta.models : []) if (a?.callId != null) accounted.add(Number(a.callId));
  }
  for (const m of messages) {
    if (m.role !== 'assistant' || m.meta?.posted || m.status === 'streaming') continue;
    const at = ms(m.updated) ?? ms(m.at); if (!inside(at)) continue;
    const go = m.chatId ? `chat/${m.chatId}` : 'chat';
    const steps = Array.isArray(m.meta?.steps) ? m.meta.steps : [];
    const bad = steps.filter((st) => st && (st.status === 'failed' || st.status === 'refused'));
    for (const st of bad) {
      const line = clip(st.error || (typeof st.result?.refused === 'string' ? `refused: ${st.result.refused}` : st.status === 'refused' ? 'refused' : 'it did not work'), 200);
      out.push({ kind: lineKind(st.error) === 'not_found' ? 'not_found' : 'tool_failed', at, title: `The tool "${toolWords(st.tool)}" in a chat reply`, line, go, detail: `tool ${st.tool}, ${st.status}` });
    }
    let kind = null; let line = '';
    if (m.status === 'stopped') { kind = 'stopped'; line = 'The reply was stopped.'; }
    else if (m.meta?.blocked) { kind = 'promised'; line = 'The reply said work was done that no tool did.'; }
    else if (m.status === 'error' && m.meta?.unusable) { kind = 'empty_answer'; line = 'The model gave an answer the desk could not use.'; }
    else if (m.status === 'error' && !bad.length) {
      const real = (Array.isArray(m.meta?.models) ? m.meta.models : []).filter((a) => a && !a.skipped && a.ok === false);
      const k = most(real.map((a) => BY_CODE[a.kind] || 'model_failed'));
      kind = k || (m.meta?.offline ? 'model_unreachable' : 'unfinished');
      line = clip(m.meta?.unfinished || (k ? `No model answered: ${WRONG_KINDS[k].toLowerCase()}.` : 'The reply ended with an error.'), 200);
    } else if (m.meta?.unfinished && !m.meta?.workDone && !bad.length) { kind = 'unfinished'; line = clip(m.meta.unfinished, 200); }
    if (kind && !(m.meta?.jobOf ? jobIds.has(m.meta.jobOf) : ranAsJob(m, at))) out.push({ kind, at, title: 'A chat reply', line, go, detail: m.meta?.unfinished ? clip(m.meta.unfinished, 200) : '' });
  }
  for (const j of jobs) {
    if (j.quiet || String(j.kind || '').startsWith('bench.')) continue;
    if (!['failed', 'stopped', 'interrupted'].includes(j.status)) continue;
    const at = ms(j.finished) ?? ms(j.updated); if (!inside(at)) continue;
    const kind = j.status === 'stopped' ? 'stopped' : j.status === 'interrupted' ? 'closed' : lineKind(j.error) || 'unfinished';
    const line = j.status === 'stopped' ? 'It was stopped.' : j.status === 'interrupted' ? 'The desk was closed while it ran.' : clip(j.error || 'It did not finish.', 200);
    out.push({ kind, at, title: `${jobWord(j)} "${clip(j.title, 80)}"`, line, go: jobPlace(j), detail: '' });
  }
  for (const c of calls) {
    if (c.ok || c.purpose === 'embed' || (c.id != null && accounted.has(Number(c.id)))) continue;
    const at = ms(c.at); if (!inside(at)) continue;
    const kind = callKind(c.error);
    const who = clip(label(c.provider, c.model) || plainLabel(c.provider), 60);
    const err = c.model ? String(c.error || '').split(c.model).join(who) : String(c.error || '');
    out.push({ kind, at, title: `A model call to ${who}`, line: `${WRONG_KINDS[kind]}.`, go: 'models', detail: `${who}: ${clip(err, 160)}` });
  }
  for (const d of downloads) {
    const at = ms(d.at); if (!inside(at)) continue;
    out.push({ kind: 'download_failed', at, title: `The download "${clip(d.title, 80)}"`, line: clip(d.reason || 'It did not finish.', 200), go: 'models', detail: '' });
  }
  return out;
}

/** Records grouped by kind, the largest first: { kind, words, count, last, examples (up to three, newest first) }. */
export function groupWrong(records) {
  const by = new Map();
  for (const r of records) { if (!by.has(r.kind)) by.set(r.kind, []); by.get(r.kind).push(r); }
  return [...by.entries()].map(([kind, list]) => {
    const sorted = [...list].sort((a, b) => b.at - a.at);
    return { kind, words: WRONG_KINDS[kind] || kind, count: list.length, last: sorted[0].at, examples: sorted.slice(0, 3), all: sorted };
  }).sort((a, b) => b.count - a.count || b.last - a.last);
}

/** The kinds a lesson is asked for: the three largest, leaving out what the owner stopped himself (he may stop work for any
 *  reason, so it is no mistake of the desk's to learn from; it is still counted and listed). */
export const lessonKinds = (groups) => groups.filter((g) => g.kind !== 'stopped').slice(0, 3);

const ASK_SYSTEM = 'You help a desk of AI agents learn from what went wrong in its own work. You get one kind of mistake from the desk\'s own records, how often it happened, and a few examples. For a business owner who is not technical, write in plain words: what happened (one sentence); the likely cause (one sentence, only what the records show; write "not clear from the records" when they do not show it); and ONE lesson: one instruction the agents or the owner can follow next time, under 25 words. No guesses about the owner. Reply with JSON only: {"happened": "...", "cause": "...", "lesson": "..."}';
export function wrongAsk(g, { sinceText, place }) {
  const ex = g.all.slice(0, 5).map((r, i) => `${i + 1}. ${zoneTime(r.at, place)}: ${r.title}: ${r.line}${r.detail ? ` (record: ${r.detail})` : ''}`).join('\n');
  return [{ role: 'system', content: ASK_SYSTEM }, { role: 'user', content: `Kind of mistake: ${g.words}.\nSeen ${g.count} ${g.count === 1 ? 'time' : 'times'} since ${sinceText}; the last at ${zoneTime(g.last, place)}.\nExamples from the desk's own records:\n${ex}` }];
}
const times = (n) => `${n} ${n === 1 ? 'time' : 'times'}`;
const exampleOut = (r, place) => ({ title: r.title, line: r.line, at: new Date(r.at).toISOString(), when: zoneTime(r.at, place), go: r.go });

/** The activity: b is the session helper (server.js). */
export async function wrong(b) {
  const now = b.now(); const tz = b.settings.get('timeZone'); const place = { timeZone: tz || undefined, locale: b.settings.get('locale') || undefined };
  const today = zoneDay(now, tz); const st = b.review.get();
  if (st.day === today) return { summary: 'Already looked at today. The next look is tomorrow.', skip: 'already looked at today' };
  const since = Math.max(ms(st.since) || 0, now - REVIEW_DAYS * DAY);
  const sinceText = zoneTime(since, place);
  const groups = groupWrong(gatherWrong(b.records(new Date(since).toISOString()), { since, until: now, label: b.modelLabel }));
  if (!groups.length) { b.review.set({ day: today, since: new Date(now).toISOString() }); return { summary: `Nothing went wrong in the desk's own records since ${sinceText}.` }; }
  // the three largest kinds: one model call each, in Bench's own model order and inside its budgets
  const told = new Map(); const notAsked = []; let stop = null;
  for (const g of lessonKinds(groups)) {
    if (stop) { notAsked.push(g.words); continue; }
    try {
      const r = await b.ask({ purpose: 'small', json: true, maxTokens: 500, messages: wrongAsk(g, { sinceText, place }) });
      const j = r.json && typeof r.json === 'object' ? r.json : {};
      const lesson = clip(j.lesson, 200); const happened = clip(j.happened, 300); const cause = clip(j.cause, 300);
      if (lesson.length >= 10 && happened && cause) told.set(g.kind, { lesson, happened, cause, by: r.label || '' });
      else notAsked.push(g.words);
    } catch (e) {
      if (e.code === 'aborted' || b.signal.aborted) throw e;
      if (['busy', 'nomodel', 'budget'].includes(e.code)) { b.note?.(e); stop = e; notAsked.push(g.words); continue; }
      throw e;
    }
  }
  const total = groups.reduce((a, g) => a + g.count, 0);
  const lines = groups.map((g) => `${g.words}: ${times(g.count)}, the last on ${zoneTime(g.last, place)}.`);
  const none = !told.size;
  const tail = none ? 'No model answered, so no cause or lesson was written.' : notAsked.length ? `No model answer was used for: ${notAsked.join('; ')}. No cause is given for those.` : '';
  b.item({ kind: 'wrong', title: `What went wrong since ${sinceText}: ${times(total)}, ${groups.length} ${groups.length === 1 ? 'kind' : 'kinds'}`,
    body: [...lines, ...(tail ? ['', tail] : [])].join('\n'), evidence: [], complete: true,
    data: { summary: true, groups: groups.map((g) => ({ kind: g.kind, words: g.words, count: g.count, last: new Date(g.last).toISOString(), when: zoneTime(g.last, place), examples: g.examples.map((r) => exampleOut(r, place)) })), noModel: none } });
  for (const g of lessonKinds(groups)) {
    const t = told.get(g.kind); if (!t) continue;
    b.item({ kind: 'wrong', title: t.lesson,
      body: [`${g.words}: ${times(g.count)}, the last on ${zoneTime(g.last, place)}.`, `What happened: ${t.happened}`, `Likely cause: ${t.cause}`, `Lesson: ${t.lesson}`, ...(t.by ? [`Written by ${t.by}.`] : [])].join('\n'),
      evidence: [], complete: false, data: { text: t.lesson, kindOf: g.kind, count: g.count, examples: g.examples.map((r) => exampleOut(r, place)) } });
  }
  b.review.set({ day: today, since: new Date(now).toISOString() });
  return { summary: `${times(total)} in ${groups.length} ${groups.length === 1 ? 'kind' : 'kinds'} since ${sinceText}; ${told.size} ${told.size === 1 ? 'lesson' : 'lessons'} proposed${none ? '; no model answered' : ''}.` };
}
