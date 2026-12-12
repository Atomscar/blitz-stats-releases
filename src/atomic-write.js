// atomic-write.js — атомарная запись файлов Blitz Stats (2.2.7, пакет 5а).
// Чистый модуль без Electron: fs инжектится (в main — настоящий fs,
// в diagnostics/server-license — deps.fs, в тестах — обёртки с EPERM).
//
// Зачем: прямая перезапись store.json (truncate + write) при падении или
// потере питания посреди записи оставляла обрезанный файл, а без fsync
// NTFS при потере питания могла обнулить и store.json, и .bak
// (глубокий анализ 12 Dec 2026 02:06). Паттерн write-file-atomic без
// новой зависимости:
//   1) пишем во временный файл В ТОЙ ЖЕ папке (<path>.tmp-<pid>-<seq>);
//   2) fsync временного файла (данные реально на диске);
//   3) rename поверх целевого — на Windows Node/libuv делает MoveFileEx
//      с REPLACE_EXISTING: замена существующего ЗАКРЫТОГО файла работает
//      штатно (store.json никто не держит открытым, single-instance lock);
//   4) при EPERM/EBUSY/EACCES (антивирус/индексатор держит файл) —
//      3 ретрая с паузой, затем честный fallback на прямую запись с
//      уведомлением через opts.onFallback (не молча);
//   5) best-effort fsync папки (POSIX; на Windows открытие папки для
//      fsync не поддерживается — ошибка игнорируется).
// Итог: целевой файл в любой момент — либо старая версия целиком, либо
// новая целиком; обрезанной половины не бывает. Временный файл после
// kill посреди записи может остаться — его чистит pruneStaleTmpSync()
// при следующем старте (single-instance lock гарантирует, что живых
// писателей в этот момент нет).
'use strict';

const path = require('node:path');

let tmpSeq = 0;

function tmpPathFor(filePath) {
  tmpSeq += 1;
  return filePath + '.tmp-' + process.pid + '-' + tmpSeq;
}

function isRetryableRenameError(e) {
  return !!e && (e.code === 'EPERM' || e.code === 'EBUSY' || e.code === 'EACCES');
}

function sleepSync(ms) {
  if (!(ms > 0)) return;
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch (e) {
    // SharedArrayBuffer недоступен — пауза не критична, ретрай всё равно будет.
  }
}

function fsyncDirSync(fsImpl, filePath) {
  if (process.platform === 'win32') return;
  let fd = null;
  try {
    fd = fsImpl.openSync(path.dirname(filePath), 'r');
    fsImpl.fsyncSync(fd);
  } catch (e) {
    // Best-effort: не все ФС/платформы позволяют fsync папки.
  } finally {
    if (fd != null) {
      try {
        fsImpl.closeSync(fd);
      } catch (e) {}
    }
  }
}

// Синхронная атомарная запись. data — string|Buffer.
// opts: { retries=3, retryDelayMs=50, mode=0o600, onFallback(err) }
// Бросает только если не удалось ни атомарно, ни fallback'ом.
function writeAtomicSync(fsImpl, filePath, data, opts) {
  const o = opts || {};
  const retries = o.retries == null ? 3 : o.retries;
  const retryDelayMs = o.retryDelayMs == null ? 50 : o.retryDelayMs;
  const tmp = tmpPathFor(filePath);
  let fd = null;
  try {
    fd = fsImpl.openSync(tmp, 'w', o.mode == null ? 0o600 : o.mode);
    fsImpl.writeSync(fd, data);
    fsImpl.fsyncSync(fd);
    fsImpl.closeSync(fd);
    fd = null;
  } catch (e) {
    if (fd != null) {
      try {
        fsImpl.closeSync(fd);
      } catch (e2) {}
    }
    try {
      fsImpl.unlinkSync(tmp);
    } catch (e2) {}
    throw e;
  }
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      fsImpl.renameSync(tmp, filePath);
      fsyncDirSync(fsImpl, filePath);
      return { atomic: true, attempts: attempt + 1 };
    } catch (e) {
      lastErr = e;
      if (!isRetryableRenameError(e) || attempt === retries) break;
      sleepSync(retryDelayMs * (attempt + 1));
    }
  }
  // Rename не прошёл (файл держит антивирус и т.п.): честный fallback —
  // прямая запись, как до 2.2.7, но с уведомлением вызывающего.
  try {
    fsImpl.unlinkSync(tmp);
  } catch (e) {}
  if (typeof o.onFallback === 'function') {
    try {
      o.onFallback(lastErr);
    } catch (e) {}
  }
  fsImpl.writeFileSync(filePath, data);
  return { atomic: false, attempts: retries + 1, fallbackError: lastErr };
}

