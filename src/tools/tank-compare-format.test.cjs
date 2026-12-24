// tank-compare-format.test.cjs — 2.3.0, распил порция 1: чистые
// форматтеры/better-хелперы вынесены из tank-compare.js (685->549)
// в tank-compare-format.js ради ratchet ≤600. Известные значения,
// реэкспорт API tank-compare и регистрация модуля в упаковке.
// Запуск: node --test tools/tank-compare-format.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const F = require('../tank-compare-format.js');
const TC = require('../tank-compare.js');

test('распил: коды типа орудия/танка/класса — известные значения', () => {
  assert.equal(F.gunTypeRu(0), 'Обычное');
  assert.equal(F.gunTypeRu(1), 'Барабан');
  assert.equal(F.gunTypeRu(2), 'Дозарядка');
  assert.equal(F.gunTypeRu(3), null);
  assert.equal(F.gunTypeRu(null), null);
  assert.equal(F.tankTypeRu(0), 'Исследуемый');
  assert.equal(F.tankTypeRu(1), 'Премиум');
  assert.equal(F.tankTypeRu(2), 'Коллекционный');
  assert.equal(F.tankTypeRu(9), null);
  assert.equal(F.tankClassRu('heavyTank'), 'Тяжёлый танк');
  assert.equal(F.tankClassRu('mediumTank'), 'Средний танк');
  assert.equal(F.tankClassRu('lightTank'), 'Лёгкий танк');
  assert.equal(F.tankClassRu('AT-SPG'), 'ПТ-САУ');
  assert.equal(F.tankClassRu('SPG'), null);
  assert.equal(F.tankClassRu(null), null);
});

test('распил: camoRu/armorRu/gunDepressionRu — формат и невозможное', () => {
  // П23CK-HK09: десятичная запятая по-русски, не точка.
  assert.equal(F.camoRu([27.84, 17.2, 7.2]), '27,8 / 17,2 / 7,2');
  assert.equal(F.camoRu([27.8, null, null]), '27,8 / — / —');
  assert.equal(F.camoRu([10, 20, 5]), null); // порядок still>=moving
  assert.equal(F.camoRu([101, 0, 0]), null);
  assert.equal(F.camoRu('27.8'), null);
  assert.equal(F.armorRu({ front: 240, side: 100, rear: 60 }), '240 / 100 / 60 мм');
  assert.equal(F.armorRu({ front: 240, sides: 90, rear: 60 }), '240 / 90 / 60 мм');
  assert.equal(F.armorRu({ front: 10001 }), null);
  assert.equal(F.armorRu(null), null);
  assert.equal(F.gunDepressionRu({ depression: -8, elevation: 20 }), '−8° / +20°');
  // П28MX28-MX04: ненулевой угол ниже разрешения показа — не ложное
  // «0°», вся пара неизвестна; точный ноль — «0°» без знака (JD13).
  assert.equal(F.gunDepressionRu({ depression: -0.4, elevation: null }), null);
  assert.equal(F.gunDepressionRu({ depression: 0, elevation: 0 }), '0° / 0°');
  assert.equal(F.gunDepressionRu({ depression: 5 }), null);
  assert.equal(F.gunDepressionRu({ depression: -91, elevation: 10 }), null);
});

test('распил: better-хелперы — лексикографика и неизвестное', () => {
  assert.equal(F.betterOf(5, 3, 'high'), 'a');
  assert.equal(F.betterOf(5, 3, 'low'), 'b');
  assert.equal(F.betterOf(3, 3, 'high'), 'tie');
  assert.equal(F.betterOf(null, 3, 'high'), null);
  assert.equal(F.betterOf(5, 3, null), null);
  assert.equal(
    F.armorBetter({ front: 100, side: 80, rear: 50 }, { front: 100, side: 20, rear: 10 }),
    'a',
  );
  assert.equal(
    F.armorBetter({ front: 100, side: 80, rear: 50 }, { front: 100, side: 80, rear: 50 }),
    'tie',
  );
  assert.equal(F.armorBetter({ front: 100, rear: 50 }, { front: 100, side: 20, rear: 10 }), null);
  assert.equal(F.camoBetter([27.8, 17.2, 7.2], [27.8, 17.2, 7.0]), 'a');
  assert.equal(F.camoBetter([27.8, 17.2, 7.2], [27.8, 17.2, 7.2]), 'tie');
  assert.equal(F.camoBetter([27.8], [27.8, 10]), null);
  assert.equal(
    F.gunDepressionBetter({ depression: -8, elevation: 20 }, { depression: -5, elevation: 25 }),
    'a',
  );
  assert.equal(
    F.gunDepressionBetter({ depression: -8, elevation: 20 }, { depression: -8, elevation: 25 }),
    'b',
  );
  assert.equal(F.gunDepressionBetter({ elevation: 20 }, { elevation: 5 }), 'a');
});

