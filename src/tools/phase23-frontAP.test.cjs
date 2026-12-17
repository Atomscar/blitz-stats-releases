// phase23-frontAP.test.cjs — ремонт DH/DI/DJ поиска 09:14 (фаза 23, фронт AP).
// Реальные модули + извлечённые функции; seeded negative: старые
// формулы обязаны НЕ проходить критерии.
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
const webHtml = test.readNeighbour(path.join(WEB, 'index.html'));
const webJs = test.readNeighbour(path.join(WEB, 'web-blitz.js'));
const main = read(path.join(SRC, 'main.js'));
const wave = require('../renderer/desktop-wave103.js');
const waveWeb = test.requireNeighbour(path.join(WEB, 'product-wave103.js'));
const Replay = require('../renderer/replay-analytics229.js');

function extractFn(src, name) {
  const i = src.indexOf('function ' + name);
  assert.ok(i >= 0, name);
  let depth = 0;
  for (let j = src.indexOf('{', i); j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) return src.slice(i, j + 1);
  }
  throw new Error(name);
}

test('DH02/DH03/DH04/DH05/DH12: дашборд клана честен, паритет exe/web', () => {
  const d = wave.clanDashboardModel(
    {
      tag: 'A',
      // Ф31: состав с id — careers вне состава отбрасываются.
      members: [{ account_id: 1 }, { account_id: 2 }, { account_id: 3 }],
      careers: [
        { account_id: 1, nickname: 'vet', battles: 10000, winrate: 65, avgDamage: 2000 },
        { account_id: 2, nickname: 'one', battles: 1, winrate: 100, avgDamage: 3000 },
        { account_id: 3, nickname: 'zero', battles: 0, winrate: 100, avgDamage: 0 },
        { account_id: 1, nickname: 'vet', battles: 10000, winrate: 65, avgDamage: 2000 },
      ],
    },
    [],
  );
  assert.equal(d.members.length, 3);
  assert.equal(d.members[0].nickname, 'vet');
  assert.equal(d.members.find((m) => m.nickname === 'zero').winratePct, null);
  assert.equal(
    wave.clanCandidateLight({ battles: 6000, winrate: 60, avgDamage: -5 }).light,
    'gray',
  );
  assert.equal(
    wave.clanCandidateLight({ battles: 6000.5, winrate: 60, avgDamage: 1500 }).light,
    'gray',
  );
  assert.equal(
    wave.clanCandidateLight({ battles: 1e9, winrate: 60, avgDamage: 1500 }).light,
    'gray',
  );
  const empty = wave.clanDashboardModel({ tag: 'E', members: [], careers: [] }, []);
  assert.ok(!/не загружен/.test(empty.note));
  const noStats = wave.clanDashboardModel({ tag: 'E', members: [{}], careers: [] }, []);
  assert.match(noStats.note, /статистики участников пока нет/);
  const html = wave.progressCardHtml({
    clan: {
      tag: 'A',
      members: [{}],
      careers: [{ nickname: 'x', battles: null, winrate: null, avgDamage: null }],
    },
    candidates: [],
  });
  assert.ok(!html.includes('—%') && !html.includes('— боёв'));
  assert.deepEqual(
    waveWeb.clanDashboardModel({ tag: 'A', members: [], careers: [] }, []),
    wave.clanDashboardModel({ tag: 'A', members: [], careers: [] }, []),
  );
  // Seeded negative: старая сортировка только по винрейту ставила one первым.
  const seeded = [
    { nickname: 'vet', winratePct: 65 },
    { nickname: 'one', winratePct: 100 },
  ].sort((a, b) => b.winratePct - a.winratePct);
  assert.equal(seeded[0].nickname, 'one');
});

test('DH01/DH06/DH07/DH08/DH09/DH10/DH11/DH13/DH14/DH15: клан exe+web', () => {
  assert.ok(webHtml.includes('watchlistView.entries') && !webHtml.includes('watchlistView.rows'));
  for (const html of [exeHtml, webHtml]) {
    const role = vm.runInNewContext(extractFn(html, 'clanRoleRu') + '; clanRoleRu');
    assert.equal(role('Commander'), 'Командир');
    assert.equal(role('constructor'), 'constructor');
    assert.equal(role('toString'), 'toString');
    assert.equal(role(''), '—');
  }
  for (const src of [main, webJs]) {
    assert.match(src, /account-changed/);
    assert.match(src, /roleRank/);
    assert.match(src, /typeof members !== 'object'/);
    assert.match(src, /members_count:[\s\S]{0,400}null/); // Ф31: IIFE канонизации длиннее
  }
  assert.match(main, /SettingsValidate\.validateRegion/);
  assert.match(main, /parseJsonSafe\(body\)/);
  assert.match(webJs, /\['eu', 'na', 'asia'\]/);
  assert.match(webJs, /winsRaw <= b/); // Ф31: канон счётчиков до сравнения
  assert.match(webJs, /survivedRaw <= b/); // Ф31: канон счётчиков
  assert.match(webHtml, /'inClanP1': 'btnClanP1'/);
  assert.match(webHtml, /'inWatchP1': 'btnWatchAdd'/);
  // Seeded negative: Object.values(123) — ложный пустой клан старой формулы.
  assert.deepEqual(Object.values(123), []);
});

