// Blitz Stats 2.2.9 (ПКОН3/ПКОН4): конфигуратор сборки, честная броня, ранги ТТХ, сравнение до 8 танков, калькуляторы контейнеров. Чистый модуль без DOM. Честность: базовые ТТХ — из tank-specs.js (файлы игры, без экипажа/оборудования). Модификаторы — редактируемые проценты-оценка (подписано в UI), не официальный справочник: игра точные значения в API не отдаёт.
// Броня: приведённая = номинальная / cos(угол), шанс пробития — модель равномерного разброса ±25% (оценка, подписано), рикошет при угле >= 70° — тоже модель. Контейнеры: математика по шансу пользователя, официальный шанс WG не выдумываем.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TankLab229 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  // spec: [hp, speed, view, alpha, pen, reload, dpm, priceType, price, gunType, tier, tankType]
  const FIELDS = [
    { key: 'hp', label: 'Прочность', idx: 0, unit: ' HP', better: 'high' },
    { key: 'speed', label: 'Скорость', idx: 1, unit: ' км/ч', better: 'high' },
    { key: 'viewRange', label: 'Обзор', idx: 2, unit: ' м', better: 'high' },
    { key: 'damage', label: 'Разовый урон', idx: 3, unit: '', better: 'high' },
    { key: 'penetration', label: 'Пробитие', idx: 4, unit: ' мм', better: 'high' },
    { key: 'reload', label: 'Перезарядка', idx: 5, unit: ' с', better: 'low' },
    { key: 'dpm', label: 'ДПМ', idx: 6, unit: '', better: 'high' },
  ];
  // Пресеты — типовые проценты, редактируются пользователем (оценка).
  const MODIFIERS = [
    { key: 'calibrated', label: 'Калиброванные снаряды', effects: { penetration: 5 } },
    { key: 'rammer', label: 'Досылатель', effects: { reload: -7 } },
    { key: 'ventilation', label: 'Вентиляция / экипаж', effects: { viewRange: 5, reload: -3 } },
    { key: 'optics', label: 'Просветлённая оптика', effects: { viewRange: 10 } },
    { key: 'armorKit', label: 'Усиленная броня / ремкомплект', effects: { hp: 5 } },
    { key: 'engine', label: 'Форсированный двигатель', effects: { speed: 5 } },
    { key: 'provision', label: 'Провизия (паёк)', effects: { viewRange: 3, reload: -3 } },
  ];
  // Строгий num: null/''/true/объекты — не цифры (Number(null)=0 врал: перезарядка барабана показывалась «0 с» и была «лучшей»).
  function num(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    // GU13-230 + HZ30: только десятичная запись, запятая — как точка (locale replay-analytics); '0x64' — не 100 мм брони.
    if (typeof v === 'string') {
      const raw = v.trim();
      const t = (
        /^[+-]?(?:\d+|\d{1,3}(?:[ \u00a0\u202f\u2009]\d{3})+)(?:[.,]\d*)?$/.test(raw)
          ? raw.replace(/[ \u00a0\u202f\u2009]/g, '')
          : raw
      ).replace(',', '.'); // ПDH0114D16-SW05 группировка тысяч строго по три («1 000»), битая «12 34» — null
      if (/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t)) {
        const n = Number(t);
        return Number.isFinite(n) ? n : null;
      }
    }
    return null;
  }
  function safeGet(o, k) {
    try {
      return o == null ? undefined : o[k];
    } catch {
      return undefined;
    } // HZ28
  }
  function safeOwn(o, k) {
    try {
      return Object.hasOwn(o, k);
    } catch {
      return false;
    }
  }
  // П28ML28-ML05: имя в сравнении лаборатории чистится тем же
  // правилом, что tankName сравнения танков: теги, Cf/bidi и
  // управляющие символы режутся, длина — 128 кодовых точек,
  // невидимое имя — честный fallback по id, не мусор в UI.
  function cleanTankName(v) {
    if (typeof v !== 'string') return null;
    const clean = [
      ...v.replace(/<[!]--[\s\S]*?(?:-->|$)|<\/?[A-Za-z][^>]*>?|<![^>]*>?/g, ' '),
    ] /*DH1814D16-ZGH02 только тегоподобное*/
      .filter((ch) => !/\p{Cf}/u.test(ch))
      .map((ch) => (ch.codePointAt(0) < 32 || ch.codePointAt(0) === 127 ? ' ' : ch))
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
    const visible = clean
      // biome-ignore lint/suspicious/noMisleadingCharacterClass: невидимки ловятся по одному, как tankName
      .replace(/\p{M}|[\uFE00-\uFE0F\u{E0100}-\u{E01EF}\u2800\u3164\u115F\uFFA0\u034F]/gu, '')
      .trim();
    return visible ? [...clean].slice(0, 128).join('') : null;
  }
  // HZ05/06: округление не переполняется в Infinity на огромных входах.
  function safeRound(v, factor) {
    if (!Number.isFinite(v)) return null;
    if (Math.abs(v) >= 1e15) return v;
    const r = Math.round(v * factor) / factor;
    return Number.isFinite(r) ? r : v;
  }
  // GU09-230: деньги конечны или null; округление не переполняется в Infinity.
  // 2.3.2: десятичная половина вверх, как розыгрыш (r2) и ТТХ: двоичное
  // Math.round(v*100)/100 давало 1,005 -> 1 и 4,015 -> 4,01.
  function moneyHalfUp232(v) {
    const dec = Math.abs(v).toFixed(10);
    const dot = dec.indexOf('.');
    let cents = BigInt(dec.slice(0, dot)) * 100n + BigInt(dec.slice(dot + 1, dot + 3));
    if (dec[dot + 3] >= '5') cents += 1n;
    return cents === 0n ? 0 : (v < 0 ? -Number(cents) : Number(cents)) / 100;
  }
  function money(v) {
    if (!Number.isFinite(v)) return null;
    if (Math.abs(v) >= 1e15) return v;
    const r = moneyHalfUp232(v);
    // II08/10-230: положительная сумма не округляется в ложный 0.
    return r === 0 && v !== 0 ? Number(v.toPrecision(3)) : r;
  }
  // DH1644-KW06: имя отдаётся как есть, экранирует потребитель (escHtml в UI). ПBC4-230: проценты модификаторов ограничены в модуле, а не только атрибутом input: -150% давало HP -500, +1e9% — скорость 500 млн км/ч. Нижняя граница -90 (не -100): ноль/минус у HP и перезарядки невозможны.
  function clampPct(v) {
    const n = num(v);
    return n == null ? 0 : Math.max(-90, Math.min(100, n));
  }
  // DH2144-U: физические капы ТТХ — те же, что tank-compare SPEC_CAPS/ SPEC_MINS: HP 1e9 и перезарядка 0,001 с не выигрывают ранги и не становятся базой сборки; невозможное — null («—»), не факт.
  // biome-ignore format: компактно (лимит 600 строк модуля)
  const SPEC_CAPS = { hp: [10, 10000], speed: [5, 120], viewRange: [50, 600], damage: [1, 2000], penetration: [1, 500], reload: [1, 60], dpm: [10, 10000] };
  // П23BV-GO07: паспортные поля целые, как tank-compare (прочность 2000,5 — не факт); скорость/перезарядка дробные по природе.
  const INT_KEYS = { hp: 1, viewRange: 1, damage: 1, penetration: 1, dpm: 1 };
  function round2HalfUpLab(n) {
    const s = String(n);
    const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
    if (!m) return Math.round(n * 100) / 100;
    const frac = (m[2] || '').padEnd(3, '0');
    let units = BigInt(m[1]) * 100n + BigInt(frac.slice(0, 2));
    if (frac[2] >= '5') units += 1n;
    return Number(units) / 100;
  } /* DH2349D16-ZKR05 */
  function specVal(key, v) {
    // П28OB28DH-OB04: ТТХ-строка — только строгая десятичная запись
    // (как strictNum фильтра и specNum сравнения): '1e3'/'1,5'/'+5'
    // в паспорте не факт; num() с запятой остаётся для ввода юзера.
    if (typeof v === 'string' && !/^-?\d+(\.\d+)?$/.test(v.trim())) return null;
    const n = num(v);
    const cap = SPEC_CAPS[key];
    if (n == null || !cap || n < cap[0] || n > cap[1]) return null;
    if (INT_KEYS[key] && !Number.isInteger(n)) return null;
    return key === 'speed' || key === 'reload' ? round2HalfUpLab(n) : n; // П29RK29-RK09 + DH2349D16-ZKR05 десятичный half-up 4,015 -> 4,02
  }
  // П28OB28DH-OB04: уровень ТТХ той же строгой формой, что поля.
  function specTier(v) {
    if (typeof v === 'string' && !/^-?\d+(\.\d+)?$/.test(v.trim())) return null;
    const n = num(v);
    return n != null && Number.isInteger(n) && n >= 1 && n <= 15
      ? n
      : null; /* DH1119D16-ZBQ06 ТТХ-справочник до XV, как exe-сравнение и фильтр; ранги specRanks кап XI держат отдельно */
  }
  // П29PF29-PF07: строковый код типа орудия — та же строгая форма.
  function gunCode(v) {
    return typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v;
  }
  // DH2349D16-ZKP08: перезарядка — факт только обычного орудия;
  // барабан/дозарядка и заданный битый код типа (9) — «—», как WM14.
  function reloadBlocked(spec) {
    const g = spec ? gunCode(safeGet(spec, 9)) : null;
    return g != null && g !== 0;
  } /* DH2349D16-ZKP08 */
  // П23BV-GO07: ДПМ обычного орудия сходится с альфой/перезарядкой (KB09 tank-compare): 9999 при уроне 400 и перезарядке 10 — null. Барабан/дозарядка и неполная строка — ДПМ самостоятельный факт.
  function dpmConsistentLab(spec, dpm) {
    if (dpm == null) return null;
    const gunType = spec ? gunCode(safeGet(spec, 9)) : null;
    if (gunType === 1 || gunType === 2) return dpm;
    const alpha = spec ? specVal('damage', safeGet(spec, 3)) : null;
    const reload = spec ? specVal('reload', safeGet(spec, 5)) : null;
    if (alpha == null || reload == null) return dpm;
    const expected = (alpha * 60) / reload;
    return Math.abs(dpm - expected) <= Math.max(1, expected * 0.02) ? dpm : null;
  }
  function canonTankIdNum(v) {
    /* DH2206D16-ZJK01 канон id как TankSpecs.get */
    let n = NaN;
    if (typeof v === 'number') n = v;
    else if (typeof v === 'bigint') n = v > 0n && v <= 9007199254740991n ? Number(v) : NaN;
    else if (typeof v === 'string') {
      const t = v.trim();
      if (/^[+]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) {
        const b = BigInt(t.replace(/^[+]/, ''));
        n = b <= 9007199254740991n ? Number(b) : NaN;
      } else if (/^[+]?\d+(?:\.(?:0|00|0{4,}))?$/.test(t)) {
        const b = BigInt(t.replace(/^[+]/, '').replace(/\.0+$/, ''));
        n = b <= 9007199254740991n ? Number(b) : NaN;
      } else if (
        /^[+]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t) &&
        t.replace(/\D/g, '').length <= 15
      )
        n = Number(t);
    }
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  function specRow(specs, tankId) {
    // HZ09: Symbol/объект id — нет строки, не throw на Number(Symbol).
    if (typeof tankId === 'bigint')
      tankId =
        tankId > 0n && tankId <= 9007199254740991n
          ? Number(tankId)
          : null; /* DH1846D16-ZGT02 bigint-id лаборатории — тот же танк; огромный — отказ */
    if (typeof tankId !== 'string' && typeof tankId !== 'number') return null;
    const tanks = specs && (safeGet(specs, 'tanks') || specs);
    if (!tanks || typeof tanks !== 'object') return null;
    // П25BN-NR01: '049', ' 49 ' и 49 — один танк и в поиске строки.
    // П28OB28DH-OB02: канонический ключ главнее алиаса при любой
    // форме запроса; только алиасы с разными строками — конфликт,
    // честно null, а не строка по форме записи id.
    const key = String(tankId).trim();
    const canonNum = canonTankIdNum(tankId); /* DH2206D16-ZJK01 */
    const canon = canonNum != null ? String(canonNum) : key;
    let row = safeOwn(tanks, canon) ? safeGet(tanks, canon) : null;
    if (!Array.isArray(row) && /^\d+$/.test(canon)) {
      let keys;
      try {
        keys = Object.keys(tanks);
      } catch {
        return null; // бросающий ownKeys таблицы — строки нет
      }
      const rows = keys
        .filter(
          (k) => canonTankIdNum(k) != null && String(canonTankIdNum(k)) === canon,
        ) /* DH2206D16-ZJK01 алиас ключа любой канон-формы */
        .map((k) => safeGet(tanks, k))
        .filter((r) => Array.isArray(r));
      const same = (r) => {
        try {
          return JSON.stringify(r) === JSON.stringify(rows[0]);
        } catch {
          return r === rows[0];
        }
      };
      row = rows.length && rows.every(same) ? rows[0] : null;
    }
    return Array.isArray(row) ? row : null;
  }
  // mods: {penetration: 5, reload: -7} — суммарные проценты по полям.
  function applyBuild(spec, mods) {
    if (!Array.isArray(spec)) return null;
    const m = mods && typeof mods === 'object' ? mods : {};
    const rows = FIELDS.map((f) => {
      const baseRaw = specVal(f.key, safeGet(spec, f.idx));
      const base =
        f.key === 'reload' && reloadBlocked(spec)
          ? null
          : f.key === 'dpm'
            ? dpmConsistentLab(spec, baseRaw)
            : baseRaw; // WM14
      const pct = clampPct(safeGet(m, f.key));
      const rawValue = base == null ? null : base * (1 + pct / 100);
      // DH2349D16-ZKP07: результат сборки не выходит за физические
      // капы ТТХ (HP 20000, скорость 240, перезарядка 0,1 — не факт);
      // дельта и процент — фактические после капа.
      const cap = SPEC_CAPS[f.key];
      const value =
        rawValue != null && Number.isFinite(rawValue) && cap
          ? Math.max(cap[0], Math.min(cap[1], rawValue))
          : null; /* DH2349D16-ZKP07 */
      const rounded = value == null ? null : safeRound(value, 100);
      // biome-ignore format: компактно (лимит 600 строк модуля)
      return { key: f.key, label: f.label, unit: f.unit, base, value: rounded, delta: base == null || rounded == null ? null : safeRound(rounded - base, 100), deltaPct: base == null || rounded == null ? pct : Math.round(((rounded / base) - 1) * 1000) / 10 };
    });
    // ДПМ пересчитываем из урона и перезарядки сборки, если оба известны и орудие обычное (у барабана/дозарядки формула другая — не врём).
    const dmg = rows.find((r) => r.key === 'damage');
    const rel = rows.find((r) => r.key === 'reload');
    const dpm = rows.find((r) => r.key === 'dpm');
    // П26EL-VC10 + П27GX-YA04: прямой процент ДПМ — поверх согласованного пересчёта, не вместо;
    // тип орудия неизвестен при изменённых уроне/перезарядке — ДПМ честно null, не база.
    const directPct = dpm
      ? clampPct(safeGet(m, 'dpm'))
      : 0; /* DH2349D16-ZKP07 прямой процент ДПМ — входной, не после капа */
    if (dpm && directPct) dpm.directMod = true;
    const gunType = gunCode(safeGet(spec, 9));
    const dpmGivenRaw = specVal(
      'dpm',
      safeGet(spec, 6),
    ); /* DH2349D16-ZKP07 заданный, но несходящийся ДПМ — карантин, не пересчёт в невозможное */
    // biome-ignore format: компактно (лимит строк модуля)
    if (dpm && dmg && rel && (rel.deltaPct || dmg.deltaPct) && gunType !== 0 && gunType !== 1 && gunType !== 2) {
      dpm.value = null;
      dpm.delta = null;
      dpm.deltaPct = null;
      // biome-ignore format: компактно (лимит строк модуля)
    } else if (dpm && dmg && rel && (rel.deltaPct || dmg.deltaPct)) {
      // П28OB28DH-OB01: барабан/дозарядка и неполная строка обычного
      // орудия — ДПМ масштабируется процентами урона/перезарядки от
      // известной базы, а не показывается прежним с дельтой 0.
      dpm.value =
        dpmGivenRaw != null && dpm.base == null
          ? null /* DH2349D16-ZKP07 несходящаяся строка: ДПМ честно «—» */
          : gunType === 0 && dmg.value && rel.value
            ? Math.round(((dmg.value * 60) / rel.value) * (1 + directPct / 100))
            : dpm.base == null
              ? null
              : Math.round(
                  dpm.base *
                    (1 + dmg.deltaPct / 100) *
                    (1 + directPct / 100) /
                    (1 + rel.deltaPct / 100),
                );
      if (dpm.value != null && (dpm.value < SPEC_CAPS.dpm[0] || dpm.value > SPEC_CAPS.dpm[1])) dpm.value = null; /* DH2349D16-ZKP07 ДПМ вне физического капа — не факт */
      if (!Number.isFinite(dpm.value)) dpm.value = null;
      dpm.delta = dpm.base == null || dpm.value == null ? null : dpm.value - dpm.base;
      // GU11-230: база неизвестна — deltaPct неизвестен (null), не 0.
      const rawDeltaPct =
        dpm.base && dpm.value != null ? ((dpm.value - dpm.base) / dpm.base) * 100 : null;
      // II32-230: переполнение процента — null, не Infinity.
      dpm.deltaPct =
        rawDeltaPct != null && Number.isFinite(rawDeltaPct)
          ? Math.round(rawDeltaPct * 10) / 10
          : null;
    }
    for (const r of rows) if (r.base == null || r.value == null) r.deltaPct = null; // П29QB29DH2106-QB08 как GU11
    // biome-ignore format: компактно (лимит 600 строк модуля)
    return { rows, note: 'Базовые ТТХ из файлов игры; проценты модификаторов — редактируемая оценка, точные значения оборудования игра в API не отдаёт.' };
  }
  function modsFromPresets(keys, overrides) {
    const out = {};
    // keys только массив: строка 'xrammerx'.includes('rammer') включала пресет. II18-230: элементы читаем через safeGet — бросающий getter ключа не роняет пресеты (includes дёргал его напрямую).
    const selected = new Set();
    if (Array.isArray(keys))
      for (let i = 0; i < keys.length; i++) {
        const k = safeGet(keys, i);
        if (typeof k === 'string') selected.add(k);
      }
    const ov = overrides && typeof overrides === 'object' ? overrides : {};
    for (const mod of MODIFIERS) {
      if (!selected.has(mod.key)) continue;
      for (const [field, pct] of Object.entries(mod.effects)) {
        const o = safeGet(ov, mod.key + ':' + field);
        out[field] = (out[field] || 0) + (num(o) != null ? clampPct(o) : pct);
      }
    }
    for (const f of Object.keys(out)) out[f] = clampPct(out[f]); // ПDH0144D16-TE11 сумма = применённая дельта
    return out;
  }
  function effectiveArmor(nominalMm, angleDeg) {
    const n = num(nominalMm);
    const a = num(angleDeg);
    if (n == null || n < 0 || n > 10000 || a == null || Math.abs(a) >= 90) return null; // DH1419D16-ZDW04 плита выше физического капа — null, как сравнение танков
    const eff = n / Math.cos((Math.abs(a) * Math.PI) / 180);
    return Number.isFinite(eff) && eff <= 10000 ? safeRound(eff, 10) : null; // DH1419D16-ZDW04 приведённая вне капа — null, не миллионы мм
  }
  // Модель: пробитие снаряда равномерно в [pen*0.75, pen*1.25].
  function penChance(penMm, effArmorMm, angleDeg) {
    const pen = num(penMm);
    const armor = num(effArmorMm);
    const angle = num(angleDeg);
    if (pen == null || pen <= 0 || armor == null || armor < 0) return null;
    // HZ08: угол задан, но не число — шанс неизвестен, не 100%.
    if (angleDeg != null && angle == null) return null;
    // II30-230: |угол|>=90 невозможен, как в effectiveArmor — null,
    // а не «рикошет» при 100°/720°.
    if (angle != null && Math.abs(angle) >= 90) return null;
    // FO06-230: брони нет (0 мм) — пробитие гарантировано, рикошета нет.
    // biome-ignore format: компактно (лимит 600 строк модуля)
    if (armor === 0) return { chancePct: 100, ricochet: false, note: 'Брони нет (0 мм): пробитие гарантировано по модели.' };
    // biome-ignore format: компактно (лимит 600 строк модуля)
    if (angle != null && Math.abs(angle) >= 70) return { chancePct: 0, ricochet: true, note: 'Угол >= 70°: по модели ББ без нормализации — рикошет (оценка). Реальный рикошет и нормализация зависят от типа снаряда: подкалиберный, кумулятивный (HEAT) и ОФ ведут себя иначе.' };
    // GU10-230: через отношение armor/pen — pen*1.25 переполнялся в
    // Infinity и шанс становился NaN на астрономических входах.
    const ratio = armor / pen;
    const chance = ratio <= 0.75 ? 1 : ratio >= 1.25 ? 0 : (1.25 - ratio) / 0.5;
    // II07-230: 99,98% не округляется в ложные 100 (и >0 — не в 0).
    let chancePct = Math.round(chance * 1000) / 10;
    if (chance < 1 && chancePct >= 100) chancePct = 99.9;
    if (chance > 0 && chancePct <= 0) chancePct = 0.1;
    // biome-ignore format: компактно (лимит 600 строк модуля)
    return { chancePct, ricochet: false, note: 'Модель ББ без нормализации: равномерный разброс пробития ±25%, приведённая броня nominal/cos(угол). Тип снаряда (подкалиберный/кумулятивный/ОФ) и нормализация меняют результат — оценка, не официальный расчёт игры.' };
  }
  function armorScheme(profile, angleDeg) {
    if (!profile || typeof profile !== 'object') return null;
    const angle = num(angleDeg);
    // HZ10: nominal — глубокая копия, вложенные объекты не общие.
    const deepCopy = (v, seen) => {
      if (!v || typeof v !== 'object') return v;
      const map = seen || new WeakMap();
      if (map.has(v)) return map.get(v);
      let isArr = false;
      try {
        isArr = Array.isArray(v);
      } catch {
        isArr = false;
      }
      const out = isArr ? [] : {};
      map.set(v, out);
      // П28ML28-ML11: Proxy с бросающим ownKeys — копия по известным
      // плитам брони через safeGet, а не throw всей схемы.
      let keys;
      try {
        keys = Object.keys(v);
      } catch {
        keys = ['front', 'side', 'sides', 'rear'].filter((k) => safeGet(v, k) !== undefined);
      }
      for (const k of keys)
        Object.defineProperty(out, k, {
          value: deepCopy(safeGet(v, k), map),
          enumerable: true,
          writable: true,
          configurable: true,
        });
      return out;
    };
    // biome-ignore format: компактно (лимит 600 строк модуля)
    const sideOf = (p) => { const okA = (x) => { const n = num(x); return n != null && n >= 0 && n <= 10000 ? n : null; }; const sd = okA(safeGet(p, 'side')); const sds = okA(safeGet(p, 'sides')); if (sd != null && sds != null && sd !== sds) return null; return sd != null ? sd : sds; }; // WM09 строковый борт как лоб/корма, конфликт side/sides — прочерк
    const part = (p) =>
      p && typeof p === 'object'
        ? {
            front: effectiveArmor(safeGet(p, 'front'), angleDeg),
            side: effectiveArmor(sideOf(p), angleDeg),
            rear: effectiveArmor(safeGet(p, 'rear'), angleDeg),
            nominal: deepCopy(p),
          }
        : null;
    // Битый/невозможный угол — null («—»), не замаскированный 0.
    // biome-ignore format: компактно (лимит 600 строк модуля)
    return { hull: part(safeGet(profile, 'armorHull')), turret: part(safeGet(profile, 'armorTurret')), angleDeg: angle == null || Math.abs(angle) >= 90 ? null : Math.abs(angle) };
  }
  // Ранги ТТХ среди танков того же уровня: ранг и перцентиль (лучше X%).
  function specRanks(specs, tankId) {
    // П28ML28-ML04: сам танк — только канонический положительный
    // safe-integer id, как пиры PV01 и сравнение танков: 0/abc/-5/
    // дробный/огромный id ранга «1 из 1» не получает.
    const canonKey = (k) => {
      /* DH2206D16-ZJK01 */
      const n = canonTankIdNum(k);
      return n != null ? String(n) : String(k).trim();
    };
    const selfCanon =
      typeof tankId === 'string' || typeof tankId === 'number' || typeof tankId === 'bigint'
        ? canonKey(tankId)
        : ''; /* DH1846D16-ZGT02 */
    if (!/^\d+$/.test(selfCanon) || selfCanon === '0' || !Number.isSafeInteger(Number(selfCanon)))
      return null;
    // II16-230: бросающий getter tanks — нет таблицы, не throw.
    const tanks = specs && (safeGet(specs, 'tanks') || specs);
    const me = specRow(specs, tankId);
    if (!tanks || typeof tanks !== 'object' || !me) return null;
    // Уровень числовой: '10' и 10 — один уровень пиров. DH2144-U: потолок XI (Update 2.0), уровень 12 пиров не создаёт и не показывается фактом — как tank-compare MAX_TIER=11.
    const tierRaw = specTier(safeGet(me, 10));
    const tier =
      tierRaw != null && Number.isInteger(tierRaw) && tierRaw >= 1 && tierRaw <= 11
        ? tierRaw
        : null;
    // DH2144-U: уровень вне 1..11 — рангов нет совсем (null), а не
    // «ранг 1 из 1» у невозможного танка.
    if (tier == null) return null;
    // DH1609-JZ09: ключи 49 и «049» — один танк: пир не удваивается канонизацией id (как DH2144-U в остальных местах). П25BN-NR01: пир по каноническому id ровно один, а сам танк входит
    // в пиров своей строкой при любой форме ключа ('049'/'49'): ранг не больше total, перцентиль в 0..100. Огромный ключ не сливается через Number в чужой id.
    const peerByCanon = new Map();
    let tankKeys;
    try {
      tankKeys = Object.keys(tanks);
    } catch {
      return null; // П28ML28-ML11: бросающий ownKeys таблицы — рангов нет
    }
    for (const k of tankKeys) {
      const canon = canonKey(k);
      // DH2219-PV01: пир только по каноническому положительному целому id:
      // ключи abc/0/-5 с валидной строкой ТТХ фантомных пиров не создают.
      // П29QB29DH2106-QB07: пир только safe-integer; конфликт алиасов — пир неизвестен.
      if (!/^\d+$/.test(canon) || canon === '0' || !Number.isSafeInteger(Number(canon))) continue;
      const peerRow = safeGet(tanks, k);
      if (!peerByCanon.has(canon)) peerByCanon.set(canon, peerRow);
      else {
        const prev = peerByCanon.get(canon);
        let sameRow = prev === peerRow;
        if (!sameRow) {
          try {
            sameRow = JSON.stringify(prev) === JSON.stringify(peerRow);
          } catch {
            sameRow = false;
          }
        }
        if (!sameRow) peerByCanon.set(canon, null);
      }
    }
    peerByCanon.set(selfCanon, me);
    const peers = [...peerByCanon.values()].filter(
      (r) => Array.isArray(r) && specTier(safeGet(r, 10)) === tier,
    );
    const rows = FIELDS.map((f) => {
      const mineRaw = specVal(f.key, safeGet(me, f.idx));
      const mine =
        f.key === 'reload' && reloadBlocked(me)
          ? null
          : f.key === 'dpm'
            ? dpmConsistentLab(me, mineRaw)
            : mineRaw; // WM14
      // DH2144-U: пир вне физических капов в ранги не входит.
      const vals = peers
        .map((r) => {
          const v = specVal(f.key, safeGet(r, f.idx));
          return f.key === 'reload' && reloadBlocked(r)
            ? null
            : f.key === 'dpm'
              ? dpmConsistentLab(r, v)
              : v; // WM14
        })
        .filter((v) => v != null); // DH1644-KW03
      // biome-ignore format: компактно (лимит 600 строк модуля)
      if (mine == null || !vals.length) return { key: f.key, label: f.label, unit: f.unit, value: mine, rank: null, total: vals.length, percentile: null };
      const better = vals.filter((v) => (f.better === 'low' ? v < mine : v > mine)).length;
      const worse = vals.filter((v) => (f.better === 'low' ? v > mine : v < mine)).length;
      const ties = vals.length - better - worse; // включая себя
      // Единственный танк уровня: «лучше 0%» — ложь, перцентиль неизвестен.
      // ПEY4-230 (EY09): знаменатель без себя, ничьи — половина: лучший из 2 — 100%, не 50%.
      // biome-ignore format: компактно (лимит 600 строк модуля)
      return { key: f.key, label: f.label, unit: f.unit, value: mine, rank: better + 1, total: vals.length, percentile: vals.length > 1 ? Math.min(better > 0 ? 99 : 100, Math.max(worse + (ties - 1) / 2 > 0 ? 1 : 0, Math.round(((worse + (ties - 1) / 2) / (vals.length - 1)) * 100))) : null /* DH2349D16-ZKP06 ранг 2 не печатается перцентилем 100, не лучший — не 0 */ };
    });
    // biome-ignore format: компактно (лимит 600 строк модуля)
    return { tier, peers: peers.length, rows, note: 'Ранг среди танков того же уровня по базовым ТТХ из файлов игры (без оборудования).' };
  }
  // Сравнение до 8 танков по базовым ТТХ; best — индексы лучших (ничья = несколько).
  function compareMany(specs, ids, names) {
    // CQ17 + II03/04-230: 1 и '1' — один танк; невалидные id
    // (null/Symbol/объект/true/NaN) не занимают 8 слотов сравнения.
    const seenIds = new Set();
    const unique = [];
    // DH1609-JZ08: паритет tank-compare — усечение сверх восьми,
    // невалидные id и дубли называются числом, а не теряются молча.
    let invalid = 0;
    let duplicates = 0;
    let idsLen = 0;
    try {
      if (Array.isArray(ids)) idsLen = safeGet(ids, 'length') || 0;
    } catch {
      idsLen = 0;
    }
    const inputCapped = idsLen > 100000; // П28ML28-ML12: кап входа назван
    if (idsLen > 0)
      for (let i = 0; i < Math.min(idsLen, 100000); i++) {
        const raw = safeGet(ids, i);
        // П25BN-NR02: как tank-compare — только положительный safe
        // integer в канонической записи; огромный id dropped (invalid),
        // не сливается в 1e+21 и не становится именем танка.
        const id = canonTankIdNum(raw); /* DH2206D16-ZJK01 канон id сравнения как ТТХ */
        if (id == null) {
          invalid++;
          continue;
        }
        if (seenIds.has(id)) {
          duplicates++;
          continue;
        }
        seenIds.add(id);
        unique.push(id);
      }
    const list = unique.slice(0, 8);
    const tanks = list.map((id) => {
      // ПEY4-230 (EY05): имя — только own-key строка; '__proto__' не объект.
      let name = null;
      if (names && typeof names === 'object') {
        let nameKeys = [];
        try {
          nameKeys = Object.keys(names);
        } catch {
          nameKeys = [];
        }
        const nameVals = nameKeys
          .filter((k) => /^\d+$/.test(k.trim()) && Number(k.trim()) === id)
          .map((k) => (safeOwn(names, k) ? safeGet(names, k) : undefined))
          .filter(
            (x) => x !== undefined,
          ); /* DH2034D16-ZIJ01 алиас ключа имени как tankName, конфликт — fallback */
        const v = nameVals.length && nameVals.every((x) => x === nameVals[0]) ? nameVals[0] : null;
        // П25CG-PB07 + П28ML28-ML05: имя чистится как tankName;
        // пробелы/невидимки — безымянный танк, подпись по id.
        name = cleanTankName(v);
      }
      const label = 'Танк ' + id;
      return { id, name: name || label, spec: specRow(specs, id) };
    });
    const rows = FIELDS.concat([
      { key: 'tier', label: 'Уровень', idx: 10, unit: '', better: null },
      // П23BV-GO07: тип орудия объясняет перезарядку «—» барабана.
      { key: 'gunType', label: 'Тип орудия', idx: 9, unit: '', better: null },
    ]).map((f) => {
      const values = tanks.map((t) => {
        if (f.key === 'gunType') {
          const g = t.spec ? gunCode(safeGet(t.spec, 9)) : null;
          return g === 0 ? 'Обычное' : g === 1 ? 'Барабан' : g === 2 ? 'Дозарядка' : null;
        }
        // П28OB28DH-OB04: сырое значение в specVal — форма строки
        // ('1e3') не теряется через num() до строгой проверки.
        const v = t.spec ? safeGet(t.spec, f.idx) : null;
        // DH1119D16-ZBQ06: tier ТТХ 1..15 целое (справочник до XV),
        // иначе «—»; остальные ТТХ — в физических капах, как tank-compare.
        if (f.key === 'tier') return specTier(safeGet(t.spec, 10));
        const sv = specVal(f.key, v);
        return f.key === 'reload' && reloadBlocked(t.spec)
          ? null
          : f.key === 'dpm'
            ? dpmConsistentLab(t.spec, sv)
            : sv; // WM14
      });
      let best = [];
      if (f.better) {
        const known = values.filter((v) => v != null);
        // DH2144-U: «лучший» только когда известны ВСЕ значения и
        // танков минимум два: один известный без соперника и танк
        // без ТТХ best не получают (как tank-compare DF27/JD15).
        if (known.length >= 2 && known.length === tanks.length) {
          const target = f.better === 'low' ? Math.min(...known) : Math.max(...known);
          best = values.map((v, i) => (v === target ? i : -1)).filter((i) => i >= 0);
        }
      }
      return { key: f.key, label: f.label, unit: f.unit, values, best };
    });
    // DH1609-JZ08: hasSpecs — хотя бы одно валидное поле паспорта,
    // строка из одних null (уровень 99, тип орудия 9) — нет ТТХ.
    // biome-ignore format: компактно (лимит 600 строк модуля)
    const hasSpecsOf = (t) => !!t.spec && (FIELDS.some((f) => (f.key === 'reload' && reloadBlocked(t.spec) ? false : f.key === 'dpm' ? dpmConsistentLab(t.spec, specVal(f.key, safeGet(t.spec, f.idx))) != null : specVal(f.key, safeGet(t.spec, f.idx)) != null)) /* DH2349D16-ZKP08 */ || (specTier(safeGet(t.spec, 10)) != null) || [0, 1, 2].includes(gunCode(safeGet(t.spec, 9)))); // WM06
    // biome-ignore format: компактно (лимит 600 строк модуля)
    return { tanks: tanks.map((t) => ({ id: t.id, name: t.name, hasSpecs: hasSpecsOf(t) })), rows, truncated: unique.length > list.length, truncatedCount: unique.length - list.length, omitted: unique.length - list.length, dropped: invalid + duplicates, duplicates, inputCapped, note: 'Базовые ТТХ из файлов игры, без экипажа и оборудования. Нет данных — «—», не ноль.' };
  }
  // Контейнеры/розыгрыши: шанс вводит пользователь (официальный не выдумываем).
  // Гарантия — hard pity: счётчик сбрасывается при выпадении, на
  // guaranteedEvery-й попытке без выпадений предмет гарантирован.
  function containerCalc(input) {
    // II17-230: снимок полей через safeGet — бросающий getter не throw.
    const i = input && typeof input === 'object' ? input : {};
    const priceRaw = safeGet(i, 'price');
    const price = num(priceRaw);
    if (priceRaw != null && priceRaw !== '' && price == null) return null; // П29QB29DH2106-QB09
    // Количество целое: 10.9 не режется молча до 10 — честный отказ (null).
    const count = num(safeGet(i, 'count'));
    // ПCX5-230: chance — алиас chancePct (проценты); при chance=0
    // ожидание честно даёт hard-pity, а не null.
    const chanceRaw = safeGet(i, 'chancePct');
    const chancePct = num(chanceRaw != null && chanceRaw !== '' ? chanceRaw : safeGet(i, 'chance'));
    const guaranteedIn = safeGet(i, 'guaranteedEvery');
    const guaranteedRaw = guaranteedIn == null || guaranteedIn === '' ? 0 : num(guaranteedIn);
    // П26DJ-RY06: кап как у соседних калькуляторов: без экспоненты в note/UI.
    // biome-ignore format: компактно (лимит 600 строк модуля)
    if (count == null || !Number.isInteger(count) || count <= 0 || chancePct == null || chancePct < 0 || chancePct > 100 || guaranteedRaw == null || !Number.isInteger(guaranteedRaw) || guaranteedRaw < 0 || count > 100000 || guaranteedRaw > 100000 || (price != null && (price < 0 || price > 1e9))) return null;
    const guaranteedEvery = guaranteedRaw;
    const p = chancePct / 100;
    const q = 1 - p;
    const guaranteed = guaranteedEvery > 0 ? Math.floor(count / guaranteedEvery) : 0;
    let expected;
    let probAtLeastOne;
    if (guaranteedEvery > 0) {
      probAtLeastOne = count >= guaranteedEvery ? 1 : 1 - q ** count;
      if (count * guaranteedEvery <= 2000000) {
        // Точный DP по счётчику попыток без выпадений.
        let dist = new Array(guaranteedEvery).fill(0);
        dist[0] = 1;
        expected = 0;
        for (let pull = 0; pull < count; pull++) {
          const pityMass = dist[guaranteedEvery - 1];
          const success = pityMass + p * (1 - pityMass);
          expected += success;
          const next = new Array(guaranteedEvery).fill(0);
          next[0] = success;
          for (let c = 0; c < guaranteedEvery - 1; c++) next[c + 1] = dist[c] * q;
          dist = next;
        }
      } else if (p === 0) {
        // II05-230: при p=0 успехи — только pity: ровно floor(count/G),
        // аппроксимация count/G выдумывала 0,003 при count<G.
        expected = guaranteed;
      } else {
        // Большая выборка: ожидание по средней длине цикла усечённой
        // геометрии E[L]=(1-q^G)/p.
        const cycle = (1 - q ** guaranteedEvery) / p;
        expected = count / cycle;
      }
      expected = Math.max(expected, guaranteed);
    } else {
      expected = count * p;
      probAtLeastOne = p >= 1 ? 1 : 1 - q ** count;
    }
    // II09-230: деньги через money() — 0,1*3 = 0,3, не 0,3000…04.
    const totalCost = price != null && price >= 0 ? money(price * count) : null;
    // FO06-230: переполнение (цена 1e308 x 1e9) — честный отказ, не
    // Infinity, который JSON покажет как null при живом расчёте.
    // GU09-230: costPerExpected тоже переполняется (1e308 / 1e-5).
    const costPerExpected = totalCost != null && expected > 0 ? money(totalCost / expected) : null;
    // biome-ignore format: компактно (лимит 600 строк модуля)
    if ((price != null && price >= 0 && !Number.isFinite(totalCost)) || !Number.isFinite(expected) || !Number.isFinite(guaranteed) || (totalCost != null && expected > 0 && costPerExpected == null)) return null;
    // Маленький шанс не округляется в 0%/0: если грубое округление даёт 0
    // при ненулевом значении — 3 значащие цифры вместо нуля.
    const roundKeep = (v, factor) => {
      const r = safeRound(v, factor); // HZ07: без Infinity из округления
      return r === 0 && v > 0 ? Number(v.toPrecision(3)) : r;
    };
    // II06-230: шанс <100% не округляется в ложные 100.
    let probPct = roundKeep(probAtLeastOne * 100, 10);
    if (probAtLeastOne < 1 && probPct >= 100) probPct = 99.9;
    // biome-ignore format: компактно (лимит 600 строк модуля)
    const expectedShown = expected < count && roundKeep(expected, 1000) >= count ? count - 0.001 : roundKeep(expected, 1000); // ожидание ниже максимума не округляется в максимум
    return {
      count,
      chancePct,
      expected: expectedShown,
      probAtLeastOnePct: probPct,
      guaranteed,
      totalCost,
      costPerExpected,
      note:
        guaranteedEvery > 0
          ? 'Математика по введённому шансу с hard-pity гарантией: счётчик сбрасывается при выпадении, предмет гарантирован не позже каждой ' +
            guaranteedEvery +
            '-й попытки без выпадений. Если гарантия в игре устроена иначе — сверяйтесь с описанием контейнера; официальный шанс игра здесь не подтверждает.'
          : 'Математика по введённому шансу: ожидание = N×p, шанс хотя бы одного = 1−(1−p)^N. Официальный шанс конкретного контейнера игра здесь не подтверждает — сверяйтесь с описанием в игре.',
    };
  }
  function subscriptionCalc(input) {
    const i = input && typeof input === 'object' ? input : {}; // II17-230
    const price = num(safeGet(i, 'price'));
    // FO06-230: дробные дни (30.9) не режутся молча до 30.
    const days = num(safeGet(i, 'days'));
    const battlesRaw = safeGet(i, 'battlesPerDay');
    const battlesPerDay = num(battlesRaw);
    if (battlesRaw != null && battlesRaw !== '' && battlesPerDay == null) return null; // QB09
    // П29PL29-PL04: капы как containerCalc — цена до 1e9, дни до 3650,
    // бои в день целые до 10000; астрономические значения не факт.
    if (
      price == null ||
      price < 0 ||
      price > 1e9 ||
      days == null ||
      !Number.isInteger(days) ||
      days <= 0 ||
      days > 3650 ||
      (battlesPerDay != null &&
        (!Number.isInteger(battlesPerDay) || battlesPerDay < 0 || battlesPerDay > 10000))
    )
      return null;
    const denom = battlesPerDay && battlesPerDay > 0 ? days * battlesPerDay : null;
    const perBattle = denom ? money(price / denom) : null;
    // GU09-230 + П25CG-PB08: переполнение знаменателя в Infinity даёт
    // цену боя ровно 0 при положительной цене — честный отказ, как
    // соседний калькулятор контейнеров, а не выдуманный ноль.
    if (battlesPerDay && battlesPerDay > 0 && (perBattle == null || !Number.isFinite(denom)))
      return null;
    if (price > 0 && perBattle === 0) return null;
    // biome-ignore format: компактно (лимит 600 строк модуля)
    return { price, days, perDay: money(price / days), perBattle, note: 'Цена за день/бой по вашим цифрам; выгода премиума зависит от ваших боёв и не гарантируется.' };
  }
  // GU12-230: наружу — копии таблиц; мутация экспортированного пресета
  // не меняет расчёт modsFromPresets для всех остальных.
  // biome-ignore format: компактно (лимит 600 строк модуля)
  const api = { applyBuild, modsFromPresets, effectiveArmor, penChance, armorScheme, specRanks, compareMany, containerCalc, subscriptionCalc };
  Object.defineProperties(api, {
    FIELDS: { enumerable: true, get: () => FIELDS.map((f) => Object.assign({}, f)) },
    MODIFIERS: {
      enumerable: true,
      get: () =>
        MODIFIERS.map((m) => Object.assign({}, m, { effects: Object.assign({}, m.effects) })),
    },
  });
  return Object.freeze(api); // HZ29
});
