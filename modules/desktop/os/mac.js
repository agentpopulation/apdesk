// Desktop helper for macOS: JXA, run as `osascript -l JavaScript mac.js`. It reads the window through System Events and
// acts on elements (AXPress, setting AXValue); keystrokes only for the allowed keys and for typing where the value
// cannot be set. One JSON line in: { id, verb, args: base64(UTF-8 JSON) }. One JSON line out: { id, b64: base64(UTF-8
// JSON of { ok, code?, state, windows? | tree? }) }. Verbs: windows, tree, act, key, state, release, front.
// Every act and key call checks the binding (window number + pid + exe path + launch time) against the front window
// right before and right after each keystroke call: any mismatch is 'moved'. A secure input field is reported and never
// typed in. Typed text is never echoed back. No clipboard, no shell, no network. Exits on stdin EOF and when
// APD_HELPER_MS runs out. Plain script (no import or export) so that `node --check` parses it too.

const MAXN = 400;
const MAXD = 20;
const CHUNK = 8;
const PRESS = 'AXPress';
const SECURE = 'AXSecureTextField';
const CODES = {
  tab: 48, enter: 36, esc: 53, backspace: 51, delete: 117, home: 115, end: 119, pgup: 116, pgdn: 121,
  left: 123, right: 124, down: 125, up: 126, space: 49,
  f1: 122, f2: 120, f3: 99, f4: 118, f5: 96, f6: 97, f7: 98, f8: 100, f9: 101, f10: 109, f11: 103, f12: 111,
};
const ALIAS = { escape: 'esc', return: 'enter', del: 'delete', back: 'backspace', pageup: 'pgup', pagedown: 'pgdn',
  arrowleft: 'left', arrowright: 'right', arrowup: 'up', arrowdown: 'down', control: 'ctrl', command: 'cmd', option: 'alt', opt: 'alt' };
const MODS = { cmd: 'command down', ctrl: 'control down', alt: 'option down', shift: 'shift down' };
// Never pressed: paste and the clipboard keys.
const NEVER = ['cmd+v', 'cmd+c', 'cmd+x', 'ctrl+v', 'shift+insert'];
const MODIFIER_CODES = [55, 54, 56, 60, 58, 61, 59, 62, 63];

let se = null;
let refs = {};
let count = 0;
let access = false;

const fail = (code) => ({ ok: false, code });
const done = () => ({ ok: true });
const clip = (s, n) => String(s == null ? '' : s).slice(0, n);
function get(el, prop) { try { return el[prop](); } catch (e) { return null; } }
function many(coll, prop) { try { const v = coll[prop](); return Array.isArray(v) ? v : []; } catch (e) { return []; } }

function toB64(s) { return $(s).dataUsingEncoding($.NSUTF8StringEncoding).base64EncodedStringWithOptions(0).js; }
function fromB64(s) {
  const d = $.NSData.alloc.initWithBase64EncodedStringOptions(String(s || ''), 0);
  return d.isNil() ? '' : $.NSString.alloc.initWithDataEncoding(d, $.NSUTF8StringEncoding).js;
}

// On-screen normal windows, front to back, as CoreGraphics lists them (no Screen Recording needed for these fields).
function cgList() {
  const ref = $.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly | $.kCGWindowListExcludeDesktopElements, $.kCGNullWindowID);
  const list = ObjC.deepUnwrap(ObjC.castRefToObject(ref)) || [];
  return list.filter((w) => w.kCGWindowLayer === 0 && w.kCGWindowNumber);
}
function frontProc() { const p = se.processes.whose({ frontmost: true })(); return p.length ? p[0] : null; }
function procFor(pid) { const p = se.processes.whose({ unixId: pid })(); return p.length ? p[0] : null; }
function appInfo(pid) {
  const a = $.NSRunningApplication.runningApplicationWithProcessIdentifier(pid);
  if (a.isNil()) return null;
  const url = a.executableURL;
  const at = a.launchDate;
  return { exe: url.isNil() ? null : url.path.js, started: at.isNil() ? null : String(Math.round(at.timeIntervalSince1970 * 1000)) };
}
const near = (a, b) => Math.abs(Number(a) - Number(b)) <= 1;
// The System Events window of a CoreGraphics window: same process, same place, same size.
function axWindow(proc, cg) {
  const b = cg.kCGWindowBounds || {};
  const pos = many(proc.windows, 'position');
  const size = many(proc.windows, 'size');
  for (let i = 0; i < pos.length; i++) {
    if (pos[i] && size[i] && near(pos[i][0], b.X) && near(pos[i][1], b.Y) && near(size[i][0], b.Width) && near(size[i][1], b.Height)) return proc.windows[i];
  }
  return null;
}

