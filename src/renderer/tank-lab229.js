// Blitz Stats 2.2.9 (ПКОН3/ПКОН4): конфигуратор сборки, честная броня,
// ранги ТТХ, сравнение до 8 танков, калькуляторы контейнеров.
// Чистый модуль без DOM. Честность: базовые ТТХ — из tank-specs.js
// (файлы игры, без экипажа/оборудования). Модификаторы конфигуратора —
// редактируемые проценты-оценка (подписано в UI), а не официальный
// справочник оборудования: игра точные значения в API не отдаёт.
// Броня: приведённая = номинальная / cos(угол), шанс пробития — модель
// равномерного разброса пробития ±25% (оценка, подписано), рикошет при
// угле >= 70° — тоже модель, не гарантия. Контейнеры: вероятности —
// чистая математика по шансу, который ввёл пользователь; официальный
// шанс WG для конкретного контейнера мы не выдумываем.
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
  // Строгий num: null/''/true/объекты — не цифры (Number(null)=0 врал:
  // перезарядка барабана показывалась «0 с» и была «лучшей»).
  function num(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v === 'string' && v.trim() !== '') {
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  }
  // ПBC4-230: проценты модификаторов ограничены в модуле, а не только
  // атрибутом input: -150% давало HP -500, +1e9% — скорость 500 млн км/ч.
  // Нижняя граница -90 (не -100): ноль/минус у HP и перезарядки невозможны.
  function clampPct(v) {
    const n = num(v);
    return n == null ? 0 : Math.max(-90, Math.min(100, n));
  }
  function specRow(specs, tankId) {
    const tanks = specs && (specs.tanks || specs);
    if (!tanks) return null;
    const row = tanks[String(tankId)] || tanks[Number(tankId)];
    return Array.isArray(row) ? row : null;
  }
  // mods: {penetration: 5, reload: -7} — суммарные проценты по полям.
  function applyBuild(spec, mods) {
    if (!Array.isArray(spec)) return null;
    const m = mods && typeof mods === 'object' ? mods : {};
    const rows = FIELDS.map((f) => {
      const rawBase = num(spec[f.idx]);
      const base = rawBase != null && rawBase > 0 ? rawBase : null;
      const pct = clampPct(m[f.key]);
      const value = base == null ? null : base * (1 + pct / 100);
      return {
        key: f.key,
        label: f.label,
        unit: f.unit,
        base,
        value: value == null ? null : Math.round(value * 100) / 100,
        delta: base == null || value == null ? null : Math.round((value - base) * 100) / 100,
        deltaPct: pct,
      };
    });
    // ДПМ пересчитываем из урона и перезарядки сборки, если оба известны
    // и орудие обычное (у барабана/дозарядки формула другая — не врём).
    const dmg = rows.find((r) => r.key === 'damage');
    const rel = rows.find((r) => r.key === 'reload');
    const dpm = rows.find((r) => r.key === 'dpm');
    if (
      dpm &&
      dmg &&
      rel &&
      dmg.value &&
      rel.value &&
      spec[9] === 0 &&
      (rel.deltaPct || dmg.deltaPct)
    ) {
      dpm.value = Math.round((dmg.value * 60) / rel.value);
      dpm.delta = dpm.base == null ? null : dpm.value - dpm.base;
      dpm.deltaPct = dpm.base ? Math.round(((dpm.value - dpm.base) / dpm.base) * 1000) / 10 : 0;
    }
    return {
      rows,
      note: 'Базовые ТТХ из файлов игры; проценты модификаторов — редактируемая оценка, точные значения оборудования игра в API не отдаёт.',
    };
  }
  function modsFromPresets(keys, overrides) {
    const out = {};
    // keys только массив: строка 'xrammerx'.includes('rammer') включала пресет.
    const selected = Array.isArray(keys) ? keys : [];
    const ov = overrides && typeof overrides === 'object' ? overrides : {};
    for (const mod of MODIFIERS) {
      if (!selected.includes(mod.key)) continue;
      for (const [field, pct] of Object.entries(mod.effects)) {
        const o = ov[mod.key + ':' + field];
        out[field] = (out[field] || 0) + (num(o) != null ? clampPct(o) : pct);
      }
    }
    return out;
  }
  function effectiveArmor(nominalMm, angleDeg) {
    const n = num(nominalMm);
    const a = num(angleDeg);
    if (n == null || n < 0 || a == null || Math.abs(a) >= 90) return null;
    return Math.round((n / Math.cos((Math.abs(a) * Math.PI) / 180)) * 10) / 10;
  }
  // Модель: пробитие снаряда равномерно в [pen*0.75, pen*1.25].
  function penChance(penMm, effArmorMm, angleDeg) {
    const pen = num(penMm);
    const armor = num(effArmorMm);
    const angle = num(angleDeg);
    if (pen == null || pen <= 0 || armor == null || armor < 0) return null;
    if (angle != null && Math.abs(angle) >= 70)
      return {
        chancePct: 0,
        ricochet: true,
        note: 'Угол >= 70°: по модели ББ без нормализации — рикошет (оценка). Реальный рикошет и нормализация зависят от типа снаряда: подкалиберный, кумулятивный (HEAT) и ОФ ведут себя иначе.',
      };
    const lo = pen * 0.75;
    const hi = pen * 1.25;
    const chance = armor <= lo ? 1 : armor >= hi ? 0 : (hi - armor) / (hi - lo);
    return {
      chancePct: Math.round(chance * 1000) / 10,
      ricochet: false,
      note: 'Модель ББ без нормализации: равномерный разброс пробития ±25%, приведённая броня nominal/cos(угол). Тип снаряда (подкалиберный/кумулятивный/ОФ) и нормализация меняют результат — оценка, не официальный расчёт игры.',
    };
  }
  function armorScheme(profile, angleDeg) {
    // profile: {armorHull:{front,side,rear}, armorTurret:{...}}
    if (!profile || typeof profile !== 'object') return null;
    const angle = num(angleDeg);
    const part = (p) =>
      p && typeof p === 'object'
        ? {
            front: effectiveArmor(p.front, angleDeg),
            side: effectiveArmor(p.side, angleDeg),
            rear: effectiveArmor(p.rear, angleDeg),
            // Копия, не общая ссылка: мутация результата вход не меняет.
            nominal: Object.assign({}, p),
          }
        : null;
    return {
      hull: part(profile.armorHull),
      turret: part(profile.armorTurret),
      // Битый/невозможный угол — null («—»), не замаскированный 0.
      angleDeg: angle == null || Math.abs(angle) >= 90 ? null : angle,
    };
  }
  // Ранги ТТХ среди танков того же уровня: ранг и перцентиль (лучше X%).
  function specRanks(specs, tankId) {
    const tanks = specs && (specs.tanks || specs);
    const me = specRow(specs, tankId);
    if (!tanks || !me) return null;
    // Уровень числовой: '10' и 10 — один уровень пиров.
    const tier = num(me[10]);
    const peers =
      tier == null
        ? [me]
        : Object.values(tanks).filter((r) => Array.isArray(r) && num(r[10]) === tier);
    const rows = FIELDS.map((f) => {
      const rawMine = num(me[f.idx]);
      const mine = rawMine != null && rawMine > 0 ? rawMine : null;
      // ТТХ строго положительные: отрицательная перезарядка пира не выигрывает.
      const vals = peers.map((r) => num(r[f.idx])).filter((v) => v != null && v > 0);
      if (mine == null || !vals.length)
        return {
          key: f.key,
          label: f.label,
          unit: f.unit,
          value: mine,
          rank: null,
          total: vals.length,
          percentile: null,
        };
      const better = vals.filter((v) => (f.better === 'low' ? v < mine : v > mine)).length;
      const worse = vals.filter((v) => (f.better === 'low' ? v > mine : v < mine)).length;
      return {
        key: f.key,
        label: f.label,
        unit: f.unit,
        value: mine,
        rank: better + 1,
        total: vals.length,
        // Единственный танк уровня: «лучше 0%» — ложь, перцентиль неизвестен.
        percentile: vals.length > 1 ? Math.round((worse / vals.length) * 100) : null,
      };
    });
    return {
      tier,
      peers: peers.length,
      rows,
      note: 'Ранг среди танков того же уровня по базовым ТТХ из файлов игры (без оборудования).',
    };
  }
  // Сравнение до 8 танков по базовым ТТХ; best — индексы лучших (ничья = несколько).
  function compareMany(specs, ids, names) {
    const list = (Array.isArray(ids) ? ids : []).slice(0, 8);
    const tanks = list.map((id) => ({
      id,
      name: (names && (names[String(id)] || names[Number(id)])) || 'Танк ' + id,
      spec: specRow(specs, id),
    }));
    const rows = FIELDS.concat([
      { key: 'tier', label: 'Уровень', idx: 10, unit: '', better: null },
    ]).map((f) => {
      const values = tanks.map((t) => {
        const v = t.spec ? num(t.spec[f.idx]) : null;
        return f.better && v != null && v <= 0 ? null : v;
      });
      let best = [];
      if (f.better) {
        const known = values.filter((v) => v != null);
        if (known.length) {
          const target = f.better === 'low' ? Math.min(...known) : Math.max(...known);
          best = values.map((v, i) => (v === target ? i : -1)).filter((i) => i >= 0);
        }
      }
      return { key: f.key, label: f.label, unit: f.unit, values, best };
    });
    return {
      tanks: tanks.map((t) => ({ id: t.id, name: t.name, hasSpecs: !!t.spec })),
      rows,
      note: 'Базовые ТТХ из файлов игры, без экипажа и оборудования. Нет данных — «—», не ноль.',
    };
  }
  // Контейнеры/розыгрыши: шанс вводит пользователь (официальный не выдумываем).
  // Гарантия — hard pity: счётчик сбрасывается при выпадении, на
  // guaranteedEvery-й попытке без выпадений предмет гарантирован.
  function containerCalc(input) {
    const i = input || {};
    const price = num(i.price);
    // Количество целое: 10.9 не режется молча до 10 — честный отказ (null).
    const count = num(i.count);
    const chancePct = num(i.chancePct);
    const guaranteedRaw =
      i.guaranteedEvery == null || i.guaranteedEvery === '' ? 0 : num(i.guaranteedEvery);
    if (
      count == null ||
      !Number.isInteger(count) ||
      count <= 0 ||
      chancePct == null ||
      chancePct < 0 ||
      chancePct > 100 ||
      guaranteedRaw == null ||
      !Number.isInteger(guaranteedRaw) ||
      guaranteedRaw < 0
    )
      return null;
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
      } else {
        // Большая выборка: ожидание по средней длине цикла усечённой
        // геометрии E[L]=(1-q^G)/p (при p=0 цикл ровно G).
        const cycle = p > 0 ? (1 - q ** guaranteedEvery) / p : guaranteedEvery;
        expected = count / cycle;
      }
      expected = Math.max(expected, guaranteed);
    } else {
      expected = count * p;
      probAtLeastOne = p >= 1 ? 1 : 1 - q ** count;
    }
    const totalCost = price != null && price >= 0 ? price * count : null;
    // Маленький шанс не округляется в 0%/0: если грубое округление даёт 0
    // при ненулевом значении — 3 значащие цифры вместо нуля.
    const roundKeep = (v, factor) => {
      const r = Math.round(v * factor) / factor;
      return r === 0 && v > 0 ? Number(v.toPrecision(3)) : r;
    };
    return {
      count,
      chancePct,
      expected: roundKeep(expected, 1000),
      probAtLeastOnePct: roundKeep(probAtLeastOne * 100, 10),
      guaranteed,
      totalCost,
      costPerExpected:
        totalCost != null && expected > 0 ? Math.round((totalCost / expected) * 100) / 100 : null,
      note:
        guaranteedEvery > 0
          ? 'Математика по введённому шансу с hard-pity гарантией: счётчик сбрасывается при выпадении, предмет гарантирован не позже каждой ' +
            guaranteedEvery +
            '-й попытки без выпадений. Если гарантия в игре устроена иначе — сверяйтесь с описанием контейнера; официальный шанс игра здесь не подтверждает.'
          : 'Математика по введённому шансу: ожидание = N×p, шанс хотя бы одного = 1−(1−p)^N. Официальный шанс конкретного контейнера игра здесь не подтверждает — сверяйтесь с описанием в игре.',
    };
  }
  function subscriptionCalc(input) {
    const i = input || {};
    const price = num(i.price);
    const days = Math.floor(num(i.days) || 0);
    const battlesPerDay = num(i.battlesPerDay);
    if (price == null || price < 0 || days <= 0) return null;
    return {
      price,
      days,
      perDay: Math.round((price / days) * 100) / 100,
      perBattle:
        battlesPerDay && battlesPerDay > 0
          ? Math.round((price / (days * battlesPerDay)) * 100) / 100
          : null,
      note: 'Цена за день/бой по вашим цифрам; выгода премиума зависит от ваших боёв и не гарантируется.',
    };
  }
  return {
    FIELDS,
    MODIFIERS,
    applyBuild,
    modsFromPresets,
    effectiveArmor,
    penChance,
    armorScheme,
    specRanks,
    compareMany,
    containerCalc,
    subscriptionCalc,
  };
});
