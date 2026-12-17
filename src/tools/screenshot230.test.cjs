// SHOT230: авто-скриншоты — окно игры первым, чёрный кадр отказ,
// тумблер выкл = ноль захватов, ретеншн и гейт отправки в отчёт.
const test = require('node:test');
const assert = require('node:assert');
const Shot = require('../screenshot230.js');
const { createA13 } = require('../section-a13-main.js');

function thumb(bitmap) {
  return {
    isEmpty: () => false,
    toBitmap: () => bitmap,
    toPNG: () => Buffer.from('png'),
  };
}
function frameBitmap(kind) {
  const buf = Buffer.alloc(1600 * 1000 * 4);
  if (kind === 'scene') {
    for (let i = 0; i < buf.length; i += 4) {
      const v = (i / 4) % 200;
      buf[i] = v;
      buf[i + 1] = 255 - v;
      buf[i + 2] = v / 2;
      buf[i + 3] = 255;
    }
  }
  return buf;
}
function svc(over) {
  const store = {
    settings: { ocrResultPopup: true },
    preliminaryBattles: [],
    topTanks: [{ name: 'ИС-7' }],
  };
  const calls = { getSources: 0, ocr: 0, toast: 0, diagCapture: 0 };
  const files = new Map();
  const deps = Object.assign(
    {
      getStore: () => store,
      saveStore: () => {},
      broadcast: () => {},
      desktopCapturer: {
        getSources: async () => {
          calls.getSources += 1;
          return [
            { name: 'World of Tanks Blitz', thumbnail: thumb(frameBitmap('scene')) },
            { name: 'Entire Screen', display_id: '1', thumbnail: thumb(frameBitmap('scene')) },
          ];
        },
      },
      fs: {
        writeFileSync: (p, data) => files.set(p, data),
        renameSync: (a, b) => {
          files.set(b, files.get(a));
          files.delete(a);
        }, // атомарная запись DM03
        unlinkSync: (p) => files.delete(p),
        readdirSync: () => [],
        mkdirSync: () => {},
      },
      showBattleToast: () => {
        calls.toast += 1;
      },
      ocrRecognizeText: async () => {
        calls.ocr += 1;
        return {
          text: 'Победа\nИС-7\nУрон 3200 Фраги 3 Опыт 1100 Кредиты 45000\nМедали: Воин',
          confidence: 94,
        };
      },
      isGameRunning: () => true,
      knownTankNames: () => ['ИС-7'],
      gameDisplayId: () => '1',
      thumbnailSize: () => ({ width: 1600, height: 1000 }),
      tmpDir: () => '/tmp',
      tmpImagePath: () => '/tmp/ocr-result-screen-1-x.png',
      captureAppWindow: async () => {
        calls.diagCapture += 1;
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
        ihdr[9] = 0;
        const raw = Buffer.alloc(600 * 801);
        for (let y = 0; y < 600; y++) raw.fill(y % 251, y * 801 + 1, y * 801 + 801);
        return Buffer.concat([
          Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
          chunk('IHDR', ihdr),
          chunk('IDAT', zlib.deflateSync(raw)),
          chunk('IEND', Buffer.alloc(0)),
        ]); // Ф31: целый PNG
      },
      diagDir: () => '/tmp/diag-shots',
      log: () => {},
    },
    over || {},
  );
  return { svc: createA13(deps), store, calls, files };
}

test('SHOT230: окно игры выбирается раньше экрана, своё окно — никогда', () => {
  const src = Shot.pickGameWindowSource([
    { name: 'Blitz Stats', thumbnail: thumb(frameBitmap('scene')) },
    { name: 'World of Tanks Blitz', thumbnail: thumb(frameBitmap('scene')) },
  ]);
  assert.strictEqual(src.name, 'World of Tanks Blitz');
  assert.strictEqual(Shot.isGameWindowName('Blitz Stats — World of Tanks Blitz'), false);
});

test('SHOT230: чёрный и однотонный кадр — честный отказ', () => {
  assert.strictEqual(Shot.frameQuality(frameBitmap('black')).ok, false);
  const uniform = Buffer.alloc(1600 * 1000 * 4, 128);
  assert.strictEqual(Shot.frameQuality(uniform).reason, 'uniform-frame');
  assert.strictEqual(Shot.frameQuality(frameBitmap('scene')).ok, true);
});

test('SHOT230: захват окна игры -> запись, кадр удалён, статус честный', async () => {
  const { svc: s, store, files } = svc();
  const r = await s.captureOnce(Date.now());
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.entry.damage, 3200);
  assert.strictEqual(store.preliminaryBattles.length, 1);
  assert.strictEqual(files.size, 0);
  const st = s.state().screenshot;
  assert.strictEqual(st.lastCaptureOk, true);
  assert.strictEqual(st.sourceKind, 'window');
});

test('SHOT230: тумблер выкл — ноль захватов и ноль диагностических снимков', async () => {
  const { svc: s, store, calls } = svc();
  store.settings.ocrResultPopup = false;
  const r = await s.captureOnce(Date.now());
  assert.strictEqual(r.ok, false);
  const d = await s.diagnosticSnapshot('manual');
  assert.strictEqual(d.ok, false);
  assert.strictEqual(d.reason, 'disabled');
  assert.strictEqual(calls.getSources, 0);
  assert.strictEqual(calls.ocr, 0);
  assert.strictEqual(calls.diagCapture, 0);
});

