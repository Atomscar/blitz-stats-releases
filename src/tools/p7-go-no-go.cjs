// p7-go-no-go.cjs — п.101 (2.3.0): автоматический go/no-go.
// Один релизный отчёт-гейт собирает шаги и выносит вердикт; канал
// переключается по-прежнему вручную, скрипт ничего не публикует.
// Запуск: node tools/p7-go-no-go.cjs [--full]
//   по умолчанию быстрые шаги: pack-completeness, asar-scan, p7-тесты;
//   --full добавляет все unit (tools/*.test.cjs) и покрытие (п.91).
// SKIP обязательного шага = NO-GO: «не проверено» не равно «зелёно».
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const { parseUnitTap } = require('./gates.cjs');
function goNoGo(steps) {
  // ПDB10-230: пустой набор шагов — «ничего не проверено», а не GO.
  if (!steps || steps.length === 0) {
    return {
      verdict: 'NO-GO',
      failed: [],
      skippedRequired: ['нет шагов проверки'],
      skippedOptional: [],
    };
  }
  const failed = [];
  const skippedRequired = [];
  const skippedOptional = [];
  for (const s of steps || []) {
    // ПIC2-230: неизвестный/lowercase статус — не GO: зелёный только OK,
    // SKIP по required, всё остальное (FAIL/ERROR/'fail') — провал.
    if (s && s.status === 'OK') continue;
    if (s && s.status === 'SKIP' && s.required !== false) skippedRequired.push(s.name);
    else if (s && s.status === 'SKIP') skippedOptional.push(s.name);
    else failed.push(s?.name ? s.name : 'шаг без имени/статуса');
  }
  const go = failed.length === 0 && skippedRequired.length === 0;
  return { verdict: go ? 'GO' : 'NO-GO', failed, skippedRequired, skippedOptional };
}

