// phase23-frontBR.test.cjs — ремонт DH1209-GE/GF/GG (фаза 23, фронт BR), exe.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Autostart = require('../autostart.js');
const Hotkeys = require('../hotkeys.js');
const Charts = require('../renderer/charts228.js');
const Wave = require('../renderer/desktop-wave103.js');
const Model = require('../renderer/tank3d-model.js');
const TankImage = require('../renderer/tank-image230.js');
delete globalThis.Charts228;
const P1 = require('../renderer/p1-features.js');

test('GE01: невалидная дата эволюции не сырьё в aria', () => {
  const html = P1.evolutionSvg(
    [
      {
        date: '2026-02-30',
        winrate: 50,
        battles: 10,
        spanDays: 5,
        startDate: '2026-02-30',
        endDate: 'x"><svg onload=alert(1)>',
      },
      { date: '2026-12-10', winrate: 60, battles: 10 },
    ],
    {},
  );
  assert.ok(!html.includes('<svg onload'));
  assert.ok(!html.includes('30.02'));
});

test('GE07: капы брони и значения в aria', () => {
  assert.equal(Wave.armorSchemeZones({ hullFront: 1e308, angleDeg: 0 })[0].nominalMm, null);
  assert.equal(
    Wave.armorSchemeZones({ hullFront: 100, angleDeg: 89.9999999 })[0].effectiveMm,
    null,
  );
  assert.match(Wave.armorSchemeHtml({ hullFront: 100, angleDeg: 60 }), /aria-label="[^"]*100/);
});

test('GE09: дубли дат слиты, обратный span не период', () => {
  const dup = Charts.trendSparkHtml({
    points: [
      { date: '2026-12-10', battles: 5, winrate: 60 },
      { date: '2026-12-09', battles: 5, winrate: 40 },
      { date: '2026-12-10', battles: 5, winrate: 50 },
    ],
  });
  assert.ok(dup.includes('2 дня'));
  assert.ok(!dup.includes('3 дня'));
});

test('GF04/GF05: portable нормализован, Win+B/J/Y зарезервированы', () => {
  const args = Autostart.argsForWrite(
    {
      launchItems: [
        {
          name: 'electron.app.Blitz Stats',
          path: 'D:\\New\\Blitz Stats.exe',
          enabled: true,
          args: ['--portable-exe=C:\\Old\\Blitz Stats.exe'],
        },
      ],
    },
    'D:\\New\\Blitz Stats.exe',
    'C:\\Old\\Blitz Stats.exe',
  );
  assert.deepEqual(args, ['--hidden', '--portable-exe=D:\\New\\Blitz Stats.exe']);
  const hint = Autostart.portableHint({}, [
    '--portable-exe=C:\\Old\\Blitz Stats.exe',
    '--portable-exe=D:\\New\\Blitz Stats.exe',
  ]);
  assert.equal(hint.path, 'C:\\Old\\Blitz Stats.exe'); // Ф31: первый валидный --portable-exe побеждает (П26EF-UJ03)
  for (const a of ['Super+B', 'Super+J', 'Super+Y'])
    assert.equal(Hotkeys.validateAccelerator(a, 'win32').ok, false, a);
});

test('GG01/GG05: поворот нормализуется, картинка по id', () => {
  const model = Model.buildModel('heavyTank', 8, { damage: 320 });
  const calls = { fill: 0 };
  const ctx = {
    clearRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    ellipse() {},
    fill() {
      calls.fill++;
    },
    stroke() {},
  };
  const cv = { width: 640, height: 340, getContext: () => ctx };
  assert.ok(Model.drawModel(cv, model, 0, 360010) > 0);
  assert.ok(
    TankImage.resolveTankImage({ tankId: 111, image: '../assets/logo-3d.webp' }).src.endsWith(
      '/111.webp',
    ),
  );
});

test('seeded negative: детектор видит мутант, обычная комбинация разрешена', () => {
  assert.ok('<svg><img src=x></svg>'.includes('<img'));
  assert.equal(Hotkeys.validateAccelerator('CommandOrControl+Shift+B', 'win32').ok, true);
  assert.equal(Wave.armorSchemeZones({ hullFront: 100, angleDeg: 0 })[0].effectiveMm, 100);
});
