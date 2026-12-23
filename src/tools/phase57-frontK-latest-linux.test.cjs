'use strict';
/* Фаза 57 фронт K: build-release #31 (run 50358620032, тег v2.3.0)
 * verify-release упал одной ошибкой: latest-linux.yml был байт-копией
 * Windows latest.yml с Setup.exe. Ремонт классом: не-Windows каналы
 * (latest-linux/latest-mac/beta-linux/beta-mac) — archived-заглушки
 * ровно 'archived: true' без payload, подписываются тем же ключом
 * (sign-latest-yml принимает только каноническую заглушку), publish
 * fallback не перезатирает копией latest.yml, verify подпись
 * заглушки проверяет. Приложение на не-Windows канал не запрашивает
 * (otaPlatformGate), заглушка его не ломает. */
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const TOOLS = __dirname;
const ROOT = path.join(TOOLS, '..', '..');
const STUB = 'archived: true\n';
const STUB_NAMES = ['latest-linux.yml', 'latest-mac.yml', 'beta-linux.yml', 'beta-mac.yml'];

function readIf(p) {
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
}

/* Копия инструмента в tmp src/tools + фейковый main.js с тестовым
 * публичным ключом (паттерн phase23-frontCN/pota2): подпись и verify
 * сверяются с тестовой парой, боевой ключ не трогается. */
function toolSandbox(t, toolName) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frontK-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const toolsDir = path.join(dir, 'src', 'tools');
  fs.mkdirSync(toolsDir, { recursive: true });
  for (const dep of [toolName, 'yaml-key230.cjs', 'pe-version230.cjs']) {
    const src = path.join(TOOLS, dep);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(toolsDir, dep));
  }
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const publicPem = publicKey.export({ type: 'spki', format: 'pem' });
  fs.writeFileSync(
    path.join(dir, 'src', 'main.js'),
    "const LATEST_YML_PUBLIC_KEY_PEM = '" + publicPem.replace(/\n/g, '\\n') + "';\n",
  );
  // П23RN234: верификатор читает журнал изменений рядом с инструментом.
  fs.writeFileSync(
    path.join(dir, 'src', 'changelog.json'),
    JSON.stringify([{ version: '2.3.0', items: ['заметка фикстуры'] }]),
  );
  const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  return { dir, tool: path.join(toolsDir, toolName), privateKey, privatePem };
}

function windowsLatestYml() {
  const sha = Buffer.alloc(64, 7).toString('base64');
  return [
    'version: 2.3.0',
    'files:',
    '  - url: https://github.com/Atomscar/blitz-stats-releases/releases/download/v2.3.0/BlitzStats-Setup-2.3.0.exe',
    `    sha512: ${sha}`,
    '    size: 90000000',
    '    blockMapSize: 123',
    'path: BlitzStats-Setup-2.3.0.exe',
    `sha512: ${sha}`,
    "releaseDate: '2026-12-18T00:00:00.000Z'",
    'releaseNotes: "• заметка фикстуры"',
    '',
  ].join('\n');
}

test('Ф57-K: workflow не копируют Windows latest в не-Windows каналы, заглушки поименно', () => {
  const buildRelease = readIf(path.join(ROOT, '.github', 'workflows', 'build-release.yml'));
  if (buildRelease) {
    assert.ok(!buildRelease.includes('cp latest.yml latest-linux.yml'), 'копия Windows в linux');
    assert.ok(!buildRelease.includes('байт-копия latest.yml'), 'комментарий про байт-копию');
    for (const name of STUB_NAMES) assert.ok(buildRelease.includes(name), name);
    assert.ok(
      buildRelease.includes('printf \'archived: true\\n\' > "$STUB"'),
      'генерация заглушек в sign-шаге',
    );
    assert.ok(
      buildRelease.includes("printf 'archived: true\\n' > latest-linux.yml"),
      'publish fallback — заглушка, не копия',
    );
  }
  const betaChannel = readIf(path.join(ROOT, '.github', 'workflows', 'beta-channel.yml'));
  if (betaChannel) {
    for (const name of ['beta-linux.yml', 'beta-mac.yml'])
      assert.ok(betaChannel.includes(name), 'beta-channel ' + name);
    assert.ok(betaChannel.includes('git add beta.yml beta.yml.sig beta-linux.yml'), 'git add');
  }
  const releaseBuild = readIf(path.join(ROOT, '.github', 'workflows', 'release-build.yml'));
  assert.ok(releaseBuild, 'release-build.yml есть в обоих деревьях');
  for (const name of STUB_NAMES) assert.ok(releaseBuild.includes(name), 'release-build ' + name);
  assert.ok(!/cp latest\.yml latest-(linux|mac)/.test(releaseBuild), 'release-build копия');
});

