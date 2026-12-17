// biome-ratchet.cjs — потолок lint-долга biome по классам (2.3.0).
//
// biome ci падает только на error; warnings/infos росли без потолка
// (замер 13 Dec 2026: 0 errors / 1250 warnings / 87 infos, главный
// класс useOptionalChain=948). Массовый автофикс useOptionalChain
// небезопасен (a && a.b != a?.b при falsy-не-null), поэтому долг
// не «чинится» вслепую, а замораживается ратчетом по классам:
//   errors > 0                         -> FAIL;
//   класс сверх потолка baseline       -> FAIL;
//   новый класс вне baseline           -> FAIL;
//   нет/битый отчёт или baseline       -> FAIL (нет доказательства).
// Baseline: tools/code-quality-baseline.json -> biome.byCategory
// ("severity:category" -> потолок), замер biome 2.6.10, только вниз.
// Отчёт: biome ci --reporter=json --max-diagnostics=10000 src-build
// (перед JSON biome печатает предупреждение о reporter — срезаем).
// CLI: node tools/biome-ratchet.cjs <biome.json> [baseline.json]
'use strict';
const fs = require('node:fs');
const path = require('node:path');

function parseBiomeReport(raw) {
  const esc = String.fromCharCode(27);
  const text = String(raw || '').replace(new RegExp(esc + '\\[[0-9;]*m', 'g'), '');
  const start = text.indexOf('{');
  if (start < 0) return null;
  try {
    return JSON.parse(text.slice(start));
  } catch {
    return null;
  }
}

function countByCategory(report) {
  if (!report || !Array.isArray(report.diagnostics) || !report.summary) return null;
  const byCategory = {};
  for (const d of report.diagnostics) {
    const key = String(d.severity || '?') + ':' + String(d.category || '?');
    byCategory[key] = (byCategory[key] || 0) + 1;
  }
  return {
    byCategory,
    errors: Number(report.summary.errors),
    warnings: Number(report.summary.warnings),
    infos: Number(report.summary.infos),
    diagnostics: report.diagnostics.length,
  };
}

function checkBiome(report, baseline) {
  const problems = [];
  const found = countByCategory(report);
  if (!found) return ['нет diagnostics[]/summary в отчёте biome — линт не доказан'];
  const biome = baseline?.biome;
  if (!biome || typeof biome !== 'object' || !biome.byCategory) {
    return ['в baseline нет biome.byCategory — потолки по классам не заданы'];
  }
  // summary обязан сходиться с diagnostics: обрезанный
  // --max-diagnostics отчёт не должен прятать долг.
  const checkedFiles = Number(report.summary.changed) + Number(report.summary.unchanged); // DH1446D16-ZEG04 пол проверенных файлов
  const minChecked =
    Number.isInteger(biome.minCheckedFiles) && biome.minCheckedFiles > 0
      ? biome.minCheckedFiles
      : 1;
  if (!Number.isFinite(checkedFiles) || checkedFiles < minChecked) {
    const checkedText = Number.isFinite(checkedFiles) ? checkedFiles : 'нет данных'; // DH1446D16-ZEG04
    problems.push(
      'biome проверил файлов ' +
        checkedText +
        ' при поле ' +
        minChecked +
        ' — пустой/не тот скан не доказательство',
    ); // DH1446D16-ZEG04
  }
  // ПDH1849D16-ZGY09: baseline внутренне согласован — итоги равны
  // сумме потолков по классам, иначе подъём потолков не отличить.
  const ceilingSums = { error: 0, warning: 0, info: 0 };
  for (const [key, v] of Object.entries(biome.byCategory)) {
    const sev = key.split(':')[0];
    if (!Number.isInteger(v) || v < 0)
      problems.push('baseline biome.byCategory[' + key + '] не целое >= 0');
    else if (Object.hasOwn(ceilingSums, sev)) ceilingSums[sev] += v;
    else problems.push('baseline biome.byCategory: неизвестная severity ' + sev);
  }
  if (
    biome.errors !== ceilingSums.error ||
    biome.warnings !== ceilingSums.warning ||
    biome.infos !== ceilingSums.info
  )
    problems.push(
      'baseline biome несогласован: errors/warnings/infos=' +
        biome.errors +
        '/' +
        biome.warnings +
        '/' +
        biome.infos +
        ' при сумме потолков ' +
        ceilingSums.error +
        '/' +
        ceilingSums.warning +
        '/' +
        ceilingSums.info,
    );
  const total = found.errors + found.warnings + found.infos;
  if (!Number.isFinite(total) || total !== found.diagnostics) {
    problems.push(
      'summary (' +
        total +
        ') не сходится с diagnostics (' +
        found.diagnostics +
        ') — отчёт обрезан или бит',
    );
  }
  if (found.errors > 0) problems.push('biome errors: ' + found.errors + ' (потолок 0)');
  for (const [key, n] of Object.entries(found.byCategory)) {
    if (!Object.hasOwn(biome.byCategory, key)) {
      problems.push('новый класс biome вне baseline: ' + key + '=' + n);
    } else if (!Number.isInteger(biome.byCategory[key]) || biome.byCategory[key] < 0) {
      problems.push('baseline biome.byCategory[' + key + '] не целое >= 0');
    } else if (n > biome.byCategory[key]) {
      problems.push(
        'biome ' + key + '=' + n + ' сверх потолка ' + biome.byCategory[key] + ' — долг вырос',
      );
    }
  }
  return problems;
}

function main(argv) {
  const reportFile = argv[0];
  const baselineFile = argv[1] || path.join(__dirname, 'code-quality-baseline.json');
  if (!reportFile) {
    console.error('usage: node tools/biome-ratchet.cjs <biome-report.json> [baseline.json]');
    return 2;
  }
  let report;
  let baseline;
  try {
    report = parseBiomeReport(fs.readFileSync(reportFile, 'utf8'));
    baseline = JSON.parse(fs.readFileSync(baselineFile, 'utf8'));
  } catch (e) {
    console.error('::error::biome-ratchet: ' + e.message);
    return 1;
  }
  const found = countByCategory(report);
  if (found) {
    console.log(
      'biome: errors=' +
        found.errors +
        ' warnings=' +
        found.warnings +
        ' infos=' +
        found.infos +
        ' классов=' +
        Object.keys(found.byCategory).length,
    );
    for (const [key, n] of Object.entries(found.byCategory).sort((a, b) => b[1] - a[1])) {
      console.log('  ' + key + '=' + n);
    }
  }
  const problems = checkBiome(report, baseline);
  for (const p of problems) console.error('::error::biome-ratchet: ' + p);
  if (problems.length) return 1;
  console.log('biome-ratchet: OK (errors=0, долг по классам не вырос)');
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
module.exports = { parseBiomeReport, countByCategory, checkBiome };
