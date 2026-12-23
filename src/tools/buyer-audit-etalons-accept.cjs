// buyer-audit-etalons-accept.cjs — фаза 32 фронт F: фиксация эталонов
// buyer-audit из кандидат-манифеста ПЕРВОГО Windows-артефакта.
// Эталоны не выдумываются: скрипт только валидирует кандидат
// (buyer-audit-etalons-<runner>.candidate.json из артефакта
// buyer-audit-<runner>) после ревью скриншотов глазами и пишет
// tools/buyer-audit-etalons-<runner>.json в том же формате, что
// читает screenshot-diff.cjs.
// Фаза 55 фронт A: эталоны по раннерам (buyer #44: 1008x689 на
// windows-2022 против 1008x681 на windows-2025 при том же .exe).
// --runner обязателен и поименован: кандидат чужого раннера не
// станет эталоном этого молча — имя --out обязано совпадать с
// манифестом раннера, а набор скриншотов сверяется с уже
// зафиксированным манифестом другого раннера (пропуск/лишний
// снимок на одном раннере = отказ поименно, не дрейф эталонов).
// Фаза 55 фронт C: кандидат обязан нести maskedSha256 и поименные
// маски времени каждого кадра (screenshot-diff --update нового
// формата); кандидат старого формата без масок и исключённый
// поименно 01-after-clicks эталоном не станут — отказ поименно,
// координатор перегенерирует кандидат из PNG артефакта.
// Использование:
//   node tools/buyer-audit-etalons-accept.cjs --runner windows-2022 \
//     --candidate <path> --reviewed-by "<кто смотрел скриншоты>" \
//     [--out tools/buyer-audit-etalons-windows-2022.json] [--force]
// Без --runner/--reviewed-by и при существующем --out без --force —
// отказ (exit 2).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {
  ETALON_RUNNERS,
  EXCLUDED_ETALONS,
  etalonManifestName,
  masksFor,
  formatManifest,
  aaRefSums,
} = require('./screenshot-diff.cjs');

function validateCandidate(manifest) {
  const problems = [];
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest))
    return ['кандидат не объект {имя: {sha256,width,height,bytes}}'];
  const names = Object.keys(manifest);
  if (!names.length) problems.push('кандидат пуст — эталонов нет');
  for (const name of names) {
    const e = manifest[name] || {};
    if (!/\.png$/i.test(name)) problems.push(name + ': не PNG');
    if (EXCLUDED_ETALONS[name])
      problems.push(name + ': исключён из эталонов поименно (' + EXCLUDED_ETALONS[name] + ')');
    if (!/^[0-9a-f]{64}$/.test(e.sha256 || '')) problems.push(name + ': sha256 не hex64');
    if (!/^[0-9a-f]{64}$/.test(e.maskedSha256 || ''))
      problems.push(
        name + ': maskedSha256 не hex64 — кандидат старого формата, перегенерировать из PNG',
      );
    const expectedMasks = masksFor(name).map((mask) => mask.name);
    if (JSON.stringify(e.masks || null) !== JSON.stringify(expectedMasks))
      problems.push(
        name +
          ': маски времени ' +
          JSON.stringify(e.masks || null) +
          ' != поименные ' +
          JSON.stringify(expectedMasks),
      );
    if (!(e.width > 0) || !(e.height > 0)) problems.push(name + ': размеры не положительные');
    // Фаза 55 фронт K: кандидат обязан нести aaRef-подпись
    // антиалиас-допуска, иначе следующий diff снова точный
    // masked-sha и шум углов карточек покраснеет без дефекта.
    if (e.width > 0 && e.height > 0 && !aaRefSums(e.aaRef, e.width, e.height))
      problems.push(
        name + ': aaRef отсутствует или битый — кандидат до фронта K, перегенерировать из PNG',
      );
    if (!(e.bytes > 0)) problems.push(name + ': bytes не положительный');
  }
  return problems;
}

// Набор скриншотов у раннеров один (тот же аудит, тот же .exe):
// размеры/хэши законно разные, имена — нет. Расхождение имён =
// один раннер потерял/приобрёл экран, эталоны фиксировать рано.
function crossRunnerProblems(candidate, sibling, runner, siblingRunner) {
  const problems = [];
  const cand = new Set(Object.keys(candidate || {}));
  const sib = new Set(Object.keys(sibling || {}));
  for (const name of sib)
    if (!cand.has(name))
      problems.push(name + ': есть в эталонах ' + siblingRunner + ', нет в кандидате ' + runner);
  for (const name of cand)
    if (!sib.has(name))
      problems.push(name + ': есть в кандидате ' + runner + ', нет в эталонах ' + siblingRunner);
  return problems;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const get = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : null;
  };

  const runner = get('--runner');
  const candidate = get('--candidate');
  const reviewedBy = get('--reviewed-by');
  const manifestName = etalonManifestName(runner);
  if (!manifestName) {
    console.error(
      '::error::нужен --runner <' +
        ETALON_RUNNERS.join('|') +
        '>' +
        (runner ? ', получен неизвестный раннер ' + runner : ''),
    );
    process.exit(2);
  }
  const out = get('--out') || path.join(__dirname, manifestName);
  if (path.basename(out) !== manifestName) {
    console.error(
      '::error::--out ' +
        out +
        ' не манифест раннера ' +
        runner +
        ' (' +
        manifestName +
        ') — кандидат чужого раннера эталоном не станет',
    );
    process.exit(2);
  }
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
  // Сверка набора имён с манифестом другого раннера рядом с --out.
  for (const other of ETALON_RUNNERS) {
    if (other === runner) continue;
    const siblingPath = path.join(path.dirname(out), etalonManifestName(other));
    if (!fs.existsSync(siblingPath)) continue;
    const sibling = JSON.parse(fs.readFileSync(siblingPath, 'utf8'));
    problems.push(...crossRunnerProblems(manifest, sibling, runner, other));
    const sameSha = Object.keys(manifest).every(
      (name) => sibling[name] && sibling[name].sha256 === manifest[name].sha256,
    );
    if (sameSha && Object.keys(manifest).length)
      console.log(
        '::warning::кандидат ' +
          runner +
          ' совпадает по всем sha256 с эталонами ' +
          other +
          ' — проверьте, что артефакт не чужого раннера',
      );
  }
  if (problems.length) {
    for (const p of problems) console.error('::error::' + p);
    process.exit(1);
  }
  const sorted = {};
  for (const name of Object.keys(manifest).sort()) sorted[name] = manifest[name];
  fs.writeFileSync(out, formatManifest(sorted));
  console.log(
    'эталоны зафиксированы [' +
      runner +
      ']: ' +
      Object.keys(sorted).length +
      ' скриншотов -> ' +
      out +
      ' (ревью: ' +
      reviewedBy +
      '); коммит в main, затем второй ран buyer-audit',
  );
}

module.exports = { validateCandidate, crossRunnerProblems };
