// Blitz Stats 2.2.8, П7 А12: watcher папки реплеев (п.135/142/147); имя/настройки — watch-core.
const {
  safeReplayName,
  A12_DEFAULTS,
  POPUP_PRESETS,
  normalizeA12Settings,
  popupPresetById,
  selectInitialScanCandidates,
  applyInitialScanPick,
  createWatchLog,
} = require('./section-a12-watch-core.js');
// Очередь, стабильность, retry, начальный скан; stop() гасит таймеры. ПСКАЛ4-230: seenSig в реестре.
const seenRegistry = new Map(); // dir -> Map(имя -> size:mtime)
const MAX_INITIAL_SCAN = 600; // лента хранит 600 — старые реплеи сверх окна не импортируем
const MAX_DELIVER_BATCH = 100;
const MAX_SEEN_ENTRIES = 10000,
  MAX_SEEN_DIRS = 10; // П23U-BG03: кап папок LRU, суммарно <=100000
const SEEN_NO_SIG = 'delivered-no-sig'; // GR13-230
const seenKey = (name) => String(name).toLowerCase(); // GR08-230: Windows-имена без регистра
const afterAttemptsZU = (n) =>
  n % 10 === 1 && n % 100 !== 11 ? 'попытки' : 'попыток'; /* DH0906D16-ZU05 после 1/21 попытки */
const afterChecksZU = (n) =>
  n % 10 === 1 && n % 100 !== 11 ? 'замера' : 'замеров'; /* DH0906D16-ZU05 после 1/21 замера */
