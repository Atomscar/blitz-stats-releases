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

// ПСЕС230: невидимые/подделывающие отображение символы — управляющие,
// bidi-override/isolate (U+202A–202E, U+2066–206F, U+061C), zero-width
// и format (U+200B–200F, U+2060–2064, U+FEFF, U+00AD, U+180E). Ник с
// U+202E визуально подделывается; в коротком тексте \n/\r инжектят
// строки в логи/конфиги. Такой ввод — мусор (null), прежнее значение
// вызывающий сохраняет.
function hasForbiddenChar(text) {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (
      code < 0x20 ||
      (code >= 0x7f && code <= 0x9f) ||
      code === 0x00ad ||
      code === 0x061c ||
      code === 0x180e ||
      (code >= 0x200b && code <= 0x200f) ||
      code === 0x2028 ||
      code === 0x2029 ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2060 && code <= 0x2064) ||
      (code >= 0x2066 && code <= 0x206f) ||
      code === 0xfeff
    ) {
      return true;
    }
    // Непарный суррогат — битая строка, не текст.
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

// Никнейм игрока: строка, без управляющих символов, разумной длины.
// Charset не ограничиваем: валидные ники Wargaming не ломаем, а поиск
// по части ника из UI тоже проходит. Пустая строка — null (прежнее
// поведение save-settings: пустой ник не затирал сохранённый).
function validateNickname(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  // ПАQ230: длина в символах (кодовых точках), не в UTF-16 единицах.
  if (!trimmed || [...trimmed].length > NICKNAME_MAX) return null;
  if (hasForbiddenChar(trimmed)) return null;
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
// идентификатор аккаунта, молчаливая обрезка безопасна). Не строка,
// пустая/пробельная и не влезающая в лимит целиком первым символом —
// null (ПАQ230): вызывающий сохраняет прежнее значение, а не затирает
// его пустотой.
function validateShortText(value, maxLength) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || hasForbiddenChar(trimmed)) return null;
  // ПАQ230: дробный лимит честно округляется вниз, не сбрасывается в 128.
  const max =
    typeof maxLength === 'number' && Number.isFinite(maxLength) && maxLength > 0
      ? Math.floor(maxLength)
      : 128;
  if (max < 1) return null;
  let out = trimmed.slice(0, max);
  // ПСЕС230: обрезка не режет суррогатную пару пополам.
  const last = out.charCodeAt(out.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) out = out.slice(0, -1);
  return out === '' ? null : out;
}

module.exports = {
  REGIONS,
  NICKNAME_MAX,
  validateNickname,
  validateRegion,
  validateShortText,
};
