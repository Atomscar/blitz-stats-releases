// Фаза 25, фронт BZ: DH2024 OD/OE/OF (30 дефектов).
// Свежий store с дефолтами без переключателей (урок 2.2.6); входы —
// отличные от proof-фикстур, seeded-мутанты обязаны краснеть.
// Parse-гейт inline-скриптов обязателен.
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const SRC = path.join(__dirname, '..');
const WEB = path.join(SRC, '..', '..', 'blitz-stats-web');
const read = (p) => fs.readFileSync(p, 'utf8');
const exeIndex = read(path.join(SRC, 'renderer', 'index.html'));
const webIndex = test.readNeighbour(path.join(WEB, 'index.html'));
const companion = test.readNeighbour(path.join(WEB, 'companion.html'));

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

test('свежий store: дефолты целы, searchRegion не выдуман', () => {
  const MC = require(path.join(SRC, 'main-core230.js'));
  const fresh = MC.migrateStore({ schemaVersion: 1, settings: {} });
  assert.strictEqual(fresh.settings.theme, 'emblem');
  assert.strictEqual(fresh.settings.language, 'ru');
  assert.ok(fresh.settings.searchRegion == null);
  assert.strictEqual(fresh.settings.region === undefined || fresh.settings.region === 'eu', true);
});

test('parse-гейт: inline exe+web+companion парсится, seeded грабли видны', () => {
  assert.strictEqual(inlineParses(exeIndex), true);
  assert.strictEqual(inlineParses(webIndex), true);
  assert.strictEqual(inlineParses(companion), true);
  assert.strictEqual(
    inlineParses('<script>function f(){ if (x) { g(); // к } }; }</script>'),
    false,
  );
});

test('OD02/OD07 класс: legacy-конфликт со всеми — карантин в обоих порядках, кап ленты жёсткий', () => {
  const Session = require(path.join(SRC, 'session230.js'));
  const rows = [
    { arenaId: 9, accountId: 1, result: 'win', damage: 500 },
    { arenaId: 9, accountId: 2, result: 'loss', damage: 700 },
    { arenaId: 9, result: 'draw', damage: 900 },
  ];
  const a = Session.quarantineBattles(rows);
  const b = Session.quarantineBattles([rows[1], rows[0], rows[2]]);
  assert.strictEqual(a.clean.length, b.clean.length);
  assert.strictEqual(a.quarantined.length, b.quarantined.length);
  const TankFilter = require(path.join(SRC, 'renderer', 'tank-filter229.js'));
  const feed = [];
  for (let t = 1; t <= 100; t++)
    for (let i = 0; i < 10; i++) feed.push({ tankId: t, ts: 1000 - i });
  const kept = TankFilter.retainReplayFeed(feed, 60, 600);
  assert.ok(kept.length <= 600);
  assert.strictEqual(new Set(kept.map((r) => r.tankId)).size, 100);
});

test('OD06/OD09/OD10 класс: быстрая серия, свежий танк, именованный консенсус', () => {
  const SS = require(path.join(SRC, 'session-state.js'));
  const t0 = Date.now() - 10000;
  let st = SS.createSessionState(t0);
  st.state = 'hangar';
  st.since = t0;
  st.lastAt = t0;
  st = SS.stepSession(st, { screen: 'battle', confidence: 0.6, at: t0 + 1000 });
  st = SS.stepSession(st, { screen: 'battle', confidence: 0.6, at: t0 + 3000 });
  assert.strictEqual(st.state, 'battle');
  assert.strictEqual(st.battleStartedAt, t0 + 1000);
  const Wg = require(path.join(SRC, 'wg-accuracy.js'));
  const fresh = Math.floor(Date.now() / 1000) - 120;
  const ident = Wg.identifyBattleTankByTime(
    { 1: { battles: 5, lastBattleTime: fresh - 86400 } },
    { 1: { battles: 5, lastBattleTime: fresh - 86400 }, 3: { battles: 1, lastBattleTime: fresh } },
  );
  assert.strictEqual(ident.tankId, 3);
  const Consensus = require(path.join(SRC, 'ocr-consensus230.js'));
  const named = Consensus.consensusNumbers([
    { engine: 'a', damage: 800 },
    { engine: 'b', damage: 800 },
    { engine: 'c', damage: 900 },
  ]);
  assert.strictEqual(named.damage.confidence, 'high');
  assert.ok(!('engine' in named) && !('engineName' in named));
  const mixed = Consensus.consensusNumbers([
    { engine: 'a', damage: 800 },
    { damage: 800 },
    { engine: 'c', damage: 900 },
  ]);
  assert.strictEqual(mixed.damage.confidence, 'low');
});

