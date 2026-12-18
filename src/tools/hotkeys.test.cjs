// Blitz Stats — тесты горячих клавиш (2.2.7, п.3).
// Запуск: node --test tools/hotkeys.test.cjs
// Проверяет ЖИВОЙ модуль hotkeys.js: человекочитаемый формат,
// честная проверка конфликтов (своя регистрация — не «занято»),
// сохранение и сброс к умолчанию. Electron не нужен — мок globalShortcut.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const requireHere = createRequire(__filename);
const Hotkeys = requireHere('../hotkeys.js');

// Мок electron.globalShortcut: хранит зарегистрированные комбинации.
function mockShortcut() {
  const reg = new Set();
  return {
    _reg: reg,
    isRegistered(acc) {
      return reg.has(acc);
    },
    register(acc) {
      if (reg.has(acc)) return false;
      reg.add(acc);
      return true;
    },
    unregister(acc) {
      reg.delete(acc);
    },
    unregisterAll() {
      reg.clear();
    },
  };
}

function defs(acc) {
  return [{ id: 'toggle-widget', accelerator: acc, action: () => {} }];
}

test('formatAccelerator: «Ctrl + Shift + B», а не «CommandOrControl+Shift+B»', () => {
  assert.equal(Hotkeys.formatAccelerator('CommandOrControl+Shift+B'), 'Ctrl + Shift + B');
  assert.equal(Hotkeys.formatAccelerator('Ctrl+Shift+B'), 'Ctrl + Shift + B');
  assert.equal(Hotkeys.formatAccelerator('Alt+F4'), 'Alt + F4');
  assert.equal(Hotkeys.formatAccelerator('Meta+X'), 'Win + X');
  assert.equal(Hotkeys.formatAccelerator('CommandOrControl+Alt+Delete'), 'Ctrl + Alt + Delete');
  assert.equal(Hotkeys.formatAccelerator(''), '');
  assert.equal(Hotkeys.formatAccelerator(null), '');
});

test('своя регистрация — не конфликт: пересохранение той же клавиши проходит', () => {
  const gs = mockShortcut();
  // 1) первая регистрация (запуск приложения).
  const first = Hotkeys.registerHotkeys(gs, defs('CommandOrControl+Shift+B'));
  assert.equal(first['toggle-widget'].ok, true);
  // 2) перерегистрация после saveSettings — та же комбинация, owned.
  // Без фикса owned это был бы ложный «conflict».
  const again = Hotkeys.registerHotkeys(gs, defs('CommandOrControl+Shift+B'), {
    owned: ['CommandOrControl+Shift+B'],
  });
  assert.equal(again['toggle-widget'].ok, true, JSON.stringify(again));
  // 3) ПDH0759-WD01: та же комбинация БЕЗ owned, но тот же id уже
  // регистрировался этим модулем — модуль помнит свою регистрацию,
  // это не чужой конфликт (прежнее ожидание conflict отменено WD01).
  const noOwned = Hotkeys.registerHotkeys(gs, defs('CommandOrControl+Shift+B'));
  assert.equal(noOwned['toggle-widget'].ok, true, JSON.stringify(noOwned));
  // 4) Чужая занятость без памяти модуля — честный конфликт.
  const gsForeign = mockShortcut();
  gsForeign.register('CommandOrControl+Shift+B');
  const foreign = Hotkeys.registerHotkeys(gsForeign, defs('CommandOrControl+Shift+B'));
  assert.equal(foreign['toggle-widget'].ok, false);
  assert.equal(foreign['toggle-widget'].reason, 'conflict');
});

test('чужая комбинация — конфликт с человекочитаемым текстом', () => {
  // Ф31-ZLV04: Ctrl+Shift+Y теперь reserved (повтор в редакторах),
  // свободный пример чужой занятости — Ctrl+Shift+F13.
  const gs = mockShortcut();
  gs.register('CommandOrControl+Shift+F13'); // «другое приложение» заняло её
  const r = Hotkeys.registerHotkeys(gs, defs('CommandOrControl+Shift+F13'));
  assert.equal(r['toggle-widget'].ok, false);
  assert.equal(r['toggle-widget'].reason, 'conflict');
  assert.ok(r['toggle-widget'].message.includes('Ctrl + Shift + F13'), r['toggle-widget'].message);
  assert.ok(!r['toggle-widget'].message.includes('CommandOrControl'), r['toggle-widget'].message);
  assert.ok(!r['toggle-widget'].message.includes('самой Blitz Stats'), r['toggle-widget'].message);
});

