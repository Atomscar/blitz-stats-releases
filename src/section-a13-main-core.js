// Blitz Stats — вторая половина проводки А13 в main (распил порция 26, 2.3.0):
// сверка с API, диаг-снимок, состояние/онбординг и own-WN8 из section-a13-main.js
// дословно; захват экрана и таймер — в родителе, контекст передаёт createA13.

const A13 = require('./section-a13.js');
const { wn8Coverage232 } = require('./section-a13-reconcile232.js');
const Shot230 = require('./screenshot230.js');
const { strictCount, strictNum, strictIsoMs } = require('./strict-num230.js');
const { isWholePng } = require('./png-whole230.js'); // П26DJ-SB04 целый PNG, как экспорт картинки

// ПDJ3-230: battles из API мог приехать строкой цифр — агрегат всё
// равно закрывает preliminary (не статистика, а закрытие пары).
function countLike(v) {
  const n = strictCount(v);
  if (n != null) return n;
  // ПLY9-230: строковый ноль ('0'/'00') — тот же счётчик, что '12'
  // (ведущий ноль у положительного числа по-прежнему не факт).
  if (typeof v === 'string' && /^(?:0+|[1-9]\d{0,15})$/.test(v)) {
    const parsed = Number(v);
    return Number.isSafeInteger(parsed) ? parsed : null;
  }
  return null;
}
// tankId '012' и 12 — один танк (дедуп wn8View).
function tankIdLike(v) {
  const n = strictCount(v);
  if (n != null && n > 0) return n;
  if (typeof v === 'string' && /^\d{1,16}$/.test(v)) {
    const parsed = Number(v);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

function createA13MainCore(ctx) {
  const { d, log, status, settings, saveQuiet, enabled, safeStore } = ctx;
  // JC23/JC27-230: поле объекта из store/API читается безопасно —
  // бросающий getter = отсутствующее поле, не throw из state/reconcile.
  const get = (o, k) => {
    try {
      return o && typeof o === 'object' ? o[k] : undefined;
    } catch (e) {
      log('[a13] field ' + k + ': ' + e?.message);
      return undefined;
    }
  };

  // Сверка с официальным боем из API: предварительная запись помечается
  // confirmed/mismatch, итог — API. Вызывается из пути дельты боя в main.
  function reconcileApiBattle(apiEntry) {
    try {
      return reconcileInner(apiEntry);
    } catch (e) {
      log('[a13] reconcile: ' + e?.message);
      return null;
    }
  }
  function reconcileInner(apiEntry) {
    // ПDJ3-230: null/битый store — честный null, не throw.
    let store = null;
    try {
      store = typeof d.getStore === 'function' ? d.getStore() : null;
    } catch (e) {
      log('[a13] reconcile store: ' + e?.message);
      return null;
    }
    if (!store || typeof store !== 'object' || Array.isArray(store)) return null;
    const prevListRaw = get(store, 'preliminaryBattles');
    const list = Array.isArray(prevListRaw) ? prevListRaw.slice() : [];
    const prevList = Array.isArray(prevListRaw) ? prevListRaw : undefined;
    // GR15-230: save-fail откатывает сверку, confirmed без диска не бывает.
    const saveChecked = () => {
      try {
        // JX05-230: нет saveStore — запись на диск не доказана,
        // confirmed/expired без диска не бывает (как save-fail).
        if (typeof d.saveStore !== 'function') throw new Error('saveStore недоступен');
        d.saveStore();
        return true;
      } catch (e) {
        store.preliminaryBattles = prevList;
        log('[a13] reconcile save: ' + e?.message);
        status.message = 'Сверка не сохранена на диск — запись сохранена для повтора.';
        return false;
      }
    };
    if (!apiEntry || typeof apiEntry !== 'object') return null;
    // Снимок полей одним чтением + whitelist (getter не расходится).
    const snap = {
      at: get(apiEntry, 'at'),
      lastBattleTime: get(apiEntry, 'lastBattleTime'),
      battles: get(apiEntry, 'battles'),
      wins: get(apiEntry, 'wins'),
      win: get(apiEntry, 'win'),
      damage: get(apiEntry, 'damage'),
      frags: get(apiEntry, 'frags'),
      xp: get(apiEntry, 'xp'),
      credits: get(apiEntry, 'credits'),
      spotted: get(apiEntry, 'spotted'),
      droppedCapture: get(apiEntry, 'droppedCapture'),
      tank: get(apiEntry, 'tank'),
      tankId: get(apiEntry, 'tankId'),
      // П28JP-KA05: владелец боя API (fallback — текущий аккаунт store).
      accountId:
        get(apiEntry, 'accountId') ??
        get(apiEntry, 'account_id') ??
        get(apiEntry, 'ownerAccountId') ??
        get(apiEntry, 'owner_account_id') ??
        get(get(store, 'account'), 'account_id'), // DH0109D17-ZLO01 все формы владельца
      region:
        get(apiEntry, 'region') ??
        get(apiEntry, 'ownerRegion') ??
        get(apiEntry, 'owner_region') ??
        get(get(store, 'account'), 'region'), // DH0109D17-ZLO01
    };
    const oid = (v) => { const n = strictCount(v); return n != null && n > 0 ? n : typeof v === 'string' && /^0*[1-9]\d{0,15}$/.test(v.trim()) ? Number(v.trim()) : null; }; // biome-ignore format: лимит модуля
    const oreg = (v) => (typeof v === 'string' && v.trim() ? v.trim().toLowerCase().replace(/^com$/, 'na') : null); // biome-ignore format: лимит модуля
    const oidState = (v) =>
      v == null || v === ''
        ? null
        : oid(v) != null
          ? 'id:' + oid(v)
          : 'bad:' + String(v).trim().toLowerCase();
    const knownRegRW = (r) => r === 'eu' || r === 'na' || r === 'asia' || r === 'ru'; // DH0109D17-ZLO01 ru — свой регион
    const foreignOwner = (e) =>
      !!e &&
      (['accountId', 'account_id', 'ownerAccountId', 'owner_account_id'].some(
        (k) => oidState(get(e, k)) && oidState(get(e, k)) !== oidState(snap.accountId),
      ) ||
        ['region', 'ownerRegion', 'owner_region'].some(
          (k) =>
            oreg(get(e, k)) &&
            (!knownRegRW(oreg(get(e, k))) ||
              (oreg(snap.region) && oreg(get(e, k)) !== oreg(snap.region))),
        )); // DH0109D17-ZLO01 конфликт форм владельца — чужая запись
    // AO53: срок годности — от времени боя (lastBattleTime), а не от
    // момента обнаружения API: поздний опрос не хоронит свою пару.
    const apiAtRaw = typeof snap.at === 'string' ? Date.parse(snap.at) : NaN;
    // GA21-230: at из далёкого будущего не выгашает текущий preliminary.
    const apiAtOk =
      Number.isFinite(apiAtRaw) &&
      apiAtRaw >= Date.UTC(2014, 0, 1) &&
      apiAtRaw <= Date.now() + 5 * 60 * 1000;
    const apiAt = apiAtOk ? apiAtRaw : NaN;
    const lbtRaw = strictNum(snap.lastBattleTime);
    const lbt = lbtRaw != null ? lbtRaw * 1000 : NaN;
    // ПDJ3-230: будущий lastBattleTime не хоронит текущий preliminary.
    const lbtOk = Number.isFinite(lbt) && lbt > 0 && lbt <= Date.now() + 5 * 60 * 1000;
    const battleAt = lbtOk ? lbt : apiAt;
    const apiNorm = Object.assign({}, snap, {
      battles: countLike(snap.battles),
      lastBattleTime: lbtOk ? snap.lastBattleTime : null,
      at: apiAtOk ? snap.at : null,
    });
    const expired = A13.expirePreliminary(list, Number.isFinite(battleAt) ? battleAt : Date.now());
    // AO54: агрегат k>1 закрывает ВСЕ записи OCR внутри агрегата, иначе
    // вторая запись потом «подтвердится» следующим боем.
    const kBattles = countLike(snap.battles);
    if (kBattles != null && kBattles > 1 && Number.isFinite(battleAt)) {
      let closed = 0;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (e?.status !== 'preliminary' || foreignOwner(e)) continue; // П28JP-KA05
        const at = e.at ? (strictIsoMs(e.at) ?? NaN) : NaN;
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
        if (!saveChecked()) return { ok: false, status: 'save-failed', diffs: [] };
        return { ok: true, status: 'expired', diffs: [] };
      }
    }
    const pick = A13.pickPreliminaryForApi(list, apiNorm);
    if (!pick) {
      if (expired) {
        store.preliminaryBattles = list;
        // LB09: save-fail в expired-ветке — тот же контракт, что в
        // aggregate/confirmed, не null как no-op.
        if (!saveChecked()) return { ok: false, status: 'save-failed', diffs: [] };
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
      if (!saveChecked()) return { ok: false, status: 'save-failed', diffs: [] };
      return { ok: true, status: 'expired', diffs: [] };
    }
    const r = A13.reconcilePreliminary(list[idx], apiNorm);
    if (!r.ok) {
      if (expired) {
        store.preliminaryBattles = list;
        if (!saveChecked()) return { ok: false, status: 'save-failed', diffs: [] }; // LB09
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
    status.message = r.status === 'confirmed' ? 'Предварительный бой подтверждён официальными данными.' : 'OCR разошёлся с API (' + r.diffs.map((x) => x.field).join(', ') + ') — итог по официальным данным.'; // biome-ignore format: лимит модуля
    // ПА13-СВЕРКА230/GR15-230: confirmed — только после записи на диск.
    if (!saveChecked()) return { ok: false, status: 'save-failed', diffs: r.diffs };
    return r;
  }

  // SHOT230: диагностический снимок ТОЛЬКО окна самого приложения
  // (deps.captureAppWindow из main: mainWin.webContents.capturePage).
  // Мастер-тумблер скриншотов выключен — ноль захватов и честный отказ.
  // Хранение локально: лимит файлов и срок — screenshot230.
  // П23AQ-DM02: читателя снимков в пути отчёта нет — честно говорим
  // «только локально», обещание приложения к отчёту убрано.
  async function diagnosticSnapshot(reason) {
    // LB08: бросающие settings()/consent — честный ok:false, не reject.
    let consent = false;
    try {
      consent = Shot230.screenshotConsent(settings());
    } catch (e) {
      log('[a13] diag settings: ' + e?.message);
      status.diagLastOk = false;
      status.diagMessage = 'Настройки недоступны — диагностический снимок не сделан.';
      return { ok: false, reason: 'settings-error', message: status.diagMessage };
    }
    if (!consent) {
      status.diagLastOk = false;
      status.diagMessage = 'Скриншоты выключены в настройках — диагностический снимок не сделан.';
      return { ok: false, reason: 'disabled', message: status.diagMessage };
    }
    if (typeof d.captureAppWindow !== 'function' || !d.fs || typeof d.diagDir !== 'function') {
      status.diagLastOk = false;
      status.diagMessage = 'Диагностический снимок недоступен в этой сборке.';
      return { ok: false, reason: 'unavailable', message: status.diagMessage };
    }
    try {
      const png = await d.captureAppWindow();
      // П23AQ-DM03: согласие перепроверяется после захвата — отзыв
      // в полёте означает, что снимок на диск не пишется.
      let consentAfter = false;
      try {
        consentAfter = Shot230.screenshotConsent(settings());
      } catch (e) {
        log('[a13] diag consent recheck: ' + e?.message);
        consentAfter = false;
      }
      if (!consentAfter) {
        status.diagLastOk = false;
        status.diagMessage =
          'Скриншоты выключены в настройках — диагностический снимок не сохранён.';
        return { ok: false, reason: 'disabled', message: status.diagMessage };
      }
      const bytes = png && typeof png.length === 'number' ? png.length : 0;
      // П23AQ-DM03 + П26DJ-SB04: целый PNG (обход чанков, IDAT, CRC),
      // а не одна сигнатура — обрезанный кадр не сохраняется.
      const pngBuf = Buffer.isBuffer(png)
        ? png
        : png && typeof png === 'object'
          ? Buffer.from(png)
          : null;
      if (!Shot230.diagShotSizeOk(bytes) || !pngBuf || !isWholePng(pngBuf)) {
        status.diagLastOk = false;
        status.diagMessage = 'Диагностический снимок пуст или слишком велик — не сохранён.';
        return { ok: false, reason: 'bad-size', message: status.diagMessage };
      }
      const dir = String(d.diagDir()).replace(/[\\/]+$/, '');
      if (typeof d.fs.mkdirSync === 'function')
        d.fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); /* П29TI29-TI03 */
      let name = Shot230.diagShotName(Date.now());
      // П23AQ-DM03: атомарная запись tmp+link — обрыв не оставит обрезанный PNG под финальным именем.
      let finalPath = dir + '/' + name;
      // DH1534-JF07: имя может совпасть с существующим снимком — сдвигается до свободного, перезаписи нет.
      for (
        let attempt = 0;
        attempt < 1000 && d.fs.existsSync && d.fs.existsSync(finalPath);
        attempt += 1
      ) {
        name = Shot230.diagShotName(Date.now());
        finalPath = dir + '/' + name;
      }
      const tmpPath =
        finalPath +
        '.tmp-' +
        Date.now() +
        '-' +
        require('node:crypto').randomBytes(12).toString('hex');
      try {
        // П29TI29-TI03: tmp эксклюзивно wx + 0600 (симлинк снимок не получит), финал — link без перезаписи.
        d.fs.writeFileSync(tmpPath, png, { flag: 'wx', mode: 0o600 });
        if (typeof d.fs.linkSync === 'function') {
          d.fs.linkSync(tmpPath, finalPath);
          d.fs.unlinkSync(tmpPath);
        } else if (typeof d.fs.renameSync === 'function') {
          if (d.fs.existsSync?.(finalPath)) {
            const raceErr = new Error('diag-shot: финальное имя уже занято');
            raceErr.code = 'EEXIST';
            throw raceErr;
          }
          d.fs.renameSync(tmpPath, finalPath);
        } else throw new Error('diag-shot: нет link/rename для атомарной записи');
      } catch (e) {
        try {
          if (typeof d.fs.unlinkSync === 'function') d.fs.unlinkSync(tmpPath);
        } catch (e2) {
          log('[a13] diag tmp cleanup: ' + e2?.message);
        }
        throw e;
      }
      // Ретеншн: старые/лишние снимки удаляются сразу.
      try {
        for (const old of Shot230.diagShotsToPrune(d.fs.readdirSync(dir), Date.now())) {
          try {
            d.fs.unlinkSync(dir + '/' + old);
          } catch (e) {
            log('[a13] diag prune: ' + e?.message);
          }
        }
      } catch (e) {
        log('[a13] diag prune scan: ' + e?.message);
      }
      status.diagLastAt = new Date().toISOString();
      status.diagLastOk = true;
      status.diagMessage =
        'Диагностический снимок окна приложения сохранён локально' +
        (reason === 'error' ? ' после ошибки' : '') +
        '. Снимок хранится только локально и к отчёту не прикладывается.';
      return {
        ok: true,
        file: name,
        bytes: bytes,
        attachAllowed: Shot230.diagAttachAllowed(settings()),
        message: status.diagMessage,
      };
    } catch (e) {
      status.diagLastOk = false;
      status.diagMessage =
        'Диагностический снимок не удался: ' + Shot230.scrubScreenshotText(e?.message || e);
      log('[a13] diag snapshot: ' + status.diagMessage);
      return { ok: false, reason: 'capture-failed', message: status.diagMessage };
    }
  }

  let expectedTableMemo230 = null; /* DH1026D16-ZAU05 мемо таблицы expected по отпечатку входов */
  function expectedTableMemo230Of(store) {
    const topTanks = Array.isArray(store.topTanks) ? store.topTanks : [];
    const samples = Array.isArray(store.expectedSamples) ? store.expectedSamples : [];
    let sig = topTanks.length * 1000003 + samples.length;
    for (const t of topTanks)
      if (t && typeof t === 'object')
        sig +=
          (Number(t.battles) || 0) * 3 +
          (Number(t.wins) || 0) * 5 +
          (Number(t.damageTotal != null ? t.damageTotal : t.damage) || 0) / 1000;
    for (const sm of samples)
      if (sm && typeof sm === 'object')
        sig +=
          (Number(sm.battles) || 0) * 7 +
          (Number(sm.wins) || 0) * 11 +
          (Number(sm.damage) || 0) / 1000;
    const accountId = store.account ? store.account.account_id : null;
    if (
      expectedTableMemo230 &&
      expectedTableMemo230.sig === sig &&
      expectedTableMemo230.topTanks === topTanks &&
      expectedTableMemo230.samples === samples &&
      expectedTableMemo230.accountId === accountId
    )
      return expectedTableMemo230.table;
    const table = A13.buildExpectedTable(A13.samplesFromStore(store));
    expectedTableMemo230 = { sig, topTanks, samples, accountId, table };
    return table;
  }
  function state() {
    // ПCV7-230: null store — пустое состояние, не throw.
    const store = safeStore() || {};
    // Одноразовая миграция ветерана (ПА13 п.1): существующий профиль с
    // аккаунтом/данными и без флага — онбординг пройден. Guard — сам
    // флаг onboardingDone; настройки пользователя не сбрасываются.
    const onboarding = A13.onboardingState(store.settings, store.account, { career: store.career, battleHistory: store.battleHistory, topTanks: store.topTanks }); // biome-ignore format: лимит модуля
    if (onboarding.veteran && store.settings && store.settings.onboardingDone !== true) {
      store.settings.onboardingDone = true;
      saveQuiet(); // ПDJ3-230: throw save не роняет state()
    }
    const table = expectedTableMemo230Of(store); /* DH1026D16-ZAU05 */
    const preliminaryRaw = get(store, 'preliminaryBattles');
    return {
      ocrResultPopup: enabled(),
      status: Object.assign({}, status, {
        enabled: enabled(),
        message: Shot230.scrubScreenshotText(status.message || ''),
        diagMessage: Shot230.scrubScreenshotText(status.diagMessage || ''),
      }), // П29QY29-QY07
      screenshot: Shot230.screenshotStatus(Object.assign({}, status, { enabled: enabled() })),
      // EW18-230: whitelist preliminary do renderera — apiKey/note z
      // sekretem ze store nie przechodza (tylko znane pola z typami).
      preliminaryBattles: (Array.isArray(preliminaryRaw) ? preliminaryRaw : [])
        .slice(-10)
        .map((e) => {
          const o = e && typeof e === 'object' && !Array.isArray(e) ? e : {};
          const cap = (v, max) => {
            const n = strictCount(v);
            return n != null && n <= max ? n : null;
          };
          // GR17-230: bidi/control вырезаются; NaN/Infinity — null.
          const str = (v, max) =>
            typeof v === 'string' ? v.replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, max) || null : null;
          const isoOrNull = (v) => (strictIsoMs(v) != null ? v : null);
          const diffVal = (v) =>
            (typeof v === 'number' && Number.isFinite(v)) || typeof v === 'boolean'
              ? v
              : str(v, 64);
          // JC24-230: diffs/medals собираются до капа, а не мапятся
          // целиком (50000) ради slice(16).
          const medalsRaw = get(o, 'medals');
          const medals = [];
          if (Array.isArray(medalsRaw)) {
            for (let i = 0; i < medalsRaw.length && medals.length < 8; i++) {
              let m;
              try {
                m = medalsRaw[i];
              } catch (err) {
                log('[a13] medal: ' + err?.message);
                continue;
              }
              const cleaned = str(m, 64);
              if (cleaned) medals.push(cleaned);
            }
          }
          const diffsRaw = get(o, 'diffs');
          const diffs = [];
          if (Array.isArray(diffsRaw)) {
            for (let i = 0; i < diffsRaw.length && diffs.length < 16; i++) {
              let x;
              try {
                x = diffsRaw[i];
              } catch (err) {
                log('[a13] diff: ' + err?.message);
                continue;
              }
              if (!x || typeof x !== 'object') continue;
              diffs.push({
                field: str(get(x, 'field'), 32),
                ocr: diffVal(get(x, 'ocr')),
                api: diffVal(get(x, 'api')),
              });
            }
          }
          const statusRaw = get(o, 'status');
          return {
            at: isoOrNull(get(o, 'at')),
            battles: cap(get(o, 'battles'), 1000000),
            win: (() => {
              const w = get(o, 'win');
              return typeof w === 'boolean' ? w : null;
            })(),
            wins: cap(get(o, 'wins'), 1000000),
            damage: cap(get(o, 'damage'), 50000), // П25CS-QH03: кап LL01
            frags: cap(get(o, 'frags'), 14),
            xp: cap(get(o, 'xp'), 100000),
            credits:
              Number.isSafeInteger(get(o, 'credits')) && Math.abs(get(o, 'credits')) <= 10000000
                ? get(o, 'credits')
                : null, // DH0224D17-ZMD09 sweep подписанные кредиты
            tank: str(get(o, 'tank'), 128),
            medals: medals,
            source: str(get(o, 'source'), 32),
            preliminary: get(o, 'preliminary') === true,
            status: ['preliminary', 'confirmed', 'mismatch', 'expired'].includes(statusRaw)
              ? statusRaw
              : null,
            fingerprint: str(get(o, 'fingerprint'), 128),
            confirmedAt: isoOrNull(get(o, 'confirmedAt')),
            expiredReason: str(get(o, 'expiredReason'), 200),
            diffs: diffs,
          };
        }),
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

  // DH0909-DG05: ярлык WN8 по шкале WN8_SCALE в p1 (от округлённой цифры).
  function wn8LabelOwn(v) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 20000) return null; // QC1732-1222 кап WN8
    // biome-ignore format: компактно
    const scale = [[2900, 'Супер-единорог'], [2450, 'Единорог'], [2000, 'Отлично'], [1600, 'Очень хорошо'], [1200, 'Хорошо'], [900, 'Выше среднего'], [650, 'Средне'], [450, 'Ниже среднего'], [300, 'Плохо'], [0, 'Очень плохо']];
    for (const [min, label] of scale) if (v >= min) return label;
    return 'Очень плохо';
  }
  // WN8 по собственной таблице (п.155): чужие expected не используются.
  function wn8View(rows) {
    const store = safeStore() || {};
    const table = expectedTableMemo230Of(store); /* DH1026D16-ZAU05 */
    const seenTanks = new Set(); // AO57/AO58: дубли/null не удваивают WN8
    const list = [];
    // JC26-230: скан строк капится (гараж < 900 танков), поля снимком один раз.
    const rowsArr = Array.isArray(rows) ? rows : [];
    const scanCap = Math.min(rowsArr.length, 900);
    for (let i = 0; i < scanCap; i++) {
      let t;
      try {
        t = rowsArr[i];
      } catch (e) {
        log('[a13] wn8 row: ' + e?.message);
        continue;
      }
      if (!t || typeof t !== 'object') continue;
      // ПDJ3-230: '012' и 12 — один танк, не две строки.
      const tankId = tankIdLike(get(t, 'tankId'));
      if (tankId == null || seenTanks.has(tankId)) continue;
      seenTanks.add(tankId);
      list.push({
        tankId: tankId,
        name: list.length < 6 ? get(t, 'name') : null,
        battles: get(t, 'battles'),
        wins: get(t, 'wins'),
        damage: get(t, 'damage'),
        damageTotal: get(t, 'damageTotal'),
        frags: get(t, 'frags'),
        spotted: get(t, 'spotted'),
        droppedCapture: get(t, 'droppedCapture'),
      });
    }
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
      const battlesCount = strictCount(t.battles);
      const expRow = row?.expected ? row.expected : null; // П28LO28 LU01
      return {
        tankId: t.tankId,
        // JC25-230: имя капится и чистится от bidi/control.
        name:
          typeof t.name === 'string'
            ? [...t.name.replace(/[\p{Cc}\p{Cf}]/gu, '')].slice(0, 128).join('')
            : null /* DH1726D16-ZFU02 по кодовым точкам */,
        battles: battlesCount != null ? battlesCount : 0,
        wn8: r.wn8,
        label: wn8LabelOwn(r.wn8),
        approximate: !!r.approximate,
        reason: r.reason || null,
        expDamage: expRow && expRow.damage != null ? Math.round(expRow.damage) : null,
        expWinrate: expRow && expRow.winrate != null ? expRow.winrate : null,
      };
    });
    let overall = { wn8: null, reason: table.label };
    if (table.usable && list.length) {
      const agg = { battles: 0, wins: 0, damage: 0, frags: 0, spotted: 0, droppedCapture: 0 };
      // П22WN8232: знаменатель — обычные бои карьеры, иначе сумма строк.
      // biome-ignore format: компактно (лимит модуля)
      const careerB = store.career && (store.career.accountId == null || !store.account || String(store.career.accountId) === String(store.account.account_id ?? store.account.accountId)) ? strictCount(store.career.regularBattles) : null;
      // biome-ignore format: компактно (лимит модуля)
      const totalB = Math.max(list.reduce((n, t) => n + (strictCount(t.battles) || 0), 0), careerB || 0);
      const exp = { damage: 0, frags: 0, spotted: 0, droppedCapture: 0, winrate: 0 };
      let used = 0;
      for (const t of list) {
        const row = table.tanks[String(t.tankId)];
        if (!row?.expected) continue;
        // ПDJ3-230: строки-числа не выдумывают overall WN8/coverage.
        const b = strictCount(t.battles);
        const wins = strictCount(t.wins);
        const damage = strictCount(t.damageTotal != null ? t.damageTotal : t.damage);
        const frags = strictCount(t.frags);
        const spotted = strictCount(t.spotted);
        const dropped = strictCount(t.droppedCapture);
        if (!b || wins == null || wins > b || damage == null) continue;
        if (frags == null || spotted == null || dropped == null) continue;
        if (damage > 30000 * b || frags > Math.max(7 * b, 14) || spotted > 7 * b) continue; // DH0109D17-ZLO03
        agg.battles += b;
        agg.wins += wins;
        agg.damage += damage;
        agg.frags += frags;
        agg.spotted += spotted;
        agg.droppedCapture += dropped;
        exp.damage += row.expected.damage * b;
        exp.frags += row.expected.frags * b;
        exp.spotted += row.expected.spotted * b;
        exp.droppedCapture += row.expected.droppedCapture * b;
        exp.winrate += (row.expected.winrate / 100) * b;
        used += 1;
      }
      if (used && agg.battles > 0 && agg.battles < 10) {
        // П26DW-TJ02: общий WN8 — та же минимальная выборка игрока.
        overall = {
          wn8: null,
          approximate: true,
          usedTanks: used,
          coverageBattles: agg.battles,
          ...wn8Coverage232(agg.battles, totalB),
          reason: 'мало боёв игрока (' + agg.battles + ' из 10) — WN8 пока не считается',
        };
      } else if (used && agg.battles > 0) {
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
        const overallWn8 = v == null ? null : Math.round(v);
        overall = {
          wn8: overallWn8,
          label: wn8LabelOwn(overallWn8),
          approximate: table.approximate,
          usedTanks: used,
          coverageBattles: agg.battles,
          ...wn8Coverage232(agg.battles, totalB),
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
    reconcileApiBattle: reconcileApiBattle,
    diagnosticSnapshot: diagnosticSnapshot,
    state: state,
    wn8View: wn8View,
  };
}

module.exports = {
  createA13MainCore: createA13MainCore,
  countLike: countLike,
  tankIdLike: tankIdLike,
};
