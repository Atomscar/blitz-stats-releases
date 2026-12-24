'use strict';
/* Монотонность подписанной остановки канала (P2 контроля качества
 * 22 Dec 2026 02:49 CET): клиент запоминает последнюю подписанную
 * пару «версия + releaseDate + процент» на каждый канальный файл;
 * устаревшая разрешающая пара той же версии после остановки
 * отклоняется честным текстом, более новая подписанная пара после
 * остановки снова разрешает, остановка 2.3.1 не блокирует 2.3.2.
 * Проводка — единый гейт verifyChannelSignature в main обоих
 * деревьев (проверка, ручная проверка, зеркало, portable,
 * скачанное и загрузка идут через него). Seeded-структура. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const SRC = path.join(__dirname, '..');
const M = require(path.join(SRC, 'ota-monotonic232.js'));

const yml = (version, date, pct) =>
  'version: ' +
  version +
  '\n' +
  'files:\n  - url: https://example.invalid/Setup-' +
  version +
  '.exe\n' +
  (pct === null ? '' : 'stagingPercentage: ' + pct + '\n') +
  'releaseDate: ' +
  date +
  '\n';
const staging = (pct) => (pct === null ? { kind: 'absent' } : { kind: 'valid', pct });
const pair = (version, date, pct) => M.signedChannelPair(yml(version, date, pct), staging(pct));

test('пара из подписанного yml: версия, дата, процент; absent = 100', () => {
  const p = pair('2.3.1', '2026-12-22T00:50:24.883Z', 0);
  assert.equal(p.version, '2.3.1');
  assert.equal(p.releaseDateMs, Date.parse('2026-12-22T00:50:24.883Z'));
  assert.equal(p.pct, 0);
  assert.equal(pair('2.3.2', '2026-12-22T03:40:23.000Z', null).pct, 100);
  // Дубль ключа и битая дата не изобретаются.
  assert.equal(M.signedChannelPair('version: 2.3.1\nversion: 2.3.2\n', staging(0)).version, null);
  assert.equal(pair('2.3.1', 'не-дата', 0).releaseDateMs, null);
});

test('критерий QC: остановка, затем устаревшая разрешающая пара — отказ', () => {
  const stop = pair('2.3.1', '2026-12-22T00:50:24.883Z', 0);
  const first = M.decideChannelMonotonic(null, stop);
  assert.equal(first.ok, true);
  assert.deepEqual(first.remember, stop);
  // Согласованно устаревшая пара из кэша: та же версия, дата раньше, pct 100.
  const stale = pair('2.3.1', '2026-12-21T10:52:54.327Z', 100);
  const verdict = M.decideChannelMonotonic(first.remember, stale);
  assert.equal(verdict.ok, false, 'устаревшая разрешающая пара прошла после остановки');
  assert.equal(verdict.remember, null, 'отказ откатил запомненную остановку');
  assert.match(verdict.message, /устаревшую подписанную копию/);
  assert.match(verdict.message, /2\.3\.1/);
});

test('более новая подписанная пара после остановки снова разрешает', () => {
  const stop = pair('2.3.1', '2026-12-22T00:50:24.883Z', 0);
  const republished = pair('2.3.1', '2026-12-23T09:00:00.000Z', 100);
  const verdict = M.decideChannelMonotonic(stop, republished);
  assert.equal(verdict.ok, true);
  assert.deepEqual(verdict.remember, republished);
});

test('остановка 2.3.1 не блокирует исправленную 2.3.2', () => {
  const stop = pair('2.3.1', '2026-12-22T00:50:24.883Z', 0);
  const fixed = pair('2.3.2', '2026-12-22T03:40:23.000Z', null);
  const verdict = M.decideChannelMonotonic(stop, fixed);
  assert.equal(verdict.ok, true);
  assert.equal(verdict.remember.version, '2.3.2');
});

test('та же дата: процент только вниз; снятие остановки той же датой — отказ', () => {
  const ramp = pair('2.3.2', '2026-12-22T03:40:23.000Z', 50);
  const stopSameDate = pair('2.3.2', '2026-12-22T03:40:23.000Z', 0);
  assert.equal(M.decideChannelMonotonic(ramp, stopSameDate).ok, true, 'остановка не принята');
  assert.equal(
    M.decideChannelMonotonic(stopSameDate, ramp).ok,
    false,
    'снятие остановки той же датой прошло',
  );
  assert.equal(M.decideChannelMonotonic(ramp, ramp).ok, true, 'та же пара отклонена');
});

test('старшая версия и мусор: отказ поименно, запомненное не трогается', () => {
  const seen = pair('2.3.2', '2026-12-22T03:40:23.000Z', 100);
  const older = pair('2.3.1', '2026-12-23T09:00:00.000Z', 100);
  assert.equal(M.decideChannelMonotonic(seen, older).ok, false);
  assert.equal(
    M.decideChannelMonotonic(seen, { version: null, releaseDateMs: null, pct: 100 }).ok,
    false,
  );
  assert.equal(
    M.decideChannelMonotonic('мусор', seen).ok,
    true,
    'битое запомненное роняет решение',
  );
  assert.equal(M.sanitizeSeenChannelPair({ version: '2.3.2', pct: 101 }), null);
});

test('P3 QC 15:17: несуществующая дата — null поименно, без сдвига вперёд', () => {
  for (const bad of [
    '2026-02-30T00:00:00Z', // 30 февраля -> раньше 2 марта
    '2026-04-31T00:00:00Z', // 31 апреля -> раньше 1 мая
    '2026-02-29T00:00:00Z', // 2026 не високосный
    '2026-12-22T24:00:00Z', // час 24 -> раньше полночь следующего дня
    '2026-12-22T23:60:00Z',
    '2026-12-22T23:59:60Z', // високосная секунда не изобретается
    '2026-13-01T00:00:00Z',
    '2026-12-22T00:00:00+24:00',
    '2026-12-22T00:00:00+02:60',
  ]) {
    assert.equal(pair('2.3.2', bad, 100).releaseDateMs, null, bad + ' сдвинулась вперёд');
    assert.equal(M.strictChannelDateMs(bad), null, bad);
  }
  // Настоящие даты не пострадали: високосный день, смещение, дробь.
  assert.equal(pair('2.3.2', '2024-02-29T00:00:00Z', 100).releaseDateMs, Date.UTC(2024, 1, 29));
  assert.equal(
    M.strictChannelDateMs('2026-12-22T02:00:00+02:00'),
    Date.parse('2026-12-22T00:00:00Z'),
  );
  assert.equal(
    M.strictChannelDateMs('2026-12-22T00:00:00.883Z'),
    Date.parse('2026-12-22T00:00:00.883Z'),
  );
  // Паритет автономной копии sign/verify (yaml-key230.cjs) с каноном.
  const { strictChannelDateMs: toolStrict } = require('./yaml-key230.cjs');
  for (const d of [
    '2026-02-30T00:00:00Z',
    '2026-04-31T00:00:00Z',
    '2026-12-22T24:00:00Z',
    '2024-02-29T00:00:00Z',
    '2026-12-22T02:00:00+02:00',
    'не-дата',
  ]) {
    assert.equal(toolStrict(d), M.strictChannelDateMs(d), 'паритет sign/verify: ' + d);
  }
});

test('P3 QC 15:17: проба остановки — несуществующая дата остановку не снимает', () => {
  const stop = pair('2.3.2', '2026-02-28T00:00:00Z', 0);
  // Та же версия, процент 100, дата не существует: судит процент — отказ.
  for (const bad of ['2026-02-30T00:00:00Z', '2026-04-31T00:00:00Z', '2026-02-28T24:00:00Z']) {
    const verdict = M.decideChannelMonotonic(stop, pair('2.3.2', bad, 100));
    assert.equal(verdict.ok, false, bad + ' сняла остановку сдвигом даты');
    assert.equal(verdict.reason, 'stale-pct', bad);
    assert.equal(verdict.remember, null, bad + ' откатила запомненную остановку');
  }
  // Настоящая более новая дата снятие остановки по-прежнему разрешает.
  const genuine = M.decideChannelMonotonic(stop, pair('2.3.2', '2026-03-01T00:00:00Z', 100));
  assert.equal(genuine.ok, true, 'настоящая новая дата отклонена');
  assert.equal(genuine.reason, 'newer-release-date');
});

test('P3 QC 15:17: seeded-мутация возврата сдвига красная на пробе остановки', () => {
  const src = fs.readFileSync(path.join(SRC, 'ota-monotonic232.js'), 'utf8');
  // Мутация: убрать сверку месяца и дня — 30 февраля снова в март.
  const mutated = src
    .replace('probe.getUTCMonth() !== month - 1', 'false')
    .replace('probe.getUTCDate() !== day', 'false');
  assert.notEqual(mutated, src, 'мутация не применилась — детектор слеп');
  const mod = { exports: {} };
  const load = new Function('module', 'exports', 'require', mutated);
  load(mod, mod.exports, (id) => require(path.join(SRC, id)));
  const Mut = mod.exports;
  const stop = Mut.signedChannelPair(yml('2.3.2', '2026-02-28T00:00:00Z', 0), staging(0));
  const verdict = Mut.decideChannelMonotonic(
    stop,
    Mut.signedChannelPair(yml('2.3.2', '2026-02-30T00:00:00Z', 100), staging(100)),
  );
  // Мутант разрешает снятие остановки — значит проба выше его ловит.
  assert.equal(verdict.ok, true, 'мутация сдвига не воспроизвелась — детектор нечувствителен');
  assert.equal(verdict.reason, 'newer-release-date');
});

test('P3 QC 17:05: комментарий и якорь YAML в версии и дате — валидный документ разрешён', () => {
  const O = require(path.join(SRC, 'ota-max230.js'));
  const doc =
    'version: 2.3.3 # аварийная публикация\n' +
    'stagingPercentage: 100 # всем\n' +
    'releaseDate: 2026-12-22T10:00:00.000Z # дата выпуска\n';
  const staging = O.stagingFromYmlText(doc);
  assert.equal(staging.kind, 'valid');
  assert.equal(staging.pct, 100);
  const p = M.signedChannelPair(doc, staging);
  assert.equal(p.version, '2.3.3', 'хвост комментария попал в версию пары');
  assert.equal(
    p.releaseDateMs,
    Date.parse('2026-12-22T10:00:00.000Z'),
    'дата с комментарием потеряна',
  );
  assert.equal(M.decideChannelMonotonic(null, p).ok, true);
  // Якорь перед версией и датой — та же валидная форма.
  const anchored =
    'version: &v 2.3.3\nstagingPercentage: 100\nreleaseDate: &d 2026-12-22T10:00:00.000Z\n';
  const pa = M.signedChannelPair(anchored, O.stagingFromYmlText(anchored));
  assert.equal(pa.version, '2.3.3', 'якорь попал в версию пары');
  assert.equal(pa.releaseDateMs, Date.parse('2026-12-22T10:00:00.000Z'));
  assert.equal(M.decideChannelMonotonic(null, pa).ok, true);
  // Легитимное снятие остановки той же версии более новой датой
  // с комментариями судится по дате, а не только по проценту.
  const stop = pair('2.3.3', '2026-12-22T10:00:00.000Z', 0);
  const liftDoc =
    'version: 2.3.3 # та же версия\nstagingPercentage: 100 # сняли остановку\n' +
    'releaseDate: 2026-12-23T10:00:00.000Z # новая дата\n';
  const lift = M.signedChannelPair(liftDoc, O.stagingFromYmlText(liftDoc));
  const verdict = M.decideChannelMonotonic(stop, lift);
  assert.equal(verdict.ok, true, 'снятие остановки датой с комментарием отклонено');
  assert.equal(verdict.reason, 'newer-release-date');
});

test('P3 QC 17:05: одна грамматика — все формы основного разбора читает и пара поименно', () => {
  const O = require(path.join(SRC, 'ota-max230.js'));
  const D = '2026-12-22T10:00:00.000Z';
  const forms = [
    ['plain', 'version: 2.3.3', 'releaseDate: ' + D, 'stagingPercentage: 100'],
    ['comment', 'version: 2.3.3 # c', 'releaseDate: ' + D + ' # c', 'stagingPercentage: 100 # c'],
    ['anchor', 'version: &v 2.3.3', 'releaseDate: &d ' + D, 'stagingPercentage: &s 100'],
    ['tag-str', 'version: !!str 2.3.3', 'releaseDate: !!str ' + D, 'stagingPercentage: !!int 100'],
    [
      'anchor+tag',
      'version: &v !!str 2.3.3',
      'releaseDate: !!str &d ' + D,
      'stagingPercentage: &s !!int 100',
    ],
    ['quoted', 'version: "2.3.3"', 'releaseDate: "' + D + '"', 'stagingPercentage: "100"'],
    ['quoted-key', '"version": 2.3.3', '"releaseDate": ' + D, '"stagingPercentage": 100'],
    ['sq-key', "'version': 2.3.3", "'releaseDate': " + D, "'stagingPercentage': 100"],
    [
      'escape-key',
      '"vers\\u0069on": 2.3.3',
      '"releaseDat\\u0065": ' + D,
      '"stagingPercentag\\u0065": 100',
    ],
    ['key-anchor', '&k version: 2.3.3', '&k2 releaseDate: ' + D, '&k3 stagingPercentage: 100'],
    ['key-tag', '!!str version: 2.3.3', '!!str releaseDate: ' + D, '!!str stagingPercentage: 100'],
    ['explicit', '? version\n: 2.3.3', '? releaseDate\n: ' + D, '? stagingPercentage\n: 100'],
    ['explicit-inline', '? version : 2.3.3', '? releaseDate : ' + D, '? stagingPercentage : 100'],
    [
      'alias',
      'x: &v 2.3.3\nversion: *v',
      'y: &d ' + D + '\nreleaseDate: *d',
      'z: &s 100\nstagingPercentage: *s',
    ],
    [
      'block-scalar',
      'version: >-\n  2.3.3',
      'releaseDate: >-\n  ' + D,
      'stagingPercentage: >-\n  100',
    ],
    ['next-line', 'version:\n  2.3.3', 'releaseDate:\n  ' + D, 'stagingPercentage:\n  100'],
    [
      'comment-then-next',
      'version: # c\n  2.3.3',
      'releaseDate: # c\n  ' + D,
      'stagingPercentage: # c\n  100',
    ],
    ['flow-doc', '{version: 2.3.3, releaseDate: ' + D + ', stagingPercentage: 100}', '', ''],
    [
      'merge',
      'base: &b\n  version: 2.3.3\n  releaseDate: ' + D + '\n  stagingPercentage: 100\n<<: *b',
      '',
      '',
    ],
    ['indented', '  version: 2.3.3', '  releaseDate: ' + D, '  stagingPercentage: 100'],
    ['doc-marker', '---\nversion: 2.3.3', 'releaseDate: ' + D, 'stagingPercentage: 100'],
  ];
  for (const [name, v, d, s] of forms) {
    const doc = [v, d, s].filter(Boolean).join('\n') + '\n';
    const staging = O.stagingFromYmlText(doc);
    assert.equal(staging.kind, 'valid', name + ': основной разбор отклонил форму');
    assert.equal(staging.pct, 100, name + ': процент основного разбора');
    const p = M.signedChannelPair(doc, staging);
    assert.equal(p.version, '2.3.3', name + ': версия пары разошлась с основным разбором');
    assert.equal(p.releaseDateMs, Date.parse(D), name + ': дата пары потеряна');
    assert.equal(M.decideChannelMonotonic(null, p).ok, true, name + ': решение блокирует');
  }
});

test('P3 QC 17:05: дубли, чужой тег и битая дата с комментарием по-прежнему отказ', () => {
  const O = require(path.join(SRC, 'ota-max230.js'));
  const D = '2026-12-22T10:00:00.000Z';
  const pairOf = (doc) => M.signedChannelPair(doc, O.stagingFromYmlText(doc));
  // Дубль plain+quoted и дубль с комментариями версию не изобретают.
  assert.equal(
    pairOf('version: 2.3.3\n"version": 2.3.4\nstagingPercentage: 100\nreleaseDate: ' + D + '\n')
      .version,
    null,
  );
  assert.equal(
    pairOf('version: 2.3.3 # a\nversion: 2.3.3 # b\nstagingPercentage: 100\n').version,
    null,
  );
  // Неизвестный alias, пустая версия, чужой тег, только вложенная версия.
  assert.equal(pairOf('version: *nope\nstagingPercentage: 100\n').version, null);
  assert.equal(pairOf('version:\nstagingPercentage: 100\n').version, null);
  assert.equal(pairOf('version: !!int 2.3.3\nstagingPercentage: 100\n').version, null);
  assert.equal(pairOf('version: !foo 2.3.3\nstagingPercentage: 100\n').version, null);
  assert.equal(
    pairOf('files:\n  - version: 2.3.3\nstagingPercentage: 100\nreleaseDate: ' + D + '\n').version,
    null,
  );
  // Битый документ (таб, второй документ) пару не доверяет.
  assert.equal(pairOf('\tversion: 2.3.3\nstagingPercentage: 100\n').version, null);
  assert.equal(
    pairOf('version: 2.3.3\nstagingPercentage: 100\n---\nversion: 9.9.9\n').version,
    null,
  );
  // Несуществующая дата с комментарием остановку не снимает.
  const stop = pair('2.3.3', '2026-02-28T00:00:00Z', 0);
  const badLift = pairOf(
    'version: 2.3.3 # та же\nstagingPercentage: 100\nreleaseDate: 2026-02-30T00:00:00Z # комм\n',
  );
  assert.equal(badLift.releaseDateMs, null);
  assert.equal(M.decideChannelMonotonic(stop, badLift).ok, false);
  // Проводка: пара строится общим разбором, узкого regex в модуле нет.
  const monoSrc = fs.readFileSync(path.join(SRC, 'ota-monotonic232.js'), 'utf8');
  assert.match(monoSrc, /channelTopScalar232\(text, key\)/, 'пара не на общей грамматике');
  assert.doesNotMatch(monoSrc, /topScalar/, 'узкий regex пары остался');
});

test('P3 QC 17:05: seeded-мутации комментария и якоря красные на пробах выше', () => {
  const src = fs.readFileSync(path.join(SRC, 'ota-max230.js'), 'utf8');
  const load = (code) => {
    const mod = { exports: {} };
    new Function('module', 'exports', 'require', code)(mod, mod.exports, (id) =>
      id.startsWith('.') ? require(path.join(SRC, id)) : require(id),
    );
    return mod.exports;
  };
  // Мутация 1: комментарий вне кавычек не режется — хвост в версии.
  const noComment = src.replace(
    "ch === '#' && !inSingle && !inDouble && i > 0 && /\\s/.test(value[i - 1])",
    'false',
  );
  assert.notEqual(noComment, src, 'мутация комментария не применилась — детектор слеп');
  const MutC = load(noComment);
  const tail = MutC.decodeChannelStringScalar232(
    MutC.channelTopScalar232('version: 2.3.3 # комм\n', 'version').value,
  );
  assert.notEqual(tail, '2.3.3', 'мутация комментария не воспроизвелась');
  // Мутация 2: префиксы скаляра не снимаются — якорь в версии.
  const noPrefix = src.replace('for (let i = 0; i < 3; i++) {', 'for (let i = 0; i < 0; i++) {');
  assert.notEqual(noPrefix, src, 'мутация якоря не применилась — детектор слеп');
  const MutP = load(noPrefix);
  assert.notEqual(
    MutP.decodeChannelStringScalar232('&v 2.3.3'),
    '2.3.3',
    'мутация якоря не воспроизвелась',
  );
});

function checkMainWiring(main, label) {
  assert.match(main, /lazyRequire\('\.\/ota-monotonic232\.js'\)/, label + ': модуль не подключён');
  assert.match(main, /channelSeen232/, label + ': памяти пары в store нет');
  const gate = main.slice(main.indexOf('async function verifyChannelSignature()'));
  const gateBody = gate.slice(0, gate.indexOf('\n}\n'));
  assert.match(
    gateBody,
    /signedChannelPair\(yml, staging\)/,
    label + ': пара не строится из подписанного yml',
  );
  assert.match(
    gateBody,
    /decideChannelMonotonic\(/,
    label + ': решение монотонности не вызывается в гейте',
  );
  // Запоминание — до возврата rollout-stop, иначе остановка не запомнится.
  const decideAt = gateBody.indexOf('decideChannelMonotonic(');
  const stopAt = gateBody.indexOf("reason: 'rollout-stop'");
  assert.ok(
    decideAt >= 0 && stopAt > decideAt,
    label + ': монотонность после rollout-stop, остановка не запомнится',
  );
  assert.match(gateBody, /stale-channel/, label + ': отказ устаревшего канала не назван');
}

test('проводка main: единый гейт подписи, память в store, оба дерева', () => {
  checkMainWiring(fs.readFileSync(path.join(SRC, 'main.js'), 'utf8'), 'зеркало');
  const desktopMain = path.join(
    SRC,
    '..',
    '..',
    '..',
    'blitz-stats-exe-v2',
    'src-build',
    'main.js',
  );
  if (fs.existsSync(desktopMain)) checkMainWiring(fs.readFileSync(desktopMain, 'utf8'), 'desktop');
  // Упаковка: модуль во всех списках обоих деревьев.
  for (const rel of ['package.json', 'asar-ordering.txt']) {
    assert.match(
      fs.readFileSync(path.join(SRC, rel), 'utf8'),
      /ota-monotonic232\.js/,
      rel + ': модуля нет в упаковке',
    );
  }
});

/* P3 контроля качества 24 Dec 2026 05:34 CET: клиент монотонности
 * не ограничивал дату выпуска из будущего — запомненная пара с
 * датой на год вперёд блокировала даже остановку той же версии
 * настоящей датой; бездатная пара того же процента затирала
 * запомненную дату, и старая датированная пара снова принималась.
 * Ремонт: та же граница в сутки, что у подписи и верификатора,
 * на всех входах (входящая пара, решение, запомненная пара из
 * store), запомненная дата бездатной парой не затирается. Все
 * канальные файлы (latest.yml, beta.yml, заглушки платформ) идут
 * через единый гейт verifyChannelSignature в main, поэтому ремонт
 * модуля покрывает каждый путь чтения канала. */
