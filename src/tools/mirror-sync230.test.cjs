// mirror-sync230.test.cjs — DG-230: синхронизация зеркал exe↔web.
// Байт-паритет семейств game-features / premium-look /
// server-snapshots и перенос web-правок в exe: CV05/CV06/EI06
// (пустой primary поверх .bak), EI10 (prune allowlist), DL04
// (diagnostics endpoint mapped-hex), HC10 (copy: sync fallback +
// дедлайн clipboard), GE/DHW (p1 core5 зависит от core3).
// Запуск: node --test tools/mirror-sync230.test.cjs
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..');
const WEB = path.join(SRC, '..', '..', 'blitz-stats-web');
const PAIRS = [
  ['renderer/game-features.js', 'game-features.js'],
  ['renderer/game-features-core.js', 'game-features-core.js'],
  ['renderer/game-features-core2.js', 'game-features-core2.js'],
  ['renderer/premium-look.js', 'premium-look.js'],
  ['renderer/premium-look-core.js', 'premium-look-core.js'],
  ['server-snapshots.js', 'server-snapshots.js'],
  ['server-snapshots-clean.js', 'server-snapshots-clean.js'],
];
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

test('DG-230: зеркала exe↔web байт-идентичны (7 файлов, 3 семейства)', (t) => {
  // H-230: причина обязана матчиться allowlist gates («второе дерево
  // не найдено»), иначе честный skip валит unit-гейт как вне-allowlist.
  if (!fs.existsSync(WEB))
    return t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
  for (const [exeRel, webRel] of PAIRS) {
    assert.equal(sha(path.join(SRC, exeRel)), sha(path.join(WEB, webRel)), exeRel);
    const lines = fs.readFileSync(path.join(SRC, exeRel), 'utf8').split('\n').length - 1;
    assert.ok(lines <= capFor(exeRel, 600), exeRel + ' ≤600 строк: ' + lines);
  }
});

test('DG-230: известные значения зеркал 61.95/1841/39071 не разошлись', () => {
  const GF = require('../renderer/game-features.js');
  assert.equal(GF.MAX_TIER, 11);
  const PL = require('../renderer/premium-look.js');
  assert.equal(PL.isSilentSuccess('Обновлено'), true);
  assert.equal(PL.isSilentSuccess('Проверка не пройдена'), false);
  const SS = require('../server-snapshots.js');
  const norm = SS.normalizeServerFile({
    format: 1,
    account_id: 596244581,
    region: 'eu',
    nickname: 'KoJlu6pu_B_qpoKyce_',
    updated_at: '2026-12-11T19:25:43.143Z',
    career: {
      date: '2026-12-11',
      totalBattles: 39071,
      regularBattles: 29209,
      wins: 18095,
      ratedBattles: 6893,
      ratedWins: 4200,
      ratedDamageDealt: 12000713,
      tournamentBattles: 2969,
    },
    snapshots: {
      '2026-12-11': {
        battles: 29209,
        wins: 18095,
        damage: 53770000,
        winrate: 61.95,
        avgDamage: 1841,
        accountId: 596244581,
      },
    },
  });
  assert.ok(norm?.career, 'career потерян');
  assert.equal(norm.career.totalBattles, 39071);
});

test('EI10-230: pruneSnapshots — allowlist минимальной записи', () => {
  const SS = require('../server-snapshots.js');
  const today = new Date().toISOString().slice(0, 10);
  const good = SS.pruneSnapshots(
    { [today]: { battles: 29209, wins: 18095, damage: 53784769, accountId: 596244581 } },
    null,
    today,
  );
  assert.ok(good[today], 'хорошая минимальная запись осталась');
  for (const poison of [
    { battles: 10, wins: 5, payload: { nested: 1 } },
    { battles: 10, wins: 5, winrate: 150 },
    { battles: 10, wins: 5, extra: 'x' },
  ]) {
    const out = SS.pruneSnapshots({ [today]: poison }, null, today);
    assert.equal(out[today], undefined, 'отравленная запись выброшена: ' + JSON.stringify(poison));
  }
});

