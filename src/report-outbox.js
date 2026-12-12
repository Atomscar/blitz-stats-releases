// report-outbox.js — 2.3.0 пакет П8: п.111 офлайн-outbox отчётов
// (дисковая очередь с idempotency-ключом каждой записи, попытками и
// backoff; переживает перезапуск и краш) и п.114 качество отчётов
// (предпросмотр отправки и метрики полноты контекста).
// Заменяет Diagnostics.ReportQueue в main тем же интерфейсом
// (size/enqueue/clear/flush), но файл хранит записи
// {id, report, attempts, enqueuedAt, nextRetryAt}, а не голые отчёты.
// Старый формат (массив отчётов reports-queue.json) мигрирует при
// загрузке без потери. Idempotency-ключ — SHA-256 канонического тела
// отчёта без sentAt: повторная постановка того же отчёта не плодит
// дубль, а приёмник может дедуплицировать по заголовку
// X-Idempotency-Key (в тело отчёта поле НЕ добавляется — схема
// приёмника строгая и отклоняет неизвестные поля).
// Work-отчёт в очереди только последний; error с тем же отпечатком
// заменяется свежим (позиция сохраняется) — как в ReportQueue.
//
// ПОТЧ230: clear/замены во время flush не воскресают (flush работает по
// живой очереди: запись, убранная во время прохода, не отправляется и
// не возвращается из снапшота); enqueue не врёт true без записи на диск
// (dirty-флаг, дубль повторяет save); не-массив в файле — коррупция с
// карантином, не тихий сброс; хранимый id всегда пересчитывается из
// тела; ядовитый отчёт не блокирует очередь навсегда (постоянный отказ
// 400/401/403/404/410/413/422, кап попыток и TTL с dropped-счётчиком);
// canonical не бросает на BigInt/цикле — enqueue честно отказывает.

const crypto = require('node:crypto');
const path = require('node:path');
const AtomicWrite = require('./atomic-write.js');
const Diagnostics = require('./diagnostics.js');

const MAX_OUTBOX = 20;
const BACKOFF_BASE_MS = 60 * 1000;
const BACKOFF_MAX_MS = 60 * 60 * 1000;
const MAX_ATTEMPTS = 15; // после стольких неудач отчёт честно dropped, очередь не колом
const REPORT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const PERMANENT_STATUSES = new Set([400, 401, 403, 404, 410, 413, 422]);

function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function strictNum(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
// Каноническая сериализация: ключи сортируются, sentAt исключается на
// верхнем уровне (тот же отчёт, пересобранный позже, — тот же ключ).
// Не-JSON значения (BigInt, функция, symbol, NaN/Infinity, цикл,
// не-plain объект) — null целиком: такой отчёт нельзя честно
// сериализовать, enqueue откажет, а не бросит и не склеит NaN с null.
function canonical(value, top, seen) {
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'string' || t === 'boolean') return JSON.stringify(value);
  if (t === 'number') return Number.isFinite(value) ? JSON.stringify(value) : null;
  if (t !== 'object') return null; // undefined/bigint/function/symbol
  const stack = seen || new Set();
  if (stack.has(value)) return null; // цикл
  stack.add(value);
  try {
    if (Array.isArray(value)) {
      const parts = [];
      for (const v of value) {
        const c = canonical(v, false, stack);
        if (c == null) return null;
        parts.push(c);
      }
      return '[' + parts.join(',') + ']';
    }
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return null;
    const keys = Object.keys(value)
      .filter((k) => !(top && k === 'sentAt'))
      .sort();
    const parts = [];
    for (const k of keys) {
      const c = canonical(value[k], false, stack);
      if (c == null) return null;
      parts.push(JSON.stringify(k) + ':' + c);
    }
    return '{' + parts.join(',') + '}';
  } finally {
    stack.delete(value);
  }
}
function idempotencyKey(report) {
  try {
    const body = canonical(report || {}, true);
    if (body == null) return null;
    return crypto.createHash('sha256').update(body).digest('hex');
  } catch (_e) {
    return null;
  }
}
function backoffMs(attempts, retryAfterMs) {
  const ra = strictNum(retryAfterMs);
  if (ra != null && ra > 0) return Math.min(BACKOFF_MAX_MS, Math.max(1000, ra));
  const n = Math.max(1, Math.floor(strictNum(attempts) || 1));
  return Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** (n - 1));
}
// Статус приёмника: число или числовая строка '429' — оба распознаются.
function statusOf(res) {
  if (!res || typeof res !== 'object') return 0;
  if (Number.isInteger(res.status) && res.status >= 0 && res.status <= 999) return res.status;
  if (typeof res.status === 'string' && /^\d{3}$/.test(res.status)) return Number(res.status);
  return 0;
}

