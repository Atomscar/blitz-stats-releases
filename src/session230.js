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
    if (v == null || v === '' || typeof v === 'boolean') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  function round(v, d) {
    if (v == null) return null;
    const k = 10 ** (d || 0);
    return Math.round(v * k) / k;
  }
  function rowsOf(rows) {
    return (Array.isArray(rows) ? rows : []).filter((r) => r && typeof r === 'object');
  }

  // ---------- п.110: карантин аномальных боёв ----------
  // Только доказуемо невозможное, без эвристик «подозрительно много»:
  // карантин не должен прятать рекордный, но реальный бой.
  const REASONS = {
    negative: 'отрицательное значение счётчика',
    hitsGtShots: 'попаданий больше, чем выстрелов',
    pensGtHits: 'пробитий больше, чем попаданий',
    accuracyGt100: 'точность выше 100%',
    survivedHp0: 'выжил, но прочность 0',
    deadHpPos: 'погиб, но прочность больше 0',
    futureTs: 'дата боя больше чем на сутки в будущем',
    dupConflict: 'дубль arenaId с другим результатом',
    fragsGt14: 'фрагов больше 14 (больше двух команд 7×7)',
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
    for (const k of NON_NEG) {
      const v = num(r[k]);
      if (v != null && v < 0) out.push({ code: 'negative', field: k, value: v });
    }
    const shots = num(r.shots);
    const hits = num(r.hits);
    const pens = num(r.penetrations);
    if (shots != null && hits != null && hits > shots) out.push({ code: 'hitsGtShots' });
    if (hits != null && pens != null && pens > hits) out.push({ code: 'pensGtHits' });
    const acc = num(r.accuracy);
    if (acc != null && acc > 100) out.push({ code: 'accuracyGt100', value: acc });
    const hp = num(r.hitpointsLeft);
    if (r.survived === true && hp === 0) out.push({ code: 'survivedHp0' });
    if (r.survived === false && hp != null && hp > 0) out.push({ code: 'deadHpPos' });
    const frags = num(r.frags);
    if (frags != null && frags > 14) out.push({ code: 'fragsGt14', value: frags });
    const ts = num(r.ts);
    const now = num(nowMs) == null ? Date.now() : num(nowMs);
    if (ts != null && ts > now + 86400000) out.push({ code: 'futureTs', value: ts });
    return out.map((a) => Object.assign({ reason: REASONS[a.code] || a.code }, a));
  }

  // Разделяет ленту на чистую и карантин; дубли arenaId с одинаковым
  // результатом — обычный дедуп (не карантин), с разным — карантин дубля.
  function quarantineBattles(rows, opts) {
    const nowMs = opts && opts.nowMs;
    const clean = [];
    const quarantined = [];
    const seen = new Map();
    let duplicates = 0;
    rowsOf(rows).forEach((r, index) => {
      const id =
        r.arenaId != null && r.arenaId !== ''
          ? String(r.arenaId)
          : r.id != null && r.id !== ''
            ? String(r.id)
            : null;
      if (id && seen.has(id)) {
        const first = seen.get(id);
        if (first.result != null && r.result != null && first.result !== r.result) {
          quarantined.push({
            index,
            arenaId: id,
            row: r,
            reasons: [{ code: 'dupConflict', reason: REASONS.dupConflict }],
          });
        } else duplicates++;
        return;
      }
      if (id) seen.set(id, r);
      const reasons = battleAnomalies(r, nowMs);
      if (reasons.length) quarantined.push({ index, arenaId: id, row: r, reasons });
      else clean.push(r);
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
      const v = num(r[key]);
      if (v == null || (!allowNegative && v < 0)) continue;
      sum += v;
      known++;
    }
    return {
      total: known ? sum : null,
      avg: known ? round(sum / known, 1) : null,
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
      if (r.result === 'win') wins++;
      else if (r.result === 'loss') losses++;
      else if (r.result === 'draw') draws++;
      if (typeof r.survived === 'boolean') {
        survivedKnown++;
        if (r.survived) survived++;
      }
      const dur = num(r.durationSecs);
      if (dur != null && dur > 0) {
        duration += dur;
        durationKnown++;
      }
      const tid = num(r.tankId);
      if (tid != null) {
        const t = byTank.get(tid) || { tankId: tid, battles: 0, wins: 0, known: 0 };
        t.battles++;
        if (r.result === 'win') t.wins++;
        if (r.result) t.known++;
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
      let rowSum = null;
      for (const k of EXPENSE_FIELDS) {
        const v = num(r[k]);
        if (v != null && v >= 0) rowSum = (rowSum || 0) + v;
      }
      if (rowSum != null) {
        expenses = (expenses || 0) + rowSum;
        expensesKnown++;
      }
    }
    const gross = fields.credits.total;
    const fullEconomy =
      list.length > 0 && expensesKnown === list.length && fields.credits.known === list.length;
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
      avgDurationSecs: durationKnown ? round(duration / durationKnown, 1) : null,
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
    const a = api && typeof api === 'object' ? api : {};
    const s = replay && replay.fields ? replay : replaySessionSummary(replay, opts);
    const tol = opts && num(opts.relTolerance) != null ? num(opts.relTolerance) : 0.02;
    const contradictions = [];
    const unknown = [];
    function cmp(field, apiVal, replayVal, exact) {
      const av = num(apiVal);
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
    cmp('battles', a.battles, s.battles, true);
    cmp('wins', a.wins, s.knownResults ? s.wins : null, true);
    cmp('damage', a.damage, s.fields.damage.total, false);
    cmp('xp', a.xp, s.fields.xp.total, false);
    const apiMarks =
      a.masteryByTank && typeof a.masteryByTank === 'object' ? a.masteryByTank : null;
    const repMarks =
      opts && opts.replayMastery && typeof opts.replayMastery === 'object'
        ? opts.replayMastery
        : null;
    if (apiMarks && repMarks) {
      for (const id of Object.keys(repMarks)) {
        const av = num(apiMarks[id]);
        const rv = num(repMarks[id]);
        if (av == null || rv == null) continue;
        // API-ноль при реплейном знаке — известная дыра API, не «игрок врёт»:
        // помечаем отдельно, чтобы диагностика не пугала ложной тревогой.
        if (av !== rv) {
          contradictions.push({
            field: 'mastery',
            tankId: Number(id),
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
