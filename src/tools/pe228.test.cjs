// pe228.test.cjs — пакет ПЭ 2.2.8 (покрытие ТТХ Tankopedia; скриншот
// пользователя 12 Dec 2026 08:52 CET: Type 59, 94 боя — «Данных по
// танку нет»). Причина: рендерер спрашивал несуществующий
// TankSpecs.get() и p.profile.gun у плоского профиля — пусто для всех
// танков; плюс отрицательный кэш профиля навсегда. До пакета в
// таблице ТТХ было 724 из 742 танков каталога.
// Фаза 1 — свежий store с дефолтами (ключа нет, кэша нет: только
// локальные данные); фаза 2 — существующий профиль/кэш и API.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Pe = require('../renderer/pe228.js');
const P1 = require('../renderer/p1-features.js');
const Specs = require('../renderer/tank-specs.js');
const TankCompare = require('../tank-compare.js');
const SectionA3 = require('../section-a3.js');
const WgAccuracy = require('../wg-accuracy.js');

const root = path.join(__dirname, '..');
const catalog = JSON.parse(
  fs.readFileSync(path.join(root, 'assets', 'offline', 'data', 'tanks.json'), 'utf8'),
).tanks;
const html = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const metaOf = (id) => catalog.find((t) => t.id === id) || null;

// --- Фаза 1: свежий store, дефолты, ключа и сети нет ---
test('ПЭ-1 фаза1: покрытие каталога ТТХ — 742 из 742, без данных 0', () => {
  const cov = Pe.coverage(catalog, Specs);
  assert.equal(cov.total, 742);
  assert.equal(cov.withSpecs, 742);
  assert.equal(cov.withoutSpecs, 0);
  assert.deepEqual(cov.without, []);
});

test('ПЭ-1 фаза1: Type 59 (id 49) даёт ТТХ без ключа и сети', () => {
  const spec = P1.tankSpec(49, Specs);
  assert.equal(spec.available, true);
  assert.deepEqual(
    [
      spec.hp,
      spec.speed,
      spec.viewRange,
      spec.damage,
      spec.penetration,
      spec.reload,
      spec.dpm,
      spec.tier,
    ],
    [1370, 56, 260, 280, 181, 8.7, 1931, 8],
  );
  const local = Pe.localProfile(49, metaOf(49), spec);
  assert.equal(local.hasData, true);
  assert.equal(local.source, 'local');
  assert.equal(local.name, 'Type 59');
  assert.equal(local.armorHull, null); // брони в локальной таблице нет — честный null
  const view = Pe.tankopediaRows(spec, local, {
    name: 'Type 59',
    tierRu: 'VIII уровень',
    nationRu: 'Китай',
    typeRu: 'Средний танк',
  });
  assert.equal(view.available, true);
  const text = view.rows.map((r) => r.join(' ')).join('\n');
  assert.match(text, /HP 1\s?370/);
  assert.match(text, /урон 280 · пробитие 181 мм · перезарядка 8,7 с · ДПМ 1\s?931/); // Ф31: подпись ДПМ по-русски
  assert.doesNotMatch(text, /null|undefined|NaN/);
});

test('ПЭ-1 фаза1: выборка по уровням/нациям/классам — везде есть ТТХ', () => {
  const sample = [
    25937, // Mark I Male, I, uk, ТТ (был без ТТХ)
    577, // FT, I, france, СТ, барабан
    8801, // O-I Experimental, V, japan, ТТ (был без ТТХ)
    10081, // O-I, VI, japan, ТТ (был без ТТХ)
    24177, // LEY-1 Defender, VIII, other, ЛТ, барабан (был без ТТХ)
    25201, // Relic D3, IX, other, ПТ, дозарядка (был без ТТХ)
    9313, // Type 4 Heavy, IX, japan, ТТ (был без ТТХ)
    31009, // Jezevec, VIII, usa, СТ, барабан (был без ТТХ)
    23425, // Zmije, X, european, ПТ (был без ТТХ)
    7169, // IS-7, X, ussr, ТТ
  ];
  for (const id of sample) {
    const spec = P1.tankSpec(id, Specs);
    assert.equal(spec.available, true, 'нет ТТХ у ' + id);
    assert.ok(spec.hp > 0 && spec.damage > 0 && spec.dpm > 0, 'пустые цифры у ' + id);
    const view = Pe.tankopediaRows(spec, Pe.localProfile(id, metaOf(id), spec), {
      name: metaOf(id).name,
    });
    assert.equal(view.available, true, 'пустая Tankopedia у ' + id);
    assert.doesNotMatch(view.rows.map((r) => r.join(' ')).join(' '), /null|undefined|NaN/);
  }
  // Известные значения дополненных из tanks.pb 11.22 (12 Dec 2026):
  assert.deepEqual(Specs.tanks[8801], [800, 27, 240, 170, 125, 7.9, 1291, 0, 400000, 0, 5, 0]);
  assert.deepEqual(Specs.tanks[10081], [1140, 25, 240, 460, 120, 18.6, 1484, 0, 885000, 0, 6, 0]);
  assert.deepEqual(Specs.tanks[9313], [2280, 30, 250, 490, 241, 15.4, 1909, 0, 3640000, 0, 9, 0]);
  assert.deepEqual(Specs.tanks[25937], [340, 38, 220, 45, 46, 6.1, 443, 1, 20, 0, 1, 2]);
  // Барабан/дозарядка: перезарядки одного выстрела нет, DPM есть.
  for (const id of [23617, 24177, 25201, 31009]) {
    assert.equal(Specs.tanks[id][5], null, 'reload у ' + id);
    assert.ok(Specs.tanks[id][6] > 0, 'dpm у ' + id);
  }
});

