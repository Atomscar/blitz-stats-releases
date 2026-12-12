// Blitz Stats — раздел А13 (2.2.8, п.152–156), чистое ядро без Electron.
// 152: OCR-экран результатов, предварительная запись и сверка с API
// (API — истина, OCR статистику не мутирует). 153: онбординг (3 шага).
// 155: собственная таблица expected WN8; нет выборки — null («—»).

const SectionA = require('./section-a.js');
const KeyLayout = require('./key-layout.js');
const WgAccuracy = require('./wg-accuracy.js');

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

// ---------- п.152: экран результатов боя ----------

// Маркеры экрана результатов: нужен результат + цифры боя, один
// маркер («победа» в чате) — не доказательство.
const RESULT_MARKERS = [
  /победа|поражение|victory|defeat/i,
  /урон|damage/i,
  /опыт|experience/i,
  /кредиты|credits/i,
  /фраги|frags|уничтожено/i,
  /медали|награды|medals|awards/i,
  /результат(ы)? боя|battle results/i,
];

function detectResultScreen(text) {
  const s = String(text || '');
  if (s.trim().length < 10)
    return { isResult: false, score: 0, reason: 'экран не распознан: текста почти нет' };
  let score = 0;
  for (const re of RESULT_MARKERS) if (re.test(s)) score += 1;
  const parsed = SectionA.parseBattleResultText(s);
  const hasResult = parsed.win != null;
  const hasNumbers = parsed.damage != null || parsed.xp != null || parsed.credits != null;
  const isResult = hasResult && hasNumbers && score >= 3;
  return {
    isResult: isResult,
    score: score,
    reason: isResult
      ? 'экран результатов распознан'
      : !hasResult
        ? 'экран не распознан: нет победы/поражения'
        : !hasNumbers
          ? 'экран не распознан: нет цифр боя'
          : 'экран не распознан: мало маркеров результатов',
  };
}

// Медали: только явные названия из текста, без догадок по иконкам.
// Список — подписи, которые OCR реально может прочитать на экране.
// «Медаль» не входит: общее слово, матчилось по любому упоминанию.
// Длинные названия первыми + маскировка отрезка: «Танкист-снайпер»
// не даёт ещё и «Снайпер» (ПА13 п.6).
const MEDAL_NAMES = [
  'Воин',
  'Поддержка',
  'Снайпер',
  'Стальная стена',
  'Основной калибр',
  'Танкист-снайпер',
  'Мастер',
  'Warrior',
  'Sniper',
  'Steel Wall',
  'High Caliber',
  'Mastery',
];
function parseMedals(text) {
  let s = String(text || '').toLowerCase();
  const out = [];
  const names = MEDAL_NAMES.slice().sort((a, b) => b.length - a.length);
  for (const name of names) {
    const needle = name.toLowerCase();
    const at = s.indexOf(needle);
    if (at < 0) continue;
    out.push(name);
    // Маскировка: короткое имя внутри длинного не считается второй медалью.
    s = s.split(needle).join(' '.repeat(needle.length));
  }
  return out.slice(0, 8);
}

// Танк: имя из известного списка целиком в тексте, длиннейшее
// побеждает; без списка — null.
function parseTankName(text, knownTankNames) {
  const s = String(text || '').toLowerCase();
  let best = null;
  for (const name of Array.isArray(knownTankNames) ? knownTankNames : []) {
    const n = String(name || '').trim();
    if (n.length < 2) continue;
    if (s.includes(n.toLowerCase()) && (!best || n.length > best.length)) best = n;
  }
  return best;
}

function parseResultScreen(text, opts) {
  const o = opts || {};
  const det = detectResultScreen(text);
  const base = SectionA.parseBattleResultText(text);
  return {
    isResult: det.isResult,
    detectScore: det.score,
    detectReason: det.reason,
    win: base.win,
    damage: base.damage,
    frags: base.frags,
    xp: base.xp,
    credits: base.credits,
    tank: parseTankName(text, o.knownTankNames),
    medals: parseMedals(text),
    confidence: base.confidence,
    preliminary: true,
    note: 'Предварительно, по экрану результатов; официальные цифры подставит API.',
  };
}

// Отпечаток боя для дедупа повторных скриншотов одного экрана.
function preliminaryFingerprint(p) {
  if (!isObj(p)) return null;
  return [p.win, p.damage, p.frags, p.xp, p.credits, p.tank || ''].join('|');
}

