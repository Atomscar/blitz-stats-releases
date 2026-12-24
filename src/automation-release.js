// automation-release.js — 2.3.0, распил порция 11: §4–6 automation.js
// (канареечный rollout, kill-switch флаги, безопасный режим после
// краш-лупа) + общие хелперы safeProp/deepFreeze вынесены дословно
// из automation.js (823 строки при baseline 805) ради ratchet ≤600,
// без изменения поведения. automation.js требует этот модуль и
// реэкспортирует прежний API (===); safeProp/deepFreeze — внутренние
// для пары модулей, в публичный API automation.js не добавляются.
// CW-D19: экспортируемые реестры/тексты глубоко заморожены — внешняя
// FM13/FM14-230: бросающий геттер входного объекта — отсутствующее
// P3 QC 22 Dec 2026 15:17 CET: даты flags/остановки тем же строгим
// разбором, что дата канала, без молчаливого сдвига несуществующей.
const { strictChannelDateMs } = require('./ota-monotonic232.js');
function safeProp(obj, key) {
  try {
    return obj[key];
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return undefined;
  }
}
function deepFreeze(v) {
  if (!v || typeof v !== 'object') return v;
  // TypedArray/DataView freeze бросает; их содержимое не замораживаем.
  if (ArrayBuffer.isView(v)) return v;
  let frozen = false;
  try {
    frozen = Object.isFrozen(v);
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return v;
  }
  if (frozen) return v;
  // LA19a-230: freeze Map/Set не блокирует set/add — мутаторы
  // заменяются честным no-op до заморозки (set не бросает у
  // вызывающего, но и не меняет содержимое).
  try {
    if (v instanceof Map) {
      const noop = () => v;
      Object.defineProperties(v, {
        set: { value: noop },
        delete: { value: () => false },
        clear: { value: () => undefined },
      });
    } else if (v instanceof Set) {
      const noop = () => v;
      Object.defineProperties(v, {
        add: { value: noop },
        delete: { value: () => false },
        clear: { value: () => undefined },
      });
    }
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
  }
  try {
    Object.freeze(v);
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return v;
  }
  try {
    if (v instanceof Map) {
      for (const [k, val] of v.entries()) {
        deepFreeze(k);
        deepFreeze(val);
      }
    } else if (v instanceof Set) {
      for (const val of v.values()) deepFreeze(val);
    } else {
      // LA19b-230: бросающий getter ключа пропускается (safeProp).
      for (const k of Object.keys(v)) deepFreeze(safeProp(v, k));
    }
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
  }
  return v;
}

// ---------- 4. Канареечный rollout: ступени и условия остановки ----------
// Ступени stagingPercentage в latest.yml: процент ставится ДО подписи
// канала (подпись покрывает процент, П2). Бета-канал идёт впереди:
// бета-пользователи получают версию на 100% до первой ступени стабильной.
// Переход ступени — только по данным приёмника отчётов (кластеры) и
// счётчикам обновлений; решение считает эта чистая функция, человек
// (или CI) только применяет процент и переподписывает канал.
const ROLLOUT_STAGES = Object.freeze([1, 10, 50, 100]); // ПDO12-230
const ROLLOUT_MIN_HOURS = 24; // минимум наблюдения на ступени
const ROLLOUT_MIN_INSTALLS = 50; // минимум отчитавшихся установок
const ROLLOUT_CRASH_CLUSTER_STOP = 10; // новый краш-кластер: >=10 разных ПК
const ROLLOUT_UPDATE_ERROR_RATE_STOP = 0.05; // >5% попыток обновления с ошибкой
const ROLLOUT_UPDATE_MIN_ATTEMPTS = 20; // процент ошибок считаем от 20 попыток

// Счётчик приёмника: только конечное неотрицательное число, мусор —
// не ноль (№243: hold при нет/битых данных).
function validCount(v) {
  // AM03: счётчики установок/попыток целые; 50.5 — битые данные, не выборка.
  // CI31: safe-integer и разумный кап — 1e308 не счётчик установок.
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= 1e9;
}
function validHours(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e6;
}

