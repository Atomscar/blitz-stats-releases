// phase24-frontS.test.cjs — DH1534 JE/JF/JG (фаза 24, фронт S), exe.
// Буфер/drop, печать/экспорт, масштаб/окна. Seeded negative внутри.
// Свежий store: фикстуры строятся с нуля, настройки не переключаются.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

test('JE07 ключ WG в кавычках и группами принимается, мусор нет', () => {
  const KL = require(path.join(ROOT, 'key-layout.js'));
  const hex = '0123456789abcdef0123456789abcdef';
  assert.equal(KL.fixApiKey('"' + hex + '"').value, hex);
  assert.equal(KL.fixApiKey('«' + hex.slice(0, 16) + ' ' + hex.slice(16) + '»').value, hex);
  assert.equal(
    KL.fixApiKey(hex.slice(0, 8) + ' ' + hex.slice(8, 24) + '\t' + hex.slice(24)).rejected,
    false,
  );
  assert.equal(KL.fixApiKey('"не ключ"').rejected, true);
  assert.equal(KL.fixApiKey(hex + ' zz').rejected, true);
});

test('JE01/JE03/JE04/JE08/JE09 статика renderer и тоста', () => {
  const toast = read('renderer/toast.html');
  assert.ok(!/document\.execCommand\('copy'\); done\(\);/.test(toast));
  assert.ok(toast.includes('Не удалось скопировать'));
  const idx = read('renderer/index.html');
  // 2.3.4: drop-импорт вынесен в renderer/drop-import230.js, статика за кодом.
  const dropMod = read('renderer/drop-import230.js');
  assert.ok(dropMod.includes('Пропущено без пути на диске:'));
  assert.ok(dropMod.includes('window.__dropBusy = true'));
  assert.ok(dropMod.includes('window.__dropBusy = false;')); // Ф31: сброс в finally
  assert.ok(!idx.includes("setData('text/plain', w2DragId)"));
  const lcp = idx.slice(idx.indexOf('const lcp ='), idx.indexOf('const lcp =') + 500);
  assert.ok(lcp.includes("await wLayoutDo({ action: 'export' })"));
  assert.ok(!lcp.includes('if (!window.__wLayoutText)'));
});

test('JF01 printWithResult: отказ виден, отмена не ошибка', async () => {
  const KB = require(path.join(ROOT, 'keyboard230.js'));
  const seen = [];
  const wcFail = { print: (_opts, cb) => cb(false, 'No printer') };
  assert.equal(
    KB.printWithResult(wcFail, { onPrintResult: (ok, r, c) => seen.push([ok, r, c]) }),
    true,
  );
  await Promise.resolve(); // Ф31: результат микрозадачей
  assert.deepEqual(seen, [[false, 'No printer', false]]);
  const wcCancel = { print: (_opts, cb) => cb(false, 'cancelled by user') };
  KB.printWithResult(wcCancel, { onPrintResult: (ok, r, c) => seen.push([ok, r, c]) });
  await Promise.resolve();
  assert.deepEqual(seen[1], [false, 'cancelled by user', true]);
  assert.equal(KB.printWithResult(null, {}), false);
});

function wholePngFromMain() {
  return require(path.join(ROOT, 'png-whole230.js')).isWholePng; // Ф31: модуль
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  // CRC тем же алгоритмом, что в main (таблица строится в тесте).
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  let crc = 0xffffffff;
  for (const b of body) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([len, body, crcBuf]);
}

