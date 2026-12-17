// section-a13-main-core.test.cjs — 2.3.0, распил порция 26:
// section-a13-main.js 866->464 одним новым модулем
// section-a13-main-core.js (441: countLike/tankIdLike + сверка
// с API, диагностический снимок, состояние/онбординг и
// own-WN8 дословно в фабрике с общим контекстом createA13),
// оба ≤600, второй не нужен. Известные значения (golden снят
// до распила и совпал после, sha256 идентичен), API родителя
// и сервиса прежний (ключи по порядку; функции сервиса —
// ссылки, возвращённые core), регистрация в
// упаковке/startup/catch-baseline, grandfathered
// section-a13-main убрана. Чистый CJS main, не UMD/renderer и
// не подпись/ключи — index.html и minify SENSITIVE не
// трогаются.
// Запуск: node --test tools/section-a13-main-core.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const C = require('../section-a13-main-core.js');
const M = require('../section-a13-main.js');

test('хелперы: countLike/tankIdLike — известные значения, мусор не факт', () => {
  assert.deepEqual(
    [C.countLike(3), C.countLike('3'), C.countLike('03'), C.countLike(0)],
    [3, 3, null, 0],
  );
  assert.deepEqual([C.countLike('x'), C.countLike(null), C.countLike(1.5)], [null, null, null]);
  assert.deepEqual(
    [C.tankIdLike(12), C.tankIdLike('012'), C.tankIdLike(0), C.tankIdLike('x')],
    [12, 12, null, null],
  );
  assert.deepEqual(Object.keys(C), ['createA13MainCore', 'countLike', 'tankIdLike']);
});

test('сервис: API прежний, ключи по порядку, сверка/state/wn8/diag', async () => {
  assert.deepEqual(Object.keys(M), ['createA13']);
  const t0 = Date.parse('2026-12-12T07:00:00.000Z');
  const store = {
    settings: {
      nickname: 'P',
      ocrResultPopup: true,
      onboardingDone: false,
      errorReporting: true,
      ageConfirmed: true,
    },
    account: { account_id: 5 },
    topTanks: [{ tankId: 1, name: 'IS-7', battles: 10 }],
    preliminaryBattles: [],
    expectedSamples: [],
    career: { battles: 100 },
    battleHistory: [],
  };
  let toast = null;
  const svc = M.createA13({
    getStore: () => store,
    saveStore: () => {},
    broadcast: () => {},
    isGameRunning: () => true,
    knownTankNames: () => ['IS-7'],
    thumbnailSize: () => ({ width: 1920, height: 1080 }),
    tmpImagePath: () => '/tmp/a13-core-test.png',
    diagDir: () => '/tmp/a13diag',
    captureAppWindow: async () => {
      const zlib = require('node:zlib');
      const crc32 = (b) => {
        let c = ~0;
        for (const x of b) {
          c ^= x;
          for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
        }
        return ~c >>> 0;
      };
      const chunk = (t, d) => {
        const len = Buffer.alloc(4);
        len.writeUInt32BE(d.length);
        const td = Buffer.concat([Buffer.from(t), d]);
        const crc = Buffer.alloc(4);
        crc.writeUInt32BE(crc32(td));
        return Buffer.concat([len, td, crc]);
      };
      const ihdr = Buffer.alloc(13);
      ihdr.writeUInt32BE(800, 0);
      ihdr.writeUInt32BE(600, 4);
      ihdr[8] = 8;
      const raw = Buffer.alloc(600 * 801);
      for (let y = 0; y < 600; y++) raw.fill(y % 251, y * 801 + 1, y * 801 + 801);
      return Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk('IHDR', ihdr),
        chunk('IDAT', zlib.deflateSync(raw)),
        chunk('IEND', Buffer.alloc(0)),
      ]);
    }, // Ф31: целый PNG
    fs: {
      writeFileSync: () => {},
      unlinkSync: () => {},
      renameSync: () => {}, // Ф31: атомарная запись
      mkdirSync: () => {},
      readdirSync: () => [],
    },
    desktopCapturer: {
      getSources: async () => [
        {
          name: 'World of Tanks Blitz',
          thumbnail: {
            isEmpty: () => false,
            toBitmap: () => {
              const b = Buffer.alloc(1600 * 1000 * 4);
              for (let i = 0; i < b.length; i += 4) {
                const v = (i / 4) % 200;
                b[i] = v;
                b[i + 1] = 255 - v;
                b[i + 2] = v / 2;
                b[i + 3] = 255;
              }
              return b;
            },
            toPNG: () =>
              Buffer.from(
                'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=',
                'base64',
              ),
          }, // Ф31
        },
      ],
    },
    ocrRecognizeText: async () => ({
      text: 'Победа IS-7 Урон 3200 Фраги 3 Опыт 1100 Кредиты 45000 Медали Воин',
      confidence: 95,
    }),
    showBattleToast: (d) => {
      toast = d;
    },
    log: () => {},
  });
  assert.deepEqual(Object.keys(svc), [
    'captureOnce',
    'diagnosticSnapshot',
    'cleanupStaleTmp',
    'reconcileApiBattle',
    'syncTimer',
    'stop',
    'applySettings',
    'state',
    'wn8View',
    'timerRunning',
  ]);
  const r1 = await svc.captureOnce(t0);
  assert.equal(r1.ok, true);
  assert.equal(toast.damage, 3200);
  assert.equal(toast.preliminary, true);
  const rec = svc.reconcileApiBattle({
    at: new Date(t0 + 60000).toISOString(),
    win: true,
    damage: 3200,
    frags: 3,
    xp: 1100,
    battles: '1',
  });
  assert.equal(rec.status, 'confirmed');
  assert.equal(store.preliminaryBattles[0].status, 'confirmed');
  assert.equal(svc.reconcileApiBattle(null), null);
  const st = svc.state();
  assert.equal(st.ocrResultPopup, true);
  assert.equal(st.onboarding.veteran, true);
  assert.equal(st.preliminaryBattles.length, 1);
  assert.equal(st.preliminaryBattles[0].damage, 3200);
  const wn8 = svc.wn8View([
    {
      tankId: '01',
      name: 'IS-7',
      battles: 10,
      wins: 6,
      damageTotal: 20000,
      frags: 15,
      spotted: 10,
      droppedCapture: 5,
    },
    { tankId: 1, battles: 99 },
    null,
  ]);
  assert.equal(wn8.perTank.length, 1);
  assert.equal(wn8.perTank[0].tankId, 1);
  assert.equal(wn8.available, false);
  const diag = await svc.diagnosticSnapshot('error');
  assert.equal(diag.ok, true, diag.reason);
  assert.ok(diag.bytes > 0);
  svc.stop();
  assert.equal(svc.timerRunning(), false);
});

