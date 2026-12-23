// tank-filter229-core.js — 2.3.0, распил renderer/tank-filter229.js
// (701 строка) ради ratchet ≤600: константы (уровни I–XI, нации,
// классы, роли, знаки классности) и сам фильтр танков вынесены
// дословно, без изменения поведения. UMD как родитель: в браузере
// грузится ПЕРЕД tank-filter229.js (root.TankFilter229Core), в Node
// родитель требует его сам и реэкспортирует прежний API (===);
// strictNum/safeGet/escName/strictTier — внутренние для пары модулей (gun-marks
// в родителе), в публичный API TankFilter229 не добавляются.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TankFilter229Core = factory();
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
  const TIERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]; // кнопки фильтра I–XI; XII+ в cleanList — будущий токен, не кнопка
  const MAX_TIER = 11; // UP-H1-230: Update 2.0, уровни I-XI
  const TIER_XI_TANKS = Object.freeze([
    'AS-XX 40 t',
    'Ho-Ri 4',
    'Taschenratte',
    'Hirschkäfer',
    'XM69 Hacker',
    'KR-1',
    'BZ-79',
    'Black Rock',
    'Object 432U',
  ]); // UP-H2-230
  const NATIONS = [
    'ussr',
    'germany',
    'usa',
    'uk',
    'france',
    'china',
    'japan',
    // DH2304-AQ4: czech/sweden/poland/italy — призраки (танки в european).
    'european',
    'other',
  ];
  const TYPES = ['heavyTank', 'mediumTank', 'lightTank', 'AT-SPG']; // DH2304-AQ4: САУ в Blitz нет
  const ROLES = [
    { key: 'assault', label: 'Штурмовой' },
    { key: 'positional', label: 'Позиционный' },
    { key: 'cavalry', label: 'Кавалерия' },
    { key: 'universal', label: 'Универсальный' },
    { key: 'scout', label: 'Разведчик' },
    { key: 'sniper', label: 'Снайпер' },
    { key: 'destroyer', label: 'Истребитель' },
  ];
  const MASTERY = {
    1: { label: 'Знак классности 3-й степени', short: 'III', icon: 'markOfMasteryIII.webp' },
    2: { label: 'Знак классности 2-й степени', short: 'II', icon: 'markOfMasteryII.webp' },
    3: { label: 'Знак классности 1-й степени', short: 'I', icon: 'markOfMasteryI.webp' },
    4: { label: 'Знак классности «Мастер»', short: 'Мастер', icon: 'markOfMastery.webp' },
  };
  // П25BN-NR08: одна строгая форма знака везде — целое 0..4,
  // десятичная строка и объект store {m}, как трекер и зал славы.
  // DH0206D17-ZLZ17: метки владельца знака-объекта.
  const ownerLabelsZLZ = (o) => {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    const ids = ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id']
      .map((k) => safeGet(o, k))
      .filter((v) => v != null && v !== '');
    const regs = ['region', 'ownerRegion', 'owner_region']
      .map((k) => safeGet(o, k))
      .filter((v) => v != null && v !== '');
    if (!ids.length && !regs.length) return null;
    const canonIdZLZ = (v) => {
      const n =
        typeof v === 'string' && /^\+?\d+(?:[.,]0+)?$/.test(v.trim())
          ? Number(v.trim().replace(',', '.'))
          : v;
      return Number.isSafeInteger(n) && n > 0 ? n : null;
    };
    const idSet = new Set(ids.map(canonIdZLZ));
    const regSet = new Set(
      regs.map((v) => {
        const r = typeof v === 'string' ? v.trim().toLowerCase() : '';
        return r === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'].includes(r) ? r : null;
      }),
    );
    return {
      id: idSet.size === 1 ? [...idSet][0] : null,
      badId: ids.length > 0 && (idSet.size !== 1 || [...idSet][0] == null),
      region: regSet.size === 1 ? [...regSet][0] : null,
      badRegion: regs.length > 0 && (regSet.size !== 1 || [...regSet][0] == null),
    };
  };
  function masteryValue(m, row) {
    // DH0206D17-ZLZ17: знак с меткой владельца доказан только
    // совпадением со строкой; без строки/совпадения — неизвестен.
    if (m && typeof m === 'object' && !Array.isArray(m)) {
      const markOwner = ownerLabelsZLZ(m);
      if (markOwner) {
        const rowOwner = ownerLabelsZLZ(row);
        const proven =
          rowOwner &&
          !markOwner.badId &&
          !markOwner.badRegion &&
          !rowOwner.badId &&
          !rowOwner.badRegion &&
          (markOwner.id == null || markOwner.id === rowOwner.id) &&
          (!markOwner.region || markOwner.region === rowOwner.region) &&
          (markOwner.id != null || markOwner.region);
        if (!proven) return null;
      }
    }
    const raw = m && typeof m === 'object' && !Array.isArray(m) ? safeGet(m, 'm') : m;
    const v =
      typeof raw === 'number'
        ? raw
        : typeof raw === 'bigint'
          ? raw >= 0n && raw <= 4n
            ? Number(raw)
            : null
          : typeof raw === 'string' &&
              /^\+?\d+(?:[.,]0+)?$/.test(
                raw.trim(),
              ) /* DH2209D16-ZJN02 знак 3.0/3,0 как трекер ZJG06 */
            ? Number(raw.trim().replace(',', '.'))
            : null;
    return Number.isInteger(v) && v >= 0 && v <= 4 ? v : null;
  }
  function masteryInfo(m) {
    // GT24: только целое число или десятичная строка ('0x2'/[2] — нет).
    const v = masteryValue(m);
    return Number.isInteger(v) && MASTERY[v] ? Object.assign({ value: v }, MASTERY[v]) : null;
  }
  // ПBC3-230: строгая цифра — null/''/true/'x' не числа (Number(null)=0 и
  // Number(true)=1 выдумывали роль/уровень). Числовая строка из store — ок.
  function strictNum(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v === 'string' && /^[+-]?\d+(?:[.,]\d+)?$/.test(v.trim())) {
      // ПDH0144D17-ZLU09 форма +10; DH0206D17-ZLZ20 десятичная запятая '50,0' как знак '3,0'
      const n = Number(v.trim().replace(',', '.')); // GT20/24: hex/exp-строки — не числа
      return Number.isFinite(n) ? n : null;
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
  // II33-230: имя танка в HTML-sink — экранированное, не verbatim.
  // Фаза 15: не-строка из битого store/синка — пустое имя, не throw
  // (как escHtml/esc в дереве); число — его десятичная запись.
  function escName(s) {
    const map = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
      '`': '&#96;',
    }; // П28JF класс
    const text =
      typeof s === 'string' ? s : typeof s === 'number' && Number.isFinite(s) ? String(s) : '';
    return text
      .replace(
        /(?:[\u00ad\u061c\u061d\u115f\u1160\u180e\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\u2066-\u206f\u2800\u3164\ufeff\uffa0\ufff9-\ufffb]|\u034f|\u17b4|\u17b5|[\u180b-\u180d]|[\ufe00-\ufe0f]|\u{e0001}|[\u{e0020}-\u{e007f}])/gu /* DH2206D16-ZJK06 VS16/U+061D/ZWJ/ZWNJ как cleanName */,
        '',
      )
      .replace(/[\p{Cc}\u007f-\u009f]/gu, (c) => (c === '\t' || c === '\n' || c === '\r' ? c : ''))
      .replace(/[&<>\"'`]/g, (c) => map[c]);
  }
  function strictTier(v) {
    const n = strictNum(v);
    return Number.isInteger(n) && n >= 1 && n <= 15 ? n : null;
  }
  // specs: строка tank-specs [hp, speed, view, alpha, pen, reload, dpm, ...]
  function roleOf(row, spec) {
    const type = canonType(safeGet(row, 'type') || '');
    const speed = Array.isArray(spec) ? strictNum(safeGet(spec, 1)) : null;
    const alpha = Array.isArray(spec) ? strictNum(safeGet(spec, 3)) : null;
    // DH1046-FA03: САУ в Blitz нет — роль «Поддержка» не выдумываем.
    // DH1709-LK03: одно правило всех классов — без ТТХ роль не выдумываем,
    // лёгкий танк не исключение (подпись фильтра: «роль по ТТХ»).
    if (!Array.isArray(spec)) return null;
    // П28OB28DH-OB03: уровень строки и ТТХ противоречат — роль
    // неизвестна для любого класса, не угадываем по одному источнику.
    const rowTier = strictTier(safeGet(row, 'tier'));
    const specTier = strictTier(safeGet(spec, 10));
    if (rowTier != null && specTier != null && rowTier !== specTier) return null;
    if (type === 'lightTank') return speed != null && speed >= 5 && speed <= 120 ? 'scout' : null; // П29QB29DH2106-QB11 минимум скорости 5 // П24BG-MU05 + П28NP28-NP17 кап 120
    const tier = rowTier ?? specTier;
    if (type === 'AT-SPG') {
      // Без уровня/альфы порог неизвестен — роль не угадываем.
      if (tier == null || alpha == null || alpha < 1 || alpha > 2000) return null; // QB11 минимум альфы 1 // DH1709-LK04: физический кап альфы, как кап скорости AQ11
      return alpha >= 50 * tier ? 'destroyer' : 'sniper';
    }
    // Без известной скорости ТТ/СТ роль не выдумываем (не positional/universal).
    if (type === 'heavyTank') {
      if (speed == null || speed < 5 || speed > 120 /* П28NP28-NP17 */) return null; // DH2304-AQ11 физический кап
      return speed < 40 ? 'positional' : 'assault';
    }
    if (type === 'mediumTank') {
      if (speed == null || speed < 5 || speed > 120 /* П28NP28-NP17 */) return null; // DH2304-AQ11
      return speed >= 55 ? 'cavalry' : 'universal';
    }
    return null;
  }
  function emptyFilter() {
    return { tiers: [], nations: [], types: [], roles: [], mastery: [] };
  }
  // ПEY1-230 (EY01): тип канонизируется как нация (case/trim):
  // 'HeavyTank'/'at-spg' — те же heavyTank/AT-SPG, не фильтр-призрак.
  // П24E-IG03: неизвестный класс — тем же правилом, что нация (нижний
  // регистр): 'SPG' и 'spg' из сохранённого фильтра — один класс, а не
  // два призрака, и строка 'SPG' находится фильтром 'spg' и наоборот.
  function canonType(v) {
    const t = typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';
    const hit = TYPES.find((x) => x.toLowerCase() === t.toLowerCase());
    if (hit) return hit;
    // ПDH0144D17-ZLU08 snake/kebab/space-формы класса (at_spg, heavy_tank)
    // — тот же класс, не фильтр-призрак без кнопки.
    const flatZLU = t.toLowerCase().replace(/[\s_-]+/g, '');
    const legacy = {
      heavy: 'heavyTank',
      medium: 'mediumTank',
      light: 'lightTank',
      heavytank: 'heavyTank',
      mediumtank: 'mediumTank',
      lighttank: 'lightTank',
      atspg: 'AT-SPG',
    }[flatZLU];
    return (
      legacy || t.toLowerCase()
    ); /* ПDH0544D16-VZ11 legacy-классы тир-листа канонизируются в normalize/toggle/строках */
  }
  // П28LL28-LO07: одна канонизация legacy-нации для normalize/toggle/строк.
  const migrateNation = (n) =>
    ['czech', 'sweden', 'poland', 'italy'].includes(n) ? 'european' : n;
  function cleanList(v, allowed, strictAllowed) {
    if (!Array.isArray(v)) return [];
    const out = [];
    // DH0824D16-ZJ04: кап сканирования и выхода + дедуп Set вместо
    // квадратичного out.includes — отравленный сохранённый фильтр на
    // тысячи токенов не пере-нормализуется на каждом рендере.
    // Законная группа фильтра много меньше 64 токенов.
    const seenZJ = new Set();
    let unknownStoredZIO = 0; /* DH2046D16-ZIO02 */
    const scanCapZJ = Math.min(v.length, 100000);
    for (let xi = 0; xi < scanCapZJ; xi++) {
      const x = safeGet(v, xi);
      if (typeof x === 'boolean' || x == null || x === '') continue;
      // П28LL28-LO07: {m:4} в списке знаков — знак 4, не мусор.
      if (
        typeof x !== 'string' &&
        typeof x !== 'number' &&
        !(allowed === 'mastery' && typeof x === 'object' && !Array.isArray(x))
      )
        continue;
      // П23BZ-GY03 + DH1519-JB02: токен знака/уровня '4.0' — не факт.
      if (
        typeof x === 'string' &&
        ((allowed === 'mastery' && !/^\+?\d+(?:[.,]0+)?$/.test(x.trim())) /* DH2209D16-ZJN02 */ ||
          (allowed === TIERS && !/^\+?\d+$/.test(x.trim()))) /* ПDH0144D17-ZLU09 */
      )
        continue;
      const k =
        allowed === 'mastery'
          ? masteryValue(x)
          : allowed === TIERS
            ? strictNum(x)
            : allowed === NATIONS || strictAllowed
              ? // ПLZ7-230: роли из store без учёта регистра, как нации.
                String(x).trim().toLowerCase()
              : allowed === TYPES
                ? canonType(x)
                : String(x).trim();
      // Новое в игре (нация/тип/уровень XII+) фильтруется, а не молча
      // отбрасывается: токен — безопасный идентификатор, уровень 1..15.
      // Роли — наши, список закрытый: 'bogus' из битого localStorage дал бы
      // активный фильтр без кнопки выключения (фильтр-призрак), поэтому строго.
      const ok =
        // ПCX5-230: '__proto__'/'constructor' — фильтр-призрак без кнопки.
        ['__proto__', 'constructor', 'prototype', 'null', 'undefined', 'true', 'false'].includes(k)
          ? false
          : allowed === 'mastery'
            ? [0, 1, 2, 3, 4].includes(k)
            : allowed === TIERS
              ? Number.isInteger(k) && k >= 1 && k <= 15
              : strictAllowed
                ? allowed.includes(k)
                : /^(?=[A-Za-z0-9_-]{1,32}$)[A-Za-z0-9_-]*[A-Za-z][A-Za-z0-9_-]*$/.test(k); // ПDH0206D16-TO06 токен нации/класса обязан содержать букву, числовой мусор — не фильтр-призрак
      if (ok && !seenZJ.has(k)) {
        seenZJ.add(k);
        // DH2046D16-ZIO02: известный токен не вытесняется мусором —
        // неизвестные капятся отдельно, известные собираются всегда,
        // порядок входа сохраняется, лишние неизвестные отбрасываются.
        const knownZIO =
          allowed === 'mastery'
            ? true
            : allowed === TIERS
              ? TIERS.includes(k)
              : allowed === NATIONS
                ? NATIONS.includes(k) || NATIONS.includes(migrateNation(k))
                : Array.isArray(allowed) && allowed.includes(k);
        if (knownZIO || unknownStoredZIO < 64) {
          if (!knownZIO) unknownStoredZIO++;
          out.push({ k, knownZIO });
        }
      }
    }
    const knownCountZIO = out.filter((e) => e.knownZIO).length;
    let unknownKeptZIO = 0;
    return out
      .filter((e) => e.knownZIO || ++unknownKeptZIO <= Math.max(0, 64 - knownCountZIO))
      .map((e) => e.k);
  }
  function normalizeFilter(raw) {
    const f = raw && typeof raw === 'object' ? raw : {};
    // HZ28: бросающие getter'ы фильтра — пустая группа, не throw.
    // II22-230: singular-значение 0 — значение, не отсутствие
    // (nation:0 === nations:[0]); читаем каждое поле один раз.
    const tiers = cleanList(safeGet(f, 'tiers'), TIERS);
    const tierOne = safeGet(f, 'tier');
    if (!tiers.length && tierOne != null && tierOne !== '')
      tiers.push(
        ...cleanList(Array.isArray(tierOne) ? tierOne : [tierOne], TIERS),
      ); /* DH2349D16-ZKP04 одиночная группа массивом */
    // ПDH1106D15-YW02: legacy-нации czech/sweden/poland/italy (кнопки
    // до AQ4) мигрируют в european, как канонизируются строки танков;
    // иначе сохранённый фильтр не совпадает ни с чем и кнопки нет.
    const nations = [...new Set(cleanList(safeGet(f, 'nations'), NATIONS).map(migrateNation))];
    const nationOne = safeGet(f, 'nation');
    if (!nations.length && nationOne != null && nationOne !== '')
      nations.push(
        ...cleanList(Array.isArray(nationOne) ? nationOne : [nationOne], NATIONS).map(
          migrateNation,
        ),
      ); /* DH2349D16-ZKP04 */
    const types = cleanList(safeGet(f, 'types'), TYPES);
    const typeOne = safeGet(f, 'type');
    if (!types.length && typeOne != null && typeOne !== '')
      types.push(
        ...cleanList(Array.isArray(typeOne) ? typeOne : [typeOne], TYPES),
      ); /* DH2349D16-ZKP04 */
    // П26EB-230 (TY08): одиночные role/mastery — группа из одного, как
    // tier/nation/type; legacy/импортный фильтр группы не теряет молча.
    const roles = cleanList(
      safeGet(f, 'roles'),
      ROLES.map((r) => r.key),
      true,
    );
    const roleOne = safeGet(f, 'role');
    if (!roles.length && roleOne != null && roleOne !== '')
      roles.push(
        ...cleanList(
          Array.isArray(roleOne) ? roleOne : [roleOne] /* DH2349D16-ZKP04 */,
          ROLES.map((r) => r.key),
          true,
        ),
      );
    const masteryRaw = safeGet(f, 'mastery');
    const mastery = cleanList(masteryRaw, 'mastery');
    if (!mastery.length && masteryRaw != null && masteryRaw !== '' && !Array.isArray(masteryRaw))
      mastery.push(...cleanList([masteryRaw], 'mastery'));
    return {
      tiers,
      nations,
      types,
      roles,
      mastery,
    };
  }
  function toggleFilter(filter, group, value) {
    const f = normalizeFilter(filter);
    // II15-230: group-объект с бросающим toString — не группа фильтра.
    if (typeof group !== 'string' || !Object.hasOwn(f, group)) return f;
    // HZ02: null/undefined/true — не нация 'null'/'true' (фильтр-призрак).
    // П28LL28-LO07: bigint/function/symbol/boolean — не токены фильтра;
    // объект допустим только как знак {m} в группе mastery.
    if (
      value == null ||
      typeof value === 'boolean' ||
      typeof value === 'bigint' ||
      typeof value === 'function' ||
      typeof value === 'symbol' ||
      (typeof value === 'object' && group !== 'mastery')
    )
      return f;
    // DH1519-JB02: строгая форма знака/уровня и в toggle-пути.
    if (
      typeof value === 'string' &&
      ((group === 'mastery' && !/^\+?\d+(?:[.,]0+)?$/.test(value.trim())) /* DH2209D16-ZJN02 */ ||
        (group === 'tiers' && !/^\+?\d+$/.test(value.trim()))) /* ПDH0144D17-ZLU09 */
    )
      return f;
    const v =
      group === 'mastery'
        ? masteryValue(value)
        : group === 'tiers'
          ? strictNum(value)
          : group === 'types'
            ? canonType(value)
            : group === 'nations'
              ? migrateNation(String(value).trim().toLowerCase())
              : group === 'roles'
                ? String(value).trim().toLowerCase()
                : String(value).trim();
    const i = f[group].indexOf(v);
    if (i >= 0) f[group].splice(i, 1);
    else {
      // DH2046D16-ZIO03: toggle — действие кнопки: новый токен только
      // с кнопкой (нации/классы/уровни/роли/знаки), призрак без кнопки
      // не создаётся; существующий призрак выше по-прежнему выключается.
      const knownZIO =
        group === 'nations'
          ? NATIONS.includes(v)
          : group === 'types'
            ? TYPES.includes(v)
            : group === 'tiers'
              ? TIERS.includes(v)
              : group === 'roles'
                ? ROLES.some((r) => r.key === v)
                : [0, 1, 2, 3, 4].includes(v);
      if (!knownZIO) return f;
      f[group].push(v);
    }
    return normalizeFilter(f);
  }
  function isActive(filter) {
    const f = normalizeFilter(filter);
    return (
      f.tiers.length + f.nations.length + f.types.length + f.roles.length + f.mastery.length > 0
    );
  }
  // specOf(row) -> строка ТТХ или null; masteryOf(row) -> 0..4|null.
  function matchesNorm(row, f, specOf, masteryOf) {
    if (!row || typeof row !== 'object') return false;
    // II21-230: specOf — один вызов на ряд (tier и роль делят снимок).
    let specCache;
    let specLoaded = false;
    const getSpec = () => {
      if (!specLoaded) {
        specLoaded = true;
        try {
          specCache = typeof specOf === 'function' ? specOf(row) : null;
        } catch (_e) {
          specCache = null;
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
      }
      return specCache;
    };
    /* П27GK-XJ08: полный выбор группы — ровно выбранное множество:
       все уровни I–XI не показывают XII (прежний UQ03-ярлык снят);
       неизвестная нация ниже относится к «Сборной» и не исчезает. */
    if (f.tiers.length) {
      // ПEY1-230 (EY02): tier из TTX (spec[10]), как roleOf.
      // П28OB28DH-OB03: оба источника сверяются; конфликт — уровень
      // неизвестен, фильтр молча не пропускает ни по одному.
      const rowTier = strictTier(safeGet(row, 'tier'));
      const spec = getSpec();
      const specTier = Array.isArray(spec) ? strictTier(safeGet(spec, 10)) : null;
      const tier =
        rowTier != null && specTier != null && rowTier !== specTier ? null : (rowTier ?? specTier);
      // П29PF29-PF01: полный выбор I–XI = нет фильтра группы для
      // неизвестного уровня (XII по-прежнему вне множества, XJ08).
      const allTiers = TIERS.every((t) => f.tiers.includes(t));
      if (!f.tiers.includes(tier) && !(allTiers && tier == null)) return false;
    }
    const nationRaw = safeGet(row, 'nation');
    const nationVal =
      typeof nationRaw === 'string' || typeof nationRaw === 'number'
        ? String(nationRaw).trim().toLowerCase()
        : '';
    // П27GK-XJ08: пустая/неизвестная нация — «Сборная» (other).
    // П27HQ-YK08 (класс AQ4): известные европейские нации интерфейса
    // (флаги и имена есть) — «Европа», а не «Сборная»: фильтр Европы
    // их не теряет, в other падает только неизвестная/пустая нация.
    // П28LQ28-LQ08: будущая нация-токен из фильтра находит именно свои
    // танки (как будущие типы/уровни), а не только «Сборную»; без такого
    // токена в фильтре неизвестная нация по-прежнему other.
    const nationKey =
      migrateNation(nationVal) === 'european' && nationVal !== 'european'
        ? 'european'
        : NATIONS.includes(nationVal)
          ? nationVal
          : f.nations.includes(nationVal) && /^[a-z0-9_-]{1,32}$/.test(nationVal)
            ? nationVal
            : 'other';
    if (f.nations.length && !f.nations.includes(nationKey)) return false;
    // ПDH1106D15-YW01: полный выбор классов/ролей равен отсутствию
    // фильтра группы, как знаки/нации: танк без ТТХ или с неизвестным
    // классом не исчезает, когда нажаты все кнопки группы.
    const allTypes = TYPES.every((t) => f.types.includes(t));
    if (f.types.length && !allTypes && !f.types.includes(canonType(safeGet(row, 'type') || '')))
      return false;
    const allRoles = ROLES.every((r) => f.roles.includes(r.key));
    if (f.roles.length && !allRoles) {
      // GT19: бросающий specOf/masteryOf — «неизвестно», не исключение.
      const role = roleOf(row, getSpec());
      if (!role || !f.roles.includes(role)) return false;
    }
    // П26EB-230 (TZ03-0406): выбраны все знаки 0..4 = фильтра по
    // знаку нет; танк с неизвестным знаком не исчезает.
    if (f.mastery.length && f.mastery.length < 5) {
      let m = null;
      try {
        m = typeof masteryOf === 'function' ? masteryOf(row) : safeGet(row, 'mastery');
      } catch (_e) {
        m = null;
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
      // П23BZ-GY03 + П25BN-NR08 + DH2209D16-ZJN02: '4.0'/'+4' — знак как в трекере, {m:4} — знак.
      const v = masteryValue(m, row); // DH0206D17-ZLZ17 метка знака сверяется со строкой
      if (v == null || !f.mastery.includes(v)) return false;
    }
    return true;
  }
  function matches(row, filter, specOf, masteryOf) {
    return matchesNorm(row, normalizeFilter(filter), specOf, masteryOf);
  }
  function applyFilter(rows, filter, specOf, masteryOf) {
    // HZ03: фильтр нормализуется один раз, не на каждый ряд.
    const f = normalizeFilter(filter);
    const out = [];
    if (Array.isArray(rows))
      for (let i = 0; i < rows.length; i++) {
        const r = safeGet(rows, i);
        if (matchesNorm(r, f, specOf, masteryOf)) out.push(r);
      }
    return out;
  }
  // Список опций сравнения/Tankopedia: фильтр применяется, но выбранный
  // танк остаётся в списке всегда — обновление/фильтр выбор не сбрасывает.
  function keepSelected(rows, filter, selectedId, specOf, masteryOf) {
    const list = Array.isArray(rows) ? rows : [];
    const kept = applyFilter(list, filter, specOf, masteryOf);
    // ПLZ7-230: числовая канонизация id: '0123', 123 и 123n — один
    // танк, выбранный не теряется из-за формы id из store.
    // П25BN-NR07: выбранный id — только положительный целый в любой
    // форме записи; отрицательный/дробный/мусор никого не удерживает,
    // огромный id числом (1e21) и строкой цифр — один танк (точная
    // десятичная запись через BigInt, без экспоненты и слипания).
    const canonId = (v) => {
      /* DH2206D16-ZJK01 канон id как TankSpecs.get, огромный точной строкой */
      if (typeof v === 'bigint') return v > 0n ? v.toString() : null;
      if (typeof v === 'number') return Number.isInteger(v) && v > 0 ? BigInt(v).toString() : null;
      if (typeof v === 'string') {
        const t = v.trim();
        if (/^[+]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) {
          const b = BigInt(t.replace(/^[+]/, ''));
          return b > 0n ? b.toString() : null;
        }
        if (/^[+]?\d+(?:\.(?:0|00|0{4,}))?$/.test(t)) {
          const c = t
            .replace(/^[+]/, '')
            .replace(/\.0+$/, '')
            .replace(/^0+(?=\d)/, '');
          return c === '0' ? null : c;
        }
        if (
          /^[+]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t) &&
          t.replace(/\D/g, '').length <= 15
        ) {
          const n = Number(t);
          return Number.isSafeInteger(n) && n > 0 ? String(n) : null;
        }
        return null;
      }
      return null;
    };
    const idOf = (r) => {
      if (!r || typeof r !== 'object') return null; // HZ01: null в рядах не бросает
      var ids = [
        canonId(safeGet(r, 'tankId')),
        canonId(safeGet(r, 'tank_id')),
        canonId(safeGet(r, 'id')),
      ].filter((x) => x != null); // DH1419D16-ZDW03 битая форма не прячет валидную, конфликт — строка не удерживается ни как один из танков
      var uniq = [...new Set(ids)];
      return uniq.length === 1 ? uniq[0] : null;
    };
    const selId = canonId(selectedId);
    if (selId != null) {
      // П28OB28DH-OB07: все строки выбранного танка удерживаются,
      // не только первая: число его строк не зависит от фильтра
      // (дубли 7/'07' — обе в обоих путях).
      const keptSet = new Set(kept);
      let hasMissing = false;
      const withSelected = list.filter((r) => {
        if (keptSet.has(r)) return true;
        if (idOf(r) === selId) {
          hasMissing = true;
          return true;
        }
        return false;
      });
      // DH2349D16-ZKP03: удержанный выбранный возвращается на своё
      // место исходного порядка, список не переставляется.
      if (hasMissing) return withSelected; /* DH2349D16-ZKP03 */
    }
    return kept;
  }
  // DH2046D16-ZIO01: константы ядра заморожены вглубь, наружу —
  // только копии через геттеры: внешняя мутация TIERS/MASTERY/ROLES
  // не отравляет фильтр и иконки знака.
  [ROMAN, TIERS, NATIONS, TYPES].forEach((c) => {
    Object.freeze(c);
  });
  ROLES.forEach((r) => {
    Object.freeze(r);
  });
  Object.freeze(ROLES);
  Object.values(MASTERY).forEach((m) => {
    Object.freeze(m);
  });
  Object.freeze(MASTERY);
  return Object.freeze({
    get ROMAN() {
      return { ...ROMAN };
    },
    get TIERS() {
      return TIERS.slice();
    },
    MAX_TIER,
    TIER_XI_TANKS,
    get NATIONS() {
      return NATIONS.slice();
    },
    get TYPES() {
      return TYPES.slice();
    },
    get ROLES() {
      return ROLES.map((r) => ({ ...r }));
    },
    get MASTERY() {
      return Object.fromEntries(Object.entries(MASTERY).map(([k, m]) => [k, { ...m }]));
    },
    masteryInfo,
    roleOf,
    emptyFilter,
    normalizeFilter,
    toggleFilter,
    isActive,
    matches,
    applyFilter,
    keepSelected,
    strictNum,
    safeGet,
    escName,
    strictTier,
  });
});
