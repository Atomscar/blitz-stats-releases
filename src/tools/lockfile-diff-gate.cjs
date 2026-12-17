// lockfile-diff-gate.cjs — methods36-C M6: slopsquat/typosquat
// edit-distance гейт + блокирующий review нового пакета.
// Новый пакет в lockfile обязан: не быть похожим (edit-distance <=2)
// на популярный пакет, иметь запись review (возраст/загрузки/лицензия)
// в tools/new-package-review.json. CLI:
//   node tools/lockfile-diff-gate.cjs <old-lock.json> <new-lock.json>
// Exit 1 — новый пакет без review или похожий на популярный.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const POPULAR = [
  'react',
  'lodash',
  'express',
  'axios',
  'electron',
  'typescript',
  'webpack',
  'vite',
  'jest',
  'vitest',
  'playwright',
  'puppeteer',
  'chalk',
  'debug',
  'semver',
  'zod',
  'hono',
  'discord-rpc',
  'tesseract.js',
  'electron-updater',
  'javascript-obfuscator',
];

function editDistance(a, b) {
  const s = String(a);
  const t = String(b);
  const dp = Array.from({ length: s.length + 1 }, (_, i) => [i, ...Array(t.length).fill(0)]);
  for (let j = 0; j <= t.length; j++) dp[0][j] = j;
  for (let i = 1; i <= s.length; i++) {
    for (let j = 1; j <= t.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (s[i - 1] === t[j - 1] ? 0 : 1),
      );
    }
  }
  return dp[s.length][t.length];
}

function packageNames(lock) {
  const names = new Set();
  for (const key of Object.keys((lock && lock.packages) || {})) {
    const m = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)$/.exec(key);
    if (m) names.add(m[1]);
  }
  return names;
}

function slopsquatSuspects(name) {
  const base = name.replace(/^@[^/]+\//, '');
  return POPULAR.filter((p) => p !== base && editDistance(base, p) <= 2);
}

// ПIC7-230: review — строгие типы и reviewedBy: строка '9999' не возраст,
// license числом не лицензия, анонимное review не блокирующее.
function reviewOk(review, name) {
  const entry = review && review[name];
  return (
    !!entry &&
    typeof entry.license === 'string' &&
    entry.license.trim().length > 0 &&
    typeof entry.ageDays === 'number' &&
    Number.isFinite(entry.ageDays) &&
    entry.ageDays >= 30 &&
    typeof entry.weeklyDownloads === 'number' &&
    Number.isFinite(entry.weeklyDownloads) &&
    entry.weeklyDownloads >= 1000 &&
    typeof entry.reviewedBy === 'string' &&
    entry.reviewedBy.trim().length > 0
  );
}
function lockPackages(lock) {
  return lock && typeof lock === 'object' && lock.packages && typeof lock.packages === 'object'
    ? lock.packages
    : null;
}
function keyName(key) {
  const m = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)$/.exec(key);
  return m ? m[1] : null;
}

