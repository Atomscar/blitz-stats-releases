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
'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const AtomicWrite = require('./atomic-write.js');
const Diagnostics = require('./diagnostics.js');

const MAX_OUTBOX = 20;
const BACKOFF_BASE_MS = 60 * 1000;
const BACKOFF_MAX_MS = 60 * 60 * 1000;

function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
// Каноническая сериализация: ключи сортируются, sentAt исключается на
// верхнем уровне (тот же отчёт, пересобранный позже, — тот же ключ).
function canonical(value, top) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map((v) => canonical(v, false)).join(',') + ']';
  const keys = Object.keys(value)
    .filter((k) => !(top && k === 'sentAt'))
    .sort();
  return (
    '{' + keys.map((k) => JSON.stringify(k) + ':' + canonical(value[k], false)).join(',') + '}'
  );
}
function idempotencyKey(report) {
  return crypto
    .createHash('sha256')
    .update(canonical(report || {}, true))
    .digest('hex');
}
function backoffMs(attempts, retryAfterMs) {
  const ra = Number(retryAfterMs);
  if (Number.isFinite(ra) && ra > 0) return Math.min(BACKOFF_MAX_MS, Math.max(1000, ra));
  const n = Math.max(1, Math.floor(Number(attempts) || 1));
  return Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** (n - 1));
}

