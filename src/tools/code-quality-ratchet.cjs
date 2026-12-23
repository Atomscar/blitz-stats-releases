// code-quality-ratchet.cjs — ПСК1 (2.3.0): jscpd дубли +
// dependency-cruiser границы как РАТЧЕТ, не advisory: рост сверх
// измеренного baseline (code-quality-baseline.json) = красный гейт,
// снижение — повод опустить baseline в том же коммите. Существующие
// 9 циклов diagnostics/integrity не прячем: они в baseline поименно
// по правилам, новый цикл = FAIL. Baseline правится только вниз
// (проверяется ревью; скрипт честно печатает дельту).
// Запуск: node tools/code-quality-ratchet.cjs --jscpd <report.json>
//         --depcruise <report.json> [--baseline <json>]
'use strict';
const fs = require('node:fs');
const path = require('node:path');

function checkJscpd(report, baseline) {
  const total = report?.statistics?.total;
  if (!total) return ['jscpd: нет statistics.total в отчёте — скан не доказан'];
  const problems = [];
  // ПDH1849D16-ZGY02: пустой/битый скан не зелёный — percentage обязан
  // быть конечным числом, sources не ниже baseline (скан не ужался).
  if (
    typeof total.percentage !== 'number' ||
    !Number.isFinite(total.percentage) ||
    total.percentage < 0
  )
    problems.push('jscpd: percentage отсутствует/не число — скан не доказан');
  const minSources =
    Number.isInteger(baseline?.sources) && baseline.sources > 0 ? baseline.sources : 1;
  if (!Number.isInteger(total.sources) || total.sources < minSources)
    problems.push(
      'jscpd: источников ' +
        String(total.sources) +
        ' при baseline ' +
        minSources +
        ' — пустой/ужавшийся скан не зелёный (baseline опускать осознанно)',
    );
  if (total.percentage > baseline.ceilingPercentage)
    problems.push(
      'jscpd: дубли ' +
        total.percentage.toFixed(2) +
        '% > потолка ' +
        baseline.ceilingPercentage +
        '% (baseline ' +
        baseline.percentage +
        '%, клонов ' +
        total.clones +
        ' против ' +
        baseline.clones +
        ')',
    );
  return problems;
}

function violationsByRule(report) {
  const v = report?.summary?.violations;
  if (!Array.isArray(v)) return null;
  const by = {};
  for (const x of v) by[x.rule.name] = (by[x.rule.name] || 0) + 1;
  return by;
}

function checkDepcruise(report, baseline) {
  const by = violationsByRule(report);
  if (!by) return ['dependency-cruiser: нет summary.violations — скан не доказан'];
  const problems = [];
  // ПDH1849D16-ZGY02: ноль/ужатие просканированных модулей — не «чисто».
  const cruised = report?.summary?.totalCruised;
  const minModules =
    Number.isInteger(baseline?.modules) && baseline.modules > 0 ? baseline.modules : 1;
  if (!Number.isInteger(cruised) || cruised < minModules)
    problems.push(
      'dependency-cruiser: модулей ' +
        String(cruised) +
        ' при baseline ' +
        minModules +
        ' — пустой/ужавшийся скан не зелёный (baseline опускать осознанно)',
    );
  for (const rule of Object.keys(by)) {
    const allowed = baseline.violationsByRule[rule];
    if (allowed == null)
      problems.push('dependency-cruiser: новое правило-нарушитель ' + rule + ' x' + by[rule]);
    else if (by[rule] > allowed)
      problems.push('dependency-cruiser: ' + rule + ' вырос ' + allowed + ' -> ' + by[rule]);
  }
  return problems;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const get = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : null;
  };
  const baseline = JSON.parse(
    fs.readFileSync(
      get('--baseline') || path.join(__dirname, 'code-quality-baseline.json'),
      'utf8',
    ),
  );
  const problems = [];
  let ran = 0;
  if (get('--jscpd')) {
    ran++;
    problems.push(
      ...checkJscpd(JSON.parse(fs.readFileSync(get('--jscpd'), 'utf8')), baseline.jscpd),
    );
  }
  if (get('--depcruise')) {
    ran++;
    problems.push(
      ...checkDepcruise(
        JSON.parse(fs.readFileSync(get('--depcruise'), 'utf8')),
        baseline.dependencyCruiser,
      ),
    );
  }
  if (!ran) {
    console.error(
      '::error::code-quality-ratchet: нужен --jscpd и/или --depcruise (пустой гейт запрещён)',
    );
    process.exit(2);
  }
  for (const p of problems) console.error('::error::' + p);
  if (problems.length) process.exit(1);
  console.log(
    'code-quality ratchet OK: дублей и нарушений границ не больше baseline от ' +
      baseline.measuredAt,
  );
}

module.exports = { checkJscpd, checkDepcruise, violationsByRule };
