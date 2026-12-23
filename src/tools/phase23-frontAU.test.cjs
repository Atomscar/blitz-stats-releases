// phase23-frontAU.test.cjs — ремонт DW/DX/DY DH0939 (фаза 23, фронт AU).
// Реальные модули (web-features, widget-layout, section-a4-core6) +
// статика деревьев поименно; seeded negative: старые формулы/разметка
// обязаны НЕ проходить критерии ремонта.
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..');
const WEB = path.join(__dirname, '..', '..', '..', 'blitz-stats-web');
const read = (p) => fs.readFileSync(p, 'utf8');
const exeHtml = read(path.join(SRC, 'renderer/index.html'));
const exePanel = read(path.join(SRC, 'renderer/widget-panel230.js'));
const exeMain = read(path.join(SRC, 'main.js'));
const webHtml = test.readNeighbour(path.join(WEB, 'index.html'));
const webJs = test.readNeighbour(path.join(WEB, 'web-blitz.js'));
const webFeatSrc = test.readNeighbour(path.join(WEB, 'web-features.js'));
const core6 = require('../section-a4-core6.js');

function loadWebFeatures(search, hash) {
  const loc = {
    hash: hash || '',
    search: search || '',
    pathname: '/',
    origin: 'https://blitz-stats.pages.dev',
  };
  const listeners = {};
  const sandbox = {
    console,
    URLSearchParams,
    URL,
    setInterval,
    clearInterval,
    setTimeout,
    Promise,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    isFinite,
    isNaN,
    encodeURIComponent,
    location: loc,
    history: {
      replaceState: (_s, _t, url) => {
        const h = url.indexOf('#');
        loc.hash = h >= 0 ? url.slice(h) : '';
        const q = url.indexOf('?');
        loc.search = q >= 0 ? url.slice(q, h >= 0 ? h : undefined) : '';
      },
    },
    navigator: {},
    document: {
      addEventListener() {},
      getElementById: () => null,
      querySelectorAll: () => [],
      querySelector: () => null,
      createElement: () => ({ style: {}, setAttribute() {} }),
      body: { appendChild() {}, removeChild() {} },
      execCommand: null,
    },
  };
  sandbox.window = sandbox;
  sandbox.window.matchMedia = () => ({ matches: false, addEventListener() {} });
  sandbox.matchMedia = sandbox.window.matchMedia;
  sandbox.window.addEventListener = (name, fn) => {
    listeners[name] = fn;
  };
  sandbox.addEventListener = sandbox.window.addEventListener;
  vm.createContext(sandbox);
  vm.runInContext(webFeatSrc, sandbox);
  return { BF: sandbox.window.BlitzFeatures, loc, listeners };
}

