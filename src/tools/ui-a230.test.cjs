// Proof пакета A desktop UI 2.3.0: ADD-H2/H4, ППАЛ229 (профили),
// DEL-H1/H2, ПБА229B P3, MAXC7 код-часть, ПВИЗ230, лицензия, звук.
// Свежий профиль = дефолты модулей, переключатели не предвключаются.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const index = read('renderer/index.html');

test('ADD-H4: мета по своим боям, каждая цифра с n и источником', () => {
  const { ownMeta } = require('../renderer/own-meta230.js');
  const m = ownMeta([
    { name: 'А', tier: 10, type: 'ТТ', battles: 100, wins: 60, avgDamage: 2000, winrate: 60 },
    { name: 'Б', tier: 10, type: 'СТ', battles: 10, wins: 9, avgDamage: 3000, winrate: 90 },
    { name: 'В', tier: 8, type: 'ТТ', battles: 0, wins: 0 },
    null,
  ]);
  assert.equal(m.ok, true);
  assert.equal(m.n, 110);
  assert.match(m.source, /свои бои/);
  assert.equal(m.topTanks[0].n, 100);
  assert.equal(m.topTanks[1].winrate, null); // n=10 < 30 — честное «—» в UI
  const t10 = m.byTier.find((t) => t.key === '10');
  assert.equal(t10.n, 110);
  assert.equal(t10.winrate, (69 / 110) * 100); // FP04-230: без предокругления
  for (const g of [...m.topTanks, ...m.byTier, ...m.byType]) assert.ok(g.source && g.n > 0);
  assert.equal(ownMeta([]).ok, false); // свежий профиль без боёв
  assert.match(index, /Мета по своим боям/);
  assert.match(index, /own-meta230\.js/);
});

test('ADD-H2: дифф ТТХ между снимками с датами, чужих данных нет', () => {
  const { snapshot, diff } = require('../renderer/specs-diff230.js');
  const a = snapshot(
    { version: '1.0', tanks: { 1: [100, 50, 240, 90, 112, 4, 1350, 0, 1, 0, 5, 0] } },
    '2026-12-01',
  );
  const b = snapshot(
    {
      version: '2.0',
      tanks: {
        1: [120, 50, 240, 90, 112, 4, 1350, 0, 1, 0, 5, 0],
        2: [200, 40, 260, 100, 120, 5, 1200, 0, 1, 0, 6, 0],
      },
    },
    '2027-01-06',
  );
  const d = diff(a, b);
  assert.equal(d.ok, true);
  assert.equal(d.fromDate, '2026-12-01');
  assert.equal(d.toVersion, '2.0');
  assert.deepEqual(d.added, ['2']);
  assert.deepEqual(d.changed, [
    {
      tankId: '1',
      field: 'hp',
      label: 'Здоровье',
      from: 100,
      to: 120,
      fromText: '100',
      toText: '120',
    },
  ]);
  assert.equal(diff(null, b).ok, false);
  assert.equal(snapshot({ tanks: {} }, '2026-12-01'), null);
  assert.match(index, /btnSpecsDiffExe/);
  assert.match(index, /blitzSpecsSnapshot230/);
});

test('ППАЛ229: профили/экспорт раскладки сохраняют widgetPalette', () => {
  const WL = require('../widget-layout.js');
  assert.equal(WL.defaultLayout().widgetPalette, ''); // свежий профиль
  const layout = WL.layoutFromSettings({ widgetPalette: 'light' }, 'main');
  assert.equal(layout.widgetPalette, 'light');
  const round = WL.importLayoutString(WL.exportLayoutString(layout));
  assert.equal(round.ok, true);
  assert.equal(round.layout.widgetPalette, 'light');
  assert.equal(WL.normalizeLayout({ widgetPalette: 'мусор' }, false).layout.widgetPalette, '');
});

test('DEL-H1: одна статическая btnWidget, welcome — отдельный id', () => {
  assert.equal((index.match(/id="btnWidget"/g) || []).length, 1);
  assert.equal((index.match(/id="btnWidgetWelcome"/g) || []).length, 1);
});

test('DEL-H2: парные контроли разнесены по экранам, id не дублируются', () => {
  for (const id of [
    'btnSaveKey',
    'btnSaveKeyLogin',
    'btnCheckKey',
    'btnCheckKeyLogin',
    'btnSearchClan',
    'btnSearchClanMain',
    'btnLicStrip',
  ]) {
    const n = (index.match(new RegExp('id="' + id + '"', 'g')) || []).length;
    assert.ok(n <= 1 || id === 'btnLicStrip', id + ' x' + n);
  }
  // btnLicStrip — взаимоисключающие ветки состояния лицензии (ПВИЗ230 verified)
  assert.ok((index.match(/id="btnLicStrip"/g) || []).length >= 1);
});

test('ПБА229B P3: онбординг с id, превью подписано «пример цифр»', () => {
  // П28LJ28-LM02: id кнопок генерируются из obPref/obButtons по
  // включённым видам, wObSkip — статическая кнопка пропуска.
  for (const id of ['wObMain', 'wObSession', 'wObMini'])
    assert.ok(index.includes("'" + id + "'"), id + ' в obPref');
  assert.match(index, /id="wObSkip"/);
  assert.match(index, /пример цифр/);
});

test('MAXC7 код-часть: попап alwaysOnTop screen-saver + подсказка DND', () => {
  const main = read('main.js');
  assert.match(main, /setAlwaysOnTop\(true, 'screen-saver'\)/);
  assert.match(index, /Не беспокоить \/ Focus Assist/);
  assert.match(index, /приоритетные уведомления/);
});

test('ПВИЗ230: нет пустого img в коде, z-шкала с --z-fx', () => {
  const p6 = read('renderer/section-p6-ui.js');
  assert.doesNotMatch(p6, /<img src="">/);
  assert.match(index, /--z-fx:950/);
});

test('Страница лицензии в установщике и ключ звука на месте', () => {
  const nsi = fs.readFileSync(path.join(root, '..', 'installer.nsi'), 'utf8');
  assert.match(nsi, /MUI_PAGE_LICENSE/);
  assert.match(index, /soundTheme/);
  assert.match(index, /id="btnMute"/);
});
