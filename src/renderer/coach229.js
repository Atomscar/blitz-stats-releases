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
  const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const r2 = (v) => Math.round(v * 100) / 100;

  // ---------- события сессии ----------
  // results: [{win:bool, damage, survived?, tank?}] хронологически.
  function normResults(results) {
    if (!Array.isArray(results)) return [];
    return results
      .filter((r) => r && typeof r.win === 'boolean')
      .map((r) => ({
        win: r.win,
        damage: num(r.damage),
        survived: typeof r.survived === 'boolean' ? r.survived : null,
        tank: r.tank || null,
      }));
  }
  function sessionEvents(results, career) {
    const rs = normResults(results);
    const events = [];
    if (!rs.length)
      return { events, battles: 0, note: 'События появятся после первого боя сессии.' };
    let streak = 1;
    for (let i = rs.length - 2; i >= 0 && rs[i].win === rs[rs.length - 1].win; i--) streak++;
    const lastWin = rs[rs.length - 1].win;
    if (streak >= 3)
      events.push({
        key: (lastWin ? 'winstreak-' : 'lossstreak-') + streak,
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
    if (rs.length >= 10) {
      const last5 = rs.slice(-5),
        prev5 = rs.slice(-10, -5);
      const dw = winSlice(last5) - winSlice(prev5);
      if (Math.abs(dw) >= 40)
        events.push({
          key: 'trend-' + rs.length + '-' + Math.round(dw),
          type: 'trend',
          priority: 70,
          text: `Тренд сессии ${dw > 0 ? 'вверх' : 'вниз'}: винрейт последних 5 боёв ${Math.round(winSlice(last5))}% против ${Math.round(winSlice(prev5))}% в предыдущих пяти.`,
        });
      const dLast = dmgSlice(last5),
        dPrev = dmgSlice(prev5);
      if (dLast != null && dPrev != null && dPrev > 0 && Math.abs(dLast - dPrev) / dPrev >= 0.3)
        events.push({
          key: 'dmgtrend-' + rs.length,
          type: 'damage',
          priority: 60,
          text: `Средний урон ${dLast > dPrev ? 'вырос' : 'просел'}: ${Math.round(dLast)} за последние 5 боёв против ${Math.round(dPrev)} раньше.`,
        });
    }
    const careerDmg = career ? num(career.avgDamage) : null;
    const sesDmg = dmgSlice(rs);
    if (careerDmg && sesDmg != null && rs.length >= 5) {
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
      const prevMax = Math.max(...rs.slice(0, -1).map((r) => r.damage || 0));
      if (last.damage > prevMax && prevMax > 0)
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
        text: `Сессия: ${rs.length} боёв, винрейт ${Math.round(winSlice(rs))}%${sesDmg != null ? ', средний урон ' + Math.round(sesDmg) : ''}.`,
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
  function shouldNotify(state, event, nowMs, cooldownMs) {
    const st = state && typeof state === 'object' ? state : {};
    const seen = Array.isArray(st.seenKeys) ? st.seenKeys : [];
    if (!event || !event.key || seen.includes(event.key))
      return { show: false, reason: 'duplicate' };
    const cd = num(cooldownMs) == null ? 5 * 60 * 1000 : cooldownMs;
    if (
      st.lastAt != null &&
      num(nowMs) != null &&
      nowMs - st.lastAt < cd &&
      (event.priority || 0) < 90
    )
      return { show: false, reason: 'cooldown' };
    return {
      show: true,
      nextState: { seenKeys: seen.concat(event.key).slice(-100), lastAt: num(nowMs) },
    };
  }

  // ---------- точный кэш ИИ (exact-match, без fuzzy) ----------
  function stableStringify(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
    return (
      '{' +
      Object.keys(v)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + stableStringify(v[k]))
        .join(',') +
      '}'
    );
  }
  function cacheKey(parts) {
    return stableStringify(parts == null ? null : parts);
  }
  function createExactCache(opts) {
    const o = opts || {};
    const max = clamp(Math.floor(num(o.max) || 100), 1, 1000);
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
        if (num(nowMs) != null && nowMs - e.at > ttl) {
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
        if (value == null || value === '') return false;
        map.delete(key);
        map.set(key, { value, at: num(nowMs) || 0 });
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
  // pairs: [{score:0..1, outcome:0|1}] — прошлые прогнозы и факты.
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
    let a = 1,
      b = 0;
    for (let iter = 0; iter < 100; iter++) {
      let ga = 0,
        gb = 0,
        haa = 1e-3,
        hab = 0,
        hbb = 1e-3;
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
    const predict = (score) => {
      const x = clamp(num(score) == null ? 0.5 : score, 0.001, 0.999);
      return sigmoid(a * Math.log(x / (1 - x)) + b);
    };
    const brier = ps.reduce((s, p) => s + (predict(p.x) - p.y) ** 2, 0) / ps.length;
    const base = wins / ps.length;
    const brierBase = ps.reduce((s, p) => s + (base - p.y) ** 2, 0) / ps.length;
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
    return {
      ok: true,
      n: ps.length,
      a: r2(a),
      b: r2(b),
      baseRate: r2(base),
      brier: Math.round(brier * 10000) / 10000,
      brierBase: Math.round(brierBase * 10000) / 10000,
      skill: brierBase > 0 ? r2(1 - brier / brierBase) : null,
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
        return Math.round(predict(score) * 100);
      },
      note: 'Прогноз калиброван Platt по вашим прошлым боям; Brier ниже базового — прогноз лучше среднего, выше — не лучше. Это оценка, не гарантия.',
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
  const dipToPhysical = (v, sf) => (num(v) == null || !(num(sf) > 0) ? null : Math.round(v * sf));
  const physicalToDip = (v, sf) => (num(v) == null || !(num(sf) > 0) ? null : Math.round(v / sf));
  // Якорь: доля позиции в workArea сохраняется при смене монитора/DPI.
  function anchorPosition(pos, fromArea, toArea) {
    if (!pos || !fromArea || !toArea || !(fromArea.width > 0) || !(fromArea.height > 0))
      return null;
    const fx = clamp((pos.x - fromArea.x) / fromArea.width, 0, 1);
    const fy = clamp((pos.y - fromArea.y) / fromArea.height, 0, 1);
    return {
      x: Math.round(toArea.x + fx * toArea.width),
      y: Math.round(toArea.y + fy * toArea.height),
    };
  }
  // Прямоугольники для setShape: только видимые блоки, в границах окна.
  function clickShape(rects, win) {
    if (!Array.isArray(rects) || !win || !(win.width > 0) || !(win.height > 0)) return [];
    return rects
      .map((r) => {
        if (!r) return null;
        const x = clamp(Math.round(num(r.x) || 0), 0, win.width);
        const y = clamp(Math.round(num(r.y) || 0), 0, win.height);
        const right = clamp(Math.round((num(r.x) || 0) + (num(r.width) || 0)), 0, win.width);
        const width = Math.max(0, right - x);
        const bottom = clamp(Math.round((num(r.y) || 0) + (num(r.height) || 0)), 0, win.height);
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
      r && num(r.width) > 0 && num(r.height) > 0
        ? {
            x: (num(r.x) || 0) * scale - pad,
            y: (num(r.y) || 0) * scale - pad,
            width: (num(r.width) || 0) * scale + pad * 2,
            height: (num(r.height) || 0) * scale + pad * 2,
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
  const PALETTES = {
    premium: {
      label: 'Премиум тёмная',
      bg: '#101827',
      text: '#eef3fa',
      accent: '#f7c948',
      good: '#3fce62',
      bad: '#ff6b6b',
    },
    military: {
      label: 'Военная',
      bg: '#1c2016',
      text: '#eef0e2',
      accent: '#c9b458',
      good: '#7ac74f',
      bad: '#e06c4f',
    },
    neon: {
      label: 'Неон',
      bg: '#0b0f1e',
      text: '#e6fbff',
      accent: '#22d3ee',
      good: '#34f5c5',
      bad: '#f471b5',
    },
    light: {
      label: 'Светлая',
      bg: '#ffffff',
      text: '#17202e',
      accent: '#d97706',
      good: '#15803d',
      bad: '#dc2626',
    },
    emerald: {
      label: 'Изумрудная',
      bg: '#0a1f1a',
      text: '#e6fff4',
      accent: '#34d399',
      good: '#4ade80',
      bad: '#fb7185',
    },
    ice: {
      label: 'Ледяная',
      bg: '#0d1b2e',
      text: '#eaf6ff',
      accent: '#7dd3fc',
      good: '#5eead4',
      bad: '#fda4af',
    },
  };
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
    for (const k of ['bg', 'text', 'accent', 'good', 'bad'])
      if (!hexRgb(p[k])) return { ok: false, reason: 'Цвет ' + k + ' должен быть #RRGGBB.' };
    const ratio = contrastRatio(p.text, p.bg);
    return {
      ok: ratio >= 4.5,
      contrast: ratio,
      reason:
        ratio >= 4.5
          ? ''
          : 'Контраст текста к фону ' + ratio + ':1 ниже 4,5:1 — цифры будут плохо читаться.',
    };
  }
  const WIDGET_PRESETS = {
    compact: {
      label: 'Компактный',
      settings: { widgetScale: 0.85, widgetOpacity: 0.85, widgetSparkline: false },
    },
    streamer: {
      label: 'Стример',
      settings: {
        widgetScale: 1.15,
        widgetOpacity: 0.95,
        widgetPulse: true,
        widgetSparkline: true,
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
  };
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
    out.widgetScale = clamp(num(out.widgetScale) || 1, 0.6, 1.6);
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
      effects: o.win ? ['green-glow', 'confetti'] : ['red-edge'],
      note: 'Свой canvas-растеризатор (схематичная 3D-модель). three.js не добавлен: в приложении нет glTF-моделей, тяжёлая библиотека без моделей не даст честную картинку.',
    };
  }

  return {
    sessionEvents,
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
    WIDGET_PRESETS,
    applyPreset,
    popupModelPlan,
  };
});
