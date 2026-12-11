// Page scripts for the agent's browser: snapshotScript, scrollScript, pageTextScript.
// Each function is passed to page.evaluate, so it must be self-contained (no imports, no outer variables).
// The ref attribute is renamed to data-apd-ref.
export function snapshotScript({ start, cap }) {
  const SEL = [
    'a[href]', 'button', 'input', 'select', 'textarea', 'summary',
    '[role="button"]', '[role="link"]', '[role="checkbox"]', '[role="radio"]', '[role="tab"]',
    '[role="menuitem"]', '[role="option"]', '[role="switch"]', '[role="combobox"]', '[role="textbox"]',
    '[role="searchbox"]', '[role="slider"]', '[role="spinbutton"]', '[contenteditable=""]', '[contenteditable="true"]',
  ].join(',');
  const clean = (s, max) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, max);
  const textOf = (el) => clean(el.innerText || el.textContent || '', 120);
  function roleOf(el) {
    const explicit = clean(el.getAttribute('role'), 40).split(' ')[0];
    if (explicit) return explicit;
    const tag = el.tagName.toLowerCase();
    if (tag === 'a') return 'link';
    if (tag === 'button' || tag === 'summary') return 'button';
    if (tag === 'textarea') return 'textbox';
    if (tag === 'select') return el.multiple || el.size > 1 ? 'listbox' : 'combobox';
    if (tag === 'input') {
      const t = (el.getAttribute('type') || 'text').toLowerCase();
      if (['button', 'submit', 'reset', 'image'].includes(t)) return 'button';
      if (t === 'checkbox') return 'checkbox';
      if (t === 'radio') return 'radio';
      if (t === 'range') return 'slider';
      if (t === 'number') return 'spinbutton';
      if (t === 'search') return 'searchbox';
      return 'textbox';
    }
    if (el.isContentEditable) return 'textbox';
    return 'generic';
  }
  function labelOf(el) {
    const ids = clean(el.getAttribute('aria-labelledby'), 200);
    if (ids) {
      const scope = el.getRootNode && el.getRootNode().getElementById ? el.getRootNode() : el.ownerDocument;
      const t = ids.split(' ').map((id) => scope.getElementById(id)).filter(Boolean).map(textOf).join(' ');
      if (t) return clean(t, 120);
    }
    const aria = clean(el.getAttribute('aria-label'), 120);
    if (aria) return aria;
    if (el.labels && el.labels.length) {
      const t = [...el.labels].map(textOf).join(' ');
      if (t) return clean(t, 120);
    }
    return '';
  }
  function nameOf(el, role) {
    const label = labelOf(el);
    if (label) return label;
    const tag = el.tagName.toLowerCase();
    if (tag === 'input') {
      const t = (el.getAttribute('type') || 'text').toLowerCase();
      if (['button', 'submit', 'reset'].includes(t)) return clean(el.value || (t === 'submit' ? 'Submit' : t === 'reset' ? 'Reset' : ''), 120);
      if (t === 'image') return clean(el.getAttribute('alt') || 'Submit', 120);
    }
    if (['link', 'button', 'tab', 'menuitem', 'option', 'checkbox', 'radio', 'switch', 'generic'].includes(role)) {
      const t = textOf(el);
      if (t) return t;
      const img = el.querySelector && el.querySelector('img[alt]');
      if (img) return clean(img.getAttribute('alt'), 120);
    }
    return clean(el.getAttribute('placeholder') || el.getAttribute('title') || '', 120);
  }
  function visible(el) {
    if (el.closest('[aria-hidden="true"], [inert]')) return false;
    if (el.tagName === 'INPUT' && (el.type || '').toLowerCase() === 'hidden') return false;
    const style = (el.ownerDocument.defaultView || window).getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none') return false;
    return el.getClientRects().length > 0;
  }
  let next = Number(start) || 0;
  let nextFrame = 0;
  const rows = [];
  const vh = window.innerHeight;
  // Same-site frames (the ones this page can reach) and open shadow roots are walked in page order with the same
  // numbering; a frame from another site is one line with its host and is not entered.
  function frameHost(f) { try { return new URL(f.src || f.getAttribute('src') || 'about:blank', location.href).hostname; } catch { return ''; } }
  function walk(root, path, dx, dy) {
    const all = root.querySelectorAll('*');
    for (const el of all) {
      if (rows.length >= cap) return;
      if (el.shadowRoot) walk(el.shadowRoot, path, dx, dy);
      const tag = el.tagName.toLowerCase();
      if (tag === 'iframe' || tag === 'frame') {
        if (!visible(el)) continue;
        let doc = null; try { doc = el.contentDocument; } catch {}
        let fid = el.getAttribute('data-apd-frame');
        if (!fid) { nextFrame += 1; fid = 'f' + nextFrame + '-' + Math.random().toString(36).slice(2, 6); el.setAttribute('data-apd-frame', fid); }
        if (doc && doc.documentElement) { const r = el.getBoundingClientRect(); walk(doc, [...path, fid], dx + r.left, dy + r.top); }
        else rows.push({ ref: null, role: 'frame', name: frameHost(el), tag, crossSite: true, inView: true, frame: path.length ? path : undefined });
        continue;
      }
      if (!el.matches(SEL)) continue;
      if (!visible(el)) continue;
      let ref = el.getAttribute('data-apd-ref');
      if (!ref) {
        next += 1;
        ref = `e${next}`;
        el.setAttribute('data-apd-ref', ref);
      }
      const role = roleOf(el);
      const rect = el.getBoundingClientRect();
      const row = {
        ref,
        role,
        name: nameOf(el, role),
        tag,
        type: el.getAttribute('type') ? String(el.getAttribute('type')).toLowerCase() : null,
        nameAttr: el.getAttribute('name') || null,
        id: el.id || null,
        autocomplete: el.getAttribute('autocomplete') || null,
        label: labelOf(el) || null,
        placeholder: el.getAttribute('placeholder') || null,
        editable: el.isContentEditable || undefined,
        disabled: el.disabled === true || el.getAttribute('aria-disabled') === 'true' || undefined,
        inView: rect.bottom + dy > 0 && rect.top + dy < vh,
      };
      if (path.length) row.frame = path;
      if (root.host) row.shadow = true;
      if (tag === 'a') row.href = String(el.href || '').slice(0, 300);
      if (role === 'checkbox' || role === 'radio' || role === 'switch') {
        row.checked = el.checked === true || el.getAttribute('aria-checked') === 'true';
      }
      if (tag === 'select') {
        const opts = [...el.options];
        row.options = opts.slice(0, 40).map((o) => clean(o.label || o.text, 80));
        const sel = opts.filter((o) => o.selected).map((o) => clean(o.label || o.text, 80));
        if (sel.length) row.selected = sel.join(', ');
      }
      rows.push(row);
    }
  }
  walk(document, [], 0, 0);
  return {
    url: location.href,
    title: document.title,
    rows,
    next,
    scroll: { y: Math.round(window.scrollY), height: Math.round(document.documentElement.scrollHeight), view: vh },
  };
}

