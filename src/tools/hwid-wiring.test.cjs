// Blitz Stats — тесты привязки лицензий к железу (HWID), 2.2.5.
// Запуск: node --test tools/hwid-wiring.test.cjs  (минимум 3 прогона)
// Проверяет ЖИВЫЕ модули src-build/: fingerprint.js, hwid-license.js,
// server-license-v2.js, trial-client.js + trial-state-machine.js.
// Моки: systeminformation (железо), fetch (Worker), время — только
// инжектом; реальное железо и реальный сервер не нужны.
// Никаких реальных ключей: тестовые ключи/серийники — выдуманные,
// в отчёт попадают только формат и хэши, не значения.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const fingerprint = requireHere('../fingerprint.js');
const hwid = requireHere('../hwid-license.js');
const serverLicense = requireHere('../server-license-v2.js');
const trialClient = requireHere('../trial-client.js');

// Выдуманные серийники ТОЛЬКО для тестов (не реальные данные).
const BOARD_A = 'BOARD-SERIAL-AAAA-0001';
const DISK_A = 'DISK-SERIAL-AAAA-0001';
const UUID_A = '11111111-2222-3333-4444-555555555555';
const BOARD_B = 'BOARD-SERIAL-BBBB-0002';
const DISK_B = 'DISK-SERIAL-BBBB-0002';
const UUID_B = '66666666-7777-8888-9999-000000000000';

function mockSi(board, disk, uuid) {
  return {
    baseboard: async () => ({ serial: board }),
    system: async () => ({ uuid }),
    diskLayout: async () => [
      { device: '/dev/sda', type: 'SSD', interfaceType: 'SATA', serialNum: disk },
    ],
  };
}

async function fpFor(board, disk, uuid) {
  return fingerprint.getFingerprint({
    si: mockSi(board, disk, uuid),
    machineIdSync: () => 'MACHINE-GUID-TEST-0001',
  });
}

const SHA256_HEX = /^[0-9a-f]{64}$/;

// ---------- 1. Отпечаток: 2 из 3, только SHA-256, без сырых данных ----------
test('1. полный отпечаток: 3/3, стабилен, без сырых серийников', async () => {
  const fp = await fpFor(BOARD_A, DISK_A, UUID_A);
  assert.equal(fp.available, 3);
  assert.equal(fp.weak, false);
  assert.equal(fp.version, 'hwid-v1');
  assert.match(fp.fingerprint, SHA256_HEX);
  for (const v of Object.values(fp.components).filter(Boolean)) assert.match(v, SHA256_HEX);
  const again = await fpFor(BOARD_A, DISK_A, UUID_A);
  assert.equal(again.fingerprint, fp.fingerprint);
  const dumped = JSON.stringify(fp);
  assert.ok(
    !dumped.includes(BOARD_A) && !dumped.includes(DISK_A) && !dumped.includes(UUID_A),
    'сырые серийники не должны попадать в результат',
  );
});

test('2. смена 1 из 3 (диск заменён) — привязка ЖИВА', async () => {
  const a = await fpFor(BOARD_A, DISK_A, UUID_A);
  const b = await fpFor(BOARD_A, DISK_B, UUID_A);
  const r = fingerprint.matchFingerprints(a, b);
  assert.equal(r.match, true);
  assert.equal(r.matchedCount, 2);
  const lic = hwid.buildLocalLicenseRecord({ key: 'TEST-KEY', fingerprint: a });
  assert.equal(hwid.checkLocalBinding(lic, b).state, 'match');
});

test('3. смена 2 из 3 (плата + диск) — совпадения НЕТ, нужна перепривязка', async () => {
  const a = await fpFor(BOARD_A, DISK_A, UUID_A);
  const b = await fpFor(BOARD_B, DISK_B, UUID_A);
  assert.equal(fingerprint.matchFingerprints(a, b).match, false);
  const lic = hwid.buildLocalLicenseRecord({ key: 'TEST-KEY', fingerprint: a });
  assert.equal(hwid.checkLocalBinding(lic, b).state, 'mismatch');
});

test('4. хэши компонентные: одинаковое сырьё для платы и диска даёт разные хэши', async () => {
  const fp = await fpFor('SAME-SERIAL-1', 'SAME-SERIAL-1', UUID_A);
  assert.notEqual(fp.components.board, fp.components.disk);
  assert.match(fp.components.board, SHA256_HEX);
});

