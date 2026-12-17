// Blitz Stats — тесты пакета П1 (раздел А 2.2.8): №2/3/6/8/11/12/13/14/17.
// Свежие данные с дефолтами первой фазой; сеть и ключи не нужны.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const SectionA = requireHere('../section-a.js');
const OcrScout = requireHere('../ocr-scout.js');
const Quests = requireHere('../quests.js');
const TankCompare = requireHere('../tank-compare.js');

test('№6 прогноз: сжатие к карьере, интервал, минимум боёв', () => {
  const rows = [
    { tankId: 1, name: 'ИС-7', battles: 1000, wins: 650, avgDamage: 2200 },
    { tankId: 2, name: 'Везунчик', battles: 25, wins: 20, avgDamage: 1500 },
    { tankId: 3, name: 'Мало боёв', battles: 10, wins: 9, avgDamage: 3000 },
  ];
  const f = SectionA.forecastTopTanks(rows, { careerWinrate: 60, horizon: 10 });
  assert.equal(f.rows.length, 2); // <20 боёв не прогнозируем
  const lucky = f.rows.find((r) => r.tankId === 2);
  assert.equal(lucky.winrate, 80);
  assert.ok(lucky.forecastWinrate < 80 && lucky.forecastWinrate > 60, 'сжат к карьере');
  assert.ok(lucky.ciLow < 80 && lucky.ciHigh > 80);
  assert.ok(lucky.expectedWinsLow <= lucky.expectedWins);
  assert.ok(lucky.expectedWinsHigh >= lucky.expectedWins);
  assert.equal(lucky.confidence, 'низкая');
  assert.match(f.note, /Приблизительный/);
});

test('№6 прогноз: свежая форма из снимков весит половину', () => {
  const snaps = {
    '2026-11-20': { 1: { b: 500, w: 250, d: 0 } },
    '2026-12-10': { 1: { b: 550, w: 290, d: 0 } },
  };
  const rows = [{ tankId: 1, name: 'Танк', battles: 550, wins: 290, avgDamage: 1800 }];
  const withRecent = SectionA.forecastTopTanks(rows, {
    careerWinrate: 50,
    tankSnapshots: snaps,
    todayStr: '2026-12-12',
  });
  const without = SectionA.forecastTopTanks(rows, { careerWinrate: 50 });
  assert.equal(withRecent.rows[0].recentBattles, 50);
  assert.equal(withRecent.rows[0].recentWinrate, 80);
  assert.ok(withRecent.rows[0].forecastWinrate > without.rows[0].forecastWinrate);
});

test('№6 прогноз: пустые/битые данные не выдумывают цифры', () => {
  assert.deepEqual(SectionA.forecastTopTanks([], {}).rows, []);
  assert.deepEqual(SectionA.forecastTopTanks(null, null).rows, []);
  const f = SectionA.forecastTopTanks([{ tankId: 1, name: 'X', battles: 100, wins: 150 }], {});
  assert.deepEqual(f.rows, []); // победы>боёв — невозможные данные, строка честно отброшена, не кламп в 100%
});

test('№11 лига и расстояние до следующей', () => {
  assert.equal(SectionA.leagueOf(null), null);
  assert.equal(SectionA.leagueOf(1500).ru, 'Бронза');
  const gold = SectionA.leagueOf(3900);
  assert.equal(gold.ru, 'Золото');
  assert.equal(gold.next.ru, 'Платина');
  assert.equal(gold.next.need, 100);
  assert.equal(SectionA.leagueOf(6000).next, null);
});