const NOW_Q = Date.parse('2026-12-24T05:34:00.000Z');
const pairQ = (version, date, pct) =>
  M.signedChannelPair(yml(version, date, pct), staging(pct), NOW_Q);
const datelessQ = (version, pct) =>
  M.signedChannelPair(
    'version: ' + version + '\nstagingPercentage: ' + pct + '\n',
    staging(pct),
    NOW_Q,
  );

test('P3 QC 05:34: дата на год вперёд неназванная, остановка настоящей датой принимается', () => {
  const future = pairQ('2.3.3', '2027-12-22T00:00:00.000Z', 100);
  assert.equal(future.releaseDateMs, null, 'будущая дата названа в паре');
  const first = M.decideChannelMonotonic(null, future, NOW_Q);
  assert.equal(first.ok, true);
  assert.equal(first.remember.releaseDateMs, null, 'будущая дата запомнилась');
  // Законная остановка той же версии настоящей датой — принимается.
  const stop = M.decideChannelMonotonic(
    first.remember,
    pairQ('2.3.3', '2026-12-24T04:00:00.000Z', 0),
    NOW_Q,
  );
  assert.equal(stop.ok, true, 'остановка после будущей пары отклонена');
  assert.equal(stop.remember.pct, 0);
  // И повторная публикация той же версии настоящей датой — тоже.
  const republished = M.decideChannelMonotonic(
    first.remember,
    pairQ('2.3.3', '2026-12-24T04:00:00.000Z', 100),
    NOW_Q,
  );
  assert.equal(republished.ok, true, 'повторная публикация после будущей пары отклонена');
  // Будущая остановка процентом по-прежнему останавливает.
  const futureStop = M.decideChannelMonotonic(
    null,
    pairQ('2.3.3', '2027-12-22T00:00:00.000Z', 0),
    NOW_Q,
  );
  assert.equal(futureStop.remember.pct, 0);
  assert.equal(
    M.decideChannelMonotonic(
      futureStop.remember,
      pairQ('2.3.3', '2026-12-24T04:00:00.000Z', 100),
      NOW_Q,
    ).ok,
    false,
    'снятие будущей остановки настоящей датой прошло по проценту',
  );
});