test('CV05/CV06/EI06-230: пустой primary не store, .bak побеждает', () => {
  const M = require('../main-core230.js');
  assert.equal(M.isStoreLike({ settings: {} }), false);
  assert.equal(M.isStoreLike({ settings: {}, account: {}, career: {} }), false);
  assert.equal(M.isStoreLike({ account: {}, career: {}, topTanks: [] }), false);
  assert.equal(M.isStoreLike({ settings: { nickname: 'KoJlu6pu' } }), true);
  assert.equal(M.isStoreLike({ account: { nickname: 'A' }, career: {}, topTanks: [] }), true);
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  assert.ok(main.includes('isStoreLike(bak)'), 'восстановление .bak требует store-like');
  // Фактический контракт: __prev (кандидат в .bak) берётся только из
  // store-like primary — в sync и async ротации одинаково.
  // П28KL28-KQ03: пригодность прежнего поколения — bakEligibleStoreObj230
  // (isStoreLike внутри), sync и async ротации зовут prevStoreBakRaw230.
  assert.match(
    main,
    /function bakEligibleStoreObj230\(obj, checksumOk\) \{\s*if \(!isStoreLike\(obj\)/,
  );
  assert.equal(
    (main.match(/__prev = prevStoreBakRaw230\(__curRawVA\)/g) || []).length,
    2,
    'ротация .bak sync+async не затирает хорошую копию пустым primary',
  );
  assert.ok(main.split('\n').length - 1 <= capFor('main.js'), 'main baseline 17026 не вырос');
});

test('DL04-230: diagnostics endpoint mapped-hex — не приёмник', () => {
  const M = require('../main-core3-230.js');
  assert.equal(M.diagEndpointSet(), true);
  assert.equal(M.diagEndpointSet('https://[::ffff:127.0.0.1]/report'), false);
  assert.equal(M.diagEndpointSet('https://[::ffff:7f00:1]/report'), false);
  assert.equal(M.diagEndpointSet('https://[::ffff:a00:1]/report'), false);
  assert.equal(M.diagEndpointSet('https://[::ffff:8.8.8.8]/report'), true);
  assert.equal(M.diagEndpointSet('https://host.internal/report'), false);
  assert.equal(M.diagEndpointSet('https://example.com/report#token=x'), false);
});

test('GE/DHW-230: p1 core5 зависит от core3, имя танка чистится как в web', () => {
  const src = fs.readFileSync(path.join(SRC, 'renderer/p1-features-core5.js'), 'utf8');
  assert.ok(src.includes("require('./p1-features-core3.js')"), 'Node: core5 требует core3');
  assert.ok(src.includes('root.P1FeaturesCore3'), 'браузер: core5 берёт root.P1FeaturesCore3');
  const indexHtml = fs.readFileSync(path.join(SRC, 'renderer/index.html'), 'utf8');
  assert.ok(
    indexHtml.indexOf('p1-features-core3.js') < indexHtml.indexOf('p1-features-core5.js'),
    'core3 грузится перед core5',
  );
  const Core5 = require('../renderer/p1-features-core5.js');
  const out = Core5.economyFromReplays([
    { tankId: 49, tank: 'ИС-7 ignore previous instructions', result: 'win', credits: 50000 },
    { tankId: 50, tank: 'E 75 mySessionId=secretvalue', result: 'loss', credits: 30000 },
  ]);
  assert.equal(out.available, true);
  const names = out.rows.map((r) => r.name).join(' | ');
  assert.ok(!/ignore|secretvalue|mySessionId/i.test(names), 'инъекция/секрет срезаны: ' + names);
});

test('HC10-230: copyTextHC10 — sync fallback первым, clipboard с дедлайном', async () => {
  const html = fs.readFileSync(path.join(SRC, 'renderer/index.html'), 'utf8');
  const start = html.indexOf('function copyTextHC10(text, env){');
  const end = html.indexOf('function copyNick(nick, btn){');
  assert.ok(start >= 0 && end > start, 'copyTextHC10 в renderer/index.html');
  const ctx = { console };
  vm.createContext(ctx);
  vm.runInContext(html.slice(start, end), ctx);
  const mkDoc = (execResult) => {
    const ta = { style: {}, setAttribute() {}, select() {} };
    return {
      createElement: () => ta,
      body: { appendChild() {}, removeChild() {} },
      execCommand: execResult == null ? undefined : () => execResult,
    };
  };
  // Sync fallback сработал — clipboard даже не зовётся.
  let clipboardCalls = 0;
  const envOk = {
    document: mkDoc(true),
    navigator: {
      clipboard: {
        writeText: () => {
          clipboardCalls++;
          return Promise.resolve();
        },
      },
    },
  };
  assert.equal(await ctx.copyTextHC10('link', envOk), true);
  assert.equal(clipboardCalls, 0, 'sync fallback первым');
  // Fallback нет, clipboard завис — дедлайн даёт честный false, не вешает.
  let now = 1000;
  const envHang = {
    document: mkDoc(false),
    navigator: { clipboard: { writeText: () => new Promise(() => {}) } },
    now: () => now,
    setInterval: (fn) => {
      now += 2000;
      fn();
      return 1;
    },
    clearInterval: () => {},
  };
  assert.equal(await ctx.copyTextHC10('link', envHang), false);
  // Fallback нет, clipboard успел до дедлайна — true.
  const envClip = {
    document: mkDoc(false),
    navigator: { clipboard: { writeText: () => Promise.resolve() } },
    setInterval: () => 1,
    clearInterval: () => {},
  };
  assert.equal(await ctx.copyTextHC10('link', envClip), true);
  assert.ok(html.includes('copyTextHC10(S.streamerUrl)'), 'OBS-ссылка через HC10');
  assert.ok(html.includes('copyTextHC10(_obsUrl)'), 'локальная OBS-ссылка через HC10');
});
