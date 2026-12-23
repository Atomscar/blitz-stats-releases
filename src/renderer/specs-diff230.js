// Blitz Stats 2.3.0, ADD-H2: свой дифф ТТХ между снимками таблицы
// танков (история изменений). Только свои данные: снимок локальной
// таблицы tank-specs.js с датой и версией игры; чужих цифр нет.
// Чистый модуль без DOM: snapshot(data,date) и diff(prev,next).
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SpecsDiff230 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  // Порядок полей строки таблицы tank-specs.js (см. её шапку).
  var FIELDS = [
    ['hp', 'Здоровье'],
    ['speed', 'Скорость'],
    ['view', 'Обзор'],
    ['damage', 'Урон'],
    ['penetration', 'Пробитие'],
    ['reload', 'Перезарядка'],
    ['dpm', 'ДПМ'],
    ['priceType', 'Тип цены'],
    ['price', 'Цена'],
    ['gunType', 'Тип орудия'],
    ['tier', 'Уровень'],
    ['tankType', 'Тип танка'],
  ];
  function isObj(v) {
    try {
      return !!v && typeof v === 'object' && !Array.isArray(v);
    } catch (_e) {
      void _e;
      return false;
    }
  }
  // П28ML28-ML10: бросающие геттеры/Proxy снимка — поле отсутствует
  // или строка пропущена, как safeGet соседних модулей (HZ28).
  function safeGet(o, k) {
    try {
      return o == null ? undefined : o[k];
    } catch (_e) {
      void _e;
      return undefined;
    }
  }
  function safeKeys(o) {
    try {
      return Object.keys(o);
    } catch (_e) {
      void _e;
      return null;
    }
  }
  // DH2144-U: снимок — только канонические id и валидные строки ТТХ
  // (12 полей, конечные числа/null, HP>0, уровень 1..11); мусорные
  // ключи ('abc', '__proto__') и строки [null,null] в историю не
  // попадают. Кап числа танков: таблица — 742, снимок на 200000
  // строк — не данные, а отказ.
  var MAX_TANKS = 5000;
  function canonId(id) {
    if (typeof id !== 'string') return null;
    var t = id.trim(); /* DH1126D16-ZBT06 '049'/' 49 '/'+49' — один танк, как TankSpecs.get */
    // DH2349D16-ZKP11: полный канон id как TankSpecs.get — '0x31',
    // '0b110001', '0o61', экспонента — тот же танк 49.
    if (/^[+]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) {
      var b = BigInt(t.replace(/^[+]/, ''));
      return b > 0n && b <= 9007199254740991n ? b.toString() : null;
    } /* DH2349D16-ZKP11 */
    if (/^\+?\d{1,16}(?:\.(?:0|00|0{4,}))?$/.test(t)) {
      var c = t
        .replace(/\.0+$/, '')
        .replace(/^\+?0+(?=\d)/, '')
        .replace(/^\+/, '');
      return c !== '0' && Number.isSafeInteger(Number(c)) ? c : null;
    } /* DH2206D16-ZJK05 */
    if (/^[+]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)$/.test(t) && t.replace(/\D/g, '').length <= 15) {
      var n = Number(t);
      return Number.isSafeInteger(n) && n > 0 ? String(n) : null;
    } /* DH2349D16-ZKP11 */
    return null;
  }
  function canonTanks(tanks) {
    var out = {};
    var conflict = {};
    var ids = safeKeys(tanks);
    if (!ids) return null;
    for (var i = 0; i < ids.length; i++) {
      var cid = canonId(ids[i]);
      if (!cid || conflict[cid]) continue;
      var row = cleanRow(safeGet(tanks, ids[i]));
      if (!row) continue;
      if (!Object.hasOwn(out, cid)) out[cid] = row;
      else if (JSON.stringify(out[cid]) !== JSON.stringify(row)) {
        delete out[cid];
        conflict[cid] = true;
      } // ПDH1226D16-ZCM05 конфликт алиасов 49/«049» — танк честно отсутствует, не первая строка
    }
    return out;
  }
  // П25CE-OU01: строка снимка судится теми же физическими капами,
  // минимумами, целочисленностью и словарями кодов, что сравнение
  // танков (tank-compare specNum/gunTypeRu/tankTypeRu): невозможные
  // ТТХ (дробная прочность, скорость -50, тип цены 7, цена -5, тип
  // орудия 9, тип танка 8) в снимок и дифф как факты не попадают.
  // null поля — честное «нет данных», как прежде (reload автозарядки).
  var ROW_RULES = [
    { min: 10, max: 10000, int: true }, // hp
    { min: 5, max: 120 }, // speed, дробная бывает
    { min: 50, max: 600, int: true }, // view
    { min: 1, max: 2000, int: true }, // damage
    { min: 1, max: 500, int: true }, // penetration
    { min: 1, max: 60 }, // reload, дробная бывает
    { min: 10, max: 10000, int: true }, // dpm
    { min: 0, max: 1, int: true }, // priceType: 0 кредиты, 1 золото
    { min: 0, max: 1000000000, int: true }, // price — П29QB29DH2106-QB12 кап как p1 tankSpec
    { min: 0, max: 2, int: true }, // gunType: обычное/барабан/дозарядка
    { min: 1, max: 15, int: true }, // tier I-XV /* DH1126D16-ZBT05 уровень XII не выпадает из снимка */
    { min: 0, max: 2, int: true }, // tankType: иссл./премиум/коллекц.
  ];
  // Строка читается один раз через safeGet в копию: повторные
  // геттеры диффа не могут изменить/уронить уже проверенные поля.
  function round2HalfUpSD(n) {
    var m = /^(\d+)(?:\.(\d+))?$/.exec(String(n));
    if (!m) return Math.round(n * 100) / 100;
    var frac = (m[2] || '').padEnd(3, '0');
    var units = BigInt(m[1]) * 100n + BigInt(frac.slice(0, 2));
    if (frac[2] >= '5') units += 1n;
    return Number(units) / 100;
  } /* DH2349D16-ZKR05 */
  function cleanRow(row) {
    let isArr = false;
    try {
      isArr = Array.isArray(row);
    } catch (_e) {
      void _e;
      return null;
    }
    if (!isArr) return null;
    const len = safeGet(row, 'length');
    if (typeof len !== 'number' || len < FIELDS.length) return null;
    const out = [];
    for (var i = 0; i < FIELDS.length; i++) {
      var v = safeGet(row, i);
      var rule = ROW_RULES[i];
      // П29QB29DH2106-QB12: невозможная цена — null цены, остальные
      // ТТХ танка из снимка не выбрасываются молча.
      if (
        i === 8 &&
        v != null &&
        (typeof v !== 'number' ||
          !Number.isFinite(v) ||
          !Number.isInteger(v) ||
          v < rule.min ||
          v > rule.max)
      )
        v = null;
      out.push(
        v == null
          ? null
          : (i === 1 || i === 5) && typeof v === 'number' && Number.isFinite(v)
            ? round2HalfUpSD(v)
            : v,
      ); // ПDH0144D16-TE09 + DH2349D16-ZKR05 десятичный half-up
      if (v == null) continue;
      if (typeof v !== 'number' || !Number.isFinite(v)) return null;
      if (rule.int && !Number.isInteger(v)) return null;
      if (v < rule.min || v > rule.max) return null;
    }
    if (typeof out[0] !== 'number' || !Number.isInteger(out[10])) return null;
    // П27GX-YA02: связи полей, не только каждое поле отдельно:
    // барабан/дозарядка без перезарядки (конвенция таблицы), цена
    // только с валютой, цена 0 — только кредиты («цены нет»), ДПМ
    // обычного/неизвестного орудия сходится с уроном/перезарядкой.
    if ((out[9] === 1 || out[9] === 2) && out[5] != null) return null;
    if (out[8] != null && out[7] == null) return null;
    if (out[8] === 0 && out[7] !== 0) return null;
    if (out[9] !== 1 && out[9] !== 2 && out[3] != null && out[5] != null && out[6] != null) {
      var expected = (out[3] * 60) / out[5];
      if (Math.abs(out[6] - expected) > Math.max(1, expected * 0.02)) return null;
    }
    return out;
  }

  function snapshot(data, dateIso) {
    const srcTanks = isObj(data) ? safeGet(data, 'tanks') : null;
    if (!isObj(srcTanks)) return null;
    var ids = safeKeys(srcTanks);
    if (!ids || ids.length > MAX_TANKS) return null;
    var tanks = canonTanks(srcTanks) || {}; /* DH1126D16-ZBT06 ключи снимка каноничны */
    if (
      !Object.keys(tanks).length &&
      !ids.some((id) => canonId(id) && cleanRow(safeGet(srcTanks, id)))
    )
      return null; // ПDH1226D16-ZCM05 все строки конфликт алиасов — снимок честно пуст, не null и не первая строка
    // DH1519-JB09 + П25CE-OU02: дата и версия снимка — теми же
    // строгими правилами, что diff: дата целиком (мусорный хвост —
    // не чистая дата), версия из пробелов — отсутствующая.
    return {
      date: validDate(dateIso),
      version: validVersion(safeGet(data, 'version')),
      tanks: tanks,
    };
  }
  function validDate(v) {
    if (typeof v !== 'string') return null;
    // П25CE-OU02: якорь конца — дата с мусорным хвостом не факт.
    var dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
    if (!dm) return null;
    var chk = new Date(Date.UTC(2000, +dm[2] - 1, +dm[3]));
    chk.setUTCFullYear(+dm[1]);
    return chk.getUTCFullYear() === +dm[1] &&
      chk.getUTCMonth() === +dm[2] - 1 &&
      chk.getUTCDate() === +dm[3]
      ? dm[0]
      : null;
  }
  function validVersion(v) {
    /* ПDH0144D16-TE10 строгий токен, как tankSpec */
    return typeof v === 'string' && /^[\w.-]{1,32}$/.test(v.trim()) ? v.trim() : null;
  }
  // П23SD234 (QC 19:54): кодовые поля печатаются словами словаря,
  // цена — с валютой своего снимка и группировкой разрядов, а не
  // сырыми кодами «Тип цены 0 → 1» и «Цена 100000 → 5000».
  var CODE_WORDS = {
    priceType: ['кредиты', 'золото'],
    gunType: ['обычное', 'барабан', 'дозарядка'],
    tankType: ['исследуемый', 'премиум', 'коллекционный'],
  };
  function groupInt(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
  }
  function formatValue(field, value, row) {
    if (value == null) return null;
    if (CODE_WORDS[field]) return CODE_WORDS[field][value] || String(value);
    if (field === 'price') {
      var currency = row && row[7] === 1 ? 'золота' : 'кредитов';
      return groupInt(value) + ' ' + currency;
    }
    return String(value);
  }
  function diff(prev, next) {
    const prevTanks = isObj(prev) ? safeGet(prev, 'tanks') : null;
    const nextTanks = isObj(next) ? safeGet(next, 'tanks') : null;
    if (!isObj(prevTanks) || !isObj(nextTanks))
      return {
        ok: false,
        reason: 'нет двух снимков для сравнения',
        added: [],
        removed: [],
        changed: [],
      };
    const prevIds = safeKeys(prevTanks);
    const nextIds = safeKeys(nextTanks);
    if (!prevIds || !nextIds || prevIds.length > MAX_TANKS || nextIds.length > MAX_TANKS)
      return {
        ok: false,
        reason: 'снимок ТТХ слишком большой — не данные справочника',
        added: [],
        removed: [],
        changed: [],
      };
    // DH2219-PV08: обе даты известны и история идёт назад — отказ,
    // а не ok с обратным знаком изменения.
    var fromDate0 = validDate(safeGet(prev, 'date'));
    var toDate0 = validDate(safeGet(next, 'date'));
    if (fromDate0 && toDate0 && toDate0 < fromDate0)
      return {
        ok: false,
        reason: 'даты снимков ТТХ идут назад: следующий снимок раньше прошлого',
        fromDate: fromDate0,
        toDate: toDate0,
        added: [],
        removed: [],
        changed: [],
      };
    var added = [],
      removed = [],
      changed = [];
    var prevCanon = canonTanks(prevTanks) || {}; /* DH1126D16-ZBT06 дифф по каноничным id */
    var nextCanon = canonTanks(nextTanks) || {};
    Object.keys(nextCanon).forEach((id) => {
      var b = nextCanon[id];
      var a = prevCanon[id] || null;
      if (!a) {
        // DH1644-KW05: битая строка прошлого снимка = отсутствие
        added.push(id);
        return;
      }
      FIELDS.forEach((f, i) => {
        // DH2144-U: NaN равен NaN и Infinity равен Infinity —
        // неизменное поле не «изменилось само в себя».
        var same =
          a[i] === b[i] ||
          (typeof a[i] === 'number' &&
            typeof b[i] === 'number' &&
            Number.isNaN(a[i]) &&
            Number.isNaN(b[i]));
        if (!same)
          changed.push({
            tankId: id,
            field: f[0],
            label: f[1],
            from: a[i] == null ? null : a[i],
            to: b[i] == null ? null : b[i],
            fromText: formatValue(f[0], a[i], a),
            toText: formatValue(f[0], b[i], b),
          });
      });
    });
    Object.keys(prevCanon).forEach((id) => {
      if (!nextCanon[id]) removed.push(id); // DH1644-KW05
    });
    return {
      ok: true,
      fromDate: validDate(safeGet(prev, 'date')),
      toDate: validDate(safeGet(next, 'date')),
      fromVersion: validVersion(safeGet(prev, 'version')),
      toVersion: validVersion(safeGet(next, 'version')),
      added: added,
      removed: removed,
      changed: changed,
    };
  }
  // П27GX-YA03: экспортированные таблицы заморожены с элементами,
  // как у соседей (tank-lab229/tank-compare): мутация снаружи не
  // меняет подписи следующих диффов.
  FIELDS.forEach((f) => {
    Object.freeze(f);
  });
  return Object.freeze({
    snapshot: snapshot,
    diff: diff,
    formatValue: formatValue,
    FIELDS: Object.freeze(FIELDS),
  });
});
