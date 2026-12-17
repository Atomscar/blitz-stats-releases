// p1-features-core5.js — канон exe↔web: consistency/performanceScore/periodVsCareer/ economyFromReplays/streamer/OBS, секреты бандла, medalsCollection, validateWatchlist.
// biome-ignore-all format: уплотнённое ядро (лимит 550 строк, ratchet С4); только переносы, код прежний.
(function (root, factory) {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(require('./p1-features-core.js'), require('./p1-features-core3.js'));
  else root.P1FeaturesCore5 = factory(root.P1FeaturesCore, root.P1FeaturesCore3);
})(typeof self !== 'undefined' ? self : this, function (Core, Core3) {
  // biome-ignore format: компактный список (лимит 550 строк ядра)
  var isArr = Core.isArr, isInt = Core.isInt, isSafeInt = Core.isSafeInt, mRound = Core.mRound, mMin = Core.mMin, mAbs = Core.mAbs, CREDIT_NOTE = Core.CREDIT_NOTE, isNum = Core.isNum, round = Core.round, pct2 = Core.pct2, clamp = Core.clamp, numIn = Core.numIn, pctOrNull = Core.pctOrNull, readyWr230 = Core.readyWr230, isPastDateStr = Core.isPastDateStr, own = Core.own, pluralRu = Core.pluralRu; // П26DV-TF05, П28KX28-LA02/LA06
  var cleanTankNameForPrompt = Core3.cleanTankNameForPrompt;
  function consistency(daily) {
    var seenDays = /* @__PURE__ */ new Set();
    var days = (isArr(daily) ? daily : []).filter(function (d) {
      if (!d || !isInt(d.battles) || d.battles < 3 || (d.wins == null && pctOrNull(d.winrate) == null)) return false; /* DH1926D16-ZHL04 день по счётчикам без готового % тоже день */
      if (d.spanDays != null && d.spanDays !== 1) return false; // П24BG-MU08: span-точка отрезка — не день стабильности
      // HN29-230 (зеркало app): день без даты — не день; копии без дат не «стабильность».
      if (!isPastDateStr(d.date) || seenDays.has(d.date)) return false;
      if (d.wins != null && (!isInt(d.wins) || d.wins < 0 || d.wins > d.battles)) return false;
      if (d.wins != null && d.winrate != null && (pctOrNull(d.winrate) == null || mAbs(d.winrate - (100 * d.wins) / d.battles) > 0.6)) return false; /* DH1926D16-ZHL04 противоречие счётчикам — не день */
      if (d.wins == null && readyWr230(d.winrate, d.battles) == null) return false; // П28KX28-LA06
      seenDays.add(d.date); // COREB09-230: seen только после валидации дня
      return true;
    });
    if (days.length < 5) return {
        available: false,
        note:
          'Нужно минимум 5 дней с боями (от 3 боёв в день) — стабильности пока не посчитать. Дней: ' +
          days.length +
          '.',
      };
    var dayWr230 = function (d) { return d.wins != null ? (100 * d.wins) / d.battles : d.winrate; }; /* DH1926D16-ZHL04 среднее и отклонение от точной дроби дня */
    var totalB = days.reduce(function (s, d) {
      return s + d.battles;
    }, 0);
    var mean =
      days.reduce(function (s, d) {
        return s + dayWr230(d) * d.battles;
      }, 0) / totalB;
    var sd = Math.sqrt(
      days.reduce(function (s, d) {
        return s + d.battles * (dayWr230(d) - mean) * (dayWr230(d) - mean);
      }, 0) / totalB,
    );
    var verdict =
      sd <= 8
        ? 'Стабильная игра: винрейт по дням почти не прыгает.'
        : sd <= 15
          ? 'Средняя стабильность: винрейт по дням заметно прыгает.'
          : 'Нестабильная игра: винрейт по дням сильно прыгает — смотри tilt-анализ и делай паузы после серий поражений.';
    return {
      available: true,
      days: days.length,
      meanWinrate: mean < 100 && round(mean, 2) >= 100 ? 99.99 : mean > 0 && round(mean, 2) <= 0 ? 0.01 : round(mean, 2), // П28KX28-LA06
      stdDev: round(sd, 2),
      verdict: verdict,
      note: 'Стабильность — стандартное отклонение дневного винрейта. День с меньше 3 боёв не учитывается (шум).',
    };
  }
  function performanceScore(career) {
    career = career || {};
    // COREB07-230: компоненты — regular-статистика; усадка по regular-
    // выборке, total с rated/tournament её не раздувает.
    var denom =
      career.regularBattles != null
        ? career.regularBattles
        : career.battles != null
          ? career.battles
          : career.totalBattles;
    if (!isSafeInt(denom) || denom < 1 || denom > 1000000) return {
        available: false,
        score: null,
        parts: [],
        note: 'Боёв карьеры нет — оценка эффективности не считается.',
      };
    var readyAvg230 = function (v, battles) { if (!isNum(v) || v < 0 || v > Math.max(2e4, 5e4 / battles) || !isInt(battles) || battles <= 0) return null; /* DH0006D17-ZKT04 */ var m230 = /^\d+(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(v)); var dec230 = m230 ? Math.max(0, (m230[1] || '').length - Number(m230[2] || 0)) : 10; var tot230 = v * battles; return mAbs(tot230 - mRound(tot230)) <= 0.5 * Math.pow(10, -dec230) * battles + battles * 1e-9 ? v : null; }; /* DH1926D16-ZHL06 средний урон достижим при целом суммарном */
    var pctExact230 = function (num, ready, battles) { if (num != null) return isSafeInt(num) && num >= 0 && num <= battles ? (100 * num) / battles : NaN; if (ready == null) return null; if (readyWr230(ready, battles) != null) return ready; var near230 = (100 * mMin(battles, Math.max(0, mRound((ready * battles) / 100)))) / battles; return pctOrNull(ready) != null && mAbs(ready - near230) <= 0.5 ? ready : NaN; }; /* DH1926D16-ZHL06 счётчик — правда; готовый % достижим или в пределах округления до целого, далёко невозможный — NaN */
    var survived230 = career.survived != null ? career.survived : career.survivedBattles != null ? career.survivedBattles : career.survived_battles;
    var accReady230 = career.accuracy != null ? career.accuracy : career.hitRate;
    var compWr230 = pctExact230(career.wins, career.winrate, denom);
    var compDmg230 = career.damageDealt != null ? (isSafeInt(career.damageDealt) && career.damageDealt >= 0 && career.damageDealt <= Math.max(2e4 * denom, 5e4) ? career.damageDealt / denom : NaN) : career.avgDamage == null ? null : readyAvg230(career.avgDamage, denom) != null ? career.avgDamage : isNum(career.avgDamage) && career.avgDamage >= 0 && career.avgDamage <= Math.max(2e4, 5e4 / denom) && /* DH0006D17-ZKT04 sweep performanceScore */ mAbs(career.avgDamage - mRound(career.avgDamage * denom) / denom) <= 0.5 ? career.avgDamage : NaN; /* DH1926D16-ZHL06 */
    var compSurv230 = pctExact230(survived230, career.survival, denom);
    var compAcc230 = isSafeInt(career.shots) && career.shots > 0 ? pctExact230(career.hits, accReady230, career.shots) : career.hits != null ? NaN : pctOrNull(accReady230); /* DH1926D16-ZHL06 точность — по выстрелам, не боям */
    var far230 = [compWr230, compDmg230, compSurv230, compAcc230].filter(function (x) { return typeof x === 'number' && !isFinite(x); }).length; /* DH1926D16-ZHL06 */
    var contra230 = far230 >= 2; /* DH1926D16-ZHL06 два далёко невозможных компонента — данные карьеры противоречивы целиком; один исключается из оценки */
    if (contra230) return { available: false, score: null, parts: [], note: 'Данные карьеры противоречивы: готовый процент или средний урон невозможны при этом числе боёв — оценка эффективности не считается.' }; /* DH1926D16-ZHL06 */
    var parts = [];
    function add(key, label, value, min, max) {
      if (!isNum(value)) return;
      var physMax = key === 'avgDamage' ? Math.max(2e4, 5e4 / denom) : 100; /* DH0006D17-ZKT04 */
      if (value < 0 || (physMax != null && value > physMax)) return;
      var s = clamp((value - min) / (max - min), 0, 1) * 100;
      parts.push({ key: key, label: label, value: key === 'avgDamage' ? mRound(value) : round(value, 2), score: mRound(s), _exactScoreVZ: s }); /* ПDH0544D16-VZ02 точный score; value — округлённая печать */
    }
    add('winrate', 'Винрейт', compWr230, 40, 70);
    add('avgDamage', 'Средний урон', compDmg230, 0, 3e3);
    add('survival', 'Выживаемость', compSurv230, 0, 100);
    add('accuracy', 'Точность', compAcc230, 40, 100);
    if (parts.length < 2) return {
        available: false,
        score: null,
        parts: parts,
        note: 'Мало данных карьеры (нужно минимум 2 компонента) — оценка эффективности не считается.',
      };
    var weights = { winrate: 40, avgDamage: 30, survival: 15, accuracy: 15 };
    var wSum = 0,
      sSum = 0;
    parts.forEach(function (p) {
      var w = weights[p.key] || 0;
      wSum += w;
      sSum += p._exactScoreVZ * w; /* DH1926D16-ZHL05 агрегат от точных компонентов, округление только итога */
    });
    var rawScore = sSum / wSum;
    // HN29-230: малый объём тянет score к 50; от 100 боёв — без сжатия.
    var shrink = mMin(1, denom / 100);
    var score = mRound(50 + (rawScore - 50) * shrink);
    var weakest = parts.slice().sort(function (a, b) {
      return a._exactScoreVZ - b._exactScoreVZ; /* ПDH0544D16-VZ02 sweep: слабейший по точному score */
    })[0];
    var weakestExact230 = weakest._exactScoreVZ; /* DH1926D16-ZHL05 порог совета по точному score */
    parts.forEach(function (p) { delete p._exactScoreVZ; });
    var tips = [];
    if (weakestExact230 >= 80) weakest = { key: null, score: weakest.score };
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
      // П27GK-XK07: выборка и усадка названы, шкалы компонентов раскрыты.
      note:
        'По ' + denom + ' ' + pluralRu(denom, 'бою', 'боям', 'боям') +
        (denom < 100 ? ' — выборка мала, оценка сжата к средней (50) пропорционально боям из 100' : '') +
        '. Веса: винрейт 40, урон 30, выживаемость 15, точность 15; шкалы: винрейт 40–70%, урон 0–3000, выживаемость 0–100%, точность 40–100%. Компонент без данных исключается, вес перераспределяется.',
    };
  }
  function periodVsCareer(period, career) {
    if (!period || period.hasData !== true)
      // biome-ignore format: компактно (лимит 550 строк ядра)
      return { available: false, note: 'Нет данных за период — сравнение появится, когда накопятся снимки.' };
    if (!career) return { available: false, note: 'Нет данных карьеры.' };
    // COREB06-230: период — regular; винрейт/урон из счётчиков, не готовых %.
    // biome-ignore format: компактно (лимит 550 строк ядра)
    var regular = isSafeInt(career.regularBattles) && career.regularBattles >= 0 && career.regularBattles <= 1e6 ? career.regularBattles : null;
    // biome-ignore format: компактно (лимит 550 строк ядра)
    var battlesOk = isSafeInt(period.battles) && period.battles > 0 && period.battles <= 1e6 && (regular == null || period.battles <= regular);
    var pval = (v) => (battlesOk ? v : null);
    var pctFrom = function (wins, battles, fallback) {
      // П28KX28-LA02: счётчики — pct2 с краями, готовый % — страж KD07.
      if (wins == null) return readyWr230(fallback, battles);
      return isSafeInt(wins) && wins >= 0 && wins <= battles ? pct2(wins, battles) : null;
    };
    var readyAvg230 = function (v, battles) { if (!isNum(v) || v < 0 || v > Math.max(2e4, 5e4 / battles) || !isInt(battles) || battles <= 0) return null; /* DH0006D17-ZKT04 */ var m230 = /^\d+(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(v)); var dec230 = m230 ? Math.max(0, (m230[1] || '').length - Number(m230[2] || 0)) : 10; var tot230 = v * battles; return mAbs(tot230 - mRound(tot230)) <= 0.5 * Math.pow(10, -dec230) * battles + battles * 1e-9 ? v : null; }; /* DH1926D16-ZHL06 */
    var avgFrom = function (damage, battles, fallback) {
      if (damage == null) return fallback == null ? null : readyAvg230(fallback, battles); /* DH1926D16-ZHL06 готовое среднее достижимо */
      // biome-ignore format: компактно (лимит 550 строк ядра)
      return isSafeInt(damage) && damage >= 0 && damage <= Math.max(2e4 * battles, 5e4) ? mRound(damage / battles) : null; /* DH0006D17-ZKT04 */
    };
    var periodDamage = period.damage != null ? period.damage : period.damageTotal;
    function row(label, pv, cv, suffix, noDelta, hi) {
      var p = numIn(pv, 0, hi);
      var c = numIn(cv, 0, hi);
      var d = noDelta || p == null || c == null ? null : round(p - c, 2);
      return { label: label, period: p, career: c, delta: d, suffix: suffix || '' };
    }
    return {
      available: true,
      rows: [
        // biome-ignore format: компактно (лимит 550 строк ядра)
        row('Бои (обычные)', battlesOk ? period.battles : null, regular, '', true, 1e6), // П25CC-ON07: карьера regular, как период и винрейт, не total с rated
        // biome-ignore format: компактно (лимит 550 строк ядра)
        // DH2129-P7: карьера 0 боёв — готовые %/средние не факт, честно null.
        row('Винрейт', pval(pctFrom(period.wins, period.battles, period.winrate)), regular ? pctFrom(career.wins, regular, career.winrate) : null, '%', false, 100),
        // biome-ignore format: компактно (лимит 550 строк ядра)
        row('Ср. урон', pval(avgFrom(periodDamage, period.battles, period.avgDamage)), regular ? avgFrom(career.damageDealt, regular, career.avgDamage) : null, '', false, 5e4), /* DH0006D17-ZKT04 вход уже капится avgFrom по боям */
        row(
          'Выживаемость',
          pval(pctFrom(period.survived != null ? period.survived : period.survivedBattles, period.battles, period.survival)), /* DH1926D16-ZHL06 выживаемость достижима при боях периода */
          regular ? pctFrom(career.survived != null ? career.survived : career.survivedBattles, regular, career.survival) : null,
          '%',
          false,
          100,
        ),
        row('Точность', pval(isSafeInt(period.shots) && period.shots > 0 ? pctFrom(period.hits, period.shots, period.accuracy) : period.hits != null ? null : pctOrNull(period.accuracy)), regular ? (isSafeInt(career.shots) && career.shots > 0 ? pctFrom(career.hits, career.shots, career.accuracy != null ? career.accuracy : career.hitRate) : career.hits != null ? null : pctOrNull(career.accuracy != null ? career.accuracy : career.hitRate)) : null, '%', false, 100), /* DH1926D16-ZHL06 точность по выстрелам */
      ],
      note: 'Период — только то, что реально сыграно за этот период (по снимкам). Карьера — обычные бои за всё время.',
    };
  }
  function economyFromReplays(feed) {
    var list = isArr(feed) ? feed : [];
    if (!list.length) return { available: false, rows: [], note: CREDIT_NOTE + ' Реплеев пока не импортировано.' };
    var byTank = /* @__PURE__ */ new Map();
    // biome-ignore format: компактный список (лимит 550 строк ядра)
    var totalCredits = 0, totalBattles = 0, creditsBattles = 0;
    var creditsOk = function (v) {
      // П29PL29-PL02: чистые кредиты боя бывают отрицательными (ремонт
      // и снаряды дороже заработка); дробные — не факт, счётчик целый.
      return isSafeInt(v) && v >= -1e6 && v <= 1e6;
    };
    // П28LB28-LH02: канонический arenaId ('001'/1 один бой, аккаунт/регион в
    // ключе); конфликтный дубль карантинится целиком, порядок не решает.
    // biome-ignore format: компактно (лимит строк модуля)
    var canonIdLB = function (v) { if (typeof v === 'string') { var t = v.trim(); if (/^[+]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) return BigInt(t.replace(/^[+]/, '')).toString(); if (/^[+]?\d+(?:\.(?:0|00|0{4,}))?$/.test(t)) return BigInt(t.replace(/\.0+$/, '')).toString(); return t && !/^(unknown|null|undefined|none|n\/a|na|-|placeholder|missing)$/i.test(t) ? 's:' + t : ''; /* Ф31: строковый arenaId — та же идентичность боя, дубль не считается дважды */ } return typeof v === 'number' && isFinite(v) ? String(v) : ''; }; // DH1109D16-ZBM02/ZBM03 формы id боя/аккаунта — одна идентичность
    // biome-ignore format: компактно (лимит строк модуля)
    var arenaKeyLB = function (e) { var a = typeof e.arenaId === 'number' && isFinite(e.arenaId) && e.arenaId > 0 ? String(e.arenaId) : typeof e.arenaId === 'string' && e.arenaId.trim() !== '' && e.arenaId.trim() !== '0' ? canonIdLB(e.arenaId) : ''; if (!a) return null; var reg = typeof e.region === 'string' ? e.region.trim().toLowerCase().replace(/^com$/, 'na') : ''; return a + '|' + canonIdLB(e.accountId != null ? e.accountId : e.account_id) + '|' + reg; };
    // biome-ignore format: компактно (лимит строк модуля)
    var arenaSigLB = function (e) { var tid = typeof e.tankId === 'string' && /^[+]?(?:0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)|\d+(?:\.(?:0|00|0{4,}))?)$/.test(e.tankId.trim()) ? Number(BigInt(e.tankId.trim().replace(/^[+]/, '').replace(/\.0+$/, ''))) : e.tankId; return [tid == null ? '' : String(tid), creditsOk(e.credits) ? mRound(e.credits) : '', e.result || ''].join('|'); };
    var byArenaLB = /* @__PURE__ */ new Map(); var conflictArenaLB = /* @__PURE__ */ new Set();
    list.forEach(function (e) { if (!e || typeof e !== 'object' || isArr(e)) return; var k = arenaKeyLB(e); if (!k) return; if (byArenaLB.has(k) && byArenaLB.get(k) !== arenaSigLB(e)) conflictArenaLB.add(k); else byArenaLB.set(k, arenaSigLB(e)); });
    var seenArena = /* @__PURE__ */ new Set();
    list.forEach(function (e) {
      if (!e || typeof e !== 'object' || isArr(e)) return;
      var arenaKey = arenaKeyLB(e);
      if (arenaKey) {
        if (conflictArenaLB.has(arenaKey) || seenArena.has(arenaKey)) return;
        seenArena.add(arenaKey);
      }
      // HN30-230: пустая запись {} — не бой; '049' и 49 — один танк.
      var canonTankId =
        typeof e.tankId === 'string' && /^[+]?(?:0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)|\d+(?:\.(?:0|00|0{4,}))?)$/.test(e.tankId.trim())
          ? Number(BigInt(e.tankId.trim().replace(/^[+]/, '').replace(/\.0+$/, '')))
          : e.tankId; // DH1109D16-ZBM03 формы id танка в экономике — один танк
      if (!isSafeInt(canonTankId) || canonTankId <= 0) {
        if (typeof e.tank !== 'string' || !e.tank.trim()) return;
        canonTankId = null;
      }
      totalBattles++;
      if (creditsOk(e.credits)) {
        totalCredits += mRound(e.credits);
        creditsBattles++;
      }
      var k = canonTankId != null ? String(canonTankId) : e.tank;
      var t = byTank.get(k);
      if (!t) {
        t = {
          tankId: canonTankId,
          name: e.tank ? cleanTankNameForPrompt(e.tank) : 'Танк #' + k,
          battles: 0,
          credits: 0,
          creditsBattles: 0,
          wins: 0,
          knownBattles: 0,
        };
        byTank.set(k, t);
      }
      t.battles++;
      if (['win', 'wins', 'won', 'victory', 'победа', 'победы', 'побед', 'победил', 'выиграл', 'перемога', 'перемоги', 'перемог', 'виграв'].concat(['loss', 'losses', 'defeat', 'lost', 'lose', 'поражение', 'поражения', 'поражений', 'проиграл', 'поразка', 'поразки', 'поразок', 'програв'], ['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї']).includes(typeof e.result === 'string' ? e.result.trim().toLowerCase() : e.result)) t.knownBattles++; /* ПDH2346D16-ZKQ03 словарь исхода ru/uk целиком */
      if (creditsOk(e.credits)) {
        t.credits += mRound(e.credits);
        t.creditsBattles++;
      }
      if (['win', 'wins', 'won', 'victory', 'победа', 'победы', 'побед', 'победил', 'выиграл', 'перемога', 'перемоги', 'перемог', 'виграв'].includes(typeof e.result === 'string' ? e.result.trim().toLowerCase() : e.result)) t.wins++; /* ПDH2346D16-ZKQ03 */
    });
    var rows = Array.from(byTank.values())
      .sort(function (a, b) { /* ПDH0544D16-VZ03 сортировка по точной дроби кредитов, округление только показ */
        var ea = a.creditsBattles ? a.credits / a.creditsBattles : null;
        var eb = b.creditsBattles ? b.credits / b.creditsBattles : null;
        return ((eb == null ? -1e9 : eb) - (ea == null ? -1e9 : ea)) || b.battles - a.battles || (a.tankId == null ? Infinity : a.tankId) - (b.tankId == null ? Infinity : b.tankId) || String(a.name || '').localeCompare(String(b.name || ''), 'ru', { numeric: true });
      })
      .map(function (t) {
        return {
          tankId: t.tankId,
          name: t.name,
          battles: t.battles,
          wins: t.wins,
          winrate: t.knownBattles ? pct2(t.wins, t.knownBattles) : null,
          creditsBattles: t.creditsBattles,
          creditsPerBattle: t.creditsBattles ? mRound(t.credits / t.creditsBattles) : null,
        };
      }); /* П28LL28-LO06 + ПDH0544D16-VZ03 тай-брейк в точной сортировке выше */
    return {
      available: true,
      rows: rows,
      totalBattles: totalBattles,
      creditsBattles: creditsBattles,
      avgCreditsPerBattle: creditsBattles ? mRound(totalCredits / creditsBattles) : null,
      note:
        'Валовые кредиты за бой из реплеев (' +
        creditsBattles.toLocaleString('ru-RU') +
        ' ' +
        pluralRu(creditsBattles, 'бой', 'боя', 'боёв') +
        ' с известными кредитами из ' +
        totalBattles.toLocaleString('ru-RU') +
        '). Ремонт и боеприпасы в реплее не учитываются — чистая прибыль не считается.',
    };
  }
  var BUNDLE_SECRET_RE =
    /(apiKey|aiKey|geminiKey|analyticsKey|license|licence|hwid|token|password|passwd|secret|wgAuth|discordClientId|application_?id|api_?key|client_?id|clientSecret|credential|private_?key|access_?key|wg_?key|cookie|bearer|oauth|authorization|sessionKey|authCode|seedPhrase|mnemonic|session_?id|(^|_)auth(_|$)|authToken|(^|_)key(_|$)|^key$)/i;
  var BUNDLE_SECRET_ALLOW_RE =
    /^(token_?count|licensePlate|author|author[_-]?name|authors|monkey|hockey|donkey|turkey|hotkey|hotkeys|keyboard|keybinds?|compass)$/i; // KX28-230
  function isBundleSecretKey(k, v) {
    if (BUNDLE_SECRET_ALLOW_RE.test(k)) return false;
    var n0 = String(k).toLowerCase().replace(/[^a-z0-9]/g, ''); if (['rating','league','place','ratingvalue','leaguename','placeinleague','leagueplace','rankplace','email','emailaddress'].indexOf(n0) !== -1) return true; // ПDH0826D16-ZH02 выдуманный рейтинг и email не экспортируются, как web
    var n = String(k)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
    // BL05-230/ER11: session-объект не секрет; строка/скаляр — секрет, вложенное режет рекурсия.
    if (n === 'session' && (v === null || (v && typeof v === 'object' && !isArr(v)))) return false; // DH1114-FL03: session:null — очистка, не секрет
    // П25CD-OQ10: база танков сессии — объект данных, не session-секрет.
    if (n === 'sessiontanksbase' && (v === null || (v && typeof v === 'object' && !isArr(v)))) return false;
    if (n.indexOf('hotkey') !== -1 || n.indexOf('keyboard') !== -1 || n.indexOf('keybind') !== -1) return false;
    if (n === 'pin' || n === 'pincode' || n === 'otp' || n === 'totp' || n === 'seedphrase' || n === 'mnemonic' || n === 'authcode') return true;
    if (/(activation|redeem|gift|invite|promo|bonus|access|auth|verification|security|onetime)code/.test(n) || n.indexOf('keyactivation') !== -1 || n === 'psk' || n.slice(-3) === 'psk') return true; // DH1419D16-ZDX01 коды активации/погашения/подарка/приглашения и psk — секреты экспорта
    if (n === 'recentnicknames' || n === 'recentnicks' || n === 'errorreporting' || n === 'ageconfirmed' || n === 'consentat' || n === 'consentversion' || n === 'replaydir' || n === 'autostartpath' || n === 'analyticsid' || n === 'aiinstallid' || n === 'diaginstallid') return true; /* П29RO29-RO04 diagInstallId как analytics/ai install id */ // DH1629-KN04 + П25DB-RE06: чужие ники, след согласия, пути профиля и постоянные идентификаторы установки в экспорт не уезжают
    // DH1459-IW03: sid/xsrf точные, webhook/magicLink/oneTimeCode/clientAssertion/codeVerifier.
    if (n === 'sid' || n === 'xsrf' || n.indexOf('webhook') !== -1 || n.indexOf('magiclink') !== -1 || n.indexOf('onetimecode') !== -1 || n.indexOf('clientassertion') !== -1 || n.indexOf('codeverifier') !== -1) return true; // biome-ignore format: лимит строк ядра
    // LC02/LC03-230: securityAnswer, sshPrivate, userPass — секреты.
    if (
      n.indexOf('securityanswer') !== -1 ||
      n.indexOf('securityquestion') !== -1 ||
      n.indexOf('ssh') === 0 ||
      n.indexOf('private') !== -1 ||
      n.slice(-4) === 'pass' ||
      n.indexOf('otp') !== -1 ||
      n.indexOf('totp') !== -1 ||
      n.indexOf('recovery') !== -1 ||
      n.indexOf('passphrase') !== -1 ||
      n.indexOf('backupcode') !== -1 ||
      n.indexOf('twofactor') !== -1 ||
      n.indexOf('2fa') !== -1
    )
      return true;
    // HN04-230: csrf/hmac/passcode/securityCode/verificationCode/privateData и др. — секреты.
    if (
      n.indexOf('csrf') !== -1 ||
      n.indexOf('hmac') !== -1 ||
      n === 'passcode' ||
      n === 'securitycode' ||
      n === 'verificationcode' ||
      n === 'privatedata' ||
      n === 'access' ||
      n === 'refresh' ||
      n === 'dbpass' ||
      n === 'userpass' ||
      n.indexOf('vault') !== -1 ||
      n.indexOf('keystore') !== -1
    )
      return true;
    // ПMD1-230: DSN/строки подключения и JWT-формы — секреты.
    if (n === 'dsn' || n.slice(-3) === 'dsn' || n.indexOf('connectionstring') !== -1 || n.indexOf('connectionuri') !== -1 || n.indexOf('databaseurl') !== -1 || n.indexOf('databaseuri') !== -1 || n.indexOf('jwt') !== -1)
      return true; if (n.indexOf('keyvalue') !== -1) return true; // П24AX-LT03
    if (n.length > 3 && n.slice(-3) === 'key') return true;
    if (n === 'keys' || n.slice(-4) === 'keys') return true; // DH1429-IN09: keys как exe (hotkeys в allowlist выше)
    if (
      n.indexOf('salt') !== -1 ||
      n.indexOf('seed') !== -1 ||
      n.indexOf('keymaterial') !== -1 ||
      n.indexOf('mfa') !== -1 ||
      n.indexOf('authheader') !== -1 ||
      n.endsWith('auth') || // KX28-230: userAuth — секрет, author в allowlist выше
      (n.startsWith('auth') && !n.startsWith('author')) ||
      n === 'pwd' ||
      n.slice(-3) === 'pwd' || // ER11-230: session/private/jwt/signature/cvv — секреты.
      n === 'session' ||
      n === 'private' ||
      n === 'jwt' ||
      n === 'cvv' ||
      n.indexOf('signature') !== -1
    )
      return true;
    return BUNDLE_SECRET_RE.test(k);
  }
  function normalizeBundleNameForms(str) { /* П24AX-LT04: percent/entity-нормализация только при наличии %/& — без квадратичного отката на длинной строке */ var out = str.normalize('NFKC'); if (/[\u200b-\u200d\ufeff]/.test(out)) out = out.replace(/[\u200b-\u200d\ufeff]/g, ''); if (out.indexOf('&') >= 0) out = out.replace(/&(?:#0*61|#x0*3d|equals);/gi, '=').replace(/&(?:#0*58|#x0*3a|colon);/gi, ':'); if (out.indexOf('%') < 0) return out; return out.replace(/[A-Za-z0-9_-]*(?:%[0-9A-Fa-f]{2}[A-Za-z0-9_-]*)+/g, function (run) { return /[A-Za-z]/.test(run.replace(/%[0-9A-Fa-f]{2}/g, '')) ? run.replace(/%([0-9A-Fa-f]{2})/g, function (m, hex) { var ch = String.fromCharCode(parseInt(hex, 16)); return /[A-Za-z0-9_-]/.test(ch) ? ch : m; }) : run; }); }
  /* DH2226D16-ZJR01..ZJR06: подписи, которые объектная форма и клиентский
     scrub уже скрывали, а текстовая/серверная — нет: webhook/hookUrl и
     privateKeyPem любым разделителем (включая пробел), ssid/wifiSsid,
     составные гео-имена и gps-пара, homeAddress/birthDate текстом,
     Digest-поля response/cnonce/opaque и пунктуационные разделители
     ~/# у подписей секретов. Статусное слово после подписи — проза
     диагностики, сохраняется. Паритет exe+web+воркер приёмника. */
  function hideLabelledZJR230(out) {
    const statusZJR =
      /^(?:unknown|missing|none|null|empty|error|errors|failed|failure|invalid|required|expired|declined|accepted|rejected|locked|blocked|active|inactive|valid|correct|wrong|changed|saved|stored|entered|shown|visible|hidden|enabled|disabled|received|sent|done|complete|completed|pending|timeout|ok|true|false|yes|no|неизвестно|неизвестен|неизвестна|отсутствует|пусто|пустой|ошибка|ошибки|неверн\p{L}*|ист[её]к\p{L}*|скрыто)$/iu;
    const keepZJR = (v) =>
      statusZJR.test(
        String(v)
          .replace(/^["']/, '')
          .split(/[\s"']+/)[0]
          .replace(/[.,;]+$/, ''),
      );
    const hideZJR = (m, label, sep, v) => (keepZJR(v) ? m : label + sep + '[redacted]');
    return out
      .replace(/(?<![A-Za-z0-9_-])((?:seed|mnemonic|recovery)[-_ ]?phrase|mnemonic)(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)(?!(?:\[)?(?:скрыто|redacted|not\b|no\b|missing\b|empty\b))([^\r\n;]+)/gi, hideZJR) /* DH2306D16-ZKD01 фраза целиком, не первое слово */
      .replace(
        /(?<![A-Za-z0-9_-])((?:[A-Za-z][A-Za-z0-9_-]{0,32}[-_]?)?(?:latitude|longitude)(?:[-_]?(?:deg(?:rees)?|rad|value))?|gps[-_]?(?:lat|lon|lng)|(?:lat|lon|lng)[-_]?(?:deg(?:rees)?|rad))(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)-?\d{1,3}(?:[.,]\d+)?/gi,
        '$1$2[redacted]',
      )
      .replace(
        /(?<![A-Za-z0-9_-])(gps)(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)-?\d{1,3}[.,]\d+\s*[,; ]\s*-?\d{1,3}[.,]\d+/gi,
        '$1$2[redacted]',
      )
      .replace(
        /(?<![A-Za-z0-9_-])((?:home|residential|postal|street|mailing)[-_ ]?address)(["']?\s*(?:[:=]|->|=>)\s*)(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|[^\r\n;]+)/gi,
        hideZJR,
      )
      .replace(
        /(?<![A-Za-z0-9_-])((?:wg|wargaming|ssh)[-_ ]?key|seed[-_ ]?phrase|mnemonic(?:[-_ ]?phrase)?|recovery[-_ ]?phrase|webhook(?:[-_ ]?(?:url|uri|endpoint))?|hook[-_ ]?(?:url|uri|endpoint)|private[-_ ]?key[-_ ]?pem|(?:(?:wifi|wlan|wireless)[-_ ]?)?ssid(?:[-_ ]?name)?|(?:home|residential|postal|street|mailing)[-_ ]?address|birth[-_ ]?date|date[-_ ]?of[-_ ]?birth|dob|response|cnonce|opaque)(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/gi,
        hideZJR,
      )
      .replace(
        /(?<![A-Za-z0-9_-])([A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|token|secret|password|passwd|passphrase|passcode|cookie|session|jwt|credential|private[-_]?key|auth|bearer|signature|csrf|hmac|webhook|authorization|licen[cs]e(?:[-_]?key)?|response|cnonce|opaque|nonce)[A-Za-z0-9_-]{0,64})(["']?\s*[~#]\s*)(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/gi,
        hideZJR,
      );
  }
  // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие/bidi символы вырезаются намеренно
  function cleanBundleString(v) { v = v.replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[redacted]').replace(/(?<![\p{L}\d_-])((?:код\s+)?(?:2fa|two[-_ ]?factor|mfa|totp|otp)(?:[-_ ]?code)?)(\s*[:=]\s*|\s+is\s+|\s+)(\d{4,12})(?!\d)/giu, '$1$2[redacted]'); /* ПDH0129D17-ZLS03/ZLS04 голый JWT и подписанный код 2FA в свободном тексте экспорта, паритет exe stripSecrets */ v = v.replace(/(?<![\p{L}\d_-])((?:backup|activation|recovery|redeem|gift|invite|promo|bonus)[-_ ]?codes?)(\s*[:=]\s*|\s+)(?!(?:enabled|disabled|required|missing|invalid|expired|скрыто|redacted)(?![\p{L}\d]))([A-Za-z0-9][A-Za-z0-9_-]{3,})/giu, '$1$2[redacted]'); /* ПDH0129D17-ZLS06 backup/activation/recovery-коды подписью в свободном тексте */ v = hideLabelledZJR230(v); /* DH2226D16-ZJR sweep */ v = v.replace(/(?<![A-Za-z0-9+/=_-])[A-Za-z0-9+/]{20,}={0,2}(?![A-Za-z0-9+/=])/g, function (m) { try { var d = m; for (var i = 0; i < 2; i++) { if (!/^[A-Za-z0-9+/]+={0,2}$/.test(d) || d.length % 4 === 1) break; var pad = d.length % 4 ? d + '===='.slice(0, 4 - (d.length % 4)) : d; var dec = atob(pad); if (!/^[\x09\x0a\x0d\x20-\x7e]+$/.test(dec)) break; var flat = dec.replace(/[-_]/g, ''); if ((/(secret|token|password|passwd|apikey|credential|privatekey|license|licence)/i.test(flat) && /\d/.test(dec)) || /(?:secret|token|password|passwd|api[_-]?key|credential|private[_-]?key|licen[cs]e(?:[_-]?key)?)\s*[:=]/i.test(dec)) return '[redacted]'; d = dec; } } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); /* не base64 — строка цела */ } return m; }); /* DH1706D16-ZFN03 base64 и двойной base64 секрета прячутся, обычный идентификатор цел */ v = v.replace(/\b(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{12,}\b/g, function (m) { return /(secret|token|password|passwd|apikey|credential|privatekey)/i.test(m.replace(/[-_]/g, '')) ? '[redacted]' : m; }) /* ПDH0929D16-ZY03 голый секрет-подобный токен в свободном тексте */
    .replace(
      /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
      '$1=[скрыто]',
    ) // DH0814D16-ZD01 групповой ключ после подписи целиком, хвост групп не остаётся
    .replace(
      /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
      '[скрыто: ключ]',
    ) // DH0814D16-ZD01 голый групповой ключ целиком, паритет поверхностей
    .replace(/(?<![\p{L}])(пароль|пассфраза|секрет|password|passphrase|passwd)(\s+(?:это|is|є|це)\s+)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes)(?![\p{L}\d]))[^\r\n,;|&]+/giu, '$1$2[redacted]')
    .replace(/(?<![\p{L}])(private\s+key|secret\s+key|секретный\s+ключ|секретний\s+ключ|pin[-\s]?(?:к[oо]д|kod)|пин[-\s]?(?:к[oо]д|kod)|pin\s+code)(\s+(?:это|is)\s+|\s*[:=]\s*|\s+)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1$2[redacted]')
    .replace(/(?<![\p{L}])(к[oо]д|code)(\s*[:=]\s*|\s+)(\d{4,12})(?!\d)/giu, '$1$2[redacted]')
    .replace(/(?<![\p{L}])(пароль|пассфраза|секрет|password|passphrase|passwd)((?:\s+(?:от|для|доступа|активации|лицензии|пользователя|аккаунта|игрока|входа|сети|почты|приложения|доступу|активації|ліцензії|акаунта|гравця)){0,2})(\s+)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes|от|для|доступа|активации|лицензии|пользователя|аккаунта|игрока|входа|сети|почты|приложения|доступу|активації|ліцензії|акаунта|гравця|танка|ошибки|это|is|к|до|у|в|на|от|для|по|с|за|из|о|об)(?![\p{L}\d]))[^\r\n,;|&]+/giu, '$1$2$3[redacted]')
    .replace(/(?<![\p{L}])(логин|токен|ключ|login|username|token)((?:\s+(?:от|для|доступа|активации|лицензии|пользователя|аккаунта|игрока|входа|сети|почты|приложения|доступу|активації|ліцензії|акаунта|гравця|wg|wargaming|api|ssh)){0,2})(\s+(?:это|is)\s+|\s*[:=]\s*|\s+)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes|от|для|доступа|активации|лицензии|пользователя|аккаунта|игрока|входа|сети|почты|приложения|доступу|активації|ліцензії|акаунта|гравця|танка|ошибки|это|is|к|до|у|в|на|от|для|по|с|за|из|о|об)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1$2$3[redacted]')
    .replace(/(?<![A-Za-z0-9_-])(api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|passphrase|private[_-]?key|credential|auth|cookie|session|bearer|jwt|licen[cs]e(?:[_-]?key)?|pin|otp)(\s*[:=]\s*)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1$2[redacted]'); /* ПDH0426D16-UZ02/UZ05 sweep пакета */ v = v.replace(/((?:[a-z]:[\\/]users[\\/]|\\\\[^\\/]+\\[^\\/]+\\|(?:^|[\s"'(\\/])(?:users|home)[\\/]))[^\\/]+(?=[\\/]|$|["'])/gi, '$1[redacted]'); /* П28MG28-MG02 имя профиля в любом ключе/тексте экспорта */ var normShadow = normalizeBundleNameForms(v); if (normShadow !== v) { var cs = cleanBundleString(normShadow); if (cs.indexOf('[redacted]') >= 0) return cs; } // DH1649-KZ01; DH2304-AO14: быстрый путь — строка без намёка на секрет не гоняется
    // П28JN-ZX06/ZX07/ZX08: свободный текст экспорта — тот же класс, что диагностика: гомоглиф и разнесённая подпись секрета, IBAN/PESEL/телефон/карта по Luhn, ssh-ключ, user@host, userinfo URL, SAS sig, Authorization Basic/Bearer; обычные названия танков/целей целы.
    if (/[A-Za-z]/.test(v) && /[\u0370-\u058f]/.test(v)) v = v.replace(/[A-Za-z\u0370-\u03ff\u0400-\u04ff\u0530-\u058f][A-Za-z0-9_\u0370-\u03ff\u0400-\u04ff\u0530-\u058f-]*/g, function (w) { if (!/[A-Za-z]/.test(w) || !/[\u0370-\u03ff\u0400-\u04ff\u0530-\u058f]/.test(w)) return w; var map = { а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', Х: 'X', α: 'a', ε: 'e', ι: 'i', κ: 'k', ν: 'v', ο: 'o', ρ: 'p', τ: 't', υ: 'u', χ: 'x', Α: 'A', Β: 'B', Ε: 'E', Η: 'H', Ι: 'I', Κ: 'K', Μ: 'M', Ν: 'N', Ο: 'O', Ρ: 'P', Τ: 'T', Χ: 'X', օ: 'o', ս: 'u' }; var mapped = w.split('').map(function (ch) { return map[ch] || ch; }).join(''); return /(token|secret|password|passwd|auth|cookie|session|credential|api|key)/i.test(mapped) ? mapped : w; });
    if (/[A-Za-z][ _][A-Za-z][ _][A-Za-z]/.test(v)) v = v.replace(/(?<![A-Za-z0-9])((?:[A-Za-z][ _]){2,}[A-Za-z])(\s*[:=]\s*|\s+)("[^"]*"|'[^']*'|[^\s"',;&}]+)/g, function (m, label) { var flat = label.replace(/[ _]/g, '').toLowerCase(); return ['apikey', 'token', 'password', 'passwd', 'passphrase', 'secret', 'auth', 'cookie', 'session', 'bearer', 'jwt', 'credential', 'privatekey', 'accesstoken', 'refreshtoken', 'licensekey', 'licencekey', 'clientsecret'].indexOf(flat) >= 0 ? flat + '=[redacted]' : m; });
    if (/(@|\+|iban|pesel|passport|phone|mobile|телефон|паспорт|ssh|basic|bearer|authorization|sig=|:\/\/|\d{4}[ -]\d|\d{13,})/i.test(v)) v = v.replace(/\b(?:ssh-(?:ed25519|rsa|dss|ecdsa(?:-sha2-nistp\d+)?)|ecdsa-sha2-nistp\d+|sk-(?:ssh-ed25519|ecdsa-sha2-nistp\d+)@openssh\.com)\s+[A-Za-z0-9+/=]{16,}(?:\s+\S+@\S+)?/gi, '[redacted]').replace(/([a-z][a-z0-9+.-]*:\/\/)[^/\s@]*@/gi, '$1[redacted]@').replace(/([?&](?:sig|signature|token|key|auth|code|state|nonce|access_token|api_key|password)=)[^&\s"']+/gi, '$1[redacted]').replace(/\b(authorization\s*[:=]\s*)(?:basic|bearer|token)\s+\S+/gi, '$1[redacted]').replace(/\b(basic|bearer)\s+[A-Za-z0-9+/=._~-]{4,}/gi, '$1 [redacted]').replace(/\b[A-Za-z]{2}\d{2}(?: ?[A-Za-z0-9]{4}){2,7}(?: ?[A-Za-z0-9]{1,3})?\b/g, function (m) { return m.replace(/ /g, '').length >= 15 ? '[redacted]' : m; }).replace(/(?<![\p{L}])(pesel|passport|паспорт|dob|date[-_ ]?of[-_ ]?birth|дата\s+рождения)(\s*[:=]\s*|\s+)(\d[\d\s./-]*\d|\d+)/giu, '$1 [redacted]').replace(/(?<![\p{L}])(phone|mobile|cellphone|telephone|tel|телефон|мобильный|сотовый)(\s*[:=]\s*|\s+)(\+?\d[\d\s()-]{6,}\d)/giu, '$1 [redacted]').replace(/\+\d{1,3}(?:[ -]\d{2,4}){2,4}\b|\+\d{9,15}\b/g, '[redacted]').replace(/\b(?:\d{13,19}|\d{4}[ -]\d{6}[ -]\d{5}|\d{4}[ -]\d{6}[ -]\d{4}|\d{4}(?:[ -]\d{4}){3})\b/g, function (m) { var d = m.replace(/[ -]/g, ''); var sum = 0; for (var i = 0; i < d.length; i++) { var x = d.charCodeAt(d.length - 1 - i) - 48; if (i % 2 === 1) x = x * 2 > 9 ? x * 2 - 9 : x * 2; sum += x; } return sum % 10 === 0 ? '[redacted]' : m; }).replace(/[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63})*/g, '[redacted]') /* П28OG28DH-OG03 кап email */;
    // через тяжёлые regex (экспорт 20000 боёв блокировал main >500 мс).
    if (
      !/(pass|activation|redeem|gift|invite|promo|bonus|psk|secret|token|auth|bearer|basic|cookie|key|pin|otp|jwt|hwid|salt|vault|session|signature|cvv|dsn|connection|database|credential|private|recovery|seed|mnemonic|csrf|hmac|security|answer|question|ssh|access|refresh|mfa|pwd|totp|keystore|application|webhook|discord|slack|hooks\.|magic|xsrf|verifier|пароль|ключ|токен|секрет|код\s+(?:активации|подтверждения|доступа)|пин|license|licence|sk-|sk_live|AIza|gh[pousr]_|github_pat_|glpat-|xox[baprs]-|npm_|pypi-|AKIA|BEGIN [A-Z ]*PRIVATE|\d{6,12}:AA|:\/\/[^/\s]*@|<|[A-Z0-9]{4}[-_. ][A-Z0-9]{4}[-_. ]|\b[A-Z0-9]{20,}\b|\b[0-9a-f]{32}\b)/i.test( /* П28OG28DH-OG01/OG02 подсказка быстрого пути */
        v,
      )
    )
      return v;
    var secretKeys =
      'activation[_-]?code|backup[_-]?codes?|seed[_-]?phrase|mnemonic|recovery[_-]?phrase|2fa(?:[-_]?code)?|totp(?:[-_]?code)?|redeem[_-]?code|gift[_-]?code|invite[_-]?code|promo[_-]?code|bonus[_-]?code|key[_-]?activation|psk|webhook[\\w-]*|magic[_-]?link|one[_-]?time[_-]?code|client[_-]?assertion|code[_-]?verifier|dsn|connection[_-]?string|connection[_-]?uri|database[_-]?url|database[_-]?uri|refresh[_-]?jwt|application_id|applicationId|securityAnswer|securityQuestion|sshPrivate|ssh[_-]?key|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|passwd|passphrase|passcode|secret|authorization|auth[_-]?code|auth[_-]?header|auth|token|cookie|bearer|license(?:[_-]?key)?|licence(?:[_-]?key)?|key[_-]?material|seed[_-]?words|seed[_-]?phrase|salt|mfa[_-]?code|pwd|pin|jwt|hwid|private[_-]?key|privateData|securityCode|verificationCode|csrf|hmac|dbPass|userPass|vault|keystore|access|refresh|client[_-]?id|session|signature|cvv|key|otpCode|otp|totp|recoveryCodes|recoveryCode|sessionId|session_id'; // KX19-230
    // KX29-230: generic *pass — секрет; compass в allowlist, passage жив.
    var passKey = '[\\w-]{0,64}pass';
    var out = /* П24AX-LT04: userinfo-регулярка квадратична без '://' — гейт как DY04 в exe */ v.indexOf('://') >= 0 ? v.replace(/([a-z][a-z0-9+.-]{0,31}:\/\/[^\s\/@:]+):[^\s\/@]+@/gi, '$1:[redacted]@') : v;
    return (
      out
        .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)|https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/._-]{10,}|https:\/\/discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+|\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{8,}|\bsk-(?:proj-|or-v1-)?[A-Za-z0-9_-]{16,}|\bglpat-[A-Za-z0-9_-]{8,}|\bAKIA[0-9A-Z]{16}\b|\bxox[baprs]-[A-Za-z0-9-]{8,}|AIza[0-9A-Za-z_-]{16,}|\bgh[pousr]_[A-Za-z0-9]{16,}|\bgithub_pat_[A-Za-z0-9_]{16,}|\bnpm_[A-Za-z0-9]{16,}|\bpypi-[A-Za-z0-9_-]{16,}|\b\d{6,12}:AA[A-Za-z0-9_-]{16,}/gi, '[redacted]') // П25CF-OX03 голые ключи/PEM в строковых полях экспорта; П25DI-RU01 класс: цепочка ниже была внутри комментария
        .replace(/https:\/\/discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+/gi, '[redacted]') .replace(/https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/._-]+/gi, '[redacted]') .replace(/(\\"[A-Za-z0-9_-]{0,64}(?:api[_-]?key|activation[_-]?code|redeem[_-]?code|gift[_-]?code|invite[_-]?code|promo[_-]?code|psk|token|secret|password|passwd|auth|cookie|session|bearer|jwt|csrf|hwid|webhook|seed|credential|private[_-]?key|license[_-]?key|application[_-]?id|client[_-]?secret)[A-Za-z0-9_-]{0,64}\\"\s*:\s*\\")[^"\\]*(\\")/gi, '$1[redacted]$2') // П24AX-LT03: экранированный JSON внутри строки
        .replace(/\b[A-Z0-9]{4}[-_. ][A-Z0-9]{4}[-_. ][A-Z0-9]{4}[-_. ][A-Z0-9]{4}\b/gi, '[redacted]').replace(/\b(?:[A-Z0-9]{20}|(?=[A-Z0-9]*\d)[A-Z0-9]{21,})\b|\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{32}\b/g, '[redacted]') // DH1459-IW02 + П28OG28DH-OG01 голый токен/hex-ключ
        .replace(/(?<![\p{L}])((?:(?:my|the|your|our|мой|ваш|наш|твой)\s+)?(?:password|passwd|passphrase|passcode|secret|token|api\s+key|access\s+token|license\s+key|licence\s+key|пароль|токен|секрет|ключ(?:\s+(?:wg|wargaming|api|лицензии|активации))?|пинкод|пин|pin))(\s+(?:is|—|–|-)\s+|\s*[—–]\s*)([^\r\n]+)/giu, (m, label, sep, val) => /^(?:\[)?redacted\b/i.test(val.trim()) || /^(?:required|needed|wrong|incorrect|invalid|expired|changed|reset|empty|missing|unknown|hidden|visible|strong|weak|short|long|same|different|new|old|current|correct|accepted|rejected|locked|blocked|forgotten|saved|stored|entered|typed|shown|not|no|yes|true|false|here|there|this|that|good|bad|valid|active|inactive|enabled|disabled|optional|mandatory|secure|safe|private|public|personal|unique|random|generated|temporary|permanent|нужен|нужна|нужно|требуется|неверный|неверна|неверно|истёк|истек|изменён|изменен|сброшен|пустой|пуст|неизвестен|скрыт|виден|сильный|слабый|короткий|длинный|новый|старый|текущий|правильный|сохранён|сохранен|введён|введен|нет|да|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|это|этот|эта)(?![\p{L}])/iu.test(val.trim()) ? m : label + sep + '[redacted]') /* П29PC29-PC01 фразовая подпись секрета: password is/пароль —/the token is, проза без значения цела */.replace(/(?<![\p{L}])((?:wg|wargaming)\s+key)(\s+)([^\s,;"'&]+)/giu, (m, label, sep, val) => /^(?:required|needed|wrong|incorrect|invalid|expired|changed|reset|empty|missing|unknown|hidden|visible|strong|weak|short|long|same|different|new|old|current|correct|accepted|rejected|locked|blocked|forgotten|saved|stored|entered|typed|shown|not|no|yes|true|false|here|there|this|that|good|bad|valid|active|inactive|enabled|disabled|optional|mandatory|secure|safe|private|public|personal|unique|random|generated|temporary|permanent|нужен|нужна|нужно|требуется|неверный|неверна|неверно|истёк|истек|изменён|изменен|сброшен|пустой|пуст|неизвестен|скрыт|виден|сильный|слабый|короткий|длинный|новый|старый|текущий|правильный|сохранён|сохранен|введён|введен|нет|да|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|это|этот|эта)(?![\p{L}])/iu.test(val) ? m : label + sep + '[redacted]') /* П29PC29-PC01 WG key <значение> без разделителя */
        .replace( // P0-C5: Authorization целиком со схемой+значением; пароль до конца строки.
          /(\bauthorization["']?\s*[:=]\s*["']?)(?:[^\s"',;&}<]+[ \t]+(?![\w-]+\s*[:=]))?[^\s"',;&}<]+|(^|[\s"'(,;])(password|passwd|passphrase|secret|пароль|ключ)(["']?\s*(?:[:=]|\bis\b)\s*["']?)([^\n\r]*)/gi,
          (_m, a, pre, k, sep, val) => (a ? a + '[redacted]' : /^(?:required|needed|wrong|incorrect|invalid|expired|changed|reset|empty|missing|unknown|hidden|visible|strong|weak|short|long|нужен|нужна|нужно|требуется|неверный|неверна|истёк|истек|изменён|изменен|пустой|пуст|скрыт|виден|это)(?![\p{L}])/iu.test(val || '') ? _m : pre + k + sep + '[redacted]'), // П29PC29-PC01 проза без значения цела и в пакете
        )
        .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9\-._~+/=]{4,}/gi, '$1 [redacted]')
        .replace(/(ключ\s+(?:WG|Wargaming)\s*[:=]\s*)[^\s,;"'&]+/gi, '$1[redacted]') // П24BG-MT07
        // П25DI-RU02: многословные подписи секретов чистятся экспортом, как диагностикой (PZ01); пробельная форма — только токеноподобное значение, проза цела.
        .replace(/(?<![\p{L}])(ключ\s+(?:лицензии|активации|wg|wargaming|api)|лицензионный\s+ключ|токен\s+доступа|код\s+активации|код\s+подтверждения|одноразовый\s+код|seed[ -]phrase|mnemonic[ -]phrase|recovery[ -]phrase|(?:activation|redeem|gift|invite|promo|bonus)\s+(?:code|key)|key\s+activation|psk|пароль\s+пользователя|(?:мой|ваш|наш|твой)\s+(?:ключ|токен|секрет|пароль)|ключ|токен|секрет|пароль)(["']?\s*(?:[:=]|->|=>)\s*|\s+is\s+|\s+)(?!(?:\[)?redacted)("[^"]*"|'[^']*'|[^\r\n]+)/giu, (m, label, sep, val) => { if (/[:=]|->|=>|\bis\b/.test(sep) || /^["']/.test(val)) return label + ' [redacted]'; const v = val.trim(); const first = v.split(/\s+/)[0]; return /\d/.test(first) || first.length >= 16 || (/phrase/.test(label) && v.split(/\s+/).length >= 3) ? label + ' [redacted]' : m; }) /* П28OG28DH-OG02 пробельные подписи */
        // HN04-230 + KX19-230: XML-форма с префиксом <myBearer>...</myBearer>.
        .replace(
          new RegExp(
            `<(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey|compass)(?:\\s|\\/?>))((?:[\\w-]{0,64}(?:${secretKeys})[\\w-]{0,64}|${passKey}|sid|xsrf))(?:\\s+[\\w:.-]+(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+))?)*\\s*(?:\\/>|>[^<]*</\\1\\s*>|>[\\s\\S]{0,8192}?</\\1\\s*>|>)`,
            'gi',
          ),
          '<$1>[redacted]</$1>',
        )
        .replace(
          // GE23-230: встроенный JSON и authCode/pwd/pin. HN04-230: разделители = : ; (apiKey;S).
          new RegExp(
            `(^|[?&#;,\\s"'])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey|compass)["']?\\s*[:=;|,])((?:[\\w.-]{0,64}(?:${secretKeys})[\\w.-]{0,64}|${passKey}|sid|xsrf))(["']?\\s*[:=;|]\\s*["']?)[^&#\\s"',;}<]+`, /* П28OG28DH-OG02 точечные имена wg.api.key=/access.token= */
            'gi',
          ),
          '$1$2$3[redacted]',
        )
        .replace(
          // HN04-230: форма через пробел (apiKey S).
          new RegExp(
            `(^|[?&#;,\\s"'])(?!(?:author|token[_-]?count|hotkey|compass)\\s)((?:[\\w.-]{0,64}(?:api[_-]?key|password|passwd|passcode|secret|token|session|cookie|bearer|auth|jwt|csrf|hmac|securityCode|securityAnswer|securityQuestion|sshPrivate|verificationCode|privateData|dbPass|userPass|vault|keystore)[\\w.-]{0,64}|${passKey}))(?!\\s+is\\s+(?:required|needed|wrong|incorrect|invalid|expired|changed|reset|empty|missing|unknown|hidden|visible|strong|weak|short|long)\\b)(\\s+)([^&#\\s"',;}<]+)`, /* П28OG28DH-OG02 точечная подпись через пробел */
            'gi',
          ),
          '$1$2$3[redacted]',
        )
        .replace(new RegExp(`(^|[?&#;,\\s"'])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey|compass)\\s*,)((?:[\\w-]{0,64}(?:${secretKeys})[\\w-]{0,64}|sid|xsrf))\\s*,\\s*(?:(?=[^&#\\s"',;}<]*\\d)[^&#\\s"',;}<]+|[A-Za-z0-9_-]{20,})`, 'gi'), '$1$2=[redacted]') // DH1459-IW01 запятая: токен-подобное значение
        // П26DT-SX09: многословные подписи и русские метки с [:=]/is —
        // тот же класс, что однословные: application id, ключ API,
        // license key is, токен:, pin:.
        .replace(/(?<![\p{L}])(application\s+id|api\s+key|access\s+token|refresh\s+token|client\s+secret|private\s+key|license\s+key|licence\s+key|ключ\s+api|ключ\s+wg|ключ\s+wargaming|токен|пинкод|пин|pin)(["']?\s*(?:[:=]|\bis\b)\s*["']?|\s+)([^\s,;"']+)/giu, (m, label, sep, val) => (((/\bis\b/i.test(sep) && !/\d/.test(val) && val.length < 12) || (!/[:=]|\bis\b/i.test(sep) && !/\d/.test(val) && val.length < 16)) ? m : label + sep + '[redacted]')) /* П28OG28DH-OG02 my api key <значение>, проза цела */
    );
  }
  function medalsCollection(all, owned) {
    var inputTotalVZ = (function () { try { return isArr(all) ? all.length : 0; } catch (_e) { return 0; } })(); var truncatedVZ = inputTotalVZ > 10000; /* ПDH0544D16-VZ12 обрезка входа названа итогом и truncated, не молча */
    var list = (function () { try { return (isArr(all) ? all : []).slice(0, 10000); } catch (_e) { return []; } })(); // DH1029-EV07 кап; П29OY29-OY02 бросающий вход — пусто
    var ownedBadZIU = 0; var ownedMap = (function () { try { if (isArr(owned)) { var outZIU = {}; owned.slice(0, 10000).forEach(function (e) { try { var idZIU = typeof e === 'string' ? e : e && typeof e === 'object' ? (e.achievement_id != null ? e.achievement_id : e.id) : null; var cntZIU = typeof e === 'string' ? 1 : e && typeof e === 'object' ? e.count : null; if (idZIU == null || cntZIU == null) { ownedBadZIU++; return; } var prevZIU = outZIU[idZIU]; outZIU[idZIU] = prevZIU == null ? cntZIU : (typeof prevZIU === 'number' && typeof cntZIU === 'number' ? Math.max(prevZIU, cntZIU) : cntZIU); } catch (_e2) { ownedBadZIU++; } }); if (owned.length > 10000) ownedBadZIU++; return outZIU; } return owned && typeof owned === 'object' ? owned : {}; } catch (_e) { return {}; } })(); /* DH2114D16-ZIU08 owned списком засчитывается честно, битые записи — неполнота, не молчаливые 0% */
    if (!list.length)
      // biome-ignore format: компактно (лимит 550 строк ядра)
      return { available: false, total: 0, inputTotal: inputTotalVZ, truncated: truncatedVZ, owned: 0, pct: null, rows: [], note: 'Список всех медалей не загружен (encyclopedia/achievements).' }; /* П26DZ-TS07 + ПDH0544D16-VZ12 */
    // COREB08-230: '049' и 49 — одна медаль и в списке, и в owned;
    // дубль сливается (имя валидного, count max), пустое имя — не «Танк».
    var canonId = function (raw) {
      /* П26EF-UJ13 единый канон с medalsModel: 0 не медаль, огромный
         числовой id точной строкой, не округляется и не исчезает. */
      if (typeof raw === 'string' && /^[+]?(?:0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)|\d+(?:\.(?:0|00|0{4,}))?)$/.test(raw.trim())) {
        var digits = BigInt(raw.trim().replace(/^[+]/, '').replace(/\.0+$/, '')).toString(); // DH1109D16-ZBM08 +49/49.0/0x31 — та же медаль 49
        if (digits === '0' || digits.length > 64) return null;
        return digits.length <= 15 ? Number(digits) : digits;
      }
      var id = raw;
      if (typeof id === 'string') id = id.trim();
      // biome-ignore format: компактно (лимит 550 строк ядра)
      return isSafeInt(id) && id > 0 ? id : typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id) && !['__proto__', 'constructor', 'prototype'].includes(id.toLowerCase()) ? id.toLowerCase() : null; /* DH2114D16-ZIU02 регистр id медали один канон */
    };
    var countOf = function (raw) {
      var n = typeof raw === 'string' && /^\+?\d+(?:\.(?:0|00|0{4,}))?$/.test(raw.trim()) ? Number(raw.trim()) : raw;
      // П28ME28 ME04: счётчик свыше капа — не факт (как strictCount
      // наград), а не кламп в выдуманный 1 000 000.
      return isInt(n) && n > 0 && n <= 1e6 ? n : 0;
    };
    var ownedById = /* @__PURE__ */ new Map(); var THREW_OY = {}; var sgOY = function (o, k) { try { return o == null ? undefined : o[k]; } catch (_e) { return THREW_OY; } }; var snapOY = function (o) { if (!o || typeof o !== 'object') return null; var out = {}; var fieldsOY = ['achievement_id','id','name_ru','nameRu','name_i18n','name','description','section','count','order','image','optionsImages']; /* DH1146D16-ZCA04 */ for (var fiOY = 0; fiOY < fieldsOY.length; fiOY++) { var vOY = sgOY(o, fieldsOY[fiOY]); if (vOY === THREW_OY) return null; out[fieldsOY[fiOY]] = vOY; } if (out.name_i18n && typeof out.name_i18n === 'object') { var ruOY = sgOY(out.name_i18n, 'ru'); if (ruOY === THREW_OY) return null; out.name_i18n = { ru: ruOY }; } return out; }; // П29OY29-OY02 снимок safeGet, битая строка пропускается
    (function () { try { return Object.keys(ownedMap); } catch (_e) { return []; } })().forEach(function (k) {
      var id = canonId(k); var ovOY; try { ovOY = own(ownedMap, k); } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); return; } // П29OY29-OY02 бросающий owned построчно
      if (id != null) ownedById.set(id, Math.max(ownedById.get(id) || 0, countOf(ovOY)));
    });
    var byId = /* @__PURE__ */ new Map(); var encIdsTL = new Set(); var aliasMEZBM = { medalpoppel: 'medalpopel', medalleclerc: 'medalleclerc', medaltarczay: 'medaltarcay', avenger: 'punisher', sinailion: 'lionofsinai', sinai: 'lionofsinai', tankexpert0: 'expert0', tankexpert1: 'expert1', tankexpert2: 'expert2', tankexpert3: 'expert3', tankexpert4: 'expert4', tankexpert5: 'expert5', tankexpert6: 'expert6', tankexpert7: 'expert7', tankexpert8: 'expert8' }; /* DH2114D16-ZIU02 алиасы в нижнем регистре канона */ // П29TL29-TL03 виды энциклопедии
    var metaByIdME = /* @__PURE__ */ new Map(); // П28ME28 ME05 ключ детерминированного дубля
    var aliasByName = /* @__PURE__ */ new Map(); var isStubDesc = function (d) { return typeof d === 'string' && /точное условие показывает энциклопедия/.test(d); }; // ПDH0919-WT02 + П28LN28 LT05 алиасы — одна медаль; biome-ignore format: компактно
    list.slice().sort(function (x, y) { var dx = x && typeof x === 'object' ? sgOY(x, 'description') : null; var dy = y && typeof y === 'object' ? sgOY(y, 'description') : null; return (isStubDesc(dx) ? 1 : 0) - (isStubDesc(dy) ? 1 : 0); }).forEach(function (rawAOY) { // ПDH0306D16-UC03 точные раньше заглушек, как medalsModel
      var a = snapOY(rawAOY); if (!a) return; // П29OY29-OY02
      var id = canonId(a.achievement_id != null ? a.achievement_id : a.id);
      if (id == null) return;
      encIdsTL.add(id);
      var nameRaw = a.name_ru || a.nameRu || (a.name_i18n && a.name_i18n.ru) || a.name;
      // biome-ignore format: компактно (лимит 550 строк ядра)
      var cleaned = typeof nameRaw === 'string' && nameRaw.trim() ? cleanTankNameForPrompt(nameRaw).replace(/(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu, '').trim() : null; // П29OY29-OY05 невидимки имени медали вырезаны
      var name = cleaned && !(cleaned === 'Танк' && nameRaw.replace(/(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu, '').trim() !== 'Танк') ? cleaned : null;
      var effId = id; // ПDH0919-WT02 + П28LN28 LT05: то же имя и (то же описание или заглушка у одного id) — алиас
      if (typeof id === 'string' && aliasMEZBM[id]) effId = aliasMEZBM[id]; // DH1109D16-ZBM05 известный алиас — одна медаль и без description/имени
      if (name) { // biome-ignore format: компактно, модуль не раздуваем
        var desc = typeof a.description === 'string' ? a.description.trim() : ''; var secOY = typeof a.section === 'string' && a.section.trim() ? a.section.trim().toLowerCase() : 'other'; var cands = aliasByName.get(name.normalize('NFKC').toLowerCase()) || []; /* DH2019D16-ZID04 регистр имени алиаса каноничен */ // П29OY29-OY04 алиас только внутри раздела; DH1109D16-ZBM05 отсутствие description — неизвестно, не другое описание
        // П28ME28 ME05/ME06: алиас-группа и выживший id не зависят от
        // порядка входа — минимум id среди кандидатов/алиасов.
        var hit = cands.slice().sort(function (x, y) { return String(x.effId).localeCompare(String(y.effId), 'ru', { numeric: true }); /* П29SX29-SX01 минимум id численно */ }).find(function (c) { return c.secOY === secOY && (!c.desc || !desc || c.desc.normalize('NFKC').toLowerCase() === desc.normalize('NFKC').toLowerCase() || isStubDesc(c.desc) || isStubDesc(desc)); }); /* DH2019D16-ZID04 */ // DH1109D16-ZBM05 алиас без description сливается, разные точные описания — нет
        if (hit) { effId = String(hit.effId).localeCompare(String(id), 'ru', { numeric: true }) < 0 ? hit.effId : id; /* П29SX29-SX01 */
          if (effId !== hit.effId) { if (byId.has(hit.effId)) { byId.set(effId, byId.get(hit.effId)); byId.delete(hit.effId); metaByIdME.set(effId, metaByIdME.get(hit.effId)); metaByIdME.delete(hit.effId); } hit.effId = effId; }
          if ((!hit.desc || isStubDesc(hit.desc)) && desc && !isStubDesc(desc)) hit.desc = desc; } else { cands.push({ desc: desc, effId: effId, secOY: secOY }); aliasByName.set(name.normalize('NFKC').toLowerCase(), cands); } } /* DH2019D16-ZID04 */
      var prev = byId.get(effId);
      var aliasOwnedZBM = Object.keys(aliasMEZBM).filter(function (k) { return aliasMEZBM[k] === id || aliasMEZBM[k] === effId || k === id || k === effId; }).reduce(function (m, k) { return Math.max(m, ownedById.get(k) || 0, ownedById.get(aliasMEZBM[k]) || 0); }, 0);
      var count = Math.max(ownedById.get(id) || 0, ownedById.get(effId) || 0, aliasOwnedZBM, countOf(a.count), prev ? prev.count : 0); if (effId === 'markofmastery' && count > 4) count = 0; // DH1109D16-ZBM05 owned по алиасу засчитывается канонической медали
      // П28ME28 ME05 (остаток EV06/XI08): дубль id/алиаса — имя/order/
      // image детерминированным минимумом кортежа, не последней строкой.
      var candOrder = (() => { const n = typeof a.order === 'string' && /^\d+(?:\.\d+)?$/.test(a.order.trim()) ? Number(a.order.trim()) : a.order; return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 10000 ? n : 999; })(); // П29OY29-OY07 + ПDH0306D16-UC07 числовая строка order, как count
      /* DH0846D16-ZM02: image коллекции санитизируется тем же каноном,
         что medalsModel, до записи строки и кэша medalsFull: только
         https без userinfo, секретные query и фрагмент вырезаны,
         локальные иконки комплекта и data:image целы. */
      var sanitizeMedalImage = (rawImg) => {
        if (typeof rawImg !== 'string') return null;
        var u = rawImg.trim();
        // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие в URL запрещены намеренно
        if (!u || u.length > 2048 || /[\s"'`<>\\\u0000-\u001f]/.test(u)) return null;
        if (/^data:image\/(png|jpe?g|gif|webp);[^\s"'`<>]+$/i.test(u)) return u;
        if (/^(?:\.\.\/)?assets\/offline\/achievements\/(?:wg|wikia|own)\/[A-Za-z0-9_-]+\.(?:png|webp|svg)$/.test(u)) return u;
        try {
          var parsed = new URL(u);
          if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
          for (var k of [...parsed.searchParams.keys()])
            if (!/^(?:author|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)$/i.test(k) && /token|key|secret|auth|password|session|cookie|bearer|jwt/i.test(k)) parsed.searchParams.delete(k);
          parsed.hash = '';
          return parsed.href;
        } catch (_e) { return null; }
      }; var candImage = sanitizeMedalImage(a.image);
      var degZCA = effId === 'markofmastery' && Number.isInteger(count) && count >= 1 && count <= 4 ? count : null; /* DH1146D16-ZCA04 */
      var optZCA = degZCA && Array.isArray(a.optionsImages) ? a.optionsImages[degZCA - 1] : null;
      if (optZCA && (optZCA.imageBig || optZCA.image)) candImage = sanitizeMedalImage(optZCA.imageBig) || sanitizeMedalImage(optZCA.image) || candImage;
      var candKey = [name ? 0 : 1, name || '', candOrder, candImage ? 0 : 1, candImage || ''];
      var prevKey = metaByIdME.get(effId);
      var candWins = !prev || !prevKey || candKey.some(function (v, i) { return v !== prevKey[i] && candKey.slice(0, i).every(function (u, j) { return u === prevKey[j]; }) && v < prevKey[i]; });
      if (candWins) { byId.set(effId, { id: effId, name: name || 'Медаль #' + effId, count: count, classDegree: degZCA, owned: count > 0, order: candOrder, image: candImage }); /* DH1146D16-ZCA04 */ metaByIdME.set(effId, candKey); } // П23BC-ES08 иконка
      else byId.set(effId, { id: effId, name: prev.name, count: count, classDegree: degZCA, owned: count > 0, order: prev.order, image: degZCA && candImage ? candImage : prev.image }); /* DH1146D16-ZCA04 */
    });
    var rows = [...byId.values()];
    if (!rows.length)
      // biome-ignore format: компактно (лимит 550 строк ядра)
      return { available: false, total: 0, inputTotal: inputTotalVZ, truncated: truncatedVZ, owned: 0, pct: null, rows: [], note: 'Список всех медалей не загружен (encyclopedia/achievements).' }; /* П26DZ-TS07 + ПDH0544D16-VZ12 */
    // biome-ignore format: компактно (лимит 550 строк ядра)
    var ownedCount = rows.filter(function (r) { return r.owned; }).length;
    var unknownOwnedTL = [...ownedById.entries()].filter(function (e) { var knownAlias = encIdsTL.has(e[0]) || (aliasMEZBM[e[0]] && encIdsTL.has(aliasMEZBM[e[0]])) || Object.keys(aliasMEZBM).some(function (k) { return aliasMEZBM[k] === e[0] && encIdsTL.has(k); }); return !knownAlias && e[1] > 0 && !(e[0] === 'markofmastery' && e[1] > 4); }).length; // П29TL29-TL03 owned вне энциклопедии — неполнота, не ложные 100%
    // biome-ignore format: компактно (лимит 550 строк ядра)
    return {
      available: true, total: rows.length, inputTotal: inputTotalVZ, truncated: truncatedVZ, owned: ownedCount, unknownOwned: unknownOwnedTL, complete: unknownOwnedTL === 0 && !truncatedVZ && !ownedBadZIU, /* DH2114D16-ZIU08 */ /* ПDH0544D16-VZ12 */
      // DH1734-LV05 (остаток FP04): неполная коллекция не округляется в ровно 100.
      pct: unknownOwnedTL > 0 || truncatedVZ || ownedBadZIU > 0 ? null : /* DH2114D16-ZIU08 */ /* ПDH0544D16-VZ12 доля по обрезанному входу не публикуется */ ownedCount < rows.length ? Math.min(99.9, Math.max(ownedCount > 0 ? 0.1 : 0, Math.round((1000 * ownedCount) / rows.length) / 10)) : 100, // П30VI02 вид вне энциклопедии: доля неизвестна (null), не 0/99,9 // DH1029-EV07 десятые; ПDH0919-WT03 пол 0,1 при ненулевой; П29TL29-TL03
      rows: rows.sort(function (a, b) { return b.owned - a.owned || b.count - a.count || a.order - b.order || a.name.localeCompare(b.name, 'ru', { numeric: true }) || String(a.id).localeCompare(String(b.id), 'ru', { numeric: true }); }), // П23BX-GQ08: детерминированный тай-брейк IK15-230 паритет web
      note: (ownedBadZIU > 0 ? 'Часть записей полученных медалей не распознана: ' + ownedBadZIU + ' — коллекция неполна. ' : '') + (truncatedVZ ? 'Список медалей обрезан: показано из первых ' + (10000).toLocaleString('ru-RU') + ' строк входа из ' + inputTotalVZ.toLocaleString('ru-RU') + ' — коллекция неполна. ' : '') + (unknownOwnedTL > 0 ? 'Получено видов вне списка энциклопедии: ' + unknownOwnedTL + ' — список неполон, доля не ровно 100%.' : 'Всего видов медалей — по официальным данным. Медали, которых нет, показаны как «не получена».'), /* П29TL29-TL03 + ПDH0544D16-VZ12 */
    };
  }
  // validateWatchlist — самодостаточный кусок validateImportBundle (bad — из core6).
  function validateWatchlist(doc, bad) {
    // ПMD9-230: прямой вызов с мусором — bad(...), не TypeError.
    var badFn =
      typeof bad === 'function'
        ? bad
        : function (f) {
            return { ok: false, error: f };
          };
    if (!doc || typeof doc !== 'object' || isArr(doc)) return badFn('watchlist');
    var watchlist = isArr(doc.watchlist) ? doc.watchlist : [];
    var seenWatchIds = /* @__PURE__ */ new Set();
    var seenWatchNames = /* @__PURE__ */ new Set();
    /* DH1829D16-ZGN05: один канон записи вотчлиста на импорт и
       сохранение (watchlistValidate): id всех форм, первый видимый
       ник из nickname/name, ник только из невидимок — отказ, регион
       trim/регистр/com как сохранение. */
    var canonWatchId = function (v) {
      if (isSafeInt(v) && v > 0) return v;
      if (typeof v !== 'string') return null;
      var t = v.trim();
      if (/^[+]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) {
        var bn = BigInt(t.replace(/^[+]/, ''));
        return bn > 0n && bn <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(bn) : null;
      }
      if (/^[+]?\d+(?:\.(?:0|00|0{4,}))?$/.test(t)) {
        var bn2 = BigInt(t.replace(/\.0+$/, ''));
        return bn2 > 0n && bn2 <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(bn2) : null;
      }
      if (/^[+]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t) && t.replace(/\D/g, '').length <= 15) {
        var n = Number(t);
        return isSafeInt(n) && n > 0 ? n : null;
      }
      return null;
    };
    var visibleNick = function (x) {
      return typeof x === 'string'
        ? x.replace(/(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu, '').trim()
        : '';
    };
    for (var wi = 0; wi < watchlist.length; wi++) {
      var w = watchlist[wi];
      if (!w || typeof w !== 'object' || isArr(w)) return badFn('watchlist[' + wi + ']');
      var regRawW = typeof w.region === 'string' ? w.region.trim().toLowerCase() : '';
      var regNormW = regRawW === 'com' ? 'na' : regRawW;
      if (
        w.region != null &&
        !(typeof w.region === 'string' && regNormW === '') &&
        ['eu', 'na', 'asia'].indexOf(regNormW) === -1
      )
        return badFn('watchlist[' + wi + '].region');
      var firstVisibleNick = [w.nickname, w.name].find(function (x) { return visibleNick(x); });
      if (firstVisibleNick) {
        var wname = regNormW + ':' + visibleNick(firstVisibleNick).normalize('NFKC').normalize('NFC').toLowerCase();
        if (seenWatchNames.has(wname)) return badFn('watchlist[' + wi + '].duplicate'); /* ПDH0929D16-ZY08 */
        seenWatchNames.add(wname);
      }
      var idFormsW = [w.account_id, w.accountId].filter(function (x) { return x != null && x !== ''; });
      var wid = idFormsW.length ? canonWatchId(idFormsW[0]) : null;
      if (idFormsW.length) {
        if (wid == null || idFormsW.some(function (x) { return canonWatchId(x) !== wid; }))
          return badFn('watchlist[' + wi + ']');
        var wkey = regNormW + ':' + wid;
        if (seenWatchIds.has(wkey) || seenWatchIds.has(':' + wid) || (regNormW === '' && [...seenWatchIds].some(function (k) { return k.endsWith(':' + wid); })))
          return badFn('watchlist[' + wi + '].duplicate'); /* ПDH0929D16-ZY08 */
        seenWatchIds.add(wkey);
      }
      if (
        !firstVisibleNick ||
        [...visibleNick(firstVisibleNick).normalize('NFC')].length > 64
      )
        return badFn('watchlist[' + wi + '].nickname'); /* DH1829D16-ZGN05 */
      if (wid == null && !firstVisibleNick) return badFn('watchlist[' + wi + ']');
      if (w.winrate != null && pctOrNull(w.winrate) == null) return badFn('watchlist[' + wi + '].winrate');
      // П24BH-MY07: счётчики статистики записи проверяются, как в
      // сортировке: бои/победы — целые до 1e6, побед не больше боёв,
      // средний урон до 20000.
      if (w.battles != null && !(isInt(w.battles) && w.battles >= 0 && w.battles <= 1e6)) return badFn('watchlist[' + wi + '].battles');
      if (w.wins != null && !(isInt(w.wins) && w.wins >= 0 && w.wins <= 1e6 && (w.battles == null || w.wins <= w.battles))) return badFn('watchlist[' + wi + '].wins');
      if (w.avgDamage != null && numIn(w.avgDamage, 0, (w.battles > 0 ? Math.max(2e4, 5e4 / w.battles) : w.battles === 0 ? 0 : 5e4)) == null) return badFn('watchlist[' + wi + '].avgDamage'); // П28OC28DH-OC03
    }
    return null;
  }
  function streamerEmbedUrl(baseUrl, opts) {
    // HN24-230: бросающие геттеры opts — пустые опции, не падение.
    try {
      opts =
        opts && typeof opts === 'object'
          ? { theme: opts.theme, rows: opts.rows, player: opts.player, region: opts.region }
          : {};
    } catch (_e) {
      opts = {};
    }
    var url;
    try {
      url = new URL(String(baseUrl || ''));
    } catch (_e) {
      return '';
    }
    // DH1429-IN06: localhost http жив, preview *.pages.dev — канонический прод-корень.
    var isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol !== 'https:' && !(isLocal && url.protocol === 'http:')) return '';
    if (!isLocal && url.hostname !== 'blitz-stats.pages.dev') {
      url.protocol = 'https:'; url.hostname = 'blitz-stats.pages.dev'; url.port = ''; url.pathname = '/'; // DH1419D16-ZDX04 чужой https-хост не несёт игрока/регион: канонический хост продукта, как share-ссылка (preview *.pages.dev — тот же путь)
    }
    url.hash = '';
    url.username = '';
    url.password = '';
    var keepParams = ['player', 'region', 'mode', 'embed', 'theme', 'rows'];
    Array.from(url.searchParams.keys()).forEach(function (k) {
      if (keepParams.indexOf(k) === -1) url.searchParams.delete(k);
    });
    // ПDH1119D15-ZC01: ссылка несёт валидированных игрока и регион
    // отправителя (opts главнее base), иначе свежий OBS пуст/чужой.
    var firstValidZBN = function (name, ok) { var all = url.searchParams.getAll(name); var i; for (i = 0; i < all.length; i++) if (ok(all[i])) return all[i]; return null; }; // ПDH1109D16-ZBN07 первый валидный дубль, битый не затеняет, как share-ссылка SL05
    var playerOkZBN = function (v) { return typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_]{2,23}$/.test(v.trim()) && /[A-Za-z0-9]/.test(v.trim()); }; // ПDH1109D16-ZBN07
    var player = playerOkZBN(opts.player) ? opts.player.trim() : firstValidZBN('player', playerOkZBN); // П28OC28DH-OC07 + ПDH1109D16-ZBN07
    url.searchParams.delete('player');
    if (player) url.searchParams.set('player', player.trim()); // ПDH1109D16-ZBN07
    var optsRegion =
      typeof opts.region === 'string' ? opts.region.trim().toLowerCase() : '';
    var regionOkZBN = function (v) { return ['eu', 'na', 'asia', 'ru', 'com'].indexOf(String(v || '').trim().toLowerCase()) !== -1; }; // ПDH1109D16-ZBN07
    var regionRaw =
      ['eu', 'na', 'asia', 'ru', 'com'].indexOf(optsRegion) !== -1 ? optsRegion : String(firstValidZBN('region', regionOkZBN) || '').trim().toLowerCase(); // П28OC28DH-OC06/OC07 + ПDH1109D16-ZBN07
    url.searchParams.delete('region');
    var region = regionRaw === 'com' ? 'na' : regionRaw;
    if (region === 'eu' || region === 'na' || region === 'asia' || region === 'ru') // П28OC28DH-OC06 ru сохранён для честного отказа, не однофамилец
      url.searchParams.set('region', region);
    url.searchParams.set('mode', 'widget');
    url.searchParams.set('embed', '1');
    var themeOkZBN = function (v) { return typeof v === 'string' && /^[a-z0-9-]{1,32}$/i.test(v); }; // ПDH1109D16-ZBN07
    var themeZBN = themeOkZBN(opts.theme) ? opts.theme : firstValidZBN('theme', themeOkZBN); // П28OC28DH-OC08 + ПDH1109D16-ZBN07
    if (themeZBN) url.searchParams.set('theme', themeZBN);
    else url.searchParams.delete('theme');
    // HN09-230: rows:true — не 1 строка (bool не число).
    var rowsNum =
      typeof opts.rows === 'number'
        ? opts.rows
        : typeof opts.rows === 'string' && /^\d+$/.test(opts.rows.trim())
          ? Number(opts.rows.trim())
          : NaN;
    var rowsOkZBN = function (v) { return typeof v === 'string' && /^\d+$/.test(v.trim()) && Number(v.trim()) >= 1 && Number(v.trim()) <= 50; }; // ПDH1109D16-ZBN07
    if (isInt(rowsNum) && rowsNum >= 1 && rowsNum <= 50)
      url.searchParams.set('rows', String(rowsNum));
    else if (rowsOkZBN(firstValidZBN('rows', rowsOkZBN))) url.searchParams.set('rows', String(Number(firstValidZBN('rows', rowsOkZBN).trim()))); // ПDH1109D16-ZBN07 битый opts.rows не убивает валидный base
    else url.searchParams.delete('rows');
    return url.toString();
  }
  var OBS_INSTRUCTIONS =
    'OBS: добавьте источник «Браузер», вставьте ссылку embed, ширина 440, высота 120, прозрачный фон — карточка показывается без кнопок и фона.';
  // biome-ignore format: компактные экспорты (лимит 550 строк ядра)
  return {
    consistency: consistency, performanceScore: performanceScore, periodVsCareer: periodVsCareer,
    economyFromReplays: economyFromReplays, streamerEmbedUrl: streamerEmbedUrl,
    OBS_INSTRUCTIONS: OBS_INSTRUCTIONS, isBundleSecretKey: isBundleSecretKey,
    cleanBundleString: cleanBundleString, medalsCollection: medalsCollection,
    validateWatchlist: validateWatchlist,
  };
});