test('OE класс: согласованный токен 2-из-3, бессрочная миграция, целые решения', () => {
  const core = require(path.join(SRC, 'server-license-core.js'));
  const fp = require(path.join(SRC, 'fingerprint.js'));
  const H = (c) => c.repeat(64);
  const comps = { board: H('a'), disk: H('b'), uuid: H('c'), fallback: null };
  const payload = { fingerprint: fp._combinedHash(comps), components: comps };
  assert.strictEqual(
    core.tokenMatchesPc(payload, {
      // Фаза31: текущий отпечаток обязан быть согласован (OZ06) —
      // fingerprint = combinedHash его же компонентов, 2-из-3 по ним.
      fingerprint: fp._combinedHash({ ...comps, uuid: H('8') }),
      components: { ...comps, uuid: H('8') },
      weak: false,
      available: 3,
    }),
    true,
  );
  assert.strictEqual(
    core.tokenComponentsConsistent(payload.fingerprint, { ...comps, extra: 'x' }),
    false,
  );
  const hwid = require(path.join(SRC, 'hwid-license.js'));
  const fpA = { fingerprint: payload.fingerprint, components: comps, available: 3, weak: false };
  const mig = hwid.migrateLegacyLicense({ key: 'BS-AAAA', status: 'active' }, fpA, true);
  assert.ok(mig && mig.expiresAt == null);
  const product = require(path.join(SRC, 'product-aggregates230.js'));
  const now = Date.UTC(2026, 11, 14);
  assert.strictEqual(
    product.deactivationDecision({ serverFirst: true, lastDeactivatedAt: now - 2 * 86400000, now })
      .allowed,
    true,
  );
  assert.strictEqual(
    product.trialStartDecision({ alreadyStarted: false, firstMeaningfulAction: true }).start,
    true,
  );
  const pr = require(path.join(SRC, 'pr228.js'));
  assert.strictEqual(
    pr.licenseOutcomeFromChecks(false, { pro: true, reason: 'active' }).kind,
    'ok',
  );
});

test('OF02 класс: омоглифный вызывающий сохраняет подсказку, латинский — нет', async () => {
  const { coalesceSearch } = require(path.join(SRC, 'main-core2-230.js'));
  const map = new Map();
  const fn = async () => ({
    ok: true,
    layoutFixed: true,
    players: [],
    message:
      'Исправили похожие символы в нике автоматически — ищем как «ABCdef». Подсказка выдачи.',
  });
  const greek = await coalesceSearch(map, fn, 'ΑBCdef', 'eu', 'k');
  assert.ok(/Исправили похожие/.test(greek.message));
  const latin = await coalesceSearch(map, fn, 'ABCdef', 'eu', 'k');
  assert.ok(!/Исправили похожие/.test(latin.message));
  assert.ok(/Подсказка выдачи/.test(latin.message));
  assert.strictEqual(latin.layoutFixed, undefined);
});

test('OF класс статически: подсказка без гейта, регион поиска сохраняется, seeded мутант виден', () => {
  const gate = (s) => /note: r\.truncated \? \(r\.message/.test(s);
  assert.strictEqual(gate(exeIndex), false);
  assert.strictEqual(gate(webIndex), false);
  assert.strictEqual(gate("note: r.truncated ? (r.message||'') : ''"), true);
  assert.ok(/saveSettingsCaught\(\{searchRegion:/.test(exeIndex)); // Ф31: отказ виден
  assert.ok(/saveSettings\(\{searchRegion:/.test(webIndex));
  assert.ok(/qHomoglyph/.test(exeIndex) && /qHomoglyph/.test(webIndex));
});
