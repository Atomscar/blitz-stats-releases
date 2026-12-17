// main-core2-230.test.cjs — распил main.js порция 2 (2.3.0,
// 13 Dec 2026): чистые функции/константы дословно в
// main-core2-230.js (518 строк), main 17968 -> 17467, cap ratchet
// снижен до факта. Известные значения ниже сняты с исходного
// main.js до выноса (golden до/после идентичен, sha256 батареи
// 002f3790…). Свежий store не нужен: модуль без Electron/store/
// окон, внешние deps — node, main-core230 и ленивые существующие
// модули (wg-accuracy/pm228/renderer/p1-features).
// Запуск: node --test tools/main-core2-230.test.cjs
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor, byteCapFor } = require('./ratchet-cap230.cjs'); // фаза32
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const M = require('../main-core2-230.js');
const ROOT = path.join(__dirname, '..');

test('main-core2-230: lazyRequire — прокси, require при первом обращении', () => {
  const lazyPath = M.lazyRequire('node:path');
  assert.equal(lazyPath.join('a', 'b'), path.join('a', 'b'));
  assert.ok('join' in lazyPath);
  assert.ok(Object.keys(lazyPath).includes('join'));
});

test('main-core2-230: навигация входа и мелкие чистые функции', () => {
  assert.deepEqual(
    [
      'https://api.worldoftanks.eu/x',
      'https://login.wargaming.net/',
      'https://sub.wargaming.net/', // AG3: wildcard-поддомены запрещены
      'http://127.0.0.1:8080/cb', // AG3: без точного callback-порта — нет
      'https://evil.com/',
      'https://api.worldoftanks.eu:8443/',
      'https://user@api.worldoftanks.eu/',
      'junk',
      null,
    ].map((u) => M.isAllowedAuthNavigation(u)),
    [true, true, false, false, false, false, false, false, false],
  );
  // AG3: loopback разрешён только с точным портом и путём '/'.
  assert.equal(M.isAllowedAuthNavigation('http://127.0.0.1:8080/', 8080), true);
  assert.equal(M.isAllowedAuthNavigation('http://127.0.0.1:8080/', 9999), false);
  assert.equal(M.fmtLogArg('x'), 'x');
  assert.equal(M.fmtLogArg({ a: 1 }), '{"a":1}');
  assert.deepEqual([M.isPlainObj({}), M.isPlainObj([]), M.isPlainObj(null)], [true, false, false]);
  assert.equal(M.blitzkitTankIconExe(123), '../assets/offline/tanks/big/123.webp');
  assert.equal(M.blitzkitTankIcon(456, 'big'), '../assets/offline/tanks/big/456.webp');
  // DX-230: extracted-путь — blitzkitTankIcon одна, без tankIconId рядом,
  // не падает ReferenceError и валидирует id так же строго.
  const fs = require('node:fs');
  const vm = require('node:vm');
  const core2 = fs.readFileSync(
    require('node:path').join(__dirname, '..', 'main-core2-230.js'),
    'utf8',
  );
  const i = core2.indexOf('function blitzkitTankIcon(id');
  const slice = core2.slice(i, core2.indexOf('function trackingTotals', i));
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(slice + ';globalThis.__f = blitzkitTankIcon;', ctx);
  assert.equal(ctx.__f(456, 'big'), '../assets/offline/tanks/big/456.webp');
  // П28LO28 LU06: каталога small в комплекте нет — small честно даёт big.
  assert.equal(ctx.__f('456', 'small'), '../assets/offline/tanks/big/456.webp');
  assert.equal(ctx.__f('../etc', 'big'), null);
  assert.equal(ctx.__f(0, 'big'), null);
  assert.equal(ctx.__f(1.5, 'big'), null);
});