test('смена клавиши: старая снимается, новая регистрируется', () => {
  const gs = mockShortcut();
  Hotkeys.registerHotkeys(gs, defs('CommandOrControl+Shift+B'));
  const r = Hotkeys.registerHotkeys(gs, defs('CommandOrControl+Shift+F13'), {
    owned: ['CommandOrControl+Shift+B'],
  });
  assert.equal(r['toggle-widget'].ok, true);
  assert.equal(gs.isRegistered('CommandOrControl+Shift+B'), false, 'старая снята');
  assert.equal(gs.isRegistered('CommandOrControl+Shift+F13'), true, 'новая стоит');
});

test('сброс к умолчанию: Ctrl + Shift + B валиден и регистрируется', () => {
  assert.equal(Hotkeys.DEFAULT_ACCELERATOR, 'CommandOrControl+Shift+B');
  assert.equal(Hotkeys.isValidAccelerator(Hotkeys.DEFAULT_ACCELERATOR), true);
  const gs = mockShortcut();
  const r = Hotkeys.registerHotkeys(gs, defs(Hotkeys.DEFAULT_ACCELERATOR));
  assert.equal(r['toggle-widget'].ok, true);
});

test('неверные комбинации отклоняются', () => {
  const gs = mockShortcut();
  assert.equal(
    Hotkeys.registerHotkeys(gs, defs('B'))['toggle-widget'].reason,
    'weak-modifier',
    'одна клавиша без модификатора (2.2.8: причина точнее invalid)',
  );
  assert.equal(Hotkeys.registerHotkeys(gs, defs(''))['toggle-widget'].reason, 'invalid');
  assert.equal(
    Hotkeys.registerHotkeys(gs, defs('Ctrl+Shift+Foo'))['toggle-widget'].reason,
    'invalid',
  );
  // П26DJ-RX02: Ctrl+Shift+F12 зарезервирован (devtools), свободна F13.
  assert.equal(Hotkeys.isValidAccelerator('CommandOrControl+Shift+F12'), false);
  assert.equal(Hotkeys.isValidAccelerator('CommandOrControl+Shift+F13'), true);
  // AU01: Ctrl+Space зарезервирован (редактор/IME).
  // JW01-230: Ctrl+Shift+Space тоже зарезервирован (подсказка
  // параметров/IME) — прежнее AU01-разрешение отменено аудитом JW.
  assert.equal(Hotkeys.isValidAccelerator('CommandOrControl+Space'), false);
  assert.equal(Hotkeys.isValidAccelerator('CommandOrControl+Shift+Space'), false);
});

// --- 2.2.8 пакет П0: баги глубокого анализа 12 Dec 2026 ---
// Первая фаза — свежий store с дефолтами, переключатели не трогаем.
test('свежие дефолты: Ctrl+Shift+B и Ctrl+Shift+V валидны (DH1519-JC01) и регистрируются', () => {
  const defs = Hotkeys.defaultHotkeyDefs({}, { toggleWidget: () => {}, cycleWidgetView: () => {} });
  assert.deepEqual(
    defs.map((d) => d.accelerator),
    ['CommandOrControl+Shift+B', 'CommandOrControl+Shift+V'],
  );
  const gs = mockShortcut();
  const r = Hotkeys.registerHotkeys(gs, defs);
  assert.equal(r['toggle-widget'].ok, true);
  assert.equal(r['cycle-widget-view'].ok, true);
});