// Предварительная запись журнала. Отдельный список, НЕ battleHistory:
// официальная сессия/карьера считаются только по API.
function buildPreliminaryEntry(parsed, nowIso) {
  if (!isObj(parsed) || !parsed.isResult) return null;
  return {
    at: nowIso || new Date().toISOString(),
    battles: 1,
    win: parsed.win,
    wins: parsed.win ? 1 : 0,
    damage: parsed.damage,
    frags: parsed.frags,
    xp: parsed.xp,
    credits: parsed.credits,
    tank: parsed.tank || null,
    medals: Array.isArray(parsed.medals) ? parsed.medals.slice(0, 8) : [],
    source: 'ocr-preliminary',
    preliminary: true,
    status: 'preliminary', // preliminary | confirmed | mismatch | expired
    fingerprint: preliminaryFingerprint(parsed),
    note: parsed.note,
  };
}

// Единое поле победы main↔reconcile — win (ПА13 п.3): main шлёт wins
// (0/1 за k боёв); k=1 → win, k>1 → честный null (не выводится).
function apiWin(apiEntry) {
  if (!isObj(apiEntry)) return null;
  if (typeof apiEntry.win === 'boolean') return apiEntry.win;
  if (num(apiEntry.wins) != null && num(apiEntry.battles) === 1) return num(apiEntry.wins) > 0;
  return null;
}

// Сверка предварительной записи с официальным боем из API.
// API побеждает всегда; расхождение честно помечается, OCR не правит API.
function reconcilePreliminary(entry, apiEntry) {
  if (!isObj(entry) || !isObj(apiEntry)) return { ok: false, reason: 'no-data' };
  const diffs = [];
  const cmp = (field, ocrVal, apiVal) => {
    if (ocrVal == null || apiVal == null) return;
    if (Number(ocrVal) !== Number(apiVal)) diffs.push({ field: field, ocr: ocrVal, api: apiVal });
  };
  cmp('damage', entry.damage, apiEntry.damage);
  cmp('frags', entry.frags, apiEntry.frags);
  cmp('xp', entry.xp, apiEntry.xp);
  cmp('credits', entry.credits, apiEntry.credits);
  const win = apiWin(apiEntry);
  if (entry.win != null && win != null && !!entry.win !== win)
    diffs.push({ field: 'win', ocr: entry.win, api: win });
  // Пустой танк в дельте API — «неизвестно», а не расхождение.
  const ocrTank = String(entry.tank || '')
    .trim()
    .toLowerCase();
  const apiTank = String(apiEntry.tank || '')
    .trim()
    .toLowerCase();
  if (ocrTank && apiTank && ocrTank !== apiTank)
    diffs.push({ field: 'tank', ocr: entry.tank, api: apiEntry.tank });
  return {
    ok: true,
    status: diffs.length ? 'mismatch' : 'confirmed',
    diffs: diffs,
    // Итоговая запись — официальная; OCR-значения остаются рядом для аудита.
    final: Object.assign({}, apiEntry, {
      source: 'api',
      preliminary: false,
      ocr: {
        damage: entry.damage,
        frags: entry.frags,
        xp: entry.xp,
        credits: entry.credits,
        tank: entry.tank,
        medals: entry.medals,
      },
      ocrMismatch: diffs.length ? diffs : null,
    }),
  };
}