// Асинхронная версия: fsPromises — fs.promises (или совместимый инжект).
async function writeAtomicAsync(fsPromises, filePath, data, opts) {
  const o = opts || {};
  const retries = o.retries == null ? 3 : o.retries;
  const retryDelayMs = o.retryDelayMs == null ? 50 : o.retryDelayMs;
  const tmp = tmpPathFor(filePath);
  let handle = null;
  try {
    handle = await fsPromises.open(tmp, 'w', o.mode == null ? 0o600 : o.mode);
    await handle.writeFile(data);
    await handle.sync();
    await handle.close();
    handle = null;
  } catch (e) {
    if (handle) {
      try {
        await handle.close();
      } catch (e2) {}
    }
    try {
      await fsPromises.unlink(tmp);
    } catch (e2) {}
    throw e;
  }
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      await fsPromises.rename(tmp, filePath);
      return { atomic: true, attempts: attempt + 1 };
    } catch (e) {
      lastErr = e;
      if (!isRetryableRenameError(e) || attempt === retries) break;
      await new Promise((r) => setTimeout(r, retryDelayMs * (attempt + 1)));
    }
  }
  try {
    await fsPromises.unlink(tmp);
  } catch (e) {}
  if (typeof o.onFallback === 'function') {
    try {
      o.onFallback(lastErr);
    } catch (e) {}
  }
  await fsPromises.writeFile(filePath, data);
  return { atomic: false, attempts: retries + 1, fallbackError: lastErr };
}

// Чистка карантина битых store: <file>.corrupt-<дата> раньше копились
// навсегда (до 8 МБ каждый). Оставляем последние `keep` и не старше
// maxAgeMs; остальное удаляем. Best-effort, возвращает число удалённых.
function pruneQuarantineSync(fsImpl, filePath, opts) {
  const o = opts || {};
  const keep = o.keep == null ? 3 : o.keep;
  const maxAgeMs = o.maxAgeMs == null ? 30 * 24 * 60 * 60 * 1000 : o.maxAgeMs;
  const now = o.now == null ? Date.now() : o.now;
  const dir = path.dirname(filePath);
  const prefix = path.basename(filePath) + '.corrupt-';
  let names;
  try {
    names = fsImpl.readdirSync(dir);
  } catch (e) {
    return 0;
  }
  const entries = [];
  for (const name of names) {
    if (!name.startsWith(prefix)) continue;
    const full = path.join(dir, name);
    let mtime = 0;
    try {
      mtime = fsImpl.statSync(full).mtimeMs;
    } catch (e) {
      continue;
    }
    entries.push({ full, mtime });
  }
  entries.sort((a, b) => b.mtime - a.mtime);
  let removed = 0;
  entries.forEach((entry, i) => {
    if (i < keep && now - entry.mtime <= maxAgeMs) return;
    try {
      fsImpl.unlinkSync(entry.full);
      removed += 1;
    } catch (e) {}
  });
  return removed;
}

// Чистка временных файлов атомарной записи, оставшихся после kill
// посреди записи: <file>.tmp-* и <file>.bak.tmp-*. Вызывать только при
// старте под single-instance lock — живых писателей тогда нет.
function pruneStaleTmpSync(fsImpl, filePath) {
  const dir = path.dirname(filePath);
  const base = path.basename(filePath);
  let names;
  try {
    names = fsImpl.readdirSync(dir);
  } catch (e) {
    return 0;
  }
  let removed = 0;
  for (const name of names) {
    if (name.startsWith(base + '.tmp-') || name.startsWith(base + '.bak.tmp-')) {
      try {
        fsImpl.unlinkSync(path.join(dir, name));
        removed += 1;
      } catch (e) {}
    }
  }
  return removed;
}

module.exports = {
  writeAtomicSync,
  writeAtomicAsync,
  pruneQuarantineSync,
  pruneStaleTmpSync,
  isRetryableRenameError,
};
