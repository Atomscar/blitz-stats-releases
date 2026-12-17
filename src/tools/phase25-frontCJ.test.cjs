// Фаза 25, фронт CJ: ремонт DH2146 PH/PI/PJ (24 дефекта).
// Свежий store с дефолтами без переключателей (урок 2.2.6).
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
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

test('свежий store: дефолты без переключателей', () => {
  const MC = require(path.join(SRC, 'main-core230.js'));
  const fresh = MC.migrateStore({ schemaVersion: 1, settings: {} });
  assert.strictEqual(fresh.settings.autoDetectGame, true);
  assert.strictEqual(fresh.settings.errorReporting, false);
  assert.strictEqual(fresh.settings.confetti, true);
});

test('parse-гейт inline exe+web+публичные страницы, seeded грабли видны', () => {
  assert.strictEqual(inlineParses(read(path.join(SRC, 'renderer', 'index.html'))), true);
  for (const f of ['index.html', 'companion.html', 'buy.html', 'fair-play.html']) {
    assert.strictEqual(inlineParses(read(path.join(WEB, f))), true, f);
  }
  for (const d of ['seo', 'tanks']) {
    for (const f of fs.readdirSync(path.join(WEB, d)).filter((x) => x.endsWith('.html'))) {
      assert.strictEqual(inlineParses(read(path.join(WEB, d, f))), true, d + '/' + f);
    }
  }
  assert.strictEqual(
    inlineParses('<script>function f(){ if (x) { g(); // к } }; }</script>'),
    false,
  );
});

test('PH01/PH02/PH03: коалесценция, changed-гейт, свежесть техники', () => {
  const main = read(path.join(SRC, 'main.js'));
  const web = read(path.join(WEB, 'web-blitz.js'));
  for (const src of [main, web]) {
    assert.ok(src.includes('tankStatsInFlight'));
    assert.ok(src.includes('const changed ='));
    assert.ok(src.includes('if (changed)'));
  }
  assert.ok(main.includes('vehiclesSnapshotStale()'));
  assert.ok(!main.includes('lastVehiclesFetch = Date.now(); saveStore(); broadcast();'));
});

test('PH04/PH06: составная подпись и кэш вариантов запроса', () => {
  const html = read(path.join(SRC, 'renderer', 'index.html'));
  const i = html.indexOf('function stateSig(s){');
  const j = html.indexOf('\n}', i);
  const fn = new Function('return (' + html.slice(i, j + 2) + ')')();
  const base = {
    account: { account_id: 11 },
    battleHistory: [{ at: 1, damage: 10 }],
    vehicles: { rows: [{ tankId: 1, battles: 5 }] },
    tracking: { rows: [] },
    sessionTanks: { rows: [] },
  };
  const s1 = fn(base);
  assert.ok(typeof s1 === 'string' && s1.length > 0); // Ф31: подпись строкой
  const s2 = fn({ ...base, vehicles: { rows: [{ tankId: 1, battles: 6 }] } });
  assert.ok(typeof s2 === 'string');
  assert.notStrictEqual(s2, s1);
  assert.ok(html.includes('__matchQCacheExe'));
  assert.ok(html.includes('cancelAnimationFrame(el._cuRaf)') || html.includes('_cuRaf'));
});

test('PI02/PI03: регион в страже турниров, пустой список — ноль', async () => {
  const T = require(path.join(SRC, 'tournaments230.js'));
  const W = require(path.join(SRC, 'wg-accuracy-extra.js'));
  assert.strictEqual(W.parseTournamentTeams({ data: { 9: [] } }, 9).tournamentBattles, 0);
  let acc = { account_id: 9, region: 'eu' };
  let saved = null;
  const loader = T.createTournamentLoader({
    requireApiKey: () => ({ ok: true, key: 'TESTKEY' }),
    getAccount: () => acc,
    wgBase: (r) => 'https://' + r + '.example',
    fetchJson: async () => {
      acc = { account_id: 9, region: 'asia' };
      return JSON.stringify({ status: 'ok', data: { 9: [] } });
    },
    parseTournamentTeams: W.parseTournamentTeams,
    wgApiErrorMessage: () => 'ошибка',
    setTournaments: (v) => {
      saved = v;
    },
    saveStore: () => {},
    broadcast: () => {},
  });
  const r = await loader.load();
  assert.strictEqual(r.ok, false);
  assert.strictEqual(saved, null);
});

test('PI04/PI06: строгая сетка и фарм с уровнем и усадкой', () => {
  const Wave = require(path.join(SRC, 'renderer', 'desktop-wave103.js'));
  const b = Wave.tournamentBracket([
    { name: 'A', battles: 7, wins: 8 },
    { name: 'B', battles: 7, wins: 3 },
  ]);
  assert.strictEqual(b.teams.find((t) => t.name === 'A').wins, null);
  const Farm = require(path.join(SRC, 'farm.js'));
  assert.ok(Farm.FARM_NOTE.includes('усадкой'));
  const rows = Farm.rankFarmTanks([{ tank_id: 5, battles: 50, xp: 50000, tier: 9 }], 20);
  assert.strictEqual(rows[0].tier, 9);
});

test('PI11: длительность без паузы блокировки', async () => {
  const G = require(path.join(SRC, 'game-detect.js'));
  const realNow = Date.now;
  let fakeNow = realNow();
  Date.now = () => fakeNow;
  try {
    let names = ['wotblitz.exe'];
    let exitEv = null;
    const watcher = G.createGameWatcher({
      pollMs: 2000,
      listTimeoutMs: 1000,
      isPaused: () => false,
      listProcesses: async () => ({ ok: true, names }),
      onLaunch: () => {},
      onExit: (ev) => {
        exitEv = ev;
      },
      log: () => {},
    });
    watcher.start();
    await new Promise((r) => setTimeout(r, 30));
    fakeNow += 2 * 3600000;
    names = [];
    await watcher.pollOnce();
    await watcher.pollOnce();
    watcher.stop();
    assert.ok(exitEv && exitEv.durationMs < 60000, String(exitEv && exitEv.durationMs));
  } finally {
    Date.now = realNow;
  }
});
