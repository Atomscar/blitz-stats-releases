// perf-budgets230.test.cjs — детерминированный гейт бюджетов скорости
// 2.3.0 (пакет «Скорость всего приложения»). Тайминги здесь НЕ меряем
// (flaky в CI): реестр, вердикт, слабый ПК, статика сайта/exe и дедуп
// живых данных. Живые тайминги — proof test-perf-budgets-230.js.
// Запуск: node --test tools/perf-budgets230.test.cjs
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const zlib = require('node:zlib');
const M = require('../perf-budgets230.js');
const { createNetFetch } = require('../net-fetch.js');

const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, '..', '..', 'blitz-stats-web');

test('реестр: все системы приказа покрыты, бюджеты валидны', () => {
  const v = M.validateBudgets();
  assert.deepEqual(v.problems, []);
  assert.equal(v.ok, true);
  for (const system of M.REQUIRED_SYSTEMS) {
    assert.ok(
      M.BUDGETS.some((b) => b.system === system),
      'нет бюджета системы: ' + system,
    );
  }
});

test('реестр: битый бюджет ловится самопроверкой', () => {
  const broken = M.BUDGETS.map((b) => ({ ...b }));
  broken[0] = { ...broken[0], budgetMs: 0, weakFactor: 0.5, degradation: '' };
  const v = M.validateBudgets(broken);
  assert.equal(v.ok, false);
  assert.ok(v.problems.length >= 3);
});

test('медиана и вердикт: превышение и пустые замеры — красные', () => {
  assert.equal(M.median([3, 1, 2]), 2);
  assert.equal(M.median([1, 2, 3, 4]), 2.5);
  assert.equal(M.median([]), null);
  assert.equal(M.median(['x', Number.NaN]), null);
  const b = M.byId('tabs.tankList');
  // KX07: timing-гейт требует budget.runs проб; меньше — не зелёный.
  const okRuns = Array.from({ length: b.runs }, (_, i) => 10 + (i % 3));
  assert.equal(M.verdict(okRuns, b).ok, true);
  assert.equal(M.verdict([10, 12, 11], b).ok, false);
  assert.equal(M.verdict(Array(b.runs).fill(100), b).ok, false);
  assert.equal(M.verdict([], b).ok, false);
  assert.equal(M.verdict(null, b).ok, false);
  // Один выброс не валит гейт: решает медиана, не максимум.
  const outlier = Array(b.runs).fill(6);
  outlier[2] = 5000;
  assert.equal(M.verdict(outlier, b).ok, true);
});

test('слабый ПК: weakBudget = budget x factor, не меньше основного', () => {
  for (const b of M.BUDGETS) {
    const weak = M.weakBudgetMs(b);
    assert.ok(weak >= b.budgetMs, b.id);
    if (b.uiBlocking && b.kind === 'timing') {
      assert.ok(b.weakFactor >= 2, 'UI-бюджет без запаса слабого ПК: ' + b.id);
    }
  }
});

