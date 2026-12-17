// wiring-diag230.js — помощники проводки 2.3.0 (вынесено из wiring230.js
// ради ratchet): ai/store диагностика, канарейка, имя файла, гейт
// обновления и лестница самовосстановления (createGateHeal230).

const { strictNum: num, strictCount, strictIsoMs } = require('./strict-num230.js');
const Diagnostics = require('./diagnostics.js');
function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
// HA08: бросающий getter поля store — битое поле (undefined), не throw
// диагностики на повреждённом store.
function safeGet(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return undefined;
  }
}
// HA: запись в frozen/accessor проверяется чтением, не фактом присваивания.
function trySet(o, k, v) {
  try {
    o[k] = v;
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
  }
  return safeGet(o, k) === v;
}
// HA07/HA10/HA11: время store: epoch с/мс, string-epoch, ISO; мусор — null.
function timeMs(v) {
  const iso = strictIsoMs(v);
  if (iso != null) return iso > 0 ? iso : null;
  const t = typeof v === 'string' ? v.trim() : '';
  const n = num(v) ?? (/^\d{9,16}(?:\.\d+)?$/.test(t) ? Number(t) : null);
  if (n == null || n <= 0) return null;
  return n < 100000000000 ? n * 1000 : n;
}
function cleanFilePart(v) {
  // HA09: Object.create(null)/объект без toString — fallback, не throw;
  // имя файла строим только из строки/конечного числа.
  const raw = typeof v === 'string' ? v : num(v) != null ? String(v) : '';
  const full = raw
    .normalize('NFKC') // GM36: COM\u00b9 -> COM1
    .replace(/[^\p{L}\p{N}\p{M}_-]+/gu, '-') // ПBR4-230: кириллические ники не схлопываются в 'session'; DH1859D16-ZGZ05 знаки письма целы
    .replace(/(^|[-_])\p{M}+/gu, '$1')
    .replace(/^-+|-+$/g, '');
  if (full.length <= 64) return full.replace(/[\uD800-\uDBFF]$/, '').replace(/^-+|-+$/g, '');
  // П26DJ-RZ05: обрезка длинного ника различается хэшем полного ника,
  // как main-core230 safeFilePart (PU11) — карточки не перезаписывают друг друга.
  let h = 0x811c9dc5;
  for (let i = 0; i < full.length; i++) {
    h ^= full.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (
    full
      .slice(0, 55)
      .replace(/[\uD800-\uDBFF]$/, '')
      .replace(/-+$/g, '') +
    '-' +
    h.toString(16).padStart(8, '0')
  );
}
function sanitizeFilePart(v, fallback) {
  // ПAR230: fallback санитизируется так же, как значение: '../../etc'
  // в fallback раньше возвращался как есть и уезжал в имя файла.
  const out = cleanFilePart(v) || cleanFilePart(fallback) || 'file';
  // ПCV7-230: зарезервированные имена Windows (CON/PRN/AUX/NUL/COMn/LPTn).
  const base = out.split('.')[0].toUpperCase();
  if (/^(CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|CLOCK\$|(?:COM|LPT)[0-9])$/.test(base))
    return out + '-file'; // П26DJ-RZ04
  return out;
}
// JI05: текст любой ошибки (ИИ/исполнителя/зависимости) — только
// после scrub: секрет в message не едет ни в лог, ни в store/detail.
function scrubErrorText(err) {
  const msg = safeGet(err, 'message');
  const raw = typeof err === 'string' ? err : typeof msg === 'string' ? msg : '';
  if (!raw) return 'ошибка';
  const cap300ZGZ = (s) =>
    s
      .slice(0, 300)
      .replace(/[\ud800-\udbff]$/, ''); /* DH1859D16-ZGZ06 кап не режет суррогатную пару */
  try {
    return cap300ZGZ(Diagnostics.scrubText(raw)) || 'ошибка';
  } catch {
    // Фаза 14 (338): fallback режет и голые имена вне query-якоря.
    return (
      cap300ZGZ(
        raw.replace(
          /([?&][^=\s&]+|(?<![A-Za-z0-9_-])(?:application_id|api[_-]?key|access[_-]?token|token|key|auth|secret|password))=[^&\s"']+/g,
          '$1=[скрыто]',
        ),
      ) || 'ошибка'
    );
  }
}

// ПJ-ЗДОР230: реальные ai/store проверки для диагностики (лестница).
function diagAiStoreStateOf(store, aiEnabled) {
  // ПAR230: null/не-объект store — честный fail, не throw в диагностике.
  const s = isObj(store) ? store : {};
  const epochMs = timeMs; // DI29/HA07
  // HA06: оцениваем все три ошибки и берём свежайшую: давняя
  // aiAnalysisError не маскирует свежую aiSessionError в ok. Ошибка без
  // доказанного времени (DI30) не считается давней и выигрывает у датированной.
  let err = null;
  let errAtMs = null;
  for (const key of ['aiAnalysisError', 'aiSessionError', 'aiAccountError']) {
    const cand = safeGet(s, key);
    if (!cand) continue;
    const atMs = epochMs(safeGet(cand, 'at'));
    const rank = atMs == null ? Infinity : atMs;
    if (!err || rank > (errAtMs == null ? Infinity : errAtMs)) {
      err = cand;
      errAtMs = atMs;
    }
  }
  const nowMs = Date.now();
  const fallbackRaw = epochMs(safeGet(s, 'aiLocalFallbackUntil'));
  // JI11: пауза дальше недели — битая метка (1e20), а не вечный warn:
  // самовосстановление ставит 30 минут, неделя — щедрый потолок.
  const fallbackUntil =
    fallbackRaw != null && fallbackRaw <= nowMs + 7 * 86400000 ? fallbackRaw : null;
  // ПBR4-230: aiEnabled строго true ('false' из синка = выключен);
  // давняя ошибка ИИ не предупреждает вечно.
  const aiOn = aiEnabled === true;
  // JI09/JI10: успех смягчает ошибку, только если он доказанно ПОСЛЕ
  // неё; мусорный/ранний aiLastAt fail до warn не понижает.
  const aiLastAtMs = epochMs(safeGet(s, 'aiLastAt'));
  const successAfterErr =
    aiLastAtMs != null && errAtMs != null && aiLastAtMs > errAtMs && aiLastAtMs <= nowMs + 86400000;
  const errStale = errAtMs != null && Number.isFinite(errAtMs) && nowMs - errAtMs > 7 * 86400000;
  // ПCV7-230: ошибка из будущего — сдвиг часов, не plain fail.
  // JI12: абсурдное будущее (1e20) — битая метка и честный fail,
  // а не вечный warn о часах; сдвиг часов/года (CV23: +365д) — warn.
  const errFuture =
    errAtMs != null &&
    Number.isFinite(errAtMs) &&
    errAtMs > nowMs + 86400000 &&
    errAtMs <= nowMs + 400 * 86400000;
  const ai = !isObj(store)
    ? { status: 'skip', detail: 'Нет данных хранилища — состояние ИИ неизвестно.' }
    : !aiOn
      ? // Выключенный ИИ — skip, даже если окно самовосстановления ещё
        // открыто: warn о паузе выключенной функции врёт.
        { status: 'skip', detail: 'Внешний ИИ выключен — работает локальный разбор.' }
      : fallbackUntil != null && fallbackUntil > nowMs
        ? {
            status: 'warn',
            detail: 'Сетевой ИИ на паузе самовосстановления — работает локальный разбор.',
          }
        : err && errFuture
          ? {
              status: 'warn',
              detail: 'Дата ошибки ИИ из будущего — проверьте часы; работает локальный разбор.',
            }
          : err && errStale
            ? // EO01: давняя ошибка (собственное at) не fail навсегда,
              // даже если aiLastAt отсутствует.
              { status: 'ok', detail: 'ИИ-анализ доступен (давняя ошибка не актуальна).' }
            : err && !successAfterErr
              ? {
                  status: 'fail',
                  detail:
                    'Внешний ИИ недоступен: ' +
                    scrubErrorText(err) +
                    ' — работает локальный разбор.',
                }
              : err
                ? {
                    status: 'warn',
                    detail:
                      'Последний внешний ИИ-разбор не удался: ' +
                      scrubErrorText(err) +
                      ' — показан локальный.',
                  }
                : { status: 'ok', detail: 'ИИ-анализ доступен.' };
  const schemaVersion = safeGet(s, 'schemaVersion');
  const shapeOk =
    isObj(safeGet(s, 'settings')) &&
    typeof schemaVersion === 'number' &&
    Number.isInteger(schemaVersion) &&
    schemaVersion >= 1; // 0/отрицательная схема — повреждение, не ok
  const storeCheck = !shapeOk
    ? { status: 'fail', detail: 'Файл данных повреждён: settings или версия схемы не той формы.' }
    : schemaVersion > 10
      ? {
          status: 'fail',
          detail: 'Версия схемы данных неправдоподобна (' + schemaVersion + ') — файл повреждён.',
        } // ПBR4-230
      : schemaVersion > 1
        ? {
            status: 'warn',
            detail:
              'Данные записаны более новой версией приложения (схема ' +
              schemaVersion +
              ') — настройки не понижаются.',
          }
        : {
            status: 'ok',
            detail: 'Файл настроек и данных в порядке (схема ' + schemaVersion + ').',
          };
  return { ai, store: storeCheck };
}

// ПJ-АПД230: состояние канарейки из flags.json канала (поле rollout).
function rolloutStateFromFlagsRaw(raw) {
  try {
    const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
    // JI39: rollout читается ровно один раз — flip-getter не меняет
    // stop на go между проверкой формы и копированием.
    const rollout = obj && typeof obj === 'object' ? safeGet(obj, 'rollout') : null;
    if (!isObj(rollout)) return null;
    // ПAR230: копия, не алиас flags-объекта: мутация состояния канарейки
    // не должна переписывать кэш флагов вызывающего.
    try {
      return structuredClone(rollout);
    } catch {
      // ПBR4-230: JSON round-trip — глубокая копия и без structuredClone.
      try {
        return JSON.parse(JSON.stringify(rollout));
      } catch {
        return Object.assign({}, rollout);
      }
    }
  } catch {
    return null;
  }
}

// HA: гейт обновления + лестница самовосстановления (вынесено из
// wiring230 ради ratchet-baseline; deps передаёт createWiring230).
function createGateHeal230(deps) {
  const { rawStore, saveStore, log, healthView, updatePlan, selfHealActions } = deps;
  // ПJ-АПД230: авто-путь обновления потребляет updatePlan(false):
  // defer (игра/лимит/rollout) откладывает уведомление и скачивание.
  function autoUpdateGate(upd, manual) {
    const s = rawStore();
    if (!s) {
      // EO04: отложенное состояние некуда персистить — не врём
      // deferred:true с потерей состояния; битый store не блокирует
      // обновление, которое может его починить.
      log('[update] auto gate: store недоступен, обновление не откладываем');
      return { deferred: false, reason: 'store-unavailable' };
    }
    // AU25: отложенное состояние персистится сразу, а не живёт только
    // в памяти до следующего случайного saveStore.
    // JI21: save-throw не отменяет уже принятый вердикт гейта —
    // состояние в памяти честно, провал персиста только в лог.
    const persist = () => {
      if (typeof saveStore !== 'function') return;
      try {
        saveStore();
      } catch (e) {
        log('[update] save failed: ' + scrubErrorText(e));
      }
    };
    // DI33: manual строго true — строка 'false' из синка не чистит
    // отложенное обновление посреди игры.
    if (manual === true) {
      // HA04: очистка проверяется чтением (frozen не врёт «не отложено»).
      if (!trySet(s, 'updateDeferred', null)) {
        return { deferred: !!safeGet(s, 'updateDeferred'), reason: 'store-unwritable' };
      }
      persist();
      return { deferred: false };
    }
    const plan = updatePlan(false);
    if (plan.action !== 'download') {
      // CW-D33: версия — только валидный semver; newline/мусор не едет
      // в лог (log injection) и в store.
      const rawVersion = typeof safeGet(upd, 'version') === 'string' ? safeGet(upd, 'version') : '';
      // FD07: prerelease/build — непустые идентификаторы через точку
      // ('1.2.3-a..b' не semver и в store не едет).
      const version =
        /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.test(
          rawVersion,
        )
          ? rawVersion
          : null;
      const deferredState = {
        version: version,
        reason: plan.reason,
        message: plan.message,
        at: new Date().toISOString(),
      };
      // HA04: frozen store — честно не откладываем без записанного состояния.
      if (!trySet(s, 'updateDeferred', deferredState)) {
        log('[update] auto gate: store недоступен для записи, обновление не откладываем');
        return { deferred: false, reason: 'store-unwritable' };
      }
      log('[update] auto deferred: ' + plan.reason + ' version=' + version);
      persist();
      return { deferred: true, reason: plan.reason, message: plan.message };
    }
    if (!trySet(s, 'updateDeferred', null)) {
      return { deferred: !!safeGet(s, 'updateDeferred'), reason: 'store-unwritable' };
    }
    persist();
    return { deferred: false };
  }
  // Игра закрыта: отложенное обновление отпускается, если план разрешает.
  function releaseDeferredUpdate() {
    const s = rawStore();
    if (!s) return null;
    const deferred = safeGet(s, 'updateDeferred');
    const available = safeGet(s, 'updateAvailable');
    if (!deferred || !available) return null;
    // AU26: отпускается только та версия, что была отложена; новая
    // доступная версия проходит свой гейт, а не чужой.
    if (
      safeGet(deferred, 'version') == null ||
      String(safeGet(deferred, 'version')) !== String(safeGet(available, 'version'))
    ) {
      return null;
    }
    if (updatePlan(false).action !== 'download') return null;
    // HA05: очистка не записалась (frozen) — честный null, не повторный отпуск.
    if (!trySet(s, 'updateDeferred', null)) return null;
    trySet(s, 'lastUpdateCheckMessage', 'Найдена версия ' + safeGet(available, 'version') + '!');
    // JI20: deferred уже снят — save-throw не должен терять отпуск:
    // возвращаем available, провал персиста только в лог.
    if (typeof saveStore === 'function') {
      try {
        saveStore();
      } catch (e) {
        log('[update] save failed: ' + scrubErrorText(e));
      }
    }
    return available;
  }
  // Исполнители лестницы: шаг не только считается, но и выполняется.
  // Main может переопределить любой шаг через deps.selfHealActions
  // (widget-recreate/store-restore-backup живут в main: окна и файлы);
  // остальные выполняются здесь над store.
  function executeSelfHeal(action) {
    const custom = isObj(selfHealActions) ? safeGet(selfHealActions, action) : null;
    if (typeof custom === 'function') return custom();
    // HA02/HA03: запись в реальный store проверяется; frozen/null — false.
    const s = rawStore();
    if (!s) return false;
    if (action === 'rebuild-cache') {
      return [
        trySet(s, 'averagesCache', null),
        trySet(s, 'diagExplainCache', {}),
        trySet(s, 'featureFlagsCache', null),
        trySet(s, 'lastMasteryDiagCache', null),
      ].every(Boolean);
    }
    if (action === 'ai-local-fallback') {
      // Сетевой ИИ мёртв: на 30 минут только локальный разбор, потом
      // диагностика снова проверит сеть (aiNetworkEnabled в main).
      return trySet(s, 'aiLocalFallbackUntil', Date.now() + 30 * 60 * 1000);
    }
    if (action === 'channel-retry-later') {
      return trySet(s, 'updateRetryAfter', Date.now() + 60 * 60 * 1000);
    }
    // widget-recreate / store-restore-backup без main-исполнителя не
    // выдумываем: честный false в selfHealLast, лестница идёт дальше.
    return false;
  }
  // JI01/JI02: сброс попыток — только по доказанному здоровью:
  // хотя бы одна известная ok-проверка. Пустой/all-skip прогон
  // доказательств не даёт и счётчики не трогает.
  function hasHealthyEvidence(checks) {
    if (!Array.isArray(checks)) return false;
    for (let i = 0; i < checks.length; i++) {
      const c = safeGet(checks, i);
      if (typeof safeGet(c, 'id') === 'string' && safeGet(c, 'status') === 'ok') return true;
    }
    return false;
  }
  function saveSafe(tag) {
    if (typeof saveStore !== 'function') return;
    try {
      saveStore();
    } catch (e) {
      log(tag + ' save failed: ' + scrubErrorText(e));
    }
  }
  // JI06/JI08: attempts-объект frozen или заменён исполнителем —
  // счётчик пишется копией в актуальный store, приращение не теряется
  // и шаг не застревает навсегда на замороженных попытках.
  function setAttempt(storeObj, action, attempt) {
    const attempts = safeGet(storeObj, 'selfHealAttempts');
    if (isObj(attempts)) {
      const cur = strictCount(safeGet(attempts, action));
      if (cur != null && cur >= attempt) return attempts;
      if (trySet(attempts, action, attempt)) return attempts;
    }
    let copy;
    try {
      copy = Object.assign({}, isObj(attempts) ? attempts : {}, { [action]: attempt });
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      return null;
    }
    return trySet(storeObj, 'selfHealAttempts', copy) ? copy : null;
  }
  // ПJ-ЗДОР230: попытки лестницы продвигаются по прогону диагностики,
  // give-up достижим; здоровье сбрасывает счётчики. Возвращает attempts.
  function recordSelfHeal(checks) {
    const heal = healthView(checks).selfHeal;
    const s = rawStore();
    // HA03: store=null — ok=false в лог и пустые attempts, не ok по временному {}.
    if (!s) {
      log('[self-heal] ' + heal.action + ' ok=false error=store-unavailable');
      return {};
    }
    let attempts = safeGet(s, 'selfHealAttempts');
    if (!isObj(attempts)) {
      attempts = {};
      // HA02: frozen store — attempts-объект без throw, шаг не исполняем.
      if (!trySet(s, 'selfHealAttempts', attempts)) {
        log('[self-heal] ' + heal.action + ' ok=false error=store-unwritable');
        return attempts;
      }
    }
    if (heal.action === 'none') {
      if (!hasHealthyEvidence(checks)) return attempts;
      if (trySet(s, 'selfHealAttempts', {})) {
        saveSafe('[self-heal]');
        return safeGet(s, 'selfHealAttempts');
      }
      log('[self-heal] none ok=false error=store-unwritable');
      return attempts;
    }
    if (heal.action !== 'give-up') {
      const cur = safeGet(attempts, heal.action);
      const attempt = (strictCount(cur) != null ? cur : 0) + 1; // CM43 NaN
      attempts = setAttempt(s, heal.action, attempt);
      if (!attempts) {
        log('[self-heal] ' + heal.action + ' ok=false error=store-unwritable');
        return safeGet(s, 'selfHealAttempts') || {};
      }
      // JI04: async-исполнитель — ok только после settle; до того
      // честный pending в selfHealLast, rejection не unhandled.
      const finish = (ok, error) => {
        // Исполнитель мог восстановить store из бэкапа и затереть
        // счётчики — приращение попытки восстанавливаем (JI08).
        const after = rawStore();
        if (!after) {
          log(
            '[self-heal] ' +
              heal.action +
              ' attempt ' +
              attempt +
              ' ok=false error=store-unavailable',
          );
          return attempts;
        }
        const afterAttempts = setAttempt(after, heal.action, attempt) || attempts;
        if (afterAttempts === attempts && safeGet(after, 'selfHealAttempts') !== attempts) {
          ok = false;
        }
        const last = { action: heal.action, at: new Date().toISOString(), ok, error };
        if (!trySet(after, 'selfHealLast', last)) ok = false;
        log(
          '[self-heal] ' +
            heal.action +
            ' attempt ' +
            attempt +
            ' ok=' +
            ok +
            (error ? ' error=' + error : ''),
        );
        saveSafe('[self-heal]');
        return afterAttempts;
      };
      let result;
      try {
        result = executeSelfHeal(heal.action);
      } catch (e) {
        return finish(false, scrubErrorText(e)); // JI05
      }
      if (result && typeof result.then === 'function') {
        const pending = {
          action: heal.action,
          at: new Date().toISOString(),
          ok: false,
          error: null,
          pending: true,
        };
        trySet(s, 'selfHealLast', pending);
        Promise.resolve(result).then(
          (v) => finish(v !== false, null),
          (e) => finish(false, scrubErrorText(e)),
        );
        return attempts;
      }
      return finish(result !== false, null);
    }
    // AU29: лестница исчерпана — selfHealLast честно give-up, а не
    // устаревший ok от давней попытки. JI07: frozen store — след в логе.
    const last = {
      action: 'give-up',
      at: new Date().toISOString(),
      ok: false,
      error: scrubErrorText(heal.label || 'лестница исчерпана — нужна диагностика'),
    };
    const wrote = trySet(s, 'selfHealLast', last);
    log('[self-heal] give-up ok=false error=' + last.error + (wrote ? '' : ' store-unwritable'));
    if (wrote) saveSafe('[self-heal]');
    return attempts;
  }
  return { autoUpdateGate, releaseDeferredUpdate, recordSelfHeal };
}
// П26EM-VF09: человеческая причина ошибки записи без сырого английского
// кода и полного пути профиля; общий помощник экспортов и карточек.
function exportWriteErrorMessage(err) {
  const code = err && err.code;
  const hint =
    code === 'ENOSPC' || code === 'EDQUOT'
      ? 'на диске нет места — освободите место и повторите'
      : code === 'EACCES' || code === 'EPERM' || code === 'EROFS'
        ? 'нет прав на запись или папка только для чтения — выберите другую папку'
        : code === 'EBUSY'
          ? 'файл занят другой программой — закройте его и повторите'
          : code === 'ENAMETOOLONG'
            ? 'слишком длинный путь — выберите папку короче'
            : code === 'ENOENT' || code === 'ENOTDIR'
              ? 'папка не найдена — выберите другую папку'
              : code === 'EISDIR'
                ? 'выбранный путь — папка, а не файл: укажите имя файла внутри папки'
                : code === 'EINVAL'
                  ? 'недопустимое имя файла — уберите запрещённые символы из имени и повторите'
                  : 'попробуйте другую папку'; /* ПDH0929D16-ZY11 EISDIR/EINVAL названы по существу, совет чинит причину */
  return 'Не удалось сохранить файл: ' + hint + '.';
}
// П29PR29-PR07: расширение выбранного имени приводится к типу
// содержимого: чужое расширение не заменяется молча (не затираем
// другой файл), а дополняется верным — photo.jpg.png честно PNG.
function ensureExt(filePath, ext) {
  // П29QF29-QF07: хвостовые пробелы/точки имени не плодят «a..json» и
  // «a.json .json» (Windows хвостовые точки/пробелы всё равно срезает).
  let p = String(filePath || '').replace(/[ .]+$/, '');
  const e = String(ext || '')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[ .]+$/, '');
  if (!p || !e) return p;
  const slash = Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/'));
  const dir = slash >= 0 ? p.slice(0, slash + 1) : '';
  let base = slash >= 0 ? p.slice(slash + 1) : p;
  // DH1859D16-ZGZ07: префикс диска drive-relative пути (C:export)
  // отделяется до среза ADS, имя файла не теряется.
  let driveZGZ = '';
  if (!dir && /^[A-Za-z]:/.test(base)) {
    driveZGZ = base.slice(0, 2);
    base = base.slice(2);
  }
  base = base.split(':')[0].replace(/[ .]+$/, ''); // ПDH0559D16-WB02 ADS-поток не прячет файл
  if (!base || base.toLowerCase() === '.' + e.toLowerCase()) base = 'export'; // ПDH0559D16-WB02 пустая база
  const stem = base.split('.')[0];
  const stemNorm = stem.normalize('NFKC').replace(/[ .]+$/, ''); // ПDH0826D16-ZH03 CON␣/COM¹/fullwidth CON — то же reserved-имя, как sanitizeFilePart/web
  if (/^(CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|CLOCK\$|(?:COM|LPT)[0-9])$/i.test(stemNorm))
    base = stemNorm + '-file' + base.slice(stem.length); // ПDH0559D16-WB02 зарезервированное имя Windows
  p = dir + driveZGZ + base;
  return p.toLowerCase().endsWith('.' + e.toLowerCase()) ? p : p + '.' + e;
}
// ПDH0144D16-TD01: дополненное имя — другой файл, чем подтвердил диалог
// перезаписи. Если он уже существует, вызывающий честно отказывает
// (или спрашивает отдельно), а не перезаписывает молча.
function ensureExtTarget(filePath, ext, existsSync) {
  const chosen = String(filePath || '').replace(/[ .]+$/, '');
  const p = ensureExt(filePath, ext);
  const changed = p !== chosen;
  let exists = false;
  let checkFailed = false;
  try {
    exists = changed && typeof existsSync === 'function' && !!existsSync(p);
  } catch (_e) {
    checkFailed = true;
  } // ПDH0559D16-WB01 бросок проверки — не отсутствие файла
  return {
    path: p,
    changed,
    exists,
    checkFailed,
    needsConfirm: changed && (exists || checkFailed),
    // DH0824D16-ZL04: сбой проверки существования — не факт
    // существования: причина отказа называется честно.
    message: checkFailed
      ? 'Не удалось проверить, есть ли файл с дополненным расширением: ' +
        p +
        '. Сохранение отменено, чтобы не перезаписать его без подтверждения, — выберите другое имя или именно этот файл.'
      : 'Файл с дополненным расширением уже существует и не был выбран в диалоге: ' +
        p +
        '. Сохранение отменено, чтобы не перезаписать его без подтверждения, — выберите другое имя или именно этот файл.',
  };
}
module.exports = {
  ensureExt,
  ensureExtTarget, // ПDH0144D16-TD01
  exportWriteErrorMessage,
  sanitizeFilePart,
  diagAiStoreStateOf,
  rolloutStateFromFlagsRaw,
  safeGet,
  trySet,
  timeMs,
  scrubErrorText,
  createGateHeal230,
};
