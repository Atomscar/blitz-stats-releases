// tank-compare-format.js — 2.3.0: чистые форматтеры и better-хелперы
// сравнения танков (тип орудия/танка/класса, маскировка, броня, УВН),
// округление pctTenths/roundHalfUp и имя танка tankName/ownGet,
// вынесено из tank-compare.js ради ratchet ≤600/headroom ≤560;
// tank-compare.js реэкспортирует tankClassRu/armorRu/gunDepressionRu/
// camoRu, публичный API tank-compare не изменился.

// 2.2.7 (баг 7): у типа орудия нет «лучше/хуже» — better: null, и
// betterOf с better=null возвращает null, а не «a > b».
// JD11/JD15-230: бросающий геттер поля профиля — null целиком, не throw.
function fmtGet(o, k) {
  try {
    return o[k];
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return fmtGet.THROW;
  }
}
fmtGet.THROW = Symbol('fmt-getter-throw');
function codeRu(v) {
  // П29PF29-PF07: строгая десятичная строка кода — факт, как hp '1000' (OB04).
  return typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v;
}
function gunTypeRu(v) {
  v = codeRu(v);
  if (v === 0) return 'Обычное';
  if (v === 1) return 'Барабан';
  if (v === 2) return 'Дозарядка';
  return null;
}
function tankTypeRu(v) {
  v = codeRu(v);
  if (v == null) return null;
  if (v === 0) return 'Исследуемый';
  if (v === 1) return 'Премиум';
  if (v === 2) return 'Коллекционный';
  return null;
}
// Маскировка [неподвижно, в движении, при выстреле] → «27.8 / 17.2 / 7.2»
// (1 знак после запятой, % подразумеваются подписью строки). Нет значения —
// «—» (null). Частичные данные — «—» на месте отсутствующего.
function camoRu(v) {
  if (!v || !Array.isArray(v)) return null;
  const ok = (x) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 100;
  // JD11/JD15-230: элементы снимком один раз; геттер — null, не throw.
  const len = fmtGet(v, 'length');
  if (len === fmtGet.THROW || typeof len !== 'number') return null;
  const vals = [strictNumFmt(fmtGet(v, 0)), strictNumFmt(fmtGet(v, 1)), strictNumFmt(fmtGet(v, 2))]; // DH1419D16-ZDW06 маскировка строгой строкой — факт
  if (vals.includes(fmtGet.THROW)) return null;
  if (!ok(vals[0])) return null;
  // IT27-230: 4-й компонент — не комплектная тройка.
  for (let i = 3; i < len; i++) {
    const extra = fmtGet(v, i);
    if (extra === fmtGet.THROW || extra != null) return null;
  }
  // HX15-230: присутствующий, но невозможный компонент (101%) не
  // игнорируется в «—» рядом с валидными — вся тройка неизвестна.
  // JD17b-230: 0.04% округляется в ложное «0.0» — тоже неизвестна.
  // П28MX28-MX01/MX03: страж тем же округлением, что показ (с эпсилоном):
  // 0,05 не печатается «0,0», 99,96 не печатается «100,0» — тройка неизвестна.
  for (let i = 0; i < 3; i++)
    if (
      vals[i] != null &&
      (!ok(vals[i]) ||
        (vals[i] > 0 && Math.round(vals[i] * 10 - 1e-9) === 0) ||
        (vals[i] < 100 && Math.round(vals[i] * 10 - 1e-9) === 1000))
    )
      return null;
  // GJ16/JD14-230: порядок still ≥ moving ≥ shooting по ПОКАЗЫВАЕМЫМ
  // (округлённым до десятых) значениям: [10.04,10.05,0] — «10.0/10.0/0.0».
  // Граница .05 округляется вниз (10.05 → «10.0»): вторая цифра — шум источника.
  const rounded = vals.map((x) => (ok(x) ? Math.round(x * 10 - 1e-9) / 10 : null));
  for (let i = 0; i < 3; i++)
    for (let j = i + 1; j < 3; j++)
      if (rounded[i] != null && rounded[j] != null && rounded[i] < rounded[j]) return null;
  const f = (x) => (x != null ? x.toFixed(1).replace('.', ',') : '—'); // П23CK-HK09: десятичная запятая по-русски
  return f(rounded[0]) + ' / ' + f(rounded[1]) + ' / ' + f(rounded[2]);
}
function tankClassRu(v) {
  // П23CK-HJ05: та же канонизация регистра, что canonType фильтра
  // (HeavyTank/at-spg — тот же класс); constructor классом не является.
  if (typeof v !== 'string') return null;
  const t = v
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, ''); // ПDH0144D17-ZLU08 snake-формы класса как в фильтре
  if (t === 'heavytank' || t === 'heavy')
    return 'Тяжёлый танк'; /* DH1119D16-ZBQ05 legacy-классы тир-листа, как фильтр */
  if (t === 'mediumtank' || t === 'medium') return 'Средний танк'; /* DH1119D16-ZBQ05 */
  if (t === 'lighttank' || t === 'light') return 'Лёгкий танк'; /* DH1119D16-ZBQ05 */
  if (t === 'atspg') return 'ПТ-САУ'; /* DH1119D16-ZBQ05 sweep */
  return null;
}
function plateNum(x) {
  const n = typeof x === 'string' && /^-?\d+(\.\d+)?$/.test(x.trim()) ? Number(x.trim()) : x;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 10000 ? n : null;
} // WM09 одна строгая форма числа для всех плит
function strictNumFmt(x) {
  return typeof x === 'string' && /^-?\d+(\.\d+)?$/.test(x.trim()) ? Number(x.trim()) : x;
} // DH1419D16-ZDW06 одна строгая форма числа на всей поверхности сравнения
function armorSide(v) {
  if (!v || typeof v !== 'object') return undefined; // JD12-230: null-safe
  const ok = (x) => plateNum(x) != null;
  const side = plateNum(fmtGet(v, 'side'));
  const sides = plateNum(fmtGet(v, 'sides'));
  if (side === fmtGet.THROW || sides === fmtGet.THROW) return fmtGet.THROW;
  // IT18-230: side и sides противоречат — борт неизвестен.
  if (ok(side) && ok(sides) && side !== sides) return undefined;
  return ok(side) ? side : sides;
}
function armorRu(v) {
  if (!v || typeof v !== 'object') return null;
  // Броня выше 10000 мм не существует: невозможное — «—», не 1e308 мм.
  const ok = (x) => plateNum(x) != null;
  const frontRaw = fmtGet(v, 'front');
  const rearRaw = fmtGet(v, 'rear');
  const front = plateNum(frontRaw);
  const rear = plateNum(rearRaw);
  const side = armorSide(v);
  if (frontRaw === fmtGet.THROW || rearRaw === fmtGet.THROW || side === fmtGet.THROW) return null; // WM09
  // JD10/JD17c-230: присутствующая конечная плита вне [0,10000] или
  // ниже разрешения показа (0.4 мм → «0») — вся броня неизвестна, а
  // не «— / 80 / —» рядом с валидными. Не-число/Infinity — отсутствующая
  // плита («—», IT), противоречие side/sides — «—» борта (PJD-f).
  const rawNum = (x) =>
    typeof x === 'string' && /^-?\d+(\.\d+)?$/.test(x.trim()) ? Number(x.trim()) : x;
  const impossible = (x) =>
    typeof x === 'number' &&
    Number.isFinite(x) &&
    (x < 0 || x > 10000 || (x > 0 && Math.round(x) === 0));
  // ZDF03: невозможность судится по сырой плите до plateNum (тот вне
  // диапазона даёт null и ветки x<0/x>10000 были недостижимы).
  const sideRaw = fmtGet(v, 'side');
  const sidesRaw = fmtGet(v, 'sides');
  if (sideRaw === fmtGet.THROW || sidesRaw === fmtGet.THROW) return null;
  if (
    impossible(rawNum(frontRaw)) ||
    impossible(rawNum(sideRaw)) ||
    impossible(rawNum(sidesRaw)) ||
    impossible(rawNum(rearRaw))
  )
    return null;
  if (!ok(front) && !ok(side) && !ok(rear)) return null;
  const c = (x) =>
    ok(x)
      ? Math.round(x).toLocaleString('ru-RU')
      : '—'; /* DH0906D16-ZU07 плиты с разделителями тысяч */
  return c(front) + ' / ' + c(side) + ' / ' + c(rear) + ' мм';
}
function gunDepressionRu(v) {
  if (!v || typeof v !== 'object') return null;
  const depRaw = fmtGet(v, 'depression');
  const eleRaw = fmtGet(v, 'elevation');
  if (depRaw === fmtGet.THROW || eleRaw === fmtGet.THROW) return null;
  // ПСР229: depression <= 0, elevation >= 0; знак не переворачиваем.
  // ПФАЗ230: угол вне [-90, 90] невозможен — null, не «−1e308°».
  const depNum = strictNumFmt(depRaw);
  const eleNum = strictNumFmt(eleRaw); // DH1419D16-ZDW06 УВН строгой строкой — факт, мусор по-прежнему null ниже
  const d =
    typeof depNum === 'number' && Number.isFinite(depNum) && depNum <= 0 && depNum >= -90
      ? depNum
      : null;
  const e =
    typeof eleNum === 'number' && Number.isFinite(eleNum) && eleNum >= 0 && eleNum <= 90
      ? eleNum
      : null;
  if (d == null && e == null) return null;
  if (depRaw != null && d == null) return null;
  if (eleRaw != null && e == null) return null;
  // JD13/JD17-230: округлённый ноль без знака — не «−0°»/«+0°».
  const dRound = d == null ? null : Math.round(Math.abs(d));
  const eRound = e == null ? null : Math.round(e);
  // П28MX28-MX04: ненулевой угол ниже разрешения показа — не ложное «0°».
  if ((d != null && d !== 0 && dRound === 0) || (e != null && e !== 0 && eRound === 0)) return null;
  const ds = dRound == null ? '—' : (dRound === 0 ? '0' : '−' + dRound) + '°';
  const es = eRound == null ? '—' : (eRound === 0 ? '0' : '+' + eRound) + '°';
  return ds + ' / ' + es;
}
// ПАГ5-230: УВН — сначала показываемый угол склонения, при равенстве
// угол возвышения (раньше +20 против +5 игнорировался).
function gunDepressionBetter(a0, b0) {
  if (gunDepressionRu(a0) == null || gunDepressionRu(b0) == null) return null;
  const dep = (v) => {
    const x = strictNumFmt(v ? fmtGet(v, 'depression') : null);
    return typeof x === 'number' && Number.isFinite(x) ? Math.round(Math.abs(x)) : null;
  }; // DH1419D16-ZDW06 sweep better
  const ele = (v) => {
    const x = strictNumFmt(v ? fmtGet(v, 'elevation') : null);
    return typeof x === 'number' && Number.isFinite(x) ? Math.round(x) : null;
  }; // DH1419D16-ZDW06
  const da = dep(a0);
  const db = dep(b0);
  const ea = ele(a0);
  const eb = ele(b0);
  // CR32: elevation-only tez rozstrzyga.
  if (da == null && db == null) {
    if (ea == null || eb == null || ea === eb) return null; // П23GD234 склонение неизвестно у обоих — не ничья
    return ea > eb ? 'a' : 'b';
  }
  if (da == null || db == null) return null;
  if (da !== db) return da > db ? 'a' : 'b';
  // DF28: склонение равно, возвышение известно только у одного —
  // «неизвестно» (null), а не ничья. Ничья — оба известны и равны
  // или оба отсутствуют при равном склонении.
  if (ea == null && eb == null) return null; // П23GD234 возвышение неизвестно у обоих — не ничья
  if (ea == null || eb == null) return null;
  if (ea === eb) return 'tie';
  return ea > eb ? 'a' : 'b';
}
// DF30: броня сравнивается лексикографически лоб/борт/корма, а не
// только по лобовой плите: 100/80/50 лучше 100/20/10. Отсутствующая
// плита при равных предыдущих — неизвестно (null), не ничья.
function armorBetter(a0, b0) {
  if (armorRu(a0) == null || armorRu(b0) == null) return null;
  const ok = (x) => {
    const n = plateNum(x);
    return n == null ? null : Math.round(n);
  }; // WM09
  for (const part of ['front', 'side', 'rear']) {
    const a = ok(part === 'side' ? armorSide(a0) : fmtGet(a0, part));
    const b = ok(part === 'side' ? armorSide(b0) : fmtGet(b0, part));
    if (a == null && b == null) return null; // П28NP28-NP16 неизвестное с обеих сторон — не ничья
    if (a == null || b == null) return null;
    if (a !== b) return a > b ? 'a' : 'b';
  }
  return 'tie';
}
// ПEP3-230 (EP07): маскировка лексикографически still/moving/shooting,
// как броня (DF30); отсутствующий компонент при равных — null.
function camoBetter(a0, b0) {
  if (camoRu(a0) == null || camoRu(b0) == null) return null;
  const ok = (x0) => {
    const x = strictNumFmt(x0);
    return typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 100
      ? Math.round(x * 10 - 1e-9) / 10
      : null;
  }; // DH1419D16-ZDW06 sweep camoBetter
  for (let i = 0; i < 3; i++) {
    const a = ok(fmtGet(a0, i));
    const b = ok(fmtGet(b0, i));
    if (a == null && b == null) return null; // П28NP28-NP16
    if (a == null || b == null) return null;
    if (a !== b) return a > b ? 'a' : 'b';
  }
  return 'tie';
}
function betterOf(a, b, better) {
  // JD12/JD16-230: неизвестное направление — null, а не молча 'high'.
  if (better !== 'high' && better !== 'low') return null;
  // IT16-230: только конечные числа.
  if (typeof a !== 'number' || typeof b !== 'number' || !Number.isFinite(a) || !Number.isFinite(b))
    return null;
  if (a === b) return 'tie';
  if (better === 'low') return a < b ? 'a' : 'b';
  return a > b ? 'a' : 'b';
}