test('№11 архив сезонов: открытие, пик, закрытие в межсезонье', () => {
  const career = { ratedMmRating: 3200, ratedBattles: 100, ratedWins: 55, ratedBattlesSeason: 20 };
  let r = SectionA.updateSeasonArchive([], career, 42, '2026-12-01T00:00:00Z');
  assert.equal(r.changed, true);
  assert.equal(r.archive.length, 1);
  r = SectionA.updateSeasonArchive(
    r.archive,
    { ratedMmRating: 3500, ratedBattles: 130, ratedWins: 72, ratedBattlesSeason: 50 },
    42,
    '2026-12-10T00:00:00Z',
  );
  assert.equal(r.archive[0].peakMm, 3500);
  r = SectionA.updateSeasonArchive(
    r.archive,
    { ratedMmRating: 3400, ratedBattles: 140, ratedWins: 77, ratedBattlesSeason: 60 },
    42,
    '2026-12-11T00:00:00Z',
  );
  assert.equal(r.archive[0].peakMm, 3500); // пик не падает
  r = SectionA.updateSeasonArchive(
    r.archive,
    { ratedMmRating: null, ratedBattles: 140, ratedWins: 77 },
    42,
    '2026-12-16T00:00:00Z', // Ф31
  );
  assert.ok(r.archive[0].endedAt);
  const view = SectionA.seasonView({ ratedMmRating: null, ratedBattles: 140 }, r.archive, 42);
  assert.equal(view.mmRating, null);
  assert.equal(view.archive[0].battles, 40);
  assert.equal(view.archive[0].winrate, null);
  assert.match(view.note, /не публикует/);
  // Чужой аккаунт не видит архив и не закрывает чужой сезон.
  const other = SectionA.updateSeasonArchive(r.archive, career, 7, '2026-12-16T00:00:00Z'); // Ф31
  assert.equal(other.archive.length, 2);
});

test('№13 спарклайн: точки только честных дней, разрыв не дорисован', () => {
  const snaps = [
    { date: '2026-12-05', regularBattles: 100, wins: 60, damageDealt: 0 },
    { date: '2026-12-06', regularBattles: 110, wins: 66, damageDealt: 0 },
    { date: '2026-12-08', regularBattles: 130, wins: 78, damageDealt: 0 },
    { date: '2026-12-09', regularBattles: 140, wins: 84, damageDealt: 0 },
  ];
  const sp = SectionA.trendSparkline(snaps, { todayStr: '2026-12-09' });
  assert.equal(sp.points.length, 7);
  const byDate = Object.fromEntries(sp.points.map((p) => [p.date, p]));
  assert.equal(byDate['2026-12-06'].winrate, 60);
  assert.equal(byDate['2026-12-08'].winrate, null); // дельта через пропуск
  assert.equal(byDate['2026-12-09'].winrate, 60);
  assert.ok(sp.segments.length > 0); // Ф31: сегменты разрыва
  assert.equal(SectionA.trendSparkline([], { todayStr: '2026-12-09' }).polyline, '');
});

test('№3 парсер экрана результатов: уверенно и с воздержанием', () => {
  const ok = SectionA.parseBattleResultText(
    'Победа\nУрон: 3 450\nФраги: 3\nОпыт: 1 120\nКредиты: 45 000',
  );
  assert.equal(ok.win, true);
  assert.equal(ok.damage, 3450);
  assert.equal(ok.frags, 3);
  assert.equal(ok.xp, 1120);
  assert.equal(ok.credits, 45000);
  assert.equal(ok.confidence, 'high');
  assert.equal(ok.preliminary, true);
  const ambiguous = SectionA.parseBattleResultText('Победа Поражение Урон: 100 Урон: 200');
  assert.equal(ambiguous.win, null);
  assert.equal(ambiguous.damage, null);
  assert.equal(SectionA.parseBattleResultText('').confidence, 'low');
});

