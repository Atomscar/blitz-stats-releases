// biome-ignore-all format: уплотнённый модуль (лимит 600 строк/40КБ, ratchet С4); формат разворачивает сверх лимита, линт включён.
// server-snapshots.js — серверные снимки статистики Blitz Stats. Периоды 7/30/90 считаются по снимкам (WG API даёт только lifetime): раз в сутки GitHub Actions пишет snapshots/<account_id>.json в публичный канал Atomscar/blitz-stats-releases (только публичная статистика, без
// ключей; ключ WG здесь не используется и не хранится), сайт/приложение смешивают серверные снимки с локальными (локальный за ту же дату главнее). Нет серверных — честно только локальные, цифры не выдумываются. Формат: {format:1, account_id, region, nickname, updated_at,
// snapshots:{date:{battles,wins,damage,winrate,avgDamage,survived,hits, shots,xp,frags,accountId}}, career:{totalBattles,regularBattles, ratedBattles,tournamentBattles,...}} — career даёт турниры, которых нет в WG API, normalizeServerFile сохраняет его как norm.career.
// ПСНАП230: strictNum — только конечное number; null/''/true/[]/строка цифр = «нет данных», невозможное = мусор, не кламп; winrate/avgDamage пересчитываются из счётчиков; даты календарные, чужой accountId не переклеивается, далёкое будущее срезается. Чистые функции без DOM/сети:
// require в приложении, глобальный ServerSnapshots в вебе (clean-модуль грузится раньше), в Actions — require обоих файлов парой (распил 6).
((global) => {
  var BASE_URL = 'https://raw.githubusercontent.com/Atomscar/blitz-stats-releases/main/snapshots/';
  var KEEP_DAYS = 400; // история снимков: 365 дней + запас (п.188; единое значение во всех трёх копиях, пакет 6)
  // Распил порция 6: чистая валидация (хелперы, cleanLabel, cleanEntry, cleanCareer) — в server-snapshots-clean.js дословно; здесь реэкспорт тех же функций, API прежний. В вебе clean-модуль грузится раньше и даёт глобальный ServerSnapshotsClean.
  var Clean =
    typeof module !== 'undefined' && module.exports
      ? require('./server-snapshots-clean.js')
      : global.ServerSnapshotsClean;
  var { isObj, safeProp, count, accountIdOf, isCalendarDate, datePlusDays, todayUtc } = Clean;
  var { round2, cleanLabel, cleanEntry, cleanCareer, safeKeys } = Clean;
  // П26DJ-RY03: процент из счётчиков с честными краями 99,99/0,01.
  function pctEdgeCount(wins, battles) { if (typeof wins !== 'number' || typeof battles !== 'number' || !Number.isFinite(wins) || !Number.isFinite(battles) || battles <= 0 || wins < 0 || wins > battles) return null; var v = round2((100 * wins) / battles); return wins < battles && v >= 100 ? 99.99 : wins > 0 && v <= 0 ? 0.01 : v; }
  var { snapshotEntry, propOrThrow, PROP_THROW } = Clean;
  // П28LB28-LH06: зануление по дельте не уничтожает сырое значение (secondaryRaw): следующий merge восстанавливает и пересчитывает по полному набору — группировка слияний итог не меняет.
  var SEC_LB = ['frags', 'xp', 'shots', 'hits', 'survived']; var stashSecLB = function (e, k) { if (e && e[k] != null) { e.secondaryRaw = e.secondaryRaw || {}; e.secondaryRaw[k] = e[k]; e[k] = null; } }; var restoreSecLB = function (e) { if (e && e.secondaryRaw) { var hadHitsOS = e.hits != null; SEC_LB.forEach((k) => { if (e[k] == null && e.secondaryRaw[k] != null) e[k] = e.secondaryRaw[k]; }); if (e.hits != null && e.shots != null && e.hits > e.shots) stashSecLB(e, hadHitsOS ? 'shots' : 'hits'); } return e; }; /* П28OS28-OS03 пара hits<=shots и после восстановления secondaryRaw: невозможная пара не показывается, сырое значение сохраняется */ var clearSecLB = function (e) { if (e && e.secondaryRaw) { SEC_LB.forEach((k) => { if (e[k] != null) delete e.secondaryRaw[k]; }); if (!Object.keys(e.secondaryRaw).length) delete e.secondaryRaw; } };
  function canonRegionSnap(v) { var r = typeof v === 'string' ? v.trim().toLowerCase() : ''; return r === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'].includes(r) ? r : null; /* DH1906D16-ZHE01 */ /* П28NP28-NP04 неизвестный регион — неизвестная метка */ } var oneRegionSeries = function (out, keepRegion) { var dates = Object.keys(out).sort(), keep = canonRegionSnap(keepRegion); /* П28NS28-NS05 регион потребителя главнее свежайшей записи */ for (var i = dates.length - 1; i >= 0 && !keep; i--) keep = canonRegionSnap(out[dates[i]] && out[dates[i]].region); if (keep) dates.forEach((d) => { var r = canonRegionSnap(out[d] && out[d].region); if (r && r !== keep) delete out[d]; }); return out; } // П28JZ-KK03/KK04 серия одного региона (свежайший известный), legacy без региона живёт
  function urlFor(accountId) {
    // AL34: невалидный id — null, а не snapshots/null.json или ../
    var id = accountIdOf(accountId);
    if (id == null) return null;
    return BASE_URL + encodeURIComponent(String(id)) + '.json';
  }
  // DH1114-FJ02: самая длинная монотонная подпоследовательность снимков (как exe mergeHistory ПCG5): один завышенный снимок той же стороны не сносит каскадно валидные поздние. Совместимость — бои/победы не назад и дельты побед/урона физически возможны; ничья — поздняя дата.
  var dmgCapTQ = function (db) { return db > 0 ? Math.max(db * 20000, 50000) : 0; }; // П29TQ29-TQ02 дельта/тотал: честный бой до 50000
  function monotoneKeepDates(dates, entryOf) {
    var dp = dates.map(() => 1);
    var prev = dates.map(() => -1);
    var aggNP = dates.map((d) => { var e = entryOf(d); return { ws: e.wins != null ? e.wins - e.battles : Infinity, ds: e.damage != null ? e.damage - e.battles * 20000 : Infinity, mw: e.wins != null ? e.wins : -Infinity }; }); // П28NP28-NP02 агрегаты пути: null-середина не мостит невозможные концы
    var compatible = (a, b) => {
      var db = b.battles - a.battles;
      // biome-ignore format: компактно (лимит 600 строк)
      if (db < 0 || (a.wins != null && b.wins != null && (b.wins < a.wins || b.wins - a.wins > db))) return false;
      if (a.losses != null && b.losses != null && (b.losses < a.losses || (a.wins != null && b.wins != null && b.wins - a.wins + (b.losses - a.losses) > db))) return false; /* ПDH1246D16-ZCV01 совместный кап исходов в LIS серверных снимков */
      return !(a.damage != null && b.damage != null && b.damage - a.damage > dmgCapTQ(db)); // П29TQ29-TQ02
    };
    var pathOkNP = (j, e) => { if (!(e.wins == null || (e.wins - e.battles <= aggNP[j].ws && e.wins >= aggNP[j].mw))) return false; if (e.damage == null || e.damage - e.battles * 20000 <= aggNP[j].ds) return true; for (var x = j; x >= 0; x = prev[x]) if (!compatible(entryOf(dates[x]), e)) return false; return true; }; // П28NP28-NP02 + П29TQ29-TQ02 агрегат строгий, точная проверка предков — fallback
    for (var i = 0; i < dates.length; i++)
      for (var j = 0; j < i; j++)
        // biome-ignore format: компактно (лимит 600 строк)
        if (dp[j] + 1 >= dp[i] && compatible(entryOf(dates[j]), entryOf(dates[i])) && pathOkNP(j, entryOf(dates[i]))) { dp[i] = dp[j] + 1; prev[i] = j; var eiNP = entryOf(dates[i]); aggNP[i] = { ws: Math.min(aggNP[j].ws, eiNP.wins != null ? eiNP.wins - eiNP.battles : Infinity), ds: Math.min(aggNP[j].ds, eiNP.damage != null ? eiNP.damage - eiNP.battles * 20000 : Infinity), mw: Math.max(aggNP[j].mw, eiNP.wins != null ? eiNP.wins : -Infinity) }; }
    var best = -1;
    for (var k = 0; k < dates.length; k++) if (best < 0 || dp[k] >= dp[best]) best = k;
    var keep = {};
    for (var x = best; x >= 0; x = prev[x]) keep[dates[x]] = true;
    return keep;
  }

  // Проверяет файл серверных снимков целиком; мусор — null. Некалендарная дата-ключ или чужой format = файл целиком мусор; запись чужого аккаунта выбрасывается, не переклеивается на свой id; снимки из далёкого будущего (> +1 день) не принимаются. П25DH-RT01: сначала фильтр календарных дат в окне, потом кап новейших: мусорные ключи будущего не вытесняют валидные снимки.
  function newestValidDates(map, cap, maxDate, minDate) {
    return safeKeys(map)
      .filter((d) => isCalendarDate(d) && (!maxDate || d <= maxDate) && (!minDate || d >= minDate))
      .sort()
      .slice(-cap);
  }

  function normalizeServerFile(data) {
    if (!isObj(data)) return null;
    // JF02/JF05-230: поля файла снимком один раз через safeProp: бросающий/flip геттер format/snapshots/account_id не абортит и не подменяет аккаунт/карту вторым чтением.
    var snapshotsIn = safeProp(data, 'snapshots');
    var formatIn = propOrThrow(data, 'format');
    var accountIdIn = propOrThrow(data, 'account_id');
    var accountIdAltIn = propOrThrow(data, 'accountId');
    if (formatIn === PROP_THROW || accountIdIn === PROP_THROW || accountIdAltIn === PROP_THROW)
      return null;
    var regionIn = safeProp(data, 'region');
    var nicknameIn = safeProp(data, 'nickname');
    var updatedAtIn = safeProp(data, 'updated_at');
    var updatedAtAltIn = safeProp(data, 'updatedAt');
    var careerIn = safeProp(data, 'career');
    if (!isObj(snapshotsIn)) return null;
    if (formatIn != null && formatIn !== 1) return null;
    var accountId = accountIdOf(accountIdIn != null ? accountIdIn : accountIdAltIn);
    if (accountId == null) return null;
    var regionGivenZIW = regionIn != null && !(typeof regionIn === 'string' && regionIn.trim() === ''); if (regionGivenZIW && !canonRegionSnap(cleanLabel(regionIn, 16))) return null; /* DH2126D16-ZIW02 заданный неизвестный регион файла — воздержание, не legacy */
    // FP19-230: конфликтующие account_id/accountId — файл мусор.
    if (accountIdIn != null && accountIdAltIn != null) {
      var altId = accountIdOf(accountIdAltIn);
      if (altId == null || altId !== accountId) return null;
    }
    var maxDate = datePlusDays(todayUtc(), 1); // ПDU-CZAS1-230: UTC+1 — сегодняшний локальный день востока от UTC; дальше — будущее
    var minDate = '2014-01-01'; // EX10: Blitz младше; 1970 — мусор, не свежий файл
    var out = {};
    var prevEntry = null;
    // JF10-230: кап ключей до скана записей: раздутый файл (20k ключей) отклоняется без чтения каждой записи.
    var allKeys = safeKeys(snapshotsIn);
    // П25DH-RT02: некалендарный ключ — мусор файла, но файл на 1001+ дату не отклоняется целиком: скан записей капится новейшими 1000 допустимыми датами до чтения записей (защита от раздутия).
    if (allKeys.some((k) => !isCalendarDate(k))) return null;
    var dates = newestValidDates(snapshotsIn, 1000, maxDate, minDate);
    // DH1114-FJ02: сначала очистка всех дат и LIS-отбор, иначе первый завышенный снимок файла каскадно удалял валидные поздние.
    var cleanedByDate = {}; var fileRegionJZ = canonRegionSnap(cleanLabel(regionIn, 16)); // П28JZ-KK04
    for (var ci = 0; ci < dates.length; ci++) {
      var cd = dates[ci];
      if (!isCalendarDate(cd)) return null;
      if (cd > maxDate || cd < minDate) continue;
      var ce = restoreSecLB(cleanEntry(snapshotEntry(safeProp(snapshotsIn, cd)), accountId)); // П28LB28-LH06
      if (ce && !(fileRegionJZ && canonRegionSnap(ce.region) && canonRegionSnap(ce.region) !== fileRegionJZ)) cleanedByDate[cd] = ce; // П28JZ-KK04 чужая запись не своя
    }
    if (!fileRegionJZ) oneRegionSeries(cleanedByDate); var keepNorm = monotoneKeepDates(Object.keys(cleanedByDate).sort(), (d0) => cleanedByDate[d0]); // П28JZ-KK04
    var lastSecNormLB = {}; // П28LB28-LH06: дельта — от последнего известного, не только соседа
    for (var i = 0; i < dates.length; i++) {
      var d = dates[i];
      if (!keepNorm[d]) continue;
      var e = cleanedByDate[d];
      // ПDHW5-230: откат кумулятивных счётчиков между днями невозможен — такая запись отбрасывается, дельты периодов не уходят в минус. Урон не в условии: живые данные WG его корректируют вниз при тех же боях (53773769 -> 53751136), бои/победы назад не ходят.
      if (e && prevEntry && (e.battles < prevEntry.battles || e.wins < prevEntry.wins)) continue;
      // JF06-230: невозможная дельта между снимками (+1 бой/+100 побед, урон сверх капа на бой) — запись отбрасывается, период не фабрикует >100% винрейта.
      if (e && prevEntry) {
        var deltaBattles = e.battles - prevEntry.battles;
        if (e.wins - prevEntry.wins > deltaBattles) continue;
        if (e.damage - prevEntry.damage > dmgCapTQ(deltaBattles)) continue; // П29TQ29-TQ02
        [['survived', 1], ['frags', 14], ['xp', 10000], ['shots', 1000], ['hits', 1000]] /* DH1746D16-ZFZ01/ZFZ04 единый кап боя */.forEach(([k, cap]) => { var knownLB = lastSecNormLB[k]; if (e[k] != null && knownLB && e[k] - knownLB.v > (e.battles - knownLB.b) * cap) stashSecLB(e, k); }); // П24BA-MB06 + П28LB28-LH06
        if (e.shots == null && prevEntry.shots != null) stashSecLB(e, 'hits');
      }
      // GY03-230: вторичные кумулятивные счётчики — high-water mark: WG корректирует xp/урон вниз на доли процента (живые данные 2026-12-11), запись не выбрасываем, но дельты периода в минус не уходят и откат 200->5 не показывается как правда.
      if (e && prevEntry) {
        ['frags', 'xp', 'shots', 'hits', 'survived', 'losses'].forEach((k) => { /* ПDH1246D16-ZCV01 high-water поражений в normalize */
          if (e[k] != null && prevEntry[k] != null && e[k] < prevEntry[k] && (k !== 'losses' || e.wins == null || e.wins + prevEntry[k] <= e.battles)) e[k] = prevEntry[k]; // DH1746D16-ZFZ05 совместный кап исходов
        });
        // LB14: кумулятивный damage — high-water с порогом: коррекция WG на доли процента живёт, откат >1% (1e6 -> 0) зажимается к прежнему, дельта периода не уходит в минус как факт.
        if (e.damage != null && prevEntry.damage != null && e.damage < prevEntry.damage * 0.99) {
          e.damage = prevEntry.damage;
          e.avgDamage = e.battles ? Math.round(e.damage / e.battles) : null;
        }
      }
      if (e) {
        if (e.hits != null && e.shots != null && e.hits > e.shots) stashSecLB(e, 'hits'); SEC_LB.forEach((k) => { if (e[k] != null) lastSecNormLB[k] = { v: e[k], b: e.battles }; }); clearSecLB(e); // П28LB28-LH06 + П28OS28-OS03
        out[d] = e;
        prevEntry = e;
      }
    }
    if (!Object.keys(out).length) return null;
    // AL36: число снимков ограничено KEEP_DAYS новейших — wiring пишет результат в localStorage целиком, тысячи дат его переполнят.
    var keptDates = Object.keys(out).sort().slice(-KEEP_DAYS);
    if (keptDates.length < Object.keys(out).length) {
      var capped = {};
      keptDates.forEach((d) => {
        capped[d] = out[d];
      });
      out = capped;
    }
    var region = cleanLabel(regionIn, 16);
    if (region) region = region.toLowerCase(); // CR29-230: EU -> eu
    // ПDU-CZAS8-230: updated_at числом (секунды WG; мс — если похоже на мс) и 'YYYY-MM-DD HH:mm:ss' (UTC, не локальное время) тоже принимаются и нормализуются в ISO Z.
    var updatedRawIn = updatedAtIn != null ? updatedAtIn : updatedAtAltIn;
    var updatedRaw = null;
    if (typeof updatedRawIn === 'number' && isFinite(updatedRawIn) && updatedRawIn > 0) {
      var numMs = updatedRawIn > 1e12 ? updatedRawIn : updatedRawIn * 1000;
      // JF08-230: instant из будущего (+23 ч) — не свежесть; допуск на skew — час.
      if (numMs <= Date.now() + 3600e3) updatedRaw = new Date(numMs).toISOString();
    } else if (typeof updatedRawIn === 'string' && updatedRawIn.length <= 40) {
      var spaced = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/.exec(updatedRawIn.trim());
      var isoLike =
        /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,3})?(Z|[+-]\d{2}:?\d{2})?$/.exec(
          updatedRawIn.trim(),
        );
      // EX09: некалендарная дата (2026-02-31) не роллится в март: дата-часть обязана быть календарной, время — в диапазонах.
      var datePart = spaced ? spaced[1] : isoLike ? isoLike[1] : null;
      var hh = spaced ? +spaced[2].slice(0, 2) : isoLike ? +isoLike[2] : 99;
      var mi = spaced ? +spaced[2].slice(3, 5) : isoLike ? +isoLike[3] : 99;
      var ss = spaced ? +spaced[2].slice(6, 8) : isoLike ? +isoLike[4] : 99;
      // П25BX-NZ02: смещение вне реальных зон (-12:00..+14:00) — не момент.
      var zonePart = isoLike && isoLike[6] && isoLike[6] !== 'Z' ? isoLike[6] : null;
      var zoneOk =
        !zonePart ||
        (() => {
          var zm = /^([+-])(\d{2}):?(\d{2})$/.exec(zonePart);
          return !!zm && +zm[3] <= 59 && +zm[2] * 60 + +zm[3] <= (zm[1] === '+' ? 840 : 720);
        })();
      if (datePart && isCalendarDate(datePart) && hh <= 23 && mi <= 59 && ss <= 60 && zoneOk) {
        // FP15-230: наивная T-форма — UTC, как пробельная, не локальная.
        updatedRaw = spaced
          ? spaced[1] + 'T' + spaced[2] + 'Z'
          : isoLike[6] // LIVE230: группа зоны — 6, [7] клеил второй Z и убивал дату
            ? updatedRawIn.trim()
            : updatedRawIn.trim() + 'Z';
      }
    }
    var updatedMs = updatedRaw ? Date.parse(updatedRaw) : NaN;
    // EX09/EX10: канонический ISO Z и нижняя граница свежести файла.
    if (isFinite(updatedMs) && updatedMs >= Date.UTC(2020, 0, 1)) {
      updatedRaw = new Date(updatedMs).toISOString();
    } else {
      updatedRaw = null;
      updatedMs = NaN;
    }
    return {
      accountId: accountId,
      region: canonRegionSnap(region), // П28NP28-NP04
      // JF12-230: ник с паттерном секрета (application_id …) не едет наружу.
      nickname: (() => {
        var nick = cleanLabel(nicknameIn, 64);
        return nick && /application_id|access_token|api[-_ ]?key|password|secret\s+\S+/i.test(nick)
          ? null
          : nick;
      })(),
      // AL32/JF08: будущее — не свежесть. DU12: старая дата не теряется. JF08b: но старше окна истории (KEEP_DAYS до последнего снимка) противоречит файлу (снимки сегодня, «обновлено» в 2020) — null.
      updatedAt:
        isFinite(updatedMs) &&
        updatedMs <= Date.now() + 3600e3 &&
        updatedMs >= Date.parse(keptDates[keptDates.length - 1]) - KEEP_DAYS * 86400e3
          ? updatedRaw
          : null,
      snapshots: out,
      career: (() => {
        var car = cleanCareer(careerIn, accountId);
        if (!car) return null;
        var lastDate = keptDates[keptDates.length - 1];
        var last = out[lastDate];
        // ПCZ3-230: карьера старше снимков / ниже их счётчиков — устарела.
        if (car.date && lastDate && car.date < lastDate) return null;
        if (last && car.regularBattles < last.battles) return null;
        // GY04-230: победы карьеры ниже снимка — карьера устарела/чужая. Урон WG корректирует вниз на доли процента, поэтому порог грубого расхождения — ниже 90% снимка, не любое снижение.
        if (last && car.wins != null && car.wins < last.wins) return null;
        if (last && car.damageDealt != null && car.damageDealt < last.damage * 0.9) return null;
        return car;
      })(),
    };
  }

  // Слияние локальных и серверных снимков: серверные заполняют даты, которых нет локально; локальный снимок за ту же дату свежее (внутри дня) — он главнее. Один аккаунт на всё слияние: аккаунт задаёт серверная карта (иначе локальная), записи чужого аккаунта не затирают свои и не попадают в результат. Входы не мутируются. DQ-F18-230: аккаунт карты — большинством
  // записей (при равенстве — самая свежая запись), а не самым ранним снимком: один чужой ранний снимок не стирает всех своих.
  function majorityAccount(maps, maxDate, minDate) {
    var votes = {}; // KC02-230: id -> {дата:1}, одна дата = один голос
    var latest = {};
    maps.forEach((map) => {
      // JF10-230: голосование — по новейшим 800 датам карты, не по тысячам записей с геттерами.
      newestValidDates(map, 800, maxDate, minDate).forEach((d) => {
        // П25DH-RT01 FP13/FP14-230: записи до нижней границы в голосовании не участвуют.
        if (!isCalendarDate(d) || (maxDate && d > maxDate) || (minDate && d < minDate)) return;
        var e = snapshotEntry(safeProp(map, d)); // ID01/JF04-230
        var id = isObj(e) ? accountIdOf(safeProp(e, 'accountId')) : null;
        if (id == null) return;
        // GY01-230: мусорная запись без счётчиков не голосует — иначе две пустышки чужого аккаунта вытесняют единственный валидный снимок.
        var votable =
          cleanEntry(e, id) != null ||
          (count(e.battles) != null &&
            (e.wins == null || (count(e.wins) != null && e.wins <= e.battles)) &&
            (e.damage == null || (count(e.damage) != null && e.damage <= dmgCapTQ(e.battles)))); // П29TQ29-TQ02
        if (!votable) return;
        // KC02-230: та же дата в local+server — один голос, не два: иначе дубль своего снимка перебивает свежий чужой при ничьей.
        if (!votes[id]) votes[id] = {};
        votes[id][d] = 1;
        if (!latest[id] || d > latest[id]) latest[id] = d;
      });
    });
    var voteCount = (id) => Object.keys(votes[id]).length;
    var best = null;
    Object.keys(votes).forEach((id) => {
      if (
        best == null ||
        voteCount(id) > voteCount(best) ||
        (voteCount(id) === voteCount(best) && latest[id] > latest[best])
      ) {
        best = id;
      }
    });
    return best == null ? null : Number(best);
  }

  function mergeSnapshots(localMap, serverMap, explicitAccountId, explicitRegion) {
    var s = isObj(serverMap) ? serverMap : {};
    var l = isObj(localMap) ? localMap : {};
    var idGivenZIW = explicitAccountId != null && !(typeof explicitAccountId === 'string' && explicitAccountId.trim() === ''); if (idGivenZIW && accountIdOf(explicitAccountId) == null) return {}; /* DH2126D16-ZIW01 заданный битый explicit id закрывает слияние, не majority */
    var regionGivenZIW = explicitRegion != null && !(typeof explicitRegion === 'string' && explicitRegion.trim() === ''); if (regionGivenZIW && !canonRegionSnap(explicitRegion)) return {}; /* DH2126D16-ZIW02 заданный неизвестный explicit region — воздержание, не свежайшая серия */
    var maxDate = datePlusDays(todayUtc(), 1); // ПDU-CZAS1-230: UTC+1, как normalize/prune/toExe
    var minDate = '2014-01-01';
    // CE02-230: явный аккаунт потребителя главнее голосования большинством (чужие локальные не вытесняют свои серверные).
    var accountId = accountIdOf(explicitAccountId);
    if (accountId == null) accountId = majorityAccount([l, s], maxDate, minDate); var consumerRegionNS = canonRegionSnap(explicitRegion); if (!consumerRegionNS && accountIdOf(explicitAccountId) != null) { var lDatesNS = newestValidDates(l, 800, maxDate, minDate).sort().reverse(); for (var liNS = 0; liNS < lDatesNS.length && !consumerRegionNS; liNS++) { var leNS = snapshotEntry(safeProp(l, lDatesNS[liNS])); if (isObj(leNS) && accountIdOf(safeProp(leNS, 'accountId')) === accountId) consumerRegionNS = canonRegionSnap(safeProp(leNS, 'region')); } } /* П28NS28-NS05 регион потребителя: явный аргумент пары ID+регион, иначе свежайшая локальная запись явного аккаунта — своя серия, серверный чужой регион её не заменяет; без известного региона прежнее воздержание KK03 */
    var out = {};
    var d, e;
    // IA19-230: минимальная запись {battles,wins,accountId} из prune не выбрасывается merge только за отсутствие damage.
    var cleanOrMinimal = (entryRaw) => {
      // JF04-230: снимок полей один раз на всю проверку/запись.
      var entry = snapshotEntry(entryRaw); if (consumerRegionNS && isObj(entry) && canonRegionSnap(safeProp(entry, 'region')) && canonRegionSnap(safeProp(entry, 'region')) !== consumerRegionNS) return null; /* П28NS28-NS05 чужая регионная запись в серию текущего не берётся и свою дату не затирает */
      var full = restoreSecLB(cleanEntry(entry, accountId)); // П28LB28-LH06
      if (full) return full;
      // KC01-230: минимальная форма — не обход проверки владельца: чужой/битый accountId не возвращается в карту как minimal.
      if (isObj(entry) && entry.accountId != null) {
        var ownId = accountIdOf(entry.accountId);
        if (ownId == null || (accountId != null && ownId !== accountId)) return null;
      }
      if (
        isObj(entry) &&
        count(entry.battles) != null &&
        entry.battles <= 10000000 &&
        (entry.wins == null || (count(entry.wins) != null && entry.wins <= entry.battles)) &&
        (entry.losses == null || (count(entry.losses) != null && entry.losses <= entry.battles && (entry.wins == null || entry.wins + entry.losses <= entry.battles))) && /* ПDH1246D16-ZCV01 минимальная форма тем же совместным капом */
        (entry.damage == null ||
          (count(entry.damage) != null && entry.damage <= dmgCapTQ(entry.battles))) // П29TQ29-TQ02
      ) {
        return {
          battles: entry.battles + 0,
          wins: entry.wins != null ? entry.wins + 0 : null,
          losses: entry.losses != null ? entry.losses + 0 : null, /* ПDH1246D16-ZCV01 */
          damage: entry.damage != null ? entry.damage + 0 : null,
          accountId: accountIdOf(entry.accountId),
          region: canonRegionSnap(entry.region), /* П28OS28-OS02 минимальная форма — тот же канон региона, неизвестная метка null */ firstAt: cleanEntry({ battles: 0, wins: 0, damage: 0, firstAt: entry.firstAt, lastAt: entry.lastAt })?.firstAt ?? null, lastAt: cleanEntry({ battles: 0, wins: 0, damage: 0, firstAt: entry.firstAt, lastAt: entry.lastAt })?.lastAt ?? null, tzOffsetMin: Number.isInteger(entry.tzOffsetMin) && entry.tzOffsetMin >= -720 && entry.tzOffsetMin <= 840 ? entry.tzOffsetMin : null, tzOffsetEndMin: Number.isInteger(entry.tzOffsetEndMin) && entry.tzOffsetEndMin >= -720 && entry.tzOffsetEndMin <= 840 ? entry.tzOffsetEndMin : null, // ПDH0214D16-TM06 DH1006D16-ZAP01 // П28JK-ZU07/ZU08 минимальная запись метки/регион не теряет
        };
      }
      return null;
    };
    // JF03/JF10-230: safeKeys (Proxy ownKeys не бросает) + новейшие 800 дат.
    for (d of newestValidDates(s, 800, maxDate, minDate)) {
      // П25DH-RT01 IA21-230: наследованные записи не свои
      if (!isCalendarDate(d) || d > maxDate || d < minDate) continue;
      var serverEntry = snapshotEntry(safeProp(s, d));
      // AL30: безымянный серверный снимок не переклеивается на локальный аккаунт — неизвестно, чей он; при известном локальном аккаунте такая запись отбрасывается, а не показывается как своя. GY02-230: безымянная запись при известном аккаунте (хоть в своей, хоть в чужой карте) не штампуется чужим id.
      if (isObj(serverEntry) && serverEntry.accountId == null && accountId != null) continue;
      e = cleanOrMinimal(serverEntry);
      if (e) {
        out[d] = e;
      }
    }
    var prevOfNP = (dd) => { var ks = Object.keys(out).filter((k) => k < dd).sort(); return ks.length ? out[ks[ks.length - 1]] : null; }; for (d of newestValidDates(l, 800, maxDate, minDate)) { // П28NP28-NP03 предыдущий день — corroboration подъёма счётчиков
      // П25DH-RT01 IA21-230
      if (!isCalendarDate(d) || d > maxDate || d < minDate) continue;
      var localEntry = snapshotEntry(safeProp(l, d));
      // ПCV4-230: безымянный локальный снимок не переклеивается на серверный аккаунт (зеркально AL30 для серверных).
      if (isObj(localEntry) && localEntry.accountId == null && accountId != null) continue;
      e = cleanOrMinimal(localEntry); var prevNP = e && out[d] ? prevOfNP(d) : null; if (e && out[d] && canonRegionSnap(e.region) && canonRegionSnap(out[d].region) && canonRegionSnap(e.region) !== canonRegionSnap(out[d].region)) { out[d] = e; continue; } // П28JZ-KK03
      // GY07-230: за ту же дату побеждает запись с большими счётчиками — утренний локальный снимок не откатывает вечерний серверный. KC04-230: wins/damage null — «неизвестно», не 0: minimal без wins с большим уроном не проигрывает (wins доберётся ниже).
      if (
        e &&
        out[d] &&
        (e.battles < out[d].battles ||
          (e.battles === out[d].battles &&
            e.wins != null &&
            out[d].wins != null &&
            e.wins < out[d].wins) ||
          // IA20-230: равные бои, победы не больше — меньший урон не откатывает серверный.
          (e.battles === out[d].battles &&
            !(e.wins != null && out[d].wins != null && e.wins > out[d].wins) &&
            e.damage != null &&
            out[d].damage != null &&
            e.damage < out[d].damage))
      ) {
        // П24BG-MU06: кумулятивные победы/урон назад не ходят и в обратную сторону — известное большее значение той же даты не теряется.
        if (out[d]) {
          if (e.wins != null && (out[d].wins == null || (e.wins > out[d].wins && e.wins - out[d].wins <= out[d].battles - e.battles && (!prevNP || prevNP.wins == null || e.wins - prevNP.wins <= out[d].battles - prevNP.battles)))) { // П28NP28-NP03 меньший снимок не фабрикует максимум по полям
            out[d].wins = e.wins;
            if (out[d].battles) out[d].winrate = pctEdgeCount(out[d].wins, out[d].battles);
          }
          if (e.damage != null && (out[d].damage == null || (e.damage > out[d].damage && e.damage - out[d].damage <= dmgCapTQ(out[d].battles - e.battles) && (!prevNP || prevNP.damage == null || e.damage - prevNP.damage <= dmgCapTQ(out[d].battles - prevNP.battles))))) { // П28NP28-NP03
            out[d].damage = e.damage;
            if (out[d].battles) out[d].avgDamage = Math.round(out[d].damage / out[d].battles);
          }
        }
        continue;
      }
      if (e) {
        // ID02-230: минимальная свежая запись не стирает известные кумулятивные счётчики той же даты: недостающие поля добираются из прежней записи (wins/damage назад не ходят). JF07-230: наследование только при близкой дельте боёв того же дня (<=10 или <=1%): wins/damage записи на 100 боёв не наследуются записью на 1000 (winrate 5% из устаревшего
        // заполнения), а +1 бой внутри дня известные счётчики не стирает.
        if (out[d] && e.battles >= out[d].battles) { var conflictNP = e.battles === out[d].battles && e.wins != null && out[d].wins != null && e.wins !== out[d].wins; // П28NP28-NP03 равные бои, разные победы — противоречие, локальная запись цела без фабрикации
          // JF07-230: наследование недостающих полей — только при близкой дельте боёв того же дня (см. выше).
          if (!conflictNP && e.battles - out[d].battles <= Math.max(10, Math.ceil(out[d].battles * 0.01))) {
            ['wins', 'losses', 'damage', 'survived', 'hits', 'shots', 'xp', 'frags'].forEach((k) => { if (e[k] == null /* ПDH1246D16-ZCV01 наследование поражений той же даты */ && out[d][k] != null && (k !== 'wins' || !prevNP || prevNP.wins == null || out[d][k] - prevNP.wins <= e.battles - prevNP.battles) && (k !== 'damage' || !prevNP || prevNP.damage == null || out[d][k] - prevNP.damage <= dmgCapTQ(e.battles - prevNP.battles)) && (k !== 'losses' || e.wins == null || e.wins + out[d][k] <= e.battles) && (k !== 'wins' || e.losses == null || out[d][k] + e.losses <= e.battles)) e[k] = out[d][k]; }); // П28NP28-NP03 + DH1746D16-ZFZ05
          }
          // П24BG-MU06 + П27FD-VW02: откат кумулятивных счётчиков той же даты — не факт при ЛЮБОЙ дельте боёв, известное большее держится.
          if (!conflictNP) ['wins', 'losses', 'damage', 'survived', 'hits', 'shots', 'xp', 'frags'].forEach /* ПDH1246D16-ZCV01 откат поражений не факт */((k) => { if (e[k] != null && out[d][k] != null && e[k] < out[d][k] && (k !== 'wins' || !prevNP || prevNP.wins == null || out[d][k] - prevNP.wins <= e.battles - prevNP.battles) && (k !== 'damage' || !prevNP || prevNP.damage == null || out[d][k] - prevNP.damage <= dmgCapTQ(e.battles - prevNP.battles)) && (k !== 'losses' || e.wins == null || e.wins + out[d][k] <= e.battles) && (k !== 'wins' || e.losses == null || out[d][k] + e.losses <= e.battles)) e[k] = out[d][k]; }); // П28NP28-NP03 + DH1746D16-ZFZ05 подъём, опровергнутый базой, не фабрикует пару
          if (e.wins != null && e.battles) {
            e.winrate = pctEdgeCount(e.wins, e.battles); // П24BG-MU06: винрейт от удержанных побед
          }
          if (e.damage != null && e.battles) {
            e.avgDamage = Math.round(e.damage / e.battles);
          }
        }
        out[d] = e;
      }
    }
    // KC03-230: аккаунт не определён — анонимные записи могли быть двух разных аккаунтов: серию из них не строим, остаётся только самый свежий снимок (период по чужим точкам не выдумывается).
    if (accountId == null) {
      var anonDates = Object.keys(out).sort();
      if (anonDates.length > 1) {
        var onlyLatest = {};
        onlyLatest[anonDates[anonDates.length - 1]] = out[anonDates[anonDates.length - 1]];
        out = onlyLatest;
      }
    }
    // ПDHW5-230 + EX11 + DH1114-FJ02: анти-откат — LIS по всем датам независимо от стороны: завышенный снимок (серверный или локальный) уступает самой длинной валидной цепочке, а не сносит её каскадом.
    var mergedDates = Object.keys(out).sort();
    var keepMerged = monotoneKeepDates(mergedDates, (d0) => out[d0]);
    var prevKept = null;
    var lastSecLB = {}; // П28LB28-LH06
    mergedDates.forEach((d) => {
      var e2 = out[d];
      // biome-ignore format: компактно (лимит 600 строк)
      if (!keepMerged[d]) { delete out[d]; return; }
      if (prevKept) {
        // JF06-230 + П28LB28-LH06: вторичный сверх дельты от последнего известного — null в показе, сырой в secondaryRaw.
        [['survived', 1], ['frags', 14], ['xp', 10000], ['shots', 1000], ['hits', 1000]] /* DH1746D16-ZFZ01/ZFZ04 единый кап боя */.forEach(([k, cap]) => { var knownLB = lastSecLB[k]; if (e2[k] != null && knownLB && e2[k] - knownLB.v > (e2.battles - knownLB.b) * cap) stashSecLB(e2, k); }); // П24BA-MB06
        if (e2.shots == null && prevKept.shots != null) stashSecLB(e2, 'hits');
        // GY03-230: secondary high-water после слияния (дельты >= 0).
        ['frags', 'xp', 'shots', 'hits', 'survived', 'losses'].forEach((k) => { /* ПDH1246D16-ZCV01 high-water поражений в merge */
          if (e2[k] != null && prevKept[k] != null && e2[k] < prevKept[k] && (k !== 'losses' || e2.wins == null || e2.wins + prevKept[k] <= e2.battles)) e2[k] = prevKept[k]; // DH1746D16-ZFZ05
        });
        // LB14: damage high-water (>1% откат) после слияния.
        if (e2.damage != null && prevKept.damage != null && e2.damage < prevKept.damage * 0.99) {
          e2.damage = prevKept.damage;
          e2.avgDamage = e2.battles ? Math.round(e2.damage / e2.battles) : null;
        }
      }
      if (e2.hits != null && e2.shots != null && e2.hits > e2.shots) stashSecLB(e2, 'hits'); SEC_LB.forEach((k) => { if (e2[k] != null) lastSecLB[k] = { v: e2[k], b: e2.battles }; }); clearSecLB(e2); // П28LB28-LH06 + П28OS28-OS03
      prevKept = e2;
    });
    // DQ-F19-230: merge капится KEEP_DAYS новейших, как normalize: wiring пишет результат в storage целиком.
    var keptDates = Object.keys(out).sort().slice(-KEEP_DAYS);
    if (keptDates.length < Object.keys(out).length) {
      var capped = {};
      keptDates.forEach((d) => {
        capped[d] = out[d];
      });
      out = capped;
    }
    return oneRegionSeries(out, consumerRegionNS); // П28JZ-KK03 + П28NS28-NS05
  }

  // Снимок из ответа WG API (statistics.all). null — если данных нет: пустой/битый ответ не выдумывает снимок из нулей.
  function buildEntry(all, accountId) {
    // CR28-230: мусорный accountId — снимка нет, не безымянный.
    if (!isObj(all) || accountIdOf(accountId) == null) return null;
    // JF02-230: бросающий геттер поля — null, не throw наружу.
    try {
      return cleanEntry(
        {
          battles: all.battles,
          wins: all.wins,
          losses: all.losses, /* ПDH1246D16-ZCV01 серверный снимок несёт поражения из API */
          damage: all.damage_dealt,
          survived: all.survived_battles,
          hits: all.hits,
          shots: all.shots,
          xp: all.xp,
          frags: all.frags,
        },
        accountId,
      );
    } catch (_e) {
      return null;
    }
  }

  // Оставляет снимки не старше keepDays дней от todayStr (UTC, YYYY-MM-DD) и не из далёкого будущего (> today + 1 день — такой снимок отравил бы периоды навсегда). Битые дата/keepDays не бросают: дефолты KEEP_DAYS и сегодня. Возвращает копии записей, не ссылки на исходные объекты.
  function pruneSnapshots(map, keepDays, todayStr) {
    var keep =
      typeof keepDays === 'number' &&
      isFinite(keepDays) &&
      Math.floor(keepDays) === keepDays &&
      keepDays >= 1 &&
      keepDays <= 3650
        ? keepDays
        : KEEP_DAYS;
    // ID04-230: отравленный todayStr (2999/2014) не сносит текущую карту: опорная дата принимается только рядом с настоящим сегодня.
    var realToday = todayUtc();
    var today =
      isCalendarDate(todayStr) &&
      todayStr <= datePlusDays(realToday, 1) &&
      todayStr >= datePlusDays(realToday, -1) // П24BJ-ND08: опорная дата только рядом с настоящим сегодня (±1 день на пояс), -300 дней сносил свежие снимки
        ? todayStr
        : realToday;
    // JF11-230: baseline дня -keep сохраняется (дельта периода keep дней считается от него), а не срезается cutoff -(keep-1).
    var cutoff = datePlusDays(today, -keep);
    var maxDate = datePlusDays(today, 1); // ПDU-CZAS1-230: +1 день (восток от UTC), дальше — будущее
    var out = {};
    var m = isObj(map) ? map : {};
    // DQ-F20-230: prune оставляет один аккаунт (большинство/свежайший), чужие и безымянные при известном аккаунте не остаются в карте.
    var accountId = majorityAccount([m], maxDate, cutoff); // FP14-230
    // JF03/JF10-230: safeKeys + кап новейших дат в диапазоне.
    var pruneDates = safeKeys(m)
      .filter((d) => isCalendarDate(d) && d >= cutoff && d <= maxDate)
      .sort()
      .slice(-2000);
    for (var d of pruneDates) {
      // IA21-230
      if (!isCalendarDate(d) || d < cutoff || d > maxDate) continue;
      var entryRaw = safeProp(m, d); // ID01-230
      var entrySnap = snapshotEntry(entryRaw); // JF04-230
      var ownId = isObj(entrySnap) ? accountIdOf(entrySnap.accountId) : null;
      if (accountId != null && ownId !== accountId) continue;
      // CR30-230: мусорные записи не проходят; полная запись чистится cleanEntry, минимальная {battles} с валидными счётчиками живёт.
      var cleaned = cleanEntry(entrySnap, isObj(entrySnap) ? entrySnap.accountId : null);
      if (cleaned) {
        out[d] = cleaned;
        continue;
      }
      var v = entrySnap;
      // EI10-230: минимальная запись с чужими ключами (payload/nested) или невозможным winrate — отравленная, не доверяем и её accountId: запись выбрасывается целиком (allowlist полей).
      var minimalKeysOk =
        isObj(entryRaw) &&
        safeKeys(entryRaw).every((k) =>
          /^(battles|wins|losses|damage|accountId|winrate|avgDamage|region|firstAt|lastAt|tzOffsetMin|tzOffsetEndMin)$/.test(k), /* ПDH1246D16-ZCV01 DH1006D16-ZAP01 П28JK-ZU07/ZU08: .test(k) не в комментарии */
        ) &&
        (v.winrate == null ||
          (typeof v.winrate === 'number' &&
            isFinite(v.winrate) &&
            v.winrate >= 0 &&
            v.winrate <= 100));
      if (
        minimalKeysOk &&
        isObj(v) &&
        count(v.battles) != null &&
        v.battles <= 10000000 && // ID03-230: кап IA22 и для минимальной записи
        (v.wins == null || (count(v.wins) != null && v.wins <= v.battles)) &&
        (v.damage == null || (count(v.damage) != null && v.damage <= dmgCapTQ(v.battles))) // П29TQ29-TQ02
      ) {
        // EI10-230: минимальная запись — только валидированные счётчики; payload/winrate/accountId из файла не копируются.
        var copy = { battles: v.battles + 0 };
        if (v.wins != null) copy.wins = v.wins + 0;
        if (v.losses != null && count(v.losses) != null && v.losses <= v.battles && (v.wins == null || v.wins + v.losses <= v.battles)) copy.losses = v.losses + 0; /* ПDH1246D16-ZCV01 минимальная запись prune несёт поражения */
        if (v.damage != null) copy.damage = v.damage + 0;
        // IA19-230: валидированный accountId сохраняется, иначе merge выбросит запись как безымянную при известном аккаунте.
        if (ownId != null) copy.accountId = ownId;
        if (canonRegionSnap(v.region)) copy.region = canonRegionSnap(v.region); /* П28OS28-OS02 */ const stamps = cleanEntry({ battles: 0, wins: 0, damage: 0, firstAt: v.firstAt, lastAt: v.lastAt, tzOffsetMin: v.tzOffsetMin, tzOffsetEndMin: v.tzOffsetEndMin }); if (stamps && stamps.firstAt) copy.firstAt = stamps.firstAt; if (stamps && stamps.lastAt) copy.lastAt = stamps.lastAt; if (stamps && stamps.tzOffsetMin != null) copy.tzOffsetMin = stamps.tzOffsetMin; if (stamps && stamps.tzOffsetEndMin != null) copy.tzOffsetEndMin = stamps.tzOffsetEndMin; /* DH1006D16-ZAP01 */ // ПDH0214D16-TM06 // П28JK-ZU07/ZU08
        out[d] = copy;
      }
    }
    // KC03-230: как merge — без аккаунта анонимная «серия» не строится.
    if (accountId == null) {
      var anonDates = Object.keys(out).sort();
      if (anonDates.length > 1) {
        var onlyLatest = {};
        onlyLatest[anonDates[anonDates.length - 1]] = out[anonDates[anonDates.length - 1]];
        return onlyLatest;
      }
    }
    oneRegionSeries(out); var keepPruneOS = monotoneKeepDates(Object.keys(out).sort(), (d0) => out[d0]); var prevPruneOS = null; var lastSecPruneOS = {}; Object.keys(out).sort().forEach((d) => { if (!keepPruneOS[d]) { delete out[d]; return; } var e = out[d]; if (prevPruneOS) { [['survived', 1], ['frags', 14], ['xp', 10000], ['shots', 1000], ['hits', 1000]] /* DH1746D16-ZFZ01/ZFZ04 единый кап боя */.forEach(([k, cap]) => { var knownOS = lastSecPruneOS[k]; if (e[k] != null && knownOS && e[k] - knownOS.v > (e.battles - knownOS.b) * cap) stashSecLB(e, k); }); if (e.shots == null && prevPruneOS.shots != null) stashSecLB(e, 'hits'); ['frags', 'xp', 'shots', 'hits', 'survived', 'losses'].forEach((k) => { if (e[k] != null && prevPruneOS[k] != null /* ПDH1246D16-ZCV01 high-water поражений в prune */ && e[k] < prevPruneOS[k] && (k !== 'losses' || e.wins == null || e.wins + prevPruneOS[k] <= e.battles)) e[k] = prevPruneOS[k]; }); /* DH1746D16-ZFZ05 */ if (e.damage != null && prevPruneOS.damage != null && e.damage < prevPruneOS.damage * 0.99) { e.damage = prevPruneOS.damage; if (e.avgDamage != null) e.avgDamage = e.battles ? Math.round(e.damage / e.battles) : null; } } if (e.hits != null && e.shots != null && e.hits > e.shots) stashSecLB(e, 'hits'); SEC_LB.forEach((k) => { if (e[k] != null) lastSecPruneOS[k] = { v: e[k], b: e.battles }; }); prevPruneOS = e; }); return out; // П28JZ-KK03 + П28OS28-OS06 prune — та же монотонность/LIS/high-water, что merge/normalize: откат кумулятивных счётчиков в хранилище не пишется
  }

  // Форма приложения (.exe): снимок — элемент массива {date, ...}. Сырые счётчики едут в exe-форме тоже: круг web->exe->web их не теряет.
  function toExeEntry(date, webEntry) {
    var webSnap = snapshotEntry(webEntry);
    var e = cleanEntry(webSnap, webSnap && webSnap.accountId);
    // CR27/DQ-F21-230: будущая дата — не снимок, как в merge/prune/ normalize (завтрашний снимок не исчезает молча после merge). FP16-230: до 2014 снимков Blitz не существует.
    if (!e || !isCalendarDate(date) || date < '2014-01-01' || date > datePlusDays(todayUtc(), 1))
      return null; // ПDU-CZAS1-230
    return {
      date: date,
      regularBattles: e.battles,
      wins: e.wins,
      losses: e.losses, /* ПDH1246D16-ZCV01 круг web->exe не теряет поражения */
      damageDealt: e.damage,
      winrate: e.winrate,
      avgDamage: e.avgDamage,
      survived: e.survived,
      hits: e.hits,
      shots: e.shots,
      xp: e.xp,
      frags: e.frags,
      accountId: e.accountId,
      region: e.region, firstAt: e.firstAt, lastAt: e.lastAt, tzOffsetMin: e.tzOffsetMin ?? null, tzOffsetEndMin: e.tzOffsetEndMin ?? null, /* DH1006D16-ZAP01 */ // ПDH0214D16-TM06 // П28JK-ZU07/ZU08 круг web<->exe не теряет
      ...(e.secondaryRaw ? { secondaryRaw: e.secondaryRaw } : {}), // П28LB28-LH06
    };
  }
  function fromExeEntry(exeEntry) {
    // JF02-230: поля снимком один раз; бросающий геттер — null.
    if (!isObj(exeEntry)) return null;
    var exeDate = propOrThrow(exeEntry, 'date');
    var exeAccountId = propOrThrow(exeEntry, 'accountId');
    if (exeDate === PROP_THROW || exeAccountId === PROP_THROW) return null;
    if (
      !isCalendarDate(exeDate) ||
      exeDate < '2014-01-01' || // FP16-230
      exeDate > datePlusDays(todayUtc(), 1)
    )
      return null; // ПDU-CZAS1-230
    var e = cleanEntry(
      {
        battles: propOrThrow(exeEntry, 'regularBattles'),
        wins: propOrThrow(exeEntry, 'wins'),
        losses: propOrThrow(exeEntry, 'losses'), /* ПDH1246D16-ZCV01 круг exe->web не теряет поражения */
        damage: propOrThrow(exeEntry, 'damageDealt'),
        survived: propOrThrow(exeEntry, 'survived'),
        hits: propOrThrow(exeEntry, 'hits'),
        shots: propOrThrow(exeEntry, 'shots'),
        xp: propOrThrow(exeEntry, 'xp'),
        frags: propOrThrow(exeEntry, 'frags'),
        accountId: exeAccountId,
        region: propOrThrow(exeEntry, 'region'), firstAt: propOrThrow(exeEntry, 'firstAt'), lastAt: propOrThrow(exeEntry, 'lastAt'), tzOffsetMin: propOrThrow(exeEntry, 'tzOffsetMin'), tzOffsetEndMin: propOrThrow(exeEntry, 'tzOffsetEndMin'), /* DH1006D16-ZAP01 */ // ПDH0214D16-TM06 // П28JK-ZU07/ZU08
        secondaryRaw: propOrThrow(exeEntry, 'secondaryRaw'), // П28LB28-LH06
      },
      exeAccountId,
    );
    if (!e) return null;
    return { date: exeDate, entry: e };
  }

  var ServerSnapshots = {
    BASE_URL: BASE_URL,
    KEEP_DAYS: KEEP_DAYS,
    urlFor: urlFor,
    cleanLabel: cleanLabel,
    cleanEntry: cleanEntry,
    cleanCareer: cleanCareer,
    normalizeServerFile: normalizeServerFile,
    mergeSnapshots: mergeSnapshots,
    buildEntry: buildEntry,
    pruneSnapshots: pruneSnapshots,
    toExeEntry: toExeEntry,
    fromExeEntry: fromExeEntry,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = ServerSnapshots;
  else global.ServerSnapshots = ServerSnapshots;
})(typeof globalThis !== 'undefined' ? globalThis : this);
