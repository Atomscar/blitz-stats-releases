// Сторож класса ПAG234 (контроль качества 07:19 CET 24 Dec 2026):
// каждая поверхность разбора ИИ, передаваемая в интерфейс, проходит
// страж показа — сверка подписи владельца/карьеры/языка/сессии и срок
// 24 часа; устаревший результат помечается stale поименно, а не едет
// текущим. Совет тренера в обоих деревьях и разбор аккаунта/сессии на
// сайте раньше передавались сырыми и показывались по факту наличия:
// чужая подпись, совет 30-дневной давности и дата из будущего проходили
// как текущие. Пробы исполняют настоящий страж из обоих деревьев,
// мутация с новой поверхностью без стража обязана краснеть.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const SRC = path.join(__dirname, '..');
const WEB = path.join(SRC, '..', '..', 'blitz-stats-web');

// Все передачи сохранённого разбора ИИ в интерфейс одной строкой вида
// `aiX: store.aiX ...`: страж виден по aiDisplayGuard или stale-метке
// соседних разборов в той же строке; сырая отдача `|| null` — провал.
function unguardedSurfaces(text) {
  const bad = [];
  for (const m of String(text).matchAll(/^[ \t]*(ai[A-Za-z]*):[ \t]*store\.(ai[A-Za-z]*)\b.*$/gm)) {
    const line = m[0];
    if (m[1] !== m[2]) continue; // не поверхность, а поле внутри ответа
    if (/aiDisplayGuard/.test(line) || /stale: true/.test(line)) continue;
    bad.push(m[1]);
  }
  return bad;
}
function extractFn(text, name) {
  const a = text.indexOf('function ' + name + '(');
  assert.ok(a >= 0, 'функция не найдена: ' + name);
  const b = text.indexOf('\n}\n', a);
  assert.ok(b > a, 'конец функции не найден: ' + name);
  return text.slice(a, b + 3);
}
function loadGuard(text, name) {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(extractFn(text, name) + '\nthis.guard = ' + name + ';', ctx);
  return ctx.guard;
}
function probeGuard(name, guard) {
  const now = Date.parse('2026-12-24T07:19:00.000Z');
  const sig = 'own|eu:100:200:ru:session';
  const fresh = { ai: 'совет', careerSig: sig, at: new Date(now - 3600000).toISOString() };
  assert.strictEqual(guard(fresh, sig, now), fresh, name + ': свежий свой показывается');
  const foreign = { ...fresh, careerSig: 'foreign|eu:100:200:ru:session' };
  assert.strictEqual(guard(foreign, sig, now).stale, true, name + ': чужая подпись не текущая');
  const old = { ...fresh, at: new Date(now - 30 * 24 * 3600000).toISOString() };
  const oldOut = guard(old, sig, now);
  assert.strictEqual(oldOut.stale, true, name + ': старше срока помечен устаревшим');
  assert.strictEqual(oldOut.freshnessState, 'stale', name + ': метка свежести поименно');
  const future = { ...fresh, at: new Date(now + 3600000).toISOString() };
  assert.strictEqual(guard(future, sig, now).stale, true, name + ': дата из будущего не свежая');
  const exactlyDay = { ...fresh, at: new Date(now - 24 * 3600000).toISOString() };
  assert.strictEqual(guard(exactlyDay, sig, now).stale, true, name + ': ровно сутки — устарел');
  assert.strictEqual(guard(null, sig, now), null, name + ': пустой совет не воскресает');
}

test('ПAG234 exe: все поверхности разбора ИИ в интерфейсе со стражем показа', () => {
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  assert.deepStrictEqual(unguardedSurfaces(main), [], 'exe: поверхность без стража показа');
  for (const surface of ['aiAnalysis', 'aiSessionAnalysis', 'aiAccountAnalysis', 'aiCoach']) {
    assert.ok(
      new RegExp('^[ \\t]*' + surface + ':[ \\t]*store\\.' + surface + '\\b', 'm').test(main),
      'exe: поверхность потеряна: ' + surface,
    );
  }
  // одна подпись тренера на генерацию (2 места) и на показ
  assert.ok(
    (main.match(/aiCoachCareerSigNow234\(\)/g) || []).length >= 3,
    'exe: подпись тренера не единая на генерацию и показ',
  );
  const html = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  assert.ok(html.includes('S.aiCoach && S.aiCoach.stale'), 'exe: интерфейс не метит совет');
  assert.ok(html.includes('Прежний совет тренера устарел'), 'exe: устаревание не названо');
  assert.ok(!html.includes('const aiHtml = S.aiCoach ?'), 'exe: сырой показ совета тренера');
});

