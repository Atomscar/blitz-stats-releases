// Фаза 30, фронты UL+UM (DH0339D16): regression-proof против повторного
// открытия классов, exe-поверхности. Входы отличны от proof фронтов.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
function segment(text, start, end) {
  const a = text.indexOf(start);
  assert.ok(a >= 0, start);
  const b = text.indexOf(end, a);
  assert.ok(b > a, end);
  return text.slice(a, b);
}
const html = read('renderer/index.html') + read('renderer/drop-import230.js'); // ПРЕП230 drop вынесен
const main = read('main.js');

test('UL01/02 drop-итоги чистят имя, peek диалога строгим разбором', () => {
  assert.ok(html.includes('cleanDropNameUL(jf.name)'));
  assert.ok(!html.includes("routedMsg += ' ' + jf.name"));
  assert.ok(!html.includes('Array.from(String(jsonFiles[0].name)).slice(0, 128)'));
  const seg = segment(main, "ipcMain.handle('import-stats'", "ipcMain.handle('export-bundle'");
  assert.ok(seg.includes('P1Features.parseJsonBom(text)'));
  assert.ok(!seg.includes('JSON.parse(text)'));
});

test('UL03 декодеры renderer+main: UTF-16/32 без BOM', async () => {
  const src = segment(html, 'async function readImportFileText', '\nfunction guardedClick');
  // biome-ignore lint/security/noGlobalEval: срез inline-скрипта для regression-proof
  const readImportFileText = eval(src + ';readImportFileText');
  const obj = { format: 'blitz-stats-export', name: 'ИС-3' };
  const json = JSON.stringify(obj);
  const fake = (buf) => ({
    arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
  });
  assert.deepStrictEqual(
    JSON.parse(await readImportFileText(fake(Buffer.from(json, 'utf16le')))),
    obj,
  );
  assert.deepStrictEqual(
    JSON.parse(await readImportFileText(fake(Buffer.from(json, 'utf16le').swap16()))),
    obj,
  );
  // Декодер импорта вынесен в section-a4-core6.js (ratchet main):
  // та же дословная проверка по новому адресу + проводка require.
  const core6 = read('section-a4-core6.js');
  assert.ok(core6.includes("sniffUL === 'utf-16be'"));
  assert.ok(core6.includes("sniffUL === 'utf-32le'"));
  assert.ok(main.includes("require('./section-a4-core6.js')"));
});

test('UL05 экспорт настроек предупреждает о невосстанавливаемых разделах', () => {
  const A4 = require(path.join(ROOT, 'section-a4-core3.js'));
  const acc = { account_id: 7, nickname: 'Tester', region: 'eu' };
  const doc = A4.buildSettingsBackup(
    {
      account: acc,
      settings: {},
      session: { startedAt: '2026-12-02T00:00:00Z', battles: 2, wins: 5 },
      dailyGoals: { targetBattles: 10, targetWinrate: 140 },
      widgetView: 'bogus',
      widgetPos: { x: 'a', y: 1 },
      widgetPosByDisplay: { d1: { x: 1 }, d2: { x: 1, y: 2 } },
      period: 'bogus',
      mode: 'bogus',
      recentN: 42,
    },
    '2.3.0',
  );
  const w = (doc.exportWarnings || []).join('\n');
  for (const f of [
    'session',
    'dailyGoals',
    'widgetView',
    'widgetPos',
    'widgetPosByDisplay',
    'period',
    'mode',
    'recentN',
  ])
    assert.ok(w.includes(f), f + ' в предупреждениях: ' + w);
  const good = A4.buildSettingsBackup(
    {
      account: acc,
      settings: {},
      session: { startedAt: '2026-12-02T00:00:00Z', battles: 2, wins: 1 },
    },
    '2.3.0',
  );
  assert.ok(!(good.exportWarnings || []).length, JSON.stringify(good.exportWarnings));
});

test('UL06 sections renderer: валидатор и производитель с капом', () => {
  const P = require(path.join(ROOT, 'renderer/p1-features.js'));
  const acc = { account_id: 7, nickname: 'Tester', region: 'eu' };
  const sections = Object.fromEntries(
    Array.from({ length: 200 }, (_, i) => ['k' + i, 'x'.repeat(900)]),
  );
  const doc = {
    format: 'blitz-stats-export',
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    account: acc,
    career: { regularBattles: 1, wins: 1 },
    achievements: { list: [], sections },
  };
  assert.strictEqual(P.validateImportBundle(doc).ok, false);
  const bundle = P.buildExportBundle({ account: acc, achievements: { list: [], sections } });
  assert.ok(Buffer.byteLength(JSON.stringify(bundle)) < 1024 * 1024);
  assert.ok((bundle.exportWarnings || []).some((x) => x.includes('achievements.sections')));
});