// Пара OCR↔API и срок годности (ПА13 п.2): запись живёт 30 минут,
// старая — expired и не сверяется с чужим боем (очередь не смещается).
const PRELIMINARY_TTL_MS = 30 * 60 * 1000;
function entryTimeMs(e) {
  const t = e && e.at ? Date.parse(e.at) : NaN;
  return Number.isFinite(t) ? t : null;
}
// Время боя API: lastBattleTime (сек) точнее момента обнаружения at.
function apiBattleTimeMs(apiEntry) {
  if (!isObj(apiEntry)) return null;
  if (num(apiEntry.lastBattleTime) > 0) return num(apiEntry.lastBattleTime) * 1000;
  return entryTimeMs(apiEntry);
}
// Expired для preliminary старше TTL; возвращает число помеченных.
function expirePreliminary(list, nowMs) {
  const now = num(nowMs) != null ? num(nowMs) : Date.now();
  let expired = 0;
  for (let i = 0; i < (Array.isArray(list) ? list.length : 0); i++) {
    const e = list[i];
    if (!e || e.status !== 'preliminary') continue;
    const at = entryTimeMs(e);
    if (at == null || now - at > PRELIMINARY_TTL_MS) {
      list[i] = Object.assign({}, e, {
        status: 'expired',
        preliminary: false,
        expiredReason: at == null ? 'нет времени записи' : 'старше 30 минут без пары из API',
      });
      expired += 1;
    }
  }
  return expired;
}
// Выбор пары: k>1 → expired без ложного mismatch (один бой внутри
// агрегата не сверяется); k=1 → ранняя запись в окне TTL, танк не
// противоречит. Нет пары — null, запись ждёт до TTL.
function pickPreliminaryForApi(list, apiEntry) {
  const entries = Array.isArray(list) ? list : [];
  const apiAt = apiBattleTimeMs(apiEntry);
  const k = num(apiEntry && apiEntry.battles);
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (!e || e.status !== 'preliminary') continue;
    const at = entryTimeMs(e);
    if (at == null) continue;
    if (apiAt != null && Math.abs(at - apiAt) > PRELIMINARY_TTL_MS) continue;
    if (k != null && k > 1) return { index: i, action: 'expire-aggregate' };
    const ot = String(e.tank || '')
      .trim()
      .toLowerCase();
    const at2 = String((apiEntry && apiEntry.tank) || '')
      .trim()
      .toLowerCase();
    if (ot && at2 && ot !== at2) continue;
    return { index: i, action: 'pair' };
  }
  return null;
}

// Захват — экран игры по display_id, не первый попавшийся (ПА13 п.6):
// нет совпадения при нескольких экранах — null, чужой экран не снимаем.
function pickCaptureSource(sources, gameDisplayId) {
  const list = (Array.isArray(sources) ? sources : []).filter(
    (s) => s && s.thumbnail && !s.thumbnail.isEmpty(),
  );
  if (!list.length) return null;
  if (gameDisplayId != null && gameDisplayId !== '') {
    const hit = list.find((s) => String(s.display_id) === String(gameDisplayId));
    if (hit) return hit;
    return list.length === 1 ? list[0] : null;
  }
  return list.length === 1 ? list[0] : null;
}
// Дешёвая подпись кадра: неизменный экран не гоняется через OCR.
function frameSignature(bitmap) {
  if (!bitmap || !bitmap.length) return null;
  let h = 2166136261;
  const step = Math.max(1, Math.floor(bitmap.length / 4096));
  for (let i = 0; i < bitmap.length; i += step) {
    h ^= bitmap[i];
    h = Math.imul(h, 16777619);
  }
  return bitmap.length + ':' + (h >>> 0).toString(16);
}

// Решение о захвате: тоггл + игра запущена + кулдаун + не тот же экран.
// Чистая функция состояния; таймером владеет section-a13-main.js.
const CAPTURE_COOLDOWN_MS = 90000; // один экран результатов не снимаем дважды
const CAPTURE_INTERVAL_MS = 5000; // опрос, пока игра запущена и тоггл вкл
function captureDecision(state, nowMs) {
  const s = state || {};
  if (s.enabled !== true)
    return {
      capture: false,
      reason: 'выключено в настройках (захват экрана — только по явному включению)',
    };
  if (s.gameRunning !== true) return { capture: false, reason: 'игра не запущена' };
  if (s.inFlight) return { capture: false, reason: 'предыдущее распознавание ещё идёт' };
  const now = num(nowMs) != null ? num(nowMs) : Date.now();
  if (s.lastSuccessAt && now - s.lastSuccessAt < CAPTURE_COOLDOWN_MS)
    return { capture: false, reason: 'кулдаун после распознанного боя' };
  return { capture: true, reason: 'можно снимать экран результатов' };
}

// ---------- п.153: онбординг покупателя ----------

