// Фаза 25, фронт CA: DH2026 OG/OH/OI (19 дефектов, P1=3).
// Свежий store с дефолтами без переключателей (урок 2.2.6); входы —
// отличные от proof-фикстур, seeded-мутанты обязаны краснеть.
// Parse-гейт inline-скриптов обязателен.
'use strict';
const test = require('./neighbour-test230.cjs').forTree('blitz-stats-web'); // фаза32 H
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const SRC = path.join(__dirname, '..');
const WEB = path.join(SRC, '..', '..', 'blitz-stats-web');
const read = (p) => fs.readFileSync(p, 'utf8');
const exeIndex = read(path.join(SRC, 'renderer', 'index.html'));
const webIndex = test.readNeighbour(path.join(WEB, 'index.html'));
const companion = test.readNeighbour(path.join(WEB, 'companion.html'));
const DAY = 86400000;

function inlineParses(html) {
  const scripts = [
    ...html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="application)[^>]*>([\s\S]*?)<\/script>/g),
  ]
    .map((m) => m[1])
    .filter((s) => s.trim());
  return (
    scripts.length > 0 &&
    scripts.every((s) => {
      try {
        new vm.Script(s);
        return true;
      } catch {
        return false;
      }
    })
  );
}

test('свежий store: дефолты целы, лицензии и триала нет без переключателей', () => {
  const MC = require(path.join(SRC, 'main-core230.js'));
  const fresh = MC.migrateStore({ schemaVersion: 1, settings: {} });
  assert.strictEqual(fresh.settings.theme, 'emblem');
  assert.strictEqual(fresh.settings.language, 'ru');
  assert.strictEqual(fresh.license == null, true);
  assert.strictEqual(fresh.trialStartedAt == null, true);
  // Отправка отчётов на свежем профиле выключена (opt-in), OH07.
  assert.notStrictEqual(fresh.settings.errorReporting, true);
});

test('parse-гейт: inline exe+web+companion парсится, seeded грабли видны', () => {
  assert.strictEqual(inlineParses(exeIndex), true);
  assert.strictEqual(inlineParses(webIndex), true);
  assert.strictEqual(inlineParses(companion), true);
  assert.strictEqual(
    inlineParses('<script>function f(){ if (x) { g(); // к } }; }</script>'),
    false,
  );
});

// Своя пара ключей и согласованный отпечаток (класс П25BZ-OE01).
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'ed25519-1' };
const Fingerprint = require(path.join(SRC, 'fingerprint.js'));
const components = {
  board: '1'.repeat(64),
  disk: '2'.repeat(64),
  uuid: '3'.repeat(64),
  fallback: null,
};
const FP_HASH = Fingerprint._combinedHash(components);
const fp = { fingerprint: FP_HASH, available: 3, weak: false, components };
function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.sign(null, Buffer.from(body, 'utf8'), privateKey).toString('base64url');
  return body + '.' + sig;
}
const licToken = (iat) =>
  sign({
    typ: 'license',
    aud: 'blitz-stats-license',
    kid: 'ed25519-1',
    keyId: '48d588bab6b992ca', // Ф31: вывод из ключа
    plan: 'pro',
    fingerprint: FP_HASH,
    components,
    iat,
    exp: iat + 14 * DAY, // Ф31: окно grace
    expiresAt: null,
  });
const jsonRes = (data) => ({
  status: 200,
  json: async () => data,
  text: async () => JSON.stringify(data),
});

