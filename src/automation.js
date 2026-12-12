// automation.js — ПА 2.2.8 + ПА2 2.2.9: «автоматизация всех ответов,
// быстрый фикс проблем». Чистый модуль без Electron: сигнатура ошибки,
// триаж инцидента, канареечный rollout, kill-switch флаги, безопасный
// режим, честные тексты самовосстановления. Тесты: tools/automation.test.cjs.
// Секреты сюда не попадают (scrub — diagnostics.js).
const Diagnostics = require('./diagnostics.js');
// ---------- 1. Сигнатура ошибки (кластеризация) ----------
// Тип + нормализованное сообщение + верхний фрейм + версия + экран
// (экран только из allowlist, никаких ников/путей в сигнатуре).
const SIGNATURE_SCREENS = ['main', 'widget', 'popup', 'settings', 'diagnostics', 'unknown'];
function normalizeScreen(screen) {
  const s = String(screen || 'unknown')
    .trim()
    .toLowerCase();
  return SIGNATURE_SCREENS.includes(s) ? s : 'unknown';
}
function errorSignature(err, opts) {
  const o = opts || {};
  const e = err || {};
  const name = String(e.name || 'Error').slice(0, 120);
  const message = Diagnostics.normalizeErrorMessage(e.message || String(err || ''), o.liveSecrets);
  const frame = Diagnostics.topStackFrame(e.stack || '', o.liveSecrets);
  const version = String(o.version || '').slice(0, 32);
  const screen = normalizeScreen(o.screen);
  // AM13: JSON-массив вместо join('|'): 'a|b'+'c' и 'a'+'b|c' не склеиваются.
  const raw = JSON.stringify([name, message, frame, version, screen]);
  return Diagnostics.sha256Hex(raw).slice(0, 16);
}
// Сигнатура и класс уезжают суффиксом в существующее поле message:
// схема приёмника строгая, а старый (уже задеплоенный) приёмник новый
// суффикс просто хранит текстом — отчёты не теряются до деплоя нового.
// Новый приёмник парсит суффикс и кластеризует (error-reports/worker.js).
function signatureSuffix(signature, incidentClass) {
  const sig = /^[0-9a-f]{16}$/.test(String(signature || '')) ? signature : '';
  if (!sig) return '';
  const cls = INCIDENT_CLASSES.includes(incidentClass) ? incidentClass : 'unknown';
  return ' [сигнатура: ' + sig + '; класс: ' + cls + ']';
}
// ---------- 2. Триаж: класс инцидента + причина + следующий шаг ----------
// Порядок правил важен: целостность и краш раньше сети, ключ раньше API.
const INCIDENT_CLASSES = [
  'network',
  'key',
  'api',
  'integrity',
  'crash',
  'update',
  'licence',
  'unknown',
];
const INCIDENT_TEXT = {
  network: {
    title: 'Нет связи',
    cause: 'Запрос не дошёл до сервера: интернет, DNS или сервер недоступен.',
    nextStep: 'Проверьте интернет. Приложение само повторит запрос и покажет сохранённые данные.',
    autoAction: 'автоповтор с задержкой, показаны сохранённые данные',
  },
  key: {
    title: 'Проблема с ключом',
    cause: 'Сервер отклонил ключ: неверный, отозван или набран не в той раскладке.',
    nextStep: 'Проверьте ключ в Настройки → Ключи. Раскладку приложение исправляет само.',
    autoAction: 'проверка раскладки и формата ключа локально, без сервера',
  },
  api: {
    title: 'Сервер статистики ответил ошибкой',
    cause: 'Сервер статистики вернул ошибку или непонятный ответ.',
    nextStep: 'Ничего делать не нужно: приложение повторит запрос само.',
    autoAction: 'автоповтор, лимит запросов уважается',
  },
  integrity: {
    title: 'Файлы приложения повреждены',
    cause: 'Файл приложения не сошёлся с подписанным списком: битая установка или диск.',
    nextStep: 'Нажмите «Проверить целостность» в диагностике — приложение докачает битые файлы.',
    autoAction: 'проверка целостности и докачка только битых файлов',
  },
  crash: {
    title: 'Окно приложения упало',
    cause: 'Сбой окна или графического драйвера.',
    nextStep: 'Приложение само перезагрузит окно; при серии падений включит программный рендер.',
    autoAction: 'автоперезагрузка окна с лимитом, безопасный режим графики при серии',
  },
  update: {
    title: 'Проблема с обновлением',
    cause: 'Канал обновлений или установщик не завершили работу.',
    nextStep: 'Проверьте интернет и нажмите «Проверить обновления» ещё раз.',
    autoAction: 'откат загрузки на полную, повторная проверка канала',
  },
  licence: {
    title: 'Лицензия или пробный период',
    cause: 'Пробный период закончился или ключ лицензии не принят на этом ПК.',
    nextStep: 'Активируйте приложение ключом в Настройки → Лицензия.',
    autoAction: 'честный статус лицензии без блокировки статистики',
  },
  unknown: {
    title: 'Неизвестная ошибка',
    cause: 'Причину определить автоматически не удалось.',
    nextStep: 'Откройте Настройки → Диагностика: там проверка и форма отчёта.',
    autoAction: 'отчёт разработчику (если отправка включена), приложение продолжает работу',
  },
};
function classifyIncident(input) {
  const i = input || {};
  const kind = String(i.kind || '')
    .trim()
    .toLowerCase();
  // AM12: текст режется до регулярок — 80k символов с [\s\S]* давали
  // квадратичный зависон; маркеры ошибки живут в начале сообщения.
  const text = [i.name, i.message, i.code, i.detail, i.reason]
    .filter(Boolean)
    .map((v) => String(v).slice(0, 2048))
    .join(' ')
    .slice(0, 4096)
    .toLowerCase();
  const status = Number(i.statusCode || i.status || 0) || 0;
  // Сетевой маркер — до слабого правила обновления (ПА2).
  const networkMarker =
    /enotfound|eai_again|econnrefused|econnreset|etimedout|epipe|socket hang up|timeout|err_network|enetunreach|ehostunreach|fetch failed|нет сети|нет интернета|сеть недоступна/.test(
      text,
    );
  // «Обновление статистики» — не обновление приложения (ПА2).
  const statsRefresh = /обновлени[еяю]?\s+(статистик|данных|сесси)/.test(text);
  const updateMarker =
    /updater|latest\.yml|stagingpercentage|установщик|delta.*(download|update)/.test(text) ||
    (/обновлени/.test(text) && !statsRefresh && !networkMarker);
  let cls = 'unknown';
  if (
    kind === 'integrity' ||
    // Только сильные маркеры: cache corrupted — не целостность;
    // ENOENT+расширение могут быть на разных строках ([\s\S]).
    /checksum|manifest|целостност|integrity-failure|enoent[\s\S]*\.(js|json|html)\b|файл[\s\S]*поврежд|поврежд[\s\S]*файл/.test(
      text,
    )
  ) {
    cls = 'integrity';
  } else if (
    kind === 'crash' ||
    // \boom\b: zoom/room — не нехватка памяти.
    /render-process-gone|child-process-gone|uncaught|unresponsive|gpu.*(crash|gone)|\boom\b|out of memory|белое окно|(окно|виджет)[\s\S]*(упал|падал)/.test(
      text,
    )
  ) {
    cls = 'crash';
  } else if (kind === 'update' || updateMarker) {
    cls = 'update';
  } else if (
    kind === 'licence' ||
    kind === 'license' ||
    // «Пробный бой» — не лицензия, нужен период/истечение.
    /licen[cs]e|bound_to_other|ключ лицензии|пробн[а-я]*\s+(период|срок)|пробн[а-я]*[\s\S]*(закончил|ист[её]к|заверш)|trial\s+(expired|period|ended)|revoked.*key/.test(
      text,
    )
  ) {
    cls = 'licence';
  } else if (
    kind === 'key' ||
    kind === 'auth' ||
    kind === 'bad-key' ||
    status === 401 ||
    // 403 сам по себе — не ключ, нужен контекст ключа/WG.
    /invalid_application_id|application_id|ключ.*(невер|отозван|расклад|отклон|запрещ|forbidden|403)|(forbidden|403).*ключ|(wargaming|api\.wotblitz)[\s\S]*(403|forbidden)|(403|forbidden)[\s\S]*(wargaming|api\.wotblitz)|раскладк/.test(
      text,
    )
  ) {
    cls = 'key';
  } else if (kind === 'network' || kind === 'no-network' || kind === 'timeout' || networkMarker) {
    cls = 'network';
  } else if (
    kind === 'api' ||
    kind === 'server' ||
    kind === 'rate-limit' ||
    kind === 'parse' ||
    kind === 'not-found' ||
    status === 429 ||
    status >= 400 ||
    /request_limit|method_not_found|не json|api вернул|сервер.*(ответил|недоступен)/.test(text)
  ) {
    cls = 'api';
  }
  const t = INCIDENT_TEXT[cls];
  return {
    class: cls,
    title: t.title,
    cause: t.cause,
    nextStep: t.nextStep,
    autoAction: t.autoAction,
    userText: t.title + '. ' + t.nextStep,
  };
}
// Проверка диагностики -> класс инцидента. wg-api уточняется по detail
// (ключ против сети против API), остальные — по id проверки.
const CHECK_CLASS = {
  internet: 'network',
  snapshots: 'network',
  cache: 'unknown', // кэш — не целостность, уточняется по detail
  'offline-assets': 'integrity',
  integrity: 'integrity',
  'update-channel': 'update',
  licence: 'licence',
  widget: 'unknown', // скрыт/не отвечает — ещё не краш, уточняется по detail
  ui: 'unknown',
  layout: 'unknown',
  data: 'api',
  anomalies: 'api',
  'wg-fields': 'api',
};
// Тяжесть класса для headline (ПА2): порядок проверок не решает.
const CLASS_SEVERITY = {
  integrity: 0,
  crash: 1,
  key: 2,
  licence: 3,
  update: 4,
  network: 5,
  api: 6,
  unknown: 7,
};

