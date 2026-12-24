// p9-228.test.cjs — П9+ПЛИЦ 2.2.8: финальный аудит, хвосты, лицензия/HWID.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ROOT = path.join(__dirname, '..');
const hwid = require(path.join(ROOT, 'hwid-license.js'));
const fp = require(path.join(ROOT, 'fingerprint.js'));
const srv = require(path.join(ROOT, 'server-license-v2.js'));
const H = (c) => c.repeat(64);

// --- ПЛИЦ: сервер настроен, жёсткие отказы никогда не падают в локальную ---
test('ПЛИЦ сервер настроен: JWK экспортируется и не плейсхолдер', () => {
  assert.equal(hwid.isServerConfigured(), true);
  assert.equal(srv.PUBLIC_KEY_JWK.kty, 'OKP');
  assert.equal(hwid.isPlaceholder(srv.PUBLIC_KEY_JWK), false);
  assert.equal(hwid.isPlaceholder({ kty: 'OKP', crv: 'Ed25519', x: '__KEY__' }), true);
  assert.equal(hwid.isPlaceholder(null), true);
});
test('ПЛИЦ revoked/bound/expired/unknown — hard deny, не fallback', () => {
  for (const r of [
    'revoked',
    'bound_to_other_pc',
    'expired',
    'unknown_key',
    'frozen',
    'rate_limited',
  ]) {
    assert.equal(hwid.isHardDenyReason(r), true, r);
    assert.equal(hwid.isFallbackReason(r), false, r);
  }
  // main.js: fallback-условие явно закрыто hard-deny (регрессия обхода отзыва)
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  assert.match(main, /!hwidLicense\.isHardDenyReason\(r\.reason\) && \(r\.reason === 'timeout'/);
});
test('ПЛИЦ офлайн-токен: валидный принимается, битый и истёкший — нет', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const jwk = publicKey.export({ format: 'jwk' });
  const mk = (payload) => {
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = crypto.sign(null, Buffer.from(body, 'utf8'), privateKey).toString('base64url');
    return body + '.' + sig;
  };
  const now = Date.now();
  const good = mk({
    typ: 'license',
    aud: 'blitz-stats-license',
    kid: 'ed25519-1',
    keyId: '0123456789abcdef' /* фаза31: keyId сервера — 16 hex (OE08) */,
    plan: 'pro',
    iat: now,
    exp: now + 14 * 864e5,
    expiresAt: null,
    fingerprint: 'f'.repeat(64),
  });
  assert.equal(srv.verifyOfflineToken(good, jwk, now).valid, true);
  // ПAN2-230: офлайн-токен без привязки к этому ПК — не Pro.
  assert.equal(hwid.offlineTokenStatus(good, jwk, 'f'.repeat(64)).valid, true);
  assert.equal(hwid.offlineTokenStatus(good, jwk).valid, false);
  const expired = mk({
    typ: 'license',
    aud: 'blitz-stats-license',
    kid: 'ed25519-1',
    keyId: '0123456789abcdef' /* фаза31: keyId сервера — 16 hex (OE08) */,
    plan: 'pro',
    fingerprint: 'f'.repeat(64),
    iat: now - 15 * 864e5,
    exp: now - 1000,
  });
  const ev = srv.verifyOfflineToken(expired, jwk, now);
  assert.equal(ev.valid, false);
  assert.equal(ev.reason, 'token_expired');
  // Детерминированная подделка: переворот байта подписи (хвост 'AAAA'
  // случайно совпадает с настоящей подписью — флаки).
  const [goodPayload, goodSig] = good.split('.');
  const goodSigBytes = Buffer.from(goodSig, 'base64url');
  goodSigBytes[0] ^= 0xff;
  const tampered = `${goodPayload}.${goodSigBytes.toString('base64url')}`;
  assert.equal(srv.verifyOfflineToken(tampered, jwk, now).valid, false);
  assert.equal(srv.verifyOfflineToken('junk', jwk, now).valid, false);
  assert.equal(srv.verifyOfflineToken(good, undefined, now).valid, false);
  // с экспортированным публичным ключом main-путь больше не bad_token по форме:
  assert.notEqual(srv.verifyOfflineToken(good, srv.PUBLIC_KEY_JWK, now).reason, 'bad_token');
});
test('ПЛИЦ degraded тот же ПК, чужой ПК не проходит', () => {
  // ПAN1-230: 1 совпавший компонент при 3 известных с другой стороны —
  // не match (скрытые могли быть чужими); degraded — только когда обе
  // стороны знают <2 ядерных компонентов и противоречий нет.
  assert.equal(
    fp.matchFingerprints(
      { components: { board: H('a'), fallback: H('f') } },
      { components: { board: H('a'), disk: H('b'), uuid: H('c') } },
    ).match,
    false,
  );
  assert.equal(
    fp.matchFingerprints(
      { components: { board: H('a'), fallback: H('f') } },
      { components: { board: H('a'), fallback: H('f') } },
    ).match,
    true,
  );
  assert.equal(
    fp.matchFingerprints(
      { components: { board: H('a'), disk: H('b'), uuid: H('c') } },
      { components: { board: H('x'), disk: H('y'), uuid: H('z') } },
    ).match,
    false,
  );
  // одно совпадение + противоречия = чужой ПК
  assert.equal(
    fp.matchFingerprints(
      { components: { board: H('a'), disk: H('b'), uuid: H('c') } },
      { components: { board: H('a'), disk: H('y'), uuid: H('z') } },
    ).match,
    false,
  );
  // замена одного компонента (2-of-3) — тот же ПК
  assert.equal(
    fp.matchFingerprints(
      { components: { board: H('a'), disk: H('b'), uuid: H('c') } },
      { components: { board: H('a'), disk: H('b'), uuid: H('z') } },
    ).match,
    true,
  );
});
test('ПЛИЦ placeholder/USB/нулевой отпечаток не привязывают', async () => {
  for (const s of [
    'To  be filled by O.E.M.',
    '00000000000000000000',
    'FFFFFFFFFFFFFFFF',
    '123456789',
    'N/A',
    // Ф43A: хвосты-цифры у заглушек (\d в строке RegExp был 'd' — QWERTY123456/TEST123 не ловились)
    'QWERTY123456',
    'TEST123',
    'VMWARE12',
    'PASSWORD123',
  ]) {
    assert.equal(fp._normalizeComponent(s), null, s);
  }
  // Ф43A: TEST12345678 — серийник, не заглушка (хвост длиннее капа 6 цифр)
  assert.equal(fp._normalizeComponent('TEST12345678'), 'TEST12345678');
  assert.equal(
    fp._pickSystemDisk([{ type: 'SSD', interfaceType: 'USB', serialNum: 'USB123456' }]),
    null,
  );
  const zero = await fp.getFingerprint({
    si: { baseboard: async () => ({}), system: async () => ({}), diskLayout: async () => [] },
    machineIdSync: () => {
      throw new Error('no');
    },
  });
  assert.equal(zero.available, 0);
  assert.equal(zero.fingerprint, '');
  assert.equal(hwid.buildLocalLicenseRecord({ key: 'K', fingerprint: zero }), null);
  assert.equal(
    hwid.checkLocalBinding({ hwidComponents: { board: H('a') } }, zero).state,
    'pending',
  );
});

