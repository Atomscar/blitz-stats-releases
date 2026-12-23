// Детектор дрейфу носителей версии (контроль качества 21 Dec 2026 18:17 CET,
// ремонт 22 Dec 2026 01:52 CET): все носители версии дерева обязаны совпадать
// поименно. Отсутствующий носитель — поименный FAIL, а не ENOENT до сравнения
// (так детектор был красным 0 из 2 в дереве exe: корневого version.json не было,
// seeded-мутация падала не по дрейфу, синхронность и чувствительность не были
// доказаны).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const ROOT = path.join(SRC, '..');
const read = (p) => fs.readFileSync(p, 'utf8');

function jsonCarrier(file, pick) {
  if (!fs.existsSync(file)) return undefined;
  return pick(JSON.parse(read(file)));
}

function carriers(root, src) {
  const c = {
    'root package.json': jsonCarrier(path.join(root, 'package.json'), (d) => d.version),
    'src package.json': jsonCarrier(path.join(src, 'package.json'), (d) => d.version),
    'package-lock version': jsonCarrier(path.join(src, 'package-lock.json'), (d) => d.version),
    'package-lock packages[""]': jsonCarrier(
      path.join(src, 'package-lock.json'),
      (d) => d.packages?.['']?.version,
    ),
    'version.json': jsonCarrier(path.join(root, 'version.json'), (d) => d.version),
    'offline manifest': jsonCarrier(
      path.join(src, 'assets/offline/manifest.json'),
      (d) => d.version,
    ),
    'changelog first entry': jsonCarrier(path.join(src, 'changelog.json'), (d) =>
      Array.isArray(d) ? d[0]?.version : d.entries?.[0]?.version,
    ),
  };
  // Корневой lock есть в репозитории канала, но не в дереве exe-v2: если есть —
  // обязан совпадать (дрейф 2.3.0 при пакете 2.3.2 найден этим ремонтом).
  // Соседнее дерево сайта (контроль 09:34 CET 23 Dec 2026: lock сайта
  // нёс 2.3.2 при дереве 2.3.3, детектор только настольного дерева дрейф
  // не видел). Если дерево сайта рядом есть — его носители поименно в
  // том же сравнении; в самом дереве сайта тот же канон сторожит
  // tools/version-pin232.test.cjs, поэтому отсутствие соседа в CI
  // зеркала класс не прячет.
  const web = [
    path.join(root, '..', 'blitz-stats-web'),
    path.join(root, '..', '..', 'blitz-stats-web'),
  ].find((d) => fs.existsSync(path.join(d, 'package.json')));
  if (web) {
    c['web package.json'] = jsonCarrier(path.join(web, 'package.json'), (d) => d.version);
    c['web package-lock version'] = jsonCarrier(
      path.join(web, 'package-lock.json'),
      (d) => d.version,
    );
    c['web package-lock packages[""]'] = jsonCarrier(
      path.join(web, 'package-lock.json'),
      (d) => d.packages?.['']?.version,
    );
    c['web version.json'] = jsonCarrier(path.join(web, 'version.json'), (d) => d.version);
    c['web changelog first entry'] = jsonCarrier(path.join(web, 'changelog.json'), (d) =>
      Array.isArray(d) ? d[0]?.version : d.entries?.[0]?.version,
    );
  }
  const rootLock = path.join(root, 'package-lock.json');
  if (fs.existsSync(rootLock)) {
    c['root package-lock version'] = jsonCarrier(rootLock, (d) => d.version);
    c['root package-lock packages[""]'] = jsonCarrier(rootLock, (d) => d.packages?.['']?.version);
  }
  return c;
}

function check(c, readme) {
  const missing = Object.entries(c)
    .filter(([, v]) => v === undefined)
    .map(([name]) => name);
  assert.deepEqual(missing, [], `отсутствуют носители версии: ${missing.join(', ')}`);
  const want = c['src package.json'];
  for (const [name, v] of Object.entries(c)) {
    assert.equal(v, want, `дрейф носителя: ${name}=${v} != ${want}`);
  }
  assert.ok(
    readme.startsWith(`# Blitz Stats ${want} `),
    'README заголовок не совпадает с версией дерева',
  );
  assert.ok(
    !readme.includes('канал обновлений для пользователей пока\nна 2.2.9'),
    'README врёт про канал 2.2.9',
  );
  // Статусная строка сторожит факт канала (контроль качества 21:09 CET
  // 22 Dec 2026: строка называла канал 2.3.2 при живом 2.3.3, детектор
  // молчал). Строка обновляется при открытии канала поименно: версия
  // канала и привязка ожидания Microsoft — та же, что версия дерева.
  const status = readme.split('\n').find((l) => l.startsWith('Статус на ')) ?? '';
  assert.ok(
    status.includes(`канал обновлений раздаёт ${want} со 100%`),
    `README статусная строка не называет канал ${want}: ${status}`,
  );
  assert.ok(
    status.includes(`результат Microsoft по Setup и Portable ${want}`) &&
      status.includes('в ожидании'),
    `README статусная строка не называет ожидание Microsoft по файлам ${want}: ${status}`,
  );
  return want;
}

test('все носители версии синхронны поименно', () => {
  check(carriers(ROOT, SRC), read(path.join(ROOT, 'README.md')));
  // Честность журнала: неопубликованная запись без даты публикации,
  // дата 2.3.0 — факт релиза ночью 18–19 Dec 2026, не 12 Dec.
  const changelog = JSON.parse(read(path.join(SRC, 'changelog.json')));
  const first = changelog[0];
  if (first.unreleased === true) {
    assert.equal(first.date, '', 'неопубликованная версия не несёт дату публикации');
  }
  const v230 = changelog.find((e) => e.version === '2.3.0');
  assert.equal(v230?.date, '2026-12-19', 'дата 2.3.0 — ночь релиза 18–19 Dec 2026');
});

test('seeded-мутация: дрейф одного носителя красная именно по дрейфу', () => {
  const readme = read(path.join(ROOT, 'README.md'));
  const drifted = { ...carriers(ROOT, SRC), 'version.json': '2.3.0' };
  assert.throws(() => check(drifted, readme), /дрейф носителя: version\.json=2\.3\.0/);
  const webDrift = { ...carriers(ROOT, SRC), 'web package-lock version': '0.0.0' };
  assert.throws(() => check(webDrift, readme), /дрейф носителя: web package-lock version=0\.0\.0/);
  const missing = { ...carriers(ROOT, SRC), 'version.json': undefined };
  assert.throws(() => check(missing, readme), /отсутствуют носители версии: version\.json/);
  const badReadme = readme.replace(/^# Blitz Stats \S+/, '# Blitz Stats 2.3.0');
  assert.throws(() => check(carriers(ROOT, SRC), badReadme), /README заголовок/);
  const want = carriers(ROOT, SRC)['src package.json'];
  const staleChannel = readme.replace(
    `канал обновлений раздаёт ${want} со 100%`,
    'канал обновлений раздаёт 0.0.0 со 100%',
  );
  assert.notEqual(staleChannel, readme, 'seeded: статусная строка канала не найдена');
  assert.throws(
    () => check(carriers(ROOT, SRC), staleChannel),
    /статусная строка не называет канал/,
  );
  const staleMs = readme.replace(
    `результат Microsoft по Setup и Portable ${want}`,
    'результат Microsoft по Setup и Portable 0.0.0',
  );
  assert.notEqual(staleMs, readme, 'seeded: статусная строка Microsoft не найдена');
  assert.throws(() => check(carriers(ROOT, SRC), staleMs), /ожидание Microsoft/);
});
