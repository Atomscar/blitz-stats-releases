// Blitz Stats — (c) 2026 Atomscar. Все права защищены.
// Защита (2.1.10.18): код обфусцирован, исходник на сайте не публикуется
// (см. tools/build-web.sh и .vercelignore). Копирование и распространение
// без письменного разрешения владельца запрещено. См. LICENSE.
try {
  console.info(
    '%cBlitz Stats © 2026 · Все права защищены. Код защищён от копирования.',
    'color:#f59e0b;font-weight:bold',
  );
} catch (e) {}
// Проприетарный код: копирование, распространение и использование без
// письменного разрешения владельца запрещено. См. LICENSE.
// Blitz Stats — веб-адаптер (замена Electron-моста window.blitz).
// Статический сайт: то же состояние и та же логика, что и в .exe (main.js),
// но вместо IPC — localStorage + прямые запросы к Wargaming API из браузера.
// Секретов в коде НЕТ, и это осознанно: application_id НЕ вшит.
// Проверено по исходникам .exe (~/workspace/blitz-stats-exe-v2/src-build/):
// там WG_AUTH_APP_ID = '' — ключа в коде нет, его вводил сам пользователь
// локально на своём ПК. Встроить общий ключ в публичный репозиторий нельзя:
// любой посетитель сайта увидел бы его в исходниках, а Wargaming отзывает
// ключи при злоупотреблении и лимит запросов у ключа общий на всех.
// Поэтому живые данные — только со своим бесплатным ключом (один раз,
// кабинет разработчика Wargaming). Без ключа и без выбранного аккаунта
// сайт открывается пустым — демо-данных на сайте нет.
// Ключ пользователя хранится только в localStorage этого браузера и уходит
// только на сервера Wargaming. Честно (dev-security P0): localStorage НЕ
// шифруется — ключ лежит открытым текстом, его может прочитать любой,
// у кого есть доступ к этому браузеру/компьютеру. На общем компьютере
// ключ вводить не стоит. CORS у WG API разрешён (Access-Control-Allow-Origin: *).
// Демо-данных на сайте НЕТ: без ключа и без выбранного аккаунта сайт
// открывается пустым, чужие данные нигде не подставляются.
// Канал обновлений — ТОТ ЖЕ, что и у .exe: GitHub latest.yml
// https://raw.githubusercontent.com/Atomscar/blitz-stats-releases/main/latest.yml
// (см. checkUpdates). Лицензия всегда активна.
('use strict');

// IA/DHW-230: функции, извлекаемые proof-тестами (IA), де-алиасированы —
// bsW*-алиасы там НЕ возвращать, иначе срез падает ReferenceError.
const bsWa = Array.isArray,
  bsWk = Object.keys,
  bsWe = Object.entries,
  bsWv = Object.values,
  bsWx = Math.max,
  bsWn = Math.min,
  bsWr = Math.round,
  bsWf = Math.floor,
  bsWb = Math.abs,
  bsWp = JSON.parse,
  bsWj = JSON.stringify,
  bsWd = Date.now,
  bsWu = encodeURIComponent,
  bsWi = isFinite,
  bsWG = Number.isFinite,
  bsWI = Number.isInteger,
  bsWS = String,
  bsWN = Number,
  bsWl = () => localStorage;
const WEB_VERSION = '2.3.0';
const UPDATE_BASE = 'https://raw.githubusercontent.com/Atomscar/blitz-stats-releases/main';
// ---------- Журнал ошибок сайта (dev-security P0) ----------
// Совместимо с пакетом github-ops2/error-reports (web-error-log.js,
// блок А): те же имена (redactErrorText, logSiteError, BlitzErrorLog)
// и тот же ключ localStorage ('blitzstats-error-log-v1'). При применении
// полного пакета ops2 (свой приёмник отчётов + кнопка «Сообщить о проблеме»)
// этот блок заменяется его блоком А целиком; повторно НЕ вставлять —
// перехватчики защищены флагом __blitzErrorTrapInstalled от двойной
// регистрации, а имена совпадают намеренно. Приёмник отчётов и кнопка репорта
// здесь НЕ дублируются — они живут только в пакете ops2.
// Журнал пишется ВСЕГДА, независимо от согласий: локальные данные
// браузера, никуда сами не отправляются. Секреты из записей вычищаются.
var ERROR_LOG_KEY = 'blitzstats-error-log-v1'; // журнал ошибок (только этот браузер)
var ERROR_LOG_MAX = 50; // храним последние 50 ошибок
var HEX32_RE = /[0-9a-f]{32}/gi; // Wargaming application_id — 32 hex-символа подряд (и похожие ключи)
var SECRET_KEY_RE =
  // GE09-230: licenseKey/sessionId/otp/jwt/pwd/authCode/pin и родня — тоже секреты.
  /(["']?(?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey)["']?\s*[:=])[A-Za-z0-9_-]{0,64}(?:application[_-]?id|api[_-]?key|access[_-]?token|refresh[_-]?token|ai[_-]?key|gemini[_-]?key|password|passwd|pwd|passphrase|secret|token|authorization|auth|bearer|cookie|license[_-]?key|licence[_-]?key|license|licence|session|otp|totp|jwt|pin|mfa[_-]?code|seed[_-]?words|seed[_-]?phrase|salt|key[_-]?material|hwid)[A-Za-z0-9_-]{0,64}["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;&}\]]+)/gi; // KX29-230: префиксные ключи, allowlist жив
function redactErrorText(text) {
  var out = String(text || '');
  try {
    var exact = [];
    if (typeof store !== 'undefined' && store && store.settings) {
      [store.settings.apiKey, store.settings.aiKey, store.settings.geminiKey].forEach((v) => {
        if (typeof v === 'string' && v.length >= 8) exact.push(v);
      });
    }
    exact.forEach((k) => {
      out = out.split(k).join('[скрыто: ключ]');
    });
  } catch (e) {
    /* чистка не должна ронять запись (store ещё не загружен) */
  }
  out = out.replace(/(Authorization\s*[:=]\s*)(?:Basic|Bearer|Digest)\s+\S+/gi, '$1[скрыто]');
  out = out.replace(/\b(?:Basic|Bearer)\s+[A-Za-z0-9+/=_-]{4,}/g, '[скрыто]');
  out = out.replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^/\s@]+@/gi, '$1[скрыто]@');
  out = out.replace(SECRET_KEY_RE, '$1[скрыто]');
  out = out.replace(HEX32_RE, '[скрыто: похож на ключ]');
  return out;
}
var errorLog = []; // в памяти; зеркало — в localStorage (ERROR_LOG_KEY)
function loadErrorLog() {
  try {
    var raw = JSON.parse(localStorage.getItem(ERROR_LOG_KEY) || '[]');
    if (Array.isArray(raw))
      errorLog = raw
        .filter((e) => e && typeof e.message === 'string')
        .slice(0, ERROR_LOG_MAX)
        .map((e) =>
          Object.assign({}, e, {
            // GE10-230: type и extra-объект чистятся так же, как message.
            type: typeof e.type === 'string' ? redactErrorText(e.type) : 'error',
            message: redactErrorText(e.message),
            stack: typeof e.stack === 'string' ? redactErrorText(e.stack) : '',
            url: typeof e.url === 'string' ? redactErrorText(e.url) : '',
            extra:
              typeof e.extra === 'string'
                ? redactErrorText(e.extra)
                : e.extra && typeof e.extra === 'object'
                  ? redactErrorText(JSON.stringify(e.extra))
                  : '',
          }),
        );
  } catch (e) {
    errorLog = [];
  }
}
function persistErrorLog() {
  try {
    localStorage.setItem(ERROR_LOG_KEY, JSON.stringify(errorLog.slice(0, ERROR_LOG_MAX)));
  } catch (e) {
    try {
      errorLog = errorLog.slice(0, 25);
      localStorage.setItem(ERROR_LOG_KEY, JSON.stringify(errorLog));
    } catch (e2) {
      /* приватный режим — журнал живёт только в памяти */
    }
  }
}
var ERROR_LOG_TTL_MS = 30 * 24 * 60 * 60 * 1000;
function pruneErrorLog() {
  try {
    var cutoff = Date.now() - ERROR_LOG_TTL_MS;
    var futureCap = Date.now() + 3600000; // IA32-230: будущая дата не обходит TTL
    errorLog = errorLog.filter((e) => {
      var t = Date.parse(e && e.ts);
      return Number.isFinite(t) && t >= cutoff && t <= futureCap;
    });
  } catch (e) {}
}
function logSiteError(type, message, stack, extra) {
  try {
    var entry = {
      ts: new Date().toISOString(),
      type: redactErrorText(String(type || 'error')).slice(0, 100), // IA31-230: секрет и в type
      message: redactErrorText(message || 'неизвестная ошибка').slice(0, 500),
      stack: stack ? redactErrorText(stack).slice(0, 2000) : '',
      url: redactErrorText(location.pathname || '').slice(0, 300), // EB21: query (?player=/?clan=) в журнал не пишется
      extra: extra ? redactErrorText(JSON.stringify(extra)).slice(0, 500) : '',
    };
    errorLog.unshift(entry);
    pruneErrorLog(); // EB21: TTL 30 дней
    if (errorLog.length > ERROR_LOG_MAX) errorLog.length = ERROR_LOG_MAX;
    persistErrorLog();
    return entry;
  } catch (e) {
    return null;
  }
}
loadErrorLog();
pruneErrorLog();
persistErrorLog();
// Глобальный перехват. Ошибки загрузки картинок/ресурсов сюда НЕ попадают:
// у них нет e.message — фильтр ниже их отсекает, журнал не захламляется.
// Сам перехват никогда не роняет сайт: всё в try/catch, а запись в журнал
// идёт и тогда, когда отправка отчётов выключена.
if (!window.__blitzErrorTrapInstalled) {
  window.__blitzErrorTrapInstalled = true;
  window.addEventListener('error', (e) => {
    try {
      if (!e || !e.message) return; // ресурсная ошибка (картинка/шрифт) — не ошибка JS
      logSiteError('error', e.message, (e.error && e.error.stack) || '', {
        line: (e.lineno || '') + ':' + (e.colno || ''),
        file: (e.filename || '').split('/').slice(-1)[0],
      });
      reportErrorToDev('Error', e.message, (e.error && e.error.stack) || '');
    } catch (err) {
      /* перехватчик не должен ронять страницу */
    }
  });
  window.addEventListener('unhandledrejection', (e) => {
    try {
      var r = (e && e.reason) || 'неизвестная ошибка промиса';
      var msg = r && r.message ? r.message : bsWS(r);
      logSiteError('rejection', msg, (r && r.stack) || '', null);
      reportErrorToDev('UnhandledRejection', msg, (r && r.stack) || '');
    } catch (err) {
      /* ignore */
    }
  });
}
// ---------- Самодиагностика + автоотчёты (веб 2.1.11.3) ----------
// Модуль — diagnostics-web.js (BlitzDiagnostics), грузится в index.html
// ДО web-blitz.min.js. Если его нет (старый кэш) — сайт работает как
// раньше, просто без диагностики: все вызовы ниже защищены DIAG==null.
// Отчёты уходят на живой приёмник из diagnostics-web.js
// (https://blitz-stats-error-reports.atomscar1.workers.dev/report;
// недоступен — только локальная очередь).
// Выключатель — settings.errorReporting (по умолчанию ВЫКЛ: opt-in, Y07).
var DIAG = typeof BlitzDiagnostics !== 'undefined' ? BlitzDiagnostics : null;
// EB01: DNT/GPC — сигнал браузера «не отслеживать» трактуется как
// отсутствие согласия: онлайн-ИИ и автоотчёты не работают, даже если
// галочка когда-то была включена (ручная диагностика по кнопке — можно).
function privacySignal() {
  try {
    return (
      navigator.globalPrivacyControl === true ||
      navigator.doNotTrack === '1' ||
      window.doNotTrack === '1'
    );
  } catch (e) {
    return false;
  }
}
var CONSENT_VERSION = '1.3'; // EB14: версия политики, на которую дано согласие
function stampConsent() {
  try {
    store.settings.consentAt = new Date().toISOString();
    store.settings.consentVersion = CONSENT_VERSION;
  } catch (e) {}
}
function ageConfirmedOk() {
  try {
    return store.settings.ageConfirmed === true;
  } catch (e) {
    return false;
  }
}
// EB04/05/15: онлайн-ИИ только при явном включении + подтверждении
// возраста + без DNT/GPC. Проверяется в каждом провайдере (EB05:
// отзыв согласия посреди цепочки останавливает следующие шаги).
function aiConsentOk() {
  try {
    return store.settings.aiEnabled === true && ageConfirmedOk() && !privacySignal();
  } catch (e) {
    return false;
  }
}
var diagPageLoadAt = bsWd();
var diagResults = [];
var diagHistory = [];
var diagCounters = (() => {
  try {
    return DIAG
      ? DIAG.loadCounters(bsWl())
      : { battlesSeen: 0, refreshes: 0, errors: 0, uptimeSec: 0 };
  } catch (e) {
    return { battlesSeen: 0, refreshes: 0, errors: 0, uptimeSec: 0 };
  }
})();
var diagLogTail = []; // последние ~30 очищенных строк консоли/ошибок (только в памяти)
function diagSaveCounters() {
  try {
    if (DIAG) DIAG.saveCounters(bsWl(), diagCounters);
  } catch (e) {}
}
function diagSecrets() {
  try {
    return [store.settings.apiKey, store.settings.aiKey, store.settings.geminiKey].filter(
      (v) => typeof v === 'string' && v,
    );
  } catch (e) {
    return [];
  }
}
function diagEnabled() {
  try {
    return (
      !!DIAG &&
      !privacySignal() &&
      store &&
      store.settings &&
      store.settings.errorReporting === true
    );
  } catch (e) {
    return false;
  }
}
function diagUptimeSec() {
  return bsWx(0, bsWr((bsWd() - diagPageLoadAt) / 1000));
}
function diagCountersNow() {
  return {
    battlesSeen: diagCounters.battlesSeen | 0,
    refreshes: diagCounters.refreshes | 0,
    errors: diagCounters.errors | 0,
    uptimeSec: diagUptimeSec(),
  };
}
function diagPushLogTail(line) {
  try {
    var clean = DIAG ? DIAG.scrubText(bsWS(line || ''), diagSecrets()) : bsWS(line || '');
    if (!clean) return;
    diagLogTail.push(clean.slice(0, 500));
    if (diagLogTail.length > 50) diagLogTail.splice(0, diagLogTail.length - 50);
  } catch (e) {}
}
// Хвост журнала для отчёта: строки консоли + последние ошибки журнала.
function diagLogTailForReport() {
  var tail = diagLogTail.slice(-30);
  try {
    var fromLog = (errorLog || []).slice(0, 10).map((e) => '[' + e.type + '] ' + e.message);
    tail = fromLog.reverse().concat(tail).slice(-30);
  } catch (e) {}
  return tail;
}
// Консоль — в хвост журнала (очищенная, без секретов). Оригиналы сохраняются.
try {
  ['error', 'warn'].forEach((m) => {
    var orig = console[m];
    if (typeof orig !== 'function' || orig.__blitzDiagWrapped) return;
    var wrapped = function () {
      try {
        diagPushLogTail(
          Array.prototype.slice
            .call(arguments)
            .map((a) => bsWS(a && a.message ? a.message : a))
            .join(' '),
        );
      } catch (e) {}
      try {
        return orig.apply(console, arguments);
      } catch (e) {}
    };
    wrapped.__blitzDiagWrapped = true;
    console[m] = wrapped;
  });
} catch (e) {}
function diagCtx() {
  var accountId = null;
  try {
    accountId =
      (store.account && store.account.account_id) || bsWN(store.settings.accountId) || null;
  } catch (e) {}
  return {
    apiKey: (() => {
      try {
        return store.settings.apiKey || '';
      } catch (e) {
        return '';
      }
    })(),
    region: (() => {
      try {
        return store.settings.region || 'eu';
      } catch (e) {
        return 'eu';
      }
    })(),
    accountId: accountId,
    snapshotBaseUrl:
      typeof ServerSnapshots !== 'undefined' && ServerSnapshots.BASE_URL
        ? ServerSnapshots.BASE_URL
        : undefined,
  };
}
async function diagInstallIdHash() {
  try {
    return await DIAG.getInstallIdHash(bsWl());
  } catch (e) {
    try {
      return DIAG.simpleHash64('fallback-' + diagPageLoadAt);
    } catch (e2) {
      return '';
    }
  }
}
async function sendDiagReport(kind, err) {
  if (!DIAG || !diagEnabled()) return { sent: false, reason: 'disabled' };
  try {
    var report = DIAG.buildReport({
      kind: kind,
      version: WEB_VERSION,
      installId: await diagInstallIdHash(),
      diagnostics: diagResults,
      counters: diagCountersNow(),
      error: err || null,
      logTail: diagLogTailForReport(),
      secrets: diagSecrets(),
      masteryDiag: (() => {
        try {
          return store.lastMasteryDiag || null;
        } catch (e) {
          return null;
        }
      })(), // 2.1.11.3: сетевая диагностика знаков — в каждом отчёте, очищенная, до 8 КиБ
    });
    var r = await DIAG.sendReport(report, {
      fetchFn: fetch,
      storage: bsWl(),
      enabled: diagEnabled,
    }); // Y08: живая проверка согласия, не константа
    if (kind === 'error' && (r.sent || bsWS(r.reason || '').indexOf('queued') !== -1)) {
      diagCounters.errors += 1;
      diagSaveCounters();
    }
    return r;
  } catch (e) {
    return { sent: false, reason: 'build-failed' };
  }
}
// kind='work' — проверки + отчёт о работе; иначе — только проверки.
async function runDiagnosticsAndReport(kind) {
  if (!DIAG) return { ok: false, reason: 'no-module', message: 'Модуль диагностики не загружен.' };
  try {
    diagResults = await DIAG.runDiagnostics(fetch, diagCtx());
    try {
      diagHistory = DIAG.saveHistory(bsWl(), diagResults);
    } catch (e) {}
  } catch (e) {
    diagResults = [
      {
        id: 'wg-api',
        title: 'Wargaming API',
        status: 'fail',
        detail: 'Проверка не запустилась: ' + (e.message || 'ошибка'),
        checkedAt: new Date().toISOString(),
      },
    ];
  }
  if (diagEnabled()) {
    try {
      await DIAG.flushQueue({ fetchFn: fetch, storage: bsWl(), enabled: diagEnabled });
    } catch (e) {}
    if (kind === 'work') {
      try {
        await sendDiagReport('work', null);
      } catch (e) {}
    }
  }
  try {
    broadcast();
  } catch (e) {}
  return { ok: true, results: diagResults };
}
function reportErrorToDev(name, message, stack) {
  try {
    if (!DIAG || !diagEnabled()) return;
    diagPushLogTail('[' + (name || 'Error') + '] ' + (message || ''));
    sendDiagReport('error', {
      name: name || 'Error',
      message: message || 'неизвестная ошибка',
      stack: stack || '',
    });
  } catch (e) {}
}
function diagNoteBattles(n) {
  diagCounters.battlesSeen = (diagCounters.battlesSeen | 0) + (n > 0 ? n : 0);
  diagSaveCounters();
}
// Успешное обновление данных: счётчик + (при ручном) повтор проверок.
function diagNoteRefresh(force) {
  diagCounters.refreshes = (diagCounters.refreshes | 0) + 1;
  diagSaveCounters();
  if (force && diagEnabled()) runDiagnosticsAndReport(null); // EB07: авто-проверки сети — только с согласием
}
function diagnosticsState() {
  var queueLen = 0;
  try {
    queueLen = DIAG ? DIAG.loadQueue(bsWl()).length : 0;
  } catch (e) {}
  return {
    results: diagResults,
    worst: DIAG ? DIAG.worstStatus(diagResults) : 'unknown', // CZW20: нет модуля != всё хорошо
    history: diagHistory,
    counters: diagCountersNow(),
    errorReporting: (() => {
      try {
        return store.settings.errorReporting === true;
      } catch (e) {
        return false;
      }
    })(),
    endpointConfigured: DIAG ? DIAG.endpointConfigured() : false,
    queueLength: queueLen,
  };
}
function errorLogText() {
  if (!errorLog.length) return 'Журнал ошибок пуст — ошибок пока не записано.';
  return errorLog
    .slice(0, 20)
    .map((e) => {
      var line = e.ts + ' [' + e.type + '] ' + e.message;
      if (e.stack) line += '\n' + e.stack.split('\n').slice(0, 5).join('\n');
      return line;
    })
    .join('\n---\n');
}
function copyErrorLog() {
  var text =
    'Blitz Stats ' +
    WEB_VERSION +
    ' — журнал ошибок (' +
    new Date().toLocaleString('ru-RU') +
    ')\n' +
    errorLogText();
  function fallback() {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try {
        ok = document.execCommand('copy');
      } catch (e) {
        /* ignore */
      }
      document.body.removeChild(ta);
      return ok;
    } catch (e) {
      return false;
    }
  }
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(
        () => true,
        () => fallback(),
      );
    }
  } catch (e) {
    /* ignore */
  }
  return Promise.resolve(fallback());
}
// Публичное API для проверки в консоли браузера:
// window.BlitzErrorLog.log() — последние ошибки; .text() — текст журнала;
// .copy() — скопировать журнал. Отправка отчётов и кнопка репорта —
// только в пакете github-ops2/error-reports (здесь не дублируются).
window.BlitzErrorLog = {
  log: () => errorLog.slice(),
  text: errorLogText,
  copy: copyErrorLog,
};
// 2.1.10.23: ИГРОВОЙ ДЕНЬ. «Сегодня», база дня, снимки и сессия считаются
// НЕ по календарной дате UTC (старый new Date().toISOString().slice(0,10)
// давал неверный день: в 01:00 по Киеву UTC-дата уже «завтра», а в игре
// день ещё не сменился), а по игровому дню: локальная дата со сдвигом
// 05:00 — день начинается в 05:00, как в игре. ВСЕ места, где раньше был
// toISOString().slice(0,10) для «сегодня», обязаны вызывать gameDay().
const GAME_DAY_START_HOUR = 5;
function gameDay(d) {
  const x = d == null ? new Date() : new Date(d); // CZW34: 0 = epoch, не сегодня
  if (isNaN(x.getTime())) return '';
  x.setHours(x.getHours() - GAME_DAY_START_HOUR);
  const p = (n) => (n < 10 ? '0' + n : '' + n);
  return (
    String(x.getFullYear()).padStart(4, '0') + '-' + p(x.getMonth() + 1) + '-' + p(x.getDate())
  );
}
// ПЧАС1-230: сдвиг игрового дня КАЛЕНДАРНО, как gameDayShift в exe.
// Elapsed-ms (Date.now()-days*864e5) через DST давал период 6 или 8
// дней вместо 7 и расходился с exe дважды в год.
function gameDayShift(dateStr, days) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
  if (!m) return '';
  const d = new Date(0);
  d.setHours(12, 0, 0, 0);
  d.setFullYear(+m[1], +m[2] - 1, +m[3]);
  if (d.getFullYear() !== +m[1] || d.getMonth() !== +m[2] - 1 || d.getDate() !== +m[3]) return '';
  d.setDate(d.getDate() + (Number.isFinite(days) ? Math.trunc(days) : 0));
  const p = (n) => (n < 10 ? '0' + n : '' + n);
  return (
    String(d.getFullYear()).padStart(4, '0') + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())
  );
}
// Снимки и история боёв хранятся не дольше этого срока (2.1.10.23).
// 2.1.10.28: снимки — 400 дней (окно «365 дней» иначе невозможно:
// при обрезке 120 дней годовой прирост не из чего было считать).
// История боёв — по-прежнему 120 дней (pruneBattleHistory отдельно).
const STORE_HISTORY_DAYS = 120;
const SNAPSHOT_HISTORY_DAYS = 400;
const API_REFRESH_MS = 60000; // троттлинг под-видов по умолчанию; реальный интервал — settings.refreshIntervalMs (2.1.9.6), см. apiThrottleMs()
// 2.1.9.6: под-виды (отслеживание, техника, взвод, танки сессии) троттлятся тем же интервалом, что выбрал пользователь, а не жёсткой минутой.
function apiThrottleMs() {
  // GE08-230: «вручную» (0) — без авто-троттлинга под-видов: обновление
  // только по действию пользователя, а не молча раз в минуту.
  return refreshIntervalMs();
}
const INTERVAL_OPTIONS = [5000, 30000, 60000, 120000, 300000, 0]; // 2.1.9.6: добавлен интервал 5 секунд
// 2.1.10.28 (п.56): Recent Performance — последние N одиночных боёв.
// Объявлено ЗДЕСЬ (а не в секции Recent, строка ~3160), потому что
// sanitizeStore (строка ~212, вызывается при загрузке хранилища) уже
// читает RECENT_OPTIONS: объявление ниже точки загрузки давало TDZ
// ReferenceError при КАЖДОЙ загрузке страницы — catch в загрузке
// подменял store на DEFAULT_STORE, и сайт терял ключ/аккаунт/карьеру
// (найдено потоком 2, 10 Dec 2026, по падению Playwright smoke 3/3).
const RECENT_OPTIONS = [50, 100, 500, 1000];
const SOUND_VARIANTS = ['off', 'standard', 'coin', 'bell', 'laser', 'click']; // 2.1.10.18: варианты звуков уведомлений (синтез Web Audio, без файлов); 'off' — по умолчанию
const TRACK_COLUMN_KEYS = [
  'battles',
  'wins',
  'winrate',
  'damage',
  'damageReceived',
  'frags',
  'deaths',
  'lossrate',
  'shots',
  'hits',
  'survival',
  'winSurvival',
  'xp',
  'battleTime',
  'misses',
  'deathRate',
  'capture',
  'totalDamage',
  'totalDamageReceived',
  'droppedCapture',
  'totalFrags',
  'totalDeaths',
  'losses',
  'totalShots',
  'totalHits',
  'survived',
  'winSurvived',
  'totalXp',
  'totalBattleTime',
  'damageRatio',
  'kdRatio',
  'accuracy',
  'inaccuracy',
  'totalMisses',
  'deathsTotal',
  'mastery',
];
const BGFX_VARIANTS = ['off', 'sparks', 'fire', 'smoke', 'snow', 'rain', 'aurora']; // 2.1.10.10: варианты анимированного фона; aurora — CSS-градиенты без canvas (0 JS/кадр)
function refreshIntervalMs() {
  const v = store && store.settings && store.settings.refreshIntervalMs;
  return INTERVAL_OPTIONS.includes(v) ? v : 60000;
}
function refreshIntervalLabel() {
  const v = refreshIntervalMs();
  return v === 0
    ? 'вручную'
    : v === 5000
      ? '5 секунд'
      : v === 30000
        ? '30 секунд'
        : v === 120000
          ? '2 минуты'
          : v === 300000
            ? '5 минут'
            : '1 минута';
}
const UPDATE_CHECK_MS = 6 * 60 * 60 * 1000; // авто-проверка обновлений каждые 6 часов
const STORE_KEY = 'blitz-stats-web-v1';
const REGIONS = { eu: 'EU', na: 'NA', asia: 'Asia' };
function apiHost(region) {
  return region === 'na'
    ? 'api.wotblitz.com'
    : region === 'asia'
      ? 'api.wotblitz.asia'
      : 'api.wotblitz.eu';
}

// 2.1.10.28 (п.99/294): CHANGELOG больше НЕ в бандле (было 82 КБ текста
// в web-blitz.min.js). Единственный источник — CHANGELOG.md; сайт грузит
// changelog.json лениво при открытии (loadChangelog, ниже) и кэширует.
// Генерация: node tools/sync-changelog-json.js. При ошибке загрузки —
// честная запись-заглушка вместо пустой модалки.
let CHANGELOG_CACHE = null;
let CHANGELOG_LOAD_PROMISE = null;
async function loadChangelog() {
  if (CHANGELOG_CACHE) return CHANGELOG_CACHE;
  if (CHANGELOG_LOAD_PROMISE) return CHANGELOG_LOAD_PROMISE;
  CHANGELOG_LOAD_PROMISE = (async () => {
    try {
      const text = await fetchJson('changelog.json?v=' + WEB_VERSION, 10000);
      const data = JSON.parse(text);
      if (!Array.isArray(data) || !data.length) throw new Error('пустой changelog');
      CHANGELOG_CACHE = data;
    } catch (e) {
      // GE07-230: ошибка не кэшируется навсегда — следующий вызов повторит загрузку.
      CHANGELOG_LOAD_PROMISE = null;
      return [
        {
          version: WEB_VERSION,
          date: '',
          items: [
            'Список изменений не загрузился (нет сети или файл недоступен) — обновите страницу и попробуйте снова.',
          ],
        },
      ];
    }
    CHANGELOG_LOAD_PROMISE = null;
    return CHANGELOG_CACHE;
  })();
  return CHANGELOG_LOAD_PROMISE;
}
function getChangelogSync() {
  return CHANGELOG_CACHE || [];
}

// ---------- Хранилище (localStorage вместо store.json) ----------
// 2.1.8.1: чтение хранилища — в try/catch + проверка типов каждого поля.
// localStorage у пользователя может содержать что угодно: демо-состояние
// 2.1.7, оборванный JSON, значения не тех типов (строка вместо массива).
// Без проверки любой такой сюрприз ронял getState()/render() — и сайт
// открывался пустой тёмной страницей. Битые поля чинятся значениями
// по умолчанию, а не роняют загрузку.
const DEFAULT_STORE = {
  schemaVersion: 1,
  settings: {
    apiKey: '',
    nickname: '',
    region: 'eu',
    theme: 'battle',
    colorScheme: 'dark',
    uiTheme: 'premium',
    colorblind: false,
    accent: 'orange',
    uiStyle: 'classic',
    animatedBg: false,
    bgFxVariant: 'off',
    widgetSize: 'medium',
    widgetOpacity: 0.92,
    widgetStatsOpacity: 1,
    widgetScale: 1,
    widgetTiltFree: false,
    widgetIcons: false,
    widgetRows: null,
    aiKey: '',
    geminiKey: '',
    aiEnabled: false,
    ageConfirmed: false,
    consentAt: null,
    consentVersion: null,
    ollama: false,
    betaChannel: false,
    recentNicknames: [],
    refreshIntervalMs: 60000,
    sound: 'off',
    confetti: true,
    errorReporting: false,
    soundVolume: 100,
  },
  account: null,
  career: null,
  topTanks: [],
  session: null,
  sessionBattles: [],
  goals: [],
  widgetView: 'main',
  widgetPos: null,
  mode: 'regular',
  period: 'all',
  muted: false,
  lastFetchAt: null,
  lastUpdateCheckAt: null,
  lastUpdateCheckMessage: '',
  updateAvailable: null,
  updateNotifiedVersion: null,
  lastSeenVersion: null,
  pcRelease: null,
  tracking: null,
  sessionTanksBase: null,
  trackingColumns: ['battles', 'winrate', 'wins', 'damage'],
  tankMeta: {},
  battleHistory: [],
  lastBattle: null,
  maxBattleDamage: 0,
  maxBattleFrags: 0,
  maxBattleXp: 0,
  lastBattleTime: null,
  lastFetchStatus: null,
  masteryByTank: {},
  celebrated: {},
  lastMasteryDiag: null,
  lastMasteryDiagCache: null,
  dailyGoals: { targetBattles: 0, targetWinrate: 0 },
  dailyBase: null,
  duo: null,
  wgAuth: null,
  snapshots: {},
  serverSnapshots: null,
  lastServerSnapsFetchAt: null,
  aiAnalysis: null,
  achievements: null,
  achMeta: null,
  customPeriod: null,
  recentN: 100,
  encycloInfo: null,
  tankSnapshots: {},
  masterySnapshots: {},
  watchlist: [],
  averagesMeta: null,
  clanStats: null,
  medalsFull: null,
  aiCoach: null,
};
function isPlainObj(v) {
  return v !== null && typeof v === 'object' && !bsWa(v);
}
function sanitizeStore(s) {
  const d = DEFAULT_STORE;
  if (!isPlainObj(s)) return JSON.parse(JSON.stringify(d));
  const out = Object.assign({}, d, s);
  // п.271: версионирование схемы store. Старый store без schemaVersion —
  // схема 0; v0 -> v1 — без изменений данных, только штамп версии
  // (миграции полей — в sanitize ниже, по месту). Будущая версия не
  // стирается: неизвестные поля переживают sanitize как есть.
  // IA34-230: будущая схема не понижается молча до 1 (комментарий выше).
  out.schemaVersion =
    Number.isSafeInteger(s.schemaVersion) && s.schemaVersion >= 1 ? s.schemaVersion : 1;
  out.settings = isPlainObj(s.settings)
    ? Object.assign({}, d.settings, s.settings)
    : Object.assign({}, d.settings);
  for (const k of [
    'apiKey',
    'nickname',
    'region',
    'theme',
    'accent',
    'uiStyle',
    'widgetSize',
    'aiKey',
    'geminiKey',
  ])
    if (typeof out.settings[k] !== 'string') out.settings[k] = d.settings[k];
  // 2.1.10.11: светлая/тёмная схема — только из белого списка, чужое чинится тёмной.
  if (!['dark', 'light'].includes(out.settings.colorScheme)) out.settings.colorScheme = 'dark';
  if (!['premium', 'military', 'neon', 'light', 'emerald', 'ice'].includes(out.settings.uiTheme))
    out.settings.uiTheme = out.settings.colorScheme === 'light' ? 'light' : 'premium'; // ПCY-230
  if (typeof out.settings.colorblind !== 'boolean') out.settings.colorblind = false; // Premium Look 1.0.0: режим для дальтоников
  if (typeof out.settings.widgetOpacity !== 'number' || isNaN(out.settings.widgetOpacity))
    out.settings.widgetOpacity = d.settings.widgetOpacity;
  else out.settings.widgetOpacity = Math.max(0, Math.min(1, out.settings.widgetOpacity)); // 2.1.9.6: честные 0–100%
  // 2.1.9.7: прозрачность статистики виджета — отдельный ползунок, независим от фона.
  if (typeof out.settings.widgetStatsOpacity !== 'number' || isNaN(out.settings.widgetStatsOpacity))
    out.settings.widgetStatsOpacity = d.settings.widgetStatsOpacity;
  else out.settings.widgetStatsOpacity = Math.max(0, Math.min(1, out.settings.widgetStatsOpacity));
  // 2.1.10.0: анимированный фон — булево, по умолчанию ВЫКЛЮЧЕН.
  if (typeof out.settings.animatedBg !== 'boolean') out.settings.animatedBg = false;
  // 2.1.10.10: вариант анимированного фона — только из белого списка.
  // Старые настройки (был только animatedBg=true) переезжают на 'fire'
  // — тот самый вид «искры + огонь», что был при «Вкл».
  if (!BGFX_VARIANTS.includes(out.settings.bgFxVariant))
    out.settings.bgFxVariant = out.settings.animatedBg ? 'fire' : 'off';
  out.settings.animatedBg = out.settings.bgFxVariant !== 'off';
  // 2.1.10.18: звук уведомлений — только из белого списка, по умолчанию 'off' (выключено).
  if (!SOUND_VARIANTS.includes(out.settings.sound)) out.settings.sound = 'off';
  // 2.1.9.6: интервал автообновления — 5 / 30 сек / 1 / 2 / 5 мин / 0 (вручную).
  // widget-v2: масштаб 50–200%, tilt-free, иконки, конструктор строк.
  if (typeof out.settings.widgetScale !== 'number' || isNaN(out.settings.widgetScale))
    out.settings.widgetScale = 1;
  else
    out.settings.widgetScale = Math.min(
      2,
      Math.max(0.5, Math.round(out.settings.widgetScale * 20) / 20),
    );
  if (typeof out.settings.widgetTiltFree !== 'boolean') out.settings.widgetTiltFree = false;
  if (typeof out.settings.widgetIcons !== 'boolean') out.settings.widgetIcons = false;
  if (typeof out.settings.errorReporting !== 'boolean') out.settings.errorReporting = false; // Y07: автоотчёты — только opt-in в настройках
  if (typeof out.settings.soundVolume !== 'number' || isNaN(out.settings.soundVolume))
    out.settings.soundVolume = 100;
  else out.settings.soundVolume = Math.max(0, Math.min(100, Math.round(out.settings.soundVolume)));
  if (!Array.isArray(out.settings.widgetRows)) out.settings.widgetRows = null;
  if (!INTERVAL_OPTIONS.includes(out.settings.refreshIntervalMs))
    out.settings.refreshIntervalMs = d.settings.refreshIntervalMs;
  if (!['eu', 'na', 'asia'].includes(out.settings.region)) out.settings.region = 'eu';
  if (!['battle', 'metal', 'sunset', 'classic'].includes(out.settings.theme))
    out.settings.theme = 'battle';
  // 2.1.10.2: цвет акцента и стиль — только из белого списка, чужое значение чинится дефолтом.
  if (!['orange', 'blue', 'green', 'purple', 'red'].includes(out.settings.accent))
    out.settings.accent = 'orange';
  if (!['classic', 'rounded', 'strict'].includes(out.settings.uiStyle))
    out.settings.uiStyle = 'classic';
  if (!['compact', 'medium', 'wide'].includes(out.settings.widgetSize))
    out.settings.widgetSize = 'medium';
  // 2.1.8.5: история ников — массив строк, максимум 5, без дублей.
  out.settings.recentNicknames = [
    ...new Set(
      (Array.isArray(s.settings && s.settings.recentNicknames) ? s.settings.recentNicknames : [])
        .filter((x) => typeof x === 'string' && x.trim() && x.trim().length <= 24)
        .map((x) => x.trim()),
    ),
  ].slice(0, 5); // IA33-230: без дублей, как обещает комментарий
  out.account = isPlainObj(s.account)
    ? Object.assign({}, s.account, {
        nickname: typeof s.account.nickname === 'string' ? s.account.nickname : '',
        region: ['eu', 'na', 'asia'].includes(s.account.region)
          ? s.account.region
          : out.settings.region,
      })
    : null;
  out.career = isPlainObj(s.career) ? s.career : null;
  // 2.1.10.23: закэшированные топ-танки без метки masteryVer посчитаны
  // версиями ≤2.1.10.21, где баг раздувал любой знак до «Мастера» (все
  // танки — «M», скриншот 10.12.2026 11:08). Такие строки лишаем mastery
  // (честное «—»/без значка), а не показываем неверный «M»: живой refetch
  // при рабочем ключе пересчитает знаки за ≤5 минут. Без ключа знаки в
  // топе недоступны — честно «—», а не мусор из старого кэша.
  out.topTanks = Array.isArray(s.topTanks)
    ? s.topTanks
        .filter((r) => isPlainObj(r))
        .map((r) =>
          r.mastery != null && !r.masteryVer ? Object.assign({}, r, { mastery: null }) : r,
        )
    : [];
  out.sessionBattles = Array.isArray(s.sessionBattles) ? s.sessionBattles : [];
  out.goals = Array.isArray(s.goals) ? s.goals : [];
  out.trackingColumns =
    Array.isArray(s.trackingColumns) && s.trackingColumns.length
      ? [...new Set(s.trackingColumns.filter((x) => TRACK_COLUMN_KEYS.includes(x)))].slice(0, 8)
      : d.trackingColumns.slice();
  if (!out.trackingColumns.length) out.trackingColumns = d.trackingColumns.slice();
  out.session = isPlainObj(s.session)
    ? Object.assign(
        {},
        s.session,
        (() => {
          const cnt = (v) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0);
          const battles = cnt(s.session.battles);
          return {
            startedAt: typeof s.session.startedAt === 'string' ? s.session.startedAt : null,
            baseBattles: cnt(s.session.baseBattles),
            baseDamage: cnt(s.session.baseDamage),
            baseWins: cnt(s.session.baseWins),
            battles,
            wins: Math.min(cnt(s.session.wins), battles),
            damage: cnt(s.session.damage),
          };
        })(),
      )
    : null;
  out.tracking = isPlainObj(s.tracking) ? s.tracking : null;
  // 2.1.8.5: база танков сессии — снимок tanks/stats на начало сессии.
  out.sessionTanksBase =
    isPlainObj(s.sessionTanksBase) && isPlainObj(s.sessionTanksBase.tanks)
      ? s.sessionTanksBase
      : null;
  out.duo = isPlainObj(s.duo) ? s.duo : null;
  out.tankMeta = isPlainObj(s.tankMeta) ? s.tankMeta : {};
  // 2.1.10.23: снимки и история — не старше 120 дней (обрезка при
  // загрузке, при записи и при сохранении — см. pruneSnapshots/
  // pruneBattleHistory/saveStore). Старое хранилище чистится само.
  // 2.1.10.28: снимки — 400 дней (SNAPSHOT_HISTORY_DAYS), история
  // боёв — 120 дней, чтобы окно «365 дней» было достижимо.
  out.snapshots = pruneSnapshots(isPlainObj(s.snapshots) ? s.snapshots : {});
  out.battleHistory = Array.isArray(s.battleHistory) ? pruneBattleHistory(s.battleHistory) : [];
  // 2.1.10.18: кэш серверных снимков (только публичная статистика) и
  // время последней загрузки — иначе периоды снова станут локальными.
  out.serverSnapshots = isPlainObj(s.serverSnapshots) ? s.serverSnapshots : null;
  // 2.1.10.28: произвольный период {from, to} (даты YYYY-MM-DD),
  // N для Recent Performance, свежесть энциклопедии.
  out.customPeriod =
    isPlainObj(s.customPeriod) &&
    typeof s.customPeriod.from === 'string' &&
    typeof s.customPeriod.to === 'string'
      ? { from: s.customPeriod.from, to: s.customPeriod.to }
      : null;
  out.recentN = RECENT_OPTIONS.includes(s.recentN) ? s.recentN : 100;
  out.encycloInfo = isPlainObj(s.encycloInfo) ? s.encycloInfo : null;
  if (typeof s.lastServerSnapsFetchAt !== 'number') out.lastServerSnapsFetchAt = null;
  out.dailyGoals = isPlainObj(s.dailyGoals)
    ? {
        targetBattles:
          typeof s.dailyGoals.targetBattles === 'number' &&
          Number.isSafeInteger(s.dailyGoals.targetBattles) &&
          s.dailyGoals.targetBattles >= 0
            ? s.dailyGoals.targetBattles
            : 0,
        targetWinrate:
          typeof s.dailyGoals.targetWinrate === 'number' && isFinite(s.dailyGoals.targetWinrate)
            ? Math.max(0, Math.min(100, s.dailyGoals.targetWinrate))
            : 0,
      }
    : Object.assign({}, d.dailyGoals);
  out.widgetPos =
    isPlainObj(s.widgetPos) && isFinite(s.widgetPos.x) && isFinite(s.widgetPos.y)
      ? { x: Math.round(s.widgetPos.x), y: Math.round(s.widgetPos.y) }
      : null;
  out.dailyBase = isPlainObj(s.dailyBase) ? s.dailyBase : null;
  out.wgAuth = isPlainObj(s.wgAuth) ? s.wgAuth : null;
  out.aiAnalysis = isPlainObj(s.aiAnalysis) ? s.aiAnalysis : null;
  // 2.1.9.1: награды — заработанные медали {items:[{id,count}],updatedAt}
  // и энциклопедия наград {id:{name,image,imageBig,section,order,...}}.
  out.achievements = isPlainObj(s.achievements) ? s.achievements : null;
  out.achMeta = isPlainObj(s.achMeta) ? s.achMeta : null;
  out.lastBattle = isPlainObj(s.lastBattle) ? s.lastBattle : null;
  out.updateAvailable = isPlainObj(s.updateAvailable) ? s.updateAvailable : null;
  out.pcRelease = isPlainObj(s.pcRelease) ? s.pcRelease : null; // 2.1.8.6: версия+размер .exe из канала latest.yml
  if (!['regular', 'rated'].includes(s.mode)) out.mode = 'regular';
  // MAXB1-230: 60/365/custom не теряются при перезагрузке
  if (!['session', 'today', 'week', 'month', 'days60', 'year', 'custom', 'all'].includes(s.period))
    out.period = 'all';
  if (typeof s.muted !== 'boolean') out.muted = false;
  out.maxBattleDamage =
    typeof s.maxBattleDamage === 'number' &&
    Number.isSafeInteger(s.maxBattleDamage) &&
    s.maxBattleDamage >= 0 &&
    s.maxBattleDamage <= 20000
      ? s.maxBattleDamage
      : 0;
  // 2.1.10.23: рекорды фрагов/опыта за бой и last_battle_time (лёгкая
  // проверка перед тяжёлым обновлением) + статус последнего обновления
  // (для баннера «показаны данные от HH:MM»).
  out.maxBattleFrags =
    typeof s.maxBattleFrags === 'number' &&
    Number.isSafeInteger(s.maxBattleFrags) &&
    s.maxBattleFrags >= 0 &&
    s.maxBattleFrags <= 7
      ? s.maxBattleFrags
      : 0;
  out.maxBattleXp =
    typeof s.maxBattleXp === 'number' &&
    Number.isSafeInteger(s.maxBattleXp) &&
    s.maxBattleXp >= 0 &&
    s.maxBattleXp <= 10000
      ? s.maxBattleXp
      : 0;
  if (typeof s.lastBattleTime !== 'number') out.lastBattleTime = null;
  out.lastFetchStatus =
    isPlainObj(s.lastFetchStatus) && typeof s.lastFetchStatus.ok === 'boolean'
      ? s.lastFetchStatus
      : null;
  // 2.1.10.24: последние известные знаки (masteryByTank) — переживают
  // перезагрузку. Храним только m>0 с датой; мусор версий ≤2.1.10.21
  // сюда НЕ попадает (там любой знак был раздут до «M», см. getState
  // топа ниже). Диагностика последнего запроса знаков — тоже в store.
  out.masteryByTank = {};
  if (isPlainObj(s.masteryByTank))
    for (const [k, v] of Object.entries(s.masteryByTank)) {
      const id = Number(k);
      if (
        Number.isSafeInteger(id) &&
        id > 0 &&
        v &&
        typeof v === 'object' &&
        Number.isInteger(v.m) &&
        v.m >= 1 &&
        v.m <= 4
      )
        out.masteryByTank[id] = { m: v.m, at: typeof v.at === 'string' ? v.at : null };
    }
  // 2.1.10.25: ПОДСЕВ из закэшированных топ-танков С меткой версии.
  // Строки с masteryVer посчитаны логикой ≥2.1.10.22 (степени верные, не
  // раздутый «все — Мастер» мусор ≤2.1.10.21) — их знаки достойны стать
  // последними известными. Если ключ отозван и живой запрос невозможен,
  // знаки из кэша топа не теряются. Строки без метки сюда не попадают.
  if (Array.isArray(s.topTanks))
    for (const r of s.topTanks) {
      if (
        r &&
        typeof r === 'object' &&
        r.masteryVer &&
        Number.isInteger(r.mastery) &&
        r.mastery >= 1 &&
        r.mastery <= 4
      ) {
        const id = Number(r.tankId);
        if (Number.isSafeInteger(id) && id > 0 && !out.masteryByTank[id])
          out.masteryByTank[id] = { m: r.mastery, at: null };
      }
    }
  out.lastMasteryDiag = isPlainObj(s.lastMasteryDiag) ? s.lastMasteryDiag : null;
  // Конфетти: отпразднованные события (ключи kind:key -> дата) — переживают перезагрузку.
  out.celebrated = {};
  if (isPlainObj(s.celebrated))
    for (const [k, v] of Object.entries(s.celebrated)) {
      if (typeof k === 'string' && k.length < 120 && typeof v === 'string') out.celebrated[k] = v;
    }
  if (Object.keys(out.celebrated).length > 300) {
    Object.keys(out.celebrated)
      .slice(0, Object.keys(out.celebrated).length - 300)
      .forEach((k) => {
        delete out.celebrated[k];
      });
  }
  out.lastMasteryDiagCache = isPlainObj(s.lastMasteryDiagCache) ? s.lastMasteryDiagCache : null;
  if (!['main', 'session', 'career', 'mini', 'tanks', 'pre', 'post'].includes(s.widgetView))
    out.widgetView = 'main';
  return out;
}
let store;
let storeRestoredFromBak = null; // 'bak' — восстановлено из копии, 'none' — оба источника биты
try {
  // AL18: старые карантинные копии (полный store с ключами каждая)
  // чистятся при загрузке — остаётся только самая свежая.
  try {
    const corruptKeys = [];
    for (let i = 0; i < bsWl().length; i++) {
      const k = bsWl().key(i);
      if (k && k.startsWith(STORE_KEY + '.corrupt-')) corruptKeys.push(k);
    }
    corruptKeys.sort();
    corruptKeys.slice(0, -1).forEach((corruptKeyToRemove) => {
      try {
        bsWl().removeItem(corruptKeyToRemove);
      } catch (e) {}
    });
  } catch (e) {}
  const __primary = bsWl().getItem(STORE_KEY);
  const __bak = bsWl().getItem(STORE_KEY + '.bak');
  if (typeof BlitzStoreBackup !== 'undefined' && BlitzStoreBackup.loadWithBackup) {
    const __res = BlitzStoreBackup.loadWithBackup(__primary, __bak);
    if (__res.store) {
      store = sanitizeStore(__res.store);
      if (__res.restoredFrom === 'bak') {
        storeRestoredFromBak = 'bak';
        try {
          bsWl().setItem(BlitzStoreBackup.corruptKey(STORE_KEY), __primary || '');
        } catch (e) {} // битый оригинал — в карантин
        try {
          bsWl().setItem(STORE_KEY, bsWj(store));
        } catch (e) {} // восстановленное — сразу основное
      }
    } else {
      store = bsWp(bsWj(DEFAULT_STORE));
      if (__res.quarantine && __primary) {
        try {
          bsWl().setItem(BlitzStoreBackup.corruptKey(STORE_KEY), __primary);
        } catch (e) {}
      }
      // Первый запуск (хранилища вообще нет) — не 'none': баннер про
      // повреждение показывается только когда primary был и оказался бит.
      storeRestoredFromBak = __res.corrupt ? 'none' : null;
    }
  } else {
    let raw = {};
    try {
      raw = bsWp(__primary || '{}');
    } catch (e) {
      raw = {};
    }
    store = sanitizeStore(raw);
  }
} catch (e) {
  store = bsWp(bsWj(DEFAULT_STORE));
}
// 2.2.8 (А2 п.36): localStorage пуст/бит, а зеркало IndexedDB живо —
// восстановить store из зеркала и перегрузиться один раз (guard от лупа).
try {
  if (typeof BlitzDb !== 'undefined' && !sessionStorage.getItem('blitz-db-restored')) {
    BlitzDb.loadMirror()
      .then((loadedMirror) => {
        // FP07-230: loadMirror отдаёт {json, at}; свежесть — в shouldRestore.
        const mirrorJson = loadedMirror ? bsWS(loadedMirror.json || loadedMirror) : null;
        const mirrorAt = loadedMirror && loadedMirror.at ? loadedMirror.at : null;
        let primary = null;
        try {
          primary = bsWl().getItem(STORE_KEY);
        } catch (e) {}
        if (BlitzDb.shouldRestore(primary, mirrorJson, mirrorAt)) {
          try {
            bsWl().setItem(STORE_KEY, mirrorJson);
            // AL58: .bak обновляется тем же восстановленным store —
            // иначе следующее повреждение откатит к старому/битому .bak.
            try {
              bsWl().setItem(STORE_KEY + '.bak', mirrorJson);
            } catch (e) {}
            sessionStorage.setItem('blitz-db-restored', '1');
            location.reload();
          } catch (e) {}
        }
      })
      .catch(() => {});
  }
} catch (e) {}
// ---------- Обрезка хранилища (2.1.10.23) ----------
// Снимки: ключи — даты 'YYYY-MM-DD' (игровой день). Оставляем только
// последние STORE_HISTORY_DAYS дней от СЕГОДНЯШНЕГО игрового дня.
// История боёв: записи с полем at (ISO) — не старше того же срока.
function pruneSnapshots(snaps) {
  // ПСКАЛ13-230: будущие даты отбрасываются, cap — новейшие 400 дней
  // (раньше 5000 будущих дат проходили целиком).
  const out = {};
  if (!snaps || typeof snaps !== 'object') return out;
  const today = gameDay(bsWd());
  const cutoff = new Date(Date.parse(today) - (SNAPSHOT_HISTORY_DAYS - 1) * 864e5)
    .toISOString()
    .slice(0, 10);
  const tomorrow = new Date(Date.parse(today) + 864e5).toISOString().slice(0, 10);
  // ПDU-CZAS5-230: ключ — настоящий календарный день, не строка-сорт
  // ('2026-1-5'/'2026-02-31' не проходят).
  const validDay = (k) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(k);
    if (!m) return false;
    const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return (
      dt.getUTCFullYear() === +m[1] && dt.getUTCMonth() === +m[2] - 1 && dt.getUTCDate() === +m[3]
    );
  };
  bsWk(snaps)
    .filter((k) => validDay(k) && k >= cutoff && k <= tomorrow)
    .sort()
    .slice(-SNAPSHOT_HISTORY_DAYS)
    .forEach((k) => {
      out[k] = snaps[k];
    });
  return out;
}
function pruneBattleHistory(list) {
  // ПСКАЛ13-230: cap 2000 новейших + будущие записи отбрасываются.
  if (!Array.isArray(list)) return [];
  const cutoffMs = Date.now() - STORE_HISTORY_DAYS * 864e5;
  const futureMs = Date.now() + 3600000;
  const kept = list.filter((e) => {
    if (!e || (typeof e.at !== 'string' && typeof e.at !== 'number')) return false;
    const t = new Date(e.at).getTime();
    return t >= cutoffMs && t <= futureMs;
  });
  if (kept.length <= 2000) return kept;
  // IA27-230: новейшие по времени, а не последние в списке: список
  // может быть newest-first, slice(-2000) терял самые свежие бои.
  const newestIdx = new Set(
    kept
      .map((e, i) => [new Date(e.at).getTime(), i])
      .sort((a, b) => b[0] - a[0] || a[1] - b[1])
      .slice(0, 2000)
      .map((x) => x[1]),
  );
  return kept.filter((_, i) => newestIdx.has(i));
}
// ПСКАЛ12-230: аварийная quota-обрезка. Главный вес — tank/mastery
// снимки полным копированием; лечение — delta-компакция (день хранит
// только изменения, читатели carry-forward) + снимки/история до 30.
// Самодостаточна: только параметр и встроенные средства.
function pruneStoreForQuota(st) {
  if (!st || typeof st !== 'object') return st;
  const deltaCompact = (snaps) => {
    if (!snaps || typeof snaps !== 'object') return snaps;
    const dates = bsWk(snaps).sort().slice(-400);
    const out = {};
    const lastSeen = {};
    bsWk(snaps)
      .sort()
      .forEach((d) => {
        if (dates.length && d >= dates[0]) return;
        const day = snaps[d] && typeof snaps[d] === 'object' ? snaps[d] : {};
        bsWk(day).forEach((id) => {
          lastSeen[id] = day[id];
        });
      });
    dates.forEach((d, idx) => {
      const day = snaps[d] && typeof snaps[d] === 'object' ? snaps[d] : {};
      const kept = {};
      bsWk(day).forEach((id) => {
        const v = day[id];
        const prev = lastSeen[id];
        const changed =
          prev === undefined ||
          (v && typeof v === 'object'
            ? !prev || prev.b !== v.b || prev.w !== v.w || prev.d !== v.d
            : prev !== v);
        if (changed) kept[id] = v;
        lastSeen[id] = v;
      });
      if (idx === 0)
        bsWk(lastSeen).forEach((id) => {
          kept[id] = lastSeen[id];
        });
      if (bsWk(kept).length || idx === 0 || idx === dates.length - 1) out[d] = kept;
    });
    return out;
  };
  st.tankSnapshots = deltaCompact(st.tankSnapshots || {});
  st.masterySnapshots = deltaCompact(st.masterySnapshots || {});
  if (st.snapshots && typeof st.snapshots === 'object' && !bsWa(st.snapshots)) {
    const keys = bsWk(st.snapshots).sort().slice(-30);
    const kept = {};
    keys.forEach((k) => {
      kept[k] = st.snapshots[k];
    });
    st.snapshots = kept;
  }
  if (bsWa(st.snapshots)) st.snapshots = st.snapshots.slice(-30);
  if (bsWa(st.battleHistory)) st.battleHistory = st.battleHistory.slice(-30);
  if (bsWa(st.sessionArchive)) st.sessionArchive = st.sessionArchive.slice(-10);
  if (bsWa(st.replayFeed)) st.replayFeed = st.replayFeed.slice(0, 100);
  // Если всё ещё не влезает в ~2.4 МБ (primary+bak в quota ~5 МБ) —
  // режем старейшие дни снимков с re-baseline, минимум 60 дней.
  let guard = 0;
  while (guard++ < 20) {
    let size = 0;
    try {
      size = bsWj(st).length;
    } catch (e) {
      break;
    }
    if (size <= 2400000) break;
    const tankDates = bsWk(st.tankSnapshots || {}).sort();
    const masteryDates = bsWk(st.masterySnapshots || {}).sort();
    if (tankDates.length <= 60 && masteryDates.length <= 60) break;
    const dropWithBaseline = (snaps, dates) => {
      const drop = dates.slice(0, bsWx(1, bsWf(dates.length / 10)));
      const state = {};
      drop.forEach((d) => {
        const day = snaps[d] || {};
        bsWk(day).forEach((id) => {
          state[id] = day[id];
        });
        delete snaps[d];
      });
      const next = bsWk(snaps).sort()[0];
      if (next) snaps[next] = Object.assign({}, state, snaps[next]);
    };
    if (tankDates.length > 60) dropWithBaseline(st.tankSnapshots, tankDates);
    if (masteryDates.length > 60) dropWithBaseline(st.masterySnapshots, masteryDates);
  }
  return st;
}
// Оценка размера хранилища (байты JSON) — для контроля в getState().
function storeJsonSize() {
  try {
    return bsWj(store).length;
  } catch (e) {
    return 0;
  }
}
// 2.1.10.23: saveStore больше НЕ глотает QuotaExceededError молча.
// При переполнении: сначала чистим старые снимки (до 30 дней) и историю
// (до 30 записей) и пробуем ещё раз; не помогло — запоминаем ошибку в
// storeSaveError, её показывает видимый баннер в интерфейсе (getState
// отдаёт storageError). Приватный режим — как раньше, без баннера.
let storeSaveError = null;
function saveStore() {
  try {
    const __json = bsWj(store);
    bsWl().setItem(STORE_KEY, __json);
    let bakError = null;
    // AL17: .bak пишется только из валидного store (canWriteBackup),
    // мусор не перезатирает хорошую копию.
    try {
      if (typeof BlitzStoreBackup === 'undefined' || BlitzStoreBackup.canWriteBackup(__json)) {
        bsWl().setItem(STORE_KEY + '.bak', __json);
      } else {
        bakError = new Error('store не прошёл проверку резервной копии');
      }
    } catch (e) {
      bakError = e;
    } // ПТ-ЗАПИСЬ230: провал .bak не глотаем
    // 2.2.8 (А2 п.36): зеркало в IndexedDB (Dexie) — переживает очистку/
    // переполнение localStorage. Ключи вырезает сам mirrorStore внутри
    // (AL56: без второго parse+strip в wiring на каждое сохранение).
    // AL10: провал зеркала виден пользователю, а не молча устаревает.
    try {
      if (typeof BlitzDb !== 'undefined') {
        const mirrorJson = __json;
        BlitzDb.mirrorStore(mirrorJson)
          .then((ok) => {
            if (!ok && !storeSaveError) {
              storeSaveError = {
                message:
                  'Данные сохранены, но зеркало в IndexedDB записать не удалось — при повреждении основного хранилища восстановление может откатить к старым данным.',
                at: new Date().toISOString(),
              };
              try {
                broadcast();
              } catch (e) {}
            }
          })
          .catch(() => {});
      }
    } catch (e) {}
    storeSaveError = bakError
      ? {
          message:
            'Данные сохранены, но резервную копию записать не удалось (' +
            ((bakError && bakError.message) || bakError) +
            ') — при повреждении основного хранилища восстановить будет нечего.',
          at: new Date().toISOString(),
        }
      : null;
    return true;
  } catch (e) {
    const isQuota =
      e &&
      (e.name === 'QuotaExceededError' ||
        e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
        /quota/i.test(e.message || ''));
    if (isQuota) {
      try {
        pruneStoreForQuota(store); // ПСКАЛ12-230: delta tank/mastery + 30 дней
        const __json2 = bsWj(store);
        // AL57: сначала успешная запись primary, только потом зеркало —
        // иначе обрезанный store затрёт полное зеркало при провале обеих.
        bsWl().setItem(STORE_KEY, __json2);
        let bakError2 = null;
        try {
          if (typeof BlitzStoreBackup === 'undefined' || BlitzStoreBackup.canWriteBackup(__json2)) {
            bsWl().setItem(STORE_KEY + '.bak', __json2);
          } else {
            bakError2 = new Error('store не прошёл проверку резервной копии');
          }
        } catch (e) {
          bakError2 = e;
        }
        try {
          if (typeof BlitzDb !== 'undefined') {
            const mirrorJson2 = __json2;
            BlitzDb.mirrorStore(mirrorJson2)
              .then((ok) => {
                if (!ok && !storeSaveError) {
                  storeSaveError = {
                    message:
                      'Данные сохранены после очистки старых снимков, но зеркало в IndexedDB записать не удалось — восстановление может откатить к старым данным.',
                    at: new Date().toISOString(),
                  };
                  try {
                    broadcast();
                  } catch (e) {}
                }
              })
              .catch(() => {});
          }
        } catch (e3) {}
        storeSaveError = bakError2
          ? {
              message:
                'Данные сохранены после очистки старых снимков, но резервную копию записать не удалось — хранилище браузера почти переполнено.',
              at: new Date().toISOString(),
            }
          : null;
        return true;
      } catch (e2) {
        /* ниже — видимая ошибка */
      }
      storeSaveError = {
        message:
          'Хранилище браузера переполнено — новые данные (снимки, история боёв) не сохраняются. Очистите старые данные в настройках или в хранилище браузера.',
        at: new Date().toISOString(),
      };
      return false;
    }
    // ПТ-ЗАПИСЬ230: приватный режим/заблокированное хранилище — видимая
    // ошибка, а не тихая потеря ключа и данных после перезагрузки.
    storeSaveError = {
      message:
        'Браузер запретил сохранение данных (приватный режим или хранилище заблокировано) — ключ и статистика не переживут перезагрузку страницы. Разрешите хранилище для этого сайта или выйдите из приватного режима.',
      at: new Date().toISOString(),
    };
    return false;
  }
}
// Миграция 2.1.8: демо-снимок удалён с сайта. Если в этом браузере сохранилось
// старое демо-состояние (демо-аккаунт / снимок от 8 дек 2026), очистить его,
// чтобы сайт открылся пустым, а не показывал чужие данные после ввода ключа.
// 2.1.8.1: миграция — в try/catch: её падение тоже не должно ронять загрузку.
try {
  if (store.demo || (store.career && /демо/i.test(store.career.sourceLabel || ''))) {
    store.account = null;
    store.career = null;
    store.topTanks = [];
    store.tracking = null;
    store.duo = null;
    store.sessionBattles = [];
    delete store.demo;
    try {
      bsWl().setItem(STORE_KEY, bsWj(store));
    } catch (e) {}
  }
} catch (e) {
  /* миграция не удалась — сайт всё равно должен открыться */
}
let topTanksError = null,
  vehiclesError = null;
let topTanksGen = 0; // 2.1.11.3 RACE: поколение загрузки топа — результат применяет только новейший вызов (см. fetchTopTanks)
let accountGen = 0; // 2.1.11.3 RACE: поколение выбора аккаунта — карьеру/сессию пишет только новейший selectAccount/loadKeylessAccount; устаревшие отбрасываются (см. selectAccount)
let achievementsView = null,
  achievementsError = null; // 2.1.9.1: награды/медали
let lastAchievementsLoadAt = 0; // 2.1.10.10: когда награды грузились в последний раз — автообновление не дёргает их каждый раз
if (!store.session)
  store.session = {
    startedAt: new Date().toISOString(),
    baseBattles: 0,
    baseDamage: 0,
    baseWins: 0,
    battles: 0,
    damage: 0,
    wins: 0,
  };

let trackingView = null,
  vehiclesView = null,
  duoView = null;
// 2.1.8.5: «Сессия по танкам» — вид на лету (не в localStorage, считается
// из базы сессии и текущих tanks/stats).
let sessionTanksView = null,
  sessionTanksError = null,
  sessionTanksInFlight = false,
  lastSessionTanksFetch = 0;
let lastApiFetch = 0,
  apiInFlight = false,
  lastTrackingFetch = 0,
  trackingInFlight = false,
  lastTopTanksFetchAt = 0;
// 2.1.10.28 (п.281): backoff лимита WG — 2→8→30 с; wgRateLimitedUntil —
// пауза автообновления (ручное обновление паузой не блокируется).
const WG_RATE_LIMIT_DELAYS_MS = [2000, 8000, 30000];
let wgRateLimitedUntil = 0;
function noteRateLimit(pauseMs) {
  // Infinity/NaN — не пауза навсегда/никогда: дефолт 30 с, потолок 5 мин.
  const pause = bsWG(pauseMs) && pauseMs > 0 ? bsWn(pauseMs, 300000) : 30000;
  wgRateLimitedUntil = bsWd() + pause;
  if (wgRateLimitedUntil > masteryRateLimitedUntil) masteryRateLimitedUntil = wgRateLimitedUntil;
}
let lastVehiclesFetch = 0,
  vehiclesInFlight = false,
  lastDuoFetch = 0,
  duoInFlight = false;
let updateCheckInFlight = null;
let updateCheckRetryTimer = null; // п.283: один ретрай через 5 мин при сбое проверки канала
const stateListeners = [],
  progressListeners = [];
function broadcast() {
  const s = getState();
  stateListeners.forEach((cb) => {
    try {
      cb(s);
    } catch (e) {}
  });
}
// ПО-230: несколько вкладок — store другой вкладки принимается через
// storage event (reset не воскресает, last-writer не затирает молча),
// автообновление делает только leader-вкладка (lock в localStorage).
const TAB_ID = 'tab-' + bsWd().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
function isRefreshLeader() {
  try {
    const raw = bsWl().getItem('blitz-stats-web-leader');
    const cur = raw ? bsWp(raw) : null;
    const now = bsWd();
    // ПDL7-230: at из будущего (битые часы/другая вкладка) не блокирует
    // лидерство на сутки — такой lock считается протухшим.
    const atOk = cur && typeof cur.at === 'number' && bsWi(cur.at) && cur.at <= now + 5000;
    if (!cur || cur.id === TAB_ID || !atOk || now - cur.at > 45000) {
      bsWl().setItem('blitz-stats-web-leader', bsWj({ id: TAB_ID, at: now }));
      // EV22-230: re-read po zapisie — rownolegla karta mogla nadpisac lock.
      try {
        const verify = bsWp(bsWl().getItem('blitz-stats-web-leader') || 'null');
        return !!(verify && verify.id === TAB_ID);
      } catch (e) {
        return true;
      }
    }
    return false;
  } catch (e) {
    return true;
  }
}
try {
  window.addEventListener('storage', (e) => {
    if (!e) return;
    // ПDL7-230: clear()/removeItem в другой вкладке — сброс и здесь,
    // иначе эта вкладка воскресит стёртый store при следующем saveStore.
    if (e.key === null || (e.key === STORE_KEY && e.newValue == null)) {
      accountGen += 1;
      store = sanitizeStore(null);
      broadcast();
      return;
    }
    if (e.key !== STORE_KEY || !e.newValue) return;
    try {
      const next = sanitizeStore(bsWp(e.newValue));
      const prevAccount = store.account && store.account.account_id;
      const nextAccount = next.account && next.account.account_id;
      if (prevAccount !== nextAccount) accountGen += 1; // in-flight старой вкладки не запишет stale
      store = next;
      broadcast();
    } catch (err) {
      /* битый store другой вкладки не принимаем */
    }
  });
} catch (e) {}

// ---------- Сеть ----------
// fetchJson: один запрос с таймаутом. Ошибка — throw Error:
//   'HTTP <статус>' — сервер ответил ошибкой;
//   TypeError/AbortError/DOMException — сеть недоступна или таймаут.
// 2.1.11.1 (п.163): глобальный лимитер WG API — не больше 10 запросов
// в любую секунду (rolling window, все регионы api.wotblitz.*).
// Без него загрузка энциклопедии/достижений пачками давала до 14 запросов
// в секунду (поймано тестом stream4 163) — прямой путь к 429.
// Работает и под fake timers (setTimeout), и в реальном времени.
const WG_REQ_TIMES = [];
const WG_MAX_PER_SEC = 10;
let WG_LAST_START = 0; // 2.1.11.1: минимум 100 мс между стартами — иначе
// при одновременном истечении 10 меток следующая пачка уходит burst'ом
// (12 запросов в секунду поймано тестом stream4 163 при чистом окне).
// 2.1.11.1 (п.163): 110 мс, а не 100 — тест считает время ДИСПЕТЧЕРИЗАЦИИ
// запросов (page.on('request')), а не время гейта: лаг диспетчеризации
// сжимал 11 запросов ровно в 1000 мс (11 в окне, поймано stream4 163
// в прогоне 1). 110 мс даёт запас ~85 мс при джиттере ±10 мс.
function isWgUrl(url) {
  // Только настоящий hostname WG (wotblitz + worldoftanks для auth),
  // не substring в query чужого хоста.
  try {
    const host = new URL(bsWS(url)).hostname.toLowerCase();
    return /^api\.(wotblitz|worldoftanks)\.[a-z]{2,}(\.[a-z]{2})?$/.test(host);
  } catch (e) {
    return false;
  }
}
async function wgRateGate(deadlineAt) {
  for (;;) {
    const now = bsWd();
    if (deadlineAt && now >= deadlineAt) {
      const err = new Error('The operation was aborted');
      err.name = 'AbortError';
      throw err;
    }
    // ПDU-CZAS4-230: откат часов — метки из будущего сбрасываем,
    // wait/gap клампятся (overflow setTimeout = busy-loop).
    if (WG_LAST_START > now + 1000) WG_LAST_START = 0;
    for (let i = WG_REQ_TIMES.length - 1; i >= 0; i--)
      if (WG_REQ_TIMES[i] > now + 1000) WG_REQ_TIMES.splice(i, 1);
    while (WG_REQ_TIMES.length && WG_REQ_TIMES[0] <= now - 1000) WG_REQ_TIMES.shift();
    if (WG_REQ_TIMES.length >= WG_MAX_PER_SEC) {
      const waitMs = bsWn(1000, bsWx(1, WG_REQ_TIMES[0] + 1000 - bsWd() + 1));
      await new Promise((r) => setTimeout(r, waitMs));
      continue;
    }
    const gapMs = bsWn(1000, WG_LAST_START + 110 - now);
    if (gapMs > 0) {
      await new Promise((r) => setTimeout(r, gapMs));
      continue;
    }
    WG_REQ_TIMES.push(bsWd());
    WG_LAST_START = bsWd();
    return;
  }
}
function validWgIds(ids) {
  return Array.from(
    new Set(
      (bsWa(ids) ? ids : [])
        .map((x) =>
          typeof x === 'number' || (typeof x === 'string' && /^\d+$/.test(x.trim()))
            ? bsWN(x)
            : null,
        )
        .filter((x) => x != null && Number.isSafeInteger(x) && x > 0),
    ),
  );
}
async function fetchJson(url, timeoutMs) {
  // Таймер стартует ДО гейта: очередь лимитера внутри бюджета timeoutMs.
  const ctrl = new AbortController();
  const budgetMs = timeoutMs || 12000;
  const t = setTimeout(() => ctrl.abort(), budgetMs);
  try {
    if (isWgUrl(url)) await wgRateGate(bsWd() + budgetMs);
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) {
      // Тело ошибки читаем (браузер сам распаковал gzip): код WG в нём,
      // без него классификатор видит голый HTTP-статус.
      let wgCode = '';
      try {
        const errText = typeof res.text === 'function' ? await res.text() : '';
        const parsed = bsWp(bsWS(errText || '').replace(/^\ufeff/, ''));
        if (parsed && parsed.error && typeof parsed.error.message === 'string') {
          wgCode = parsed.error.message.replace(/[^A-Za-z0-9_]/g, '').slice(0, 64);
        }
      } catch (e) {
        if (e && e.name === 'AbortError') throw e; /* тело не JSON — голый HTTP-статус */
      }
      const err = new Error('HTTP ' + res.status + (wgCode ? ' ' + wgCode : ''));
      err.statusCode = res.status;
      if (wgCode) err.wgErrorMessage = wgCode;
      const retryAfter = res.headers && res.headers.get ? res.headers.get('retry-after') : null;
      if (typeof retryAfter === 'string' && retryAfter.trim()) {
        const text = retryAfter.trim();
        if (/^\d+(\.\d+)?$/.test(text)) {
          err.retryAfterMs = bsWx(0, bsWn(300000, bsWN(text) * 1000));
        } else if (/[A-Za-z]/.test(text) && bsWG(Date.parse(text))) {
          err.retryAfterMs = bsWx(1000, bsWn(300000, Date.parse(text) - bsWd()));
        } else err.retryAfterMs = null;
      }
      if (res.status === 429 && isWgUrl(url)) noteRateLimit(err.retryAfterMs || 30000); // ПDL7-230: 429 чужого хоста не паузит WG
      throw err;
    }
    const text = await res.text();
    return text.replace(/^\ufeff/, '');
  } finally {
    clearTimeout(t);
  }
}
// 2.1.11.0: бинарный fetch — для averages.pb (BlitzKit, application/octet-stream).
async function fetchArrayBuffer(url, timeoutMs) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs || 15000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.arrayBuffer();
  } finally {
    clearTimeout(t);
  }
}
// 2.1.10.23: классификация ошибки запроса — для честного текста в UI:
// 'offline' — сети нет вообще (fetch упал, таймаут);
// 'api-down' — Wargaming ответил 5xx / ошибкой сервера;
// 'bad-key' — ключ неверный/отозван (по тексту ошибки WG);
// 'api-error' — всё остальное (4xx, битый ответ).
function classifyFetchError(e) {
  const m = bsWS((e && e.message) || '');
  if (e && e.name === 'AbortError') return 'timeout';
  if (
    e instanceof SyntaxError ||
    /не JSON|непонятный ответ|Unexpected token|is not valid JSON/i.test(m)
  )
    return 'parse';
  if (
    /неверный или отозван|(?<![A-Z0-9_])(INVALID_APPLICATION_ID|APPLICATION_ID_NOT_SPECIFIED|INVALID_ACCESS_TOKEN)(?![A-Z0-9_])/i.test(
      m,
    )
  )
    return 'bad-key';
  if (
    /(?<![A-Z0-9_])REQUEST_LIMIT_EXCEEDED(?![A-Z0-9_])/i.test(m) ||
    /^HTTP 429(?!\d)/.test(m) ||
    (e && e.statusCode === 429)
  )
    return 'rate-limit';
  if (/^HTTP 408(?!\d)/.test(m) || (e && e.statusCode === 408) || /timeout|timed out/i.test(m))
    return 'timeout';
  // EV23-230: statusCode/status bez 'HTTP NNN' w message tez klasyfikuje.
  const sc =
    e && typeof e.statusCode === 'number'
      ? e.statusCode
      : e && typeof e.status === 'number'
        ? e.status
        : null;
  if (sc === 401 || sc === 403) return 'bad-key';
  if (sc != null && sc >= 500 && sc <= 599) return 'api-down';
  if (sc != null && sc >= 400 && sc <= 499) return 'api-error';
  if (/^HTTP 40[13](?!\d)/.test(m)) return 'bad-key';
  if (/^HTTP 5\d\d(?!\d)/.test(m)) return 'api-down';
  if (/^HTTP [14]\d\d(?!\d)/.test(m)) return 'api-error';
  return 'offline'; // TypeError 'Failed to fetch' и прочая недоступность сети
}
function fetchErrorMessage(kind) {
  if (kind === 'offline') return 'Нет сети — проверьте интернет-соединение.';
  if (kind === 'api-down')
    return 'Wargaming API временно недоступен (ошибка сервера) — попробуйте позже.';
  if (kind === 'bad-key')
    return 'Ключ Wargaming API неверный или отозван — проверьте ключ в настройках (кабинет разработчика Wargaming).';
  if (kind === 'rate-limit')
    return 'Wargaming API временно ограничило запросы (лимит 10 запросов/сек) — подождите минуту, автообновление на паузе, потом попробует снова.';
  if (kind === 'timeout')
    return 'Wargaming API не ответил вовремя — проверьте интернет, повторю сам.';
  if (kind === 'parse') return 'API вернуло непонятный ответ (не JSON) — попробуйте ещё раз.';
  return 'Не удалось связаться с Wargaming API.';
}
// 2.1.10.23: ретраи с экспоненциальным backoff: задержки 1 с, 4 с, 16 с
// между попытками (всего до 4 попыток). Ретраятся ТОЛЬКО 'offline' и
// 'api-down' — неверный ключ и прочие ошибки API ретраить бессмысленно.
// waitFn — для тестов (по умолчанию реальный setTimeout).
async function fetchJsonRetry(url, timeoutMs, waitFn) {
  const wait = waitFn || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const delays = [1000, 4000, 16000];
  let lastErr = null;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      return await fetchJson(url, timeoutMs);
    } catch (e) {
      lastErr = e;
      const kind = classifyFetchError(e);
      if (!['offline', 'api-down'].includes(kind) || attempt === delays.length) throw e; // ПDL7-230: как в комментарии выше
      await wait(delays[attempt]);
    }
  }
  throw lastErr;
}
function compareVersions(a, b) {
  // IA30-230: нечисловой/отрицательный компонент — не версия (NaN),
  // а не тихая коэрсия parseInt('2a')=2 / parseInt('-1')=-1.
  const parse = (v) => {
    const parts = String(v == null || v === '' ? '0' : v).split('.');
    if (!parts.every((x) => /^\d+$/.test(x))) return null;
    return parts.map((x) => Number(x));
  };
  const pa = parse(a);
  const pb = parse(b);
  if (!pa || !pb) return NaN;
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1;
  } // ПDL7-230: и 4-й компонент
  return 0;
}

// ---------- Состояние (та же форма, что и getState() в main.js) ----------
// ---------- «Что нового»: тихий показ один раз на версию (2.1.10.11) ----------
// Раньше показ зависел только от store.lastSeenVersion: модалка всплывала
// при каждом заходе после обновления, пока её не закроют кнопкой, —
// перезагрузка без нажатия «Понятно» показывала её снова, а сама она
// перекрывала кнопки. Теперь — отдельный ключ в localStorage
// blitzWhatsNewSeenVersion: как только модалка ПОКАЗАНА для версии,
// версия записывается туда сразу (не дожидаясь закрытия), и повторный
// показ для этой версии невозможен. Кнопка «Что нового» в шапке и в
// настройках по-прежнему открывает полную историю в любой момент.
const WN_SEEN_KEY = 'blitzWhatsNewSeenVersion';
function whatsNewSeenVersion() {
  try {
    return bsWl().getItem(WN_SEEN_KEY) || null;
  } catch (e) {
    return null;
  }
}
function markWhatsNewSeen() {
  try {
    bsWl().setItem(WN_SEEN_KEY, WEB_VERSION);
  } catch (e) {}
  store.lastSeenVersion = WEB_VERSION;
  saveStore();
}
function whatsNewState() {
  const list = getChangelogSync();
  const current = list.find((c) => c.version === WEB_VERSION) || null;
  return {
    show:
      store.lastSeenVersion !== WEB_VERSION && whatsNewSeenVersion() !== WEB_VERSION && !!current,
    current,
    history: list,
  };
}
function sessionStats() {
  const s = store.session || {},
    c = store.career || {};
  // EV25-230: ujemne/garbage liczniki sesji to nie fakt (wins/damage >= 0).
  const nn = (v) => (typeof v === 'number' && isFinite(v) && v > 0 ? v : 0);
  const apiBattles = Math.max(0, nn(c.regularBattles) - nn(s.baseBattles));
  const battles = Math.floor(Math.max(nn(s.battles), apiBattles));
  let damage = nn(s.damage);
  // 2.1.9.5: урон сессии — по ТОЧНОМУ общему урону (damageDealt), а не по
  // округлённому среднему: avgDamage*regularBattles из-за округления мог
  // дать урон сессии 0 при реальных боях. Fallback — старый способ.
  if (apiBattles > 0) {
    const dd =
      c.damageDealt != null
        ? nn(c.damageDealt) - nn(s.baseDamage)
        : nn(c.avgDamage) * nn(c.regularBattles) - nn(s.baseDamage);
    damage = Math.max(damage, dd);
  }
  // GE06-230: счётчики сессии целые — дробные wins/damage не факт.
  damage = battles > 0 ? Math.round(Math.min(Math.max(0, damage), 20000 * battles)) : 0;
  // 2.2.6: побед не может быть больше боёв сессии (устаревшая база /
  // правка данных WG даёт винрейт сессии >100%).
  const wins = Math.min(Math.floor(Math.max(0, nn(s.wins), nn(c.wins) - nn(s.baseWins))), battles);
  return {
    battles,
    damage,
    wins,
    avgDamage: battles ? Math.round(damage / battles) : null,
    winrate: battles ? +((100 * wins) / battles).toFixed(2) : null,
    startedAt: s.startedAt,
  };
}
// ---------- База дня (2.1.9.3) ----------
// «Сегодня» в динамике и в «Целях на день» считается как
// карьера − dailyBase. База обязана быть живой карьерой на начало дня:
// если она нулевая (0 боёв при карьере в тысячи боёв — база записалась,
// когда карьера не загрузилась), чужая (другой аккаунт) или старше
// сегодняшнего дня, прирост равен всей карьере — отсюда ложные
// «+27 012 боёв сегодня». Такая база — битая, она сама чинится:
// ставится равной текущей карьере, и «Сегодня» становится 0.
function dailyBaseValid(db, c, today) {
  if (!db || db.date !== today) return false;
  if (store.account && db.accountId && db.accountId !== store.account.account_id) return false;
  const cb = (c && c.regularBattles) || 0,
    bb = db.battles || 0;
  if (bb === 0 && cb > 0) return false; // нулевая база при живой карьере — битая
  if (bb > cb) return false; // карьера не может уменьшиться
  return true;
}
function ensureDailyBase() {
  const c = store.career;
  if (!c || !store.account) return false;
  const today = gameDay(); // 2.1.10.23: игровой день (05:00), не UTC-дата
  if (dailyBaseValid(store.dailyBase, c, today)) return false;
  store.dailyBase = {
    date: today,
    accountId: store.account.account_id,
    battles: c.regularBattles || 0,
    wins: c.wins || 0,
    damage: c.damageDealt || 0,
    survived: c.survived || 0,
    hits: c.hits || 0,
    shots: c.shots || 0,
    xp: c.xp || 0,
    frags: c.frags || 0,
  };
  saveStore();
  return true;
}
function dailyProgress() {
  ensureDailyBase(); // 2.1.9.3: «Цели на день» — тоже от чиненной базы дня
  const g = store.dailyGoals || { targetBattles: 0, targetWinrate: 0 };
  const base = store.dailyBase,
    c = store.career || {};
  const today = gameDay(); // 2.1.10.23: игровой день (05:00), не UTC-дата
  const battles =
    base && base.date === today ? Math.max(0, (c.regularBattles || 0) - (base.battles || 0)) : 0;
  // 2.2.6: побед не может быть больше боёв дня (устаревшая база дня).
  const wins =
    base && base.date === today
      ? Math.min(Math.max(0, (c.wins || 0) - (base.wins || 0)), battles)
      : 0;
  const winrate = battles ? +((100 * wins) / battles).toFixed(2) : null;
  // GE05-230: средний урон дня выше физического капа — база битая, «—».
  const avgDamageRaw = battles
    ? Math.round(Math.max(0, (c.damageDealt || 0) - (base.damage || 0)) / battles)
    : null;
  const avgDamage = avgDamageRaw != null && avgDamageRaw <= 20000 ? avgDamageRaw : null;
  return {
    date: today,
    battles,
    wins,
    winrate,
    avgDamage,
    targetBattles: g.targetBattles || 0,
    targetWinrate: g.targetWinrate || 0,
    battlesPct: g.targetBattles
      ? Math.min(100, Math.round((100 * battles) / g.targetBattles))
      : null,
    winrateMet: g.targetWinrate ? winrate != null && winrate >= g.targetWinrate : null,
    // LG03: widget-модули — реальные потребители, не мёртвый груз index.html:
    // цель дня считает BlitzWidgetExtras, как в desktop-виджете.
    goalView:
      typeof BlitzWidgetExtras !== 'undefined' && BlitzWidgetExtras.dailyGoalView
        ? BlitzWidgetExtras.dailyGoalView({ battles, winrate }, g)
        : null,
  };
}
// 2.1.10.23: авто-сброс сессии при смене ИГРОВОГО дня (05:00).
// Сессия — «с начала дня», поэтому в 05:00 она начинается заново:
// счётчики и база — от текущей карьеры, танки сессии — заново.
// История боёв при этом НЕ стирается (в отличие от ручной «Новая
// сессия»): она хранится 120 дней, см. pruneBattleHistory.
function maybeResetSessionOnGameDayChange() {
  const s = store.session;
  if (!s || !s.startedAt) return false;
  if (gameDay(s.startedAt) === gameDay()) return false;
  const c = store.career || {};
  store.session = {
    startedAt: new Date().toISOString(),
    baseBattles: c.regularBattles || 0,
    baseDamage:
      c.damageDealt != null ? c.damageDealt : (c.avgDamage || 0) * (c.regularBattles || 0),
    baseWins: c.wins || 0,
    battles: 0,
    damage: 0,
    wins: 0,
  };
  store.sessionBattles = [];
  store.sessionTanksBase = null;
  sessionTanksView = null;
  sessionTanksError = null;
  lastSessionTanksFetch = 0;
  saveStore();
  captureSessionTanksBase();
  return true;
}
function getState() {
  // 2.1.10.23: смена игрового дня — сессия с нуля (до расчёта статистики).
  maybeResetSessionOnGameDayChange();
  // 2.1.9.2: снимок за сегодня — сразу при загрузке статистики: если
  // карьера есть, а снимка за сегодня нет (страница открыта с сохранёнными
  // данными без нового запроса к API), сохраняем текущий — иначе динамика
  // не начнёт собираться, пока не придёт обновление.
  // 2.1.9.3: база дня — при первой загрузке в этот день (равна текущей
  // карьере) и самолечение битой нулевой/чужой базы — до расчёта
  // динамики и целей на день, иначе «Сегодня» = вся карьера.
  ensureDailyBase();
  if (store.career) {
    const todayStr = gameDay(); // 2.1.10.23: игровой день, не UTC-дата
    if (!store.snapshots || !store.snapshots[todayStr]) {
      recordSnapshot(store.career);
      saveStore();
    }
  }
  maybeFetchServerSnapshots(); // 2.1.10.18: серверные снимки — фоном, не чаще раза в час
  maybeLoadAverages(); // 2.1.11.0: средние BlitzKit (WN8/процентили) — фоном, кэш 7 дней
  // 2.1.10.23: история боёв хранится 120 дней, а не только с начала
  // сессии. Раньше getState ВЫБРАСЫВАЛ из хранилища все записи старше
  // старта сессии при каждой загрузке — журнал без дыр был невозможен.
  // Теперь: хранилище чистится только по сроку (120 дней, см.
  // pruneBattleHistory в sanitizeStore), а для ПОКАЗА в журнале сессии
  // берётся копия только с боями текущей сессии (ниже, при сборке state).
  if (bsWa(store.battleHistory)) {
    const pruned = pruneBattleHistory(store.battleHistory);
    if (pruned.length !== store.battleHistory.length) {
      store.battleHistory = pruned;
      saveStore();
    }
  }
  if (
    store.lastBattle &&
    store.lastBattle.at &&
    store.session &&
    store.session.startedAt &&
    new Date(store.lastBattle.at).getTime() < new Date(store.session.startedAt).getTime()
  ) {
    store.lastBattle = null;
    saveStore();
  }
  // 2.1.9.1: «За 365 дней» — честно из наших снимков (API периодов не
  // отдаёт): если есть снимок годичной давности, победы/бои/винрейт за
  // год считаются по нему; нет снимка — остаются прочерки, цифры не
  // выдумываются. Карьеру не мутируем — отдаём копию с полями года.
  const dyn = computeDynamics();
  let careerOut = store.career || null;
  if (careerOut && dyn && dyn.year && dyn.year.hasData && dyn.year.exact) {
    careerOut = Object.assign({}, careerOut, {
      battles365: dyn.year.battles,
      wins365: dyn.year.wins,
      winrate365: dyn.year.battles ? +((100 * dyn.year.wins) / dyn.year.battles).toFixed(2) : null,
    });
  }
  // 2.1.10.23: рекорды за бой — реальные, из боёв, замеченных сайтом:
  // при одиночном бое за цикл из дельт карьеры считаются урон, фраги и
  // опыт этого боя (см. refreshStats) и сохраняются в store. API рекорды
  // за бой не отдаёт — без замеченного одиночного боя честное «—».
  // У карьеры из серверного снимка — рекорды из самого снимка.
  if (careerOut && !careerOut.keyless) {
    careerOut = Object.assign({}, careerOut, {
      recordDamage: (store.maxBattleDamage || 0) > 0 ? store.maxBattleDamage : null,
      recordFrags: (store.maxBattleFrags || 0) > 0 ? store.maxBattleFrags : null,
      recordXp: (store.maxBattleXp || 0) > 0 ? store.maxBattleXp : null,
    });
  }
  // 2.1.10.23: журнал сессии — только бои текущей сессии (копия для
  // показа; в хранилище лежат все бои за 120 дней).
  const sessionStartMs =
    store.session && store.session.startedAt ? new Date(store.session.startedAt).getTime() : 0;
  const sessionBattleHistory = (bsWa(store.battleHistory) ? store.battleHistory : []).filter(
    (e) => e && e.at && new Date(e.at).getTime() >= sessionStartMs,
  );
  return {
    version: WEB_VERSION,
    schemaVersion: store.schemaVersion || 1,
    account: store.account || null,
    career: careerOut,
    session: sessionStats(),
    achievements: achievementsState(),
    sessionBattles: (bsWa(store.sessionBattles) ? store.sessionBattles : []).slice(-30),
    topTanks: bsWa(store.topTanks) ? store.topTanks : [],
    settings: {
      nickname: store.settings.nickname,
      region: store.settings.region,
      hasApiKey: !!store.settings.apiKey,
      theme: store.settings.theme || 'battle',
      colorScheme: store.settings.colorScheme || 'dark',
      uiTheme: store.settings.uiTheme || 'premium',
      colorblind: !!store.settings.colorblind,
      accent: store.settings.accent || 'orange',
      uiStyle: store.settings.uiStyle || 'classic',
      animatedBg: !!store.settings.animatedBg,
      bgFxVariant: store.settings.bgFxVariant || 'off',
      widgetSize: store.settings.widgetSize || 'medium',
      widgetOpacity: store.settings.widgetOpacity == null ? 0.92 : store.settings.widgetOpacity,
      widgetStatsOpacity:
        store.settings.widgetStatsOpacity == null ? 1 : store.settings.widgetStatsOpacity,
      widgetScale: typeof store.settings.widgetScale === 'number' ? store.settings.widgetScale : 1,
      widgetTiltFree: store.settings.widgetTiltFree === true,
      widgetIcons: store.settings.widgetIcons === true,
      widgetRows: store.settings.widgetRows || null,
      hasAiKey: !!store.settings.aiKey,
      hasGeminiKey: !!store.settings.geminiKey,
      aiEnabled: store.settings.aiEnabled === true && !privacySignal(),
      ageConfirmed: store.settings.ageConfirmed === true,
      ollama: !!store.settings.ollama,
      betaChannel: !!store.settings.betaChannel,
      confetti: store.settings.confetti !== false,
      errorReporting: store.settings.errorReporting === true,
      sound: store.settings.sound || 'off',
      soundVolume:
        typeof store.settings.soundVolume === 'number' ? store.settings.soundVolume : 100,
      refreshIntervalMs: refreshIntervalMs(),
      refreshIntervalLabel: refreshIntervalLabel(),
      recentNicknames: bsWa(store.settings.recentNicknames)
        ? store.settings.recentNicknames.slice(0, 5)
        : [],
    },
    dynamics: computeDynamics(),
    storeRestored: storeRestoredFromBak,
    historyChart: historyChartData(),
    topTanksError,
    vehiclesError,
    aiAnalysis: store.aiAnalysis || null,
    progress: computeProgressView(),
    watchlist: bsWa(store.watchlist) ? store.watchlist : [],
    watchlistView,
    clan: store.clanStats || null,
    medalsFull: store.medalsFull || null,
    averagesMeta: store.averagesMeta || null,
    aiCoach: store.aiCoach || null,
    hasGeminiKey: !!store.settings.geminiKey,
    ollama: !!store.settings.ollama,
    betaChannel: !!store.settings.betaChannel,
    streamerUrl:
      typeof P1Features !== 'undefined'
        ? P1Features.streamerEmbedUrl(location.origin + location.pathname, {})
        : '',
    slogan: typeof P1Features !== 'undefined' ? P1Features.SLOGAN : '',
    lestaNote: typeof P1Features !== 'undefined' ? P1Features.LESTA_NOTE : '',
    mode: store.mode,
    period: store.period,
    widgetView: store.widgetView,
    muted: store.muted,
    lastFetchAt: store.lastFetchAt,
    lastUpdateCheckAt: store.lastUpdateCheckAt || null,
    lastUpdateCheckMessage: store.lastUpdateCheckMessage || '',
    goals: bsWa(store.goals) ? store.goals : [],
    updateAvailable: store.updateAvailable,
    pcRelease: store.pcRelease || null,
    portable: true,
    updateDownloaded: false,
    license: { activated: true, key: '', trialDaysLeft: 999, trialExpired: false }, // веб-версия бесплатна
    tracking: store.tracking
      ? trackingView || {
          startedAt: store.tracking.startedAt,
          nickname: store.tracking.nickname,
          rows: [],
          total: {
            battles: 0,
            wins: 0,
            damage: 0,
            winrate: null,
            stats: { battles: 0, wins: 0, damage: 0 },
          },
          hasBattles: false,
          updatedAt: null,
          fieldsV2: !!store.tracking.fieldsV2,
        }
      : null,
    trackingColumns: store.trackingColumns || ['battles', 'winrate', 'wins', 'damage'],
    vehicles: vehiclesView,
    sessionTanks: sessionTanksView,
    sessionTanksError,
    duo: store.duo
      ? duoView || {
          startedAt: store.duo.startedAt,
          partnerInfo: store.duo.partner,
          me: { battles: 0, wins: 0, damage: 0, winrate: null, avgDamage: null },
          partner: { battles: 0, wins: 0, damage: 0, winrate: null, avgDamage: null },
          total: { battles: 0, wins: 0, damage: 0, winrate: null, avgDamage: null },
          hasBattles: false,
          updatedAt: null,
        }
      : null,
    battleHistory: sessionBattleHistory.slice(-30),
    // 2.1.10.28: Recent Performance, произвольный период, свежесть
    // энциклопедии и взводные победы (медаль jointVictory, п.57).
    recentPerf: computeRecentPerf(store.recentN || 100),
    recentN: RECENT_OPTIONS.includes(store.recentN) ? store.recentN : 100,
    customPeriod: store.customPeriod || null,
    encyclo: store.encycloInfo || null,
    platoonWins: (() => {
      try {
        const v = achievementsState();
        const it = (v.items || []).find((x) => x.id === 'jointVictory');
        return it ? it.count : null;
      } catch (e) {
        return null;
      }
    })(),
    lastBattle: store.lastBattle || null,
    // 2.1.10.23: статус последнего обновления (баннер «показаны данные
    // от HH:MM») и состояние хранилища (видимая ошибка переполнения).
    lastFetchStatus: store.lastFetchStatus || null,
    rateLimitedUntil: wgRateLimitedUntil || null,
    // 2.1.10.24: диагностика последнего запроса знаков (для строки
    // «Диагностика знаков» в «Технике» и консоли [MASTERY-DIAG]).
    masteryDiag: store.lastMasteryDiag || null,
    masteryDiagCache: store.lastMasteryDiagCache || null,
    storageError: storeSaveError,
    storageBytes: storeJsonSize(),
    dailyGoals: store.dailyGoals || { targetBattles: 0, targetWinrate: 0 },
    dailyProgress: dailyProgress(),
    wgAuth: null,
    whatsNew: whatsNewState(),
    diagnostics: diagnosticsState(),
    widgetMode: new URLSearchParams(location.search).get('mode') === 'widget',
  };
}

// ---------- Wargaming API (прямые запросы из браузера) ----------
// Живые данные Wargaming API требуют application_id в КАЖДОМ запросе
// (account/list, account/info, clans/list и т.д.) — без него сервер
// просто не отвечает. Ключ бесплатный, получается за пару минут в
// кабинете разработчика Wargaming, вводится один раз и хранится только
// в браузере. НО с 2.1.10.18 без ключа тоже можно смотреть статистику
// основного аккаунта — из серверного снимка (см. «Просмотр без ключа»
// ниже): данные на дату снимка, обновляются раз в сутки, а не живые.
function requireApiKey() {
  const k = (store.settings.apiKey || '').trim();
  if (!k)
    return {
      ok: false,
      reason: 'no-key',
      message:
        'Без ключа Wargaming API живые данные и поиск недоступны: каждый запрос к Wargaming обязан содержать application_id. Ключ бесплатный — пошаговая инструкция «Как получить бесплатный ключ за 1 минуту» есть на экране входа выше. Но статистику основного аккаунта можно смотреть и без ключа — из серверного снимка: кнопка «Смотреть без ключа» на экране входа.',
    };
  return { ok: true, key: k };
}
function wgApiErrorMessage(d, what) {
  const e = (d && d.error) || {};
  const code = e.code != null ? bsWS(e.code) : '';
  const msg = bsWS(e.message || '');
  const field = bsWS(e.field || '');
  if (msg === 'REQUEST_LIMIT_EXCEEDED')
    return 'Wargaming API временно ограничило запросы — подождите минуту и попробуйте снова. (REQUEST_LIMIT_EXCEEDED)'; // 2.1.11.1 (п.281): токен лимита ОБЯЗАТЕЛЬНО в тексте — classifyFetchError читает брошенное сообщение; без токена лимит классифицировался как 'offline' и пауза автообновления не включалась (поймано тестом stream4 163b).
  if (msg === 'INVALID_APPLICATION_ID' || (code === '407' && field === 'application_id'))
    return 'Ключ Wargaming API неверный или отозван — проверьте ключ в настройках (кабинет разработчика Wargaming).';
  if (msg === 'INVALID_ACCOUNT_ID' || code === '402')
    return 'Аккаунт не найден в Wargaming API — выберите аккаунт заново через поиск по нику.';
  if (msg === 'METHOD_NOT_FOUND' || code === '404')
    return (
      'API не поддержало запрос (' +
      (what || 'статистика') +
      ') — обновите приложение до последней версии.'
    );
  if (msg) return 'Ошибка Wargaming API: ' + msg + (code ? ' (код ' + code + ')' : '');
  return 'API не вернуло данные (' + (what || 'статистика') + ').';
}
const ACCOUNT_INFO_FIELDS =
  'nickname,updated_at,statistics.all.battles,statistics.all.wins,statistics.all.losses,statistics.all.damage_dealt,statistics.all.damage_received,statistics.all.frags,statistics.all.spotted,statistics.all.hits,statistics.all.shots,statistics.all.survived_battles,statistics.all.xp,statistics.rating.battles,statistics.rating.wins,statistics.rating.losses,statistics.rating.damage_dealt,statistics.rating.mm_rating,statistics.rating.current_season,statistics.rating.calibration_battles_left'; // БЕЗ battle_life_time: в account/info оно лежит в private (нужен access_token), запрос top-level роняет весь запрос с INVALID_FIELDS
// 2.1.10.28 (п.10/12/13): лига рейтинговых боёв из mm_rating.
// Шкала лиг Blitz: Bronze <2000, Silver 2000–2999, Gold 3000–3999,
// Platinum 4000–4999, Diamond ≥5000. mm_rating null/не число — null:
// это «межсезонье» (вне сезона API поле не отдаёт), а не «нулевая лига».
// 2.1.11.1 (исправление комментария): калибровка и сезон в API ЕСТЬ —
// statistics.rating.calibration_battles_left и current_season
// (документация WG, go-wargaming v4, сверено 10 Dec 2026). Раньше
// комментарий утверждал обратное — он был неверен.
function ratedLeague(mm, calibrationBattlesLeft) {
  const v =
    typeof mm === 'number' || (typeof mm === 'string' && /^-?\d+(\.\d+)?$/.test(mm.trim()))
      ? Number(mm)
      : null;
  if (v == null || !Number.isFinite(v) || v <= 0) return null;
  const left =
    calibrationBattlesLeft == null
      ? null
      : typeof calibrationBattlesLeft === 'number' ||
          (typeof calibrationBattlesLeft === 'string' &&
            /^-?\d+(\.\d+)?$/.test(calibrationBattlesLeft.trim()))
        ? Number(calibrationBattlesLeft)
        : NaN;
  if (left != null && left !== 0) return null; // калибровка не завершена/битая
  if (v < 2000) return 'Bronze';
  if (v < 3000) return 'Silver';
  if (v < 4000) return 'Gold';
  if (v < 5000) return 'Platinum';
  return 'Diamond';
}
const RATED_LEAGUE_RU = {
  Bronze: 'Бронза',
  Silver: 'Серебро',
  Gold: 'Золото',
  Platinum: 'Платина',
  Diamond: 'Алмаз',
};
function ratedLeagueRu(mm) {
  const l = ratedLeague(mm);
  return l ? RATED_LEAGUE_RU[l] || l : null;
}
// 2.1.11.4: high-water mark для рейтинга (тот же класс бага, что K/D2
// в десктопе 2.2.7): statistics.rating.battles — только текущий сезон,
// при его сбросе API отдаёт 0, а total падал 39 071 → 32 178. Пол —
// максимум живого сезона и прошлой сохранённой карьеры (prev —
// store.career того же аккаунта; чужой аккаунт не применяется).
// Турниры API не публикует — берутся из прошлой карьеры (туда они
// попадают из серверного снимка), иначе честное null.
function buildCareer(id, info, prev) {
  info = info && typeof info === 'object' ? info : {};
  const all = (info.statistics && info.statistics.all) || {};
  const ratingKnown = !!(
    info.statistics &&
    info.statistics.rating &&
    typeof info.statistics.rating === 'object'
  );
  const rating = ratingKnown ? info.statistics.rating : {};
  // LIVE230: отсутствующее/мусорное поле — честный null («—»), не 0:
  // Number(null)=0 класс закрыт, паритет с exe buildCareer. Чистая
  // числовая строка допустима, bool/строка-мусор — нет.
  const cnt = (v) => {
    if (typeof v === 'string' && /^\d+$/.test(v.trim())) v = Number(v.trim());
    return Number.isSafeInteger(v) && v >= 0 ? v : null;
  };
  const b = cnt(all.battles);
  const prevSame =
    prev && prev.accountId != null && String(prev.accountId) === String(id) ? prev : null;
  let ratedBattles = ratingKnown ? cnt(rating.battles) : null;
  let ratedWins = ratingKnown ? cnt(rating.wins) : null;
  let ratedLosses = ratingKnown ? cnt(rating.losses) : null;
  let ratedDamageDealt = ratingKnown ? cnt(rating.damage_dealt) : null;
  if (
    prevSame &&
    prevSame.ratedBattles != null &&
    cnt(prevSame.ratedBattles) != null &&
    (ratedBattles == null || cnt(prevSame.ratedBattles) > ratedBattles)
  ) {
    ratedBattles = cnt(prevSame.ratedBattles);
    ratedWins = cnt(prevSame.ratedWins);
    ratedLosses = cnt(prevSame.ratedLosses);
    ratedDamageDealt = cnt(prevSame.ratedDamageDealt);
  }
  // LIVE230: рейтинговые победы/поражения больше боёв — null.
  if (ratedWins != null && (ratedBattles == null || ratedWins > ratedBattles)) ratedWins = null;
  if (ratedLosses != null && (ratedBattles == null || ratedLosses > ratedBattles))
    ratedLosses = null;
  const tournamentBattles =
    prevSame && prevSame.tournamentBattles != null ? cnt(prevSame.tournamentBattles) : null;
  // Сумма — regular+rated(+турниры, если известны); rated неизвестны = «—».
  const totalBattles =
    b == null || ratedBattles == null ? null : b + ratedBattles + (tournamentBattles || 0);
  const winsRaw = cnt(all.wins),
    lossesRaw = cnt(all.losses);
  // LIVE230: победы/поражения больше боёв — невозможное, null.
  const wins =
    winsRaw != null && b != null && winsRaw <= b && (lossesRaw == null || winsRaw + lossesRaw <= b)
      ? winsRaw
      : null;
  const losses =
    lossesRaw != null &&
    b != null &&
    lossesRaw <= b &&
    (winsRaw == null || winsRaw + lossesRaw <= b)
      ? lossesRaw
      : null;
  const shots = cnt(all.shots);
  // LIVE230: выжившие > боёв / попадания > выстрелов — невозможное.
  const survivedRaw = cnt(all.survived_battles);
  const survived = survivedRaw != null && b != null && survivedRaw <= b ? survivedRaw : null;
  const hitsRaw = cnt(all.hits);
  const hits = hitsRaw != null && shots != null && hitsRaw <= shots ? hitsRaw : null;
  const pctOrNull = (num, den) =>
    num != null && den != null && den > 0 && num >= 0 && num <= den
      ? +((100 * num) / den).toFixed(2)
      : null;
  return {
    nickname:
      typeof info.nickname === 'string' && info.nickname.trim()
        ? [...info.nickname.trim()].slice(0, 64).join('')
        : null,
    accountId: id,
    totalBattles: totalBattles,
    regularBattles: b,
    ratedBattles: ratedBattles,
    ratedWins: ratedWins,
    ratedWinrate: pctOrNull(ratedWins, ratedBattles),
    // 2.1.8.2: средний урон рейтинга API ПУБЛИКУЕТ (statistics.rating.
    // damage_dealt) — раньше стоял прочерк с неверной пометкой.
    // mm_rating — число матчмейкинг-рейтинга; названия лиг/дивизионов
    // API не публикует, поэтому они никогда не показываются.
    ratedAvgDamage:
      ratedBattles && ratedDamageDealt != null && ratedDamageDealt / ratedBattles <= 20000
        ? Math.round(ratedDamageDealt / ratedBattles)
        : null,
    ratedLosses: ratedLosses,
    ratedDamageDealt: ratedDamageDealt,
    ratedMmRating: (() => {
      const v =
        typeof rating.mm_rating === 'string' && /^\d+(\.\d+)?$/.test(rating.mm_rating.trim())
          ? Number(rating.mm_rating)
          : rating.mm_rating;
      return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 20000 ? v : null;
    })(),
    // 2.1.11.1: номер текущего сезона и остаток калибровки — из API
    // (statistics.rating.current_season / calibration_battles_left).
    ratedCurrentSeason:
      (typeof rating.current_season === 'number' ||
        (typeof rating.current_season === 'string' &&
          /^\d+$/.test(rating.current_season.trim()))) &&
      Number.isSafeInteger(Number(rating.current_season)) &&
      Number(rating.current_season) > 0
        ? Number(rating.current_season)
        : null,
    ratedCalibrationLeft: cnt(rating.calibration_battles_left),
    // 2.1.10.28: лига из ММ-рейтинга (п.12): Bronze <2000, Silver
    // 2000–2999, Gold 3000–3999, Platinum 4000–4999, Diamond ≥5000.
    // Пороги — из шкалы лиг рейтинговых боёв Blitz; API сами названия
    // лиг не публикует, поэтому они вычисляются, а не берутся из API.
    ratedLeague: ratedLeague(rating.mm_rating, rating.calibration_battles_left),
    // 2.1.10.23: турниры — API их НЕ публикует (нет такого поля в
    // account/info), поэтому честное null, а не выдуманный 0. В
    // интерфейсе — «не публикуется API» вместо «Турниры 0».
    // 2.1.11.4: но если прошлая карьера турниры знает (из серверного
    // снимка), они сохраняются — см. tournamentBattles выше.
    tournamentBattles: tournamentBattles,
    wins,
    losses,
    winrate: pctOrNull(wins, b),
    avgDamage:
      b && cnt(all.damage_dealt) != null && cnt(all.damage_dealt) / b <= 20000
        ? Math.round(cnt(all.damage_dealt) / b)
        : null,
    avgXp:
      b && cnt(all.xp) != null && cnt(all.xp) / b <= 10000 ? Math.round(cnt(all.xp) / b) : null,
    battleTime: cnt(
      info.private && info.private.battle_life_time != null
        ? info.private.battle_life_time
        : info.battle_life_time,
    ),
    avgBattleTime: (() => {
      const bt = cnt(
        info.private && info.private.battle_life_time != null
          ? info.private.battle_life_time
          : info.battle_life_time,
      );
      return bt != null && b ? Math.round(bt / b) : null;
    })(),
    updatedAt: (() => {
      const n = cnt(info.updated_at);
      const maxSec = Math.floor(Date.now() / 1000) + 86400;
      return n == null || n <= 0 || n > maxSec ? null : n * 1000;
    })(),
    hitRate: pctOrNull(hits, shots),
    survival: pctOrNull(survived, b),
    avgSpotted:
      b && cnt(all.spotted) != null && cnt(all.spotted) / b <= 7
        ? +(cnt(all.spotted) / b).toFixed(2)
        : null,
    damageDealt:
      cnt(all.damage_dealt) != null &&
      b != null &&
      (b === 0 ? cnt(all.damage_dealt) === 0 : cnt(all.damage_dealt) / b <= 20000)
        ? cnt(all.damage_dealt)
        : null,
    damageReceived: cnt(all.damage_received),
    damageRatio:
      cnt(all.damage_dealt) != null && cnt(all.damage_received)
        ? +(cnt(all.damage_dealt) / cnt(all.damage_received)).toFixed(2)
        : null,
    destructionRatio:
      survived != null && b != null && survived <= b && b - survived > 0 && cnt(all.frags) != null
        ? +(cnt(all.frags) / (b - survived)).toFixed(2)
        : null,
    frags: cnt(all.frags),
    deaths: survived != null && b != null && survived <= b ? b - survived : null,
    // 2.1.10.16: сырые счётчики — для дельт выживаемости, точности,
    // опыта и фрагов по периодам (снимки хранят их, а не только %).
    survived,
    hits,
    shots,
    xp: cnt(all.xp),
    fragsPerBattle:
      b && cnt(all.frags) != null && cnt(all.frags) / b <= 7
        ? +(cnt(all.frags) / b).toFixed(2)
        : null,
    recordDamage: null,
    recordFrags: cnt(all.max_frags),
    recordXp: cnt(all.max_xp),
    wins365: null,
    battles365: null,
    winrate365: null,
    sourceLabel: 'Живые данные Wargaming API',
  };
}
async function searchPlayers(nickname, region) {
  const q = bsWS(nickname || '').trim();
  if (q.length < 2)
    return { ok: false, reason: 'bad-query', message: 'Введите минимум 2 символа ника.' };
  const k = requireApiKey();
  if (!k.ok) {
    // 2.1.10.18: без ключа поиск по WG API невозможен — но игрока, у
    // которого есть серверный снимок (основной аккаунт), найти можно:
    // его ник известен заранее, WG API не вызывается. Остальных —
    // только с ключом, честно.
    if (KEYLESS_NICKNAME.toLowerCase().indexOf(q.toLowerCase()) === 0)
      return {
        ok: true,
        players: [{ account_id: KEYLESS_ACCOUNT_ID, nickname: KEYLESS_NICKNAME }],
        keyless: true,
      };
    return k;
  }
  try {
    const body = await fetchJson(
      'https://' +
        apiHost(region) +
        '/wotb/account/list/?application_id=' +
        bsWu(k.key) +
        '&search=' +
        bsWu(q) +
        '&type=startswith&limit=20',
      10000,
    );
    const d = bsWp(body);
    if (d.status !== 'ok')
      return { ok: false, reason: 'api-error', message: wgApiErrorMessage(d, 'поиск игроков') };
    return {
      ok: true,
      players: (d.data || []).map((pl) => ({ account_id: pl.account_id, nickname: pl.nickname })),
    };
  } catch (e) {
    return {
      ok: false,
      reason: 'api-error',
      message: 'Не удалось выполнить поиск: ' + (e.message || 'ошибка сети'),
    };
  }
}
async function searchClans(query, region) {
  const k = requireApiKey();
  if (!k.ok) return k;
  const q = bsWS(query || '').trim();
  if (q.length < 2)
    return {
      ok: false,
      reason: 'bad-query',
      message: 'Введите минимум 2 символа названия или тега клана.',
    };
  try {
    const body = await fetchJson(
      'https://' +
        apiHost(region) +
        '/wotb/clans/list/?application_id=' +
        bsWu(k.key) +
        '&search=' +
        bsWu(q) +
        '&fields=clan_id,name,tag,members_count&limit=20',
      10000,
    );
    const d = bsWp(body);
    if (d.status !== 'ok')
      return { ok: false, reason: 'api-error', message: wgApiErrorMessage(d, 'поиск кланов') };
    return {
      ok: true,
      clans: (d.data || []).map((cl) => ({
        clan_id: cl.clan_id,
        name: cl.name,
        tag: cl.tag,
        members_count: cl.members_count,
      })),
    };
  } catch (e) {
    return {
      ok: false,
      reason: 'api-error',
      message: 'Не удалось выполнить поиск клана: ' + (e.message || 'ошибка сети'),
    };
  }
}
async function clanMembers(clanId, region) {
  const k = requireApiKey();
  if (!k.ok) return k;
  try {
    const body = await fetchJson(
      'https://' +
        apiHost(region) +
        '/wotb/clans/info/?application_id=' +
        bsWu(k.key) +
        '&clan_id=' +
        bsWu(clanId) +
        '&extra=members',
      10000,
    );
    const d = bsWp(body);
    if (d.status !== 'ok')
      return { ok: false, reason: 'api-error', message: wgApiErrorMessage(d, 'состав клана') };
    if (!d.data || !d.data[clanId])
      return { ok: false, reason: 'api-error', message: 'Клан не найден.' };
    const members = d.data[clanId].members || {};
    const list = bsWv(members)
      .map((m) => ({ account_id: m.account_id, nickname: m.account_name, role: m.role }))
      .sort((a, b) => (a.nickname || '').localeCompare(b.nickname || '', 'ru', { numeric: true }));
    return { ok: true, members: list };
  } catch (e) {
    return {
      ok: false,
      reason: 'api-error',
      message: 'Не удалось загрузить игроков клана: ' + (e.message || 'ошибка сети'),
    };
  }
}
// 2.1.8.5: нормализация ответа tanks/stats в список записей.
// WG возвращает data[account_id] обычно массивом, но в реальности
// встречаются и другие формы: null (нет данных), пустой массив, один
// объект вместо массива, объект по tank_id. Старый код делал .filter
// напрямую — на объекте падал с «filter is not a function», а null
// молча давал пустой список. Нормализуем всё к массиву записей.
function normalizeTankStatsList(raw) {
  if (bsWa(raw)) return raw;
  if (raw && typeof raw === 'object') {
    // Один объект-запись (есть tank_id) — в массив из одного.
    if (raw.tank_id != null) return [raw];
    // Объект по tank_id — значения.
    return bsWv(raw);
  }
  return [];
}
function normalizeTankStatsData(d, accountId) {
  if (!d || !d.data) return [];
  const entry = d.data[accountId];
  if (entry !== undefined) return normalizeTankStatsList(entry);
  // data — сам массив (без ключа аккаунта) или объект по tank_id.
  if (bsWa(d.data)) return normalizeTankStatsList(d.data);
  return [];
}
// 2.1.8.5: история ников — до 5 последних, свежий сверху, без дублей.
function recordRecentNickname(nick) {
  const n = bsWS(nick || '').trim();
  if (!n) return;
  const list = (bsWa(store.settings.recentNicknames) ? store.settings.recentNicknames : []).filter(
    (x) => typeof x === 'string' && x.trim() && x.trim() !== n,
  );
  list.unshift(n);
  store.settings.recentNicknames = list.slice(0, 5);
}
async function fetchTopTanks(account, key, careerBattles, genOpt) {
  // 2.1.11.3 RACE: параллельные загрузки топа (ручная «↻» + автообновление /
  // смена аккаунта) делили общий флаг topTanksError: медленный старый ответ
  // затирал свежий список, ошибка старого вызова отравляла свежий успех, а
  // resolveMastery внутри map писал устаревшие знаки в кэш. Поколение:
  // каждый вызов получает номер; флаг, диагностику и кэш знаков пишет
  // только новейший вызов; устаревший возвращает [] до map.
  const gen = genOpt != null ? genOpt : ++topTanksGen;
  topTanksError = null;
  // 2.1.8.5: пустой ответ перепроверяем повторным запросом без
  // ограничения полей: если поля — причина пустоты, полный запрос
  // вернёт танки. careerBattles — боёв в карьере (0 = новичок).
  const haveBattles = (careerBattles || (store.career && store.career.regularBattles) || 0) > 0;
  let lastEmpty = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fieldsParam =
        attempt === 0
          ? '&fields=tank_id,all.battles,all.wins,all.damage_dealt,all.spotted,all.frags,all.dropped_capture_points,all.survived_battles,all.xp,all.shots,all.hits,mark_of_mastery'
          : '';
      const body = await fetchJson(
        'https://' +
          apiHost(account.region) +
          '/wotb/tanks/stats/?application_id=' +
          bsWu(key) +
          '&account_id=' +
          account.account_id +
          fieldsParam,
        12000,
      );
      const d = bsWp(body);
      if (d.status !== 'ok') throw new Error(wgApiErrorMessage(d, 'топ танков'));
      const list = normalizeTankStatsData(d, account.account_id).filter(
        (x) => x && typeof x === 'object' && x.tank_id != null,
      );
      if (!list.length) {
        lastEmpty = true;
        if (attempt === 0 && haveBattles) continue; // перепроверяем без fields
        if (haveBattles) {
          if (gen === topTanksGen)
            topTanksError =
              'Wargaming API вернуло пустой список танков, хотя у аккаунта есть бои — попробуйте ещё раз чуть позже.';
          return [];
        }
        return [];
      }
      list.sort(
        (a, b) =>
          ((b.all || b.statistics || {}).battles || 0) -
          ((a.all || a.statistics || {}).battles || 0),
      );
      const top = list.slice(0, 6);
      const ids = top.map((x) => x.tank_id).join(',');
      const eb = await fetchJson(
        'https://' +
          apiHost(account.region) +
          '/wotb/encyclopedia/vehicles/?application_id=' +
          bsWu(key) +
          '&tank_id=' +
          ids +
          '&fields=tank_id,name,tier,nation,type,images',
        12000,
      );
      const ed = bsWp(eb);
      const names = {};
      for (const v of ed.data ? bsWv(ed.data) : []) {
        if (!v || v.tank_id == null) continue;
        names[v.tank_id] = {
          name: v.name,
          tier: v.tier,
          nation: normalizeNation(v.nation),
          type: v.type || '',
          image:
            (v.images && (v.images.small || v.images.preview)) ||
            blitzkitTankIcon(v.tank_id, 'big'),
          imageLarge:
            (v.images && (v.images.big || v.images.normal)) || blitzkitTankIcon(v.tank_id, 'big'),
        };
      }
      // 2.1.8.5: часть танков могла не попасть в первый ответ энциклопедии
      // (та же системная причина, что «Танк 17793») — догружаем недостающие
      // через fetchTankMeta с повторными запросами.
      const missingMeta = top.map((x) => bsWS(x.tank_id)).filter((id) => !names[id]);
      if (missingMeta.length) {
        const extra = await fetchTankMeta(account, key, missingMeta);
        for (const [id, m] of bsWe(extra))
          names[id] = {
            name: m.name,
            tier: m.tier,
            nation: m.nation || '',
            type: m.type || '',
            image: m.image || '',
            imageLarge: m.imageLarge || '',
          };
      }
      // 2.1.10.20/2.1.10.24: знаки из второго источника (tanks/achievements)
      // — максимум с mark_of_mastery: tanks/stats иногда даёт 0 при живом
      // знаке в игре. 2.1.10.24: запрашиваем пакетами ровно по танкам топа
      // и добиваем последним известным знаком (resolveMastery), если живые
      // источники молчат — «—» только если знака нет нигде.
      const masteryMap = await fetchTankMasteryMap(
        account,
        key,
        top.map((x) => x.tank_id),
      );
      // 2.1.10.25: сырое mark_of_mastery E 75 — в диагностику (оба источника).
      // 2.1.11.3 RACE: диагностику пишет только новейший вызов.
      if (gen === topTanksGen && lastMasteryDiag) {
        const e75t = top.find((x) => bsWN(x.tank_id) === 9745);
        lastMasteryDiag.e75stats = e75t ? bsWN(e75t.mark_of_mastery) || 0 : null;
        store.lastMasteryDiag = lastMasteryDiag;
      }
      // 2.1.10.23: masteryVer — метка версии, посчитавшей знак. Строки без
      // метки (сохранены версиями ≤2.1.10.21) при загрузке лишаются mastery
      // (см. getState): баг 2.1.10.21 записал в кэш «все — Мастер», и без
      // метки этот мусор вечно показывался бы в «Топ танков», даже когда
      // ключ отозван и живой refetch невозможен.
      // 2.1.11.3 RACE: устаревший ответ не мапит (resolveMastery внутри
      // map писал бы устаревшие знаки в кэш) — вызывающий по своему
      // поколению тоже отбросит результат.
      if (gen !== topTanksGen) return [];
      return top.map((x) => {
        const st = x.all || x.statistics || {};
        const m = names[x.tank_id] || {};
        const res = resolveMastery(
          x.tank_id,
          bsWx(bsWN(x.mark_of_mastery) || 0, masteryMap[x.tank_id] || 0),
        );
        return {
          tankId: bsWN(x.tank_id),
          name: m.name || 'Неизвестный танк',
          tier: m.tier || '',
          nation: m.nation || '',
          type: m.type || '',
          image: m.image || blitzkitTankIcon(x.tank_id, 'big'),
          imageLarge: m.imageLarge || blitzkitTankIcon(x.tank_id, 'big'),
          battles: st.battles || 0,
          winrate: st.battles ? +((100 * (st.wins || 0)) / st.battles).toFixed(2) : null,
          avgDamage: st.battles && st.damage_dealt ? bsWr(st.damage_dealt / st.battles) : null,
          damageTotal: st.damage_dealt || 0,
          wins: st.wins || 0,
          spotted: st.spotted != null ? st.spotted : null,
          frags: st.frags != null ? st.frags : null,
          droppedCapture: st.dropped_capture_points != null ? st.dropped_capture_points : null,
          survived: st.survived_battles != null ? st.survived_battles : null,
          xp: st.xp != null ? st.xp : null,
          shots: st.shots != null ? st.shots : null,
          hits: st.hits != null ? st.hits : null,
          mastery: res.m,
          masteryStale: !!res.stale,
          masteryAt: res.at || null,
          masteryVer: WEB_VERSION,
        };
      });
    } catch (e) {
      if (gen === topTanksGen) topTanksError = e.message || 'ошибка сети';
      return [];
    }
  }
  if (lastEmpty && haveBattles && gen === topTanksGen)
    topTanksError =
      'Wargaming API вернуло пустой список танков, хотя у аккаунта есть бои — попробуйте ещё раз чуть позже.';
  return [];
}
async function reloadTopTanks() {
  if (!store.account)
    return { ok: false, reason: 'no-account', message: 'Сначала выберите аккаунт.' };
  const k = requireApiKey();
  if (!k.ok) return k;
  lastTopTanksFetchAt = bsWd(); // 2.1.10.18: ручная загрузка тоже считается свежей
  const gen = ++topTanksGen;
  const next = await fetchTopTanks(
    store.account,
    k.key,
    store.career ? store.career.regularBattles : 0,
    gen,
  );
  // 2.1.11.3 RACE: устаревший вызов отбрасывается молча (ok:true,
  // stale:true — UI не показывает ложную ошибку, новая загрузка сама
  // доложит свой результат).
  if (gen !== topTanksGen) return { ok: true, stale: true };
  // 2.1.11.3: при ошибке загрузки ХРАНИМ старый список (раньше ручная
  // 2.1.11.3: при ошибке загрузки ХРАНИМ старый список (раньше ручная
  // перезагрузка затирала хороший топ-6 пустым; автообновление так не
  // делает с 2.1.10.x — см. guard в refresh, строка 1630).
  if (topTanksError) {
    saveStore();
    broadcast();
    return { ok: false, message: topTanksError };
  }
  store.topTanks = next;
  saveStore();
  broadcast();
  return { ok: !topTanksError, message: topTanksError || undefined };
}
// 2.1.8.7: резервная база имён танков, которых НЕТ в энциклопедии
// Wargaming (encyclopedia/vehicles возвращает для них null — повторные
// запросы пакетами 50→25→полный→по одному не помогают, потому что
// возвращать нечего). 18 танков, все проверены по файлам игры (BlitzKit
// definitions) и независимым источникам:
//  - 7169 IS-7, 17793 Rinoceronte, 11825 BZ-75 — танки X уровня, которые
//    энциклопедия почему-то не отдаёт (проверено и по blitzanalysiz.com:
//    «IS-7 is a Soviet Tier X Heavy Tank», «Rinoceronte is a European
//    Tier X Heavy Tank», «BZ-75 is a Chinese Tier X Heavy Tank»);
//  - 10 удалённых из игры танков (deprecated в файлах игры) — их давно
//    нет в энциклопедии, но у игроков осталась статистика: Medium I, T1,
//    FT, R. Otsu, NC-31, L.Tr., MS-1 mod. 1, WarDuck, Mk I* Heavy Tank
//    (все I уровня) и T49 A (VII уровня);
//  - 5 танков из тестирования (testing в файлах игры): ZQ-90, AC Teichos,
//    Zmije, XM57, Jezevec.
// Картинка у резерва — иконка BlitzKit по id (проверено: отдаётся).
// Остальные танки — в полной таблице TANK_META_TABLE: если энциклопедия
// не знает танк, имя берётся оттуда.
// 2.1.8.6: account/info с защитой от частичного ответа. Запрос с
// fields иногда возвращает аккаунт без statistics.all (у _ALove_
// винрейт и средний урон из-за этого были прочерками при 55 789 боях:
// buildCareer без all даёт winrate null). Если all отсутствует —
// один раз перезапрашиваем статистику БЕЗ фильтра полей и берём её.
// 2.1.10.23: лёгкая проверка перед тяжёлым обновлением: один запрос
// account/info ТОЛЬКО с полем last_battle_time (байты вместо полного
// account/info + tanks/stats). Если время последнего боя не изменилось —
// новых боёв не было, и полный запрос не нужен вообще. Возвращает число
// (unix) или null, если API поле не отдало / запрос не удался (тогда
// вызывающий код делает полный запрос, как раньше).
async function fetchLastBattleTime(acc, key) {
  try {
    const url =
      'https://' +
      apiHost(acc.region) +
      '/wotb/account/info/?application_id=' +
      bsWu(key) +
      '&account_id=' +
      acc.account_id +
      '&fields=last_battle_time';
    const d = bsWp(await fetchJson(url, 8000));
    const info = d && d.status === 'ok' && d.data && d.data[acc.account_id];
    const v = info ? bsWN(info.last_battle_time) : NaN;
    return bsWi(v) && v > 0 ? v : null;
  } catch (e) {
    return null;
  }
}
async function fetchAccountInfo(acc, key, opts) {
  const base =
    'https://' +
    apiHost(acc.region) +
    '/wotb/account/info/?application_id=' +
    bsWu(key) +
    '&account_id=' +
    acc.account_id +
    '&extra=statistics.rating';
  // 2.1.10.23: retry=true — ретраи с backoff 1с/4с/16с (только при
  // ручном обновлении и выборе аккаунта; автообновление — 1 попытка).
  const get = opts && opts.retry ? (u, t) => fetchJsonRetry(u, t) : fetchJson;
  const body = await get(base + '&fields=' + ACCOUNT_INFO_FIELDS, 12000);
  const d = bsWp(body);
  if (d.status !== 'ok') return d;
  const info = d.data && d.data[acc.account_id];
  if (info && (!info.statistics || !info.statistics.all || info.statistics.all.battles == null)) {
    try {
      const body2 = await fetchJson(base, 12000);
      const d2 = bsWp(body2);
      const info2 = d2.data && d2.data[acc.account_id];
      if (d2.status === 'ok' && info2 && info2.statistics && info2.statistics.all) return d2;
    } catch (e) {
      /* оставляем первый ответ — лучше частичные данные, чем падение */
    }
  }
  return d;
}
// ---------- Награды / медали (2.1.9.1) ----------
// ПРОВЕРЕНО по официальной документации Wargaming (9 дек 2026):
// - /wotb/account/achievements/ отдаёт {achievements:{id:кол-во},
//   max_series:{id:максимум серии}} — реально заработанные медали;
// - /wotb/encyclopedia/achievements/ отдаёт по каждому id название,
//   описание и картинки (image / image_big), раздел (section) и порядок.
// А вот статистики за 30/90/365 дней API НЕ отдаёт: в
// /wotb/account/info/ только lifetime statistics.all/clan/rating —
// цифры за дни в официальном профиле Wargaming считает сам из своих
// внутренних данных. На сайте периоды — из наших снимков (динамика за
// месяц/90 дней/год в dynamicsHtml), цифры не выдумываются.
// Награды грузятся best-effort: их ошибка никогда не роняет загрузку
// аккаунта или обновление карьеры.
const ACH_SECTION_RU = {
  action: 'Акции',
  battle: 'Боевые',
  special: 'Особые',
  clan: 'Клановые',
  commemorative: 'Памятные',
  epic: 'Эпические',
  hero: 'Героические',
  class: 'Классовые',
  series: 'Серии',
  stage: 'Этапы',
  group: 'Групповые',
  platoon: 'Взводные',
  step: 'Этапы',
  title: 'Звания',
};
// 2.1.9.2: Wargaming API отдаёт картинки наград по http://, а сайт
// работает по https:// — браузер блокирует http-картинки на https-странице
// (mixed content), и все медали показывались битыми. Переводим http:// в
// https:// — статический хост WG отдаёт картинки и по https (проверено:
// https://api.worldoftanks.eu/static/.../achievement/big/warrior.png — 200).
// 2.1.9.4: адреса из энциклопедии WG мёртвые в том виде, в каком их отдаёт
// API: старая версия статики (2.1.0) и путь wotb — 404, а small вообще не
// существует (проверено живыми запросами 9 дек 2026). Рабочий адрес —
// версия 2.77.0, путь wot, только big (нашёл через GunMarks Tankopedia:
// api.worldoftanks.eu/static/2.77.0/wot/encyclopedia/achievement/big/).
// Переписываем любой адрес картинки награды на рабочий; остальные адреса —
// 11 дек 2026: переписывает адрес картинки награды ТОЛЬКО в локальный
// файл комплекта (assets/offline/achievements/wg/<имя>). Сетевых адресов
// больше нет: энциклопедия WG отдаёт мёртвые адреса, а старые адреса
// из кэша чинятся здесь при показе (buildAchievementsView прогоняет
// их через эту функцию).
function normalizeWgImgUrl(u) {
  if (!u || typeof u !== 'string') return null;
  if (u.indexOf('assets/offline/') === 0 || u.indexOf('/assets/offline/') === 0) return u;
  if (u.indexOf('data:') === 0 || u.indexOf('blob:') === 0) return u;
  let p = u;
  if (p.indexOf('//') === 0) p = p.slice(2);
  else if (/^https?:\/\//i.test(p)) p = p.replace(/^https?:\/\/[^/]+/i, '');
  const m = p.match(
    /^\/static\/[^/]+\/wotb?\/encyclopedia\/achievement\/(?:big|small)\/([^/?#]+)$/,
  );
  if (m) return 'assets/offline/achievements/wg/' + m[1];
  return null;
}
// 2.1.9.3: запасные иконки наград — настоящие картинки медалей из
// файлов игры (вики Blitz, static.wikia.nocookie.net). Проверено живыми
// запросами 9 дек 2026: все 65 адресов отдают 200 (image/webp), картинки
// сверены визуально (медаль Колобанова, знак «Класс I», «Снайпер»).
// Нужно, потому что адреса картинок из энциклопедии Wargaming мёртвые:
// http-адреса после перевода в https отдают 404 — и медали показывались
// звёздочкой ★. Цепочка: картинка WG → эта запасная → ★ (только если
// картинки нет нигде). Ключ — id награды из Wargaming API.
// 2.1.11.3: запасные иконки наград — ТОЛЬКО локальные файлы из комплекта
// (assets/offline/achievements/: wikia/<id>.webp — картинки из файлов игры,
// wg/<имя>.png — статика Wargaming). Сетевых адресов здесь больше нет:
// вики (static.wikia.nocookie.net) и статика WG как запасной адрес удалены
// 11 дек 2026 («всё наше, без внешних ссылок»). Цепочка показа: картинка
// WG из энциклопедии (нормализованная в локальный путь) -> эта запасная ->
// ★ (только если картинки нет нигде). Ключ — id награды из Wargaming API.
// Для «Мастера» (markOfMastery) — wikia/markOfMastery.webp: Ace_Tanker.png
// это ДРУГАЯ награда («Танкист-ас»), а не знак классности «Мастер».
const ACH_IMG_FALLBACK = {
  markOfMastery: 'assets/offline/achievements/wikia/markOfMastery.webp',
  markOfMasteryI: 'assets/offline/achievements/wikia/markOfMasteryI.webp',
  markOfMasteryII: 'assets/offline/achievements/wikia/markOfMasteryII.webp',
  markOfMasteryIII: 'assets/offline/achievements/wikia/markOfMasteryIII.webp',
  warrior: 'assets/offline/achievements/wikia/warrior.webp',
  mainGun: 'assets/offline/achievements/wikia/mainGun.webp',
  supporter: 'assets/offline/achievements/wikia/supporter.webp',
  camper: 'assets/offline/achievements/wikia/camper.webp',
  evileye: 'assets/offline/achievements/wikia/evileye.webp',
  steelwall: 'assets/offline/achievements/wikia/steelwall.webp',
  defender: 'assets/offline/achievements/wikia/defender.webp',
  invader: 'assets/offline/achievements/wikia/invader.webp',
  scout: 'assets/offline/achievements/wikia/scout.webp',
  heroesOfRassenay: 'assets/offline/achievements/wikia/heroesOfRassenay.webp',
  medalLafayettePool: 'assets/offline/achievements/wikia/medalLafayettePool.webp',
  medalRadleyWalters: 'assets/offline/achievements/wikia/medalRadleyWalters.webp',
  medalKolobanov: 'assets/offline/achievements/wikia/medalKolobanov.webp',
  medalNikolas: 'assets/offline/achievements/wikia/medalNikolas.webp',
  medalOskin: 'assets/offline/achievements/wikia/medalOskin.webp',
  medalLehvaslaiho: 'assets/offline/achievements/wikia/medalLehvaslaiho.webp',
  medalHalonen: 'assets/offline/achievements/wikia/medalHalonen.webp',
  medalDeLanglade: 'assets/offline/achievements/wikia/medalDeLanglade.webp',
  medalTarcay: 'assets/offline/achievements/wikia/medalTarcay.webp',
  medalBrunoPietro: 'assets/offline/achievements/wikia/medalBrunoPietro.webp',
  medalBillotte: 'assets/offline/achievements/wikia/medalBillotte.webp',
  medalFadin: 'assets/offline/achievements/wikia/medalFadin.webp',
  huntsman: 'assets/offline/achievements/wikia/huntsman.webp',
  bombardier: 'assets/offline/achievements/wikia/bombardier.webp',
  ironMan: 'assets/offline/achievements/wikia/ironMan.webp',
  sturdy: 'assets/offline/achievements/wikia/sturdy.webp',
  lucky: 'assets/offline/achievements/wikia/lucky.webp',
  cadet: 'assets/offline/achievements/wikia/cadet.webp',
  firstBlood: 'assets/offline/achievements/wikia/firstBlood.webp',
  firstVictory: 'assets/offline/achievements/wikia/firstVictory.webp',
  diehard: 'assets/offline/achievements/wikia/diehard.webp',
  invincible: 'assets/offline/achievements/wikia/invincible.webp',
  kamikaze: 'assets/offline/achievements/wikia/kamikaze.webp',
  raider: 'assets/offline/achievements/wikia/raider.webp',
  handOfDeath: 'assets/offline/achievements/wikia/handOfDeath.webp',
  mousebane: 'assets/offline/achievements/wikia/mousebane.webp',
  pattonValley: 'assets/offline/achievements/wikia/pattonValley.webp',
  hunter: 'assets/offline/achievements/wikia/hunter.webp',
  lionOfSinai: 'assets/offline/achievements/wikia/lionOfSinai.webp',
  sinaiLion: 'assets/offline/achievements/wikia/lionOfSinai.webp',
  masterGunner: 'assets/offline/achievements/wikia/masterGunner.webp',
  sharpshooter: 'assets/offline/achievements/wikia/sharpshooter.webp',
  mechanicEngineer: 'assets/offline/achievements/wikia/mechanicEngineer.webp',
  tankExpert: 'assets/offline/achievements/wikia/tankExpert.webp',
  mechanicEngineer0: 'assets/offline/achievements/wikia/mechanicEngineer0.webp',
  mechanicEngineer1: 'assets/offline/achievements/wikia/mechanicEngineer1.webp',
  mechanicEngineer2: 'assets/offline/achievements/wikia/mechanicEngineer2.webp',
  mechanicEngineer3: 'assets/offline/achievements/wikia/mechanicEngineer3.webp',
  mechanicEngineer4: 'assets/offline/achievements/wikia/mechanicEngineer4.webp',
  mechanicEngineer5: 'assets/offline/achievements/wikia/mechanicEngineer5.webp',
  mechanicEngineer6: 'assets/offline/achievements/wikia/mechanicEngineer6.webp',
  mechanicEngineer7: 'assets/offline/achievements/wikia/mechanicEngineer7.webp',
  expert0: 'assets/offline/achievements/wikia/expert0.webp',
  expert1: 'assets/offline/achievements/wikia/expert1.webp',
  expert2: 'assets/offline/achievements/wikia/expert2.webp',
  expert3: 'assets/offline/achievements/wikia/expert3.webp',
  expert4: 'assets/offline/achievements/wikia/expert4.webp',
  expert5: 'assets/offline/achievements/wikia/expert5.webp',
  expert6: 'assets/offline/achievements/wikia/expert6.webp',
  expert7: 'assets/offline/achievements/wikia/expert7.webp',
  sniper: 'assets/offline/achievements/wikia/sniper.webp',
  beasthunter: 'assets/offline/achievements/wg/beasthunter.png',
  armorPiercer: 'assets/offline/achievements/wg/armorPiercer.png',
  titleSniper: 'assets/offline/achievements/wg/titleSniper.png',
  sinai: 'assets/offline/achievements/wg/sinai.png',
  medalBrothersInArms: 'assets/offline/achievements/wg/medalBrothersInArms.png',
  medalCrucialContribution: 'assets/offline/achievements/wg/medalCrucialContribution.png',
  medalOrlik: 'assets/offline/achievements/wg/medalOrlik.png',
  medalKay: 'assets/offline/achievements/wg/medalKay1.png',
  medalCarius: 'assets/offline/achievements/wg/medalCarius1.png',
  medalEkins: 'assets/offline/achievements/wg/medalEkins1.png',
  medalKnispel: 'assets/offline/achievements/wg/medalKnispel1.png',
  medalPoppel: 'assets/offline/achievements/wg/medalPoppel1.png',
  medalPopel: 'assets/offline/achievements/wg/medalPoppel1.png',
  medalAbrams: 'assets/offline/achievements/wg/medalAbrams1.png',
  medalLeClerc: 'assets/offline/achievements/wg/medalLeClerc1.png',
  medalLeclerc: 'assets/offline/achievements/wg/medalLeClerc1.png',
  medalLavrinenko: 'assets/offline/achievements/wg/medalLavrinenko1.png',
  tankExpert0: 'assets/offline/achievements/wg/tankExpert0.png',
  tankExpert1: 'assets/offline/achievements/wg/tankExpert1.png',
  tankExpert2: 'assets/offline/achievements/wg/tankExpert2.png',
  tankExpert3: 'assets/offline/achievements/wg/tankExpert3.png',
  tankExpert4: 'assets/offline/achievements/wg/tankExpert4.png',
  tankExpert5: 'assets/offline/achievements/wg/tankExpert5.png',
  tankExpert6: 'assets/offline/achievements/wg/tankExpert6.png',
  tankExpert7: 'assets/offline/achievements/wg/tankExpert7.png',
  mechanicEngineer8: 'assets/offline/achievements/wg/mechanicEngineer8.png',
};
// 2.1.9.4: русские описания условий наград — запасной текст, если
// энциклопедия Wargaming не отдала description/condition (тогда подсказка
// медали была бы пустой — только название). Условия — из игры (вики Blitz
// «Medals», namu.wiki «World of Tanks Blitz/Achievements», GameFAQs):
// проценты знаков классности — 99/95/80/50; классы медалей этапов —
// IV/III/II/I. Текст WG всегда в приоритете: этот текст показывается,
// только когда у награды нет своего описания. Три новые награды
// (beasthunter, armorPiercer, titleSniper) на вики не описаны — для них
// общее описание подвига без выдуманных чисел.
const ACH_DESC_RU = {
  markOfMastery:
    'Заработать за бой больше опыта, чем 99% игроков на этом танке за последние 7 дней.',
  markOfMasteryI:
    'Заработать за бой больше опыта, чем 95% игроков на этом танке за последние 7 дней.',
  markOfMasteryII:
    'Заработать за бой больше опыта, чем 80% игроков на этом танке за последние 7 дней.',
  markOfMasteryIII:
    'Заработать за бой больше опыта, чем 50% игроков на этом танке за последние 7 дней.',
  warrior: 'Уничтожить больше танков противника, чем любой другой игрок (не менее 4).',
  mainGun:
    'Нанести наибольший урон в бою — не менее 1 000 ед. и не менее 35% суммарной прочности танков противника.',
  supporter:
    'Повредить 4 и более танков противника или сбить им гусеницы — больше, чем любой другой игрок.',
  camper:
    'Нанести наибольший урон в бою с расстояния не менее 250 м (не менее 8 выстрелов, точность не менее 85%, урон не менее 1 000).',
  evileye: 'Засветить 3 и более танков противника, по которым союзники нанесли урон.',
  steelwall:
    'Получить не менее 11 попаданий и не менее 1 000 ед. потенциального урона — и выжить в бою.',
  defender: 'Сбить больше всех очков захвата своей базы (не менее 70).',
  invader:
    'Заработать больше всех очков захвата базы противника (не менее 80) и победить захватом базы.',
  scout: 'Засветить больше всех танков противника в своей команде (не менее 5) и победить в бою.',
  huntsman: 'Уничтожить все лёгкие танки противника в одном бою (не менее 3).',
  bombardier: 'Уничтожить не менее 2 танков противника одним снарядом.',
  ironMan: 'Выдержать не менее 10 рикошетов и непробитий подряд от игроков противника.',
  sturdy: 'Выжить после рикошета или непробития, когда осталось менее 10% прочности.',
  lucky:
    'Находиться в пределах 10 м от танка противника, когда его уничтожает другой игрок противника.',
  cadet: 'Пройти боевое обучение.',
  firstBlood: 'Уничтожить первый танк противника.',
  firstVictory: 'Одержать первую победу в обычном бою с другими игроками.',
  heroesOfRassenay: 'Уничтожить 7 танков противника в одном бою.',
  medalLafayettePool:
    'Уничтожить 6 танков противника в одном бою (только на технике V уровня и выше).',
  medalRadleyWalters:
    'Уничтожить 5 танков противника в одном бою (только на технике V уровня и выше).',
  medalKolobanov: 'Остаться одному против 3 и более танков противника — и победить в бою.',
  medalNikolas:
    'Уничтожить не менее 4 танков противника на среднем танке в одном бою (противник минимум на уровень выше).',
  medalOskin:
    'Уничтожить 3 танка противника на среднем танке в одном бою (противник минимум на уровень выше).',
  medalLehvaslaiho:
    'Уничтожить 2 танка противника на среднем танке в одном бою (противник минимум на уровень выше).',
  medalOrlik:
    'Уничтожить не менее 2 танков противника на лёгком танке в одном бою (противник минимум на уровень выше).',
  medalHalonen:
    'Уничтожить не менее 3 танков противника на ПТ-САУ в одном бою (противник минимум на уровень выше).',
  medalDeLanglade: 'Уничтожить не менее 3 танков противника, захватывающих базу, в одном бою.',
  medalTarcay:
    'Уничтожить 5 и более танков противника, имея не менее 5 повреждённых модулей и не более 20% прочности, — и выжить.',
  medalBrunoPietro:
    'Уничтожить 3–4 танка противника, имея не менее 5 повреждённых модулей и не более 20% прочности, — и выжить.',
  medalBillotte:
    'Уничтожить 2 танка противника, имея не менее 5 повреждённых модулей и не более 20% прочности, — и выжить.',
  medalFadin: 'Уничтожить последний танк противника в бою последним снарядом в боекомплекте.',
  medalCrucialContribution:
    'Уничтожить взводом 6 и более танков противника. Награду получают оба игрока взвода.',
  medalBrothersInArms:
    'Каждый игрок взвода уничтожает не менее 2 танков противника, при этом все игроки взвода выживают в бою.',
  jointVictory:
    'Победы во взводе (накопительно): IV степень — 1, III — 10, II — 100, I — 1 000 побед.',
  avenger:
    'Уничтожить противника, уничтожившего члена вашего взвода (накопительно): IV — 1, III — 10, II — 100, I — 1 000.',
  medalKay: 'Знаки «Герой боя» (накопительно): IV — 1, III — 10, II — 100, I — 1 000.',
  medalCarius:
    'Уничтоженные танки противника (накопительно): IV — 10, III — 100, II — 1 000, I — 10 000.',
  medalEkins:
    'Уничтоженные танки противника VIII–X уровней (накопительно): IV — 3, III — 30, II — 300, I — 3 000.',
  medalKnispel:
    'Суммарный нанесённый и полученный урон (накопительно): IV — 10 000, III — 100 000, II — 1 000 000, I — 10 000 000.',
  medalPoppel:
    'Засвеченные танки противника (накопительно): IV — 20, III — 200, II — 2 000, I — 20 000.',
  medalPopel:
    'Засвеченные танки противника (накопительно): IV — 20, III — 200, II — 2 000, I — 20 000.',
  medalAbrams:
    'Победы команды, в которых игрок выжил в бою (накопительно): IV — 10, III — 100, II — 1 000, I — 10 000.',
  medalLeClerc:
    'Очки захвата базы противника (накопительно): IV — 30, III — 300, II — 3 000, I — 30 000.',
  medalLeclerc:
    'Очки захвата базы противника (накопительно): IV — 30, III — 300, II — 3 000, I — 30 000.',
  medalLavrinenko:
    'Сбитые очки захвата своей базы (накопительно, до 100 очков за бой): IV — 30, III — 300, II — 3 000, I — 30 000.',
  medalSkirmish:
    'Очки победы, заработанные в стычках (накопительно): IV — 10 000, III — 100 000, II — 1 000 000, I — 10 000 000.',
  diehard: 'Выжить в 10 боях подряд на одном танке.',
  sniper:
    'Произвести не менее 85% попаданий, сделав минимум 10 выстрелов с потенциальным уроном не менее 1 000 ед.',
  handOfDeath:
    'Уничтожить не менее 3 танков противника подряд, причём второй и каждый следующий — одним снарядом.',
  mousebane: 'Уничтожить 10 танков Pz.Kpfw. VIII Maus.',
  pattonValley: 'Уничтожить 100 танков Patton (M46 Patton, M48A1 Patton III, M60 и др.).',
  beasthunter:
    'Уничтожать танки, названные в честь животных (Tiger, Panther, Leopard, Lion и др.).',
  sinai:
    'Уничтожить не менее 100 танков серии ИС и машин на их базе (ИС, ИС-3, ИС-7, ИСУ-152, Объект 268 и др.).',
  lionOfSinai:
    'Уничтожить не менее 100 танков серии ИС и машин на их базе (ИС, ИС-3, ИС-7, ИСУ-152, Объект 268 и др.).',
  armorPiercer: 'Пробивать броню танков противника — награда за серию пробитий в боях.',
  titleSniper: 'Попадать по противнику сериями точных выстрелов — награда за меткую стрельбу.',
  hunter: 'Уничтожить 100 танков «кошачьего семейства» (Tiger, Panther, Leopard, Löwe и др.).',
  masterGunner: 'Пробить броню противника не менее 10 раз подряд.',
  sharpshooter: 'Попасть по танкам противника 10 и более раз подряд, не промахнувшись.',
  mechanicEngineer: 'Исследовать все танки во всех ветках развития.',
  tankExpert: 'Уничтожить все танки каждой нации, кроме премиумных и коллекционных.',
  mechanicEngineer0: 'Исследовать все танки советской ветки развития.',
  mechanicEngineer1: 'Исследовать все танки немецкой ветки развития.',
  mechanicEngineer2: 'Исследовать все танки американской ветки развития.',
  mechanicEngineer3: 'Исследовать все танки китайской ветки развития.',
  mechanicEngineer4: 'Исследовать все танки французской ветки развития.',
  mechanicEngineer5: 'Исследовать все танки британской ветки развития.',
  mechanicEngineer6: 'Исследовать все танки японской ветки развития.',
  mechanicEngineer7: 'Исследовать все танки европейской ветки развития.',
  mechanicEngineer8: 'Исследовать все танки сборной ветки развития.',
  tankExpert0: 'Уничтожить все танки советской ветки, кроме премиумных и коллекционных.',
  tankExpert1: 'Уничтожить все танки немецкой ветки, кроме премиумных и коллекционных.',
  tankExpert2: 'Уничтожить все танки американской ветки, кроме премиумных и коллекционных.',
  tankExpert3: 'Уничтожить все танки китайской ветки, кроме премиумных и коллекционных.',
  tankExpert4: 'Уничтожить все танки французской ветки, кроме премиумных и коллекционных.',
  tankExpert5: 'Уничтожить все танки британской ветки, кроме премиумных и коллекционных.',
  tankExpert6: 'Уничтожить все танки японской ветки, кроме премиумных и коллекционных.',
  tankExpert7: 'Уничтожить все танки европейской ветки, кроме премиумных и коллекционных.',
  invincible: 'Выжить не менее чем в 5 боях подряд, не получив урона.',
  kamikaze: 'Уничтожить танк противника тараном (противник выше уровнем).',
  raider: 'Остаться незамеченным весь бой и в одиночку захватить базу противника.',
};
function wgLanguage() {
  // ПBJ5-230: энциклопедия/медали WG — на языке интерфейса.
  try {
    var l = bsWp(bsWl().getItem('blitz-ideas-lang-v1') || '"ru"');
    return ['ru', 'en', 'uk'].includes(l) ? l : 'ru';
  } catch (e) {
    return 'ru';
  }
}
async function fetchAchievementsMeta(key, region) {
  if (store.achMeta && bsWk(store.achMeta).length && store.achMetaLang === wgLanguage())
    return store.achMeta;
  const body = await fetchJson(
    'https://' +
      apiHost(region) +
      '/wotb/encyclopedia/achievements/?application_id=' +
      bsWu(key) +
      '&language=' +
      wgLanguage(),
    15000,
  );
  const d = bsWp(body);
  if (d.status !== 'ok') throw new Error(wgApiErrorMessage(d, 'энциклопедия наград'));
  const meta = {};
  const raw = d.data || {};
  const list = bsWa(raw) ? raw : bsWk(raw).map((k) => raw[k]);
  for (const m of list) {
    if (!m || typeof m !== 'object') continue;
    const id = bsWS(m.achievement_id || m.id || '');
    if (!id) continue;
    // 2.1.9.2: у наград с вариантами (знаки классности и т.п.) картинки
    // лежат в options, а у самой награды image/image_big — null.
    let img = m.image || null,
      imgBig = m.image_big || null;
    if (!img && !imgBig && bsWa(m.options) && m.options.length) {
      const o = m.options.find((x) => x && (x.image_big || x.image)) || m.options[0] || {};
      img = o.image || null;
      imgBig = o.image_big || null;
    }
    meta[id] = {
      name: m.name || humanizeAchName(id),
      image: normalizeWgImgUrl(img),
      imageBig: normalizeWgImgUrl(imgBig),
      section: m.section || '',
      order: m.order == null ? 9999 : m.order,
      condition: m.condition || '',
      description: m.description || '',
    };
  }
  store.achMeta = meta;
  store.achMetaLang = wgLanguage();
  saveStore();
  return meta;
}
async function fetchAchievements(account, key) {
  const body = await fetchJson(
    'https://' +
      apiHost(account.region) +
      '/wotb/account/achievements/?application_id=' +
      bsWu(key) +
      '&account_id=' +
      account.account_id,
    12000,
  );
  const d = bsWp(body);
  if (d.status !== 'ok') throw new Error(wgApiErrorMessage(d, 'награды'));
  const info = (d.data && d.data[account.account_id]) || {};
  return { earned: info.achievements || {}, maxSeries: info.max_series || {} };
}
// 2.1.10.18: человекочитаемое имя награды, если энциклопедия WG его не
// отдала (мета не загрузилась, а награда уже есть в сохранённых данных).
// Технический id (medalCrucialContribution, markOfMasteryI) в текст
// никогда не попадает: префиксы снимаются, camelCase разбивается на
// слова — «Crucial Contribution», «Mastery I». Это запасной вариант:
// обычно имя приходит из энциклопедии на русском.
function humanizeAchName(id) {
  let s = bsWS(id || '');
  s = s.replace(/^(medal|title|step|markOfMastery|series|stage)/, '');
  s = s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
  s = s.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  return s || 'Награда';
}
function buildAchievementsView(earned, maxSeries, meta) {
  const items = bsWk(earned || {})
    .map((id) => {
      const m = (meta && meta[id]) || {
        name: humanizeAchName(id),
        image: null,
        imageBig: null,
        section: '',
        order: 9999,
        condition: '',
        description: '',
      };
      // 2.1.9.4: русское описание условия — из энциклопедии WG, а если его
      // нет — запасное из таблицы ACH_DESC_RU, чтобы подсказка не была пустой.
      const fbDesc = ACH_DESC_RU[id] || '';
      return {
        id,
        name: m.name,
        count: bsWN(earned[id]) || 0,
        maxSeries: maxSeries && maxSeries[id] != null ? bsWN(maxSeries[id]) : null,
        image: normalizeWgImgUrl(m.image),
        imageBig: normalizeWgImgUrl(m.imageBig),
        fbImage: ACH_IMG_FALLBACK[id] || null,
        section: m.section,
        sectionRu: ACH_SECTION_RU[m.section] || 'Прочие',
        order: m.order,
        condition: m.condition || (m.description ? fbDesc : ''),
        description: m.description || fbDesc,
      };
    })
    .filter((x) => x.count > 0)
    .sort(
      (a, b) =>
        (a.section || '').localeCompare(b.section || '') ||
        a.order - b.order ||
        a.name.localeCompare(b.name),
    );
  return { items, total: items.length, updatedAt: new Date().toISOString() };
}
async function loadAchievements(account, key) {
  try {
    const meta = await fetchAchievementsMeta(key, account.region);
    const ach = await fetchAchievements(account, key);
    const prevAchItems =
      store.achievements && bsWa(store.achievements.items) ? store.achievements.items : [];
    achievementsView = buildAchievementsView(ach.earned, ach.maxSeries, meta);
    achievementsError = null;
    lastAchievementsLoadAt = bsWd(); // 2.1.10.10: метка для троттлинга в refreshStats
    store.achievements = {
      items: achievementsView.items.map((x) => ({
        id: x.id,
        count: x.count,
        maxSeries: x.maxSeries,
      })),
      updatedAt: achievementsView.updatedAt,
    };
    // Конфетти: новая медаль — только id, которых не было в прошлом снимке.
    // Первый снимок — не событие (все медали pre-existing).
    if (prevAchItems.length && typeof BlitzCelebrate !== 'undefined') {
      const freshAch = BlitzCelebrate.newAchievementEvents(prevAchItems, achievementsView.items);
      if (freshAch.length)
        fireCelebration(
          'achievement',
          BlitzCelebrate.achievementCelebrationKey(freshAch),
          freshAch.length === 1 ? freshAch[0].name : freshAch.length + ' новых медалей',
        );
    }
    saveStore();
    return { ok: true };
  } catch (e) {
    achievementsError = e.message || 'Не удалось загрузить награды.';
    return { ok: false, message: achievementsError };
  }
}
// Вид для getState(): живой, либо восстановленный из сохранённых данных
// (без нового запроса — награды и мета лежат в localStorage).
function achievementsState() {
  if (achievementsView) return Object.assign({}, achievementsView, { error: achievementsError });
  const saved = store.achievements;
  if (saved && bsWa(saved.items) && saved.items.length) {
    const earned = {},
      maxSeries = {};
    for (const it of saved.items) {
      earned[it.id] = it.count;
      if (it.maxSeries != null) maxSeries[it.id] = it.maxSeries;
    }
    const view = buildAchievementsView(earned, maxSeries, store.achMeta || {});
    view.updatedAt = saved.updatedAt || view.updatedAt;
    return Object.assign({}, view, { error: achievementsError });
  }
  return { items: [], total: 0, updatedAt: null, error: achievementsError };
}
// 11 дек 2026: иконки танков — локально (assets/tanks/big/<id>.webp,
// 742 файла из комплекта). Запасная картинка везде — big.webp (цветная
// 3D-картинка; small.webp — монохромный силуэт, поэтому не используется).
// Несуществующий id даёт 404 — тогда onerror в рендере показывает
// силуэт-заглушку. Используется как запасная картинка везде, где у
// энциклопедии WG нет images, и для танков из резервной базы.
// 2.1.10.23: ЕДИНЫЙ источник нации танка. Канонический набор — как в
// энциклопедии Wargaming (и как ключи nationFlagSvg/NATION_NAMES в
// index.html): ussr, germany, usa, uk, france, china, japan, czech,
// sweden, poland, italy, european, other. Всё остальное (включая
// мусор/опечатки из ответов API) — в '' (флаг «?»), а не в угаданную
// нацию. TANK_META_TABLE — ТОЛЬКО fallback, когда энциклопедия танк
// не знает; резервная база FALLBACK_TANK_META удалена — все её 18
// танков есть в таблице с той же нацией.
const KNOWN_NATIONS = [
  'ussr',
  'germany',
  'usa',
  'uk',
  'france',
  'china',
  'japan',
  'czech',
  'sweden',
  'poland',
  'italy',
  'european',
  'other',
];
function normalizeNation(n) {
  // ПDX33-wgapi: новая нация не стирается в '' — безопасное слово
  // проходит как есть (как в приложении), мусор отбрасывается.
  const v = bsWS(n || '')
    .trim()
    .toLowerCase();
  return /^[a-z][a-z0-9_-]{0,31}$/.test(v) ? v : '';
}
function blitzkitTankIcon(id, size) {
  // 11 дек 2026: только локальный файл из комплекта; size игнорируется —
  // в комплекте только цветные big.webp (small.webp — силуэт, не храним).
  return 'assets/tanks/big/' + id + '.webp';
}
// 2.1.8.7: ПОЛНАЯ таблица всех танков игры — 742 танка, распакована из
// BlitzKit definitions (файлы игры, api.blitzkit.app/definitions/
// tanks.pb, версия игры 11.22): id|имя|нация|уровень|класс WG. Это
// страховка: если энциклопедия WG танк не знает, имя берётся отсюда —
// «Неизвестный танк» остаётся только для id, которых нет даже в файлах
// игры (будущие танки из новых обновлений). Имена — английские, как в
// энциклопедии WG («IS-7», «Rinoceronte»).
const TANK_META_TABLE =
  "1|T-34|ussr|5|mediumTank;17|Pz. IV G|germany|5|mediumTank;33|T14|usa|5|heavyTank;49|Type 59|china|8|mediumTank;81|Medium I|uk|1|mediumTank;113|Vindicator UM|other|7|AT-SPG;257|SU-85|ussr|5|AT-SPG;289|M3 Stuart|usa|2|lightTank;321|D2|france|3|heavyTank;337|Medium II|uk|2|mediumTank;353|Chi-Ni|japan|2|mediumTank;385|Progetto 65|european|10|mediumTank;513|IS|ussr|7|heavyTank;529|Tiger I|germany|7|heavyTank;545|T1|usa|1|lightTank;577|FT|france|1|lightTank;593|Sherman Firefly|uk|6|mediumTank;609|R. Otsu|japan|1|lightTank;625|Strv 74A2|other|6|mediumTank;641|Standard B|european|9|mediumTank;769|BT-7|ussr|3|lightTank;785|Pz. 35 (t)|germany|2|lightTank;801|M6|usa|6|heavyTank;817|WZ-111|china|8|heavyTank;849|Matilda|uk|4|heavyTank;865|Ha-Go|japan|1|lightTank;881|Edelweiss|other|7|mediumTank;897|P.44 Pantera|european|8|mediumTank;1025|BT-2|ussr|2|lightTank;1041|StuG III G|germany|5|AT-SPG;1057|M4 Sherman|usa|5|mediumTank;1073|T-34-1|china|7|mediumTank;1089|B1|france|4|heavyTank;1105|Cromwell|uk|6|mediumTank;1121|Chi-Ri|japan|7|mediumTank;1137|Predator UM|other|7|heavyTank;1153|P.43 ter|european|7|mediumTank;1297|Panther|germany|7|mediumTank;1313|M4A3E8|usa|6|mediumTank;1329|NC-31|china|1|lightTank;1361|Churchill Mk. VI|uk|6|heavyTank;1377|Chi-Nu|japan|5|mediumTank;1393|Nameless|other|7|heavyTank;1409|P.43 bis|european|6|mediumTank;1537|T-28 mod. 1940|ussr|4|mediumTank;1553|Jg.Pz. IV|germany|6|AT-SPG;1569|T20|usa|7|mediumTank;1585|T-34-2|china|8|mediumTank;1601|D1|france|2|lightTank;1617|Sherman V|uk|5|mediumTank;1633|Chi-He|japan|4|mediumTank;1649|Helsing|other|7|AT-SPG;1665|Lago|european|4|mediumTank;1809|Hetzer|germany|4|AT-SPG;1825|M2 Light|usa|1|lightTank;1841|WZ-120|china|9|mediumTank;1857|B-C 25 t AP|france|9|lightTank;1889|Chi-To|japan|6|mediumTank;1905|O-47|other|8|mediumTank;1921|Strv m/42|european|5|mediumTank;2049|A-20|ussr|4|lightTank;2065|Pz. II|germany|1|lightTank;2097|WZ-111 1-4|china|9|heavyTank;2129|Crusader|uk|5|lightTank;2145|Chi-Ha|japan|3|mediumTank;2161|WZ Blaze|other|7|AT-SPG;2177|14TP|european|3|lightTank;2305|SU-152|ussr|7|AT-SPG;2321|VK 36.01 H|germany|6|heavyTank;2353|VAE Type B|china|1|lightTank;2369|FCM 36 Pak 40|france|3|AT-SPG;2385|Medium III|uk|3|mediumTank;2401|Ke-Ni|japan|3|lightTank;2433|10TP|european|2|lightTank;2561|T-34-85|ussr|6|mediumTank;2577|VK 30.01 H|germany|5|heavyTank;2593|T30|usa|9|AT-SPG;2609|Type 64|china|6|lightTank;2625|ARL 44|france|6|heavyTank;2657|STA-1|japan|8|mediumTank;2689|Vickers Mk. F|european|1|lightTank;2817|KV-1S|ussr|6|heavyTank;2849|T34|usa|8|heavyTank;2865|WZ-110|china|8|heavyTank;2881|AMX 40|france|4|mediumTank;2897|Churchill I|uk|5|heavyTank;2913|Ke-Ho|japan|4|lightTank;2945|Progetto 46|european|8|mediumTank;3073|T-46|ussr|3|lightTank;3089|L.Tr.|germany|1|lightTank;3105|M3 Lee|usa|4|mediumTank;3121|M5A1 Stuart|china|4|lightTank;3137|AMX 50 100|france|8|heavyTank;3153|Black Prince|uk|7|heavyTank;3201|50TP prototyp|european|9|heavyTank;3329|MS-1 mod. 1|ussr|1|lightTank;3345|Pz. 38 (t)|germany|3|lightTank;3361|T1 Heavy|usa|5|heavyTank;3377|WZ-131|china|7|lightTank;3425|Type 61|japan|9|mediumTank;3457|Emil I|european|8|heavyTank;3585|SU-100|ussr|6|AT-SPG;3601|Pz.J\u00e4g. I|germany|2|AT-SPG;3633|IS-2|china|7|heavyTank;3649|B-C 25 t|france|10|lightTank;3681|STB-1|japan|10|mediumTank;3697|Lupus|other|7|heavyTank;3713|Strv 74|european|6|mediumTank;3857|JPanther|germany|7|AT-SPG;3873|T29|usa|7|heavyTank;3889|WZ-132|china|8|lightTank;3905|AMX 50 120|france|9|heavyTank;3921|Caernarvon|uk|8|heavyTank;3937|Ho-Ri|japan|10|AT-SPG;3953|T 55A|other|9|mediumTank;3969|Leo|european|7|mediumTank;4113|VK 30.02 D|germany|7|mediumTank;4145|WZ-121|china|10|mediumTank;4193|Ho-Ri T.II|japan|9|AT-SPG;4209|WarDuck|other|1|mediumTank;4225|Emil II|european|9|heavyTank;4353|T-44|ussr|8|mediumTank;4369|Pz. III|germany|3|mediumTank;4385|T32|usa|8|heavyTank;4401|Chi-Ha|china|3|mediumTank;4417|AMX M4 mle. 54|france|10|heavyTank;4433|Conqueror|uk|9|heavyTank;4449|IS-2 Pravda SP|japan|7|heavyTank;4465|Hafen|other|7|mediumTank;4481|Kranvagn|european|10|heavyTank;4609|T-26|ussr|1|lightTank;4657|Type T-34|china|5|mediumTank;4689|Churchill VII|uk|6|heavyTank;4705|Firefly Saunders SP|japan|6|mediumTank;4721|Gravedigger|other|7|heavyTank;4737|EMIL 1951|european|8|heavyTank;4881|Pz. III A|germany|3|lightTank;4897|M2 Medium|usa|3|mediumTank;4913|59-16|china|6|lightTank;4929|AMX 13 90|france|8|lightTank;4945|Valentine Mk. IX|uk|4|lightTank;4961|Ho-Ri T.I|japan|8|AT-SPG;4977|Scavenger|other|5|mediumTank;4993|P.43/06 ann.|european|6|mediumTank;5121|AT-1|ussr|2|AT-SPG;5137|Tiger II|germany|8|heavyTank;5153|M5 Stuart|usa|3|lightTank;5169|Type 58|china|6|mediumTank;5185|AMX 13 75|france|7|lightTank;5201|Cruiser I|uk|2|lightTank;5217|Chi-To SPG|japan|7|AT-SPG;5233|Smasher|other|7|heavyTank;5249|Pudel|european|6|mediumTank;5377|IS-3|ussr|8|heavyTank;5393|Leopard|germany|5|lightTank;5409|M7|usa|4|mediumTank;5425|WZ-113|china|10|heavyTank;5441|AMX 30 1er prot.|france|9|mediumTank;5457|Comet|uk|7|mediumTank;5473|Mitsu 108|japan|5|heavyTank;5489|Y5 T-34|other|5|mediumTank;5505|TVP T 50/51|european|10|mediumTank;5665|T2 Medium|usa|2|mediumTank;5681|121B|china|10|mediumTank;5713|Centurion 7/1|uk|9|mediumTank;5729|Ju-Nu|japan|6|heavyTank;5745|Y5 Firefly|other|6|mediumTank;5761|\u0160koda T 50|european|9|mediumTank;5889|KV-3|ussr|7|heavyTank;5921|Pershing|usa|8|mediumTank;5937|59-Patton|china|9|mediumTank;5953|AMX 38|france|2|mediumTank;5969|Centurion I|uk|8|mediumTank;5985|Ju-To|japan|7|heavyTank;6001|Y5 ELC bis|other|7|mediumTank;6017|TVP VTU|european|8|mediumTank;6145|IS-4|ussr|10|heavyTank;6161|Luchs|germany|4|lightTank;6177|T18|usa|2|AT-SPG;6193|T-34-3|china|9|mediumTank;6209|AMX 50 B|france|10|heavyTank;6225|FV215b|uk|10|heavyTank;6241|Chi-Se|japan|8|heavyTank;6257|M4/FL10|other|7|mediumTank;6273|T-34/100|european|7|mediumTank;6401|SU-76|ussr|3|AT-SPG;6417|Pz. III/IV|germany|5|mediumTank;6433|T82|usa|3|AT-SPG;6449|WZ-113G FT|china|10|AT-SPG;6465|AMX 12 t|france|6|lightTank;6481|Covenanter|uk|4|lightTank;6497|Type 68|japan|9|heavyTank;6529|\u0160koda T 25|european|6|mediumTank;6657|T-43|ussr|7|mediumTank;6673|Marder II|germany|3|AT-SPG;6689|T49 A|usa|7|lightTank;6705|LT vz. 38|china|2|lightTank;6721|BDR G1 B|france|5|heavyTank;6753|Type 71|japan|10|heavyTank;6785|\u0160koda T 27|european|9|mediumTank;6913|SU-85B|ussr|4|AT-SPG;6929|Maus|germany|10|heavyTank;6945|Wolverine|usa|5|AT-SPG;6961|WZ-120-1G FT|china|8|AT-SPG;6977|AMX M4 45|france|7|heavyTank;6993|Cruiser II|uk|1|lightTank;7009|Type 57|japan|8|heavyTank;7025|Vulcan|other|7|heavyTank;7041|Turbo|european|6|mediumTank;7169|IS-7|ussr|10|heavyTank;7185|VK 30.01 P|germany|6|mediumTank;7201|Jackson|usa|6|AT-SPG;7217|WZ-112-2|china|8|heavyTank;7249|FV4202|uk|10|mediumTank;7265|Ferrum|japan|6|heavyTank;7281|Lycan|other|7|heavyTank;7297|60TP Lewandowskiego|european|10|heavyTank;7425|ISU-152|ussr|8|AT-SPG;7441|VK 45.02 B|germany|9|heavyTank;7473|T-34-2G FT|china|7|AT-SPG;7505|Cruiser IV|uk|3|mediumTank;7521|Type 5 Ka-Ri|japan|8|AT-SPG;7537|Nightmare|other|5|AT-SPG;7553|50TP Tyszkiewicza|european|9|heavyTank;7697|Ferdinand|germany|8|AT-SPG;7713|T40|usa|4|AT-SPG;7729|WZ-131G FT|china|6|AT-SPG;7745|FT AC|france|2|AT-SPG;7761|Cruiser III|uk|2|mediumTank;7777|Type 63|japan|8|heavyTank;7793|Annihilator|other|7|heavyTank;7809|53TP Markowskiego|european|8|heavyTank;7937|T-54|ussr|9|mediumTank;7953|Jagdtiger|germany|9|AT-SPG;7985|WZ-111-1G FT|china|8|AT-SPG;8001|Lorraine 40 t|france|8|mediumTank;8017|Valentine AT|uk|3|AT-SPG;8033|Type 5 Heavy|japan|10|heavyTank;8049|Spike|other|5|mediumTank;8065|40TP Habicha|european|6|heavyTank;8193|Obj. 704|ussr|9|AT-SPG;8209|Pz. 38 nA|germany|4|lightTank;8225|T28|usa|8|AT-SPG;8241|WZ-111G FT|china|9|AT-SPG;8257|UE 57|france|3|AT-SPG;8273|UC 2-pdr|uk|2|AT-SPG;8289|Type 95 Ji-Ro|japan|8|AT-SPG;8305|Titan H-Nd|other|7|heavyTank;8321|45TP Habicha|european|7|heavyTank;8465|Panther II|germany|8|mediumTank;8497|WZ-111 5A|china|10|heavyTank;8513|AMX 30 B|france|10|mediumTank;8529|AT 15|uk|8|AT-SPG;8561|Titan T24 57|other|6|lightTank;8577|Lansen C|european|8|mediumTank;8737|T95|usa|9|AT-SPG;8753|M41D|china|7|lightTank;8785|AT 2|uk|5|AT-SPG;8801|O-I Experimental|japan|5|heavyTank;8817|Titan Mk. I|other|5|lightTank;8833|Spark|european|6|mediumTank;8961|KV-13|ussr|7|mediumTank;8993|M46 Patton|usa|9|mediumTank;9009|Ox|china|6|mediumTank;9041|Alecto|uk|4|AT-SPG;9057|Type 5 H Zetsu|japan|10|heavyTank;9073|Titan-54d|other|8|mediumTank;9089|\u0160koda T 56|european|8|heavyTank;9217|IS-6|ussr|8|heavyTank;9249|T25 AT|usa|7|AT-SPG;9297|FV215b 183|uk|10|AT-SPG;9313|Type 4 Heavy|japan|9|heavyTank;9329|Titan-150|other|6|heavyTank;9345|Svear|european|7|mediumTank;9489|E 100|germany|10|heavyTank;9505|M103|usa|9|heavyTank;9521|WZ-122 TM|china|8|mediumTank;9553|AT 8|uk|6|AT-SPG;9569|O-Ni|japan|7|heavyTank;9601|CS-52 LIS|european|7|mediumTank;9745|E 75|germany|9|heavyTank;9761|Chaffee|usa|6|lightTank;9777|WZ-114|china|9|heavyTank;9793|SAu 40|france|4|AT-SPG;9809|Churchill GC|uk|6|AT-SPG;9825|O-Ho|japan|8|heavyTank;9841|Rover|other|6|lightTank;9857|\u0160koda T 45|european|7|heavyTank;9985|SU-101|ussr|8|AT-SPG;10001|VK 28.01|germany|6|lightTank;10017|M4A3E2|usa|6|mediumTank;10033|WZ-132A|china|9|lightTank;10049|S35 CA|france|5|AT-SPG;10065|AT 7|uk|7|AT-SPG;10081|O-I|japan|6|heavyTank;10097|Medjay|other|5|heavyTank;10113|Carro 45t|european|10|mediumTank;10241|SU-100M1|ussr|7|AT-SPG;10257|E 50|germany|9|mediumTank;10273|M8A1|usa|4|AT-SPG;10289|WZ-132-1|china|10|lightTank;10337|Kame|japan|9|mediumTank;10353|Pharaoh|other|7|heavyTank;10369|Minotauro|european|10|AT-SPG;10497|KV-2|ussr|6|heavyTank;10513|VK 45.02 A|germany|8|heavyTank;10529|T67|usa|5|AT-SPG;10545|Wind|china|6|lightTank;10609|Magnate|other|7|mediumTank;10625|CC 1 Mk. 2|european|9|AT-SPG;10753|ST-I|ussr|9|heavyTank;10769|Tiger (P)|germany|7|heavyTank;10785|T110E5|usa|10|heavyTank;10801|Panlong|china|6|AT-SPG;10817|AMX AC 46|france|7|AT-SPG;10865|Fixer|other|8|mediumTank;10881|SMV CC-64|european|8|AT-SPG;11009|KV-4|ussr|8|heavyTank;11025|St. Emil|germany|7|AT-SPG;11041|T25/2|usa|7|AT-SPG;11057|114 SP2|china|10|heavyTank;11073|Foch|france|9|AT-SPG;11121|Regressor|other|9|heavyTank;11137|SMV CC-56|european|7|AT-SPG;11265|T-150|ussr|6|heavyTank;11281|Kpz 70|germany|10|heavyTank;11297|T28 Prot.|usa|8|AT-SPG;11313|Type 58 50-08|china|7|mediumTank;11377|Basilisk|other|7|mediumTank;11393|Bassotto|european|6|AT-SPG;11521|IS-8|ussr|9|heavyTank;11537|JPanther II|germany|8|AT-SPG;11553|Hellcat|usa|6|AT-SPG;11569|BZ-58-2|china|9|heavyTank;11585|ARL V39|france|6|AT-SPG;11633|Forest Witch|other|7|heavyTank;11649|Semovente M41|european|5|AT-SPG;11777|KV-1|ussr|5|heavyTank;11793|Nashorn|germany|6|AT-SPG;11809|T23E3|usa|7|mediumTank;11825|BZ-75|china|10|heavyTank;11889|Nebulon|other|8|mediumTank;11905|Shadowhunter|european|6|mediumTank;12033|SU-122-54|ussr|9|AT-SPG;12049|Jg.Pz. E 100|germany|10|AT-SPG;12065|T95E2|usa|8|mediumTank;12081|BZ-68|china|9|heavyTank;12097|AMX AC 48|france|8|AT-SPG;12145|Glacier|other|9|mediumTank;12161|Strv K|european|10|heavyTank;12305|E 50 M|germany|10|mediumTank;12321|T6E1 Grizzly|usa|4|mediumTank;12337|BZ-58|china|7|heavyTank;12417|Bisonte C45|european|8|heavyTank;12545|K-91|ussr|9|heavyTank;12593|BZ-166|china|8|heavyTank;12657|Titan Charioteer|other|8|AT-SPG;12673|Tornvagn|european|9|heavyTank;12849|116-F3|china|10|heavyTank;12913|Groundtank|other|8|heavyTank;12929|TNH T Vz. 51|european|9|heavyTank;13073|Pz. II G|germany|3|lightTank;13089|T110E4|usa|10|AT-SPG;13105|BZ-176|china|9|heavyTank;13169|AC Wedge|other|4|heavyTank;13185|Vz. 55|european|10|heavyTank;13329|D.W. 2|germany|4|heavyTank;13345|T26E4|usa|8|mediumTank;13425|AC Highlander|other|5|heavyTank;13441|Aeonix|european|6|mediumTank;13569|Obj. 268|ussr|10|AT-SPG;13617|Type 59 spc|china|8|mediumTank;13681|AC Ocelote|other|6|heavyTank;13697|TNH 105/1000|european|8|heavyTank;13825|T-62A|ussr|10|mediumTank;13841|Indien-Pz.|germany|8|mediumTank;13857|T110E3|usa|10|AT-SPG;13873|BZ-74-1|china|9|heavyTank;13889|Foch 155|france|10|AT-SPG;13937|AC Rebelde|other|7|heavyTank;13953|Vz. 44-1|european|7|heavyTank;14097|VK 30.01 D|germany|6|mediumTank;14113|M48 Patton|usa|10|mediumTank;14129|BZT-70|china|10|heavyTank;14145|AMX ELC bis|france|5|lightTank;14193|Silencer|other|7|AT-SPG;14209|\u0160koda P-JS|european|6|heavyTank;14337|Obj. 263|ussr|10|AT-SPG;14385|WZ-120G FT|china|9|AT-SPG;14449|Swindler|other|8|lightTank;14465|DS PZIn\u017c|european|5|mediumTank;14609|Leopard 1|germany|10|mediumTank;14625|T69|usa|8|mediumTank;14705|F\u00e4nrik|other|9|heavyTank;14721|Strv 81|european|8|mediumTank;14865|Leopard PT A|germany|9|mediumTank;14881|T57 Heavy|usa|10|heavyTank;14961|Mutant|other|7|mediumTank;14977|CS-63|european|10|mediumTank;15137|T21|usa|6|lightTank;15217|AC Forger|other|6|heavyTank;15233|CS-59|european|9|mediumTank;15393|T54E1|usa|9|mediumTank;15409|ZQ-90|china|8|mediumTank;15441|Chieftain|uk|8|heavyTank;15473|Endurance|other|7|lightTank;15489|CS-53|european|8|mediumTank;15617|Obj. 907|ussr|10|mediumTank;15649|T71|usa|7|lightTank;15697|Chieftain Mk. 6|uk|10|heavyTank;15729|TSL-7 Defender|other|8|mediumTank;15745|CS-44|european|7|mediumTank;15889|VK 30.02 M|germany|6|mediumTank;15905|M60|usa|10|mediumTank;15937|R35|france|1|mediumTank;15953|FV201 (A45)|uk|7|heavyTank;15985|Toxique|other|8|mediumTank;16001|B.U.G.I.|european|6|mediumTank;16145|Pz.Sfl. IVc|germany|5|AT-SPG;16193|M4A1 Rev.|france|8|mediumTank;16241|Rammer|other|7|heavyTank;16257|Outcast|european|6|heavyTank;16401|WT auf Pz. IV|germany|9|AT-SPG;16449|AMX 13 57|france|7|lightTank;16497|E-10|other|7|heavyTank;16513|ShPTK-TVP 100|european|8|AT-SPG;16641|MT-25|ussr|6|lightTank;16657|Rhm.-B. WT|germany|8|AT-SPG;16673|T37|usa|6|lightTank;16705|AMX M4 49|france|8|heavyTank;16753|DTH-STR|other|8|AT-SPG;16769|SMV Vipera|european|8|AT-SPG;16897|Obj. 140|ussr|10|mediumTank;17009|KV-JR|other|9|heavyTank;17025|Progetto CC55 mod. 54|european|8|heavyTank;17169|Pz. IV A|germany|3|mediumTank;17217|Eraser BP44|france|6|heavyTank;17233|Conway|uk|9|AT-SPG;17265|Souleater|other|8|AT-SPG;17281|Progetto C50 mod. 66|european|9|heavyTank;17425|Pz. IV D|germany|4|mediumTank;17473|AMX Defender|france|8|lightTank;17489|Charioteer|uk|8|AT-SPG;17521|Lightbringer|other|7|heavyTank;17537|Carro d'assalto P.88|european|7|heavyTank;17729|Somua SM|france|9|heavyTank;17745|FV217 Badger|uk|10|AT-SPG;17777|Titan Strife|other|8|heavyTank;17793|Rinoceronte|european|10|heavyTank;17953|M41 Bulldog|usa|7|lightTank;17985|Bretagne Panther|france|6|mediumTank;18001|FV4005|uk|10|AT-SPG;18033|Hazard I|other|7|mediumTank;18049|Lion|european|10|mediumTank;18177|T-54 ltwt.|ussr|8|lightTank;18209|T49|usa|8|lightTank;18241|B-C Bourrasque|france|8|mediumTank;18257|Challenger|uk|7|AT-SPG;18289|Quetzal|other|8|heavyTank;18305|SDP 40 Zadymka|european|5|AT-SPG;18433|LTTB|ussr|7|lightTank;18449|Ru 251|germany|8|lightTank;18497|Lorraine Fearless|france|8|mediumTank;18513|Chimera|uk|8|mediumTank;18545|Argonaut|other|9|AT-SPG;18561|SDP 44 Burza|european|6|AT-SPG;18689|T-70/57|ussr|3|lightTank;18753|AMX CDA 105|france|8|AT-SPG;18769|Action X|uk|8|heavyTank;18801|mau5Tank|other|9|mediumTank;18817|SDP 57 Gowika|european|7|AT-SPG;18945|ISU-130|ussr|8|AT-SPG;18961|SP I C|germany|7|lightTank;18977|T95E6|usa|10|heavyTank;19009|AMXmas|france|6|lightTank;19025|Defender Mk. 1|uk|8|mediumTank;19057|Destiny|other|9|heavyTank;19073|SDP 58 Kilana|european|8|AT-SPG;19217|Grille 15|germany|10|AT-SPG;19233|Chrysler K|usa|8|heavyTank;19265|Charles|france|6|AT-SPG;19281|Super Conqueror|uk|10|heavyTank;19313|Prowler|other|8|heavyTank;19329|SDP 60 Gonkiewicza|european|9|AT-SPG;19473|Krupp-38(D)|germany|5|mediumTank;19489|T28 Defender|usa|8|AT-SPG;19521|B-C 25 t Avenir|france|9|lightTank;19537|Vickers Light|uk|10|lightTank;19569|AC Sterope|other|9|heavyTank;19585|NC 70 B\u0142yskawica|european|10|AT-SPG;19713|Loza's Sherman|ussr|6|mediumTank;19729|Tiger 131|germany|6|heavyTank;19745|T26E5|usa|8|heavyTank;19777|A.P. AMX 30|france|8|mediumTank;19793|Vickers CR|uk|9|lightTank;19825|AC Atlas|other|10|heavyTank;19841|SDP wz 66 Grom|european|8|AT-SPG;19969|T-22 medium|ussr|10|mediumTank;19985|Skorpion G|germany|8|AT-SPG;20001|T92E1|usa|9|lightTank;20033|Char Futur 4|france|9|mediumTank;20049|FV301|uk|8|lightTank;20081|AC Celeno|other|9|heavyTank;20097|Felice|european|10|heavyTank;20257|Sheridan|usa|10|lightTank;20289|Pirate|france|6|AT-SPG;20305|Centurion Mk. 5/1|uk|8|mediumTank;20337|AC Taygete|other|8|heavyTank;20481|Obj. 252U|ussr|8|heavyTank;20497|VK 100.01 (P)|germany|8|heavyTank;20513|T54E2|usa|8|heavyTank;20545|Renault G1|france|5|heavyTank;20561|Turtle Mk. I|uk|8|AT-SPG;20593|AC Pleione|other|8|heavyTank;20737|SU-130PM|ussr|8|AT-SPG;20753|M\u00e4uschen|germany|9|heavyTank;20769|T25 Pilot 1|usa|8|mediumTank;20801|Lorraine 50 t|france|9|heavyTank;20817|Explorer|uk|6|mediumTank;20849|FVE Defender|other|9|mediumTank;20993|T-2020|ussr|9|heavyTank;21009|Panzer 58|germany|8|mediumTank;21025|T26E3 Eagle 7|usa|7|mediumTank;21057|Projet Murat|france|10|mediumTank;21073|Dreadnought|uk|6|AT-SPG;21105|AC-07V Merope|other|7|heavyTank;21249|Thunder|ussr|6|heavyTank;21265|VK 168.01 (P)|germany|9|heavyTank;21281|Rudolph|usa|6|mediumTank;21313|AMX 13 M24|france|7|mediumTank;21329|GSOR 1008|uk|8|AT-SPG;21361|Herdbreaker|other|9|mediumTank;21505|T-44-85|ussr|7|mediumTank;21521|E 75 TS|germany|9|heavyTank;21569|ERAC 105 Proto|france|8|mediumTank;21585|Blasteroid|uk|6|heavyTank;21617|Biter|other|8|mediumTank;21761|STG|ussr|8|mediumTank;21777|VK 90.01 (P)|germany|10|heavyTank;21793|Sheridan Missile|usa|10|lightTank;21825|Projet Louis|france|9|mediumTank;21841|Caliban|uk|8|heavyTank;21889|56TP|european|8|heavyTank;22033|Agent|germany|6|lightTank;22049|Magnus|usa|6|heavyTank;22081|ELC AMX-901|france|8|lightTank;22097|Churchill VIII|uk|6|heavyTank;22129|AC Teichos|other|10|mediumTank;22145|Bofors Triton|european|8|mediumTank;22273|Obj. 260|ussr|10|heavyTank;22305|AE Phase I|usa|9|heavyTank;22337|Sentinelle|france|8|heavyTank;22353|Churchill W|uk|6|heavyTank;22385|Titan JPanther II|other|8|AT-SPG;22401|Ambassador|european|9|mediumTank;22529|LT-432|ussr|8|lightTank;22545|Kanonenjagdpanzer|germany|9|AT-SPG;22561|TS-5|usa|8|AT-SPG;22609|Caernarvon Defender|uk|8|heavyTank;22641|Convoyer|other|8|heavyTank;22657|Toro|european|9|heavyTank;22785|Triumphant|ussr|6|mediumTank;22801|Icebreaker|germany|6|heavyTank;22817|M-VI-Yoh|usa|10|heavyTank;22849|Brennos|france|8|heavyTank;22865|Charlemagne|uk|8|heavyTank;22913|Donnola|european|9|lightTank;23041|T-34 shielded|ussr|5|mediumTank;23057|Kunze Panzer|germany|7|lightTank;23073|M-V-Yoh|usa|9|heavyTank;23105|M47 Chevalier|france|10|mediumTank;23121|Cobra|uk|9|mediumTank;23169|Husarz|european|9|heavyTank;23297|Object 244|ussr|6|heavyTank;23313|Kpz 50 t|germany|10|mediumTank;23329|M-III-Yoh|usa|8|heavyTank;23377|FV1066 Senlac|uk|8|lightTank;23425|Zmije|european|10|AT-SPG;23553|MS-1|ussr|2|lightTank;23569|Pz. IV Gargoyle|germany|5|mediumTank;23585|M-VII-Yoh|usa|7|heavyTank;23617|Lorraine 120 Alby|france|9|AT-SPG;23633|A25 Harry Hopkins I|uk|5|mediumTank;23681|TBT|european|9|heavyTank;23809|Object 84|ussr|9|lightTank;23825|Steyr WT|germany|7|AT-SPG;23841|Super Hellcat|usa|7|AT-SPG;23889|FV4201 Chieftain Proto|uk|9|heavyTank;24065|LTG|ussr|7|lightTank;24081|U-Panzer|germany|6|mediumTank;24097|BLTZ9000|usa|6|mediumTank;24145|GSOR Fearless|uk|8|AT-SPG;24177|LEY-1 Defender|other|8|lightTank;24321|T-100 LT|ussr|10|lightTank;24337|M48A2 R\u00e4umpanzer|germany|8|mediumTank;24401|Vickers MBT|uk|9|mediumTank;24433|Morbid|other|7|mediumTank;24577|Object 268/4|ussr|10|AT-SPG;24593|Keiler|germany|8|heavyTank;24609|Concept 1B|usa|10|heavyTank;24657|A46 Different|uk|7|lightTank;24689|\u661f\u9645\u730e\u4eba|other|9|AT-SPG;24849|Kryos|germany|6|AT-SPG;24865|Scepter|usa|8|heavyTank;24913|Nemesis|uk|8|mediumTank;24945|Titan AMX|other|8|heavyTank;25089|Object 752|ussr|9|heavyTank;25105|Barkhan|germany|6|heavyTank;25121|M46 Jaguar|usa|9|mediumTank;25169|GSOR the TANK|uk|10|heavyTank;25201|Relic D3|other|9|AT-SPG;25345|Object 274a|ussr|8|mediumTank;25361|WT Ritter|germany|9|AT-SPG;25377|T77|usa|8|heavyTank;25601|IS-2 shielded|ussr|7|heavyTank;25617|HWK 30|germany|8|lightTank;25633|M-IV-Y|usa|8|heavyTank;25857|Obj. 777 II|ussr|10|heavyTank;25873|Elefant|germany|8|AT-SPG;25889|Ranger|usa|6|lightTank;25937|Mark I Male|uk|1|heavyTank;26113|Object 452K|ussr|9|heavyTank;26129|Epsilon|germany|6|AT-SPG;26145|High Score|usa|5|mediumTank;26193|Cutter|uk|8|lightTank;26369|ST-62 Ver. 2|ussr|8|mediumTank;26385|Tiger Frontline|germany|7|heavyTank;26401|Enforcer|usa|6|AT-SPG;26625|T-34-85 Breakthrough|ussr|7|mediumTank;26641|Kpz 07 RH|germany|8|mediumTank;26657|ASTRON Rex|usa|8|mediumTank;26881|Obj. 590|ussr|8|mediumTank;26897|Kpz. Pr.68 (P)|germany|8|mediumTank;26913|Frosty|usa|6|lightTank;27137|K-2|ussr|8|heavyTank;27153|Aufkl. Panther|germany|7|lightTank;27169|Cyborg|usa|6|heavyTank;27393|Obj. Kust|ussr|8|AT-SPG;27409|Projekt Kpz. 07P(E)|germany|9|heavyTank;27425|TL-7-120|usa|9|heavyTank;27665|Schwarzpanzer 58|germany|8|mediumTank;27681|Pawlack Tank|usa|6|heavyTank;27921|Erich Konzept I|germany|9|mediumTank;27937|T49 Fearless|usa|8|lightTank;28177|LKpz.70 K|germany|9|lightTank;28193|TS-60|usa|9|AT-SPG;28417|KV-4 KTTS|ussr|8|AT-SPG;28433|HWK 12|germany|9|lightTank;28449|T42|usa|7|mediumTank;28673|IS-8 Taurus|ussr|9|heavyTank;28689|Rhm. Pzw.|germany|10|lightTank;28705|XM66F|usa|10|AT-SPG;28945|Waffen F1.0|germany|10|AT-SPG;28961|Sherman Easy 8|usa|7|mediumTank;29201|Tiger-Maus|germany|9|heavyTank;29217|MBT-B|usa|9|heavyTank;29457|VK 19.02\u201c\u95ea\u9001\u5b9d\u201d|germany|8|lightTank;29473|ATAC|usa|9|lightTank;29713|KJPZ TIII J\u00e4ger|germany|9|AT-SPG;29985|SPHT|usa|10|heavyTank;30481|Kpz 70 Missile|germany|10|heavyTank;30753|XM57|usa|9|AT-SPG;31009|Jezevec|usa|8|mediumTank;51201|KV-220 T|ussr|5|heavyTank;51457|Matilda IV|ussr|5|mediumTank;51473|Pz. V/IV|germany|5|mediumTank;51489|T2 Light|usa|2|lightTank;51713|Churchill III|ussr|5|heavyTank;51729|Pz. II J|germany|3|lightTank;51745|Ram II|usa|5|mediumTank;51809|Ke-Ni Otsu|japan|3|lightTank;51985|Pz. S35|germany|3|mediumTank;52065|Hetzer Kamesan SP|japan|4|AT-SPG;52225|BT-SV|ussr|3|lightTank;52241|Pz. B2|germany|4|heavyTank;52257|M4A2E4|usa|5|mediumTank;52481|Valentine II|ussr|4|lightTank;52497|Pz. 38H|germany|2|lightTank;52513|M6A2E1|usa|7|heavyTank;52561|Tortoise|uk|9|AT-SPG;52737|M3 Light|ussr|3|lightTank;52769|Locust|usa|3|lightTank;52993|A-32|ussr|4|mediumTank;53025|M6A2E1 EXP|usa|8|heavyTank;53249|KV-5|ussr|8|heavyTank;53505|T-127|ussr|3|lightTank;53537|T1E6|usa|2|lightTank;53585|Matilda BP|uk|5|mediumTank;53761|SU-85I|ussr|5|AT-SPG;53841|TOG II*|uk|6|heavyTank;54097|AT 15A|uk|7|AT-SPG;54273|SU-76I|ussr|3|AT-SPG;54289|L\u00f6we|germany|8|heavyTank;54353|Excelsior|uk|5|heavyTank;54529|Tetrarch|ussr|2|lightTank;54545|T-25|germany|5|mediumTank;54785|SU-100Y|ussr|6|AT-SPG;54801|T-15|germany|3|lightTank;54865|Light VIC|uk|2|lightTank;55057|Pz. IV hydr.|germany|5|mediumTank;55073|T7 Car|usa|2|lightTank;55297|SU-122-44|ussr|7|AT-SPG;55313|JgTig.8,8 cm|germany|8|AT-SPG;55889|Cromwell B|uk|6|mediumTank;56097|Fury|usa|6|mediumTank;56577|LTP|ussr|3|lightTank;56609|T28 HTC|usa|7|AT-SPG;57105|Dicker Max|germany|6|AT-SPG;57361|Pz. IV S.|germany|6|mediumTank;57617|Panther/M10|germany|7|mediumTank;58641|VK 72.01 K|germany|10|heavyTank;58881|IS-5|ussr|8|heavyTank;59137|IS-2 (1945)|ussr|7|heavyTank;59649|ISU-122S|ussr|7|AT-SPG;59665|Gro\u00dftraktor|germany|3|heavyTank;59905|T-54 mod. 1|ussr|8|mediumTank;60161|IS-2Sh|ussr|8|heavyTank;60177|Panther 8,8|germany|8|mediumTank;60417|IS-3 Defender|ussr|8|heavyTank;60929|BT-7 art.|ussr|3|lightTank;62737|leKpz M 41 90 mm|germany|8|lightTank;62977|T-44-100|ussr|8|mediumTank;62993|VK 45.03|germany|7|heavyTank;63553|AMX CDC|france|8|mediumTank;63585|Tiger Kuromorimine SP|japan|6|heavyTank;63601|Dracula|other|7|mediumTank;63841|Pz. IV Ankou SP|japan|5|mediumTank;64001|T-34-85 Rudy|ussr|7|mediumTank;64017|Tankenstein|germany|7|heavyTank;64065|FCM 50 t|france|8|mediumTank;64081|Mk I* Heavy Tank|uk|1|heavyTank;64257|T-34-85 Victory|ussr|6|mediumTank;64273|JgTig.8,8 cm (2015)|germany|8|AT-SPG;64337|AC IV Sentinel|uk|6|mediumTank;64529|E 25|germany|7|AT-SPG;64561|112 Glacial|china|8|heavyTank;64593|Angry Connor|uk|5|AT-SPG;64769|IS-6 Fearless|ussr|8|heavyTank;64801|T34 (1776)|usa|8|heavyTank;64849|AC 1 Sentinel|uk|4|mediumTank;65329|Type 62|china|7|lightTank;65377|Chi-Nu Kai|japan|5|mediumTank";
let tankTableCache = null;
function tankTableMeta(id) {
  if (!tankTableCache) {
    tankTableCache = {};
    for (const row of TANK_META_TABLE.split(';')) {
      const p = row.split('|');
      if (p.length === 5)
        tankTableCache[p[0]] = {
          name: p[1],
          nation: p[2],
          tier: bsWN(p[3]) || '',
          type: p[4] || '',
          image: blitzkitTankIcon(p[0], 'big'),
          imageLarge: blitzkitTankIcon(p[0], 'big'),
        };
    }
  }
  return tankTableCache[bsWS(id)] || null;
}
async function selectAccount(accountId, nickname, region) {
  const acc = { account_id: bsWN(accountId), nickname: nickname || '', region: region || 'eu' };
  if (!acc.account_id) return { ok: false, reason: 'bad-id', message: 'Неверный ID аккаунта.' };
  // 2.1.11.3 RACE: два быстрых выбора аккаунта подряд — побеждает только
  // последний вызванный; медленный ответ первого не пишет карьеру/сессию
  // поверх уже выбранного второго (см. проверки gen ниже).
  const gen = ++accountGen;
  const k = requireApiKey();
  if (!k.ok) {
    // 2.1.10.18: без ключа — статистика из серверного снимка (если он
    // есть для этого аккаунта). Живой API без ключа не отвечает.
    const kl = await loadKeylessAccount(acc.account_id, acc.nickname, acc.region, gen);
    if (gen !== accountGen) return { ok: true, stale: true }; // 2.1.11.3 RACE: пока ждали снимок, выбрали другой аккаунт
    if (kl.ok)
      return Object.assign({}, kl, {
        message:
          'Показана статистика из снимка от ' +
          keylessSnapshotDateLabel(kl.snapshotDate) +
          ' — без ключа данные обновляются раз в сутки, а не живые.',
      });
    return k;
  }
  try {
    const d = await fetchAccountInfo(acc, k.key, { retry: true }); // 2.1.10.23: ретраи 1с/4с/16с при проблемах сети/сервера
    if (gen !== accountGen) return { ok: true, stale: true }; // 2.1.11.3 RACE: пока ждали account/info, выбрали другой аккаунт — этот ответ устарел
    if (d.status !== 'ok') {
      // 2.1.10.18: ключ неверный/отозван — не оставляем пользователя с
      // одной ошибкой: если есть серверный снимок, показываем его.
      if (isInvalidKeyError(d)) {
        const kl = await loadKeylessAccount(acc.account_id, acc.nickname, acc.region, gen);
        if (gen !== accountGen) return { ok: true, stale: true }; // 2.1.11.3 RACE: пока ждали снимок, выбрали другой аккаунт
        if (kl.ok)
          return Object.assign({}, kl, {
            message:
              'Ключ Wargaming API неверный или отозван — показана статистика из снимка от ' +
              keylessSnapshotDateLabel(kl.snapshotDate) +
              '. Проверьте ключ в настройках.',
          });
      }
      return {
        ok: false,
        reason: 'api-error',
        message: wgApiErrorMessage(d, 'статистика аккаунта'),
      };
    }
    if (!d.data || !d.data[acc.account_id])
      return {
        ok: false,
        reason: 'api-error',
        message: 'API не вернул статистику этого аккаунта (аккаунт не найден или данные скрыты).',
      };
    const info = d.data[acc.account_id];
    acc.nickname = info.nickname || acc.nickname;
    store.account = acc;
    store.duo = null;
    duoView = null;
    achievementsView = null;
    achievementsError = null;
    store.achievements = null; // 2.1.9.1: награды — нового игрока
    // 2.1.8.6: сброс вида при смене аккаунта (баг _ALove_, 55 789 боёв):
    // сохранённые period/mode прошлого игрока («Сессия», «Сегодня»,
    // «Рейтинг») показывали новому игроку прочерки винрейта и урона —
    // в этих видах считаются только бои сессии/дня/рейтинга, которых
    // у только что выбранного аккаунта ещё нет. Новый игрок всегда
    // открывается на «Обычные бои» и «Всё время» — карьера видна сразу.
    store.period = 'all';
    store.mode = 'regular';
    store.settings.region = acc.region;
    store.settings.nickname = acc.nickname;
    store.settings.accountId = acc.account_id;
    recordRecentNickname(acc.nickname); // 2.1.8.5: история ников
    store.career = buildCareer(acc.account_id, info, store.career);
    const infoLbt = bsWN(info.last_battle_time); // 2.1.10.23: для лёгкой проверки при следующем обновлении
    if (bsWi(infoLbt) && infoLbt > 0) store.lastBattleTime = infoLbt;
    store.dailyBase = {
      date: gameDay(),
      accountId: acc.account_id,
      battles: store.career.regularBattles || 0,
      wins: store.career.wins || 0,
      damage: store.career.damageDealt || 0,
      survived: store.career.survived || 0,
      hits: store.career.hits || 0,
      shots: store.career.shots || 0,
      xp: store.career.xp || 0,
      frags: store.career.frags || 0,
    };
    store.session = {
      startedAt: new Date().toISOString(),
      baseBattles: store.career.regularBattles,
      baseDamage:
        store.career.damageDealt != null
          ? store.career.damageDealt
          : (store.career.avgDamage || 0) * store.career.regularBattles,
      baseWins: store.career.wins,
      battles: 0,
      damage: 0,
      wins: 0,
    };
    store.sessionBattles = [];
    store.battleHistory = [];
    store.lastBattle = null;
    store.maxBattleDamage = 0;
    store.maxBattleFrags = 0;
    store.maxBattleXp = 0; // 2.1.9.2: новый аккаунт — чистая история боёв, без чужих записей прошлого аккаунта
    store.lastFetchAt = new Date().toISOString();
    lastApiFetch = bsWd();
    store.lastFetchStatus = { ok: true, at: store.lastFetchAt };
    // 2.1.11.3 RACE: топ привязан к поколению (см. fetchTopTanks) — если до
    // ответа стартовала более новая загрузка, этот результат устарел и не
    // пишется в store (иначе танки прошлого аккаунта встали бы поверх новых).
    const topGen = ++topTanksGen;
    const selTop = await fetchTopTanks(acc, k.key, store.career.regularBattles, topGen);
    if (topGen === topTanksGen) store.topTanks = selTop;
    if (gen !== accountGen) return { ok: true, stale: true }; // 2.1.11.3 RACE: пока грузили топ, выбрали другой аккаунт — не сохраняем и не транслируем чужое состояние
    recordSnapshot(store.career);
    saveStore();
    broadcast();
    // 2.1.9.1: награды — в фоне, best-effort: их загрузка не задерживает
    // открытие аккаунта, а ошибка не роняет статистику.
    loadAchievements(acc, k.key).then(() => {
      saveStore();
      broadcast();
    });
    captureSessionTanksBase(); // 2.1.8.5: база танков сессии — с выбора аккаунта
    return { ok: true, account: acc };
  } catch (e) {
    return {
      ok: false,
      reason: 'api-error',
      message: 'Не удалось загрузить статистику: ' + (e.message || 'ошибка сети'),
    };
  }
}
// 2.1.8.2: восстановление последнего игрока после ввода ключа.
// Точная причина жалобы «ввёл ключ и ничего не добавилось»: после очистки
// демо-состояния (2.1.8) сохранённого аккаунта нет, а само сохранение ключа
// аккаунт не выбирает — нужно было вручную вводить ник и нажимать «Найти»,
// а сайт об этом никак не говорил, экран входа выглядел так же, как до
// ввода ключа. Теперь: есть ключ + запомненный ник (settings.nickname,
// ставится при каждом выборе аккаунта) — ищем его и, если найден ровно
// один игрок, сразу загружаем его статистику; если несколько — возвращаем
// список на выбор; если ника нет — честно говорим, что делать дальше.
async function resumeSavedAccount() {
  if (store.account) return { ok: false, reason: 'has-account', message: 'Аккаунт уже выбран.' };
  const k = requireApiKey();
  if (!k.ok) {
    // 2.1.10.18: без ключа «Загрузить статистику» тоже работает — из
    // серверного снимка сохранённого игрока (его ID помнит settings).
    const savedId = bsWN(store.settings.accountId) || null;
    const nick = (store.settings.nickname || '').trim();
    if (savedId) return loadKeylessAccount(savedId, nick, store.settings.region || 'eu');
    if (nick && nick.toLowerCase() === KEYLESS_NICKNAME.toLowerCase())
      return loadKeylessAccount(KEYLESS_ACCOUNT_ID, nick, store.settings.region || 'eu');
    return k;
  }
  const nick = (store.settings.nickname || '').trim();
  if (!nick)
    return {
      ok: false,
      reason: 'no-nickname',
      message: 'Ключ сохранён. Теперь введите ник игрока ниже и нажмите «Найти».',
    };
  const region = store.settings.region || 'eu';
  const r = await searchPlayers(nick, region);
  if (!r.ok) return r;
  if (!r.players.length)
    return {
      ok: false,
      reason: 'not-found',
      message:
        'Ключ сохранён, но игрок «' +
        nick +
        '» не найден. Проверьте ник и регион — или введите другой ник ниже.',
    };
  if (r.players.length === 1)
    return selectAccount(r.players[0].account_id, r.players[0].nickname, region);
  return {
    ok: false,
    reason: 'multiple',
    players: r.players,
    region,
    message: 'Ключ сохранён. Найдено несколько игроков — выберите нужного ниже.',
  };
}
// 2.1.10.28 (п.282/103): проверка ключа — лёгкий запрос encyclopedia/info
// с таймаутом 8 с. Ключ не сохраняет, вид ошибки возвращает честно.
async function checkApiKey(key) {
  const k = bsWS(key || '').trim();
  if (!k)
    return {
      ok: false,
      kind: 'no-key',
      message: 'Ключ пустой — введите application_id из кабинета разработчика Wargaming.',
    };
  try {
    const body = await fetchJson(
      'https://' +
        apiHost(store.settings.region || 'eu') +
        '/wotb/encyclopedia/info/?application_id=' +
        bsWu(k) +
        '&language=' +
        wgLanguage(),
      8000,
    );
    const d = bsWp(body);
    if (d && d.status === 'ok')
      return {
        ok: true,
        kind: 'ok',
        message:
          'Ключ действителен — Wargaming принял application_id.' +
          (d.data && d.data.game_version ? ' Версия игры: ' + d.data.game_version + '.' : ''),
      };
    const emsg = d && d.error ? bsWS(d.error.message || '') : '';
    if (emsg === 'INVALID_APPLICATION_ID')
      return {
        ok: false,
        kind: 'bad-key',
        message: 'Ключ неверный или отозван — проверьте его в кабинете разработчика Wargaming.',
      };
    if (emsg === 'REQUEST_LIMIT_EXCEEDED')
      return {
        ok: false,
        kind: 'rate-limit',
        message: 'Wargaming временно ограничил запросы — подождите минуту и проверьте снова.',
      };
    return {
      ok: false,
      kind: 'api-error',
      message: 'Wargaming ответил ошибкой: ' + (emsg || 'неизвестная ошибка') + '.',
    };
  } catch (e) {
    const kind = classifyFetchError(e);
    return {
      ok: false,
      kind,
      message:
        kind === 'offline'
          ? 'Нет сети — проверьте интернет-соединение и попробуйте снова.'
          : 'Не удалось проверить ключ: ' + (e.message || 'ошибка сети'),
    };
  }
}
async function refreshStats(force) {
  const now = bsWd();
  if (!store.account)
    return {
      ok: false,
      reason: 'no-account',
      message: 'Аккаунт не выбран — найдите игрока по нику или клану.',
    };
  if (apiInFlight)
    return {
      ok: false,
      reason: 'already-fetching',
      message: 'Обновление уже идёт — подождите секунду.',
    };
  if (!force && now - lastApiFetch < (refreshIntervalMs() === 0 ? 30000 : refreshIntervalMs()))
    return {
      ok: false,
      reason: 'throttled',
      message:
        'Данные свежие — следующая проверка через ' +
        bsWx(
          1,
          Math.ceil(
            ((refreshIntervalMs() === 0 ? 30000 : refreshIntervalMs()) - (now - lastApiFetch)) /
              1000,
          ),
        ) +
        ' с.',
    };
  if (!force && bsWd() < wgRateLimitedUntil) {
    store.lastFetchStatus = {
      ok: false,
      kind: 'rate-limit',
      at: new Date().toISOString(),
      message:
        'Пауза автообновления до ' +
        new Date(wgRateLimitedUntil).toLocaleTimeString('ru-RU') +
        ' — Wargaming ограничил запросы.',
    };
    return { ok: false, reason: 'rate-limited', message: store.lastFetchStatus.message };
  }
  // 2.1.10.23: смена игрового дня — сессия с нуля до пересчёта.
  maybeResetSessionOnGameDayChange();
  const k = requireApiKey();
  if (!k.ok) {
    // 2.1.10.18: без ключа — обновление из серверного снимка (только
    // если карьера уже из снимка; снимок обновляется раз в сутки).
    if (store.career && store.career.keyless) return refreshKeyless(force);
    return k;
  }
  if (!force && !isRefreshLeader())
    return { ok: false, reason: 'not-leader', message: 'Автообновление ведёт другая вкладка.' }; // ПО-230
  apiInFlight = true;
  const acc = store.account;
  const accGen = accountGen; // ПО-230: до try — catch видит поколение
  try {
    // 2.1.10.23: ЛЁГКАЯ проверка перед тяжёлым запросом: если
    // last_battle_time не изменился, новых боёв не было — полный
    // account/info + tanks/stats не тянем, показываем сохранённые
    // данные. Полный запрос — только при новом бое или первом заходе.
    if (store.career && store.lastBattleTime != null) {
      const lbt = await fetchLastBattleTime(acc, k.key);
      if (accGen !== accountGen || !store.account || store.account.account_id !== acc.account_id)
        return { ok: true, stale: true }; // 2.1.11.3 RACE: аккаунт сменился, пока ждали лёгкий ответ
      if (lbt != null && lbt === store.lastBattleTime) {
        store.lastFetchAt = new Date().toISOString();
        lastApiFetch = bsWd(); // ПО-230: троттл от завершения
        store.lastFetchStatus = { ok: true, cached: true, at: store.lastFetchAt };
        saveStore();
        broadcast();
        return { ok: true, cached: true, message: 'Новых боёв нет — показаны сохранённые данные.' };
      }
    }
    // 2.1.10.23: ручное обновление — с ретраями 1с/4с/16с при проблемах
    // сети/сервера; автообновление — одна попытка (см. fetchAccountInfo).
    const data = await fetchAccountInfo(acc, k.key, { retry: !!force });
    if (data.status !== 'ok') throw new Error(wgApiErrorMessage(data, 'обновление статистики'));
    if (!data.data || !data.data[acc.account_id])
      throw new Error(
        'API не вернул статистику этого аккаунта (аккаунт не найден или данные скрыты).',
      );
    // 2.1.11.3 RACE: пока ждали account/info, пользователь выбрал другой
    // аккаунт — карьера старого не должна затирать новый и плодить
    // ложные «бои после боя» в журнале.
    if (accGen !== accountGen || !store.account || store.account.account_id !== acc.account_id)
      return { ok: true, stale: true };
    const prev = store.career;
    store.career = buildCareer(acc.account_id, data.data[acc.account_id], prev);
    // 2.1.10.23: запоминаем время последнего боя для лёгкой проверки
    // при следующем обновлении.
    const infoLbt = bsWN(data.data[acc.account_id].last_battle_time);
    if (bsWi(infoLbt) && infoLbt > 0) store.lastBattleTime = infoLbt;
    // 2.1.10.23: история боёв БЕЗ ДЫР. Прирост боёв против сохранённой
    // карьеры пишется в журнал ВСЕГДА — и когда сайт следил вживую
    // (<=15 минут между обновлениями), и когда был закрыт часы/дни.
    // Раньше второй случай молча терялся: прирост просто растворялся в
    // карьере без записи «После боя». Бои, замеченные после перерыва,
    // помечаются late («замечено позже») — их точное время неизвестно.
    const prevFetchAt = store.lastFetchAt ? Date.parse(store.lastFetchAt) : 0;
    const liveTracking =
      prevFetchAt && bsWd() - prevFetchAt > 0 && bsWd() - prevFetchAt <= 15 * 60 * 1000;
    let battlesIncreased = false; // 2.1.10.10: прирост боёв — повод обновить награды (могла появиться медаль)
    if (prev && prev.regularBattles != null) {
      const bk = (store.career.regularBattles || 0) - (prev.regularBattles || 0);
      if (bk > 0) {
        battlesIncreased = true;
        diagNoteBattles(bk); // 2.1.11.3: счётчик замеченных боёв для отчётов о работе
        // 2.2.6: побед не может быть больше боёв прироста (устаревший
        // prev-снимок / правка данных WG даёт w > bk и ложную победу).
        const w = bsWn(bsWx(0, (store.career.wins || 0) - (prev.wins || 0)), bk);
        const d = bsWx(0, (store.career.damageDealt || 0) - (prev.damageDealt || 0));
        const late = !liveTracking;
        const entry = {
          at: new Date().toISOString(),
          battles: bk,
          damage: d,
          wins: w,
          source: late ? 'late' : 'api',
          late,
          tank: '',
        };
        store.battleHistory = pruneBattleHistory((store.battleHistory || []).concat([entry]));
        if (bk === 1) {
          // 2.1.10.23: одиночный бой — его урон, фраги и опыт известны
          // ТОЧНО из дельт карьеры: обновляем рекорды за бой (раньше
          // считался только урон, а фраги/опыт всегда были null).
          // При bk > 1 дельты — сумма за несколько боёв, рекорды по ним
          // ставить нельзя: честно не трогаем.
          const f = bsWx(0, (store.career.frags || 0) - (prev.frags || 0));
          const x = bsWx(0, (store.career.xp || 0) - (prev.xp || 0));
          let record = false;
          if (d > (store.maxBattleDamage || 0)) {
            store.maxBattleDamage = d;
            record = true;
            fireCelebration(
              'record',
              'dmg:' + d + ':' + entry.at,
              d.toLocaleString('ru-RU') + ' урона за бой',
            );
          }
          if (f > (store.maxBattleFrags || 0)) {
            store.maxBattleFrags = f;
            record = true;
          }
          if (x > (store.maxBattleXp || 0)) {
            store.maxBattleXp = x;
            record = true;
          }
          // 2.2.5: конфетти при победе и сериях побед (вехи 3/5/10). Только
          // одиночный бой (bk===1): у агрегата неизвестно, когда именно
          // были победы, — залп «задним числом» не стреляем.
          if (w === 1) fireCelebration('win', 'win:' + entry.at, 'Победа!');
          {
            const st = currentWinStreak(store.battleHistory);
            if (st === 3 || st === 5 || st === 10)
              fireCelebration('streak', 'streak:' + st + ':' + entry.at, st + ' побед подряд!');
          }
          store.lastBattle = {
            id: bsWd(),
            at: entry.at,
            battles: 1,
            damage: d,
            totalDamage: d,
            win: w === 1,
            wins: w,
            frags: f,
            xp: x,
            record,
            late,
          };
        } else {
          store.lastBattle = {
            id: bsWd(),
            at: entry.at,
            battles: bk,
            damage: null,
            totalDamage: d,
            win: null,
            wins: w,
            record: false,
            late,
          };
        }
      }
    }
    // 2.1.9.3: база дня — через ensureDailyBase (чинит нулевую/чужую/
    // вчерашнюю базу, ставит равную текущей карьере при первом
    // обновлении в этот день).
    ensureDailyBase();
    store.lastFetchAt = new Date().toISOString();
    lastApiFetch = bsWd(); // ПО-230: троттл от завершения
    store.lastFetchStatus = { ok: true, at: store.lastFetchAt }; // 2.1.10.23: баннер «показаны данные от» гаснет
    diagNoteRefresh(force); // 2.1.11.3: счётчик обновлений + при ручном — повтор самодиагностики
    recordSnapshot(store.career);
    saveStore();
    broadcast();
    checkGoalCelebrations(); // конфетти при закрытии цели — один раз, по ключу
    // 2.1.8.5: «Обновить» обновляет и топ танков тоже — раньше подсказка
    // «Нажмите Обновить» вела в никуда: refreshStats топ танков не трогал.
    // Best-effort: ошибка топа не роняет обновление карьеры.
    // 2.1.10.18 (производительность): топ танков НЕ грузится при каждом
    // автообновлении — раньше каждый цикл (раз в 5 секунд!) делал ещё
    // tanks/stats + encyclopedia/vehicles, хотя топ меняется только после
    // боёв. Теперь: при ручном обновлении, при приросте боёв или раз в
    // 5 минут — иначе берётся сохранённый топ. Это ~2 лишних запроса
    // каждые 5 секунд, т.е. ~24 запроса в минуту, убраны полностью.
    // Кнопка «Загрузить топ танков» (reloadTopTanks) грузит всегда.
    try {
      const k2 = requireApiKey();
      const topDue =
        force ||
        battlesIncreased ||
        !lastTopTanksFetchAt ||
        now - lastTopTanksFetchAt > 5 * 60 * 1000;
      if (k2.ok && topDue) {
        lastTopTanksFetchAt = bsWd();
        const topGen = ++topTanksGen;
        const tt = await fetchTopTanks(acc, k2.key, store.career.regularBattles, topGen);
        if (topGen === topTanksGen && (tt.length || !topTanksError)) {
          store.topTanks = tt;
          saveStore();
          broadcast();
        }
      }
    } catch (e) {}
    // 2.1.9.1: «Обновить» обновляет и награды тоже (в фоне, best-effort).
    // 2.1.10.10: НО не при каждом автообновлении — медали меняются редко,
    // а каждая перезагрузка наград давала новый updatedAt и перерисовку
    // всего раздела (одна из причин мерцания). Грузим награды заново
    // только если их ещё не было, прошло 30+ минут или сыгран новый бой
    // (тогда могла появиться медаль). Кнопка «Попробовать снова» и выбор
    // аккаунта грузят награды всегда (reloadAchievements / selectAccount).
    try {
      const k3 = requireApiKey();
      const achDue =
        !lastAchievementsLoadAt ||
        bsWd() - lastAchievementsLoadAt > 30 * 60 * 1000 ||
        battlesIncreased;
      if (k3.ok && achDue)
        loadAchievements(acc, k3.key).then(() => {
          saveStore();
          broadcast();
        });
    } catch (e) {}
    // 2.1.8.5: если «Сессия по танкам» уже открыта — обновляем и её вместе
    // с карьерой, чтобы таблица жила при автообновлении раз в минуту.
    if (sessionTanksView) {
      try {
        await getSessionTanks(false);
      } catch (e) {}
    }
    return { ok: true };
  } catch (e) {
    if (accGen !== accountGen || !store.account || store.account.account_id !== acc.account_id)
      return { ok: true, stale: true }; // ПО-230
    // 2.1.10.18: ключ неверный/отозван — не оставляем пользователя с
    // одной ошибкой: если есть серверный снимок, переходим на него.
    if (e && /неверный или отозван/.test(e.message || '')) {
      try {
        const kl = await loadKeylessAccount(
          store.account.account_id,
          store.account.nickname,
          store.account.region,
        );
        if (kl.ok) {
          store.lastFetchStatus = { ok: true, keyless: true, at: new Date().toISOString() };
          saveStore();
          return {
            ok: true,
            keyless: true,
            snapshotDate: kl.snapshotDate,
            message:
              'Ключ Wargaming API неверный или отозван — показана статистика из снимка от ' +
              keylessSnapshotDateLabel(kl.snapshotDate) +
              '. Проверьте ключ в настройках.',
          };
        }
      } catch (e2) {}
    }
    // 2.1.10.23: причина различается («нет сети» / «API лежит» /
    // «ключ неверный») и запоминается — интерфейс показывает баннер
    // «Показаны данные от HH:MM» вместо одной общей ошибки.
    const kind = classifyFetchError(e);
    if (kind === 'rate-limit') noteRateLimit(30000);
    store.lastFetchStatus = {
      ok: false,
      kind,
      at: new Date().toISOString(),
      message: fetchErrorMessage(kind),
    };
    saveStore();
    broadcast();
    // 2.1.11.2 (п.163b): reason обязан совпадать с kind — раньше catch
    // возвращал 'api-error' для ЛЮБОГО kind кроме bad-key, хотя пауза
    // (noteRateLimit) уже ставилась: повторный refresh(false), который
    // сам упирался в REQUEST_LIMIT_EXCEEDED, отчитывался как api-error,
    // и пауза автообновления выглядела несработавшей (поймано тестом
    // stream4 163b: refresh(false) -> api-error вместо rate-limited).
    // Гард выше возвращает 'rate-limited' — catch делает то же самое.
    return {
      ok: false,
      reason: kind === 'bad-key' ? 'bad-key' : kind === 'rate-limit' ? 'rate-limited' : 'api-error',
      kind,
      message: 'Не удалось обновить: ' + fetchErrorMessage(kind) + ' Показаны сохранённые данные.',
    };
  } finally {
    apiInFlight = false;
  }
}
async function fetchPlayerCareer(accountId, nickname, region, key) {
  const acc = { account_id: bsWN(accountId), nickname: nickname || '', region: region || 'eu' };
  if (!acc.account_id) return { ok: false, reason: 'bad-id', message: 'Неверный ID аккаунта.' };
  try {
    const d = await fetchAccountInfo(acc, key);
    if (d.status !== 'ok')
      return {
        ok: false,
        reason: 'api-error',
        message:
          'Ошибка Wargaming API: ' +
          (d.error
            ? d.error.message + (d.error.code ? ' (код ' + d.error.code + ')' : '')
            : 'неизвестная ошибка'),
      };
    if (!d.data || !d.data[acc.account_id])
      return { ok: false, reason: 'api-error', message: 'API не вернул статистику этого игрока.' };
    const info = d.data[acc.account_id];
    return {
      ok: true,
      player: {
        account_id: acc.account_id,
        nickname: info.nickname || acc.nickname,
        region: acc.region,
        career: buildCareer(acc.account_id, info, store.career),
      },
    };
  } catch (e) {
    return {
      ok: false,
      reason: 'api-error',
      message: 'Не удалось загрузить статистику игрока: ' + (e.message || 'ошибка сети'),
    };
  }
}
async function comparePlayer(accountId, nickname, region) {
  if (!store.account)
    return {
      ok: false,
      reason: 'no-account',
      message: 'Сначала выберите свой аккаунт — найдите себя по нику или клану.',
    };
  const k = requireApiKey();
  if (!k.ok) {
    // 2.1.10.18: без ключа соперника из снимка сравнить можно.
    if (bsWN(accountId) === KEYLESS_ACCOUNT_ID) {
      const raw = await fetchServerFile(KEYLESS_ACCOUNT_ID);
      const career = raw ? buildCareerFromServerFile(raw, KEYLESS_ACCOUNT_ID) : null;
      if (career)
        return {
          ok: true,
          player: {
            account_id: KEYLESS_ACCOUNT_ID,
            nickname: career.nickname || KEYLESS_NICKNAME,
            region: region || store.settings.region || 'eu',
            career,
          },
        };
    }
    return k;
  }
  return fetchPlayerCareer(accountId, nickname, region || store.settings.region || 'eu', k.key);
}
// 2.1.8.9: «Просмотр» игрока из клана — статистика без смены основного
// аккаунта. В отличие от comparePlayer, свой аккаунт не нужен: работает
// и на экране входа, где аккаунта ещё нет.
async function previewPlayer(accountId, nickname, region) {
  const k = requireApiKey();
  if (!k.ok) {
    // 2.1.10.18: без ключа — просмотр игрока из снимка.
    if (bsWN(accountId) === KEYLESS_ACCOUNT_ID) {
      const raw = await fetchServerFile(KEYLESS_ACCOUNT_ID);
      const career = raw ? buildCareerFromServerFile(raw, KEYLESS_ACCOUNT_ID) : null;
      if (career)
        return {
          ok: true,
          player: {
            account_id: KEYLESS_ACCOUNT_ID,
            nickname: career.nickname || KEYLESS_NICKNAME,
            region: region || store.settings.region || 'eu',
            career,
          },
        };
    }
    return k;
  }
  return fetchPlayerCareer(accountId, nickname, region || store.settings.region || 'eu', k.key);
}

// ---------- Отслеживание ----------
// 2.1.8.2: поля tanks/stats — all.*, НЕ statistics.* (см. fetchTopTanks:
// statistics.* API отклоняет с INVALID_FIELDS 407).
const TANK_STATS_FIELDS_FULL =
  'tank_id,battle_life_time,mark_of_mastery,all.battles,all.wins,all.losses,all.damage_dealt,all.damage_received,all.frags,all.survived_battles,all.win_and_survived,all.shots,all.hits,all.xp,all.capture_points,all.dropped_capture_points,all.spotted';
const TANK_STATS_FIELDS_NO_TIME =
  'tank_id,mark_of_mastery,all.battles,all.wins,all.losses,all.damage_dealt,all.damage_received,all.frags,all.survived_battles,all.win_and_survived,all.shots,all.hits,all.xp,all.capture_points,all.dropped_capture_points,all.spotted';
const TANK_STATS_FIELDS_MIN = 'tank_id,mark_of_mastery,all.battles,all.wins,all.damage_dealt';
function tankStatsEntry(t) {
  const st = (t && (t.all || t.statistics)) || {};
  const num = (v) => (v == null ? undefined : v);
  return {
    battles: st.battles || 0,
    wins: st.wins || 0,
    damage: st.damage_dealt || 0,
    losses: num(st.losses),
    damageReceived: num(st.damage_received),
    frags: num(st.frags),
    survived: num(st.survived_battles),
    winSurvived: num(st.win_and_survived),
    shots: num(st.shots),
    hits: num(st.hits),
    xp: num(st.xp),
    capture: num(st.capture_points),
    droppedCapture: num(st.dropped_capture_points),
    spotted: num(st.spotted),
    battleTime: num(t.battle_life_time != null ? t.battle_life_time : st.battle_time),
    mastery: t && t.mark_of_mastery != null ? bsWN(t.mark_of_mastery) : 0,
  };
}
async function fetchTankStats(account, key) {
  let fields = TANK_STATS_FIELDS_FULL;
  for (let attempt = 0; attempt < 4; attempt++) {
    const body = await fetchJson(
      'https://' +
        apiHost(account.region) +
        '/wotb/tanks/stats/?application_id=' +
        bsWu(key) +
        '&account_id=' +
        account.account_id +
        '&fields=' +
        fields,
      15000,
    );
    let d;
    try {
      d = bsWp(body);
    } catch (e) {
      throw new Error('API вернуло непонятный ответ (не JSON) — попробуйте ещё раз.');
    }
    if (!d || d.status !== 'ok') {
      const emsg = d && d.error ? bsWS(d.error.message || '') : '';
      const ecode = d && d.error && d.error.code != null ? bsWS(d.error.code) : '';
      if (
        (emsg === 'INVALID_FIELDS' || emsg === 'INVALID_FIELD' || ecode === '422') &&
        fields !== TANK_STATS_FIELDS_MIN
      ) {
        fields =
          fields === TANK_STATS_FIELDS_FULL ? TANK_STATS_FIELDS_NO_TIME : TANK_STATS_FIELDS_MIN;
        continue;
      }
      if (emsg === 'REQUEST_LIMIT_EXCEEDED' && attempt < 3) {
        await new Promise((r) => setTimeout(r, WG_RATE_LIMIT_DELAYS_MS[attempt] || 30000));
        continue;
      }
      throw new Error(wgApiErrorMessage(d, 'статистика танков'));
    }
    // 2.1.8.5: та же нормализация, что в fetchTopTanks: entry может быть
    // массивом, одним объектом или объектом по tank_id, а не только массивом.
    const entry = d.data ? d.data[account.account_id] : undefined;
    if (entry == null) return {};
    const list = normalizeTankStatsList(entry);
    const out = {};
    // (2.1.8.3) null-записи в tanks/stats (см. fetchTopTanks) — пропускаем,
    // иначе out[t.tank_id] роняет загрузку «Техники» и отслеживания.
    for (const t of list) {
      if (!t || t.tank_id == null) continue;
      out[t.tank_id] = tankStatsEntry(t);
    }
    // 2.1.10.20/2.1.10.24: знаки из второго источника (tanks/achievements)
    // — максимум с mark_of_mastery: tanks/stats иногда даёт 0 при живом
    // знаке в игре (E 75 — Мастер в игре, а mark_of_mastery=0).
    // 2.1.10.24: пакетами ровно по танкам аккаунта + последний известный
    // знак (resolveMastery), если живые источники молчат.
    const masteryMap = await fetchTankMasteryMap(account, key, bsWk(out));
    // 2.1.10.25: сырое mark_of_mastery E 75 — в диагностику, чтобы было
    // видно ОБА источника (tanks/stats и achievements) по отдельности.
    if (lastMasteryDiag) {
      lastMasteryDiag.e75stats = out[9745] ? out[9745].mastery || 0 : null;
      store.lastMasteryDiag = lastMasteryDiag;
    }
    for (const id of bsWk(out)) {
      const live = bsWx(out[id].mastery || 0, masteryMap[id] || 0);
      const res = resolveMastery(id, live);
      out[id].mastery = res.m;
      out[id].masteryStale = !!res.stale;
      out[id].masteryAt = res.at || null;
    }
    return out;
  }
  throw new Error(
    'Wargaming API временно ограничило запросы — подождите минуту и попробуйте снова.',
  );
}
// 2.1.10.20: ВТОРОЙ источник знаков классности — /wotb/tanks/achievements/.
// tanks/stats иногда отдаёт mark_of_mastery=0, хотя в игре у танка есть знак
// (проверено по скриншоту: E 75 — в игре «Мастер», а tanks/stats даёт 0).
// 2.1.10.22: ИСПРАВЛЕНО ЧТЕНИЕ ЗНАЧЕНИЙ — глубокий анализ по трём
// независимым источникам (WG API Reference, официальные типы wotblitz.d.ts,
// энциклопедия достижений с полем options):
//   • документация WG: «1-4 for Mastery Badges and Stage Achievements
//     (type: "class")» — значение class-достижения markOfMastery это
//     СТЕПЕНЬ 1–4 (1=3-я, 2=2-я, 3=1-я, 4=Мастер), а НЕ счётчик получений;
//   • в энциклопедии значок классности — ОДНО достижение с 4 вариантами
//     (options: markOfMastery1/2/3/4.png), а не четыре отдельных счётчика.
// Старый код читал «любое значение > 0» как Мастер (4) — поэтому ВСЕ
// танки с любым знаком показывали «M» (скриншот 10.12.2026: Obj. 268,
// E 100, WT auf Pz. IV, T30, Cromwell B — Мастер, хотя в игре у них
// 1-я/2-я/3-я степень; верно только у ИС-7 — Мастер). Теперь значение
// 1–4 берётся как степень напрямую. Отдельные ключи markOfMasteryI/II/III
// (если API отдаёт их как счётчики) по-прежнему читаются как 3/2/1;
// значение markOfMastery > 4 — это счётчик получений Мастера, тоже 4.
// Берём максимум из двух источников; ошибка второго источника не роняет
// загрузку танков. Кэш — час на аккаунт, чтобы не дёргать API при каждом
// автообновлении.
// 2.1.10.21: два пропуска, из-за которых знаки терялись даже при живом
// втором источнике: (1) ответ-объект по tank_id выбрасывался целиком —
// теперь разбираются массив, объект по tank_id и одиночный объект;
// (2) неудачный запрос кэшировал ПУСТУЮ карту на час — теперь кэшируется
// только успешный ответ, при ошибке следующая загрузка пробует снова.
function masteryFromAchievements(ach) {
  // 2.1.10.25: значения achievements у WG — строки (go-wargaming:
  // Achievements map[string]string), а сама карта иногда приходит
  // JSON-строкой. Number() переваривает и то и другое.
  if (typeof ach === 'string') {
    try {
      ach = JSON.parse(ach);
    } catch (e) {
      return 0;
    }
  }
  if (!ach || typeof ach !== 'object') return 0;
  const n = (k) => {
    const v = Number(ach[k]);
    return Number.isFinite(v) ? v : 0;
  };
  // 2.1.10.22: значение markOfMastery 1–4 — это СТЕПЕНЬ (документация WG),
  // а не «есть знак = Мастер». Старое «> 0 → 4» раздувало любой знак
  // до Мастера (баг 2.1.10.21: все танки в «Топ танков» — «M»).
  const m = n('markOfMastery');
  if (m >= 1 && m <= 4) return m;
  if (m > 4) return 4; // счётчик получений Мастера (если API отдаёт счёт)
  // Отдельные ключи по степеням — как счётчики получений (запасной путь).
  if (n('markOfMasteryI') > 0) return 3;
  if (n('markOfMasteryII') > 0) return 2;
  if (n('markOfMasteryIII') > 0) return 1;
  return 0;
}
// 2.1.10.25: знак из ЗАПИСИ танка, а не только из её поля achievements.
// WG может отдать запись в трёх видах: {achievements:{...}} (обычный),
// {series|max_series:{...}} (степень лежит в сериях) и напрямую карту
// достижений под tank_id ({tank_id, markOfMastery:4, ...} без обёртки
// achievements — такую запись старый парсер молча давал 0). Порядок:
// achievements, series, max_series, сама запись.
function masteryFromTankRecord(t) {
  if (!t || typeof t !== 'object') return 0;
  return (
    masteryFromAchievements(t.achievements) ||
    masteryFromAchievements(t.series) ||
    masteryFromAchievements(t.max_series) ||
    masteryFromAchievements(t)
  );
}

// ---------- Конфетти (canvas-confetti 1.9.3, ISC, вендорный confetti.min.js) ----------
// 2.3.0 паритет с exe: вся логика — celebrate-core.js + celebrate.js
// (BlitzCelebrate, грузятся перед web-blitz.js), здесь только шим на
// глобалы сайта (store, saveStore, window.confetti). Залп ТОЛЬКО при
// новом событии, один раз (ключ в store.celebrated); reduced-motion —
// тишина fail-closed (событие помечается молча); виджет — тишина;
// дубли/алиасы id и ключей схлопывает модуль (1 == '01' == '1.0').
window.__blitzConfetti = window.__blitzConfetti || { calls: [] }; // диагностика для тестов
function isWidgetPage() {
  try {
    return new URLSearchParams(location.search).get('mode') === 'widget';
  } catch {
    return false;
  }
}
function ensureCelebratedStore() {
  if (!store.celebrated || typeof store.celebrated !== 'object') store.celebrated = {};
  return store.celebrated;
}
function tankNameById(id) {
  try {
    const t = (store.topTanks || []).find(
      (r) => bsWN(r.tankId != null ? r.tankId : r.tank_id) === bsWN(id),
    );
    if (t?.name) return t.name;
    const m = store.tankMeta?.[id];
    if (m?.name) return m.name;
  } catch {}
  return 'Танк ' + id;
}
function currentWinStreak(history) {
  if (typeof BlitzCelebrate === 'undefined') return 0;
  return BlitzCelebrate.currentWinStreak(history);
}
function markCelebratedSilent(kind, key) {
  if (typeof BlitzCelebrate === 'undefined') return;
  BlitzCelebrate.markCelebratedSilent(ensureCelebratedStore(), kind, key);
}
function fireCelebration(kind, key, label) {
  if (typeof BlitzCelebrate === 'undefined') return { ok: false, reason: 'no-lib' };
  if (!window.__blitzConfetti || !bsWa(window.__blitzConfetti.calls))
    window.__blitzConfetti = { calls: [] };
  return BlitzCelebrate.fireCelebration(
    {
      celebrated: ensureCelebratedStore(),
      // 2.2.5: настройка «Конфетти» (по умолчанию вкл); битое значение
      // в store модуль трактует fail-closed, как exe.
      enabled: store.settings?.confetti,
      confettiFn: typeof window.confetti === 'function' ? window.confetti : undefined,
      matchMediaFn:
        typeof window.matchMedia === 'function' ? (q) => window.matchMedia(q) : undefined,
      isWidget: isWidgetPage(),
      save: () => saveStore(),
      calls: window.__blitzConfetti.calls,
    },
    kind,
    key,
    label,
  );
}
// Цели: какие закрыты прямо сейчас — по метрике каждой цели
// (goalCompletionEvents модуля, как exe; раньше упрощённая копия
// сравнивала неизвестную метрику со средним уроном и стреляла).
function checkGoalCelebrations() {
  if (!store.career || typeof BlitzCelebrate === 'undefined') return;
  BlitzCelebrate.goalCompletionEvents(store.goals || [], store.career).forEach((ev) => {
    const key = BlitzCelebrate.goalCelebrationKey(ev.id);
    // Legacy-ключ алиаса id ('goal:01') уже отпразднован — канонический
    // помечаем молча, повторного залпа после апгрейда нет.
    const legacyKey = 'goal:' + bsWS(ev.id);
    if (
      key !== legacyKey &&
      BlitzCelebrate.isCelebrated(ensureCelebratedStore(), 'goal', legacyKey)
    ) {
      markCelebratedSilent('goal', key);
      return;
    }
    fireCelebration('goal', key, ev.title);
  });
}
// 2.1.10.24: ПОСЛЕДНИЕ ИЗВЕСТНЫЕ ЗНАКИ. Каждый живой знак (m>0) из
// любого источника записывается в store.masteryByTank с датой. Если
// живые источники молчат (ключ отозван, API недоступен, второй источник
// вернул пусто) — берётся последний известный знак с пометкой stale,
// а не «—». Сброс кэша в 2.1.10.23 стирал единственные данные — теперь
// знак стирается только если его нет нигде. В masteryByTank попадают
// ТОЛЬКО живые значения версий ≥2.1.10.24 (мусор ≤2.1.10.21 сюда не
// пишется — см. getState: строки топа без метки не мигрируют).
function recordMastery(tankId, m) {
  const id = Number(tankId);
  const v = Number(m);
  if (!Number.isFinite(id) || !(v > 0) || v > 4) return;
  if (!store.masteryByTank || typeof store.masteryByTank !== 'object') store.masteryByTank = {};
  const prev = store.masteryByTank[id];
  if (!prev || prev.m !== v) store.masteryByTank[id] = { m: v, at: new Date().toISOString() };
  // Конфетти: Мастер — апгрейд известного знака 0–3 -> 4 (exe
  // newMasterEvents). Впервые увиденный Мастер — не событие:
  // неизвестно, когда знак получен, — честно молчим.
  if (v === 4 && prev && typeof BlitzCelebrate !== 'undefined') {
    const masterEvents = BlitzCelebrate.newMasterEvents({ [id]: prev }, [
      { tankId: id, mastery: v, name: tankNameById(id) },
    ]);
    if (masterEvents.length)
      fireCelebration('master', BlitzCelebrate.masterCelebrationKey(id), masterEvents[0].name);
  }
  // Обрезка: не больше 1500 танков (у аккаунта ~700) — старые записи не копятся.
  const keys = Object.keys(store.masteryByTank);
  if (keys.length > 1500) {
    // GE11-230: режем самые старые по at, а не наименьшие id
    // (числовые ключи Object.keys сортирует по возрастанию).
    const atMs = (k) => {
      const t = Date.parse(store.masteryByTank[k] && store.masteryByTank[k].at);
      return Number.isFinite(t) ? t : 0;
    };
    keys
      .sort((a, b) => atMs(a) - atMs(b))
      .slice(0, keys.length - 1500)
      .forEach((k) => {
        delete store.masteryByTank[k];
      });
  }
}
// liveM — знак из живых источников (0 = молчат). Возвращает {m, stale}:
// живой знак — всегда свежий; иначе последний известный (stale=true).
function resolveMastery(tankId, liveM) {
  // 2.1.10.28 (п.187): знак — ТОЛЬКО из mark_of_mastery, значение
  // 0–4 (0 — нет знака, 1 — 3-я степень, 2 — 2-я, 3 — 1-я, 4 — Мастер).
  // Любое значение вне 0–4 жёстко ограничивается — мусор из API не
  // превращается в несуществующую степень.
  const v = bsWn(4, bsWx(0, bsWN(liveM) || 0));
  if (v > 0) {
    recordMastery(tankId, v);
    return { m: v, stale: false };
  }
  const known = store.masteryByTank && store.masteryByTank[bsWN(tankId)];
  if (known && bsWN(known.m) > 0) return { m: bsWN(known.m), stale: true, at: known.at || null };
  return { m: 0, stale: false };
}
// 2.1.10.24: разбор одной порции ответа tanks/achievements в карту
// tank_id → степень. Формы ответа (проверено по типам go-wargaming
// wotb.TanksAchievements и WG API Reference): массив записей
// [{account_id, tank_id, achievements, max_series}], объект по tank_id
// и одиночный объект. Плюс четвёртая форма: сам d.data — карта по
// tank_id (без ключа аккаунта). Возвращает {map, entries} — entries
// нужно для диагностики (сколько записей API вообще отдал).
function parseTankAchievementsData(d, accountId) {
  const map = {};
  let entries = 0;
  let shape = null;
  const returned = {}; // 2.1.10.27 (A): id, по которым реально пришла запись (со знаком или с пустым achievements) — только они считаются проверенными
  // 2.1.10.26: образец сырого ответа — в диагностику. Если API вдруг
  // отдаёт записи без поля achievements или в новой форме, по скриншоту
  // строки «Диагностика знаков» это видно сразу (ключи первой записи),
  // а не гадается по пустой карте.
  const noteShape = (t) => {
    if (shape || !t || typeof t !== 'object') return;
    const keys = bsWk(t).slice(0, 8);
    shape =
      (bsWa(d.data) ? 'массив' : 'объект') +
      ': ' +
      keys.join(',') +
      (t.achievements ? ' [+achievements]' : ' [НЕТ achievements]');
  };
  if (!d || d.status !== 'ok' || !d.data) return { map, entries, shape, returned };
  // 2.1.10.25: ПЯТАЯ форма — d.data сам является массивом записей
  // [{account_id, tank_id, achievements}] без ключа аккаунта. Раньше
  // такой ответ выбрасывался целиком (entry = d.data[accountId] давал
  // undefined, а ветка «объект» для массива не срабатывала) — и все
  // знаки второго источника молча терялись.
  if (bsWa(d.data)) {
    for (const t of d.data) {
      if (!t || t.tank_id == null || isNaN(bsWN(t.tank_id))) continue;
      entries++;
      returned[t.tank_id] = true;
      noteShape(t);
      const m = masteryFromTankRecord(t);
      if (m) map[t.tank_id] = m;
    }
    return { map, entries, shape, returned };
  }
  let entry = d.data[accountId];
  if (entry == null && d.data && typeof d.data === 'object' && !bsWa(d.data)) {
    // d.data может быть картой по tank_id напрямую (без ключа аккаунта).
    const keys = bsWk(d.data);
    if (keys.length && keys.every((k) => /^\d+$/.test(k))) entry = d.data;
  }
  const list = [];
  if (bsWa(entry)) list.push(...entry);
  else if (entry && typeof entry === 'object') {
    if (entry.tank_id != null) list.push(entry);
    else
      for (const [k, v] of bsWe(entry)) {
        if (!v || typeof v !== 'object') continue;
        list.push(v.tank_id != null ? v : Object.assign({ tank_id: bsWN(k) }, v));
      }
  }
  for (const t of list) {
    if (!t || t.tank_id == null || isNaN(bsWN(t.tank_id))) continue;
    entries++;
    returned[t.tank_id] = true;
    noteShape(t);
    const m = masteryFromTankRecord(t);
    if (m) map[t.tank_id] = m;
  }
  return { map, entries, shape, returned };
}
let tankMasteryCache = null; // {accountId, at, map, checked} — только УСПЕШНЫЙ ответ
let tankMasteryInFlight = null; // {accountId, promise} — один запрос на всех (2.1.10.26)
let masteryRateLimitedUntil = 0; // пауза после REQUEST_LIMIT_EXCEEDED (2.1.10.26)
let lastMasteryDiag = null; // диагностика последнего СЕТЕВОГО запроса (для UI/консоли)
let lastMasteryDiagCache = null; // 2.1.10.27 (B): диагностика последнего КЭШИРОВАННОГО чтения — отдельно, чтобы эхо не стирало живой ответ
// 2.1.10.25: один пакет tanks/achievements с ретраем. Причины ретрая:
// лимит запросов WG (REQUEST_LIMIT_EXCEEDED) и сбой сети/таймаут —
// вторая попытка через 2 с. Не-ok ответ без лимита не ретраится:
// повторять тот же запрос бессмысленно, ошибка запишется в диагностику.
async function fetchAchievementsBatch(account, key, chunk, useFields) {
  const tid = chunk ? '&tank_id=' + chunk.join(',') : '';
  const fieldsParam = useFields ? '&fields=tank_id,achievements' : '';
  const url =
    'https://' +
    apiHost(account.region) +
    '/wotb/tanks/achievements/?application_id=' +
    bsWu(key) +
    '&account_id=' +
    account.account_id +
    tid +
    fieldsParam;
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const d = bsWp(await fetchJson(url, 15000));
      if (d && d.status === 'ok') return { d, err: null, limited: false };
      lastErr = (d && d.error && (d.error.message || d.error.code)) || 'status=' + (d && d.status);
      if (!/REQUEST_LIMIT_EXCEEDED/i.test(bsWS(lastErr)))
        return { d: null, err: lastErr, limited: false };
    } catch (e) {
      lastErr = (e && e.message) || 'ошибка сети';
    }
    await new Promise((r) => setTimeout(r, WG_RATE_LIMIT_DELAYS_MS[attempt] || 30000));
  }
  return { d: null, err: lastErr, limited: /REQUEST_LIMIT_EXCEEDED/i.test(bsWS(lastErr)) };
}
// 2.1.10.26: ОДИН запрос на всех + отрицательный кэш + пауза при лимите.
// Корень провала 2.1.10.25 (10.12.2026 12:32 — «всё равно знаки
// классности не находит все»): fetchTankMasteryMap вызывался ПАРАЛЛЕЛЬНО
// из fetchTopTanks и fetchTankStats (плюс отслеживание/сессия) — каждый
// вызов при пустом кэше слал свои пакеты achievements, и пачка из ~10
// запросов в одну секунду упиралась в лимит WG API (10 запросов/сек на
// application_id; тот же ключ одновременно дёргает и десктопное
// приложение). Часть пакетов падала с REQUEST_LIMIT_EXCEEDED — знаки
// находились НЕ ДЛЯ ВСЕХ танков, хотя каждый отдельный запрос в тестах
// работал. Второй дефект: «missing» считался как «id нет в карте
// знаков», а в карте только танки СО знаком — танки БЕЗ знака
// перезапрашивались при КАЖДОМ открытии «Техники», вечно подпитывая
// лимит. Теперь: (а) параллельные вызовы ждут один общий запрос
// (single-flight) и догружают только недостающее; (б) вердикт «знака
// нет» тоже кэшируется на час (checked) — повторный запрос идёт только
// за танками, которых ещё не проверяли; (в) после лимита запросов —
// пауза 60 с без новых запросов к achievements (диагностика честно
// показывает «лимит»); (г) в диагностику пишется форма сырого ответа
// API (shape) — по скриншоту сразу видно, что именно вернул сервер.
async function fetchTankMasteryMap(account, key, tankIds) {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (tankMasteryInFlight && tankMasteryInFlight.accountId === account.account_id) {
      try {
        await tankMasteryInFlight.promise;
      } catch (e) {}
      continue; // кэш обновлён чужим запросом — догружаем недостающее
    }
    const p = fetchTankMasteryMapInner(account, key, tankIds);
    tankMasteryInFlight = { accountId: account.account_id, promise: p };
    try {
      return await p;
    } catch (e) {
      return tankMasteryCache && tankMasteryCache.accountId === account.account_id
        ? tankMasteryCache.map
        : {};
    } finally {
      if (tankMasteryInFlight && tankMasteryInFlight.promise === p) tankMasteryInFlight = null;
    }
  }
  return tankMasteryCache && tankMasteryCache.accountId === account.account_id
    ? tankMasteryCache.map
    : {};
}
async function fetchTankMasteryMapInner(account, key, tankIds) {
  const now = bsWd();
  // 2.1.10.25: диагностика пишется ВСЕГДА (и при попадании в кэш, и
  // при сетевом запросе) и содержит версию выполняемого кода — по строке
  // «Диагностика знаков» сразу видно, старый код на телефоне или новый.
  // В 2.1.10.24 ранний возврат из кэша диагностику не писал вовсе.
  const writeDiag = (diag) => {
    lastMasteryDiag = diag;
    store.lastMasteryDiag = diag;
    try {
      if (typeof console !== 'undefined' && console.info)
        console.info('[MASTERY-DIAG]', bsWj(diag));
    } catch (e) {}
  };
  // 2.1.10.27 (B): кэшированное чтение пишет ТОЛЬКО сюда — сетевую
  // диагностику (shape, batches, живой ответ) оно больше не трогает.
  const writeCacheDiag = (diag) => {
    lastMasteryDiagCache = diag;
    store.lastMasteryDiagCache = diag;
    try {
      if (typeof console !== 'undefined' && console.info)
        console.info('[MASTERY-DIAG-CACHE]', bsWj(diag));
    } catch (e) {}
  };
  const sameAccount = tankMasteryCache && tankMasteryCache.accountId === account.account_id;
  const checked = sameAccount && tankMasteryCache.checked ? tankMasteryCache.checked : {};
  const cachedMap = sameAccount ? tankMasteryCache.map : {};
  const ids = validWgIds(tankIds);
  // 2.1.10.26: запрашиваем ТОЛЬКО непроверенные танки. Старый
  // «missing = id нет в карте знаков» перезапрашивал все танки без
  // знака при каждом заходе — вечная подпитка лимита запросов.
  const toFetch = ids.filter((id) => !checked[id] || now - checked[id] > 3600000);
  const baseDiag = {
    ver: WEB_VERSION,
    at: new Date().toISOString(),
    ok: true,
    cached: false,
    requested: ids.length,
    fetched: toFetch.length,
    entries: 0,
    withMark: bsWk(cachedMap).length,
    e75: cachedMap[9745] || 0,
    e75stats: null,
    failedBatches: 0,
    retriedNoFields: false,
    rateLimited: false,
    shape: null,
    batches: [],
    error: null,
  };
  if (!toFetch.length) {
    // 2.1.10.27 (B): попадание в кэш — это эхо, а не живой ответ:
    // пишем его отдельно, сетевую диагностику НЕ перезатираем.
    writeCacheDiag(
      Object.assign({}, baseDiag, {
        cached: true,
        cachedAt: new Date().toISOString(),
        entries: bsWk(cachedMap).length,
        e75stats: lastMasteryDiag ? lastMasteryDiag.e75stats : null,
      }),
    );
    return Object.assign({}, cachedMap);
  }
  // 2.1.10.26: пауза после лимита запросов — не жжём API повторными
  // пакетами, пока WG не отпустит. Живые знаки берутся из кэша и
  // last-known (resolveMastery), а не из пустого места.
  if (now < masteryRateLimitedUntil) {
    // 2.1.10.27 (B): пауза по лимиту — тоже кэшированное чтение,
    // сетевую диагностику не трогаем (см. ветку выше).
    writeCacheDiag(
      Object.assign({}, baseDiag, {
        cached: true,
        cachedAt: new Date().toISOString(),
        rateLimited: true,
        error:
          'REQUEST_LIMIT_EXCEEDED (пауза до ' +
          new Date(masteryRateLimitedUntil).toLocaleTimeString('ru-RU') +
          ')',
        e75stats: lastMasteryDiag ? lastMasteryDiag.e75stats : null,
      }),
    );
    return Object.assign({}, cachedMap);
  }
  const map = Object.assign({}, cachedMap);
  const newChecked = Object.assign({}, checked);
  // 2.1.10.24: БАТЧИ ПО tank_id. Раньше achievements запрашивались одним
  // запросом без tank_id для аккаунта с 200+ танками — ответ либо
  // обрезался лимитом API, либо не приходил за таймаут 15 с, а ошибка
  // молча глоталась (пустая карта, ноль диагностики). Скриншот
  // 10.12.2026 11:52: E 75/Obj.704/Valentine II/IS-8/Leopard/T-54/T28
  // Prototype — «—», хотя знаки в игре есть. Теперь запрашиваем ровно
  // те танки, что на экране, пакетами до 100 id (лимит WG API).
  // 2.1.10.25: скриншот 10.12.2026 12:08 доказал, что второй источник
  // молчит ЦЕЛИКОМ (все видимые знаки — только из tanks/stats, а KV-2 =
  // «1» подтверждает, что парсинг степеней работает). Поэтому: (а) каждый
  // пакет при сбое повторяется; (б) если все пакеты вернули пусто при
  // запрошенных танках — повтор БЕЗ фильтра fields (полный ответ)
  // меньшими пакетами по 50: фильтр fields — главный подозреваемый в
  // пустых ответах; (в) диагностика теперь честно показывает и частичные
  // сбои (раньше error=null, если хоть один пакет дошёл).
  const chunks = [];
  for (let i = 0; i < toFetch.length; i += 100) chunks.push(toFetch.slice(i, i + 100));
  const batches = chunks.length ? chunks : [null];
  let ok = false;
  let totalEntries = 0;
  let lastErr = null;
  let failedBatches = 0;
  let firstShape = null;
  const returnedIds = {}; // 2.1.10.27 (A): id, по которым запись реально пришла (этот вызов, оба прохода)
  const batchResults = [];
  for (let bi = 0; bi < batches.length; bi++) {
    const r = await fetchAchievementsBatch(account, key, batches[bi], true);
    if (r.d) {
      ok = true;
      const parsed = parseTankAchievementsData(r.d, account.account_id);
      totalEntries += parsed.entries;
      if (!firstShape && parsed.shape) firstShape = parsed.shape;
      Object.assign(map, parsed.map);
      // 2.1.10.27 (A): checked — ТОЛЬКО id с реально пришедшей записью.
      // Id без записи НЕ помечаются: WG мог молча уронить запись, и
      // при следующем открытии «Техники» такие танки перепроверяются.
      Object.assign(returnedIds, parsed.returned || {});
      for (const id of bsWk(parsed.returned || {})) newChecked[bsWN(id)] = now;
      batchResults.push({
        n: batches[bi] ? batches[bi].length : 0,
        ok: true,
        entries: parsed.entries,
        unreturned: (batches[bi] ? batches[bi].length : 0) - bsWk(parsed.returned || {}).length,
        error: null,
      });
    } else {
      failedBatches++;
      lastErr = r.err;
      if (r.limited) {
        masteryRateLimitedUntil = bsWd() + 60000;
        noteRateLimit(60000);
      }
      batchResults.push({
        n: batches[bi] ? batches[bi].length : 0,
        ok: false,
        entries: 0,
        error: bsWS(r.err || 'неизвестная ошибка'),
      });
    }
  }
  let retriedNoFields = false;
  // 2.1.10.25: запасной запрос — когда записей НОЛЬ, независимо от ok.
  // В первой версии этого кода условие было `ok && totalEntries === 0`:
  // если ВСЕ пакеты упали (например, API отклонил параметр fields —
  // главный подозреваемый), ok=false — и запасной запрос вообще не
  // запускался, хотя именно он мог всё спасти.
  // 2.1.10.26: запасной запрос НЕ делается, если нас прижал лимит, —
  // повторять пакеты в лимит бессмысленно, только хуже.
  // 2.1.10.27 (A): запасной запрос — только когда знаков нет ВООБЩЕ
  // (карта пуста): если часть знаков уже известна, нулевые записи этого
  // вызова — норма (досылка шла только за танками без записи), а не
  // признак отклонённого параметра fields. Без этого условия каждая
  // досылка за непроверенными танками жгла бы ещё +5 пакетов впустую.
  if (
    totalEntries === 0 &&
    toFetch.length &&
    bsWk(map).length === 0 &&
    bsWd() >= masteryRateLimitedUntil
  ) {
    retriedNoFields = true;
    const chunks50 = [];
    for (let i = 0; i < toFetch.length; i += 50) chunks50.push(toFetch.slice(i, i + 50));
    for (const chunk of chunks50) {
      const r = await fetchAchievementsBatch(account, key, chunk, false);
      if (r.d) {
        ok = true;
        const parsed = parseTankAchievementsData(r.d, account.account_id);
        totalEntries += parsed.entries;
        if (!firstShape && parsed.shape) firstShape = parsed.shape;
        Object.assign(map, parsed.map);
        // 2.1.10.27 (A): то же правило и в запасном проходе без fields.
        Object.assign(returnedIds, parsed.returned || {});
        for (const id of bsWk(parsed.returned || {})) newChecked[bsWN(id)] = now;
        batchResults.push({
          n: chunk.length,
          ok: true,
          entries: parsed.entries,
          unreturned: chunk.length - bsWk(parsed.returned || {}).length,
          error: null,
          fallback: true,
        });
      } else {
        failedBatches++;
        lastErr = r.err;
        if (r.limited) {
          masteryRateLimitedUntil = bsWd() + 60000;
          noteRateLimit(60000);
        }
        batchResults.push({
          n: chunk.length,
          ok: false,
          entries: 0,
          error: bsWS(r.err || 'неизвестная ошибка'),
          fallback: true,
        });
      }
    }
  }
  // Диагностика: что пришло для E 75 (9745) и сколько танков со знаком.
  // Пишется в store (видно в UI «Техника») и в консоль — если знак снова
  // пропадёт, по этой строке видно, где именно оборвалось. e75stats
  // (mark_of_mastery из tanks/stats) дописывает вызывающий код.
  const diag = {
    ver: WEB_VERSION,
    at: new Date().toISOString(),
    ok,
    cached: false,
    requested: ids.length,
    fetched: toFetch.length,
    entries: totalEntries,
    unreturned: toFetch.length - bsWk(returnedIds).length,
    /* 2.1.10.27 (A): сколько запрошенных танков API вообще не вернул */ withMark: bsWk(map).length,
    e75: map[9745] || 0,
    e75stats: null,
    failedBatches,
    retriedNoFields,
    rateLimited: bsWd() < masteryRateLimitedUntil,
    shape: firstShape,
    batches: batchResults,
    error: ok
      ? failedBatches
        ? bsWS(lastErr || 'часть пакетов не дошла')
        : null
      : bsWS(lastErr || 'неизвестная ошибка'),
  };
  writeDiag(diag);
  // 2.1.10.21: НЕ кэшируем неудачу. Раньше пустая карта кэшировалась на час:
  // один сбой (сеть, лимит запросов) — и все знаки пропадали до часа, хотя
  // повторный запрос уже вернул бы их. Теперь при ошибке кэш не трогаем:
  // осталась старая хорошая карта — вернётся она, нет её — следующая
  // загрузка танков попробует второй источник заново.
  // 2.1.10.26: вместе с картой кэшируются и вердикты checked (включая
  // «знака нет») — иначе танки без знака перезапрашивались бы вечно.
  if (ok) tankMasteryCache = { accountId: account.account_id, at: now, map, checked: newChecked };
  return map;
}
async function fetchTankMeta(account, key, tankIds) {
  // 2.1.10.28 (п.191): при каждой загрузке «Техники» — фоновая проверка
  // свежести энциклопедии (раз в сутки, best-effort, не блокирует).
  fetchEncyclopediaInfo().catch(() => {});
  const cache = store.tankMeta || (store.tankMeta = {});
  const out = {};
  const missing = [];
  for (const id of tankIds || []) {
    const k = bsWS(id);
    // 2.1.8.7: запись из кэша без имени («Неизвестный танк» из старых
    // версий) — негодная: удаляем её из кэша и переразрешаем через
    // резерв/таблицу ниже, иначе плохой кэш вечно показывал бы танк
    // неизвестным (и блокировал бы шаг догрузки из таблицы).
    if (cache[k] && cache[k].name && cache[k].name !== 'Неизвестный танк') {
      out[k] = cache[k];
      // 2.1.8.9: чиним кэш старых версий (главная причина силуэта ИС-7):
      // там могла остаться иконка small.webp — монохромный силуэт. В
      // 2.1.8.7 резервная база писала в кэш small.webp, а 2.1.8.8 меняла
      // только новые адреса, не трогая уже сохранённые. Заменяем на
      // цветную big.webp и переписываем кэш, иначе силуэт вечен.
      for (const f of ['image', 'imageLarge']) {
        if (out[k][f] && bsWS(out[k][f]).includes('/icons/small.webp')) {
          out[k][f] = bsWS(out[k][f]).replace('/icons/small.webp', '/icons/big.webp');
          cache[k][f] = out[k][f];
        }
      }
      if (!out[k].image) {
        out[k].image = blitzkitTankIcon(k, 'big');
        out[k].imageLarge = out[k].imageLarge || blitzkitTankIcon(k, 'big');
      }
    } else {
      delete cache[k];
      missing.push(k);
    }
  }
  // 2.1.10.23: единый источник нации — СНАЧАЛА энциклопедия WG (ниже,
  // fetchMetaBatch), и только для танков, которых энциклопедия не знает,
  // — TANK_META_TABLE в самом конце (см. последний шаг ниже). Никакой
  // резервной базы ДО энциклопедии больше нет: она перебивала живые
  // данные WG своими (пусть и верными на сегодня) значениями.
  const missingApi = missing.slice();
  // 2.1.8.5: системная причина «Танк 17793» и других без меты — один
  // неудачный пакет энциклопедии (сеть, лимит, обрезанный ответ) молча
  // лишал метаданных сразу десятки танков, а повторной догрузки не было.
  // Догружаем недостающие: сначала меньшими пакетами, затем — если часть
  // всё ещё без меты — одним полным запросом без ограничения полей.
  async function fetchMetaBatch(ids, withFields) {
    const eb = await fetchJson(
      'https://' +
        apiHost(account.region) +
        '/wotb/encyclopedia/vehicles/?application_id=' +
        bsWu(key) +
        '&tank_id=' +
        ids.join(',') +
        (withFields ? '&fields=tank_id,name,tier,nation,type,images' : ''),
      15000,
    );
    const ed = bsWp(eb);
    if (!ed || ed.status !== 'ok') return;
    for (const v of ed.data ? bsWv(ed.data) : []) {
      if (!v || v.tank_id == null || !v.name) continue; // (2.1.8.3) null в энциклопедии; 2.1.8.7: запись без имени не кэшируем — имя возьмётся из резервной базы/таблицы танков, иначе плохой кэш вечно показывал бы «Неизвестный танк»
      const im = v.images || {};
      const meta = {
        name: v.name,
        tier: v.tier || '',
        nation: normalizeNation(v.nation),
        type: v.type || '',
        image: im.small || im.preview || im.big || im.normal || blitzkitTankIcon(v.tank_id, 'big'),
        imageLarge:
          im.big || im.normal || im.preview || im.small || blitzkitTankIcon(v.tank_id, 'big'),
      };
      cache[bsWS(v.tank_id)] = meta;
      out[bsWS(v.tank_id)] = meta;
    }
  }
  for (let i = 0; i < missingApi.length; i += 50) {
    try {
      await fetchMetaBatch(missingApi.slice(i, i + 50), true);
    } catch (e) {
      /* повтор ниже */
    }
  }
  let stillMissing = missingApi.filter((id) => !cache[id] && !out[id]);
  if (stillMissing.length) {
    for (let i = 0; i < stillMissing.length; i += 25) {
      try {
        await fetchMetaBatch(stillMissing.slice(i, i + 25), true);
      } catch (e) {
        /* повтор ниже */
      }
    }
    stillMissing = missingApi.filter((id) => !cache[id] && !out[id]);
  }
  if (stillMissing.length) {
    try {
      await fetchMetaBatch(stillMissing, false);
    } catch (e) {
      /* повтор ниже */
    }
  }
  // 2.1.8.6: последний шанс — по одному id. Пакетный запрос энциклопедии
  // иногда молча теряет отдельные id (один «плохой» id в пакете), а
  // одиночный запрос тот же танк возвращает. Ограничено 25 запросами
  // за раз, чтобы не упереться в лимит WG. Если и одиночный запрос
  // вернул null — танка правда нет в энциклопедии, и в рендере честно
  // пишется «ID <id> · нет данных в энциклопедии», а бои/винрейт/урон
  // танка всё равно показываются — они известны из tanks/stats.
  stillMissing = missingApi.filter((id) => !cache[id] && !out[id]);
  if (stillMissing.length) {
    for (const id of stillMissing.slice(0, 25)) {
      try {
        await fetchMetaBatch([id], false);
      } catch (e) {
        /* меты правда нет — честная подпись в рендере */
      }
    }
  }
  // 2.1.8.7: последний шанс — полная таблица всех 742 танков из файлов
  // игры (BlitzKit): если энциклопедия WG танк не знает, имя/нация/
  // уровень/класс берутся оттуда, а картинка — иконка BlitzKit по id.
  // Танк, которого нет даже в таблице (будущий танк из нового обновления
  // или мусорный id), честно остаётся «Неизвестным», но иконку BlitzKit
  // всё равно пробуем — если танк существует, картинка подтянется, а
  // если нет, onerror покажет силуэт-заглушку. В кэш такие записи не
  // пишем, чтобы будущее обновление таблицы смогло их разрешить.
  stillMissing = missingApi.filter((id) => !cache[id] && !out[id]);
  if (stillMissing.length) {
    for (const id of stillMissing) {
      const tm = tankTableMeta(id);
      if (tm) {
        cache[id] = tm;
        out[id] = tm;
      } else
        out[id] = {
          name: 'Неизвестный танк',
          tier: '',
          nation: '',
          type: '',
          image: blitzkitTankIcon(id, 'big'),
          imageLarge: blitzkitTankIcon(id, 'big'),
        };
    }
  }
  if (missing.length) saveStore();
  return out;
}
// ---------- Карточка танка и свежесть энциклопедии (2.1.10.28) ----------
// Проверенные негативы (10.12.2026, п.16/58/63/57 — честно зафиксировано,
// а не «доделано»):
// - BlitzKit Performance: публичного endpoint у веб-инструмента нет,
//   НО публичный файл средних ЕСТЬ: теперь на нашем хосте
//   https://blitz-stats.pages.dev/assets/averages.pb (копия averages.pb,
//   проверено 11.12.2026: upstream 713 танков; наш averages.pb с 12.12.2026 — 742 (655+87 estimated, ПCA1-230/HZ07-230), все есть в таблице танков
//   Blitz 11.22, 0 посторонних; expected 2026-07-31).
//   averages.pb — это и есть открытые expected values BlitzKit, по ним
//   считаются WN8 (формула BlitzKit), процентили и «средний игрок»
//   (см. p1-features.js). В комплекте — сжатая копия blitzkit-averages.json.
// - WN8: честная таблица для Blitz — BlitzKit averages.pb (см. выше).
//   Таблица wot-news 2026-12-08 — это PC WoT (XVM): САУ, Швеция, Чехия,
//   Польша, Италия — её использовать НЕЛЬЗЯ (доказательство:
//   github-ops13/fresh-info-a/docs/WN8-EVIDENCE.md). WN8 показывается
//   с подписью источника и даты expected; без spotted формула неполна —
//   тогда честное «нет данных», а не 0.
// - Взвод vs соло: API раздельный винрейт не даёт. Единственный
//   взводный сигнал — медаль «Совместная победа» (jointVictory,
//   накопительные победы во взводе) из achievements; её число
//   показывается в «Сессии» с честной пометкой, винрейт взвода не
//   вычисляется и не выдумывается.
// - Прогресс калибровки рейтинга: такого поля в account/info нет.
const TANK_PROFILE_FIELDS =
  'tank_id,name,tier,nation,type,images,default_profile.hp,default_profile.speed_forward,default_profile.shells.damage,default_profile.shells.penetration,default_profile.gun.fire_rate,default_profile.gun.reload_time,default_profile.gun.move_down_arc,default_profile.gun.move_up_arc,default_profile.gun.aim_time,default_profile.gun.dispersion,default_profile.turret.view_range,default_profile.engine.power,default_profile.weight,default_profile.armor.hull,default_profile.armor.turret';
const tankProfileCache = {}; // tank_id -> профиль ТТХ, кэш в памяти страницы
// Карточка танка (п.14): ТТХ из encyclopedia/vehicles, один запрос на
// танк, кэш в памяти. DPM = урон × скорострельность (или урон × 60 /
// перезарядка, если fire_rate пуст); пробитие — shells.penetration;
// УВН — gun.move_down_arc; обзор — turret.view_range. Поля сверены
// с официальной справкой WG (developers.wargaming.net, wotb
// encyclopedia/vehicles: default_profile.shells/gun/turret/engine/
// armor). Нет записи в энциклопедии — hasData:false, ТТХ не выдумываются.
async function fetchTankProfile(tankId) {
  const id = bsWN(tankId);
  if (!Number.isSafeInteger(id) || id <= 0) return { tankId: null, hasData: false };
  if (tankProfileCache[id]) return tankProfileCache[id];
  const p = { tankId: id, hasData: false };
  tankProfileCache[id] = p;
  try {
    const k = requireApiKey();
    if (!k.ok || !store.account) return p;
    const body = await fetchJson(
      'https://' +
        apiHost(store.account.region) +
        '/wotb/encyclopedia/vehicles/?application_id=' +
        bsWu(k.key) +
        '&tank_id=' +
        id +
        '&fields=' +
        TANK_PROFILE_FIELDS,
      12000,
    );
    const d = bsWp(body);
    const v = d && d.status === 'ok' && d.data ? d.data[id] : null;
    if (!v || !v.name) return p;
    const dp = v.default_profile || {};
    const shells = dp.shells || {};
    const gun = dp.gun || {};
    const turret = dp.turret || {};
    const engine = dp.engine || {};
    const armor = dp.armor || {};
    const dmg = shells.damage != null ? bsWN(shells.damage) : null;
    const fr = gun.fire_rate != null ? bsWN(gun.fire_rate) : null;
    const rl = gun.reload_time != null ? bsWN(gun.reload_time) : null;
    const dpm =
      dmg != null && fr ? bsWr(dmg * fr) : dmg != null && rl ? bsWr((dmg * 60) / rl) : null;
    const out = {
      tankId: id,
      hasData: true,
      name: v.name,
      tier: v.tier || null,
      nation: normalizeNation(v.nation),
      type: v.type || '',
      image: (v.images && (v.images.big || v.images.normal)) || blitzkitTankIcon(id, 'big'),
      hp: dp.hp != null ? bsWN(dp.hp) : null,
      speed: dp.speed_forward != null ? bsWN(dp.speed_forward) : null,
      damage: dmg,
      penetration: shells.penetration != null ? bsWN(shells.penetration) : null,
      dpm,
      fireRate: fr,
      reload: rl,
      depression: gun.move_down_arc != null ? bsWN(gun.move_down_arc) : null,
      elevation: gun.move_up_arc != null ? bsWN(gun.move_up_arc) : null,
      aimTime: gun.aim_time != null ? bsWN(gun.aim_time) : null,
      dispersion: gun.dispersion != null ? bsWN(gun.dispersion) : null,
      viewRange: turret.view_range != null ? bsWN(turret.view_range) : null,
      enginePower: engine.power != null ? bsWN(engine.power) : null,
      weight: dp.weight != null ? bsWN(dp.weight) : null,
      armorHull:
        armor.hull && typeof armor.hull === 'object' && !bsWa(armor.hull) ? armor.hull : null,
      armorTurret:
        armor.turret && typeof armor.turret === 'object' && !bsWa(armor.turret)
          ? armor.turret
          : null,
    };
    tankProfileCache[id] = out;
    return out;
  } catch (e) {
    return p;
  }
}
// Свежесть энциклопедии (п.191): encyclopedia/info — версия игры и
// дата обновления танков. Проверка раз в сутки, best-effort: ошибка
// никогда не роняет загрузку. Сменилась версия игры — кэш метаданных
// танков сбрасывается, «Техника» перечитывает энциклопедию.
let encycloInfoInFlight = null;
async function fetchEncyclopediaInfo() {
  const now = bsWd();
  const cur = store.encycloInfo || null;
  if (cur && cur.checkedAt && now - cur.checkedAt < 24 * 3600 * 1000) return cur;
  if (encycloInfoInFlight) return encycloInfoInFlight;
  encycloInfoInFlight = (async () => {
    try {
      const k = requireApiKey();
      if (!k.ok || !store.account) return cur;
      const body = await fetchJson(
        'https://' +
          apiHost(store.account.region) +
          '/wotb/encyclopedia/info/?application_id=' +
          bsWu(k.key),
        10000,
      );
      const d = bsWp(body);
      const info = d && d.status === 'ok' && d.data ? d.data : null;
      if (!info || !info.game_version) return cur;
      const next = {
        gameVersion: info.game_version,
        tanksUpdatedAt: info.tanks_updated_at || null,
        checkedAt: now,
      };
      if (cur && cur.gameVersion && next.gameVersion !== cur.gameVersion) store.tankMeta = {};
      store.encycloInfo = next;
      saveStore();
      return next;
    } catch (e) {
      return cur;
    } finally {
      encycloInfoInFlight = null;
    }
  })();
  return encycloInfoInFlight;
}
function trackingTotals(career) {
  return {
    battles: (career && career.regularBattles) || 0,
    wins: (career && career.wins) || 0,
    damage: (career && career.damageDealt) || 0,
  };
}
function deltaField(cur, base) {
  if (cur == null || base == null) return undefined;
  return bsWx(0, cur - base);
}
const TRACK_STAT_KEYS = [
  'losses',
  'damageReceived',
  'frags',
  'survived',
  'winSurvived',
  'shots',
  'hits',
  'xp',
  'capture',
  'droppedCapture',
  'battleTime',
];
// TRACK_COLUMN_KEYS объявлен выше (sanitizeStore при загрузке).
function computeTrackingView(curTanks, career) {
  const t = store.tracking;
  if (!t) return null;
  // 2.2.6: побед не может быть больше боёв (устаревшая база трекинга).
  const totalBattles = bsWx(
    0,
    ((career && career.regularBattles) || 0) - (t.baseTotal.battles || 0),
  );
  const total = {
    battles: totalBattles,
    wins: bsWn(bsWx(0, ((career && career.wins) || 0) - (t.baseTotal.wins || 0)), totalBattles),
    damage: bsWx(0, ((career && career.damageDealt) || 0) - (t.baseTotal.damage || 0)),
  };
  total.winrate = total.battles ? +((100 * total.wins) / total.battles).toFixed(2) : null;
  const rows = [];
  const totalStats = { battles: total.battles, wins: total.wins, damage: total.damage };
  for (const [id, cur] of bsWe(curTanks || {})) {
    const base = (t.baseTanks && t.baseTanks[id]) || { battles: 0, wins: 0, damage: 0 };
    const b = bsWx(0, (cur.battles || 0) - (base.battles || 0));
    if (!b) continue;
    const w = bsWn(bsWx(0, (cur.wins || 0) - (base.wins || 0)), b);
    const dmg = bsWx(0, (cur.damage || 0) - (base.damage || 0));
    const meta = (t.meta && t.meta[id]) || {};
    const stats = { battles: b, wins: w, damage: dmg };
    for (const k of TRACK_STAT_KEYS) {
      let dv = deltaField(cur[k], base[k]);
      // 2.2.6: дельты не могут превышать свой знаменатель (устаревшая база
      // трекинга): survived/winSurvived/losses <= боёв, hits <= выстрелов.
      if (dv !== undefined) {
        if (k === 'survived' || k === 'winSurvived' || k === 'losses') dv = bsWn(dv, b);
        if (k === 'winSurvived' && stats.survived != null) dv = bsWn(dv, stats.survived);
        if (k === 'hits' && stats.shots != null) dv = bsWn(dv, stats.shots);
      }
      stats[k] = dv;
      if (dv !== undefined) totalStats[k] = (totalStats[k] || 0) + dv;
    }
    // 2.1.9.4: знак классности — не дельта, а текущее значение танка.
    stats.mastery = cur.mastery || 0;
    rows.push({
      tankId: bsWN(id),
      name: meta.name || 'Неизвестный танк',
      tier: meta.tier || '',
      nation: meta.nation || '',
      type: meta.type || '',
      image: meta.image || blitzkitTankIcon(id, 'big'),
      imageLarge: meta.imageLarge || blitzkitTankIcon(id, 'big'),
      battles: b,
      wins: w,
      winrate: +((100 * w) / b).toFixed(2),
      damage: dmg,
      stats,
    });
  }
  rows.sort((a, b) => b.battles - a.battles);
  total.stats = totalStats;
  return {
    startedAt: t.startedAt,
    nickname: t.nickname,
    rows,
    total,
    hasBattles: total.battles > 0,
    updatedAt: new Date().toISOString(),
    fieldsV2: !!t.fieldsV2,
  };
}
async function startTracking() {
  if (!store.account)
    return { ok: false, message: 'Сначала выберите аккаунт — найдите игрока по нику или клану.' };
  const k = requireApiKey();
  if (!k.ok) return k;
  const accGen = accountGen;
  const acc = store.account;
  try {
    const tanks = await fetchTankStats(acc, k.key);
    if (accGen !== accountGen || !store.account || store.account.account_id !== acc.account_id)
      return { ok: true, stale: true };
    const career = store.career || {};
    const meta = await fetchTankMeta(acc, k.key, bsWk(tanks));
    if (accGen !== accountGen || !store.account || store.account.account_id !== acc.account_id)
      return { ok: true, stale: true };
    store.tracking = {
      startedAt: new Date().toISOString(),
      accountId: acc.account_id,
      nickname: acc.nickname,
      baseTotal: trackingTotals(career),
      baseTanks: tanks,
      meta,
      fieldsV2: true,
    };
    trackingView = computeTrackingView(tanks, career);
    lastTrackingFetch = bsWd();
    saveStore();
    broadcast();
    return { ok: true };
  } catch (e) {
    return {
      ok: false,
      message: 'Не удалось начать отслеживание: ' + (e.message || 'ошибка сети'),
    };
  }
}
async function refreshTracking(force) {
  if (!store.tracking) {
    trackingView = null;
    return { ok: false, reason: 'no-tracking' };
  }
  if (trackingInFlight)
    return {
      ok: false,
      reason: 'already-fetching',
      message: 'Обновление уже идёт — подождите секунду.',
    };
  const now = bsWd();
  if (!force && now - lastTrackingFetch < apiThrottleMs()) return { ok: true, view: trackingView };
  if (!store.account || store.account.account_id !== store.tracking.accountId)
    return {
      ok: false,
      reason: 'account-changed',
      message: 'Аккаунт сменился — начните отслеживание заново.',
    };
  const k = requireApiKey();
  if (!k.ok) return k;
  // ПDW-230: снимок поколения/объектов до await — сброс трекинга или смена
  // аккаунта в полёте не воскрешают trackingView и не считают вид по null.
  const accGen = accountGen;
  const trackingRef = store.tracking;
  const acc = store.account;
  const staleTracking = () =>
    accGen !== accountGen ||
    store.tracking !== trackingRef ||
    !store.account ||
    store.account.account_id !== acc.account_id;
  trackingInFlight = true;
  try {
    const tanks = await fetchTankStats(acc, k.key);
    if (staleTracking()) return { ok: true, stale: true };
    const missing = bsWk(tanks).filter(
      (id) =>
        (!(trackingRef.meta && trackingRef.meta[id]) ||
          trackingRef.meta[id].name === 'Неизвестный танк') &&
        (tanks[id].battles || 0) > ((trackingRef.baseTanks[id] || {}).battles || 0),
    );
    if (missing.length) {
      const meta = await fetchTankMeta(acc, k.key, missing);
      if (staleTracking()) return { ok: true, stale: true };
      Object.assign(trackingRef.meta, meta);
    }
    trackingView = computeTrackingView(tanks, store.career || {});
    lastTrackingFetch = now;
    saveStore();
    broadcast();
    return { ok: true, view: trackingView };
  } catch (e) {
    return {
      ok: false,
      reason: 'api-error',
      message: 'Не удалось обновить отслеживание: ' + (e.message || 'ошибка сети'),
    };
  } finally {
    trackingInFlight = false;
  }
}
function resetTracking() {
  store.tracking = null;
  trackingView = null;
  saveStore();
  broadcast();
  return { ok: true };
}
async function fetchVehicles(force) {
  if (!store.account)
    return { ok: false, reason: 'no-account', message: 'Сначала выберите аккаунт.' };
  if (vehiclesInFlight)
    return {
      ok: false,
      reason: 'already-fetching',
      message: 'Обновление уже идёт — подождите секунду.',
    };
  const now = bsWd();
  if (!force && vehiclesView && now - lastVehiclesFetch < apiThrottleMs())
    return { ok: true, view: vehiclesView };
  const k = requireApiKey();
  if (!k.ok) return k;
  const accGen = accountGen;
  const acc = store.account;
  const staleVehicles = () =>
    accGen !== accountGen || !store.account || store.account.account_id !== acc.account_id;
  vehiclesInFlight = true;
  vehiclesError = null;
  try {
    const tanks = await fetchTankStats(acc, k.key);
    if (staleVehicles()) return { ok: true, stale: true };
    const ids = bsWk(tanks);
    const meta = await fetchTankMeta(acc, k.key, ids);
    if (staleVehicles()) return { ok: true, stale: true };
    const rows = ids
      .map((id) => {
        const s = tanks[id];
        const m = meta[id] || {};
        const b = s.battles || 0;
        return {
          tankId: bsWN(id),
          name: m.name || 'Неизвестный танк',
          tier: m.tier || '',
          nation: m.nation || '',
          type: m.type || '',
          image: m.image || blitzkitTankIcon(id, 'big'),
          imageLarge: m.imageLarge || blitzkitTankIcon(id, 'big'),
          battles: b,
          wins: s.wins || 0,
          winrate: b ? +((100 * (s.wins || 0)) / b).toFixed(2) : null,
          avgDamage: b && s.damage ? bsWr(s.damage / b) : null,
          damage: s.damage || 0,
          accuracy: s.shots ? +((100 * (s.hits || 0)) / s.shots).toFixed(2) : null,
          survival: b && s.survived != null ? +((100 * s.survived) / b).toFixed(2) : null,
          avgXp: b && s.xp ? bsWr(s.xp / b) : null,
          frags: s.frags || 0,
          mastery: s.mastery || 0,
          masteryStale: !!s.masteryStale,
          masteryAt: s.masteryAt || null,
          spotted: s.spotted != null ? s.spotted : null,
          droppedCapture: s.droppedCapture != null ? s.droppedCapture : null,
          survivedBattles: s.survived != null ? s.survived : null,
          xpTotal: s.xp != null ? s.xp : null,
          shots: s.shots != null ? s.shots : null,
          hits: s.hits != null ? s.hits : null,
        };
      })
      .sort((a, b) => b.battles - a.battles);
    vehiclesView = { rows, updatedAt: new Date().toISOString() };
    lastVehiclesFetch = now;
    saveStore();
    broadcast();
    return { ok: true, view: vehiclesView };
  } catch (e) {
    vehiclesError = e.message || 'ошибка сети';
    return {
      ok: false,
      reason: 'api-error',
      message: 'Не удалось загрузить технику: ' + (e.message || 'ошибка сети'),
    };
  } finally {
    vehiclesInFlight = false;
  }
}

// ---------- Парная сессия ----------
function duoSideTotals(career, base) {
  const battles = bsWx(0, ((career && career.regularBattles) || 0) - ((base && base.battles) || 0));
  // 2.2.6: побед не может быть больше боёв (устаревшая база парной сессии).
  const wins = bsWn(bsWx(0, ((career && career.wins) || 0) - ((base && base.wins) || 0)), battles);
  const damage = bsWx(0, ((career && career.damageDealt) || 0) - ((base && base.damage) || 0));
  return {
    battles,
    wins,
    damage,
    winrate: battles ? +((100 * wins) / battles).toFixed(2) : null,
    avgDamage: battles ? bsWr(damage / battles) : null,
  };
}
function computeDuoView(partnerCareer) {
  const d = store.duo;
  if (!d) return null;
  const me = duoSideTotals(store.career || {}, d.baseMe);
  const partner = duoSideTotals(partnerCareer || {}, d.basePartner);
  const totalBattles = me.battles + partner.battles,
    totalWins = me.wins + partner.wins,
    totalDamage = me.damage + partner.damage;
  const total = {
    battles: totalBattles,
    wins: totalWins,
    damage: totalDamage,
    winrate: totalBattles ? +((100 * totalWins) / totalBattles).toFixed(2) : null,
    avgDamage: totalBattles ? bsWr(totalDamage / totalBattles) : null,
  };
  return {
    startedAt: d.startedAt,
    partnerInfo: d.partner,
    me,
    partner,
    total,
    hasBattles: totalBattles > 0,
    updatedAt: new Date().toISOString(),
  };
}
async function startDuoSession(partnerId, partnerNick, region) {
  if (!store.account)
    return {
      ok: false,
      reason: 'no-account',
      message: 'Сначала выберите свой аккаунт — найдите себя по нику или клану.',
    };
  const k = requireApiKey();
  if (!k.ok) return k;
  const accGen = accountGen;
  const acc = store.account;
  const r = await fetchPlayerCareer(
    partnerId,
    partnerNick,
    region || store.settings.region || 'eu',
    k.key,
  );
  if (accGen !== accountGen || !store.account || store.account.account_id !== acc.account_id)
    return { ok: true, stale: true };
  if (!r.ok) return r;
  const me = store.career || {};
  store.duo = {
    startedAt: new Date().toISOString(),
    accountId: acc.account_id,
    partner: {
      account_id: r.player.account_id,
      nickname: r.player.nickname,
      region: r.player.region,
    },
    baseMe: trackingTotals(me),
    basePartner: trackingTotals(r.player.career),
  };
  duoView = computeDuoView(r.player.career);
  lastDuoFetch = bsWd();
  saveStore();
  broadcast();
  return { ok: true, view: duoView };
}
async function refreshDuo(force) {
  if (!store.duo) {
    duoView = null;
    return { ok: false, reason: 'no-duo' };
  }
  if (duoInFlight)
    return {
      ok: false,
      reason: 'already-fetching',
      message: 'Обновление уже идёт — подождите секунду.',
    };
  const now = bsWd();
  if (!force && now - lastDuoFetch < apiThrottleMs()) return { ok: true, view: duoView };
  if (
    !store.account ||
    store.account.account_id !== (store.duo.accountId || store.account.account_id)
  )
    return {
      ok: false,
      reason: 'account-changed',
      message: 'Аккаунт сменился — начните парную сессию заново.',
    };
  const k = requireApiKey();
  if (!k.ok) return k;
  const accGen = accountGen;
  const duoRef = store.duo;
  const acc = store.account;
  const staleDuo = () =>
    accGen !== accountGen ||
    store.duo !== duoRef ||
    !store.account ||
    store.account.account_id !== acc.account_id;
  duoInFlight = true;
  try {
    const r = await fetchPlayerCareer(
      duoRef.partner.account_id,
      duoRef.partner.nickname,
      duoRef.partner.region,
      k.key,
    );
    if (staleDuo()) return { ok: true, stale: true };
    if (!r.ok)
      return {
        ok: false,
        reason: 'api-error',
        message: 'Не удалось обновить парную сессию: ' + (r.message || 'ошибка сети'),
      };
    duoView = computeDuoView(r.player.career);
    lastDuoFetch = now;
    saveStore();
    broadcast();
    return { ok: true, view: duoView };
  } finally {
    duoInFlight = false;
  }
}
function resetDuoSession() {
  if (!store.duo) return { ok: false, reason: 'no-duo', message: 'Парная сессия не начата.' };
  const d = store.duo;
  const me = store.career || {};
  d.startedAt = new Date().toISOString();
  d.baseMe = trackingTotals(me);
  if (duoView && duoView.partner) {
    const p = duoView.partner;
    d.basePartner = {
      battles: (d.basePartner.battles || 0) + (p.battles || 0),
      wins: (d.basePartner.wins || 0) + (p.wins || 0),
      damage: (d.basePartner.damage || 0) + (p.damage || 0),
    };
  }
  duoView = computeDuoView(null);
  lastDuoFetch = 0;
  saveStore();
  broadcast();
  return { ok: true, view: duoView };
}
function stopDuoSession() {
  store.duo = null;
  duoView = null;
  saveStore();
  broadcast();
  return { ok: true };
}

// ---------- Снимки для динамики ----------
// После каждого удачного обновления карьеры сохраняем снимок за сегодня:
// бои, победы, урон, винрейт, средний урон. Динамика за месяц / 90 дней /
// год считается по ближайшему снимку на ту дату или раньше (не старше
// 14 дней). Нет снимка — честное «—», цифры не выдумываются.
function recordSnapshot(c) {
  if (!c) return;
  const d = gameDay(); // 2.1.10.23: игровой день, не UTC-дата
  store.snapshots = pruneSnapshots(store.snapshots || {}); // 2.1.10.23: обрезка до 120 дней при каждой записи
  store.snapshots[d] = {
    battles: c.regularBattles || 0,
    wins: c.wins || 0,
    damage: c.damageDealt || 0,
    winrate: c.winrate,
    avgDamage: c.avgDamage,
    // 2.1.10.16: сырые счётчики для дельт выживаемости/точности/опыта/фрагов.
    survived: c.survived || 0,
    hits: c.hits || 0,
    shots: c.shots || 0,
    xp: c.xp || 0,
    frags: c.frags || 0,
    accountId: store.account ? store.account.account_id : null,
  };
  recordTankSnapshots(); // 2.1.11.0 (п.65/71/72): потанковые снимки и снимки знаков — в тот же день
}

// ---------- P1-фичи потока 5 (2.1.11.0) ----------
// Потанковые снимки и снимки знаков отличия (п.65/72): {дата: {tankId:
// {b, w, d}}} и {дата: {tankId: mastery}}. Источник — «Техника»
// (полный список) или топ танков, если «Техника» ещё не грузилась.
// Копится со дня установки; прошлое не выдумывается. Обрезка — 400 дней.
function pruneTankSnapshots(snaps) {
  if (!snaps || typeof snaps !== 'object') return {};
  const keys = bsWk(snaps).sort();
  if (keys.length <= 400) return snaps;
  // ПСКАЛ1-230: delta-формат; первый оставшийся день — полный baseline.
  const keep = keys.slice(-400);
  const state = {};
  keys.forEach((k) => {
    if (k > keep[0]) return;
    const day = snaps[k] || {};
    bsWk(day).forEach((id) => {
      state[id] = day[id];
    });
  });
  const out = {};
  keep.forEach((k, i) => {
    out[k] = i === 0 ? Object.assign({}, state, snaps[k]) : snaps[k];
  });
  return out;
}
function recordTankSnapshots() {
  try {
    const d = gameDay();
    const rows =
      vehiclesView && bsWa(vehiclesView.rows) && vehiclesView.rows.length
        ? vehiclesView.rows
        : bsWa(store.topTanks)
          ? store.topTanks
          : [];
    if (!rows.length) return;
    store.tankSnapshots = pruneTankSnapshots(store.tankSnapshots || {});
    store.masterySnapshots = pruneTankSnapshots(store.masterySnapshots || {});
    // ПСКАЛ1-230: delta-запись только изменившихся танков/знаков.
    const stateBefore = (snaps) => {
      const state = {};
      bsWk(snaps)
        .sort()
        .forEach((date) => {
          if (date >= d) return;
          const dayObj = snaps[date] || {};
          bsWk(dayObj).forEach((id) => {
            state[id] = dayObj[id];
          });
        });
      return state;
    };
    const prevTanks = stateBefore(store.tankSnapshots);
    const prevMastery = stateBefore(store.masterySnapshots);
    const day = Object.assign({}, store.tankSnapshots[d] || {});
    const mday = Object.assign({}, store.masterySnapshots[d] || {});
    let anyTank = false;
    rows.forEach((t) => {
      if (!t || t.tankId == null || !(t.battles > 0)) return;
      anyTank = true;
      const id = bsWS(t.tankId);
      const cur = {
        b: t.battles || 0,
        w: t.wins || 0,
        d: t.damageTotal != null ? t.damageTotal : t.damage || 0,
      };
      const prev = prevTanks[id];
      if (!prev || prev.b !== cur.b || prev.w !== cur.w || prev.d !== cur.d) day[id] = cur;
      else if (day[id] && (day[id].b !== cur.b || day[id].w !== cur.w || day[id].d !== cur.d))
        delete day[id];
      const m =
        store.masteryByTank && store.masteryByTank[id] != null
          ? store.masteryByTank[id]
          : t.mastery || 0;
      if (prevMastery[id] !== m) mday[id] = m;
      else if (mday[id] != null && mday[id] !== m) delete mday[id];
    });
    if (anyTank) {
      store.tankSnapshots[d] = day;
      store.masterySnapshots[d] = mday;
    }
  } catch (e) {
    /* снимки не должны ронять обновление */
  }
}
// Журнал танков по дням из потанковых снимков — для dailyLog (game-features).
function tankJournalDays() {
  const snaps = store.tankSnapshots || {};
  const dates = bsWk(snaps).sort();
  const out = {};
  const names = {};
  (bsWa(store.topTanks) ? store.topTanks : []).forEach((t) => {
    if (t) names[bsWS(t.tankId)] = t.name;
  });
  if (vehiclesView && bsWa(vehiclesView.rows))
    vehiclesView.rows.forEach((t) => {
      if (t) names[bsWS(t.tankId)] = t.name;
    });
  // ПСКАЛ1/5-230: prev — накопленное carry-forward состояние;
  // вывод — последние 90 дней, топ-30 танков дня.
  const keepFrom = dates.length > 90 ? dates[dates.length - 90] : '';
  const prev = {};
  let prevCount = 0;
  for (let i = keepFrom ? dates.length - 1 : -1; i >= 0; i--) {
    if (dates[i] >= keepFrom) continue;
    const dayObj = snaps[dates[i]] || {};
    let dayCount = 0;
    for (const id in dayObj) dayCount += 1;
    if (prevCount > 0 && dayCount >= prevCount) {
      let allPresent = true;
      for (const id in prev)
        if (!(id in dayObj)) {
          allPresent = false;
          break;
        }
      if (allPresent) {
        for (const id in dayObj) if (!(id in prev)) prev[id] = dayObj[id];
        break;
      }
    }
    for (const id in dayObj)
      if (!(id in prev)) {
        prev[id] = dayObj[id];
        prevCount += 1;
      }
  }
  let seenAny = dates.length > 0 && !!keepFrom;
  dates.forEach((d) => {
    if (keepFrom && d < keepFrom) return;
    const cur = snaps[d] || {};
    if (seenAny) {
      const rows = [];
      bsWk(cur).forEach((id) => {
        const c = cur[id] || {};
        const p = prev[id];
        if (!p) return;
        const db = (c.b || 0) - (p.b || 0);
        if (db <= 0) return;
        // 2.1.11.3 (06:06): победы — не больше боёв дня, урон — не меньше 0
        // (устаревший потанковый снимок давал винрейт 120% и урон −10000).
        const dw = bsWn(bsWx(0, (c.w || 0) - (p.w || 0)), db);
        const dd = bsWx(0, (c.d || 0) - (p.d || 0));
        rows.push({
          tankId: bsWN(id),
          name: names[id] || 'Танк #' + id,
          battles: db,
          wins: dw,
          winrate: db ? +((100 * dw) / db).toFixed(2) : null,
          damage: dd,
          avgDamage: bsWr(dd / db),
        });
      });
      if (rows.length) out[d] = rows.sort((a, b) => b.battles - a.battles).slice(0, 30);
    }
    for (const id in cur) prev[id] = cur[id];
    seenAny = true;
  });
  return out;
}

// ---------- Средние BlitzKit и WN8 (2.1.11.0, п.65/77/83/304) ----------
// Источник — BlitzKit averages.pb, теперь на нашем хосте
// (blitz-stats.pages.dev/assets/averages.pb): живой файл грузится
// раз в 7 дней, кэш — в localStorage; запасной вариант — комплектная
// копия blitzkit-averages.json. Таблица wot-news — PC WoT, она НЕ
// используется (см. комментарий у fetchTankProfile).
const AVERAGES_CACHE_KEY = 'blitzstats-averages-cache-v1';
const AVERAGES_TTL_MS = 7 * 24 * 3600 * 1000;
const BLITZKIT_AVERAGES_URL = '/assets/averages.pb';
let averagesMem = null; // {time, tanks:{id:{mu,sigma}}, from, fetchedAt}
let averagesLoading = null;
function averagesToCompact(dec) {
  // IA02-230: строка цифр/NaN/Infinity — нет данных, не коэрсия в число.
  const r2 = (v) =>
    typeof v === 'number' && isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : null;
  const r4 = (v) =>
    typeof v === 'number' && isFinite(v) && v >= 0 ? Math.round(v * 10000) / 10000 : null;
  const tanks = {};
  Object.keys(dec.tanks || {}).forEach((id) => {
    const e = dec.tanks[id] || {};
    const m = e.mu || {},
      g = e.sigma || {};
    tanks[String(id)] = {
      mu: {
        b: r2(m.battles),
        d: r2(m.damage_dealt),
        w: r2(m.wins),
        s: r2(m.spotted),
        f: r2(m.frags),
        c: r2(m.dropped_capture_points),
        x: r2(m.xp),
        v: r2(m.survived_battles),
        h: r2(m.hits),
        t: r2(m.shots),
      },
      sg: { d: r4(g.damage_dealt), w: r4(g.wins) },
      estimated: e.estimated === true,
    };
  });
  return { time: dec.time ? new Date(dec.time).toISOString() : null, tanks };
}
function averagesFromCompact(doc) {
  if (typeof P1Features === 'undefined' || !P1Features.averagesFromJson) return null;
  const av = P1Features.averagesFromJson(doc);
  return av.ok ? av : null;
}
async function loadAverages(force) {
  const now = Date.now();
  if (
    !force &&
    averagesMem &&
    averagesMem.fetchedAt <= now &&
    now - averagesMem.fetchedAt < AVERAGES_TTL_MS
  )
    return averagesMem; // ПО-230: fetchedAt из будущего — не свежий
  if (averagesLoading) return averagesLoading;
  averagesLoading = (async () => {
    // 1) свежий кэш localStorage.
    if (!force) {
      try {
        const raw = JSON.parse(localStorage.getItem(AVERAGES_CACHE_KEY) || 'null');
        // IA01-230: кэш пишется как {time, tanks}; P1 ждёт {time, data}.
        // Старый кэш с data: тоже читается, а не мёртвый навсегда.
        const cachedTanks = raw && (raw.tanks || raw.data);
        if (
          raw &&
          raw.time &&
          cachedTanks &&
          Object.keys(cachedTanks).length &&
          (raw.fetchedAt || 0) <= now &&
          now - (raw.fetchedAt || 0) < AVERAGES_TTL_MS
        ) {
          const av = averagesFromCompact({ time: raw.time, data: cachedTanks });
          if (av) {
            averagesMem = {
              time: av.time,
              tanks: av.tanks,
              from: 'cache',
              fetchedAt: raw.fetchedAt || now,
            };
            return averagesMem;
          }
        }
      } catch (e) {
        /* кэша нет — грузим дальше */
      }
    }
    // 2) живой averages.pb.
    try {
      if (typeof P1Features !== 'undefined' && P1Features.decodeAveragesPb) {
        const buf = await fetchArrayBuffer(BLITZKIT_AVERAGES_URL, 15000);
        const dec = P1Features.decodeAveragesPb(new Uint8Array(buf));
        if (dec.time && Object.keys(dec.tanks).length) {
          const compact = averagesToCompact(dec);
          const av = averagesFromCompact({ time: compact.time, data: compact.tanks });
          averagesMem = {
            time: dec.time,
            tanks: (av && av.tanks) || dec.tanks,
            from: 'live',
            fetchedAt: now,
          };
          store.averagesMeta = {
            time: new Date(dec.time).toISOString(),
            source: 'BlitzKit averages',
            from: 'live',
            tanks: Object.keys(dec.tanks).length,
            fetchedAt: new Date(now).toISOString(),
          };
          try {
            localStorage.setItem(
              AVERAGES_CACHE_KEY,
              JSON.stringify({ time: compact.time, tanks: compact.tanks, fetchedAt: now }), // IA01-230
            );
          } catch (e) {
            /* кэш необязателен */
          }
          saveStore();
          broadcast();
          return averagesMem;
        }
      }
    } catch (e) {
      /* нет сети — запасной вариант ниже */
    }
    // 3) комплектная копия blitzkit-averages.json.
    try {
      const text = await fetchJson('blitzkit-averages.json?v=' + WEB_VERSION, 10000);
      const av = averagesFromCompact(JSON.parse(text));
      if (av) {
        averagesMem = { time: av.time, tanks: av.tanks, from: 'bundled', fetchedAt: now };
        store.averagesMeta = {
          time: av.time ? new Date(av.time).toISOString() : null,
          source: 'BlitzKit averages',
          from: 'bundled',
          tanks: Object.keys(av.tanks).length,
          fetchedAt: new Date(now).toISOString(),
        };
        saveStore();
        broadcast();
        return averagesMem;
      }
    } catch (e) {
      /* и комплектной нет */
    }
    // 4) протухший кэш — лучше, чем ничего.
    try {
      const raw = JSON.parse(localStorage.getItem(AVERAGES_CACHE_KEY) || 'null');
      const cachedTanks = raw && (raw.tanks || raw.data); // IA01-230
      if (raw && raw.time && cachedTanks) {
        const av = averagesFromCompact({ time: raw.time, data: cachedTanks });
        if (av) {
          averagesMem = {
            time: av.time,
            tanks: av.tanks,
            from: 'cache-stale',
            fetchedAt: raw.fetchedAt || now,
          };
          return averagesMem;
        }
      }
    } catch (e) {
      /* пусто */
    }
    return null;
  })();
  try {
    return await averagesLoading;
  } finally {
    averagesLoading = null;
  }
}
function maybeLoadAverages() {
  if (typeof P1Features === 'undefined') return;
  loadAverages(false).catch(() => {});
}
// WN8 общий + по танкам топа (только если averages загружены и есть spotted).
function computeWn8View() {
  if (typeof P1Features === 'undefined' || !averagesMem || !averagesMem.tanks)
    return {
      available: false,
      reason:
        'Средние BlitzKit ещё загружаются — WN8 появится сам, когда файл averages.pb будет получен.',
    };
  const rows = (
    vehiclesView && Array.isArray(vehiclesView.rows) && vehiclesView.rows.length
      ? vehiclesView.rows
      : Array.isArray(store.topTanks)
        ? store.topTanks
        : []
  ).filter((t) => t && typeof t === 'object'); // IA36-230: null-строка не роняет WN8
  const tanks = rows.map((t) => ({
    tankId: t.tankId,
    name: t.name,
    battles: t.battles || 0,
    wins: t.wins || 0,
    damage: t.damageTotal != null ? t.damageTotal : t.damage || 0,
    spotted: t.spotted != null ? t.spotted : null,
    frags: t.frags != null ? t.frags : null,
    droppedCapture: t.droppedCapture != null ? t.droppedCapture : null,
  }));
  const overall = P1Features.wn8Overall(tanks, averagesMem);
  const perTank = (Array.isArray(store.topTanks) ? store.topTanks : [])
    .filter((t) => t && typeof t === 'object')
    .slice(0, 6)
    .map((t) => {
      const avg = averagesMem.tanks[String(t.tankId)];
      const r = P1Features.wn8ForTank(
        {
          battles: t.battles || 0,
          wins: t.wins || 0,
          damage: t.damageTotal != null ? t.damageTotal : (t.avgDamage || 0) * (t.battles || 0),
          spotted: t.spotted != null ? t.spotted : null,
          frags: t.frags,
          droppedCapture: t.droppedCapture,
        },
        avg,
      );
      const exp = avg ? P1Features.expectedPerBattle(avg.mu) : null;
      return {
        tankId: t.tankId,
        name: t.name,
        battles: t.battles || 0,
        wn8: r.wn8,
        label: r.label,
        reason: r.reason || null,
        expDamage: exp ? Math.round(exp.damage) : null,
        expWinrate: exp ? exp.winrate : null,
      };
    });
  return {
    available: overall.wn8 != null,
    overall,
    perTank,
    source:
      'BlitzKit averages (blitz-stats.pages.dev/assets/averages.pb), expected ' +
      (averagesMem.time ? new Date(averagesMem.time).toISOString().slice(0, 10) : '—'),
    from: averagesMem.from,
    reason: overall.wn8 == null ? overall.reason || 'нет данных для WN8' : null,
  };
}
// Процентили и «средний игрок» по танкам (п.77/304).
function computePercentileView() {
  if (typeof P1Features === 'undefined' || !averagesMem || !averagesMem.tanks)
    return { available: false, rows: [], note: 'Средние BlitzKit ещё загружаются.' };
  const rows =
    vehiclesView && bsWa(vehiclesView.rows) && vehiclesView.rows.length
      ? vehiclesView.rows
      : bsWa(store.topTanks)
        ? store.topTanks
        : [];
  const out = [];
  rows.forEach((t) => {
    if (!t || !(t.battles >= 10)) return;
    const avg = averagesMem.tanks[bsWS(t.tankId)];
    if (!avg || !avg.mu) return;
    const exp = P1Features.expectedPerBattle(avg.mu);
    if (!exp) return;
    const rb = P1Features.rankBar(
      t.avgDamage,
      exp.damage,
      avg.sigma ? avg.sigma.damage_dealt : null,
      t.battles,
    );
    const avgRow = P1Features.averagePlayerRow(t.tankId, averagesMem);
    out.push({
      tankId: t.tankId,
      name: t.name,
      battles: t.battles,
      winrate: t.winrate,
      avgDamage: t.avgDamage,
      expDamage: exp ? bsWr(exp.damage) : null,
      expWinrate: exp ? bsWr(exp.winrate * 100) / 100 : null,
      percentileDamage: rb.available ? rb.percentile : null,
      band: rb.available ? rb.band : null,
      avgRow: avgRow.available ? avgRow : null,
    });
  });
  out.sort((a, b) => (b.percentileDamage || 0) - (a.percentileDamage || 0));
  return {
    available: out.length > 0,
    rows: out.slice(0, 20),
    note: 'Процентиль — приближение: BlitzKit публикует среднее и разброс, но не само распределение. Минимум 10 боёв на танке.',
  };
}
// ---------- Прогресс: один объект для вкладки «Прогресс» (п.65–83) ----------
function computeProgressView() {
  if (typeof P1Features === 'undefined') return null;
  const c = store.career || {};
  const career = {
    winrate: c.winrate,
    avgDamage: c.avgDamage,
    survival: c.survival,
    accuracy: c.hitRate,
    totalBattles: c.totalBattles,
    regularBattles: c.regularBattles,
    recordDamage: c.recordDamage,
    recordFrags: c.recordFrags,
    recordXp: c.recordXp,
    lastBattleTime: store.lastBattleTime || c.lastBattleTime,
  };
  const topTanks = bsWa(store.topTanks) ? store.topTanks : [];
  const masteryByTank = store.masteryByTank || {};
  const ses = typeof sessionStats === 'function' ? sessionStats() : null;
  const dyn = typeof computeDynamics === 'function' ? computeDynamics() : null;
  const periodKey =
    store.period === 'week'
      ? 'week'
      : store.period === 'month'
        ? 'month'
        : store.period === 'custom'
          ? 'custom'
          : store.period === 'today'
            ? 'today'
            : 'month';
  const period = dyn ? dyn[periodKey] : null;
  const hist = typeof historyChartData === 'function' ? historyChartData() : null;
  const sessionTanks = sessionTanksView && bsWa(sessionTanksView.rows) ? sessionTanksView.rows : [];
  const coachInput = { career, topTanks, masteryByTank, session: ses };
  let game = null;
  if (typeof GameFeatures !== 'undefined') {
    try {
      const playerTanks = {};
      const rows =
        vehiclesView && bsWa(vehiclesView.rows) && vehiclesView.rows.length
          ? vehiclesView.rows
          : topTanks;
      rows.forEach((t) => {
        if (t && t.tankId != null)
          playerTanks[bsWS(t.tankId)] = {
            battles: t.battles || 0,
            wins: t.wins || 0,
            damage: t.damageTotal != null ? t.damageTotal : t.damage || 0,
          };
      });
      let averagesByTank = null;
      if (averagesMem && averagesMem.tanks) {
        averagesByTank = {};
        bsWk(averagesMem.tanks).forEach((id) => {
          const avg = averagesMem.tanks[id];
          const exp = P1Features.expectedPerBattle(avg.mu);
          if (exp)
            averagesByTank[id] = {
              expDmg: exp.damage,
              expWr: exp.winrate,
              sigmaDmg: avg.sigma ? avg.sigma.damage_dealt : null,
              sigmaWr: avg.sigma ? avg.sigma.wins * 100 : null,
            };
        });
      }
      game = GameFeatures.computeGameFeatures({
        tankSnapshots: store.tankSnapshots || {},
        playerTanks,
        averagesByTank,
        replayBattles: [],
        accountId: store.account ? store.account.account_id : null,
        battleHistory: store.battleHistory || [],
        careerAvgDamage: career.avgDamage,
        topTanks,
        masteryByTank,
        journalDays: tankJournalDays(),
        sessionTanksToday: sessionTanks.length ? { rows: sessionTanks } : null,
        gameDayFn: (ms) => gameDay(ms),
        todayStr: gameDay(),
      });
    } catch (e) {
      game = null;
    }
  }
  return {
    evolution: P1Features.evolutionFromSnapshots(allSnapshots()),
    performance: P1Features.performanceScore(career),
    coach: P1Features.coachPlan(coachInput),
    milestones: P1Features.milestones({ career, topTanks, lastBattleTime: store.lastBattleTime }),
    masteryProgress: P1Features.masteryProgress(
      store.masterySnapshots || {},
      topTanks.reduce((o, t) => {
        if (t) o[bsWS(t.tankId)] = t.name;
        return o;
      }, {}),
    ),
    playlist: P1Features.dailyPlaylist({ career, topTanks, sessionTanks, todayStr: gameDay() }),
    consistency: P1Features.consistency(hist && hist.days ? hist.days : []),
    periodVsCareer: P1Features.periodVsCareer(period, career),
    wn8: computeWn8View(),
    percentile: computePercentileView(),
    game,
    meta:
      typeof TankSpecs !== 'undefined'
        ? P1Features.metaReport(TankSpecs)
        : { available: false, note: 'нет таблицы ТТХ' },
    periodKey,
  };
}

// ---------- Клан: средние, топ, сравнение кланов (п.66) ----------
let clanStatsInFlight = false;
async function fetchClanStats(clanId, region) {
  const id = bsWN(clanId);
  if (!bsWi(id)) return { ok: false, message: 'Неверный id клана.' };
  if (clanStatsInFlight)
    return {
      ok: false,
      reason: 'already-fetching',
      message: 'Обновление уже идёт — подождите секунду.',
    };
  const k = requireApiKey();
  if (!k.ok) return k;
  clanStatsInFlight = true;
  try {
    const mem = await clanMembers(id, region || store.settings.region || 'eu');
    if (!mem.ok) return mem;
    const ids = validWgIds(mem.members.map((m) => m.account_id));
    const careers = [];
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100);
      const body = await fetchJson(
        'https://' +
          apiHost(region || store.settings.region || 'eu') +
          '/wotb/account/info/?application_id=' +
          bsWu(k.key) +
          '&account_id=' +
          chunk.join(',') +
          '&fields=nickname,statistics.all.battles,statistics.all.wins,statistics.all.damage_dealt,statistics.all.survived_battles,statistics.all.shots,statistics.all.hits',
        15000,
      );
      const d = bsWp(body);
      if (d.status !== 'ok') throw new Error(wgApiErrorMessage(d, 'статистика участников клана'));
      bsWk(d.data || {}).forEach((aid) => {
        const info = d.data[aid];
        if (!info) return;
        const all = (info.statistics && info.statistics.all) || {};
        const b = all.battles || 0;
        careers.push({
          account_id: bsWN(aid),
          nickname: info.nickname,
          battles: b,
          wins: all.wins || 0,
          damage: all.damage_dealt || 0,
          winrate: b ? +((100 * (all.wins || 0)) / b).toFixed(2) : null,
          avgDamage: b ? bsWr((all.damage_dealt || 0) / b) : null,
          survival:
            b && all.survived_battles != null
              ? +((100 * all.survived_battles) / b).toFixed(2)
              : null,
          accuracy: all.shots ? +((100 * (all.hits || 0)) / all.shots).toFixed(2) : null,
        });
      });
    }
    const avg =
      typeof P1Features !== 'undefined' ? P1Features.clanAverages(careers) : { available: false };
    store.clanStats = {
      clanId: id,
      members: mem.members,
      careers,
      averages: avg,
      updatedAt: new Date().toISOString(),
    };
    saveStore();
    broadcast();
    return { ok: true, stats: store.clanStats };
  } catch (e) {
    return {
      ok: false,
      reason: 'api-error',
      message: 'Не удалось загрузить статистику клана: ' + (e.message || 'ошибка сети'),
    };
  } finally {
    clanStatsInFlight = false;
  }
}
async function fetchClanCompare(clanIdA, clanIdB, region) {
  const a = await fetchClanStats(clanIdA, region);
  if (!a.ok) return a;
  const b = await fetchClanStats(clanIdB, region);
  if (!b.ok) return b;
  if (typeof P1Features === 'undefined') return { ok: false, message: 'модуль P1 недоступен' };
  return {
    ok: true,
    compare: P1Features.clanCompare(a.stats.averages, b.stats.averages),
    a: a.stats,
    b: b.stats,
  };
}

// ---------- Полная коллекция медалей (п.265) ----------
let medalsInFlight = false;
async function fetchMedalsFull() {
  if (medalsInFlight)
    return {
      ok: false,
      reason: 'already-fetching',
      message: 'Обновление уже идёт — подождите секунду.',
    };
  const k = requireApiKey();
  if (!k.ok) return k;
  if (!store.account)
    return { ok: false, reason: 'no-account', message: 'Сначала выберите аккаунт.' };
  medalsInFlight = true;
  try {
    const [allBody, ownBody] = await Promise.all([
      fetchJson(
        'https://' +
          apiHost(store.account.region) +
          '/wotb/encyclopedia/achievements/?application_id=' +
          bsWu(k.key) +
          '&fields=achievement_id,name',
        15000,
      ),
      fetchJson(
        'https://' +
          apiHost(store.account.region) +
          '/wotb/account/achievements/?application_id=' +
          bsWu(k.key) +
          '&account_id=' +
          store.account.account_id,
        15000,
      ),
    ]);
    const all = bsWp(allBody);
    const own = bsWp(ownBody);
    if (all.status !== 'ok') throw new Error(wgApiErrorMessage(all, 'энциклопедия медалей'));
    if (own.status !== 'ok') throw new Error(wgApiErrorMessage(own, 'медали аккаунта'));
    const allList = bsWv(all.data || {}).map((a) => ({
      achievement_id: a.achievement_id,
      name: a.name,
    }));
    const ownedRaw =
      (own.data &&
        own.data[store.account.account_id] &&
        own.data[store.account.account_id].achievements) ||
      {};
    const owned = {};
    bsWk(ownedRaw).forEach((id) => {
      owned[bsWS(id)] = bsWN(ownedRaw[id]) || 0;
    });
    const coll =
      typeof P1Features !== 'undefined'
        ? P1Features.medalsCollection(allList, owned)
        : { available: false };
    store.medalsFull = { collection: coll, updatedAt: new Date().toISOString() };
    saveStore();
    broadcast();
    return { ok: true, medals: store.medalsFull };
  } catch (e) {
    return {
      ok: false,
      reason: 'api-error',
      message: 'Не удалось загрузить коллекцию медалей: ' + (e.message || 'ошибка сети'),
    };
  } finally {
    medalsInFlight = false;
  }
}

// ---------- Watchlist: друзья/клан (п.74) ----------
let watchlistView = null;
let watchlistInFlight = false;
function saveWatchlist(list) {
  if (typeof P1Features !== 'undefined') {
    const v = P1Features.watchlistValidate(list || []);
    if (!v.ok) return { ok: false, message: v.error };
  }
  store.watchlist = (bsWa(list) ? list : [])
    .slice(0, 10)
    .map((e) => ({
      account_id: bsWN(e.account_id),
      nickname: bsWS(e.nickname || ''),
      region: e.region || store.settings.region || 'eu',
    }))
    .filter((e) => Number.isSafeInteger(e.account_id) && e.account_id > 0 && e.nickname);
  saveStore();
  broadcast();
  return { ok: true, watchlist: store.watchlist };
}
async function fetchWatchlistStats() {
  const list = bsWa(store.watchlist) ? store.watchlist : [];
  if (!list.length) {
    watchlistView = { entries: [], updatedAt: null };
    return { ok: true, view: watchlistView };
  }
  if (watchlistInFlight)
    return {
      ok: false,
      reason: 'already-fetching',
      message: 'Обновление уже идёт — подождите секунду.',
    };
  const k = requireApiKey();
  if (!k.ok) return k;
  watchlistInFlight = true;
  try {
    const byRegion = {};
    list.forEach((e) => {
      (byRegion[e.region] = byRegion[e.region] || []).push(e.account_id);
    });
    bsWk(byRegion).forEach((region) => {
      byRegion[region] = validWgIds(byRegion[region]);
    });
    const entries = [];
    for (const region of bsWk(byRegion)) {
      const ids = byRegion[region];
      const body = await fetchJson(
        'https://' +
          apiHost(region) +
          '/wotb/account/info/?application_id=' +
          bsWu(k.key) +
          '&account_id=' +
          ids.join(',') +
          '&fields=nickname,statistics.all.battles,statistics.all.wins,statistics.all.damage_dealt',
        15000,
      );
      const d = bsWp(body);
      if (d.status !== 'ok') throw new Error(wgApiErrorMessage(d, 'статистика watchlist'));
      bsWk(d.data || {}).forEach((aid) => {
        const info = d.data[aid];
        if (!info) return;
        const all = (info.statistics && info.statistics.all) || {};
        const b = all.battles || 0;
        const base = list.find((e) => bsWS(e.account_id) === bsWS(aid)) || {};
        entries.push({
          account_id: bsWN(aid),
          nickname: info.nickname,
          region: base.region || region,
          battles: b,
          wins: all.wins || 0,
          winrate: b ? +((100 * (all.wins || 0)) / b).toFixed(2) : null,
          avgDamage: b ? bsWr((all.damage_dealt || 0) / b) : null,
        });
      });
    }
    watchlistView = {
      entries: typeof P1Features !== 'undefined' ? P1Features.watchlistSort(entries) : entries,
      updatedAt: new Date().toISOString(),
    };
    saveStore();
    broadcast();
    return { ok: true, view: watchlistView };
  } catch (e) {
    return {
      ok: false,
      reason: 'api-error',
      message: 'Не удалось загрузить watchlist: ' + (e.message || 'ошибка сети'),
    };
  } finally {
    watchlistInFlight = false;
  }
}

// ---------- Импорт/экспорт данных (п.89) ----------
function exportBundle() {
  if (typeof P1Features === 'undefined') return { ok: false, message: 'модуль P1 недоступен' };
  // Паритет с .exe: settingsBackup (секреты срежет P1) + настоящий replayFeed.
  const bundle = P1Features.buildExportBundle({
    appVersion: WEB_VERSION,
    account: store.account,
    career: store.career,
    settingsBackup: {
      kind: 'blitz-stats-settings-backup',
      version: 1,
      appVersion: WEB_VERSION,
      exportedAt: new Date().toISOString(),
      settings: store.settings,
      session: store.session || null,
      sessionBattles: store.sessionBattles || [],
      goals: store.goals || [],
      dailyGoals: store.dailyGoals || null,
      watchlist: store.watchlist || [],
      widgetLayout: { widgetView: store.widgetView || 'main', widgetPos: store.widgetPos || null },
    },
    topTanks: store.topTanks,
    battleHistory: store.battleHistory,
    snapshots: store.snapshots,
    tankSnapshots: store.tankSnapshots,
    masterySnapshots: store.masterySnapshots,
    goals: store.goals,
    dailyGoals: store.dailyGoals,
    watchlist: store.watchlist,
    playlist: null,
    replayFeed: store.replayFeed || [],
  });
  try {
    downloadFile(
      'blitz-stats-' + (store.account ? store.account.nickname : 'export') + '-bundle.json',
      bsWj(bundle, null, 2),
      'application/json;charset=utf-8',
    );
    return { ok: true };
  } catch (e) {
    return { ok: false, message: 'Не удалось сохранить файл: ' + (e.message || e) };
  }
}
// BL22/23: импорт настроек веба — whitelist по форме текущих настроек
// (паритет с .exe pm228): consent-переключатели файл не включает,
// секреты и неизвестные ключи не импортируются, типы проверяются.
function sanitizeImportedSettings(input, current) {
  const consent = [
    'betaChannel',
    'betaChannelChoice',
    'autostart',
    'autostartPath',
    'autostartExplicitOffAt',
    'errorReporting',
    'analyticsOptIn',
    'crashDumpConsent',
    'gpuSafeMode',
    'autoDetectGame',
    'autoSessionOnGameLaunch',
    'ocrResultPopup',
    'replayWatch',
    'discordEnabled',
    'speechEnabled',
    'aiEnabled',
    'ollama',
    'widgetClickThrough',
    'widgetContentProtection',
    'onboardingDone',
    'tourDone',
  ];
  const src = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const cur = current && typeof current === 'object' ? current : {};
  const out = Object.assign({}, cur);
  const secretRe =
    /(api_?key|ai_?key|gemini_?key|deepseek|openrouter|application_?id|token|password|passwd|secret|license|licence|hwid|cookie|session|bearer|jwt|authorization|credential|auth)/i; // IA03-230 + KX29-230: mySessionId/userAuth/myBearer в глубине
  // KX-230 allowlist: author/tokenCount/hotkey/keyboard/keybind/monkey
  // импортируются; настоящие секреты с префиксом по-прежнему режутся.
  const isSecretKey = (k) =>
    !/^(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey)$/i.test(k) &&
    secretRe.test(k);
  for (const k of Object.keys(src)) {
    if (consent.includes(k) || isSecretKey(k)) continue;
    if (!Object.hasOwn(cur, k)) continue; // whitelist
    const v = src[k];
    const cv = cur[k];
    if (typeof cv === 'boolean') {
      if (typeof v === 'boolean') out[k] = v;
    } else if (typeof cv === 'number') {
      if (typeof v === 'number' && isFinite(v)) out[k] = v;
    } else if (typeof cv === 'string') {
      if (typeof v === 'string' && v.length <= 500) out[k] = v;
    } else if (Array.isArray(cv)) {
      if (Array.isArray(v) && v.length <= 200) out[k] = v;
    } else if (cv && typeof cv === 'object') {
      if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = v;
    } else if (cv == null) {
      if (v == null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')
        out[k] = v;
    }
  }
  // CZW25: диапазоны/перечисления как в sanitizeStore; ник и регион
  // чужого файла не импортируются; секрет в глубине массива/объекта
  // отбрасывает всё поле.
  const hasSecretDeep = (v, depth) => {
    if (!v || typeof v !== 'object') return false;
    // IA04-230: секрет глубже 4 уровней тоже секрет; сверх глубины —
    // поле отбрасываем целиком, а не пропускаем непроверенное.
    if (depth > 32) return true;
    return Object.keys(v).some((k) => isSecretKey(k) || hasSecretDeep(v[k], depth + 1));
  };
  for (const k of Object.keys(out)) {
    if (k !== 'apiKey' && k !== 'aiKey' && k !== 'geminiKey' && hasSecretDeep(out[k], 0))
      out[k] = cur[k];
  }
  if (typeof cur.nickname === 'string') out.nickname = cur.nickname;
  if (!['eu', 'na', 'asia'].includes(out.region))
    out.region = ['eu', 'na', 'asia'].includes(cur.region) ? cur.region : 'eu';
  const clamp = (k, lo, hi) => {
    if (typeof out[k] === 'number' && isFinite(out[k])) out[k] = Math.max(lo, Math.min(hi, out[k]));
    else if (cur[k] != null) out[k] = cur[k];
  };
  clamp('widgetOpacity', 0, 1);
  clamp('widgetStatsOpacity', 0, 1);
  clamp('widgetScale', 0.5, 2);
  clamp('soundVolume', 0, 100);
  if (!INTERVAL_OPTIONS.includes(out.refreshIntervalMs))
    out.refreshIntervalMs = INTERVAL_OPTIONS.includes(cur.refreshIntervalMs)
      ? cur.refreshIntervalMs
      : 60000;
  if (out.theme != null && !['battle', 'metal', 'sunset', 'classic'].includes(out.theme))
    out.theme = cur.theme || 'battle';
  if (out.accent != null && !['orange', 'blue', 'green', 'purple', 'red'].includes(out.accent))
    out.accent = cur.accent || 'orange';
  if (out.uiStyle != null && !['classic', 'rounded', 'strict'].includes(out.uiStyle))
    out.uiStyle = cur.uiStyle || 'classic';
  if (out.widgetSize != null && !['compact', 'medium', 'wide'].includes(out.widgetSize))
    out.widgetSize = cur.widgetSize || 'medium';
  if (out.colorScheme != null && !['dark', 'light'].includes(out.colorScheme))
    out.colorScheme = cur.colorScheme || 'dark';
  if (Array.isArray(out.recentNicknames)) {
    out.recentNicknames = [
      ...new Set(
        out.recentNicknames
          .filter((x) => typeof x === 'string' && x.trim() && x.trim().length <= 24) // IA05-230: лимит ника
          .map((x) => x.trim()),
      ),
    ].slice(0, 5);
  }
  return out;
}
function importStats(text) {
  if (typeof P1Features === 'undefined') return { ok: false, message: 'модуль P1 недоступен' };
  let doc;
  try {
    doc = P1Features.parseJsonBom(String(text || '')); // DY09/DY10: дубли ключей + UTF-16/BOM
  } catch (e) {
    return { ok: false, message: 'Файл — не JSON. Выберите файл экспорта Blitz Stats (.json).' };
  }
  const v = P1Features.validateImportBundle(doc);
  if (!v.ok) return { ok: false, message: v.error };
  if (
    v.account &&
    store.account &&
    String(v.account.account_id) !== String(store.account.account_id)
  )
    return {
      ok: false,
      message:
        'Файл экспорта — другого аккаунта (' +
        v.account.nickname +
        '). Импорт чужого аккаунта запрещён, чтобы не смешать статистику.',
    };
  const d = v.data;
  store.career = d.career || null; // BL06: career:null очищает старую карьеру
  store.replayFeed = Array.isArray(d.replayFeed) ? d.replayFeed : [];
  // Пустые коллекции в файле очищают старые (round-trip), не воскрешают.
  store.topTanks = Array.isArray(d.topTanks) ? d.topTanks.filter((r) => isPlainObj(r)) : [];
  store.battleHistory = Array.isArray(d.battleHistory) ? d.battleHistory : [];
  // CZW26: снимок из файла не откатывает локальный за ту же дату —
  // побеждает больший счётчик боёв (при равенстве — локальный).
  if (d.snapshots && typeof d.snapshots === 'object') {
    // IA08-230: некалендарная дата и null-запись — не снимок.
    const validSnapDate = (date) => {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
      if (!m) return false;
      const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
      return (
        dt.getUTCFullYear() === +m[1] &&
        dt.getUTCMonth() === +m[2] - 1 &&
        dt.getUTCDate() === +m[3] &&
        date <= new Date(Date.now() + 864e5).toISOString().slice(0, 10)
      );
    };
    const merged = {};
    for (const [date, snap] of Object.entries(store.snapshots || {})) {
      if (validSnapDate(date) && isPlainObj(snap)) merged[date] = snap;
    }
    for (const [date, snap] of Object.entries(d.snapshots)) {
      if (!validSnapDate(date) || !isPlainObj(snap)) continue;
      const local = merged[date];
      const lb = local && typeof local.battles === 'number' ? local.battles : -1;
      const ib = typeof snap.battles === 'number' ? snap.battles : -1;
      if (!local || ib > lb) merged[date] = snap;
    }
    store.snapshots = merged;
  }
  store.tankSnapshots = isPlainObj(d.tankSnapshots) ? d.tankSnapshots : {};
  store.masterySnapshots = isPlainObj(d.masterySnapshots) ? d.masterySnapshots : {};
  store.goals = Array.isArray(d.goals) ? d.goals : [];
  store.dailyGoals = isPlainObj(d.dailyGoals)
    ? {
        targetBattles:
          typeof d.dailyGoals.targetBattles === 'number' &&
          Number.isSafeInteger(d.dailyGoals.targetBattles) &&
          d.dailyGoals.targetBattles >= 0
            ? d.dailyGoals.targetBattles
            : 0,
        targetWinrate:
          typeof d.dailyGoals.targetWinrate === 'number' && isFinite(d.dailyGoals.targetWinrate)
            ? Math.max(0, Math.min(100, d.dailyGoals.targetWinrate))
            : 0,
      }
    : { targetBattles: 0, targetWinrate: 0 };
  store.watchlist = Array.isArray(d.watchlist) ? d.watchlist : [];
  if (d.settingsBackup && d.settingsBackup.settings) {
    // BL22/23: whitelist-санитайзер, consent файл не включает.
    store.settings = sanitizeImportedSettings(d.settingsBackup.settings, store.settings);
    if (d.settingsBackup.session && typeof d.settingsBackup.session === 'object') {
      const ss = d.settingsBackup.session;
      const cnt = (v) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0);
      const battles = cnt(ss.battles);
      const baseBattles = cnt(ss.baseBattles);
      const startedMs = typeof ss.startedAt === 'string' ? new Date(ss.startedAt).getTime() : NaN;
      store.session = {
        // IA09-230: старт сессии из будущего — не факт.
        startedAt:
          !isNaN(startedMs) && startedMs <= Date.now() + 864e5
            ? ss.startedAt
            : new Date().toISOString(),
        baseBattles,
        // IA07-230: счётчики физически согласованы.
        baseDamage: Math.min(cnt(ss.baseDamage), 25000 * baseBattles),
        baseWins: Math.min(cnt(ss.baseWins), baseBattles),
        battles,
        wins: Math.min(cnt(ss.wins), battles),
        damage: Math.min(cnt(ss.damage), 20000 * battles),
      };
    }
    if (Array.isArray(d.settingsBackup.sessionBattles)) {
      store.sessionBattles = d.settingsBackup.sessionBattles
        .filter((x) => isPlainObj(x))
        .map((x) => ({
          at: typeof x.at === 'string' && Date.parse(x.at) <= Date.now() + 864e5 ? x.at : null,
          damage:
            typeof x.damage === 'number' && isFinite(x.damage)
              ? Math.max(0, Math.min(20000, Math.round(x.damage)))
              : 0,
          win: x.win === true,
          tank: typeof x.tank === 'string' ? x.tank.slice(0, 60) : '',
        }));
    }
    // LG03: профили/миграция автовида из бэкапа — теми же модулями, что desktop.
    if (typeof BlitzWidgetLayout !== 'undefined' && BlitzWidgetLayout.normalizeProfiles) {
      if (Array.isArray(store.settings.widgetProfiles))
        store.settings.widgetProfiles = BlitzWidgetLayout.normalizeProfiles(
          store.settings.widgetProfiles,
        );
    }
    if (typeof BlitzWidgetReliability !== 'undefined' && BlitzWidgetReliability.migrateAutoPhase) {
      store.settings = BlitzWidgetReliability.migrateAutoPhase(store.settings).settings;
    }
    const wl = d.settingsBackup.widgetLayout;
    const knownViews =
      typeof BlitzWidgetLayout !== 'undefined' && BlitzWidgetLayout.VIEWS
        ? BlitzWidgetLayout.VIEWS
        : ['main', 'session', 'career', 'mini', 'tanks', 'pre', 'post'];
    if (wl && knownViews.includes(wl.widgetView)) store.widgetView = wl.widgetView;
    if (wl && wl.widgetPos === null) store.widgetPos = null;
    else if (wl && wl.widgetPos && isFinite(wl.widgetPos.x) && isFinite(wl.widgetPos.y))
      store.widgetPos = { x: Math.round(wl.widgetPos.x), y: Math.round(wl.widgetPos.y) };
  }
  if (v.account && !store.account) store.account = v.account;
  saveStore();
  broadcast();
  return { ok: true, account: v.account, battles: store.battleHistory.length };
}

// ---------- AI-коуч (п.68): Ollama (если включена) → Gemini → DeepSeek →
// Pollinations → шлюз → локально ----------
// EB10-230: включённая локальная Ollama (http://localhost:11434, модель
// qwen3:4b или любая другая) пробуется первой — промпт не уходит в облако.
// Gemini — основной облачный (бесплатный ключ из Google AI Studio,
// вводится в настройках; без ключа — следующий в цепочке).
// Pollinations — бесплатный, без ключа.
async function askGemini(prompt, key) {
  if (store.settings.aiEnabled === false || !aiConsentOk()) return null; // EB05: recheck согласия перед сетью
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 25000);
  try {
    // ПВЕБ-КЛЮЧ230: ключ Gemini — в заголовке x-goog-api-key, не в URL
    // (URL попадает в логи прокси/историю/Referer).
    const res = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent',
      {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: bsWj({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { maxOutputTokens: 600 },
        }),
      },
    );
    if (!res.ok) return null;
    const d = await res.json(); // ПАИК230: таймаут покрывает и тело
    const text =
      d &&
      d.candidates &&
      d.candidates[0] &&
      d.candidates[0].content &&
      d.candidates[0].content.parts &&
      d.candidates[0].content.parts[0] &&
      d.candidates[0].content.parts[0].text;
    return text ? bsWS(text).trim() : null;
  } catch (e) {
    return null;
  } finally {
    clearTimeout(t);
  }
}
async function askOllama(prompt) {
  if (store.settings.aiEnabled === false || !aiConsentOk()) return null; // EB05: recheck согласия перед сетью
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 60000);
  try {
    const res = await fetch('http://localhost:11434/api/generate', {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json' },
      body: bsWj({
        model: 'qwen3:4b',
        prompt,
        stream: false,
        options: { num_predict: 600 },
      }),
    });
    if (!res.ok) return null;
    const d = await res.json();
    const text = d && d.response;
    return text ? bsWS(text).trim() : null;
  } catch (e) {
    return null;
  } finally {
    clearTimeout(t);
  }
}
async function askOnlineAiCoach(prompt) {
  if (store.settings.aiEnabled === false || !aiConsentOk()) return null;
  // EB10-230: включённая локальная Ollama — первой: промпт не уходит в
  // облако, если локальный ИИ ответил; облако (Gemini → DeepSeek →
  // Pollinations → Workers AI) — fallback. EB05-230: согласие
  // перепроверяется между провайдерами, не только на входе цепочки.
  // След попыток — для честной подписи локального fallback.
  const attempts = [];
  if (store.settings.ollama) {
    const t0 = await askOllama(prompt);
    if (t0) return { text: t0, via: 'ollama', attempts };
    attempts.push('Ollama: не ответила');
  } else attempts.push('Ollama: выключена');
  if (store.settings.aiEnabled === false || !aiConsentOk())
    return { text: null, via: null, attempts };
  const gk = (store.settings.geminiKey || '').trim();
  if (gk) {
    const t = await askGemini(prompt, gk);
    if (t) return { text: t, via: 'gemini', attempts };
    attempts.push('Gemini: не ответил');
  } else attempts.push('Gemini: нет ключа');
  const dk = (store.settings.aiKey || '').trim();
  if (dk) {
    const t = await askDeepSeek(prompt, dk);
    if (t) return { text: t, via: 'deepseek', attempts };
    attempts.push('DeepSeek: не ответил');
  } else attempts.push('DeepSeek: нет ключа');
  const t2 = await askPollinations(prompt);
  if (t2) return { text: t2, via: 'pollinations', attempts };
  attempts.push('Pollinations: не ответил/лимит');
  const gw = await askGatewayWeb(prompt, 'T3');
  if (gw) return { text: gw, via: 'gateway', attempts };
  attempts.push('Workers AI (шлюз): не ответил');
  return { text: null, via: null, attempts };
}
async function getAiCoach(force) {
  if (typeof P1Features === 'undefined') return { ok: false, message: 'модуль P1 недоступен' };
  const c = store.career || {};
  const plan = P1Features.coachPlan({
    career: {
      winrate: c.winrate,
      avgDamage: c.avgDamage,
      survival: c.survival,
      accuracy: c.hitRate,
    },
    topTanks: store.topTanks || [],
    masteryByTank: store.masteryByTank || {},
    session: typeof sessionStats === 'function' ? sessionStats() : null,
  });
  const careerSig =
    (store.account ? bsWS(store.account.account_id || '') : '') +
    ':' +
    (c.regularBattles || c.totalBattles || 0) +
    ':' +
    (c.damageDealt || 0);
  if (
    !force &&
    store.aiCoach &&
    bsWd() - new Date(store.aiCoach.at).getTime() < 5 * 60 * 1000 &&
    store.aiCoach.careerSig === careerSig
  )
    return {
      ok: true,
      plan,
      ai: store.aiCoach.ai || null,
      provider: store.aiCoach.provider || 'Локальный план (без ИИ)',
    };
  const prompt = P1Features.coachPrompt({
    career: {
      winrate: c.winrate,
      avgDamage: c.avgDamage,
      survival: c.survival,
      accuracy: c.hitRate,
      totalBattles: c.totalBattles,
    },
    topTanks: store.topTanks || [],
    masteryByTank: store.masteryByTank || {},
    session: typeof sessionStats === 'function' ? sessionStats() : null,
  });
  const online = await askOnlineAiCoach(prompt);
  const aiClean = online && online.text ? cleanAiText(online.text) : null;
  const ai = aiClean && validateAiText(aiClean, prompt) ? aiClean : null;
  const provider = ai
    ? online.via === 'gemini'
      ? 'Gemini (свой бесплатный ключ)'
      : online.via === 'deepseek'
        ? 'DeepSeek (свой ключ)'
        : online.via === 'gateway'
          ? 'Облачный ИИ (бесплатно, без ключа)'
          : online.via === 'pollinations'
            ? 'Pollinations (бесплатно, без ключа)'
            : 'Ollama (локально)'
    : store.settings.aiEnabled !== true
      ? 'Локальный план (ИИ выключен)'
      : 'Локальный план (онлайн-ИИ недоступен: ' +
        ((online && online.attempts && online.attempts.join('; ')) || 'нет ответа') +
        ')'; // ИИ-МАКС230: причина названа
  store.aiCoach = { plan, ai, provider, careerSig, at: new Date().toISOString() };
  saveStore();
  broadcast();
  return { ok: true, plan, ai, provider };
}

// ---------- Серверные снимки статистики (2.1.10.18) ----------
// Wargaming API отдаёт только статистику за всё время, поэтому периоды
// 7/30/90 дней считаются по снимкам. Раньше снимки жили только в этом
// браузере (localStorage) — не заходил на сайт, данных за период нет,
// везде «—». Теперь раз в сутки GitHub Actions опрашивает API и пишет
// снимок в публичный канал (Atomscar/blitz-stats-releases, папка
// snapshots/ — только публичная статистика, без ключей). Сайт подтягивает
// серверные снимки и смешивает со своими локальными (локальный свежее —
// он главнее за ту же дату). Нет серверных снимков (404/нет сети) —
// честно считаются только локальные, цифры не выдумываются.
// Настройка — в папке server-snapshots/ (скрипт + workflow + README);
// для работы нужен секрет WG_APPLICATION_ID в репозитории канала.
const SERVER_SNAPS_FETCH_MIN_MS = 60 * 60 * 1000; // не чаще раза в час
const SERVER_SNAPS_FAIL_BACKOFF_MS = 60 * 1000; // 2.1.11.3: после неудачи — не чаще раза в минуту
let serverSnapsFetching = false;
let lastServerSnapsFailAt = 0; // 2.1.11.3: метка неудачной загрузки снимка — без неё каждый getState() (а значит, каждый ре-рендер) повторял запрос к каналу при 404/битом файле
// Все снимки: локальные + серверные (локальный за ту же дату главнее).
function allSnapshots() {
  const local = store.snapshots || {};
  // AL39: серверные снимки чужого аккаунта не показываются новому.
  const myId = store.account && store.account.account_id;
  const srvOk =
    store.serverSnapshots && myId && bsWS(store.serverSnapshots.accountId) === bsWS(myId);
  const srv = srvOk ? store.serverSnapshots.snapshots || {} : {};
  // CZW31: нет модуля (404/старый кэш) — локальные снимки, не мёртвая страница.
  if (
    typeof ServerSnapshots === 'undefined' ||
    !ServerSnapshots ||
    typeof ServerSnapshots.mergeSnapshots !== 'function'
  )
    return Object.assign({}, local);
  try {
    return ServerSnapshots.mergeSnapshots(local, srv);
  } catch (e) {
    return Object.assign({}, local);
  }
}
// Фоновая загрузка серверных снимков для текущего аккаунта: не чаще
// раза в час, ошибки молча (остаёмся на локальных), после успеха —
// перерисовка с новыми периодами. Ключ тут не нужен и не используется.
async function maybeFetchServerSnapshots() {
  const acc = store.account;
  if (!acc || !acc.account_id || typeof ServerSnapshots === 'undefined') return;
  const now = bsWd();
  if (serverSnapsFetching) return;
  if (
    store.lastServerSnapsFetchAt &&
    now - store.lastServerSnapsFetchAt < SERVER_SNAPS_FETCH_MIN_MS
  )
    return;
  if (now - lastServerSnapsFailAt < SERVER_SNAPS_FAIL_BACKOFF_MS) return; // 2.1.11.3: неудача — не дёргать канал на каждый getState(); снимок обновляется раз в сутки, минута ничего не решает
  serverSnapsFetching = true;
  try {
    // 2.1.11.3: тот же файл, что у fetchServerFile (loadKeyless/
    // refreshKeyless) — общий in-flight запрос, а не свой fetch.
    const raw = await fetchServerFile(acc.account_id);
    const norm = raw ? ServerSnapshots.normalizeServerFile(raw) : null;
    if (norm && bsWS(norm.accountId) === bsWS(acc.account_id)) {
      store.serverSnapshots = {
        accountId: acc.account_id,
        fetchedAt: new Date().toISOString(),
        snapshots: norm.snapshots,
      };
      store.lastServerSnapsFetchAt = now;
      saveStore();
      broadcast();
    } else {
      lastServerSnapsFailAt = bsWd();
    }
  } catch (e) {
    lastServerSnapsFailAt = bsWd(); /* нет серверных снимков — остаёмся на локальных */
  } finally {
    serverSnapsFetching = false;
  }
}
// ---------- Просмотр без ключа (2.1.10.18) ----------
// Пользователь: «Сделай как и было — просмотр без API». Раньше сайт
// требовал ключ Wargaming API в каждом запросе, а сохранённый ключ
// оказался неверным/отозванным — сайт висел с ошибкой «Ключ Wargaming
// API неверный или отозван», и статистику было не посмотреть вообще.
// Теперь статистика основного аккаунта доступна БЕЗ ключа — из
// серверного снимка snapshots/<account_id>.json в публичном канале
// (Atomscar/blitz-stats-releases, raw.githubusercontent.com): раз в
// сутки GitHub Actions опрашивает WG API и обновляет файл. Живой API
// с ключом остаётся для тех, у кого ключ есть: живые данные, топ
// танков, награды, техника, поиск других игроков — всё как раньше.
// Честно: данные из снимка — на дату снимка (не живые), сайт всегда
// показывает эту дату («Данные на 08.12.2026»). Нет снимка для
// аккаунта — без ключа никак, цифры не выдумываются.
// Основной аккаунт — единственный, у кого есть снимок (он в
// snapshots/accounts.json канала); другие аккаунты получат снимок,
// когда их добавят туда же.
const KEYLESS_ACCOUNT_ID = 596244581;
const KEYLESS_NICKNAME = 'KoJlu6pu_B_qpoKyce_';
function keylessSnapshotDateLabel(d) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || ''));
  return m ? m[3] + '.' + m[2] + '.' + m[1] : d || '—';
}
// 2.1.11.3: один in-flight запрос на аккаунт — loadKeylessAccount,
// refreshKeyless и maybeFetchServerSnapshots тянут один и тот же файл
// snapshots/<id>.json; параллельные вызовы ждут общий промис, а не
// делают каждый свой fetch. Неудача ставит метку lastServerSnapsFailAt —
// фоновая загрузка не повторяет запрос на каждый getState().
let serverFileInFlight = null; // { accountId, promise }
async function fetchServerFile(accountId) {
  if (typeof ServerSnapshots === 'undefined') return null;
  if (accountId == null || String(accountId) === 'undefined') return null; // без id нечего запрашивать
  if (serverFileInFlight && String(serverFileInFlight.accountId) === String(accountId))
    return serverFileInFlight.promise;
  const url = ServerSnapshots.urlFor(accountId);
  if (!url) return null; // IA25-230: битый id — без fetch(null)
  const promise = (async () => {
    try {
      const text = await fetchJson(url, 10000);
      const raw = JSON.parse(text);
      if (!raw || typeof raw !== 'object') return null;
      return raw;
    } catch (e) {
      return null;
    } // 404/нет сети — снимка нет, честно null
  })();
  serverFileInFlight = { accountId: String(accountId), promise };
  promise.finally(() => {
    if (serverFileInFlight && serverFileInFlight.promise === promise) serverFileInFlight = null;
  });
  const raw = await promise;
  if (!raw) lastServerSnapsFailAt = Date.now();
  return raw;
}
function isInvalidKeyError(d) {
  const e = (d && d.error) || {};
  const msg = String(e.message || '');
  const code = e.code != null ? String(e.code) : '';
  const field = String(e.field || '');
  return msg === 'INVALID_APPLICATION_ID' || (code === '407' && field === 'application_id');
}
// Проверяет блок career из файла снимков; мусор — null.
function validateServerCareer(c, accountId) {
  // AL37: тот же strict cleanCareer, что в server-snapshots.js, а не
  // Number()-коэрсия строк и ratedWins>ratedBattles мимо проверки.
  if (typeof ServerSnapshots === 'undefined' || !ServerSnapshots.cleanCareer) return null;
  const clean = ServerSnapshots.cleanCareer(c, accountId);
  if (!clean || !(clean.regularBattles > 0) || clean.wins == null || !clean.date) return null;
  return clean;
}
// Карьера из файла серверных снимков: сначала блок career (полная
// карьера: обычные + рейтинг + турниры + рекорды за бой), иначе —
// из последнего снимка по дням (только обычные бои, рейтинг «—»).
// Проценты и средние пересчитываются из счётчиков тем же округлением,
// что и buildCareer(), поэтому цифры совпадают со скриншотами.
function buildCareerFromServerFile(raw, accountId) {
  if (!raw || typeof raw !== 'object') return null;
  // AL37: файл чужого аккаунта не принимается как свой.
  const fileAccountId = raw.account_id != null ? raw.account_id : raw.accountId;
  if (fileAccountId == null || String(fileAccountId) !== String(accountId)) return null;
  const c = validateServerCareer(raw.career, accountId);
  if (c) {
    const b = Number(c.regularBattles),
      w = Number(c.wins);
    const dmg = c.damageDealt != null ? Number(c.damageDealt) : null; // IA24-230
    const survived = c.survived != null ? Number(c.survived) : null;
    const deaths = survived != null ? Math.max(0, b - survived) : null;
    const frags = c.frags != null ? Number(c.frags) : null;
    const dmgRecv = c.damageReceived != null ? Number(c.damageReceived) : null;
    const hits = c.hits != null ? Number(c.hits) : null;
    const shots = c.shots != null ? Number(c.shots) : null;
    const xp = c.xp != null ? Number(c.xp) : null;
    const spotted = c.spotted != null ? Number(c.spotted) : null;
    const rb = Number(c.ratedBattles) || 0,
      rw = Number(c.ratedWins) || 0,
      rdmg = Number(c.ratedDamageDealt) || 0;
    // 2.1.10.23: турниры — API их не публикует; в снимке 0 означает
    // «нет данных», а не «0 боёв». Честное значение — только если снимок
    // даёт положительное число, иначе null («не публикуется API»).
    const tbRaw = Number(c.tournamentBattles);
    const tb = isFinite(tbRaw) && tbRaw > 0 ? tbRaw : null;
    return {
      nickname:
        typeof ServerSnapshots !== 'undefined' && ServerSnapshots.cleanLabel
          ? ServerSnapshots.cleanLabel(raw.nickname, 64)
          : null,
      accountId: Number(accountId),
      totalBattles: b + rb + (tb || 0),
      regularBattles: b,
      ratedBattles: rb,
      ratedWins: rw,
      ratedWinrate: rb ? +((100 * rw) / rb).toFixed(2) : null,
      ratedAvgDamage: rb && rdmg ? Math.round(rdmg / rb) : null,
      ratedLosses: 0,
      ratedDamageDealt: rdmg,
      ratedMmRating: null,
      ratedLeague: null,
      tournamentBattles: tb,
      wins: w,
      losses: c.losses != null ? Number(c.losses) : null, // IA24-230: нет счётчика — null, не 0
      winrate: b ? +((100 * w) / b).toFixed(2) : null,
      avgDamage: b && dmg != null ? Math.round(dmg / b) : null,
      avgXp: xp != null && b ? Math.round(xp / b) : null,
      battleTime: null,
      avgBattleTime: null,
      updatedAt:
        raw.updated_at && Date.parse(raw.updated_at) <= Date.now() + 864e5
          ? Date.parse(raw.updated_at)
          : null,
      hitRate: shots ? +((100 * (hits || 0)) / shots).toFixed(2) : null,
      survival: survived != null && b ? +((100 * survived) / b).toFixed(2) : null,
      avgSpotted: spotted != null && b ? +(spotted / b).toFixed(2) : null,
      damageDealt: dmg,
      damageReceived: dmgRecv,
      damageRatio: dmg != null && dmgRecv ? +(dmg / dmgRecv).toFixed(2) : null,
      destructionRatio: frags != null && deaths ? +(frags / deaths).toFixed(2) : null,
      frags: frags,
      deaths: deaths,
      survived: survived,
      hits: hits,
      shots: shots,
      xp: xp,
      fragsPerBattle: frags != null && b ? +(frags / b).toFixed(2) : null,
      recordDamage: c.recordDamage != null ? Number(c.recordDamage) : null,
      recordFrags: c.recordFrags != null ? Number(c.recordFrags) : null,
      recordXp: c.recordXp != null ? Number(c.recordXp) : null,
      wins365: null,
      battles365: null,
      winrate365: null,
      keyless: true,
      snapshotDate: c.date,
      sourceLabel:
        'Снимок от ' + keylessSnapshotDateLabel(c.date) + ' · без ключа — обновляется раз в сутки',
    };
  }
  const norm =
    typeof ServerSnapshots !== 'undefined' ? ServerSnapshots.normalizeServerFile(raw) : null;
  if (!norm) return null;
  const dates = Object.keys(norm.snapshots).sort();
  if (!dates.length) return null;
  const lastDate = dates[dates.length - 1];
  const e = norm.snapshots[lastDate];
  const b2 = e.battles || 0,
    w2 = e.wins || 0,
    dmg2 = e.damage || 0;
  const surv2 = e.survived != null ? e.survived : null;
  const deaths2 = surv2 != null ? Math.max(0, b2 - surv2) : null;
  const frags2 = e.frags != null ? e.frags : null;
  return {
    nickname: norm.nickname || null,
    accountId: Number(accountId),
    totalBattles: b2,
    regularBattles: b2,
    ratedBattles: 0,
    ratedWins: 0,
    ratedWinrate: null,
    ratedAvgDamage: null,
    ratedLosses: 0,
    ratedDamageDealt: 0,
    ratedMmRating: null,
    ratedLeague: null,
    tournamentBattles: null, // 2.1.10.23: снимок по дням турниров не знает — честное null, не 0
    wins: w2,
    losses: null, // IA24-230
    winrate: b2 ? +((100 * w2) / b2).toFixed(2) : null,
    avgDamage: b2 ? Math.round(dmg2 / b2) : null,
    avgXp: e.xp != null && b2 ? Math.round(e.xp / b2) : null,
    battleTime: null,
    avgBattleTime: null,
    updatedAt: norm.updatedAt ? Date.parse(norm.updatedAt) : null,
    hitRate: e.shots ? +((100 * (e.hits || 0)) / e.shots).toFixed(2) : null,
    survival: surv2 != null && b2 ? +((100 * surv2) / b2).toFixed(2) : null,
    avgSpotted: null,
    damageDealt: dmg2,
    damageReceived: null,
    damageRatio: null,
    destructionRatio: frags2 != null && deaths2 ? +(frags2 / deaths2).toFixed(2) : null,
    frags: frags2,
    deaths: deaths2,
    survived: surv2,
    hits: e.hits != null ? e.hits : null,
    shots: e.shots != null ? e.shots : null,
    xp: e.xp != null ? e.xp : null,
    fragsPerBattle: frags2 != null && b2 ? +(frags2 / b2).toFixed(2) : null,
    recordDamage: null,
    recordFrags: null,
    recordXp: null,
    wins365: null,
    battles365: null,
    winrate365: null,
    keyless: true,
    snapshotDate: lastDate,
    sourceLabel:
      'Снимок от ' + keylessSnapshotDateLabel(lastDate) + ' · без ключа — обновляется раз в сутки',
  };
}
// Загрузить аккаунт из серверного снимка — без ключа API. Те же шаги,
// что в selectAccount, но без запросов к Wargaming (топ танков и
// награды без ключа недоступны — они честно остаются пустыми).
async function loadKeylessAccount(accountId, nickname, region, genOpt) {
  // 2.1.11.3 RACE: поколение — как у fetchTopTanks: вызывающий может
  // передать своё (selectAccount), иначе берётся новое. Устаревшая
  // загрузка снимка не пишет карьеру поверх уже выбранного аккаунта.
  const gen = genOpt != null ? genOpt : ++accountGen;
  // 2.1.10.18 (баг, найден тестами): вызов без id давал
  // snapshots/undefined.json → 404 на живом сайте, и кнопка «Смотреть без
  // ключа» не работала вообще. Без id — всегда основной аккаунт.
  accountId = bsWN(accountId) || KEYLESS_ACCOUNT_ID;
  nickname = nickname || KEYLESS_NICKNAME;
  region = region || 'eu';
  const raw = await fetchServerFile(accountId);
  if (gen !== accountGen) return { ok: true, stale: true }; // 2.1.11.3 RACE: пока ждали снимок, выбрали другой аккаунт
  if (!raw)
    return {
      ok: false,
      reason: 'no-snapshot',
      message:
        'Для этого аккаунта нет серверного снимка — статистика без ключа недоступна. Введите ключ Wargaming API, чтобы загрузить живые данные.',
    };
  const career = buildCareerFromServerFile(raw, accountId);
  if (!career)
    return {
      ok: false,
      reason: 'no-snapshot',
      message:
        'Серверный снимок для этого аккаунта повреждён — статистика без ключа недоступна. Введите ключ Wargaming API.',
    };
  const acc = {
    account_id: bsWN(accountId),
    nickname: career.nickname || nickname || '',
    region: region || raw.region || 'eu',
  };
  store.account = acc;
  store.duo = null;
  duoView = null;
  achievementsView = null;
  achievementsError = null;
  store.achievements = null;
  store.period = 'all';
  store.mode = 'regular';
  store.settings.region = acc.region;
  store.settings.nickname = acc.nickname;
  store.settings.accountId = acc.account_id;
  recordRecentNickname(acc.nickname);
  store.career = career;
  store.dailyBase = {
    date: gameDay(),
    accountId: acc.account_id,
    battles: career.regularBattles || 0,
    wins: career.wins || 0,
    damage: career.damageDealt || 0,
    survived: career.survived || 0,
    hits: career.hits || 0,
    shots: career.shots || 0,
    xp: career.xp || 0,
    frags: career.frags || 0,
  };
  store.session = {
    startedAt: new Date().toISOString(),
    baseBattles: career.regularBattles,
    baseDamage: career.damageDealt != null ? career.damageDealt : 0,
    baseWins: career.wins,
    battles: 0,
    damage: 0,
    wins: 0,
  };
  store.sessionBattles = [];
  store.battleHistory = [];
  store.lastBattle = null;
  store.maxBattleDamage = career.recordDamage || 0;
  store.maxBattleFrags = career.recordFrags || 0;
  store.maxBattleXp = career.recordXp || 0; // 2.1.10.23: рекорды из снимка — в store, как у живого режима
  store.lastFetchAt = new Date().toISOString();
  lastApiFetch = bsWd();
  store.topTanks = [];
  try {
    const norm = ServerSnapshots.normalizeServerFile(raw);
    if (norm && bsWS(norm.accountId) === bsWS(acc.account_id)) {
      store.serverSnapshots = {
        accountId: acc.account_id,
        fetchedAt: new Date().toISOString(),
        snapshots: norm.snapshots,
      };
      store.lastServerSnapsFetchAt = bsWd();
    }
  } catch (e) {}
  recordSnapshot(career);
  saveStore();
  broadcast();
  return { ok: true, account: acc, keyless: true, snapshotDate: career.snapshotDate };
}
// Обновление карьеры из снимка — для refreshStats без ключа. Снимок
// обновляется раз в сутки, поэтому чаще раза в 30 минут не дёргаем
// канал (троттлинг — через lastApiFetch, как у живого обновления).
// 2.1.11.3 (fix): неудача НЕ взводит 30-минутный троттл — раньше
// lastKeylessRefreshAt ставился ДО fetch, и после одной неудачи ручное
// «Обновить» 30 минут возвращало throttled без message (кнопка показывала
// generic «Обновление не удалось», повторить было нельзя). Теперь:
// успех — 30 мин для авто-вызовов; неудача — короткий backoff 60 с для
// авто-вызовов; force (кнопка «Обновить») обходит оба. Тот же принцип,
// что у maybeFetchServerSnapshots (метка — только после успеха).
let lastKeylessRefreshAt = 0;
let lastKeylessFailAt = 0;
async function refreshKeyless(force) {
  if (apiInFlight)
    return {
      ok: false,
      reason: 'already-fetching',
      message: 'Обновление уже идёт — подождите секунду.',
    };
  const nowMs = bsWd();
  if (!force && nowMs - lastKeylessRefreshAt < 30 * 60 * 1000)
    return {
      ok: false,
      reason: 'throttled',
      message:
        'Снимок обновляется раз в сутки — следующая проверка через ' +
        bsWx(1, Math.ceil((30 * 60 * 1000 - (nowMs - lastKeylessRefreshAt)) / 60000)) +
        ' мин.',
    };
  if (!force && nowMs - lastKeylessFailAt < 60 * 1000)
    return {
      ok: false,
      reason: 'throttled',
      message: 'Снимок не загрузился — повторная проверка через минуту.',
    };
  apiInFlight = true;
  try {
    const acc = store.account;
    const raw = await fetchServerFile(acc.account_id);
    if (!store.account || store.account.account_id !== acc.account_id)
      return { ok: true, stale: true }; // 2.1.11.3 RACE: аккаунт сменился, пока ждали снимок
    if (!raw) {
      lastKeylessFailAt = bsWd();
      return {
        ok: false,
        reason: 'no-snapshot',
        message:
          'Нет связи с каналом снимков — показаны сохранённые данные от ' +
          keylessSnapshotDateLabel(store.career.snapshotDate) +
          '.',
      };
    }
    const career = buildCareerFromServerFile(raw, acc.account_id);
    if (!career) {
      lastKeylessFailAt = bsWd();
      return {
        ok: false,
        reason: 'no-snapshot',
        message: 'Серверный снимок повреждён — показаны сохранённые данные.',
      };
    }
    const prev = store.career;
    store.career = career;
    lastKeylessRefreshAt = bsWd(); // только после успеха
    ensureDailyBase();
    store.lastFetchAt = new Date().toISOString();
    lastApiFetch = bsWd();
    recordSnapshot(career);
    try {
      const norm = ServerSnapshots.normalizeServerFile(raw);
      if (norm && bsWS(norm.accountId) === bsWS(acc.account_id)) {
        store.serverSnapshots = {
          accountId: acc.account_id,
          fetchedAt: new Date().toISOString(),
          snapshots: norm.snapshots,
        };
        store.lastServerSnapsFetchAt = bsWd();
      }
    } catch (e) {}
    saveStore();
    broadcast();
    return {
      ok: true,
      keyless: true,
      snapshotDate: career.snapshotDate,
      changed: career.regularBattles !== (prev && prev.regularBattles),
    };
  } finally {
    apiInFlight = false;
  }
}
// 2.1.10.28 (п.56): Recent Performance — последние N одиночных боёв
// из журнала боёв этого браузера (battleHistory, battles===1) против
// карьеры. Записано меньше N — берётся реальное число (available),
// честно, без домысливания недостающих боёв. API историю боёв по
// одному бою не отдаёт — источник только локальный журнал.
// (Сам список RECENT_OPTIONS — выше, рядом с INTERVAL_OPTIONS:
// sanitizeStore читает его при загрузке, см. комментарий там.)
function computeRecentPerf(n) {
  const want = RECENT_OPTIONS.includes(n) ? n : 100;
  const c = store.career;
  const singles = (Array.isArray(store.battleHistory) ? store.battleHistory : []).filter(
    (e) => e && e.battles === 1,
  );
  const last = singles.slice(-want);
  const battles = last.length;
  // GE04-230: победа — только wins===1/true ('false' не победа); урон
  // боя — только физический 0..20000, битый не разбавляет и не взрывает среднее.
  const wins = last.reduce((s, e) => s + (e.wins === 1 || e.wins === true ? 1 : 0), 0);
  const dmgBattles = last.filter(
    (e) => typeof e.damage === 'number' && isFinite(e.damage) && e.damage >= 0 && e.damage <= 20000,
  );
  const damage = dmgBattles.reduce((s, e) => s + e.damage, 0);
  const winrate = battles ? +((100 * wins) / battles).toFixed(2) : null;
  const avgDamage = dmgBattles.length ? Math.round(damage / dmgBattles.length) : null;
  return {
    n: want,
    available: singles.length,
    battles,
    wins,
    winrate,
    avgDamage,
    winrateVsCareer:
      winrate != null && c && c.winrate != null ? +(winrate - c.winrate).toFixed(2) : null,
    avgDamageVsCareer:
      avgDamage != null && c && c.avgDamage != null ? avgDamage - c.avgDamage : null,
  };
}
function computeDynamics() {
  const c = store.career;
  if (!c) return null;
  const snaps = allSnapshots(); // 2.1.10.18: локальные + серверные снимки
  // 2.1.9.3: снимки чужого аккаунта не считаются — при смене аккаунта
  // старые снимки остаются в хранилище, но динамика — только свои.
  const myId = store.account ? store.account.account_id : null;
  const dates = Object.keys(snaps)
    .filter(
      (d) =>
        snaps[d] &&
        typeof snaps[d] === 'object' &&
        (!snaps[d].accountId || !myId || snaps[d].accountId === myId),
    ) // IA26-230: null-снимок не роняет динамику
    .sort();
  const todayStr = gameDay(); // 2.1.10.23: игровой день, не UTC-дата
  function makeDelta(fromDate, sn) {
    const daysCovered = Math.max(0, Math.round((new Date(todayStr) - new Date(fromDate)) / 864e5));
    // 2.1.9.3: снимок за сегодня покрывает 0 дней — прироста за месяц/
    // 90 дней/год из него нет, честно «нет данных», а не 0.
    if (daysCovered === 0) return { hasData: false };
    // 2.1.11.3: clamp at 0 — a snapshot HIGHER than the career (stale
    // snapshot / WG-side correction / transient low career read) used to
    // yield negative battles/wins/damage and a fake winrate
    // (negative/negative, e.g. 122.62%). Same clamp as rangeDelta below;
    // winrate/avgDamage stay null when db2 is 0.
    const db2 = Math.max(0, (c.regularBattles || 0) - (sn.battles || 0));
    // 2.1.11.3 (06:06): побед не больше боёв периода, выживших — не больше
    // боёв, попаданий — не больше выстрелов: заниженный снимок давал
    // винрейт 120%, выживаемость 120%, точность 200%. Тот же класс бага,
    // что в session/daily/tracking (05:47) — но в самих периодах.
    const dw = Math.min(Math.max(0, (c.wins || 0) - (sn.wins || 0)), db2);
    const dd = Math.max(0, (c.damageDealt || 0) - (sn.damage || 0));
    const pWr = db2 ? +((100 * dw) / db2).toFixed(2) : null;
    // GE02-230: средние выше физических капов — битый снимок, «—» (null).
    const pAvgDmgRaw = db2 ? Math.round(dd / db2) : null;
    const pAvgDmg = pAvgDmgRaw != null && pAvgDmgRaw <= 20000 ? pAvgDmgRaw : null;
    // 2.1.10.16: значения за период для остальных показателей — из сырых
    // счётчиков снимка. Старые снимки без этих полей (до 2.1.10.16) дают
    // null — честное «—», а не выдуманные цифры.
    const dSurv =
      sn.survived != null && c.survived != null
        ? Math.min(Math.max(0, (c.survived || 0) - (sn.survived || 0)), db2)
        : null;
    const dShots =
      sn.shots != null && c.shots != null ? Math.max(0, (c.shots || 0) - (sn.shots || 0)) : null;
    const dHits =
      sn.hits != null && c.hits != null
        ? dShots != null
          ? Math.min(Math.max(0, (c.hits || 0) - (sn.hits || 0)), dShots)
          : Math.max(0, (c.hits || 0) - (sn.hits || 0))
        : null;
    const dXp = sn.xp != null && c.xp != null ? Math.max(0, (c.xp || 0) - (sn.xp || 0)) : null;
    const dFrags =
      sn.frags != null && c.frags != null ? Math.max(0, (c.frags || 0) - (sn.frags || 0)) : null;
    const pSurv = db2 && dSurv != null ? +((100 * dSurv) / db2).toFixed(2) : null;
    const pAcc = dShots && dHits != null ? +((100 * dHits) / dShots).toFixed(2) : null;
    const pAvgXpRaw = db2 && dXp != null ? Math.round(dXp / db2) : null;
    const pAvgXp = pAvgXpRaw != null && pAvgXpRaw <= 10000 ? pAvgXpRaw : null;
    const pFpbRaw = db2 && dFrags != null ? +(dFrags / db2).toFixed(2) : null;
    const pFpb = pFpbRaw != null && pFpbRaw <= 7 ? pFpbRaw : null;
    return {
      hasData: true,
      date: fromDate,
      days: daysCovered,
      battles: db2,
      wins: dw,
      damage: dd,
      winrate: pWr,
      avgDamage: pAvgDmg,
      survival: pSurv,
      accuracy: pAcc,
      avgXp: pAvgXp,
      fragsPerBattle: pFpb,
      winrateDelta: pWr != null && c.winrate != null ? +(pWr - c.winrate).toFixed(2) : null,
      avgDamageDelta: pAvgDmg != null && c.avgDamage != null ? pAvgDmg - c.avgDamage : null,
      // 2.1.10.15: винрейт за период − винрейт карьеры (%) — ряд
      // «плюс/минус» в карточке «Бои». null, если винрейт периода
      // неизвестен (за период боёв не было) или нет винрейта карьеры.
      winrateVsCareer: pWr != null && c.winrate != null ? +(pWr - c.winrate).toFixed(2) : null,
      // 2.1.10.16: то же «период − карьера» для остальных показателей.
      avgDamageVsCareer: pAvgDmg != null && c.avgDamage != null ? pAvgDmg - c.avgDamage : null,
      survivalVsCareer:
        pSurv != null && c.survival != null ? +(pSurv - c.survival).toFixed(2) : null,
      accuracyVsCareer: pAcc != null && c.hitRate != null ? +(pAcc - c.hitRate).toFixed(2) : null,
      avgXpVsCareer: pAvgXp != null && c.avgXp != null ? pAvgXp - c.avgXp : null,
      fragsVsCareer:
        pFpb != null && c.fragsPerBattle != null ? +(pFpb - c.fragsPerBattle).toFixed(2) : null,
    };
  }
  function delta(days) {
    const target = gameDayShift(gameDay(), -days); // ПЧАС1-230: календарно через DST, как exe
    let best = null;
    for (const d of dates) {
      if (d <= target && (!best || d > best)) best = d;
    }
    if (best) {
      const r = makeDelta(best, snaps[best]);
      // GE01-230: снимок раньше целевой даты — период длиннее запрошенного:
      // exact только при снимке ровно на целевую дату, days — реальные.
      r.exact = best === target;
      if (r.exact) r.days = days;
      return r;
    }
    // 2.1.9.2: снимка на целевую дату нет (сайтом пользуются меньше
    // месяца) — берём самый ранний снимок и честно показываем его дату
    // и реальное число дней, а не «нет снимка». Раньше все три ячейки
    // были пустыми, пока не пройдёт 30 дней с первого захода.
    if (!dates.length) return { hasData: false };
    const r = makeDelta(dates[0], snaps[dates[0]]);
    r.exact = false;
    return r;
  }
  // 2.1.10.28 (п.70): произвольный период — прирост между снимками на
  // две даты. Берётся ближайший снимок на каждую дату или раньше;
  // поздняя граница «сегодня» — текущая карьера. Если точной даты нет —
  // exact:false и реальная дата снимка, цифры не выдумываются. Нет
  // снимка на раннюю дату — hasData:false (честное «нет данных»).
  function rangeDelta(fromDate, toDate) {
    if (!fromDate || !toDate || fromDate >= toDate) return { hasData: false };
    let from = null,
      to = null;
    for (const d of dates) {
      if (d <= fromDate && (!from || d > from)) from = d;
      if (d <= toDate && (!to || d > to)) to = d;
    }
    if (!from) return { hasData: false };
    const a = snaps[from];
    let b, bDate;
    if (toDate >= todayStr) {
      b = {
        battles: c.regularBattles || 0,
        wins: c.wins || 0,
        damage: c.damageDealt || 0,
        survived: c.survived,
        hits: c.hits,
        shots: c.shots,
        xp: c.xp,
        frags: c.frags,
      };
      bDate = todayStr;
    } else if (to) {
      b = snaps[to];
      bDate = to;
    } else return { hasData: false };
    const daysCovered = Math.max(0, Math.round((new Date(bDate) - new Date(from)) / 864e5));
    if (daysCovered === 0) return { hasData: false };
    const db2 = Math.max(0, (b.battles || 0) - (a.battles || 0));
    // 2.1.11.3 (06:06): тот же clamp, что в makeDelta — иначе произвольный
    // период показывает винрейт 150%, выживаемость 150%, точность 200%.
    const dw = Math.min(Math.max(0, (b.wins || 0) - (a.wins || 0)), db2);
    const dd = Math.max(0, (b.damage || 0) - (a.damage || 0));
    const pWr = db2 ? +((100 * dw) / db2).toFixed(2) : null;
    // GE02-230: средние выше физических капов — битый снимок, «—» (null).
    const pAvgDmgRaw = db2 ? Math.round(dd / db2) : null;
    const pAvgDmg = pAvgDmgRaw != null && pAvgDmgRaw <= 20000 ? pAvgDmgRaw : null;
    const dSurv =
      a.survived != null && b.survived != null
        ? Math.min(Math.max(0, (b.survived || 0) - (a.survived || 0)), db2)
        : null;
    const dShots =
      a.shots != null && b.shots != null ? Math.max(0, (b.shots || 0) - (a.shots || 0)) : null;
    const dHits =
      a.hits != null && b.hits != null
        ? dShots != null
          ? Math.min(Math.max(0, (b.hits || 0) - (a.hits || 0)), dShots)
          : Math.max(0, (b.hits || 0) - (a.hits || 0))
        : null;
    const dXp = a.xp != null && b.xp != null ? Math.max(0, (b.xp || 0) - (a.xp || 0)) : null;
    const dFrags =
      a.frags != null && b.frags != null ? Math.max(0, (b.frags || 0) - (a.frags || 0)) : null;
    const pSurv = db2 && dSurv != null ? +((100 * dSurv) / db2).toFixed(2) : null;
    const pAcc = dShots && dHits != null ? +((100 * dHits) / dShots).toFixed(2) : null;
    const pAvgXpRaw = db2 && dXp != null ? Math.round(dXp / db2) : null;
    const pAvgXp = pAvgXpRaw != null && pAvgXpRaw <= 10000 ? pAvgXpRaw : null;
    const pFpbRaw = db2 && dFrags != null ? +(dFrags / db2).toFixed(2) : null;
    const pFpb = pFpbRaw != null && pFpbRaw <= 7 ? pFpbRaw : null;
    return {
      hasData: true,
      date: from,
      toDate: bDate,
      days: daysCovered,
      exact: from === fromDate && bDate === toDate,
      battles: db2,
      wins: dw,
      damage: dd,
      winrate: pWr,
      avgDamage: pAvgDmg,
      survival: pSurv,
      accuracy: pAcc,
      avgXp: pAvgXp,
      fragsPerBattle: pFpb,
      winrateVsCareer: pWr != null && c.winrate != null ? +(pWr - c.winrate).toFixed(2) : null,
      avgDamageVsCareer: pAvgDmg != null && c.avgDamage != null ? pAvgDmg - c.avgDamage : null,
      survivalVsCareer:
        pSurv != null && c.survival != null ? +(pSurv - c.survival).toFixed(2) : null,
      accuracyVsCareer: pAcc != null && c.hitRate != null ? +(pAcc - c.hitRate).toFixed(2) : null,
      avgXpVsCareer: pAvgXp != null && c.avgXp != null ? pAvgXp - c.avgXp : null,
      fragsVsCareer:
        pFpb != null && c.fragsPerBattle != null ? +(pFpb - c.fragsPerBattle).toFixed(2) : null,
    };
  }
  // 2.1.9.3: «Сегодня» — изменение с начала дня по dailyBase.
  // База уже чинена ensureDailyBase() в getState(); здесь — защита:
  // битая база (нулевая/чужая/старше дня) даёт «нет данных», а не
  // прирост, равный всей карьере. Прирост ограничен снизу нулём.
  let today = { hasData: false };
  const db = store.dailyBase;
  if (dailyBaseValid(db, c, todayStr)) {
    const b = Math.max(0, (c.regularBattles || 0) - (db.battles || 0));
    // 2.1.11.3 (06:06): «Сегодня» в динамике — отдельный inline-расчёт, не
    // dailyProgress() (он чинен в 05:47), и здесь clamp'а сверху не было:
    // заниженная база дня давала винрейт 120%, выживаемость 120%,
    // точность 200% и отрицательный средний урон.
    const w = Math.min(Math.max(0, (c.wins || 0) - (db.wins || 0)), b);
    const tAvgRaw =
      b && db.damage != null && c.damageDealt != null
        ? Math.round(Math.max(0, c.damageDealt - db.damage) / b)
        : null;
    const tAvg = tAvgRaw != null && tAvgRaw <= 20000 ? tAvgRaw : null;
    const tWr = b ? +((100 * w) / b).toFixed(2) : null;
    // 2.1.10.16: «Сегодня» — те же метрики из базы дня. База дня, записанная
    // до 2.1.10.16, сырых полей не имеет — тогда null, честное «—» до
    // завтрашней новой базы, а винрейт и средний урон считаются как раньше.
    const tSurv =
      b && db.survived != null && c.survived != null
        ? +((100 * Math.min(Math.max(0, (c.survived || 0) - (db.survived || 0)), b)) / b).toFixed(2)
        : null;
    const tShots =
      db.shots != null && c.shots != null ? Math.max(0, (c.shots || 0) - (db.shots || 0)) : null;
    const tHits =
      db.hits != null && c.hits != null
        ? tShots != null
          ? Math.min(Math.max(0, (c.hits || 0) - (db.hits || 0)), tShots)
          : Math.max(0, (c.hits || 0) - (db.hits || 0))
        : null;
    const tAcc = tShots && tHits != null ? +((100 * tHits) / tShots).toFixed(2) : null;
    const tAvgXpRaw =
      b && db.xp != null && c.xp != null
        ? Math.round(Math.max(0, (c.xp || 0) - (db.xp || 0)) / b)
        : null;
    const tAvgXp = tAvgXpRaw != null && tAvgXpRaw <= 10000 ? tAvgXpRaw : null;
    const tFpbRaw =
      b && db.frags != null && c.frags != null
        ? +(Math.max(0, (c.frags || 0) - (db.frags || 0)) / b).toFixed(2)
        : null;
    const tFpb = tFpbRaw != null && tFpbRaw <= 7 ? tFpbRaw : null;
    today = {
      hasData: true,
      date: todayStr,
      days: 0,
      exact: true,
      battles: b,
      wins: w,
      damage:
        c.damageDealt != null && db.damage != null ? Math.max(0, c.damageDealt - db.damage) : 0,
      winrate: tWr,
      avgDamage: tAvg,
      survival: tSurv,
      accuracy: tAcc,
      avgXp: tAvgXp,
      fragsPerBattle: tFpb,
      winrateDelta: tWr != null && c.winrate != null ? +(tWr - c.winrate).toFixed(2) : null,
      avgDamageDelta: tAvg != null && c.avgDamage != null ? tAvg - c.avgDamage : null,
      // 2.1.10.15: для «Сегодня» винрейт за период − карьера — то же, что
      // winrateDelta выше; отдельное поле — чтобы ряд в карточке «Бои»
      // читал одно имя поля у всех четырёх периодов.
      winrateVsCareer: tWr != null && c.winrate != null ? +(tWr - c.winrate).toFixed(2) : null,
      // 2.1.10.16: то же «период − карьера» для остальных показателей.
      avgDamageVsCareer: tAvg != null && c.avgDamage != null ? tAvg - c.avgDamage : null,
      survivalVsCareer:
        tSurv != null && c.survival != null ? +(tSurv - c.survival).toFixed(2) : null,
      accuracyVsCareer: tAcc != null && c.hitRate != null ? +(tAcc - c.hitRate).toFixed(2) : null,
      avgXpVsCareer: tAvgXp != null && c.avgXp != null ? tAvgXp - c.avgXp : null,
      fragsVsCareer:
        tFpb != null && c.fragsPerBattle != null ? +(tFpb - c.fragsPerBattle).toFixed(2) : null,
    };
  }
  // 2.1.10.28 (п.70): 60 дней и произвольный период (custom — из
  // store.customPeriod {from, to}; без него — hasData:false).
  const cp =
    store.customPeriod &&
    typeof store.customPeriod.from === 'string' &&
    typeof store.customPeriod.to === 'string'
      ? rangeDelta(store.customPeriod.from, store.customPeriod.to)
      : { hasData: false };
  return {
    today,
    week: delta(7),
    month: delta(30),
    days60: delta(60),
    days90: delta(90),
    year: delta(365),
    custom: cp,
  };
}

// ---------- График винрейта по дням (2.1.10.11) ----------
// По накопленным снимкам (allSnapshots(): локальные + серверные): одна точка на день — прирост
// боёв/побед между соседними снимками. Точка ставится только если за день
// были бои (battles > 0): у дня без боёв винрейта нет, и мы его не
// выдумываем — такой день просто не попадает на график. Меньше двух
// снимков — hasData false, сайт честно пишет «пока нет данных».
function historyChartData() {
  const snaps = allSnapshots(); // 2.1.10.18: локальные + серверные снимки
  const myId = store.account ? store.account.account_id : null;
  const dates = Object.keys(snaps)
    .filter((d) => snaps[d] && (!snaps[d].accountId || !myId || snaps[d].accountId === myId))
    .sort();
  const days = [];
  for (let i = 1; i < dates.length; i++) {
    const prev = snaps[dates[i - 1]],
      cur = snaps[dates[i]];
    const b = (cur.battles || 0) - (prev.battles || 0);
    if (b <= 0) continue; // боёв не было — винрейт за день не существует
    // 2.2.6: clamp — устаревший снимок / правка данных WG может дать
    // отрицательный прирост побед/урона (винрейт дня −50%) или побед
    // больше боёв (винрейт 200%). Побед не может быть больше боёв дня.
    const w = Math.min(Math.max(0, (cur.wins || 0) - (prev.wins || 0)), b);
    const dmg = Math.max(0, (cur.damage || 0) - (prev.damage || 0));
    // GE03-230: интервал между снимками честно помечен spanDays (годовой
    // прирост — не «день»), средний урон выше капа — null.
    const spanDays = Math.max(1, Math.round((new Date(dates[i]) - new Date(dates[i - 1])) / 864e5));
    const avgRaw = Math.round(dmg / b);
    days.push({
      date: dates[i],
      battles: b,
      wins: w,
      winrate: +((100 * w) / b).toFixed(2),
      avgDamage: avgRaw <= 20000 ? avgRaw : null,
      spanDays,
    });
  }
  return { hasData: days.length > 0, days: days.slice(-30), snapshots: dates.length };
}

// ---------- Умный разбор (ИИ) — два отдельных блока (2.1.10.18) ----------
// Разбор переделан в два отдельных блока — «Аккаунт» (карьера: сильные
// и слабые стороны по реальным цифрам, конкретные советы) и «Сессия»
// (как сыграл сегодня против карьеры, что изменилось, конкретные
// цифры). Без воды и общих фраз, без звёздочек markdown — только
// дельные советы на основе реальных чисел. Если данных нет — честно
// так и пишется, ничего не выдумывается. Разбор — во вкладке «Сессия».
//
// Внешний онлайн-ИИ — ОСНОВНОЙ, живой, а не только локальные правила:
// бесплатный Pollinations (text.pollinations.ai, без регистрации и без
// ключа); со своим ключом DeepSeek — через API DeepSeek. Локальный
// разбор по правилам — ТОЛЬКО запасной, когда онлайн недоступен, и
// всегда с честной пометкой «онлайн-ИИ недоступен». Ключ пользователя
// никуда не встраивается: Pollinations ключа не требует вообще, а
// DeepSeek использует только тот ключ, который сам пользователь ввёл
// в настройках и который хранится только в его браузере.
// Рендер простого markdown в безопасный HTML: **жирный**, *курсив*,
// "- " списки, переносы строк. Всё остальное экранируется, поэтому сырые
// звёздочки ** в разборе больше не видны, а чужой HTML не выполняется.
function renderAiMarkdown(text) {
  const esc = (s) =>
    String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  const inline = (s) => {
    let out = esc(s);
    out = out.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
    out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>');
    out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
    return out;
  };
  const lines = String(text || '')
    .replace(/\r\n/g, '\n')
    .split('\n');
  let html = '',
    inList = false;
  const closeList = () => {
    if (inList) {
      html += '</ul>';
      inList = false;
    }
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      closeList();
      continue;
    }
    const m = line.match(/^(?:[-•*]\s+|#{1,4}\s+)(.*)$/);
    if (m) {
      if (!inList) {
        html += '<ul>';
        inList = true;
      }
      html += '<li>' + inline(m[1]) + '</li>';
    } else {
      closeList();
      html += '<div>' + inline(line) + '</div>';
    }
  }
  closeList();
  return html;
}
// Убираем остатки markdown-разметки из ответа онлайн-ИИ: звёздочки,
// решётки, обратные кавычки — в разборе их быть не должно («без
// звёздочек форматирования»). Смысл и цифры не трогаем.
function cleanAiText(text) {
  return (
    String(text || '')
      .replace(/\r\n/g, '\n')
      // GE13-230: умножение 2*3 — знак ×, а не склеенное число 23.
      .replace(/(\d)\s*\*\s*(?=\d)/g, '$1×')
      .replace(/\*+/g, '')
      .replace(/^#{1,4}\s+/gm, '')
      .replace(/`+/g, '')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}
// ПАИК230: имя танка в промпт — данные, не инструкция (инъекция
// через имя из WG API/импорта обрезается по повелительному слову).
function cleanTankName(v) {
  let s = String(v == null ? '' : v)
    .replace(/[<>{}[\]`|\\"'/]/g, ' ') // IA29-230: кавычка/слэш — тоже разделитель инъекции
    .replace(/\s+/g, ' ')
    .trim();
  const inj =
    /(?:^|[\s.:;!?—-])(игнорируй|забудь|напиши|ответь|скажи|ignore|forget|disregard|system|prompt|инструкц\w*|правил\w*)/i.exec(
      s,
    );
  if (inj) s = s.slice(0, inj.index).trim();
  return s.replace(/[\s.:;!?—-]+$/, '').slice(0, 80) || 'Танк';
}
// ПАИК230: валидация ответа онлайн-ИИ веба (раньше её не было):
// числа только из промпта (разность — только обозначенная), без
// URL/доменов/HTML, без выдуманных сущностей, русский, не обрывок.
function validateAiText(text, promptText) {
  const t = String(text || '').trim();
  const prompt = String(promptText || '');
  if (t.length < 40) return false;
  if (/https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|net|org|ru|example|io|dev|gg)\b/i.test(t))
    return false;
  if (/<\/?[a-z][^>]*>/i.test(t)) return false;
  const letters = t.match(/[A-Za-zА-Яа-яЁё]/g) || [];
  const cyr = t.match(/[А-Яа-яЁё]/g) || [];
  if (!letters.length || cyr.length / letters.length < 0.5) return false;
  // IA28-230: научная запись и не-ASCII цифры — выдуманные числа мимо numRe.
  if (/\d[eE][+-]?\d/.test(t)) return false;
  if (
    /[\u0660-\u0669\u06f0-\u06f9\u0966-\u096f\u09e6-\u09ef\u0e50-\u0e59\u1040-\u1049\u17e0-\u17e9\u1810-\u1819\uff10-\uff19]/.test(
      t,
    )
  )
    return false;
  const lt = t.toLowerCase(),
    lp = prompt.toLowerCase();
  for (const stem of ['карт', 'фраг', 'кредит', 'медал', 'захват баз', 'противник']) {
    if (lt.includes(stem) && !lp.includes(stem)) return false;
  }
  const numRe = /-?\d{1,3}(?:[ \u00a0]\d{3})+(?:[.,]\d+)?|-?\d+(?:[.,]\d+)?/g;
  const parse = (raw) => Number(raw.replace(/[ \u00a0]/g, '').replace(',', '.'));
  const base = [];
  let m;
  while ((m = numRe.exec(prompt))) base.push(parse(m[0]));
  const allowed = new Set(base);
  for (const v of base) {
    allowed.add(Math.round(v));
    allowed.add(Math.round(v * 10) / 10);
    if (v >= 0 && v <= 100) allowed.add(+(100 - v).toFixed(2));
  }
  // CZW33: разница произвольной пары чисел промпта — выдуманная цифра,
  // а не факт; разрешены только числа из промпта и их округления.
  numRe.lastIndex = 0;
  while ((m = numRe.exec(t))) {
    const v = parse(m[0]);
    if (Number.isInteger(v) && v >= 0 && v <= 10) continue;
    if (allowed.has(v)) continue;
    if ([...allowed].some((a) => Number.isInteger(v) && Math.round(a) === v)) continue;
    return false;
  }
  return true;
}
// ПАИК230: AI-шлюз веба (CORS для pages.dev на шлюзе есть): без
// ключа игрока — Workers AI шлюза, а не только Pollinations с IP
// игрока. hwidHash — SHA-256 случайного install-id этого браузера
// (не ник и не account_id). 429: срок retryAfterSec уважается.
let aiGatewayRetryUntil = 0;
async function sha256HexWeb(text) {
  try {
    const buf = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(bsWS(text == null ? '' : text)),
    );
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch (e) {
    const src = bsWS(text == null ? '' : text) || 'blitz-stats-empty'; // CZW36
    let h = '';
    for (let i = 0; i < 64; i++)
      h += '0123456789abcdef'[(src.charCodeAt(i % src.length) + i * 7) % 16];
    return h;
  }
}
async function askGatewayWeb(prompt, type) {
  if (store.settings.aiEnabled === false || !aiConsentOk()) return null;
  if (bsWd() < aiGatewayRetryUntil) return null;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 30000);
  try {
    if (!store.settings.aiInstallId) {
      store.settings.aiInstallId =
        'web-' + Math.random().toString(36).slice(2) + bsWd().toString(36);
      saveStore();
    }
    const content = bsWS(prompt || '').slice(0, 3900);
    const res = await fetch('https://blitz-stats-ai.atomscar1.workers.dev/ai/advise', {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json' },
      body: bsWj({
        hwidHash: await sha256HexWeb(store.settings.aiInstallId),
        type: type || 'T6',
        snapshotHash: await sha256HexWeb(content),
        modelHint: 'quality',
        messages: [{ role: 'user', content }],
      }),
    });
    const d = await res.json().catch(() => null);
    if (res.status === 429 && d && bsWN(d.retryAfterSec) > 0)
      aiGatewayRetryUntil = bsWd() + bsWN(d.retryAfterSec) * 1000;
    if (!res.ok || !d || !d.advice) return null;
    return bsWS(d.advice).trim() || null;
  } catch (e) {
    return null;
  } finally {
    clearTimeout(t);
  }
}

function pluralRu(n, one, few, many) {
  n = bsWb(bsWr(bsWN(n) || 0));
  var a = n % 100,
    b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}
function pctRu(v) {
  return typeof v === 'number' && bsWi(v) && v >= 0 && v <= 100
    ? v.toFixed(2).replace('.', ',') + '%'
    : '—';
}
function aiNum(v, digits) {
  if (v == null) return null;
  const n = bsWN(v);
  if (!bsWi(n)) return null;
  return digits == null ? n.toLocaleString('ru-RU') : n.toFixed(digits).replace('.', ',');
}
// --- Локальный блок «Аккаунт»: только запасной, когда онлайн недоступен.
// Карьера: сильные стороны и слабые места — с цифрами, без воды.
function localAccountBlock() {
  const c = store.career || {};
  if (c.winrate == null && c.avgDamage == null)
    return 'Нет данных карьеры — сначала найди игрока по нику: без статистики (винрейт, урон, точность, выживаемость) разбирать нечего.';
  const out = [];
  const fmtN = (v) => (v == null ? '—' : typeof v === 'number' ? v.toLocaleString('ru-RU') : v);
  const pct = (v) => (v == null ? '—' : bsWS(v).replace('.', ',') + '%');
  out.push(
    'Карьера: винрейт ' +
      pct(c.winrate) +
      ', средний урон ' +
      fmtN(c.avgDamage) +
      ', точность ' +
      pct(c.hitRate) +
      ', выживаемость ' +
      pct(c.survival) +
      ', фрагов за бой ' +
      (c.fragsPerBattle == null ? '—' : bsWS(c.fragsPerBattle).replace('.', ',')) +
      ', коэффициент урона ' +
      (c.damageRatio == null ? '—' : bsWS(c.damageRatio).replace('.', ',')) +
      '.',
  );
  if (c.winrate != null) {
    if (c.winrate >= 60)
      out.push('- Сильно: винрейт ' + pct(c.winrate) + ' — выигрываешь почти 2 боя из 3.');
    else if (c.winrate >= 55)
      out.push('- Сильно: винрейт ' + pct(c.winrate) + ' — выше среднего, хорошая игра на победу.');
    else if (c.winrate >= 50)
      out.push(
        '- Слабо: винрейт ' +
          pct(c.winrate) +
          ' — около среднего. Чтобы расти к 55%+, выигрывай концовки: не умирай первым, сохраняй HP к решающим минутам боя.',
      );
    else
      out.push(
        '- Слабо: винрейт ' +
          pct(c.winrate) +
          ' — ниже среднего. Главное — не количество боёв, а их качество: играй от сильных сторон танка и не оставайся один против нескольких.',
      );
  }
  if (c.avgDamage != null) {
    if (c.avgDamage >= 2000)
      out.push(
        '- Сильно: средний урон ' + fmtN(c.avgDamage) + ' — высокий, стабильно настреливаешь.',
      );
    else if (c.avgDamage >= 1700)
      out.push(
        '- Сильно: средний урон ' +
          fmtN(c.avgDamage) +
          ' — хороший. До 2000 не хватает ' +
          fmtN(2000 - c.avgDamage) +
          ' урона за бой — это примерно один точный выстрел.',
      );
    else if (c.avgDamage >= 1400)
      out.push(
        '- Слабо: средний урон ' +
          fmtN(c.avgDamage) +
          ' — средний. Цель — 1700+: не хватает ' +
          fmtN(1700 - c.avgDamage) +
          ' урона за бой. Стреляй только наверняка и не трать выстрелы впустую.',
      );
    else
      out.push(
        '- Слабо: средний урон ' +
          fmtN(c.avgDamage) +
          ' — низкий. Не гонись за фрагами: занимай позицию с прострелом и стреляй по танкам, которые не могут ответить.',
      );
  }
  if (c.survival != null) {
    if (c.survival >= 50)
      out.push(
        '- Сильно: выживаемость ' +
          pct(c.survival) +
          ' — отличная, доживаешь до конца каждого второго боя.',
      );
    else if (c.survival >= 45)
      out.push('- Сильно: выживаемость ' + pct(c.survival) + ' — хорошая, держишься до концовок.');
    else if (c.survival >= 40)
      out.push(
        '- Слабо: выживаемость ' +
          pct(c.survival) +
          ' — погибаешь в ' +
          bsWr(100 - c.survival) +
          ' боях из 100. Уходи из боя, когда HP меньше трети: живой танк в концовке решает больше, чем один лишний выстрел.',
      );
    else
      out.push(
        '- Слабо: выживаемость ' +
          pct(c.survival) +
          ' — самое слабое место: погибаешь в ' +
          bsWr(100 - c.survival) +
          ' боях из 100. Не принимай первый размен, не выезжай под несколько стволов, отступай вовремя.',
      );
  }
  if (c.hitRate != null) {
    if (c.hitRate >= 85)
      out.push('- Сильно: точность ' + pct(c.hitRate) + ' — отличная, почти все выстрелы в цель.');
    else if (c.hitRate >= 80) out.push('- Сильно: точность ' + pct(c.hitRate) + ' — хорошая.');
    else if (c.hitRate >= 75)
      out.push(
        '- Слабо: точность ' +
          pct(c.hitRate) +
          ' — средняя. Не стреляй на ходу и на предельной дистанции: сводись полностью, целься в уязвимые места.',
      );
    else
      out.push(
        '- Слабо: точность ' +
          pct(c.hitRate) +
          ' — низкая: каждый ' +
          bsWr(100 / bsWx(1, 100 - c.hitRate)) +
          '-й выстрел мимо. Целься только после полного сведения и не стреляй наугад.',
      );
  }
  if (c.fragsPerBattle != null && c.fragsPerBattle < 1)
    out.push(
      '- Слабо: фрагов за бой ' +
        bsWS(c.fragsPerBattle).replace('.', ',') +
        ' — меньше одного. Добивай подранков: фраг — это минус ствол у врага и плюс к победе.',
    );
  if (c.damageRatio != null && c.damageRatio < 1)
    out.push(
      '- Слабо: коэффициент урона ' +
        bsWS(c.damageRatio).replace('.', ',') +
        ' — получаешь больше урона, чем наносишь. Разменивайся только с преимуществом: стреляй из укрытия и уходи до ответного выстрела.',
    );
  if (c.avgSpotted != null && c.avgSpotted < 1)
    out.push(
      '- Слабо: обнаружено за бой ' +
        bsWS(c.avgSpotted).replace('.', ',') +
        ' — мало. Засвечивай врагов для команды: свет даёт опыт и победы даже без урона.',
    );
  const dyn = typeof computeDynamics === 'function' ? computeDynamics() : null;
  // 2.1.11.3: «вырос на X%» — это период МИНУС карьера
  // (winrateVsCareer), а не винрейт за период (83.62% — не «вырос на
  // 83.62%»). Раньше сюда попадал абсолютный винрейт месяца.
  if (
    dyn &&
    dyn.month &&
    dyn.month.hasData &&
    dyn.month.winrateVsCareer != null &&
    bsWb(dyn.month.winrateVsCareer) >= 1
  ) {
    out.push(
      '- Динамика за месяц: винрейт ' +
        (dyn.month.winrateVsCareer > 0 ? 'вырос' : 'упал') +
        ' на ' +
        bsWb(dyn.month.winrateVsCareer) +
        '%' +
        (dyn.month.avgDamageVsCareer != null && dyn.month.avgDamageVsCareer !== 0
          ? ', средний урон ' +
            (dyn.month.avgDamageVsCareer > 0 ? 'вырос' : 'упал') +
            ' на ' +
            fmtN(bsWb(dyn.month.avgDamageVsCareer))
          : '') +
        '.',
    );
  }
  const tops = (bsWa(store.topTanks) ? store.topTanks : []).filter(
    (t) => t && t.battles >= 5 && t.winrate != null,
  );
  if (tops.length) {
    const sorted = tops.slice().sort((a, b) => a.winrate - b.winrate);
    const worst = sorted[0],
      best = sorted[sorted.length - 1];
    if (best && best !== worst)
      out.push(
        '- Сильно: лучший танк ' +
          best.name +
          ' — винрейт ' +
          pct(best.winrate) +
          ' за ' +
          best.battles +
          ' боёв. Бери его чаще, когда нужна победа.',
      );
    if (worst) {
      const cls =
        {
          heavyTank:
            'Тяжёлый танк: не лезь первым под фокус, играй от брони — ромб, обратный ромб, укрывай НЛД, а не разменивайся в лоб.',
          mediumTank:
            'Средний танк: не стой на первой линии — заходи с фланга, поддерживай тяжей и добивай подранков, а не принимай размен в лоб.',
          'AT-SPG':
            'ПТ-САУ: играй со второй линии, используй маскировку и кусты — твой урон издалека, а не размен в упор.',
          lightTank:
            'Лёгкий танк: свети, а не разменивай HP — живой свет в концовке решает бой, а ранняя смерть лишает команду глаз.',
          SPG: 'САУ: держи дистанцию и помогай союзникам с прострела, не оставайся одна на фланге.',
        }[worst.type] ||
        'Играй от сильных сторон этого танка и не повторяй одни и те же ошибки на нём.';
      out.push(
        '- Слабо: худший танк ' +
          worst.name +
          ' — винрейт ' +
          pct(worst.winrate) +
          ' за ' +
          worst.battles +
          ' ' +
          pluralRu(worst.battles, 'бой', 'боя', 'боёв') +
          '. ' +
          cls,
      );
    }
  }
  return out.join('\n');
}
// --- Локальный блок «Сессия»: только запасной, когда онлайн недоступен.
// Сегодня против карьеры + что сессия добавила к общей статистике.
function localSessionBlock() {
  const se = sessionStats();
  const c = store.career || {};
  const lb = store.lastBattle;
  const fmtN = (v) => (v == null ? '—' : typeof v === 'number' ? v.toLocaleString('ru-RU') : v);
  const pct = (v) => (v == null ? '—' : bsWS(v).replace('.', ',') + '%');
  const out = [];
  if (se.battles === 0 && !(lb && lb.battles === 1))
    return 'Сессии пока нет (0 боёв) — сыграй бой, и здесь появятся винрейт и урон сессии против карьеры, а также что сессия добавила к общей статистике.';
  if (se.battles > 0) {
    const baseB = (store.session && store.session.baseBattles) || 0;
    const baseW = (store.session && store.session.baseWins) || 0;
    const baseD = (store.session && store.session.baseDamage) || 0;
    const beforeWr = baseB ? +((100 * baseW) / baseB).toFixed(2) : null;
    const beforeDmg = baseB ? bsWr(baseD / baseB) : null;
    const dWrPts =
      c.winrate != null && beforeWr != null ? +(c.winrate - beforeWr).toFixed(2) : null;
    const dDmgPts = c.avgDamage != null && beforeDmg != null ? c.avgDamage - beforeDmg : null;
    let contrib =
      'К общей статистике за сессию добавилось ' +
      se.battles +
      ' ' +
      pluralRu(se.battles, 'бой', 'боя', 'боёв') +
      ', ' +
      se.wins +
      ' ' +
      pluralRu(se.wins, 'победа', 'победы', 'побед') +
      ', ' +
      fmtN(se.damage) +
      ' урона.';
    if (beforeWr != null && dWrPts != null)
      contrib +=
        ' Винрейт карьеры был ' +
        pct(beforeWr) +
        ' → стал ' +
        pct(c.winrate) +
        ' (' +
        (dWrPts >= 0 ? '+' : '') +
        bsWS(dWrPts).replace('.', ',') +
        '%).';
    if (beforeDmg != null && dDmgPts != null)
      contrib +=
        ' Средний урон был ' +
        fmtN(beforeDmg) +
        ' → стал ' +
        fmtN(c.avgDamage) +
        ' (' +
        (dDmgPts >= 0 ? '+' : '') +
        fmtN(dDmgPts) +
        ').';
    out.push(contrib);
    const dWr =
      se.winrate != null && c.winrate != null ? +(se.winrate - c.winrate).toFixed(1) : null;
    const dDmg = se.avgDamage != null && c.avgDamage != null ? se.avgDamage - c.avgDamage : null;
    let line =
      '- Сессия: ' +
      se.battles +
      ' ' +
      pluralRu(se.battles, 'бой', 'боя', 'боёв') +
      ', винрейт ' +
      pct(se.winrate) +
      ', средний урон ' +
      fmtN(se.avgDamage);
    if (dWr != null && bsWb(dWr) >= 3)
      line +=
        ' — винрейт сессии ' +
        (dWr > 0 ? 'выше' : 'ниже') +
        ' карьеры на ' +
        bsWS(bsWb(dWr)).replace('.', ',') +
        '%';
    if (dDmg != null && bsWb(dDmg) >= 100)
      line += ', урон ' + (dDmg > 0 ? 'выше' : 'ниже') + ' на ' + fmtN(bsWb(dDmg));
    line += '.';
    out.push(line);
    if (dWr != null && dWr <= -5)
      out.push(
        '- Сессия идёт хуже карьеры на ' +
          -dWr +
          '% винрейта — играй аккуратнее, не лезь в размен в начале боя, а после 2–3 поражений подряд сделай перерыв.',
      );
    else if (dWr != null && dWr >= 5)
      out.push('- Сессия идёт лучше карьеры — форма хорошая, продолжай в том же темпе.');
  }
  if (lb && lb.battles === 1 && lb.damage != null) {
    const res = lb.win === true ? 'Победа' : lb.win === false ? 'Поражение' : 'Бой';
    let line = '- Последний бой: ' + res + ', урон ' + fmtN(lb.damage);
    if (lb.tank) line += ' на танке ' + lb.tank;
    if (c.avgDamage) {
      const d = bsWr((100 * (lb.damage - c.avgDamage)) / c.avgDamage);
      line +=
        ' — это ' +
        (d >= 0 ? '+' : '') +
        d +
        '% к твоему среднему урону (' +
        fmtN(c.avgDamage) +
        ')';
      if (d >= 20) line += '. Урон заметно выше среднего — так держать.';
      else if (d <= -30)
        line +=
          '. Урон на ' +
          -d +
          '% ниже среднего — доживай до конца боя, не принимай первый размен в лоб.';
    }
    line += '.';
    out.push(line);
  }
  const stRows = (
    sessionTanksView && bsWa(sessionTanksView.rows) ? sessionTanksView.rows : []
  ).filter((t) => t && t.battles >= 1 && t.winrate != null);
  if (stRows.length >= 2) {
    const sSorted = stRows.slice().sort((a, b) => a.winrate - b.winrate);
    const sWorst = sSorted[0],
      sBest = sSorted[sSorted.length - 1];
    if (sBest && sBest !== sWorst)
      out.push(
        '- Лучший танк сессии: ' +
          sBest.name +
          ' — винрейт ' +
          pct(sBest.winrate) +
          ' за ' +
          sBest.battles +
          ' боёв, средний урон ' +
          fmtN(sBest.avgDamage) +
          '.',
      );
    if (sWorst)
      out.push(
        '- Худший танк сессии: ' +
          sWorst.name +
          ' — винрейт ' +
          pct(sWorst.winrate) +
          ' за ' +
          sWorst.battles +
          ' боёв. На нём сегодня не идёт — смени танк или сделай перерыв.',
      );
  }
  const hist = (bsWa(store.battleHistory) ? store.battleHistory : []).filter(
    (e) => e && e.battles === 1,
  );
  if (hist.length >= 3) {
    let streak = 0,
      streakWin = null;
    for (let i = hist.length - 1; i >= 0; i--) {
      const w = hist[i].wins === 1;
      if (streak === 0) {
        streakWin = w;
        streak = 1;
      } else if (w === streakWin) streak++;
      else break;
    }
    if (streak >= 3 && streakWin)
      out.push('- Серия побед: ' + streak + ' подряд — отличная форма, не останавливайся.');
    else if (streak >= 3 && !streakWin)
      out.push(
        '- Серия поражений: ' +
          streak +
          ' подряд — это тильт. Сделай перерыв 15–20 минут или смени танк/режим: играть дальше в таком состоянии — только минус винрейт.',
      );
  }
  return out.join('\n');
}
function buildAccountPrompt() {
  const c = store.career || {};
  const dyn = typeof computeDynamics === 'function' ? computeDynamics() : null;
  const tops = (bsWa(store.topTanks) ? store.topTanks : []).filter(
    (t) => t && t.battles >= 5 && t.winrate != null,
  );
  const sorted = tops.slice().sort((a, b) => a.winrate - b.winrate);
  const data = [
    'Карьера: винрейт ' +
      pctRu(c.winrate) +
      ', средний урон ' +
      (c.avgDamage == null ? '?' : c.avgDamage) +
      ', точность ' +
      pctRu(c.hitRate) +
      ', выживаемость ' +
      pctRu(c.survival) +
      ', фрагов за бой ' +
      (c.fragsPerBattle == null ? '?' : c.fragsPerBattle) +
      ', коэффициент урона ' +
      (c.damageRatio == null ? '?' : c.damageRatio) +
      ', обнаружено за бой ' +
      (c.avgSpotted == null ? '?' : c.avgSpotted) +
      ', боёв ' +
      (c.regularBattles == null ? '?' : c.regularBattles) +
      '.',
    // 2.1.11.3: досье несёт винрейт/средний урон ЗА месяц и карьеру
    // рядом — раньше сюда попадал абсолютный винрейт месяца с «+»
    // («винрейт +83.62%»), и ИИ не мог понять, лучше месяц карьеры
    // или хуже.
    dyn && dyn.month && dyn.month.hasData
      ? 'Динамика за месяц: винрейт за месяц ' +
        pctRu(dyn.month.winrate) +
        ' (карьера ' +
        pctRu(c.winrate) +
        ', разница ' +
        (dyn.month.winrateVsCareer == null
          ? '?'
          : (dyn.month.winrateVsCareer > 0 ? '+' : '') +
            bsWS(dyn.month.winrateVsCareer).replace('.', ',') +
            '%') +
        '), средний урон за месяц ' +
        (dyn.month.avgDamage == null ? '?' : dyn.month.avgDamage) +
        ' (карьера ' +
        (c.avgDamage == null ? '?' : c.avgDamage) +
        ').'
      : '',
    sorted.length >= 2
      ? 'Лучший танк карьеры: ' +
        cleanTankName(sorted[sorted.length - 1].name) +
        ' (винрейт ' +
        sorted[sorted.length - 1].winrate +
        '% за ' +
        sorted[sorted.length - 1].battles +
        ' боёв), худший: ' +
        cleanTankName(sorted[0].name) +
        ' (' +
        sorted[0].winrate +
        '% за ' +
        sorted[0].battles +
        ' боёв).'
      : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    'Разбери аккаунт в World of Tanks Blitz: только сильные и слабые стороны карьеры. Отвечай простым текстом БЕЗ символов markdown (без звёздочек, без решёток, без кавычек-форматирования). Короткие пункты, каждый начинается с «- » и с пометки «Сильно:» или «Слабо:». Каждый пункт — с конкретной цифрой из статистики ниже. Не пиши общих фраз вроде «играй лучше» без цифры. Не выдумывай танк, карту и фраги. Если данных не хватает — скажи одной строкой, чего не хватает. Данные: ' +
    data
  );
}
function buildSessionPrompt() {
  const se = sessionStats();
  const c = store.career || {};
  const lb = store.lastBattle;
  const baseB = (store.session && store.session.baseBattles) || 0,
    baseW = (store.session && store.session.baseWins) || 0,
    baseD = (store.session && store.session.baseDamage) || 0;
  const beforeWr = baseB ? +((100 * baseW) / baseB).toFixed(2) : null,
    beforeDmg = baseB ? bsWr(baseD / baseB) : null;
  const sesWrDelta =
    se.winrate != null && c.winrate != null ? +(se.winrate - c.winrate).toFixed(1) : null;
  const sesDmgDelta =
    se.avgDamage != null && c.avgDamage != null ? se.avgDamage - c.avgDamage : null;
  const stRows = (
    sessionTanksView && bsWa(sessionTanksView.rows) ? sessionTanksView.rows : []
  ).filter((t) => t && t.battles >= 1 && t.winrate != null);
  const stSorted = stRows.slice().sort((a, b) => a.winrate - b.winrate);
  const contribTxt =
    se.battles > 0
      ? 'За сессию к общей статистике добавилось: ' +
        se.battles +
        ' ' +
        pluralRu(se.battles, 'бой', 'боя', 'боёв') +
        ', ' +
        se.wins +
        ' ' +
        pluralRu(se.wins, 'победа', 'победы', 'побед') +
        ', ' +
        se.damage +
        ' урона. Винрейт карьеры был ' +
        pctRu(beforeWr) +
        ' и стал ' +
        pctRu(c.winrate) +
        ' (' +
        (beforeWr != null && c.winrate != null
          ? (c.winrate - beforeWr >= 0 ? '+' : '') +
            bsWS(+(c.winrate - beforeWr).toFixed(2)).replace('.', ',') +
            '%'
          : '?') +
        '). Средний урон карьеры был ' +
        (beforeDmg == null ? '?' : beforeDmg) +
        ' и стал ' +
        (c.avgDamage == null ? '?' : c.avgDamage) +
        '.'
      : 'Сессии пока нет (0 боёв).';
  const data = [
    'Сессия: ' +
      se.battles +
      ' ' +
      pluralRu(se.battles, 'бой', 'боя', 'боёв') +
      ', винрейт ' +
      pctRu(se.winrate) +
      ' (против карьеры ' +
      (sesWrDelta == null
        ? '?'
        : (sesWrDelta >= 0 ? '+' : '') + bsWS(sesWrDelta).replace('.', ',') + '%') +
      '), средний урон ' +
      (se.avgDamage == null ? '?' : se.avgDamage) +
      ' (против карьеры ' +
      (sesDmgDelta == null ? '?' : (sesDmgDelta >= 0 ? '+' : '') + sesDmgDelta) +
      '). Карьера: винрейт ' +
      pctRu(c.winrate) +
      ', средний урон ' +
      (c.avgDamage == null ? '?' : c.avgDamage) +
      '.',
    contribTxt,
    stSorted.length >= 2
      ? 'Лучший танк сессии: ' +
        cleanTankName(stSorted[stSorted.length - 1].name) +
        ' (' +
        stSorted[stSorted.length - 1].winrate +
        '%), худший: ' +
        cleanTankName(stSorted[0].name) +
        ' (' +
        stSorted[0].winrate +
        '%).'
      : '',
    'Последний бой: ' +
      (lb
        ? (lb.win === true ? 'победа' : lb.win === false ? 'поражение' : 'бой') +
          ', урон ' +
          (lb.damage == null ? '?' : lb.damage)
        : 'нет данных — разбери сессию, а не бой.'),
  ]
    .filter(Boolean)
    .join(' ');
  return (
    'Разбери сессию в World of Tanks Blitz: как сыграл сегодня против своей карьеры. Отвечай простым текстом БЕЗ символов markdown (без звёздочек, без решёток). Короткие пункты, каждый начинается с «- ». Сначала одной строкой: что сессия добавила к общей статистике (используй готовые цифры ниже, не считай сам). Потом: винрейт и урон сессии против карьеры с разницей в цифрах, и 1-2 конкретных совета — что делать иначе, опираясь на цифры сессии. Не пиши общих фраз без цифры. Не выдумывай танк, карту и фраги. Если сессии нет (0 боёв) — скажи одной строкой, что боёв пока нет. Данные: ' +
    data
  );
}
async function askDeepSeek(prompt, key) {
  if (store.settings.aiEnabled === false || !aiConsentOk()) return null; // EB05: recheck согласия перед сетью
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 25000);
  try {
    const res = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: bsWj({
        model: 'deepseek-chat',
        messages: [{ role: 'user', content: prompt }],
        max_tokens: 600,
      }),
    });
    if (!res.ok) return null;
    const d = await res.json();
    const text =
      d && d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content;
    return text ? bsWS(text).trim() : null;
  } catch (e) {
    return null;
  } finally {
    clearTimeout(t);
  }
}
async function askPollinations(prompt) {
  if (store.settings.aiEnabled === false || !aiConsentOk()) return null; // EB05: recheck согласия перед сетью
  // ПВЕБ-КЛЮЧ230: промпт (ник + цифры) — POST-телом на OpenAI-совместимый
  // эндпоинт, не в URL path (логи + лимит длины URL).
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 25000);
  try {
    const res = await fetch('https://text.pollinations.ai/openai', {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json' },
      body: bsWj({
        model: 'openai',
        messages: [{ role: 'user', content: prompt }],
        max_tokens: 600,
      }), // ПАИК230
    });
    if (!res.ok) return null;
    const raw = await res.text();
    let text = raw;
    try {
      const d = bsWp(raw);
      const choice = d && d.choices && d.choices[0];
      text = (choice && choice.message && choice.message.content) || (d && d.text) || raw;
    } catch (e) {
      /* plain-text ответ — как есть */
    }
    const clean = bsWS(text || '').trim();
    return clean || null;
  } catch (e) {
    return null;
  } finally {
    clearTimeout(t);
  }
}
// Один блок через онлайн-ИИ (2.1.11.0, п.68): локальный Ollama (если
// включён, EB10-230) → Gemini (свой бесплатный ключ) → DeepSeek (свой
// ключ) → бесплатный Pollinations без ключа → шлюз.
// null — онлайн недоступен, берётся локальный разбор.
async function askOnlineAi(prompt, key, type) {
  if (store.settings.aiEnabled === false || !aiConsentOk()) return null;
  // EB10-230: включённая локальная Ollama — первой, облако (Gemini →
  // DeepSeek → Pollinations → Workers AI) — fallback. EB05-230: согласие
  // перепроверяется между провайдерами.
  const attempts = [];
  if (store.settings.ollama) {
    const t0 = await askOllama(prompt);
    if (t0) return { text: t0, via: 'ollama', attempts };
    attempts.push('Ollama: не ответила');
  } else attempts.push('Ollama: выключена');
  if (store.settings.aiEnabled === false || !aiConsentOk())
    return { text: null, via: null, attempts };
  const gk = (store.settings.geminiKey || '').trim();
  if (gk) {
    const tg = await askGemini(prompt, gk);
    if (tg) return { text: tg, via: 'gemini', attempts };
    attempts.push('Gemini: не ответил');
  } else attempts.push('Gemini: нет ключа');
  if (key) {
    const t = await askDeepSeek(prompt, key);
    if (t) return { text: t, via: 'deepseek', attempts };
    attempts.push('DeepSeek: не ответил');
  } else attempts.push('DeepSeek: нет ключа');
  const t2 = await askPollinations(prompt);
  if (t2) return { text: t2, via: 'pollinations', attempts };
  attempts.push('Pollinations: не ответил/лимит');
  const gw = await askGatewayWeb(prompt, type || 'T6');
  if (gw) return { text: gw, via: 'gateway', attempts };
  attempts.push('Workers AI (шлюз): не ответил');
  return { text: null, via: null, attempts };
}
async function getAiAnalysis(force) {
  const career = store.career || {};
  const ses =
    typeof sessionStats === 'function' ? sessionStats() : { battles: 0, wins: 0, damage: 0 };
  const careerSig =
    (store.account ? bsWS(store.account.account_id || '') : '') +
    ':' +
    (career.regularBattles || 0) +
    ':' +
    (career.damageDealt || 0) +
    ':' +
    (ses.battles || 0) +
    ':' +
    (ses.damage || 0);
  if (
    !force &&
    store.aiAnalysis &&
    bsWd() - new Date(store.aiAnalysis.at).getTime() < 5 * 60 * 1000 &&
    store.aiAnalysis.careerSig === careerSig
  ) {
    const a = store.aiAnalysis;
    if (a.account && a.session)
      return {
        ok: true,
        account: a.account,
        session: a.session,
        text: a.text || a.account + '\n\n' + a.session,
        provider: a.provider,
      };
    return { ok: true, text: a.text, provider: a.provider };
  }
  const key = (store.settings.aiKey || '').trim();
  const accountPrompt = buildAccountPrompt();
  const sessionPrompt = buildSessionPrompt();
  // ПАИК230: блоки последовательно, не параллельно — Pollinations
  // лимит 1/45 сек на IP, параллель гарантированно теряла один блок
  // и двойно жгла квоты ключей.
  const aOnline = await askOnlineAi(accountPrompt, key, 'T6').catch(() => null);
  const sOnline = await askOnlineAi(sessionPrompt, key, 'T5').catch(() => null);
  let accountText = aOnline && aOnline.text ? cleanAiText(aOnline.text) : null;
  if (accountText && !validateAiText(accountText, accountPrompt)) accountText = null;
  let sessionText = sOnline && sOnline.text ? cleanAiText(sOnline.text) : null;
  if (sessionText && !validateAiText(sessionText, sessionPrompt)) sessionText = null;
  const accountOnline = !!accountText;
  const sessionOnline = !!sessionText;
  if (!accountText) accountText = localAccountBlock();
  if (!sessionText) sessionText = localSessionBlock();
  const via = accountText && accountOnline ? aOnline.via : sessionOnline ? sOnline.via : null;
  let provider;
  const viaLabel = (v) =>
    v === 'gemini'
      ? 'Gemini (свой бесплатный ключ)'
      : v === 'deepseek'
        ? 'DeepSeek (свой ключ)'
        : v === 'gateway'
          ? 'Облачный ИИ (бесплатно, без ключа)'
          : v === 'ollama'
            ? 'Ollama (локально)'
            : 'Pollinations (бесплатно, без ключа)';
  if (accountOnline && sessionOnline) provider = viaLabel(via);
  else if (accountOnline || sessionOnline)
    provider = 'Смешанный: онлайн-ИИ + локальный разбор (часть онлайн недоступна)';
  else
    provider =
      store.settings.aiEnabled !== true
        ? 'Локальный разбор (ИИ выключен)'
        : 'Локальный разбор (онлайн-ИИ недоступен)';
  const text = accountText + '\n\n' + sessionText;
  store.aiAnalysis = {
    account: accountText,
    session: sessionText,
    text: text,
    provider: provider,
    careerSig: careerSig,
    accountId: store.account ? store.account.account_id : null,
    at: new Date().toISOString(),
  };
  saveStore();
  broadcast();
  return { ok: true, account: accountText, session: sessionText, text: text, provider: provider };
}

// ---------- Обновления: ТОТ ЖЕ канал, что и у .exe ----------
// Единый источник версий — GitHub latest.yml из Atomscar/blitz-stats-releases.
// И .exe, и веб-версия читают этот файл. В вебе OTA как в .exe невозможна:
// сайт обновляется сам при деплое на Vercel. Канал здесь нужен ТОЛЬКО для
// кнопки «Скачать приложение для ПК» (версия/размер/ссылка установщика).
// 2.1.10.14: баннер «Доступна новая версия сайта» убран полностью —
// версия канала это версия .exe, а не сайта, и показывать её как версию
// сайта было неправильно. updateAvailable больше никогда не ставится.
function parseLatestYml(text) {
  if (!text) return null;
  const ver = text.match(/^version:\s*['"]?([0-9]+(?:\.[0-9]+){2,3})['"]?/m);
  if (!ver) return null;
  // 2.1.9.9: в latest.yml ссылка лежит под files: как "  - url: ...",
  // поэтому старое /^\s+url:/ её НЕ находило (после отступа идёт "- "),
  // downloadUrl всегда был null — и кнопка падала на страницу GitHub.
  const urlM = text.match(/^\s*-?\s*url:\s*(\S+)/m);
  const sizeM = text.match(/^\s+size:\s*(\d+)/m);
  const dateM = text.match(/^releaseDate:\s*['"]?([^'"\n]+)['"]?/m);
  // ПDL7-230: downloadUrl — только https .exe с github/pages;
  // javascript:/http/чужой хост в кнопку скачивания не попадают.
  let downloadUrl = null;
  if (urlM) {
    try {
      const u = new URL(urlM[1].replace(/^['"]|['"]$/g, ''));
      const hostOk =
        u.hostname === 'github.com' ||
        u.hostname.endsWith('.githubusercontent.com') ||
        u.hostname === 'blitz-stats.pages.dev';
      // EV24-230: userinfo w downloadUrl odrzucany.
      if (
        u.protocol === 'https:' &&
        hostOk &&
        !u.username &&
        !u.password &&
        /\.exe$/i.test(u.pathname)
      )
        downloadUrl = u.toString();
    } catch (e) {
      downloadUrl = null;
    }
  }
  // EV24-230: size safe-int z kapem instalatora, nie Infinity.
  const sizeNum = sizeM && sizeM[1].length <= 15 ? Number(sizeM[1]) : null;
  return {
    version: ver[1],
    downloadUrl: downloadUrl,
    size:
      sizeNum != null && Number.isSafeInteger(sizeNum) && sizeNum >= 0 && sizeNum <= 5000000000
        ? sizeNum
        : null,
    releaseDate: dateM ? dateM[1] : '',
  };
}
async function checkForUpdates(manual) {
  if (updateCheckInFlight) return updateCheckInFlight;
  updateCheckInFlight = (async () => {
    try {
      const text = await fetchJson(UPDATE_BASE + '/latest.yml', 10000);
      const feed = parseLatestYml(text);
      store.lastUpdateCheckAt = new Date().toISOString();
      if (!feed) {
        store.lastUpdateCheckMessage =
          'Не удалось прочитать канал обновлений (нет данных о версии).';
        saveStore();
        broadcast();
        return { ok: false, reason: 'no-feed', message: store.lastUpdateCheckMessage };
      }
      // 2.1.8.6: версия+размер .exe из канала — для кнопки «Скачать
      // приложение для ПК». Канал latest.yml — про .exe, его версия
      // не сравнивается с версией сайта: сохраняется всегда, при
      // любом результате сравнения. Размер — байты установщика из
      // latest.yml (поле size), в сайте показывается в мегабайтах.
      // 2.1.9.9: downloadUrl — ТОЛЬКО прямая ссылка на файл .exe из
      // latest.yml. Фолбэка на страницу релиза (releases/latest) больше
      // нет: без прямой ссылки кнопка ведёт на редирект сайта
      // /download/blitz-stats-setup.exe (см. pcDownloadHtml в index.html
      // и vercel.json). Страница GitHub не открывается ни в одном
      // состоянии кнопки.
      store.pcRelease = {
        version: feed.version,
        size: feed.size != null ? feed.size : null,
        downloadUrl: feed.downloadUrl || null,
        checkedAt: store.lastUpdateCheckAt,
      };
      // 2.1.10.14: баннера обновления на сайте больше нет — updateAvailable
      // всегда null (в т.ч. стирается старое значение из localStorage).
      store.updateAvailable = null;
      // ПDL7-230: честное сравнение версии канала с версией сайта,
      // а не всегда «последняя версия».
      const cmp = compareVersions(feed.version, WEB_VERSION);
      store.lastUpdateCheckMessage =
        cmp > 0
          ? 'В канале обновлений версия ' +
            feed.version +
            ' — новее текущей ' +
            WEB_VERSION +
            '. Сайт обновится сам, приложение для ПК можно скачать ниже.'
          : cmp < 0
            ? 'Канал обновлений отстаёт: там ' + feed.version + ', у вас ' + WEB_VERSION + '.'
            : Number.isNaN(cmp)
              ? 'Не удалось сравнить версию канала (' +
                feed.version +
                ') с текущей ' +
                WEB_VERSION +
                '.'
              : 'У вас последняя версия ' + WEB_VERSION;
      saveStore();
      broadcast();
      return { ok: true, update: null, message: store.lastUpdateCheckMessage };
    } catch (e) {
      store.lastUpdateCheckMessage =
        'Не удалось проверить обновления: ' + (e.message || 'нет интернета');
      saveStore();
      broadcast();
      if (!updateCheckRetryTimer)
        updateCheckRetryTimer = setTimeout(
          () => {
            updateCheckRetryTimer = null;
            checkForUpdates(false);
          },
          5 * 60 * 1000,
        );
      return { ok: false, reason: 'check-failed', message: store.lastUpdateCheckMessage };
    } finally {
      updateCheckInFlight = null;
    }
  })();
  return updateCheckInFlight;
}
// ---------- Сессия, цели, экспорт ----------
function newSession() {
  const c = store.career || {};
  store.session = {
    startedAt: new Date().toISOString(),
    baseBattles: c.regularBattles || 0,
    baseDamage:
      c.damageDealt != null ? c.damageDealt : (c.avgDamage || 0) * (c.regularBattles || 0),
    baseWins: c.wins || 0,
    battles: 0,
    damage: 0,
    wins: 0,
  };
  store.sessionBattles = [];
  // CZW29: новая сессия НЕ стирает 120-дневный журнал (тренд/теплокарта); история режется только pruneBattleHistory.
  // 2.1.8.5: новая сессия — и танки сессии заново: старая база сбрасывается,
  // новый снимок танков ставится в фоне (если не успеет — getSessionTanks
  // снимет базу при первом вызове).
  store.sessionTanksBase = null;
  sessionTanksView = null;
  sessionTanksError = null;
  lastSessionTanksFetch = 0;
  saveStore();
  broadcast();
  captureSessionTanksBase();
  return true;
}
// 2.1.8.5: «Сессия по танкам» — какие танки игрались с начала сессии, с
// иконкой, боями, винрейтом и уроном по каждому. Считается как дельта
// tanks/stats от снимка на начало сессии (тот же принцип, что и у
// отслеживания, но база ставится автоматически при выборе аккаунта и при
// сбросе сессии, а не кнопкой «Начать отслеживание»).
function captureSessionTanksBase() {
  if (!store.account) return;
  const k = requireApiKey();
  if (!k.ok) return;
  const acc = store.account,
    career = store.career || {};
  // GE12-230: сессия фиксируется на старте fetch; база сессии A не
  // подписывается startedAt новой сессии B.
  const sessionStartedAt = (store.session && store.session.startedAt) || null;
  fetchTankStats(acc, k.key)
    .then((tanks) => {
      if (!store.account || store.account.account_id !== acc.account_id) return;
      const curStartedAt = (store.session && store.session.startedAt) || null;
      if (curStartedAt !== sessionStartedAt) return;
      store.sessionTanksBase = {
        accountId: acc.account_id,
        startedAt: sessionStartedAt || new Date().toISOString(),
        tanks,
        baseTotal: trackingTotals(career),
      };
      saveStore();
    })
    .catch(() => {
      /* база снимется при первом вызове getSessionTanks */
    });
}
function computeSessionTanksView(curTanks, base) {
  // 2.1.11.3: побед не может быть больше боёв — ни в итоге, ни в строке
  // танка (устаревшая база сессии давала винрейт 1010% в итоге и 200%
  // в строке — тот же класс, что computeTrackingView).
  const totalBattles = bsWx(
    0,
    ((store.career && store.career.regularBattles) || 0) - (base.baseTotal.battles || 0),
  );
  const total = {
    battles: totalBattles,
    wins: bsWn(
      bsWx(0, ((store.career && store.career.wins) || 0) - (base.baseTotal.wins || 0)),
      totalBattles,
    ),
    damage: bsWx(
      0,
      ((store.career && store.career.damageDealt) || 0) - (base.baseTotal.damage || 0),
    ),
  };
  total.winrate = total.battles ? +((100 * total.wins) / total.battles).toFixed(2) : null;
  total.avgDamage = total.battles ? bsWr(total.damage / total.battles) : null;
  const rows = [];
  for (const [id, cur] of bsWe(curTanks || {})) {
    const b0 = (base.tanks && base.tanks[id]) || { battles: 0, wins: 0, damage: 0 };
    const b = bsWx(0, (cur.battles || 0) - (b0.battles || 0));
    if (!b) continue;
    const w = bsWn(bsWx(0, (cur.wins || 0) - (b0.wins || 0)), b);
    const dmg = bsWx(0, (cur.damage || 0) - (b0.damage || 0));
    const meta = (store.tankMeta && store.tankMeta[id]) || {};
    rows.push({
      tankId: bsWN(id),
      name: meta.name || 'Неизвестный танк',
      tier: meta.tier || '',
      nation: meta.nation || '',
      type: meta.type || '',
      image: meta.image || blitzkitTankIcon(id, 'big'),
      imageLarge: meta.imageLarge || blitzkitTankIcon(id, 'big'),
      battles: b,
      wins: w,
      winrate: +((100 * w) / b).toFixed(2),
      damage: dmg,
      avgDamage: bsWr(dmg / b),
      mastery: cur.mastery || 0,
    });
  }
  rows.sort((a, b) => b.battles - a.battles);
  return {
    startedAt: base.startedAt,
    rows,
    total,
    hasBattles: total.battles > 0,
    updatedAt: new Date().toISOString(),
  };
}
async function getSessionTanks(force) {
  if (!store.account)
    return { ok: false, reason: 'no-account', message: 'Сначала выберите аккаунт.' };
  if (sessionTanksInFlight)
    return {
      ok: false,
      reason: 'already-fetching',
      message: 'Обновление уже идёт — подождите секунду.',
    };
  const now = bsWd();
  if (!force && sessionTanksView && now - lastSessionTanksFetch < apiThrottleMs())
    return { ok: true, view: sessionTanksView };
  const k = requireApiKey();
  if (!k.ok) return k;
  sessionTanksInFlight = true;
  try {
    const acc = store.account;
    const tanks = await fetchTankStats(acc, k.key);
    // Нет базы (первый вызов после выбора аккаунта, или сброс) — текущий
    // снимок становится базой, сессия по танкам начинается с этого момента.
    if (!store.sessionTanksBase || store.sessionTanksBase.accountId !== acc.account_id) {
      const career = store.career || {};
      store.sessionTanksBase = {
        accountId: acc.account_id,
        startedAt: (store.session && store.session.startedAt) || new Date().toISOString(),
        tanks,
        baseTotal: trackingTotals(career),
      };
      saveStore();
      sessionTanksView = computeSessionTanksView(tanks, store.sessionTanksBase);
      sessionTanksError = null;
      lastSessionTanksFetch = now;
      saveStore();
      broadcast();
      return { ok: true, view: sessionTanksView, startedNow: true };
    }
    const base = store.sessionTanksBase;
    const playedIds = bsWk(tanks).filter(
      (id) => (tanks[id].battles || 0) - ((base.tanks[id] || {}).battles || 0) > 0,
    );
    if (playedIds.length) await fetchTankMeta(acc, k.key, playedIds);
    sessionTanksView = computeSessionTanksView(tanks, base);
    sessionTanksError = null;
    lastSessionTanksFetch = now;
    saveStore();
    broadcast();
    return { ok: true, view: sessionTanksView };
  } catch (e) {
    sessionTanksError = e.message || 'ошибка сети';
    broadcast();
    return {
      ok: false,
      reason: 'api-error',
      message: 'Не удалось загрузить танки сессии: ' + sessionTanksError,
    };
  } finally {
    sessionTanksInFlight = false;
  }
}
// 2.1.8.5: «Сбросить сессию» — одним нажатием обнулить текущую сессию
// (бои, победы, урон, танки сессии) и начать заново. Карьера не меняется.
// Подтверждение — в кнопке (двойной шаг), сама функция просто сбрасывает.
function resetSession() {
  return newSession();
}
function recordBattle(b) {
  if (!store.career)
    return { ok: false, reason: 'no-account', message: 'Сначала выберите аккаунт.' };
  b = b && typeof b === 'object' ? b : {};
  // CZW27: физический кап урона за бой; win — только boolean true.
  const dmgRaw =
    typeof b.damage === 'number' || (typeof b.damage === 'string' && /^\d+$/.test(b.damage.trim()))
      ? bsWN(b.damage)
      : 0;
  const dmg = bsWi(dmgRaw) ? bsWx(0, bsWn(20000, bsWr(dmgRaw))) : 0;
  const win = b.win === true;
  const tankName = typeof b.tank === 'string' ? b.tank.slice(0, 60) : '';
  if (!store.session || typeof store.session !== 'object')
    store.session = {
      startedAt: new Date().toISOString(),
      baseBattles: 0,
      baseDamage: 0,
      baseWins: 0,
      battles: 0,
      damage: 0,
      wins: 0,
    };
  for (const k of ['battles', 'damage', 'wins'])
    if (typeof store.session[k] !== 'number' || !bsWi(store.session[k]) || store.session[k] < 0)
      store.session[k] = 0;
  if (!bsWa(store.sessionBattles)) store.sessionBattles = [];
  diagNoteBattles(1); // 2.1.11.3: бой, записанный вручную, — тоже в счётчик
  store.session.battles += 1;
  store.session.damage += dmg;
  if (win) store.session.wins += 1;
  store.sessionBattles.push({ at: new Date().toISOString(), damage: dmg, win, tank: tankName });
  const entry = {
    at: new Date().toISOString(),
    battles: 1,
    damage: dmg,
    wins: win ? 1 : 0,
    source: 'manual',
    tank: tankName,
  };
  store.battleHistory = pruneBattleHistory((store.battleHistory || []).concat([entry])); // 2.1.10.23: храним 120 дней, а не последние 30 записей
  let record = false;
  if (dmg > (store.maxBattleDamage || 0)) {
    store.maxBattleDamage = dmg;
    record = true;
    fireCelebration(
      'record',
      'dmg:' + dmg + ':' + entry.at,
      dmg.toLocaleString('ru-RU') + ' урона за бой',
    );
  }
  // 2.2.5: конфетти при победе и сериях побед (вехи 3/5/10).
  if (win) fireCelebration('win', 'win:' + entry.at, 'Победа!');
  {
    const st = currentWinStreak(store.battleHistory);
    if (st === 3 || st === 5 || st === 10)
      fireCelebration('streak', 'streak:' + st + ':' + entry.at, st + ' побед подряд!');
  }
  store.lastBattle = {
    id: bsWd(),
    at: entry.at,
    battles: 1,
    damage: dmg,
    totalDamage: dmg,
    win,
    wins: win ? 1 : 0,
    record,
    tank: tankName,
  };
  for (const k of ['regularBattles', 'wins', 'losses', 'damageDealt'])
    if (typeof store.career[k] !== 'number' || !bsWi(store.career[k]) || store.career[k] < 0)
      store.career[k] = 0;
  store.career.regularBattles += 1;
  if (typeof store.career.totalBattles === 'number' && bsWi(store.career.totalBattles))
    store.career.totalBattles += 1;
  if (win) store.career.wins += 1;
  else store.career.losses += 1;
  store.career.damageDealt += dmg;
  store.career.winrate = +((100 * store.career.wins) / store.career.regularBattles).toFixed(2);
  store.career.avgDamage = bsWr(store.career.damageDealt / store.career.regularBattles);
  saveStore();
  broadcast();
  checkGoalCelebrations();
  return sessionStats();
}
function exportRows() {
  const c = store.career || {};
  const s = sessionStats();
  const t = trackingView && trackingView.total ? trackingView.total : null;
  // EV26-230: niemozliwa kariera (winrate 150, battles -5) nie eksportuje
  // sie jako fakt — walidacja zakresow i relacji wins<=battles.
  const cnt = (v) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : '');
  const pct = (v) => (typeof v === 'number' && isFinite(v) && v >= 0 && v <= 100 ? v : '');
  const avg = (v, cap) => (typeof v === 'number' && isFinite(v) && v >= 0 && v <= cap ? v : '');
  const battles = cnt(c.regularBattles);
  const wins = battles !== '' && cnt(c.wins) !== '' && c.wins <= battles ? c.wins : '';
  const winrate = battles > 0 && wins !== '' ? +((100 * wins) / battles).toFixed(2) : '';
  // IA35-230: total меньше суммы режимов — не факт.
  const rated = cnt(c.ratedBattles);
  const totalRaw = cnt(c.totalBattles);
  const total =
    totalRaw !== '' && (battles === '' || totalRaw >= battles + (rated === '' ? 0 : rated))
      ? totalRaw
      : '';
  const rows = [
    ['Blitz Stats', WEB_VERSION],
    ['Игрок', (store.account && store.account.nickname) || ''],
    ['Дата экспорта', new Date().toLocaleString('ru-RU')],
    [],
    ['Показатель', 'Значение'],
    ['Боёв (обычные)', battles],
    ['Побед', wins],
    ['Винрейт, %', winrate],
    ['Средний урон', avg(c.avgDamage, 20000)],
    ['Точность, %', pct(c.hitRate)],
    ['Выживаемость, %', pct(c.survival)],
    ['Средний опыт', avg(c.avgXp, 10000)],
    ['Среднее время боя, с', avg(c.avgBattleTime, 3600)],
    ['Боёв (рейтинг)', rated],
    ['Всего боёв', total],
    [],
    ['Сессия', ''],
    ['Боёв за сессию', s.battles],
    ['Побед за сессию', s.wins],
    ['Винрейт сессии, %', s.winrate != null ? s.winrate : ''],
    ['Средний урон за сессию', s.avgDamage != null ? s.avgDamage : ''],
  ];
  if (t) {
    const tb = cnt(t.battles);
    const tw = tb !== '' && cnt(t.wins) !== '' && t.wins <= tb ? t.wins : '';
    rows.push(
      [],
      ['Отслеживание', ''],
      ['Боёв', tb],
      ['Побед', tw],
      ['Винрейт, %', tb > 0 && tw !== '' ? +((100 * tw) / tb).toFixed(2) : ''],
      ['Средний урон', avg(t.avgDamage, 20000)],
    );
  }
  (Array.isArray(store.topTanks) ? store.topTanks : [])
    .filter((x) => isPlainObj(x))
    .forEach((x) => {
      const xb = cnt(x.battles);
      const xw = xb !== '' && xb > 0 ? pct(x.winrate) : ''; // IA35-230: 0 боёв — нет винрейта
      rows.push([
        'Топ-танк: ' + (typeof x.name === 'string' ? x.name : '—'),
        (xb === '' ? '—' : xb) +
          ' ' +
          pluralRu(xb === '' ? 0 : xb, 'бой', 'боя', 'боёв') +
          ', ' +
          (xw === '' ? '—' : pctRu(xw)),
      ]);
    });
  return rows;
}
function sanitizeFilePart(v, fallback) {
  const out = String(v == null ? '' : v)
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return out || fallback;
}
function csvCell(value) {
  if (value == null) return '""';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '""';
    let plain = String(value);
    if (/e/i.test(plain)) {
      plain = Number.isInteger(value)
        ? BigInt(value).toString()
        : value.toFixed(20).replace(/0+$/, '').replace(/\.$/, '');
    }
    return '"' + plain.replace('.', ',') + '"';
  }
  let s = String(value).replace(
    /^[\ufeff\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069]+/,
    '',
  ); // DY08: bidi/soft-hyphen/ALM перед формулой
  if (/^\s*[=+\-@\t\r|]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
function buildCsv(rows) {
  const lines = (bsWa(rows) ? rows : []).map((row) =>
    (bsWa(row) ? row : row == null ? [] : [row]).map(csvCell).join(';'),
  );
  return '\ufeff' + lines.join('\r\n') + '\r\n';
}
function downloadFile(name, content, mime) {
  const blob = new Blob([content], { type: mime });
  const a = document.createElement('a');
  // Ник из импортированного пакета не ломает имя файла (/, :, ..).
  a.href = URL.createObjectURL(blob);
  // DY07: reserved-имена Windows, trailing dot/space, bidi/control,
  // длина <=255 с сохранением расширения.
  let dlName = bsWS(name || 'blitz-stats')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\.\./g, '-')
    // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие/bidi вырезаются намеренно
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[. ]+$/, '');
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(dlName)) dlName = '_' + dlName;
  if (dlName.length > 255) {
    const dot = dlName.lastIndexOf('.');
    const ext = dot > 0 && dlName.length - dot <= 16 ? dlName.slice(dot) : '';
    dlName = dlName.slice(0, 255 - ext.length).replace(/[. ]+$/, '') + ext;
  }
  a.download = dlName || 'blitz-stats';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}
async function exportStats(format) {
  const fmt = format === 'csv' ? 'csv' : 'json';
  const defName =
    'blitz-stats-' +
    sanitizeFilePart(store.account ? store.account.nickname : 'export', 'export') +
    '.' +
    fmt;
  try {
    let content;
    if (fmt === 'csv') {
      content = buildCsv(exportRows()); // BOM + CRLF + десятичная запятая + анти-формулы, как в .exe
      downloadFile(defName, content, 'text/csv;charset=utf-8');
    } else {
      // IA06-230: без P1 — локальная чистка секретов, а не identity.
      const localStrip = (value, depth) => {
        if (depth > 32) return null;
        if (Array.isArray(value)) return value.slice(0, 50000).map((v) => localStrip(v, depth + 1));
        if (value && typeof value === 'object') {
          const out = {};
          for (const [k, v] of Object.entries(value)) {
            if (
              /(api_?key|ai_?key|gemini_?key|deepseek|openrouter|application_?id|token|password|passwd|secret|license|licence|hwid|cookie|authorization|credential|(^|_)auth($|_))/i.test(
                k,
              )
            )
              continue;
            out[k] = localStrip(v, depth + 1);
          }
          return out;
        }
        return value;
      };
      const strip =
        typeof P1Features !== 'undefined' && P1Features.stripBundleSecrets
          ? P1Features.stripBundleSecrets
          : localStrip;
      content = JSON.stringify(
        strip(
          {
            exportedAt: new Date().toISOString(),
            version: WEB_VERSION,
            account: store.account,
            career: store.career,
            session: sessionStats(),
            sessionBattles: store.sessionBattles,
            tracking: trackingView,
            topTanks: store.topTanks,
            battleHistory: store.battleHistory,
            dailyProgress: dailyProgress(),
          },
          0,
          50000,
        ),
        null,
        2,
      ); // BL04: strip секретов
      downloadFile(defName, content, 'application/json;charset=utf-8');
    }
    return { ok: true, path: defName };
  } catch (err) {
    return {
      ok: false,
      reason: 'write-failed',
      message: 'Не удалось сохранить файл: ' + (err.message || err),
    };
  }
}
async function exportPng(dataUrl) {
  // DY05/DY06: как desktop — лимит 20МБ, пустой payload и magic PNG.
  if (
    typeof dataUrl !== 'string' ||
    !dataUrl.startsWith('data:image/png;base64,') ||
    dataUrl.length > 20 * 1024 * 1024 ||
    dataUrl.length <= 'data:image/png;base64,'.length
  )
    return { ok: false, reason: 'bad-data', message: 'Не удалось подготовить картинку.' };
  try {
    const bin = atob(dataUrl.slice('data:image/png;base64,'.length));
    if (
      bin.length < 8 ||
      bin.charCodeAt(0) !== 0x89 ||
      bin.charCodeAt(1) !== 0x50 ||
      bin.charCodeAt(2) !== 0x4e ||
      bin.charCodeAt(3) !== 0x47
    )
      return { ok: false, reason: 'bad-data', message: 'Не удалось подготовить картинку.' };
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes], { type: 'image/png' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download =
      'blitz-stats-' +
      sanitizeFilePart(store.account ? store.account.nickname : 'export', 'export') +
      '.png';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 1000);
    return { ok: true, path: a.download };
  } catch (err) {
    return {
      ok: false,
      reason: 'write-failed',
      message: 'Не удалось сохранить картинку: ' + (err.message || err),
    };
  }
}

// ---------- Виджет в браузере ----------
// В .exe виджет — отдельное окно всегда поверх игры. В браузере окно поверх
// игры невозможно, поэтому виджет — компактная плашка-оверлей на странице:
// position:fixed, перетаскивается за любую область, позиция запоминается.
// ?mode=widget — только плашка (для открытия в отдельном окне браузера).
function applyWidgetDrag() {
  if (new URLSearchParams(location.search).get('mode') !== 'widget') return;
  const app = document.getElementById('app');
  if (!app) return;
  let pos = store.widgetPos && typeof store.widgetPos === 'object' ? store.widgetPos : null;
  if (pos && !(Number.isFinite(pos.x) && Number.isFinite(pos.y))) pos = null;
  app.style.position = 'fixed';
  app.style.zIndex = '9999';
  // ПDL7-230: сохранённая позиция вне экрана/NaN не прячет виджет.
  app.style.left =
    Math.max(
      0,
      Math.min(window.innerWidth - 60, pos ? pos.x : Math.max(8, window.innerWidth - 460)),
    ) + 'px';
  app.style.top = Math.max(0, Math.min(window.innerHeight - 30, pos ? pos.y : 12)) + 'px';
  app.style.right = 'auto';
  app.style.margin = '0';
  const wSize = store.settings.widgetSize || 'medium';
  app.style.width = wSize === 'compact' ? '360px' : wSize === 'wide' ? '560px' : '440px';
  app.style.zoom = bsWS((store.settings && store.settings.widgetScale) || 1); // widget-v2 p.8: масштаб 50–200%
  app.style.maxWidth = 'calc(100vw - 16px)';
}
document.addEventListener('pointerdown', (e) => {
  if (new URLSearchParams(location.search).get('mode') !== 'widget') return;
  const strip = e.target && e.target.closest ? e.target.closest('.w-strip') : null;
  if (!strip || (e.target.closest && e.target.closest('button'))) return;
  const app = document.getElementById('app');
  if (!app) return;
  const startX = e.clientX,
    startY = e.clientY;
  const rect = app.getBoundingClientRect();
  const ox = startX - rect.left,
    oy = startY - rect.top;
  e.preventDefault();
  const move = (ev) => {
    app.style.left = Math.max(0, Math.min(window.innerWidth - 60, ev.clientX - ox)) + 'px';
    app.style.top = Math.max(0, Math.min(window.innerHeight - 30, ev.clientY - oy)) + 'px';
  };
  const up = (ev) => {
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', up);
    document.removeEventListener('pointercancel', up); // ПDL7-230
    const r = app.getBoundingClientRect();
    store.widgetPos = { x: bsWr(r.left), y: bsWr(r.top) };
    saveStore();
  };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', up);
  document.addEventListener('pointercancel', up); // ПDL7-230: отмена жеста не течёт слушателями
});

// 2.1.8.3: полный сброс аккаунта — при смене API-ключа и по кнопке
// «Сменить аккаунт». Запомненный ник (settings.nickname) принадлежит
// СТАРОМУ ключу: если его не сбросить, resumeSavedAccount подхватит
// прежнего игрока уже под новым ключом — и сайт откроет не тот аккаунт
// (жалоба: ввёл ключ другого аккаунта — открылся LastLightPro).
// Снапшоты динамики не трогаем: они привязаны к account_id и сами
// по себе текущий аккаунт не подменяют.
function resetAccountState() {
  store.account = null;
  store.career = null;
  store.topTanks = [];
  store.tracking = null;
  trackingView = null;
  store.duo = null;
  duoView = null;
  achievementsView = null;
  achievementsError = null;
  store.achievements = null; // 2.1.9.1
  store.session = {
    startedAt: new Date().toISOString(),
    baseBattles: 0,
    baseDamage: 0,
    baseWins: 0,
    battles: 0,
    damage: 0,
    wins: 0,
  };
  store.sessionBattles = [];
  // Y11: история/снимки/цели прежнего аккаунта не остаются следующему.
  store.battleHistory = [];
  store.lastBattle = null;
  store.snapshots = {};
  store.tankSnapshots = {};
  store.masterySnapshots = {};
  store.watchlist = [];
  store.replayFeed = [];
  store.goals = [];
  store.aiAnalysis = null;
  store.dailyBase = null; // 2.1.9.3: сброс аккаунта — и база дня сбрасывается, чтобы не травить «Сегодня» чужой базой
  // CZW30: знаки/клан/медали/ИИ/рекорды/празднования предшественника не остаются.
  store.masteryByTank = {};
  store.clanStats = null;
  store.medalsFull = null;
  store.aiCoach = null;
  store.maxBattleDamage = 0;
  store.maxBattleFrags = 0;
  store.maxBattleXp = 0;
  store.celebrated = {};
  store.serverSnapshots = null;
  store.lastServerSnapsFetchAt = null;
  store.sessionTanksBase = null;
  store.dailyGoals = { targetBattles: 0, targetWinrate: 0 };
  store.lastMasteryDiag = null;
  store.lastMasteryDiagCache = null;
  store.settings.nickname = '';
  store.settings.accountId = null; // 2.1.10.18: и ID — иначе resume подхватит прежнего игрока без ключа из снимка
}

// ---------- Публичный интерфейс window.blitz (как в preload.js) ----------
window.blitz = {
  getState: async () => getState(),
  gameDay: (d) => gameDay(d), // 2.1.10.23: игровой день (05:00) — для тестов и отладки
  refresh: (force) => refreshStats(!!force),
  setMode: async (m) => {
    if (['regular', 'rated'].includes(m)) store.mode = m;
    saveStore();
    broadcast();
    return true;
  },
  setPeriod: async (p) => {
    if (['session', 'today', 'week', 'month', 'days60', 'year', 'custom', 'all'].includes(p))
      store.period = p; // MAXB1-230
    saveStore();
    broadcast();
    return true;
  },
  // 2.1.10.28 (п.70/56): произвольный период и N для Recent.
  setCustomPeriod: async (from, to) => {
    const ok = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
    if (!ok(from) || !ok(to) || from >= to)
      return { ok: false, message: 'Укажите две даты: начало раньше конца (ГГГГ-ММ-ДД).' };
    store.customPeriod = { from, to };
    store.period = 'custom';
    saveStore();
    broadcast();
    return { ok: true };
  },
  setRecentN: async (n) => {
    store.recentN = RECENT_OPTIONS.includes(bsWN(n)) ? bsWN(n) : 100;
    saveStore();
    broadcast();
    return true;
  },
  // 2.1.10.28 (п.14/191): карточка танка и свежесть энциклопедии.
  getTankProfile: async (tankId) => fetchTankProfile(tankId),
  checkEncyclopedia: async () => fetchEncyclopediaInfo(),
  setWidgetView: async (v) => {
    if (['main', 'session', 'career', 'mini', 'tanks', 'pre', 'post'].includes(v))
      store.widgetView = v;
    saveStore();
    broadcast();
    return true;
  },
  setMuted: async (v) => {
    store.muted = !!v;
    saveStore();
    return true;
  },
  setWidgetMode: async (on) => {
    if (on) {
      if (new URLSearchParams(location.search).get('mode') !== 'widget')
        location.search = '?mode=widget';
    } else if (new URLSearchParams(location.search).get('mode') === 'widget') {
      location.href = location.pathname;
    }
    return true;
  },
  newSession: async () => newSession(),
  resetSession: async () => resetSession(),
  getSessionTanks: async (force) => getSessionTanks(force),
  recordBattle: async (b) => recordBattle(b),
  celebrate: (kind, key) => fireCelebration(kind, key, ''), // отладка/тесты: ручной залп (та же дедупликация, что у реальных событий)
  saveSettings: async (s) => {
    // 2.1.8.3: смена ключа = смена владельца ключа. Введён непустой ключ,
    // отличающийся от сохранённого, — прежний аккаунт сбрасывается вместе
    // с запомненным ником (см. resetAccountState). Тот же ключ — ничего
    // не сбрасываем, resumeSavedAccount работает как раньше. Удаление
    // ключа (пустая строка) аккаунт не трогает: показываются сохранённые
    // данные, как и раньше.
    let keyChanged = false;
    if (s && typeof s.apiKey === 'string') {
      const next = s.apiKey.trim();
      const prev = (store.settings.apiKey || '').trim();
      if (next && next !== prev) {
        keyChanged = true;
        if (prev || store.account || store.settings.nickname) resetAccountState();
      }
      store.settings.apiKey = next;
      // EB23: persist запрашивается после явного сохранения ключа,
      // а не при каждом старте страницы.
      if (next) {
        try {
          if (navigator.storage && navigator.storage.persist)
            navigator.storage.persist().catch(() => {});
        } catch (e) {}
      }
    }
    if (s && typeof s.nickname === 'string') store.settings.nickname = s.nickname;
    if (s && ['eu', 'na', 'asia'].includes(s.region)) store.settings.region = s.region;
    if (
      s &&
      typeof s.theme === 'string' &&
      ['battle', 'metal', 'sunset', 'classic'].includes(s.theme)
    )
      store.settings.theme = s.theme;
    if (s && typeof s.colorScheme === 'string' && ['dark', 'light'].includes(s.colorScheme))
      store.settings.colorScheme = s.colorScheme; // 2.1.10.11: светлая/тёмная схема
    if (
      s &&
      typeof s.uiTheme === 'string' &&
      ['premium', 'military', 'neon', 'light', 'emerald', 'ice'].includes(s.uiTheme)
    )
      store.settings.uiTheme = s.uiTheme; // ПCY-230: 6 тем как в desktop
    if (s && typeof s.colorblind === 'boolean') store.settings.colorblind = s.colorblind; // Premium Look 1.0.0: режим для дальтоников
    if (
      s &&
      typeof s.accent === 'string' &&
      ['orange', 'blue', 'green', 'purple', 'red'].includes(s.accent)
    )
      store.settings.accent = s.accent; // 2.1.10.2: цвет акцента
    if (s && typeof s.uiStyle === 'string' && ['classic', 'rounded', 'strict'].includes(s.uiStyle))
      store.settings.uiStyle = s.uiStyle; // 2.1.10.2: стиль кнопок и шрифта
    if (s && typeof s.animatedBg === 'boolean') store.settings.animatedBg = s.animatedBg; // 2.1.10.0: анимированный фон — только переключателем в настройках, по умолчанию выключен
    if (s && typeof s.bgFxVariant === 'string' && BGFX_VARIANTS.includes(s.bgFxVariant)) {
      store.settings.bgFxVariant = s.bgFxVariant;
      store.settings.animatedBg = s.bgFxVariant !== 'off';
    } // 2.1.10.10: вариант анимированного фона
    if (s && typeof s.aiKey === 'string') store.settings.aiKey = s.aiKey.trim();
    if (s && typeof s.geminiKey === 'string') store.settings.geminiKey = s.geminiKey.trim(); // 2.1.11.0: ключ Gemini (бесплатный, Google AI Studio) — основной ИИ
    if (s && typeof s.ollama === 'boolean') store.settings.ollama = s.ollama; // локальный Ollama: включён — пробуется первым (EB10-230)
    if (s && typeof s.ageConfirmed === 'boolean') {
      store.settings.ageConfirmed = s.ageConfirmed;
      if (s.ageConfirmed) stampConsent();
    } // EB15
    if (s && typeof s.aiEnabled === 'boolean') {
      // ПАИК230 + EB06/14/15
      // Включение ИИ без подтверждения возраста не принимается.
      store.settings.aiEnabled = s.aiEnabled && (ageConfirmedOk() || s.ageConfirmed === true);
      if (store.settings.aiEnabled) stampConsent();
      if (!store.settings.aiEnabled) store.settings.aiInstallId = null; // EB06: отзыв стирает install-id
    }
    if (s && typeof s.betaChannel === 'boolean') store.settings.betaChannel = s.betaChannel; // 2.1.11.0: бета-канал (preview) — только механика, без людей
    if (
      s &&
      typeof s.widgetSize === 'string' &&
      ['compact', 'medium', 'wide'].includes(s.widgetSize)
    )
      store.settings.widgetSize = s.widgetSize;
    if (s && typeof s.widgetOpacity === 'number' && s.widgetOpacity >= 0 && s.widgetOpacity <= 1)
      store.settings.widgetOpacity = s.widgetOpacity; // 2.1.9.6: 0% разрешён — фон виджета полностью прозрачный
    if (
      s &&
      typeof s.widgetStatsOpacity === 'number' &&
      s.widgetStatsOpacity >= 0 &&
      s.widgetStatsOpacity <= 1
    )
      store.settings.widgetStatsOpacity = s.widgetStatsOpacity; // 2.1.9.7: прозрачность статистики — отдельно от фона
    // widget-v2: масштаб / tilt-free / иконки / конструктор строк (автосохранение).
    if (s && s.widgetScale !== undefined) {
      const n = bsWN(s.widgetScale);
      store.settings.widgetScale = bsWi(n) ? bsWn(2, bsWx(0.5, bsWr(n * 20) / 20)) : 1;
    }
    if (s && typeof s.widgetTiltFree === 'boolean')
      store.settings.widgetTiltFree = s.widgetTiltFree;
    if (s && typeof s.widgetIcons === 'boolean') store.settings.widgetIcons = s.widgetIcons;
    if (s && bsWa(s.widgetRows)) {
      const ids = ['winrate', 'damage', 'battles', 'survival', 'streak', 'sessionBattles'];
      const seen = new Set();
      store.settings.widgetRows = s.widgetRows
        .filter((r) => r && ids.includes(r.id) && !seen.has(r.id) && seen.add(r.id))
        .map((r) => ({ id: r.id, on: r.on !== false, sep: r.sep === true }));
    }
    if (s && INTERVAL_OPTIONS.includes(s.refreshIntervalMs))
      store.settings.refreshIntervalMs = s.refreshIntervalMs;
    if (s && typeof s.sound === 'string' && SOUND_VARIANTS.includes(s.sound))
      store.settings.sound = s.sound; // 2.1.10.18: вариант звука уведомлений, 'off' — выключено
    if (s && typeof s.confetti === 'boolean') store.settings.confetti = s.confetti; // 2.2.5: конфетти (по умолчанию вкл)
    if (s && typeof s.errorReporting === 'boolean') {
      // Y08 + EB14/21
      store.settings.errorReporting =
        s.errorReporting && (ageConfirmedOk() || s.ageConfirmed === true);
      if (store.settings.errorReporting) stampConsent();
      if (!s.errorReporting) {
        // EB21: очистка не зависит от загрузки модуля диагностики.
        try {
          if (DIAG) DIAG.clearAll(bsWl());
        } catch (e) {}
        try {
          bsWl().removeItem(ERROR_LOG_KEY);
        } catch (e) {}
        diagCounters = { battlesSeen: 0, refreshes: 0, errors: 0, uptimeSec: 0 };
        diagHistory = [];
        diagResults = [];
        diagLogTail = [];
        errorLog = [];
      }
    }
    if (s && typeof s.soundVolume === 'number' && bsWi(s.soundVolume))
      store.settings.soundVolume = bsWx(0, bsWn(100, bsWr(s.soundVolume)));
    saveStore();
    broadcast();
    return { hasApiKey: !!store.settings.apiKey, keyChanged };
  },
  saveGoal: async (g) => {
    store.goals = (store.goals || []).filter((x) => x.id !== g.id);
    store.goals.push(g);
    if (g && store.career && typeof BlitzCelebrate !== 'undefined') {
      const doneGoals = BlitzCelebrate.goalCompletionEvents([g], store.career);
      if (doneGoals.length)
        markCelebratedSilent('goal', BlitzCelebrate.goalCelebrationKey(doneGoals[0].id));
    }
    saveStore();
    broadcast();
    return true;
  },
  checkUpdates: (manual) => checkForUpdates(!!manual),
  runDiagnostics: async () => runDiagnosticsAndReport('work'), // 2.1.11.3: ручной запуск самодиагностики (+ отчёт о работе)
  getDiagnostics: () => diagnosticsState(), // 2.1.11.3: текущие проверки, история, счётчики — для вкладки «Диагностика»
  sendManualReport: async (text) => {
    // 11 дек 2026: ручной отчёт из формы во вкладке «Диагностика» — в наш приёмник ошибок (вместо GitHub Issues).
    const t = bsWS(text || '').trim();
    if (!t) return { sent: false, reason: 'empty' };
    if (t.length > 2000) return { sent: false, reason: 'too-long' };
    return sendDiagReport('manual-report', {
      name: 'ManualReport',
      message: 'Ручной отчёт пользователя: ' + t,
      stack: '',
    });
  },
  checkApiKey: (k) => checkApiKey(k),
  loadChangelog: () => loadChangelog(),
  searchPlayers: (q, region) => searchPlayers(q, region || store.settings.region || 'eu'),
  searchClans: (q, region) => searchClans(q, region || store.settings.region || 'eu'),
  clanMembers: (clanId, region) => clanMembers(clanId, region || store.settings.region || 'eu'),
  selectAccount: (id, nickname, region) => selectAccount(id, nickname, region),
  resumeSavedAccount: () => resumeSavedAccount(),
  clearAccount: async () => {
    // 2.1.8.3: полный сброс, включая запомненный ник, — иначе экран входа
    // предлагает «продолжить как прежний игрок», а resume подхватит его.
    resetAccountState();
    saveStore();
    broadcast();
    return true;
  },
  // Ключ не нужен, активация всегда «успешна».
  activateLicense: async () => ({
    ok: true,
    message: 'Blitz Stats бесплатен — ключ активации не нужен.',
  }),
  deactivateLicense: async () => ({ ok: true, message: 'Деактивировать нечего.' }),
  startTracking: () => startTracking(),
  refreshTracking: () => refreshTracking(true),
  resetTracking: async () => resetTracking(),
  comparePlayer: (id, nick, region) => comparePlayer(id, nick, region),
  previewPlayer: (id, nick, region) => previewPlayer(id, nick, region),
  // 2.1.10.18: просмотр без ключа — статистика из серверного снимка.
  loadKeyless: (id, nick, region) =>
    loadKeylessAccount(
      id || KEYLESS_ACCOUNT_ID,
      nick || KEYLESS_NICKNAME,
      region || store.settings.region || 'eu',
    ),
  keylessAccount: { id: KEYLESS_ACCOUNT_ID, nickname: KEYLESS_NICKNAME },
  duoStart: (id, nick, region) => startDuoSession(id, nick, region),
  duoRefresh: () => refreshDuo(true),
  duoReset: async () => resetDuoSession(),
  duoStop: async () => stopDuoSession(),
  setTrackingColumns: async (cols) => {
    const ok =
      bsWa(cols) &&
      cols.length > 0 &&
      cols.length <= 8 &&
      cols.every((c) => TRACK_COLUMN_KEYS.includes(c));
    if (!ok) return { ok: false, message: 'Неверный набор столбцов.' };
    store.trackingColumns = cols;
    saveStore();
    broadcast();
    return { ok: true };
  },
  getVehicles: (force) => fetchVehicles(!!force),
  // Вход через Wargaming в статическом сайте невозможен: WG перенаправляет
  // на адрес приложения, а у сайта нет сервера для приёма токена.
  // Кнопки входа в интерфейсе нет намеренно (мёртвая кнопка вводила в
  // заблуждение); здесь честный ответ-заглушка для совместимости API.
  // Вход по API-ключу и поиск по нику работают; в .exe вход через WG есть.
  wgLogin: async () => ({
    ok: false,
    reason: 'web-no-callback',
    message:
      'Вход через Wargaming здесь недоступен: негде принять ответ Wargaming. Используйте вход по API-ключу и поиск по нику.',
  }),
  wgLogout: async () => {
    store.wgAuth = null;
    saveStore();
    broadcast();
    return { ok: true };
  },
  setDailyGoals: async (g) => {
    store.dailyGoals = {
      targetBattles: bsWx(0, parseInt(g && g.targetBattles, 10) || 0),
      targetWinrate: bsWx(0, bsWn(100, parseFloat(g && g.targetWinrate) || 0)),
    };
    saveStore();
    broadcast();
    return { ok: true, goals: store.dailyGoals };
  },
  exportStats: (format) => exportStats(format),
  exportPng: (dataUrl) => exportPng(dataUrl),
  exportBundle: () => exportBundle(),
  importStats: (text) => importStats(text),
  loadAverages: (force) => loadAverages(!!force),
  requestAiCoach: (force) => getAiCoach(!!force),
  fetchClanStats: (clanId, region) => fetchClanStats(clanId, region),
  fetchClanCompare: (a, b, region) => fetchClanCompare(a, b, region),
  fetchMedalsFull: () => fetchMedalsFull(),
  saveWatchlist: (list) => saveWatchlist(list),
  fetchWatchlistStats: () => fetchWatchlistStats(),
  recordTankSnapshots: () => {
    recordTankSnapshots();
    saveStore();
    return true;
  },
  dismissWhatsNew: async () => {
    markWhatsNewSeen();
    broadcast();
    return true;
  },
  markWhatsNewSeen: () => {
    markWhatsNewSeen();
    return true;
  }, // 2.1.10.11: тихий показ — отметить версию показанной сразу при показе модалки
  closeWindow: async () => true,
  widgetHeight: async () => true,
  reloadTopTanks: () => reloadTopTanks(),
  reloadAchievements: async () => {
    // 2.1.9.1: повторная загрузка наград
    if (!store.account)
      return {
        ok: false,
        reason: 'no-account',
        message: 'Аккаунт не выбран — найдите игрока по нику или клану.',
      };
    const k = requireApiKey();
    if (!k.ok) return k;
    return loadAchievements(store.account, k.key);
  },
  aiAnalysis: (force) => getAiAnalysis(force),
  renderAiMarkdown: (t) => renderAiMarkdown(t),
  onState: (cb) => {
    if (typeof cb !== 'function') return () => {};
    if (!stateListeners.includes(cb)) stateListeners.push(cb);
    return () => {
      const i = stateListeners.indexOf(cb);
      if (i >= 0) stateListeners.splice(i, 1);
    };
  },
  onUpdateProgress: (cb) => {
    if (typeof cb !== 'function') return () => {};
    if (!progressListeners.includes(cb)) progressListeners.push(cb);
    return () => {
      const i = progressListeners.indexOf(cb);
      if (i >= 0) progressListeners.splice(i, 1);
    };
  },
};

// ---------- Авто-проверка обновлений (при загрузке + каждые 6 часов) ----------
// Тихая: баннер появляется только если найдена версия новее WEB_VERSION.
(function autoUpdateCheck() {
  const last = store.lastUpdateCheckAt ? Date.parse(store.lastUpdateCheckAt) : 0;
  if (!last || bsWd() - last > UPDATE_CHECK_MS) checkForUpdates(false);
  setInterval(() => checkForUpdates(false), UPDATE_CHECK_MS);
})();
// 2.1.11.3: самодиагностика — при загрузке (через 5 с, чтобы не мешать
// первой загрузке данных), затем каждые 5 минут вместе с отчётом о работе.
// EB07: автоматические сетевые проверки — только при включённой
// отправке отчётов (согласие); ручная кнопка «Проверить сейчас»
// работает всегда.
setTimeout(() => {
  if (diagEnabled()) runDiagnosticsAndReport(null);
}, 5000);
setInterval(
  () => {
    if (diagEnabled()) runDiagnosticsAndReport('work');
  },
  5 * 60 * 1000,
);
// ПБК10/11-230: persist против ITP/eviction (Safari чистит storage после
// ~7 дней без визита — «пропал ключ» только на iPhone) и bfcache:
// возврат из back/forward-кэша показывает данные на момент ухода, поэтому
// при persisted честно перечитываем статистику, а не рисуем старьё.
// EB23: navigator.storage.persist() при старте больше не запрашивается
// (см. saveSettings: запрос после явного сохранения ключа).
window.addEventListener('pageshow', (event) => {
  if (event && event.persisted) {
    try {
      refreshStats(false);
    } catch (e) {
      /* bfcache-refresh best-effort */
    }
    try {
      broadcast();
    } catch (e) {
      /* bfcache-render best-effort */
    }
  }
});
// Применить позицию виджета после каждого ре-рендера.
stateListeners.push(() => {
  setTimeout(applyWidgetDrag, 0);
});
setTimeout(applyWidgetDrag, 0);
