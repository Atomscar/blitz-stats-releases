// ПEF-TOPA-230 (№151): тест дифференциального гейта exe↔web на фикстурах.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkShared, SHARED } = require('./diff-exe-web.cjs');

function fixture(exeFiles, webFiles) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'diff-exe-web-'));
  const exe = path.join(root, 'exe');
  const web = path.join(root, 'web');
  fs.mkdirSync(exe);
  fs.mkdirSync(web);
  for (const [dir, files] of [
    [exe, exeFiles],
    [web, webFiles],
  ]) {
    for (const [name, body] of Object.entries(files)) {
      fs.writeFileSync(path.join(dir, name), body);
    }
  }
  return { exe, web };
}

test('равные модули — дрейфа нет', () => {
  const { exe, web } = fixture({ 'a.js': 'x=1' }, { 'a.js': 'x=1' });
  assert.deepEqual(checkShared(exe, web, ['a.js']), []);
});

test('разошедшийся модуль и пропажа ловятся', () => {
  const { exe, web } = fixture({ 'a.js': 'x=1', 'b.js': 'y=2' }, { 'a.js': 'x=2' });
  const drift = checkShared(exe, web, ['a.js', 'b.js', 'c.js']);
  assert.equal(drift.length, 3);
  assert.match(drift[0].reason, /md5 exe=/);
  assert.equal(drift[1].reason, 'нет в web');
  assert.equal(drift[2].reason, 'нет в exe');
});

test('список общих модулей покрывает p1/game/premium/tank-specs/marks', () => {
  assert.ok(SHARED.includes('marks-tracker230.js'), 'marks-tracker230 в SHARED');
  assert.equal(SHARED.length, 15);
  for (const prefix of ['p1-features', 'game-features', 'premium-look', 'tank-specs']) {
    assert.ok(
      SHARED.some((f) => f.startsWith(prefix)),
      prefix,
    );
  }
});