function rolloutDecision(input) {
  // GW06-230: поля читаются один раз безопасно — бросающий геттер
  // входного объекта = отсутствующие данные (hold), а не бросок.
  const src = input && typeof input === 'object' ? input : {};
  const i = {
    currentPct: safeProp(src, 'currentPct'),
    newCrashClusterInstalls: safeProp(src, 'newCrashClusterInstalls'),
    updateAttempts: safeProp(src, 'updateAttempts'),
    updateErrors: safeProp(src, 'updateErrors'),
    hoursAtStage: safeProp(src, 'hoursAtStage'),
    reportingInstalls: safeProp(src, 'reportingInstalls'),
  };
  // П23CN234 (QC 04:51): пороговый сигнал остановки считается до
  // всех проверок несогласованности — битый знаменатель (установки,
  // попытки) и неизвестная ступень не понижают stop до hold, иначе
  // ручное скачивание проходит по версии с краш-кластером. Сигнал —
  // только валидные счётчики: мусорный краш/ошибки порогом не являются.
  const stopReasons234 = [];
  if (
    validCount(i.newCrashClusterInstalls) &&
    i.newCrashClusterInstalls >= ROLLOUT_CRASH_CLUSTER_STOP
  )
    stopReasons234.push(
      'новый краш-кластер на ' +
        i.newCrashClusterInstalls +
        ' ПК (порог ' +
        ROLLOUT_CRASH_CLUSTER_STOP +
        ')',
    );
  if (
    validCount(i.updateAttempts) &&
    validCount(i.updateErrors) &&
    i.updateAttempts >= ROLLOUT_UPDATE_MIN_ATTEMPTS &&
    i.updateErrors / i.updateAttempts > ROLLOUT_UPDATE_ERROR_RATE_STOP
  )
    stopReasons234.push(
      'ошибки обновления ' +
        i.updateErrors +
        '/' +
        i.updateAttempts +
        ' (> ' +
        Math.round(ROLLOUT_UPDATE_ERROR_RATE_STOP * 100) +
        '%)',
    );
  // CD-HB01: остановленный rollout (0%) — stop, как stagingPercentage: 0
  // в подписанном канале: ручная загрузка тоже блокируется (update-plan).
  if (i.currentPct === 0) {
    return {
      action: 'stop',
      currentPct: 0,
      nextPct: 0,
      reasons: ['rollout остановлен (0%): автоматический подъём запрещён, включение вручную'],
    };
  }
  // Мусорный/неизвестный процент не превращается в ступень 1: hold —
  // но достигнутый порог остановки и здесь stop с обеими причинами,
  // ступень неизвестна, поэтому откат в 0, а не на предыдущую ступень.
  if (!ROLLOUT_STAGES.includes(i.currentPct)) {
    const echoed = validCount(i.currentPct) ? Math.min(100, i.currentPct) : 0;
    const unknownReason =
      'неизвестный процент rollout: ступень не определена, данные проверить вручную';
    if (stopReasons234.length) {
      return {
        action: 'stop',
        currentPct: echoed,
        nextPct: 0,
        reasons: [...stopReasons234, unknownReason],
      };
    }
    return { action: 'hold', currentPct: echoed, nextPct: echoed, reasons: [unknownReason] };
  }
  const current = i.currentPct;
  const idx = ROLLOUT_STAGES.indexOf(current);
  const nextPct = idx < ROLLOUT_STAGES.length - 1 ? ROLLOUT_STAGES[idx + 1] : 100;
  // Битые данные = hold: по мусору нельзя ни расти, ни откатывать.
  const junk = [];
  // AM02: нет данных краш/обновлений — hold, не advance: отсутствие
  // телеметрии не доказательство здоровья ступени. На 100% решение уже
  // принято (done ниже), отсутствие данных скачивание не гейтит.
  if (i.newCrashClusterInstalls == null) {
    if (current < 100) junk.push('нет данных краш-кластера');
  } else if (!validCount(i.newCrashClusterInstalls)) {
    junk.push('битые данные краш-кластера');
  }
  const hasAttempts = i.updateAttempts != null;
  const hasErrors = i.updateErrors != null;
  if (!hasAttempts && !hasErrors && current < 100) {
    junk.push('нет данных обновлений: попытки и ошибки нужны парой');
  } else if (hasAttempts !== hasErrors) {
    junk.push('неполные данные обновлений: попытки и ошибки нужны парой');
  } else if (hasAttempts) {
    if (!validCount(i.updateAttempts) || !validCount(i.updateErrors)) {
      junk.push('битые данные обновлений');
    } else if (i.updateErrors > i.updateAttempts) {
      junk.push(
        'ошибок обновления больше, чем попыток (' + i.updateErrors + '/' + i.updateAttempts + ')',
      );
    }
  }
  // ПDO3-230: на 100% отсутствие часов/установок, как и краш/обновлений
  // (AM02), done не гейтит; присутствующие битые значения — по-прежнему hold.
  if (i.hoursAtStage == null) {
    if (current < 100) junk.push('нет данных времени на ступени');
  } else if (!validHours(i.hoursAtStage)) {
    junk.push('битые данные времени на ступени');
  }
  if (i.reportingInstalls == null) {
    if (current < 100) junk.push('нет данных отчитавшихся установок');
  } else if (!validCount(i.reportingInstalls)) {
    junk.push('битые данные отчитавшихся установок');
  }
  // JO10-230: физически невозможные соотношения — битые данные, не
  // advance: 1e6 попыток при 50 отчитавшихся установках (повторы
  // одной установки ограничены) и краш-кластер шире выборки.
  if (
    validCount(i.updateAttempts) &&
    validCount(i.reportingInstalls) &&
    i.reportingInstalls > 0 &&
    i.updateAttempts > i.reportingInstalls * 10
  ) {
    junk.push(
      'попыток обновления ' +
        i.updateAttempts +
        ' при ' +
        i.reportingInstalls +
        ' установках: данные несогласованы',
    );
  }
  if (
    validCount(i.newCrashClusterInstalls) &&
    validCount(i.reportingInstalls) &&
    i.newCrashClusterInstalls > i.reportingInstalls
  ) {
    junk.push('краш-кластер шире числа отчитавшихся установок: данные несогласованы');
  }
  // П23CN234: несогласованность при достигнутом пороге — stop с
  // обеими причинами поименно (краш 10 при 0 установок, ошибки 30/20).
  if (stopReasons234.length && junk.length) {
    return {
      action: 'stop',
      currentPct: current,
      nextPct: idx > 0 ? ROLLOUT_STAGES[idx - 1] : 0,
      reasons: [...stopReasons234, ...junk],
    };
  }
  if (junk.length) {
    return { action: 'hold', currentPct: current, nextPct: current, reasons: junk };
  }
  // Условия остановки сильнее всего: ступень не растёт, процент
  // возвращается на предыдущую ступень (или 0 — стоп для всех новых).
  // Причины — те же stopReasons234, посчитанные до проверок мусора.
  const reasons = stopReasons234.slice();
  const attempts = hasAttempts ? i.updateAttempts : 0;
  const errors = hasErrors ? i.updateErrors : 0;
  if (reasons.length) {
    return {
      action: 'stop',
      currentPct: current,
      nextPct: idx > 0 ? ROLLOUT_STAGES[idx - 1] : 0,
      reasons,
    };
  }
  if (current >= 100) return { action: 'done', currentPct: 100, nextPct: 100, reasons: [] };
  // GW05-230: выборки обновлений нет/мало (0/0, 1/0 при 100 установках)
  // — hold, не advance: отсутствие ошибок без попыток не доказательство.
  if (attempts < ROLLOUT_UPDATE_MIN_ATTEMPTS) {
    reasons.push(
      'малая выборка обновлений ' +
        errors +
        '/' +
        attempts +
        ': попыток меньше ' +
        ROLLOUT_UPDATE_MIN_ATTEMPTS +
        ' для вывода',
    );
  }
  const hours = i.hoursAtStage;
  const installs = i.reportingInstalls;
  if (hours < ROLLOUT_MIN_HOURS) {
    reasons.push('на ступени ' + hours + ' ч из ' + ROLLOUT_MIN_HOURS + ' ч наблюдения');
  }
  if (installs < ROLLOUT_MIN_INSTALLS) {
    reasons.push('отчиталось установок ' + installs + ' из ' + ROLLOUT_MIN_INSTALLS);
  }
  if (reasons.length) return { action: 'hold', currentPct: current, nextPct: current, reasons };
  return { action: 'advance', currentPct: current, nextPct, reasons: [] };
}