function createReplayWatcher(deps) {
  const d = deps || {};
  const fs = d.fs;
  const rawLog = typeof d.log === 'function' ? d.log : () => {};
  const { scrubLine, errText, log } = createWatchLog(rawLog);
  // ПРЕП-СКОРОСТЬ230: реакция ~0,95 с; полуфайл не парсится (2 замера size:mtime), ZIP — в retry.
  const debounceMs = d.debounceMs == null ? 400 : d.debounceMs;
  const stableMs = d.stableMs == null ? 250 : d.stableMs;
  const retryBaseMs = d.retryMs == null ? 5000 : d.retryMs;
  const maxAttempts = d.maxAttempts == null ? 5 : d.maxAttempts;
  // FZ20-230: битые параметры таймеров — watcher честно не стартует.
  const timerOk = (v, min) =>
    typeof v === 'number' && Number.isFinite(v) && v >= min && v <= 3600000;
  const invalidTimerConfig =
    !timerOk(debounceMs, 0) ||
    !timerOk(stableMs, 0) ||
    !timerOk(retryBaseMs, 1) ||
    !(Number.isInteger(maxAttempts) && maxAttempts >= 1 && maxAttempts <= 100) ||
    (d.batchMs != null && !timerOk(d.batchMs, 0));
  let watcher = null;
  let desiredDir = '';
  let lastDir = ''; // GR12-230: папка прошлого старта (stop стирает desiredDir)
  let retryTimer = null;
  let retryDelay = retryBaseMs;
  const fileTimers = new Map(); // имя -> таймер дебаунса/стабильности/retry
  const attempts = new Map(); // имя -> число неудачных доставок
  let seenSig = new Map(); // имя -> size:mtime уже доставленного (скан не дублирует)
  const failedFiles = new Map(); // имя -> причина (честный статус, бой не теряется молча)
  const stableChecks = new Map(); // AO50: счётчик нестабильных замеров по файлу
  // ПAJ-CQ04: капы записей (статус показывает последние 100 failed).
  const noteFailed = (name, reason) => {
    while (!failedFiles.has(name) && failedFiles.size >= 500)
      failedFiles.delete(failedFiles.keys().next().value);
    failedFiles.delete(name);
    failedFiles.set(name, reason);
  };
  const bumpAttempts = (name) => {
    const n = (attempts.get(name) || 0) + 1;
    while (!attempts.has(name) && attempts.size >= 500)
      attempts.delete(attempts.keys().next().value);
    attempts.delete(name);
    attempts.set(name, n);
    return n;
  };
  const readyQueue = new Set(); // созревшие файлы — батчами в onFiles
  const pendingLower = new Map(); /* DH0546D16-VZ03: индекс lower, дедуп регистра O(1) */
  function refreshPendingIndex(name) {
    const lower = name.toLowerCase();
    if (fileTimers.has(name) || readyQueue.has(name)) {
      let set = pendingLower.get(lower);
      if (!set) {
        set = new Set();
        pendingLower.set(lower, set);
      }
      set.add(name);
    } else {
      const set = pendingLower.get(lower);
      if (set) {
        set.delete(name);
        if (!set.size) pendingLower.delete(lower);
      }
    }
  }
  let flushTimer = null;
  let delivering = false;
  let deliveringCount = 0; // ПCY14-230
  let generation = 0; // CP35 stop/start не блокируется старой доставкой
  let persistSeenTimer = null;
  let persistSeenDirty = null; /* DH0546D16-VZ04: {dir, map} грязного реестра seen */
  function flushPersistSeen() {
    if (persistSeenTimer) clearTimeout(persistSeenTimer);
    persistSeenTimer = null;
    const dirty = persistSeenDirty;
    persistSeenDirty = null;
    if (!dirty) return;
    while (dirty.map.size > MAX_SEEN_ENTRIES) {
      dirty.map.delete(dirty.map.keys().next().value);
    }
    if (d.seenStore && typeof d.seenStore.save === 'function' && dirty.dir) {
      try {
        d.seenStore.save(dirty.dir, Object.fromEntries(dirty.map));
      } catch (e) {
        log('[replay-watch] seenStore save: ' + errText(e));
      }
    }
  }
  function persistSeen(immediate) {
    while (seenSig.size > MAX_SEEN_ENTRIES) {
      seenSig.delete(seenSig.keys().next().value);
    }
    if (!desiredDir) return;
    if (persistSeenDirty && persistSeenDirty.dir !== desiredDir) flushPersistSeen();
    persistSeenDirty = { dir: desiredDir, map: seenSig };
    /* DH0546D16-VZ04: границы пачки (скан/доставка) пишут сразу, усыновление — слито */
    if (immediate) {
      flushPersistSeen();
      return;
    }
    if (persistSeenTimer) return;
    persistSeenTimer = setTimeout(() => {
      persistSeenTimer = null;
      flushPersistSeen();
    }, 250);
    if (persistSeenTimer.unref) persistSeenTimer.unref();
  }
  function loadSeen(dir) {
    let map = seenRegistry.get(dir);
    if (map)
      seenRegistry.delete(dir); // П23U-BG03: LRU, текущая — самая свежая
    else map = new Map();
    seenRegistry.set(dir, map);
    while (seenRegistry.size > MAX_SEEN_DIRS) seenRegistry.delete(seenRegistry.keys().next().value);
    if (d.seenStore && typeof d.seenStore.load === 'function') {
      try {
        const saved = d.seenStore.load(dir);
        if (saved && typeof saved === 'object') {
          // C-230: кап загрузки, sig только size:mtime/no-sig, имя<=255.
          let loaded = 0;
          for (const name of Object.keys(saved)) {
            if (loaded >= MAX_SEEN_ENTRIES) break;
            const sig = saved[name];
            const sigOk = sig === SEEN_NO_SIG || (typeof sig === 'string' && /^\d+:\d+$/.test(sig));
            if (name.length <= 255 && sigOk && !map.has(seenKey(name))) {
              map.set(seenKey(name), sig);
              loaded++;
            }
          }
        }
      } catch (e) {
        log('[replay-watch] seenStore load: ' + errText(e));
      }
    }
    return map;
  }
  let status = {
    state: 'off',
    dir: '',
    message:
      'Слежение за папкой реплеев выключено (по умолчанию — нужно ваше согласие): включите в Настройки → Реплеи и сессия, выбрав папку, — тогда состав, ассист и блок появятся из реплеев.',
  };
  function failedList() {
    return Array.from(failedFiles.entries())
      .slice(-100)
      .map(([name, reason]) => ({ name, reason })); /* DH0546D16-VZ03: статус не копирует тысячи */
  }
  function statusCopy() {
    return Object.assign({}, status, {
      pending: fileTimers.size + readyQueue.size + deliveringCount,
      /* DH0546D16-VZ03: failed живьём, слитая публикация статус не устаревает */
      failedFiles: failedList(),
    }); // CP36
  }
  function publish(state, message) {
    status = {
      state: state,
      dir: scrubLine(desiredDir),
      message: scrubLine(message),
      pending: fileTimers.size + readyQueue.size + deliveringCount,
      failedFiles: failedList(),
    };
    return statusCopy();
  }
  let publishTimer = null;
  function queuePublish() {
    if (publishTimer) return; /* DH0546D16-VZ03: всплеск ФС — одна публикация */
    publishTimer = setTimeout(() => {
      publishTimer = null;
      publish(status.state, status.message);
    }, 50);
    if (publishTimer.unref) publishTimer.unref();
  }
  function clearFileTimer(name) {
    const t = fileTimers.get(name);
    if (t) clearTimeout(t);
    fileTimers.delete(name);
    refreshPendingIndex(name);
  }
  function stop() {
    flushPersistSeen(); /* DH0546D16-VZ04: штатное завершение усыновленные подписи не теряет */
    if (publishTimer) clearTimeout(publishTimer);
    publishTimer = null;
    generation++;
    delivering = false;
    deliveringCount = 0;
    desiredDir = '';
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
    for (const name of Array.from(fileTimers.keys())) clearFileTimer(name);
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = null;
    readyQueue.clear();
    pendingLower.clear();
    if (watcher) {
      try {
        watcher.close();
      } catch (e) {
        log('[replay-watch] close failed: ' + errText(e));
      }
    }
    watcher = null;
    return publish(
      'off',
      'Слежение за папкой реплеев выключено (по умолчанию — нужно ваше согласие): включите в Настройки → Реплеи и сессия, выбрав папку, — тогда состав, ассист и блок появятся из реплеев.',
    );
  }
  function fileSig(name) {
    try {
      const st = fs.statSync(desiredDir + '/' + name);
      if (st && typeof st.isFile === 'function' && !st.isFile()) return null; // CP33
      return st.size + ':' + Math.round(st.mtimeMs || 0);
    } catch (_e) {
      return null;
    }
  }
  // Доставка пачки созревших файлов; onFiles может вернуть
  // {failed:[имена]} или бросить — неудачные уходят в retry с backoff.
  function queueReady(name) {
    if (!readyQueue.has(name) && readyQueue.size >= MAX_SEEN_ENTRIES) return; // ПPERF230 кап
    readyQueue.add(name);
    refreshPendingIndex(name);
    scheduleFlush();
  }
  // ПСКАЛ4-230: доставка батчами по MAX_DELIVER_BATCH и строго
  // последовательно (параллельные импорты гоняли бы ленту).
  function scheduleFlush() {
    if (flushTimer || delivering || !readyQueue.size) return;
    flushTimer = setTimeout(
      () => {
        flushTimer = null;
        const names = Array.from(readyQueue).slice(0, MAX_DELIVER_BATCH);
        names.forEach((n) => {
          readyQueue.delete(n);
          refreshPendingIndex(n);
        });
        delivering = true;
        deliveringCount = names.length;
        const gen = generation;
        Promise.resolve(deliver(names, gen))
          .catch((e) => log('[replay-watch] deliver: ' + errText(e)))
          .finally(() => {
            if (gen === generation) {
              delivering = false;
              deliveringCount = 0;
              publish(status.state, status.message);
              scheduleFlush();
            }
          });
      },
      d.batchMs == null ? Math.min(50, debounceMs) : d.batchMs,
    );
    if (flushTimer.unref) flushTimer.unref();
  }
  async function deliver(names, gen) {
    if (!names.length) return;
    if (typeof d.onFiles !== 'function') {
      for (const name of names) noteFailed(name, 'нет обработчика импорта реплеев');
      publish('error', 'Импорт реплеев недоступен: нет обработчика.');
      return;
    }
    // ПВОТЧ230: sig фиксируем ДО импорта: файл, изменившийся во время
    // импорта, не помечается seen по новому содержимому и не теряется.
    const sigBefore = new Map(names.map((name) => [name, fileSig(name)]));
    let failed = [];
    try {
      // ПPERF230: зависший импорт не держит delivering вечно (кап 5 мин).
      let deliverTimer = null;
      const r = await Promise.race([
        Promise.resolve().then(() => d.onFiles(names.slice())),
        new Promise((_res, reject) => {
          deliverTimer = setTimeout(() => reject(new Error('replay import timeout')), 300000);
          if (deliverTimer.unref) deliverTimer.unref();
        }),
      ]).finally(() => clearTimeout(deliverTimer));
      // AO49: malformed {failed} — не «всё доставлено»: строка = один
      // файл, прочий мусор = вся пачка в retry.
      if (r && Array.isArray(r.failed)) failed = r.failed;
      else if (r && typeof r.failed === 'string') failed = [r.failed];
      else if (r && r.failed != null) failed = names.slice();
    } catch (e) {
      log('[replay-watch] onFiles: ' + errText(e));
      failed = names.slice();
    }
    if (gen != null && gen !== generation) return; // старая доставка после stop/start
    // JC07-230: failed в другом регистре (Windows-имена) — тот же файл,
    // а не успех+seen с потерей реплея.
    const failedSet = new Set(
      failed.filter((x) => typeof x === 'string').map((x) => x.toLowerCase()),
    );
    for (const name of names) {
      if (!failedSet.has(name.toLowerCase())) {
        attempts.delete(name);
        failedFiles.delete(name);
        const sig = sigBefore.get(name);
        const nowSig = fileSig(name);
        // GR13-230: успех при недоступном stat тоже помечается seen
        // (сигнатура усыновляется при первом успешном замере в schedule).
        seenSig.set(seenKey(name), sig || nowSig || SEEN_NO_SIG);
        if (nowSig && sig && nowSig !== sig && desiredDir) {
          // Содержимое успело измениться во время импорта — доставим ещё раз.
          schedule(name, debounceMs, true);
        }
        continue;
      }
      const n = bumpAttempts(name);
      if (n >= maxAttempts) {
        noteFailed(name, 'не удалось прочитать/разобрать после ' + n + ' ' + afterAttemptsZU(n));
        log(
          '[replay-watch] ' +
            name +
            ': сдаюсь после ' +
            n +
            ' ' +
            afterAttemptsZU(n) +
            ', файл остался в папке',
        );
        publish(
          status.state,
          'Реплей ' +
            name +
            ' не прочитался после ' +
            n +
            ' ' +
            afterAttemptsZU(n) +
            ' — импортируйте вручную.',
        );
      } else {
        const delay = Math.min(retryBaseMs * 2 ** (n - 1), 60000);
        log('[replay-watch] ' + name + ': повтор через ' + delay + ' мс (попытка ' + (n + 1) + ')');
        schedule(name, delay, true);
      }
    }
    persistSeen(true);
    publish(status.state, status.message);
  }
  // Стабильность размера: два одинаковых замера подряд через stableMs.
  // Нет statSync (тестовый fs) — доставляем сразу после дебаунса.
  function checkStable(name, prevSig) {
    if (!desiredDir) return;
    if (!fs || typeof fs.statSync !== 'function' || stableMs <= 0) {
      queueReady(name);
      return;
    }
    const sig = fileSig(name);
    if (sig == null) {
      // ПВОТЧ230: исчезнувший файл сдаётся после maxAttempts, а не крутит
      // stat-retry вечно; честный failedFiles в статусе.
      const n = bumpAttempts(name);
      if (n >= maxAttempts) {
        noteFailed(name, 'файл исчез/недоступен после ' + n + ' ' + afterAttemptsZU(n));
        log(
          '[replay-watch] ' + name + ': недоступен, сдаюсь после ' + n + ' ' + afterAttemptsZU(n),
        );
        publish(
          status.state,
          'Реплей ' + name + ' недоступен — импортируйте вручную, если появится.',
        );
        return;
      }
      schedule(name, retryBaseMs, true); // файл исчез/залочен — повтор, не потеря
      return;
    }
    if (prevSig != null && sig === prevSig) {
      stableChecks.delete(name);
      const seen0 = seenSig.get(seenKey(name));
      if (seen0 === sig) return; // CP32 уже доставлен неизменным
      if (seen0 === SEEN_NO_SIG) {
        seenSig.set(seenKey(name), sig);
        persistSeen();
        return;
      }
      queueReady(name);
      return;
    }
    // AO50: файл меняется вечно — лимит замеров, честный failed вместо
    // бесконечного ожидания стабильности. Лимит maxAttempts*2 замеров
    // (дефолт: 10 x 250 мс = 2,5 с непрерывной записи): прежние *4
    // держали pending вдвое дольше без пользы — свежее событие ФС после
    // failed заново планирует файл (schedule сбрасывает счётчик).
    const checks = (stableChecks.get(name) || 0) + 1;
    if (!stableChecks.has(name)) {
      while (stableChecks.size >= MAX_SEEN_ENTRIES)
        stableChecks.delete(stableChecks.keys().next().value); // ПAJ-CQ04
    }
    stableChecks.set(name, checks);
    if (checks > maxAttempts * 2) {
      stableChecks.delete(name);
      noteFailed(name, 'файл не стабилизировался после ' + checks + ' ' + afterChecksZU(checks));
      log('[replay-watch] ' + name + ': не стабилизировался, сдаюсь');
      publish(
        status.state,
        'Реплей ' + name + ' всё ещё пишется/меняется — импортируйте вручную позже.',
      );
      return;
    }
    const t = setTimeout(() => {
      fileTimers.delete(name);
      refreshPendingIndex(name);
      checkStable(name, sig);
    }, stableMs);
    if (t.unref) t.unref();
    fileTimers.set(name, t);
    refreshPendingIndex(name);
  }
  function schedule(name, delay, isRetry, prevSig) {
    name = safeReplayName(name);
    if (!desiredDir || !name) return;
    if (!isRetry) {
      const sigNow = fileSig(name);
      if (sigNow && seenSig.get(seenKey(name)) === sigNow) return; // ПCY12-230
      if (sigNow && seenSig.get(seenKey(name)) === SEEN_NO_SIG) {
        seenSig.set(seenKey(name), sigNow);
        persistSeen();
        return; // GR13-230
      }
      const pendingSet = pendingLower.get(name.toLowerCase());
      if (pendingSet && (pendingSet.size > 1 || !pendingSet.has(name))) return; /* DH0546D16-VZ03 */
    }
    if (!isRetry) {
      // ПPERF230: второй fileSig убран — sigNow выше тот же замер
      attempts.delete(name);
      failedFiles.delete(name);
      stableChecks.delete(name);
      if (!fileTimers.has(name) && fileTimers.size >= MAX_SEEN_ENTRIES) return;
    }
    clearFileTimer(name);
    const waitMs = delay == null ? debounceMs : delay;
    const t = setTimeout(() => {
      fileTimers.delete(name);
      refreshPendingIndex(name);
      // CP35: замер скана + ожидание >= stableMs = два замера
      // стабильности, лишний stable-хоп не нужен; иначе старый путь.
      checkStable(name, waitMs >= stableMs ? prevSig || null : null);
    }, waitMs);
    if (t.unref) t.unref();
    fileTimers.set(name, t);
    refreshPendingIndex(name);
    if (!isRetry) queuePublish();
  }
  // Начальный скан: файлы, появившиеся при закрытом приложении.
  // Уже доставленные с тем же размером/mtime не повторяются (seenSig
  // персистится — рестарт приложения папку заново не импортирует);
  // дедуп по arena_id в importReplays страхует от дублей в ленте.
  // ПСКАЛ4-230: импортируем только MAX_INITIAL_SCAN новейших (лента
  // всё равно хранит 600) — более старые помечаются виденными, а не
  // гонятся через парсер; записи удалённых файлов чистятся из карт.
  function initialScan() {
    // П23AB-BT06: ошибка скана — вызывающему, статус не врёт «watching» при EACCES.
    if (!fs || typeof fs.readdirSync !== 'function') return new Error('readdir недоступен');
    let names = [];
    try {
      names = fs.readdirSync(desiredDir);
    } catch (e) {
      log('[replay-watch] scan: ' + errText(e));
      return e instanceof Error ? e : new Error(errText(e));
    }
    const yieldScan = () => new Promise((resolve) => setImmediate(resolve));
    if (!Array.isArray(names)) return new Error('readdir вернул не список');
    const present = new Set();
    const unseen = [];
    const seenNames = [];
    for (const rawName of names) {
      let name;
      try {
        name = String(rawName);
      } catch (e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        continue;
      }
      if (!name.toLowerCase().endsWith('.wotbreplay')) continue;
      if (present.has(name.toLowerCase())) continue; // ПCY13-230
      present.add(name.toLowerCase());
      if (seenSig.get(seenKey(name)) == null) unseen.push(name);
      else seenNames.push(name);
    }
    for (const map of [seenSig, attempts, failedFiles]) {
      for (const name of Array.from(map.keys())) {
        if (!present.has(name.toLowerCase())) map.delete(name);
      }
    }
    // DH0904-DB06: отбор по mtime всех невиданных — watch-core, но
    // stat-ами чанками с уступкой event loop: бюджет одного чанка
    // MAX_INITIAL_SCAN+50, недосканированное не помечается виденным,
    // устаревший скан (stop/смена папки) поколение отменяет.
    const scanGen = generation;
    const scanDir = desiredDir;
    const scanSeenSig = seenSig;
    let pendingUnseen = unseen;
    let pendingSeen = seenNames;
    let allCandidates = [];
    const adoptedAll = [];
    const scanStep = async () => {
      while (pendingUnseen.length || pendingSeen.length) {
        if (scanGen !== generation || desiredDir !== scanDir) return;
        const picked = selectInitialScanCandidates(
          pendingUnseen,
          pendingSeen,
          MAX_INITIAL_SCAN + 50,
          fileSig,
          scanSeenSig,
          seenKey,
          SEEN_NO_SIG,
          Number.MAX_SAFE_INTEGER,
        );
        adoptedAll.push(...picked.adopted);
        allCandidates.push(...picked.fresh);
        pendingUnseen = picked.unscanned || [];
        pendingSeen = picked.unscannedSeen || [];
        if (allCandidates.length > MAX_SEEN_ENTRIES + MAX_INITIAL_SCAN + 2000) {
          allCandidates.sort((a, b) => b.mtime - a.mtime || (a.name < b.name ? 1 : -1));
          allCandidates = allCandidates.slice(0, MAX_SEEN_ENTRIES + MAX_INITIAL_SCAN);
        }
        if (pendingUnseen.length || pendingSeen.length) await yieldScan();
      }
      if (scanGen !== generation || desiredDir !== scanDir) return;
      allCandidates.sort((a, b) => b.mtime - a.mtime || (a.name < b.name ? 1 : -1));
      const fresh = allCandidates.slice(0, MAX_INITIAL_SCAN);
      const overflow = allCandidates.slice(MAX_INITIAL_SCAN);
      applyInitialScanPick(
        scanSeenSig,
        seenKey,
        { adopted: adoptedAll, overflow },
        MAX_SEEN_ENTRIES,
      );
      if (overflow.length)
        log(
          '[replay-watch] начальный скан: импортируем новейшие ' +
            fresh.length +
            ', остальные ' +
            overflow.length +
            ' вне окна ленты помечены виденными в пределах реестра',
        );
      persistSeen(true);
      for (const c of fresh) schedule(c.name, debounceMs, true, c.sig);
    };
    yieldScan()
      .then(scanStep)
      .catch((e) => log('[replay-watch] scan: ' + errText(e)));
  }
  function scheduleRestart() {
    if (!desiredDir || retryTimer) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (desiredDir) tryStart();
    }, retryDelay);
    if (retryTimer.unref) retryTimer.unref();
    retryDelay = Math.min(retryDelay * 2, 60000);
  }
  function tryStart() {
    const target = desiredDir;
    if (!fs || typeof fs.watch !== 'function' || typeof fs.existsSync !== 'function') {
      publish('error', 'Слежение за папкой недоступно в этой сборке.');
      return status;
    }
    // CP34: путь-файл — не watching.
    try {
      const st = typeof fs.statSync === 'function' ? fs.statSync(target) : null;
      if (st && typeof st.isDirectory === 'function' && !st.isDirectory()) {
        publish('error', 'Путь реплеев — не папка: ' + target);
        return statusCopy();
      }
    } catch (_e) {
      /* ниже existsSync/missing */ if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(_e);
    }
    let exists = false;
    try {
      exists = fs.existsSync(target);
    } catch (e) {
      // GR11-230: throw existsSync не выходит из start()
      log('[replay-watch] exists: ' + errText(e));
      publish('error', 'Не удалось проверить папку реплеев: ' + errText(e));
      scheduleRestart();
      return statusCopy();
    }
    if (!exists) {
      publish(
        'missing',
        'Папки реплеев пока нет: ' + target + ' — слежение включится само, когда папка появится.',
      );
      scheduleRestart();
      return statusCopy();
    }
    try {
      const w = fs.watch(target, (_event, filename) => {
        // События старого watcher (прежняя папка) не планируем в новой.
        if (watcher !== w || desiredDir !== target) return;
        const name = safeReplayName(filename == null ? '' : String(filename));
        if (!name) return;
        schedule(name, debounceMs, false); // очередь по файлу: первый не теряется
      });
      // GR10-230: fs.watch()=null — не watching, а честная ошибка+retry.
      if (!w || typeof w.close !== 'function') {
        publish('error', 'Слежение за папкой недоступно: watcher не создан.');
        scheduleRestart();
        return statusCopy();
      }
      watcher = w;
      if (typeof w.on === 'function') {
        w.on('error', (e) => {
          // ПВОТЧ230: error СТАРОГО watcher не закрывает новый и не уводит
          // живое слежение в error/retry (замыкание на свой экземпляр).
          if (watcher !== w) return;
          log('[replay-watch] ' + errText(e));
          try {
            w.close();
          } catch (err) {
            log('[replay-watch] close: ' + errText(err));
          }
          watcher = null;
          publish(
            'error',
            'Ошибка слежения за папкой: ' + errText(e) + ' — повторная попытка автоматически.',
          );
          scheduleRestart();
        });
      }
      const scanErr = initialScan();
      if (scanErr) {
        try {
          w.close();
        } catch (err) {
          log('[replay-watch] close: ' + errText(err));
        }
        if (watcher === w) watcher = null;
        publish(
          'error',
          'Папка реплеев найдена, но прочитать её не удалось: ' +
            errText(scanErr) +
            ' — проверьте права доступа, повторная попытка автоматически.',
        );
        scheduleRestart();
        return statusCopy();
      } // П23AB-BT06
      retryDelay = retryBaseMs;
      publish('watching', 'Следим за папкой реплеев: ' + target);
    } catch (e) {
      log('[replay-watch] start failed: ' + errText(e));
      publish(
        'error',
        'Не удалось следить за папкой: ' + errText(e) + ' — повторная попытка автоматически.',
      );
      scheduleRestart();
    }
    return statusCopy();
  }
  function start(dir) {
    // GR09-230: 'dir/' и 'dir' — одна папка (seen-реестр не двоится).
    let target = typeof dir === 'string' ? dir.trim() : '';
    if (target.length > 1) target = target.replace(/[\\/]+$/, '') || target;
    if (target && target === desiredDir && status.state === 'watching') return statusCopy();
    stop();
    // GR12-230: failed/attempts прежней папки не показываются для новой.
    if (target && lastDir && target !== lastDir) {
      failedFiles.clear();
      attempts.clear();
      stableChecks.clear();
    }
    desiredDir = target;
    if (target) {
      lastDir = target;
      seenSig = loadSeen(target);
      // П23U-BG03: запись в store — только после успешного скана (initialScan).
    }
    retryDelay = retryBaseMs;
    if (!target) {
      desiredDir = '';
      return publish('no-dir', 'Папка реплеев не указана — укажите путь в настройках.');
    }
    if (invalidTimerConfig) {
      return publish('error', 'Некорректные параметры слежения за папкой реплеев.');
    }
    return tryStart();
  }
  return { start, stop, status: () => statusCopy() };
}
module.exports = {
  safeReplayName,
  A12_DEFAULTS,
  POPUP_PRESETS,
  normalizeA12Settings,
  popupPresetById,
  createReplayWatcher,
};