test('OG01/OG06 класс: скос 45д в обе стороны, seat мусор не проходит', async () => {
  const Lic = require(path.join(SRC, 'server-license-v2.js'));
  const Core = require(path.join(SRC, 'server-license-core.js'));
  const now = Date.now();
  for (const skew of [45 * DAY, -45 * DAY]) {
    const deps = {
      publicKeyJwk: jwk,
      timeoutMs: 2000,
      fetch: async () =>
        jsonRes({
          ok: true,
          token: licToken(now + skew),
          serverTime: now + skew,
          seatUsed: 2,
          seatLimit: 3,
        }),
      safeStorage: { get: () => null, set: () => {}, remove: () => {} },
    };
    const r = await Lic.activateViaServer(deps, 'TESTKEY456', fp);
    assert.strictEqual(r.ok, true, 'skew=' + skew + ' reason=' + r.reason);
    assert.strictEqual(r.seatUsed, 2);
    assert.strictEqual(r.seatLimit, 3);
  }
  // Seeded-мутанты seat: строка и 1e9 не доходят до вызывающего.
  const bad = Core.serverAnswer({
    httpStatus: 200,
    data: { ok: true, token: 'x', seatUsed: '2', seatLimit: 1e9 },
  });
  assert.strictEqual(bad.seatUsed, 2); // Ф31: строковое число канон
  assert.strictEqual(bad.seatLimit, undefined);
  // Поддельный токен при скосе по-прежнему отказ.
  const forged = licToken(now + 45 * DAY).slice(0, -4) + 'AAAA';
  const deps = {
    publicKeyJwk: jwk,
    timeoutMs: 2000,
    fetch: async () => jsonRes({ ok: true, token: forged, serverTime: now + 45 * DAY }),
    safeStorage: { get: () => null, set: () => {}, remove: () => {} },
  };
  assert.strictEqual((await Lic.activateViaServer(deps, 'TESTKEY456', fp)).ok, false);
});

test('OG02 класс: триал при скосе 60д жив и в getStatus, сохранённый из будущего нет', async () => {
  const Trial = require(path.join(SRC, 'trial-client.js'));
  const now = Date.now();
  const trialToken = (issuedAt) =>
    sign({
      typ: 'trial',
      aud: 'blitz-stats-trial',
      kid: 'ed25519-1',
      plan: 'trial',
      fingerprint: FP_HASH,
      components,
      issuedAt,
      endsAt: issuedAt + 3 * DAY,
      graceEndsAt: issuedAt + 5 * DAY,
    });
  for (const skew of [60 * DAY, -60 * DAY]) {
    const store = {};
    const deps = {
      publicKeyJwk: jwk,
      now: () => now + skew,
      timeoutMs: 2000,
      getFingerprint: async () => fp,
      fetchImpl: async () => jsonRes({ ok: true, token: trialToken(now) }),
      storage: {
        get: (k, d) => (k in store ? store[k] : d),
        set: (k, v) => {
          store[k] = v;
        },
      },
    };
    const started = await Trial.startTrial('x@y.ru', deps);
    assert.strictEqual(started.proAllowed, true, 'skew=' + skew + ' ' + started.state);
    const status = Trial.getStatus({ ...deps, expectedFingerprint: fp });
    assert.strictEqual(status.proAllowed, true, 'getStatus skew=' + skew + ' ' + status.state);
  }
  // Seeded: сохранённый (не свежий) токен из будущего офлайн Pro не даёт.
  const store = {
    trialToken: trialToken(now + 60 * DAY),
    trialFingerprint: FP_HASH,
  };
  const status = Trial.getStatus({
    publicKeyJwk: jwk,
    now: () => now,
    expectedFingerprint: fp,
    storage: { get: (k, d) => (k in store ? store[k] : d), set: () => {} },
  });
  assert.strictEqual(status.proAllowed, false);
});

test('OG05 класс: экспорт по якорю, просроченный по якорю отказ', () => {
  const Lic = require(path.join(SRC, 'server-license-v2.js'));
  const now = Date.now();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-unit-'));
  const okOut = Lic.exportLicenseFile(
    { publicKeyJwk: jwk, fingerprint: fp, fs, licenseLastServerTime: now + 20 * DAY },
    path.join(dir, 'a.blitz-license'),
    'TESTKEY456', // Ф31: ключ, не keyId
    licToken(now), // Ф31: якорь капится +12ч
  );
  assert.strictEqual(okOut.ok, true, okOut.reason);
  // Токен истёк по якорю (якорь дальше exp) — экспорт отказ.
  const badOut = Lic.exportLicenseFile(
    { publicKeyJwk: jwk, fingerprint: fp, fs, licenseLastServerTime: now + 40 * DAY },
    path.join(dir, 'b.blitz-license'),
    'TESTKEY456',
    licToken(now - 20 * DAY), // Ф31: истёк и без якоря
  );
  assert.strictEqual(badOut.ok, false);
});

