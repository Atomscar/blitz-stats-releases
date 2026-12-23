// Детектор P3 контроля качества 23 Dec 2026 10:54 CET: виджетная копия
// дельта-пилюли пропускала прочерк форматтера времени в пилюлю «+—» на
// границе суток (86400 секунд), а пульс-пилюля брала среднее время жизни
// сессии без физического капа. Полный проход класса: главная, виджетная,
// табличная (veh) и тост-копии пилюли не печатают «+—»/«−—», граница
// 86399 секунд по-прежнему честно видна, пульс времени жизни ограничен
// капом 3600 секунд на операнд, как постоянная пилюля.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8');

function extract(html, name) {
  if (name === 'fmtTime') {
    const line = html.split('\n').find((l) => l.startsWith('function fmtTime(s)'));
    assert.ok(line, 'fmtTime не найдена поименно');
    return line;
  }
  const m = html.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`));
  assert.ok(m, `${name} не найдена поименно`);
  return m[0];
}

function loadPills(html) {
  const fmt = (v) =>
    typeof v !== 'number' || !Number.isFinite(v) || v < 0 ? '—' : String(Math.round(v));
  const stubs = {
    fmt,
    fmtDec230: (v) => Math.abs(v).toFixed(2).replace('.', ','),
    uiLocale: () => 'ru-RU',
    escHtml: (s) => String(s),
    tr: (_k, fallback) => fallback,
    Pt228: { columnDelta: (_col, _row, ses) => ses.__delta },
  };
  const code = [
    extract(html, 'fmtTime'),
    extract(html, 'deltaPillHtml'),
    extract(html, 'vehPillHtml'),
    extract(html, 'wPillHtml'),
    'return { deltaPillHtml, vehPillHtml, wPillHtml, fmtTime };',
  ].join('\n');
  return new Function(...Object.keys(stubs), code)(...Object.values(stubs));
}

function checkPills(html) {
  const { deltaPillHtml, vehPillHtml, wPillHtml } = loadPills(html);
  for (const [name, pill] of [
    ['deltaPillHtml', (v) => deltaPillHtml(v, 'time', 'Время жизни')],
    ['wPillHtml', (v) => wPillHtml(v, 'time', true)],
    [
      'vehPillHtml',
      (v) =>
        vehPillHtml(
          { type: 'avg', label: 'Жизнь/бой' },
          {},
          { __delta: { v, kind: 'time', invert: false } },
        ),
    ],
  ]) {
    assert.match(pill(86399), /\+1439:59/, `${name}: 86399 секунд видны честно`);
    assert.match(pill(-86399), /−1439:59/, `${name}: −86399 секунд видны честно`);
    for (const v of [86400, 90000, 1000000, -86400, -90000]) {
      assert.equal(pill(v), '', `${name}: ${v} секунд не дают пилюлю «+—»/«−—»`);
    }
    assert.equal(pill(0), '', `${name}: точный ноль без пилюли`);
  }
}

function checkPulseCap(html) {
  assert.match(
    html,
    /wPulseNum\(ses\.avgBattleTime, 3600\)/,
    'пульс: среднее время жизни сессии ограничено капом 3600 секунд',
  );
  assert.match(
    html,
    /wPulseNum\(prev\.avgBattleTime, 3600\)/,
    'пульс: прошлый снимок времени жизни ограничен тем же капом',
  );
}

test('пилюли главного окна, виджета и таблицы: граница суток 86399/86400', () => {
  checkPills(read('renderer/index.html'));
});

test('пульс виджета: среднее время жизни с капом 3600 секунд', () => {
  checkPulseCap(read('renderer/index.html'));
});

test('тост-пилюля: прочерк форматтера не уезжает в «+—»', () => {
  const html = read('renderer/toast.html');
  const m = html.match(/function deltaPill\(v, kind, title\)\{[\s\S]*?\n {2}\}/);
  assert.ok(m, 'deltaPill тоста не найдена поименно');
  const deltaPill = new Function(
    'fmt',
    'esc',
    'toastLabel',
    'toastLang',
    `${m[0]}; return deltaPill;`,
  )(
    () => '—',
    (s) => String(s),
    () => 'рост',
    'ru',
  );
  assert.equal(deltaPill(500, 'int', 'Урон'), '', 'прочерк форматтера — пилюли нет');
});

test('seeded-мутация: убранная защита виджетной пилюли красная поименно', () => {
  const html = read('renderer/index.html');
  const mutated = html.replace(
    "if (num === '—') return ''; // ПDH1659D15-NF09 класс: прочерк форматтера времени (сутки и больше) не уезжает в пилюлю виджета «+—»",
    '',
  );
  assert.notEqual(mutated, html, 'мутация защиты wPillHtml не применилась');
  assert.throws(() => checkPills(mutated), /wPillHtml: 86400/);
});

test('seeded-мутация: убранный кап пульса времени жизни красный поименно', () => {
  const html = read('renderer/index.html');
  const mutated = html.replace(
    'wPulseNum(ses.avgBattleTime, 3600)',
    'wPulseNum(ses.avgBattleTime)',
  );
  assert.notEqual(mutated, html, 'мутация капа пульса не применилась');
  assert.throws(() => checkPulseCap(mutated), /капом 3600/);
});
