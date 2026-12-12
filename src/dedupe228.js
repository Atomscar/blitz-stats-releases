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

// ПAZ230 (AZ17): единый migrationDone — guard мог приехать из
// импорта/синка как true/1/'true'/'TRUE'/'1' (регистр/пробелы не
// важны); всё это выполненная миграция, а не повод повторить её и
// сбросить widgetOpacity 0.8 -> 0 (урок 2.2.6: только одноразовые).
function migrationDone(v) {
  if (v === true || v === 1) return true;
  return typeof v === 'string' && ['true', '1'].includes(v.trim().toLowerCase());
}
const hasOwn = (o, k) => Object.hasOwn(o, k);
function foldDuplicates(out) {
  for (const k of DEAD_KEYS) delete out[k];
  out.widgetHoverDim = false;
  if (typeof out.widgetBg === 'string' && out.widgetBg.trim().toLowerCase() === 'transparent') {
    out.widgetBg = 'dark';
    out.widgetOpacity = 0;
  }
  out[GUARD] = true;
  return out;
}

function migrateDedupe(settings) {
  const s = settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {};
  if (migrationDone(s[GUARD])) {
    // ПAZ230 (AZ18/AZ19): импорт после миграции мог воскресить дубли
    // (мёртвые ключи и/или widgetHoverDim) — сворачиваем их так же, как
    // миграция, включая transparent -> dark+0. Но только собственные
    // ключи: унаследованные из прототипа — не миграция (AZ19), а
    // transparent сам по себе при выполненном guard — осознанный выбор
    // непрозрачности, его не сбрасываем (защита AZP4/AZ17).
    const resurrected =
      DEAD_KEYS.some((k) => hasOwn(s, k)) ||
      (hasOwn(s, 'widgetHoverDim') && s.widgetHoverDim !== false);
    if (!resurrected) return { migrated: false, settings: s };
    return { migrated: true, settings: foldDuplicates({ ...s }) };
  }
  return { migrated: true, settings: foldDuplicates({ ...s }) };
}

// Яркость плашки после ПЧ: приглушения нет, всегда полная — даже если
// в старом профиле/импорте лежит widgetHoverDim=true с уровнем.
function plateOpacity() {
  return 1;
}

module.exports = { GUARD, migrateDedupe, plateOpacity };
