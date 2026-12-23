// П23IV234 сторож жизненного цикла интервалов (QC 16:24): каждое
// место запуска setInterval в исходниках exe и сайта поименно в
// белом списке с ручкой; новое место без ручки и охраны краснит,
// исчезнувшее место тоже краснит (список не врёт). Единственное
// безручечное место — секундный локальный тик, живёт срок документа.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const SRC = path.join(__dirname, '..');
const WEB =
  [
    path.join(SRC, '..', '..', 'blitz-stats-web'),
    path.join(SRC, '..', '..', '..', 'blitz-stats-web'),
  ].find((d) => fs.existsSync(path.join(d, 'web-blitz.js'))) ||
  path.join(SRC, '..', '..', 'blitz-stats-web');
const ALLOWED = new Set([
  'exe:main.js:logSummaryTimer',
  'exe:main.js:diagIntervalTimer',
  'exe:main.js:licenseValidateTimer',
  'exe:main.js:trialValidateTimer',
  'exe:main.js:hwidRefreshTimer',
  'exe:main.js:gameTopmostTimer',
  'exe:main.js:heartbeatTimer',
  'exe:main.js:updateCheckIntervalTimer',
  'exe:section-a13-main.js:timer',
  'exe:renderer/cmdk-palette232.js:iv232',
  'exe:renderer/keyboard230-view.js:modalWatchTimer',
  'exe:renderer/local-tick232.js:bare',
  'exe:renderer/speech.js:resumeTimer',
  'web:cmdk-palette-web232.js:ivSes232',
  'web:cmdk-palette-web232.js:iv232',
  'web:deeplink-tank-web232.js:iv',
  'web:web-blitz.js:leaderHeartbeatTimer',
  'web:web-blitz.js:autoUpdateTimer',
  'web:web-blitz.js:diagTimer',
  'web:web-features.js:iv',
  'web:web-ideas.js:ttsResumeTimer',
]);
function sitesIn(dir, prefix, sub) {
  const out = [];
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith('.js') || name.endsWith('.min.js')) continue;
    const text = fs.readFileSync(path.join(dir, name), 'utf8');
    for (const line of text.split('\n')) {
      const t = line.trim();
      if (t.startsWith('//') || t.startsWith('*')) continue;
      const m = /(?:([A-Za-z_$][\w$]*)\s*(?:\/\*[^*]*\*\/\s*)?=\s*)?setInterval\s*\(/.exec(line);
      if (!m) continue;
      if (/typeof setInterval/.test(line)) continue;
      out.push(prefix + ':' + (sub ? sub + '/' : '') + name + ':' + (m[1] || 'bare'));
    }
  }
  return out;
}
function check(sites) {
  for (const s of sites)
    assert.ok(ALLOWED.has(s), 'новый интервал без ручки/охраны в белом списке: ' + s);
  for (const a of ALLOWED)
    assert.ok(sites.includes(a), 'интервал из белого списка исчез, список устарел: ' + a);
  return sites.length;
}
test('П23IV234 все интервалы exe+web поименно с ручками, новый краснит', (t) => {
  if (!fs.existsSync(WEB)) return t.skip('второе дерево не найдено рядом (blitz-stats-web)');
  const sites = [
    ...sitesIn(SRC, 'exe', ''),
    ...sitesIn(path.join(SRC, 'renderer'), 'exe', 'renderer'),
    ...sitesIn(WEB, 'web', ''),
  ];
  assert.equal(check(sites), 21);
  assert.throws(() => check([...sites, 'exe:main.js:bare']), /новый интервал/);
  assert.throws(() => check(sites.slice(1)), /исчез/);
});