export function scrollScript(direction) {
  const step = Math.round(window.innerHeight * 0.8) * (direction === 'up' ? -1 : 1);
  window.scrollBy(0, step);
  const max = document.documentElement.scrollHeight - window.innerHeight;
  return { y: Math.round(window.scrollY), atTop: window.scrollY <= 0, atBottom: window.scrollY >= max - 2 };
}

export function pageTextScript(cap) {
  return String(document.body ? document.body.innerText : '').replace(/\n{3,}/g, '\n\n').slice(0, cap);
}

/** What the page itself shows, for the checks in page-check.js: its title, the start of its markup and its size, the
 *  whole body's text (capped; for the trap check only, never sent to a model), and whether it wrote to the clipboard or
 *  asked for a passkey (set by watchScript). */
export function pageFactsScript() {
  const html = document.documentElement ? document.documentElement.outerHTML : '';
  const bodyText = String(document.body ? document.body.innerText : '').replace(/\s+/g, ' ').slice(0, 20000);
  return { title: document.title, html: html.slice(0, 60000), size: html.length, bodyText, clip: window.__apdClip === true, passkey: window.__apdPasskey === true };
}

/** Runs in every page before its own scripts: notes a write to the clipboard, and refuses a passkey or system sign-in
 *  request, which the live view cannot show. */
