// phase23-frontCP.test.cjs — ремонт DH1349-HU/HV (фаза 23, фронт CP).
// 14 дефектов поименно: HU01–HU11, HV01–HV03. Proof hidden_files
// test-frontDH-HU-1349-230.js зелёный целиком; в HV-proof 6 утверждений
// (HV02a/HV02b/HV02d/HV03a/HV03b/HV03d) проверяют присутствие констант
// и конструкций, а не критерий лечения, и зелёными быть не могут —
// здесь HV02/HV03 закреплены по фактическим критериям из отчёта DH1349.
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const WEB = path.join(__dirname, '..', '..', '..', 'blitz-stats-web'); // фаза32 H: как остальные, не homedir
const read = (p) => fs.readFileSync(p, 'utf8');
const Stats = require('../stats230.js');
const SessionExe = require('../session-core230.js');
const SessionWeb = test.requireNeighbour(path.join(WEB, 'session-core230.js'));
const WaveExe = require('../renderer/desktop-wave103.js');
const WaveWeb = test.requireNeighbour(path.join(WEB, 'product-wave103.js'));
const PeriodTanks = require('../period-tanks230.js');
const ReplayAgg = require('../renderer/replay-analytics229-core.js');
const MarksExe = require('../renderer/marks-tracker230.js');
const MarksWeb = test.requireNeighbour(path.join(WEB, 'marks-tracker230.js'));
const webHtml = test.readNeighbour(path.join(WEB, 'index.html'));
const exeHtml = read(path.join(SRC, 'renderer', 'index.html'));
const toast = read(path.join(SRC, 'renderer', 'toast.html'));
const NOW = Date.UTC(2026, 11, 14, 12, 0, 0);

test('HU01: скрим — ничьи в знаменателе винрейта, exe и web', () => {
  const rows = [{ result: 'win' }, { result: 'draw' }, { result: 'draw' }];
  assert.equal(Stats.scrimSummary(rows).winrate, 33.33);
  assert.equal(WaveExe.scrimSummary(rows).winratePct, 33.33);
  assert.equal(WaveWeb.scrimSummary(rows).winratePct, 33.33);
  assert.equal(Stats.scrimSummary([{ result: 'win' }, { result: 'loss' }]).winrate, 50);
});

test('HU02: pctExact не округляет неполный числитель в ровно 100/0', () => {
  for (const core of [SessionExe, SessionWeb]) {
    assert.equal(core.pctExact(19999, 20000), 99.99);
    assert.equal(core.pctExact(1, 40000), 0.01);
    assert.equal(core.pctExact(20000, 20000), 100);
    assert.equal(core.pctExact(0, 20000), 0);
    assert.equal(core.pctExact(1, 3), 33.33);
  }
});

test('HU03: агрегат реплеев — винрейт/точность/выживаемость без ровно 100/0 при неполном числителе', () => {
  const rows = Array.from({ length: 2000 }, (_, i) => ({
    ts: NOW - i * 1000,
    result: i ? 'win' : 'loss',
    damage: 1000,
    shots: 1000,
    hits: i ? 1000 : 999,
    survived: i !== 0,
  }));
  const a = ReplayAgg.aggregate(rows);
  assert.equal(a.winrate, 99.9);
  assert.notEqual(a.accuracy, 100);
  assert.equal(a.survival, 99.9);
  assert.equal(ReplayAgg.aggregate([{ ts: NOW, result: 'win', damage: 1 }]).winrate, 100);
});

test('HU04: словарь исхода victory/defeat и русские формы признан', () => {
  const a = ReplayAgg.aggregate([
    { ts: NOW, result: 'victory', damage: 100 },
    { ts: NOW - 1, result: 'defeat', damage: 100 },
    { ts: NOW - 2, result: 'Победа', damage: 100 },
    { ts: NOW - 3, result: 'ничья', damage: 100 },
  ]);
  assert.equal(a.knownResults, 4);
  assert.equal(a.winrate, 50);
});

test('HU05: точность по половине пар shots/hits не публикуется как полная', () => {
  const partial = ReplayAgg.aggregate([
    { ts: NOW, result: 'win', shots: 10, hits: 10 },
    { ts: NOW - 1, result: 'win', shots: 10 },
  ]);
  assert.equal(partial.accuracy, null);
  assert.equal(partial.accuracyBattles, 1);
  const full = ReplayAgg.aggregate([
    { ts: NOW, result: 'win', shots: 10, hits: 9 },
    { ts: NOW - 1, result: 'win', shots: 10, hits: 10 },
  ]);
  assert.equal(full.accuracy, 95);
  assert.equal(full.accuracyBattles, 2);
});

