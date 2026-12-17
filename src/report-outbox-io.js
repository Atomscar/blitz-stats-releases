// report-outbox-io.js — вынесено из report-outbox.js (ratchet ≤600):
// мелкие помощники очереди и проверка файла очереди перед чтением.
const BACKOFF_BASE_MS = 60 * 1000;
const BACKOFF_MAX_MS = 60 * 60 * 1000;

function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function strictNum(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  // ПDH1546D16-ZEZ02: каноническая числовая строка синка — то же число.
  if (typeof v === 'string' && /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(v.trim())) {
    const n = Number(v.trim());
    return Number.isFinite(n) ? n : null;
  }
  return null;
}
function backoffMs(attempts, retryAfterMs) {
  const ra = strictNum(retryAfterMs);
  if (ra != null && ra <= 0) return 0; // CT30/LI13-230: 0/отрицательный — сразу
  if (ra != null && ra > 0) return Math.min(BACKOFF_MAX_MS, Math.max(1000, ra));
  const n = Math.max(1, Math.floor(strictNum(attempts) || 1));
  return Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** (n - 1));
}
// Статус приёмника: число или числовая строка '429' — оба распознаются.
function statusOf(res) {
  if (!res || typeof res !== 'object') return 0;
  // JC19-230: статус снимком один раз — flip-getter не подменяет возврат.
  let status;
  try {
    status = res.status;
  } catch {
    return 0;
  }
  // LI13-230: HTTP-статус только 100-599; 99/'099' — не статус.
  if (Number.isInteger(status) && status >= 100 && status <= 599) return status;
  if (typeof status === 'string' && /^\d{3}$/.test(status)) {
    const n = Number(status);
    return n >= 100 && n <= 599 ? n : 0;
  }
  return 0;
}
// IB04/IB06-230: FIFO/не-файл не читаем (readFileSync зависнет),
// раздутый файл не парсим целиком в память. Возвращает
// 'ok' | 'not-file' | 'too-large'; ошибки stat (ENOENT и пр.) — 'ok',
// дальше обычная ветка existsSync/read вызывающего.
function checkOutboxFile(fsImpl, filePath, max) {
  // JC20-230: битый max — fail-closed, не пропуск капа размера.
  if (!Number.isFinite(max) || max <= 0) return 'too-large';
  try {
    const lst = typeof fsImpl.lstatSync === 'function' ? fsImpl.lstatSync(filePath) : null;
    if (lst && !lst.isFile() && !lst.isSymbolicLink()) return 'not-file';
    const st =
      lst && lst.isSymbolicLink() && typeof fsImpl.statSync === 'function'
        ? fsImpl.statSync(filePath)
        : lst;
    if (st && !st.isFile()) return 'not-file';
    if (st && st.size > max * 72 * 1024) return 'too-large';
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    // JC20-230: ELOOP/EACCES — не ok; только ENOENT идёт обычным путём.
    if (!_e || _e.code !== 'ENOENT') return 'not-file';
  }
  return 'ok';
}

