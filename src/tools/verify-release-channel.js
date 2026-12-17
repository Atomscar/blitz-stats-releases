// verify-release-channel.js — проверка релиза ДО обновления OTA-канала.
//
// Назначение (план QA §5.2/5.4, урок 2.1.15): релиз уже опубликован на
// GitHub, а latest.yml ещё НЕ закоммичен в main. Этот скрипт проверяет,
// что канал, который мы собираемся опубликовать, действительно рабочий:
//   1) latest.yml: version == ожидаемой, files[0].url — ПОЛНЫЙ https URL
//      ассета релиза (https://github.com/Atomscar/blitz-stats-releases/
//      releases/download/v<V>/BlitzStats-Setup-<V>.exe), а НЕ относительное
//      имя файла (относительный URL резолвится против
//      raw.githubusercontent.com и даёт 404 — так сломалась OTA в 2.1.15);
//   2) files[].url открывается: HEAD-запрос возвращает 200 (следуя
//      редиректам GitHub на объектное хранилище);
//   3) скачанный по files[].url установщик совпадает по sha512 и размеру
//      с latest.yml (и files[0].sha512, и верхнеуровневый sha512).
// Если хоть одна проверка красная — скрипт падает (exit 1), канал НЕ
// обновляется, а релиз помечается pre-release (см. build-release.yml,
// job mark-prerelease).
//
// Использование:
//   node src/tools/verify-release-channel.js --latest-yml latest.yml --version 2.2.4
//   node src/tools/verify-release-channel.js --latest-yml latest.yml --version 2.2.4 \
//        --repo Atomscar/blitz-stats-releases
//
// Зависимостей нет (только встроенные node: fs/crypto/https). Секретов
// не требует: релиз к этому моменту уже опубликован, ассет публичный.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');

// CW18/CW29-230: неизвестные/дублирующиеся аргументы — ошибка usage,
// а не молча проигнорированная опечатка в CI.
const KNOWN_ARGS = [
  '--latest-yml',
  '--latest-sig',
  '--latest-linux-yml',
  '--latest-linux-sig',
  '--beta-yml',
  '--beta-sig',
  '--version',
  '--repo',
];
const argValues = new Map();
{
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (
      !KNOWN_ARGS.includes(argv[i]) ||
      argValues.has(argv[i]) ||
      argv[i + 1] === undefined ||
      argv[i + 1].startsWith('--')
    ) {
      console.error('ERROR: неизвестный/дублирующийся аргумент или флаг без значения: ' + argv[i]);
      process.exit(2);
    }
    argValues.set(argv[i], argv[i + 1]);
    i++;
  }
}
function arg(name) {
  return argValues.has(name) ? argValues.get(name) : null;
}
const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:alpha|beta|rc)\.(0|[1-9]\d*)))?$/;

const latestYmlPath = arg('--latest-yml');
const latestSigPath = arg('--latest-sig');
const latestLinuxYmlPath = arg('--latest-linux-yml');
const latestLinuxSigPath = arg('--latest-linux-sig');
const betaYmlPath = arg('--beta-yml');
const betaSigPath = arg('--beta-sig'); // ПDH0206D16-TN03 beta-пара проверяется до публикации
const version = arg('--version');
const repo = arg('--repo') || 'Atomscar/blitz-stats-releases';
// ПEF-TOPA-230 (№138): Linux-сборки нет — пара linux-аргументов
// необязательна (честно отключённый OTA на не-Windows), но если
// latest-linux.yml передан, он НЕ может быть копией Windows-канала
// с Setup.exe (раньше verify требовал именно байт-копию).
if (!latestYmlPath || !latestSigPath || !version) {
  console.error(
    'usage: node verify-release-channel.js --latest-yml <latest.yml> --latest-sig <latest.yml.sig> [--latest-linux-yml <latest-linux.yml> [--latest-linux-sig <latest-linux.yml.sig>]] [--beta-yml <beta.yml> --beta-sig <beta.yml.sig>] --version <X.Y.Z> [--repo <owner/repo>]',
  );
  process.exit(2);
}
if (
  !/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9_.-]+$/.test(repo) ||
  repo.endsWith('/.') ||
  repo.endsWith('/..')
) {
  // HE24-230: '../evil' не owner/name.
  console.error(`FAIL: repo '${repo}' — не owner/name`);
  process.exit(1);
}
{
  const vm = SEMVER_RE.exec(version);
  // П28LK28-LN01: pre-номер ≤65535, как установщик (IntOp-переполнение).
  if (
    !vm ||
    [vm[1], vm[2], vm[3]].some((n) => Number(n) > 65535) ||
    (vm[4] || '').split('.').some((id) => /^\d+$/.test(id) && Number(id) > 65535)
  ) {
    console.error(`ERROR: version '${version}' — не строгий semver X.Y.Z[-prerelease]`);
    process.exit(1);
  }
}

const installerName = `BlitzStats-Setup-${version}.exe`;
const expectedUrl = `https://github.com/${repo}/releases/download/v${version}/${installerName}`;
const failures = [];
const ok = (msg) => console.log(`OK: ${msg}`);
const fail = (msg) => {
  console.error(`FAIL: ${msg}`);
  failures.push(msg);
};

const yml = fs.readFileSync(latestYmlPath, 'utf8');

/* ПDH0529D16-VV07: ключи YAML в кавычках и escape-форме ("vers\u0069on", 'version') — тот же ключ, что plain: дубли считаются по нормализованному имени, как видит парсер клиента. */
function decodeYamlKey(token) {
  const t = String(token || '');
  if (t.startsWith("'")) return t.slice(1, -1).replace(/''/g, "'");
  if (!t.startsWith('"')) return t;
  const body = t.slice(1, -1);
  let out = '';
  for (let i = 0; i < body.length; i++) {
    if (body[i] !== '\\') {
      out += body[i];
      continue;
    }
    const e = body[++i];
    if (e === 'u') {
      out += String.fromCharCode(parseInt(body.slice(i + 1, i + 5), 16) || 0);
      i += 4;
    } else if (e === 'U') {
      out += String.fromCodePoint(parseInt(body.slice(i + 1, i + 9), 16) || 0);
      i += 8;
    } else if (e === 'x') {
      out += String.fromCharCode(parseInt(body.slice(i + 1, i + 3), 16) || 0);
      i += 2;
    } else out += { n: '\n', t: '\t', r: '\r', 0: '\0' }[e] ?? e ?? '';
  }
  return out;
}
function yamlKeys(text) {
  const top = [];
  const inner = [];
  for (const line of String(text).split(/\r?\n/)) {
    const m =
      /^(\s*)(?:-\s+)?(?:(?:!!?[^\s]+|&[^\s]+)\s+){0,2}("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[A-Za-z][A-Za-z0-9]*)\s*:/.exec(
        line,
      );
    if (!m) continue;
    (m[1].length === 0 && !line.startsWith('-') ? top : inner).push(decodeYamlKey(m[2]));
  }
  return { top, inner };
}
function duplicateYamlKeys(text, label) {
  const { top, inner } = yamlKeys(text);
  for (const key of ['version', 'files', 'path', 'releaseDate', 'stagingPercentage', 'archived']) {
    const n = top.filter((k) => k === key).length;
    if (n > 1) fail(`${label}: duplicate ключ ${key} (${n} раз)`);
  }
  if (top.filter((k) => k === 'sha512').length > 1)
    fail(`${label}: duplicate ключ sha512 (верхний)`);
  for (const key of ['url', 'size', 'blockMapSize', 'sha512']) {
    const n = inner.filter((k) => k === key).length;
    if (n > 1) fail(`${label}: duplicate ключ files[].${key} (${n} раз)`);
  }
}
duplicateYamlKeys(yml, 'latest.yml'); /* ПDH0529D16-VV07 */