class ReportOutbox {
  constructor(opts) {
    const o = opts || {};
    this.filePath = typeof o.filePath === 'string' ? o.filePath : '';
    this.fs = o.fs || require('node:fs');
    // max валидируется: отрицательный/строка ломали slice и очередь.
    this.max = Number.isInteger(o.max) && o.max >= 1 && o.max <= 1000 ? o.max : MAX_OUTBOX;
    this.onCorrupt = typeof o.onCorrupt === 'function' ? o.onCorrupt : null;
    this.now = typeof o.now === 'function' ? o.now : () => Date.now();
    this.entries = [];
    this.loaded = false;
    this._flushPromise = null;
    this._flushForce = false;
    this._dirty = false; // память разошлась с диском, save надо повторить
    this._saveBlocked = false; // карантин не удался — исходник не затираем
    this.droppedOnLoad = 0;
    this.corruptOnLoad = false;
  }
  _validReport(r) {
    try {
      return isObj(r) && Diagnostics.validateReport(r).length === 0;
    } catch (_e) {
      return false;
    }
  }
  _entry(report, extra) {
    const e = extra || {};
    const id = idempotencyKey(report);
    if (!id) return null;
    return {
      // Хранимый id не доверяем: всегда пересчёт из тела, иначе два
      // разных отчёта с одним id в файле подавят друг друга, а приёмник
      // получит чужой X-Idempotency-Key.
      id,
      report,
      attempts: Number.isInteger(e.attempts) && e.attempts > 0 ? Math.min(e.attempts, 10000) : 0,
      enqueuedAt: strictNum(e.enqueuedAt) != null && e.enqueuedAt > 0 ? e.enqueuedAt : this.now(),
      nextRetryAt: strictNum(e.nextRetryAt) != null && e.nextRetryAt > 0 ? e.nextRetryAt : 0,
    };
  }
  _notifyCorrupt(err) {
    this.corruptOnLoad = true;
    if (this.onCorrupt) {
      try {
        this.onCorrupt(err);
      } catch (_e2) {
        /* уведомление не должно ронять очередь */
      }
    }
  }
  // Битый файл — в карантин рядом, а не под нож следующему save.
  _quarantine() {
    if (!this.filePath || typeof this.fs.renameSync !== 'function') {
      this._saveBlocked = true;
      return;
    }
    try {
      let target = this.filePath + '.corrupt';
      if (this.fs.existsSync(target)) target += '-' + this.now();
      this.fs.renameSync(this.filePath, target);
    } catch (_e) {
      this._saveBlocked = true;
    }
  }
  load() {
    if (this.loaded) return this.entries;
    this.loaded = true;
    if (this.filePath) {
      try {
        AtomicWrite.recoverStaleTmpSync(this.fs, this.filePath, (raw) => {
          try {
            return Array.isArray(JSON.parse(raw));
          } catch (_e) {
            return false;
          }
        });
        AtomicWrite.pruneStaleTmpSync(this.fs, this.filePath, { onlyOwn: true });
      } catch (_e) {
        /* восстановление tmp не должно ронять загрузку очереди */
      }
    }
    try {
      if (this.filePath && this.fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(this.fs.readFileSync(this.filePath, 'utf8'));
        if (!Array.isArray(parsed)) {
          // Не-массив — коррупция, а не пустая очередь: уведомляем и
          // карантиним исходник, следующий save его не затрёт молча.
          this.entries = [];
          this._quarantine();
          this._notifyCorrupt(new Error('outbox file is not an array'));
          return this.entries;
        }
        const out = [];
        const seen = new Set();
        let transformed = false;
        for (const item of parsed) {
          // Новый формат записи или legacy голый отчёт.
          const isWrapped = isObj(item) && isObj(item.report);
          const report = isWrapped ? item.report : item;
          if (!this._validReport(report)) {
            this.droppedOnLoad += 1;
            transformed = true;
            continue;
          }
          const entry = this._entry(report, isWrapped ? item : {});
          if (!entry || seen.has(entry.id)) {
            this.droppedOnLoad += 1;
            transformed = true;
            continue;
          }
          if (!isWrapped || item.id !== entry.id) transformed = true;
          seen.add(entry.id);
          out.push(entry);
        }
        if (out.length > this.max) {
          this.droppedOnLoad += out.length - this.max;
          transformed = true;
        }
        this.entries = out.slice(-this.max);
        // Миграция/пересчёт id/отбросы должны долететь до диска при
        // следующем действии, а не жить только в памяти.
        if (transformed) this._dirty = true;
      }
    } catch (e) {
      this.entries = [];
      this._quarantine();
      this._notifyCorrupt(e);
    }
    return this.entries;
  }
  saveSync() {
    // Без filePath очередь намеренно только в памяти — это не «врёт про
    // персистентность», персистентности никто не обещал.
    if (!this.filePath) {
      this._dirty = false;
      return true;
    }
    if (this._saveBlocked) {
      this._dirty = true;
      return false;
    }
    try {
      this.fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      AtomicWrite.writeAtomicSync(this.fs, this.filePath, JSON.stringify(this.entries));
      this._dirty = false;
      return true;
    } catch (_e) {
      this._dirty = true;
      return false;
    }
  }
  size() {
    this.load();
    return this.entries.length;
  }
  // Совместимость со старым интерфейсом: голые отчёты очереди.
  get items() {
    this.load();
    return this.entries.map((e) => e.report);
  }
  enqueue(report) {
    try {
      this.load();
      if (!this._validReport(report)) return false;
      const entry = this._entry(report);
      if (!entry) return false; // не-JSON тело (BigInt/цикл) — честный отказ
      // Тот же idempotency-ключ уже в очереди — дубль не плодим, но если
      // прошлая запись не долетела до диска, повторяем save и возвращаем
      // его результат, а не врём true.
      const dup = this.entries.findIndex((e) => e.id === entry.id);
      if (dup !== -1) return this._dirty ? this.saveSync() : true;
      if (report.kind === 'work') {
        // ПAR230: замена сохраняет attempts/backoff, иначе свежий work
        // каждый раз обходил MAX_ATTEMPTS и долбил приёмник без паузы.
        const prevWork = [...this.entries].reverse().find((e) => e.report.kind === 'work');
        if (prevWork) {
          entry.attempts = prevWork.attempts;
          entry.nextRetryAt = prevWork.nextRetryAt;
          entry.enqueuedAt = prevWork.enqueuedAt;
        }
        this.entries = this.entries.filter((e) => e.report.kind !== 'work');
      } else if (report.kind === 'error' && report.error) {
        const fp = Diagnostics.errorFingerprint(report.error);
        const idx = this.entries.findIndex(
          (e) =>
            e.report.kind === 'error' &&
            e.report.error &&
            Diagnostics.errorFingerprint(e.report.error) === fp,
        );
        if (idx !== -1) {
          // ПAR230: attempts/nextRetryAt переживают замену по отпечатку —
          // повторяющаяся ошибка не сбрасывает кап попыток и backoff.
          entry.enqueuedAt = this.entries[idx].enqueuedAt;
          entry.attempts = this.entries[idx].attempts;
          entry.nextRetryAt = this.entries[idx].nextRetryAt;
          this.entries[idx] = entry;
          return this.saveSync();
        }
      }
      this.entries.push(entry);
      if (this.entries.length > this.max) this.entries = this.entries.slice(-this.max);
      return this.saveSync();
    } catch (_e) {
      return false; // enqueue никогда не бросает в вызывающий код
    }
  }
  clear() {
    this.load();
    this.entries = [];
    this.loaded = true;
    // Неудачный save: dirty, повтор при следующем действии; после
    // перезапуска отчёты могут воскреснуть — но clear честно вернул false.
    return this.saveSync();
  }
  // Сводка для диагностики/UI без тел отчётов.
  summary() {
    this.load();
    const now = this.now();
    const future = this.entries.map((e) => e.nextRetryAt).filter((t) => t > 0);
    return {
      queued: this.entries.length,
      work: this.entries.filter((e) => e.report.kind === 'work').length,
      errors: this.entries.filter((e) => e.report.kind === 'error').length,
      oldestAt: this.entries.length ? Math.min(...this.entries.map((e) => e.enqueuedAt)) : null,
      // Минимум среди положительных: due-запись (0) не превращает
      // будущее время следующей попытки в null.
      nextRetryAt: future.length ? Math.min(...future) : null,
      due: this.entries.filter((e) => !e.nextRetryAt || e.nextRetryAt <= now).length,
      maxAttempts: this.entries.reduce((m, e) => Math.max(m, e.attempts), 0),
      droppedOnLoad: this.droppedOnLoad,
      corruptOnLoad: this.corruptOnLoad,
      dirty: this._dirty,
    };
  }
  // sendFn(report, {idempotencyKey, attempts}) ->
  // Promise<boolean | {ok, status, retryAfterMs, permanent}>.
  // Как ReportQueue: первая временная неудача останавливает проход,
  // постоянный отказ выбрасывает только этот отчёт. Запись, чей
  // nextRetryAt ещё не наступил, пропускается без попытки
  // (opts.force — игнорировать backoff, фатальный путь конвейера).
  // Второй flush(force) во время идущего не игнорируется: он встанет
  // следом со своим sendFn.
  async flush(sendFn, opts) {
    const force = !!(opts && opts.force);
    if (this._flushPromise) {
      if (force && !this._flushForce) {
        return this._flushPromise.then(() => this.flush(sendFn, opts));
      }
      return this._flushPromise;
    }
    this._flushForce = force;
    this._flushPromise = this._flushOnce(sendFn, opts).finally(() => {
      this._flushPromise = null;
      this._flushForce = false;
    });
    return this._flushPromise;
  }
  async _flushOnce(sendFn, opts) {
    this.load();
    const force = !!(opts && opts.force);
    const empty = {
      sent: 0,
      kept: this.entries.length,
      dropped: 0,
      failed: false,
      lastStatus: 0,
      retryAfterMs: 0,
      dirty: this._dirty,
      saveFailed: false,
    };
    if (typeof sendFn !== 'function') return empty;
    let sent = 0;
    let dropped = 0;
    let failed = false;
    let lastStatus = 0;
    let retryAfterMs = 0;
    let stopped = false;
    const snapshot = [...this.entries];
    const remove = new Set(); // объекты записей: отправлены/выброшены
    for (const entry of snapshot) {
      // Запись убрали во время flush (clear, замена work/error, кап) —
      // не отправляем и не воскрешаем из снапшота.
      if (!this.entries.includes(entry)) continue;
      if (stopped) continue;
      const now = this.now();
      // Ядовитый отчёт: кап попыток и TTL — честный dropped, очередь
      // за ним не встаёт колом навсегда.
      if (entry.attempts >= MAX_ATTEMPTS || now - entry.enqueuedAt > REPORT_TTL_MS) {
        dropped += 1;
        remove.add(entry);
        continue;
      }
      if (!force && entry.nextRetryAt && entry.nextRetryAt > now) continue;
      let res = null;
      try {
        res = await sendFn(entry.report, {
          idempotencyKey: entry.id,
          attempts: entry.attempts,
        });
      } catch (_e) {
        res = null;
      }
      const ok = res === true || !!(res && res.ok);
      if (ok) {
        sent += 1;
        remove.add(entry);
        continue;
      }
      const status = statusOf(res);
      const permanent = !!(res && res.permanent) || PERMANENT_STATUSES.has(status);
      if (permanent) {
        dropped += 1;
        remove.add(entry);
        continue;
      }
      failed = true;
      lastStatus = status;
      const ra = res && strictNum(res.retryAfterMs);
      retryAfterMs = ra != null && ra > 0 ? Math.min(BACKOFF_MAX_MS, ra) : 0;
      entry.attempts += 1;
      entry.nextRetryAt = this.now() + backoffMs(entry.attempts, retryAfterMs);
      stopped = true;
    }
    // Слияние с живой очередью: что clear/замены убрали во время
    // прохода — убрано; что enqueue добавил — осталось; отправленное и
    // выброшенное убираем по идентичности объекта, не по id (тот же
    // отчёт, поставленный заново после clear, не трогаем).
    this.entries = this.entries.filter((e) => !remove.has(e)).slice(-this.max);
    const saved = this.saveSync();
    // ПAR230: провал записи на диск виден в результате flush, а не
    // прячется за sent>0 (память разошлась с диском — dirty).
    return {
      sent,
      kept: this.entries.length,
      dropped,
      failed,
      lastStatus,
      retryAfterMs,
      dirty: this._dirty,
      saveFailed: !saved,
    };
  }
}

