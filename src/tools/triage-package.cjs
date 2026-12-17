// triage-package.cjs — С15 (№264): шаблон триажа автоотчётов.
// Кластеризует автоотчёты по нормализованному fingerprint и для
// каждого кластера печатает пакет очереди со скелетом
// теста-доказательства. Секреты в заголовках/сообщениях scrub-ятся,
// числа/ID/пути в fingerprint нормализуются — один дефект с разными
// цифрами не плодит десять пакетов. Использование:
//   node tools/triage-package.cjs reports.json [--min-count N]
// reports.json: [{ fingerprint?, title?, message?, version?, count? }]
// Exit 0 — пакеты напечатаны (или честно «кластеров нет»); 2 — вход битый.
'use strict';
const fs = require('node:fs');

const SECRET_RE =
  /\b(api[_-]?key|application_id|token|secret|password|license[_-]?key|hwid)\b\s*[:=]\s*\S+/gi;
const BEARER_RE = /\bBearer\s+\S+/g;
const HEX_RE = /\b[0-9a-f]{16,}\b/gi;

function scrub(text) {
  return String(text == null ? '' : text)
    .replace(SECRET_RE, '$1=[скрыто]')
    .replace(BEARER_RE, 'Bearer [скрыто]')
    .replace(HEX_RE, '[hex]');
}

// Нормализация fingerprint: регистр, числа, hex, пути, кавычки.
function normalizeFingerprint(raw) {
  return scrub(raw)
    .toLowerCase()
    .replace(/[a-z]:\\[^\s'"]+/g, '[path]')
    .replace(/\/(?:[\w.-]+\/)+[\w.-]*/g, '[path]')
    .replace(/\d+(?:[.,]\d+)?/g, '#')
    .replace(/['"`«»]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

function clusterReports(reports) {
  const clusters = new Map();
  for (const r of Array.isArray(reports) ? reports : []) {
    if (!r || typeof r !== 'object') continue;
    const base = r.fingerprint || r.title || r.message || '';
    const key = normalizeFingerprint(base);
    if (!key) continue;
    const count =
      typeof r.count === 'number' && Number.isFinite(r.count) && r.count > 0
        ? Math.floor(r.count)
        : 1;
    const cur = clusters.get(key) || {
      key,
      title: scrub(r.title || r.message || key).slice(0, 140),
      count: 0,
      versions: new Set(),
      sample: scrub(r.message || '').slice(0, 300),
    };
    cur.count += count;
    if (typeof r.version === 'string' && r.version) cur.versions.add(r.version);
    clusters.set(key, cur);
  }
  return [...clusters.values()].sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

function renderPackage(cluster, index) {
  const versions = [...cluster.versions].sort().join(', ') || '—';
  return [
    `## Пакет триажа ${index + 1}: ${cluster.title}`,
    `- Кластер: \`${cluster.key}\``,
    `- Отчётов: ${cluster.count}; версии: ${versions}`,
    cluster.sample ? `- Пример (scrub): ${cluster.sample}` : '- Пример: —',
    '- Критерий: proof ниже красный до фикса, зелёный дважды после; PASS-защиты целы.',
    '',
    '```js',
    '// test-triage-proof.cjs — скелет теста-доказательства (заполнить входом кластера)',
    "'use strict';",
    "const test = require('node:test');",
    "const assert = require('node:assert/strict');",
    `test('триаж: ${cluster.key.replace(/'/g, '')}', () => {`,
    '  // TODO: воспроизвести дефект на свежем store с дефолтами,',
    '  // assert.equal(факт, ожидание); невозможное — «—», не выдумка.',
    "  assert.ok(true, 'заменить реальным воспроизведением до закрытия пакета');",
    '});',
    '```',
    '',
  ].join('\n');
}

function renderPackages(reports, minCount) {
  const min = typeof minCount === 'number' && minCount > 0 ? minCount : 1;
  const clusters = clusterReports(reports).filter((c) => c.count >= min);
  if (!clusters.length) return 'Кластеров нет: автоотчётов для триажа не поступило.\n';
  return clusters.map(renderPackage).join('\n');
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith('--'));
  const minIdx = args.indexOf('--min-count');
  const minCount = minIdx >= 0 ? Number(args[minIdx + 1]) : 1;
  if (!file) {
    console.error('usage: node tools/triage-package.cjs reports.json [--min-count N]');
    process.exit(2);
  }
  let reports;
  try {
    reports = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    console.error(`triage-package: вход не читается: ${e.message}`);
    process.exit(2);
  }
  if (!Array.isArray(reports)) {
    console.error('triage-package: ожидается JSON-массив отчётов');
    process.exit(2);
  }
  process.stdout.write(renderPackages(reports, minCount));
}

module.exports = { scrub, normalizeFingerprint, clusterReports, renderPackages };