function bindOf(a) {
  const w = a && a.win;
  if (!w || w.handle == null || w.pid == null || !w.exe || w.started == null) return null;
  return { handle: Number(w.handle), pid: Number(w.pid), exe: String(w.exe), started: String(w.started) };
}
// The bound window is the front window now: front process, its front window, its exe path and launch time.
function matches(b) {
  const p = frontProc();
  if (!p || p.unixId() !== b.pid) return false;
  const cg = cgList().find((w) => w.kCGWindowOwnerPID === b.pid);
  if (!cg || cg.kCGWindowNumber !== b.handle) return false;
  const info = appInfo(b.pid);
  return !!info && info.exe === b.exe && info.started === b.started;
}
function secureInput() { try { return !!$.IsSecureEventInputEnabled(); } catch (e) { return false; } }
function focusOf(proc) { try { return proc.attributes.byName('AXFocusedUIElement').value(); } catch (e) { return null; } }
// The process that holds key focus for the whole system (a launcher such as Spotlight takes it without becoming the
// front app), or null when it cannot be read.
function focusPid() {
  try {
    const el = Ref();
    if ($.AXUIElementCopyAttributeValue($.AXUIElementCreateSystemWide(), $('AXFocusedUIElement'), el) !== 0) return null;
    const pid = Ref();
    if ($.AXUIElementGetPid(el[0], pid) !== 0) return null;
    return Number(pid[0]);
  } catch (e) { return null; }
}
const nameOf = (el) => clip(get(el, 'name') || get(el, 'description'), 200);

function state() {
  const s = { handle: null, pid: null, exe: null, started: null, class: '', title: '', focused: null, isPassword: false, secure: false, locked: false, unreadable: false };
  try {
    const d = ObjC.deepUnwrap(ObjC.castRefToObject($.CGSessionCopyCurrentDictionary()));
    s.locked = !d || !!d.CGSSessionScreenIsLocked || d.kCGSSessionOnConsoleKey === false;
  } catch (e) { s.unreadable = true; }
  s.secure = secureInput();
  const proc = frontProc();
  if (!proc) { s.unreadable = true; return s; }
  s.pid = proc.unixId();
  const info = appInfo(s.pid);
  if (!info || !info.exe) s.unreadable = true; else { s.exe = info.exe; s.started = info.started; }
  const cg = cgList().find((w) => w.kCGWindowOwnerPID === s.pid);
  if (!cg) s.unreadable = true;
  else {
    s.handle = cg.kCGWindowNumber;
    const win = axWindow(proc, cg);
    s.title = clip(win ? get(win, 'name') : '', 200);
  }
  const f = focusOf(proc);
  if (f) {
    const role = get(f, 'role');
    const sub = get(f, 'subrole');
    s.isPassword = sub === SECURE || role === SECURE;
    // secure here is the element's own subrole; s.secure is system-wide (any app can turn it on)
    s.focused = { role: s.isPassword ? SECURE : clip(role, 60), name: clip(get(f, 'name') || get(f, 'description'), 120), isPassword: s.isPassword, secure: s.isPassword };
  }
  return s;
}