export function watchScript() {
  try {
    const mark = () => { window.__apdClip = true; };
    const c = navigator.clipboard;
    if (c) for (const k of ['writeText', 'write']) { const f = c[k]; if (typeof f === 'function') c[k] = function (...a) { mark(); return f.apply(this, a); }; }
    const ex = document.execCommand;
    if (typeof ex === 'function') document.execCommand = function (cmd, ...a) { if (/^(copy|cut)$/i.test(String(cmd))) mark(); return ex.call(this, cmd, ...a); };
    document.addEventListener('copy', mark, true);
    const cr = navigator.credentials;
    if (cr) for (const k of ['get', 'create']) {
      const f = cr[k]; if (typeof f !== 'function') continue;
      cr[k] = function (opts, ...a) {
        if (opts && opts.publicKey) { window.__apdPasskey = true; return Promise.reject(new DOMException('The desk does not answer passkey requests.', 'NotAllowedError')); }
        return f.call(this, opts, ...a);
      };
    }
  } catch {}
}

/** The sign-in fields of this page (the main page, its open shadow parts and frames it can reach): the first visible
 *  password field and the text or e-mail field before it, and where its form sends.
 *  -> { user: ref|null, pass: ref|null, framePath, action } with refs from snapshotScript. */
export function loginFieldsScript() {
  const vis = (el) => { const st = (el.ownerDocument.defaultView || window).getComputedStyle(el); return st.visibility !== 'hidden' && st.display !== 'none' && el.getClientRects().length > 0; };
  // inputs of a root in page order, open shadow roots included (the snapshot walks them the same way)
  const inputs = (root, out = []) => { for (const el of root.querySelectorAll('*')) { if (el.tagName === 'INPUT') out.push(el); if (el.shadowRoot) inputs(el.shadowRoot, out); } return out; };
  function look(doc, path) {
    const all = inputs(doc);
    const pass = all.find(i => (i.getAttribute('type') || '').toLowerCase() === 'password' && vis(i));
    if (pass) {
      const fields = (pass.form ? [...pass.form.querySelectorAll('input')] : inputs(pass.getRootNode())).filter(vis);
      const before = fields.slice(0, fields.indexOf(pass)).filter(i => /^(text|email|tel|)$/i.test(i.getAttribute('type') || ''));
      const user = before[before.length - 1] || null;
      // Enter sends the form through its first submit button, whose own formaction wins over the form's
      const btn = pass.form ? pass.form.querySelector('button:not([type]), button[type="submit"], input[type="submit"]') : null;
      const action = pass.form ? String((btn && btn.hasAttribute('formaction') ? btn.formAction : pass.form.action) || '') : '';
      return { found: true, user: user ? user.getAttribute('data-apd-ref') : null, pass: pass.getAttribute('data-apd-ref'), framePath: path, action };
    }
    for (const f of doc.querySelectorAll('iframe[data-apd-frame], frame[data-apd-frame]')) {
      let d = null; try { d = f.contentDocument; } catch {}
      if (d) { const r = look(d, [...path, f.getAttribute('data-apd-frame')]); if (r.found) return r; }
    }
    return { found: false, user: null, pass: null, framePath: path, action: '' };
  }
  return look(document, []);
}