// KB09b-230: ДПМ обычного орудия сходится с альфой/перезарядкой
// (alpha*60/reload; реальная таблица — отклонение ≤0,11%, округление).
// Барабан/дозарядка и неполная строка: ДПМ — самостоятельный факт.
function dpmConsistent(dpm, alpha, reload, gunType) {
  // MAX-COV MC1-230: невозможный ДПМ (строка/отрицательный/NaN) — null,
  // не факт; строка gunType='0' проверку сходимости не обходит.
  if (typeof dpm !== 'number' || !Number.isFinite(dpm) || dpm <= 0) return null;
  gunType = codeRu(gunType);
  if (gunType === 1 || gunType === 2) return dpm; // WM06 строковый код барабана канонизируется до проверки
  if (alpha == null || reload == null) return dpm; // неполная строка
  if (
    typeof alpha !== 'number' ||
    !Number.isFinite(alpha) ||
    alpha <= 0 ||
    typeof reload !== 'number' ||
    !Number.isFinite(reload) ||
    reload <= 0
  )
    return null;
  const expected = (alpha * 60) / reload;
  return Math.abs(dpm - expected) <= Math.max(1, expected * 0.02) ? dpm : null;
}
// ПEP3-230 (EP08): half-up как career-floor/trend, не float toFixed
// (12.35->12.4, 2.675->2.68). Целые счётчики — BigInt точно; дробные
// mu — по десятичной записи кратчайшего представления.
function pctTenths(part, whole) {
  // MAX-COV MC2-230: только целые счётчики; дробный/отрицательный
  // вход — null, не BigInt TypeError и не отрицательный процент.
  if (!Number.isSafeInteger(part) || !Number.isSafeInteger(whole)) return null;
  if (whole <= 0 || part < 0 || part > whole) return null;
  const n = BigInt(part) * 1000n;
  const d = BigInt(whole);
  const pct = Number((n % d) * 2n >= d ? n / d + 1n : n / d) / 10;
  // IJ03-230 (остаток FP04/GR08): края десятых — не ровно 100/0 при
  // неполном числителе.
  if (part < whole && pct >= 100) return 99.9;
  if (part > 0 && pct <= 0) return 0.1;
  return pct;
}
function roundHalfUp(x, digits) {
  if (typeof x !== 'number' || !Number.isFinite(x) || x < 0) return null;
  // KPR6-RHU: невалидный digits (undefined/отрицательный/дробный/NaN/строка)
  // бросал TypeError/RangeError из BigInt; контракт помощника — честный null.
  if (!Number.isSafeInteger(digits) || digits < 0 || digits > 15) return null;
  const str = String(x);
  if (/[eE]/.test(str)) {
    const r = Math.round(x * 10 ** digits) / 10 ** digits;
    return Number.isFinite(r) ? r : x;
  } // П28OA28-OA07 переполнение округления — конечное исходное, не Infinity
  const [int, frac = ''] = str.split('.');
  const keep = frac.slice(0, digits).padEnd(digits, '0');
  let scaled = BigInt(int) * 10n ** BigInt(digits) + BigInt(keep || '0');
  if (frac.length > digits && frac[digits] >= '5') scaled += 1n;
  const out = Number(scaled) / 10 ** digits;
  return Number.isFinite(out) ? out : x; // П28OA28-OA07
}
function ownGet(o, k) {
  // IT22-230: только собственные ключи, не унаследованные.
  try {
    return o != null && Object.hasOwn(o, k) ? o[k] : undefined;
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return undefined;
  }
}
function tankName(names, id) {
  // П28ML28-ML09: id только число/строка/BigInt для ключа имени;
  // Symbol/объект с бросающим toString — честное «Танк —», не throw.
  const idKey =
    typeof id === 'string' &&
    /^\d{1,16}$/.test(id.trim()) &&
    Number.isSafeInteger(Number(id.trim())) &&
    Number(id.trim()) > 0
      ? String(Number(id.trim())) // ПDH1226D16-ZCM02 подпись и имя по каноническому id «049» -> 49
      : typeof id === 'string' || typeof id === 'number' || typeof id === 'bigint'
        ? String(id)
        : null;
  const raw = (() => {
    if (idKey == null || !names || typeof names !== 'object' || !/^\d+$/.test(idKey))
      return idKey != null && names && typeof names === 'object' ? ownGet(names, idKey) : null;
    let ks;
    try {
      ks = Object.keys(names);
    } catch {
      return null;
    }
    const vs = ks
      .filter((k) => /^\d+$/.test(k.trim()) && Number(k.trim()) === Number(idKey))
      .map((k) => ownGet(names, k))
      .filter((v) => v !== undefined);
    return vs.length && vs.every((v) => v === vs[0]) ? vs[0] : null;
  })(); /* DH1814D16-ZGH04 */
  if (typeof raw === 'string') {
    // DM15-230: bidi/format (Cf) и длина капируются, как cleanStr
    // реплеев: U+202E и 5000 знаков в UI не уезжают.
    // HX13-230: незакрытый тег тоже режется ('<script alert(1' без '>').
    const clean = [
      ...raw.replace(
        /<[!]--[\s\S]*?(?:-->|$)|<\/?[A-Za-z][^>]*>?|<![^>]*>?/g,
        ' ',
      ) /* DH1304D16-ZDC06 только тегоподобное, хвост <3 цел */,
    ]
      .filter((ch) => !/\p{Cf}/u.test(ch))
      .map((ch) => (ch.codePointAt(0) < 32 || ch.codePointAt(0) === 127 ? ' ' : ch))
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
    // HX13-230: имя из одних combining/variation-selector — невидимое,
    // честный fallback, а не мусор в UI.
    const visible = clean
      // biome-ignore lint/suspicious/noMisleadingCharacterClass: невидимки ловятся по одному
      .replace(/\p{M}|[\uFE00-\uFE0F\u{E0100}-\u{E01EF}\u2800\u3164\u115F\uFFA0\u034F]/gu, '')
      .trim(); // IT28
    if (visible) {
      try {
        let outZKU = '';
        let nZKU = 0;
        for (const segZKU of new Intl.Segmenter('ru', { granularity: 'grapheme' }).segment(clean)) {
          const cZKU = [...segZKU.segment].length;
          if (nZKU + cZKU > 128) break;
          outZKU += segZKU.segment;
          nZKU += cZKU;
        }
        return outZKU;
      } catch (_e) {
        const cutZKU = [...clean].slice(0, 128);
        while (
          cutZKU.length &&
          /[\u{1F1E6}-\u{1F1FF}\u200d]/u.test(cutZKU[cutZKU.length - 1]) &&
          [...clean].length > 128
        )
          cutZKU.pop();
        return cutZKU.join('');
      }
    } /* DH0006D17-ZKU03 бюджет 128 кодовых точек, графема целиком или никак */
  }
  // Подпись по id — только канонический положительный safe-integer
  // id, как normalizeTankId сравнения: NaN/-5/49.5/Symbol — «Танк —».
  const validId =
    (typeof id === 'number' && Number.isSafeInteger(id) && id > 0) ||
    (typeof id === 'string' &&
      /^\d{1,16}$/.test(id.trim()) &&
      Number.isSafeInteger(Number(id.trim())) &&
      Number(id.trim()) > 0) || // ПDH1226D16-ZCM02
    (typeof id === 'bigint' && id > 0n && id <= 9007199254740991n);
  return validId ? 'Танк ' + idKey : 'Танк —';
}

module.exports = {
  dpmConsistent: dpmConsistent,
  gunTypeRu: gunTypeRu,
  tankTypeRu: tankTypeRu,
  camoRu: camoRu,
  tankClassRu: tankClassRu,
  armorSide: armorSide,
  armorRu: armorRu,
  gunDepressionRu: gunDepressionRu,
  gunDepressionBetter: gunDepressionBetter,
  armorBetter: armorBetter,
  camoBetter: camoBetter,
  betterOf: betterOf,
  pctTenths: pctTenths,
  roundHalfUp: roundHalfUp,
  ownGet: ownGet,
  tankName: tankName,
};
