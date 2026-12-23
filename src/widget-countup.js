// widget-countup.js — вынесено из widget-layout.js (ratchet ≤600):
// пресеты раскладки (builder поверх defaultLayout/rowsWith) и CountUp/
// skeleton (зеркало в рендерере). API widget-layout не меняется:
// он реэкспортирует всё отсюда.

function buildPresets(defaultLayout, rowsWith) {
  // Пресеты — готовые раскладки одной кнопкой. Применяются сразу; ручные
  // настройки после пресета — обычные настройки, пресет ничего не держит
  // (активный пресет определяется точным совпадением, см. matchPreset).
  // «Стрим» НЕ скрывает виджет от захвата экрана — это отдельная галочка
  // в настройках, пресет её честно не трогает.
  return [
    {
      id: 'standard',
      label: 'Обычный набор',
      hint: 'Как при установке: бои, ср. урон, винрейт',
      layout: defaultLayout(),
    },
    {
      id: 'compact',
      label: 'Компактный набор',
      hint: 'Минимум места: винрейт и ср. урон, масштаб 90%',
      layout: Object.assign(defaultLayout(), {
        view: 'mini',
        widgetScale: 0.9, // BQ06: пол масштаба 90% — пресет обещает применённое
        widgetRows: rowsWith(['damage', 'winrate']),
        widgetShowSession: false,
        widgetGoalShow: false,
        widgetSparkline: false,
      }),
    },
    {
      id: 'session',
      label: 'Сессионный набор',
      hint: 'Текущая сессия: бои, урон, винрейт, серия, тренд и цель дня',
      layout: Object.assign(defaultLayout(), {
        view: 'session',
        widgetRows: rowsWith(['battles', 'damage', 'winrate', 'streak']),
      }),
    },
    {
      id: 'stream',
      label: 'Набор для стрима',
      hint: 'Крупно и читаемо на записи: масштаб 130%, непрозрачный фон',
      layout: Object.assign(defaultLayout(), {
        view: 'main',
        widgetScale: 1.3,
        widgetFontFamily: 'manrope',
        widgetOpacity: 1,
        widgetAccent: 'blue',
        widgetRows: rowsWith(['battles', 'damage', 'winrate', 'survival', 'accuracy', 'frags']),
      }),
    },
    {
      id: 'minimum',
      label: 'Минимальный набор',
      hint: 'Только винрейт и ср. урон иконками, масштаб 90%',
      layout: Object.assign(defaultLayout(), {
        view: 'mini',
        widgetScale: 0.9, // BQ06: пол масштаба 90%
        widgetIcons: true,
        widgetRows: rowsWith(['damage', 'winrate']),
        widgetShowSession: false,
        widgetGoalShow: false,
        widgetSparkline: false,
        // GO15-230: мёртвые widgetHoverDim* пресет не несёт (EH07);
        // ключи схемы раскладки живут только для совместимости store.
      }),
    },
  ];
}

