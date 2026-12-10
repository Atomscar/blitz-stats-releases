// Blitz Stats — клиент серверных лицензий v2 для .exe (main-процесс).
// СТАТУС 2.2.5: флаг USE_SERVER_LICENSE=true, НО сервер пока НЕ настроен
// (SERVER_URL и PUBLIC_KEY_JWK ниже — плейсхолдеры, Worker не задеплоен).
// Поэтому main.js при отказе сервера (server_unreachable) НЕ роняет
// активацию, а делает локальную привязку к HWID через hwid-license.js
// (см. hwid-WIRING.md). После деплоя Worker и вшивания реальных значений
// сервер становится источником истины: PRO — только после успешной
// проверки на сервере (п.24, п.252), локальный fallback — только при
// недоступности сети, а жёсткие отказы (revoked, bound_to_other_pc)
// fallback НЕ получают.
//
// Что делает модуль:
//   - POST /license/activate|validate|deactivate на Worker;
//   - подписанный Ed25519-токен офлайн: проверка подписи публичным ключом
//     (Node crypto), grace 14 дней, хранение через safeStorage;
//   - экспорт/импорт резервной копии лицензии (.blitz-license, п.90):
//     в файле — только keyId + подписанный токен, НЕ сам ключ;
//   - отпечаток — только из fingerprint.js (hwid-v1); machineId()/machineIdStable()
//     из main.js при включении удаляются (в них MAC/hostname/username — запрет п.585).
//
// Зависимости инжектятся (fetch, safeStorage, fs) — для тестов без Electron.
'use strict';

const crypto = require('node:crypto');

const USE_SERVER_LICENSE = true; // 2.2.5: включён; fallback — локальная HWID-привязка (hwid-license.js).
const SERVER_URL = '__LICENSE_SERVER_URL__'; // напр. https://licenses.blitz-stats.example
const PUBLIC_KEY_JWK = '__ED25519_PUBLIC_KEY_JWK__'; // публичный ключ, не секрет
const GRACE_MS = 14 * 24 * 60 * 60 * 1000;
const OFFLINE_TOKEN_KEY = 'blitz-stats-license-token-v2';

function b64urlToBuffer(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return Buffer.from(s, 'base64');
}

/** Проверка подписи офлайн-токена публичным ключом Ed25519. */
function verifyOfflineToken(token, publicKeyJwk) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 2) return { valid: false, reason: 'bad_token' };
    const payload = JSON.parse(b64urlToBuffer(parts[0]).toString('utf8'));
    const key = crypto.createPublicKey({ key: publicKeyJwk, format: 'jwk' });
    const valid = crypto.verify(null, Buffer.from(parts[0], 'utf8'), key, b64urlToBuffer(parts[1]));
    if (!valid) return { valid: false, reason: 'bad_signature' };
    if (payload.exp && Date.now() > payload.exp)
      return { valid: false, reason: 'token_expired', payload };
    return { valid: true, payload };
  } catch (e) {
    return { valid: false, reason: 'bad_token' };
  }
}

