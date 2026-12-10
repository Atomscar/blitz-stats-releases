// sentry-init.js — инициализация Sentry (crash reporting) для Blitz Stats.
// НОВЫЙ ФАЙЛ: положить рядом с main.js — в src-build/sentry-init.js
// и добавить 'sentry-init.js' в build.files корневого package.json.
//
// ── Главное правило ──────────────────────────────────────────────────────
// Сбор отчётов о сбоях — ТОЛЬКО opt-in: по умолчанию ВЫКЛЮЧЕН, включается
// только вручную — Настройки → Остальное → «Отправлять отчёты о сбоях».
// Без галочки пользователя Sentry не инициализируется и ничего никуда
// не отправляет. Выключение галочки останавливает отправку в той же сессии.
//
// ── Откуда берётся DSN (и чего здесь НЕТ) ───────────────────────────────
// В этом файле НЕТ DSN и нет никаких ключей — и быть не должно.
// DSN берётся в таком порядке:
//   1) файл sentry-dsn.json рядом с main.js — его создаёт СБОРКА из
//      секрета GitHub Actions SENTRY_DSN (см. build-release-fragment.yml).
//      Файл НЕ коммитится (.gitignore) и НЕ лежит в репозитории.
//   2) переменная окружения SENTRY_DSN — только для локального запуска
//      из исходников (npm start), для отладки.
//   3) ничего нет — Sentry не включается, в настройках показывается
//      «Sentry пока не настроен в этой сборке», приложение работает как раньше.
//
// Честно про DSN в готовом .exe: DSN — это публичный адрес-приёмник
// (как адрес почтового ящика), а не секретный ключ: по нему нельзя
// прочитать данные, потратить деньги или зайти в аккаунт Sentry.
// В собранный .exe он попадает неизбежно — так устроены все клиентские
// SDK: без адреса в приложении отчёт некуда отправлять. Правило «не в
// репозитории» нужно, чтобы DSN нельзя было подменить/заспамить через
// публичный код и чтобы его не индексировали поисковики. Защита от спама —
// на стороне Sentry: лимит тарифа Developer (5 000 ошибок/мес, сверх
// лимита события просто отбрасываются, списаний нет) + Spike Protection
// и лимит ключа в настройках проекта (см. SENTRY-SETUP.md).
//
// ── Что отправляется (и что — никогда) ────────────────────────────────────
// Только техническая информация о сбое: текст/стек ошибки, версия
// приложения, версия Electron/Chromium, версия Windows.
// НИКОГДА: ник, account_id, ключ Wargaming API, лицензионный ключ,
// ключ ИИ, статистика. beforeSend ниже вычищает всё похожее на ключи
// из события, хлебных крошек и URL — даже если SDK что-то подхватит сам.
// sendDefaultPii: false — SDK не собирает IP/username и подобное.
// Трассировка производительности и Session Replay ВЫКЛЮЧЕНЫ
// (tracesSampleRate: 0, replays*: 0) — чтобы не тратить квоту 5 000
// событий и не записывать экран пользователя.
//
// ── Если SDK нет или сломался ────────────────────────────────────────────
// Весь require/init — в try/catch. Нет @sentry/electron в сборке,
// кривой DSN, нет сети — приложение просто работает без Sentry,
// как раньше. Sentry никогда не должен ронять Blitz Stats.
'use strict';
const fs = require('fs');
const path = require('path');

let sdk = null; // загруженный @sentry/electron (null — не загружен)
let active = false; // true — Sentry инициализирован и галочка включена
let configured = false; // true — найден валидный DSN (для подсказки в настройках)
let warnedNoSdk = false;

// Ключи/значения, которые никогда не должны попасть в отчёт.
const SECRET_KEY_RE =
  /apikey|api_key|aikey|application_id|access_token|license|password|secret|token|auth/i;
// Wargaming application_id — 32 hex-символа подряд (и похожие ключи).
const HEX32_RE = /[0-9a-f]{32}/gi;

function readDsn() {
  // 1) sentry-dsn.json — создаётся сборкой из секрета SENTRY_DSN.
  try {
    const p = path.join(__dirname, 'sentry-dsn.json');
    if (fs.existsSync(p)) {
      const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
      const dsn = raw && typeof raw.dsn === 'string' ? raw.dsn.trim() : '';
      if (dsn) return dsn;
    }
  } catch (e) {
    /* нет файла / битый JSON — пробуем env */
  }
  // 2) env — только локальный запуск из исходников.
  if (process.env.SENTRY_DSN && typeof process.env.SENTRY_DSN === 'string') {
    return process.env.SENTRY_DSN.trim();
  }
  return '';
}

function looksLikeDsn(dsn) {
  return typeof dsn === 'string' && dsn.startsWith('https://') && dsn.indexOf('@') > 8;
}

function scrubValue(value, seen) {
  if (typeof value === 'string') {
    return value.replace(HEX32_RE, '[скрыто: похож на ключ]');
  }
  if (value && typeof value === 'object') {
    if (seen.has(value)) return '[цикл]';
    seen.add(value);
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) value[i] = scrubValue(value[i], seen);
    } else {
      for (const k of Object.keys(value)) {
        if (SECRET_KEY_RE.test(k)) value[k] = '[скрыто]';
        else value[k] = scrubValue(value[k], seen);
      }
    }
    seen.delete(value);
  }
  return value;
}

