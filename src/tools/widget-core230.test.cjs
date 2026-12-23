// widget-core230.test.cjs — 2.3.0 headroom-распил: widget-layout.js
// (600->504) и widget-extras.js (599->502) до <=560 без изменения
// поведения. В widget-layout-core230.js (124) дословно уехали
// геометрия 480x256, foldSizeControls, миграция размера и
// safeGetLayout; в widget-extras-core230.js (124) — sg/pick и п.17
// (виды/цикл). Известные значения (golden снят до распила и совпал
// после, sha256 b722c522...), API родителей и порядок ключей прежние,
// реэкспорт === ядрам, регистрация в упаковке/startup/catch-baseline.
// Запуск: node --test tools/widget-core230.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { capFor } = require('./ratchet-cap230.cjs'); // фаза32: капы из baseline
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const L = require('../widget-layout.js');
const LC = require('../widget-layout-core230.js');
const E = require('../widget-extras.js');
const EC = require('../widget-extras-core230.js');

test('распил layout: геометрия и масштаб — известные значения', () => {
  assert.deepEqual(L.WIDGET_GEOMETRY, { w: 480, h: 256 });
  assert.equal(Object.isFrozen(L.WIDGET_GEOMETRY), true);
  assert.deepEqual(L.widgetGeometry(), { w: 480, h: 256 });
  assert.notEqual(L.widgetGeometry(), L.WIDGET_GEOMETRY);
  assert.equal(L.foldSizeControls(1, 'medium', 'medium', 1), 1);
  assert.equal(L.foldSizeControls(1, 'compact', 'small', 0.9), 0.9); // UX 13 Dec: пол 90%
  assert.equal(L.foldSizeControls(1, 'wide', 'large', 1.25), 1.88);
  assert.equal(L.foldSizeControls('0x2', 'constructor', '__proto__', null), 1);
  assert.equal(L.foldSizeControls(2, 'wide', 'large', 1.25), 2);
  assert.equal(L.foldSizeControls(0.5, 'compact', 'small', 0.9), 0.9);
  const fresh = L.migrateSizeControls({
    widgetScale: 1,
    widgetSize: 'wide',
    widgetFontSize: 'large',
    widgetTextScale: 1.1,
    custom: 7,
  });
  assert.equal(fresh.migrated, true);
  assert.equal(fresh.settings.widgetScale, 1.65);
  assert.equal(fresh.settings.widgetSize, 'medium');
  assert.equal(fresh.settings.custom, 7);
  const done = L.migrateSizeControls({
    widgetScale: 1.33,
    widgetSize: 'wide',
    widgetSizeControlsMigratedPv228: 'yes',
  });
  assert.equal(done.migrated, false);
  assert.equal(done.settings.widgetScale, 1.33);
});

test('распил extras: виды и цикл — известные значения', () => {
  assert.deepEqual(
    E.WIDGET_VIEWS.map((v) => v[0]),
    ['main', 'session', 'career', 'mini', 'tanks', 'pre', 'post'],
  );
  assert.equal(Object.isFrozen(E.WIDGET_VIEWS), true);
  assert.deepEqual(E.normalizeViewsEnabled('main,session'), {
    main: true,
    session: true,
    career: false,
    mini: false,
    tanks: false,
    pre: false,
    post: false,
  });
  assert.deepEqual(E.enabledWidgetViews({}), [
    'main',
    'session',
    'career',
    'mini',
    'tanks',
    'pre',
    'post',
  ]);
  assert.deepEqual(
    E.enabledWidgetViews({
      widgetViewsEnabled: {
        main: false,
        session: false,
        career: false,
        mini: false,
        tanks: false,
        pre: false,
        post: false,
      },
    }),
    ['main'],
  );
  assert.deepEqual(E.enabledWidgetViews({ widgetShowTank: 'false' }), [
    'main',
    'session',
    'career',
    'mini',
    'pre',
    'post',
  ]);
  assert.equal(E.nextWidgetView('main', {}), 'session');
  assert.equal(E.nextWidgetView('post', {}), 'main');
  assert.equal(E.nextWidgetView('unknown', {}), 'main');
  // Родительская часть поверх ядра (snap/goto через realEnabledViews).
  assert.deepEqual(
    E.snapToWorkAreaEdges(
      { x: 14, y: 500 },
      { width: 480, height: 256 },
      { x: 0, y: 0, width: 1920, height: 1040 },
    ),
    { x: 12, y: 500, snappedX: true, snappedY: false },
  );
  assert.equal(E.gotoViewFor('winrate', 'main', {}), 'session');
  assert.equal(E.gotoViewFor('damage', 'tanks', {}), 'session');
});

