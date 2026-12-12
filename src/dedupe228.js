// Blitz Stats 2.2.8, пакет ПЧ: полная чистка дублей.
// Чистый модуль миграции: значения удалённых дублей сворачиваются в
// оставшееся управление, настройки пользователя не сбрасываются.
// Миграция одноразовая (guard-флаг dedupeMigrated228): повторные
// вызовы ничего не меняют и не мешают осознанным выборам после неё.

const GUARD = 'dedupeMigrated228';

// Сворачивание дублей в настройках (существующий профиль):
// 1) Приглушение плашки и ползунок яркости убраны (приказ 12 Dec
//    08:44): widgetHoverDim=false, сохранённый уровень игнорируется —
//    плашка выглядит как при выключенном приглушении (полная яркость).
// 2) Фон плашки «Прозрачный» дублировал непрозрачность фона 0%:
//    режим становится «Тёмный», а непрозрачность — 0%, вид не меняется
//    (фона нет, только цифры; вернуть фон — тем же ползунком).
// 3) Пресет попапа дублировал «Когда показывать» + «Время показа»:
//    шаблон и длительность уже применены при выборе пресета, поэтому
//    здесь ничего не пересчитываем — оставшиеся два управления и есть
//    правда, значение пресета просто перестаёт показываться.
// Свежий store: дефолты и так без дублей, миграция только ставит guard.
// Мёртвые ключи дублей: удаляются, иначе воскресают через импорт.
const DEAD_KEYS = ['widgetHoverDimLevel', 'popupPreset'];

function migrateDedupe(settings) {
  const s = settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {};
  // ПДЕДУП230: guard мог приехать строкой 'true'/1 из импорта/синка —
  // это выполненная миграция, а не повод повторить её и сбросить
  // widgetOpacity 0.8 -> 0 (урок 2.2.6: миграции только одноразовые).
  const guardDone = s[GUARD] === true || s[GUARD] === 'true' || s[GUARD] === 1;
  if (guardDone) {
    // Настройки не трогаем; чистим только мёртвые ключи, если импорт
    // их вернул уже после миграции.
    if (!DEAD_KEYS.some((k) => k in s)) return { migrated: false, settings: s };
    const cleaned = { ...s };
    for (const k of DEAD_KEYS) delete cleaned[k];
    cleaned[GUARD] = true;
    return { migrated: true, settings: cleaned };
  }
  const out = { ...s };
  for (const k of DEAD_KEYS) delete out[k];
  out.widgetHoverDim = false;
  if (typeof out.widgetBg === 'string' && out.widgetBg.trim().toLowerCase() === 'transparent') {
    out.widgetBg = 'dark';
    out.widgetOpacity = 0;
  }
  out[GUARD] = true;
  return { migrated: true, settings: out };
}

// Яркость плашки после ПЧ: приглушения нет, всегда полная — даже если
// в старом профиле/импорте лежит widgetHoverDim=true с уровнем.
function plateOpacity() {
  return 1;
}

module.exports = { GUARD, migrateDedupe, plateOpacity };
