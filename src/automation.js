// automation.js — ПА 2.2.8 + ПА2 2.2.9: «автоматизация всех ответов,
// Секреты сюда не попадают (scrub — diagnostics.js).
const Diagnostics = require('./diagnostics.js');
const {
  safeProp,
  deepFreeze,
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
} = require('./automation-release.js'); // распил порция 11: §4–6 + safeProp/deepFreeze
// HM22/HM23-230: эхо чужого title/id — через scrub: 'token X' и
// 'token-X' не несут секрет в статус/лог (Diagnostics ловит только :=).
function scrubLabeled(text) {
  return String(text)
    .replace(
      /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
      '$1=[скрыто]',
    ) // DH0814D16-ZD01 групповой ключ после подписи целиком, хвост групп не остаётся
    .replace(
      /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
      '[скрыто: ключ]',
    ) // DH0814D16-ZD01 голый групповой ключ целиком, паритет поверхностей
    .replace(
      /\b(?!(?:author|token[_-]?count|hotkey)[\s\-_:=]+)([A-Za-z0-9_-]{0,64}(?:token|api[-_]?key|secret|password|passwd|pwd|authorization|bearer|application[-_]?id|licen[cs]e[-_]?key|auth|session|cookie|jwt|key)[A-Za-z0-9_-]{0,64})([\s\-_:=]+)([^\s"',;&}]+)/gi, // KX07-230: префиксные ключи
      '$1$2[скрыто]',
    );
}
function scrubEcho(text) {
  return Diagnostics.scrubText(scrubLabeled(text));
}
// ---------- 1. Сигнатура ошибки (кластеризация) ----------
// Тип + нормализованное сообщение + верхний фрейм + версия + экран
const SIGNATURE_SCREENS = Object.freeze([
  'main',
  'widget',
  'popup',
  'settings',
  'diagnostics',
  'unknown',
]); // ПDO12-230
function normalizeScreen(screen) {
  const s = (typeof screen === 'string' ? screen : 'unknown').trim().toLowerCase();
  return SIGNATURE_SCREENS.includes(s) ? s : 'unknown';
}
function errorSignature(err, opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const e = err && typeof err === 'object' ? err : {};
  // GJ15: бросающий геттер полей — отсутствующее поле.
  const liveSecrets = safeProp(o, 'liveSecrets');
  const str = (v, fb) => (typeof v === 'string' && v ? v : fb);
  const name = str(safeProp(e, 'name'), 'Error').slice(0, 120);
  const message = Diagnostics.normalizeErrorMessage(
    str(safeProp(e, 'message'), typeof err === 'string' ? err : ''),
    liveSecrets,
  );
  const frame = Diagnostics.topStackFrame(str(safeProp(e, 'stack'), ''), liveSecrets);
  const version = str(safeProp(o, 'version'), '').slice(0, 32);
  const screen = normalizeScreen(safeProp(o, 'screen'));
  // AM13: JSON-массив вместо join('|'): 'a|b'+'c' и 'a'+'b|c' не склеиваются.
  const raw = JSON.stringify([name, message, frame, version, screen]);
  return Diagnostics.sha256Hex(raw).slice(0, 16);
}
// Сигнатура и класс уезжают суффиксом в существующее поле message:
function signatureSuffix(signature, incidentClass) {
  // GW07-230: подпись — только строка; String(Object.create(null)) бросает.
  const sig = typeof signature === 'string' && /^[0-9a-f]{16}$/.test(signature) ? signature : '';
  if (!sig) return '';
  const cls = INCIDENT_CLASSES.includes(incidentClass) ? incidentClass : 'unknown';
  return ' [сигнатура: ' + sig + '; класс: ' + cls + ']';
}
// ---------- 2. Триаж: класс инцидента + причина + следующий шаг ----------
// Порядок правил важен: целостность и краш раньше сети, ключ раньше API.
const INCIDENT_CLASSES = Object.freeze([
  'network',
  'key',
  'api',
  'integrity',
  'crash',
  'update',
  'licence',
  'unknown',
]); // ПDO12-230
const INCIDENT_TEXT = deepFreeze({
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
});
function classifyIncident(input) {
  const i = input && typeof input === 'object' ? input : {};
  const rawKind = safeProp(i, 'kind');
  const kind = (typeof rawKind === 'string' ? rawKind : '').trim().toLowerCase();
  // AM12: текст режется до регулярок — 80k символов с [\s\S]* давали
  // EF12-230: String(Object.create(null)) бросает — в классификацию
  const text = ['name', 'message', 'code', 'detail', 'reason']
    .map((k) => safeProp(i, k))
    .filter((v) => typeof v === 'string' || typeof v === 'number')
    .map((v) => String(v).slice(0, 2048))
    .join(' ')
    .slice(0, 4096)
    .toLowerCase();
  // CW-D16: статус — только целый number 100..599; '401' и 401.9 —
  // GW08-230: битый statusCode ('401' строкой) не блокирует валидный
  const validStatus = (v) =>
    typeof v === 'number' && Number.isInteger(v) && v >= 100 && v <= 599 ? v : 0;
  const status = validStatus(safeProp(i, 'statusCode')) || validStatus(safeProp(i, 'status'));
  // Сетевой маркер — до слабого правила обновления (ПА2).
  const networkMarker =
    /enotfound|eai_again|econnrefused|econnreset|etimedout|epipe|socket hang up|timeouts?(?![a-z0-9])|err_network|enetunreach|ehostunreach|fetch failed|нет сети|нет интернета|сеть недоступна/.test(
      text,
    );
  // FM16-230: явный сетевой код (ENOTFOUND и т.п.) главнее статуса 401:
  const strongNetworkMarker =
    /enotfound|eai_again|econnrefused|econnreset|etimedout|enetunreach|ehostunreach|err_network|socket hang up|fetch failed/.test(
      text,
    );
  // «Обновление статистики» — не обновление приложения (ПА2).
  const statsRefresh = /обновлени[еяю]?\s+(статистик|данных|сесси)/.test(text);
  // DE-230: явный сетевой код (ENOTFOUND и т.п.) главнее слабого
  const updateMarker =
    !networkMarker &&
    (/updater|latest\.yml|stagingpercentage|установщик|delta.*(download|update)/.test(text) ||
      (/обновлени/.test(text) && !statsRefresh));
  let cls = 'unknown';
  if (
    kind === 'integrity' ||
    // Только сильные маркеры: cache corrupted — не целостность;
    // DE-230: голый manifest (cache manifest mismatch) — тоже не
    /checksum|целостност|integrity-failure|signed manifest|manifest[\s\S]*(signature|подпис)|манифест[\s\S]*подпис|enoent[\s\S]*\.(js|json|html)\b|файл[\s\S]*поврежд|поврежд[\s\S]*файл/.test(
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
  } else if (strongNetworkMarker && !['key', 'auth', 'bad-key'].includes(kind)) {
    cls = 'network';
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
const CHECK_CLASS = Object.freeze({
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
});
// Тяжесть класса для headline (ПА2): порядок проверок не решает.
const CLASS_SEVERITY = Object.freeze({
  integrity: 0,
  crash: 1,
  key: 2,
  licence: 3,
  update: 4,
  network: 5,
  api: 6,
  unknown: 7,
}); // ПDO12-230

// Триаж по результатам самодиагностики: только warn/fail, fail раньше
// warn, дубли классов схлопываются (один класс — одна строка с
// проверками). headline — главная проблема для баннера/экрана.
function triageDiagnostics(checks) {
  // FM12/FM14-230: вход нормализуется один раз безопасными чтениями:
  // бросающий геттер detail/id/status не абортит триаж, а id в отчёте
  // обрезан до 64 кодовых точек и без bidi/невидимых символов (100k id
  // и U+202E не едут в UI/лог).
  const stripInvisible = (id) =>
    id.replace(
      // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие/bidi символы вырезаются намеренно
      /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u206f\ufeff\u{E0000}-\u{E007F}]/gu,
      '',
    );
  // HM21-230: id из одних невидимых символов — не проверка.
  const hasVisibleId = (c) =>
    !!c && typeof c.id === 'string' && stripInvisible(c.id).trim().length > 0;
  const cleanCheckId = (id) => {
    const clean = scrubLabeled(stripInvisible(id)).trim();
    const points = [...clean];
    if (points.length <= 64) return clean || 'unknown-check';
    // HM27-230: кап 64 не склеивает разные длинные id — хэш-суффикс.
    return points.slice(0, 55).join('') + '-' + Diagnostics.sha256Hex(clean).slice(0, 8);
  };
  const normalized = [];
  let triageTruncated = false;
  if (Array.isArray(checks)) {
    let len = 0;
    try {
      len = checks.length;
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
    // JO09-230: кап скана до нормализации/классификации: реальная
    // диагностика — десятки проверок, 15000 дублей не вешают триаж.
    // Обрезка честно помечается invalidInput ниже (unknown/warn).
    if (len > 1000) triageTruncated = true;
    for (let idx = 0; idx < Math.min(len, 1000); idx++) {
      let c = null;
      try {
        c = checks[idx];
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
      if (!c || typeof c !== 'object') {
        normalized.push(null);
        continue;
      }
      const rawStatus = safeProp(c, 'status');
      normalized.push({
        id: safeProp(c, 'id'),
        // JO08-230: 'FAIL'/' Warn ' — тот же статус, как в
        // buildDiagnosticPackage; раньше fail исчезал в unknown/warn.
        // HM-P19-230: нормализация только в fail-safe сторону: зелёный
        // статус — лишь точный 'ok', 'OK' не даёт false-green.
        status:
          typeof rawStatus === 'string' && ['warn', 'fail'].includes(rawStatus.trim().toLowerCase())
            ? rawStatus.trim().toLowerCase()
            : rawStatus,
        detail: safeProp(c, 'detail'),
      });
    }
  }
  // DE-230: пустой/битый вход и неизвестный статус — не «всё хорошо»:
  // диагностика не запустилась или статус переименовали.
  const invalidInput =
    triageTruncated ||
    !Array.isArray(checks) ||
    normalized.length === 0 ||
    normalized.some(
      (c) =>
        !hasVisibleId(c) || // EF10/HM21-230: пробелы/ZWSP — не проверка
        !['ok', 'warn', 'fail'].includes(c.status),
    );
  const raw = normalized.filter(
    (c) => hasVisibleId(c) && (c.status === 'fail' || c.status === 'warn'),
  );
  // Дубли id схлопываются до группировки, побеждает худший статус.
  const byId = new Map();
  // JO09-230: точные дубли (id+status+detail) схлопываются ДО
  // classifyIncident в sev(): 10000 дублей не гоняют классификацию.
  const seenExact = new Set();
  for (const c of raw) {
    const exactKey =
      c.id + '\u0000' + c.status + '\u0000' + (typeof c.detail === 'string' ? c.detail : '');
    if (seenExact.has(exactKey)) continue;
    seenExact.add(exactKey);
    const prev = byId.get(c.id);
    if (!prev) {
      byId.set(c.id, c);
      continue;
    }
    // CI33: один id, разные detail — худший класс побеждает независимо
    // от порядка входа, а не первый встречный.
    const sev = (x) => {
      if (x.status === 'warn') return 100;
      const cls =
        Object.hasOwn(CHECK_CLASS, x.id) && CHECK_CLASS[x.id] !== 'unknown' && x.id !== 'wg-api'
          ? CHECK_CLASS[x.id]
          : classifyIncident({ message: x.detail || '' }).class;
      return CLASS_SEVERITY[cls] ?? 99;
    };
    if (sev(c) < sev(prev)) byId.set(c.id, c);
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
    const shownId = cleanCheckId(c.id);
    if (!entry.checks.includes(shownId)) entry.checks.push(shownId);
    byClass.set(cls, entry);
  }
  if (invalidInput) {
    const prevUnknown = byClass.get('unknown');
    const entry = prevUnknown || {
      ...classifyIncident({}),
      class: 'unknown',
      status: 'warn',
      checks: [],
    };
    if (!entry.checks.includes('diagnostics')) entry.checks.push('diagnostics');
    byClass.set('unknown', entry);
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

// ---------- 7/8. Самовосстановление: честные записи для пользователя ----------
// Каждое самовосстановление называет, что было бито и что сделано,
// вместо тишины. Тексты короткие, без сырых ошибок и путей.
const RECOVERY_TEXT = Object.freeze({
  'store-bak': 'Файл настроек был повреждён — восстановили из резервной копии.',
  'store-defaults':
    'Файл настроек и его копия были повреждены — начали с чистых настроек, битый файл сохранён рядом для разбора.',
  'flags-reset': 'Кэш флагов функций был повреждён — сбросили, действуют безопасные значения.',
  'crash-marker-reset': 'Служебный маркер запусков был повреждён — сбросили.',
  'queue-reset': 'Очередь отчётов была повреждена — сбросили, приложение работает дальше.',
  'key-layout-fixed': 'Ключ был набран в русской раскладке — исправили автоматически.',
}); // ПDO12-230

function recoveryNotice(code) {
  // AM04: 'toString'/'constructor' — не текст из прототипа Object.
  return typeof code === 'string' && Object.hasOwn(RECOVERY_TEXT, code) ? RECOVERY_TEXT[code] : '';
}

// Авто-ответ при известной проблеме с данными: статус + свежесть, а не
// сырая ошибка. lastGoodAt — epoch ms последних хороших данных.
function dataStatusText(input) {
  const i = input && typeof input === 'object' ? input : {};
  // Мусорный incident ({}) не печатает undefined (ПА2).
  const rawIncident = safeProp(i, 'incident');
  const given = rawIncident && typeof rawIncident === 'object' ? rawIncident : null;
  const givenClass = given ? safeProp(given, 'class') : null;
  const cls = given && INCIDENT_CLASSES.includes(givenClass) ? givenClass : null;
  const base = cls ? INCIDENT_TEXT[cls] : classifyIncident(i);
  // AM14: чужой title/nextStep не вносит перевод строки (подделка второй
  // строки статуса) и не раздувает текст без предела.
  // DE-230: обрезка по кодовым точкам — lone surrogate не остаётся.
  const oneLine = (v) =>
    [
      ...scrubEcho(v)
        // EF11-230: bidi/zero-width в чужом title переворачивают статус.
        // FM23-230: tag-символы U+E0000–U+E007F — невидимая нагрузка.
        .replace(
          /[\p{Cc}\u00ad\u061c\u2028\u2029\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\u{E0000}-\u{E007F}]+/gu,
          ' ',
        )
        .replace(/\s+/g, ' ')
        .trim(),
    ]
      .slice(0, 200)
      .join('');
  // GW11-230: невидимый title/nextStep (только bidi/ZWSP) после чистки
  // пуст — fallback на текст класса, а не « — сохранённых данных…».
  const givenTitle = given ? safeProp(given, 'title') : null;
  const cleanTitle = typeof givenTitle === 'string' ? oneLine(givenTitle) : '';
  const title = cleanTitle || base.title;
  const givenNext = given ? safeProp(given, 'nextStep') : null;
  const cleanNext = typeof givenNext === 'string' ? oneLine(givenNext) : '';
  const nextStep = cleanNext || base.nextStep;
  let freshness = 'сохранённых данных пока нет';
  const numLike = (v) =>
    typeof v === 'string' && /^[+]?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(v.trim())
      ? Number(v.trim())
      : v;
  // П26EA-TU05: lastGoodAt epoch-секундами и ISO-строкой — те же
  // живые данные, что миллисекундами; не «данных пока нет».
  const rawLastGoodIn = safeProp(i, 'lastGoodAt');
  const rawLastGoodNum = numLike(rawLastGoodIn); // HM25-230: строка из синка
  const rawLastGood =
    typeof rawLastGoodNum === 'number' &&
    Number.isFinite(rawLastGoodNum) &&
    rawLastGoodNum >= 1e9 &&
    rawLastGoodNum < 1e11
      ? rawLastGoodNum * 1000
      : typeof rawLastGoodIn === 'string' &&
          (() => {
            // ПDH0214D16-TM02: строгий момент — время только с зоной
            // -12:00..+14:00, реальный календарь, пробел перед зоной
            // нормализуется, а не ломает разбор заменой первого пробела.
            const sTM = rawLastGoodIn.trim();
            // biome-ignore format: компактно (ratchet строк модуля)
            const mTM = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?\s*(Z|[+-]\d{2}:?\d{2}))?$/.exec(sTM);
            if (!mTM) return false;
            const dTM = new Date(Date.UTC(+mTM[1], +mTM[2] - 1, +mTM[3]));
            // biome-ignore format: компактно (ratchet строк модуля)
            if (dTM.getUTCFullYear() !== +mTM[1] || dTM.getUTCMonth() !== +mTM[2] - 1 || dTM.getUTCDate() !== +mTM[3]) return false;
            // biome-ignore format: компактно (ratchet строк модуля)
            if (mTM[4] != null && (+mTM[4] > 23 || +mTM[5] > 59 || (mTM[6] != null && +mTM[6] > 59))) return false;
            // biome-ignore format: компактно (ratchet строк модуля)
            if (mTM[7] && mTM[7] !== 'Z' && (+mTM[7].slice(-2) > 59 || +mTM[7].slice(1, 3) * 60 + +mTM[7].slice(-2) > (mTM[7][0] === '+' ? 840 : 720))) return false;
            return true;
          })()
        ? // biome-ignore format: компактно (ratchet строк модуля)
          Date.parse(rawLastGoodIn.trim().replace(/\s+(Z|[+-]\d{2}:?\d{2})$/, '$1').replace(' ', 'T')) // П29RT29DH-RT05+ПDH0214D16-TM02 строгая ISO
        : typeof rawLastGoodIn === 'string' && rawLastGoodIn.trim() !== ''
          ? NaN
          : rawLastGoodNum;
  const lastGoodAt =
    typeof rawLastGood === 'number' &&
    Number.isFinite(rawLastGood) &&
    // GJ14: метка раньше 2010 — не свежесть.
    rawLastGood >= Date.UTC(2010, 0, 1) &&
    // CI32: вне диапазона Date — не печатаем NaN:NaN.
    rawLastGood <= 8640000000000000 &&
    Number.isFinite(new Date(rawLastGood).getTime())
      ? rawLastGood
      : null;
  if (lastGoodAt !== null) {
    const rawNowIn = safeProp(i, 'nowMs'); // П29QS29: nowMs секундами/ISO — тот же момент, что lastGoodAt
    const rawNow = numLike(rawNowIn);
    // biome-ignore format: компактно, модуль у лимита строк
    const now = typeof rawNow === 'number' && Number.isFinite(rawNow) ? (rawNow >= 1e9 && rawNow < 1e11 ? rawNow * 1000 : rawNow) : typeof rawNowIn === 'string' && rawNowIn.trim() !== '' && Number.isFinite(Date.parse(rawNowIn.trim())) ? Date.parse(rawNowIn.trim()) : Date.now();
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
      // DE-230: год не текущий — с годом, иначе годичной давности
      // данные неотличимы от сегодняшних.
      const yearSuffix =
        d.getFullYear() !== new Date(now).getFullYear() ? '.' + d.getFullYear() : '';
      freshness =
        'данные на ' +
        (sameDay
          ? timeText
          : String(d.getDate()).padStart(2, '0') +
            '.' +
            String(d.getMonth() + 1).padStart(2, '0') +
            yearSuffix +
            ' ' +
            timeText);
    }
  }
  return title + ' — ' + freshness + '. ' + nextStep;
}

// ---------- 3. Реестр известных инцидентов ----------
// У каждого инцидента — тест-сторож (файл+маркер сверяет тест реестра):
// удалить сторож молча нельзя. Новый инцидент = строка + сторож.
const KNOWN_INCIDENTS = deepFreeze([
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
]); // ПDO12-230

module.exports = Object.freeze({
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
});