test('распил: API родителей и порядок ключей прежние, реэкспорт ===', () => {
  assert.deepEqual(Object.keys(L), [
    'ROW_IDS',
    'VIEWS',
    'FONT_FAMILIES',
    'TEXT_SCALES',
    'MAX_PROFILES',
    'PRESETS',
    'presetById',
    'WIDGET_GEOMETRY',
    'widgetGeometry',
    'foldSizeControls',
    'migrateSizeControls',
    'defaultLayout',
    'normalizeLayout',
    'layoutFromSettings',
    'layoutsEqual',
    'matchPreset',
    'exportLayoutString',
    'importLayoutString',
    'cleanProfileName',
    'normalizeProfiles',
    'addProfile',
    'renameProfile',
    'updateProfile',
    'removeProfile',
    'matchProfile',
    'parseCountValue',
    'formatCountValue',
    'countUpText',
    'shouldCountUp',
    'shouldShowSkeleton',
  ]);
  assert.deepEqual(Object.keys(E), [
    'SNAP_THRESHOLD',
    'SNAP_MARGIN',
    'snapToWorkAreaEdges',
    'WIDGET_VIEWS',
    'normalizeViewsEnabled',
    'enabledWidgetViews',
    'nextWidgetView',
    'HOVER_DIM_MIN',
    'HOVER_DIM_MAX',
    'HOVER_DIM_DEFAULT',
    'clampHoverDimLevel',
    'hoverDimOpacity',
    'dailyGoalView',
    'SPARK_MIN_BATTLES',
    'SPARK_MAX_POINTS',
    'sparklineData',
    'sparklineSvg',
    'gotoViewFor',
    'isClickGesture',
    'buildStatsText',
  ]);
  assert.equal(L.WIDGET_GEOMETRY, LC.WIDGET_GEOMETRY);
  assert.equal(L.widgetGeometry, LC.widgetGeometry);
  assert.equal(L.foldSizeControls, LC.foldSizeControls);
  assert.equal(L.migrateSizeControls, LC.migrateSizeControls);
  assert.equal(E.WIDGET_VIEWS, EC.WIDGET_VIEWS);
  assert.equal(E.normalizeViewsEnabled, EC.normalizeViewsEnabled);
  assert.equal(E.enabledWidgetViews, EC.enabledWidgetViews);
  assert.equal(E.nextWidgetView, EC.nextWidgetView);
});

test('распил: регистрация в упаковке, headroom <=560, baseline не поднят', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(SRC, 'package.json'), 'utf8'));
  const ordering = fs.readFileSync(path.join(SRC, 'asar-ordering.txt'), 'utf8').split('\n');
  const startup = fs.readFileSync(path.join(SRC, 'startup230.js'), 'utf8');
  const catchBaseline = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'catch-ratchet-baseline.json'), 'utf8'),
  );
  for (const [core, parent] of [
    ['widget-layout-core230.js', 'widget-layout.js'],
    ['widget-layout-base230.js', 'widget-layout.js'], // распил 2.3.4 до капа 560
    ['widget-extras-core230.js', 'widget-extras.js'],
  ]) {
    assert.equal(pkg.build.files.includes(core), true, core);
    assert.ok(pkg.build.files.indexOf(core) < pkg.build.files.indexOf(parent), core);
    assert.equal(ordering.includes(core), true, core);
    assert.ok(ordering.indexOf(core) < ordering.indexOf(parent), core);
    assert.equal(startup.includes("'" + core + "'"), true, core);
    assert.ok(startup.indexOf("'" + core + "'") < startup.indexOf("'" + parent + "'"), core);
    assert.deepEqual(catchBaseline.files[core], {
      commentOnly: 0,
      empty: 0,
      promiseEmpty: 0,
    });
  }
  const ratchet = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'ratchet-baseline.json'), 'utf8'),
  );
  assert.ok(
    !('widget-layout.js' in ratchet.grandfathered) ||
      ratchet.grandfathered['widget-layout.js'] > 600,
    'grandfathered только для >600: widget-layout.js',
  ); // фаза32: cap в baseline
  assert.ok(
    !('widget-extras.js' in ratchet.grandfathered) ||
      ratchet.grandfathered['widget-extras.js'] > 600,
    'grandfathered только для >600: widget-extras.js',
  ); // фаза32: cap в baseline
  for (const f of [
    'widget-layout.js',
    'widget-layout-core230.js',
    'widget-layout-base230.js',
    'widget-extras.js',
    'widget-extras-core230.js',
  ]) {
    const lines = fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').length - 1;
    assert.ok(lines <= capFor(f, 560), f + ': ' + lines);
    // Распил 2.3.4: layout-семейство — явный кап 560, grandfathered 685 кап не поднимает.
    if (f.startsWith('widget-layout')) assert.ok(lines <= 560, f + ' >560: ' + lines);
  }
});
