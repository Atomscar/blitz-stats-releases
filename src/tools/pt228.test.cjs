// pt228.test.cjs — пакет ПТ 2.2.8 (таблица техники: пилюли по всем
// параметрам + колонки + ложные данные + мерцание + сетка + select,
// приказы пользователя 12 Dec 2026 08:48–08:55 CET).
// Фаза 1 — свежий store с дефолтами (колонки не включаем перед
// проверкой); фаза 2 — существующий профиль и известные значения.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Pt = require('../renderer/pt228.js');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

// Известные значения: карьера танка и сессия на нём.
const ROW = {
  battles: 100,
  wins: 60,
  losses: 40,
  damage: 180000,
  damageReceived: 120000,
  frags: 110,
  survived: 45,
  winSurvived: 35,
  shots: 1000,
  hits: 840,
  xp: 70000,
  capture: 50,
  droppedCapture: 30,
  spotted: 120,
  battleTime: 30000,
};
const SES = {
  battles: 10,
  wins: 7,
  damage: 20000,
  stats: {
    losses: 3,
    damageReceived: 10000,
    frags: 15,
    survived: 6,
    winSurvived: 5,
    shots: 110,
    hits: 95,
    xp: 8000,
    capture: 6,
    droppedCapture: 2,
    spotted: 14,
    battleTime: 3200,
  },
};
const delta = (key, row, ses) =>
  Pt.columnDelta(Pt.BY_KEY[key], row || ROW, ses === undefined ? SES : ses);
const value = (key, row) => Pt.columnValue(Pt.BY_KEY[key], row || ROW);

// --- Фаза 1: свежий store, дефолты как есть ---
test('ПТ-2 фаза1: дефолтные колонки свежего store — прежний разумный набор', () => {
  assert.deepEqual(Pt.normalizeColumns(null), [
    'mastery',
    'battles',
    'wins',
    'winrate',
    'avgDamage',
    'accuracy',
    'survival',
    'avgXp',
  ]);
  assert.deepEqual(Pt.normalizeColumns(undefined), Pt.DEFAULT_COLUMNS);
  assert.deepEqual(Pt.normalizeColumns('битый'), Pt.DEFAULT_COLUMNS);
  assert.deepEqual(Pt.normalizeColumns([]), Pt.DEFAULT_COLUMNS);
});

test('ПТ-2 фаза2: выбор пользователя сохраняется, мусор и дубли отбрасываются, порядок реестра', () => {
  assert.deepEqual(Pt.normalizeColumns(['spotted', 'battles', 'battles', 'нет-такой']), [
    'battles',
    'spotted',
  ]);
  assert.equal(Pt.normalizeColumns(Pt.COLUMNS.map((c) => c.key)).length, Pt.COLUMNS.length);
  assert.ok(main.includes("ipcMain.handle('set-vehicles-columns'"), 'IPC сохранения колонок');
  assert.ok(
    main.includes('vehiclesColumns: Pt228.normalizeColumns(store.vehiclesColumns)'),
    'колонки отдаются в состояние',
  );
});

// --- П.1: пилюли по всем параметрам, сверка с базой сессии ---
test('ПТ-1: значения всех колонок на известных тоталах', () => {
  assert.equal(value('battles'), 100);
  assert.equal(value('wins'), 60);
  assert.equal(value('losses'), 40);
  assert.equal(value('winrate'), 60);
  assert.equal(value('avgDamage'), 1800);
  assert.equal(value('damage'), 180000);
  assert.equal(value('avgDamageReceived'), 1200);
  assert.equal(value('damageRatio'), 1.5);
  assert.equal(value('accuracy'), 84);
  assert.equal(value('survival'), 45);
  assert.equal(value('winSurvival'), 35);
  assert.equal(value('avgXp'), 700);
  assert.equal(value('fragsPerBattle'), 1.1);
  assert.equal(value('deaths'), 55);
  assert.equal(value('kdRatio'), 2);
  assert.equal(value('spottedPerBattle'), 1.2);
  assert.equal(value('shotsPerBattle'), 10);
  assert.equal(value('capturePerBattle'), 0.5);
  assert.equal(value('droppedPerBattle'), 0.3);
  assert.equal(value('avgBattleTime'), 300);
});

