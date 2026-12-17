// phase24-frontAE.test.cjs — фаза 24, фронт AE: ремонт DH1559
// JT/JU/JV (25 дефектов, два P1: JU01 повтор после ошибки переживал
// ручной режим/блокировку, JU02 web без backoff долбил API каждые 5 с).
// Значения — известные, посчитаны вручную; seeded negative внутри.
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert/strict');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, '..', '..', 'blitz-stats-web');
const Pt228 = require(path.join(ROOT, 'renderer', 'pt228.js'));
const Pt228Web = test.requireNeighbour(path.join(WEB, 'pt228.js'));
const Core2 = require(path.join(ROOT, 'main-core2-230.js'));
const webBlitz = test.readNeighbour(path.join(WEB, 'web-blitz.js'));

// Вырезать чистую функцию из web-blitz.js по имени и выполнить.
function extractFn(src, name) {
  const i = src.indexOf('function ' + name + '(');
  assert.ok(i >= 0, name + ' найдена');
  let depth = 0;
  for (let j = src.indexOf('{', i); j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) {
      return new Function('return (' + src.slice(i, j + 1) + ');')();
    }
  }
  throw new Error(name + ': не закрыта');
}

test('П24AE JU02 backoff: 15→30→60→120→300 с, джиттер и потолок', () => {
  const delay = extractFn(webBlitz, 'refreshBackoffDelayMs');
  assert.equal(delay(0, 0), 15000);
  assert.equal(delay(1, 0), 30000);
  assert.equal(delay(2, 0), 60000);
  assert.equal(delay(3, 0), 120000);
  assert.equal(delay(4, 0), 300000);
  assert.equal(delay(99, 0), 300000); // потолок попыток
  assert.equal(delay(0, 1), 18000); // джиттер +20%
  assert.equal(delay(4, 1), 300000); // потолок 5 мин даже с джиттером
  assert.equal(delay(-5, 0), 15000);
});

test('П24AE JV04 честный процент: края не округляются в 100,00/0,00', () => {
  const honest = extractFn(webBlitz, 'honestPctWeb');
  assert.equal(honest(99999, 100000), 99.99);
  assert.equal(honest(1, 100000), 0.01);
  assert.equal(honest(100000, 100000), 100);
  assert.equal(honest(0, 100000), 0);
  assert.equal(honest(6195, 10000), 61.95);
  assert.equal(honest(5, 0), null);
  assert.equal(honest(6, 5), null);
});

test('П24AE JT03 KD/коэффициент при нулевом знаменателе — максимум, не дно', () => {
  for (const P of [Pt228, Pt228Web]) {
    const kd = P.BY_KEY.kdRatio;
    const ratio = P.BY_KEY.damageRatio;
    // 10 боёв, все пережил, 25 фрагов: KD лучший.
    assert.equal(P.columnValue(kd, { battles: 10, survived: 10, frags: 25 }), Infinity);
    assert.equal(P.columnValue(kd, { battles: 10, survived: 10, frags: 0 }), 0);
    assert.equal(P.columnValue(kd, { battles: 10, survived: 5, frags: 25 }), 5);
    assert.equal(P.columnValue(ratio, { battles: 10, damage: 30000, damageReceived: 0 }), Infinity);
    assert.equal(P.columnValue(ratio, { battles: 10, damage: 0, damageReceived: 0 }), 0);
    assert.equal(P.columnValue(ratio, { battles: 10, damage: 30000, damageReceived: 15000 }), 2);
  }
});

test('П24AE JV04/JV07 карьера exe: честные края и невозможный тотал — null', () => {
  const info = {
    statistics: {
      all: {
        battles: 100000,
        wins: 99999,
        losses: 1,
        survived_battles: 1,
        hits: 1,
        shots: 100000,
        damage_dealt: 9999999999,
        damage_received: 9999999999,
        max_frags: 999,
        max_xp: 999999,
      },
      rating: { battles: 10, wins: 5, damage_dealt: 999999999 },
    },
  };
  const c = Core2.buildCareer(1, info);
  assert.equal(c.winrate, 99.99); // не 100,00 при поражении в истории
  assert.equal(c.hitRate, 0.01); // не 0,00 при попадании
  assert.equal(c.damageDealt, null); // 9999999999/100000 > 20000/бой
  assert.equal(c.damageReceived, null);
  assert.equal(c.ratedDamageDealt, null);
  assert.equal(c.avgDamage, null);
  const ok = Core2.buildCareer(1, {
    statistics: {
      all: { battles: 10, wins: 6, losses: 4, damage_dealt: 0, damage_received: 0 },
      rating: { battles: 0 },
    },
  });
  assert.equal(ok.winrate, 60);
  assert.equal(ok.damageDealt, 0); // честный ноль при боях — факт, не null
  assert.equal(ok.avgDamage, 0);
});

test('П24AE seeded negative: старое поведение детектируется', () => {
  // Старый расчёт процента давал ложные края — детектор обязан их видеть.
  const oldPct = (n, d) => +((100 * n) / d).toFixed(2);
  assert.equal(oldPct(99999, 100000), 100);
  assert.equal(oldPct(1, 100000), 0);
  const honest = extractFn(webBlitz, 'honestPctWeb');
  assert.notEqual(honest(99999, 100000), oldPct(99999, 100000));
  // Старый KD при нуле смертей был null-дно.
  const kd = Pt228.BY_KEY.kdRatio;
  assert.notEqual(Pt228.columnValue(kd, { battles: 3, survived: 3, frags: 7 }), null);
});