test('P3 QC 05:34: граница ровно сутки, как у подписи и верификатора', () => {
  assert.equal(M.CHANNEL_FUTURE_DATE_TOLERANCE_MS, 24 * 60 * 60 * 1000);
  const atBound = new Date(NOW_Q + M.CHANNEL_FUTURE_DATE_TOLERANCE_MS).toISOString();
  const pastBound = new Date(NOW_Q + M.CHANNEL_FUTURE_DATE_TOLERANCE_MS + 1).toISOString();
  assert.equal(pairQ('2.3.3', atBound, 100).releaseDateMs, NOW_Q + 86400000);
  assert.equal(pairQ('2.3.3', pastBound, 100).releaseDateMs, null);
  // Паритет границы с инструментом подписи и верификатором поименно.
  for (const rel of ['sign-latest-yml.js', 'verify-release-channel.js']) {
    const src = fs.readFileSync(path.join(__dirname, rel), 'utf8');
    assert.match(src, /24 \*\s*\n?\s*60 \*\s*\n?\s*60 \*\s*\n?\s*1000|24 \* 60 \* 60 \* 1000/, rel);
  }
});

test('P3 QC 05:34: отравленная будущая дата в store лечится при чтении', () => {
  const poisoned = {
    version: '2.3.3',
    releaseDateMs: Date.parse('2027-12-22T00:00:00.000Z'),
    pct: 100,
  };
  const healed = M.sanitizeSeenChannelPair(poisoned, NOW_Q);
  assert.equal(healed.releaseDateMs, null, 'будущая дата store не вылечена');
  assert.equal(healed.version, '2.3.3');
  assert.equal(healed.pct, 100);
  const stop = M.decideChannelMonotonic(
    poisoned,
    pairQ('2.3.3', '2026-12-24T04:00:00.000Z', 0),
    NOW_Q,
  );
  assert.equal(stop.ok, true, 'остановка после отравленного store отклонена');
  // Отравленная остановка процентом не снимается настоящей датой.
  const poisonedStop = { ...poisoned, pct: 0 };
  assert.equal(
    M.decideChannelMonotonic(poisonedStop, pairQ('2.3.3', '2026-12-24T04:00:00.000Z', 100), NOW_Q)
      .ok,
    false,
  );
  // Прямой вызов решения минуя signedChannelPair — та же граница.
  const direct = M.decideChannelMonotonic(
    null,
    { version: '2.3.3', releaseDateMs: poisoned.releaseDateMs, pct: 100 },
    NOW_Q,
  );
  assert.equal(direct.remember.releaseDateMs, null, 'прямой вызов запомнил будущую дату');
});