// Стоп канарейки привязан к версии и сроку: flags.json несёт
// rollout.version (остановленная версия) и rollout.expiresAt;
// сохранённое состояние клиент штампует fetchedAt (TTL как у кэша
// флагов, 7 дней). Стоп чужой версии, истёкший стоп и протухшее
// сохранённое состояние новую версию НЕ гейтят: авторитетная
// остановка версии — подписанный stagingPercentage в latest.yml,
// flags-стоп вторичен и не должен жить вечно при недоступном канале.
const ROLLOUT_STATE_TTL_MS = 7 * 24 * 3600 * 1000;
function rolloutDecisionForTarget(state, targetVersion, nowMs) {
  if (!state || typeof state !== 'object') return null;
  const now = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : Date.now();
  const ver = safeProp(state, 'version');
  const target = typeof targetVersion === 'string' ? targetVersion.trim() : '';
  // П23ST234 остановка без валидной версии и срока не гейтит ни одну
  // версию: непривязанный ноль из ручной правки flags.json не должен
  // останавливать все будущие версии бессрочно.
  if (safeProp(state, 'currentPct') === 0) {
    const verOk = typeof ver === 'string' && /^\d+\.\d+\.\d+$/.test(ver.trim());
    const expRaw = safeProp(state, 'expiresAt');
    const expMs = expRaw != null ? (strictChannelDateMs(expRaw) ?? NaN) : NaN;
    if (verOk && target && ver.trim() !== target) return null;
    if (verOk && (!Number.isFinite(expMs) || now > expMs)) return null;
    if (!verOk || !target)
      return {
        action: 'ignored',
        currentPct: 0,
        nextPct: 0,
        reasons: [
          'остановка развёртывания без валидной привязки (версия и срок обязательны) не применена поименно',
        ],
      };
  }
  if (
    typeof ver === 'string' &&
    /^\d+\.\d+\.\d+$/.test(ver.trim()) &&
    target &&
    ver.trim() !== target
  )
    return null;
  const expiresAt = safeProp(state, 'expiresAt');
  if (expiresAt != null) {
    // Несуществующая дата срока — битая (null), а не сдвинутая вперёд.
    const expMs = strictChannelDateMs(expiresAt) ?? NaN;
    if (!Number.isFinite(expMs) || now > expMs) return null;
  }
  const fetchedAt = safeProp(state, 'fetchedAt');
  if (fetchedAt != null) {
    const fetchedMs = strictChannelDateMs(fetchedAt) ?? NaN;
    if (
      !Number.isFinite(fetchedMs) ||
      now - fetchedMs < 0 ||
      now - fetchedMs > ROLLOUT_STATE_TTL_MS
    )
      return null;
  }
  return rolloutDecision(state);
}