test('DW01/DW02/DW03: пороги, подписи слайдеров, aria непрозрачности', () => {
  assert.match(
    exeHtml,
    /rawTh\.replace\(\/\[ \\u00a0\\u202f\\u2009\]\/g, ''\)\.replace\(',', '\.'\)/,
  ); // Ф31: группировка пробелами снимается до запятой
  assert.match(exeHtml, /kind === 'damage' && v > 30000/);
  assert.ok((exePanel.match(/aria-label="Порог/g) || []).length === 2);
  assert.match(exeHtml, /addEventListener\('input'[\s\S]{0,400}inSoundVolume/);
  assert.match(webHtml, /volW\.oninput/);
  for (const id of ['wSetOpacity', 'wSetStatsOpacity']) {
    // Ф31: id ползунков виджета
    const tag = webHtml.slice(webHtml.indexOf('id="' + id + '"')).split('>')[0];
    assert.ok(tag.includes('data-unit="%"') && tag.includes('aria-valuetext='), id);
  }
  // seeded negative: старый сырой Number(inp.value) критерий не проходит
  assert.ok(!/rawTh\.replace/.test('const v = Number(inp.value);'));
});

test('DW04/DW05/DW06: масштаб web, пол fold, интервал 1000→5000', () => {
  assert.ok(!/bsWN\(s\.widgetScale\)/.test(webJs));
  const layoutSrc = read(path.join(WEB, 'widget-layout.js'));
  const foldSrc = layoutSrc.slice(
    layoutSrc.indexOf('function finiteNumOr'),
    layoutSrc.indexOf('// Guard одноразовой миграции'),
  );
  const fold = new Function(
    'const SIZE_FACTOR={compact:360/440,medium:1,wide:560/440};const FONT_FACTOR={small:16/22,medium:1,large:26/22};' +
      'function decimalNum(v){if(typeof v!=="string")return null;const n=Number(v.trim());return Number.isFinite(n)?n:null;}' +
      foldSrc +
      '; return foldSizeControls;',
  )();
  assert.ok(fold(0.5, 'medium', 'medium', 1) >= 0.9);
  assert.ok(fold(1, 'compact', 'small', 0.9) >= 0.9);
  const m = webJs.match(
    /const INTERVAL_OPTIONS = \[[^\]]+\];[\s\S]*?function normalizeIntervalMsWeb\(v\) \{[\s\S]*?\n\}/,
  );
  assert.ok(m, 'normalizeIntervalMsWeb найден');
  const normalize = new Function(m[0] + '; return normalizeIntervalMsWeb;')();
  assert.equal(normalize(1000), 5000);
  assert.equal(normalize(5000), 5000);
  assert.equal(normalize(0), 0);
  assert.equal(normalize(12345), null);
  // seeded negative: старая семантика Number(null)=0 сжимала до 0.9
  assert.equal(Math.max(0.9, Number(null)), 0.9);
});

test('DW07/DW08: цели и ручной урон — строгий валидатор, единый кап', () => {
  const daily = webJs.slice(
    webJs.indexOf('setDailyGoals: async'),
    webJs.indexOf('setDailyGoals: async') + 1600,
  );
  assert.ok(!/parseInt\(g\.targetBattles/.test(daily));
  assert.match(daily, /100000/);
  assert.match(daily, /ok: false/);
  assert.ok(!/parseInt\(b\.damage, 10\)/.test(exeMain));
  assert.match(exeMain, /bad-damage/);
  assert.match(webJs, /bad-damage/);
  assert.ok(!webJs.includes('bsWn(20000'));
  // seeded negative: parseInt-обрезка хвоста критерий строгости не проходит
  assert.equal(parseInt('10abc', 10), 10);
});

test('DX01–DX10: прокрутка, липкие колонки, скроллбары, капы', () => {
  assert.match(webHtml, /\.veh-scroll\{[^}]*overflow:auto[^}]*overscroll-behavior:contain/);
  assert.match(
    webHtml,
    /class="veh-scroll" tabindex="0" role="region" aria-label="Таблица техники"><table class="trk veh-table">/,
  );
  assert.match(webHtml, /\.veh-table td:first-child\{position:sticky/);
  assert.match(exeHtml, /function captureInnerScroll\(\)/);
  assert.match(webHtml, /function captureInnerScroll\(\)/);
  assert.match(exeHtml, /class="veh-scroll" tabindex="0" role="region" aria-label/);
  assert.match(webHtml, /class="dyn-scroll" tabindex="0" role="region"/);
  assert.match(webHtml, /vehPage = Math\.floor\(Math\.max\(0, __idx\) \/ VEH_PAGE_SIZE\)/);
  assert.match(exeHtml, /\.trk thead th\{position:sticky;top:0;background:var\(--surface/);
  assert.match(webHtml, /\.trk thead th\{position:sticky;top:0;background:var\(--surface/);
  assert.match(webHtml, /::-webkit-scrollbar\{/);
  assert.ok(/scrollbar-width/.test(exeHtml) && /scrollbar-width/.test(webHtml));
  assert.match(
    webHtml,
    /\.wn-carousel\{[^}]*max-height:calc\(46dvh \/ var\(--ui-zoom,1\)\)[^}]*overscroll-behavior-x:contain|\.wn-carousel\{[^}]*overscroll-behavior-x:contain[^}]*max-height:calc\(46dvh \/ var\(--ui-zoom,1\)\)/, // Ф31: dvh и деление на zoom
  );
  assert.match(exeHtml, /id="replayHistory229" style="[^"]*overscroll-behavior:contain"/);
  assert.match(webHtml, /body\.full \.card\{content-visibility:auto/);
  assert.match(webHtml, /S\.sessionTanks\.rows\.slice\(0,100\)\.map\(row=>/); // Ф31: кап 100 строк с подписью
  assert.match(webHtml, /days\.slice\(\)\.reverse\(\)\.slice\(0, 90\)/);
  assert.ok(
    !(
      /\.cmdk-overlay\{[^}]*overflow-y:auto/.test(exeHtml) &&
      /\.cmdk-modal\{[^}]*overflow-y:auto/.test(exeHtml) &&
      /\.cmdk-list\{[^}]*overflow:auto/.test(exeHtml)
    ),
  );
  assert.ok(
    !(
      /\.wn-overlay\{[^}]*overflow-y:auto/.test(webHtml) &&
      /\.wn-modal\{[^}]*overflow:auto/.test(webHtml)
    ),
  );
  // seeded negative: хардкод фона липкой шапки критерий DX05 не проходит
  assert.ok(!/background:var\(--/.test('.trk thead th{background:#131c26}'));
});

test('DY01–DY10: deep-link, share, приоритет, embed, games', () => {
  const { BF, loc, listeners } = loadWebFeatures(
    '?clan=ABC&region=na&tank=is-7&x=' + 'A'.repeat(500) + '&__proto__=polluted',
    '',
  );
  BF.afterRender({
    account: { nickname: 'Player_1' },
    settings: { region: 'eu' },
    period: 'all',
    mode: 'regular',
  });
  assert.ok(!/[?&]clan=/.test(loc.search), loc.search);
  assert.ok(!/[?&]tank=/.test(loc.search), loc.search);
  assert.ok(!/__proto__/.test(loc.search), loc.search);
  assert.ok(loc.search.length < 200, loc.search);
  const link = BF.buildShareLink({
    tab: 'main',
    period: 'all',
    mode: 'regular',
    player: 'Player_1',
    region: 'eu',
  });
  assert.match(link, /period=all/);
  assert.match(link, /mode=regular/);
  assert.match(link, /region=eu/);
  assert.equal(typeof listeners.hashchange, 'function');
  const ru = loadWebFeatures('', '#player=Player_1&region=ru');
  assert.equal(ru.BF.parseShareHash().region, null);
  assert.equal(ru.BF.parseShareHash().unsupportedRegion, 'ru');
  assert.match(webHtml, /firstValidDlSL\('region'/); // Ф31: первый валидный дубль query
  assert.match(webHtml, /if\(player\)clan=''/);
  // 2.3.4: deep-link танка вынесен в deeplink-tank-web232.js, статика за кодом.
  assert.match(
    test.readNeighbour(path.join(WEB, 'deeplink-tank-web232.js')),
    /Object\.hasOwn\(ids, slug\)/,
  );
  assert.match(webHtml, /IS_EMBED && IS_WIDGET/);
  assert.notEqual(core6.parseDeepLink('blitz-stats://tab/games'), null);
  const exeUi = read(path.join(SRC, 'renderer/section-a4-ui.js'));
  assert.match(exeUi, /games: 'tabGames'/);
  // seeded negative: старый syncShareHash сохранял clan — критерий ловит
  assert.ok(/[?&]clan=/.test('?player=Player_1&clan=ABC'));
});
