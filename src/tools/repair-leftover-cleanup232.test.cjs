'use strict';
/* Остатки ремонта целостности в корне папки установки (находка
 * контроля качества 23 Dec 2026 12:14 CET): ремонт создаёт рядом с
 * целью файлы «имя.blitz-repair-tmp-<16 hex>»,
 * «имя.blitz-repair-bak-<16 hex>» и plain «имя.blitz-repair-bak»
 * (staged-план), при обрыве они остаются в корне. В установщике этих
 * имён не было вообще: деинсталлятор их не удалял (папка непустая,
 * сообщение о неполном удалении), а обновление при возврате лишних
 * файлов переносило остаток в новую папку через все следующие
 * обновления. Ремонт: точный классификатор остатка только для
 * известных файлов приложения верхнего уровня (белый список dist в
 * build-makensis минус каталоги и маркеры) и только с точной формой
 * суффикса, как признаёт integrity-core5; чужие файлы покупателя с
 * похожим именем (неизвестная база, не-hex хвост, каталог, reparse)
 * не удаляются и не теряются. Классификатор один на обновление
 * (MoveBackExtras: не возвращать, backup не держать) и деинсталлятор
 * (un.DeleteRepairLeftovers: удалить поименно). Установщик и
 * portable не везут остатки из dist: исключения File /r плюс Delete
 * в собственной свежей папке staging/распаковки. Тест исполняемый:
 * список баз извлекается из installer.nsi и сверяется с белым
 * списком dist, классификация прогоняется по именам, а не только
 * проверяется текст. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');
const HEX = '0123456789abcdef';
const FORMS = [
  '.blitz-repair-tmp',
  '.blitz-repair-tmp-' + HEX,
  '.blitz-repair-bak',
  '.blitz-repair-bak-' + HEX,
];

function readBom(file, label) {
  const raw = fs.readFileSync(file);
  assert.deepEqual([...raw.subarray(0, 3)], [0xef, 0xbb, 0xbf], label + ': потерян BOM');
  return raw.toString('utf8');
}

function sliceBetween(text, from, to, label) {
  const start = text.indexOf(from);
  assert.ok(start >= 0, label + ': нет начала ' + from);
  const end = text.indexOf(to, start);
  assert.ok(end > start, label + ': нет конца ' + to);
  return text.slice(start, end);
}

/* Базы классификатора из installer.nsi: вызовы макроса поименно. */
function classifierBases(nsi, label) {
  const bases = [...nsi.matchAll(/RepairLeftoverBaseCheck "\$\{LABEL\}" \d+ "([^"]+)"/g)].map(
    (m) => m[1],
  );
  assert.ok(bases.length > 0, label + ': классификатор остатков ремонта не найден');
  assert.equal(new Set(bases).size, bases.length, label + ': базы классификатора дублируются');
  return bases;
}

/* Ожидаемые базы: белый список верхнего уровня dist минус каталоги
 * и маркеры установщика (их ремонт не заменяет). */