// ---------- CountUp (зеркало в рендерере) ----------
// Анимируем только чисто числовые значения вида «61,95%», «1 841»,
// «1,23». Серия «В3», время «2:34», «—» не анимируются. Финальное
// значение — всегда точная исходная строка, промежуточные — только
// по пути от старого значения к новому, без выдуманных цифр за
// пределами отрезка.
function parseCountValue(text) {
  if (typeof text !== 'string') return null;
  // DF24: отрицательные значения (дельта вниз «-1,23%») тоже анимируются;
  // минус — ASCII или типографский U+2212.
  // GO18-230: дельта вверх «+1,23%» анимируется как и вниз.
  // JJ24: окружающие пробелы из синка/рендера не отменяют анимацию.
  // П26DJ-RY05: en-форматы — десятичная точка «61.95%» и группировка
  // запятой «1,841» (ровно 3 цифры в группе); ru-запятая «61,95» прежняя.
  const trimmedCount = text.trim();
  let enGrouped = trimmedCount.match(/^([-+\u2212])?(\d{1,3}(?:,\d{3})+)(?:\.(\d+))?(%)?$/);
  // П28MX28-MX02: одна запятая и 3 цифры при целой части 0 или % со значением >100 —
  // русская десятичная («+0,123%», «61,495%»), а не en-группировка тысяч.
  if (
    enGrouped &&
    !enGrouped[3] &&
    enGrouped[2].split(',').length === 2 &&
    (enGrouped[2].startsWith('0,') ||
      (enGrouped[4] === '%' && Number(enGrouped[2].replace(',', '')) > 100))
  )
    enGrouped = null;
  const enDecimal = !enGrouped && trimmedCount.match(/^([-+\u2212])?(\d+)\.(\d+)(%)?$/);
  const m = enGrouped
    ? [enGrouped[0], enGrouped[1], enGrouped[2].replace(/,/g, ''), enGrouped[3], enGrouped[4]]
    : enDecimal
      ? [enDecimal[0], enDecimal[1], enDecimal[2], enDecimal[3], enDecimal[4]]
      : trimmedCount.match(
          /^([-+\u2212])?(\d{1,3}(?:[ \u00a0\u202f\u2009]\d{3})+|\d+)(?:,(\d+))?(%)?$/,
        );
  if (!m) return null;
  const intPart = m[2].replace(/[ \u00a0\u202f\u2009]/g, '');
  const decimals = m[3] ? m[3].length : 0;
  // DF23: >100 десятичных знаков formatCountValue режет до 100 — кадр
  // скакал бы по формату; такое не анимируем.
  if (decimals > 100) return null;
  const value =
    (m[1] === '-' || m[1] === '\u2212' ? -1 : 1) * Number(intPart + (m[3] ? '.' + m[3] : ''));
  // DF22: >=1e21 formatCountValue отдаёт «—» — промежуточный кадр не
  // должен быть тире при разрешённой анимации.
  if (!Number.isFinite(value) || Math.abs(value) >= 1e21) return null;
  return {
    value: value,
    decimals: decimals,
    suffix: m[4] || '',
    plus: m[1] === '+',
    en: !!(enGrouped || enDecimal),
  }; // П27HJ-ZC02 формат кадра следует финалу
}
// П28MX28-MX07: half-up по десятичной записи (как roundHalfUp), не float toFixed:
// 2,675 → «2,68», а не «2,67». Вне безопасной зоны — прежний toFixed.
function halfUpFixed(v, dec) {
  const str = String(Math.abs(v));
  if (dec > 15 || Math.abs(v) >= 1e15 || /[eE]/.test(str)) return v.toFixed(dec);
  const parts = str.split('.');
  const frac = parts[1] || '';
  const keep = frac.slice(0, dec).padEnd(dec, '0');
  let scaled = BigInt(parts[0]) * 10n ** BigInt(dec) + BigInt(keep || '0');
  if (frac.length > dec && frac[dec] >= '5') scaled += 1n;
  const s = String(scaled).padStart(dec + 1, '0');
  const body = dec ? s.slice(0, -dec) + '.' + s.slice(-dec) : s;
  return (v < 0 ? '-' : '') + body;
}
function formatCountValue(value, decimals, suffix, en) {
  // П27HJ-ZC02 en: группировка запятой, точка
  // ПВИД2-229: невозможное — «—», а не «NaN,undefined%»; decimals вне
  // 0..100 не бросает RangeError из toFixed.
  // ПФАЗ230: |value| >= 1e21 toFixed отдаёт экспоненту без точки —
  // выходило «1e+308,undefined»; такое значение счётчиком не является.
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) >= 1e21) return '—';
  const v = value;
  // JJ23: decimals строкой из синка ('2') — те же 2 знака, не 0.
  // JT-230: '+2'/'2.0'/2n — та же двойка, не 0 знаков.
  const decRaw =
    typeof decimals === 'bigint'
      ? decimals >= 0n && decimals <= 100n
        ? Number(decimals)
        : null
      : typeof decimals === 'string' && /^\+?\d+(?:\.(?:0|00|0{4,}))?$/.test(decimals.trim())
        ? Number(decimals.trim()) // IK11-230: '2e1' — не счётчик знаков (20 знаков давали float-хвост), канон как web
        : decimals;
  let dec = typeof decRaw === 'number' && Number.isSafeInteger(decRaw) && decRaw >= 0 ? decRaw : 0;
  dec = Math.min(100, dec);
  // ПBQ4-230: -0,001 округляется в «-0,00» — минус у нуля не печатаем.
  const rawFixed = halfUpFixed(v, dec); // П28MX28-MX07
  const fixed = Number(rawFixed) === 0 ? rawFixed.replace('-', '') : rawFixed;
  const parts = fixed.split('.');
  const grouped = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, en ? ',' : ' ');
  // Суффикс счётчика — только '%' (parseCountValue другого не даёт);
  // мусорный суффикс не эхоится в UI.
  return grouped + (dec ? (en ? '.' : ',') + (parts[1] || '') : '') + (suffix === '%' ? '%' : '');
}
// t: 0..1. При t>=1 возвращает ТОЧНУЮ финальную строку finalText.
function countUpText(fromText, toText, t) {
  const from = parseCountValue(fromText);
  const to = parseCountValue(toText);
  if (!from || !to || from.suffix !== to.suffix || from.decimals !== to.decimals) return toText;
  // ПBQ-230 (CU-P1): t=NaN/не-число — точный финал, а не вечно
  // застрявшее старое значение (DF25 отменён: stale хуже финала).
  const tNum =
    typeof t === 'number'
      ? t
      : typeof t === 'bigint'
        ? t >= -9007199254740991n && t <= 9007199254740991n
          ? Number(t)
          : NaN
        : typeof t === 'string' && /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(t.trim())
          ? Number(t.trim().replace(',', '.'))
          : NaN; /* DH2146D16-ZJE03 фаза строкой/запятой/bigint — тот же кадр */
  if (Number.isNaN(tNum)) return toText;
  t = tNum;
  if (!(t < 1)) return toText;
  if (t <= 0) return fromText;
  const eased = 1 - (1 - t) ** 3;
  const value = from.value + (to.value - from.value) * eased;
  let text = formatCountValue(value, to.decimals, to.suffix, to.en); // П27HJ-ZC02
  // IS27-230: кадр сохраняет группировку (NBSP) и минус U+2212 финала.
  // JT-230: ведущий пробел — не разделитель групп: NBSP финала главнее.
  const sepMatch =
    toText.match(/[\u00a0\u202f\u2009]/) ||
    fromText.match(/[\u00a0\u202f\u2009]/) ||
    toText.trim().match(/ /) ||
    fromText.trim().match(/ /);
  if (sepMatch && sepMatch[0] !== ' ') text = text.replace(/ /g, sepMatch[0]);
  // JQ08-230: ведущий пробел (JJ24) не отменяет типографский минус.
  if (
    (toText.trimStart().startsWith('\u2212') || fromText.trimStart().startsWith('\u2212')) &&
    text.startsWith('-')
  )
    text = '\u2212' + text.slice(1);
  // GO18-230: промежуточный кадр дельты вверх сохраняет «+».
  return to.plus && value > 0 && /[1-9]/.test(text) ? '+' + text : text; // П28OO28DH-OO04 округлившийся ноль без «+»
}
function shouldCountUp(opts) {
  // GO16-230: бросающий getter опций — анимации нет, не throw.
  try {
    return shouldCountUpInner(opts);
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return false;
  }
}
function shouldCountUpInner(opts) {
  // JT-230: снимок опций одним чтением — меняющийся getter enabled
  // не включает анимацию вторым значением.
  const src = opts || {};
  const o = {
    enabled: src.enabled,
    reducedMotion: src.reducedMotion,
    settingsPreview: src.settingsPreview,
    fromText: src.fromText,
    toText: src.toText,
  };
  // CT26-230: строка 'false' из синка отключает анимацию.
  // EH06-230: присутствующий мусор ([]/{}/'maybe') тоже выключает (fail-closed);
  // нет поля = включено по умолчанию, включают только true/1/'true'-формы.
  // KS12-230: enabled:null — отсутствие флага, как reducedMotion:null;
  // KS07-230: 1n — включено.
  if (
    o.enabled !== undefined &&
    o.enabled !== null &&
    o.enabled !== true &&
    o.enabled !== 1 &&
    o.enabled !== 1n &&
    !(
      typeof o.enabled === 'string' &&
      ['true', '1', 'yes', 'y', 'on', 'enabled', 'да', 'вкл', 'включено'].includes(
        o.enabled.trim().toLowerCase(),
      ) // ПDH1746D15-NR01
    )
  )
    return false;
  // FJ24-230: флаги из синка строками: 'false' — выключено; мусор
  // присутствующий — fail-closed (анимации нет), как enabled.
  const flagOn = (v) => {
    if (v === undefined || v === null || v === false || v === 0 || v === 0n) return false; // ПDH1746D15-NR01
    if (
      typeof v === 'string' &&
      ['false', '0', 'no', 'n', 'off', '', 'disabled', 'нет', 'не', 'выкл', 'выключено'].includes(
        v.trim().toLowerCase(),
      )
    )
      return false;
    return true;
  };
  if (flagOn(o.reducedMotion)) return false;
  if (flagOn(o.settingsPreview)) return false;
  if (!o.fromText || o.fromText === o.toText) return false;
  const from = parseCountValue(o.fromText);
  const to = parseCountValue(o.toText);
  // IS28-230: численно равные (-0,00 -> 0,00) не анимируем.
  return (
    !!from &&
    !!to &&
    from.value !== to.value &&
    from.suffix === to.suffix &&
    from.decimals === to.decimals
  );
}

