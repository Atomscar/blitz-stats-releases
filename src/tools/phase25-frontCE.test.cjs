// Фаза 25, фронт CE: глубокий анализ DH2106 OS/OT/OU (23 дефекта).
// Свежий store с дефолтами без переключателей (урок 2.2.6); входы —
// отличные от proof-фикстур, seeded negative обязан краснеть.
// Parse-гейт inline-скриптов обязателен.
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const SRC = path.join(__dirname, '..');
const WEB = path.join(SRC, '..', '..', 'blitz-stats-web');
const read = (p) => fs.readFileSync(p, 'utf8');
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
});

test('parse-гейт: inline exe+web+companion парсится, seeded грабли видны', () => {
  assert.strictEqual(inlineParses(read(path.join(SRC, 'renderer', 'index.html'))), true);
  assert.strictEqual(inlineParses(read(path.join(WEB, 'index.html'))), true);
  assert.strictEqual(inlineParses(read(path.join(WEB, 'companion.html'))), true);
  assert.strictEqual(
    inlineParses('<script>function f(){ if (x) { g(); // к } }; }</script>'),
    false,
  );
});

// Согласованный отпечаток (класс П25BZ-OE01), своя пара ключей.
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'ed25519-1' };
const Fingerprint = require(path.join(SRC, 'fingerprint.js'));
const h = (s) => crypto.createHash('sha256').update(s).digest('hex');
const comps = { board: h('ce-board'), disk: h('ce-disk'), uuid: h('ce-uuid'), fallback: null };
const fp = {
  fingerprint: Fingerprint._combinedHash(comps),
  components: comps,
  available: 3,
  weak: false,
};
const weakFp = { fingerprint: '', components: {}, available: 0, weak: true };
const now = Date.now();
function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.sign(null, Buffer.from(body, 'utf8'), privateKey).toString('base64url');
  return body + '.' + sig;
}
const licToken = sign({
  typ: 'license',
  aud: 'blitz-stats-license',
  kid: 'ed25519-1',
  keyId: 'fedcba9876543210',
  plan: 'pro',
  fingerprint: fp.fingerprint,
  components: comps,
  iat: now - 1000,
  exp: now + DAY,
  expiresAt: now + 30 * DAY,
});
const fetchJson = (obj) => async () => ({ status: 200, text: async () => JSON.stringify(obj) });

test('OS04: онлайн deactivated/already_deactivated снимает Pro, сеть сохраняет grace', async () => {
  const S = require(path.join(SRC, 'server-license-v2.js'));
  const Pr = require(path.join(SRC, 'pr228.js'));
  for (const reason of ['deactivated', 'already_deactivated']) {
    const v = await S.validateLicenseOnline(
      { fetch: fetchJson({ ok: false, reason }) },
      'BS-AAAA-BBBB-CCCC',
      fp,
    );
    assert.strictEqual(v.pro, false, reason);
    const outcome = Pr.licenseOutcomeFromChecks(false, v);
    assert.strictEqual(outcome.kind, 'hard', reason);
    const applied = Pr.applyLicenseValidation(
      { key: 'BS-AAAA-BBBB-CCCC', status: 'active' },
      outcome,
      now,
    );
    assert.strictEqual(applied.pro, false, reason);
    assert.strictEqual(applied.license.status, reason);
    assert.strictEqual(applied.hard, true);
  }
  // Недоступность сети — по-прежнему grace активной лицензии.
  const grace = Pr.applyLicenseValidation(
    { key: 'BS-AAAA-BBBB-CCCC', status: 'active' },
    { kind: 'unreachable' },
    now,
  );
  assert.strictEqual(grace.pro, true);
});

test('OS02: штамп онлайн-проверки монотонный, мусорный прежний не якорь', () => {
  const Pr = require(path.join(SRC, 'pr228.js'));
  const prev = new Date(now - DAY).toISOString();
  const applied = Pr.applyLicenseValidation(
    { key: 'BS-AAAA-BBBB-CCCC', status: 'active', lastOnlineCheckAt: prev },
    { kind: 'ok', keyExpiresAt: null },
    now - 45 * DAY,
  );
  assert.strictEqual(applied.license.lastOnlineCheckAt, prev);
  const garbage = Pr.applyLicenseValidation(
    { key: 'BS-AAAA-BBBB-CCCC', status: 'active', lastOnlineCheckAt: '2999-01-01T00:00:00Z' },
    { kind: 'ok', keyExpiresAt: null },
    now,
  );
  assert.strictEqual(garbage.license.lastOnlineCheckAt, new Date(now).toISOString());
});