// ---------- п.114: предпросмотр и качество отчёта ----------
// Что реально уйдёт разработчику: вид, версия, платформа, проверки,
// счётчики, размер. Текст ошибки очищается прямо здесь через
// Diagnostics.scrubText (секрет в URL не проходит, даже если вызывающий
// забыл scrub при сборке) и обрезается; берём только белый список полей,
// installId в предпросмотр не попадает.
function counterOrNull(v) {
  // ПAR230: счётчик — безопасное целое >= 0: 1e308 и 2.5 не счётчики.
  return Number.isSafeInteger(v) && v >= 0 ? v : null;
}
function scrubSlice(v, max) {
  if (typeof v !== 'string') return '';
  try {
    return Diagnostics.scrubText(v).slice(0, max);
  } catch (_e) {
    return v.slice(0, max);
  }
}
function reportPreview(report) {
  if (!isObj(report)) return null;
  const checks = Array.isArray(report.diagnostics) ? report.diagnostics : [];
  const counters = isObj(report.counters) ? report.counters : {};
  let bytes = null;
  try {
    const json = JSON.stringify(report);
    bytes = typeof json === 'string' ? Buffer.byteLength(json, 'utf8') : null;
  } catch (_e) {
    bytes = null;
  }
  const isError = report.kind === 'error';
  const fields = {
    version: typeof report.version === 'string' && !!report.version,
    platform: typeof report.platform === 'string' && !!report.platform,
    arch: typeof report.arch === 'string' && !!report.arch,
    installIdHash: /^[0-9a-f]{64}$/.test(String(report.installId || '')),
    diagnostics: checks.length > 0,
    counters: Object.keys(counters).length > 0,
  };
  // error/logTail — полнота только error-отчёта; work ими не раздуваем.
  if (isError) {
    fields.error = !!(
      report.error &&
      typeof report.error.message === 'string' &&
      report.error.message
    );
    fields.logTail = Array.isArray(report.logTail);
  }
  const present = Object.values(fields).filter(Boolean).length;
  const total = Object.keys(fields).length;
  let valid = false;
  try {
    valid = Diagnostics.validateReport(report).length === 0;
  } catch (_e) {
    valid = false;
  }
  return {
    // Неизвестный kind показываем как есть, не подписываем error.
    kind:
      report.kind === 'work' || isError
        ? report.kind
        : scrubSlice(String(report.kind || 'unknown'), 40) || 'unknown',
    version: scrubSlice(report.version, 40),
    platform: scrubSlice(report.platform, 40),
    arch: scrubSlice(report.arch, 40),
    sentAt: scrubSlice(report.sentAt, 40),
    checksTotal: checks.length,
    checksFailed: checks.filter((c) => c && c.status === 'fail').length,
    checksWarn: checks.filter((c) => c && c.status === 'warn').length,
    counters: {
      battlesSeen: counterOrNull(counters.battlesSeen),
      refreshes: counterOrNull(counters.refreshes),
      errors: counterOrNull(counters.errors),
      uptimeSec: counterOrNull(counters.uptimeSec),
    },
    errorName: isError && report.error ? scrubSlice(String(report.error.name || ''), 120) : null,
    errorMessage:
      isError && report.error ? scrubSlice(String(report.error.message || ''), 300) : null,
    logTailLines: Array.isArray(report.logTail) ? report.logTail.length : 0,
    bytes,
    completeness: Math.round((100 * present) / total),
    missing: Object.keys(fields).filter((k) => !fields[k]),
    valid,
  };
}

// Метрики качества по набору отчётов (очередь/история): средняя
// полнота, доля валидных, средний размер. Пустой набор — null, не 0%.
// bytes=null исключается из среднего, а не считается нулём.
function reportQualityStats(reports) {
  const list = (Array.isArray(reports) ? reports : []).filter(isObj);
  if (!list.length) return null;
  const previews = list.map(reportPreview).filter(Boolean);
  if (!previews.length) return null;
  const avg = (xs) => Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10;
  const sizes = previews.map((p) => p.bytes).filter((b) => b != null);
  return {
    reports: previews.length,
    avgCompleteness: avg(previews.map((p) => p.completeness)),
    validShare: Math.round((100 * previews.filter((p) => p.valid).length) / previews.length),
    avgBytes: sizes.length ? Math.round(avg(sizes)) : null,
    withDiagnostics: previews.filter((p) => p.checksTotal > 0).length,
  };
}

module.exports = {
  ReportOutbox,
  MAX_OUTBOX,
  BACKOFF_BASE_MS,
  BACKOFF_MAX_MS,
  MAX_ATTEMPTS,
  REPORT_TTL_MS,
  canonical,
  idempotencyKey,
  backoffMs,
  reportPreview,
  reportQualityStats,
  strictNum,
};