test('main-core2-230: константы порции 2', () => {
  assert.deepEqual(
    [M.SNAPSHOT_KEEP_DAYS, M.BATTLE_HISTORY_KEEP_DAYS, M.BATTLE_HISTORY_MAX_ENTRIES],
    [400, 120, 2000],
  );
  assert.deepEqual(M.RECENT_OPTIONS, [50, 100, 500, 1000]);
  assert.ok(M.TANK_PROFILE_FIELDS.startsWith('tank_id,name,tier,nation,type,images,'));
  assert.deepEqual(M.DEFAULT_TRACKING_COLUMNS, ['battles', 'winrate', 'wins', 'damage']);
  assert.equal(M.AVERAGES_TTL_MS, 604800000);
  assert.equal(M.BLITZKIT_AVERAGES_URL, 'https://blitz-stats.pages.dev/assets/averages.pb');
  assert.equal(M.RATED_LEAGUE_RU.Diamond, 'Бриллиантовая'); // П24AF: как в игре
  assert.equal(M.AI_PROVIDERS.pollinations.needsKey, false);
  assert.equal(M.AI_PROVIDERS.deepseek.model, 'deepseek-chat');
});

test('main-core2-230: сессия, цель, трекинг, дуо', () => {
  assert.equal(M.sessionMetricBase(null).baseFrags, null);
  assert.equal(M.sessionMetricBase({ frags: 5, xp: 6, spotted: 7, hits: 8, shots: 9 }).baseXp, 6);
  assert.equal(M.goalCurrentValue({ metric: 'winrate' }, { winrate: 61.95 }), 61.95);
  assert.equal(M.goalCurrentValue({ metric: 'battles' }, { totalBattles: 39071 }), 39071);
  // ПЧИС230/KP10-230: строка — не число. UI шлёт target числом
  // (Number(input)), current не ставит никто, импорт current
  // отбрасывает (белый список полей цели) — строковый current бывает
  // только из битого/ручного store, честный ответ null, не коэрция.
  assert.equal(M.goalCurrentValue({ current: 42 }, {}), 42);
  assert.equal(M.goalCurrentValue({ current: '42' }, {}), null);
  assert.equal(M.goalCurrentValue({ current: '42x' }, {}), null);
  assert.equal(M.goalCurrentValue({ current: true }, {}), null);
  assert.equal(M.goalCurrentValue({ current: Number.NaN }, {}), null);
  assert.equal(M.goalCurrentValue({ current: Number.POSITIVE_INFINITY }, {}), null);
  assert.equal(M.goalCurrentValue({ metric: 'winrate' }, { winrate: '61.95' }), null);
  assert.equal(M.goalCurrentValue({ metric: 'wintrate' }, { winrate: 61.95 }), null);
  // Группа A 2.3.0: CI04/EF19/GW-P10 процентный домен. KP10-230
  // (recount): присутствующий мусорный current — null, НЕ подмена
  // карьерой (JB05-fallback маскировал битую цель чужим значением);
  // карьера — только когда current отсутствует.
  assert.equal(M.goalCurrentValue({ metric: 'winrate' }, { winrate: 150 }), null);
  assert.equal(M.goalCurrentValue({ metric: 'Winrate', current: 150 }, { winrate: 65 }), null);
  assert.equal(M.goalCurrentValue({ metric: 'winrate', current: 'junk' }, { winrate: 65 }), null);
  assert.equal(M.goalCurrentValue({ metric: 'winrate', current: '' }, { winrate: 65 }), null);
  assert.equal(M.goalCurrentValue({ current: 'abc' }, { avgDamage: 100 }), null);
  assert.equal(M.goalCurrentValue({ current: true }, { avgDamage: 100 }), null);
  assert.equal(
    M.goalCurrentValue({ metric: 'winrateTypo' }, { avgDamage: 1841, winrate: 62 }),
    null,
  );
  assert.equal(M.goalCurrentValue({ metric: 'winrate' }, {}), null);
  assert.equal(M.goalCurrentValue(null, null), null);
  // DH1206D16-ZCG05: база несёт losses; отсутствующие поражения — null.
  assert.deepEqual(M.trackingTotals({ regularBattles: 10, wins: 6, damageDealt: 1000 }), {
    battles: 10,
    wins: 6,
    losses: null,
    damage: 1000,
  });
  assert.equal(M.deltaField(10, 4), 6);
  assert.equal(M.deltaField(4, 10), undefined);
  assert.deepEqual(
    M.duoSideTotals(
      { regularBattles: 110, wins: 66, damageDealt: 200000 },
      { battles: 100, wins: 60, damage: 180000 },
    ),
    {
      battles: 10,
      wins: 6,
      damage: 20000,
      winrate: 60,
      avgDamage: 2000,
      contradiction: false,
      contradictionNote: null,
    },
  );
});