// Skeleton — только честная загрузка: аккаунт выбран, карьеры ещё нет,
// идёт запрос (или ещё не было ни успешных данных, ни ошибки). Пустая
// сессия «Ожидание боёв...» skeleton-ом НЕ заменяется: там данные уже
// есть, боёв просто не было.
function shouldShowSkeleton(opts) {
  // GO16-230: бросающий getter опций — skeleton нет, не throw.
  try {
    return shouldShowSkeletonInner(opts);
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return false;
  }
}
function shouldShowSkeletonInner(opts) {
  // DH0206D17-ZLX05: снимок опций одним чтением, как shouldCountUpInner:
  // flip-геттер hasError не показывает skeleton поверх ошибки.
  const src = opts || {};
  const o = {
    hasAccount: src.hasAccount,
    hasCareer: src.hasCareer,
    hasGoodData: src.hasGoodData,
    loading: src.loading,
    hasError: src.hasError,
  };
  // DG07-230: флаги из синка строками: 'false' — выключено, а не
  // truthy. Включено — только true/1/'true'/'1'/'yes'/'on'.
  const on = (v) =>
    v === true ||
    v === 1 ||
    v === 1n ||
    (typeof v === 'string' &&
      ['true', '1', 'yes', 'y', 'on', 'enabled', 'да', 'вкл', 'включено'].includes(
        v.trim().toLowerCase(),
      )); // ПDH1746D15-NR01
  const off = (v) =>
    v === undefined ||
    v === null ||
    v === false ||
    v === 0 ||
    v === 0n ||
    (typeof v === 'string' &&
      ['false', '0', 'no', 'n', 'off', '', 'disabled', 'нет', 'не', 'выкл', 'выключено'].includes(
        v.trim().toLowerCase(),
      ));
  // GO17-230: присутствующий мусорный флаг ('maybe') — не «отсутствует»:
  // состояние неизвестно, skeleton fail-closed не показываем.
  for (const k of ['hasAccount', 'hasCareer', 'hasGoodData', 'loading', 'hasError']) {
    if (!on(o[k]) && !off(o[k])) return false;
  }
  if (!on(o.hasAccount) || on(o.hasCareer)) return false;
  // ПBQ4-230: хорошие данные уже на экране — skeleton при перезагрузке
  // их не заменяет (мигание на каждом цикле обновления).
  if (on(o.hasGoodData)) return false;
  if (on(o.loading)) return true;
  return !on(o.hasError);
}

module.exports = {
  buildPresets,
  parseCountValue,
  formatCountValue,
  countUpText,
  shouldCountUp,
  shouldShowSkeleton,
};
