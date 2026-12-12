// automation.js — пакет ПА 2.2.8: «автоматизация всех ответов, быстрый
// фикс проблем» (принцип пользователя 12 Dec 2026 07:10 CET). Чистый
// модуль без Electron: сигнатура ошибки для кластеризации на приёмнике,
// триаж инцидента (класс + честная причина + следующий шаг), ступени
// канареечного rollout с условиями остановки, реестр kill-switch флагов
// и известных инцидентов, план безопасного режима после краш-лупа и
// честные тексты самовосстановления. Всё тестируется обычным node
// (tools/automation.test.cjs). Секреты сюда не попадают: сигнатура
// строится поверх scrub/нормализации diagnostics.js.

const Diagnostics = require('./diagnostics.js');

// ---------- 1. Сигнатура ошибки (кластеризация) ----------
// Стабильна между повторами и ПК: тип + нормализованное сообщение
// (числа/кавычки/секреты убраны) + верхний фрейм без номеров строк +
// версия + экран. Версия в сигнатуре сознательно: всплеск одного
// кластера на новой версии — сигнал остановить rollout именно её, а не
// тонуть в истории старой. Экран — только из allowlist, не свободный
// текст (никаких ников/путей в сигнатуре).
const SIGNATURE_SCREENS = ['main', 'widget', 'popup', 'settings', 'diagnostics', 'unknown'];

