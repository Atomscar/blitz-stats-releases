// biome-ignore-all format: уплотнённый модуль (лимит 600 строк/40КБ, ratchet С4); формат разворачивает сверх лимита, линт включён.
// pr228.js — пакет ПР 2.2.8: дефекты со скриншотов реального ПК. Чистые ядра без Electron/сети: точный выбор аккаунта по нику, недавние аккаунты с ID, сброс залипшего состояния обновления, health-адрес приёмника, троттл/дедуп диагностики, честный recentPerf, классификация остатков прошлых версий в целостности. Обвязка — main.js/diagnostics.js/integrity.js; тесты — tools/pr228.test.cjs. §1 (ник/аккаунт/недавние) и §2 (залипшее обновление) — pr228-core.js, реэкспорт ниже (API прежний).

const { strictNum, strictCount, strictPct } = require('./strict-num230.js');
const { parseServerTsMs, LICENSE_OK_REASONS } = require('./server-license-core.js'); // П28LI28 (LL05) единый строгий разбор, модуль в build.files; П28MH28 (MH07) единый словарь ok-причин
const { exactNickMatch, sortPlayersByExact, pickExactPlayer, normalizeRecent, recordRecent, clearRecent, TRANSIENT_UPDATE_STEPS, clearStaleUpdateState, snapshotFailDetail, snapshotMismatchDetail } = require('./pr228-core.js'); // П29RE29-RE02

