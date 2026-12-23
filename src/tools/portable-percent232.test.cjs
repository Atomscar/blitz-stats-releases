'use strict';
/* Одинокий процент в папке переносной копии (P3 контроля качества
 * 23 Dec 2026 05:14 CET): приложение (cleanExePath) разрешает
 * одинокий % в имени папки («100% Blitz») и отклоняет только
 * подстановку переменной среды %VAR% и незакрытую %VAR перед
 * разделителем, а установщик запрещал любой % в двух местах
 * поименно — разбор прежней записи автозапуска (ExtractRunArgs)
 * и проверка аргументов прежних ярлыков (ReadShortcutArgs,
 * PowerShell). После обновления адрес переносной копии молча
 * терялся из автозапуска и пересозданных ярлыков. Ремонт: то же
 * правило, что в приложении, в обоих местах поименно. Детектор
 * достаёт выражения PowerShell из installer.nsi и прогоняет их
 * на известных значениях рядом с настоящим модулем приложения;
 * разбор автозапуска проверяется по маркеру и отсутствию
 * сплошного запрета %. Seeded сплошной запрет в любом из двух
 * мест краснеет поименно. Живой Windows — buyer-audit. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');
const { safeRunArgs } = require(path.join(__dirname, '..', 'autostart-paths.js'));

const CASES = [
  ['E:\\100% Blitz\\Blitz Portable.exe', true, 'одинокий процент в папке'],
  ['E:\\100%\\Blitz Portable.exe', true, 'процент перед разделителем после цифр'],
  ['E:\\%%\\Blitz Portable.exe', true, 'двойной процент без имени'],
  ['E:\\My Games\\Blitz Portable.exe', true, 'обычная папка с пробелами'],
  ['E:\\%TEMP%\\Blitz Portable.exe', false, 'подстановка переменной среды'],
  ['E:\\%TEMP\\Blitz Portable.exe', false, 'незакрытая переменная перед разделителем'],
  ['E:\\a%VAR b%\\Blitz Portable.exe', false, 'пара процентов с пробелом внутри'],
  ['E:\\100%Blitz\\Blitz Portable.exe', false, 'незакрытое имя сразу после процента'],
];

function psKeep(text, label) {
  const line = text
    .split(/\r?\n/)
    .find((l) => l.includes('FileWrite') && l.includes('-match') && l.includes('portable-exe'));
  assert.ok(line, label + ': строка проверки ярлыка не найдена');
  assert.ok(!line.includes('[^<>|*?%'), label + ': ярлык: сплошной запрет процента остался');
  const sources = [...line.matchAll(/'([^']*)'/g)]
    .map((m) => m[1].replace(/\$\$/g, '$'))
    .filter((s) => s.startsWith('^') || s.startsWith('%'));
  assert.equal(sources.length, 3, label + ': ярлык: ожидаются три выражения правила');
  const [shape, paired, unclosed] = sources.map((s) => new RegExp(s));
  return (p) => shape.test(p) && !paired.test(p) && !unclosed.test(p);
}

function checkInstaller(text, label) {
  const keep = psKeep(text, label);
  assert.ok(
    !/\$\{OrIf\} \$R6 == "%"/.test(text),
    label + ': автозапуск: сплошной запрет процента остался',
  );
  assert.ok(
    text.includes('$' + '{LABEL}_pctscan'),
    label + ': автозапуск: разбор процента по правилу приложения отсутствует',
  );
  for (const [p, expected, name] of CASES) {
    assert.equal(keep(p), expected, label + ': ярлык: ' + name);
    const app = safeRunArgs(['--hidden', '--portable-exe="' + p + '"']);
    assert.equal(
      app.some((a) => a.startsWith('--portable-exe=')),
      expected,
      label + ': приложение: ' + name,
    );
  }
}

test('процент переносной копии: установщик согласен с приложением, оба дерева', () => {
  checkInstaller(fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8'), 'зеркало');
  const desktop = path.join(ROOT, '..', '..', 'blitz-stats-exe-v2', 'installer.nsi');
  if (fs.existsSync(desktop)) checkInstaller(fs.readFileSync(desktop, 'utf8'), 'desktop');
});

test('seeded: сплошной запрет процента в любом месте краснеет поименно', () => {
  const text = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const seededShortcut = text.replace('[^<>|*?', '[^<>|*?%');
  assert.ok(seededShortcut !== text, 'seeded: мутация ярлыка не применилась');
  assert.throws(
    () => checkInstaller(seededShortcut, 'seeded'),
    /ярлык: сплошной запрет процента остался/,
    'seeded ярлык не покраснел поименно',
  );
  const seededRun = text.replaceAll('$' + '{LABEL}_pctscan', '$' + '{LABEL}_pctgone');
  assert.ok(seededRun !== text, 'seeded: мутация автозапуска не применилась');
  assert.throws(
    () => checkInstaller(seededRun, 'seeded'),
    /автозапуск: разбор процента по правилу приложения отсутствует/,
    'seeded автозапуск не покраснел поименно',
  );
});
