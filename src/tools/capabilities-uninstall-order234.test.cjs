'use strict';
/* П24AW234 (QC 09:29 CET 24 Dec 2026): проверка владения после
 * удаления доказательства. В секции Uninstall удаление файловых
 * ассоциаций HKLM (UnDeleteFileAssocs, макрос сносит ProgId целиком)
 * стоит раньше блока Capabilities, поэтому запасные проверки владения
 * по BlitzStats.Replay и BlitzStats.License в блоке Capabilities
 * читали уже удалённые ключи и никогда не срабатывали: при чужом
 * протоколе blitz-stats и своих ассоциациях ключ Capabilities и
 * ссылка RegisteredApplications оставались сиротами.
 * Ремонт: ранний снимок HKLM-владения ассоциациями (только вид
 * Capabilities, без расширения HKCU и 64-битным видом, как снимок
 * FileExts) до любого удаления, блок Capabilities опирается на
 * снимок; чужие значения и чужая ссылка не сносятся. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('./neighbour-test230.cjs');

const SRC = path.join(__dirname, '..');
const ROOT = path.join(SRC, '..');
const read = (p) => fs.readFileSync(p, 'utf8');

function assertRepair(src, label) {
  for (const v of ['UninstCapsReplayOurs', 'UninstCapsLicenseOurs']) {
    assert.match(src, new RegExp(`Var ${v}\\b`), `${label}: нет переменной снимка ${v}`);
  }
  const section = src.slice(src.indexOf('Section "Uninstall"'));
  assert.ok(section.length > 0, `${label}: нет секции Uninstall`);
  const at = (needle) => {
    const i = section.indexOf(needle);
    assert.ok(i >= 0, `${label}: не найдено: ${needle}`);
    return i;
  };
  // Снимок: после проверок HKLM, до проверок HKCU (HKCU владение
  // снимок не расширяет) и до первого удаления ассоциаций.
  const snapReplay = at('StrCpy $UninstCapsReplayOurs $UninstReplayOurs');
  const snapLicense = at('StrCpy $UninstCapsLicenseOurs $UninstLicenseOurs');
  const hklmReplay = at(
    '!insertmacro UnCheckValueOurs HKLM "Software\\Classes\\BlitzStats.Replay' +
      '\\shell\\open\\command" "" $UninstReplayOurs',
  );
  const hklmLicense = at(
    '!insertmacro UnCheckValueOurs HKLM "Software\\Classes\\BlitzStats.License' +
      '\\shell\\open\\command" "" $UninstLicenseOurs',
  );
  const hkcuReplay = at(
    '!insertmacro UnCheckValueOurs HKCU "Software\\Classes\\BlitzStats.Replay' +
      '\\shell\\open\\command" "" $UninstReplayOurs',
  );
  const firstDeleteAssocs = at('!insertmacro UnDeleteFileAssocs');
  assert.ok(hklmReplay < snapReplay, `${label}: снимок Replay не после проверки HKLM`);
  assert.ok(hklmLicense < snapLicense, `${label}: снимок License не после проверки HKLM`);
  assert.ok(snapReplay < hkcuReplay, `${label}: снимок Replay расширяется проверкой HKCU`);
  assert.ok(snapLicense < hkcuReplay, `${label}: снимок License расширяется проверкой HKCU`);
  assert.ok(snapReplay < firstDeleteAssocs, `${label}: снимок Replay после удаления ассоциаций`);
  assert.ok(snapLicense < firstDeleteAssocs, `${label}: снимок License после удаления ассоциаций`);
  // Блок Capabilities: после последнего удаления HKLM-ассоциаций,
  // владение — снимком, мёртвого повторного чтения ProgId нет,
  // ссылка сверяется поименно, проверка протокола ProgId жива
  // (BlitzStats.Protocol к этому месту ещё не удалён).
  const capsAt = at('ReadRegStr $0 HKLM "Software\\RegisteredApplications"');
  const lastDeleteHklm = section.lastIndexOf('!insertmacro UnDeleteFileAssocs HKLM ""');
  assert.ok(
    lastDeleteHklm >= 0 && lastDeleteHklm < capsAt,
    `${label}: блок Capabilities не после удаления HKLM`,
  );
  const capsBlock = section.slice(
    capsAt,
    section.indexOf('DeleteRegKey HKLM "Software\\BlitzStats\\Capabilities"', capsAt),
  );
  assert.ok(
    capsBlock.includes('StrCpy $UninstOwnsAssoc $UninstCapsReplayOurs'),
    `${label}: блок Capabilities не опирается на снимок Replay`,
  );
  assert.ok(
    capsBlock.includes('StrCpy $UninstOwnsAssoc $UninstCapsLicenseOurs'),
    `${label}: блок Capabilities не опирается на снимок License`,
  );
  assert.ok(
    !capsBlock.includes('BlitzStats.Replay\\shell\\open\\command'),
    `${label}: мёртвое повторное чтение BlitzStats.Replay в блоке Capabilities`,
  );
  assert.ok(
    !capsBlock.includes('BlitzStats.License\\shell\\open\\command'),
    `${label}: мёртвое повторное чтение BlitzStats.License в блоке Capabilities`,
  );
  assert.ok(
    capsBlock.includes('BlitzStats.Protocol\\shell\\open\\command'),
    `${label}: проверка владения протоколом ProgId потеряна`,
  );
  assert.ok(
    capsBlock.includes('$0 == "Software\\BlitzStats\\Capabilities"'),
    `${label}: ссылка RegisteredApplications без сверки значения`,
  );
  assert.ok(
    capsBlock.includes('DeleteRegValue HKLM "Software\\RegisteredApplications"'),
    `${label}: ссылка RegisteredApplications не снимается вместе с Capabilities`,
  );
}

test('П24AW234: порядок снимка владения и блока Capabilities в деинсталляторе', () => {
  // Корень своего дерева: настольный вариант локально, зеркало —
  // после трансформации координатором при пуше (там ROOT — зеркало).
  const installer = read(path.join(ROOT, 'installer.nsi'));
  assertRepair(installer, 'дерево');
  // Seeded: возврат мёртвого повторного чтения вместо снимка краснеет.
  const seeded = installer
    .replace(
      'StrCpy $UninstOwnsAssoc $UninstCapsReplayOurs',
      '!insertmacro UnCheckValueOurs HKLM "Software\\Classes\\BlitzStats.Replay' +
        '\\shell\\open\\command" "" $UninstOwnsAssoc',
    )
    .replace(
      'StrCpy $UninstOwnsAssoc $UninstCapsLicenseOurs',
      '!insertmacro UnCheckValueOurs HKLM "Software\\Classes\\BlitzStats.License' +
        '\\shell\\open\\command" "" $UninstOwnsAssoc',
    );
  assert.notEqual(seeded, installer, 'seeded-подмена не применилась');
  assert.throws(() => assertRepair(seeded, 'seeded'), /снимок|повторное чтение/);
  // Seeded: снимок, сдвинутый за проверку HKCU, краснеет поименно.
  const lateSnap = installer.replace(
    'StrCpy $UninstCapsReplayOurs $UninstReplayOurs\n  StrCpy $UninstCapsLicenseOurs $UninstLicenseOurs\n',
    '',
  );
  assert.notEqual(lateSnap, installer, 'seeded-удаление снимка не применилось');
  assert.throws(() => assertRepair(lateSnap, 'seeded-без-снимка'));
});

test('П24AW234: portable.nsi того же класса не несёт', () => {
  for (const root of [ROOT, test.mirrorRoot(ROOT)].filter(Boolean)) {
    const portable = read(path.join(root, 'portable.nsi'));
    assert.ok(!portable.includes('Capabilities'), 'portable: есть Capabilities');
    assert.ok(!portable.includes('RegisteredApplications'), 'portable: есть ссылка');
    assert.ok(!portable.includes('UnDeleteFileAssoc'), 'portable: есть удаление ассоциаций');
    assert.ok(!portable.includes('Section "Uninstall"'), 'portable: есть секция Uninstall');
  }
});

// Модель реестра по логике макросов: ассоциации HKLM удаляются до
// блока Capabilities; отремонтированный блок решает по снимку
// HKLM-владения, прежний — повторным чтением уже удалённых ProgId.
function uninstallCaps(reg, repaired) {
  const next = { ...reg };
  const snapshot = {
    replay: next.replayHklm === 'ours',
    license: next.licenseHklm === 'ours',
  };
  for (const k of ['replayHklm', 'licenseHklm']) {
    if (next[k] === 'ours') delete next[k];
  }
  let owns = next.protocolProgId === 'ours';
  if (!owns) owns = repaired ? snapshot.replay : next.replayHklm === 'ours';
  if (!owns) owns = repaired ? snapshot.license : next.licenseHklm === 'ours';
  if (next.link === 'Software\\BlitzStats\\Capabilities' && owns) {
    delete next.link;
    delete next.capabilities;
  }
  return next;
}

test('П24AW234: сценарий QC и чужие значения по модели реестра', () => {
  const qc = {
    protocolProgId: 'foreign',
    replayHklm: 'ours',
    licenseHklm: 'ours',
    capabilities: 'ours',
    link: 'Software\\BlitzStats\\Capabilities',
  };
  // Сценарий QC: чужой протокол, свои ассоциации — сироты нет.
  const fixed = uninstallCaps(qc, true);
  assert.equal(fixed.capabilities, undefined, 'Capabilities осталась сиротой');
  assert.equal(fixed.link, undefined, 'ссылка осталась сиротой');
  assert.equal(fixed.protocolProgId, 'foreign', 'чужой протокол тронут');
  // Прежняя логика на том же сценарии сироту оставляет (seeded).
  const old = uninstallCaps(qc, false);
  assert.equal(old.capabilities, 'ours', 'прежняя логика должна оставлять сироту');
  assert.equal(old.link, 'Software\\BlitzStats\\Capabilities');
  // Только лицензия своя — тоже снимается.
  assert.equal(uninstallCaps({ ...qc, replayHklm: 'foreign' }, true).capabilities, undefined);
  // Контроль: свой протокол ProgId, чужие ассоциации — снимается.
  const ownProtocol = uninstallCaps(
    { ...qc, protocolProgId: 'ours', replayHklm: 'foreign', licenseHklm: 'foreign' },
    true,
  );
  assert.equal(ownProtocol.capabilities, undefined);
  assert.equal(ownProtocol.replayHklm, 'foreign', 'чужая ассоциация тронута');
  // Всё чужое, ссылка нашей формы (другая копия) — не сносится.
  const foreign = uninstallCaps(
    { ...qc, replayHklm: 'foreign', licenseHklm: 'foreign', capabilities: 'foreign' },
    true,
  );
  assert.equal(foreign.capabilities, 'foreign', 'чужие Capabilities снесены');
  assert.equal(foreign.link, 'Software\\BlitzStats\\Capabilities');
  // Владение только в HKCU снимок не расширяет: HKLM чужой — целое.
  const hkcuOnly = uninstallCaps(
    {
      ...qc,
      replayHklm: 'foreign',
      licenseHklm: 'foreign',
      replayHkcu: 'ours',
      capabilities: 'foreign',
    },
    true,
  );
  assert.equal(hkcuOnly.capabilities, 'foreign', 'HKCU-владение снесло чужие Capabilities');
  // Чужая ссылка RegisteredApplications не сносится даже при своих
  // ассоциациях.
  const foreignLink = uninstallCaps({ ...qc, link: 'Software\\Other\\Capabilities' }, true);
  assert.equal(foreignLink.link, 'Software\\Other\\Capabilities');
  assert.equal(foreignLink.capabilities, 'ours');
});
