// Детектор QC 23 Dec 2026 07:12 CET: цели дня разбираются строгим
// каноном везде, где сохраняются. Обработчик set-daily-goals в main.js
// был мягче канона импорта и IPC-валидатора: parseInt/parseFloat молча
// обрезали хвост-мусор («10abc» -> 10, «61,95abc» -> 61,95, «1e3» -> 1),
// капа боёв 100000 не было («999999999» сохранялось целиком), числовой
// 1e21 превращался в 1 через строковую запись «1e+21». На сайте тот же
// класс остатком: явный null не очищал вопреки комментарию BX07, а
// промежуточное «61,» отклонялось при каноне exe «61,» = 61.
// Запуск: node --test tools/daily-goals-strict232.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const Core = require(path.join(SRC, 'ipc-validate-core230.js'));
const IpcValidate = require(path.join(SRC, 'ipc-validate.js'));
const WEB = [
  path.join(SRC, '..', '..', 'blitz-stats-web'),
  path.join(SRC, '..', '..', '..', 'blitz-stats-web'),
].find((d) => fs.existsSync(path.join(d, 'web-blitz.js')));

const PREV = { targetBattles: 7, targetWinrate: 55 };

function handlerSegment(src, marker) {
  const at = src.indexOf(marker);
  assert.notEqual(at, -1, 'обработчик целей дня не найден: ' + marker);
  return src.slice(at, at + 1600);
}
function handlerProblems(segment) {
  const bad = [];
  if (!segment.includes('parseDailyGoals'))
    bad.push('обработчик не идёт через строгий parseDailyGoals');
  if (/parseInt\s*\(|parseFloat\s*\(/.test(segment))
    bad.push('обработчик обрезает хвост parseInt/parseFloat');
  if (!segment.includes('100000')) bad.push('кап боёв 100000 не назван в отказе');
  if (!segment.includes('ok: false')) bad.push('отказ не честный: нет ok: false');
  return bad;
}

test('П23DG232: строгий разбор целей дня — известные значения канона', () => {
  assert.equal(typeof Core.parseDailyGoals, 'function', 'parseDailyGoals в ядре валидатора');
  assert.equal(
    IpcValidate.parseDailyGoals,
    Core.parseDailyGoals,
    'тот же парсер через ipc-validate',
  );
  const parse = Core.parseDailyGoals;
  // Числа и цифровые строки формы, группировка и запятая — как валидатор.
  assert.deepEqual(parse({ targetBattles: 10, targetWinrate: 61.95 }, PREV), {
    targetBattles: 10,
    targetWinrate: 61.95,
  });
  assert.deepEqual(parse({ targetBattles: '10 000', targetWinrate: '61,95' }, PREV), {
    targetBattles: 10000,
    targetWinrate: 61.95,
  });
  assert.deepEqual(parse({ targetBattles: '10 000', targetWinrate: '61,' }, PREV), {
    targetBattles: 10000,
    targetWinrate: 61,
  });
  assert.deepEqual(parse({ targetBattles: '100000', targetWinrate: '100' }, PREV), {
    targetBattles: 100000,
    targetWinrate: 100,
  });
  // Отсутствующее поле сохраняет прежнее, явная ''/null/пробелы очищают.
  assert.deepEqual(parse({ targetBattles: 3 }, PREV), { targetBattles: 3, targetWinrate: 55 });
  assert.deepEqual(parse({ targetWinrate: '' }, PREV), { targetBattles: 7, targetWinrate: 0 });
  assert.deepEqual(parse({ targetBattles: null, targetWinrate: '  ' }, PREV), {
    targetBattles: 0,
    targetWinrate: 0,
  });
  // Битое прежнее значение не воскресает при сохранении второй половины.
  assert.deepEqual(parse({ targetBattles: 3 }, { targetBattles: 999999999, targetWinrate: 150 }), {
    targetBattles: 3,
    targetWinrate: 0,
  });
});

test('П23DG232: хвост-мусор, экспонента и сверх капа отклоняются поименно', () => {
  const parse = Core.parseDailyGoals;
  const rejected = [
    [{ targetBattles: '10abc' }, 'бои с хвостом'],
    [{ targetBattles: '1e3' }, 'бои экспонентой строкой'],
    [{ targetBattles: '10.9' }, 'дробные бои'],
    [{ targetBattles: '999999999' }, 'бои сверх капа 100000'],
    [{ targetBattles: 100001 }, 'числовые бои сверх капа'],
    [{ targetBattles: 1e21 }, 'числовой 1e21 не превращается в 1'],
    [{ targetBattles: -1 }, 'отрицательные бои'],
    [{ targetBattles: true }, 'boolean бои'],
    [{ targetWinrate: '61,95abc' }, 'винрейт с хвостом'],
    [{ targetWinrate: '61.95.5' }, 'винрейт с двумя точками'],
    [{ targetWinrate: '1e2' }, 'винрейт экспонентой строкой'],
    [{ targetWinrate: '61%' }, 'винрейт с процентом'],
    [{ targetWinrate: 100.01 }, 'винрейт сверх 100'],
    [{ targetWinrate: -0.1 }, 'отрицательный винрейт'],
    [{ targetWinrate: Number.NaN }, 'NaN винрейт'],
    [{}, 'пустой объект не затирает цели'],
    [{ battles: 5 }, 'лишнее поле'],
    [null, 'null целиком'],
    ['10', 'строка целиком'],
  ];
  for (const [input, label] of rejected)
    assert.equal(parse(input, PREV), null, label + ' должен отклоняться');
  const evil = {};
  Object.defineProperty(evil, 'targetBattles', {
    enumerable: true,
    get() {
      throw new Error('getter');
    },
  });
  assert.equal(parse(evil, PREV), null, 'бросающий getter — отказ, не throw');
  // Валидатор IPC и парсер обработчика — один канон: согласие по пробам.
  for (const [input] of rejected) {
    if (input && typeof input === 'object' && Object.keys(input).length)
      assert.notEqual(
        Core.dailyGoalsError(input),
        null,
        'валидатор согласен: ' + JSON.stringify(input),
      );
  }
  assert.equal(Core.dailyGoalsError({ targetBattles: '10 000', targetWinrate: '61,' }), null);
});

test('П23DG232: обработчик main и сайт тем же каноном, seeded краснеет', () => {
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  const segment = handlerSegment(main, "ipcMain.handle('set-daily-goals'");
  assert.deepEqual(handlerProblems(segment), [], 'обработчик exe строгий поименно');
  // Seeded внутри детектора: возврат мягкого разбора краснеет поименно.
  const seeded = segment.replace('parseDailyGoals', 'parseInt');
  assert.ok(handlerProblems(seeded).length >= 2, 'seeded мягкий обработчик краснеет');
  if (WEB) {
    const web = fs.readFileSync(path.join(WEB, 'web-blitz.js'), 'utf8');
    const webSegment = handlerSegment(web, 'setDailyGoals: async');
    assert.ok(!/parseInt\s*\(|parseFloat\s*\(/.test(webSegment), 'сайт без обрезки хвоста');
    assert.ok(webSegment.includes('100000'), 'сайт называет кап боёв 100000');
    assert.ok(
      /v === null/.test(webSegment),
      'сайт: явный null очищает, как канон exe и комментарий BX07',
    );
    assert.ok(
      webSegment.includes('(?:[.,]\\d*)?'),
      'сайт: промежуточное «61,» = 61, как канон exe',
    );
  }
});
