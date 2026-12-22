// Blitz Stats — раздел А13, вторая половина (распил порция 17):
// пара OCR↔API и срок годности, захват кадра, онбординг (п.153),
// собственная таблица expected WN8 (п.155). Дословно из
// section-a13.js; публичный API прежний — реэкспорт оттуда (===).
const WgAccuracy = require('./wg-accuracy.js');
const { strictNum, strictInt, strictCount, normalizeId } = require('./strict-num230.js');
const A13Wn8Core = require('./section-a13-wn8-core230.js'); // headroom-распил 2.3.0: онбординг п.153
const { isObj, onboardingState, normalizeOnboardingNickname, entryTimeMs, apiBattleTimeMs } =
  A13Wn8Core; // группа E: время пары OCR-API в core (лимит строк)
// П23CO-HS01: форма «бой/боя/боёв» по числу (как pluralBattlesR в trend).
function battlesWordR(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return 'боёв';
  if (!Number.isInteger(n)) return 'боя'; // П25CY-RA04
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return 'боёв';
  if (b > 1 && b < 5) return 'боя';
  if (b === 1) return 'бой';
  return 'боёв';
}
// П26DJ-SA01: форма «игрок/игрока/игроков» по числу, как бои рядом.
function playersWordR(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return 'игроков';
  if (!Number.isInteger(n)) return 'игрока';
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return 'игроков';
  if (b > 1 && b < 5) return 'игрока';
  if (b === 1) return 'игрок';
  return 'игроков';
}

