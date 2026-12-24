'use strict';
/* П24PG234 (QC 07:49): грамматика процента rollout одна во всех
 * инструментах канала. Известные значения исполнением настоящего кода:
 * канонические 0/1/50/100 приняты, формы 050/5e1/0x32/+50/50.0/0o62/
 * 0b110010 отклонены поименно генератором, подписью, верификатором,
 * бета-генератором и парой флагов одинаково. */
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');

const CANON = '/^(0|[1-9]\\d*)$/';
const NON_CANON = ['050', '5e1', '0x32', '+50', '50.0', '0o62', '0b110010'];
const sha = Buffer.alloc(64, 7).toString('base64');
const manifest = (pct) =>
  [
    'version: 2.3.4',
    'files:',
    '  - url: https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.3.4/BlitzStats-Setup-2.3.4.exe',
    '    sha512: ' + sha,
    '    size: 132967355',
    '    blockMapSize: 140169',
    'path: BlitzStats-Setup-2.3.4.exe',
    'sha512: ' + sha,
    'stagingPercentage: ' + pct,
    'releaseDate: 2026-12-22T00:00:00.000Z',
    'releaseNotes: "тест"',
    '',
  ].join('\n');

function checkSources(sources) {
  for (const [name, text] of Object.entries(sources)) {
    assert.ok(text.includes('П24PG234'), name + ': ремонт грамматики процента снят');
    assert.ok(text.includes(CANON), name + ': каноническая форма процента снята');
  }
}

test('П24PG234: восемь форм процента — один вердикт всех инструментов канала', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pct234-'));
  const yml = path.join(dir, 'latest.yml');
  const sig = yml + '.sig';
  fs.writeFileSync(sig, Buffer.alloc(64, 1).toString('base64') + '\n');
  const installer = path.join(dir, 'BlitzStats-Setup-2.3.4.exe');
  fs.writeFileSync(installer, 'x');
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const run = (file, args, env) =>
    spawnSync(process.execPath, [path.join(__dirname, file), ...args], {
      encoding: 'utf8',
      timeout: 20000,
      env: env || process.env,
    });
  const { makeBetaYml } = require('./make-beta-yml.cjs');

  for (const form of ['0', '1', '50', '100', ...NON_CANON]) {
    const canonical = !NON_CANON.includes(form);
    fs.writeFileSync(yml, manifest(form));
    // Подпись: каноническая форма проходит проверку манифеста и
    // останавливается только на чужом тестовом ключе.
    const sign = run('sign-latest-yml.js', ['--latest-yml', yml, '--out', sig], {
      ...process.env,
      BLITZ_CHANNEL_SIGNING_KEY: pem,
    });
    const signOut = sign.stdout + sign.stderr;
    assert.equal(
      signOut.includes('stagingPercentage не каноническое'),
      !canonical,
      'подпись, форма ' + form + ': ' + signOut,
    );
    // Верификатор перед публикацией: тот же вердикт поименно.
    const verify = run('verify-release-channel.js', [
      '--latest-yml',
      yml,
      '--latest-sig',
      sig,
      '--version',
      '2.3.4',
    ]);
    const verifyOut = verify.stdout + verify.stderr;
    assert.equal(
      verifyOut.includes('нужно каноническое целое 0..100 (П24PG234)'),
      !canonical,
      'верификатор, форма ' + form + ': ' + verifyOut,
    );
    if (canonical)
      assert.ok(
        verifyOut.includes('OK: stagingPercentage=' + form + ' '),
        'верификатор каноническая ' + form,
      );
    // Бета-генератор: неканонический процент источника не вырезает молча.
    let betaError = '';
    try {
      makeBetaYml(manifest(form), '2.3.5-beta.1', '2026-12-23T00:00:00.000Z', null);
    } catch (e) {
      betaError = e.message;
    }
    assert.equal(
      betaError.includes('каноническое целое 0..100 (П24PG234)'),
      !canonical,
      'бета-генератор, форма ' + form + ': ' + betaError,
    );
    // Генератор манифеста: --staging-percentage той же формой.
    const make = run('make-latest-yml.js', [
      '--installer',
      installer,
      '--url',
      'https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.3.4/BlitzStats-Setup-2.3.4.exe',
      '--out',
      path.join(dir, 'out.yml'),
      '--staging-percentage',
      form,
    ]);
    assert.equal(
      (make.stdout + make.stderr).includes('--staging-percentage must be an integer'),
      !canonical,
      'генератор, форма ' + form + ': ' + make.stdout + make.stderr,
    );
    // Флаги канала: --pct той же формой (ступени 0/1/50/100 валидны).
    const flags = run('flags-channel230.cjs', ['--pct', form, '--version', '2.3.4']);
    assert.equal(
      (flags.stdout + flags.stderr).includes('--pct нужно каноническое'),
      !canonical,
      'flags --pct, форма ' + form + ': ' + flags.stdout + flags.stderr,
    );
  }

  // Пара флагов: JSON-число 5e1 парсится в 50, но формой канала не
  // является; каноническая пара зелёная поименно.
  fs.writeFileSync(yml, manifest('50'));
  for (const [token, bad] of [
    ['50', false],
    ['5e1', true],
    ['50.0', true],
  ]) {
    const flagsPath = path.join(dir, 'flags.json');
    fs.writeFileSync(flagsPath, '{"rollout":{"version":"2.3.4","currentPct":' + token + '}}');
    const verify = run('verify-release-channel.js', [
      '--latest-yml',
      yml,
      '--latest-sig',
      sig,
      '--version',
      '2.3.4',
      '--flags',
      flagsPath,
    ]);
    const out = verify.stdout + verify.stderr;
    assert.equal(
      out.includes('пара канала: flags currentPct=' + token + ' — нужно каноническое'),
      bad,
      'пара флагов, токен ' + token + ': ' + out,
    );
    if (!bad) assert.ok(out.includes('OK: пара канала: ступень flags = stagingPercentage 50'));
  }
});

test('П24PG234: сторож источников и seeded-мутация грамматики', () => {
  const names = [
    'make-latest-yml.js',
    'sign-latest-yml.js',
    'verify-release-channel.js',
    'make-beta-yml.cjs',
    'flags-channel230.cjs',
  ];
  const sources = {};
  for (const name of names) sources[name] = fs.readFileSync(path.join(__dirname, name), 'utf8');
  // Зеркала сайта, если дерево рядом (в удалённом репозитории его нет).
  const webTools = path.join(__dirname, '..', '..', '..', 'blitz-stats-web', 'tools');
  for (const name of ['sign-latest-yml.js', 'make-latest-beta-yml.js']) {
    const p = path.join(webTools, name);
    if (fs.existsSync(p)) sources['web/' + name] = fs.readFileSync(p, 'utf8');
  }
  checkSources(sources);
  // Seeded-мутация: возврат грамматики «только цифры» в любом месте
  // обязан краснить сторожа поименно.
  for (const name of Object.keys(sources)) {
    const mutated = { ...sources, [name]: sources[name].split(CANON).join('/^\\d+$/') };
    assert.throws(() => checkSources(mutated), undefined, 'мутация не поймана: ' + name);
  }
});
