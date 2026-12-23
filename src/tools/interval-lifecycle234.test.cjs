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
// П23IV234 остаток 23:09: поименные исключения охраны — одноразовый
// старт главного процесса и resume-таймеры озвучки (остановка в
// stop-функции того же модуля, присваивание после неё по потоку).
const GUARD_EXEMPT = new Set([
  'exe:main.js:trialValidateTimer',
  'exe:main.js:hwidRefreshTimer',
  'exe:main.js:updateCheckIntervalTimer',
  'exe:speech.js:resumeTimer',
  'web:web-ideas.js:ttsResumeTimer',
]);
function sitesIn(dir, prefix, sub, ext) {
  const out = [];
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith(ext) || name.endsWith('.min.js')) continue;
    const text = fs.readFileSync(path.join(dir, name), 'utf8');
    let lineAt = 0;
    for (const line of text.split('\n')) {
      const curAt = lineAt;
      lineAt += line.length + 1;
      const t = line.trim();
      if (t.startsWith('//') || t.startsWith('*')) continue;
      const m = /(?:([A-Za-z_$][\w$]*)\s*(?:\/\*[^*]*\*\/\s*)?=\s*)?setInterval\s*\(/.exec(line);
      if (!m) continue;
      if (/typeof setInterval/.test(line) && !/=\s*setInterval\s*\(/.test(line)) continue; // П23IV234 остаток 23:09: создание в одной строке с проверкой типа видно
      const handle = m[1] || 'bare';
      if (handle !== 'bare') {
        const clearRe = new RegExp('clearInterval\\(\\s*(?:[\\w$.]+\\.)?' + handle + '\\s*\\)');
        assert.ok(
          clearRe.test(text),
          'интервал без парной остановки в том же файле: ' + name + ':' + handle,
        );
      }
      if (
        handle !== 'bare' &&
        !/\b(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*=\s*setInterval/.test(line)
      ) {
        const at = curAt;
        const win =
          text.slice(Math.max(0, at - 1200), at) + line.slice(0, line.indexOf('setInterval'));
        const guarded =
          new RegExp('clearInterval\\(\\s*(?:[\\w$.]+\\.)?' + handle + '\\s*\\)').test(win) ||
          new RegExp('(?:if\\s*\\(|&&|\\|\\|)\\s*!?\\s*(?:[\\w$.]+\\.)?' + handle + '\\b').test(
            win,
          ) ||
          /stop\w*\(\s*\)/.test(win) ||
          GUARD_EXEMPT.has(prefix + ':' + name + ':' + handle);
        assert.ok(guarded, 'интервал без охраны перед пересозданием: ' + name + ':' + handle);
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
  // П23IV234 остаток 23:09: сгенерированные страницы seo/tanks поименно —
  // ровно один интервал ручкой swTimer с парной остановкой на страницу.
  let genPages = 0;
  for (const sub of ['seo', 'tanks']) {
    const dir = path.join(WEB, sub);
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir).sort()) {
      if (!name.endsWith('.html')) continue;
      const text = fs.readFileSync(path.join(dir, name), 'utf8');
      const found = [...text.matchAll(/([A-Za-z_$][\w$]*)\s*=\s*setInterval\s*\(/g)];
      assert.equal(
        found.length,
        1,
        'страница ' + sub + '/' + name + ': интервалов ' + found.length,
      );
      assert.equal(found[0][1], 'swTimer', 'страница ' + sub + '/' + name + ': ручка не swTimer');
      assert.ok(
        /clearInterval\(\s*swTimer\s*\)/.test(text),
        'страница ' + sub + '/' + name + ': нет остановки swTimer',
      );
      genPages++;
    }
  }
  assert.ok(genPages >= 49, 'сгенерированных страниц меньше 49: ' + genPages);
});
