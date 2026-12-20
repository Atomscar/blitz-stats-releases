// update-journal230.js — постоянный журнал попыток обновления (вынесено из update-attempts230.js, фаза 25 BS: 775 строк > 600). createJournal дословно; update-attempts230.js
// ре-экспортирует API 1:1.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const Core = require('./update-attempts-core230.js');
// biome-ignore format: компактный destructure (лимит 600 строк модуля)
const { PHASES, MODES, safeGet, cleanVersion, cleanAttemptId, cleanToken, cleanBool, cleanCount, cleanPercent, cleanText,
  cleanCode, sha512Fingerprint, repairFor, normalizeIntegrity, integrityExtraOnly, normalizeAttempt, clone, parseInstallerMarker, publicAttempt, summaryText, viewModel } = Core; // П25CW-QS05

function createJournal(options) {
  const opts = options && typeof options === 'object' ? options : {};
  const filePath = typeof opts.filePath === 'string' && opts.filePath ? opts.filePath : null;
  const fsys = opts.fs && typeof opts.fs === 'object' ? opts.fs : fs;
  const nowFn = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const idFactory =
    typeof opts.idFactory === 'function' ? opts.idFactory : () => crypto.randomUUID();
  const maxHistory = Math.max(1, Math.min(100, cleanCount(opts.maxHistory) || 20));
  const maxEvents = Math.max(1, Math.min(500, cleanCount(opts.maxEvents) || 80));
  let attempts = [];
  let loadError = null;
  let futureJournal = false; // П26DZ-TR04 журнал будущей схемы — только чтение
  let saveError = null;
  let saveCounter = 0;

  function rawNow() {
    const value = Number(nowFn());
    return Number.isFinite(value) && value >= 0 ? Math.floor(value) : Date.now();
  }
  function prune() {
    // П25CN-PX02: история режется по времени попытки, а не по позиции
    // в файле: newest-first файл не теряет самую свежую попытку.
    attempts.sort(
      (a, b) =>
        (a.updatedAt || a.startedAt || 0) - (b.updatedAt || b.startedAt || 0) ||
        (a.startedAt || 0) - (b.startedAt || 0) ||
        (a.attemptId < b.attemptId ? -1 : a.attemptId > b.attemptId ? 1 : 0), // П28LW28-LZ07
    );
    if (attempts.length > maxHistory) attempts = attempts.slice(-maxHistory);
    for (const attempt of attempts) {
      if (attempt.events.length > maxEvents) {
        attempt.events =
          maxEvents === 1 // П25CS-QG06: slice(-0) — весь массив
            ? attempt.events.slice(-1)
            : [attempt.events[0]].concat(attempt.events.slice(-(maxEvents - 1)));
      }
    }
  }
  function save() {
    prune();
    if (!filePath) return true;
    // П26DZ-TR04: журнал будущей схемы не понижаем и не перезаписываем:
    // история попыток новой версии сохраняется как есть, запись честно
    // недоступна до возврата на версию, понимающую схему.
    if (futureJournal) {
      saveError = 'future-journal-readonly';
      return false;
    }
    // П25DE-RM05: имя tmp непредсказуемо, открытие wx (O_EXCL): заранее
    // подложенный симлинк не перезаписывает чужой файл, а даёт EEXIST
    // и повтор с новым именем.
    let tmpPath = null;
    try {
      fsys.mkdirSync(path.dirname(filePath), { recursive: true });
      let fd = null;
      for (let attempt = 0; attempt < 8 && fd == null; attempt += 1) {
        tmpPath =
          filePath +
          '.tmp-' +
          process.pid +
          '-' +
          ++saveCounter +
          '-' +
          crypto.randomBytes(8).toString('hex');
        try {
          fd = fsys.openSync(tmpPath, 'wx', 0o600); // журнал приватный с рождения, как error.log
          if (typeof fsys.fchmodSync === 'function') fsys.fchmodSync(fd, 0o600);
        } catch (e) {
          if (fd != null) {
            try {
              fsys.closeSync(fd);
            } catch (e2) {
              if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e2);
            }
            fd = null;
          }
          if (e?.code !== 'EEXIST') throw e;
        }
      }
      if (fd == null) throw Object.assign(new Error('tmp exists'), { code: 'EEXIST' });
      try {
        fsys.writeFileSync(
          fd,
          JSON.stringify({ schemaVersion: 1, attempts }, null, 2) + '\n',
          'utf8',
        );
        if (typeof fsys.fsyncSync === 'function') fsys.fsyncSync(fd);
      } finally {
        fsys.closeSync(fd);
      }
      fsys.renameSync(tmpPath, filePath);
      saveError = null;
      return true;
    } catch (e) {
      saveError = cleanCode(e?.code) || 'save-failed';
      try {
        // П25DE-RM05: чужой подложенный путь не трогаем даже unlink-ом.
        if (tmpPath && typeof fsys.unlinkSync === 'function') {
          const lst = typeof fsys.lstatSync === 'function' ? fsys.lstatSync(tmpPath) : null;
          if (!lst?.isSymbolicLink()) fsys.unlinkSync(tmpPath);
        }
      } catch (e2) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e2);
      }
      return false;
    }
  }
  // DH0854-CT02/CT03: журнал читается с капом размера и снятием BOM (Блокнот/синхронизация), карантин битового журнала ограничен: одна копия на одинаковое содержимое, бюджет как у
  // store (3 файла / 30 дней / 1 МБ суммарно — журнал мал по природе).
  const MAX_JOURNAL_BYTES = 1024 * 1024;
  function quarantineCorrupt(text) {
    try {
      const dir = path.dirname(filePath);
      const prefix = path.basename(filePath) + '.corrupt-';
      const hash = crypto
        .createHash('sha256')
        .update(String(text || ''))
        .digest('hex');
      const existing = [];
      let names = [];
      try {
        names = typeof fsys.readdirSync === 'function' ? fsys.readdirSync(dir) : [];
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      }
      for (const name of names) {
        if (!name.startsWith(prefix)) continue;
        const full = path.join(dir, name);
        try {
          const st = fsys.statSync(full);
          if (!st.isFile()) continue;
          // П25DE-RM06: симлинк в карантине — не наша копия, не читаем цель.
          if (typeof fsys.lstatSync === 'function' && fsys.lstatSync(full).isSymbolicLink())
            continue;
          existing.push({ full, mtimeMs: st.mtimeMs || 0, size: st.size || 0 });
          try {
            if (typeof fsys.chmodSync === 'function') fsys.chmodSync(full, 0o600);
          } catch (e) {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
          } // старые копии карантина тоже ужимаем
          // Одинаковое содержимое уже в карантине — вторую копию не плодим.
          if (st.size <= MAX_JOURNAL_BYTES) {
            const prev = fsys.readFileSync(full, 'utf8');
            if (crypto.createHash('sha256').update(prev).digest('hex') === hash) return;
          }
        } catch (e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        }
      }
      const body = Buffer.from(String(text || ''), 'utf8').subarray(0, MAX_JOURNAL_BYTES);
      // П25DE-RM06: карантин — непредсказуемое имя + wx, симлинк не пишется.
      let copyPath = null;
      for (let attempt = 0; attempt < 8 && !copyPath; attempt += 1) {
        const cand =
          filePath + '.corrupt-' + rawNow() + '-' + crypto.randomBytes(8).toString('hex');
        try {
          fsys.writeFileSync(cand, body, { flag: 'wx', mode: 0o600 }); // карантин битого журнала — дословное содержимое, права 0600
          if (typeof fsys.chmodSync === 'function') fsys.chmodSync(cand, 0o600);
          copyPath = cand;
        } catch (e) {
          if (e?.code !== 'EEXIST') throw e;
        }
      }
      if (!copyPath) return;
      existing.push({ full: copyPath, mtimeMs: rawNow(), size: body.length });
      existing.sort((a, b) => b.mtimeMs - a.mtimeMs);
      let kept = 0;
      let keptBytes = 0;
      for (const entry of existing) {
        kept += 1;
        keptBytes += entry.size;
        const tooOld = rawNow() - entry.mtimeMs > 30 * 24 * 60 * 60 * 1000;
        if (kept > 3 || keptBytes > MAX_JOURNAL_BYTES || tooOld) {
          try {
            if (typeof fsys.unlinkSync === 'function') fsys.unlinkSync(entry.full);
          } catch (e) {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
          }
        }
      }
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
  }
  function load() {
    if (!filePath) return;
    // П25CN-PX04: собственные tmp-остатки падения между write и rename
    // убираются при загрузке (single-instance: чужого живого писателя
    // журнала нет), а не копятся рядом с журналом навсегда.
    try {
      const dir = path.dirname(filePath);
      const prefix = path.basename(filePath) + '.tmp-';
      const names = typeof fsys.readdirSync === 'function' ? fsys.readdirSync(dir) : [];
      for (const name of names) {
        if (!name.startsWith(prefix)) continue;
        // П29PT29-PT06: убирается только собственный остаток
        // .tmp-<pid>-<счётчик>-<16 hex>, чужой файл с префиксом цел.
        if (!/^\d+-\d+-[0-9a-f]{16}$/.test(name.slice(prefix.length))) continue;
        try {
          const full = path.join(dir, name);
          if (typeof fsys.lstatSync === 'function' && fsys.lstatSync(full).isSymbolicLink())
            continue;
          if (fsys.statSync(full).isFile()) fsys.unlinkSync(full);
        } catch (e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        }
      }
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    }
    let text;
    try {
      // Кап до чтения: гигантский битый журнал не читаем целиком в память.
      if (typeof fsys.statSync === 'function') {
        const st = fsys.statSync(filePath);
        if (st?.isFile?.() && st.size > MAX_JOURNAL_BYTES) {
          loadError = 'corrupt-journal';
          attempts = [];
          // В карантин — только голова файла в пределах капа, не целиком.
          let head = '';
          try {
            const fd = fsys.openSync(filePath, 'r');
            try {
              const buf = Buffer.alloc(MAX_JOURNAL_BYTES);
              const read = fsys.readSync(fd, buf, 0, buf.length, 0);
              head = buf.subarray(0, read).toString('utf8');
            } finally {
              fsys.closeSync(fd);
            }
          } catch (e) {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
          }
          quarantineCorrupt(head);
          return;
        }
      }
      text = fsys.readFileSync(filePath, 'utf8');
    } catch (e) {
      if (e && e.code === 'ENOENT') return;
      loadError = cleanCode(e?.code) || 'read-failed';
      return;
    }
    try {
      // П29PT29-PT07: дубли ключей JSON — corrupt, не last-wins (как
      // marker установщика FV02): сканер уважает строки/escape/вложенность.
      const dupKeys = (s) => {
        const stack = [];
        for (let i = 0; i < s.length; i++) {
          const c = s[i];
          if (c === '"') {
            let j = i + 1;
            let key = '';
            while (j < s.length && s[j] !== '"') {
              if (s[j] === '\\') {
                key += s[j] + (s[j + 1] || '');
                j += 2;
              } else key += s[j++];
            }
            let k = j + 1;
            while (k < s.length && /\s/.test(s[k])) k++;
            const top = stack[stack.length - 1];
            if (s[k] === ':' && top && top.obj) {
              let decoded = key;
              try {
                decoded = JSON.parse('"' + key + '"');
              } catch (_e) {
                if (globalThis.__blitzNoteSwallowed)
                  globalThis.__blitzNoteSwallowed(_e); /* сырой ключ */
              }
              if (top.keys.has(decoded)) return true;
              top.keys.add(decoded);
            }
            i = j;
          } else if (c === '{') stack.push({ obj: true, keys: new Set() });
          else if (c === '[') stack.push({ obj: false });
          else if (c === '}' || c === ']') stack.pop();
        }
        return false;
      };
      const cleanText = String(text).replace(/^\uFEFF+/, '');
      if (dupKeys(cleanText)) throw new Error('duplicate-keys');
      const parsed = JSON.parse(cleanText);
      // П26DZ-TR04: будущая схема — не битый файл: попытки читаются,
      // файл не карантинится и не понижается записью схемы 1.
      if (
        !parsed ||
        !Number.isInteger(parsed.schemaVersion) ||
        parsed.schemaVersion < 1 ||
        !Array.isArray(parsed.attempts)
      ) {
        throw new Error('bad-shape');
      }
      if (parsed.schemaVersion > 1) {
        futureJournal = true;
        loadError = 'future-journal';
      }
      attempts = parsed.attempts.map(normalizeAttempt).filter(Boolean);
      // П25CN-PX01: дубли attemptId схлопываются при загрузке в запись
      // с наибольшим updatedAt — activeAttempt и record не расходятся
      // по разным записям одного id, итоги попыток не склеиваются.
      const byId = new Map();
      for (const a of attempts) {
        const prev = byId.get(a.attemptId);
        if (!prev || (a.updatedAt || 0) > (prev.updatedAt || 0)) byId.set(a.attemptId, a);
        // biome-ignore format: компактно (лимит строк модуля)
        else if ((a.updatedAt || 0) === (prev.updatedAt || 0) && JSON.stringify(a) !== JSON.stringify(prev)) {
          // П28LW28-LZ07: равный updatedAt, разное содержимое — спор: unknown с кодом конфликта, не порядок файла.
          const base = JSON.stringify(a) < JSON.stringify(prev) ? a : prev;
          // biome-ignore format: компактно (лимит строк модуля)
          byId.set(a.attemptId, normalizeAttempt({ ...base, phase: 'unknown', outcome: 'unknown', installKind: 'unknown', finishedAt: null, errorCode: 'duplicate-attempt-conflict' }));
        }
      }
      attempts = [...byId.values()];
      prune();
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      loadError = 'corrupt-journal';
      attempts = [];
      quarantineCorrupt(text);
    }
  }
  load();

  function find(attemptId) {
    const id = cleanAttemptId(attemptId);
    return id ? attempts.find((attempt) => attempt.attemptId === id) || null : null;
  }
  function effectiveNow(attempt) {
    const raw = rawNow();
    const floor = Math.max(attempt.startedAt, attempt.updatedAt || 0);
    if (raw < floor) {
      attempt.clockRollbackDetected = true;
      return floor;
    }
    return raw;
  }
  function start(input) {
    const src = input && typeof input === 'object' ? input : {};
    const suppliedId = cleanAttemptId(safeGet(src, 'attemptId'));
    if (suppliedId && find(suppliedId)) return clone(find(suppliedId));
    let attemptId = suppliedId || cleanAttemptId(String(idFactory() || ''));
    if (!attemptId) attemptId = 'attempt-' + crypto.randomUUID().replace(/-/g, '').slice(0, 24);
    // AT07a-230: сгенерированный id не должен совпадать с существующей
    // попыткой (marker NSIS привязан к id — коллизия склеила бы итоги).
    while (find(attemptId)) {
      attemptId = 'attempt-' + crypto.randomUUID().replace(/-/g, '').slice(0, 24);
    }
    const at = rawNow();
    const attempt = normalizeAttempt({
      attemptId,
      fromVersion: safeGet(src, 'fromVersion'),
      toVersion: safeGet(src, 'toVersion'),
      channel: safeGet(src, 'channel'),
      mode: safeGet(src, 'mode'),
      phase: safeGet(src, 'phase') || 'checking',
      outcome: 'in-progress',
      installKind: 'unknown',
      startedAt: at,
      updatedAt: at,
      downloadAttempt: safeGet(src, 'downloadAttempt'),
      bytesDownloaded: safeGet(src, 'bytesDownloaded'),
      bytesTotal: safeGet(src, 'bytesTotal'),
      percent: safeGet(src, 'percent'),
      installerSize: safeGet(src, 'installerSize'),
      sha512Fingerprint: sha512Fingerprint(safeGet(src, 'sha512')),
      signatureOk: safeGet(src, 'signatureOk'),
      deltaAvailable: safeGet(src, 'deltaAvailable'),
      resumeAvailable: safeGet(src, 'resumeAvailable'),
      fallbackFull: safeGet(src, 'fallbackFull'),
      events: [],
    });
    attempts.push(attempt);
    record(attemptId, {
      phase: attempt.phase,
      detail: safeGet(src, 'detail') || 'Попытка обновления начата.',
      eventKey: 'start',
    });
    return clone(find(attemptId));
  }
  function ensure(input) {
    const src = input && typeof input === 'object' ? input : {};
    const toVersion = cleanVersion(safeGet(src, 'toVersion'));
    const lastZFG = attempts[attempts.length - 1];
    if (
      toVersion &&
      lastZFG &&
      lastZFG.outcome === 'failed' &&
      lastZFG.errorCode === 'downgrade-blocked' &&
      lastZFG.toVersion === toVersion &&
      lastZFG.fromVersion === cleanVersion(safeGet(src, 'fromVersion'))
    )
      return clone(lastZFG); // ПDH1646D16-ZFG03 повторное понижение не плодит попытки
    // П26DZ-TR02: смена целевой версии честно закрывает прежние
    // in-progress попытки другой версии, а не бросает их сиротами.
    // П28LW28-LZ06: ждущая первый запуск не хоронится сменой версии/idle — маркер ещё классифицируется.
    // biome-ignore format: компактно (лимит строк модуля)
    const awaiting = (a) => ['installer-launched', 'app-quit', 'installer-result', 'first-launch', 'integrity'].includes(a.phase);
    if (toVersion) {
      // biome-ignore format: компактно (лимит строк модуля)
      for (const orphan of attempts.filter((attempt) => attempt.outcome === 'in-progress' && attempt.toVersion !== toVersion && !awaiting(attempt))) {
        record(orphan.attemptId, {
          phase: 'unknown',
          errorCode: 'version-changed',
          detail:
            'Целевая версия обновления сменилась на ' +
            toVersion +
            ' — прежняя попытка честно закрыта, её итог не доказан.',
        });
      }
    }
    const active = attempts
      .slice()
      .reverse()
      .find(
        (attempt) =>
          attempt.outcome === 'in-progress' && (!toVersion || attempt.toVersion === toVersion),
      );
    if (active) {
      // AT07a-230: TTL по неактивности. Скачивание с повторами — до ~45 мин плюс установка; попытка без событий дольше 2 часов — брошенная (приложение закрывали/сутки прошли), повтор
      // через сутки не продолжает её с врущими startedAt/duration, а честно закрывает unknown и начинает новую.
      const idleMs = rawNow() - Math.max(active.startedAt, active.updatedAt || 0);
      // ZDE05: метка из будущего (откат часов) — не свежесть: попытка
      // не продлевается бессрочно, а честно закрывается как брошенная.
      // Малый рассинхрон (до 5 мин) попытку не рвёт.
      const clockRollback = idleMs < -5 * 60 * 1000;
      if ((idleMs > 2 * 60 * 60 * 1000 || clockRollback) && awaiting(active)) return start(src); // П28LW28-LZ06 старая ждёт классификацию, новая проверка — своя попытка
      if (idleMs > 2 * 60 * 60 * 1000 || clockRollback) {
        record(active.attemptId, {
          phase: 'unknown',
          errorCode: clockRollback ? 'attempt-clock-rollback' : 'attempt-stale',
          detail: clockRollback
            ? 'Системные часы откатились назад относительно попытки обновления — её итог не доказан, начата новая попытка.'
            : 'Попытка брошена без событий дольше 2 часов — итог не доказан, начата новая попытка.',
        });
        return start(src);
      }
      record(
        active.attemptId,
        Object.assign({}, src, { phase: safeGet(src, 'phase') || active.phase }),
      );
      return clone(find(active.attemptId));
    }
    return start(src);
  }
  function record(attemptId, eventInput, fromClassify) {
    const attempt = find(attemptId);
    if (!attempt) return null;
    // AT06-230: терминальная попытка неизменяема. Поздний progress/ error от тайм-аутнувшей загрузки не воскрешает failed в downloading при outcome=failed. Единственное исключение —
    // classifyFirstLaunch (доказательства первого запуска/marker).
    if (
      !fromClassify &&
      ['completed', 'failed', 'cancelled', 'partial'].includes(attempt.outcome)
    ) {
      return clone(attempt);
    }
    const src = eventInput && typeof eventInput === 'object' ? eventInput : {};
    let phase = cleanToken(safeGet(src, 'phase'), PHASES, attempt.phase);
    // CH03-230: фазы нетерминальной попытки монотонны: повторное «Обновить» после запуска установщика не откатывает app-quit в checking. Регресс зажимается в текущую фазу (деталь
    // события сохраняется), терминальные фазы и unknown — исключение, classifyFirstLaunch (fromClassify) судит по доказательствам.
    const PHASE_RANK = {
      checking: 0,
      downloading: 1,
      verifying: 2,
      'installer-launched': 3,
      'app-quit': 4,
      'installer-result': 5,
      'first-launch': 6,
      integrity: 7,
    };
    if (
      !fromClassify &&
      PHASE_RANK[phase] != null &&
      PHASE_RANK[attempt.phase] != null &&
      PHASE_RANK[phase] < PHASE_RANK[attempt.phase]
    ) {
      phase = attempt.phase;
    }
    const eventKey = cleanCode(safeGet(src, 'eventKey'));
    // П25DC-RH04: повторный eventKey — дубль, только если запись не несёт
    // нового доказательства (целостность/деталь/ошибка/запуск/подпись):
    // ключ целостности не включает все её поля, вторая проверка с
    // манифестом чужой версии не теряется молча.
    if (eventKey && attempt.events.some((event) => event.eventKey === eventKey)) {
      const inIntegrity = normalizeIntegrity(safeGet(src, 'integrity'));
      const inDetail0 = cleanText(safeGet(src, 'detail'));
      const sameEvent = [...attempt.events]
        .reverse()
        .find(
          (event) => event.eventKey === eventKey,
        ); /* DH0026D17-ZKZ04 последнее событие ключа: повтор той же фазы — дубль, смена — доказательство */
      const newEvidence =
        (sameEvent &&
          phase !== sameEvent.phase) /* DH0026D17-ZKZ04 смена фазы — новое доказательство */ ||
        phase !== attempt.phase ||
        (inIntegrity &&
          JSON.stringify(inIntegrity) !== JSON.stringify(attempt.integrity || null)) ||
        (inDetail0 && sameEvent && inDetail0 !== sameEvent.detail) ||
        (cleanCode(safeGet(src, 'errorCode')) &&
          cleanCode(safeGet(src, 'errorCode')) !== attempt.errorCode) ||
        (cleanToken(
          safeGet(src, 'launchMethod'),
          ['spawn', 'powershell', 'openPath', 'manual', 'browser'],
          null,
        ) &&
          cleanToken(
            safeGet(src, 'launchMethod'),
            ['spawn', 'powershell', 'openPath', 'manual', 'browser'],
            null,
          ) !== attempt.launchMethod) ||
        (cleanBool(safeGet(src, 'signatureOk')) != null &&
          cleanBool(safeGet(src, 'signatureOk')) !== attempt.signatureOk);
      if (!newEvidence) return clone(attempt);
    }
    let percent = cleanPercent(safeGet(src, 'percent'));
    let bytesDownloaded = cleanCount(safeGet(src, 'bytesDownloaded'));
    const bytesTotal = cleanCount(safeGet(src, 'bytesTotal'));
    // П25CL-PP05: скачано не больше всего (пара с учётом уже записанного total).
    const effTotal = bytesTotal != null ? bytesTotal : attempt.bytesTotal;
    if (bytesDownloaded != null && effTotal != null && bytesDownloaded > effTotal)
      bytesDownloaded = effTotal;
    // П25DC-RH02: живая запись — процент согласован с байтами сразу, как
    // при чтении (normalizeAttempt): 1/1000 не 100%, 0/0 не 100%, процент
    // не меняется от перезапуска.
    const effDownloaded = bytesDownloaded != null ? bytesDownloaded : attempt.bytesDownloaded;
    if (effTotal != null && effTotal > 0 && effDownloaded != null)
      percent = cleanPercent((100 * Math.min(effDownloaded, effTotal)) / effTotal);
    else if (effTotal === 0) percent = null;
    const lastEvent = attempt.events[attempt.events.length - 1];
    // П25CS-QG07: смена способа запуска/подписи/детали — не дубль
    // прогресса: журнал не врёт spawn вместо openPath fallback.
    const inLaunch = cleanToken(
      safeGet(src, 'launchMethod'),
      ['spawn', 'powershell', 'openPath', 'manual', 'browser'],
      null,
    );
    const inSig = cleanBool(safeGet(src, 'signatureOk'));
    const inDetail = cleanText(safeGet(src, 'detail'));
    // П27HL-YI11: дубль прогресса — только если запись не несёт нового
    // доказательства классом: смена попытки загрузки, режима,
    // fallback, канала, целостности, размера/отпечатка установщика и
    // флагов доступности — не дубль, журнал её фиксирует.
    const inMode = cleanToken(safeGet(src, 'mode'), MODES, null);
    const inAttemptNo = cleanCount(safeGet(src, 'downloadAttempt'));
    const inFallbackFull = cleanBool(safeGet(src, 'fallbackFull'));
    const inFallbackReason =
      safeGet(src, 'fallbackReason') != null ? cleanText(safeGet(src, 'fallbackReason')) : null;
    const inChannel = cleanToken(safeGet(src, 'channel'), ['stable', 'beta', 'latest'], null);
    const inIntegrity = normalizeIntegrity(safeGet(src, 'integrity'));
    const inInstallerSize = cleanCount(safeGet(src, 'installerSize'));
    const inFingerprint = sha512Fingerprint(safeGet(src, 'sha512'));
    const inDelta = cleanBool(safeGet(src, 'deltaAvailable'));
    const inResume = cleanBool(safeGet(src, 'resumeAvailable'));
    const inErrorMessage =
      safeGet(src, 'errorMessage') != null ? cleanText(safeGet(src, 'errorMessage')) : null;
    if (
      !eventKey &&
      lastEvent &&
      lastEvent.phase === phase &&
      lastEvent.percent === percent &&
      lastEvent.bytesDownloaded === bytesDownloaded &&
      lastEvent.bytesTotal === bytesTotal &&
      lastEvent.errorCode === cleanCode(safeGet(src, 'errorCode')) &&
      (inLaunch == null || inLaunch === attempt.launchMethod) &&
      (inSig == null || inSig === attempt.signatureOk) &&
      (!inDetail || inDetail === lastEvent.detail) &&
      (inMode == null || inMode === attempt.mode) &&
      (inAttemptNo == null || inAttemptNo === attempt.downloadAttempt) &&
      (inFallbackFull == null || inFallbackFull === attempt.fallbackFull) &&
      (inFallbackReason == null || inFallbackReason === attempt.fallbackReason) &&
      (inChannel == null || inChannel === attempt.channel) &&
      (!inIntegrity || JSON.stringify(inIntegrity) === JSON.stringify(attempt.integrity || null)) &&
      (inInstallerSize == null || inInstallerSize === attempt.installerSize) &&
      (!inFingerprint || inFingerprint === attempt.sha512Fingerprint) &&
      (inDelta == null || inDelta === attempt.deltaAvailable) &&
      (inResume == null || inResume === attempt.resumeAvailable) &&
      (inErrorMessage == null || inErrorMessage === attempt.errorMessage)
    ) {
      return clone(attempt);
    }
    const at = effectiveNow(attempt);
    attempt.phase = phase;
    attempt.updatedAt = at;
    attempt.durationMs = Math.max(0, at - attempt.startedAt);
    const mode = cleanToken(safeGet(src, 'mode'), MODES, null);
    if (mode) attempt.mode = mode;
    const toVersion = cleanVersion(safeGet(src, 'toVersion'));
    // П27FF-VX04: чужая целевая версия попытку на месте не переписывает
    // (смена версии — ensure с закрытием прежней); ставится только
    // отсутствующая версия.
    if (toVersion && !attempt.toVersion) attempt.toVersion = toVersion;
    const channel = cleanToken(safeGet(src, 'channel'), ['stable', 'beta', 'latest'], null);
    if (channel) attempt.channel = channel;
    if (cleanCount(safeGet(src, 'downloadAttempt')) != null) {
      attempt.downloadAttempt = cleanCount(safeGet(src, 'downloadAttempt'));
    }
    if (bytesDownloaded != null) attempt.bytesDownloaded = bytesDownloaded;
    if (bytesTotal != null) attempt.bytesTotal = bytesTotal;
    if (
      attempt.bytesDownloaded != null &&
      attempt.bytesTotal != null &&
      attempt.bytesDownloaded > attempt.bytesTotal
    )
      attempt.bytesDownloaded = attempt.bytesTotal; // П25CL-PP05
    if (percent != null) attempt.percent = percent;
    if (phase !== 'downloading' && phase !== 'verifying') attempt.percent = null;
    if (safeGet(src, 'fallbackReason') != null) {
      attempt.fallbackReason = cleanText(safeGet(src, 'fallbackReason'));
    }
    if (cleanCount(safeGet(src, 'installerSize')) != null) {
      attempt.installerSize = cleanCount(safeGet(src, 'installerSize'));
    }
    const fingerprint = sha512Fingerprint(safeGet(src, 'sha512'));
    if (fingerprint) attempt.sha512Fingerprint = fingerprint;
    const launchMethod = cleanToken(
      safeGet(src, 'launchMethod'),
      ['spawn', 'powershell', 'openPath', 'manual', 'browser'],
      null,
    );
    if (launchMethod) attempt.launchMethod = launchMethod;
    for (const field of ['signatureOk', 'deltaAvailable', 'resumeAvailable', 'fallbackFull']) {
      const value = cleanBool(safeGet(src, field));
      if (value != null) attempt[field] = value;
    }
    const marker = parseInstallerMarker(safeGet(src, 'marker'), {
      attemptId: attempt.attemptId,
      toVersion: attempt.toVersion,
    });
    if (marker) {
      attempt.installerPhase = marker.phase;
      attempt.installerExitCode = marker.exitCode;
    }
    const integrity = normalizeIntegrity(safeGet(src, 'integrity'));
    if (integrity) attempt.integrity = integrity;
    const errorCode = cleanCode(safeGet(src, 'errorCode'));
    if (errorCode) attempt.errorCode = errorCode;
    if (safeGet(src, 'errorMessage') != null) {
      attempt.errorMessage = cleanText(safeGet(src, 'errorMessage'));
    }
    // П24BM-NM03: прямая запись completed без маркера установщика и целой
    // целостности итог не закрывает — честно unknown, не полная успешная.
    if (
      phase === 'completed' &&
      !(
        attempt.installerPhase === 'completed' &&
        attempt.installerExitCode === 0 &&
        attempt.fromVersion &&
        attempt.toVersion /* DH1144D16-ZBX01/02 */ &&
        attempt.integrity &&
        (attempt.integrity.ok === true || integrityExtraOnly(attempt.integrity)) && // П25CW-QS05
        // П27HL-YI09: живая запись не слабее чтения (normalizeAttempt):
        // счётчики — явные нули, issueCount не > 0, подпись не false,
        // failed/cancelled в шкале событий completed не уживаются.
        // До перезапуска журнал не врёт полной успешной установкой.
        attempt.integrity.badCount === 0 &&
        attempt.integrity.missingCount === 0 &&
        !(attempt.integrity.issueCount > 0) &&
        attempt.signatureOk === true /* DH1144D16-ZBX03: недоказанная подпись не completed */ &&
        !attempt.events.some(
          (e) => e.phase === 'failed' || e.phase === 'cancelled' || e.phase === 'partial',
        ) && // ПDH1226D16-ZCN02
        attempt.integrity.manifestMissing === false && // ПDH1226D16-ZCN01
        !attempt.integrity.versionMismatch
      )
    ) {
      phase = 'unknown';
    }
    // П28LW28-LZ01: живая запись не сильнее перезагрузки — понижение partial сразу, как normalizeAttempt.
    if (phase === 'completed') {
      // biome-ignore format: компактно (лимит строк модуля)
      const probe = normalizeAttempt({ ...attempt, phase: 'completed', outcome: 'completed', installKind: 'full', errorCode: null, errorMessage: '' });
      if (probe && probe.outcome !== 'completed') phase = probe.outcome;
    }
    // П25CN-PX03: доказанный completed (маркер+целостность выше)
    // снимает липкий errorCode ранней фазы — итог стабилен после
    // перезагрузки, normalizeAttempt не понижает его до partial.
    if (phase === 'completed') {
      attempt.errorCode = null;
      attempt.errorMessage = '';
    }
    if (
      phase === 'failed' ||
      phase === 'cancelled' ||
      phase === 'partial' ||
      phase === 'completed'
    ) {
      attempt.outcome = phase;
      attempt.finishedAt = at;
      attempt.installKind =
        phase === 'completed' ? 'full' : phase === 'partial' ? 'partial' : 'not-installed';
    } else if (phase === 'unknown') {
      attempt.outcome = 'unknown';
      attempt.finishedAt = null;
      attempt.installKind = 'unknown';
    } else if (attempt.outcome === 'unknown') {
      attempt.outcome = 'in-progress';
    }
    attempt.phase =
      phase; /* DH1429D16-ZED02 живая фаза согласована с пониженным итогом и событием, не только после перезагрузки */
    const repair = repairFor(attempt.outcome, attempt.errorCode);
    attempt.repairAction = repair.action;
    attempt.repairText = repair.text;
    attempt.events.push({
      at,
      phase,
      eventKey,
      detail: cleanText(safeGet(src, 'detail')),
      percent: phase === 'downloading' || phase === 'verifying' ? percent : null, // П25CN-PX06
      bytesDownloaded,
      bytesTotal,
      downloadAttempt: cleanCount(safeGet(src, 'downloadAttempt')),
      errorCode,
    });
    save();
    return clone(attempt);
  }
  function classifyFirstLaunch(attemptId, evidenceInput) {
    const attempt = find(attemptId);
    if (!attempt) return null;
    const evidence = evidenceInput && typeof evidenceInput === 'object' ? evidenceInput : {};
    const currentVersion = cleanVersion(safeGet(evidence, 'currentVersion'));
    const marker = parseInstallerMarker(safeGet(evidence, 'marker'), {
      attemptId: attempt.attemptId,
      toVersion: attempt.toVersion,
    });
    const integrity = normalizeIntegrity(safeGet(evidence, 'integrity'));
    record(
      attemptId,
      {
        phase: 'first-launch',
        detail: 'Первый запуск после попытки: версия ' + (currentVersion || 'не доказана') + '.',
        marker,
        integrity,
        eventKey:
          'first-launch-' +
          (currentVersion || 'unknown') +
          '-' +
          (marker ? marker.phase : 'no-marker'),
      },
      true,
    );
    if (integrity) {
      record(
        attemptId,
        {
          phase: 'integrity',
          detail:
            integrity.ok === true
              ? 'Целостность файлов подтверждена.'
              : integrityExtraOnly(integrity)
                ? 'Файлы приложения целы; в папке установки есть лишние файлы: ' +
                  integrity.extraCount +
                  (integrity.extraNames.length
                    ? ' (' + integrity.extraNames.join(', ') + ')'
                    : '') +
                  '.' // П25CW-QS05
                : 'Целостность файлов не подтверждена.',
          integrity,
          eventKey:
            'integrity-' +
            String(integrity.ok) +
            '-' +
            String(integrity.badCount) +
            '-' +
            String(integrity.missingCount) +
            '-' +
            String(integrity.extraCount) +
            '-' +
            String(integrity.issueCount || 0) +
            '-' +
            String(integrity.versionMismatch || '') +
            '-' +
            String(integrity.manifestMissing === true), // П25CW-QS05 + П25DC-RH04: все поля доказательства в ключе
        },
        true,
      );
    }
    let phase = 'unknown';
    let errorCode = null;
    let detail = 'Доказательств полной установки недостаточно.';
    // П24BM-NM09: build-метаданные (+build) — та же версия по semver.
    const sameVersion =
      currentVersion &&
      attempt.toVersion &&
      currentVersion.split('+')[0] === attempt.toVersion.split('+')[0];
    // П28LW28-LZ01: понижение — не полная успешная; проба та же, что судит запись после перезагрузки.
    // biome-ignore format: компактно (лимит строк модуля)
    const downgradeProbe = normalizeAttempt({ ...attempt, signatureOk: true, phase: 'completed', outcome: 'completed', installKind: 'full', installerPhase: 'completed', installerExitCode: 0, integrity: { ok: true, badCount: 0, missingCount: 0, extraCount: 0, issueCount: 0, manifestMissing: false }, errorCode: null, errorMessage: '', events: [] }); // ПDH1226D16-ZCN01 проба с полным доказательством
    const isDowngrade = !!(downgradeProbe && downgradeProbe.outcome === 'partial');
    if (sameVersion) {
      // П27FF-VX03: неизвестные счётчики (null) — не ноль: completed
      // требует явных badCount===0 и missingCount===0.
      const bad = integrity ? integrity.badCount : null;
      const missing = integrity ? integrity.missingCount : null;
      // П25CW-QS05: extra-only — предупреждение, не partial и не
      // ложное «повреждена или отсутствует» при bad=0/missing=0.
      const extraOnly = integrityExtraOnly(integrity);
      const okFalseNoDamage =
        integrity &&
        integrity.ok === false &&
        !extraOnly &&
        bad === 0 &&
        missing === 0 &&
        !integrity.versionMismatch &&
        integrity.manifestMissing !== true;
      if (
        integrity &&
        (bad > 0 ||
          missing > 0 ||
          integrity.versionMismatch ||
          integrity.manifestMissing === true ||
          (integrity.ok === false && !extraOnly && !okFalseNoDamage) ||
          integrity.issueCount > 0) // П27FF-VX02: issueCount>0 при любом ok — не completed
      ) {
        phase = 'partial';
        errorCode = 'integrity-partial';
        detail =
          bad > 0 || missing > 0
            ? 'Целевая версия запустилась, но часть файлов повреждена или отсутствует.'
            : 'Целевая версия запустилась, но целостность файлов не подтверждена (манифест или его подпись).';
      } else if (okFalseNoDamage) {
        // Причина ok=false не названа (старый recorder без extraCount):
        // честный unknown, а не выдуманное повреждение.
        detail =
          'Целевая версия запустилась; повреждённых или отсутствующих файлов нет, но причина неподтверждённой целостности не названа — полная установка не доказана.';
      } else if (
        marker &&
        (marker.phase === 'failed' ||
          marker.phase === 'cancelled' ||
          // П24BK-NH03: маркер не дошёл до completed (installer-started/ staging-ready/swapped) — partial, как normalizeAttempt, а не completed при целой целостности.
          marker.phase !== 'completed' ||
          (marker.exitCode != null && marker.exitCode !== 0))
      ) {
        // DH1639-KS04: установщик сообщил об ошибке — целевая версия при
        // хорошей целостности не completed, а partial: флаг неудачи не стираем.
        phase = 'partial';
        errorCode = 'installer-failed-target-running';
        detail =
          'Целевая версия запустилась, но установщик сообщил об ошибке — установка частичная, проверьте файлы.';
      } else if (
        marker &&
        marker.phase === 'completed' &&
        marker.exitCode === 0 &&
        (isDowngrade ||
          (attempt.fromVersion &&
            attempt.signatureOk ===
              true)) /* DH1144D16-ZBX01/02/03: понижение — partial и без доказанной подписи */ &&
        integrity &&
        (integrity.ok === true || extraOnly) &&
        bad === 0 &&
        missing === 0 &&
        !(integrity.issueCount > 0) && // П27FF-VX02
        !integrity.versionMismatch &&
        integrity.manifestMissing === false // ПDH1226D16-ZCN01
      ) {
        // П24BM-NM03: полная успешная — маркер completed, целевая версия
        // и целая целостность вместе; без маркера итог не доказан.
        phase = isDowngrade ? 'partial' : 'completed'; // П28LW28-LZ01
        if (isDowngrade) errorCode = 'downgrade-installed';
        detail = isDowngrade
          ? 'Запустилась версия ниже прежней: понижение установлено, но полной успешной установкой обновления не считается.'
          : extraOnly
            ? 'Целевая версия запустилась, маркер установщика подтверждён, файлы приложения целы. Предупреждение: в папке установки есть лишние файлы (' +
              integrity.extraCount +
              (integrity.extraNames.length ? ': ' + integrity.extraNames.join(', ') : '') +
              ').'
            : 'Целевая версия запустилась, маркер установщика и целостность файлов подтверждены.';
      } else if (!marker && integrity && (integrity.ok === true || extraOnly)) {
        detail =
          'Целевая версия запустилась и целостность цела, но маркера установщика нет — полная установка не доказана.';
      }
    } else if (marker && marker.phase === 'cancelled') {
      phase = 'cancelled';
      errorCode = 'installer-cancelled';
      detail = 'Установщик сообщил об отмене, целевая версия не запустилась.';
    } else if (
      marker &&
      (marker.phase === 'failed' || (marker.exitCode != null && marker.exitCode !== 0))
    ) {
      phase = 'failed';
      errorCode = 'installer-failed';
      detail = 'Установщик сообщил об ошибке, целевая версия не запустилась.';
    } else if (
      marker &&
      marker.phase === 'completed' &&
      marker.exitCode === 0 &&
      !isDowngrade &&
      currentVersion &&
      attempt.toVersion &&
      (() => {
        const probeYD = normalizeAttempt({
          ...attempt,
          fromVersion: attempt.toVersion,
          toVersion: currentVersion,
          signatureOk: true,
          phase: 'completed',
          outcome: 'completed',
          installKind: 'full',
          installerPhase: 'completed',
          installerExitCode: 0,
          integrity: {
            ok: true,
            badCount: 0,
            missingCount: 0,
            extraCount: 0,
            issueCount: 0,
            manifestMissing: false,
          },
          errorCode: null,
          errorMessage: '',
          events: [],
        });
        return probeYD /* ПDH1226D16-ZCN01 */ && probeYD.outcome === 'completed';
      })()
    ) {
      // ПDH0759D16-YD05 запустилась версия новее целевой; DH1144D16-ZBX01 exitCode только 0
      if (
        attempt.fromVersion &&
        attempt.signatureOk === true &&
        integrity &&
        (integrity.ok === true || integrityExtraOnly(integrity)) &&
        integrity.badCount === 0 &&
        integrity.missingCount === 0 &&
        !(integrity.issueCount > 0) &&
        !integrity.versionMismatch &&
        integrity.manifestMissing === false
      ) {
        /* DH1144D16-ZBX02/03 + ПDH1226D16-ZCN01 */
        phase = 'completed';
        detail =
          'Цель перекрыта более новой версией: запустилась ' +
          currentVersion +
          ' вместо целевой ' +
          attempt.toVersion +
          ', маркер установщика и целостность подтверждены.'; // ПDH0759D16-YD05 superseded/completed, не failed
      } else {
        phase = 'unknown';
        detail =
          'Запустилась версия новее целевой, но целостность не подтверждена — полная установка не доказана.'; // ПDH0759D16-YD05
      }
    } else if (marker && marker.phase === 'completed' && marker.exitCode == null) {
      phase = 'unknown'; /* DH1144D16-ZBX01: completed без exitCode — не доказано и не провал */
      detail = 'Маркер установщика без кода завершения: полная установка не доказана.';
    } else if (marker && marker.phase === 'completed') {
      phase = 'failed';
      errorCode = 'installer-result-mismatch';
      detail = 'Установщик сообщил об успехе, но запустилась не целевая версия.';
    } else if (marker && marker.phase === 'swapped') {
      // П28KA28-KL03: swap был, но запустилась не целевая версия —
      // установка прервана после подмены файлов, исход partial, а не
      // unknown без финиша: ремонт/повтор по журналу предлагается.
      phase = 'partial';
      errorCode = 'installer-interrupted';
      detail =
        'Установка прервана после подмены файлов, целевая версия не запустилась — проверьте файлы и повторите обновление.';
    } else if (
      marker &&
      (marker.phase === 'installer-started' || marker.phase === 'staging-ready')
    ) {
      // П28KA28-KL03: установщик убит/питание пропало до swap,
      // запустилась старая версия — доказательства «целевая версия
      // не встала» полные, попытка закрывается как failed.
      phase = 'failed';
      errorCode = 'installer-interrupted';
      detail = 'Установка прервана до завершения, целевая версия не запустилась.';
    }
    // П25BY-OA02: ранняя классификация запуска (marker/версия, integrity
    // ещё не посчитана) при целевой версии — не финальный unknown:
    // попытка остаётся в ожидании полной проверки целостности, иначе
    // поздний classify её уже не выбирал и completed был недостижим.
    if (phase === 'unknown' && !integrity && sameVersion) {
      phase = 'first-launch';
      errorCode = null;
      detail =
        'Целевая версия запустилась; полная установка будет доказана после проверки целостности файлов.';
    }
    return record(
      attemptId,
      {
        phase,
        detail,
        marker,
        integrity,
        errorCode,
        errorMessage: phase === 'completed' || phase === 'first-launch' ? '' : detail,
        eventKey: 'classify-' + phase + '-' + (currentVersion || 'unknown'),
      },
      true,
    );
  }
  function lastAttempt() {
    return attempts.length ? clone(attempts[attempts.length - 1]) : null;
  }
  function diagnosticsState(extrasInput) {
    const extras = extrasInput && typeof extrasInput === 'object' ? extrasInput : {};
    const last = lastAttempt();
    const flag = (field) => {
      if (last && last[field] != null) return last[field];
      return cleanBool(safeGet(extras, field));
    };
    return {
      version: cleanVersion(safeGet(extras, 'version')),
      channel: cleanToken(safeGet(extras, 'channel'), ['stable', 'beta', 'latest'], null), // П28LW28-LZ03 мусорный канал не stable
      availableVersion: cleanVersion(safeGet(extras, 'availableVersion')),
      signatureOk: flag('signatureOk'),
      deltaAvailable: flag('deltaAvailable'),
      resumeAvailable: flag('resumeAvailable'),
      fallbackFull: flag('fallbackFull'),
      // П25DE-RM08: дата строкой ISO или null, объект из битого store не едет.
      lastCheckAt: (() => {
        const v = safeGet(extras, 'lastCheckAt');
        // П28LW28-LZ05: несуществующий день (2026-02-31) не перекатывается в другой — null, как KD25.
        // biome-ignore format: компактно (лимит строк модуля)
        const cal = typeof v === 'string' ? /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/.exec(v.trim()) : null;
        // biome-ignore format: компактно (лимит строк модуля)
        const calBad = cal && (() => { const pr = new Date(Date.UTC(+cal[1], +cal[2] - 1, +cal[3])); return pr.getUTCFullYear() !== +cal[1] || pr.getUTCMonth() !== +cal[2] - 1 || pr.getUTCDate() !== +cal[3]; })();
        const t =
          typeof v === 'number' && Number.isFinite(v) && v > 0
            ? v
            : typeof v === 'string' && v.trim() && !calBad
              ? Date.parse(v)
              : NaN;
        // П26DZ-TR05: дата из будущего сверх допуска 5 минут — не факт.
        return Number.isFinite(t) && t > 0 && t <= rawNow() + 5 * 60 * 1000
          ? new Date(t).toISOString()
          : null;
      })(),
      lastMessage: cleanText(safeGet(extras, 'lastMessage')) || summaryText(last),
      installFailed:
        safeGet(extras, 'installFailed') === true ||
        !!(last && (last.outcome === 'failed' || last.outcome === 'partial')),
      lastAttempt: publicAttempt(last, false),
      journalLoadError: loadError,
      journalSaveError: saveError,
    };
  }
  return {
    start,
    ensure,
    record,
    classifyFirstLaunch,
    attempts: () => clone(attempts),
    lastAttempt,
    activeAttempt: () => {
      const active = attempts
        .slice()
        .reverse()
        .find((attempt) => attempt.outcome === 'in-progress');
      return active ? clone(active) : null;
    },
    diagnosticsState,
    reportAttempt: () => publicAttempt(lastAttempt(), true),
    viewModel: () => viewModel(lastAttempt()),
    loadError: () => loadError,
    saveError: () => saveError,
  };
}

module.exports = Object.freeze({ createJournal }); // DH0206D17-ZLY07
