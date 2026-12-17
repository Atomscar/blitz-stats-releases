// live-diag230.js — 2.3.0 «Живая диагностика ИИ»: пульс здоровья, покрытие А-Я поверх существующих проверок, история с дедупом, объяснение
// каждой проблемы (причина+действие), аномалии, решение об авто-отчёте при сбое, allowlist отчёта и план живого обновления экрана без
// сброса выбора/ввода. Чистые функции без Electron и сети: сеть делает main и только когда решение/тумблер это разрешают.
const HealthChecks = require('./health-checks230.js');
const ReportGuard = require('./report-guard230.js');
const DiagScrub = require('./diagnostics-scrub230.js'); // П26EK-VA07 основной scrub, не слабая копия

function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function safeGet(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch {
    return undefined;
  }
}
const RANK = { ok: 0, unknown: 1, warn: 2, fail: 3 };
function worstOf(states) {
  let worst = 'ok';
  for (const st of states) if (RANK[st] > RANK[worst]) worst = st;
  return states.length ? worst : 'unknown';
}
// IX15/IX25: snapshot проверки: id/state/status/detail читаются один раз; state и status при конфликте — худшее, бросающий getter — fail, а
// не исключение и не зелень.
function snapshotCheck(c, anonIndex) {
  if (!isObj(c)) return null;
  const rawId = safeGet(c, 'id');
  const rawState = safeGet(c, 'state');
  const rawStatus = safeGet(c, 'status');
  // worstStatus принимает {status} без id: анонимная запись со статусом считается, мусор без id и статуса — invalid.
  const id =
    typeof rawId === 'string' && rawId
      ? rawId
      : rawState != null || rawStatus != null
        ? '\u0000anon' + (anonIndex == null ? '' : anonIndex)
        : null;
  if (!id) return null;
  const defined = [rawState, rawStatus].filter((v) => v != null);
  const state = defined.length ? worstOf(defined.map((v) => HealthChecks.stateOf(v))) : 'fail';
  return {
    id: id.slice(0, 4096), // LA28-230: id не сливаются обрезкой
    state,
    status: rawStatus,
    detail: safeGet(c, 'detail'),
    title: safeGet(c, 'title'),
    action: safeGet(c, 'action'),
    checkedAt: safeGet(c, 'checkedAt'),
  };
}
function publicCheckId(id) {
  if (typeof id === 'string' && id.startsWith('\u0000anon')) {
    const suf = id.slice(5);
    return 'unnamed-check' + (/^\d+$/.test(suf) ? '-' + suf : '');
  }
  return typeof id === 'string' ? DiagScrub.scrubText(id.split('\u0000').join(''), []) : id;
} /* DH2334D16-ZKM05 id — та же поверхность, что title/detail: секрет в id не выходит сырым в explain/history/auto-report; каталожные id scrub не меняет */ // DH1746D16-ZFY01 служебный маркер анонима наружу не выходит
function publicCheckTitle(c, rawTitle) {
  let t = typeof rawTitle === 'string' ? rawTitle : '';
  const marker = '\u0000anon';
  let at = t.indexOf(marker);
  while (at >= 0) {
    let end = at + marker.length;
    while (end < t.length && t[end] >= '0' && t[end] <= '9') end += 1;
    t = t.slice(0, at) + t.slice(end);
    at = t.indexOf(marker);
  }
  t = t.split('\u0000').join('').trim();
  if (t) return t;
  return c && typeof c.id === 'string' && c.id.startsWith(marker)
    ? 'Проверка без названия'
    : publicCheckId(c && c.id);
} // DH1746D16-ZFY01
// Дедуп по id: худшее состояние побеждает (IX16), дубль не прячет fail.
function dedupeChecks(checks) {
  const byId = new Map();
  let invalid = 0;
  let duplicates = 0;
  const arr = Array.isArray(checks) ? checks : [];
  // JH17-230: fail на позиции 501 не теряется за капом 500.
  const n = Math.min(arr.length, 10000);
  for (let i = 0; i < n; i++) {
    const snap = snapshotCheck(safeGet(arr, i), i);
    if (!snap) {
      invalid++;
      continue;
    }
    /* DH1304D16-ZDD10 анонимный маркер не коллидирует с буквальным id */
    const keyZDD = (snap.id.startsWith('\u0000anon') ? 'anon:' : 'id:') + snap.id;
    const prev = byId.get(keyZDD);
    if (prev) {
      duplicates++;
      if (RANK[snap.state] > RANK[prev.state]) byId.set(keyZDD, snap);
    } else byId.set(keyZDD, snap);
  }
  // CD-HB07: переполнение капа — сигнал, не молчаливая обрезка.
  return {
    list: [...byId.values()],
    invalid,
    duplicates,
    overflow: Math.max(0, arr.length - 10000),
  };
}
function list(checks) {
  return dedupeChecks(checks).list;
}
function stateOfCheck(c) {
  return c.state;
}

