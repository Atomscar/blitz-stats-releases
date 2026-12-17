// report-outbox.js — 2.3.0 пакет П8: п.111 офлайн-outbox отчётов (дисковая очередь с idempotency-ключом каждой записи, попытками и

const { canonical, idempotencyKey } = require('./report-canonical.js');
const path = require('node:path');
const AtomicWrite = require('./atomic-write.js');
const Diagnostics = require('./diagnostics.js');
const { reportPreview, reportQualityStats } = require('./report-preview.js');
const {
  BACKOFF_BASE_MS,
  BACKOFF_MAX_MS,
  isObj,
  strictNum,
  backoffMs,
  statusOf,
  checkOutboxFile,
  quarantineOutboxFile,
  clearOutboxStorage,
} = require('./report-outbox-io.js');

const MAX_OUTBOX = 20;
const MAX_ATTEMPTS = 15; // после стольких неудач отчёт честно dropped, очередь не колом
const REPORT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
// Пакет 2: 404 — не ядовитый отчёт, а маршрут/деплой приёмника: отчёт остаётся в очереди и повторяется с backoff (кап попыток/TTL ограничивают).
const PERMANENT_STATUSES = new Set([400, 401, 403, 410, 413, 415, 422]);

class ReportOutbox {
  constructor(opts) {
    const o = opts || {};
    this.filePath = typeof o.filePath === 'string' ? o.filePath : '';
    this.fs = o.fs || require('node:fs');
    // max валидируется: отрицательный/строка ломали slice и очередь.
    this.max = Number.isInteger(o.max) && o.max >= 1 && o.max <= 1000 ? o.max : MAX_OUTBOX;
    this.onCorrupt = typeof o.onCorrupt === 'function' ? o.onCorrupt : null;
    // DH2249-AM11: внутренний таймаут попытки flush. Вызывающий с сетевым sendFn обязан дать бюджет больше своего AbortSignal (main: 15 с
    // при abort 10 с); дефолт — fail-fast, а не вечный hang.
    this.sendTimeoutMs =
      Number.isInteger(o.sendTimeoutMs) && o.sendTimeoutMs >= 10 && o.sendTimeoutMs <= 120000
        ? o.sendTimeoutMs
        : 100;
    this.now = typeof o.now === 'function' ? o.now : () => Date.now();
    this.entries = [];
    this.loaded = false;
    this._flushPromise = null;
    this._flushForce = false;
    this._dirty = false; // память разошлась с диском, save надо повторить
    this._saveBlocked = false; // карантин не удался — исходник не затираем
    this.droppedOnLoad = 0;
    this.droppedEvicted = 0; // EK17-230: вытеснения капом видны в summary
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
    // DQ-F01-230: глубокая копия тела при постановке: мутация объекта вызывающим после enqueue не меняет отправляемое тело, ключ всегда соответствует телу. IB05-230: сначала снапшот,
    // ключ — от снапшота: flip-getter не даёт id от одного тела при сохранённом другом. IB05-230: не-JSON тело (toJSON/BigInt/цикл) по-прежнему отказ; canonical здесь только гейт, ключ
    // ниже считается от снапшота. IU01-230: снапшот ПЕРВЫМ и валидация только снапшота: flip-getter оригинала не даёт чистую проверку при секрете в сохранённом теле.
    let body;
    try {
      body = JSON.parse(JSON.stringify(report));
    } catch (_e) {
      return null;
    }
    if (!isObj(body)) return null;
    // AR/EK-230: отсутствующие счётчики — нули, как buildReport (JH30 требует все четыре); битые/лишние отклонит валидация.
    if (isObj(body.counters))
      for (const k of ['battlesSeen', 'refreshes', 'errors', 'uptimeSec'])
        if (!Object.hasOwn(body.counters, k)) body.counters[k] = 0;
    if (!this._validReport(body)) return null;
    const canon = canonical(body);
    if (canon == null || canon.startsWith('<')) return null;
    const id = idempotencyKey(body);
    if (!id) return null;
    const nowMs = this.now();
    return {
      // Хранимый id не доверяем: всегда пересчёт из тела, иначе два разных отчёта с одним id в файле подавят друг друга, а приёмник получит чужой X-Idempotency-Key.
      id,
      report: body,
      attempts: Number.isInteger(e.attempts) && e.attempts > 0 ? Math.min(e.attempts, 10000) : 0,
      // ПBM23: будущее enqueuedAt/nextRetryAt за пределами backoff — битые часы/файл: отчёт не паркуется на годы, а становится due.
      enqueuedAt:
        strictNum(e.enqueuedAt) != null && e.enqueuedAt > 0 && e.enqueuedAt <= nowMs
          ? e.enqueuedAt
          : nowMs,
      nextRetryAt:
        strictNum(e.nextRetryAt) != null &&
        e.nextRetryAt > 0 &&
        e.nextRetryAt <= nowMs + BACKOFF_MAX_MS
          ? e.nextRetryAt
          : 0,
    };
  }
  _notifyCorrupt(err) {
    this.corruptOnLoad = true;
    if (this.onCorrupt) {
      try {
        this.onCorrupt(err);
      } catch (_e2) {
        /* уведомление не должно ронять очередь */ if (globalThis.__blitzNoteSwallowed)
          globalThis.__blitzNoteSwallowed(_e2);
      }
    }
  }
  _quarantine() {
    if (quarantineOutboxFile(this.fs, this.filePath, this.now())) this._saveBlocked = true;
  }
  load() {
    // GF13-230: наружу глубокие копии, как items (не живые записи).
    this._ensureLoaded();
    return this._entriesCopy();
  }
  _ensureLoaded() {
    if (this.loaded) return this.entries;
    this.loaded = true;
    if (this.filePath) {
      const fileCheck = checkOutboxFile(this.fs, this.filePath, this.max);
      if (fileCheck !== 'ok') {
        this.entries = [];
        if (fileCheck === 'too-large') this._quarantine();
        this._notifyCorrupt(
          new Error(
            fileCheck === 'too-large'
              ? 'outbox file too large'
              : 'outbox path is not a regular file',
          ),
        );
        return this.entries;
      }
    }
    if (this.filePath) {
      try {
        AtomicWrite.recoverStaleTmpSync(this.fs, this.filePath, (raw) => {
          try {
            return Array.isArray(JSON.parse(String(raw).replace(/^\uFEFF+/, '')));
          } catch (_e) {
            return false;
          }
        });
        AtomicWrite.pruneStaleTmpSync(this.fs, this.filePath, { onlyOwn: true });
      } catch (_e) {
        /* восстановление tmp не должно ронять загрузку очереди */ if (
          globalThis.__blitzNoteSwallowed
        )
          globalThis.__blitzNoteSwallowed(_e);
      }
    }
    try {
      if (this.filePath && this.fs.existsSync(this.filePath)) {
        // IU18-230: open+fstat+read на одном fd (O_NONBLOCK): подмена файла на FIFO после check не вешает load.
        let rawText;
        if (typeof this.fs.openSync === 'function' && typeof this.fs.fstatSync === 'function') {
          const nonBlock = this.fs.constants?.O_NONBLOCK || 0;
          const fd = this.fs.openSync(this.filePath, nonBlock);
          try {
            const fst = this.fs.fstatSync(fd);
            if (!fst.isFile() || fst.size > this.max * 72 * 1024)
              throw new Error('outbox path is not a regular file');
            rawText = this.fs.readFileSync(fd, 'utf8');
          } finally {
            try {
              this.fs.closeSync(fd);
            } catch (_e) {
              if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
            }
          }
        } else rawText = this.fs.readFileSync(this.filePath, 'utf8');
        // DH0854-CT02: BOM (Блокнот/синхронизация) — не битая очередь.
        const parsed = JSON.parse(String(rawText).replace(/^\uFEFF+/, ''));
        if (!Array.isArray(parsed)) {
          // Не-массив — коррупция, а не пустая очередь: уведомляем и карантиним исходник, следующий save его не затрёт молча.
          this.entries = [];
          this._quarantine();
          this._notifyCorrupt(new Error('outbox file is not an array'));
          return this.entries;
        }
        const out = [];
        const seen = new Set();
        let transformed = false;
        let invalidDropped = 0; // FQ25-230
        for (const item of parsed) {
          // Новый формат записи или legacy голый отчёт.
          const isWrapped = isObj(item) && isObj(item.report);
          const report = isWrapped ? item.report : item;
          if (!this._validReport(report)) {
            this.droppedOnLoad += 1;
            invalidDropped += 1;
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
        // ПBM22: инварианты очереди действуют и при load: work только последний, error по отпечатку — только последний.
        {
          const lastWork = [...out].reverse().find((e) => e.report.kind === 'work');
          const seenFp = new Set();
          const keptRev = [];
          for (const e of [...out].reverse()) {
            if (e.report.kind === 'work' && e !== lastWork) {
              this.droppedOnLoad += 1;
              transformed = true;
              continue;
            }
            if (e.report.kind === 'error' && e.report.error) {
              const fp = Diagnostics.errorFingerprint(e.report.error);
              if (seenFp.has(fp)) {
                this.droppedOnLoad += 1;
                transformed = true;
                continue;
              }
              seenFp.add(fp);
            }
            keptRev.push(e);
          }
          out.length = 0;
          out.push(...keptRev.reverse());
        }
        if (out.length > this.max) {
          this.droppedOnLoad += out.length - this.max;
          transformed = true;
        }
        this.entries = out.slice(-this.max);
        // Миграция/пересчёт id/отбросы должны долететь до диска при следующем действии, а не жить только в памяти.
        if (transformed) this._dirty = true;
        // FQ25-230: частично битый файл — карантин оригинала и флаг коррупции, иначе следующий save молча сотрёт битые записи.
        if (invalidDropped > 0) {
          this._quarantine();
          this._notifyCorrupt(new Error('outbox file has invalid entries'));
        }
      }
    } catch (e) {
      this.entries = [];
      this._quarantine();
      this._notifyCorrupt(e);
    }
    return this.entries;
  }
  _entriesCopy() {
    return this.entries.map((e) => JSON.parse(JSON.stringify(e)));
  }
  saveSync() {
    // Без filePath очередь намеренно только в памяти — это не «врёт про персистентность», персистентности никто не обещал.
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
    this._ensureLoaded();
    return this.entries.length;
  }
  // Совместимость со старым интерфейсом: голые отчёты очереди.
  get items() {
    this._ensureLoaded();
    // FQ22-230: копии — мутация через items не меняет тело под ключом.
    return this.entries.map((e) => JSON.parse(JSON.stringify(e.report)));
  }
  enqueue(report) {
    try {
      this._ensureLoaded();
      // ПBM24: save-fail откатывает мутацию памяти — отчёт не уйдёт при следующем flush вопреки возвращённому false.
      const beforeEntries = this.entries;
      const beforeDirty = this._dirty;
      const beforeDropped = this.droppedOnLoad;
      const beforeEvicted = this.droppedEvicted;
      const saveOrRollback = () => {
        const ok = this.saveSync();
        if (!ok) {
          this.entries = beforeEntries;
          this._dirty = beforeDirty;
          this.droppedOnLoad = beforeDropped;
          this.droppedEvicted = beforeEvicted;
        }
        return ok;
      };
      const entry = this._entry(report); // IU01: валидация внутри, по снапшоту
      if (!entry) return false; // не-JSON тело (BigInt/цикл) — честный отказ
      // Тот же idempotency-ключ уже в очереди — дубль не плодим, но если прошлая запись не долетела до диска, повторяем save и возвращаем его результат, а не врём true.
      const dup = this.entries.findIndex((e) => e.id === entry.id);
      if (dup !== -1) return this._dirty ? this.saveSync() : true;
      if (entry.report.kind === 'work') {
        // IB05-230: вид из снапшота ПAR230: замена сохраняет attempts/backoff, иначе свежий work каждый раз обходил MAX_ATTEMPTS и долбил приёмник без паузы.
        const prevWorkIdx = this.entries.findIndex((e) => e.report.kind === 'work');
        if (prevWorkIdx !== -1) {
          const prevWork = this.entries[prevWorkIdx];
          entry.attempts = prevWork.attempts;
          entry.nextRetryAt = prevWork.nextRetryAt;
          // ПBM26: enqueuedAt свежего work не наследуется — иначе TTL выбрасывает его до первой отправки. FQ23-230: замена во время flush — superseded, как error.
          if (this._flushPromise || this._flushing) {
            if (!this._flushSuperseded) this._flushSuperseded = new Set();
            this._flushSuperseded.add(entry);
          }
          // FQ27-230: позиция work сохраняется, а не уезжает за error.
          this.entries = this.entries.filter(
            (e, i) => e.report.kind !== 'work' || i === prevWorkIdx,
          );
          this.entries[this.entries.indexOf(prevWork)] = entry;
          return saveOrRollback();
        }
      } else if (entry.report.kind === 'error' && entry.report.error) {
        const fp = Diagnostics.errorFingerprint(entry.report.error);
        const idx = this.entries.findIndex(
          (e) =>
            e.report.kind === 'error' &&
            e.report.error &&
            Diagnostics.errorFingerprint(e.report.error) === fp,
        );
        if (idx !== -1) {
          // ПAR230: attempts/nextRetryAt переживают замену по отпечатку — повторяющаяся ошибка не сбрасывает кап попыток и backoff.
          entry.attempts = this.entries[idx].attempts;
          entry.nextRetryAt = this.entries[idx].nextRetryAt;
          // ПBM25: замена во время flush помечается: если старая запись уйдёт успешно, замена не отправится второй раз.
          if (this._flushPromise || this._flushing) {
            if (!this._flushSuperseded) this._flushSuperseded = new Set();
            this._flushSuperseded.add(entry);
          }
          this.entries = this.entries.slice();
          this.entries[idx] = entry;
          return saveOrRollback();
        }
      }
      this.entries = this.entries.concat(entry);
      if (this.entries.length > this.max) {
        // EK17-230: вытеснение старейшего капoм — не молча: счётчики в summary.
        const evicted = this.entries.length - this.max;
        this.droppedEvicted += evicted;
        this.droppedOnLoad += evicted;
        this.entries = this.entries.slice(-this.max);
      }
      return saveOrRollback();
    } catch (_e) {
      return false; // enqueue никогда не бросает в вызывающий код
    }
  }
  // biome-ignore format: компактно (лимит строк модуля) DH1624-KK05: только queued work
  removeQueuedWork() {
    try { this._ensureLoaded(); const before = this.entries;
      if (!before.some((e) => e.report.kind === 'work')) return true;
      this.entries = before.filter((e) => e.report.kind !== 'work');
      if (!this.saveSync()) { this.entries = before; return false; } return true;
    } catch (_e) { return false; } }
  clear() {
    this._ensureLoaded();
    this.entries = [];
    this.loaded = true;
    // П28KG28-KO02: отзыв согласия стирает и карантинные тела, и сам
    // файл очереди (blocked-карантин clear больше не блокирует); после
    // успешной чистки save пишет честную пустую очередь.
    const wiped = clearOutboxStorage(this.fs, this.filePath);
    if (wiped) this._saveBlocked = false;
    return this.saveSync() && wiped;
  }
  // Сводка для диагностики/UI без тел отчётов.
  summary() {
    this._ensureLoaded();
    const now = this.now();
    const future = this.entries.map((e) => e.nextRetryAt).filter((t) => t > 0);
    return {
      queued: this.entries.length,
      work: this.entries.filter((e) => e.report.kind === 'work').length,
      errors: this.entries.filter((e) => e.report.kind === 'error').length,
      oldestAt: this.entries.length ? Math.min(...this.entries.map((e) => e.enqueuedAt)) : null,
      // Минимум среди положительных: due-запись (0) не превращает будущее время следующей попытки в null.
      nextRetryAt: future.length ? Math.min(...future) : null,
      due: this.entries.filter((e) => !e.nextRetryAt || e.nextRetryAt <= now).length,
      maxAttempts: this.entries.reduce((m, e) => Math.max(m, e.attempts), 0),
      droppedOnLoad: this.droppedOnLoad,
      droppedEvicted: this.droppedEvicted,
      corruptOnLoad: this.corruptOnLoad,
      dirty: this._dirty,
    };
  }
  // sendFn(report, {idempotencyKey, attempts}) -> Promise<boolean | {ok, status, retryAfterMs, permanent}>. Как ReportQueue: первая временная неудача останавливает проход, постоянный
  // отказ выбрасывает только этот отчёт. Запись, чей nextRetryAt ещё не наступил, пропускается без попытки (opts.force — игнорировать backoff, фатальный путь конвейера). Второй
  // flush(force) во время идущего не игнорируется: он встанет следом со своим sendFn.
  async flush(sendFn, opts) {
    const force = !!opts?.force;
    if (this._flushPromise) {
      if (force && !this._flushForce) {
        return this._flushPromise.then(() => this.flush(sendFn, opts));
      }
      return this._flushPromise;
    }
    this._flushForce = force;
    this._flushing = true;
    this._flushPromise = this._flushOnce(sendFn, opts).finally(() => {
      this._flushPromise = null;
      this._flushForce = false;
      this._flushing = false;
    });
    return this._flushPromise;
  }
  async _flushOnce(sendFn, opts) {
    this._ensureLoaded();
    const force = !!opts?.force;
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
    let sentWork = 0; // DH2249-AM08: ack именно work-отчёта
    let droppedWork = 0;
    let failed = false;
    let lastStatus = 0;
    let retryAfterMs = 0;
    let stopped = false;
    const snapshot = [...this.entries];
    const remove = new Set(); // объекты записей: отправлены/выброшены
    const resolvedFp = new Set(); // ПBM25: отпечатки, закрытые этим проходом
    let resolvedWork = false; // FQ23-230
    const markResolved = (entry) => {
      if (entry.report.kind === 'work') resolvedWork = true;
      if (entry.report.kind === 'error' && entry.report.error) {
        resolvedFp.add(Diagnostics.errorFingerprint(entry.report.error));
      }
    };
    for (const entry of snapshot) {
      // Запись убрали во время flush (clear, замена work/error, кап) — не отправляем и не воскрешаем из снапшота.
      if (!this.entries.includes(entry)) continue;
      const now = this.now();
      // Ядовитый отчёт: кап попыток и TTL — честный dropped, очередь за ним не встаёт колом навсегда. FQ26-230: ядовитый за stopped тоже выбрасывается в этом проходе.
      if (entry.attempts >= MAX_ATTEMPTS || now - entry.enqueuedAt > REPORT_TTL_MS) {
        dropped += 1;
        if (entry.report.kind === 'work') droppedWork += 1;
        remove.add(entry);
        // IU02/03: TTL/кап старого не закрывает замену — она не отправлялась.
        continue;
      }
      if (stopped) continue;
      if (!force && entry.nextRetryAt && entry.nextRetryAt > now) continue;
      let res = null;
      try {
        // DQ-F01-230: sendFn получает копию — его мутация не меняет тело повторной попытки под тем же ключом. DH2249-AM11: зависший sendFn
        // — временная неудача по таймауту с backoff ниже, _flushPromise не вешается навсегда.
        const timeoutMs =
          Number.isInteger(opts?.timeoutMs) && opts.timeoutMs >= 10 && opts.timeoutMs <= 120000
            ? opts.timeoutMs
            : this.sendTimeoutMs;
        let timer = null;
        const sendPromise = Promise.resolve(
          sendFn(JSON.parse(JSON.stringify(entry.report)), {
            idempotencyKey: entry.id,
            attempts: entry.attempts,
          }),
        );
        sendPromise.catch((e) => {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        }); // поздний отказ после таймаута
        res = await Promise.race([
          sendPromise,
          new Promise((resolve) => {
            timer = setTimeout(() => resolve(null), timeoutMs);
            if (timer.unref) timer.unref();
          }),
        ]).finally(() => clearTimeout(timer));
      } catch (_e) {
        res = null;
      }
      // GF14-230: бросающий getter ответа не вываливает весь flush.
      let ok = false;
      let status = 0;
      let permanent = false;
      let ra = null;
      try {
        ok = res === true || !!(res && res.ok === true); // CT31-230
        if (!ok) {
          status = statusOf(res);
          permanent = !!(res && res.permanent === true) || PERMANENT_STATUSES.has(status); // CT32-230
          ra = res && strictNum(res.retryAfterMs);
        }
      } catch (_e) {
        // Частично прочитанный ответ не доверяем: временная неудача.
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        ok = false;
        permanent = false;
        ra = null;
      }
      if (ok) {
        sent += 1;
        if (entry.report.kind === 'work') sentWork += 1;
        remove.add(entry);
        markResolved(entry);
        continue;
      }
      if (permanent) {
        dropped += 1;
        if (entry.report.kind === 'work') droppedWork += 1;
        remove.add(entry);
        // IU02/03: permanent старого не закрывает замену (superseded подавляется только после delivered).
        continue;
      }
      failed = true;
      lastStatus = status;
      entry.attempts += 1;
      // CT30-230: отсутствующий retryAfter — не явный 0: без него работает экспоненциальный backoff, явный 0 — повтор сразу. DQ-F10-230:
      // возвращаемый retryAfterMs — фактическая задержка до nextRetryAt (с min-clamp backoff), а не сырой 1 мс.
      retryAfterMs = backoffMs(entry.attempts, ra != null ? ra : null);
      entry.nextRetryAt = this.now() + retryAfterMs;
      // FQ24-230: запись заменена во время flush — неудача и backoff переходят замене, а не теряются на старом объекте.
      if (!this.entries.includes(entry)) {
        const fp =
          entry.report.kind === 'error' && entry.report.error
            ? Diagnostics.errorFingerprint(entry.report.error)
            : null;
        const replacement = this.entries.find(
          (e) =>
            e !== entry &&
            ((entry.report.kind === 'work' && e.report.kind === 'work') ||
              (fp &&
                e.report.kind === 'error' &&
                e.report.error &&
                Diagnostics.errorFingerprint(e.report.error) === fp)),
        );
        if (replacement) {
          replacement.attempts = Math.max(replacement.attempts, entry.attempts);
          replacement.nextRetryAt = Math.max(replacement.nextRetryAt, entry.nextRetryAt);
        }
      }
      stopped = true;
    }
    // Слияние с живой очередью: что clear/замены убрали во время прохода — убрано; что enqueue добавил — осталось; отправленное и
    // выброшенное убираем по идентичности объекта, не по id (тот же отчёт, поставленный заново после clear, не трогаем).
    this.entries = this.entries
      .filter((e) => {
        if (remove.has(e)) return false;
        // ПBM25: замена, пришедшая во время flush и закрытая отправкой старой записи, второй раз не уходит.
        if (
          this._flushSuperseded?.has(e) &&
          ((e.report.kind === 'work' && resolvedWork) ||
            (e.report.kind === 'error' &&
              e.report.error &&
              resolvedFp.has(Diagnostics.errorFingerprint(e.report.error))))
        )
          return false;
        return true;
      })
      .slice(-this.max);
    this._flushSuperseded = null;
    const saved = this.saveSync();
    // ПAR230: провал записи на диск виден в результате flush, а не прячется за sent>0 (память разошлась с диском — dirty).
    return {
      sent,
      sentWork,
      droppedWork,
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
