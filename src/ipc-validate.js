// ipc-validate.js — 2.3.0 пакет П13 (п.54): валидаторы payload по реестру IPC
// (tools/ipc-registry.json); senderFrame проверяет main. Типы/размеры аргументов
// каждого канала до обработчика, битый payload отклоняется с причиной, неизвестный
// канал — отказ. Мягко к необязательным аргументам, строго к типу и размеру.
// ПИПК230: канал — только собственный ключ реестра (__proto__/toString не
// спецификация); бюджет узлов/символов/глубины итеративным обходом без слепоты;
// диапазоны/целые/enum/непустые обязательные строки; лишние аргументы — отказ.

const MAX_STRING = 8192;
const { IPC_SPECS, MAX_BIG_STRING } = require('./ipc-specs.js');
const { validDateStr } = require('./strict-num230.js');
const { validateNickname, hasForbiddenChar, hasVisibleChar } = require('./settings-validate.js');
const {
  msgLabel,
  isObj,
  arrayExtraPropError,
  payloadBudgetError,
  MAX_ARRAY,
  MAX_NODES,
  MAX_PAYLOAD_CHARS,
} = require('./ipc-payload-budget.js');
const {
  dailyGoalsError,
  scoutPathError,
  importTextError,
  licensePathError,
  replayPathError,
  recentChipError,
  replaySelectionTextError,
  TOAST_PENDING_FIELDS,
  toastPendingError,
  sanitizeToastPending,
} = require('./ipc-validate-core230.js');
function badText(v, max) {
  const bad = typeof v !== 'string' || !v.trim() || v.length > max;
  return bad || hasForbiddenChar(v) || !hasVisibleChar(v.trim());
}
const REGIONS = Object.freeze(['eu', 'na', 'asia']); // CL4: ru/com не храним молча как EU; ПDO12-230 заморожен
function isPosId(v) {
  if (typeof v === 'number') return Number.isSafeInteger(v) && v > 0;
  return typeof v === 'string' && /^[1-9]\d{0,15}$/.test(v) && Number.isSafeInteger(Number(v));
}
// AC3: вотчлист — каждый элемент объект с положительным id, непустым
// ником и регионом из списка; [null]/отрицательный id/левый регион —
// отказ валидатора, а не исключение в обработчике.
function watchlistError(value) {
  if (!Array.isArray(value)) return 'ожидался массив вотчлиста';
  if (value.length > 10) return 'в вотчлисте максимум 10 игроков';
  const budget = payloadBudgetError(value);
  if (budget) return budget;
  const seenIds = new Set();
  for (const e of value) {
    if (!isObj(e)) return 'элемент вотчлиста должен быть объектом';
    // ПDK3-230 (DK10): только известные поля — лишнее (apiKey и т.п.)
    // не едет в store через вотчлист, как уже закрыто в saveGoal.
    for (const k of Object.keys(e)) {
      if (!['account_id', 'accountId', 'nickname', 'name', 'region'].includes(k))
        return 'лишнее поле вотчлиста: ' + msgLabel(k);
    }
    // ПEN1-230 (EN02): противоречивые alias — отказ.
    if (e.account_id != null && !isPosId(e.account_id))
      return 'account_id вотчлиста должен быть положительным целым';
    if (e.accountId != null && !isPosId(e.accountId))
      return 'account_id вотчлиста должен быть положительным целым';
    if (e.account_id != null && e.accountId != null && Number(e.account_id) !== Number(e.accountId))
      return 'противоречивые account_id/accountId в вотчлисте';
    if (!isPosId(e.account_id != null ? e.account_id : e.accountId))
      return 'account_id вотчлиста должен быть положительным целым';
    // П25CV-QQ02: идентичность вотчлиста — регион+id (AP5), как ядро
    // и web; запись без региона дублирует явный регион того же id (LF06).
    const idNum = String(Number(e.account_id != null ? e.account_id : e.accountId));
    const regKey =
      typeof e.region === 'string'
        ? e.region.trim().toLowerCase().replace(/^com$/, 'na')
        : ''; /* DH0744D16-WZ04 канон региона вотчлиста как обработчик */
    const idKey = regKey + ':' + idNum;
    if (
      seenIds.has(idKey) ||
      seenIds.has(':' + idNum) ||
      (regKey === '' && [...seenIds].some((k) => k.endsWith(':' + idNum)))
    )
      return 'дубликат account_id в вотчлисте';
    seenIds.add(idKey);
    if (e.nickname != null && e.name != null && e.nickname !== e.name)
      return 'противоречивые nickname/name в вотчлисте';
    const name = e.nickname != null ? e.nickname : e.name;
    // ПEN1-230 (EN01): ник как validateNickname (bidi/newline/zero-width).
    // JW12-230: ' nick ' не едет в store сырым — норма не выбрасывается.
    if (validateNickname(name) === null || validateNickname(name) !== name)
      return 'ник вотчлиста должен быть непустой строкой до 64 символов';
    if (
      e.region != null &&
      !(typeof e.region === 'string' && (e.region.trim() === '' || REGIONS.includes(regKey)))
    )
      return 'неизвестный регион вотчлиста'; /* DH0744D16-WZ04 EU/com как обработчик */
  }
  return null;
}
// AC4: ручной бой — урон в человеческих границах (потолок с запасом
// выше рекордов Blitz), win только boolean, танк короткой строкой.
function recordBattleError(value) {
  if (!isObj(value)) return 'ожидался объект боя';
  const budget = payloadBudgetError(value);
  if (budget) return budget;
  // CL6d: только известные поля; frags/xp в человеческих границах.
  for (const k of Object.keys(value)) {
    if (!['win', 'damage', 'tank', 'recordId', 'frags', 'xp'].includes(k))
      return 'лишнее поле боя: ' + msgLabel(k);
  }
  if (
    value.frags != null &&
    !(Number.isInteger(value.frags) && value.frags >= 0 && value.frags <= 7)
  )
    return 'frags боя вне диапазона 0..7';
  if (value.xp != null && !(Number.isInteger(value.xp) && value.xp >= 0 && value.xp <= 100000))
    return 'xp боя вне диапазона 0..100000';
  // ПAP-230: {} не записывает ложное поражение — исход боя обязателен.
  if (typeof value.win !== 'boolean') return 'win должен быть boolean';
  // Урон — целое (числом или цифровой строкой из формы); дробный
  // обработчик молча урезал бы parseInt'ом.
  if (value.damage != null && value.damage !== '') {
    const dmgOk =
      (typeof value.damage === 'number' &&
        Number.isInteger(value.damage) &&
        value.damage >= 0 &&
        value.damage <= 30000) ||
      (typeof value.damage === 'string' &&
        /^\d+$/.test(value.damage.trim()) &&
        Number(value.damage) <= 30000);
    if (!dmgOk) return 'урон боя вне диапазона 0..30000';
  }
  // ПEN1-230 (EN06): bidi/newline tank и recordId — отказ.
  // П26DR-SP03: tank:'' из UI = отсутствие танка (как null целиком),
  // а не битое название: ручная запись боя не отклоняется всегда.
  if (value.tank != null && value.tank !== '' && badText(value.tank, 60))
    return 'название танка недопустимо';
  if (value.recordId != null && badText(value.recordId, 64)) return 'recordId недопустим';
  return null;
}
// AC4b: цель — id обязателен, target конечный и в разумных границах,
// метрика из списка UI, заголовок короткий.
// biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие/bidi вырезаются намеренно, как normalizeGoal
const CB_RE = /[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
function saveGoalError(value) {
  if (!isObj(value)) return 'ожидался объект цели';
  const budget = payloadBudgetError(value);
  if (budget) return budget;
  for (const k of Object.keys(value)) {
    if (!['id', 'target', 'metric', 'title'].includes(k)) return 'лишнее поле цели: ' + msgLabel(k);
  }
  // П25CV-QQ03: одна правда с normalizeGoal (main-core2-230): id —
  // строка [A-Za-z0-9._-] до 64 без усечения (QQ12), метрика обязательна
  // и канонизируется регистронезависимо (WINRATE/avgdamage), target —
  // только число в домене метрики, заголовок обязателен до 120 после
  // чистки управляющих/bidi знаков.
  const id = typeof value.id === 'string' ? value.id.trim() : '';
  if (!id || id.length > 64 || !/^[A-Za-z0-9._-]+$/.test(id) || RESERVED_IDS.has(id))
    return 'у цели должен быть id до 64 символов [A-Za-z0-9._-]';
  const metricRaw = typeof value.metric === 'string' ? value.metric.trim().toLowerCase() : '';
  const metric = metricRaw === 'avgdamage' ? 'avgDamage' : metricRaw;
  if (!['avgDamage', 'winrate', 'survival', 'accuracy', 'battles'].includes(metric))
    return 'неизвестная метрика цели';
  const target = typeof value.target === 'number' ? value.target : NaN;
  if (!Number.isFinite(target) || target <= 0)
    return 'target цели должен быть положительным числом';
  if (['winrate', 'survival', 'accuracy'].includes(metric) && target > 100)
    return 'target процентной цели вне диапазона (0, 100]';
  if (metric === 'battles' && (!Number.isInteger(target) || target > 1000000))
    return 'target цели по боям — целое до 1000000';
  if (metric === 'avgDamage' && target > 20000) return 'target цели по урону до 20000';
  const title = typeof value.title === 'string' ? value.title.replace(CB_RE, '').trim() : '';
  if (!title || title.length > 120) return 'заголовок цели обязателен, до 120 символов';
  return null;
}

const VEHICLE_COLUMNS = Object.freeze([
  'mastery',
  'battles',
  'wins',
  'losses',
  'winrate',
  'avgDamage',
  'damage',
  'avgDamageReceived',
  'damageRatio',
  'accuracy',
  'survival',
  'winSurvival',
  'avgXp',
  'xp',
  'fragsPerBattle',
  'frags',
  'deaths',
  'kdRatio',
  'spottedPerBattle',
  'spotted',
  'shotsPerBattle',
  'capturePerBattle',
  'droppedPerBattle',
  'avgBattleTime',
]); // ПDO12-230
const RESERVED_IDS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  '__defineGetter__',
  '__defineSetter__',
  '__lookupGetter__',
  '__lookupSetter__',
]);
function isGoalId(v) {
  // IV06-230: прототипные ключи — не id.
  if (typeof v === 'string' && RESERVED_IDS.has(v.trim())) return false;
  // FU6-230: id без пробелов и в нормализованной форме ('a b' — не id).
  if (typeof v === 'string' && (v !== v.trim() || /\s/.test(v))) return false;
  return (
    (typeof v === 'string' && !badText(v, 64)) ||
    (typeof v === 'number' && Number.isSafeInteger(v) && v > 0)
  );
}
function widgetShapeError(value) {
  if (!Array.isArray(value)) return 'ожидался массив прямоугольников виджета';
  if (value.length > 64) return 'слишком много прямоугольников виджета';
  const budget = payloadBudgetError(value);
  if (budget) return budget;
  for (const r of value) {
    if (!isObj(r)) return 'прямоугольник виджета должен быть объектом';
    for (const k of Object.keys(r)) {
      if (!['x', 'y', 'width', 'height'].includes(k))
        return 'лишнее поле прямоугольника: ' + msgLabel(k);
    }
    const okNum = (v, min, max) =>
      typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
    if (!okNum(r.x, -10000, 10000) || !okNum(r.y, -10000, 10000))
      return 'координаты прямоугольника виджета вне диапазона';
    if (!okNum(r.width, 0.01, 10000) || !okNum(r.height, 0.01, 10000))
      return 'размер прямоугольника виджета должен быть положительным';
    // IG14-230: дальний край тоже в диапазоне экрана, не только origin.
    if (r.x + r.width > 10000 || r.y + r.height > 10000)
      return 'прямоугольник виджета выходит за диапазон экрана';
    // JW05-230: целиком левее/выше окна (край <= 0) — отказ; частично
    // выступающий блок законен.
    if (r.x + r.width <= 0 || r.y + r.height <= 0) return 'прямоугольник виджета целиком вне окна';
  }
  return null;
}
function vehiclesColumnsError(value) {
  if (!Array.isArray(value)) return 'ожидался массив колонок техники';
  // JW03-230: бюджет payload — cols.evil=100k не обходит анти-DoS.
  const budget = payloadBudgetError(value);
  if (budget) return budget;
  if (value.length > VEHICLE_COLUMNS.length) return 'слишком много колонок техники';
  const seen = new Set();
  for (const c of value) {
    if (typeof c !== 'string' || !VEHICLE_COLUMNS.includes(c)) return 'неизвестная колонка техники';
    if (seen.has(c)) return 'дубликат колонки техники';
    seen.add(c);
  }
  return null;
}
function cardOptsError(value, allowKind) {
  if (!isObj(value)) return 'ожидался объект опций карточки';
  const budget = payloadBudgetError(value);
  if (budget) return budget;
  for (const k of Object.keys(value)) {
    if (k !== 'mode' && !(allowKind && k === 'kind')) return 'лишнее поле карточки: ' + msgLabel(k);
  }
  // IG13-230: mode:null = отсутствие режима, как null-аргумент целиком.
  if (value.mode != null && !['copy', 'save'].includes(value.mode))
    return 'режим карточки только copy/save';
  if (allowKind && value.kind != null && !['compare', 'recap'].includes(value.kind))
    return 'вид карточки только compare/recap';
  return null;
}
function saveSettingsError(value) {
  if (!isObj(value)) return 'ожидался объект настроек';
  const budget = payloadBudgetError(value, { strictJson: true, rejectDotKeys: true });
  if (budget) return budget;
  // ПEN1-230 (EN04): ключ из пробелов/newline или с whitespace внутри —
  // отказ (пустая строка = явная очистка, законна). CL3c: cap длины.
  const keyBad = (v, max) =>
    typeof v !== 'string' || v.length > max || (v !== '' && (/\s/.test(v) || hasForbiddenChar(v)));
  if (value.apiKey !== undefined && keyBad(value.apiKey, 64))
    return 'apiKey должен быть строкой до 64 символов без пробелов';
  for (const k of ['aiKey', 'geminiKey']) {
    if (value[k] !== undefined && keyBad(value[k], 4096))
      return k + ' должен быть строкой до 4096 символов без пробелов';
  }
  return null;
}

