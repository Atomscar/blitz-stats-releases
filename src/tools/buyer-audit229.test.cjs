'use strict';
// buyer-audit229: регрессии buyer-audit 12 Dec 2026 (P0 виджет без
// аккаунта, aurora, «Танк undefined», тема/схема, дубли, net-ошибка,
// btnResumeAccount). Свежий store = дефолты: ветка «Аккаунт не выбран»
// проверяется статически (Electron в unit нет), чистая логика — модулями.
// Запуск: node --test tools/buyer-audit229.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const Farm = require('../farm.js');
const Pm228 = require('../pm228.js');
const { humanizeNetError } = require('../net-fetch.js');

test('P0: виджет без аккаунта не трогает itemsArr до его объявления (TDZ)', () => {
  const i = index.indexOf('Аккаунт</span><span class="val" style="font-size:12px">не выбран');
  assert.ok(i > 0, 'ветка «Аккаунт не выбран» найдена');
  const branch = index.slice(index.lastIndexOf('if(!S.account)', i), i);
  assert.ok(
    !branch.includes('itemsArr'),
    'в ветке без аккаунта нет itemsArr: ' + branch.slice(-200),
  );
});

test('P1: bgFxVariant aurora принимается всеми allowlist', () => {
  assert.match(index, /BGFX_VARIANTS = \[[^\]]*'aurora'\]/);
  assert.match(main, /'rain', 'aurora'\]\.includes\(s\.bgFxVariant\)/);
  const r = Pm228.sanitizeImportedSettings({ bgFxVariant: 'aurora' }, {});
  assert.equal(r.settings.bgFxVariant, 'aurora');
});

test('P1: «Танк undefined» — фарм без id не ранжируется, имя сохраняется', () => {
  const rows = Farm.rankFarmTanks(
    [
      { battles: 100, xp: 50000, wins: 60, damage_dealt: 200000 },
      {
        tank_id: undefined,
        tankName: undefined,
        battles: 90,
        xp: 45000,
        wins: 50,
        damage_dealt: 180000,
      },
      { tank_id: 123, name: 'ИС-7', battles: 80, xp: 48000, wins: 55, damage_dealt: 190000 },
      { tankId: 456, battles: 70, xp: 35000, wins: 40, damage_dealt: 140000 },
    ],
    20,
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].tankId, 123);
  assert.equal(rows[0].tankName, 'ИС-7');
  assert.ok(!JSON.stringify(rows).includes('undefined'));
  assert.match(index, /r\.tankId!=null\?'Танк '\+r\.tankId:'—'/);
});

