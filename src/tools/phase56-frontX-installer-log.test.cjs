'use strict';
/* Фаза 56 фронт X: release-build #16 (run 50321130261) — installer
 * exit=2, лог установщика 258 байт и искажён: первая строка —
 * fv_failed («Установка 2.3.0 не завершена…», 101 символ), вторая —
 * хвост стартовой строки с байта 103 («P=C:\Users\RUNNER~1\…»),
 * кириллица заменена на «?». Диагноз по документации NSIS:
 * FileOpen "a" сохраняет содержимое, но указатель ставит в начало
 * файла (не append в конец), поэтому каждая строка InstallerLogLine
 * затирала предыдущие с нулевого смещения и поименная причина
 * отказа была стёрта fv_failed из .onInstFailed; FileWrite пишет
 * ANSI через системную ACP, кириллица на en-US раннере терялась.
 * Ремонт классом в installer.nsi и portable.nsi: FileSeek 0 END
 * перед записью, UTF-16LE с BOM только в пустой файл, причина
 * IsSafeInstDir поименно ($SafeDirReason), маркеры фаз секции.
 * Корень exit=2 по логу #16 однозначно не доказывается (ветка
 * затёрта; .onInstFailed доказывает отказ в секции, а не в
 * .onInit), следующий прогон назовёт ветку и фазу поименно.
 * Этот тест — seeded-структура класса. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');

function macroBody(text, name) {
  const start = text.indexOf('!macro InstallerLogLine');
  assert.ok(start >= 0, `${name}: нет макроса InstallerLogLine`);
  const end = text.indexOf('!macroend', start);
  assert.ok(end > start, `${name}: нет !macroend у InstallerLogLine`);
  return text.slice(start, end);
}

function checkLogMacro(text, name) {
  const macro = macroBody(text, name);
  const open = macro.indexOf('FileOpen $0 "$InstallerLogPath" a');
  const seek = macro.indexOf('FileSeek $0 0 END $1');
  const write = macro.indexOf('FileWriteUTF16LE $0 "$InstallerLogMsg$\\r$\\n"');
  assert.ok(open >= 0, `${name}: лог не открывается FileOpen a`);
  assert.ok(
    seek > open,
    `${name}: нет FileSeek 0 END после FileOpen a — строки снова затирают лог с начала`,
  );
  assert.ok(write > seek, `${name}: лог пишется не FileWriteUTF16LE после FileSeek`);
  assert.ok(
    !macro.includes('FileWrite $0 "$InstallerLogMsg'),
    `${name}: ANSI FileWrite лога вернулся — кириллица снова станет «?» на en-US`,
  );
  // BOM только в пустой файл: позиция после FileSeek в $1.
  const bom = macro.slice(seek, write);
  assert.ok(bom.includes('$' + '{If} $1 == 0'), `${name}: BOM пишется не только в пустой файл`);
  assert.ok(bom.includes('FileWriteByte $0 255'), `${name}: нет первого байта BOM UTF-16LE`);
  assert.ok(bom.includes('FileWriteByte $0 254'), `${name}: нет второго байта BOM UTF-16LE`);
}

function checkInstaller(text) {
  checkLogMacro(text, 'installer.nsi');
  // Причина отказа папки поименно, а не общий fv_safe_dir.
  for (const reason of [
    'not-absolute-or-unc',
    'expand-long-path',
    'too-short-or-too-long',
    'reparse-ancestor',
    'system-or-user-folder',
    'programdata-or-commonfiles-or-users',
    'profile-subtree',
    'windows-or-system-subtree',
    'acl-untrusted-or-unavailable',
    'programdata-or-users',
  ]) {
    assert.ok(
      text.includes(`StrCpy $SafeDirReason "${reason}"`),
      `installer.nsi: причина SafeDir ${reason} не называется`,
    );
  }
  for (const label of ['fv_safe_dir', 'fv_un_bad_dir']) {
    const line = text.split('\n').find((l) => l.includes(`InstallerLogLine ${label} `));
    assert.ok(line, `installer.nsi: нет строки ${label}`);
    assert.ok(
      line.includes('причина=$SafeDirReason'),
      `${label}: причина папки не пишется в лог поименно`,
    );
  }
  // Маркеры фаз: последний маркер перед отказом называет место,
  // даже если отказ даст сам NSIS, а не ветка с поименной строкой.
  for (const label of [
    'fv_oninit_done',
    'fv_section_start',
    'fv_running_ok',
    'fv_staging_ready',
    'fv_swap_done',
    'fv_un_section_start',
  ]) {
    assert.ok(
      text.includes(`!insertmacro InstallerLogLine ${label} `),
      `installer.nsi: нет маркера фазы ${label}`,
    );
  }
  assert.ok(
    text.indexOf('InstallerLogLine fv_section_start') <
      text.indexOf('InstallerLogLine fv_safe_dir'),
    'installer.nsi: маркер секции не до проверки папки',
  );
  assert.ok(
    text.indexOf('InstallerLogLine fv_running_ok') <
      text.indexOf('InstallerLogLine fv_copy_failed'),
    'installer.nsi: маркер проверки запущенного приложения не до staging',
  );
}

function logTemplate(text, label) {
  const line = text.split('\n').find((l) => l.includes(`InstallerLogLine ${label} `));
  assert.ok(line, `installer.nsi: нет строки ${label}`);
  const m = line.match(/"([^"]*)"\s*$/);
  assert.ok(m, `${label}: текст строки лога не найден`);
  return m[1];
}

test('фронт X: лог установщика append в конец и UTF-16LE с BOM', () => {
  const raw = fs.readFileSync(path.join(ROOT, 'installer.nsi'));
  assert.deepEqual([...raw.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'installer.nsi: потерян UTF-8 BOM');
  checkInstaller(raw.toString('utf8'));
});

test('фронт X: тот же класс лога в portable.nsi', () => {
  const raw = fs.readFileSync(path.join(ROOT, 'portable.nsi'));
  assert.deepEqual([...raw.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'portable.nsi: потерян UTF-8 BOM');
  checkLogMacro(raw.toString('utf8'), 'portable.nsi');
});

test('фронт X: реконструкция лога #16 — 258 байт, хвост с байта 103', () => {
  const text = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const values = {
    '${VERSION}': '2.3.0',
    $INSTDIR: 'C:\\Program Files\\Blitz Stats',
    $InstallerAdmin: '1',
    $TEMP: 'C:\\Users\\RUNNER~1\\AppData\\Local\\Temp',
    $PROGRAMFILES64: 'C:\\Program Files',
    $InstallerLogPath:
      'C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\BlitzStats-Setup-2.3.0-1880-1491000.log',
  };
  const render = (tpl) => Object.entries(values).reduce((acc, [k, v]) => acc.split(k).join(v), tpl);
  const start = render(logTemplate(text, 'fv_start_silent'));
  const failed = render(logTemplate(text, 'fv_failed'));
  // ANSI-запись: один байт на символ, кириллица — «?».
  assert.equal(start.length + 2, 258, 'стартовая строка + CRLF не 258 байт, как в логе #16');
  assert.equal(failed.length, 101, 'fv_failed не 101 символ, как в логе #16');
  // fv_failed с нулевого смещения затирает начало стартовой строки:
  // видимый остаток начинается ровно с байта 103 («P=…» от TEMP=).
  assert.equal(start.slice(failed.length + 2).startsWith('P=C:\\Users\\RUNNER~1'), true);
});

test('фронт X seeded: убранный FileSeek ловится', () => {
  const text = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const seeded = text.replace('  FileSeek $0 0 END $1\n', '');
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(seeded), /нет FileSeek 0 END/);
});

test('фронт X seeded: ANSI FileWrite вместо UTF-16LE ловится', () => {
  const text = fs.readFileSync(path.join(ROOT, 'portable.nsi'), 'utf8');
  const seeded = text.replace('FileWriteUTF16LE $0', 'FileWrite $0');
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkLogMacro(seeded, 'portable.nsi'), /ANSI FileWrite|не FileWriteUTF16LE/);
});

test('фронт X seeded: убранная причина fv_safe_dir ловится', () => {
  const text = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const seeded = text.replace(
    'недопустимая папка установки $INSTDIR, причина=$SafeDirReason, exit 2',
    'недопустимая папка установки $INSTDIR, exit 2',
  );
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(seeded), /причина папки не пишется/);
});

test('фронт X seeded: убранный маркер секции ловится', () => {
  const text = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const seeded = text.replace(/.*!insertmacro InstallerLogLine fv_section_start .*\n/, '');
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(seeded), /нет маркера фазы fv_section_start/);
});
