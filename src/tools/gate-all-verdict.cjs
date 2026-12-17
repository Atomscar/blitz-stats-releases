// gate-all-verdict.cjs — ПSKILL6-230: вердикт агрегатора gate/all.
// Один стабильный required check вместо хрупких имён matrix/path-
// filter джобов. Зелёный ТОЛЬКО если каждый ожидаемый гейт именно
// success: skipped (ловушка GitHub: skipped required = passed),
// cancelled, failure, неизвестный/пустой статус, отсутствующая или
// лишняя джоба (дрейф workflow) — красный gate/all.
// Использование в workflow: NEEDS_JSON='${{ toJSON(needs) }}'
//   node src-build/tools/gate-all-verdict.cjs
'use strict';

const EXPECTED_JOBS = [
  'unit',
  'security',
  'semgrep',
  'ast-grep',
  'workflow-hardening',
  'fuses-readback',
  'mutation',
  'process',
  'buyer-audit', // П24BA-MD05
  'code-quality',
  'e2e', // фаза32 H: tank-3d e2e в gate/all
];

function verdict(needs, expected) {
  // ПLT1-230: expected валидируется — дубли/строка/мусор не зеленит
  // gate/all (['unit','unit'] раньше проходил при одном unit).
  if (
    expected !== undefined &&
    (!Array.isArray(expected) ||
      expected.some((j) => typeof j !== 'string' || !j.trim()) ||
      new Set(expected).size !== expected.length)
  ) {
    return { ok: false, failures: ['expected должен быть массивом уникальных непустых имён джоб'] };
  }
  const exp = expected === undefined ? EXPECTED_JOBS : expected;
  if (!needs || typeof needs !== 'object' || Array.isArray(needs)) {
    return { ok: false, failures: ['needs отсутствует или не объект — гейты не доказаны'] };
  }
  const failures = [];
  for (const job of exp) {
    const entry = needs[job];
    if (!entry || typeof entry !== 'object') {
      failures.push(job + ': джоба отсутствует в needs');
    } else if (entry.result !== 'success') {
      failures.push(job + ': result=' + String(entry.result) + ' (нужен success)');
    }
  }
  for (const job of Object.keys(needs)) {
    if (!exp.includes(job))
      failures.push(job + ': лишняя джоба вне EXPECTED_JOBS (дрейф workflow)');
  }
  if (!exp.length) failures.push('EXPECTED_JOBS пуст — gate/all ничего не гейтит');
  return { ok: failures.length === 0, failures };
}

function main() {
  const raw = process.env.NEEDS_JSON || '';
  let needs = null;
  try {
    needs = JSON.parse(raw);
  } catch (_e) {
    console.error('[gate/all] FAIL: NEEDS_JSON не JSON: ' + raw.slice(0, 200));
    process.exit(1);
  }
  const v = verdict(needs);
  if (v.ok) {
    console.log('[gate/all] OK: все гейты success (' + EXPECTED_JOBS.join(', ') + ')');
    process.exit(0);
  }
  console.error('[gate/all] FAIL:\n' + v.failures.join('\n'));
  process.exit(1);
}

if (require.main === module) main();

module.exports = { EXPECTED_JOBS, verdict };