test('OS05: только fallback — pending без Pro, противоречие ядра — mismatch', () => {
  const H = require(path.join(SRC, 'hwid-license.js'));
  const onlyFallback = H.checkLocalBinding(
    { hwidComponents: comps },
    { components: { board: null, disk: null, uuid: null, fallback: h('ce-fb') }, available: 1 },
  );
  assert.strictEqual(onlyFallback.state, 'pending');
  const contradiction = H.checkLocalBinding(
    { hwidComponents: comps },
    { components: { board: h('other'), disk: null, uuid: null }, available: 1 },
  );
  assert.strictEqual(contradiction.state, 'pending'); // Ф31: одно ядро — не приговор
  assert.strictEqual(H.checkLocalBinding({ hwidComponents: comps }, fp).state, 'match');
});

test('OS08: слабый отпечаток экспорта/импорта — weak_fingerprint, чужой ПК — bound', () => {
  const S = require(path.join(SRC, 'server-license-v2.js'));
  const memFs = {
    statSync: () => ({ isFile: () => true, size: 200 }),
    readFileSync: () =>
      JSON.stringify({ format: 'blitz-license-v1', app: 'Blitz Stats', token: licToken }),
    writeFileSync: () => {},
  };
  assert.strictEqual(
    S.exportLicenseFile(
      { fs: memFs, publicKeyJwk: jwk, fingerprint: weakFp },
      '/tmp/x',
      null,
      licToken,
    ).reason,
    'weak_fingerprint',
  );
  assert.strictEqual(
    S.importLicenseFile({ fs: memFs, publicKeyJwk: jwk, fingerprint: weakFp }, 'x').reason,
    'weak_fingerprint',
  );
  const otherComps = { board: h('o1'), disk: h('o2'), uuid: h('o3'), fallback: null };
  const otherFp = {
    fingerprint: Fingerprint._combinedHash(otherComps),
    components: otherComps,
    available: 3,
    weak: false,
  };
  assert.strictEqual(
    S.importLicenseFile({ fs: memFs, publicKeyJwk: jwk, fingerprint: otherFp }, 'x').reason,
    'bound_to_other_pc',
  );
  assert.strictEqual(
    S.importLicenseFile({ fs: memFs, publicKeyJwk: jwk, fingerprint: fp }, 'x').ok,
    true,
  );
});

test('OT01/OT09: групповой селектор и комментарий видны детектору, drag ограничен', () => {
  const drag = require(path.join(SRC, 'widget-drag230.js'));
  const zones = drag.INTERACTIVE_SELECTORS.join(','); // Ф31: живой hitSel
  const mainOk =
    "ipcMain.handle('widget-manual-drag-start' ipcMain.handle('widget-manual-drag-move' " +
    "ipcMain.handle('widget-manual-drag-end' widgetManualDrag saveWidgetPos()";
  const htmlOk = "widgetManualDragStart wDragSuppressClickUntil const hitSel = '" + zones + "';";
  assert.deepStrictEqual(drag.auditWidgetDrag(htmlOk, mainOk, 'widgetManualDragMove'), []);
  assert.ok(
    drag
      .auditWidgetDrag(
        '.w-grip , .w-strip{ -webkit-app-region : drag } ' + htmlOk,
        mainOk,
        'widgetManualDragMove',
      )
      .includes('strip-app-region-drag'),
  );
  assert.ok(
    drag
      .auditWidgetDrag(
        'widgetManualDragStart wDragSuppressClickUntil <!-- ' + zones + ' -->', // комментарий не зона
        mainOk,
        'widgetManualDragMove',
      )
      .some((p) => p.startsWith('zone-missing-')),
  );
  const pos = drag.manualDragPos(
    { startScreen: { x: 200000, y: -200000 }, startPos: { x: -200000, y: 200000 } },
    { x: -200000, y: 200000 },
  );
  assert.ok(Math.abs(pos.x) <= 200000 && Math.abs(pos.y) <= 200000); // Ф31: единый кап 200000
  assert.deepStrictEqual(
    drag.manualDragPos(
      { startScreen: { x: 500, y: 500 }, startPos: { x: 3000, y: 200 } },
      { x: 900, y: 620 },
    ),
    { x: 3400, y: 320 },
  );
});

