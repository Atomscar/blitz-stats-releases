// Blitz Stats — тесты вариантов ключей по дням (2.2.7).
// Запуск: node --test tools/license-duration.test.cjs  (минимум 3 прогона)
// Проверяет ЖИВЫЕ модули src-build/: server-license-v2.js, hwid-license.js.
// Моки: fetch (Worker), время — только инжектом (nowMs); реальный сервер
// не нужен (он проверяется отдельно в tools/e2e-test.cjs пакета лицензий).
// Никаких реальных ключей: ключ для активации — заведомо фейковый
// плейсхолдер, Ed25519-пара генерируется в тесте эфемерно.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const serverLicense = requireHere('../server-license-v2.js');
const hwid = requireHere('../hwid-license.js');
const Fingerprint = requireHere('../fingerprint.js');
// Фаза31: fingerprint фикстуры = combinedHash(components), иначе
// несогласованная идентичность честно режется как слабый отпечаток (OZ06).
const FP_COMPONENTS = { board: 'b'.repeat(64), disk: 'c'.repeat(64), uuid: 'd'.repeat(64) };
const FP_HASH = Fingerprint._combinedHash(FP_COMPONENTS);

const DAY_MS = 24 * 60 * 60 * 1000;
// «Сейчас» — реальное время загрузки теста: activateViaServer/
// checkLicenseAtStartup считают daysLeft от Date.now(), фиксированная
// дата превращается в бомбу времени (30 → 29 на следующий день).
const NOW = Date.now();
const FAKE_KEY = 'BS-FAKE-KEY-TEST-0001'; // заведомо фейковый плейсхолдер, не секрет

// --- Эфемерная Ed25519-пара (как у Worker): подпись токенов в тесте --------
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const pubJwk = publicKey.export({ format: 'jwk' });

function b64url(buf) {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}
function signToken(payload) {
  const body = b64url(Buffer.from(JSON.stringify(payload), 'utf8'));
  const sig = crypto.sign(null, Buffer.from(body, 'utf8'), privateKey);
  return body + '.' + b64url(sig);
}
function tokenPayload(expiresAt, expOffsetMs, plan) {
  return {
    typ: 'license',
    aud: 'blitz-stats-license',
    kid: 'ed25519-1',
    keyId: crypto
      .createHash('sha256')
      .update('license-key:' + FAKE_KEY.toUpperCase().replace(/[^A-Z0-9]/g, ''), 'utf8')
      .digest('hex')
      .slice(0, 16),
    plan: plan || 'pro',
    fingerprint: FP_HASH,
    components: FP_COMPONENTS,
    iat: NOW,
    exp: NOW + (expOffsetMs !== undefined ? expOffsetMs : 14 * DAY_MS),
    expiresAt: expiresAt === undefined ? null : expiresAt,
  };
}
function mockDeps(responses) {
  const store = {};
  return {
    fetch: async (url) => {
      const path = String(url).replace(serverLicense.SERVER_URL, '');
      const body = responses[path];
      if (!body) throw new Error('no mock for ' + path);
      return { json: async () => (typeof body === 'function' ? body() : body) };
    },
    safeStorage: {
      get: (k) => (store[k] != null ? store[k] : null),
      set: (k, v) => {
        store[k] = v;
      },
      remove: (k) => {
        delete store[k];
      },
    },
    fs: require('node:fs'),
    fingerprint: {
      fingerprint: FP_HASH,
      components: FP_COMPONENTS,
      available: 3,
    },
    publicKeyJwk: pubJwk,
    _store: store,
  };
}
const FP = {
  fingerprint: FP_HASH,
  components: FP_COMPONENTS,
  available: 3,
};

// ---------- 1. daysLeftUntil: математика остатка -----------------------------
test('1. daysLeftUntil: +30д=30, +5ч=1, +25ч=2, прошлое=0, null=null', () => {
  assert.equal(serverLicense.daysLeftUntil(NOW + 30 * DAY_MS, NOW), 30);
  assert.equal(serverLicense.daysLeftUntil(NOW + 5 * 60 * 60 * 1000, NOW), 1);
  assert.equal(serverLicense.daysLeftUntil(NOW + 25 * 60 * 60 * 1000, NOW), 2);
  assert.equal(serverLicense.daysLeftUntil(NOW - 1000, NOW), 0);
  assert.equal(serverLicense.daysLeftUntil(NOW, NOW), 0);
  assert.equal(serverLicense.daysLeftUntil(NOW + 365 * DAY_MS, NOW), 365);
  assert.equal(serverLicense.daysLeftUntil(NOW + 180 * DAY_MS, NOW), 180);
  assert.equal(serverLicense.daysLeftUntil(null, NOW), null);
  assert.equal(serverLicense.daysLeftUntil(undefined, NOW), null);
});

