// session-ai-grounding230.test.cjs — факты владельца ПК 13 Dec 2026
// 15:33 CET: Charlemagne 2 боя, 0%, суммарный урон 5157, средний
// 2579 (2244+2913), карьера официальная ~39071, не 287; поражения
// не победы; динамика периодов при короткой истории — не факт.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const G = require('../ai-grounding230.js');
const A12 = require('../section-a12.js');
const SRC = path.join(__dirname, '..');

const PROMPT =
  'ФАКТ: карьера_всего_боёв=39071; карьера_обычных_боёв=29209; карьера_побед=18095; ' +
  'сессия_боёв=2; сессия_побед=0; сессия_поражений=2; сессия_урон_сумма=5157; ' +
  'сессия_средний_урон=2579; сессия_винрейт=0; последний_бой=поражение; последний_бой_урон=2913. ' +
  'Карьера официальная: всего боёв 39071 (обычных 29209). ' +
  'Сессия: боёв 2, побед 0, поражений 2, винрейт 0%, суммарный урон 5157, средний урон 2579. ' +
  'Танки сессии: Charlemagne: 2 боёв, побед 0, винрейт 0.0%, суммарный урон 5157, средний урон 2579. ' +
  'Динамика: история копится, периоды 7/30/90 ещё не накоплены. ' +
  'Последние бои: поражение, урон 2244, танк Charlemagne; поражение, урон 2913, танк Charlemagne.';

test('известные значения: 2 боя 0% 5157 ср2579 сходятся', () => {
  assert.equal(2244 + 2913, 5157);
  assert.equal(Math.round(5157 / 2), 2579);
  const f = G.promptFacts(PROMPT);
  assert.equal(f.careerTotal, 39071);
  assert.equal(f.careerRegular, 29209);
  assert.equal(f.sessionBattles, 2);
  assert.equal(f.sessionWins, 0);
  assert.equal(f.sessionLosses, 2);
  assert.equal(f.sessionDamage, 5157);
  assert.equal(f.sessionAvgDamage, 2579);
  assert.equal(f.lastWin, false);
  assert.deepEqual(f.lastOutcomes, [false, false]);
});

test('ИИ: карьера 287 отклоняется, официальная проходит', () => {
  const bad = G.validateGroundedAiText(
    'Карьера игрока: 287 боёв, винрейт средний. Сессия: 2 боя, средний урон 2579, суммарный урон 5157. ' +
      'Держи средний урон сессии не ниже 2579 в следующих боях на Charlemagne.',
    PROMPT,
  );
  assert.equal(bad.ok, false, JSON.stringify(bad.reasons));
  const good = G.validateGroundedAiText(
    'Карьера: 39071 боёв всего, обычных 29209. Сессия: 2 боя, побед 0, поражений 2, винрейт 0%, ' +
      'суммарный урон 5157, средний урон сессии 2579 при карьерном 1841. ' +
      'Держи средний урон сессии 2579, история периодов пока копится.', // Ф31: без цели без факта
    PROMPT,
  );
  assert.equal(good.ok, true, JSON.stringify(good.reasons));
});

test('ИИ: поражения Charlemagne не победы на 5641', () => {
  const bad = G.validateGroundedAiText(
    'Последние бои на Charlemagne принесли победы, суммарный урон 5641 за сессию из 2 боёв. ' +
      'Средний урон сессии 2579, карьера 39071 боёв. Продолжай так же в следующих боях.',
    PROMPT,
  );
  assert.equal(bad.ok, false, JSON.stringify(bad.reasons));
  const bad2 = G.validateGroundedAiText(
    'Сессия: 2 боя, одержал 2 победы на Charlemagne, средний урон 2579. Карьера 39071 боёв.',
    PROMPT,
  );
  assert.equal(bad2.ok, false, JSON.stringify(bad2.reasons));
});

test('ИИ: одинаковая динамика 7/30/90 и динамика без истории отклоняются', () => {
  const bad = G.validateGroundedAiText(
    'Динамика: за 7 дней винрейт +16.19%, за 30 дней +16.19%, за 90 дней +16.19%. ' +
      'Сессия 2 боя, средний урон 2579, карьера 39071 боёв.',
    PROMPT,
  );
  assert.equal(bad.ok, false, JSON.stringify(bad.reasons));
  const generic = G.validateGroundedAiText(
    'Играй аккуратнее и старайся лучше. Всё получится, не сдавайся. Сессия 2 боя.',
    PROMPT,
  );
  assert.equal(generic.ok, false, JSON.stringify(generic.reasons));
  const stars = G.validateGroundedAiText('**Сессия:** 2 боя, средний урон 2579.', PROMPT);
  assert.equal(stars.ok, false);
});