test('ПAG234 exe: настоящий страж — чужая подпись, 30 дней и будущее не текущие', () => {
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  probeGuard('exe', loadGuard(main, 'aiDisplayGuard234'));
  const errGuard = loadGuard(main, 'aiDisplayGuardError234');
  const now = Date.parse('2026-12-24T07:19:00.000Z');
  const err = { message: 'нет ответа', at: new Date(now - 3600000).toISOString() };
  assert.strictEqual(errGuard(err, now), err, 'exe: свежая ошибка разбора показывается');
  assert.strictEqual(
    errGuard({ ...err, at: new Date(now - 30 * 24 * 3600000).toISOString() }, now),
    null,
    'exe: ошибка старше срока не текущая',
  );
  assert.strictEqual(
    errGuard({ ...err, at: new Date(now + 3600000).toISOString() }, now),
    null,
    'exe: ошибка с датой из будущего не свежая',
  );
});

test('ПAG234 web: совет тренера и разбор аккаунта/сессии со стражем показа', (t) => {
  const webMain = path.join(WEB, 'web-blitz.js');
  if (!fs.existsSync(webMain)) {
    t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
    return;
  }
  const main = fs.readFileSync(webMain, 'utf8');
  assert.deepStrictEqual(unguardedSurfaces(main), [], 'web: поверхность без стража показа');
  for (const surface of ['aiAnalysis', 'aiCoach']) {
    assert.ok(
      new RegExp('^[ \\t]*' + surface + ':[ \\t]*store\\.' + surface + '\\b', 'm').test(main),
      'web: поверхность потеряна: ' + surface,
    );
  }
  assert.ok(
    (main.match(/aiCoachCareerSigWebNow234\(\)/g) || []).length >= 3,
    'web: подпись тренера не единая на генерацию и показ',
  );
  assert.ok(
    (main.match(/aiAnalysisCareerSigWebNow234/g) || []).length >= 3,
    'web: подпись разбора не единая на генерацию и показ',
  );
  const html = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
  assert.ok(html.includes('S.aiCoach && S.aiCoach.stale'), 'web: интерфейс не метит совет');
  assert.ok(html.includes('Прежний совет тренера устарел'), 'web: устаревание совета не названо');
  assert.ok(!html.includes('const aiHtml = S.aiCoach ?'), 'web: сырой показ совета тренера');
  assert.ok(
    html.includes('S.aiAnalysis && S.aiAnalysis.stale'),
    'web: интерфейс не метит разбор аккаунта/сессии',
  );
  assert.ok(
    !/^\s*if\(aiRes && S\.aiAnalysis\) aiRes\.innerHTML/m.test(html),
    'web: сырой показ разбора аккаунта/сессии',
  );
  probeGuard('web', loadGuard(main, 'aiDisplayGuardWeb234'));
});

test('ПAG234 мутация: новая поверхность разбора ИИ без стража красная', () => {
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  const mutated = main.replace(
    '    aiCoach: store.aiCoach ?',
    '    aiNewAnalysis: store.aiNewAnalysis || null,\n    aiCoach: store.aiCoach ?',
  );
  assert.notStrictEqual(mutated, main, 'мутация не применилась');
  assert.deepStrictEqual(
    unguardedSurfaces(mutated),
    ['aiNewAnalysis'],
    'сторож не поймал новую поверхность без стража',
  );
  const stripped = main.replace(
    'aiCoach: store.aiCoach ? aiDisplayGuard234(store.aiCoach, aiCoachCareerSigNow234(), Date.now()) : null,',
    'aiCoach: store.aiCoach || null,',
  );
  assert.notStrictEqual(stripped, main, 'мутация снятия стража не применилась');
  assert.deepStrictEqual(
    unguardedSurfaces(stripped),
    ['aiCoach'],
    'сторож не поймал снятие стража с совета тренера',
  );
});