// DH2249-AM07: проверка старше интервала (x2+5мин) или с битой/будущей датой — не старая зелень; без checkedAt свежесть не выдумываем.
function applyFreshness(checks, opts) {
  const nowMs = opts && Number.isFinite(opts.now) ? opts.now : Date.now();
  const catalog = HealthChecks.CHECK_CATALOG || {};
  return checks.map((c) => {
    // П24BK-NH07: ok без checkedAt — не зелень (unknown); числовая
    // checkedAt (мс или секунды) — настоящая дата свежести.
    if (c.checkedAt == null || c.checkedAt === '')
      return c.state === 'ok' ? Object.assign({}, c, { state: 'unknown', stale: true }) : c;
    const at =
      typeof c.checkedAt === 'string'
        ? Date.parse(c.checkedAt)
        : typeof c.checkedAt === 'number' && Number.isFinite(c.checkedAt) && c.checkedAt > 0
          ? c.checkedAt < 100000000000
            ? c.checkedAt * 1000
            : c.checkedAt
          : NaN;
    const interval = catalog[c.id] && catalog[c.id].intervalMs ? catalog[c.id].intervalMs : 3600000;
    const age = nowMs - at;
    if (!Number.isFinite(at) || age < -5 * 60000 || age > interval * 2 + 5 * 60000)
      // Устаревший ok — unknown; warn/fail свежесть не прячет.
      return Object.assign({}, c, { state: c.state === 'ok' ? 'unknown' : c.state, stale: true });
    return c;
  });
}
function pulse(checks, opts) {
  const dedup = dedupeChecks(checks);
  const deduped = applyFreshness(dedup.list, opts);
  const { invalid, duplicates } = dedup;
  const overflow = dedup.overflow || 0;
  const counts = { ok: 0, warn: 0, fail: 0, unknown: 0 };
  for (const c of deduped) counts[c.state] += 1;
  // IX15: мусорные записи и дубли — не зелень. CD-HB07: проверки за
  // капом не проверены — unknown, fail за капом не прячется в зелень.
  counts.unknown += invalid + duplicates + overflow;
  const total = counts.ok + counts.warn + counts.fail + counts.unknown;
  const state = total === 0 ? 'unknown' : worstOf(Object.keys(counts).filter((k) => counts[k] > 0));
  const label =
    state === 'ok'
      ? 'Всё в порядке: ' + counts.ok + ' из ' + total
      : state === 'fail'
        ? 'Есть проблемы: провалено ' + counts.fail + ' из ' + total
        : state === 'warn'
          ? 'Есть предупреждения: ' + counts.warn + ' из ' + total
          : 'Не проверено полностью: неизвестно ' + counts.unknown + ' из ' + total;
  return {
    state,
    counts,
    total,
    overflow, // CD-HB07
    label,
    color:
      state === 'ok' ? 'green' : state === 'warn' ? 'amber' : state === 'fail' ? 'red' : 'grey',
  };
}