// beforeSend: последний рубеж — чистим событие перед отправкой.
// Если галочку выключили, а SDK ещё не успел закрыться — отбрасываем.
function beforeSend(event) {
  if (!active) return null;
  try {
    if (event) {
      if (event.request && event.request.url) {
        event.request.url = String(event.request.url).replace(HEX32_RE, '[скрыто]');
      }
      if (event.user) delete event.user; // никакого пользователя — даже анонимного id
      scrubValue(event, new Set());
    }
  } catch (e) {
    /* чистка не должна ронять отправку */
  }
  return event;
}

function initSentry(opts) {
  const o = opts || {};
  if (o.enabled !== true) return { enabled: false, reason: 'opt-in-off' };
  if (active && sdk) return { enabled: true, reason: 'already-active' };

  const dsn = readDsn();
  configured = looksLikeDsn(dsn);
  if (!configured) return { enabled: false, reason: 'no-dsn' };

  try {
    sdk = require('@sentry/electron');
  } catch (e) {
    if (!warnedNoSdk) {
      warnedNoSdk = true;
      try {
        console.log('[sentry] @sentry/electron не установлен — отчёты о сбоях выключены');
      } catch (e2) {}
    }
    return { enabled: false, reason: 'no-sdk' };
  }

  try {
    active = true; // beforeSend смотрит на этот флаг
    sdk.init({
      dsn: dsn,
      release: 'blitz-stats@' + (o.version || 'unknown'),
      environment: 'production',
      sendDefaultPii: false,
      tracesSampleRate: 0, // без трейсинга — экономим квоту
      replaysSessionSampleRate: 0, // без записи сессий
      replaysOnErrorSampleRate: 0, // без записи экрана при ошибке
      maxBreadcrumbs: 30,
      normalizeDepth: 6,
      beforeSend: beforeSend,
      beforeBreadcrumb: function (crumb) {
        if (!active) return null;
        try {
          scrubValue(crumb, new Set());
        } catch (e) {
          /* ignore */
        }
        return crumb;
      },
    });
    try {
      sdk.setTag('app.channel', 'stable');
    } catch (e) {
      /* ignore */
    }
    // Хук для main.js: его обработчик uncaughtException зарегистрирован
    // раньше SDK и выйдет с кодом 1 — без этого хука событие не успело
    // бы уйти в Sentry. flush(1500) ждёт отправки максимум 1.5 с.
    try {
      global.__blitzFlushBeforeExit = function () {
        try {
          return sdk && typeof sdk.flush === 'function' ? sdk.flush(1500) : Promise.resolve(true);
        } catch (e) {
          return Promise.resolve(false);
        }
      };
    } catch (e) {
      /* ignore */
    }
    // Одно info-событие при включении — чтобы владелец увидел в Sentry,
    // что связка «галочка → DSN → дашборд» работает, не дожидаясь сбоя.
    try {
      sdk.captureMessage('crash-reporting enabled (opt-in)', 'info');
    } catch (e) {
      /* ignore */
    }
    return { enabled: true, reason: 'ok' };
  } catch (e) {
    active = false;
    try {
      console.log('[sentry] init failed:', e && e.message);
    } catch (e2) {}
    return { enabled: false, reason: 'init-failed' };
  }
}

// Вызывается из save-settings при каждом изменении галочки.
function applyCrashReportingPref(enabled, version) {
  if (enabled === true) return initSentry({ version: version, enabled: true });
  active = false; // beforeSend сразу начнёт отбрасывать события
  try {
    if (global.__blitzFlushBeforeExit) delete global.__blitzFlushBeforeExit;
  } catch (e) {
    /* ignore */
  }
  if (sdk) {
    try {
      if (typeof sdk.close === 'function') sdk.close();
    } catch (e) {
      /* ignore */
    }
    try {
      const c = typeof sdk.getClient === 'function' ? sdk.getClient() : null;
      if (c && typeof c.close === 'function') c.close();
    } catch (e) {
      /* ignore */
    }
  }
  return { enabled: false, reason: 'opt-in-off' };
}

function isSentryActive() {
  return active;
}

// Отправка непойманного исключения из main.js: его обработчик
// uncaughtException зарегистрирован раньше SDK, поэтому без явного
// вызова событие в Sentry не попало бы (процесс выходит с кодом 1).
// No-op, когда opt-in выключен или SDK не инициализирован.
function captureException(err) {
  if (!active || !sdk) return;
  try {
    sdk.captureException(err);
  } catch (e) {
    /* ignore */
  }
}

// Есть ли в сборке валидный DSN (для подсказки в настройках).
// Проверяет файл/env один раз при первом вызове, без инициализации SDK.
function isSentryConfigured() {
  if (configured) return true;
  configured = looksLikeDsn(readDsn());
  return configured;
}

module.exports = {
  initSentry,
  applyCrashReportingPref,
  isSentryActive,
  isSentryConfigured,
  captureException,
};