// FU4-230 + П25CQ-PZ03/PZ04: allowlist и ТИПЫ полей object-каналов.
// Граница IPC режет сама: лишнее поле, мусорный тип, огромная строка,
// перевод строки в поле лога и пустой ack не доходят до обработчика.
const OBJECT_FIELDS = {
  'send-feedback': ['kind', 'vote', 'text'],
  'ocr-economy-add': ['text', 'tank', 'credits', 'xp', 'durationMin'],
  'analytics-event': ['tab', 'widget', 'on', 'tier', 'from'],
  'widget-click-diag': ['kind', 'buttonId', 'reason', 'at'],
  'log-renderer-error': ['type', 'message', 'stack', 'url', 'line', 'mode'],
  'widget-layout': ['action', 'id', 'name', 'text'],
  'widget-manual-drag-start': ['x', 'y', 'seq'], // П28MK28-MK01: поколение жеста TX01
  'widget-manual-drag-move': ['x', 'y', 'seq'],
  'widget-manual-drag-end': ['x', 'y', 'cancelled', 'seq'],
  'find-in-page': ['text', 'forward', 'findNext', 'stop'],
  'sound-cue-ack': ['battleId', 'updateVersion', 'played', 'playedBattle', 'playedUpdate'], // П26DY-TO01: поля настоящего ack рендерера
  'open-session-tab': TOAST_PENDING_FIELDS, // П28MS28-MS04 allowlist pending боя
  'widget-height': ['docked', 'coarse'], // DH0824D16-ZL03 мета размера виджета — тот же allowlist FU4
  'widget-width': ['docked', 'coarse'], // DH0824D16-ZL03
  'copy-registry': ['action', 'text', 'since'], // DH1009D16-ZAR02 строгий payload реестра копирования
};
// biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие символы запрещены намеренно (санитайзер лога)
const CTRL_RE = /[\u0000-\u001f\u007f]/;
function shortStr(v, max, allowEmpty) {
  return (
    typeof v === 'string' &&
    v.length <= max &&
    !CTRL_RE.test(v) &&
    !hasForbiddenChar(v) &&
    (allowEmpty || v.trim() !== '')
  );
}
function objectFieldsError(channel, value) {
  // ZDP07: только собственный ключ таблицы — '__proto__'/'constructor'
  // не список полей и не throw экспортированного checkArg.
  const allowed =
    typeof channel === 'string' && Object.hasOwn(OBJECT_FIELDS, channel)
      ? OBJECT_FIELDS[channel]
      : undefined;
  if (!allowed) return null;
  for (const k of Object.keys(value)) {
    if (!allowed.includes(k)) return 'лишнее поле: ' + msgLabel(k);
  }
  const v = value;
  const coord = (n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 100000;
  switch (channel) {
    case 'widget-manual-drag-start':
    case 'widget-manual-drag-move':
      if (v.seq !== undefined && !(Number.isSafeInteger(v.seq) && v.seq > 0))
        return 'seq перетаскивания должен быть безопасным целым > 0'; // П28MK28-MK01
      return coord(v.x) && coord(v.y) ? null : 'точка перетаскивания вне экранного диапазона';
    case 'widget-manual-drag-end':
      if (v.seq !== undefined && !(Number.isSafeInteger(v.seq) && v.seq > 0))
        return 'seq перетаскивания должен быть безопасным целым > 0';
      if (v.cancelled !== undefined && typeof v.cancelled !== 'boolean')
        return 'cancelled должен быть boolean';
      if (v.cancelled === true) return null;
      return coord(v.x) && coord(v.y) ? null : 'точка перетаскивания вне экранного диапазона';
    case 'find-in-page': {
      for (const k of ['forward', 'findNext', 'stop']) {
        if (v[k] !== undefined && typeof v[k] !== 'boolean') return k + ' должен быть boolean';
      }
      if (v.stop === true) return null;
      return typeof v.text === 'string' && v.text.length <= 200 && !v.text.includes('\0')
        ? null
        : 'текст поиска должен быть строкой до 200 символов';
    }
    case 'sound-cue-ack': {
      // biome-ignore format: ratchet длинного модуля; П25CQ-PZ03 ack без идентичности не подтверждает
      if (v.played !== undefined && typeof v.played !== 'boolean') return 'played должен быть boolean';
      // biome-ignore format: П28NQ28-NQ01 настоящий ack — boolean | null (события не было) | 'defer'
      for (const k of ['playedBattle', 'playedUpdate']) if (v[k] !== undefined && v[k] !== null && v[k] !== 'defer' && typeof v[k] !== 'boolean') return k + ' должен быть boolean, null или defer';
      const bidOk =
        v.battleId != null &&
        ((typeof v.battleId === 'number' && Number.isSafeInteger(v.battleId) && v.battleId >= 0) ||
          shortStr(v.battleId, 128, false));
      // biome-ignore format: ratchet длинного модуля, проверка версии компактно
      const verOk = v.updateVersion != null && typeof v.updateVersion === 'string' && /^\d+\.\d+\.\d+(?:[-.][A-Za-z0-9.]+)?$/.test(v.updateVersion);
      if (v.battleId != null && !bidOk) return 'battleId ack некорректен';
      if (v.updateVersion != null && !verOk) return 'updateVersion ack некорректна';
      return bidOk || verOk ? null : 'ack без идентификатора боя и версии отклонён';
    }
    case 'copy-registry': {
      // DH1009D16-ZAR02: действие из перечисления, текст — строка с
      // лимитом реестра, since — время; лишнее уже отрезано allowlist.
      if (!['note', 'note-unknown', 'latest', 'reset', 'restore'].includes(v.action))
        // DH0224D17-ZMF01 нативная копия без текста
        return 'действие реестра копирования неизвестно';
      if (v.action === 'note' || v.action === 'restore') {
        if (
          typeof v.text !== 'string' ||
          !v.text ||
          v.text.length > 100000 ||
          v.text.includes('\0')
        )
          return 'текст реестра копирования должен быть непустой строкой до 100000 символов';
      } else if (v.text !== undefined)
        return 'текст для этого действия реестра копирования не нужен';
      if (
        v.since !== undefined &&
        !(
          typeof v.since === 'number' &&
          Number.isFinite(v.since) &&
          v.since >= 0 &&
          v.since <= 4102444800000
        )
      )
        return 'since реестра копирования должен быть временем числом';
      return null;
    }
    case 'widget-click-diag': {
      if (typeof v.kind !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(v.kind))
        return 'kind диагностики обязателен и должен быть коротким токеном'; // ZDP09 класс
      if (v.buttonId !== undefined && !shortStr(v.buttonId, 128, true))
        return 'buttonId диагностики некорректен';
      if (v.reason !== undefined && !shortStr(v.reason, 512, true))
        return 'reason диагностики без управляющих символов и до 512 символов';
      if (
        v.at !== undefined &&
        !(typeof v.at === 'number' && Number.isFinite(v.at) && v.at >= 0 && v.at <= 4102444800000)
      )
        return 'at диагностики должен быть временем числом';
      return null;
    }
    case 'analytics-event': {
      if (v.tab !== undefined && !shortStr(v.tab, 64, false)) return 'tab аналитики некорректен';
      if (v.from !== undefined && !shortStr(v.from, 64, true)) return 'from аналитики некорректен';
      for (const k of ['widget', 'on']) {
        if (v[k] !== undefined && typeof v[k] !== 'boolean')
          return k + ' аналитики должен быть boolean';
      }
      if (
        v.tier !== undefined &&
        !(typeof v.tier === 'number' && Number.isInteger(v.tier) && v.tier >= 1 && v.tier <= 11)
      )
        return 'tier аналитики должен быть целым 1..11';
      return null;
    }
    case 'send-feedback': {
      // ZDP08: обязательность kind/text/vote на границе — пустой отзыв
      // не занимает общий feedback-gate до семантической проверки.
      if (!['bug', 'idea', 'vote', 'other'].includes(v.kind))
        return 'kind отзыва обязателен: bug/idea/vote/other';
      // П26DR-SP05: vote — вариант голосования из UI (как VOTE_OPTIONS
      // validateFeedback main), а не число.
      if (
        v.vote !== undefined &&
        v.vote !== null &&
        !['widget', 'stats', 'quests', 'ai', 'site'].includes(v.vote)
      )
        return 'vote отзыва должен быть вариантом голосования';
      if (v.text !== undefined && (typeof v.text !== 'string' || v.text.length > 4000))
        return 'text отзыва до 4000 символов';
      if (v.kind === 'vote') {
        if (!['widget', 'stats', 'quests', 'ai', 'site'].includes(v.vote))
          return 'vote отзыва обязателен для голосования';
      } else if (typeof v.text !== 'string' || v.text.trim().length < 3)
        return 'text отзыва обязателен: хотя бы пара слов';
      return null;
    }
    case 'ocr-economy-add': {
      const caps = { text: 4000, tank: 128, credits: 32, xp: 32, durationMin: 32 };
      if (!Object.keys(caps).some((k) => typeof v[k] === 'string' && v[k].trim()))
        return 'экономика боя не задана: нужно хотя бы одно поле'; // ZDP09 класс
      for (const k of Object.keys(caps)) {
        if (v[k] !== undefined && (typeof v[k] !== 'string' || v[k].length > caps[k]))
          return k + ' экономики должен быть строкой до ' + caps[k] + ' символов';
      }
      return null;
    }
    case 'log-renderer-error': {
      // ZDP09: пустой payload — не «неизвестная ошибка» в журнал и
      // автоотчёт; message обязателен, как шлёт рендерер.
      if (typeof v.message !== 'string' || !v.message.trim())
        return 'message ошибки рендера обязателен';
      const caps = { type: 128, message: 2000, stack: 8000, url: 2048, mode: 64 };
      for (const k of Object.keys(caps)) {
        if (v[k] !== undefined && (typeof v[k] !== 'string' || v[k].length > caps[k]))
          return k + ' ошибки рендера до ' + caps[k] + ' символов';
      }
      // DH1426D16-ZEB10: url/type/mode — одна строка журнала: перевод
      // строки в них подделывает строку error.log (message/stack
      // многострочны по контракту и здесь не режутся).
      for (const k of ['type', 'url', 'mode']) {
        if (v[k] !== undefined && CTRL_RE.test(v[k]))
          return k + ' ошибки рендера без управляющих символов и переводов строки';
      }
      // П26DR-SP04: рендерер шлёт line как «строка:колонка» (lineno:colno,
      // любая часть может быть пустой) — форма контракта, не мусор.
      if (
        v.line !== undefined &&
        v.line !== '' &&
        !(typeof v.line === 'number' && Number.isSafeInteger(v.line) && v.line >= 0) &&
        !(typeof v.line === 'string' && /^\d{0,7}:\d{0,7}$/.test(v.line)) // П26DY-TO03: ':' — отсутствие позиции, отчёт не теряется
      )
        return 'line ошибки рендера должен быть целым или «строка:колонка»';
      return null;
    }
    case 'open-session-tab':
      return toastPendingError(v); // П28MS28-MS04 типы/вложенные поля pending
    case 'widget-height': // DH0824D16-ZL03 docked/coarse — только boolean, как preload meta
    case 'widget-width':
      for (const k of ['docked', 'coarse']) {
        if (v[k] !== undefined && typeof v[k] !== 'boolean')
          return k + ' меты виджета должен быть boolean';
      }
      return null;
    case 'widget-layout': {
      // ZDP08/ZDP09 класс: пустой object-канал не доходит до обработчика.
      if (!shortStr(v.action, 64, false)) return 'action раскладки обязателен';
      if (v.id !== undefined && !shortStr(v.id, 128, true)) return 'id раскладки некорректен';
      if (v.name !== undefined && !shortStr(v.name, 128, true)) return 'name раскладки некорректен';
      // biome-ignore format: П28NQ28-NQ06 кап = EXPORT_MAX_LEN обработчика, достижим бюджетом payload
      if (v.text !== undefined && (typeof v.text !== 'string' || v.text.length > 8192)) return 'text раскладки до 8192 символов';
      return null;
    }
    default:
      return null;
  }
}

// Спецификация аргумента: 'bool?' | 'string' | 'string?' | 'id' |
// 'region?' | 'object' | 'object?' | 'array' | 'number' | 'scalar?' |
// ['enum', [...]] | ['string', maxLen] |
// ['number', {min, max, integer}] | ['date'].
// '?' — undefined/null допустимы. Обязательная строка не бывает пустой:
// обработчик ждёт значение (ключ лицензии, режим, ник), пустая — отказ.
// П26DR-SP01: push-контракт main->renderer: потолок под реальный
// state ветерана (сотни танков, достижения, история, диагностика),
// relaxed — NaN/запрещённые символы внутри state broadcast не убивают.
const PUSH_BUDGET = Object.freeze({
  relaxed: true,
  maxNodes: 2000000,
  maxChars: 64 * 1024 * 1024,
  maxDepth: 32,
  maxKeys: 5000,
  maxArray: 100000,
});
function checkArg(spec, value, channel, mode) {
  const rawKind = Array.isArray(spec) ? spec[0] : spec;
  const optional = typeof rawKind === 'string' && rawKind.endsWith('?');
  const kind = optional ? rawKind.slice(0, -1) : rawKind;
  if (value === undefined || value === null) {
    return optional || kind === 'any' ? null : 'аргумент обязателен';
  }
  switch (kind) {
    case 'any':
      return payloadBudgetError(value, mode === 'push' ? PUSH_BUDGET : undefined);
    case 'scalar':
      // id дисплея/цели/боя: непустая строка или целое >= 0, не объект
      // с вложенностью. ПDK3-230 (DK23): '' и -1.5 — не id; JZ02: -1 тоже.
      if (typeof value === 'string') {
        // FU6-230: display id — без пробелов внутри/вокруг.
        // DH1426D16-ZEB09: служебные/путевые id (__proto__, ..) — не id.
        if (RESERVED_IDS.has(value.trim()) || value.trim() === '.' || value.trim() === '..')
          return 'недопустимый id';
        if (!value.trim() || value !== value.trim() || /\s/.test(value) || /^-\d/.test(value))
          return 'id не должен быть пустым';
        return badText(value, 256) ? 'недопустимый id' : null;
      }
      return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
        ? null
        : 'ожидался строковый или целочисленный id';
    case 'date': // ПEN2-230 (EN07): одна правда с strict-num230 (год <100 не в 19xx)
      return validDateStr(value) ? null : 'ожидалась календарная дата ГГГГ-ММ-ДД';
    case 'bool':
      return typeof value === 'boolean' ? null : 'ожидался boolean';
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return 'ожидалось число';
      const rule = Array.isArray(spec) && isObj(spec[1]) ? spec[1] : {};
      if (rule.integer && !Number.isInteger(value)) return 'ожидалось целое число';
      if (rule.min != null && value < rule.min) return 'число меньше допустимого ' + rule.min;
      if (rule.max != null && value > rule.max) return 'число больше допустимого ' + rule.max;
      return null;
    }
    case 'string': {
      const max = Array.isArray(spec) && spec[1] ? spec[1] : MAX_STRING;
      if (typeof value !== 'string') return 'ожидалась строка';
      // IG07-230: длина ДО trim/forbidden-скана мегабайтной строки.
      if (value.length > max) return 'строка длиннее ' + max + ' символов';
      if (value.includes('\0')) return 'строка содержит NUL';
      if (!optional && value.trim() === '') return 'строка не должна быть пустая';
      // ПEN1-230 (EN05): необязательная строка из пробелов — мусор;
      // bidi/zero-width/control — отказ, newline — кроме отчёта об ошибке.
      if (optional && value !== '' && value.trim() === '')
        return 'строка не должна быть из одних пробелов';
      const probe = channel === 'send-error-report' ? value.replace(/[\r\n\t]/g, ' ') : value;
      if (hasForbiddenChar(probe)) return 'строка содержит недопустимые символы';
      // JW13-230: пробелы внутри ключа — отказ (как keyBad), кроме
      // канонических групп лицензии 4-4-4-4 через пробел/дефис (CW-D14).
      if (channel === 'check-api-key' && /\s/.test(value.trim()))
        return 'ключ не должен содержать пробелы';
      if (
        channel === 'activate-license' &&
        /\s/.test(value.trim()) &&
        !/^[A-Za-z0-9\u0400-\u04FF]{4}[- ][A-Za-z0-9\u0400-\u04FF]{4}[- ][A-Za-z0-9\u0400-\u04FF]{4}[- ][A-Za-z0-9\u0400-\u04FF]{4}$/.test(
          value.trim(),
        )
      )
        return 'ключ не должен содержать пробелы вне групп 4-4-4-4';
      if (value.trim() !== '' && !hasVisibleChar(value.trim()))
        return 'строка должна содержать видимые символы';
      return null;
    }
    case 'id': {
      // account/tank/clan id: положительное целое числом или строкой цифр.
      if (typeof value === 'number') {
        return Number.isSafeInteger(value) && value > 0
          ? null
          : 'id должен быть положительным целым';
      }
      // Без ведущих нулей и в safe-integer: '0'/'000123'/id > 2^53 — отказ,
      // такой id обработчик всё равно не сможет честно использовать.
      return typeof value === 'string' &&
        /^[1-9]\d{0,15}$/.test(value) &&
        Number.isSafeInteger(Number(value))
        ? null
        : 'id должен быть положительным целым';
    }
    case 'searchQuery': {
      // П27FS-WG04: поисковый ввод не режется до нормализации поиска:
      // невидимки вставки и пробелы вокруг ника поиск вырезает сам,
      // пустой запрос получает честный bad-query поиска, а не технический
      // IPC-отказ. Кап — на нормализованную длину (64), сырой вход
      // ограничен запасом от шторма.
      if (typeof value !== 'string') return 'ожидалась строка запроса';
      if (value.length > 4096) return 'запрос слишком длинный';
      const normQ = value
        .normalize('NFKC')
        .normalize('NFC')
        .replace(
          /(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu,
          '',
        )
        .replace(/[[\]]/g, '')
        .replace(/\s+/g, ' ')
        .trim(); // ПDH0306D16-UB02 кап по нормализации поиска клана (NFKC/невидимки/скобки/пробелы)
      if ([...normQ].length > 64) return 'запрос длиннее 64 символов';
      return null;
    }
    case 'region':
      // DH1426D16-ZEB02: пустой необязательный регион = отсутствие:
      // обработчики берут регион настроек запасным вариантом.
      if (optional && typeof value === 'string' && value.trim() === '') return null;
      // DH1426D16-ZEB01: экспорт снимка принимает ru в имя файла, а
      // прочие значения обработчик сам заменяет на no-region: граница
      // не убивает экспорт целиком из-за региона снимка.
      if (
        (channel === 'export-png' || channel === 'export-card-pdf') &&
        typeof value === 'string' &&
        value.length <= 32 &&
        !hasForbiddenChar(value)
      )
        return null;
      // П27FS-WG04: поиск нормализует регистр/пробелы региона (EU -> eu).
      if (
        [
          'search-players',
          'search-clans',
          'clan-members',
          'compare-player',
          'preview-player',
          'duo-start',
          'fetch-clan-stats',
          'select-account',
          'wg-login',
          'delete-replay-entry',
        ].includes(
          channel,
        ) /* DH0744D16-WZ04 все обработчики региона канонизируют validateRegion/canon, не только поиск */ &&
        typeof value === 'string' &&
        REGIONS.includes(value.trim().toLowerCase().replace(/^com$/, 'na')) // ПDH0306D16-UB01 com=na, как поиск
      )
        return null;
      return typeof value === 'string' && REGIONS.includes(value) ? null : 'неизвестный регион';
    case 'nickname': {
      // FU2-230: ник канала — как validateNickname и в нормализованной
      // форме; необязательный пустой ник = отсутствие.
      if (optional && value === '') return null;
      return validateNickname(value) === value
        ? null
        : 'ник должен быть непустой строкой до 64 символов без пробелов';
    }
    case 'pngDataUrl': {
      // FU5-230: export-png — только PNG dataUrl, не любой string 12MB.
      if (typeof value !== 'string') return 'ожидалась строка PNG dataUrl';
      if (value.length > MAX_BIG_STRING) return 'PNG длиннее ' + MAX_BIG_STRING + ' символов';
      // DH1426D16-ZEB08: строгая длина/набивка base64 (кратно 4,
      // padding только в конце): 'A'/'AB=' — не PNG на границе.
      return /^data:image\/png;base64,(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
        value,
      ) && value.length > 'data:image/png;base64,'.length
        ? null
        : 'ожидался PNG dataUrl (data:image/png;base64,…)';
    }
    case 'object': {
      if (!isObj(value)) return 'ожидался объект';
      // DH1426D16-ZEB05: анти-flood бюджет раньше полного перечисления
      // ключей в objectFieldsError (Proxy на 200k ключей).
      const budget = payloadBudgetError(value, mode === 'push' ? PUSH_BUDGET : undefined);
      if (budget) return budget;
      return objectFieldsError(channel, value);
    }
    case 'numberOrObject': {
      // ПDU2-230: update-progress — число или {percent,detail}
      // ПEN2-230 (EN08): percent 0..100, не ±1e308.
      if (typeof value === 'number')
        return Number.isFinite(value) && value >= 0 && value <= 100
          ? null
          : 'percent должен быть в диапазоне 0..100';
      if (!isObj(value)) return 'ожидалось число или объект {percent,detail}';
      // DH1426D16-ZEB05: бюджет до перечисления ключей, как object.
      const budgetN = payloadBudgetError(value, mode === 'push' ? PUSH_BUDGET : undefined);
      if (budgetN) return budgetN;
      // IG17-230: пустой объект — не прогресс; лишние поля не едут.
      for (const k of Object.keys(value)) {
        if (k !== 'percent' && k !== 'detail') return 'лишнее поле прогресса: ' + msgLabel(k);
      }
      if (value.percent === undefined && value.detail === undefined)
        return 'ожидалось число или объект {percent,detail}';
      if (
        value.percent !== undefined &&
        (typeof value.percent !== 'number' ||
          !Number.isFinite(value.percent) ||
          value.percent < 0 ||
          value.percent > 100)
      )
        return 'percent должен быть в диапазоне 0..100';
      // IG07-230: cap длины detail ДО forbidden-скана.
      if (typeof value.detail === 'string' && value.detail.length > 512)
        return 'detail длиннее 512 символов';
      if (
        value.detail !== undefined &&
        (typeof value.detail !== 'string' || hasForbiddenChar(value.detail))
      )
        return 'detail должен быть строкой без управляющих символов';
      // JW06-230: невидимый/пробельный detail — не прогресс.
      if (value.detail !== undefined && !hasVisibleChar(value.detail.trim()))
        return 'detail должен содержать видимые символы';
      return null; // DH1426D16-ZEB05 бюджет проверен до полей выше
    }
    case 'array': {
      if (!Array.isArray(value)) return 'ожидался массив';
      if (value.length > MAX_ARRAY) return 'массив длиннее ' + MAX_ARRAY;
      const budget = payloadBudgetError(value);
      if (budget) return budget;
      // JW04-230: элементы import-replays-paths — локальные пути, не
      // число/null/объект/URL (обработчик мусор молча фильтровал).
      if (channel === 'import-replays-paths' || channel === 'register-drop-paths') {
        // П25CQ-PZ05
        // П25CM-PS06: единый класс локального пути (абсолютный, без
        // traversal/устройств/ADS), папка импорта легальна.
        for (const p of value) {
          if (replayPathError(p)) return 'путь реплея должен быть локальным путём файла или папки';
        }
      }
      return null;
    }
    case 'watchlist':
      return watchlistError(value);
    case 'recordBattle':
      return recordBattleError(value);
    case 'saveGoal':
      return saveGoalError(value);
    case 'dailyGoals':
      return dailyGoalsError(value);
    case 'scoutPath':
      return scoutPathError(value);
    case 'importText': // П23CO-HT04
      return importTextError(value);
    case 'licensePath': // П23CO-HT05
      return licensePathError(value);
    case 'recentChip': // П23CO-HT06
      return recentChipError(value);
    case 'replaySelectionText': // П23CO-HT08-класс
      return replaySelectionTextError(value);
    case 'goalId':
      // DH1426D16-ZEB09: '0'/ведущие нули/путевые — не id цели.
      if (
        typeof value === 'string' &&
        (/^0+$/.test(value.trim()) || value.trim() === '.' || value.trim() === '..')
      )
        return 'id обязателен: непустая строка или положительное целое';
      return isGoalId(value) ? null : 'id обязателен: непустая строка или положительное целое';
    case 'battleId':
      if (typeof value === 'string' && (value.trim() === '.' || value.trim() === '..'))
        return 'id обязателен: непустая строка или положительное целое';
      return isGoalId(value) ? null : 'id обязателен: непустая строка или положительное целое';
    case 'widgetShape':
      return widgetShapeError(value);
    case 'vehiclesColumns':
      return vehiclesColumnsError(value);
    case 'cardOpts':
      return cardOptsError(value, false);
    case 'p6CardOpts':
      return cardOptsError(value, true);
    case 'saveSettings':
      return saveSettingsError(value);
    case 'enum':
      return Array.isArray(spec[1]) && spec[1].includes(value)
        ? null
        : 'значение вне списка допустимых';
    default:
      return 'неизвестная спецификация валидатора';
  }
}
// CL7a/CL7b + GQ14-230: getter/Proxy — отказ; push-форма отдельно от invoke.
const makeValidator = (mode) => (channel, args) => {
  try {
    return validateIpcPayloadInner(channel, args, mode);
  } catch (_e) {
    return { ok: false, reason: 'invalid-payload', message: 'IPC payload не читается' };
  }
};
const validateIpcPayload = makeValidator('invoke'),
  validatePushPayload = makeValidator('push');
function validateIpcPayloadInner(channel, args, mode) {
  // Только собственный ключ реестра: IPC_SPECS['__proto__'] /
  // ['toString'] — наследование Object.prototype, не спецификация.
  // IG06-230: канал длиннее 64 — заведомо не из реестра, без хэша 2M-строки.
  const entry =
    typeof channel === 'string' && channel.length <= 64 && Object.hasOwn(IPC_SPECS, channel)
      ? IPC_SPECS[channel]
      : undefined;
  const spec = Array.isArray(entry) ? entry : entry?.args;
  const direction = Array.isArray(entry) ? 'invoke' : entry?.direction;
  if (!spec || (direction !== mode && direction !== 'both')) {
    // GQ14-230
    // ПAP-230: канал-Symbol/объект не роняет валидатор конкатенацией.
    const label = typeof channel === 'string' ? msgLabel(channel) : typeof channel;
    return { ok: false, reason: 'unknown-channel', message: 'Неизвестный IPC-канал: ' + label };
  }
  if (args != null && !Array.isArray(args)) {
    return {
      ok: false,
      reason: 'invalid-payload',
      message: 'IPC ' + msgLabel(channel) + ': аргументы не массив',
    };
  }
  const list = Array.isArray(args) ? args : [];
  // ПEN2-230 (EN09): cap args до сканирования (5e6 дыр не обходим O(n)).
  if (list.length > 64)
    return {
      ok: false,
      reason: 'invalid-payload',
      message: 'IPC ' + msgLabel(channel) + ': слишком много аргументов',
    };
  // ПDO5-230: лишние свойства самого массива аргументов — тот же отказ.
  if (Array.isArray(args)) {
    const extra = arrayExtraPropError(args);
    if (extra)
      return {
        ok: false,
        reason: 'invalid-payload',
        message: 'IPC ' + msgLabel(channel) + ': ' + extra,
      };
  }
  // Лишние аргументы — отказ: канал без аргументов не принимает payload
  // (мегабайтная строка в get-state не должна доходить до обработчика).
  // Хвостовой undefined — не аргумент (preload может передать явно).
  for (let i = spec.length; i < list.length; i++) {
    if (list[i] !== undefined) {
      return {
        ok: false,
        reason: 'invalid-payload',
        message: 'IPC ' + msgLabel(channel) + ': лишний аргумент ' + (i + 1),
      };
    }
  }
  // Недостающие обязательные и битые типы — отказ с номером аргумента.
  for (let i = 0; i < spec.length; i++) {
    const err = checkArg(spec[i], list[i], channel, mode);
    if (err) {
      return {
        ok: false,
        reason: 'invalid-payload',
        message: 'IPC ' + msgLabel(channel) + ': аргумент ' + (i + 1) + ' — ' + err,
      };
    }
  }
  // Кросс-проверка периода: начало не позже конца. ПDK3-230 (DK09):
  // однодневный период (начало = конец) законен.
  if (channel === 'set-custom-period' && !(list[0] <= list[1])) {
    return {
      ok: false,
      reason: 'invalid-payload',
      message: 'IPC set-custom-period: начало периода должно быть не позже конца',
    };
  }
  return { ok: true };
}
// IG12-230: exports заморожен, как у ipc-specs (FS19) — валидатор
// нельзя подменить в require-cache.
module.exports = Object.freeze({
  IPC_SPECS,
  validateIpcPayload,
  validatePushPayload,
  checkArg,
  MAX_STRING,
  MAX_BIG_STRING,
  MAX_NODES,
  MAX_PAYLOAD_CHARS,
  sanitizeToastPending,
});
