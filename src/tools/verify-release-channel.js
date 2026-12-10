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
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

function arg(name) {
  const i = process.argv.indexOf(name);
  return i === -1 ? null : process.argv[i + 1];
}

const latestYmlPath = arg('--latest-yml');
const version = arg('--version');
const repo = arg('--repo') || 'Atomscar/blitz-stats-releases';
if (!latestYmlPath || !version) {
  console.error(
    'usage: node verify-release-channel.js --latest-yml <latest.yml> --version <X.Y.Z> [--repo <owner/repo>]',
  );
  process.exit(2);
}
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.error(`ERROR: version '${version}' — не semver X.Y.Z`);
  process.exit(1);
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

// --- 1) Разбор latest.yml (минимальный парсер именно этого формата) ---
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

if (pathMatch && pathMatch[1] !== installerName) {
  fail(`latest.yml: path=${pathMatch[1]}, ожидалось ${installerName}`);
} else if (pathMatch) ok(`path=${installerName}`);

const fileSha = shaMatches.length >= 1 ? shaMatches[0][2] : null;
const topSha = shaMatches.length >= 2 ? shaMatches[1][2] : null;
if (!fileSha || !topSha) fail('latest.yml: нет sha512 (нужны files[].sha512 и верхний sha512)');
else if (fileSha !== topSha)
  fail(`latest.yml: files[].sha512 (${fileSha}) != верхний sha512 (${topSha})`);
else ok('sha512 в files[] и верхний совпадают');

const expectedSize = sizeMatch ? Number(sizeMatch[1]) : null;
if (!sizeMatch) fail('latest.yml: нет files[].size');
else if (!(expectedSize > 50_000_000))
  fail(`latest.yml: подозрительный размер установщика ${expectedSize} байт (ожидалось ~90 МБ)`);
else ok(`files[].size=${expectedSize} байт`);

if (failures.length > 0) {
  console.error(`\nИТОГО: ${failures.length} ошибок в latest.yml — канал НЕ обновлять.`);
  process.exit(1);
}

async function headOk(url) {
  // GitHub отдаёт /releases/download/... через 302 на объектное
  // хранилище, поэтому обязательно следовать редиректам.
  const res = await fetch(url, { method: 'HEAD', redirect: 'follow' });
  return res.status;
}

async function main() {
  // --- 2) HEAD 200 по files[].url ---
  let status;
  try {
    status = await headOk(expectedUrl);
  } catch (e) {
    fail(`HEAD ${expectedUrl} — ошибка сети: ${e.message}`);
    process.exit(1);
  }
  if (status !== 200) {
    fail(
      `HEAD ${expectedUrl} вернул HTTP ${status}, ожидалось 200 (ассет недоступен — OTA сломается)`,
    );
    process.exit(1);
  }
  ok(`HEAD ${expectedUrl} -> 200`);

  // --- 3) Скачивание по files[].url и сверка sha512/размера ---
  // Стриминг: sha512 считается на лету, 92 МБ не держатся в памяти.
  const tmp = path.join(os.tmpdir(), `blitz-verify-${version}.exe`);
  console.log(`Скачиваю ${expectedUrl} ...`);
  const res = await fetch(expectedUrl, { redirect: 'follow' });
  if (!res.ok) {
    fail(`GET ${expectedUrl} вернул HTTP ${res.status}`);
    process.exit(1);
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
    process.exit(1);
  }
  ok(`sha512 скачанного установщика совпадает с latest.yml`);
  if (bytes !== expectedSize) {
    fail(`размер скачанного установщика ${bytes} != ${expectedSize} в latest.yml`);
    process.exit(1);
  }
  ok(`размер скачанного установщика ${bytes} байт совпадает`);
  fs.unlinkSync(tmp);
  console.log(`\nИТОГО: релиз ${version} проверен — канал можно обновлять.`);
}

main().catch((e) => {
  console.error(`FAIL: неожиданная ошибка: ${e && e.stack ? e.stack : e}`);
  process.exit(1);
});
