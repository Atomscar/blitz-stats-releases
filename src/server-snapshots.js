// server-snapshots.js — серверные снимки статистики Blitz Stats (веб 2.1.10.18 / .exe 2.2.3)
//
// Зачем: Wargaming API отдаёт только статистику за всё время, поэтому
// периоды 7/30/90 дней считаются по снимкам (карьера сегодня минус снимок
// N дней назад). Раньше снимки жили только локально — в браузере или на
// ПК: не заходил на сайт, данных за период нет, везде «—». Теперь раз в
// сутки GitHub Actions опрашивает API и пишет снимок в публичный канал
// (Atomscar/blitz-stats-releases, папка snapshots/ — только публичная
// статистика, без ключей). Сайт и приложение подтягивают серверные снимки
// и смешивают со своими локальными (локальный свежее — он главнее за ту
// же дату). Нет серверных снимков (404/нет сети) — честно считаются
// только локальные, цифры не выдумываются.
//
// Формат серверного файла snapshots/<account_id>.json:
//   { "format": 1, "account_id": 596244581, "region": "eu",
//     "nickname": "KoJlu6pu_B_qpoKyce_", "updated_at": "2026-12-10T03:00:00Z",
//     "snapshots": { "2026-12-10": { "battles": 29216, "wins": 18097,
//       "damage": 53700000, "winrate": 61.94, "avgDamage": 1840,
//       "survived": 13158, "hits": 0, "shots": 0, "xp": 0, "frags": 0,
//       "accountId": 596244581 } },
//     "career": { "totalBattles": 39071, "regularBattles": 29209,
//       "ratedBattles": 6893, "tournamentBattles": 2969, ... } }
// Раздел career (2.2.7, баг K) — полные итоги: WG API турниры не
// публикует, поэтому без него totalBattles в приложении был бы 36 102
// вместо 39 071. normalizeServerFile сохраняет его как norm.career.
// Ключ Wargaming (application_id) здесь НИГДЕ не используется и не
// хранится — он живёт только в секретах GitHub Actions, а файл снимков
// публичный и безопасный.
//
// Чистые функции без DOM и сети: один и тот же файл используется в вебе
// (глобальный ServerSnapshots), в приложении (require) и в скрипте
// GitHub Actions (require). Копии в трёх местах должны быть одинаковыми:
//   blitz-stats-web/server-snapshots.js
//   blitz-stats-exe-v2/src-build/server-snapshots.js
//   (в репозитории канала) tools/server-snapshots.js
(function (global) {
  'use strict';

  var BASE_URL = 'https://raw.githubusercontent.com/Atomscar/blitz-stats-releases/main/snapshots/';
  var KEEP_DAYS = 400; // история снимков: 365 дней + запас (п.188; единое значение во всех трёх копиях, пакет 6)
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function num(x) { var n = Number(x); return (typeof n === 'number' && isFinite(n)) ? n : null; }
  function nonNeg(x) { var n = num(x); return (n == null || n < 0) ? null : n; }

  function urlFor(accountId) {
    return BASE_URL + encodeURIComponent(String(accountId)) + '.json';
  }

  // Приводит один снимок к каноническому виду; мусор — null.
  // battles/wins/damage обязательны (без них дельты не посчитать);
  // сырые счётчики (survived/hits/shots/xp/frags) — null, если их нет
  // (старые снимки), дельты по ним честно дают «—».
  function cleanEntry(e, accountId) {
    if (!isObj(e)) return null;
    var battles = nonNeg(e.battles);
    var wins = nonNeg(e.wins);
    var damage = nonNeg(e.damage);
    if (battles == null || wins == null || damage == null) return null;
    if (wins > battles) return null;
    var winrate = nonNeg(e.winrate);
    if (winrate != null && winrate > 100) return null;
    var avgDamage = nonNeg(e.avgDamage);
    return {
      battles: battles,
      wins: wins,
      damage: damage,
      winrate: winrate,
      avgDamage: avgDamage,
      survived: nonNeg(e.survived),
      hits: nonNeg(e.hits),
      shots: nonNeg(e.shots),
      xp: nonNeg(e.xp),
      frags: nonNeg(e.frags),
      accountId: (accountId != null ? accountId : (e.accountId != null ? e.accountId : null))
    };
  }

  // Проверяет раздел career серверного файла (2.2.7, баг K): полные
  // итоги аккаунта — обычные + рейтинг + турниры. WG API турниры не
  // публикует, поэтому totalBattles из API всегда меньше настоящего;
  // серверный снимок — единственный источник tournamentBattles.
  // Мусор (отрицательные, wins > regular) — null целиком.
  function cleanCareer(c, accountId) {
    if (!isObj(c)) return null;
    var regular = nonNeg(c.regularBattles);
    if (regular == null) return null;
    var wins = nonNeg(c.wins);
    if (wins != null && wins > regular) return null;
    return {
      accountId: accountId != null ? accountId : c.accountId != null ? c.accountId : null,
      date: (typeof c.date === 'string' && DATE_RE.test(c.date)) ? c.date : null,
      totalBattles: nonNeg(c.totalBattles),
      regularBattles: regular,
      wins: wins,
      losses: nonNeg(c.losses),
      winrate: nonNeg(c.winrate),
      avgDamage: nonNeg(c.avgDamage),
      damageDealt: nonNeg(c.damageDealt),
      damageReceived: nonNeg(c.damageReceived),
      damageRatio: nonNeg(c.damageRatio),
      survival: nonNeg(c.survival),
      survived: nonNeg(c.survived),
      hitRate: nonNeg(c.hitRate),
      hits: nonNeg(c.hits),
      shots: nonNeg(c.shots),
      avgXp: nonNeg(c.avgXp),
      xp: nonNeg(c.xp),
      avgSpotted: nonNeg(c.avgSpotted),
      spotted: nonNeg(c.spotted),
      frags: nonNeg(c.frags),
      fragsPerBattle: nonNeg(c.fragsPerBattle),
      deaths: nonNeg(c.deaths),
      destructionRatio: nonNeg(c.destructionRatio),
      ratedBattles: nonNeg(c.ratedBattles),
      ratedWins: nonNeg(c.ratedWins),
      ratedWinrate: nonNeg(c.ratedWinrate),
      ratedAvgDamage: nonNeg(c.ratedAvgDamage),
      ratedDamageDealt: nonNeg(c.ratedDamageDealt),
      tournamentBattles: nonNeg(c.tournamentBattles),
      recordDamage: nonNeg(c.recordDamage),
      recordFrags: nonNeg(c.recordFrags),
      recordXp: nonNeg(c.recordXp)
    };
  }

  // Проверяет файл серверных снимков целиком; мусор — null.
  function normalizeServerFile(data) {
    if (!isObj(data) || !isObj(data.snapshots)) return null;
    var accountId = data.account_id != null ? data.account_id : data.accountId;
    if (accountId == null || (typeof accountId !== 'number' && typeof accountId !== 'string')) return null;
    var out = {};
    var dates = Object.keys(data.snapshots).sort();
    for (var i = 0; i < dates.length; i++) {
      var d = dates[i];
      if (!DATE_RE.test(d)) continue;
      var e = cleanEntry(data.snapshots[d], accountId);
      if (e) out[d] = e;
    }
    if (!Object.keys(out).length) return null;
    return {
      accountId: accountId,
      region: (typeof data.region === 'string' ? data.region : null),
      nickname: (typeof data.nickname === 'string' ? data.nickname : null),
      updatedAt: (typeof data.updated_at === 'string' ? data.updated_at : (typeof data.updatedAt === 'string' ? data.updatedAt : null)),
      snapshots: out,
      career: cleanCareer(data.career, accountId)
    };
  }

  // Слияние локальных и серверных снимков: серверные заполняют даты,
  // которых нет локально; локальный снимок за ту же дату свежее (внутри
  // дня) — он главнее. Входы не мутируются.
  function mergeSnapshots(localMap, serverMap) {
    var out = {};
    var s = isObj(serverMap) ? serverMap : {};
    var l = isObj(localMap) ? localMap : {};
    var d, e;
    for (d in s) {
      if (!DATE_RE.test(d)) continue;
      e = cleanEntry(s[d], s[d] && s[d].accountId);
      if (e) out[d] = e;
    }
    for (d in l) {
      if (!DATE_RE.test(d)) continue;
      e = cleanEntry(l[d], l[d] && l[d].accountId);
      if (e) out[d] = e;
    }
    return out;
  }

  // Снимок из ответа WG API (statistics.all). null — если данных нет.
  function buildEntry(all, accountId) {
    if (!isObj(all)) return null;
    var battles = nonNeg(all.battles);
    var wins = nonNeg(all.wins);
    var damage = nonNeg(all.damage_dealt);
    if (battles == null || wins == null || damage == null) return null;
    if (wins > battles) return null;
    return {
      battles: battles,
      wins: wins,
      damage: damage,
      winrate: battles ? +(100 * wins / battles).toFixed(2) : null,
      avgDamage: battles ? Math.round(damage / battles) : null,
      survived: nonNeg(all.survived_battles),
      hits: nonNeg(all.hits),
      shots: nonNeg(all.shots),
      xp: nonNeg(all.xp),
      frags: nonNeg(all.frags),
      accountId: (accountId != null ? accountId : null)
    };
  }

  // Оставляет снимки не старше keepDays дней от todayStr (UTC, YYYY-MM-DD).
  function pruneSnapshots(map, keepDays, todayStr) {
    var keep = (typeof keepDays === 'number' && keepDays > 0) ? keepDays : KEEP_DAYS;
    var today = (typeof todayStr === 'string' && DATE_RE.test(todayStr)) ? todayStr : new Date().toISOString().slice(0, 10);
    var cutoff = new Date(new Date(today + 'T00:00:00Z').getTime() - (keep - 1) * 864e5).toISOString().slice(0, 10);
    var out = {};
    var m = isObj(map) ? map : {};
    for (var d in m) { if (DATE_RE.test(d) && d >= cutoff) out[d] = m[d]; }
    return out;
  }

  // Форма приложения (.exe): снимок — элемент массива {date, ...}.
  function toExeEntry(date, webEntry) {
    var e = cleanEntry(webEntry, webEntry && webEntry.accountId);
    if (!e || !DATE_RE.test(date)) return null;
    return { date: date, regularBattles: e.battles, wins: e.wins, damageDealt: e.damage, winrate: e.winrate, avgDamage: e.avgDamage, accountId: e.accountId };
  }
  function fromExeEntry(exeEntry) {
    if (!isObj(exeEntry) || !DATE_RE.test(exeEntry.date)) return null;
    var e = cleanEntry({ battles: exeEntry.regularBattles, wins: exeEntry.wins, damage: exeEntry.damageDealt, winrate: exeEntry.winrate, avgDamage: exeEntry.avgDamage, accountId: exeEntry.accountId }, exeEntry.accountId);
    if (!e) return null;
    return { date: exeEntry.date, entry: e };
  }

  var ServerSnapshots = {
    BASE_URL: BASE_URL,
    KEEP_DAYS: KEEP_DAYS,
    urlFor: urlFor,
    cleanEntry: cleanEntry,
    cleanCareer: cleanCareer,
    normalizeServerFile: normalizeServerFile,
    mergeSnapshots: mergeSnapshots,
    buildEntry: buildEntry,
    pruneSnapshots: pruneSnapshots,
    toExeEntry: toExeEntry,
    fromExeEntry: fromExeEntry
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = ServerSnapshots;
  else global.ServerSnapshots = ServerSnapshots;
})(typeof globalThis !== 'undefined' ? globalThis : this);