// Покрытие А-Я: каждая подсистема — статус из существующих проверок (diagnostics.js CHECK_DEFS + секции diag-sections230). Отсутствующая
// проверка = unknown, а не ok. Мёртвая кнопка приходит fail-ом проверки ui с именем кнопки в detail и видна здесь как есть.
const COVERAGE = Object.freeze([
  {
    id: 'files',
    title: 'Файлы и целостность (хэши)',
    checks: ['integrity', 'offline-assets', 'smart-app-control'], // П25CL-PP04
  },
  { id: 'tabs', title: 'Вкладки', checks: ['ui'] },
  { id: 'buttons', title: 'Кнопки', checks: ['ui'] },
  { id: 'settings', title: 'Настройки', checks: ['store', 'ui'] },
  { id: 'themes', title: 'Темы и раскладка', checks: ['layout', 'ui'] },
  { id: 'widget', title: 'Виджет', checks: ['widget'] },
  { id: 'popup', title: 'Попап после боя', checks: ['popup-tray'] },
  { id: 'tray', title: 'Трей', checks: ['popup-tray'] },
  { id: 'ota', title: 'Обновления (OTA)', checks: ['update-channel'] },
  { id: 'licence', title: 'Лицензия', checks: ['licence'] },
  // DH2249-AM06: у триала нет собственной проверки — unknown, а не зелень от проверки licence.
  { id: 'trial', title: 'Пробный период', checks: ['trial'] },
  {
    id: 'data',
    title: 'Данные и цифры',
    checks: ['data', 'anomalies', 'wg-fields', 'snapshots', 'cache', 'wg-api'],
  },
  { id: 'replays', title: 'Реплеи', checks: ['replay-ocr'] },
  { id: 'ocr', title: 'OCR', checks: ['replay-ocr'] },
  { id: 'screenshots', title: 'Скриншоты', checks: ['replay-ocr'] },
  { id: 'ai', title: 'ИИ и шлюз', checks: ['ai', 'ai-gateway'] },
  { id: 'reports', title: 'Интернет и приёмник отчётов', checks: ['internet'] },
  { id: 'store', title: 'Файл данных', checks: ['store'] },
  { id: 'memory', title: 'Память приложения', checks: ['memory'] }, // P1 A-G6
]);
for (const sub of COVERAGE) {
  Object.freeze(sub.checks);
  Object.freeze(sub);
}
function coverage(checks, opts) {
  const byId = new Map(applyFreshness(list(checks), opts).map((c) => [c.id, c])); // IX16: dedupe — худшее
  return COVERAGE.map((sub) => {
    const present = sub.checks.map((id) => byId.get(id)).filter(Boolean);
    const state =
      present.length === sub.checks.length
        ? worstOf(present.map(stateOfCheck))
        : worstOf(present.map(stateOfCheck).concat(['unknown']));
    const worst = present.slice().sort((a, b) => RANK[stateOfCheck(b)] - RANK[stateOfCheck(a)])[0];
    const missing = sub.checks.filter((id) => !byId.has(id));
    return {
      id: sub.id,
      title: sub.title,
      state,
      checks: sub.checks.slice(),
      // LA23-230: detail-объект не конвертируется; отсутствующие названы.
      detail:
        missing.length && state !== 'ok'
          ? 'Не хватает проверок: ' + missing.join(', ')
          : worst && state !== 'ok' && typeof worst.detail === 'string'
            ? DiagScrub.scrubText(worst.detail.slice(0, 4000), []).slice(0, 1000)
            : '',
    };
  });
}

// История проверок с дедупом: одинаковый результат (пульс + списки fail/warn/unknown) не плодит записи — растёт repeats и ranAt.
function historySignature(checks) {
  const { list: deduped, invalid, duplicates } = dedupeChecks(checks);
  const ids = (state) =>
    deduped
      .filter((c) => c.state === state)
      .map((c) => publicCheckId(c.id)) // DH1746D16-ZFY01
      .sort();
  const states = deduped.map((c) => c.state);
  if (invalid || duplicates) states.push('unknown');
  // IX17: JSON-кодировка — id с запятой не коллидирует с двумя id. JH22-230: ok-id и числа invalid/duplicates тоже часть сигнатуры.
  return JSON.stringify([
    worstOf(states),
    ids('fail'),
    ids('warn'),
    ids('unknown'),
    ids('ok'),
    invalid,
    duplicates,
  ]);
}
function historyPush(history, entry, limit) {
  const cap = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 100) : 10;
  // IX24: cap ДО скана — история в 50k не читается целиком: читаем не больше scanCap элементов с начала (LA26-230: валидный head за
  // null-ами в пределах scanCap не теряется, cap применяется после фильтра, но сам скан ограничен, а не slice(0, 10000)).
  const prev = [];
  if (Array.isArray(history)) {
    const scanCap = Math.min(Math.max(cap * 10, 100), 500);
    let hLen = 0;
    try {
      hLen = Math.min(history.length >>> 0, scanCap);
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
    for (let i = 0; i < hLen && prev.length < cap; i++) {
      const e = safeGet(history, i);
      if (isObj(e)) prev.push(e);
    }
  }
  if (!isObj(entry)) return prev;
  // JH21-230: checks/ranAt читаются один раз (flip-getter).
  const checksRaw = safeGet(entry, 'checks');
  const ranAt = safeGet(entry, 'ranAt');
  const deduped = dedupeChecks(checksRaw);
  const checks = deduped.list;
  const sig = historySignature(checksRaw);
  const ids = (state) =>
    checks
      .filter((c) => c.state === state)
      .map((c) => publicCheckId(c.id)) // DH1746D16-ZFY01
      .sort();
  const head = prev[0];
  if (head && safeGet(head, 'sig') === sig) {
    const prevRepeats = safeGet(head, 'repeats');
    const repeats =
      Number.isSafeInteger(prevRepeats) && prevRepeats > 0
        ? Math.min(prevRepeats + 1, Number.MAX_SAFE_INTEGER)
        : 2;
    return [Object.assign({}, head, { ranAt, repeats })].concat(prev.slice(1)).slice(0, cap);
  }
  const item = {
    ranAt,
    // JH22-230: invalid/дубли в worst — не зелень рядом с ok.
    worst: worstOf(
      checks.map((c) => c.state).concat(deduped.invalid || deduped.duplicates ? ['unknown'] : []),
    ),
    failed: ids('fail'),
    warned: ids('warn'),
    unknown: ids('unknown'),
    sig,
    repeats: 1,
  };
  return [item].concat(prev).slice(0, cap);
}

