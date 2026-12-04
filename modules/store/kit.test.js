// The module kit the Store hands out (modules/store/kit/): its check is the desk's own copy, its samples carry no fixed
// number (the desk gives an added module a free one), and its words use the agents' roles and the desk's version.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readZip } from '../../app/core/module-check/zip.mjs';
import { DESK_VERSION } from '../../app/core/module-check/desk-facts.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
const KIT = readZip(path.join(HERE, 'kit', 'apdesk-module-kit-0.1.zip')).filter((e) => !e.dir);
const kitFile = (rel) => KIT.find((e) => e.name === 'apdesk-module-kit/' + rel)?.data;

test('the kit\'s check is the same copy as the desk\'s, file for file', () => {
  for (const f of ['check', 'jslex', 'files', 'zip', 'sig', 'skill', 'desk-facts', 'hostile']) {
    const mine = fs.readFileSync(path.join(ROOT, 'app', 'core', 'module-check', f + '.mjs'));
    assert.ok(kitFile(`tools/lib/${f}.mjs`)?.equals(mine), `tools/lib/${f}.mjs differs from app/core/module-check/${f}.mjs: rebuild the kit`);
  }
});

test('no sample in the kit needs a fixed number', () => {
  const manifests = KIT.filter((e) => /^apdesk-module-kit\/samples\/[^/]+\/module\.json$/.test(e.name));
  assert.ok(manifests.length >= 3);
  for (const e of manifests) assert.equal(JSON.parse(e.data.toString('utf8')).number, undefined, e.name);
});

test('the kit\'s words use the roles and the desk\'s version: no Coordinator, Scout, keeper or 0.1.1', () => {
  const version = DESK_VERSION;   // the kit's facts name the desk it was made for
  const text = KIT.filter((e) => /\.(md|js|mjs|json)$/.test(e.name));
  for (const e of text) {
    // agent ids ('coordinator', 'scout', 'dm-coordinator') are the desk's own keys and stay as they are
    const words = e.data.toString('utf8').replace(/['`/](dm-)?(coordinator|scout)['`]?|agentId: '\w+'|\['\w+', '\w+'\]/g, '');
    assert.doesNotMatch(words, /\bCoordinator\b|\bScout\b|\bkeeper\b|0\.1\.1/i, e.name);
  }
  assert.ok(kitFile('START-HERE.md').toString('utf8').includes('AP Desk ' + version), 'START-HERE names AP Desk ' + version);
});
