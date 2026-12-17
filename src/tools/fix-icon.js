// fix-icon.js — replace the embedded icon of a Windows .exe with the single
// branded Blitz Stats icon (assets/icon.ico). Pure JS via `resedit`, no Wine
// needed (electron-builder cannot set the Windows icon on Linux without it,
// which is why unpacked builds used to ship with the default Electron icon).
// Usage: node tools/fix-icon.js <path-to-exe> [path-to-ico]
// The icon file is NOT bundled into the app (see package.json "files").
//
// !! NEVER run this on an NSIS installer or NSIS launcher !!
// 2.1.8 PROOF: the 2.1.8 Setup was post-processed with this script and
// Windows refused to run it — NSIS "Installer integrity check has failed".
// The downloaded file was byte-perfect (size + sha512 matched), so the file
// was NOT damaged in transit: ANY edit of a finished NSIS installer breaks
// its internal integrity check. NSIS exes (Setup AND the portable launcher)
// get their icon ONLY at makensis compile time: the portable launcher from
// the plain `Icon` directive, the Setup installer from `!define MUI_ICON` /
// `MUI_UNINSTALLICON` (a plain `Icon` line is overridden by MUI2's default
// icon — see installer.nsi, 2.1.9).
// This script now REFUSES files containing the NSIS signature
// ("NullsoftInst") and must be used ONLY on the unpacked Electron exe
// (dist/win-unpacked/Blitz Stats.exe), which has no such integrity check.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { NtExecutable, NtExecutableResource, Resource, Data } = require('resedit');

const exePath = process.argv[2];
const icoPath = process.argv[3] || path.join(__dirname, '..', 'assets', 'icon.ico');
if (!exePath || !fs.existsSync(exePath)) {
  console.error('Usage: node tools/fix-icon.js <path-to-exe> [path-to-ico]');
  process.exit(1);
}
const exeBuf = fs.readFileSync(exePath);
// NSIS guard (2.1.9): a finished NSIS installer/launcher must never be
// rewritten — it breaks the NSIS integrity check on Windows.
if (exeBuf.includes(Buffer.from('NullsoftInst', 'ascii'))) {
  console.error(
    'REFUSED: ' + exePath + ' is an NSIS installer/launcher (contains "NullsoftInst").',
  );
  console.error(
    'Its icon comes from the .nsi script at makensis time (MUI_ICON for the Setup, `Icon` for the portable launcher) —',
  );
  console.error('rewriting it afterwards breaks the NSIS integrity check on Windows (see 2.1.8).');
  process.exit(2);
}
const exe = NtExecutable.from(fs.readFileSync(exePath));
const res = NtExecutableResource.from(exe);
const iconFile = Data.IconFile.from(fs.readFileSync(icoPath));
const groups = Resource.IconGroupEntry.fromEntries(res.entries);
console.log('existing icon groups:', groups.map((g) => g.id + '/' + g.lang).join(', ') || '(none)');
const targets = groups.length ? groups : [{ id: 1, lang: 0 }];
for (const g of targets) {
  Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    g.id,
    g.lang,
    iconFile.icons.map((item) => item.data),
  );
}
const groupId = targets[0].id;
const lang = targets[0].lang;
res.outputResource(exe);
// Бэкап + атомарная замена: падение посреди записи не должно убить exe.
// HS22: непредсказуемые bak/tmp + O_EXCL — чужие .bak/tmp не затираем.
const uniq = process.pid + '-' + crypto.randomBytes(6).toString('hex');
const bakPath = exePath + '.bak-' + uniq;
const tmpPath = exePath + '.tmp-' + uniq;
fs.copyFileSync(exePath, bakPath, fs.constants.COPYFILE_EXCL);
try {
  fs.writeFileSync(tmpPath, Buffer.from(exe.generate()), { flag: 'wx' });
  fs.renameSync(tmpPath, exePath);
} catch (e) {
  try {
    fs.unlinkSync(tmpPath);
  } catch (unlinkError) {
    console.error('[fix-icon] tmp cleanup:', unlinkError.message);
  }
  fs.copyFileSync(bakPath, exePath);
  fs.unlinkSync(bakPath);
  throw e;
}
// ПDT8-230: .bak не остаётся рядом с exe — иначе File /r dist\* в
// installer/portable унёс бы копию exe в поставку.
fs.unlinkSync(bakPath);
console.log(
  'icon replaced in ' +
    exePath +
    ' (group ' +
    groupId +
    ', lang ' +
    lang +
    ', ' +
    iconFile.icons.length +
    ' sizes from ' +
    icoPath +
    ')',
);