test('main-core2-230: pngDimensions — только заголовок PNG', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-core2-'));
  // KP15-230: валидный заголовок по спецификации PNG — полная
  // 8-байтная сигнатура + первый чанк IHDR длиной 13, размеры в
  // IHDR-data (байты 16..23). Прежняя фикстура (4 байта сигнатуры,
  // нули вместо длины/типа IHDR) валидным PNG не была.
  const header = (mutate) => {
    const buf = Buffer.alloc(24);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
    buf.writeUInt32BE(13, 8);
    buf.write('IHDR', 12, 'ascii');
    buf.writeUInt32BE(800, 16);
    buf.writeUInt32BE(600, 20);
    if (mutate) mutate(buf);
    const p = path.join(dir, `h${++header.seq}.png`); // BX19-230: детерминированный счётчик, без случайных имён
    fs.writeFileSync(p, buf);
    return p;
  };
  header.seq = 0;
  assert.deepEqual(M.pngDimensions(header()), { width: 800, height: 600 });
  // Негативные контроли: ужесточение KP15 не ослаблено.
  assert.equal(
    M.pngDimensions(
      header((b) => {
        b.fill(0, 4, 16);
      }),
    ),
    null,
    'урезанная сигнатура/нет IHDR — не PNG',
  );
  assert.equal(
    M.pngDimensions(
      header((b) => {
        b.writeUInt32BE(12, 8);
      }),
    ),
    null,
    'длина IHDR != 13',
  );
  assert.equal(
    M.pngDimensions(
      header((b) => {
        b.write('IDAT', 12, 'ascii');
      }),
    ),
    null,
    'первый чанк не IHDR',
  );
  assert.equal(
    M.pngDimensions(
      header((b) => {
        b.writeUInt32BE(0, 16);
      }),
    ),
    null,
    'нулевая ширина невозможна',
  );
  assert.equal(
    M.pngDimensions(
      header((b) => {
        b.writeUInt32BE(16385, 20);
      }),
    ),
    null,
    'высота выше капа 16384',
  );
  assert.equal(M.pngDimensions(path.join(dir, 'no-such.png')), null);
});

test('main-core2-230: coalesceSearch делит один запрос в полёте', async () => {
  let calls = 0;
  const map = new Map();
  const fn = async (q, r) => {
    calls++;
    return q + '@' + r;
  };
  const [a, b] = await Promise.all([
    M.coalesceSearch(map, fn, ' Nick ', 'eu'),
    M.coalesceSearch(map, fn, 'nick', 'eu'),
  ]);
  assert.equal(a, ' Nick @eu');
  assert.equal(b, ' Nick @eu');
  assert.equal(calls, 1);
  assert.equal(map.size, 0);
});

test('main-core2-230: карьера и лига из сырого account/info', () => {
  assert.equal(M.ratedLeague(-65.5, 0), 'Серебро'); // П24AF: сырой mm -> рейтинг 2345
  assert.equal(M.ratedLeague(-65.5, 3), null);
  assert.equal(M.ratedLeague(200, 0), 'Бриллиантовая'); // рейтинг 5000
  const c = M.buildCareer(596244581, {
    nickname: '  Tester  ',
    updated_at: 1700000000,
    last_battle_time: 1700001000,
    created_at: 1500000000,
    private: { battle_life_time: 360000 },
    statistics: {
      all: {
        battles: 1000,
        wins: 620,
        losses: 370,
        survived_battles: 450,
        damage_dealt: 1841000,
        damage_received: 1500000,
        xp: 800000,
        shots: 10000,
        hits: 8300,
        spotted: 900,
        frags: 1200,
        dropped_capture_points: 50,
        max_frags: 8,
        max_xp: 2500,
      },
      rating: {
        battles: 100,
        wins: 55,
        losses: 44,
        damage_dealt: 200000,
        mm_rating: -65.5, // П24AF: сырой индекс, рейтинг сезона 2345
        calibration_battles_left: 0,
      },
    },
  });
  assert.equal(c.nickname, 'Tester');
  assert.equal(c.totalBattles, 1100);
  assert.equal(c.winrate, 62);
  assert.equal(c.avgDamage, 1841);
  assert.equal(c.ratedLeague, 'Серебро');
  assert.equal(c.hitRate, 83);
  assert.equal(M.buildCareer(1, null).totalBattles, null);
});

