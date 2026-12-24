// log-rotate.js — ротация логов и чистка Crashpad-дампов (2.2.7, пакет 6,
// updater.log рос без ротации (у error.log она была), дампы Crashpad
// навсегда.
//
// Чистый модуль без Electron: пути и время приходят аргументами,
// тестируется в обычном node (tools/log-rotate.test.cjs). Все функции
// best-effort: лог/чистка никогда не роняют приложение, ошибки
// возвращаются результатом, а не исключением. Обрезка лога пишется
// атомарно (atomic-write.js): краш посреди trim не теряет лог целиком.

const fs = require('node:fs');
const path = require('node:path');
// biome-ignore format: компактно (лимит строк модуля, П28OH28)
const AtomicWrite = require('./atomic-write.js');
const { bytesWord } = require('./delta-blockmap-core230.js');
// Пороги: error.log — как было (200 КБ, хвост ~100 КБ); updater.log
// пишется реже (старт + проверка обновлений каждые 6 ч + debug
// electron-updater), поэтому порог выше: 500 КБ, хвост 250 КБ —
// продавец, которому игрок шлёт файл, видит больше истории.
const ERROR_LOG_MAX_BYTES = 200 * 1024;
const ERROR_LOG_KEEP_BYTES = 100 * 1024;
const UPDATER_LOG_MAX_BYTES = 500 * 1024;
const UPDATER_LOG_KEEP_BYTES = 250 * 1024;

// Дампы: храним последние 5 и не старше 30 дней. Сверх пяти удаляем
// сразу, даже свежие: серия крашей за неделю иначе снова накопит
// мегабайты — именно это чинит находка. Из пятёрки по возрасту
// удаляем всё старше 30 дней, кроме самого нового: если приложение
// не запускали месяц, последний краш всё равно нужен для разбора.
// Семантика keep (ПАТ №7): keep>=1 — самый новый дамп сохраняется
// всегда, даже старше срока; keep=0 — удалить ВСЕ дампы, без
// исключений (явный запрос «ничего не хранить» честнее сюрприза).
const CRASH_DUMP_KEEP = 5;
const CRASH_DUMP_MAX_AGE_DAYS = 30;
// П25CX-QX06: суммарный бюджет дампов — количество/возраст без размера
// оставляли гигабайты в userData. Самый новый дамп храним всегда
// (иммунитет как по возрасту), остальные — пока влезают в бюджет.
const CRASH_DUMP_MAX_TOTAL_BYTES = 2 * 1024 * 1024;

function keepInt(v, fallback) {
  if (v === 0) return 0; // явный ноль — пустой хвост, не дефолт; мусор по-прежнему fallback
  return positiveInt(v, fallback);
}
function positiveInt(v, fallback) {
  // CT34-230: дробное <1 не превращается в 0 и не опустошает лог.
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return fallback;
  const n = Math.floor(v);
  return n >= 1 ? n : fallback;
}

// Сдвигает начало буфера за границу UTF-8: пропускает continuation-
// байты (0x80–0xBF) в начале — хвост, отрезанный посреди символа,
// не начинается с битого байта (ПАТ №6).
function alignUtf8Start(buf) {
  let i = 0;
  while (i < buf.length && (buf[i] & 0xc0) === 0x80) i += 1;
  return i === 0 ? buf : buf.subarray(i);
}

