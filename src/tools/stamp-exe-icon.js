#!/usr/bin/env node
// stamp-exe-icon.js — stamp icon + version into the unpacked Windows exe
// WITHOUT wine (pure-JS PE edit via resedit). Usage:
//   node tools/stamp-exe-icon.js <path-to-exe> [path-to-ico]
// Version is read from ../package.json (single source of truth).
// !! NEVER run on an NSIS installer/launcher — see fix-icon.js (2.1.8) !!
'use strict';
const fs = require('fs');
const path = require('path');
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
const parts = String(pkg.version)
  .split('.')
  .map((n) => parseInt(n, 10) || 0);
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
const vi = vis[0];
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
res.outputResource(exe);
// Backup + atomic replace, like fix-icon.js.
fs.copyFileSync(exePath, exePath + '.bak');
const tmpPath = exePath + '.tmp-' + process.pid;
fs.writeFileSync(tmpPath, Buffer.from(exe.generate()));
fs.renameSync(tmpPath, exePath);
console.log('stamped OK, version', parts.join('.'), 'new size:', fs.statSync(exePath).size);
