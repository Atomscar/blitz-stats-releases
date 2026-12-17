// delta-update-core230.js — вынесено из delta-update.js (headroom ≤560):
// подготовка dest/.part/.part.json до сборки (mkdir, symlink/FIFO/
// hardlink проверки), тело дословно из downloadDeltaInner.
const fs = require('node:fs');
const path = require('node:path');
const { deltaError, noteSwallowedSafe } = require('./delta-blockmap.js');
const { sameFilePath } = require('./delta-io.js');
const { ensureRegularPartFile } = require('./delta-opts.js');
function prepareDeltaPartPaths(o) {
  // KN18-230: пустой/не-строковый destPath — coded отказ, не '.part' в cwd.
  if (!o || typeof o.destPath !== 'string' || !o.destPath.trim())
    throw deltaError('bad-option', 'destPath обязателен');
  // LK06-230: dest с хвостовым '/' или '/.' — каталог, не файл:
  // part уезжал в несуществующий каталог без coded отказа.
  if (/[/\\](?:\.|\.\.)?$/.test(o.destPath.trim()))
    throw deltaError('bad-option', 'destPath — каталог, а не файл');
  // LK07-230: dest == старый установщик: финальный rename затёр бы
  // источник копии и rollback после ошибки.
  if (o.oldInstallerPath && sameFilePath(o.destPath, o.oldInstallerPath))
    throw deltaError('dest-is-old-installer', 'destPath совпадает со старым установщиком');
  // JM22-230: dest под файлом — branded coded, не сырой ENOTDIR.
  try {
    fs.mkdirSync(path.dirname(o.destPath), { recursive: true });
  } catch (e) {
    throw deltaError('bad-option', 'каталог destPath недоступен (' + (e?.code || 'ошибка') + ')');
  }
  // AE2b/AE5e: собираем в destPath+'.part', destPath трогаем только
  // rename'ом после сверки sha512. Symlink по destPath раньше урезал/
  // перезаписывал чужой файл; частичная сборка в .part переживает
  // сетевой сбой и второй вызов докачивает только недостающие диапазоны.
  const partPath = o.destPath + '.part';
  const partStatePath = o.destPath + '.part.json';
  if (
    sameFilePath(partPath, o.oldInstallerPath) ||
    sameFilePath(partStatePath, o.oldInstallerPath)
  ) {
    throw deltaError(
      'dest-is-old-installer',
      'временный файл дельты совпадает со старым установщиком',
    );
  }
  for (const [p, label] of [
    [o.destPath, 'destPath'],
    [partPath, 'partPath'],
    [partStatePath, 'partStatePath'],
  ]) {
    // FA09: dest — только проверка каталога; .part/.part.json — ещё и
    // снос FIFO/устройства до любой записи (ensureRegularPartFile).
    if (label === 'destPath') {
      let destStat = null;
      try {
        destStat = fs.lstatSync(p);
      } catch (e) {
        if (!e || e.code !== 'ENOENT') {
          noteSwallowedSafe(e);
        }
      }
      // LE05/LE06-230 + EG04-230: dest — обычный файл, отсутствие или
      // symlink. Symlink НЕ следуем и не трогаем до финального rename:
      // там ссылка сносится и заменяется проверенным файлом, цель цела
      // (при ошибке дельты ссылка и цель остаются как были). Каталог,
      // FIFO и устройство — coded отказ до сети.
      if (destStat && !destStat.isFile() && !destStat.isSymbolicLink())
        throw deltaError('bad-option', label + ' — не обычный файл');
      // LE05-230: symlink на КАТАЛОГ (или FIFO/устройство) — отказ в
      // prepare, до сети: lstat видит только ссылку. Symlink на обычный
      // файл разрешён (EG04: rename заменит ссылку, цель цела), битая
      // ссылка тоже (цели нет — rename её заменит).
      if (destStat && destStat.isSymbolicLink()) {
        let targetStat = null;
        try {
          targetStat = fs.statSync(p);
        } catch (e) {
          if (!e || e.code !== 'ENOENT') noteSwallowedSafe(e);
        }
        if (targetStat && !targetStat.isFile())
          throw deltaError('bad-option', label + ' — symlink не на обычный файл');
      }
    } else ensureRegularPartFile(fs, p, label, true);
  }
  // EG03-230: .part/.part.json как hardlink/symlink на destPath —
  // ссылку сносим до truncate/write, dest при ошибке цел.
  for (const p of [partPath, partStatePath]) {
    let same = false;
    try {
      same = sameFilePath(p, o.destPath);
    } catch (_e) {
      noteSwallowedSafe(_e);
    }
    if (!same) continue;
    try {
      fs.unlinkSync(p);
    } catch (_e) {
      // KN11-230: не снесённая ссылка на dest — coded отказ: open('w+')
      // вызывающего иначе пойдёт по symlink в dest до сверки sha512.
      noteSwallowedSafe(_e);
      throw deltaError('bad-option', 'временный файл дельты — ссылка на dest, не удаляется');
    }
  }
  return { partPath, partStatePath };
}
module.exports = Object.freeze({ prepareDeltaPartPaths });