// Убирает неполную UTF-8 последовательность в конце (краш посреди
// append мог оборвать символ): отступаем от конца не дальше 3 байт
// в поисках lead-байта и проверяем, хватает ли continuation-байт.
// EK09-230: хвост лога обязан остаться валидным UTF-8: битые байты
// (0xFF/0xFE, overlong, суррогаты, обрезанные последовательности)
// выбрасываем по одному, валидные символы не трогаем.
function sanitizeUtf8(buf) {
  const out = [];
  let i = 0;
  while (i < buf.length) {
    const b = buf[i];
    if (b < 0x80) {
      out.push(b);
      i += 1;
      continue;
    }
    let need = 0;
    let min = 0;
    if (b >= 0xc2 && b <= 0xdf) {
      need = 1;
      min = 0x80;
    } else if (b >= 0xe0 && b <= 0xef) {
      need = 2;
      min = 0x800;
    } else if (b >= 0xf0 && b <= 0xf4) {
      need = 3;
      min = 0x10000;
    } else {
      i += 1;
      continue;
    }
    if (i + need >= buf.length + 1 || i + need > buf.length - 1) {
      i += 1;
      continue;
    }
    let cp = b & (need === 1 ? 0x1f : need === 2 ? 0x0f : 0x07);
    let ok = true;
    for (let j = 1; j <= need; j++) {
      const c = buf[i + j];
      if ((c & 0xc0) !== 0x80) {
        ok = false;
        break;
      }
      cp = (cp << 6) | (c & 0x3f);
    }
    if (!ok || cp < min || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
      i += 1;
      continue;
    }
    for (let j = 0; j <= need; j++) out.push(buf[i + j]);
    i += need + 1;
  }
  return Buffer.from(out);
}
function alignUtf8End(buf) {
  let i = buf.length - 1;
  let cont = 0;
  while (i >= 0 && cont < 3 && (buf[i] & 0xc0) === 0x80) {
    i -= 1;
    cont += 1;
  }
  if (i < 0) return buf.subarray(0, 0); // одни continuation-байты — мусора не оставляем
  const lead = buf[i];
  let need = 0;
  if ((lead & 0xe0) === 0xc0) need = 1;
  else if ((lead & 0xf0) === 0xe0) need = 2;
  else if ((lead & 0xf8) === 0xf0) need = 3;
  if (need > cont) return buf.subarray(0, i); // символ оборван — отрезаем его целиком
  return buf;
}

// Читает ровно хвост файла (последние keepBytes байт) по offset,
// чанками readSync с учётом коротких чтений. Весь файл в память НЕ
// читается (ПАТ №8): раздувшийся до гигабайт лог обрезается при
// памяти порядка keepBytes, а не размера файла.
function readTailSync(filePath, size, keepBytes) {
  return readTailSized230(filePath, size, keepBytes).buf;
}
function readTailSized230(filePath, size, keepBytes) {
  // DH1549-JO07: контракт шапки — best-effort без исключений: битые
  // аргументы и отсутствующий файл дают пустой хвост, не throw.
  if (
    typeof size !== 'number' ||
    !Number.isFinite(size) ||
    size < 0 ||
    typeof keepBytes !== 'number' ||
    !Number.isFinite(keepBytes) ||
    keepBytes < 0
  )
    return { buf: Buffer.alloc(0), size: 0 };
  const keepCap = Math.floor(keepBytes); /* ПDH0009D17-ZKV04 хвост не капится молча */
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
  } catch (_e) {
    return { buf: Buffer.alloc(0), size: 0 };
  }
  try {
    let actual = Math.floor(size);
    try {
      const st = fs.fstatSync(fd);
      if (st && Number.isFinite(st.size) && st.size >= 0) actual = Math.floor(st.size);
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      /* fstat не удался — прежний size */
    } /* ПDH0009D17-ZKV03 fstat — истина в обе стороны: выросший файл — настоящий хвост, усохший — не пустой (ZKJ05) */
    const start = Math.max(0, actual - keepCap);
    const len = Math.min(keepCap, actual - start);
    let buf;
    try {
      buf = Buffer.alloc(len);
    } catch {
      return { buf: Buffer.alloc(0), size: actual };
    } /* DH1814D16-ZGI10 */
    let offset = 0;
    while (offset < len) {
      const read = fs.readSync(fd, buf, offset, len - offset, start + offset);
      if (!(read > 0)) break; // файл усох под нами — берём, что успели
      offset += read;
    }
    return { buf: offset === len ? buf : buf.subarray(0, offset), size: actual };
  } catch (_e) {
    return { buf: Buffer.alloc(0), size: 0 }; // DH1549-JO07
  } finally {
    try {
      fs.closeSync(fd);
    } catch (_e) {
      // Хвост уже прочитан; ошибка закрытия обрезку не отменяет.
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  }
}

