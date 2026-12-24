// П23GH234 (QC 00:14): чистка призраков не убивает ключ с живой папкой
// из UninstallString; порядок восьми кандидатов — HKLM раньше HKCU.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const nsi = fs.readFileSync(path.join(__dirname, '..', '..', 'installer.nsi'), 'utf8');
test('П23GH234 призрак: живая папка из UninstallString спасает ключ во всех четырёх местах', () => {
  const macro = nsi.slice(
    nsi.indexOf('!macro GhostAliveCheck234'),
    nsi.indexOf('!macroend', nsi.indexOf('!macro GhostAliveCheck234')),
  );
  assert.ok(
    macro.includes('"InstallLocation"') && macro.includes('"UninstallString"'),
    'макрос читает оба источника',
  );
  assert.ok(
    macro.includes('UnquoteUninstallString232') && macro.includes('$' + '{GetParent}'),
    'папка выводится из строки удаления',
  );
  assert.equal(
    (macro.match(/Blitz Stats\.exe/g) || []).length,
    2,
    'exe проверяется по обоим источникам',
  );
  assert.equal(
    (nsi.match(/!insertmacro GhostAliveCheck234 (HKCU|HKLM)/g) || []).length,
    4,
    'четыре места чистки поименно',
  );
  const onInit = nsi.slice(nsi.indexOf('Function .onInit'), nsi.indexOf('Call GuardSilentMove'));
  assert.ok(
    !/ReadRegStr \$0 HK(CU|LM) "\$\{UNINST_KEY\}" "InstallLocation"\n\s*\$\{If\} \$0 == ""\n\s*DeleteRegKey/.test(
      onInit,
    ),
    'старой чистки только по InstallLocation нет',
  );
});
test('П23GH234 порядок восьми кандидатов прежней папки поименно', () => {
  const seg = nsi.slice(
    nsi.indexOf('; 1) InstallLocation, HKLM then HKCU'),
    nsi.indexOf('Call GuardSilentMove'),
  );
  const order = [
    ...seg.matchAll(
      /ReadRegStr \$0 (HKLM|HKCU) "\$\{UNINST_KEY\}" "(InstallLocation|UninstallString)"/g,
    ),
  ].map((m) => `${m[1]}:${m[2]}`);
  assert.deepEqual(order, [
    'HKLM:InstallLocation',
    'HKCU:InstallLocation',
    'HKLM:UninstallString',
    'HKCU:UninstallString',
    'HKLM:InstallLocation',
    'HKCU:InstallLocation',
    'HKLM:UninstallString',
    'HKCU:UninstallString',
  ]);
});