// Триаж по результатам самодиагностики: только warn/fail, fail раньше
// warn, дубли классов схлопываются (один класс — одна строка с
// проверками). headline — главная проблема для баннера/экрана.
function triageDiagnostics(checks) {
  const raw = (Array.isArray(checks) ? checks : []).filter(
    (c) => c && typeof c.id === 'string' && c.id && (c.status === 'fail' || c.status === 'warn'),
  );
  // Дубли id схлопываются до группировки, побеждает худший статус.
  const byId = new Map();
  for (const c of raw) {
    const prev = byId.get(c.id);
    if (!prev || (prev.status === 'warn' && c.status === 'fail')) byId.set(c.id, c);
  }
  const byClass = new Map();
  for (const c of byId.values()) {
    // AM05: id='toString'/'constructor' — не класс из прототипа Object.
    let cls = Object.hasOwn(CHECK_CLASS, c.id) ? CHECK_CLASS[c.id] : undefined;
    // wg-api и unknown-проверки уточняются по detail.
    if (!cls || cls === 'unknown' || c.id === 'wg-api') {
      cls = classifyIncident({ message: c.detail || '' }).class;
    }
    if (cls === 'unknown' && c.id === 'wg-api') cls = 'api';
    const prev = byClass.get(cls);
    const entry = prev || {
      ...classifyIncident({ kind: cls === 'unknown' ? '' : cls }),
      class: cls,
      status: c.status,
      checks: [],
    };
    if (c.status === 'fail') entry.status = 'fail';
    if (!entry.checks.includes(c.id)) entry.checks.push(c.id);
    byClass.set(cls, entry);
  }
  const incidents = [...byClass.values()].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'fail' ? -1 : 1;
    return (CLASS_SEVERITY[a.class] ?? 99) - (CLASS_SEVERITY[b.class] ?? 99);
  });
  return {
    ok: incidents.length === 0,
    incidents,
    headline: incidents.length ? incidents[0].userText : 'Самодиагностика: всё хорошо.',
  };
}

