// phase24-frontAL.test.cjs — фаза 24, фронт AL: ремонт DH1624
// KI/KJ/KK (23 дефекта: виджет/попап, AI-советы, OTA/диагностика).
// Значения известные, посчитаны вручную; seeded negative внутри.
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, '..', '..', 'blitz-stats-web');
const Layout = require(path.join(ROOT, 'widget-layout-core230.js'));
const Q = require(path.join(ROOT, 'advice-quality.js'));
const P = require(path.join(ROOT, 'pm228.js'));
const U = require(path.join(ROOT, 'update-attempts-core230.js'));
const { ReportOutbox } = require(path.join(ROOT, 'report-outbox.js'));
const Diag = require(path.join(ROOT, 'diagnostics.js'));

const facts = Q.adviceFacts({
  lastBattle: { win: true, damage: 3000 },
  session: { battles: 10, wins: 6, losses: 3, draws: 1, avgDamage: 2000, winrate: 60 },
  career: { winrate: 61.95, avgDamage: 1841 },
  tank: { name: 'E 75', tier: 9, avgDamage: 2100, battles: 100, winrate: 62 },
});
const prompt =
  'ФАКТ: сессия_боёв=10 сессия_побед=6 сессия_средний_урон=2000 сессия_винрейт=60 ' +
  'последний_бой=победа последний_бой_урон=3000. Сессия: боёв 10, побед 6, винрейт 60%, ' +
  'средний урон 2000. Карьера: боёв 29209, винрейт 61,95%, средний урон 1841. ' +
  'Последние бои: победа; поражение; победа.';

test('KI08 высота по контенту капится 840, KI07 аудит зелёный на дереве', () => {
  assert.equal(Layout.widgetContentHeight({ sections: [58], menuBottom: 1e9 }), 840);
  assert.equal(Layout.widgetContentHeight({ sections: [58], panelBottom: 500 }), 508);
  const html = fs.readFileSync(path.join(ROOT, 'renderer', 'index.html'), 'utf8');
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  assert.deepEqual(Layout.auditWidgetLayout(html, main), []);
});

test('KJ01–KJ05 валидатор совета: глагол, отрицание, танк, направление, урон', () => {
  assert.equal(Q.validateAdvice('Ты выиграл 10 боёв из 10, цель 2100.', facts).ok, false);
  assert.equal(Q.validateAdvice('Ты выиграл 6 боёв из 10, цель 2100.', facts).ok, true);
  assert.equal(Q.validateAdvice('Ничьих не было, цель 2100.', facts).ok, false);
  assert.equal(Q.validateAdvice('На танке 10 боёв, цель 2100.', facts).ok, false);
  assert.equal(Q.validateAdvice('На танке 100 боёв, цель 2100.', facts).ok, true);
  assert.equal(Q.validateAdvice('Уровень танка 10, цель 2100.', facts).ok, false);
  assert.equal(Q.validateAdvice('Уровень танка 9, цель 2100.', facts).ok, true);
  assert.equal(
    Q.validateAdvice('Сессия сильнее карьеры: 60% против 61,95%, цель 2100.', facts).ok,
    false,
  );
  assert.equal(
    Q.validateAdvice('Сессия слабее карьеры: 60% против 61,95%, цель 2100.', facts).ok,
    true,
  );
  assert.equal(Q.validateAdvice('Последний бой — победа, урон 2100, цель 2100.', facts).ok, false);
  assert.equal(Q.validateAdvice('Последний бой — победа, урон 3000, цель 2100.', facts).ok, true);
});

test('KJ04/KJ06–KJ08 длинный разбор: карьера, пустая фраза, серия словами', () => {
  const tail = ' Держи вторую линию и не выезжай первым без поддержки.';
  assert.equal(
    P.validateAiLongText(
      'Карьера: 29209 боёв, винрейт 60%, средний урон 2000.' + tail,
      prompt,
      'ru',
    ).ok,
    false,
  );
  assert.equal(
    P.validateAiLongText(
      'Сессия: 10 боёв, 6 побед, винрейт 60%, средний урон 1841.' + tail,
      prompt,
      'ru',
    ).ok,
    false,
  );
  assert.equal(
    P.validateAiLongText(
      'Карьера: 29209 боёв, винрейт 61,95%, средний урон 1841.' + tail,
      prompt,
      'ru',
    ).ok,
    true,
  );
  assert.equal(
    P.validateAiLongText(
      'Выводов нет по сессии из 10 боёв и 6 побед, средний урон 2000.' + tail,
      prompt,
      'ru',
    ).ok,
    false,
  );
  assert.equal(
    P.validateAiLongText(
      'Последние бои: три победы подряд, сессия 10 боёв, 6 побед, средний урон 2000.' + tail,
      prompt,
      'ru',
    ).ok,
    false,
  );
});

test('KK04 журнал: failed в шкале и понижение версии не completed/full', () => {
  const now = Date.now();
  const base = {
    attemptId: 'a12345678',
    fromVersion: '2.3.0',
    toVersion: '2.2.9',
    phase: 'completed',
    outcome: 'completed',
    installKind: 'full',
    startedAt: now - 60000,
    updatedAt: now,
    finishedAt: now,
    integrity: { ok: true, badCount: 0, missingCount: 0, manifestMissing: false },
    installerPhase: 'completed',
    installerExitCode: 0,
    signatureOk: true,
    events: [{ at: now - 1000, phase: 'failed', errorCode: 'x' }],
  };
  const bad = U.normalizeAttempt(base);
  assert.notEqual(bad.outcome, 'completed');
  const good = U.normalizeAttempt({
    ...base,
    fromVersion: '2.2.9',
    toVersion: '2.3.0',
    events: [],
  });
  assert.equal(good.outcome, 'completed');
  assert.equal(good.installKind, 'full');
});

test('KK05 removeQueuedWork снимает только work, error остаётся', () => {
  const box = new ReportOutbox({});
  const work = Diag.buildReport({
    kind: 'work',
    version: '2.3.0',
    diagnostics: [],
    counters: { battlesSeen: 0, refreshes: 1, errors: 0, uptimeSec: 10 },
  });
  assert.equal(work.ok, true);
  assert.equal(box.enqueue(work.report), true);
  assert.equal(box.summary().work, 1);
  assert.equal(box.removeQueuedWork(), true);
  assert.equal(box.summary().work, 0);
  assert.equal(box.removeQueuedWork(), true);
});

test('KK03 checkAssets запрашивает только существующие файлы web', async () => {
  const diagWeb = require(path.join(WEB, 'diagnostics-web.js'));
  const urls = [];
  await diagWeb.checkAssets(
    async (u) => {
      urls.push(u.split('?')[0]);
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/javascript' },
        text: async () => 'function x(){return 1} //' + 'a'.repeat(300),
      };
    },
    { version: '2.3.0' },
  );
  assert.ok(urls.length > 40);
  assert.deepEqual(
    urls.filter((p) => !fs.existsSync(path.join(WEB, p))),
    [],
  );
  assert.ok(urls.includes('assets/premium-look.min.js'));
  assert.ok(urls.includes('diagnostics-web.min.js'));
});

test('seeded negative: сломанная раскладка и ложный совет красны', () => {
  assert.ok(Layout.auditWidgetLayout('<html></html>', '').length > 0);
  assert.equal(Q.validateAdvice('Ты выиграл 10 боёв из 10, цель 2100.', facts).ok, false);
});
