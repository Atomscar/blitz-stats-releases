// diagnostics-core3.js — дедуп/гейт/очередь error-отчётов (распил diagnostics.js, порция 2): API родителя прежний (===),
// validateReport — прямым require из core4 (Ф39-B: цикл core3<->core4 убран, core4 берёт MAX_REPORT_BYTES из core7); супрессор — core7.
const AtomicWrite = require('./atomic-write.js');
const DiagCore2 = require('./diagnostics-core2.js');
const { scrubText, errorFingerprint, DEVICE_KEY_NAME_RE } = DiagCore2;
const DiagCore7 = require('./diagnostics-core7.js'); // распил порция 5: супрессор error.log
const { ERROR_DEDUP_MAX_ENTRIES, ERROR_LOG_REPEAT_MS, LogRepeatSuppressor } = DiagCore7;
const { readNow, capNum, capInt, MAX_QUEUE, MAX_REPORT_BYTES } = DiagCore7;
const { ERROR_DEDUP_WINDOW_MS, ERROR_REPORT_MAX_PER_HOUR } = DiagCore7;
const { FLUSH_BACKOFF_BASE_MS, FLUSH_BACKOFF_MAX_MS } = DiagCore7; // группа E: константы в core7
const { validateReport } = require('./diagnostics-core4.js'); // Ф39-B: та же функция, что реэкспортирует diagnostics.js (===)
const ReportGuard = require('./report-guard230.js'); // DH1149D16-ZCE01 строгий env-detail очереди — тот же критерий, что allowlist/validate

