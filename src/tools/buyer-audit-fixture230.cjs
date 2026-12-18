// buyer-audit-fixture230.cjs — С12/ПКЛ1 (2.3.0): синтетический
// профиль buyer-audit для экранов статистики. Свежий профиль без
// аккаунта показывает только welcome, поэтому вкладки/темы/клановый
// дашборд снимаются вторым запуском с этим store. Ключа Wargaming
// здесь нет (apiKey пуст), сети аудит не требует, настройки — только
// идентичность, дефолтные тема/схема/язык и пройденные
// onboarding/tour (фаза 49, Buyer #38: без флагов профиль оставался
// на welcome/onboarding, главные экраны и шестерёнка не находились;
// полный экран renderer даёт при account+career, плашки онбординга/
// тура гасят onboardingDone/tourDone): переключатели НЕ
// предвключаются (урок 2.2.6), остальные дефолты подставляет main.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const FIXTURE_NICKNAME = 'BuyerAudit';

function fixtureStore(nowIso) {
  const now = typeof nowIso === 'string' && nowIso ? nowIso : new Date().toISOString();
  // Фаза 53: форма строки — как производитель fetchClanStatsOnce
  // (account_id/region/nickname/battles/wins/damage/winrate/
  // avgDamage/survival/accuracy), тотал урона сходится со средним:
  // avgDamage без damage валидатор честно резал как
  // derived-without-base (6 из 43 нарушений buyer #42).
  const careers = [
    {
      account_id: 900000001,
      region: 'eu',
      nickname: FIXTURE_NICKNAME,
      battles: 6000,
      wins: 3600,
      damage: 10800000,
      winrate: 60,
      avgDamage: 1800,
      survival: 45,
      accuracy: 80,
    },
    {
      account_id: 900000002,
      region: 'eu',
      nickname: 'AuditMate',
      battles: 2000,
      wins: 1040,
      damage: 2200000,
      winrate: 52,
      avgDamage: 1100,
      survival: 40,
      accuracy: 75,
    },
    {
      account_id: 900000003,
      region: 'eu',
      nickname: 'AuditNew',
      battles: 100,
      wins: 40,
      damage: 50000,
      winrate: 40,
      avgDamage: 500,
      survival: 30,
      accuracy: 60,
    },
  ];
  return {
    schemaVersion: 1,
    settings: {
      apiKey: '',
      nickname: FIXTURE_NICKNAME,
      region: 'eu',
      uiTheme: 'premium',
      colorScheme: 'dark',
      language: 'ru',
      onboardingDone: true,
      tourDone: true,
    },
    account: { account_id: 900000001, nickname: FIXTURE_NICKNAME, region: 'eu' },
    // Фаза 53: форма карьеры — как производитель buildCareer
    // (main-core2-230.js): производные avgXp/hitRate/avgSpotted/
    // survival с тоталами xp/hits/shots/spotted/survived, иначе
    // валидатор честно режет их как derived-without-base, а
    // nickname/sourceLabel/сезонные поля — легитимные поля
    // производителя (валидатор починен классом, фаза 53).
    career: {
      clanId: 900000100,
      clanIdKnown: true,
      nickname: FIXTURE_NICKNAME,
      accountId: 900000001,
      region: 'eu',
      totalBattles: 6000,
      regularBattles: 6000,
      ratedBattles: 0,
      ratedWins: 0,
      ratedLosses: 0,
      ratedDamageDealt: 0,
      tournamentBattles: 0,
      ratedWinrate: null,
      ratedAvgDamage: null,
      ratedMmRating: null,
      ratedBattlesSeason: 0,
      ratedWinsSeason: 0,
      ratedCalibrationLeft: null,
      ratedCurrentSeason: null,
      ratedIsRecalibration: null,
      ratedMmScale: 'display',
      ratedLeague: null,
      ratingView: {
        mmRating: null,
        league: null,
        leagueComputed: false,
        leagueLabel: null,
        calibrating: false,
        contradiction: null,
        currentSeason: null,
        calibrationBattlesLeft: null,
        isRecalibration: null,
        position: null,
        positionLabel: 'позиция в рейтинге API не публикует',
      },
      clanStats: {
        battles: 6000,
        wins: 3600,
        winrate: 60,
        avgDamage: 1800,
        contradiction: null,
      },
      wins: 3600,
      losses: 2400,
      winrate: 60,
      avgDamage: 1800,
      avgXp: 700,
      battleTime: 1800000,
      avgBattleTime: 300,
      hitRate: 80,
      hits: 48000,
      shots: 60000,
      spotted: 6000,
      droppedCapture: 600,
      survival: 45,
      survived: 2700,
      avgSpotted: 1,
      damageDealt: 10800000,
      damageReceived: 9000000,
      damageRatio: 1.2,
      destructionRatio: 2,
      frags: 6600,
      deaths: 3300,
      xp: 4200000,
      fragsPerBattle: 1.1,
      recordDamage: null,
      recordFrags: null,
      recordXp: null,
      apiMaxFrags: null,
      apiMaxXp: null,
      wins365: null,
      battles365: null,
      winrate365: null,
      createdAt: 1700000000,
      sourceLabel: 'Синтетический профиль buyer-audit',
      updatedAt: now,
      lastBattleTime: now,
    },
    topTanks: [],
    session: {
      startedAt: now,
      baseBattles: 6000,
      baseDamage: 10800000,
      baseWins: 3600,
      battles: 0,
      damage: 0,
      wins: 0,
    },
    sessionBattles: [],
    clanStats: {
      clanId: 900000100,
      tag: 'AUDIT',
      name: 'Buyer Audit',
      members: careers.map((c) => ({ account_id: c.account_id, nickname: c.nickname, role: '' })),
      careers,
      averages: { winrate: 50.67, avgDamage: 1133 },
      updatedAt: now,
    },
    watchlist: [],
    lastFetchAt: now,
  };
}

// Пишет store.json в пустой каталог профиля; возвращает путь.
// Отказ, если каталог не пуст: фикстура не затирает чужой профиль.
function writeFixtureProfile(dir, nowIso) {
  const entries = fs.readdirSync(dir);
  if (entries.length) throw new Error('фикстурный профиль не пуст: ' + dir);
  const file = path.join(dir, 'store.json');
  fs.writeFileSync(file, JSON.stringify(fixtureStore(nowIso), null, 2));
  return file;
}

module.exports = { FIXTURE_NICKNAME, fixtureStore, writeFixtureProfile };
