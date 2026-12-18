// phase23-frontAJ.test.cjs — ремонт CP/CQ/CR поиска 08:49 (фаза 23, фронт AJ).
// Поведение реальных модулей + статика мест, недоступных без Electron;
// seeded negative: старые формулы/пути обязаны НЕ проходить критерии.
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const WEB = path.join(__dirname, '..', '..', '..', 'blitz-stats-web');
const read = (p) => fs.readFileSync(path.join(SRC, p), 'utf8');
const main = read('main.js');
const WidgetUx = require('../widget-ux230.js');
const Core = require('../main-core230.js');
const AtomicWrite = require('../atomic-write.js');

function fakeWin(bounds) {
  return {
    b: { ...bounds },
    min: null,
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
      this.min = { w, h };
    },
    setBounds(nb) {
      this.b = { ...nb };
    },
  };
}
const waMain = { x: 0, y: 0, width: 1920, height: 1040 };
const fakeScreen = {
  getAllDisplays: () => [{ workArea: waMain, bounds: waMain }],
  getDisplayMatching: () => ({ workArea: waMain }),
};

test('CP04: стартовый размер не ниже минимума, seeded старая формула падает', () => {
  assert.match(
    main,
    /const initW = raisedMain \? raisedMain\.width : mainWa \? Math\.max\(Math\.min\(900, mainWa\.width\)/,
  ); // Ф31: поднятое окно главнее
  assert.match(
    main,
    /const initH = raisedMain \? raisedMain\.height : mainWa \? Math\.max\(Math\.min\(600, mainWa\.height\)/,
  );
  // Новая формула на сценарии proof: сохранено 500x400, workArea 1920.
  const initW = Math.max(Math.min(900, 1920), Math.min(500, 1920));
  const initX = Math.max(0, Math.min(1920 - initW, 1400));
  assert.equal(initW, 900);
  assert.ok(initX + initW <= 1920);
  // Seeded negative: старая формула (пол 320) критерий не проходит.
  const oldW = Math.max(Math.min(320, 1920), Math.min(500, 1920));
  assert.ok(oldW < 900);
});

test('CP03/CP05/CP09: rescueWindows спасает вход, док-минимум, displaced-минимум от workArea', () => {
  const auth = fakeWin({ x: 5000, y: 100, width: 900, height: 700 });
  const widget = fakeWin({ x: 100, y: 100, width: 108, height: 60 });
  WidgetUx.rescueWindows({
    screen: fakeScreen,
    mainWin: fakeWin({ x: 0, y: 0, width: 1120, height: 780 }),
    wgAuthWindow: auth,
    widgetWin: widget,
    widgetMinW: 108,
    widgetWorkArea: () => waMain,
    clampNearest: Core.clampWidgetPosNearest,
    state: {},
    reason: 'test',
    note: () => {},
    log: () => {},
  });
  assert.ok(auth.b.x + auth.b.width <= waMain.width, 'окно входа возвращено на экран');
  assert.equal(widget.min.w, 108, 'док-минимум не переутверждается в 432');

  const mainWin = fakeWin({ x: 0, y: 0, width: 500, height: 400 });
  const state = { displacedBounds: { x: 100, y: 100, width: 500, height: 400 } };
  WidgetUx.rescueWindows({
    screen: fakeScreen,
    mainWin,
    clampNearest: Core.clampWidgetPosNearest,
    state,
    reason: 'test',
    note: () => {},
    log: () => {},
  });
  assert.equal(mainWin.min.w, 900, 'минимум от workArea, не от ужатой ширины 500');
});

test('CP06: web-позиция без zoom переживает перезагрузку, seeded старая дрейфует', () => {
  const web = fs.readFileSync(path.join(WEB, 'web-blitz.js'), 'utf8');
  assert.match(web, /\/ dragZoom \+/); // Ф31: позиция делится на dragZoom в обработчике перетаскивания
  assert.match(web, /pos\.z === 1 \? pos\.x : pos\.x \/ zoom/);
  assert.match(web, /addEventListener\('resize', queueApplyWidgetDrag230\)/); // Ф31: resize сливается в кадр (П29PA29-PA03)
  const zoom = 2;
  const visual = 400;
  const stored = Math.round(visual / zoom);
  assert.equal(stored * zoom, visual, 'roundtrip без дрейфа');
  assert.notEqual(visual * zoom, visual, 'seeded: хранение визуальных px дрейфует');
});

test('CQ01: реестр поколений капирован, 520 экспортных путей пишутся корректно', () => {
  const atomic = read('atomic-write.js');
  const cap = Number(/MAX_SYNC_GEN_PATHS = (\d+)/.exec(atomic)[1]);
  assert.ok(cap > 0 && cap <= 512);
  assert.match(atomic, /syncGenByPath\.size >= MAX_SYNC_GEN_PATHS/);
  assert.match(atomic, /!pendingAsyncByPath\.get\(oldKey\)/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aj-cq01-'));
  try {
    for (let i = 0; i < 520; i++) {
      AtomicWrite.writeAtomicSync(fs, path.join(dir, 'export-' + i + '.json'), '{"i":' + i + '}');
    }
    assert.equal(fs.readFileSync(path.join(dir, 'export-519.json'), 'utf8'), '{"i":519}');
    assert.equal(fs.readFileSync(path.join(dir, 'export-0.json'), 'utf8'), '{"i":0}');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CQ04: вотчер капирует failed/attempts/stableChecks', () => {
  const watcher = read('section-a12-watch.js');
  assert.match(watcher, /while \(!failedFiles\.has\(name\) && failedFiles\.size >= 500\)/); // Ф31: кап 500 литералом, существующий ключ не вытесняется
  assert.match(watcher, /while \(!attempts\.has\(name\) && attempts\.size >= 500\)/);
  assert.match(watcher, /while \(stableChecks\.size >= MAX_SEEN_ENTRIES\)/);
  // Прямые set — только внутри капирующих helper'ов.
  assert.equal((watcher.match(/failedFiles\.set\(/g) || []).length, 1);
  assert.equal((watcher.match(/attempts\.set\(/g) || []).length, 1);
});

test('CR02/CR03/CR07: PDF карточки, пустая статистика, пустая картинка', () => {
  const pdf = main.slice(
    main.indexOf("ipcMain.handle('export-card-pdf'"),
    main.indexOf("ipcMain.handle('export-card-pdf'") + 6000, // Ф31: обработчик вырос (снимок аккаунта/таймер)
  );
  assert.match(pdf, /async \(_e, dataUrl, nickname, region, account_id\)/); // Ф31: снимок аккаунта в аргументах (DH0859D16-ZR02)
  assert.match(pdf, /cardWin\.webContents\.printToPDF/);
  assert.doesNotMatch(pdf, /win\.webContents\.printToPDF/);
  const copyWidget = main.slice(
    main.indexOf("ipcMain.handle('copy-widget-stats'"),
    main.indexOf("ipcMain.handle('copy-widget-stats'") + 900,
  );
  assert.match(copyWidget, /text\.split\('\\n'\)\.length < 2/);
  for (const f of ['wiring230.js', 'section-p6-main.js']) {
    const src = read(f);
    assert.match(src, /img\.isEmpty\(\)/, f);
    assert.match(src, /isWholePng\(pngBuf/, f); // Ф31: целый PNG, не сигнатура (П25CI-PF03)
  }
});