// Пара OCR↔API и срок годности (ПА13 п.2): запись живёт 30 минут, старая — expired и не сверяется с чужим боем (очередь не смещается).
const PRELIMINARY_TTL_MS = 30 * 60 * 1000;
// Expired для preliminary старше TTL; возвращает число помеченных.
function expirePreliminary(list, nowMs) {
  // HB17-230: nowMs=0/мусор — отсутствие времени: не судим о сроке
  // (не эпоха 1970 и не «сейчас» задним числом), записи не трогаем.
  if (strictNum(nowMs) == null || strictNum(nowMs) <= 0) return 0;
  let now = strictNum(nowMs);
  // FY26-230: now в секундах — не 1970 год: свежий вход не выгасает.
  if (now > 0 && now < 1e11) now *= 1000;
  let expired = 0;
  for (let i = 0; i < (Array.isArray(list) ? list.length : 0); i++) {
    const e = list[i];
    if (e?.status !== 'preliminary') continue;
    const at = entryTimeMs(e);
    // EW16-230: wpis z przyszlosci (skew zegara) tez wygasa, nie czeka
    // na sparowanie z cudzym bojem jutro.
    if (at == null || now - at > PRELIMINARY_TTL_MS || at > now + 10 * 60 * 1000) {
      /* DH1144D16-ZBY06: выгасание от времени боя не уже окна пары +10 мин */
      try {
        list[i] = Object.assign({}, e, {
          status: 'expired',
          preliminary: false,
          expiredReason:
            at == null
              ? 'нет времени записи'
              : at > now + 10 * 60 * 1000
                ? 'время записи из будущего (расхождение часов)'
                : 'старше 30 минут без пары из API',
        });
      } catch (_e) {
        /* frozen-список: счётчик не врёт */ if (globalThis.__blitzNoteSwallowed)
          globalThis.__blitzNoteSwallowed(_e);
      }
      // ПDJ2-230: считаем только реально помеченные (frozen list).
      if (list[i] && list[i].status === 'expired') expired += 1;
    }
  }
  return expired;
}
// Выбор пары: k>1 → expired без ложного mismatch (один бой внутри агрегата не сверяется); k=1 → ранняя запись в окне TTL, танк не противоречит. Нет пары — null, запись ждёт до TTL.
function pickPreliminaryForApi(list, apiEntry) {
  const entries = Array.isArray(list) ? list : [];
  const apiAt = apiBattleTimeMs(apiEntry);
  // Без времени боя API пара не выбирается: запись 2020 года не
  // цепляется к сегодняшнему бою по одному танку.
  // FY25-230: пара из будущего (api at 2099) не выбирается.
  if (apiAt == null || apiAt > Date.now() + 5 * 60 * 1000) return null;
  const k = strictCount(apiEntry?.battles);
  if (k == null || k < 1) return null;
  const order = entries
    .map((e, i) => ({ e, i, at: e ? entryTimeMs(e) : null }))
    .sort((a, b) => (a.at == null ? Infinity : a.at) - (b.at == null ? Infinity : b.at)); // AE: ранняя запись окна
  for (const { e, i } of order) {
    if (e?.status !== 'preliminary') continue;
    const at = entryTimeMs(e);
    if (at == null || at > Date.now() + 5 * 60 * 1000) continue;
    // AO35: запись OCR делается ПОСЛЕ боя; запись заметно раньше боя
    // API — другой бой, не пара (допуск на расхождение часов 2 мин).
    // EW17-230: ekran wynikow to minuty po boju, nie +20 min — pozniejszy
    // wpis to inny boj, okno pary +10 min (TTL zycia wpisu bez zmian).
    if (at < apiAt - 2 * 60 * 1000 || at - apiAt > 10 * 60 * 1000) continue;
    const tankKeyRW = (t) =>
      A13Wn8Core.translitTankName(
        String(t || '')
          .trim()
          .toLowerCase(),
      ).replace(/[\s_.()[\]-]+/g, ''); // П29RW29-RW03 ИС-7 == IS-7 в паре
    const ot = tankKeyRW(e.tank);
    const at2 = tankKeyRW(apiEntry?.tank);
    // JS13-230: агрегат другого танка не выгасает запись OCR: танк
    // проверяется до ветки k>1, а не после неё.
    if (ot && at2 && ot !== at2) continue;
    // П28JP-KA05: известный чужой владелец (accountId/регион, com=na) — не пара и не агрегат; неизвестный — legacy.
    const oid = (v) =>
      v == null || v === ''
        ? null
        : normalizeId(v) != null
          ? 'id:' + normalizeId(v)
          : 'bad:' + String(v).trim().toLowerCase(); // П29RW29-RW04 заданные разные битые id — расхождение владельцев, не legacy
    const oreg = (v) =>
      typeof v === 'string' && v.trim() ? v.trim().toLowerCase().replace(/^com$/, 'na') : null;
    const knownReg = (r) => r === 'eu' || r === 'na' || r === 'asia';
    const eIds = [e.accountId, e.account_id, e.ownerAccountId, e.owner_account_id]
      .map(oid)
      .filter(Boolean);
    const aIds = [
      apiEntry.accountId,
      apiEntry.account_id,
      apiEntry.ownerAccountId,
      apiEntry.owner_account_id,
    ]
      .map(oid)
      .filter(Boolean);
    const eRegs = [e.region, e.ownerRegion, e.owner_region].map(oreg).filter(Boolean);
    const aRegs = [apiEntry.region, apiEntry.ownerRegion, apiEntry.owner_region]
      .map(oreg)
      .filter(Boolean); /* ПDH1246D16-ZCX02 владелец пары всеми формами метки */
    if (
      new Set(eIds).size > 1 ||
      new Set(aIds).size > 1 ||
      (eIds.length && aIds.length && eIds[0] !== aIds[0]) ||
      new Set(eRegs).size > 1 ||
      new Set(aRegs).size > 1 ||
      (eRegs.length && aRegs.length && (eRegs[0] !== aRegs[0] || !knownReg(eRegs[0])))
    )
      continue; /* ПDH1246D16-ZCX02 чужой/конфликтный владелец — не пара */ // П29RW29-RW05 неизвестный регион с обеих сторон — не доказательство пары // biome-ignore format: лимит модуля
    if (k > 1) return { index: i, action: 'expire-aggregate' };
    return { index: i, action: 'pair' };
  }
  return null;
}