test('П24T-234: неизвестный угол УВН с обеих сторон — не ничья', () => {
  // Склонение неизвестно у обоих, возвышение равно («— / +10°»):
  // неизвестный угол мог различаться — «неизвестно», не ничья.
  assert.equal(F.gunDepressionBetter({ elevation: 10 }, { elevation: 10 }), null);
  // Склонение равно, возвышение неизвестно у обоих («−5° / —»).
  assert.equal(F.gunDepressionBetter({ depression: -5 }, { depression: -5 }), null);
  // Полностью известные равные углы — честная ничья.
  assert.equal(
    F.gunDepressionBetter({ depression: -5, elevation: 10 }, { depression: -5, elevation: 10 }),
    'tie',
  );
  // Честный победитель по известному различающемуся углу сохраняется.
  assert.equal(F.gunDepressionBetter({ elevation: 20 }, { elevation: 5 }), 'a');
  assert.equal(F.gunDepressionBetter({ depression: -8 }, { depression: -5 }), 'a');
  assert.equal(
    F.gunDepressionBetter({ depression: -5, elevation: 20 }, { depression: -5, elevation: 10 }),
    'a',
  );
  // Тот же класс у брони и маскировки: неизвестный компонент с обеих
  // сторон при равных остальных — «неизвестно», не ничья.
  assert.equal(F.armorBetter({ front: 100, rear: 50 }, { front: 100, rear: 50 }), null);
  assert.equal(F.camoBetter([27.8], [27.8]), null);
});

test('распил: API tank-compare прежний, реэкспорт — те же функции', () => {
  assert.equal(TC.tankClassRu, F.tankClassRu);
  assert.equal(TC.armorRu, F.armorRu);
  assert.equal(TC.gunDepressionRu, F.gunDepressionRu);
  assert.equal(TC.camoRu, F.camoRu);
  const byKey = Object.fromEntries(TC.SPEC_FIELDS.map((f) => [f.key, f]));
  assert.equal(byKey.gunType.format, F.gunTypeRu);
  assert.equal(byKey.tankType.format, F.tankTypeRu);
  assert.equal(byKey.tankClass.format, F.tankClassRu);
  assert.equal(byKey.armorHull.format, F.armorRu);
  assert.equal(byKey.gunDepression.format, F.gunDepressionRu);
  assert.equal(byKey.camo.format, F.camoRu);
});

test('распил: оба модуля ≤600, новый в build.files и asar-ordering', () => {
  const lines = (name) => fs.readFileSync(path.join(SRC, name), 'utf8').split('\n').length - 1;
  assert.ok(
    lines('tank-compare.js') <= capFor('tank-compare.js', 600),
    'tank-compare ' + lines('tank-compare.js'),
  );
  assert.ok(
    lines('tank-compare-format.js') <= capFor('tank-compare-format.js', 600),
    'tank-compare-format ' + lines('tank-compare-format.js'),
  );
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('tank-compare-format.js'), 'нет в build.files');
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8');
  assert.ok(ordering.split('\n').includes('tank-compare-format.js'), 'нет в asar-ordering');
  const baseline = JSON.parse(
    fs.readFileSync(path.join(SRC, 'tools', 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    baseline.grandfathered['tank-compare.js'] === undefined ||
      baseline.grandfathered['tank-compare.js'] > 600,
    'grandfathered только для >600: tank-compare.js',
  ); // фаза32
});

test('UP-H1: tier 10/11/12 в ТТХ сохраняется, 16 — null (compareTanks и compareMany)', () => {
  // MAX_TIER=11 — геймплей; справочник ТТХ до XV (ПDH0959D16-ZAM04),
  // XII в строке ТТХ не теряется, XVI — невозможное.
  assert.equal(TC.MAX_TIER, 11);
  // [hp,speed,view,dmg,pen,reload,dpm,priceType,price,gunType,tier,tankType]
  const row = (tier) => [2000, 60, 400, 500, 250, 10, 3000, 0, 1, 0, tier, 0];
  const specs = { tanks: { 1: row(10), 2: row(11), 3: row(12), 4: row(16) } };
  const tierOf = (rows) => rows.find((r) => r.key === 'tier');
  const pair = TC.compareTanks(2, 3, { specs, names: { 2: 'XI', 3: 'XII' } });
  assert.equal(tierOf(pair.rows).a, 11);
  assert.equal(tierOf(pair.rows).b, 12);
  assert.equal(tierOf(TC.compareTanks(2, 4, { specs }).rows).b, null);
  assert.equal(tierOf(TC.compareTanks(1, 2, { specs }).rows).a, 10);
  assert.deepEqual(tierOf(TC.compareMany([1, 2, 3, 4], { specs }).rows).values, [10, 11, 12, null]);
});

test('UP-H1: XI без ТТХ — «—» по полям, танк и уровень не теряются', () => {
  // Известен только tier (реестр XI до выхода ТТХ не выдумываем):
  // остальные поля честно null, а не весь танк в «—».
  const specs = {
    tanks: {
      2: [null, null, null, null, null, null, null, 0, null, null, 11, 0],
      1: [2000, 60, 400, 500, 250, 10, 3000, 0, 1, 0, 10, 0],
    },
  };
  const r = TC.compareTanks(2, 1, { specs, names: { 2: 'KR-1' } });
  assert.equal(r.tankA.name, 'KR-1');
  assert.equal(r.tankA.hasSpecs, true);
  const byKey = Object.fromEntries(r.rows.map((x) => [x.key, x]));
  assert.equal(byKey.tier.a, 11);
  assert.equal(byKey.hp.a, null);
  assert.equal(byKey.damage.a, null);
  assert.equal(byKey.dpm.a, null);
  assert.equal(byKey.hp.better, null);
  // Строки ТТХ нет совсем: имя/id сохраняются, поля — null.
  const bare = TC.compareTanks(2, 1, { specs: { tanks: {} }, names: { 2: 'KR-1' } });
  assert.equal(bare.tankA.name, 'KR-1');
  assert.equal(bare.tankA.hasSpecs, false);
  assert.equal(bare.rows.find((x) => x.key === 'tier').a, null);
});
