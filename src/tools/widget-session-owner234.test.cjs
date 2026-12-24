// П24BB234 (QC 10:19 CET 24 Dec 2026): изоляция сессии виджета без
// доказанного владельца. Выравнивание источников — только пара
// номер+регион с обеих сторон либо ник вместе с регионом; неизвестный
// владелец с обеих сторон запрещает выравнивание; строка без владельца
// при установленном чужом владельце того же источника — противоречие.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const sync = require('../widget-session-sync230.js');

const now = new Date().toISOString();
const row = (extra) => ({ tankId: 1, battles: 2, wins: 1, damage: 3000, ...(extra || {}) });
const session = (extra) => ({ battles: 0, wins: 0, damage: 0, startedAt: now, ...(extra || {}) });
const tracking = (extra) => ({
  startedAt: now,
  rows: [row()],
  total: { battles: 2, wins: 1, damage: 3000 },
  ...(extra || {}),
});

test('П24BB234 сценарий 1: ник без региона сессию и трекинг не выравнивает', () => {
  const r = sync.reconcileSession(
    session({ accountId: 111, region: 'eu', nickname: 'Hero' }),
    tracking({ nickname: 'Hero' }),
  );
  assert.equal(r.sync.aligned, false);
  assert.equal(r.session.battles, 0);
});

test('П24BB234 сценарий 2: неизвестный владелец с обеих сторон не выравнивает', () => {
  const r = sync.reconcileSession(
    session(),
    tracking({
      rows: [row({ accountId: 999, region: 'na' })],
      total: { battles: 0, wins: 0, damage: 0 },
    }),
  );
  assert.equal(r.sync.aligned, false);
  assert.equal(r.session.battles, 0);
});

test('П24BB234 сценарий 3: строка без владельца рядом с чужой при пустом виде — противоречие в обоих порядках', () => {
  const unknown = { tankId: 1, battles: 2, wins: 1, damage: 3000 };
  const owned = { tankId: 2, battles: 3, wins: 2, damage: 4000, accountId: 999, region: 'na' };
  for (const rows of [
    [unknown, owned],
    [owned, unknown],
  ]) {
    const t = sync.rowsTotals(rows, {});
    assert.equal(t.contradiction, true);
    assert.equal(t.battles, 3); // строка без владельца не суммируется
  }
});

test('П24BB234 честные доказательства выравнивают: номер+регион и ник+регион', () => {
  const byId = sync.reconcileSession(
    session({ accountId: 111, region: 'eu', nickname: 'Old' }),
    tracking({ accountId: 111, region: 'eu', nickname: 'New' }),
  );
  assert.equal(byId.sync.aligned, true);
  assert.equal(byId.session.battles, 2);
  const byNick = sync.reconcileSession(
    session({ nickname: 'Hero', region: 'eu' }),
    tracking({ nickname: 'hero', region: 'EU' }),
  );
  assert.equal(byNick.sync.aligned, true);
  assert.equal(byNick.session.battles, 2);
});

test('П24BB234 полный проход: конфликт номера ломает ник+регион, регион обязателен', () => {
  const idClash = sync.reconcileSession(
    session({ accountId: 111, region: 'eu', nickname: 'Hero' }),
    tracking({ accountId: 222, region: 'eu', nickname: 'Hero' }),
  );
  assert.equal(idClash.sync.aligned, false);
  assert.equal(idClash.session.battles, 0);
  const noRegion = sync.reconcileSession(
    session({ accountId: 111, region: 'eu' }),
    tracking({ accountId: 111 }),
  );
  assert.equal(noRegion.sync.aligned, false);
  assert.equal(noRegion.session.battles, 0);
});

test('П24BB234 полный проход строк: владелец строки доказывает пару против вида и установленного', () => {
  const view = { accountId: 111, region: 'eu', nickname: 'Hero' };
  assert.equal(sync.rowsTotals([row({ accountId: 111, region: 'eu' })], view).contradiction, false);
  // ник строки без региона против вида с парой — не доказательство
  assert.equal(sync.rowsTotals([row({ nickname: 'Hero' })], view).contradiction, true);
  // строки без владельца внутри вида с владельцем — контейнер, суммируются
  const inside = sync.rowsTotals([row(), { tankId: 2, battles: 1, wins: 0, damage: 1000 }], view);
  assert.equal(inside.contradiction, false);
  assert.equal(inside.battles, 3);
  // вторая строка с владельцем против установленного первой — та же пара
  const established = sync.rowsTotals(
    [
      row({ accountId: 999, region: 'na' }),
      { tankId: 2, battles: 1, wins: 0, damage: 1000, nickname: 'Hero', region: 'na' },
    ],
    {},
  );
  assert.equal(established.contradiction, true);
});

test('П24BB234 полный проход итога: владелец total против вида — та же пара', () => {
  const foreign = sync.reconcileTracking({
    accountId: 111,
    region: 'eu',
    rows: [row()],
    total: { battles: 0, wins: 0, damage: 0, accountId: 999, region: 'na' },
  });
  assert.equal(foreign.total.contradiction, true);
  assert.equal(foreign.total.battles, 0); // строки чужого итога карьеру не перекрывают
  const own = sync.reconcileTracking({
    accountId: 111,
    region: 'eu',
    rows: [row()],
    total: { battles: 0, wins: 0, damage: 0, accountId: 111, region: 'eu' },
  });
  assert.equal(own.total.contradiction, false);
  assert.equal(own.total.battles, 2);
});
