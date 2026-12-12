// Blitz Stats 2.2.8, П7 А12: настройки раздела и watcher папки
// реплеев (п.135/142/147). Владелец таймера и остановка обязательны.

function num(v) {
  // ПВОТЧ230: строгое число — Number(null)/Number('')===0 превращали час
  // автосброса в полночь вместо дефолта 06:00.
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
// ПВОТЧ230: имя реплея — только basename внутри папки, без traversal.
function safeReplayName(name) {
  const n = typeof name === 'string' ? name : '';
  if (!n || n === '.' || n === '..' || /[\/]/.test(n)) return null;
  return n.toLowerCase().endsWith('.wotbreplay') ? n : null;
}

// ---------- настройки А12 (дефолты свежего store) ----------
const A12_DEFAULTS = {
  replayDir: '',
  replayWatch: false,
  sessionAutoResetHour: 6,
  sessionModes: 'all',
  popupPreset: 'standard',
};
const POPUP_PRESETS = [
  { id: 'standard', label: 'Стандартный попап', template: 'always', durationSec: 6 },
  { id: 'compact', label: 'Короткий попап', template: 'always', durationSec: 3 },
  { id: 'record', label: 'Попап только при рекорде', template: 'record', durationSec: 8 },
  { id: 'off', label: 'Попап выключен', template: 'off', durationSec: 6 },
];
function normalizeA12Settings(s) {
  const o = s && typeof s === 'object' ? s : {};
  const hour = num(o.sessionAutoResetHour);
  return {
    replayDir: typeof o.replayDir === 'string' ? o.replayDir.trim().slice(0, 512) : '',
    replayWatch: o.replayWatch === true,
    sessionAutoResetHour:
      hour != null && hour >= 0 && hour <= 23
        ? Math.floor(hour)
        : A12_DEFAULTS.sessionAutoResetHour,
    sessionModes: ['all', 'regular', 'rated'].includes(o.sessionModes) ? o.sessionModes : 'all',
    popupPreset: POPUP_PRESETS.some((p) => p.id === o.popupPreset) ? o.popupPreset : 'standard',
  };
}
function popupPresetById(id) {
  return POPUP_PRESETS.find((p) => p.id === id) || POPUP_PRESETS[0];
}

// ---------- п.135 + ПМ 07:46: watcher папки реплеев ----------
// Очередь по файлу (ни один не теряется в дебаунсе), ожидание
// стабильности размера (игра ещё пишет / антивирус держит файл),
// retry с backoff на read/parse-fail, начальный скан папки (файлы,
// появившиеся при закрытом приложении; дедуп по arena_id — в
// importReplays), самовосстановление при появлении папки/ошибке.
// Все таймеры имеют владельца: stop() гасит всё.
function createReplayWatcher(deps) {
  const d = deps || {};
  const fs = d.fs;
  const log = typeof d.log === 'function' ? d.log : () => {};
  const debounceMs = d.debounceMs || 1500;
  const stableMs = d.stableMs == null ? 700 : d.stableMs;
  const retryBaseMs = d.retryMs || 5000;
  const maxAttempts = d.maxAttempts || 5;
  let watcher = null;
  let desiredDir = '';
  let retryTimer = null;
  let retryDelay = retryBaseMs;
  const fileTimers = new Map(); // имя -> таймер дебаунса/стабильности/retry
  const attempts = new Map(); // имя -> число неудачных доставок
  const seenSig = new Map(); // имя -> size:mtime уже доставленного (скан не дублирует)
  const failedFiles = new Map(); // имя -> причина (честный статус, бой не теряется молча)
  const readyQueue = new Set(); // созревшие файлы — одним батчем в onFiles
  let flushTimer = null;
  let status = { state: 'off', dir: '', message: 'Слежение за папкой реплеев выключено.' };
  function publish(state, message) {
    status = {
      state: state,
      dir: desiredDir,
      message: message,
      pending: fileTimers.size,
      failedFiles: Array.from(failedFiles.entries()).map(([name, reason]) => ({ name, reason })),
    };
    return status;
  }
  function clearFileTimer(name) {
    const t = fileTimers.get(name);
    if (t) clearTimeout(t);
    fileTimers.delete(name);
  }
  function stop() {
    desiredDir = '';
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
    for (const name of Array.from(fileTimers.keys())) clearFileTimer(name);
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = null;
    readyQueue.clear();
    if (watcher) {
      try {
        watcher.close();
      } catch (e) {
        log('[replay-watch] close failed: ' + (e && e.message));
      }
    }
    watcher = null;
    return publish('off', 'Слежение за папкой реплеев выключено.');
  }
  function fileSig(name) {
    try {
      const st = fs.statSync(desiredDir + '/' + name);
      return st.size + ':' + Math.round(st.mtimeMs || 0);
    } catch (e) {
      return null;
    }
  }
  // Доставка пачки созревших файлов; onFiles может вернуть
  // {failed:[имена]} или бросить — неудачные уходят в retry с backoff.
  function queueReady(name) {
    readyQueue.add(name);
    if (flushTimer) return;
    flushTimer = setTimeout(
      () => {
        flushTimer = null;
        const names = Array.from(readyQueue);
        readyQueue.clear();
        deliver(names);
      },
      d.batchMs == null ? Math.min(300, debounceMs) : d.batchMs,
    );
    if (flushTimer.unref) flushTimer.unref();
  }
  async function deliver(names) {
    if (!names.length || typeof d.onFiles !== 'function') return;
    // ПВОТЧ230: sig фиксируем ДО импорта: файл, изменившийся во время
    // импорта, не помечается seen по новому содержимому и не теряется.
    const sigBefore = new Map(names.map((name) => [name, fileSig(name)]));
    let failed = [];
    try {
      const r = await d.onFiles(names.slice());
      if (r && Array.isArray(r.failed)) failed = r.failed;
    } catch (e) {
      log('[replay-watch] onFiles: ' + (e && e.message));
      failed = names.slice();
    }
    for (const name of names) {
      if (!failed.includes(name)) {
        attempts.delete(name);
        failedFiles.delete(name);
        const sig = sigBefore.get(name);
        if (sig) seenSig.set(name, sig);
        const nowSig = fileSig(name);
        if (nowSig && sig && nowSig !== sig && desiredDir) {
          // Содержимое успело измениться во время импорта — доставим ещё раз.
          schedule(name, debounceMs, true);
        }
        continue;
      }
      const n = (attempts.get(name) || 0) + 1;
      attempts.set(name, n);
      if (n >= maxAttempts) {
        failedFiles.set(name, 'не удалось прочитать/разобрать после ' + n + ' попыток');
        log('[replay-watch] ' + name + ': сдаюсь после ' + n + ' попыток, файл остался в папке');
        publish(
          status.state,
          'Реплей ' + name + ' не прочитался после ' + n + ' попыток — импортируйте вручную.',
        );
      } else {
        const delay = Math.min(retryBaseMs * 2 ** (n - 1), 60000);
        log('[replay-watch] ' + name + ': повтор через ' + delay + ' мс (попытка ' + (n + 1) + ')');
        schedule(name, delay, true);
      }
    }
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
      const n = (attempts.get(name) || 0) + 1;
      attempts.set(name, n);
      if (n >= maxAttempts) {
        failedFiles.set(name, 'файл исчез/недоступен после ' + n + ' попыток');
        log('[replay-watch] ' + name + ': недоступен, сдаюсь после ' + n + ' попыток');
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
      queueReady(name);
      return;
    }
    const t = setTimeout(() => {
      fileTimers.delete(name);
      checkStable(name, sig);
    }, stableMs);
    if (t.unref) t.unref();
    fileTimers.set(name, t);
  }
  function schedule(name, delay, isRetry) {
    name = safeReplayName(name);
    if (!desiredDir || !name) return;
    if (!isRetry) {
      // Свежее событие ФС: файл (снова) есть — прежние неудачи не блокируют.
      attempts.delete(name);
      failedFiles.delete(name);
    }
    clearFileTimer(name);
    const t = setTimeout(
      () => {
        fileTimers.delete(name);
        checkStable(name, null);
      },
      delay == null ? debounceMs : delay,
    );
    if (t.unref) t.unref();
    fileTimers.set(name, t);
    if (!isRetry) publish(status.state, status.message);
  }
  // Начальный скан: файлы, появившиеся при закрытом приложении.
  // Уже доставленные с тем же размером/mtime не повторяются;
  // дедуп по arena_id в importReplays страхует от дублей в ленте.
  function initialScan() {
    if (!fs || typeof fs.readdirSync !== 'function') return;
    let names = [];
    try {
      names = fs.readdirSync(desiredDir);
    } catch (e) {
      log('[replay-watch] scan: ' + (e && e.message));
      return;
    }
    for (const name of names.sort()) {
      if (!String(name).toLowerCase().endsWith('.wotbreplay')) continue;
      const sig = fileSig(name);
      if (sig && seenSig.get(name) === sig) continue;
      schedule(String(name), debounceMs, true);
    }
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
    if (!fs.existsSync(target)) {
      publish(
        'missing',
        'Папки реплеев пока нет: ' + target + ' — слежение включится само, когда папка появится.',
      );
      scheduleRestart();
      return status;
    }
    try {
      const w = fs.watch(target, (_event, filename) => {
        // События старого watcher (прежняя папка) не планируем в новой.
        if (watcher !== w || desiredDir !== target) return;
        const name = safeReplayName(filename == null ? '' : String(filename));
        if (!name) return;
        schedule(name, debounceMs, false); // очередь по файлу: первый не теряется
      });
      watcher = w;
      if (w && typeof w.on === 'function') {
        w.on('error', (e) => {
          // ПВОТЧ230: error СТАРОГО watcher не закрывает новый и не уводит
          // живое слежение в error/retry (замыкание на свой экземпляр).
          if (watcher !== w) return;
          log('[replay-watch] ' + (e && e.message));
          try {
            w.close();
          } catch (err) {
            log('[replay-watch] close: ' + (err && err.message));
          }
          watcher = null;
          publish(
            'error',
            'Ошибка слежения за папкой: ' +
              (e && e.message) +
              ' — повторная попытка автоматически.',
          );
          scheduleRestart();
        });
      }
      retryDelay = retryBaseMs;
      publish('watching', 'Следим за папкой реплеев: ' + target);
      initialScan();
    } catch (e) {
      log('[replay-watch] start failed: ' + (e && e.message));
      publish(
        'error',
        'Не удалось следить за папкой: ' + (e && e.message) + ' — повторная попытка автоматически.',
      );
      scheduleRestart();
    }
    return status;
  }
  function start(dir) {
    const target = typeof dir === 'string' ? dir.trim() : '';
    if (target && target === desiredDir && status.state === 'watching') return status;
    stop();
    desiredDir = target;
    retryDelay = retryBaseMs;
    if (!target) {
      desiredDir = '';
      return publish('no-dir', 'Папка реплеев не указана — укажите путь в настройках.');
    }
    return tryStart();
  }
  return { start, stop, status: () => status };
}

module.exports = {
  safeReplayName,
  A12_DEFAULTS,
  POPUP_PRESETS,
  normalizeA12Settings,
  popupPresetById,
  createReplayWatcher,
};
