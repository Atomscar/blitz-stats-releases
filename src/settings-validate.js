// settings-validate.js — валидация текстовых настроек из save-settings
// (2.2.7, пакет 6б, находка 03:26). Раньше nickname/region принимались
// как любой truthy тип/значение: мусор переживал перезапуск в store и
// уезжал в UI/экспорт, хотя остальные ~60 полей валидировались строго.
// Чистый модуль без Electron, тестируется в обычном node
// (tools/settings-validate.test.cjs). Правило общее: валидное значение
// возвращается нормализованным, мусор — null (вызывающий честно
// игнорирует и сохраняет прежнее значение, а не режет молча).

const REGIONS = ['eu', 'na', 'asia'];
const NICKNAME_MAX = 64;

// Никнейм игрока: строка, без управляющих символов, разумной длины.
// Charset не ограничиваем: валидные ники Wargaming не ломаем, а поиск
// по части ника из UI тоже проходит. Пустая строка — null (прежнее
// поведение save-settings: пустой ник не затирал сохранённый).
function validateNickname(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > NICKNAME_MAX) return null;
  // Управляющие символы (включая \n/\t внутри) — мусор, не ник.
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return null;
  }
  return trimmed;
}

// Регион: только eu/na/asia (apiHost/wotApiHost знают ровно эти три).
// Регистр и пробелы нормализуем — валидные значения из UI не ломаются.
function validateRegion(value) {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  return REGIONS.includes(normalized) ? normalized : null;
}

// Короткие текстовые настройки (aiModel, widgetDisplay): строка с
// лимитом длины; сверх лимита — обрезка, а не отказ (это не
// идентификатор аккаунта, молчаливая обрезка безопасна). Не строка —
// null, вызывающий сохраняет прежнее значение.
function validateShortText(value, maxLength) {
  if (typeof value !== 'string') return null;
  const max = Number.isInteger(maxLength) && maxLength > 0 ? maxLength : 128;
  return value.trim().slice(0, max);
}

module.exports = {
  REGIONS,
  NICKNAME_MAX,
  validateNickname,
  validateRegion,
  validateShortText,
};
