'use strict';
/* П23PB232: бюджет длины пути установщика (P2 контроля качества
 * 09:59 CET 23 Dec 2026). Предел папки 200 символов обещал бюджет
 * 240, но самая глубокая вложенность распакованной части — 100
 * символов, и при папке 200 самый глубокий файл в папке неполной
 * установки лежит на 318 символах — выше классического предела
 * Windows 260; политику длинных путей установщик не проверял, и
 * папка 160–200 символов проходила проверку, а на машине с
 * выключенной политикой установка падала уже после неё.
 * Ремонт: папка длиннее бюджета классического предела принимается
 * только при включённой политике длинных путей Windows
 * (LongPathsEnabled=1), иначе поименный отказ
 * long-path-policy-off до копирования; предел 200 сохранён, чтобы
 * существующие глубокие установки с включённой политикой
 * обновлялись как прежде. Деинсталлятор предел не ужесточает:
 * удаление не должно запирать покупателя в глубокой папке.
 * Переносная копия: та же проверка папки распаковки в TEMP. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const SRC = path.join(__dirname, '..');
const ROOT = path.join(SRC, '..');
const read = (p) => fs.readFileSync(p, 'utf8');

// Самая глубокая относительная вложенность полезной нагрузки:
// asarUnpack из package.json, развёрнутый по реальным файлам дерева,
// с префиксом resources\app.asar.unpacked\.
function deepestPayload() {
  const pkg = JSON.parse(read(path.join(SRC, 'package.json')));
  const patterns = pkg.build?.asarUnpack || [];
  assert.ok(patterns.length > 0, 'asarUnpack пуст в package.json');
  let deepest = '';
  const consider = (rel) => {
    const full = 'resources\\app.asar.unpacked\\' + rel.replace(/\//g, '\\');
    if (full.length > deepest.length) deepest = full;
  };
  const walk = (dir, rel) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const childRel = rel ? rel + '/' + entry.name : entry.name;
      if (entry.isDirectory()) walk(path.join(dir, entry.name), childRel);
      else consider(childRel);
    }
  };
  for (const pattern of patterns) {
    if (pattern.endsWith('/**/*')) {
      const dirRel = pattern.slice(0, -'/**/*'.length);
      walk(path.join(SRC, dirRel), dirRel);
    } else if (pattern.startsWith('*.')) {
      const ext = pattern.slice(1);
      for (const name of fs.readdirSync(SRC)) {
        if (name.endsWith(ext)) consider(name);
      }
    } else {
      consider(pattern);
    }
  }
  return deepest;
}

const CLASSIC_MAX = 259; // MAX_PATH 260 с завершающим нулём
const SIBLINGS = ['.blitz-staging', '.blitz-backup', '.blitz-incomplete'];