// Захват — экран игры по display_id, не первый попавшийся (ПА13 п.6):
// нет совпадения при нескольких экранах — null, чужой экран не снимаем.
function pickCaptureSource(sources, gameDisplayId) {
  const list = (Array.isArray(sources) ? sources : []).filter((s) => {
    try {
      return s?.thumbnail && typeof s.thumbnail.isEmpty === 'function' && !s.thumbnail.isEmpty();
    } catch (_e) {
      return false; // ПDJ2-230: бросающий isEmpty — источник недоступен
    }
  });
  if (!list.length) return null;
  if (gameDisplayId != null && gameDisplayId !== '') {
    const hit = list.find((s) => String(s.display_id) === String(gameDisplayId));
    if (hit) return hit;
    // ПCG4-230: задан экран игры, но совпадения нет — чужой экран не снимаем.
    return null;
  }
  /* П26EF-UK07: без display игры fallback — только источник-экран,
     одиночное чужое окно экраном игры не называется. */
  const screens = list.filter((s) => {
    try {
      return (typeof s.id === 'string' && s.id.startsWith('screen:')) || s.display_id != null;
    } catch (_e) {
      return false;
    }
  });
  return screens.length === 1 ? screens[0] : null;
}
// Дешёвая подпись кадра: неизменный экран не гоняется через OCR.
function frameSignature(bitmap) {
  if (!bitmap?.length) return null;
  // AO43: хеш по ВСЕМ байтам кадра — сэмпл пропускал малые изменения
  // (курсор/анимация считались тем же экраном и наоборот).
  // ПDJ2-230: TypedArray хэшируется по байтам (Uint16: длина в
  // элементах резала хвост), строка — по кодовым единицам, не коллизия.
  let h = 2166136261;
  if (typeof bitmap === 'string') {
    for (let i = 0; i < bitmap.length; i++) {
      const code = bitmap.charCodeAt(i);
      h ^= code & 0xff;
      h = Math.imul(h, 16777619);
      h ^= code >> 8;
      h = Math.imul(h, 16777619);
    }
    return 's' + bitmap.length + ':' + (h >>> 0).toString(16);
  }
  const bytes = ArrayBuffer.isView(bitmap)
    ? new Uint8Array(bitmap.buffer, bitmap.byteOffset, bitmap.byteLength)
    : bitmap;
  const len = bytes.length;
  if (bytes.byteOffset != null && bytes.byteOffset % 4 === 0 && len % 4 === 0) {
    const words = new Uint32Array(bytes.buffer, bytes.byteOffset, len / 4);
    for (let i = 0; i < words.length; i++) {
      h ^= words[i];
      h = Math.imul(h, 16777619);
    }
  } else {
    for (let i = 0; i < len; i++) {
      // FY27-230: plain array вне диапазона байта не коллидирует по
      // усечению (256 != 0), дыра/не-целое — честный null.
      if (!Number.isInteger(bytes[i]) || bytes[i] < 0 || bytes[i] > 255) return null;
      h ^= bytes[i] & 0xff;
      h = Math.imul(h, 16777619);
    }
  }
  return len + ':' + (h >>> 0).toString(16);
}

// Решение о захвате: тоггл + игра запущена + кулдаун + не тот же экран.
// Чистая функция состояния; таймером владеет section-a13-main.js.
const CAPTURE_COOLDOWN_MS = 90000; // один экран результатов не снимаем дважды
const CAPTURE_INTERVAL_MS = 2000; // SPEED230: опрос 2с (было 5с): probe-гейт держит нагрузку боя ниже прежней, попап раньше в среднем на 1.5с
function probeBackoffMsVA(streak) {
  const n = strictCount(streak);
  return n == null || n < 3 ? CAPTURE_INTERVAL_MS : n < 6 ? 5000 : 10000;
} // ПDH0426D16-VA01 серия «не результат»: 2с -> 5с -> 10с потолок
function captureDecision(state, nowMs) {
  const s = state || {};
  if (s.enabled !== true)
    return {
      capture: false,
      reason: 'выключено в настройках (захват экрана — только по явному включению)',
    };
  if (s.screenLocked === true)
    return { capture: false, reason: 'экран заблокирован — захват на паузе' }; // ED02-230
  if (s.gameRunning !== true) return { capture: false, reason: 'игра не запущена' };
  if (s.inFlight) return { capture: false, reason: 'предыдущее распознавание ещё идёт' };
  // HB17-230: без текущего времени кулдаун не вычислить — честный отказ.
  if (strictNum(nowMs) == null || strictNum(nowMs) <= 0)
    return { capture: false, reason: 'нет текущего времени — проверьте часы' };
  // LJ05-230: секунды (форма WG) — не 1970 год: как expirePreliminary
  // (FY26), обе метки нормализуются к мс до кулдауна.
  const toMs = (v) => (v != null && v > 0 && v < 1e11 ? v * 1000 : v);
  const now = toMs(strictNum(nowMs));
  const backoffMsVA = probeBackoffMsVA(s.probeMissStreak); // ПDH0426D16-VA01
  const lastMissVA = toMs(strictNum(s.lastProbeMissAt)); // ПDH0426D16-VA01
  if (
    backoffMsVA > CAPTURE_INTERVAL_MS &&
    lastMissVA != null &&
    lastMissVA <= now + 5000 &&
    now - lastMissVA < backoffMsVA
  )
    return {
      capture: false,
      reason: 'probe-backoff: экран результатов пока не виден, пауза между захватами увеличена',
      retryAfterMs: backoffMsVA - (now - lastMissVA),
    }; // ПDH0426D16-VA01 откат часов паузу не вешает
  const lastOk = toMs(strictNum(s.lastSuccessAt));
  // ПCV8-230: метка из будущего — сдвиг часов, не кулдаун на сутки.
  if (lastOk != null && lastOk > now + 5000)
    return {
      capture: true,
      reason: 'можно снимать экран результатов (метка прошлого боя из будущего — проверьте часы)',
    };
  // DH0644-VK06: кулдаун не блокирует захват (быстрый бой внутри 90 с); тот же экран держат подпись кадра и дедуп в a13-main.
  if (lastOk != null && lastOk > 0 && now - lastOk < CAPTURE_COOLDOWN_MS)
    return {
      capture: true,
      cooldown: true,
      reason: 'можно снимать экран результатов (кулдаун: тот же экран отсечёт дедуп)',
    };
  return { capture: true, reason: 'можно снимать экран результатов' };
}