// 3 шага: ник → статистика → предложение виджета. Свежий store без ника
// и без аккаунта; демо-данных нет. Пропуск честный: onboardingDone=true,
// ник не выдумывается. Тур П4 (tourDone) переиспользуется, не дублируется:
// онбординг не показывает тур сам, а предлагает его на шаге статистики.
// Ветеран после обновления (ПА13 п.1): флаги новые (в старом профиле
// дефолт false), но аккаунт/данные есть = онбординг пройден. Свежий
// сценарий цел: шаг виджета ведёт рендерер, onboardingStarted (ввод
// ника в онбординге) продолжает онбординг после перезапуска.
function onboardingState(settings, account, profile) {
  const s = settings || {};
  const p = profile || {};
  const hasNick = typeof s.nickname === 'string' && s.nickname.trim().length >= 2;
  const hasAccount = isObj(account) && !!account.account_id;
  const hasData =
    hasAccount ||
    (isObj(p.career) && num(p.career.regularBattles) > 0) ||
    (Array.isArray(p.battleHistory) && p.battleHistory.length > 0) ||
    (Array.isArray(p.topTanks) && p.topTanks.length > 0);
  if (s.onboardingDone === true)
    return { show: false, step: 'done', reason: 'онбординг завершён или пропущен' };
  if (hasData && s.onboardingStarted !== true)
    return {
      show: false,
      step: 'done',
      veteran: true,
      reason: 'существующий профиль с аккаунтом/данными — онбординг не показываем',
    };
  if (!hasNick && !hasAccount) return { show: true, step: 'nickname', steps: 3, index: 1 };
  if (!hasAccount) return { show: true, step: 'stats', steps: 3, index: 2, nickname: s.nickname };
  return {
    show: true,
    step: 'widget',
    steps: 3,
    index: 3,
    nickname: s.nickname || account.nickname || '',
  };
}