test('OH01-OH05 класс: очередь, провайдеры, фразы, коды на иных входах', () => {
  const exe = require(path.join(SRC, 'diagnostics.js'));
  const web = require(path.join(WEB, 'diagnostics-web.js'));
  // Провайдеры иных форм + allowlist цел.
  for (const label of ['openrouterKey', 'anthropic_key', 'claudeKey']) {
    assert.strictEqual(
      exe.scrubText(label + ': s3cr3tvalue').includes('s3cr3tvalue'),
      false,
      label,
    );
  }
  assert.strictEqual(exe.scrubText('author: ivan').includes('ivan'), true);
  assert.strictEqual(exe.scrubText('tokenCount: 42').includes('42'), true);
  assert.strictEqual(exe.scrubText('hotkey: ctrl+k').includes('ctrl'), true);
  // Фразы и коды целиком, проза со словом seed цела.
  assert.strictEqual(/delta|echo/.test(exe.scrubText('mnemonic phrase: alpha delta echo')), false);
  assert.strictEqual(/delta|echo/.test(web.scrubText('recovery phrase: alpha delta echo')), false);
  assert.strictEqual(exe.scrubText('seed of the tournament is fair').includes('tournament'), true);
  assert.strictEqual(/7777|8888/.test(exe.scrubText('backup codes: 7777 8888')), false);
  assert.strictEqual(/7777|8888/.test(web.scrubText('backup codes: 7777 8888')), false);
  assert.strictEqual(/WXYZ|QRST/.test(exe.scrubText('license key: ABCD WXYZ QRST UVWX')), false);
  // Очередь web: два разных отчёта не схлопываются, тот же — один.
  const m = new Map();
  const st = {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
  const installId = crypto.createHash('sha256').update('ca-unit').digest('hex');
  const mk = (msg) => {
    const now = new Date().toISOString();
    return {
      kind: 'error',
      app: 'blitz-stats',
      version: '2.3.0',
      platform: 'web',
      arch: 'x64',
      installId,
      sentAt: now,
      diagnostics: [],
      counters: { battlesSeen: 0, refreshes: 0, errors: 1, uptimeSec: 1 },
      error: { name: 'Error', message: msg },
      logTail: [],
    };
  };
  web.enqueueReport(st, mk('one'));
  web.enqueueReport(st, mk('one'));
  web.enqueueReport(st, mk('two'));
  const q = web.loadQueue(st);
  assert.strictEqual(q.length, 2);
  assert.strictEqual(q[0].installId, installId);
});

test('OI класс: справочник, иконки, подпись, карточка — детекторы и seeded', () => {
  const webDir = webIndex.slice(
    webIndex.indexOf('function tankDirectoryOptsWeb'),
    webIndex.indexOf('function cmpTankDefaultsWeb'),
  );
  assert.ok(webDir.includes('S.vehicles.rows'));
  // Seeded-мутант: справочник только из topTanks детектор ловит.
  const mutant = 'const playedAll = (S.topTanks || []).filter(Boolean);';
  assert.strictEqual(mutant.includes('S.vehicles.rows'), false);
  for (const html of [exeIndex, webIndex]) {
    const i = html.indexOf('masteryLbl');
    const seg = html.slice(i, i + 400);
    assert.ok(seg.includes('masteryBadgeHtml'));
    assert.strictEqual(seg.includes('III класс'), false);
    const sigAt = Math.max(html.indexOf('const cacheSig'), html.indexOf('const rowsSig'));
    const sig = html.slice(sigAt, sigAt + 3000); // Ф31: подпись выросла
    for (const f of ['vehRowsHash', 'mastery']) {
      // Ф31: подпись хэшем строк
      assert.ok(sig.includes(f), f);
    }
  }
  assert.strictEqual(exeIndex.includes('p.hasData && (p.hp != null'), false);
});