test('P3 QC 05:34: бездатная пара не затирает запомненную дату', () => {
  const dated = pairQ('2.3.3', '2026-12-22T00:00:00.000Z', 100);
  const nodate = M.decideChannelMonotonic(dated, datelessQ('2.3.3', 100), NOW_Q);
  assert.equal(nodate.ok, true);
  assert.equal(
    nodate.remember.releaseDateMs,
    dated.releaseDateMs,
    'бездатная пара того же процента стёрла дату',
  );
  // Старая датированная пара после бездатного чтения — отказ.
  const old = M.decideChannelMonotonic(
    nodate.remember,
    pairQ('2.3.3', '2026-12-21T00:00:00.000Z', 100),
    NOW_Q,
  );
  assert.equal(old.ok, false, 'старая датированная пара принята после бездатной');
  assert.equal(old.reason, 'stale-release-date');
  // Бездатная остановка дату тоже сохраняет, снятие старой датой — отказ.
  const nodateStop = M.decideChannelMonotonic(dated, datelessQ('2.3.3', 0), NOW_Q);
  assert.equal(nodateStop.remember.releaseDateMs, dated.releaseDateMs);
  assert.equal(nodateStop.remember.pct, 0);
  assert.equal(
    M.decideChannelMonotonic(
      nodateStop.remember,
      pairQ('2.3.3', '2026-12-21T00:00:00.000Z', 100),
      NOW_Q,
    ).ok,
    false,
  );
  // Будущая дата поверх датированной пары дату не отравляет и не стирает.
  const futureOver = M.decideChannelMonotonic(
    dated,
    pairQ('2.3.3', '2027-12-22T00:00:00.000Z', 100),
    NOW_Q,
  );
  assert.equal(futureOver.ok, true);
  assert.equal(futureOver.remember.releaseDateMs, dated.releaseDateMs);
});

