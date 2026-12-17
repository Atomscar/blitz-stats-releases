// p1-features-core2.js — 2.3.0, распил порция 2: WN8/percentile/rankBar/
// biome-ignore-all format: уплотнённое ядро (лимит 550 строк); только переносы, код прежний.
// averagePlayerRow/evolutionFromSnapshots/evolutionSvg, UMD как родитель.
((root, factory) => {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(require('./p1-features-core.js'));
  else root.P1FeaturesCore2 = factory(root.P1FeaturesCore);
})(typeof self !== 'undefined' ? self : this, (Core) => {
  var isArr = Core.isArr, isInt = Core.isInt, oKeys = Core.oKeys, mRound = Core.mRound,
      mMin = Core.mMin, mMax = Core.mMax, WN8_SOURCE = Core.WN8_SOURCE, isNum = Core.isNum,
      pluralRu = Core.pluralRu, round = Core.round, pct2 = Core.pct2, escHtml = Core.escHtml,
      numIn = Core.numIn, pctOrNull = Core.pctOrNull, isPastDateStr = Core.isPastDateStr,
      normalCdf = Core.normalCdf, expectedPerBattle = Core.expectedPerBattle,
      wn8Label = Core.wn8Label, calculateWN8 = Core.calculateWN8;
  var numFmt230Cache = {}; /* ПDH0826D16-ZI04 sweep: форматтер подписей оси кэшируется по локали/знакам */
  var numFmt230 = (locale, minFrac) => { var k = locale + '|' + minFrac; if (!numFmt230Cache[k]) numFmt230Cache[k] = new Intl.NumberFormat(locale, { minimumFractionDigits: minFrac, maximumFractionDigits: 1 }); return numFmt230Cache[k]; };
  function wn8Overall(playerTanks, averages) {
    var tanks = isArr(playerTanks) ? playerTanks : [];
    var pl = { damage_dealt: 0, battles: 0, spotted: 0, frags: 0, dropped_capture_points: 0, wins: 0 };
    var ex = { damage_dealt: 0, battles: 0, spotted: 0, frags: 0, dropped_capture_points: 0, wins: 0 };
    var used = 0, missingSpotted = 0, noAvg = 0, invalidPlayer = 0, totalBattles = 0, noId = 0, conflictAvg = 0, conflictTank = 0, estimatedUsed = 0, invalidBattles = 0; var invalidBattlesIds = new Set(); // DH1114-FK06/FK08 + DH1719-LQ08 + П28LO28 LU02 + П29PX02
    var byTankId = /* @__PURE__ */ new Map();
    var noIdRows = [];
    var noIdSeen = /* @__PURE__ */ new Set();
    // ПLS8/LS9/LS13-230: канонический id в дедупе/lookup; бои выше капа — не факт.
    var canonTankId = (rawId) => {
      var n =
        typeof rawId === 'string' && /^\d+$/.test(rawId.trim()) ? Number(rawId.trim()) : rawId;
      return Number.isSafeInteger(n) && n > 0 ? n : null;
    };
    var avgByCanon = new Map();
    var avgConflict = new Set(); // DH1114-FK08: '049'/'49' с разным mu — конфликт, не first-wins
    if (averages && averages.tanks && typeof averages.tanks === 'object') {
      oKeys(averages.tanks).forEach((k) => {
        var cid = canonTankId(k);
        if (cid == null) return;
        if (!avgByCanon.has(cid)) { avgByCanon.set(cid, averages.tanks[k]); return; } var muA = (avgByCanon.get(cid) || {}).mu || {}, muB = (averages.tanks[k] || {}).mu || {};
        if (!['battles', 'damage_dealt', 'spotted', 'frags', 'dropped_capture_points', 'wins'].every((f) => muA[f] === muB[f]) || !!(avgByCanon.get(cid) || {}).estimated !== !!(averages.tanks[k] || {}).estimated) avgConflict.add(cid); // П28LO28 LU02/LU03
      });
    }
    tanks.forEach((t) => {
      if (!t || typeof t !== 'object') return;
      // Конфликт форм id танка — карантин: счётчики могли принадлежать
      // другому танку с другим эталоном, WN8 по угаданному не считается.
      var idFormA = t.tankId != null && t.tankId !== '' ? canonTankId(t.tankId) : null;
      var idFormB = t.tank_id != null && t.tank_id !== '' ? canonTankId(t.tank_id) : null;
      var idGivenA = t.tankId != null && t.tankId !== '';
      var idGivenB = t.tank_id != null && t.tank_id !== '';
      if ((idGivenA && idGivenB && (idFormA == null || idFormB == null || idFormA !== idFormB))) {
        conflictTank++;
        if (isInt(t.battles) && t.battles > 0 && t.battles <= 1e6) totalBattles += t.battles;
        return;
      }
      if (!isInt(t.battles) || !(t.battles > 0) || t.battles > 1e6) {
        // П29PX02: невозможная строка не исчезает из покрытия молча:
        // считается пропуском (0 боёв без счётчиков — несыгранный танк, не дефект).
        var hasCountersPX = ['wins', 'damage', 'frags', 'spotted', 'droppedCapture'].some((f) => isNum(t[f]) && t[f] > 0);
        var impossiblePX = t.battles > 1e6 || (isNum(t.battles) && t.battles < 0) || (isNum(t.battles) && t.battles > 0 && !isInt(t.battles)) || (!(t.battles > 0) && hasCountersPX);
        if (impossiblePX) { var idPX = canonTankId(t.tankId != null ? t.tankId : t.tank_id); var keyPX = idPX != null ? 'id' + idPX : 'row' + [t.battles, t.wins, t.damage].join('|'); if (!invalidBattlesIds.has(keyPX)) { invalidBattlesIds.add(keyPX); invalidBattles++; } }
        return;
      }
      var normId = canonTankId(t.tankId != null ? t.tankId : t.tank_id);
      if (normId == null) {
        // HN10-230: точная копия строки без id — один танк, не трижды бои.
        var dupKey = [t.battles, t.wins, t.damage, t.spotted, t.frags, t.droppedCapture].join('|');
        if (!noIdSeen.has(dupKey)) {
          noIdSeen.add(dupKey);
          noIdRows.push(t);
        }
        return;
      }
      var prevRow = byTankId.get(normId);
      var rowValid = (r) => isInt(r.wins) && r.wins >= 0 && r.wins <= r.battles && isInt(r.damage) && r.damage >= 0 && r.damage / r.battles <= 2e4 && isInt(r.frags) && r.frags >= 0 && r.frags <= (r.battles > 0 ? Math.max(7 * r.battles, 14) : 0) && isInt(r.spotted) /* DH0109D17-ZLO03 */ && r.spotted >= 0 && r.spotted <= 7 * r.battles && isInt(r.droppedCapture) && r.droppedCapture >= 0 && r.droppedCapture <= 20 * r.battles;
      // DH1719-LQ08: равные бои и разные счётчики одного танка —
      // конфликт: танк исключается целиком, порядок строк не решает WN8.
      if (prevRow && rowValid(t) && rowValid(prevRow) && t.battles === prevRow.battles && ['wins', 'damage', 'spotted', 'frags', 'droppedCapture'].some((f) => t[f] !== prevRow[f])) { byTankId.set(normId, Object.assign({}, t, { __canonId: normId, __conflictTank: true })); return; }
      if (prevRow && prevRow.__conflictTank) return;
      if (!prevRow || (rowValid(t) && !rowValid(prevRow)) || (rowValid(t) === rowValid(prevRow) && t.battles > prevRow.battles))
        byTankId.set(normId, Object.assign({}, t, { __canonId: normId }));
    });
    var dedupedTanks = Array.from(byTankId.values()).concat(noIdRows);
    dedupedTanks.forEach((t) => {
      totalBattles += t.battles;
      // ПMA7-230: физические капы счётчиков — до эталонов, с настоящей причиной.
      if (
        (isNum(t.damage) && t.damage / t.battles > 2e4) ||
        (isNum(t.spotted) && t.spotted / t.battles > 7) ||
        (isNum(t.frags) && t.frags / t.battles > 7) ||
        (isNum(t.droppedCapture) && t.droppedCapture / t.battles > 20)
      ) {
        invalidPlayer++;
        return;
      }
      if (t.__canonId == null) { noId++; noAvg++; return; } // DH1114-FK06: своя причина/ счётчик
      if (t.__conflictTank) { conflictTank++; noAvg++; return; } // DH1719-LQ08
      if (avgConflict.has(t.__canonId)) { conflictAvg++; noAvg++; return; } // DH1114-FK08
      var avg = avgByCanon.get(t.__canonId);
      if (!avg || !avg.mu || !(avg.mu.battles > 0)) {
        noAvg++;
        return;
      }
      var muFields = ['damage_dealt', 'spotted', 'frags', 'dropped_capture_points', 'wins'];
      var muOk = muFields.every((f) => isNum(avg.mu[f]) && avg.mu[f] >= 0);
      if (muOk && (avg.mu.spotted > 7 * avg.mu.battles || avg.mu.frags > 7 * avg.mu.battles || avg.mu.dropped_capture_points > 20 * avg.mu.battles || avg.mu.damage_dealt > 2e4 * avg.mu.battles || avg.mu.damage_dealt / avg.mu.battles < 100 || avg.mu.spotted / avg.mu.battles < 0.05 || avg.mu.frags / avg.mu.battles < 0.05 || avg.mu.dropped_capture_points / avg.mu.battles < 0.01 || avg.mu.wins / avg.mu.battles < 0.2 || avg.mu.wins / avg.mu.battles > 0.8)) muOk = false; /* DH1814D16-ZGH01 + DH1926D16-ZHL01 полы spotted/frags/dropped в общем WN8 */
      if (!muOk || avg.mu.wins > avg.mu.battles) {
        noAvg++;
        return;
      }
      if (
        !isNum(t.spotted) ||
        t.spotted < 0 ||
        !isNum(t.damage) ||
        t.damage < 0 || // CK10: отсутствующие frags/wins/dropped — танк пропускается.
        !isNum(t.frags) ||
        t.frags < 0 ||
        !isNum(t.droppedCapture) ||
        t.droppedCapture < 0 ||
        !isInt(t.wins) ||
        t.wins < 0 ||
        t.wins > t.battles ||
        !isInt(t.frags) ||
        !isInt(t.spotted) ||
        !isInt(t.droppedCapture) ||
        !isInt(t.damage)
      ) {
        missingSpotted++;
        return;
      }
      var k = t.battles / avg.mu.battles;
      [['damage_dealt', 'damage'], ['battles', 'battles'], ['spotted', 'spotted'], ['frags', 'frags'], ['dropped_capture_points', 'droppedCapture'], ['wins', 'wins']].forEach(([a, b]) => { pl[a] += t[b]; });
      ['damage_dealt', 'spotted', 'frags', 'dropped_capture_points', 'wins'].forEach((f) => { ex[f] += avg.mu[f] * k; });
      ex.battles += t.battles;
      used++;
      if (avg.estimated === true) estimatedUsed++; // П28LO28 LU02
    });
    var coveragePct = totalBattles > 0 ? round((100 * pl.battles) / totalBattles, 1) : 0;
    if ((pl.battles < totalBattles || invalidBattles > 0) && coveragePct >= 100) coveragePct = 99.9; // П29PX02 невозможные строки — покрытие не полное; DG06+П25CK-PK03 неполное — не 100%
    if (pl.battles > 0 && coveragePct <= 0) coveragePct = 0.1; // ПDH0304D16-UC01 покрытие >0 — не «0%» (страж был съеден хвостовым комментарием)
    if (!used)
      return {
        wn8: null,
        label: null,
        usedTanks: 0,
        coverageBattles: 0,
        totalBattles: totalBattles,
        coveragePct: 0,
        skippedNoAvg: noAvg, skippedNoSpotted: missingSpotted, skippedInvalidPlayer: invalidPlayer + invalidBattles, skippedNoId: noId, skippedConflictAvg: conflictAvg, skippedConflictTank: conflictTank,
        note: conflictTank ? 'Противоречивые дубли танка — танк пропущен, WN8 по нему не считается.' : conflictAvg ? 'Противоречивые дубли эталона WN8 — танк пропущен.' : '', // biome-ignore format: компактно (лимит 550)
        reason: invalidPlayer ? 'невозможные счётчики игрока — WN8 не считается' : conflictTank ? 'противоречивые дубли танка — WN8 не считается' : conflictAvg ? 'противоречивые дубли эталонных значений — WN8 не считается' : noId ? 'нет id танка — WN8 не считается' : noAvg ? 'нет эталонных значений' : 'нет данных о засветах по танкам — WN8 не считается',
      };
    // П27GK-XK01: паритет exe — WN8 малой выборки не публикуется точной
    // цифрой (гейт от 10 боёв покрытия, как section-a13).
    if (pl.battles < 10)
      return {
        wn8: null,
        label: null,
        usedTanks: used,
        coverageBattles: pl.battles,
        totalBattles: totalBattles,
        coveragePct: coveragePct,
        skippedNoAvg: noAvg, skippedNoSpotted: missingSpotted, skippedInvalidPlayer: invalidPlayer + invalidBattles, skippedNoId: noId, skippedConflictAvg: conflictAvg, skippedConflictTank: conflictTank,
        estimated: estimatedUsed > 0, estimatedTanks: estimatedUsed, // П28LO28 LU02
        note: 'Мало боёв для WN8: ' + pl.battles.toLocaleString('ru-RU') + ' из 10 — цифра по такой выборке была бы шумом.' + (estimatedUsed > 0 ? ' Часть эталонов оценочная.' : ''),
        reason: 'мало боёв (' + pl.battles.toLocaleString('ru-RU') + ' из 10) — WN8 не считается',
      };
    var v = calculateWN8(ex, pl);
    var wn8Rounded = v == null ? null : mRound(v); // DH0909-DG04
    var groupedInvalidRows = invalidBattles.toLocaleString('ru-RU');
    var groupedEstimatedRows = estimatedUsed.toLocaleString('ru-RU');
    return {
      wn8: wn8Rounded,
      reason:
        v == null
          ? invalidPlayer
            ? 'невозможные счётчики игрока — WN8 не считается'
            : 'неполные или невозможные эталонные значения — WN8 не считается'
          : null,
      label: wn8Label(wn8Rounded),
      usedTanks: used,
      coverageBattles: pl.battles,
      totalBattles: totalBattles,
      coveragePct: coveragePct,
      skippedNoAvg: noAvg, skippedNoSpotted: missingSpotted, skippedInvalidPlayer: invalidPlayer + invalidBattles, skippedNoId: noId, skippedConflictAvg: conflictAvg, skippedConflictTank: conflictTank,
      estimated: estimatedUsed > 0, estimatedTanks: estimatedUsed, // П28LO28 LU02
      note: (invalidBattles > 0 ? 'Невозможных строк танков пропущено: ' + groupedInvalidRows + ' — покрытие только по валидным строкам. ' : '') + (estimatedUsed > 0 ? 'Часть эталонов оценочная (' + groupedEstimatedRows + ' танк.) — WN8 приблизительный. ' : '') + (pl.battles < totalBattles ? 'WN8 посчитан по ' + pl.battles.toLocaleString('ru-RU') + ' ' + pluralRu(pl.battles, 'бою', 'боям', 'боям') + ' из ' + totalBattles.toLocaleString('ru-RU') + ' (' + String(coveragePct).replace('.', ',') + '% покрытия) — остальные танки без id, эталона, с противоречивым эталоном или без засветов.' : ''), // П26DV-TF04 + П28LO28 LU02
    };
  }
  function percentileApprox(playerAvg, expAvg, sigma, battles) {
    if (!isNum(playerAvg) || !isNum(expAvg) || !isNum(sigma) || sigma <= 0) return null;
    // ПDH1049D15-YR05: нулевое среднее и sigma ниже 1% среднего —
    // битый эталон (процентиль 99 из шума), честный null. Пол
    // относительный: шкалы урона и винрейта (%) обе целы.
    if (playerAvg < 0 || playerAvg > 2e4 || expAvg < 20 || expAvg > 2e4 || sigma > 2e4 || (expAvg < 100 && sigma > 50) || sigma < expAvg * 0.01) return null; /* DH1926D16-ZHL08 sigma процента не выше 50 п.п. */ // пол среднего: винрейт от 20%, урон вызывающий проверяет от 100
    if (!isInt(battles) || battles < 10 || battles > 1e6) return null;
    // ПLS10-230: sigma->0 не инвертирует процентиль (z клампится).
    var zRaw = (playerAvg - expAvg) / sigma;
    var z = zRaw === Infinity ? 10 : zRaw === -Infinity ? -10 : mMax(-10, mMin(10, zRaw));
    var cdf = normalCdf(z);
    return {
      z: round(z, 2),
      percentile: cdf == null ? (z >= 0 ? 99 : 1) : mMax(1, mMin(99, mRound(cdf * 100))), // П25CK-PK04: конечный z — не ровно 100/0
      approx: true,
    };
  }
  function rankBar(playerAvg, expAvg, sigma, battles) {
    // Полоса — по среднему урону: эталон ниже 100 невозможен.
    var p = isNum(expAvg) && expAvg >= 100 ? percentileApprox(playerAvg, expAvg, sigma, battles) : null;
    if (!p)
      return {
        available: false,
        // KY08-230: NaN/мусор боёв называется боями, не эталонами.
        reason:
          !isInt(battles) || battles < 0
            ? 'нет данных о боях — полоса не считается'
            : battles < 10
              ? 'меньше 10 боёв — полоса не считается (шум)'
              : 'нет эталонных значений для этого танка',
      };
    // П27GK-XK04 + ПDH1049D15-YR04: полоса по точному z, не по
    // округлённому до сотых p.z: знак малого z не теряется.
    var zExact = mMax(-10, mMin(10, (playerAvg - expAvg) / sigma));
    var band =
      zExact >= 1.2815515655446004
        ? 'Топ-10% игроков'
        : zExact >= 0.6744897501960817
          ? 'Выше 75% игроков'
          : zExact > 0
            ? 'Выше среднего'
            : zExact === 0
              ? 'На уровне среднего'
              : zExact > -0.6744897501960817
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
  function averagePlayerRow(tankId, averages) {
    // ПLS9-230: '049' находит эталон '49' (и наоборот).
    var canon =
      typeof tankId === 'string' && /^\d+$/.test(tankId.trim()) ? Number(tankId.trim()) : tankId;
    var avg = null, avgConflictRow = false; // DH1114-FK08
    if (averages && averages.tanks && Number.isSafeInteger(canon) && canon > 0) {
      oKeys(averages.tanks).forEach((k) => {
        var kk = typeof k === 'string' && /^\d+$/.test(k.trim()) ? Number(k.trim()) : k;
        if (kk !== canon) return;
        var cand = averages.tanks[k];
        if (!avg) { avg = cand; return; }
        var muA2 = (avg || {}).mu || {}, muB2 = (cand || {}).mu || {};
        if (!['battles', 'damage_dealt', 'spotted', 'frags', 'dropped_capture_points', 'wins'].every((f) => muA2[f] === muB2[f]) || !!(avg || {}).estimated !== !!(cand || {}).estimated) avgConflictRow = true; // П28LO28 LU02/LU03
      });
    }
    if (avgConflictRow) return { available: false, reason: 'противоречивые дубли эталонных значений для этого танка' };
    if (!avg || !avg.mu)
      return { available: false, reason: 'нет эталонных значений для этого танка' };
    var e = expectedPerBattle(avg.mu);
    // Невозможный эталон карточку не открывает: средний урон от 100,
    // средний винрейт 20..80%, как полы WN8 и процентиля.
    if (!e || e.damage == null || e.winrate == null || e.damage < 100 || e.winrate < 20 || e.winrate > 80) /* DH1926D16-ZHL01 frags/spotted/xp ниже пола — null в карточке, не 0 */
      return { available: false, reason: 'неполные эталонные значения для этого танка' };
    return {
      available: true,
      estimated: avg.estimated === true, // П28LO28 LU02
      expDamage: mRound(e.damage),
      expWinrate: round(e.winrate, 2),
      expFrags: e.frags == null ? null : round(e.frags, 2),
      expSpotted: e.spotted == null ? null : round(e.spotted, 2),
      expXp: e.xp == null ? null : mRound(e.xp),
      source:
        WN8_SOURCE +
        ', expected ' +
        // ПMA3-230: дата эталона не из будущего и не до выхода Blitz.
        (isNum(averages.time) &&
        isFinite(new Date(averages.time).getTime()) &&
        averages.time >= Date.UTC(2014, 0, 1) &&
        averages.time <= Date.now() + 864e5
          ? new Date(averages.time).toISOString().slice(0, 10)
          : '—') +
        (avg.estimated === true ? ', оценочный эталон' : ''), // П28LO28 LU02
    };
  }
  function evolutionFromSnapshots(snapshots) {
    var dates = oKeys(snapshots || {})
      // KY07-230: снимки до выхода Blitz (2014) — битый импорт.
      .filter((d) => isPastDateStr(d) && d >= '2014-01-01')
      .sort();
    var points = [];
    var prev = null, prevDate = null;
    var pendingLB = null; // П28LB28-LH05
    dates.forEach((d) => {
      var s = snapshots[d];
      if (!s || typeof s !== 'object' || isArr(s)) return;
      // ПMA3-230: кап карьеры 1e6, как в остальных модулях.
      if (!isInt(s.battles) || s.battles < 0 || s.battles > 1e6) return;
      if (s.wins != null && (!isInt(s.wins) || s.wins < 0 || s.wins > s.battles)) return;
      if (
        s.damage != null &&
        (!isInt(s.damage) || s.damage < 0 || (s.battles > 0 && s.damage / s.battles > 2e4))
      )
        return;
      if (prev) {
        var db = (s.battles || 0) - (prev.battles || 0);
        // Коррекция числителей вверх при равных боях — новая база (как exe trend);
        // падение накопительного счётчика без отката боёв базой не становится.
        if (db === 0 && ((isNum(s.wins) && isNum(prev.wins) && s.wins < prev.wins) ||
          (isNum(s.damage) && isNum(prev.damage) && s.damage < prev.damage) ||
          (prev.wins != null && s.wins == null) || (prev.damage != null && s.damage == null))) return;
        if (db > 0) {
          var dwRaw = isNum(s.wins) && isNum(prev.wins) ? s.wins - prev.wins : null;
          var ddRaw = isNum(s.damage) && isNum(prev.damage) ? s.damage - prev.damage : null;
          if (
            (dwRaw != null && (dwRaw < 0 || dwRaw > db)) ||
            (ddRaw != null && (ddRaw < 0 || ddRaw / db > 2e4))
          ) {
            // KY06-230: откат счётчиков не становится новой базой.
            return;
          }
          var dw = dwRaw;
          var dd = ddRaw;
          // AR1-230 + П25CZ-RC01: startDate — первый покрытый день (после прошлого снимка), интервалы не перекрываются на граничном дне.
          var spanDays = Math.max(1, Math.round((Date.parse(d) - Date.parse(prevDate)) / 864e5));
          var pointLB = {
            date: new Date(Date.parse(d) - (spanDays - 1) * 864e5).toISOString().slice(0, 10),
            startDate: new Date(Date.parse(prevDate) + 864e5).toISOString().slice(0, 10),
            endDate: d,
            spanDays: spanDays,
            battles: db,
            wins: dw,
            winrate: dw == null ? null : pct2(dw, db),
            avgDamage: dd == null ? null : mRound(dd / db),
            cumBattles: s.battles || 0,
            // GE19-230: cum-значения считаем из счётчиков снимка.
            cumWinrate:
              isNum(s.wins) && s.battles > 0 ? pct2(s.wins, s.battles) : pctOrNull(s.winrate),
            cumAvgDamage:
              s.battles > 0 && isNum(s.damage) && s.damage >= 0
                ? numIn(mRound(s.damage / s.battles), 0, 2e4)
                : numIn(s.avgDamage, 0, 2e4),
            wn8: numIn(s.wn8, 0, 1e4),
          };
          // П28LB28-LH05: промежуточный снимок без побед/урона не теряет
          // известный итог концов: интервалы сливаются в одну точку до
          // возвращения счётчика, а не фабрикуют победы по частям.
          // biome-ignore format: компактно (лимит строк модуля)
          var needLB = pendingLB || (dw == null && prev.wins != null) || (dd == null && prev.damage != null);
          if (!needLB) points.push(pointLB);
          else if (!pendingLB) pendingLB = { point: pointLB, baseWins: prev.wins, baseDamage: prev.damage, parts: [Object.assign({}, pointLB)] } /* П28LB28-LH05 части — копии, слитая точка их не мутирует */;
          else {
            var ppLB = pendingLB.point;
            ppLB.battles += pointLB.battles; ppLB.spanDays += pointLB.spanDays; ppLB.endDate = pointLB.endDate;
            ppLB.cumBattles = pointLB.cumBattles; ppLB.cumWinrate = pointLB.cumWinrate; ppLB.cumAvgDamage = pointLB.cumAvgDamage; ppLB.wn8 = pointLB.wn8;
            pendingLB.parts.push(Object.assign({}, pointLB));
            // biome-ignore format: компактно (лимит строк модуля)
            if (s.wins != null && pendingLB.baseWins != null) { var mwLB = s.wins - pendingLB.baseWins; if (mwLB >= 0 && mwLB <= ppLB.battles) { ppLB.wins = mwLB; ppLB.winrate = pct2(mwLB, ppLB.battles); } }
            // biome-ignore format: компактно (лимит строк модуля)
            if (s.damage != null && pendingLB.baseDamage != null) { var mdLB = s.damage - pendingLB.baseDamage; if (mdLB >= 0 && mdLB / ppLB.battles <= 2e4) ppLB.avgDamage = mRound(mdLB / ppLB.battles); }
            var winsDoneLB = pendingLB.baseWins == null || ppLB.wins != null;
            var dmgDoneLB = pendingLB.baseDamage == null || ppLB.avgDamage != null;
            // biome-ignore format: компактно (лимит строк модуля)
            var impossibleLB = (s.wins != null && pendingLB.baseWins != null && ppLB.wins == null) || (s.damage != null && pendingLB.baseDamage != null && ppLB.avgDamage == null);
            if (impossibleLB) { pendingLB.parts.forEach(function (pt) { points.push(pt); }); pendingLB = null; }
            else if (winsDoneLB && dmgDoneLB) { points.push(ppLB); pendingLB = null; }
          }

        }
      }
      // KY06-230: откат боёв базу не откатывает.
      if (!prev || s.battles >= prev.battles) {
        prev = s;
        prevDate = d;
      }
    });
    // П28LB28-LH05: хвост с невозвращённым счётчиком — части как есть,
    // если ни один итог не разрешился; разрешённый итог не теряется.
    // biome-ignore format: компактно (лимит строк модуля)
    if (pendingLB) { if (pendingLB.point.wins != null || pendingLB.point.avgDamage != null) points.push(pendingLB.point); else pendingLB.parts.forEach(function (pt) { points.push(pt); }); pendingLB = null; }
    if (points.length < 1)
      return {
        available: false,
        points: points,
        note:
          'Нужен минимум один снимок с боями — график начнёт копиться со дня установки. Дней с боями пока: ' +
          points.length +
          '.',
      };
    var first = points[0], last = points[points.length - 1];
    return {
      available: true,
      points: points,
      tracker: {
        from: first.startDate || first.date,
        to: last.endDate || last.date,
        // AR1/AR16-230: days — сумма покрытых span-дней точек.
        days: points.reduce((sum, p) => sum + (p.spanDays || 1), 0),
        points: points.length,
        battles: points.reduce((s, p) => s + p.battles, 0),
        // П28LB28-LH05: победы периода названы, только если известны все точки.
        wins: points.every((p) => p.wins != null) ? points.reduce((s, p) => s + p.wins, 0) : null,
        winrateDelta:
          last.cumWinrate != null && first.cumWinrate != null
            ? round(last.cumWinrate - first.cumWinrate, 2)
            : null,
        avgDamageDelta:
          last.cumAvgDamage != null && first.cumAvgDamage != null
            ? last.cumAvgDamage - first.cumAvgDamage
            : null,
      },
      note: 'Точки — дни и периоды между снимками, когда были бои. Карьера за всё время — из первого и последнего снимков.',
    };
  }
  // FP03-230: краевая честность процента эволюции, как основной pct:
// 99,999 не печатается «100,00%», 0,001 — не «0,00%» (ровно 100/0 — честно).
  var normLangZLV0144 = function (v) { var l = typeof v === 'string' ? v.trim().toLowerCase().split(/[-_]/)[0] : ''; return l === 'ua' ? 'uk' : l === 'en' || l === 'uk' || l === 'ru' ? l : 'ru'; }; // ПDH0144D17-ZLV02
  function evoPct(v, lang) { lang = normLangZLV0144(lang);
    // ПDH0849-WO01 класс: десятичное half-up (1,025 -> 1,03).
    var dec = v.toFixed(10);
    var dotAt = dec.indexOf('.');
    var hundredths = Number(dec.slice(0, dotAt)) * 100 + Number(dec.slice(dotAt + 1, dotAt + 3));
    if (dec[dotAt + 3] >= '5') hundredths += 1;
    var s = (hundredths / 100).toFixed(2);
    if (s === '100.00' && v < 100) s = '99.99';
    if (s === '0.00' && v > 0) s = '<0.01'; // П26DJ-RY04 малое ненулевое честно меньше 0,01
    return s.replace('.', lang === 'en' ? '.' : ',') + '%'; // П25CM-PR06 разделитель по локали
  }
  // П26DJ-SA02: слова графика эволюции по языку opts.lang (ru/en/uk),
  // дата — по локали (en MM/DD, ru/uk DD.MM), форма боёв — по языку.
  function evoText(lang) { lang = normLangZLV0144(lang);
    if (lang === 'en')
      return { empty: 'No data yet — history is building up.', title: 'Evolution chart by day', chart: 'Evolution chart: ', points: 'points: ', winrate: 'winrate', avgDamage: 'average damage', min: ', minimum ', max: ', maximum ', last: ', last point ', avgLevel: '50% — average level', axis: 'Axis truncated: ', history: 'History is building up — so far ', onePeriod: 'one period between snapshots', oneDay: 'one day with battles', lineLater: '; the line will appear with the second point.' };
    if (lang === 'uk')
      return { empty: 'Немає даних — історія накопичується.', title: 'Графік еволюції за днями', chart: 'Графік еволюції: ', points: 'точок: ', winrate: 'вінрейт', avgDamage: 'середня шкода', min: ', мінімум ', max: ', максимум ', last: ', остання точка ', avgLevel: '50% — середній рівень', axis: 'Вісь усічена: ', history: 'Історія накопичується — поки ', onePeriod: 'один період між знімками', oneDay: 'один день з боями', lineLater: '; лінія зʼявиться з другою точкою.' };
    return { empty: 'Нет данных — история копится.', title: 'График эволюции по дням', chart: 'График эволюции: ', points: 'точек: ', winrate: 'винрейт', avgDamage: 'средний урон', min: ', минимум ', max: ', максимум ', last: ', последняя точка ', avgLevel: '50% — средний уровень', axis: 'Ось усечена: ', history: 'История копится — пока ', onePeriod: 'один период между снимками', oneDay: 'один день с боями', lineLater: '; линия появится со второй точкой.' };
  }
  function evoBattlesWord(lang, n) { lang = normLangZLV0144(lang);
    if (lang === 'en') return n === 1 ? 'battle' : 'battles';
    if (lang === 'uk') return pluralRu(n, 'бій', 'бої', 'боїв');
    return pluralRu(n, 'бой', 'боя', 'боёв');
  }
  function evolutionSvg(points, opts) {
    opts = Object.assign({}, opts || {}, { lang: normLangZLV0144(opts && opts.lang) }); // ПDH0144D17-ZLV02 все opts.lang ниже каноничны
    if (points && !isArr(points) && isArr(points.points)) {
      // HN09-230: available:'false' — нет данных, не график.
      if (points.available != null && points.available !== true)
        return '<div class="hint" style="margin-top:6px">' + evoText(opts.lang).empty + '</div>';
      points = points.points;
    }
    if (!isArr(points)) points = [];
    // AR5/AR6/AR7-230: только реальные прошлые даты, ряд по дате.
    // ПDA0926-XM10: до 2014 боёв не было. ПDA0926-XM04: будущий или
    // обратный конец интервала — не период-факт: интервал снимается,
    // точка остаётся днём и соседей «перекрытием» не поглощает.
    points = points.filter((pt) => pt && typeof pt === 'object' && isPastDateStr(pt.date) && pt.date >= '2014-01-01')
      .map((pt) => ((pt.startDate || pt.endDate) && (!isPastDateStr(pt.startDate || pt.date) || !isPastDateStr(pt.endDate || pt.date) || (pt.startDate && pt.endDate && (pt.startDate > pt.endDate || pt.date < pt.startDate || pt.date > pt.endDate)) || (typeof pt.startDate === 'string' && pt.startDate < '2014-01-01')) ? Object.assign({}, pt, { startDate: undefined, endDate: undefined, spanDays: 1 }) : pt)) /* DH0006D17-ZKS04/ZKS05 интервал вне даты точки или до 2014 — не интервал и не ось */ // ПDH0314D16-UE06 несуществующее начало интервала — не интервал
      .slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    // DH1544-JK09: точка с 0 боёв и винрейтом — не факт (значение
    // гасится, как в charts228); дубль той же даты и интервала — одна
    // точка, последнее значение, а не третья точка в той же координате.
    // DH1614-KC04: бои целое >0, винрейт из побед (паритет charts228).
    // biome-ignore format: компактно, лимит модуля
    points = points.map((pt) => { if (isInt(pt.battles) && pt.battles > 1000000) { var scXM = 1000000 / pt.battles; pt = Object.assign({}, pt, { battles: 1000000, wins: isInt(pt.wins) && pt.wins >= 0 ? Math.min(pt.wins < pt.battles ? 999999 : 1000000, Math.max(pt.wins > 0 ? 1 : 0, Math.round(pt.wins * scXM))) : pt.wins, winsBattles: isInt(pt.winsBattles) && pt.winsBattles > 0 ? Math.max(1, Math.round(pt.winsBattles * scXM)) : pt.winsBattles }); } /* ПDA0926-XM07: кап боёв с масштабом, как exe */ if (!isInt(pt.battles) || pt.battles <= 0) return Object.assign({}, pt, { winrate: null, avgDamage: null }); if (pt.winrate === null) return pt; /* ПDA0926-XM06: явный null производителя — значение неизвестно, не пересчитываем в факт */ if (pt.wins == null) return pt; if (!isInt(pt.wins) || pt.wins < 0 || pt.wins > pt.battles) return Object.assign({}, pt, { winrate: isNum(pt.winrate) && pt.winrate >= 0 && pt.winrate <= 100 ? pt.winrate : null }); /* ПDH0759-WE07: битые wins не гасят валидное поле/урон */ var wb = isInt(pt.winsBattles) && pt.winsBattles >= pt.wins && pt.winsBattles > 0 ? Math.min(pt.winsBattles, pt.battles) : pt.battles; var wr = Number((BigInt(pt.wins) * 20000n + BigInt(wb)) / (2n * BigInt(wb))) / 100; /* ПDH2139D16-ZJB03 */ if (pt.wins < wb && wr >= 100) wr = 99.99; if (pt.wins > 0 && wr <= 0) wr = 0.01; return Object.assign({}, pt, { winrate: wr }); });
    // П26DM-230 SD0146-SD09 + ПDH0759-WE08: дубль даты+интервала — одна
    // точка слиянием (бои/победы суммой, значения по знаменателям), как
    // exe normalizePoints; точный дубль не двоится.
    const seenEvo = new Map();
    for (const pt of points) {
      const kEvo = pt.startDate ? pt.date + '|' + pt.startDate + '|' + (pt.spanDays || 1) : pt.date;
      const prevEvo = seenEvo.get(kEvo);
      if (!prevEvo) { seenEvo.set(kEvo, Object.assign({}, pt)); continue; }
      // ПDA0926-XM02: винрейт из побед производен от winsBattles — не часть идентичности записи.
      if (prevEvo.battles === pt.battles && prevEvo.wins === pt.wins && (pt.wins != null || prevEvo.winrate === pt.winrate) && prevEvo.avgDamage === pt.avgDamage) { var wbMaxXM = Math.max(isInt(prevEvo.winsBattles) ? prevEvo.winsBattles : 0, isInt(pt.winsBattles) ? pt.winsBattles : 0); if (wbMaxXM > 0) { prevEvo.winsBattles = Math.min(prevEvo.battles, wbMaxXM); if (isInt(prevEvo.wins)) { var wrXM = Number((BigInt(prevEvo.wins) * 20000n + BigInt(prevEvo.winsBattles)) / (2n * BigInt(prevEvo.winsBattles))) / 100; /* ПDH2139D16-ZJB03 */ prevEvo.winrate = prevEvo.wins < prevEvo.winsBattles && wrXM >= 100 ? 99.99 : prevEvo.wins > 0 && wrXM <= 0 ? 0.01 : wrXM; } } continue; }
      const posEvo = (v) => isInt(v) && v > 0;
      if (!posEvo(prevEvo.battles) || !posEvo(pt.battles)) { if (!posEvo(prevEvo.battles) && posEvo(pt.battles)) seenEvo.set(kEvo, Object.assign({}, pt)); continue; }
      const winsOkEvo = (q) => isInt(q.wins) && q.wins >= 0 && q.wins <= q.battles;
      const denEvo = (q, f, known) => (known ? (posEvo(q[f]) ? Math.min(q.battles, q[f]) : q.battles) : 0);
      const blendEvo = (av, ad, bv, bd) => { if (av == null) return bv; if (bv == null) return av; var s = Math.max(ad, bd) || 1; return (av * (ad / s) + bv * (bd / s)) / (ad / s + bd / s); };
      const wrEvo = (q) => (isNum(q.winrate) && q.winrate >= 0 && q.winrate <= 100 ? q.winrate : null);
      const dmgEvo = (q) => (isNum(q.avgDamage) && q.avgDamage >= 0 && q.avgDamage <= 2e4 ? q.avgDamage : null);
      const pwEvo = winsOkEvo(prevEvo), nwEvo = winsOkEvo(pt);
      const wbEvo = Math.max(pwEvo ? prevEvo.wins : 0, denEvo(prevEvo, 'winsBattles', pwEvo)) + Math.max(nwEvo ? pt.wins : 0, denEvo(pt, 'winsBattles', nwEvo));
      prevEvo.avgDamage = blendEvo(dmgEvo(prevEvo), denEvo(prevEvo, 'damageBattles', dmgEvo(prevEvo) != null), dmgEvo(pt), denEvo(pt, 'damageBattles', dmgEvo(pt) != null));
      prevEvo.winrate = pwEvo || nwEvo ? (100 * ((pwEvo ? prevEvo.wins : 0) + (nwEvo ? pt.wins : 0))) / wbEvo : blendEvo(wrEvo(prevEvo), denEvo(prevEvo, 'winrateBattles', wrEvo(prevEvo) != null), wrEvo(pt), denEvo(pt, 'winrateBattles', wrEvo(pt) != null));
      prevEvo.wins = pwEvo || nwEvo ? (pwEvo ? prevEvo.wins : 0) + (nwEvo ? pt.wins : 0) : null;
      prevEvo.winsBattles = wbEvo || undefined;
      prevEvo.battles = prevEvo.battles + pt.battles;
      // Слияние дублей кап точки не обходит суммой: счётчики и
      // знаменатель масштабируются к капу с сохранением долей.
      if (prevEvo.battles > 1000000) {
        var scaleEvo = 1000000 / prevEvo.battles;
        if (prevEvo.wins != null) prevEvo.wins = Math.max(prevEvo.wins > 0 ? 1 : 0, Math.round(prevEvo.wins * scaleEvo));
        if (prevEvo.winsBattles) prevEvo.winsBattles = Math.max(prevEvo.wins || 0, Math.round(prevEvo.winsBattles * scaleEvo));
        prevEvo.battles = 1000000;
      }
    }
    points = [...seenEvo.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    // П24AX-LS04 + ПDH0759-WE06: любое перекрытие интервалов valued-точек
    // не двоится (паритет exe layoutSeries): жадно по началу интервала,
    // span без startDate считается от date назад; null вне kept-интервала
    // остаётся разрывом линии, внутри — не рвёт период.
    if (points.some((pt) => pt.spanDays > 1)) {
      const shiftEvo = (d, n) => { const q = String(d).split('-'); return new Date(Date.UTC(+q[0], +q[1] - 1, +q[2] + n)).toISOString().slice(0, 10); };
      const ivEvo = (pt) => [pt.startDate || (pt.spanDays > 1 ? shiftEvo(pt.date, -(Math.max(1, Math.min(pt.spanDays, (Date.parse(pt.date) - Date.UTC(2014, 0, 1)) / 864e5 + 1)) - 1)) : pt.date), pt.endDate || pt.date]; // П28JO-ZY01: период >года целиком, начало не раньше 2014
      const keyEvo = opts.key === 'avgDamage' ? 'avgDamage' : 'winrate';
      const valuedEvo06 = (pt) => isNum(pt[keyEvo]) && pt[keyEvo] >= 0 && pt[keyEvo] <= (keyEvo === 'winrate' ? 100 : 2e4);
      const keepEvo = new Set(), keptIvEvo = [];
      let lastEndEvo = '';
      points.filter(valuedEvo06).slice().sort((a, b) => { const x = ivEvo(a)[0], y = ivEvo(b)[0]; return x < y ? -1 : x > y ? 1 : (b.spanDays || 1) - (a.spanDays || 1); }).forEach((pt) => { const iv = ivEvo(pt); if (!keptIvEvo.length || iv[0] > lastEndEvo) { keepEvo.add(pt); keptIvEvo.push(iv); if (iv[1] > lastEndEvo) lastEndEvo = iv[1]; } });
      points = points.filter((pt) => valuedEvo06(pt) ? keepEvo.has(pt) : !keptIvEvo.some((iv) => iv[0] <= pt.date && pt.date <= iv[1]));
    }
    // ПLS11/AR8/AR9-230: даунсэмпл корзинами с min/max и null-маркерами.
    var evoOrigValued = points.filter((pt) => isNum(pt[opts.key === 'avgDamage' ? 'avgDamage' : 'winrate'])).length; // DH1614-KC06
    // ПDA0926-XM05: края aria — исходный ряд до прореживания, не выборка корзин.
    var keyXM = opts.key === 'avgDamage' ? 'avgDamage' : 'winrate';
    var evoOrigPts = points.filter((pt) => isNum(pt[keyXM]) && pt[keyXM] >= 0 && pt[keyXM] <= (keyXM === 'winrate' ? 100 : 2e4));
    var evoOrigFirst = evoOrigPts[0] || null, evoOrigLast = evoOrigPts[evoOrigPts.length - 1] || null;
    if (points.length > 1000) {
      var key0 = opts.key === 'avgDamage' ? 'avgDamage' : 'winrate';
      var val0 = (pt) => (isNum(pt[key0]) && pt[key0] >= 0 && pt[key0] <= (key0 === 'winrate' ? 100 : 2e4) ? pt[key0] : null);
      var sampled = [], buckets = 334;
      for (var bi = 0; bi < buckets; bi++) {
        var a0 = Math.floor((bi * points.length) / buckets), b0 = Math.max(a0 + 1, Math.floor(((bi + 1) * points.length) / buckets));
        var bucket = points.slice(a0, b0), valued = bucket.filter((pt) => val0(pt) != null);
        var picks = [];
        if (valued.length) {
          picks.push(valued.reduce((x, y) => (val0(y) < val0(x) ? y : x)));
          var mx = valued.reduce((x, y) => (val0(y) > val0(x) ? y : x));
          if (mx !== picks[0]) picks.push(mx);
          if (bi === 0 && !picks.includes(valued[0])) picks.push(valued[0]); if (bi === buckets - 1 && !picks.includes(valued[valued.length - 1])) picks.push(valued[valued.length - 1]); /* ПDH2104D15-QB04 края ряда в выборке */ picks.sort((x, y) => bucket.indexOf(x) - bucket.indexOf(y));
          picks = picks.map((pt) => Object.assign({}, pt, { _evoIdx: a0 + bucket.indexOf(pt) }));
        }
        var nullIdxQB = bucket.findIndex((pt) => val0(pt) == null); if (nullIdxQB >= 0) picks.push(Object.assign({}, bucket[nullIdxQB], { winrate: null, avgDamage: null, _evoIdx: a0 + nullIdxQB })); picks.sort((x, y) => x._evoIdx - y._evoIdx); /* ПDH2104D15-QB03 null-маркер на позиции пропуска в корзине */
        sampled.push.apply(sampled, picks);
      }
      points = sampled;
    }
    // ПLS12-230: avgDamage выше капа 2e4 — не точка шкалы/aria.
    if (opts.key === 'avgDamage') {
      points = points.map((p) => {
        if (!p || typeof p !== 'object') return p;
        return isNum(p.avgDamage) && p.avgDamage >= 0 && p.avgDamage <= 2e4
          ? p
          : Object.assign({}, p, { avgDamage: null });
      });
    }
    var charts =
      typeof Charts228 !== 'undefined'
        ? Charts228
        : typeof globalThis !== 'undefined'
          ? globalThis.Charts228
          : null;
    if (charts && charts.seriesChartHtml) {
      var chartHtml = charts.seriesChartHtml(points || [], {
        metric: opts.key === 'avgDamage' ? 'avgDamage' : 'winrate',
        title: evoText(opts.lang).title,
        accountKey: opts.accountKey, // ПDA0926-XM11
      });
      // HN12-230: async Charts228 (Promise) — рисуем собственный SVG ниже.
      if (typeof chartHtml === 'string' && chartHtml) return chartHtml;
    }
    if (!points || !points.length) return '<div class="hint" style="margin-top:6px">' + evoText(opts.lang).empty + '</div>';
    var key1 = opts.key === 'avgDamage' ? 'avgDamage' : 'winrate', valid1 = (p) => { var v = p ? p[key1] : null; return isNum(v) && (key1 === 'winrate' ? v >= 0 && v <= 100 : v >= 0 && v <= 2e4) ? v : null; }, validPts = points.filter((p) => valid1(p) != null); // DH1046-FC06
    if (!validPts.length) return '<div class="hint" style="margin-top:6px">' + evoText(opts.lang).empty + '</div>';
    if (validPts.length === 1) { var p1 = validPts[0], rangeOk = p1.spanDays > 1 && p1.startDate && p1.endDate && p1.startDate >= '2014-01-01' && p1.startDate <= p1.date && p1.date <= p1.endDate && p1.startDate <= p1.endDate && isPastDateStr(p1.endDate) /* DH0006D17-ZKS04/ZKS05 */, /* ПDA0926-XM04 */ q1 = String(rangeOk ? p1.startDate : p1.date).split('-'), q2 = String(rangeOk ? p1.endDate : p1.date).split('-'), f1 = (q) => q.length === 3 ? (opts.lang === 'en' ? q[1] + '/' + q[2] + '/' + q[0] : q[2] + '.' + q[1] + '.' + q[0]) : ''; return '<div class="hint" style="margin-top:6px">' + evoText(opts.lang).history + (rangeOk ? evoText(opts.lang).onePeriod : evoText(opts.lang).oneDay) + ': ' + (key1 === 'winrate' ? evoPct(valid1(p1), opts.lang) : mRound(valid1(p1))) + ' (' + f1(q1) + (rangeOk ? ' – ' + f1(q2) : '') + ')' + evoText(opts.lang).lineLater + '</div>'; } // П24BB-ME09: обратный интервал не печатается как факт (KC03)
    var key = opts.key === 'avgDamage' ? 'avgDamage' : 'winrate';
    var isPct = key === 'winrate';
    var validVal = (p) => {
      var v = p ? p[key] : null;
      return isNum(v) && (isPct ? v >= 0 && v <= 100 : v >= 0 && v <= 2e4) ? v : null;
    };
    var W = 520, H = 170, PL = 38, PR = 10, PT = 16, PB = 24;
    var vals = points.map(validVal).filter(isNum);
    if (!vals.length)
      return '<div class="hint" style="margin-top:6px">' + evoText(opts.lang).empty + '</div>';
    var valMin = vals[0], valMax = vals[0];
    vals.forEach((v) => { if (v < valMin) valMin = v; if (v > valMax) valMax = v; });
    // П28KW28-KY04: домен — тот же алгоритм, что exe charts228-core domainFor (винрейт окно не уже 20 п.п. и span+4; урон окно не уже 400, округление до 50, потолок 20000): зеркала и основной график — одна динамика одного ряда.
    var lo = valMin, hi = valMax;
    if (isPct) { var spanKW = mMax(20, hi - lo + 4), midKW = (lo + hi) / 2; lo = midKW - spanKW / 2; hi = midKW + spanKW / 2; if (lo < 0) { hi -= lo; lo = 0; } if (hi > 100) { lo -= hi - 100; hi = 100; } lo = mMax(0, Math.floor(lo)); hi = mMin(100, Math.ceil(hi)); if (hi - lo < 10) hi = mMin(100, lo + 10); if (hi - lo < 10) lo = mMax(0, hi - 10); }
    else { var diffKW = hi / 2 - lo / 2, spanKW2 = vals.length === 1 ? mMax(400, hi * 0.4) : mMax(400, diffKW * 2 + mMax(100, diffKW * 0.6)), midKW2 = lo / 2 + hi / 2; lo = midKW2 - spanKW2 / 2; hi = midKW2 + spanKW2 / 2; if (lo < 0) { hi -= lo; lo = 0; } lo = mMax(0, Math.floor(lo / 50) * 50); hi = Math.ceil(hi / 50) * 50; if (hi <= lo) hi = lo + 400; if (hi > 2e4) { lo = mMax(0, lo - (hi - 2e4)); hi = 2e4; if (hi - lo < 400) lo = mMax(0, hi - 400); } }
    // DH-D5: ось X по календарной дате, не по индексу.
    var parseDayMs = (s) => { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof s === 'string' ? s : ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null; };
    var dayMs = points.map((p) => parseDayMs(p && (p.endDate || p.date)));
    // П26DM-230 SD0146-SD04: span-точка стоит в центре интервала startDate–endDate, как exe.
    var midMs = points.map((p) => { var a = parseDayMs(p && (p.startDate || p.date)), b = parseDayMs(p && (p.endDate || p.date)); return a != null && b != null && b >= a ? (a + b) / 2 : b; });
    var startMs = points.map((p) => parseDayMs(p && (p.startDate || p.date)));
    // ПDH0759-WE03: ось X — по точкам со значением; null-хвост не сжимает ряд.
    const valuedIdxWE = points.map((p, i) => (validVal(p) != null ? i : -1)).filter((i) => i >= 0);
    var t0 = valuedIdxWE.length ? Math.min.apply(null, valuedIdxWE.map((i) => startMs[i]).filter((v) => v != null)) : startMs[0],
      t1 = valuedIdxWE.length ? Math.max.apply(null, valuedIdxWE.map((i) => dayMs[i]).filter((v) => v != null)) : dayMs[dayMs.length - 1];
    var byDate = t0 != null && t1 != null && isFinite(t0) && isFinite(t1) && t1 > t0 && valuedIdxWE.every((i) => dayMs[i] != null && midMs[i] != null);
    var xs = (i) =>
      PL +
      (points.length === 1
        ? (W - PL - PR) / 2
        : byDate
          ? ((midMs[i] - t0) / (t1 - t0)) * (W - PL - PR)
          : (i * (W - PL - PR)) / (points.length - 1));
    var ys = (v) => PT + (1 - (v - lo) / (hi - lo || 1)) * (H - PT - PB);
    var line = '';
    var penDown = false;
    points.forEach((p, i) => {
      var v = validVal(p);
      if (v == null) {
        penDown = false;
        return;
      }
      // AR3-230: календарный пропуск >1 дня рвёт линию запасного графика.
      if (penDown && byDate && i > 0) { // DH1614-KC03/KC06: date — конец span; даунсэмпл-соседи не разрыв без пропущенных дней
        var prevPt = points[i - 1], prevEnd = dayMs[i - 1];
        // biome-ignore format: компактно, лимит модуля
        if (isPastDateStr(prevPt.endDate) && (!prevPt.startDate || prevPt.startDate <= prevPt.endDate)) { var em = /^(\d{4})-(\d{2})-(\d{2})$/.exec(prevPt.endDate); if (em) prevEnd = Math.max(prevEnd, Date.UTC(+em[1], +em[2] - 1, +em[3])); }
        var sampledPair = prevPt._evoIdx != null && p._evoIdx != null;
        if (sampledPair ? (dayMs[i] - prevEnd) / 864e5 > p._evoIdx - prevPt._evoIdx : dayMs[i] > prevEnd + 864e5) penDown = false;
      }
      line +=
        (penDown ? ' L' : (line ? ' ' : '') + 'M') + xs(i).toFixed(1) + ',' + ys(v).toFixed(1);
      penDown = true;
    });
    var step = Math.max(1, Math.ceil(points.length / 12)), circleStep = Math.max(1, Math.ceil(points.length / 100)), mnIdxQB = points.findIndex((p) => validVal(p) === valMin), mxIdxQB = points.findIndex((p) => validVal(p) === valMax), /* ПDH2104D15-QB02 экстремумы всегда с кружком */ /* П26DM-230 SD0146-SD03 */ withYear = valuedIdxWE.length > 1 && String(points[valuedIdxWE[0]].startDate || points[valuedIdxWE[0]].date).slice(0, 4) !== String(points[valuedIdxWE[valuedIdxWE.length - 1]].endDate || points[valuedIdxWE[valuedIdxWE.length - 1]].date).slice(0, 4); // ПDH0759-WE03
    // П23BR-GE01: дата только строгая YYYY-MM-DD с реальным днём;
    // мусор из импорта — «—», а не сырьё в aria-label/title.
    var fd = (d) => { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof d === 'string' ? d : ''); if (!m) return '—'; var dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return dt.getUTCFullYear() === +m[1] && dt.getUTCMonth() === +m[2] - 1 && dt.getUTCDate() === +m[3] ? (opts.lang === 'en' ? m[2] + '/' + m[3] + (withYear ? '/' + m[1].slice(2) : '') : m[3] + '.' + m[2] + (withYear ? '.' + m[1].slice(2) : '')) : '—'; },
      fdP = (p) => (p.spanDays > 1 && p.endDate && (p.startDate || p.date) >= '2014-01-01' && isPastDateStr(p.endDate) && (p.startDate || p.date) <= p.endDate ? fd(p.startDate || p.date) + '–' + fd(p.endDate) : fd(p.date)), /* ПDA0926-XM04 */
      yLabels = [lo, (lo + hi) / 2, hi].map((v) => '<text x="' + (PL - 4) + '" y="' + (ys(v) + 3).toFixed(1) + '" text-anchor="end" font-size="10" fill="var(--chart-lab,#a9b8c9)">' + escHtml(numFmt230(opts.lang === 'en' ? 'en-US' : opts.lang === 'uk' ? 'uk-UA' : 'ru-RU', v % 1 ? 1 : 0).format(v) /* ПDH0826D16-ZI04 */ + (isPct ? '%' : '')) /* П28JO-ZY05 + П28KW28-KY11: подпись = линия сетки, 52,5 не 53, тысячи сгруппированы (10 001,5) */ + '</text>').join('');
    var selRawQR = typeof globalThis !== 'undefined' && globalThis.__bsChartSel ? globalThis.__bsChartSel[key] : null; var selDayQR = selRawQR && typeof selRawQR === 'object' && opts.accountKey && selRawQR.account === opts.accountKey ? selRawQR.day : null; // П29QR29-QR05 выбор скоупится аккаунтом
    var valuedEvo = points.filter((p) => validVal(p) != null); // П24BB-ME10: диапазон aria — по точкам со значением, хвост без значения не удлиняет историю (LE01)
    // П28KW28-KY08: значение известной половины названо со знаменателем:
    // винрейт по 10 боям из 100 не читается как доля от всех ста.
    var denomTxtKW = (p) => { var den = isInt(p[isPct ? 'winsBattles' : 'damageBattles']) ? p[isPct ? 'winsBattles' : 'damageBattles'] : isPct && isInt(p.winrateBattles) ? p.winrateBattles : null; if (!(den > 0) || !isInt(p.battles) || den >= p.battles) return ''; var locKW = opts.lang === 'en' ? 'en-US' : opts.lang === 'uk' ? 'uk-UA' : 'ru-RU'; return opts.lang === 'en' ? ' (value over ' + den.toLocaleString(locKW) + ' of ' + p.battles.toLocaleString(locKW) + ' battles)' : opts.lang === 'uk' ? ' (значення за ' + den.toLocaleString(locKW) + ' боями з ' + p.battles.toLocaleString(locKW) + ')' : ' (значение по ' + den.toLocaleString(locKW) + ' ' + pluralRu(den, 'бою', 'боям', 'боям') + ' из ' + p.battles.toLocaleString(locKW) + ')'; };
    var dateKeep = new Set(), nextDateX = Infinity, ariaHead = fdP(evoOrigFirst || valuedEvo[0] || points[0]) + ' — ' + fdP(evoOrigLast || valuedEvo[valuedEvo.length - 1] || points[points.length - 1]) + ', ' + evoText(opts.lang).points + (typeof evoOrigValued !== 'undefined' && evoOrigValued > vals.length ? evoOrigValued : vals.length) + ', ';
    const lastValuedIdxWE = valuedIdxWE[valuedIdxWE.length - 1]; // ПDH0759-WE03: подпись даты — только точке со значением
    for (var di = points.length - 1; di >= 0; di--) { if (validVal(points[di]) != null && (di % step === 0 || di === lastValuedIdxWE) && !(nextDateX - xs(di) < fdP(points[di]).length * 6 + 8 && di !== lastValuedIdxWE)) { dateKeep.add(di); nextDateX = xs(di); } }
    // ПDA0926-XM12: табличная альтернатива ряда для диктора, прореживание названо.
    var srStepXM = valuedEvo.length > 100 ? Math.ceil(valuedEvo.length / 100) : 1;
    var srTableXM = '<table class="sr-only"><caption>' + escHtml(evoText(opts.lang).title) + (srStepXM > 1 ? ' (' + srStepXM + '/' + valuedEvo.length + ')' : '') + '</caption><thead><tr><th scope="col">' + (opts.lang === 'en' ? 'Date' : opts.lang === 'uk' ? 'Дата' : 'Дата') + '</th><th scope="col">' + (isPct ? evoText(opts.lang).winrate : evoText(opts.lang).avgDamage) + '</th><th scope="col">' + (opts.lang === 'en' ? 'Battles' : opts.lang === 'uk' ? 'Бої' : 'Бои') + '</th></tr></thead><tbody>' + valuedEvo.filter((_p, i) => i % srStepXM === 0 || i === valuedEvo.length - 1).map((p) => '<tr><td>' + escHtml(fdP(p)) + '</td><td>' + escHtml(isPct ? evoPct(validVal(p), opts.lang) : mRound(validVal(p))) + '</td><td>' + escHtml((isInt(p.battles) && p.battles >= 0 ? Math.min(p.battles, 1000000).toLocaleString(opts.lang === 'en' ? 'en-US' : opts.lang === 'uk' ? 'uk-UA' : 'ru-RU') : '—') + denomTxtKW(p)) + '</td></tr>') /* П28KW28-KY08 */.join('') + '</tbody></table>';
    var evoAriaZZ = evoText(opts.lang).chart + ariaHead + (isPct ? evoText(opts.lang).winrate : evoText(opts.lang).avgDamage) + evoText(opts.lang).min + (isPct ? evoPct(valMin, opts.lang) : String(round(valMin, 2)).replace('.', opts.lang === 'en' ? '.' : ',')) + evoText(opts.lang).max + (isPct ? evoPct(valMax, opts.lang) : String(round(valMax, 2)).replace('.', opts.lang === 'en' ? '.' : ',')) + evoText(opts.lang).last + (isPct ? evoPct(evoOrigLast ? evoOrigLast[key] : vals[vals.length - 1], opts.lang) : String(round(evoOrigLast ? evoOrigLast[key] : vals[vals.length - 1], 2)).replace('.', opts.lang === 'en' ? '.' : ',')); /* ПDH0929D16-ZZ03 полное доступное имя региона, как основной график */
    return (
      '<div class="chart-box evo-box" tabindex="0" role="region" aria-label="' + escHtml(evoAriaZZ) + '">' + // П29ST29-ST04 прокрутка узкого экрана, как основной график
      '<svg viewBox="0 0 ' +
      W +
      ' ' +
      H + // Z23-230: aria-label с данными (минимум/максимум/последняя точка).
      '" style="width:100%;min-width:520px;height:auto;display:block" role="group" ' +
      'aria-label="' + evoText(opts.lang).chart +
      escHtml(ariaHead) +
      (isPct ? evoText(opts.lang).winrate : evoText(opts.lang).avgDamage) +
      evoText(opts.lang).min +
      (isPct ? evoPct(valMin, opts.lang).slice(0, -1) : String(round(valMin, 2)).replace('.', opts.lang === 'en' ? '.' : ',')) +
      (isPct ? '%' : '') +
      evoText(opts.lang).max +
      (isPct ? evoPct(valMax, opts.lang).slice(0, -1) : String(round(valMax, 2)).replace('.', opts.lang === 'en' ? '.' : ',')) +
      (isPct ? '%' : '') +
      evoText(opts.lang).last +
      (isPct ? evoPct(evoOrigLast ? evoOrigLast[key] : vals[vals.length - 1], opts.lang).slice(0, -1) : String(round(evoOrigLast ? evoOrigLast[key] : vals[vals.length - 1], 2)).replace('.', opts.lang === 'en' ? '.' : ',')) +
      (isPct ? '%' : '') +
      '">' +
      (isPct && lo <= 50 && hi >= 50
        ? '<line x1="' + PL + '" y1="' + ys(50).toFixed(1) + '" x2="' + (W - PR) + '" y2="' + ys(50).toFixed(1) + '" stroke="var(--chart-lab,#a9b8c9)" stroke-dasharray="5 4" opacity="0.7"><title>' + evoText(opts.lang).avgLevel + '</title></line><text x="' + (W - PR) + '" y="' + (ys(50) - 3).toFixed(1) + '" text-anchor="end" font-size="10" fill="var(--chart-lab,#a9b8c9)">50%</text>'
        : '') +
      ((isPct && (lo > 0 || hi < 100)) || (!isPct && lo > 0) // П26EB-230 (TY08-0406): ось урона от 0 не усечена
        ? '<text x="' + (W - PR) + '" y="12" text-anchor="end" font-size="10" fill="var(--chart-lab,#a9b8c9)">' + evoText(opts.lang).axis + Math.round(lo).toLocaleString(opts.lang === 'en' ? 'en-US' : opts.lang === 'uk' ? 'uk-UA' : 'ru-RU') + '–' + Math.round(hi).toLocaleString(opts.lang === 'en' ? 'en-US' : opts.lang === 'uk' ? 'uk-UA' : 'ru-RU') + (isPct ? '%' : '') /* П28KW28-KY11 */ + '</text>' // П26DM-230 SD0146-SD02 усечение оси урона названо
        : '') +
      yLabels +
      '<path class="chart-line" d="' + /* ZO02 запасная эволюция — та же линия, что основной график */
      line +
      '" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>' +
      points
        .map((p, i) => {
          var v = validVal(p), cAria = v == null ? '' : escHtml(fdP(p)) + ': ' + escHtml(isPct ? evoPct(v, opts.lang) : mRound(v)) + ' · ' + escHtml(isInt(p.battles) && p.battles >= 0 ? p.battles.toLocaleString(opts.lang === 'en' ? 'en-US' : opts.lang === 'uk' ? 'uk-UA' : 'ru-RU') : '—') + ' ' + evoBattlesWord(opts.lang, p.battles) + escHtml(denomTxtKW(p)); /* П28KW28-KY08 */
          if (v == null || (i % circleStep !== 0 && i !== lastValuedIdxWE && i !== mnIdxQB && i !== mxIdxQB)) return ''; /* ПDA0926-XM06: последняя точка со значением */
          return (
            '<circle class="chart-point' + (selDayQR && p.date === selDayQR ? ' day-hl' : '') + '" tabindex="-1" role="button" aria-pressed="' + (selDayQR && p.date === selDayQR ? 'true' : 'false') + '" data-chart-day="' + escHtml(p.date) + '" data-tip="' + cAria + '" ' + /* ZO10 видимый тултип по тапу/клику, не только title */ // П29QR29-QR05: контракт точки основного графика
            'aria-label="' +
            cAria +
            '" cx="' +
            Math.min(W - 12, Math.max(12, xs(i))).toFixed(1) + /* ПDH0324D16-UI06 хит-кружок r=12 целиком внутри viewBox */
            '" cy="' +
            ys(v).toFixed(1) +
            '" r="12" fill="transparent" stroke="transparent" stroke-width="3"><title>' + /* П28KU28-KW06 хит-зона 24px */
            escHtml(fdP(p)) +
            ': ' +
            escHtml(isPct ? evoPct(v, opts.lang) : mRound(v)) +
            ' · ' +
            escHtml(isInt(p.battles) && p.battles >= 0 ? p.battles.toLocaleString(opts.lang === 'en' ? 'en-US' : opts.lang === 'uk' ? 'uk-UA' : 'ru-RU') : '—') +
            ' ' +
            evoBattlesWord(opts.lang, p.battles) +
            escHtml(denomTxtKW(p)) + /* П28KW28-KY08 */
            '</title></circle><circle class="chart-dot" aria-hidden="true" pointer-events="none" transform="translate(' + xs(i).toFixed(1) + ' ' + ys(v).toFixed(1) + ')" r="4" fill="var(--accent)" stroke="#0f141c" stroke-width="1.5"/>'
          );
        })
        .join('') +
      points
        .map((p, i) =>
          dateKeep.has(i) && p
            ? '<text x="' +
              (() => { const labRD = fdP(p); const anchRD = i === valuedIdxWE[0] ? 'start' : i === lastValuedIdxWE ? 'end' : 'middle'; const halfRD = labRD.length * 3 + 2; return (anchRD === 'start' ? Math.max(2, Math.min(W - labRD.length * 6 - 2, xs(i))) : anchRD === 'end' ? Math.max(labRD.length * 6 + 2, Math.min(W - 2, xs(i))) : Math.max(halfRD, Math.min(W - halfRD, xs(i)))).toFixed(1); })() + /* П29RD29-RD08 подпись периода целиком внутри viewBox по ширине текста */
              '" y="' +
              (H - 8) +
              '" text-anchor="' +
              (i === valuedIdxWE[0] ? 'start' : i === lastValuedIdxWE ? 'end' : 'middle') /* П28LH28-LK06: якорь по valued-краям, null-хвост не режет подпись */ +
              '" font-size="10" fill="var(--chart-lab,#a9b8c9)">' +
              escHtml(fdP(p)) +
              '</text>'
            : '',
        )
        .join('') +
      '</svg></div>' +
      srTableXM
    );
  }
  return {
    wn8ForTank: Core.wn8ForTank, wn8Overall: wn8Overall, percentileApprox: percentileApprox,
    rankBar: rankBar, averagePlayerRow: averagePlayerRow,
    evolutionFromSnapshots: evolutionFromSnapshots, evolutionSvg: evolutionSvg,
  };
});
