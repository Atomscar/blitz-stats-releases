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

function cmpVersion(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}

function check(c, readme, flagsChannel) {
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
  // молчал). Версия дерева и версия канала — разные факты: 23 Dec 2026
  // дерево поднято до 2.3.4 до открытия канала, и прежняя проверка
  // «канал равен дереву» требовала бы врать про канал. Канал назван
  // поименно, не новее дерева; пока канал отстаёт, строка честно
  // называет подготовку дерева и «канал пока»; ожидание Microsoft
  // привязано к версии канала, а не дерева. Где рядом лежит
  // flags.json канала (зеркало), версия канала сверяется с ним.
  const status = readme.split('\n').find((l) => l.startsWith('Статус на ')) ?? '';
  const channelMatch = status.match(/канал обновлений раздаёт (\d+\.\d+\.\d+) с(?:о)? (\d{1,3})%/); // П23VH234 доля числом, staged честен
  assert.ok(channelMatch, `README статусная строка не называет канал поименно: ${status}`);
  const channel = channelMatch[1];
  assert.ok(
    cmpVersion(channel, want) <= 0,
    `README канал ${channel} новее дерева ${want}: статусная строка врёт про канал`,
  );
  if (flagsChannel !== undefined) {
    assert.equal(
      channel,
      flagsChannel,
      `README канал ${channel} не равен каналу flags.json ${flagsChannel}`,
    );
  }
  if (channel !== want) {
    assert.ok(
      status.includes(`дерево ${want} готовится`) && status.includes('канал пока'),
      `README статусная строка не называет честно подготовку дерева ${want} при канале ${channel}: ${status}`,
    );
  }
  // П23VH234 (QC 23:49): закрытый список состояний Microsoft, не буква.
  assert.ok(
    status.includes(`результат Microsoft по Setup и Portable ${channel}`) &&
      /(в ожидании|чистый|без детекта|Pending|Malware)/.test(status),
    `README статусная строка не называет состояние Microsoft по файлам ${channel}: ${status}`,
  );
  return want;
}

test('все носители версии синхронны поименно', () => {
  const flagsFile = path.join(ROOT, 'flags.json');
  const flagsChannel = fs.existsSync(flagsFile)
    ? JSON.parse(read(flagsFile)).rollout?.version
    : undefined;
  check(carriers(ROOT, SRC), read(path.join(ROOT, 'README.md')), flagsChannel);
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
  const channel = readme.match(/канал обновлений раздаёт (\d+\.\d+\.\d+) со 100%/)?.[1];
  assert.ok(channel, 'seeded: статусная строка канала не найдена');
  const futureChannel = readme.replace(
    `канал обновлений раздаёт ${channel} со 100%`,
    'канал обновлений раздаёт 9.9.9 со 100%',
  );
  assert.throws(() => check(carriers(ROOT, SRC), futureChannel), /канал 9\.9\.9 новее дерева/);
  const noChannel = readme.replace(
    `канал обновлений раздаёт ${channel} со 100%`,
    'канал обновлений работает',
  );
  assert.throws(() => check(carriers(ROOT, SRC), noChannel), /не называет канал поименно/);
  assert.throws(() => check(carriers(ROOT, SRC), readme, '0.0.0'), /не равен каналу flags\.json/);
  if (channel !== want) {
    const dishonestPrep = readme.replace('канал пока', 'канал уже');
    assert.notEqual(dishonestPrep, readme, 'seeded: честная подготовка дерева не найдена');
    assert.throws(
      () => check(carriers(ROOT, SRC), dishonestPrep),
      /не называет честно подготовку дерева/,
    );
  }
  const staleMs = readme.replace(
    `результат Microsoft по Setup и Portable ${channel}`,
    'результат Microsoft по Setup и Portable 0.0.0',
  );
  assert.notEqual(staleMs, readme, 'seeded: статусная строка Microsoft не найдена');
  assert.throws(() => check(carriers(ROOT, SRC), staleMs), /состояние Microsoft/);
});
