// Blitz Stats — детектор класса 22 Dec 2026: состояние лицензии и
// привязки расходится между поверхностями после обновления.
// Корни: diskAlt не уезжал на сервер (тот же ПК считался чужим),
// keySaved не учитывал keyEnc (предлагался триал при сохранённом
// ключе), зелёное «активирован» рендерилось при FREE.
// Запуск: node --test tools/license-surface232.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Core = requireHere('../server-license-core.js');
const root = path.join(__dirname, '..');
const mainSrc = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const rendererSrc = fs.readFileSync(path.join(root, 'renderer/diag-license230.js'), 'utf8');

function keySavedOk(src) {
  return /keySaved: !!\(lic && \(lic\.key \|\| lic\.keyEnc/.test(src);
}
function activationMsgOk(src) {
  return src.includes("lic.activated || S.activationMsg.kind !== 'ok'");
}

test('diskAlt уезжает на сервер валидированным, кап 8, дедуп', () => {
  const h = (c) => c.repeat(64);
  const out = Core.sanitizedComponents({
    fingerprint: h('a'),
    components: {
      board: h('b'),
      disk: h('c'),
      uuid: h('d'),
      fallback: null,
      diskAlt: [
        h('c'),
        h('e'),
        h('e'),
        'мусор',
        h('f'),
        h('1'),
        h('2'),
        h('3'),
        h('4'),
        h('5'),
        h('6'),
      ],
    },
  });
  assert.deepEqual(out.diskAlt, [h('c'), h('e'), h('f'), h('1'), h('2'), h('3'), h('4'), h('5')]);
});

test('keySaved учитывает keyEnc; seeded-мутация красная поименно', () => {
  assert.equal(keySavedOk(mainSrc), true, 'keySaved без keyEnc — триал при сохранённом ключе');
  const mutated = mainSrc.replace('lic.key || lic.keyEnc', 'lic.key');
  assert.equal(keySavedOk(mutated), false, 'seeded: keyEnc убран — детектор обязан покраснеть');
});

test('зелёное «активирован» только при активном PRO; seeded красная', () => {
  assert.equal(activationMsgOk(rendererSrc), true, 'activationMsg без сверки с activated');
  const mutated = rendererSrc.replace("lic.activated || S.activationMsg.kind !== 'ok'", 'true');
  assert.equal(
    activationMsgOk(mutated),
    false,
    'seeded: сверка убрана — детектор обязан покраснеть',
  );
});
