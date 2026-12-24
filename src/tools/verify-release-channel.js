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
//   3) установщик совпадает по sha512 и размеру с latest.yml: скачанный
//      по files[].url, а с --local-installer — локальный файл артефакта
//      (скачивание пропущено, HEAD 200 по URL сохраняется).
// Если хоть одна проверка красная — скрипт падает (exit 1), канал НЕ
// обновляется, а релиз помечается pre-release (см. build-release.yml,
// job mark-prerelease).
//
// Использование:
//   node src/tools/verify-release-channel.js --latest-yml latest.yml --latest-sig latest.yml.sig --version 2.2.4 \
//        [--local-installer BlitzStats-Setup-2.2.4.exe] [--repo Atomscar/blitz-stats-releases]
//
// Зависимости: встроенные node: fs/crypto/https + tools/pe-version230.cjs
// и tools/yaml-key230.cjs рядом (фаза 38). Секретов
// не требует: релиз к этому моменту уже опубликован, ассет публичный.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { peFileContainsVersion } = require('./pe-version230.cjs');
// P3 QC 22 Dec 2026 15:17 CET: дата канала строгим разбором всех
// компонентов (час 24:00 раньше сдвигался в следующий день).
const { decodeYamlKey, strictChannelDateMs } = require('./yaml-key230.cjs');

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
  '--local-installer',
  '--integrity-manifest',
  '--flags', // П23CP234 пара канала
  '--revoked', // П23RV234 форма списка отозванных ключей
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
      console.error(
        'ERROR: неизвестный/дублирующийся аргумент или флаг без значения: ' +
          argv[i] +
          '; использование: --latest-yml <файл> --flags <flags.json> (пара канала обязательна перед публикацией, П23CP234)',
      );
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
const localInstallerPath = arg('--local-installer'); // Ф57-I: артефакт сборки вместо скачивания
// ПEF-TOPA-230 (№138): Linux-сборки нет — пара linux-аргументов
// необязательна (честно отключённый OTA на не-Windows), но если
// latest-linux.yml передан, он НЕ может быть копией Windows-канала
// с Setup.exe (раньше verify требовал именно байт-копию).
if (!latestYmlPath || !latestSigPath || !version) {
  console.error(
    'usage: node verify-release-channel.js --latest-yml <latest.yml> --latest-sig <latest.yml.sig> --flags <flags.json> --revoked <revoked.json> [--latest-linux-yml <latest-linux.yml> [--latest-linux-sig <latest-linux.yml.sig>]] [--beta-yml <beta.yml> --beta-sig <beta.yml.sig>] --version <X.Y.Z> [--repo <owner/repo>] [--local-installer <Setup.exe>] (П23CP234 пара манифеста и флагов и П23RV234 форма revoked обязательны перед публикацией)',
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

// P3 QC 22 Dec 2026 21:31 CET: простаивающий сокет умирает, пока
// верификатор считает checksums установщика; следующий fetch
// переиспользует мёртвый сокет (UND_ERR_SOCKET) и исправный канал
// объявлялся красным без повтора и без кода причины, а до Repair
// проверка не доходила. Все скачивания верификатора повторяются
// при транзиентном закрытии сокета (3 попытки), ошибка печатает
// код причины поименно.
const TRANSIENT_NET_CODES = new Set([
  'UND_ERR_SOCKET',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'ECONNRESET',
  'ETIMEDOUT',
  'EAI_AGAIN',
  'ENETUNREACH',
  'EPIPE',
]);
function netErrorText(e) {
  const code = e?.cause?.code || e?.code;
  const msg = e?.message || String(e);
  return code ? `${msg} (код причины: ${code})` : msg;
}
function isTransientNetError(e) {
  return TRANSIENT_NET_CODES.has(e?.cause?.code || e?.code);
}
function fileSink(file, hash) {
  const out = fs.createWriteStream(file);
  // QC 23 Dec 2026 12:04 CET: ожидание drain только по drain без
  // отклонения по ошибке/закрытию потока превращало ошибку записи
  // (полный диск, блокировка, обрыв) в тихий выход процесса с нулём
  // без проверки Portable и Repair — ложно-зелёный гейт канала.
  // Каждое ожидание потока отклоняется поименно по error и close.
  let streamError = null;
  let finished = false;
  const closedError = () =>
    streamError ||
    new Error(`запись скачанного файла прервана: поток закрыт до завершения (${file})`);
  const done = new Promise((resolve, reject) => {
    out.on('finish', () => {
      finished = true;
      resolve();
    });
    out.on('error', (e) => {
      streamError = e;
      reject(e);
    });
    out.on('close', () => {
      if (!finished) reject(closedError());
    });
  });
  done.catch(() => {});
  return {
    hash,
    async write(chunk) {
      if (streamError) throw streamError;
      if (out.destroyed || out.writableEnded) throw closedError();
      if (hash) hash.update(chunk);
      if (!out.write(chunk)) {
        await new Promise((resolve, reject) => {
          const cleanup = () => {
            out.removeListener('drain', onDrain);
            out.removeListener('error', onError);
            out.removeListener('close', onClose);
          };
          const onDrain = () => {
            cleanup();
            resolve();
          };
          const onError = (e) => {
            cleanup();
            reject(e);
          };
          const onClose = () => {
            cleanup();
            reject(closedError());
          };
          out.once('drain', onDrain);
          out.once('error', onError);
          out.once('close', onClose);
        });
      }
      if (streamError) throw streamError;
    },
    async finish() {
      if (streamError) throw streamError;
      if (!finished && (out.destroyed || out.closed)) throw closedError();
      out.end();
      await done;
    },
    abort() {
      out.destroy();
    },
  };
}
function memorySink() {
  const chunks = [];
  return {
    chunks,
    write(chunk) {
      chunks.push(chunk);
    },
    finish() {},
    abort() {
      chunks.length = 0;
    },
  };
}
async function downloadWithRetry(url, timeoutMs, label, cap, makeSink) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    let sink = null;
    try {
      const res = await fetch(url, {
        redirect: 'follow',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) return { status: res.status, bytes: 0, sink: null, capExceeded: false };
      sink = makeSink();
      let bytes = 0;
      for await (const chunk of res.body) {
        bytes += chunk.length;
        if (bytes > cap) {
          sink.abort();
          return { status: res.status, bytes, sink, capExceeded: true };
        }
        await sink.write(chunk);
      }
      await sink.finish();
      return { status: res.status, bytes, sink, capExceeded: false };
    } catch (e) {
      if (sink) sink.abort();
      if (!isTransientNetError(e) || attempt === 3) {
        const err = new Error(`${label}: ${netErrorText(e)}`);
        err.cause = e;
        throw err;
      }
      console.log(
        `WARN: ${label}: транзиентная ошибка сети ${netErrorText(e)} — повтор скачивания ${attempt + 1}/3`,
      );
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
  throw new Error(`${label}: скачивание не удалось`);
}

/* ПDH0529D16-VV07: decodeYamlKey — общий yaml-key230.cjs. */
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
  for (const key of [
    'version',
    'files',
    'path',
    'releaseDate',
    'stagingPercentage',
    'archived',
    'releaseNotes',
  ]) {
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
for (const key of [
  'version',
  'files',
  'path',
  'sha512',
  'releaseDate',
  'stagingPercentage',
  'releaseNotes',
]) {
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
  // HE23-230 + P3 QC 15:17: несуществующая дата (30 февраля, час
  // 24:00) не сдвигается Date.parse — строгий разбор поименно.
  const rdMs = rd ? strictChannelDateMs(rd[1]) : null;
  if (!rd) fail('latest.yml: нет обязательного releaseDate');
  else if (rdMs === null) fail('latest.yml: releaseDate не существующая дата: ' + rd[1]);
  // П23CC-GZ03: дата публикации из будущего (допуск на расхождение
  // часов сборщика и CI — сутки) — ложный факт в UI, гейт не пускает.
  else if (rdMs > Date.now() + 24 * 60 * 60 * 1000)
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
  // П24PG234: та же каноническая форма, что генератор и подпись:
  // значение числом не судим — 5e1/0x32/+50/50.0/0o62/0b110010/050
  // верификатор больше не зеленит, следующий шаг их отклонит.
  const pct = /^(0|[1-9]\d*)$/.test(stagingMatch[1]) ? Number(stagingMatch[1]) : NaN;
  if (!Number.isInteger(pct) || pct < 0 || pct > 100)
    fail(
      'latest.yml: stagingPercentage=' +
        stagingMatch[1] +
        ' — нужно каноническое целое 0..100 (П24PG234)',
    );
  else ok('stagingPercentage=' + pct + ' (поэтапный rollout)');
}
// П23CP234 (QC 00:04): пара канала согласована поименно — версия и
// ступень flags.json равны версии и проценту манифеста.
{
  const flagsPath = arg('--flags');
  if (flagsPath) {
    let flags = null;
    let flagsText = '';
    try {
      flagsText = fs.readFileSync(flagsPath, 'utf8');
      flags = JSON.parse(flagsText);
    } catch (e) {
      fail('flags.json не читается: ' + e.message);
    }
    // П24PG234: пара флагов той же канонической формой: JSON-число
    // 5e1/50.0 парсится в 50, но формой процента канала не является.
    const pctToken = (flagsText.match(/"currentPct"\s*:\s*([^\s,}\]]+)/) || [])[1];
    if (flags && (!pctToken || !/^(0|[1-9]\d*)$/.test(pctToken) || Number(pctToken) > 100))
      fail(
        'пара канала: flags currentPct=' +
          pctToken +
          ' — нужно каноническое целое 0..100 (П24PG234)',
      );
    const roll = flags && flags.rollout;
    if (!roll || roll.version !== version)
      fail(
        'пара канала: flags rollout.version=' + (roll && roll.version) + ' != манифест ' + version,
      );
    else ok('пара канала: версия flags = манифест ' + version);
    const pct = stagingMatch
      ? /^(0|[1-9]\d*)$/.test(stagingMatch[1])
        ? Number(stagingMatch[1])
        : NaN // П24PG234: неканонический процент пару не зеленит
      : 100;
    if (!roll || roll.currentPct !== pct)
      fail(
        'пара канала: flags currentPct=' +
          (roll && roll.currentPct) +
          ' != stagingPercentage ' +
          pct,
      );
    else ok('пара канала: ступень flags = stagingPercentage ' + pct);
  }
}
// П23RV234 (QC 04:04): форма revoked.json валидируется поименно —
// дубль поля, не-массив, кривые записи и пробелы по краям краснеют.
{
  const revokedPath = arg('--revoked');
  if (revokedPath) {
    let revokedText = '';
    try {
      revokedText = fs.readFileSync(revokedPath, 'utf8');
    } catch (e) {
      fail('revoked.json не читается: ' + e.message);
    }
    const problems = require('../revoked-list234.js').validateRevokedText(revokedText);
    if (problems.length) for (const problem of problems) fail(problem);
    else ok('revoked.json: форма списка отозванных ключей честная (П23RV234)');
  }
}
// П23RN234 (QC 17:19): заметки о выпуске обязаны доходить до баннера:
// манифест без releaseNotes при непустой записи журнала своей версии — FAIL.
{
  const notesMatch = yml.match(/^releaseNotes:\s*("(?:[^"\\]|\\.)*")\s*$/m);
  let notes = '';
  if (notesMatch) {
    try {
      notes = JSON.parse(notesMatch[1]);
    } catch {
      notes = '';
    }
  }
  let items = [];
  try {
    const changelog = JSON.parse(
      require('node:fs').readFileSync(
        require('node:path').join(__dirname, '..', 'changelog.json'),
        'utf8',
      ),
    );
    const entry = Array.isArray(changelog)
      ? changelog.find((e) => e && e.version === version)
      : null;
    if (entry && Array.isArray(entry.items)) {
      if (entry.items.some((x) => typeof x !== 'string'))
        fail('журнал изменений: нестроковый пункт версии ' + version);
      items = entry.items.filter((x) => typeof x === 'string' && x.trim());
    }
  } catch (e) {
    fail('журнал изменений не читается, проверка заметок невозможна: ' + (e && e.message));
    items = [];
  }
  if (items.length && !notes)
    fail('latest.yml: нет releaseNotes при непустой записи журнала версии ' + version);
  else if (items.length && !items.every((x) => notes.includes(x.trim())))
    fail('latest.yml: releaseNotes не несёт все пункты журнала версии ' + version);
  else if (notes) ok('releaseNotes: ' + notes.length + ' знаков, пункты журнала на месте');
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

// Ф57-I: --local-installer (артефакт build-release) сверяется с
// latest.yml поименно до сети: отсутствие/пустота/расхождение sha512
// или размера — FAIL, а не молчаливый пропуск. HEAD 200 по files[].url
// и PE/blockmap-проверки байтов в main() сохраняются, скачивание
// установщика при этом не делается.
if (localInstallerPath) {
  let localStat = null;
  try {
    localStat = fs.statSync(localInstallerPath);
  } catch {}
  if (!localStat?.isFile())
    fail(`--local-installer '${localInstallerPath}': файл отсутствует или не файл`);
  else if (localStat.size === 0)
    fail(`--local-installer '${localInstallerPath}': файл пустой (0 байт)`);
  else if (fileSha && expectedSize) {
    const hash = crypto.createHash('sha512');
    let fd;
    try {
      fd = fs.openSync(localInstallerPath, 'r');
    } catch (e) {
      fail(`--local-installer '${localInstallerPath}': не удалось открыть: ${e.message}`);
    }
    if (fd !== undefined) {
      const buf = Buffer.alloc(1024 * 1024);
      let bytes = 0;
      try {
        let n = fs.readSync(fd, buf, 0, buf.length, null);
        while (n > 0) {
          hash.update(buf.subarray(0, n));
          bytes += n;
          n = fs.readSync(fd, buf, 0, buf.length, null);
        }
      } finally {
        fs.closeSync(fd);
      }
      const gotSha = hash.digest('base64');
      if (gotSha !== fileSha)
        fail(
          `sha512 локального установщика '${localInstallerPath}' НЕ совпадает с latest.yml (локально ${gotSha}, в канале ${fileSha})`,
        );
      else if (bytes !== expectedSize)
        fail(
          `размер локального установщика '${localInstallerPath}' ${bytes} != ${expectedSize} в latest.yml`,
        );
      else
        ok(
          `локальный установщик '${localInstallerPath}': sha512 и размер ${bytes} байт совпадают с latest.yml`,
        );
    }
  }
}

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
      /* Ф57-K: подпись заглушки, если передана, проверяется тем же
         вшитым ключом: publish-channel требует latest-linux.yml.sig,
         и битая/чужая подпись не должна проходить зелёным verify. */
      if (latestLinuxSigPath)
        verifyChannelSignature(latestLinuxYmlPath, latestLinuxSigPath, 'latest-linux.yml.sig');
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
      if (!betaM?.[4]?.startsWith('beta.'))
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
      const betaRdMs = strictChannelDateMs(betaRd);
      if (!betaRd || betaRdMs === null || betaRdMs > Date.now() + 24 * 60 * 60 * 1000)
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
        // П24PG234: beta та же каноническая форма, что latest.
        if (!/^(0|[1-9]\d*)$/.test(betaStaging[0][1]) || pct > 100)
          fail(
            'beta.yml: stagingPercentage=' +
              betaStaging[0][1] +
              ' — нужно каноническое целое 0..100 (П24PG234)',
          );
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
      // П23RN234: бета-заметки тем же набором, что стабильные: без
      // заметок или с чужими (прежней версии) бета-канал не зелёный.
      {
        const betaNotesM = betaYml.match(/^releaseNotes:\s*("(?:[^"\\]|\\.)*")\s*$/m);
        const stableNotesM = yml.match(/^releaseNotes:\s*("(?:[^"\\]|\\.)*")\s*$/m);
        let betaNotes = '';
        try {
          betaNotes = betaNotesM ? JSON.parse(betaNotesM[1]) : '';
        } catch {
          betaNotes = '';
        }
        if (!betaNotes) fail('beta.yml: нет releaseNotes');
        else if (stableNotesM && betaNotesM[1] !== stableNotesM[1])
          fail('beta.yml: releaseNotes не равны заметкам стабильного канала того же ядра');
        else ok('beta.yml releaseNotes на месте и равны стабильным');
      }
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
          const betaTmp = path.join(betaTmpDir, betaAsset);
          const betaDl = await downloadWithRetry(betaUrl, 600000, 'beta Setup', betaSize, () =>
            fileSink(betaTmp, crypto.createHash('sha512')),
          );
          if (betaDl.status !== 200) {
            fail(`GET ${betaUrl} вернул HTTP ${betaDl.status}`);
            return false;
          }
          const bytes = betaDl.bytes;
          if (betaDl.capExceeded) {
            fail(`скачанный beta-установщик больше размера из beta.yml (${bytes} > ${betaSize})`);
            return false;
          }
          if (betaDl.sink.hash.digest('base64') !== betaSha[0]) {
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
          const betaBmDl = await downloadWithRetry(
            betaUrl + '.blockmap',
            120000,
            'beta .blockmap',
            betaBlock,
            memorySink,
          );
          if (betaBmDl.status !== 200) {
            fail(`GET ${betaUrl}.blockmap вернул HTTP ${betaBmDl.status}`);
            return false;
          }
          const bmChunks = betaBmDl.sink.chunks;
          const bmBytes = betaBmDl.bytes;
          if (betaBmDl.capExceeded) {
            fail(`beta .blockmap больше blockMapSize (${bmBytes} > ${betaBlock})`);
            return false;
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
          const bf = blockmapFileEntry(bm, false);
          if (!bf) {
            fail('beta .blockmap: структура не app-builder v2');
            return false;
          }
          if (bf.sizes.reduce((a, n) => a + n, 0) !== betaSize) {
            fail('beta .blockmap: суммарный размер блоков != size');
            return false;
          }
          const badBlock = badBlockmapChecksum(betaTmp, bf);
          if (badBlock !== -1) {
            fail(`beta .blockmap: checksum блока #${badBlock} не сходится`);
            return false;
          }
          ok(
            `beta-ассет и blockmap скачаны и проверены: ${bytes} байт, sha512 и checksums сходятся`,
          );
          return true;
        } catch (e) {
          fail('beta-ассет не удалось скачать/проверить: ' + netErrorText(e));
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

// DH1519-JD08: версия внутри скачанного exe — общий
// pe-version230.cjs (version-resource, не имя файла/подстрока).
function peContainsVersion(file, version) {
  return peFileContainsVersion(file, version);
}

// Фаза 38: структура .blockmap и сверка checksums — одни на
// latest и beta. strictCharset — прежняя дополнительная проверка
// charset checksum только у latest; у beta её не было. Ф57-L: реальный
// app-builder пишет version строкой "2" (ассет 2.3.0), число 2 — тоже ок.
// Ф57-N: checksum — ровно 24 символа base64 (18 байт, без padding).
function blockmapFileEntry(bm, strictCharset) {
  const bf = bm && Array.isArray(bm.files) && bm.files.length === 1 ? bm.files[0] : null;
  if (
    !bf ||
    (bm.version !== 2 && bm.version !== '2') ||
    bf.offset !== 0 ||
    !Array.isArray(bf.checksums) ||
    !Array.isArray(bf.sizes) ||
    !bf.checksums.length ||
    bf.checksums.length !== bf.sizes.length ||
    bf.sizes.some((n) => !Number.isSafeInteger(n) || n <= 0) ||
    (strictCharset &&
      bf.checksums.some((c) => typeof c !== 'string' || !/^[A-Za-z0-9+/]{24}$/.test(c)))
  ) {
    return null;
  }
  return bf;
}
// Ф57-N: app-builder пишет checksum блока как blake2b с digest_size=18
// (base64, ровно 24 символа), а не sha256: доказано на реальном
// артефакте Build & release #33 (все checksums Setup сошлись точно,
// sha256 падал на блоке #0). Node crypto умеет только blake2b512 с
// фиксированным размером — digest_length входит в параметр IV, обрезка
// 512 не равна blake2b-18, поэтому чистый JS без новых зависимостей.
// 64-бит слова — парами uint32 (lo/hi): BigInt на установщике медленный.
const BLAKE2B_IV = new Uint32Array([
  0xf3bcc908, 0x6a09e667, 0x84caa73b, 0xbb67ae85, 0xfe94f82b, 0x3c6ef372, 0x5f1d36f1, 0xa54ff53a,
  0xade682d1, 0x510e527f, 0x2b3e6c1f, 0x9b05688c, 0xfb41bd6b, 0x1f83d9ab, 0x137e2179, 0x5be0cd19,
]);
const BLAKE2B_SIGMA = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11,
  7, 5, 3, 11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4, 7, 9, 3, 1, 13, 12, 11, 14, 2, 6,
  5, 10, 4, 0, 15, 8, 9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13, 2, 12, 6, 10, 0, 11, 8,
  3, 4, 13, 7, 5, 15, 14, 1, 9, 12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11, 13, 11, 7, 14,
  12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10, 6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5, 10,
  2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0,
];
function blake2b18() {
  const h = new Uint32Array(BLAKE2B_IV);
  h[0] ^= 0x01010012; // digest_length=18, key_length=0, fanout=1, depth=1
  const buf = Buffer.alloc(128);
  const v = new Uint32Array(32);
  const m = new Uint32Array(32);
  let buflen = 0;
  let tLo = 0;
  let tHi = 0;
  function addTo(a, b, x) {
    const lo = v[a] + v[b] + (x === -1 ? 0 : m[x]);
    v[a] = lo >>> 0;
    v[a + 1] =
      (v[a + 1] + v[b + 1] + (x === -1 ? 0 : m[x + 1]) + Math.floor(lo / 4294967296)) >>> 0;
  }
  function rotr(a, n) {
    const lo = v[a];
    const hi = v[a + 1];
    if (n === 32) {
      v[a] = hi;
      v[a + 1] = lo;
    } else if (n === 63) {
      v[a] = (lo << 1) | (hi >>> 31);
      v[a + 1] = (hi << 1) | (lo >>> 31);
    } else {
      v[a] = (lo >>> n) | (hi << (32 - n));
      v[a + 1] = (hi >>> n) | (lo << (32 - n));
    }
  }
  function g(a, b, c, d, x, y) {
    addTo(a, b, x);
    v[d] ^= v[a];
    v[d + 1] ^= v[a + 1];
    rotr(d, 32);
    addTo(c, d, -1);
    v[b] ^= v[c];
    v[b + 1] ^= v[c + 1];
    rotr(b, 24);
    addTo(a, b, y);
    v[d] ^= v[a];
    v[d + 1] ^= v[a + 1];
    rotr(d, 16);
    addTo(c, d, -1);
    v[b] ^= v[c];
    v[b + 1] ^= v[c + 1];
    rotr(b, 63);
  }
  function compress(last) {
    for (let i = 0; i < 16; i++) {
      v[i] = h[i];
      v[i + 16] = BLAKE2B_IV[i];
    }
    for (let i = 0; i < 32; i++) m[i] = buf.readUInt32LE(i * 4);
    v[24] ^= tLo;
    v[25] ^= tHi;
    if (last) {
      v[28] ^= 0xffffffff;
      v[29] ^= 0xffffffff;
    }
    for (let round = 0; round < 12; round++) {
      const s = (round % 10) * 16;
      g(0, 8, 16, 24, BLAKE2B_SIGMA[s] * 2, BLAKE2B_SIGMA[s + 1] * 2);
      g(2, 10, 18, 26, BLAKE2B_SIGMA[s + 2] * 2, BLAKE2B_SIGMA[s + 3] * 2);
      g(4, 12, 20, 28, BLAKE2B_SIGMA[s + 4] * 2, BLAKE2B_SIGMA[s + 5] * 2);
      g(6, 14, 22, 30, BLAKE2B_SIGMA[s + 6] * 2, BLAKE2B_SIGMA[s + 7] * 2);
      g(0, 10, 20, 30, BLAKE2B_SIGMA[s + 8] * 2, BLAKE2B_SIGMA[s + 9] * 2);
      g(2, 12, 22, 24, BLAKE2B_SIGMA[s + 10] * 2, BLAKE2B_SIGMA[s + 11] * 2);
      g(4, 14, 16, 26, BLAKE2B_SIGMA[s + 12] * 2, BLAKE2B_SIGMA[s + 13] * 2);
      g(6, 8, 18, 28, BLAKE2B_SIGMA[s + 14] * 2, BLAKE2B_SIGMA[s + 15] * 2);
    }
    for (let i = 0; i < 16; i++) h[i] ^= v[i] ^ v[i + 16];
  }
  function bumpT(n) {
    const lo = tLo + n;
    tLo = lo >>> 0;
    tHi = (tHi + Math.floor(lo / 4294967296)) >>> 0;
  }
  return {
    update(chunk) {
      let off = 0;
      while (off < chunk.length) {
        if (buflen === 128) {
          bumpT(128);
          compress(false);
          buflen = 0;
        }
        const take = Math.min(128 - buflen, chunk.length - off);
        chunk.copy(buf, buflen, off, off + take);
        buflen += take;
        off += take;
      }
    },
    digestBase64() {
      bumpT(buflen);
      buf.fill(0, buflen);
      compress(true);
      const out = Buffer.alloc(18);
      for (let i = 0; i < 18; i++) out[i] = (h[i >> 2] >>> ((i & 3) * 8)) & 0xff;
      return out.toString('base64');
    },
  };
}
// П23CC-GZ02/Ф57-N: каждый checksum сверяется с байтами скачанного
// установщика: blake2b-18 блока, base64, ровно 24 символа. Длиннее или
// короче, padding и url-safe алфавит — мусор, а не «полный хэш».
function badBlockmapChecksum(file, bf) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(1024 * 1024);
    let offset = 0;
    let badBlock = -1;
    bf.checksums.every((checksum, i) => {
      const hash = blake2b18();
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
      if (
        typeof checksum !== 'string' ||
        !/^[A-Za-z0-9+/]{24}$/.test(checksum) ||
        hash.digestBase64() !== checksum
      )
        badBlock = i;
      return badBlock === -1;
    });
    return badBlock;
  } finally {
    fs.closeSync(fd);
  }
}
const portableName = `BlitzStats-Portable-${version}.exe`;
const portableUrl = `https://github.com/${repo}/releases/download/v${version}/${portableName}`;
// П25CD-OR07 (остаток JD08): repair zip — такой же обязательный
// ассет релиза, как Setup/blockmap/Portable (wait-release-assets).
const repairName = `BlitzStats-Repair-${version}.zip`;
const repairUrl = `https://github.com/${repo}/releases/download/v${version}/${repairName}`;

async function headOk(url) {
  // GitHub отдаёт /releases/download/... через 302 на объектное
  // хранилище, поэтому обязательно следовать редиректам. P3 QC
  // 21:31: HEAD повторяется при транзиентном закрытии сокета.
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'HEAD',
        redirect: 'follow',
        signal: AbortSignal.timeout(30000),
      });
      return res.status;
    } catch (e) {
      if (!isTransientNetError(e) || attempt === 3) throw e;
      console.log(
        `WARN: HEAD ${url}: транзиентная ошибка сети ${netErrorText(e)} — повтор ${attempt + 1}/3`,
      );
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
  throw new Error(`HEAD ${url}: запрос не удался`);
}

