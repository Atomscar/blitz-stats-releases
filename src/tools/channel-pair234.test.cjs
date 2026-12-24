// П23CP234 (QC 00:04): сторож согласованности пары канала поименно.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
test('П23CP234 пара канала в верификаторе поименно', () => {
  const src = fs.readFileSync(path.join(__dirname, 'verify-release-channel.js'), 'utf8');
  for (const needle of ["'--flags'", 'rollout.version', 'currentPct', 'пара канала']) {
    assert.ok(src.includes(needle), 'сторож пары канала снят поименно: ' + needle);
  }
});

test('П23CP234 сторож пары подключён в workflow поименно', () => {
  const root = path.join(__dirname, '..', '..');
  if (!fs.existsSync(path.join(root, '.github/workflows/build-release.yml'))) return; // нет workflow рядом — проверка только в зеркале
  const build = fs.readFileSync(path.join(root, '.github/workflows/build-release.yml'), 'utf8');
  const verify = fs.readFileSync(path.join(root, '.github/workflows/channel-verify.yml'), 'utf8');
  for (const [label, text] of [
    ['build-release', build],
    ['channel-verify', verify],
  ]) {
    assert.ok(text.includes('пара канала согласована'), label + ': проверка пары подключена');
    assert.ok(text.includes('flags.json'), label + ': документ флагов назван');
  }
  const src = fs.readFileSync(path.join(__dirname, 'verify-release-channel.js'), 'utf8');
  assert.ok(src.includes('--flags <flags.json>'), 'подсказка использования называет --flags');
});

// П24AU234 (QC 09:19): встроенные шаги channel-verify исполняются
// дословно из workflow на мутациях — манифест без суммы/размера,
// процент 50.5, бета-канал. Логика в тесте не переписывается.
const crypto = require('node:crypto');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

function workflowText() {
  const file = path.join(__dirname, '..', '..', '.github/workflows/channel-verify.yml');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}
function extractStep(text, marker) {
  const m = text.match(
    new RegExp("node <<'" + marker + "'\\n([\\s\\S]*?)\\n\\s*" + marker + '\\b'),
  );
  assert.ok(m, 'шаг workflow не найден поименно: ' + marker);
  const lines = m[1].split('\n');
  const indent = lines[0].match(/^\s*/)[0];
  return lines.map((l) => (l.startsWith(indent) ? l.slice(indent.length) : l)).join('\n');
}
function runStep(script, files, extraEnv) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'channel-au-'));
  try {
    for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
    fs.writeFileSync(path.join(dir, 'step.js'), script);
    const r = spawnSync(process.execPath, ['step.js'], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, ...(extraEnv || {}) },
    });
    return { status: r.status, out: (r.stdout || '') + (r.stderr || '') };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const flags = (version, pctToken) =>
  '{"rollout":{"version":"' + version + '","currentPct":' + pctToken + '}}';

test('П24AU234 пара: процент канонический, версия строгий semver', (t) => {
  const text = workflowText();
  if (!text) return t.skip('channel-verify.yml рядом нет (зеркало без workflow)');
  const pair = extractStep(text, 'PAIR_EOF');
  const manifest = (version, staging) =>
    'version: ' + version + '\n' + (staging === null ? '' : 'stagingPercentage: ' + staging + '\n');
  const cases = [
    ['исправная пара 50/50 зелёная', manifest('2.3.3', '50'), flags('2.3.3', '50'), 0],
    ['без stagingPercentage пара 100 зелёная', manifest('2.3.3', null), flags('2.3.3', '100'), 0],
    ['процент 50.5 не усекается до 50', manifest('2.3.3', '50.5'), flags('2.3.3', '50'), 1],
    [
      'процент в кавычках не заменяется сотней',
      manifest('2.3.3', "'50'"),
      flags('2.3.3', '100'),
      1,
    ],
    ['процент 1000 выше капа 100', manifest('2.3.3', '1000'), flags('2.3.3', '1000'), 1],
    ['процент 050 неканонический', manifest('2.3.3', '050'), flags('2.3.3', '50'), 1],
    ['версия 2.3.3.4 не semver', manifest('2.3.3.4', '100'), flags('2.3.3.4', '100'), 1],
    ['flags currentPct 50.5 неканонический', manifest('2.3.3', '50'), flags('2.3.3', '50.5'), 1],
    ['flags currentPct 1000 выше капа', manifest('2.3.3', '100'), flags('2.3.3', '1000'), 1],
  ];
  for (const [label, yml, flagsJson, want] of cases) {
    const r = runStep(pair, { 'latest.yml': yml, 'flags.json': flagsJson });
    assert.equal(r.status === 0 ? 0 : 1, want, label + ': ' + r.out);
  }
});