test('5. в модулях HWID нет MAC/hostname/username: grep по исходникам', () => {
  for (const f of ['../fingerprint.js', '../hwid-license.js']) {
    const src = fs.readFileSync(path.join(__dirname, f), 'utf8');
    assert.ok(!src.includes('networkInterfaces'), `${f}: networkInterfaces запрещён`);
    assert.ok(!src.includes('os.hostname'), `${f}: os.hostname запрещён`);
    assert.ok(!src.includes('userInfo'), `${f}: userInfo запрещён`);
    assert.ok(!/getmac/i.test(src), `${f}: getmac запрещён`);
  }
  // Новая запись лицензии не содержит полей machineId вообще.
  const rec = hwid.buildLocalLicenseRecord({
    key: 'K',
    fingerprint: {
      components: { board: 'a'.repeat(64), disk: 'b'.repeat(64) },
      // EU05-230: hwidHash zwiazany z komponentami (combinedHash).
      fingerprint: fingerprint._combinedHash({
        board: 'a'.repeat(64),
        disk: 'b'.repeat(64),
      }),
      version: 'hwid-v1',
      available: 2,
    },
  });
  assert.ok(rec && !('machineId' in rec));
  // ПЛИЦ2-230: weak-привязка (1 компонент) записи не создаёт.
  assert.equal(
    hwid.buildLocalLicenseRecord({
      key: 'K',
      fingerprint: {
        components: { board: 'x' },
        fingerprint: 'y',
        version: 'hwid-v1',
        available: 1,
      },
    }),
    null,
  );
});

test('6. отпечаток ещё не посчитан — pending, а не отключение лицензии', async () => {
  const a = await fpFor(BOARD_A, DISK_A, UUID_A);
  const lic = hwid.buildLocalLicenseRecord({ key: 'TEST-KEY', fingerprint: a });
  assert.equal(hwid.checkLocalBinding(lic, null).state, 'pending');
  assert.equal(hwid.checkLocalBinding(lic, { components: {}, available: 0 }).state, 'pending');
  assert.equal(hwid.checkLocalBinding({ key: 'K', status: 'active' }, a).state, 'no-binding');
});

// ---------- 2. Миграция со старой привязки machineId ----------
test('7. миграция legacy: совпал старый отпечаток — запись HWID без machineId', async () => {
  const a = await fpFor(BOARD_A, DISK_A, UUID_A);
  const legacy = {
    key: 'TEST-KEY',
    status: 'active',
    machineId: 'oldhash',
    machineIdStable: 'oldhash2',
    activatedAt: '2026-12-01T00:00:00.000Z',
    revokedCheck: 'ok',
  };
  const migrated = hwid.migrateLegacyLicense(legacy, a, true);
  assert.ok(migrated);
  assert.equal(migrated.source, 'local-hwid');
  assert.ok(migrated.hwidComponents.board);
  assert.ok(!('machineId' in migrated) && !('machineIdStable' in migrated));
  assert.equal(migrated.migratedFrom, 'machineId');
  assert.equal(hwid.migrateLegacyLicense(legacy, a, false), null);
  assert.equal(hwid.migrateLegacyLicense({ ...legacy, hwidComponents: {} }, a, true), null);
});

// ---------- 3. Триал: повторный триал → 409 ----------
test('8. повторный триал с того же HWID — сервер 409 duplicate_hwid, Pro запрещён', async () => {
  const fp = await fpFor(BOARD_A, DISK_A, UUID_A);
  const deps = {
    getFingerprint: async () => fp,
    fetchImpl: async () => ({
      json: async () => ({ ok: false, reason: 'duplicate_hwid' }),
      status: 409,
    }),
    storage: {},
    publicKeyJwk: '{}',
  };
  const r = await trialClient.startTrial('test@example.com', deps);
  assert.equal(r.state, 'TRIAL_DENIED_DUPLICATE');
  assert.equal(r.proAllowed, false);
  assert.equal(r.serverReason, 'duplicate_hwid');
});

test('9. повторный триал с той же почтой — 409 duplicate_email', async () => {
  const fp = await fpFor(BOARD_A, DISK_A, UUID_A);
  const deps = {
    getFingerprint: async () => fp,
    fetchImpl: async () => ({
      json: async () => ({ ok: false, reason: 'duplicate_email' }),
      status: 409,
    }),
    storage: {},
    publicKeyJwk: '{}',
  };
  const r = await trialClient.startTrial('test@example.com', deps);
  assert.equal(r.state, 'TRIAL_DENIED_DUPLICATE');
  assert.equal(r.proAllowed, false);
});

test('10. триал: смена железа не даёт новый триал — действует исходный', async () => {
  const a = await fpFor(BOARD_A, DISK_A, UUID_A);
  const changed = await fpFor(BOARD_B, DISK_B, UUID_B);
  const stored = { hash: a.fingerprint, components: a.components };
  assert.equal(hwid.trialReuseDecision(stored, a).decision, 'same-pc');
  assert.equal(hwid.trialReuseDecision(stored, changed).decision, 'hardware-changed-keep');
  assert.equal(hwid.trialReuseDecision(null, a).decision, 'no-binding');
  assert.equal(hwid.trialReuseDecision(stored, null).decision, 'unknown-keep');
});

