// frontF-security230.test.cjs — фронт F 2.3.0: supply chain / CI gates /
// false-green. Новые классы (не дубли serial-scrub/semgrep/html-taint):
// 1) Authorization=Basic <v> — значение после схемы не остаётся;
// 2) DSN/userinfo в discord/screenshot скрабберах, application_id в replay;
// 3) ScanCode: scan_errors и 0 выражений — не PASS, SPDX-поле проверяется;
// 4) redos-гейт: ненулевой exit regexploit и 0 литералов — не PASS;
// 5) collectReplayPaths: symlink-папка не разворачивается наружу,
//    файл >64 МБ не берётся в импорт (кап до readFileSync в main);
// 6) CI: regexploit без || true, fuzz-пин regexploit, persist-credentials.
// Синтетика, известные значения. Запуск: node --test tools/frontF-security230.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('F1/F2 scrub: Authorization=Basic, DSN, application_id не протекают', () => {
  const cases = [
    ['diag2', require('../diagnostics-core2.js').scrubText, 'authorization=Basic SYNQ8'],
    [
      'diagsec',
      (s) => require('../diag-sections-core230.js').clean(s, 10000),
      'Authorization: Basic SYNQ7',
    ],
    [
      'diagsec-eq',
      (s) => require('../diag-sections-core230.js').clean(s, 10000),
      'authorization=Basic SYNQ8',
    ],
    [
      'wiring',
      (s) => require('../wiring-diag230.js').scrubErrorText(new Error(s)),
      'authorization=Basic SYNQ8',
    ],
    ['discord-eq', require('../discord-activity.js').scrubSecretText, 'authorization=Basic SYNQ8'],
    [
      'discord-dsn',
      require('../discord-activity.js').scrubSecretText,
      'postgres://user:SYNQ9@db.test:5432/x',
    ],
    [
      'discord-userinfo',
      require('../discord-activity.js').scrubSecretText,
      'https://user:SYNQ10@x.test/p',
    ],
    [
      'discord-sentry',
      require('../discord-activity.js').scrubSecretText,
      'dsn=https://SYNQ11@o1.ingest.test/2',
    ],
    [
      'shot-dsn',
      require('../screenshot230.js').scrubScreenshotText,
      'postgres://user:SYNQ9@db.test:5432/x',
    ],
    [
      'shot-userinfo',
      require('../screenshot230.js').scrubScreenshotText,
      'https://user:SYNQ10@x.test/p',
    ],
    [
      'replay-appid',
      require('../replay-source-core230.js').scrubSecretText,
      '?application_id=SYNQ16&x=1',
    ],
    ['a4-bearer', require('../section-a4-core3.js').stripSecrets, 'Bearer SYNQ14'],
  ];
  for (const [name, fn, input] of cases) {
    const out = String(fn(input));
    assert.ok(!/SYNQ\d+/.test(out), name + ' leak: ' + out);
  }
  // Allowlist жив: author/tokenCount не режутся новыми правилами.
  const alive = require('../diagnostics-core2.js').scrubText('author=ALIVE1 tokenCount=ALIVE2');
  assert.ok(alive.includes('ALIVE1') && alive.includes('ALIVE2'), alive);
});

test('F3 ScanCode verdict: ошибки скана и пустые выражения — не PASS', () => {
  const { scancodeVerdict } = require('./security-ci230.cjs');
  assert.equal(
    scancodeVerdict({ files: [{ path: 'a', license_expressions: ['mit'], scan_errors: ['boom'] }] })
      .ok,
    false,
    'scan_errors игнорировались',
  );
  assert.equal(
    scancodeVerdict({ files: [{ path: 'a', license_expressions: [] }] }).ok,
    false,
    '0 выражений при файлах — зелёный',
  );
  assert.equal(
    scancodeVerdict({
      files: [{ path: 'a', license_expression_spdx: 'LGPL-2.1-only AND GPL-3.0-only' }],
    }).ok,
    false,
    'SPDX-поле не проверялось',
  );
  assert.equal(
    scancodeVerdict({ files: [{ path: 'a', detected_license_expression_spdx: 'GPL-2.0-only' }] })
      .ok,
    false,
  );
  assert.equal(
    scancodeVerdict({ files: [{ path: 'a', license_expressions: ['mit'] }] }).ok,
    true,
    'чистый mit остаётся зелёным',
  );
});

test('F4 redos verdict: exit!=0 и 0 литералов — не PASS', () => {
  const { regexploitVerdict } = require('./redos-gate230.cjs');
  assert.equal(typeof regexploitVerdict, 'function', 'нет чистого вердикта redos');
  assert.equal(regexploitVerdict({ status: 2, stdout: '', stderr: 'crash', count: 10 }).ok, false);
  assert.equal(regexploitVerdict({ status: 0, stdout: '', stderr: '', count: 0 }).ok, false);
  assert.equal(
    regexploitVerdict({ status: 0, stdout: 'Redos(starriness=2)', stderr: '', count: 10 }).ok,
    false,
  );
  assert.equal(regexploitVerdict({ status: 0, stdout: '', stderr: '', count: 10 }).ok, true);
  // Ф57-F: одна находка = две строки вывода, счёт — записи, не строки.
  const oneRecord = regexploitVerdict({
    status: 0,
    stdout: 'Redos(starriness=3)\nWorst-case complexity: 3 (cubic)',
    stderr: '',
    count: 10,
  });
  assert.equal(oneRecord.ok, false);
  assert.match(oneRecord.reason, /находки ReDoS: 1$/);
  // Ф57-F: нераспарсенные паттерны считаются и видны, не молчат.
  const withParse = regexploitVerdict({
    status: 0,
    stdout: 'Error parsing: (?<name>a)\nError parsing: \\p{L}',
    stderr: '',
    count: 10,
  });
  assert.equal(withParse.parseErrors, 2);
});