test('русская раскладка: e.code=KeyB при e.key=«И» даёт валидную комбинацию', () => {
  const layout = new Map([['KeyB', 'и']]);
  const r = Hotkeys.acceleratorFromKeyEvent(
    { code: 'KeyB', key: 'И', ctrlKey: true, shiftKey: true },
    layout,
  );
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.accelerator, 'CommandOrControl+Shift+B');
  assert.equal(Hotkeys.isValidAccelerator(r.accelerator), true);
  assert.ok(r.display.includes('клавиша И'), r.display);
  // Без layoutMap подпись — физическая клавиша, комбинация та же.
  const noMap = Hotkeys.acceleratorFromKeyEvent({ code: 'KeyB', key: 'И', ctrlKey: true });
  assert.equal(noMap.accelerator, 'CommandOrControl+B');
});

test('пунктуация: Ctrl+,/.// — литеральные символы Electron, имена канонизируются', () => {
  // AU01: Ctrl+, зарезервирован (настройки в браузерах/IDE) — отказ ниже.
  // IV11-230: Ctrl+. и Ctrl+/ тоже зарезервированы системой/IDE — отказ.
  for (const [code, ch] of [
    ['Period', '.'],
    ['Slash', '/'],
  ]) {
    const r = Hotkeys.acceleratorFromKeyEvent({ code, key: ch, ctrlKey: true });
    assert.equal(r.ok, false, code + ' ' + JSON.stringify(r));
    assert.equal(Hotkeys.isValidAccelerator('CommandOrControl+' + ch), false);
  }
  assert.equal(Hotkeys.normalizeAccelerator('Ctrl+Comma'), 'CommandOrControl+,');
  assert.equal(Hotkeys.normalizeAccelerator('Ctrl+Period'), 'CommandOrControl+.');
  assert.equal(Hotkeys.isValidAccelerator('CommandOrControl+,'), false);
  assert.equal(
    Hotkeys.acceleratorFromKeyEvent({ code: 'Comma', key: ',', ctrlKey: true }).ok,
    false,
    'Ctrl+, reserved (AU01)',
  );
});

test('Shift+B и Alt+B без Ctrl — отказ с причиной, не глобальный перехват ввода', () => {
  for (const acc of ['Shift+B', 'Alt+B', 'Alt+Shift+B', 'B']) {
    const v = Hotkeys.validateAccelerator(acc);
    assert.equal(v.ok, false, acc);
    assert.equal(v.reason, 'weak-modifier', acc);
    assert.ok(v.message.includes('Ctrl'), v.message);
    assert.equal(Hotkeys.isValidAccelerator(acc), false, acc);
  }
  const cap = Hotkeys.acceleratorFromKeyEvent({ code: 'KeyB', key: 'B', shiftKey: true });
  assert.equal(cap.ok, false);
  assert.equal(cap.reason, 'weak-modifier');
  // DH1519-JC01: Ctrl+Shift+V — ряд AltGr, запрещена; Ctrl+Shift+V и Win+F5 разрешены.
  assert.equal(Hotkeys.isValidAccelerator('CommandOrControl+Alt+V'), false);
  assert.equal(Hotkeys.isValidAccelerator('CommandOrControl+Shift+V'), true);
  assert.equal(Hotkeys.isValidAccelerator('Super+F5'), true);
  assert.equal(Hotkeys.isValidAccelerator('Super+B'), false);
});

test('канонизация: CmdOrCtrl/control/дубли/порядок/NumSubtract/Win', () => {
  assert.equal(Hotkeys.normalizeAccelerator('CmdOrCtrl+Shift+B'), 'CommandOrControl+Shift+B');
  assert.equal(Hotkeys.normalizeAccelerator('control+shift+b'), 'CommandOrControl+Shift+B');
  assert.equal(Hotkeys.isValidAccelerator('control+shift+b'), true);
  assert.equal(
    Hotkeys.normalizeAccelerator('CommandOrControl+CommandOrControl+B'),
    'CommandOrControl+B',
  );
  assert.equal(Hotkeys.normalizeAccelerator('Shift+Ctrl+B'), 'CommandOrControl+Shift+B');
  assert.equal(Hotkeys.normalizeAccelerator('Ctrl+Option+V'), 'CommandOrControl+Alt+V');
  assert.equal(Hotkeys.normalizeAccelerator('Ctrl+NumSubtract'), 'CommandOrControl+numsub');
  assert.equal(Hotkeys.normalizeAccelerator('Meta+B'), 'Super+B');
  assert.equal(Hotkeys.formatAccelerator('Super+B'), 'Win + B');
  // Захват Win+B не превращается молча в Ctrl+B.
  const win = Hotkeys.acceleratorFromKeyEvent({ code: 'KeyB', key: 'b', metaKey: true });
  assert.equal(win.accelerator, 'Super+B');
});