function windows() {
  const p = frontProc();
  const frontPid = p ? p.unixId() : null;
  const firstOf = {};
  const apps = {};
  const out = [];
  for (const w of cgList()) {
    const pid = w.kCGWindowOwnerPID;
    if (!(pid in apps)) {
      const proc = procFor(pid);
      apps[pid] = { info: appInfo(pid), proc: proc };
    }
    const app = apps[pid];
    if (!app.info || !app.info.exe || !app.proc) continue;
    const win = axWindow(app.proc, w);
    if (!win) continue;
    const front = pid === frontPid && !(pid in firstOf);
    firstOf[pid] = true;
    out.push({ handle: w.kCGWindowNumber, pid: pid, exe: app.info.exe, started: app.info.started, class: '', title: clip(get(win, 'name'), 200), foreground: front });
  }
  return { ok: true, windows: out };
}

function actsFor(role) {
  const a = [];
  if (/^AX(Button|CheckBox|RadioButton|MenuItem|MenuButton|PopUpButton|Link|Cell|Row|Tab|DisclosureTriangle|MenuBarItem)$/.test(role)) a.push('click');
  if (/^AX(TextField|TextArea|ComboBox|SearchField)$/.test(role)) { a.push('set'); a.push('type'); }
  if (/^AX(ScrollArea|Table|Outline|List)$/.test(role)) a.push('scroll');
  return a;
}

function walk(el, me, depth, ref) {
  count++;
  refs[ref] = { role: me.role, name: me.name };
  const node = { ref: ref, role: me.role, name: me.name, enabled: me.enabled !== false, password: me.password, acts: actsFor(me.role), children: [] };
  if (!me.password && me.value != null && typeof me.value !== 'object') node.value = clip(me.value, 200);
  if (depth >= MAXD || count >= MAXN) return node;
  const kids = el.uiElements;
  const roles = many(kids, 'role');
  if (!roles.length) return node;
  const subs = many(kids, 'subrole');
  const names = many(kids, 'name');
  const descs = many(kids, 'description');
  const values = many(kids, 'value');
  const enabled = many(kids, 'enabled');
  for (let i = 0; i < roles.length && count < MAXN; i++) {
    const secure = subs[i] === SECURE || roles[i] === SECURE;
    const kid = { role: secure ? SECURE : String(roles[i] || ''), name: clip(names[i] || descs[i], 200), value: secure ? null : values[i], enabled: enabled[i], password: secure };
    node.children.push(walk(kids[i], kid, depth + 1, ref + '.' + i));
  }
  return node;
}

// The bound window as System Events sees it now, or a code.
function boundWindow(b) {
  const info = appInfo(b.pid);
  if (!info || info.exe !== b.exe || info.started !== b.started) return 'moved';
  const cg = cgList().find((w) => w.kCGWindowNumber === b.handle);
  if (!cg) return 'closed';
  if (cg.kCGWindowOwnerPID !== b.pid) return 'moved';
  const proc = procFor(b.pid);
  const win = proc && axWindow(proc, cg);
  return win || 'unreadable';
}

function tree(a) {
  const b = bindOf(a);
  if (!b) return fail('args');
  const win = boundWindow(b);
  if (typeof win === 'string') return fail(win);
  refs = {};
  count = 0;
  const me = { role: 'AXWindow', name: clip(get(win, 'name'), 200), enabled: true, password: false };
  return { ok: true, tree: walk(win, me, 0, 'w') };
}

function resolve(win, ref) {
  const parts = String(ref == null ? '' : ref).split('.');
  if (parts[0] !== 'w') return null;
  let el = win;
  for (const p of parts.slice(1)) {
    if (!/^\d+$/.test(p)) return null;
    el = el.uiElements[Number(p)];
  }
  return el;
}

