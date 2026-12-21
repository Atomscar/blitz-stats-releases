// Детектор состава канала против настроек (контроль качества 21 Dec 2026 20:15 CET):
// галочка бета-канала не может быть доступна, пока в канале нет beta.yml.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const ROOT = path.join(SRC, '..');

function check(html, channelFiles) {
  const m = html.match(/<input[^>]*id="inBetaChannel"[^>]*>/);
  assert.ok(m, 'галочка бета-канала не найдена поименно');
  const enabled = !/\bdisabled\b/.test(m[0]);
  if (enabled) {
    assert.ok(channelFiles.includes('beta.yml'), 'бета-галочка доступна, а beta.yml в канале нет');
    assert.ok(
      channelFiles.includes('beta.yml.sig'),
      'бета-галочка доступна, а beta.yml.sig в канале нет',
    );
  }
}

test('бета-галочка честно недоступна без beta.yml в канале', () => {
  const html = fs.readFileSync(path.join(SRC, 'renderer/index.html'), 'utf8');
  const channelFiles = fs
    .readdirSync(ROOT)
    .filter((f) => f.endsWith('.yml') || f.endsWith('.yml.sig'));
  check(html, channelFiles);
});

test('seeded-мутация: включённая галочка без beta.yml красная', () => {
  assert.throws(
    () => check('<input type="checkbox" id="inBetaChannel">', ['latest.yml', 'latest.yml.sig']),
    /beta\.yml в канале нет/,
  );
});