// «Объясни диагноз»: каждая проблема — причина (detail проверки) + конкретное действие (action проверки или каталога). unknown — отдельным
// списком, не «всё хорошо». Локальный источник честно помечен; шлюз локальным не называется.
function explainProblems(checks, opts) {
  const srcRaw = isObj(opts) ? safeGet(opts, 'source') : null;
  const source = srcRaw === 'gateway' ? 'gateway' : srcRaw === 'cache' ? 'cache' : 'local';
  const items = [];
  const unknowns = [];
  // DH1549-JO03: detail/title/action чистятся от секретов (RU+EN метки),
  // а не копируются verbatim; локально — diagnostics-core2 требует этот
  // модуль, обратный require дал бы цикл.
  // П26EK-VA07: причина/действие — основным scrub с теми же формами,
  // что отчёт (application_id в URL, почта), без слабой копии правил.
  const scrubExplain = (s) => DiagScrub.scrubText(s, []);
  const capText = (v, max) => {
    // JH24-230: объект не конвертируется (toString мог вернуть 200k); только строка/число/boolean с капом до использования.
    if (typeof v === 'string')
      return scrubExplain(v.slice(0, max * 2))
        .slice(0, max)
        .replace(/[\ud800-\udbff]$/, ''); /* DH1859D16-ZGZ06 */
    if (typeof v === 'number' || typeof v === 'boolean') return String(v).slice(0, max);
    return '';
  };
  /* DH1304D16-ZDD07 устаревшая ok — unknown, как pulse */
  /* DH2326D16-ZKJ04 кап 50+50 ДО дорогой чистки scrub: сортировка по
     рангу/id без scrub, чистятся только уцелевшие после капа. */
  const candItems = [];
  const candUnknowns = [];
  for (const c of applyFreshness(list(checks), opts)) {
    if (c.state === 'ok') continue;
    if (c.state === 'unknown') candUnknowns.push(c);
    else candItems.push(c);
  }
  const byRankIdSX = (a, b) =>
    RANK[b.state] - RANK[a.state] ||
    String(publicCheckId(a.id)).localeCompare(String(publicCheckId(b.id)), 'ru', {
      numeric: true,
    }) ||
    String(typeof a.title === 'string' ? a.title : '').localeCompare(
      String(typeof b.title === 'string' ? b.title : ''),
      'ru',
      { numeric: true },
    ); // П29SX29-SX03 тай-брейк id/заголовок
  candItems.sort(byRankIdSX);
  candUnknowns.sort(byRankIdSX);
  const omittedItems = Math.max(0, candItems.length - 50);
  const omittedUnknowns = Math.max(0, candUnknowns.length - 50);
  const buildItem = (c) => ({
    id: publicCheckId(c.id), // DH1746D16-ZFY01
    title: publicCheckTitle(c, capText(c.title, 200)), // DH1746D16-ZFY01
    state: c.state,
    cause: capText(c.detail, 1000) || 'Проверка не пройдена, причина не названа.',
    action: capText(c.action, 1000) || capText(HealthChecks.actionFor(c.id, c.state), 1000),
  });
  for (const c of candItems.slice(0, 50)) items.push(buildItem(c));
  for (const c of candUnknowns.slice(0, 50)) unknowns.push(buildItem(c));
  return {
    source,
    label:
      source === 'local'
        ? 'Объяснение собрано локально по правилам (без ИИ-шлюза)'
        : source === 'cache'
          ? 'сводка из кэша ИИ-шлюза (источник заявлен вызывающим, не доказано внутри), причины и действия — по данным проверок'
          : 'сводка ИИ-шлюза (источник заявлен вызывающим, не доказано внутри), причины и действия — по данным проверок',
    items: items.slice(0, 50),
    unknowns: unknowns.slice(0, 50),
    omittedItems,
    omittedUnknowns,
  };
}

