// exe-replace230.cjs — фаза 38 (дедуп-B): общая атомарная замена
// exe для fix-icon.js и stamp-exe-icon.js. Бэкап + атомарная замена:
// падение посреди записи не должно убить exe. HS22: непредсказуемые
// bak/tmp + O_EXCL — чужие .bak/tmp не затираем. ПDT8-230: .bak не
// остаётся рядом с exe — иначе File /r dist\* в installer/portable
// унёс бы копию exe в поставку.
'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');

function replaceExeBytes(exePath, bytes, logLabel) {
  const uniq = process.pid + '-' + crypto.randomBytes(6).toString('hex');
  const bakPath = exePath + '.bak-' + uniq;
  const tmpPath = exePath + '.tmp-' + uniq;
  fs.copyFileSync(exePath, bakPath, fs.constants.COPYFILE_EXCL);
  try {
    fs.writeFileSync(tmpPath, bytes, { flag: 'wx' });
    fs.renameSync(tmpPath, exePath);
  } catch (e) {
    try {
      fs.unlinkSync(tmpPath);
    } catch (unlinkError) {
      console.error(logLabel, unlinkError.message);
    }
    fs.copyFileSync(bakPath, exePath);
    fs.unlinkSync(bakPath);
    throw e;
  }
  fs.unlinkSync(bakPath);
}

module.exports = { replaceExeBytes };