test('P3 QC 05:34: seeded-мутации границы и сохранения даты красные', () => {
  const src = fs.readFileSync(path.join(SRC, 'ota-monotonic232.js'), 'utf8');
  const load = (code) => {
    const mod = { exports: {} };
    new Function('module', 'exports', 'require', code)(mod, mod.exports, (id) =>
      require(path.join(SRC, id)),
    );
    return mod.exports;
  };
  // Мутация 1: граница будущей даты снята — мутант запоминает год
  // вперёд и блокирует остановку, значит пробы выше его ловят.
  const noBound = src.replace(
    'return ms > now + CHANNEL_FUTURE_DATE_TOLERANCE_MS ? null : ms;',
    'return ms;',
  );
  assert.notEqual(noBound, src, 'мутация границы не применилась — детектор слеп');
  const MutB = load(noBound);
  const mutFirst = MutB.decideChannelMonotonic(
    null,
    MutB.signedChannelPair(yml('2.3.3', '2027-12-22T00:00:00.000Z', 100), staging(100), NOW_Q),
    NOW_Q,
  );
  assert.notEqual(mutFirst.remember.releaseDateMs, null, 'мутация границы не воспроизвелась');
  assert.equal(
    MutB.decideChannelMonotonic(
      mutFirst.remember,
      MutB.signedChannelPair(yml('2.3.3', '2026-12-24T04:00:00.000Z', 0), staging(0), NOW_Q),
      NOW_Q,
    ).ok,
    false,
    'мутант без границы не блокирует остановку — проба нечувствительна',
  );
  // Мутация 2: сохранение даты снято — мутант стирает дату
  // бездатной парой и принимает старую датированную.
  const noKeep = src.replace(
    'clean.releaseDateMs === null && seen.releaseDateMs !== null',
    'false',
  );
  assert.notEqual(noKeep, src, 'мутация сохранения даты не применилась — детектор слеп');
  const MutK = load(noKeep);
  const mutDated = MutK.signedChannelPair(
    yml('2.3.3', '2026-12-22T00:00:00.000Z', 100),
    staging(100),
    NOW_Q,
  );
  const mutNodate = MutK.decideChannelMonotonic(
    mutDated,
    MutK.signedChannelPair('version: 2.3.3\nstagingPercentage: 100\n', staging(100), NOW_Q),
    NOW_Q,
  );
  assert.equal(mutNodate.remember.releaseDateMs, null, 'мутация сохранения не воспроизвелась');
  assert.equal(
    MutK.decideChannelMonotonic(
      mutNodate.remember,
      MutK.signedChannelPair(yml('2.3.3', '2026-12-21T00:00:00.000Z', 100), staging(100), NOW_Q),
      NOW_Q,
    ).ok,
    true,
    'мутант без сохранения не принимает старую пару — проба нечувствительна',
  );
});