// Аномалии цифр/логики для подсветки на экране: проверки данных в warn/fail плюс любая проверка, чей detail говорит о невозможных
// числах/расхождении/скачке.
const ANOMALY_IDS = new Set(['data', 'anomalies', 'wg-fields']);
const ANOMALY_TEXT = /невозможн|расхожд|скачок|аномал|откатил|чужой игрок/i;
function anomalyFlags(checks) {
  const out = [];
  // П25CS-QH12: detail/title чистятся, как explainProblems (JO03).
  const scrubFlag = (s) => DiagScrub.scrubText(s, []); // П26EK-VA07 тот же основной scrub
  /* DH2326D16-ZKJ04 кап числа флагов 50 ДО scrub: аномальность по
     сырому detail (срез 2000), сортировка по рангу/id, чистка только
     уцелевших; опущенные — честный счётчик out.omitted. */
  const cand = [];
  for (const c of list(checks)) {
    const rawDetail = typeof c.detail === 'string' ? c.detail.slice(0, 2000) : '';
    const anomalous = ANOMALY_IDS.has(c.id) || ANOMALY_TEXT.test(rawDetail);
    if (!anomalous) continue;
    /* DH1304D16-ZDD07 ok с невозможными цифрами в detail — аномалия, не зелень */
    if (
      c.state === 'warn' ||
      c.state === 'fail' ||
      c.state === 'unknown' ||
      (c.state === 'ok' && ANOMALY_TEXT.test(rawDetail))
    )
      cand.push(c);
  }
  cand.sort(
    (a, b) =>
      RANK[b.state === 'ok' ? 'warn' : b.state] - RANK[a.state === 'ok' ? 'warn' : a.state] ||
      String(publicCheckId(a.id)).localeCompare(String(publicCheckId(b.id)), 'ru', {
        numeric: true,
      }),
  );
  for (const c of cand.slice(0, 50)) {
    out.push({
      id: publicCheckId(c.id), // DH1746D16-ZFY01
      title: publicCheckTitle(
        c,
        scrubFlag((typeof c.title === 'string' && c.title ? c.title : '').slice(0, 400)).slice(
          0,
          200,
        ),
      ), // DH1746D16-ZFY01
      state: c.state === 'ok' ? 'warn' : c.state,
      detail: typeof c.detail === 'string' ? scrubFlag(c.detail.slice(0, 2000)).slice(0, 1000) : '',
    });
  }
  out.omitted = Math.max(0, cand.length - 50);
  return out;
}