function expectedBases(label) {
  const gate = fs.readFileSync(path.join(__dirname, 'build-makensis.cjs'), 'utf8');
  const list = sliceBetween(
    gate,
    'const DIST_TOP_LEVEL_KNOWN = new Set([',
    ']);',
    label + ' белый список dist',
  );
  const known = [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const skip = new Set([
    'locales',
    'resources',
    'swiftshader',
    '.blitz-stats-install',
    '.blitz-stats-staging',
    '.blitz-stats-backup',
  ]);
  return known.filter((name) => !skip.has(name));
}

/* Исполняемая копия канона классификатора по извлечённым базам:
 * известная база + точная форма суффикса, хвост — ровно 16 hex. */
function isRepairLeftover(name, bases) {
  return bases.some((base) => {
    if (!name.startsWith(base)) return false;
    const suffix = name.slice(base.length);
    return (
      suffix === '.blitz-repair-bak' ||
      suffix === '.blitz-repair-tmp' ||
      /^\.blitz-repair-(?:tmp|bak)-[0-9a-f]{16}$/.test(suffix)
    );
  });
}

function checkTree(installer, portable, label) {
  const bases = classifierBases(installer, label);
  assert.deepEqual(
    [...bases].sort(),
    [...expectedBases(label)].sort(),
    label + ': базы классификатора расходятся с белым списком dist поименно',
  );
  /* Формы суффикса в NSIS поименно: plain и с хвостом, длина хвоста
   * зашита общей длиной суффикса 34 (18 префикс + 16 hex). */
  for (const form of ['.blitz-repair-bak', '.blitz-repair-tmp']) {
    assert.ok(
      installer.includes('StrCmp $RepairLeftoverSuffix "' + form + '"'),
      label + ': plain-форма ' + form + ' не признаётся',
    );
    assert.ok(
      installer.includes('StrCmp $RepairLeftoverPart "' + form + '-"'),
      label + ': форма с хвостом ' + form + '- не признаётся',
    );
  }
  assert.ok(
    installer.includes('$RepairLeftoverIndex != 34'),
    label + ': длина хвоста остатка не закреплена (16 hex)',
  );
  /* Классификация исполнением: каждая база во всех формах — остаток,
   * включая имена доказательства контроля качества 12:14 CET. */
  for (const base of bases) {
    for (const form of FORMS) {
      assert.ok(
        isRepairLeftover(base + form, bases),
        label + ': остаток не классифицирован: ' + base + form,
      );
    }
  }
  assert.ok(
    isRepairLeftover('ffmpeg.dll.blitz-repair-bak-' + HEX, bases),
    label + ': имя доказательства ffmpeg.dll не классифицировано',
  );
  assert.ok(
    isRepairLeftover('Blitz Stats.exe.blitz-repair-tmp-' + HEX, bases),
    label + ': имя доказательства Blitz Stats.exe не классифицировано',
  );
  /* Чужие файлы покупателя не сносятся: неизвестная база, не-hex и
   * неверная длина хвоста, похожее имя без известной базы. */
  const buyer = [
    'notes.txt',
    'evil.dll.blitz-repair-tmp-' + HEX,
    'my.blitz-repair-bak',
    'ffmpeg.dll.blitz-repair-bak-notes',
    'ffmpeg.dll.blitz-repair-bak-' + HEX.slice(0, 15),
    'ffmpeg.dll.blitz-repair-tmp-' + HEX + '0',
    'ffmpeg.dll.blitz-repair-bak-zzzzzzzzzzzzzzzz',
    'ffmpeg.dll.bak',
    'Blitz Stats.exe.fuses-bak-123-abcdef',
  ];
  for (const name of buyer) {
    assert.ok(!isRepairLeftover(name, bases), label + ': чужой файл принят за остаток: ' + name);
  }
  /* Обновление: MoveBackExtras классифицирует и не возвращает остаток,
   * каталог/reparse с таким именем уходит в карантин, а не в снос с
   * backup. Широкого пропуска по маске нет. */
  const move = sliceBetween(installer, 'Function MoveBackExtras', 'FunctionEnd', label + ' update');
  assert.ok(
    move.includes('Call IsRepairLeftover'),
    label + ': обновление не классифицирует остаток',
  );
  assert.ok(
    move.includes('$RepairLeftoverResult == 1'),
    label + ': обновление не пропускает остаток поименно',
  );
  assert.ok(
    !/StrCmp \$8 "[^"]*blitz-repair/.test(move),
    label + ': обновление пропускает по широкой маске, а не классификатором',
  );
  /* Деинсталлятор: поименное удаление через классификатор, без
   * широкой маски по корню папки покупателя. */
  const un = sliceBetween(installer, 'Section "Uninstall"', 'SectionEnd', label + ' uninstall');
  assert.ok(
    un.includes('Call un.DeleteRepairLeftovers'),
    label + ': деинсталлятор не удаляет остатки ремонта',
  );
  assert.ok(
    !un.includes('Delete /REBOOTOK "$INSTDIR\\*.blitz-repair'),
    label + ': деинсталлятор сносит по широкой маске чужие файлы',
  );
  const deleter = sliceBetween(
    installer,
    'Function un.DeleteRepairLeftovers',
    'FunctionEnd',
    label + ' deleter',
  );
  assert.ok(
    deleter.includes('Call un.IsRepairLeftover'),
    label + ': удаление остатков без классификатора',
  );
  assert.ok(
    deleter.includes('Delete /REBOOTOK "$INSTDIR\\$1"'),
    label + ': удаление остатка не поименное',
  );
  /* Паритет: каждая база известна и удалению, и возврату лишних. */
  for (const base of bases) {
    assert.ok(
      un.includes('Delete /REBOOTOK "$INSTDIR\\' + base + '"'),
      label + ': база не удаляется деинсталлятором: ' + base,
    );
    assert.ok(
      move.includes('StrCmp $1 "' + base + '" move_extras_next'),
      label + ': база не известна возврату лишних: ' + base,
    );
  }
  /* Установщик и portable не везут остатки из dist. */
  for (const [text, name] of [
    [installer, 'installer'],
    [portable, 'portable'],
  ]) {
    const copy = text.split('\n').find((line) => line.includes('File /r /x .blitz-stats-install'));
    assert.ok(copy, label + ' ' + name + ': File /r дистрибутива не найден');
    for (const pattern of [
      '*.blitz-repair-tmp',
      '*.blitz-repair-tmp-*',
      '*.blitz-repair-bak',
      '*.blitz-repair-bak-*',
    ]) {
      assert.ok(
        copy.includes('/x ' + pattern),
        label + ' ' + name + ': File /r везёт остаток ' + pattern,
      );
    }
  }
  assert.ok(
    installer.includes('Delete "$StagingDir\\*.blitz-repair-bak-*"'),
    label + ': staging установщика не чистится от остатков второй линией',
  );
  assert.ok(
    portable.includes('Delete "$INSTDIR\\*.blitz-repair-bak-*"'),
    label + ': распаковка portable не чистится от остатков второй линией',
  );
  assert.ok(
    portable.includes('RMDir /r "$INSTDIR"'),
    label + ': portable не убирает папку распаковки целиком',
  );
}

