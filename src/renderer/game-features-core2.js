// game-features-core2.js — 2.3.0, распил порции 2-3 game-features.js:
// biome-ignore-all format: уплотнённый модуль (лимит 560 строк); только переносы, код прежний.
// взвод/соло, стрики/тильт, ТТХ, зал, рекорды, adopt/dedupe строк дня дословно; после core.
((root, factory) => {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(require('./game-features-core.js'));
  else root.GameFeaturesCore2 = factory(root.GameFeaturesCore);
})(typeof self !== 'undefined' ? self : this, (Core) => {
  const { MIN_BATTLE_MS, NO_DATA, NO_REPLAYS, ONLY_REPLAYS, TANK_HASH, addBattle } = Core;
  const { arrFrom, arrOrEmpty, boolLike, canonId, cleanReplayName, dateMs, dmgVal } = Core;
  const { fin, intIn, isArr, isNum, isStr, isValidDay, jStr, mMax, mRound, normResult } = Core; // WN01-WN03 канон исхода/урона
  const { newBucket, normTankId, nowMs, numIn, oKeys, pct2, pluralRu } = Core;
  const { round, seenOnce, str, tierOrNull, ymdLocal } = Core; /* DH0859D16-ZP03 sweep */

  // ---------- П.4: взвод vs соло — только из реплеев ----------
  // КАЧЕСТВО: взвод определяется по platoonId автора боя И наличию
  // совзводного в той же команде (один platoonId без напарника в списке
  // игроков — не взвод, а шум парсера). Без списка players — отказ.
  function computePlatoonSplit(replays, accountId, region) {
    var list = arrOrEmpty(replays);
    if (!list.length) return {
        available: false,
        solo: null,
        platoon: null,
        unknown: 0,
        note: NO_DATA.platoonWg + NO_REPLAYS,
      }; // WN03 unknown назван и при недоступности
    var solo = newBucket(), platoon = newBucket(); var unknown = 0;
    var seenPlatoonBattle = new Set();
    var playersKey = (r) => r.players.map((p) => p ? jStr([canonId(p.accountId), [1, 2, '1', '2'].includes(p.team) ? Number(p.team) : str(p.team), canonId(p.platoonId)]) : 'null').sort().join(';'); // WN01 состав не зависит от порядка игроков
    var preciseAt = (r) => { var v = r.at != null ? r.at : r.ts; if (typeof v === 'number' || (isStr(v) && /^\d+(\.\d+)?$/.test(v.trim()))) { var ms = dateMs(v); return fin(ms) ? ms : null; } if (isStr(v) && /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(v.trim())) { var ms2 = dateMs(v); return fin(ms2) ? ms2 : null; } return null; }; // WN02 дата без времени — не идентичность
    var sigOf = (r) => ({ res: normResult(r), dmg: dmgVal(r.damage), at: preciseAt(r), players: playersKey(r), tank: canonId(r.tankId), acc: canonId(r.accountId) }); // WN03
    var conflictArena = new Set(); var sigArena = new Map(); var arenaKeyYB = (r) => { var reg = isStr(r.region) ? r.region.trim().toLowerCase() : ''; if (reg === 'com') reg = 'na'; return canonId(r.arenaId) + '|' + (canonId(r.accountId) ?? '') + '|' + (['eu', 'na', 'asia', 'ru'] /* DH0026D17-ZKY05 ru — свой владелец */.includes(reg) ? reg : ''); }; // ПDH0759D16-YB06 тройка arena+account+регион
    list.forEach((r) => { if (!r || !isArr(r.players) || !r.players.length) return; var c = canonId(r.arenaId) == null ? null : arenaKeyYB(r); if (c == null) return; var sg = sigOf(r); var prev = sigArena.get(c); if (prev && ['res', 'dmg', 'at', 'players', 'tank', 'acc'].some((f) => prev[f] != null && sg[f] != null && prev[f] !== sg[f])) conflictArena.add(c); else if (!prev) sigArena.set(c, sg); else for (var f2 of Object.keys(sg)) if (prev[f2] == null) prev[f2] = sg[f2]; }); // WN03 конфликтный дубль arenaId — карантин целиком, не первый
    list.forEach((r) => {
      if (!r || !isArr(r.players) || !r.players.length) {
        unknown++;
        return;
      }
      var arenaCanon = canonId(r.arenaId);
      var arenaKey = arenaCanon != null ? arenaKeyYB(r) : null; // ПDH0759D16-YB06
      if (arenaKey != null && conflictArena.has(arenaKey)) { if (!seenOnce(seenPlatoonBattle, 'conflict:' + arenaKey)) unknown++; return; } // WN03
      var sgKey = sigOf(r);
      var battleKey = arenaKey != null ? 'a:' + arenaKey : 'f:' + jStr([sgKey.at, isStr(r.at) && /^\d{4}-\d{2}-\d{2}$/.test(r.at.trim()) ? r.at.trim() : null, sgKey.res, sgKey.dmg, sgKey.players, sgKey.tank, sgKey.acc]); // WN01/WN02 ключ включает состав, дата без времени бои не сливает
      if (seenOnce(seenPlatoonBattle, battleKey)) return;
      var ownIdP = accountId && typeof accountId === 'object' ? accountId.accountId ?? accountId.account_id : accountId; var ownRegRawP = region ?? (accountId && typeof accountId === 'object' ? accountId.region : null); var canonRegP = (v) => { var t = isStr(v) ? v.trim().toLowerCase() : ''; return t === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'].includes(t) ? t : null; }; var ownRegP = canonRegP(ownRegRawP); // П21REG пара
      var idsP = ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id'].map((k) => r[k]).filter((v) => v != null && v !== ''); var rcP = ['region', 'ownerRegion', 'owner_region'].map((k) => r[k]).filter((v) => v != null && !(isStr(v) && v.trim() === '')).map(canonRegP);
      if ((ownRegRawP != null && !(isStr(ownRegRawP) && ownRegRawP.trim() === '') && ownRegP == null) || rcP.some((c) => c == null) || new Set(rcP).size > 1 || (rcP.length && ownRegP && rcP[0] !== ownRegP) || (ownIdP != null && ownIdP !== '' && idsP.length && !(canonId(ownIdP) != null && idsP.every((v) => canonId(v) === canonId(ownIdP))))) return;
      var roomNumZIU = typeof r.roomTypeId === 'number' && Number.isFinite(r.roomTypeId) ? r.roomTypeId : isStr(r.roomTypeId) && /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(r.roomTypeId.trim()) ? Number(r.roomTypeId.trim()) : null; var trainReZIU = /(?<!не\s)(?<!не-)(?<!не)(?<!non-)(?<!non\s)(?<!non)(?<!not\s)(?:трениров|training)/i; var atMsZIU = preciseAt(r); if (atMsZIU == null && isStr(r.date)) { var dmZIU = Date.parse(r.date); atMsZIU = fin(dmZIU) ? dmZIU : null; } if (roomNumZIU === 2 || (isStr(r.roomType) && trainReZIU.test(r.roomType)) || (isStr(r.mode) && trainReZIU.test(r.mode)) || (r.roomTypeId != null && r.roomTypeId !== '' && (roomNumZIU == null || [0, 1, 2, 4, 5, 7, 8, 22, 23, 24, 25, 26, 54].indexOf(roomNumZIU) < 0)) || (isStr(r.roomType) && /^Тип \d+$/.test(r.roomType.trim())) || (atMsZIU != null && atMsZIU > nowMs() + 3600000)) { unknown++; return; } /* DH2114D16-ZIU01 тренировка/неизвестная комната/будущий бой — unknown, не взводная статистика, как карты/режимы RV */
      // ПРЕНД, C7: см. историю (size-limit dedup).
      var me = null;
      var wantCanon = canonId(accountId ?? r.accountId);
      // LO07-230: первая строка своего игрока решает; поздний дубль
      // с другой командой не переворачивает solo/platoon (last-wins).
      r.players.forEach((p) => {
        if (!me && p && wantCanon != null && canonId(p.accountId) === wantCanon) me = p;
      });
      // HN14-230, GD13: см. историю (size-limit dedup).
      if (!me) {
        unknown++;
        return;
      }
      var teamOk = (v) => [1, 2, '1', '2'].includes(v);
      if (!teamOk(me.team)) {
        unknown++;
        return;
      }
      var meAccount = canonId(me.accountId); var mePlatoon = canonId(me.platoonId);
      var mates = r.players.filter((p) => {
        if (!p || !teamOk(p.team)) return false;
        if (str(p.team) !== str(me.team)) return false;
        var pAccount = canonId(p.accountId); var pPlatoon = canonId(p.platoonId);
        return (
          pAccount != null &&
          pAccount !== meAccount &&
          mePlatoon != null &&
          pPlatoon != null &&
          pPlatoon === mePlatoon
        );
      });
      addBattle(mates.length ? platoon : solo, r);
    });
    function fin(x) {
      return {
        battles: x.battles,
        wins: x.wins,
        winrate: x.battles && x.knownBattles ? pct2(x.wins, x.knownBattles) : null,
        avgDamage: x.battles && x.damageBattles ? mRound(x.damage / x.damageBattles) : null,
      };
    }
    if (!solo.battles && !platoon.battles) return {
        available: false,
        solo: null,
        platoon: null,
        unknown,
        note: 'В реплеях нет списка игроков (platoonId) — сплит взвод/соло посчитать нельзя.',
      }; // WN03
    return { available: true, solo: fin(solo), platoon: fin(platoon), unknown, note: ONLY_REPLAYS + '. Взвод — бой, где в списке игроков есть совзводный с тем же platoonId.', };
  }

  // ---------- П.5: стрики и тильт ----------
  // history: записи battleHistory { at, battles, wins, damage }.
  // КАЧЕСТВО: стрик считается ТОЛЬКО по одиночным боям (battles===1):
  // порядок боёв внутри агрегата «k боёв» неизвестен, и приписывать ему
  // серию — выдумка. Пороги тильта — консервативные, с причинами.
  var TILT = { lossStreakSevere: 4, lossStreakWatch: 3, last10Winrate: 30, damageDropPct: 20 };
  Object.freeze(TILT); // HN23-230
  function computeStreaks(history, careerAvgDamage) {
    var seenBattle = new Set();
    // FE13, ПCU-230: см. историю (size-limit dedup).
    // GB20-230: см. историю (size-limit dedup).
    // Агрегат «k боёв» хронологически стоит между одиночными боями и
    // серию через себя не склеивает: агрегат одних побед/без побед —
    // точный блок той же серии, смешанный агрегат серию обрывает
    // (порядок внутри неизвестен), а окно последних боёв агрегатные
    // бои не прячет. Счётчики строкой из синка — те же числа.
    var canonCountStreak = (v) => {
      var n = typeof v === 'number' ? v : isStr(v) && /^\d+$/.test(v.trim()) ? Number(v.trim()) : null;
      return Number.isSafeInteger(n) && n >= 0 ? n : null;
    };
    var entries = [];
    arrOrEmpty(history).forEach((e) => {
      if (!e?.at) return;
      var t = dateMs(e.at);
      if (!fin(t) || t < MIN_BATTLE_MS || t > nowMs() + 300000) return; /* П26EH-UR03 будущий бой — не серия, льгота только на сдвиг часов */
      var b = canonCountStreak(e.battles);
      var w = canonCountStreak(e.wins);
      if (b == null || b < 1 || b > 100000 || w == null || w > b) return;
      var losses = canonCountStreak(e.losses);
      var draws = canonCountStreak(e.draws);
      var key = [t, b, w, dmgVal ? dmgVal(e.damage) : e.damage, e.tank, canonCountStreak(e.xp), canonCountStreak(e.frags)].join('|');
      if (seenOnce(seenBattle, key)) return;
      var conflict = (losses != null && w + losses + (draws || 0) > b) || (draws != null && w + (losses || 0) + draws > b);
      var mixed = conflict || (w > 0 && w < b);
      entries.push({ t: t, battles: b, wins: w, damage: e.damage, single: b === 1, mixed: mixed, win: !mixed && w === b });
    });
    entries.sort((a, b) => a.t - b.t);
    var singles = entries.filter((e) => e.single);
    var out = {
      available: singles.length > 0 || entries.some((e) => !e.mixed), /* DH1814D16-ZGJ04 */
      singlesUsed: singles.length,
      aggregatesUsed: entries.length - singles.length,
      current: null,
      longestWin: 0,
      longestLoss: 0,
      last10: null,
      tilt: { level: 'none', reasons: [] },
      note: '',
    };
    if (!singles.length && !entries.some((e) => !e.mixed)) { /* DH1814D16-ZGJ04 однородный агрегат — точная серия */
      out.note =
        'Нет одиночных боёв в журнале — стрик не считается (смешанные агрегаты «k боёв» серию дать не могут: порядок боёв внутри неизвестен).';
      return out;
    }
    var cur = null,
      run = 0,
      lw = 0,
      ll = 0,
      curKnown = false;
    entries.forEach((e) => {
      if (e.mixed) {
        cur = null;
        run = 0;
        curKnown = false;
        return;
      }
      var w = e.win;
      if (curKnown && cur === w) run += e.battles;
      else {
        run = e.battles;
        cur = w;
        curKnown = true;
      }
      if (w) lw = mMax(lw, run);
      else ll = mMax(ll, run);
    });
    // ПРЕНД-C7: wins=0 в журнале — поражение ИЛИ ничья, данные их не
    // различают. win=true только для серии побед; для серии без побед
    // win=null + kind='notWin', а не выдуманное «поражение».
    out.current = curKnown ? { win: cur ? true : null, kind: cur ? 'win' : 'notWin', length: run } : { win: null, kind: 'unknown', length: 0 };
    out.longestWin = lw;
    out.longestLoss = ll;
    // Окно последних 10 боёв включает агрегаты целиком: запись на
    // границе окна не режется (победы внутри неё по частям неизвестны),
    // поэтому боёв в окне может быть больше 10 — подпись называет факт.
    var last10 = [];
    var last10Battles = 0;
    for (var li = entries.length - 1; li >= 0 && last10Battles < 10; li--) {
      last10.unshift(entries[li]);
      last10Battles += entries[li].battles;
    }
    var w10 = 0;
    var d10Battles = 0;
    var d10 = 0;
    last10.forEach((e) => {
      w10 += e.wins;
      var dv10 = canonCountStreak(e.damage); // П27GR-XO07/XO12
      if (dv10 != null && dv10 <= Math.max(20000 * e.battles, 50000)) { d10Battles += e.battles; d10 += dv10; }
    });
    out.last10 = {
      battles: last10Battles,
      window: 10,
      // При <10 боёв подпись честная: «последние N боёв», не last10.
      label:
        (last10Battles === 1 ? 'последний ' : 'последние ') /* П30VI04 прилагательное — по числу боёв, не по окончанию */ + last10Battles + ' ' + pluralRu(last10Battles, 'бой', 'боя', 'боёв') + ',', /* П27ES-VL03 согласование */
      wins: w10,
      winrate: pct2(w10, last10Battles),
      avgDamage: d10Battles ? mRound(d10 / d10Battles) : null, damageBattles: d10Battles, // П23BX-GR07 покрытие
    };
    // ПРЕНД-C7: уровень тильта — по тяжести самих причин. Watch-причина
    // (3 без побед) не становится severe только из-за низкого винрейта
    // окна без падения урона.
    var severeReasons = [];
    var watchReasons = [];
    if (curKnown && !cur && run >= TILT.lossStreakSevere)
      severeReasons.push(
        'Серия без побед: ' + run + ' подряд (порог ' + TILT.lossStreakSevere + ').',
      );
    var l10 = out.last10;
    if (
      l10.battles >= 5 &&
      l10.winrate != null &&
      l10.winrate <= TILT.last10Winrate &&
      isNum(careerAvgDamage) &&
      careerAvgDamage > 0 &&
      l10.avgDamage != null && l10.damageBattles >= Math.ceil(l10.battles / 2) && // П23BX-GR07 покрытие ≥ половины окна
      l10.avgDamage < careerAvgDamage * (1 - TILT.damageDropPct / 100)
    )
      severeReasons.push(
        'Окно из ' + // П26DV-TF03: склонение, запятая и группировка тысяч
          l10.battles.toLocaleString('ru-RU') +
          ' ' +
          pluralRu(l10.battles, 'боя', 'боёв', 'боёв') +
          ': винрейт ' +
          l10.winrate.toFixed(2).replace('.', ',') /* DH0906D16-ZU01 sweep */ +
          '% при среднем уроне ' +
          l10.avgDamage.toLocaleString('ru-RU') +
          ' против ' +
          careerAvgDamage.toLocaleString('ru-RU') +
          ' в карьере (падение > ' +
          TILT.damageDropPct +
          '%).',
      );
    if (curKnown && !cur && run === TILT.lossStreakWatch && !severeReasons.length)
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
    var inputSpecsVS = arrOrEmpty(specs);
    var inputTotalVS = inputSpecsVS.length;
    var truncatedVS = inputTotalVS > 5e3; /* ПDH0526D16-VS04 усечение входа называется, а не молчит */
    // HN33-230: кап входа — 300k строк не роняют best/рендер.
    var list = inputSpecsVS
      .slice(0, 5e3)
      .filter((s) => s && s.tankId != null); // KK03-230 неканнонический tankId сохраняется с tankId=null
    var rowsAll = list.map((s) => {
      // AS-230: отрицательные ТТХ — не данные; «лучшая перезарядка»
      // не может быть -1, ДПМ не считается из отрицательного урона.
      var specNumZGT = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v.trim()) : null); /* DH1846D16-ZGT03 строковые ТТХ строгой десятичной формой, как лаборатория OB04; экспонента и мусор — null */
      var hpZGT = specNumZGT(s.hp); var dmgZGT = specNumZGT(s.damage); var penZGT = specNumZGT(s.penetration); var spdZGT = specNumZGT(s.speed); var viewZGT = specNumZGT(s.viewRange); var priceZGT = specNumZGT(s.price); var priceTypeZGT = specNumZGT(s.priceType); var reloadZGT = specNumZGT(s.reload); var dpmGivenZGT = specNumZGT(s.dpm); var tierZGT = specNumZGT(s.tier);
      // ПDHW1-230: готовый dpm и gunType из tank-specs (1=барабан,
      // 2=дозарядка) не теряются: у барабанных reload=null, но dpm есть.
      // LO05-230: gunType канонический ('1' — барабан, как 1).
      var gtTE = canonId(s.gunType); /* ПDH0144D16-TE07 барабан и дозарядка не одновременно */
      var drum = gtTE === 1 || (boolLike(s.drum) && gtTE !== 2 && !boolLike(s.autoreloader));
      var autoreloader = gtTE === 2 || (boolLike(s.autoreloader) && gtTE !== 1 && !boolLike(s.drum));
      var gunConflict = boolLike(s.drum) && boolLike(s.autoreloader) && gtTE !== 1 && gtTE !== 2;
      var computedDpm =
        intIn(dmgZGT, 1, 2000) && reloadZGT != null && numIn(reloadZGT, 1, 60) != null && !drum && !autoreloader && !gunConflict /* ПDH0144D16-TE05/TE07 */
          ? round((dmgZGT / reloadZGT) * 60, 1)
          : null;
      var givenDpm = numIn(dpmGivenZGT, 10, 10000) != null ? round(dpmGivenZGT, 1) : null; /* DH1814D16-ZGH05 */
      // LO04-230: готовый dpm, противоречащий damage/reload обычного
      // орудия, не выигрывает best — пересчитываем из ТТХ.
      var dpmRaw =
        computedDpm != null &&
        givenDpm != null &&
        Math.abs(givenDpm - computedDpm) > Math.max(1, computedDpm * 0.01)
          ? computedDpm
          : givenDpm != null
            ? givenDpm
            : computedDpm;
      var dpm = dpmRaw != null && dpmRaw >= 10 && dpmRaw <= 10000 ? dpmRaw : null; /* DH1814D16-ZGH05 */
      // H1-230: см. историю (size-limit dedup).
      var row = {
        tankId: canonId(s.tankId), // KK03-230: сырой id не наружу
        name: cleanReplayName(s.name || (canonId(s.tankId) != null ? TANK_HASH + canonId(s.tankId) : 'Неизвестный танк')), // ПDH0144D16-TE06
        tier: tierOrNull(tierZGT),
        // LO05-230: HP — точное целое; 100.5 не округляется в факт.
        hp: intIn(hpZGT, 10, 1e4) ? hpZGT : null, /* DH1814D16-ZGH05 */
      };
      /* ПDH0144D16-TE05 капы/минимумы/целые как tankSpec; TE02 скорость 2 знака */
      row.damage = intIn(dmgZGT, 1, 2000) ? dmgZGT : null;
      row.penetration = intIn(penZGT, 1, 500) ? penZGT : null;
      row.speed = numIn(spdZGT, 5, 120) != null ? round(spdZGT, 2) : null;
      row.viewRange = intIn(viewZGT, 50, 600) ? viewZGT : null;
      // П29PL29-PL03: цена без валюты не факт (0=кредиты, 1=золото);
      // цена — целое >0, 0/дробная — «цены нет».
      row.priceType = priceTypeZGT === 0 || priceTypeZGT === 1 ? priceTypeZGT : null; /* DH1846D16-ZGT03 код цены строкой — тот же код */
      row.price = row.priceType != null && intIn(priceZGT, 1, 1e9) ? priceZGT : null;
      if (row.price == null) row.priceType = null;
      row.reload = !drum && !autoreloader && !gunConflict && !(s.gunType != null && ![0, 1, 2].includes(typeof s.gunType === 'string' && /^\d+$/.test(s.gunType.trim()) ? Number(s.gunType.trim()) : s.gunType)) && numIn(reloadZGT, 1, 60) != null ? round(reloadZGT, 2) : null; /* DH2349D16-ZKP09 перезарядка только обычного орудия, как сравнение/лаборатория WM14 */
      row.dpm = dpm;
      return Object.assign(row, {
        // ПРЕНД, C7: см. историю (size-limit dedup).
        dpmNote:
          dpm == null
            ? drum
              ? 'Барабан — ДПМ не считается'
              : autoreloader
                ? 'Автоперезарядка — ДПМ не считается'
                : 'Нет данных об орудии'
            : '',
        drum,
        autoreloader,
        gunConflict, // ПDH0144D16-TE07
        creditCoefficient: null,
        source: isStr(s.source) && s.source ? cleanReplayName(s.source) : null,
      });
    });
    // biome-ignore format: компактно (лимит строк ядра)
    var rows = (() => { var groups = new Map(); var order = []; rowsAll.forEach((row, idx) => { var key = row.tankId != null ? 'id:' + row.tankId : 'raw:' + str(normTankId(list[idx].tankId)); if (!groups.has(key)) { groups.set(key, row); order.push(key); return; } var prev = groups.get(key); if (!prev) return; var fields = 'name tier hp damage penetration speed viewRange priceType price reload dpm drum autoreloader gunConflict source'.split(' '); var known = (r, f) => (f === 'name' ? (r.name && r.name !== TANK_HASH + r.tankId && r.name !== 'Неизвестный танк' ? r.name : null) : r[f]); if (fields.some((f) => known(prev, f) != null && known(row, f) != null && known(prev, f) !== known(row, f))) { groups.set(key, null); return; } var merged = { ...prev }; fields.forEach((f) => { if (known(merged, f) == null && known(row, f) != null) merged[f] = row[f]; }); if (merged.price == null) merged.priceType = null; merged.dpmNote = merged.dpm == null ? (merged.drum ? 'Барабан — ДПМ не считается' : merged.autoreloader ? 'Автоперезарядка — ДПМ не считается' : 'Нет данных об орудии') : ''; groups.set(key, merged); }); return order.map((k) => groups.get(k)).filter(Boolean); })(); // ПDH0409D16-UU08 конфликтный дубль исключён целиком, неполный дополняет
    function best(field, higher, filterFn) {
      // ПDH0144D16-TE04: best только при >=2 участниках и всех известных, как compareSpecs.
      var eligible = rows.filter((r) => !filterFn || filterFn(r));
      if (eligible.length < 2 || eligible.some((r) => !isNum(r[field]))) return null;
      var out = null;
      eligible.forEach((r) => { var v = r[field]; if (out == null || (higher ? v > out : v < out)) out = v; });
      return out;
    }
    var bestOut = Object.fromEntries(
      'hp dpm damage penetration speed viewRange'.split(' ').map((f) => [f, best(f, true)]),
    );
    bestOut.reload = best('reload', false, (r) => !r.drum && !r.autoreloader && !r.gunConflict); // ПDH0144D16-TE07
    if (truncatedVS) Object.keys(bestOut).forEach((k) => { bestOut[k] = null; }); /* ПDH0526D16-VS04 best по части входа не объявляется */
    return { rows, best: bestOut, creditNote: NO_DATA.creditCoefficient, truncated: truncatedVS, inputCapped: truncatedVS, inputTotal: inputTotalVS, truncatedCount: truncatedVS ? inputTotalVS - 5e3 : 0, note: truncatedVS ? 'Показаны первые ' + (5000).toLocaleString('ru-RU') + ' из ' + inputTotalVS.toLocaleString('ru-RU') + ' ' + pluralRu(inputTotalVS, 'строки', 'строк', 'строк') + ' ТТХ; лучший по неполному списку не объявляется.' : '' /* ПDH0544D16-VY04 склонение и группировка тысяч */ }; /* ПDH0526D16-VS04 итог усечения назван числом */
  }

  // ---------- П.7: Зал славы и рекорды по танкам ----------
  // КАЧЕСТВО: порог 50 боёв для винрейта и урона — топ по 5 боям это шум,
  // а не слава. Мастера — только mastery===4 (степень 4), как в игре.
  function computeHallOfFame(topTanks, masteryByTank, owner) {
    // COREB02-230: дубль — строка с max боёв, знак — max по дублям.
    // DH1734-LV02: та же строгая форма, что трекер/значок — целое,
    // десятичная строка или store-объект {m,at} (остаток IY02).
    var markOf = (v) => {
      var raw = v && typeof v === 'object' && !Array.isArray(v) ? v.m : v;
      var m =
        typeof raw === 'number'
          ? raw
          : typeof raw === 'bigint'
            ? raw >= 0n && raw <= 4n ? Number(raw) : null /* DH2349D16-ZKP05 формы знака как трекер/фильтр */
            : typeof raw === 'string' && /^\+?\d+(?:[.,]0+)?$/.test(raw.trim())
              ? Number(raw.trim().replace(',', '.'))
              : null;
      return intIn(m, 0, 4) ? m : null;
    };
    // П30VI01: зал славы знает владельца тем же стражем, что трекер
    // знаков (NJ06/KN01): явная чужая/битая метка строки или знака вне
    // витрины текущего, legacy без меток — свои, битый владелец закрыт.
    var ownObjVI = owner == null ? null : typeof owner === 'object' ? owner : { accountId: owner };
    var ownRawIdsVI = ownObjVI ? [ownObjVI.accountId, ownObjVI.account_id, ownObjVI.ownerAccountId, ownObjVI.owner_account_id].filter((v) => v != null && v !== '') : []; var ownRawIdVI = ownRawIdsVI[0] ?? null;
    var ownIdVI = canonId(ownRawIdVI);
    var canonRegVI = (v) => { var r = typeof v === 'string' ? v.trim().toLowerCase() : ''; return r === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'] /* DH0026D17-ZKY05 ru — свой владелец */.includes(r) ? r : null; };
    var ownRawRegsVI = ownObjVI ? [ownObjVI.region, ownObjVI.ownerRegion, ownObjVI.owner_region].filter((v) => v != null && String(v).trim() !== '') : []; var ownRegVI = ownRawRegsVI.length ? canonRegVI(ownRawRegsVI[0]) : null;
    var ownBadVI = !!ownObjVI && (ownRawIdsVI.some((v) => canonId(v) !== ownIdVI) || ownRawRegsVI.some((v) => !canonRegVI(v) || canonRegVI(v) !== ownRegVI));
    var foreignVI = (o) => { if (!ownObjVI) return false; if (ownBadVI) return true; var rids = o ? [o.accountId, o.account_id, o.ownerAccountId, o.owner_account_id].filter((v) => v != null && v !== '') : []; if (rids.some((rid) => ownIdVI == null || canonId(rid) !== ownIdVI)) return true; var regs = o ? [o.region, o.ownerRegion, o.owner_region].filter((v) => v != null && String(v).trim() !== '') : []; return regs.some((reg) => !canonRegVI(reg) || (ownRegVI && canonRegVI(reg) !== ownRegVI)); };
    var ownMarkOf = (v) => (v && typeof v === 'object' && !Array.isArray(v) && foreignVI(v) ? null : markOf(v)); // чужой вложенный знак строки топа залу не принадлежит
    var byTankKey = new Map();
    var hallPendingMarkZM = new Map(); /* DH0846D16-ZM01 знак дубля без боёв ждёт выживающую строку */
    var hallConflict = new Set(); // П28KB28-KM01: конфликтный дубль исключён целиком
    var cntStrXG = (v) => (typeof v === 'string' && /^\+?\d+(?:\.(?:0|00|0{4,}))?$/.test(v.trim()) ? Number(v.trim()) : v); // числовая строка счётчика — тот же канон, что трекер знаков
    arrOrEmpty(topTanks).forEach((t0raw) => {
      var t0 = t0raw && typeof t0raw === 'object' ? { ...t0raw, battles: cntStrXG(t0raw.battles), wins: cntStrXG(t0raw.wins), damageTotal: cntStrXG(t0raw.damageTotal), avgDamage: cntStrXG(t0raw.avgDamage) } : t0raw;
      if (!t0 || foreignVI(t0)) return;
      // DH1114-FK02: tank_id (форма WG API) — тот же id, что tankId.
      var tankIdsVI = [t0.tankId, t0.tank_id, t0.id].map(canonId).filter((v) => v != null); if (new Set(tankIdsVI).size > 1) return; var t = { ...t0, tankId: tankIdsVI[0] ?? null };
      if (!intIn(t.battles, 1, 1e6)) {
        /* DH0846D16-ZM01: дубль с 0/неизвестными боями строку в витрину
           не создаёт (знак при 0 боёв — противоречие), но его валидный
           знак подмешивается максимумом в выживающую строку того же
           танка, как в трекере знаков; чужой дубль отсечён выше. */
        var pendingMarkZM = ownMarkOf(t.mastery);
        var pendingIdZM = canonId(t.tankId);
        if (pendingMarkZM != null && pendingIdZM != null) {
          var pendingKeyZM = str(normTankId(t.tankId));
          if (pendingMarkZM > (hallPendingMarkZM.get(pendingKeyZM) ?? -1))
            hallPendingMarkZM.set(pendingKeyZM, pendingMarkZM);
        }
        return;
      }
      // biome-ignore format: компактный ключ (лимит 560 строк ядра)
      var key = t.tankId != null ? str(normTankId(t.tankId)) : 'fp:' + jStr([t.name, t.battles, t.winrate, t.avgDamage, t.mastery]);
      if (hallConflict.has(key)) return;
      var prev = byTankKey.get(key);
      // П28KB28-KM01: равные бои, известные счётчики спорят — карантин целиком
      // (как WN8/сессия/отметки), порядок не решает; неполный дубль дополняет.
      if (prev && t.battles === prev.battles) {
        var known = (x) => [intIn(x.wins, 0, x.battles) ? x.wins : null, intIn(x.damageTotal, 0, Math.max(2e4 * x.battles, 5e4)) ? x.damageTotal : null, numIn(x.avgDamage, 0, Math.max(2e4, 5e4 / x.battles))]; // ПDH0206D16-TO01 пол капа урона 50000
        var ka = known(prev); var kb = known(t);
        var clash = ka.some((v, i) => v != null && kb[i] != null && v !== kb[i]) || (ka[1] != null && kb[2] != null && mRound(ka[1] / t.battles) !== mRound(kb[2])) || (kb[1] != null && ka[2] != null && mRound(kb[1] / t.battles) !== mRound(ka[2]));
        // ПDH0206D16-TO02: спор известных полей идентичности (имя,
        // уровень, нация, класс) при равных боях — карантин целиком,
        // как счётчики: витрина не зависит от порядка строк.
        var idKnown = (x) => [isStr(x.name) && x.name.trim() ? x.name.trim().toLowerCase() : null, tierOrNull(x.tier), isStr(x.nation) && x.nation.trim() ? x.nation.trim().toLowerCase() : null, isStr(x.type) && x.type.trim() ? x.type.trim().toLowerCase() : null];
        var ia = idKnown(prev); var ib = idKnown(t);
        if (ia.some((v, i) => v != null && ib[i] != null && v !== ib[i])) clash = true;
        if (clash) { byTankKey.delete(key); hallConflict.add(key); return; }
        var fill = (f) => (t[f] != null ? t[f] : prev[f]);
        var marksEq = [ownMarkOf(prev.mastery), ownMarkOf(t.mastery)].filter((m) => m != null);
        byTankKey.set(key, { ...prev, ...t, name: fill('name'), tier: fill('tier'), nation: fill('nation'), type: fill('type'), image: fill('image'), imageLarge: fill('imageLarge'), wins: ka[0] ?? kb[0] ?? null, damageTotal: ka[1] ?? kb[1] ?? null, avgDamage: ka[2] ?? kb[2] ?? null, mastery: marksEq.length ? Math.max(...marksEq) : fill('mastery') });
        return;
      }
      if (!prev || t.battles > prev.battles) {
        var marks = [ownMarkOf(prev?.mastery), ownMarkOf(t.mastery)].filter((m) => m != null);
        byTankKey.set(key, { ...t, mastery: marks.length ? Math.max(...marks) : t.mastery });
      } else if (ownMarkOf(t.mastery) != null && ownMarkOf(t.mastery) > (ownMarkOf(prev.mastery) ?? -1))
        byTankKey.set(key, { ...prev, mastery: ownMarkOf(t.mastery) });
    });
    /* DH0846D16-ZM01: отложенный знак дубля без боёв — максимум в
       выживающую строку; карантинный конфликт знак не воскрешает. */
    hallPendingMarkZM.forEach((pendingMarkZM, pendingKeyZM) => {
      var survivorZM = byTankKey.get(pendingKeyZM);
      if (survivorZM && !hallConflict.has(pendingKeyZM) && pendingMarkZM > (ownMarkOf(survivorZM.mastery) ?? -1))
        byTankKey.set(pendingKeyZM, { ...survivorZM, mastery: pendingMarkZM });
    });
    var tanks = [...byTankKey.values()];
    // Последний детерминированный тай-брейк по известным счётчикам:
        // полная ничья без id не зависит от порядка входа.
        var hallTie = (a, b) => {
          var ka = [intIn(a.wins, 0, a.battles) ? a.wins : -1, numIn(a.avgDamage, 0, 2e4) ?? -1, intIn(a.damageTotal, 0, Math.max(2e4 * a.battles, 5e4)) ? a.damageTotal : -1];
          var kb = [intIn(b.wins, 0, b.battles) ? b.wins : -1, numIn(b.avgDamage, 0, 2e4) ?? -1, intIn(b.damageTotal, 0, Math.max(2e4 * b.battles, 5e4)) ? b.damageTotal : -1];
          for (var i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return kb[i] - ka[i];
          var sa = jStr([a.name || '', a.tier ?? null, a.nation || '', a.type || '']);
          var sb = jStr([b.name || '', b.tier ?? null, b.nation || '', b.type || '']);
          return sa < sb ? -1 : sa > sb ? 1 : 0;
        };
    function topBy(field, minBattles, n) {
      // LO01-230: рейтинг — по пересчитанным из счётчиков значениям.
      // П28KB28-KM02: сортировка по точной дроби, округление — только показ.
      var exact = (t) => (field === 'winrate' ? (t.wins != null ? t.wins / t.battles : null) : t.damageTotal != null ? t.damageTotal / t.battles : t.avgDamage);
      var eligible = tanks.filter((t) => t.battles >= minBattles).map(sanitizeTank).filter((t) => t[field] != null && exact(t) != null)
        .sort((a, b) => exact(b) - exact(a) || b.battles - a.battles || (a.tankId ?? 1e18) - (b.tankId ?? 1e18) || String(a.name).localeCompare(String(b.name), 'ru', { numeric: true }) || hallTie(a, b));
      return { rows: eligible.slice(0, n || 5), total: eligible.length };
    }
    // JC3-230: знак классности ищется по каноническому ID ('049' == 49).
    var masteryById = new Map();
    oKeys(masteryByTank || {}).forEach((k) => {
      var cid = canonId(k);
      var mvVI = masteryByTank[k];
      if (mvVI && typeof mvVI === 'object' && !Array.isArray(mvVI) && foreignVI(mvVI)) return; // П30VI01 чужой знак карты залу не принадлежит
      var m = markOf(mvVI);
      // COREB02-230: '02':0 и 2:4 — один танк, знак не понижается порядком ключей.
      if (cid != null && m != null && m > (masteryById.get(cid) ?? -1)) masteryById.set(cid, m);
    });
    var masteryOf = (t) => {
      var marks = [ownMarkOf(t.mastery), masteryById.get(canonId(t.tankId))].filter((m) => m != null);
      return marks.length ? Math.max(...marks) : null;
    };
    var masters =
      // biome-ignore format: компактно (ratchet)
      tanks
        .filter((t) => masteryOf(t) === 4)
        .sort(
          (a, b) =>
            b.battles - a.battles ||
            (canonId(a.tankId) ?? 1e18) - (canonId(b.tankId) ?? 1e18) ||
            String(a.name || '').localeCompare(String(b.name || ''), 'ru', { numeric: true }) ||
            hallTie(a, b),
        );
    // HN01-230: наружу — санитизированные копии по allowlist, не сырой вход.
    var sanitizeTank = (t) => {
      var wins = intIn(t.wins, 0, t.battles) ? t.wins : null;
      var img = (v) =>
        // KK04-230: только https или относительный путь; схема/backtick/кавычки — null.
        isStr(v) &&
        v.length <= 512 &&
        (/^https:\/\/[^\s<>"'`\\]+$/i.test(v) || (/^[\w][\w./-]*$/.test(v) && !v.includes('..')))
          ? v
          : null;
      // H1-230: см. историю (size-limit dedup).
      var cleanStr = (v) => (isStr(v) ? cleanReplayName(v) : null);
      var damageTotal = intIn(t.damageTotal, 0, Math.max(2e4 * t.battles, 5e4)) ? t.damageTotal : null; // ПDH0206D16-TO01
      return {
        tankId: canonId(t.tankId),
        // DH1734-LV07: без имени и id — честное «Неизвестный танк», не «Танк #undefined».
        name: cleanReplayName(t.name || (canonId(t.tankId) != null ? TANK_HASH + canonId(t.tankId) : 'Неизвестный танк')),
        tier: tierOrNull(t.tier),
        nation: cleanStr(t.nation),
        type: cleanStr(t.type),
        image: img(t.image),
        imageLarge: img(t.imageLarge),
        battles: t.battles,
        wins,
        // DH2219-PV06: винрейт только из счётчиков; готовый средний урон — целый.
        winrate: wins != null ? pct2(wins, t.battles) : null,
        avgDamage: damageTotal != null ? mRound(damageTotal / t.battles) : numIn(t.avgDamage, 0, Math.max(2e4, 5e4 / t.battles)) != null ? mRound(t.avgDamage) : null, // ПDH0206D16-TO01
        damageTotal,
        mastery: masteryOf(t),
        masteryState: cleanStr(t.masteryState),
      };
    };
    var byWinratePack = topBy('winrate', 50);
    var byDamagePack = topBy('avgDamage', 50);
    var byWinrate = byWinratePack.rows;
    var byDamage = byDamagePack.rows;
    // biome-ignore format: компактно (лимит 560 строк ядра)
    var byBattles = tanks.slice().sort((a, b) => b.battles - a.battles || (canonId(a.tankId) ?? 1e18) - (canonId(b.tankId) ?? 1e18) || String(a.name || '').localeCompare(String(b.name || ''), 'ru', { numeric: true }) || hallTie(a, b))
      .slice(0, 5)
      .map(sanitizeTank);
    return {
      available: [byWinrate, byDamage, byBattles, masters].some((a) => a.length > 0),
      byWinrate,
      byDamage,
      byBattles,
      // Честные итоги срезов: «показано 5 из N» считается потребителем.
      byWinrateTotal: byWinratePack.total,
      byDamageTotal: byDamagePack.total,
      byBattlesTotal: tanks.length,
      // ПРЕНД-C7: masters с лимитом показа + честный общий счётчик.
      masters: masters.slice(0, 10).map((t) => {
        var row = sanitizeTank(t);
        row.mastery = 4; // JC3-230: показанный знак = тот, по которому отобран
        return row;
      }),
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
    arrOrEmpty(history).forEach((e) => {
      var cntVI = (v) => (typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v); // П30VI03 строковые счётчики рекорда — тот же канон
      if (!e || cntVI(e.battles) !== 1 || !e.tank) return;
      // DH2219-PV05: будущий (допуск 5 мин) или битый по дате бой рекорд не ставит.
      if (e.at != null && e.at !== '') { var bt = dateMs(e.at); if (!fin(bt) || bt < MIN_BATTLE_MS || bt > nowMs() + 300000) return; }
      var name = cleanReplayName(e.tank); // HN07-230
      var recId = canonId(e.tankId) ?? canonId(e.tank_id); /* DH1119D16-ZBQ04 тёзки по tank_id раздельны; id боя танком не считается */ var recKey = recId != null ? 'id:' + recId : 'name:' + name; // DH2219-PV04 тёзки раздельны
      var r = byName.get(recKey);
      if (!r) {
        r = { tank: name, tankId: recId, maxDamage: null, maxFrags: null, maxXp: null, battles: 0 };
        byName.set(recKey, r);
      }
      r.battles++;
      [
        // LO13-230: рекорд — целое число боя; 100.5 урона не факт.
        ['maxDamage', dmgVal(e.damage), dmgVal(e.damage) != null], // П27GR-XO07 + П30VI03 строковый урон — значение, не потеря
        ['maxFrags', cntVI(e.frags), intIn(cntVI(e.frags), 0, 14)],
        ['maxXp', cntVI(e.xp), intIn(cntVI(e.xp), 0, 1e5)],
      ].forEach(([field, value, ok]) => {
        if (ok && (r[field] == null || value > r[field])) r[field] = value;
      });
    });
    var bestDay = new Map();
    var maxDay = ymdLocal(new Date(nowMs())); /* DH0859D16-ZP03 sweep: локальный сегодня, не UTC-завтра */
    // ПCU-230: см. историю (size-limit dedup).
    oKeys(journalDays || {}).forEach((date) => {
      if (!isValidDay(date) || date > maxDay) return;
      arrOrEmpty(journalDays[date]).forEach((row) => {
        if (!row?.name) return;
        if (!intIn(row.battles, 1, 1e5)) return;
        if (numIn(row.avgDamage, 0, Math.max(2e4, 5e4 / row.battles)) == null) return; // ПDH0409D16-UU09 пол капа урона 50000, как TO01
        var cleanName = cleanReplayName(row.name);
        var dayId = canonId(row.tankId) ?? canonId(row.tank_id) ?? canonId(row.id); /* DH1119D16-ZBQ04 лучший день той же первой валидной формой */ var dayKey = dayId != null ? 'id:' + dayId : 'name:' + cleanName;
        var cur = bestDay.get(dayKey);
        // П25BN-NR04: ничья лучшего дня — ранняя дата, затем больше боёв дня.
        if (!cur || row.avgDamage > cur.avgDamage || (row.avgDamage === cur.avgDamage && (date < cur.date || (date === cur.date && row.battles > cur.battles)))) // ПDH0409D16-UU01
          bestDay.set(dayKey, { date, battles: row.battles, avgDamage: row.avgDamage });
      });
    });
    var rows = arrFrom(byName.values())
      .map((r) => {
        r.bestDay = bestDay.get(r.tankId != null ? 'id:' + r.tankId : 'name:' + r.tank) || null;
        return r;
      })
      // П25BN-NR04: неизвестный урон в конце, равенство — по имени, тёзки — по tankId.
      .sort((a, b) => (a.maxDamage == null ? 1 : 0) - (b.maxDamage == null ? 1 : 0) || (b.maxDamage || 0) - (a.maxDamage || 0) || String(a.tank).localeCompare(String(b.tank), 'ru', { numeric: true }) || (a.tankId ?? 1e18) - (b.tankId ?? 1e18)); // ПDH0409D16-UU01
    return {
      available: rows.length > 0,
      rows,
      note: 'Рекорды — только одиночные бои с известным танком (API не отдаёт танк боя; танк известен для боёв, записанных вручную). Бой без танка никуда не приписывается.',
    };
  }

  // AS-230: потанковые строки полнее журнала — итоги дня берутся из
  // них, день не противоречит собственным строкам танков.
  // Фаза 20 (338): только конечные числа — строка не склеивается
  // в сумму ('105'), null-строка/Symbol/не-массив не роняют день.
  var sumBy = (rows, k) =>
    isArr(rows)
      ? rows.reduce((sum, r) => sum + (r && isNum(r[k]) ? r[k] : 0), 0)
      : 0;
  var adoptTankTotals = (day, rows) => {
    // LO02-230: невозможные строки (wins>battles, урон выше
    // физического капа, дробные/отрицательные счётчики) день не
    // мутируют — итоги остаются журнальными.
    if (!day || !isArr(rows) || !rows.length) return;
    var rowsOk = rows.every(
      (r) =>
        r &&
        intIn(r.battles, 0, 1e6) &&
        (!r.winsKnown || intIn(r.wins, 0, r.battles)) &&
        (!r.damageKnown || intIn(r.damage, 0, Math.max(2e4 * r.battles, r.battles > 0 ? 5e4 : 0))), // ПDH0409D16-UU09
    );
    if (!rowsOk) {
      // День остаётся журнальным; отсутствующие счётчики — честный
      // placeholder 0 с winsKnown=false, не undefined в UI.
      if (!intIn(day.wins, 0, day.battles)) {
        day.wins = 0;
        day.winsKnown = false;
      }
      if (!intIn(day.damage, 0, Math.max(2e4 * day.battles, day.battles > 0 ? 5e4 : 0))) day.damage = 0; // ПDH0409D16-UU09
      return;
    }
    var battles = sumBy(rows, 'battles');
    if (!battles || battles < day.battles) return;
    var hadHistory = day.battles > 0;
    day.battles = battles;
    // AV36: строки без wins/damage не затирают известные суммы дня
    // нулями-неизвестными. Полностью известные строки — источник
    // итогов; частично известные — день сохраняет журнал.
    if (rows.every((r) => r.winsKnown)) {
      day.wins = sumBy(rows, 'wins');
      day.winsKnown = true;
    } else if (!hadHistory) day.winsKnown = false;
    if (rows.every((r) => r.damageKnown)) {
      day.damage = sumBy(rows, 'damage');
      day.damageBattles = battles;
    }
  };
  // ER17: дубль строки танка за день не удваивает день: по tankId
  // остаётся строка с большим числом боёв.
  var dedupeTankRows = (rows) => {
    var byId = new Map();
    var rowConflict = new Set(); // П28KB28-KM06: конфликтный дубль — целиком вон
    var noId = [];
    var noIdSeen = new Set();
    // LO03-230: идентичные строки без tankId — один танк, не два.
    arrOrEmpty(rows).forEach((r) => {
      if (!r || typeof r !== 'object') return;
      if (r.tankId == null) {
        var fp = jStr([r.name, r.battles, r.wins, r.winsKnown, r.damage, r.damageKnown]);
        if (!seenOnce(noIdSeen, fp)) noId.push(r);
        return;
      }
      var k = str(normTankId(r.tankId));
      if (rowConflict.has(k)) return;
      var prev = byId.get(k);
      // П28KB28-KM06: равные бои, известные победы/урон спорят — карантин
      // целиком при любой полноте; неполные строки дополняют друг друга.
      if (prev && r.battles === prev.battles) {
        var kw = (x) => (x.winsKnown && intIn(x.wins, 0, x.battles) ? x.wins : null);
        var kd = (x) => (x.damageKnown && isNum(x.damage) && x.damage >= 0 ? x.damage : null);
        var ka = (x) => numIn(x.avgDamage, 0, Math.max(2e4, x.battles > 0 ? 5e4 / x.battles : 2e4)); var pw = kw(prev); var rw = kw(r); var pd = kd(prev); var rd = kd(r); var pa = ka(prev); var ra = ka(r);
        var idKnown = (x) => [isStr(x.name) && x.name.trim() ? x.name.trim().toLowerCase() : null, tierOrNull(x.tier), isStr(x.nation) && x.nation.trim() ? x.nation.trim().toLowerCase() : null, isStr(x.type) && x.type.trim() ? x.type.trim().toLowerCase() : null]; var ia = idKnown(prev); var ib = idKnown(r);
        var clashUU = (pw != null && rw != null && pw !== rw) || (pd != null && rd != null && pd !== rd) || (pa != null && ra != null && mRound(pa) !== mRound(ra)) || (pd != null && ra != null && mRound(pd / r.battles) !== mRound(ra)) || (rd != null && pa != null && mRound(rd / r.battles) !== mRound(pa)) || ia.some((v, i) => v != null && ib[i] != null && v !== ib[i]); // ПDH0409D16-UU02 имя/идентичность/средний урон — карантин, как TO02
        if (clashUU) { byId.delete(k); rowConflict.add(k); return; }
        var wins = pw ?? rw; var damage = pd ?? rd; var namesUU = [prev.name, r.name].filter((x) => isStr(x) && x.trim()).sort((a, b) => a.localeCompare(b, 'ru', { numeric: true })); var avgUU = damage != null ? damage / r.battles : pa != null && ra != null ? Math.min(pa, ra) : pa ?? ra ?? null; var mergedUU = { ...prev }; oKeys(r).forEach((f) => { if (mergedUU[f] == null || mergedUU[f] === '') mergedUU[f] = r[f]; });
        byId.set(k, { ...mergedUU, name: namesUU[0] || '', tier: ia[1] ?? ib[1] ?? mergedUU.tier, nation: prev.nation || r.nation, type: prev.type || r.type, wins: wins ?? 0, winsKnown: wins != null, winrate: wins != null ? pct2(wins, r.battles) : null, damage: damage ?? 0, damageKnown: damage != null, avgDamage: avgUU });
        return;
      }
      if (!prev || r.battles > prev.battles) byId.set(k, r);
    });
    return arrFrom(byId.values()).concat(noId);
  };
  return { TILT, computePlatoonSplit, computeStreaks, compareTankSpecs, computeHallOfFame, computeTankRecords, sumBy, adoptTankTotals, dedupeTankRows, };
});
