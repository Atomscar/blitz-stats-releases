// log-rotate.js — ротация логов и чистка Crashpad-дампов (2.2.7, пакет 6,
// находка 03:06). updater.log рос без ротации (у error.log она была),
// дампы Crashpad не чистились никогда: при серии крашей мегабайты
// копились в userData навсегда.
//
// Чистый модуль без Electron: пути и время приходят аргументами,
// тестируется в обычном node (tools/log-rotate.test.cjs). Все функции
// best-effort: лог/чистка никогда не роняют приложение, ошибки
// возвращаются результатом, а не исключением.

const fs = require('node:fs');
const path = require('node:path');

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
const CRASH_DUMP_KEEP = 5;
const CRASH_DUMP_MAX_AGE_DAYS = 30;

// Обрезает файл до последних keepBytes байт, выравнивая начало по
// границе строки (первая неполная строка отбрасывается), чтобы лог
// не начинался с середины записи/UTF-8 символа. Возвращает true,
// если обрезка была.
function trimLogFile(filePath, maxBytes, keepBytes) {
  let st;
  try {
    st = fs.statSync(filePath);
  } catch (e) {
    return false; // файла ещё нет — обрезать нечего
  }
  if (!st.isFile() || st.size <= maxBytes) return false;
  const raw = fs.readFileSync(filePath);
  let tail = raw.subarray(Math.max(0, raw.length - keepBytes));
  const nl = tail.indexOf(0x0a); // '\n'
  if (nl !== -1 && nl + 1 < tail.length) tail = tail.subarray(nl + 1);
  fs.writeFileSync(filePath, tail);
  return true;
}

// Дописывает строку в лог с ротацией по размеру ДО записи (как
// раньше делал error.log, теперь общий механизм на оба лога).
// Строка пишется как есть: чистка секретов — на вызывающем.
// Возвращает { ok, trimmed } и никогда не бросает.
function appendLogRotated(filePath, line, maxBytes, keepBytes) {
  let trimmed = false;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    try {
      trimmed = trimLogFile(filePath, maxBytes, keepBytes);
    } catch (e) {
      /* ротация не удалась — запись важнее, пробуем дописать */
    }
    fs.appendFileSync(filePath, String(line) + '\n');
    return { ok: true, trimmed };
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
        /* файл исчез между readdir и stat — пропускаем */
      }
    }
  }
  return out;
}

// Чистка старых дампов: остаются последние `keep` по mtime и не
// старше maxAgeDays (самый новый — всегда, даже старше срока).
// opts: { keep, maxAgeDays, nowMs }. Возвращает
// { scanned, removed: [paths], kept } и никогда не бросает.
function pruneCrashDumps(dir, opts) {
  const o = opts || {};
  const keep = typeof o.keep === 'number' && o.keep >= 0 ? o.keep : CRASH_DUMP_KEEP;
  const maxAgeDays =
    typeof o.maxAgeDays === 'number' && o.maxAgeDays > 0 ? o.maxAgeDays : CRASH_DUMP_MAX_AGE_DAYS;
  const nowMs = typeof o.nowMs === 'number' ? o.nowMs : Date.now();
  const cutoff = nowMs - maxAgeDays * 864e5;
  const dumps = collectDumps(String(dir || ''), [], 0).sort((a, b) => b.mtimeMs - a.mtimeMs);
  const removed = [];
  dumps.forEach((d, i) => {
    if (i === 0) return; // самый новый дамп не удаляем никогда
    if (i < keep && d.mtimeMs >= cutoff) return; // в лимите и свежий
    try {
      fs.unlinkSync(d.path);
      removed.push(d.path);
    } catch (e) {
      /* заблокирован/уже удалён — следующая чистка повторит */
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
