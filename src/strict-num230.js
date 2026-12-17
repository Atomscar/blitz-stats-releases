// Blitz Stats 2.3.0 (ПЧИС230): единый корень строгих чисел и строгих
// значений боя (дата/исход/win, ПKPR3-1-остаток: дословно из obs-card.js
// ради ratchet ≤600, obs-card реэкспортирует прежним API).
// null/''/true/'5'/NaN цифрой НЕ являются: неизвестное — честный null
// («—» в UI), а не факт 0/1/5. Счётчики — целые >= 0, проценты 0–100.
// Невозможное не clamp'ится и не округляется до правдоподобного.

function strictNum(v) {
  return typeof v === 'number' && Number.isFinite(v) ? (v === 0 ? 0 : v) : null; // -0 -> 0
}
function strictInt(v) {
  const n = strictNum(v);
  return n != null && Number.isSafeInteger(n) ? n : null; // ПЧИС2-230: 1e308/2^53 не счётчик
}
// Счётчик (бои/победы/урон/фраги...): целое >= 0.
function strictCount(v) {
  const n = strictInt(v);
  return n != null && n >= 0 ? n : null;
}
function strictPos(v) {
  const n = strictNum(v);
  return n != null && n > 0 ? n : null;
}
function strictPct(v) {
  const n = strictNum(v);
  return n != null && n >= 0 && n <= 100 ? n : null;
}
// Положительный целочисленный ID (аккаунт/танк).
function strictId(v) {
  const n = strictInt(v);
  return n != null && n > 0 ? n : null;
}
// ID из хранилища мог сохраниться строкой цифр: нормализуем только
// каноническую запись, мусор ('12x', ' 12 ', 1.5, true) — null.
function normalizeId(v) {
  const n = strictId(v);
  if (n != null) return n;
  if (typeof v === 'string' && /^[1-9]\d{0,15}$/.test(v)) {
    const parsed = Number(v);
    // ПЧИС2-230: 16-значный ID выше MAX_SAFE_INTEGER округлялся в чужой.
    return Number.isSafeInteger(parsed) && String(parsed) === v ? parsed : null;
  }
  return null;
}
// Канон владельца TL06: +123, 00123, 123.0, 0x7b — один ID; мусор и
// ID выше безопасного целого — null (fail-closed), normalizeId строже.
function canonIdValue(v) {
  const n = strictId(v);
  if (n != null) return n;
  if (typeof v === 'bigint')
    return v > 0n && v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : null;
  if (typeof v !== 'string') return null;
  const t = v.trim();
  let parsed = null;
  if (/^[+]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t))
    parsed = BigInt(t.replace(/^[+]/, ''));
  else if (/^[+]?\d+$/.test(t)) parsed = BigInt(t.replace(/^[+]/, ''));
  else if (
    /^[+]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(t) &&
    t.replace(/\D/g, '').length <= 15
  ) {
    const num = Number(t);
    return Number.isSafeInteger(num) && num > 0 ? num : null;
  } else return null;
  return parsed > 0n && parsed <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(parsed) : null;
}
// Реальная календарная дата YYYY-MM-DD (2026-02-31 — не дата).
function validDateStr(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const p = s.split('-');
  const d = new Date(Date.UTC(2000, +p[1] - 1, +p[2]));
  d.setUTCFullYear(+p[0]); // год <100: Date.UTC(99,...) дал бы 1999
  return d.getUTCFullYear() === +p[0] && d.getUTCMonth() === +p[1] - 1 && d.getUTCDate() === +p[2];
}

// Строгая ISO-дата/время с реальным календарём (GR01/GQ03-230):
// Date.parse перекатывает 2026-02-31 и принимает «Feb 31 2026».
function strictIsoMs(v) {
  if (typeof v !== 'string') return null;
  const m =
    /^(\d{4})-(\d{2})-(\d{2})(?:[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?([Zz]|[+-]\d{2}:?\d{2})?)?$/ /* DH0146D17-ZLU09 нижний регистр t/z — легальная ISO */
      .exec(v.trim());
  if (!m || !validDateStr(v.trim().slice(0, 10))) return null;
  if (m[4] !== undefined && (+m[4] > 23 || +m[5] > 59 || (m[6] !== undefined && +m[6] > 59)))
    return null;
  // HY16/17: время без зоны — не локальное «как-нибудь»; offset вне
  // реальных зон (+14:00..-12:00) — не момент времени.
  if (m[4] !== undefined && m[7] === undefined) return null;
  if (m[7] && m[7] !== 'Z' && m[7] !== 'z') {
    const off = /^[+-](\d{2}):?(\d{2})$/.exec(m[7]);
    const mins = +off[1] * 60 + +off[2];
    if (+off[2] > 59 || mins > (m[7][0] === '+' ? 840 : 720)) return null;
  }
  const t = Date.parse(
    v
      .trim()
      .replace(/[Tt ](?=\d{2}:)/, 'T')
      .replace(/z$/, 'Z'),
  );
  return Number.isFinite(t) ? t : null;
}

function isoOrNull(v) {
  // П29QS29: один строгий разбор с strictIsoMs (пробел-разделитель и
  // окружающие пробелы согласованы), не второй расходящийся regex.
  const ms = strictIsoMs(v);
  if (ms == null) return null;
  // DH2226D16-ZJS02: дата-день без времени — не полночь UTC: день
  // сохраняется как есть, иначе подпись западнее UTC уезжает назад.
  const s = v.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : new Date(ms).toISOString();
}
// DG24-230: result из импорта/синка в любом регистре ('WIN') — тот же исход, а не неизвестный бой.
function normalizeResult(v) {
  if (typeof v !== 'string') return null;
  const r = v.trim().toLowerCase();
  // EH21-230: victory/defeat z importu to ten sam wynik co win/loss.
  if (
    [
      'win',
      'wins',
      'won',
      'victory',
      'победа',
      'победы',
      'побед',
      'победил',
      'выиграл',
      'перемога',
      'перемоги',
      'перемог',
      'виграв',
    ].includes(r)
  )
    return 'win'; /* DH0026D17-ZKY02 словарь исхода ядра */
  if (
    [
      'loss',
      'losses',
      'defeat',
      'lost',
      'lose',
      'поражение',
      'поражения',
      'поражений',
      'проиграл',
      'поразка',
      'поразки',
      'поразок',
      'програв',
    ].includes(r)
  )
    return 'loss'; /* DH0026D17-ZKY02 */
  if (['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'].includes(r))
    return 'draw'; /* DH0026D17-ZKY02 */
  return r === 'win' || r === 'loss' || r === 'draw' ? r : null;
}
// IJ02-230: win из синка строкой ('false'/'да') — тот же исход, что boolean; мусор — null (неизвестен), не победа по truthiness.
function parseWinBool(v) {
  if (typeof v === 'boolean') return v;
  if (v === 1) return true;
  if (v === 0) return false;
  if (typeof v === 'string') {
    const t = v.trim().toLowerCase();
    if (['true', '1', 'yes', 'on', 'да', 'вкл'].includes(t)) return true;
    if (['false', '0', 'no', 'off', 'нет', 'выкл'].includes(t)) return false;
  }
  return null;
}

// П28OH28: русская форма слова по числу (1 проверка / 2 проверки / 5 проверок);
// дробное — few, мусор — many, как plural() рендерера.
function pluralRu(n, one, few, many) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return many;
  if (!Number.isInteger(n)) return few;
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}

