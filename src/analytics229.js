// analytics229.js — 2.2.9 п.66–68: байесовская усадка, Glicko-2, CUSUM.
// Чистые функции на ленте боёв; trend.js реэкспортирует API.
// Общие строгие хелперы и п.66–68 — analytics-core229.js (распил
// порция 12): в браузере грузится перед этим файлом, в Node
// подключается require ниже; bayesShrinkRate/glicko2/cusumWinShift
// реэкспортируются отсюда прежним API (===).
((root, factory) => {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(require('./analytics-core229.js'));
  else root.Analytics229 = factory(root.AnalyticsCore229);
})(typeof self !== 'undefined' ? self : this, (Core) => {
  const {
    safeGet,
    GETTER_THROW,
    safeGetStrict,
    safeIndex,
    rowOutcome,
    strictNum,
    battleIdKey,
    parseDateStrict,
    bayesShrinkRate,
    glicko2,
    cusumWinShift,
    hasDuplicateJsonKeys,
  } = Core;
  function cleanNums(a) {
    if (!Array.isArray(a)) return null;
    // JN01-JN05-230: кап ДО скана — 200k getter-элементов не читаются
    // ради отказа (mannKendall проверял длину уже после cleanNums).
    if (a.length > 100000) return null;
    const o = [];
    for (let i = 0; i < a.length; i++) {
      const v = safeIndex(a, i);
      const n = v === GETTER_THROW ? null : strictNum(v);
      if (n == null) return null;
      o.push(n);
    }
    return o;
  }
  function bhFdr(pvals, q) {
    const p = cleanNums(pvals);
    const qq = q == null ? 0.05 : strictNum(q);
    if (!p || !p.length || qq == null || qq <= 0 || qq >= 1 || p.some((x) => x < 0 || x > 1))
      return null; // DH1404D16-ZDT05 пустой набор гипотез — null, не «успех»
    const idx = p.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
    let k = -1;
    idx.forEach(([v], r) => {
      if (v <= ((r + 1) / p.length) * qq) k = r;
    });
    const rej = new Array(p.length).fill(false);
    for (let r = 0; r <= k; r++) rej[idx[r][1]] = true;
    return { reject: rej, threshold: k < 0 ? null : idx[k][0], q: qq };
  }
  function conformalInterval(residuals, pred, alpha) {
    const r = cleanNums(residuals);
    const pr = strictNum(pred);
    const al = alpha == null ? 0.1 : strictNum(alpha);
    if (!r || r.length < 10 || pr == null || al == null || al <= 0 || al >= 1) return null;
    const s = r.map(Math.abs).sort((a, b) => a - b);
    const rank = Math.ceil((s.length + 1) * (1 - al));
    if (rank > s.length) return null; // запрошенное покрытие недостижимо при этом n
    const half = s[rank - 1];
    if (!Number.isFinite(pr - half) || !Number.isFinite(pr + half)) return null;
    return {
      lo: pr - half,
      hi: pr + half,
      half: half,
      n: r.length,
      alpha: al,
      coverage: rank / (s.length + 1),
    };
  }
  // ППЕРФ230: Mann-Kendall/Theil-Sen — O(n^2) пар. При n=1000 это
  const MK_MAX_POINTS = 200;
  const MK_MAX_INPUT = 100000;
  function mannKendallTheilSen(series) {
    const all = cleanNums(series);
    if (!all || all.length < 3 || all.length > MK_MAX_INPUT) return null;
    let x = all;
    let idx = null;
    if (all.length > MK_MAX_POINTS) {
      x = [];
      idx = [];
      for (let k = 0; k < MK_MAX_POINTS; k++) {
        const i = Math.round((k * (all.length - 1)) / (MK_MAX_POINTS - 1));
        idx.push(i);
        x.push(all[i]);
      }
    }
    let s = 0;
    const n = x.length;
    // Float64Array + нативная сортировка: без push и компаратора на
    const slopes = new Float64Array((n * (n - 1)) / 2);
    let si = 0;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        s += Math.sign(x[j] - x[i]);
        slopes[si++] = (x[j] - x[i]) / ((idx ? idx[j] : j) - (idx ? idx[i] : i));
      }
    slopes.sort();
    const m = slopes.length;
    const slope = m % 2 ? slopes[(m - 1) / 2] : (slopes[m / 2 - 1] + slopes[m / 2]) / 2;
    const tieCounts = {};
    for (const v of x) tieCounts[v] = (tieCounts[v] || 0) + 1;
    const tieTerm = Object.values(tieCounts).reduce((acc, t) => acc + t * (t - 1) * (2 * t + 5), 0);
    const varS = (n * (n - 1) * (2 * n + 5) - tieTerm) / 18;
    const z = s === 0 ? 0 : (s - Math.sign(s)) / Math.sqrt(varS);
    if (!Number.isFinite(slope) || !Number.isFinite(z)) return null;
    return {
      s: s,
      z: z,
      slope: slope,
      direction:
        slope > 0 || (slope === 0 && s > 0)
          ? 'up'
          : slope < 0 || (slope === 0 && s < 0)
            ? 'down'
            : 'flat',
      n: all.length,
      sampledN: n,
      downsampled: !!idx,
      sampleNote: idx
        ? 'Оценка по ' +
          n.toLocaleString('ru-RU') +
          ' равномерно выбранным точкам из ' +
          all.length.toLocaleString('ru-RU')
        : null /* DH0906D16-ZU04 */,
    };
  }
  function kaplanMeier(events) {
    if (!Array.isArray(events) || !events.length || events.length > 100000) return null; // IK26
    const rows = [];
    for (let ei = 0; ei < events.length; ei++) {
      const e = safeIndex(events, ei);
      if (!e || e === GETTER_THROW) return null;
      const t = strictNum(safeGet(e, 't')); // DI03: getter — null, не throw
      const died = safeGet(e, 'died');
      if (t == null || t < 0 || typeof died !== 'boolean') return null;
      rows.push({ t: t, died: died });
    }
    rows.sort((a, b) => a.t - b.t);
    let surv = 1;
    const curve = [];
    let i = 0;
    while (i < rows.length) {
      const t = rows[i].t;
      const atRisk = rows.length - i;
      let deaths = 0;
      let j = i;
      while (j < rows.length && rows[j].t === t) {
        if (rows[j].died) deaths++;
        j++;
      }
      if (deaths) surv *= 1 - deaths / atRisk;
      curve.push({ t: t, survival: surv, atRisk: atRisk, deaths: deaths });
      i = j;
    }
    return { curve: curve, median: curve.find((c) => c.survival <= 0.5)?.t ?? null };
  }
  function sprtTilt(results, opts) {
    if (!Array.isArray(results) || results.length > 100000) return null; // HM20-230
    const o = opts || {};
    const p0Raw = safeGetStrict(o, 'p0');
    const p1Raw = safeGetStrict(o, 'p1');
    const alphaRaw = safeGetStrict(o, 'alpha');
    const betaRaw = safeGetStrict(o, 'beta');
    const nowRaw = safeGetStrict(o, 'now'); // П28MY28-MY01: как CUSUM
    if ([p0Raw, p1Raw, alphaRaw, betaRaw, nowRaw].includes(GETTER_THROW)) return null;
    const nowNum = nowRaw != null ? strictNum(nowRaw) : null;
    const nowMs =
      nowNum != null && nowNum > 0 ? (nowNum < 100000000000 ? nowNum * 1000 : nowNum) : Date.now();
    const p0 = p0Raw == null ? 0.55 : strictNum(p0Raw);
    const p1 = p1Raw == null ? 0.4 : strictNum(p1Raw);
    const alpha = alphaRaw == null ? 0.05 : strictNum(alphaRaw);
    const beta = betaRaw == null ? 0.1 : strictNum(betaRaw);
    // ПАГ6-230: alpha+beta>=1 — вырожденные границы (upper<0):
    if (
      [p0, p1, alpha, beta].some((v) => v == null || v <= 0 || v >= 1) ||
      p1 >= p0 ||
      alpha + beta >= 1
    )
      return null;
    const upper = Math.log((1 - beta) / alpha);
    const lower = Math.log(beta / (1 - alpha));
    let llr = 0;
    let n = 0;
    let decided = null;
    const seenBattleIds = new Set();
    // FU02: лента newest-first с ts хронологически обратна массиву:
    const INVALID_TS = Symbol('invalid-ts');
    const tsOfRow = (r) => {
      if (!r || typeof r !== 'object') return null;
      for (const k of ['ts', 'at', 'date']) {
        const v = safeGetStrict(r, k);
        if (v === GETTER_THROW) return GETTER_THROW;
        if (v == null || (typeof v === 'string' && !v.trim())) continue;
        // HM14-230: строгая ISO-дата как cusum: 2026-02-31 не катится
        let t = strictNum(v);
        if (t == null && typeof v === 'string' && /^\d+(\.\d+)?$/.test(v.trim()))
          t = Number(v.trim()); // П28MY28-MY03 паритет CUSUM
        if (t == null && typeof v === 'string') t = parseDateStrict(v);
        if (t == null || t <= 0) return INVALID_TS;
        const ms = t < 100000000000 ? t * 1000 : t;
        // П28MY28-MY01: бой из далёкого будущего — карантин, как CUSUM
        // (допуск на рассинхрон часов сутки), не решение о тильте.
        return ms > nowMs + 86400000 ? INVALID_TS : ms;
      }
      return null;
    };
    const ordered = [];
    const stamps = [];
    for (let i = 0; i < results.length; i++) {
      const r = safeIndex(results, i);
      if (r === GETTER_THROW) return null;
      const st = tsOfRow(r);
      if (st === GETTER_THROW) return null;
      if (st === INVALID_TS) continue; // карантин строки с битой датой
      ordered.push(r);
      stamps.push(st);
    }
    if (ordered.length > 1 && stamps.every((t) => t != null)) {
      ordered
        .map((r, i) => [r, stamps[i], i])
        .sort((a, b) => a[1] - b[1] || a[2] - b[2])
        .forEach(([r], i) => {
          ordered[i] = r;
        });
    } else if (ordered.length > 1) {
      const known = stamps.filter((t) => t != null);
      const desc =
        known.length > 1 &&
        known.every((t, i) => i === 0 || t <= known[i - 1]) &&
        known.some((t, i) => i > 0 && t < known[i - 1]);
      if (desc) ordered.reverse();
    }
    // П26DX-230 (TK05): конфликтный дубль id исключается целиком.
    const conflictBattleIds = new Set();
    {
      const byId = new Map();
      for (const r of ordered) {
        const k = battleIdKey(r);
        if (k == null || k === GETTER_THROW) continue;
        const oc0 = rowOutcome(r);
        if (oc0 !== 0 && oc0 !== 0.5 && oc0 !== 1) continue; // DH1404D16-ZDT03 ничья — исход конфликта, как в CUSUM
        if (byId.has(k) && byId.get(k) !== oc0) conflictBattleIds.add(k);
        else byId.set(k, oc0);
      }
    }
    for (let i = 0; i < ordered.length; i++) {
      const r = ordered[i];
      // DI02: бросающий getter строки — null целиком, не throw и не пропуск.
      const oc = rowOutcome(r); // HM11-230: win:1 vs loss — карантин
      if (oc === GETTER_THROW) return null;
      const x = oc === 0 || oc === 1 ? oc : null; // ничья пропускается
      if (x == null) continue;
      // EL11-230: дубли arenaId/id не раздувают SPRT.
      const idKey = battleIdKey(r);
      if (idKey === GETTER_THROW) return null;
      if (idKey != null && conflictBattleIds.has(idKey)) continue;
      if (idKey != null) {
        if (seenBattleIds.has(idKey)) continue;
        seenBattleIds.add(idKey);
      }
      n++;
      llr += x ? Math.log(p1 / p0) : Math.log((1 - p1) / (1 - p0));
      // ПАГ6-230: первое пересечение границы — решение и его индекс,
      // FC18: index — порядковый номер учтённого боя (как cusum).
      if (!decided && llr >= upper) decided = { decision: 'tilt', index: n - 1, llr: llr };
      else if (!decided && llr <= lower) decided = { decision: 'ok', index: n - 1, llr: llr };
    }
    if (decided)
      return {
        decision: decided.decision,
        index: decided.index,
        n: n,
        llr: llr,
        llrAtDecision: decided.llr,
      };
    return { decision: 'continue', index: null, n: n, llr: llr };
  }
  function madAnomalies(series, threshold) {
    const x = cleanNums(series);
    const th = threshold == null ? 3.5 : strictNum(threshold);
    if (!x || x.length < 5 || th == null || th <= 0) return null;
    const med = (a) => {
      const s = [...a].sort((p, q) => p - q);
      const m = s.length;
      return m % 2 ? s[(m - 1) / 2] : s[m / 2 - 1] / 2 + s[m / 2] / 2; // CM16 без overflow
    };
    const median = med(x);
    const mad = med(x.map((v) => Math.abs(v - median)));
    const scale = mad === 0 ? x.reduce((acc, v) => acc + Math.abs(v - median), 0) / x.length : mad;
    if (!Number.isFinite(scale) || !Number.isFinite(median)) return null;
    if (scale === 0) return { median: median, mad: 0, anomalies: [] };
    const anomalies = [];
    // ПАГ6-230: при mad=0 fallback meanAD маскирует одиночный выброс
    const thEff = mad === 0 ? Math.min(th, 0.6745 * x.length * 0.9) : th;
    x.forEach((v, i) => {
      const z = (0.6745 * (v - median)) / scale;
      const material = mad !== 0 || Math.abs(v - median) >= 0.5 * Math.max(Math.abs(median), 1); // DH1404D16-ZDT06 абсолютный пол материальности и при нулевой медиане
      if (material && Math.abs(z) > thEff) anomalies.push({ index: i, value: v, z: z });
    });
    return { median: median, mad: mad, anomalies: anomalies };
  }

  function radarPercentiles(values, refs) {
    // IK24-230: пустой/числовой/массивный вход — null, не {}-«успех».
    const badRadar = !values || !refs || typeof values !== 'object' || typeof refs !== 'object';
    if (badRadar || Array.isArray(values) || Array.isArray(refs)) return null;
    // CM17: null-proto выход — __proto__/constructor/prototype
    // собственные ключи, прототип не загрязняется и ключ не теряется.
    const out = Object.create(null);
    let valueKeys;
    try {
      valueKeys = Object.keys(values); // FC17: Proxy ownKeys — null
    } catch {
      return null;
    }
    for (const k of valueKeys) {
      const v = strictNum(safeGet(values, k));
      const r = cleanNums(safeGet(refs, k));
      // IK25-230: n=1 — не перцентиль (null); CM17: n=2 считается.
      if (v == null || !r || r.length < 2) return null;
      out[k] = (r.filter((x) => x <= v).length / r.length) * 100;
    }
    return valueKeys.length ? out : null; // IK24-230
  }
  function hexbinCounts(points, size) {
    if (!Array.isArray(points) || points.length > 100000) return null; // IK26-230
    const s = size == null ? 1 : strictNum(size);
    if (s == null || s <= 0) return null;
    const map = new Map();
    for (let pi = 0; pi < points.length; pi++) {
      const p = safeIndex(points, pi);
      if (!p || p === GETTER_THROW) return null;
      const x = strictNum(safeGet(p, 'x')); // DI04: getter — null, не throw
      const y = strictNum(safeGet(p, 'y'));
      if (x == null || y == null) return null;
      // DH1404D16-ZDT07: ближайший центр гекса поиском по соседним кандидатам.
      const col0 = Math.round(x / (s * 1.5));
      const row0 = Math.round(y / (s * 1.732));
      if (!Number.isFinite(col0) || !Number.isFinite(row0)) return null;
      let col = col0;
      let row = row0;
      let bestD = Infinity;
      for (let c = col0 - 2; c <= col0 + 2; c++)
        for (let r = row0 - 2; r <= row0 + 2; r++) {
          const dx = x - c * s * 1.5;
          const dy = y - (r * s * 1.732 + (c % 2 !== 0 ? s * 0.866 : 0));
          const d = dx * dx + dy * dy;
          if (d < bestD - 1e-12) {
            bestD = d;
            col = c;
            row = r;
          }
        }
      const key = col + ',' + row;
      map.set(key, (map.get(key) || 0) + 1);
    }
    return [...map.entries()]
      .map(([k, count]) => {
        const [col, row] = k.split(',').map(Number);
        return { col: col, row: row, count: count };
      })
      .sort((a, b) => b.count - a.count || a.col - b.col || a.row - b.row); // CM19
  }
  function spreadsheetXml(rows) {
    if (!Array.isArray(rows)) return null;
    try {
      return spreadsheetXmlInner(rows); // FC17: бросающий toString ячейки
    } catch {
      return null;
    }
  }
  function spreadsheetXmlInner(rows) {
    const esc = (v) =>
      Array.from(String(v == null ? '' : v))
        .filter((ch) => {
          const code = ch.codePointAt(0);
          // DI05: только валидные XML 1.0 символы: U+FFFE/U+FFFF и
          return (
            code === 9 ||
            code === 10 ||
            code === 13 ||
            (code >= 32 &&
              code <= 0xd7ff &&
              code !== 127 &&
              !(code >= 128 && code <= 159) && // RZ02 sweep C1
              !(code >= 0x202a && code <= 0x202e) &&
              !(code >= 0x2060 && code <= 0x2064) &&
              !(code >= 0x2066 && code <= 0x206f) &&
              code !== 0x200e &&
              code !== 0x200f &&
              code !== 0x61c) ||
            (code >= 0xe000 && code <= 0xfffd) ||
            (code >= 0x10000 && code <= 0x10ffff)
          );
        })
        .join('')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
        .replace(/`/g, '&#96;'); // RZ02 sweep + фаза32: полный набор esc
    // HM17-230: капы экспорта — 1MB ячейка/безразмерная таблица не
    if (rows.length > 5000) return null;
    let body = '';
    for (let ri = 0; ri < rows.length; ri++) {
      const r = safeIndex(rows, ri);
      if (!Array.isArray(r) || r.length > 64) return null;
      const cells = [];
      for (let ci = 0; ci < r.length; ci++) {
        const c = safeIndex(r, ci);
        if (c === GETTER_THROW) return null;
        if (typeof c === 'string' && c.length > 10000) return null;
        cells.push(c);
      }
      body +=
        '<Row>' +
        cells
          .map((c) => {
            const n = typeof c === 'number' && Number.isFinite(c);
            // ПDH0826D16-ZH04 формульная строковая ячейка нейтрализуется
            // апострофом, как csvCell: невидимки/пробелы перед формулой
            // её не прячут, таблицы их срезают.
            const raw = n ? c : String(c == null ? '' : c);
            const guarded =
              !n &&
              // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие перед формулой проверяются намеренно
              /^(?:[\s\u0000-\u001f\u007f-\u009f\ufeff\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\u115f\u1160\u2800\u3164\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5|\u{E0001}|[\u{E0020}-\u{E007F}]|[\u{E0100}-\u{E01EF}])*[=+\-@|%\uff1d\uff0b\uff0d\uff20\uff5c\uff05\u2212]/u.test(
                raw,
              )
                ? "'" + raw
                : raw;
            return (
              '<Cell><Data ss:Type="' +
              (n ? 'Number' : 'String') +
              '">' +
              esc(guarded) +
              '</Data></Cell>'
            );
          })
          .join('') +
        '</Row>';
      // JB16-230: суммарный бюджет выхода ~10 МБ, не только капы ячеек.
      if (body.length > 9999000) return null;
    }
    return (
      '<?xml version="1.0" encoding="UTF-8"?>\n<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Blitz Stats"><Table>' +
      body +
      '</Table></Worksheet></Workbook>'
    );
  }
  // ПФАЗ230: JSON.parse('{"a":1e999}') даёт Infinity — невозможное
  const JSON_TOO_DEEP = Symbol('json-too-deep');
  // JN06-230: бюджет узлов — 200k ключей не принимаются целиком и не
  // санитизируются до конца: сверх 100k узлов честный null.
  function sanitizeJsonValue(v, depth, budget) {
    if (budget.nodes-- <= 0) return JSON_TOO_DEEP;
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (!v || typeof v !== 'object') return v;
    // EL14-230: глубина сверх капа — null целиком, не тихий null ветки.
    if (depth > 100) return JSON_TOO_DEEP;
    if (Array.isArray(v)) {
      const arr = [];
      for (const x of v) {
        const child = sanitizeJsonValue(x, depth + 1, budget);
        if (child === JSON_TOO_DEEP) return JSON_TOO_DEEP;
        arr.push(child);
      }
      return arr;
    }
    const out = {};
    for (const k of Object.keys(v)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      const child = sanitizeJsonValue(v[k], depth + 1, budget);
      if (child === JSON_TOO_DEEP) return JSON_TOO_DEEP;
      out[k] = child;
    }
    return out;
  }
  // EL14-230: int вне safe-integer теряет точность в JSON.parse — null.
  function hasUnsafeIntLiteral(text) {
    let inStr = false;
    let esc = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') {
        inStr = true;
        continue;
      }
      if (c === '-' || (c >= '0' && c <= '9')) {
        // HM16-230: sticky-regex вместо slice(i) на каждое число —
        // копирование было квадратичным на длинном JSON.
        const numRe = /-?(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?/y;
        numRe.lastIndex = i;
        const m = numRe.exec(text);
        if (m) {
          // FU01: 9007199254740993e0 / .0 — то же unsafe целое, что и
          // без суффикса: JSON.parse молча округляет до ...992.
          // Считаем точное значение десятичной записи через BigInt.
          const digits = (m[1] + (m[2] || '')).replace(/^0+/, '');
          // 1e999 -> Infinity: sanitize честно занулит поле, не весь JSON.
          if (digits && Number.isFinite(Number(m[0]))) {
            const exp = m[3] ? Number(m[3]) : 0;
            const scale = exp - (m[2] || '').length;
            let intDigits = null;
            if (scale >= 0) {
              if (digits.length + scale > 16) return true;
              intDigits = digits + '0'.repeat(scale);
            } else if (-scale < digits.length) {
              // DH1404D16-ZDT10: целая часть вне safe-integer — отказ
              // независимо от дробного хвоста, округление не молчит.
              const cut = digits.length + scale;
              intDigits = digits.slice(0, cut);
            }
            if (intDigits && (intDigits.length > 16 || BigInt(intDigits) > 9007199254740991n))
              return true;
          }
          i += m[0].length - 1;
        }
      }
    }
    return false;
  }
  function jsonRepairLite(text) {
    if (typeof text !== 'string') return null;
    if (hasUnsafeIntLiteral(text)) return null;
    if (hasDuplicateJsonKeys(text)) return null; // DH1404D16-ZDT09
    try {
      const parsed = sanitizeJsonValue(JSON.parse(text), 0, { nodes: 100000 });
      return parsed === JSON_TOO_DEEP ? null : parsed;
    } catch (_e) {
      /* битый JSON — честный null ниже, не выдумка */ if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(_e);
    }
    // Сканируем вне строк: скобки/запятые внутри строк не трогаем.
    let out = '';
    const stack = [];
    let inStr = false;
    let esc = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inStr) {
        out += c;
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') {
        inStr = true;
        out += c;
        continue;
      }
      if (c === '{' || c === '[') stack.push(c);
      if (c === '}' || c === ']') stack.pop();
      if (c === ',') {
        let j = i + 1;
        while (j < text.length && /\s/.test(text[j])) j++;
        // JB08-230: запятая в конце EOF — та же висячая, что перед }/].
        if (j >= text.length || text[j] === '}' || text[j] === ']') continue;
      }
      out += c;
    }
    let t = out.trim();
    while (stack.length) t += stack.pop() === '[' ? ']' : '}';
    try {
      const parsed = sanitizeJsonValue(JSON.parse(t), 0, { nodes: 100000 });
      return parsed === JSON_TOO_DEEP ? null : parsed;
    } catch (_e) {
      return null;
    }
  }
  return Object.freeze({
    bayesShrinkRate,
    glicko2,
    cusumWinShift,
    bhFdr,
    conformalInterval,
    mannKendallTheilSen,
    kaplanMeier,
    sprtTilt,
    madAnomalies,
    radarPercentiles,
    hexbinCounts,
    spreadsheetXml,
    jsonRepairLite,
  });
});