// ---------- 2. formatLicenseRemaining: все состояния -------------------------
test('2. formatLicenseRemaining: perpetual/active/expires_today/expired', () => {
  const perp = serverLicense.formatLicenseRemaining(null, NOW);
  assert.equal(perp.kind, 'perpetual');
  assert.equal(perp.daysLeft, null);
  assert.equal(perp.dateText, null);

  const act = serverLicense.formatLicenseRemaining(NOW + 30 * DAY_MS, NOW);
  assert.equal(act.kind, 'active');
  assert.equal(act.daysLeft, 30);
  assert.match(act.dateText, /^\d{2}\.\d{2}\.\d{4}$/); // дд.мм.гггг

  const tomorrow = serverLicense.formatLicenseRemaining(NOW + DAY_MS, NOW);
  assert.equal(tomorrow.kind, 'active');
  assert.equal(tomorrow.daysLeft, 1);

  // Истекает сегодня: полдень локального дня +5ч — тот же день в любом
  // часовом поясе и в любое время запуска теста (NOW+5ч вечером = завтра).
  const noon = new Date();
  noon.setHours(12, 0, 0, 0);
  const today = serverLicense.formatLicenseRemaining(
    noon.getTime() + 5 * 60 * 60 * 1000,
    noon.getTime(),
  );
  assert.equal(today.kind, 'expires_today');
  assert.equal(today.dateText, noon.toLocaleDateString('ru-RU'));

  const exp = serverLicense.formatLicenseRemaining(NOW - DAY_MS, NOW);
  assert.equal(exp.kind, 'expired');
  assert.equal(exp.daysLeft, 0);
  assert.equal(exp.dateText, new Date(NOW - DAY_MS).toLocaleDateString('ru-RU'));

  const bad = serverLicense.formatLicenseRemaining('not-a-date', NOW);
  assert.equal(bad.kind, 'unknown'); // ПЛИЦ2: мусорный срок — не бессрочность
});

// ---------- 3. resolveKeyExpiry: приоритет источников ------------------------
test('3. resolveKeyExpiry: токен важнее сохранённого, оба null — бессрочно', () => {
  const a = serverLicense.resolveKeyExpiry({
    tokenValid: true,
    tokenExpiresAt: NOW + 30 * DAY_MS,
    storedExpiresAt: NOW + 180 * DAY_MS,
    nowMs: NOW,
  });
  assert.equal(a.keyExpiresAt, NOW + 30 * DAY_MS);
  assert.equal(a.expired, false);

  const b = serverLicense.resolveKeyExpiry({
    tokenValid: false,
    tokenExpiresAt: null,
    storedExpiresAt: NOW + 180 * DAY_MS,
    nowMs: NOW,
  });
  assert.equal(b.keyExpiresAt, NOW + 180 * DAY_MS);
  assert.equal(b.expired, false);

  const c = serverLicense.resolveKeyExpiry({
    tokenValid: true,
    tokenExpiresAt: null,
    storedExpiresAt: null,
    nowMs: NOW,
  });
  assert.equal(c.keyExpiresAt, null);
  assert.equal(c.expired, false);

  const d = serverLicense.resolveKeyExpiry({
    tokenValid: true,
    tokenExpiresAt: NOW - 1000,
    storedExpiresAt: NOW + 30 * DAY_MS,
    nowMs: NOW,
  });
  assert.equal(d.expired, true); // токен говорит «истёк» — важнее сохранённого

  const e = serverLicense.resolveKeyExpiry({
    tokenValid: false,
    tokenExpiresAt: null,
    storedExpiresAt: NOW - 1000,
    nowMs: NOW,
  });
  assert.equal(e.expired, true); // сохранённый срок тоже ловится без токена
});