// ---------- 5. Kill-switch флаги: реестр сырых/рискованных фич ----------
// Сырая фича по умолчанию ВЫКЛ, выпущенная ВКЛ, но флаг false убивает её без релиза.
// Офлайн — кэш или FLAG_DEFAULTS (сверяет тест); удаление — после 2 стабильных релизов.
const FEATURE_FLAG_REGISTRY = deepFreeze([
  {
    name: 'deltaUpdate',
    feature: 'дельта-обновления single-range',
    defaultOn: true,
    risk: 'битый установщик при ошибке сборки из кэша',
    removeAfter: '2 стабильных релиза с дельтой на реальных ПК',
  },
  {
    name: 'crashDumpUpload',
    feature: 'отправка краш-дампов',
    defaultOn: false,
    risk: 'приёмник дампов не задеплоен, сырая фича',
    removeAfter: 'приёмник задеплоен + 2 стабильных релиза',
  },
  {
    name: 'popupModel3d',
    feature: '3D-модель танка в попапе после боя',
    defaultOn: true,
    risk: 'GPU-нагрузка и краши рендера на слабых ПК',
    removeAfter: '2 стабильных релиза без краш-кластера попапа',
  },
  {
    name: 'widgetShape',
    feature: 'shape окна виджета (setShape)',
    defaultOn: false,
    risk: 'экспериментальный API: битые rect обрежут виджет',
    removeAfter: 'ПК-проверка + 2 релиза',
  },
  {
    name: 'aiAdvice',
    feature: 'сетевой ИИ-совет (шлюз)',
    defaultOn: true,
    risk: 'внешний шлюз: недоступность или мусор в ответе',
    removeAfter: '2 стабильных релиза без инцидентов шлюза',
  },
]);

