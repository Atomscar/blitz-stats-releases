// Детектор класса «обрезка экспорта бьёт не по виновнику размера, а
// подпись называет не тот конец коллекции» (контроль качества
// 22 Dec 2026 15:49 CET): пакет с топом из 1000 строк и раздутыми
// снимками по танкам на 400 дней уполовинивал сначала топ до одной
// строки (выбор по числу записей, снимки ждали очереди), а
// предупреждение называло отброшенный хвост рейтинга «старейшими
// записями topTanks». Ремонт: кандидат обрезки выбирается по байтам
// секции, подпись называет фактически отброшенный конец поименно.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const RENDERER = path.join(__dirname, '..', 'renderer');
const P1_PATH = path.join(RENDERER, 'p1-features.js');

function probeInput() {
  const topTanks = Array.from({ length: 1000 }, (_, i) => ({
    tankId: i + 1,
    battles: 100,
    wins: 50,
    winrate: 50,
    avgDamage: 1000,
    mastery: 4,
    tier: 10,
    name: `Tank${i}`,
  }));
  const tankSnapshots = {};
  const pad = 'x'.repeat(600);
  for (let d = 0; d < 400; d += 1) {
    const date = new Date(Date.UTC(2025, 0, 1 + d)).toISOString().slice(0, 10);
    const day = {};
    for (let t = 1; t <= 260; t += 1) day[t] = { b: 100, w: 50, d: 100000, pad };
    tankSnapshots[date] = day;
  }
  return { topTanks, tankSnapshots };
}

function check(P1) {
  const bundle = P1.buildExportBundle(probeInput());
  const warnings = bundle.exportWarnings || [];
  assert.equal(
    bundle.topTanks.length,
    1000,
    'лёгкий топ не жертва обрезки: размер создавали снимки',
  );
  assert.ok(Object.keys(bundle.tankSnapshots).length < 400, 'виновник размера — снимки — обрезан');
  assert.ok(
    warnings.some((w) =>
      w.includes('старейшие снимки tankSnapshots отброшены (сохранены новейшие даты)'),
    ),
    `предупреждение поименно называет снимки и сохранённый конец: ${warnings.join(' | ')}`,
  );
  assert.ok(
    !warnings.some((w) => w.includes('старейшие записи topTanks')),
    'хвост рейтинга не называется старейшими записями',
  );
  assert.ok(
    JSON.stringify(bundle, null, 2).length <= 32 * 1024 * 1024,
    'пакет влезает в лимит импорта',
  );
}

function checkMutant(mutate, label) {
  const src = fs.readFileSync(P1_PATH, 'utf8');
  const mutated = mutate(src);
  assert.notEqual(mutated, src, `мутация «${label}» не применилась`);
  // Мутант только во временном каталоге: файл в дереве renderer
  // гоняется с параллельными тестами, сканирующими дерево
  // (pack-completeness падал ENOENT, когда мутант удалялся).
  const mutantPath = path.join(
    os.tmpdir(),
    `blitz-mutant-export-trim1549-${process.pid}.js`,
  );
  fs.writeFileSync(
    mutantPath,
    mutated.replaceAll("require('./p1-features-", `require('${RENDERER}/p1-features-`),
  );
  try {
    assert.throws(
      () => check(require(mutantPath)),
      assert.AssertionError,
      `мутация «${label}» обязана краснеть`,
    );
  } finally {
    fs.rmSync(mutantPath, { force: true });
    delete require.cache[mutantPath];
  }
}

test('обрезка экспорта по виновнику размера: топ цел, снимки обрезаны и названы честно', () => {
  check(require(P1_PATH));
});

test('seeded-мутация старого порядка (сначала лёгкие секции) красная', () => {
  checkMutant(
    (src) =>
      src.replace(
        'candTrim.sort((a, b) => b.bytes - a.bytes);',
        'candTrim.sort((a, b) => a.bytes - b.bytes);',
      ),
    'порядок',
  );
});

test('seeded-мутация старой подписи («старейшие записи topTanks») красная', () => {
  checkMutant(
    (src) =>
      src.replace(
        "'старейшие снимки ' + pickTrim.name + ' отброшены (сохранены новейшие даты) ради лимита импорта 32 МБ'",
        "'старейшие записи topTanks отброшены ради лимита импорта 32 МБ'",
      ),
    'подпись',
  );
});
