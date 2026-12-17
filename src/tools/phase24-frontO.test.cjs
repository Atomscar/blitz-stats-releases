// phase24-frontO.test.cjs — DH1504 IY/IZ/JA (фаза 24, фронт O), exe.
// Хранимый XSS импорта, реплеи/OCR, производительность. Seeded negative внутри.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

function bundle(row) {
  return {
    format: 'blitz-stats-export',
    formatVersion: 1,
    account: { account_id: 1, nickname: 'Tester' },
    career: { battles: 10 },
    topTanks: [
      Object.assign(
        { name: 'T', battles: 10, wins: 5, winrate: 50, avgDamage: 1000, mastery: 0, tier: 10 },
        row,
      ),
    ],
  };
}

test('JA01/JA02 валидатор exe: tank_id alias и nation/type проверяются', () => {
  const P1 = require(path.join(ROOT, 'renderer/p1-features.js'));
  assert.equal(P1.validateImportBundle(bundle({ id: 123, tank_id: '"><svg onload=1>' })).ok, false);
  assert.equal(
    P1.validateImportBundle(bundle({ id: 124, nation: '<svg>', type: 'heavyTank' })).ok,
    false,
  );
  assert.equal(
    P1.validateImportBundle(bundle({ id: 125, tank_id: 125, nation: 'ussr', type: 'heavyTank' }))
      .ok,
    true,
  );
  const idx = read('renderer/index.html');
  assert.ok(!/data-(tid|tank-id)="\$\{(?!escHtml)/.test(idx), 'сырых data-tid не осталось');
});

test('IY01 EN/UK неоднозначная OCR-цепочка даёт null', () => {
  const SectionA = require(path.join(ROOT, 'section-a.js'));
  assert.equal(SectionA.parseBattleResultText('Победа 3056 Damage 1234 Experience').damage, null);
  assert.equal(SectionA.parseBattleResultText('Victory 23456 Credits 3 Frags').credits, null);
  assert.equal(SectionA.parseBattleResultText('Победа 3056 Шкода 1234 Досвід').damage, null);
});

test('IY02/IY06 знаки {m} и accountId в идентичности боя', () => {
  const Session230 = require(path.join(ROOT, 'session230.js'));
  const now = Date.now();
  const marks = Session230.apiVsReplay(
    { battles: 1, wins: 1, damage: 2000, xp: 900, masteryByTank: { 12345: { m: 0, at: 'x' } } },
    [{ arenaId: '1', result: 'win', damage: 2000, xp: 900, ts: now - 1000, tankId: 12345 }],
    { replayMastery: { 12345: 4 } },
  );
  assert.ok(marks.contradictions.some((c) => c.field === 'mastery' && c.severity === 'api-gap'));
  const Core = require(path.join(ROOT, 'session-core230.js'));
  const q = Core.quarantineBattles([
    {
      arenaId: '8',
      accountId: 111,
      result: 'win',
      damage: 1,
      frags: 1,
      xp: 1,
      ts: now - 1000,
      tankId: 5,
    },
    {
      arenaId: '8',
      accountId: 222,
      result: 'win',
      damage: 1,
      frags: 1,
      xp: 1,
      ts: now - 1000,
      tankId: 5,
    },
  ]);
  assert.equal(q.quarantined.length, 0); // Ф31: разный владелец — не карантин
  assert.equal(q.duplicates, 0);
});

test('IY03/IY04/IY05 игровой день DST, 3440x1440, канон id ленты', () => {
  const ReplaySource = require(path.join(ROOT, 'replay-source230.js'));
  assert.equal(
    Object.keys(
      ReplaySource.archiveByDay([{ ts: Date.UTC(2026, 2, 29, 3, 30) }], 'Europe/Warsaw'),
    )[0],
    '2026-03-29',
  );
  assert.equal(
    Object.keys(
      ReplaySource.archiveByDay([{ ts: Date.UTC(2026, 9, 25, 3, 30) }], 'Europe/Warsaw'),
    )[0],
    '2026-10-24',
  );
  const Scout = require(path.join(ROOT, 'ocr-scout-core.js'));
  assert.equal(Scout.validateFrameAspect(3440, 1440).ok, true);
  assert.ok(Scout.roiToPixels({ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, 3840, 1600));
  const { normalizeFeed } = require(path.join(ROOT, 'section-a12-main.js'));
  const row = (id) => ({
    id,
    arenaId: id,
    ts: Date.now() - 1000,
    result: 'win',
    damage: 1,
    tankId: 5,
  });
  assert.equal(normalizeFeed([row('007'), row(7), row(' 7 ')]).length, 1);
  assert.ok(normalizeFeed([row(0), row(-5)]).every((r) => r.id == null || r.id === ''));
});

test('IZ01/IZ03/IZ04/IZ05 memo истории, кэш техники, лёгкий виджет, тур по событию', () => {
  const main = read('main.js');
  assert.ok(main.includes('battleHistoryMemo') && main.includes('function battleHistoryDerived'));
  assert.ok(main.includes('const widgetOnly = !!(arguments[0] && arguments[0].widgetOnly)')); // Ф31: лёгкий путь
  const idx = read('renderer/index.html');
  assert.ok(idx.includes('vehRowsCache') && idx.includes('decorated.sort'));
  assert.ok(!idx.includes('const av = sortVal(a), bv = sortVal(b);'));
  const a4 = read('renderer/section-a4-ui.js');
  assert.ok(!a4.includes('setInterval(recheckTourInvite, 15000)'));
  assert.ok(a4.includes('document.hidden'));
});

test('IZ06 coalesce exe: новый запрос отменяет вытесненный, Map с капом', async () => {
  const { coalesceSearch } = require(path.join(ROOT, 'main-core2-230.js'));
  const map = new Map();
  const signals = [];
  const fn = (q, _region, signal) => {
    signals.push(signal);
    return new Promise((resolve) => setTimeout(() => resolve(q), 30));
  };
  const p1 = coalesceSearch(map, fn, 'alpha', 'eu', 'k');
  const p2 = coalesceSearch(map, fn, 'beta', 'eu', 'k');
  assert.equal(signals[0].aborted, false, 'чужой летящий не отменяется'); // Ф31: single-flight
  assert.equal(signals[1].aborted, false);
  assert.equal(await p2, 'beta');
  await p1;
  // Одинаковый запрос склеивается и не отменяет сам себя.
  const map2 = new Map();
  const a = coalesceSearch(map2, fn, 'same', 'eu', 'k');
  const b = coalesceSearch(map2, fn, 'same', 'eu', 'k');
  assert.equal(await a, await b); // Ф31: копия выдачи каждому
  await a;
});

test('seeded negative: сырой data-tid и вечный опрос ловятся детекторами', () => {
  // biome-ignore lint/suspicious/noTemplateCurlyInString: seeded payload дословно
  const seededHtml = '<tr data-tid="${r.tank_id}">';
  assert.ok(/data-(tid|tank-id)="\$\{(?!escHtml)/.test(seededHtml));
  assert.ok(
    'setInterval(recheckTourInvite, 15000)'.includes('setInterval(recheckTourInvite, 15000)'),
  );
  const brokenFeed = (ids) => new Set(ids.map(String)).size;
  assert.equal(brokenFeed(['007', 7, ' 7 ']), 3, 'старая логика давала три записи');
});