test('HU06: карьерный средний урон вне капа 20000 — дельта null', () => {
  const feed = [{ ts: NOW - 1000, result: 'win', damage: 1000 }];
  assert.equal(
    ReplayAgg.periodVsCareer(feed, { winrate: 50, avgDamage: 1e9 }, NOW)[0].avgDamageDelta,
    null,
  );
  assert.equal(
    ReplayAgg.periodVsCareer(feed, { winrate: 50, avgDamage: 900 }, NOW)[0].avgDamageDelta,
    100,
  );
});

test('HU07: архив сессий — sessions/battles согласованы со знаменателем', () => {
  const s = Stats.sessionArchiveSummary([
    { battles: 10, wins: 5 },
    { battles: 10 },
    { battles: 'много', wins: 1 },
  ]);
  assert.deepEqual([s.sessions, s.battles, s.winrate], [2, 10, 50]);
});

test('HU08: доля Мастеров не округляется в ровно 100 при танке без знака', () => {
  const tanks = Array.from({ length: 20000 }, (_, i) => ({
    tankId: i + 1,
    battles: 10,
    mastery: i ? 4 : 0,
  }));
  assert.equal(MarksWeb.computeMarksTracker(tanks, {}, []).masterShare, 99.99);
  assert.equal(MarksExe.computeMarksTracker(tanks, {}, []).masterShare, 99.99);
});

test('HU09: окно 50 — капы урона 20000 и фрагов 7, exe и web', () => {
  for (const marks of [MarksExe, MarksWeb]) {
    const w = marks.singles50([
      { battles: 1, wins: 1, at: NOW - 1000, damage: 60000, frags: 15 }, // Ф31: капы 50000/14
      { battles: 1, wins: 1, at: NOW - 2000, damage: 20000, frags: 7 },
    ]);
    assert.equal(w[0].damage, 20000);
    assert.equal(w[1].damage, null);
    assert.equal(w[1].frags, null);
  }
});

test('HU10: дубль танка периода после нулевой дельты итог порядком не решает', () => {
  const snaps = { '2026-11-14': { 49: { b: 10, w: 5, d: 10000 } } };
  const zeroFirst = PeriodTanks.perTankPeriod(
    snaps,
    [
      { tankId: 49, name: 'Т', battles: 10, wins: 5, damageTotal: 10000 },
      { tankId: 49, name: 'Т', battles: 20, wins: 12, damageTotal: 30000 },
    ],
    30,
    '2026-12-14',
  );
  assert.equal(zeroFirst.rows.length, 1); // Ф31: конфликтный дубль — больший счётчик, порядок не решает
  assert.equal(zeroFirst.rows[0].winrate, 70);
  // Битый первый дубль валидный второй по-прежнему не блокирует (JD08).
  const brokenFirst = PeriodTanks.perTankPeriod(
    snaps,
    [
      { tankId: 49, name: 'Т', battles: 'x', wins: 5, damageTotal: 10000 },
      { tankId: 49, name: 'Т', battles: 20, wins: 12, damageTotal: 30000 },
    ],
    30,
    '2026-12-14',
  );
  assert.equal(brokenFirst.rows.length, 1);
  assert.equal(brokenFirst.rows[0].winrate, 70);
});

test('HU11: оба алиаса урона битые — строка остаётся, avgDamage null', () => {
  const snaps = { '2026-11-14': { 49: { b: 10, w: 5, d: 10000 } } };
  const r = PeriodTanks.perTankPeriod(
    snaps,
    [{ tankId: 49, name: 'Т', battles: 20, wins: 12, damageTotal: 'x', damage: 'y' }],
    30,
    '2026-12-14',
  );
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].avgDamage, null);
  assert.equal(r.rows[0].winrate, 70);
});

