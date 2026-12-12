// Blitz Stats — проводка раздела А13 (2.2.8, п.152/153/155) в main.
// Логика — в section-a13.js; здесь только захват экрана, таймер с
// владельцем и запись в store. Захват экрана: только при явном тоггле
// ocrResultPopup (дефолт ВЫКЛ — скриншот всего экрана без явного
// включения покупателя не делаем; пользователь одобрял автоскриншоты
// для себя, но продукт продаётся другим людям) и только пока игра
// запущена. Кадр пишется во временный файл, распознаётся локально в
// utilityProcess и сразу удаляется; никуда не отправляется.

const A13 = require('./section-a13.js');

function createA13(deps) {
  const d = deps || {};
  const log = typeof d.log === 'function' ? d.log : () => {};
  let timer = null;
  let inFlight = false;
  let lastSuccessAt = 0;
  let lastFingerprint = null;
  const status = {
    enabled: false,
    lastCheckAt: null,
    lastResultAt: null,
    message: 'Мгновенный попап по экрану результатов выключен.',
  };

  // Кадр после краша/kill во время OCR не должен оставаться на диске
  // покупателя (ПА13 п.6): при старте сервиса удаляем все временные
  // скриншоты, включая legacy-имя ocr-result-screen.png. Кадр никуда
  // не отправляется — только локальный OCR и удаление.
  function cleanupStaleTmp() {
    if (!d.fs || typeof d.fs.readdirSync !== 'function' || typeof d.tmpDir !== 'function') return 0;
    let removed = 0;
    try {
      const dir = d.tmpDir();
      for (const name of d.fs.readdirSync(dir)) {
        if (!/^ocr-result-screen.*\.png$/.test(String(name))) continue;
        try {
          d.fs.unlinkSync(dir.replace(/[\\/]+$/, '') + '/' + name);
          removed += 1;
        } catch (e) {
          log('[a13] stale tmp cleanup: ' + (e && e.message));
        }
      }
    } catch (e) {
      log('[a13] stale tmp scan: ' + (e && e.message));
    }
    return removed;
  }
  cleanupStaleTmp();
  let lastFrameSignature = null;

  function settings() {
    const store = d.getStore();
    return (store && store.settings) || {};
  }
  function enabled() {
    return settings().ocrResultPopup === true;
  }

  function knownTankNames() {
    try {
      return typeof d.knownTankNames === 'function' ? d.knownTankNames() || [] : [];
    } catch (e) {
      log('[a13] tank names: ' + (e && e.message));
      return [];
    }
  }

  // Один цикл: решение → захват → OCR → детект → предварительная запись
  // + попап. Ошибка любого шага — честный статус, main не падает.
  async function captureOnce(nowMs) {
    const now =
      typeof nowMs === 'number' && Number.isFinite(nowMs) && nowMs > 0 ? nowMs : Date.now();
    const decision = A13.captureDecision(
      {
        enabled: enabled(),
        gameRunning: typeof d.isGameRunning === 'function' ? !!d.isGameRunning() : false,
        inFlight: inFlight,
        lastSuccessAt: lastSuccessAt,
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
    let tmpPath = null;
    try {
      const sources = await d.desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: d.thumbnailSize(),
      });
      // ПА13-СВЕРКА230: тоггл выключили во время захвата/OCR — consent
      // отозван: ни записи, ни попапа, ни экономики.
      if (!enabled()) {
        status.enabled = false;
        status.message = 'Мгновенный попап по экрану результатов выключен.';
        return { ok: false, reason: 'disabled-during-capture' };
      }
      // Экран игры по display_id, а не первый попавшийся (ПА13 п.6).
      const gameDisplayId = typeof d.gameDisplayId === 'function' ? d.gameDisplayId() : null;
      const src = A13.pickCaptureSource(sources, gameDisplayId);
      if (!src) {
        status.message =
          'Не удалось определить экран игры — чужой экран не снимаем. ' +
          'Выберите монитор виджета в настройках.';
        return { ok: false, reason: 'no-source' };
      }
      // Неизменный кадр не гоняем через OCR каждые 5 с: подпись по
      // сэмплу bitmap дешевле распознавания на порядки, мгновенность
      // попапа не страдает — экран результатов отличается от боя.
      const bitmap = typeof src.thumbnail.toBitmap === 'function' ? src.thumbnail.toBitmap() : null;
      const sig = A13.frameSignature(bitmap);
      if (sig && sig === lastFrameSignature) {
        status.message = 'Экран не изменился — распознавание пропущено.';
        return { ok: false, reason: 'unchanged-frame' };
      }
      tmpPath = d.tmpImagePath();
      d.fs.writeFileSync(tmpPath, src.thumbnail.toPNG());
      const ocr = await d.ocrRecognizeText(tmpPath);
      if (!enabled()) {
        status.enabled = false;
        status.message = 'Мгновенный попап по экрану результатов выключен.';
        return { ok: false, reason: 'disabled-during-ocr' };
      }
      // Подпись фиксируем только после содержательного OCR: пустой
      // результат (AO51) не блокирует retry того же экрана.
      if (ocr && typeof ocr.text === 'string' && ocr.text.trim().length >= 10)
        lastFrameSignature = sig;
      const parsed = A13.parseResultScreen(ocr && ocr.text, {
        knownTankNames: knownTankNames(),
      });
      if (!parsed.isResult) {
        status.message = parsed.detectReason + '. Попап покажет API после боя.';
        return { ok: false, reason: 'not-result', parsed: parsed };
      }
      const fp = A13.preliminaryFingerprint(parsed);
      const store = d.getStore();
      // ПА13-СВЕРКА230: тот же бой после cooldown (кадр изменился от
      // анимации/курсора) не записывается вторым: дедуп по fingerprint
      // последней записи + времени, окно — TTL предварительной записи.
      // Другой бой между ними (иной fingerprint последней записи) дедуп
      // не блокирует; после рестарта работает по сохранённой записи.
      const prevList = Array.isArray(store.preliminaryBattles) ? store.preliminaryBattles : [];
      const prev = prevList.length ? prevList[prevList.length - 1] : null;
      const prevAt = prev?.at ? Date.parse(prev.at) : NaN;
      // AO52: экран результатов может висеть дольше TTL; точный
      // fingerprint (с кредитами до единицы) — тот же бой и через 31 мин.
      const dupWindowMs = 12 * 60 * 60 * 1000;
      const sameAsPrev =
        fp != null &&
        ((fp === lastFingerprint && now - lastSuccessAt < dupWindowMs) ||
          (prev &&
            prev.fingerprint === fp &&
            Number.isFinite(prevAt) &&
            now - prevAt >= 0 &&
            now - prevAt < dupWindowMs));
      if (sameAsPrev) {
        status.message = 'Тот же экран результатов — повторно не записываем.';
        return { ok: false, reason: 'duplicate' };
      }
      const entry = A13.buildPreliminaryEntry(parsed, new Date(now).toISOString());
      if (!entry) {
        status.message = 'Экран результатов распознан неполно — запись не делаем.';
        return { ok: false, reason: 'invalid-entry', parsed: parsed };
      }
      if (!Array.isArray(store.preliminaryBattles)) store.preliminaryBattles = [];
      A13.expirePreliminary(store.preliminaryBattles, now);
      store.preliminaryBattles = store.preliminaryBattles.concat([entry]).slice(-100);
      // Экономика П6: кредиты/опыт с экрана — предварительная запись
      // экономики, официальную статистику не трогает.
      if (entry.credits != null && typeof d.addEconomyEntry === 'function') {
        try {
          d.addEconomyEntry(entry);
        } catch (e) {
          log('[a13] economy: ' + (e && e.message));
        }
      }
      lastSuccessAt = now;
      lastFingerprint = fp;
      status.lastResultAt = entry.at;
      status.message = 'Экран результатов распознан, попап показан предварительно.';
      d.saveStore();
      d.broadcast();
      if (typeof d.showBattleToast === 'function') {
        try {
          d.showBattleToast({
            win: entry.win,
            battles: 1,
            damage: entry.damage,
            frags: entry.frags,
            xp: entry.xp,
            credits: entry.credits,
            tank: entry.tank || '',
            medals: entry.medals.map((name) => ({ name: name })),
            preliminary: true,
            advice: null,
          });
        } catch (e) {
          log('[a13] toast: ' + e?.message); // AO56: успех не становится capture-failed
        }
      }
      return { ok: true, entry: entry };
    } catch (e) {
      status.message = 'Распознавание экрана не удалось: ' + ((e && e.message) || e);
      log('[a13] capture: ' + status.message);
      return { ok: false, reason: 'capture-failed', message: status.message };
    } finally {
      inFlight = false;
      if (tmpPath) {
        try {
          d.fs.unlinkSync(tmpPath);
        } catch (e) {
          log('[a13] tmp cleanup: ' + (e && e.message));
        }
      }
    }
  }

  // Сверка с официальным боем из API: предварительная запись помечается
  // confirmed/mismatch, итог — API. Вызывается из пути дельты боя в main.
  function reconcileApiBattle(apiEntry) {
    const store = d.getStore();
    const list = Array.isArray(store.preliminaryBattles) ? store.preliminaryBattles : [];
    if (!apiEntry) return null;
    // AO53: срок годности — от времени боя (lastBattleTime), а не от
    // момента обнаружения API: поздний опрос не хоронит свою пару.
    const apiAt = apiEntry.at ? Date.parse(apiEntry.at) : NaN;
    const lbt = typeof apiEntry.lastBattleTime === 'number' ? apiEntry.lastBattleTime * 1000 : NaN;
    const battleAt = Number.isFinite(lbt) && lbt > 0 ? lbt : apiAt;
    const expired = A13.expirePreliminary(list, Number.isFinite(battleAt) ? battleAt : Date.now());
    // AO54: агрегат k>1 закрывает ВСЕ записи OCR внутри агрегата, иначе
    // вторая запись потом «подтвердится» следующим боем.
    const kBattles = typeof apiEntry.battles === 'number' ? apiEntry.battles : null;
    if (kBattles != null && kBattles > 1 && Number.isFinite(battleAt)) {
      let closed = 0;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (!e || e.status !== 'preliminary') continue;
        const at = e.at ? Date.parse(e.at) : NaN;
        if (!Number.isFinite(at) || at > battleAt + 5 * 60 * 1000) continue;
        list[i] = Object.assign({}, e, {
          status: 'expired',
          preliminary: false,
          expiredReason: 'между опросами прошло несколько боёв — сверка по одному невозможна',
        });
        closed += 1;
      }
      if (closed) {
        store.preliminaryBattles = list;
        status.message = 'Предварительные бои закрыты: API пришёл агрегатом из нескольких боёв.';
        d.saveStore();
        return { ok: true, status: 'expired', diffs: [] };
      }
    }
    const pick = A13.pickPreliminaryForApi(list, apiEntry);
    if (!pick) {
      if (expired) {
        store.preliminaryBattles = list;
        d.saveStore();
      }
      return null;
    }
    const idx = pick.index;
    if (pick.action === 'expire-aggregate') {
      // k>1 боёв между опросами: запись закрыта честно, без ложного
      // mismatch против агрегата и без смещения очереди.
      list[idx] = Object.assign({}, list[idx], {
        status: 'expired',
        preliminary: false,
        expiredReason: 'между опросами прошло несколько боёв — сверка по одному невозможна',
      });
      store.preliminaryBattles = list;
      status.message = 'Предварительный бой закрыт: API пришёл агрегатом из нескольких боёв.';
      d.saveStore();
      return { ok: true, status: 'expired', diffs: [] };
    }
    const r = A13.reconcilePreliminary(list[idx], apiEntry);
    if (!r.ok) {
      if (expired) {
        store.preliminaryBattles = list;
        d.saveStore();
      }
      return null;
    }
    list[idx] = Object.assign({}, list[idx], {
      status: r.status,
      preliminary: false,
      diffs: r.diffs,
      confirmedAt: new Date().toISOString(),
    });
    store.preliminaryBattles = list;
    status.message =
      r.status === 'confirmed'
        ? 'Предварительный бой подтверждён официальными данными.'
        : 'OCR разошёлся с API (' +
          r.diffs.map((x) => x.field).join(', ') +
          ') — итог по официальным данным.';
    // ПА13-СВЕРКА230: успешная сверка сохраняется на диск, иначе после
    // рестарта предварительный бой воскресает и сверяется повторно.
    d.saveStore();
    return r;
  }

  function syncTimer() {
    if (enabled() && !timer) {
      timer = setInterval(() => {
        captureOnce().catch((e) => log('[a13] tick: ' + (e && e.message)));
      }, A13.CAPTURE_INTERVAL_MS);
      if (timer.unref) timer.unref();
      status.message = 'Ждём экран результатов боя (игра должна быть запущена).';
    } else if (!enabled() && timer) {
      clearInterval(timer);
      timer = null;
      status.message = 'Мгновенный попап по экрану результатов выключен.';
    }
    status.enabled = enabled();
  }
  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  function applySettings(s) {
    if (s && typeof s.ocrResultPopup === 'boolean') {
      d.getStore().settings.ocrResultPopup = s.ocrResultPopup;
      syncTimer();
    }
    if (s && typeof s.onboardingDone === 'boolean')
      d.getStore().settings.onboardingDone = s.onboardingDone;
    if (s && typeof s.onboardingStarted === 'boolean')
      d.getStore().settings.onboardingStarted = s.onboardingStarted;
  }

  function state() {
    const store = d.getStore();
    // Одноразовая миграция ветерана (ПА13 п.1): существующий профиль с
    // аккаунтом/данными и без флага — онбординг пройден. Guard — сам
    // флаг onboardingDone; настройки пользователя не сбрасываются.
    const onboarding = A13.onboardingState(store.settings, store.account, {
      career: store.career,
      battleHistory: store.battleHistory,
      topTanks: store.topTanks,
    });
    if (onboarding.veteran && store.settings && store.settings.onboardingDone !== true) {
      store.settings.onboardingDone = true;
      d.saveStore();
    }
    const table = A13.buildExpectedTable(A13.samplesFromStore(store));
    return {
      ocrResultPopup: enabled(),
      status: Object.assign({}, status, { enabled: enabled() }),
      preliminaryBattles: (Array.isArray(store.preliminaryBattles)
        ? store.preliminaryBattles
        : []
      ).slice(-10),
      onboarding: onboarding,
      expected: {
        totalPlayers: table.totalPlayers,
        approximate: table.approximate,
        usable: table.usable,
        label: table.label,
        source: table.source,
        tanksWithExpected: Object.values(table.tanks).filter((t) => t.expected).length,
      },
    };
  }

  // WN8 по собственной таблице (п.155): чужие expected не используются.
  function wn8View(rows) {
    const store = d.getStore();
    const table = A13.buildExpectedTable(A13.samplesFromStore(store));
    // AO57/AO58: дубли танков и null-строки не удваивают/не роняют WN8.
    const seenTanks = new Set();
    const list = (Array.isArray(rows) ? rows : []).filter((t) => {
      if (!t || typeof t !== 'object' || t.tankId == null) return false;
      const key = String(t.tankId);
      if (seenTanks.has(key)) return false;
      seenTanks.add(key);
      return true;
    });
    const perTank = list.slice(0, 6).map((t) => {
      const r = A13.wn8ForTankOwn(
        {
          tankId: t.tankId,
          battles: t.battles,
          wins: t.wins,
          damage: t.damageTotal != null ? t.damageTotal : t.damage,
          frags: t.frags,
          spotted: t.spotted,
          droppedCapture: t.droppedCapture,
        },
        table,
      );
      const row = table.tanks[String(t.tankId)];
      return {
        tankId: t.tankId,
        name: t.name,
        battles: t.battles || 0,
        wn8: r.wn8,
        approximate: !!r.approximate,
        reason: r.reason || null,
        expDamage: row && row.expected ? Math.round(row.expected.damage) : null,
        expWinrate: row && row.expected ? row.expected.winrate : null,
      };
    });
    // Общий WN8 — только если таблица usable; иначе честный null.
    let overall = { wn8: null, reason: table.label };
    if (table.usable && list.length) {
      const agg = { battles: 0, wins: 0, damage: 0, frags: 0, spotted: 0, droppedCapture: 0 };
      const exp = { damage: 0, frags: 0, spotted: 0, droppedCapture: 0, winrate: 0 };
      let used = 0;
      for (const t of list) {
        const row = table.tanks[String(t.tankId)];
        if (!row || !row.expected || !(t.battles > 0)) continue;
        if (t.spotted == null || t.droppedCapture == null || t.frags == null) continue;
        const b = t.battles;
        agg.battles += b;
        agg.wins += t.wins || 0;
        agg.damage += t.damageTotal != null ? t.damageTotal : t.damage || 0;
        agg.frags += t.frags;
        agg.spotted += t.spotted;
        agg.droppedCapture += t.droppedCapture;
        exp.damage += row.expected.damage * b;
        exp.frags += row.expected.frags * b;
        exp.spotted += row.expected.spotted * b;
        exp.droppedCapture += row.expected.droppedCapture * b;
        exp.winrate += (row.expected.winrate / 100) * b;
        used += 1;
      }
      if (used && agg.battles > 0) {
        const v = A13.wn8FromAverages(
          {
            damage: agg.damage / agg.battles,
            frags: agg.frags / agg.battles,
            spotted: agg.spotted / agg.battles,
            droppedCapture: agg.droppedCapture / agg.battles,
            winrate: agg.wins / agg.battles,
          },
          {
            damage: exp.damage / agg.battles,
            frags: exp.frags / agg.battles,
            spotted: exp.spotted / agg.battles,
            droppedCapture: exp.droppedCapture / agg.battles,
            winrate: exp.winrate / agg.battles,
          },
        );
        overall = {
          wn8: v == null ? null : Math.round(v),
          approximate: table.approximate,
          usedTanks: used,
          coverageBattles: agg.battles,
          reason: v == null ? 'не хватает полей для WN8' : null,
        };
      }
    }
    return {
      available: overall.wn8 != null,
      overall: overall,
      perTank: perTank,
      approximate: table.approximate,
      source: table.label + ' · ' + table.source,
      reason: overall.wn8 == null ? overall.reason : null,
    };
  }

  return {
    captureOnce: captureOnce,
    cleanupStaleTmp: cleanupStaleTmp,
    reconcileApiBattle: reconcileApiBattle,
    syncTimer: syncTimer,
    stop: stop,
    applySettings: applySettings,
    state: state,
    wn8View: wn8View,
    timerRunning: () => !!timer,
  };
}

module.exports = { createA13: createA13 };
