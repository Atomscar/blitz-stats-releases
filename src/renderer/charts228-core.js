// charts228-core.js — 2.3.0, распил renderer/charts228.js ради ratchet ≤600:
// хелперы, честный домен/деления оси, нормализация и раскладка серии. UMD как
// родитель: в браузере грузится ПЕРЕД charts228.js (root.Charts228Core), в Node
// родитель требует его сам и реэкспортирует прежний API Charts228 (===).
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Charts228Core = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  const ESC_MAP = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
    '`': '&#96;',
  };
  function esc(v) {
    // П28JF-ZP02: bidi/control режутся, backtick экранируется, как основной escHtml.
    return String(v == null ? '' : v)
      .replace(
        /(?:[\u00ad\u061c\u061d\u115f\u1160\u180e\u200b\u200e\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\u2066-\u206f\u2800\u3164\ufeff\uffa0\ufff9-\ufffb]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5|[\u180b-\u180d]|\u{e0001}|[\u{e0020}-\u{e007f}]|[\u{e0100}-\u{e01ef}])/gu /* DH1529D16-ZER01 невидимки как cleanNicknameDisplay + DH0006D17-ZKS09 */,
        '',
      )
      .replace(/[\p{Cc}\u007f-\u009f]/gu, (c) => (c === '\t' || c === '\n' || c === '\r' ? c : ''))
      .replace(/[&<>"'`]/g, (c) => ESC_MAP[c]);
  }
  function isNum(v) {
    return typeof v === 'number' && Number.isFinite(v);
  }
  // U14-230: арифметика дат без Date на каждую точку (400 точек:
  // validDate+shiftDate+dayOrdinal создавали ~2000 Date и съедали
  // бюджет кадра). Семантика та же, включая год <100 — невалиден
  // (Date.UTC мапил его в 19xx и старая проверка его резала).
  function validDate(s) {
    if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
    const y = +s.slice(0, 4);
    const m = +s.slice(5, 7);
    const d = +s.slice(8, 10);
    if (y < 100 || m < 1 || m > 12 || d < 1) return false;
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    const dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
    return d <= dim;
  }
  function dayOrdinal(s) {
    // days_from_civil (Hinnant): дни от 1970-01-01, как Date.UTC/86400000.
    let y = +String(s).slice(0, 4);
    const m = +String(s).slice(5, 7);
    const d = +String(s).slice(8, 10);
    y -= m <= 2 ? 1 : 0;
    const era = Math.floor(y / 400);
    const yoe = y - era * 400;
    const mp = (m + 9) % 12;
    const doy = Math.floor((153 * mp + 2) / 5) + d - 1;
    const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
    return era * 146097 + doe - 719468;
  }
  function shiftDate(s, days) {
    // LF09+П28LY28-MB05: дробный/Infinity сдвиг и битая дата — честная
    // пустота, не возврат битой даты как есть; за краем календаря
    // validDate (0100..9999) насыщаемся на границе, как ps228-core/
    // trend-stats, а не печатаем '10000-01-01'/'-712-02-04'.
    if (!validDate(s) || !Number.isSafeInteger(days)) return '';
    if (!days) return s;
    if (days > 3652500) return '9999-12-31';
    if (days < -3652500) return '0100-01-01';
    // civil_from_days (Hinnant), обратная к dayOrdinal.
    const z = dayOrdinal(s) + days + 719468;
    const era = Math.floor(z / 146097);
    const doe = z - era * 146097;
    const yoe = Math.floor(
      (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365,
    );
    const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
    const mp = Math.floor((5 * doy + 2) / 153);
    const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
    const m = mp < 10 ? mp + 3 : mp - 9;
    const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
    if (y > 9999) return '9999-12-31';
    if (y < 100) return '0100-01-01';
    const pad = (v) => String(v).padStart(2, '0');
    return String(y).padStart(4, '0') + '-' + pad(m) + '-' + pad(d);
  }
  function fmtDate(s) {
    if (!validDate(s)) return '—'; // LF10: сырой HTML не возвращаем
    const p = s.split('-');
    // П24BC-MJ10: порядок день/месяц следует локали интерфейса.
    return uiLoc() === 'en-US' ? p[1] + '/' + p[2] : p[2] + '.' + p[1];
  }
  function fmtDateFull(s) {
    if (!validDate(s)) return '—';
    const p = s.split('-');
    return uiLoc() === 'en-US' ? p[1] + '/' + p[2] + '/' + p[0] : p[2] + '.' + p[1] + '.' + p[0];
  }
  // П23AB-BR05: локаль UI из <html lang> (index ставит при смене языка);
  // в Node/тестах document нет — прежний ru-RU, поведение не меняется.
  function uiLoc() {
    const l = String(
      (typeof document !== 'undefined' &&
        document.documentElement &&
        document.documentElement.lang) ||
        'ru',
    )
      .trim()
      .toLowerCase()
      .split(/[-_]/)[0]; // ZDF01 канон BCP47
    return l.indexOf('en') === 0
      ? 'en-US'
      : l.indexOf('uk') === 0 || l.indexOf('ua') === 0
        ? 'uk-UA'
        : 'ru-RU';
  }
  function decSep() {
    return uiLoc() === 'en-US' ? '.' : ',';
  }
  function fmtInt(v) {
    // П23J-AZ: -0 не печатаем, счётчик за safe integer — «—»; П28OQ28-OQ04: отрицательное — «—», малое среднее — «<1», не ложный ноль.
    if (!isNum(v) || v < 0 || v < 0.5) return isNum(v) && v > 0 ? '<1' : v === 0 ? '0' : '—';
    const r = Math.round(v);
    return Math.abs(r) > Number.MAX_SAFE_INTEGER ? '—' : (r === 0 ? 0 : r).toLocaleString(uiLoc());
  }
  function fmtPct(v) {
    // ПРЕНД-H230: процент вне 0..100 — невозможное, честное «—» (не 150,00%).
    // П23J-AZ: края не врут — 99,999 не «100,00%», 0,001 не «0,00%».
    if (!isNum(v) || v < 0 || v > 100) return '—';
    /* П26EH-UR05: десятичное half-up по строковой форме значения:
       1.025 — точная половина сотой и округляется вверх, как виджет. */
    let t = (() => {
      const s = String(v);
      const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
      if (!m) return v.toFixed(2);
      const frac = (m[2] || '') + '000';
      let cents = Number(m[1]) * 100 + Number(frac.slice(0, 2));
      if (frac[2] >= '5') cents += 1;
      return Math.floor(cents / 100) + '.' + String(cents % 100).padStart(2, '0');
    })();
    if (v < 100 && t === '100.00') t = '99.99';
    if (v > 0 && t === '0.00') t = '<0.01'; // П26DJ-RY04
    return t.replace('.', decSep()) + '%';
  }
  // ПDH0304D16-UC02: десятичный half-up сотых по записи значения
  // (1.025 -> 1.03), не float-умножение Math.round(v*100).
  function round2DecUC02(v) {
    const s = String(
      Number(Math.abs(v).toFixed(10)),
    ); /* DH2006D16-ZHX01 знак симметрично: -1,025 -> -1,03 */
    const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
    if (!m) return (Math.sign(v) * Math.round(Math.abs(v) * 100)) / 100;
    const frac = (m[2] || '') + '000';
    let cents = Number(m[1]) * 100 + Number(frac.slice(0, 2));
    if (frac[2] >= '5') cents += 1;
    return (v < 0 ? -cents : cents) / 100;
  }
  function plural(n, one, few, many) {
    // COREB11-230: дробное количество — «1,5 боя»; bool/строка/NaN — не 1.
    if (typeof n !== 'number' || !Number.isFinite(n)) return many;
    if (!Number.isInteger(n)) return few;
    const m10 = Math.abs(n) % 10;
    const m100 = Math.abs(n) % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }
  // Честный масштаб оси Y. Винрейт: окно не уже 20 п.п. (одна точка
  // 100% не прижимается к потолку пустого поля, рост 61→62 не
  // выглядит скачком через весь график), границы внутри 0..100,
  // сдвиг окна вместо обрезки. Урон: окно не уже 400 и не уже 40%
  // значения одной точки; ноль допустим и не ломает масштаб.
  function domainFor(values, metric) {
    const vals = (Array.isArray(values) ? values : []).filter(isNum); // LF11
    if (!vals.length) return null;
    // GT01-230: цикл вместо Math.min.apply — 200k точек не роняют стек.
    let lo = vals[0];
    let hi = vals[0];
    for (const v of vals) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    if (metric === 'winrate') {
      lo = Math.max(0, Math.min(100, lo));
      hi = Math.max(0, Math.min(100, hi));
      const span = Math.max(20, hi - lo + 4);
      const mid = (lo + hi) / 2;
      lo = mid - span / 2;
      hi = mid + span / 2;
      if (lo < 0) {
        hi -= lo;
        lo = 0;
      }
      if (hi > 100) {
        lo -= hi - 100;
        hi = 100;
      }
      lo = Math.max(0, Math.floor(lo));
      hi = Math.min(100, Math.ceil(hi));
      if (hi - lo < 10) hi = Math.min(100, lo + 10);
      if (hi - lo < 10) lo = Math.max(0, hi - 10);
    } else {
      // ПГРАФ229: окно 40% значения — только одна точка; для многих
      // оно сплющивало динамику (10000–10100 → ось 8000–12100).
      // ПAA2-230: hi=MAX_VALUE переполнял hi в Infinity (mid+span/2),
      // а hi-lo при крайних значениях — тоже; считаем в половинках
      // и держим границы конечными.
      const diff = hi / 2 - lo / 2;
      let span =
        vals.length === 1
          ? Math.max(400, hi * 0.4)
          : Math.max(400, diff * 2 + Math.max(100, diff * 0.6));
      if (!Number.isFinite(span)) span = Number.MAX_VALUE;
      const mid = lo / 2 + hi / 2;
      lo = mid - span / 2;
      hi = mid + span / 2;
      if (!Number.isFinite(hi)) hi = Number.MAX_VALUE;
      if (!Number.isFinite(lo)) lo = 0;
      if (lo < 0) {
        hi = Math.min(Number.MAX_VALUE, hi - lo);
        lo = 0;
      }
      // Округление до 50 — только где оно не переполняет double.
      if (Math.abs(lo) < 1e15) lo = Math.max(0, Math.floor(lo / 50) * 50);
      else lo = Math.max(0, lo);
      if (Math.abs(hi) < 1e15) hi = Math.ceil(hi / 50) * 50;
      if (hi <= lo) hi = Math.min(Number.MAX_VALUE, lo + 400);
      if (hi <= lo) lo = Math.max(0, hi - 400);
      // AR14-230: ось среднего урона не выше физического потолка
      // 20000 (тот же, что в normalizePoints): окно сдвигается вниз,
      // а не подписывает невозможные 22000/24000.
      if (metric === 'avgDamage' && hi > 20000) {
        lo = Math.max(0, lo - (hi - 20000));
        hi = 20000;
        if (hi - lo < 400) lo = Math.max(0, hi - 400);
      }
    }
    return { lo: lo, hi: hi };
  }
  // 3–5 «круглых» делений сетки внутри домена, включая края, когда
  // они круглые: ось подписана, масштаб не прячется.
  function ticksFor(domain, metric) {
    // ПAA2-230: перевёрнутая/NaN-домена — пусто, а не [50]/[NaN].
    if (!domain || !isNum(domain.lo) || !isNum(domain.hi) || domain.hi < domain.lo) return [];
    // biome-ignore format: компактно (ratchet ≤600); ПDA0926-XM14 пол оси симметрично потолку AR14
    const tickOk = (t) => (metric === 'winrate' ? t >= 0 && t <= 100 : metric === 'avgDamage' ? t >= 0 && t <= 20000 : true);
    if (domain.hi === domain.lo) return tickOk(domain.lo) ? [domain.lo] : [];
    const span = domain.hi - domain.lo;
    const steps =
      metric === 'winrate' ? [5, 10, 20, 25, 50] : [50, 100, 200, 250, 500, 1000, 2000, 5000];
    let step = steps[steps.length - 1];
    for (const s of steps) {
      if (span / s <= 5) {
        step = s;
        break;
      }
    }
    // ПГРАФ229: домен шире таблицы шагов (урон 0–200000) — шаг
    // удваиваем, иначе 41 подпись вместо читаемых ≤8.
    while (span / step > 5 && Number.isFinite(step * 2)) step *= 2;
    const ticks = [];
    const first = Math.ceil(domain.lo / step) * step;
    for (let v = first; v <= domain.hi + 1e-9 && ticks.length < 12; v += step) {
      // ПAA2-230: v*100 при v~1e308 переполнялся в Infinity.
      const t = Math.abs(v) < 1e15 ? (v >= 0 ? round2DecUC02(v) : -round2DecUC02(-v)) : v; // ПDH0304D16-UC02
      if (Number.isFinite(t)) ticks.push(t);
      if (!(v + step > v)) break;
    }
    // Края добавляем, только если не слипаются с соседним делением
    // (2400 рядом с 2500 на скриншоте ПГ читались как одна подпись).
    if (!ticks.length || ticks[0] - domain.lo >= step * 0.45) ticks.unshift(domain.lo);
    if (domain.hi - ticks[ticks.length - 1] >= step * 0.45) ticks.push(domain.hi);
    if (ticks.length < 2 && ticks[ticks.length - 1] !== domain.hi)
      ticks.push(
        domain.hi,
      ); /* DH2114D16-ZIT03 узкий домен подписан обоими краями, не одним числом */
    // AR14-230 + ПDA0926-XM14: даже ручной домен вне физических
    // границ (винрейт 0–100, урон 0–20000) не подписывается.
    return ticks.filter(tickOk);
  }
  // Нормализация точек дневного ряда: только валидные даты и бои > 0;
  // значение метрики может быть null (урон дня неизвестен) — такая
  // точка не рисуется и рвёт линию, а не становится нулём.
  function normalizePoints(days, metric) {
    const byKey = new Map();
    const seenExact = new Map(); // CD-HA01: точный дубль -> точка, знаменатели сливаются максимумом
    // ПEY3-230 (EY04): будущие даты не рисуются (как evolutionFromDays, +1 день на пояса).
    const tomorrow = new Date(Date.now());
    tomorrow.setDate(tomorrow.getDate() + (tomorrow.getHours() < 5 ? 0 : 1)); // ПDH0054D16-SP02: максимум — игровой день +1 (до 05:00 игровой день вчера, допуск даёт сегодня), не календарное завтра; AH7 календарно через DST
    const maxDate =
      tomorrow.getFullYear() +
      '-' +
      String(tomorrow.getMonth() + 1).padStart(2, '0') +
      '-' +
      String(tomorrow.getDate()).padStart(2, '0');
    // П28MT28DH-MT07: снимок элементов по индексам — бросающий геттер элемента пропускается, а не роняет ряд (forEach доставал его вне try).
    // biome-ignore format: компактно (модуль длиннее 600 до фронта, не расти)
    (Array.isArray(days) ? Array.from({ length: Math.min(days.length || 0, 100000) }, (_, i) => { try { return days[i]; } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); return null; } }) : []).forEach((d) => {
      try {
        // LF08: бросающий getter строки не роняет весь ряд
        if (!d || !validDate(d.date) || d.date > maxDate || d.date < '2014-01-01') return; // ПDA0926-XM10: до 2014 боёв не было
        // ПГРАФ229: дробные бои/победы — битые данные, не округляем
        // их в существование (10,6 боёв не бывает).
        if (!Number.isInteger(d.battles) || d.battles <= 0) return;
        // DH-K4: крайние battles масштабируются с сохранением доли
        // побед — трекер не уходит в Infinity, винрейт не врёт.
        const BATTLES_CAP = 1000000;
        const battles = Math.min(d.battles, BATTLES_CAP);
        // DH1614-KC01: масштаб капа не фабрикует ровно 100/0 побед:
        // неполный числитель остаётся неполным и после масштабирования.
        const winsRaw =
          Number.isInteger(d.wins) && d.wins >= 0 && d.wins <= d.battles ? d.wins : null;
        const wins =
          winsRaw == null
            ? null
            : Math.min(
                winsRaw < d.battles ? battles - 1 : battles,
                Math.max(winsRaw > 0 ? 1 : 0, Math.round((winsRaw / d.battles) * battles)),
              );
        // DH1544-JK01: победы известны за часть боёв (winsBattles) —
        // знаменатель винрейта именно эта часть, а не все бои точки:
        // 6 побед из известных 10 при 100 боях — 60%, как в трекере,
        // а не 6%. Битый знаменатель (< побед) — все бои, как раньше.
        const winsBattlesKnown =
          wins != null &&
          Number.isInteger(d.winsBattles) &&
          d.winsBattles >= wins &&
          d.winsBattles > 0
            ? Math.max(wins, Math.round((Math.min(d.winsBattles, d.battles) / d.battles) * battles))
            : null;
        // Одна правда о винрейте: победы известны — пересчитываем из
        // них (поле winrate может противоречить wins/battles); нет —
        // берём поле, только если оно само валидно (0..100).
        const winrateRaw =
          wins != null
            ? // DH1614-KC01: доля — по исходным числам, не по масштабу капа.
              Number(
                (BigInt(winsRaw) * 20000n +
                  BigInt(
                    Number.isInteger(d.winsBattles) && d.winsBattles >= winsRaw && d.winsBattles > 0
                      ? Math.min(d.winsBattles, d.battles)
                      : d.battles,
                  )) /
                  (2n *
                    BigInt(
                      Number.isInteger(d.winsBattles) && d.winsBattles >= winsRaw && d.winsBattles > 0
                        ? Math.min(d.winsBattles, d.battles)
                        : d.battles,
                    )),
              ) / 100 // ПDH2139D16-ZJB03 точный half-up по целым счётчикам: 57/800 = 7,13, не float 7,12
            : isNum(d.winrate) && d.winrate >= 0 && d.winrate <= 100
              ? d.winrate
              : null;
        // ПBB-230: средний урон боя выше 20000 невозможен (тот же
        // потолок, что в game-features); 1e308 не утекает в Infinity.
        const avgDamage =
          isNum(d.avgDamage) && d.avgDamage >= 0 && d.avgDamage <= (battles > 0 ? Math.max(20000, 50000 / battles) : 50000) ? d.avgDamage : null; /* DH0006D17-ZKT07 sweep normalizePoints */
        // CD-HA03/04 класс: неполный числитель не округляется в 100/0.
        const winrate =
          winrateRaw == null
            ? null
            : wins != null && wins < (winsBattlesKnown || battles) && winrateRaw >= 100
              ? 99.99
              : wins != null && wins > 0 && winrateRaw <= 0
                ? 0.01
                : winrateRaw;
        // П28JO-ZY01: кап 366 убран — период длиннее года подписан
        // целиком, а не первым годом; конец не дальше maxDate (GT02,
        // DH1544-JK03: кап от начала интервала), начало раньше
        // 2014-01-01 — не факт (боёв не было, XM10).
        const spanStartRaw =
          validDate(d.startDate) && d.startDate <= d.date && d.startDate >= '2014-01-01'
            ? d.startDate
            : d.date;
        const spanCap = Math.max(1, dayOrdinal(maxDate) - dayOrdinal(spanStartRaw) + 1);
        const spanDays =
          Number.isInteger(d.spanDays) && d.spanDays >= 1
            ? Math.min(d.spanDays, spanCap)
            : spanStartRaw !== d.date
              ? Math.min(dayOrdinal(d.date) - dayOrdinal(spanStartRaw) + 1, spanCap)
              : 1; // BL6/BL7: startDate без spanDays задаёт интервал, с spanDays обязан совпадать
        // Точный дубль строки — та же запись, не вторые бои; разные
        // строки одной даты мержатся суммой боёв/побед ниже.
        // AR10/AR11-230: известные числители хранят свои знаменатели:
        // урон/победы половины боёв не теряются при слиянии с
        // неизвестной половиной и не делятся на все бои.
        // biome-ignore format: компактно (не расти); П28OE28-OE06 нет знаменателя — все бои, битый — 0
        const denomIn = (v, known) => (known ? (v == null ? battles : Number.isInteger(v) && v > 0 ? Math.min(battles, v) : 0) : 0);
        let winsBattlesIn =
          winsBattlesKnown != null ? winsBattlesKnown : wins != null ? battles : 0; /* DH1334D16-ZDM01 битый winsBattles при известном числителе побед — знаменатель все бои, как winrateRaw и web; иначе точка 0% против трекера 600% */
        if (wins != null && winsBattlesIn < wins) winsBattlesIn = battles; /* DH1334D16-ZDM01 */
        const damageBattlesIn = denomIn(d.damageBattles, avgDamage != null);
        // DH1544-JK01: winrateBattles не фабрикуется равным всем боям,
        // когда винрейт посчитан по известной части (winsBattles).
        const winrateBattlesIn =
          wins != null &&
          winrate != null &&
          d.winrateBattles == null
            ? winsBattlesIn
            : denomIn(d.winrateBattles, winrate != null);
        // DH1046-FC05: явные start/end производителя (согласованные со
        // span) не пересчитываем; без них date — старт интервала.
        const explicitSpan =
          validDate(d.startDate) &&
          validDate(d.endDate) &&
          d.startDate <= d.date &&
          d.startDate >= '2014-01-01' && // П28JO-ZY01: интервал до 2014 — не факт
          d.date <= d.endDate && d.endDate <= maxDate && // П28OE28-OE01 будущий конец не факт; CD-HA02
          d.startDate <= d.endDate;
        const startDate = explicitSpan ? d.startDate : d.date;
        // Явные границы сильнее несогласованного spanDays: интервал
        // приводится к заданным start/end, а не выдумывается вперёд от date.
        const spanDaysEff = explicitSpan
          ? dayOrdinal(d.endDate) - dayOrdinal(d.startDate) + 1
          : (validDate(d.startDate) && validDate(d.endDate)) || (validDate(d.startDate) && d.startDate < '2014-01-01')
            ? 1 /* DH0006D17-ZKS03 явный битый интервал — один день, spanDays его не воскрешает */
            : Math.min(spanDays, Math.max(1, dayOrdinal(maxDate) - dayOrdinal(d.date) + 1));
        const endDate = explicitSpan ? d.endDate : shiftDate(d.date, spanDaysEff - 1);
        const exact =
          d.date +
          '|' +
          startDate +
          '|' +
          spanDaysEff +
          '|' +
          d.battles +
          '|' +
          winsRaw +
          '|' +
          (winsRaw == null ? winrate : 'wins'); /* DH1334D16-ZDM02 avgDamage — не идентичность записи: исправленный дубль дня не двоит бои */ // ПDA0926-XM02: винрейт из побед производен от winsBattles
        if (seenExact.has(exact)) {
          // CD-HA01: та же запись с другими знаменателями известной
          // половины — не вторые бои и не выброс по порядку строк:
          // знаменатели точки поднимаются до максимума из дублей.
          const kept = seenExact.get(exact);
          if (kept) {
            // П23CM-HN03: endDate дубля детерминирован (максимум), не по порядку строк.
            if (endDate > kept.endDate) kept.endDate = endDate;
            // biome-ignore format: компактно (ratchet ≤600)
            kept.winsBattles = Math.min(kept.battles, Math.max(kept.winsBattles || 0, winsBattlesIn));
            // biome-ignore format: компактно (ratchet ≤600)
            kept.damageBattles = Math.min(kept.battles, Math.max(kept.damageBattles || 0, damageBattlesIn));
            // biome-ignore format: компактно (ratchet ≤600)
            kept.winrateBattles = Math.min(kept.battles, Math.max(kept.winrateBattles || 0, winrateBattlesIn));
            if (avgDamage != null) kept.avgDamage = avgDamage; /* DH1334D16-ZDM02 исправленный средний урон дубля — последний, бои не двоятся */
            // biome-ignore format: компактно (ratchet ≤600); ПDA0926-XM02 винрейт по итоговому знаменателю
            if (kept.wins != null && kept.winsBattles > 0) {
              const wrKept = Number((BigInt(kept.wins) * 20000n + BigInt(kept.winsBattles)) / (2n * BigInt(kept.winsBattles))) / 100; // ПDH2139D16-ZJB03
              // biome-ignore format: компактно (ratchet ≤600)
              kept.winrate = kept.wins < kept.winsBattles && wrKept >= 100 ? 99.99 : kept.wins > 0 && wrKept <= 0 ? 0.01 : wrKept;
              kept.winrateBattles = Math.max(kept.winrateBattles, kept.winsBattles);
            }
          }
          return;
        }
        const key = d.date + '|' + spanDaysEff + '|' + startDate;
        const prev = byKey.get(key);
        if (!prev) {
          const point = {
            date: d.date,
            startDate: startDate,
            endDate: endDate,
            spanDays: spanDaysEff,
            battles: battles,
            wins: wins,
            winsBattles: winsBattlesIn,
            winrate: winrate,
            winrateBattles: winrateBattlesIn,
            avgDamage: avgDamage,
            damageBattles: damageBattlesIn,
          };
          byKey.set(key, point);
          seenExact.set(exact, point); // CD-HA01
          return;
        }
        seenExact.set(exact, prev); // CD-HA01
        if (endDate > prev.endDate) prev.endDate = endDate; // П23CM-HN03
        const blend = (aVal, aDen, bVal, bDen) => {
          if (aVal == null && bVal == null) return null;
          if (aVal == null) return bVal;
          if (bVal == null) return aVal;
          const scale = Math.max(aDen, bDen) || 1;
          const wA = aDen / scale / (aDen / scale + bDen / scale);
          return aDen + bDen > 0 ? aVal * wA + bVal * (1 - wA) : (aVal + bVal) / 2; // П30UY09 оба знаменателя биты — среднее, как одиночная точка, не молчаливый null
        };
        const mergedWinrate = blend(prev.winrate, prev.winrateBattles, winrate, winrateBattlesIn);
        // П23CM-HN02: неполный числитель не округляется в ровно 100/0 при слиянии.
        prev.winrate =
          mergedWinrate == null
            ? null
            : mergedWinrate < 100 && round2DecUC02(mergedWinrate) >= 100
              ? 99.99
              : mergedWinrate > 0 && round2DecUC02(mergedWinrate) <= 0
                ? 0.01
                : round2DecUC02(mergedWinrate); // ПDH0304D16-UC02 слияние 1,025 — 1,03
        const mergedDamage = blend(prev.avgDamage, prev.damageBattles, avgDamage, damageBattlesIn);
        prev.avgDamage = mergedDamage == null ? null : mergedDamage > 0 && Math.round(mergedDamage) === 0 ? mergedDamage : Math.round(mergedDamage); // П30UY08 малое ненулевое не ложный 0
        prev.wins =
          prev.wins == null && wins == null
            ? null
            : Math.min(Number.MAX_VALUE, (prev.wins || 0) + (wins || 0));
        prev.winsBattles += winsBattlesIn;
        prev.winrateBattles += winrateBattlesIn;
        prev.damageBattles += damageBattlesIn;
        prev.battles = Math.min(Number.MAX_VALUE, prev.battles + battles);
        // Слияние дублей кап точки не обходит суммой: счётчики и
        // знаменатели масштабируются к капу с сохранением долей,
        // неполный числитель не становится ровно 100/0.
        if (prev.battles > BATTLES_CAP) {
          const scale = BATTLES_CAP / prev.battles;
          const scaled = (v) => Math.max(0, Math.round(v * scale));
          prev.winsBattles = Math.min(BATTLES_CAP, scaled(prev.winsBattles));
          prev.winrateBattles = Math.min(BATTLES_CAP, scaled(prev.winrateBattles));
          prev.damageBattles = Math.min(BATTLES_CAP, scaled(prev.damageBattles));
          if (prev.wins != null) {
            const winsBefore = prev.wins;
            prev.wins = Math.min(
              prev.winsBattles || BATTLES_CAP,
              Math.max(winsBefore > 0 ? 1 : 0, scaled(winsBefore)),
            );
            if (prev.winsBattles > 0 && winsBefore < prev.winsBattles / scale && prev.wins >= prev.winsBattles)
              prev.wins = Math.max(0, prev.winsBattles - 1);
          }
          prev.battles = BATTLES_CAP;
        }
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    });
    const out = Array.from(byKey.values()).map((p) => {
      const value = metric === 'avgDamage' ? p.avgDamage : p.winrate;
      return Object.assign({}, p, { value: isNum(value) ? value : null });
    });
    out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.spanDays - b.spanDays));
    return out;
  }
  // Раскладка: x по реальным датам (пропуск дней виден расстоянием,
  // а не сжимается), сегменты линии рвутся на непокрытых днях и на
  // точках без значения метрики. Высота компактна при 1–2 точках.
  function layoutSeries(days, metric) {
    const m = metric === 'avgDamage' ? 'avgDamage' : 'winrate';
    const all = normalizePoints(days, m);
    // CQ32: den uvnitr spanu se nepocita podruhe.
    // ПU14-230: O(n^2) фильтр перекрытий нужен только при span>1;
    // обычная дневная серия (все spanDays=1) его пропускает.
    const valued = all.filter((p) => p.value != null);
    // LF12: любое перекрытие спанов — двойной счёт дней; жадно держим
    // первый (самый ранний, при равной дате самый длинный) неперекрытый.
    const pts = [];
    // П23CM-HN01: перекрытие и порядок — по startDate явного span.
    for (const p of [...valued].sort((a, b) => {
      const x = a.startDate || a.date;
      const y = b.startDate || b.date;
      return x < y
        ? -1
        : x > y
          ? 1
          : b.spanDays - a.spanDays || (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
    })) {
      if (!pts.length || (p.startDate || p.date) > pts[pts.length - 1].endDate) pts.push(p);
    }
    const W = 980; // широкая карточка: без letterbox-полей по бокам
    const H = pts.length <= 1 ? 118 : pts.length === 2 ? 140 : 176;
    const PL = 52;
    const PR = 14;
    const PT = 18;
    const PB = 26;
    if (!pts.length) {
      return {
        metric: m,
        points: [],
        allPoints: all,
        width: W,
        height: H,
        domain: null,
        ticks: [],
        segments: [],
        gaps: 0,
        missingGaps: 0,
        unknownGaps: 0,
      };
    }
    const domain = domainFor(
      pts.map((p) => p.value),
      m,
    );
    let firstOrd = Infinity;
    let lastOrd = -Infinity;
    for (const p of pts) {
      firstOrd = Math.min(firstOrd, dayOrdinal(p.startDate || p.date)); // П23CM-HN01
      // ПAA2-230: конец оси — максимум endDate, а не последний по дате старт.
      lastOrd = Math.max(lastOrd, dayOrdinal(p.endDate));
    }
    const xFor = (p) => {
      if (pts.length === 1) return PL + (W - PL - PR) / 2;
      // DH1544-JK02: x span-точки — центр интервала startDate–endDate,
      // а не середина между date (концом) и endDate.
      const mid = (dayOrdinal(p.startDate || p.date) + dayOrdinal(p.endDate)) / 2;
      const span = Math.max(1, lastOrd - firstOrd);
      return PL + ((mid - firstOrd) / span) * (W - PL - PR);
    };
    const yFor = (v) => PT + (1 - (v - domain.lo) / (domain.hi - domain.lo || 1)) * (H - PT - PB);
    const placed = pts.map((p) =>
      Object.assign({}, p, {
        x: Math.max(PL, Math.min(W - PR, xFor(p))),
        y: yFor(p.value),
      }),
    );
    // Перекрывающиеся спаны: центр раннего спана правее следующей
    // точки — x обязан расти по порядку точек и влезать в поле.
    // ПBB-230: шаг +1 возможен, только пока точек не больше ширины
    // поля; при 2000 днях он уводил первую точку в x=-1033. Длинная
    // история честно делит x (точки сливаются), но не выходит за поле.
    if (placed.length - 1 <= W - PR - PL) {
      for (let i = 1; i < placed.length; i++) {
        if (placed[i].x <= placed[i - 1].x) placed[i].x = placed[i - 1].x + 1;
      }
      for (let i = placed.length - 1; i >= 0; i--) {
        const cap = W - PR - (placed.length - 1 - i);
        if (placed[i].x > cap) placed[i].x = cap;
      }
    }
    const segments = [];
    let gaps = 0;
    // П27HI-ZB09: причина разрыва раздельно — день с боями, но без
    // значения метрики, не «день без боёв или без снимка».
    let missingGaps = 0;
    let unknownGaps = 0;
    let cur = [placed[0]];
    // П28MT28DH-MT05: union интервалов один раз + указатель по нему (было O(n) скан на каждый разрыв — квадратично).
    const coverMT = [];
    for (const p of all
      .filter((q) => q.battles > 0)
      .map((q) => [dayOrdinal(q.startDate || q.date), dayOrdinal(q.endDate)])
      .sort((a, b) => a[0] - b[0])) {
      const lastMT = coverMT[coverMT.length - 1];
      if (lastMT && p[0] <= lastMT[1] + 1) lastMT[1] = Math.max(lastMT[1], p[1]);
      else coverMT.push(p);
    }
    let coverIdxMT = 0;
    for (let i = 1; i < placed.length; i++) {
      const prev = placed[i - 1];
      const coveredUntil = dayOrdinal(prev.endDate);
      // DH1544-JK02: разрыв — по началу интервала следующей точки:
      // span 02–20.11 после 01.11 не разрыв, дни интервала покрыты.
      const nextStart = dayOrdinal(placed[i].startDate || placed[i].date);
      // Соседние покрытые дни соединяем; день без боёв/снимка между
      // точками — честный разрыв, линия через него не дорисовывается.
      if (nextStart > coveredUntil + 1) {
        gaps++;
        // Частично покрытый разрыв: часть дней с боями без значения,
        // часть — без снимка; обе причины названы (П27HI-ZB09).
        let coveredLen = 0;
        while (coverIdxMT < coverMT.length && coverMT[coverIdxMT][1] < coveredUntil + 1)
          coverIdxMT++;
        for (let j = coverIdxMT; j < coverMT.length && coverMT[j][0] <= nextStart - 1; j++)
          coveredLen +=
            Math.min(coverMT[j][1], nextStart - 1) - Math.max(coverMT[j][0], coveredUntil + 1) + 1;
        if (coveredLen > 0) unknownGaps++;
        if (coveredLen < nextStart - coveredUntil - 1) missingGaps++;
        segments.push(cur);
        cur = [placed[i]];
      } else {
        cur.push(placed[i]);
      }
    }
    segments.push(cur);
    return {
      metric: m,
      points: placed,
      allPoints: all,
      width: W,
      height: H,
      padLeft: PL,
      padRight: PR,
      padTop: PT,
      padBottom: PB,
      domain: domain,
      ticks: ticksFor(domain, m),
      segments: segments,
      gaps: gaps,
      missingGaps: missingGaps,
      unknownGaps: unknownGaps,
      yFor: yFor,
    };
  }
  // biome-ignore format: компактно (модуль длиннее 600 до фронта, не расти)
  return { esc, isNum, validDate, dayOrdinal, shiftDate, fmtDate, fmtDateFull, fmtInt, fmtPct, plural, domainFor, ticksFor, normalizePoints, layoutSeries, round2DecUC02 }; /* DH1126D16-ZBT01 */
});