test('интерфейс скриншот+OCR задан, замер не дублируется здесь', () => {
  for (const id of ['shot.capture', 'shot.ocr', 'shot.total']) {
    const b = M.byId(id);
    assert.ok(b && b.kind === 'interface' && b.budgetMs > 0, id);
    assert.equal(b.uiBlocking, false, id + ': OCR не блокирует UI');
  }
  // SPEED230-контракт (05:56): кап захвата 1920x1200 с пропорциями +
  // probe-гейт 960px, а не прежний кап 2560. Бюджет захвата не
  // ослабляем: кап стал уже (-44% пикселей), budgetMs прежний.
  assert.ok(M.byId('shot.capture').budgetMs <= 1500, 'бюджет захвата не ослаблен');
  assert.match(M.byId('shot.capture').degradation, /1920x1200/);
  const Shot = require('../screenshot230.js');
  assert.equal(Shot.OCR_CAPTURE_MAX_WIDTH, 1920);
  assert.equal(Shot.OCR_CAPTURE_MAX_HEIGHT, 1200);
  assert.equal(Shot.OCR_PROBE_WIDTH, 960);
  assert.deepEqual(Shot.captureSizeFor(2560, 1600, 1), { width: 1920, height: 1200 });
  // Пропорции сохраняются: 16:9 не растягивается в 1920x1200.
  assert.deepEqual(Shot.captureSizeFor(3840, 2160, 1), { width: 1920, height: 1080 });
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  assert.match(
    main,
    /require\('\.\/screenshot230\.js'\)\.captureSizeFor\(/,
    'downscale кадра до OCR на месте: main капает через captureSizeFor',
  );
  assert.doesNotMatch(main, /Math\.min\(2560/, 'прежний кап 2560 не вернулся');
  const a13 = fs.readFileSync(path.join(ROOT, 'section-a13-main.js'), 'utf8');
  assert.match(a13, /OCR_PROBE_WIDTH/, 'probe-гейт: уменьшенный кадр первым');
  assert.match(a13, /probeLooksLikeResult/, 'probe-гейт: full OCR только по маркерам');
});

test('статика сайта и exe в бюджете (байты, детерминированно)', (t) => {
  // H-230: в mirror/CI дерева web рядом нет — честный skip (allowlist
  // gates «второе дерево не найдено»), не false-green; локально, где
  // web есть, проверка реальная и полная.
  if (!fs.existsSync(path.join(WEB, 'index.html'))) {
    t.skip('второе дерево не найдено рядом (blitz-stats-web) — статика сайта только локально');
    return;
  }
  const indexHtml = fs.readFileSync(path.join(WEB, 'index.html'));
  assert.ok(
    indexHtml.length <= M.byId('web.indexHtml').budgetMs,
    'web index.html ' + indexHtml.length,
  );
  const gz = zlib.gzipSync(indexHtml, { level: 9 }).length;
  assert.ok(gz <= M.byId('web.indexGzip').budgetMs, 'web index gzip ' + gz);
  const html = indexHtml.toString('utf8');
  const blocking = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  assert.ok(blocking.length >= 10, 'блокирующие скрипты найдены: ' + blocking.length);
  let sum = 0;
  for (const src of blocking) {
    const file = path.join(WEB, src.split('?')[0]);
    sum += zlib.gzipSync(fs.readFileSync(file), { level: 9 }).length;
    // Ф31: preload скриптов намеренно нет (П26DV-TE02: speculative parser
    // находит скрипты конца body; preload только первого экрана).
    assert.ok(
      !html.includes('<link rel="preload" href="' + src + '" as="script">'),
      'лишний preload скрипта: ' + src,
    );
  }
  assert.ok(
    sum <= M.byId('web.blockingJsGzip').budgetMs,
    'blocking JS gzip ' + sum + ' > ' + M.byId('web.blockingJsGzip').budgetMs,
  );
  const renderer = fs.statSync(path.join(ROOT, 'renderer', 'index.html')).size;
  assert.ok(renderer <= M.byId('exe.rendererHtml').budgetMs, 'renderer ' + renderer);
});

test('модуль не поставляется мёртвым грузом: нет в build.files/ordering (DH2334D16-ZKO03)', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.ok(!pkg.build.files.includes('perf-budgets230.js'));
  const ordering = fs.readFileSync(path.join(ROOT, 'asar-ordering.txt'), 'utf8');
  assert.ok(!ordering.split('\n').includes('perf-budgets230.js'));
  const lines = fs.readFileSync(path.join(ROOT, 'perf-budgets230.js'), 'utf8').split('\n').length;
  assert.ok(lines <= 600, 'модуль ≤600 строк: ' + lines);
});

test('живые данные: дедуп in-flight, 3 параллельных = 1 запрос', async () => {
  let hits = 0;
  const server = http.createServer((_req, res) => {
    hits += 1;
    setTimeout(() => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"status":"ok"}');
    }, 60);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const nf = createNetFetch({ userAgent: 'BlitzStats/test' });
    const url = 'http://127.0.0.1:' + server.address().port + '/wotb/account/info/?x=1';
    const results = await Promise.all([
      nf.fetchJson(url, 5000),
      nf.fetchJson(url, 5000),
      nf.fetchJson(url, 5000),
    ]);
    assert.deepEqual(results, ['{"status":"ok"}', '{"status":"ok"}', '{"status":"ok"}']);
    assert.equal(hits, 1, 'транспортный запрос один, а не три');
    assert.ok(hits <= M.byId('live.dedup').budgetMs);
    assert.equal(nf.inflightCount(), 0, 'запись дедупа убрана после settle');
    // После settle кэша нет: следующий вызов — новый честный запрос.
    await nf.fetchJson(url, 5000);
    assert.equal(hits, 2);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('живые данные: ошибка дедупа не кэшируется, чужой URL не слипается', async () => {
  let hits = 0;
  const server = http.createServer((req, res) => {
    hits += 1;
    if (req.url.startsWith('/bad')) {
      res.writeHead(500, { 'content-type': 'text/plain' });
      res.end('nope');
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"ok":true}');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const nf = createNetFetch({ userAgent: 'BlitzStats/test' });
    const base = 'http://127.0.0.1:' + server.address().port;
    await assert.rejects(nf.fetchJson(base + '/bad', 5000));
    await assert.rejects(nf.fetchJson(base + '/bad', 5000));
    assert.equal(hits, 2, 'ошибка не закеширована дедупом');
    const both = await Promise.all([
      nf.fetchJson(base + '/a', 5000),
      nf.fetchJson(base + '/b', 5000),
    ]);
    assert.deepEqual(both, ['{"ok":true}', '{"ok":true}']);
    assert.equal(hits, 4, 'разные URL — разные запросы');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