test('ПЭ-1 фаза1: каждый уровень, нация и класс каталога покрыты', () => {
  const cov = Pe.coverage(catalog, Specs);
  assert.equal(cov.withoutSpecs, 0);
  for (const key of ['tier', 'nation', 'type']) {
    const values = new Set(catalog.map((t) => t[key]));
    assert.ok(values.size >= 4, key);
    for (const v of values) {
      const rows = catalog.filter((t) => t[key] === v);
      assert.ok(
        rows.every((t) => P1.tankSpec(t.id, Specs).available),
        key + '=' + v,
      );
    }
  }
});

test('ПЭ-1 фаза1: неизвестный танк — честная причина и путь обновления, не пустота', () => {
  const spec = P1.tankSpec(999999, Specs);
  assert.equal(spec.available, false);
  const noMeta = Pe.localProfile(999999, null, spec);
  assert.equal(noMeta.hasData, false);
  const view = Pe.tankopediaRows(spec, noMeta, { name: 'Танк 999999' });
  assert.equal(view.available, false);
  assert.match(view.note, /Обновите приложение/);
  // Танк аккаунта известен по статистике, но ТТХ нет: базовое есть.
  const playedMeta = { name: 'Новый танк', tier: 8, nation: 'usa', type: 'mediumTank' };
  const local = Pe.localProfile(999999, playedMeta, spec);
  assert.equal(local.hasData, true);
  assert.equal(local.hp, null);
  const view2 = Pe.tankopediaRows(spec, local, { name: 'Новый танк', tierRu: 'VIII уровень' });
  assert.equal(view2.available, false);
  assert.match(view2.note, /локальном справочнике/);
});

test('ПЭ-1 фаза1: справочник — 742 танка, сыгранные первыми, hasSpecs честный', () => {
  const metaMap = {};
  catalog.forEach((t) => {
    metaMap[t.id] = t;
  });
  const rows = Pe.directoryRows(metaMap, Specs, [
    { tankId: 49, battles: 94, name: 'Type 59', tier: 8, nation: 'china', type: 'mediumTank' },
    { tankId: 999999, battles: 3, name: 'Новый танк', tier: 8, nation: 'usa', type: 'mediumTank' },
  ]);
  assert.equal(rows.length, 743);
  assert.equal(rows[0].tankId, 49);
  assert.equal(rows[0].battles, 94);
  assert.equal(rows[0].hasSpecs, true);
  const unknown = rows.find((r) => r.tankId === 999999);
  assert.equal(unknown.hasSpecs, false);
  assert.equal(rows.filter((r) => r.hasSpecs).length, 742);
});

// --- Фаза 2: существующий профиль, кэш и энциклопедия ---
test('ПЭ-2 фаза2: профиль API дополняется локальным, локальный не кэшируется', () => {
  const local = Pe.localProfile(49, metaOf(49), P1.tankSpec(49, Specs));
  assert.equal(Pe.shouldCacheProfile(local), false);
  assert.equal(Pe.shouldCacheProfile({ hasData: false }), false);
  const api = {
    tankId: 49,
    hasData: true,
    source: 'api',
    name: 'Type 59',
    tier: 8,
    nation: 'china',
    type: 'mediumTank',
    image: 'x.webp',
    hp: 1370,
    speed: null,
    damage: null,
    penetration: null,
    dpm: null,
    reload: null,
    viewRange: null,
    depression: -5,
    aimTime: 1.9,
    dispersion: 0.36,
    armorHull: { front: 100, sides: 80, rear: 45 },
    armorTurret: { front: 200, sides: 130, rear: 60 },
    enginePower: 520,
    weight: 36000,
  };
  const merged = Pe.mergeProfile(api, local);
  assert.equal(merged.source, 'api+local');
  assert.equal(merged.damage, 280);
  assert.equal(merged.penetration, 181);
  assert.equal(merged.depression, -5); // API-значения не затираются
  assert.equal(Pe.shouldCacheProfile(merged), false); // CQ10: api+local не замораживаем в кэше
  assert.equal(Pe.mergeProfile({ hasData: false }, local), local);
  const view = Pe.tankopediaRows(P1.tankSpec(49, Specs), merged, { name: 'Type 59' });
  const text = view.rows.map((r) => r.join(' ')).join('\n');
  assert.match(text, /Броня \(лоб\/борт\/корма\).*корпус 100 \/ 80 \/ 45 мм/);
  assert.match(text, /УВН \/ сведение \/ разброс.*−5° · 1,9 с · 0,36 м/);
});