test('main-core2-230: медали, знаки классности, классификатор ошибок', () => {
  assert.equal(
    M.normalizeAchImage(
      'https://glossary-wg-global.gcdn.co/static/5.1.0/wotb/encyclopedia/achievement/big/armorPiercer.png',
    ),
    '../assets/offline/achievements/wg/armorPiercer.png',
  );
  assert.equal(M.normalizeAchImage('https://example.com/other.png'), null);
  assert.equal(M.normalizeAchImage(null), null);
  assert.equal(M.cleanAchName('Решающий вклад (medalCrucialContribution)'), 'Решающий вклад');
  assert.deepEqual(
    [
      { markOfMastery: 4 },
      { markOfMastery: 2 },
      { markOfMastery: 9 },
      { markOfMasteryI: 1 },
      { markOfMasteryIII: 2 },
      {},
      null,
    ].map((a) => M.masteryFromAchievements(a)),
    // П28KF28 KN02/П28LN28 LT01: знак 9 вне домена — null, не 4;
    // пустой объект — 0, не-объект — null.
    [4, 2, null, 3, 1, 0, null],
  );
  assert.equal(
    M.masteryDiagShape({ data: [] }, [{ tank_id: 1, achievements: {} }]),
    'массив: tank_id,achievements [+achievements]',
  );
  assert.equal(M.classifyError(new SyntaxError('Unexpected token'), null).kind, 'parse');
  assert.equal(
    M.classifyError(null, { error: { message: 'REQUEST_LIMIT_EXCEEDED' } }).kind,
    'rate-limit',
  );
  assert.equal(M.classifyError(new Error('getaddrinfo ENOTFOUND api'), null).kind, 'network');
  assert.equal(M.classifyError(new Error('timeout'), null).kind, 'timeout');
  assert.equal(M.classifyError(new Error('HTTP 404'), null).kind, 'not-found');
});

test('main-core2-230: averages, обрезка снимков, чистка текста ИИ', () => {
  const compact = M.averagesToCompact({
    time: '2026-12-01T00:00:00.000Z',
    tanks: {
      123: {
        mu: {
          battles: 10.005,
          damage_dealt: 1500.004,
          wins: 0.55,
          spotted: 0.9,
          frags: 1.1,
          dropped_capture_points: 0.05,
          xp: 700.5,
          survived: 0.45,
        },
        sigma: {
          battles: 2,
          damage_dealt: 300,
          wins: 0.1,
          spotted: 0.2,
          frags: 0.3,
          dropped_capture_points: 0.01,
          xp: 100,
          survived: 0.05,
        },
      },
    },
  });
  assert.equal(compact.tanks['123'].mu.d, 1500);
  assert.equal(compact.tanks['123'].mu.w, 0.55);
  assert.equal(M.averagesFromCompact(null), null);
  // П26EK-UZ06: некалендарные ключи отбрасываются — фикстура настоящими
  // датами: 405 дней, заканчивая 2025-06-01 (прошлое, не будущее).
  const snaps = {};
  const endDay = Date.UTC(2025, 5, 1);
  for (let i = 404; i >= 0; i--) {
    snaps[new Date(endDay - i * 864e5).toISOString().slice(0, 10)] = { a: 404 - i };
  }
  const pruned = M.pruneTankSnapshots(snaps);
  assert.equal(Object.keys(pruned).length, 400);
  assert.equal(Object.keys(pruned)[0], new Date(endDay - 399 * 864e5).toISOString().slice(0, 10));
  assert.deepEqual(M.pruneTankSnapshots(null), {});
  assert.equal(
    M.cleanAiText('**Жирный** и __подчёркнутый__\n# Заголовок\n* пункт *звезда*'),
    'Жирный и подчёркнутый\nЗаголовок\n• пункт звезда',
  );
});

