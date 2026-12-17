// Blitz Stats — тесты pm228-core.js (распил порция 21): белый список
// импорта настроек + сессия/цели вынесены из pm228.js дословно,
// API родителя прежний. Запуск: node --test tools/pm228-core.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Core = requireHere('../pm228-core.js');
const Pm = requireHere('../pm228.js');

test('реэкспорт из pm228.js — те же ссылки (===), ключи API прежние', () => {
  assert.equal(Pm.CONSENT_FIELDS, Core.CONSENT_FIELDS);
  assert.equal(Pm.sanitizeImportedSettings, Core.sanitizeImportedSettings);
  assert.equal(Pm.sanitizeImportedSession, Core.sanitizeImportedSession);
  assert.equal(Pm.sanitizeImportedDailyGoals, Core.sanitizeImportedDailyGoals);
  assert.equal(Pm.honestDelta, Core.honestDelta);
  assert.equal(Pm.deltaView, Core.deltaView);
  assert.deepEqual(Object.keys(Core).sort(), [
    'CONSENT_FIELDS',
    'deltaView',
    'honestDelta',
    'sanitizeImportedDailyGoals',
    'sanitizeImportedSession',
    'sanitizeImportedSettings',
  ]);
  assert.ok(Object.isFrozen(Core.CONSENT_FIELDS));
  assert.ok(Core.CONSENT_FIELDS.includes('betaChannel'));
  assert.ok(Core.CONSENT_FIELDS.includes('errorReporting'));
});

test('импорт: consent файл не включает, валидное применяется, мусор — skipped', () => {
  const r = Core.sanitizeImportedSettings(
    {
      betaChannel: true,
      autostart: true,
      notifyAfterBattle: true,
      theme: 'battle',
      accent: 'pink',
      widgetOpacity: 0.5,
      widgetScale: 3,
      nickname: 'Player_1',
      region: 'eu',
      refreshIntervalMs: 5000,
      unknownField: 1,
    },
    {},
  );
  assert.equal(r.settings.betaChannel, undefined);
  assert.equal(r.settings.autostart, undefined);
  assert.equal(r.settings.notifyAfterBattle, true);
  assert.equal(r.settings.theme, 'battle');
  assert.equal(r.settings.widgetOpacity, 0.5);
  assert.equal(r.settings.nickname, 'Player_1');
  assert.equal(r.settings.refreshIntervalMs, 5000);
  assert.deepEqual(
    r.skipped.map((s) => s.field),
    ['betaChannel', 'autostart', 'accent', 'widgetScale', 'unknownField'],
  );
  // Ф31: ручной режим (0) импортом применяется как явный выбор.
  const manual = Core.sanitizeImportedSettings({ refreshIntervalMs: 0 }, {});
  assert.deepEqual(manual.applied, ['refreshIntervalMs']);
  // Не-объект на входе — честный пустой результат поверх текущих.
  assert.deepEqual(Core.sanitizeImportedSettings(null, { theme: 'battle' }), {
    settings: { theme: 'battle' },
    applied: [],
    skipped: [],
  });
});

test('импорт: согласованность с normalize (transparent, размер, попапы)', () => {
  const bg = Core.sanitizeImportedSettings({ widgetBg: 'transparent', widgetOpacity: 0.8 }, {});
  assert.deepEqual(bg.settings, { widgetBg: 'dark', widgetOpacity: 0 });
  assert.deepEqual(bg.applied, ['widgetBg']);
  assert.equal(bg.skipped[0].field, 'widgetOpacity');

  const size = Core.sanitizeImportedSettings(
    { widgetSize: 'wide', widgetFontSize: 'large' },
    { widgetScale: 1, widgetSizeControlsMigratedPv228: true },
  );
  assert.equal(size.settings.widgetScale, 1.5);
  assert.equal(size.settings.widgetSize, 'medium');
  assert.equal(size.settings.widgetFontSize, 'medium');

  const popup = Core.sanitizeImportedSettings({ battlePopups: true, popupTemplate: 'off' }, {});
  assert.equal(popup.settings.battlePopups, false);
  assert.equal(popup.settings.popupTemplate, 'off');
});

test('импорт: горячие клавиши — валидация и конфликт двух акций', () => {
  const r = Core.sanitizeImportedSettings(
    { widgetHotkey: 'Ctrl+Shift+B', widgetViewHotkey: 'Ctrl+Shift+B' }, // Ф31: Ctrl+Alt — AltGr
    {},
  );
  assert.equal(r.settings.widgetHotkey, 'CommandOrControl+Shift+B');
  assert.equal(r.settings.widgetViewHotkey, undefined);
  assert.equal(r.skipped[0].field, 'widgetViewHotkey');
  const bad = Core.sanitizeImportedSettings({ widgetHotkey: 'Shift+B' }, {});
  assert.deepEqual(bad.applied, []);
  const off = Core.sanitizeImportedSettings({ widgetHotkey: '' }, {});
  assert.equal(off.settings.widgetHotkey, '');
});

test('импорт: widgetRows/widgetStats — белый список, дубли отклоняются', () => {
  const r = Core.sanitizeImportedSettings(
    {
      widgetRows: [
        { id: 'winrate', on: true },
        { id: 'damage', on: false, sep: true },
      ],
      widgetStats: { winrate: false },
    },
    {},
  );
  assert.deepEqual(r.settings.widgetRows, [
    { id: 'winrate', on: true, sep: false },
    { id: 'damage', on: false, sep: true },
  ]);
  assert.deepEqual(r.settings.widgetStats, {
    winrate: true, // Ф31: widgetStats из строк
    damage: false,
    battles: true,
    survival: false,
  });
  const dup = Core.sanitizeImportedSettings(
    { widgetRows: [{ id: 'winrate' }, { id: 'winrate' }] },
    {},
  );
  assert.deepEqual(dup.applied, []);
});

test('сессия из файла: валидная проходит, противоречия — null целиком', () => {
  const ok = Core.sanitizeImportedSession({
    baseBattles: 100,
    baseWins: 60,
    baseDamage: 180000,
    battles: 110,
    wins: 66,
    damage: 200000,
    startedAt: '2026-12-13T04:00:00.000Z',
  });
  assert.equal(ok.battles, 110);
  assert.equal(ok.startedAt, '2026-12-13T04:00:00.000Z');
  assert.equal(
    Core.sanitizeImportedSession({
      battles: 10,
      wins: 11,
      startedAt: '2026-12-13T04:00:00.000Z',
    }),
    null,
  );
  assert.equal(
    Core.sanitizeImportedSession({ damage: 1000000000000, startedAt: '2026-12-13T04:00:00.000Z' }),
    null,
  );
  assert.equal(Core.sanitizeImportedSession({ startedAt: '2026-02-31T00:00:00.000Z' }), null);
  assert.equal(Core.sanitizeImportedSession(null), null);
});

test('дневные цели: диапазоны честные', () => {
  assert.deepEqual(Core.sanitizeImportedDailyGoals({ targetBattles: 20, targetWinrate: 60 }), {
    targetBattles: 20,
    targetWinrate: 60,
  });
  assert.equal(Core.sanitizeImportedDailyGoals({ targetBattles: -1, targetWinrate: 60 }), null);
  assert.equal(Core.sanitizeImportedDailyGoals({ targetBattles: 20, targetWinrate: 101 }), null);
  assert.equal(Core.sanitizeImportedDailyGoals(null), null);
});