function typeText(b, el, text) {
  const chars = Array.from(text);
  const role = get(el, 'role');
  for (let i = 0; i < chars.length; i += CHUNK) {
    if (!matches(b)) return fail('moved');
    if (secureInput()) return fail('password');
    if (focusPid() !== b.pid) return fail('moved');
    const f = focusOf(frontProc());
    if (!f || get(f, 'subrole') === SECURE || get(f, 'role') !== role) return fail('moved');
    se.keystroke(chars.slice(i, i + CHUNK).join(''));
    if (!matches(b)) return fail('moved');
    delay(0.015);
  }
  return done();
}

function scroll(el, dir) {
  const names = many(el.actions, 'name');
  const want = { up: 'AXScrollUpByPage', down: 'AXScrollDownByPage', left: 'AXScrollLeftByPage', right: 'AXScrollRightByPage' }[dir] || 'AXScrollDownByPage';
  if (names.indexOf(want) >= 0) { el.actions.byName(want).perform(); return done(); }
  const vertical = dir !== 'left' && dir !== 'right';
  const bars = el.scrollBars;
  const orient = many(bars, 'orientation');
  for (let i = 0; i < orient.length; i++) {
    if ((orient[i] === 'AXVerticalOrientation') !== vertical) continue;
    const now = Number(get(bars[i], 'value')) || 0;
    const step = dir === 'up' || dir === 'left' ? -0.25 : 0.25;
    bars[i].value = Math.min(1, Math.max(0, now + step));
    return done();
  }
  if (names.indexOf('AXScrollToVisible') >= 0) { el.actions.byName('AXScrollToVisible').perform(); return done(); }
  return fail('unsupported');
}

function act(a) {
  const b = bindOf(a);
  if (!b) return fail('args');
  if (!matches(b)) return fail('moved');
  const win = boundWindow(b);
  if (typeof win === 'string') return fail(win);
  const seen = refs[String(a.ref)];
  const el = seen ? resolve(win, a.ref) : null;
  if (!el) return fail('stale');
  const role = get(el, 'role');
  const sub = get(el, 'subrole');
  if (role == null) return fail('stale');
  if (role === SECURE || sub === SECURE) return fail('password');
  // a ref is a child index path: the element there must still be the one the guard checked, same role and name
  if (role !== seen.role || nameOf(el) !== seen.name) return fail('stale');
  const verb = String(a.verb || '');
  const arg = String(a.arg == null ? '' : a.arg);
  if (verb === 'click') {
    if (many(el.actions, 'name').indexOf(PRESS) < 0) return fail('unsupported');
    el.actions.byName(PRESS).perform();
    return done();
  }
  if (verb === 'set' || verb === 'type') {
    if (secureInput()) return fail('password');
    let settable = false;
    try { settable = el.attributes.byName('AXValue').settable(); } catch (e) { settable = false; }
    if (settable) {
      el.value = verb === 'set' ? arg : String(get(el, 'value') || '') + arg;
      return done();
    }
    if (verb === 'set') return fail('unsupported');
    try { el.focused = true; } catch (e) { return fail('unsupported'); }
    return typeText(b, el, arg);
  }
  if (verb === 'scroll') return scroll(el, arg);
  return fail('verb');
}

function key(a) {
  const b = bindOf(a);
  if (!b) return fail('args');
  const parts = String(a.name || '').toLowerCase().split('+').map((p) => p.trim()).map((p) => ALIAS[p] || p).filter(Boolean);
  if (parts.length < 1 || parts.length > 2) return fail('refused');
  const main = parts[parts.length - 1];
  const mod = parts.length === 2 ? parts[0] : null;
  if (mod && !MODS[mod]) return fail('refused');
  if (NEVER.indexOf(parts.join('+')) >= 0) return fail('refused');
  const code = CODES[main];
  const letter = /^[a-z0-9]$/.test(main);
  if (code == null && !(mod && letter)) return fail('refused');
  if (!matches(b)) return fail('moved');
  const opts = mod ? { using: [MODS[mod]] } : {};
  if (code != null) se.keyCode(code, opts); else se.keystroke(main, opts);
  if (!matches(b)) return fail('moved');
  return done();
}