// ---------- 7. Приёмник отчётов: health, а не /report ---------- Приёмник принимает POST /report; GET /report честно отвечает 404 (такого маршрута нет) — это НЕ доказывает ни здоровье, ни смерть приёмника. Здоровье доказывает GET /health (200 {ok:true}).
function receiverHealthUrl(reportUrl) {
  if (typeof reportUrl !== 'string') return '';
  const url = reportUrl.trim();
  if (!url) return '';
  // ES15: только http/https — javascript:/data: не health-адрес.
  if (!/^https?:\/\//i.test(url)) return '';
  let parsed;
  try {
    parsed = new URL(url);
  } catch (_e) {
    return '';
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
  // JV12-230: credentials и чувствительные query-параметры (token=...) в health-URL не уезжают; fragment серверу не отправляется и может нести токен — тоже срезается.
  parsed.username = '';
  parsed.password = '';
  parsed.hash = '';
  // AK20/CM33: безопасный query сохраняется как есть (src=app, next=/report), поэтому searchParams трогаем только при реально найденном чувствительном ключе — иначе сериализация перекодирует значение (%2Freport) и адрес молча меняется.
  const sensitive = /token|secret|passw|passwd|pwd|api[-_]?key|auth|credential|session|signature/i;
  const badKeys = [...parsed.searchParams.keys()].filter(
    (k) => sensitive.test(k) || /^(key|sid|sig)$/i.test(k),
  );
  for (const k of badKeys) parsed.searchParams.delete(k);
  // CM33/AK20: /report заменяется только как последний сегмент pathname (любой регистр, .json, хвостовые слэши, %-кодировка сегмента), не внутри query/fragment; /reporting не маршрут.
  const seg = parsed.pathname.match(/^(.*\/)([^/]+)\/*$/);
  if (seg) {
    let last = '';
    try {
      last = decodeURIComponent(seg[2]).toLowerCase();
    } catch (_e) {
      last = ''; // битая %-кодировка — не маршрут /report
    }
    if (last === 'report' || last === 'report.json') parsed.pathname = seg[1] + 'health';
  }
  return parsed.toString();
}

// Вердикт проверки приёмника по ответу GET /health. Зелёный — только доказанное здоровье: 200/204 и (если тело JSON) ok !== false. 405 — маршрут жив, но метод не тот: warn, не ok.
function receiverVerdict(status, text, error) {
  // JV24-230: HTTP-статус — целое 100–599; 200.5 не статус и в текст пользователю не печатается.
  const rawCode = strictNum(status);
  const code =
    rawCode != null && Number.isInteger(rawCode) && rawCode >= 100 && rawCode <= 599
      ? rawCode
      : null;
  // JV24-230: дублирующийся ключ "ok" в JSON — противоречие тела, JSON.parse молча взял бы последний и дал false-green.
  const dupOk = typeof text === 'string' && (text.match(/"ok"\s*:/g) || []).length > 1;
  if (dupOk && (code === 200 || code === 204)) {
    return {
      status: 'warn',
      detail: 'Приёмник ответил с противоречивым телом (дубль ok) — здоровье не доказано.',
    };
  }
  // ПДОВ230: зелёный — только доказанное здоровье: 204 (контракт health без тела) или 200 с JSON {ok:true}. 200 с HTML-логином / пустым телом здоровье не доказывает — warn.
  if (code === 204) {
    // ES14: тело у 204 — противоречие; ok:false в нём не игнорируем.
    if (typeof text === 'string' && text.trim()) {
      let parsed = null;
      try {
        parsed = JSON.parse(text.replace(/^\ufeff/, ''));
      } catch (_e) {
        parsed = null;
      }
      if (parsed && parsed.ok === false) {
        return {
          status: 'fail',
          detail:
            'Приёмник отчётов ответил, что нездоров (HTTP 204, ok=false) — отчёты копятся на этом ПК.',
        };
      }
      if (parsed?.ok !== true) {
        return {
          status: 'warn',
          detail: 'Приёмник ответил HTTP 204 с неожиданным телом — здоровье не доказано.',
        };
      }
    }
    return {
      status: 'ok',
      detail: 'Приёмник отчётов отвечает (HTTP 204) — отчёты доходят.',
    };
  }
  if (code === 200) {
    let parsed = null;
    try {
      parsed = typeof text === 'string' && text ? JSON.parse(text.replace(/^\ufeff/, '')) : null;
    } catch (_e) {
      parsed = null;
    }
    if (parsed && parsed.ok === true) {
      return {
        status: 'ok',
        detail: 'Приёмник отчётов отвечает (HTTP 200, ok=true) — отчёты доходят.',
      };
    }
    if (parsed && parsed.ok === false) {
      return {
        status: 'fail',
        detail:
          'Приёмник отчётов ответил, что нездоров (HTTP 200, ok=false) — отчёты копятся на этом ПК.',
      };
    }
    return {
      status: 'warn',
      detail:
        'Приёмник ответил HTTP 200, но без подтверждения {ok:true} — здоровье не доказано, отчёты могут копиться на этом ПК.',
    };
  }
  if (code === 405) {
    return {
      status: 'warn',
      detail: 'Приёмник отвечает (HTTP 405 на проверку), но приём отчётов этим не доказан.',
    };
  }
  if (code != null && code > 0) {
    return {
      status: 'fail',
      detail:
        'Приёмник отчётов ответил HTTP ' +
        code +
        ' — отчёты могут не доходить, они копятся на этом ПК.',
    };
  }
  // 2.3.0 пакет 1: таймаут называется таймаутом, а не «нет интернета».
  if (error === 'timeout') {
    return {
      status: 'fail',
      detail: 'Приёмник отчётов не ответил за 8 секунд (таймаут) — отчёты копятся на этом ПК.',
    };
  }
  return {
    status: 'fail',
    detail: 'Нет интернета — приёмник отчётов недоступен, отчёты копятся на этом ПК.',
  };
}

// ---------- 11. recentPerf: цифра только с базой ---------- entries: [{battles:1, wins, damage}] одиночные бои истории. Урон хоть одного боя неизвестен (null/нет поля) — средний урон честно null
// («—»), а не сумма с нулём вместо неизвестного. damage (сумма) возвращается всегда, когда известен: self-check пересчитывает avgDamage из damage/battles.
function recentPerfFromHistory(entries, want, career) {
  const n = [50, 100, 500, 1000].includes(want) ? want : 100;
  const singles = (Array.isArray(entries) ? entries : []).filter(
    (e) => e && typeof e === 'object' && e.battles === 1,
  );
  const last = singles.slice(-n);
  const battles = last.length;
  // Победа — только wins===1; -1/'yes'/2 победами не являются, а винрейт при неизвестном исходе честно null.
  const winsKnown = last.every((e) => e.wins === 0 || e.wins === 1);
  const wins = last.reduce((sum, e) => sum + (e.wins === 1 ? 1 : 0), 0);
  // ПDJ4-230: урон 9e15 за один бой — не средний урон.
  const damageKnown =
    battles > 0 && last.every((e) => strictCount(e.damage) != null && e.damage <= 30000);
  const damage = damageKnown ? last.reduce((sum, e) => sum + e.damage, 0) : null;
  const winrate = battles && winsKnown ? +((100 * wins) / battles).toFixed(2) : null;
  const avgDamage = damageKnown ? Math.round(damage / battles) : null;
  const c = career && typeof career === 'object' ? career : null;
  const careerWr = c ? strictPct(c.winrate) : null;
  const careerAvgIn = c ? strictNum(c.avgDamage) : null;
  const careerAvg =
    careerAvgIn != null && careerAvgIn >= 0 && careerAvgIn <= 20000 ? careerAvgIn : null;
  return {
    n,
    available: singles.length,
    battles,
    wins: winsKnown && battles ? wins : null, // CM29
    damage,
    winrate,
    avgDamage,
    // ПР11-230: база дельт едет с результатом — self-check сверяет и без career.
    careerWinrate: careerWr,
    careerAvgDamage: careerAvg,
    winrateVsCareer: winrate != null && careerWr != null ? +(winrate - careerWr).toFixed(2) : null,
    avgDamageVsCareer: avgDamage != null && careerAvg != null ? avgDamage - careerAvg : null,
  };
}

// ---------- 15. Диагностика: интервал и дедуп истории ---------- Автообновление статистики раз в 1 с дёргало диагностику каждые ~6 с (rerun через 5 с после refresh), хотя заявлено: запуск, раз в 5
// минут, вручную. after-refresh/interval прогоны — не чаще интервала от последнего прогона; ручной/запуск/объяснение — всегда.
const DIAG_MIN_INTERVAL_MS = 5 * 60 * 1000;

function diagShouldRun(reason, lastRunAtMs, nowMs, minIntervalMs) {
  // JV18-230: регистр/пробелы причины не отменяют ручной прогон.
  const r = typeof reason === 'string' ? reason.trim().toLowerCase() : reason;
  if (r === 'manual' || r === 'launch' || r === 'explain' || r === 'self-check-test') return true;
  // 'interval'/'after-refresh' соблюдают минимальный интервал.
  let last = strictNum(lastRunAtMs);
  if (last == null || last <= 0) return true;
  let now = strictNum(nowMs);
  if (now == null) return false;
  // JV18-230: одна метка в секундах, другая в мс — приводим к мс, иначе «последний прогон в 1970» разрешал диагностику каждый тик.
  if (last < 1e11 && now >= 1e11) last *= 1000;
  else if (now < 1e11 && last >= 1e11) now *= 1000;
  // ПО-230: lastRunAt в будущем (часы откатили назад) — не «свежий прогон»: иначе диагностика блокируется на всё время отката.
  if (last > now) return true;
  const gapIn = strictNum(minIntervalMs);
  const gap = gapIn != null && gapIn > 0 ? gapIn : DIAG_MIN_INTERVAL_MS;
  return now - last >= gap;
}

// Одинаковый результат подряд не плодит записи: обновляется время и счётчик повторов головной записи. JV02-230: в историю диагностики — только белый список полей: apiKey и прочий extra входной записи в store не копируется.
function cleanDiagEntry(e) {
  if (!e || typeof e !== 'object') return null;
  const get = (k) => {
    try {
      return e[k];
    } catch (_err) {
      return undefined;
    }
  };
  const worstRaw = get('worst');
  const failedRaw = get('failed');
  const ranRaw = get('ranAt');
  return {
    worst:
      typeof worstRaw === 'string' && ['ok', 'warn', 'fail', 'unknown'].includes(worstRaw)
        ? worstRaw
        : 'unknown',
    failed: (Array.isArray(failedRaw) ? failedRaw : [])
      .filter((x) => typeof x === 'string')
      .slice(0, 50)
      .map((x) => x.slice(0, 64)),
    ranAt:
      typeof ranRaw === 'number' && Number.isFinite(ranRaw)
        ? ranRaw
        : typeof ranRaw === 'string'
          ? ranRaw.slice(0, 64)
          : null,
    repeats: strictCount(get('repeats')) || 1,
  };
}
function diagHistoryPush(history, entry, limit) {
  const list = (Array.isArray(history) ? history : []).map(cleanDiagEntry).filter(Boolean);
  const cleanEntry = cleanDiagEntry(entry);
  if (!cleanEntry) return list;
  entry = cleanEntry;
  const sig = (e) =>
    JSON.stringify([
      typeof e.worst === 'string' ? e.worst : '?',
      (Array.isArray(e.failed) ? e.failed.filter((x) => typeof x === 'string') : []).slice().sort(),
    ]);
  const lim = strictCount(limit);
  const cap = lim != null && lim > 0 ? Math.min(lim, 100) : 10; // ES11: потолок истории
  const head = list[0];
  if (head && sig(head) === sig(entry)) {
    list[0] = Object.assign({}, head, {
      failed: head.failed.slice(),
      ranAt: entry.ranAt,
      repeats: (strictCount(head.repeats) || 1) + 1,
    });
    return list.slice(0, cap);
  }
  // FY29-230: failed копируется — мутация входного entry не правит историю.
  const copy = Object.assign({}, entry, { repeats: 1, failed: entry.failed.slice() }); // CM30
  list.unshift(copy);
  return list.slice(0, cap);
}

// ---------- 9. Целостность: остатки прошлых версий ---------- Файлы, которых нет в текущем установщике, но которые могли остаться в каталоге от прошлых версий (установщик поверх не чистил каталог):
// старый неподписанный integrity.json (≤2.2.3), elevate.exe помощника обновлений, GPU-библиотеки прежнего Electron, native-биндинг @oxc-parser из прежней упаковки. Если файл есть в текущем манифесте — он не «лишний» и сюда не попадает. Установщик 2.2.8 удаляет их перед копированием.
const KNOWN_LEGACY_EXTRAS = [
  'resources/integrity.json',
  'resources/elevate.exe',
  'libEGL.dll',
  'libGLESv2.dll',
];

function isKnownLegacyExtra(rel) {
  // Windows-варианты того же пути: регистр, ./, двойные слэши.
  const p = String(rel || '')
    .replace(/\\/g, '/')
    .replace(/\/{2,}/g, '/')
    .replace(/(^|\/)\.\//g, '$1') // CM31 resources/./integrity.json
    .replace(/^(\.\/)+/, '')
    .replace(/\/+$/, '') // ES16: trailing slash
    .toLowerCase()
    // FY03-230: Windows срезает хвостовые точки/пробелы, ':ads' — тот же файл.
    .split('/')
    .map((seg) => seg.replace(/:.*$/, '').replace(/[. ]+$/, ''))
    .join('/');
  // ES16: абсолютный путь того же остатка (C:/app/libEGL.dll) — тот же файл.
  if (
    KNOWN_LEGACY_EXTRAS.some((k) => {
      const lk = k.toLowerCase();
      return p === lk || p.endsWith('/' + lk);
    })
  )
    return true;
  // ПК-230: Electron locales прошлой версии (electronLanguages ru/en с 2.2.9, OTA поверх не чистит каталог) — остатки поставки, не чужие файлы. Поставляемые ru/en-US в манифесте, extra не бывают.
  if (
    /^locales\/[a-z]{2,3}(-[a-z0-9]{2,4})?\.pak$/.test(p) &&
    !/^locales\/(ru|en|en-us|uk)\.pak$/.test(p) /* П29RX29-RX01 uk поставляется */
  )
    return true;
  return /(^|\/)node_modules\/@oxc-parser(\/|$)/.test(p); // ES16: без хвостового slash
}

// ---------- 18. Отзыв ключа: revoked снимает PRO немедленно ---------- Раньше валидный офлайн-токен (grace 14 дней) в licenseState проверялся ДО статуса revoked: ключ отозван на сервере, а PRO жил до конца
// grace. Жёсткий отказ онлайн-проверки обязан снимать PRO сразу; grace — только когда сети нет.
const LICENSE_HARD_REASONS = Object.freeze([
  'revoked',
  // DH2249-AL01: те же терминальные причины, что HARD_DENY_REASONS (hwid-license.js) и словарь DH2059-J (server-license-v2.js): already_revoked/not_active — жёсткий вердикт сервера, а не «нет сети» с сохранением PRO до конца grace.
  'already_revoked',
  'not_active',
  'expired',
  'frozen',
  'bound_to_other_pc',
  'unknown_key',
  'bad_request',
  // CG02-230: словарь DH2059-J целиком дошёл до pr228: прямой отказ сервера по ключу — не «нет сети» с grace.
  'bad_key_checksum',
  'unknown_status',
  'unknown_plan',
  // DH1009-EL04: словарь HARD_DENY целиком (кроме rate_limited/ weak_fingerprint/turnstile_failed — им grace положен): прямой отказ сервера по ключу — не «нет сети» с сохранением PRO.
  'email_verification_required',
  'resets_exhausted',
  'trial_expired',
  // П25CE-OS04: завершённая деактивация — жёсткий, но восстанавливаемый вердикт.
  'deactivated',
  'already_deactivated',
]); // ПDO12-230
// CG03-230: только отзыв — tombstone. Остальные жёсткие причины (заморозка, срок, seat, опечатка, нераспознанный статус/тариф) восстанавливаемы: статус = причина, онлайн-ok возвращает PRO сам.
const LICENSE_REVOKED_REASONS = Object.freeze(['revoked', 'already_revoked']);
const LICENSE_HARD_MESSAGES = Object.freeze({
  bound_to_other_pc: 'Ключ привязан к другому ПК. PRO отключён. Для переноса деактивируйте ключ на старом ПК кнопкой «Деактивировать» на вкладке «Лицензия» и активируйте тот же ключ на новом; продавцу напишите, только если старый ПК недоступен.',
  expired:
    'Срок действия ключа истёк — PRO отключён. Продлите ключ у продавца: после продления приложение проверит ключ само и вернёт PRO, вводить ключ заново не нужно.',
  frozen:
    'Ключ временно заморожен — PRO отключён. Напишите продавцу: после разморозки приложение проверит ключ само и вернёт PRO.',
  not_active:
    'Ключ сейчас не активен — PRO отключён. Напишите продавцу: после активации на сервере приложение проверит ключ само и вернёт PRO.',
  unknown_key:
    'Сохранённый ключ сервер не знает — PRO отключён. Проверьте ключ и введите его заново на вкладке «Лицензия».',
  bad_request:
    'Сохранённый ключ сервер отклонил по формату — PRO отключён. Проверьте ключ посимвольно и введите его заново на вкладке «Лицензия».',
  bad_key_checksum:
    'Сохранённый ключ с опечаткой: контрольная часть не совпала — PRO отключён. Введите ключ посимвольно на вкладке «Лицензия».',
  unknown_status: 'Статус ключа на сервере не распознан — PRO отключён. Напишите продавцу.',
  unknown_plan: 'Тариф ключа на сервере не распознан — PRO отключён. Напишите продавцу.',
  email_verification_required:
    'Ключу нужна проверка email — PRO отключён. Напишите продавцу: после проверки приложение проверит ключ само и вернёт PRO.',
  resets_exhausted:
    'Бесплатные сбросы привязки ключа закончились — PRO отключён. Напишите продавцу.',
  trial_expired: 'Пробный период закончился — PRO отключён. Активируйте приложение ключом.',
  deactivated:
    'Ключ деактивирован на этом ПК — PRO отключён. Для повторной активации введите тот же ключ на вкладке «Лицензия».',
  already_deactivated:
    'Ключ уже деактивирован на этом ПК — PRO отключён. Для повторной активации введите тот же ключ на вкладке «Лицензия».',
});
const LICENSE_REVOKE_MESSAGE =
  'Сохранённый ключ отозван — PRO отключён. Если у вас есть другой, текущий ключ, введите его на вкладке «Лицензия»: отозванный ключ сам не заменится. Нет текущего — обратитесь к продавцу.';

function applyLicenseValidation(license, outcome, nowMs) {
  // JV10-230: бросающие геттеры license/outcome не роняют проверку.
  const safe = (obj, k) => {
    try {
      return obj != null ? obj[k] : undefined;
    } catch (_e) {
      return undefined;
    }
  };
  const lic = {};
  if (license && typeof license === 'object') {
    for (const k of Object.keys(license)) {
      const v = safe(license, k);
      if (v !== undefined) lic[k] = v;
    }
  }
  const o = outcome && typeof outcome === 'object' ? outcome : {};
  let atMs = strictNum(nowMs);
  // JV17-230: метка в секундах (1.7e9) — не 1970 год в revokedAt.
  if (atMs != null && atMs >= 1e9 && atMs < 1e11) atMs *= 1000;
  // П25CE-OS02: штамп монотонный — откат часов не двигает lastOnlineCheckAt назад; прежний вне 2020–2100 якорем не становится.
  const prevRaw = safe(license, 'lastOnlineCheckAt');
  const prevMs = parseServerTsMs(prevRaw); // П28LI28 (LL05): наивное/локальное — не якорь, секунды — тот же момент
  const prevOk = Number.isFinite(prevMs) && prevMs >= Date.UTC(2020, 0, 1) && prevMs <= Date.UTC(2100, 0, 1) ? prevMs : 0;
  const at = new Date(Math.max(atMs != null && atMs > 0 && atMs <= 8640000000000000 ? atMs : Date.now(), prevOk)).toISOString();
  // ES09: reason/kind канонизируются (регистр/пробелы сервера).
  const kindRaw = safe(o, 'kind');
  const reasonRaw = safe(o, 'reason');
  const kind = typeof kindRaw === 'string' ? kindRaw.trim().toLowerCase() : kindRaw;
  const reason = typeof reasonRaw === 'string' ? reasonRaw.trim().toLowerCase() : reasonRaw;
  if (kind === 'revoked' || LICENSE_REVOKED_REASONS.includes(reason)) {
    lic.status = 'revoked';
    lic.revokedCheck = 'revoked';
    lic.revokedAt = at;
    lic.lastOnlineCheckAt = at;
    delete lic.licenseReason;
    return {
      license: lic,
      pro: false,
      revoked: true,
      hard: true,
      reason: reason || 'revoked',
      // JV17-230: сообщение сервера verbatim пользователю не показываем (фишинг/HTML/мегабайт) — только свой текст по причине.
      message: LICENSE_REVOKE_MESSAGE,
    };
  }
  if (LICENSE_HARD_REASONS.includes(reason)) {
    // CG03-230: не revoked-tombstone: причина видна как статус, PRO снят, но периодическая проверка продолжается и онлайн-ok восстанавливает доступ без ручной переактивации.
    lic.status = reason;
    lic.revokedCheck = reason;
    lic.licenseReason = reason;
    lic.lastOnlineCheckAt = at;
    delete lic.revokedAt;
    return {
      license: lic,
      pro: false,
      revoked: false,
      hard: true,
      reason,
      message: LICENSE_HARD_MESSAGES[reason] || LICENSE_REVOKE_MESSAGE, // reason из allowlist (П23CM-HL02)
    };
  }
  // ПДОВ230/P0-D: revoked не воскрешает ok/unreachable; PRO только с ключом/keyId.
  const stN = typeof lic.status === 'string' ? lic.status.trim().toLowerCase() : lic.status;
  if (isLicenseRevoked(license) || LICENSE_REVOKED_REASONS.includes(stN)) {
    lic.status = lic.revokedCheck = 'revoked';
    return { license: lic, pro: false, revoked: true, hard: true, message: LICENSE_REVOKE_MESSAGE };
  }
  const keyOk = typeof lic.key === 'string' && lic.key.trim();
  const hasId = !!(keyOk || (lic.serverImported && lic.keyId));
  if (kind === 'ok' && hasId) {
    lic.status = 'active';
    lic.revokedCheck = 'ok';
    delete lic.licenseReason;
    delete lic.revokedAt;
    Object.assign(lic, { onlineChecked: true, lastOnlineCheckAt: at });
    const keyExp = safe(o, 'keyExpiresAt'); // П24BA-MC04: продлённый срок
    // П25BZ-OE10: мусорный срок (0, 9e15, строка) не даёт Pro и не попадает в запись; секунды нормализуются, null — бессрочный, отсутствие поля — прежний срок записи.
    if (keyExp !== undefined) {
      const expMs = keyExp === null ? null : parseServerTsMs(keyExp); /* DH2159D16-ZJH04 ISO/строка/секунды — тот же момент единым разбором */
      if (
        expMs !== null &&
        !(Number.isFinite(expMs) && expMs >= Date.UTC(2020, 0, 1) && expMs <= Date.UTC(2100, 0, 1))
      ) {
        lic.status = typeof stN === 'string' && stN ? stN : 'frozen';
        lic.revokedCheck = 'unavailable';
        delete lic.onlineChecked;
        lic.expiresAt = null; // чистка границ как cleanExpiresAt
        return { license: lic, pro: false, revoked: false, reason: 'bad_expiry', message: '' };
      } // П25BZ-OE10
      lic.expiresAt = expMs;
      if (expMs !== null && expMs <= Date.parse(at)) { /* DH2159D16-ZJH05 истёкший срок Pro не даёт, grace срок не продлевает */
        lic.status = 'expired';
        lic.revokedCheck = 'expired';
        lic.licenseReason = 'expired';
        return { license: lic, pro: false, revoked: false, hard: true, reason: 'expired', message: LICENSE_HARD_MESSAGES.expired };
      }
    } else if (lic.expiresAt != null) { /* DH2159D16-ZJH05 прежний срок записи в прошлом — тот же вердикт без поля исхода */
      const storedExpMs = parseServerTsMs(lic.expiresAt);
      if (Number.isFinite(storedExpMs) && storedExpMs <= Date.parse(at)) {
        lic.status = 'expired';
        lic.revokedCheck = 'expired';
        lic.licenseReason = 'expired';
        lic.expiresAt = storedExpMs;
        return { license: lic, pro: false, revoked: false, hard: true, reason: 'expired', message: LICENSE_HARD_MESSAGES.expired };
      }
    }
    return { license: lic, pro: true, revoked: false, message: '' };
  }
  // CG03-230: восстанавливаемый жёсткий статус недоступность сети не затирает в unavailable и grace ему не даёт: PRO ждёт онлайн-ok.
  if (LICENSE_HARD_REASONS.includes(stN)) {
    lic.status = stN;
    lic.revokedCheck = stN;
    lic.licenseReason = stN;
    return { license: lic, pro: false, revoked: false, hard: true, reason: stN, message: '' };
  }
  if (kind === 'hard')
    return { license: lic, pro: false, revoked: false, hard: true, reason, message: '' }; // П23CM-HL03
  lic.revokedCheck = 'unavailable'; // grace только активной лицензии с ключом
  const grace = kind !== 'ok' && stN === 'active' && hasId; /* DH1354D16-ZDS06 статус нормализован (регистр/пробелы), как соседние проверки */
  return { license: lic, pro: grace, revoked: false, message: '' };
}

function isLicenseRevoked(license) {
  // FY02-230: регистр/пробелы сервера не воскрешают отозванный ключ.
  const norm = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : v);
  const safe = (k) => {
    try {
      return license != null ? license[k] : undefined;
    } catch (_e) {
      return undefined;
    }
  };
  // П23CM-HL03: already_revoked — тот же отзыв-tombstone, что revoked.
  const isRev = (v) => LICENSE_REVOKED_REASONS.includes(norm(v));
  return !!license && [safe('status'), safe('revokedCheck')].some(isRev);
}

// Сводка двух онлайн-источников в один outcome для applyLicenseValidation: revoked.json канала + серверная валидация. Жёсткий отказ любого источника побеждает.
function licenseOutcomeFromChecks(revokedFlag, server) {
  // ES08: флаг/причина в строковой форме с другим регистром — тот же отзыв.
  const flag =
    revokedFlag === true ||
    revokedFlag === 1 ||
    (typeof revokedFlag === 'string' &&
      ['true', '1', 'yes'].includes(revokedFlag.trim().toLowerCase()));
  if (flag) return { kind: 'revoked' };
  const reasonRaw = (() => {
    try {
      return server ? server.reason : undefined;
    } catch (_e) {
      return undefined;
    }
  })();
  const reason = typeof reasonRaw === 'string' ? reasonRaw.trim().toLowerCase() : reasonRaw;
  // ПЛИЦМАКС-230: противоречие pro:true + жёсткая причина — жёсткий отказ, а не ok (как GC11 в server-license-v2): воскрешение отозванного ключа таким ответом невозможно.
  if (LICENSE_HARD_REASONS.includes(reason)) {
    return {
      kind: 'hard',
      reason: reason,
      message: LICENSE_HARD_MESSAGES[reason] || LICENSE_REVOKE_MESSAGE, // reason из allowlist (П23CM-HL02)
    };
  }
  const proRaw = (() => {
    try {
      return server ? server.pro : undefined;
    } catch (_e) {
      return undefined;
    }
  })();
  // П25BZ-OE10: Pro с причиной отказа/неопределённости (rate_limited, неизвестная будущая) — не успешная проверка; успех — Pro без причины или с явной ok-причиной.
  if (proRaw === true && ![undefined, null, '', ...LICENSE_OK_REASONS].includes(reason)) // П28MH28 (MH07)
    return { kind: 'unreachable', reason };
  // biome-ignore format: компактно (лимит 600 строк)
  if (proRaw === true) { let keyExpiresAt; try { keyExpiresAt = server ? server.keyExpiresAt : undefined; } catch (_e) { keyExpiresAt = undefined; } return { kind: 'ok', keyExpiresAt: keyExpiresAt }; } // П24BA-MC04
  // ПCG5-230: «не отозван» без подтверждения сервера — не online-ok: недоступный сервер не записывается как успешная проверка.
  return { kind: 'unreachable' };
}

// ---------- 19/20. Крестик и трей ---------- 19: при «Выход» X позволял закрыть главное окно, но скрытый виджет держал процесс: window-all-closed не наступал, приложение жило в трее
// — выглядело как сворачивание. Решение — явный quit. 20: tray.setContextMenu на Windows перехватывает и левый клик (меню вместо toggle).
// Меню — только по right-click.
// П23BS-GD01: одна нормализация поведения закрытия для всех
// потребителей (close-обработчик, радио-меню трея, window-all-closed,
// загрузка/сохранение настроек): ' TRAY '/' ASK ' из импортированного
// store — те же tray/ask, а не молчаливый hide/exit.
function normalizeCloseBehavior(behavior) {
  const b = typeof behavior === 'string' ? behavior.trim().toLowerCase() : behavior;
  return b === 'tray' || b === 'ask' ? b : 'exit';
}
function closeAction(behavior, quitting) {
  // JV13-230: строка 'false' — не «выходим»: только boolean true.
  if (quitting === true) return 'allow';
  const b = normalizeCloseBehavior(behavior);
  if (b === 'tray') return 'hide';
  if (b === 'ask') return 'ask';
  return 'quit'; // 'exit' и любое неизвестное — выход, дефолт пользователя
}
// ПВ п.9: исход диалога «Спрашивать»: 0=в трей, 1=выйти, 2=отмена. Запоминание — только при явной галочке, для обоих выборов (раньше запоминался только трей, «Выйти+запомнить» молча терялся).
function closeDialogOutcome(response, checkboxChecked, trayAvailable) {
  if (trayAvailable !== true) return response === 0 ? { action: 'quit', remember: checkboxChecked === true ? 'exit' : null } : { action: 'cancel', remember: null }; /* DH2126D16-ZIX05 живой трей — только строго true, undefined/строка не трей */
  if (response === 0) return { action: 'tray', remember: checkboxChecked === true ? 'tray' : null };
  if (response === 1) return { action: 'quit', remember: checkboxChecked === true ? 'exit' : null };
  return { action: 'cancel', remember: null };
}
function trayClickAction(state) {
  const st = state || {};
  // JV13-230: только boolean true/false — 'false'-строка из store не считается ни видимостью, ни фокусом, ни режимом виджета.
  if (st.widgetMode === true || st.mainMinimized === true) return 'show-main';
  // П23BS-GD09: прячем только заведомо активное окно; видимое с
  // неизвестным фокусом (undefined/'false'-строка) клик призывает.
  if (st.mainVisible === true && st.mainFocused === true) return 'hide-main';
  return 'show-main';
}

module.exports = {
  exactNickMatch,
  sortPlayersByExact,
  pickExactPlayer,
  normalizeRecent,
  recordRecent,
  clearRecent,
  TRANSIENT_UPDATE_STEPS,
  clearStaleUpdateState,
  receiverHealthUrl,
  receiverVerdict,
  snapshotFailDetail,
  snapshotMismatchDetail,
  recentPerfFromHistory,
  DIAG_MIN_INTERVAL_MS,
  diagShouldRun,
  diagHistoryPush,
  isKnownLegacyExtra,
  LICENSE_HARD_REASONS,
  LICENSE_REVOKED_REASONS,
  LICENSE_HARD_MESSAGES,
  LICENSE_REVOKE_MESSAGE,
  applyLicenseValidation,
  isLicenseRevoked,
  licenseOutcomeFromChecks,
  normalizeCloseBehavior,
  closeAction,
  closeDialogOutcome,
  trayClickAction,
};

// ПDJ4-230: наружу — копия, push в экспорт не whitelist-ит evil.exe.
Object.defineProperty(module.exports, 'KNOWN_LEGACY_EXTRAS', {
  enumerable: true,
  get: () => Object.freeze(KNOWN_LEGACY_EXTRAS.slice()), // ПDO12-230
});
