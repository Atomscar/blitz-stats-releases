// wn8-coverage232.test.cjs — 2.3.2, контроль качества 22 Dec 2026:
// общий WN8 не публикуется голой цифрой: покрытие боёв карьеры
// (покрыто/всего/процент) всегда рядом с цифрой в модуле и карточке;
// section-a13.js возвращён под 600 строк распиливанием, поблажка снята.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const P1 = require('../renderer/p1-features.js');
const A13 = require('../section-a13.js');
const REC = require('../section-a13-reconcile232.js');

const AVG = {
  tanks: {
    1: {
      mu: {
        battles: 100,
        damage_dealt: 100000,
        spotted: 100,
        frags: 100,
        dropped_capture_points: 50,
        wins: 50,
      },
    },
  },
};
const TANK = {
  tankId: 1,
  battles: 10,
  wins: 9,
  damage: 40000,
  frags: 30,
  spotted: 20,
  droppedCapture: 10,
};

test('WN8: 10 боёв из 39071 обычных — покрытие названо, не голая цифра', () => {
  const r = P1.wn8Overall([TANK], AVG, 39071);
  assert.ok(r.wn8 > 2900, 'цифра считается: ' + r.wn8);
  assert.equal(r.coverageBattles, 10);
  assert.equal(r.totalBattles, 39071);
  assert.equal(r.coveragePct, 0.1);
  assert.match(r.note, /WN8 посчитан по 10 обычным боям из 39\s071 обычных боёв \(0,1% покрытия\)/);
});

test('WN8: полное покрытие тоже названо; чужая/битая карьера не знаменатель', () => {
  const full = P1.wn8Overall([TANK], AVG, 10);
  assert.equal(full.coveragePct, 100);
  assert.match(full.note, /по 10 обычным боям из 10 обычных боёв \(100% покрытия\)\./);
  const noCareer = P1.wn8Overall([TANK], AVG, '39071');
  assert.equal(noCareer.totalBattles, 10);
  const stale = P1.wn8Overall([TANK], AVG, 5);
  assert.equal(stale.totalBattles, 10, 'карьера меньше строк — знаменатель строки');
});

test('карточка exe и модуль own-WN8 показывают покрытие (seeded)', () => {
  const card = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  const core = fs.readFileSync(path.join(SRC, 'section-a13-main-core.js'), 'utf8');
  const checks = [
    (s) => s.includes('wn.overall.coverageBattles') && s.includes('wn.overall.coveragePct'),
    (s) => s.includes('wn.overall.note'),
  ];
  for (const check of checks) assert.equal(check(card), true);
  // seeded: убрать покрытие из карточки — проверка обязана покраснеть
  const mutated = card.replaceAll('wn.overall.coverageBattles', 'wn.overall.usedTanks');
  assert.equal(checks[0](mutated), false, 'seeded: карточка без покрытия ловится');
  assert.ok(core.includes('wn8Coverage232(agg.battles, totalB)'));
  assert.ok(REC.wn8Coverage232(10, 39071).note.includes('0,1% покрытия'));
  assert.equal(
    core.replaceAll('wn8Coverage232', 'x').includes('wn8Coverage232('),
    false,
    'seeded core',
  );
});

test('section-a13 под 600 без поблажки, распил зарегистрирован, API ===', () => {
  for (const f of ['section-a13.js', 'section-a13-reconcile232.js']) {
    const lines = fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').length - 1;
    assert.ok(lines <= 600, f + ': ' + lines + ' строк');
  }
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'),
  );
  assert.equal('section-a13.js' in ratchet.grandfathered, false, 'grandfathered снята');
  assert.equal('section-a13.js' in (ratchet.byteCaps || {}), false, 'byteCap снят');
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.indexOf('section-a13-reconcile232.js') >= 0);
  assert.ok(
    pkg.build.files.indexOf('section-a13-reconcile232.js') <
      pkg.build.files.indexOf('section-a13.js'),
  );
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.ok(ordering.indexOf('section-a13-reconcile232.js') < ordering.indexOf('section-a13.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.ok(startup.indexOf("'section-a13-reconcile232.js'") < startup.indexOf("'section-a13.js'"));
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['section-a13-reconcile232.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  assert.equal(A13.reconcilePreliminary, REC.reconcilePreliminary);
  assert.equal(A13.apiWin, REC.apiWin);
  assert.equal(A13.ocrCalibration, REC.ocrCalibration);
  assert.equal(A13.OCR_CONFIDENCE_THRESHOLD, 0.6);
});

test('П22WN8232: числа владельца — все обычные покрыты, рейтинговые/турнирные не остаток', () => {
  // Владелец: 29209 обычных + 6893 рейтинговых + 2969 турнирных =
  // 39071 всего. Строки танков несут только обычные бои, поэтому
  // знаменатель — 29209 и покрытие 100%, а не 74,8% с ложной
  // причиной «остальные танки без эталона».
  const ownerTank = {
    tankId: 1,
    battles: 29209,
    wins: 18095,
    damage: 29209 * 1841,
    frags: 29209,
    spotted: 29209,
    droppedCapture: 29209,
  };
  const r = P1.wn8Overall([ownerTank], AVG, 29209);
  assert.equal(r.coverageBattles, 29209);
  assert.equal(r.totalBattles, 29209);
  assert.equal(r.coveragePct, 100);
  assert.match(r.note, /по 29\s209 обычным боям из 29\s209 обычных боёв \(100% покрытия\)\./);
  assert.ok(!r.note.includes('39'), 'все режимы карьеры в подписи: ' + r.note);
  assert.ok(!r.note.includes('74,8'), 'ложные 74,8%: ' + r.note);
  assert.ok(!r.note.includes('остальные танки'), 'ложная причина остатка: ' + r.note);
  // Частичное покрытие обычных честно называет остаток танками.
  const part = P1.wn8Overall([TANK], AVG, 29209);
  assert.equal(part.totalBattles, 29209);
  assert.ok(part.note.includes('остальные танки без id, эталона'), part.note);
  // wn8Coverage232 — та же подпись обычных боёв.
  assert.match(
    REC.wn8Coverage232(29209, 29209).note,
    /по 29\s209 обычным боям из 29\s209 обычных боёв \(100% покрытия\)\./,
  );
});

test('П22WN8232 seeded: вызывающие не передают все режимы карьеры (sweep)', () => {
  const p6 = fs.readFileSync(path.join(SRC, 'section-p6-main.js'), 'utf8');
  const a13 = fs.readFileSync(path.join(SRC, 'section-a13-main-core.js'), 'utf8');
  const check = (s) => !/wn8Overall\([^)]*\.totalBattles\)/.test(s);
  assert.equal(check(p6), true, 'соперник: знаменатель totalBattles');
  assert.ok(p6.includes('wn8Overall(oppTanks, avg, oppCareer.regularBattles)'));
  assert.ok(
    a13.includes('strictCount(store.career.regularBattles)'),
    'своя карточка: знаменатель не обычные бои',
  );
  assert.equal(
    check(p6.replace('oppCareer.regularBattles', 'oppCareer.totalBattles')),
    false,
    'seeded соперник totalBattles ловится',
  );
  assert.equal(
    a13
      .replace('store.career.regularBattles', 'store.career.totalBattles')
      .includes('strictCount(store.career.regularBattles)'),
    false,
    'seeded своя карточка totalBattles ловится',
  );
});
