// Фаза 25, фронт BT: unit тяжёлых DH (IL/CF/MB/GE/DB/BO/MP/MI/IC/CG/CK).
// Свежий store с дефолтами без переключателей (урок 2.2.6); входы —
// отличные от proof-фикстур, seeded-мутанты обязаны краснеть детекторами.
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const SRC = path.join(__dirname, '..');
const WEB = path.join(SRC, '..', '..', 'blitz-stats-web');
const MC = require(path.join(SRC, 'main-core230.js'));
const Ps = require(path.join(SRC, 'ps228.js'));
const read = (p) => fs.readFileSync(p, 'utf8');
const exeIndex = read(path.join(SRC, 'renderer', 'index.html'));
const webIndex = test.readNeighbour(path.join(WEB, 'index.html'));

function inlineParses(html) {
  const scripts = [
    ...html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="application)[^>]*>([\s\S]*?)<\/script>/g),
  ]
    .map((m) => m[1])
    .filter((s) => s.trim());
  return scripts.every((s) => {
    try {
      new vm.Script(s);
      return true;
    } catch {
      return false;
    }
  });
}

test('свежий store: дефолты целы без переключателей', () => {
  const fresh = MC.migrateStore({ schemaVersion: 1, settings: {} });
  assert.strictEqual(fresh.settings.theme, 'emblem');
  assert.strictEqual(fresh.settings.language, 'ru');
  assert.deepStrictEqual(fresh.sessionBattles || [], []);
});

test('IL00 главный inline exe+web парсится, seeded комментарий-грабли виден', () => {
  assert.strictEqual(inlineParses(exeIndex), true);
  assert.strictEqual(inlineParses(webIndex), true);
  const mutant = '<script>function f(){ if (x) { g(); // комм } }; }</script>';
  assert.strictEqual(inlineParses(mutant), false);
  assert.ok(!exeIndex.includes('btnCmpTanks') && !webIndex.includes('btnCmpTanks'));
  assert.ok(exeIndex.includes('id="btnCmpSearch"') && webIndex.includes('id="btnCmpSearch"'));
});

test('MB02 регион базы дня: чужой пересев, неизвестный сохраняет, legacy штамп', () => {
  const career = { regularBattles: 2020, wins: 1212, damageDealt: 3030000, accountId: 222 };
  const base = { date: '2026-12-14', accountId: 222, battles: 2000, wins: 1200, damage: 3000000 };
  const foreign = Ps.ensureDailyBase({ ...base, region: 'asia' }, career, '2026-12-14', 222, {
    region: 'eu',
  });
  assert.strictEqual(foreign.changed, true);
  assert.strictEqual(foreign.base.battles, 2020);
  const unknown = Ps.ensureDailyBase({ ...base, region: 'eu' }, career, '2026-12-14', 222, {});
  assert.strictEqual(unknown.changed, false);
  assert.strictEqual(unknown.base.battles, 2000);
  const legacy = Ps.ensureDailyBase(base, career, '2026-12-14', 222, { region: 'na' });
  assert.strictEqual(legacy.base.battles, 2000);
  assert.strictEqual(legacy.base.region, 'na');
});

test('GE спарклайн: null рвёт, одиночный сегмент — точка', () => {
  global.window = { addEventListener() {}, location: { hash: '' } };
  global.document = {
    documentElement: { lang: 'ru' },
    body: {},
    addEventListener() {},
    querySelectorAll: () => [],
  };
  global.getComputedStyle = () => ({
    getPropertyValue: () => '#ff7a1a',
    backgroundColor: 'rgb(15, 20, 28)',
  });
  const WF = require(path.join(WEB, 'web-features.js'));
  assert.strictEqual((WF.sparklineSvg([10, 20, null, 30, 40]).match(/<path/g) || []).length, 2);
  const single = WF.sparklineSvg([10, null, 20, 30]);
  assert.ok(single.includes('<circle'));
  assert.strictEqual((single.match(/<path/g) || []).length, 1);
  assert.ok(!WF.sparklineSvg([10, null, 20]).includes('NaN'));
});

test('MI/IC канал скачивания: asset только версии канала, мусор — null', async () => {
  const dl = await import(path.join(WEB, 'functions', 'api', 'download.js'));
  const good =
    'version: 2.2.9\nfiles:\n  - url: https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.2.9/BlitzStats-Setup-2.2.9.exe\n';
  assert.ok(dl.channelSetupUrl(good).endsWith('/v2.2.9/BlitzStats-Setup-2.2.9.exe'));
  const ahead = good.replaceAll('2.2.9', '2.3.0').replace('version: 2.3.0', 'version: 2.2.9');
  assert.strictEqual(dl.channelSetupUrl(ahead), null);
  assert.strictEqual(dl.channelSetupUrl('version: 2.2.9\nversion: 2.3.0\nfiles: []'), null);
  assert.ok(/^\/download \/api\/download 307$/m.test(read(path.join(WEB, '_redirects'))));
});

test('DB/MP/CG/CK/BO/CF детекторы на живых границах, seeded краснеет', () => {
  const main = read(path.join(SRC, 'main.js'));
  const web = read(path.join(WEB, 'web-blitz.js'));
  const clearSeg = main.slice(
    main.indexOf("ipcMain.handle('clear-account'"),
    main.indexOf("ipcMain.handle('set-mode'"),
  );
  assert.ok(clearSeg.includes("setStoreField('replayStreamSources', {})"));
  const selectSeg = main.slice(
    main.indexOf('async function selectAccount'),
    main.indexOf('async function fetchAchSections'),
  );
  assert.ok(selectSeg.includes('vehiclesView = null'));
  const localSeg = main.slice(
    main.indexOf('async function activateLicenseLocalHwid'),
    main.indexOf('async function activateLicenseViaServer'),
  );
  assert.ok(/tokenKeyMatches\(t\.payload, v\.key/.test(localSeg));
  assert.ok(/persistServerLicenseToken\(null\)/.test(localSeg));
  assert.ok(/П24BK-NG07: скобки тега снимаются все/.test(main));
  assert.ok(/П24BK-NG07: скобки тега снимаются все/.test(web));
  assert.ok(/return \{ ok: rejectedSettings\.length === 0,/.test(main));
  const cf11Ok = (s) => /clearTimeout\(wMenuTimer\); wMenuTimer = setTimeout/.test(s);
  const arrowAt = exeIndex.indexOf('if (wMenuTimer) { const g = wMenuGen;'); // Ф31: перевооружение
  assert.ok(cf11Ok(exeIndex.slice(arrowAt, arrowAt + 700)));
  assert.strictEqual(
    cf11Ok("if (wMenuOpen && e.key === 'ArrowDown') { items[0].focus(); }"),
    false,
  );
});
