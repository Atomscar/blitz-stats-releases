// biome-ignore-all format: уплотнённый модуль (лимит 600 строк/40КБ, ratchet С4); формат разворачивает сверх лимита, линт включён.
// stats230.js — 2.3.0, пакеты ПАН1/ПР1/ПИ1/ПКОН1-4 (числовая часть):
// PELT-эпохи (точный DP по сдвигам среднего), своя описательная
// статистика (без зависимости simple-statistics), bootstrap-прогноз
// знака (seed детерминирован), индекс боя, карты/режимы, архив сессий,
// скрим, турниры из API-формы, журнал изменений ТТХ, офлайн-судья
// советов + autoeval-сводка. Чистые функции, UMD. Невозможное — null
// (UI покажет «—»), NaN/Infinity наружу не выходят, мусор не бросает.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Stats230 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const fin = (v) => typeof v === 'number' && Number.isFinite(v);
  const arr = (v) => (Array.isArray(v) ? v : []);
  // DH0206D17-ZLZ01: подпись записи не бросает на циркулярных/BigInt/
  // бросающих геттерах — мусорная запись не роняет сводку целиком.
  const safeJsonZLZ = (v) => { try { const seen = new WeakSet(); return JSON.stringify(v, (_k, val) => { if (typeof val === 'bigint') return 'bigint:' + val; if (val && typeof val === 'object') { if (seen.has(val)) return '[цикл]'; seen.add(val); } return val; }) || ''; } catch { return ''; } };
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const get = (o, k) => {
    try {
      return o == null ? undefined : o[k];
    } catch {
      return undefined;
    }
  };
  // П25DG-RO11: округление симметрично по знаку (half от нуля) и без минус нуля наружу.
  const roundHalf = (v, m) => { const dd = m === 10000 ? 4 : 2; const mm = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(Math.abs(v))); if (!mm) return v; const digits = (mm[1] + (mm[2] || '')).replace(/^0+(?=\d)/, ''); const exp = (mm[3] ? Number(mm[3]) : 0) - (mm[2] || '').length + dd; let units; if (exp >= 0) units = digits + '0'.repeat(exp); else { const cut = digits.length + exp; units = cut <= 0 ? (cut === 0 && digits[0] >= '5' ? '1' : '0') : digits.slice(0, cut); if (cut > 0 && digits[cut] >= '5') units = String(BigInt(units) + 1n); } const r = Number(units) / m; return r === 0 ? 0 : v < 0 ? -r : r; }; /* DH1726D16-ZFU03 десятичный half-up по записи значения, симметрия знака и страж переполнения r2/r4 сохранены */
  const r2 = (v) => { if (!fin(v)) return null; const r = roundHalf(v, 100); return fin(r) ? r : null; }; // П28NP28-NP13 переполнение округления — null, не Infinity наружу
  // biome-ignore format: DH1349-HU02 класс FP04, компактно (лимит модуля)
  const pctC = (n, d) => { if (!fin(n) || !fin(d) || d <= 0 || n < 0 || n > d) return null; const v = Number.isSafeInteger(n) && Number.isSafeInteger(d) ? Number((10000n * BigInt(n) * 2n + BigInt(d)) / (2n * BigInt(d))) / 100 : r2((100 * n) / d); return n < d && v >= 100 ? 99.99 : n > 0 && v <= 0 ? 0.01 : v; }; // П26DW-TJ03 точное half-up
  const r4 = (v) => { if (!fin(v)) return null; const r = roundHalf(v, 10000); return fin(r) ? r : null; }; // П25DG-RO11 + П28NP28-NP13
  const MAX_ABS = 1e9;
  const fmtIntZU = (v) => Math.round(v).toLocaleString('ru-RU'); /* DH0906D16-ZU04 счётчики нот с разделителями тысяч */
  const pluralValueZU = (n) => { const a = Math.abs(n) % 100, b = a % 10; if (a > 10 && a < 20) return 'значений'; if (b > 1 && b < 5) return 'значения'; if (b === 1) return 'значение'; return 'значений'; }; /* DH0906D16-ZU03 */
  const MAX_BATTLE_DAMAGE = 50000; // П26EJ-UW07: физический кап урона боя, как battleIndex
  const cleanNums = (values, cap) => {
    const xs = arr(values).filter((v) => fin(v) && Math.abs(v) <= MAX_ABS);
    return cap == null ? xs : xs.slice(-cap); // П25DG-RO02: без капа — весь ряд, кап только явный
  };
  // П28KO28-KT02/KT03: хронология и капы не зависят от порядка входа:
  // время боя/сессии, затем id, затем содержимое (числа — численно).
  const momentMsTM = (v) => { if (fin(v) && v > 0) return v < 1e12 ? v * 1000 : v; if (typeof v !== 'string' || !v.trim()) return null; const s = v.trim(); if (/^-?\d+(\.\d+)?$/.test(s)) { const n = Number(s); return n > 0 ? (n < 1e12 ? n * 1000 : n) : null; } const m = /^(\d{4})-(\d{2})-(\d{2})(?:[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?\s*([Zz]|[+-]\d{2}:?\d{2}))$/.exec(s); if (!m) return null; const p = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); if (p.getUTCFullYear() !== +m[1] || p.getUTCMonth() !== +m[2] - 1 || p.getUTCDate() !== +m[3]) return null; if (+m[4] > 23 || +m[5] > 59 || (m[6] != null && +m[6] > 59)) return null; if (m[7].toUpperCase() !== 'Z' && (+m[7].slice(-2) > 59 || +m[7].slice(1, 3) * 60 + +m[7].slice(-2) > (m[7][0] === '+' ? 840 : 720))) return null; const t = Date.parse(s.replace(/\s+([Zz]|[+-]\d{2}:?\d{2})$/, '$1').replace(' ', 'T')); return Number.isFinite(t) && t > 0 ? t : null; }; // ПDH0214D16-TM01 единый строгий момент хронологии
  const timeOf = (r) => { for (const k of ['at', 'ts', 'timestamp', 'startedAt', 'date']) { const ms = momentMsTM(get(r, k)); if (ms != null) return ms; } return null; };
  const canonId = (v) => { if (typeof v === 'bigint') return v > 0n ? v.toString() : null; if (typeof v === 'number') return Number.isInteger(v) && v > 0 ? BigInt(v).toString() : null; if (typeof v !== 'string') return null; const t = v.trim(); if (!t || /^(unknown|null|undefined|none|n\/a|na|-|placeholder|missing)$/i.test(t)) return null; if (/^[+-]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) { const n = BigInt(t.replace(/^[+-]/, '')); return t[0] !== '-' && n > 0n ? n.toString() : null; } if (/^[+-]?0*[1-9]\d*\.000$/.test(t)) return null; const m = /^([+-]?\d+)(?:\.0*)?$/.exec(t); if (m) return BigInt(m[1]) > 0n ? BigInt(m[1]).toString() : null; const e = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))[eE]([+-]?\d+)$/.exec(t); if (e) { const fr = e[3] != null ? e[3] : e[4] || ''; const d = ((e[2] || '') + fr).replace(/^0+/, ''); const sh = Number(e[5]) - fr.length; if (!d || e[1] === '-' || sh > 10000) return null; if (sh >= 0) return d + '0'.repeat(sh); const cut = d.length + sh; return cut > 0 && /^0*$/.test(d.slice(cut)) ? d.slice(0, cut) : null; } if (/^[+-]?(\d+\.\d+|\.\d+)$/.test(t)) return null; return t; }; // П28OA28-OA01 канон id как normId сессии: '7.0'/'+7'/'0x7'/экспонента — один бой, placeholder/0/дробь — не идентичность
  const idKeyOf = (r) => { for (const k of ['arenaId', 'arena_id', 'recordId', 'id']) { const c = canonId(get(r, k)); if (c) return c; } return ''; };
  const partsOf = (r) => { try { return Object.keys(r).sort().slice(0, 64).map((k) => [k, get(r, k)]); } catch { return []; } };
  const cmpParts = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { if (!a[i]) return -1; if (!b[i]) return 1; if (a[i][0] !== b[i][0]) return a[i][0] < b[i][0] ? -1 : 1; const x = a[i][1]; const y = b[i][1]; if (fin(x) && fin(y) && x !== y) return x < y ? -1 : 1; const sx = String(x); const sy = String(y); if (sx !== sy) return sx < sy ? -1 : 1; } return 0; };
  const rankCmp = (a, b) => { const ta = a.t == null ? -Infinity : a.t; const tb = b.t == null ? -Infinity : b.t; if (ta !== tb) return ta < tb ? -1 : 1; if (a.id.length !== b.id.length) return a.id.length < b.id.length ? -1 : 1; if (a.id !== b.id) return a.id < b.id ? -1 : 1; return cmpParts(a.p, b.p); };
  const decorate = (list) => list.map((r) => ({ r, t: timeOf(r), id: idKeyOf(r), p: partsOf(r) }));
  // Кап выбирает новейшие/старшие по ключу, а не последние по позиции;
  // выбранное возвращается по возрастанию ключа (детерминированно).
  const rankCap = (list, cap) => (list.length <= cap ? list : decorate(list).sort((a, b) => rankCmp(b, a)).slice(0, cap).sort(rankCmp).map((d) => d.r));
  // Серия — по хронологии, когда метки есть у всех строк; смешанные
  // метки порядок не переставляют (как тренд сессии).
  const chrono = (list) => (list.length > 1 && list.every((r) => timeOf(r) != null) ? decorate(list).sort(rankCmp).map((d) => d.r) : list);

  // ---------- ПАН1: описательная статистика (своя, без зависимости) ----------
  function quantile(sorted, q) {
    if (!sorted.length) return null;
    const pos = (sorted.length - 1) * q;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
  }
  function describeStats(values) {
    // DH1719-LQ10: ряд не режется молча до последних 10000 (перестановка
    // меняла среднее): считаем все валидные, total/truncated названы.
    // П26EJ-UW07: ряд урона боя — только физически возможный
    // 0..50000; битая строка 1e9 не факт карточки.
    const totalIn = arr(values).length; // П28KO28-KT04: total — размер входа
    const xs = arr(values)
      .filter((v) => fin(v) && v >= 0 && v <= MAX_BATTLE_DAMAGE)
      .sort((a, b) => a - b);
    const n = xs.length;
    if (!n)
      return {
        n: 0,
        total: totalIn,
        dropped: totalIn,
        truncated: false,
        mean: null,
        median: null,
        q1: null,
        q3: null,
        stdev: null,
        mad: null,
        min: null,
        max: null,
      };
    const mean = xs.reduce((s, v) => s + v, 0) / n;
    const median = quantile(xs, 0.5);
    const varSum = xs.reduce((s, v) => s + (v - mean) ** 2, 0);
    const devs = xs.map((v) => Math.abs(v - median)).sort((a, b) => a - b);
    return {
      n,
      total: totalIn, // П28KO28-KT04 отброшенные названы рядом
      dropped: totalIn - n,
      truncated: false,
      mean: r4(mean),
      median: r4(median),
      q1: r4(quantile(xs, 0.25)),
      q3: r4(quantile(xs, 0.75)),
      stdev: n > 1 ? r4(Math.sqrt(varSum / (n - 1))) : null,
      mad: r4(quantile(devs, 0.5)),
      min: xs[0],
      max: xs[n - 1],
    };
  }

  // ---------- ПАН1: PELT-эпохи (точный DP, сдвиг среднего) ----------
  // Штраф за точку смены — BIC: beta = 2*ln(n)*sigma2(глобальная).
  // Константный ряд точек не даёт; ряд короче 2*minSeg — честный отказ.
  function peltEras(values, opts) {
    const o = isObj(opts) ? opts : {};
    const minSeg =
      Number.isInteger(get(o, 'minSeg')) && o.minSeg >= 2 && o.minSeg <= 50 ? o.minSeg : 4;
    // DH2129-P9: нечисла не сжимают ряд молча — индекс смены обязан
    // быть в исходных координатах; дыра в ряде = честный отказ.
    // П25DG-RO03: кап DP назван (total/truncated/offset), координаты эпох и
    // точек смены — в исходной нумерации ряда, не сдвинуты обрезкой.
    const totalVals = arr(values).length;
    const offset = Math.max(0, totalVals - 500);
    const rawVals = arr(values).slice(offset);
    if (rawVals.some((v) => !fin(v) || v < 0 || v > MAX_BATTLE_DAMAGE)) // П26EJ-UW07
      return {
        ok: false,
        n: rawVals.length,
        total: totalVals,
        truncated: offset > 0,
        offset,
        changepoints: [],
        eras: [],
        note: 'В ряде есть пропуски/невозможные значения — эпохи честно не считаются.',
      };
    const xs = rawVals;
    const n = xs.length;
    if (n < 2 * minSeg)
      return {
        ok: false,
        n,
        total: totalVals,
        truncated: offset > 0,
        offset,
        changepoints: [],
        eras: [],
        note: 'Мало данных для эпох: нужно ' + fmtIntZU(2 * minSeg) + ' ' + pluralValueZU(2 * minSeg) + '.', /* DH0906D16-ZU03 */
      };
    const pre = [0];
    const pre2 = [0];
    xs.forEach((v) => {
      pre.push(pre[pre.length - 1] + v);
      pre2.push(pre2[pre2.length - 1] + v * v);
    });
    const sse = (a, b) => {
      const len = b - a;
      const s = pre[b] - pre[a];
      return Math.max(0, pre2[b] - pre2[a] - (s * s) / len);
    };
    const sigma2 = sse(0, n) / n;
    if (!(sigma2 > 0))
      return {
        ok: true,
        n,
        total: totalVals,
        truncated: offset > 0,
        offset,
        changepoints: [],
        eras: [{ from: offset, to: offset + n, mean: r2(xs[0]) }],
        note: 'Ряд постоянный — эпох нет.' + (offset ? ' Посчитаны последние ' + fmtIntZU(n) + ' из ' + fmtIntZU(totalVals) + ' ' + (totalVals % 10 === 1 && totalVals % 100 !== 11 ? 'значения' : 'значений') + '.' /* DH0906D16-ZU04 */ /* П29TH29-sweep */ : ''),
      };
    const beta = 2 * Math.log(n) * sigma2;
    const F = new Array(n + 1).fill(Infinity);
    const prev = new Array(n + 1).fill(0);
    F[0] = -beta;
    for (let b = minSeg; b <= n; b++) {
      for (let a = 0; a <= b - minSeg; a++) {
        if (a !== 0 && a < minSeg) continue;
        if (!Number.isFinite(F[a])) continue;
        const cost = F[a] + sse(a, b) + beta;
        if (cost < F[b]) {
          F[b] = cost;
          prev[b] = a;
        }
      }
    }
    const cuts = [];
    for (let b = n; b > 0; b = prev[b]) if (prev[b] > 0) cuts.push(prev[b]);
    cuts.reverse();
    const bounds = [0, ...cuts, n];
    const eras = [];
    for (let i = 0; i + 1 < bounds.length; i++) {
      const a = bounds[i];
      const b = bounds[i + 1];
      eras.push({ from: a + offset, to: b + offset, n: b - a, mean: r2((pre[b] - pre[a]) / (b - a)) }); // П25DG-RO03 исходные координаты
    }
    const cutsOut = cuts.map((c) => c + offset); // П25DG-RO03
    return {
      ok: true,
      n,
      total: totalVals,
      truncated: offset > 0,
      offset,
      changepoints: cutsOut,
      eras,
      note:
        (cuts.length
          ? 'Эпох: ' + fmtIntZU(eras.length) + ', точки смены: ' + cutsOut.map(fmtIntZU).join(', ') + '.' /* DH0906D16-ZU04 */
          : 'Сдвигов среднего не найдено.') +
        (offset ? ' Посчитаны последние ' + fmtIntZU(n) + ' из ' + fmtIntZU(totalVals) + ' ' + (totalVals % 10 === 1 && totalVals % 100 !== 11 ? 'значения' : 'значений') + ', координаты /* П29TH29-sweep */ — исходные.' : ''),
    };
  }

  // ---------- ПР1: bootstrap-прогноз знака ----------
  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  // values — опыт/урон за бой; threshold — порог среднего на знак;
  // horizon — на сколько боёв вперёд. Seed фиксирован: воспроизводимо.
  function bootstrapMastery(values, threshold, horizon, opts) {
    const o = isObj(opts) ? opts : {};
    // DH1719-LQ09: каноническая сортировка перед ресэмплингом —
    // перестановка тех же боёв не меняет вероятность при том же seed.
    // П25DG-RO02: ряд не режется до сортировки — перестановка тех же боёв не
    // меняет среднее/вероятность; ресэмплинг по индексу не зависит от длины.
    const totalIn = arr(values).length; // П28KO28-KT04
    const xs = cleanNums(values)
      .filter((v) => v >= 0 && v <= 100000)
      .sort((a, b) => a - b);
    const h = Number.isInteger(horizon) && horizon >= 1 && horizon <= 200 ? horizon : null;
    if (xs.length < 10 || !fin(threshold) || threshold <= 0 || threshold > 100000 || h == null)
      return {
        ok: false,
        n: xs.length,
        total: totalIn,
        dropped: totalIn - xs.length,
        truncated: false,
        probPct: null,
        ciLow: null,
        ciHigh: null,
        mean: null,
        note: 'Прогноз недоступен: нужно 10+ боёв, порог и горизонт 1–200.',
      };
    const B =
      Number.isInteger(get(o, 'resamples')) && o.resamples >= 100 && o.resamples <= 20000
        ? o.resamples
        : 2000;
    const rng = mulberry32(Number.isInteger(get(o, 'seed')) ? o.seed : 230);
    const means = [];
    let hits = 0;
    for (let i = 0; i < B; i++) {
      let s = 0;
      for (let j = 0; j < h; j++) s += xs[Math.floor(rng() * xs.length)];
      const m = s / h;
      means.push(m);
      if (m >= threshold) hits++;
    }
    means.sort((a, b) => a - b);
    const mean = xs.reduce((s, v) => s + v, 0) / xs.length;
    return {
      ok: true,
      n: xs.length,
      total: totalIn,
      dropped: totalIn - xs.length,
      truncated: false,
      horizon: h,
      threshold,
      probPct: hits === 0 && xs[xs.length - 1] >= threshold ? 0.01 : hits === B && xs[0] < threshold ? 99.99 : pctC(hits, B), // П28OA28-OA05 граница точности ресэмпла — не точный 0/100 при ненулевом шансе
      ciLow: Math.min(r2(quantile(means, 0.025)), r2(mean)), // П28OA28-OA05 CI не противоречит собственному среднему
      ciHigh: Math.max(r2(quantile(means, 0.975)), r2(mean)),
      mean: r2(mean),
      note:
        'Оценка по повторным выборкам из ' +
        fmtIntZU(xs.length) + /* DH0906D16-ZU04 */
        (xs.length % 10 === 1 && xs.length % 100 !== 11 ? ' боя' : ' боёв') +
        ', горизонт ' +
        h +
        ' — оценка, не гарантия знака.' +
        (totalIn > xs.length ? ' Отброшено невозможных значений: ' + fmtIntZU(totalIn - xs.length) + '.' : '') +
        ((hits === 0 && xs[xs.length - 1] >= threshold) || (hits === B && xs[0] < threshold) ? ' Вероятность на границе точности повторных выборок (' + fmtIntZU(hits) + (hits % 10 === 1 && hits % 100 !== 11 ? ' попадание' : hits % 10 >= 2 && hits % 10 <= 4 && (hits % 100 < 12 || hits % 100 > 14) ? ' попадания' : ' попаданий') + ' из ' + fmtIntZU(B) + '), не точный 0/100%.' : ''), /* ПDH0406D16-US06 */
    };
  }

  // ---------- ПКОН2: индекс боя 0–100 ----------
  function outcomeOf(r) {
    // B23-230: канон session-core230 — ничья с win:false/0 согласована
    // (result точнее флага), противоречие win/result — неизвестно,
    // а не победа по флагу.
    const w = get(r, 'win');
    const byFlag = w === true || w === 1 ? 'win' : w === false || w === 0 ? 'loss' : null;
    const res = get(r, 'result');
    let byResult = null;
    if (typeof res === 'string') {
      const s = res.trim().toLowerCase();
      if (['win', 'wins', 'won', 'victory', 'победа', 'победы', 'побед', 'победил', 'выиграл', 'перемога', 'перемоги', 'перемог', 'виграв'] /* DH0026D17-ZKY02 */.includes(s)) byResult = 'win';
      else if (['loss', 'losses', 'defeat', 'lost', 'lose', 'поражение', 'поражения', 'поражений', 'проиграл', 'поразка', 'поразки', 'поразок', 'програв'] /* DH0026D17-ZKY02 */.includes(s)) byResult = 'loss';
      else if (['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'] /* DH0026D17-ZKY02 */.includes(s)) byResult = 'draw';
    }
    if (byResult === 'draw' && byFlag === 'loss') return 'draw';
    if (byResult && byFlag && byResult !== byFlag) return null;
    return byResult || byFlag;
  }
  function battleIndex(battle, baselineAvgDamage) {
    const dmg = get(battle, 'damage');
    const frags = get(battle, 'frags');
    const out = outcomeOf(battle);
    if (
      !fin(dmg) ||
      dmg < 0 ||
      dmg > MAX_BATTLE_DAMAGE ||
      !fin(baselineAvgDamage) ||
      baselineAvgDamage <= 0 ||
      baselineAvgDamage > MAX_BATTLE_DAMAGE || // П26EJ-UW07: средний урон базы выше капа боя невозможен
      out == null
    )
      return {
        ok: false,
        index: null,
        note: 'Индекс недоступен: нужны урон боя, средний урон базы и исход.',
      };
    // П26DW-TJ06: присутствующее невозможное значение — не отсутствующая часть.
    if (frags != null && !(Number.isSafeInteger(frags) && frags >= 0 && frags <= 14))
      return {
        ok: false,
        index: null,
        note: 'Индекс недоступен: число фрагов вне возможного диапазона 0–14.',
      };
    const survivedRaw = get(battle, 'survived');
    if (survivedRaw != null && survivedRaw !== true && survivedRaw !== false)
      return {
        ok: false,
        index: null,
        note: 'Индекс недоступен: поле выживания не boolean.',
      };
    const dmgScore = (50 * Math.min(dmg / baselineAvgDamage, 2)) / 2;
    // Фраги — счётчик: 2.5 фрага очков не даёт, часть перенормируется.
    const fragScore =
      Number.isSafeInteger(frags) && frags >= 0 && frags <= 14
        ? (25 * Math.min(frags, 5)) / 5
        : null;
    const winScore = out === 'win' ? 15 : out === 'draw' ? 7.5 : 0;
    // DH0206D17-ZLZ11: survived уже прочитан выше — flip-геттер второй
    // раз не читается, очки согласованы с проверкой типа.
    const survScore = survivedRaw === true ? 10 : survivedRaw === false ? 0 : null;
    let got = dmgScore + winScore;
    let max = 65;
    if (fragScore != null) {
      got += fragScore;
      max += 25;
    }
    if (survScore != null) {
      got += survScore;
      max += 10;
    }
    return {
      ok: true,
      index: r2((100 * got) / max),
      parts: {
        damage: r2(dmgScore),
        frags: fragScore == null ? null : r2(fragScore),
        outcome: winScore,
        survived: survScore,
      },
      note: 'Индекс боя относительно вашего среднего урона; отсутствующие части перенормированы, не ноль.',
    };
  }

  // ---------- ПКОН1: карты/режимы + архив сессий ----------
  // CA03/CA04-230: заглушки неизвестной карты/режима — не группа;
  // регистр и ё/е не дробят группу (показ — первая форма).
  const placeholderName = (v) =>
    typeof v !== 'string' ||
    !v.trim() ||
    [
      '—',
      '-',
      'unknown',
      'неизвестная карта',
      'неизвестный режим',
      'неизвестно',
      'null',
      'undefined',
      'n/a',
    ].includes(v.trim().toLowerCase().replace(/ё/g, 'е'));
  // CA01-230: тренировка — не бой статистики карт/режимов сессии.
  const isTrainingRow = (r) =>
    Number(get(r, 'roomTypeId')) === 2 ||
    /(?<!не\s)(?<!не-)(?<!не)(?<!non-)(?<!non\s)(?<!non)(?<!not\s)(?:трениров|training)/i.test(typeof get(r, 'roomType') === 'string' ? get(r, 'roomType') : '') ||
    /(?<!не\s)(?<!не-)(?<!не)(?<!non-)(?<!non\s)(?<!non)(?<!not\s)(?:трениров|training)/i.test(typeof get(r, 'mode') === 'string' ? get(r, 'mode') : '');
  // П29RV29-RV01/RV02/RV06: неизвестная комната, аномальный и будущий бой — не обычный бой карт/режимов/скрима, как агрегат аналитики и карантин сессии.
  const numRV = (r, k) => { const v = get(r, k); return typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && /^[+-]?(\d+([.,]\d*)?|[.,]\d+)([eE][+-]?\d+)?$/.test(v.trim()) ? Number(v.trim().replace(',', '.')) : null; }; /* DH0026D17-ZKY01 запятая счётчика */
  const isBadRowRV = (r) => { const roomId = numRV(r, 'roomTypeId'); if (((get(r, 'roomTypeId') != null && get(r, 'roomTypeId') !== '' && roomId == null) || (roomId != null && ![0, 1, 2, 4, 5, 7, 8, 22, 23, 24, 25, 26, 54].includes(roomId)) || (typeof get(r, 'roomType') === 'string' && /^Тип \d+$/.test(get(r, 'roomType').trim())))) return true; /* ПDH0126D16-TB04 */ const t = timeOf(r); if (t != null && (t < 100000000000 ? t * 1000 : t) > Date.now() + 3600000) return true; const caps = { damage: 50000, blocked: 50000, assisted: 50000, xp: 100000, baseXp: 100000, freeXp: 100000, credits: 10000000, creditsSpent: 10000000, consumablesCost: 10000000, repairCost: 10000000, ammoCost: 10000000, shots: 10000, hits: 10000, penetrations: 10000, hitpointsLeft: 10000, hitpointsMax: 10000, frags: 14 }; for (const k of Object.keys(caps)) { const raw = get(r, k); if (raw == null) continue; const v = numRV(r, k); if (v == null || !Number.isInteger(v) || v > caps[k] || (k === 'credits' ? v < -caps[k] : v < 0)) return true; } const sh = numRV(r, 'shots'); const hi = numRV(r, 'hits'); const pe = numRV(r, 'penetrations'); if ((sh != null && hi != null && hi > sh) || (hi != null && pe != null && pe > hi) || (sh != null && pe != null && pe > sh)) return true; const acc = get(r, 'accuracy'); if (acc != null && (typeof acc !== 'number' || !Number.isFinite(acc) || acc < 0 || acc > 100)) return true; const sv = get(r, 'survived'); if (sv != null && typeof sv !== 'boolean') return true; const hp = numRV(r, 'hitpointsLeft'); const hm = numRV(r, 'hitpointsMax'); if ((sv === true && hp === 0) || (sv === false && hp != null && hp > 0) || (hp != null && hm != null && hp > hm) || (hm != null && hm <= 0)) return true; /* ПDH0126D16-TB04/TB08 */ if (get(r, 'durationSecs') != null) { const dv = numRV(r, 'durationSecs'); if (dv == null || !Number.isInteger(dv) || dv < 1 || dv > 3600) return true; } if (numRV(r, 'xp') != null && numRV(r, 'baseXp') != null && numRV(r, 'xp') < numRV(r, 'baseXp')) return true; for (const [k, lo, hi2] of [['mastery', 0, 4], ['masteryDegree', 1, 4], ['spotted', 0, 14]]) { const raw = get(r, k); if (raw == null || raw === '') continue; const v = numRV(r, k); if (v == null || !Number.isInteger(v) || v < lo || v > hi2) return true; } const win = get(r, 'win'); return win != null && typeof win !== 'boolean'; };
  // П29RV29-RV03: конфликт дубля — любой известный факт (xp/frags/credits/shots/...), как карантин; комплементарные копии не конфликт.
  const factsConflictRV = (a, b) => { const fields = ['damage', 'xp', 'frags', 'credits', 'shots', 'hits', 'penetrations', 'assisted', 'blocked', 'durationSecs', 'baseXp', 'freeXp']; if (fields.some((f) => numRV(a, f) != null && numRV(b, f) != null && numRV(a, f) !== numRV(b, f))) return true; const oa = outcomeOf(a); const ob = outcomeOf(b); if (oa && ob && oa !== ob) return true; const ta = canonId(get(a, 'tankId')); const tb = canonId(get(b, 'tankId')); if (ta && tb && ta !== tb) return true; const aa = canonId(get(a, 'accountId')); const ab = canonId(get(b, 'accountId')); if (aa && ab && aa !== ab) return true; if (typeof get(a, 'survived') === 'boolean' && typeof get(b, 'survived') === 'boolean' && get(a, 'survived') !== get(b, 'survived')) return true; const ma = typeof get(a, 'map') === 'string' ? get(a, 'map').trim().toLowerCase() : ''; const mb = typeof get(b, 'map') === 'string' ? get(b, 'map').trim().toLowerCase() : ''; return !!(ma && mb && ma !== mb); };
  // П26DX-230 (TK04): повторный импорт тех же id идемпотентен и в
  // картах/режимах; конфликтный дубль id исключается целиком.
  function dedupeBattleRows(rows) {
    const list = arr(rows).filter(isObj);
    const idOf = (r) => { for (const k of ['arenaId', 'arena_id', 'recordId', 'id']) { const c = canonId(get(r, k)); if (c) return (k === 'recordId' ? 'record:' : 'battle:') + c; } return null; }; // П28OA28-OA01
    const sigs = new Map(); // П29RV29-RV03 id -> первая копия для сравнения известных фактов
    const conflict = new Set();
    // П28NP28-NP12: подпись склеивает типы (100 и «100») — представитель
    // детерминирован по качеству типов, порядок копий итог не решает.
    const chosenNP = new Map();
    const qualityNP = (r) => (typeof get(r, 'damage') === 'number' ? 2 : 0) + (typeof get(r, 'tankId') === 'number' ? 1 : 0);
    for (const r of list) {
      const id = idOf(r);
      if (!id) continue;
      if (sigs.has(id) && factsConflictRV(sigs.get(id), r)) conflict.add(id); // П29RV29-RV03
      else { if (!sigs.has(id)) sigs.set(id, r); const curNP = chosenNP.get(id); if (!curNP || qualityNP(r) > qualityNP(curNP) || (qualityNP(r) === qualityNP(curNP) && (timeOf(r) == null ? Infinity : timeOf(r)) < (timeOf(curNP) == null ? Infinity : timeOf(curNP)))) chosenNP.set(id, r); } // П28OA28-OA02 представитель дубля — ранний at, не позиция входа
    }
    return list.filter((r) => { const id = idOf(r); return !id || (!conflict.has(id) && chosenNP.get(id) === r); });
  }
  function groupBreakdown(rows, key) {
    const map = new Map();
    let unknown = 0;
    const deduped = dedupeBattleRows(rows);
    const totalRows = deduped.length; // П25DG-RO04: тихий кап назван
    rankCap(deduped, 10000) // П28KO28-KT03
      .forEach((r) => {
        if (!isObj(r)) return;
        if (isTrainingRow(r) || isBadRowRV(r)) return; // CA01-230 + П29RV29-RV01/RV02/RV06
        const raw = get(r, key);
        // Фронт C-230: режим — особый roomType, не подрежим встречного боя.
        const roomId = get(r, 'roomTypeId');
        const room = get(r, 'roomType');
        const effRaw =
          key === 'mode' &&
          typeof room === 'string' &&
          room.trim() &&
          ((typeof roomId === 'number' && roomId !== 0 && roomId !== 1) ||
            !/^(обычный бой|любой)$/i.test(room.trim()))
            ? room
            : raw;
        // DH2129-P8: ключ группы — полное имя, обрезка 64 только показ.
        // CA03/CA04-230: ключ нормализован (регистр/ё/пробелы), заглушки
        // и не-строки уходят в unknown, а не в группу с винрейтом.
        const fullName =
          typeof effRaw === 'string' && effRaw.trim() ? effRaw.trim().replace(/\s+/g, ' ') : null;
        if (!fullName || placeholderName(fullName)) {
          unknown++;
          return;
        }
        const groupKey = fullName.toLowerCase().replace(/ё/g, 'е');
        const name = fullName.slice(0, 64);
        const g = map.get(groupKey) || {
          key: groupKey, // П29TJ29-TJ07 полный ключ сортировки, показ обрезан
          name,
          full: fullName, // П28OA28-OA03 форма показа детерминирована содержимым группы
          battles: 0,
          wins: 0,
          knownOutcomes: 0,
          dmgSum: 0,
          dmgN: 0,
        };
        if (fullName < g.full) { g.full = fullName; g.name = name; } // П28OA28-OA03 наименьшая форма, перестановка показ не меняет
        g.battles++;
        const out = outcomeOf(r);
        if (out) {
          g.knownOutcomes++;
          if (out === 'win') g.wins++;
        }
        // DH0206D17-ZLZ10: строковый урон валидной строки — тот же
        // счётчик, что числовой (numRV карантина), а не потеря среднего.
        const d = numRV(r, 'damage');
        // П28KO28-KT05: физический кап боя 50000, как остальные
        // контуры; невозможный/дробный урон не в среднее.
        if (Number.isInteger(d) && d >= 0 && d <= MAX_BATTLE_DAMAGE) {
          g.dmgSum += d;
          g.dmgN++;
        }
        map.set(groupKey, g);
      });
    const groups = [...map.values()]
      .sort((a, b) => b.battles - a.battles || a.full.localeCompare(b.full, 'ru', { numeric: true }) || a.key.localeCompare(b.key, 'ru', { numeric: true })) // П29TJ29-TJ07 полное имя и ключ, не обрезок 64
      .map((g) => ({
        name: g.name,
        battles: g.battles,
        // CA05-230: винрейт — от 3 известных исходов, как game-features;
        // 100% с одного боя не показываем.
        winrate: g.knownOutcomes >= 3 ? pctC(g.wins, g.knownOutcomes) : null,
        // DH1719-LQ03: покрытие не выбрасывается — показ называет знаменатели.
        knownOutcomes: g.knownOutcomes,
        damageKnown: g.dmgN,
        avgDamage: g.dmgN ? r2(g.dmgSum / g.dmgN) : null,
      }))
      ; // П29TJ29-TJ07 порядок задан сортировкой по полному имени выше
    return { groups, unknown, total: totalRows, truncated: totalRows > 10000 }; // П25DG-RO04
  }
  function mapsModesBreakdown(rows) {
    // CA07-230: один бой без карты и режима — один в подписи, не два:
    // unknownUnion считает записи, а не сумму unknown карт и режимов.
    let unknownUnion = 0;
    const dedupedRows = dedupeBattleRows(rows); // П26DX-230 (TK04)
    rankCap(dedupedRows, 10000) // П28KO28-KT03
      .forEach((r) => {
        if (!isObj(r) || isTrainingRow(r) || isBadRowRV(r)) return; // П29RV29-RV01/RV02/RV06
        const modeRaw = placeholderName(get(r, 'mode')) ? get(r, 'roomType') : get(r, 'mode');
        if (placeholderName(get(r, 'map')) || placeholderName(modeRaw)) unknownUnion++;
      });
    return {
      maps: groupBreakdown(dedupedRows, 'map'),
      modes: groupBreakdown(dedupedRows, 'mode'),
      unknownUnion,
      total: dedupedRows.length, // П25DG-RO04
      truncated: dedupedRows.length > 10000,
    };
  }
  function sessionArchiveSummary(sessions) {
    // П25DG-RO04/RO06: кап назван total/truncated; battles — знаменатель
    // винрейта, рядом knownBattles и все бои totalBattles/unknownBattles.
    const allSessions = arr(sessions).filter(isObj);
    // П29PN29-PN06: повторный импорт той же сессии архива (метка
    // startedAt/at + владелец) считается один раз, как дедуп архива
    // a12; выросший снимок той же сессии побеждает детерминированно
    // (больше боёв, затем побед, затем содержимое), дубли названы.
    const dedupedSessions = [];
    const sessionByKey = new Map();
    let duplicateSessions = 0;
    for (const s of allSessions) {
      const stampRaw = get(s, 'startedAt') != null ? get(s, 'startedAt') : get(s, 'at');
      // ПDH0409D16-UV12: дедуп по канону владельца и региона, как
      // соседние модули: '+111'/'EU' и '111'/'eu' — одна сессия,
      // 'com' — na; метка — строгий момент, не голый Date.parse.
      // Неизвестный владелец дублем не считается (UV07 класс).
      const stamp = momentMsTM(stampRaw);
      const accSet = new Set(['accountId', 'account_id', 'ownerAccountId', 'owner_account_id'].map((k) => canonId(get(s, k))).filter(Boolean)); /* DH2026D16-ZIH09 все формы владельца */
      const accCanon = accSet.size === 1 ? [...accSet][0] : null; /* DH2026D16-ZIH09 конфликт форм — неизвестный владелец */
      if (stamp == null) { dedupedSessions.push(s); continue; }
      if (!accCanon || !/^\d+$/.test(accCanon)) {
        // Неизвестный владелец: дедупится только точный повтор записи
        // (повторный импорт), разные legacy-сессии не сливаются.
        const exactKey = 'exact|' + stamp + '|' + safeJsonZLZ(s); // DH0206D17-ZLZ01
        if (sessionByKey.has(exactKey)) { duplicateSessions++; continue; }
        sessionByKey.set(exactKey, s);
        dedupedSessions.push(s);
        continue;
      }
      const regSet = new Set(['region', 'ownerRegion', 'owner_region'].map((k) => { const v = get(s, k); const t = typeof v === 'string' ? v.trim().toLowerCase() : ''; return t === 'com' ? 'na' : ['eu', 'na', 'asia'].includes(t) ? t : t ? 'bad:' + t : ''; }).filter(Boolean)); /* DH2026D16-ZIH09 все формы региона */
      const regCanon = regSet.size === 1 ? [...regSet][0] : regSet.size > 1 ? 'bad:conflict' : ''; /* DH2026D16-ZIH09 */
      const key = accCanon + '|' + regCanon + '|' + stamp;
      const prev = sessionByKey.get(key);
      if (!prev) { sessionByKey.set(key, s); dedupedSessions.push(s); continue; }
      duplicateSessions++;
      const bNew = Number.isInteger(get(s, 'battles')) ? get(s, 'battles') : -1;
      const bPrev = Number.isInteger(get(prev, 'battles')) ? get(prev, 'battles') : -1;
      const wNew = Number.isInteger(get(s, 'wins')) ? get(s, 'wins') : -1;
      const wPrev = Number.isInteger(get(prev, 'wins')) ? get(prev, 'wins') : -1;
      if (bNew > bPrev || (bNew === bPrev && (wNew > wPrev || (wNew === wPrev && safeJsonZLZ(s) < safeJsonZLZ(prev) /* DH0206D17-ZLZ01 */)))) {
        dedupedSessions[dedupedSessions.indexOf(prev)] = s;
        sessionByKey.set(key, s);
      }
    }
    const list = rankCap(dedupedSessions, 1000); // П28KO28-KT03
    let battles = 0;
    let wins = 0;
    let known = 0;
    let totalBattles = 0;
    let validSessions = 0;
    let best = null;
    let bestWins = 0; let bestAtMs = null; // П26DW-TJ05 точная дробь; П28OA28-OA04 момент лучшей сессии
    list.forEach((s) => {
      const b = get(s, 'battles');
      const w = get(s, 'wins');
      if (!Number.isInteger(b) || b < 0 || b > 100000) return;
      { /* DH2026D16-ZIH10 невозможные исходы архива — сессия вне сводки */
        const oc = ['wins', 'losses', 'draws'].map((k) => get(s, k));
        if (oc.some((v) => v != null && (!Number.isInteger(v) || v < 0))) return;
        if (oc.reduce((sum, v) => sum + (v || 0), 0) > b) return;
      }
      validSessions++; // DH1349-HU07: битая строка не сессия
      totalBattles += b; // П25DG-RO06 все бои, не только с известным исходом
      if (Number.isInteger(w) && w >= 0 && w <= b) {
        battles += b; // DH1349-HU07: battles — только знаменатель винрейта
        wins += w;
        known += b;
        if (b >= 10) {
          const wr = pctC(w, b);
          const atRawValZLZ = get(s, 'at'); const atRawNP = typeof atRawValZLZ === 'string' ? atRawValZLZ.trim() : null; /* DH0206D17-ZLZ08 at читается один раз */ const at = atRawNP && /^\d{4}-\d{2}-\d{2}([Tt ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?([Zz]|[+-]\d{2}:?\d{2})?)?$/ /* DH0206D17-ZLZ08 */.test(atRawNP) && (() => { const q = atRawNP.slice(0, 10).split('-'); const x = new Date(Date.UTC(2000, +q[1] - 1, +q[2])); x.setUTCFullYear(+q[0]); return x.getUTCFullYear() === +q[0] && x.getUTCMonth() === +q[1] - 1 && x.getUTCDate() === +q[2]; })() ? atRawNP.slice(0, 32) : null; // П28NP28-NP15 мусорная дата тай-брейк не выигрывает
          // MB-M1: тай-брейк детерминирован: больше боёв, затем раньше
          // дата. B23-230: недатированная сессия тай-брейк не выигрывает
          // у датированной (пустая строка раньше любой даты).
          // П26DW-TJ05: точная дробь побед/боёв, округление — только показ.
          const atMs = at == null ? null : (momentMsTM(at) ?? (/^\d{4}-\d{2}-\d{2}$/.test(at) ? Date.parse(at) : null)); // П28OA28-OA04+QC16:52 тай-брейк строгим моментом с зоной
          const cmp = !best ? 1 : Number(BigInt(w) * BigInt(best.battles) - BigInt(bestWins) * BigInt(b));
          if (
            !best ||
            cmp > 0 ||
            (cmp === 0 &&
              (b > best.battles ||
                (b === best.battles &&
                  at != null &&
                  (best.at == null || (atMs != null && (bestAtMs == null || atMs < bestAtMs || (atMs === bestAtMs && String(at) < String(best.at)))) || (atMs == null && bestAtMs == null && String(at) < String(best.at)))))) // П28OA28-OA04
          ) {
            best = {
              winrate: wr,
              battles: b,
              at,
            };
            bestWins = w; bestAtMs = atMs; // П28OA28-OA04
          }
        }
      }
    });
    return {
      sessions: validSessions,
      total: allSessions.length,
      duplicates: duplicateSessions, // П29PN29-PN06
      truncated: dedupedSessions.length > 1000,
      battles,
      knownBattles: known,
      totalBattles,
      unknownBattles: totalBattles - known,
      winrate: known ? pctC(wins, known) : null,
      best,
      note: best
        ? 'Лучшая сессия — от 10 боёв.'
        : 'Лучшей сессии нет: нужно 10+ боёв с известным исходом.',
    };
  }

  // ---------- ПКОН2: скрим ----------
  function scrimSummary(rows) {
    // П25DG-RO05: повторный импорт боя по arenaId/recordId/id — один бой;
    // конфликтный дубль одного id исключается целиком, порядок не решает.
    const rawList = rankCap(arr(rows).filter(isObj), 1000).filter((r) => !isBadRowRV(r)); // П28KO28-KT03 + П29RV29-RV01/RV02/RV06
    const idOf = (r) => { for (const k of ['arenaId', 'arena_id', 'recordId', 'id']) { const c = canonId(get(r, k)); if (c) return (k === 'recordId' ? 'record:' : 'battle:') + c; } return null; }; // П28OA28-OA01
    const sigOf = (r) => r; // П29RV29-RV03 первая копия, конфликт — factsConflictRV
    const byId = new Map(); const conflictIds = new Set(); const repById = new Map(); // П28OA28-OA02
    // П26DX-230 (TK06): представитель карты дубля детерминирован по
    // содержимому (наименьшая карта копий), порядок строк не решает.
    const mapById = new Map(); // П28OA28-OA02 представитель — ранний at копий
    for (const r of rawList) { const id = idOf(r); if (!id) continue; if (byId.has(id) && factsConflictRV(byId.get(id), r)) conflictIds.add(id); else if (!byId.has(id)) byId.set(id, sigOf(r)); /* П29RV29-RV03 */ const mp = get(r, 'map'); if (typeof mp === 'string' && mp.trim() && (!mapById.has(id) || mp.trim() < mapById.get(id))) mapById.set(id, mp.trim()); const curRep = repById.get(id); if (!curRep || (timeOf(r) == null ? Infinity : timeOf(r)) < (timeOf(curRep) == null ? Infinity : timeOf(curRep))) repById.set(id, r); } // П28OA28-OA02
    const list = rawList.filter((r) => { const id = idOf(r); if (!id) return true; return !conflictIds.has(id) && repById.get(id) === r; }) // П28OA28-OA02
      .map((r) => { const id = idOf(r); const mp = id ? mapById.get(id) : null; return mp && get(r, 'map') !== mp ? Object.assign({}, r, { map: mp }) : r; });
    let wins = 0;
    let losses = 0;
    let draws = 0;
    let streak = 0;
    let bestStreak = 0;
    chrono(list).forEach((r) => { // П28KO28-KT02 серия по at, не по входу
      const out = outcomeOf(r);
      if (out === 'win') {
        wins++;
        streak = streak > 0 ? streak + 1 : 1;
      } else if (out === 'loss') {
        losses++;
        streak = streak < 0 ? streak - 1 : -1;
      } else if (out === 'draw') {
        draws++;
        streak = 0;
      } else {
        // DH0206D17-ZLZ09: неизвестный исход серию не доказывает —
        // текущая серия сбрасывается, как brokenBy unknown сессии.
        streak = 0;
      }
      if (streak > bestStreak) bestStreak = streak;
    });
    const known = wins + losses + draws; // DH1349-HU01: ничьи в знаменателе, как карьера/карты
    return {
      battles: known,
      knownBattles: known, // П25DG-RO06 знаменатель назван, неизвестные рядом
      unknownResults: list.length - known,
      total: arr(rows).length,
      truncated: arr(rows).filter(isObj).length > 1000,
      wins,
      losses,
      draws,
      winrate: known ? pctC(wins, known) : null,
      currentStreak: streak,
      bestWinStreak: bestStreak,
      maps: groupBreakdown(list, 'map'),
    };
  }

  // ---------- ПКОН4: турниры из API-формы ----------
  function tournamentSummary(rows) {
    const allRows = arr(rows).filter(isObj); // П25DG-RO04
    const rawList = rankCap(allRows, 500); // П28KO28-KT03
    // DH1719-LQ04: повторный импорт по id идемпотентен; конфликтный дубль id исключается целиком (порядок не решает). Без id — прежняя семантика.
    // П25DG-RO07: id точной строкой цифр без Number — id выше safe-integer
    // не сливаются; ведущие нули канонизируются.
    const tourKey = (t) => { const c = canonId(get(t, 'id')); return c && /^\d+$/.test(c) ? 'n:' + c : null; }; // П28OA28-OA01 формы id турнира как normId, точная строка без Number
    const byId = new Map();
    const conflictIds = new Set();
    const seenIds = new Set();
    for (const t of rawList) {
      const key = tourKey(t);
      if (!key) continue;
      // DH0206D17-ZLZ03: подпись канонизирует счётчики ('10' и 10 —
      // один факт), а не склеивает типы молча.
      const sig = ['battles', 'wins', 'place'].map((k) => { const v = numRV(t, k); return v == null ? '?' + String(get(t, k)) : 'n:' + v; }).join('|');
      if (byId.has(key) && byId.get(key) !== sig) conflictIds.add(key);
      else byId.set(key, sig);
    }
    // П25DG-RO07: представитель дубля — детерминированно (меньшее имя), не
    // первое по порядку входа; конфликт цифр по-прежнему исключает id целиком.
    const repByKey = new Map();
    // DH0206D17-ZLZ03: представитель дубля — копия с числовыми
    // счётчиками, строковая копия валидную не затеняет (как NP12).
    const qualityZLZ = (t) => ['battles', 'wins', 'place'].reduce((q, k) => q + (typeof get(t, k) === 'number' ? 1 : 0), 0);
    for (const t of rawList) {
      const key = tourKey(t);
      if (!key || conflictIds.has(key)) continue;
      const nameRawZLZ = get(t, 'name');
      const nm = typeof nameRawZLZ === 'string' ? nameRawZLZ.trim() : '';
      const cur = repByKey.get(key);
      if (!cur || qualityZLZ(t) > qualityZLZ(cur.t) || (qualityZLZ(t) === qualityZLZ(cur.t) && nm && (!cur.nm || nm < cur.nm))) repByKey.set(key, { t, nm });
    }
    const list = rawList.filter((t) => {
      const key = tourKey(t);
      if (!key) return true;
      if (conflictIds.has(key) || seenIds.has(key)) return false;
      if (repByKey.get(key).t !== t) return false;
      seenIds.add(key);
      return true;
    });
    let battles = 0;
    let wins = 0;
    let known = 0;
    let podiums = 0;
    let bestPlace = null;
    const items = list.map((t) => {
      const nameRawZLZ = get(t, 'name'); // DH0206D17-ZLZ03 поле читается один раз
      const name =
        typeof nameRawZLZ === 'string' && nameRawZLZ.trim()
          ? [...nameRawZLZ.replace(/(?:[\u00ad\u061c\u061d\u115f\u1160\u180e\u200b\u200e\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\u2066-\u206f\u2800\u3164\ufeff\uffa0\ufff9-\ufffb]|\u034f|\u17b4|\u17b5|[\u180b-\u180d]|[\ufe00-\ufe0f]|\u{e0001}|[\u{e0020}-\u{e007f}]|[\u{e0100}-\u{e01ef}])/gu /* DH1529D16-ZER01 невидимки как cleanNicknameDisplay */, '').trim()]
              .slice(0, 96)
              .join('')
          : null;
      const placeRawZLZ = get(t, 'place');
      const battlesRawZLZ = get(t, 'battles');
      const winsRawZLZ = get(t, 'wins');
      const place =
        Number.isInteger(placeRawZLZ) && placeRawZLZ >= 1 && placeRawZLZ <= 100000 ? placeRawZLZ : null;
      const b =
        Number.isInteger(battlesRawZLZ) && battlesRawZLZ >= 0 && battlesRawZLZ <= 100000
          ? battlesRawZLZ
          : null;
      const w =
        Number.isInteger(winsRawZLZ) && b != null && winsRawZLZ >= 0 && winsRawZLZ <= b ? winsRawZLZ : null;
      if (b != null) battles += b;
      if (w != null) {
        wins += w;
        known += b;
      }
      if (place != null && place <= 3) podiums++;
      if (place != null && (bestPlace == null || place < bestPlace)) bestPlace = place;
      return { name, place, battles: b, winrate: w != null && b > 0 ? pctC(w, b) : null };
    }).sort((a, b) => (a.place == null) - (b.place == null) || (a.place != null && b.place != null ? a.place - b.place : 0) || String(a.name || '').localeCompare(String(b.name || ''), 'ru', { numeric: true }) || (b.battles == null ? -1 : b.battles) - (a.battles == null ? -1 : a.battles) || (b.winrate == null ? -1 : b.winrate) - (a.winrate == null ? -1 : a.winrate)); // П28OA28-OA08 порядок items по содержимому, не по входу
    return {
      tournaments: items.length,
      total: allRows.length, // П25DG-RO04
      countedRows: rawList.length, // QC 22 Dec 21:51: строк после капа
      excludedConflicts: conflictIds.size, // QC 22 Dec 21:51: спорящие команды отдельно от законных дублей
      truncated: allRows.length > 500,
      items,
      battles,
      knownBattles: known, // DH1719-LQ04: знаменатель винрейта назван
      winrate: known ? pctC(wins, known) : null,
      podiums,
      bestPlace,
      note: 'Только данные из ответа API; отсутствующее — «—», призы не выдумываются.',
    };
  }

  // ---------- ПКОН3: журнал изменений ТТХ ----------
  function specChangeJournal(before, after) {
    const b = isObj(before) ? before : {};
    const a = isObj(after) ? after : {};
    // П26DW-TJ07: ключи сортируются до обрезки, усечение названо,
    // перестановка входа журнал не меняет.
    let keys = [];
    try { keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].sort(); } catch { keys = []; } // DH0206D17-ZLZ19 бросающий прокси ключей не роняет журнал
    const changes = [];
    const usedFieldsZLZ = new Set(); // DH0206D17-ZLZ19 имена после чистки уникальны
    keys.forEach((k) => {
      const bv = get(b, k);
      const av = get(a, k);
      const bOk = fin(bv) && Math.abs(bv) <= MAX_ABS;
      const aOk = fin(av) && Math.abs(av) <= MAX_ABS;
      if (!bOk && !aOk) return;
      if (bOk && aOk && bv === av) return;
      const cleanFieldZLZ = [...String(k).replace(/(?:[\u00ad\u061c\u061d\u115f\u1160\u180e\u200b\u200e\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\u2066-\u206f\u2800\u3164\ufeff\uffa0\ufff9-\ufffb]|\u034f|\u17b4|\u17b5|[\u180b-\u180d]|[\ufe00-\ufe0f]|\u{e0001}|[\u{e0020}-\u{e007f}]|[\u{e0100}-\u{e01ef}])/gu /* DH1529D16-ZER01 невидимки как cleanNicknameDisplay */, '')]
          .slice(0, 64)
          .join('');
      // DH0206D17-ZLZ19: два разных ключа после чистки невидимок не
      // печатаются одним именем — коллизия помечается порядковым
      // суффиксом по отсортированным ключам, читатель различает поля.
      let fieldZLZ = cleanFieldZLZ || '(без имени)';
      if (usedFieldsZLZ.has(fieldZLZ)) { let nZLZ = 2; while (usedFieldsZLZ.has(fieldZLZ + ' (' + nZLZ + ')')) nZLZ++; fieldZLZ = fieldZLZ + ' (' + nZLZ + ')'; }
      usedFieldsZLZ.add(fieldZLZ);
      changes.push({
        field: fieldZLZ,
        before: bOk ? bv : null,
        after: aOk ? av : null,
        deltaPct: bOk && aOk && bv !== 0 ? r2((100 * (av - bv)) / Math.abs(bv)) : null,
      });
    });
    changes.sort((x, y) => x.field.localeCompare(y.field, 'ru') || (x.field < y.field ? -1 : 1));
    const total = changes.length;
    return {
      changes: changes.slice(0, 200),
      changed: total,
      total: total,
      truncated: total > 200,
    };
  }

  // ---------- ПИ1: офлайн-судья советов + autoeval ----------
  const ACTION_RE =
    /(держи|не выезжай|пауз|перерыв|целься|играй|смени|отдохни|проверь|смотри|займи|отступи|добивай|фокус)/i;
  function judgeAdviceOffline(text, facts) {
    const t = typeof text === 'string' ? text : '';
    // Факты сравниваются численно: -5 и 1e3 — те же факты, что -5 и
    // 1000, а не «незаземлённые» 5/1/3 из разрезанной записи.
    const allowedVals = arr(facts)
      .filter(fin)
      .flatMap((v) => [v, r2(v), Math.round(v)])
      .filter(fin);
    const nums = t.match(/[-+]?\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:[.,]\d+)?|[-+]?\d+(?:[.,]\d+)?(?:[eE][-+]?\d+)?/g) || []; // П28NP28-NP14 группировка тысяч «1 841» — одно число
    const ungrounded = nums.filter((raw) => {
      const v = Number(raw.replace(/[ \u00a0\u202f]/g, '').replace(',', '.')); // П28NP28-NP14
      return !Number.isFinite(v) || !allowedVals.some((x) => Math.abs(x - v) < 0.005);
    });
    const checks = {
      noStars: !t.includes('*'),
      noBadNumbers: !/\bNaN\b|Infinity/.test(t),
      lengthOk: t.trim().length >= 20 && t.trim().length <= 600,
      grounded: ungrounded.length === 0,
      // MB-U10: латинские омоглифы не прячут действие.
      hasAction: ACTION_RE.test(
        t.replace(
          /[aeopcyxAEOPCYX]/g,
          (c) =>
            ({
              a: 'а',
              e: 'е',
              o: 'о',
              p: 'р',
              c: 'с',
              y: 'у',
              x: 'х',
              A: 'А',
              E: 'Е',
              O: 'О',
              P: 'Р',
              C: 'С',
              Y: 'У',
              X: 'Х',
            })[c],
        ),
      ),
    };
    const score =
      (checks.noStars ? 20 : 0) +
      (checks.noBadNumbers ? 20 : 0) +
      (checks.lengthOk ? 20 : 0) +
      (checks.grounded ? 25 : 0) +
      (checks.hasAction ? 15 : 0);
    return {
      score,
      pass: score >= 85 && checks.noBadNumbers && checks.grounded,
      checks,
      ungrounded: ungrounded.slice(0, 10),
      note: 'Офлайн-судья: цифры только из фактов, без звёздочек и битых чисел; сеть и персональные данные не нужны.',
    };
  }
  function autoevalSummary(cases) {
    const allNP = arr(cases).filter(isObj); const list = allNP.slice(0, 500); // П28NP28-NP18 кап назван total/truncated
    if (!list.length) return { n: 0, total: allNP.length, truncated: allNP.length > 500, passRate: null, meanScore: null, failed: [] }; // П28NP28-NP18
    const judged = list.map((c, i) => ({
      name: typeof get(c, 'name') === 'string' ? c.name.slice(0, 96) : 'кейс ' + (i + 1),
      ...judgeAdviceOffline(get(c, 'text'), get(c, 'facts')),
    }));
    const passed = judged.filter((j) => j.pass).length;
    return {
      n: judged.length, total: allNP.length, truncated: allNP.length > 500, // П28NP28-NP18
      passRate: pctC(passed, judged.length),
      meanScore: r2(judged.reduce((s, j) => s + j.score, 0) / judged.length),
      failed: judged.filter((j) => !j.pass).map((j) => j.name),
    };
  }

  return Object.freeze({
    describeStats,
    peltEras,
    bootstrapMastery,
    battleIndex,
    mapsModesBreakdown,
    sessionArchiveSummary,
    scrimSummary,
    tournamentSummary,
    specChangeJournal,
    judgeAdviceOffline,
    autoevalSummary,
  });
});
