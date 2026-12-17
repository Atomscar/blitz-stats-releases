// frontlq-230.test.cjs — LQ P1 residual 2.3.0: scrub echo всех форм
// секретов (allowlist живёт), линейная валидация AI-ответа,
// unhandledRejection не роняет main, throw/типы/диапазоны модулей.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const ipc = require('../ipc-payload-budget.js');
const cf = require('../career-floor-core.js');
const cel = require('../celebrate-core.js');
const dc = require('../delta-cache-io.js');
const ai = require('../ai-max-core230.js');

test('LQ ipc: flood символов, бросающие getter/Proxy/opts, msgLabel snapshot', () => {
  const o = { a: 1 };
  for (let i = 0; i < 50000; i++) o[Symbol('s' + i)] = i;
  const t = Date.now();
  assert.equal(typeof ipc.payloadBudgetError(o), 'string');
  assert.ok(Date.now() - t < 1000);
  assert.equal(
    typeof ipc.payloadBudgetError({
      get a() {
        throw new Error('g');
      },
    }),
    'string',
  );
  assert.equal(
    typeof ipc.payloadBudgetError(
      new Proxy(
        { a: 1 },
        {
          ownKeys() {
            throw new Error('ok');
          },
        },
      ),
    ),
    'string',
  );
  assert.equal(
    typeof ipc.payloadBudgetError(
      { a: 1 },
      {
        get strictJson() {
          throw new Error('o');
        },
      },
    ),
    'string',
  );
  let i = 0;
  assert.equal(
    ipc.msgLabel({
      toString() {
        if (++i > 1) throw new Error('x');
        return 'ok';
      },
    }),
    'ok',
  );
  assert.equal(ipc.payloadBudgetError({ a: [1, { b: 'x' }] }), null);
});

test('LQ career echo: секреты всех форм режутся, allowlist живёт', () => {
  for (const v of [
    'license: MARKER12345',
    'sessionId=MARKER12345',
    'hwid=MARKER12345',
    'auth=MARKER12345',
    '"license":"MARKER12345"',
    'myLicenseKey=MARKER12345',
    'user_session_id=MARKER12345',
    'cookie=MARKER12345',
  ]) {
    assert.ok(!cf.cleanEcho({ sourceLabel: v }).sourceLabel.includes('MARKER12345'), v);
    assert.ok(!ai.scrubText(v).includes('MARKER12345'), v);
  }
  const keep = cf.cleanEcho({ sourceLabel: 'author=Bob tokenCount=5 hotkey=F1' }).sourceLabel;
  assert.ok(
    keep.includes('author=Bob') && keep.includes('tokenCount=5') && keep.includes('hotkey=F1'),
  );
  const keepAi = ai.scrubText('author=Bob tokenCount=5 hotkey=F1');
  assert.ok(
    keepAi.includes('author=Bob') &&
      keepAi.includes('tokenCount=5') &&
      keepAi.includes('hotkey=F1'),
  );
});

test('LQ career echo: вложенные диапазоны, отношения, типы, даты', () => {
  const e = cf.cleanEcho({
    regularBattles: 10,
    wins: 8,
    losses: 8,
    hits: 20,
    shots: 10,
    ratingView: { winrate: 9999, avgDamage: -5 },
  });
  assert.equal(e.ratingView.winrate, null);
  assert.equal(e.ratingView.avgDamage, null);
  assert.equal(e.wins, null);
  assert.equal(e.hits, null);
  const t = cf.cleanEcho({
    accountId: { evil: 1 },
    nickname: 123,
    updatedAt: '2999-01-01',
    createdAt: -5,
    date: 'junk',
  });
  assert.deepEqual(
    [t.accountId, t.nickname, t.updatedAt, t.createdAt, t.date],
    [null, null, null, null, null],
  );
  assert.equal(cf.cleanEcho({ nickname: 'a'.repeat(1000000) }).nickname.length, 512);
  assert.equal(cf.pctOf(18095, 29209), 61.95);
});

test('LQ career sanitize/FLOOR_KEYS: строгие счётчики, readonly список', () => {
  assert.equal(cf.sanitizeCounters({ regularBattles: '100' }).regularBattles, null);
  assert.equal(cf.sanitizeCounters({ regularBattles: -5 }).regularBattles, null);
  assert.equal(cf.sanitizeCounters({ damageDealt: 1.5 }).damageDealt, null);
  assert.equal(cf.sanitizeCounters([1, 2]), null);
  cf.FLOOR_KEYS.push('apiKey');
  assert.equal(cf.careerCounters({ regularBattles: 1, apiKey: 123 }).apiKey, undefined);
  assert.equal(
    cf.mergeCareerFloor({ regularBattles: 10, wins: 6 }, { regularBattles: 12, wins: 7 })
      .regularBattles,
    12,
  );
});

test('LQ celebrate: cleanLabel кап, canonicalJson getter, eachSafe callback', () => {
  assert.equal([...cel.cleanLabel('😀'.repeat(200000), 'fb')].length, 128);
  assert.equal(cel.cleanLabel('IS-7', 'fb'), 'IS-7');
  assert.doesNotThrow(() =>
    cel.canonicalJson({
      get a() {
        throw new Error('g');
      },
    }),
  );
  let n = 0;
  cel.eachSafe([1, 2, 3], (x) => {
    n++;
    if (x === 2) throw new Error('fn');
  });
  assert.equal(n, 3);
});

test('LQ delta: attempt async, строгая ISO-дата, null-helpery', async () => {
  let unhandled = false;
  const onU = () => {
    unhandled = true;
  };
  process.on('unhandledRejection', onU);
  dc.attempt(async () => {
    throw new Error('async-lq');
  });
  await new Promise((r) => setTimeout(r, 30));
  process.removeListener('unhandledRejection', onU);
  assert.equal(unhandled, false);
  assert.equal(dc.cleanCachedAt('01/02/2026'), null);
  assert.equal(dc.cleanCachedAt('Jan 2 2026'), null);
  assert.equal(dc.installerFingerprint(null), null);
  assert.equal(dc.sha512Buffer(null), null);
  assert.equal(dc.isSha512(dc.sha512Buffer(Buffer.from('abc'))), true);
});

test('LQ ai: stripMarkdown линейный, scrubText max=NaN', () => {
  const t = Date.now();
  assert.equal(ai.stripMarkdown('['.repeat(20000)).length, 20000);
  assert.ok(Date.now() - t < 500);
  assert.equal(ai.stripMarkdown('[текст](https://x.y) [[x]](url) ![alt](u)'), 'текст x alt');
  assert.equal(ai.scrubText('abcdef', NaN), 'abcdef');
  assert.equal(ai.scrubText('abcdef', 0), '');
});
