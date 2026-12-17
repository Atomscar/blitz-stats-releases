// ai-max230.test.cjs — ИИ-МАКС230: цепочка провайдеров, breaker,
// события сессии, дедуп советов, сводка шлюза (моки, без сети).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const AiMax = require('../ai-max230.js');
const Pm228 = require('../pm228.js');

test('порядок цепочки приказа владельца', () => {
  // Канонический порядок запуска — CHAIN_ORDER; CHAIN несёт ещё
  // опциональный openrouter (свой ключ) для подписи источника (JE01).
  assert.deepEqual(
    [...AiMax.CHAIN_ORDER],
    ['ollama', 'gemini', 'deepseek', 'openrouter', 'pollinations', 'gateway', 'local'] /* ZLR12 */,
  );
  assert.deepEqual(
    AiMax.CHAIN.map((s) => s.id),
    ['ollama', 'gemini', 'deepseek', 'openrouter', 'pollinations', 'gateway', 'local'],
  );
});

test('fallthrough: ошибки и выдуманная цифра ведут дальше, источник подписан', async () => {
  const prompt = 'Карьера: винрейт 61.95%, средний урон 1841, боёв 29209.';
  // Фаза31: «не ниже 1841» — цель, а факта цели в промпте нет:
  // валидатор честно режет такой текст как выдуманную цель, поэтому
  // хороший ответ здесь без целевой формулировки.
  const good =
    'Винрейт 61.95% при среднем уроне 1841 за 29209 боёв — не разменивайся первым без прикрытия союзников рядом и держи дистанцию.';
  const res = await AiMax.runChain(
    [
      { id: 'gemini', skipReason: 'no-key' },
      {
        id: 'deepseek',
        run: async () => {
          const e = new Error('HTTP 401');
          e.reason = 'bad-key';
          throw e;
        },
      },
      {
        id: 'pollinations',
        run: async () =>
          'Винрейт 99.99%, средний урон 5000 — лучший результат сервера за всю историю игры вообще.',
      },
      { id: 'gateway', run: async () => good },
    ],
    { validate: (t) => Pm228.validateAiLongText(t, prompt), clean: AiMax.stripMarkdown },
  );
  assert.equal(res.ok, true);
  assert.equal(res.provider, 'gateway');
  assert.match(res.label, /Workers AI/);
  assert.equal(res.attempts.find((a) => a.id === 'pollinations').status, 'invalid');
});

test('вся цепочка мертва — локальный fallback с причинами', async () => {
  const res = await AiMax.runChain(
    [
      { id: 'gemini', skipReason: 'no-key' },
      {
        id: 'pollinations',
        run: async () => {
          const e = new Error('HTTP 402');
          e.reason = 'limit';
          throw e;
        },
      },
      { id: 'local', run: async () => 'Локальный разбор: винрейт 61.95%.' },
    ],
    {},
  );
  assert.equal(res.provider, 'local');
  assert.equal(res.source, 'local');
  assert.match(res.failureSummary, /нет ключа/);
  assert.match(res.failureSummary, /402|лимит/);
});

test('breaker открывается и half-open после cooldown', async () => {
  let now = 1000;
  const breaker = AiMax.createBreaker({ fails: 2, cooldownMs: 60000, now: () => now });
  const fail = () =>
    AiMax.runChain(
      [
        {
          id: 'gemini',
          breaker,
          run: async () => {
            throw new Error('HTTP 500');
          },
        },
      ],
      {},
    );
  await fail();
  await fail();
  let called = 0;
  const blocked = await AiMax.runChain(
    [
      {
        id: 'gemini',
        breaker,
        run: async () => {
          called++;
          return 'x';
        },
      },
    ],
    {},
  );
  assert.equal(blocked.ok, false);
  assert.equal(called, 0);
  now += 61000;
  const probe = await AiMax.runChain(
    [
      {
        id: 'gemini',
        breaker,
        run: async () => {
          called++;
          return 'ответ';
        },
      },
    ],
    {},
  );
  assert.equal(probe.ok, true);
  assert.equal(called, 1);
});

test('события сессии: серия, тильт, смена танка, тренд, дедуп, cooldown', () => {
  let now = 5000;
  const w = AiMax.createSessionWatcher({ cooldownMs: 120000, now: () => now });
  const feed = [
    { id: 1, win: true, tank: 'IS-7' },
    { id: 2, win: true, tank: 'IS-7' },
    { id: 3, win: true, tank: 'IS-7' },
    { id: 3, win: true, tank: 'IS-7' },
    { id: 4, win: false, tank: 'E 75' },
    { id: 5, win: false, tank: 'E 75' },
    { id: 6, win: false, tank: 'E 75' },
    { id: 7, win: false, tank: 'E 75' },
  ];
  const kinds = feed.map((b) => w.observe(b).map((e) => e.kind));
  assert.ok(kinds[2].includes('win-streak'));
  assert.equal(kinds[3].length, 0);
  assert.ok(kinds[4].includes('tank-change'));
  assert.ok(kinds[6].includes('tilt'));
  assert.ok(!kinds[7].includes('tilt'));
  now += 121000;
  assert.ok(w.observe({ id: 8, win: false, tank: 'E 75' }).some((e) => e.kind === 'tilt'));
  const w2 = AiMax.createSessionWatcher({ cooldownMs: 0, now: () => now });
  let trend = false;
  for (let i = 1; i <= 10; i++) {
    if (w2.observe({ id: i, win: i > 5, tank: 'IS-7' }).some((e) => e.kind === 'trend'))
      trend = true;
  }
  assert.equal(trend, true);
});

test('дедуп одинаковых советов и сводка шлюза', () => {
  const gate = AiMax.createAdviceGate({ cooldownMs: 60000, now: () => 9000 });
  assert.equal(gate.accept('Держи урон 1950.'), true);
  assert.equal(gate.accept('Держи урон 1950.'), false);
  const s = AiMax.gatewayDiagSummary(
    {
      // П25CH-OZ03/OZ04: полный свежий контракт — все breakers,
      // остаток полосой, свежий провайдер; частичный/старый не ok.
      ok: true,
      limits: { perHwidPerDay: 60, perIpPerDay: 200 },
      neuronsLimit: 10000,
      neuronsExhausted: false,
      neuronsRemainingBand: '5000+',
      pollinations: { enabled: true, dailyLimit: 50 },
      breakers: {
        'workers-ai-70b': { open: false },
        'workers-ai-gptoss-20b': { open: false },
        pollinations: { open: false },
      },
      lastProvider: { name: 'workers-ai-70b', at: new Date().toISOString() },
    },
    true,
  );
  assert.equal(s.status, 'ok');
  assert.match(s.detail, /60/);
  assert.match(s.detail, /workers-ai-70b/);
  assert.equal(AiMax.gatewayDiagSummary(null, false).status, 'fail');
});