// ---------- Дедупликация error-отчётов (пакет 6б) ----------
// consider(err) решает синхронно (до любого await вызывающего —
// шторм из 100 одновременных ошибок даёт ровно одно «send»):
//   - первый отпечаток — send сразу, repeats=0;
//   - повтор в течение окна (час) — suppress, счётчик растёт;
//   - первый после окна — send, repeats = подавлено за прошлое окно;
//   - глобальный кап: не больше maxPerHour отправок в скользящий час,
//     сверх — suppress (ошибка не теряется: unreported копится, и
//     следующее её появление после освобождения капа уйдёт со счётчиком);
//   - fatal (настоящий краш) обходит и окно, и кап — краш не ждёт час.
// Время инжектится (now: () -> ms) для тестов; малый откат часов —
// lastSentAt внутри окна, большой (> окна) — окно истекло (ПDU-CZAS6-230).
class ErrorReportDeduper {
  constructor(opts) {
    const o = opts || {};
    this.now = typeof o.now === 'function' ? o.now : () => Date.now();
    this.windowMs = capNum(o.windowMs, ERROR_DEDUP_WINDOW_MS, 86400000);
    this.maxPerHour = capInt(o.maxPerHour, ERROR_REPORT_MAX_PER_HOUR, 1000);
    this.maxEntries = capInt(o.maxEntries, ERROR_DEDUP_MAX_ENTRIES, 10000);
    this.entries = new Map(); // fingerprint -> {lastSentAt, unreported, lastSeenAt}
    this.sentAt = []; // моменты отправок за скользящий час (для капа)
    this.suppressedTotal = 0;
  }
  prune(nowMs) {
    // KD01-230: кап maxPerHour — скользящий ЧАС, не окно дедупа.
    // KD02-230: слоты-объекты, rollback снимает свой по идентичности.
    this.sentAt = this.sentAt.filter(
      (slot) => nowMs - slot.t < 3600000 && slot.t - nowMs <= 3600000,
    ); // ПDU-CZAS6-230
    for (const [fp, e] of this.entries) {
      if (!e.unreported && e.lastSentAt !== null && nowMs - e.lastSentAt >= this.windowMs) {
        this.entries.delete(fp);
      }
    }
    // KD03-230: вытеснение по LRU-порядку Map, не по lastSeenAt:
    // откат часов вытеснял только что виденную запись саму.
    while (this.entries.size > this.maxEntries) {
      const oldestFp = this.entries.keys().next().value;
      if (oldestFp === undefined) break;
      this.entries.delete(oldestFp);
    }
  }
  _nowMs() {
    return readNow(this);
  }
  consider(err, opts) {
    const o = opts || {};
    const nowMs = this._nowMs();
    const fingerprint = errorFingerprint(err, o.liveSecrets);
    let entry = this.entries.get(fingerprint);
    if (!entry) {
      entry = { lastSentAt: null, unreported: 0, lastSeenAt: nowMs };
      this.entries.set(fingerprint, entry);
    }
    entry.lastSeenAt = nowMs;
    entry.unreported += 1;
    this.entries.delete(fingerprint); // KD03-230: LRU — виденная запись в конец
    this.entries.set(fingerprint, entry);
    this.prune(nowMs);
    const withinWindow =
      entry.lastSentAt !== null &&
      nowMs - entry.lastSentAt < this.windowMs &&
      entry.lastSentAt - nowMs <= this.windowMs; // ПDU-CZAS6-230: откат > окна не глушит на срок отката
    const fatal = o.fatal === true; // GM27: 'false' строкой — не fatal
    if (!fatal && withinWindow) {
      this.suppressedTotal += 1;
      return {
        send: false,
        reason: 'repeat',
        fingerprint,
        repeats: entry.unreported - 1,
        suppressedTotal: this.suppressedTotal,
      };
    }
    // ПОЧЕР230: откаченный отчёт резервирует свой слот капа до повтора —
    // чужая ошибка его место не занимает.
    let reserved = 0;
    for (const [fp, e] of this.entries) {
      // ПBM19: резерв отката живёт окно, а не вечно.
      if (fp !== fingerprint && e.rollbackPending && nowMs - (e.rollbackAt || 0) < 3600000)
        reserved += 1;
    }
    if (!fatal && this.sentAt.length + reserved >= this.maxPerHour) {
      this.suppressedTotal += 1;
      return {
        send: false,
        reason: 'cap',
        fingerprint,
        repeats: entry.unreported - 1,
        suppressedTotal: this.suppressedTotal,
      };
    }
    const repeats = entry.unreported - 1;
    entry.unreported = 0;
    entry.lastSentAt = nowMs;
    entry.rollbackPending = false;
    // KD02-230: fatal сверх капа слот не занимает; sentSlot-объект
    // помечает решение, rollback не снимет чужую отправку.
    entry.sentSlot = { t: nowMs };
    if (this.sentAt.length < this.maxPerHour) this.sentAt.push(entry.sentSlot); // GM28
    return {
      send: true,
      reason: fatal ? 'fatal' : repeats > 0 ? 'after-window' : 'first',
      fingerprint,
      repeats,
      suppressedTotal: this.suppressedTotal,
    };
  }
  // Откат решения send, если отчёт не удалось даже поставить в очередь:
  // ошибка не считается отправленной и не подавляется на час.
  rollback(fingerprint) {
    const entry = this.entries.get(fingerprint);
    // ПBM19: повторный rollback того же решения — no-op, unreported
    // не двоится.
    if (entry && entry.sentSlot != null) {
      entry.lastSentAt = null;
      entry.unreported += 1;
      entry.rollbackPending = true;
      entry.rollbackAt = this._nowMs();
      // ПОЧЕР230: снимаем СВОЙ слот капа, а не последний чужой.
      if (entry.sentSlot != null) {
        const idx = this.sentAt.indexOf(entry.sentSlot);
        if (idx !== -1) this.sentAt.splice(idx, 1);
        entry.sentSlot = null;
      }
    }
  }
  stats() {
    const nowMs = this._nowMs();
    this.prune(nowMs);
    return {
      tracked: this.entries.size,
      sentLastHour: this.sentAt.length,
      suppressedTotal: this.suppressedTotal,
    };
  }
  reset() {
    this.entries.clear();
    this.sentAt = [];
    this.suppressedTotal = 0;
  }
}

