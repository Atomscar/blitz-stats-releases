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
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.GameFeatures = factory(root);
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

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
    var m = Math.pow(10, d == null ? 2 : d);
    return Math.round(v * m) / m;
  }
  function pct2(wins, battles) {
    return battles > 0 ? round((100 * wins) / battles, 2) : null;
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
      } catch (e) {
        p1Cache = null;
      }
    }
    return p1Cache;
  }
  var normalCdf = function (z) {
    var m = p1();
    return m && m.normalCdf ? m.normalCdf(z) : null;
  };

  // ---------- П.2: процентиль (приблизительный, честный) ----------
  // playerAvg — среднее игрока за бой, expAvg — среднее BlitzKit за бой,
  // sigma — разброс средних за бой между игроками (НЕ делить на бои!).
  // КАЧЕСТВО: минимум 10 боёв на танке — меньше = шум, процентиль не
  // считается вообще (а не «примерно 50%»). Формула — p1-features.
  var percentileApprox = function (playerAvg, expAvg, sigma, battles) {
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
      if (!Object.prototype.hasOwnProperty.call(playerTanks, id)) continue;
      var t = playerTanks[id] || {};
      var b = t.battles || 0;
      if (b < 10) continue;
      var a = averagesByTank[String(id)];
      if (!a) continue;
      var avgDmg = (t.damage || 0) / b;
      var wr = pct2(t.wins || 0, b);
      var pDmg = percentileApprox(avgDmg, a.expDmg, a.sigmaDmg, b);
      var pWr = percentileApprox(wr, a.expWr, a.sigmaWr, b);
      if (!pDmg && !pWr) continue;
      rows.push({
        tankId: Number(id),
        battles: b,
        winrate: wr,
        avgDamage: Math.round(avgDmg),
        expDamage: a.expDmg,
        expWinrate: a.expWr,
        percentileDamage: pDmg ? pDmg.percentile : null,
        zDamage: pDmg ? pDmg.z : null,
        percentileWinrate: pWr ? pWr.percentile : null,
        zWinrate: pWr ? pWr.z : null,
      });
    }
    rows.sort(function (x, y) {
      return (y.percentileDamage || 0) - (x.percentileDamage || 0);
    });
    return { available: rows.length > 0, rows: rows, note: NO_DATA.percentileApprox };
  }

  // ---------- П.1: динамика винрейта по танкам (импульс) ----------
  // snapshots: { 'YYYY-MM-DD': { tankId: { b, w, d } } } — суточные итоги
  // tanks/stats. КАЧЕСТВО: нужен снимок на/перед целевой датой И свежий
  // снимок; один снимок = нет динамики (нельзя выдумать «начало»).
  // Порог: дельта боёв >= minBattles (по умолч. 5) — иначе шум.
  function computeTankMomentum(snapshots, opts) {
    opts = opts || {};
    var daysList = opts.days || [7, 30];
    var minBattles = opts.minBattles || 5;
    var out = { available: false, windows: {}, note: '' };
    var dates = Object.keys(snapshots || {}).sort();
    if (dates.length < 2) {
      out.note =
        'Нужно минимум два суточных снимка танков — динамика начнёт копиться со дня установки. Снимков пока: ' +
        dates.length +
        '.';
      return out;
    }
    var latestDate = dates[dates.length - 1];
    var latest = snapshots[latestDate];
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
    daysList.forEach(function (days) {
      var baseDate = snapOnOrBefore(shift(latestDate, days));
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
      var base = snapshots[baseDate] || {};
      var rows = [];
      for (var id in latest) {
        if (!Object.prototype.hasOwnProperty.call(latest, id)) continue;
        var cur = latest[id] || {},
          prev = base[id] || { b: 0, w: 0, d: 0 };
        var db = (cur.b || 0) - (prev.b || 0);
        if (db < minBattles) continue; // мало боёв за период — шум, не показываем
        // 2.2.6: победы — не больше боёв периода, урон — не меньше 0
        // (устаревший потанковый снимок давал винрейт 300% и урон −1000 —
        // тот же класс, что tankJournalDays).
        var dw = Math.min(Math.max(0, (cur.w || 0) - (prev.w || 0)), db);
        var dd = Math.max(0, (cur.d || 0) - (prev.d || 0));
        var wrNow = pct2(cur.w || 0, cur.b || 0),
          wrBefore = pct2(prev.w || 0, prev.b || 0);
        rows.push({
          tankId: Number(id),
          battles: db,
          wins: dw,
          winrate: pct2(dw, db),
          avgDamage: Math.round(dd / db),
          winrateDelta: wrNow != null && wrBefore != null ? round(wrNow - wrBefore, 2) : null,
          avgDamageDelta:
            (prev.b || 0) > 0 ? Math.round(dd / db - (prev.d || 0) / (prev.b || 0)) : null,
        });
      }
      rows.sort(function (a, b) {
        return (
          (b.winrateDelta == null ? -999 : b.winrateDelta) -
          (a.winrateDelta == null ? -999 : a.winrateDelta)
        );
      });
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
    return out;
  }

  // ---------- П.3: карты и режимы — только из реплеев ----------
  // replays: записи ленты replay-feed { map, mode, result, damage }.
  // КАЧЕСТВО: винрейт показываем только при >= 3 боёв в группе; при 1–2
  // боях — только число боёв (винрейт 0/50/100% на 1 бое — враньё).
  function groupStats(list, keyFn) {
    // ПРЕНД-C7: Map — карты '__proto__'/'constructor' не ломают группировку.
    var g = new Map();
    (list || []).forEach(function (r) {
      if (!r) return;
      var k = String(keyFn(r) || '—');
      if (!g.has(k)) g.set(k, { name: k, battles: 0, wins: 0, damage: 0, damageBattles: 0 });
      var x = g.get(k);
      x.battles++;
      if (r.result === 'win') x.wins++;
      if (isNum(r.damage)) {
        x.damage += r.damage;
        x.damageBattles++;
      }
    });
    var rows = Array.from(g.values()).map(function (x) {
      return {
        name: x.name,
        battles: x.battles,
        wins: x.wins,
        winrate: x.battles >= 3 ? pct2(x.wins, x.battles) : null,
        // Бой без damage не разбавляет среднее нулём.
        avgDamage: x.damageBattles ? Math.round(x.damage / x.damageBattles) : null,
        damageBattles: x.damageBattles,
      };
    });
    rows.sort(function (a, b) {
      return b.battles - a.battles;
    });
    return rows;
  }
  function computeMapModeStats(replays) {
    var list = Array.isArray(replays) ? replays : [];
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
      maps: groupStats(list, function (r) {
        return r.map;
      }),
      modes: groupStats(list, function (r) {
        return r.mode;
      }),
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
    list.forEach(function (r) {
      if (!r || !Array.isArray(r.players) || !r.players.length) {
        unknown++;
        return;
      }
      var me = null;
      var wantId = accountId != null ? accountId : r.accountId;
      r.players.forEach(function (p) {
        // ПРЕНД-C7: accountId строка vs число — один и тот же игрок.
        if (p && wantId != null && String(p.accountId) === String(wantId)) me = p;
      });
      if (!me) {
        unknown++;
        return;
      }
      var mates = r.players.filter(function (p) {
        return (
          p &&
          p.team === me.team &&
          String(p.accountId) !== String(me.accountId) &&
          me.platoonId != null &&
          p.platoonId != null &&
          String(p.platoonId) === String(me.platoonId)
        );
      });
      var bucket = mates.length ? platoon : solo;
      bucket.battles++;
      if (r.result === 'win') bucket.wins++;
      if (isNum(r.damage)) {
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
      .filter(function (e) {
        return e && e.battles === 1 && (e.wins === 0 || e.wins === 1) && e.at;
      })
      .sort(function (a, b) {
        return new Date(a.at) - new Date(b.at);
      });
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
    singles.forEach(function (e) {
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
    var w10 = last10.filter(function (e) {
      return e.wins === 1;
    }).length;
    var d10Battles = last10.filter(function (e) {
      return isNum(e.damage);
    }).length;
    var d10 = last10.reduce(function (s, e) {
      return s + (isNum(e.damage) ? e.damage : 0);
    }, 0);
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
    var list = (Array.isArray(specs) ? specs : []).filter(function (s) {
      return s && s.tankId != null;
    });
    var rows = list.map(function (s) {
      var dpm =
        isNum(s.damage) && isNum(s.reload) && s.reload > 0 && !s.drum && !s.autoreloader
          ? round((s.damage / s.reload) * 60, 1)
          : null;
      return {
        tankId: s.tankId,
        name: s.name || 'Танк #' + s.tankId,
        tier: s.tier || null,
        hp: isNum(s.hp) ? Math.round(s.hp) : null, // точное HP, без округления до 10
        damage: isNum(s.damage) ? s.damage : null,
        penetration: isNum(s.penetration) ? s.penetration : null,
        reload: isNum(s.reload) ? s.reload : null,
        dpm: dpm,
        dpmNote:
          dpm == null
            ? s.drum
              ? 'Барабан — ДПМ не считается'
              : s.autoreloader
                ? 'Автоперезарядка — ДПМ не считается'
                : 'Нет данных об орудии'
            : '',
        speed: isNum(s.speed) ? s.speed : null,
        viewRange: isNum(s.viewRange) ? s.viewRange : null,
        price: isNum(s.price) ? s.price : null,
        drum: !!s.drum,
        autoreloader: !!s.autoreloader,
        creditCoefficient: null, // нет источника — честное null, см. NO_DATA.creditCoefficient
        // ПРЕНД-C7: источник не выдумывается — нет s.source, значит null.
        source: s.source || null,
      };
    });
    function best(field, higher, filterFn) {
      var vals = rows
        .filter(function (r) {
          return !filterFn || filterFn(r);
        })
        .map(function (r) {
          return r[field];
        })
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
        reload: best('reload', false, function (r) {
          return !r.drum && !r.autoreloader;
        }),
      },
      creditNote: NO_DATA.creditCoefficient,
    };
  }

  // ---------- П.7: Зал славы и рекорды по танкам ----------
  // КАЧЕСТВО: порог 50 боёв для винрейта и урона — топ по 5 боям это шум,
  // а не слава. Мастера — только mastery===4 (степень 4), как в игре.
  function computeHallOfFame(topTanks, masteryByTank) {
    var tanks = (Array.isArray(topTanks) ? topTanks : []).filter(function (t) {
      return t && t.battles > 0;
    });
    function topBy(field, minBattles, n) {
      return tanks
        .filter(function (t) {
          return t.battles >= minBattles && isNum(t[field]);
        })
        .sort(function (a, b) {
          return b[field] - a[field];
        })
        .slice(0, n || 5);
    }
    var masters = tanks
      .filter(function (t) {
        var m =
          masteryByTank && masteryByTank[String(t.tankId)] != null
            ? masteryByTank[String(t.tankId)]
            : t.mastery;
        return m === 4;
      })
      .sort(function (a, b) {
        return b.battles - a.battles;
      });
    var byWinrate = topBy('winrate', 50);
    var byDamage = topBy('avgDamage', 50);
    var byBattles = tanks
      .slice()
      .sort(function (a, b) {
        return b.battles - a.battles;
      })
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
    var byName = {};
    (Array.isArray(history) ? history : []).forEach(function (e) {
      if (!e || e.battles !== 1 || !e.tank) return;
      var r =
        byName[e.tank] ||
        (byName[e.tank] = {
          tank: e.tank,
          maxDamage: null,
          maxFrags: null,
          maxXp: null,
          battles: 0,
        });
      r.battles++;
      if (isNum(e.damage) && (r.maxDamage == null || e.damage > r.maxDamage))
        r.maxDamage = e.damage;
      if (isNum(e.frags) && (r.maxFrags == null || e.frags > r.maxFrags)) r.maxFrags = e.frags;
      if (isNum(e.xp) && (r.maxXp == null || e.xp > r.maxXp)) r.maxXp = e.xp;
    });
    var bestDay = {};
    Object.keys(journalDays || {}).forEach(function (date) {
      (journalDays[date] || []).forEach(function (row) {
        if (!row || !row.name) return;
        var cur = bestDay[row.name];
        if (!cur || (row.avgDamage || 0) > (cur.avgDamage || 0))
          bestDay[row.name] = { date: date, battles: row.battles, avgDamage: row.avgDamage };
      });
    });
    var rows = Object.keys(byName)
      .map(function (k) {
        var r = byName[k];
        r.bestDay = bestDay[k] || null;
        return r;
      })
      .sort(function (a, b) {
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
    var gameDayFn =
      typeof input.gameDayFn === 'function'
        ? input.gameDayFn
        : function (ms) {
            return new Date(ms).toISOString().slice(0, 10);
          };
    var todayStr = input.todayStr || gameDayFn(Date.now());
    var daysMap = {};
    (Array.isArray(input.battleHistory) ? input.battleHistory : []).forEach(function (e) {
      if (!e || !e.at) return;
      var d = gameDayFn(new Date(e.at).getTime());
      var day =
        daysMap[d] ||
        (daysMap[d] = { date: d, battles: 0, wins: 0, damage: 0, tanks: [], source: 'history' });
      day.battles += e.battles || 0;
      day.wins += e.wins || 0;
      day.damage += e.damage || 0;
    });
    // Потанковые строки дня — из журнала танков (снапшоты); сегодня —
    // живые танки сессии, если они есть.
    Object.keys(input.journalDays || {}).forEach(function (date) {
      var rows = input.journalDays[date] || [];
      if (!rows.length) return;
      var day =
        daysMap[date] ||
        (daysMap[date] = {
          date: date,
          battles: 0,
          wins: 0,
          damage: 0,
          tanks: [],
          source: 'snapshots',
        });
      day.tanks = rows.map(function (r) {
        return {
          tankId: r.tankId,
          name: r.name,
          battles: r.battles,
          wins: r.wins || 0,
          winrate: r.winrate,
          damage: r.damage || 0,
          avgDamage: r.avgDamage || null,
        };
      });
      if (!day.battles) {
        day.battles = rows.reduce(function (s, r) {
          return s + (r.battles || 0);
        }, 0);
        day.wins = rows.reduce(function (s, r) {
          return s + (r.wins || 0);
        }, 0);
        day.damage = rows.reduce(function (s, r) {
          return s + (r.damage || 0);
        }, 0);
      }
    });
    if (
      input.sessionTanksToday &&
      Array.isArray(input.sessionTanksToday.rows) &&
      input.sessionTanksToday.rows.length
    ) {
      var t =
        daysMap[todayStr] ||
        (daysMap[todayStr] = {
          date: todayStr,
          battles: 0,
          wins: 0,
          damage: 0,
          tanks: [],
          source: 'live',
        });
      t.tanks = input.sessionTanksToday.rows
        .filter(function (r) {
          return r && r.battles >= 1;
        })
        .map(function (r) {
          return {
            tankId: r.tankId,
            name: r.name,
            battles: r.battles,
            wins: r.wins || 0,
            winrate: r.winrate,
            damage: r.damage || 0,
            avgDamage: r.avgDamage || null,
          };
        });
    }
    var all = Object.keys(daysMap)
      .sort()
      .map(function (d) {
        var day = daysMap[d];
        // 2.2.6: победы дня — не больше боёв дня, урон — не меньше 0
        // (старая запись журнала с k=1, w=2 давала винрейт дня 200% —
        // запись чинится с 05:47, но старые записи в хранилище остались).
        day.wins = Math.min(Math.max(0, day.wins || 0), day.battles || 0);
        day.damage = Math.max(0, day.damage || 0);
        day.winrate = day.battles ? pct2(day.wins, day.battles) : null;
        day.avgDamage = day.battles ? Math.round(day.damage / day.battles) : null;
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
      filtered = all.filter(function (d) {
        return d.date === todayStr;
      });
    else if (period === '30' || period === '60' || period === '90') {
      var n = Number(period);
      // Период режется от СЕГОДНЯ, а не от последнего боя: старью
      // нельзя называться «последние 30 дней».
      var cd = new Date(todayStr + 'T12:00:00Z');
      cd.setUTCDate(cd.getUTCDate() - (n - 1));
      var from = cd.toISOString().slice(0, 10);
      filtered = all.filter(function (d) {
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
      return { battles: arr, count: arr.length, error: null };
    } catch (e) {
      return { battles: [], count: 0, error: 'parse-error' };
    }
  }

  // ---------- Агрегатор для getState() сайта и приложения ----------
  function computeGameFeatures(input) {
    input = input || {};
    var feed = input.replayBattles || [];
    return {
      momentum: computeTankMomentum(input.tankSnapshots || {}),
      percentile: percentileForTanks(input.playerTanks || {}, input.averagesByTank || null),
      mapsModes: computeMapModeStats(feed),
      platoon: computePlatoonSplit(feed, input.accountId),
      streaks: computeStreaks(input.battleHistory || [], input.careerAvgDamage),
      hallOfFame: computeHallOfFame(input.topTanks || [], input.masteryByTank || {}),
      tankRecords: computeTankRecords(input.battleHistory || [], input.journalDays || {}),
      dailyLog: computeDailySessionsLog({
        battleHistory: input.battleHistory || [],
        journalDays: input.journalDays || {},
        sessionTanksToday: input.sessionTanksToday || null,
        period: input.logPeriod || '30',
        gameDayFn: input.gameDayFn,
        todayStr: input.todayStr,
      }),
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
