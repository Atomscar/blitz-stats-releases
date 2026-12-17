// phase24-frontBA.test.cjs — фаза 24 фронт BA (DH1744 MB/MC/MD):
// периоды/снимки, лицензия/триал/HWID, сборка/гейты. Классовые
// инварианты поверх proof; seeded negative внутри.
'use strict';
const test = require('./neighbour-test230.cjs'); // фаза32 H: соседнее дерево
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const EXE = path.join(__dirname, '..');
const ROOT = path.join(EXE, '..');
const WEB = path.join(ROOT, '..', 'blitz-stats-web');
const Ps = require(path.join(EXE, 'ps228.js'));
const SS = require(path.join(EXE, 'server-snapshots.js'));
const Pr = require(path.join(EXE, 'pr228.js'));
const SL = require(path.join(EXE, 'server-license-v2.js'));
const read = (p) => fs.readFileSync(p, 'utf8');

test('П24BA MB01: все корневые модули exe парсятся', () => {
  for (const f of fs.readdirSync(EXE).filter((x) => x.endsWith('.js')))
    new vm.Script(read(path.join(EXE, f)), { filename: f });
});

test('П24BA MB02/MB04: регион базы дня и конец дня выше карьеры', () => {
  const career = { regularBattles: 1100, wins: 660, damageDealt: 1650000, accountId: 111 };
  const foreign = Ps.ensureDailyBase(
    { date: '2026-12-14', accountId: 111, battles: 1000, wins: 600, damage: 1500000 },
    career,
    '2026-12-14',
    111,
    { region: 'eu' },
  );
  assert.equal(foreign.changed, true); // legacy без региона при известном
  assert.equal(foreign.base.region, 'eu');
  const p = Ps.periodDelta(
    [
      {
        date: '2026-12-08',
        regularBattles: 1000,
        wins: 600,
        damageDealt: 1500000,
        accountId: 111,
        kind: 'start',
        endBattles: 1200,
        endWins: 720,
        endDamage: 1800000,
      },
    ],
    career,
    7,
    '2026-12-14',
  );
  assert.equal(p.exact, false);
  assert.equal(p.contradiction, true);
  assert.equal(p.battles, null);
});

test('П24BA MB06/MB07: единые капы и физичность вторичных дельт', () => {
  assert.equal(
    SS.cleanEntry({ battles: 1000, wins: 600, damage: 22000000, accountId: 111 }, 111),
    null,
  );
  const norm = SS.normalizeServerFile({
    format: 1,
    account_id: 111,
    snapshots: {
      '2026-12-01': { battles: 1000, wins: 600, damage: 1500000, frags: 0, xp: 0, accountId: 111 },
      '2026-12-02': {
        battles: 1001,
        wins: 601,
        damage: 1501500,
        frags: 14000,
        xp: 10000000,
        accountId: 111,
      },
    },
  });
  assert.equal(norm.snapshots['2026-12-02'].frags, null);
  assert.equal(norm.snapshots['2026-12-02'].xp, null);
  assert.ok(
    fs
      .readFileSync(path.join(EXE, 'server-snapshots.js'))
      .equals(fs.readFileSync(path.join(WEB, 'server-snapshots.js'))),
  );
});

test('П24BA MC01: все serverLicense.* из main существуют в экспорте', () => {
  const main = read(path.join(EXE, 'main.js'));
  const names = [
    ...new Set([...main.matchAll(/serverLicense\.([A-Za-z_$][\w$]*)/g)].map((m) => m[1])),
  ];
  assert.ok(names.length > 5);
  for (const n of names) assert.ok(n in SL, 'нет экспорта serverLicense.' + n);
});

test('П24BA MC04: продление срока проходит outcome -> лицензия', () => {
  const outcome = Pr.licenseOutcomeFromChecks(false, { pro: true, keyExpiresAt: 1893456000000 }); // Ф31: реальная эпоха
  const applied = Pr.applyLicenseValidation(
    { key: 'BS-TEST', status: 'expired', expiresAt: 1767225600000 },
    outcome,
    Date.UTC(2026, 11, 14),
  );
  assert.equal(applied.license.expiresAt, 1893456000000);
  assert.equal(applied.pro, true);
});

test('П24BA MD01/MD04/MD05: цепочка сборки и состав gate/all', () => {
  const pkg = JSON.parse(read(path.join(EXE, 'package.json')));
  assert.ok(!/prepackage-check\.cjs(?!\s+--files)/.test(pkg.scripts.build));
  const release = read(path.join(ROOT, '.github/workflows/release-build.yml'));
  assert.ok(release.indexOf('make-integrity-manifest') > release.indexOf('npm run build'));
  assert.ok(release.indexOf('make-integrity-manifest') < release.indexOf('build:installer'));
  for (const w of ['buyer-audit', 'code-quality'])
    assert.ok(
      read(path.join(ROOT, '.github/workflows/gate-all.yml')).includes('workflows/' + w + '.yml'),
    );
  for (const w of ['perf', 'playwright', 'supply-chain'])
    assert.ok(
      read(path.join(WEB, '.github/workflows/gate-all.yml')).includes('workflows/' + w + '.yml'),
    );
  for (const [dir, w] of [
    [ROOT, 'buyer-audit'],
    [ROOT, 'code-quality'],
    [WEB, 'perf'],
    [WEB, 'playwright'],
    [WEB, 'supply-chain'],
  ])
    assert.ok(read(path.join(dir, '.github/workflows/' + w + '.yml')).includes('workflow_call'));
});

test('П24BA MD02/MD03: biome видит cjs/mjs, сироты min нет', () => {
  const biome = JSON.parse(read(path.join(WEB, 'biome.json')));
  assert.ok(biome.files.includes.some((p) => p.includes('.cjs')));
  assert.ok(biome.files.includes.some((p) => p.includes('.mjs')));
  assert.equal(fs.existsSync(path.join(WEB, 'product-aggregates230.min.js')), false);
  assert.ok(read(path.join(WEB, 'tools/check-min-fresh.sh')).includes('сирота вне MODULES'));
});

test('П24BA seeded negative: детектор капа различает сломанное', () => {
  assert.notEqual(
    SS.cleanEntry({ battles: 1000, wins: 600, damage: 1500000, accountId: 111 }, 111),
    null,
  );
  assert.throws(
    () => new vm.Script('[1].map((v) => { return v; // комментарий return v; }).filter(Boolean);'),
  );
});
