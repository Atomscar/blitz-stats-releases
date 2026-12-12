// Blitz Stats — игровые фичи (game-features), общий модуль для сайта и .exe.
// UMD: браузер (window.GameFeatures) + Node (module.exports). Без зависимостей,
// без ключей, без сети. Только чистые функции над данными, которые уже есть
// в приложении/на сайте. Версия модуля: 1.0.0 (10.12.2026).
//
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
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.GameFeatures = factory(root);
})(typeof self !== 'undefined' ? self : this, (root) => {
  // ---------- Честные отказы: где данных нет ----------
  var NO_DATA = {
    // WG API не отдаёт разбивку по картам/режимам ни в account/info,
    // ни в tanks/stats. Единственный источник — реплеи пользователя.
    mapsModesWg:
      'Статистика по картам и режимам не публикуется — только общие итоги за всё время. Разбивка ниже считается только из ваших реплеев (.wotbreplay), если вы их импортировали.',
    // WG API не отдаёт сплит взвод/соло нигде. Реплеи — да (platoonId).
    platoonWg:
      'Разбивка «взвод / соло» не публикуется. Взводные бои видны только в реплеях: там есть состав взвода каждого боя.',
    // Кредитного коэффициента нет ни в tanks.pb BlitzKit, ни в
    // encyclopedia/vehicles, ни в encyclopedia/vehicleprofile (проверено
    // в P1 и в GPI wg-vehicle-profile.js: в ответах такого поля нет).
    // Выдумывать его нельзя — в сравнении ставится «—».
    creditCoefficient:
      'Кредитный коэффициент танка не публикуется. В сравнении вместо него — цена покупки и точный ДПМ.',
    // Перцентиль — только приближение: BlitzKit публикует mu и sigma,
    // но не само распределение. Нормальное приближение честно подписано.
    percentileApprox:
      'Процентиль — приблизительная оценка: публикуется среднее и разброс средних за бой между игроками, но не само распределение. Оценка — нормальным приближением; точный процентиль без распределения невозможен.',
  };

  function isNum(v) {
    return typeof v === 'number' && isFinite(v);
  }
  function round(v, d) {
    var m = 10 ** (d == null ? 2 : d);
    return Math.round(v * m) / m;
  }
  function numIn(v, lo, hi) {
    return isNum(v) && v >= lo && v <= hi ? v : null;
  }
  function own(obj, key) {
    return obj != null && Object.hasOwn(obj, key) ? obj[key] : undefined;
  }
  function pct2(wins, battles) {
    // Невозможное (wins>battles, мусор) — null «—», как в приложении,
    // не 120% и не clamp.
    if (!isNum(wins) || !isNum(battles) || battles <= 0 || wins < 0 || wins > battles) return null;
    return round((100 * wins) / battles, 2);
  }

  // ПРЕНД-C10: normalCdf/percentile — ОДНА копия, в p1-features.js.
  // Здесь только делегаты: Node — require соседнего модуля, браузер —
  // window.P1Features (лениво, порядок загрузки не важен). Без p1 —
  // честное null, а не вторая копия формулы.
  var p1Cache = null;
  function p1() {
    if (p1Cache) return p1Cache;
    if (root && root.P1Features) p1Cache = root.P1Features;
    else if (typeof require === 'function') {
      try {
        p1Cache = require('./p1-features.js');
      } catch (_e) {
        p1Cache = null;
      }
    }
    return p1Cache;
  }
  var normalCdf = (z) => {
    var m = p1();
    return m && m.normalCdf ? m.normalCdf(z) : null;
  };

  // ---------- П.2: процентиль (приблизительный, честный) ----------
  // playerAvg — среднее игрока за бой, expAvg — среднее BlitzKit за бой,
  // sigma — разброс средних за бой между игроками (НЕ делить на бои!).
  // КАЧЕСТВО: минимум 10 боёв на танке — меньше = шум, процентиль не
  // считается вообще (а не «примерно 50%»). Формула — p1-features.
  var percentileApprox = (playerAvg, expAvg, sigma, battles) => {
    var m = p1();
    return m && m.percentileApprox ? m.percentileApprox(playerAvg, expAvg, sigma, battles) : null;
  };

  // averagesByTank: { id: { expDmg, expWr, sigmaDmg, sigmaWr } } — адаптер
  // строит это из averages.pb (exe) или из TANK_AVERAGES (web, P1).
  // playerTanks: { id: { battles, wins, damage } }.
  function percentileForTanks(playerTanks, averagesByTank) {
    var rows = [];
    if (!averagesByTank || !playerTanks)
      return {
        available: false,
        rows: rows,
        note: 'Нет эталонных значений — процентиль не считается.',
      };
    for (var id in playerTanks) {
      if (!Object.hasOwn(playerTanks, id)) continue;
      // AV31: tankId — только положительное целое, эталон — только
      // физически возможный (expDmg>0, expWr 0..100, sigma>0).
      if (!/^\d+$/.test(id) || Number(id) <= 0) continue;
      var t = playerTanks[id] || {};
      var b = t.battles;
      if (!isNum(b) || b < 10 || b > 1000000) continue;
      var a = own(averagesByTank, String(id));
      if (!a || typeof a !== 'object') continue;
      var expDmgOk = numIn(a.expDmg, 0.01, 20000) != null && numIn(a.sigmaDmg, 0.01, 20000) != null;
      var expWrOk = numIn(a.expWr, 0, 100) != null && numIn(a.sigmaWr, 0.01, 100) != null;
      if (!expDmgOk && !expWrOk) continue;
      // AS-230: нет побед/урона — неизвестно, а не выдуманный
      // 0-й процентиль; невозможное (wins>battles, урон<0) — тоже.
      var avgDmg = isNum(t.damage) && t.damage >= 0 && t.damage / b <= 20000 ? t.damage / b : null;
      var wr = isNum(t.wins) ? pct2(t.wins, b) : null;
      var pDmg =
        avgDmg == null || !expDmgOk ? null : percentileApprox(avgDmg, a.expDmg, a.sigmaDmg, b);
      var pWr = wr == null || !expWrOk ? null : percentileApprox(wr, a.expWr, a.sigmaWr, b);
      if (!pDmg && !pWr) continue;
      rows.push({
        tankId: Number(id),
        battles: b,
        winrate: wr,
        avgDamage: avgDmg == null ? null : Math.round(avgDmg),
        expDamage: expDmgOk ? a.expDmg : null,
        expWinrate: expWrOk ? a.expWr : null,
        percentileDamage: pDmg ? pDmg.percentile : null,
        zDamage: pDmg ? pDmg.z : null,
        percentileWinrate: pWr ? pWr.percentile : null,
        zWinrate: pWr ? pWr.z : null,
      });
    }
    rows.sort((x, y) => (y.percentileDamage || 0) - (x.percentileDamage || 0));
    return { available: rows.length > 0, rows: rows, note: NO_DATA.percentileApprox };
  }

  // ---------- П.1: динамика винрейта по танкам (импульс) ----------
  // snapshots: { 'YYYY-MM-DD': { tankId: { b, w, d } } } — суточные итоги
  // tanks/stats. КАЧЕСТВО: нужен снимок на/перед целевой датой И свежий
  // снимок; один снимок = нет динамики (нельзя выдумать «начало»).
  // Порог: дельта боёв >= minBattles (по умолч. 5) — иначе шум.
  // ПРЕЗ-230 (U05): БЕЗ кэша с сигнатурой по всем строкам — сигнатура
  // сканировала все 700×400 записей на каждый getState (~117 мс),
  // дороже самого расчёта: collectState обратным сканом останавливается
  // на полном дне / когда все танки собраны (окна 7/30 дн.). Правка
  // снимка на месте видна сразу (AS26), устареть нечему.
  function computeTankMomentum(snapshots, opts) {
    opts = opts || {};
    // AV29: days — число или список целых окон 1..3650 без дублей;
    // мусор не роняет join/shift. minBattles — положительное целое.
    var rawDays = Array.isArray(opts.days) ? opts.days : opts.days != null ? [opts.days] : [7, 30];
    var daysList = [];
    rawDays.forEach((d) => {
      if (Number.isInteger(d) && d >= 1 && d <= 3650 && daysList.indexOf(d) === -1)
        daysList.push(d);
    });
    if (!daysList.length) daysList = [7, 30];
    var minBattles =
      Number.isInteger(opts.minBattles) && opts.minBattles >= 1 && opts.minBattles <= 100000
        ? opts.minBattles
        : 5;
    var out = { available: false, windows: {}, note: '' };
    // AS-230: мусорные ключи дат не роняют расчёт. ПРЕЗ-230: валидация
    // арифметикой календаря, без new Date+toISOString на каждую дату.
    var dates = Object.keys(snapshots || {})
      .filter((d) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
        var y = +d.slice(0, 4);
        var m = +d.slice(5, 7);
        var day = +d.slice(8, 10);
        if (m < 1 || m > 12 || day < 1) return false;
        var leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
        var dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
        return day <= dim;
      })
      .sort();
    var finish = (result) => result;
    if (dates.length < 2) {
      out.note =
        'Нужно минимум два суточных снимка танков — динамика начнёт копиться со дня установки. Снимков пока: ' +
        dates.length +
        '.';
      return finish(out);
    }
    var latestDate = dates[dates.length - 1];
    function snapOnOrBefore(target) {
      var best = null;
      for (var i = 0; i < dates.length; i++) {
        if (dates[i] <= target) best = dates[i];
        else break;
      }
      return best;
    }
    function shift(dateStr, days) {
      var d = new Date(dateStr + 'T12:00:00Z');
      d.setUTCDate(d.getUTCDate() - days);
      return d.toISOString().slice(0, 10);
    }
    // ПСКАЛ1/5-230: снимки — delta, состояние carry-forward собирается
    // ОБРАТНЫМ сбором от целевой даты: последний вход каждого танка;
    // полный день (все собранные id на месте) останавливает скан.
    var baseDateByDays = {};
    daysList.forEach((days) => {
      baseDateByDays[days] = snapOnOrBefore(shift(latestDate, days));
    });
    function collectState(target, onlyIds) {
      // AV30: Map — танки __proto__/constructor из снимков/импорта
      // не теряются молча и не загрязняют прототип.
      var state = new Map();
      var need = onlyIds ? onlyIds.size : 0;
      for (var i = dates.length - 1; i >= 0; i--) {
        if (dates[i] > target) continue;
        var dayObj = snapshots[dates[i]];
        if (!dayObj || typeof dayObj !== 'object') dayObj = {};
        var dayKeys = Object.keys(dayObj);
        if (!onlyIds && state.size > 0 && dayKeys.length >= state.size) {
          var allPresent = true;
          state.forEach((_v, pid) => {
            if (!Object.hasOwn(dayObj, pid)) allPresent = false;
          });
          if (allPresent) {
            dayKeys.forEach((fid) => {
              if (!state.has(fid)) state.set(fid, dayObj[fid]);
            });
            break;
          }
        }
        dayKeys.forEach((id) => {
          if (onlyIds && !onlyIds.has(id)) return;
          if (!state.has(id)) state.set(id, dayObj[id]);
        });
        if (onlyIds && state.size >= need) break;
      }
      return state;
    }
    var latest = collectState(latestDate, null);
    var stateByDate = {};
    function stateOnOrBefore(target) {
      if (!stateByDate[target]) stateByDate[target] = collectState(target, new Set(latest.keys()));
      return stateByDate[target];
    }
    daysList.forEach((days) => {
      var baseDate = baseDateByDays[days];
      // ПРЕНД-C7: фактический span окна. База старше окна×1.5 — это не
      // «7 дн», а другая динамика: честный отказ с фактическим span.
      var spanDays = baseDate
        ? Math.round(
            (new Date(latestDate + 'T12:00:00Z') - new Date(baseDate + 'T12:00:00Z')) / 86400000,
          )
        : null;
      if (baseDate && baseDate !== latestDate && spanDays > days * 1.5) {
        out.windows[days] = {
          available: false,
          rows: [],
          baseDate: baseDate,
          latestDate: latestDate,
          spanDays: spanDays,
          note:
            'Ближайший снимок для окна ' +
            days +
            ' дн. — от ' +
            baseDate +
            ' (фактически ' +
            spanDays +
            ' дн. назад): называть это динамикой за ' +
            days +
            ' дн. нельзя.',
        };
        return;
      }
      if (!baseDate || baseDate === latestDate) {
        out.windows[days] = {
          available: false,
          rows: [],
          baseDate: baseDate,
          latestDate: latestDate,
          note:
            'Нет снимка на ' +
            days +
            ' дн. назад — динамика за этот период появится, когда снимкам исполнится ' +
            days +
            ' дней.',
        };
        return;
      }
      var base = stateOnOrBefore(baseDate);
      var rows = [];
      latest.forEach((curRaw, id) => {
        var cur = curRaw && typeof curRaw === 'object' ? curRaw : {};
        var prevRaw = base.get(id);
        var prev = prevRaw && typeof prevRaw === 'object' ? prevRaw : { b: 0, w: 0, d: 0 };
        if (!isNum(cur.b) || cur.b < 0 || !isNum(prev.b) || prev.b < 0) return;
        var db = (cur.b || 0) - (prev.b || 0);
        if (db < minBattles) return; // мало боёв за период — шум, не показываем
        // 2.2.6: победы — не больше боёв периода, урон — не меньше 0
        // (устаревший потанковый снимок давал винрейт 300% и урон −1000 —
        // тот же класс, что tankJournalDays).
        var dw = Math.min(Math.max(0, (cur.w || 0) - (prev.w || 0)), db);
        var dd = Math.max(0, (cur.d || 0) - (prev.d || 0));
        var wrNow = pct2(cur.w || 0, cur.b || 0),
          wrBefore = pct2(prev.w || 0, prev.b || 0);
        rows.push({
          tankId: /^\d+$/.test(id) ? Number(id) : id,
          battles: db,
          wins: dw,
          winrate: pct2(dw, db),
          avgDamage: Math.round(dd / db),
          winrateDelta: wrNow != null && wrBefore != null ? round(wrNow - wrBefore, 2) : null,
          avgDamageDelta:
            (prev.b || 0) > 0 ? Math.round(dd / db - (prev.d || 0) / (prev.b || 0)) : null,
        });
      });
      rows.sort(
        (a, b) =>
          (b.winrateDelta == null ? -999 : b.winrateDelta) -
          (a.winrateDelta == null ? -999 : a.winrateDelta),
      );
      out.windows[days] = {
        available: rows.length > 0,
        rows: rows,
        baseDate: baseDate,
        latestDate: latestDate,
        spanDays: spanDays,
        note: rows.length
          ? spanDays !== days
            ? 'Фактически за ' + spanDays + ' дн. (снимок от ' + baseDate + ').'
            : ''
          : 'За ' + days + ' дн. ни один танк не набрал ' + minBattles + ' боёв.',
      };
      if (rows.length) out.available = true;
    });
    return finish(out);
  }

  // ---------- П.3: карты и режимы — только из реплеев ----------
  // replays: записи ленты replay-feed { map, mode, result, damage }.
  // КАЧЕСТВО: винрейт показываем только при >= 3 боёв в группе; при 1–2
  // боях — только число боёв (винрейт 0/50/100% на 1 бое — враньё).
  function groupStats(list, keyFn) {
    // ПРЕНД-C7: Map — карты '__proto__'/'constructor' не ломают группировку.
    var g = new Map();
    (Array.isArray(list) ? list : []).forEach((r) => {
      if (!r || typeof r !== 'object' || Array.isArray(r)) return;
      var k = String(keyFn(r) || '—');
      if (!g.has(k)) g.set(k, { name: k, battles: 0, wins: 0, damage: 0, damageBattles: 0 });
      var x = g.get(k);
      x.battles++;
      if (r.result === 'win') x.wins++;
      if (isNum(r.damage) && r.damage >= 0 && r.damage <= 20000) {
        x.damage += r.damage;
        x.damageBattles++;
      }
    });
    var rows = Array.from(g.values()).map((x) => ({
      name: x.name,
      battles: x.battles,
      wins: x.wins,
      winrate: x.battles >= 3 ? pct2(x.wins, x.battles) : null,
      // Бой без damage не разбавляет среднее нулём.
      avgDamage: x.damageBattles ? Math.round(x.damage / x.damageBattles) : null,
      damageBattles: x.damageBattles,
    }));
    rows.sort((a, b) => b.battles - a.battles);
    return rows;
  }
  function computeMapModeStats(replays) {
    // AV32: null/строки не бои — total равен сумме групп.
    var list = (Array.isArray(replays) ? replays : []).filter(
      (r) => r && typeof r === 'object' && !Array.isArray(r),
    );
    if (!list.length)
      return {
        available: false,
        maps: [],
        modes: [],
        battles: 0,
        note: NO_DATA.mapsModesWg + ' Реплеев пока не импортировано.',
      };
    return {
      available: true,
      battles: list.length,
      maps: groupStats(list, (r) => r.map),
      modes: groupStats(list, (r) => r.mode),
      note:
        'Только бои из импортированных реплеев (' +
        list.length +
        '). Винрейт — от 3 боёв на карте/в режиме.',
    };
  }

  // ---------- П.4: взвод vs соло — только из реплеев ----------
  // КАЧЕСТВО: взвод определяется по platoonId автора боя И наличию
  // совзводного в той же команде (один platoonId без напарника в списке
  // игроков — не взвод, а шум парсера). Без списка players — отказ.
  function computePlatoonSplit(replays, accountId) {
    var list = Array.isArray(replays) ? replays : [];
    if (!list.length)
      return {
        available: false,
        solo: null,
        platoon: null,
        note: NO_DATA.platoonWg + ' Реплеев пока не импортировано.',
      };
    var solo = { battles: 0, wins: 0, damage: 0, damageBattles: 0 },
      platoon = { battles: 0, wins: 0, damage: 0, damageBattles: 0 };
    var unknown = 0;
    list.forEach((r) => {
      if (!r || !Array.isArray(r.players) || !r.players.length) {
        unknown++;
        return;
      }
      var me = null;
      var wantId = accountId != null ? accountId : r.accountId;
      r.players.forEach((p) => {
        // ПРЕНД-C7: accountId строка vs число — один и тот же игрок.
        if (p && wantId != null && String(p.accountId) === String(wantId)) me = p;
      });
      if (!me) {
        unknown++;
        return;
      }
      var mates = r.players.filter(
        (p) =>
          p &&
          me.team != null &&
          p.team != null &&
          String(p.team) === String(me.team) &&
          String(p.accountId) !== String(me.accountId) &&
          me.platoonId != null &&
          p.platoonId != null &&
          String(p.platoonId) === String(me.platoonId),
      );
      var bucket = mates.length ? platoon : solo;
      bucket.battles++;
      if (r.result === 'win') bucket.wins++;
      if (isNum(r.damage) && r.damage >= 0 && r.damage <= 20000) {
        bucket.damage += r.damage;
        bucket.damageBattles++;
      }
    });
    function fin(x) {
      if (!x.battles) return { battles: 0, wins: 0, winrate: null, avgDamage: null };
      return {
        battles: x.battles,
        wins: x.wins,
        winrate: pct2(x.wins, x.battles),
        avgDamage: x.damageBattles ? Math.round(x.damage / x.damageBattles) : null,
      };
    }
    if (!solo.battles && !platoon.battles)
      return {
        available: false,
        solo: null,
        platoon: null,
        note: 'В реплеях нет списка игроков (platoonId) — сплит взвод/соло посчитать нельзя.',
      };
    return {
      available: true,
      solo: fin(solo),
      platoon: fin(platoon),
      unknown: unknown,
      note: 'Только бои из импортированных реплеев. Взвод — бой, где в списке игроков есть совзводный с тем же platoonId.',
    };
  }

  // ---------- П.5: стрики и тильт ----------
  // history: записи battleHistory { at, battles, wins, damage }.
  // КАЧЕСТВО: стрик считается ТОЛЬКО по одиночным боям (battles===1):
  // порядок боёв внутри агрегата «k боёв» неизвестен, и приписывать ему
  // серию — выдумка. Пороги тильта — консервативные, с причинами.
  var TILT = { lossStreakSevere: 4, lossStreakWatch: 3, last10Winrate: 30, damageDropPct: 20 };
  function computeStreaks(history, careerAvgDamage) {
    var singles = (Array.isArray(history) ? history : [])
      .filter(
        (e) =>
          e &&
          e.battles === 1 &&
          (e.wins === 0 || e.wins === 1) &&
          e.at &&
          isFinite(new Date(e.at).getTime()),
      )
      .sort((a, b) => new Date(a.at) - new Date(b.at));
    var out = {
      available: singles.length > 0,
      singlesUsed: singles.length,
      current: null,
      longestWin: 0,
      longestLoss: 0,
      last10: null,
      tilt: { level: 'none', reasons: [] },
      note: '',
    };
    if (!singles.length) {
      out.note =
        'Нет одиночных боёв в журнале — стрик не считается (агрегаты «k боёв» серию дать не могут: порядок боёв внутри неизвестен).';
      return out;
    }
    var cur = null,
      run = 0,
      lw = 0,
      ll = 0;
    singles.forEach((e) => {
      var w = e.wins === 1;
      if (cur === null || cur === w) {
        run++;
        cur = w;
      } else {
        run = 1;
        cur = w;
      }
      if (w) {
        lw = Math.max(lw, run);
      } else {
        ll = Math.max(ll, run);
      }
    });
    // ПРЕНД-C7: wins=0 в журнале — поражение ИЛИ ничья, данные их не
    // различают. win=true только для серии побед; для серии без побед
    // win=null + kind='notWin', а не выдуманное «поражение».
    out.current = { win: cur ? true : null, kind: cur ? 'win' : 'notWin', length: run };
    out.longestWin = lw;
    out.longestLoss = ll;
    var last10 = singles.slice(-10);
    var w10 = last10.filter((e) => e.wins === 1).length;
    var dmgOk = (e) => isNum(e.damage) && e.damage >= 0 && e.damage <= 20000;
    var d10Battles = last10.filter(dmgOk).length;
    var d10 = last10.reduce((s, e) => s + (dmgOk(e) ? e.damage : 0), 0);
    out.last10 = {
      battles: last10.length,
      window: 10,
      // При <10 боёв подпись честная: «последние N боёв», не last10.
      label: 'последние ' + last10.length + ' боёв',
      wins: w10,
      winrate: pct2(w10, last10.length),
      avgDamage: d10Battles ? Math.round(d10 / d10Battles) : null,
    };
    // ПРЕНД-C7: уровень тильта — по тяжести самих причин. Watch-причина
    // (3 без побед) не становится severe только из-за низкого винрейта
    // окна без падения урона.
    var severeReasons = [];
    var watchReasons = [];
    if (!cur && run >= TILT.lossStreakSevere)
      severeReasons.push(
        'Серия без побед: ' + run + ' подряд (порог ' + TILT.lossStreakSevere + ').',
      );
    if (
      out.last10.battles >= 5 &&
      out.last10.winrate != null &&
      out.last10.winrate <= TILT.last10Winrate &&
      isNum(careerAvgDamage) &&
      careerAvgDamage > 0 &&
      out.last10.avgDamage != null &&
      out.last10.avgDamage < careerAvgDamage * (1 - TILT.damageDropPct / 100)
    )
      severeReasons.push(
        'Последние ' +
          out.last10.battles +
          ' боёв: винрейт ' +
          out.last10.winrate +
          '% при среднем уроне ' +
          out.last10.avgDamage +
          ' против ' +
          careerAvgDamage +
          ' в карьере (падение > ' +
          TILT.damageDropPct +
          '%).',
      );
    if (!cur && run === TILT.lossStreakWatch && !severeReasons.length)
      watchReasons.push(
        'Серия без побед: 3 подряд — ранний сигнал, сделай паузу после следующего боя без победы.',
      );
    var reasons = severeReasons.concat(watchReasons);
    out.tilt.level = severeReasons.length ? 'severe' : watchReasons.length ? 'watch' : 'none';
    out.tilt.reasons = reasons;
    out.tilt.advice = reasons.length
      ? 'Тильт: сделай перерыв 15–20 минут или смени танк/режим. Играть дальше в таком состоянии — только минус винрейт.'
      : '';
    return out;
  }

  // ---------- П.6: точное сравнение ТТХ ----------
  // КАЧЕСТВО: HP — точное целое из источника, БЕЗ округления до 10
  // (ошибка BlitzStars). ДПМ — damage/reload*60 с 1 знаком после запятой,
  // без округления до целых сотен; для барабанных орудий и
  // автоперезарядки ДПМ НЕ считается (нет данных о механике в источнике).
  // Кредитный коэффициент — всегда null + причина (см. NO_DATA).
  function compareTankSpecs(specs) {
    var seenSpecIds = new Set();
    var list = (Array.isArray(specs) ? specs : []).filter((s) => {
      if (!s || s.tankId == null || seenSpecIds.has(String(s.tankId))) return false;
      seenSpecIds.add(String(s.tankId));
      return true;
    });
    var rows = list.map((s) => {
      // AS-230: отрицательные ТТХ — не данные; «лучшая перезарядка»
      // не может быть -1, ДПМ не считается из отрицательного урона.
      var pos = (v, hi) => numIn(v, 0.01, hi || 100000);
      var nonNeg = (v, hi) => numIn(v, 0, hi || 100000);
      var dpm =
        nonNeg(s.damage, 3000) != null && pos(s.reload, 120) != null && !s.drum && !s.autoreloader
          ? round((s.damage / s.reload) * 60, 1)
          : null;
      return {
        tankId: s.tankId,
        name: s.name || 'Танк #' + s.tankId,
        tier: Number.isInteger(s.tier) && s.tier >= 1 && s.tier <= 10 ? s.tier : null,
        hp: pos(s.hp, 10000) != null ? Math.round(s.hp) : null, // точное HP, без округления до 10
        damage: nonNeg(s.damage, 3000),
        penetration: nonNeg(s.penetration, 1000),
        reload: pos(s.reload, 120),
        dpm: dpm,
        dpmNote:
          dpm == null
            ? s.drum
              ? 'Барабан — ДПМ не считается'
              : s.autoreloader
                ? 'Автоперезарядка — ДПМ не считается'
                : 'Нет данных об орудии'
            : '',
        speed: nonNeg(s.speed, 150),
        viewRange: nonNeg(s.viewRange, 1000),
        price: nonNeg(s.price, 1000000000),
        drum: !!s.drum,
        autoreloader: !!s.autoreloader,
        creditCoefficient: null, // нет источника — честное null, см. NO_DATA.creditCoefficient
        // ПРЕНД-C7: источник не выдумывается — нет s.source, значит null.
        source: s.source || null,
      };
    });
    function best(field, higher, filterFn) {
      var vals = rows
        .filter((r) => !filterFn || filterFn(r))
        .map((r) => r[field])
        .filter(isNum);
      if (!vals.length) return null;
      return higher ? Math.max.apply(null, vals) : Math.min.apply(null, vals);
    }
    return {
      rows: rows,
      best: {
        hp: best('hp', true),
        dpm: best('dpm', true),
        damage: best('damage', true),
        penetration: best('penetration', true),
        speed: best('speed', true),
        viewRange: best('viewRange', true),
        // Барабан/автоперезарядка не выигрывают «лучшую перезарядку»:
        // их reload — внутрибарабанный, несравним с обычным орудием.
        reload: best('reload', false, (r) => !r.drum && !r.autoreloader),
      },
      creditNote: NO_DATA.creditCoefficient,
    };
  }

  // ---------- П.7: Зал славы и рекорды по танкам ----------
  // КАЧЕСТВО: порог 50 боёв для винрейта и урона — топ по 5 боям это шум,
  // а не слава. Мастера — только mastery===4 (степень 4), как в игре.
  function computeHallOfFame(topTanks, masteryByTank) {
    var seenTanks = new Set();
    var tanks = (Array.isArray(topTanks) ? topTanks : []).filter((t) => {
      // AV34: battles=1e9 — невозможные данные, не «топ по боям».
      if (!t || !isNum(t.battles) || t.battles <= 0 || t.battles > 1000000) return false;
      if (t.tankId != null) {
        if (seenTanks.has(String(t.tankId))) return false;
        seenTanks.add(String(t.tankId));
      }
      return true;
    });
    var caps = { winrate: 100, avgDamage: 20000 };
    function topBy(field, minBattles, n) {
      return tanks
        .filter(
          (t) =>
            t.battles >= minBattles &&
            isNum(t[field]) &&
            t[field] >= 0 &&
            (caps[field] == null || t[field] <= caps[field]),
        )
        .sort((a, b) => b[field] - a[field])
        .slice(0, n || 5);
    }
    var masters = tanks
      .filter((t) => {
        var m =
          own(masteryByTank, String(t.tankId)) != null
            ? own(masteryByTank, String(t.tankId))
            : t.mastery;
        return m === 4;
      })
      .sort((a, b) => b.battles - a.battles);
    var byWinrate = topBy('winrate', 50);
    var byDamage = topBy('avgDamage', 50);
    var byBattles = tanks
      .slice()
      .sort((a, b) => b.battles - a.battles)
      .slice(0, 5);
    return {
      available:
        byWinrate.length > 0 || byDamage.length > 0 || byBattles.length > 0 || masters.length > 0,
      byWinrate: byWinrate,
      byDamage: byDamage,
      byBattles: byBattles,
      // ПРЕНД-C7: masters с лимитом показа + честный общий счётчик.
      masters: masters.slice(0, 10),
      mastersTotal: masters.length,
      note: 'Винрейт и урон — только танки от 50 боёв (меньше — шум). Мастер — только знак 4-й степени, как в игре; показано до 10, всего — mastersTotal.',
    };
  }

  // history: одиночные бои с известным танком (tank — имя). journalDays:
  // { date: [{ tankId, name, battles, avgDamage }] } — лучший день танка.
  // КАЧЕСТВО: рекорд ставится ТОЛЬКО по одиночному бою с известным танком;
  // агрегат «k боёв» рекорд дать не может (его урон — сумма), а бой с
  // неизвестным танком не приписывается никакому танку.
  function computeTankRecords(history, journalDays) {
    // AS-230: Map вместо {} — танк '__proto__' не загрязняет прототип;
    // рекорды только в физических капах (урон/фраги/опыт за бой).
    var byName = new Map();
    (Array.isArray(history) ? history : []).forEach((e) => {
      if (!e || e.battles !== 1 || !e.tank) return;
      var name = String(e.tank);
      var r = byName.get(name);
      if (!r) {
        r = { tank: name, maxDamage: null, maxFrags: null, maxXp: null, battles: 0 };
        byName.set(name, r);
      }
      r.battles++;
      if (
        isNum(e.damage) &&
        e.damage >= 0 &&
        e.damage <= 20000 &&
        (r.maxDamage == null || e.damage > r.maxDamage)
      )
        r.maxDamage = e.damage;
      if (
        Number.isInteger(e.frags) &&
        e.frags >= 0 &&
        e.frags <= 7 &&
        (r.maxFrags == null || e.frags > r.maxFrags)
      )
        r.maxFrags = e.frags;
      if (isNum(e.xp) && e.xp >= 0 && e.xp <= 10000 && (r.maxXp == null || e.xp > r.maxXp))
        r.maxXp = e.xp;
    });
    var bestDay = new Map();
    Object.keys(journalDays || {}).forEach((date) => {
      (Array.isArray(journalDays[date]) ? journalDays[date] : []).forEach((row) => {
        if (!row || !row.name) return;
        if (!isNum(row.avgDamage) || row.avgDamage < 0 || row.avgDamage > 20000) return;
        var cur = bestDay.get(String(row.name));
        if (!cur || row.avgDamage > cur.avgDamage)
          bestDay.set(String(row.name), {
            date: date,
            battles: row.battles,
            avgDamage: row.avgDamage,
          });
      });
    });
    var rows = Array.from(byName.values())
      .map((r) => {
        r.bestDay = bestDay.get(r.tank) || null;
        return r;
      })
      .sort((a, b) => {
        return (b.maxDamage || 0) - (a.maxDamage || 0);
      });
    return {
      available: rows.length > 0,
      rows: rows,
      note: 'Рекорды — только одиночные бои с известным танком (API не отдаёт танк боя; танк известен для боёв, записанных вручную). Бой без танка никуда не приписывается.',
    };
  }

  // ---------- П.8: журнал сессий по дням + фильтры ----------
  // КАЧЕСТВО: игровой день — через gameDayFn (05:00 местного), а не UTC.
  // День без боёв в журнал не попадает. Прошлое не выдумывается: дни
  // берутся только из battleHistory/снимков. Фильтры: today/30/60/90/all.
  function computeDailySessionsLog(input) {
    input = input || {};
    var period = input.period || '30';
    var rawGameDayFn =
      typeof input.gameDayFn === 'function'
        ? input.gameDayFn
        : (ms) => {
            return new Date(ms).toISOString().slice(0, 10);
          };
    // AV35: бросающий gameDayFn не убивает журнал — день по UTC.
    var gameDayFn = (ms) => {
      try {
        return rawGameDayFn(ms);
      } catch (_e) {
        return new Date(ms).toISOString().slice(0, 10);
      }
    };
    var validDayStr = (d) => {
      if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
      var dt = new Date(d + 'T12:00:00Z');
      return isFinite(dt.getTime()) && dt.toISOString().slice(0, 10) === d;
    };
    // AS-230: мусорный todayStr не роняет период (Invalid time value).
    var todayStr = validDayStr(input.todayStr) ? input.todayStr : gameDayFn(Date.now());
    if (!validDayStr(todayStr)) todayStr = new Date().toISOString().slice(0, 10);
    var cnt = (v) => {
      return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null;
    };
    var daysMap = {};
    var dayOf = (date, source) => {
      return (
        daysMap[date] ||
        (daysMap[date] = {
          date: date,
          battles: 0,
          wins: 0,
          winsKnown: true,
          damage: 0,
          damageBattles: 0,
          tanks: [],
          source: source,
        })
      );
    };
    (Array.isArray(input.battleHistory) ? input.battleHistory : []).forEach((e) => {
      if (!e || !e.at) return;
      var atMs = new Date(e.at).getTime();
      if (!isFinite(atMs)) return;
      var battles = cnt(e.battles);
      if (!battles) return;
      var d = gameDayFn(atMs);
      if (!validDayStr(d)) return;
      var day = dayOf(d, 'history');
      day.battles += battles;
      var wins = cnt(e.wins);
      if (wins != null && wins <= battles) day.wins += wins;
      else day.winsKnown = false;
      // AS-230: бой без урона не разбавляет средний урон дня нулём.
      if (isNum(e.damage) && e.damage >= 0 && e.damage / battles <= 20000) {
        day.damage += e.damage;
        day.damageBattles += battles;
      }
    });
    var tankRow = (r) => {
      var battles = cnt(r.battles);
      if (!battles) return null;
      var wins = cnt(r.wins);
      var damage =
        isNum(r.damage) && r.damage >= 0 && r.damage / battles <= 20000 ? r.damage : null;
      var avgDamage =
        isNum(r.avgDamage) && r.avgDamage >= 0 && r.avgDamage <= 20000 ? r.avgDamage : null;
      if (damage == null && avgDamage != null) damage = avgDamage * battles;
      return {
        tankId: r.tankId,
        name: r.name,
        battles: battles,
        wins: wins != null && wins <= battles ? wins : 0,
        winsKnown: wins != null && wins <= battles,
        winrate: isNum(r.winrate) && r.winrate >= 0 && r.winrate <= 100 ? r.winrate : null,
        damage: damage == null ? 0 : damage,
        damageKnown: damage != null,
        avgDamage: avgDamage,
      };
    };
    // AS-230: потанковые строки полнее журнала — итоги дня берутся из
    // них, день не противоречит собственным строкам танков.
    var adoptTankTotals = (day, rows) => {
      var battles = rows.reduce((sum, r) => {
        return sum + r.battles;
      }, 0);
      if (!battles || battles < day.battles) return;
      var hadHistory = day.battles > 0;
      day.battles = battles;
      // AV36: строки без wins/damage не затирают известные суммы дня
      // нулями-неизвестными. Полностью известные строки — источник
      // итогов; частично известные — день сохраняет журнал.
      if (rows.every((r) => r.winsKnown)) {
        day.wins = rows.reduce((sum, r) => {
          return sum + r.wins;
        }, 0);
        day.winsKnown = true;
      } else if (!hadHistory) {
        day.winsKnown = false;
      }
      if (rows.every((r) => r.damageKnown)) {
        day.damage = rows.reduce((sum, r) => {
          return sum + r.damage;
        }, 0);
        day.damageBattles = battles;
      }
    };
    // Потанковые строки дня — из журнала танков (снапшоты); сегодня —
    // живые танки сессии, если они есть.
    Object.keys(input.journalDays || {}).forEach((date) => {
      if (!validDayStr(date)) return;
      var raw = Array.isArray(input.journalDays[date]) ? input.journalDays[date] : [];
      var rows = raw
        .filter((r) => {
          return r && typeof r === 'object';
        })
        .map(tankRow)
        .filter(Boolean);
      if (!rows.length) return;
      var day = dayOf(date, 'snapshots');
      day.tanks = rows;
      adoptTankTotals(day, rows);
    });
    if (
      input.sessionTanksToday &&
      Array.isArray(input.sessionTanksToday.rows) &&
      input.sessionTanksToday.rows.length
    ) {
      var liveRows = input.sessionTanksToday.rows
        .filter((r) => {
          return r && typeof r === 'object';
        })
        .map(tankRow)
        .filter(Boolean);
      if (liveRows.length) {
        var t = dayOf(todayStr, 'live');
        t.tanks = liveRows;
        adoptTankTotals(t, liveRows);
      }
    }
    var all = Object.keys(daysMap)
      .sort()
      .map((d) => {
        var day = daysMap[d];
        // 2.2.6: победы дня — не больше боёв дня, урон — не меньше 0
        // (старая запись журнала с k=1, w=2 давала винрейт дня 200% —
        // запись чинится с 05:47, но старые записи в хранилище остались).
        day.wins = Math.min(Math.max(0, day.wins || 0), day.battles || 0);
        day.damage = Math.max(0, day.damage || 0);
        day.winrate = day.battles && day.winsKnown !== false ? pct2(day.wins, day.battles) : null;
        day.avgDamage = day.damageBattles ? Math.round(day.damage / day.damageBattles) : null;
        return day;
      });
    // ПРЕНД-C7: неизвестный период — честный отказ, а не «всё молча».
    if (['today', '30', '60', '90', 'all'].indexOf(period) === -1) {
      return {
        period: period,
        days: [],
        totalDays: all.length,
        hasData: false,
        note: 'Неизвестный период «' + period + '» — допустимы today/30/60/90/all.',
      };
    }
    var filtered = all;
    if (period === 'today')
      filtered = all.filter((d) => {
        return d.date === todayStr;
      });
    else if (period === '30' || period === '60' || period === '90') {
      var n = Number(period);
      // Период режется от СЕГОДНЯ, а не от последнего боя: старью
      // нельзя называться «последние 30 дней».
      var cd = new Date(todayStr + 'T12:00:00Z');
      cd.setUTCDate(cd.getUTCDate() - (n - 1));
      var from = cd.toISOString().slice(0, 10);
      filtered = all.filter((d) => {
        return d.date >= from && d.date <= todayStr;
      });
    }
    filtered = filtered.slice().reverse(); // свежие сверху
    return {
      period: period,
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
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return { battles: [], count: 0, error: 'bad-format' };
      // AV37: мусорные записи не бои; count — только настоящие.
      var battles = arr.filter((b) => {
        if (!b || typeof b !== 'object' || Array.isArray(b)) return false;
        if (!Object.keys(b).length) return false;
        if (b.damage != null && numIn(b.damage, 0, 20000) == null) return false;
        if (b.credits != null && numIn(b.credits, 0, 1000000) == null) return false;
        if (b.result != null && ['win', 'loss', 'draw'].indexOf(b.result) === -1) return false;
        if (b.map != null && typeof b.map !== 'string') return false;
        if (b.mode != null && typeof b.mode !== 'string') return false;
        return true;
      });
      return { battles: battles, count: battles.length, error: null };
    } catch (_e) {
      return { battles: [], count: 0, error: 'parse-error' };
    }
  }

  // ---------- Агрегатор для getState() сайта и приложения ----------
  function computeGameFeatures(input) {
    input = input || {};
    var feed = input.replayBattles || [];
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
      momentum: safe(() => computeTankMomentum(input.tankSnapshots || {}), {
        available: false,
        windows: {},
        note: 'Ошибка расчёта динамики.',
      }),
      percentile: safe(
        () => percentileForTanks(input.playerTanks || {}, input.averagesByTank || null),
        { available: false, rows: [], note: 'Ошибка расчёта процентиля.' },
      ),
      mapsModes: safe(() => computeMapModeStats(feed), {
        available: false,
        maps: [],
        modes: [],
        battles: 0,
        note: 'Ошибка расчёта карт и режимов.',
      }),
      platoon: safe(() => computePlatoonSplit(feed, input.accountId), {
        available: false,
        solo: null,
        platoon: null,
        note: 'Ошибка расчёта взвода.',
      }),
      streaks: safe(() => computeStreaks(input.battleHistory || [], input.careerAvgDamage), {
        available: false,
        singlesUsed: 0,
        current: null,
        longestWin: 0,
        longestLoss: 0,
        last10: null,
        tilt: { level: 'none', reasons: [] },
        note: 'Ошибка расчёта стриков.',
      }),
      hallOfFame: safe(() => computeHallOfFame(input.topTanks || [], input.masteryByTank || {}), {
        available: false,
        byWinrate: [],
        byDamage: [],
        byBattles: [],
        masters: [],
        mastersTotal: 0,
        note: 'Ошибка расчёта зала славы.',
      }),
      tankRecords: safe(
        () => computeTankRecords(input.battleHistory || [], input.journalDays || {}),
        { available: false, rows: [], note: 'Ошибка расчёта рекордов.' },
      ),
      dailyLog: safe(
        () =>
          computeDailySessionsLog({
            battleHistory: input.battleHistory || [],
            journalDays: input.journalDays || {},
            sessionTanksToday: input.sessionTanksToday || null,
            period: input.logPeriod || '30',
            gameDayFn: input.gameDayFn,
            todayStr: input.todayStr,
          }),
        {
          period: input.logPeriod || '30',
          days: [],
          totalDays: 0,
          hasData: false,
          note: 'Ошибка расчёта журнала сессий.',
        },
      ),
      creditNote: NO_DATA.creditCoefficient,
    };
  }

  return {
    NO_DATA: NO_DATA,
    TILT: TILT,
    normalCdf: normalCdf,
    percentileApprox: percentileApprox,
    percentileForTanks: percentileForTanks,
    computeTankMomentum: computeTankMomentum,
    computeMapModeStats: computeMapModeStats,
    computePlatoonSplit: computePlatoonSplit,
    computeStreaks: computeStreaks,
    compareTankSpecs: compareTankSpecs,
    computeHallOfFame: computeHallOfFame,
    computeTankRecords: computeTankRecords,
    computeDailySessionsLog: computeDailySessionsLog,
    loadReplayFeed: loadReplayFeed,
    computeGameFeatures: computeGameFeatures,
  };
});