test('Ф57-K: sign-latest-yml подписывает каноническую заглушку, payload рядом — отказ', (t) => {
  const sb = toolSandbox(t, 'sign-latest-yml.js');
  const sign = (name, text) => {
    const yml = path.join(sb.dir, name);
    fs.writeFileSync(yml, text);
    return spawnSync(process.execPath, [sb.tool, '--latest-yml', yml, '--out', yml + '.sig'], {
      encoding: 'utf8',
      timeout: 30000,
      env: { ...process.env, BLITZ_CHANNEL_SIGNING_KEY: sb.privatePem },
    });
  };
  const okRun = sign('latest-linux.yml', STUB);
  assert.equal(okRun.status, 0, okRun.stdout + okRun.stderr);
  const sig = fs.readFileSync(path.join(sb.dir, 'latest-linux.yml.sig'), 'utf8').trim();
  assert.ok(
    crypto.verify(
      null,
      Buffer.from(STUB),
      crypto.createPublicKey(sb.privateKey),
      Buffer.from(sig, 'base64'),
    ),
    'подпись заглушки сходится с тестовым ключом',
  );
  // Seeded: archived + payload — не заглушка, подписывать нельзя.
  const seeded = sign('beta-linux.yml', STUB + 'version: 2.3.0\n');
  assert.notEqual(seeded.status, 0, seeded.stdout + seeded.stderr);
  // Windows-канал подписывается как раньше (регрессия класса).
  const win = sign('latest.yml', windowsLatestYml());
  assert.equal(win.status, 0, win.stdout + win.stderr);
});

test('Ф57-K: verify archived linux + валидная подпись — канальные OK; копия Windows — FAIL поименно', (t) => {
  const sb = toolSandbox(t, 'verify-release-channel.js');
  // Сеть в main() детерминированно режем preload-стабом fetch: канальная
  // часть до main обязана быть зелёной, единственный допустимый FAIL —
  // HEAD ассета (реальный HEAD/скачивание — CI verify-release).
  const preload = path.join(sb.dir, 'no-net.cjs');
  fs.writeFileSync(preload, 'globalThis.fetch = async () => ({ status: 404, ok: false });\n');
  const latest = windowsLatestYml();
  fs.writeFileSync(path.join(sb.dir, 'latest.yml'), latest);
  fs.writeFileSync(
    path.join(sb.dir, 'latest.yml.sig'),
    crypto.sign(null, Buffer.from(latest), sb.privateKey).toString('base64') + '\n',
  );
  const runVerify = (linuxText, linuxSig) => {
    fs.writeFileSync(path.join(sb.dir, 'latest-linux.yml'), linuxText);
    fs.writeFileSync(path.join(sb.dir, 'latest-linux.yml.sig'), linuxSig);
    const r = spawnSync(
      process.execPath,
      [
        '--require',
        preload,
        sb.tool,
        '--latest-yml',
        path.join(sb.dir, 'latest.yml'),
        '--latest-sig',
        path.join(sb.dir, 'latest.yml.sig'),
        '--latest-linux-yml',
        path.join(sb.dir, 'latest-linux.yml'),
        '--latest-linux-sig',
        path.join(sb.dir, 'latest-linux.yml.sig'),
        '--version',
        '2.3.0',
      ],
      { encoding: 'utf8', timeout: 30000 },
    );
    return { status: r.status, out: `${r.stdout || ''}\n${r.stderr || ''}` };
  };
  const stubSig = crypto.sign(null, Buffer.from(STUB), sb.privateKey).toString('base64') + '\n';
  const green = runVerify(STUB, stubSig);
  for (const line of [
    'OK: latest.yml version=2.3.0',
    'OK: files[].url — полный URL ассета релиза',
    'OK: latest.yml.sig: подпись Ed25519 сошлась',
    'OK: latest-linux.yml.sig: подпись Ed25519 сошлась',
    'OK: latest-linux.yml — archived-заглушка, Linux OTA честно отключён',
  ])
    assert.ok(green.out.includes(line), line + '\n' + green.out);
  const greenFails = green.out.split('\n').filter((l) => l.startsWith('FAIL:'));
  assert.ok(
    greenFails.every((l) => l.includes('HEAD https://')),
    'канальных FAIL нет, только сетевой HEAD: ' + greenFails.join(' | '),
  );
  // Seeded: копия Windows latest в linux — та самая ошибка #31.
  const winSig = crypto.sign(null, Buffer.from(latest), sb.privateKey).toString('base64') + '\n';
  const seeded = runVerify(latest, winSig);
  assert.equal(seeded.status, 1, seeded.out);
  assert.ok(seeded.out.includes('latest-linux.yml указывает на Windows Setup.exe'), seeded.out);
  // Seeded: заглушка с чужой подписью — FAIL подписи поименно.
  const badSig = Buffer.alloc(64, 1).toString('base64') + '\n';
  const bad = runVerify(STUB, badSig);
  assert.equal(bad.status, 1, bad.out);
  assert.ok(bad.out.includes('latest-linux.yml.sig: подпись Ed25519 не сошлась'), bad.out);
});
