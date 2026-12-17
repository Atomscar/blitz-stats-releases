// ui-new-defects230.test.cjs — новые классы desktop UI/UX buyer audit
// 13 Dec 2026 (поиск после отложенных 66): попап после боя, шкалы
// цветов, дельты, пульс виджета, трей. Свежий store/дефолты не
// предвключаются: проверяются чистые форматтеры и подписи.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
const toast = fs.readFileSync(path.join(root, 'renderer', 'toast.html'), 'utf8');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const sectionA = fs.readFileSync(path.join(root, 'section-a-i18n230.js'), 'utf8'); // словарь трея вынесен

// Вырезаем функцию из рендерера и запускаем с известными значениями:
// proof живого кода, а не копии логики в тесте.
function extractFn(src, name) {
  const start = src.indexOf('function ' + name + '(');
  assert.ok(start >= 0, name + ' найдена');
  let depth = 0;
  for (let i = src.indexOf('{', start); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(start, i + 1);
  }
  throw new Error(name + ': нет конца');
}
function loadFns(src, names, sandbox) {
  const ctx = vm.createContext(Object.assign({ console }, sandbox || {}));
  vm.runInContext(names.map((n) => extractFn(src, n)).join('\n'), ctx);
  const out = {};
  for (const n of names) out[n] = ctx[n];
  return out;
}

test('попап: pct края не врут, локаль чисел следует языку попапа', () => {
  const ctx = vm.createContext({ console });
  vm.runInContext(
    'var toastLang = "ru";\n' +
      extractFn(toast, 'toastLocale') +
      '\n' +
      extractFn(toast, 'fmt') +
      '\n' +
      extractFn(toast, 'pct') +
      '\nthis.__setLang = function (l) { toastLang = l; };',
    ctx,
  );
  assert.equal(ctx.pct(99.999), '99,99%'); // не «100,00%» при винрейте < 100
  assert.equal(ctx.pct(0.001), '<0,01%'); // П25DE-RK05: не завышение в ровно 0,01%
  assert.equal(ctx.pct(100), '100,00%');
  assert.equal(ctx.pct(0), '0,00%');
  assert.equal(ctx.pct(150), '—');
  ctx.__setLang('en');
  assert.equal(ctx.pct(61.95), '61.95%'); // en — точка, не запятая
  assert.equal(ctx.fmt(39071), '39,071'); // en — группировка en-US
  ctx.__setLang('ru');
  assert.equal(ctx.fmt(39071), '39 071');
});