// Bring the bound window to the front (the owner allowed it at the desk, so the desk is in front). Nothing is typed.
function front(a) {
  const b = bindOf(a);
  if (!b) return fail('args');
  const win = boundWindow(b);
  if (typeof win === 'string') return fail(win);
  const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(b.pid);
  if (app.isNil()) return fail('closed');
  app.activateWithOptions($.NSApplicationActivateIgnoringOtherApps);
  try { win.actions.byName('AXRaise').perform(); } catch (e) { /* the app is in front; the caller reads state */ }
  return done();
}

// Let go of every modifier key, without any check: used before the helper is ended.
function release() {
  for (const k of MODIFIER_CODES) {
    try {
      const e = $.CGEventCreateKeyboardEvent(null, k, false);
      $.CGEventSetFlags(e, 0);
      $.CGEventPost($.kCGHIDEventTap, e);
    } catch (err) { /* nothing held */ }
  }
  return done();
}

function errCode(e) {
  const n = e && e.errorNumber;
  if (n === -1743 || n === -1719 || n === -25211) return 'noaccess';
  if (n === -1728) return 'stale';
  return 'failed';
}

function handle(line) {
  let id = null;
  let reply;
  try {
    const req = JSON.parse(line);
    id = req.id == null ? null : req.id;
    const args = req.args ? JSON.parse(fromB64(req.args) || '{}') : {};
    const verb = String(req.verb || '');
    if (verb === 'release') reply = release();
    else if (!access && !(access = se.uiElementsEnabled())) reply = fail('noaccess');
    else if (verb === 'windows') reply = windows();
    else if (verb === 'tree') reply = tree(args);
    else if (verb === 'act') reply = act(args);
    else if (verb === 'key') reply = key(args);
    else if (verb === 'state') reply = done();
    else if (verb === 'front') reply = front(args);
    else reply = fail('verb');
  } catch (e) { reply = fail(errCode(e)); }
  try { reply.state = state(); } catch (e) { reply.state = { unreadable: true }; }
  return JSON.stringify({ id: id, b64: toB64(JSON.stringify(reply)) });
}

function run() {
  ObjC.import('Foundation');
  ObjC.import('AppKit');
  ObjC.import('CoreGraphics');
  ObjC.import('Carbon');
  ObjC.import('ApplicationServices');
  ObjC.import('stdlib');
  se = Application('System Events');

  const env = $.NSProcessInfo.processInfo.environment.objectForKey('APD_HELPER_MS');
  const ms = env.isNil() ? 0 : Number(env.js);
  const deadline = ms > 0 ? Date.now() + ms : 0;

  const input = $.NSFileHandle.fileHandleWithStandardInput;
  const output = $.NSFileHandle.fileHandleWithStandardOutput;
  let ready = false;
  ObjC.registerSubclass({
    name: 'ApdInputWatch',
    methods: { 'dataReady:': { types: ['void', ['id']], implementation: function () { ready = true; } } },
  });
  $.NSNotificationCenter.defaultCenter.addObserverSelectorNameObject($.ApdInputWatch.alloc.init, 'dataReady:', $.NSFileHandleDataAvailableNotification, input);
  input.waitForDataInBackgroundAndNotify;

  let buf = '';
  for (;;) {
    if (deadline && Date.now() >= deadline) break;
    $.NSRunLoop.currentRunLoop.runModeBeforeDate($.NSDefaultRunLoopMode, $.NSDate.dateWithTimeIntervalSinceNow(0.25));
    if (!ready) continue;
    ready = false;
    const data = input.availableData;
    if (data.length === 0) break;   // stdin closed
    buf += $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding).js;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (line.trim()) output.writeData($(handle(line) + '\n').dataUsingEncoding($.NSUTF8StringEncoding));
    }
    input.waitForDataInBackgroundAndNotify;
  }
  $.exit(0);
}
