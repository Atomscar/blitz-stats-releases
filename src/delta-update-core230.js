// delta-update-core230.js — вынесено из delta-update.js (headroom ≤560):
// подготовка dest/.part/.part.json до сборки (mkdir, symlink/FIFO/
// hardlink проверки), тело дословно из downloadDeltaInner.
const fs = require('node:fs');
const path = require('node:path');
const {
  deltaError,
  noteSwallowedSafe,
  parseBlockMap,
  computePlan,
  splitRanges,
  formatBytes,
  bytesWord,
  DEFAULT_MAX_DOWNLOAD_RATIO,
} = require('./delta-blockmap.js');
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
        if (e?.code !== 'ENOENT') {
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
      if (destStat?.isSymbolicLink()) {
        let targetStat = null;
        try {
          targetStat = fs.statSync(p);
        } catch (e) {
          if (e?.code !== 'ENOENT') noteSwallowedSafe(e);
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
// planDeltaDownload: валидация blockmap/кэша и план диапазонов,
// тело дословно из downloadDeltaInner (ratchet: delta-update ≤600).
function planDeltaDownload(o, expectedSize) {
  const oldMap = parseBlockMap(o.oldBlockMap);
  const newMap = parseBlockMap(o.newBlockMap);
  if (expectedSize != null && newMap.totalSize !== expectedSize) {
    throw deltaError(
      'blockmap-size-mismatch',
      'blockmap описывает ' +
        newMap.totalSize +
        ' ' +
        bytesWord(newMap.totalSize) +
        ', канал обещает ' +
        expectedSize +
        ' ' +
        bytesWord(expectedSize), // П28OH28
    );
  }
  let oldStat = null;
  try {
    oldStat = fs.statSync(o.oldInstallerPath);
  } catch (_e) {
    throw deltaError('cache-missing', 'старый установщик не найден в кэше дельты'); // GS16-230
  }
  if (!oldStat.isFile())
    throw deltaError('cache-missing', 'старый установщик не обычный файл в кэше дельты'); // ПDH2254D16-ZKA11 каталог/FIFO размером с blockmap дельту не собирает
  if (oldStat.size !== oldMap.totalSize) {
    throw deltaError(
      'cache-size-mismatch',
      'кэш установщика ' +
        oldStat.size +
        ' ' +
        bytesWord(oldStat.size) +
        ', его blockmap описывает ' +
        oldMap.totalSize +
        ' ' +
        bytesWord(oldMap.totalSize), // П28OH28
    );
  }
  const plan = computePlan(oldMap, newMap, { mergeGapBytes: o.mergeGapBytes });
  const rawRatio = Number(o.maxDownloadRatio);
  const maxRatio =
    o.maxDownloadRatio != null && Number.isFinite(rawRatio) && rawRatio >= 0 && rawRatio <= 1
      ? rawRatio
      : DEFAULT_MAX_DOWNLOAD_RATIO;
  if (plan.downloadBytes > plan.newSize * maxRatio) {
    const err = deltaError(
      'delta-not-worth-it',
      'дельта ' +
        formatBytes(plan.downloadBytes) +
        ' из ' +
        formatBytes(plan.newSize) +
        ' — полная загрузка честнее',
    );
    err.plan = plan;
    throw err;
  }
  // AE5c: без expectedSize из подписанного канала повторный блок не
  // должен раздувать файл на порядки (copy-амплификация): рост больше
  // чем вдвое + 64 МБ без якоря размера — отказ, полная загрузка честнее.
  if (expectedSize == null && plan.newSize > plan.oldSize * 2 + 64 * 1024 * 1024) {
    throw deltaError(
      'expected-size-required',
      'без expectedSize дельта не раздувает установщик с ' +
        plan.oldSize +
        ' до ' +
        plan.newSize +
        ' ' +
        bytesWord(plan.newSize), // П28OH28
    );
  }
  const ranges = splitRanges(plan.ops, o.chunkBytes);
  return { plan, ranges };
}
module.exports = Object.freeze({ prepareDeltaPartPaths, planDeltaDownload });