test('внутренний конфликт в разной записи — conflict-internal, не «другое приложение»', () => {
  const gs = mockShortcut();
  const r = Hotkeys.registerHotkeys(gs, [
    { id: 'toggle-widget', accelerator: 'CommandOrControl+Shift+B', action: () => {} },
    { id: 'cycle-widget-view', accelerator: 'CmdOrCtrl+Shift+B', action: () => {} },
  ]);
  assert.equal(r['toggle-widget'].ok, true);
  assert.equal(r['cycle-widget-view'].ok, false);
  assert.equal(r['cycle-widget-view'].reason, 'conflict-internal');
});

test('конфликт с занятой: старая регистрация остаётся (откат), честное сообщение', () => {
  const gs = mockShortcut();
  gs.register('CommandOrControl+Shift+F13'); // другое приложение
  Hotkeys.registerHotkeys(gs, defs('CommandOrControl+Shift+B'));
  const r = Hotkeys.registerHotkeys(gs, defs('CommandOrControl+Shift+F13'), {
    owned: ['CommandOrControl+Shift+B'],
    previousById: { 'toggle-widget': 'CommandOrControl+Shift+B' },
  });
  assert.equal(r['toggle-widget'].ok, false);
  assert.equal(r['toggle-widget'].reason, 'conflict');
  assert.equal(r['toggle-widget'].rolledBack, true);
  assert.equal(r['toggle-widget'].activeAccelerator, 'CommandOrControl+Shift+B');
  assert.ok(r['toggle-widget'].message.includes('оставлена прежняя Ctrl + Shift + B'));
  assert.equal(gs.isRegistered('CommandOrControl+Shift+B'), true, 'старая жива');
});

test('невалидная смена тоже не убивает старую регистрацию', () => {
  const gs = mockShortcut();
  Hotkeys.registerHotkeys(gs, defs('CommandOrControl+Shift+B'));
  const r = Hotkeys.registerHotkeys(gs, defs('Shift+K'), {
    owned: ['CommandOrControl+Shift+B'],
    previousById: { 'toggle-widget': 'CommandOrControl+Shift+B' },
  });
  assert.equal(r['toggle-widget'].ok, false);
  assert.equal(r['toggle-widget'].reason, 'weak-modifier');
  assert.equal(gs.isRegistered('CommandOrControl+Shift+B'), true);
});

test('успешная смена снимает старую только после регистрации новой', () => {
  const gs = mockShortcut();
  Hotkeys.registerHotkeys(gs, defs('CommandOrControl+Shift+B'));
  const r = Hotkeys.registerHotkeys(gs, defs('CommandOrControl+Shift+F13'), {
    owned: ['CommandOrControl+Shift+B'],
    previousById: { 'toggle-widget': 'CommandOrControl+Shift+B' },
  });
  assert.equal(r['toggle-widget'].ok, true);
  assert.equal(gs.isRegistered('CommandOrControl+Shift+B'), false);
  assert.equal(gs.isRegistered('CommandOrControl+Shift+F13'), true);
});

// --- ПХОТ229: остатки deep-analysis 19:06 CET ---
function mockMapShortcut(external) {
  const reg = new Map(Object.entries(external || {}));
  return {
    reg,
    isRegistered: (a) => reg.has(a),
    register: (a, fn) => {
      if (reg.has(a)) return false;
      reg.set(a, fn);
      return true;
    },
    unregister: (a) => reg.delete(a),
    unregisterAll: () => reg.clear(),
  };
}