// ---------- Backoff flush очереди (пакет 6б) ----------
// После неудачной отправки следующая попытка — не раньше чем через
// 1 мин, дальше экспонента до 15 мин. Успех сбрасывает. Retry-After
// приёмника уважается (потолок час — очередь на диске, не потеряется).
class ReportFlushGate {
  constructor(opts) {
    const o = opts || {};
    this.now = typeof o.now === 'function' ? o.now : () => Date.now();
    // KD08-230: base=1e12 сбрасывал backoff (retryInMs видел «откат»).
    this.baseMs = capNum(o.baseMs, FLUSH_BACKOFF_BASE_MS, 3600000);
    this.maxMs = Math.min(
      Math.max(capNum(o.maxMs, FLUSH_BACKOFF_MAX_MS, 3600000), this.baseMs),
      3600000,
    );
    this.failures = 0;
    this.nextAllowedAt = 0;
  }
  // DQ-F05-230: NaN-часы не дают NaN retryInMs и вечный запрет flush
  // (тот же guard, что у дедупера).
  _nowMs() {
    return readNow(this);
  }
  retryInMs() {
    const diff = this.nextAllowedAt - this._nowMs();
    // ПDU-CZAS6-230: ожидание дольше максимума (час) легитимно не
    // назначается — это откат часов; flush не блокируется на срок отката.
    if (diff > 60 * 60 * 1000) {
      this.nextAllowedAt = 0;
      return 0;
    }
    return Math.max(0, diff);
  }
  canFlush() {
    return this.retryInMs() === 0;
  }
  noteSuccess() {
    this.failures = 0;
    this.nextAllowedAt = 0;
  }
  noteFailure(retryAfterMs) {
    this.failures += 1;
    let delay = Math.min(this.maxMs, this.baseMs * 2 ** (this.failures - 1));
    // DQ-F07-230: явный retryAfterMs=0 — повтор сразу, как в outbox.
    const retryAfterNumZEZ =
      typeof retryAfterMs === 'string' &&
      /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(retryAfterMs.trim())
        ? Number(retryAfterMs.trim())
        : retryAfterMs; /* ПDH1546D16-ZEZ02 строковый срок — тот же пол */
    if (retryAfterNumZEZ === 0) delay = 0;
    else if (Number.isFinite(retryAfterNumZEZ) && retryAfterNumZEZ > delay) {
      delay = Math.min(retryAfterNumZEZ, 60 * 60 * 1000);
    }
    // Новый backoff не укорачивает уже назначенный (Retry-After);
    // устаревший nextAllowedAt от отката часов сначала сбрасывается.
    this.retryInMs();
    this.nextAllowedAt = Math.max(this.nextAllowedAt, this._nowMs() + delay);
    return this.retryInMs();
  }
  reset() {
    this.noteSuccess();
  }
}