// ---------- 4. Деактивация / сбросы: 2 за 12 мес ----------
test('11. сбросы: 2 за скользящие 12 мес, дальше — 0, старые сгорают', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  assert.equal(hwid.resetsLeft([], now), 2);
  const r1 = hwid.recordReset([], now);
  assert.equal(r1.left, 1);
  const r2 = hwid.recordReset(r1.log, now + 1000);
  assert.equal(r2.left, 0);
  const r3 = hwid.recordReset(r2.log, now + 2000);
  assert.equal(r3.left, 0); // никогда не уходит в минус
  const old = [
    new Date(now - 400 * 86400000).toISOString(),
    new Date(now - 500 * 86400000).toISOString(),
  ];
  assert.equal(hwid.resetsLeft(old, now), 2); // старше 12 мес — сгорели
  const mixed = [
    new Date(now - 400 * 86400000).toISOString(),
    new Date(now - 10 * 86400000).toISOString(),
  ];
  assert.equal(hwid.resetsLeft(mixed, now), 1);
});

// ---------- 5. Офлайн-токен: истёкший — невалиден ----------
function signToken(payload, keyPair) {
  const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.sign(null, Buffer.from(b64, 'utf8'), keyPair.privateKey);
  return `${b64}.${sig.toString('base64url')}`;
}

test('12. офлайн-токен: живой — валиден, истёкший — token_expired, подделка — bad_signature', () => {
  const kp = crypto.generateKeyPairSync('ed25519');
  const jwk = kp.publicKey.export({ format: 'jwk' });
  const now = Date.now();
  const live = signToken(
    {
      typ: 'license',
      aud: 'blitz-stats-license',
      kid: 'ed25519-1',
      fingerprint: 'a'.repeat(64),
      plan: 'pro',
      keyId: '0123456789abcdef' /* фаза31: keyId сервера — 16 hex (OE08) */,
      iat: now,
      exp: now + 14 * 86400000,
      expiresAt: null,
    },
    kp,
  );
  const vLive = serverLicense.verifyOfflineToken(live, jwk);
  assert.equal(vLive.valid, true);
  assert.equal(vLive.payload.plan, 'pro');
  const expired = signToken(
    {
      typ: 'license',
      aud: 'blitz-stats-license',
      kid: 'ed25519-1',
      fingerprint: 'a'.repeat(64),
      plan: 'pro',
      keyId: '0123456789abcdef' /* фаза31: keyId сервера — 16 hex (OE08) */,
      iat: now - 20 * 86400000,
      exp: now - 1000,
      expiresAt: null,
    },
    kp,
  );
  const vExp = serverLicense.verifyOfflineToken(expired, jwk);
  assert.equal(vExp.valid, false);
  assert.equal(vExp.reason, 'token_expired');
  // Подделка детерминированно: переворот байта подписи. Замена хвоста на
  // 'AA' флаки: подпись случайно оканчивается на 'AA' (~1/256) — no-op.
  const [livePayload, liveSig] = live.split('.');
  const sigBytes = Buffer.from(liveSig, 'base64url');
  sigBytes[0] ^= 0xff;
  const tampered = `${livePayload}.${sigBytes.toString('base64url')}`;
  assert.notEqual(tampered, live);
  const vTampered = serverLicense.verifyOfflineToken(tampered, jwk);
  assert.equal(vTampered.valid, false);
  assert.equal(vTampered.reason, 'bad_signature');
  assert.equal(serverLicense.verifyOfflineToken('мусор', jwk).valid, false);
  // Тот же вердикт через wiring-обёртку.
  assert.equal(hwid.offlineTokenStatus(expired, jwk).reason, 'token_expired');
});

// ---------- 6. Активация: fallback только при недоступности сервера ----------
test('13. fallback: server_unreachable — да, bound_to_other_pc/revoked — нет', () => {
  assert.equal(hwid.isFallbackReason('server_unreachable'), true);
  assert.equal(hwid.isFallbackReason('server_license_disabled'), true);
  assert.equal(hwid.isFallbackReason('bad_server_token'), false); // ПЛИЦ2-230: подменённый ответ не уводит в локальную активацию
  assert.equal(hwid.isFallbackReason('not_configured'), true);
  assert.equal(hwid.isFallbackReason('bound_to_other_pc'), false);
  assert.equal(hwid.isFallbackReason('revoked'), false);
  assert.equal(hwid.isFallbackReason('unknown_key'), false);
  assert.equal(hwid.isHardDenyReason('bound_to_other_pc'), true);
  assert.equal(hwid.isHardDenyReason('revoked'), true);
  assert.equal(hwid.isHardDenyReason('server_unreachable'), false);
});

test('14. сервер настроен: Worker живой, JWK экспортируется (ПЛИЦ)', () => {
  assert.equal(hwid.isServerConfigured(), true);
  assert.equal(serverLicense.PUBLIC_KEY_JWK.kty, 'OKP');
  assert.equal(hwid.isPlaceholder(serverLicense.PUBLIC_KEY_JWK), false);
  assert.equal(hwid.isPlaceholder({ kty: 'OKP', crv: 'Ed25519', x: '__KEY__' }), true);
  assert.equal(hwid.isPlaceholder('__LICENSE_SERVER_URL__'), true);
  assert.equal(hwid.isPlaceholder('https://licenses.example.workers.dev'), false);
  assert.equal(serverLicense.USE_SERVER_LICENSE, true);
  assert.equal(serverLicense.GRACE_MS, 14 * 24 * 60 * 60 * 1000);
});
