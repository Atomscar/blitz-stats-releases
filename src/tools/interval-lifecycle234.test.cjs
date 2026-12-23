// П23IV234 сторож жизненного цикла интервалов (QC 16:24, остаток
// 20:54): каждое место setInterval в JS и HTML exe+сайта поименно в
// белом списке с ручкой и парной остановкой в том же файле; новое
// место, исчезнувшее и снятая остановка краснят. Безручечные места
// поименно: секундные тики на срок документа (exe local-tick, главное
// окно и главная страница сайта).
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
const ALLOWED = [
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
  'exe:renderer/index.html:tipAliveTimer',
  'exe:renderer/index.html:myTimer',
  'exe:renderer/index.html:tick',
  'exe:renderer/index.html:tick',
  'exe:renderer/index.html:hotkeyCaptureHeartbeat',
  'exe:renderer/index.html:hotkeyCaptureHeartbeat',
  'exe:renderer/index.html:bare',
  'exe:renderer/toast.html:countUpTimer',
  'web:cmdk-palette-web232.js:ivSes232',
  'web:cmdk-palette-web232.js:iv232',
  'web:deeplink-tank-web232.js:iv',
  'web:web-blitz.js:leaderHeartbeatTimer',
  'web:web-blitz.js:autoUpdateTimer',
  'web:web-blitz.js:diagTimer',
  'web:web-features.js:iv',
  'web:web-ideas.js:ttsResumeTimer',
  'web:404.html:swTimer',
  'web:buy.html:swTimer',
  'web:companion.html:swTimer',
  'web:eula.html:swTimer',
  'web:fair-play.html:swTimer',
  'web:health.html:swTimer',
  'web:help.html:swTimer',
  'web:index.html:tipAliveTimer',
  'web:index.html:bare',
  'web:index.html:swUpdateTimer',
  'web:index.html:iv',
  'web:index.html:inviteTimer',
  'web:not-received.html:swTimer',
  'web:privacy.html:swTimer',
  'web:terms.html:swTimer',
  'web:thank-you.html:swTimer',
];
function sitesIn(dir, prefix, sub, ext) {
  const out = [];
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith(ext) || name.endsWith('.min.js')) continue;
    const text = fs.readFileSync(path.join(dir, name), 'utf8');
    for (const line of text.split('\n')) {
      const t = line.trim();
      if (t.startsWith('//') || t.startsWith('*')) continue;
      const m = /(?:([A-Za-z_$][\w$]*)\s*(?:\/\*[^*]*\*\/\s*)?=\s*)?setInterval\s*\(/.exec(line);
      if (!m) continue;
      if (/typeof setInterval/.test(line)) continue;
      const handle = m[1] || 'bare';
      if (handle !== 'bare') {
        const clearRe = new RegExp('clearInterval\\(\\s*(?:[\\w$.]+\\.)?' + handle + '\\s*\\)');
        assert.ok(
          clearRe.test(text),
          'интервал без парной остановки в том же файле: ' + name + ':' + handle,
        );
      }
      out.push(prefix + ':' + (sub ? sub + '/' : '') + name + ':' + handle);
    }
  }
  return out;
}
function check(sites) {
  const rest = [...ALLOWED];
  for (const s of sites) {
    const i = rest.indexOf(s);
    assert.ok(i >= 0, 'новый интервал без ручки/охраны в белом списке: ' + s);
    rest.splice(i, 1);
  }
  assert.deepEqual(rest, [], 'интервалы из белого списка исчезли, список устарел: ' + rest);
  return sites.length;
}
test('П23IV234 все интервалы JS+HTML exe+web поименно с остановками', (t) => {
  if (!fs.existsSync(WEB)) return t.skip('второе дерево не найдено рядом (blitz-stats-web)');
  const sites = [
    ...sitesIn(SRC, 'exe', '', '.js'),
    ...sitesIn(path.join(SRC, 'renderer'), 'exe', 'renderer', '.js'),
    ...sitesIn(path.join(SRC, 'renderer'), 'exe', 'renderer', '.html'),
    ...sitesIn(WEB, 'web', '', '.js'),
    ...sitesIn(WEB, 'web', '', '.html'),
  ];
  assert.equal(check(sites), ALLOWED.length);
  assert.throws(() => check([...sites, 'exe:renderer/index.html:bare']), /новый интервал/);
  assert.throws(() => check(sites.slice(1)), /исчезли/);
});
