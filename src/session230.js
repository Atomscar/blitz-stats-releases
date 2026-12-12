// session230.js — 2.3.0 пакеты П2/П3: п.7 сводка сессии из реплеев одним
// объектом, п.8 сверка API↔реплей, п.42 экономика сессии и честность
// цифр, п.110 карантин аномальных боёв с причиной.
// Чистые функции, UMD (main require + renderer global). Нет данных —
// null и coverage, а не 0: отсутствие поля не равно нулю.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Session230 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  function num(v) {
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  }
  function count(v) {
    const n = num(v);
    return n != null && Number.isInteger(n) && n >= 0 ? n : null;
  }
  function round(v, d) {
    if (v == null || !Number.isFinite(v)) return null;
    const k = 10 ** (d || 0);
    const r = Math.round(v * k) / k;
    return Number.isFinite(r) ? r : null;
  }
  function rowsOf(rows) {
    return (Array.isArray(rows) ? rows : []).filter((r) => r && typeof r === 'object');
  }
  function safeGet(o, k) {
    try {
      return o == null ? undefined : o[k];
    } catch {
      return undefined;
    }
  }
  function normId(v) {
    if (v == null || v === '') return null;
    const t = String(v).trim();
    if (!t) return null;
    const m = /^([+-]?\d+)(?:\.0+)?$/.exec(t);
    if (m) {
      try {
        return BigInt(m[1]).toString();
      } catch {
        return t;
      }
    }
    return t;
  }

  // ---------- п.110: карантин аномальных боёв ----------
  // Только доказуемо невозможное, без эвристик «подозрительно много»:
  // карантин не должен прятать рекордный, но реальный бой.
  const REASONS = {
    negative: 'отрицательное значение счётчика',
    hitsGtShots: 'попаданий больше, чем выстрелов',
    pensGtHits: 'пробитий больше, чем попаданий',
    accuracyGt100: 'точность выше 100%',
    accuracyNegative: 'точность ниже 0%',
    survivedHp0: 'выжил, но прочность 0',
    deadHpPos: 'погиб, но прочность больше 0',
    futureTs: 'дата боя больше чем на сутки в будущем',
    pastTs: 'дата боя до выхода Blitz (или ts в секундах вместо мс)',
    dupConflict: 'дубль arenaId с другим результатом',
    fragsGt14: 'фрагов больше 14 (больше двух команд 7×7)',
    fractional: 'дробный счётчик боя',
    dupConflictFields: 'дубль arenaId с другими цифрами боя',
  };
  const NON_NEG = [
    'damage',
    'frags',
    'xp',
    'baseXp',
    'freeXp',
    'shots',
    'hits',
    'penetrations',
    'blocked',
    'assisted',
    'hitpointsLeft',
  ];

  function battleAnomalies(row, nowMs) {
    const r = row && typeof row === 'object' ? row : {};
    const out = [];
    for (const k of NON_NEG.concat([
      'credits',
      'creditsSpent',
      'consumablesCost',
      'repairCost',
      'ammoCost',
    ])) {
      const v = num(safeGet(r, k));
      if (v != null && v < 0 && k !== 'credits') out.push({ code: 'negative', field: k, value: v });
      if (v != null && !Number.isInteger(v)) out.push({ code: 'fractional', field: k, value: v });
    }
    const shots = count(safeGet(r, 'shots'));
    const hits = count(safeGet(r, 'hits'));
    const pens = count(safeGet(r, 'penetrations'));
    if (shots != null && hits != null && hits > shots) out.push({ code: 'hitsGtShots' });
    if (hits != null && pens != null && pens > hits) out.push({ code: 'pensGtHits' });
    const acc = num(safeGet(r, 'accuracy'));
    if (acc != null && acc > 100) out.push({ code: 'accuracyGt100', value: acc });
    if (acc != null && acc < 0) out.push({ code: 'accuracyNegative', value: acc });
    const hp = num(safeGet(r, 'hitpointsLeft'));
    const survived = safeGet(r, 'survived');
    if (survived === true && hp === 0) out.push({ code: 'survivedHp0' });
    if (survived === false && hp != null && hp > 0) out.push({ code: 'deadHpPos' });
    const frags = count(safeGet(r, 'frags'));
    if (frags != null && frags > 14) out.push({ code: 'fragsGt14', value: frags });
    const ts = num(safeGet(r, 'ts'));
    const now = num(nowMs) == null ? Date.now() : num(nowMs);
    if (ts != null && ts > now + 86400000) out.push({ code: 'futureTs', value: ts });
    // ПЧАС7-230: нижняя граница — ts в секундах (→1970) и бои «2010»
    // до Blitz невозможны, как в replay-parser saneTs (2014).
    if (ts != null && ts < Date.UTC(2014, 0, 1)) out.push({ code: 'pastTs', value: ts });
    return out.map((a) => Object.assign({ reason: REASONS[a.code] || a.code }, a));
  }

  // Разделяет ленту на чистую и карантин; дубли arenaId с одинаковым
  // результатом — обычный дедуп (не карантин), с разным — карантин дубля.
  function quarantineBattles(rows, opts) {
    const nowMs = opts && safeGet(opts, 'nowMs');
    const clean = [];
    const quarantined = [];
    const seen = new Map();
    let duplicates = 0;
    rowsOf(rows).forEach((r, index) => {
      const id = normId(safeGet(r, 'arenaId')) || normId(safeGet(r, 'id'));
      // Anomalous rows never claim the arenaId: a clean re-import of the
      // same battle after a broken first copy must survive, not be
      // quarantined as a conflict with the broken copy.
      const reasons = battleAnomalies(r, nowMs);
      if (reasons.length) {
        quarantined.push({ index, arenaId: id, row: r, reasons });
        return;
      }
      if (id && seen.has(id)) {
        const first = seen.get(id);
        const cmpFields = [
          'result',
          'damage',
          'frags',
          'xp',
          'credits',
          'shots',
          'hits',
          'penetrations',
          'blocked',
          'assisted',
          'tankId',
          'survived',
        ];
        const conflict = cmpFields.some((k) => {
          const a = safeGet(first, k);
          const b = safeGet(r, k);
          if (a == null || b == null) return false;
          return k === 'tankId' ? normId(a) !== normId(b) : a !== b;
        });
        if (conflict) {
          const resultConflict =
            safeGet(first, 'result') !== safeGet(r, 'result') &&
            safeGet(first, 'result') != null &&
            safeGet(r, 'result') != null;
          quarantined.push({
            index,
            arenaId: id,
            row: r,
            reasons: [
              {
                code: resultConflict ? 'dupConflict' : 'dupConflictFields',
                reason: resultConflict ? REASONS.dupConflict : REASONS.dupConflictFields,
              },
            ],
          });
        } else duplicates++;
        return;
      }
      if (id) seen.set(id, r);
      clean.push(r);
    });
    return { clean, quarantined, duplicates };
  }

  // ---------- п.7 + п.42: сводка сессии одним объектом ----------
  const SUM_FIELDS = [
    'damage',
    'frags',
    'xp',
    'baseXp',
    'freeXp',
    'credits',
    'assisted',
    'blocked',
    'shots',
    'hits',
    'penetrations',
  ];
  const EXPENSE_FIELDS = ['creditsSpent', 'consumablesCost', 'repairCost', 'ammoCost'];

  function fieldStat(rows, key, allowNegative) {
    let sum = 0;
    let known = 0;
    for (const r of rows) {
      const raw = num(safeGet(r, key));
      const v = raw != null && Number.isInteger(raw) && (allowNegative || raw >= 0) ? raw : null;
      if (v == null) continue;
      sum += v;
      known++;
    }
    const finite = Number.isFinite(sum);
    return {
      total: known && finite ? sum : null,
      avg: known && finite ? round(sum / known, 1) : null,
      known,
      coverage: rows.length ? round(known / rows.length, 3) : null,
    };
  }

  function replaySessionSummary(rows, opts) {
    const q = quarantineBattles(rows, opts);
    const list = q.clean;
    let wins = 0;
    let losses = 0;
    let draws = 0;
    let survived = 0;
    let survivedKnown = 0;
    let duration = 0;
    let durationKnown = 0;
    const byTank = new Map();
    for (const r of list) {
      const result = safeGet(r, 'result');
      if (result === 'win') wins++;
      else if (result === 'loss') losses++;
      else if (result === 'draw') draws++;
      const survivedRaw = safeGet(r, 'survived');
      if (typeof survivedRaw === 'boolean') {
        survivedKnown++;
        if (survivedRaw) survived++;
      }
      const dur = num(safeGet(r, 'durationSecs'));
      if (dur != null && dur > 0) {
        duration += dur;
        durationKnown++;
      }
      const tidRaw = count(safeGet(r, 'tankId'));
      const tid = tidRaw != null && tidRaw > 0 ? tidRaw : null;
      if (tid != null) {
        const t = byTank.get(tid) || { tankId: tid, battles: 0, wins: 0, known: 0 };
        t.battles++;
        if (result === 'win') t.wins++;
        if (result === 'win' || result === 'loss' || result === 'draw') t.known++;
        byTank.set(tid, t);
      }
    }
    const fields = {};
    for (const k of SUM_FIELDS) fields[k] = fieldStat(list, k, k === 'credits');
    // п.42 экономика: чистая прибыль — только при полном покрытии расходов.
    // Реплей даёт валовые кредиты; расходники/ремонт есть не всегда, и
    // подставлять 0 вместо «неизвестно» — врать о прибыли.
    let expenses = null;
    let expensesKnown = 0;
    for (const r of list) {
      let rowSum = 0;
      let rowComplete = true;
      for (const k of EXPENSE_FIELDS) {
        const v = count(safeGet(r, k));
        if (v == null) {
          rowComplete = false;
          break;
        }
        rowSum += v;
      }
      if (
        rowComplete &&
        Number.isSafeInteger(rowSum) &&
        Number.isSafeInteger((expenses || 0) + rowSum)
      ) {
        expenses = (expenses || 0) + rowSum;
        expensesKnown++;
      }
    }
    const gross = fields.credits.total;
    const fullEconomy =
      list.length > 0 &&
      expenses != null &&
      gross != null &&
      Number.isSafeInteger(gross) &&
      Number.isSafeInteger(expenses) &&
      Number.isSafeInteger(gross - expenses) &&
      expensesKnown === list.length &&
      fields.credits.known === list.length;
    const knownResults = wins + losses + draws;
    return {
      battles: list.length,
      wins,
      losses,
      draws,
      knownResults,
      unknownResults: list.length - knownResults,
      winrate: knownResults ? round((100 * wins) / knownResults, 2) : null,
      survival: survivedKnown ? round((100 * survived) / survivedKnown, 2) : null,
      survivedKnown,
      avgDurationSecs:
        durationKnown && Number.isFinite(duration) ? round(duration / durationKnown, 1) : null,
      fields,
      // Удобные алиасы главных цифр сессии (п.7): ассист/блок/кредиты/опыт.
      assist: fields.assisted,
      block: fields.blocked,
      economy: {
        grossCredits: gross,
        avgGrossCredits: fields.credits.avg,
        expenses,
        expensesKnown,
        netCredits: fullEconomy ? gross - expenses : null,
        netPerBattle: fullEconomy ? round((gross - expenses) / list.length, 1) : null,
        complete: fullEconomy,
        note: fullEconomy ? null : 'расходы известны не по всем боям — чистая прибыль не считается',
      },
      byTank: [...byTank.values()]
        .map((t) =>
          Object.assign(t, {
            winrate: t.known ? round((100 * t.wins) / t.known, 2) : null,
          }),
        )
        .sort((a, b) => b.battles - a.battles),
      quarantined: q.quarantined.map((x) => ({
        arenaId: x.arenaId,
        reasons: x.reasons.map((r) => r.code),
        reasonText: x.reasons.map((r) => r.reason).join('; '),
      })),
      duplicates: q.duplicates,
    };
  }

  // ---------- п.8: сверка API ↔ реплей ----------
  // api — дельта сессии из API {battles, wins, damage, xp} (суммы) и/или
  // masteryByTank {tankId: mark}; replay — сводка replaySessionSummary
  // и/или replayMastery {tankId: mark}. Отсутствие поля с любой стороны —
  // «неизвестно», а не противоречие. Допуск damage/xp — относительный.
  function apiVsReplay(api, replay, opts) {
    const a = {};
    if (api && typeof api === 'object')
      for (const k of ['battles', 'wins', 'damage', 'xp', 'masteryByTank']) a[k] = safeGet(api, k);
    const s = replay && replay.fields ? replay : replaySessionSummary(replay, opts);
    const tolRaw = opts ? num(safeGet(opts, 'relTolerance')) : null;
    const tol = tolRaw != null && tolRaw >= 0 && tolRaw <= 1 ? tolRaw : 0.02;
    const contradictions = [];
    const unknown = [];
    function cmp(field, apiVal, replayVal, exact) {
      const av = count(apiVal);
      if (av == null || replayVal == null) {
        unknown.push(field);
        return;
      }
      const diff = av - replayVal;
      const bad = exact ? diff !== 0 : Math.abs(diff) > Math.max(1, Math.abs(av) * tol);
      if (bad) {
        contradictions.push({
          field,
          api: av,
          replay: replayVal,
          diff,
          severity: exact ? 'high' : 'medium',
        });
      }
    }
    const apiBattles = count(a.battles);
    const apiWins = count(a.wins);
    const winsImpossible = apiBattles != null && apiWins != null && apiWins > apiBattles;
    if (winsImpossible) {
      contradictions.push({
        field: 'wins',
        api: apiWins,
        replay: s.wins,
        diff: apiWins - apiBattles,
        severity: 'high',
        reason: 'wins>battles',
      });
    }
    cmp('battles', a.battles, s.quarantined.length ? null : s.battles, true);
    cmp(
      'wins',
      winsImpossible ? null : a.wins,
      s.battles > 0 && s.unknownResults === 0 && !s.quarantined.length ? s.wins : null,
      true,
    );
    cmp(
      'damage',
      a.damage,
      s.battles > 0 && s.fields.damage.known === s.battles && !s.quarantined.length
        ? s.fields.damage.total
        : null,
      false,
    );
    cmp(
      'xp',
      a.xp,
      s.battles > 0 && s.fields.xp.known === s.battles && !s.quarantined.length
        ? s.fields.xp.total
        : null,
      false,
    );
    const apiMarks =
      a.masteryByTank && typeof a.masteryByTank === 'object' ? a.masteryByTank : null;
    const repMarksRaw = opts ? safeGet(opts, 'replayMastery') : null;
    const repMarks = repMarksRaw && typeof repMarksRaw === 'object' ? repMarksRaw : null;
    if (apiMarks && repMarks) {
      for (const id of Object.keys(repMarks)) {
        const av = count(safeGet(apiMarks, id));
        const rv = count(safeGet(repMarks, id));
        const tid = count(Number(id));
        if (av == null || rv == null || av > 4 || rv > 4 || !tid || String(tid) !== String(id))
          continue;
        // API-ноль при реплейном знаке — известная дыра API, не «игрок врёт»:
        // помечаем отдельно, чтобы диагностика не пугала ложной тревогой.
        if (av !== rv) {
          contradictions.push({
            field: 'mastery',
            tankId: tid,
            api: av,
            replay: rv,
            diff: av - rv,
            severity: av === 0 && rv > 0 ? 'api-gap' : 'high',
          });
        }
      }
    }
    return {
      ok: contradictions.every((c) => c.severity === 'api-gap'),
      contradictions,
      unknown,
      replayBattles: s.battles,
      quarantined: s.quarantined.length,
    };
  }

  return { battleAnomalies, quarantineBattles, replaySessionSummary, apiVsReplay, REASONS };
});