// ---------- п.155: собственная таблица expected WN8 ----------

// Пороги честности: expected по танку публикуется только при достаточной
// выборке; «приблизительный» — пока игроков мало. Один игрок (свой
// аккаунт) — не эталон: WN8 по себе всегда ~1565, поэтому цифра не
// показывается, только таблица с пометкой о нехватке выборки.
const EXPECTED_MIN_BATTLES = 100; // боёв на танк в выборке
const EXPECTED_MIN_PLAYERS = 30; // игроков для не-приблизительного expected
const EXPECTED_MIN_PLAYERS_ANY = 5; // ниже — WN8 не считается вовсе

// samples: [{tankId, accountId?, battles, wins, damage, frags, spotted,
// droppedCapture}] — суммарная статистика игрока по танку из наших
// снапшотов. Агрегат — фундамент П5 (wg-accuracy.aggregateExpected) для
// урона/фрагов/винрейта + spotted/defense здесь (формуле WN8 нужны все).
// Дедуп по (accountId,tankId) (ПА13 п.5): один игрок+танк — один сэмпл
// с max боями; дубли не пробивают порог. Без accountId — анонимный
// агрегат по танку, тоже один.
function validSample(s) {
  if (!isObj(s) || normalizeId(s.tankId) == null) return false;
  const b = strictCount(s.battles);
  if (b == null || b < 1) return false;
  const w = strictCount(s.wins);
  if (w == null || w > b) return false;
  if (strictCount(s.damage) == null || strictCount(s.frags) == null) return false;
  if (s.spotted != null && strictCount(s.spotted) == null) return false;
  if (s.droppedCapture != null && strictCount(s.droppedCapture) == null) return false;
  // JS06-230: физические капы на бой (как верхние капы expected WN8):
  // spotted/def 1000 за бой — невозможная выборка, не usable expected.
  if (s.damage > 30000 * b || s.frags > Math.max(7 * b, 14)) return false; // DH0109D17-ZLO03
  if (s.spotted != null && s.spotted > 7 * b) return false;
  if (s.droppedCapture != null && s.droppedCapture > 20 * b) return false;
  if (s.accountId != null && normalizeId(s.accountId) == null) return false;
  return true;
}
function dedupeSamples(samples) {
  // П26DW-TJ04: равные бои при разных счётчиках — конфликт, сэмпл
  // исключается целиком; порядок входа итог не решает.
  const byKey = new Map();
  for (const rawSample of Array.isArray(samples) ? samples : []) {
    if (!isObj(rawSample) || normalizeId(rawSample.tankId) == null) continue;
    if (!(strictCount(rawSample.battles) > 0)) continue;
    const acc = rawSample.accountId == null ? 'anon' : normalizeId(rawSample.accountId);
    if (acc == null) continue;
    const s = Object.assign({}, rawSample, {
      tankId: normalizeId(rawSample.tankId),
      accountId: rawSample.accountId == null ? rawSample.accountId : acc,
    });
    const key = acc + '|' + s.tankId;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(s);
  }
  const sig = (s) =>
    [s.battles, s.wins, s.damage, s.frags, s.spotted, s.droppedCapture]
      .map((v) => (v == null ? '' : String(v)))
      .join('|');
  const out = [];
  for (const list of byKey.values()) {
    const valid = list.filter(validSample);
    const pool = valid.length ? valid : list;
    let maxB = 0;
    for (const s of pool)
      if (s.battles > maxB)
        maxB =
          s.battles; /* DH2034D16-ZIJ06 максимум циклом: spread по дублям отравленного store — RangeError */
    const top = pool.filter((s) => s.battles === maxB);
    if (new Set(top.map(sig)).size > 1) continue;
    let best = top[0];
    let bestKey = JSON.stringify(best);
    for (const s of top) {
      const k = JSON.stringify(s);
      if (k < bestKey) {
        best = s;
        bestKey = k;
      }
    } /* DH2034D16-ZIJ06 выбор одним проходом */
    out.push(best);
  }
  return out;
}

