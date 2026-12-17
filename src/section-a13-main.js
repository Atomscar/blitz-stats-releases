// Blitz Stats — проводка раздела А13 (2.2.8, п.152/153/155) в main. Логика — в section-a13.js; здесь только захват экрана, таймер с владельцем и запись в store. Захват экрана: только при явном тоггле ocrResultPopup (дефолт ВЫКЛ — скриншот всего экрана без явного
// включения покупателя не делаем; пользователь одобрял автоскриншоты для себя, но продукт продаётся другим людям) и только пока игра запущена. Кадр пишется во временный файл, распознаётся локально в utilityProcess и сразу удаляется; никуда не отправляется.
// Распил порция 26: сверка с API, диагностический снимок, состояние и own-WN8 — section-a13-main-core.js дословно.

const A13 = require('./section-a13.js');
const Shot230 = require('./screenshot230.js');
const OcrConsensus230 = require('./ocr-consensus230.js'); // П26DX-230 TL06
const { createA13MainCore } = require('./section-a13-main-core.js');
const { screenOwnerVerdict } = require('./section-a13-wn8-core230.js'); // П29QY29-QY01
const { normalizeId } = require('./strict-num230.js'); // П29QY29-QY02

function createA13(deps) {
  const d = deps || {};
  const rawLog = typeof d.log === 'function' ? d.log : () => {};
  // П29QY29-QY07: лог A13 — только через скриншот-скраб.
  const log = (m) => rawLog(Shot230.scrubScreenshotText(String(m)));
  let timer = null;
  let inFlight = false;
  let lastSuccessAt = 0;
  let lastFingerprint = null;
  let lastFingerprintAccount = null; // П25DE-RL07 память дедупа — по аккаунту
  let lastFingerprintRegion = null; // ПDH0426D16-UZ04 память дедупа — по паре аккаунт+регион
  let lastPrelimCompat = null; // П25CS-QH04 кредиты/танк последнего боя
  let sawNonResultSinceSuccess = false; // DH0644-VK08 ангар между боями разделяет одинаковые цифры
  let stopGeneration = 0; // GR16-230: stop() во время OCR отменяет запись/тост
  let captureTimeoutAt = 0; // ПPERF230: бэкофф после зависшего getSources
  const status = {
    enabled: false,
    lastCheckAt: null,
    lastResultAt: null,
    message: 'Мгновенный попап по экрану результатов выключен.',
    // SHOT230: честный статус захвата — снят/не снят и причина.
    lastCaptureAt: null,
    lastCaptureOk: null,
    sourceKind: null,
    diagLastAt: null,
    diagLastOk: null,
    diagMessage: '',
    ocrConsensusNote:
      'PP-OCR не установлена: консенсус 2-из-3 недоступен, работает один Tesseract (probe/full сверяются, high не фабрикуется).',
    ocrConsensusConflicts: [],
  };

  // Кадр после краша/kill во время OCR не должен оставаться на диске покупателя (ПА13 п.6): при старте сервиса удаляем все временные скриншоты, включая legacy-имя ocr-result-screen.png. Кадр никуда не отправляется — только локальный OCR и удаление.
  function cleanupStaleTmp() {
    if (!d.fs || typeof d.fs.readdirSync !== 'function' || typeof d.tmpDir !== 'function') return 0;
    let removed = 0;
    let staleFailed = 0;
    try {
      const dir = d.tmpDir();
      for (const name of d.fs.readdirSync(dir)) {
        // ПCV7-230: только наши кадры (legacy + pid-rand), не *-backup.png. JS28-230: .jpg-кадры OCR тоже наши и тоже удаляются.
        if (
          !/^ocr-result-screen(?:-\d+-[a-z0-9]+)?(?:-probe)?(?:-[a-z0-9]+)?\.(?:png|jpe?g)$/i /* П29TI29-TI02 */
            .test(String(name))
        )
          continue; // SPEED230: probe-кадр тоже наш
        try {
          d.fs.unlinkSync(dir.replace(/[\\/]+$/, '') + '/' + name);
          removed += 1;
        } catch (_e) {
          staleFailed += 1; // П26DU-TB01: сводка ниже, не строка на файл
        }
      }
    } catch (e) {
      log('[a13] stale tmp scan: ' + (e && e.message));
    }
    if (staleFailed) log('[a13] stale tmp cleanup: не удалено кадров: ' + staleFailed);
    return removed;
  }
  cleanupStaleTmp();
  /* DH0846D16-ZN06: срок хранения диагностических снимков enforced и
     при старте сервиса, а не только при следующем снимке: просроченные
     удаляются независимо от согласия на новые снимки (удаление
     просроченного согласия не требует), проход ограничен, лог сводный. */
  (function pruneDiagShotsAtStartZN() {
    if (
      !d.fs ||
      typeof d.fs.readdirSync !== 'function' ||
      typeof d.fs.unlinkSync !== 'function' ||
      typeof d.diagDir !== 'function'
    )
      return;
    let removedZN = 0;
    let failedZN = 0;
    try {
      const dirZN = String(d.diagDir()).replace(/[\\/]+$/, '');
      const staleZN = Shot230.diagShotsToPrune(d.fs.readdirSync(dirZN), Date.now()).slice(0, 100);
      for (const nameZN of staleZN) {
        try {
          d.fs.unlinkSync(dirZN + '/' + nameZN);
          removedZN += 1;
        } catch (_e) {
          failedZN += 1;
        }
      }
    } catch (e) {
      log('[a13] diag prune at start scan: ' + (e && e.message));
      return;
    }
    if (removedZN || failedZN)
      log('[a13] diag prune at start: удалено ' + removedZN + ', не удалено ' + failedZN);
  })();
  // П23S-BE05: неудачно удалённые кадры (антивирус держит файл) не копятся молча: учитываем и добиваем при следующих захватах, плюс кап остатков в userData по числу/возрасту.
  const pendingTmpCleanup = new Set();
  // П26DU-TB01: кап набора отложенной чистки, повтор не чаще раза в
  // 15 с и не больше 20 попыток за проход, лог — сводкой. Раньше при
  // постоянно падающем unlink набор рос без потолка, а каждый захват
  // (раз в 2 с) заново пытался удалить весь набор и писал строку лога
  // на файл: цена и лог росли квадратично.
  let lastTmpRetryAt = 0;
  function notePendingTmp(p) {
    if (!pendingTmpCleanup.has(p)) {
      while (pendingTmpCleanup.size >= 20) {
        const oldest = pendingTmpCleanup.values().next().value;
        pendingTmpCleanup.delete(oldest);
        status.tmpCleanupDropped = (status.tmpCleanupDropped || 0) + 1;
      }
      pendingTmpCleanup.add(p);
    }
    status.tmpCleanupPending = pendingTmpCleanup.size;
  }
  function retryTmpCleanup() {
    const nowMs = Date.now();
    // ПDH0339D16-UK06 sweep: откат часов throttle не глушит.
    if (lastTmpRetryAt && nowMs - lastTmpRetryAt >= 0 && nowMs - lastTmpRetryAt < 15000) {
      status.tmpCleanupPending = pendingTmpCleanup.size;
      return;
    }
    lastTmpRetryAt = nowMs;
    let attempts = 0;
    let failed = 0;
    const attempted = new Set();
    const tryDelete = (p) => {
      if (attempted.has(p) || attempts >= 20) return;
      attempted.add(p);
      attempts += 1;
      try {
        d.fs.unlinkSync(p);
        pendingTmpCleanup.delete(p);
      } catch (_e) {
        failed += 1;
        notePendingTmp(p);
      }
    };
    for (const p of [...pendingTmpCleanup]) tryDelete(p);
    status.tmpCleanupPending = pendingTmpCleanup.size;
    // Кап: больше 20 наших кадров в tmpDir — старейшие добиваем тем же
    // ограниченным проходом (скан каталога — только когда повтор due).
    try {
      if (d.fs && typeof d.fs.readdirSync === 'function' && typeof d.tmpDir === 'function') {
        const dir = d.tmpDir();
        const frames = d.fs
          .readdirSync(dir)
          .filter((name) =>
            /^ocr-result-screen(?:-\d+-[a-z0-9]+)?(?:-probe)?(?:-[a-z0-9]+)?\.(?:png|jpe?g)$/i /* П29TI29-TI02 */
              .test(String(name)),
          )
          .map((name) => {
            const full = dir.replace(/[\\/]+$/, '') + '/' + name;
            let mtime = 0;
            try {
              mtime = d.fs.statSync(full).mtimeMs || 0;
            } catch (_e) {
              mtime = 0;
            }
            return { full, mtime };
          })
          .sort((a, b) => a.mtime - b.mtime);
        for (const f of frames.slice(0, Math.max(0, frames.length - 20))) tryDelete(f.full);
        status.tmpCleanupPending = pendingTmpCleanup.size;
      }
    } catch (e) {
      log('[a13] tmp cap scan: ' + (e && e.message));
    }
    if (failed)
      log(
        '[a13] tmp cleanup: не удалено кадров: ' +
          failed +
          ', в очереди ' +
          pendingTmpCleanup.size +
          ' (повтор через 15 с)',
      );
  }
  // П23S-BE05: запись кадра помечается, чтобы catch не называл ENOSPC ошибкой распознавания.
  async function writeFrame(framePath, buf) {
    // П29TI29-TI02: кадр экрана — эксклюзивно wx + 0600, пред-подсаженный
    // симлинк по имени кадр не получит; EEXIST — следующее crypto-имя.
    let target = String(framePath);
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        if (d.fs.promises?.writeFile)
          await d.fs.promises.writeFile(target, buf, { flag: 'wx', mode: 0o600 });
        else d.fs.writeFileSync(target, buf, { flag: 'wx', mode: 0o600 });
        return target;
      } catch (e) {
        if (e && e.code === 'EEXIST' && attempt < 7) {
          const suffix = '-' + require('node:crypto').randomBytes(8).toString('hex');
          target = String(framePath).replace(/(\.[a-z0-9]+)$/i, suffix + '$1');
          if (target === String(framePath)) target = String(framePath) + suffix;
          continue;
        }
        if (e && typeof e === 'object') e.frameWrite = true;
        throw e;
      }
    }
    throw new Error('frame-write: не удалось подобрать свободное имя кадра');
  }
  let lastFrameSignature = null;
  // SPEED230: probe промахнулся по статичному кадру — следующий опрос того же кадра делает full OCR (страховка точности probe-гейта).
  let probeMissSig = null;
  let probeMissFullChecked = false;
  // П29PV29-PV10: промахи probe на анимированном кадре (подпись каждый
  // опрос новая) считаются: после 3 близких промахов (score>=2) —
  // принудительный full OCR, с кулдауном 60 с после проверенного full.
  let probeMissCount = 0;
  let lastForcedFullAt = 0;
  let probeMissStreakVA = 0; // ПDH0426D16-VA01 серия «не результат» для backoff захвата
  let lastProbeMissAtVA = 0; // ПDH0426D16-VA01
  function noteProbeMissVA(now) {
    probeMissStreakVA += 1;
    lastProbeMissAtVA = now;
  } // ПDH0426D16-VA01
  function resetProbeBackoffVA() {
    probeMissStreakVA = 0;
    lastProbeMissAtVA = 0;
  } // ПDH0426D16-VA01 маркеры результата/статичный кадр/успех

  function settings() {
    // ПDJ3-230: без getStore / при бросающем getStore — пустые настройки.
    try {
      const store = typeof d.getStore === 'function' ? d.getStore() : null;
      return (store && typeof store === 'object' && store.settings) || {};
    } catch (e) {
      log('[a13] settings: ' + (e && e.message));
      return {};
    }
  }
  function saveQuiet() {
    try {
      if (typeof d.saveStore === 'function') d.saveStore();
      return true;
    } catch (e) {
      log('[a13] save: ' + (e && e.message));
      return false;
    }
  }
  function enabled() {
    // JC27-230: бросающий getter ocrResultPopup — выключено, не throw.
    try {
      return settings().ocrResultPopup === true;
    } catch (e) {
      log('[a13] enabled: ' + (e && e.message));
      return false;
    }
  }
  // EW19-230: rzucajacy getStore = pusty store, nie throw w state/wn8.
  function safeStore() {
    try {
      const st = typeof d.getStore === 'function' ? d.getStore() : null;
      return st && typeof st === 'object' && !Array.isArray(st) ? st : null;
    } catch (e) {
      log('[a13] store: ' + (e && e.message));
      return null;
    }
  }

  function knownTankNames() {
    try {
      return typeof d.knownTankNames === 'function' ? d.knownTankNames() || [] : [];
    } catch (e) {
      log('[a13] tank names: ' + (e && e.message));
      return [];
    }
  }

  // Один цикл: решение → захват → OCR → детект → предварительная запись + попап. Ошибка любого шага — честный статус, main не падает.
  async function captureOnce(nowMs) {
    // GA20-230: абсурдный nowMs (1e308) — реальное время, не RangeError в toISOString.
    const now =
      typeof nowMs === 'number' &&
      Number.isFinite(nowMs) &&
      nowMs > 0 &&
      nowMs <= Date.now() + 86400000
        ? nowMs
        : Date.now();
    const decision = A13.captureDecision(
      {
        enabled: enabled(),
        gameRunning: (() => {
          try {
            return typeof d.isGameRunning === 'function' ? !!d.isGameRunning() : false;
          } catch (e) {
            log('[a13] isGameRunning: ' + (e && e.message));
            return false;
          }
        })(),
        inFlight: inFlight,
        screenLocked: (() => {
          try {
            return typeof d.isScreenLocked === 'function' ? !!d.isScreenLocked() : false;
          } catch (e) {
            log('[a13] isScreenLocked: ' + (e && e.message));
            return false;
          }
        })(), // ED02-230
        lastSuccessAt: lastSuccessAt,
        probeMissStreak: probeMissStreakVA, // ПDH0426D16-VA01
        lastProbeMissAt: lastProbeMissAtVA, // ПDH0426D16-VA01
      },
      now,
    );
    status.enabled = enabled();
    status.lastCheckAt = new Date(now).toISOString();
    if (!decision.capture) {
      status.message = decision.reason;
      return { ok: false, reason: decision.reason };
    }
    inFlight = true; // флаг синхронно до await — повторный вход закрыт
    const gen = stopGeneration;
    const tmpPaths = []; // SPEED230: probe + full кадры, оба удаляются
    let frameDeleteClaim = false; /* П26EF-UK06 фраза об удалении — по факту чистки */
    try {
      /* П26EF-UK01: владелец кадра — безопасным снимком внутри
         try/finally; сбой store не вешает inFlight навсегда. */
      const captureStore = safeStore();
      if (!captureStore) {
        status.message = 'Не удалось прочитать состояние приложения — распознавание пропущено.';
        return { ok: false, reason: 'store-unavailable' };
      }
      const safeField = (obj, key) => {
        try {
          return obj ? obj[key] : null;
        } catch (_e) {
          return null;
        }
      };
      const captureAccount = safeField(captureStore, 'account');
      const captureAccountId = safeField(captureAccount, 'account_id');
      const curAccountAtCapture =
        typeof captureAccountId === 'number' || typeof captureAccountId === 'string'
          ? String(captureAccountId)
              .trim()
              .replace(/^0+(?=\d)/, '')
          : null;
      const captureNickRaw = safeField(captureAccount, 'nickname');
      const captureSettings = safeField(captureStore, 'settings');
      const captureSettingsNick = safeField(captureSettings, 'nickname');
      const curNickAtCapture =
        typeof captureNickRaw === 'string' && captureNickRaw.trim()
          ? captureNickRaw.trim()
          : typeof captureSettingsNick === 'string'
            ? captureSettingsNick.trim()
            : '';
      const captureRegionRaw = safeField(captureAccount, 'region');
      const curRegionAtCapture =
        typeof captureRegionRaw === 'string'
          ? captureRegionRaw
              .trim()
              .toLowerCase()
              .replace(/^com$/, 'na') /* П26EF-UK05 канон региона */
          : null;
      const captureSession = safeField(captureStore, 'session');
      const captureSessionAt = safeField(captureSession, 'startedAt');
      const curSessionAtCapture = typeof captureSessionAt === 'string' ? captureSessionAt : null;
      // SHOT230: сначала окно игры (личные окна в кадр не попадают), экран монитора игры — только если окна игры в источниках нет (эксклюзивный полноэкранный режим); вид источника честно в статус. ПPERF230: getSources без таймаута вешал inFlight навсегда;
      // кап 10 с + бэкофф 30 с, поздний результат игнорируется.
      // ПDH0339D16-UK06 sweep: откат часов backoff не вешает.
      if (captureTimeoutAt && now - captureTimeoutAt >= 0 && now - captureTimeoutAt < 30000) {
        status.message = 'Захват экрана завис — пауза перед повторной попыткой.';
        return { ok: false, reason: 'capture-timeout-backoff' };
      }
      // Двухфазный захват (QG01+VA01): одно перечисление probe-размера
      // 960px для окон/экранов на тик; полный размер — только при маркерах
      // результата/статике, для выбранного типа источника, тот же id.
      const getSourcesQG = async (typesQG, thumbQG) => {
        let captureTimer = null;
        try {
          return await Promise.race([
            Promise.resolve().then(() =>
              d.desktopCapturer.getSources({ types: typesQG, thumbnailSize: thumbQG }),
            ),
            new Promise((_resolve, reject) => {
              captureTimer = setTimeout(() => {
                captureTimeoutAt = Date.now();
                reject(new Error('desktopCapturer timeout'));
              }, 10000);
              if (captureTimer.unref) captureTimer.unref();
            }),
          ]);
        } finally {
          clearTimeout(captureTimer);
        }
      };
      const fetchSourcesVA = async (typesVA, sizeVA) => await getSourcesQG(typesVA, sizeVA); // ПDH0426D16-VA01 одно место перечисления: в бою одно перечисление на тик, полное — только при маркерах/статике
      const probeSourcesQG = await fetchSourcesVA(['window', 'screen'], {
        width: Shot230.OCR_PROBE_WIDTH,
        height: 600,
      }); // ПDH0426D16-VA01 probe-кадр сразу 960px, полный размер в бою не запрашивается
      // ПА13-СВЕРКА230: тоггл выключили во время захвата/OCR — consent отозван: ни записи, ни попапа, ни экономики.
      if (!enabled() || gen !== stopGeneration) {
        status.enabled = false;
        status.message = 'Мгновенный попап по экрану результатов выключен.';
        return { ok: false, reason: 'disabled-during-capture' };
      }
      // Экран игры по display_id, а не первый попавшийся (ПА13 п.6).
      const gameDisplayId = typeof d.gameDisplayId === 'function' ? d.gameDisplayId() : null;
      const probeWindowQG = Shot230.pickGameWindowSource(probeSourcesQG);
      const windowSrc = probeWindowQG; // ПDH0426D16-VA01
      const src = probeWindowQG || A13.pickCaptureSource(probeSourcesQG, gameDisplayId); // ПDH0426D16-VA01
      if (!src) {
        status.lastCaptureOk = false;
        status.message =
          'Не удалось определить окно/экран игры — чужой экран не снимаем. ' +
          'При нескольких мониторах нужен видимый источник окна игры.'; // DH0644-VK02
        noteProbeMissVA(now); // ПDH0426D16-VA01 повторный no-source тоже под backoff
        return { ok: false, reason: 'no-source' };
      }
      status.sourceKind = windowSrc ? 'window' : 'screen';
      status.lastCaptureAt = new Date(now).toISOString();
      // Неизменный кадр не гоняем через OCR каждые 5 с: подпись по сэмплу bitmap дешевле распознавания на порядки, мгновенность попапа не страдает — экран результатов отличается от боя.
      const bitmap = typeof src.thumbnail.toBitmap === 'function' ? src.thumbnail.toBitmap() : null;
      // SHOT230: чёрный/пустой/однотонный кадр — честный отказ до OCR.
      const quality = Shot230.frameQuality(bitmap);
      if (!quality.ok) {
        status.lastCaptureOk = false;
        status.message = quality.message;
        noteProbeMissVA(now); // ПDH0426D16-VA01
        return { ok: false, reason: quality.reason };
      }
      const sig = A13.frameSignature(bitmap);
      const staticFullCheck =
        sig && sig === lastFrameSignature && sig === probeMissSig && !probeMissFullChecked;
      if (sig && sig === lastFrameSignature && !staticFullCheck) {
        resetProbeBackoffVA(); // ПDH0426D16-VA01 статичный кадр сбрасывает серию
        status.message = 'Экран не изменился — распознавание пропущено.';
        return { ok: false, reason: 'unchanged-frame' };
      }
      if (staticFullCheck) probeMissFullChecked = true;
      // SPEED230 probe-гейт: уменьшенный кадр 960px JPEG распознаётся первым; full OCR 1920 PNG — только при маркерах результата. Боевой кадр (меняется каждый опрос) full OCR не гоняет, опрос 2с не грузит игру. Нет resize у источника — сразу full, как
      // раньше. Промах probe по статичному кадру страхует staticFullCheck.
      const thumb = src.thumbnail;
      const thumbWidth = typeof thumb.getSize === 'function' ? (thumb.getSize() || {}).width : null;
      let probeParsed = null; // П26DX-230 TL06
      const forcedFullCheck = probeMissCount >= 3 && now - lastForcedFullAt >= 60000;
      let fullSizeVA = null; // ПDH0426D16-VA01
      try {
        fullSizeVA = typeof d.thumbnailSize === 'function' ? d.thumbnailSize() : null;
      } catch (_e) {
        fullSizeVA = null;
      } // ПDH0426D16-VA01
      const probeIsFullVA = !!(
        fullSizeVA &&
        Number.isFinite(fullSizeVA.width) &&
        fullSizeVA.width <= Shot230.OCR_PROBE_WIDTH
      ); // ПDH0426D16-VA01 маленький дисплей: probe-кадр и есть полный
      const canProbe =
        !staticFullCheck &&
        !forcedFullCheck &&
        !probeIsFullVA &&
        (typeof thumb.toJPEG === 'function' || typeof thumb.resize === 'function'); // ПDH0426D16-VA01
      if (canProbe) {
        let probePath = String(d.tmpImagePath()).replace(/\.png$/i, '-probe.jpg');
        tmpPaths.push(probePath);
        const probeBuf =
          Number.isFinite(thumbWidth) &&
          thumbWidth > Shot230.OCR_PROBE_WIDTH &&
          typeof thumb.resize === 'function'
            ? thumb.resize({ width: Shot230.OCR_PROBE_WIDTH }).toJPEG(85)
            : thumb.toJPEG(85); // ПDH0426D16-VA01
        probePath = await writeFrame(probePath, probeBuf);
        tmpPaths.push(probePath); // ПPERF230 + П23S-BE05 + П29TI29-TI02
        if (!enabled() || gen !== stopGeneration) {
          /* П26EF-UK08 согласие перед probe OCR */
          status.enabled = false;
          status.message = 'Мгновенный попап по экрану результатов выключен.';
          return { ok: false, reason: 'disabled-during-ocr' };
        }
        const probe = await d.ocrRecognizeText(probePath);
        if (!enabled() || gen !== stopGeneration) {
          status.enabled = false;
          status.message = 'Мгновенный попап по экрану результатов выключен.';
          return { ok: false, reason: 'disabled-during-ocr' };
        }
        if (probe && probe.paramsOk === false) {
          status.lastCaptureOk = false;
          status.message = 'OCR не применил параметры распознавания — запись не делаем.';
          noteProbeMissVA(now); // ПDH0426D16-VA01
          return { ok: false, reason: 'ocr-params-failed' };
        }
        probeParsed = A13.parseResultScreen(probe && probe.text, {
          knownTankNames: knownTankNames(),
          ocrConfidence: probe ? probe.confidence : null,
        });
        if (Shot230.probeLooksLikeResult(probe && probe.text)) {
          probeMissCount = 0;
          resetProbeBackoffVA(); // ПDH0426D16-VA01 маркеры результата сбрасывают серию
        }
        if (!Shot230.probeLooksLikeResult(probe && probe.text)) {
          // П29PV29-PV10: близкий промах (2 маркера из 3) на меняющемся
          // кадре — счётчик к принудительному full, не вечный probe.
          if (Shot230.probeMarkerScore(probe && probe.text) >= 2) {
            probeMissCount += 1;
          } else {
            probeMissCount = 0;
          }
          // EY05-230: пустой/короткий probe на статичном кадре — тоже
          // промах probe: подпись ставим всегда, иначе staticFullCheck
          // никогда не срабатывал и full OCR статичного экрана
          // результатов не запускался, пока кадр не изменится.
          lastFrameSignature = sig;
          probeMissSig = sig;
          probeMissFullChecked = false;
          // DH0644-VK08: содержательный кадр не результата (ангар) после
          // записанного боя — свидетельство смены экрана между боями.
          /* DH0846D16-ZN03: транзиентный кадр того же экрана (OCR-глитч,
             оверлей чата) в первые 2 минуты после записи ангаром не
             считается: новый бой физически не успевает пройти, дедуп
             того же отпечатка не снимается. */
          if (
            lastSuccessAt &&
            now - lastSuccessAt >= 120000 &&
            probe &&
            typeof probe.text === 'string' &&
            probe.text.trim().length >= 10
          )
            sawNonResultSinceSuccess = true;
          status.message = 'Экрана результатов пока нет — ждём конец боя.';
          noteProbeMissVA(now); // ПDH0426D16-VA01
          return { ok: false, reason: 'probe-not-result' };
        }
      }
      let fullSrcVA = src; // ПDH0426D16-VA01
      if (!probeIsFullVA) {
        // ПDH0426D16-VA01 полное перечисление только при маркерах результата/статике/forced, не в бою
        const fullSourcesVA = await fetchSourcesVA(
          [windowSrc ? 'window' : 'screen'],
          fullSizeVA || d.thumbnailSize(),
        ); // ПDH0426D16-VA01
        if (!enabled() || gen !== stopGeneration) {
          status.enabled = false;
          status.message = 'Мгновенный попап по экрану результатов выключен.';
          return { ok: false, reason: 'disabled-during-capture' };
        }
        const sameIdVA = (Array.isArray(fullSourcesVA) ? fullSourcesVA : []).find(
          (x) => x && String(x.id) === String(src.id),
        ); // ПDH0426D16-VA01
        fullSrcVA =
          sameIdVA ||
          (windowSrc ? Shot230.pickGameWindowSource(fullSourcesVA) : null) ||
          A13.pickCaptureSource(fullSourcesVA, gameDisplayId) ||
          src; // ПDH0426D16-VA01 полный источник пропал — probe-кадр честнее потери попапа
      }
      let tmpPath = d.tmpImagePath();
      tmpPaths.push(tmpPath);
      const fullBuf = fullSrcVA.thumbnail.toPNG(); // ПDH0426D16-VA01
      tmpPath = await writeFrame(tmpPath, fullBuf);
      tmpPaths.push(tmpPath); // ПPERF230 + П23S-BE05 + П29TI29-TI02
      if (!enabled() || gen !== stopGeneration) {
        /* П26EF-UK08 согласие перед full OCR */
        status.enabled = false;
        status.message = 'Мгновенный попап по экрану результатов выключен.';
        return { ok: false, reason: 'disabled-during-ocr' };
      }
      const ocr = await d.ocrRecognizeText(tmpPath);
      if (!enabled() || gen !== stopGeneration) {
        // GR16-230
        status.enabled = false;
        status.message = 'Мгновенный попап по экрану результатов выключен.';
        return { ok: false, reason: 'disabled-during-ocr' };
      }
      // П29PV29-PV09: подпись кадра НЕ фиксируем до проверок paramsOk/
      // парсинга/консенсуса/уверенности цифр: transient-отказ не
      // блокирует повторный full OCR того же статичного экрана.
      // SHOT230: уверенность OCR реально доходит до гейта записи
      // (раньше не передавалась — low-confidence становился записью);
      // сбой параметров OCR — честный отказ, текст мог быть с чужим
      // whitelist.
      if (ocr && ocr.paramsOk === false) {
        status.lastCaptureOk = false;
        status.message = 'OCR не применил параметры распознавания — запись не делаем.';
        return { ok: false, reason: 'ocr-params-failed' };
      }
      const parsed = A13.parseResultScreen(ocr && ocr.text, {
        knownTankNames: knownTankNames(),
        ocrConfidence: ocr ? ocr.confidence : null,
      });
      if (!parsed.isResult) {
        // П29PV29-PV09/PV10: full после промаха probe честно проверил
        // кадр — подпись фиксируем и счётчик промахов сбрасываем с
        // кулдауном; probe видел результат, а full нет — transient,
        // подпись не фиксируем, следующий опрос повторит full.
        if (staticFullCheck || forcedFullCheck || !canProbe) {
          if (ocr && typeof ocr.text === 'string' && ocr.text.trim().length >= 10)
            lastFrameSignature = sig;
          if (forcedFullCheck) {
            lastForcedFullAt = now;
            probeMissCount = 0;
          }
        }
        if (lastSuccessAt && now - lastSuccessAt >= 120000) sawNonResultSinceSuccess = true; // DH0644-VK08 /* DH0846D16-ZN03 тот же порог, что probe-путь */
        status.lastCaptureOk = false;
        status.message = parsed.detectReason + '. Попап покажет API после боя.';
        noteProbeMissVA(now); // ПDH0426D16-VA01
        return { ok: false, reason: 'not-result', parsed: parsed };
      }
      // П26DX-230 (TL06): consensusNumbers реально в потоке — probe и
      // full одного Tesseract сверяются по числовым полям; спор полей
      // честно в статус, запись — по full-кадру, high не фабрикуется.
      if (probeParsed && probeParsed.isResult) {
        const fieldsOf = (x) => ({
          damage: x.damage,
          credits: x.credits,
          xp: x.xp,
          frags: x.frags,
        });
        const cons = OcrConsensus230.consensusNumbers([fieldsOf(probeParsed), fieldsOf(parsed)]);
        status.ocrConsensusConflicts = Object.keys(cons).filter(
          (k) => cons[k].votes >= 2 && cons[k].agreed < 2,
        );
        /* DH0846D16-ZN04: консенсус сверяет не только цифры — исход и
           танк тоже: известное против известного при расхождении тот
           же ocr-consensus-conflict, неизвестное поле спора не создаёт. */
        const outcomeOfZN = (x) =>
          x.result === 'win' || x.result === 'loss' || x.result === 'draw'
            ? x.result
            : typeof x.win === 'boolean'
              ? x.win
                ? 'win'
                : 'loss'
              : null;
        const probeOutcomeZN = outcomeOfZN(probeParsed);
        const fullOutcomeZN = outcomeOfZN(parsed);
        if (probeOutcomeZN && fullOutcomeZN && probeOutcomeZN !== fullOutcomeZN)
          status.ocrConsensusConflicts.push('result');
        const tankOfZN = (x) =>
          typeof x.tank === 'string' && x.tank.trim()
            ? x.tank
                .trim()
                .toLowerCase()
                .replace(
                  /[а-яёіїєґ]/g,
                  (c) =>
                    ({
                      а: 'a',
                      б: 'b',
                      в: 'v',
                      г: 'g',
                      д: 'd',
                      е: 'e',
                      ё: 'e',
                      ж: 'zh',
                      з: 'z',
                      и: 'i',
                      й: 'y',
                      к: 'k',
                      л: 'l',
                      м: 'm',
                      н: 'n',
                      о: 'o',
                      п: 'p',
                      р: 'r',
                      с: 's',
                      т: 't',
                      у: 'u',
                      ф: 'f',
                      х: 'kh',
                      ц: 'ts',
                      ч: 'ch',
                      ш: 'sh',
                      щ: 'shch',
                      ъ: '',
                      ы: 'y',
                      ь: '',
                      э: 'e',
                      ю: 'yu',
                      я: 'ya',
                      і: 'i',
                      ї: 'yi',
                      є: 'ye',
                      ґ: 'g',
                    })[c] ?? c,
                )
                .replace(/(?<![\p{L}\d])obekt(?![\p{L}\d])/gu, 'object')
                .replace(/(?<![\p{L}\d])ob(?=[\s\-_.()/_]*\d)/gu, 'obj')
                .replace(/[\s\-_.()[\]]+/g, '')
            : null; /* DH1334D16-ZDL05 транслитерация ядра: ИС-7 == IS-7, Об. 704 == Obj. 704 */
        const probeTankZN = tankOfZN(probeParsed);
        const fullTankZN = tankOfZN(parsed);
        if (probeTankZN && fullTankZN && probeTankZN !== fullTankZN)
          status.ocrConsensusConflicts.push('tank');
      } else {
        status.ocrConsensusConflicts = [];
      }
      // DH0644-VK05 (остаток TL06): спор probe и full по цифре — не
      // запись/экономика/попап как факт: два чтения одного экрана
      // разошлись, честный отказ, итог покажет API.
      if (status.ocrConsensusConflicts.length) {
        status.lastCaptureOk = false;
        status.message =
          'OCR прочитал экран неоднозначно (probe и full разошлись: ' /* DH0846D16-ZN04 спор не только по цифрам */ +
          status.ocrConsensusConflicts.join(', ') +
          ') — запись не делаем, итог покажет API.';
        return { ok: false, reason: 'ocr-consensus-conflict', parsed: parsed };
      }
      // DH0644-VK04: уверенность именно слов-цифр доходит до гейта:
      // подписи уверенные, а цифры нет — число фактом не становится.
      const digitConf = A13.digitWordConfidence(parsed, ocr && ocr.words);
      if (digitConf != null && digitConf < A13.OCR_CONFIDENCE_THRESHOLD) {
        status.lastCaptureOk = false;
        status.message = 'OCR прочитал цифры боя неуверенно — запись не делаем, итог покажет API.';
        return { ok: false, reason: 'low-digit-confidence', parsed: parsed };
      }
      const fp = A13.preliminaryFingerprint(parsed);
      const store = d.getStore();
      // ПА13-СВЕРКА230: тот же бой после cooldown (кадр изменился от
      // анимации/курсора) не записывается вторым: дедуп по fingerprint
      // последней записи + времени, окно — TTL предварительной записи.
      // Другой бой между ними (иной fingerprint последней записи) дедуп
      // не блокирует; после рестарта работает по сохранённой записи.
      const prevList = Array.isArray(store.preliminaryBattles) ? store.preliminaryBattles : [];
      // AO52: экран результатов может висеть дольше TTL; точный
      // fingerprint (с кредитами до единицы) — тот же бой и через 31 мин.
      const dupWindowMs = 30 * 60 * 1000; /* П26EF-UK04 окно того же экрана, не 12 часов */
      // DH1504-IY07: дедуп по fingerprint всех записей окна TTL, а не
      // только последней: экран A после B — тот же бой, не третий.
      // П25CS-QH04: ядро отпечатка без кредитов/танка; известный
      // конфликт этих полей — другой бой, неизвестное поле — тот же.
      const tankNorm = (v) =>
        typeof v === 'string' && v.trim()
          ? v
              .trim()
              .toLowerCase()
              .replace(
                /[а-яёіїєґ]/g,
                (c) =>
                  ({
                    а: 'a',
                    б: 'b',
                    в: 'v',
                    г: 'g',
                    д: 'd',
                    е: 'e',
                    ё: 'e',
                    ж: 'zh',
                    з: 'z',
                    и: 'i',
                    й: 'y',
                    к: 'k',
                    л: 'l',
                    м: 'm',
                    н: 'n',
                    о: 'o',
                    п: 'p',
                    р: 'r',
                    с: 's',
                    т: 't',
                    у: 'u',
                    ф: 'f',
                    х: 'kh',
                    ц: 'ts',
                    ч: 'ch',
                    ш: 'sh',
                    щ: 'shch',
                    ъ: '',
                    ы: 'y',
                    ь: '',
                    э: 'e',
                    ю: 'yu',
                    я: 'ya',
                    і: 'i',
                    ї: 'yi',
                    є: 'ye',
                    ґ: 'g',
                  })[c] ?? c,
              )
              .replace(/(?<![\p{L}\d])obekt(?![\p{L}\d])/gu, 'object')
              .replace(/(?<![\p{L}\d])ob(?=[\s\-_.()/_]*\d)/gu, 'obj')
              .replace(/[\s\-_.()[\]]+/g, '')
          : null; /* DH1334D16-ZDL05 дедуп того же экрана — та же транслитерация */
      const compat = (credits, tank) =>
        (credits == null || parsed.credits == null || credits === parsed.credits) &&
        (!tankNorm(tank) || !tankNorm(parsed.tank) || tankNorm(tank) === tankNorm(parsed.tank));
      const curAccount =
        store.account &&
        (typeof store.account.account_id === 'number' ||
          typeof store.account.account_id === 'string')
          ? String(store.account.account_id)
              .trim()
              .replace(/^0+(?=\d)/, '')
          : null; // П25DE-RL07
      // П26DX-230 (TM01): сверка владельца кадра перед записью.
      const curRegionNow =
        store.account && typeof store.account.region === 'string'
          ? store.account.region.trim().toLowerCase().replace(/^com$/, 'na') /* П26EF-UK05 */
          : null;
      const curSessionNow =
        store.session && typeof store.session.startedAt === 'string'
          ? store.session.startedAt
          : null;
      if (
        curAccount !== curAccountAtCapture ||
        curRegionNow !== curRegionAtCapture ||
        curSessionNow !== curSessionAtCapture
      ) {
        status.message =
          'Аккаунт или сессия сменились во время распознавания — бой не записан, итог покажет API.';
        return { ok: false, reason: 'account-changed-during-ocr' };
      }
      // П29QY29-QY01/QY02: владелец записи доказуем до записи: битый
      // account_id не становится NaN/округлённым, уверенный чужой ник
      // экрана не пишется своему аккаунту (экономика/тост — тоже нет).
      const strictAccountId = curAccount ? normalizeId(curAccount) : null;
      if (curAccount && strictAccountId == null) {
        status.lastCaptureOk = false;
        status.message =
          'Идентификатор аккаунта в приложении повреждён — бой с экрана не записан, итог покажет API.';
        return { ok: false, reason: 'account-id-invalid', parsed: parsed };
      }
      if (screenOwnerVerdict(ocr && ocr.text, curNickAtCapture, knownTankNames()) === 'foreign') {
        status.lastCaptureOk = false;
        status.message =
          'На экране результатов ник другого аккаунта — бой не записан своему аккаунту, итог покажет API.';
        return { ok: false, reason: 'foreign-screen-nickname', parsed: parsed };
      }
      /* П26EF-UK03: дедуп по совместимости полей, не равенству
         отпечатка: известное против неизвестного — тот же бой,
         конфликт известных — другой; медали — подмножество. */
      const compatEntry = (e) => {
        if (!e || typeof e !== 'object') return false;
        const winE = typeof e.win === 'boolean' ? e.win : e.result === 'draw' ? null : undefined;
        if (winE !== undefined && typeof parsed.win === 'boolean' && winE !== parsed.win)
          return false;
        if (e.result && parsed.result && e.result !== parsed.result) return false;
        let knownEqual = 0;
        for (const k of ['damage', 'frags', 'xp', 'credits']) {
          const a = e[k];
          const b = parsed[k];
          if (typeof a === 'number' && typeof b === 'number') {
            if (a !== b) return false;
            knownEqual += 1;
          }
        }
        if (!compat(e.credits, e.tank)) return false;
        // П28KV28-KX02: медали совместимости — по группам ru/en/uk, не по написанию.
        const medalKey = (x) => A13.canonicalMedalGroup(String(x));
        const medalsE = Array.isArray(e.medals) ? e.medals.map(medalKey) : [];
        const medalsP = Array.isArray(parsed.medals) ? parsed.medals.map(medalKey) : [];
        const subset = (xs, ys) => xs.every((x) => ys.includes(x));
        if (
          medalsE.length &&
          medalsP.length &&
          !subset(medalsE, medalsP) &&
          !subset(medalsP, medalsE)
        )
          return false;
        return knownEqual >= 2;
      };
      const canonRegion = (v) =>
        typeof v === 'string' && v.trim() ? v.trim().toLowerCase().replace(/^com$/, 'na') : null;
      const ownerProven = (accountId, region) =>
        curAccount != null &&
        curRegionNow != null &&
        accountId != null &&
        String(accountId)
          .trim()
          .replace(/^0+(?=\d)/, '') === curAccount &&
        canonRegion(region) === curRegionNow; // ПDH0426D16-UZ04 владелец доказан только парой id+регион
      const sameAsPrev =
        // DH0644-VK08: промежуточный ангар между одинаковыми цифрами —
        // другой бой, дедуп того же экрана не применяется.
        !sawNonResultSinceSuccess &&
        fp != null &&
        ((fp === lastFingerprint &&
          ownerProven(lastFingerprintAccount, lastFingerprintRegion) && // ПDH0426D16-UZ04 тот же id другого региона — не дубль
          now - lastSuccessAt >= 0 &&
          now - lastSuccessAt < dupWindowMs &&
          (!lastPrelimCompat || compat(lastPrelimCompat.credits, lastPrelimCompat.tank))) ||
          prevList.some((e) => {
            const at = e?.at ? Date.parse(e.at) : NaN;
            return (
              e &&
              ownerProven(e.accountId, e.region) && // ПDH0426D16-UZ04 legacy без владельца и чужой регион не блокируют бой
              (e.fingerprint === fp || compatEntry(e)) &&
              compat(e.credits, e.tank) &&
              Number.isFinite(at) &&
              now - at >= 0 &&
              now - at < dupWindowMs
            );
          }));
      if (sameAsPrev) {
        lastFrameSignature = sig; // П29PV29-PV09: содержательный результат — кадр обработан
        status.message = 'Тот же экран результатов — повторно не записываем.';
        return { ok: false, reason: 'duplicate' };
      }
      // ПH34-230: штамп записи — не раньше реального момента захвата:
      // инжектированный/уехавший назад clock (now=1970 в тестах, битые
      // часы) не хоронит бой в прошлом и не отменяет запись целиком;
      // дедуп/cooldown при этом считаются по now, как раньше.
      const entry = A13.buildPreliminaryEntry(
        parsed,
        new Date(
          now >= Date.UTC(2014, 0, 1) ? Math.min(now, Date.now()) : Date.now(),
        ).toISOString() /* П26EF-UK04 будущий now не хоронит запись */,
      );
      if (!entry) {
        status.lastCaptureOk = false;
        status.message =
          parsed.confidence === 'low'
            ? 'OCR прочитал экран неуверенно — цифры не записываем, итог покажет API.'
            : 'Экран результатов распознан неполно — запись не делаем.';
        return { ok: false, reason: 'invalid-entry', parsed: parsed };
      }
      lastFrameSignature = sig; // П29PV29-PV09: все transient-гейты пройдены
      probeMissCount = 0;
      if (strictAccountId != null) entry.accountId = strictAccountId; // П25DE-RL07+П29QY29-QY02 строгий владелец
      if (curRegionAtCapture) entry.region = curRegionAtCapture; // П26DX-230 (TM01)
      const prevPreliminary = Array.isArray(store.preliminaryBattles)
        ? store.preliminaryBattles.slice()
        : store.preliminaryBattles;
      if (!Array.isArray(store.preliminaryBattles)) store.preliminaryBattles = [];
      A13.expirePreliminary(store.preliminaryBattles, now);
      store.preliminaryBattles = store.preliminaryBattles.concat([entry]).slice(-100);
      // П28JP-KA06: снимок состояния до мутаций — откат при сбое save честный целиком.
      const prevCaptureState = { lastSuccessAt, sawNonResultSinceSuccess, lastFingerprint, lastFingerprintAccount, lastFingerprintRegion, lastPrelimCompat, lastResultAt: status.lastResultAt }; // biome-ignore format: лимит модуля
      lastSuccessAt = now;
      resetProbeBackoffVA(); // ПDH0426D16-VA01 успех сбрасывает серию
      sawNonResultSinceSuccess = false; // DH0644-VK08
      lastFingerprint = fp;
      lastFingerprintAccount = curAccount;
      lastFingerprintRegion = curRegionNow; // ПDH0426D16-UZ04
      lastPrelimCompat = { credits: parsed.credits, tank: parsed.tank }; // П25CS-QH04
      status.lastResultAt = entry.at;
      status.lastCaptureOk = true;
      status.message =
        'Скриншот ' +
        (status.sourceKind === 'window' ? 'окна игры' : 'экрана игры') +
        ' снят и распознан локально, попап показан предварительно.'; /* П26EF-UK06 */
      frameDeleteClaim = true;
      // ПDJ3-230: сначала save, потом экономика — throw save не
      // считает экономику за несохранённый бой; список откатывается.
      try {
        d.saveStore();
      } catch (e) {
        // П28JP-KA06: несохранённый бой не оставляет флаг/время успеха,
        // свидетельство ангара и дедуп прежнего боя восстанавливаются.
        store.preliminaryBattles = prevPreliminary;
        lastSuccessAt = prevCaptureState.lastSuccessAt;
        sawNonResultSinceSuccess = prevCaptureState.sawNonResultSinceSuccess;
        lastFingerprint = prevCaptureState.lastFingerprint;
        lastFingerprintAccount = prevCaptureState.lastFingerprintAccount;
        lastFingerprintRegion = prevCaptureState.lastFingerprintRegion;
        lastPrelimCompat = prevCaptureState.lastPrelimCompat;
        status.lastResultAt = prevCaptureState.lastResultAt;
        status.lastCaptureOk = false;
        frameDeleteClaim = false;
        lastFrameSignature = null; // retry того же кадра после save-fail
        throw e;
      }
      // Экономика П6: кредиты/опыт с экрана — предварительная запись
      // экономики, официальную статистику не трогает.
      if (entry.credits != null && typeof d.addEconomyEntry === 'function') {
        try {
          d.addEconomyEntry(entry);
          saveQuiet(); // экономика тоже на диск; сбой не отменяет бой
        } catch (e) {
          log('[a13] economy: ' + (e && e.message));
        }
      }
      // ПCG7-230: сбой broadcast после сохранения не отменяет успешный
      // захват и тост.
      try {
        d.broadcast();
      } catch (e) {
        log('[a13] broadcast: ' + (e && e.message));
      }
      if (typeof d.showBattleToast === 'function') {
        try {
          d.showBattleToast({
            win: entry.win,
            loss:
              entry.result === 'loss'
                ? true
                : entry.result === 'win' || entry.result === 'draw'
                  ? false
                  : null,
            accountId: entry.accountId != null ? entry.accountId : null, // П28NH28DH NH02 исход и владелец предварительного боя
            battles: 1,
            damage: entry.damage,
            frags: entry.frags,
            xp: entry.xp,
            credits: entry.credits,
            tank: entry.tank || '',
            medals: entry.medals.map((name) => ({ name: name })),
            preliminary: true,
            preliminaryKey: entry.fingerprint
              ? String(entry.fingerprint) +
                '|' +
                String(entry.accountId ?? '') +
                '|' +
                String(entry.region ?? '')
              : null /* ПDH0526D16-VR09 владелец — пара аккаунт+регион, как дедуп UZ04 */,
            advice: null,
          });
        } catch (e) {
          log('[a13] toast: ' + e?.message); // AO56: успех не становится capture-failed
        }
      }
      return { ok: true, entry: entry };
    } catch (e) {
      // П23S-BE05: ошибка записи кадра называется честно, с подсказкой
      // про диск/права, а не «ошибкой распознавания».
      if (e && e.frameWrite) {
        const code = e.code || 'IO';
        status.message =
          'Не удалось записать кадр экрана на диск (' +
          code +
          '): проверьте место на диске и права на папку приложения. Распознавание не запускалось.';
        log('[a13] capture: ' + status.message);
        return { ok: false, reason: 'frame-write-failed', message: status.message };
      }
      status.message =
        'Распознавание экрана не удалось: ' + Shot230.scrubScreenshotText((e && e.message) || e); // П29QY29-QY07
      log('[a13] capture: ' + status.message);
      return { ok: false, reason: 'capture-failed', message: status.message };
    } finally {
      inFlight = false;
      for (const p of tmpPaths) {
        try {
          d.fs.unlinkSync(p);
          pendingTmpCleanup.delete(p);
        } catch (_e) {
          notePendingTmp(p); // П23S-BE05+П26DU-TB01: добьём ограниченным повтором, лог сводкой там
        }
      }
      retryTmpCleanup();
      if (frameDeleteClaim) {
        /* П26EF-UK06 статус по факту чистки кадра */
        const deferred = tmpPaths.filter((p) => pendingTmpCleanup.has(p)).length;
        status.message += deferred
          ? ' Кадр будет удалён повторной попыткой (отложено кадров: ' + deferred + ').'
          : ' Кадр удалён.';
      }
    }
  }

  function syncTimer() {
    const on = enabled();
    if (on && !timer) {
      timer = setInterval(() => {
        captureOnce().catch((e) => log('[a13] tick: ' + (e && e.message)));
      }, A13.CAPTURE_INTERVAL_MS);
      if (timer.unref) timer.unref();
      status.message = 'Ждём экран результатов боя (игра должна быть запущена).';
      // SPEED230: воркер греется при включении, не на первом бое.
      // Выключено — сюда не попадаем, прогревов ноль.
      if (typeof d.warmOcr === 'function') {
        try {
          const w = d.warmOcr();
          if (w && typeof w.catch === 'function')
            w.catch((e) => log('[a13] warm: ' + (e && e.message)));
        } catch (e) {
          log('[a13] warm: ' + (e && e.message));
        }
      }
    } else if (!on && timer) {
      clearInterval(timer);
      timer = null;
      status.message = 'Мгновенный попап по экрану результатов выключен.';
    }
    status.enabled = on;
  }
  function stop() {
    stopGeneration += 1; // GR16-230: незавершённый захват не пишет и не тостит
    if (timer) clearInterval(timer);
    timer = null;
    status.enabled = false;
  }

  function applySettings(s) {
    // ПCV7-230: null/битый store — честный отказ, не throw.
    const store = safeStore();
    if (!store) return false;
    try {
      if (!store.settings || typeof store.settings !== 'object' || Array.isArray(store.settings))
        store.settings = {};
    } catch (e) {
      log('[a13] applySettings store: ' + (e && e.message));
      return false;
    }
    // GA19/JC27-230: каждое поле читается один раз и безопасно —
    // getter false->строка не записывает не-boolean, бросающий
    // getter — отсутствующее поле, не throw.
    const get = (k) => {
      try {
        return s && typeof s === 'object' ? s[k] : undefined;
      } catch (e) {
        log('[a13] applySettings ' + k + ': ' + (e && e.message));
        return undefined;
      }
    };
    const snap = {
      ocrResultPopup: get('ocrResultPopup'),
      onboardingDone: get('onboardingDone'),
      onboardingStarted: get('onboardingStarted'),
    };
    if (typeof snap.ocrResultPopup === 'boolean') {
      store.settings.ocrResultPopup = snap.ocrResultPopup;
      syncTimer();
    }
    if (typeof snap.onboardingDone === 'boolean')
      store.settings.onboardingDone = snap.onboardingDone;
    if (typeof snap.onboardingStarted === 'boolean')
      store.settings.onboardingStarted = snap.onboardingStarted;
    return true;
  }

  const core = createA13MainCore({
    d: d,
    log: log,
    status: status,
    settings: settings,
    saveQuiet: saveQuiet,
    enabled: enabled,
    safeStore: safeStore,
  });

  return {
    captureOnce: captureOnce,
    diagnosticSnapshot: core.diagnosticSnapshot,
    cleanupStaleTmp: cleanupStaleTmp,
    reconcileApiBattle: core.reconcileApiBattle,
    syncTimer: syncTimer,
    stop: stop,
    applySettings: applySettings,
    state: core.state,
    wn8View: core.wn8View,
    timerRunning: () => !!timer,
  };
}

module.exports = { createA13: createA13 };