test('ПХОТ229: Command/Cmd на Windows/Linux — платформенный отказ, на macOS валиден', () => {
  for (const plat of ['win32', 'linux']) {
    assert.equal(Hotkeys.validateAccelerator('Command+B', plat).ok, false, plat);
    assert.equal(Hotkeys.validateAccelerator('Command+B', plat).reason, 'unsupported-platform');
    assert.equal(Hotkeys.validateAccelerator('Cmd+Shift+B', plat).ok, false, plat);
    assert.ok(Hotkeys.validateAccelerator('Cmd+Shift+B', plat).message.includes('Ctrl'));
  }
  assert.equal(Hotkeys.isValidAccelerator('Command+Shift+B', 'darwin'), true);
  assert.equal(Hotkeys.isValidAccelerator('Command+B', 'darwin'), false); // ПDH2254D16-ZJZ06 darwin Command = CommandOrControl физически, один вердикт
  assert.equal(Hotkeys.isValidAccelerator('CommandOrControl+Shift+B', 'win32'), true);
});

test('ПХОТ229: перекрёстная смена — откат не указывает на чужую регистрацию (оба порядка)', () => {
  const fnA = () => 'A';
  const fnB = () => 'B';
  // a забирает прежнюю b, новая b занята: b без отката на клавишу a.
  let gs = mockMapShortcut({
    'CommandOrControl+Shift+V': fnB,
    'CommandOrControl+Shift+B': fnA,
    'CommandOrControl+Shift+F13': 'other',
  });
  let r = Hotkeys.registerHotkeys(
    gs,
    [
      { id: 'a', accelerator: 'Ctrl+Shift+V', action: fnA },
      { id: 'b', accelerator: 'Ctrl+Shift+F13', action: fnB },
    ],
    {
      owned: ['CommandOrControl+Shift+B', 'CommandOrControl+Shift+V'],
      previousById: { a: 'CommandOrControl+Shift+B', b: 'CommandOrControl+Shift+V' },
    },
  );
  assert.equal(r.a.ok, true);
  assert.equal(r.b.ok, false);
  assert.equal(r.b.rolledBack, false, JSON.stringify(r.b));
  assert.equal(r.b.activeAccelerator, '');
  // DH1006D16-ZAN01: регистрируется обёртка антиповтора, не fnA как есть;
  // принадлежность доказывается вызовом.
  assert.equal(gs.reg.get('CommandOrControl+Shift+V')(), 'A');
  // a падает с откатом, потом b забирает прежнюю a: откат a честно снят.
  gs = mockMapShortcut({
    'CommandOrControl+Shift+B': fnA,
    'CommandOrControl+Shift+V': fnB,
    'CommandOrControl+Shift+F13': 'other',
  });
  r = Hotkeys.registerHotkeys(
    gs,
    [
      { id: 'a', accelerator: 'Ctrl+Shift+F13', action: fnA },
      { id: 'b', accelerator: 'Ctrl+Shift+B', action: fnB },
    ],
    {
      owned: ['CommandOrControl+Shift+B', 'CommandOrControl+Shift+V'],
      previousById: { a: 'CommandOrControl+Shift+B', b: 'CommandOrControl+Shift+V' },
    },
  );
  assert.equal(r.b.ok, true);
  assert.equal(r.a.rolledBack, false, JSON.stringify(r.a));
  assert.equal(r.a.activeAccelerator, '');
  assert.equal(gs.reg.get('CommandOrControl+Shift+B')(), 'B'); // обёртка ZAN01, см. выше
  // Честный обмен местами обеими клавишами по-прежнему работает.
  gs = mockMapShortcut({ 'CommandOrControl+Shift+B': fnA, 'CommandOrControl+Shift+V': fnB });
  r = Hotkeys.registerHotkeys(
    gs,
    [
      { id: 'a', accelerator: 'Ctrl+Shift+V', action: fnA },
      { id: 'b', accelerator: 'Ctrl+Shift+B', action: fnB },
    ],
    {
      owned: ['CommandOrControl+Shift+B', 'CommandOrControl+Shift+V'],
      previousById: { a: 'CommandOrControl+Shift+B', b: 'CommandOrControl+Shift+V' },
    },
  );
  assert.equal(r.a.ok, true);
  assert.equal(r.b.ok, true);
});