test('F5 collectReplayPaths: symlink-папка наружу и >64МБ не берутся', () => {
  const { collectReplayPaths } = require('../replay-source230.js');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'frontF-'));
  try {
    const outside = path.join(root, 'outside');
    const drop = path.join(root, 'drop');
    fs.mkdirSync(outside);
    fs.mkdirSync(drop);
    fs.writeFileSync(path.join(outside, 'evil.wotbreplay'), 'x');
    fs.writeFileSync(path.join(drop, 'ok.wotbreplay'), 'x');
    const big = path.join(drop, 'big.wotbreplay');
    fs.writeFileSync(big, 'x');
    fs.truncateSync(big, 64 * 1024 * 1024 + 1);
    let linked = true;
    try {
      fs.symlinkSync(outside, path.join(drop, 'linkdir'), 'junction');
    } catch {
      linked = false;
    }
    const r = collectReplayPaths([drop], fs);
    const names = r.files.map((f) => path.basename(f));
    assert.ok(names.includes('ok.wotbreplay'), names.join(','));
    assert.ok(!names.includes('big.wotbreplay'), 'big >64МБ взят: ' + names.join(','));
    if (linked)
      assert.ok(
        !names.includes('evil.wotbreplay'),
        'symlink-папка развёрнута: ' + r.files.join(','),
      );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('F6 CI desktop: regexploit без || true, пин в fuzz, persist-credentials', () => {
  const wf = path.join(__dirname, '..', '..', '.github', 'workflows');
  const extra = fs.readFileSync(path.join(wf, 'security-extra-nightly.yml'), 'utf8');
  assert.ok(!/^\s*regexploit[^\n]*\|\|\s*true/m.test(extra), 'regexploit с маскировкой краша');
  assert.ok(/test -s regex-list\.txt/.test(extra), 'пустой regex-list не падает');
  const fuzz = fs.readFileSync(path.join(wf, 'fuzz-nightly230.yml'), 'utf8');
  assert.ok(!/pip install regexploit\s*$/m.test(fuzz), 'regexploit без пина в fuzz');
  assert.ok(!/jsdom@27\s*$/m.test(fuzz), 'jsdom@27 — плавающий major');
  for (const f of fs
    .readdirSync(wf)
    .filter((x) => /\.ya?ml$/.test(x) /* П23WF234 оба расширения */)) {
    const t = fs.readFileSync(path.join(wf, f), 'utf8');
    const checkouts = (t.match(/uses:\s*actions\/checkout@/g) || []).length;
    const persist = (t.match(/^\s*persist-credentials:\s*false/gm) || []).length;
    // Фаза32 H: поименные исключения зеркала канала — job, пушащие
    // в main (beta.yml / latest.yml), токен нужен именно там;
    // persist-credentials: true допустим только в этих двух файлах
    // и только с комментарием-причиной.
    const pushJobs = ['beta-channel.yml', 'build-release.yml'].includes(f)
      ? (t.match(/^\s*persist-credentials:\s*true # job пушит в main/gm) || []).length
      : 0;
    assert.equal(persist + pushJobs, checkouts, f + ': checkout без persist-credentials: false');
  }
});

test('F7 external-tools: пустые правила/цель и IPv6 localhost', () => {
  const { evaluateTool, isLocalhostTarget } = require('./external-tools-gate.cjs');
  const base = { tool: 'opengrep', binPath: 'opengrep', binExists: true, version: '2.1.0' };
  assert.equal(
    evaluateTool({
      ...base,
      rulesPath: 'r.yml',
      rulesExists: true,
      rulesEmpty: true,
      target: 'src',
    }).status,
    'skip',
    'пустой файл правил — ready',
  );
  assert.equal(
    evaluateTool({
      ...base,
      rulesPath: 'r.yml',
      rulesExists: true,
      target: 'nope',
      targetExists: false,
    }).status,
    'skip',
    'несуществующая цель — ready',
  );
  assert.equal(isLocalhostTarget('http://[::1]:8080/'), true, 'IPv6 localhost отклонён');
  assert.equal(isLocalhostTarget('http://127.0.0.1.evil.test/'), false);
});

test('F8 IPC: виджет не меняет autostart/closeBehavior, панель — да', () => {
  const core = require('../main-core4-230.js');
  assert.equal(typeof core.rejectedSettingsFields, 'function', 'нет field-allowlist по окну');
  assert.deepEqual(core.rejectedSettingsFields('widget', ['autostart']), ['autostart']);
  assert.deepEqual(core.rejectedSettingsFields('widget', ['closeBehavior']), ['closeBehavior']);
  assert.deepEqual(core.rejectedSettingsFields('widget', ['widgetOpacity']), []);
  assert.deepEqual(
    core.rejectedSettingsFields('widget-settings', ['autostart', 'closeBehavior']),
    [],
  );
  assert.deepEqual(core.rejectedSettingsFields('widget-settings', ['apiKey']), ['apiKey']);
  assert.deepEqual(core.rejectedSettingsFields('main', ['apiKey']), []);
});
