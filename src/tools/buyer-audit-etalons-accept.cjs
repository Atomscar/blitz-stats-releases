// buyer-audit-etalons-accept.cjs — фаза 32 фронт F: фиксация эталонов
// buyer-audit из кандидат-манифеста ПЕРВОГО Windows-артефакта.
// Эталоны не выдумываются: скрипт только валидирует кандидат
// (buyer-audit-etalons.candidate.json из артефакта buyer-audit-*)
// после ревью скриншотов глазами и пишет tools/buyer-audit-etalons.json
// в том же формате, что читает screenshot-diff.cjs.
// Использование:
//   node tools/buyer-audit-etalons-accept.cjs --candidate <path> \
//     --reviewed-by "<кто смотрел скриншоты>" [--out tools/buyer-audit-etalons.json] [--force]
// Без --reviewed-by и при существующем --out без --force — отказ (exit 2).
'use strict';
const fs = require('node:fs');
const path = require('node:path');

function validateCandidate(manifest) {
  const problems = [];
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest))
    return ['кандидат не объект {имя: {sha256,width,height,bytes}}'];
  const names = Object.keys(manifest);
  if (!names.length) problems.push('кандидат пуст — эталонов нет');
  for (const name of names) {
    const e = manifest[name] || {};
    if (!/\.png$/i.test(name)) problems.push(name + ': не PNG');
    if (!/^[0-9a-f]{64}$/.test(e.sha256 || '')) problems.push(name + ': sha256 не hex64');
    if (!(e.width > 0) || !(e.height > 0)) problems.push(name + ': размеры не положительные');
    if (!(e.bytes > 0)) problems.push(name + ': bytes не положительный');
  }
  return problems;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const get = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : null;
  };
  const candidate = get('--candidate');
  const reviewedBy = get('--reviewed-by');
  const out = get('--out') || path.join(__dirname, 'buyer-audit-etalons.json');
  if (!candidate || !reviewedBy) {
    console.error(
      '::error::нужны --candidate <candidate.json> и --reviewed-by "<кто ревьюил скриншоты>"',
    );
    process.exit(2);
  }
  if (fs.existsSync(out) && !args.includes('--force')) {
    console.error(
      '::error::' + out + ' уже есть; перезапись эталонов только с --force после ревью diff-а',
    );
    process.exit(2);
  }
  const manifest = JSON.parse(fs.readFileSync(candidate, 'utf8'));
  const problems = validateCandidate(manifest);
  if (problems.length) {
    for (const p of problems) console.error('::error::' + p);
    process.exit(1);
  }
  const sorted = {};
  for (const name of Object.keys(manifest).sort()) sorted[name] = manifest[name];
  fs.writeFileSync(out, JSON.stringify(sorted, null, 2) + '\n');
  console.log(
    'эталоны зафиксированы: ' +
      Object.keys(sorted).length +
      ' скриншотов -> ' +
      out +
      ' (ревью: ' +
      reviewedBy +
      '); коммит в main, затем второй ран buyer-audit',
  );
}

module.exports = { validateCandidate };
