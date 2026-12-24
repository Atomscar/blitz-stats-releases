'use strict';
/* ПBA234 (QC 10:14 CET 24 Dec 2026): снимок регистрации прежней
 * копии был неполон и валидировался асимметрично поименно:
 * 1) дата установки проверялась только длиной 8, без цифр и
 *    календарной валидности, мусор при откате писался в реестр;
 * 2) запасная версия из файла-маркера прежней папки без капа 32 и
 *    проверки формата писалась при откате в версию и имя программы
 *    дословно, в отличие от версии из реестра;
 * 3) ссылки о программе и помощи читались в снимок только из HKLM
 *    вида по умолчанию, регистрация из HKCU/64-битного вида при
 *    откате переезда теряла ссылки;
 * 4) откат поверх той же папки возвращал версию и дату, но не
 *    ссылки; откат переезда при нулевом снимке размера размер не
 *    удалял, в отличие от остальных полей.
 * Ремонт: единые валидаторы даты/версии/ссылок для любого источника,
 * снимок ссылок из куста найденной копии, запасной HKLM-снимок
 * только при ненайденной копии, все двенадцать полей регистрации
 * и EstimatedSize одним макросом в обоих откатах. Portable
 * регистрацию в реестре не пишет вовсе — класса там нет. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

function readSibling(name) {
  const candidates = [path.join(__dirname, '..', '..', name), path.join(__dirname, '..', name)];
  const file = candidates.find((p) => fs.existsSync(p));
  assert.ok(file, `${name} не найден рядом`);
  return fs.readFileSync(file, 'utf8');
}

function segment(text, from, to) {
  const start = text.indexOf(from);
  if (start < 0) return '';
  const end = text.indexOf(to, start + from.length);
  return end < 0 ? text.slice(start) : text.slice(start, end);
}

const FIELDS = [
  'DisplayName',
  'UninstallString',
  'QuietUninstallString',
  'InstallLocation',
  'DisplayIcon',
  'DisplayVersion',
  'Publisher',
  'NoModify',
  'NoRepair',
  'URLInfoAbout',
  'HelpLink',
  'InstallDate',
  'EstimatedSize',
];

function problems(nsi, portable) {
  const out = [];
  if (!nsi.includes('ПBA234')) out.push('нет тега ремонта ПBA234');

  // Единые валидаторы снимка поименно.
  const dateFn = segment(nsi, 'Function ValidatePrevInstallDate234', 'Function ValidatePrevUrl234');
  if (!dateFn) out.push('нет валидатора даты снимка ValidatePrevInstallDate234');
  for (const [needle, message] of [
    ['Call PrevSnapCharIsDigit234', 'дата снимка не проверяется на цифры'],
    ['$PrevSnapMonth > 12', 'дата снимка без проверки месяца 01-12'],
    ['$PrevSnapDay > $PrevSnapDaysInMonth', 'дата снимка без дня по месяцу'],
    ['% 400', 'дата снимка без високосного года целиком'],
    ['$' + '{GetTime}', 'дата снимка без проверки будущей даты'],
    ['$PrevSnapYear < 2000', 'дата снимка без нижней границы года'],
  ]) {
    if (!dateFn.includes(needle)) out.push(message);
  }
  const versionFn = segment(
    nsi,
    'Function ValidatePrevVersion234',
    'Function ValidatePrevInstallDate234',
  );
  if (!versionFn) out.push('нет валидатора версии снимка ValidatePrevVersion234');
  for (const [needle, message] of [
    ['$PrevSnapLen > 32', 'версия снимка без капа 32'],
    ['$PrevSnapDots < 1', 'версия снимка без ядра минимум x.y'],
    ['$PrevSnapHyphens > 1', 'версия снимка без одного дефиса prerelease'],
    ['$PrevSnapLetters == 0', 'prerelease версии снимка без букв не отклоняется'],
  ]) {
    if (!versionFn.includes(needle)) out.push(message);
  }
  const urlFn = segment(nsi, 'Function ValidatePrevUrl234', '; П28JM-ZW06');
  if (!urlFn) out.push('нет валидатора ссылок снимка ValidatePrevUrl234');
  for (const [needle, message] of [
    ['"https://"', 'ссылка снимка без схемы https'],
    ['"http://"', 'ссылка снимка без схемы http'],
    ['$PrevSnapLen > 512', 'ссылка снимка без капа длины'],
  ]) {
    if (!urlFn.includes(needle)) out.push(message);
  }

  // Снимок из куста найденной копии: дата, версия и ссылки поименно.
  const snapshot = segment(nsi, '!macro SnapshotPrevInstallLocation ROOT SUFFIX', '!macroend');
  if (!snapshot) out.push('нет макроса снимка SnapshotPrevInstallLocation');
  for (const [needle, message] of [
    [
      'ReadRegStr $PrevUrlInfoAbout $' + '{ROOT} "$' + '{UNINST_KEY}" "URLInfoAbout"',
      'URLInfoAbout снимка не из куста найденной копии',
    ],
    [
      'ReadRegStr $PrevHelpLink $' + '{ROOT} "$' + '{UNINST_KEY}" "HelpLink"',
      'HelpLink снимка не из куста найденной копии',
    ],
    ['Call ValidatePrevInstallDate234', 'дата снимка куста без валидатора'],
    ['Call ValidatePrevVersion234', 'версия снимка куста без валидатора'],
    ['Call ValidatePrevUrl234', 'ссылки снимка куста без валидатора'],
  ]) {
    if (!snapshot.includes(needle)) out.push(message);
  }
  if (/StrLen \$1 \$PrevInstallDate/.test(nsi)) {
    out.push('дата снимка снова проверяется только длиной');
  }
  if (/StrLen \$1 \$PrevRegDisplayVersion/.test(nsi)) {
    out.push('версия снимка снова проверяется только капом длины');
  }

  // Секция: цепочка версии и маркер — тот же валидатор; ссылки не
  // читаются только из HKLM до снимка; запасной HKLM — только при
  // ненайденной копии; поля снимка сбрасываются поименно.
  const section = segment(nsi, 'Section "Install"', 'StrCpy $PrevAssocSnapshot 1');
  if (!section) out.push('нет секции Install');
  const markerAt = section.indexOf('ba234_marker_trim');
  if (markerAt < 0) out.push('версия маркера без срезания хвостовых CR/LF');
  if (!section.slice(Math.max(0, markerAt)).includes('Call ValidatePrevVersion234')) {
    out.push('версия из файла-маркера без валидатора версии');
  }
  const chainAt = section.indexOf('ReadRegStr $PrevDisplayVersion HKLM');
  const chainValidateAt = section.indexOf('Call ValidatePrevVersion234', chainAt);
  if (chainAt < 0 || chainValidateAt < 0 || chainValidateAt > markerAt) {
    out.push('версия цепочки кустов без валидатора до маркера');
  }
  const snapshotAt = section.indexOf('!insertmacro SnapshotPrevInstallLocation HKLM');
  const linksBeforeSnapshot = section
    .slice(0, snapshotAt)
    .includes('ReadRegStr $PrevUrlInfoAbout HKLM');
  if (linksBeforeSnapshot) {
    out.push('ссылки снова читаются только из HKLM до снимка куста');
  }
  for (const name of [
    'PrevInstallDate',
    'PrevUrlInfoAbout',
    'PrevHelpLink',
    'PrevDisplayIcon',
    'PrevUninstallString',
    'PrevAppPath',
  ]) {
    if (!section.includes(`StrCpy $${name} ""`)) {
      out.push(`снимок не сбрасывает ${name} до поиска прежней копии`);
    }
  }
  if (!section.includes('StrCpy $PrevEstimatedSize 0')) {
    out.push('снимок не сбрасывает PrevEstimatedSize до поиска');
  }
  const fallback = segment(
    section,
    '$' + '{If} $PrevInstallLocation == ""\n    ReadRegStr $PrevInstallDate HKLM',
    'StrCpy $PrevAssocSnapshot 1',
  );
  if (!fallback) {
    out.push('нет запасного HKLM-снимка при ненайденной прежней копии');
  } else {
    for (const needle of [
      'Call ValidatePrevInstallDate234',
      'Call ValidatePrevUrl234',
      '"EstimatedSize"',
    ]) {
      if (!fallback.includes(needle)) {
        out.push(`запасной HKLM-снимок без ${needle}`);
      }
    }
  }

  // Единый макрос полей: все двенадцать полей и размер поименно,
  // пустой снимок удаляет значение неудавшейся установки.
  const fields = segment(
    nsi,
    '!macro RestorePrevRegistrationFields234 DIR',
    '!macro RestorePrevRegistration\n',
  );
  if (!fields) out.push('нет единого макроса полей RestorePrevRegistrationFields234');
  for (const field of FIELDS) {
    if (!fields.includes(`"${field}"`)) {
      out.push(`макрос полей отката без поля ${field}`);
    }
  }
  for (const field of [
    'DisplayVersion',
    'URLInfoAbout',
    'HelpLink',
    'InstallDate',
    'EstimatedSize',
  ]) {
    if (!fields.includes(`DeleteRegValue HKLM "\${UNINST_KEY}" "${field}"`)) {
      out.push(`пустой снимок ${field} не удаляет значение при откате`);
    }
  }
  for (const [needle, message] of [
    ['$' + '{DIR}\\Uninstall.exe', 'UninstallString отката не пересобирается из папки'],
    ['"$' + '{DIR}\\icon.ico"', 'DisplayIcon отката не пересобирается из папки'],
    ['"Publisher" "$' + '{COMPANY}"', 'Publisher отката не константа регистрации'],
    ['"NoModify" 1', 'NoModify отката не константа регистрации'],
    ['"NoRepair" 1', 'NoRepair отката не константа регистрации'],
  ]) {
    if (!fields.includes(needle)) out.push(message);
  }

  // Оба отката — одним макросом, прямых записей полей вне макроса нет.
  const move = segment(nsi, '!macro RestorePrevRegistration\n', 'Function RollbackSwap');
  if (!move.includes('!insertmacro RestorePrevRegistrationFields234 $PrevInstallLocation')) {
    out.push('откат переезда не восстанавливает поля единым макросом');
  }
  const backup = segment(nsi, 'Function RollbackSwap', 'rollback_restore_staging:');
  if (!backup.includes('!insertmacro RestorePrevRegistrationFields234 $INSTDIR')) {
    out.push('откат поверх той же папки не восстанавливает поля единым макросом');
  }
  for (const [label, part] of [
    ['переезда', move],
    ['поверх той же папки', backup],
  ]) {
    if (/WriteReg(Str|DWORD) HKLM "\$\{UNINST_KEY\}"/.test(part)) {
      out.push(`откат ${label} пишет поля регистрации мимо единого макроса`);
    }
  }

  // Portable регистрацию не пишет — снимка и отката полей там нет.
  if (
    /WriteReg(Str|DWORD)[^\n]*"(DisplayVersion|InstallDate|URLInfoAbout|HelpLink|EstimatedSize)"/.test(
      portable,
    )
  ) {
    out.push('portable начал писать регистрацию без снимка и отката полей');
  }
  if (portable.includes('UNINST_KEY')) {
    out.push('portable начал писать ключ удаления без сторожа снимка');
  }
  return out;
}

test('ПBA234: снимок и оба отката регистрации равны поименно по всем полям', () => {
  const nsi = readSibling('installer.nsi');
  const portable = readSibling('portable.nsi');
  assert.deepEqual(problems(nsi, portable), [], problems(nsi, portable).join('\n'));
});

test('ПBA234 seeded: каждое проявление асимметрии снимка краснеет поименно', () => {
  const nsi = readSibling('installer.nsi');
  const portable = readSibling('portable.nsi');
  const mutations = [
    [
      'дата снимка без календарной проверки дня',
      nsi.replace('$PrevSnapDay > $PrevSnapDaysInMonth', '$PrevSnapDay > 31'),
      portable,
    ],
    ['версия снимка без капа 32', nsi.replace('$PrevSnapLen > 32', '$PrevSnapLen > 99'), portable],
    [
      'ссылки снимка не из куста найденной копии',
      nsi.replace('ReadRegStr $PrevUrlInfoAbout $' + '{ROOT}', 'ReadRegStr $PrevUrlInfoAbout HKLM'),
      portable,
    ],
    [
      'откат поверх той же папки без единого макроса полей',
      nsi.replace('!insertmacro RestorePrevRegistrationFields234 $INSTDIR', 'Nop'),
      portable,
    ],
    [
      'откат переезда без единого макроса полей',
      nsi.replace('!insertmacro RestorePrevRegistrationFields234 $PrevInstallLocation', 'Nop'),
      portable,
    ],
    [
      'нулевой снимок размера не удаляется',
      nsi.replace('DeleteRegValue HKLM "$' + '{UNINST_KEY}" "EstimatedSize"', 'Nop'),
      portable,
    ],
    [
      'пустой снимок ссылок не удаляется',
      nsi.replace('DeleteRegValue HKLM "$' + '{UNINST_KEY}" "HelpLink"', 'Nop'),
      portable,
    ],
    [
      'версия маркера без валидатора',
      nsi.replace(/ba234_marker_trim/g, 'ba234_marker_gone'),
      portable,
    ],
    [
      'portable пишет регистрацию',
      nsi,
      `${portable}\nWriteRegStr HKLM "Software" "DisplayVersion" "1"\n`,
    ],
  ];
  for (const [label, mutatedNsi, mutatedPortable] of mutations) {
    assert.ok(problems(mutatedNsi, mutatedPortable).length > 0, `мутация не покраснела: ${label}`);
  }
});
