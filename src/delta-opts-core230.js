// delta-opts-core230.js — вынесено из delta-opts.js (headroom ≤540):
// ensureRegularPartFile + resume-состояние дельты (.part/.part.json),
// тела дословно; реэкспорт из delta-opts.js, API родителя не меняется.
const crypto = require('node:crypto');
const { deltaError, isDeltaError, hasDuplicateJsonKeys, noteSwallowedSafe } =
  require('./delta-blockmap.js');
// FA09: FIFO/сокет/устройство по .part/.part.json блокировали
// синхронную запись навсегда (deadline не спасает). Не-регулярный файл
// сносим до записи; каталог/неудавшийся unlink — честный отказ.
// allowSymlink: symlink снесёт resume-блок вызывающего.
function ensureRegularPartFile(fs, p, label, allowSymlink) {
  let st = null;
  try {
    st = fs.lstatSync(p);
  } catch (e) {
    // FS17/GS08-230: только отсутствие файла — норма; ENOTDIR (родитель —
    // файл), EACCES и прочие не глотаем как «нет файла».
    if (e && e.code === 'ENOENT') return;
    throw deltaError(
      'bad-option',
      label + ' недоступен для проверки (' + (e?.code || 'ошибка') + ')',
    );
  }
  if (st.isDirectory()) throw deltaError('bad-option', label + ' — каталог, а не файл');
  // KN20-230: hardlink (nlink>1) на третий файл отрезаем: truncate/write
  // по .part иначе уничтожает чужой файл с тем же inode.
  if (st.isFile() && !(st.nlink > 1)) return;
  if (allowSymlink && st.isSymbolicLink()) return;
  try {
    fs.unlinkSync(p);
  } catch (_e) {
    throw deltaError('bad-option', label + ' — не обычный файл');
  }
}
// Resume-состояние дельты (вынесено из delta-update.js, ratchet ≤600):
// читается только целое состояние — тот же sha512/размер/диапазоны,
// .part обычный файл ровно нового размера, без дублей ключей JSON.
// Symlink'и пары сносим, не следуем за ними (EG01/02-230: каждый из
// пары проверяем отдельно).
// IM02-230: v2 — hash диапазонов + bitset completed вместо полного
// списка ranges: state на 80k диапазонов был 1,26 МБ и сам отбрасывался
// при чтении (>1 MiB), resume умирал на фрагментированном плане.
// v1 читается для совместимости с уже лежащим .part.json.
// KR02-230: валидация+hash плана — ОДИН проход с чтением start/end по
// разу и memo по массиву плана (WeakMap): writeResumeState после каждого
// диапазона иначе перечитывал весь план (квадрат: 62k чтений на 10
// записях x 1000 диапазонов). План неизменяем после splitRanges
// (completed живёт отдельным Set); guard по длине+newSize ловит
// переиспользование массива под другой план.
// LK01-LK03-230: план resume валиден только целиком: размер и каждый
// диапазон — safe-integer, 0<=start<=end<=newSize. Строковые start/end
// делали rangesHash неоднозначным, NaN/отрицательный размер — мёртвый
// resume, записанный по-тихому.
const planInfoMemo = new WeakMap();
function resumePlanInfo(newSize, ranges) {
  if (!Number.isSafeInteger(newSize) || newSize < 0 || !Array.isArray(ranges))
    return { valid: false, hash: null };
  const memo = planInfoMemo.get(ranges);
  // Фаза31 (KR02 vs NL06): валидный план замораживается при первом
  // проходе (массив и диапазоны), поэтому memo замороженного плана
  // доверяется без перечитывания start/end на каждой записи resume —
  // сверка снимка NL06 давала квадрат чтений и ломала KR02. План после
  // splitRanges неизменяем по контракту выше; незамороженный план
  // по-прежнему сверяется по снимку NL06.
  if (
    memo &&
    memo.valid &&
    memo.frozen &&
    memo.newSize === newSize &&
    memo.length === ranges.length
  ) {
    return memo;
  }
  // П28NL28-NL06: memo сверяет содержимое плана (снимок пар start/end),
  // а не только длину: мутация на месте той же длины не наследует
  // valid/hash чужой геометрии. Сравнение целых дешевле перехеша;
  // hash пересчитывается только при реальном изменении плана.
  if (
    memo &&
    memo.valid &&
    memo.newSize === newSize &&
    memo.length === ranges.length &&
    memo.snapshot
  ) {
    let same = true;
    for (let i = 0; i < ranges.length; i++) {
      const r = ranges[i];
      if (
        !r ||
        typeof r !== 'object' ||
        r.start !== memo.snapshot[i * 2] ||
        r.end !== memo.snapshot[i * 2 + 1]
      ) {
        same = false;
        break;
      }
    }
    if (same) return memo;
  }
  const h = crypto.createHash('sha256');
  const snapshot = [];
  let valid = true;
  for (const r of ranges) {
    if (!r || typeof r !== 'object') {
      valid = false;
      break;
    }
    const start = r.start;
    const end = r.end;
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      end < start ||
      end > newSize
    ) {
      valid = false;
      break;
    }
    h.update(start + ',' + end + ';');
    snapshot.push(start, end);
  }
  let frozen = false;
  if (valid) {
    try {
      for (const r of ranges) Object.freeze(r);
      Object.freeze(ranges);
      frozen = Object.isFrozen(ranges);
    } catch (_e) {
      frozen = false;
      noteSwallowedSafe(_e);
    }
  }
  const info = {
    newSize,
    length: ranges.length,
    valid,
    frozen,
    hash: valid ? h.digest('hex') : null,
    snapshot: valid ? snapshot : null,
  };
  planInfoMemo.set(ranges, info);
  return info;
}
function validResumePlan(newSize, ranges) {
  return resumePlanInfo(newSize, ranges).valid;
}
function rangesHash(ranges, newSize) {
  return resumePlanInfo(newSize, ranges).hash;
}
// LK05-230: чтение state с жёстким капом, не readFileSync без лимита
// после lstat (гонка/подмена читала 5 МиБ при капе 1 МиB).
function readStateTextCapped(fs, partStatePath, cap) {
  if (
    typeof fs.openSync !== 'function' ||
    typeof fs.readSync !== 'function' ||
    typeof fs.closeSync !== 'function'
  )
    return null;
  const noFollow = fs.constants && fs.constants.O_NOFOLLOW ? fs.constants.O_NOFOLLOW : 0;
  const flags =
    fs.constants && fs.constants.O_RDONLY != null ? fs.constants.O_RDONLY | noFollow : 'r';
  const fd = fs.openSync(partStatePath, flags);
  try {
    if (typeof fs.fstatSync === 'function' && !fs.fstatSync(fd).isFile()) return null;
    const buf = Buffer.alloc(cap + 1);
    let total = 0;
    while (total <= cap) {
      const n = fs.readSync(fd, buf, total, cap + 1 - total, total);
      if (!n) break;
      total += n;
    }
    return total > cap ? null : buf.subarray(0, total).toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}
function readResumeState(fs, partPath, partStatePath, ranges, expectedSha512, newSize) {
  const completed = new Set();
  // GS07-230: symlink, который не удалось снести, — coded отказ: иначе
  // openSync('w+') вызывающего пойдёт по ссылке в чужой файл.
  const statNoLink = (p, label) => {
    let st = null;
    try {
      st = fs.lstatSync(p);
    } catch (_e) {
      noteSwallowedSafe(_e);
      return null;
    }
    if (st.isSymbolicLink()) {
      try {
        fs.unlinkSync(p);
      } catch (_e) {
        throw deltaError('bad-option', label + ' — symlink, который не удалось удалить');
      }
      return null;
    }
    return st;
  };
  try {
    const partStat = statNoLink(partPath, 'partPath');
    const stateStat = statNoLink(partStatePath, 'partStatePath');
    if (
      validResumePlan(newSize, ranges) &&
      partStat &&
      stateStat &&
      partStat.isFile() &&
      stateStat.isFile() &&
      partStat.size === newSize &&
      stateStat.size <= 1024 * 1024
    ) {
      const stateText = readStateTextCapped(fs, partStatePath, 1024 * 1024);
      if (stateText == null) return completed;
      if (hasDuplicateJsonKeys(stateText)) return completed;
      const st = JSON.parse(stateText);
      if (st && st.expectedSha512 === expectedSha512 && st.expectedSize === newSize) {
        // KN08-230: версии раздельны: v2 без fallback в v1, неизвестная
        // версия (v3) не читается как v1; completedBits — канонический
        // base64 (re-encode совпадает), мусор Buffer.from не глотает.
        if (st.v === 2) {
          if (
            st.rangesCount === ranges.length &&
            st.rangesHash === rangesHash(ranges, newSize) &&
            typeof st.completedBits === 'string' &&
            /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
              st.completedBits,
            )
          ) {
            const bits = Buffer.from(st.completedBits, 'base64');
            if (
              bits.length === Math.ceil(ranges.length / 8) &&
              bits.toString('base64') === st.completedBits
            ) {
              for (let idx = 0; idx < ranges.length; idx++)
                if (bits[idx >> 3] & (1 << (idx & 7))) completed.add(idx);
            }
          }
        } else if (
          (st.v === undefined || st.v === 1) &&
          JSON.stringify(st.ranges) === JSON.stringify(ranges.map((r) => [r.start, r.end])) &&
          Array.isArray(st.completed)
        ) {
          for (const idx of st.completed) {
            if (Number.isSafeInteger(idx) && idx >= 0 && idx < ranges.length) completed.add(idx);
          }
        }
      }
    }
  } catch (_e) {
    if (isDeltaError(_e)) throw _e; // GS07-230: coded отказ не глотаем
    completed.clear();
    noteSwallowedSafe(_e);
  }
  return completed;
}
function writeResumeState(fs, partStatePath, expectedSha512, newSize, ranges, completedRanges) {
  let tmpPath = null;
  try {
    if (!validResumePlan(newSize, ranges)) return false; // LK01-LK03-230
    ensureRegularPartFile(fs, partStatePath, 'partStatePath', false); // FA09
    const bits = Buffer.alloc(Math.ceil(ranges.length / 8));
    for (const idx of completedRanges)
      if (Number.isSafeInteger(idx) && idx >= 0 && idx < ranges.length)
        bits[idx >> 3] |= 1 << (idx & 7);
    const text = JSON.stringify({
      v: 2,
      expectedSha512,
      expectedSize: newSize,
      rangesCount: ranges.length,
      rangesHash: rangesHash(ranges, newSize),
      completedBits: bits.toString('base64'),
    });
    // KN09-230: tmp непредсказуемый + 'wx' (O_EXCL), как FA07 в cache:
    // подменённый symlink по предсказуемому .tmp не уводит запись.
    let fd = null;
    for (let tryNo = 0; tryNo < 16 && fd == null; tryNo++) {
      tmpPath = partStatePath + '.tmp-' + crypto.randomBytes(8).toString('hex');
      try {
        fd = fs.openSync(tmpPath, 'wx', 0o600);
      } catch (e) {
        if (!e || e.code !== 'EEXIST') throw e;
      }
    }
    if (fd == null) throw deltaError('bad-option', 'partStatePath: tmp не создан');
    try {
      fs.writeFileSync(fd, text);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmpPath, partStatePath);
    tmpPath = null;
    return true; // KN19-230: успех/неудача видны вызывающему
  } catch (_e) {
    noteSwallowedSafe(_e);
    if (tmpPath) {
      try {
        fs.unlinkSync(tmpPath);
      } catch (_e2) {
        noteSwallowedSafe(_e2);
      }
    }
    return false;
  }
}

module.exports = Object.freeze({ ensureRegularPartFile, readResumeState, writeResumeState });