// Safe mode после краш-лупа: сырые фичи молчат даже при включённом флаге.
const SAFE_MODE_DISABLED_FLAGS = Object.freeze([
  // LA20-230: после краш-лупа дельта-обновление молчит — битый
  // установщик из кэша не должен повторяться; полный установщик
  // через обычный канал остаётся доступен.
  'deltaUpdate',
  'crashDumpUpload',
  'popupModel3d',
  'aiAdvice',
  'widgetShape',
]); // ПDO12-230

// ---------- 6. Авто-откат: безопасный режим после краш-лупа ----------
// OTA вниз не умеет: автоматически — программный рендер, отключение
// сырых фич, проверка целостности и честный экран.
function safeModePlan(input) {
  const i = input && typeof input === 'object' ? input : {};
  // Только конечное число: строка/NaN/Infinity — мусор, а не краш-луп.
  // CW-D17: число boot'ов — целое >= 0; 3.5 — мусор store, не краш-луп.
  const rawBoots = safeProp(i, 'unstableBoots');
  const unstable =
    typeof rawBoots === 'number' && Number.isInteger(rawBoots) && rawBoots >= 0 ? rawBoots : 0;
  // EF13-230: sync-строка 'true' не остаётся молча неактивной;
  // FM15-230: регистр/пробелы ('TRUE', ' true ') — та же строка из синка.
  // unstableBoots строкой по-прежнему мусор (DE-230), не краш-луп.
  const rawAuto = safeProp(i, 'autoSafeMode');
  // LA21-230: sync-число >= 1 (1, 2, ...) и его строковая форма —
  // та же включённость, а не молча неактивный safe mode.
  const numericAuto =
    (typeof rawAuto === 'number' &&
      Number.isSafeInteger(rawAuto) &&
      rawAuto >= 1 &&
      rawAuto <= 1000000) ||
    (typeof rawAuto === 'string' &&
      /^\d{1,7}$/.test(rawAuto.trim()) &&
      Number(rawAuto.trim()) >= 1);
  const active =
    rawAuto === true ||
    numericAuto ||
    (typeof rawAuto === 'string' &&
      ['true', 'yes', 'on', 'y', 'да', 'вкл'].includes(rawAuto.trim().toLowerCase())) ||
    unstable >= 3;
  if (!active) return { active: false, actions: [], userText: '' };
  const actions = [
    'программный рендер вместо аппаратного ускорения',
    'сырые функции временно отключены: ' + SAFE_MODE_DISABLED_FLAGS.join(', '),
    'проверка целостности файлов запущена в фоне',
  ];
  return {
    active: true,
    actions,
    disabledFlags: SAFE_MODE_DISABLED_FLAGS.slice(),
    // GW10-230: ручное включение (без краш-лупа) не врёт о падениях.
    userText:
      (unstable >= 3
        ? 'Приложение несколько раз падало при запуске, поэтому включён безопасный режим: '
        : 'Включён безопасный режим: ') +
      actions.join('; ') +
      '. Статистика и настройки не пострадали. Если падения повторятся, переустановите ' +
      'приложение поверх — настройки сохранятся.',
  };
}

module.exports = Object.freeze({
  safeProp,
  deepFreeze,
  ROLLOUT_STAGES,
  ROLLOUT_MIN_HOURS,
  ROLLOUT_MIN_INSTALLS,
  ROLLOUT_CRASH_CLUSTER_STOP,
  ROLLOUT_UPDATE_ERROR_RATE_STOP,
  ROLLOUT_UPDATE_MIN_ATTEMPTS,
  rolloutDecision,
  rolloutDecisionForTarget,
  ROLLOUT_STATE_TTL_MS,
  FEATURE_FLAG_REGISTRY,
  SAFE_MODE_DISABLED_FLAGS,
  safeModePlan,
});