test('П24AU234 пара только стабильный канал, бета не краснеет', (t) => {
  const text = workflowText();
  if (!text) return t.skip('channel-verify.yml рядом нет (зеркало без workflow)');
  const pairBlock = text.slice(text.indexOf('Pair check'), text.indexOf('Revoked list'));
  assert.ok(
    pairBlock.includes('if: $' + "{{ (inputs.channel || 'latest.yml') == 'latest.yml' }}"),
    'шаг пары не ограничен стабильным каналом поименно',
  );
  assert.ok(!text.includes('if (sha &&'), 'слабое условие суммы вернулось в workflow');
  assert.ok(!text.includes('if (size &&'), 'слабое условие размера вернулось в workflow');
});

test('П24AU234 проверка канала: сумма и размер обязательны', (t) => {
  const text = workflowText();
  if (!text) return t.skip('channel-verify.yml рядом нет (зеркало без workflow)');
  if (process.platform === 'win32') return t.skip('заглушка curl — только POSIX');
  const verify = extractStep(text, 'VERIFY_EOF');
  const asset = 'asset-bytes-au';
  const sha = crypto.createHash('sha512').update(asset).digest('base64');
  const otherSha = crypto.createHash('sha512').update('other').digest('base64');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'channel-au-bin-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'asset.bin'), asset);
  fs.mkdirSync(path.join(dir, 'bin'));
  fs.writeFileSync(
    path.join(dir, 'bin', 'curl'),
    '#!/bin/sh\nout=""\nprev=""\nfor a in "$@"; do if [ "$prev" = "-o" ]; then out="$a"; fi; prev="$a"; done\ncp "$ASSET_FIXTURE" "$out"\n',
    { mode: 0o755 },
  );
  const env = {
    PATH: path.join(dir, 'bin') + ':' + process.env.PATH,
    ASSET_FIXTURE: path.join(dir, 'asset.bin'),
  };
  const manifest = (o) =>
    'version: ' +
    (o.version || '2.3.3') +
    '\nfiles:\n  - url: https://example.com/a.exe\n' +
    (o.fileSha === null ? '' : '    sha512: ' + (o.fileSha || sha) + '\n') +
    (o.size === null ? '' : '    size: ' + (o.size || asset.length) + '\n') +
    'path: a.exe\n' +
    (o.topSha === null ? '' : 'sha512: ' + (o.topSha || sha) + '\n') +
    (o.staging ? 'stagingPercentage: ' + o.staging + '\n' : '');
  const cases = [
    ['исправный манифест зелёный CHANNEL OK', {}, 0, /CHANNEL OK/],
    ['манифест без суммы красный', { fileSha: null, topSha: null }, 1, /нет sha512 поименно/],
    ['только верхний sha512 красный', { fileSha: null }, 1, /нет sha512 поименно/],
    ['манифест без размера красный', { size: null }, 1, /нет files\[\]\.size поименно/],
    ['чужая сумма красная', { fileSha: otherSha, topSha: otherSha }, 1, /sha512 mismatch/],
    ['суммы files и верхняя разошлись', { topSha: otherSha }, 1, /!= верхний sha512/],
    ['размер не совпал', { size: asset.length + 1 }, 1, /size mismatch/],
    ['версия 2.3.3.4 красная', { version: '2.3.3.4' }, 1, /не строгий semver/],
    ['процент 50.5 красный и в бета-шаге', { staging: '50.5' }, 1, /каноническое целое 0\.\.100/],
  ];
  for (const [label, opts, want, needle] of cases) {
    const r = runStep(verify, { 'channel.yml': manifest(opts) }, env);
    assert.equal(r.status === 0 ? 0 : 1, want, label + ': ' + r.out);
    assert.match(r.out, needle, label + ': причина названа поименно');
  }
});