function readTree(root) {
  return {
    installer: readBom(path.join(root, 'installer.nsi'), 'installer.nsi'),
    portable: readBom(path.join(root, 'portable.nsi'), 'portable.nsi'),
  };
}

test('остатки ремонта: классификатор, обновление, деинсталлятор, установщик, portable', () => {
  const own = readTree(ROOT);
  checkTree(own.installer, own.portable, 'дерево');
  const desktop = path.join(ROOT, '..', '..', 'blitz-stats-exe-v2');
  if (fs.existsSync(path.join(desktop, 'installer.nsi'))) {
    const other = readTree(desktop);
    checkTree(other.installer, other.portable, 'desktop');
  }
});

test('seeded: убранная база ffmpeg.dll краснеет поименно', () => {
  const { installer, portable } = readTree(ROOT);
  const seeded = installer.replace(
    /.*RepairLeftoverBaseCheck "\$\{LABEL\}" \d+ "ffmpeg\.dll".*\n/,
    '',
  );
  assert.notEqual(seeded, installer, 'seeded-подмена базы не применилась');
  assert.throws(() => checkTree(seeded, portable, 'seeded'), /ffmpeg\.dll|белым списком dist/);
});

test('seeded: обновление без классификатора краснеет поименно', () => {
  const { installer, portable } = readTree(ROOT);
  const seeded = installer.replace('Call IsRepairLeftover', 'Call IsSafeInstDir');
  assert.notEqual(seeded, installer, 'seeded-подмена обновления не применилась');
  assert.throws(() => checkTree(seeded, portable, 'seeded'), /обновление не классифицирует/);
});

test('seeded: деинсталлятор без удаления остатков краснеет поименно', () => {
  const { installer, portable } = readTree(ROOT);
  const seeded = installer.replace('Call un.DeleteRepairLeftovers', 'Call un.CheckAppRunning');
  assert.notEqual(seeded, installer, 'seeded-подмена деинсталлятора не применилась');
  assert.throws(() => checkTree(seeded, portable, 'seeded'), /деинсталлятор не удаляет остатки/);
});

test('seeded: широкая маска в деинсталляторе краснеет поименно', () => {
  const { installer, portable } = readTree(ROOT);
  const seeded = installer.replace(
    'Call un.DeleteRepairLeftovers',
    'Delete /REBOOTOK "$INSTDIR\\*.blitz-repair-bak-*"\n  Call un.DeleteRepairLeftovers',
  );
  assert.notEqual(seeded, installer, 'seeded-подмена маски не применилась');
  assert.throws(() => checkTree(seeded, portable, 'seeded'), /широкой маске чужие файлы/);
});

test('seeded: portable без исключения остатков из File /r краснеет поименно', () => {
  const { installer, portable } = readTree(ROOT);
  const seeded = portable.replace(' /x *.blitz-repair-bak-*', '');
  assert.notEqual(seeded, portable, 'seeded-подмена portable не применилась');
  assert.throws(() => checkTree(installer, seeded, 'seeded'), /portable: File \/r везёт остаток/);
});