test('№8 порядок ростера: 7 своих, потом 7 чужих', () => {
  const names = OcrScout.orderRosterNames(
    ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7'],
    ['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7'],
  );
  assert.deepEqual(names.slice(0, 7), ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7']);
  const resolved = OcrScout.resolveNicknames(names, (n) => ({
    account_id: n,
    nickname: n,
  }));
  assert.equal(resolved[0].team, 'ally');
  assert.equal(resolved[6].team, 'ally');
  assert.equal(resolved[7].team, 'enemy');
  assert.equal(OcrScout.orderRosterNames(['a'], []).length, 14);
});

test('№8 парсинг строк состава и параметры OCR', () => {
  const lines = OcrScout.parseRosterLines('[CLAN] Player_One\nмусор!!\nSecond-2\n\nThird3');
  assert.deepEqual(lines, ['Player_One', 'Second-2', 'Third3']);
  assert.equal(OcrScout.OCR_PARAMS.tessedit_pageseg_mode, '7');
  assert.ok(
    OcrScout.OCR_PARAMS.tessedit_char_whitelist.includes('Z') &&
      OcrScout.OCR_PARAMS.tessedit_char_whitelist.includes('9'),
  );
});

test('№12 новые квесты считаются из карьеры и сессии', () => {
  const data = {
    career: {
      totalBattles: 39071,
      wins: 18095,
      all: { totalBattles: 39071, wins: 18095 },
      regularBattles: 29209,
    }, // Ф31
    topTanks: [{ tankId: 1, battles: 1200 }],
    sessionBattles: Array.from({ length: 50 }, () => ({ win: true })),
  };
  const q = Object.fromEntries(Quests.evaluateQuests(data, {}).map((x) => [x.id, x]));
  assert.equal(q['tank-1000'].done, true);
  assert.equal(q['wins-10000'].done, true);
  assert.equal(q['session-50'].done, true);
  assert.equal(q['battles-50000'].done, false);
  assert.equal(q['battles-50000'].progress, 39071);
  const broken = Object.fromEntries(
    Quests.evaluateQuests({ career: { totalBattles: 10, wins: 99999 } }, {}).map((x) => [x.id, x]),
  );
  assert.equal(broken['wins-10000'].progress, null); // Ф31: противоречие — неизвестно
});

test('№14 сравнение: опыт за бой, винрейт невозможный — null не clamp', () => {
  const r = TankCompare.compareTanks(1, 2, {
    specs: { tanks: {} },
    statsA: { battles: 100, wins: 150, damage_dealt: 200000, survived_battles: 120, xp: 80000 },
    statsB: { battles: 50, wins: 25, damage_dealt: 75000, survived_battles: 20, xp: 30000 },
    names: { 1: 'A', 2: 'B' },
  });
  const byKey = Object.fromEntries(r.rows.map((x) => [x.key, x]));
  assert.equal(byKey.myWinrate.a, null);
  assert.equal(byKey.mySurvival.a, null);
  assert.equal(byKey.myAvgXp.a, 800);
  assert.equal(byKey.myAvgXp.b, 600);
  assert.equal(byKey.myAvgXp.better, 'a');
  const noXp = TankCompare.compareTanks(1, 2, {
    specs: { tanks: {} },
    statsA: { battles: 10, wins: 5, damage_dealt: 10000, survived_battles: 5 },
    statsB: null,
  });
  assert.equal(Object.fromEntries(noXp.rows.map((x) => [x.key, x])).myAvgXp.a, null);
});

test('№17 i18n: RU дефолт, фолбэк, словарь полный по ключам', () => {
  assert.equal(SectionA.normalizeLang(undefined), 'ru');
  assert.equal(SectionA.normalizeLang('de'), 'ru');
  assert.equal(SectionA.translate('en', 'tab.main'), 'Stats');
  assert.equal(SectionA.translate('uk', 'tab.session'), 'Сесія');
  assert.equal(SectionA.translate('en', 'no.such.key'), 'no.such.key');
  const ruKeys = Object.keys(SectionA.I18N.ru).sort();
  for (const lang of ['en', 'uk']) {
    assert.deepEqual(Object.keys(SectionA.I18N[lang]).sort(), ruKeys);
  }
  assert.equal(SectionA.i18nView('xx').lang, 'ru');
});