// Знаменатель spotted/def — только бои с полем, покрытие ≥80% (ПА13
// п.4), иначе expected не публикуется («—»), без разбавления до 0,1.
const EXPECTED_FIELD_COVERAGE = 0.8;
function buildExpectedTable(samples, opts) {
  const o = opts || {};
  const minIn = strictInt(o.minBattlesPerTank);
  const minBattles = minIn != null && minIn >= 1 ? minIn : EXPECTED_MIN_BATTLES;
  const list = dedupeSamples(samples).filter(validSample);
  const base = WgAccuracy.aggregateExpected(list, { minBattlesPerTank: minBattles });
  const extra = {};
  const playersByTank = {};
  for (const s of list) {
    const id = String(s.tankId);
    if (!extra[id])
      extra[id] = {
        battles: 0,
        spotted: 0,
        spotBattles: 0,
        droppedCapture: 0,
        defBattles: 0,
        damage: 0,
        frags: 0,
      }; // П29PX05 суммы причины отказа // biome-ignore format: компактно (лимит модуля)
    const t = extra[id];
    t.battles += s.battles;
    if (strictCount(s.damage) != null) t.damage += s.damage;
    if (strictCount(s.frags) != null) t.frags += s.frags; // П29PX05 // biome-ignore format: компактно (лимит модуля)
    if (strictCount(s.spotted) != null) {
      t.spotted += s.spotted;
      t.spotBattles += s.battles;
    }
    if (strictCount(s.droppedCapture) != null) {
      t.droppedCapture += s.droppedCapture;
      t.defBattles += s.battles;
    }
    if (s.accountId != null) {
      playersByTank[id] = playersByTank[id] || new Set();
      playersByTank[id].add(String(normalizeId(s.accountId)));
    }
  }
  const tanks = {};
  for (const row of base) {
    const id = String(row.tankId);
    const ex = extra[id] || { battles: 0, spotBattles: 0, defBattles: 0 };
    const players = playersByTank[id] ? playersByTank[id].size : row.players;
    const spotCoverage = ex.battles > 0 ? ex.spotBattles / ex.battles : 0;
    const defCoverage = ex.battles > 0 ? ex.defBattles / ex.battles : 0;
    const fieldsOk =
      spotCoverage >= EXPECTED_FIELD_COVERAGE &&
      defCoverage >= EXPECTED_FIELD_COVERAGE &&
      ex.spotted > 0 &&
      ex.droppedCapture > 0; // AO36: expected 0 — не usable, WN8 по нему не считается
    // Эталон танка публикуется по игрокам ЭТОГО танка, не по глобальной
    // выборке: 5 игроков на 5 разных танков — не эталон ни для одного.
    const playersOk = players >= EXPECTED_MIN_PLAYERS_ANY;
    // LJ03-230: публикуемый expected обязан проходить полы/капы самой
    // формулы WN8 ПОСЛЕ округления: spotted 1/10000 округлялся в 0,
    // damage=50 — usable, а WN8 по ним всегда null.
    const expSpotted = ex.spotBattles > 0 ? +(ex.spotted / ex.spotBattles).toFixed(3) : 0;
    const expDropped = ex.defBattles > 0 ? +(ex.droppedCapture / ex.defBattles).toFixed(3) : 0;
    const expectedOk =
      row.enough &&
      fieldsOk &&
      playersOk &&
      strictNum(row.expectedDamage) >= 100 &&
      row.expectedDamage <= 20000 &&
      strictNum(row.expectedFrags) >= 0.05 &&
      row.expectedFrags <= 7 &&
      expSpotted >= 0.05 &&
      expSpotted <= 7 &&
      expDropped >= 0.01 &&
      expDropped <= 20 &&
      strictNum(row.expectedWinrate) >= 20 &&
      row.expectedWinrate <=
        80; /* DH2034D16-ZIJ03 потолок эталона как серверные средние/web: 90% не публикуется */
    const enough = expectedOk;
    tanks[id] = {
      tankId: row.tankId,
      players: players,
      battles: row.battles,
      enough: enough,
      approximate: players < EXPECTED_MIN_PLAYERS,
      // LJ03-230: покрытие не округляется вверх через порог 80%:
      // 0.79992 показывалось как 0.8 при enough=false.
      spotCoverage: Math.floor(spotCoverage * 1000) / 1000,
      defCoverage: Math.floor(defCoverage * 1000) / 1000,
      expected: enough
        ? {
            damage: row.expectedDamage,
            frags: row.expectedFrags,
            winrate: row.expectedWinrate,
            spotted: expSpotted,
            droppedCapture: expDropped,
          }
        : null,
      reason: enough
        ? null
        : !playersOk
          ? 'игроков на танке мало: ' + players + ', нужно ' + EXPECTED_MIN_PLAYERS_ANY
          : !row.enough && row.battles != null && row.battles >= minBattles // П29PX05 порог выполнен — причина капы/полнота метрик, не размер
            ? ex.battles > 0 && ex.damage / ex.battles > 20000
              ? 'средний урон выборки выше капа формулы WN8 (20000/бой) — expected не публикуем'
              : ex.battles > 0 && ex.frags / ex.battles > 7
                ? 'средние фраги выборки выше капа формулы WN8 (7/бой) — expected не публикуем'
                : 'метрики выборки вне физических полов/капов формулы WN8 — expected не публикуем'
            : !row.enough
              ? 'выборка мала: ' +
                row.battles +
                ' ' +
                battlesWordR(row.battles) +
                ', нужно ' +
                minBattles // П23CO-HS01
              : fieldsOk
                ? 'средние выборки вне физических полов/капов формулы WN8 — expected не публикуем'
                : 'засветы/защита базы есть не по всем боям выборки — expected не публикуем',
    };
  }
  for (const raw of Array.isArray(samples) ? samples : []) {
    if (!raw || typeof raw !== 'object' || normalizeId(raw.tankId) == null) continue;
    const id = String(normalizeId(raw.tankId));
    if (!tanks[id]) {
      tanks[id] = {
        tankId: normalizeId(raw.tankId),
        players: playersByTank[id] ? playersByTank[id].size : 0,
        battles: 0,
        enough: false,
        approximate: true,
        spotCoverage: 0,
        defCoverage: 0,
        expected: null,
        reason: 'выборка мала или невозможна — expected не публикуем',
      };
    }
  }
  const totalPlayers = new Set(
    list.filter((s) => s.accountId != null).map((s) => String(normalizeId(s.accountId))),
  ).size;
  // AO44: приблизительность таблицы — по танкам с expected, а не по
  // глобальному числу игроков (30 игроков на чужих танках не делают
  // танк с 5 игроками точным).
  const usableTanks = Object.values(tanks).filter((t) => t.expected != null);
  const approximate = usableTanks.length
    ? usableTanks.some((t) => t.approximate)
    : totalPlayers < EXPECTED_MIN_PLAYERS;
  return {
    tanks: tanks,
    totalPlayers: totalPlayers,
    approximate: approximate,
    usable: usableTanks.length > 0,
    source: 'собственные снапшоты Blitz Stats',
    // LJ09-230: подпись — по игрокам usable-танка (минимум), не по
    // глобальным 40 игрокам чужих танков при 5 на этом.
    label: approximate
      ? 'WN8 приблизительный: выборка мала (' +
        (usableTanks.length ? Math.min(...usableTanks.map((t) => t.players)) : totalPlayers) +
        ' ' +
        playersWordR(
          usableTanks.length ? Math.min(...usableTanks.map((t) => t.players)) : totalPlayers,
        ) +
        ')'
      : 'WN8 по собственной таблице expected',
  };
}

