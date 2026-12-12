// Blitz Stats 2.2.9 (ПФТ + знаки + gun-marks): чистый модуль без DOM.
// Фильтр танков кнопками: уровни I–XI, нации, классы, роли, знаки
// классности. Комбинируемый (внутри группы — ИЛИ, между группами — И),
// выбор переживает перерендер/обновление 1 с: состояние живёт вне DOM,
// выбранный танк в сравнении/Tankopedia никогда не сбрасывается фильтром
// (keepSelected). Роли — наша честная классификация по классу и базовым
// ТТХ (скорость/альфа), НЕ официальные роли Update 2.0: в интерфейсе
// подписано «роль по ТТХ (оценка)». Знаки: 1=III, 2=II, 3=I, 4=Мастер —
// иконками из комплекта, для всех танков. Gun-marks трекер: окно
// последних 50 боёв на танке из реплеев, средний боевой XP, выпадающий
// (самый старый) бой и нужный XP следующего боя для удержания среднего;
// официальный процент отметок не выдумывается (пороги WG в реплее нет).
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TankFilter229 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const ROMAN = {
    1: 'I',
    2: 'II',
    3: 'III',
    4: 'IV',
    5: 'V',
    6: 'VI',
    7: 'VII',
    8: 'VIII',
    9: 'IX',
    10: 'X',
    11: 'XI',
    12: 'XII',
    13: 'XIII',
    14: 'XIV',
    15: 'XV',
  };
  const TIERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const NATIONS = [
    'ussr',
    'germany',
    'usa',
    'uk',
    'france',
    'china',
    'japan',
    'czech',
    'sweden',
    'poland',
    'italy',
    'european',
    'other',
  ];
  const TYPES = ['heavyTank', 'mediumTank', 'lightTank', 'AT-SPG', 'SPG'];
  const ROLES = [
    { key: 'assault', label: 'Штурмовой' },
    { key: 'positional', label: 'Позиционный' },
    { key: 'cavalry', label: 'Кавалерия' },
    { key: 'universal', label: 'Универсальный' },
    { key: 'scout', label: 'Разведчик' },
    { key: 'sniper', label: 'Снайпер' },
    { key: 'destroyer', label: 'Истребитель' },
    { key: 'support', label: 'Поддержка' },
  ];
  const MASTERY = {
    1: { label: 'Знак классности 3-й степени', short: 'III', icon: 'markOfMasteryIII.webp' },
    2: { label: 'Знак классности 2-й степени', short: 'II', icon: 'markOfMasteryII.webp' },
    3: { label: 'Знак классности 1-й степени', short: 'I', icon: 'markOfMasteryI.webp' },
    4: { label: 'Знак классности «Мастер»', short: 'Мастер', icon: 'markOfMastery.webp' },
  };
  function masteryInfo(m) {
    if (typeof m === 'boolean' || m == null || m === '') return null;
    const v = Number(m);
    return Number.isInteger(v) && MASTERY[v] ? Object.assign({ value: v }, MASTERY[v]) : null;
  }
  // specs: строка tank-specs [hp, speed, view, alpha, pen, reload, dpm, ...]
  function roleOf(row, spec) {
    const type = row && row.type;
    const speed = Array.isArray(spec) ? Number(spec[1]) : NaN;
    const alpha = Array.isArray(spec) ? Number(spec[3]) : NaN;
    if (type === 'lightTank') return 'scout';
    if (type === 'SPG') return 'support';
    if (!Array.isArray(spec)) return null; // без ТТХ роль не выдумываем
    const tierRaw = Number((row && row.tier) || spec[10]);
    const tier = Number.isInteger(tierRaw) && tierRaw >= 1 && tierRaw <= 15 ? tierRaw : null;
    if (type === 'AT-SPG') {
      // Без уровня порог альфы неизвестен — роль не угадываем по tier=10.
      if (tier == null || !Number.isFinite(alpha)) return null;
      return alpha >= 50 * tier ? 'destroyer' : 'sniper';
    }
    if (type === 'heavyTank')
      return Number.isFinite(speed) && speed < 40 ? 'positional' : 'assault';
    if (type === 'mediumTank')
      return Number.isFinite(speed) && speed >= 55 ? 'cavalry' : 'universal';
    return null;
  }
  function emptyFilter() {
    return { tiers: [], nations: [], types: [], roles: [], mastery: [] };
  }
  function cleanList(v, allowed) {
    if (!Array.isArray(v)) return [];
    const out = [];
    for (const x of v) {
      if (typeof x === 'boolean' || x == null || x === '') continue;
      const k = allowed === TIERS || allowed === 'mastery' ? Number(x) : String(x);
      // Новое в игре (нация/тип/уровень XII+) фильтруется, а не молча
      // отбрасывается: токен — безопасный идентификатор, уровень 1..15.
      const ok =
        allowed === 'mastery'
          ? [0, 1, 2, 3, 4].includes(k)
          : allowed === TIERS
            ? Number.isInteger(k) && k >= 1 && k <= 15
            : /^[A-Za-z0-9_-]{1,32}$/.test(k);
      if (ok && !out.includes(k)) out.push(k);
    }
    return out;
  }
  function normalizeFilter(raw) {
    const f = raw && typeof raw === 'object' ? raw : {};
    // Совместимость со старым vehFilter {nation,tier,type} (одно значение).
    const tiers = cleanList(f.tiers, TIERS);
    if (!tiers.length && f.tier) tiers.push(...cleanList([f.tier], TIERS));
    const nations = cleanList(f.nations, NATIONS);
    if (!nations.length && f.nation) nations.push(...cleanList([f.nation], NATIONS));
    const types = cleanList(f.types, TYPES);
    if (!types.length && f.type) types.push(...cleanList([f.type], TYPES));
    return {
      tiers,
      nations,
      types,
      roles: cleanList(
        f.roles,
        ROLES.map((r) => r.key),
      ),
      mastery: cleanList(f.mastery, 'mastery'),
    };
  }
  function toggleFilter(filter, group, value) {
    const f = normalizeFilter(filter);
    if (!Object.hasOwn(f, group)) return f;
    const v = group === 'tiers' || group === 'mastery' ? Number(value) : String(value);
    const i = f[group].indexOf(v);
    if (i >= 0) f[group].splice(i, 1);
    else f[group].push(v);
    return normalizeFilter(f);
  }
  function isActive(filter) {
    const f = normalizeFilter(filter);
    return (
      f.tiers.length + f.nations.length + f.types.length + f.roles.length + f.mastery.length > 0
    );
  }
  // specOf(row) -> строка ТТХ или null; masteryOf(row) -> 0..4|null.
  function matches(row, filter, specOf, masteryOf) {
    if (!row) return false;
    const f = normalizeFilter(filter);
    if (f.tiers.length && !f.tiers.includes(Number(row.tier))) return false;
    if (f.nations.length && !f.nations.includes(String(row.nation || ''))) return false;
    if (f.types.length && !f.types.includes(String(row.type || ''))) return false;
    if (f.roles.length) {
      const role = roleOf(row, typeof specOf === 'function' ? specOf(row) : null);
      if (!role || !f.roles.includes(role)) return false;
    }
    if (f.mastery.length) {
      const m = typeof masteryOf === 'function' ? masteryOf(row) : row.mastery;
      if (typeof m === 'boolean' || m == null || m === '') return false; // неизвестно != без знака
      const v = Number(m);
      if (!Number.isInteger(v) || v < 0 || v > 4 || !f.mastery.includes(v)) return false;
    }
    return true;
  }
  function applyFilter(rows, filter, specOf, masteryOf) {
    return (Array.isArray(rows) ? rows : []).filter((r) => matches(r, filter, specOf, masteryOf));
  }
  // Список опций сравнения/Tankopedia: фильтр применяется, но выбранный
  // танк остаётся в списке всегда — обновление/фильтр выбор не сбрасывает.
  function keepSelected(rows, filter, selectedId, specOf, masteryOf) {
    const list = Array.isArray(rows) ? rows : [];
    const kept = applyFilter(list, filter, specOf, masteryOf);
    if (
      selectedId != null &&
      selectedId !== '' &&
      !kept.some((r) => String(r.tankId != null ? r.tankId : r.id) === String(selectedId))
    ) {
      const sel = list.find(
        (r) => String(r.tankId != null ? r.tankId : r.id) === String(selectedId),
      );
      if (sel) return [sel].concat(kept);
    }
    return kept;
  }
  // Gun-marks трекер по реплеям одного танка. battles: [{xp|baseXp, ts|date}]
  // в любом порядке. Окно — последние 50 боёв с известным боевым XP.
  // neededNextXp: XP следующего боя, чтобы средний окна не упал после
  // выпадения самого старого боя окна (null — окно ещё не полное).
  function pluralBattles(n) {
    const d = n % 10,
      h = n % 100;
    return d === 1 && h !== 11 ? 'боя' : d >= 2 && d <= 4 && (h < 12 || h > 14) ? 'боёв' : 'боёв';
  }
  // Отметки считаются только по случайным соло-боям: roomTypeId=1 и без взвода.
  function gunMarkEligibleBattle(b) {
    if (!b) return false;
    if (b.roomTypeId != null && Number(b.roomTypeId) !== 1) return false;
    if (b.platoon != null && b.platoon !== 0 && b.platoon !== false) return false;
    if (Number(b.platoonSize) > 1) return false;
    return true;
  }
  function gunMarksWindow(battles, windowSize) {
    const size = Number.isInteger(windowSize) && windowSize > 0 ? windowSize : 50;
    const seen = new Set();
    const rows = (Array.isArray(battles) ? battles : [])
      .filter(gunMarkEligibleBattle)
      .map((b) => {
        const raw = b.baseXp != null ? b.baseXp : b.xp;
        if (typeof raw === 'boolean' || raw == null || raw === '') return null;
        const xp = Number(raw);
        if (!Number.isFinite(xp) || xp < 0 || xp > 5000) return null; // выброс/опечатка не травит среднее
        const aid = b.arenaId != null ? String(b.arenaId) : b.id != null ? String(b.id) : null;
        if (aid) {
          if (seen.has(aid)) return null;
          seen.add(aid);
        }
        const ts = b.ts != null ? Number(b.ts) : Date.parse(b.date || '');
        return { xp, ts: Number.isFinite(ts) ? ts : 0 };
      })
      .filter(Boolean)
      .sort((a, b) => a.ts - b.ts);
    const win = rows.slice(-size);
    const n = win.length;
    const sum = win.reduce((s, b) => s + b.xp, 0);
    const avgXp = n ? sum / n : null;
    const dropping = n === size ? win[0] : null;
    return {
      windowSize: size,
      battles: n,
      totalBattles: rows.length,
      full: n === size,
      avgXp: avgXp == null ? null : Math.round(avgXp * 10) / 10,
      droppingXp: dropping ? dropping.xp : null,
      neededNextXp: dropping ? dropping.xp : null,
      lastXp: n ? win[n - 1].xp : null,
      note:
        'Простое среднее боевого XP за последние ' +
        n +
        ' ' +
        pluralBattles(n) +
        ' (случайные соло-бои из реплеев). Игра считает взвешенное среднее (свежие бои важнее), поэтому цифра — ориентир, не официальный процент: пороги WG меняются ежедневно и в реплее отсутствуют. Отметки доступны на танках IX–X уровня при 5000+ боёв на аккаунте.',
    };
  }
  // Retention ленты: окно 50 на танк не должно резаться глобальным капом.
  function retainReplayFeed(feed, perTank, globalCap) {
    const per = Number.isInteger(perTank) && perTank > 0 ? perTank : 60;
    const cap = Number.isInteger(globalCap) && globalCap > 0 ? globalCap : 600;
    const counts = {};
    const out = [];
    for (const r of Array.isArray(feed) ? feed : []) {
      const id = r && r.tankId != null ? String(r.tankId) : '?';
      counts[id] = (counts[id] || 0) + 1;
      if (counts[id] <= per) out.push(r);
      if (out.length >= cap) break;
    }
    return out;
  }
  // ПСКАЛ3-230: кэш по идентичности ленты + сигнатуре (как analytics):
  // getState не пересчитывает окна отметок каждый broadcast.
  const gunMarksCache = typeof WeakMap === 'function' ? new WeakMap() : null;
  function gunMarksByTank(feed, windowSize) {
    let cacheKey = null;
    if (gunMarksCache && Array.isArray(feed) && feed.length) {
      let sumXp = 0;
      let sumTs = 0;
      for (const r of feed) {
        if (r && typeof r === 'object') {
          sumXp += Number(r.xp) || 0;
          sumTs += Number(r.ts) || 0;
        }
      }
      cacheKey = [feed.length, sumXp, sumTs, windowSize || ''].join('|');
      const hit = gunMarksCache.get(feed);
      if (hit && hit.key === cacheKey) return hit.result;
    }
    const byTank = {};
    for (const r of Array.isArray(feed) ? feed : []) {
      if (!r || r.tankId == null) continue;
      const id = String(r.tankId);
      if (!byTank[id])
        byTank[id] = {
          tankId: Number(r.tankId),
          tankName: r.tankName || null,
          tier: r.tier != null ? Number(r.tier) : r.tankTier != null ? Number(r.tankTier) : null,
          battles: [],
        };
      byTank[id].battles.push(r);
      if (!byTank[id].tankName && r.tankName) byTank[id].tankName = r.tankName;
    }
    const result = Object.values(byTank)
      .map((t) =>
        Object.assign(
          {
            tankId: t.tankId,
            tankName: t.tankName,
            tier: t.tier,
            eligible: t.tier == null ? null : t.tier >= 9 && t.tier <= 10,
          },
          gunMarksWindow(t.battles, windowSize),
        ),
      )
      .sort((a, b) => b.battles - a.battles || (b.avgXp || 0) - (a.avgXp || 0));
    if (cacheKey) gunMarksCache.set(feed, { key: cacheKey, result: result });
    return result;
  }
  return {
    ROMAN,
    TIERS,
    NATIONS,
    TYPES,
    ROLES,
    MASTERY,
    masteryInfo,
    roleOf,
    emptyFilter,
    normalizeFilter,
    toggleFilter,
    isActive,
    matches,
    applyFilter,
    keepSelected,
    gunMarksWindow,
    gunMarksByTank,
    gunMarkEligibleBattle,
    retainReplayFeed,
  };
});
