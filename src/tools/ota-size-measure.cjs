'use strict';
/*
 * ota-size-measure.cjs — ПОТ1-230: замер пары артефактов OTA.
 * Считает размеры старой/новой пары (asar или Setup), дельту в байтах
 * и процентах и размер blockmap, если дан. Честный инструмент замера:
 * вывод на реальной паре версий делается в CI/на ПК владельца, здесь
 * никакой цифры не выдумывается. Использование:
 *   node tools/ota-size-measure.cjs <old> <new> [blockmap]
 * Выход — JSON одной строкой, exit 2 при ошибке использования.
 */
const fs = require('node:fs');

function measurePair(oldSize, newSize, blockmapSize) {
  for (const [name, v] of [
    ['oldSize', oldSize],
    ['newSize', newSize],
  ]) {
    if (!Number.isSafeInteger(v) || v <= 0) throw new Error(name + ' должен быть > 0');
  }
  if (
    blockmapSize !== undefined &&
    blockmapSize !== null &&
    (!Number.isSafeInteger(blockmapSize) || blockmapSize < 0)
  ) {
    throw new Error('blockmapSize должен быть >= 0');
  }
  const deltaBytes = newSize - oldSize;
  return {
    oldSize,
    newSize,
    deltaBytes,
    deltaPercent: Math.round((deltaBytes / oldSize) * 10000) / 100,
    blockmapSize: blockmapSize ?? null,
    // Дельта-загрузка имеет смысл, только если blockmap заметно меньше
    // полного артефакта; порог назван явно, а не спрятан в «выгодно».
    differentialWorthIt:
      blockmapSize === undefined || blockmapSize === null ? null : blockmapSize < newSize / 2,
  };
}

function sizeOf(p) {
  const st = fs.statSync(p);
  if (!st.isFile()) throw new Error('не файл: ' + p);
  return st.size;
}

if (require.main === module) {
  const [oldPath, newPath, blockmapPath] = process.argv.slice(2);
  if (!oldPath || !newPath) {
    console.error('usage: node tools/ota-size-measure.cjs <old> <new> [blockmap]');
    process.exit(2);
  }
  try {
    const r = measurePair(
      sizeOf(oldPath),
      sizeOf(newPath),
      blockmapPath ? sizeOf(blockmapPath) : null,
    );
    console.log(JSON.stringify({ old: oldPath, new: newPath, ...r }));
  } catch (e) {
    console.error('[ota-size] ОШИБКА: ' + e.message);
    process.exit(1);
  }
}

module.exports = { measurePair };
