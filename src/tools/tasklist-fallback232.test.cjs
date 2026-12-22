// Детектор смысла запасной проверки tasklist (контроль качества
// 21 Dec 2026 23:43 CET): шаблон обязан совпадать с реалистичной
// строкой tasklist (имя, PID, сеанс, память), а не только с голым
// именем, которого tasklist не печатает. Проверяется смысл шаблона
// на строках, а не наличие токенов в тексте.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');

// Реалистичные строки `tasklist /FI "IMAGENAME eq Blitz Stats.exe" /NH`.
const RUNNING = 'Blitz Stats.exe               12345 Console                    1    234 567 K';
const NO_TASKS = 'INFO: No tasks are running which match the specified criteria.';
const OTHER_IMAGE = 'Blitz Stats.exe.bak           12345 Console                    1    234 567 K';
const PREFIXED = 'NotBlitz Stats.exe            12345 Console                    1    234 567 K';

function patternsFrom(file) {
  const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const found = [...text.matchAll(/\$\$o -match \$\\'(.+?)\$\\'/g)].map((m) => m[1]); // NSIS $\' — кавычка PowerShell
  return found;
}

function check(patterns, label) {
  assert.ok(patterns.length > 0, `${label}: шаблон fallback tasklist не найден поименно`);
  for (const pattern of patterns) {
    const re = new RegExp(pattern);
    assert.ok(
      re.test(RUNNING),
      `${label}: шаблон ${pattern} не совпал с реалистичной строкой tasklist`,
    );
    assert.ok(!re.test(NO_TASKS), `${label}: шаблон ${pattern} совпал со строкой отсутствия задач`);
    assert.ok(!re.test(OTHER_IMAGE), `${label}: шаблон ${pattern} совпал с чужим образом .bak`);
    assert.ok(!re.test(PREFIXED), `${label}: шаблон ${pattern} совпал с чужим образом с префиксом`);
  }
}

test('fallback tasklist: все три копии совпадают с реалистичной строкой', () => {
  const installer = patternsFrom('installer.nsi');
  const portable = patternsFrom('portable.nsi');
  assert.equal(installer.length, 2, 'установщик и деинсталлятор — ровно две копии шаблона');
  assert.equal(portable.length, 1, 'переносной вариант — ровно одна копия шаблона');
  check(installer, 'installer.nsi');
  check(portable, 'portable.nsi');
});

test('seeded-мутация: старый шаблон с якорем конца строки красный', () => {
  assert.throws(() => check(['^Blitz Stats\\.exe$'], 'seeded'), /не совпал с реалистичной строкой/);
});