test('OT02: сигнатура ONNX и словаря, файлы из букв — не модели', () => {
  const ppocr = require(path.join(SRC, 'ppocr230.js'));
  const headFor = (name) => {
    const buf = Buffer.alloc(4096);
    if (name.endsWith('dict.txt')) {
      buf.write('а\nб\nв\nг\nд\nе\nж\nз\nи\nк\n', 0, 'utf8');
    } else {
      buf[0] = 0x08; // ir_version
      buf[1] = 0x08;
      buf[2] = 0x42; // opset_import
      buf[3] = 0x02;
    }
    return buf;
  };
  const fsOk = {
    statSync: () => ({ isFile: () => true, size: 200000 }),
    openSync: (p) => p,
    readSync: (fd, buf) => {
      const head = headFor(String(fd));
      head.copy(buf);
      // Словарь короче головы: readSync честно отдаёт только его байты.
      return String(fd).endsWith('dict.txt')
        ? Buffer.byteLength('а\nб\nв\nг\nд\nе\nж\nз\nи\nк\n')
        : 4096;
    },
    closeSync: () => {},
  };
  assert.strictEqual(ppocr.probe('/models', fsOk).available, true);
  const fsBad = {
    statSync: () => ({ isFile: () => true, size: 200000 }),
    openSync: () => 1,
    readSync: (_fd, buf) => {
      buf.fill(66);
      return 4096;
    },
    closeSync: () => {},
  };
  assert.strictEqual(ppocr.probe('/models', fsBad).available, false);
});

test('OT03-OT06: stream-объект, замороженная запись, суррогаты, владелец по id', () => {
  const stream = require(path.join(SRC, 'replay-stream230.js'));
  assert.strictEqual(stream.needsStream({ stream: 'x', streamStatus: 'ready' }), true);
  assert.strictEqual(stream.needsStream({ stream: { events: 1 }, streamStatus: 'ready' }), false);
  const h1 = 'c'.repeat(64);
  const h2 = 'd'.repeat(64);
  const feed = [
    Object.freeze({ hash: h1, streamPending: true }),
    { hash: h2, streamPending: true },
  ];
  const applied = stream.applyStreamFill(feed, [
    { hash: h1, stream: { events: 1 } },
    { hash: h2, stream: { events: 2 } },
  ]);
  assert.deepStrictEqual(
    {
      changed: applied.changed,
      filled: applied.filled,
      empty: applied.empty,
      unwritable: applied.unwritable,
    },
    { changed: 1, filled: 1, empty: 0, unwritable: 1 },
  );
  const src = {};
  src[h1] = {
    path: '/y',
    name: 'm'.repeat(254) + '\u{1F600}',
    ownerName: 'p'.repeat(63) + '\u{1F600}',
  };
  const pruned = stream.pruneStreamSources(src, [{ hash: h1, streamPending: true }]);
  assert.ok(!/[\ud800-\udbff]$/.test(pruned[h1].name));
  assert.ok(!/[\ud800-\udbff]$/.test(pruned[h1].ownerName));
  assert.strictEqual(
    stream.ownerNameOf(
      { accountId: 'null', players: [{ accountId: null, nickname: 'Чужой' }] },
      null,
    ),
    null,
  );
  assert.strictEqual(
    stream.ownerNameOf({ accountId: '007', players: [{ accountId: 7, nickname: 'Свой' }] }, null),
    'Свой',
  );
});

