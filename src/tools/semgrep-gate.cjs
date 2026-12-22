// semgrep-gate.cjs — потолок WARNING для Semgrep/Opengrep (2.3.0).
//
// До этого гейта: exe-workflow падал на ЛЮБОЙ находке (--error роняет
// и WARNING, вопреки комментарию правил «warning — только в отчёт»),
// web печатал WARNING без потолка (рост долга не виден), зеркало
// прятало WARNING (--severity ERROR) и тянуло --config auto.
// Теперь одна семантика во всех трёх деревьях:
//   ERROR > 0                      -> FAIL;
//   ошибки сканирования/парсинга  -> FAIL (пропущенный файл != чисто);
//   WARNING суммарно > потолка    -> FAIL;
//   WARNING по правилу > его потолка или правило вне baseline -> FAIL
//     (новый класс долга не прячется за суммарным потолком);
//   нет/битый JSON или baseline   -> FAIL (нет доказательства).
// Baseline: .semgrep/baseline.json, замерен opengrep 2.1.0 локально
// (semgrep-совместимый JSON); потолки только вниз при снижении долга.
// CLI: node tools/semgrep-gate.cjs <semgrep.json> <.semgrep/baseline.json>
'use strict';
const fs = require('node:fs');

function ruleId(checkId) {
  // semgrep: "blitz-no-eval" или с префиксом пути конфига
  // ("semgrep.blitz-no-eval" у opengrep) — сравниваем по хвосту.
  const s = String(checkId || '');
  const i = s.lastIndexOf('.');
  return i >= 0 ? s.slice(i + 1) : s;
}

function countFindings(data) {
  const counts = { ERROR: 0, WARNING: 0, INFO: 0, other: 0 };
  const warningsByRule = {};
  const errorsByRule = {};
  const results = Array.isArray(data?.results) ? data.results : null;
  if (!results) return null;
  for (const r of results) {
    const sev = typeof r?.extra?.severity === 'string' ? r.extra.severity.toUpperCase() : '';
    const id = ruleId(r?.check_id);
    if (sev === 'ERROR') {
      counts.ERROR++;
      errorsByRule[id] = (errorsByRule[id] || 0) + 1;
    } else if (sev === 'WARNING') {
      counts.WARNING++;
      warningsByRule[id] = (warningsByRule[id] || 0) + 1;
    } else if (sev === 'INFO') {
      counts.INFO++;
    } else {
      counts.other++;
    }
  }
  const scanErrors = Array.isArray(data?.errors) ? data.errors.length : null; // ПDH1849D16-ZGY03 нет errors[] — скан не доказан, не ноль
  const scanned = Array.isArray(data?.paths?.scanned) ? data.paths.scanned.length : null;
  return { counts, warningsByRule, errorsByRule, scanErrors, scanned };
}

function checkSemgrep(data, baseline) {
  const problems = [];
  const found = countFindings(data);
  if (!found) return ['нет results[] в JSON semgrep — скан не доказан'];
  if (!baseline || typeof baseline !== 'object') return ['нет baseline — потолок WARNING не задан'];
  const ceiling = baseline.warningCeiling;
  if (!Number.isInteger(ceiling) || ceiling < 0) {
    problems.push('baseline.warningCeiling не целое >= 0: ' + String(ceiling));
  }
  const byRule = baseline.warningsByRule;
  if (!byRule || typeof byRule !== 'object' || Array.isArray(byRule)) {
    problems.push('baseline.warningsByRule не объект потолков по правилам');
  }
  if (found.scanErrors == null) {
    problems.push('нет errors[] в отчёте semgrep — скан не доказан');
  } else if (found.scanErrors > 0) {
    // 22 Dec 2026: красный Semgrep называл только число ошибок, файл и
    // причину приходилось доставать локальным сканом. Гейт называет
    // первые ошибки поименно: путь + первая строка сообщения semgrep.
    const detail = data.errors
      .slice(0, 10)
      .map((e) => {
        const where = typeof e?.path === 'string' && e.path ? e.path : 'без пути';
        const msg =
          typeof e?.message === 'string' && e.message
            ? e.message.split('\n')[0].slice(0, 200)
            : 'без сообщения';
        return where + ': ' + msg;
      })
      .join('; ');
    problems.push(
      'ошибок сканирования/парсинга: ' +
        found.scanErrors +
        ' (пропуск != чисто) [' +
        detail +
        (found.scanErrors > 10 ? '; …' : '') +
        ']',
    );
  }
  if (found.scanned == null) problems.push('нет paths.scanned в отчёте semgrep — скан не доказан');
  else if (found.scanned === 0) problems.push('просканировано 0 файлов — скан пуст, не зелёный');
  if (found.counts.other > 0) {
    problems.push('находок с неизвестной severity: ' + found.counts.other);
  }
  if (found.counts.ERROR > 0) {
    const detail = Object.entries(found.errorsByRule)
      .map(([k, v]) => k + '=' + v)
      .join(', ');
    problems.push('ERROR находок: ' + found.counts.ERROR + ' (' + detail + ')');
  }
  if (Number.isInteger(ceiling) && found.counts.WARNING > ceiling) {
    problems.push(
      'WARNING ' +
        found.counts.WARNING +
        ' сверх потолка ' +
        ceiling +
        ' — долг вырос, чинить или честно поднимать baseline отдельным решением',
    );
  }
  if (byRule && typeof byRule === 'object' && !Array.isArray(byRule)) {
    for (const [rule, n] of Object.entries(found.warningsByRule)) {
      if (!Object.hasOwn(byRule, rule)) {
        problems.push('WARNING нового класса вне baseline: ' + rule + '=' + n);
      } else if (!Number.isInteger(byRule[rule]) || byRule[rule] < 0) {
        problems.push('baseline.warningsByRule.' + rule + ' не целое >= 0');
      } else if (n > byRule[rule]) {
        problems.push('WARNING ' + rule + '=' + n + ' сверх потолка правила ' + byRule[rule]);
      }
    }
  }
  return problems;
}

function readJson(file, label) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (e) {
    throw new Error(label + ' не читается (' + file + '): ' + e.message);
  }
  try {
    return JSON.parse(raw);
  } catch (e) {
    throw new Error(label + ' не JSON (' + file + '): ' + e.message);
  }
}

function main(argv) {
  const [jsonFile, baselineFile] = argv;
  if (!jsonFile || !baselineFile) {
    console.error('usage: node tools/semgrep-gate.cjs <semgrep.json> <.semgrep/baseline.json>');
    return 2;
  }
  let data;
  let baseline;
  try {
    data = readJson(jsonFile, 'отчёт semgrep');
    baseline = readJson(baselineFile, 'baseline semgrep');
  } catch (e) {
    console.error('::error::semgrep-gate: ' + e.message);
    return 1;
  }
  const found = countFindings(data);
  if (found) {
    console.log(
      'semgrep: ERROR=' +
        found.counts.ERROR +
        ' WARNING=' +
        found.counts.WARNING +
        '/' +
        String(baseline.warningCeiling) +
        ' INFO=' +
        found.counts.INFO +
        ' scanErrors=' +
        found.scanErrors +
        ' scanned=' +
        String(found.scanned),
    );
    for (const [rule, n] of Object.entries(found.warningsByRule).sort()) {
      console.log('  WARNING ' + rule + '=' + n);
    }
  }
  const problems = checkSemgrep(data, baseline);
  for (const p of problems) console.error('::error::semgrep-gate: ' + p);
  if (problems.length) return 1;
  console.log('semgrep-gate: OK (ERROR=0, WARNING в потолке по классам)');
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
module.exports = { ruleId, countFindings, checkSemgrep };
