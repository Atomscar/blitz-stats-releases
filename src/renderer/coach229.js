// Blitz Stats 2.2.9: ИИ-тренер (события сессии), точный кэш ИИ,
// прогноз Platt+Brier, виджет DIP/click-through/палитры/пресеты,
// план 3D-попапа. Чистый модуль без DOM и сети.
// Честность: прогноз — только калибровка на своих прошлых боях,
// при малой выборке null, а не выдуманный процент. three.js не
// тащим: зависимости и glTF-моделей в приложении нет, попап честно
// остаётся на своём canvas-растеризаторе tank3d-model.js.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Coach229 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  // Строгая цифра: null/''/true/[] — не ноль и не единица, а «нет данных».
  // Числовая строка из настроек ('1.5') цифрой остаётся.
  const num = (v) => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v === 'string' && v.trim() !== '') {
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const r2 = (v) => Math.round(v * 100) / 100;
  // ПК5-230: формы чисел (1 бой, 2 боя, 5 боёв), не хардкод «боёв».
  const pluralRu = (n, one, few, many) => {
    n = Math.abs(Math.round(Number(n) || 0));
    const a = n % 100,
      b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  };

  // ---------- события сессии ----------
  // results: [{win:bool|result:'win'|'loss', damage, survived?, tank?, ts?}].
  // Ничья (result:'draw'), неизвестный результат и запись без исхода —
  // НЕ поражение: такие бои исключаются, а не считаются в минус.
  // Запись ленты, у которой поле tank прочитано из источника и отсутствует
  // (tank: undefined при наличии ключа), — неполная: исход не выдумываем.
  // Честный «танк неизвестен, исход известен» — tank: null.
  // Порядок — по ts/at, а не по порядку импорта, если время есть.
  function resultTs(r) {
    // ПBB-230: unix-секунды (1.7e9) нормализуем в мс, как tsOf
    // реплеев; иначе победа в секундах сортировалась раньше
    // поражений в миллисекундах и тренер врал про серию.
    const normTs = (t) => (t != null && t > 0 && t < 100000000000 ? t * 1000 : t);
    const ts = num(r.ts);
    if (ts != null) return normTs(ts);
    if (typeof r.at === 'string') {
      const parsed = Date.parse(r.at);
      if (Number.isFinite(parsed)) return parsed;
    }
    return normTs(num(r.at));
  }
  function normResults(results) {
    if (!Array.isArray(results)) return [];
    const out = [];
    results.forEach((r, idx) => {
      if (!r || typeof r !== 'object') return;
      if ('tank' in r && r.tank === undefined) return;
      let win = null;
      if (r.result === 'win') win = true;
      else if (r.result === 'loss') win = false;
      else if (r.result != null)
        return; // draw / мусор — не поражение
      else if (typeof r.win === 'boolean') win = r.win;
      else return; // исход неизвестен
      const dmg = num(r.damage);
      out.push({
        win,
        damage: dmg != null && dmg >= 0 ? dmg : null,
        survived: typeof r.survived === 'boolean' ? r.survived : null,
        tank: typeof r.tank === 'string' && r.tank ? r.tank : null,
        ts: resultTs(r),
        _i: idx,
      });
    });
    if (out.some((r) => r.ts != null))
      out.sort(
        (a, b) =>
          (a.ts == null ? Infinity : a.ts) - (b.ts == null ? Infinity : b.ts) || a._i - b._i,
      );
    return out.map((r) => ({
      win: r.win,
      damage: r.damage,
      survived: r.survived,
      tank: r.tank,
      ts: r.ts,
    }));
  }
  // Текущий score той же величины, что обучающие пары walkForwardPairs:
  // сжатый к 50% винрейт (wins+5)/(battles+10). UI обязан подавать в
  // predictPct именно его, а не сырой винрейт сессии (train/serve skew).
  function currentScore(results) {
    const rs = normResults(results);
    if (!rs.length) return null;
    return (rs.filter((r) => r.win).length + 5) / (rs.length + 10);
  }
  // Точный тест Фишера (двусторонний) для таблицы 2x2: тренд 5v5 без
  // значимости — шум, а не событие.
  function fisherP(a, b, c, d) {
    const logChoose = (n, k) => {
      if (k < 0 || k > n) return -Infinity;
      let s = 0;
      for (let i = 1; i <= k; i++) s += Math.log(n - k + i) - Math.log(i);
      return s;
    };
    const row1 = a + b,
      col1 = a + c,
      n = a + b + c + d;
    const prob = (x) =>
      Math.exp(logChoose(col1, x) + logChoose(n - col1, row1 - x) - logChoose(n, row1));
    const pObs = prob(a);
    let p = 0;
    for (let x = Math.max(0, row1 - (n - col1)); x <= Math.min(row1, col1); x++)
      if (prob(x) <= pObs * (1 + 1e-9)) p += prob(x);
    return Math.min(1, p);
  }
  function sessionEvents(results, career) {
    const rs = normResults(results);
    const events = [];
    if (!rs.length)
      return {
        events,
        battles: 0,
        streak: null,
        winrate: null,
        avgDamage: null,
        note: 'События появятся после первого боя сессии.',
      };
    let streak = 1;
    for (let i = rs.length - 2; i >= 0 && rs[i].win === rs[rs.length - 1].win; i--) streak++;
    const lastWin = rs[rs.length - 1].win;
    if (streak >= 3)
      events.push({
        // Ключ эпизода стабилен внутри серии (индекс её начала), а не
        // растёт каждый бой: один показ на эпизод, новый эпизод — новый ключ.
        key: (lastWin ? 'winstreak@' : 'lossstreak@') + (rs.length - streak),
        type: lastWin ? 'winstreak' : 'tilt',
        priority: lastWin ? 40 : 90,
        text: lastWin
          ? `Серия побед: ${streak} подряд. Форма держится — не меняйте танк без причины.`
          : `Серия поражений: ${streak} подряд. Пауза 10 минут или смена уровня обычно честнее, чем «отыграться».`,
      });
    const winSlice = (a) => (a.length ? (a.filter((r) => r.win).length / a.length) * 100 : null);
    const dmgSlice = (a) => {
      const d = a.map((r) => r.damage).filter((x) => x != null);
      return d.length ? d.reduce((s, x) => s + x, 0) / d.length : null;
    };
    const dmgKnown = (a) => a.filter((r) => r.damage != null).length;
    if (rs.length >= 10) {
      const last5 = rs.slice(-5),
        prev5 = rs.slice(-10, -5);
      const dw = winSlice(last5) - winSlice(prev5);
      const winsLast = last5.filter((r) => r.win).length;
      const winsPrev = prev5.filter((r) => r.win).length;
      // 80% vs 40% на 5v5 — Fisher p~0,52: шум не объявляем трендом.
      if (Math.abs(dw) >= 40 && fisherP(winsLast, 5 - winsLast, winsPrev, 5 - winsPrev) < 0.05)
        events.push({
          key: 'trend-' + rs.length + '-' + Math.round(dw),
          type: 'trend',
          priority: 70,
          text: `Тренд сессии ${dw > 0 ? 'вверх' : 'вниз'}: винрейт последних 5 боёв ${Math.round(winSlice(last5))}% против ${Math.round(winSlice(prev5))}% в предыдущих пяти.`,
        });
      const dLast = dmgSlice(last5),
        dPrev = dmgSlice(prev5);
      // ПBB-230: тренд урона — минимум 3 известных урона в каждом
      // срезе; 1 известный против 5 — не тренд, а дыра в данных.
      if (
        dLast != null &&
        dPrev != null &&
        dPrev > 0 &&
        dmgKnown(last5) >= 3 &&
        dmgKnown(prev5) >= 3 &&
        Math.abs(dLast - dPrev) / dPrev >= 0.3
      )
        events.push({
          key: 'dmgtrend-' + rs.length,
          type: 'damage',
          priority: 60,
          text: `Средний урон ${dLast > dPrev ? 'вырос' : 'просел'}: ${Math.round(dLast)} за последние 5 боёв против ${Math.round(dPrev)} раньше${dmgKnown(last5) < 5 || dmgKnown(prev5) < 5 ? ` (урон известен в ${dmgKnown(last5)} и ${dmgKnown(prev5)} боях из пяти)` : ''}.`,
        });
    }
    const careerDmg = career ? num(career.avgDamage) : null;
    const sesDmg = dmgSlice(rs);
    if (
      careerDmg != null &&
      careerDmg > 0 &&
      sesDmg != null &&
      rs.length >= 5 &&
      dmgKnown(rs) >= 3
    ) {
      const pct = ((sesDmg - careerDmg) / careerDmg) * 100;
      if (Math.abs(pct) >= 15)
        events.push({
          key: 'vs-career-' + rs.length,
          type: 'career',
          priority: 50,
          text: `Сессия ${pct > 0 ? 'выше' : 'ниже'} карьеры по урону на ${Math.abs(Math.round(pct))}%: ${Math.round(sesDmg)} против средних ${Math.round(careerDmg)}.`,
        });
    }
    const last = rs[rs.length - 1];
    if (last.damage != null && rs.length >= 3) {
      // ПBB-230: максимум циклом; Math.max(...300k) — RangeError.
      let prevMax = null;
      for (let i = 0; i < rs.length - 1; i++) {
        const d = rs[i].damage;
        if (d != null && (prevMax == null || d > prevMax)) prevMax = d;
      }
      if (prevMax != null && last.damage > prevMax && prevMax > 0)
        events.push({
          key: 'record-' + rs.length,
          type: 'record',
          priority: 80,
          text: `Рекорд сессии по урону: ${Math.round(last.damage)}${last.tank ? ' на ' + last.tank : ''}.`,
        });
    }
    if (rs.length % 10 === 0)
      events.push({
        key: 'milestone-' + rs.length,
        type: 'milestone',
        priority: 30,
        text: `Сессия: ${rs.length} ${pluralRu(rs.length, 'бой', 'боя', 'боёв')}, винрейт ${Math.round(winSlice(rs))}%${sesDmg != null ? ', средний урон ' + Math.round(sesDmg) : ''}.`,
      });
    events.sort((a, b) => b.priority - a.priority);
    return {
      events,
      battles: rs.length,
      streak: { win: lastWin, length: streak },
      winrate: r2(winSlice(rs)),
      avgDamage: sesDmg == null ? null : Math.round(sesDmg),
    };
  }
  // Антиспам: одно событие — один показ, пауза между советами.
  // Cooldown действует для всех приоритетов: tilt не спамит поверх паузы
  // каждый следующий бой серии. Без nowMs берётся реальное время, а не
  // null/0 — иначе cooldown молча умирает.
  function shouldNotify(state, event, nowMs, cooldownMs) {
    const st = state && typeof state === 'object' ? state : {};
    const seen = Array.isArray(st.seenKeys) ? st.seenKeys : [];
    if (!event?.key) return { show: false, reason: 'no-event' };
    // Legacy-ключи lossstreak-3/-4 кодировали длину серии: та же семья —
    // тот же эпизод. Новые ключи lossstreak@<начало> точны сами по себе.
    const family = (k) => {
      const m = /^(lossstreak|winstreak)-\d+$/.exec(String(k));
      return m ? m[1] : null;
    };
    const fam = family(event.key);
    if (seen.includes(event.key) || (fam && seen.some((k) => family(k) === fam)))
      return { show: false, reason: 'duplicate' };
    const now = num(nowMs) == null ? Date.now() : nowMs;
    const cd = num(cooldownMs) == null ? 5 * 60 * 1000 : Math.max(0, cooldownMs);
    if (num(st.lastAt) != null && now - st.lastAt < cd) return { show: false, reason: 'cooldown' };
    return {
      show: true,
      nextState: { seenKeys: seen.concat(event.key).slice(-100), lastAt: now },
    };
  }

  // ---------- точный кэш ИИ (exact-match, без fuzzy) ----------
  // Стабильная сериализация без коллизий: NaN != null, разные Date
  // различаются, undefined != отсутствие ключа, цикл не бросает.
  function stableStringify(v, seen) {
    if (v === undefined) return '"#undefined"';
    if (typeof v === 'number') {
      if (Number.isNaN(v)) return '"#NaN"';
      if (!Number.isFinite(v)) return '"#' + String(v) + '"';
      return Object.is(v, -0) ? '"#-0"' : JSON.stringify(v);
    }
    if (typeof v === 'bigint') return '"#bigint:' + String(v) + '"';
    if (v === null || typeof v !== 'object') {
      const s = JSON.stringify(v);
      return s === undefined ? '"#' + typeof v + '"' : s;
    }
    if (v instanceof Date)
      return '"#Date:' + (Number.isNaN(v.getTime()) ? 'invalid' : v.toISOString()) + '"';
    // ПBB-230: Map/Set/RegExp/typed arrays раньше сериализовались
    // как {} и exact-кэш мог отдать чужой ответ. Теги без кавычек
    // не сталкиваются ни с {}, ни со строкой того же текста.
    if (v instanceof RegExp) return '#RegExp:' + JSON.stringify(v.source) + '/' + v.flags;
    const stack = seen || new Set();
    if (stack.has(v)) return '"#cycle"';
    stack.add(v);
    let out;
    if (v instanceof Map) {
      out =
        '#Map[' +
        Array.from(v.entries())
          .map((e) => stableStringify(e[0], stack) + '=>' + stableStringify(e[1], stack))
          .join(',') +
        ']';
    } else if (v instanceof Set) {
      out =
        '#Set[' +
        Array.from(v.values())
          .map((x) => stableStringify(x, stack))
          .join(',') +
        ']';
    } else if (ArrayBuffer.isView(v)) {
      const bytes =
        v instanceof DataView ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : v;
      out =
        '#' +
        v.constructor.name +
        '[' +
        Array.from(bytes)
          .map((x) => stableStringify(x, stack))
          .join(',') +
        ']';
    } else if (Array.isArray(v)) {
      out = '[' + v.map((x) => stableStringify(x, stack)).join(',') + ']';
    } else {
      const proto = Object.getPrototypeOf(v);
      const plain = proto === Object.prototype || proto === null;
      const body =
        '{' +
        Object.keys(v)
          .sort()
          .map((k) => JSON.stringify(k) + ':' + stableStringify(v[k], stack))
          .join(',') +
        '}';
      out = plain ? body : '#Class:' + (v.constructor?.name || 'Object') + body;
    }
    stack.delete(v);
    return out;
  }
  function cacheKey(parts) {
    return stableStringify(parts);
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
        if (now - e.at > ttl) {
          map.delete(key);
          misses++;
          return null;
        }
        map.delete(key);
        map.set(key, e);
        hits++;
        return e.value;
      },
      set(key, value, nowMs) {
        if (value == null || value === '' || max === 0) return false;
        map.delete(key);
        // Без nowMs — реальное время: запись не протухает мгновенно.
        map.set(key, { value, at: num(nowMs) == null ? Date.now() : nowMs });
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
      .filter((p) => p && num(p.score) != null && (p.outcome === 0 || p.outcome === 1))
      .map((p) => ({ x: clamp(p.score, 0.001, 0.999), y: p.outcome }));
    const wins = ps.filter((p) => p.y === 1).length;
    if (ps.length < 30 || wins === 0 || wins === ps.length)
      return {
        ok: false,
        n: ps.length,
        reason:
          'Мало своих боёв для калибровки прогноза (нужно 30+ с победами и поражениями) — процент не выдумываем.',
      };
    const bandLo = Math.min(...ps.map((p) => p.x));
    const bandHi = Math.max(...ps.map((p) => p.x));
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
      if (v == null) return null;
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
      note: 'Прогноз калиброван Platt по вашим прошлым боям и ограничен 5-95%; Brier посчитан out-of-sample (модель на первых 70% боёв, оценка на остальных): ниже базового — прогноз лучше среднего, выше — не лучше. Это оценка, не гарантия.',
    };
  }
  // Walk-forward пары из ленты боёв: score = винрейт до боя со сжатием к 50%.
  function walkForwardPairs(results) {
    const rs = normResults(results);
    const pairs = [];
    let w = 0;
    rs.forEach((r, i) => {
      if (i >= 5) pairs.push({ score: (w + 5) / (i + 10), outcome: r.win ? 1 : 0 });
      if (r.win) w++;
    });
    return pairs;
  }

  // ---------- виджет: DIP, click-through shape, палитры, пресеты ----------
  // ПBB-230: переполнение (1e308 x 10) — null, а не Infinity-координата.
  const dipToPhysical = (v, sf) => {
    if (num(v) == null || !(num(sf) > 0)) return null;
    const out = Math.round(v * sf);
    return Number.isFinite(out) ? out : null;
  };
  const physicalToDip = (v, sf) => {
    if (num(v) == null || !(num(sf) > 0)) return null;
    const out = Math.round(v / sf);
    return Number.isFinite(out) ? out : null;
  };
  // Якорь: доля позиции в workArea сохраняется при смене монитора/DPI.
  // Результат всегда внутри toArea: с размером виджета (size) целиком,
  // без размера — хотя бы точка внутри, не на границе за экраном.
  // Битые входные (NaN/строки/нулевые площади) — null, а не NaN-координата.
  function anchorPosition(pos, fromArea, toArea, size) {
    const px = num(pos?.x),
      py = num(pos?.y);
    const fx0 = num(fromArea?.x),
      fy0 = num(fromArea?.y);
    const fw = num(fromArea?.width),
      fh = num(fromArea?.height);
    const tx = num(toArea?.x),
      ty = num(toArea?.y);
    const tw = num(toArea?.width),
      th = num(toArea?.height);
    if ([px, py, fx0, fy0, fw, fh, tx, ty, tw, th].some((v) => v == null)) return null;
    if (!(fw > 0 && fh > 0 && tw > 0 && th > 0)) return null;
    const fx = clamp((px - fx0) / fw, 0, 1);
    const fy = clamp((py - fy0) / fh, 0, 1);
    const sw = num(size?.width),
      sh = num(size?.height);
    const maxX = tx + tw - (sw != null && sw > 0 ? sw : 1);
    const maxY = ty + th - (sh != null && sh > 0 ? sh : 1);
    return {
      x: Math.round(clamp(tx + fx * tw, tx, Math.max(tx, maxX))),
      y: Math.round(clamp(ty + fy * th, ty, Math.max(ty, maxY))),
    };
  }
  // Прямоугольники для setShape: только видимые блоки, в границах окна.
  function clickShape(rects, win) {
    if (!Array.isArray(rects) || !win || !(win.width > 0) || !(win.height > 0)) return [];
    return rects
      .map((r) => {
        if (!r) return null;
        // ПBB-230: NaN/мусор в геометрии — rect отбрасывается, а не
        // превращается в выдуманную кликабельную позицию x=0.
        const rx = num(r.x),
          ry = num(r.y),
          rw = num(r.width),
          rh = num(r.height);
        if (rx == null || ry == null || rw == null || rh == null) return null;
        const x = clamp(Math.round(rx), 0, win.width);
        const y = clamp(Math.round(ry), 0, win.height);
        const right = clamp(Math.round(rx + rw), 0, win.width);
        const width = Math.max(0, right - x);
        const bottom = clamp(Math.round(ry + rh), 0, win.height);
        const height = Math.max(0, bottom - y);
        return width > 0 && height > 0 ? { x, y, width, height } : null;
      })
      .filter(Boolean)
      .slice(0, 32);
  }
  // Решение по shape окна виджета (2.2.9, за флагом widgetShape,
  // по умолчанию выкл): флаг выкл и shape не применялась — ничего не
  // трогаем; флаг выкл после включённого — сброс полным прямоугольником
  // окна (пустой массив setShape семантику сброса не гарантирует);
  // флаг вкл — видимые блоки CSS-px x масштаб окна, с запасом 2px под
  // тень плашки; нет видимых блоков — сброс, виджет целиком не прячем.
  function shapeDecision(opts) {
    const o = opts || {};
    const win = o.win;
    if (!win || !(win.width > 0) || !(win.height > 0)) return { action: 'none', rects: [] };
    const full = [{ x: 0, y: 0, width: Math.round(win.width), height: Math.round(win.height) }];
    if (!o.flagOn)
      return o.wasActive ? { action: 'reset', rects: full } : { action: 'none', rects: [] };
    const scale = num(o.scale) > 0 ? o.scale : 1;
    const pad = 2 * scale;
    const scaled = (Array.isArray(o.rects) ? o.rects : []).map((r) =>
      r && num(r.x) != null && num(r.y) != null && num(r.width) > 0 && num(r.height) > 0
        ? {
            x: num(r.x) * scale - pad,
            y: num(r.y) * scale - pad,
            width: num(r.width) * scale + pad * 2,
            height: num(r.height) * scale + pad * 2,
          }
        : null,
    );
    const rects = clickShape(scaled, win);
    return rects.length ? { action: 'set', rects } : { action: 'reset', rects: full };
  }
  // Exact-match кэш ИИ для main: ключ — SHA-256 (deps) от стабильной
  // сериализации {kind, provider, model, prompt}; force обходит кэш,
  // но свежий ответ кладёт. Только память, на диск ничего не пишется.
  function createAiExact(deps) {
    const cache = createExactCache({ max: 50, ttlMs: 6 * 3600 * 1000 });
    return {
      lookup(kind, provider, model, prompt, force) {
        const key = deps.sha256Hex(cacheKey({ kind, provider, model, prompt }));
        return { key, text: force ? null : cache.get(key, deps.now()) };
      },
      store(key, text) {
        try {
          cache.set(key, text, deps.now());
        } catch {
          /* кэш не роняет разбор */
        }
      },
      getRaw(key) {
        return cache.get(key, deps.now());
      },
    };
  }
  // Применитель shape виджета для main: deps дают окно/флаг/масштаб,
  // решение — shapeDecision выше. Ошибка setShape виджет не ломает.
  function createShapeApplier(deps) {
    let rects = null;
    let active = false;
    const applier = {
      setRects(r) {
        rects = Array.isArray(r) ? r.slice(0, 32) : null;
        applier.apply();
      },
      apply() {
        try {
          const win = deps.getWin();
          if (!win || win.isDestroyed() || typeof win.setShape !== 'function') return;
          const b = win.getBounds();
          const d = shapeDecision({
            flagOn: deps.flagOn(),
            wasActive: active,
            rects,
            win: { width: b.width, height: b.height },
            scale: deps.scale(),
          });
          if (d.action !== 'none') {
            win.setShape(d.rects);
            active = d.action === 'set';
          }
        } catch {
          /* shape экспериментальна */
        }
      },
      isActive() {
        return active;
      },
    };
    return applier;
  }
  // ПBB-230: экспортируемые палитры/пресеты заморожены глубоко:
  // внешняя мутация не должна ломать палитру всего рендерера.
  const deepFreeze = (o) => {
    if (o && typeof o === 'object' && !Object.isFrozen(o)) {
      Object.freeze(o);
      for (const k of Object.keys(o)) deepFreeze(o[k]);
    }
    return o;
  };
  const PALETTES = deepFreeze({
    premium: {
      label: 'Премиум тёмная',
      bg: '#101827',
      text: '#eef3fa',
      accent: '#f7c948',
      good: '#3fce62',
      bad: '#ff6b6b',
      pillUp: '#052b12',
      pillDown: '#2b0505',
    },
    military: {
      label: 'Военная',
      bg: '#1c2016',
      text: '#eef0e2',
      accent: '#c9b458',
      good: '#7ac74f',
      bad: '#e06c4f',
      pillUp: '#052b12',
      pillDown: '#2b0505',
    },
    neon: {
      label: 'Неон',
      bg: '#0b0f1e',
      text: '#e6fbff',
      accent: '#22d3ee',
      good: '#34f5c5',
      bad: '#f471b5',
      pillUp: '#052b12',
      pillDown: '#2b0505',
    },
    light: {
      label: 'Светлая',
      bg: '#ffffff',
      text: '#17202e',
      accent: '#b45309',
      good: '#15803d',
      bad: '#dc2626',
      pillUp: '#ffffff',
      pillDown: '#ffffff',
    },
    emerald: {
      label: 'Изумрудная',
      bg: '#0a1f1a',
      text: '#e6fff4',
      accent: '#34d399',
      good: '#4ade80',
      bad: '#fb7185',
      pillUp: '#052b12',
      pillDown: '#2b0505',
    },
    ice: {
      label: 'Ледяная',
      bg: '#0d1b2e',
      text: '#eaf6ff',
      accent: '#7dd3fc',
      good: '#5eead4',
      bad: '#fda4af',
      pillUp: '#052b12',
      pillDown: '#2b0505',
    },
  });
  function hexRgb(hex) {
    const m = /^#([0-9a-f]{6})$/i.exec(String(hex || ''));
    return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null;
  }
  function contrastRatio(fg, bg) {
    const lum = (c) => {
      const rgb = hexRgb(c);
      if (!rgb) return null;
      const f = (v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
    };
    const a = lum(fg),
      b = lum(bg);
    if (a == null || b == null) return null;
    return r2((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
  }
  function validatePalette(p) {
    if (!p || typeof p !== 'object') return { ok: false, reason: 'Палитра не задана.' };
    for (const k of ['bg', 'text', 'accent', 'good', 'bad', 'pillUp', 'pillDown'])
      if (!hexRgb(p[k])) return { ok: false, reason: 'Цвет ' + k + ' должен быть #RRGGBB.' };
    // Проверяются ВСЕ цвета цифр к фону, не только text: accent/good/bad
    // тоже несут цифры и не должны сливаться с фоном.
    const contrasts = {};
    const bad = [];
    for (const k of ['text', 'accent', 'good', 'bad']) {
      contrasts[k] = contrastRatio(p[k], p.bg);
      if (!(contrasts[k] >= 4.5)) bad.push(k + ' ' + contrasts[k] + ':1');
    }
    // Текст пилюли дельты на good/bad — та же планка 4,5:1 (ППАЛ229:
    // у светлой палитры тёмный текст давал 3,08:1, нужен белый).
    contrasts.pillUp = contrastRatio(p.pillUp, p.good);
    contrasts.pillDown = contrastRatio(p.pillDown, p.bad);
    if (!(contrasts.pillUp >= 4.5)) bad.push('pillUp ' + contrasts.pillUp + ':1');
    if (!(contrasts.pillDown >= 4.5)) bad.push('pillDown ' + contrasts.pillDown + ':1');
    // Альфа плашки: фон — rgba(bg, opacity), дефолт 0.92 поверх игры.
    // Честный композит на худший подклад (чёрный и белый): основной
    // текст обязан держать 4,5:1 и при opacity 0.92, а не только на
    // непрозрачном фоне. При opacity ниже гарантия не обещается.
    const composite = (under) =>
      '#' +
      hexRgb(p.bg)
        .map((v) =>
          Math.round(v * 0.92 + under * 0.08)
            .toString(16)
            .padStart(2, '0'),
        )
        .join('');
    contrasts.textAlpha = Math.min(
      contrastRatio(p.text, composite(0)),
      contrastRatio(p.text, composite(255)),
    );
    if (!(contrasts.textAlpha >= 4.5)) bad.push('textAlpha ' + contrasts.textAlpha + ':1');
    return {
      ok: bad.length === 0,
      contrast: contrasts.text,
      contrasts,
      reason: bad.length
        ? 'Контраст к фону ниже 4,5:1 (' + bad.join(', ') + ') — цифры будут плохо читаться.'
        : '',
    };
  }
  // Палитра применимая: CSS-переменные виджета; ''/мусор — null (как было).
  function paletteCssVars(key) {
    const p = PALETTES[key];
    if (!p || !validatePalette(p).ok) return null;
    const rgb = hexRgb(p.bg);
    return {
      '--w-pal-bg-rgb': rgb.join(','),
      '--w-pal-text': p.text,
      '--w-pal-accent': p.accent,
      '--w-pal-good': p.good,
      '--w-pal-bad': p.bad,
      '--w-pal-pill-up': p.pillUp,
      '--w-pal-pill-down': p.pillDown,
    };
  }
  const WIDGET_PRESETS = deepFreeze({
    compact: {
      label: 'Компактный',
      // clickThrough задаётся явно в каждом пресете: после «Призрака»
      // виджет обязан снова стать кликабельным, а не остаться сквозным.
      settings: {
        widgetScale: 0.85,
        widgetOpacity: 0.85,
        widgetSparkline: false,
        widgetClickThrough: false,
      },
    },
    streamer: {
      label: 'Стример',
      settings: {
        widgetScale: 1.15,
        widgetOpacity: 0.95,
        widgetPulse: true,
        widgetSparkline: true,
        widgetClickThrough: false,
      },
    },
    ghost: {
      label: 'Призрак (сквозной)',
      settings: { widgetClickThrough: true, widgetOpacity: 0.7, widgetPulse: false },
    },
    focus: {
      label: 'Фокус',
      settings: {
        widgetClickThrough: false,
        widgetAiAdvice: true,
        widgetTiltWarning: true,
        widgetGoalShow: true,
      },
    },
  });
  const PRESET_KEYS = [
    'widgetScale',
    'widgetOpacity',
    'widgetSparkline',
    'widgetPulse',
    'widgetClickThrough',
    'widgetAiAdvice',
    'widgetTiltWarning',
    'widgetGoalShow',
  ];
  function applyPreset(current, presetKey) {
    const preset = WIDGET_PRESETS[presetKey];
    if (!preset) return null;
    const out = Object.assign({}, current && typeof current === 'object' ? current : {});
    for (const k of PRESET_KEYS) if (k in preset.settings) out[k] = preset.settings[k];
    // Клампятся только значения самого пресета. Настройки вне списка
    // пресета не трогаются вообще (note обещает именно это); их диапазоны
    // — забота слоя настроек main, а не пресета.
    if ('widgetScale' in preset.settings)
      out.widgetScale = clamp(num(out.widgetScale) || 1, 0.6, 1.6);
    if ('widgetOpacity' in preset.settings)
      out.widgetOpacity = clamp(num(out.widgetOpacity) == null ? 0.92 : out.widgetOpacity, 0, 1);
    return {
      settings: out,
      label: preset.label,
      note: 'Пресет меняет только перечисленные настройки виджета; остальные не трогаются.',
    };
  }

  // ---------- попап 3D: честный план без three.js ----------
  function popupModelPlan(opts) {
    const o = opts || {};
    const known = ['heavyTank', 'mediumTank', 'lightTank', 'AT-SPG', 'SPG'].includes(o.tankType);
    if (!known || o.modelEnabled === false)
      return {
        renderer: 'icon',
        rotate: false,
        note: 'Модель выключена или класс танка неизвестен — честная иконка танка.',
      };
    return {
      renderer: 'canvas-own',
      rotate: !o.reducedMotion,
      fpsCap: o.reducedMotion ? 0 : 30,
      // Неизвестный исход — не поражение: без win эффектов ни победы,
      // ни поражения не рисуем.
      outcome: o.win === true ? 'win' : o.win === false ? 'loss' : 'unknown',
      effects: o.win === true ? ['green-glow', 'confetti'] : o.win === false ? ['red-edge'] : [],
      note: 'Свой canvas-растеризатор (схематичная 3D-модель). three.js не добавлен: в приложении нет glTF-моделей, тяжёлая библиотека без моделей не даст честную картинку.',
    };
  }

  return {
    sessionEvents,
    currentScore,
    shouldNotify,
    stableStringify,
    cacheKey,
    createExactCache,
    fitPlatt,
    walkForwardPairs,
    dipToPhysical,
    physicalToDip,
    anchorPosition,
    clickShape,
    shapeDecision,
    createAiExact,
    createShapeApplier,
    PALETTES,
    contrastRatio,
    validatePalette,
    paletteCssVars,
    WIDGET_PRESETS,
    applyPreset,
    popupModelPlan,
  };
});
