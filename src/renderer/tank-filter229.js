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
  // ПBC3-230: строгая цифра — null/''/true/'x' не числа (Number(null)=0 и
  // Number(true)=1 выдумывали роль/уровень). Числовая строка из store — ок.
  function strictNum(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v === 'string' && v.trim() !== '') {
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  }
  function strictTier(v) {
    const n = strictNum(v);
    return Number.isInteger(n) && n >= 1 && n <= 15 ? n : null;
  }
  // specs: строка tank-specs [hp, speed, view, alpha, pen, reload, dpm, ...]
  function roleOf(row, spec) {
    const type = row?.type;
    const speed = Array.isArray(spec) ? strictNum(spec[1]) : null;
    const alpha = Array.isArray(spec) ? strictNum(spec[3]) : null;
    if (type === 'lightTank') return 'scout';
    if (type === 'SPG') return 'support';
    if (!Array.isArray(spec)) return null; // без ТТХ роль не выдумываем
    const tier = strictTier(row?.tier) ?? strictTier(spec[10]);
    if (type === 'AT-SPG') {
      // Без уровня/альфы порог неизвестен — роль не угадываем.
      if (tier == null || alpha == null || alpha <= 0) return null;
      return alpha >= 50 * tier ? 'destroyer' : 'sniper';
    }
    // Без известной скорости ТТ/СТ роль не выдумываем (не positional/universal).
    if (type === 'heavyTank') {
      if (speed == null || speed <= 0) return null;
      return speed < 40 ? 'positional' : 'assault';
    }
    if (type === 'mediumTank') {
      if (speed == null || speed <= 0) return null;
      return speed >= 55 ? 'cavalry' : 'universal';
    }
    return null;
  }
  function emptyFilter() {
    return { tiers: [], nations: [], types: [], roles: [], mastery: [] };
  }
  function cleanList(v, allowed, strictAllowed) {
    if (!Array.isArray(v)) return [];
    const out = [];
    for (const x of v) {
      if (typeof x === 'boolean' || x == null || x === '') continue;
      const k = allowed === TIERS || allowed === 'mastery' ? strictNum(x) : String(x);
      // Новое в игре (нация/тип/уровень XII+) фильтруется, а не молча
      // отбрасывается: токен — безопасный идентификатор, уровень 1..15.
      // Роли — наши, список закрытый: 'bogus' из битого localStorage дал бы
      // активный фильтр без кнопки выключения (фильтр-призрак), поэтому строго.
      const ok =
        allowed === 'mastery'
          ? [0, 1, 2, 3, 4].includes(k)
          : allowed === TIERS
            ? Number.isInteger(k) && k >= 1 && k <= 15
            : strictAllowed
              ? allowed.includes(k)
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
        true,
      ),
      mastery: cleanList(f.mastery, 'mastery'),
    };
  }
  function toggleFilter(filter, group, value) {
    const f = normalizeFilter(filter);
    if (!Object.hasOwn(f, group)) return f;
    const v = group === 'tiers' || group === 'mastery' ? strictNum(value) : String(value);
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
    if (f.tiers.length && !f.tiers.includes(strictTier(row.tier))) return false;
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
    if (!b || typeof b !== 'object') return false;
    // ПBC2-230: roomTypeId=true — не random (Number(true)=1 врал);
    // platoon='0' из store/JSON — соло, бой не исключаем.
    if (b.roomTypeId != null && strictNum(b.roomTypeId) !== 1) return false;
    if (b.platoon != null && b.platoon !== false && strictNum(b.platoon) !== 0) return false;
    const platoonSize = strictNum(b.platoonSize);
    if (platoonSize != null && platoonSize > 1) return false;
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
        const ts = b.ts != null ? strictNum(b.ts) : Date.parse(b.date || '');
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
  // ПBC2-230: раньше глобальный cap резал по порядку ленты и целиком
  // голодал танк, чьи бои шли после первых cap записей. Теперь сначала
  // каждому танку гарантируется окно min(perTank, 50) (порядок ленты —
  // свежие первыми у вызывающего), глобальный cap режет только записи
  // сверх этого окна. Если сумма гарантированных окон больше cap,
  // лента честно превышает cap: окно важнее капа (иначе танк теряет
  // все бои для отметок), а лишнее сверх окна не хранится.
  function retainReplayFeed(feed, perTank, globalCap) {
    const per = Number.isInteger(perTank) && perTank > 0 ? perTank : 60;
    const cap = Number.isInteger(globalCap) && globalCap > 0 ? globalCap : 600;
    const floor = Math.min(per, 50);
    const counts = {};
    const candidates = [];
    for (const r of Array.isArray(feed) ? feed : []) {
      const rawId = r && typeof r === 'object' ? strictNum(r.tankId) : null;
      const id = rawId != null ? String(rawId) : '?';
      counts[id] = (counts[id] || 0) + 1;
      if (counts[id] <= per) candidates.push({ r, rank: counts[id] });
    }
    if (candidates.length <= cap) return candidates.map((c) => c.r);
    const guaranteed = candidates.filter((c) => c.rank <= floor);
    const extraBudget = Math.max(0, cap - guaranteed.length);
    let extraLeft = extraBudget;
    const out = [];
    for (const c of candidates) {
      if (c.rank <= floor) out.push(c.r);
      else if (extraLeft > 0) {
        out.push(c.r);
        extraLeft -= 1;
      }
    }
    return out;
  }
  // ПСКАЛ3-230: кэш по идентичности ленты + сигнатуре (как analytics):
  // getState не пересчитывает окна отметок каждый broadcast.
  const gunMarksCache = typeof WeakMap === 'function' ? new WeakMap() : null;
  function gunMarksByTank(feed, windowSize) {
    let cacheKey = null;
    if (gunMarksCache && Array.isArray(feed) && feed.length) {
      // ПBC2-230: сигнатура по всем полям, влияющим на результат
      // (baseXp/roomTypeId/platoon/tier/arenaId/...), а не только
      // length+sum(xp)+sum(ts): правка записи в той же ленте видна.
      // Результат отдаётся копией: мутация потребителя кэш не отравляет.
      // ПРЕЗ-230 (U06): хэш-микс вместо JSON.stringify каждой записи
      // (600 сериализаций на каждый getState). Тип различается тегом:
      // true/1 и '0'/0 не сливаются, как и с JSON.
      let h1 = 2166136261;
      let h2 = 5381;
      const mixCode = (c) => {
        h1 = Math.imul(h1 ^ c, 16777619);
        h2 = Math.imul(h2, 33) ^ c;
      };
      const mixVal = (v) => {
        if (v == null) return mixCode(0);
        if (typeof v === 'number') {
          mixCode(1);
          mixCode(v | 0);
          mixCode(Math.floor(v / 4294967296) | 0);
          if (!Number.isInteger(v)) mixCode(Math.round((v - Math.floor(v)) * 1e9));
          return;
        }
        const str = typeof v === 'string' ? v : String(v);
        mixCode(typeof v === 'string' ? 2 : 7);
        for (let i = 0; i < str.length; i++) mixCode(str.charCodeAt(i));
        mixCode(3);
      };
      mixVal(windowSize || null);
      for (const r of feed) {
        if (r && typeof r === 'object') {
          mixVal(r.tankId);
          mixVal(r.tankName);
          mixVal(r.tier);
          mixVal(r.tankTier);
          mixVal(r.xp);
          mixVal(r.baseXp);
          mixVal(r.ts);
          mixVal(r.date);
          mixVal(r.roomTypeId);
          mixVal(r.platoon);
          mixVal(r.platoonSize);
          mixVal(r.arenaId);
          mixVal(r.id);
        } else mixCode(4);
        mixCode(6);
      }
      cacheKey = feed.length + '|' + (h1 >>> 0) + '|' + (h2 >>> 0);
      const hit = gunMarksCache.get(feed);
      if (hit && hit.key === cacheKey) return hit.result.map((row) => Object.assign({}, row));
    }
    const byTank = {};
    for (const r of Array.isArray(feed) ? feed : []) {
      if (!r || typeof r !== 'object') continue;
      // Идентичность танка числовая: '001' и 1 — один танк, не два.
      const tankId = strictNum(r.tankId);
      if (!Number.isInteger(tankId) || tankId <= 0) continue;
      const id = String(tankId);
      if (!byTank[id]) byTank[id] = { tankId, tankName: null, tier: null, battles: [] };
      byTank[id].battles.push(r);
      if (!byTank[id].tankName && typeof r.tankName === 'string' && r.tankName)
        byTank[id].tankName = r.tankName;
      // Уровень до-заполняется из поздней записи, как имя: первая запись
      // без tier не делает eligible=null навсегда.
      if (byTank[id].tier == null) byTank[id].tier = strictTier(r.tier) ?? strictTier(r.tankTier);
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
    if (cacheKey)
      gunMarksCache.set(feed, {
        key: cacheKey,
        result: result.map((row) => Object.assign({}, row)),
      });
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
