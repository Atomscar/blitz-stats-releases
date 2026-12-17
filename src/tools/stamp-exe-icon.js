#!/usr/bin/env node
// stamp-exe-icon.js — stamp icon + version into the unpacked Windows exe
// WITHOUT wine (pure-JS PE edit via resedit). Usage:
//   node tools/stamp-exe-icon.js <path-to-exe> [path-to-ico]
// Version is read from ../package.json (single source of truth).
// !! NEVER run on an NSIS installer/launcher — see fix-icon.js (2.1.8) !!

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ResEdit = require('resedit');

const exePath = process.argv[2];
const icoPath = process.argv[3] || path.join(__dirname, '..', 'assets', 'icon.ico');
if (!exePath || !fs.existsSync(exePath)) {
  console.error('Usage: node tools/stamp-exe-icon.js <path-to-exe> [path-to-ico]');
  process.exit(1);
}
const exeBuf = fs.readFileSync(exePath);
if (exeBuf.includes(Buffer.from('NullsoftInst', 'ascii'))) {
  console.error('REFUSED: ' + exePath + ' is an NSIS installer/launcher (NullsoftInst).');
  process.exit(2);
}
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
// HS21: мусорная версия — отказ, а не тихий штамп 0.0.0.0.
if (!/^\d+\.\d+\.\d+$/.test(String(pkg.version || ''))) {
  console.error('REFUSED: версия в package.json не X.Y.Z: ' + pkg.version);
  process.exit(2);
}
const parts = String(pkg.version).split('.').map(Number);
if (parts.some((n) => n > 65535)) {
  console.error('REFUSED: компонент версии > 65535: ' + pkg.version);
  process.exit(2);
}
while (parts.length < 4) parts.push(0);

const exe = ResEdit.NtExecutable.from(exeBuf);
const res = ResEdit.NtExecutableResource.from(exe);
const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(icoPath));
console.log('ico images:', iconFile.icons.length);
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
const targets = groups.length ? groups : [{ id: 1, lang: 1033 }];
for (const g of targets) {
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    g.id,
    g.lang,
    iconFile.icons.map((i) => i.data),
  );
}
const vis = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
if (!vis.length) {
  console.error('no version info found');
  process.exit(1);
}
// HS21: обновляем ВСЕ VersionInfo записи, не только первую.
for (const vi of vis) {
  vi.setFileVersion(parts[0], parts[1], parts[2], parts[3], 1033);
  vi.setProductVersion(parts[0], parts[1], parts[2], parts[3], 1033);
  const langs = vi.getAvailableLanguages();
  const lang = (langs && langs[0]) || { lang: 1033, codepage: 1200 };
  const values = vi.getStringValues(lang);
  values.FileDescription = 'Blitz Stats';
  values.ProductName = 'Blitz Stats';
  values.CompanyName = 'Blitz Stats';
  values.LegalCopyright = 'Blitz Stats';
  values.FileVersion = parts.join('.');
  values.ProductVersion = parts.join('.');
  values.OriginalFilename = 'Blitz Stats.exe';
  values.InternalName = 'Blitz Stats';
  vi.setStringValues(lang, values);
  vi.outputToResourceEntries(res.entries);
}
res.outputResource(exe);
// Backup + atomic replace, like fix-icon.js.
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
  } catch (cleanupError) {
    console.error('[cleanup] tmp мог не создаться:', cleanupError.message);
  }
  fs.copyFileSync(bakPath, exePath);
  fs.unlinkSync(bakPath);
  throw e;
}
// ПDT8-230: .bak не остаётся рядом с exe — иначе File /r dist\* в
// installer/portable унёс бы копию exe в поставку.
fs.unlinkSync(bakPath);
console.log('stamped OK, version', parts.join('.'), 'new size:', fs.statSync(exePath).size);