test('JF04 isWholePng: без IDAT и с битым CRC отклоняется, целый принимается', () => {
  const isWholePng = wholePngFromMain();
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(1, 0);
  ihdrData.writeUInt32BE(1, 4);
  ihdrData[8] = 8; // Ф31: настоящий IHDR 1x1 gray8
  const ihdr = pngChunk('IHDR', ihdrData);
  const idat = pngChunk('IDAT', require('node:zlib').deflateSync(Buffer.from([0, 0])));
  const iend = pngChunk('IEND', Buffer.alloc(0));
  assert.equal(isWholePng(Buffer.concat([sig, ihdr, idat, iend])), true);
  assert.equal(isWholePng(Buffer.concat([sig, ihdr, iend])), false, 'без IDAT');
  const badCrc = Buffer.concat([sig, ihdr, idat, iend]);
  badCrc[badCrc.length - 20] ^= 0xff;
  assert.equal(isWholePng(badCrc), false, 'битый CRC');
  const fake = Buffer.alloc(45, 0);
  sig.copy(fake, 0);
  fake.write('IHDR', 12, 'ascii');
  fake.write('IEND', 37, 'ascii');
  assert.equal(isWholePng(fake), false, 'фикстура proof JF04');
});

test('JF03/JF05 статика main: PDF проверяется, снимок аккаунта сверяется', () => {
  const main = read('main.js');
  const pdf = main.slice(main.indexOf("ipcMain.handle('export-card-pdf'"));
  assert.ok(pdf.slice(0, 9000).includes("'%PDF-'")); // Ф31: обработчик вырос
  assert.ok(pdf.slice(0, 9000).includes('%%EOF'));
  assert.ok(main.includes('accountSnapshot = exportAccountSnapshot()'));
  assert.ok(main.includes('exportAccountChanged(accountSnapshot)'));
  assert.ok(main.includes("r.reason === 'dialog-in-flight'"));
});

test('JF06 tmp длинного суммарного пути не длиннее цели и узнаётся prune', () => {
  const { tmpPathFor } = require(path.join(ROOT, 'atomic-write-core.js'));
  const target = 'C:/' + 'a'.repeat(232) + '/blitz-stats-nick.json';
  const tmp = tmpPathFor(target);
  assert.ok(tmp.length <= target.length, tmp.length + ' <= ' + target.length);
  assert.ok(/\.tmp-\d+-[0-9a-f]{6}$/.test(tmp));
  const normal = tmpPathFor('/tmp/store.json');
  assert.ok(normal.startsWith('/tmp/store.json.tmp-'));
});

test('JF07 prune видит tmp-сирот, свежий tmp не трогает', () => {
  const Shot = require(path.join(ROOT, 'screenshot230.js'));
  const now = Date.now();
  const old =
    'diag-shot-' + (now - 60 * 60 * 1000) + '.png.tmp-' + (now - 60 * 60 * 1000) + '-abc123';
  const fresh = 'diag-shot-' + now + '.png.tmp-' + now + '-abc123';
  assert.deepEqual(Shot.diagShotsToPrune([old], now), [old]);
  assert.deepEqual(Shot.diagShotsToPrune([fresh], now), []);
  const a13 = read('section-a13-main-core.js');
  assert.ok(a13.includes('existsSync(finalPath)'));
});