// Формула WN8 (публичная формула рейтинга; expected — только наша таблица).
// actual/expected — средние за бой {damage, frags, spotted,
// droppedCapture, winrate(доля 0..1)}. Нет любого поля — null («—»).
function wn8FromAverages(actual, expected) {
  if (!isObj(actual) || !isObj(expected)) return null;
  const fields = ['damage', 'frags', 'spotted', 'droppedCapture', 'winrate'];
  for (const f of fields) {
    const a = strictNum(actual[f]);
    const e = strictNum(expected[f]);
    if (a == null || a < 0 || e == null || e <= 0) return null;
  }
  if (actual.winrate > 1 || expected.winrate > 1) return null;
  // ПCV6-230: физические капы средних и expected: WN8 3e12 — не факт.
  // LJ04-230: frags/spotted — максимум 7 врагов на бой в Blitz, как
  // validSample; 15/бой давало WN8=1788 из невозможных средних.
  if (actual.damage > 20000 || actual.frags > 7 || actual.spotted > 7) return null; // П28KB28-KM03: кап 20000, паритет web/зала славы
  if (actual.droppedCapture > 20) return null;
  if (expected.damage < 100 || expected.frags < 0.05 || expected.spotted < 0.05) return null;
  if (expected.droppedCapture < 0.01 || expected.winrate < 0.2 || expected.winrate > 0.8)
    return null; /* DH2034D16-ZIJ03 паритет web calculateWN8 */
  // ПDJ2-230: верхние капы expected — 1e308 не даёт выдуманный WN8.
  if (expected.damage > 20000 || expected.frags > 7 || expected.spotted > 7) return null;
  if (expected.droppedCapture > 20) return null;
  const rDAMAGE = actual.damage / expected.damage;
  const rSPOT = actual.spotted / expected.spotted;
  const rFRAG = actual.frags / expected.frags;
  const rDEF = actual.droppedCapture / expected.droppedCapture;
  const rWIN = actual.winrate / expected.winrate;
  const rWINc = Math.max(0, (rWIN - 0.71) / (1 - 0.71));
  const rDAMAGEc = Math.max(0, (rDAMAGE - 0.22) / (1 - 0.22));
  const rFRAGc = Math.max(0, Math.min(rDAMAGEc + 0.2, (rFRAG - 0.12) / (1 - 0.12)));
  const rSPOTc = Math.max(0, Math.min(rDAMAGEc + 0.1, (rSPOT - 0.38) / (1 - 0.38)));
  const rDEFc = Math.max(0, Math.min(rDAMAGEc + 0.1, (rDEF - 0.1) / (1 - 0.1)));
  const wn8 =
    980 * rDAMAGEc +
    210 * rDAMAGEc * rFRAGc +
    155 * rFRAGc * rSPOTc +
    75 * rDEFc * rFRAGc +
    145 * Math.min(1.8, rWINc);
  return Number.isFinite(wn8) && wn8 >= 0 && wn8 <= 20000 ? wn8 : null;
}

