// bad-fix-gate.cjs — methods36-C M5: протокол против некорректных
// фиксов. PR обязан нести: repro красный->зелёный (команда + результат
// до/после), disruption-проверку (несвязанные golden не изменились),
// тест соседних инвариантов. CLI: node tools/bad-fix-gate.cjs <pr-body.md>
// [--golden <список изменённых golden через запятую>]
// Exit 1 — чего-то не хватает, фикс не принимается.
'use strict';
const fs = require('node:fs');

// ПIC6-230: ключевое слово в отрицаемой клаузе («red->green нет»,
// «disruption не проверяли», «НЕ делали: ...») — keyword stuffing, а не
// протокол. Клауза отрицается явными формами отрицания действия;
// «golden не изменились» — наоборот, позитивный результат.
function clauseNegated(clause) {
  const c = clause.toLowerCase();
  return (
    /(^|[^a-zа-яё])нет([^a-zа-яё]|$)/.test(c) ||
    /(^|[^a-zа-яё])не\s+(делал\w*|проверял\w*|проверя\w+|тестировал\w*|тестирова\w+|запускал\w*|проводил\w*|выполнял\w*|было|сделано|проверено)([^a-zа-яё]|$)/.test(
      c,
    ) ||
    /(^|[^a-zа-яё])без\s+(repro|disruption|теста|проверки|golden|инвариантов)/.test(c) ||
    /\b(not|no|never|without)\s+(done|checked|tested|verified|repro|disruption)\b/.test(c)
  );
}
function hasPositive(text, re) {
  return String(text || '')
    .split(/[,;.\n]+/)
    .some((clause) => re.test(clause) && !clauseNegated(clause));
}

function checkBadFixProtocol(body, opts) {
  const text = String(body || '');
  const problems = [];
  // ПLT5-230: одни ключевые слова — не evidence. Repro обязан нести
  // переход красный->зелёный, disruption — результат по golden.
  if (
    !hasPositive(
      text,
      /red\s*->\s*green|красн[а-яё]*\s*(?:->|→|в|стал[а-яё]*)?\s*зелён|fail\w*\s*(?:->|→)\s*pass|exit\s*1\s*(?:->|→)[^\n]*exit\s*0/i,
    )
  ) {
    problems.push('нет repro красный->зелёный');
  }
  if (
    !hasPositive(
      text,
      /golden\s+не\s+изменил|golden\s+unchanged|без\s+изменений|unchanged|несвязанн[а-яё]*\s+golden\s+не/i,
    )
  ) {
    problems.push('нет disruption-проверки (несвязанные golden)');
  }
  if (!hasPositive(text, /соседн.*инвариант|neighbour|neighbor.*invariant/i)) {
    problems.push('нет теста соседних инвариантов');
  }
  const golden = (opts && opts.changedGolden) || [];
  if (golden.length && !/golden/i.test(text)) {
    problems.push('golden изменились (' + golden.join(', ') + '), а в PR про golden ни слова');
  }
  return { ok: problems.length === 0, problems };
}

if (require.main === module) {
  const file = process.argv[2];
  if (!file || file.startsWith('--')) {
    console.error('usage: node tools/bad-fix-gate.cjs <pr-body.md> [--golden a,b]');
    process.exit(2);
  }
  // ПIC6-230: --golden=файл и --golden файл — одна форма; пустое значение
  // флага не обходит проверку golden молча.
  // ПLT5-230: неизвестный флаг — ошибка CLI, повторный --golden
  // аккумулируется, а не затирает первый список.
  let changedGolden = [];
  let goldenFlagSeen = false;
  for (let i = 3; i < process.argv.length; i++) {
    const arg = process.argv[i];
    if (arg === '--golden') {
      goldenFlagSeen = true;
      changedGolden.push(...(process.argv[i + 1] || '').split(',').filter(Boolean));
      i++;
    } else if (arg.startsWith('--golden=')) {
      goldenFlagSeen = true;
      changedGolden.push(...arg.slice('--golden='.length).split(',').filter(Boolean));
    } else {
      console.error('неизвестный аргумент: ' + arg + ' (допустим только --golden)');
      process.exit(2);
    }
  }
  let body;
  try {
    body = fs.readFileSync(file, 'utf8');
  } catch (e) {
    console.error('не читается PR body: ' + file + ' (' + e.message + ')');
    process.exit(2);
  }
  const r = checkBadFixProtocol(body, { changedGolden });
  if (changedGolden.length) console.log('проверенные golden: ' + changedGolden.join(', '));
  if (goldenFlagSeen && !changedGolden.length) {
    r.problems.push('--golden без списка файлов');
    r.ok = false;
  }
  for (const p of r.problems) console.log('FAIL ' + p);
  console.log(r.ok ? 'bad-fix gate: OK' : 'bad-fix gate: FAIL');
  process.exit(r.ok ? 0 : 1);
}

module.exports = { checkBadFixProtocol };
