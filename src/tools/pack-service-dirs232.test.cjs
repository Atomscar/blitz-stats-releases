// pack-service-dirs232.test.cjs — П22УП232 (контроль 02:35 CET):
// обход проверки полноты упаковки тонул в песочнице мутаций
// (.stryker-tmp, 2071 файл): проверка не завершалась за 90 с без
// итога. Служебные каталоги пропускаются поименно на всех обходах
// дерева; непокрытый require поставки по-прежнему краснеет.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkPackCompleteness } = require('./pack-completeness.js');

const SERVICE_DIRS = [
  '.stryker-tmp',
  '.wrangler',
  '.tools',
  '.github',
  '.cache',
  'coverage',
  '.nyc_output',
  'jscpd-report',
  'dist',
];

function makeFixture(t, mutate) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'Blitz Stats служ-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'renderer'));
  fs.writeFileSync(path.join(dir, 'main.js'), "require('./mod-a.js');\n");
  fs.writeFileSync(path.join(dir, 'mod-a.js'), 'module.exports = 1;\n');
  fs.writeFileSync(path.join(dir, 'renderer', 'view.js'), 'module.exports = 3;\n');
  // Песочница и прочие служебные каталоги: копии дерева с битыми
  // require — не поставка, сканироваться не должны поименно.
  for (const name of SERVICE_DIRS) {
    const sub = path.join(dir, name, 'sandbox-1');
    fs.mkdirSync(sub, { recursive: true });
    fs.writeFileSync(path.join(sub, 'bad.js'), "require('./ghost-uncovered.js');\n");
    fs.writeFileSync(path.join(sub, 'main.js'), "require('./ghost-uncovered.js');\n");
  }
  const pkg = {
    name: 'fixture',
    private: true,
    version: '2.3.3',
    main: 'main.js',
    build: { files: ['main.js', 'mod-a.js', 'renderer/**/*'] },
  };
  if (mutate) mutate(dir, pkg);
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg, null, 2));
  return dir;
}

test('П22УП232: служебные каталоги поименно вне обхода упаковки', (t) => {
  const dir = makeFixture(t);
  const started = Date.now();
  const res = checkPackCompleteness(dir, null);
  assert.ok(Date.now() - started < 5000, 'проверка обязана завершаться быстро');
  assert.deepEqual(res.errors, []);
  assert.equal(res.ok, true);
});

test('П22УП232: непокрытый require поставки по-прежнему краснеет', (t) => {
  const dir = makeFixture(t, (d) => {
    fs.writeFileSync(path.join(d, 'extra.js'), 'module.exports = 9;\n');
    fs.appendFileSync(path.join(d, 'main.js'), "require('./extra.js');\n");
  });
  const res = checkPackCompleteness(dir, null);
  assert.equal(res.ok, false);
  assert.ok(
    res.errors.some((e) => e.includes('extra.js') && e.includes('НЕ покрыт')),
    res.errors.join('; '),
  );
});

test('П22УП232: все обходы дерева поименно пропускают песочницу', () => {
  // Полный проход класса: проверки обоих деревьев, обходящие дерево
  // целиком, называют .stryker-tmp в списке пропусков поименно.
  const walkers = [
    'pack-completeness.js',
    'catch-ratchet.test.cjs',
    'ratchet.test.cjs',
    'mutation-observer-gate.test.cjs',
    'redos-gate230.cjs',
    'security-gates230.cjs',
    'security-extra230.cjs',
    'minify-stage.js',
  ];
  for (const name of walkers) {
    const src = fs.readFileSync(path.join(__dirname, name), 'utf8');
    assert.ok(src.includes("'.stryker-tmp'"), name + ': .stryker-tmp не назван в пропусках');
  }
});

test('П22УП232: конфигурационные обходы поименно исключают песочницу', () => {
  // Остаток контроля 04:13 CET: кодовые обходы песочницу пропускали,
  // а конфигурационные (git/biome/jscpd/semgrep/gitleaks/depcruise)
  // сканировали её копию дерева — локальный гейт красный от мусора,
  // в чистом checkout зелёный. Каждая конфигурация называет
  // .stryker-tmp поименно; seeded-снятие любой строки краснеет здесь.
  const appRoot = path.join(__dirname, '..');
  const repoRoot = path.join(appRoot, '..');
  const read = (p) => fs.readFileSync(p, 'utf8');
  const gitignore = read(path.join(repoRoot, '.gitignore'));
  assert.ok(
    gitignore.split(/\r?\n/).some((l) => l.trim() === '.stryker-tmp/'),
    '.gitignore: нет строки .stryker-tmp/',
  );
  const biome = JSON.parse(read(path.join(repoRoot, 'biome.json')));
  assert.ok(
    biome.files.includes.includes('!**/.stryker-tmp'),
    'biome.json: нет !**/.stryker-tmp в files.includes',
  );
  const jscpd = JSON.parse(read(path.join(appRoot, '.jscpd.json')));
  assert.ok(
    jscpd.ignore.includes('**/.stryker-tmp/**'),
    '.jscpd.json: нет **/.stryker-tmp/** в ignore',
  );
  for (const name of ['.semgrepignore', '.gitleaks.toml']) {
    assert.ok(
      read(path.join(repoRoot, name)).includes('.stryker-tmp'),
      name + ': .stryker-tmp не назван поименно',
    );
  }
  assert.ok(
    read(path.join(appRoot, '.dependency-cruiser.cjs')).includes('.stryker-tmp'),
    '.dependency-cruiser.cjs: .stryker-tmp не назван поименно',
  );
  const sonar = path.join(repoRoot, 'sonar-project.properties.example');
  if (fs.existsSync(sonar)) {
    assert.ok(
      read(sonar).includes('.stryker-tmp'),
      'sonar-project.properties.example: .stryker-tmp не назван поименно',
    );
  }
});
