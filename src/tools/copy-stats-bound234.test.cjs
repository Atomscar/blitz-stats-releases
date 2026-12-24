// copy-stats-bound234.test.cjs — пакет AR перебора 2.3.4 (QC 24 Dec
// 08:54): граница сессии и серии в копируемом тексте статистики —
// обычные бои, когда известны, а не total всех режимов. Сессия в
// проде — дельта обычных боёв карьеры, серия — журнал обычных боёв:
// оба подмножество обычных. Исполняется настоящий модуль дерева
// (exe и сайт — один файл теста в обоих деревьях) плюс seeded-мутация
// сторожа: возврат границы к max(total, regular) обязан краснеть.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const IS_EXE = fs.existsSync(path.join(ROOT, 'renderer', 'index.html'));

function loadBuildStatsText() {
  if (IS_EXE) return require(path.join(ROOT, 'widget-extras.js')).buildStatsText;
  const ctx = vm.createContext({ console, URL });
  ctx.self = ctx;
  ctx.globalThis = ctx;
  for (const f of ['widget-stats-text.js', 'widget-extras.js'])
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  return ctx.BlitzWidgetExtras.buildStatsText;
}
const buildStatsText = loadBuildStatsText();

test('AR234 известные значения: сессия и серия больше обычных боёв не печатаются', () => {
  const career = { regularBattles: 10, totalBattles: 1000 };
  const session = buildStatsText({ career, session: { battles: 500, wins: 250 } });
  assert.ok(session.includes('10 обычных боёв'), session);
  assert.ok(!session.includes('Сессия:'), 'сессия 500 при 10 обычных скрыта: ' + session);
  const streak = buildStatsText({ career, streak: { n: 500, kind: 'W' } });
  assert.ok(!streak.includes('Серия:'), 'серия 500 при 10 обычных скрыта: ' + streak);
  const loss = buildStatsText({ career, streak: { n: 500, kind: 'L' } });
  assert.ok(!loss.includes('Серия:'), 'серия поражений 500 скрыта: ' + loss);
  // Ровно граница печатается, граница+1 — нет (сессия и серия вместе).
  const equal = buildStatsText({
    career,
    session: { battles: 10, wins: 10 },
    streak: { n: 10, kind: 'W' },
  });
  assert.ok(equal.includes('Сессия: 10 боёв'), equal);
  assert.ok(equal.includes('Серия: 10 выигрышей подряд'), equal);
  const plusOne = buildStatsText({
    career,
    session: { battles: 11, wins: 11 },
    streak: { n: 11, kind: 'W' },
  });
  assert.ok(!plusOne.includes('Сессия:'), plusOne);
  assert.ok(!plusOne.includes('Серия:'), plusOne);
  // Ноль обычных при большом total: любая сессия/серия — противоречие.
  const zero = buildStatsText({
    career: { regularBattles: 0, totalBattles: 1000 },
    session: { battles: 1, wins: 1 },
    streak: { n: 1, kind: 'W' },
  });
  assert.ok(!zero.includes('Сессия:') && !zero.includes('Серия:'), zero);
});

test('AR234 соседние границы: без обычных потолок — total, битый счётчик границу не снимает', () => {
  // Обычные неизвестны: total — единственный известный потолок.
  const totalOnly = buildStatsText({
    career: { totalBattles: 1000 },
    session: { battles: 500, wins: 250 },
  });
  assert.ok(totalOnly.includes('Сессия: 500 боёв'), totalOnly);
  const totalOver = buildStatsText({
    career: { totalBattles: 1000 },
    session: { battles: 1001, wins: 1 },
  });
  assert.ok(!totalOver.includes('Сессия:'), totalOver);
  // Битый total не прячет границу по обычным.
  const badTotal = buildStatsText({
    career: { regularBattles: 10, totalBattles: -5 },
    session: { battles: 500, wins: 250 },
  });
  assert.ok(!badTotal.includes('Сессия:'), badTotal);
  // Битые обычные не известны — потолок total, а не отсутствие границы.
  const badRegular = buildStatsText({
    career: { regularBattles: -5, totalBattles: 1000 },
    session: { battles: 1001, wins: 1 },
  });
  assert.ok(!badRegular.includes('Сессия:'), badRegular);
  // total меньше обычных (противоречие счётчиков): граница — обычные,
  // как печатаемая карьера; сессия внутри обычных не прячется.
  const totalLess = buildStatsText({
    career: { regularBattles: 100, totalBattles: 10 },
    session: { battles: 50, wins: 25 },
  });
  assert.ok(totalLess.includes('Сессия: 50 боёв'), totalLess);
  // Без карьеры границы нет — прежнее поведение не меняется.
  const noCareer = buildStatsText({ session: { battles: 500, wins: 250 } });
  assert.ok(noCareer.includes('Сессия: 500 боёв'), noCareer);
});

test('AR234 seeded-мутация: граница max(total, regular) краснеет на известных значениях', () => {
  const src = fs.readFileSync(path.join(ROOT, 'widget-stats-text.js'), 'utf8');
  const needle = 'regularCount != null ? regularCount : totalCount';
  assert.equal(src.split(needle).length - 1, 1, 'граница AR234 поименно одна');
  const mutated = src.replace(
    needle,
    '(totalCount != null && regularCount != null' +
      ' ? Math.max(totalCount, regularCount) : (totalCount ?? regularCount))',
  );
  // Зависимости фабрики — минимальные честные для известных значений;
  // настоящий модуль выше проверен с продовыми зависимостями дерева.
  const deps = {
    strictCount: (v) => (Number.isInteger(v) && v >= 0 ? v : null),
    strictPct: (v) => (typeof v === 'number' && v >= 0 && v <= 100 ? v : null),
    strictNonNeg: (v) => (typeof v === 'number' && v >= 0 ? v : null),
    pluralRu: (n, one, few, many) => (n === 1 ? one : n >= 2 && n <= 4 ? few : many),
    pick: (o, ks) => {
      if (!o || typeof o !== 'object') return {};
      const out = {};
      for (const k of ks) out[k] = o[k];
      return out;
    },
  };
  let factory;
  if (IS_EXE) {
    const mod = { exports: {} };
    new Function('module', 'exports', 'require', mutated)(mod, mod.exports, require);
    factory = mod.exports.createWidgetStatsText;
  } else {
    const ctx = vm.createContext({ console, URL });
    ctx.self = ctx;
    ctx.globalThis = ctx;
    vm.runInContext(mutated, ctx, { filename: 'widget-stats-text.js' });
    factory = ctx.BlitzWidgetStatsText.createWidgetStatsText;
  }
  const mutant = factory(deps).buildStatsText;
  const career = { regularBattles: 10, totalBattles: 1000 };
  // Мутант печатает противоречие — значит сторож выше его ловит.
  assert.ok(
    mutant({ career, session: { battles: 500, wins: 250 } }).includes('Сессия: 500 боёв'),
    'мутант max(total, regular) печатает сессию 500 при 10 обычных',
  );
  assert.ok(
    mutant({ career, streak: { n: 500, kind: 'W' } }).includes('Серия: 500 выигрышей подряд'),
    'мутант max(total, regular) печатает серию 500 при 10 обычных',
  );
});
