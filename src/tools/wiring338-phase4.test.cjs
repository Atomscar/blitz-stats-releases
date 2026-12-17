// Фаза 4 фронт C (338): локальный proof классового остатка 39 и
// проводки 10 без живых WG/сервера/ИИ/сайта и без Windows/ПК.
// Известные значения на синтетических фикстурах, невозможное —
// null/false, а не выдуманная цифра. Не заменяет buyer-audit
// упакованного exe, ПК владельца и живые данные: параметры целиком
// этим гейтом в 100% не переводятся.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('338 ИИ: Platt/Brier — мало боёв честно без процента, калибровка известна', () => {
  const { fitPlatt } = require('../renderer/coach229-ai-core.js');
  const pairs = [];
  for (let i = 0; i < 100; i++) {
    pairs.push({ score: 0.3 + (0.4 * (i % 10)) / 9, outcome: i % 10 >= 5 ? 1 : 0 });
  }
  const small = fitPlatt(pairs.slice(0, 29));
  assert.equal(small.ok, false);
  assert.equal(small.n, 29);
  const model = fitPlatt(pairs);
  assert.equal(model.ok, true);
  assert.equal(model.holdoutN, 30);
  assert.equal(model.brier, 0.0816);
  assert.equal(model.brierBase, 0.25);
  assert.ok(model.brier < model.brierBase);
  assert.equal(model.predictPct(0.3), 8);
  assert.equal(model.predictPct(0.7), 92);
  assert.equal(model.predictPct(2), null);
  assert.equal(model.predictPct(-0.1), null);
});

test('338 ИИ/сессия: Байес, Glicko-2, CUSUM и SPRT-тильт — известные значения', () => {
  const a = require('../analytics229.js');
  const bayes = a.bayesShrinkRate(60, 100);
  assert.ok(Math.abs(bayes.ratePct - 57.6923076923) < 1e-9);
  assert.equal(a.bayesShrinkRate(0, 0), null);
  assert.equal(a.bayesShrinkRate(11, 10), null);
  const win = a.glicko2({ rating: 1500, rd: 200, vol: 0.06 }, [
    { rating: 1500, rd: 200, score: 1 },
  ]);
  const loss = a.glicko2({ rating: 1500, rd: 200, vol: 0.06 }, [
    { rating: 1500, rd: 200, score: 0 },
  ]);
  assert.ok(win.rating > 1500 && loss.rating < 1500);
  assert.ok(Math.abs(win.rating + loss.rating - 3000) < 1e-9);
  assert.ok(win.rd < 200);
  const down = a.cusumWinShift(Array(20).fill(0));
  assert.equal(down.alarm, true);
  assert.equal(down.direction, 'down');
  assert.equal(a.sprtTilt(Array(30).fill(0)).decision, 'tilt');
});

test('338 ИИ: локальный фолбэк против карьеры и eval выдуманных цифр', () => {
  const aq = require('../advice-quality.js');
  const facts = aq.adviceFacts({
    session: { battles: 10, wins: 3, winrate: 30, avgDamage: 900 },
    career: { winrate: 55, avgDamage: 1700 },
    results: Array.from({ length: 10 }, (_, i) => ({ win: i < 3 })),
  });
  const text = aq.localAdvice(facts);
  assert.ok(text.includes('900') && /1[\s\u00a0]700/.test(text) && text.includes('30%')); // группировка тысяч
  assert.ok(!text.includes('*'), 'без звёздочек форматирования');
  assert.equal(aq.validateAdvice(text, facts).ok, true);
  assert.equal(aq.validateAdvice('Урон 9999, винрейт 30%', facts).ok, false);
});

test('338 сессия/диагностика: карантин, дедуп и неизвестное — null, не ноль', () => {
  const s = require('../session230.js');
  const q = s.quarantineBattles([
    { arenaId: 1, win: true, damage: 2000, tankId: 10 },
    { arenaId: 1, win: true, damage: 2000, tankId: 10 },
    { arenaId: 2, win: false, damage: -1, tankId: 10 },
  ]);
  assert.equal(q.clean.length, 1);
  assert.equal(q.duplicates, 1);
  assert.equal(q.quarantined.length, 1);
  assert.equal(q.quarantined[0].reasons[0].code, 'negative');
  const summary = s.replaySessionSummary([
    { win: true, damage: 2000 },
    { win: false, damage: 1000 },
  ]);
  assert.equal(summary.winrate, 50);
  assert.equal(summary.fields.damage.avg, 1500);
  assert.equal(summary.fields.frags.avg, null);
  assert.equal(summary.survival, null);
});

