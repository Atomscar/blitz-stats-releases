// phase24-frontX.test.cjs — owner escape 14 Dec 2026 15:51 CET
// (фаза 24, фронт X), exe: плашка виджета тащится за любое свободное
// место, кнопки/интерактив целы, позиция сохраняется, snap к 9 точкам
// только после отпускания. Seeded negative внутри.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const Ux = require(path.join(ROOT, 'widget-ux230.js'));
const html = fs.readFileSync(path.join(ROOT, 'renderer', 'index.html'), 'utf8');
const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(ROOT, 'preload.js'), 'utf8');

test('П24X жест: клик до порога, drag после, интерактив и lock не тащатся', () => {
  const base = { button: 0, locked: false, interactive: false, dx: 0, dy: 0 };
  assert.equal(Ux.dragGestureDecision(base), 'pending');
  assert.equal(Ux.dragGestureDecision({ ...base, dx: 3, dy: 3 }), 'drag');
  assert.equal(Ux.dragGestureDecision({ ...base, dx: 30, interactive: true }), 'drag'); // Ф31: drag после порога
  assert.equal(Ux.dragGestureDecision({ ...base, dx: 30, locked: true }), 'ignore');
  assert.equal(Ux.dragGestureDecision({ ...base, dx: 30, button: 2 }), 'ignore');
  assert.equal(Ux.dragGestureDecision(null), 'ignore');
});

test('П24X позиция: старт плюс экранная дельта, мусор — null', () => {
  const session = { startScreen: { x: 1000, y: 500 }, startPos: { x: 1400, y: 40 } };
  assert.deepEqual(Ux.manualDragPos(session, { x: 900, y: 620 }), { x: 1300, y: 160 });
  assert.deepEqual(Ux.manualDragPos(session, { x: 1000, y: 500 }), { x: 1400, y: 40 });
  assert.equal(Ux.manualDragPos(null, { x: 1, y: 1 }), null);
  assert.equal(Ux.manualDragPos(session, { x: Number.NaN, y: 0 }), null);
  assert.equal(Ux.manualDragPos(session, { x: 1e9, y: 0 }), null);
});

test('П24X snap: только после отпускания и только при движении', () => {
  assert.equal(
    Ux.snapAfterDragDecision({ manualDragActive: true, locked: false, moved: true }),
    false,
  );
  assert.equal(
    Ux.snapAfterDragDecision({ manualDragActive: false, locked: false, moved: true }),
    true,
  );
  assert.equal(
    Ux.snapAfterDragDecision({ manualDragActive: false, locked: false, moved: false }),
    false,
  );
  assert.equal(
    Ux.snapAfterDragDecision({ manualDragActive: false, locked: true, moved: true }),
    false,
  );
});

test('П24X зона click-through: вся плашка, пустой резерв сквозной', () => {
  for (const sel of ['.w-strip', '.w-sub', '.w-tanks', '.w-advice', '.w-onboard']) {
    assert.ok(Ux.INTERACTIVE_SELECTORS.includes(sel), sel);
    assert.ok(html.includes(sel), sel);
  }
  assert.equal(Ux.ignoreMouseForZone(true, true), false);
  assert.equal(Ux.ignoreMouseForZone(true, false), true);
  assert.equal(Ux.ignoreMouseForZone(false, false), false);
});

test('П24X детектор гейта зелёный на живом дереве', () => {
  assert.deepEqual(Ux.auditWidgetDrag(html, main, preload), []);
  const gates = fs.readFileSync(path.join(__dirname, 'gates.cjs'), 'utf8');
  assert.ok(gates.includes("'widget-drag'"));
});

test('П24X seeded negative: сломанный класс красный поименно', () => {
  const brokenHtml =
    '.w-strip{-webkit-app-region:drag}.w-item.w-goto{-webkit-app-region:no-drag}' +
    ".w-grip{-webkit-app-region:no-drag} bg0 ? '.w-controls,.w-grip'";
  const problems = Ux.auditWidgetDrag(brokenHtml, '', '');
  for (const name of [
    'strip-app-region-drag',
    'goto-no-drag',
    'grip-no-drag',
    'renderer-no-manual-drag',
    'zone-bg0-click-through',
    'main-missing-widget-manual-drag-move',
    'main-no-save-on-drag-end',
    'preload-no-manual-drag',
  ]) {
    assert.ok(problems.includes(name), name + ' в ' + problems.join(','));
  }
});

test('П24X IPC зарегистрирован во всех реестрах', () => {
  const specs = fs.readFileSync(path.join(ROOT, 'ipc-specs.js'), 'utf8');
  const core4 = fs.readFileSync(path.join(ROOT, 'main-core4-230.js'), 'utf8');
  const registry = fs.readFileSync(path.join(__dirname, 'ipc-registry.json'), 'utf8');
  for (const ch of [
    'widget-manual-drag-start',
    'widget-manual-drag-move',
    'widget-manual-drag-end',
  ]) {
    assert.ok(specs.includes("'" + ch + "'"), ch);
    assert.ok(core4.includes("'" + ch + "'"), ch);
    assert.ok(registry.includes('"' + ch + '"'), ch);
    assert.ok(main.includes("ipcMain.handle('" + ch + "'"), ch);
  }
});