test('ПТ-1: дельты сверены с базой начала сессии (90 боёв до сессии)', () => {
  // База: 53/90=58,89% винрейт; 160000/90=1778 урон; 745/890=83,71% точность;
  // 39/90=43,33% выживаемость; 62000/90=689 опыт.
  assert.equal(delta('battles').v, 10);
  assert.equal(delta('wins').v, 7);
  assert.equal(delta('losses').v, 3);
  assert.equal(delta('losses').invert, true);
  assert.equal(delta('winrate').v, 1.11);
  assert.equal(delta('winrate').kind, 'pct');
  // Финализация 2.3.0: дельта среднего урона с точностью до сотых, как
  // winrate/accuracy выше: 1800 - 160000/90 = 22,22 (раньше округлялась до 22).
  assert.equal(delta('avgDamage').v, 22.22);
  assert.equal(delta('damage').v, 20000);
  assert.equal(delta('avgDamageReceived').invert, true);
  assert.equal(delta('damageRatio').v, 0.05);
  assert.equal(delta('accuracy').v, 0.29);
  assert.equal(delta('survival').v, 1.67);
  assert.equal(delta('winSurvival').v, 1.67);
  assert.equal(delta('avgXp').v, 11.11); // та же точность до сотых: 700 - 62000/90
  assert.equal(delta('xp').v, 8000);
  assert.equal(delta('fragsPerBattle').v, 0.04);
  assert.equal(delta('frags').v, 15);
  assert.equal(delta('deaths').v, 4);
  assert.equal(delta('deaths').invert, true);
  assert.equal(delta('kdRatio').v, 0.14);
  assert.equal(delta('spottedPerBattle').v, 0.02);
  assert.equal(delta('spotted').v, 14);
  assert.equal(delta('capturePerBattle').v, 0.01);
  assert.equal(delta('avgBattleTime').v, 2.22); // точность до сотых, как выше
  assert.equal(delta('mastery'), null);
});

test('ПТ-1: без базы пилюль нет — нет сессии, новый танк, противоречие', () => {
  for (const c of Pt.COLUMNS) assert.equal(delta(c.key, ROW, null), null, c.key);
  const fresh = Object.assign({}, ROW, { battles: 10 });
  assert.equal(delta('winrate', fresh), null);
  assert.equal(delta('avgDamage', fresh), null);
  assert.equal(delta('battles', fresh).v, 10);
  assert.equal(delta('wins', fresh).v, 7);
  const contra = Object.assign({}, ROW, { battles: 5 });
  assert.equal(delta('battles', contra), null);
  // Старая база трекинга без spotted: дельты засвета честно нет.
  const oldSes = JSON.parse(JSON.stringify(SES));
  delete oldSes.stats.spotted;
  assert.equal(delta('spotted', ROW, oldSes), null);
  assert.equal(delta('spottedPerBattle', ROW, oldSes), null);
});

// --- П.3: ложные данные ---
test('ПТ-3: нет детальных счётчиков при боях — «—» везде, не 0,00%', () => {
  const t = Pt.honestTotals({ battles: 50, wins: 20, damage: 0, survived: 0, shots: 0, xp: 0 });
  assert.equal(t.detailMissing, true);
  assert.equal(Pt.columnValue(Pt.BY_KEY.survival, t), null);
  assert.equal(Pt.columnValue(Pt.BY_KEY.avgDamage, t), null);
  assert.equal(Pt.columnValue(Pt.BY_KEY.accuracy, t), null);
  assert.equal(Pt.columnValue(Pt.BY_KEY.avgXp, t), null);
  assert.equal(Pt.columnValue(Pt.BY_KEY.winrate, t), 40);
  // CY05-230: известный урон при отсутствующих остальных деталях —
  // деталь частично есть, «—» только у отсутствующих счётчиков.
  const min = Pt.honestTotals({ battles: 50, wins: 20, damage: 90000 });
  assert.equal(min.detailMissing, false);
  assert.equal(min.damage, 90000);
  assert.equal(Pt.columnValue(Pt.BY_KEY.survival, min), null);
});

test('ПТ-3: деталь есть, выживаний реально 0 — настоящие 0,00% остаются', () => {
  const t = Pt.honestTotals({
    battles: 3,
    wins: 1,
    damage: 2400,
    survived: 0,
    shots: 30,
    hits: 20,
    xp: 900,
    frags: 1,
  });
  assert.equal(t.detailMissing, false);
  assert.equal(Pt.columnValue(Pt.BY_KEY.survival, t), 0);
  assert.equal(Pt.columnValue(Pt.BY_KEY.avgDamage, t), 800);
  assert.equal(Pt.columnValue(Pt.BY_KEY.fragsPerBattle, t), 1 / 3); // DH0804-BK09: истинное значение, показ округляет сам
});