// Авто-отчёт при сбое: только новый набор проваленных проверок. Тумблер выкл = send:false (вызывающий не делает ни одного сетевого запроса,
// включая очередь). Тот же сбой повторно не спамит.
function autoReportDecision(opts) {
  const o = isObj(opts) ? opts : {};
  const dedup = dedupeChecks(safeGet(o, 'checks')); // CD-HB07: overflow виден решению
  /* DH1826D16-ZGM06 свежесть — и к fail: устаревший/без даты/битый fail не новый сбой, как pulse/coverage/explainProblems */
  const freshListZGM = applyFreshness(dedup.list, o);
  const staleFailedZGM = freshListZGM.some(
    (c) => c.state === 'fail' && (c.stale || c.checkedAt == null || c.checkedAt === ''),
  );
  const failed = freshListZGM
    .filter((c) => c.state === 'fail' && !c.stale && c.checkedAt != null && c.checkedAt !== '')
    .map((c) => publicCheckId(c.id)) // DH1746D16-ZFY01
    .sort();
  if (dedup.overflow > 0) failed.push('overflow:' + dedup.overflow);
  // IX17: JSON-сигнатура — 'a,b' не равно паре a+b.
  const sig = JSON.stringify(failed);
  if (safeGet(o, 'enabled') !== true) return { send: false, sig, reason: 'disabled' };
  // П28OL28-OL06: healthy только при доказанных ok; пусто/unknown/warn — не доказано.
  if (!failed.length)
    return {
      send: false,
      sig,
      /* DH1304D16-ZDD06 healthy только свежая одиночная ok без дублей, как pulse */
      reason: staleFailedZGM
        ? 'stale-failure' /* DH1826D16-ZGM06 */
        : dedup.list.length &&
            !dedup.invalid &&
            !dedup.duplicates &&
            !dedup.overflow &&
            applyFreshness(dedup.list, o).every((c) => c.state === 'ok')
          ? 'healthy'
          : 'no-failures-unproven',
    };
  // CD-HB07: только переполнение без fail — не healthy, отчёт нужен.
  if (failed.length === 1 && failed[0].startsWith('overflow:')) {
    if (typeof safeGet(o, 'prevSig') === 'string' && sig === safeGet(o, 'prevSig'))
      return { send: false, sig, reason: 'same-failure' };
    return { send: true, sig, reason: 'checks-overflow' };
  }
  // LA29-230: prevSig-объект не конвертируется.
  const prevSig = safeGet(o, 'prevSig');
  if (typeof prevSig === 'string' && sig === prevSig)
    return { send: false, sig, reason: 'same-failure' };
  return { send: true, sig, reason: 'new-failure' };
}

// Подтверждённая доставка: только ack приёмника (report-guard230).
function ackVerdict(status, text) {
  return ReportGuard.receiverAckVerdict(status, text);
}
function deadButtonVerdict(ui) {
  return ReportGuard.uiCheckVerdict(ui);
}

// ФB-2б: allowlistReport вынесен в report-guard230.js (ratchet ≤600), API прежний.
const allowlistReport = (report, scrub) =>
  ReportGuard.allowlistReport(report, scrub, snapshotCheck);

// План живого обновления экрана: какие строки изменились и что из состояния пользователя обязано пережить обновление (выбранная строка,
// ввод, выделение, фокус). Исчезнувшая строка честно сбрасывает выбор в null, ввод не трогается никогда.
function planLivePatch(prevChecks, nextChecks, ui) {
  const textOf = (v) => (typeof v === 'string' ? v : '');
  // LA25-230: JSON-ключ без коллизий pipe и без среза detail на 1000.
  const keyOf = (c) =>
    JSON.stringify([c.state, textOf(c.title), textOf(c.detail), textOf(c.action)]);
  const prev = new Map(list(prevChecks).map((c) => [c.id, keyOf(c)]));
  const next = list(nextChecks);
  const nextIds = new Set(next.map((c) => c.id));
  const changed = next
    .filter((c) => prev.get(c.id) !== keyOf(c))
    .map((c) => publicCheckId(c.id)) // DH1746D16-ZFY01
    .concat([...prev.keys()].filter((id) => !nextIds.has(id)).map(publicCheckId)); // DH1746D16-ZFY01
  const u = isObj(ui) ? ui : {};
  const selectedRaw = safeGet(u, 'selectedId');
  const focusedRaw = safeGet(u, 'focusedId');
  const inputRaw = safeGet(u, 'input');
  const input = typeof inputRaw === 'string' ? inputRaw : '';
  const clampSel = (v) => (Number.isInteger(v) ? Math.min(Math.max(v, 0), input.length) : null);
  const selStart = clampSel(safeGet(u, 'selStart'));
  let selEnd = clampSel(safeGet(u, 'selEnd'));
  if (selStart != null && selEnd != null && selStart > selEnd) selEnd = selStart;
  return {
    changed,
    selectedId:
      typeof selectedRaw === 'string' && next.some((c) => c.id === selectedRaw)
        ? publicCheckId(selectedRaw) // DH1746D16-ZFY01
        : null,
    input,
    selStart,
    selEnd,
    // IX21: ghost-focus (строки больше нет) сбрасывается.
    focusedId:
      typeof focusedRaw === 'string' && next.some((c) => c.id === focusedRaw)
        ? publicCheckId(focusedRaw)
        : null, // DH1746D16-ZFY01
  };
}

