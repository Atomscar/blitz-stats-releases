// ci-annotate.cjs — С8 (2.3.0): диагностика падений CI.
// TAP unit-прогона -> аннотации ::error file=,line=:: (видны прямо в
// PR/вкладке Actions) + таблица гейтов в $GITHUB_STEP_SUMMARY.
// Аннотации не меняют exit code шага тестов: красный остаётся красным,
// инструмент только подсвечивает. Вне CI (нет GITHUB_STEP_SUMMARY)
// печатает ту же таблицу в stdout — локально полезно так же.
// Запуск: node tools/ci-annotate.cjs --tap unit.tap [--title "Unit"]
//         node tools/ci-annotate.cjs --needs-json '<json needs>' (gate/all)
'use strict';
const fs = require('node:fs');

// TAP: "not ok 12 - имя" + диагностический блок YAML с location: 'file:line:col'
// (node --test --test-reporter=tap) либо stack со строками "at ... (file:line:col)".
function parseTapFailures(tap) {
  const lines = String(tap || '').split(/\r?\n/);
  const failures = [];
  let current = null;
  for (const line of lines) {
    const m = line.match(/^not ok \d+ - (.+)$/);
    if (m) {
      current = { name: m[1].trim(), file: null, line: null, message: '' };
      failures.push(current);
      continue;
    }
    if (/^ok \d+ - /.test(line)) current = null;
    if (!current) continue;
    const loc = line.match(/location:\s*'?([^':]+):(\d+):(\d+)'?/);
    if (loc && !current.file) {
      current.file = loc[1];
      current.line = Number(loc[2]);
    }
    const msg = line.match(/^\s+(?:error|message):\s*'?(.+?)'?\s*$/);
    if (msg && !current.message) current.message = msg[1];
  }
  return failures;
}

function tapTotals(tap) {
  const s = String(tap || '');
  const get = (k) => {
    const m = s.match(new RegExp('^# ' + k + ' (\\d+)', 'm'));
    return m ? Number(m[1]) : null;
  };
  return { tests: get('tests'), pass: get('pass'), fail: get('fail'), skipped: get('skipped') };
}

function escProp(v) {
  return String(v)
    .replace(/%/g, '%25')
    .replace(/\r/g, '%0D')
    .replace(/\n/g, '%0A')
    .replace(/:/g, '%3A')
    .replace(/,/g, '%2C');
}
function escData(v) {
  return String(v).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

function annotationsFor(failures) {
  return failures.map((f) => {
    const title = escProp('Тест упал: ' + f.name);
    const body = escData(f.message || f.name);
    if (f.file)
      return (
        '::error file=' +
        escProp(f.file) +
        ',line=' +
        (f.line || 1) +
        ',title=' +
        title +
        '::' +
        body
      );
    return '::error title=' + title + '::' + body;
  });
}

function summaryTable(title, rows) {
  const out = ['## ' + title, '', '| Гейт | Итог |', '|---|---|'];
  for (const [name, result] of rows) out.push('| ' + name + ' | ' + result + ' |');
  out.push('');
  return out.join('\n');
}

// needs-контекст gate/all: {unit:{result:'success'},...} -> строки таблицы.
// skipped/cancelled честно помечаются, не прячутся (ПSKILL6).
function needsRows(needs) {
  const mark = {
    success: '✅ success',
    failure: '❌ failure',
    cancelled: '⛔ cancelled',
    skipped: '⚠️ skipped (не зелёный)',
  };
  return Object.keys(needs || {})
    .sort()
    .map((k) => {
      const r = needs[k]?.result;
      return [k, mark[r] || '❓ ' + String(r || 'нет результата')];
    });
}

function writeSummary(md, env) {
  const target = (env || process.env).GITHUB_STEP_SUMMARY;
  if (target) fs.appendFileSync(target, md + '\n');
  else process.stdout.write(md + '\n');
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const get = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : null;
  };
  const tapPath = get('--tap');
  const needsJson = get('--needs-json') || process.env.NEEDS_JSON;
  if (tapPath) {
    const tap = fs.readFileSync(tapPath, 'utf8');
    const failures = parseTapFailures(tap);
    for (const a of annotationsFor(failures)) console.log(a);
    const t = tapTotals(tap);
    writeSummary(
      summaryTable(get('--title') || 'Unit-тесты', [
        ['тестов', t.tests == null ? '—' : String(t.tests)],
        ['pass', t.pass == null ? '—' : String(t.pass)],
        ['fail', t.fail == null ? String(failures.length) : String(t.fail)],
        ['skipped', t.skipped == null ? '—' : String(t.skipped)],
        ...failures
          .slice(0, 20)
          .map((f) => ['❌ ' + f.name, f.file ? f.file + ':' + (f.line || 1) : 'без локации']),
      ]),
    );
  } else if (needsJson) {
    writeSummary(summaryTable('gate/all — таблица гейтов', needsRows(JSON.parse(needsJson))));
  } else {
    console.error('::error::ci-annotate: нужен --tap <файл> или --needs-json/NEEDS_JSON');
    process.exit(2);
  }
}

module.exports = { parseTapFailures, tapTotals, annotationsFor, summaryTable, needsRows };
