// pideal228.test.cjs — пакет ПИДЕАЛ 2.2.8 (виджет и попап до идеала,
// приказы пользователя 12 Dec 2026 09:04/09:07/09:09 CET).
// Фаза 1 — дефолты свежего store как есть (пульс вкл, автовид выкл,
// попап снизу справа 6 с); фаза 2 — существующий профиль не ломается
// (модель по классу для любого танка каталога, фолбэк на иконку).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');
const M = require('../renderer/tank3d-model.js');
const Popup = require('../popup-card.js');

const html = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'index.html'), 'utf8');
const toast = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'toast.html'), 'utf8');
const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');

function fakeCanvas(w, h) {
  const ctx = {
    clearRect() {},
    beginPath() {},
    ellipse() {},
    fill() {},
    stroke() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
  };
  return { width: w, height: h, getContext: () => ctx };
}
const maxY = (m) => Math.max(...m.faces.flatMap((f) => f.pts.map((p) => p[1])));

// --- 18: 3D-модель по классам, ствол соединён, катки есть ---
test('ПИДЕАЛ-18: все классы Blitz дают модель с катками и гранями (SPG в Blitz нет)', () => {
  for (const t of ['heavyTank', 'mediumTank', 'lightTank', 'AT-SPG']) {
    // SPG в Blitz нет
    const m = M.buildModel(t, 8, { damage: 400 });
    assert.ok(m && m.faces.length > 150, t + ': граней ' + (m && m.faces.length));
    assert.ok(m.meta.wheels >= 10, t + ': катков ' + m.meta.wheels);
    assert.ok(m.meta.barrelTo[2] > m.meta.barrelFrom[2] + 1, t + ': ствол длинный');
  }
});

test('ПИДЕАЛ-18: ствол начинается внутри маски, зазора нет (SU-122-44)', () => {
  const su = M.buildModel('AT-SPG', 7, { name: 'SU-122-44', damage: 390 });
  const td = M.buildModel('AT-SPG', 7, { name: 'Об. 268', damage: 390 });
  // Низкая рубка SU-122-44 ниже обычной ПТ того же уровня.
  assert.ok(maxY(su) < maxY(td), 'SU ниже: ' + maxY(su).toFixed(2) + ' < ' + maxY(td).toFixed(2));
  // Ствол стартует не дальше носа корпуса — маска перекрывает старт.
  assert.ok(su.meta.barrelFrom[2] < su.meta.hullL / 2, 'старт ствола внутри корпуса/маски');
});

test('ПИДЕАЛ-18: неизвестный класс — null (честный фолбэк на иконку)', () => {
  assert.equal(M.buildModel('', 8), null);
  assert.equal(M.buildModel('bogus', 8), null);
  assert.equal(M.buildModel('SPG', 8), null); // САУ в Blitz нет — честный null
  assert.equal(M.buildModel(null, null), null);
  assert.ok(toast.includes('tankicon'), 'попап показывает иконку при отсутствии модели');
});

test('ПИДЕАЛ-18: калибр по урону и уровень меняют пропорции', () => {
  const small = M.buildModel('mediumTank', 5, { damage: 115 });
  const big = M.buildModel('mediumTank', 10, { damage: 750 });
  assert.ok(big.meta.barrelTo[2] > small.meta.barrelTo[2], 'ствол крупнокалиберного длиннее');
  assert.ok(big.meta.hullL > small.meta.hullL, 'корпус 10 уровня длиннее');
});

test('ПИДЕАЛ-18: вращение 360 рисует на всех углах, попап не тормозит', () => {
  const m = M.buildModel('AT-SPG', 7, { name: 'SU-122-44', damage: 390 });
  for (const a of [0, 45, 90, 135, 180, 225, 270, 315]) {
    assert.ok(M.drawModel(fakeCanvas(280, 208), m, 8, a) > 40, 'угол ' + a);
  }
  const t0 = Date.now();
  for (let i = 0; i < 60; i++) M.drawModel(fakeCanvas(280, 208), m, 8, i * 6);
  assert.ok(Date.now() - t0 < 5000, '60 кадров вращения быстрые');
});