test('KPR1-AI: фразировки выдуманных фактов отклоняются, честные проходят', () => {
  const Pm = require('../pm228.js');
  const prompt =
    'ФАКТ: карьера_всего_боёв=39071; карьера_побед=18095; сессия_боёв=10; сессия_побед=6; ' +
    'сессия_поражений=4; сессия_винрейт=60; сессия_средний_урон=1841. ' +
    'Сессия: боёв 10, побед 6, винрейт 60%, средний урон 1841.';
  const pad =
    ' Держи позицию за укрытием, следи за обстановкой и не выезжай под фокус нескольких стволов.';
  const bad = [
    'Ты выиграл 9 из 10 боёв сессии, средний урон сессии 1841.',
    'Доля побед сессии 40%, средний урон сессии 1841.',
    'Винрейт за сессию составил 40%, средний урон сессии 1841.',
    'Всего боёв в карьере 10, сессия из 10 боёв со средним уроном сессии 1841.',
    'Побед в сессии девять при 10 боях и среднем уроне сессии 1841.',
    'Сессия прошла на 40% побед, средний урон сессии 1841.',
  ];
  for (const t of bad) {
    assert.equal(Pm.validateAiLongText(t + pad, prompt).ok, false, t);
  }
  // Анти-вакуум: те же фразировки с честными цифрами не отклоняются.
  const honest = [
    'Ты выиграл 6 из 10 боёв сессии, средний урон сессии 1841.',
    'Доля побед сессии 60%, средний урон сессии 1841.',
    'Винрейт за сессию составил 60%, средний урон сессии 1841.',
    'Всего боёв в карьере 39071, сессия из 10 боёв со средним уроном сессии 1841.',
    'Побед в сессии шесть при 10 боях и среднем уроне сессии 1841.',
    'Сессия прошла на 60% побед, средний урон сессии 1841.',
    'Доля поражений сессии 40%, средний урон сессии 1841.',
    'Ты проиграл 4 из 10 боёв сессии, средний урон сессии 1841.',
  ];
  for (const t of honest) {
    const r = Pm.validateAiLongText(t + pad, prompt);
    assert.equal(r.ok, true, t + ' | ' + r.reasons.join(';'));
  }
});

test('прогноз: ожидаемый урон 0 — нет данных, не 0', () => {
  const fc = A12.forecastBattle({ tankId: 49, name: 'Type 59', battles: 100, avgDamage: 0 }, []);
  assert.equal(fc.available, false);
  assert.equal(fc.expectedDamage, null);
  const ok = A12.forecastBattle({ tankId: 49, name: 'Type 59', battles: 100, avgDamage: 1500 }, []);
  assert.equal(ok.available, true);
  assert.equal(ok.expectedDamage, 1500);
});

test('история по дням: 2 боя из журнала, агрегат не теряется', () => {
  // Фаза 53: фиксированный полдень одного игрового дня (сброс 05:00) —
  // относительные now-1ч/now-30мин пересекали сброс и тест падал час в сутки.
  const noon = new Date(2026, 11, 10, 12, 0, 0).getTime();
  const hist = A12.historyByDays([
    {
      at: new Date(noon).toISOString(),
      battles: 1,
      wins: 0,
      damage: 2244,
      tank: 'Charlemagne',
    },
    {
      at: new Date(noon + 1800e3).toISOString(),
      battles: 1,
      wins: 0,
      damage: 2913,
      tank: 'Charlemagne',
    },
  ]);
  assert.equal(hist.length, 1);
  assert.equal(hist[0].battles, 2);
  assert.equal(hist[0].wins, 0);
  assert.equal(hist[0].winrate, 0);
  assert.equal(hist[0].avgDamage, 2579);
  const agg = A12.historyByDays([
    { at: new Date(noon).toISOString(), battles: 2, wins: 0, damage: 5157 },
  ]);
  assert.equal(agg[0].battles, 2);
  assert.equal(agg[0].avgDamage, 2579);
});

test('разбор боя без реплея: урон из API, ассист/блок честно null', () => {
  const c = A12.battleCounters({
    replayFeed: [],
    sessionStartedAt: Date.now() - 86400e3,
    apiSession: { battles: 2, wins: 0, damage: 5157 },
    apiLastBattle: { battles: 1, win: false, damage: 2913 },
  });
  assert.equal(c.last.damage, 2913);
  assert.equal(c.last.assisted, null);
  assert.equal(c.last.blocked, null);
  assert.equal(c.session.damage, 5157);
  assert.match(c.note, /ассист и блок API не публикует/);
});

test('клан-тег: API-источник важнее реплея, без источника — честная note', () => {
  assert.deepEqual(A12.clanTagView({ apiClanTag: 'ABC', replayClanTag: 'XYZ' }), {
    tag: 'ABC',
    source: 'API',
  });
  const none = A12.clanTagView({});
  assert.equal(none.tag, null);
  assert.match(none.note, /не найден/);
});

test('проводка: main не вырос, grounding в build.files, пустых catch нет', () => {
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  assert.ok(main.split('\n').length - 1 <= capFor('main.js'), 'main.js вырос');
  assert.match(main, /ai-grounding230\.js/);
  // Grounding внутри pm228.validateAiLongText: вызывающий в main не
  // может забыть второй шаг, цепочка получает одну проверку.
  const pm = fs.readFileSync(path.join(SRC, 'pm228-ai230.js'), 'utf8');
  assert.match(pm, /validateGroundedAiText/); // фаза32: grounding в pm228-ai230, pm228 реэкспортирует
  assert.match(main, /Pm228\.validateAiLongText\(text, prompt, uiLang\(\)\)/); // DH2114-M1
  assert.match(main, /история копится, периоды 7\/30\/90 ещё не накоплены/);
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  const files = JSON.stringify(pkg.build?.files);
  assert.match(files, /ai-grounding230\.js/);
  for (const rel of ['ai-grounding230.js', 'section-a12.js', 'section-a12-core.js']) {
    const src = fs.readFileSync(path.join(SRC, rel), 'utf8');
    assert.ok(src.split('\n').length - 1 <= capFor(rel, 600), rel + ' >600 строк');
    assert.doesNotMatch(src, /catch\s*\{\s*\}/, rel + ' пустой catch');
  }
  const html = fs.readFileSync(path.join(SRC, 'renderer/index.html'), 'utf8');
  assert.match(html, /!pp\.shortHistory && pp\.battles>=20/);
  assert.match(html, /sBest\.battles>=3 && sBest\.winrate>0/);
  assert.match(html, /молча локальным онлайн не подменяем/);
});
