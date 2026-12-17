// Фаза 25, фронт CK: ремонт DH2149 PK/PL/PM (16 дефектов, P1=3).
// Свежий store с дефолтами без переключателей (урок 2.2.6); входы
// отличны от proof-фикстур. Parse-гейт inline обязателен.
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
  assert.strictEqual(fresh.settings.region, 'eu');
  assert.strictEqual(fresh.settings.aiEnabled, false);
  assert.strictEqual(fresh.settings.discordEnabled, false);
  assert.strictEqual(fresh.settings.ollama, false);
});

test('parse-гейт inline exe+web+companion, seeded грабли видны', () => {
  assert.strictEqual(inlineParses(read(path.join(SRC, 'renderer', 'index.html'))), true);
  assert.strictEqual(inlineParses(read(path.join(WEB, 'index.html'))), true);
  assert.strictEqual(inlineParses(read(path.join(WEB, 'companion.html'))), true);
  assert.strictEqual(
    inlineParses('<script>function f(){ if (x) { g(); // к } }; }</script>'),
    false,
  );
});

test('PK01/PK06 дельты таблицы: край ±100 и кап прироста, честные целы', () => {
  const Pt = require(path.join(SRC, 'renderer', 'pt228.js'));
  // Ровно 100 против 0 — законные 100.
  const full = Pt.columnDelta(
    Pt.BY_KEY.winrate,
    { battles: 12, wins: 12 },
    { battles: 2, wins: 2 },
  );
  assert.strictEqual(full.v, 0);
  const edge = Pt.columnDelta(
    Pt.BY_KEY.survival,
    { battles: 100001, survived: 99999 },
    { battles: 100000, survived: 99999, stats: { survived: 99999 } },
  );
  assert.ok(edge.v < 100 && edge.v > 99);
  // Прирост опыта сверх капа на бой отклоняется, обычный проходит.
  assert.strictEqual(
    Pt.columnDelta(
      Pt.BY_KEY.xp,
      { battles: 50, xp: 500000 },
      { battles: 2, xp: 500000, stats: {} },
    ),
    null,
  );
  const ok = Pt.columnDelta(
    Pt.BY_KEY.damage,
    { battles: 50, damage: 100000 },
    { battles: 2, damage: 5000 },
  );
  assert.strictEqual(ok.v, 5000);
});

test('PK02/PK03/PK04/PK05 края процентов и конфликт эталона', () => {
  const A12 = require(path.join(SRC, 'section-a12.js'));
  const rows = A12.sessionTanksVsCareer(
    [{ tankId: 7, battles: 5, winrate: 0.001, avgDamage: 900 }],
    [{ tankId: 7, battles: 500, winrate: 100, avgDamage: 900 }],
  );
  assert.ok(rows[0].winrateDelta > -100 && rows[0].winrateDelta < -99);
  const P1 = require(path.join(SRC, 'renderer', 'p1-features.js'));
  assert.strictEqual(P1.percentileApprox(1000, 1000, 500, 100).percentile, 50);
  assert.ok(P1.percentileApprox(20000, 100, 100, 100).percentile <= 99);
  const G = require(path.join(SRC, 'renderer', 'game-features-core.js'));
  const same = G.percentileForTanks(
    { 49: { battles: 100, wins: 50, damage: 100000 } },
    {
      49: { expDmg: 1000, sigmaDmg: 500, expWr: 50, sigmaWr: 10 },
      '049': { expDmg: 1000, sigmaDmg: 500, expWr: 50, sigmaWr: 10 },
    },
  );
  assert.strictEqual(same.rows.length, 1); // одинаковые дубли — не конфликт
});

test('PL01/PL02 пустые фразы и звёздочки, честный совет цел', () => {
  const aq = require(path.join(SRC, 'advice-quality.js'));
  const ag = require(path.join(SRC, 'advice-guard230.js'));
  const facts = aq.adviceFacts({
    lastBattle: { win: false, damage: 1500 },
    session: { battles: 8, wins: 4, avgDamage: 1700 },
    career: { battles: 2000, winrate: 55, avgDamage: 1600 },
  });
  assert.strictEqual(
    ag.validateAdvice('Урон 1500. Данных для выводов недостаточно.', facts).ok,
    false,
  );
  assert.strictEqual(ag.validateAdvice('Урон 1500. No conclusions.', facts).ok, false);
  assert.strictEqual(ag.validateAdvice('✳Урон 1500✳ держите дистанцию.', facts).ok, false);
  assert.strictEqual(ag.validateAdvice('Урон 1500 при среднем 1600. Цель 1750.', facts).ok, true);
});

test('PL03/PL04 канонический arenaId и быстрый детект танка', () => {
  const ra = require(path.join(SRC, 'renderer', 'replay-analytics229-core.js'));
  const now = Date.now();
  const feed = ['42', '042', 42, ' +42 '].map((arenaId) => ({
    arenaId,
    ts: now,
    result: 'loss',
    damage: 1000,
  }));
  feed.push({ arenaId: '43', ts: now, result: 'win', damage: 2000 });
  assert.strictEqual(ra.cleanFeed(feed).length, 2);
  const a13 = require(path.join(SRC, 'section-a13.js'));
  assert.strictEqual(a13.parseTankName('Победа на ИС-7, урон 3000', ['ИС-7', 'E 75']), 'ИС-7');
  assert.strictEqual(a13.parseTankName('Победа, урон 3000', ['ИС-7', 'E 75']), null);
});

test('PM01/PM02/PM05 знак из кэша, формы записи, строгая форма', () => {
  const W = require(path.join(SRC, 'wg-accuracy.js'));
  assert.strictEqual(W.masteryVerdict({ statsMark: 0, achMark: 3, achKnown: false }).mark, 3);
  assert.strictEqual(
    W.masteryVerdict({ statsMark: 0, achMark: 0, achKnown: false }).state,
    'unknown',
  );
  const MC2 = require(path.join(SRC, 'main-core2-230.js'));
  assert.strictEqual(MC2.masteryFromTankRecord({ series: { markOfMasteryI: 2 } }), 3);
  assert.strictEqual(MC2.masteryFromTankRecord(null), null); // Ф31: нет записи — не 0
  assert.strictEqual(MC2.strictMasteryMark(' 3 '), 3);
  assert.strictEqual(MC2.strictMasteryMark(5), null);
  assert.strictEqual(MC2.strictMasteryMark(2.5), null);
});

test('PM03/PM04 main: single-flight, известность по паре, повтор пустого топа', () => {
  const main = read(path.join(SRC, 'main.js'));
  assert.ok(main.includes('tankMasteryInFlight'));
  assert.ok(main.includes('tankMasteryKnownPairs'));
  assert.ok(main.includes('masteryKnownFor(account,')); // Ф31: пара
  assert.ok(main.includes('haveBattles'));
  assert.ok(!main.includes('if (!top.length) return [];'));
  assert.ok(!main.includes('Number(x.mark_of_mastery)'));
});
