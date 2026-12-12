// coach230.js — 2.3.0 пакет П3 (тренер): п.12 анти-тильт 2.0 (план и
// цели сессии, перерывы), п.69 сегментация боёв по типам, п.70 честная
// значимость с поправкой Бенджамини–Хохберга (adjusted p / q-значения;
// reject-форма уже есть в analytics229.bhFdr — здесь не дублируем её,
// а даём q-значения и человеческие вердикты для списка сравнений).
// Чистые функции, UMD. Нет данных — null, выводы не выдумываются.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Coach230 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  function num(v) {
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  }
  function count(v) {
    const n = num(v);
    return n != null && Number.isInteger(n) && n >= 0 ? n : null;
  }
  function round(v, d) {
    if (v == null) return null;
    const k = 10 ** (d || 0);
    const r = Math.round(v * k) / k;
    return Number.isFinite(r) ? r : v;
  }
  function rowsOf(rows) {
    return (Array.isArray(rows) ? rows : []).filter((r) => r && typeof r === 'object');
  }
  function tsOf(r) {
    let t = num(r && r.ts);
    if (t == null && r && r.date) t = Date.parse(r.date);
    if (!Number.isFinite(t) || t <= 0) return null;
    if (t < 100000000000) t *= 1000;
    return t;
  }

  // ---------- п.12: анти-тильт 2.0 — план сессии ----------
  // results — бои сессии по возрастанию времени ({win|result, damage, ts}).
  // goals — {battles, winrate, avgDamage} (любое поле может отсутствовать).
  // opts — {nowMs, breakAfterLosses=3, breakGapMins=10, longSessionBattles=25}.
  function sessionPlan(results, goals, opts) {
    const o = opts || {};
    const breakRaw = count(o.breakAfterLosses);
    const breakAfter = breakRaw != null && breakRaw >= 1 ? breakRaw : 3;
    const gapRaw = num(o.breakGapMins);
    const gapMins = gapRaw != null && gapRaw > 0 ? gapRaw : 10;
    const longRaw = count(o.longSessionBattles);
    const longAt = longRaw != null && longRaw >= 1 ? longRaw : 25;
    const list = rowsOf(results).map((r) => ({
      win:
        r.win === true || r.result === 'win'
          ? true
          : r.win === false || r.result === 'loss'
            ? false
            : null,
      damage: count(r.damage),
      ts: tsOf(r),
    }));
    const battles = list.length;
    const known = list.filter((r) => r.win != null).length;
    const wins = list.filter((r) => r.win === true).length;
    let lossStreak = 0;
    for (let i = battles - 1; i >= 0 && list[i].win === false; i--) lossStreak++;
    let winStreak = 0;
    for (let i = battles - 1; i >= 0 && list[i].win === true; i--) winStreak++;
    // Боёв без перерыва: от последнего разрыва >= gapMins до конца.
    let sinceBreak = battles;
    for (let i = battles - 1; i > 0; i--) {
      if (
        list[i].ts != null &&
        list[i - 1].ts != null &&
        list[i].ts - list[i - 1].ts >= gapMins * 60000
      ) {
        sinceBreak = battles - i;
        break;
      }
    }
    const dmg = list.map((r) => r.damage).filter((v) => v != null);
    let avgRaw = null;
    dmg.forEach((v, i) => {
      avgRaw = avgRaw == null ? v : avgRaw + (v - avgRaw) / (i + 1);
    });
    const avgDamage = avgRaw != null && Number.isFinite(avgRaw) ? round(avgRaw, 1) : null;
    const winrate = battles && known === battles ? round((100 * wins) / battles, 2) : null;
    const g = goals && typeof goals === 'object' ? goals : {};
    function goal(key, current, target) {
      const t = num(target);
      if (t == null || t <= 0) return null;
      if (key === 'battles' && !Number.isInteger(t)) return null;
      if (key === 'winrate' && t > 100) return null;
      return {
        key,
        current,
        target: t,
        done: current != null && current >= t,
        left: current == null ? null : round(Math.max(0, t - current), 2),
      };
    }
    const goalList = [
      goal('battles', battles, g.battles),
      goal('winrate', winrate, g.winrate),
      goal('avgDamage', avgDamage, g.avgDamage),
    ].filter(Boolean);
    let action = 'continue';
    let reason = 'серия и темп в норме';
    if (lossStreak >= breakAfter) {
      action = 'break';
      reason = lossStreak + ' поражений подряд — перерыв 5–10 минут';
    } else if (sinceBreak >= longAt) {
      action = 'break';
      reason = sinceBreak + ' боёв без перерыва — перерыв, потом свежая серия';
    } else if (goalList.length && goalList.every((x) => x.done)) {
      action = 'goal-done';
      reason = 'цели сессии выполнены — можно заканчивать на хорошей ноте';
    }
    return {
      battles,
      wins,
      winrate,
      avgDamage,
      lossStreak,
      winStreak,
      sinceBreak,
      goals: goalList,
      action,
      reason,
      // Следующая контрольная точка плана: через сколько боёв пересмотр.
      nextCheckpointIn:
        action === 'continue'
          ? Math.max(1, Math.min(breakAfter - lossStreak, longAt - sinceBreak))
          : 0,
    };
  }

  // ---------- п.69: сегментация боёв по типам ----------
  // Правила детерминированы и подписаны; baseline — карьерный ср. урон
  // игрока (без него тип по урону честно не определяется -> 'unknown',
  // кроме support/anchor по ассисту/блоку относительно собственного урона).
  const TYPE_LABELS = {
    carry: 'Керри',
    support: 'Поддержка',
    anchor: 'Якорь (блок)',
    solid: 'Ровный бой',
    quiet: 'Тихий бой',
    collapse: 'Провал',
    unknown: 'Не определён',
  };
  function classifyBattle(row, baselineAvgDamage) {
    const r = row && typeof row === 'object' ? row : {};
    const dmg = count(r.damage);
    const base = num(baselineAvgDamage);
    const assisted = count(r.assisted);
    const blocked = count(r.blocked);
    const frags = count(r.frags);
    const win = r.win === true || r.result === 'win';
    if (dmg != null && dmg >= 0) {
      if (blocked != null && blocked >= Math.max(800, dmg)) return 'anchor';
      if (assisted != null && assisted >= Math.max(600, dmg * 0.6)) return 'support';
    }
    if (dmg == null || dmg < 0 || base == null || base <= 0) return 'unknown';
    const ratio = dmg / base;
    if (ratio >= 1.5 && (win || (frags != null && frags >= 3))) return 'carry';
    if (ratio < 0.4 && !win) return 'collapse';
    if (ratio < 0.7) return 'quiet';
    return 'solid';
  }
  function clusterBattles(rows, baselineAvgDamage) {
    const list = rowsOf(rows);
    const by = {};
    for (const r of list) {
      const type = classifyBattle(r, baselineAvgDamage);
      const b =
        by[type] ||
        (by[type] = {
          type,
          label: TYPE_LABELS[type],
          battles: 0,
          wins: 0,
          known: 0,
          damageSum: 0,
          damageKnown: 0,
        });
      b.battles++;
      if (r.result === 'win' || r.win === true) {
        b.wins++;
        b.known++;
      } else if (r.result === 'loss' || r.win === false) b.known++;
      const d = count(r.damage);
      if (d != null) {
        b.damageSum += d;
        b.damageKnown++;
      }
    }
    return Object.values(by)
      .map((b) => ({
        type: b.type,
        label: b.label,
        battles: b.battles,
        share: list.length ? round(b.battles / list.length, 3) : null,
        winrate: b.known ? round((100 * b.wins) / b.known, 2) : null,
        avgDamage:
          b.damageKnown && Number.isFinite(b.damageSum)
            ? round(b.damageSum / b.damageKnown, 1)
            : null,
      }))
      .sort((a, b) => b.battles - a.battles);
  }

  // ---------- п.70: BH adjusted p (q-значения) ----------
  // Классическая процедура: q(i) = min over j>=i of (m/j * p(j)), монотонно.
  function bhAdjusted(pvals) {
    if (!Array.isArray(pvals)) return null;
    const p = pvals.map(num);
    if (p.some((v) => v == null || v < 0 || v > 1)) return null;
    const m = p.length;
    if (!m) return [];
    const order = p.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
    const adj = new Array(m);
    let running = 1;
    for (let rank = m; rank >= 1; rank--) {
      running = Math.min(running, (order[rank - 1][0] * m) / rank);
      adj[order[rank - 1][1]] = round(Math.min(1, running), 6);
    }
    return adj;
  }
  // comparisons: [{label, p}] -> те же + q + вердикт при уровне qLevel.
  // Одно сравнение поправка не меняет — это честно видно по q == p.
  function significanceVerdicts(comparisons, qLevel) {
    const list = rowsOf(comparisons);
    const level = num(qLevel);
    const q = level != null && level > 0 && level < 1 ? level : 0.05;
    const adj = bhAdjusted(list.map((c) => c.p));
    if (adj == null) return null;
    return list.map((c, i) => ({
      label: typeof c.label === 'string' ? c.label : null,
      p: num(c.p),
      q: adj[i],
      significant: adj[i] <= q,
      verdict:
        adj[i] <= q
          ? 'значимо после поправки на множественные сравнения'
          : 'не значимо после поправки — разница может быть шумом',
    }));
  }

  return {
    sessionPlan,
    classifyBattle,
    clusterBattles,
    bhAdjusted,
    significanceVerdicts,
    TYPE_LABELS,
  };
});
