// Blitz Stats 2.2.9: ИИ-тренер (события сессии), точный кэш ИИ,
// прогноз Platt+Brier, виджет DIP/click-through/палитры/пресеты,
// план 3D-попапа. Чистый модуль без DOM и сети.
// Честность: прогноз — только калибровка на своих прошлых боях,
// при малой выборке null, а не выдуманный процент. three.js не
// тащим: зависимости и glTF-моделей в приложении нет, попап честно
// остаётся на своём canvas-растеризаторе tank3d-model.js.
// Распил 2.3.0: строгие хелперы/события сессии — coach229-core.js,
// точный кэш ИИ/прогноз Platt+Brier — coach229-ai-core.js (оба
// грузятся перед этим файлом в браузере, в Node подключаются
// require ниже), здесь виджет DIP/click-through/палитры/пресеты,
// план 3D-попапа и прежний публичный API (реэкспорт ===).
((root, factory) => {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(require('./coach229-core.js'), require('./coach229-ai-core.js'));
  else root.Coach229 = factory(root.Coach229Core, root.Coach229AiCore);
})(typeof self !== 'undefined' ? self : this, (Core, AiCore) => {
  const { num, clamp, safeGet, sessionEvents, currentScore, shouldNotify } = Core;
  const { stableStringify, cacheKey, createExactCache, fitPlatt, walkForwardPairs } = AiCore;
  // ---------- виджет: DIP, click-through shape, палитры, пресеты ----------
  // ПBB-230: переполнение (1e308 x 10) — null, а не Infinity-координата.
  const dipToPhysical = (v, sf) => {
    if (num(v) == null || !(num(sf) > 0)) return null;
    const out = Math.round(num(v) * num(sf)); // HZ30 запятая уже в num()
    return Number.isFinite(out) ? out : null;
  };
  const physicalToDip = (v, sf) => {
    if (num(v) == null || !(num(sf) > 0)) return null;
    const out = Math.round(num(v) / num(sf));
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
    const outX = Math.round(clamp(tx + fx * tw, tx, Math.max(tx, maxX)));
    const outY = Math.round(clamp(ty + fy * th, ty, Math.max(ty, maxY)));
    // HZ23: переполнение координат — null, не Infinity.
    return Number.isFinite(outX) && Number.isFinite(outY) ? { x: outX, y: outY } : null;
  }
  // Прямоугольники для setShape: только видимые блоки, в границах окна.
  function clickShape(rects, win) {
    // GV10: размеры окна — строгие числа, не строки.
    const strictDim = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;
    if (
      !Array.isArray(rects) ||
      !win ||
      !strictDim(safeGet(win, 'width')) ||
      !strictDim(safeGet(win, 'height'))
    )
      return [];
    const winW = safeGet(win, 'width');
    const winH = safeGet(win, 'height');
    // HZ24: вход режется до map (64), getter'ы тысяч rect не дёргаются.
    return rects
      .slice(0, 64)
      .map((r) => {
        if (!r) return null;
        const rx = num(safeGet(r, 'x')),
          ry = num(safeGet(r, 'y')),
          rw = num(safeGet(r, 'width')),
          rh = num(safeGet(r, 'height'));
        if (rx == null || ry == null || rw == null || rh == null) return null;
        const x = clamp(Math.round(rx), 0, winW);
        const y = clamp(Math.round(ry), 0, winH);
        const right = clamp(Math.round(rx + rw), 0, winW);
        const width = Math.max(0, right - x);
        const bottom = clamp(Math.round(ry + rh), 0, winH);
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
    if (
      !win ||
      typeof win.width !== 'number' ||
      typeof win.height !== 'number' ||
      !(win.width > 0) ||
      !(win.height > 0)
    )
      return { action: 'none', rects: [] };
    const full = [{ x: 0, y: 0, width: Math.round(win.width), height: Math.round(win.height) }];
    if (!o.flagOn)
      return o.wasActive ? { action: 'reset', rects: full } : { action: 'none', rects: [] };
    const scale = num(o.scale) > 0 ? o.scale : 1;
    const pad = 2 * scale;
    const scaled = (Array.isArray(o.rects) ? o.rects.slice(0, 64) : []).map((r) =>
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
    // B5-230: счётчики замера кэша (только числа, без промптов/ключей):
    // force раньше не считался и замер hitRate врал в пользу кэша.
    const counters = { lookups: 0, hits: 0, misses: 0, forceBypass: 0, stores: 0 };
    return {
      lookup(kind, provider, model, prompt, force) {
        // CQ14: brak deps nie rzuca (jak store).
        try {
          if (!deps || typeof deps.sha256Hex !== 'function') return { key: null, text: null };
          const key = deps.sha256Hex(cacheKey({ kind, provider, model, prompt }));
          const now = typeof deps.now === 'function' ? deps.now() : undefined;
          const hit = force ? null : cache.get(key, now);
          counters.lookups++;
          if (force) counters.forceBypass++;
          else if (hit != null) counters.hits++;
          else counters.misses++;
          // DH2114-M4: в кэше {text,label} реального провайдера.
          return {
            key,
            text: hit && typeof hit === 'object' ? hit.text : hit,
            label: hit && typeof hit === 'object' ? hit.label || null : null,
          };
        } catch {
          return { key: null, text: null };
        }
      },
      store(key, text, label) {
        try {
          if (cache.set(key, label ? { text, label } : text, deps.now())) counters.stores++;
        } catch (e) {
          /* кэш не роняет разбор */ if (globalThis.__blitzNoteSwallowed)
            globalThis.__blitzNoteSwallowed(e);
        }
      },
      // П23AI234 (QC 19:49): ручка очистки — смена аккаунта, выход и
      // полная очистка гасят тексты прежнего аккаунта поименно.
      clear() {
        try {
          cache.clear();
        } catch (e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        }
      },
      getRaw(key) {
        try {
          const hit = cache.get(
            key,
            deps && typeof deps.now === 'function' ? deps.now() : undefined,
          );
          return hit && typeof hit === 'object' ? hit.text : hit;
        } catch {
          return null;
        }
      },
      // B5-230: замер без содержимого: hitRate только по не-force
      // lookup, TTL/max названы честно для решения по цифрам.
      stats() {
        const denom = counters.hits + counters.misses;
        return {
          ...counters,
          size: cache.stats().size,
          max: 50,
          ttlMs: 6 * 3600 * 1000,
          hitRate: denom
            ? Number((200n * BigInt(counters.hits) + BigInt(denom)) / (2n * BigInt(denom))) / 100
            : null, // ПDH0346D16-UN01
        };
      },
    };
  }
  // Применитель shape виджета для main: deps дают окно/флаг/масштаб,
  // решение — shapeDecision выше. Ошибка setShape виджет не ломает.
  function createShapeApplier(deps) {
    let rects = null;
    let rectsWin = null; // ПDH0246D16-TW06 прямоугольники привязаны к окну
    let active = false;
    let lastAppliedSig = null;
    let lastAppliedWin = null;
    const applier = {
      setRects(r) {
        rects = Array.isArray(r) ? r.slice(0, 32) : null;
        try {
          rectsWin = deps.getWin();
        } catch {
          rectsWin = null;
        }
        applier.apply();
      },
      apply() {
        try {
          const win = deps.getWin();
          if (!win || win.isDestroyed() || typeof win.setShape !== 'function') return;
          if (rects && rectsWin !== win) {
            rects = null;
            rectsWin = null;
            active = false;
            lastAppliedSig = null;
            lastAppliedWin = null;
            return;
          } // пересозданное окно ждёт свой отчёт рендерера
          const b = win.getBounds();
          const d = shapeDecision({
            flagOn: deps.flagOn(),
            wasActive: active,
            rects,
            win: { width: b.width, height: b.height },
            scale: deps.scale(),
          });
          if (d.action !== 'none') {
            const sig = d.action + '|' + JSON.stringify(d.rects);
            if (lastAppliedWin === win && lastAppliedSig === sig) return;
            win.setShape(d.rects);
            lastAppliedWin = win;
            lastAppliedSig = sig;
            active = d.action === 'set';
          } else {
            lastAppliedSig = null;
            lastAppliedWin = null;
          }
        } catch (e) {
          /* shape экспериментальна */ if (globalThis.__blitzNoteSwallowed)
            globalThis.__blitzNoteSwallowed(e);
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
      accent: '#9a3412', // ПDH0129D17-ZLT02: акцент светлой палитры держит 4,5:1 и на альфа-композите 0,92 поверх чёрного (было #b45309 — 4,21:1)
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
    // ПCX1-230: короткий #RGB и #RRGGBBAA — тоже цвета, не мусор.
    const s = String(hex || '').trim();
    const short = /^#([0-9a-f]{3})$/i.exec(s);
    if (short) return short[1].split('').map((c) => parseInt(c + c, 16));
    const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(s);
    // HZ25: прозрачный/полупрозрачный цвет контраст не гарантирует.
    if (m?.[2] && m[2].toLowerCase() !== 'ff') return null;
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
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); // П28OO28DH-OO03 без округления до планки 4,5:1
  }
  function validatePalette(p) {
    if (!p || typeof p !== 'object') return { ok: false, reason: 'Палитра не задана.' };
    const palSnap = {};
    for (const k of ['bg', 'text', 'accent', 'good', 'bad', 'pillUp', 'pillDown']) {
      try {
        palSnap[k] = p[k];
      } catch {
        palSnap[k] = undefined;
      }
    } // ПDH1306D16-ZDB01 снимок всех полей: бросающий геттер — честный отказ, не throw
    p = palSnap;
    for (const k of ['bg', 'text', 'accent', 'good', 'bad', 'pillUp', 'pillDown'])
      if (!hexRgb(p[k])) return { ok: false, reason: 'Цвет ' + k + ' должен быть #RRGGBB.' };
    // Проверяются ВСЕ цвета цифр к фону, не только text: accent/good/bad
    // тоже несут цифры и не должны сливаться с фоном.
    const contrasts = {};
    const bad = [];
    for (const k of ['text', 'accent', 'good', 'bad']) {
      contrasts[k] = contrastRatio(p[k], p.bg);
      if (!(contrasts[k] >= 4.5)) bad.push(k + ' ' + Math.floor(contrasts[k] * 100) / 100 + ':1'); // П28OO28DH-OO03 показ без округления вверх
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
    // ПDH0129D17-ZLT02: акцент — текст подписей плашки на той же
    // полупрозрачной подложке, проверяется тем же альфа-композитом,
    // что основной текст, а не только на непрозрачном bg.
    contrasts.accentAlpha = Math.min(
      contrastRatio(p.accent, composite(0)),
      contrastRatio(p.accent, composite(255)),
    );
    if (!(contrasts.accentAlpha >= 4.5)) bad.push('accentAlpha ' + contrasts.accentAlpha + ':1');
    return {
      ok: bad.length === 0,
      contrast: contrasts.text,
      contrasts,
      reason: bad.length
        ? 'Контраст к фону ниже 4,5:1 (' + bad.join(', ') + ') — цифры будут плохо читаться.'
        : '',
    };
  }
  // DH1549-JP05: своя палитра — фон/текст/акцент задаёт пользователь,
  // good/bad и текст пилюль выводятся по светлоте фона; контраст тот же
  // validatePalette >=4,5:1, иначе палитра не применяется честно.
  function sanitizeCustomPalette(p) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
    // П28OO28DH-OO05: #RGB — цвет (hexRgb), канонизируется в #RRGGBB.
    const hex = (v) =>
      typeof v === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(v.trim())
        ? v
            .trim()
            .toLowerCase()
            .replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/, '#$1$1$2$2$3$3')
        : null;
    // П29PU29-PU05: бросающий геттер поля — честный null, не throw рендера.
    const sgPal = (k) => {
      try {
        return p[k];
      } catch {
        return undefined;
      }
    };
    let bg = hex(sgPal('bg'));
    const text = hex(sgPal('text'));
    const accent = hex(sgPal('accent'));
    if (!bg || !text || !accent) return null;
    // П28NU28-NU08: средний фон, где ни чёрный, ни белый текст не держит 4,5:1 на альфа-композите 0,92 на оба подклада, сдвигается минимально к чёрному/белому (что ближе), как NT03 подгоняет текст; иначе «Своя палитра» мертва для диапазона фонов.
    // biome-ignore format: компактно (лимит строк модуля)
    const bgFeasible = (cand) => { const comp = (u) => '#' + hexRgb(cand).map((v) => Math.round(v * 0.92 + u * 0.08).toString(16).padStart(2, '0')).join(''); return ['#000000', '#ffffff'].some((fg) => contrastRatio(fg, cand) >= 4.5 && contrastRatio(fg, comp(0)) >= 4.5 && contrastRatio(fg, comp(255)) >= 4.5); };
    // biome-ignore format: компактно (лимит строк модуля)
    if (!bgFeasible(bg)) { const base = hexRgb(bg);
      for (let k = 1; k <= 255 && !bgFeasible(bg); k++) for (const target of [0, 255]) { const cand = '#' + base.map((v) => Math.max(0, Math.min(255, v + Math.sign(target - v) * Math.min(k, Math.abs(target - v)))).toString(16).padStart(2, '0')).join(''); if (bgFeasible(cand)) { bg = cand; break; } } }
    const rgb = hexRgb(bg);
    const light = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255 > 0.55;
    // П26DP-SM06: производные good/bad подгоняются к фону, а не берутся
    // фиксированной парой по светлоте: на среднем фоне (#8a8a8a) ни
    // яркий, ни тёмный вариант не держит 4,5:1, и читаемая тройка
    // пользователя отклонялась из-за цветов, которых он не задавал.
    // Смешиваем базовый цвет к чёрному и к белому, берём ближайший
    // вариант с контрастом >=4,5:1 к фону; текст пилюли — чёрный или
    // белый, какой держит 4,5:1 на выведенном цвете.
    const derive = (base) => {
      if (contrastRatio(base, bg) >= 4.5) return base;
      const c = hexRgb(base);
      for (let t = 0.05; t <= 1.001; t += 0.05) {
        for (const target of [0, 255]) {
          const mixed =
            '#' +
            c
              .map((v) =>
                Math.round(v + (target - v) * Math.min(1, t))
                  .toString(16)
                  .padStart(2, '0'),
              )
              .join('');
          if (contrastRatio(mixed, bg) >= 4.5) return mixed;
        }
      }
      return base;
    };
    const pillText = (preferred, on) =>
      contrastRatio(preferred, on) >= 4.5
        ? preferred
        : contrastRatio('#ffffff', on) >= 4.5
          ? '#ffffff'
          : '#000000';
    const good = hex(sgPal('good')) || derive(light ? '#15803d' : '#3fce62');
    const bad = hex(sgPal('bad')) || derive(light ? '#dc2626' : '#ff6b6b');
    // П28NT28-NT03: текст/акцент без контраста подгоняются тем же
    // derive, что good/bad (текст — с запасом на альфа-композит
    // validatePalette), а не отклоняют всю выбранную палитру.
    const deriveText = (base) => {
      const comp = (u) =>
        '#' +
        hexRgb(bg)
          .map((v) =>
            Math.round(v * 0.92 + u * 0.08)
              .toString(16)
              .padStart(2, '0'),
          )
          .join('');
      const okT = (x) =>
        contrastRatio(x, bg) >= 4.5 &&
        contrastRatio(x, comp(0)) >= 4.5 &&
        contrastRatio(x, comp(255)) >= 4.5;
      if (okT(base)) return base;
      const c = hexRgb(base);
      for (let k = 0.05; k <= 1.001; k += 0.05)
        for (const tg of [0, 255]) {
          const m =
            '#' +
            c
              .map((v) =>
                Math.round(v + (tg - v) * Math.min(1, k))
                  .toString(16)
                  .padStart(2, '0'),
              )
              .join('');
          if (okT(m)) return m;
        }
      return contrastRatio('#000000', bg) >= contrastRatio('#ffffff', bg) ? '#000000' : '#ffffff';
    };
    const full = {
      bg,
      text: deriveText(text),
      accent: deriveText(accent), // ПDH0129D17-ZLT02: акцент своей палитры подгоняется с альфа-запасом, как текст
      good,
      bad,
      pillUp: hex(sgPal('pillUp')) || pillText(light ? '#ffffff' : '#052b12', good),
      pillDown: hex(sgPal('pillDown')) || pillText(light ? '#ffffff' : '#2b0505', bad),
    };
    return validatePalette(full).ok ? full : null;
  }
  // Палитра применимая: CSS-переменные виджета; ''/мусор — null (как было).
  function paletteCssVars(key, customPalette) {
    const p =
      key === 'custom'
        ? sanitizeCustomPalette(customPalette)
        : Object.hasOwn(PALETTES, key)
          ? PALETTES[key]
          : null;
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
      // П26DW-TI06: кольцо фокуса от фона палитры — чёрный или белый,
      // какой контрастнее (на любом фоне лучший из них >= 4,5:1).
      '--w-pal-focus':
        contrastRatio('#000000', p.bg) >= contrastRatio('#ffffff', p.bg) ? '#000000' : '#ffffff',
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
    // ПCX1-230: '__proto__'/'constructor' из битого store — не пресет.
    const preset = Object.hasOwn(WIDGET_PRESETS, presetKey) ? WIDGET_PRESETS[presetKey] : null;
    if (!preset?.settings) return null;
    // GV09: массив/не-plain current не разворачивается в settings.
    const curProto =
      current && typeof current === 'object' && !Array.isArray(current)
        ? Object.getPrototypeOf(current)
        : undefined;
    // HZ26: собственный '__proto__' не подменяет прототип settings.
    const out = {};
    if (curProto === Object.prototype || curProto === null)
      for (const k of Object.keys(current)) if (k !== '__proto__') out[k] = safeGet(current, k);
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
      // HZ27: reducedMotion 'false' строкой — не boolean, не включает.
      rotate: o.reducedMotion !== true,
      fpsCap: o.reducedMotion === true ? 0 : 30,
      // Неизвестный исход — не поражение: без win эффектов ни победы,
      // ни поражения не рисуем.
      outcome: o.win === true ? 'win' : o.win === false ? 'loss' : 'unknown',
      effects: o.win === true ? ['green-glow', 'confetti'] : o.win === false ? ['red-edge'] : [],
      note: 'Свой canvas-растеризатор (схематичная 3D-модель). three.js не добавлен: в приложении нет glTF-моделей, тяжёлая библиотека без моделей не даст честную картинку.',
    };
  }

  return Object.freeze({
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
    sanitizeCustomPalette,
    paletteCssVars,
    WIDGET_PRESETS,
    applyPreset,
    popupModelPlan,
  });
});