// WN8 игрока по танку против нашей таблицы. Таблица не usable (мало
// игроков) или танка нет — честный null с причиной, не цифра.
function wn8ForTankOwn(tank, table) {
  if (!isObj(table) || !table.usable)
    return {
      wn8: null,
      approximate: true,
      reason:
        'собственная выборка мала (' +
        (table?.totalPlayers || 0) +
        ' ' +
        playersWordR(table?.totalPlayers || 0) +
        ') — WN8 пока не считается',
    };
  const row =
    table.tanks && tank && normalizeId(tank.tankId) != null
      ? table.tanks[String(normalizeId(tank.tankId))]
      : null;
  if (!row?.expected)
    return {
      wn8: null,
      approximate: true,
      reason: row?.reason || 'нет expected для этого танка в нашей таблице',
    };
  const b = tank ? strictCount(tank.battles) : null;
  const wins = tank ? strictCount(tank.wins) : null;
  const damage = tank ? strictCount(tank.damage) : null;
  const frags = tank ? strictCount(tank.frags) : null;
  const spotted = tank ? strictCount(tank.spotted) : null;
  const dropped = tank ? strictCount(tank.droppedCapture) : null;
  if (!b || wins == null || wins > b || damage == null || frags == null)
    return { wn8: null, reason: 'нет честных боёв/побед/урона/фрагов на танке' };
  // П26DW-TJ02: WN8 по малой выборке игрока не публикуется точной цифрой.
  if (b < 10)
    return {
      wn8: null,
      approximate: true,
      reason: 'мало боёв на танке (' + b + ' из 10) — WN8 пока не считается',
    };
  if (spotted == null || dropped == null)
    return { wn8: null, reason: 'нет засветов/защиты базы — WN8 не считается' };
  const v = wn8FromAverages(
    {
      damage: damage / b,
      frags: frags / b,
      spotted: spotted / b,
      droppedCapture: dropped / b,
      winrate: wins / b,
    },
    {
      damage: row.expected.damage,
      frags: row.expected.frags,
      spotted: row.expected.spotted,
      droppedCapture: row.expected.droppedCapture,
      winrate: strictNum(row.expected.winrate) != null ? row.expected.winrate / 100 : null,
    },
  );
  return {
    wn8: v == null ? null : Math.round(v),
    approximate: !!row.approximate,
    reason: v == null ? 'не хватает полей для формулы WN8' : null,
  };
}
// Сэмплы: топ танков своего аккаунта + store.expectedSamples только при доказанном владельце store (метка scoped-владельца = аккаунт, регион не спорит): писателя поля нет, без владельца импорт/слияние не доверяем. П22ES232
function samplesFromStore(store) {
  const s = store && typeof store === 'object' ? store : {};
  const out = [];
  const accountId = s.account ? normalizeId(s.account.account_id) : null;
  const regOf = (v) => (typeof v === 'string' ? v.trim().toLowerCase().replace(/^com$/, 'na') : '');
  const regs = [regOf(s.accountScopedOwnerRegion), regOf(s.account?.region)];
  const samplesTrusted =
    accountId != null &&
    normalizeId(s.accountScopedOwnerId) === accountId &&
    !(regs[0] && regs[1] && regs[0] !== regs[1]); // П22ES232
  for (const t of Array.isArray(s.topTanks) ? s.topTanks : []) {
    if (!isObj(t) || normalizeId(t.tankId) == null || !(strictCount(t.battles) > 0)) continue;
    out.push({
      tankId: normalizeId(t.tankId),
      accountId: accountId,
      battles: t.battles,
      wins: strictCount(t.wins),
      damage: strictCount(t.damageTotal != null ? t.damageTotal : t.damage),
      frags: strictCount(t.frags),
      spotted: strictCount(t.spotted),
      droppedCapture: strictCount(t.droppedCapture),
    });
  }
  for (const sm of samplesTrusted && Array.isArray(s.expectedSamples) ? s.expectedSamples : []) {
    // ПDJ2-230: копия, не ссылка в store (мутация не отравляет store).
    // JS07-230: whitelist полей сэмпла — apiKey и прочий мусор из
    // store.expectedSamples дальше не едет.
    if (validSample(sm))
      out.push({
        tankId: normalizeId(sm.tankId),
        accountId: sm.accountId == null ? sm.accountId : normalizeId(sm.accountId),
        battles: sm.battles,
        wins: sm.wins,
        damage: sm.damage,
        frags: sm.frags,
        spotted: sm.spotted != null ? sm.spotted : null,
        droppedCapture: sm.droppedCapture != null ? sm.droppedCapture : null,
      });
  }
  return out;
}

module.exports = {
  expirePreliminary: expirePreliminary,
  pickPreliminaryForApi: pickPreliminaryForApi,
  PRELIMINARY_TTL_MS: PRELIMINARY_TTL_MS,
  pickCaptureSource: pickCaptureSource,
  frameSignature: frameSignature,
  dedupeSamples: dedupeSamples,
  EXPECTED_FIELD_COVERAGE: EXPECTED_FIELD_COVERAGE,
  captureDecision: captureDecision,
  CAPTURE_COOLDOWN_MS: CAPTURE_COOLDOWN_MS,
  CAPTURE_INTERVAL_MS: CAPTURE_INTERVAL_MS,
  onboardingState: onboardingState,
  normalizeOnboardingNickname: normalizeOnboardingNickname,
  buildExpectedTable: buildExpectedTable,
  wn8FromAverages: wn8FromAverages,
  wn8ForTankOwn: wn8ForTankOwn,
  samplesFromStore: samplesFromStore,
  EXPECTED_MIN_BATTLES: EXPECTED_MIN_BATTLES,
  EXPECTED_MIN_PLAYERS: EXPECTED_MIN_PLAYERS,
  EXPECTED_MIN_PLAYERS_ANY: EXPECTED_MIN_PLAYERS_ANY,
};
