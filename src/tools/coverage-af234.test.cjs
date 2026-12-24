'use strict';
// Пакет AF: исполняющие тесты чистых модулей с низким покрытием
// (license-fallback230, report-outbox-io) — поведение, не статика.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const LF = require('../license-fallback230.js');
const IO = require('../report-outbox-io.js');

const H = (c) => c.repeat(64);
const PC = { board: H('a'), disk: H('b'), uuid: H('c') };
const NOW = Date.UTC(2026, 11, 24);

test('license-fallback: cleanComponents требует 2 настоящих ядра, хэши в нижний регистр', () => {
  assert.deepEqual(LF.cleanComponents({ board: H('A'), disk: H('B'), uuid: 'мусор' }), {
    board: H('a'),
    disk: H('b'),
    uuid: null,
  });
  assert.equal(LF.cleanComponents({ board: H('a') }), null);
  assert.equal(LF.cleanComponents(null), null);
  assert.equal(LF.cleanComponents('x'), null);
  const alt = LF.cleanComponents({ board: H('a'), diskAlt: [H('d'), H('d'), 'мусор'] });
  assert.deepEqual(alt.diskAlt, [H('d')]);
});

test('license-fallback: coreMatchCount считает уникальные ядра, diskAlt учитывается', () => {
  assert.equal(LF.coreMatchCount(PC, PC), 3);
  assert.equal(LF.coreMatchCount(PC, { board: H('a'), disk: H('e'), uuid: H('f') }), 1);
  assert.equal(LF.coreMatchCount(PC, { board: H('a'), diskAlt: [H('b')], uuid: H('f') }), 2);
  assert.equal(LF.coreMatchCount(PC, null), 0);
  // Один хэш в двух слотах — одно совпадение.
  assert.equal(
    LF.coreMatchCount(
      { board: H('a'), disk: H('b'), uuid: H('a') },
      { board: H('a'), disk: H('e'), uuid: H('a') },
    ),
    1,
  );
});

test('license-fallback: budgetAnchorMs только свой ПК и разумный якорь', () => {
  const budget = { components: PC, firstActivatedAt: new Date(NOW - 86400000).toISOString() };
  assert.equal(LF.budgetAnchorMs(budget, PC, NOW), NOW - 86400000);
  assert.equal(LF.budgetAnchorMs(budget, { board: H('1'), disk: H('2'), uuid: H('3') }, NOW), null);
  assert.equal(LF.budgetAnchorMs({ components: PC, firstActivatedAt: 'мусор' }, PC, NOW), null);
  assert.equal(LF.budgetAnchorMs(null, PC, NOW), null);
  // Далёкое будущее — отравленная запись.
  const future = { components: PC, firstActivatedAt: new Date(NOW + 400 * 86400000).toISOString() };
  assert.equal(LF.budgetAnchorMs(future, PC, NOW), null);
});

test('license-fallback: mergeBudget самый ранний якорь того же ПК побеждает', () => {
  const existing = {
    components: PC,
    firstActivatedAt: new Date(NOW - 10 * 86400000).toISOString(),
  };
  const merged = LF.mergeBudget(existing, PC, NOW - 86400000, NOW);
  assert.equal(merged.firstActivatedAt, new Date(NOW - 10 * 86400000).toISOString());
  const fresh = LF.mergeBudget(null, PC, NOW - 86400000, NOW);
  assert.equal(fresh.firstActivatedAt, new Date(NOW - 86400000).toISOString());
  assert.equal(LF.mergeBudget(null, { board: H('a') }, NOW, NOW), null);
  assert.equal(LF.mergeBudget(existing, { board: H('a') }, NOW, NOW), existing);
});

test('license-fallback: graceRemainingText честный остаток по якорю', () => {
  assert.match(LF.graceRemainingText(NOW - 13 * 86400000, NOW), /примерно 1 дн\./);
  assert.match(LF.graceRemainingText(NOW - 13.5 * 86400000, NOW), /примерно 12 ч\./);
  assert.match(LF.graceRemainingText(NOW - LF.GRACE_MS + 30 * 60000, NOW), /меньше часа/);
  assert.match(LF.graceRemainingText(NOW - LF.GRACE_MS - 1, NOW), /уже исчерпан/);
  assert.match(LF.graceRemainingText('мусор', NOW), /остаток неизвестен/);
  assert.match(LF.graceRemainingText(NOW + 86400000, NOW), /остаток неизвестен/);
});

test('license-fallback: importResultText называет срок и потерю ключа', () => {
  const exp = new Date(NOW + 86400000).toISOString();
  assert.match(LF.importResultText(exp, null), /восстановлена из резервной копии/);
  assert.match(LF.importResultText(exp, { hadKey: true, expiresAt: null }), /короче прежнего/);
  assert.match(
    LF.importResultText(exp, { hadKey: true, hadImported: true, expiresAt: exp }),
    /Прежняя импортированная/,
  );
  assert.match(LF.importResultText('мусор', { hadKey: false }), /без ключа недоступны/);
  assert.match(
    LF.importResultText(exp, { hadKey: true, expiresAt: 'мусор' }),
    /не удалось прочитать/,
  );
});

test('report-outbox-io: strictNum/backoffMs/statusOf', () => {
  assert.equal(IO.strictNum(5), 5);
  assert.equal(IO.strictNum(' 2.5 '), 2.5);
  assert.equal(IO.strictNum('1e3'), 1000);
  assert.equal(IO.strictNum('мусор'), null);
  assert.equal(IO.strictNum(Number.NaN), null);
  assert.equal(IO.isObj({}), true);
  assert.equal(IO.isObj([]), false);
  assert.equal(IO.backoffMs(1), IO.BACKOFF_BASE_MS);
  assert.equal(IO.backoffMs(3), IO.BACKOFF_BASE_MS * 4);
  assert.equal(IO.backoffMs(99), IO.BACKOFF_MAX_MS);
  assert.equal(IO.backoffMs(1, 0), 0);
  assert.equal(IO.backoffMs(1, 500), 1000);
  assert.equal(IO.backoffMs(1, '120000'), 120000);
  assert.equal(IO.statusOf({ status: 429 }), 429);
  assert.equal(IO.statusOf({ status: '503' }), 503);
  assert.equal(IO.statusOf({ status: 99 }), 0);
  assert.equal(IO.statusOf(null), 0);
  assert.equal(
    IO.statusOf({
      get status() {
        throw new Error('flip');
      },
    }),
    0,
  );
});

test('report-outbox-io: checkOutboxFile на настоящем tmp-файле', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'outbox-af-'));
  try {
    const f = path.join(dir, 'queue.json');
    fs.writeFileSync(f, '[]');
    assert.equal(IO.checkOutboxFile(fs, f, 10), 'ok');
    assert.equal(IO.checkOutboxFile(fs, path.join(dir, 'нет.json'), 10), 'ok');
    assert.equal(IO.checkOutboxFile(fs, dir, 10), 'not-file');
    assert.equal(IO.checkOutboxFile(fs, f, 0), 'too-large');
    assert.equal(IO.checkOutboxFile(fs, f, Number.NaN), 'too-large');
    fs.writeFileSync(f, 'x'.repeat(800 * 1024));
    assert.equal(IO.checkOutboxFile(fs, f, 10), 'too-large');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
