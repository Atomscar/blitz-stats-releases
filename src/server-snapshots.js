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
// ПСНАП230: единый strictNum — только конечное число типа number.
// null/''/true/false/[]/строка цифр НЕ превращаются в 0/0/1/0/0: это
// «нет данных» (null), обязательное поле без числа = запись отклонена,
// невозможное (дробные бои, wins>battles, проценты >100, total меньше
// суммы режимов) = мусор, а не кламп. winrate/avgDamage пересчитываются
// из сырых счётчиков, файлу не доверяем. Даты — календарные, чужой
// accountId не переклеивается на свой, далёкое будущее срезается.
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
  // strictNum: только конечное число. Number(x) запрещён: он выдумывает
  // 0 из null/''/[]/false и 1 из true.
  function strictNum(x) { return (typeof x === 'number' && isFinite(x)) ? x : null; }
  function nonNeg(x) { var n = strictNum(x); return (n == null || n < 0) ? null : n; }
  // Счётчик: целое >= 0 в safe-integer, иначе null (дробные бои — мусор).
  function count(x) {
    var n = strictNum(x);
    return (n == null || n < 0 || Math.floor(n) !== n || n > 9007199254740991) ? null : n;
  }
  function pct(x) { var n = strictNum(x); return (n == null || n < 0 || n > 100) ? null : n; }
  // accountId: положительное safe-целое числом или строкой цифр без
  // ведущих нулей; пустая строка/NaN/дробный — null.
  function accountIdOf(x) {
    if (typeof x === 'number') {
      return (x > 0 && Math.floor(x) === x && x <= 9007199254740991) ? x : null;
    }
    if (typeof x === 'string' && /^[1-9]\d{0,15}$/.test(x)) {
      var n = Number(x);
      return n <= 9007199254740991 ? n : null;
    }
    return null;
  }
  // Календарная дата: 2026-02-31 и 2026-13-01 не проходят.
  function isCalendarDate(s) {
    if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
    var y = Number(s.slice(0, 4));
    var mo = Number(s.slice(5, 7));
    var d = Number(s.slice(8, 10));
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
    var dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
  }
  function datePlusDays(s, days) {
    var t = Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
    return new Date(t + days * 864e5).toISOString().slice(0, 10);
  }
  function todayUtc() { return new Date().toISOString().slice(0, 10); }
  function round2(x) { return Math.round(x * 100) / 100; }
  // Ник/регион из публичного файла: длина и контроль символов, чтобы
  // потребители с innerHTML не получили разметку/bidi-подделку.
  function cleanLabel(x, max) {
    if (typeof x !== 'string') return null;
    var out = '';
    for (var i = 0; i < x.length; i++) {
      var code = x.charCodeAt(i);
      if (code < 32 || code === 127) continue;
      if (code >= 0x200b && code <= 0x200f) continue;
      if (code >= 0x202a && code <= 0x202e) continue;
      if (code >= 0x2066 && code <= 0x2069) continue;
      if (code === 0xfeff || code === 0xfffe || code === 0xffff) continue;
      out += x[i];
    }
    out = out.replace(/[<>&"']/g, '').trim();
    return out ? out.slice(0, max) : null;
  }

  function urlFor(accountId) {
    return BASE_URL + encodeURIComponent(String(accountId)) + '.json';
  }

  // Приводит один снимок к каноническому виду; мусор — null.
  // battles/wins/damage обязательны (без них дельты не посчитать);
  // сырые счётчики (survived/hits/shots/xp/frags) — null, если их нет
  // или они невозможны (survived>battles, hits>shots), дельты по ним
  // честно дают «—». winrate/avgDamage пересчитываются из счётчиков.
  // Запись с чужим accountId (не равен переданному) — null, не переклейка.
  function cleanEntry(e, accountId) {
    if (!isObj(e)) return null;
    var wantId = accountIdOf(accountId);
    var ownId = e.accountId == null ? null : accountIdOf(e.accountId);
    if (e.accountId != null && ownId == null) return null;
    if (wantId != null && ownId != null && wantId !== ownId) return null;
    var battles = count(e.battles);
    var wins = count(e.wins);
    var damage = count(e.damage);
    if (battles == null || wins == null || damage == null) return null;
    if (wins > battles) return null;
    var survived = count(e.survived);
    if (survived != null && survived > battles) survived = null;
    var hits = count(e.hits);
    var shots = count(e.shots);
    if (hits != null && shots != null && hits > shots) hits = null;
    return {
      battles: battles,
      wins: wins,
      damage: damage,
      winrate: battles ? round2((100 * wins) / battles) : null,
      avgDamage: battles ? Math.round(damage / battles) : null,
      survived: survived,
      hits: hits,
      shots: shots,
      xp: count(e.xp),
      frags: count(e.frags),
      accountId: wantId != null ? wantId : ownId
    };
  }

  // Проверяет раздел career серверного файла (2.2.7, баг K): полные
  // итоги аккаунта — обычные + рейтинг + турниры. WG API турниры не
  // публикует, поэтому totalBattles из API всегда меньше настоящего;
  // серверный снимок — единственный источник tournamentBattles.
  // Мусор целиком — null: отрицательные/дробные счётчики, проценты
  // вне 0..100, wins>regular, ratedWins>ratedBattles,
  // totalBattles меньше суммы режимов. Проценты и средние, где есть
  // сырые счётчики, пересчитываются, а не берутся из файла.
  function cleanCareer(c, accountId) {
    if (!isObj(c)) return null;
    var wantId = accountIdOf(accountId);
    var ownId = c.accountId == null ? null : accountIdOf(c.accountId);
    if (c.accountId != null && ownId == null) return null;
    if (wantId != null && ownId != null && wantId !== ownId) return null;
    var regular = count(c.regularBattles);
    if (regular == null) return null;
    // Присутствующее, но битое поле = мусор целиком, не тихий null:
    // иначе career с winrate 150 выглядел бы валидным.
    var bad = false;
    function cnt(x) {
      if (x == null) return null;
      var n = count(x);
      if (n == null) bad = true;
      return n;
    }
    function flt(x) {
      if (x == null) return null;
      var n = nonNeg(x);
      if (n == null) bad = true;
      return n;
    }
    function pc(x) {
      if (x == null) return null;
      var n = pct(x);
      if (n == null) bad = true;
      return n;
    }
    var out = {
      accountId: wantId != null ? wantId : ownId,
      date: isCalendarDate(c.date) ? c.date : null,
      totalBattles: cnt(c.totalBattles),
      regularBattles: regular,
      wins: cnt(c.wins),
      losses: cnt(c.losses),
      winrate: pc(c.winrate),
      avgDamage: flt(c.avgDamage),
      damageDealt: cnt(c.damageDealt),
      damageReceived: cnt(c.damageReceived),
      damageRatio: flt(c.damageRatio),
      survival: pc(c.survival),
      survived: cnt(c.survived),
      hitRate: pc(c.hitRate),
      hits: cnt(c.hits),
      shots: cnt(c.shots),
      avgXp: flt(c.avgXp),
      xp: cnt(c.xp),
      avgSpotted: flt(c.avgSpotted),
      spotted: cnt(c.spotted),
      frags: cnt(c.frags),
      fragsPerBattle: flt(c.fragsPerBattle),
      deaths: cnt(c.deaths),
      destructionRatio: flt(c.destructionRatio),
      ratedBattles: cnt(c.ratedBattles),
      ratedWins: cnt(c.ratedWins),
      ratedWinrate: pc(c.ratedWinrate),
      ratedAvgDamage: flt(c.ratedAvgDamage),
      ratedDamageDealt: cnt(c.ratedDamageDealt),
      tournamentBattles: cnt(c.tournamentBattles),
      recordDamage: cnt(c.recordDamage),
      recordFrags: cnt(c.recordFrags),
      recordXp: cnt(c.recordXp)
    };
    if (bad) return null;
    if (out.wins != null && out.wins > regular) return null;
    if (out.losses != null && out.losses > regular) return null;
    if (out.wins != null && out.losses != null && out.wins + out.losses > regular) return null;
    if (out.survived != null && out.survived > regular) return null;
    if (out.hits != null && out.shots != null && out.hits > out.shots) return null;
    if (out.ratedWins != null && out.ratedBattles != null && out.ratedWins > out.ratedBattles) return null;
    if (out.ratedWins != null && out.ratedBattles == null) return null;
    var modesSum = regular + (out.ratedBattles || 0) + (out.tournamentBattles || 0);
    if (out.totalBattles != null && out.totalBattles < modesSum) return null;
    // Пересчёт из сырых счётчиков там, где они есть.
    if (out.wins != null) out.winrate = regular ? round2((100 * out.wins) / regular) : null;
    if (out.survived != null) out.survival = regular ? round2((100 * out.survived) / regular) : null;
    if (out.hits != null && out.shots) out.hitRate = round2((100 * out.hits) / out.shots);
    if (out.damageDealt != null) out.avgDamage = regular ? Math.round(out.damageDealt / regular) : null;
    if (out.ratedWins != null && out.ratedBattles) {
      out.ratedWinrate = round2((100 * out.ratedWins) / out.ratedBattles);
    }
    if (out.ratedDamageDealt != null && out.ratedBattles) {
      out.ratedAvgDamage = Math.round(out.ratedDamageDealt / out.ratedBattles);
    }
    return out;
  }

  // Проверяет файл серверных снимков целиком; мусор — null.
  // Некалендарная дата-ключ или чужой format = файл целиком мусор;
  // запись чужого аккаунта выбрасывается, не переклеивается на свой id;
  // снимки из далёкого будущего (> +1 день) не принимаются.
  function normalizeServerFile(data) {
    if (!isObj(data) || !isObj(data.snapshots)) return null;
    if (data.format != null && data.format !== 1) return null;
    var accountId = accountIdOf(data.account_id != null ? data.account_id : data.accountId);
    if (accountId == null) return null;
    var maxDate = datePlusDays(todayUtc(), 1);
    var out = {};
    var dates = Object.keys(data.snapshots).sort();
    for (var i = 0; i < dates.length; i++) {
      var d = dates[i];
      if (!isCalendarDate(d)) return null;
      if (d > maxDate) continue;
      var e = cleanEntry(data.snapshots[d], accountId);
      if (e) out[d] = e;
    }
    if (!Object.keys(out).length) return null;
    var region = cleanLabel(data.region, 16);
    var updatedRaw = typeof data.updated_at === 'string' ? data.updated_at
      : (typeof data.updatedAt === 'string' ? data.updatedAt : null);
    return {
      accountId: accountId,
      region: region && /^[a-z]{2,16}$/.test(region) ? region : null,
      nickname: cleanLabel(data.nickname, 64),
      updatedAt: updatedRaw && updatedRaw.length <= 40 && isFinite(Date.parse(updatedRaw))
        ? updatedRaw : null,
      snapshots: out,
      career: cleanCareer(data.career, accountId)
    };
  }

  // Слияние локальных и серверных снимков: серверные заполняют даты,
  // которых нет локально; локальный снимок за ту же дату свежее (внутри
  // дня) — он главнее. Один аккаунт на всё слияние: аккаунт задаёт
  // серверная карта (иначе локальная), записи чужого аккаунта не
  // затирают свои и не попадают в результат. Входы не мутируются.
  function mergeSnapshots(localMap, serverMap) {
    var s = isObj(serverMap) ? serverMap : {};
    var l = isObj(localMap) ? localMap : {};
    function firstAccount(map) {
      var dates = Object.keys(map).sort();
      for (var i = 0; i < dates.length; i++) {
        var e = map[dates[i]];
        var id = isObj(e) ? accountIdOf(e.accountId) : null;
        if (id != null) return id;
      }
      return null;
    }
    var accountId = firstAccount(s);
    if (accountId == null) accountId = firstAccount(l);
    var out = {};
    var d, e;
    for (d in s) {
      if (!isCalendarDate(d)) continue;
      e = cleanEntry(s[d], accountId);
      if (e) out[d] = e;
    }
    for (d in l) {
      if (!isCalendarDate(d)) continue;
      e = cleanEntry(l[d], accountId);
      if (e) out[d] = e;
    }
    return out;
  }

  // Снимок из ответа WG API (statistics.all). null — если данных нет:
  // пустой/битый ответ не выдумывает снимок из нулей.
  function buildEntry(all, accountId) {
    if (!isObj(all)) return null;
    return cleanEntry({
      battles: all.battles,
      wins: all.wins,
      damage: all.damage_dealt,
      survived: all.survived_battles,
      hits: all.hits,
      shots: all.shots,
      xp: all.xp,
      frags: all.frags
    }, accountId);
  }

  // Оставляет снимки не старше keepDays дней от todayStr (UTC, YYYY-MM-DD)
  // и не из далёкого будущего (> today + 1 день — такой снимок отравил бы
  // периоды навсегда). Битые дата/keepDays не бросают: дефолты KEEP_DAYS
  // и сегодня. Возвращает копии записей, не ссылки на исходные объекты.
  function pruneSnapshots(map, keepDays, todayStr) {
    var keep = (typeof keepDays === 'number' && isFinite(keepDays) &&
      Math.floor(keepDays) === keepDays && keepDays >= 1 && keepDays <= 3650)
      ? keepDays : KEEP_DAYS;
    var today = isCalendarDate(todayStr) ? todayStr : todayUtc();
    var cutoff = datePlusDays(today, -(keep - 1));
    var maxDate = datePlusDays(today, 1);
    var out = {};
    var m = isObj(map) ? map : {};
    for (var d in m) {
      if (!isCalendarDate(d) || d < cutoff || d > maxDate) continue;
      var v = m[d];
      if (isObj(v)) {
        var copy = {};
        for (var k in v) copy[k] = v[k];
        out[d] = copy;
      } else {
        out[d] = v;
      }
    }
    return out;
  }

  // Форма приложения (.exe): снимок — элемент массива {date, ...}.
  // Сырые счётчики едут в exe-форме тоже: круг web->exe->web их не теряет.
  function toExeEntry(date, webEntry) {
    var e = cleanEntry(webEntry, webEntry && webEntry.accountId);
    if (!e || !isCalendarDate(date)) return null;
    return {
      date: date,
      regularBattles: e.battles,
      wins: e.wins,
      damageDealt: e.damage,
      winrate: e.winrate,
      avgDamage: e.avgDamage,
      survived: e.survived,
      hits: e.hits,
      shots: e.shots,
      xp: e.xp,
      frags: e.frags,
      accountId: e.accountId
    };
  }
  function fromExeEntry(exeEntry) {
    if (!isObj(exeEntry) || !isCalendarDate(exeEntry.date)) return null;
    var e = cleanEntry({
      battles: exeEntry.regularBattles,
      wins: exeEntry.wins,
      damage: exeEntry.damageDealt,
      survived: exeEntry.survived,
      hits: exeEntry.hits,
      shots: exeEntry.shots,
      xp: exeEntry.xp,
      frags: exeEntry.frags,
      accountId: exeEntry.accountId
    }, exeEntry.accountId);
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
