'use strict';
/* Фаза 56 фронт Y: release-build #17 (run 50325551589) — тихая
 * установка на чистом раннере exit=2, лог установщика поименно:
 * «недопустимая папка установки C:\Program Files\Blitz Stats,
 * причина=expand-long-path», admin=1, PrevFound=0, папки ещё нет.
 * Диагноз: NSIS GetFullPathName требует существования указанного
 * пути (нет path portion — результат пустой), а Win32
 * GetLongPathNameW возвращает 0 для несуществующего пути
 * (документация Microsoft). Лист свежей установки не существует,
 * поэтому прежняя пара GetFullPathName + ExpandLongPath отказывала
 * до всех проверок папки; ancestor-цикл HY03 шанса не получал.
 * Ремонт классом в installer.nsi (IsSafeInstDir и un.IsSafeInstDir
 * делят один макрос): канонизация Win32 GetFullPathNameW без
 * требования существования, 8.3 — по существующему предку +
 * буквальный суффикс, корень диска без drive-relative вызова
 * GetLongPathNameW("X:"), возврат >= буфера не считается успехом,
 * вход System::Call регистром r0. Защита junction/8.3/подмены не
 * ослаблена: reparse-цикл предков, запреты профиля/Windows и ACL
 * после макроса на месте. portable.nsi стража INSTDIR не имеет —
 * sweep чист. Этот тест — seeded-структура + модель алгоритма. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');
const V = (n) => '$' + '{' + n + '}'; // NSIS-подстановка, не JS-шаблон
const MAXLEN = V('NSIS_MAX_STRLEN');

function macroBody(text) {
  const start = text.indexOf('!macro ExpandLongPath LABEL');
  assert.ok(start >= 0, 'installer.nsi: нет макроса ExpandLongPath');
  const end = text.indexOf('!macroend', start);
  assert.ok(end > start, 'installer.nsi: нет !macroend у ExpandLongPath');
  return text.slice(start, end);
}

function checkInstaller(text) {
  const macro = macroBody(text);
  // Корень #17: NSIS GetFullPathName стирал несуществующий лист.
  assert.ok(
    !/^\s*GetFullPathName\s/m.test(text),
    'installer.nsi: NSIS GetFullPathName вернулся — свежая установка снова exit=2',
  );
  const fullCall =
    "System::Call 'kernel32::GetFullPathNameW(w r0, i " + MAXLEN + ", w .r1, p 0) i .r2'";
  const longCall = "System::Call 'kernel32::GetLongPathNameW(w r0, w .r1, i " + MAXLEN + ") i .r2'";
  assert.ok(macro.includes(fullCall), 'ExpandLongPath: нет Win32 GetFullPathNameW(w r0, ...)');
  assert.ok(macro.includes(longCall), 'ExpandLongPath: нет GetLongPathNameW(w r0, ...)');
  assert.ok(
    !macro.includes('w "$0"'),
    'ExpandLongPath: вход кавычечной строкой с пробелами пути вместо регистра r0',
  );
  // Канонизация до разворачивания 8.3, корень — до GetLongPathNameW:
  // GetParent даёт X:, а GetLongPathNameW("X:") развернул бы текущий
  // каталог диска, а не корень.
  const rootCheck = macro.indexOf(V('If') + ' $5 <= 3');
  assert.ok(rootCheck >= 0, 'ExpandLongPath: нет явной ветки корня диска X:\\ / X:');
  assert.ok(
    macro.indexOf(fullCall) < macro.indexOf(longCall),
    'ExpandLongPath: GetLongPathNameW до канонизации GetFullPathNameW',
  );
  assert.ok(
    rootCheck < macro.indexOf(longCall),
    'ExpandLongPath: ветка корня не до GetLongPathNameW — drive-relative подмена',
  );
  assert.ok(
    macro.includes('StrCpy $1 $0 2'),
    'ExpandLongPath: корень не собирается как X: + суффикс',
  );
  // Возврат >= буфера (нужен больший буфер) и пустой результат — не успех.
  assert.ok(
    macro.includes(V('OrIf') + ' $2 >= ' + MAXLEN),
    'ExpandLongPath: переполнение буфера GetFullPathNameW считается успехом',
  );
  assert.ok(
    macro.includes(V('AndIf') + ' $2 < ' + MAXLEN),
    'ExpandLongPath: переполнение буфера GetLongPathNameW считается успехом',
  );
  assert.ok(
    macro.includes(V('OrIf') + ' $1 == ""'),
    'ExpandLongPath: пустой GetFullPathNameW не отказ',
  );
  assert.ok(
    macro.includes(V('AndIf') + ' $1 != ""'),
    'ExpandLongPath: пустой GetLongPathNameW не подъём',
  );
  // Ancestor-цикл: несуществующий лист — суффикс, а не отказ.
  assert.ok(macro.includes(V('GetParent') + ' "$0" $6'), 'ExpandLongPath: нет подъёма к предку');
  assert.ok(macro.includes('StrCpy $7 "$5$7"'), 'ExpandLongPath: суффикс листа не сохраняется');
  assert.ok(macro.includes('StrCpy $0 "$1$7"'), 'ExpandLongPath: предок и суффикс не склеиваются');
  // Оба стража делят макрос, причина поименно перед каждым.
  for (const label of ['isafe', 'un_isafe']) {
    assert.equal(
      text.split('!insertmacro ExpandLongPath ' + label).length - 1,
      1,
      `installer.nsi: нет ровно одного ExpandLongPath ${label}`,
    );
  }
  assert.equal(
    text.split('StrCpy $SafeDirReason "expand-long-path"').length - 1,
    2,
    'installer.nsi: причина expand-long-path не поименно у обоих стражей',
  );
  // Защита не ослаблена: reparse предков, профиль, Windows, ACL на месте.
  assert.equal(
    text.split('StrCpy $SafeDirReason "reparse-ancestor"').length - 1,
    2,
    'installer.nsi: reparse-проверка предков ослаблена',
  );
  assert.ok(
    text.split('System::Call \'kernel32::GetFileAttributesW(w "$3") i.r4\'').length - 1 >= 2,
    'installer.nsi: GetFileAttributes предков junction убран',
  );
  for (const reason of [
    'profile-subtree',
    'windows-or-system-subtree',
    'acl-untrusted-or-unavailable',
  ]) {
    assert.ok(
      text.includes(`StrCpy $SafeDirReason "${reason}"`),
      `installer.nsi: потеряна защита ${reason}`,
    );
  }
}

function checkPortable(text) {
  // Sweep portable: стража INSTDIR там нет; появление expand-пути без
  // того же ремонта обязано ловиться здесь, а не на раннере.
  for (const token of ['ExpandLongPath', 'GetLongPathName', 'IsSafeInstDir']) {
    assert.ok(!text.includes(token), `portable.nsi: ${token} появился без ремонта фронта Y`);
  }
  assert.ok(
    !/^\s*GetFullPathName\s/m.test(text),
    'portable.nsi: NSIS GetFullPathName на несуществующем пути',
  );
}

/* Модель макроса: Win32 GetFullPathNameW канонизирует лексически
 * (".", "..", двойные слеши) без существования; GetLongPathNameW
 * успешен только для существующего предка из existing (короткий ->
 * длинный), для несуществующего возвращает 0; корень — сам корень. */
