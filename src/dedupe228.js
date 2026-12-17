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
  if (typeof v === 'string' && ['true', '1', 'yes', 'on', 'y'].includes(v.trim().toLowerCase()))
    return true;
  // ПDJ4-230: неизвестный guard (2/будущая версия) — миграция уже
  // была; повтор не сбрасывает widgetOpacity. Явный false/0 — нет.
  if (v == null || v === false || v === 0 || v === 0n) return false; // П28NT28-NT01
  // GW21-230: 'нет'/'выкл' — явное «миграция не выполнена», не будущая версия.
  if (
    typeof v === 'string' &&
    ['', 'false', '0', 'no', 'n', 'off', 'нет', 'не', 'выкл', 'выключено', 'disabled'].includes(
      v.trim().toLowerCase(),
    )
  )
    return false;
  return true;
}
const hasOwn = (o, k) => Object.hasOwn(o, k);
// GW22-230: бросающий геттер настроек — отсутствующий ключ; копия
// собирается безопасно, spread по геттеру не бросает.
function safeProp(o, k) {
  try {
    return o[k];
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return undefined;
  }
}
// JU18/JU19-230: глубокая копия без алиасов и без подмены прототипа:
// собственный __proto__ остаётся ключом (defineProperty, не присваивание),
// вложенный объект результата не делит память с входом. Циклы и
// глубина не роняют миграцию (явный стек + seen), бросающие getter'ы —
// undefined при сохранённом ключе.
function setOwn(o, k, v) {
  Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
}
function cloneShell(v) {
  if (Array.isArray(v)) return new Array(v.length);
  if (v instanceof Date) return new Date(v.getTime());
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null ? {} : null;
}
function safeCopy(o) {
  const root = cloneShell(o) || {};
  const seen = new Map([[o, root]]);
  const stack = [[o, root]];
  while (stack.length) {
    const [src, dst] = stack.pop();
    let keys = [];
    try {
      keys = Object.keys(src);
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
    for (const k of keys) {
      const v = safeProp(src, k);
      if (v && typeof v === 'object') {
        if (seen.has(v)) {
          setOwn(dst, k, seen.get(v));
          continue;
        }
        let shell = null;
        try {
          shell = cloneShell(v);
        } catch (e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        }
        if (shell && !(v instanceof Date)) {
          seen.set(v, shell);
          setOwn(dst, k, shell);
          stack.push([v, shell]);
          continue;
        }
        if (shell) {
          seen.set(v, shell);
          setOwn(dst, k, shell);
          continue;
        }
      }
      setOwn(dst, k, v);
    }
  }
  return root;
}
function foldDuplicates(out, preserveOpacity) {
  for (const k of DEAD_KEYS) delete out[k];
  out.widgetHoverDim = false;
  // GW23-230: 'transparent'+ZWSP/bidi из синка — тот же transparent.
  const bgNorm =
    typeof out.widgetBg === 'string'
      ? out.widgetBg
          .replace(/[\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '')
          .trim()
          .toLowerCase()
      : '';
  if (bgNorm === 'transparent') {
    out.widgetBg = 'dark';
    // CM41: guard уже выполнен — opacity осознанная, воскрешение мёртвого
    // ключа не сбрасывает её (как transparent сам по себе, AZ17).
    // ПDO20-230: отсутствующий ключ opacity — не осознанный выбор:
    // transparent без него сворачивается в dark+0, а не dark+дефолт.
    if (!preserveOpacity || !hasOwn(out, 'widgetOpacity')) out.widgetOpacity = 0;
  }
  out[GUARD] = true;
  return out;
}

function migrateDedupe(settings) {
  const s = settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {};
  if (migrationDone(safeProp(s, GUARD))) {
    // ПAZ230 (AZ18/AZ19): импорт после миграции мог воскресить дубли
    // (мёртвые ключи и/или widgetHoverDim) — сворачиваем их так же, как
    // миграция, включая transparent -> dark+0. Но только собственные
    // ключи: унаследованные из прототипа — не миграция (AZ19), а
    // transparent сам по себе при выполненном guard — осознанный выбор
    // непрозрачности, его не сбрасываем (защита AZP4/AZ17).
    // FY30-230: 'false'/0 — выключенное приглушение, а не воскрешение
    // дубля: осознанная opacity не сбрасывается, ключ нормализуется.
    const hoverVal = safeProp(s, 'widgetHoverDim');
    // GW20-230: null/undefined — приглушения нет, opacity не сбрасывается.
    // П28OO28DH-OO01: единый словарь string-bool (NU01) и 0n — выключенное
    // приглушение русской формой не воскрешение дубля, opacity цела.
    const hoverOff =
      hoverVal == null ||
      hoverVal === false ||
      hoverVal === 0 ||
      hoverVal === 0n ||
      (typeof hoverVal === 'string' &&
        ['', 'false', '0', 'no', 'n', 'off', 'нет', 'не', 'выкл', 'выключено', 'disabled'].includes(
          hoverVal.trim().toLowerCase(),
        ));
    const hoverResurrected = hasOwn(s, 'widgetHoverDim') && !hoverOff;
    const resurrected =
      DEAD_KEYS.some((k) => hasOwn(s, k)) || (hasOwn(s, 'widgetHoverDim') && hoverVal !== false);
    if (!resurrected) return { migrated: false, settings: safeCopy(s) }; // JU19: без алиаса входа
    // ПРЕЗ-230 (AZ18 vs CM41/DJ-P03): воскрешение живого дубля
    // widgetHoverDim — полный fold как миграция (transparent -> dark+0);
    // только мёртвые ключи — чистка без сброса осознанной opacity.
    return { migrated: true, settings: foldDuplicates(safeCopy(s), !hoverResurrected) };
  }
  return { migrated: true, settings: foldDuplicates(safeCopy(s)) };
}

// Яркость плашки после ПЧ: приглушения нет, всегда полная — даже если
// в старом профиле/импорте лежит widgetHoverDim=true с уровнем.
function plateOpacity() {
  return 1;
}

module.exports = { GUARD, migrateDedupe, plateOpacity };