// ---------- 4. Канареечный rollout: ступени и условия остановки ----------
// Ступени stagingPercentage в latest.yml: процент ставится ДО подписи
// канала (подпись покрывает процент, П2). Бета-канал идёт впереди:
// бета-пользователи получают версию на 100% до первой ступени стабильной.
// Переход ступени — только по данным приёмника отчётов (кластеры) и
// счётчикам обновлений; решение считает эта чистая функция, человек
// (или CI) только применяет процент и переподписывает канал.
const ROLLOUT_STAGES = [1, 10, 50, 100];
const ROLLOUT_MIN_HOURS = 24; // минимум наблюдения на ступени
const ROLLOUT_MIN_INSTALLS = 50; // минимум отчитавшихся установок
const ROLLOUT_CRASH_CLUSTER_STOP = 10; // новый краш-кластер: >=10 разных ПК
const ROLLOUT_UPDATE_ERROR_RATE_STOP = 0.05; // >5% попыток обновления с ошибкой
const ROLLOUT_UPDATE_MIN_ATTEMPTS = 20; // процент ошибок считаем от 20 попыток

// Счётчик приёмника: только конечное неотрицательное число, мусор —
// не ноль (№243: hold при нет/битых данных).
function validCount(v) {
  // AM03: счётчики установок/попыток целые; 50.5 — битые данные, не выборка.
  return typeof v === 'number' && Number.isInteger(v) && v >= 0;
}
function validHours(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

function rolloutDecision(input) {
  const i = input || {};
  // Остановленный rollout (0%) сам не воскресает, включение вручную.
  if (i.currentPct === 0) {
    return {
      action: 'hold',
      currentPct: 0,
      nextPct: 0,
      reasons: ['rollout остановлен (0%): автоматический подъём запрещён, включение вручную'],
    };
  }
  // Мусорный/неизвестный процент не превращается в ступень 1: hold.
  if (!ROLLOUT_STAGES.includes(i.currentPct)) {
    const echoed = validCount(i.currentPct) ? Math.min(100, i.currentPct) : 0;
    return {
      action: 'hold',
      currentPct: echoed,
      nextPct: echoed,
      reasons: ['неизвестный процент rollout: ступень не определена, данные проверить вручную'],
    };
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
  if (!validHours(i.hoursAtStage)) junk.push('битые данные времени на ступени');
  if (!validCount(i.reportingInstalls)) junk.push('битые данные отчитавшихся установок');
  if (junk.length) {
    return { action: 'hold', currentPct: current, nextPct: current, reasons: junk };
  }
  const reasons = [];
  // Условия остановки сильнее всего: ступень не растёт, процент
  // возвращается на предыдущую ступень (или 0 — стоп для всех новых).
  const crashInstalls = i.newCrashClusterInstalls || 0;
  if (crashInstalls >= ROLLOUT_CRASH_CLUSTER_STOP) {
    reasons.push(
      'новый краш-кластер на ' + crashInstalls + ' ПК (порог ' + ROLLOUT_CRASH_CLUSTER_STOP + ')',
    );
  }
  const attempts = hasAttempts ? i.updateAttempts : 0;
  const errors = hasErrors ? i.updateErrors : 0;
  if (
    attempts >= ROLLOUT_UPDATE_MIN_ATTEMPTS &&
    errors / attempts > ROLLOUT_UPDATE_ERROR_RATE_STOP
  ) {
    reasons.push(
      'ошибки обновления ' +
        errors +
        '/' +
        attempts +
        ' (> ' +
        Math.round(ROLLOUT_UPDATE_ERROR_RATE_STOP * 100) +
        '%)',
    );
  }
  if (reasons.length) {
    return {
      action: 'stop',
      currentPct: current,
      nextPct: idx > 0 ? ROLLOUT_STAGES[idx - 1] : 0,
      reasons,
    };
  }
  if (current >= 100) return { action: 'done', currentPct: 100, nextPct: 100, reasons: [] };
  // Малая выборка с ошибками (19/19) — hold, не advance (№243).
  if (attempts > 0 && attempts < ROLLOUT_UPDATE_MIN_ATTEMPTS && errors > 0) {
    reasons.push(
      'малая выборка обновлений ' +
        errors +
        '/' +
        attempts +
        ': ошибок есть, попыток меньше ' +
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

// ---------- 5. Kill-switch флаги: реестр сырых/рискованных фич ----------
// Сырая фича по умолчанию ВЫКЛ, выпущенная ВКЛ, но флаг false убивает её без релиза.
// Офлайн — кэш или FLAG_DEFAULTS (сверяет тест); удаление — после 2 стабильных релизов.
const FEATURE_FLAG_REGISTRY = [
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
];

// Safe mode после краш-лупа: сырые фичи молчат даже при включённом флаге.
const SAFE_MODE_DISABLED_FLAGS = ['crashDumpUpload', 'popupModel3d', 'aiAdvice', 'widgetShape'];

// ---------- 6. Авто-откат: безопасный режим после краш-лупа ----------
// OTA вниз не умеет: автоматически — программный рендер, отключение
// сырых фич, проверка целостности и честный экран.
function safeModePlan(input) {
  const i = input || {};
  // Только конечное число: строка/NaN/Infinity — мусор, а не краш-луп.
  const unstable =
    typeof i.unstableBoots === 'number' && Number.isFinite(i.unstableBoots) ? i.unstableBoots : 0;
  const active = i.autoSafeMode === true || unstable >= 3;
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
    userText:
      'Приложение несколько раз падало при запуске, поэтому включён безопасный режим: ' +
      actions.join('; ') +
      '. Статистика и настройки не пострадали. Если падения повторятся, переустановите ' +
      'приложение поверх — настройки сохранятся.',
  };
}

// ---------- 7/8. Самовосстановление: честные записи для пользователя ----------
// Каждое самовосстановление называет, что было бито и что сделано,
// вместо тишины. Тексты короткие, без сырых ошибок и путей.
const RECOVERY_TEXT = {
  'store-bak': 'Файл настроек был повреждён — восстановили из резервной копии.',
  'store-defaults':
    'Файл настроек и его копия были повреждены — начали с чистых настроек, битый файл сохранён рядом для разбора.',
  'flags-reset': 'Кэш флагов функций был повреждён — сбросили, действуют безопасные значения.',
  'crash-marker-reset': 'Служебный маркер запусков был повреждён — сбросили.',
  'queue-reset': 'Очередь отчётов была повреждена — сбросили, приложение работает дальше.',
  'key-layout-fixed': 'Ключ был набран в русской раскладке — исправили автоматически.',
};

function recoveryNotice(code) {
  // AM04: 'toString'/'constructor' — не текст из прототипа Object.
  return typeof code === 'string' && Object.hasOwn(RECOVERY_TEXT, code) ? RECOVERY_TEXT[code] : '';
}

// Авто-ответ при известной проблеме с данными: статус + свежесть, а не
// сырая ошибка. lastGoodAt — epoch ms последних хороших данных.
function dataStatusText(input) {
  const i = input || {};
  // Мусорный incident ({}) не печатает undefined (ПА2).
  const given = i.incident && typeof i.incident === 'object' ? i.incident : null;
  const cls = given && INCIDENT_CLASSES.includes(given.class) ? given.class : null;
  const base = cls ? INCIDENT_TEXT[cls] : classifyIncident(i);
  // AM14: чужой title/nextStep не вносит перевод строки (подделка второй
  // строки статуса) и не раздувает текст без предела.
  const oneLine = (v) =>
    v
      .replace(/[\p{Cc}\u2028\u2029]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200);
  const title =
    given && typeof given.title === 'string' && given.title.trim()
      ? oneLine(given.title)
      : base.title;
  const nextStep =
    given && typeof given.nextStep === 'string' && given.nextStep.trim()
      ? oneLine(given.nextStep)
      : base.nextStep;
  let freshness = 'сохранённых данных пока нет';
  const lastGoodAt =
    typeof i.lastGoodAt === 'number' && Number.isFinite(i.lastGoodAt) && i.lastGoodAt > 0
      ? i.lastGoodAt
      : null;
  if (lastGoodAt !== null) {
    const now = typeof i.nowMs === 'number' && Number.isFinite(i.nowMs) ? i.nowMs : Date.now();
    // Будущее время не выдаём за свежесть (минута допуска на часы).
    if (lastGoodAt > now + 60000) {
      freshness = 'время сохранённых данных некорректно (в будущем), свежесть неизвестна';
    } else {
      const d = new Date(lastGoodAt);
      const timeText =
        String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
      // ПЛОК4-230: данные не сегодняшние — с датой, иначе «данные на
      // 16:58» 26-часовой давности выглядит как сегодня.
      const sameDay = d.toDateString() === new Date(now).toDateString();
      freshness =
        'данные на ' +
        (sameDay
          ? timeText
          : String(d.getDate()).padStart(2, '0') +
            '.' +
            String(d.getMonth() + 1).padStart(2, '0') +
            ' ' +
            timeText);
    }
  }
  return title + ' — ' + freshness + '. ' + nextStep;
}

// ---------- 3. Реестр известных инцидентов ----------
// У каждого инцидента — тест-сторож (файл+маркер сверяет тест реестра):
// удалить сторож молча нельзя. Новый инцидент = строка + сторож.
const KNOWN_INCIDENTS = [
  {
    id: 'pack-missing-module-226',
    title: '2.2.6: diagnostics.js не попал в build.files — установщик падал при запуске',
    guardFile: 'tools/pack5b.test.cjs',
    guardMarker: 'pack-completeness',
  },
  {
    id: 'game-detect-self-match',
    title: '2.2.7 дым: game-detect матчил собственный Blitz Stats.exe по подстроке blitz',
    guardFile: 'tools/game-detect.test.cjs',
    guardMarker: 'собственный процесс — не игра',
  },
  {
    id: 'widget-row-overflow',
    title: 'Виджет: строка статистики переполняла ширину, текст обрезался',
    guardFile: 'tools/widget-layout.test.cjs',
    guardMarker: 'widget-layout',
  },
  {
    id: 'migration-widget-show-tank',
    title: 'Миграция каждый запуск сбрасывала widgetShowTank — вид «Сессия по танкам» скрыт у всех',
    guardFile: 'tools/automation.test.cjs',
    guardMarker: 'widgetShowTankRepaired226',
  },
  {
    id: 'fetch-hang',
    title: 'fetch без общего дедлайна вис навсегда — автообновление мертво до перезапуска',
    guardFile: 'tools/net-fetch.test.cjs',
    guardMarker: 'net-fetch',
  },
  {
    id: 'store-corruption',
    title: 'Порча store.json: checksum + .bak + карантин вместо тихой потери настроек',
    guardFile: 'tools/automation.test.cjs',
    guardMarker: 'store-corruption',
  },
  {
    id: 'key-russian-layout',
    title: 'Ключ, набранный в русской раскладке, отклонялся как неверный',
    guardFile: 'tools/key-layout.test.cjs',
    guardMarker: 'key-layout',
  },
  {
    id: 'wg-base-recursion',
    title: '2.2.8 мега-аудит: wgBase() бесконечно вызывал сам себя вне тестового режима',
    guardFile: 'tools/automation.test.cjs',
    guardMarker: 'wgBase обычный режим',
  },
  {
    id: 'achievements-revoked',
    title: 'Отзыв/сброс счётчиков сервером ронял карьеру и достижения вниз',
    guardFile: 'tools/career-floor.test.cjs',
    guardMarker: 'пол только растёт',
  },
];

module.exports = {
  SIGNATURE_SCREENS,
  normalizeScreen,
  errorSignature,
  signatureSuffix,
  INCIDENT_CLASSES,
  INCIDENT_TEXT,
  classifyIncident,
  CHECK_CLASS,
  CLASS_SEVERITY,
  triageDiagnostics,
  ROLLOUT_STAGES,
  ROLLOUT_MIN_HOURS,
  ROLLOUT_MIN_INSTALLS,
  ROLLOUT_CRASH_CLUSTER_STOP,
  ROLLOUT_UPDATE_ERROR_RATE_STOP,
  ROLLOUT_UPDATE_MIN_ATTEMPTS,
  rolloutDecision,
  FEATURE_FLAG_REGISTRY,
  SAFE_MODE_DISABLED_FLAGS,
  safeModePlan,
  RECOVERY_TEXT,
  recoveryNotice,
  dataStatusText,
  KNOWN_INCIDENTS,
};
