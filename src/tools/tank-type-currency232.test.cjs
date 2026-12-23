// Детектор QC 23 Dec 2026 06:59 CET: тип танка в таблице ТТХ сходится
// с валютой цены по всем 742 строкам. Исследуемый Type 5 H Zetsu
// (id 9057, цена 6 100 000 кредитов) был подписан коллекционным в
// карточке и сравнении приложения и в той же строке дерева сайта.
// Запуск: node --test tools/tank-type-currency232.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const WEB = [
  path.join(SRC, '..', '..', 'blitz-stats-web'),
  path.join(SRC, '..', '..', '..', 'blitz-stats-web'),
].find((d) => fs.existsSync(path.join(d, 'tank-specs.js')));

// Строка ТТХ: [hp, speed, view, damage, pen, reload, dpm, priceType,
// price, gunType, tier, tankType]; priceType 0 — кредиты, 1 — золото;
// tankType 0 — исследуемый, 1 — премиум, 2 — коллекционный.
// Канон сходимости поименно: коллекционный — только золото,
// исследуемый и премиум — только кредиты. Цена 0 — стартовый или
// событийный танк, не продаётся; такие строки названы исключениями
// поименно, новая нулевая цена без записи сюда краснеет.
const ZERO_PRICE_IDS = [
  '81',
  '545',
  '577',
  '609',
  '865',
  '1329',
  '1825',
  '2065',
  '2353',
  '2689',
  '3089',
  '3329',
  '4209',
  '4609',
  '6689',
  '6993',
  '13169',
  '15937',
];

function anomalies(tanks) {
  const bad = [];
  for (const [id, row] of Object.entries(tanks)) {
    if (!Array.isArray(row) || row.length < 12) {
      bad.push(id + ': строка ТТХ короче 12 полей');
      continue;
    }
    const priceType = row[7];
    const price = row[8];
    const tankType = row[11];
    if (tankType !== 0 && tankType !== 1 && tankType !== 2) {
      bad.push(id + ': неизвестный тип танка ' + tankType);
      continue;
    }
    const expectedCurrency = tankType === 2 ? 1 : 0;
    if (priceType !== expectedCurrency) {
      bad.push(
        id + ': тип танка ' + tankType + ' при валюте цены ' + priceType + ' (цена ' + price + ')',
      );
    }
    if (!Number.isInteger(price) || price < 0) {
      bad.push(id + ': цена не целое неотрицательное число: ' + price);
    }
  }
  const zeroIds = Object.entries(tanks)
    .filter(([, row]) => Array.isArray(row) && row[8] === 0)
    .map(([id]) => id)
    .sort((a, b) => Number(a) - Number(b));
  const namedZero = [...ZERO_PRICE_IDS].sort((a, b) => Number(a) - Number(b));
  if (JSON.stringify(zeroIds) !== JSON.stringify(namedZero)) {
    bad.push(
      'нулевые цены поименно: в таблице [' +
        zeroIds.join(', ') +
        '], исключениями названы [' +
        namedZero.join(', ') +
        ']',
    );
  }
  return bad;
}

function checkSpecs(label, specs) {
  const ids = Object.keys(specs.tanks);
  assert.equal(ids.length, 742, label + ': строк ТТХ должно быть 742');
  assert.deepEqual(anomalies(specs.tanks), [], label + ': тип танка расходится с валютой цены');
  const zetsu = specs.get(9057);
  assert.ok(zetsu, label + ': Type 5 H Zetsu (9057) нет в таблице');
  assert.equal(zetsu.tankType, 0, label + ': Type 5 H Zetsu — исследуемый');
  assert.equal(zetsu.priceType, 0, label + ': цена Type 5 H Zetsu в кредитах');
  assert.equal(zetsu.price, 6100000, label + ': цена Type 5 H Zetsu');
}

test('232 таблица ТТХ приложения: тип сходится с валютой по всем строкам', () => {
  checkSpecs('приложение', require(path.join(SRC, 'renderer', 'tank-specs.js')));
});

test('232 карточка и сравнение печатают «Исследуемый» для Type 5 H Zetsu', () => {
  const specs = require(path.join(SRC, 'renderer', 'tank-specs.js'));
  const P1 = require(path.join(SRC, 'renderer', 'p1-features.js'));
  const card = P1.tankSpec(9057, specs);
  assert.equal(card.tankTypeRu, 'Исследуемый', 'карточка танка');
  assert.equal(card.price, 6100000, 'карточка: цена в кредитах');
  const { tankTypeRu } = require(path.join(SRC, 'tank-compare-format.js'));
  assert.equal(tankTypeRu(specs.get(9057).tankType), 'Исследуемый', 'сравнение танков');
});

test('232 запасной каталог: признак премиумности согласен с типом ТТХ', () => {
  const specs = require(path.join(SRC, 'renderer', 'tank-specs.js'));
  const text = fs.readFileSync(path.join(SRC, 'fallback-tanks230.js'), 'utf8');
  const entries = [
    ...text.matchAll(/\[(\d+),"(?:[^"\\]|\\.)*",\d+,"[^"]+","[^"]+",(true|false)\]/g),
  ];
  assert.equal(entries.length, 742, 'строк запасного каталога должно быть 742');
  const bad = [];
  for (const [, id, premium] of entries) {
    const row = specs.tanks[id];
    if (!row) {
      bad.push(id + ': нет строки ТТХ');
    } else if ((premium === 'true') !== (row[11] === 1)) {
      bad.push(id + ': isPremium=' + premium + ' при типе танка ' + row[11]);
    }
  }
  assert.deepEqual(bad, [], 'запасной каталог расходится с таблицей ТТХ');
});

test('232 seeded: коллекционный тип при кредитах краснеет поименно', () => {
  const specs = require(path.join(SRC, 'renderer', 'tank-specs.js'));
  const mutated = { ...specs.tanks, 9057: [...specs.tanks['9057']] };
  mutated['9057'][11] = 2;
  const bad = anomalies(mutated);
  assert.equal(bad.length, 1, 'ровно одна аномалия: ' + bad.join('; '));
  assert.match(bad[0], /^9057: тип танка 2 при валюте цены 0/);
  const zeroMutated = { ...specs.tanks, 9057: [...specs.tanks['9057']] };
  zeroMutated['9057'][8] = 0;
  assert.ok(
    anomalies(zeroMutated).some((line) => line.startsWith('нулевые цены поименно')),
    'новая нулевая цена без именного исключения краснеет',
  );
});

test('232 таблица ТТХ сайта: та же сходимость поименно', (t) => {
  if (!WEB) {
    t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
    return;
  }
  checkSpecs('сайт', require(path.join(WEB, 'tank-specs.js')));
});