test('ПХОТ229: дубль id, def без action, мусорные формы не бросают и не теряют регистрацию', () => {
  const gs = mockMapShortcut();
  const r = Hotkeys.registerHotkeys(gs, [
    { id: 'a', accelerator: 'Ctrl+Shift+B', action: () => {} },
    { id: 'a', accelerator: 'Ctrl+Shift+C', action: () => {} },
  ]);
  assert.equal(gs.reg.size, 1);
  assert.equal(r.a.accelerator, 'CommandOrControl+Shift+B');
  assert.equal(r.a.duplicateIgnored, true);
  const noAction = Hotkeys.registerHotkeys(mockMapShortcut(), [
    { id: 'a', accelerator: 'Ctrl+Shift+B' },
  ]);
  assert.equal(noAction.a.ok, false);
  assert.equal(noAction.a.reason, 'invalid-action');
  assert.doesNotThrow(() => Hotkeys.registerHotkeys(mockMapShortcut(), { id: 'a' }));
  assert.doesNotThrow(() => Hotkeys.registerHotkeys(mockMapShortcut(), null));
  assert.doesNotThrow(() => Hotkeys.unregisterHotkeys(mockMapShortcut(), 'Ctrl+B'));
  assert.doesNotThrow(() => Hotkeys.unregisterHotkeys(null, 42));
});

test('ПХОТ229: пустая главная клавиша = выкл; toggle без action не создаётся', () => {
  assert.equal(
    Hotkeys.defaultHotkeyDefs({ widgetHotkey: '' }, { toggleWidget: () => {} }).length,
    0,
  );
  assert.equal(Hotkeys.defaultHotkeyDefs({}, {}).length, 0);
  assert.equal(
    Hotkeys.defaultHotkeyDefs(
      { widgetHotkey: '', widgetViewHotkey: '' },
      {
        toggleWidget: () => {},
        cycleWidgetView: () => {},
      },
    ).length,
    0,
  );
});

test('ПХОТ229: медиа/громкость валидны и захватываются по code; AltGr-ряд запрещён (JC01); NumLock зарезервирован (П24BC-MH02)', () => {
  // П24BC-MH02: NumLock — системная клавиша-индикатор, глобальный
  // хоткей с любыми модификаторами отклоняется (прежнее ожидание
  // валидности отменено критерием MH02).
  assert.equal(Hotkeys.isValidAccelerator('Ctrl+NumLock'), false, 'Ctrl+NumLock');
  // DH2124D16-ZIZ08: медиа с Ctrl глобально не крадётся (reserved);
  // валидны голая и Shift/Alt-медиа (AU04/DE-230).
  for (const acc of [
    'MediaPlayPause',
    'Shift+MediaNextTrack',
    'Alt+MediaPreviousTrack',
    'MediaStop',
    'Shift+VolumeUp',
    'Alt+VolumeDown',
    'VolumeMute',
  ]) {
    assert.equal(Hotkeys.isValidAccelerator(acc), true, acc);
  }
  assert.equal(Hotkeys.isValidAccelerator('Ctrl+MediaPlayPause'), false);
  assert.equal(Hotkeys.validateAccelerator('Ctrl+VolumeUp').reason, 'reserved');
  for (const [code, acc] of [
    ['MediaPlayPause', 'Shift+MediaPlayPause'],
    ['MediaTrackNext', 'Shift+MediaNextTrack'],
    ['MediaTrackPrevious', 'Shift+MediaPreviousTrack'],
    ['MediaStop', 'Shift+MediaStop'],
    ['VolumeUp', 'Shift+VolumeUp'],
    ['AudioVolumeDown', 'Shift+VolumeDown'],
    ['VolumeMute', 'Shift+VolumeMute'],
  ]) {
    const cap = Hotkeys.acceleratorFromKeyEvent({ code, shiftKey: true });
    assert.equal(cap.ok, true, code + ' ' + JSON.stringify(cap));
    assert.equal(cap.accelerator, acc, code);
  }
  const altGr = Hotkeys.acceleratorFromKeyEvent({ code: 'KeyB', altGraph: true });
  assert.equal(altGr.ok, false, JSON.stringify(altGr));
  assert.equal(Hotkeys.isValidAccelerator('AltGr+B'), false);
  assert.equal(Hotkeys.isValidAccelerator('AltGr+F5'), true);
  assert.equal(Hotkeys.formatAccelerator('Ctrl+Plus'), 'Ctrl + +');
});
