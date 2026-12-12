// log-rotate.js — ротация логов и чистка Crashpad-дампов (2.2.7, пакет 6,
// находка 03:06; ПАТ 2.2.8: огромная строка не обходит ротацию, trim
// читает только хвост и не ломает UTF-8, keep=0 честно удаляет всё).
// updater.log рос без ротации (у error.log она была), дампы Crashpad
// не чистились никогда: при серии крашей мегабайты копились в userData
// навсегда.
//
// Чистый модуль без Electron: пути и время приходят аргументами,
// тестируется в обычном node (tools/log-rotate.test.cjs). Все функции
// best-effort: лог/чистка никогда не роняют приложение, ошибки
// возвращаются результатом, а не исключением. Обрезка лога пишется
// атомарно (atomic-write.js): краш посреди trim не теряет лог целиком.

const fs = require('node:fs');
const path = require('node:path');
const AtomicWrite = require('./atomic-write.js');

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

function positiveInt(v, fallback) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : fallback;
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
  const start = Math.max(0, size - keepBytes);
  const len = size - start;
  const buf = Buffer.alloc(len);
  const fd = fs.openSync(filePath, 'r');
  try {
    let offset = 0;
    while (offset < len) {
      const read = fs.readSync(fd, buf, offset, len - offset, start + offset);
      if (!(read > 0)) break; // файл усох под нами — берём, что успели
      offset += read;
    }
    return offset === len ? buf : buf.subarray(0, offset);
  } finally {
    try {
      fs.closeSync(fd);
    } catch (e) {
      // Хвост уже прочитан; ошибка закрытия обрезку не отменяет.
    }
  }
}

// Обрезает файл до последних keepBytes байт, выравнивая начало по
// границе строки (первая неполная строка отбрасывается), а если
// перевода строки в хвосте нет — по границе UTF-8 символа, чтобы лог
// не начинался с середины записи/символа. Запись хвоста атомарная.
// keepBytes больше maxBytes не имеет смысла (файл снова сверх порога)
// и ограничивается maxBytes. Возвращает true, если обрезка была.
function trimLogFile(filePath, maxBytes, keepBytes) {
  const max = positiveInt(maxBytes, ERROR_LOG_MAX_BYTES);
  const keep = Math.min(positiveInt(keepBytes, ERROR_LOG_KEEP_BYTES), max);
  let st;
  try {
    st = fs.statSync(filePath);
  } catch (e) {
    return false; // файла ещё нет — обрезать нечего
  }
  if (!st.isFile() || st.size <= max) return false;
  let tail = readTailSync(filePath, st.size, keep);
  const nl = tail.indexOf(0x0a); // '\n'
  if (nl !== -1 && nl + 1 < tail.length) tail = tail.subarray(nl + 1);
  else tail = alignUtf8Start(tail);
  tail = alignUtf8End(tail);
  AtomicWrite.writeAtomicSync(fs, filePath, tail, { retries: 2 });
  return true;
}

// Ограничивает одну строку лога по байтам (ПАТ №5): строка со стеком
// и payload'ом на мегабайт не должна обходить ротацию. Голова строки
// сохраняется до границы UTF-8, дальше честный маркер с числом
// отрезанных байт. Возвращает { buf, truncatedBytes }.
function capLogLine(line, capBytes) {
  // ПСЕТЬ230: null/undefined — пустая строка, а не текст "null" в логе.
  const buf = Buffer.from(line == null ? '' : String(line), 'utf8');
  if (buf.length <= capBytes) return { buf, truncatedBytes: 0 };
  // Резерв под маркер считаем по максимальной длине числа отрезанных
  // байт, чтобы итог не превысил cap, а число в маркере было точным.
  const reserve = Buffer.from(' …[строка обрезана, ещё ' + buf.length + ' байт]', 'utf8').length;
  const head = alignUtf8End(buf.subarray(0, Math.max(0, capBytes - reserve)));
  const omitted = buf.length - head.length;
  const marker = Buffer.from(' …[строка обрезана, ещё ' + omitted + ' байт]', 'utf8');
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
  const keep = Math.min(positiveInt(keepBytes, ERROR_LOG_KEEP_BYTES), max);
  let trimmed = false;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    try {
      trimmed = trimLogFile(filePath, max, keep);
    } catch (e) {
      // Ротация не удалась — запись важнее, пробуем дописать; строка
      // ограничена, поэтому рост за один append ограничен cap'ом.
    }
    const capped = capLogLine(line, keep);
    fs.appendFileSync(filePath, Buffer.concat([capped.buf, Buffer.from('\n')]));
    try {
      if (fs.statSync(filePath).size > max) {
        trimmed = trimLogFile(filePath, max, keep) || trimmed;
      }
    } catch (e) {
      // Пост-trim не удался — следующий append повторит ротацию.
    }
    const result = { ok: true, trimmed };
    if (capped.truncatedBytes > 0) result.truncatedBytes = capped.truncatedBytes;
    return result;
  } catch (e) {
    return { ok: false, trimmed };
  }
}

// Собирает *.dmp рекурсивно (Crashpad кладёт дампы в reports/,
// на Windows бывают completed/pending). Чужие файлы (settings.dat,
// metadata и т.п.) не трогаем вообще.
function collectDumps(dir, out, depth) {
  if (depth > 4) return out;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    return out; // каталога нет — чистить нечего
  }
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) collectDumps(full, out, depth + 1);
    else if (ent.isFile() && /\.dmp$/i.test(ent.name)) {
      try {
        const st = fs.statSync(full);
        out.push({ path: full, mtimeMs: st.mtimeMs, size: st.size });
      } catch (e) {
        // Файл исчез между readdir и stat — пропускаем.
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
  const o = opts || {};
  const keep =
    typeof o.keep === 'number' && Number.isFinite(o.keep) && o.keep >= 0
      ? Math.floor(o.keep)
      : CRASH_DUMP_KEEP;
  const maxAgeDays =
    typeof o.maxAgeDays === 'number' && o.maxAgeDays > 0 ? o.maxAgeDays : CRASH_DUMP_MAX_AGE_DAYS;
  const nowMs = Number.isFinite(o.nowMs) ? o.nowMs : Date.now();
  const cutoff = nowMs - maxAgeDays * 864e5;
  const dumps = collectDumps(String(dir || ''), [], 0).sort((a, b) => b.mtimeMs - a.mtimeMs);
  const removed = [];
  dumps.forEach((d, i) => {
    if (keep > 0 && i === 0) return; // самый новый дамп храним, пока keep>=1
    if (i < keep && d.mtimeMs >= cutoff) return; // в лимите и свежий
    try {
      fs.unlinkSync(d.path);
      removed.push(d.path);
    } catch (e) {
      // Заблокирован/уже удалён — следующая чистка повторит.
    }
  });
  return { scanned: dumps.length, removed, kept: dumps.length - removed.length };
}

module.exports = {
  ERROR_LOG_MAX_BYTES,
  ERROR_LOG_KEEP_BYTES,
  UPDATER_LOG_MAX_BYTES,
  UPDATER_LOG_KEEP_BYTES,
  CRASH_DUMP_KEEP,
  CRASH_DUMP_MAX_AGE_DAYS,
  trimLogFile,
  appendLogRotated,
  pruneCrashDumps,
};