async function postJson(deps, path, body, timeoutMs) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs || 8000);
  try {
    const res = await deps.fetch(SERVER_URL + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

/** Активация PRO через сервер. Возвращает { ok, token?, message? }. */
async function activateViaServer(deps, key, fingerprint) {
  if (!USE_SERVER_LICENSE) return { ok: false, reason: 'server_license_disabled' };
  let data;
  try {
    data = await postJson(deps, '/license/activate', {
      key,
      fingerprint: fingerprint.fingerprint,
      components: fingerprint.components,
    });
  } catch (e) {
    return {
      ok: false,
      reason: 'server_unreachable',
      message: 'Сервер лицензий недоступен. Проверьте интернет и попробуйте ещё раз.',
    };
  }
  if (!data.ok) {
    const messages = {
      unknown_key: 'Ключ неверный, проверьте и попробуйте ещё раз',
      revoked: 'Этот ключ аннулирован продавцом. Обратитесь к продавцу.',
      bound_to_other_pc: 'Этот ключ уже активирован на другом ПК. Для переноса напишите продавцу.',
      rate_limited: 'Слишком много попыток. Подождите 10 минут.',
      trial_expired: 'Пробный период закончился.',
      email_verification_required: 'Нужна проверка email — напишите продавцу.',
      frozen: 'Ключ временно заморожен из-за подозрительной активности. Напишите продавцу.',
    };
    return {
      ok: false,
      reason: data.reason || 'unknown',
      message: messages[data.reason] || 'Не удалось активировать ключ.',
    };
  }
  const v = verifyOfflineToken(data.token, deps.publicKeyJwk || PUBLIC_KEY_JWK);
  if (!v.valid)
    return {
      ok: false,
      reason: 'bad_server_token',
      message: 'Сервер вернул повреждённый токен. Попробуйте ещё раз.',
    };
  deps.safeStorage.set(OFFLINE_TOKEN_KEY, data.token);
  return { ok: true, token: data.token, plan: data.plan || 'pro' };
}

/** Проверка при запуске: сначала офлайн-токен, потом онлайн-валидация. */
async function checkLicenseAtStartup(deps, key, fingerprint) {
  if (!USE_SERVER_LICENSE) return { source: 'local', pro: null }; // локальный режим — решает main.js
  const stored = deps.safeStorage.get(OFFLINE_TOKEN_KEY);
  if (stored) {
    const v = verifyOfflineToken(stored, deps.publicKeyJwk || PUBLIC_KEY_JWK);
    if (v.valid) {
      // Токен живой — PRO сразу, онлайн-проверка фоном (не блокирует запуск).
      return { source: 'offline_token', pro: true, plan: v.payload.plan, expiresAt: v.payload.exp };
    }
  }
  if (!key) return { source: 'none', pro: false };
  try {
    const data = await postJson(deps, '/license/validate', {
      key,
      fingerprint: fingerprint.fingerprint,
      components: fingerprint.components,
    });
    if (data.ok && data.token) {
      deps.safeStorage.set(OFFLINE_TOKEN_KEY, data.token);
      return { source: 'server', pro: true, plan: data.plan };
    }
    return { source: 'server', pro: false, reason: data.reason || 'unknown' };
  } catch (e) {
    // Нет сети и нет живого токена — PRO недоступен, Free-режим, данные целы.
    return { source: 'offline_no_token', pro: false, reason: 'server_unreachable' };
  }
}

/** Деактивация этого ПК через сервер (тратит 1 из 2 сбросов в год). */
async function deactivateViaServer(deps, key, fingerprint) {
  if (!USE_SERVER_LICENSE) return { ok: false, reason: 'server_license_disabled' };
  try {
    const data = await postJson(deps, '/license/deactivate', {
      key,
      fingerprint: fingerprint.fingerprint,
      components: fingerprint.components,
    });
    if (data.ok) deps.safeStorage.remove(OFFLINE_TOKEN_KEY);
    return data;
  } catch (e) {
    return { ok: false, reason: 'server_unreachable' };
  }
}

/** Экспорт резервной копии лицензии (.blitz-license, п.90). */
function exportLicenseFile(deps, filePath, keyId, token) {
  const payload = {
    format: 'blitz-license-v1',
    app: 'Blitz Stats',
    keyId: keyId || null,
    token: token || null, // подписанный офлайн-токен; сам ключ в файл НЕ пишется
    exportedAt: new Date().toISOString(),
    note: 'Резервная копия лицензии. Сам ключ здесь НЕ хранится — при потере ключа запросите повторную отправку на email покупки (страница «Не пришёл ключ»).',
  };
  deps.fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');
  return { ok: true, filePath };
}

/** Импорт .blitz-license: возвращает токен (проверяется при запуске). */
function importLicenseFile(deps, filePath) {
  const raw = deps.fs.readFileSync(filePath, 'utf8');
  const data = JSON.parse(raw);
  if (data.format !== 'blitz-license-v1' || !data.token) {
    return {
      ok: false,
      reason: 'bad_file',
      message: 'Это не файл резервной копии лицензии Blitz Stats.',
    };
  }
  const v = verifyOfflineToken(data.token, deps.publicKeyJwk || PUBLIC_KEY_JWK);
  if (!v.valid)
    return { ok: false, reason: v.reason, message: 'Токен в файле повреждён или просрочен.' };
  deps.safeStorage.set(OFFLINE_TOKEN_KEY, data.token);
  return { ok: true, keyId: data.keyId, plan: v.payload.plan, expiresAt: v.payload.exp };
}

module.exports = {
  USE_SERVER_LICENSE,
  SERVER_URL,
  GRACE_MS,
  OFFLINE_TOKEN_KEY,
  verifyOfflineToken,
  activateViaServer,
  checkLicenseAtStartup,
  deactivateViaServer,
  exportLicenseFile,
  importLicenseFile,
};