test('OT07/OT08: нулевая строка не блокирует, будущие базы не выравниваются', () => {
  const sync = require(path.join(SRC, 'widget-session-sync230.js'));
  const zeroFirst = sync.rowsTotals([
    { tankId: 5, battles: 0, wins: 0, damage: 0 },
    { tankId: 5, battles: 3, wins: 2, damage: 4500 },
  ]);
  assert.strictEqual(zeroFirst.contradiction, false);
  assert.strictEqual(zeroFirst.battles, 3);
  const zeroLast = sync.rowsTotals([
    { tankId: 5, battles: 3, wins: 2, damage: 4500 },
    { tankId: 5, battles: 0, wins: 0, damage: 0 },
  ]);
  assert.strictEqual(zeroLast.contradiction, false);
  const dup = sync.rowsTotals([
    { tankId: 5, battles: 3, wins: 2, damage: 4500 },
    { tankId: 5, battles: 1, wins: 1, damage: 1000 },
  ]);
  assert.strictEqual(dup.contradiction, true); // seeded: настоящий дубль — противоречие
  const future = sync.reconcileSession(
    { battles: 0, startedAt: '2999-01-01T00:00:00Z' },
    {
      startedAt: '2999-01-01T00:05:00Z',
      rows: [{ tankId: 1, battles: 1, wins: 1, damage: 2000 }],
      total: { battles: 0 },
    },
  );
  assert.strictEqual(future.sync.aligned, false);
  const nowIso = new Date().toISOString();
  // П24BB234: честное выравнивание несёт доказанную пару номер+регион
  // с обеих сторон; неизвестный владелец с обеих сторон не выравнивает.
  const honest = sync.reconcileSession(
    { battles: 0, startedAt: nowIso, accountId: 111, region: 'eu' },
    {
      startedAt: nowIso,
      accountId: 111,
      region: 'eu',
      rows: [{ tankId: 1, battles: 1, wins: 1, damage: 2000 }],
      total: { battles: 0 },
    },
  );
  assert.strictEqual(honest.sync.aligned, true);
  assert.strictEqual(honest.session.battles, 1);
});

test('OU01/OU02: реальные 742 строки снимка целы, невозможное и хвост даты — не факты', () => {
  const specsDiff = require(path.join(SRC, 'renderer', 'specs-diff230.js'));
  const specs = require(path.join(SRC, 'renderer', 'tank-specs.js'));
  const snap = specsDiff.snapshot(specs, '2026-12-14');
  assert.strictEqual(Object.keys(snap.tanks).length, 742);
  assert.strictEqual(snap.version, specs.version);
  const bad = specsDiff.snapshot(
    { version: '   ', tanks: { 9: [900, -1, 240, 100, 120, 5, 1200, 0, 1000, 0, 6, 0] } },
    '2026-12-14хвост',
  );
  assert.strictEqual(bad, null);
  const tail = specsDiff.snapshot(
    { version: '   ', tanks: { 9: [900, 40, 240, 100, 120, 5, 1200, 0, 1000, 0, 6, 0] } },
    '2026-12-14хвост',
  );
  assert.strictEqual(tail.date, null);
  assert.strictEqual(tail.version, null);
});

test('OU03-OU06: окно 50, расширение 3D, строковые id знаков и ленты', () => {
  const marks = require(path.join(SRC, 'renderer', 'marks-tracker230.js'));
  const win = marks.computeMarksTracker([], {}, [
    { battles: 1, wins: 1, at: now - 1000, tank: ' Chi-Ha ', damage: 100 },
    { battles: 1, wins: 0, at: now - 2000, tank: 'Chi-Ha', damage: 200 },
    { battles: 1, wins: 1, at: now - 3000, tank: '   ', damage: 300 },
  ]).window50.tanks;
  assert.strictEqual(win.length, 2);
  assert.ok(win.every((t) => t.name.includes('нация неизвестна')));
  const tankImage = require(path.join(SRC, 'renderer', 'tank-image230.js'));
  assert.strictEqual(
    tankImage.popupTankVisual(
      { tankId: 1, name: 'Т' },
      { quality3d: true, modelSrc: 'assets/models/t.glb' },
    ).kind,
    'model3d',
  );
  assert.notStrictEqual(
    tankImage.popupTankVisual(
      { tankId: 1, name: 'Т' },
      { quality3d: true, modelSrc: 'assets/models/t.png' },
    ).kind,
    'model3d',
  );
  const filter = require(path.join(SRC, 'renderer', 'tank-filter229.js'));
  assert.strictEqual(
    filter.replayDegreeMarks([{ accountId: '07', tankId: '321', masteryDegree: '3' }], [], 7)[
      '321'
    ],
    3,
  );
  assert.strictEqual(
    filter.ownAccountFeed([{ accountId: 55 }, { accountId: '055' }, { accountId: 56 }], '055')
      .length,
    2,
  );
});