// ---------- Очередь отчётов (файл, максимум 20) ----------
// Синхронная запись — очередь должна пережить падение процесса
// (uncaughtException: отчёт пишется на диск ДО выхода).
class ReportQueue {
  constructor(opts) {
    const o = opts || {};
    this.filePath = o.filePath || '';
    this.fs = o.fs || require('node:fs');
    this.max = capInt(o.max, MAX_QUEUE, 1000); // GM23/KD10-230
    this.onCorrupt = typeof o.onCorrupt === 'function' ? o.onCorrupt : null;
    this.items = [];
    this.loaded = false;
    this._generation = 0;
    this._flushAdded = null; // KW07-230
  }
  load() {
    if (this.loaded) return this.items.slice(); // GM24: не живой массив
    this.loaded = true;
    // ПАТ 2.2.8: целый tmp прерванной записи восстанавливает очередь,
    // если основной файл потерян/бит; остальные stale tmp очереди
    // чистятся здесь же (чужие файлы папки не трогаем — onlyOwn).
    if (this.filePath) {
      AtomicWrite.recoverStaleTmpSync(this.fs, this.filePath, (raw) => {
        try {
          return Array.isArray(JSON.parse(String(raw).replace(/^\uFEFF+/, '')));
        } catch (_e) {
          return false;
        }
      });
      AtomicWrite.pruneStaleTmpSync(this.fs, this.filePath, { onlyOwn: true });
    }
    try {
      if (this.filePath && this.fs.existsSync(this.filePath)) {
        // DH0106D17-ZLN12: кап размера файла очереди до чтения/парсинга.
        try {
          const st = this.fs.statSync(this.filePath);
          if (st && st.size > (this.max + 5) * (MAX_REPORT_BYTES + 1024))
            throw new Error('queue file too large');
        } catch (e) {
          if (e && /too large/.test(e.message || '')) throw e;
        }
        const raw = this.fs.readFileSync(this.filePath, 'utf8');
        // DH0854-CT02: BOM — не битая очередь диагностики.
        const parsed = JSON.parse(String(raw).replace(/^\uFEFF+/, ''));
        if (!Array.isArray(parsed)) throw new Error('queue file is not an array'); // GM25
        // KW08-230: дубли из файла дедупятся как в enqueue.
        const deduped = [];
        const slotOf = (x) => {
          try {
            if (x.kind === 'work') return 'work';
            if (x.kind === 'error' && x.error) return 'err:' + errorFingerprint(x.error);
          } catch {
            return null;
          }
          return null;
        };
        // DH0106D17-ZLN12: обрабатывается только хвост, слоты — Map.
        const tail = parsed.slice(-Math.max(this.max * 10, this.max));
        const slotIndex = new Map();
        for (const x of tail.filter((item) => this._acceptable(item))) {
          const slot = slotOf(x);
          const ei = slot == null ? -1 : (slotIndex.get(slot) ?? -1);
          if (ei !== -1 && x.kind === 'work') {
            deduped[ei] = null;
            slotIndex.delete(slot);
            slotIndex.set(slot, deduped.length);
            deduped.push(x);
          } else if (ei !== -1 && x.kind !== 'work') deduped[ei] = x;
          else {
            if (slot != null) slotIndex.set(slot, deduped.length);
            deduped.push(x);
          }
        }
        for (let i = deduped.length - 1; i >= 0; i--) if (!deduped[i]) deduped.splice(i, 1);
        this.items = deduped.slice(-this.max);
      }
    } catch (e) {
      // ПА 2.2.8: битая очередь — не тишина: вызывающий записывает
      // честное уведомление о самовосстановлении в диагностику.
      this.items = [];
      if (this.onCorrupt) {
        try {
          this.onCorrupt(e);
        } catch (_e2) {
          /* уведомление не должно ронять очередь */ if (globalThis.__blitzNoteSwallowed)
            globalThis.__blitzNoteSwallowed(_e2);
        }
      }
    }
    return this.items.slice();
  }
  // GM24/GM26: на диск — только валидные/минимальные без секретов и в капе.
  _acceptable(report) {
    if (!report || typeof report !== 'object') return false;
    try {
      if (Buffer.byteLength(JSON.stringify(report), 'utf8') > MAX_REPORT_BYTES) return false;
    } catch (_e) {
      return false;
    }
    let valid = false;
    try {
      valid = validateReport(report).length === 0;
    } catch (_e) {
      return false; // бросающий getter в отчёте — не приемлемый отчёт
    }
    if (valid) return true;
    // KD05-230: work вне схемы — не в очередь (400); fallback только error.
    let kind;
    try {
      kind = report.kind;
    } catch {
      return false;
    }
    if (kind === 'work') return false;
    // KW01-230: fallback — только allowlist схемы (pin/csrf/signature вне её).
    const keysOk = (obj, allowed) =>
      !obj || typeof obj !== 'object' || Object.keys(obj).every((k) => allowed.includes(k));
    try {
      const top =
        'kind app version platform arch installId sentAt diagnostics counters error logTail';
      const dk = ['id', 'title', 'status', 'detail', 'checkedAt'];
      const ck = ['battlesSeen', 'refreshes', 'errors', 'uptimeSec'];
      if (!keysOk(report, top.split(' '))) return false;
      if (!keysOk(report.error, ['name', 'message', 'stack'])) return false;
      if (Array.isArray(report.diagnostics) && report.diagnostics.some((c) => !keysOk(c, dk)))
        return false;
      if (!Array.isArray(report.counters) && !keysOk(report.counters, ck)) return false;
    } catch {
      return false;
    }
    // DH0106D17-ZLN13: fallback проверяет форму diagnostics/counters/
    // logTail/error — приёмник не отклонит постоянным 400.
    try {
      const diagOk =
        report.diagnostics === undefined ||
        (Array.isArray(report.diagnostics) &&
          report.diagnostics.length <= 50 &&
          report.diagnostics.every(
            (c) =>
              c &&
              typeof c === 'object' &&
              !Array.isArray(c) &&
              typeof c.id === 'string' &&
              typeof c.title === 'string' &&
              ['ok', 'warn', 'fail', 'skip'].includes(c.status) &&
              typeof c.detail === 'string' &&
              (c.checkedAt === undefined || typeof c.checkedAt === 'string'),
          ));
      const countersOk =
        report.counters === undefined ||
        (report.counters &&
          typeof report.counters === 'object' &&
          !Array.isArray(report.counters) &&
          Object.values(report.counters).every((n) => Number.isFinite(n) && n >= 0));
      const tailOk =
        report.logTail === undefined ||
        (Array.isArray(report.logTail) &&
          report.logTail.length <= 100 &&
          report.logTail.every((l) => typeof l === 'string' && l.length <= 2000));
      const errOk =
        report.error &&
        typeof report.error === 'object' &&
        !Array.isArray(report.error) &&
        (report.error.name === undefined || typeof report.error.name === 'string') &&
        typeof report.error.message === 'string' &&
        report.error.message.length <= 2100 &&
        (report.error.stack === undefined || typeof report.error.stack === 'string');
      if (!diagOk || !countersOk || !tailOk || !errOk) return false;
    } catch {
      return false;
    }
    // KX-230 allowlist: author/tokenCount/hotkey/keyboard/keybind/monkey —
    // легитимные имена, не секреты (auth/token внутри них не режут).
    const secretKey = (k) =>
      !/^(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)$/i.test(
        k,
      ) &&
      /secret|token|pass|pwd|api[_-]?key|application_id|auth|credential|pin|csrf|signature|salt|webhook|client[_-]?assertion|cookie|session|jwt|hmac|mnemonic|otp|bearer|private/i.test(
        k,
      );
    const deepSecret = (v, depth) => {
      if (depth > 8) return true;
      if (typeof v === 'string') return !ReportGuard.isEnvDetail(v) && scrubText(v) !== v; // DH1149D16-ZCE01 коммит 40hex в строгом env-detail не секрет очереди
      if (Array.isArray(v)) return v.some((x) => deepSecret(x, depth + 1));
      if (v && typeof v === 'object')
        return Object.keys(v).some((k) => {
          if (k === 'installId' && /^[0-9a-f]{64}$/.test(String(v[k]))) return false;
          if (secretKey(k) || DEVICE_KEY_NAME_RE.test(k)) return true;
          try {
            return deepSecret(v[k], depth + 1);
          } catch {
            return true;
          }
        });
      return false;
    };
    return (
      !deepSecret(report, 0) &&
      kind === 'error' &&
      report.error &&
      typeof report.error.message === 'string' &&
      !!report.error.message.trim()
    );
  }
  saveSync() {
    try {
      if (!this.filePath) return false;
      this.items = this.items.filter((x) => this._acceptable(x)).slice(-this.max);
      this.fs.mkdirSync(require('node:path').dirname(this.filePath), { recursive: true });
      // 2.2.7 (пакет 5а): атомарно (tmp+fsync+rename) — падение посреди
      // записи не оставляет обрезанную очередь; fs инжектится как раньше.
      AtomicWrite.writeAtomicSync(this.fs, this.filePath, JSON.stringify(this.items));
      return true;
    } catch (_e) {
      return false;
    }
  }
  size() {
    this.load();
    return this.items.length;
  }
  enqueue(report) {
    this.load();
    if (!report || typeof report !== 'object') return false;
    if (!this._acceptable(report)) return false; // GM24/GM26 + CS27-230
    if (this._flushAdded) this._flushAdded.push(report); // KW07-230: re-enqueue не теряется
    // KD04-230: enqueue транзакционен: диск упал — память как была,
    // false (rollback вызывающего не даст дублю). Без filePath — успех.
    const before = this.items;
    const commit = () => {
      if (!this.filePath) return true;
      if (this.saveSync()) return true;
      this.items = before;
      return false;
    };
    // Пакет 6б: очередь не копит дубли. Work-отчёт — только последний
    // (старое состояние диагностики никому не нужно, а вытеснял он
    // error-отчёты). Error с тем же отпечатком, что уже в очереди
    // (краш после перезапуска до flush, ручной дубль), заменяет старый
    // свежим — счётчики и хвост лога актуальнее, позиция сохраняется.
    if (report.kind === 'work') {
      this.items = this.items.filter((x) => x.kind !== 'work');
    } else if (report.kind === 'error' && report.error) {
      const fp = errorFingerprint(report.error);
      const idx = this.items.findIndex(
        (x) => x.kind === 'error' && x.error && errorFingerprint(x.error) === fp,
      );
      if (idx !== -1) {
        this.items = this.items.slice();
        this.items[idx] = report;
        return commit();
      }
    }
    this.items = [...this.items, report].slice(-this.max);
    return commit();
  }
  clear() {
    // ПОЧЕР230: поколение — flush, идущий параллельно, очищенное не вернёт.
    this._generation += 1;
    if (this._flushAdded) this._flushAdded = [];
    this.items = [];
    this.loaded = true;
    return this.saveSync();
  }
  // Отправка по одному, по порядку. sendFn(report) ->
  // Promise<boolean | {ok, status, retryAfterMs, permanent}>.
  // Пакет 6б: первая же временная неудача (сеть/429/5xx) ОСТАНАВЛИВАЕТ
  // flush — раньше каждая ошибка ретраила все 20 queued (20 POST на
  // событие при мёртвом приёмнике). Постоянный отказ (400/413/422 —
  // приёмник этот отчёт не примет никогда) выбрасывает только этот
  // отчёт и не блокирует очередь навсегда.
  // Возвращает {sent, kept, dropped, failed, lastStatus, retryAfterMs}.
  async flush(sendFn) {
    // Один flush за раз: параллельный вызов ждёт тот же проход, а не
    // шлёт те же отчёты второй раз.
    if (this._flushPromise) return this._flushPromise;
    this._flushPromise = this._flushOnce(sendFn).finally(() => {
      this._flushPromise = null;
    });
    return this._flushPromise;
  }
  async _flushOnce(sendFn) {
    this.load();
    const empty = {
      sent: 0,
      kept: this.items.length,
      dropped: 0,
      failed: false,
      lastStatus: 0,
      retryAfterMs: 0,
    };
    if (typeof sendFn !== 'function') return empty;
    let sent = 0;
    let dropped = 0;
    let failed = false;
    let lastStatus = 0;
    let retryAfterMs = 0;
    const kept = [];
    let stopped = false;
    const generation = this._generation;
    const snapshot = [...this.items];
    this._flushAdded = []; // KW07-230
    for (const item of snapshot) {
      if (this._generation !== generation) break; // clear во время flush
      if (stopped) {
        kept.push(item);
        continue;
      }
      let res = null;
      try {
        res = await sendFn(item);
      } catch (_e) {
        res = null;
      }
      // DH0106D17-ZLN45: бросающие геттеры результата — временная
      // неудача с сохранением записи, не падение flush.
      let resOk, resStatus, resPermanent, resRetry;
      try {
        resOk = res && res.ok;
        resStatus = res && res.status;
        resPermanent = res && res.permanent;
        resRetry = res && res.retryAfterMs;
      } catch {
        resOk = undefined;
        resStatus = 0;
        resPermanent = false;
        resRetry = null;
      }
      // DQ-F08-230: ok:'false' строкой — не успех, отчёт не теряется.
      const ok = res === true || resOk === true;
      if (ok) {
        sent += 1;
        continue;
      }
      // KD07-230: статус '400' строкой — постоянный отказ, не временный.
      const statusRaw = resStatus;
      const status = Number.isFinite(statusRaw)
        ? statusRaw
        : typeof statusRaw === 'string' && /^\d{3}$/.test(statusRaw.trim())
          ? Number(statusRaw.trim())
          : 0;
      const permanent = resPermanent === true || status === 400 || status === 413 || status === 422;
      if (permanent) {
        dropped += 1;
        continue;
      }
      failed = true;
      lastStatus = status;
      // DQ-F07-230: нет retryAfter — null (гейт ставит свой backoff),
      // явный 0 — повтор сразу; 0 не маскирует отсутствие заголовка.
      retryAfterMs =
        res &&
        (typeof resRetry === 'number' && Number.isFinite(resRetry)
          ? resRetry
          : typeof resRetry === 'string' &&
              /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(resRetry.trim())
            ? Number(resRetry.trim())
            : null); /* ПDH1546D16-ZEZ02 */
      kept.push(item);
      stopped = true;
    }
    // Добавленное во время flush не теряется при замене списка.
    // ПОЧЕР230: после clear() во время flush kept не воскресает —
    // остаются только добавленные после очистки.
    const flushAdded = this._flushAdded || [];
    this._flushAdded = null;
    const addedSet = new Set([...this.items.filter((x) => !snapshot.includes(x)), ...flushAdded]);
    const added = [...addedSet].filter((x) => this.items.includes(x));
    // KD06-230: замена во время flush: свежий added выигрывает,
    // старый kept того же слота — дубль, выбрасывается.
    const sameSlot = (a, b) => {
      try {
        if (a.kind === 'work' && b.kind === 'work') return true;
        return (
          a.kind === 'error' &&
          b.kind === 'error' &&
          a.error &&
          b.error &&
          errorFingerprint(a.error) === errorFingerprint(b.error)
        );
      } catch (_e) {
        return false;
      }
    };
    const keptFresh = kept.filter((k) => !added.some((a) => sameSlot(k, a)));
    this.items =
      this._generation !== generation
        ? added.slice(-this.max)
        : [...keptFresh, ...added].slice(-this.max);
    // KW06-230: saveSync упал — отчёт в файле воскреснет: flush failed,
    // отправленные возвращаются в очередь и не считаются sent.
    if (this.filePath && !this.saveSync()) {
      this.items = [...snapshot, ...added.filter((x) => !snapshot.includes(x))].slice(-this.max);
      const keptN = this.items.length;
      return { sent: 0, kept: keptN, dropped: 0, failed: true, lastStatus, retryAfterMs };
    }
    return { sent, kept: this.items.length, dropped, failed, lastStatus, retryAfterMs };
  }
}

module.exports = {
  MAX_QUEUE,
  MAX_REPORT_BYTES,
  ERROR_DEDUP_WINDOW_MS,
  ERROR_REPORT_MAX_PER_HOUR,
  ERROR_DEDUP_MAX_ENTRIES,
  ERROR_LOG_REPEAT_MS,
  FLUSH_BACKOFF_BASE_MS,
  FLUSH_BACKOFF_MAX_MS,
  ErrorReportDeduper,
  ReportFlushGate,
  LogRepeatSuppressor,
  ReportQueue,
};
