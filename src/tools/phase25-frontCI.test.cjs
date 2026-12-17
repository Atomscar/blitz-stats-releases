// Фаза 25, фронт CI: ремонт DH2139 PE/PF/PG (24 дефекта, P1=1).
// Свежий store с дефолтами без переключателей (урок 2.2.6); входы
// отличны от proof-фикстур. Parse-гейт inline обязателен.
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');
const SRC = path.join(__dirname, '..');
const WEB = path.join(SRC, '..', '..', 'blitz-stats-web');
const read = (p) => fs.readFileSync(p, 'utf8');

function inlineParses(html) {
  const scripts = [
    ...html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="application)[^>]*>([\s\S]*?)<\/script>/g),
  ]
    .map((m) => m[1])
    .filter((s) => s.trim());
  return (
    scripts.length > 0 &&
    scripts.every((s) => {
      try {
        new vm.Script(s);
        return true;
      } catch {
        return false;
      }
    })
  );
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(body) >>> 0);
  return Buffer.concat([len, body, crc]);
}
function wholePng() {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(Buffer.from([0, 0, 0, 0, 0]))),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

test('свежий store: дефолты без переключателей', () => {
  const MC = require(path.join(SRC, 'main-core230.js'));
  const fresh = MC.migrateStore({ schemaVersion: 1, settings: {} });
  assert.strictEqual(fresh.settings.widgetShowTank !== false, true);
  assert.strictEqual(fresh.settings.discordEnabled, false);
  assert.strictEqual(fresh.settings.aiEnabled, false);
});

test('parse-гейт inline exe+web+companion, seeded грабли видны', () => {
  assert.strictEqual(inlineParses(read(path.join(SRC, 'renderer', 'index.html'))), true);
  assert.strictEqual(inlineParses(read(path.join(WEB, 'index.html'))), true);
  assert.strictEqual(inlineParses(read(path.join(WEB, 'companion.html'))), true);
  assert.strictEqual(
    inlineParses('<script>function f(){ if (x) { g(); // к } }; }</script>'),
    false,
  );
});

test('PE06/PE08: pending deep-link и argv-флаг одной формой', () => {
  const A4 = require(path.join(SRC, 'section-a4-core6.js'));
  assert.strictEqual(A4.cleanPendingDeepLink({ action: 'tab', tab: 'ADMIN' }), null);
  assert.deepStrictEqual(A4.cleanPendingDeepLink({ action: 'tab', tab: 'Games' }), {
    action: 'tab',
    tab: 'games',
  });
  assert.strictEqual(A4.cleanPendingDeepLink({ action: 'tank', tankId: 1234567890 }), null);
  assert.deepStrictEqual(A4.cleanPendingDeepLink({ action: 'tank', tankId: 123456789 }), {
    action: 'tank',
    tankId: 123456789,
  });
  assert.strictEqual(A4.argvFlagBeforeDashDash(['exe', '--hidden'], '--hidden'), true);
  assert.strictEqual(A4.argvFlagBeforeDashDash(['exe', '--', '--hidden'], '--hidden'), false);
  assert.strictEqual(
    A4.argvFlagBeforeDashDash(['exe', '--', '--unregister-protocol'], '--unregister-protocol'),
    false,
  );
});

test('PE07: подтверждение ждёт файловый диалог, не стекается', async () => {
  const Core3 = require(path.join(SRC, 'main-core3-230.js'));
  const order = [];
  const file = Core3.guardedDialog(async () => {
    order.push('file-start');
    await new Promise((r) => setTimeout(r, 60));
    order.push('file-end');
    return { canceled: false };
  });
  const confirm = Core3.guardedMessageBox(async () => {
    order.push('confirm');
    return { response: 1 };
  });
  const secondFile = await Core3.guardedDialog(async () => ({ canceled: false }));
  assert.strictEqual(secondFile.reason, 'dialog-in-flight');
  await Promise.all([file, confirm]);
  assert.deepStrictEqual(order, ['file-start', 'file-end', 'confirm']);
});

test('PE01/PE02/PE04/PE05/PE11: честные пути в main', () => {
  const main = read(path.join(SRC, 'main.js'));
  assert.ok(main.includes('widgetSettingsWin.setParentWindow(null)'));
  assert.ok(main.includes("return sendMainWhenReady('open-tank-card', tankId)"));
  assert.ok(main.includes("sendMainWhenReady('open-session-tab')")); // Ф31: форма
  assert.ok(main.includes('async function openLogFile(logPath)'));
  assert.ok(main.includes('async function openLogFile(logPath)')); // Ф31: проверка файла внутри
  assert.ok(main.includes('return ok === true;'));
  assert.ok(main.includes('canonIdYL(a.accountId')); // Ф31: канон ID+регион
  const pkg = JSON.parse(read(path.join(SRC, 'package.json')));
  assert.ok(pkg.build.files.includes('png-whole230.js'));
});

