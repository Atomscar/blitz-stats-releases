// delta-opts.js — вынесено из delta-update.js (ratchet ≤600):
// валидация опций downloadDelta до сети и диска: sha512 из подписанного
// канала, https URL без credentials, maxDownloadRatio, dest != старый
// установщик, expectedSize. Возвращает {o, expectedSize} с очищенным URL.
const { deltaError, isDeltaError, coerceSize, noteSwallowedSafe } = require('./delta-blockmap.js');
const { sameFilePath } = require('./delta-io.js');
const {
  ensureRegularPartFile,
  readResumeState,
  writeResumeState,
} = require('./delta-opts-core230.js');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
// IM08-230: destPath под Windows на границе: управляющие символы,
// reserved-имена (CON/PRN/...), trailing space/dot компонента, ADS
// (x.exe:stream), длина компонента с суффиксом .part.json — coded
// bad-option до сети, а не сырой OS-error посреди дельты.
function validateDestPath(dest) {
  const bad = () => {
    // П31ZLK01: путь в ошибку не кладём вовсе — первые 128 символов
    // содержат C:/Users/<имя>/..., имя пользователя уезжало в лог.
    throw deltaError('bad-option', 'destPath недопустим для Windows');
  };
  if (dest.length > 2048) bad(); // JM21-230: ~8k на границе, не сырой OS-error
  for (const ch of dest) {
    const cp = ch.codePointAt(0);
    if (cp < 32 || cp === 127 || '<>"|?*'.includes(ch)) bad();
  }
  const parts = dest.split(/[\\/]+/).filter((part) => part !== '');
  parts.forEach((part, idx) => {
    if (part === '.' || part === '..') return;
    if (/^[A-Za-z]:$/.test(part) && idx === 0) return; // диск C:
    if (part.includes(':')) bad(); // ADS / drive-relative
    if (/[. ]$/.test(part)) bad();
    // DH1426D16-ZDZ07: полный набор Windows, как autostart-paths:
    // COM0/LPT0, CONIN$/CONOUT$/CLOCK$, надстрочные COM¹/LPT².
    const stem = part
      .split('.')[0]
      .replace(/[. ]+$/, '')
      .toLowerCase()
      .replace(/¹/g, '1')
      .replace(/²/g, '2')
      .replace(/³/g, '3');
    if (
      ['con', 'prn', 'aux', 'nul', 'conin$', 'conout$', 'clock$'].includes(stem) ||
      /^(com|lpt)[0-9]$/.test(stem)
    )
      bad();
    const limit = idx === parts.length - 1 ? 245 : 255; // +.part.json
    if (part.length > limit) bad();
  });
  if (!parts.length) bad();
}
// JM11-230: __proto__ в опциях — не снимок полей, а подмена прототипа:
// validate видел поля через цепочку, Object.assign их терял (false-ok).
function rejectProtoKeys(src) {
  for (const k of Object.keys(src))
    if (k === '__proto__' || k === 'constructor' || k === 'prototype')
      throw deltaError('bad-option', 'опции дельты содержат запрещённый ключ ' + k);
}
function validateDeltaOpts(opts) {
  // FS15/FS16-230: снимок опций одним чтением каждого ключа: getter,
  // меняющий значение между проверкой и Object.assign, не подменяет
  // уже проверенный sha512/fetchRange.
  const src = opts && typeof opts === 'object' ? opts : {};
  let o = {};
  try {
    rejectProtoKeys(src); // JM11-230
    for (const key of Object.keys(src)) o[key] = src[key];
    for (const key of [
      'expectedSha512',
      'oldInstallerPath',
      'destPath',
      'newUrl',
      'fetchRange',
      'sleep',
      'onProgress',
      'allowHttp',
      'maxDownloadRatio',
      'expectedSize',
      'oldBlockMap',
      'newBlockMap',
      'mergeGapBytes',
      'chunkBytes',
      'retries',
      'deadlineMs',
      'rangeTimeoutMs',
      'retryDelayMs',
      'concurrency',
      'allowedRedirectHosts',
    ]) {
      if (!(key in o) && key in src) o[key] = src[key];
    }
  } catch (_e) {
    throw deltaError('bad-option', 'опции дельты не читаются');
  }
  if (typeof o.expectedSha512 !== 'string' || !o.expectedSha512) {
    throw deltaError('no-sha512', 'дельта без sha512 из подписанного канала запрещена');
  }
  // AE5a: формат sha512 проверяем до сети, а не после скачивания всего.
  if (!/^[A-Za-z0-9+/]{85}[AQgw]==$/.test(o.expectedSha512)) {
    // FS12-230 canonical
    throw deltaError('bad-sha512', 'expectedSha512 должен быть sha512 base64 (88 символов)');
  }
  if (!o.oldInstallerPath || !o.destPath || !o.newUrl) {
    throw deltaError('bad-option', 'дельте нужны oldInstallerPath, destPath и newUrl');
  }
  // EG10/11-230: типы опций на границе: destPath=123 и sleep='x' —
  // bad-option сразу, а не сырой TypeError посреди загрузки/retry.
  for (const key of ['oldInstallerPath', 'destPath', 'newUrl']) {
    if (typeof o[key] !== 'string' || !o[key] || o[key].includes('\0'))
      throw deltaError('bad-option', key + ' должен быть непустой строкой');
  }
  validateDestPath(o.destPath); // IM08-230
  for (const key of ['fetchRange', 'sleep', 'onProgress']) {
    if (o[key] != null && typeof o[key] !== 'function')
      throw deltaError('bad-option', key + ' должен быть функцией');
  }
  // AE5c: newUrl валидируем всегда, даже при downloadBytes=0 (file://
  // раньше не проверялся, когда качать было нечего).
  {
    let u = null;
    try {
      u = new URL(String(o.newUrl));
    } catch {
      u = null;
    }
    const loopbackHttp =
      u &&
      u.protocol === 'http:' &&
      o.allowHttp === true &&
      (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]');
    if (!u || (u.protocol !== 'https:' && !loopbackHttp)) {
      throw deltaError('bad-url', 'нужен https URL установщика');
    }
    u.username = '';
    u.password = '';
    u.hash = ''; // GS09-230: fragment с токеном в сеть/логи не тащим
    o = Object.assign({}, o, { newUrl: u.toString() });
    // GS10-230: снимок allowlist — мутация массива после валидации не видна.
    if (Array.isArray(o.allowedRedirectHosts)) {
      try {
        o = Object.assign({}, o, { allowedRedirectHosts: Array.from(o.allowedRedirectHosts) });
      } catch (_e) {
        throw deltaError('bad-option', 'allowedRedirectHosts не читается'); // ПDH2254D16-ZKA08 бросающий Proxy — coded bad-option, не сырой throw
      }
    }
  }
  // AE5b: maxDownloadRatio — только число; true/'' раньше приводились
  // Number() к 1/0 и молча меняли порог дельты.
  if (
    o.maxDownloadRatio != null &&
    (typeof o.maxDownloadRatio !== 'number' ||
      !Number.isFinite(o.maxDownloadRatio) ||
      o.maxDownloadRatio < 0 ||
      o.maxDownloadRatio > 1)
  ) {
    throw deltaError('bad-option', 'maxDownloadRatio должен быть числом 0..1');
  }
  if (sameFilePath(o.destPath, o.oldInstallerPath)) {
    throw deltaError(
      'dest-is-old-installer',
      'destPath совпадает со старым установщиком — кэш не трогаем',
    );
  }
  const expectedSize = o.expectedSize == null ? null : coerceSize(o.expectedSize);
  if (o.expectedSize != null && expectedSize == null) {
    throw deltaError('bad-option', 'expectedSize должен быть положительным целым');
  }
  return { o, expectedSize };
}
// GA05/GA06-230: ошибка fetch не несёт сырой message (URL с token) наружу.
// GK23-25-230: code/status сохраняем только у НАШИХ брендированных
// deltaError; инжектированная ошибка не подделает aborted/status, а
// бросающие getter'ы code/status не пробрасывают сырой секрет.
function sanitizedFetchError(e, fallbackCode, message) {
  let code = fallbackCode;
  let status = null;
  const branded = isDeltaError(e);
  // Классификационные коды инжектированного fetchRange (range-unavailable
  // и т.п.) сохраняем: по ним delta-update решает retry. Чувствительные
  // aborted/timeout/deadline/bad-option — только у брендированных наших.
  // GS04-230: sha512/size-mismatch решают судьбу .part (keepPart) —
  // инжектированный fetch их не подделывает.
  const sensitive = [
    'aborted',
    'timeout',
    'deadline',
    'bad-option',
    'sha512-mismatch',
    'size-mismatch',
    'delta-busy',
  ];
  try {
    const raw = e && (typeof e === 'object' || typeof e === 'function') ? e.code : null;
    if (
      typeof raw === 'string' &&
      /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(raw) && // IM07-230: ENOSPC и др.
      (branded || !sensitive.includes(raw.toLowerCase()))
    )
      code = raw;
  } catch (_e) {
    noteSwallowedSafe(_e);
  }
  try {
    const rawStatus = e && (typeof e === 'object' || typeof e === 'function') ? e.status : null;
    if (branded && Number.isSafeInteger(rawStatus) && rawStatus >= 100 && rawStatus <= 599)
      status = rawStatus; // ПDH2254D16-ZKA03 статус только у брендированных deltaError, инжектированный 404 retry не отключает
  } catch (_e) {
    noteSwallowedSafe(_e);
  }
  const err = deltaError(code, message);
  if (status != null) err.status = status;
  return err;
}
// GK26-230: timeoutMs — число или числовая строка из store; мусор — дефолт.
function timeoutOption(value, fallback) {
  if (typeof value === 'bigint')
    return value <= 0n ? fallback : value > 3600000n ? 3600000 : Number(value); // JM13-230
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\d+(\.\d+)?$/.test(value.trim())
        ? Number(value)
        : NaN;
  return Number.isFinite(n) && n > 0
    ? Math.min(60 * 60 * 1000, Math.max(1, Math.floor(n)))
    : fallback;
}
// GK18-21-230: снимок опций; бросающий getter — coded bad-option.
function snapshotOptions(opts, keysArg) {
  const keys = typeof keysArg === 'string' ? keysArg.split(' ') : keysArg;
  const src = opts || {};
  const o = {};
  try {
    rejectProtoKeys(src && typeof src === 'object' ? src : {}); // JM11-230
    for (const k of keys) o[k] = src[k];
    if (keys.includes('allowHttp')) o.allowHttp = o.allowHttp === true;
    if (Array.isArray(o.allowedRedirectHosts))
      o.allowedRedirectHosts = Array.from(o.allowedRedirectHosts);
  } catch (_e) {
    noteSwallowedSafe(_e);
    throw deltaError('bad-option', 'опции загрузки не читаются');
  }
  return o;
}
// Content-Range ответа Range-запроса (вынесено из delta-net.js, ratchet ≤600):
// чистая функция без состояния, поведение дословно прежнее.
const parseContentRange = (res) => {
  let range;
  try {
    // JM14-230: null/бросающие headers — «нет диапазона», не сырой throw.
    range = String(res?.headers?.['content-range'] || '');
  } catch (_e) {
    noteSwallowedSafe(_e);
    return { total: null, contentRange: null };
  }
  const safe = (t) => {
    const n = Number(t);
    return Number.isSafeInteger(n) ? n : null;
  };
  // GK33-230: единица диапазона регистронезависима ('Bytes ...').
  let m = range.match(/^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i);
  if (m) {
    const start = safe(m[1]);
    const end = safe(m[2]);
    const total = m[3] !== '*' ? safe(m[3]) : null;
    // GA08/GK34-230: start>end, end>=total и названный, но небезопасный total — не валидный Content-Range с
    // total=null.
    const valid =
      start != null &&
      end != null &&
      start <= end &&
      (m[3] === '*' || (total != null && end < total));
    return { total: valid ? total : null, contentRange: valid ? { start, end } : null }; // П31ZLK05 битый диапазон: total из того же заголовка не факт, как system-net230
  }
  m = range.match(/^bytes\s+\*\/(\d+)$/i);
  if (m) return { total: safe(m[1]), contentRange: null };
  return { total: null, contentRange: null };
};
// GS01-230: один destPath — одна загрузка: конкурентный вызов на тот же
// .part получал ok:true при чужом файле / сырой ENOENT. Второй — coded
// отказ delta-busy, вызывающий откатывается на полную загрузку.
// IM01-230: ключ канонизируется под Windows (case, trailing space/dot
// компонента, ADS x.exe:stream — тот же файл), опции снимаются
// снимком ДО lock'а (getter destPath не расходится lock/запись:
// fn получает снимок), а рядом с dest — межпроцессный lockfile
// (вторая инстанция/updater-helper не пишут в общий .part).
const inFlightDests = new Set();
const DELTA_OPT_KEYS =
  'expectedSha512 oldInstallerPath destPath newUrl fetchRange sleep onProgress ' +
  'allowHttp maxDownloadRatio expectedSize oldBlockMap newBlockMap mergeGapBytes ' +
  'chunkBytes retries deadlineMs rangeTimeoutMs retryDelayMs concurrency ' +
  'allowedRedirectHosts';
