// wg-accuracy-vehicle.js — вынесено из wg-accuracy-extra.js (ratchet
// ≤600): поля и разбор профиля танка энциклопедии. API wg-accuracy.js
// не меняется (реэкспорт).
// Ф39-B: num/counter — из ядра extra-core напрямую; через extra был цикл extra<->vehicle (madge sweep).
const { num, counter } = require('./wg-accuracy-extra-core230.js');
function vehicleProfileFields() {
  return (
    'tank_id,modules,default_profile.hp,default_profile.speed_forward,' +
    'default_profile.gun.fire_rate,default_profile.gun.reload_time,' +
    'default_profile.turret.view_range,default_profile.engine.power,' +
    'default_profile.weight,default_profile.armor.hull,' +
    'default_profile.armor.turret'
  );
}
function safeGet(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return undefined;
  }
}
function parseVehicleProfile(data, tankId) {
  const id = counter(tankId);
  if (id == null || id <= 0) return null;
  // FJ20-230: data-массив — индекс не tank_id.
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    Array.isArray(safeGet(data, 'data'))
  )
    return null;
  // DH0206D17-ZLZ07: тело ошибки API не разбирается как профиль —
  // парсер честен сам, без вызывающего: status не ok или error есть.
  const statusZLZ = safeGet(data, 'status');
  if (
    statusZLZ != null &&
    !(typeof statusZLZ === 'string' && statusZLZ.trim().toLowerCase() === 'ok')
  )
    return null;
  if (safeGet(data, 'error') != null) return null;
  // HT20: ключ '01' — тот же танк 1; точный ключ в приоритете, мусорный
  // точный не заслоняет валидный канонический дубль.
  const plainEntry = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  let entry = null;
  const dataMap = safeGet(data, 'data');
  if (dataMap && typeof dataMap === 'object') {
    const candidates = [safeGet(dataMap, String(id))];
    let mapKeys = [];
    // JD22-230: скан ключей только если точный ключ не дал записи,
    // и с капом просмотренных ключей.
    // DH0206D17-ZLZ06: алиасы ключа записи ('049' и '49') сканируются
    // всегда: конфликт валидных записей — карантин, не выбор ключом;
    // мусорный точный ключ валидный алиас по-прежнему не заслоняет.
    try {
      mapKeys = Object.keys(dataMap);
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
    for (const k of mapKeys.slice(0, 5000)) {
      if (k !== String(id) && /^\d+$/.test(k) && Number(k) === id)
        candidates.push(safeGet(dataMap, k));
    }
    const validCandsZLZ = candidates.filter(
      (cand) =>
        plainEntry(cand) &&
        (safeGet(cand, 'tank_id') == null || counter(safeGet(cand, 'tank_id')) === id),
    );
    const sigZLZ = (v) => {
      try {
        return JSON.stringify(v);
      } catch {
        return null;
      }
    };
    entry =
      validCandsZLZ.length &&
      validCandsZLZ.every(
        (cand) => sigZLZ(cand) != null && sigZLZ(cand) === sigZLZ(validCandsZLZ[0]),
      )
        ? validCandsZLZ[0]
        : validCandsZLZ.length === 1
          ? validCandsZLZ[0]
          : null;
  }
  const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  if (!plain(entry)) return null;
  // DM24-230: запись чужого танка (tank_id != запрошенный) — не
  // профиль этого танка.
  if (safeGet(entry, 'tank_id') != null && counter(safeGet(entry, 'tank_id')) !== id) return null;
  const dpRaw = safeGet(entry, 'default_profile'); // IT20
  const dp = plain(dpRaw) ? dpRaw : {};
  const gunRaw = safeGet(dp, 'gun');
  const gun = plain(gunRaw) ? gunRaw : {};
  // Границы паспорта с запасом в обе стороны: weight=1e21/hp=1e21
  // и крошечные 0.001 (GP15-230) — не ТТХ, честный null.
  const bounded = (v, min, max) => {
    const n = num(v);
    return n != null && n >= min && n <= max ? n : null;
  };
  // modules — объект id->модуль; массив раньше выдумывал id из индексов.
  // FV12: cap числа модулей, Cf/lone-surrogate чистка, cap по
  // кодовым точкам (slice по UTF-16 резал суррогатную пару).
  const cleanModuleStr = (v) =>
    typeof v === 'string'
      ? // GJ20: теги (в т.ч. незакрытые) — не имя модуля.
        // GP18-230: управляющие символы (ESC/newline/Cc) — тоже.
        [
          ...v
            .replace(
              /<[!]--[\s\S]*?(?:-->|$)|<\/?[A-Za-z][^>]*>?|<![^>]*>?/g,
              ' ',
            ) /* DH1304D16-ZDC06 только тегоподобное, хвост <3 цел */
            .replace(/[\p{Cc}\p{Cf}\u007f]/gu, ' '),
        ]
          .filter((ch) => {
            const cp = ch.codePointAt(0);
            return cp < 0xd800 || cp > 0xdfff;
          })
          .slice(0, 100)
          .join('')
          .replace(/\s+/g, ' ')
          .trim()
      : '';
  // GP19-230: один проход с Set и ранним стопом на капе 500 —
  // 60000 модулей не блокируют поток O(n^2)-дедупом.
  const modules = [];
  const moduleByIdZLZ = new Map(); // DH0206D17-ZLZ06 id -> модуль | null (конфликт алиасов)
  // KT04-230: modules читается ровно один раз (snapshot): мутирующий
  // getter (объект, потом null) ронял Object.keys вне try.
  const modulesRaw = safeGet(entry, 'modules');
  if (plain(modulesRaw)) {
    const seenModuleIds = new Set();
    let moduleKeys = [];
    try {
      moduleKeys = Object.keys(modulesRaw);
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
    let scannedModules = 0;
    for (const k of moduleKeys) {
      // JD22-230: ранний стоп по просмотренным ключам, не только по
      // валидным: 300k пустых модулей не сканируются целиком.
      if (modules.length >= 500 || ++scannedModules > 2000) break;
      const moduleId = counter(k);
      if (moduleId == null || moduleId <= 0) continue;
      let type = '';
      let name = '';
      try {
        const m = safeGet(modulesRaw, k) || {};
        // CI29: type/name только строки с cap, не passthrough объектов.
        type = cleanModuleStr(safeGet(m, 'type'));
        name = cleanModuleStr(safeGet(m, 'name'));
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        continue;
      }
      // GP20-230: модуль без типа и имени — не данные.
      if (!type && !name) continue;
      // DH0206D17-ZLZ06: '01' и '1' с разными именами — конфликт
      // одного id: модуль карантинится, целочисленный ключ не побеждает.
      const prevModZLZ = moduleByIdZLZ.get(moduleId);
      if (prevModZLZ === null) continue;
      if (prevModZLZ && (prevModZLZ.type !== type || prevModZLZ.name !== name)) {
        moduleByIdZLZ.set(moduleId, null);
        const ixZLZ = modules.indexOf(prevModZLZ);
        if (ixZLZ >= 0) modules.splice(ixZLZ, 1);
        continue;
      }
      if (prevModZLZ) continue;
      seenModuleIds.add(moduleId);
      const modZLZ = { id: moduleId, type: type, name: name };
      moduleByIdZLZ.set(moduleId, modZLZ);
      modules.push(modZLZ);
    }
  }
  // ПТОЧ2-230: armor.hull/turret запрашиваются в fields — обязаны
  // попадать в результат, а не теряться молча. hp=0 — не данные.
  const armorIn = safeGet(dp, 'armor');
  const armorRaw = plain(armorIn) ? armorIn : null;
  // Броня — объект {front,sides,rear} с числами мм; массив [1,2] или
  // мусорные значения — не паспорт.
  const armorPart = (v) => {
    // DM24-230: только front/sides/rear
    if (!plain(v)) return null;
    const out = {};
    // KT06-230: броня — целые мм, 100.5 не паспортный факт.
    const armorNum = (raw) => {
      const n = num(raw);
      // JD21-230: броня 0 мм — не паспортная плита.
      return n != null && Number.isInteger(n) && n >= 1 && n <= 1000 ? n : null;
    };
    for (const k of ['front', 'sides', 'rear']) {
      let n = null;
      try {
        n = armorNum(v[k]);
        // IT19-230/KT05-230: side (singular) — алиас sides. Битый
        // sides не хоронит валидный side; конфликт двух валидных
        // значений — пропуск стороны, не молча выбранное.
        if (k === 'sides') {
          const sideN = armorNum(v.side);
          if (n == null) n = sideN;
          else if (sideN != null && sideN !== n) continue;
        }
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        continue;
      }
      // GP17-230: одно битое поле не хоронит валидные стороны брони.
      if (n == null) continue;
      out[k] = n;
    }
    return Object.keys(out).length ? out : null;
  };
  const armor = armorRaw
    ? { hull: armorPart(safeGet(armorRaw, 'hull')), turret: armorPart(safeGet(armorRaw, 'turret')) }
    : null;
  // KB10-230/KT06-230: HP, обзор, мощность и вес — целые паспортные
  // факты, 1500.5/280.5/750.5 — не ТТХ, честный null.
  const boundedInt = (v, min, max) => {
    const n = bounded(v, min, max);
    return n != null && Number.isInteger(n) ? n : null;
  };
  // JD21-230: физические минимумы паспорта (hp=10/скорость=1/вес=1кг — не танк).
  const hp = boundedInt(safeGet(dp, 'hp'), 50, 100000);
  // GP16-230: скорострельность и перезарядка обязаны сходиться
  // (fireRate * reload ≈ 60): пара 1000/мин + 600 с невозможна,
  // какое из чисел врёт — неизвестно, честно null оба.
  let fireRate = bounded(safeGet(gun, 'fire_rate'), 0.5, 60);
  let reload = bounded(safeGet(gun, 'reload_time'), 0.5, 120);
  // JD21b-230: скорострельность без перезарядки (и наоборот) — не
  // факт ТТХ: пара проверяется только вместе.
  if ((fireRate == null) !== (reload == null)) {
    fireRate = null;
    reload = null;
  }
  if (fireRate != null && reload != null) {
    const product = fireRate * reload;
    // HT34: product обязан быть около 60 (допуск 2x): 20 — в 3 раза мимо.
    if (product < 30 || product > 120) {
      fireRate = null;
      reload = null;
    }
  }
  const out = {
    tankId: id,
    hp,
    speed: bounded(safeGet(dp, 'speed_forward'), 5, 200),
    fireRate: fireRate,
    reload: reload,
    viewRange: boundedInt(
      plain(safeGet(dp, 'turret')) ? safeGet(safeGet(dp, 'turret'), 'view_range') : null,
      50,
      1000,
    ),
    enginePower: boundedInt(
      plain(safeGet(dp, 'engine')) ? safeGet(safeGet(dp, 'engine'), 'power') : null,
      10,
      10000,
    ),
    weight: boundedInt(safeGet(dp, 'weight'), 1000, 1000000),
    armor,
    modules: modules,
    hasData: false,
  };
  // ПET4-230 (ET10): hasData — любое поле ТТХ, не только hp/modules.
  out.hasData =
    out.hp != null ||
    out.speed != null ||
    out.fireRate != null ||
    out.reload != null ||
    out.viewRange != null ||
    out.enginePower != null ||
    out.weight != null ||
    (armor != null && (armor.hull != null || armor.turret != null)) ||
    modules.length > 0;
  return out;
}
module.exports = { vehicleProfileFields, parseVehicleProfile };
