// The online-review yes, under a second read that was not made because only an online model can read changes. One row,
// shaped like the confirm of Change this part (app/ui/part-change.js): what is sent (the server's own "sends" line), each
// service by name with its hosts, Yes (posts the services and hosts exactly as shown) and Take back (withdraws every yes).
// This row only stores the owner's yes through his own route: nothing is sent from here, and the next change is read.
// Owner only (the routes answer 403 to anyone else); hidden on a 404, a 403 or when no online service is listed.

const BASE = '/api/m/files';
export const ONLINE_ONLY = /^Not read: a second model reads changes after you say yes/;
/** Is this review waiting for the owner's online yes? */
export const needsYes = (review) => !!review && typeof review.notRead === 'string' && ONLINE_ONLY.test(review.notRead);

/** The row for a review (the card's payload.review), or null when the review does not wait for the online yes. */
export function reviewRow(ui, review) {
  if (!needsYes(review)) return null;
  const { h, btn, api, toast } = ui;
  const el = h('div', { class: 'stack fx-review-yes', dataset: { apd: 'review-yes' }, hidden: true });
  el.style.marginTop = '10px';   // a gap under the "Not read" line it sits below
  let to = [];
  const busy = (on) => el.querySelectorAll('button').forEach((b) => { b.disabled = on; });
  const yes = async () => {
    busy(true);
    // "kept" is what the server stored (it keeps a service only with a host it still uses), never assumed
    try { const r = await api(`${BASE}/review-yes`, { body: { providers: to.map((s) => s.provider), hosts: Object.fromEntries(to.map((s) => [s.provider, s.hosts])) } }); const kept = Array.isArray(r?.providers) ? r.providers : []; to = to.map((s) => ({ ...s, yes: kept.includes(s.provider) })); draw(); }
    catch (x) { toast(x.message, 'err'); busy(false); }
  };
  const back = async () => {
    busy(true);
    try { const r = await api(`${BASE}/review-yes`, { method: 'DELETE' }); toast(r?.had === false ? 'Nothing to take back.' : 'Taken back. The next change asks first.', 'ok'); to = to.map((s) => ({ ...s, yes: false })); draw(); }
    catch (x) { toast(x.message, 'err'); busy(false); }
  };
  let sends = '';
  function draw() {
    const all = to.every((s) => s.yes);
    const where = to.map((s) => s.name + ' (' + s.hosts.join(', ') + ')');
    el.replaceChildren(
      h('p', { class: 'sub' }, sends),
      h('p', { class: 'sub' }, 'Goes to ' + where.join(', ')),
      h('p', { class: 'sub', role: 'status' }, all ? 'Yes kept. The next change is read.' : 'Your yes stays for these services and hosts. Take back any time.'),
      h('div', { class: 'row' }, all ? null : btn([ui.icon?.('check'), 'Yes, from now on'], { kind: 'sm', onClick: () => void yes() }),
        btn([ui.icon?.('close'), 'Take back'], { kind: 'ghost sm', title: 'Take back the yes for online models', onClick: () => void back() })));
    el.hidden = false;
  }
  (async () => {
    let d; try { d = await api(`${BASE}/review/online`); } catch { return; }   // 404 (Files off or an older desk), 403 (not the owner): stays hidden
    // a service with no hosts cannot hold a yes (the yes is bound to hosts he saw): it is not offered
    to = Array.isArray(d?.to) ? d.to.filter((s) => s && s.provider && s.name && Array.isArray(s.hosts) && s.hosts.length) : [];
    sends = String(d?.sends || '');
    if (to.length && sends) draw();
  })();
  return el;
}