test('ПТ-3: источник починен — spotted не выбрасывается, тоталы в строке', () => {
  // Распил main.js порция 3 (2.3.0): tankStatsEntry дословно в main-core3-230.js.
  const core3 = fs.readFileSync(path.join(__dirname, '..', 'main-core3-230.js'), 'utf8');
  assert.ok(core3.includes('spotted: capped(st.spotted'), 'tankStatsEntry сохраняет spotted'); // Ф31
  // Распил main.js порция 2 (2.3.0): TRACK_STAT_KEYS дословно в main-core2-230.js.
  const core2 = fs.readFileSync(path.join(__dirname, '..', 'main-core2-230.js'), 'utf8');
  assert.ok(core2.includes("'battleTime', 'spotted'"), 'TRACK_STAT_KEYS включает spotted');
  assert.ok(main.includes('Pt228.honestTotals(s)'), 'строки техники через honestTotals');
  assert.ok(html.includes('detailMissing'), 'честная подпись о танках без детали');
});

// --- П.4: мерцание, точечный патч ---
test('ПТ-4: тик без изменений = 0 перерисовок строк, одна строка = одна', () => {
  const rows = [
    { id: '1', html: 'a' },
    { id: '2', html: 'b' },
  ];
  assert.deepEqual(
    Pt.patchPlan(
      rows,
      rows.map((r) => ({ ...r })),
    ),
    { structural: false, changed: [] },
  );
  assert.deepEqual(
    Pt.patchPlan(rows, [
      { id: '1', html: 'a' },
      { id: '2', html: 'c' },
    ]).changed,
    ['2'],
  );
  assert.equal(
    Pt.patchPlan(rows, [
      { id: '2', html: 'b' },
      { id: '1', html: 'a' },
    ]).structural,
    true,
  );
  assert.equal(Pt.patchPlan(rows, [{ id: '1', html: 'a' }]).structural, true);
  assert.ok(html.includes('tryPatchVehiclesTick'), 'патч по тику подключён');
  assert.ok(html.includes('__vehPatchStats'), 'замер перерисовок для харнесса');
  assert.ok(
    html.includes('#bgFx{position:fixed;inset:0;width:100%;height:100%;z-index:0'),
    'частицы не поверх текста',
  );
});

// --- П.5: строгая сетка ---
test('ПТ-5: фиксированные ширины, слот пилюли, скролл с max-height, липкая шапка', () => {
  assert.ok(
    html.includes('.veh-scroll{overflow:auto;max-height:calc(72vh / var(--ui-zoom,1))'),
    'ПED8-230: vh-cap компенсирован зумом',
  );
  assert.ok(
    html.includes('.veh-pill-slot{display:block;height:18px;margin-top:2px;text-align:right}'),
  );
  assert.ok(html.includes('.veh-table{table-layout:fixed}'));
  assert.ok(html.includes('<colgroup><col style="width:176px">'));
  assert.ok(html.includes('Пилюли — изменение с начала сессии'), 'база дельт подписана');
});

// --- П.6: select/поля не сбрасываются тиком ---
test('ПТ-6: правила сохранения полей — select/текст да, пароль никогда', () => {
  assert.equal(Pt.shouldPreserveField({ id: 'inCmpA', tag: 'SELECT' }), true);
  assert.equal(Pt.shouldPreserveField({ id: 'inTankopediaExe', tag: 'SELECT' }), true);
  assert.equal(Pt.shouldPreserveField({ id: 'inNickMain', tag: 'INPUT', type: 'text' }), true);
  assert.equal(Pt.shouldPreserveField({ id: 'inDiagReport', tag: 'TEXTAREA' }), true);
  assert.equal(Pt.shouldPreserveField({ id: 'inKeySet', tag: 'INPUT', type: 'password' }), false);
  assert.equal(Pt.shouldPreserveField({ id: 'x', tag: 'INPUT', type: 'hidden' }), false);
  assert.equal(Pt.shouldPreserveField({ tag: 'SELECT' }), false);
  assert.ok(html.includes('let cmpTankA'), 'состояние выбора сравнения');
  assert.ok(html.includes('tankDirectoryOpts(cmpTankA,'), 'selected в опциях сравнения'); // Ф31
  assert.ok(html.includes('tankDirectoryOpts(tankopediaTankId)'), 'selected в Tankopedia');
  assert.ok(
    html.includes('snapshotFormState') && html.includes('restoreFormState'),
    'общее сохранение полей',
  );
});

// --- Упаковка и размер модуля ---
test('ПТ: модуль в build.files, ≤600 строк, скрипт подключён', () => {
  assert.ok(
    pkg.build.files.includes('renderer/**/*') /* CW33: renderer/pt228.js покрыт renderer-glob */,
  );
  assert.ok(html.includes('<script src="pt228.js" defer></script>'));
  const lines = fs.readFileSync(path.join(root, 'renderer', 'pt228.js'), 'utf8').split('\n').length;
  assert.ok(lines <= 600, 'строк: ' + lines);
});
