// coach230.js — 2.3.0 пакет П3 (тренер): п.12 анти-тильт 2.0 (план и
// цели сессии, перерывы), п.69 сегментация боёв по типам, п.70 честная
// значимость с поправкой Бенджамини–Хохберга (adjusted p / q-значения;
// reject-форма уже есть в analytics229.bhFdr — здесь не дублируем её,
// а даём q-значения и человеческие вердикты для списка сравнений).
// Чистые функции, UMD. Нет данных — null, выводы не выдумываются.
// Фронт AD: форма sessionBattles {win,damage,tank,at}, ничья, карантин
// пустых/конфликтных строк, coverage, капы невозможного, точные цели.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Coach230 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  // Санитарные границы одного боя Blitz: рекордный урон ~12k, 50k — с
  // большим запасом; выше — не факт, а битые данные (null, не clamp).
  const MAX_DAMAGE = 50000;
  const MIN_BASELINE = 100;
  const MAX_FRAGS = 20;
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
  function safeGet(obj, key) {
    try {
      return obj == null ? undefined : obj[key];
    } catch {
      return undefined;
    }
  }
  function isRow(r) {
    return !!r && typeof r === 'object' && !Array.isArray(r);
  }
  function damageOf(v) {
    const n = count(v);
    return n != null && n <= MAX_DAMAGE ? n : null;
  }
  // Исход боя: 'win'|'loss'|'draw'|null; 'conflict' — win и result
  // противоречат друг другу, такой строке не верим целиком.
  function outcomeOf(r) {
    const win = safeGet(r, 'win');
    const result = safeGet(r, 'result');
    const res = result === 'win' || result === 'loss' || result === 'draw' ? result : null;
    if (typeof win === 'boolean' && res) {
      if ((win && res !== 'win') || (!win && res !== 'loss')) return 'conflict';
      return res;
    }
    if (res) return res;
    if (win === true) return 'win';
    if (win === false) return 'loss';
    return null;
  }
  // Календарная валидация ISO-даты: Date.parse катит 2026-02-31 на
  // 2026-03-03 — несуществующая дата обязана дать null, а не выдуманный
  // перерыв. Не-ISO строки отдаём Date.parse как раньше.
  function parseDateStrict(s) {
    const m = s
      .trim()
      .match(
        /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/,
      );
    if (!m) {
      const t = Date.parse(s);
      return Number.isFinite(t) ? t : null;
    }
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const hh = m[4] == null ? 0 : Number(m[4]);
    const mi = m[5] == null ? 0 : Number(m[5]);
    const ss = m[6] == null ? 0 : Number(m[6]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || hh > 23 || mi > 59 || ss > 59) {
      return null;
    }
    const probe = new Date(Date.UTC(y, mo - 1, d));
    if (
      probe.getUTCFullYear() !== y ||
      probe.getUTCMonth() !== mo - 1 ||
      probe.getUTCDate() !== d
    ) {
      return null;
    }
    const t = Date.parse(s.trim());
    return Number.isFinite(t) ? t : null;
  }
  function epochMs(v) {
    let t = num(v);
    if (t == null && typeof v === 'string') t = parseDateStrict(v);
    if (t == null && v && typeof v === 'object') {
      const gt = safeGet(v, 'getTime');
      if (typeof gt === 'function') {
        try {
          t = num(gt.call(v));
        } catch {
          t = null;
        }
      }
    }
    if (!Number.isFinite(t) || t <= 0) return null;
    if (t < 100000000000) t *= 1000;
    return t;
  }
  // Время боя: ts (реплеи), at (sessionBattles — живая форма wiring230),
  // date (старые записи). Первое валидное из трёх.
  function tsOf(r) {
    for (const key of ['ts', 'at', 'date']) {
      const t = epochMs(safeGet(r, key));
      if (t != null) return t;
    }
    return null;
  }
  // Валидный бой: объект с известным исходом или валидным уроном.
  // {}, [], {tank:'…'} и конфликтные строки боями не считаются.
  function normalizeRow(r) {
    if (!isRow(r)) return null;
    const outcome = outcomeOf(r);
    if (outcome === 'conflict') return null;
    const damage = damageOf(safeGet(r, 'damage'));
    if (outcome == null && damage == null) return null;
    return {
      outcome: outcome,
      win: outcome === 'win' ? true : outcome === 'loss' ? false : null,
      damage: damage,
      ts: tsOf(r),
    };
  }
  function validRows(rows) {
    if (!Array.isArray(rows)) return [];
    const out = [];
    for (const r of rows) {
      const n = normalizeRow(r);
      if (n) out.push({ raw: r, row: n });
    }
    return out;
  }
  function pluralRu(n, one, few, many) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
    return many;
  }

  // ---------- п.12: анти-тильт 2.0 — план сессии ----------
  // results — бои сессии по возрастанию времени
  //   ({win|result, damage, ts|at|date}).
  // goals — {battles, winrate, avgDamage} (любое поле может отсутствовать).
  // opts — {nowMs, breakAfterLosses=3, breakGapMins=10, longSessionBattles=25}.
  // nowMs: если последний бой был давно (>= перерыва), перерыв уже сделан —
  // старая серия поражений не приказывает перерыв «сейчас».
  function sessionPlan(results, goals, opts) {
    const o = isRow(opts) ? opts : {};
    const breakRaw = count(safeGet(o, 'breakAfterLosses'));
    const breakAfter = breakRaw != null && breakRaw >= 1 ? breakRaw : 3;
    const gapRaw = num(safeGet(o, 'breakGapMins'));
    const gapMins = gapRaw != null && gapRaw > 0 ? gapRaw : 10;
    const longRaw = count(safeGet(o, 'longSessionBattles'));
    const longAt = longRaw != null && longRaw >= 1 ? longRaw : 25;
    const nowMs = epochMs(safeGet(o, 'nowMs'));
    const list = validRows(results).map((x) => x.row);
    const battles = list.length;
    const known = list.filter((r) => r.outcome != null).length;
    const wins = list.filter((r) => r.outcome === 'win').length;
    let lossStreak = 0;
    for (let i = battles - 1; i >= 0 && list[i].outcome === 'loss'; i--) lossStreak++;
    let winStreak = 0;
    for (let i = battles - 1; i >= 0 && list[i].outcome === 'win'; i--) winStreak++;
    // Боёв без перерыва: от последнего разрыва >= gapMins до конца.
    // Разрыв виден и через бои без ts: сравниваем соседние известные ts.
    let sinceBreak = battles;
    let prevKnown = -1;
    for (let i = 0; i < battles; i++) {
      if (list[i].ts == null) continue;
      if (prevKnown >= 0 && list[i].ts - list[prevKnown].ts >= gapMins * 60000) {
        sinceBreak = battles - i;
      }
      prevKnown = i;
    }
    const lastTs = prevKnown >= 0 ? list[prevKnown].ts : null;
    const stale = nowMs != null && lastTs != null && nowMs - lastTs >= gapMins * 60000;
    if (stale) sinceBreak = 0;
    const dmg = list.map((r) => r.damage).filter((v) => v != null);
    const damageKnown = dmg.length;
    let avgRaw = null;
    dmg.forEach((v, i) => {
      avgRaw = avgRaw == null ? v : avgRaw + (v - avgRaw) / (i + 1);
    });
    const avgExact = avgRaw != null && Number.isFinite(avgRaw) ? avgRaw : null;
    const avgDamage = avgExact != null ? round(avgExact, 1) : null;
    // Ничья — известный результат: винрейт считается по всем боям.
    const winrateExact = battles && known === battles ? (100 * wins) / battles : null;
    const winrate = winrateExact != null ? round(winrateExact, 2) : null;
    const g = isRow(goals) ? goals : {};
    // Цель сравнивается по ТОЧНОМУ значению, не по округлённому показу,
    // и не выполняется при неполном покрытии данных.
    function goal(key, current, exact, target, knownCount) {
      const t = num(target);
      if (t == null || t <= 0) return null;
      if (key === 'battles' && !Number.isInteger(t)) return null;
      if (key === 'winrate' && t > 100) return null;
      if (key === 'avgDamage' && t > MAX_DAMAGE) return null;
      const complete = knownCount == null || knownCount === battles;
      return {
        key: key,
        current: current,
        target: t,
        done: complete && exact != null && exact >= t,
        left: exact == null ? null : round(Math.max(0, t - exact), 2),
        known: knownCount == null ? battles : knownCount,
        battles: battles,
      };
    }
    const goalList = [
      goal('battles', battles, battles, safeGet(g, 'battles'), null),
      goal('winrate', winrate, winrateExact, safeGet(g, 'winrate'), known),
      goal('avgDamage', avgDamage, avgExact, safeGet(g, 'avgDamage'), damageKnown),
    ].filter(Boolean);
    let action = 'continue';
    let reason = 'серия и темп в норме';
    if (!stale && lossStreak >= breakAfter) {
      action = 'break';
      reason =
        lossStreak +
        ' ' +
        pluralRu(lossStreak, 'поражение', 'поражения', 'поражений') +
        ' подряд — перерыв 5–10 минут';
    } else if (!stale && sinceBreak >= longAt) {
      action = 'break';
      reason =
        sinceBreak +
        ' ' +
        pluralRu(sinceBreak, 'бой', 'боя', 'боёв') +
        ' без перерыва — перерыв, потом свежая серия';
    } else if (goalList.length && goalList.every((x) => x.done)) {
      action = 'goal-done';
      reason = 'цели сессии выполнены — можно заканчивать на хорошей ноте';
    } else if (stale && battles) {
      reason = 'последний бой был давно — перерыв уже сделан';
    }
    // Следующая контрольная точка: ближайшая из серии/длины/целей.
    let nextCheckpointIn = 0;
    if (action === 'continue') {
      const candidates = [breakAfter - lossStreak, longAt - sinceBreak];
      for (const gl of goalList) {
        if (gl.done) continue;
        candidates.push(gl.key === 'battles' ? Math.max(1, gl.target - battles) : 1);
      }
      nextCheckpointIn = Math.max(1, Math.min.apply(null, candidates));
    }
    return {
      battles: battles,
      wins: wins,
      known: known,
      winrate: winrate,
      avgDamage: avgDamage,
      damageKnown: damageKnown,
      damageCoverage: battles ? round(damageKnown / battles, 3) : null,
      lossStreak: lossStreak,
      winStreak: winStreak,
      sinceBreak: sinceBreak,
      goals: goalList,
      action: action,
      reason: reason,
      nextCheckpointIn: nextCheckpointIn,
    };
  }

  // ---------- п.69: сегментация боёв по типам ----------
  // Правила детерминированы и подписаны; baseline — карьерный ср. урон
  // игрока (без него тип по урону честно не определяется -> 'unknown',
  // кроме support/anchor по ассисту/блоку относительно собственного урона).
  // Керри важнее поддержки: большой урон+победа не маскируется ассистом.
  const TYPE_LABELS = Object.freeze({
    carry: 'Керри',
    support: 'Поддержка',
    anchor: 'Якорь (блок)',
    solid: 'Ровный бой',
    quiet: 'Тихий бой',
    collapse: 'Провал',
    unknown: 'Не определён',
  });
  const TYPE_ORDER = ['carry', 'support', 'anchor', 'solid', 'quiet', 'collapse', 'unknown'];
  function classifyBattle(row, baselineAvgDamage) {
    if (!isRow(row)) return 'unknown';
    const outcome = outcomeOf(row);
    if (outcome === 'conflict') return 'unknown';
    const dmg = damageOf(safeGet(row, 'damage'));
    const base = num(baselineAvgDamage);
    const baseOk = base != null && base >= MIN_BASELINE && base <= MAX_DAMAGE;
    const assisted = damageOf(safeGet(row, 'assisted'));
    const blocked = damageOf(safeGet(row, 'blocked'));
    const fragsRaw = count(safeGet(row, 'frags'));
    const frags = fragsRaw != null && fragsRaw <= MAX_FRAGS ? fragsRaw : null;
    const win = outcome === 'win';
    if (dmg != null && baseOk && dmg / base >= 1.5 && (win || (frags != null && frags >= 3))) {
      return 'carry';
    }
    if (dmg != null) {
      if (blocked != null && blocked >= Math.max(800, dmg)) return 'anchor';
      if (assisted != null && assisted >= Math.max(600, dmg * 0.6)) return 'support';
    }
    if (dmg == null || !baseOk) return 'unknown';
    const ratio = dmg / base;
    if (ratio < 0.4 && outcome === 'loss') return 'collapse';
    if (ratio < 0.7) return 'quiet';
    return 'solid';
  }
  function clusterBattles(rows, baselineAvgDamage) {
    const valid = validRows(rows);
    const by = {};
    for (const x of valid) {
      const type = classifyBattle(x.raw, baselineAvgDamage);
      const b =
        by[type] ||
        (by[type] = {
          type: type,
          label: TYPE_LABELS[type],
          battles: 0,
          wins: 0,
          known: 0,
          damageSum: 0,
          damageKnown: 0,
        });
      b.battles++;
      if (x.row.outcome != null) b.known++;
      if (x.row.outcome === 'win') b.wins++;
      if (x.row.damage != null) {
        b.damageSum += x.row.damage;
        b.damageKnown++;
      }
    }
    return Object.values(by)
      .map((b) => ({
        type: b.type,
        label: b.label,
        battles: b.battles,
        // Доля точная, без округления: сумма долей обязана быть 1.
        share: valid.length ? b.battles / valid.length : null,
        wins: b.wins,
        known: b.known,
        winrate: b.known ? round((100 * b.wins) / b.known, 2) : null,
        damageKnown: b.damageKnown,
        damageCoverage: b.battles ? round(b.damageKnown / b.battles, 3) : null,
        avgDamage:
          b.damageKnown && Number.isFinite(b.damageSum)
            ? round(b.damageSum / b.damageKnown, 1)
            : null,
      }))
      .sort(
        (a, b) => b.battles - a.battles || TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type),
      );
  }

  // ---------- п.70: BH adjusted p (q-значения) ----------
  // Классическая процедура: q(i) = min over j>=i of (m/j * p(j)), монотонно.
  // q НЕ округляется: округление давало q<p, q=0 и ложную значимость на
  // границе уровня. Показ округляет потребитель, сравнение — точное.
  function bhAdjusted(pvals) {
    if (!Array.isArray(pvals)) return null;
    let p;
    try {
      p = pvals.map((v) => num(v));
    } catch {
      return null;
    }
    if (p.some((v) => v == null || v < 0 || v > 1)) return null;
    const m = p.length;
    if (!m) return [];
    const order = p.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
    const adj = new Array(m);
    let running = 1;
    for (let rank = m; rank >= 1; rank--) {
      running = Math.min(running, (order[rank - 1][0] * m) / rank);
      adj[order[rank - 1][1]] = Math.max(order[rank - 1][0], Math.min(1, running));
    }
    return adj;
  }
  // comparisons: [{label, p}] -> те же + q + вердикт при уровне qLevel.
  // Одно сравнение поправка не меняет — это честно видно по q == p.
  // Мусор на входе (не-массив, не-объекты, невалидный уровень) — null
  // целиком, а не молчаливая замена/выбрасывание со сдвигом индексов.
  function significanceVerdicts(comparisons, qLevel) {
    if (!Array.isArray(comparisons)) return null;
    let q = 0.05;
    if (qLevel !== undefined) {
      const level = num(qLevel);
      if (level == null || level <= 0 || level >= 1) return null;
      q = level;
    }
    const list = [];
    for (const c of comparisons) {
      if (!isRow(c)) return null;
      const label = safeGet(c, 'label');
      const p = safeGet(c, 'p');
      // Бросающий геттер неотличим от отсутствующего поля через safeGet;
      // p при этом невалиден и bhAdjusted вернёт null — честный отказ.
      list.push({ label: typeof label === 'string' ? label : null, p: p });
    }
    const adj = bhAdjusted(list.map((c) => c.p));
    if (adj == null) return null;
    return list.map((c, i) => ({
      label: c.label,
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
    sessionPlan: sessionPlan,
    classifyBattle: classifyBattle,
    clusterBattles: clusterBattles,
    bhAdjusted: bhAdjusted,
    significanceVerdicts: significanceVerdicts,
    // Копия наружу: внешняя запись не переподписывает кластеры, а
    // freeze на экспорте ломал бы strict-потребителей присваиванием.
    TYPE_LABELS: Object.assign({}, TYPE_LABELS),
  };
});