function canonicalize(p) {
  const drive = p.slice(0, 2);
  const parts = [];
  for (const part of p.slice(2).split('\\')) {
    if (part === '' || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return drive + '\\' + parts.join('\\');
}

function expandModel(candidate, existing) {
  let current = canonicalize(candidate);
  let suffix = '';
  for (;;) {
    if (current.length <= 3 && current[1] === ':') {
      return suffix === '' ? current.slice(0, 2) + '\\' : current.slice(0, 2) + suffix;
    }
    if (Object.hasOwn(existing, current)) return existing[current] + suffix;
    const cut = current.lastIndexOf('\\');
    if (cut < 0) return null;
    const parent = cut === 2 ? current.slice(0, 2) : current.slice(0, cut);
    suffix = current.slice(parent.length) + suffix;
    current = parent;
  }
}

test('фронт Y: installer.nsi — свежая папка Program Files не отказ expand', () => {
  const raw = fs.readFileSync(path.join(ROOT, 'installer.nsi'));
  assert.deepEqual([...raw.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'installer.nsi: потерян UTF-8 BOM');
  checkInstaller(raw.toString('utf8'));
});

test('фронт Y: portable.nsi sweep чист', () => {
  const raw = fs.readFileSync(path.join(ROOT, 'portable.nsi'));
  assert.deepEqual([...raw.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'portable.nsi: потерян UTF-8 BOM');
  checkPortable(raw.toString('utf8'));
});

test('фронт Y модель: несуществующий лист по существующему предку', () => {
  const pf = { 'C:\\Program Files': 'C:\\Program Files' };
  // Сценарий #17: чистый раннер, папки Blitz Stats ещё нет.
  assert.equal(expandModel('C:\\Program Files\\Blitz Stats', pf), 'C:\\Program Files\\Blitz Stats');
  // Глубокий свежий путь и существующий лист.
  assert.equal(
    expandModel('C:\\Program Files\\Blitz Stats\\sub\\deep', pf),
    'C:\\Program Files\\Blitz Stats\\sub\\deep',
  );
  assert.equal(
    expandModel('C:\\Program Files\\Blitz Stats', {
      'C:\\Program Files\\Blitz Stats': 'C:\\Program Files\\Blitz Stats',
    }),
    'C:\\Program Files\\Blitz Stats',
  );
  // 8.3 предок разворачивается до сравнений с профилем/Program Files.
  assert.equal(
    expandModel('C:\\PROGRA~1\\Blitz Stats', { 'C:\\PROGRA~1': 'C:\\Program Files' }),
    'C:\\Program Files\\Blitz Stats',
  );
  assert.equal(
    expandModel('C:\\Users\\RUNNER~1\\Blitz Stats', {
      'C:\\Users\\RUNNER~1': 'C:\\Users\\runneradmin',
    }),
    'C:\\Users\\runneradmin\\Blitz Stats',
  );
});

test('фронт Y модель: корень диска и .. не подменяют путь', () => {
  // Лист прямо в корне: не текущий каталог диска, а сам корень.
  assert.equal(expandModel('C:\\Blitz Stats', {}), 'C:\\Blitz Stats');
  assert.equal(expandModel('D:\\Games\\Blitz Stats', {}), 'D:\\Games\\Blitz Stats');
  assert.equal(expandModel('C:\\', {}), 'C:\\');
  // .. канонизируется до префиксных проверок: побег из Program Files
  // в Users виден стражу как C:\Users\..., а не как Program Files.
  assert.equal(
    expandModel('C:\\Program Files\\Blitz Stats\\..\\..\\Users\\evil', {
      'C:\\Program Files': 'C:\\Program Files',
    }),
    'C:\\Users\\evil',
  );
  assert.equal(
    expandModel('C:\\\\Program Files\\\\.\\\\Blitz Stats\\\\', {
      'C:\\Program Files': 'C:\\Program Files',
    }),
    'C:\\Program Files\\Blitz Stats',
  );
});

test('фронт Y seeded: возврат NSIS GetFullPathName ловится', () => {
  const text = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const seeded = text.replace(
    '!insertmacro ExpandLongPath isafe',
    'GetFullPathName $0 $0\n  !insertmacro ExpandLongPath isafe',
  );
  assert.notEqual(seeded, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(seeded), /NSIS GetFullPathName вернулся/);
});

test('фронт Y seeded: кавычечный вход и убранный корень ловятся', () => {
  const text = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const quoted = text.replace('GetLongPathNameW(w r0,', 'GetLongPathNameW(w "$0",');
  assert.notEqual(quoted, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(quoted), /нет GetLongPathNameW|кавычечной/);
  const noRoot = text.replace(V('If') + ' $5 <= 3', V('If') + ' $5 <= 0');
  assert.notEqual(noRoot, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(noRoot), /нет явной ветки корня/);
});

test('фронт Y seeded: ослабление буфера и un-стража ловится', () => {
  const text = fs.readFileSync(path.join(ROOT, 'installer.nsi'), 'utf8');
  const weak = text.replace(V('AndIf') + ' $2 < ' + MAXLEN, V('AndIf') + ' $2 != 99999');
  assert.notEqual(weak, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(weak), /переполнение буфера GetLongPathNameW/);
  const noUn = text.replace('!insertmacro ExpandLongPath un_isafe', '; un без expand');
  assert.notEqual(noUn, text, 'seeded-подмена не применилась');
  assert.throws(() => checkInstaller(noUn), /нет ровно одного ExpandLongPath un_isafe/);
});

test('фронт Y seeded: expand-путь в portable без ремонта ловится', () => {
  const text = fs.readFileSync(path.join(ROOT, 'portable.nsi'), 'utf8');
  const seeded = text + '\n; System::Call \'kernel32::GetLongPathNameW(w "$0")\'\n';
  assert.throws(() => checkPortable(seeded), /GetLongPathName появился/);
});