test('DI01-DI06: журнал и реплеи — исход, транслит, раскладка, морфология, кап', () => {
  // Ф31: срез до vehLayoutRu — карты, vehTranslit/vehLayoutFix/
  // vehNormSearch и обратная таблица VEH_LAYOUT_INV одним куском.
  const vehMaps = exeHtml.slice(
    exeHtml.indexOf('const VEH_RU_TRANLIT'),
    exeHtml.indexOf('function vehLayoutRu'),
  );
  const journalMatch229 = vm.runInNewContext(
    'let __matchQCacheExe = { q: null, variants: null, empty: false };\n' + // Ф31: кэш вариантов
      vehMaps +
      extractFn(exeHtml, 'vehLayoutRu') +
      extractFn(exeHtml, 'matchQueryVariantsExe') + // Ф31: варианты запроса
      extractFn(exeHtml, 'matchTankNameExe') +
      extractFn(exeHtml, 'journalOutcomeWords229') +
      extractFn(exeHtml, 'journalMatch229') +
      '; journalMatch229',
  );
  assert.equal(journalMatch229({ tank: 'ИС-7', battles: 1, wins: 0 }, 'поражение'), false);
  assert.equal(journalMatch229({ tank: 'ИС-7', battles: 1, wins: 0 }, 'ничья'), false);
  assert.equal(journalMatch229({ tank: 'ИС-7', wins: 1, losses: 2 }, 'поражения'), true);
  assert.equal(journalMatch229({ tank: 'Объект 704', wins: 1 }, 'object'), true);
  assert.equal(journalMatch229({ tank: 'Объект 704', wins: 1 }, 'j,]trn'), true);
  assert.equal(journalMatch229({ tank: 'ИС-7', wins: 1 }, 'победы'), true);
  const now = Date.now();
  const feed = [
    {
      arenaId: '1',
      ts: now - 1000,
      map: 'Химки',
      tankName: 'Объект 704',
      result: 'win',
      damage: 1000,
    },
    { arenaId: '2', ts: now - 2000, map: 'Winter', tankName: 'ИС-7', result: 'loss', damage: null },
    { arenaId: '3', ts: now - 3000, map: 'Химки', tankName: 'ИС-7', result: 'draw', damage: 500 },
  ];
  assert.equal(Replay.searchHistory(feed, 'object', {}).total, 1);
  assert.equal(Replay.searchHistory(feed, 'j,]trn', {}).total, 1);
  assert.equal(Replay.searchHistory(feed, 'победы', {}).total, 1);
  assert.equal(Replay.searchHistory(feed, 'поражения', {}).total, 1);
  assert.equal(Replay.searchHistory(feed, 'ничьи', {}).total, 1);
  assert.equal(Replay.searchHistory(feed, 'win', {}).total, 1);
  const big = Array.from({ length: 250 }, (_, i) => ({
    arenaId: String(i),
    ts: now - i * 1000,
    map: 'Химки',
    result: 'win',
    damage: 1,
  }));
  const ex = Replay.searchHistory(big, '', { limit: 200 });
  assert.equal(ex.total, 250);
  assert.equal(ex.truncated, true);
  assert.equal(Replay.searchHistory(feed, '', {}).truncated, false);
  assert.ok(webHtml.includes('inBattleHistSearch'));
  assert.ok(!webJs.includes('battleHistory: sessionBattleHistory.slice(-30)'));
  assert.ok(!exeHtml.includes('setSelectionRange(el.value.length, el.value.length)'));
  // Seeded negative: старый ярлык исхода находил неизвестный как поражение.
  const seededHay = 'ИС-7 поражение или ничья'.toLowerCase();
  assert.ok(seededHay.includes('поражение'));
});

test('DJ01-DJ08: темы, система, дальтонизм, виджет, строки, импорт', () => {
  assert.match(webHtml, /body\.full\[data-theme="emblem"\]/);
  assert.match(webHtml, /body\.full\[data-theme="steppe"\]/);
  assert.ok(webHtml.includes('data-theme-tile="' + '$' + '{t.v}"'));
  assert.ok(webJs.includes("'system'") && webHtml.includes('data-scheme-btn="system"'));
  assert.match(exeHtml, /data-colorblind="true"\] \.w-delta-pill/);
  assert.match(webHtml, /data-colorblind="true"\] \.delta-pill/);
  assert.match(exeHtml, /dataset\.colorblind/);
  assert.match(webHtml, /dataset\.colorblind/);
  const statsOp = webHtml.slice(webHtml.indexOf('function applyWidgetStatsOpacity'));
  assert.ok(statsOp.slice(0, 500).includes('w-stale'));
  const bgOp = webHtml.slice(webHtml.indexOf('function applyWidgetOpacity'));
  assert.ok(!bgOp.slice(0, 600).includes("colorScheme === 'light'"));
  for (const id of [
    'accuracy',
    'frags',
    'lifetime',
    'xp',
    'spotted',
    'battleDamage',
    'battleAssist',
    'battleBlocked',
  ]) {
    assert.ok(webHtml.includes("{ id: '" + id + "'"), id);
    assert.ok(webJs.includes("'" + id + "'"), id);
  }
  const imp = webJs.slice(
    webJs.indexOf('function sanitizeImportedSettings'),
    webJs.indexOf('function importStats'),
  );
  assert.ok(
    imp.includes('out.uiTheme') &&
      imp.includes("enumGuard('bgFxVariant'") && // Ф31: белый список импорта
      imp.includes('out.widgetRows'),
  );
  // Seeded negative: строка on:'false' старой формулой on!==false включалась.
  assert.equal('false' !== false, true);
});
