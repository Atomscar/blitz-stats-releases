// П23RV234 (QC 04:04 CET 24 Dec 2026): форма списка отозванных
// ключей. Запись с пробелами по краям (копипаста в revoked.json —
// штатный путь публикации) молча не отзывала ключ: клиент приводил
// записи только к нижнему регистру. Теперь записи обрезаются,
// записи не той формы отбрасываются поименно, а инструмент проверки
// канала валидирует форму файла целиком, включая дубль поля.
'use strict';

// Допустимая запись после обрезки: keyId (16 hex), полный SHA-256
// (64 hex) или legacy сырой ключ (буквы/цифры/дефисы).
const REVOKED_ENTRY_RE = /^[A-Za-z0-9][A-Za-z0-9-]{7,127}$/;

function normalizeRevokedList(list) {
  const listed = new Set();
  const dropped = [];
  if (!Array.isArray(list)) return { listed, dropped, valid: false };
  for (const value of list) {
    if (typeof value !== 'string') {
      dropped.push(String(value));
      continue;
    }
    const entry = value.trim().toLowerCase();
    if (!REVOKED_ENTRY_RE.test(entry)) {
      dropped.push(value);
      continue;
    }
    listed.add(entry);
  }
  return { listed, dropped, valid: true };
}

// Валидация текста revoked.json для инструмента проверки канала:
// дубль поля revokedKeys, не-массив, нестроковые и кривые записи и
// записи с пробелами по краям краснеют поименно.
function validateRevokedText(text) {
  const problems = [];
  const fieldCount = (String(text).match(/"revokedKeys"\s*:/g) || []).length;
  if (fieldCount === 0) problems.push('revoked.json: поля revokedKeys нет');
  if (fieldCount > 1)
    problems.push('revoked.json: поле revokedKeys продублировано ' + fieldCount + ' раза');
  let data = null;
  try {
    data = JSON.parse(text);
  } catch (e) {
    problems.push('revoked.json не читается: ' + e.message);
    return problems;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    problems.push('revoked.json: верхний уровень не объект');
    return problems;
  }
  if (!Array.isArray(data.revokedKeys)) {
    problems.push('revoked.json: revokedKeys не массив');
    return problems;
  }
  data.revokedKeys.forEach((value, index) => {
    if (typeof value !== 'string') {
      problems.push('revoked.json: запись #' + index + ' не строка');
      return;
    }
    if (value !== value.trim())
      problems.push('revoked.json: запись #' + index + ' с пробелами по краям');
    if (!REVOKED_ENTRY_RE.test(value.trim()))
      problems.push('revoked.json: запись #' + index + ' не той формы (keyId, SHA-256 или ключ)');
  });
  return problems;
}

module.exports = { normalizeRevokedList, validateRevokedText, REVOKED_ENTRY_RE };