// Ф38-A дедуп: единый словарь loose-bool продукта (KP08) дословно из
// pm228-core.js impBool: мусор — null, не истина по truthiness.
function looseBool(v) {
  if (v === true || v === 1 || v === 1n) return true;
  if (v === false || v === 0 || v === 0n) return false;
  if (typeof v === 'string') {
    const t = v.trim().toLowerCase();
    if (['true', '1', 'yes', 'y', 'on', 'enabled', 'да', 'вкл', 'включено'].includes(t))
      return true;
    if (['false', '0', 'no', 'n', 'off', 'disabled', 'нет', 'не', 'выкл', 'выключено'].includes(t))
      return false;
  }
  return null;
}
// Ф38-A дедуп: транслит-карта названия танка (ИС-7 == IS-7), дословно
// из section-a13-wn8-core230.js; потребители держат свои replace-правила.
// biome-ignore format: компактная таблица
const TANK_TRANSLIT = Object.freeze({
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh',
  щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  і: 'i', ї: 'yi', є: 'ye', ґ: 'g',
});
// Ф38-A дедуп: числовая форма синка/импорта дословно из
// pm228-session230.js canonNumZLX ('+10', '10.0', '61,5', экспонента;
// тысячная точка '10.000' неоднозначна — не число).
function canonNumZLX(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'bigint')
    return v <= 9007199254740991n && v >= -9007199254740991n ? Number(v) : null;
  if (
    typeof v !== 'string' ||
    !/^[+-]?(\d+([.,]\d*)?|[.,]\d+)([eE][+-]?\d+)?$/.test(v.trim()) ||
    /^[+-]?0*[1-9]\d*\.000$/.test(v.trim())
  )
    return null;
  const n = Number(v.trim().replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
// Ф38-A дедуп: id числом, огромный — точной строкой (period-tanks230).
function tankIdValue(v) {
  const t =
    typeof v === 'bigint'
      ? v.toString()
      : typeof v === 'number' && Number.isInteger(v)
        ? BigInt(v).toString()
        : typeof v === 'string'
          ? v.trim()
          : String(v);
  const c = /^\+?\d+$/.test(t) ? t.replace(/^\+/, '').replace(/^0+(?=\d)/, '') : t;
  const n = Number(c);
  return Number.isSafeInteger(n) && String(n) === c ? n : c;
}
// Ф38-A дедуп: safeGet дословно из obs-card.js (канон бросающего
// getter'а: отсутствующее значение, не throw; хук диагностики тот же).
function safeGet(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    return undefined;
  }
}
// Ф38-A дедуп: финальный тай-брейк сортировки по tankId дословно из
// farm.js/period-tanks230.js (огромный id точной строкой, мусор — в конец).
function compareTankId(x, y) {
  const s = (v) => {
    const t =
      typeof v === 'bigint'
        ? v.toString()
        : typeof v === 'number' && Number.isInteger(v)
          ? BigInt(v).toString()
          : typeof v === 'string'
            ? v.trim()
            : '';
    return /^\+?\d+$/.test(t) ? t.replace(/^\+/, '').replace(/^0+(?=\d)/, '') : '';
  };
  const sx = s(x),
    sy = s(y);
  return sx === sy
    ? 0
    : !sx
      ? 1
      : !sy
        ? -1
        : sx.length !== sy.length
          ? sx.length - sy.length
          : sx < sy
            ? -1
            : 1;
}

// JZ13-230: exports заморожен, как у ipc-* модулей.
module.exports = Object.freeze({
  strictNum,
  strictInt,
  strictCount,
  strictPos,
  strictPct,
  strictId,
  normalizeId,
  canonIdValue,
  validDateStr,
  strictIsoMs,
  isoOrNull,
  normalizeResult,
  parseWinBool,
  pluralRu,
  safeGet,
  compareTankId,
  TANK_TRANSLIT,
  looseBool,
  canonNumZLX,
  tankIdValue,
});
