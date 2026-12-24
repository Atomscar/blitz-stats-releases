// Детектор P3 контроля качества 24 Dec 2026 07:24 CET: табличная пилюля
// техники (vehPillHtml) округляла дельту двоичным умножением на сто и без
// капа процента, в отличие от главной, виджетной и тост-пилюль: 1,005
// печаталась +1,00% вместо +1,01%, 99,999 — ложными +100,00%. Полный
// проход класса: все копии пилюли дельты округляют десятично по правилу
// половины вверх от нуля, процент ниже ста не печатается сотней, знак и
// ноль честные, дельта винрейта всегда с «%», никогда «п.п.».
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8');

function extract(html, name) {
  const m = html.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`));
  assert.ok(m, `${name} не найдена поименно`);
  return m[0];
}

// Сторож класса: ни одна функция-пилюля не округляет двоично на сто.
function checkNoBinaryPill(html, label) {
  const names = [...html.matchAll(/function ([A-Za-z0-9_]*[Pp]ill[A-Za-z0-9_]*)\(/g)].map(
    (m) => m[1],
  );
  assert.ok(names.length > 0, `${label}: функции-пилюли не найдены`);
  for (const name of names) {
    const body = extract(html, name);
    assert.ok(
      !/Math\.round\(Math\.abs\([^)]*\) \* 100\)/.test(body),
      `${name}: двоичное округление пилюли дельты запрещено, нужно десятичное half-up`,
    );
  }
}

function loadPills(html) {
  const stubs = {
    fmt: (v) => String(Math.round(v)),
    fmtDec230: (v) => Math.abs(v).toFixed(2).replace('.', ','),
    fmtTime: (v) => String(v),
    uiLocale: () => 'ru-RU',
    escHtml: (s) => String(s),
    tr: (_k, fallback) => fallback,
    Pt228: { columnDelta: (_col, _row, ses) => ses.__delta },
  };
  const code = [
    extract(html, 'deltaPillHtml'),
    extract(html, 'vehPillHtml'),
    extract(html, 'wPillHtml'),
    'return { deltaPillHtml, vehPillHtml, wPillHtml };',
  ].join('\n');
  return new Function(...Object.keys(stubs), code)(...Object.values(stubs));
}

const CASES = [
  [1.005, '+1,01%'],
  [4.015, '+4,02%'],
  [1.015, '+1,02%'],
  [2.675, '+2,68%'],
  [1.004, '+1,00%'],
  [-1.005, '−1,01%'],
  [-4.015, '−4,02%'],
  [99.999, '+99,99%'],
  [-99.999, '−99,99%'],
  [100, '+100,00%'],
  [-100, '−100,00%'],
  [0.004, '<+0,01%'],
  [-0.004, '>−0,01%'],
];

function checkPills(html) {
  const { deltaPillHtml, vehPillHtml, wPillHtml } = loadPills(html);
  for (const [name, pill] of [
    ['deltaPillHtml', (v, kind) => deltaPillHtml(v, kind, 'Дельта', true)],
    ['wPillHtml', (v, kind) => wPillHtml(v, kind, true)],
    [
      'vehPillHtml',
      (v, kind) =>
        vehPillHtml({ type: 'avg', label: 'Винрейт' }, {}, { __delta: { v, kind, invert: false } }),
    ],
  ]) {
    for (const [v, expected] of CASES) {
      const out = pill(v, 'pct');
      assert.ok(out.includes(expected), `${name}: ${v} даёт ${expected}, получено ${out}`);
      assert.ok(!out.includes('п.п.'), `${name}: ${v} без «п.п.», только «%»`);
    }
    assert.equal(pill(0, 'pct'), '', `${name}: точный ноль без пилюли`);
    assert.ok(pill(1.005, 'dec2').includes('+1,01'), `${name}: dec2 1,005 даёт +1,01`);
    assert.ok(pill(-1.005, 'dec2').includes('−1,01'), `${name}: dec2 −1,005 даёт −1,01`);
  }
}

test('пилюли главной, виджета и таблицы техники: десятичное округление известных значений', () => {
  checkPills(read('renderer/index.html'));
});

test('тост-пилюля: то же десятичное округление и кап процента', () => {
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
    (v) => String(Math.round(v)),
    (s) => String(s),
    () => 'рост',
    'ru',
  );
  for (const [v, expected] of CASES) {
    assert.ok(deltaPill(v, 'pct').includes(expected), `deltaPill: ${v} даёт ${expected}`);
  }
  assert.equal(deltaPill(0, 'pct'), '', 'deltaPill: точный ноль без пилюли');
});

test('сторож класса: ни одна пилюля дельты не округляет двоично', () => {
  checkNoBinaryPill(read('renderer/index.html'), 'index.html');
  checkNoBinaryPill(read('renderer/toast.html'), 'toast.html');
});

test('seeded-мутация: двоичное округление табличной пилюли красное поименно', () => {
  const html = read('renderer/index.html');
  const mutated = html.replace(
    /let r = \(d\.kind === 'pct' \|\| d\.kind === 'dec2'\)[\s\S]*?DH0724D17-ZVP01 десятичный half-up[^\n]*/,
    "const r = (d.kind === 'pct' || d.kind === 'dec2') ? Math.sign(d.v) * Math.round(Math.abs(d.v) * 100) / 100 : Math.sign(d.v) * Math.round(Math.abs(d.v));",
  );
  assert.notEqual(mutated, html, 'мутация округления vehPillHtml не применилась');
  assert.throws(() => checkPills(mutated), /vehPillHtml: 1\.005/);
  assert.throws(() => checkNoBinaryPill(mutated, 'index.html'), /vehPillHtml: двоичное/);
});

test('seeded-мутация: убранный кап процента табличной пилюли красный поименно', () => {
  const html = read('renderer/index.html');
  const mutated = html.replace(/ {2}if \(d\.kind === 'pct' && Math\.abs\(r\) >= 100[^\n]*\n/, '');
  assert.notEqual(mutated, html, 'мутация капа vehPillHtml не применилась');
  assert.throws(() => checkPills(mutated), /vehPillHtml: 99\.999/);
});

test('seeded-мутация: новая пилюля с двоичным округлением красная поименно', () => {
  const html =
    read('renderer/index.html') +
    '\nfunction fakePillHtml(v) {\n  return Math.round(Math.abs(v) * 100) / 100;\n}\n';
  assert.throws(() => checkNoBinaryPill(html, 'index.html'), /fakePillHtml: двоичное/);
});

test('производители дельт: то же десятичное округление, не двоичное', () => {
  for (const rel of [
    'section-a12.js',
    'section-a12-medals-core230.js',
    'renderer/section-p6-core.js',
  ]) {
    const src = read(rel);
    assert.ok(src.includes('DH0724D17-ZVP02'), `${rel}: десятичный half-up дельты на месте`);
    assert.ok(
      !/Math\.round\(Math\.abs\([^)]*\) \* 100\)/.test(
        src.replace(
          /if \(!m\) return \(?Math\.sign\(d\) \* Math\.round\(Math\.abs\(d\) \* 100\)\)? \/ 100;/g,
          '',
        ),
      ),
      `${rel}: двоичное округление дельты вне экспонентного fallback запрещено`,
    );
  }
  const mutated =
    read('section-a12.js') +
    '\nconst fakeDelta = (a, b) => Math.sign(a - b) * Math.round(Math.abs(a - b) * 100) / 100;\n';
  assert.ok(
    /Math\.round\(Math\.abs\(a - b\) \* 100\)/.test(mutated),
    'seeded-мутация производителя дельты ловится тем же детектором',
  );
});