// --- 15: пульс плашки ---
test('ПИДЕАЛ-15: дефолт пульса включён, автовида выключен (свежий store)', () => {
  // ПД: дефолты виджета — renderer/pd228.js (один источник свежего store и сброса).
  const pdDefaults = require('../renderer/pd228.js').widgetDefaults();
  assert.equal(pdDefaults.widgetPulse, true, 'дефолт пульса true');
  assert.equal(pdDefaults.widgetAutoPhase, false, 'дефолт автовида false');
  assert.ok(html.includes('w-plate-pulse-win') && html.includes('w-plate-pulse-loss'));
  assert.ok(html.includes('@keyframes wPlatePulseWin') && html.includes('2.6s'));
  // При фоне 0% пульс не убивается прозрачным фоном.
  assert.ok(
    !html.includes('.w-pulse-win .val,body.widget.w-bg0'),
    'нет правила, гасящего пульс при 0%',
  );
  // ПDN3-230: плашка — при известном исходе (даже без дельт), неизвестный
  // исход даёт нейтральные пилюли без красной плашки поражения.
  assert.ok(html.includes('plate: known'), 'пульс плашки при известном исходе даже без дельт');
  assert.ok(
    html.includes('win: known ? lb.win : null'),
    'неизвестный исход — win:null, не поражение',
  );
});

// --- 16: пилюли/кольца ---
test('ПИДЕАЛ-16: кольцо на процентах виджета, дельта с %', () => {
  assert.ok(html.includes("key === 'winrate' || key === 'survival' || key === 'accuracy'"));
  assert.ok(html.includes('w-valrow'));
  // ПDVN1-230: разделитель по локали (ru запятая, en точка), % на месте.
  assert.ok(html.includes("kind === 'pct' ? Math.abs(r).toFixed(2).replace('.', sep) + '%'"));
});

// --- 17/21: попап угол/время/пауза ---
test('ПИДЕАЛ-17/21: попап снизу справа, дефолт 6 с, варианты 3/5/8/12/никогда', () => {
  const d = Popup.normalizePopupSettings({});
  assert.equal(d.position, 'bottom-right');
  assert.equal(d.durationSec, 6);
  assert.equal(d.model, true);
  assert.deepEqual(Popup.POPUP_DURATION_CHOICES, [3, 5, 8, 12, 0]);
  const pos = Popup.popupPosition(
    'bottom-right',
    { x: 0, y: 0, width: 1920, height: 1040 },
    452,
    292,
    16,
  );
  assert.deepEqual(pos, { x: 1920 - 452 - 16, y: 1040 - 292 - 16 });
  assert.ok(
    toast.includes('mouseenter') && toast.includes('remaining'),
    'пауза при наведении с остатком',
  );
  assert.ok(toast.includes('prefers-reduced-motion'), 'анимации уважают отключение');
});

// --- 19/20: Мастер/медали/совет ---
test('ПИДЕАЛ-19/20: Мастер за бой — лучи и конфетти, медали локальными иконками', () => {
  assert.ok(toast.includes('class="rays"') || toast.includes("'rays'") || toast.includes('rays'));
  assert.ok(toast.includes('masteryGained'));
  assert.ok(
    toast.includes('assets/offline/achievements/wikia/'),
    'медали не удалёнными картинками под CSP',
  );
  assert.ok(main.includes('validateAdvice'), 'ИИ-совет валидируется по цифрам');
  assert.ok(main.includes('aiNetworkEnabled()'), 'главный ИИ-выключатель уважается');
});

// --- узкие ширины/настройки ---
test('ПИДЕАЛ: узкое окно не режет цифры, подсказки настроек читаемы', () => {
  assert.ok(html.includes('@media (max-width:430px)'));
  assert.ok(html.includes('@media (max-width:340px)'));
  assert.ok(html.includes('.w-settings .hint{font-size:12px'));
  assert.ok(html.includes('.w-settings .w-set-check{white-space:normal'));
});