// DH2249-AM03: синхронный dep под бюджетом min(2000, остаток дедлайна); тяжёлые — в worker, замыкания main падают ReferenceError — fallback
// в main.
function createSyncDepRunner(deadlineAt) {
  const budgetOf = () => Math.max(1, Math.min(2000, deadlineAt - Date.now()));
  const runSyncDep = (fn, label) => {
    const budget = budgetOf();
    const t0 = Date.now();
    let timer = null;
    const work = new Promise((resolve, reject) =>
      setImmediate(() => {
        try {
          resolve(fn());
        } catch (e) {
          reject(e);
        }
      }),
    );
    work.catch((e) => {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }); // поздняя ошибка после таймаута не unhandled
    return Promise.race([
      work.then((value) => ({ value, elapsedMs: Date.now() - t0, timedOut: false })),
      new Promise((resolve) => {
        timer = setTimeout(
          () => resolve({ value: null, elapsedMs: Date.now() - t0, timedOut: true, label }),
          budget,
        );
        if (timer.unref) timer.unref();
      }),
    ]).finally(() => clearTimeout(timer));
  };
  const runHeavySyncDep = async (fn, label) => {
    const budget = budgetOf();
    const t0 = Date.now();
    try {
      const { Worker } = require('node:worker_threads');
      const src = String(fn);
      if (src.length > 20000) throw new Error('dep-too-large');
      const worker = new Worker(
        "const { parentPort } = require('node:worker_threads');" +
          'try { const r = (' +
          src +
          ')();' +
          " if (r && typeof r.then === 'function') r.then((v) => parentPort.postMessage({ ok: true, value: v }), (e) => parentPort.postMessage({ ok: false, error: String(e && e.message || e) }));" +
          ' else parentPort.postMessage({ ok: true, value: r });' +
          '} catch (e) { parentPort.postMessage({ ok: false, error: String(e && e.message || e), name: e && e.name }); }',
        { eval: true },
      );
      if (worker.unref) worker.unref();
      let t = null; // DH1204D16-ZCK01 handle race-таймера для clearTimeout
      const outcome = await Promise.race([
        new Promise((resolve) => {
          worker.once('message', resolve);
          worker.once('error', (e) =>
            resolve({ ok: false, error: String((e && e.message) || e), name: e && e.name }),
          );
          worker.once('exit', (code) =>
            resolve({ ok: false, error: 'worker exit ' + code, name: 'WorkerExit' }),
          ); // DH1204D16-ZCK01 выход без message/error не ждёт весь бюджет
        }),
        new Promise((resolve) => {
          t = setTimeout(() => resolve({ timedOut: true }), budget);
          if (t.unref) t.unref();
        }),
      ]);
      clearTimeout(t); // DH1204D16-ZCK01 быстрый ответ не оставляет висячий таймер
      try {
        await worker.terminate();
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed)
          globalThis.__blitzNoteSwallowed(_e); /* worker уже мёртв */
      }
      if (outcome && outcome.timedOut)
        return { value: null, elapsedMs: Date.now() - t0, timedOut: true, label };
      if (outcome && outcome.ok)
        return { value: outcome.value, elapsedMs: Date.now() - t0, timedOut: false };
      if (
        outcome &&
        outcome.name &&
        outcome.name !== 'ReferenceError' &&
        !/not defined|Cannot find|clone/i.test(outcome.error || '')
      )
        throw new Error(outcome.error || 'dep failed');
    } catch (e) {
      if (
        e &&
        e.message &&
        e.message !== 'dep-too-large' &&
        !/worker|eval/i.test(e.message) &&
        Date.now() - t0 > budget
      )
        return { value: null, elapsedMs: Date.now() - t0, timedOut: true, label };
      if (
        !(e && /not defined|Cannot find/.test(e.message || '')) &&
        e &&
        e.message !== 'dep-too-large' &&
        !(e instanceof ReferenceError) &&
        !/worker_threads|ERR_WORKER/.test(String(e.code || '') + (e.message || ''))
      )
        throw e;
    }
    return runSyncDep(fn, label);
  };
  return { runSyncDep, runHeavySyncDep };
}

module.exports = {
  COVERAGE,
  pulse,
  coverage,
  historySignature,
  historyPush,
  explainProblems,
  anomalyFlags,
  autoReportDecision,
  ackVerdict,
  deadButtonVerdict,
  allowlistReport,
  planLivePatch,
  createSyncDepRunner,
};
