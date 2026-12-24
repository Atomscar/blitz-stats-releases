// phase23-frontCK.test.cjs — ремонт DH1324 HI/HJ/HK (фаза 23, фронт CK), exe.
// Seeded negative: заведомо ложные ожидания обязаны отклоняться.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('HI01/HI03: очередь попапа и канонический battleId', () => {
  const toast = read('renderer/toast.html');
  const showBody = toast.slice(toast.indexOf('popupGen += 1'), toast.indexOf('function update(u)'));
  assert.match(showBody, /if \(!pendingShow\) clearPendingExpiryWO\(\);/); // Ф31: очередь не сносится показом
  assert.match(toast, /sameBattleId\(u\.battleId, cur\.battleId\)/); // Ф31: канон id
  assert.match(toast, /sameBattleId\(u\.battleId, pendingShow\.battleId\)/);
  // Seeded negative: строгое сравнение id не должно вернуться.
  assert.doesNotMatch(toast, /u\.battleId !== cur\.battleId/);
});

test('HI02: отсчёт паузы WG честен и убывает, кап 330', () => {
  const ar = require(path.join(root, 'auto-refresh.js'));
  const now = 1797480000000; // Ф31: реальная эпоха мс
  const next = ar.planNext(now, 5000, now + 330000);
  assert.equal(ar.countdownSec(next, now, 5000), 35); // Ф31: кап = интервал + 30 с
  assert.equal(ar.countdownSec(next, now + 100000, 5000), 35);
  assert.equal(ar.countdownSec(now + 5000, now, 5000), 5);
  // Seeded negative: кап не бесконечен.
  assert.equal(ar.countdownSec(now + 999000, now, 5000), 35);
  // AP234 (24 Dec 2026, ремонт регрессий CI): пакет AN вынес блок
  // отсчёта/баннера свежести из inline index.html в
  // renderer/freshness-paint234.js — честный источник теперь там, а
  // index обязан подключать модуль без defer и звать его функции;
  // регистрация модуля — startup230.js и asar-ordering.txt.
  const freshness = read('renderer/freshness-paint234.js');
  assert.match(freshness, /function autoRefreshCountdownSec\(nowMs\)/);
  assert.match(freshness, /countdownSec/); // копия формулы auto-refresh.js
  assert.match(freshness, /Math\.min\(Math\.ceil\(ivMs \/ 1000\) \+ 30,/); // тот же кап интервал+30
  const index = read('renderer/index.html');
  assert.match(index, /<script src="freshness-paint234\.js"><\/script>/);
  assert.match(index, /countdownLabel\(\)/);
  assert.match(index, /paintCountdown\(\);/);
  assert.ok(
    read('startup230.js').includes("'renderer/freshness-paint234.js'"),
    'freshness-paint234.js не зарегистрирован в startup230.js',
  );
  assert.ok(
    read('asar-ordering.txt').split('\n').includes('renderer/freshness-paint234.js'),
    'freshness-paint234.js не зарегистрирован в asar-ordering.txt',
  );
});

test('HJ01/HJ02: знак не понижается слиянием, один источник знака', () => {
  const html = read('renderer/index.html');
  assert.match(html, /П23CK-HJ01/);
  assert.match(html, /masteryBadgeHtml\(tfMasteryOf\(row\), row\.masteryState\)/);
  assert.match(html, /if \(key === 'mastery'\) \{ const m = tfMasteryOf\(r\);/); // Ф31: канон знака с диапазоном
  // Seeded negative: сортировка по сырому r.mastery не возвращается.
  assert.doesNotMatch(html, /key === 'mastery'\) return r\.mastery;/);
});

test('HJ03/HJ04/HJ06: валидация боёв, подпись 3D, обновление карточки', () => {
  const html = read('renderer/index.html');
  assert.match(html, /Number\.isInteger\(t\.battles\) && t\.battles >= minBattles/);
  const sig = html.slice(
    html.indexOf('function refreshTank3d'),
    html.indexOf('async function openTank3d'),
  );
  for (const k of ['hitRate', 'survival', 'avgXp']) assert.ok(sig.includes(k), k);
  assert.match(html, /function refreshTankCard\(\)/);
  assert.match(html, /refreshTankCard\(\); if\(!renderDeferred\)/);
});

test('HJ05/HK09: класс канонически, маскировка с запятой', () => {
  const fmt = require(path.join(root, 'tank-compare-format.js'));
  assert.equal(fmt.tankClassRu('HeavyTank'), 'Тяжёлый танк');
  assert.equal(fmt.tankClassRu('at-spg'), 'ПТ-САУ');
  assert.equal(fmt.tankClassRu('constructor'), null);
  assert.equal(fmt.camoRu([27.8, 17.2, 7.2]), '27,8 / 17,2 / 7,2');
});

test('HK01/HK04/HK05/HK06/HK07/HK08: store и форматтеры main', () => {
  const core = require(path.join(root, 'main-core230.js'));
  const row = (rows) => rows.find((r) => r.id === 'winrate');
  assert.equal(row(core.normalizeWidgetRows([{ id: 'winrate', on: 'false' }])).on, false);
  assert.equal(row(core.normalizeWidgetRows([{ id: 'winrate', on: 0 }])).on, false);
  assert.equal(row(core.normalizeWidgetRows([{ id: 'winrate', on: 'true' }])).on, true);
  const mig = core.migrateStore({
    settings: { nickname: 'a'.repeat(63) + '\u{1F600}b', aiModel: 'b'.repeat(127) + '\u{1F600}c' },
    muted: 'TRUE',
  });
  assert.equal(mig.muted, true);
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(mig.settings.nickname));
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(mig.settings.aiModel));
  assert.equal(core.fmtPctLang('ru', -0.001), '>-0,01'); // Ф31: малое отрицательное не ложный ноль
  assert.equal(core.fmtPctLang('ru', 99.999), '99,99');
  assert.equal(core.fmtPctLang('ru', 61.95, 101), '61,950000');
  assert.equal(core.fmtIntLang('ru', -0.4), '—'); // Ф31: отрицательное — не факт
  assert.equal(core.gameDayShift('2026-12-14', 1e9), '');
  assert.equal(core.gameDayShift('2026-12-31', 1), '2027-01-01');
  const celebrated = {};
  for (let i = 0; i < 305; i += 1) celebrated['k' + i] = '2026-01-01';
  const cel = core.migrateStore({ settings: {}, celebrated }).celebrated;
  assert.ok(Object.hasOwn(cel, 'k304') && !Object.hasOwn(cel, 'k0'));
  // Seeded negative: свежий store дефолты не включает переключатели.
  const fresh = core.migrateStore({ settings: {} });
  assert.equal(fresh.settings.errorReporting, false);
  assert.equal(fresh.settings.aiEnabled, false);
});