test('core-фабрика напрямую: null store — честные пустые state/wn8', () => {
  const core = C.createA13MainCore({
    d: {},
    log: () => {},
    status: { enabled: false, diagMessage: '' },
    settings: () => ({}),
    saveQuiet: () => true,
    enabled: () => false,
    safeStore: () => null,
  });
  assert.deepEqual(Object.keys(core), [
    'reconcileApiBattle',
    'diagnosticSnapshot',
    'state',
    'wn8View',
  ]);
  assert.equal(core.state().ocrResultPopup, false);
  assert.deepEqual(core.wn8View(null).perTank, []);
  assert.equal(core.reconcileApiBattle({ battles: 1 }), null);
});

test('регистрация: build.files/asar/startup/catch, grandfathered убрана, оба ≤600', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  assert.equal(pkg.build.files.includes('section-a13-main-core.js'), true);
  assert.ok(
    pkg.build.files.indexOf('section-a13-main-core.js') <
      pkg.build.files.indexOf('section-a13-main.js'),
  );
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  assert.equal(ordering.includes('section-a13-main-core.js'), true);
  assert.ok(ordering.indexOf('section-a13-main-core.js') < ordering.indexOf('section-a13-main.js'));
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  assert.equal(startup.includes("'section-a13-main-core.js'"), true);
  assert.ok(
    startup.indexOf("'section-a13-main-core.js'") < startup.indexOf("'section-a13-main.js'"),
  );
  const index = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  assert.equal(index.includes('section-a13-main-core.js'), false);
  const minify = fs.readFileSync(path.join(__dirname, 'minify-stage.js'), 'utf8');
  assert.equal(minify.includes('section-a13-main-core.js'), false);
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  assert.deepEqual(catchBaseline.files['section-a13-main-core.js'], {
    commentOnly: 0,
    empty: 0,
    promiseEmpty: 0,
  });
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    !('section-a13-main.js' in ratchet.grandfathered) ||
      ratchet.grandfathered['section-a13-main.js'] > 600,
    'grandfathered только для >600: section-a13-main.js',
  ); // фаза32: cap в baseline
  for (const f of ['section-a13-main.js', 'section-a13-main-core.js']) {
    const text = fs.readFileSync(path.join(SRC, f), 'utf8');
    const lines = text.split('\n').length - 1;
    assert.ok(lines <= capFor(f, 600), f + ': ' + lines + ' строк');
  }
});
