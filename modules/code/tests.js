// Test runs for the Code module: the command a project's own files point to, and the failures read out of its output.
import fs from 'node:fs';
import path from 'node:path';

/** What runs this project's tests: node:test (TAP out), pytest, or the project's own npm test script (raw output). */
export function proposeCommand(dir) {
  const has = (f) => fs.existsSync(path.join(dir, f));
  let pkg = null; try { pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); } catch {}
  const script = String(pkg?.scripts?.test || '');
  if (pkg && (/\bnode\s+(--[\w-]+\s+)*--test\b/.test(script) || !script)) return { kind: 'node', words: ['node', '--test', '--test-reporter=tap'], shown: 'node --test --test-reporter=tap' };
  let pyproject = ''; try { pyproject = fs.readFileSync(path.join(dir, 'pyproject.toml'), 'utf8'); } catch {}
  if (has('pytest.ini') || has('conftest.py') || /\[tool\.pytest/.test(pyproject) || pyTests(dir)) return { kind: 'pytest', words: ['python', '-m', 'pytest', '-q', '-rf', '-p', 'no:cacheprovider'], shown: 'python -m pytest -q -rf' };
  if (script) return { kind: 'npm', words: ['npm', 'test'], shown: 'npm test', python: /\b(python[\d.]*|py|pytest)\b/i.test(script) };
  return null;
}
const pyTests = (dir) => { for (const d of [dir, path.join(dir, 'tests')]) { try { if (fs.readdirSync(d).some((f) => /^test_.*\.py$|_test\.py$/.test(f))) return true; } catch {} } return false; };

/** Failures from TAP (node --test --test-reporter=tap): each 'not ok' with its location and error, parents left out. */
export function parseTap(text) {
  const lines = String(text).split(/\r?\n/); const out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(\s*)not ok \d+ - (.*?)(\s+#\s*(TODO|SKIP).*)?$/i);
    if (!m || m[4]) continue;
    const ind = m[1].length; const yaml = [];
    if (lines[i + 1]?.trim() === '---') { for (let j = i + 2; j < lines.length && lines[j].trim() !== '...'; j++) yaml.push(lines[j].slice(ind + 2)); }
    const field = (k) => { const l = yaml.find((y) => y.startsWith(k + ': ')); return l ? l.slice(k.length + 2).replace(/^'(.*)'$/, '$1') : null; };
    if (field('failureType') === 'subtestsFailed') continue;
    const loc = (field('location') || '').match(/^(.*):(\d+):\d+$/);
    let message = field('error');
    if (message === '|-' || message === '|' || message === '>-') {
      const at = yaml.findIndex((y) => y.startsWith('error: ')); const body = [];
      for (let j = at + 1; j < yaml.length && /^\s{2}/.test(yaml[j]); j++) body.push(yaml[j].slice(2));
      message = body.join('\n');
    }
    out.push({ name: m[2].trim(), file: loc ? loc[1] : null, line: loc ? Number(loc[2]) : null, message: message || null });
  }
  return out;
}

/** Failures from pytest -rf: 'FAILED path::name - message', with the line from the traceback when it shows 'path:N:'. */
export function parsePytest(text) {
  const t = String(text); const out = [];
  for (const l of t.split(/\r?\n/)) {
    const m = l.match(/^(FAILED|ERROR) (\S+?)::(\S+)(?: - (.*))?$/);
    if (!m) continue;
    const file = m[2]; const at = t.match(new RegExp('^' + file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ':(\\d+):', 'm'));
    out.push({ name: m[3], file, line: at ? Number(at[1]) : null, message: m[4] || (m[1] === 'ERROR' ? 'Error while setting up the test.' : null) });
  }
  return out;
}

export const parseFailures = (kind, text) => (kind === 'node' ? parseTap(text) : kind === 'pytest' ? parsePytest(text) : []);