test('UL07 лицензия: UTF-16BE без BOM и UTF-32LE без BOM разбираются', () => {
  const L = require(path.join(ROOT, 'server-license-core2-230.js'));
  const payload = JSON.stringify({ format: 'blitz-license-v1', token: 'fake' });
  const cases = {
    be: Buffer.from(payload, 'utf16le').swap16(),
    le32: Buffer.from(
      [...payload].flatMap((c) => {
        const b = Buffer.alloc(4);
        b.writeUInt32LE(c.codePointAt(0));
        return [...b];
      }),
    ),
  };
  for (const [name, buf] of Object.entries(cases)) {
    const f = path.join(os.tmpdir(), 'phase30-lic-' + name + '.blitz-license');
    fs.writeFileSync(f, buf);
    const out = L.importLicenseFile({ fs, fingerprint: 'x' }, f);
    assert.strictEqual(out.reason, 'bad_token', name + ': ' + JSON.stringify(out));
  }
});

test('UM01/02/03/08 поиск техники и журнала exe', () => {
  const ctx = {
    console,
    document: { addEventListener() {} },
    fmtDateTime: () => '02.12.2026, 10:11',
  };
  vm.createContext(ctx);
  vm.runInContext(
    segment(html, 'const VEH_RU_TRANLIT', "document.addEventListener('input'") +
      '\nthis.matchTankNameExe = matchTankNameExe;',
    ctx,
  );
  vm.runInContext(
    segment(html, 'function journalOutcomeWords229', 'let battleHistSearchTimer229') +
      '\nthis.journalMatch229 = journalMatch229;',
    ctx,
  );
  assert.ok(ctx.matchTankNameExe('Ħaġar', 'hagar'));
  assert.ok(ctx.matchTankNameExe('Object 279', "об'єкт 279"));
  assert.ok(ctx.journalMatch229({ wins: 1, tank: 'Maus', at: 1 }, 'перемога'));
  assert.ok(ctx.journalMatch229({ draws: 1, tank: 'Maus', at: 1 }, 'нічия'));
  assert.ok(ctx.journalMatch229({ wins: 1, tank: 'Maus', at: 1 }, '02.12.2026 перемога'));
  assert.ok(!ctx.journalMatch229({ wins: 1, tank: 'Maus', at: 1 }, '03.12.2026 перемога'));
});

test('UM03/06/08 реплеи: украинский исход, дата+исход, arenaId численно', () => {
  const RA = require(path.join(ROOT, 'renderer/replay-analytics229.js'));
  const ts = new Date(2026, 11, 2, 10, 11).getTime();
  const feed = [
    { ts, arenaId: 3, map: 'Порт', mode: 'Обычный', tankName: 'Maus', result: 'loss', damage: 10 },
    { ts, arenaId: 20, map: 'Порт', mode: 'Обычный', tankName: 'Maus', result: 'win', damage: 10 },
  ];
  assert.strictEqual(RA.searchHistory(feed, 'перемога').total, 1);
  assert.strictEqual(RA.searchHistory(feed, '', { result: 'поразка' }).total, 1);
  assert.strictEqual(RA.searchHistory(feed, '02.12.2026 перемога').total, 1);
  assert.strictEqual(RA.searchHistory(feed, '03.12.2026 перемога').total, 0);
  assert.deepStrictEqual(
    RA.searchHistory(feed, '').rows.map((r) => r.arenaId),
    [20, 3],
  );
});

test('UM04/05/07/09/10 подпись, тай-брейк, падежи, кап боёв, подпись кэша', () => {
  assert.ok(html.includes('Нет танков для сравнения при текущем фильтре'));
  assert.ok(!html.includes('сыгранных танков нет, а справочник танков не загрузился'));
  assert.ok(html.includes('battlesOf230'));
  assert.ok(html.includes('1000000')); // Ф31: кап в помощнике
  assert.ok(html.includes('[t.tankId, t.tank_id, t.id]')); // Ф31
  const GF = require(path.join(ROOT, 'renderer/game-features-core.js'));
  const avg = {
    10: { expDmg: 900, expWr: 50, sigmaDmg: 90, sigmaWr: 5 },
    20: { expDmg: 900, expWr: 50, sigmaDmg: 90, sigmaWr: 5 },
  };
  assert.deepStrictEqual(
    GF.percentileForTanks(
      {
        20: { battles: 50, wins: 25, damage: 45000 },
        '010': { battles: 50, wins: 25, damage: 45000 },
      },
      avg,
    ).rows.map((r) => r.tankId),
    [10, 20],
  );
  const PL = require(path.join(ROOT, 'renderer/premium-look.js'));
  for (const q of ['техники', 'сессий', 'настроек', 'обновления'])
    assert.ok(PL.filterCommands(q, true).length > 0, q);
});