// ---------- 4. verifyOfflineToken: expiresAt в payload + nowMs ---------------
test('4. verifyOfflineToken: expiresAt читается, истёкший — token_expired, подделка — bad_signature', () => {
  const tok = signToken(tokenPayload(NOW + 30 * DAY_MS));
  const v = serverLicense.verifyOfflineToken(tok, pubJwk, NOW);
  assert.equal(v.valid, true);
  assert.equal(v.payload.expiresAt, NOW + 30 * DAY_MS);

  const expiredTok = signToken(tokenPayload(NOW + 30 * DAY_MS, -1000)); // exp в прошлом
  const v2 = serverLicense.verifyOfflineToken(expiredTok, pubJwk, NOW);
  assert.equal(v2.valid, false);
  assert.equal(v2.reason, 'token_expired');

  const parts = tok.split('.');
  // Детерминированная подделка: переворот байта подписи ('A'+slice(1) —
  // no-op, если подпись случайно начинается с 'A', ~1/64).
  const sigBytes = Buffer.from(parts[1], 'base64url');
  sigBytes[0] ^= 0xff;
  const tampered = parts[0] + '.' + sigBytes.toString('base64url');
  const v3 = serverLicense.verifyOfflineToken(tampered, pubJwk, NOW);
  assert.equal(v3.valid, false);
  assert.equal(v3.reason, 'bad_signature');

  // nowMs: тот же токен при «откате часов» назад — валиден, при будущем
  // времени после exp — token_expired (проверка уважает переданное время).
  // ПЛИЦ2-230: iat из будущего дальше скоса часов — токен не валиден;
  // откат в пределах скоса (1ч) валидность не ломает.
  const v4 = serverLicense.verifyOfflineToken(tok, pubJwk, NOW - 30 * DAY_MS);
  assert.equal(v4.valid, false);
  assert.equal(serverLicense.verifyOfflineToken(tok, pubJwk, NOW - 60 * 60 * 1000).valid, true);
  const v5 = serverLicense.verifyOfflineToken(tok, pubJwk, NOW + 15 * DAY_MS);
  assert.equal(v5.valid, false);
  assert.equal(v5.reason, 'token_expired');
});

// ---------- 5. activateViaServer: все ветки с моком fetch --------------------
test('5. activateViaServer: 30 дней → keyExpiresAt/daysLeft; expired → отказ; perpetual → null', async () => {
  const exp30 = NOW + 30 * DAY_MS;
  // ПAN3-230: план берётся из подписанного токена, не из поля ответа.
  const tok30 = signToken(tokenPayload(exp30, undefined, 'pro-30'));
  const deps30 = mockDeps({
    '/license/activate': {
      ok: true,
      token: tok30,
      plan: 'pro-30',
      expiresAt: exp30,
      daysLeft: 30,
      serverTime: NOW,
    },
  });
  const r30 = await serverLicense.activateViaServer(deps30, FAKE_KEY, FP);
  assert.equal(r30.ok, true);
  assert.equal(r30.plan, 'pro-30');
  assert.equal(r30.keyExpiresAt, exp30);
  assert.equal(r30.daysLeft, 30);
  assert.equal(r30.token, tok30); // CJ03: токен пишет вызывающий, не модуль
  assert.equal(deps30._store[serverLicense.OFFLINE_TOKEN_KEY], undefined);

  const depsExp = mockDeps({
    '/license/activate': { ok: false, reason: 'expired', expiresAt: NOW - DAY_MS },
  });
  const rExp = await serverLicense.activateViaServer(depsExp, FAKE_KEY, FP);
  assert.equal(rExp.ok, false);
  assert.equal(rExp.reason, 'expired');
  assert.match(rExp.message, /истёк/);
  assert.equal(rExp.keyExpiresAt, NOW - DAY_MS);

  const tokPerp = signToken(tokenPayload(null));
  const depsPerp = mockDeps({
    '/license/activate': {
      ok: true,
      token: tokPerp,
      plan: 'pro',
      expiresAt: null,
      daysLeft: null,
      serverTime: NOW,
    },
  });
  const rPerp = await serverLicense.activateViaServer(depsPerp, FAKE_KEY, FP);
  assert.equal(rPerp.ok, true);
  assert.equal(rPerp.keyExpiresAt, null);
  assert.equal(rPerp.daysLeft, null);

  const depsNet = mockDeps({});
  depsNet.fetch = async () => {
    throw new Error('offline');
  };
  const rNet = await serverLicense.activateViaServer(depsNet, FAKE_KEY, FP);
  assert.equal(rNet.ok, false);
  assert.equal(rNet.reason, 'server_unreachable');
});