function checkBudget(installer, portable, deepest) {
  const problems = [];
  const siblingMax = Math.max(...SIBLINGS.map((s) => s.length));
  for (const sibling of SIBLINGS) {
    if (!installer.includes(sibling)) {
      problems.push(`соседняя папка ${sibling} не найдена в установщике`);
    }
  }
  // Порог папки установщика: порог + сосед + '\' + глубина <= 259.
  const installerThreshold = CLASSIC_MAX - siblingMax - 1 - deepest.length;
  const portableThreshold = CLASSIC_MAX - 1 - deepest.length;
  const policyRead =
    'ReadRegDWORD $2 HKLM "SYSTEM\\CurrentControlSet\\Control\\FileSystem" "LongPathsEnabled"';
  // Установщик: глубже порога — только при включённой политике.
  if (!installer.includes(`\${If} $1 > ${installerThreshold}`)) {
    problems.push(
      `установщик: нет порога папки ${installerThreshold} (глубина ${deepest.length}, сосед ${siblingMax})`,
    );
  }
  if (!installer.includes(policyRead)) {
    problems.push('установщик: политика LongPathsEnabled не читается поименно');
  }
  if (!installer.includes('StrCpy $SafeDirReason "long-path-policy-off"')) {
    problems.push('установщик: нет поименной причины long-path-policy-off');
  }
  // Ложный бюджет 240 из комментария убран.
  if (installer.includes('MAX_PATH 240')) {
    problems.push('установщик: ложный бюджет MAX_PATH 240 остался в комментарии');
  }
  // Предел 200 сохранён в установщике и деинсталляторе поименно:
  // существующие глубокие установки не запираются.
  const caps = installer.match(/\$\{If\} \$1 > 200/g) || [];
  if (caps.length !== 2) {
    problems.push(
      `предел 200 встречается ${caps.length} раз, ожидалось 2 (установщик и деинсталлятор)`,
    );
  }
  // Деинсталлятор политику не проверяет: удаление глубокой папки
  // не должно зависеть от политики.
  const unStart = installer.indexOf('Function un.IsSafeInstDir\n');
  const unEnd = installer.indexOf('\nFunctionEnd', unStart);
  const unBody = unStart >= 0 && unEnd > unStart ? installer.slice(unStart, unEnd) : '';
  if (!unBody) problems.push('нет функции un.IsSafeInstDir');
  else if (unBody.includes('LongPathsEnabled')) {
    problems.push(
      'деинсталлятор проверяет политику длинных путей — удаление глубокой папки заперто',
    );
  }
  // Переносная копия: папка распаковки глубже порога без политики —
  // поименное сообщение на трёх языках до распаковки.
  if (!portable.includes(`\${If} $1 > ${portableThreshold}`)) {
    problems.push(`переносная копия: нет порога папки распаковки ${portableThreshold}`);
  }
  if (!portable.includes(policyRead)) {
    problems.push('переносная копия: политика LongPathsEnabled не читается поименно');
  }
  for (const lang of [1033, 1049, 1058]) {
    if (!portable.includes(`LangString MsgPortableLongPath ${lang} `)) {
      problems.push(`MsgPortableLongPath нет на языке ${lang}`);
    }
  }
  if (!portable.includes('MessageBox MB_OK|MB_ICONSTOP "$(MsgPortableLongPath)"')) {
    problems.push('переносная копия: MsgPortableLongPath нигде не показывается');
  }
  // Подписи страницы папки и отказа называют порог и политику.
  for (const lang of ['RUSSIAN', 'ENGLISH', 'UKRAINIAN']) {
    const dirTop = installer
      .split(/\r?\n/)
      .find((l) => l.startsWith(`LangString MsgDirTop \${LANG_${lang}}`));
    if (!dirTop?.includes(String(installerThreshold))) {
      problems.push(`MsgDirTop ${lang} не называет порог ${installerThreshold}`);
    }
    const safeDir = installer
      .split(/\r?\n/)
      .find((l) => l.startsWith(`LangString MsgSafeDir \${LANG_${lang}}`));
    if (!safeDir?.includes(String(installerThreshold))) {
      problems.push(`MsgSafeDir ${lang} не называет порог ${installerThreshold}`);
    }
  }
  return problems;
}

test('П23PB232 бюджет длины пути сходится с глубиной полезной нагрузки', () => {
  const installer = read(path.join(ROOT, 'installer.nsi'));
  const portable = read(path.join(ROOT, 'portable.nsi'));
  const deepest = deepestPayload();
  // Известное значение глубины поименно: смена полезной нагрузки
  // обязана пересчитать пороги, а не молча сломать бюджет.
  assert.equal(
    deepest,
    'resources\\app.asar.unpacked\\node_modules\\tesseract.js\\src\\worker-script\\utils\\arrayBufferToBase64.js',
    'самая глубокая вложенность изменилась — пересчитать пороги бюджета поименно',
  );
  assert.equal(deepest.length, 100);
  assert.deepEqual(checkBudget(installer, portable, deepest), []);
  // Seeded: снятие проверки политики, сдвиг порога и показ
  // сообщения переносной копии краснеют поименно.
  const seeded = [
    installer.replace('LongPathsEnabled', 'LongPathsDisabled'),
    // biome-ignore lint/suspicious/noTemplateCurlyInString: фикстура NSIS, не шаблон
    installer.replace('${If} $1 > 141', '${If} $1 > 200'),
    installer.replace('long-path-policy-off', 'too-long'),
  ];
  for (const mutated of seeded) {
    assert.notEqual(mutated, installer, 'seeded-мутация установщика не применилась');
    assert.ok(
      checkBudget(mutated, portable, deepest).length > 0,
      'seeded-мутация установщика не покраснела',
    );
  }
  const seededPortable = portable.replace(
    'MessageBox MB_OK|MB_ICONSTOP "$(MsgPortableLongPath)"',
    'DetailPrint "long path"',
  );
  assert.notEqual(seededPortable, portable, 'seeded-мутация переносной копии не применилась');
  assert.ok(
    checkBudget(installer, seededPortable, deepest).length > 0,
    'seeded-мутация переносной копии не покраснела',
  );
  // Seeded глубина: полезная нагрузка на символ глубже сдвигает
  // порог, и нынешние литералы бюджет больше не держат.
  assert.ok(
    checkBudget(installer, portable, deepest + 'x').length > 0,
    'рост глубины полезной нагрузки не покраснел',
  );
});
