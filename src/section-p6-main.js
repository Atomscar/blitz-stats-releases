// Blitz Stats 2.2.8, пакет П6: проводка main-процесса (№119–123,
// biome-ignore-all format: уплотнённый модуль (лимит 560 строк); только переносы, код прежний.
// 132, 134). Логика — в renderer/section-p6.js; здесь только доступ к store/сети/Electron через deps, чтобы main.js не рос.

const nodeFs = require('node:fs');
const AtomicWrite = require('./atomic-write.js'); // П23S-BE01: карточки/картинка — атомарно, как экспорты main (DY14); уже в build.files
const { isWholePng } = require('./png-whole230.js'); /* П25CI-PF03 */
const { exportWriteErrorMessage, ensureExtTarget } = require('./wiring-diag230.js'); // П26EM-VF09 + ПDH0144D16-TD01
const { sanitizeMedals } = require('./section-p6-main-core230.js'); // headroom-распил 2.3.0
const Resilience230 = require('./resilience230.js'); // DH0944D16-ZAC01 дедлайн+реестр буфера, уже в build.files
const { noteSwallowed, scrubSecrets, cleanName, wn8ok, gatewayUrlOk, identityOk, retryCooldownMs } =
  sanitizeMedals.helpers;

function createP6(deps) {
  // GR23-230: createP6(null) не роняет catch на d.log.
  const d = deps && typeof deps === 'object' ? deps : {};
  const showMessageBoxZX = (win, opts) => (typeof d.messageBoxGuard === 'function' ? d.messageBoxGuard(() => d.dialog.showMessageBox(win && !win.isDestroyed?.() ? win : null, opts)) : d.dialog.showMessageBox(win, opts));
  const log = (msg) => {
    try {
      // LA04-230: любой лог — scrub секретов + кап длины.
      if (typeof d.log === 'function') d.log(scrubSecrets(msg).slice(0, 500));
    } catch (_e) {
      noteSwallowed(_e);
    }
  };
  /* DH1506D16-ZEM04/ZEM05: журнал экономики — только владелец пары
     ID+регион (QO05) на всех потребителях p6; ручная запись метится
     владельцем, как авто-OCR. Конфликт форм владельца — не свой. */
  const canonEconRegionZEM = (v) => { const r = typeof v === 'string' ? v.trim().toLowerCase() : ''; return r === 'com' ? 'na' : ['eu', 'na', 'asia'].includes(r) ? r : null; };
  const econOwnerZEM = (store) => {
    const a = store && store.account && typeof store.account === 'object' ? store.account : null;
    if (!a) return null;
    const ids = [a.account_id, a.accountId].filter((x) => x != null && String(x).trim() !== '').map(String);
    if (!ids.length || ids.some((x) => x !== ids[0])) return null;
    return { id: ids[0], region: canonEconRegionZEM(a.region) };
  };
  const ownEconomyZEM = (store) => {
    const owner = econOwnerZEM(store);
    if (!owner || !Array.isArray(store.ocrEconomy)) return [];
    return store.ocrEconomy.filter((e) => {
      if (!e || typeof e !== 'object' || Array.isArray(e)) return false;
      const ids = [e.accountId, e.account_id].filter((x) => x != null && String(x).trim() !== '').map(String);
      if (!ids.length || ids.some((x) => x !== owner.id)) return false;
      if (e.region == null || e.region === '') return true;
      return canonEconRegionZEM(e.region) != null && canonEconRegionZEM(e.region) === owner.region;
    });
  };
  const enqueueCardQueue = (run) => { /* DH1026D16-ZAT02 та же ограниченная очередь, что wiring: кап глубины и дедлайн ожидания */
    const CARD_QUEUE_MAX230 = 4;
    const depth230 = globalThis.__blitzCardQueueDepth230 || 0;
    if (depth230 >= CARD_QUEUE_MAX230) return Promise.resolve({ ok: false, reason: 'card-queue-full', message: 'Уже выполняется несколько карточек — дождитесь их и повторите.' });
    const queuedAt230 = Date.now();
    const runChecked230 = () => (Date.now() - queuedAt230 > 120000 ? { ok: false, reason: 'stale-card-queue', message: 'Карточка ждала слишком долго и устарела — нажмите ещё раз.' } : run());
    const cardQueue = globalThis.__blitzCardQueue230 || Promise.resolve(); // ПDH0629D16-WI10 общая очередь копирования картинок с wiring-карточками
    globalThis.__blitzCardQueueDepth230 = depth230 + 1;
    const p = cardQueue.then(runChecked230, runChecked230);
    const decDepth230 = () => { globalThis.__blitzCardQueueDepth230 = Math.max(0, (globalThis.__blitzCardQueueDepth230 || 1) - 1); };
    globalThis.__blitzCardQueue230 = p.then(decDepth230, decDepth230);
    return p;
  };
  let lastCompareModel = null;
  let lastCompareOwner = null; // JS09-230: модель привязана к аккаунту
  let compareSeq = 0;

  async function enrichCompare(r, key) {
    // ПП6-КАРТА230: новый запрос сразу сбрасывает прошлую модель — упавшее обогащение не печатает карточку предыдущего соперника как
    // текущую.
    const seq = ++compareSeq;
    lastCompareModel = null;
    lastCompareOwner = null;
    // LA02-230: старые поля результата не переживают новый запрос/ошибку.
    if (r && typeof r === 'object') Object.assign(r, { compare: null, topMe: null, topOpp: null });
    delete r?.stale;
    try {
      const store = d.getStore();
      const meCareer = Object.assign({}, store.career || {});
      // ПCG4-230: личность и топ танков фиксируем ДО await — смена аккаунта во время fetch не строит compare для нового игрока.
      const meNick = cleanName(store.account?.nickname);
      const meAccountId = store.account?.account_id ?? store.account?.accountId ?? null;
      const meRegion = typeof store.account?.region === 'string' ? store.account.region.trim().toLowerCase().replace(/^com$/, 'na') : null; // П29RE29-RE04 владелец — пара ID+регион
      // GR24-230: глубокий снимок до await — мутация строк во время fetch не течёт.
      const meTopTanks = Array.isArray(store.topTanks)
        ? store.topTanks.map((t) => (t && typeof t === 'object' ? { ...t } : t))
        : [];
      const wn = d.computeWn8View(null);
      meCareer.wn8 = wn8ok(wn?.overall ? wn.overall.wn8 : null);
      // П26DZ-TQ07: покрытие WN8 обеих сторон доходит до модели.
      meCareer.wn8Coverage = wn?.overall
        ? { coverageBattles: wn.overall.coverageBattles, totalBattles: wn.overall.totalBattles, coveragePct: wn.overall.coveragePct }
        : null;
      // DH0929-DR10: свежесть моей стороны названа честно (updatedAt
      // последнего обновления), соперник грузится свежим fetch.
      r.meUpdatedAt = store.lastFetchAt || null;
      const oppCareer = Object.assign({}, r.player.career || {});
      oppCareer.wn8 = wn8ok(oppCareer.wn8);
      // GA16-230: личность соперника фиксируем ДО await — мутация r.player.nickname во время fetch не переподписывает карточку.
      const oppNick = cleanName(r.player.nickname);
      const oppAccountId = r.player.account_id;
      const oppRegion = r.player.region;
      // LA01-230: null==null — не личность (ник + safe-int id с обеих сторон).
      if (!identityOk(meNick, meAccountId, oppNick, oppAccountId)) return Object.assign(r, { stale: true });
      let oppTanks = [];
      try {
        const map = await d.fetchTankStats({ account_id: oppAccountId, region: oppRegion }, key);
        const names = d.tankNameMap();
        // AO62/AO63: битая/null строка танка отбрасывается, остальные живут.
        const cnt = (v, max = 1e12) => (Number.isSafeInteger(v) && v >= 0 && v <= max ? v : null);
        const seenTankIds = new Set();
        oppTanks = Object.keys(map || {})
          .map((id) => {
            const t = map[id];
            if (!t || typeof t !== 'object') return null;
            // ПCY56-230: строгий tankId без ведущих нулей/знака/дробей, без дублей.
            if (!/^[1-9]\d*$/.test(String(id))) return null;
            const tankId = Number(id);
            if (!Number.isSafeInteger(tankId) || seenTankIds.has(tankId)) return null;
            // GA15-230: каждое поле читается один раз — stateful getter (5 при проверке, 999999 при записи) не обходит капы.
            const battles = cnt(t.battles, 1000000); // LA07-230: абсолютный кап боёв
            const wins = cnt(t.wins);
            const damage = cnt(t.damage);
            const spotted = cnt(t.spotted);
            const frags = cnt(t.frags);
            const droppedCapture = cnt(t.droppedCapture);
            const rawName = names ? names[id] : null;
            if (battles == null || wins == null || wins > battles || damage == null) return null;
            if (damage > 30000 * battles) return null;
            seenTankIds.add(tankId);
            return {
              tankId: tankId,
              // ПDJ4-230/LA07-230: имя — чистая строка с капом, не объект.
              name: cleanName(rawName) || 'Танк ' + id,
              battles: battles,
              wins: wins,
              damage: damage,
              damageTotal: damage,
              spotted: spotted != null && spotted <= 7 * battles ? spotted : null,
              frags: frags != null && battles > 0 && frags <= Math.max(7 * battles, 14) ? frags : null, // DH0109D17-ZLO03
              // ПDJ4-230: кап защиты базы, как у spotted/frags.
              droppedCapture:
                droppedCapture != null && droppedCapture <= 100 * battles ? droppedCapture : null,
            };
          })
          .filter(Boolean)
          // GR21-230: нулевые бои не нужны модели; список ограничен 500.
          .filter((t) => t.battles > 0)
          .sort((a, b) => b.battles - a.battles)
          .slice(0, 500);
        const avg = d.getAverages();
        if (avg?.tanks) {
          const oppWn8 = d.P1Features.wn8Overall(oppTanks, avg) || {};
          oppCareer.wn8 = wn8ok(oppWn8.wn8);
          oppCareer.wn8Coverage = { coverageBattles: oppWn8.coverageBattles, totalBattles: oppWn8.totalBattles, coveragePct: oppWn8.coveragePct }; // П26DZ-TQ07
        }
      } catch (e) {
        log('[p6-compare] танки соперника недоступны: ' + e?.message);
      }
      // ПCY57-230: устаревший запрос не печатает чужую модель.
      if (seq !== compareSeq) {
        r.stale = true;
        return r;
      }
      const nowStore = d.getStore();
      const nowAccountId = nowStore.account?.account_id ?? nowStore.account?.accountId ?? null;
      const nowRegion = typeof nowStore.account?.region === 'string' ? nowStore.account.region.trim().toLowerCase().replace(/^com$/, 'na') : null; // П29RE29-RE04
      if (cleanName(nowStore.account?.nickname) !== meNick || nowAccountId !== meAccountId || nowRegion !== meRegion) {
        r.stale = true;
        return r;
      }
      r.compare = d.SectionP6.compareModel(meCareer, oppCareer, meNick, oppNick);
      r.topMe = d.SectionP6.topTanksModel(meTopTanks, 5);
      r.topOpp = d.SectionP6.topTanksModel(oppTanks, 5);
      if (seq === compareSeq) {
        lastCompareModel = r.compare || null;
        lastCompareOwner = lastCompareModel
          ? { nickname: meNick != null ? meNick : null, accountId: meAccountId, region: meRegion } // П29RE29-RE04
          : null;
      }
    } catch (e) {
      if (seq === compareSeq) {
        lastCompareModel = null;
        lastCompareOwner = null;
      }
      log('[p6-compare] обогащение не удалось: ' + e?.message);
    }
    return r;
  }

  function p6State(coreStats) {
    // GR19-230: частичный результат вместо all-or-nothing null; каждая секция падает независимо, coreStats=null берёт данные из store.
    let store = {};
    try {
      store = d.getStore() || {};
    } catch (e) {
      log('[p6] store: ' + (e && e.message));
    }
    if (!store || typeof store !== 'object') store = {};
    const core = coreStats && typeof coreStats === 'object' ? coreStats : {};
    const section = (name, fn) => {
      try {
        return fn();
      } catch (e) {
        log('[p6] ' + name + ': ' + (e && e.message));
        return null;
      }
    };
    // LA05-230: медали — своя секция GR19, геттер не роняет p6State.
    // DH0824-BV08: чужая коллекция (метка accountId) не показывается.
    // П26DP-SO03: коллекция — только владельцу пары ID+регион
    // (канон com в na); запись без владельца не показывается.
    const canonMedalRegion = (v) => {
      const r = typeof v === 'string' ? v.trim().toLowerCase() : '';
      return r === 'com' ? 'na' : ['eu', 'na', 'asia'].includes(r) ? r : null;
    };
    const medals = section('medals', () => sanitizeMedals(
      store.medalsFull && store.account &&
        store.medalsFull.accountId != null &&
        String(store.medalsFull.accountId) === String(store.account.account_id) &&
        canonMedalRegion(store.medalsFull.region) != null &&
        canonMedalRegion(store.medalsFull.region) === canonMedalRegion(store.account.region)
        ? store.medalsFull.collection : null));
    return {
      calendar: section('calendar', () => {
        const hist = d.historyChartData() || {};
        return d.SectionP6.calendarModel(hist.days || [], d.gameDayStr(), 84);
      }),
      recap: section('recap', () =>
        d.SectionP6.recapModel({
          nickname: store.account?.nickname,
          career: core.career || store.career || {},
          topTanks: core.topTanks || store.topTanks || [],
          medals,
          battleHistory: store.battleHistory || [],
        }),
      ),
      economy: section('economy', () => d.SectionP6.economyModel(ownEconomyZEM(store))), /* DH1506D16-ZEM04 чужая экономика в p6 не входит */
      medals,
    };
  }

  // DH2114-M7: пауза 429 одна на клиент (main deps), локальный fallback только когда deps не передали (тесты модуля).
  let localRetryUntil = 0;
  const retryGet = () =>
    d.gatewayRetry && typeof d.gatewayRetry.get === 'function'
      ? d.gatewayRetry.get()
      : localRetryUntil;
  const retrySet = (v) => {
    if (d.gatewayRetry && typeof d.gatewayRetry.set === 'function') d.gatewayRetry.set(v);
    else localRetryUntil = v;
  };
  const gatewayInFlight = new Map(); // GR20-230: одинаковые промпты — один вызов
  function askGatewayCoach(prompt, timeoutMs) {
    // DH2249-AK8: дедлайн цепочки в транспорт
    const scrubbed = scrubSecrets(prompt); const content = scrubbed.length > 3900 ? scrubbed.slice(0, 1100).replace(/\s+\S*$/, '') + '\n…\n' + scrubbed.slice(-2796).replace(/^\S*\s+/, '') : scrubbed; // DH1539-JI06 голова+хвост по границе слова
    if (!content.trim()) return Promise.resolve(null);
    const existing = gatewayInFlight.get(content);
    if (existing) return existing;
    const run = askGatewayCoachInner(content, timeoutMs).finally(() =>
      gatewayInFlight.delete(content),
    );
    gatewayInFlight.set(content, run);
    return run;
  }
  async function askGatewayCoachInner(content, timeoutMs) {
    try {
      if (Date.now() < retryGet()) return null;
      const url = gatewayUrlOk(d.gatewayUrl());
      if (!url) return null; // LA04-230: чужой/http шлюз — промпт не уходит
      // Y01: отдельный ID AI; ПСЕРВ230: клиент шлёт только role user.
      const r = await d.postJson(
        url,
        {
          hwidHash: await d.aiInstallId(),
          type: 'T3',
          snapshotHash: d.sha256Hex(content),
          modelHint: 'quality',
          messages: [{ role: 'user', content }],
        },
        { 'Content-Type': 'application/json' },
        Math.min(30000, timeoutMs || 30000),
      );
      let body = null; try { body = JSON.parse(r.body || '{}'); } catch { body = null; } // П24BL-NJ02 статус раньше парсинга: битое тело при 429/402 ставит паузу
      // LA03-230: каждый 429 — cooldown [60,86400]с, мусор/нет срока — 60с.
      // П24AT-LI05: 402/403 коуч-шлюза называются своим именем и ставят
      // ту же паузу, а не общее «не ответил»/устаревшую ошибку длинного пути.
      const setGatewayError = (v) => {
        if (d.gatewayError && typeof d.gatewayError.set === 'function') d.gatewayError.set(v);
      };
      if (r.status === 429) {
        retrySet(Date.now() + retryCooldownMs(body));
        setGatewayError('ИИ-шлюз: лимит запросов (HTTP 429), повтор после паузы');
      } else if (r.status === 402 || r.status === 403) {
        const cappedMs = retryCooldownMs(body);
        retrySet(Date.now() + cappedMs);
        setGatewayError(
          'ИИ-шлюз: дневной лимит исчерпан или отказ (HTTP ' +
            r.status +
            '), повтор через ' +
            Math.round(cappedMs / 1000) +
            ' с',
        );
      } else if (r.status === 200 && body && !body.advice && body.reason) {
        /* DH2206D16-ZJM01 тело 200 advice:null: причина и срок повтора */
        const secRaw = Number(body.retryAfterSec);
        const cappedSec = Math.min(86400, Math.max(1, Number.isFinite(secRaw) && secRaw > 0 ? Math.ceil(secRaw) : 60));
        retrySet(Date.now() + cappedSec * 1000);
        setGatewayError('ИИ-шлюз: совет недоступен (' + body.reason + '), повтор через ' + cappedSec + ' с');
      } else if (r.status !== 200 || !body || !body.advice) {
        setGatewayError(
          r.status >= 500
            ? 'ИИ-шлюз: авария на стороне шлюза (HTTP ' + r.status + ')'
            : 'ИИ-шлюз: неожиданный ответ (HTTP ' + r.status + ')',
        );
      } else setGatewayError('');
      if (r.status !== 200 || !body || !body.advice) return null;
      const v = d.SectionP6.validateRussianAdvice(body.advice, content);
      return v.ok ? v.text : null;
    } catch (e) {
      if (d.gatewayError && typeof d.gatewayError.set === 'function')
        d.gatewayError.set('ИИ-шлюз: сеть недоступна, повтор позже'); // П24AT-LI05
      log('[p6-ai] шлюз недоступен: ' + e?.message);
      return null;
    }
  }

  function attachContextMenu(win) {
    win.webContents.on('context-menu', (_e, params) => {
      try {
        const capturingHotkey = typeof d.capturing === 'function' ? d.capturing() : d.capturing; /* DH1119D16-ZBP02 sweep: p6-меню молчит при захвате */
        if (capturingHotkey === true) return; /* DH1119D16-ZBP02 */
        const items = d.SectionP6.contextMenuModel(params, !d.app.isPackaged, typeof d.tr === 'function' ? d.tr : null, [d.app && typeof d.app.getAppPath === 'function' ? d.app.getAppPath() : null, typeof process !== 'undefined' ? process.resourcesPath : null, typeof __dirname !== 'undefined' ? __dirname : null]); // ПDH0609D16-WD03 корни приложения, как runMenuItemInner
        const template = items.map((it) => ({
          label: it.label,
          click: async () => {
            try { await runMenuItem(win, params, it.id); } catch (err) {
              log('[p6-menu] ' + it.id + ' failed: ' + err?.message);
            }
          },
        }));
        { const popupOpts = { window: win }; const px = params && typeof params.x === 'number' && Number.isFinite(params.x) ? params.x : null; const py = params && typeof params.y === 'number' && Number.isFinite(params.y) ? params.y : null; if (px !== null && py !== null) { let maxX = px; let maxY = py; try { const size = typeof win.getContentSize === 'function' ? win.getContentSize() : null; if (Array.isArray(size) && size[0] > 0 && size[1] > 0) { maxX = size[0] - 1; maxY = size[1] - 1; } } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); /* размер недоступен */ } popupOpts.x = Math.max(0, Math.min(maxX, Math.round(px))); popupOpts.y = Math.max(0, Math.min(maxY, Math.round(py))); } d.Menu.buildFromTemplate(template).popup(popupOpts); } // DH1029D16-ZAX06 меню у фокуса, не у указателя
      } catch (err) { log('[p6-menu] build failed: ' + err?.message); }
    });
  }

  async function runMenuItemInner(win, params, id) {
    const store = d.getStore();
    if (id === 'copy-selection') { const selText = params ? params.selectionText : null; if (typeof selText !== 'string' || !selText) throw new Error('copy-selection: empty'); await Resilience230.writeClipboard230(d.clipboard, 'text', selText); } // DH0944D16-ZAC01/ZAC02 пустое/не-строка буфер не затирает, дедлайн есть
    // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие/bidi символы запрещены/вырезаются намеренно
    else if (id === 'copy-link') { const linkURL = typeof params.linkURL === 'string' ? params.linkURL.trim() : ''; if (linkURL.length > 2048 || !/^(https?:\/\/|mailto:)[^\s\u0000-\u001f\u007f]+$/i.test(linkURL) || (() => { try { const u = new URL(linkURL); if (u.username || u.password) return true; const s = linkURL; const isSecretParam230 = (k) => { const n = String(k).toLowerCase().replace(/[^a-z0-9]/g, ''); if (['monkey', 'hockey', 'keyboard', 'hotkey', 'hotkeys', 'author', 'authors', 'compass', 'tokencount', 'licenseplate', 'barcode', 'zipcode'].includes(n)) return false; return /token|secret|password|passwd|passphrase|credential|private|bearer|oauth|authorization|cookie|webhook|magiclink|passwordreset|resetpassword|onetimecode|codeverifier|clientassertion|securityanswer|securityquestion|recovery|backupcode|twofactor|2fa|csrf|hmac|vault|keystore|jwt|hwid|licen[cs]e|applicationid|clientid|apikey|accesskey|sessionkey|authcode|seedphrase|mnemonic|keymaterial|keyvalue|connectionstring|connectionuri|databaseurl|databaseuri/.test(n) || ['pair', 'paircode', 'pairingcode', 'reset', 'verify', 'confirm', 'invite', 'invitecode', 'activation', 'magic', 'code', 'state', 'session', 'sessionid', 'auth', 'key', 'signature', 'sig', 'otp', 'pin', 'pincode', 'otpcode', 'passcode', 'securitycode', 'verificationcode', 'totp', 'mfa', 'dsn', 'sid', 'xsrf', 'salt', 'seed'].includes(n) || n.startsWith('auth') || n.startsWith('session') || n.endsWith('sessionid') || ['jsessionid', 'phpsessid', 'sessid'].includes(n) || n.startsWith('otp') || (n.length > 3 && n.endsWith('key')); }; /* DH1119D16-ZBO01 составные секретные имена той же широты, что экспорт пакета */ const decodeDeep230 = (v) => { let s = String(v); for (let i = 0; i < 3; i++) { try { const n = decodeURIComponent(s.replace(/\+/g, ' ')); if (n === s) break; s = n; } catch (_e) { break; } } return s; }; /* ПDH0144D17-ZLW05 двойное кодирование имени или значения секрет не прячет */
    const hasSecretPath230 = (rawPath) => { const segs = decodeDeep230(rawPath).split(/[/?#&;]+/).filter(Boolean); for (let i = 0; i + 1 < segs.length; i++) { const seg = segs[i].split('=')[0]; if (isSecretParam230(seg) || ['reset', 'verify', 'confirm', 'invite', 'activate', 'activation', 'magic', 'pair', 'auth', 'token', 'secret', 'session', 'code', 'otp', 'recovery'].includes(String(seg).toLowerCase().replace(/[^a-z0-9]/g, ''))) return true; } return false; }; /* ПDH0144D17-ZLW04 секретный сегмент пути со следующим значением в буфер не предлагается */
    const hasSecretParam230 = (raw) => { if (!raw) return false; try { for (const [k, v] of new URLSearchParams(String(raw).replace(/;/g, '&')).entries()) { if (isSecretParam230(decodeDeep230(k))) return true; const dv = decodeDeep230(v); if (dv && (hasSecretPath230(dv) || (dv.includes('=') && hasSecretParam230(dv.slice(dv.indexOf('?') + 1))))) return true; } } catch (_e2) { return true; } return false; }; /* ПDH0144D17-ZLW05 вложенный секретный путь или параметр в значении перехода тоже отклоняется */ if (hasSecretParam230(u.search.slice(1)) || hasSecretParam230(u.hash.slice(1)) || hasSecretPath230(u.hash.slice(1))) return true; /* ПDH0144D17-ZLW05 фрагмент-путь с секретом */ let pathDec230 = u.pathname; try { pathDec230 = decodeURIComponent(pathDec230); } catch (_e2) { return true; } if (hasSecretParam230(pathDec230.split(';').slice(1).join('&')) || hasSecretParam230(pathDec230.split('/').filter((seg) => seg.includes('=')).join('&')) || hasSecretPath230(pathDec230)) return true; /* ПDH0144D17-ZLW04 обычный секретный сегмент пути со значением */ /* DH1049D16-ZBH03 секрет в query/fragment в буфер не предлагается */ if (u.protocol === 'mailto:') { let dec230 = s; for (let i230 = 0; i230 < 3; i230++) { try { const nxt230 = decodeURIComponent(dec230); if (nxt230 === dec230) break; dec230 = nxt230; } catch (_e2) { return true; } } if (u.search || /[?\r\n]/.test(dec230.slice(7)) || /%(0a|0d|3f|26)/i.test(s)) return true; } /* DH1049D16-ZBH04 закодированные заголовки mailto отклоняются */ return false; } catch (_e) { return true; } })()) throw new Error('copy-link: unsafe linkURL'); /* ПDH0609D16-WD07 */ await Resilience230.writeClipboard230(d.clipboard, 'text', linkURL); } // П29QT29-QT01 + DH0944D16-ZAC01
    else if (id === 'cut') { win.webContents.cut(); const selCut230 = params && typeof params.selectionText === 'string' ? params.selectionText : ''; if (selCut230) Resilience230.noteExternalCopy230(selCut230); else Resilience230.noteExternalUnknownCopy230(); } /* ПDH0144D17-ZLW06 вырезание отмечается в реестре поколений */
    else if (id === 'paste') win.webContents.paste();
    else if (id === 'select-all') win.webContents.selectAll();
    else if (id === 'inspect') win.webContents.inspectElement(params.x, params.y);
    else if (id === 'copy-image' || id === 'save-image') {
      // ПП6-КАРТА230: битый % в file:// имени не умирает молча в логе — тот же честный диалог, что и для нелокальной картинки.
      let img = null;
      if (params.srcURL?.startsWith('file://')) {
        try {
          let pathname = decodeURIComponent(new URL(params.srcURL).pathname);
          // Windows: /C:/... -> C:/...
          if (/^\/[a-zA-Z]:\//.test(pathname)) pathname = pathname.slice(1);
          // DY03: только файлы внутри каталога приложения — произвольный file:// из рендерера не читаем (личные фото/win.ini). GA14-230:
          // dot-сегменты разрешаются лексически (..%2f после decode — тот же выход наружу), symlink — через realpath.
          const norm = (s) => {
            const raw = String(s || '').replace(/\\/g, '/');
            const drive = /^[a-zA-Z]:/.test(raw) ? raw.slice(0, 2) : '';
            const rest = drive ? raw.slice(2) : raw;
            const absolute = rest.startsWith('/');
            const parts = [];
            for (const seg of rest.split('/')) {
              if (!seg || seg === '.') continue;
              if (seg === '..') {
                if (parts.length && parts[parts.length - 1] !== '..') parts.pop();
                else if (!absolute && !drive) parts.push('..');
                continue;
              }
              parts.push(seg);
            }
            return (drive + (absolute ? '/' : '') + parts.join('/')).toLowerCase();
          };
          const roots = [
            d.app && typeof d.app.getAppPath === 'function' ? d.app.getAppPath() : null,
            typeof process !== 'undefined' ? process.resourcesPath : null,
            typeof __dirname !== 'undefined' ? __dirname : null,
          ]
            .map(norm)
            .filter(Boolean);
          const target = norm(pathname);
          let inside = roots.some((r) => target === r || target.startsWith(r + '/'));
          if (inside) {
            try {
              const realTarget = norm(nodeFs.realpathSync(pathname));
              const realRoots = roots.map((r) => {
                try {
                  return norm(nodeFs.realpathSync(r));
                } catch (_e) {
                  return r;
                }
              });
              inside = realRoots.some((r) => realTarget === r || realTarget.startsWith(r + '/'));
            } catch (_e) {
              // Файла нет (или app.asar): лексическая проверка уже пройдена, nativeImage честно даст пустую картинку.
              noteSwallowed(_e);
            }
          }
          if (!inside || !/\.(png|jpe?g|gif|webp|bmp|ico)$/i.test(pathname)) {
            throw new Error('copy-image: path outside app dir');
          }
          img = d.nativeImage.createFromPath(pathname);
        } catch (e) {
          log('[p6-menu] copy-image path: ' + e?.message);
          img = null;
        }
      }
      if (!img || img.isEmpty()) {
        await showMessageBoxZX(win, {
          type: 'info',
          title: 'Blitz Stats',
          message: 'Картинку не удалось прочитать — это не локальный файл приложения.',
        });
        return;
      }
      if (id === 'copy-image') await enqueueCardQueue(() => Resilience230.writeClipboard230(d.clipboard, 'image', img)); // ПDH0629D16-WI10 + DH0944D16-ZAC01 очередь освобождается по дедлайну
      else {
        const openDialog = () =>
          d.dialog.showSaveDialog(win, {
            title: 'Сохранить картинку',
            defaultPath: 'blitz-stats-image-' + (() => { const n = new Date(); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'); })() + '.png', /* DH0859D16-ZR03 sweep: картинки разных дней различимы */
            filters: [{ name: 'PNG', extensions: ['png'] }],
          });
        const r =
          typeof d.dialogGuard === 'function'
            ? await d.dialogGuard(openDialog)
            : await openDialog();
        if (r.canceled && r.reason === 'dialog-in-flight') await showMessageBoxZX(win, { type: 'info', title: 'Blitz Stats', message: 'Диалог уже открыт — завершите его и повторите.' }); // ПBQ-GA06
        else if (!r.canceled && r.filePath) {
          try {
            const pngBufSave = img.toPNG();
            if (!isWholePng(pngBufSave)) throw new Error('save-image: битый PNG'); /* П25CI-PF03: прежний файл не тронут */
            { const __etTD = ensureExtTarget(r.filePath, 'png', (p) => d.fs.existsSync(p)); if (__etTD.needsConfirm) { await showMessageBoxZX(win, { type: 'warning', title: 'Blitz Stats', message: __etTD.message }); } else if (typeof d.isOwnAppFilePath === 'function' && d.isOwnAppFilePath(__etTD.path)) { await showMessageBoxZX(win, { type: 'warning', title: 'Blitz Stats', message: 'Выбранный файл — служебный файл Blitz Stats (живые данные приложения). Экспорт туда запрещён: выберите другое имя или папку.' }); } else AtomicWrite.writeAtomicSync(d.fs, __etTD.path, pngBufSave); } /* DH1926D16-ZHM01 */
          } catch (e) {
            // ПНЕИЗВ2-230: Controlled Folder Access (защита от шифровальщиков) блокирует запись в Документы/Рабочий стол/Изображения
            // незнакомому приложению как обычный EPERM; раньше ошибка уходила только в лог и картинка «молча не сохранялась». Честный
            // диалог с причиной и выходом: другая папка или разрешить приложение в Windows Security.
            log('[p6-menu] save-image write: ' + e?.message);
            await showMessageBoxZX(win, {
              type: 'error',
              title: 'Blitz Stats',
              message:
                'Не удалось сохранить картинку в выбранную папку. ' +
                'Возможно, запись заблокировала защита Windows Controlled Folder Access ' +
                'для защищённых папок (Документы, Рабочий стол, Изображения) ' +
                'или папка недоступна для записи. Выберите другую папку ' +
                'или разрешите Blitz Stats в Windows Security → Защита от вирусов и угроз → ' +
                'Защита от шифровальщиков.',
            });
          }
        }
      }
    } else if (id === 'copy-page-stats') {
      // MAXR2-T8: пустая/невозможная статистика буфер не затирает.
      const text = copyPageStatsText(store, store && store.settings ? store.settings.language : null);
      // П28KN28-KS05: пустая статистика — видимый отказ класса BQ-GA05, не тишина; буфер не трогается.
      if (!text) await showMessageBoxZX(win, { type: 'info', title: 'Blitz Stats', message: 'Пока нет статистики для копирования — сначала загрузите статистику игрока.' });
      else if (!(await writeClipboardText(d, text))) throw new Error('copy-page-stats: clipboard refused'); // ПBQ-GA05: отказ — в диалог
    }
  }

  async function runMenuItem(win, params, id) { try { return await runMenuItemInner(win, params, id); } catch (err) { // ПBQ-GA05: отказ копирования виден на обоих путях меню
    if (['copy-selection', 'copy-link', 'copy-image', 'copy-page-stats'].includes(id)) try { await showMessageBoxZX(win, { type: 'error', title: 'Blitz Stats', message: 'Не удалось скопировать — буфер обмена не принял данные. Попробуйте ещё раз.' }); } catch (_e) { noteSwallowed(_e); } throw err; } }
  // MAXR2-T8: текст копирования только из физически возможных цифр.
  function copyPageStatsText(st, lang) {
    const copyLang = (() => { const l = typeof lang === 'string' ? lang.trim().toLowerCase().split(/[-_]/)[0] : ''; return l === 'ua' ? 'uk' : l === 'en' || l === 'uk' || l === 'ru' ? l : 'ru'; })(); // ПDH0144D17-ZLV02
    const c = st && st.career && typeof st.career === 'object' ? st.career : {};
    const cnt = (v) => (Number.isSafeInteger(v) && v >= 0 && v <= 1000000 ? v : null);
    const dmg = cnt(c.regularBattles) > 0 && typeof c.avgDamage === 'number' && Number.isFinite(c.avgDamage) && c.avgDamage >= 0 && c.avgDamage <= Math.max(20000, 50000 / c.regularBattles) ? c.avgDamage : null; // П28OC28DH-OC01/OC02 динамический кап и знаменатель боёв
    // П23CO-HS02: русский формат как в интерфейсе (запятая, группировка, склонение).
    /* П26ED-UD03: сотые процента — точным half-up по целым счётчикам
       (BigInt), как экран; float+toFixed давал 2,67 вместо 2,68. */
    const pctText = (w, b) => { const h = Number((20000n * BigInt(w) + BigInt(b)) / (2n * BigInt(b))); const sep = copyLang === 'en' ? '.' : ','; if (w > 0 && h <= 0) return '<0' + sep + '01%'; const hh = w < b && h >= 10000 ? 9999 : h; return Math.floor(hh / 100) + sep + String(hh % 100).padStart(2, '0') + '%'; }; const grouped = (v) => Math.round(v).toLocaleString(copyLang === 'en' ? 'en-US' : copyLang === 'uk' ? 'uk-UA' : 'ru-RU');
    const battlesWord = (n) => { if (copyLang === 'en') return n === 1 ? 'battle' : 'battles'; const a = Math.abs(n) % 100; const b = a % 10; const f = copyLang === 'uk' ? ['бій', 'бої', 'боїв'] : ['бой', 'боя', 'боёв']; if (a > 10 && a < 20) return f[2]; if (b > 1 && b < 5) return f[1]; if (b === 1) return f[0]; return f[2]; };
    // DH1604-JW08: винрейт пересчётом из wins/battles; ник — ＠ вместо @, markdown экранирован, как buildStatsText.
    const wins = cnt(c.wins); const battles = cnt(c.regularBattles);
    const winrate = battles != null && battles > 0 && wins != null && wins <= battles ? (100 * wins) / battles : null;
    const nickRaw = st && st.account && typeof st.account.nickname === 'string' ? st.account.nickname : null;
    // П27FV-XB06: ник чистится тем же классом, что cleanTextLine виджета
    // (widget-stats-text.js): bidi/zero-width/C1/невидимки/одиночные
    // суррогаты срезаются, схема URL и www. не автолинкуются, markdown
    // экранируется включая скобки ссылки [x](y); кап 64 кодовых точек
    // после чистки. Функция самодостаточна (proof извлекает её дословно).
    const nickClean = (v) => {
      const chars = [...v];
      let out = '';
      for (let ci = 0; ci < chars.length; ci++) {
        const ch = chars[ci];
        const code = ch.codePointAt(0);
        const invisible =
          [0x034f, 0x115f, 0x1160, 0x17b4, 0x17b5, 0x2800, 0x3164, 0xffa0, 0xfffe, 0xffff, 0x00ad, 0x180e, 0xfeff, 0x061c].includes(code) ||
          [[0xfff9, 0xfffb], [0x200b, 0x200f], [0x202a, 0x202e], [0x2060, 0x2064], [0x2066, 0x206f], [0xe0000, 0xe007f], [0xd800, 0xdfff]].some(([lo, hi]) => code >= lo && code <= hi);
        const zwjJoin = code === 0x200d && ci > 0 && ci + 1 < chars.length && /\p{Extended_Pictographic}/u.test(chars[ci - 1]) && /\p{Extended_Pictographic}/u.test(chars[ci + 1]);
        const lineBreak = code < 32 || code === 127 || (code >= 0x80 && code <= 0x9f) || code === 0x2028 || code === 0x2029;
        out += lineBreak ? ' ' : invisible && !zwjJoin ? '' : ch;
      }
      return out
        .replace(/@/g, '＠')
        .replace(/([a-z][a-z0-9+.-]*):\/\//gi, '$1：//')
        .replace(/\bwww\./gi, 'www．')
        .replace(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?![a-z0-9-])/gi, (m) => m.replace(/\./g, '．')) /* ПDH0509D16-VP02 голый домен в нике не автолинковывается */
        .replace(/([\\`*_~|>[\]])/g, '\\$1')
        .replace(/\s+/g, ' ')
        .trim();
    };
    const nick = nickRaw ? [...nickClean(nickRaw)].slice(0, 64).join('').trim() || null : null;
    const copyLabels = copyLang === 'en' ? { wins: ' wins', dmg: ' avg damage' } : copyLang === 'uk' ? { wins: ' перемог', dmg: ' сер. шкоди' } : { wins: ' побед', dmg: ' ср. урона' };
    const parts = [nick, winrate != null ? pctText(wins, battles) + copyLabels.wins : null, dmg != null ? (dmg > 0 && dmg < 0.5 ? '<1' : grouped(dmg)) + copyLabels.dmg : null, battles != null ? grouped(battles) + ' ' + battlesWord(battles) : null].filter(Boolean);
    return parts.length > 1 || (parts.length === 1 && winrate != null) ? parts.join(' · ') : '';
  }
  async function writeClipboardText(deps, text) {
    if (typeof text !== 'string' || !text) return false;
    try { await Resilience230.writeClipboard230(deps.clipboard, 'text', text); return true; } catch { return false; }
  }

  function registerIpc() {
    d.ipcMain.handle('p6-card-png', (_e, opts) => enqueueCardQueue(async () => { // ПDH0629D16-WI10 сериализовано с остальными карточками
      // GA18-230: kind/mode читаются один раз — getter copy->save не обходит проверку и не открывает save-dialog.
      const kindIn = opts ? opts.kind : undefined;
      const modeIn = opts ? opts.mode : undefined;
      // ПCY54-230: мусорный kind/mode отклоняется, а не становится recap/copy.
      if (kindIn !== undefined && !['compare', 'recap'].includes(kindIn)) return { ok: false, reason: 'bad-kind', message: 'Неизвестный вид карточки.' };
      if (modeIn !== undefined && !['copy', 'save'].includes(modeIn)) return { ok: false, reason: 'bad-mode', message: 'Неизвестный режим карточки.' };
      const kind = kindIn === 'compare' ? 'compare' : 'recap';
      const mode = modeIn === 'save' ? 'save' : 'copy';
      let cardOwner = null; /* DH0859D16-ZR03: снимок владельца карточки до render-await */
      let svg = null;
      if (kind === 'compare') {
        if (!lastCompareModel) {
          return { ok: false, reason: 'empty', message: 'Сначала сравните игроков.' };
        }
        // JS09-230: аккаунт сменился после сравнения — старая карточка предыдущего игрока не копируется как текущая.
        const curStore = d.getStore() || {};
        const curId = curStore.account?.account_id ?? curStore.account?.accountId ?? null;
        const curNick = curStore.account?.nickname != null ? curStore.account.nickname : null;
        const curRegion = typeof curStore.account?.region === 'string' ? curStore.account.region.trim().toLowerCase().replace(/^com$/, 'na') : null; // П29RE29-RE04
        if (
          !lastCompareOwner ||
          lastCompareOwner.accountId !== curId ||
          lastCompareOwner.nickname !== curNick ||
          lastCompareOwner.region !== curRegion
        ) {
          lastCompareModel = null;
          lastCompareOwner = null;
          return { ok: false, reason: 'stale-account', message: 'Аккаунт сменился — сравните игроков заново.', };
        }
        cardOwner = { nickname: lastCompareOwner.nickname, region: lastCompareOwner.region, accountId: lastCompareOwner.accountId }; /* DH0859D16-ZR03 */
        svg = d.SectionP6.compareSvg(lastCompareModel);
      } else {
        const store = d.getStore();
        cardOwner = store.account ? { nickname: store.account.nickname, region: typeof store.account.region === 'string' ? store.account.region.trim().toLowerCase().replace(/^com$/, 'na') : null, accountId: store.account.account_id ?? store.account.accountId ?? store.account.id ?? null } : null; /* DH0859D16-ZR03 */
        const st = p6State({ career: store.career, topTanks: store.topTanks || [] });
        // JS08-230: recap=null (модель упала) — честный ok:false.
        if (!st?.recap || st.recap.empty) {
          return { ok: false, reason: 'empty', message: 'Пока нет статистики для карточки.' };
        }
        svg = d.SectionP6.recapSvg(st.recap);
      }
      try {
        const img = await d.renderSvgImage(svg, 800, 450);
        // ПAJ-CR07: пустая картинка/битый PNG — отказ до буфера/файла.
        let imgEmpty = !img;
        try { if (img && typeof img.isEmpty === 'function' && img.isEmpty()) imgEmpty = true; } catch { imgEmpty = true; }
        const pngBuf = !imgEmpty && typeof img.toPNG === 'function' ? img.toPNG() : null;
        if (imgEmpty || !isWholePng(pngBuf)) /* П25CI-PF03: целый PNG до буфера/файла */
          return { ok: false, reason: 'render-empty', message: 'Не удалось сделать карточку: пустая картинка.' };
        if (mode === 'save') {
          const win = d.getMainWin(); /* DH1026D16-ZAT06 родитель — главное окно-инициатор, не текущий фокус после очереди */
          const cardDay = (() => { const n = new Date(); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'); })();
          const cardNick = cleanName(cardOwner && cardOwner.nickname) || kind;
          const cardRegion = ['eu', 'na', 'asia', 'ru'].includes(cardOwner && cardOwner.region) ? cardOwner.region : 'no-region';
          const cardId = /^[1-9]\d{0,15}$/.test(String(cardOwner && cardOwner.accountId != null ? cardOwner.accountId : '')) ? String(cardOwner.accountId) : 'no-id';
          const openDialog = () =>
            d.dialog.showSaveDialog(win, {
              title: 'Сохранить карточку',
              defaultPath: 'blitz-stats-' + kind + '-' + cardNick.replace(/[^\p{L}\p{N}\p{M}_-]+/gu, '-').replace(/(^|[-_])\p{M}+/gu, '$1') /* DH1859D16-ZGZ05 */ + '-' + cardRegion + '-' + cardId + '-' + cardDay + '.png', /* DH0859D16-ZR03: ник+регион+id+дата, как YE05 */
              filters: [{ name: 'PNG', extensions: ['png'] }],
            });
          const r =
            typeof d.dialogGuard === 'function'
              ? await d.dialogGuard(openDialog)
              : await openDialog();
          if (r.canceled || !r.filePath) return r.reason === 'dialog-in-flight' ? { ok: false, reason: 'dialog-in-flight', message: 'Диалог уже открыт — завершите его и повторите.' } : { ok: false, reason: 'cancelled' }; /* П25CI-PE03 */
          { const __etTD = ensureExtTarget(r.filePath, 'png', (p) => d.fs.existsSync(p)); if (__etTD.needsConfirm) return { ok: false, reason: 'overwrite-not-confirmed', message: __etTD.message }; if (typeof d.isOwnAppFilePath === 'function' && d.isOwnAppFilePath(__etTD.path)) return { ok: false, reason: 'own-app-file', message: 'Выбранный файл — служебный файл Blitz Stats (живые данные приложения). Экспорт туда запрещён: выберите другое имя или папку.' }; r.filePath = __etTD.path; } AtomicWrite.writeAtomicSync(d.fs, r.filePath, pngBuf); /* DH1926D16-ZHM01 */
          return { ok: true, mode: mode, path: r.filePath };
        }
        if (typeof d.clipboard.writeImage === 'function') await Resilience230.writeClipboard230(d.clipboard, 'image', img); // DH0944D16-ZAC01
        else {
          await Resilience230.writeClipboard230(d.clipboard, 'write', [
            new d.ClipboardItem({ 'image/png': new Blob([pngBuf], { type: 'image/png' }) }),
          ]);
        }
        return { ok: true, mode: mode, width: 800, height: 450 };
      } catch (err) {
        return { ok: false, message: mode === 'copy' ? 'Не удалось скопировать карточку — буфер обмена не принял картинку. Попробуйте ещё раз.' : err?.code ? exportWriteErrorMessage(err) : 'Не удалось сохранить карточку. Попробуйте другую папку.', }; /* ПDH0509D16-VP06 совет про папку только при сохранении */ // П26EM-VF09 сырой путь/код только в лог
      }
    }));
    d.ipcMain.handle('ocr-economy-add', (_e, input) => {
      if (!d.isPlainObj(input)) return { ok: false, reason: 'bad-data', message: 'Нет данных боя.' };
      // GA17-230: поля входа читаются один раз — getter credits (100 при проверке, 999999999 при записи) не обходит кап.
      const snap = {
        text: input.text,
        tank: input.tank,
        credits: input.credits,
        xp: input.xp,
        durationMin: input.durationMin,
      };
      const text = typeof snap.text === 'string' ? snap.text.slice(0, 4000) : '';
      const parsed = text ? d.SectionA.parseBattleResultText(text) : {};
      // ПП6-КАРТА230: честный парсинг — «12,5» это 12.5 (не 125), «1e3» и «-500» не превращаются в 13/+500 вырезанием символов, а
      // отклоняются. Пробелы-разделители тысяч («30 000») допустимы.
      const numOrUndef = (v) => {
        if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : undefined;
        if (typeof v !== 'string') return undefined;
        // П27GB-XE01/XE06-класс: группировка только строго по три («12 34» — не 1234).
        const raw = v.trim();
        if (!/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[.,]\d+)?$/.test(raw)) return undefined;
        const n = Number(raw.replace(/[ \u00a0\u202f]/g, '').replace(',', '.'));
        return Number.isFinite(n) && n >= 0 ? n : undefined;
      };
      // AO64: дробные кредиты и астрономический xp отклоняются здесь, а не полагаемся только на валидатор модели.
      const creditsIn = numOrUndef(snap.credits);
      const xpIn = numOrUndef(snap.xp);
      const durIn = numOrUndef(snap.durationMin);
      // П27GB-XE01: пустое необязательное поле = «не задано» (форма шлёт ''), а не ошибка всей записи.
      const present = (v) => v != null && !(typeof v === 'string' && v.trim() === '');
      // ПDH0114D16-SW04: отказ называет поле и причину по каждому полю,
      // а не общее «невозможные цифры» на три разных поля.
      const badParts = [];
      if (
        present(snap.credits) &&
        (creditsIn == null || !Number.isInteger(creditsIn) || Math.abs(creditsIn) > 10000000)
      )
        badParts.push(
          'кредиты — целое число от -10 000 000 до 10 000 000, группировка только строго по три цифры',
        );
      if (present(snap.xp) && (xpIn == null || !Number.isInteger(xpIn) || xpIn > 100000))
        badParts.push('опыт — целое число от 0 до 100 000, группировка только строго по три цифры');
      if (present(snap.durationMin) && (durIn == null || durIn <= 0 || durIn > 180))
        badParts.push('длительность — число минут больше 0 и не больше 180');
      if (badParts.length)
        return {
          ok: false,
          reason: 'bad-data',
          message: 'Не записано, проверьте поле: ' + badParts.join('; ') + '.',
        };
      const v = d.SectionP6.validateEconomyEntry(
        {
          text: text,
          tank: snap.tank,
          credits: creditsIn,
          xp: xpIn,
          durationMin: durIn,
        },
        parsed,
      );
      if (!v.ok) return v;
      const store = d.getStore();
      const econOwner = econOwnerZEM(store); /* DH1506D16-ZEM05 ручная запись несёт владельца, как авто-OCR */
      if (econOwner && v.entry) v.entry = Object.assign({}, v.entry, { accountId: /^\d+$/.test(econOwner.id) && Number.isSafeInteger(Number(econOwner.id)) ? Number(econOwner.id) : econOwner.id, region: econOwner.region });
      if (!Array.isArray(store.ocrEconomy)) store.ocrEconomy = [];
      // GR22-230: модель экономики считается безопасно (throw после save не роняет handler и не провоцирует дубль ретраем).
      const safeEconomy = () => {
        try {
          return d.SectionP6.economyModel(ownEconomyZEM(store)); /* DH1506D16-ZEM04 */
        } catch (e) {
          log('[p6-economy] model: ' + (e && e.message));
          return null;
        }
      };
      // GR22-230: повтор той же записи в пределах минуты — ретрай, не дубль.
      const lastEntry = store.ocrEconomy[store.ocrEconomy.length - 1];
      if (lastEntry && v.entry && String(lastEntry.accountId ?? lastEntry.account_id ?? '') === String(v.entry.accountId ?? '') && canonEconRegionZEM(lastEntry.region) === canonEconRegionZEM(v.entry.region) && ['tank', 'credits', 'xp', 'damage', 'win', 'durationMin', 'source'].every( (k) => (lastEntry[k] ?? null) === (v.entry[k] ?? null),)
      ) { /* DH1506D16-ZEM04 чужая/немаркированная запись ручную не дедупит */
        const lt = Date.parse(lastEntry.at),
          nt = Date.parse(v.entry.at);
        // JS10-230: битое at старой записи не дедупит новый бой вечно.
        if (Number.isFinite(lt) && Number.isFinite(nt) && Math.abs(nt - lt) < 60000) return { ok: true, entry: lastEntry, economy: safeEconomy(), deduped: true };
      }
      const prevEconomy = store.ocrEconomy;
      store.ocrEconomy = store.ocrEconomy.concat([v.entry]).slice(-500);
      try {
        d.saveStore();
      } catch (e) {
        // AO65: запись откатывается — retry не создаст дубль.
        store.ocrEconomy = prevEconomy;
        log('[p6-economy] save: ' + e?.message);
        return { ok: false, reason: 'save-failed', message: 'Не удалось сохранить запись.' };
      }
      // ПCY55-230: broadcast после save не роняет handler (retry = дубль).
      try {
        d.broadcast();
      } catch (e) {
        log('[p6-economy] broadcast: ' + e?.message);
      }
      return { ok: true, entry: v.entry, economy: safeEconomy() };
    });
  }

  return { enrichCompare: enrichCompare, p6State: p6State, askGatewayCoach: askGatewayCoach, attachContextMenu: attachContextMenu, runMenuItem: runMenuItem, registerIpc: registerIpc, }; // П23AV-EB01
}

module.exports = { createP6: createP6 };