test('SHOT230: низкая уверенность OCR — записи нет', async () => {
  const { svc: s, store } = svc({
    ocrRecognizeText: async () => ({
      text: 'Победа\nИС-7\nУрон 3200 Фраги 3 Опыт 1100 Кредиты 45000',
      confidence: 30,
    }),
  });
  const r = await s.captureOnce(Date.now());
  assert.strictEqual(r.ok, false);
  assert.strictEqual(store.preliminaryBattles.length, 0);
});

test('SHOT230: диагностический снимок локально, ретеншн и гейт отчёта', async () => {
  const { svc: s, store, files } = svc();
  const d = await s.diagnosticSnapshot('manual');
  assert.strictEqual(d.ok, true, d.reason);
  assert.strictEqual(d.attachAllowed, false); // отправка отчётов выкл
  assert.strictEqual(files.size, 1);
  store.settings.errorReporting = true;
  store.settings.ageConfirmed = true;
  assert.strictEqual(Shot.diagAttachAllowed({ ...store.settings, ocrResultPopup: true }), true); // Ф31
  const now = Date.now();
  const names = [
    'diag-shot-' + now + '.png',
    'diag-shot-' + (now - 8 * 86400000) + '.png',
    'other.png',
  ];
  assert.deepStrictEqual(Shot.diagShotsToPrune(names, now), [names[1]]);
});

test('SHOT230: секрет в тексте не уходит в статус', () => {
  const st = Shot.screenshotStatus({
    enabled: true,
    message: 'api_key=deadbeefdeadbeefdeadbeefdeadbeefdeadbeef ok',
  });
  assert.ok(!st.message.includes('deadbeef'));
});

test('SPEED230: кап захвата 1920x1200 и probe-маркеры', () => {
  assert.deepStrictEqual(Shot.captureSizeFor(2560, 1600, 1), { width: 1920, height: 1200 });
  assert.deepStrictEqual(Shot.captureSizeFor(1920, 1080, 1), { width: 1920, height: 1080 });
  assert.deepStrictEqual(Shot.captureSizeFor(1366, 768, 1), { width: 1366, height: 768 });
  assert.deepStrictEqual(Shot.captureSizeFor(1280, 800, 2), { width: 1920, height: 1200 });
  assert.deepStrictEqual(Shot.captureSizeFor(0, 0, 0), { width: 1920, height: 1200 });
  assert.strictEqual(Shot.probeLooksLikeResult('ПОБЕДА Урон 3847 Опыт 1293'), true);
  assert.strictEqual(Shot.probeLooksLikeResult('победа в чате'), false);
  assert.strictEqual(Shot.probeLooksLikeResult('06:12 6:4 HP 980'), false);
  assert.strictEqual(Shot.probeLooksLikeResult(''), false);
  assert.strictEqual(Shot.probeLooksLikeResult(null), false);
});

test('SPEED230: probe-гейт — бой без full OCR, результат с full, статика страхует', async () => {
  const mk = (probeText, staticFrame) => {
    const store = { settings: { ocrResultPopup: true }, preliminaryBattles: [] };
    const calls = { ocr: [], warm: 0 };
    let seed = 0;
    const s = createA13({
      getStore: () => store,
      saveStore: () => {},
      broadcast: () => {},
      desktopCapturer: {
        getSources: async () => {
          seed += staticFrame ? 0 : 1;
          const bmp = frameBitmap('scene');
          bmp[0] = seed;
          return [
            {
              name: 'World of Tanks Blitz',
              thumbnail: {
                isEmpty: () => false,
                getSize: () => ({ width: 1920, height: 1200 }),
                toBitmap: () => bmp,
                toPNG: () => Buffer.from('png'),
                resize: () => ({ toJPEG: () => Buffer.from('jpg') }),
              },
            },
          ];
        },
      },
      fs: {
        writeFileSync: () => {},
        unlinkSync: () => {},
        readdirSync: () => [],
      },
      showBattleToast: () => {},
      ocrRecognizeText: async (p) => {
        calls.ocr.push(p);
        return p.endsWith('-probe.jpg')
          ? { text: probeText, confidence: 90 }
          : { text: 'Победа IS-7 Урон 3847 Фраги 5 Опыт 1293 Кредиты 68412', confidence: 92 };
      },
      warmOcr: () => {
        calls.warm += 1;
      },
      isGameRunning: () => true,
      knownTankNames: () => ['IS-7'],
      gameDisplayId: () => '1',
      thumbnailSize: () => ({ width: 1920, height: 1200 }),
      tmpDir: () => '/tmp',
      tmpImagePath: () => '/tmp/ocr-result-screen-1-ab.png',
      log: () => {},
    });
    return { s, store, calls };
  };
  const battle = mk('06:12 6:4 HP 980 / 2100', false);
  const rb = await battle.s.captureOnce(Date.now());
  assert.strictEqual(rb.reason, 'probe-not-result');
  assert.strictEqual(battle.calls.ocr.length, 1);
  assert.strictEqual(battle.store.preliminaryBattles.length, 0);

  const result = mk('ПОБЕДА Урон Опыт', false);
  const rr = await result.s.captureOnce(Date.now());
  assert.strictEqual(rr.ok, true);
  assert.strictEqual(rr.entry.damage, 3847);
  assert.strictEqual(result.calls.ocr.length, 2);

  const stat = mk('06:12 6:4 HP 980 / 2100', true);
  assert.strictEqual((await stat.s.captureOnce(Date.now())).reason, 'probe-not-result');
  const rs = await stat.s.captureOnce(Date.now() + 2000);
  assert.strictEqual(rs.ok, true);
  assert.strictEqual(stat.calls.ocr.length, 2);

  const warm = mk('x', false);
  warm.s.syncTimer();
  assert.strictEqual(warm.calls.warm, 1);
  warm.s.stop();
});
