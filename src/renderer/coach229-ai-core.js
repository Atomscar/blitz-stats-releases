// coach229-ai-core.js — 2.3.0, распил renderer/coach229.js (1217
// строк) ради ratchet ≤600: точный кэш ИИ (exact-match) и прогноз
// Platt+Brier вынесены дословно, без изменения поведения. UMD как
// родитель: в браузере грузится ПОСЛЕ coach229-core.js и ПЕРЕД
// coach229.js (root.Coach229AiCore), в Node родитель требует его
// сам и реэкспортирует прежний API Coach229 (===); строгие хелперы
// и normResults берутся из coach229-core.js, своих копий нет.
((root, factory) => {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(require('./coach229-core.js'));
  else root.Coach229AiCore = factory(root.Coach229Core);
})(typeof self !== 'undefined' ? self : this, (Core) => {
  const { num, clamp, safeGet, r2, normResults } = Core;
  // ---------- точный кэш ИИ (exact-match, без fuzzy) ----------
  // Стабильная сериализация без коллизий: NaN != null, разные Date
  // различаются, undefined != отсутствие ключа, цикл не бросает.
  function stableStringify(root) {
    // HZ19/20: итеративно (глубина 50k без RangeError), Symbol-ключи и
    // доп. props массива различаются, Error.cause цикл не бросает.
    const parts = [];
    const path = new Set();
    const stack = [{ v: root }];
    const lit = (x) => ({ s: x });
    const valItem = (o, k) => {
      try {
        return { v: o[k] };
      } catch {
        return lit('#getter-error');
      }
    };
    // П29SX29-SX06: ключи с одинаковой меткой (два Symbol('x')) сортируются
    // по значению, а не по порядку вставки; компаратор даёт 0 при равенстве.
    // Ранг мелкий (без рекурсии в значение): примитивы точно, объекты —
    // конструктор и имена собственных ключей; равный ранг = равный вывод.
    const keyLabelSX = (k) =>
      typeof k === 'symbol' ? '#Symbol(' + String(k.description || '') + ')' : String(k);
    const keyRankSX = (o, k) => {
      let v;
      try {
        v = o[k];
      } catch {
        return '#getter-error';
      }
      if (v === undefined) return '#undefined';
      if (typeof v === 'number')
        return Number.isNaN(v) ? '#NaN' : Object.is(v, -0) ? '#-0' : '#' + JSON.stringify(v);
      if (typeof v === 'bigint') return '#bigint:' + String(v);
      if (typeof v === 'function' || typeof v === 'symbol') {
        try {
          return '#' + typeof v + ':' + JSON.stringify(String(v));
        } catch {
          return '#' + typeof v;
        }
      }
      if (v === null || typeof v !== 'object') return JSON.stringify(v);
      if (v instanceof Date) {
        const tm = v.getTime();
        return '#Date:' + (Number.isNaN(tm) ? 'invalid' : v.toISOString());
      }
      if (v instanceof RegExp) return '#RegExp:' + JSON.stringify(v.source) + '/' + v.flags;
      let names = [];
      try {
        names = Reflect.ownKeys(v).map(keyLabelSX).sort();
      } catch {
        names = [];
      }
      return '#obj:' + (v.constructor?.name || 'Object') + ':' + names.join(',');
    };
    const keyCmpSX = (o) => (a, b) => {
      const la = keyLabelSX(a);
      const lb = keyLabelSX(b);
      if (la !== lb) return la < lb ? -1 : 1;
      const ra = keyRankSX(o, a);
      const rb = keyRankSX(o, b);
      return ra < rb ? -1 : ra > rb ? 1 : 0;
    };
    while (stack.length) {
      const item = stack.pop();
      if (item.s !== undefined) {
        parts.push(item.s);
        continue;
      }
      if (item.exit) {
        path.delete(item.exit);
        continue;
      }
      const v = item.v;
      if (v === undefined) {
        parts.push('#undefined');
        continue;
      }
      if (typeof v === 'number') {
        parts.push(
          Number.isNaN(v)
            ? '#NaN'
            : !Number.isFinite(v)
              ? '#' + String(v)
              : Object.is(v, -0)
                ? '#-0'
                : JSON.stringify(v),
        );
        continue;
      }
      if (typeof v === 'bigint') {
        parts.push('#bigint:' + String(v));
        continue;
      }
      if (typeof v === 'function' || typeof v === 'symbol') {
        // LF02: разные функции не коллидируют; источник различает тела.
        let src = '';
        try {
          src = String(v);
        } catch {
          src = typeof v;
        }
        parts.push('#' + typeof v + ':' + JSON.stringify(src));
        continue;
      }
      if (v === null || typeof v !== 'object') {
        parts.push(JSON.stringify(v));
        continue;
      }
      if (v instanceof Date) {
        let t;
        try {
          t = v.getTime();
        } catch {
          t = NaN;
        }
        parts.push('#Date:' + (Number.isNaN(t) ? 'invalid' : v.toISOString()));
        continue;
      }
      if (v instanceof RegExp) {
        parts.push('#RegExp:' + JSON.stringify(v.source) + '/' + v.flags + '@' + v.lastIndex);
        continue;
      }
      if (
        v instanceof ArrayBuffer ||
        (typeof SharedArrayBuffer !== 'undefined' && v instanceof SharedArrayBuffer)
      ) {
        parts.push('#ArrayBuffer:' + v.byteLength + ':' + Array.from(new Uint8Array(v)).join(','));
        continue;
      }
      if (path.has(v)) {
        parts.push('#cycle');
        continue;
      }
      path.add(v);
      const seq = [];
      if (v instanceof Error) {
        const nm = safeGet(v, 'name');
        const msg = safeGet(v, 'message');
        seq.push(
          lit(
            '#Error:' +
              JSON.stringify(typeof nm === 'string' ? nm : 'Error') +
              ':' +
              JSON.stringify(typeof msg === 'string' ? msg : ''),
          ),
        );
        const cause = safeGet(v, 'cause');
        if (cause !== undefined) seq.push(lit(':'), { v: cause });
        // LF02: собственные props Error (code и т.п.) различают ключ.
        let ekeys = [];
        try {
          ekeys = Reflect.ownKeys(v).filter(
            (k) => !['name', 'message', 'stack', 'cause'].includes(k),
          );
        } catch {
          ekeys = [];
        }
        ekeys
          .sort(keyCmpSX(v)) // П29SX29-SX06
          .forEach((k) => {
            seq.push(
              lit(
                ';' +
                  (typeof k === 'symbol'
                    ? '#Symbol(' + String(k.description || '') + ')'
                    : JSON.stringify(k)) +
                  ':',
              ),
              valItem(v, k),
            );
          });
      } else if (v instanceof Map) {
        seq.push(lit('#Map['));
        let first = true;
        for (const e of v.entries()) {
          if (!first) seq.push(lit(','));
          first = false;
          seq.push({ v: e[0] }, lit('=>'), { v: e[1] });
        }
        seq.push(lit(']'));
      } else if (v instanceof Set) {
        seq.push(lit('#Set['));
        let first = true;
        for (const x of v.values()) {
          if (!first) seq.push(lit(','));
          first = false;
          seq.push({ v: x });
        }
        seq.push(lit(']'));
      } else if (ArrayBuffer.isView(v)) {
        const bytes =
          v instanceof DataView ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : v;
        seq.push(lit('#' + v.constructor.name + '['));
        for (let i = 0; i < bytes.length; i++) {
          if (i) seq.push(lit(','));
          seq.push({ v: bytes[i] });
        }
        seq.push(lit(']'));
      } else if (Array.isArray(v)) {
        seq.push(lit('['));
        for (let i = 0; i < v.length; i++) {
          if (i) seq.push(lit(','));
          seq.push(Object.hasOwn(v, i) ? valItem(v, i) : lit('#hole'));
        }
        let extra = [];
        try {
          extra = Reflect.ownKeys(v).filter(
            (k) =>
              k !== 'length' &&
              !(typeof k === 'string' && /^\d+$/.test(k) && +k < v.length && String(+k) === k),
          );
        } catch {
          extra = [];
        }
        if (extra.length) {
          seq.push(lit(';#extra:'));
          extra
            .sort(keyCmpSX(v)) // П29SX29-SX06
            .forEach((k, i) => {
              if (i) seq.push(lit(','));
              seq.push(
                lit(
                  (typeof k === 'symbol'
                    ? '#Symbol(' + String(k.description || '') + ')'
                    : JSON.stringify(k)) + ':',
                ),
                valItem(v, k),
              );
            });
        }
        seq.push(lit(']'));
      } else {
        const proto = Object.getPrototypeOf(v);
        const plain = proto === Object.prototype || proto === null;
        let keys = [];
        try {
          keys = Reflect.ownKeys(v);
        } catch {
          keys = [];
        }
        const strKeys = keys.filter((k) => typeof k === 'string').sort();
        const symKeys = keys.filter((k) => typeof k === 'symbol').sort(keyCmpSX(v)); // П29SX29-SX06
        seq.push(lit((plain ? '' : '#Class:' + (v.constructor?.name || 'Object')) + '{'));
        strKeys.forEach((k, i) => {
          if (i) seq.push(lit(','));
          seq.push(lit(JSON.stringify(k) + ':'), valItem(v, k));
        });
        symKeys.forEach((k, i) => {
          if (strKeys.length || i) seq.push(lit(','));
          seq.push(lit('#Symbol(' + String(k.description || '') + '):'), valItem(v, k));
        });
        seq.push(lit('}'));
      }
      stack.push({ exit: v });
      for (let i = seq.length - 1; i >= 0; i--) stack.push(seq[i]);
    }
    return parts.join('');
  }
  function cacheKey(parts) {
    return stableStringify(parts);
  }
  // GV08: кэш хранит/отдаёт копии — мутация снаружи не отравляет ответ.
  function cloneCacheValue(v, seen) {
    if (!v || typeof v !== 'object') return v;
    // HZ21: Promise не клонируется в пустой объект без internal slots.
    if (typeof safeGet(v, 'then') === 'function') return v;
    // LF03: WeakMap/WeakSet/WeakRef нельзя клонировать без internal slots.
    if (
      v instanceof WeakMap ||
      v instanceof WeakSet ||
      (typeof WeakRef !== 'undefined' && v instanceof WeakRef)
    )
      return v;
    const map = seen || new WeakMap();
    if (map.has(v)) return map.get(v);
    if (v instanceof Date) return new Date(v.getTime());
    if (v instanceof RegExp) {
      const r = new RegExp(v.source, v.flags);
      r.lastIndex = v.lastIndex;
      return r;
    }
    if (v instanceof ArrayBuffer) return v.slice(0);
    if (ArrayBuffer.isView(v))
      return v instanceof DataView
        ? new DataView(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength))
        : new v.constructor(v);
    const out =
      v instanceof Map
        ? new Map()
        : v instanceof Set
          ? new Set()
          : Array.isArray(v)
            ? []
            : Object.create(Object.getPrototypeOf(v));
    map.set(v, out);
    if (v instanceof Map)
      // LF04: ключ Map сохраняет тождество, клонируется только значение.
      for (const [k, val] of v) out.set(k, cloneCacheValue(val, map));
    else if (v instanceof Set) for (const val of v) out.add(cloneCacheValue(val, map));
    else
      for (const k of Reflect.ownKeys(v)) {
        if (Array.isArray(v) && k === 'length') continue;
        try {
          const d = Object.getOwnPropertyDescriptor(v, k);
          Object.defineProperty(out, k, {
            value: cloneCacheValue(d && 'value' in d ? d.value : v[k], map),
            enumerable: !d || d.enumerable,
            writable: true,
            configurable: true,
          });
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
      }
    if (Object.isFrozen(v)) Object.freeze(out); // HZ21 frozen остаётся frozen
    return out;
  }
  function createExactCache(opts) {
    const o = opts || {};
    // max:0 — честный ноль (кэш выключен), а не молчаливые 100.
    const max = num(o.max) == null ? 100 : clamp(Math.floor(o.max), 0, 1000);
    const ttl = num(o.ttlMs) == null ? 24 * 3600 * 1000 : Math.max(0, o.ttlMs);
    const map = new Map();
    let hits = 0,
      misses = 0;
    return {
      get(key, nowMs) {
        const e = map.get(key);
        if (!e) {
          misses++;
          return null;
        }
        const now = num(nowMs) == null ? Date.now() : nowMs;
        // ПEY6-230 (EY08): запись из будущего не живёт до at+ttl.
        if (e.at > now + 60000 || now - e.at > ttl) {
          map.delete(key);
          misses++;
          return null;
        }
        map.delete(key);
        map.set(key, e);
        hits++;
        return cloneCacheValue(e.value);
      },
      set(key, value, nowMs) {
        // CQ13: set(null) uniewaznia stary wpis.
        if (value == null || value === '') {
          map.delete(key);
          return false;
        }
        if (max === 0) return false;
        map.delete(key);
        // Без nowMs — реальное время: запись не протухает мгновенно.
        map.set(key, {
          value: cloneCacheValue(value),
          at: num(nowMs) == null ? Date.now() : nowMs,
        });
        while (map.size > max) map.delete(map.keys().next().value);
        return true;
      },
      stats() {
        return {
          size: map.size,
          hits,
          misses,
          hitRate: hits + misses ? r2(hits / (hits + misses)) : null,
        };
      },
      clear() {
        map.clear();
      },
    };
  }

  // ---------- прогноз: Platt + Brier, честно ----------
  const sigmoid = (z) => 1 / (1 + Math.exp(-clamp(z, -30, 30)));
  // Регуляризация к identity (a=1, b=0): score уже вероятность (сжатый
  // винрейт), без априора узкая обучающая полоса даёт дикий наклон и
  // инверсию (горячая сессия -> 0%). Лямбда — сила априора в «боях».
  const PLATT_PRIOR = 4;
  function fitPlattModel(ps) {
    let a = 1,
      b = 0;
    for (let iter = 0; iter < 100; iter++) {
      let ga = PLATT_PRIOR * (a - 1),
        gb = PLATT_PRIOR * b,
        haa = PLATT_PRIOR + 1e-3,
        hab = 0,
        hbb = PLATT_PRIOR + 1e-3;
      for (const p of ps) {
        const z = Math.log(p.x / (1 - p.x));
        const q = sigmoid(a * z + b),
          d = q - p.y,
          w = Math.max(q * (1 - q), 1e-9);
        ga += d * z;
        gb += d;
        haa += w * z * z;
        hab += w * z;
        hbb += w;
      }
      const det = haa * hbb - hab * hab;
      if (Math.abs(det) < 1e-12) break;
      const da = (ga * hbb - gb * hab) / det,
        db = (gb * haa - ga * hab) / det;
      a -= da;
      b -= db;
      if (Math.abs(da) < 1e-8 && Math.abs(db) < 1e-8) break;
    }
    return { a, b };
  }
  // pairs: [{score:0..1, outcome:0|1}] — прошлые прогнозы и факты,
  // хронологически (holdout — хвост, как будущее относительно прошлого).
  function fitPlatt(pairs) {
    const ps = (Array.isArray(pairs) ? pairs : [])
      // LF05: score — вероятность 0..1; проценты (62/-5) отбрасываются.
      .filter(
        (p) =>
          p &&
          num(p.score) != null &&
          p.score >= 0 &&
          p.score <= 1 &&
          (p.outcome === 0 || p.outcome === 1),
      )
      .map((p) => ({ x: clamp(p.score, 0.001, 0.999), y: p.outcome }));
    const wins = ps.filter((p) => p.y === 1).length;
    if (ps.length < 30 || wins === 0 || wins === ps.length)
      return {
        ok: false,
        n: ps.length,
        reason:
          'Мало своих боёв для калибровки прогноза (нужно 30+ с победами и поражениями) — процент не выдумываем.',
      };
    // HZ22: без spread на 300k пар (RangeError стека).
    let bandLo = Infinity;
    let bandHi = -Infinity;
    for (const p of ps) {
      if (p.x < bandLo) bandLo = p.x;
      if (p.x > bandHi) bandHi = p.x;
    }
    const { a, b } = fitPlattModel(ps);
    if (!(a > 0))
      return {
        ok: false,
        n: ps.length,
        a: r2(a),
        b: r2(b),
        reason:
          'Калибровка по прошлым боям не даёт честного сигнала (наклон не положительный) — процент не показываем, а не инвертируем.',
      };
    // Вне обучающей полосы не экстраполируем: score зажимается в полосу,
    // итог дополнительно ограничен 5-95% (100%/0% не обещаем никогда).
    const predictWith = (model, score) => {
      const v = num(score);
      if (v == null || v < 0 || v > 1) return null;
      const x = clamp(clamp(v, bandLo, bandHi), 0.001, 0.999);
      return clamp(sigmoid(model.a * Math.log(x / (1 - x)) + model.b), 0.05, 0.95);
    };
    const predict = (score) => predictWith({ a, b }, score);
    const brierOf = (model, set) =>
      set.reduce((s, p) => s + (predictWith(model, p.x) - p.y) ** 2, 0) / set.length;
    const base = wins / ps.length;
    // Brier/skill — только out-of-sample: модель на первых 70%, оценка на
    // хвосте. In-sample цифра честности не добавляет и в UI не идёт.
    const holdN = Math.max(10, Math.floor(ps.length * 0.3));
    const train = ps.slice(0, ps.length - holdN);
    const hold = ps.slice(ps.length - holdN);
    const trainWins = train.filter((p) => p.y === 1).length;
    let brierOos = null,
      brierBaseOos = null;
    if (train.length >= 10 && trainWins > 0 && trainWins < train.length) {
      const trainModel = fitPlattModel(train);
      if (trainModel.a > 0) {
        brierOos = brierOf(trainModel, hold);
        const trainBase = trainWins / train.length;
        brierBaseOos = hold.reduce((s, p) => s + (trainBase - p.y) ** 2, 0) / hold.length;
      }
    }
    const bins = [0, 0, 0, 0, 0].map((_, i) => ({
      from: i * 20,
      to: i * 20 + 20,
      n: 0,
      pred: 0,
      fact: 0,
    }));
    for (const p of ps) {
      const q = predict(p.x);
      const bin = bins[Math.min(4, Math.floor(q * 5))];
      bin.n++;
      bin.pred += q;
      bin.fact += p.y;
    }
    const round4 = (v) => (v == null ? null : Math.round(v * 10000) / 10000);
    const trainPct = Math.round(((ps.length - hold.length) / ps.length) * 100);
    return {
      ok: true,
      n: ps.length,
      a: r2(a),
      b: r2(b),
      band: [bandLo, bandHi],
      baseRate: r2(base),
      oos: brierOos != null,
      holdoutN: brierOos != null ? hold.length : 0,
      brierOos: round4(brierOos),
      brierBaseOos: round4(brierBaseOos),
      brierHoldout: round4(brierOos),
      // brier/brierBase/skill для UI — те же out-of-sample значения.
      brier: round4(brierOos),
      brierBase: round4(brierBaseOos),
      brierInSample: round4(brierOf({ a, b }, ps)),
      skill: brierOos != null && brierBaseOos > 0 ? r2(1 - brierOos / brierBaseOos) : null,
      bins: bins
        .filter((x) => x.n)
        .map((x) => ({
          from: x.from,
          to: x.to,
          n: x.n,
          predPct: Math.round((x.pred / x.n) * 100),
          factPct: Math.round((x.fact / x.n) * 100),
        })),
      predictPct(score) {
        const q = predict(score);
        return q == null ? null : Math.round(q * 100);
      },
      // Подпись качества — только при посчитанной вневыборочной
      // оценке: без неё сравнение с базовым не предлагается.
      note:
        brierOos != null
          ? 'Прогноз калиброван Platt по вашим прошлым боям и ограничен 5-95%; Brier посчитан out-of-sample (модель на первых ' +
            trainPct +
            '% боёв, оценка на остальных): ниже базового — прогноз лучше среднего, выше — не лучше. Это оценка, не гарантия.'
          : 'Прогноз калиброван Platt по вашим прошлым боям и ограничен 5-95%; качество прогноза вне обучающей ленты не проверялось — вневыборочной оценки нет. Это оценка, не гарантия.',
    };
  }
  // Walk-forward пары из ленты боёв: score = винрейт до боя со сжатием к 50%.
  function walkForwardPairs(results) {
    // DH1404-HZ03: ничьи исключены из обучающих пар и score.
    const rs = normResults(results).filter((r) => r.win !== null);
    const pairs = [];
    let w = 0;
    rs.forEach((r, i) => {
      if (i >= 5) pairs.push({ score: (w + 5) / (i + 10), outcome: r.win ? 1 : 0 });
      if (r.win) w++;
    });
    return pairs;
  }
  return {
    stableStringify,
    cacheKey,
    createExactCache,
    fitPlatt,
    walkForwardPairs,
  };
});