// Обрезает файл до последних keepBytes байт, выравнивая начало по
// границе строки (первая неполная строка отбрасывается), а если
// перевода строки в хвосте нет — по границе UTF-8 символа, чтобы лог
// не начинался с середины записи/символа. Запись хвоста атомарная.
// keepBytes больше maxBytes не имеет смысла (файл снова сверх порога)
// и ограничивается maxBytes. Возвращает true, если обрезка была.
// LB12: symlink непосредственного каталога лога ведёт append/trim
// наружу корня логов (файл-симлинк уже оборонён, каталог — нет).
// Проверяем именно родителя: симлинки выше по пути (userData на
// переносном диске, /tmp на macOS) легитимны и запись не ломают.
function parentDirIsSymlink(filePath) {
  // П31ZLW-ZLW07: проверяется ближайший СУЩЕСТВУЮЩИЙ предок родителя:
  // logs/sub/app.log при logs-симлинке наружу раньше проходил (sub ещё
  // нет, lstat ENOENT), и mkdir создавал sub в чужом каталоге.
  // Симлинки выше существующего обычного каталога по-прежнему
  // легитимны (userData на переносном диске, /tmp на macOS).
  let dir = path.dirname(String(filePath));
  for (;;) {
    try {
      return fs.lstatSync(dir).isSymbolicLink();
    } catch (e) {
      if (e?.code !== 'ENOENT') return true; // fail-closed
      const parent = path.dirname(dir);
      if (parent === dir) return false;
      dir = parent;
    }
  }
}
function trimLogFile(filePath, maxBytes, keepBytes) {
  try {
    return trimLogFileInner(filePath, maxBytes, keepBytes);
  } catch (_e) {
    return false; // best-effort по контракту шапки: trim никогда не бросает
  }
}
function trimLogFileInner(filePath, maxBytes, keepBytes) {
  const max = positiveInt(maxBytes, ERROR_LOG_MAX_BYTES);
  // FQ11-230: keep не больше max — иначе после trim файл снова сверх
  // порога (шапка функции обещала этот кап).
  const keepRequested = keepInt(keepBytes, ERROR_LOG_KEEP_BYTES);
  // EK08-230: keep на 1-2 байта выше max — выравнивание вызывающего
  // по границе строки, уважаем как есть; большой избыток (JZ10/FQ11)
  // капится к max, файл после trim не остаётся сверх порога в разы.
  const keep = keepRequested - max <= 2 ? keepRequested : Math.min(keepRequested, max);
  // Добирание начала строки при таком выравнивании может дать
  // keep+1 байт (строка началась байтом раньше хвоста) — это и есть
  // смысл допуска; при большом избытке предел — max (JZ10).
  const alignLimit =
    keepRequested > max && keepRequested - max <= 2
      ? keep + 1
      : max; /* ПDH0009D17-ZKV02 при keep<=max добирание не выводит за max */
  if (parentDirIsSymlink(filePath)) return false; // LB12
  let st;
  try {
    // FQ09-230: trim через симлинк копировал хвост чужого файла в лог.
    const lst = fs.lstatSync(filePath);
    if (lst.isSymbolicLink() || !lst.isFile()) return false;
    st = lst;
  } catch (_e) {
    return false; // файла ещё нет — обрезать нечего
  }
  if (st.size <= max && keep > 0) return false;
  if (st.size === 0) return false;
  const sizedTail230 = readTailSized230(filePath, st.size, keep);
  let tail = sizedTail230.buf;
  st = {
    size: sizedTail230.size || st.size,
  }; /* ПDH0009D17-ZKV03 tailStart от актуального размера хвоста */
  // EK08-230: хвост ровно с границы строки — первая строка целая,
  // не отбрасываем её как неполную.
  let tailStart = Math.max(0, st.size - keep);
  let startsAtLine = tailStart === 0;
  if (!startsAtLine) {
    const fd = fs.openSync(filePath, 'r');
    try {
      const two = Buffer.alloc(2);
      const read = fs.readSync(fd, two, 0, tailStart >= 2 ? 2 : 1, Math.max(0, tailStart - 2));
      const prev = tailStart >= 2 ? two[1] : two[0];
      startsAtLine = read > 0 && prev === 0x0a;
      // Хвост начался в одном байте от границы строки: строка не
      // теряется из-за одного байта, добираем его (keep приблизителен).
      // JZ10-230: добирание начала строки не выводит файл за max.
      if (
        !startsAtLine &&
        tailStart >= 2 &&
        read === 2 &&
        two[0] === 0x0a &&
        st.size - tailStart + 1 <= alignLimit
      ) {
        tailStart -= 1;
        tail = readTailSync(filePath, st.size, st.size - tailStart);
        startsAtLine = true;
      }
      // EK08/FQ11-230: keep чуть выше max (выравнивание вызывающего) —
      // добираем начало строки в пределах небольшого допуска, а не
      // теряем целую строку; keep в разы выше max капится жёстко.
      if (!startsAtLine && keepRequested > max) {
        const allowance = Math.min(64, (keepRequested - max) * 2 + 2, tailStart);
        if (allowance > 0) {
          const seg = Buffer.alloc(allowance);
          const got = fs.readSync(fd, seg, 0, allowance, tailStart - allowance);
          const nlAt = seg.subarray(0, got).lastIndexOf(0x0a);
          const candidate = tailStart - allowance + nlAt + 1;
          // JZ10-230: allowance не оставляет файл больше max
          // (keep=110/max=100 оставлял 109 байт).
          if (nlAt !== -1 && st.size - candidate <= alignLimit) {
            tailStart = candidate;
            tail = readTailSync(filePath, st.size, st.size - tailStart);
            startsAtLine = true;
          }
        }
      }
    } finally {
      fs.closeSync(fd);
    }
  }
  if (!startsAtLine) {
    const nl = tail.indexOf(0x0a); // '\n'
    // П31ZLW-ZLW12: хвост целиком из обрубка строки с завершающим
    // переводом — тоже неполная строка, отбрасывается в пустой хвост,
    // а не сохраняется с середины записи.
    if (nl !== -1) tail = tail.subarray(nl + 1);
    else tail = alignUtf8Start(tail);
  }
  tail = sanitizeUtf8(alignUtf8End(tail));
  AtomicWrite.writeAtomicSync(fs, filePath, tail, { retries: 2 });
  return true;
}