// П28KG28-KO02: карантинные копии очереди ротируются по возрасту, а не
// блокируют save навсегда после пяти повреждений; clear (отзыв согласия)
// удаляет тела копий, а не оставляет их в userData. Каталоги с именем
// копии слот не занимают и не удаляются; симлинк удаляется сам, не цель.
function quarantineCopies(fsImpl, filePath) {
  if (!filePath || !fsImpl || typeof fsImpl.readdirSync !== 'function') return null;
  const dir = filePath.replace(/[^/\\]*$/, '') || '.';
  const base = filePath.slice(dir === '.' ? 0 : dir.length);
  let names;
  try {
    names = fsImpl.readdirSync(dir);
  } catch (e) {
    return e && e.code === 'ENOENT' ? [] : null;
  }
  const out = [];
  for (const name of names) {
    const n = String(name);
    if (n !== base + '.corrupt' && !n.startsWith(base + '.corrupt-')) continue;
    const full = (dir === '.' ? '' : dir) + n;
    let st = null;
    try {
      st = typeof fsImpl.lstatSync === 'function' ? fsImpl.lstatSync(full) : fsImpl.statSync(full);
    } catch (_e) {
      continue; // исчезла между readdir и lstat — слота не занимает
    }
    if (st && typeof st.isDirectory === 'function' && st.isDirectory()) continue;
    out.push({ full, mtime: st && Number.isFinite(st.mtimeMs) ? st.mtimeMs : 0 });
  }
  return out.sort((a, b) => a.mtime - b.mtime || (a.full < b.full ? -1 : 1));
}
function pruneQuarantineCopies(fsImpl, filePath, keep) {
  const copies = quarantineCopies(fsImpl, filePath);
  if (!copies) return false;
  let left = copies.length;
  for (const c of copies) {
    if (left <= keep) break;
    try {
      fsImpl.unlinkSync(c.full);
      left -= 1;
    } catch (e) {
      if (e && e.code === 'ENOENT') left -= 1;
      else if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
  }
  return left <= keep;
}
function clearOutboxStorage(fsImpl, filePath) {
  if (!filePath) return true;
  if (!fsImpl || typeof fsImpl.unlinkSync !== 'function') return false;
  let ok = pruneQuarantineCopies(fsImpl, filePath, 0);
  try {
    fsImpl.unlinkSync(filePath);
  } catch (e) {
    if (!e || e.code !== 'ENOENT') ok = false;
  }
  const left = quarantineCopies(fsImpl, filePath);
  return ok && !!left && left.length === 0;
}

// Битый файл — в карантин рядом, а не под нож следующему save.
// Возвращает true, если save надо заблокировать (карантин не удался
// и исходник на месте); исчезнувший файл save не блокирует (IB07-230).
function quarantineOutboxFile(fsImpl, filePath, nowMs) {
  // JC21-230: null fs — blocked, не throw вне try.
  if (!filePath || !fsImpl || typeof fsImpl.renameSync !== 'function') return true;
  const realFs = require('node:fs');
  const exists = (p) => {
    try {
      return (
        (typeof fsImpl.existsSync === 'function' && fsImpl.existsSync(p)) || realFs.existsSync(p)
      );
    } catch {
      return true;
    }
  };
  try {
    // EK16/JC22-230: коллизия/TOCTOU не затирает прежний .corrupt:
    // linkSync эксклюзивен (EEXIST — следующее имя), rename — только
    // после повторной проверки существования цели.
    // DH2114-N10: кап карантинных копий — переполнение диска очередью копий
    // хуже заблокированного save; старые копии не затираем и не плодим новые.
    // П28KG28-KO02: перед новой копией старые ротируются до 4 (кап 5
    // сохраняется, диск не плодится), blocked — только если ротация
    // реально не удалась и слотов по-прежнему нет.
    if (!pruneQuarantineCopies(fsImpl, filePath, 4)) {
      const copies = quarantineCopies(fsImpl, filePath);
      if (!copies || copies.length >= 5) return true;
    }
    for (let i = 0; i <= 100; i++) {
      const target =
        i === 0 ? filePath + '.corrupt' : filePath + '.corrupt-' + nowMs + (i > 1 ? '-' + i : '');
      if (exists(target)) {
        if (i === 0) {
          // DH2114-N10: .corrupt уже есть. Тот же inode (hardlink неудачной
          // попытки, unlink исходника упал) — копию не плодим, повторяем
          // только unlink исходника. Другой inode — новая битая очередь,
          // ей положена timestamp-копия. Без stat доказать «новая» нельзя —
          // blocked без новой копии.
          let sameFile = null;
          try {
            if (typeof fsImpl.statSync === 'function') {
              const a = fsImpl.statSync(filePath);
              const b = fsImpl.statSync(target);
              sameFile = !!(a && b && a.ino && a.ino === b.ino);
            }
          } catch (_e) {
            sameFile = null;
          }
          if (sameFile === false) continue;
          try {
            fsImpl.unlinkSync(filePath);
            return false;
          } catch (_e) {
            return true;
          }
        }
        continue;
      }
      if (typeof fsImpl.linkSync === 'function' && typeof fsImpl.unlinkSync === 'function') {
        try {
          fsImpl.linkSync(filePath, target);
        } catch (e) {
          if (e && e.code === 'EEXIST') continue;
          throw e;
        }
        try {
          fsImpl.unlinkSync(filePath);
        } catch (e) {
          // DH2114-N10: исходник не удалился — созданный link откатываем,
          // иначе каждый повтор плодит ещё одну .corrupt-копию без бюджета.
          try {
            fsImpl.unlinkSync(target);
          } catch (_e2) {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e2);
          }
          throw e;
        }
        return false;
      }
      if (exists(target)) continue;
      fsImpl.renameSync(filePath, target);
      return false;
    }
    return true; // IU17: кап коллизий — blocked
  } catch (_e) {
    return !_e || _e.code !== 'ENOENT';
  }
}

module.exports = {
  BACKOFF_BASE_MS,
  BACKOFF_MAX_MS,
  isObj,
  strictNum,
  backoffMs,
  statusOf,
  checkOutboxFile,
  quarantineOutboxFile,
  pruneQuarantineCopies,
  clearOutboxStorage,
};
