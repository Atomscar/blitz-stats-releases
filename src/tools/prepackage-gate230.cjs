// prepackage-gate230.cjs — подключение prepackage-check к pipeline (gates.cjs).
// Гейт пакетный: проверяет ИЗМЕНЁННЫЕ файлы пакета, а не всё дерево
// (grandfathered-модули >600 строк валили бы gates навсегда без пользы).
// Список файлов: PREPACKAGE_FILES=a,b,c или --prepackage-files=a,b,c в argv
// gates; опционально PREPACKAGE_ID / PREPACKAGE_PROOF. H-230: без списка —
// разумный default: все prod-JS приложения (*.js + renderer/*.js, без
// *.min.js и тестов) — полный прогон 243 файлов ~3 c, FAIL=0 на чистом
// дереве (grandfathered учитывает ratchet внутри prepackage-check).
// SKIP остаётся только если appRoot не дерево приложения (нет
// package.json с build.files) или prod-файлов не нашлось: gates считает
// SKIP красным, ложной зелёности нет. С нарушением — FAIL шага и exit 1
// всего gates. Ручной запуск: npm run prepackage -- --files …
'use strict';
const fs = require('node:fs');
const path = require('node:path');

function prepackageStep(appRoot, env, argv) {
  const fromArgv = (argv || []).find((a) => a.startsWith('--prepackage-files='));
  const files = (
    fromArgv ? fromArgv.slice('--prepackage-files='.length) : env.PREPACKAGE_FILES || ''
  )
    .split(',')
    .map((f) => f.trim())
    .filter(Boolean);
  if (!files.length) {
    const def = defaultProdFiles(appRoot);
    if (!def.length) {
      return {
        skip:
          'список изменённых файлов не задан (PREPACKAGE_FILES=a,b,c или ' +
          '--prepackage-files=a,b,c) и default prod-список пуст (appRoot не ' +
          'дерево приложения): пакетный гейт профилактики НЕ выполнен',
      };
    }
    files.push(...def);
  }
  const args = [path.join(__dirname, 'prepackage-check.cjs'), '--files', files.join(',')];
  // Ф56K: default-список = полное дерево -> --tree-mode (пакетные
  // registry/manual неприменимы, см. prepackage-check). Явный список
  // пакета остаётся пакетным режимом со SKIP без id/proof/аттестации.
  if (!fromArgv && !env.PREPACKAGE_FILES) args.push('--tree-mode');
  if (env.PREPACKAGE_ID) args.push('--id', env.PREPACKAGE_ID);
  if (env.PREPACKAGE_PROOF) args.push('--proof', env.PREPACKAGE_PROOF);
  if (env.PREPACKAGE_MANUAL_CHECKLIST)
    args.push('--manual-checklist', env.PREPACKAGE_MANUAL_CHECKLIST); // ПDH1849D16-ZGY01 путь к зелёному gates
  return { cmd: process.execPath, args, cwd: appRoot };
}

function defaultProdFiles(appRoot) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(appRoot, 'package.json'), 'utf8'));
    if (!pkg.build || !Array.isArray(pkg.build.files)) return [];
  } catch {
    return [];
  }
  const out = [];
  for (const sub of ['', 'renderer']) {
    let names = [];
    try {
      names = fs.readdirSync(path.join(appRoot, sub));
    } catch {
      names = [];
    }
    for (const name of names.sort()) {
      if (!name.endsWith('.js') || name.endsWith('.min.js')) continue;
      if (/\.test\.|^test-/.test(name)) continue;
      out.push(sub ? sub + '/' + name : name);
    }
  }
  return out;
}

module.exports = { prepackageStep, defaultProdFiles };