async function main() {
  // --- 2) HEAD 200 по files[].url ---
  let status;
  try {
    status = await headOk(expectedUrl);
  } catch (e) {
    fail(`HEAD ${expectedUrl} — ошибка сети: ${netErrorText(e)}`);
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
  const tmp = localInstallerPath || path.join(tmpDir, `blitz-verify-${version}.exe`);
  // CW29-230: tmp с установщиком убирается и при FAIL (finally), а не
  // только на success-пути; process.exit внутри main заменён return.
  try {
    if (localInstallerPath) {
      ok('скачивание установщика пропущено: --local-installer уже сверён с latest.yml');
    } else {
      console.log(`Скачиваю ${expectedUrl} ...`);
      const dl = await downloadWithRetry(expectedUrl, 600000, 'Setup', expectedSize, () =>
        fileSink(tmp, crypto.createHash('sha512')),
      );
      if (dl.status !== 200) {
        fail(`GET ${expectedUrl} вернул HTTP ${dl.status}`);
        return 1;
      }
      const bytes = dl.bytes;
      if (dl.capExceeded) {
        fail(`скачанный установщик больше размера из latest.yml (${bytes} > ${expectedSize})`);
        return 1;
      }
      const gotSha = dl.sink.hash.digest('base64');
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
    }
    // DH1519-JD08: самосогласованный канал на чужой exe не пройдёт —
    // версия внутри Setup сверяется с ожидаемой.
    if (!peContainsVersion(tmp, version)) {
      fail(`version-resource Setup не несёт версию ${version}`);
      return 1;
    }
    ok(`version-resource Setup несёт версию ${version}`);
    // П23CC-GZ02: tmp не удаляем до сверки checksums blockmap с байтами
    // установщика; уборка — finally ниже (rmSync tmpDir).
    // ПКАНАЛ230: .blockmap ассет реально скачивается и проверяется
    // (размер == blockMapSize, gzip распаковывается в JSON), а не только
    // blockMapSize > 0 в канале.
    const blockmapUrl = expectedUrl + '.blockmap';
    const bmDl = await downloadWithRetry(
      blockmapUrl,
      120000,
      '.blockmap',
      Number(blockMapSizeMatch[1]),
      memorySink,
    );
    if (bmDl.status !== 200) {
      fail(`GET ${blockmapUrl} вернул HTTP ${bmDl.status}`);
      return 1;
    }
    const bmChunks = bmDl.sink.chunks;
    const bmBytes = bmDl.bytes;
    if (bmDl.capExceeded) {
      fail(`.blockmap больше blockMapSize из latest.yml (${bmBytes} > ${blockMapSizeMatch[1]})`);
      return 1;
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
      const bf = blockmapFileEntry(bm, true);
      if (!bf) {
        fail('.blockmap: структура не app-builder v2 (version/files/checksums/sizes)');
        return 1;
      }
      const bmTotal = bf.sizes.reduce((a, n) => a + n, 0);
      if (bmTotal !== expectedSize) {
        fail(`.blockmap: суммарный размер блоков ${bmTotal} != size установщика ${expectedSize}`);
        return 1;
      }
      const badBlock = badBlockmapChecksum(tmp, bf);
      if (badBlock !== -1) {
        fail(`.blockmap: checksum блока #${badBlock} не сходится с байтами установщика`);
        return 1;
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
    // П25CD-OR07: кап portable внутри цикла скачивания — огромный
    // или скомпрометированный ассет не заполняет диск CI до таймаута.
    const portableCap = Math.max(expectedSize * 4, 200 * 1024 * 1024);
    const pDl = await downloadWithRetry(portableUrl, 600000, 'Portable', portableCap, () =>
      fileSink(portableTmp, null),
    );
    if (pDl.status !== 200) {
      fail(`GET Portable ${portableUrl} вернул HTTP ${pDl.status}`);
      return 1;
    }
    const pBytes = pDl.bytes;
    if (pDl.capExceeded) {
      fail(`Portable больше капа ${portableCap} байт (${pBytes}) — скачивание остановлено`);
      return 1;
    }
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
    const repairCap = Math.max(expectedSize * 8, 400 * 1024 * 1024);
    const rDl = await downloadWithRetry(repairUrl, 600000, 'Repair', repairCap, () =>
      fileSink(repairTmp, null),
    );
    if (rDl.status !== 200) {
      fail(`GET Repair ${repairUrl} вернул HTTP ${rDl.status}`);
      return 1;
    }
    const rBytes = rDl.bytes;
    if (rDl.capExceeded) {
      fail(`Repair zip больше капа ${repairCap} байт (${rBytes}) — скачивание остановлено`);
      return 1;
    }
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
          // QC 12:04 класс ожиданий потоков: pipe не пробрасывает
          // ошибку чтения в inflate — ошибка src обязана отклонять
          // ожидание поименно, а не висеть/ронять процесс без имени.
          const inflate = entry.method === 8 ? zlib.createInflateRaw() : null;
          if (inflate) src.on('error', (e) => inflate.destroy(e));
          const stream = inflate ? src.pipe(inflate) : src;
          try {
            for await (const part of stream) {
              produced += part.length;
              if (produced > entry.uncompressed)
                throw new Error('запись больше заявленного размера: ' + entry.name);
              crc = ZipCore.crc32(part, crc);
            }
          } finally {
            src.destroy();
            if (inflate) inflate.destroy();
          }
          if (produced !== entry.uncompressed)
            throw new Error('размер записи не сходится: ' + entry.name);
          if (crc !== entry.crc) throw new Error('CRC записи не сходится: ' + entry.name);
        }
        ok(
          `Repair zip скачан и проверен: ${rBytes} байт, записей ${entries.size}, CRC всех записей сходится`,
        );
        // П23RB234 (QC 18:49): с манифестом архив привязывается поименно.
        const manifestArg = arg('--integrity-manifest');
        if (manifestArg) {
          const { repairBindingProblems, repairEntryShas } = require('./repair-binding234.cjs');
          const manifest = JSON.parse(fs.readFileSync(manifestArg, 'utf8'));
          const binding = repairBindingProblems(await repairEntryShas(repairTmp), manifest);
          if (binding.length) throw new Error(binding.join('; '));
          ok('Repair zip привязан к манифесту целостности поименно');
        }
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
    console.error(`FAIL: неожиданная ошибка: ${netErrorText(e)}`);
    process.exit(1);
  });