function snapshotDeltaOpts(opts) {
  const src = opts && typeof opts === 'object' ? opts : {};
  const o = {};
  try {
    rejectProtoKeys(src); // JM11-230
    for (const key of Object.keys(src)) o[key] = src[key];
    for (const key of DELTA_OPT_KEYS.split(' ')) if (!(key in o) && key in src) o[key] = src[key];
  } catch (_e) {
    noteSwallowedSafe(_e);
    throw deltaError('bad-option', 'опции дельты не читаются');
  }
  return o;
}
function destLockKey(dest) {
  // JM01-230: symlink-каталог — тот же .part: канонизируем существующего
  // предка через realpath, недостающий хвост добавляем как есть.
  let resolved = path.resolve(dest);
  {
    let dir = path.dirname(resolved);
    const tail = [path.basename(resolved)];
    for (;;) {
      try {
        resolved = path.join(fs.realpathSync(dir), ...tail);
        break;
      } catch (_e) {
        const parent = path.dirname(dir);
        if (parent === dir) break;
        tail.unshift(path.basename(dir));
        dir = parent;
      }
    }
  }
  const parts = resolved.split(/[\\/]+/).filter((part) => part !== '');
  const canon = parts.map((part) => {
    let c = part.replace(/[. ]+$/, '');
    if (!/^[A-Za-z]:$/.test(c)) c = c.split(':')[0].replace(/[. ]+$/, ''); // ADS
    return c.toLowerCase();
  });
  return canon.join('/');
}
function acquireFileLock(dest, key) {
  const dir = path.dirname(path.resolve(dest));
  const name =
    '.blitz-delta-' + crypto.createHash('sha256').update(key).digest('hex').slice(0, 24) + '.lock';
  const token = process.pid + ':' + crypto.randomBytes(8).toString('hex') + ':' + Date.now();
  // JM05-230: fail-closed. Без межпроцессного lock'а fn не запускаем:
  // раньше dest под файлом молча работал без lock'а вообще.
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (e) {
    throw deltaError(
      'delta-lock-failed',
      'каталог destPath недоступен (' + (e?.code || 'ошибка') + ')',
    );
  }
  // JM02/JM03-230: FIFO/каталог/symlink на месте lockfile не читаем
  // (readFileSync(FIFO) вешал навсегда) и не сносим чужой объект —
  // берём детерминированный alt-lock рядом; конкуренты сойдутся на нём
  // же, а регулярный живой lock alt'ом не обходится (JM04-230).
  for (const suffix of ['', '.alt', '.alt2']) {
    const lockPath = path.join(dir, name + suffix);
    const got = tryAcquireLockPath(lockPath, token);
    if (got) return got;
  }
  throw deltaError('delta-busy', 'дельта на этот destPath уже выполняется');
}
function tryAcquireLockPath(lockPath, token) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const fd = fs.openSync(lockPath, 'wx');
      try {
        fs.writeFileSync(fd, token);
      } finally {
        fs.closeSync(fd);
      }
      return { lockPath, token };
    } catch (e) {
      if (e?.code !== 'EEXIST') {
        throw deltaError(
          'delta-lock-failed',
          'lockfile дельты не создать (' + (e?.code || 'ошибка') + ')',
        );
      }
      // Занято: живой владелец — delta-busy в любом возрасте (JM04-230:
      // deadlineMs вправе быть сутками, age>6h lock не крадёт); мёртвый
      // pid/мусор старше минуты — снимаем и пробуем ещё раз.
      let stale = false;
      try {
        const st = fs.lstatSync(lockPath);
        const ageMs = Date.now() - st.mtimeMs;
        if (!st.isFile()) return null; // JM02/JM03-230: чужой объект, alt-lock
        if (st.size > 4096) {
          if (ageMs > 60000) {
            fs.unlinkSync(lockPath);
            stale = true;
          }
        } else {
          const content = fs.readFileSync(lockPath, 'utf8');
          const pid = Number(content.split(':')[0]);
          let alive = false;
          if (Number.isSafeInteger(pid) && pid > 0 && pid !== process.pid) {
            try {
              process.kill(pid, 0);
              alive = true;
            } catch (killErr) {
              alive = !!killErr && killErr.code === 'EPERM';
            }
          }
          // П27FA-VR03: живой pid при токене старше 7 суток — переиспользованный
          // pid мёртвого владельца, а не вечный delta-busy (delta-операция
          // столько не живёт); свежий lock живого владельца честно занят.
          const tokenAtFA = Number(content.split(':')[2]);
          const tokenAgeFA =
            Number.isFinite(tokenAtFA) && tokenAtFA > 0 ? Date.now() - tokenAtFA : ageMs;
          stale = (!alive && (pid > 0 || ageMs > 60000)) || tokenAgeFA > 7 * 86400000;
          if (stale) {
            const again = fs.lstatSync(lockPath);
            if (
              again.isFile() &&
              again.dev === st.dev &&
              again.ino === st.ino &&
              fs.readFileSync(lockPath, 'utf8') === content
            )
              fs.unlinkSync(lockPath);
            else stale = false;
          }
        }
      } catch (_e) {
        noteSwallowedSafe(_e);
        stale = false;
      }
      if (!stale) throw deltaError('delta-busy', 'дельта на этот destPath уже выполняется');
    }
  }
  throw deltaError('delta-busy', 'дельта на этот destPath уже выполняется');
}
async function withDeltaDestLock(opts, fn) {
  const snap = snapshotDeltaOpts(opts); // IM01b-230: снимок до lock'а
  const dest = typeof snap.destPath === 'string' && snap.destPath ? snap.destPath : null;
  const key = dest ? destLockKey(dest) : null;
  if (key && inFlightDests.has(key))
    throw deltaError('delta-busy', 'дельта на этот destPath уже выполняется');
  const fileLock = key ? acquireFileLock(dest, key) : null;
  if (key) inFlightDests.add(key);
  try {
    return await fn(snap);
  } finally {
    if (key) inFlightDests.delete(key);
    if (fileLock) {
      try {
        // JM02-230: подменённый FIFO при release тоже не читаем.
        const st = fs.lstatSync(fileLock.lockPath);
        if (
          st.isFile() &&
          st.size <= 4096 &&
          fs.readFileSync(fileLock.lockPath, 'utf8') === fileLock.token
        )
          fs.unlinkSync(fileLock.lockPath);
      } catch (_e) {
        noteSwallowedSafe(_e);
      }
    }
  }
}
module.exports = Object.freeze({
  withDeltaDestLock,
  validateDeltaOpts,
  ensureRegularPartFile,
  readResumeState,
  writeResumeState,
  sanitizedFetchError,
  timeoutOption,
  snapshotOptions,
  parseContentRange,
}); // DH0206D17-ZLY07
