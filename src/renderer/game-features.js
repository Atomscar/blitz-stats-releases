// Blitz Stats — игровые фичи (game-features), общий модуль для сайта и .exe. UMD: браузер (window.GameFeatures) + Node (module.exports). Без зависимостей,
// biome-ignore-all format: уплотнено (лимит строк модуля)
// ФИЛЬТР КАЧЕСТВА (указание пользователя 10.12.2026: «делай всё без потери
// качества»): каждая функция ниже либо считает честно из имеющихся данных,
// либо возвращает hasData:false с причиной — и никогда не подставляет
// выдуманные цифры, не округляет точнее, чем позволяют данные, и не строит
// вывод на шуме (мало боёв = «нет данных», а не рейтинг). Где функция
// сознательно НЕ сделана или сделана только приблизительно — это написано
// в комментарии и в README (раздел «Фильтр качества» по каждому пункту).
//
// Источники данных (проверено 10.12.2026):
// - WG API account/info + tanks/stats: только lifetime, без разбивки по
//   картам/режимам и без взвод/соло (поля перечислены в ACCOUNT_INFO_FIELDS
//   и TANK_STATS_FIELDS_FULL в web-blitz.js; P2 перепроверил по справке API).
// - Суточные снимки танков {дата: {tankId: {b,w,d}}} — копятся с даты
//   установки патча (gameTankSnapshots); до этого — «нет данных».
// - BlitzKit averages.pb (713 танков, expected от 31.07.2026): mu — средние
//   СУММЫ среднего игрока, sigma — разброс СРЕДНИХ ЗА БОЙ между игроками.
//   Доказательство масштаба sigma (живой файл, 10.12.2026): у ИС-7
//   mu.damage_dealt = 308899.81 при mu.battles = 195.32 (среднее за бой
//   1581.5), а sigma.damage_dealt = 614.82 — это масштаб «за бой», а не
//   разброс сумм (он был бы ~10^5). Аналогично sigma.wins = 0.07 — это
//   разброс винрейта игроков в долях (7 п.п.), а не разброс сумм побед
//   (mu.wins = 95.74). Поэтому z = (среднее игрока − среднее) / sigma —
//   корректная оценка процентиля средних за бой; делить sigma на число
//   боёв НЕЛЬЗЯ (см. баг P1-exe в notes/p1exe-percentile-bug.md).
// - Реплеи .wotbreplay (парсер github-ops5/replay-feed, MIT-порт eigenein):
//   карта, режим, взвод (platoonId) — ЕДИНСТВЕННЫЙ источник для п.3 и п.4.
//   Хранятся в localStorage под ключом 'blitzReplayFeed.v1'.
// Распил 2.3.0: порции 1-2 — core/core2, порция 3 — adopt/dedupe строк дня в core2; API прежний.
((root, factory) => {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(
      require('./game-features-core.js'),
      require('./game-features-core2.js'),
      require('./marks-tracker230.js'),
    );
  else
    root.GameFeatures = factory(
      root.GameFeaturesCore,
      root.GameFeaturesCore2,
      root.MarksTracker230,
    );
})(typeof self !== 'undefined' ? self : this, (Core, Core2, Marks) => {
  const { isArr, isSafeInt, oKeys, mRound, mMax, mMin, jStr, jParse, str, num, nowMs, fin } = Core;
  const { dateMs, noon, intIn, MIN_BATTLE_MS, seenOnce, normResult } =
    Core; /* DH2034D16-ZIK04 словарь исхода ET01 в ленте */
  const { NO_DATA, UPDATE_2_0, canonId, numIn, isStr, ymd } =
    Core; /* DH2034D16-ZIK неиспользуемый dmgOk убран из деструктуризации */
  const { isValidDay, arrOrEmpty, isObj, cleanReplayName, pct2 } = Core;
  const { normalCdf, percentileApprox, percentileForTanks, computeTankMomentum } = Core;
  const { computeMapModeStats } = Core;
  const { TILT, computePlatoonSplit, computeStreaks } = Core2;
  const { compareTankSpecs, computeHallOfFame, computeTankRecords } = Core2;
  const { sumBy, adoptTankTotals, dedupeTankRows } = Core2;
  // JC-230: marks-tracker — необязательная зависимость: если скрипт не
  // загрузился, экспорты дают fallback, а не роняют весь модуль при сборке.
  const MarksSafe = Marks && typeof Marks === 'object' ? Marks : {};

  // ---------- П.8: журнал сессий по дням + фильтры ----------
  // КАЧЕСТВО: игровой день — через gameDayFn (05:00 местного), а не UTC.
  // День без боёв в журнал не попадает. Прошлое не выдумывается: дни
  // берутся только из battleHistory/снимков. Фильтры: today/30/60/90/all.
  function computeDailySessionsLog(input) {
    input = input || {};
    var period = input.period == null ? '30' : cleanReplayName(str(input.period)).slice(0, 32); // ER20/HN15
    // AV35, ER20: см. историю (size-limit dedup).
    var ymdMs = (ms) => ymd(new Date(ms));
    var rawGameDayFn = typeof input.gameDayFn === 'function' ? input.gameDayFn : ymdMs;
    var gameDayFn = (ms) => {
      try {
        return rawGameDayFn(ms);
      } catch (_e) {
        return ymdMs(ms);
      }
    };
    var todayStr = isValidDay(input.todayStr) ? input.todayStr : gameDayFn(nowMs());
    if (!isValidDay(todayStr)) todayStr = ymdMs(nowMs());
    var maxTodayStr = ymdMs(nowMs() + 864e5);
    if (todayStr > maxTodayStr) {
      todayStr = gameDayFn(nowMs());
      if (!isValidDay(todayStr) || todayStr > maxTodayStr) todayStr = ymdMs(nowMs());
    }
    var cnt = (v) => (isSafeInt(v) && v >= 0 ? v : null);
    var cntBattles = (v) => (isSafeInt(v) && v >= 1 && v <= 100000 ? v : null); // ПDH1109D16-ZBN05 кап боёв записи/строки дня как web battleCounts, миллиард — не факт
    var daysMap = {};
    var dayOf = (date, source) => {
      if (!daysMap[date]) {
        daysMap[date] = {
          date,
          battles: 0,
          wins: 0,
          winsKnown: true,
          damage: 0,
          damageBattles: 0,
          tanks: [],
          source,
        };
      }
      return daysMap[date];
    };
    // HN15-230: точная копия записи истории — один день/бой, не двойной.
    var seenHistory = new Set();
    // Ключ дубля каноничен: то же время ISO/epoch-ms/epoch-sec и те же
    // счётчики числами/строками из синка — один бой дня, не два.
    var canonCntJournal = (v) => {
      var n =
        typeof v === 'number' ? v : isStr(v) && /^\d+$/.test(v.trim()) ? Number(v.trim()) : null;
      return isSafeInt(n) && n >= 0 ? n : null;
    };
    arrOrEmpty(input.battleHistory).forEach((e) => {
      if (!e?.at) return;
      var atMs = dateMs(e.at);
      var histKey = jStr([
        fin(atMs) ? Math.round(atMs) : e.at,
        canonCntJournal(e.battles),
        canonCntJournal(e.wins),
        canonCntJournal(e.damage),
        isStr(e.tank) ? e.tank.trim() : e.tank,
        canonCntJournal(e.xp),
        canonCntJournal(e.frags),
      ]);
      if (seenOnce(seenHistory, histKey)) return;
      // JC2-230: до Blitz (2014) и epoch-секунды как мс (1970) — не день
      // журнала; единицы не угадываем.
      if (!fin(atMs) || atMs < MIN_BATTLE_MS) return;
      var battles = cntBattles(canonCntJournal(e.battles)); // ПDH1109D16-ZBN05
      if (!battles) return;
      var d = gameDayFn(atMs);
      if (!isValidDay(d)) return;
      var day = dayOf(d, 'history');
      if (day.battles + battles > 1000000) return; // ПDH1109D16-ZBN05 сумма дня тем же капом, что adoptTankTotals
      day.battles += battles;
      var wins = cnt(canonCntJournal(e.wins));
      var outcomeBadZID =
        ['losses', 'draws'].some(
          (k) => e[k] != null && e[k] !== '' && canonCntJournal(e[k]) == null,
        ) ||
        (wins || 0) + (canonCntJournal(e.losses) || 0) + (canonCntJournal(e.draws) || 0) >
          battles; /* DH2019D16-ZID02 конфликт исходов — winrate дня неизвестен, не 100 */
      if (wins != null && wins <= battles && !outcomeBadZID) day.wins += wins;
      else day.winsKnown = false;
      // AS-230: бой без урона не разбавляет средний урон дня нулём.
      // KU02-230: урон строкой не конкатенируется в сумму дня.
      var dmgJournal = canonCntJournal(e.damage);
      if (dmgJournal != null && dmgJournal <= Math.max(2e4 * battles, 5e4)) {
        // ПDH0409D16-UU09 пол капа 50000; ПDH0759D16-YB05 дробный урон — не факт
        day.damage += dmgJournal;
        day.damageBattles += battles;
      }
    });
    var tankRow = (r) => {
      var battles = cntBattles(r.battles); // ПDH1109D16-ZBN05
      if (!battles) return null;
      var wins = cnt(r.wins);
      var damage =
        typeof r.damage === 'number' &&
        Number.isInteger(r.damage) &&
        r.damage >= 0 &&
        r.damage <= Math.max(2e4 * battles, 5e4)
          ? r.damage
          : null; // KU02-230 + ПDH0409D16-UU09; ПDH0759D16-YB05 дробный урон — не факт
      var avgRawYB = numIn(r.avgDamage, 0, Math.max(2e4, 5e4 / battles)); // ПDH0409D16-UU09
      var avgDamage = null;
      if (damage != null)
        avgDamage = mRound(damage / battles); // ПDH0759D16-YB04 средний пересчитывается из damage/battles, готовый не доверяется
      else if (avgRawYB != null && Number.isInteger(avgRawYB)) {
        damage = avgRawYB * battles;
        avgDamage = avgRawYB;
      } // ПDH0759D16-YB05 дробный avgDamage итог не фабрикует
      // ER17: см. историю (size-limit dedup).
      var winsOk =
        wins != null &&
        wins <= battles &&
        !(
          ['losses', 'draws'].some((k) => r[k] != null && r[k] !== '' && cnt(r[k]) == null) ||
          wins + (cnt(r.losses) || 0) + (cnt(r.draws) || 0) > battles
        ); /* DH2019D16-ZID02 строка дня тем же правилом исходов */
      return {
        // KU03-230: сырой tankId/name (разметка/объект) не едут в строку дня.
        tankId: canonId(r.tankId) ?? null,
        name: isStr(r.name) ? cleanReplayName(r.name) : '',
        battles,
        wins: winsOk ? wins : 0,
        winsKnown: winsOk,
        winrate: winsOk ? pct2(wins, battles) : null,
        damage: damage ?? 0,
        damageKnown: damage != null,
        avgDamage,
      };
    };
    // Потанковые строки дня — из журнала танков (снапшоты); сегодня —
    // живые танки сессии, если они есть.
    var rowsFrom = (raw) => dedupeTankRows(raw.filter(isObj).map(tankRow).filter(Boolean));
    // FE14: см. историю (size-limit dedup).
    var applyRows = (day, rows) => {
      if (day.battles > 0 && sumBy(rows, 'battles') < day.battles) return;
      day.tanks = rows;
      adoptTankTotals(day, rows);
    };
    oKeys(input.journalDays || {}).forEach((date) => {
      if (!isValidDay(date)) return;
      var rows = rowsFrom(arrOrEmpty(input.journalDays[date]));
      if (rows.length) applyRows(dayOf(date, 'snapshots'), rows);
    });
    var stt = input.sessionTanksToday;
    if (stt && isArr(stt.rows) && stt.rows.length) {
      var liveRows = rowsFrom(stt.rows);
      if (liveRows.length) applyRows(dayOf(todayStr, 'live'), liveRows);
    }
    // ПCU-230: будущие дни (2099) не входят ни в один период, включая all.
    var all = oKeys(daysMap)
      .filter((d) => daysMap[d].battles > 0) // ПDH0759D16-YB05 день без принятых боёв не показывается
      .filter((d) => d <= todayStr && d >= '2014-01-01') // JC2-230: снимки до Blitz — тоже не журнал
      .sort()
      .map((d) => {
        var day = daysMap[d];
        // 2.2.6: победы дня — не больше боёв дня, урон — не меньше 0
        // (старая запись журнала с k=1, w=2 давала винрейт дня 200% —
        // запись чинится с 05:47, но старые записи в хранилище остались).
        day.wins = mMin(mMax(0, day.wins || 0), day.battles || 0);
        day.damage = mMax(0, day.damage || 0);
        day.winrate = day.battles && day.winsKnown !== false ? pct2(day.wins, day.battles) : null;
        day.avgDamage = day.damageBattles ? mRound(day.damage / day.damageBattles) : null;
        return day;
      });
    // ПРЕНД-C7: неизвестный период — честный отказ, а не «всё молча».
    if (!'today 30 60 90 all'.split(' ').includes(period)) {
      return {
        period,
        days: [],
        totalDays: all.length,
        hasData: false,
        note: 'Неизвестный период «' + period + '» — допустимы today/30/60/90/all.',
      };
    }
    var filtered = all;
    if (period === 'today') filtered = all.filter((d) => d.date === todayStr);
    else if (period !== 'all') {
      var cd = noon(todayStr);
      cd.setUTCDate(cd.getUTCDate() - (num(period) - 1));
      var from = ymd(cd);
      filtered = all.filter((d) => d.date >= from && d.date <= todayStr);
    }
    filtered = filtered.slice().reverse(); // свежие сверху
    return {
      period,
      days: filtered,
      totalDays: all.length,
      hasData: filtered.length > 0,
      note: 'Игровой день — с 05:00. День без боёв не показывается. Прошлое — только из журнала боёв и снимков танков.',
    };
  }

  // ---------- Чтение ленты реплеев из хранилища ----------
  function loadReplayFeed(storage) {
    try {
      var raw =
        storage && typeof storage.getItem === 'function'
          ? storage.getItem('blitzReplayFeed.v1')
          : null;
      if (!raw) return { battles: [], count: 0, error: null };
      var arr = jParse(raw);
      if (!isArr(arr)) return { battles: [], count: 0, error: 'bad-format' };
      // AV37: мусорные записи не бои; count — только настоящие.
      // ER18: см. историю (size-limit dedup).
      var atMsOf = (atRaw) =>
        typeof atRaw === 'number'
          ? atRaw > 0 && atRaw < 1e11
            ? atRaw * 1e3
            : atRaw
          : dateMs(atRaw);
      var rejectedYB = 0;
      var battles = arr.filter((b) => {
        if (!isObj(b) || !oKeys(b).length) {
          rejectedYB += 1;
          return false;
        }
        var numBad = (k, hi, lo) =>
          b[k] != null &&
          !(typeof b[k] === 'number' && Number.isInteger(b[k]) && b[k] >= (lo || 0) && b[k] <= hi); // ПDH0759D16-YB07 капы карантина session-core230, счётчики целые
        if (
          numBad('damage', 5e4) ||
          numBad('credits', 1e7, -1e7) ||
          numBad('xp', 1e5) ||
          numBad('baseXp', 1e5) ||
          numBad('freeXp', 1e5) ||
          numBad('assisted', 5e4) ||
          numBad('blocked', 5e4) ||
          numBad('shots', 1e4) ||
          numBad('hits', 1e4) ||
          numBad('penetrations', 1e4) ||
          numBad('spotted', 14)
        ) {
          rejectedYB += 1;
          return false;
        } // ПDH0759D16-YB07 названное исключение, не тихая потеря
        /* DH2034D16-ZIK01/ZIK04: frags — физический кап боя 0..14 как exe,
           исход канонизируется словарём ET01 ('WIN'/'победа'), tankId —
           каноном id ('123'); каждое отклонение названо счётчиком. */
        if (b.result != null && !normResult(b)) {
          rejectedYB += 1;
          return false;
        }
        if ('map mode name tank roomType'.split(' ').some((k) => b[k] != null && !isStr(b[k]))) {
          rejectedYB += 1;
          return false;
        }
        if (b.tankId != null && canonId(b.tankId) == null) {
          rejectedYB += 1;
          return false;
        }
        var fragsVal =
          typeof b.frags === 'string' && /^\d+$/.test(b.frags.trim())
            ? Number(b.frags.trim())
            : b.frags;
        if (b.frags != null && !intIn(fragsVal, 0, 14)) {
          rejectedYB += 1;
          return false;
        }
        if (
          b.roomTypeId != null &&
          canonId(b.roomTypeId) == null &&
          b.roomTypeId !== 0 &&
          b.roomTypeId !== '0'
        ) {
          rejectedYB += 1;
          return false;
        }
        if (b.survived != null && typeof b.survived !== 'boolean') {
          rejectedYB += 1;
          return false;
        }
        if (b.durationSecs != null && !intIn(b.durationSecs, 1, 3600)) {
          rejectedYB += 1;
          return false;
        }
        var atRaw = b.at ?? b.ts;
        if (atRaw != null) {
          var atMs = atMsOf(atRaw);
          if (!fin(atMs) || atMs < MIN_BATTLE_MS || atMs > nowMs() + 864e5) {
            rejectedYB += 1;
            return false;
          }
        }
        var hasFact = 'result damage tankId at ts map mode frags xp credits'
          .split(' ')
          .some((k) => b[k] != null);
        if (!hasFact) rejectedYB += 1;
        return hasFact;
      });
      // GB23/HN02-230: наружу только allowlist полей боя/игроков —
      // секреты и HTML дополнительных полей не проходят; arenaId-объект
      // не склеивает разные бои в один.
      var seenFeed = new Set();
      var numField = (v, hi) =>
        typeof v === 'number' && Number.isInteger(v) && v >= (hi === 1e7 ? -1e7 : 0) && v <= hi
          ? v
          : undefined; // ПDH0759D16-YB07
      battles = battles
        .map((b) => {
          var c = {};
          'map mode name tank tankName'.split(' ').forEach((k) => {
            if (isStr(b[k])) c[k] = cleanReplayName(b[k]);
          });
          var resCanon = normResult(b);
          if (resCanon) c.result = resCanon; /* DH2034D16-ZIK04 */
          'damage:5e4 credits:1e7 xp:1e5 baseXp:1e5 freeXp:1e5 assisted:5e4 blocked:5e4 spotted:14 shots:1e4 hits:1e4 penetrations:1e4'
            .split(' ')
            .forEach((spec) => {
              var [key, cap] = spec.split(':');
              var v = numField(b[key], num(cap));
              if (v !== undefined) c[key] = v;
            });
          var fragsProj =
            typeof b.frags === 'string' && /^\d+$/.test(b.frags.trim())
              ? Number(b.frags.trim())
              : b.frags;
          if (intIn(fragsProj, 0, 14)) c.frags = fragsProj; /* DH2034D16-ZIK01 */
          /* DH2034D16-ZIK03: тип комнаты и факты карантина переживают
             проекцию — тренировка/неизвестная комната не становятся
             обычным боем карт/режимов web, как в exe-истории. */
          if (isStr(b.roomType)) c.roomType = cleanReplayName(b.roomType);
          var roomIdProj = b.roomTypeId === 0 || b.roomTypeId === '0' ? 0 : canonId(b.roomTypeId);
          if (roomIdProj != null) c.roomTypeId = roomIdProj;
          if (typeof b.survived === 'boolean') c.survived = b.survived;
          if (intIn(b.durationSecs, 1, 3600)) c.durationSecs = b.durationSecs;
          'tankId arenaId'.split(' ').forEach((k) => {
            var id = canonId(b[k]);
            if (id != null) c[k] = id;
          });
          var accForms = [b.accountId, b.account_id, b.ownerAccountId, b.owner_account_id].filter((v) => v != null && v !== ''); var accCanon = accForms.map(canonId); if (accForms.length) c.accountId = accCanon.some((v) => v == null || v !== accCanon[0]) ? 0 : accCanon[0]; // П21REG конфликт/битая форма — карантин 0
          var regForms = [b.region, b.ownerRegion, b.owner_region].filter((v) => v != null && !(isStr(v) && v.trim() === '')); var regCanon = regForms.map((v) => { var t = isStr(v) ? v.trim().toLowerCase() : ''; return t === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'].includes(t) ? t : null; }); if (regForms.length) c.region = regCanon.some((v) => v == null) || new Set(regCanon).size > 1 ? 'bad' : regCanon[0]; // П21REG регион не срезается, битый — bad

          if (typeof b.platoon === 'boolean') c.platoon = b.platoon;
          'at ts date'.split(' ').forEach((k) => {
            if (typeof b[k] === 'number' && fin(b[k])) c[k] = b[k];
            else if (isStr(b[k]) && fin(dateMs(b[k]))) c[k] = b[k].slice(0, 40);
          });
          if (isArr(b.players)) {
            c.players = b.players
              .filter(isObj)
              .slice(0, 100)
              .map((pl) => {
                var out = {};
                var idField = (k) => {
                  var id = canonId(pl[k]);
                  if (id != null) out[k] = id;
                };
                var strField = (k, v) => {
                  if (isStr(v)) out[k] = cleanReplayName(v);
                };
                idField('accountId');
                strField('nickname', pl.nickname ?? pl.name);
                strField('clanTag', pl.clanTag);
                idField('platoonId');
                if ([1, 2, '1', '2'].includes(pl.team)) out.team = num(pl.team);
                idField('tankId');
                strField('tankName', pl.tankName);
                return out;
              });
          }
          return c;
        })
        .filter((b) => {
          // ПDH0759D16-YB06 ключ тройка arena+account+регион, legacy без аккаунта/региона мостится, конфликт — карантин целиком
          var atRaw = b.at ?? b.ts;
          var atMs = atRaw == null ? '' : atMsOf(atRaw);
          if (b.arenaId == null) {
            var key =
              atRaw != null
                ? [
                    atMs,
                    b.accountId,
                    b.region,
                    b.map,
                    b.mode,
                    b.result,
                    b.damage,
                    b.tankId,
                    b.tank,
                    b.frags,
                    b.xp,
                    b.credits,
                    b.assisted,
                    b.blocked,
                    b.spotted,
                    b.shots,
                    b.hits,
                    b.penetrations,
                    b.roomTypeId,
                    b.survived,
                    b.durationSecs,
                    b.baseXp,
                  ].join('|') /* DH2034D16-ZIK03 */
                : null;
            return key == null || !seenOnce(seenFeed, key);
          }
          return true;
        });
      var arenaKeptYB = [];
      var arenaConflictYB = new Set();
      battles = battles
        .filter((b) => {
          if (b.arenaId == null) return true;
          var fieldsYB =
            'result damage xp credits tankId frags assisted blocked spotted shots hits penetrations map mode roomType roomTypeId survived durationSecs baseXp freeXp'.split(
              ' ',
            ); /* DH2034D16-ZIK03 */
          var matchYB = arenaKeptYB.find(
            (k) =>
              k.arenaId === b.arenaId &&
              !(k.accountId != null && b.accountId != null && k.accountId !== b.accountId) &&
              !(k.region != null && b.region != null && k.region !== b.region),
          );
          if (!matchYB) {
            arenaKeptYB.push(b);
            return true;
          }
          var clashYB = fieldsYB.some(
            (f) => matchYB[f] != null && b[f] != null && matchYB[f] !== b[f],
          );
          if (clashYB) {
            arenaConflictYB.add(matchYB);
            rejectedYB += 2;
            return false;
          } // ПDH0759D16-YB06 конфликтная копия — карантин, не молчаливая победа первой
          fieldsYB
            .concat([
              'accountId',
              'region',
              'at',
              'ts',
              'date',
              'tank',
              'tankName',
              'name',
              'platoon',
              'players',
              'roomType',
              'roomTypeId',
              'survived',
              'durationSecs',
              'baseXp',
              'freeXp',
            ]) /* DH2034D16-ZIK03 */
            .forEach((f) => {
              if (matchYB[f] == null && b[f] != null) matchYB[f] = b[f];
            });
          return false;
        })
        .filter((b) => !arenaConflictYB.has(b));
      /* DH2034D16-ZIK07: кап 5e3 оставляет новейшие по времени боя
         независимо от порядка хранения (порядок оставшихся — исходный)
         и называет усечение флагом и счётчиком, не молчит. */
      var truncatedYB = battles.length > 5e3;
      var truncatedCountYB = truncatedYB ? battles.length - 5e3 : 0;
      if (truncatedYB) {
        var rankedYB = battles
          .map((b, i) => {
            var t = atMsOf(b.at ?? b.ts);
            return { i, t: fin(t) ? t : -Infinity };
          })
          .sort((a, b2) => b2.t - a.t || b2.i - a.i)
          .slice(0, 5e3);
        var keepIdxYB = new Set(rankedYB.map((x) => x.i));
        battles = battles.filter((_, i) => keepIdxYB.has(i));
      }
      return {
        battles,
        count: battles.length,
        error: null,
        rejected: rejectedYB,
        truncated: truncatedYB,
        truncatedCount: truncatedCountYB,
      }; // ПDH0759D16-YB07 исключённые строки названы счётчиком
    } catch (_e) {
      return { battles: [], count: 0, error: 'parse-error' };
    }
  }

  // ---------- Агрегатор для getState() сайта и приложения ----------
  var ERR = 'Ошибка расчёта ';
  var fbBase = (extra, note) => Object.assign({ available: false }, extra, { note: ERR + note });
  var fbMomentum = () => fbBase({ windows: {} }, 'динамики.');
  var fbPercentile = () => fbBase({ rows: [] }, 'процентиля.');
  var fbMapsModes = () => fbBase({ maps: [], modes: [], battles: 0 }, 'карт и режимов.');
  var fbPlatoon = () => fbBase({ solo: null, platoon: null }, 'взвода.');
  var fbStreaks = () =>
    fbBase(
      {
        singlesUsed: 0,
        current: null,
        longestWin: 0,
        longestLoss: 0, longestNotWin: 0,
        last10: null,
        tilt: { level: 'none', reasons: [] },
      },
      'стриков.',
    );
  var fbHall = () =>
    fbBase(
      { byWinrate: [], byDamage: [], byBattles: [], masters: [], mastersTotal: 0 },
      'зала славы.',
    );
  var fbRecords = () => fbBase({ rows: [] }, 'рекордов.');
  var fbMarks = () =>
    fbBase(
      {
        counts: { master: 0, class1: 0, class2: 0, class3: 0, none: 0, unknown: 0 },
        knownTotal: 0,
        masterShare: null,
        showcase: [],
        nearMaster: [],
        window50: {
          battles: 0,
          wins: 0,
          winrate: null,
          avgDamage: null,
          damageBattles: 0,
          tanks: [],
        },
      },
      'трекера отметок.',
    );
  var fbStyle = () =>
    fbBase(
      {
        n: 0,
        winrate: null,
        avgDamage: null,
        damageN: 0,
        avgFrags: null,
        fragsN: 0,
        label: null,
        source: '',
      },
      'профиля стиля.',
    );
  var fbDaily = (period) => ({
    period: period || '30',
    days: [],
    totalDays: 0,
    hasData: false,
    note: ERR + 'журнала сессий.',
  });

  function computeGameFeatures(input) {
    input = input || {};
    // GB22-230: бросающий getter любого поля не валит агрегатор.
    var get = (k) => {
      try {
        return input[k];
      } catch (_e) {
        return undefined;
      }
    };
    var feed = get('replayBattles') || [];
    var hist = get('battleHistory') || [];
    var journal = get('journalDays') || {};
    // AV35: каждая подфункция изолирована — исключение одной не
    // стирает остальные блоков (streaks/momentum/hallOfFame/dailyLog).
    var safe = (fn, fallback) => {
      try {
        return fn();
      } catch (_e) {
        return fallback;
      }
    };
    return {
      momentum: safe(() => computeTankMomentum(get('tankSnapshots') || {}), fbMomentum()),
      percentile: safe(
        () => percentileForTanks(get('playerTanks') || {}, get('averagesByTank') || null),
        fbPercentile(),
      ),
      mapsModes: safe(() => computeMapModeStats(feed, get('accountId'), get('region')), fbMapsModes()), // П21REG пара
      platoon: safe(() => computePlatoonSplit(feed, get('accountId'), get('region')), fbPlatoon()), // П21REG пара
      streaks: safe(() => computeStreaks(hist, get('careerAvgDamage')), fbStreaks()),
      hallOfFame: safe(
        () =>
          computeHallOfFame(get('topTanks') || [], get('masteryByTank') || {}, {
            accountId: get('accountId'),
            region: get('region'),
          }), // П30VI01 владелец залу славы, как трекеру знаков
        fbHall(),
      ),
      tankRecords: safe(() => computeTankRecords(hist, journal), fbRecords()),
      marksTracker: safe(
        () =>
          MarksSafe.computeMarksTracker(get('topTanks') || [], get('masteryByTank') || {}, hist, {
            accountId: get('accountId'),
            region: get('region'),
          }), // П28KF28 KN01
        fbMarks(),
      ),
      styleProfile: safe(
        () =>
          MarksSafe.computeStyleProfile(hist, {
            accountId: get('accountId'),
            region: get('region'),
          }),
        fbStyle(),
      ), // П28KF28 KN01
      dailyLog: safe(
        () =>
          computeDailySessionsLog({
            battleHistory: hist,
            journalDays: journal,
            sessionTanksToday: get('sessionTanksToday') || null,
            period: get('logPeriod') || '30',
            gameDayFn: get('gameDayFn'),
            todayStr: get('todayStr'),
          }),
        fbDaily(get('logPeriod')),
      ),
      creditNote: NO_DATA.creditCoefficient,
    };
  }
  // HN24-230: бросающие gettery/toString входа не вываливают прямые
  // экспорты — честный fallback формы каждой функции.
  function safeExport(fn, fallback) {
    return (...args) => {
      try {
        return fn.apply(null, args);
      } catch {
        return typeof fallback === 'function' ? fallback() : fallback;
      }
    };
  }
  return {
    NO_DATA,
    UPDATE_2_0,
    MAX_TIER: 11,
    TILT,
    normalCdf: safeExport(normalCdf, null),
    percentileApprox: safeExport(percentileApprox, null),
    percentileForTanks: safeExport(percentileForTanks, fbPercentile),
    computeTankMomentum: safeExport(computeTankMomentum, fbMomentum),
    computeMapModeStats: safeExport(computeMapModeStats, fbMapsModes),
    computePlatoonSplit: safeExport(computePlatoonSplit, fbPlatoon),
    computeStreaks: safeExport(computeStreaks, fbStreaks),
    compareTankSpecs: safeExport(compareTankSpecs, () => ({
      rows: [],
      best: {
        hp: null,
        dpm: null,
        damage: null,
        penetration: null,
        speed: null,
        viewRange: null,
        reload: null,
      },
      creditNote: NO_DATA.creditCoefficient,
    })),
    computeHallOfFame: safeExport(computeHallOfFame, fbHall),
    computeTankRecords: safeExport(computeTankRecords, fbRecords),
    computeMarksTracker: safeExport(MarksSafe.computeMarksTracker, fbMarks),
    computeStyleProfile: safeExport(MarksSafe.computeStyleProfile, fbStyle),
    computeDailySessionsLog: safeExport(computeDailySessionsLog, fbDaily),
    loadReplayFeed,
    computeGameFeatures,
  };
});