test('PF03: целый PNG проходит, обрезанный и битый CRC — нет', () => {
  const { isWholePng } = require(path.join(SRC, 'png-whole230.js'));
  const good = wholePng();
  assert.strictEqual(isWholePng(good), true);
  assert.strictEqual(isWholePng(good.subarray(0, good.length - 5)), false);
  const badCrc = Buffer.from(good);
  badCrc[badCrc.length - 1] ^= 0xff;
  assert.strictEqual(isWholePng(badCrc), false);
  assert.strictEqual(isWholePng(Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4])), false);
});

test('PF05: CSV капы ячейки, ширины и пометка', () => {
  const pm = require(path.join(SRC, 'pm228.js'));
  const cell = pm.buildCsv([['я'.repeat(30000)]], 'ru');
  assert.ok(cell.length < 11000 && cell.includes('[обрезано]'));
  const wide = pm.buildCsv([Array.from({ length: 500 }, (_, i) => 'c' + i)], 'en');
  assert.ok(wide.length < 2000 && wide.includes('Truncated'));
  assert.ok(pm.buildCsv([['a', 2.5]], 'en').includes('"a","2.5"'));
});

test('PG02/PG03/PG09: калибровка, капы сезона, будущий архив', () => {
  const MC2 = require(path.join(SRC, 'main-core2-230.js'));
  const career = MC2.buildCareer(9, {
    nickname: 'UnitCI',
    statistics: {
      all: { battles: 20, wins: 11 },
      rating: { battles: 4, wins: 2, mm_rating: 250, calibration_battles_left: '3' },
    },
  });
  assert.strictEqual(career.ratedMmRating, null);
  assert.strictEqual(career.ratedLeague, null);
  const recal = MC2.buildCareer(9, {
    statistics: {
      all: { battles: 20 },
      rating: { battles: 4, mm_rating: 250, calibration_battles_left: 0, is_recalibration: true },
    },
  });
  assert.strictEqual(recal.ratedMmRating, null);
  assert.strictEqual(recal.ratedLeague, null);
  const A = require(path.join(SRC, 'section-a-core.js'));
  const view = A.seasonView(
    {
      ratedMmRating: 21000,
      ratingView: { calibrationBattlesLeft: 5000, currentSeason: 10001 },
      ratedBattlesSeason: 3,
      ratedWinsSeason: 1,
    },
    [],
    9,
  );
  assert.strictEqual(view.mmRating, null);
  assert.strictEqual(view.currentSeason, null);
  assert.strictEqual(view.calibrationBattlesLeft, null);
  const future = A.updateSeasonArchive(
    [],
    { ratedMmRating: 5500, ratingView: { calibrating: false, calibrationBattlesLeft: 0 } },
    9,
    '2998-06-01T00:00:00.000Z',
  );
  assert.strictEqual(future.archive.length, 0);
});

test('PG04-PG08: сетка и посев классами', () => {
  const wave = require(path.join(SRC, 'renderer', 'desktop-wave103.js'));
  const agg = require(path.join(SRC, 'product-aggregates230.js'));
  const bracket = wave.tournamentBracket(
    [70, 10, 60, 20, 50, 30, 40].map((r) => ({ name: 'U' + r, rating: r })),
  );
  assert.strictEqual(bracket.bye.name, 'U70');
  assert.strictEqual(bracket.pairs.length, 3);
  const dup = wave.tournamentBracket([
    { id: 5, name: 'Same', rating: 9 },
    { id: 5, name: 'Same', rating: 8 },
    { id: 6, name: 'Other', rating: 1 },
  ]);
  assert.strictEqual(dup.teams.length, 2);
  const mixed = wave.tournamentBracket([
    { name: 'BattlesOnly', battles: 5000 },
    { name: 'RatedOnly', rating: 5 },
  ]);
  assert.deepStrictEqual(
    mixed.teams.map((t) => t.name),
    ['RatedOnly'],
  );
  const many = Array.from({ length: 300 }, (_, i) => ({ id: i + 1, name: 'M' + i, rating: 1 }));
  many.push({ id: 9999, name: 'Champion', rating: 777 });
  assert.ok(JSON.stringify(agg.tournamentSeeding(many)).includes('Champion'));
  assert.ok(JSON.stringify(wave.tournamentBracket(many)).includes('Champion'));
  const anon = agg.tournamentSeeding([{ rating: 3 }, { name: 'Named', rating: 2 }]);
  assert.strictEqual(anon.bye.name, 'Named');
  assert.strictEqual(anon.pairs.length, 0);
});
