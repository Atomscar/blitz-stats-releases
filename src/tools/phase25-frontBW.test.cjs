// Фаза 25, фронт BW: DH1926 NO/NP/NQ, 14 дефектов.
// Свежий store с дефолтами без переключателей (урок 2.2.6); входы —
// отличные от proof-фикстур. Parse-гейт inline-скриптов обязателен.
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const SRC = path.join(__dirname, '..');
const WEB = path.join(SRC, '..', '..', 'blitz-stats-web');
const MC = require(path.join(SRC, 'main-core230.js'));
const Resilience = require(path.join(SRC, 'resilience230.js'));
const A12Main = require(path.join(SRC, 'section-a12-main.js'));
const read = (p) => fs.readFileSync(p, 'utf8');
const exeIndex = read(path.join(SRC, 'renderer', 'index.html'));
const webIndex = test.readNeighbour(path.join(WEB, 'index.html'));
const webJs = test.readNeighbour(path.join(WEB, 'web-blitz.js'));
const webIdeas = test.readNeighbour(path.join(WEB, 'web-ideas.js'));
const sw = test.readNeighbour(path.join(WEB, 'sw.js'));

function inlineScripts(html) {
  return [
    ...html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="application)[^>]*>([\s\S]*?)<\/script>/g),
  ]
    .map((m) => m[1])
    .filter((s) => s.trim());
}
function inlineParses(html) {
  return inlineScripts(html).every((s) => {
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
  assert.strictEqual(fresh.aiCoach ?? null, null);
});

test('parse-гейт: inline exe+web парсится, seeded грабли видны', () => {
  assert.ok(inlineScripts(exeIndex).length > 0 && inlineScripts(webIndex).length > 0);
  assert.strictEqual(inlineParses(exeIndex), true);
  assert.strictEqual(inlineParses(webIndex), true);
  assert.strictEqual(
    inlineParses('<script>function f(){ if (x) { g(); // комм } }; }</script>'),
    false,
  );
});

test('NO01: normalizeFeed кэш по идентичности+отпечатку, мутация видна', () => {
  const feed = [
    { id: 11, ts: 1700000001000, damage: 700, result: 'win', tankId: 5, players: [] },
    { id: 12, ts: 1700000002000, damage: 800, result: 'loss', tankId: 6, players: [] },
  ];
  const a = A12Main.normalizeFeed(feed);
  assert.strictEqual(A12Main.normalizeFeed(feed), a);
  feed.push({ id: 13, ts: 1700000003000, damage: 900, result: 'win', tankId: 7, players: [] });
  const b = A12Main.normalizeFeed(feed);
  assert.notStrictEqual(b, a);
  assert.strictEqual(b.length, 3);
});

test('NQ01: withRetry ждёт Retry-After, кап 5 минут', async () => {
  const sleeps = [];
  let calls = 0;
  await assert.rejects(
    Resilience.withRetry(
      async () => {
        calls += 1;
        const e = new Error('HTTP 429');
        e.statusCode = 429;
        e.retryAfterMs = 45000;
        throw e;
      },
      {
        attempts: 2,
        baseMs: 100,
        maxMs: 60000, // Ф31: бюджет больше Retry-After
        sleep: async (ms) => sleeps.push(ms),
        random: () => 0.5,
      },
    ),
  );
  assert.strictEqual(calls, 2);
  assert.deepStrictEqual(sleeps, [45000]);
});

test('NO02/NO03/NO04/NO05: drag, озвучка и SW классы на месте', () => {
  const dragAt = webJs.indexOf(
    "const app = document.getElementById('app');",
    webJs.indexOf('widgetDragPointerId'),
  );
  const captureAt = webJs.indexOf('widgetDragPointerId = e.pointerId;');
  assert.ok(dragAt > 0 && captureAt > dragAt, 'app проверяется до захвата указателя');
  const move = webJs.slice(
    webJs.indexOf('const move = (ev) => {'),
    webJs.indexOf('const up = (ev) => {'),
  );
  assert.ok(!move.includes('getBoundingClientRect'), 'move без принудительного layout');
  assert.ok(webIdeas.includes('var ttsGen = 0'));
  assert.ok(webIdeas.includes('allChunks.slice(0, 50)'));
  assert.ok(sw.includes('maybeEvictRuntimeCache'));
  assert.ok(!sw.includes('await evictRuntimeCache(c, v);'));
});

test('NP/NQ web: строгие форматтеры, camo, дедуп, ретрай с сигналом', () => {
  assert.ok(!webJs.includes("typeof v === 'number' ? v.toLocaleString('ru-RU') : v"));
  assert.ok(webJs.includes("fetch('assets/offline/data/camo.json', {"));
  assert.ok(!webJs.includes('camoCache = res && res.ok ? await res.json() : {}'));
  assert.ok(webJs.includes('entry.deadlineAt')); // Ф31: имя записи
  assert.ok(
    webJs.includes(
      'async function fetchJsonRetry(url, timeoutMs, waitFn, externalSignal, deadlineAt)',
    ), // Ф31: дедлайн
  );
  const companion = read(path.join(WEB, 'companion.html'));
  assert.ok(companion.includes("r.battles.toLocaleString('ru-RU')"));
  const toast = read(path.join(SRC, 'renderer', 'toast.html'));
  assert.ok(toast.includes("battlesFinished: 'окончилось'"));
  const obs = read(path.join(SRC, 'obs-overlay.js'));
  assert.ok(obs.includes('pluralBattles(ses.battles)'));
});