function checkLockfileDiff(oldLock, newLock, review) {
  const problems = [];
  const oldPkgs = lockPackages(oldLock);
  const newPkgs = lockPackages(newLock);
  // ПIC7-230: отсутствующий/пустой lockfile — «не проверено», не зелёное.
  // ПLT6-230: lockfile только с root "" (0 пакетов) — тоже не проверен.
  if (!oldPkgs || !newPkgs || Object.keys(newPkgs).filter((k) => keyName(k)).length === 0) {
    problems.push('lockfile отсутствует или пуст — diff не проверен');
    return { ok: false, added: [], problems };
  }
  const before = packageNames(oldLock);
  const after = packageNames(newLock);
  const added = [...after].filter((n) => !before.has(n));
  for (const name of added) {
    const suspects = slopsquatSuspects(name);
    if (suspects.length) {
      problems.push(
        name + ': slopsquat/typosquat похож на ' + suspects.join(', ') + ' (edit-distance <=2)',
      );
    }
    if (!reviewOk(review, name)) {
      problems.push(
        name +
          ': новый пакет без блокирующего review ' +
          '(возраст>=30д, загрузки>=1000/нед, лицензия, reviewedBy) в new-package-review.json',
      );
    }
  }
  // ПIC7-230: существующий пакет тоже под гейтом — alias (name != ключ
  // node_modules), подмена version/resolved/integrity и resolved вне
  // registry.npmjs.org без review не проходят молча.
  // ПLT6-230: новый пакет обязан нести version/resolved/integrity
  // (review не заменяет сам артефакт), review с version/integrity
  // обязан совпадать с фактическими.
  for (const name of added) {
    for (const [key, entry] of Object.entries(newPkgs)) {
      if (keyName(key) !== name || !entry || typeof entry !== 'object') continue;
      if (
        typeof entry.version !== 'string' ||
        !entry.version ||
        typeof entry.resolved !== 'string' ||
        !entry.resolved ||
        typeof entry.integrity !== 'string' ||
        !/^sha512-[A-Za-z0-9+/]+={0,2}$/.test(entry.integrity)
      ) {
        problems.push(key + ': новый пакет без version/resolved/integrity sha512');
      }
      const rev = review && review[name];
      if (
        rev &&
        ((rev.version != null && rev.version !== entry.version) ||
          (rev.integrity != null && rev.integrity !== entry.integrity))
      ) {
        problems.push(key + ': review не совпадает с version/integrity нового пакета');
      }
    }
  }
  for (const [key, entry] of Object.entries(newPkgs)) {
    const name = keyName(key);
    if (!name) continue;
    // ПLT6-230: entry-строка/мусор вместо объекта — подмена, не skip.
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      problems.push(key + ': entry пакета не объект');
      continue;
    }
    const reviewed = reviewOk(review, name) || reviewOk(review, entry.name);
    if (entry.name != null && entry.name !== name && !reviewed) {
      problems.push(
        key + ': npm alias name=' + entry.name + ' != ' + name + ' без блокирующего review',
      );
    }
    if (typeof entry.resolved === 'string' && entry.resolved) {
      let url = null;
      try {
        url = new URL(entry.resolved);
      } catch {
        url = null;
      }
      // ПLT6-230: http:// — downgrade, review его не лечит.
      if (!url || url.protocol !== 'https:') {
        problems.push(key + ': resolved не https (' + entry.resolved + ')');
      } else if (url.host !== 'registry.npmjs.org' && !reviewed) {
        problems.push(key + ': resolved вне registry.npmjs.org (' + entry.resolved + ')');
      }
    }
    const prev = oldPkgs[key];
    if (prev && typeof prev === 'object') {
      // ПLT6-230: review не вечное — изменение существующего пакета
      // проходит только с review, привязанным к НОВЫМ version+integrity
      // (запись review обновляется вместе с пакетом).
      const rev = review && (review[name] || review[entry.name]);
      const bound =
        reviewed && rev && rev.version === entry.version && rev.integrity === entry.integrity;
      for (const field of ['name', 'version', 'resolved', 'integrity']) {
        if (prev[field] === entry[field]) continue;
        if (field === 'name' ? reviewed : bound) continue;
        problems.push(
          key +
            ': существующий пакет изменён (' +
            field +
            ': ' +
            prev[field] +
            ' -> ' +
            entry[field] +
            ') без review, привязанного к новым version+integrity',
        );
      }
    }
  }
  return { ok: problems.length === 0, added, problems };
}

if (require.main === module) {
  const [oldPath, newPath] = process.argv.slice(2);
  if (!oldPath || !newPath) {
    console.error('usage: node tools/lockfile-diff-gate.cjs <old-lock.json> <new-lock.json>');
    process.exit(2);
  }
  let review = {};
  try {
    review = JSON.parse(fs.readFileSync(path.join(__dirname, 'new-package-review.json'), 'utf8'));
  } catch (e) {
    // нет review-файла — каждый новый пакет упадёт честно ниже
    console.error('review-файл не читается (' + e.message + '): review считается пустым');
  }
  const r = checkLockfileDiff(
    JSON.parse(fs.readFileSync(oldPath, 'utf8')),
    JSON.parse(fs.readFileSync(newPath, 'utf8')),
    review,
  );
  console.log(
    'новых пакетов: ' + r.added.length + (r.added.length ? ' (' + r.added.join(', ') + ')' : ''),
  );
  for (const p of r.problems) console.log('FAIL ' + p);
  process.exit(r.ok ? 0 : 1);
}

module.exports = { editDistance, packageNames, slopsquatSuspects, checkLockfileDiff };