test('P1: btnResumeAccount грузит по сохранённому ID из recentNicks', () => {
  assert.match(index, /saved=\(S\.recentNicks\|\|\[\]\)\.map\(recentEntry\)\.find/);
  assert.match(index, /await pick\(Number\(saved\.account_id\)/);
  // ALLBUTTONS проверяет возврат на главный экран, а не чужую вкладку
  assert.match(main, /btnResumeAccount: did not return to main view/);
});

test('P2: тема «Светлая» и переключатель схемы синхронизированы', () => {
  assert.match(index, /const effScheme =/);
  assert.match(index, /data-scheme-btn="light" class="\$\{effScheme==='light'\?'on':''\}"/);
  assert.match(
    index,
    // Фаза31: GT07 — схема system не затирается в dark при выборе темы.
    /uiTheme:t\.dataset\.uiThemeBtn, colorScheme:t\.dataset\.uiThemeBtn==='light'\?'light':\(\(S\.settings&&S\.settings\.colorScheme\)==='system'\?'system':'dark'\)/,
  );
  assert.match(
    index,
    // Фаза31: FU05 — прежняя тёмная тема запоминается в prevDarkUiTheme.
    /function schemeSettingsFor\(sc\)[\s\S]*?return \{colorScheme:'light', uiTheme:'light', prevDarkUiTheme:remember\(/,
  );
});

test('P2: дубли чипов и кнопки «Виджет» убраны', () => {
  const flag = index.slice(
    index.indexOf('function nationFlagSvg'),
    index.indexOf('function classIconSvg'),
  );
  assert.ok(!flag.includes("'<title>'"), 'флаг без <title> внутри SVG');
  const cls = index.slice(
    index.indexOf('function classIconSvg'),
    index.indexOf('function tankBadgesHtml'),
  );
  assert.ok(!cls.includes('><title>'), 'значок класса без <title> внутри SVG');
  assert.match(index, /tr\('settings\.tabWidget','Виджет: клавиши'\)/);
});

test('P2: сырая net-ошибка — человеческим текстом, без кода', () => {
  for (const raw of [
    'net::ERR_CERT_AUTHORITY_INVALID',
    'getaddrinfo ENOTFOUND raw.githubusercontent.com',
    'socket hang up',
    'Проверка обновлений: таймаут 60 с',
    'Request failed with status code 503',
  ]) {
    const out = humanizeNetError(raw);
    assert.ok(!/ERR_|ENOTFOUND|net::|socket|503/.test(out), raw + ' -> ' + out);
    assert.match(out, /[а-яё]/i);
  }
  assert.match(humanizeNetError('net::ERR_CERT_AUTHORITY_INVALID'), /сертификат/);
  assert.match(main, /humanizeNetError\(e\.message/);
  assert.match(index, /class="warn" role="status">⚠ Не удалось обновить данные/);
});

test('остатки этапа 6: SETTINGS_TABS не сгнил, ALLBUTTONS делегированные не мёртвые', () => {
  const settabs = main.slice(
    main.indexOf('BLITZ_TEST_SETTINGS_TABS'),
    main.indexOf('BLITZ_TEST_PNG_EXPORT'),
  );
  assert.match(settabs, /await js\(`load\(\)`\); \/\/ buyer-audit229/);
  assert.ok(!settabs.includes('inWidgetSize'), 'удалённого inWidgetSize в тесте нет');
  assert.match(settabs, /inWidgetHotkey/);
  assert.ok(!/getElementById\('tabMain'\)\.click/.test(settabs), 'нет клика по возможному null');
  // Каждый DELEGATED-id ALLBUTTONS обязан иметь case в bindSettingsModal,
  // иначе allowlist маскировал бы мёртвую кнопку.
  const delegated = [
    'btnSaveHotkey',
    'btnResetHotkey',
    'btnSaveViewHotkey',
    'btnResetViewHotkey',
    'btnClearViewHotkey',
    'btnCheckKey',
    'btnSaveAi',
    'btnSaveGemini',
    'btnTestPopup',
    'btnSaveDiscord',
    'btnTestSound',
    'btnRefreshTaskbarIcon',
    'btnLicActivate',
    'btnLoadTournaments',
    'btnDiagSendReport',
  ];
  for (const id of delegated) {
    assert.ok(main.includes("'" + id + "'"), id + ' в DELEGATED ALLBUTTONS');
    assert.ok(index.includes("case '" + id + "':"), id + ' имеет делегированный обработчик');
  }
  assert.match(index, /id === 'wCycle'/);
  assert.match(index, /id === 'wGear'/);
});

test('остатки этапа 6: двойной оверлей, max-height, electronLanguages', () => {
  const a4 = fs.readFileSync(path.join(root, 'renderer', 'section-a4-ui.js'), 'utf8');
  assert.match(a4, /querySelector\('\.wn-overlay'\)/);
  assert.match(a4, /a4InviteAction/);
  assert.match(a4, /a4InviteLater/);
  assert.match(a4, /a4InviteDismiss/);
  // Фаза31: overscroll-behavior добавлен после overflow; высота
  // настроек делится на --ui-zoom (панель влезает при зуме).
  assert.match(
    index,
    /\.w-tanks\{[^}]*max-height:100%;overflow-y:auto;overscroll-behavior:contain\}/,
  );
  assert.match(
    index,
    /body\.widget-settings\{overscroll-behavior:contain;height:calc\(100vh \/ var\(--ui-zoom,1\)\);max-height:calc\(100vh \/ var\(--ui-zoom,1\)\);overflow-y:auto\}/,
  );
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.deepEqual(pkg.build.electronLanguages, ['ru', 'en', 'uk']); // П29RX29-RX01
});