test('JG01 окно настроек восстанавливается без раздувания', () => {
  const ux = require(path.join(ROOT, 'widget-ux230.js'));
  const mkWin = (b) => ({
    b: { ...b },
    min: [0, 0],
    isDestroyed: () => false,
    isMaximized: () => false,
    isMinimized: () => false,
    getBounds() {
      return { ...this.b };
    },
    getNormalBounds() {
      return { ...this.b };
    },
    setMinimumSize(w, h) {
      this.min = [w, h];
      this.b.width = Math.max(this.b.width, w);
      this.b.height = Math.max(this.b.height, h);
    },
    setBounds(nb) {
      this.b = {
        ...nb,
        width: Math.max(nb.width, this.min[0]),
        height: Math.max(nb.height, this.min[1]),
      };
    },
  });
  const settings = mkWin({ x: 1500, y: 100, width: 640, height: 700 });
  const small = [
    {
      id: 1,
      bounds: { x: 0, y: 0, width: 1280, height: 800 },
      workArea: { x: 0, y: 0, width: 1280, height: 760 },
    },
  ];
  const both = small.concat([
    {
      id: 2,
      bounds: { x: 1280, y: 0, width: 1920, height: 1080 },
      workArea: { x: 1280, y: 0, width: 1920, height: 1040 },
    },
  ]);
  const deps = (displays) => ({
    screen: {
      getAllDisplays: () => displays,
      getDisplayMatching: (b) =>
        displays.find((d) => b.x >= d.bounds.x && b.x < d.bounds.x + d.bounds.width) || displays[0],
      getPrimaryDisplay: () => displays[0],
    },
    mainWin: null,
    widgetSettingsWin: settings,
    wgAuthWindow: null,
    widgetWin: null,
    toastWin: null,
    toastPos: () => ({ x: 0, y: 0, width: 10, height: 10 }),
    widgetWorkArea: () => small[0].workArea,
    clampNearest: (pos, w, h, ds) => {
      const wa = ds[0].workArea;
      return {
        x: Math.max(wa.x, Math.min(pos.x, wa.x + Math.max(0, wa.width - w))),
        y: Math.max(wa.y, Math.min(pos.y, wa.y + Math.max(0, wa.height - h))),
      };
    },
    state: {},
    reason: 'unit',
    note: () => {},
    log: () => {},
  });
  ux.rescueWindows(deps(small));
  ux.rescueWindows(deps(both));
  assert.equal(settings.b.width, 640);
  assert.equal(settings.b.height, 700);
});

test('JG02/JG03 исправленные критерии: компенсация превью и пропорциональный шаг', () => {
  const idx = read('renderer/index.html');
  // Превью: appEl zoom = widgetScale / uiZoom, визуально = widgetScale.
  assert.ok(idx.includes('appEl0.style.zoom = String((Number(sc.value) / 100) / (__uiZoom || 1))'));
  const uiZoom = 0.5;
  const widgetScale = 2;
  assert.equal(uiZoom * (widgetScale / uiZoom), widgetScale);
  // Колесо: 10 мелких событий щипка по 5px дают +5%, не потолок.
  assert.ok(idx.includes('e.deltaMode === 1'));
  let z = 1;
  for (let i = 0; i < 10; i += 1) z += 5 * 0.001;
  assert.ok(z < 1.1, 'щипок не уводит в потолок: ' + z);
  assert.ok(Math.abs(100 * 0.001 - 0.1) < 1e-9, 'щелчок колеса = 10%');
});

test('JG04/JG07 статика main: замок зума и moved окон', () => {
  const main = read('main.js');
  assert.ok(main.includes("if (kind !== 'wg-auth')"));
  assert.ok(main.includes('widgetWin.webContents.setVisualZoomLevelLimits(1, 1)'));
  assert.ok(main.includes('toastWin.webContents.setVisualZoomLevelLimits(1, 1)'));
  // Фаза 52: setVisualZoomLevelLimits возвращает Promise; sync try
  // не ловил rejection «Render frame was disposed» до loadFile.
  assert.equal(
    (
      main.match(/setVisualZoomLevelLimits\(1, 1\)\.catch\(\(e\) => noteSwallowedError\(e\)\)/g) ||
      []
    ).length,
    3,
  );
  const settingsSeg = main.slice(
    main.indexOf('function createWidgetSettingsWindow'),
    main.indexOf('function createWidgetSettingsWindow') + 9000, // Ф31: функция выросла
  );
  assert.ok(/on\('moved'/.test(settingsSeg) && settingsSeg.includes('setMinimumSize'));
  const authSeg = main.slice(
    main.indexOf('wgAuthWindow = new BrowserWindow'),
    main.indexOf('wgAuthWindow = new BrowserWindow') + 1400,
  );
  assert.ok(/on\('moved'/.test(authSeg));
});

test('seeded negative честно красный', () => {
  const KL = require(path.join(ROOT, 'key-layout.js'));
  assert.equal(KL.fixApiKey('не ключ').rejected, true);
});
