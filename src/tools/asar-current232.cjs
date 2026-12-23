'use strict';
/*
 * asar-current232.cjs — сверка «текущей» упакованной копии с
 * деревом (P3 контроля качества 23 Dec 2026 03:19 CET).
 * Перепись asar и CDC-замер зеленели на локальной копии 2.3.0
 * от 13 декабря при дереве 2.3.3: версия внутри архива и
 * свежесть файла не сверялись. Здесь поименно: внутренняя
 * версия package.json архива равна версии дерева, архив не
 * старше носителя версии дерева (package.json дерева), а
 * соседний integrity.json, если лежит рядом, несёт ту же
 * версию. Свежая сборка после checkout все три держит.
 */
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const HEADER_CAP = 4 * 1024 * 1024;
const PACKAGE_CAP = 1024 * 1024;

function treeCarrier(srcRoot) {
  const file = path.join(srcRoot || SRC, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
  return { version: String(pkg.version || ''), mtimeMs: fs.statSync(file).mtimeMs };
}

// Версия из package.json внутри asar; null — записи нет.
function readAsarPackageVersion(asarPath) {
  const fd = fs.openSync(asarPath, 'r');
  try {
    const head = Buffer.alloc(16);
    if (fs.readSync(fd, head, 0, 16, 0) < 16) throw new Error('asar: файл слишком мал');
    const headerSize = head.readUInt32LE(4);
    const jsonLen = head.readUInt32LE(12);
    if (headerSize > HEADER_CAP || jsonLen > HEADER_CAP || jsonLen > headerSize - 8) {
      throw new Error('asar: заголовок сверх капа или обрезан');
    }
    const buf = Buffer.alloc(jsonLen);
    fs.readSync(fd, buf, 0, jsonLen, 16);
    const header = JSON.parse(buf.toString('utf8'));
    const entry = header?.files?.['package.json'];
    if (!entry || entry.files) return null;
    const size = entry.size;
    const offset = Number(entry.offset);
    if (!Number.isSafeInteger(size) || size < 0 || size > PACKAGE_CAP) {
      throw new Error('asar: битый размер package.json');
    }
    if (!Number.isSafeInteger(offset) || offset < 0) {
      throw new Error('asar: битый offset package.json');
    }
    const data = Buffer.alloc(size);
    fs.readSync(fd, data, 0, size, 8 + headerSize + offset);
    const pkg = JSON.parse(data.toString('utf8'));
    return typeof pkg.version === 'string' && pkg.version ? pkg.version : null;
  } finally {
    fs.closeSync(fd);
  }
}

function iso(ms) {
  return new Date(ms).toISOString();
}

// opts: expectedVersion, freshSinceMs, srcRoot — для проб;
// без opts ожидаемое берётся из дерева поименно.
function checkCurrentAsar(asarPath, opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  let carrier = null;
  if (o.expectedVersion === undefined || o.freshSinceMs === undefined) {
    try {
      carrier = treeCarrier(o.srcRoot);
    } catch (e) {
      return {
        ok: false,
        problems: ['носитель версии дерева не прочитать: ' + e.message],
        asarVersion: null,
        expectedVersion: null,
      };
    }
  }
  const expectedVersion = o.expectedVersion !== undefined ? o.expectedVersion : carrier.version;
  const freshSinceMs = o.freshSinceMs !== undefined ? o.freshSinceMs : carrier.mtimeMs;
  let stat;
  let asarVersion;
  try {
    stat = fs.statSync(asarPath);
    asarVersion = readAsarPackageVersion(asarPath);
  } catch (e) {
    return {
      ok: false,
      problems: ['asar не прочитать: ' + e.message],
      asarVersion: null,
      expectedVersion,
    };
  }
  const problems = [];
  if (asarVersion === null) {
    problems.push('в asar нет package.json с версией — упакованную копию с деревом не сверить');
  } else if (asarVersion !== expectedVersion) {
    problems.push(
      'упакованная копия устарела по версии: внутри asar ' +
        asarVersion +
        ', версия дерева ' +
        expectedVersion +
        ' — пересобери dist, замер относится не к текущему дереву',
    );
  }
  if (Number.isFinite(freshSinceMs) && stat.mtimeMs < freshSinceMs) {
    problems.push(
      'упакованная копия устарела по свежести: asar от ' +
        iso(stat.mtimeMs) +
        ', носитель версии дерева от ' +
        iso(freshSinceMs) +
        ' — пересобери dist',
    );
  }
  const sibling = path.join(path.dirname(asarPath), 'integrity.json');
  if (fs.existsSync(sibling)) {
    let siblingVersion = null;
    try {
      siblingVersion = JSON.parse(fs.readFileSync(sibling, 'utf8')).version || null;
    } catch (_e) {
      siblingVersion = null;
    }
    if (siblingVersion !== expectedVersion) {
      problems.push(
        'манифест целостности рядом с asar устарел: версия ' +
          String(siblingVersion) +
          ', версия дерева ' +
          expectedVersion +
          ' — пересобери dist',
      );
    }
  }
  return {
    ok: problems.length === 0,
    problems,
    asarVersion,
    expectedVersion,
    asarMtimeMs: stat.mtimeMs,
    freshSinceMs,
  };
}

module.exports = { checkCurrentAsar, readAsarPackageVersion, treeCarrier };