test('попап: дельта не рождается из строковых/невозможных операндов', () => {
  // Винрейт/урон сессии строками: цифры печатаются «—», пилюля обязана
  // отсутствовать, а не показывать +10% из приведения типов вычитанием.
  assert.doesNotMatch(toast, /deltaPill\(d\.sesWinrateAfter - d\.sesWinrateBefore/);
  assert.doesNotMatch(toast, /deltaPill\(d\.sesAvgDamageAfter - d\.sesAvgDamageBefore/);
  assert.match(toast, /function deltaOf\(after, before, max\)/);
  const { deltaOf } = loadFns(toast, ['deltaOf']);
  assert.equal(deltaOf(60, 50, 100), 10);
  assert.equal(deltaOf('60', '50', 100), null);
  assert.equal(deltaOf(150, 50, 100), null); // винрейт >100 невозможен
  assert.equal(deltaOf(1800, 1700), 100); // урон без процентного капа
  assert.equal(deltaOf(null, 50), null);
  assert.equal(deltaOf(1800, '1700'), null);
});

test('попап: одиночный бой без поля battles показывает картинку танка', () => {
  // battlesN по умолчанию 1 (заголовок/урон одиночные), а showModel
  // требовал d.battles === 1: payload без battles терял картинку.
  assert.doesNotMatch(toast, /d\.popupModel !== false && d\.battles === 1/);
  assert.match(toast, /d\.popupModel !== false && battlesN === 1/);
});

test('попап: цель дня и серия невозможные не печатаются как факт', () => {
  assert.match(toast, /function goalSane\(g\)/);
  const { goalSane } = loadFns(toast, ['goalSane']);
  assert.equal(goalSane({ kind: 'battles', cur: 3, target: 10, pct: 30 }), true);
  assert.equal(goalSane({ kind: 'battles', cur: -1, target: 10, pct: 0 }), false);
  assert.equal(goalSane({ kind: 'battles', cur: 3, target: 0, pct: 0 }), false);
  assert.equal(goalSane({ kind: 'winrate', cur: 150, target: 60, pct: 100 }), false);
  assert.equal(goalSane({ kind: 'winrate', cur: '55', target: 60, pct: 90 }), false);
  assert.equal(goalSane(null), false);
  // Серия: только целое 2..100000 и булев исход.
  assert.match(toast, /d\.streak\.n <= 100000/);
  assert.match(toast, /typeof d\.streak\.win === 'boolean'/);
});

test('попап: медали без имени и дубли одной медали не двоятся', () => {
  assert.match(toast, /function medalsSane\(list\)/);
  const { medalsSane } = loadFns(toast, ['medalsSane']);
  const out = medalsSane([
    { id: 'warrior', name: 'Воин' },
    { id: 'warrior', name: 'Воин' },
    { id: 'x', name: '  ' },
    { id: 'y' },
    null,
    { id: 'scout', name: 'Разведчик', gained: 2 },
  ]);
  assert.equal(out.map((m) => m.id).join(','), 'warrior,scout');
  assert.equal(medalsSane('мусор').length, 0);
});

test('шкалы цветов: Infinity/строка/bool/>100 не красятся как рекорд', () => {
  const sandbox = {
    S: { settings: {} },
    document: { body: { dataset: {} } },
    IS_WIDGET: false,
    PremiumLook: undefined,
    noteSwallowedError: () => {},
  };
  const fns = loadFns(
    index,
    [
      'uiLocale',
      'numFmt230',
      'fmtDec230',
      'widgetColorThresholds',
      'scaleInk',
      'winrateColor',
      'damageColor',
      'battlesColor',
      'accColor',
      'survColor',
    ],
    sandbox,
  );
  const neutral = fns.winrateColor(null);
  for (const bad of [Infinity, -Infinity, NaN, '90', true, null, undefined, {}]) {
    assert.equal(fns.battlesColor(bad), neutral, 'battles ' + String(bad));
    assert.equal(fns.accColor(bad), neutral, 'acc ' + String(bad));
    assert.equal(fns.survColor(bad), neutral, 'surv ' + String(bad));
  }
  // Процентные шкалы: >100 и <0 невозможны — нейтральный, не фиолет/красный.
  assert.equal(fns.accColor(150), neutral);
  assert.equal(fns.survColor(101), neutral);
  assert.equal(fns.accColor(-5), neutral);
  assert.equal(fns.battlesColor(-100), neutral);
  // Пороги владельца не изменились: 70/60/50/40 и известные значения.
  assert.notEqual(fns.winrateColor(61.95), neutral);
  assert.equal(fns.winrateColor(61.95), fns.winrateColor(60));
  assert.equal(fns.battlesColor(39071), fns.battlesColor(30000));
  assert.equal(fns.accColor(83.86), fns.accColor(80));
});

test('дельты главного окна: 1e21 не роняет рендер и не печатает экспоненту', () => {
  const sandbox = {
    S: { settings: { language: 'ru' } },
    escHtml: (x) => String(x),
    tr: (_k, d) => d,
  };
  const fns = loadFns(
    index,
    ['uiLocale', 'numFmt230', 'fmtDec230', 'fmt', 'pct', 'fmtTime', 'deltaPillHtml', 'fmtDelta'],
    sandbox,
  );
  assert.equal(fns.fmtDelta(1e21), '—'); // было TypeError на parts[1]
  assert.equal(fns.fmtDelta(-1e21, '%'), '—');
  assert.equal(fns.fmtDelta(0.02, '%'), '+0,02%'); // дельта винрейта с %
  assert.equal(fns.fmtDelta(-15), '-15');
  assert.equal(fns.deltaPillHtml(1e21, 'dec2'), ''); // не «+1e+21»
  assert.match(fns.deltaPillHtml(0.02, 'pct'), /\+0,02%/);
  assert.doesNotMatch(
    index,
    /const wDec2 = \(v\) => \(typeof v !== 'number' \|\| !isFinite\(v\)\) \? '—' : v\.toFixed\(2\)/,
  );
});

test('пульс виджета: смена аккаунта в том же рендере не даёт чужих дельт', () => {
  assert.match(index, /wPulseAccount/);
  assert.match(index, /accountChanged/);
  // Строковые/невозможные значения сессии не становятся пилюлями:
  // дельта считается только из конечных чисел в допустимом диапазоне.
  assert.match(index, /function wPulseNum\(v, max\)/);
  const { wPulseNum } = loadFns(index, ['wPulseNum']);
  assert.equal(wPulseNum(55.5, 100), 55.5);
  assert.equal(wPulseNum('55', 100), null);
  assert.equal(wPulseNum(150, 100), null);
  assert.equal(wPulseNum(-1, 100), null);
  assert.equal(wPulseNum(Infinity), null);
  assert.equal(wPulseNum(1800), 1800);
});

test('трей: подпись сброса называет показ, вид/монитор при скрытом виджете выключены', () => {
  // Подпись называет и скрытие главного окна: setWidgetMode(true) его прячет.
  assert.match(
    sectionA,
    /'tray\.resetWidget': 'Сбросить позицию и размер виджета, показать его и скрыть главное окно'/,
  );
  // П25CW-QR04: причина выключения названа в подписи скрытого вида.
  assert.match(
    main,
    /widgetMode \? 'tray\.nextView' : 'tray\.nextViewHidden'\), click: \(\) => \{ if \(quitting\) return; cycleWidgetView\(\); \}, enabled: widgetMode/,
  );
  assert.match(main, /getAllDisplays\(\)\.length > 1 && widgetMode/);
});

test('сессия: винрейт танка строкой не роняет рендер (pct, не toFixed)', () => {
  assert.doesNotMatch(index, /tk\.winrate\.toFixed\(2\)/);
});