test('распил 2.3.0: tank3d-model-core ≤600, регистрация, реэкспорт ===, порядок загрузки', () => {
  const Core = require('../renderer/tank3d-model-core.js');
  const root = path.join(__dirname, '..');
  assert.equal(M.buildModel, Core.buildModel);
  assert.equal(M.TYPES, Core.TYPES);
  assert.deepEqual(Object.keys(M), ['buildModel', 'drawModel', 'TYPES']);
  assert.deepEqual(M.TYPES, ['heavyTank', 'mediumTank', 'lightTank', 'AT-SPG']);
  assert.ok(Object.isFrozen(M) && Object.isFrozen(Core));
  // XI — настоящий уровень, XII честно клампится к 11 с флагом.
  const xi = M.buildModel('heavyTank', 11, { damage: 560 });
  const xii = M.buildModel('heavyTank', 12, { damage: 560 });
  assert.equal(xi.meta.tier, 11);
  assert.equal(xi.meta.tierClamped, false);
  assert.equal(xii.meta.tier, 11);
  assert.equal(xii.meta.tierClamped, true);
  assert.deepEqual(xii.faces, xi.faces);
  for (const f of ['tank3d-model.js', 'tank3d-model-core.js']) {
    const src = fs.readFileSync(path.join(root, 'renderer', f), 'utf8');
    assert.ok(src.split('\n').length - 1 <= capFor(f, 600), f + ' ≤600 строк');
  }
  assert.ok(
    html.indexOf('tank3d-model-core.js') < html.indexOf('tank3d-model.js'),
    'core грузится перед родителем в index.html',
  );
  // 2.3.0: попап после боя показывает картинку танка как в виджете
  // сессии (tank-image230.js), схематичная модель из toast убрана.
  assert.ok(!toast.includes('tank3d-model'), 'toast.html без процедурной 3D-модели');
  assert.ok(toast.includes('tank-image230.js'), 'toast.html грузит единый resolver картинок');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('renderer/**/*'), 'core покрыт renderer-glob build.files');
  const ordering = fs.readFileSync(path.join(root, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.ok(
    ordering.indexOf('renderer/tank3d-model-core.js') <
      ordering.indexOf('renderer/tank3d-model.js'),
  );
  const startup = fs.readFileSync(path.join(root, 'startup230.js'), 'utf8');
  assert.ok(
    startup.indexOf("'renderer/tank3d-model-core.js'") <
      startup.indexOf("'renderer/tank3d-model.js'"),
  );
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['renderer/tank3d-model-core.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    !('tank3d-model.js' in ratchet.grandfatheredRenderer) ||
      ratchet.grandfatheredRenderer['tank3d-model.js'] > 600,
    'grandfatheredRenderer только для >600: tank3d-model.js',
  ); // фаза32
  // Браузерный глобал: core+родитель без module, как defer-скрипты.
  const vm = require('node:vm');
  const ctx = { console };
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(
    fs.readFileSync(path.join(root, 'renderer', 'tank3d-model-core.js'), 'utf8'),
    ctx,
  );
  vm.runInContext(fs.readFileSync(path.join(root, 'renderer', 'tank3d-model.js'), 'utf8'), ctx);
  assert.equal(typeof ctx.Tank3DModel.drawModel, 'function');
  assert.equal(ctx.Tank3DModel.buildModel, ctx.Tank3DModelCore.buildModel);
  assert.equal(ctx.Tank3DModel.TYPES, ctx.Tank3DModelCore.TYPES);
  const m = ctx.Tank3DModel.buildModel('AT-SPG', 7, { name: 'SU-122-44', damage: 390 });
  assert.ok(m.faces.length > 40 && m.meta.wheels === 12);
  assert.ok(ctx.Tank3DModel.drawModel(fakeCanvas(280, 208), m, 8, 45) > 40);
});