// --- 1) Разбор latest.yml (минимальный парсер именно этого формата) ---
// ПКАНАЛ230: дубли ключей YAML запрещены — regex берёт первое вхождение,
// парсер клиента последнее; расхождение = подмена канала при зелёной проверке.
for (const key of ['version', 'files', 'path', 'sha512', 'releaseDate', 'stagingPercentage']) {
  // HE20-230: ключ в кавычках ("version":) — тот же ключ YAML.
  const n = [...yml.matchAll(new RegExp('^[\\s{,-]*[\'"]?' + key + '[\'"]?\\s*:', 'gm'))].length;
  const top = [...yml.matchAll(new RegExp('^[\'"]?' + key + '[\'"]?\\s*:', 'gm'))].length;
  if (key === 'sha512' ? top > 1 : n > 1 && top > 0 && n > top)
    fail(`latest.yml: duplicate ключ ${key} (${Math.max(n, top)} раз)`);
  else if (key !== 'sha512' && top > 1) fail(`latest.yml: duplicate ключ ${key} (${top} раз)`);
}
for (const key of ['url', 'size', 'blockMapSize']) {
  // HE21-230: flow-запись '- {url: ..., size: 1}' — второй files[].
  const n = [...yml.matchAll(new RegExp('(?:^|[\\s{,-])' + key + '\\s*:', 'gm'))].length;
  if (n > 1) fail(`latest.yml: duplicate ключ files[].${key} (${n} раз)`);
}
// CW18-230: вcięty files[].sha512 ровно один и верхний ровно один:
// парсер клиента берёт последний, verify раньше — первый.
{
  const topShaCount = [...yml.matchAll(/^['"]?sha512['"]?\s*:/gm)].length;
  // HE21: sha512 внутри flow-записи тоже files[].sha512.
  const indentedSha = [...yml.matchAll(/(?:^|[\s{,-])sha512\s*:/gm)].length - topShaCount;
  if (indentedSha !== 1)
    fail(`latest.yml: duplicate/отсутствует files[].sha512 (найдено ${indentedSha})`);
  if (topShaCount !== 1)
    fail(`latest.yml: duplicate/отсутствует верхний sha512 (найдено ${topShaCount})`);
  const rd = yml.match(/^releaseDate:\s*['"]?([^'"\s]+)['"]?\s*(?:#.*)?$/m);
  // HE23-230: 2026-02-31 Date.parse перекатывает на март — календарная
  // дата проверяется round-trip'ом, а не только парсингом.
  const rdCal = rd && /^(\d{4})-(\d{2})-(\d{2})/.exec(rd[1]);
  const rdReal =
    rdCal &&
    (() => {
      const d = new Date(Date.UTC(2000, +rdCal[2] - 1, +rdCal[3]));
      d.setUTCFullYear(+rdCal[1]);
      return (
        d.getUTCFullYear() === +rdCal[1] &&
        d.getUTCMonth() === +rdCal[2] - 1 &&
        d.getUTCDate() === +rdCal[3]
      );
    })();
  if (!rd) fail('latest.yml: нет обязательного releaseDate');
  else if (!rdReal || !Number.isFinite(Date.parse(rd[1])))
    fail('latest.yml: releaseDate не существующая дата: ' + rd[1]);
  // П23CC-GZ03: дата публикации из будущего (допуск на расхождение
  // часов сборщика и CI — сутки) — ложный факт в UI, гейт не пускает.
  else if (Date.parse(rd[1]) > Date.now() + 24 * 60 * 60 * 1000)
    fail('latest.yml: releaseDate из будущего: ' + rd[1]);
  else ok('releaseDate=' + rd[1]);
}
const verMatch = yml.match(/^version:\s*(\S+)\s*$/m);
const urlMatch = yml.match(/^[\s-]*url:\s*(\S+)\s*$/m);
const shaMatches = [...yml.matchAll(/^(\s*)sha512:\s*(\S+)\s*$/gm)];
const sizeMatch = yml.match(/^\s+size:\s*(\d+)\s*$/m);
const pathMatch = yml.match(/^path:\s*(\S+)\s*$/m);

if (!verMatch) fail('latest.yml: нет строки version:');
else if (verMatch[1] !== version) fail(`latest.yml: version=${verMatch[1]}, ожидалось ${version}`);
else ok(`latest.yml version=${version}`);

if (!urlMatch) fail('latest.yml: нет files[].url');
else if (urlMatch[1] !== expectedUrl) {
  // Урок 2.1.15: именно здесь ловится относительный URL.
  fail(`latest.yml: files[].url='${urlMatch[1]}', ожидался ПОЛНЫЙ URL '${expectedUrl}'`);
} else ok(`files[].url — полный URL ассета релиза`);

if (!pathMatch) fail('latest.yml: нет обязательного path:');
else if (pathMatch[1] !== installerName) {
  fail(`latest.yml: path=${pathMatch[1]}, ожидалось ${installerName}`);
} else ok(`path=${installerName}`);

const fileSha = shaMatches.length >= 1 ? shaMatches[0][2] : null;
const topSha = shaMatches.length >= 2 ? shaMatches[1][2] : null;
if (!fileSha || !topSha) fail('latest.yml: нет sha512 (нужны files[].sha512 и верхний sha512)');
else if (!/^[A-Za-z0-9+/]{85}[AQgw]==$/.test(fileSha))
  // П26DQ-SS03
  fail('latest.yml: sha512 не строгий base64 sha512 (88 символов с ==)');
else if (fileSha !== topSha)
  fail(`latest.yml: files[].sha512 (${fileSha}) != верхний sha512 (${topSha})`);
else ok('sha512 в files[] и верхний совпадают');

// 2.2.7 пакет 7: blockMapSize обязателен — клиент сверяет по нему
// скачанный blockmap собственной дельты с подписанным каналом.
// 2.2.8 (А2 п.22): stagingPercentage, если есть, — целое 0..100 и
// внутри подписанного файла (проверка подписи ниже покрывает и его).
// HE22-230: trailing comment не прячет stagingPercentage от проверки.
const stagingMatch = yml.match(
  /^(?:(?:!!?[^\s]+|&[^\s]+)\s+){0,2}['"]?stagingPercentage['"]?\s*:\s*(\S+)(?:\s+#.*)?\s*$/m,
);
if (/(?:^|[{,]\s*)['"]?stagingPercentag(?:e|\\u0065|\\x65)['"]?\s*:/im.test(yml) && !stagingMatch)
  fail('latest.yml: stagingPercentage не парсится'); // ПDH0246D16-TX03 класс форм ключа
if (stagingMatch) {
  const pct = Number(stagingMatch[1]);
  if (!Number.isInteger(pct) || pct < 0 || pct > 100)
    fail('latest.yml: stagingPercentage=' + stagingMatch[1] + ' — нужно целое 0..100');
  else ok('stagingPercentage=' + pct + ' (поэтапный rollout)');
}
const blockMapSizeMatch = yml.match(/^\s+blockMapSize:\s*(\d+)\s*$/m);
if (!blockMapSizeMatch) fail('latest.yml: нет files[].blockMapSize (дельта-обновления)');
else if (!(Number(blockMapSizeMatch[1]) > 0) || Number(blockMapSizeMatch[1]) > 16 * 1024 * 1024)
  fail('latest.yml: blockMapSize вне 1..16 МБ: ' + blockMapSizeMatch[1]);
else ok(`files[].blockMapSize=${blockMapSizeMatch[1]} байт`);

const expectedSize = sizeMatch ? Number(sizeMatch[1]) : null;
if (!sizeMatch) fail('latest.yml: нет files[].size');
else if (!(expectedSize > 50_000_000) || expectedSize > 2_000_000_000)
  /* DH1146D16-ZCC08 кап GitHub asset */
  fail(`latest.yml: подозрительный размер установщика ${expectedSize} байт (ожидалось ~90 МБ)`);
else ok(`files[].size=${expectedSize} байт`);

// Подписи канала проверяются тем же публичным ключом, который вшит в
// приложение. Наличие секрета в CI само по себе ничего не доказывает:
// если пара не та, клиенты fail-closed заблокируют OTA при зелёном CI.
function verifyChannelSignature(ymlPath, sigPath, label) {
  try {
    const mainCandidates = [
      path.join(__dirname, '..', 'main.js'),
      path.join(__dirname, '..', 'src', 'main.js'),
    ];
    const mainPath = mainCandidates.find((candidate) => fs.existsSync(candidate));
    if (!mainPath) throw new Error('main.js не найден рядом с инструментом или в src/');
    const main = fs.readFileSync(mainPath, 'utf8');
    const keyMatch = main.match(/const LATEST_YML_PUBLIC_KEY_PEM = '([^']+)'/);
    if (!keyMatch) {
      fail(`${label}: в main.js не найден LATEST_YML_PUBLIC_KEY_PEM`);
      return;
    }
    const publicKeyPem = keyMatch[1].replace(/\\n/g, '\n');
    const data = fs.readFileSync(ymlPath);
    // ПDH0246D16-TX06: канонический base64, как клиент: мусор после
    // подписи мягкий декодер не прячет.
    const sigText = fs.readFileSync(sigPath, 'utf8').trim();
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(sigText) || sigText.length % 4 !== 0)
      throw new Error('подпись не канонический base64');
    const signature = Buffer.from(sigText, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== sigText)
      throw new Error('подпись не каноническая Ed25519 (64 байта)');
    const pubKey = crypto.createPublicKey(publicKeyPem);
    if (pubKey.asymmetricKeyType !== 'ed25519') throw new Error('публичный ключ не Ed25519');
    const valid = crypto.verify(null, data, pubKey, signature);
    if (!valid) fail(`${label}: подпись Ed25519 не сошлась с публичным ключом приложения`);
    else ok(`${label}: подпись Ed25519 сошлась с публичным ключом приложения`);
  } catch (e) {
    fail(`${label}: проверка подписи не удалась: ${e.message}`);
  }
}
verifyChannelSignature(latestYmlPath, latestSigPath, 'latest.yml.sig');
if (latestLinuxYmlPath) {
  try {
    const linuxYml = fs.readFileSync(latestLinuxYmlPath, 'utf8');
    if (/\.exe\b/i.test(linuxYml)) {
      fail(
        'latest-linux.yml указывает на Windows Setup.exe — Linux OTA честно отключён (archived: true) или нужна реальная Linux-сборка',
      );
    } else if (
      /^archived:\s*true\s*$/m.test(linuxYml) &&
      !/\.(AppImage|deb|rpm|tar\.gz)\b/.test(linuxYml) &&
      !/^(?:version|files|path|sha512|releaseDate)\s*:/m.test(linuxYml)
    ) {
      /* ПDH0529D16-VV06: archived-заглушка допустима только без payload/version/files; с живым payload это живой канал и ему нужна подпись ниже, а не заглушечный OK. */
      ok('latest-linux.yml — archived-заглушка, Linux OTA честно отключён');
    } else if (!/\.(AppImage|deb|rpm|tar\.gz)\b/.test(linuxYml)) {
      fail(
        'latest-linux.yml: нет Linux-payload (.AppImage/.deb/.rpm/.tar.gz) и нет archived: true',
      );
    } else if (!latestLinuxSigPath) {
      fail('latest-linux.yml: живой Linux-канал без подписи (--latest-linux-sig обязателен)');
    } else {
      verifyChannelSignature(latestLinuxYmlPath, latestLinuxSigPath, 'latest-linux.yml.sig');
      ok('latest-linux.yml — реальный Linux-payload');
    }
  } catch (e) {
    fail(`latest-linux.yml: не удалось прочитать: ${e.message}`);
  }
} else {
  ok('latest-linux.yml не передан — Linux OTA честно отключён');
}

// ПDH0206D16-TN03: beta-канал тем же набором, что latest (версия
// x.y.z-beta.N новее stable, абсолютный URL ассета, sha512-пара,
// размер, blockMapSize, releaseDate, подпись вшитым ключом), иначе
// битая beta.yml ломает обновления только бета-клиентов при зелёном
// гейте. Пара необязательна, но половинчатая пара — ошибка.
let betaDownloadCheck = null; // ПDH0246D16-TX04 скачивание beta-ассета в main()
if (betaYmlPath || betaSigPath) {
  if (!betaYmlPath || !betaSigPath) {
    fail('beta-канал: нужны обе половины пары --beta-yml и --beta-sig');
  } else {
    try {
      const betaYml = fs.readFileSync(betaYmlPath, 'utf8');
      const betaVer = (betaYml.match(/^version:\s*(\S+)\s*$/m) || [])[1] || '';
      const betaM = SEMVER_RE.exec(betaVer);
      const verM = SEMVER_RE.exec(version);
      const coreCmp = betaM
        ? [1, 2, 3].reduce((acc, i) => acc || Number(betaM[i]) - Number(verM[i]), 0)
        : 0;
      /* DH1146D16-ZCC05 полное semver-сравнение: beta старше
         --version того же ядра не новее; ZCC06 кап ядра/prerelease. */
      const preRankZCC = { alpha: 0, beta: 1, rc: 2 };
      const preCmpZCC = (() => {
        if (!betaM || coreCmp !== 0) return coreCmp;
        if (!verM[4]) return -1; // stable того же ядра новее beta
        const [bKind, bNum] = betaM[4].split('.');
        const [vKind, vNum] = verM[4].split('.');
        return preRankZCC[bKind] - preRankZCC[vKind] || Number(bNum) - Number(vNum);
      })();
      const betaCapZCC =
        betaM &&
        ([betaM[1], betaM[2], betaM[3]].some((n) => Number(n) > 65535) || Number(betaM[5]) > 65535);
      if (!betaM || !betaM[4] || !betaM[4].startsWith('beta.'))
        fail(`beta.yml: version=${betaVer || '(нет)'} — нужна x.y.z-beta.N`);
      else if (betaCapZCC)
        fail(`beta.yml: версия ${betaVer} вне капа 65535 ядра/prerelease установщика`);
      else if (preCmpZCC <= 0) fail(`beta.yml: версия ${betaVer} не новее ${version}`);
      else ok(`beta.yml version=${betaVer}`);
      const betaAsset = `BlitzStats-Setup-${betaVer}.exe`;
      const betaUrl = `https://github.com/${repo}/releases/download/v${betaVer}/${betaAsset}`;
      const betaUrlMatch = betaYml.match(/^[\s-]*url:\s*(\S+)\s*$/m);
      if (!betaUrlMatch || betaUrlMatch[1] !== betaUrl)
        fail(
          `beta.yml: files[].url='${betaUrlMatch ? betaUrlMatch[1] : '(нет)'}', ожидался ПОЛНЫЙ URL '${betaUrl}'`,
        );
      else ok('beta.yml files[].url — полный URL ассета релиза');
      const betaPath = (betaYml.match(/^path:\s*(\S+)\s*$/m) || [])[1];
      if (betaPath !== betaAsset)
        fail(`beta.yml: path=${betaPath || '(нет)'}, ожидалось ${betaAsset}`);
      const betaSha = [...betaYml.matchAll(/^\s*sha512:\s*(\S+)\s*$/gm)].map((m) => m[1]);
      if (
        betaSha.length !== 2 ||
        betaSha[0] !== betaSha[1] ||
        !/^[A-Za-z0-9+/]{85}[AQgw]==$/.test(betaSha[0])
      )
        fail('beta.yml: sha512 — нужны совпадающие строгие files[].sha512 и верхний');
      else ok('beta.yml sha512 в files[] и верхний совпадают');
      const betaSize = Number((betaYml.match(/^\s+size:\s*(\d+)\s*$/m) || [])[1]);
      if (!(betaSize > 50_000_000) || betaSize > 2_000_000_000)
        /* DH1146D16-ZCC08 */
        fail(`beta.yml: подозрительный размер установщика ${betaSize || '(нет)'} байт`);
      else ok(`beta.yml files[].size=${betaSize} байт`);
      const betaBlock = Number((betaYml.match(/^\s+blockMapSize:\s*(\d+)\s*$/m) || [])[1]);
      if (!(betaBlock > 0) || betaBlock > 16 * 1024 * 1024)
        fail('beta.yml: blockMapSize вне 1..16 МБ: ' + (betaBlock || '(нет)'));
      const betaRd = (betaYml.match(/^releaseDate:\s*['"]?([^'"\s]+)['"]?\s*(?:#.*)?$/m) || [])[1];
      const betaRdCal = betaRd && /^(\d{4})-(\d{2})-(\d{2})/.exec(betaRd);
      const betaRdReal =
        betaRdCal &&
        (() => {
          const d = new Date(Date.UTC(2000, +betaRdCal[2] - 1, +betaRdCal[3]));
          d.setUTCFullYear(+betaRdCal[1]);
          return (
            d.getUTCFullYear() === +betaRdCal[1] &&
            d.getUTCMonth() === +betaRdCal[2] - 1 &&
            d.getUTCDate() === +betaRdCal[3]
          );
        })();
      if (
        !betaRd ||
        !betaRdReal ||
        !Number.isFinite(Date.parse(betaRd)) ||
        Date.parse(betaRd) > Date.now() + 24 * 60 * 60 * 1000
      )
        fail('beta.yml: releaseDate отсутствует, битая или из будущего: ' + (betaRd || '(нет)'));
      // ПDH0246D16-TX03: stagingPercentage beta тем же набором, что latest:
      // все формы ключа, комментарий, дубль и целое 0..100.
      const betaStaging = [
        ...betaYml.matchAll(
          /^(?:(?:!!?[^\s]+|&[^\s]+)\s+){0,2}['"]?stagingPercentage['"]?\s*:\s*(\S+)(?:\s+#.*)?\s*$/gm,
        ),
      ];
      if (betaStaging.length > 1)
        fail('beta.yml: duplicate ключ stagingPercentage (' + betaStaging.length + ' раз)');
      else if (betaStaging.length === 1) {
        const pct = Number(betaStaging[0][1]);
        if (!/^\d+$/.test(betaStaging[0][1]) || pct > 100)
          fail('beta.yml: stagingPercentage=' + betaStaging[0][1] + ' — нужно целое 0..100');
        else ok('beta.yml stagingPercentage=' + pct + ' (поэтапный rollout)');
      } else if (/(?:^|[{,]\s*)['"]?stagingPercentag(?:e|\\u0065|\\x65)['"]?\s*:/im.test(betaYml))
        fail('beta.yml: stagingPercentage не парсится');
      for (const key of ['version', 'files', 'path', 'releaseDate', 'stagingPercentage']) {
        const n = [
          ...betaYml.matchAll(new RegExp('^[' + "'" + '"]?' + key + '[' + "'" + '"]?\\s*:', 'gm')),
        ].length;
        if (n > 1) fail(`beta.yml: duplicate ключ ${key} (${n} раз)`);
      }
      /* ПDH0529D16-VV08: дубли files[].url/size/blockMapSize/sha512 в beta тем же набором, что latest (нормализованный скан VV07). */
      duplicateYamlKeys(betaYml, 'beta.yml');
      // ПDH0246D16-TX04: beta-ассет и blockmap скачиваются и сверяются
      // с байтами (sha512/размер/checksums), а не только yml с собой.
      betaDownloadCheck = async () => {
        const betaTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-verify-beta-'));
        try {
          const headStatus = await headOk(betaUrl);
          if (headStatus !== 200) {
            fail(`HEAD ${betaUrl} вернул HTTP ${headStatus}`);
            return false;
          }
          const res = await fetch(betaUrl, {
            redirect: 'follow',
            signal: AbortSignal.timeout(600000),
          });
          if (!res.ok) {
            fail(`GET ${betaUrl} вернул HTTP ${res.status}`);
            return false;
          }
          const betaTmp = path.join(betaTmpDir, betaAsset);
          const hash = crypto.createHash('sha512');
          let bytes = 0;
          const out = fs.createWriteStream(betaTmp);
          const done = new Promise((resolve, reject) => {
            out.on('finish', resolve);
            out.on('error', reject);
          });
          for await (const chunk of res.body) {
            bytes += chunk.length;
            if (bytes > betaSize) {
              out.destroy();
              fail(`скачанный beta-установщик больше размера из beta.yml (${bytes} > ${betaSize})`);
              return false;
            }
            hash.update(chunk);
            if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
          }
          out.end();
          await done;
          if (hash.digest('base64') !== betaSha[0]) {
            fail('sha512 скачанного beta-установщика НЕ совпадает с beta.yml');
            return false;
          }
          if (bytes !== betaSize) {
            fail(`размер скачанного beta-установщика ${bytes} != ${betaSize} в beta.yml`);
            return false;
          }
          if (!peContainsVersion(betaTmp, betaVer)) {
            /* DH1146D16-ZCC03 полная beta-версия */
            fail(`version-resource beta Setup не несёт полную версию ${betaVer}`);
            return false;
          }
          const bmRes = await fetch(betaUrl + '.blockmap', {
            redirect: 'follow',
            signal: AbortSignal.timeout(120000),
          });
          if (!bmRes.ok) {
            fail(`GET ${betaUrl}.blockmap вернул HTTP ${bmRes.status}`);
            return false;
          }
          const bmChunks = [];
          let bmBytes = 0;
          for await (const chunk of bmRes.body) {
            bmBytes += chunk.length;
            if (bmBytes > betaBlock) {
              fail(`beta .blockmap больше blockMapSize (${bmBytes} > ${betaBlock})`);
              return false;
            }
            bmChunks.push(chunk);
          }
          if (bmBytes !== betaBlock) {
            fail(`размер beta .blockmap ${bmBytes} != blockMapSize ${betaBlock}`);
            return false;
          }
          const bm = JSON.parse(
            zlib
              .gunzipSync(Buffer.concat(bmChunks), { maxOutputLength: 64 * 1024 * 1024 })
              .toString('utf8'),
          );
          const bf = bm && Array.isArray(bm.files) && bm.files.length === 1 ? bm.files[0] : null;
          if (
            !bf ||
            bm.version !== 2 ||
            bf.offset !== 0 ||
            !Array.isArray(bf.checksums) ||
            !Array.isArray(bf.sizes) ||
            !bf.checksums.length ||
            bf.checksums.length !== bf.sizes.length ||
            bf.sizes.some((n) => !Number.isSafeInteger(n) || n <= 0)
          ) {
            fail('beta .blockmap: структура не app-builder v2');
            return false;
          }
          if (bf.sizes.reduce((a, n) => a + n, 0) !== betaSize) {
            fail('beta .blockmap: суммарный размер блоков != size');
            return false;
          }
          const fd = fs.openSync(betaTmp, 'r');
          try {
            const buf = Buffer.alloc(1024 * 1024);
            let offset = 0;
            let badBlock = -1;
            bf.checksums.every((checksum, i) => {
              const h = crypto.createHash('sha256');
              let left = bf.sizes[i];
              while (left > 0) {
                const n = fs.readSync(fd, buf, 0, Math.min(buf.length, left), offset);
                if (n <= 0) {
                  badBlock = i;
                  return false;
                }
                h.update(buf.subarray(0, n));
                offset += n;
                left -= n;
              }
              if (
                typeof checksum !== 'string' ||
                checksum.length < 24 ||
                !h.digest('base64').startsWith(checksum)
              )
                badBlock = i;
              return badBlock === -1;
            });
            if (badBlock !== -1) {
              fail(`beta .blockmap: checksum блока #${badBlock} не сходится`);
              return false;
            }
          } finally {
            fs.closeSync(fd);
          }
          ok(
            `beta-ассет и blockmap скачаны и проверены: ${bytes} байт, sha512 и checksums сходятся`,
          );
          return true;
        } catch (e) {
          fail('beta-ассет не удалось скачать/проверить: ' + e.message);
          return false;
        } finally {
          fs.rmSync(betaTmpDir, { recursive: true, force: true });
        }
      };
      verifyChannelSignature(betaYmlPath, betaSigPath, 'beta.yml.sig');
    } catch (e) {
      fail(`beta.yml: не удалось проверить: ${e.message}`);
    }
  }
}

if (failures.length > 0) {
  console.error(`\nИТОГО: ${failures.length} ошибок в latest.yml — канал НЕ обновлять.`);
  process.exit(1);
}

// DH1519-JD08: версия внутри скачанного exe — из version-resource
// (VS_VERSIONINFO), не из имени файла и не подстрокой по буферу.
function isPeExecutable(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 0x40) return false;
  if (buf[0] !== 0x4d || buf[1] !== 0x5a) return false; // MZ
  const peOff = buf.readUInt32LE(0x3c);
  if (peOff < 0x40 || peOff + 4 > buf.length) return false;
  return (
    buf[peOff] === 0x50 && buf[peOff + 1] === 0x45 && buf[peOff + 2] === 0 && buf[peOff + 3] === 0
  );
}

function peVersionInfo(buf) {
  if (!isPeExecutable(buf)) return null;
  try {
    const peOff = buf.readUInt32LE(0x3c);
    const numSections = buf.readUInt16LE(peOff + 6);
    const optSize = buf.readUInt16LE(peOff + 20);
    const opt = peOff + 24;
    const magic = buf.readUInt16LE(opt);
    const dataDir = opt + (magic === 0x20b ? 112 : 96);
    const rsrcRva = buf.readUInt32LE(dataDir + 2 * 8);
    const rsrcSize = buf.readUInt32LE(dataDir + 2 * 8 + 4);
    if (!rsrcRva || !rsrcSize) return null;
    const sections = [];
    for (let i = 0; i < numSections; i++) {
      const s = opt + optSize + i * 40;
      sections.push({
        vsize: buf.readUInt32LE(s + 8),
        vaddr: buf.readUInt32LE(s + 12),
        rawSize: buf.readUInt32LE(s + 16),
        rawPtr: buf.readUInt32LE(s + 20),
      });
    }
    const rvaToOff = (rva) => {
      for (const s of sections) {
        const span = Math.max(s.vsize, s.rawSize);
        if (rva >= s.vaddr && rva < s.vaddr + span) return s.rawPtr + (rva - s.vaddr);
      }
      return null;
    };
    const rsrcOff = rvaToOff(rsrcRva);
    if (rsrcOff == null) return null;
    const entries = (dirOff) => {
      const named = buf.readUInt16LE(dirOff + 12);
      const ids = buf.readUInt16LE(dirOff + 14);
      const out = [];
      for (let i = 0; i < named + ids; i++) {
        const e = dirOff + 16 + i * 8;
        out.push({ name: buf.readUInt32LE(e), off: buf.readUInt32LE(e + 4) });
      }
      return out;
    };
    /* ПDH0529D16-VV10: все языковые записи RT_VERSION, не последняя. */
    const versionEntries = [];
    for (const type of entries(rsrcOff)) {
      if (type.name !== 16 || !(type.off & 0x80000000)) continue; // RT_VERSION
      for (const name of entries(rsrcOff + (type.off & 0x7fffffff))) {
        if (!(name.off & 0x80000000)) continue;
        for (const lang of entries(rsrcOff + (name.off & 0x7fffffff))) {
          if (lang.off & 0x80000000) continue;
          const de = rsrcOff + lang.off;
          const dataRva = buf.readUInt32LE(de);
          const size = buf.readUInt32LE(de + 4);
          const off = rvaToOff(dataRva);
          if (off != null && size > 0 && off + size <= buf.length)
            versionEntries.push(buf.subarray(off, off + size));
        }
      }
    }
    if (!versionEntries.length) return null;
    const parsed = [];
    for (const versionData of versionEntries) {
      if (!versionData.includes(Buffer.from('VS_VERSIONINFO', 'utf16le'))) return null;
      const out = {};
      for (const key of ['FileVersion', 'ProductVersion']) {
        const keyBuf = Buffer.from(key + '\0', 'utf16le');
        const at = versionData.indexOf(keyBuf);
        if (at < 0) continue;
        let p = at + keyBuf.length;
        while (p % 4 !== 0) p++;
        let end = p;
        while (end + 1 < versionData.length && versionData.readUInt16LE(end) !== 0) end += 2;
        out[key] = versionData.subarray(p, end).toString('utf16le').trim();
      }
      if (!Object.keys(out).length) return null;
      parsed.push(out);
    }
    return parsed;
  } catch {
    return null;
  }
}
function peContainsVersion(file, version) {
  const entries = peVersionInfo(fs.readFileSync(file));
  if (!entries || !entries.length) return false;
  const want = String(version);
  const matchWant = (v, w) =>
    v === w ||
    (typeof v === 'string' && v.startsWith(w + '.') && /^\d+$/.test(v.slice(w.length + 1)));
  /* DH1146D16-ZCC03 prerelease: ProductVersion несёт полную версию
     (beta.1 и beta.2 различимы), FileVersion может нести ядро/ядро.N
     или полную; запись только с ядром FileVersion beta не доказывает. */
  if (want.includes('-')) {
    const core = want.split('-')[0];
    return entries.every(
      (info) =>
        matchWant(info.ProductVersion, want) &&
        (info.FileVersion === undefined ||
          matchWant(info.FileVersion, want) ||
          matchWant(info.FileVersion, core)),
    );
  }
  /* ПDH0529D16-VV10: каждая языковая запись обязана нести версию и ни одно присутствующее значение не расходится с ожидаемым. */
  return entries.every(
    (info) =>
      [info.FileVersion, info.ProductVersion].some((v) => typeof v === 'string') &&
      [info.FileVersion, info.ProductVersion].every((v) => v === undefined || matchWant(v, want)),
  );
}
const portableName = `BlitzStats-Portable-${version}.exe`;
const portableUrl = `https://github.com/${repo}/releases/download/v${version}/${portableName}`;
// П25CD-OR07 (остаток JD08): repair zip — такой же обязательный
// ассет релиза, как Setup/blockmap/Portable (wait-release-assets).
const repairName = `BlitzStats-Repair-${version}.zip`;
const repairUrl = `https://github.com/${repo}/releases/download/v${version}/${repairName}`;

async function headOk(url) {
  // GitHub отдаёт /releases/download/... через 302 на объектное
  // хранилище, поэтому обязательно следовать редиректам.
  const res = await fetch(url, {
    method: 'HEAD',
    redirect: 'follow',
    signal: AbortSignal.timeout(30000),
  });
  return res.status;
}

async function main() {
  // --- 2) HEAD 200 по files[].url ---
  let status;
  try {
    status = await headOk(expectedUrl);
  } catch (e) {
    fail(`HEAD ${expectedUrl} — ошибка сети: ${e.message}`);
    return 1;
  }
  if (status !== 200) {
    fail(
      `HEAD ${expectedUrl} вернул HTTP ${status}, ожидалось 200 (ассет недоступен — OTA сломается)`,
    );
    return 1;
  }
  ok(`HEAD ${expectedUrl} -> 200`);

  // --- 3) Скачивание по files[].url и сверка sha512/размера ---
  // Стриминг: sha512 считается на лету, 92 МБ не держатся в памяти.
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'blitz-verify-'));
  const tmp = path.join(tmpDir, `blitz-verify-${version}.exe`);
  // CW29-230: tmp с установщиком убирается и при FAIL (finally), а не
  // только на success-пути; process.exit внутри main заменён return.
  try {
    console.log(`Скачиваю ${expectedUrl} ...`);
    const res = await fetch(expectedUrl, {
      redirect: 'follow',
      signal: AbortSignal.timeout(600000),
    });
    if (!res.ok) {
      fail(`GET ${expectedUrl} вернул HTTP ${res.status}`);
      return 1;
    }
    const hash = crypto.createHash('sha512');
    let bytes = 0;
    const out = fs.createWriteStream(tmp);
    const done = new Promise((resolve, reject) => {
      out.on('finish', resolve);
      out.on('error', reject);
    });
    // res.body — web ReadableStream: читается через async-iteration.
    for await (const chunk of res.body) {
      bytes += chunk.length;
      if (bytes > expectedSize) {
        out.destroy();
        fail(`скачанный установщик больше размера из latest.yml (${bytes} > ${expectedSize})`);
        return 1;
      }
      hash.update(chunk);
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
    }
    out.end();
    await done;
    const gotSha = hash.digest('base64');
    if (gotSha !== fileSha) {
      fail(
        `sha512 скачанного установщика НЕ совпадает с latest.yml (скачано ${gotSha}, в канале ${fileSha})`,
      );
      return 1;
    }
    ok(`sha512 скачанного установщика совпадает с latest.yml`);
    if (bytes !== expectedSize) {
      fail(`размер скачанного установщика ${bytes} != ${expectedSize} в latest.yml`);
      return 1;
    }
    ok(`размер скачанного установщика ${bytes} байт совпадает`);
    // DH1519-JD08: самосогласованный канал на чужой exe не пройдёт —
    // версия внутри Setup сверяется с ожидаемой.
    if (!peContainsVersion(tmp, version)) {
      fail(`version-resource скачанного Setup не несёт версию ${version}`);
      return 1;
    }
    ok(`version-resource Setup несёт версию ${version}`);
    // П23CC-GZ02: tmp не удаляем до сверки checksums blockmap с байтами
    // установщика; уборка — finally ниже (rmSync tmpDir).
    // ПКАНАЛ230: .blockmap ассет реально скачивается и проверяется
    // (размер == blockMapSize, gzip распаковывается в JSON), а не только
    // blockMapSize > 0 в канале.
    const blockmapUrl = expectedUrl + '.blockmap';
    const bmRes = await fetch(blockmapUrl, {
      redirect: 'follow',
      signal: AbortSignal.timeout(120000),
    });
    if (!bmRes.ok) {
      fail(`GET ${blockmapUrl} вернул HTTP ${bmRes.status}`);
      return 1;
    }
    const bmChunks = [];
    let bmBytes = 0;
    for await (const chunk of bmRes.body) {
      bmBytes += chunk.length;
      if (bmBytes > Number(blockMapSizeMatch[1])) {
        fail(`.blockmap больше blockMapSize из latest.yml (${bmBytes} > ${blockMapSizeMatch[1]})`);
        return 1;
      }
      bmChunks.push(chunk);
    }
    if (bmBytes !== Number(blockMapSizeMatch[1])) {
      fail(`размер .blockmap ${bmBytes} != blockMapSize ${blockMapSizeMatch[1]}`);
      return 1;
    }
    const bmBuf = Buffer.concat(bmChunks);
    const bmSha = crypto.createHash('sha512').update(bmBuf).digest('base64');
    try {
      // CW29-230: лимит экспансии gzip и структура app-builder, а не
      // любой JSON: {} раньше проходил как валидный blockmap.
      const bm = JSON.parse(
        zlib.gunzipSync(bmBuf, { maxOutputLength: 64 * 1024 * 1024 }).toString('utf8'),
      );
      const bf = bm && Array.isArray(bm.files) && bm.files.length === 1 ? bm.files[0] : null;
      if (
        !bf ||
        bm.version !== 2 ||
        bf.offset !== 0 ||
        !Array.isArray(bf.checksums) ||
        !Array.isArray(bf.sizes) ||
        bf.checksums.length === 0 ||
        bf.checksums.length !== bf.sizes.length ||
        bf.sizes.some((n) => !Number.isSafeInteger(n) || n <= 0) ||
        bf.checksums.some((c) => typeof c !== 'string' || !/^[A-Za-z0-9+/=_-]+$/.test(c))
      ) {
        fail('.blockmap: структура не app-builder v2 (version/files/checksums/sizes)');
        return 1;
      }
      const bmTotal = bf.sizes.reduce((a, n) => a + n, 0);
      if (bmTotal !== expectedSize) {
        fail(`.blockmap: суммарный размер блоков ${bmTotal} != size установщика ${expectedSize}`);
        return 1;
      }
      // П23CC-GZ02: каждый checksum сверяется с байтами скачанного
      // установщика (sha256 блока, base64; app-builder пишет первые
      // 24 символа — полный base64 тоже принимаем, короче 24 — мусор).
      // Форма без сверки пропускала blockmap с чужими checksums: гейт
      // зелёный, дельта у клиентов падает на сверке блоков.
      const fd = fs.openSync(tmp, 'r');
      try {
        const buf = Buffer.alloc(1024 * 1024);
        let offset = 0;
        let badBlock = -1;
        bf.checksums.every((checksum, i) => {
          const hash = crypto.createHash('sha256');
          let left = bf.sizes[i];
          while (left > 0) {
            const n = fs.readSync(fd, buf, 0, Math.min(buf.length, left), offset);
            if (n <= 0) {
              badBlock = i;
              return false;
            }
            hash.update(buf.subarray(0, n));
            offset += n;
            left -= n;
          }
          const full = hash.digest('base64');
          if (checksum.length < 24 || !full.startsWith(checksum)) badBlock = i;
          return badBlock === -1;
        });
        if (badBlock !== -1) {
          fail(`.blockmap: checksum блока #${badBlock} не сходится с байтами установщика`);
          return 1;
        }
      } finally {
        fs.closeSync(fd);
      }
      ok(`.blockmap: все ${bf.checksums.length} checksums сходятся с байтами установщика`);
    } catch (e) {
      fail(`.blockmap не распаковывается в JSON: ${e.message}`);
      return 1;
    }
    ok(`.blockmap скачан и проверен: ${bmBytes} байт, sha512=${bmSha.slice(0, 16)}…`);
    // DH1519-JD08: Portable-ассет релиза проверяется тем же способом:
    // наличие, размер и version-resource внутри файла.
    const portableTmp = path.join(tmpDir, portableName);
    const pRes = await fetch(portableUrl, {
      redirect: 'follow',
      signal: AbortSignal.timeout(600000),
    });
    if (!pRes.ok) {
      fail(`GET Portable ${portableUrl} вернул HTTP ${pRes.status}`);
      return 1;
    }
    let pBytes = 0;
    // П25CD-OR07: кап portable внутри цикла скачивания — огромный
    // или скомпрометированный ассет не заполняет диск CI до таймаута.
    const portableCap = Math.max(expectedSize * 4, 200 * 1024 * 1024);
    const pOut = fs.createWriteStream(portableTmp);
    const pDone = new Promise((resolve, reject) => {
      pOut.on('finish', resolve);
      pOut.on('error', reject);
    });
    for await (const chunk of pRes.body) {
      pBytes += chunk.length;
      if (pBytes > portableCap) {
        pOut.destroy();
        fail(`Portable больше капа ${portableCap} байт (${pBytes}) — скачивание остановлено`);
        return 1;
      }
      if (!pOut.write(chunk)) await new Promise((r) => pOut.once('drain', r));
    }
    pOut.end();
    await pDone;
    if (!(pBytes > 50_000_000)) {
      fail(`Portable подозрительный размер ${pBytes} байт`);
      return 1;
    }
    if (!peContainsVersion(portableTmp, version)) {
      fail(`version-resource Portable не несёт версию ${version}`);
      return 1;
    }
    ok(`Portable скачан и проверен: ${pBytes} байт, версия ${version} внутри файла`);
    // П25CD-OR07: repair zip скачивается с капом и проверяется
    // целиком до обновления канала: каталог архива нашим парсером
    // целостности, каждая запись распаковывается потоково и
    // сверяется по размеру и CRC32 — битый/чужой zip релизный гейт
    // зелёным не проходит и у покупателя ремонтом не обнаруживается.
    const repairTmp = path.join(tmpDir, repairName);
    const rRes = await fetch(repairUrl, {
      redirect: 'follow',
      signal: AbortSignal.timeout(600000),
    });
    if (!rRes.ok) {
      fail(`GET Repair ${repairUrl} вернул HTTP ${rRes.status}`);
      return 1;
    }
    const repairCap = Math.max(expectedSize * 8, 400 * 1024 * 1024);
    let rBytes = 0;
    const rOut = fs.createWriteStream(repairTmp);
    const rDone = new Promise((resolve, reject) => {
      rOut.on('finish', resolve);
      rOut.on('error', reject);
    });
    for await (const chunk of rRes.body) {
      rBytes += chunk.length;
      if (rBytes > repairCap) {
        rOut.destroy();
        fail(`Repair zip больше капа ${repairCap} байт (${rBytes}) — скачивание остановлено`);
        return 1;
      }
      if (!rOut.write(chunk)) await new Promise((r) => rOut.once('drain', r));
    }
    rOut.end();
    await rDone;
    if (!(rBytes > 1000)) {
      fail(`Repair zip подозрительный размер ${rBytes} байт`);
      return 1;
    }
    try {
      const ZipCore = require('../integrity-core4.js');
      const fd = fs.openSync(repairTmp, 'r');
      try {
        const tailLen = Math.min(rBytes, 4 * 1024 * 1024);
        const tail = Buffer.alloc(tailLen);
        fs.readSync(fd, tail, 0, tailLen, rBytes - tailLen);
        const eocd = ZipCore.parseZipCentralDirectory(tail, rBytes - tailLen);
        if (!eocd || !(eocd.count > 0) || eocd.cdSize > 16 * 1024 * 1024)
          throw new Error('каталог архива пуст или слишком велик');
        const cdBuf = Buffer.alloc(eocd.cdSize);
        fs.readSync(fd, cdBuf, 0, eocd.cdSize, eocd.cdOffset);
        const entries = ZipCore.parseZipEntries(cdBuf, eocd.count);
        if (!entries.size) throw new Error('записей в repair zip нет');
        let totalUncompressed = 0;
        for (const entry of entries.values()) {
          totalUncompressed += entry.uncompressed;
          if (totalUncompressed > 4 * 1024 * 1024 * 1024)
            throw new Error('суммарный размер записей repair zip вне капа');
          const head = Buffer.alloc(30);
          fs.readSync(fd, head, 0, 30, entry.localOffset);
          if (head.readUInt32LE(0) !== 0x04034b50)
            throw new Error('битый локальный заголовок записи ' + entry.name);
          const nameLen = head.readUInt16LE(26);
          const extraLen = head.readUInt16LE(28);
          const dataStart = entry.localOffset + 30 + nameLen + extraLen;
          const nameBuf = Buffer.alloc(nameLen);
          fs.readSync(fd, nameBuf, 0, nameLen, entry.localOffset + 30);
          if (nameBuf.toString('utf8') !== entry.name)
            throw new Error('local-имя не совпадает с каталогом: ' + entry.name);
          let crc = 0;
          let produced = 0;
          const src = fs.createReadStream(repairTmp, {
            start: dataStart,
            end: dataStart + entry.compressed - 1,
          });
          const stream = entry.method === 8 ? src.pipe(zlib.createInflateRaw()) : src;
          for await (const part of stream) {
            produced += part.length;
            if (produced > entry.uncompressed)
              throw new Error('запись больше заявленного размера: ' + entry.name);
            crc = ZipCore.crc32(part, crc);
          }
          if (produced !== entry.uncompressed)
            throw new Error('размер записи не сходится: ' + entry.name);
          if (crc !== entry.crc) throw new Error('CRC записи не сходится: ' + entry.name);
        }
        ok(
          `Repair zip скачан и проверен: ${rBytes} байт, записей ${entries.size}, CRC всех записей сходится`,
        );
      } finally {
        fs.closeSync(fd);
      }
    } catch (e) {
      fail(`Repair zip не прошёл проверку: ${e.message}`);
      return 1;
    }
    if (betaDownloadCheck && !(await betaDownloadCheck())) return 1; // ПDH0246D16-TX04
    console.log(`\nИТОГО: релиз ${version} проверен — канал можно обновлять.`);
    return 0;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main()
  .then((code) => process.exit(code || 0))
  .catch((e) => {
    console.error(`FAIL: неожиданная ошибка: ${e && e.stack ? e.stack : e}`);
    process.exit(1);
  });