// Ограничивает одну строку лога по байтам (ПАТ №5): строка со стеком
// и payload'ом на мегабайт не должна обходить ротацию. Голова строки
// сохраняется до границы UTF-8, дальше честный маркер с числом
// отрезанных байт. Возвращает { buf, truncatedBytes }.
function capLogLine(line, capBytes) {
  // ПСЕТЬ230: null/undefined — пустая строка, а не текст "null" в логе.
  // FQ12-230: null-proto/бросающий toString — placeholder, не потеря строки.
  let text = '';
  if (line != null) {
    try {
      text = String(line);
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      text = '[нечитаемая строка лога]';
    }
  }
  const buf = Buffer.from(text, 'utf8');
  if (buf.length <= capBytes) return { buf, truncatedBytes: 0 };
  // Резерв под маркер считаем по максимальной длине числа отрезанных
  // байт, чтобы итог не превысил cap, а число в маркере было точным.
  const reserve = Buffer.from(' …[строка обрезана, ещё ' + buf.length + ' байтов]', 'utf8').length; // П28OH28: резерв по самой длинной форме слова
  if (capBytes < reserve) {
    // Cap меньше полного маркера: компактный маркер, итог всё равно <= cap.
    let marker = Buffer.from(' …[+' + buf.length + ']', 'utf8');
    // ПDO21-230: cap<3 не режет '…' (3 байта) до битого UTF-8 — ascii-маркер.
    if (marker.length > capBytes)
      marker = Buffer.from(capBytes >= 3 ? '…' : '.'.repeat(Math.max(0, capBytes)), 'utf8');
    const head = alignUtf8End(buf.subarray(0, Math.max(0, capBytes - marker.length)));
    const omitted = buf.length - head.length;
    const exact = Buffer.from(' …[+' + omitted + ']', 'utf8');
    if (exact.length <= capBytes) marker = exact;
    const head2 = alignUtf8End(buf.subarray(0, Math.max(0, capBytes - marker.length)));
    return { buf: Buffer.concat([head2, marker]), truncatedBytes: buf.length - head2.length };
  }
  const head = alignUtf8End(buf.subarray(0, Math.max(0, capBytes - reserve)));
  const omitted = buf.length - head.length;
  const marker = Buffer.from(` …[строка обрезана, ещё ${omitted} ${bytesWord(omitted)}]`, 'utf8'); // П28OH28
  return { buf: Buffer.concat([head, marker]), truncatedBytes: omitted };
}
// Дописывает строку в лог с ротацией по размеру: trim ДО записи,
// строка ограничена по размеру, и если после записи файл всё равно
// сверх порога (был чуть ниже порога + длинная строка) — trim ПОСЛЕ,
// чтобы размер после append не превышал maxBytes. Строка пишется как
// есть: чистка секретов — на вызывающем. Возвращает { ok, trimmed }
// (+ truncatedBytes, если строка была обрезана) и никогда не бросает.
function appendLogRotated(filePath, line, maxBytes, keepBytes) {
  const max = positiveInt(maxBytes, ERROR_LOG_MAX_BYTES);
  const keep = Math.min(keepInt(keepBytes, ERROR_LOG_KEEP_BYTES), max);
  let trimmed = false;
  let trimFailed = false; // П26EK-VA09 неудачная ротация названа в результате
  try {
    // П31ZLW-ZLW17: строка капится ДО проверок родителя — побочный
    // эффект toString/капирования огромной строки не открывает окно
    // подмены каталога между проверкой и открытием.
    const capped = capLogLine(line, keep);
    if (parentDirIsSymlink(filePath)) return { ok: false, trimmed }; // LB12
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    if (parentDirIsSymlink(filePath)) return { ok: false, trimmed }; // LB12
    // П31ZLW-ZLW17: inode родителя закрепляется и перепроверяется
    // перед открытием и перед записью: подмена каталога на симлинк
    // во время trim/проверок уводит append в отказ, а не наружу.
    // (Node без openat: остаточное окно между последней проверкой и
    // openSync на Windows не закрывается полностью.)
    const dirZLW = path.dirname(String(filePath));
    let pinnedInoZLW = null;
    try {
      pinnedInoZLW = fs.lstatSync(dirZLW).ino;
    } catch (_e) {
      pinnedInoZLW = null;
    }
    const parentIntactZLW = () => {
      try {
        const st = fs.lstatSync(dirZLW);
        return !st.isSymbolicLink() && (pinnedInoZLW == null || st.ino === pinnedInoZLW);
      } catch (_e) {
        return false;
      }
    };
    try {
      trimmed = trimLogFile(filePath, max, keep);
    } catch (_e) {
      // Ротация не удалась — запись важнее, пробуем дописать; строка
      // ограничена, поэтому рост за один append ограничен cap'ом.
      trimFailed = true;
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
    if (!parentIntactZLW()) return { ok: false, trimmed }; // П31ZLW-ZLW17
    try {
      // Symlink на месте лога не ведёт запись наружу: ссылку убираем,
      // пишем в обычный файл по пути лога (цель ссылки не трогаем).
      // DQ-F25-230: hardlink (nlink>1) — тот же чужой inode: ссылку
      // убираем, содержимое лога переносим в новый обычный файл.
      const lst = fs.lstatSync(filePath);
      if (lst.isSymbolicLink()) fs.unlinkSync(filePath);
      // EK11-230: FIFO/каталог/сокет на месте лога — отказ, а не вечный
      // блок appendFileSync.
      else if (!lst.isFile()) return { ok: false, trimmed };
      else if (lst.nlink > 1) {
        const prev = lst.size <= max ? fs.readFileSync(filePath) : null;
        fs.unlinkSync(filePath);
        if (prev) fs.writeFileSync(filePath, prev, { mode: 0o600 });
      }
    } catch (e) {
      if (e?.code !== 'ENOENT') throw e;
    }
    // EK12-230: лог приватный с рождения (0600), рыхлый существующий
    // ужимаем — как trim/atomic, а не 0644 до первой ротации.
    if (!parentIntactZLW()) return { ok: false, trimmed }; // П31ZLW-ZLW17
    {
      const fd = fs.openSync(filePath, 'a+', 0o600); /* DH2106D16-ZIR07 чтение последнего байта */
      try {
        if (!parentIntactZLW()) {
          // Подмена между проверкой и открытием: не пишем и не chmod-им
          // чужой файл.
          const e = new Error('log-rotate: каталог лога подменён перед открытием');
          e.code = 'ELOOP';
          throw e;
        }
        try {
          fs.fchmodSync(fd, 0o600);
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
        let prefix230 = Buffer.alloc(0);
        let sizeBefore230 = 0;
        if (keep !== 0) {
          /* DH2106D16-ZIR07 оборванная строка без \n отделяется переводом */
          try {
            const size230 = fs.fstatSync(fd).size;
            sizeBefore230 = size230;
            if (size230 > 0) {
              const last230 = Buffer.alloc(1);
              if (fs.readSync(fd, last230, 0, 1, size230 - 1) === 1 && last230[0] !== 10)
                prefix230 = Buffer.from('\n');
            }
          } catch (_e) {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          }
        }
        const tailNl230 =
          capped.buf.length >= keep &&
          sizeBefore230 + prefix230.length + capped.buf.length + 1 > max
            ? Buffer.alloc(0)
            : Buffer.from(
                '\n',
              ); /* ПDH0009D17-ZKV01/ZKV02 перевод вытолкнул бы голову за keep: опускается, следующий append отделит префиксом ZIR07 */
        const data =
          keep === 0 ? Buffer.alloc(0) : Buffer.concat([prefix230, capped.buf, tailNl230]); // keep=0: хвост пуст, даже перевод строки не воскрешает лог
        let off = 0;
        while (off < data.length) {
          const written = fs.writeSync(fd, data, off, data.length - off);
          // FQ10-230: writeSync=0 — честный отказ, не вечный цикл.
          if (!(written > 0) || written > data.length - off) {
            const e = new Error(`log-rotate: writeSync записал ${written} ${bytesWord(written)}`); // П28OH28
            e.code = 'EIO';
            throw e;
          }
          off += written;
        }
      } finally {
        fs.closeSync(fd);
      }
    }
    let oversize = false;
    try {
      if (fs.statSync(filePath).size > max) {
        trimmed = trimLogFile(filePath, max, keep) || trimmed;
      }
      oversize = fs.statSync(filePath).size > max;
      if (oversize) trimFailed = true;
    } catch (_e) {
      // Пост-trim не удался — следующий append повторит ротацию, но
      // результат честно несёт trimFailed/oversize, а не голый ok.
      trimFailed = true;
      oversize = true;
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
    const result = { ok: true, trimmed };
    if (oversize) result.oversize = true;
    if (trimFailed) result.trimFailed = true;
    if (capped.truncatedBytes > 0) result.truncatedBytes = capped.truncatedBytes;
    return result;
  } catch (_e) {
    return { ok: false, trimmed };
  }
}

// Собирает *.dmp рекурсивно (Crashpad кладёт дампы в reports/,
// на Windows бывают completed/pending). Чужие файлы (settings.dat,
// metadata и т.п.) не трогаем вообще.
function collectDumps(dir, out) {
  // Итеративно и без капа глубины: глубокий дамп не остаётся
  // неучтённым, стек не растёт. Symlink-дамп учитываем и удаляем саму
  // ссылку, не цель.
  // GF05-230: symlink-подкаталог проходим только внутрь корня чистки;
  // ссылка наружу (reports -> чужая папка) не даёт удалять вне корня.
  let rootReal = null;
  try {
    // IB14-230: корень-симлинк не ведёт чистку наружу.
    if (fs.lstatSync(dir).isSymbolicLink()) return out;
    rootReal = fs.realpathSync(dir);
  } catch (_e) {
    return out;
  }
  const insideRoot = (real) => real === rootReal || real.startsWith(rootReal + path.sep);
  const stack = [dir];
  const seenDirs = new Set();
  // П31ZLW-ZLW09: кап порции как у карантина JO04 — не больше 2000
  // дампов и 50000 записей каталога за вызов; остаток доберёт
  // следующая чистка, патологическое дерево старт не вешает.
  let scannedTotalZLW = 0;
  while (stack.length && out.length < 2000 && scannedTotalZLW <= 50000) {
    const cur = stack.pop();
    let real;
    try {
      real = fs.realpathSync(cur);
    } catch (_e) {
      continue; // каталога нет — чистить нечего
    }
    if (seenDirs.has(real)) continue;
    seenDirs.add(real);
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch (_e) {
      continue;
    }
    for (const ent of entries) {
      scannedTotalZLW += 1;
      if (scannedTotalZLW > 50000 || out.length >= 2000) break; // П31ZLW-ZLW09
      const full = path.join(cur, ent.name);
      // IU19-230: каталог/FIFO с именем *.dmp — тоже дамп на удаление,
      // а не вечный житель; каталог не обходим внутрь как папку дампов.
      if (/\.dmp$/i.test(ent.name) && !ent.isSymbolicLink()) {
        try {
          const st = fs.lstatSync(full);
          out.push({
            path: full,
            mtimeMs: st.mtimeMs,
            size: st.size,
            nonFile: !st.isFile(),
            isDir: st.isDirectory(), // П31ZLW-ZLW08
          });
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
        continue;
      }
      if (ent.isDirectory()) stack.push(full);
      // FQ13-230: symlink-подкаталог (reports -> реальная папка)
      // проходим; циклы режет seenDirs по realpath выше.
      // GF05-230: но только если цель внутри корня чистки.
      else if (ent.isSymbolicLink()) {
        let isDir = false;
        try {
          isDir = fs.statSync(full).isDirectory() && insideRoot(fs.realpathSync(full));
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
        if (isDir) stack.push(full);
        else if (/\.dmp$/i.test(ent.name)) {
          try {
            const st = fs.lstatSync(full);
            out.push({ path: full, mtimeMs: st.mtimeMs, size: st.size });
          } catch (_e) {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          }
        }
      } else if ((ent.isFile() || ent.isSymbolicLink()) && /\.dmp$/i.test(ent.name)) {
        try {
          const st = fs.lstatSync(full);
          out.push({ path: full, mtimeMs: st.mtimeMs, size: st.size });
        } catch (_e) {
          // Файл исчез между readdir и lstat — пропускаем.
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
      }
    }
  }
  return out;
}

// Чистка старых дампов: остаются последние `keep` по mtime и не
// старше maxAgeDays. keep>=1: самый новый сохраняется всегда, даже
// старше срока. keep=0: удаляются все (ПАТ №7). Отрицательный/
// нечисловой keep — значение по умолчанию, а не «удалить всё».
// opts: { keep, maxAgeDays, nowMs }. Возвращает
// { scanned, removed: [paths], kept } и никогда не бросает.
function pruneCrashDumps(dir, opts) {
  try {
    return pruneCrashDumpsInner(dir, opts);
  } catch (_e) {
    // IB15-230: контракт «никогда не бросает» — и на битых аргументах.
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    return { scanned: 0, removed: [], kept: 0, failedRemovals: 0 };
  }
}
function pruneCrashDumpsInner(dir, opts) {
  if (typeof dir !== 'string' || !dir)
    return { scanned: 0, removed: [], kept: 0, failedRemovals: 0 };
  // П31ZLW: поля opts читаются один раз; бросающий геттер — чистка
  // не идёт вслепую по дефолтам.
  const o = {};
  for (const k of ['keep', 'maxAgeDays', 'maxTotalBytes', 'nowMs']) {
    try {
      o[k] = opts && (typeof opts === 'object' || typeof opts === 'function') ? opts[k] : undefined;
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      return { scanned: 0, removed: [], kept: 0, failedRemovals: 0 };
    }
  }
  // DQ-F26-230: дробный keep (0.5) — не явный keep=0: дефолт.
  const keep =
    typeof o.keep === 'number' && Number.isInteger(o.keep) && o.keep >= 0
      ? o.keep
      : CRASH_DUMP_KEEP;
  const maxAgeDays =
    typeof o.maxAgeDays === 'number' &&
    Number.isFinite(o.maxAgeDays) &&
    o.maxAgeDays >= 0 && // П31ZLW-ZLW10 явный 0 — не дефолт (как keep=0/XI05)
    // EK10-230: абсурдный возраст (1e308 переполнял cutoff в
    // -Infinity) — мусор, а не «хранить вечно»: дефолт.
    o.maxAgeDays <= 3650
      ? o.maxAgeDays
      : CRASH_DUMP_MAX_AGE_DAYS; // ПBQ4-230: Infinity не отключает возрастной prune молча
  const dumps = collectDumps(String(dir || ''), []);
  let nowMs = Number.isFinite(o.nowMs) ? o.nowMs : Date.now();
  // GF06-230: nowMs далеко впереди реальных часов — skew, а не «прошло
  // 10 лет»: возрастной prune по нему сносил свежие дампы сверх keep.
  // Опорное «сейчас» тогда — mtime новейшего дампа (keep всё равно
  // enforced, keep=0 по-прежнему удаляет все).
  // LB13: порог skew 1 день, не 7: +6д сносил свежие дампы сверх keep.
  if (nowMs > Date.now() + 864e5 && dumps.length) {
    nowMs = Math.max(...dumps.map((d) => d.mtimeMs));
  }
  // JZ11-230: симметрично GF06 — nowMs далеко в прошлом (все дампы
  // «из будущего» относительно него) это skew часов, а не возраст:
  // effMtime давал всем -Infinity, сортировка с NaN-компаратором
  // сносила новейшие. Опорное «сейчас» — mtime новейшего дампа.
  if (dumps.length && dumps.every((d) => d.mtimeMs > nowMs + 1000)) {
    nowMs = dumps.reduce((m, d) => Math.max(m, d.mtimeMs), -Infinity);
  }
  const cutoff = nowMs - maxAgeDays * 864e5;
  // EK10-230: mtime с дробной частью на <1 с впереди целого nowMs —
  // гранулярность часов ФС, а не скачок: такой дамп настоящий newest.
  // Дальнее будущее по-прежнему считается самым старым.
  const effMtime = (d) => (d.mtimeMs > nowMs + 1000 ? -Infinity : Math.min(d.mtimeMs, nowMs));
  // JZ11: -Infinity - -Infinity = NaN — порядок будущих дампов по mtime.
  dumps.sort((a, b) => {
    const ea = effMtime(a);
    const eb = effMtime(b);
    return ea !== eb ? eb - ea : b.mtimeMs - a.mtimeMs;
  });
  const removed = [];
  // ПBQ4-230: иммунитет «самый новый» — только реально newest по mtime;
  // будущий mtime сортируется вниз, и старый дамп на i=0 не должен
  // получать иммунитет вместо свежего.
  // ПDO19-230: будущий mtime в newest не входит — иначе настоящий
  // новейший дамп терял иммунитет и удалялся, оставался только будущий.
  const newestMtime = dumps.reduce((m, d) => Math.max(m, effMtime(d)), -Infinity);
  const maxTotalBytes =
    typeof o.maxTotalBytes === 'number' && Number.isFinite(o.maxTotalBytes) && o.maxTotalBytes >= 0 // П31ZLW-ZLW10 явный 0 — не дефолт
      ? o.maxTotalBytes
      : CRASH_DUMP_MAX_TOTAL_BYTES;
  let keptBytes = 0;
  let failedRemovals = 0; // П23DB234 неудавшееся удаление заряжает бюджет
  dumps.forEach((d, i) => {
    // П31ZLW-ZLW10: иммунитет новейшего не перекрывает явный
    // maxAgeDays=0 («по возрасту не хранить ничего»).
    if (
      keep > 0 &&
      maxAgeDays > 0 &&
      i === 0 &&
      effMtime(d) >= newestMtime &&
      newestMtime > -Infinity &&
      Math.max(0, d.size || 0) <= maxTotalBytes
    ) {
      // П29QY29-QY13 бюджет и для самого нового
      keptBytes += Math.max(0, d.size || 0);
      return; // самый новый храним
    }
    if (i < keep && d.mtimeMs >= cutoff && keptBytes + Math.max(0, d.size || 0) <= maxTotalBytes) {
      keptBytes += Math.max(0, d.size || 0);
      return; // в лимите, свежий и в бюджете размера
    }
    try {
      // П31ZLW-ZLW08: каталог *.dmp удаляется только пустым (rmdir),
      // чужие файлы внутри рекурсивно не сносятся; FIFO/сокет —
      // unlink, как раньше.
      if (d.nonFile && d.isDir) fs.rmdirSync(d.path);
      else fs.unlinkSync(d.path);
      removed.push(d.path);
    } catch (_e) {
      // П23DB234: неудалённое заряжает бюджет и считается поименно.
      failedRemovals++;
      keptBytes += Math.max(0, d.size || 0);
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  });
  return { scanned: dumps.length, removed, kept: dumps.length - removed.length, failedRemovals };
}

// JZ13-230: exports заморожен, как у ipc-* модулей.
module.exports = Object.freeze({
  ERROR_LOG_MAX_BYTES,
  ERROR_LOG_KEEP_BYTES,
  UPDATER_LOG_MAX_BYTES,
  UPDATER_LOG_KEEP_BYTES,
  CRASH_DUMP_KEEP,
  CRASH_DUMP_MAX_AGE_DAYS,
  CRASH_DUMP_MAX_TOTAL_BYTES,
  trimLogFile,
  readTailSync,
  appendLogRotated,
  pruneCrashDumps,
});
