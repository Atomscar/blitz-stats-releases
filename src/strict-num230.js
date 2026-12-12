// Blitz Stats 2.3.0 (ПЧИС230): единый корень строгих чисел.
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
// Реальная календарная дата YYYY-MM-DD (2026-02-31 — не дата).
function validDateStr(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const p = s.split('-');
  const d = new Date(Date.UTC(2000, +p[1] - 1, +p[2]));
  d.setUTCFullYear(+p[0]); // год <100: Date.UTC(99,...) дал бы 1999
  return d.getUTCFullYear() === +p[0] && d.getUTCMonth() === +p[1] - 1 && d.getUTCDate() === +p[2];
}

module.exports = {
  strictNum,
  strictInt,
  strictCount,
  strictPos,
  strictPct,
  strictId,
  normalizeId,
  validDateStr,
};
