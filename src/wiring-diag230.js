// wiring-diag230.js — чистые помощники проводки 2.3.0 (вынесено из
// wiring230.js ради ratchet ≤600): ai/store проверки диагностики,
// состояние канарейки из flags.json, санитизация части имени файла.

const { strictNum: num } = require('./strict-num230.js');
const Diagnostics = require('./diagnostics.js');
function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function cleanFilePart(v) {
  return String(v == null ? '' : v)
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
    .replace(/^-+|-+$/g, '');
}
function sanitizeFilePart(v, fallback) {
  // ПAR230: fallback санитизируется так же, как значение: '../../etc'
  // в fallback раньше возвращался как есть и уезжал в имя файла.
  return cleanFilePart(v) || cleanFilePart(fallback) || 'file';
}
// Текст ошибки ИИ: строка как есть, объект — message; секрет в URL
// (application_id=...) в detail диагностики не попадает.
function aiErrorText(err) {
  const raw =
    typeof err === 'string' ? err : err && typeof err.message === 'string' ? err.message : '';
  if (!raw) return 'ошибка';
  try {
    return Diagnostics.scrubText(raw).slice(0, 300) || 'ошибка';
  } catch {
    return raw.replace(/([?&][^=\s&]+)=[^&\s"']+/g, '$1=[скрыто]').slice(0, 300);
  }
}

// ПJ-ЗДОР230: реальные ai/store проверки для диагностики (лестница).
function diagAiStoreStateOf(store, aiEnabled) {
  // ПAR230: null/не-объект store — честный fail, не throw в диагностике.
  const s = isObj(store) ? store : {};
  const err = s.aiAnalysisError || s.aiSessionError || s.aiAccountError;
  const fallbackUntil = num(s.aiLocalFallbackUntil);
  const ai = !isObj(store)
    ? { status: 'skip', detail: 'Нет данных хранилища — состояние ИИ неизвестно.' }
    : !aiEnabled
      ? // Выключенный ИИ — skip, даже если окно самовосстановления ещё
        // открыто: warn о паузе выключенной функции врёт.
        { status: 'skip', detail: 'Внешний ИИ выключен — работает локальный разбор.' }
      : fallbackUntil != null && fallbackUntil > Date.now()
        ? {
            status: 'warn',
            detail: 'Сетевой ИИ на паузе самовосстановления — работает локальный разбор.',
          }
        : err && !s.aiLastAt
          ? {
              status: 'fail',
              detail:
                'Внешний ИИ недоступен: ' + aiErrorText(err) + ' — работает локальный разбор.',
            }
          : err
            ? {
                status: 'warn',
                detail:
                  'Последний внешний ИИ-разбор не удался: ' +
                  aiErrorText(err) +
                  ' — показан локальный.',
              }
            : { status: 'ok', detail: 'ИИ-анализ доступен.' };
  const shapeOk =
    isObj(s.settings) &&
    typeof s.schemaVersion === 'number' &&
    Number.isInteger(s.schemaVersion) &&
    s.schemaVersion >= 1; // 0/отрицательная схема — повреждение, не ok
  const storeCheck = !shapeOk
    ? { status: 'fail', detail: 'Файл данных повреждён: settings или версия схемы не той формы.' }
    : s.schemaVersion > 1
      ? {
          status: 'warn',
          detail:
            'Данные записаны более новой версией приложения (схема ' +
            s.schemaVersion +
            ') — настройки не понижаются.',
        }
      : {
          status: 'ok',
          detail: 'Файл настроек и данных в порядке (схема ' + s.schemaVersion + ').',
        };
  return { ai, store: storeCheck };
}

// ПJ-АПД230: состояние канарейки из flags.json канала (поле rollout).
function rolloutStateFromFlagsRaw(raw) {
  try {
    const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!obj || typeof obj !== 'object' || !isObj(obj.rollout)) return null;
    // ПAR230: копия, не алиас flags-объекта: мутация состояния канарейки
    // не должна переписывать кэш флагов вызывающего.
    try {
      return structuredClone(obj.rollout);
    } catch {
      return Object.assign({}, obj.rollout);
    }
  } catch {
    return null;
  }
}

module.exports = { sanitizeFilePart, diagAiStoreStateOf, rolloutStateFromFlagsRaw };