// --- П9 хвосты ---
test('П9 delta-update распилина: модули ≤600, экспорты целы', () => {
  for (const f of ['delta-update.js', 'delta-blockmap.js', 'delta-net.js', 'delta-cache.js']) {
    const n = fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n').length - 1; // фаза32: строки, не split-части
    assert.ok(n <= capFor(f, 600), f + ' ' + n);
  }
  const d = require(path.join(ROOT, 'delta-update.js'));
  assert.equal(Object.keys(d).length, 27); // фаза32: +validateCache, +renameDeltaInstaller (было замаскировано cap-fail)
  assert.equal(d.formatBytes(1536), '1,5 КБ'); // фаза32: точный формат ПЛОК3-230, было замаскировано cap-fail
  assert.equal(d.isSafeVersion('2.2.8'), true);
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  for (const f of ['delta-blockmap.js', 'delta-net.js', 'delta-cache.js']) {
    assert.ok(pkg.build.files.includes(f), f + ' в build.files');
  }
});
test('П9 getState: поля виджета не съедены // -комментарием', () => {
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  const line = main
    .split('\n')
    .find((l) => l.includes('widgetHoverDimLevel:') && l.includes('widgetSnapEdges:'));
  // Ф31: комментарий в конце строки после полей допустим; // до полей нет.
  assert.ok(
    line && line.indexOf('//') > line.indexOf('closeBehavior:'),
    'в строке getState нет // до полей',
  );
  for (const f of ['widgetSnapEdges', 'widgetViewHotkey', 'autostart', 'closeBehavior']) {
    assert.ok(line.includes(f + ':'), f);
  }
});
test('П9 UI: нет undefined коэффициента, контраст w-expand через on-accent', () => {
  const html = fs.readFileSync(path.join(ROOT, 'renderer/index.html'), 'utf8');
  assert.ok(!html.includes('Коэф. урона $' + '{c.damageRatio}'));
  assert.match(html, /\.w-expand\{[^}]*color:var\(--on-accent/);
  assert.ok(
    fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8').includes('Menu.setApplicationMenu(null)'),
  );
});