function runStep(name, args, required, opts) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    timeout: 900000,
  });
  const ms = Date.now() - t0;
  let status = r.status === 0 && !r.error ? 'OK' : 'FAIL';
  // ПDB8-230: unit-шаги парсят TAP как gates (BX11): skip/todo вне
  // allowlist = FAIL шага, а не OK по одному exit 0 node:test.
  if (opts?.unit) {
    // Нижняя граница числа тестов — только полный набор; поднабор
    // p7 задаёт minTests явно с причиной (test-count-floor230).
    const tap = parseUnitTap((r.stdout || '') + (r.stderr || ''), undefined, opts);
    if (!tap.ok) {
      status = 'FAIL';
      console.log(
        '[go/no-go] unit skip/todo вне allowlist: ' +
          (tap.unallowed.join(' | ') ||
            '# skipped=' +
              tap.skippedCount +
              ' строк=' +
              tap.skipLines.length +
              ' # todo=' +
              tap.todoCount),
      );
    }
  }
  if (r.error) {
    console.log('[go/no-go] spawn ' + name + ': ' + (r.error.code || r.error.message));
  }
  console.log(
    '[go/no-go] ' + status.padEnd(4) + ' ' + name + ' (' + (ms / 1000).toFixed(1) + ' c)',
  );
  if (status === 'FAIL') {
    console.log(((r.stdout || '') + (r.stderr || '')).slice(-3000));
  }
  return { name, status, required: required !== false, ms };
}
// ПIC3-230: тесты перечисляются рекурсивно и .test.js тоже (как gates
// EE11), а не только top-level .test.cjs — вложенный тест не сиротеет.
function walkTests(dir, rel, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) walkTests(path.join(dir, e.name), r, out);
    else if (e.name.endsWith('.test.cjs') || e.name.endsWith('.test.js')) out.push(r);
  }
  return out;
}
function listTests(onlyP7) {
  return walkTests(__dirname, '', [])
    .filter((r) => !onlyP7 || path.basename(r).startsWith('p7-'))
    .sort()
    .map((r) => path.join('tools', r));
}
function main(argv) {
  const full = argv.includes('--full');
  const steps = [];
  // ПDB9-230: зеркало package.json уровнем выше — как в gates
  // (ПКАНАЛ230); без него дрейф версии/build.files невидим в вердикте.
  steps.push(runStep('pack-completeness', ['tools/pack-completeness.js', ROOT, '../package.json']));
  steps.push(runStep('asar-scan (п.100)', ['tools/p7-asar-scan.cjs']));
  const p7tests = listTests(true);
  steps.push(
    runStep(
      'p7-тесты (' + p7tests.length + ')',
      ['--test', '--test-reporter=tap', ...p7tests],
      true,
      { unit: true, minTests: 0, minTestsReason: 'поднабор p7-тестов, не полный набор' },
    ),
  );
  if (full) {
    const all = listTests(false);
    steps.push(
      runStep('все unit (' + all.length + ')', ['--test', '--test-reporter=tap', ...all], true, {
        unit: true,
      }),
    );
    steps.push(runStep('покрытие пороги (п.91)', ['tools/p7-coverage.cjs']));
  } else {
    // BX15: без --full вердикт не GO — шаг обязательный, SKIP = NO-GO/PARTIAL.
    steps.push({ name: 'все unit + покрытие (--full)', status: 'SKIP', required: true, ms: 0 });
    console.log('[go/no-go] SKIP все unit + покрытие: быстрый режим, нужен --full перед каналом');
  }
  // ПEXTAI2-230: ПК владельца (Ring0) и buyer-аудит упакованного exe —
  // обязательные шаги: нет свежего доказательства этой версии =
  // SKIP required = NO-GO. Файлы: env OWNER_PC_EVIDENCE /
  // BUYER_AUDIT_EVIDENCE или owner-pc-evidence.json /
  // buyer-audit-evidence.json в корне src-build.
  try {
    const Pextai = require('./pextai230.cjs');
    const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
    const readEvidence = (envName, fileName) => {
      const p = process.env[envName] || path.join(ROOT, fileName);
      try {
        return JSON.parse(fs.readFileSync(p, 'utf8'));
      } catch {
        return null;
      }
    };
    steps.push(
      Pextai.ownerPcStep(readEvidence('OWNER_PC_EVIDENCE', 'owner-pc-evidence.json'), {
        version,
      }),
    );
    steps.push(
      Pextai.buyerAuditStep(readEvidence('BUYER_AUDIT_EVIDENCE', 'buyer-audit-evidence.json'), {
        version,
      }),
    );
    for (const s of steps.slice(-2)) {
      console.log('[go/no-go] ' + s.status.padEnd(4) + ' ' + s.name + ': ' + s.reason);
    }
  } catch (e) {
    steps.push({
      name: 'ПEXTAI2 доказательства ПК/buyer-аудита',
      status: 'FAIL',
      required: true,
      ms: 0,
      reason: e.message,
    });
  }
  // methods36-C M10: release evidence bundle файлом, не только stdout:
  // commit, вердикт шагов, JUnit-отчёт шагов, control inventory
  // (id контролов renderer) + diff с предыдущим inventory.
  try {
    const crypto = require('node:crypto');
    const html = fs.readFileSync(path.join(ROOT, 'renderer/index.html'), 'utf8');
    const inventory = [...new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]))].sort();
    const bundlePath = path.join(ROOT, 'release-evidence-bundle.json');
    let prevInventory = [];
    try {
      prevInventory = JSON.parse(fs.readFileSync(bundlePath, 'utf8')).controlInventory || [];
    } catch (cleanupError) {
      console.error('[cleanup] первый bundle:', cleanupError.message);
    }
    const inventoryDiff = {
      added: inventory.filter((id) => !prevInventory.includes(id)),
      removed: prevInventory.filter((id) => !inventory.includes(id)),
    };
    const junit =
      '<?xml version="1.0" encoding="UTF-8"?>\n<testsuite name="go-no-go" tests="' +
      steps.length +
      '" failures="' +
      steps.filter((s) => s.status === 'FAIL').length +
      '" skipped="' +
      steps.filter((s) => s.status === 'SKIP').length +
      '">\n' +
      steps
        .map(
          (s) =>
            '  <testcase name="' +
            s.name.replace(/[<>&"]/g, '') +
            '" time="' +
            (s.ms / 1000).toFixed(3) +
            '">' +
            // ПIC3-230: SKIP в JUnit — <skipped/>, а не тихий pass.
            (s.status === 'FAIL'
              ? '<failure message="step failed"/>'
              : s.status === 'SKIP'
                ? '<skipped message="step skipped"/>'
                : s.status !== 'OK'
                  ? '<failure message="unknown status"/>'
                  : '') +
            '</testcase>',
        )
        .join('\n') +
      '\n</testsuite>\n';
    fs.writeFileSync(path.join(ROOT, 'go-no-go-junit.xml'), junit);
    // ПIC3-230 (M10): bundle несёт commit, к которому относится evidence;
    // нет git/GITHUB_SHA — честный null, а не отсутствие поля.
    let commit = process.env.GITHUB_SHA || null;
    if (!commit) {
      const g = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }); // nosemgrep: blitz-no-shell-open-unchecked -- фиксированный git rev-parse, argv литералами, без shell
      commit = g.status === 0 && g.stdout.trim() ? g.stdout.trim() : null;
    }
    const bundle = {
      kind: 'release evidence bundle',
      commit: commit,
      at: new Date().toISOString(),
      version: JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version,
      verdict: goNoGo(steps).verdict,
      steps,
      junitReport: 'go-no-go-junit.xml',
      controlInventory: inventory,
      controlInventoryDiff: inventoryDiff,
      inventorySha256: crypto.createHash('sha256').update(inventory.join('\n')).digest('hex'),
    };
    fs.writeFileSync(bundlePath, JSON.stringify(bundle, null, 2));
    console.log(
      '[go/no-go] evidence bundle: release-evidence-bundle.json, контролов: ' +
        inventory.length +
        ' (+' +
        inventoryDiff.added.length +
        '/-' +
        inventoryDiff.removed.length +
        ')',
    );
    steps.push({ name: 'evidence bundle', status: 'OK', required: true, ms: 0 });
  } catch (e) {
    // ПDB10-230: bundle обязателен (methods36 M10) — его отсутствие
    // блокирует GO, а не только пишется в лог.
    console.log('[go/no-go] evidence bundle FAIL: ' + e.message);
    steps.push({ name: 'evidence bundle', status: 'FAIL', required: true, ms: 0 });
  }
  const v = goNoGo(steps);
  console.log(
    '[go/no-go] ВЕРДИКТ: ' +
      v.verdict +
      (v.failed.length ? '; упало: ' + v.failed.join(', ') : '') +
      (v.skippedRequired.length ? '; не проверено: ' + v.skippedRequired.join(', ') : '') +
      (v.skippedOptional.length
        ? '; пропущено необязательное: ' + v.skippedOptional.join(', ')
        : ''),
  );
  process.exit(v.verdict === 'GO' ? 0 : 1);
}
if (require.main === module) main(process.argv.slice(2));
module.exports = { main, goNoGo };