// Ник из онбординга: раскладка/омоглифы — key-layout П4б, валидация длины.
function normalizeOnboardingNickname(input) {
  const raw = String(input || '').trim();
  if (raw.length < 2) return { ok: false, message: 'Введите ник — минимум 2 символа, как в игре.' };
  if (raw.length > 64) return { ok: false, message: 'Ник слишком длинный.' };
  const fixed = KeyLayout.fixNickname(raw);
  return {
    ok: true,
    nickname: fixed.value,
    layoutFixed: !!fixed.layoutFixed,
    message: fixed.layoutFixed ? fixed.message : '',
  };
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
function dedupeSamples(samples) {
  const byKey = new Map();
  for (const s of Array.isArray(samples) ? samples : []) {
    if (!isObj(s) || s.tankId == null || !(num(s.battles) > 0)) continue;
    const key = (s.accountId != null ? String(s.accountId) : 'anon') + '|' + String(s.tankId);
    const prev = byKey.get(key);
    if (!prev || num(s.battles) >= num(prev.battles)) byKey.set(key, s);
  }
  return Array.from(byKey.values());
}

// Знаменатель spotted/def — только бои с полем, покрытие ≥80% (ПА13
// п.4), иначе expected не публикуется («—»), без разбавления до 0,1.
const EXPECTED_FIELD_COVERAGE = 0.8;
function buildExpectedTable(samples, opts) {
  const o = opts || {};
  const minBattles = Math.max(1, num(o.minBattlesPerTank) || EXPECTED_MIN_BATTLES);
  const list = dedupeSamples(samples);
  const base = WgAccuracy.aggregateExpected(list, { minBattlesPerTank: minBattles });
  const extra = {};
  const playersByTank = {};
  for (const s of list) {
    const id = String(s.tankId);
    if (!extra[id])
      extra[id] = { battles: 0, spotted: 0, spotBattles: 0, droppedCapture: 0, defBattles: 0 };
    const t = extra[id];
    t.battles += num(s.battles) || 0;
    if (num(s.spotted) != null) {
      t.spotted += num(s.spotted);
      t.spotBattles += num(s.battles) || 0;
    }
    if (num(s.droppedCapture) != null) {
      t.droppedCapture += num(s.droppedCapture);
      t.defBattles += num(s.battles) || 0;
    }
    if (s.accountId != null) {
      playersByTank[id] = playersByTank[id] || new Set();
      playersByTank[id].add(String(s.accountId));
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
      spotCoverage >= EXPECTED_FIELD_COVERAGE && defCoverage >= EXPECTED_FIELD_COVERAGE;
    const enough = row.enough && fieldsOk;
    tanks[id] = {
      tankId: row.tankId,
      players: players,
      battles: row.battles,
      enough: enough,
      approximate: players < EXPECTED_MIN_PLAYERS,
      spotCoverage: +spotCoverage.toFixed(3),
      defCoverage: +defCoverage.toFixed(3),
      expected: enough
        ? {
            damage: row.expectedDamage,
            frags: row.expectedFrags,
            winrate: row.expectedWinrate,
            spotted: +(ex.spotted / ex.spotBattles).toFixed(3),
            droppedCapture: +(ex.droppedCapture / ex.defBattles).toFixed(3),
          }
        : null,
      reason: enough
        ? null
        : !row.enough
          ? 'выборка мала: ' + row.battles + ' боёв, нужно ' + minBattles
          : 'засветы/защита базы есть не по всем боям выборки — expected не публикуем',
    };
  }
  const totalPlayers = new Set(
    list.map((s) => String(s.accountId)).filter((x) => x !== 'undefined' && x !== 'null'),
  ).size;
  return {
    tanks: tanks,
    totalPlayers: totalPlayers,
    approximate: totalPlayers < EXPECTED_MIN_PLAYERS,
    usable: totalPlayers >= EXPECTED_MIN_PLAYERS_ANY,
    source: 'собственные снапшоты Blitz Stats',
    label:
      totalPlayers >= EXPECTED_MIN_PLAYERS
        ? 'WN8 по собственной таблице expected'
        : 'WN8 приблизительный: выборка мала (' + totalPlayers + ' игроков)',
  };
}

// Формула WN8 (публичная формула рейтинга; expected — только наша таблица).
// actual/expected — средние за бой {damage, frags, spotted,
// droppedCapture, winrate(доля 0..1)}. Нет любого поля — null («—»).
function wn8FromAverages(actual, expected) {
  if (!isObj(actual) || !isObj(expected)) return null;
  const fields = ['damage', 'frags', 'spotted', 'droppedCapture', 'winrate'];
  for (const f of fields) {
    if (num(actual[f]) == null || num(expected[f]) == null || num(expected[f]) <= 0) return null;
  }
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
  return (
    980 * rDAMAGEc +
    210 * rDAMAGEc * rFRAGc +
    155 * rFRAGc * rSPOTc +
    75 * rDEFc * rFRAGc +
    145 * Math.min(1.8, rWINc)
  );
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
        ((table && table.totalPlayers) || 0) +
        ' игроков) — WN8 пока не считается',
    };
  const row = table.tanks && tank ? table.tanks[String(tank.tankId)] : null;
  if (!row || !row.expected)
    return {
      wn8: null,
      approximate: true,
      reason: (row && row.reason) || 'нет expected для этого танка в нашей таблице',
    };
  if (!tank || !(num(tank.battles) > 0)) return { wn8: null, reason: 'нет боёв на танке' };
  if (num(tank.spotted) == null || num(tank.droppedCapture) == null)
    return { wn8: null, reason: 'нет засветов/защиты базы — WN8 не считается' };
  const b = num(tank.battles);
  const v = wn8FromAverages(
    {
      damage: (num(tank.damage) || 0) / b,
      frags: (num(tank.frags) || 0) / b,
      spotted: num(tank.spotted) / b,
      droppedCapture: num(tank.droppedCapture) / b,
      winrate: (num(tank.wins) || 0) / b,
    },
    {
      damage: row.expected.damage,
      frags: row.expected.frags,
      spotted: row.expected.spotted,
      droppedCapture: row.expected.droppedCapture,
      winrate: row.expected.winrate / 100,
    },
  );
  return {
    wn8: v == null ? null : Math.round(v),
    approximate: !!row.approximate,
    reason: v == null ? 'не хватает полей для формулы WN8' : null,
  };
}

// Сэмплы из локальных данных: топ танков своего аккаунта (1 игрок) +
// сохранённые сэмплы других игроков, если появятся (store.expectedSamples,
// заполняется только из наших снапшотов, без живых запросов с ключом).
function samplesFromStore(store) {
  const s = store || {};
  const out = [];
  const accountId = s.account && s.account.account_id != null ? s.account.account_id : null;
  for (const t of Array.isArray(s.topTanks) ? s.topTanks : []) {
    if (!isObj(t) || t.tankId == null || !(num(t.battles) > 0)) continue;
    out.push({
      tankId: t.tankId,
      accountId: accountId,
      battles: t.battles,
      wins: t.wins || 0,
      damage: t.damageTotal != null ? t.damageTotal : t.damage || 0,
      frags: t.frags != null ? t.frags : null,
      spotted: t.spotted != null ? t.spotted : null,
      droppedCapture: t.droppedCapture != null ? t.droppedCapture : null,
    });
  }
  for (const sm of Array.isArray(s.expectedSamples) ? s.expectedSamples : []) {
    if (isObj(sm) && sm.tankId != null && num(sm.battles) > 0) out.push(sm);
  }
  return out;
}

module.exports = {
  detectResultScreen: detectResultScreen,
  parseResultScreen: parseResultScreen,
  parseMedals: parseMedals,
  parseTankName: parseTankName,
  preliminaryFingerprint: preliminaryFingerprint,
  buildPreliminaryEntry: buildPreliminaryEntry,
  reconcilePreliminary: reconcilePreliminary,
  apiWin: apiWin,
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