test('ПЭ-2 фаза2: сравнение и полосы получают те же данные (Type 59, Jezevec, O-I)', () => {
  const names = { 49: 'Type 59', 31009: 'Jezevec', 10081: 'O-I' };
  const cmp = TankCompare.compareTanks(49, 31009, { specs: Specs, names: names, classes: {} });
  assert.equal(cmp.tankA.hasSpecs, true);
  assert.equal(cmp.tankB.hasSpecs, true);
  const dmg = cmp.rows.find((r) => r.key === 'damage');
  assert.ok(dmg, 'строка урона в сравнении');
  const bands = SectionA3.distributionBands(Specs, 10081);
  assert.ok(bands && bands.bands.length > 0 && bands.tier === 6, 'полосы ТТХ для O-I');
});

test('ПЭ-2 фаза2: обновление справочника по game_version/tanks_updated_at (П5) цело', () => {
  assert.equal(
    WgAccuracy.encyclopediaInvalidation(
      { gameVersion: '11.22', tanksUpdatedAt: 1 },
      { gameVersion: '11.23', tanksUpdatedAt: 1 },
    ).invalidate,
    true,
  );
  assert.equal(
    WgAccuracy.encyclopediaInvalidation(
      { gameVersion: '11.22', tanksUpdatedAt: 1 },
      { gameVersion: '11.22', tanksUpdatedAt: 2 },
    ).invalidate,
    true,
  );
  assert.equal(
    WgAccuracy.encyclopediaInvalidation(
      { gameVersion: '11.22', tanksUpdatedAt: 1 },
      { gameVersion: '11.22', tanksUpdatedAt: 1 },
    ).invalidate,
    false,
  );
  assert.ok(main.includes('delete tankProfileCache[id]'), 'инвалидация чистит кэш профилей');
});

test('ПЭ-2 фаза2: совет по оборудованию — по классу танка, не всегда про СТ', () => {
  const ht = Pe.equipmentAdviceText(P1, 'heavyTank', 10);
  const lt = Pe.equipmentAdviceText(P1, 'lightTank', 8);
  assert.match(ht, /Улучшенная броня/);
  assert.match(lt, /Маскировочная сеть/);
  assert.notEqual(ht, lt);
  assert.equal(Pe.equipmentAdviceText(P1, '', 8), '');
});

test('ПЭ-2: wiring — нет мёртвых TankSpecs.get/p.profile, pe228 в пакете', () => {
  assert.ok(!html.includes('TankSpecs.get(Number'), 'рендерер не зовёт несуществующий get');
  assert.ok(!html.includes('p.profile.gun'), 'рендерер не ждёт вложенный profile');
  assert.ok(html.includes('P1.tankSpec(Number(id), window.TankSpecs)'));
  assert.ok(html.includes('window.Pe228.tankopediaRows'));
  assert.ok(html.includes('<script src="pe228.js" defer></script>'));
  // ОПТ230: тот же ленивый путь, что у pek228 (см. pek228.test.cjs):
  // main грузит pe228 через lazyRequire-прокси, настоящий require —
  // при первом обращении внутри обработчика. Спецификатор и покрытие
  // build.files сверяем матчером pack-completeness, не подстрокой.
  assert.ok(main.includes("const Pe228 = lazyRequire('./renderer/pe228.js')"));
  const { moduleSpecs, coveredByFiles } = require('./pack-completeness.js');
  assert.ok(moduleSpecs(path.join(root, 'main.js')).includes('./renderer/pe228.js'));
  assert.equal(coveredByFiles('renderer/pe228.js', pkg.build.files), true);
  assert.equal(
    coveredByFiles('renderer/pe228.js', ['renderer/**/*', '!renderer/pe228.js']),
    false,
    'матчер не ослаблен: позднее исключение снимает покрытие',
  );
  assert.ok(main.includes('Pe228.localProfile(id,'));
  assert.ok(!main.includes('tankProfileCache[id] = p;'), 'отрицательный кэш убран');
  assert.ok(
    pkg.build.files.includes('renderer/**/*') /* CW33: renderer/pe228.js покрыт renderer-glob */,
    'pe228.js в build.files',
  );
  // Единый источник версии: первая запись changelog.json, не число.
  assert.equal(
    pkg.version,
    JSON.parse(fs.readFileSync(path.join(root, 'changelog.json'), 'utf8'))[0].version,
  );
});

test('UP-H1: localProfile tier 10/11/12 сохраняется, 16 — null', () => {
  const tierOf = (tier) => Pe.localProfile(1, { name: 'KR-1', tier }, null).tier;
  // Ф31: справочник до XV (ПDH1224D16-ZCN03).
  assert.deepEqual([tierOf(10), tierOf(11), tierOf(12), tierOf(16)], [10, 11, 12, null]);
});