test('338 диагностика: лестница самовосстановления и история здоровья', () => {
  const h = require('../health230.js');
  // DH0106D17-ZLN46: пустое состояние не доказано — give-up, не «всё здорово»;
  // none только при явных false-флагах лестницы.
  assert.equal(h.selfHealNext({}).action, 'give-up');
  assert.equal(
    h.selfHealNext({
      cacheBroken: false,
      aiDead: false,
      widgetDead: false,
      channelDead: false,
      storeBroken: false,
    }).action,
    'none',
  );
  assert.equal(h.selfHealNext({ cacheBroken: true }).action, 'rebuild-cache');
  assert.equal(
    h.selfHealNext({ cacheBroken: true, attempts: { 'rebuild-cache': 3 } }).action,
    'give-up',
  );
  assert.equal(
    h.selfHealNext({
      cacheBroken: true,
      aiDead: true,
      attempts: { 'rebuild-cache': 3 },
    }).action,
    'ai-local-fallback',
  );
  const history = h.healthHistoryAppend(
    [{ day: '2026-12-12', status: 'ok' }],
    { day: '2026-12-12', status: 'warn' },
    90,
  );
  assert.equal(history.length, 1, 'один снапшот на день');
  assert.equal(history[0].status, 'warn');
  // DH0106D17-ZLN19: ok без проверок — warn; доказанный ok несёт checks.
  const trend = h.healthTrend([
    { day: '2026-12-10', status: 'ok', checks: { files: 'ok' } },
    { day: '2026-12-11', status: 'fail' },
    { day: '2026-12-12', status: 'ok', checks: { files: 'ok' } },
  ]);
  assert.deepEqual(trend.counts, { ok: 2, warn: 0, fail: 1 });
  assert.equal(trend.lastStatus, 'ok');
});

test('338 проводка: свежий store дефолты, скраб синтетики, outbox', () => {
  const pd = require('../renderer/pd228.js');
  assert.equal(pd.widgetDefaults().widgetShowTank, true);
  const fresh = main.slice(main.indexOf('let store ='), main.indexOf('let store =') + 3000);
  assert.ok(/errorReporting: false/.test(fresh), 'автоотчёты по умолчанию выключены');
  assert.ok(/speechEnabled: false/.test(fresh), 'голос тренера по умолчанию выключен');
  assert.ok(main.includes('widgetShowTankRepaired226'), 'миграция одноразовая, с guard');
  const wd = require('../wiring-diag230.js');
  const scrubbed = wd.scrubErrorText('token=synthetic-test-value-123456');
  assert.ok(!scrubbed.includes('synthetic-test-value-123456'));
  const outbox = require('../report-outbox.js');
  assert.equal(outbox.idempotencyKey({ a: 1, b: 2 }), outbox.idempotencyKey({ b: 2, a: 1 }));
  assert.ok(outbox.backoffMs(99) <= outbox.BACKOFF_MAX_MS);
});

test('338 упаковка/проводка: модули в build.files и подключены', () => {
  const files = pkg.build.files;
  for (const f of [
    'analytics229.js',
    'analytics-core229.js',
    'session230.js',
    'session-core230.js',
    'coach230.js',
    'health230.js',
    'health-core230.js',
    'wiring230.js',
    'wiring-diag230.js',
    'report-outbox.js',
    'advice-core230.js',
    'advice-quality.js',
    'renderer/**/*',
  ]) {
    assert.ok(files.includes(f), f);
  }
  assert.ok(indexHtml.includes('coach229-ai-core.js'));
  assert.ok(indexHtml.includes('../analytics229.js'));
  const wiring = fs.readFileSync(path.join(root, 'wiring230.js'), 'utf8');
  assert.ok(wiring.includes("require('./session230.js')"));
  assert.ok(wiring.includes("require('./coach230.js')"));
  assert.ok(main.includes('wiring230().payload('));
  assert.ok(main.includes('wiring230().diagExtra('));
});
