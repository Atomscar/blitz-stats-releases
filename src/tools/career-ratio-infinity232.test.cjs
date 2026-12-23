// Детектор QC 22 Dec 2026 23:24 CET: карьерные коэффициенты при
// положительном числителе и нулевом знаменателе — лучшее значение
// (Infinity, показ «∞»), как в таблице техники; 0/0 — честный ноль.
// Запуск: node --test tools/career-ratio-infinity232.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const CareerFloor = requireHere('../career-floor.js');
const ServerSnapshots = requireHere('../server-snapshots.js');
const SRC = path.join(__dirname, '..');
const WEB = [
  path.join(SRC, '..', '..', 'blitz-stats-web'),
  path.join(SRC, '..', '..', '..', 'blitz-stats-web'),
].find((d) => fs.existsSync(path.join(d, 'index.html')));

const probe = {
  accountId: 1,
  regularBattles: 10,
  wins: 10,
  survived: 10,
  damageDealt: 15000,
  damageReceived: 0,
  frags: 25,
  deaths: 0,
  xp: 5000,
};

test('232 карьера приложения: нулевой знаменатель — Infinity поименно', () => {
  const c = CareerFloor.applyCareerFloor({ ...probe }, { accountId: 1 }).career;
  assert.equal(c.damageRatio, Infinity, 'коэф. урона при полученном уроне 0 — не Infinity');
  assert.equal(c.destructionRatio, Infinity, 'коэф. уничтожения при смертях 0 — не Infinity');
});

test('232 карьера приложения: ноль на ноль — честный ноль поименно', () => {
  const c = CareerFloor.applyCareerFloor(
    { ...probe, damageDealt: 0, frags: 0 },
    { accountId: 1 },
  ).career;
  assert.equal(c.damageRatio, 0, 'коэф. урона 0/0 — не ноль');
  assert.equal(c.destructionRatio, 0, 'коэф. уничтожения 0/0 — не ноль');
});

test('232 серверная чистка снимков: нулевой знаменатель — Infinity поименно', () => {
  const c = ServerSnapshots.cleanCareer({ ...probe }, 1);
  assert.equal(c.damageRatio, Infinity, 'чистка: коэф. урона при полученном уроне 0 — не Infinity');
  assert.equal(
    c.destructionRatio,
    Infinity,
    'чистка: коэф. уничтожения при смертях 0 — не Infinity',
  );
  const z = ServerSnapshots.cleanCareer({ ...probe, damageDealt: 0, frags: 0 }, 1);
  assert.equal(z.damageRatio, 0, 'чистка: коэф. урона 0/0 — не ноль');
  assert.equal(z.destructionRatio, 0, 'чистка: коэф. уничтожения 0/0 — не ноль');
});

test('232 показ и достижение приложения и сайта называют Infinity', (t) => {
  const surfaces = [path.join(SRC, 'renderer', 'index.html')];
  if (WEB) surfaces.push(path.join(WEB, 'index.html'));
  else
    t.diagnostic(
      'второе дерево не найдено рядом (blitz-stats-web) — сверка только локально — проверено только приложение',
    );
  for (const file of surfaces) {
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(
      text.includes('c.destructionRatio === Infinity'),
      path.basename(file) + ': достижение «Гроза танков» не засчитывает Infinity',
    );
    assert.ok(
      /if \(n === Infinity\) return '∞'/.test(text),
      path.basename(file) + ': показ коэффициента Infinity не даёт «∞»',
    );
  }
});

test('232 производители сайта не требуют положительный знаменатель поименно', (t) => {
  if (!WEB) {
    t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
    return;
  }
  const text = fs.readFileSync(path.join(WEB, 'web-blitz.js'), 'utf8');
  assert.ok(
    !text.includes('cnt(all.damage_received) &&'),
    'web-blitz: коэф. урона по-прежнему требует полученный урон больше нуля',
  );
  assert.ok(
    !text.includes('b - survived > 0 &&'),
    'web-blitz: коэф. уничтожения по-прежнему требует смерти больше нуля',
  );
  assert.ok(
    !text.includes('frags != null && deaths &&'),
    'web-blitz keyless: коэф. уничтожения по-прежнему требует смерти больше нуля',
  );
  assert.ok(
    !text.includes('frags2 != null && deaths2 &&'),
    'web-blitz снимок: коэф. уничтожения по-прежнему требует смерти больше нуля',
  );
});