test('main-core2-230: IPC-каналы по окнам', () => {
  assert.ok(M.TOAST_CHANNELS.has('close-battle-toast'));
  assert.ok(M.WIDGET_CHANNELS.has('refresh'));
  assert.ok(M.BOOLEAN_CHANNELS.has('set-mode'));
  assert.ok(M.WIDGET_SETTINGS_FIELDS.has('widgetOpacity'));
  assert.ok(M.WIDGET_SETTINGS_CHANNELS.has('save-settings'));
  assert.deepEqual(
    [
      ['get-state', 'main'],
      ['get-state', 'toast'],
      ['refresh', 'widget'],
      ['refresh', 'toast'],
      ['save-settings', 'widget-settings'],
      ['reset-session', 'widget-settings'],
      ['x', 'unknown'],
    ].map(([c, k]) => M.channelAllowedForWindow(c, k)),
    [true, true, true, false, true, false, false],
  );
});

test('main-core2-230: регистрация — build.files/asar/startup/catch, main требует модуль', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const files = pkg.build.files;
  assert.ok(files.includes('main-core2-230.js'), 'нет в build.files');
  assert.equal(
    files.indexOf('main-core2-230.js'),
    files.indexOf('main-core230.js') + 1,
    'не сразу после main-core230.js в build.files',
  );
  const ordering = fs.readFileSync(path.join(ROOT, 'asar-ordering.txt'), 'utf8');
  const rows = ordering.split('\n');
  assert.equal(
    rows.indexOf('main-core2-230.js'),
    rows.indexOf('main-core230.js') + 1,
    'не сразу после main-core230.js в asar-ordering.txt',
  );
  const Startup = require('../startup230.js');
  assert.equal(
    Startup.ASAR_ORDERING.indexOf('main-core2-230.js'),
    Startup.ASAR_ORDERING.indexOf('main-core230.js') + 1,
    'не сразу после main-core230.js в startup230',
  );
  assert.equal(Startup.renderAsarOrdering(), ordering, 'asar-списки разошлись');
  const catchBase = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBase.files['main-core2-230.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  assert.ok(main.includes("require('./main-core2-230.js')"), 'main не требует модуль');
  // 122: +quit-hotkey-status (DH2129-Q, фронт D зафиксировал baseline).
  assert.equal((main.match(/ipcMain\.handle/g) || []).length, 137, 'IPC handle count изменился'); // фаза32: 135 именных каналов, все в IPC_SPECS и через общую валидацию, +2 обёртка/bind
  const core = fs.readFileSync(path.join(ROOT, 'main-core2-230.js'), 'utf8');
  assert.ok(
    core.split('\n').length - 1 <= capFor('main-core2-230.js', 550),
    'модуль сверх cap baseline',
  ); // фаза32
  assert.ok(Buffer.byteLength(core) <= byteCapFor('main-core2-230.js'), 'модуль сверх byteCap'); // фаза32
  // Распил порция 4: main-core4-230.js зарегистрирован везде, лимиты
  // соблюдены, реэкспорт core2/core3 — те же ссылки (===).
  assert.ok(files.includes('main-core4-230.js'), 'core4 нет в build.files');
  assert.equal(rows.indexOf('main-core4-230.js'), rows.indexOf('main-core3-230.js') + 1);
  assert.equal(
    Startup.ASAR_ORDERING.indexOf('main-core4-230.js'),
    Startup.ASAR_ORDERING.indexOf('main-core3-230.js') + 1,
  );
  assert.deepEqual(catchBase.files['main-core4-230.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const core4 = fs.readFileSync(path.join(ROOT, 'main-core4-230.js'), 'utf8');
  assert.ok(core4.split('\n').length - 1 <= capFor('main-core4-230.js', 600), 'core4 сверх cap'); // фаза32
  assert.ok(Buffer.byteLength(core4) <= byteCapFor('main-core4-230.js'), 'core4 сверх byteCap'); // фаза32
  const Core4 = require('../main-core4-230.js');
  const Core3 = require('../main-core3-230.js');
  assert.equal(M.cleanAiText, Core4.cleanAiText);
  assert.equal(M.WIDGET_CHANNELS, Core4.WIDGET_CHANNELS);
  assert.equal(Core3.machineId, Core4.machineId);
  assert.equal(Core3.validateKeyFormat, Core4.validateKeyFormat);
});
