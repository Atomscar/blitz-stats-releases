// Blitz Stats — P1-фичи (поток 5), общий модуль для сайта и .exe.
// UMD: браузер (window.P1Features) + Node (module.exports). Без
// зависимостей, без сети, без DOM (HTML-строители возвращают строки).
// Только честные вычисления из данных, которые уже есть в приложении:
// если данных нет — функция возвращает {available:false, note} или
// null, и никогда не подставляет выдуманные цифры.
//
// Источники данных (проверено 10.12.2026):
// - WN8 — ТОЛЬКО по BlitzKit averages.pb (713 танков, expected
//   2026-07-31, все 713 id есть в таблице танков Blitz 11.22, 0
//   посторонних). Таблица wot-news 2026-12-08 — это PC WoT (XVM):
//   САУ, Швеция, Чехия, Польша, Италия — её использовать НЕЛЬЗЯ
//   (доказательство: github-ops13/fresh-info-a/docs/WN8-EVIDENCE.md).
//   Формула WN8 — как у BlitzKit (calculateWN8). В комплекте —
//   blitzkit-averages.json (сжатая копия averages.pb, дата/источник
//   внутри); живой файл — https://blitz-stats.pages.dev/assets/averages.pb
//   (публичный, CORS *). Без spotted формула неполна — null, не 0.
// - ТТХ — tank-specs.js (файлы игры BlitzKit 11.22, 742 танка):
//   базовые значения без бонусов экипажа/оборудования.
// - Кредиты/бой — ТОЛЬКО из реплеев .wotbreplay (поле credits в
//   результатах боя). В API кредитного коэффициента нет нигде —
//   в сравнении ставится «нет данных», а не выдумка.
// - Карты/режимы/взвод — ТОЛЬКО из реплеев (см. game-features.js).
// - Периоды 7/30/90/365 — только из своих снимков (API их не отдаёт).
//
// Версия модуля: 1.0.0 (10.12.2026).
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.P1Features = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  // BOM (Блокнот) не ломает JSON-импорт: JSON.parse срезает ведущий BOM.
  if (!JSON.parse.__blitzBomSafe) {
    var origParse = JSON.parse;
    var bomSafeParse = (text, reviver) =>
      origParse(typeof text === 'string' ? text.replace(/^\ufeff/, '') : text, reviver);
    bomSafeParse.__blitzBomSafe = true;
    JSON.parse = bomSafeParse;
  }

  var WN8_SOURCE = 'Эталонные значения (средние по серверу)';
  var WN8_SOURCE_URL = 'https://blitz-stats.pages.dev/assets/averages.pb';
  var WOTNEWS_REJECTED =
    'Таблица wot-news 2026-12-08 — это PC-версия игры, а не Blitz: в ней САУ, Швеция, Чехия, Польша, Италия. Считать по ней WN8 для Blitz — выдумка, поэтому она не используется. WN8 считается только по эталонным значениям (713 танков Blitz, expected 2026-07-31).';
  var LESTA_NOTE =
    'Регион RU пока не поддерживается: официальный API работает только для EU/NA/ASIA, а для RU нет публичного доступа. Выбор региона RU недоступен — это честное ограничение, а не баг.';
  var SLOGAN = 'Твоя статистика — рядом с игрой, с разбором после каждого боя';
  var CREDIT_NOTE =
    'Кредитный коэффициент танка нигде не публикуется. Прибыльность считается только из ваших реплеев (кредиты за бой) — без реплеев честное «нет данных».';

  function isNum(v) {
    return typeof v === 'number' && isFinite(v);
  }
  function round(v, d) {
    var m = 10 ** (d == null ? 2 : d);
    return Math.round(v * m) / m;
  }
  function pct2(wins, battles) {
    // Невозможное (wins>battles, мусор) — null «—», как в приложении,
    // не 120% и не clamp.
    if (!isNum(wins) || !isNum(battles) || battles <= 0 || wins < 0 || wins > battles) return null;
    return round((100 * wins) / battles, 2);
  }
  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }
  // Экранирование для HTML-строк (SVG/title/text): данные снимков и
  // импортированных файлов — недоверенные (ПРЕНД-C4, XSS evolutionSvg).
  function escHtml(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  function numOr0(v) {
    return isNum(v) ? v : 0;
  }
  // AV-230: невозможное/неизвестное — null («—»), не 0 и не clamp.
  function numIn(v, lo, hi) {
    return isNum(v) && v >= lo && v <= hi ? v : null;
  }
  function pctOrNull(v) {
    return numIn(v, 0, 100);
  }
  function isValidDateStr(d) {
    if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
    var dt = new Date(d + 'T12:00:00Z');
    return isFinite(dt.getTime()) && dt.toISOString().slice(0, 10) === d;
  }
  function own(obj, key) {
    return obj != null && Object.hasOwn(obj, key) ? obj[key] : undefined;
  }

  function normalCdf(z) {
    var t = 1 / (1 + 0.2316419 * Math.abs(z));
    var d = 0.3989423 * Math.exp((-z * z) / 2);
    var p =
      d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
    if (z > 0) p = 1 - p;
    return p;
  }

  // ---------- Protobuf (минимальный, Uint8Array — работает в браузере) ----------
  // Нужен только для averages.pb: AverageDefinitions { map averages=1,
  // uint64 time=3 }, Entry { mu=1, sigma=2, samples=4 }, AllStats —
  // float32 поля 1..18 (см. AVG_STAT_NAMES).
  function pbVarint(buf, i) {
    var r = 0,
      s = 0;
    while (i < buf.length) {
      var b = buf[i];
      i++;
      r += (b & 0x7f) * 2 ** s;
      if (!(b & 0x80)) return [r, i];
      s += 7;
      if (s > 56) throw new Error('averages.pb: слишком длинный varint');
    }
    throw new Error('averages.pb: оборванный varint');
  }
  function pbFields(buf) {
    var out = [],
      i = 0;
    var dv =
      buf instanceof DataView ? buf : new DataView(buf.buffer, buf.byteOffset || 0, buf.byteLength);
    while (i < buf.length) {
      var tv = pbVarint(buf, i);
      i = tv[1];
      var tag = tv[0],
        fn = Math.floor(tag / 8),
        wt = tag % 8;
      if (wt === 0) {
        var v = pbVarint(buf, i);
        i = v[1];
        out.push([fn, wt, v[0]]);
      } else if (wt === 5) {
        if (i + 4 > buf.length) throw new Error('averages.pb: оборванный float32');
        out.push([fn, wt, dv.getFloat32(i, true)]);
        i += 4;
      } else if (wt === 1) {
        if (i + 8 > buf.length) throw new Error('averages.pb: оборванный float64');
        out.push([fn, wt, dv.getFloat64(i, true)]);
        i += 8;
      } else if (wt === 2) {
        var l = pbVarint(buf, i);
        i = l[1];
        if (l[0] < 0 || i + l[0] > buf.length)
          throw new Error('averages.pb: оборванное поле переменной длины');
        out.push([fn, wt, buf.slice ? buf.slice(i, i + l[0]) : buf.subarray(i, i + l[0])]);
        i += l[0];
      } else throw new Error('averages.pb: неизвестный wire type ' + wt);
    }
    return out;
  }
  function pbGet(fields, fn, dflt) {
    for (var i = 0; i < fields.length; i++) if (fields[i][0] === fn) return fields[i][2];
    return dflt;
  }
  function pbGetAll(fields, fn) {
    var r = [];
    for (var i = 0; i < fields.length; i++) if (fields[i][0] === fn) r.push(fields[i][2]);
    return r;
  }
  var AVG_STAT_NAMES = {
    1: 'battles',
    2: 'capture_points',
    3: 'damage_dealt',
    4: 'damage_received',
    5: 'dropped_capture_points',
    6: 'frags',
    7: 'frags8p',
    8: 'hits',
    9: 'losses',
    10: 'max_frags',
    11: 'max_xp',
    12: 'shots',
    13: 'spotted',
    14: 'survived_battles',
    15: 'win_and_survived',
    16: 'wins',
    17: 'xp',
    18: 'battle_life_time',
  };
  function decodeAvgAllStats(buf) {
    var o = {};
    var fs = pbFields(buf);
    for (var i = 0; i < fs.length; i++) {
      var n = AVG_STAT_NAMES[fs[i][0]];
      if (n) o[n] = fs[i][2];
    }
    return o;
  }
  // bytes: Uint8Array/ArrayBuffer. Возврат: {time (ms), tanks:{id:{mu,sigma,samplesTotal}}}.
  function decodeAveragesPb(bytes) {
    var buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    var top = pbFields(buf);
    var timeRaw = pbGet(top, 3, 0);
    var time = timeRaw > 1e12 ? timeRaw : timeRaw * 1000;
    var tanks = {};
    var entries = pbGetAll(top, 1);
    for (var e = 0; e < entries.length; e++) {
      var kv = pbFields(entries[e]);
      var key = pbGet(kv, 1, null);
      var val = pbGet(kv, 2, null);
      if (key == null || !val) continue;
      var ef = pbFields(val);
      var muBuf = pbGet(ef, 1, null),
        sgBuf = pbGet(ef, 2, null),
        smBuf = pbGet(ef, 4, null);
      var samples = smBuf ? pbFields(smBuf) : [];
      tanks[String(key)] = {
        mu: muBuf ? decodeAvgAllStats(muBuf) : {},
        sigma: sgBuf ? decodeAvgAllStats(sgBuf) : {},
        samplesTotal: smBuf ? pbGet(samples, 7, 0) || 0 : 0,
      };
    }
    return { time: time, tanks: tanks };
  }
  // Нормализованная форма из комплектного blitzkit-averages.json
  // ({time, data:{id:{mu:{b,d,w,s,f,c,x,v,h,t}, sg:{d,w}}}}).
  function averagesFromJson(doc) {
    if (!doc || !doc.data || typeof doc.data !== 'object' || Array.isArray(doc.data))
      return { ok: false, time: null, tanks: {}, error: 'нет данных averages' };
    var tanks = {};
    Object.keys(doc.data).forEach((id) => {
      var e = doc.data[id] && typeof doc.data[id] === 'object' ? doc.data[id] : {};
      var m = e.mu || {},
        g = e.sg || {};
      tanks[String(id)] = {
        mu: {
          battles: m.b,
          damage_dealt: m.d,
          wins: m.w,
          spotted: m.s,
          frags: m.f,
          dropped_capture_points: m.c,
          xp: m.x,
          survived_battles: m.v,
          hits: m.h,
          shots: m.t,
        },
        sigma: { damage_dealt: g.d, wins: g.w },
        samplesTotal: null,
      };
    });
    var timeMs = doc.time != null ? new Date(doc.time).getTime() : NaN;
    return {
      ok: true,
      time: isFinite(timeMs) ? timeMs : null,
      source: doc.source || WN8_SOURCE,
      tanks: tanks,
    };
  }
  // Ожидаемые значения «за бой» из mu (сумм среднего игрока).
  function expectedPerBattle(mu) {
    if (!mu || !isNum(mu.battles) || !(mu.battles > 0)) return null;
    var b = mu.battles;
    // ПРЕНД-C4: отсутствующее/NaN поле — null, а не NaN и не выдуманный 0.
    function per(v) {
      return isNum(v) && v >= 0 ? v / b : null;
    }
    function perPct(v) {
      return isNum(v) && v >= 0 && v <= b ? (100 * v) / b : null;
    }
    return {
      damage: per(mu.damage_dealt),
      winrate: perPct(mu.wins),
      frags: per(mu.frags),
      spotted: per(mu.spotted),
      dropped: per(mu.dropped_capture_points),
      xp: per(mu.xp),
      survived: perPct(mu.survived_battles),
      accuracy:
        isNum(mu.shots) && mu.shots > 0 && isNum(mu.hits) && mu.hits >= 0 && mu.hits <= mu.shots
          ? (100 * mu.hits) / mu.shots
          : null,
    };
  }

  // ---------- WN8 (формула BlitzKit, дословно) ----------
  var WN8_SCALE = [
    [2900, 'Супер-единорог'],
    [2450, 'Единорог'],
    [2000, 'Отлично'],
    [1600, 'Очень хорошо'],
    [1200, 'Хорошо'],
    [900, 'Выше среднего'],
    [650, 'Средне'],
    [450, 'Ниже среднего'],
    [300, 'Плохо'],
    [0, 'Очень плохо'],
  ];
  function wn8Label(v) {
    if (v == null || isNaN(v)) return null;
    for (var i = 0; i < WN8_SCALE.length; i++) if (v >= WN8_SCALE[i][0]) return WN8_SCALE[i][1];
    return 'Очень плохо';
  }
  // expected, average — СУММАРНЫЕ значения {damage_dealt, battles,
  // spotted, frags, dropped_capture_points, wins}.
  function calculateWN8(expected, average) {
    if (!expected || !average) return null;
    // ПРЕНД-C4: любое отсутствующее/NaN поле — честный null, не NaN WN8.
    var fields = ['battles', 'damage_dealt', 'spotted', 'frags', 'dropped_capture_points', 'wins'];
    for (var fi = 0; fi < fields.length; fi++) {
      if (!isNum(expected[fields[fi]]) || !isNum(average[fields[fi]])) return null;
    }
    var b = average.battles,
      eb = expected.battles;
    if (!(b > 0) || !(eb > 0)) return null;
    // AV23: wins>battles / отрицательные суммы — невозможные данные,
    // честный null, а не завышенный WN8.
    if (
      expected.wins < 0 ||
      expected.wins > eb ||
      average.wins < 0 ||
      average.wins > b ||
      expected.damage_dealt < 0 ||
      average.damage_dealt < 0 ||
      expected.spotted < 0 ||
      average.spotted < 0 ||
      expected.frags < 0 ||
      average.frags < 0 ||
      expected.dropped_capture_points < 0 ||
      average.dropped_capture_points < 0
    )
      return null;
    var avgDmg = average.damage_dealt / b,
      avgSpot = average.spotted / b,
      avgFrag = average.frags / b,
      avgDef = average.dropped_capture_points / b,
      avgWinRate = average.wins / b;
    var expDmg = expected.damage_dealt / eb,
      expSpot = expected.spotted / eb,
      expFrag = expected.frags / eb,
      expDef = expected.dropped_capture_points / eb,
      expWinRate = expected.wins / eb;
    if (!(expDmg > 0) || !(expSpot > 0) || !(expFrag > 0) || !(expDef > 0) || !(expWinRate > 0))
      return null;
    if (![avgDmg, avgSpot, avgFrag, avgDef, avgWinRate].every(isNum)) return null;
    var rDAMAGE = avgDmg / expDmg,
      rSPOT = avgSpot / expSpot,
      rFRAG = avgFrag / expFrag,
      rDEF = avgDef / expDef,
      rWIN = avgWinRate / expWinRate;
    var rWINc = Math.max(0, (rWIN - 0.71) / (1 - 0.71));
    var rDAMAGEc = Math.max(0, (rDAMAGE - 0.22) / (1 - 0.22));
    var rFRAGc = Math.max(0, Math.min(rDAMAGEc + 0.2, (rFRAG - 0.12) / (1 - 0.12)));
    var rSPOTc = Math.max(0, Math.min(rDAMAGEc + 0.1, (rSPOT - 0.38) / (1 - 0.38)));
    var rDEFc = Math.max(0, Math.min(rDAMAGEc + 0.1, (rDEF - 0.1) / (1 - 0.1)));
    return (
      980 * rDAMAGEc +
      210 * rDAMAGEc * rFRAGc +
      155 * rFRAGc * rSPOTc +
      75 * rDEFc * rFRAGc +
      145 * Math.min(1.8, rWINc)
    );
  }
  // tank: суммарная статистика танка {battles, wins, damage, spotted,
  // frags, droppedCapture}. Без spotted формула неполна — null.
  function wn8ForTank(tank, avg) {
    if (!avg || !avg.mu) return { wn8: null, reason: 'нет ожидаемых значений для этого танка' };
    if (!(avg.mu.battles > 0))
      return { wn8: null, reason: 'нет ожидаемых значений для этого танка' };
    if (tank == null || !(tank.battles > 0)) return { wn8: null, reason: 'нет боёв на танке' };
    if (!isNum(tank.spotted))
      return {
        wn8: null,
        reason: 'нет данных о засветах — WN8 не считается, цифра не выдумывается',
      };
    if (!isNum(tank.damage))
      return { wn8: null, reason: 'нет данных об уроне танка — WN8 не считается' };
    var v = calculateWN8(avg.mu, {
      damage_dealt: tank.damage,
      battles: tank.battles,
      spotted: tank.spotted,
      frags: numOr0(tank.frags),
      dropped_capture_points: numOr0(tank.droppedCapture),
      wins: numOr0(tank.wins),
    });
    if (v == null) return { wn8: null, reason: 'неполные эталонные значения для этого танка' };
    return { wn8: Math.round(v), label: wn8Label(v) };
  }
  // Общий WN8: суммируем игрока и ожидаемые значения по всем танкам
  // (ожидаемые масштабируются на число боёв игрока на танке), затем
  // одна формула — так считает сам BlitzKit.
  function wn8Overall(playerTanks, averages) {
    var tanks = Array.isArray(playerTanks) ? playerTanks : [];
    var pl = {
      damage_dealt: 0,
      battles: 0,
      spotted: 0,
      frags: 0,
      dropped_capture_points: 0,
      wins: 0,
    };
    var ex = {
      damage_dealt: 0,
      battles: 0,
      spotted: 0,
      frags: 0,
      dropped_capture_points: 0,
      wins: 0,
    };
    var used = 0,
      missingSpotted = 0,
      noAvg = 0,
      totalBattles = 0;
    tanks.forEach((t) => {
      if (!t || !isNum(t.battles) || !(t.battles > 0)) return;
      totalBattles += t.battles;
      var avg = averages && averages.tanks ? averages.tanks[String(t.tankId)] : null;
      if (!avg || !avg.mu || !(avg.mu.battles > 0)) {
        noAvg++;
        return;
      }
      // AV24: неполный эталон (нет полей mu) — танк без эталона, а не
      // NaN-суммы и тихое wn8=null при coverage 100%.
      var muFields = ['damage_dealt', 'spotted', 'frags', 'dropped_capture_points', 'wins'];
      var muOk = muFields.every((f) => isNum(avg.mu[f]) && avg.mu[f] >= 0);
      if (!muOk || avg.mu.wins > avg.mu.battles) {
        noAvg++;
        return;
      }
      if (
        !isNum(t.spotted) ||
        t.spotted < 0 ||
        !isNum(t.damage) ||
        t.damage < 0 ||
        (isNum(t.wins) && (t.wins < 0 || t.wins > t.battles))
      ) {
        missingSpotted++;
        return;
      }
      var k = t.battles / avg.mu.battles;
      pl.damage_dealt += t.damage;
      pl.battles += t.battles;
      pl.spotted += t.spotted;
      pl.frags += numOr0(t.frags);
      pl.dropped_capture_points += numOr0(t.droppedCapture);
      pl.wins += numOr0(t.wins);
      ex.damage_dealt += avg.mu.damage_dealt * k;
      ex.battles += t.battles;
      ex.spotted += avg.mu.spotted * k;
      ex.frags += avg.mu.frags * k;
      ex.dropped_capture_points += avg.mu.dropped_capture_points * k;
      ex.wins += avg.mu.wins * k;
      used++;
    });
    // ПРЕНД-C4: покрытие всегда в процентах — WN8 по 10 боям из 10010
    // нельзя звать «общим» без этой цифры рядом.
    var coveragePct = totalBattles > 0 ? round((100 * pl.battles) / totalBattles, 1) : 0;
    if (!used)
      return {
        wn8: null,
        label: null,
        usedTanks: 0,
        coverageBattles: 0,
        totalBattles: totalBattles,
        coveragePct: 0,
        reason: noAvg
          ? 'нет эталонных значений'
          : 'нет данных о засветах по танкам — WN8 не считается',
      };
    var v = calculateWN8(ex, pl);
    return {
      wn8: v == null ? null : Math.round(v),
      reason: v == null ? 'неполные или невозможные эталонные значения — WN8 не считается' : null,
      label: wn8Label(v),
      usedTanks: used,
      coverageBattles: pl.battles,
      totalBattles: totalBattles,
      coveragePct: coveragePct,
      skippedNoAvg: noAvg,
      skippedNoSpotted: missingSpotted,
      note:
        coveragePct < 100
          ? 'WN8 посчитан по ' +
            pl.battles +
            ' боям из ' +
            totalBattles +
            ' (' +
            coveragePct +
            '% покрытия) — остальные танки без эталона или засветов.'
          : '',
    };
  }
  // Процентиль «ты vs средний» — нормальное приближение по mu/sigma
  // BlitzKit; честно подписано как приближение. Минимум 10 боёв.
  function percentileApprox(playerAvg, expAvg, sigma, battles) {
    if (!isNum(playerAvg) || !isNum(expAvg) || !isNum(sigma) || sigma <= 0) return null;
    if (!(battles >= 10)) return null;
    var z = (playerAvg - expAvg) / sigma;
    return { z: round(z, 2), percentile: Math.round(normalCdf(z) * 100), approx: true };
  }
  // Ранговые полосы под характеристикой танка (п.77): значение игрока,
  // среднее, sigma → z, процентиль, подпись полосы.
  function rankBar(playerAvg, expAvg, sigma, battles) {
    var p = percentileApprox(playerAvg, expAvg, sigma, battles);
    if (!p)
      return {
        available: false,
        reason:
          battles < 10
            ? 'меньше 10 боёв — полоса не считается (шум)'
            : 'нет эталонных значений для этого танка',
      };
    var band =
      p.percentile >= 90
        ? 'Топ-10% игроков'
        : p.percentile >= 75
          ? 'Выше 75% игроков'
          : p.percentile >= 50
            ? 'Выше среднего'
            : p.percentile >= 25
              ? 'Ниже среднего'
              : 'Нижняя четверть';
    return {
      available: true,
      z: p.z,
      percentile: p.percentile,
      band: band,
      approx: true,
      note: 'Процентиль — приближение: публикуется среднее и разброс, но не само распределение.',
    };
  }
  // Строка «средний игрок на этом танке делает X» (п.304).
  function averagePlayerRow(tankId, averages) {
    var avg = averages && averages.tanks ? averages.tanks[String(tankId)] : null;
    if (!avg || !avg.mu)
      return { available: false, reason: 'нет эталонных значений для этого танка' };
    var e = expectedPerBattle(avg.mu);
    if (!e || e.damage == null || e.winrate == null)
      return { available: false, reason: 'неполные эталонные значения для этого танка' };
    return {
      available: true,
      expDamage: Math.round(e.damage),
      expWinrate: round(e.winrate, 2),
      expFrags: e.frags == null ? null : round(e.frags, 2),
      expSpotted: e.spotted == null ? null : round(e.spotted, 2),
      expXp: e.xp == null ? null : Math.round(e.xp),
      source:
        WN8_SOURCE +
        ', expected ' +
        (isNum(averages.time) && isFinite(new Date(averages.time).getTime())
          ? new Date(averages.time).toISOString().slice(0, 10)
          : '—'),
    };
  }

  // ---------- Эволюция WR/WN8 и overall-tracker (п.65) ----------
  // snapshots: {date: {battles, wins, damage, winrate, avgDamage, wn8?}}.
  // Точка — только за день, когда были бои (дельта боёв > 0).
  function evolutionFromSnapshots(snapshots) {
    var dates = Object.keys(snapshots || {})
      .filter(isValidDateStr)
      .sort();
    var points = [];
    var prev = null;
    dates.forEach((d) => {
      var s = snapshots[d];
      if (!s || typeof s !== 'object' || Array.isArray(s)) return;
      if (!isNum(s.battles) || s.battles < 0) return;
      if (prev) {
        var db = (s.battles || 0) - (prev.battles || 0);
        if (db > 0) {
          // 2.2.6: победы дня — не больше боёв дня, урон — не меньше 0
          // (устаревший снимок давал винрейт дня 990% — тот же класс,
          // что snapshotDelta/historyChartData).
          var dw = Math.min(Math.max(0, (s.wins || 0) - (prev.wins || 0)), db);
          var dd = Math.max(0, (s.damage || 0) - (prev.damage || 0));
          points.push({
            date: d,
            battles: db,
            wins: dw,
            winrate: pct2(dw, db),
            avgDamage: Math.round(dd / db),
            cumBattles: s.battles || 0,
            cumWinrate:
              pctOrNull(s.winrate) != null
                ? s.winrate
                : pct2(isNum(s.wins) ? s.wins : null, s.battles || 0),
            cumAvgDamage:
              numIn(s.avgDamage, 0, 20000) != null
                ? s.avgDamage
                : s.battles > 0 && isNum(s.damage) && s.damage >= 0
                  ? numIn(Math.round(s.damage / s.battles), 0, 20000)
                  : null,
            wn8: numIn(s.wn8, 0, 10000),
          });
        }
      }
      prev = s;
    });
    if (points.length < 1)
      return {
        available: false,
        points: points,
        note:
          'Нужен минимум один снимок с боями — график начнёт копиться со дня установки. Дней с боями пока: ' +
          points.length +
          '.',
      };
    var first = points[0],
      last = points[points.length - 1];
    return {
      available: true,
      points: points,
      tracker: {
        from: first.date,
        to: last.date,
        days: points.length,
        battles: points.reduce((s, p) => s + p.battles, 0),
        winrateDelta:
          last.cumWinrate != null && first.cumWinrate != null
            ? round(last.cumWinrate - first.cumWinrate, 2)
            : null,
        avgDamageDelta:
          last.cumAvgDamage != null && first.cumAvgDamage != null
            ? last.cumAvgDamage - first.cumAvgDamage
            : null,
      },
      note: 'Точки — только дни, когда были бои. Карьера за всё время — из первого и последнего снимков.',
    };
  }
  // SVG-график эволюции (винрейт и средний урон по дням из snapshots).
  function evolutionSvg(points, opts) {
    opts = opts || {};
    // ПAA1-230: вызывающий на сайте передавал весь ev {available,
    // points, tracker} — принимаем и объект, и массив точек.
    if (points && !Array.isArray(points) && Array.isArray(points.points)) {
      if (points.available === false)
        return '<div class="hint" style="margin-top:6px">Нет данных — история копится.</div>';
      points = points.points;
    }
    if (!Array.isArray(points)) points = [];
    // ПГ: единый график динамики — Charts228 (0/1/2 точки, разрывы,
    // ось/сетка). В .exe модуль загружен перед p1-features; без него
    // (сайт/Node) — честный компактный текст вместо пустого поля.
    var charts =
      typeof Charts228 !== 'undefined'
        ? Charts228
        : typeof globalThis !== 'undefined'
          ? globalThis.Charts228
          : null;
    if (charts && charts.seriesChartHtml) {
      return charts.seriesChartHtml(points || [], {
        metric: opts.key === 'avgDamage' ? 'avgDamage' : 'winrate',
        title: 'График эволюции по дням',
      });
    }
    if (!points || !points.length) {
      return '<div class="hint" style="margin-top:6px">Нет данных — история копится.</div>';
    }
    if (points.length < 2) {
      return '<div class="hint" style="margin-top:6px">История копится — пока один день с боями; линия появится со вторым днём.</div>';
    }
    var key = opts.key === 'avgDamage' ? 'avgDamage' : 'winrate';
    var isPct = key === 'winrate';
    // ПAA3-230: невозможное значение (150%/-50%/null) — разрыв и
    // «—», а не точка за полем 520x170 и не «150%» в title.
    var validVal = (p) => {
      var v = p ? p[key] : null;
      return isNum(v) && (isPct ? v >= 0 && v <= 100 : v >= 0 && v <= 1e9) ? v : null;
    };
    var W = 520,
      H = 170,
      PL = 38,
      PR = 10,
      PT = 16,
      PB = 24;
    var vals = points.map(validVal).filter(isNum);
    if (!vals.length)
      return '<div class="hint" style="margin-top:6px">Нет данных — история копится.</div>';
    var pad = isPct ? 2 : 50,
      spanMin = isPct ? 10 : 200;
    var lo = Math.min.apply(null, vals),
      hi = Math.max.apply(null, vals);
    if (hi - lo < spanMin) {
      var mid = (hi + lo) / 2;
      lo = Math.max(0, mid - spanMin / 2);
      hi = mid + spanMin / 2;
    }
    lo = Math.max(0, Math.floor(lo - pad));
    hi = isPct ? Math.min(100, Math.ceil(hi + pad)) : Math.ceil(hi + pad);
    if (hi <= lo) {
      hi = isPct ? Math.min(100, lo + spanMin) : lo + spanMin;
      if (hi <= lo) lo = Math.max(0, hi - spanMin);
    }
    var xs = (i) =>
      PL + (points.length === 1 ? (W - PL - PR) / 2 : (i * (W - PL - PR)) / (points.length - 1));
    var ys = (v) => PT + (1 - (v - lo) / (hi - lo || 1)) * (H - PT - PB);
    // ПРЕНД-C4: null/NaN-точка — разрыв линии, а не линия через ys(null)
    // и не title «null%».
    var line = '';
    var penDown = false;
    points.forEach((p, i) => {
      var v = validVal(p);
      if (v == null) {
        penDown = false;
        return;
      }
      line +=
        (penDown ? ' L' : (line ? ' ' : '') + 'M') + xs(i).toFixed(1) + ',' + ys(v).toFixed(1);
      penDown = true;
    });
    var step = points.length > 12 ? 3 : points.length > 7 ? 2 : 1;
    var fd = (d) => {
      var q = String(d || '').split('-');
      return q.length === 3 ? q[2] + '.' + q[1] : String(d || '');
    };
    return (
      '<svg viewBox="0 0 ' +
      W +
      ' ' +
      H +
      '" style="width:100%;height:auto;display:block" role="img" aria-label="График эволюции">' +
      '<path d="' +
      line +
      '" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>' +
      points
        .map((p, i) => {
          var v = validVal(p);
          if (v == null) return '';
          return (
            '<circle cx="' +
            xs(i).toFixed(1) +
            '" cy="' +
            ys(v).toFixed(1) +
            '" r="4" fill="var(--accent)" stroke="#0f141c" stroke-width="1.5"><title>' +
            escHtml(fd(p.date)) +
            ': ' +
            escHtml(isPct ? v.toFixed(2).replace('.', ',') + '%' : Math.round(v)) +
            ' · ' +
            escHtml(Number.isInteger(p.battles) && p.battles >= 0 ? p.battles : '—') +
            ' боёв</title></circle>'
          );
        })
        .join('') +
      points
        .map((p, i) =>
          i % step === 0 && p
            ? '<text x="' +
              xs(i).toFixed(1) +
              '" y="' +
              (H - 8) +
              '" text-anchor="middle" font-size="10" fill="#8b98a8">' +
              escHtml(fd(p.date)) +
              '</text>'
            : '',
        )
        .join('') +
      '</svg>'
    );
  }

  // ---------- Клан (п.66) ----------
  // memberCareers: [{account_id, nickname, battles, wins, damage, ...}].
  function clanAverages(memberCareers) {
    var seenMembers = new Set();
    var list = (Array.isArray(memberCareers) ? memberCareers : []).filter((m) => {
      if (!m || !isNum(m.battles) || m.battles <= 0 || m.battles > 1000000) return false;
      var key =
        m.account_id != null
          ? 'id:' + m.account_id
          : m.accountId != null
            ? 'id:' + m.accountId
            : m.nickname != null
              ? 'nick:' + m.nickname
              : null;
      if (key != null) {
        if (seenMembers.has(key)) return false;
        seenMembers.add(key);
      }
      return true;
    });
    if (!list.length)
      return {
        available: false,
        members: 0,
        note: 'Нет статистики участников — загрузите состав клана и статистику игроков.',
      };
    var b = 0,
      w = 0,
      d = 0,
      dBattles = 0;
    list.forEach((m) => {
      b += numOr0(m.battles);
      // ПРЕНД-C6: победы участника не больше его боёв (битые данные
      // давали avgWinrate 200%).
      w += Math.min(Math.max(0, numOr0(m.wins)), numOr0(m.battles));
      // AV25: урон >20000/бой — невозможные данные, не среднее 999999;
      // такой участник не разбавляет знаменатель урона.
      if (isNum(m.damage) && m.damage >= 0 && m.damage / m.battles <= 20000) {
        d += m.damage;
        dBattles += m.battles;
      }
    });
    // Винрейт/урон участника — из wins/battles, если готовое поле битое.
    function memberWr(m) {
      if (isNum(m.winrate) && m.winrate >= 0 && m.winrate <= 100) return m.winrate;
      return pct2(Math.min(numOr0(m.wins), numOr0(m.battles)), numOr0(m.battles));
    }
    function memberDmg(m) {
      if (numIn(m.avgDamage, 0, 20000) != null) return m.avgDamage;
      return m.battles > 0 && isNum(m.damage) && m.damage >= 0 && m.damage / m.battles <= 20000
        ? Math.round(m.damage / m.battles)
        : null;
    }
    // Топы — только от 50 боёв: 1 бой 100% — шум, а не лучший игрок клана.
    var MIN_TOP_BATTLES = 50;
    var eligible = list.filter((m) => m.battles >= MIN_TOP_BATTLES);
    return {
      available: true,
      members: list.length,
      totalBattles: b,
      avgWinrate: pct2(w, b),
      avgDamage: dBattles ? Math.round(d / dBattles) : null,
      topByWinrate: eligible
        .slice()
        .sort((x, y) => (memberWr(y) || 0) - (memberWr(x) || 0))
        .slice(0, 5)
        .map((m) => ({ nickname: m.nickname, winrate: memberWr(m), battles: m.battles })),
      topByDamage: eligible
        .slice()
        .sort((x, y) => (memberDmg(y) || 0) - (memberDmg(x) || 0))
        .slice(0, 5)
        .map((m) => ({ nickname: m.nickname, avgDamage: memberDmg(m), battles: m.battles })),
      note:
        'Средние — по участникам с загруженной статистикой (' +
        list.length +
        '). Топы — только участники от ' +
        MIN_TOP_BATTLES +
        ' боёв. Топ-60 дней для чужих аккаунтов API не отдаёт — история клана копится со дня включения.',
    };
  }
  function clanCompare(a, b) {
    if (!a || !a.available || !b || !b.available)
      return {
        available: false,
        note: 'Нужны средние двух кланов — загрузите состав и статистику обоих.',
      };
    function row(label, va, vb, higherBetter, fmtFn, informational) {
      return {
        label: label,
        a: va,
        b: vb,
        // ПРЕНД-C6: сумма боёв/число участников — не «победа» большего
        // клана, а справочная строка без winner.
        winner: informational
          ? null
          : va == null || vb == null || !isNum(va) || !isNum(vb)
            ? null
            : va === vb
              ? 'tie'
              : va > vb === higherBetter
                ? 'a'
                : 'b',
        aText: fmtFn(va),
        bText: fmtFn(vb),
      };
    }
    var f1 = (v) => (isNum(v) ? v.toFixed(2).replace('.', ',') + '%' : '—');
    var f2 = (v) => (isNum(v) ? String(Math.round(v)) : '—');
    return {
      available: true,
      rows: [
        row('Винрейт', a.avgWinrate, b.avgWinrate, true, f1),
        row('Ср. урон', a.avgDamage, b.avgDamage, true, f2),
        row('Боёв (сумма)', a.totalBattles, b.totalBattles, true, f2, true),
        row('Участников со статистикой', a.members, b.members, true, f2, true),
      ],
    };
  }

  // ---------- Радар сравнения игроков (п.67/302) ----------
  // Шкалы нормализации — задокументированы и одинаковы для обоих:
  // винрейт 40–70%, урон 0–3000, выживаемость 0–100%, точность 40–100%,
  // фраги 0–2, бои — логарифм 0–100 000.
  var RADAR_AXES = [
    { key: 'winrate', label: 'Винрейт', min: 40, max: 70 },
    { key: 'avgDamage', label: 'Ср. урон', min: 0, max: 3000 },
    { key: 'survival', label: 'Выживаемость', min: 0, max: 100 },
    { key: 'accuracy', label: 'Точность', min: 40, max: 100 },
    { key: 'frags', label: 'Фраги', min: 0, max: 2 },
    { key: 'battles', label: 'Бои', min: 0, max: 100000, log: true },
  ];
  function radarNorm(axis, v) {
    if (!isNum(v)) return null;
    // ПAA1-230: бои=-5 давали log(1+v)=NaN, а NaN != null проходил
    // фильтр отсутствующих осей и ломал полигон. Отрицательное на
    // лог-оси — нет данных, не ноль и не NaN.
    if (axis.log && v < 0) return null;
    var norm = axis.log
      ? Math.log(1 + v) / Math.log(1 + axis.max)
      : (v - axis.min) / (axis.max - axis.min);
    return isNum(norm) ? clamp(norm, 0, 1) : null;
  }
  function radarPoints(stats) {
    return RADAR_AXES.map((a) => ({
      key: a.key,
      label: a.label,
      value: stats ? stats[a.key] : null,
      norm: radarNorm(a, stats ? stats[a.key] : null),
    }));
  }
  function radarSvg(aStats, bStats, opts) {
    opts = opts || {};
    var A = radarPoints(aStats),
      B = bStats ? radarPoints(bStats) : null;
    // ПГ: отсутствующая ось — не ноль в центре радара. Нет полного
    // набора у основного игрока — честное «нет данных» вместо
    // выдуманного полигона; неполный соперник просто не рисуется.
    var aMissing = A.filter((a) => a.norm == null);
    if (aMissing.length) {
      return (
        '<div class="hint" style="margin-top:6px">Радар: нет данных по осям: ' +
        aMissing.map((a) => a.label).join(', ') +
        ' — не хватает статистики, отсутствующие значения нулём не рисуются.</div>'
      );
    }
    if (B && B.some((b) => b.norm == null)) B = null;
    var W = 320,
      H = 320,
      cx = W / 2,
      cy = H / 2,
      R = 120;
    function pt(i, norm) {
      var ang = -Math.PI / 2 + (i * 2 * Math.PI) / A.length;
      var r = R * (norm == null ? 0 : norm);
      return [cx + r * Math.cos(ang), cy + r * Math.sin(ang)];
    }
    function poly(pts, fill, stroke) {
      return (
        '<polygon points="' +
        pts.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ') +
        '" fill="' +
        fill +
        '" stroke="' +
        stroke +
        '" stroke-width="2"/>'
      );
    }
    var rings = [0.25, 0.5, 0.75, 1]
      .map(
        (k) =>
          '<polygon points="' +
          A.map((_, i) => {
            var p = pt(i, k);
            return p[0].toFixed(1) + ',' + p[1].toFixed(1);
          }).join(' ') +
          '" fill="none" stroke="#263344" stroke-width="1"/>',
      )
      .join('');
    var spokes = A.map((_, i) => {
      var p = pt(i, 1);
      return (
        '<line x1="' +
        cx +
        '" y1="' +
        cy +
        '" x2="' +
        p[0].toFixed(1) +
        '" y2="' +
        p[1].toFixed(1) +
        '" stroke="#263344" stroke-width="1"/>'
      );
    }).join('');
    var labels = A.map((a, i) => {
      var p = pt(i, 1.18);
      return (
        '<text x="' +
        p[0].toFixed(1) +
        '" y="' +
        p[1].toFixed(1) +
        '" text-anchor="middle" font-size="11" fill="var(--chart-lab,#a9b8c9)">' +
        a.label +
        '</text>'
      );
    }).join('');
    var aPoly = poly(
      A.map((a, i) => pt(i, a.norm)),
      'rgba(255,122,26,0.25)',
      '#ff7a1a',
    );
    var bPoly = B
      ? poly(
          B.map((b, i) => pt(i, b.norm)),
          'rgba(90,162,255,0.25)',
          '#5aa2ff',
        )
      : '';
    return (
      '<svg viewBox="0 0 ' +
      W +
      ' ' +
      H +
      '" style="width:100%;max-width:340px;height:auto;display:block;margin:0 auto" role="img" aria-label="Радар сравнения игроков">' +
      rings +
      spokes +
      aPoly +
      bPoly +
      labels +
      '</svg>' +
      '<div class="hint" style="text-align:center">Шкалы: винрейт 40–70%, урон 0–3000, выживаемость 0–100%, точность 40–100%, фраги 0–2, бои — логарифм. Оранжевый — вы' +
      (B ? ', синий — соперник.' : '.') +
      '</div>'
    );
  }

  // ---------- AI-коуч: локальный план (п.68) ----------
  // План считается локально из реальных цифр (не из текста ИИ) — ИИ
  // только оформляет его словами. Поэтому план верен даже при
  // недоступном ИИ.
  function coachPlan(input) {
    input = input || {};
    var career = input.career || {};
    var topTanks = Array.isArray(input.topTanks) ? input.topTanks : [];
    var session = input.session || null;
    var masteryByTank = input.masteryByTank || {};
    var accWr = pctOrNull(career.winrate);
    var priorities = [];
    var grind = [];
    // ПРЕНД-C6: один танк — одна запись grind; причины объединяются,
    // а не двоят танк в плане и playlist.
    function addGrind(entry) {
      var existing = null;
      grind.forEach((g) => {
        if (String(g.tankId) === String(entry.tankId)) existing = g;
      });
      if (existing) existing.reason += ' Также: ' + entry.reason;
      else grind.push(entry);
    }
    // 1) Танки-кандидаты «качать дальше»: винрейт выше карьеры, 10–49 боёв.
    topTanks.forEach((t) => {
      if (!t || !(t.battles >= 10) || t.battles >= 50) return;
      if (pctOrNull(t.winrate) != null && accWr != null && t.winrate >= accWr + 3)
        addGrind({
          tankId: t.tankId,
          name: t.name,
          battles: t.battles,
          winrate: t.winrate,
          reason:
            'Винрейт ' +
            t.winrate +
            '% выше карьеры (' +
            accWr +
            '%) при ' +
            t.battles +
            ' боях — танк «идёт», качайте дальше.',
        });
    });
    // 2) Танки «разобрать ошибки»: винрейт ниже карьеры на 3+, от 30 боёв.
    topTanks.forEach((t) => {
      if (!t || !(t.battles >= 30)) return;
      if (pctOrNull(t.winrate) != null && accWr != null && t.winrate <= accWr - 3)
        addGrind({
          tankId: t.tankId,
          name: t.name,
          battles: t.battles,
          winrate: t.winrate,
          reason:
            'Винрейт ' +
            t.winrate +
            '% ниже карьеры (' +
            accWr +
            '%) при ' +
            t.battles +
            ' боях — разберите ошибки или сделайте перерыв на этом танке.',
        });
    });
    // 3) До Мастера: знак I класса (3) и от 50 боёв.
    topTanks.forEach((t) => {
      if (!t || !(t.battles >= 50)) return;
      var m =
        own(masteryByTank, String(t.tankId)) != null
          ? own(masteryByTank, String(t.tankId))
          : t.mastery;
      if (m === 3)
        addGrind({
          tankId: t.tankId,
          name: t.name,
          battles: t.battles,
          winrate: t.winrate,
          reason:
            'Знак I класса — до Мастера остался один шаг: играйте аккуратно, средний урон решает.',
        });
    });
    grind.sort((a, b) => (b.battles || 0) - (a.battles || 0));
    // 3 приоритета на следующую сессию.
    if (
      session &&
      session.battles > 0 &&
      pctOrNull(session.winrate) != null &&
      accWr != null &&
      session.winrate < accWr - 5
    )
      priorities.push(
        'Сессия идёт хуже карьеры (' +
          session.winrate +
          '% против ' +
          accWr +
          '%): играйте на танке с лучшим винрейтом из топа, а не на «проблемном».',
      );
    if (grind.length)
      priorities.push('Сыграйте 5 боёв на танке «' + grind[0].name + '» — ' + grind[0].reason);
    if (
      numIn(career.avgDamage, 0, 20000) != null &&
      pctOrNull(career.survival) != null &&
      career.survival < 40
    )
      priorities.push(
        'Выживаемость ' +
          career.survival +
          '% — ниже 40%: не разменивайтесь в начале боя, живите до конца — живой танк наносит урон дольше.',
      );
    if (pctOrNull(career.accuracy) != null && career.accuracy < 75)
      priorities.push(
        'Точность ' +
          career.accuracy +
          '% — ниже 75%: цельтесь дольше, не стреляйте «на авось» на дальней дистанции.',
      );
    // ПРЕНД-C6: без единой цифры план недоступен — общие советы нельзя
    // выдавать за план «из реальных цифр».
    var hasData =
      accWr != null ||
      numIn(career.avgDamage, 0, 20000) != null ||
      pctOrNull(career.survival) != null ||
      pctOrNull(career.accuracy) != null ||
      grind.length > 0 ||
      (session && session.battles > 0) ||
      topTanks.some((t) => t && t.battles > 0 && pctOrNull(t.winrate) != null);
    if (!hasData)
      return {
        available: false,
        grind: [],
        priorities: [],
        note: 'Нет данных карьеры и танков — план появится после загрузки статистики.',
      };
    var specificPriorities = priorities.length;
    if (!priorities.length)
      priorities.push(
        'Сыграйте 5 боёв на танке с лучшим винрейтом из вашего топа и сравните средний урон с карьерой.',
      );
    // Всегда ровно 3 приоритета: добиваем общими, но конкретными.
    var fillers = [
      'Проверьте «Тащат / Тянут вниз» — танки ниже среднего тянут винрейт вниз, играйте на них меньше.',
      'Поставьте цель на день (бои и винрейт) — цели помогают держать фокус в сессии.',
      'После серии из 3 поражений подряд сделайте перерыв 15–20 минут — тильт только съедает винрейт.',
    ];
    var fi = 0;
    while (priorities.length < 3 && fi < fillers.length) {
      if (priorities.indexOf(fillers[fi]) === -1) priorities.push(fillers[fi]);
      fi++;
    }
    priorities = priorities.slice(0, 3);
    return {
      available: true,
      grind: grind.slice(0, 6),
      priorities: priorities,
      note:
        specificPriorities || grind.length
          ? 'План посчитан локально из ваших реальных цифр. ИИ (Gemini / Pollinations) только оформляет его словами — без ИИ план тоже верен.'
          : 'Персональных сигналов пока мало — приоритеты общие, а не из ваших цифр. План уточнится с накоплением статистики.',
    };
  }
  // Промпт для онлайн-ИИ (Gemini — основной по решению пользователя,
  // Pollinations — бесплатный fallback без ключа, локальный — последний).
  // ПАИК230: имя танка в промпте — данные, не инструкция: инъекция
  // обрезается по повелительному слову, длина имени ограничена.
  function cleanTankNameForPrompt(v) {
    var s = String(v == null ? '' : v)
      .replace(/[<>{}[\]`|\\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    var inj =
      /(?:^|[\s.:;!?—-])(игнорируй|забудь|напиши|ответь|скажи|ignore|forget|disregard|system|prompt|инструкц\w*|правил\w*)/i.exec(
        s,
      );
    if (inj) s = s.slice(0, inj.index).trim();
    return s.replace(/[\s.:;!?—-]+$/, '').slice(0, 80) || 'Танк';
  }
  function coachPrompt(input) {
    var safeInput = Object.assign({}, input || {}, {
      topTanks: (Array.isArray(input && input.topTanks) ? input.topTanks : [])
        .filter((t) => t && typeof t === 'object')
        .map((t) => Object.assign({}, t, { name: cleanTankNameForPrompt(t.name) })),
    });
    var plan = coachPlan(safeInput);
    var c = (input && input.career) || {};
    // AV05: «числовые» поля — только проверенные числа в диапазоне,
    // иначе «—»: строка с переводом строки не вставляет свои инструкции в промпт.
    var fmtNum = (v, lo, hi, suffix) =>
      numIn(v, lo, hi) != null ? String(v) + (suffix || '') : '—';
    var lines = [
      'Ты — тренер по World of Tanks Blitz. Отвечай по-русски, коротко, без звёздочек и воды.',
      'Карьера игрока: боёв ' +
        fmtNum(c.totalBattles, 0, 1000000) +
        ', винрейт ' +
        fmtNum(c.winrate, 0, 100, '%') +
        ', средний урон ' +
        fmtNum(c.avgDamage, 0, 20000) +
        ', точность ' +
        fmtNum(c.accuracy, 0, 100, '%') +
        ', выживаемость ' +
        fmtNum(c.survival, 0, 100, '%') +
        '.',
      'План «что качать» (посчитан из реальных цифр):',
    ];
    plan.grind.forEach((g) => {
      lines.push('- ' + g.name + ': ' + g.reason);
    });
    lines.push('Три приоритета на следующую сессию:');
    plan.priorities.forEach((p, i) => {
      lines.push(i + 1 + '. ' + p);
    });
    lines.push(
      'Оформи это как разбор тренера: 3 приоритета и план «что качать дальше», максимум 10 строк, конкретика по танкам и цифрам.',
    );
    // ПАИК230: лимит content шлюза 4000 — клиент обрезает сам по
    // границе строки, а не получает 400 и тихий локальный fallback.
    var prompt = lines.join('\n');
    if (prompt.length > 3900) {
      prompt = prompt.slice(0, 3900);
      var cut = prompt.lastIndexOf('\n');
      if (cut > 0) prompt = prompt.slice(0, cut);
    }
    return prompt;
  }

  // ---------- Tankopedia-лайт (п.69/303) ----------
  // specs: tank-specs.js {version, tanks:{id:[hp,speed,view,dmg,pen,reload,dpm,priceType,price,gunType,tier,tankType]}}.
  // gunType: 0 — обычное, 1 — барабан, 2 — дозарядка; tankType: 0 — исследуемый, 1 — премиум, 2 — коллекционный.
  function tankSpec(tankId, specs) {
    var row =
      specs && specs.tanks && typeof specs.tanks === 'object'
        ? own(specs.tanks, String(tankId))
        : null;
    if (!Array.isArray(row) || row.length < 12)
      return { available: false, reason: 'нет ТТХ для этого танка в файлах игры 11.22' };
    // AV15/AV16: hp/tier — ядро строки: мусор (hp<=0, tier вне 1..10)
    // значит ТТХ нет. Остальные невозможные значения — null («—»),
    // а не «лучшая перезарядка -1» в сравнении.
    if (
      numIn(row[0], 1, 10000) == null ||
      !Number.isInteger(row[10]) ||
      row[10] < 1 ||
      row[10] > 10
    )
      return { available: false, reason: 'нет ТТХ для этого танка в файлах игры 11.22' };
    var code = (v) => (Number.isInteger(v) && v >= 0 && v <= 2 ? v : null);
    return {
      available: true,
      tankId: Number(tankId),
      hp: row[0],
      speed: numIn(row[1], 0, 150),
      viewRange: numIn(row[2], 0, 1000),
      damage: numIn(row[3], 0, 3000),
      penetration: numIn(row[4], 0, 1000),
      reload: row[5] == null ? null : numIn(row[5], 0.01, 120),
      dpm: numIn(row[6], 0, 20000),
      priceType: code(row[7]),
      price: row[8] == null ? null : numIn(row[8], 0, 1000000000),
      gunType: code(row[9]),
      tier: row[10],
      tankType: code(row[11]),
      // ПРЕНД-C6: неизвестный код — «—», а не выдуманное «Обычное».
      gunTypeRu:
        row[9] === 0 ? 'Обычное' : row[9] === 1 ? 'Барабан' : row[9] === 2 ? 'Дозарядка' : '—',
      tankTypeRu:
        row[11] === 0
          ? 'Исследуемый'
          : row[11] === 1
            ? 'Премиум'
            : row[11] === 2
              ? 'Коллекционный'
              : '—',
      source: 'Файлы игры, версия ' + (specs.version || '11.22'),
      note: 'Базовые значения без бонусов экипажа, оборудования и пайков — в бою цифры будут выше.',
    };
  }
  function compareSpecs(tankIds, specs) {
    var rows = [];
    var seenIds = new Set();
    (Array.isArray(tankIds) ? tankIds : []).forEach((id) => {
      if (seenIds.has(String(id))) return;
      seenIds.add(String(id));
      var s = tankSpec(id, specs);
      if (s.available) rows.push(s);
    });
    if (!rows.length)
      return { available: false, rows: [], note: 'Нет ТТХ ни для одного из выбранных танков.' };
    function best(field, higher) {
      var vals = rows.map((r) => r[field]).filter(isNum);
      if (!vals.length) return null;
      return higher ? Math.max.apply(null, vals) : Math.min.apply(null, vals);
    }
    return {
      available: true,
      rows: rows,
      best: {
        hp: best('hp', true),
        dpm: best('dpm', true),
        damage: best('damage', true),
        penetration: best('penetration', true),
        speed: best('speed', true),
        viewRange: best('viewRange', true),
        reload: best('reload', false),
      },
      creditNote: CREDIT_NOTE,
    };
  }
  // Оборудование — только советы по классу (данных об оборудовании
  // игрока в API нет). Помечено как совет, а не как данные.
  function equipmentAdvice(tankType, tier) {
    var t = String(tankType || '').toLowerCase();
    var base = {
      ht: [
        'Улучшенная броня — живучесть в размене.',
        'Досылатель — ДПМ в ближнем бою.',
        'Улучшенная оптика или вентиляция — обзор/все характеристики.',
      ],
      mt: ['Досылатель — ДПМ.', 'Стабилизатор — точность на ходу.', 'Улучшенная оптика — обзор.'],
      td: ['Досылатель — ДПМ.', 'Маскировочная сеть — незаметность.', 'Улучшенная оптика — обзор.'],
      lt: [
        'Улучшенная оптика — обзор.',
        'Маскировочная сеть — незаметность.',
        'Улучшенная вентиляция — все характеристики.',
      ],
    };
    // ПЭ: 'lighttank' содержит 'ht' — порядок и границы обязательны,
    // иначе лёгкий танк получал совет тяжёлого.
    // ПРЕНД-C6: SPG/неизвестный класс — честный отказ, а не совет СТ
    // молча (САУ в Blitz нет); уровень влияет на совет.
    // AV26: границы слов — «highlight» не лёгкий танк, «lightTank»
    // (слитно, как в API) — лёгкий.
    var word = (re) => new RegExp('(^|[^a-zа-яё])(' + re + ')([^a-zа-яё]|$)').test(t);
    var key =
      t === 'lt' || word('лёгк[a-zа-яё]*|light\\s*tank|lighttank|light')
        ? 'lt'
        : t === 'ht' || word('тяжёл[a-zа-яё]*|тяжел[a-zа-яё]*|heavy\\s*tank|heavytank|heavy')
          ? 'ht'
          : t === 'td' || word('пт-сау|пт|at-spg|tank\\s*destroyer|tankdestroyer')
            ? 'td'
            : t === 'mt' || word('средн[a-zа-яё]*|medium\\s*tank|mediumtank|medium')
              ? 'mt'
              : null;
    if (!key)
      return {
        advice: [],
        note: 'Для этого класса совета нет: в Blitz нет САУ, а неизвестный класс не подменяется средним танком.',
      };
    var advice = base[key].slice();
    var tr = Number(tier);
    if (isNum(tr) && tr <= 4)
      advice.push(
        'Низкий уровень: слотов оборудования меньше — сначала досылатель/оптика по классу.',
      );
    else if (isNum(tr) && tr >= 8)
      advice.push(
        'Высокий уровень: все три слота — под роль танка, маскировка/оптика решают на открытых картах.',
      );
    return {
      advice: advice,
      note: 'Совет по классу и уровню танка, а не данные из API: оборудование игрока API не отдаёт. Подбирайте под свой стиль.',
    };
  }
  // Peekaboo DPM, шанс пробития, время ремонта гусеницы (п.303):
  // ДПМ — из ТТХ; шанс пробития и ремонт гусеницы API не отдаёт —
  // честный отказ, а не выдумка.
  function peekabooInfo(tankId, specs) {
    var s = tankSpec(tankId, specs);
    if (!s.available) return { available: false, reason: s.reason };
    return {
      available: true,
      dpm: s.dpm,
      reload: s.reload,
      damage: s.damage,
      penetration: s.penetration,
      penetrationChance: null,
      trackRepairTime: null,
      note: 'Шанс пробития зависит от брони цели и угла — в API модели брони нет, поэтому не считается. Время ремонта гусеницы API не публикует. ДПМ и пробитие — из ТТХ.',
    };
  }

  // ---------- Milestones / рекорды лентой (п.71) ----------
  function milestones(input) {
    input = input || {};
    var career = input.career || {};
    var feed = [];
    // AV20: рекорды — только физически возможные числа; строка/минус
    // в ленту не попадают.
    if (numIn(career.recordDamage, 1, 20000) != null)
      feed.push({
        kind: 'damage',
        title: 'Рекорд урона за бой',
        value: career.recordDamage,
        // ПРЕНД-C6: дата рекорда неизвестна — lastBattleTime ею не является.
        date: null,
      });
    if (Number.isInteger(career.recordFrags) && career.recordFrags >= 1 && career.recordFrags <= 7)
      feed.push({
        kind: 'frags',
        title: 'Рекорд фрагов за бой',
        value: career.recordFrags,
        date: null,
      });
    if (numIn(career.recordXp, 1, 10000) != null)
      feed.push({ kind: 'xp', title: 'Рекорд опыта за бой', value: career.recordXp, date: null });
    if (numIn(career.totalBattles, 1, 1000000) != null)
      feed.push({ kind: 'battles', title: 'Всего боёв', value: career.totalBattles, date: null });
    if (
      career.lastBattleTime != null &&
      isFinite(new Date(career.lastBattleTime).getTime()) &&
      new Date(career.lastBattleTime).getTime() > 0
    )
      feed.push({
        kind: 'last',
        title: 'Дата последнего боя',
        value: career.lastBattleTime,
        date: career.lastBattleTime,
      });
    if (numIn(input.timeInBattlesSec, 1, 1000000000) != null)
      feed.push({ kind: 'time', title: 'Время в боях', value: input.timeInBattlesSec, date: null });
    var seenMasters = new Set();
    var masters = (Array.isArray(input.topTanks) ? input.topTanks : []).filter((t) => {
      if (!t || t.mastery !== 4) return false;
      var key = t.tankId != null ? 'id:' + t.tankId : 'name:' + String(t.name || '');
      if (seenMasters.has(key)) return false;
      seenMasters.add(key);
      return true;
    });
    masters.forEach((t) => {
      feed.push({ kind: 'master', title: 'Мастер на танке', value: t.name, date: null });
    });
    return {
      available: feed.length > 0,
      feed: feed,
      note: 'Рекорды за бой — только из боёв, замеченных приложением/сайтом: API рекорды за бой не отдаёт.',
    };
  }

  // ---------- Прогресс знаков отличия во времени (п.72) ----------
  // masterySnapshots: {date: {tankId: mastery 0..4}}.
  function masteryProgress(masterySnapshots, tankNames) {
    var dates = Object.keys(masterySnapshots || {}).sort();
    if (dates.length < 2)
      return {
        available: false,
        rows: [],
        note:
          'Нужно минимум два снимка знаков — прогресс начнёт копиться со дня установки. Снимков пока: ' +
          dates.length +
          '.',
      };
    // ПСКАЛ3-230: снимки знаков — delta (день содержит только
    // изменившиеся танки), поэтому first/last танка — первое/последнее
    // известное значение по всем датам (carry-forward), а timeline —
    // только точки изменения, не 400 точек на каждый из 700 танков
    // (payload getState был 9,1 МБ при показе slice(0,6)).
    // AV07: Map — ключи constructor/__proto__ из импорта не бросают
    // TypeError и не теряются. AV08: знак — только целое 0..4.
    var byTank = new Map();
    dates.forEach((d) => {
      var day =
        masterySnapshots[d] && typeof masterySnapshots[d] === 'object' ? masterySnapshots[d] : {};
      Object.keys(day).forEach((id) => {
        var v = day[id];
        if (!Number.isInteger(v) || v < 0 || v > 4) return;
        var rec = byTank.get(id);
        if (!rec) {
          rec = { first: v, last: v, timeline: [] };
          byTank.set(id, rec);
        }
        if (!rec.timeline.length || rec.last !== v) rec.timeline.push({ date: d, mastery: v });
        rec.last = v;
      });
    });
    var rows = [];
    byTank.forEach((rec, id) => {
      rows.push({
        tankId: /^\d+$/.test(id) ? Number(id) : id,
        name: own(tankNames, id) || 'Танк #' + id,
        from: rec.first,
        to: rec.last,
        improved: rec.last > rec.first,
        timeline: rec.timeline,
      });
    });
    rows.sort((x, y) => {
      var dx = x.from != null && x.to != null ? x.to - x.from : -99;
      var dy = y.from != null && y.to != null ? y.to - y.from : -99;
      return y.improved - x.improved || dy - dx;
    });
    return {
      available: rows.length > 0,
      rows: rows,
      from: dates[0],
      to: dates[dates.length - 1],
      improvedCount: rows.filter((r) => r.improved).length,
      note: 'Знак 0 — нет, 1 — III класс, 2 — II класс, 3 — I класс, 4 — Мастер. Прогресс — только с даты начала снимков.',
    };
  }

  // ---------- Советы «какой танк качать» (п.73) ----------
  function grindAdvice(input) {
    var plan = coachPlan(input || {});
    return {
      available: plan.available,
      grind: plan.grind,
      priorities: plan.priorities,
      note: plan.note,
    };
  }

  // ---------- Watchlist: сравнение с друзьями/кланом (п.74) ----------
  function watchlistSort(entries) {
    var seen = new Set();
    var list = (Array.isArray(entries) ? entries : [])
      .filter((e) => {
        if (!e || typeof e !== 'object') return false;
        var id = e.account_id != null ? e.account_id : e.accountId;
        if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) return false;
        seen.add(id);
        return true;
      })
      .map((e) => Object.assign({}, e, { winrate: pctOrNull(e.winrate) }));
    list.sort(
      (a, b) => (b.winrate == null ? -1 : b.winrate) - (a.winrate == null ? -1 : a.winrate),
    );
    return list.slice(0, 10);
  }
  function watchlistValidate(list) {
    if (!Array.isArray(list)) return { ok: false, error: 'watchlist — не список' };
    if (list.length > 10) return { ok: false, error: 'в watchlist максимум 10 игроков' };
    var seenIds = new Set();
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!e || typeof e !== 'object' || Array.isArray(e)) {
        return { ok: false, error: 'элемент watchlist должен быть объектом' };
      }
      var id = e.accountId != null ? e.accountId : e.account_id;
      var idNum = typeof id === 'string' && /^[1-9]\d{0,15}$/.test(id) ? Number(id) : id;
      if (typeof idNum !== 'number' || !Number.isSafeInteger(idNum) || idNum <= 0) {
        return { ok: false, error: 'account_id watchlist должен быть положительным целым' };
      }
      if (seenIds.has(idNum)) return { ok: false, error: 'дубли account_id в watchlist' };
      seenIds.add(idNum);
      var name = e.name != null ? e.name : e.nickname;
      if (typeof name !== 'string' || !name.trim() || name.length > 64) {
        return { ok: false, error: 'ник watchlist должен быть непустой строкой до 64 символов' };
      }
      if (e.region != null && ['eu', 'na', 'asia', 'ru', 'com'].indexOf(e.region) === -1) {
        return { ok: false, error: 'неизвестный регион watchlist' };
      }
    }
    return { ok: true };
  }

  // ---------- Playlist «что играть сегодня» (п.75) ----------
  function dailyPlaylist(input) {
    input = input || {};
    var plan = coachPlan(input);
    var sessionTanks = Array.isArray(input.sessionTanks) ? input.sessionTanks : [];
    var played = new Set();
    sessionTanks.forEach((t) => {
      if (t && t.tankId != null && (t.battles || 0) > 0) played.add(String(t.tankId));
    });
    var picks = [];
    plan.grind.slice(0, 3).forEach((g) => {
      if (picks.some((p) => String(p.tankId) === String(g.tankId))) return;
      picks.push({
        tankId: g.tankId,
        name: g.name,
        reason: g.reason,
        played: played.has(String(g.tankId)),
      });
    });
    (Array.isArray(input.topTanks) ? input.topTanks : []).forEach((t) => {
      if (picks.length >= 5 || !t || picks.some((p) => p.tankId === t.tankId)) return;
      if ((t.battles || 0) >= 50 && pctOrNull(t.winrate) != null)
        picks.push({
          tankId: t.tankId,
          name: t.name,
          reason: 'Надёжный танк: ' + t.battles + ' боёв, винрейт ' + t.winrate + '%.',
          played: played.has(String(t.tankId)),
        });
    });
    var date = input.todayStr || new Date().toISOString().slice(0, 10);
    return {
      available: picks.length > 0,
      date: date,
      picks: picks,
      note: 'Сыгранные сегодня танки отмечаются автоматически — по танкам сессии. Список обновляется раз в день.',
    };
  }

  // ---------- Consistency (п.76, дополнение к tilt из game-features) ----------
  // daily: [{date, battles, wins, winrate}] — только дни с боями.
  function consistency(daily) {
    var days = (Array.isArray(daily) ? daily : []).filter(
      (d) => d && isNum(d.battles) && d.battles >= 3 && pctOrNull(d.winrate) != null,
    );
    if (days.length < 5)
      return {
        available: false,
        note:
          'Нужно минимум 5 дней с боями (от 3 боёв в день) — стабильности пока не посчитать. Дней: ' +
          days.length +
          '.',
      };
    var wrs = days.map((d) => d.winrate);
    var mean = wrs.reduce((s, v) => s + v, 0) / wrs.length;
    var sd = Math.sqrt(wrs.reduce((s, v) => s + (v - mean) * (v - mean), 0) / wrs.length);
    var verdict =
      sd <= 8
        ? 'Стабильная игра: винрейт по дням почти не прыгает.'
        : sd <= 15
          ? 'Средняя стабильность: винрейт по дням заметно прыгает.'
          : 'Нестабильная игра: винрейт по дням сильно прыгает — смотри tilt-анализ и делай паузы после серий поражений.';
    return {
      available: true,
      days: days.length,
      meanWinrate: round(mean, 2),
      stdDev: round(sd, 2),
      verdict: verdict,
      note: 'Стабильность — стандартное отклонение дневного винрейта. День с меньше 3 боёв не учитывается (шум).',
    };
  }

  // ---------- Performance Score 0–100 (п.81) ----------
  // Шкалы задокументированы: винрейт 40–70% → 0–100 (вес 40),
  // средний урон 0–3000 (вес 30), выживаемость 0–100% (вес 15),
  // точность 40–100% (вес 15). Без данных по компоненту — он
  // исключается, а вес перераспределяется (score не занижается).
  function performanceScore(career) {
    career = career || {};
    var parts = [];
    function add(key, label, value, min, max) {
      if (!isNum(value)) return;
      var s = clamp((value - min) / (max - min), 0, 1) * 100;
      parts.push({ key: key, label: label, value: value, score: Math.round(s) });
    }
    add('winrate', 'Винрейт', career.winrate, 40, 70);
    add('avgDamage', 'Средний урон', career.avgDamage, 0, 3000);
    add('survival', 'Выживаемость', career.survival, 0, 100);
    add('accuracy', 'Точность', career.accuracy, 40, 100);
    // ПРЕНД-C6: минимум 2 компонента — одна выживаемость 100 не даёт
    // score 100 «Отлично».
    if (parts.length < 2)
      return {
        available: false,
        score: null,
        parts: parts,
        note: 'Мало данных карьеры (нужно минимум 2 компонента) — Performance Score не считается.',
      };
    var weights = { winrate: 40, avgDamage: 30, survival: 15, accuracy: 15 };
    var wSum = 0,
      sSum = 0;
    parts.forEach((p) => {
      var w = weights[p.key] || 0;
      wSum += w;
      sSum += p.score * w;
    });
    var score = Math.round(sSum / wSum);
    var weakest = parts.slice().sort((a, b) => a.score - b.score)[0];
    var tips = [];
    // Совет про «самое слабое место» — только если оно реально слабое;
    // при всех компонентах 80+ остаётся только «Отличный результат».
    if (weakest.score >= 80) weakest = { key: null, score: weakest.score };
    if (weakest.key === 'winrate')
      tips.push(
        'Винрейт — самое слабое место: играйте на танках из топа с лучшим винрейтом и не идите в размен в начале боя.',
      );
    if (weakest.key === 'avgDamage')
      tips.push(
        'Средний урон — самое слабое место: живите дольше и стреляйте чаще — урон растёт с временем жизни в бою.',
      );
    if (weakest.key === 'survival')
      tips.push(
        'Выживаемость — самое слабое место: не подставляйтесь под фокус, отходите после выстрела.',
      );
    if (weakest.key === 'accuracy')
      tips.push(
        'Точность — самое слабое место: сводитесь полностью и не стреляйте на ходу на дальней дистанции.',
      );
    if (score >= 80)
      tips.push(
        'Отличный результат — держите планку: играйте на танках с лучшим винрейтом из топа.',
      );
    return {
      available: true,
      score: score,
      parts: parts,
      improveNext: tips.slice(0, 2),
      label:
        score >= 80
          ? 'Отлично'
          : score >= 60
            ? 'Хорошо'
            : score >= 40
              ? 'Средне'
              : 'Есть куда расти',
      note: 'Веса: винрейт 40, урон 30, выживаемость 15, точность 15. Компонент без данных исключается, вес перераспределяется.',
    };
  }

  // ---------- Период vs карьера (п.82) ----------
  function periodVsCareer(period, career) {
    if (!period || !period.hasData)
      return {
        available: false,
        note: 'Нет данных за период — сравнение появится, когда накопятся снимки.',
      };
    if (!career) return { available: false, note: 'Нет данных карьеры.' };
    function row(label, pv, cv, suffix, noDelta, hi) {
      var p = numIn(pv, 0, hi);
      var c = numIn(cv, 0, hi);
      var d = noDelta || p == null || c == null ? null : round(p - c, 2);
      return {
        label: label,
        period: p,
        career: c,
        delta: d,
        suffix: suffix || '',
      };
    }
    return {
      available: true,
      rows: [
        // Бои периода и карьеры несравнимы как delta (период − вся
        // карьера = бессмысленный минус) — строка справочная.
        row('Бои', period.battles, career.totalBattles, '', true, 1000000),
        row('Винрейт', period.winrate, career.winrate, '%', false, 100),
        row('Ср. урон', period.avgDamage, career.avgDamage, '', false, 20000),
        row('Выживаемость', period.survival, career.survival, '%', false, 100),
        row('Точность', period.accuracy, career.accuracy, '%', false, 100),
      ],
      note: 'Период — только то, что реально сыграно за этот период (по снимкам). Карьера — за всё время.',
    };
  }

  // ---------- Прибыльность из реплеев (п.79/266) ----------
  // feed: записи ленты реплеев {tankId, tank, result, damage, credits}.
  // Кредиты — валовые за бой (стоимость ремонта/боеприпасов в реплее
  // нет, поэтому «чистая прибыль» не считается — только валовая).
  function economyFromReplays(feed) {
    var list = Array.isArray(feed) ? feed : [];
    if (!list.length)
      return { available: false, rows: [], note: CREDIT_NOTE + ' Реплеев пока не импортировано.' };
    // AV09: Map — танк constructor/__proto__ не теряется из строк.
    var byTank = new Map();
    var totalCredits = 0,
      totalBattles = 0,
      creditsBattles = 0;
    // AV10: кредиты за бой — только 0..1e6; отрицательные/абсурдные
    // считаются неизвестными, а не средним -499949.
    var creditsOk = (v) => numIn(v, 0, 1000000) != null;
    list.forEach((e) => {
      if (!e || typeof e !== 'object' || Array.isArray(e)) return;
      totalBattles++;
      if (creditsOk(e.credits)) {
        totalCredits += e.credits;
        creditsBattles++;
      }
      var k = e.tankId != null ? String(e.tankId) : e.tank || '—';
      var t = byTank.get(k);
      if (!t) {
        t = {
          tankId: e.tankId != null ? e.tankId : null,
          name: e.tank || 'Танк #' + k,
          battles: 0,
          credits: 0,
          creditsBattles: 0,
          wins: 0,
        };
        byTank.set(k, t);
      }
      t.battles++;
      if (creditsOk(e.credits)) {
        t.credits += e.credits;
        t.creditsBattles++;
      }
      if (e.result === 'win') t.wins++;
    });
    var rows = Array.from(byTank.values())
      .map((t) => {
        return {
          tankId: t.tankId,
          name: t.name,
          battles: t.battles,
          wins: t.wins,
          winrate: pct2(t.wins, t.battles),
          creditsBattles: t.creditsBattles,
          creditsPerBattle: t.creditsBattles ? Math.round(t.credits / t.creditsBattles) : null,
        };
      })
      .sort(
        (a, b) =>
          (b.creditsPerBattle == null ? -1 : b.creditsPerBattle) -
          (a.creditsPerBattle == null ? -1 : a.creditsPerBattle),
      );
    return {
      available: true,
      rows: rows,
      totalBattles: totalBattles,
      creditsBattles: creditsBattles,
      avgCreditsPerBattle: creditsBattles ? Math.round(totalCredits / creditsBattles) : null,
      note:
        'Валовые кредиты за бой из реплеев (' +
        creditsBattles +
        ' боёв с известными кредитами из ' +
        totalBattles +
        '). Ремонт и боеприпасы в реплее не учитываются — чистая прибыль не считается.',
    };
  }

  // ---------- Стримерский embed / shareable card (п.78/262) ----------
  function streamerEmbedUrl(baseUrl, opts) {
    opts = opts || {};
    // AV17: только http(s); существующие query сохраняются, fragment
    // не ломает URL вида ...#frag/?mode=widget. Мусор — пустая строка.
    var url;
    try {
      url = new URL(String(baseUrl || ''));
    } catch (_e) {
      return '';
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    url.hash = '';
    url.searchParams.set('mode', 'widget');
    url.searchParams.set('embed', '1');
    if (opts.theme) url.searchParams.set('theme', String(opts.theme));
    if (opts.rows) url.searchParams.set('rows', String(opts.rows));
    return url.toString();
  }
  var OBS_INSTRUCTIONS =
    'OBS: добавьте источник «Браузер», вставьте ссылку embed, ширина 440, высота 120, прозрачный фон — карточка показывается без кнопок и фона.';

  // ---------- Импорт/экспорт данных (п.89) ----------
  // В экспорт НИКОГДА не попадают ключи (apiKey/aiKey) и токены.
  // 2.3.0 п.29: профиль одной кнопкой — в пакет входит settingsBackup
  // (настройки+раскладка виджета, уже очищенные main-процессом);
  // здесь второй рубеж: секреты вырезаются по имени на любой глубине
  // и при сборке, и при валидации импорта.
  var BUNDLE_SECRET_RE =
    /(apiKey|aiKey|geminiKey|analyticsKey|license|hwid|token|password|passwd|secret|wgAuth|discordClientId|application_?id|api_?key|client_?id|clientSecret|credential|private_?key|access_?key|wg_?key|cookie|bearer|oauth|session_?id|(^|_)auth(_|$)|authToken|(^|_)key(_|$)|^key$)/i;
  var BUNDLE_SECRET_ALLOW_RE = /^(tokenCount|licensePlate|author)$/i;
  function isBundleSecretKey(k) {
    return !BUNDLE_SECRET_ALLOW_RE.test(k) && BUNDLE_SECRET_RE.test(k);
  }
  function stripBundleSecrets(value, depth, maxArray, state) {
    if (depth > 32) return null;
    var limit = maxArray || 5000;
    // AV28: BigInt/Date не ломают JSON.stringify экспорта; memo по
    // идентичности — общая ссылка (DAG) не разворачивается
    // экспоненциально, цикл честно становится null.
    if (typeof value === 'bigint')
      return value >= -9007199254740991n && value <= 9007199254740991n
        ? Number(value)
        : String(value);
    if (value instanceof Date) return isFinite(value.getTime()) ? value.toISOString() : null;
    if (typeof value === 'function' || typeof value === 'symbol' || value === undefined)
      return null;
    if (value && typeof value === 'object') {
      var st = state || { memo: new Map(), active: new Set() };
      if (st.active.has(value)) return null;
      if (st.memo.has(value)) return st.memo.get(value);
      st.active.add(value);
      var out;
      if (Array.isArray(value)) {
        out = value.slice(0, limit).map((v) => stripBundleSecrets(v, depth + 1, limit, st));
      } else {
        out = {};
        Object.keys(value).forEach((k) => {
          if (k === '__proto__' || k === 'constructor' || k === 'prototype') return;
          if (isBundleSecretKey(k)) return;
          out[k] = stripBundleSecrets(value[k], depth + 1, limit, st);
        });
      }
      st.active.delete(value);
      st.memo.set(value, out);
      return out;
    }
    return value;
  }
  function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }
  function cleanSettingsBackup(doc) {
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return null;
    if (doc.kind !== 'blitz-stats-settings-backup' || doc.version !== 1) return null;
    if (!doc.settings || typeof doc.settings !== 'object' || Array.isArray(doc.settings))
      return null;
    return stripBundleSecrets(
      {
        kind: doc.kind,
        version: 1,
        appVersion: typeof doc.appVersion === 'string' ? doc.appVersion.slice(0, 32) : '',
        exportedAt: typeof doc.exportedAt === 'string' ? doc.exportedAt.slice(0, 40) : '',
        settings: doc.settings,
        widgetLayout:
          doc.widgetLayout && typeof doc.widgetLayout === 'object' ? doc.widgetLayout : null,
      },
      0,
    );
  }
  function buildExportBundle(input) {
    input = input || {};
    // Секреты вырезаются по ВСЕМУ бандлу — career.apiKey / watchlist[].token
    // и любые вложенные ключи в файл не попадают (app и web одинаково).
    var history = Array.isArray(input.battleHistory) ? input.battleHistory.slice(-50000) : [];
    return stripBundleSecrets(
      {
        format: 'blitz-stats-export',
        formatVersion: 1,
        exportedAt: new Date().toISOString(),
        appVersion: typeof input.appVersion === 'string' ? input.appVersion.slice(0, 32) : null,
        account: input.account
          ? {
              account_id: input.account.account_id,
              nickname: input.account.nickname,
              region: input.account.region,
            }
          : null,
        career: input.career || null,
        topTanks: input.topTanks || [],
        battleHistory: history,
        snapshots: input.snapshots || {},
        tankSnapshots: input.tankSnapshots || {},
        masterySnapshots: input.masterySnapshots || {},
        goals: input.goals || [],
        dailyGoals: input.dailyGoals || null,
        watchlist: input.watchlist || [],
        playlist: input.playlist || null,
        replayFeed: input.replayFeed || [],
        settingsBackup: cleanSettingsBackup(input.settingsBackup),
      },
      0,
      50000,
    );
  }
  function bundleNumOk(v) {
    return typeof v === 'number' && isFinite(v) && v >= 0;
  }
  function validateImportBundle(doc) {
    function bad(field) {
      return { ok: false, error: 'в экспорте повреждено поле ' + field };
    }
    if (!doc || typeof doc !== 'object' || Array.isArray(doc))
      return { ok: false, error: 'файл — не JSON-объект' };
    if (doc.format !== 'blitz-stats-export')
      return {
        ok: false,
        error: 'это не файл экспорта Blitz Stats (нет format: blitz-stats-export)',
      };
    if (doc.formatVersion !== 1)
      return { ok: false, error: 'неподдерживаемая версия экспорта: ' + doc.formatVersion };
    if (doc.appVersion != null && typeof doc.appVersion !== 'string') return bad('appVersion');
    if (doc.exportedAt != null) {
      var exportedMs = typeof doc.exportedAt === 'string' ? Date.parse(doc.exportedAt) : NaN;
      if (!isFinite(exportedMs) || exportedMs > Date.now() + 86400000) return bad('exportedAt');
    }
    if (doc.account != null) {
      if (!isPlainObject(doc.account)) return bad('account');
      if (!Number.isInteger(doc.account.account_id) || doc.account.account_id <= 0)
        return bad('account.account_id');
      if (
        typeof doc.account.nickname !== 'string' ||
        !doc.account.nickname ||
        doc.account.nickname.length > 64
      )
        return bad('account.nickname');
      if (
        doc.account.region != null &&
        ['eu', 'na', 'asia', 'ru'].indexOf(doc.account.region) === -1
      )
        return bad('account.region');
    }
    var objectFields = [
      'career',
      'snapshots',
      'tankSnapshots',
      'masterySnapshots',
      'dailyGoals',
      'playlist',
    ];
    for (var oi = 0; oi < objectFields.length; oi++) {
      var of = objectFields[oi];
      if (doc[of] != null && !isPlainObject(doc[of])) return bad(of);
    }
    var arrayLimits = {
      topTanks: 1000,
      battleHistory: 50000,
      goals: 1000,
      watchlist: 1000,
      replayFeed: 5000,
    };
    var arrayFields = Object.keys(arrayLimits);
    for (var ai = 0; ai < arrayFields.length; ai++) {
      var af = arrayFields[ai];
      if (doc[af] == null) continue;
      if (!Array.isArray(doc[af])) return bad(af);
      if (doc[af].length > arrayLimits[af])
        return {
          ok: false,
          error:
            'в экспорте слишком много записей ' + af + ' (' + doc[af].length + '), импорт отклонён',
        };
      for (var ei = 0; ei < doc[af].length; ei++) {
        if (!isPlainObject(doc[af][ei])) return bad(af + '[' + ei + ']');
      }
    }
    // Содержимое, а не только типы контейнеров: невозможные цифры в store
    // не попадают (wins>battles, winrate=500, отрицательные бои танка).
    // AV27: остатки ПВАЛ2-230 — accuracy/avgDamage/losses, история,
    // снимки, mastery, дубли watchlist/goals и капы целей.
    var capped = (v, hi) => v == null || numIn(v, 0, hi) != null;
    var intIn = (v, lo, hi) => v == null || (Number.isInteger(v) && v >= lo && v <= hi);
    if (isPlainObject(doc.career)) {
      var c = doc.career;
      var careerNums = [
        'battles',
        'wins',
        'losses',
        'regularBattles',
        'totalBattles',
        'ratedBattles',
        'ratedWins',
        'damageDealt',
        'frags',
        'xp',
      ];
      for (var ci = 0; ci < careerNums.length; ci++) {
        var cf = careerNums[ci];
        if (c[cf] != null && !bundleNumOk(c[cf])) return bad('career.' + cf);
      }
      if (!capped(c.avgDamage, 20000)) return bad('career.avgDamage');
      if (!capped(c.battles, 1000000) || !capped(c.totalBattles, 1000000))
        return bad('career.battles');
      var pctFields = ['winrate', 'ratedWinrate', 'hitRate', 'survival', 'accuracy'];
      for (var pi = 0; pi < pctFields.length; pi++) {
        var pf = pctFields[pi];
        if (c[pf] != null && (!bundleNumOk(c[pf]) || c[pf] > 100)) return bad('career.' + pf);
      }
      var careerBattles = c.battles != null ? c.battles : c.regularBattles;
      if (careerBattles != null && c.wins != null && c.wins > careerBattles)
        return bad('career.wins');
      if (careerBattles != null && c.losses != null && c.losses > careerBattles)
        return bad('career.losses');
      if (
        careerBattles != null &&
        c.wins != null &&
        c.losses != null &&
        c.wins + c.losses > careerBattles
      )
        return bad('career.losses');
      if (c.ratedBattles != null && c.ratedWins != null && c.ratedWins > c.ratedBattles)
        return bad('career.ratedWins');
      if (careerBattles != null && c.frags != null && c.frags > 7 * careerBattles)
        return bad('career.frags');
      if (careerBattles != null && c.damageDealt != null && c.damageDealt > 20000 * careerBattles)
        return bad('career.damageDealt');
    }
    var topTanks = Array.isArray(doc.topTanks) ? doc.topTanks : [];
    var seenTankIds = new Set();
    for (var ti = 0; ti < topTanks.length; ti++) {
      var tt = topTanks[ti];
      if (tt.tankId != null) {
        var tankIdNum =
          typeof tt.tankId === 'string' && /^\d+$/.test(tt.tankId) ? Number(tt.tankId) : tt.tankId;
        if (!Number.isSafeInteger(tankIdNum) || tankIdNum <= 0)
          return bad('topTanks[' + ti + '].tankId');
        if (seenTankIds.has(tankIdNum)) return bad('topTanks[' + ti + '].tankId');
        seenTankIds.add(tankIdNum);
      }
      if (!capped(tt.battles, 1000000) || !capped(tt.wins, 1000000))
        return bad('topTanks[' + ti + '].battles');
      if (tt.winrate != null && (!bundleNumOk(tt.winrate) || tt.winrate > 100))
        return bad('topTanks[' + ti + '].winrate');
      if (tt.wins != null && tt.battles != null && tt.wins > tt.battles)
        return bad('topTanks[' + ti + '].wins');
      if (!capped(tt.avgDamage, 20000)) return bad('topTanks[' + ti + '].avgDamage');
      if (!intIn(tt.mastery, 0, 4)) return bad('topTanks[' + ti + '].mastery');
      if (tt.name != null && (typeof tt.name !== 'string' || tt.name.length > 128))
        return bad('topTanks[' + ti + '].name');
    }
    var history = Array.isArray(doc.battleHistory) ? doc.battleHistory : [];
    for (var hi2 = 0; hi2 < history.length; hi2++) {
      var h = history[hi2];
      if (!intIn(h.battles, 0, 100000) || !intIn(h.wins, 0, 100000))
        return bad('battleHistory[' + hi2 + ']');
      if (h.wins != null && h.battles != null && h.wins > h.battles)
        return bad('battleHistory[' + hi2 + '].wins');
      if (h.damage != null && (!bundleNumOk(h.damage) || h.damage > 20000 * (h.battles || 1)))
        return bad('battleHistory[' + hi2 + '].damage');
      if (!intIn(h.frags, 0, 7 * (h.battles || 1))) return bad('battleHistory[' + hi2 + '].frags');
      if (h.at != null && !isFinite(new Date(h.at).getTime()))
        return bad('battleHistory[' + hi2 + '].at');
      if (h.tank != null && (typeof h.tank !== 'string' || h.tank.length > 128))
        return bad('battleHistory[' + hi2 + '].tank');
    }
    var snapshots = isPlainObject(doc.snapshots) ? doc.snapshots : {};
    var snapDates = Object.keys(snapshots);
    if (snapDates.length > 5000) return bad('snapshots');
    for (var si = 0; si < snapDates.length; si++) {
      var snap = snapshots[snapDates[si]];
      if (!isValidDateStr(snapDates[si]) || !isPlainObject(snap)) return bad('snapshots');
      if (!capped(snap.battles, 1000000) || !capped(snap.wins, 1000000))
        return bad('snapshots.' + snapDates[si]);
      if (snap.wins != null && snap.battles != null && snap.wins > snap.battles)
        return bad('snapshots.' + snapDates[si] + '.wins');
      if (snap.winrate != null && pctOrNull(snap.winrate) == null)
        return bad('snapshots.' + snapDates[si] + '.winrate');
      if (!capped(snap.avgDamage, 20000)) return bad('snapshots.' + snapDates[si] + '.avgDamage');
      if (
        snap.damage != null &&
        (!bundleNumOk(snap.damage) || (snap.battles != null && snap.damage > 20000 * snap.battles))
      )
        return bad('snapshots.' + snapDates[si] + '.damage');
    }
    var masterySnaps = isPlainObject(doc.masterySnapshots) ? doc.masterySnapshots : {};
    var masteryDates = Object.keys(masterySnaps);
    if (masteryDates.length > 5000) return bad('masterySnapshots');
    for (var mi = 0; mi < masteryDates.length; mi++) {
      var mday = masterySnaps[masteryDates[mi]];
      if (!isValidDateStr(masteryDates[mi]) || !isPlainObject(mday)) return bad('masterySnapshots');
      var mids = Object.keys(mday);
      for (var mj = 0; mj < mids.length; mj++) {
        if (!intIn(mday[mids[mj]], 0, 4) || mday[mids[mj]] == null)
          return bad('masterySnapshots.' + masteryDates[mi]);
      }
    }
    var tankSnaps = isPlainObject(doc.tankSnapshots) ? doc.tankSnapshots : {};
    var tankSnapDates = Object.keys(tankSnaps);
    if (tankSnapDates.length > 5000) return bad('tankSnapshots');
    for (var tsi = 0; tsi < tankSnapDates.length; tsi++) {
      var tday = tankSnaps[tankSnapDates[tsi]];
      if (!isValidDateStr(tankSnapDates[tsi]) || !isPlainObject(tday)) return bad('tankSnapshots');
      var tids = Object.keys(tday);
      for (var tsj = 0; tsj < tids.length; tsj++) {
        var trow = tday[tids[tsj]];
        if (!isPlainObject(trow)) return bad('tankSnapshots.' + tankSnapDates[tsi]);
        if (
          !capped(trow.b, 1000000) ||
          !capped(trow.w, 1000000) ||
          !bundleNumOk(trow.d == null ? 0 : trow.d)
        )
          return bad('tankSnapshots.' + tankSnapDates[tsi]);
        if (trow.w != null && trow.b != null && trow.w > trow.b)
          return bad('tankSnapshots.' + tankSnapDates[tsi] + '.w');
        if (trow.d != null && trow.b != null && trow.d > 20000 * trow.b)
          return bad('tankSnapshots.' + tankSnapDates[tsi] + '.d');
      }
    }
    var goals = Array.isArray(doc.goals) ? doc.goals : [];
    var seenGoalIds = new Set();
    for (var gi = 0; gi < goals.length; gi++) {
      var goal = goals[gi];
      if (
        typeof goal.id !== 'string' ||
        !goal.id ||
        goal.id.length > 64 ||
        seenGoalIds.has(goal.id) ||
        numIn(goal.target, 0, 1000000000) == null ||
        goal.target <= 0
      )
        return bad('goals[' + gi + ']');
      seenGoalIds.add(goal.id);
    }
    var watchlist = Array.isArray(doc.watchlist) ? doc.watchlist : [];
    var seenWatchIds = new Set();
    for (var wi = 0; wi < watchlist.length; wi++) {
      var w = watchlist[wi];
      var wid = w.account_id != null ? w.account_id : w.accountId;
      if (wid != null) {
        if (!Number.isSafeInteger(wid) || wid <= 0 || seenWatchIds.has(wid))
          return bad('watchlist[' + wi + ']');
        seenWatchIds.add(wid);
      }
      if (
        w.nickname != null &&
        (typeof w.nickname !== 'string' || !w.nickname.trim() || w.nickname.length > 64)
      )
        return bad('watchlist[' + wi + '].nickname');
      if (wid == null && w.nickname == null) return bad('watchlist[' + wi + ']');
      if (w.winrate != null && pctOrNull(w.winrate) == null)
        return bad('watchlist[' + wi + '].winrate');
    }
    var replayFeed = Array.isArray(doc.replayFeed) ? doc.replayFeed : [];
    for (var ri = 0; ri < replayFeed.length; ri++) {
      var rf = replayFeed[ri];
      if (!capped(rf.damage, 20000) || !capped(rf.credits, 1000000))
        return bad('replayFeed[' + ri + ']');
      if (rf.result != null && ['win', 'loss', 'draw'].indexOf(rf.result) === -1)
        return bad('replayFeed[' + ri + '].result');
    }
    // Импорт — второй рубеж: секреты из чужого/старого файла вырезаются
    // по всему бандлу до попадания в хранилище.
    var clean = stripBundleSecrets(doc, 0, 50000);
    return {
      ok: true,
      account: clean.account || null,
      data: {
        career: clean.career || null,
        topTanks: Array.isArray(clean.topTanks) ? clean.topTanks : [],
        battleHistory: Array.isArray(clean.battleHistory) ? clean.battleHistory : [],
        snapshots: clean.snapshots || {},
        tankSnapshots: clean.tankSnapshots || {},
        masterySnapshots: clean.masterySnapshots || {},
        goals: Array.isArray(clean.goals) ? clean.goals : [],
        dailyGoals: clean.dailyGoals || null,
        watchlist: Array.isArray(clean.watchlist) ? clean.watchlist : [],
        playlist: clean.playlist || null,
        replayFeed: Array.isArray(clean.replayFeed) ? clean.replayFeed : [],
        settingsBackup: cleanSettingsBackup(doc.settingsBackup),
      },
    };
  }

  // ---------- Tier list / мета-отчёты (п.263) ----------
  // Из ТТХ файлов игры: топ по ДПМ внутри уровня+класса. Мета — это
  // базовые ТТХ без экипажа/оборудования; честно подписано.
  // 2.2.7 (баг 1): рендерер ждёт tiers МАССИВОМ [{tier, tanks: [имена]}]
  // (index.html: meta-блок делает .slice().map(t => t.tier, t.tanks)) —
  // раньше builder возвращал ОБЪЕКТ {tier: {prem, reg}} и «Прогресс»
  // падал с «(e.meta.tiers || []).slice is not a function». Топ-3 по ДПМ
  // внутри уровня 5–10 (прем+обычные вместе), только имена танков —
  // никаких tankId и [object Object]. summary — то же, что note:
  // рендерер читает pr.meta.summary.
  function metaReport(specs, names) {
    var noteText =
      'Топ по ДПМ внутри уровня (5–10) из базовых ТТХ файлов игры ' +
      (specs && specs.version ? specs.version : '11.22') +
      ' — без бонусов экипажа и оборудования. Это ориентир меты, а не рейтинг игроков.';
    if (!specs || !specs.tanks)
      return { available: false, tiers: [], note: 'нет таблицы ТТХ', summary: 'нет таблицы ТТХ' };
    if (!specs.tanks || typeof specs.tanks !== 'object' || Array.isArray(specs.tanks))
      return { available: false, tiers: [], note: 'нет таблицы ТТХ', summary: 'нет таблицы ТТХ' };
    var byTier = {};
    Object.keys(specs.tanks).forEach((id) => {
      var r = specs.tanks[id];
      if (!Array.isArray(r) || r.length < 12) return;
      var tier = r[10];
      if (!Number.isInteger(tier) || tier < 5 || tier > 10) return;
      if (numIn(r[6], 0, 20000) == null) return;
      var nm = own(names, String(id)) || own(names, Number(id)) || null;
      if (!nm || typeof nm !== 'string') return; // без имени танк в мета-отчёт не попадает
      (byTier[tier] = byTier[tier] || []).push({ name: nm, dpm: r[6] });
    });
    var tiers = Object.keys(byTier)
      .map((t) => Number(t))
      .sort((a, b) => b - a)
      .map((tier) => {
        var top = byTier[tier]
          .slice()
          .sort((a, b) => b.dpm - a.dpm)
          .slice(0, 3)
          .map((x) => x.name);
        return { tier: tier, tanks: top };
      })
      .filter((t) => t.tanks.length > 0);
    return {
      available: true,
      tiers: tiers,
      version: specs.version || '11.22',
      note: noteText,
      summary: noteText,
    };
  }

  // ---------- Полная коллекция медалей (п.265) ----------
  // all: список из encyclopedia/achievements [{id, name, ...}];
  // owned: карта из account/achievements {achievement_id: count}.
  function medalsCollection(all, owned) {
    var list = Array.isArray(all) ? all : [];
    var ownedMap = owned && typeof owned === 'object' ? owned : {};
    if (!list.length)
      return {
        available: false,
        note: 'Список всех медалей не загружен (encyclopedia/achievements).',
      };
    var ownedCount = 0;
    var seenIds = new Set();
    var rows = [];
    list.forEach((a) => {
      if (!a || typeof a !== 'object') return;
      var id = a.achievement_id != null ? a.achievement_id : a.id;
      if (id == null || seenIds.has(String(id))) return; // дубли id не двоят owned/total
      seenIds.add(String(id));
      var rawCount = own(ownedMap, String(id));
      var count = Number.isInteger(rawCount) && rawCount > 0 ? Math.min(rawCount, 1000000) : 0;
      if (count > 0) ownedCount++;
      rows.push({
        id: id,
        name: a.name || a.achievement_id || 'Медаль #' + id,
        count: count,
        owned: count > 0,
      });
    });
    if (!rows.length)
      return {
        available: false,
        note: 'Список всех медалей не загружен (encyclopedia/achievements).',
      };
    return {
      available: true,
      total: rows.length,
      owned: ownedCount,
      pct: rows.length ? Math.round((100 * ownedCount) / rows.length) : 0,
      rows: rows.sort((a, b) => b.owned - a.owned || b.count - a.count),
      note: 'Всего видов медалей — по официальным данным. Медали, которых нет, показаны как «не получена».',
    };
  }

  // ---------- Playlist/Mixer/Guess — развлечения (п.268) ----------
  // rng()=1 / NaN не должны давать индекс за границей (undefined/краш).
  function rngIndex(r, len) {
    var v = r();
    if (!isNum(v)) v = 0;
    return Math.min(len - 1, Math.max(0, Math.floor(v * len)));
  }
  function mixerPick(tankIds, rng) {
    var list = (Array.isArray(tankIds) ? tankIds : []).filter((id) => id != null);
    if (!list.length) return null;
    var r = typeof rng === 'function' ? rng : Math.random;
    return list[rngIndex(r, list.length)];
  }
  // quizRound: 4 варианта одного уровня (±1) — угадать танк по иконке.
  // tanks: [{tankId, name, tier}]; answerId — правильный.
  function quizRound(tanks, rng) {
    var seenQuizIds = new Set();
    var list = (Array.isArray(tanks) ? tanks : []).filter((t) => {
      if (!t || t.tankId == null || !t.name || seenQuizIds.has(String(t.tankId))) return false;
      seenQuizIds.add(String(t.tankId));
      return true;
    });
    if (list.length < 4) return { available: false, note: 'Нужно минимум 4 танка для викторины.' };
    var r = typeof rng === 'function' ? rng : Math.random;
    var answer = list[rngIndex(r, list.length)];
    var pool = list.filter(
      (t) => t.tankId !== answer.tankId && Math.abs((t.tier || 0) - (answer.tier || 0)) <= 1,
    );
    if (pool.length < 3) pool = list.filter((t) => t.tankId !== answer.tankId);
    var options = [answer];
    while (options.length < 4 && pool.length) {
      var pick = pool.splice(rngIndex(r, pool.length), 1)[0];
      options.push(pick);
    }
    for (var i = options.length - 1; i > 0; i--) {
      var j = rngIndex(r, i + 1);
      var tmp = options[i];
      options[i] = options[j];
      options[j] = tmp;
    }
    var optionRows = options.map((t) => ({ tankId: t.tankId, name: t.name, tier: t.tier }));
    return {
      available: true,
      // AV01: текстовый вопрос для потребителей без рендера кнопок;
      // desktop рендерит options кнопками.
      question:
        'Угадай танк' +
        (answer.tier ? ' уровня ' + answer.tier : '') +
        '. Варианты: ' +
        optionRows.map((o) => o.name).join(', ') +
        '.',
      answerId: answer.tankId,
      answerName: answer.name,
      options: optionRows,
    };
  }

  return {
    WN8_SOURCE: WN8_SOURCE,
    WN8_SOURCE_URL: WN8_SOURCE_URL,
    WOTNEWS_REJECTED: WOTNEWS_REJECTED,
    LESTA_NOTE: LESTA_NOTE,
    SLOGAN: SLOGAN,
    CREDIT_NOTE: CREDIT_NOTE,
    OBS_INSTRUCTIONS: OBS_INSTRUCTIONS,
    normalCdf: normalCdf,
    decodeAveragesPb: decodeAveragesPb,
    averagesFromJson: averagesFromJson,
    expectedPerBattle: expectedPerBattle,
    calculateWN8: calculateWN8,
    wn8Label: wn8Label,
    wn8ForTank: wn8ForTank,
    wn8Overall: wn8Overall,
    percentileApprox: percentileApprox,
    rankBar: rankBar,
    averagePlayerRow: averagePlayerRow,
    evolutionFromSnapshots: evolutionFromSnapshots,
    evolutionSvg: evolutionSvg,
    clanAverages: clanAverages,
    clanCompare: clanCompare,
    RADAR_AXES: RADAR_AXES,
    radarPoints: radarPoints,
    radarSvg: radarSvg,
    coachPlan: coachPlan,
    coachPrompt: coachPrompt,
    tankSpec: tankSpec,
    compareSpecs: compareSpecs,
    equipmentAdvice: equipmentAdvice,
    peekabooInfo: peekabooInfo,
    milestones: milestones,
    masteryProgress: masteryProgress,
    grindAdvice: grindAdvice,
    watchlistSort: watchlistSort,
    watchlistValidate: watchlistValidate,
    dailyPlaylist: dailyPlaylist,
    consistency: consistency,
    performanceScore: performanceScore,
    periodVsCareer: periodVsCareer,
    economyFromReplays: economyFromReplays,
    streamerEmbedUrl: streamerEmbedUrl,
    buildExportBundle: buildExportBundle,
    validateImportBundle: validateImportBundle,
    metaReport: metaReport,
    medalsCollection: medalsCollection,
    mixerPick: mixerPick,
    quizRound: quizRound,
  };
});