class ReportOutbox {
  constructor(opts) {
    const o = opts || {};
    this.filePath = o.filePath || '';
    this.fs = o.fs || require('node:fs');
    this.max = o.max || MAX_OUTBOX;
    this.onCorrupt = typeof o.onCorrupt === 'function' ? o.onCorrupt : null;
    this.now = typeof o.now === 'function' ? o.now : () => Date.now();
    this.entries = [];
    this.loaded = false;
    this._flushPromise = null;
  }
  _validReport(r) {
    return isObj(r) && Diagnostics.validateReport(r).length === 0;
  }
  _entry(report, extra) {
    const e = extra || {};
    return {
      id: typeof e.id === 'string' && /^[0-9a-f]{64}$/.test(e.id) ? e.id : idempotencyKey(report),
      report,
      attempts: Number.isInteger(e.attempts) && e.attempts > 0 ? e.attempts : 0,
      enqueuedAt: Number.isFinite(e.enqueuedAt) ? e.enqueuedAt : this.now(),
      nextRetryAt: Number.isFinite(e.nextRetryAt) ? e.nextRetryAt : 0,
    };
  }
  load() {
    if (this.loaded) return this.entries;
    this.loaded = true;
    if (this.filePath) {
      AtomicWrite.recoverStaleTmpSync(this.fs, this.filePath, (raw) => {
        try {
          return Array.isArray(JSON.parse(raw));
        } catch (e) {
          return false;
        }
      });
      AtomicWrite.pruneStaleTmpSync(this.fs, this.filePath, { onlyOwn: true });
    }
    try {
      if (this.filePath && this.fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(this.fs.readFileSync(this.filePath, 'utf8'));
        if (Array.isArray(parsed)) {
          const out = [];
          const seen = new Set();
          for (const item of parsed) {
            // Новый формат записи или legacy голый отчёт.
            const report = isObj(item) && isObj(item.report) ? item.report : item;
            if (!this._validReport(report)) continue;
            const entry = this._entry(report, isObj(item) ? item : {});
            if (seen.has(entry.id)) continue;
            seen.add(entry.id);
            out.push(entry);
          }
          this.entries = out.slice(-this.max);
        }
      }
    } catch (e) {
      this.entries = [];
      if (this.onCorrupt) {
        try {
          this.onCorrupt(e);
        } catch (e2) {
          /* уведомление не должно ронять очередь */
        }
      }
    }
    return this.entries;
  }
  saveSync() {
    try {
      if (!this.filePath) return false;
      this.fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      AtomicWrite.writeAtomicSync(this.fs, this.filePath, JSON.stringify(this.entries));
      return true;
    } catch (e) {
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
    this.load();
    if (!this._validReport(report)) return false;
    const entry = this._entry(report);
    // Тот же idempotency-ключ уже в очереди — дубль не плодим.
    const dup = this.entries.findIndex((e) => e.id === entry.id);
    if (dup !== -1) return true;
    if (report.kind === 'work') {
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
        entry.enqueuedAt = this.entries[idx].enqueuedAt;
        this.entries[idx] = entry;
        return this.saveSync();
      }
    }
    this.entries.push(entry);
    if (this.entries.length > this.max) this.entries = this.entries.slice(-this.max);
    return this.saveSync();
  }
  clear() {
    this.entries = [];
    this.loaded = true;
    return this.saveSync();
  }
  // Сводка для диагностики/UI без тел отчётов.
  summary() {
    this.load();
    const now = this.now();
    return {
      queued: this.entries.length,
      work: this.entries.filter((e) => e.report.kind === 'work').length,
      errors: this.entries.filter((e) => e.report.kind === 'error').length,
      oldestAt: this.entries.length ? Math.min(...this.entries.map((e) => e.enqueuedAt)) : null,
      nextRetryAt: this.entries.length
        ? Math.min(...this.entries.map((e) => e.nextRetryAt || 0)) || null
        : null,
      due: this.entries.filter((e) => !e.nextRetryAt || e.nextRetryAt <= now).length,
      maxAttempts: this.entries.reduce((m, e) => Math.max(m, e.attempts), 0),
    };
  }
  // sendFn(report, {idempotencyKey, attempts}) ->
  // Promise<boolean | {ok, status, retryAfterMs, permanent}>.
  // Как ReportQueue: первая временная неудача останавливает проход,
  // постоянный отказ (400/413/422) выбрасывает только этот отчёт.
  // Запись, чей nextRetryAt ещё не наступил, пропускается без попытки
  // (opts.force — игнорировать backoff, фатальный путь конвейера).
  async flush(sendFn, opts) {
    if (this._flushPromise) return this._flushPromise;
    this._flushPromise = this._flushOnce(sendFn, opts).finally(() => {
      this._flushPromise = null;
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
    };
    if (typeof sendFn !== 'function') return empty;
    let sent = 0;
    let dropped = 0;
    let failed = false;
    let lastStatus = 0;
    let retryAfterMs = 0;
    const kept = [];
    let stopped = false;
    const snapshot = [...this.entries];
    for (const entry of snapshot) {
      if (stopped) {
        kept.push(entry);
        continue;
      }
      if (!force && entry.nextRetryAt && entry.nextRetryAt > this.now()) {
        kept.push(entry);
        continue;
      }
      let res = null;
      try {
        res = await sendFn(entry.report, {
          idempotencyKey: entry.id,
          attempts: entry.attempts,
        });
      } catch (e) {
        res = null;
      }
      const ok = res === true || !!(res && res.ok);
      if (ok) {
        sent += 1;
        continue;
      }
      const status = res && Number.isFinite(res.status) ? res.status : 0;
      const permanent =
        !!(res && res.permanent) || status === 400 || status === 413 || status === 422;
      if (permanent) {
        dropped += 1;
        continue;
      }
      failed = true;
      lastStatus = status;
      retryAfterMs = res && Number.isFinite(res.retryAfterMs) ? res.retryAfterMs : 0;
      entry.attempts += 1;
      entry.nextRetryAt = this.now() + backoffMs(entry.attempts, retryAfterMs);
      kept.push(entry);
      stopped = true;
    }
    const added = this.entries.filter((e) => !snapshot.includes(e));
    this.entries = [...kept, ...added].slice(-this.max);
    this.saveSync();
    return { sent, kept: this.entries.length, dropped, failed, lastStatus, retryAfterMs };
  }
}

// ---------- п.114: предпросмотр и качество отчёта ----------
// Что реально уйдёт разработчику: вид, версия, платформа, проверки,
// счётчики, размер. Текст ошибки показывается уже очищенным (отчёт
// собирается через buildReport со scrub) и обрезанным; секретов в
// предпросмотре нет по построению — берём только белый список полей.
function reportPreview(report) {
  if (!isObj(report)) return null;
  const checks = Array.isArray(report.diagnostics) ? report.diagnostics : [];
  const counters = isObj(report.counters) ? report.counters : {};
  let bytes = null;
  try {
    bytes = Buffer.byteLength(JSON.stringify(report), 'utf8');
  } catch (e) {
    bytes = null;
  }
  const fields = {
    version: !!report.version,
    platform: !!report.platform,
    arch: !!report.arch,
    installIdHash: /^[0-9a-f]{64}$/.test(String(report.installId || '')),
    diagnostics: checks.length > 0,
    counters: Object.keys(counters).length > 0,
    error: report.kind !== 'error' || !!(report.error && report.error.message),
    logTail: report.kind !== 'error' || Array.isArray(report.logTail),
  };
  const present = Object.values(fields).filter(Boolean).length;
  const total = Object.keys(fields).length;
  return {
    kind: report.kind === 'work' ? 'work' : 'error',
    version: String(report.version || ''),
    platform: String(report.platform || ''),
    arch: String(report.arch || ''),
    sentAt: String(report.sentAt || ''),
    checksTotal: checks.length,
    checksFailed: checks.filter((c) => c && c.status === 'fail').length,
    checksWarn: checks.filter((c) => c && c.status === 'warn').length,
    counters: {
      battlesSeen: Number(counters.battlesSeen) || 0,
      refreshes: Number(counters.refreshes) || 0,
      errors: Number(counters.errors) || 0,
      uptimeSec: Number(counters.uptimeSec) || 0,
    },
    errorName:
      report.kind === 'error' && report.error
        ? String(report.error.name || '').slice(0, 120)
        : null,
    errorMessage:
      report.kind === 'error' && report.error
        ? String(report.error.message || '').slice(0, 300)
        : null,
    logTailLines: Array.isArray(report.logTail) ? report.logTail.length : 0,
    bytes,
    completeness: Math.round((100 * present) / total),
    missing: Object.keys(fields).filter((k) => !fields[k]),
    valid: Diagnostics.validateReport(report).length === 0,
  };
}

// Метрики качества по набору отчётов (очередь/история): средняя
// полнота, доля валидных, средний размер. Пустой набор — null, не 0%.
function reportQualityStats(reports) {
  const list = (Array.isArray(reports) ? reports : []).filter(isObj);
  if (!list.length) return null;
  const previews = list.map(reportPreview).filter(Boolean);
  if (!previews.length) return null;
  const avg = (xs) => Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10;
  return {
    reports: previews.length,
    avgCompleteness: avg(previews.map((p) => p.completeness)),
    validShare: Math.round((100 * previews.filter((p) => p.valid).length) / previews.length),
    avgBytes: Math.round(avg(previews.map((p) => p.bytes || 0))),
    withDiagnostics: previews.filter((p) => p.checksTotal > 0).length,
  };
}

module.exports = {
  ReportOutbox,
  MAX_OUTBOX,
  BACKOFF_BASE_MS,
  BACKOFF_MAX_MS,
  canonical,
  idempotencyKey,
  backoffMs,
  reportPreview,
  reportQualityStats,
};