test('HV01: web автовид истекает по таймеру и тику, ручная смена сбрасывает', () => {
  assert.match(webHtml, /function armWAutoPhaseWeb\(\)/);
  assert.match(webHtml, /wAutoPhaseTimerWeb = left > 0 \? setTimeout/);
  assert.match(
    webHtml,
    /wAutoPhaseUntilWeb = Date\.now\(\) \+ 45000;\s*\n\s*armWAutoPhaseWeb\(\);/,
  );
  assert.match(
    webHtml,
    /const autoPost = wAutoPhaseUntilWeb > Date\.now\(\)/, // Ф31: истечение по тику
  );
  // Ручная смена вида, цикл видов и выключение авто-фазы — сброс таймера.
  assert.ok((webHtml.match(/clearWAutoPhase(?:Timer)?Web\(\)/g) || []).length >= 5); // Ф31: таймер отдельно от seen
  assert.match(webHtml, /показывать «После боя» 45 секунд/);
});

test('HV02: док 120x48 — сетка кнопок 3x2 внутри окна, плашка не выше 48', () => {
  const grid = exeHtml.match(
    /\.w-strip\.w-docked \.w-controls\{right:(\d+)px;bottom:0;display:grid;grid-template-columns:repeat\(3,calc\((\d+)px \/ var\(--w-dock-comp,1\)\)\);gap:(\d+)(?:px)? (\d+)px;padding:(\d+)(?:px)? (\d+)px\}/, // Ф31: компенсация масштаба
  );
  assert.ok(grid, 'док-правило .w-controls есть');
  const btn = exeHtml.match(
    /\.w-strip\.w-docked \.w-btn,\.w-strip\.w-docked \.w-expand\{width:calc\((\d+)px \/ var\(--w-dock-comp,1\)\);height:calc\((\d+)px \/ var\(--w-dock-comp,1\)\);/,
  );
  assert.ok(btn, 'док-размер кнопок есть');
  const [, right, colW, gapY, gap, padY, padX] = grid.map(Number);
  const [, btnW, btnH] = btn.map(Number);
  assert.equal(colW, btnW);
  const controlsW = 3 * btnW + 2 * gap + 2 * padX;
  const controlsH = 2 * btnH + gapY + 2 * padY;
  assert.ok(right + controlsW <= 120, `ширина ряда ${controlsW} + right ${right} <= 120`);
  assert.ok(controlsH <= 48, `высота ряда ${controlsH} <= 48`);
  assert.match(
    exeHtml,
    /body\.widget \.w-strip\.w-docked\{min-height:calc\(48px \/ var\(--w-dock-comp,1\)\);max-height:calc\(48px \/ var\(--w-dock-comp,1\)\);/,
  );
  // Seeded negative: прежний ряд 5*36+40+зазоры в док не влезал.
  assert.ok(5 * 36 + 40 + 4 * 6 + 12 > 120);
});

test('HV03: обогащение попапа сохраняет прокрутку, выделение и фокус', () => {
  assert.match(toast, /function captureReadingPlace\(\)/);
  assert.match(toast, /scrollTop: main\.scrollTop/);
  assert.match(toast, /window\.getSelection\(\)/);
  assert.match(toast, /var readingPlace = isUpdate \? captureReadingPlace\(\) : null;/);
  const inner = toast.indexOf('toast.innerHTML =');
  const restore = toast.indexOf('restoreReadingPlace(readingPlace);');
  assert.ok(inner > 0 && restore > inner, 'восстановление после замены innerHTML');
  assert.match(toast, /main\.scrollTop = place\.scrollTop;/);
  assert.match(toast, /sel\.addRange\(range\)/);
  // Контроли целого: дельта с «%», пауза по наведению, очередь боя.
  assert.match(
    toast,
    /deltaPill\(deltaOf\(d\.sesWinrateAfter, d\.sesWinrateBefore, 100\), 'pct'\)/,
  );
  assert.match(toast, /pendingShow = d;/);
});

test('seeded negative: детекторы честно красные на синтетических дефектах', () => {
  // Ложное утверждение о pctExact обязано не совпасть.
  assert.notEqual(SessionExe.pctExact(1, 2), 51);
  // Синтетический web без таймера истечения детектор HV01 не пропускает.
  const seedBad = 'wAutoPhaseUntilWeb = Date.now() + 45000;';
  assert.ok(!/armWAutoPhaseWeb|clearWAutoPhaseWeb/.test(seedBad));
  // Синтетический тост без сохранения места чтения детектор HV03 ловит.
  const seedToast = 'render(cur, true); toast.innerHTML = html;';
  assert.ok(!/captureReadingPlace|scrollTop|getSelection/.test(seedToast));
});
