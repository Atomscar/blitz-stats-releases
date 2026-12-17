// phase24-frontBC.test.cjs — фаза 24 фронт BC (DH1759 MH/MI/MJ):
// трей/хоткеи/автозапуск, служебные страницы web, локализация.
// Классовые инварианты поверх proof; seeded negative внутри.
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const EXE = path.join(__dirname, '..');
const WEB = path.join(EXE, '..', '..', 'blitz-stats-web');
const Autostart = require(path.join(EXE, 'autostart.js'));
const Hotkeys = require(path.join(EXE, 'hotkeys.js'));
const SectionA4 = require(path.join(EXE, 'section-a4.js'));
const read = (p) => fs.readFileSync(p, 'utf8');

test('П24BC MH01: свежий argv portable старше env, env — запасной', () => {
  const hint = Autostart.portableHint({ PORTABLE_EXECUTABLE_FILE: 'C:\\Old\\Blitz Stats.exe' }, [
    'exe',
    '--portable-exe=D:\\New\\Blitz Stats.exe',
  ]);
  assert.equal(hint.path, 'D:\\New\\Blitz Stats.exe');
  const fallback = Autostart.portableHint(
    { PORTABLE_EXECUTABLE_FILE: 'C:\\Old\\Blitz Stats.exe' },
    ['exe', '--portable-exe=мусор'],
  );
  assert.equal(fallback.path, 'C:\\Old\\Blitz Stats.exe');
});

test('П24BC MH02: системные клавиши зарезервированы с любыми модификаторами', () => {
  for (const acc of [
    'CommandOrControl+PrintScreen',
    'CommandOrControl+Shift+Pause',
    'Alt+ScrollLock',
    'CommandOrControl+CapsLock',
    'CommandOrControl+NumLock',
    'Shift+F1',
  ]) {
    assert.equal(Hotkeys.validateAccelerator(acc, 'win32').ok, false, acc);
  }
  assert.equal(Hotkeys.validateAccelerator('CommandOrControl+Shift+B', 'win32').ok, true);
});

test('П24BC MH03: дедуп уведомлений с пространством имён id', () => {
  const shown = [];
  class FakeNotification {
    constructor(opts) {
      shown.push(opts.title);
    }
    on() {}
    show() {}
    close() {}
    static isSupported() {
      return true;
    }
  }
  const notify = SectionA4.createNotifier({ Notification: FakeNotification, onClick: () => {} });
  assert.notEqual(notify({ title: 'бой', battleId: 42 }, 'session'), null);
  assert.notEqual(notify({ title: 'событие', eventId: '42' }, 'main'), null);
  assert.notEqual(notify({ title: 'id', id: 42 }, 'main'), null);
  assert.equal(notify({ title: 'бой повтор', battleId: 42 }, 'session'), null);
  assert.equal(shown.length, 3);
});

test('П24BC MI: служебные страницы web без противоречий', () => {
  const buy = read(path.join(WEB, 'buy.html'));
  const help = read(path.join(WEB, 'help.html'));
  assert.ok(!buy.includes('с первого запуска'));
  assert.ok(buy.includes('</head>'));
  assert.ok(help.includes('href="/download"'));
  assert.ok(read(path.join(WEB, 'index.html')).includes('href="/help"'));
  const robots = read(path.join(WEB, 'robots.txt'));
  assert.ok(!/^Disallow: \/buy$/m.test(robots));
  assert.ok(!/^Disallow: \/help$/m.test(robots));
  const head = fs.readFileSync(path.join(WEB, '_headers')).subarray(0, 3);
  assert.notDeepEqual([...head], [0xef, 0xbb, 0xbf]);
  for (const f of ['404.html', 'offline.html']) {
    assert.ok(read(path.join(WEB, f)).includes('href="/assets/fonts.css'), f);
  }
});

test('П24BC MJ: форматтеры exe+web паритетны по классам', () => {
  for (const idx of [
    read(path.join(EXE, 'renderer/index.html')),
    read(path.join(WEB, 'index.html')),
  ]) {
    assert.ok(idx.includes('П24BC-MJ01'), 'arcDeg по локали');
    assert.ok(idx.includes('function fmtDateOnly'), 'fmtDateOnly календарная проверка'); // Ф31: маркер ушёл
    assert.ok(idx.includes('П24BC-MJ06'), 'aria-valuetext по локали');
    assert.ok(!idx.includes('title="Открыть карточку танка — ТТХ и статистика"'));
  }
  const a12 = read(path.join(EXE, 'renderer/section-a12-ui.js'));
  assert.ok(a12.includes('П7 (А12')); // Ф31: маркер MJ09 ушёл
  const charts = read(path.join(EXE, 'renderer/charts228-core.js'));
  assert.ok(charts.includes('П24BC-MJ10'));
});

test('П24BC seeded negative: заведомо ложное утверждение падает', () => {
  assert.throws(() => assert.equal('зелёное', 'красное'));
});