function normalizeScreen(screen) {
  const s = String(screen || 'unknown').toLowerCase();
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
  const raw = [name, message, frame, version, screen].join('|');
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
// Классы фиксированы: сеть / ключ / API / целостность / краш /
// обновление / лицензия / неизвестно. Диагностика и баннеры показывают
// класс и шаг, а не сырой текст ошибки. Порядок правил важен:
// целостность и краш раньше сети (битый файл может выглядеть как
// fetch-fail), ключ раньше API (401 — не «сервер лёг»).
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
  const kind = String(i.kind || '').toLowerCase();
  const text = [i.name, i.message, i.code, i.detail, i.reason]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  const status = Number(i.statusCode || i.status || 0) || 0;
  let cls = 'unknown';
  if (
    kind === 'integrity' ||
    /checksum|manifest|целостност|corrupt|поврежд|integrity-failure|enoent.*\.(js|json|html)/.test(
      text,
    )
  ) {
    cls = 'integrity';
  } else if (
    kind === 'crash' ||
    /render-process-gone|child-process-gone|uncaught|unresponsive|gpu.*(crash|gone)|oom|белое окно/.test(
      text,
    )
  ) {
    cls = 'crash';
  } else if (
    kind === 'update' ||
    /updater|latest\.yml|stagingpercentage|установщик|обновлени|delta.*(download|update)/.test(text)
  ) {
    cls = 'update';
  } else if (
    kind === 'licence' ||
    kind === 'license' ||
    /license|licence|trial|пробн|bound_to_other|revoked.*key|ключ лицензии/.test(text)
  ) {
    cls = 'licence';
  } else if (
    kind === 'key' ||
    kind === 'auth' ||
    kind === 'bad-key' ||
    status === 401 ||
    status === 403 ||
    /invalid_application_id|application_id|ключ.*(невер|отозван|расклад)|раскладк/.test(text)
  ) {
    cls = 'key';
  } else if (
    kind === 'network' ||
    kind === 'no-network' ||
    kind === 'timeout' ||
    /enotfound|eai_again|econnrefused|econnreset|etimedout|epipe|socket hang up|timeout|err_network|enetunreach|ehostunreach|fetch failed|нет сети|нет интернета|сеть недоступна/.test(
      text,
    )
  ) {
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
  cache: 'integrity',
  'offline-assets': 'integrity',
  integrity: 'integrity',
  'update-channel': 'update',
  licence: 'licence',
  widget: 'crash',
  ui: 'unknown',
  layout: 'unknown',
  data: 'api',
  anomalies: 'api',
  'wg-fields': 'api',
};

// Триаж по результатам самодиагностики: только warn/fail, fail раньше
// warn, дубли классов схлопываются (один класс — одна строка с
// проверками). headline — главная проблема для баннера/экрана.
function triageDiagnostics(checks) {
  const list = (Array.isArray(checks) ? checks : []).filter(
    (c) => c && (c.status === 'fail' || c.status === 'warn'),
  );
  const byClass = new Map();
  for (const c of list) {
    let cls = CHECK_CLASS[c.id];
    if (!cls) cls = classifyIncident({ message: c.detail || '' }).class;
    if (c.id === 'wg-api') cls = classifyIncident({ message: c.detail || '' }).class;
    if (cls === 'unknown' && c.id === 'wg-api') cls = 'api';
    const prev = byClass.get(cls);
    const entry = prev || {
      ...classifyIncident({ kind: cls === 'unknown' ? '' : cls }),
      class: cls,
      status: c.status,
      checks: [],
    };
    if (c.status === 'fail') entry.status = 'fail';
    entry.checks.push(c.id);
    byClass.set(cls, entry);
  }
  const incidents = [...byClass.values()].sort((a, b) =>
    a.status === b.status ? 0 : a.status === 'fail' ? -1 : 1,
  );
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

function rolloutDecision(input) {
  const i = input || {};
  const current = ROLLOUT_STAGES.includes(i.currentPct) ? i.currentPct : 1;
  const idx = ROLLOUT_STAGES.indexOf(current);
  const nextPct = idx < ROLLOUT_STAGES.length - 1 ? ROLLOUT_STAGES[idx + 1] : 100;
  const reasons = [];
  // Условия остановки сильнее всего: ступень не растёт, процент
  // возвращается на предыдущую ступень (или 0 — стоп для всех новых).
  const crashInstalls = Number(i.newCrashClusterInstalls) || 0;
  if (crashInstalls >= ROLLOUT_CRASH_CLUSTER_STOP) {
    reasons.push(
      'новый краш-кластер на ' + crashInstalls + ' ПК (порог ' + ROLLOUT_CRASH_CLUSTER_STOP + ')',
    );
  }
  const attempts = Number(i.updateAttempts) || 0;
  const errors = Number(i.updateErrors) || 0;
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
  const hours = Number(i.hoursAtStage) || 0;
  const installs = Number(i.reportingInstalls) || 0;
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
// Правило: каждая сырая или рискованная фича — за флагом flags.json.
// Сырая (ещё не доказана на реальных ПК) по умолчанию ВЫКЛ; выпущенная
// по умолчанию ВКЛ, но флаг false убивает её без релиза. Офлайн — кэш
// флагов, нет кэша — defaults из stability.js FLAG_DEFAULTS (реестр и
// defaults сверяет тест). Флаг удаляется после двух стабильных
// релизов без срабатывания kill-switch: сначала флаг из flags.json
// канала, следующим релизом — код проверки и строка реестра.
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
    name: 'aiAdvice',
    feature: 'сетевой ИИ-совет (шлюз)',
    defaultOn: true,
    risk: 'внешний шлюз: недоступность или мусор в ответе',
    removeAfter: '2 стабильных релиза без инцидентов шлюза',
  },
];

// В безопасном режиме после краш-лупа сырые/тяжёлые фичи молчат даже
// при включённом флаге: сначала стабильный запуск, потом красота.
const SAFE_MODE_DISABLED_FLAGS = ['crashDumpUpload', 'popupModel3d', 'aiAdvice'];

// ---------- 6. Авто-откат: безопасный режим после краш-лупа ----------
// OTA вниз не умеет: честный откат версии — только переустановка поверх
// предыдущим установщиком вручную. Автоматически приложение делает
// другое: программный рендер (boot-маркер stability.js), отключение
// сырых фич, проверка целостности и честный экран, что случилось.
function safeModePlan(input) {
  const i = input || {};
  const unstable = Number(i.unstableBoots) || 0;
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
  return RECOVERY_TEXT[code] || '';
}

// Авто-ответ при известной проблеме с данными: статус + свежесть, а не
// сырая ошибка. lastGoodAt — epoch ms последних хороших данных.
function dataStatusText(input) {
  const i = input || {};
  const incident = i.incident || classifyIncident(i);
  let freshness = 'сохранённых данных пока нет';
  if (i.lastGoodAt) {
    const d = new Date(i.lastGoodAt);
    if (!Number.isNaN(d.getTime())) {
      freshness =
        'данные на ' +
        String(d.getHours()).padStart(2, '0') +
        ':' +
        String(d.getMinutes()).padStart(2, '0');
    }
  }
  return incident.title + ' — ' + freshness + '. ' + incident.nextStep;
}

// ---------- 3. Реестр известных инцидентов ----------
// Каждый класс инцидента, который уже стоил релиза или доверия, имеет
// автоматический тест-сторож. Тест реестра (automation.test.cjs)
// проверяет, что файл и маркер сторожа существуют: удалить тест
// молча нельзя — реестр упадёт. Новый инцидент = строка здесь +
// сторож в том же пакете, что и фикс.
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