// ---------- 6. checkLicenseAtStartup: токен/сервер/отказ ---------------------
test('6. checkLicenseAtStartup: живой токен → offline_token с keyExpiresAt; сервер → server; expired → pro false', async () => {
  const exp180 = NOW + 180 * DAY_MS;
  const tok = signToken(tokenPayload(exp180));
  const depsTok = mockDeps({});
  depsTok._store[serverLicense.OFFLINE_TOKEN_KEY] = tok;
  const st1 = await serverLicense.checkLicenseAtStartup(depsTok, FAKE_KEY, FP);
  assert.equal(st1.source, 'offline_token');
  assert.equal(st1.pro, true);
  assert.equal(st1.keyExpiresAt, exp180);
  assert.equal(st1.tokenExpiresAt, NOW + 14 * DAY_MS);
  // Остаток считается от РЕАЛЬНОГО сейчас (токен — с фикс. NOW): относительно.
  assert.equal(st1.daysLeft, Math.ceil((exp180 - Date.now()) / DAY_MS));

  const exp365 = NOW + 365 * DAY_MS;
  const tok365 = signToken(tokenPayload(exp365));
  const depsSrv = mockDeps({
    '/license/validate': {
      ok: true,
      token: tok365,
      plan: 'pro-365',
      expiresAt: exp365,
      daysLeft: 365,
      serverTime: NOW,
    },
  });
  const st2 = await serverLicense.checkLicenseAtStartup(depsSrv, FAKE_KEY, FP);
  assert.equal(st2.source, 'server');
  assert.equal(st2.pro, true);
  assert.equal(st2.keyExpiresAt, exp365);
  assert.equal(st2.daysLeft, 365);
  assert.equal(st2.serverTime, NOW);

  const depsExp = mockDeps({
    '/license/validate': { ok: false, reason: 'expired', expiresAt: NOW - DAY_MS },
  });
  const st3 = await serverLicense.checkLicenseAtStartup(depsExp, FAKE_KEY, FP);
  assert.equal(st3.pro, false);
  assert.equal(st3.reason, 'expired');
  assert.equal(st3.keyExpiresAt, NOW - DAY_MS);

  // Токен истёк + сети нет → offline_no_token, pro false.
  const deadTok = signToken(tokenPayload(null, -1000));
  const depsDead = mockDeps({});
  depsDead._store[serverLicense.OFFLINE_TOKEN_KEY] = deadTok;
  depsDead.fetch = async () => {
    throw new Error('offline');
  };
  const st4 = await serverLicense.checkLicenseAtStartup(depsDead, FAKE_KEY, FP);
  assert.equal(st4.source, 'offline_no_token');
  // Фаза31: HL06/YP01 — неопределённость (нет сети, токен мёртв) это
  // pro:null, не жёсткий отказ ключа; Pro при этом не даётся.
  assert.equal(st4.pro, null);
});

// ---------- 7. expired — жёсткий отказ, без fallback -------------------------
test('7. expired — hard deny (isHardDenyReason), не fallback (isFallbackReason)', () => {
  assert.equal(hwid.isHardDenyReason('expired'), true);
  assert.equal(hwid.isFallbackReason('expired'), false);
  assert.equal(hwid.isFallbackReason('server_unreachable'), true);
  assert.equal(hwid.isHardDenyReason('revoked'), true);
});

// ---------- 8. Откат часов не продлевает срок -------------------------------
test('8. откат часов: эффективное время из будущего — ключ всё равно истёк', () => {
  // Пользователь откатил системные часы на 30 дней назад, но последнее
  // серверное время (якорь) — NOW: эффективное время = max(часы, якорь).
  const rolledBackNow = NOW - 30 * DAY_MS;
  const effectiveNow = Math.max(rolledBackNow, NOW); // как в licenseState()
  assert.equal(effectiveNow, NOW);
  const st = serverLicense.resolveKeyExpiry({
    tokenValid: true,
    tokenExpiresAt: NOW - DAY_MS,
    storedExpiresAt: null,
    nowMs: effectiveNow,
  });
  assert.equal(st.expired, true);
  const rem = serverLicense.formatLicenseRemaining(NOW - DAY_MS, effectiveNow);
  assert.equal(rem.kind, 'expired');
  // И наоборот: честный ключ при откате часов не «протухает» раньше времени.
  const st2 = serverLicense.resolveKeyExpiry({
    tokenValid: true,
    tokenExpiresAt: NOW + 30 * DAY_MS,
    storedExpiresAt: null,
    nowMs: effectiveNow,
  });
  assert.equal(st2.expired, false);
});

// ---------- 9. importLicenseFile: keyExpiresAt из токена --------------------
test('9. importLicenseFile: бессрочный и срочный токены — keyExpiresAt верный', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lic-dur-'));
  try {
    const tokDated = signToken(tokenPayload(NOW + 180 * DAY_MS));
    const f1 = path.join(dir, 'a.blitz-license');
    fs.writeFileSync(
      f1,
      JSON.stringify({ format: 'blitz-license-v1', keyId: 'k1', token: tokDated }),
    );
    const deps1 = mockDeps({});
    const out1 = serverLicense.importLicenseFile(deps1, f1);
    assert.equal(out1.ok, true);
    assert.equal(out1.keyExpiresAt, NOW + 180 * DAY_MS);
    assert.equal(out1.daysLeft, Math.ceil((NOW + 180 * DAY_MS - Date.now()) / DAY_MS));

    const tokPerp = signToken(tokenPayload(null));
    const f2 = path.join(dir, 'b.blitz-license');
    fs.writeFileSync(
      f2,
      JSON.stringify({ format: 'blitz-license-v1', keyId: 'k2', token: tokPerp }),
    );
    const out2 = serverLicense.importLicenseFile(mockDeps({}), f2);
    assert.equal(out2.ok, true);
    assert.equal(out2.keyExpiresAt, null);
    assert.equal(out2.daysLeft, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
