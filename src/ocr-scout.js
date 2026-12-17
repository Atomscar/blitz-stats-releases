// Blitz Stats — бывший OCR-скаут состава боя: УБРАН (владелец
// 13 Dec 15:32 + честная игра). Статистика соперников по экрану
// загрузки и живые подсказки — риск бана, поэтому в продукте их
// нет и не обещается. Легальный путь — авто-OCR экрана результатов
// после боя (section-a13-main.js): приложение само фотографирует
// окно игры, ручной выбор файла не нужен. Модуль остался каркасом
// геометрии/парсинга для тестов, к main как скаут не подключён:
// scoutBattle в main честно отказывает (fair-play-disabled).
const { strictNum, strictPct, strictId } = require('./strict-num230.js');
const { scrubText } = require('./diagnostics-scrub230.js'); // П29QY29-QY06 паритет скраба
const {
  safeGet,
  OCR_PARAMS,
  validateRelativeRoi,
  contentRect,
  validateFrameAspect,
  roiToPixels,
  rosterGeometryRelative,
} = require('./ocr-scout-core.js');
// Геометрия стандартного ростера 7×7 в долях ширины/высоты скриншота.
// Левая команда x 0.02–0.46, правая 0.54–0.98; строки — в средней полосе
// экрана загрузки (0.18–0.82 высоты). Компактный ростер (preferential)
// уже/выше — для него та же сетка, но строки плотнее: параметр compact.
function rosterGeometry(width, height, compact) {
  const w = strictNum(width);
  const h = strictNum(height);
  // EM01-230: дробный размер кадра — целые пиксели; 0.5px не даёт
  // отрицательных координат (W-1 уходил в минус).
  let W = w != null && w > 0 ? Math.floor(w) : 0;
  let H = h != null && h > 0 ? Math.floor(h) : 0;
  const scale = Math.min(1, W > 0 ? 16384 / W : 1, H > 0 ? 16384 / H : 1); // GH04 кап ячейки OCR
  W = W > 0 ? Math.max(1, Math.floor(W * scale)) : 0;
  H = H > 0 ? Math.max(1, Math.floor(H * scale)) : 0;
  // Единственный источник геометрии — относительная; здесь только
  // масштабирование в пиксели.
  // DM01-230: ячейка целиком внутри кадра даже на 1x1: x округлялся
  // к правому краю, а Math.max(1,w) выводил x+w за ширину.
  const cell = (rel) => {
    const x = W > 0 ? Math.min(Math.max(0, Math.round(W * rel.x)), W - 1) : 0;
    const y = H > 0 ? Math.min(Math.max(0, Math.round(H * rel.y)), H - 1) : 0;
    return {
      x: x,
      y: y,
      w: W > 0 ? Math.min(Math.max(1, Math.round(W * rel.w)), W - x) : 0,
      h: H > 0 ? Math.min(Math.max(1, Math.round(H * rel.h)), H - y) : 0,
    };
  };
  return rosterGeometryRelative(compact).map((row) => ({
    index: row.index,
    left: cell(row.left),
    right: cell(row.right),
  }));
}
// IL10-230: токены знаков классности (I/II/III/Master) на экране
// загрузки — не ники: принятый за ник знак сдвигает весь ростер на
// одну строку и приписывает статистику чужим игрокам. Точное
// совпадение токена (без учёта регистра и краевой пунктуации OCR);
// MasterChief и Hillbilly знаками не являются и не режутся.
const CLASS_MARK_TOKENS = new Set([
  'i',
  'ii',
  'iii',
  'iv',
  'v',
  'vi',
  'vii',
  'viii',
  'ix',
  'x',
  'master',
  'мастер',
  'майстер',
]); // П29QY29-QY04 уровни I–X и медаль по-русски/украински
function isClassMarkToken(token) {
  if (typeof token !== 'string') return false;
  const bare = token.replace(/^[.,;:!?()]+|[.,;:!?()]+$/g, '').toLowerCase();
  return CLASS_MARK_TOKENS.has(bare);
}
// П28KV28-KX09: кириллические гомоглифы латиницы в нике.
// biome-ignore format: компактная таблица (лимит строк модуля)
const CYR_NICK_FOLD = {
  а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', к: 'k', м: 'm',
  н: 'h', т: 't', в: 'b', А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H',
  О: 'O', Р: 'P', С: 'C', Т: 'T', Х: 'X',
};
// Чистка строки OCR в кандидата на ник: убираем клан-тег [TAG], пробелы
// по краям, мусорные символы. Ник в Blitz: 3–24 символа, латиница/цифры/_/-.
function cleanNickname(raw) {
  if (typeof raw !== 'string') return '';
  // Клан-тег в любом месте отделяется, не склеивается с ником.
  let noTag = raw.slice(0, 1024); // JR35: вложенный [[TAG]] снимается по слоям
  for (let i = 0; i < 8; i++) noTag = noTag.replace(/\[[^[\]]*\]/g, ' ');
  noTag = noTag.trim(); // IP17-230 кап входа
  // Ник — один токен; ll/II внутри ника НЕ режутся (Hillbilly цел).
  // IL10-230: ведущие токены знаков классности пропускаются к нику
  // («III PlayerOne» -> PlayerOne). П28KV28-KX10: ведущий чисто
  // символьный мусор (©/★ — иконка знака классности, прочитанная OCR
  // символом) пропускается так же; токен с буквами/цифрами не
  // пропускается: повреждённый первый токен честно даёт «не
  // распознано» ниже.
  const rawToken =
    noTag
      .split(/\s+/)
      .filter(Boolean)
      .find((t) => !isClassMarkToken(t) && !/^\d{1,2}[.)]?$/.test(t) && /[\p{L}\p{N}]/u.test(t)) ||
    ''; // П29QY29-QY04 место в команде — не ник
  // П28KV28-KX09: кириллический гомоглиф внутри латинского ника
  // (PlayеrOne с кириллической е, rus+eng воркер) сворачивается в
  // латиницу; чисто кириллический токен без латиницы не трогается и
  // ником не становится.
  const token = /[A-Za-z]/.test(rawToken)
    ? rawToken.replace(/[аеорсухкмнтвАВЕКМНОРСТХ]/g, (ch) => CYR_NICK_FOLD[ch] || ch)
    : rawToken;
  // ПAP-230: повреждённый OCR не склеиваем в чужой ник: любой символ
  // вне контракта ника (латиница/цифры/_/-) в токене — «не распознано»
  // (Ni@ck не становится Nick, обрывок тега [ABC не становится ABC).
  // Усечения до 24 нет: длинный мусор остаётся длинным и честно
  // признаётся не-ником, а не правдоподобным ником.
  return /^[A-Za-z0-9_-]+$/.test(token) ? token.slice(0, 128) : ''; // IP17-230 кап выхода
}
function isPlausibleNickname(s) {
  if (typeof s !== 'string' || s.length < 3 || s.length > 24) return false;
  if (isClassMarkToken(s)) return false; // IL10-230: III/Master — не ник
  // ПAP-230: контракт ника Blitz — латиница/цифры/_/-; точка и
  // кириллица правдоподобным ником не являются.
  if (!/^[A-Za-z0-9_-]+$/.test(s)) return false;
  const alnum = s.replace(/[^A-Za-z0-9]/g, '');
  // ---/___ не ник: нужны буквы/цифры, минимум одна буква.
  return alnum.length >= 2 && /[A-Za-z]/.test(s);
}
// Точное сопоставление: lookup(nickname) -> {account_id, nickname} | null.
// Дубликат внутри ростера или несколько кандидатов — воздержаться.
function resolveNicknames(rawNames, lookup) {
  // EM02-230: sparse-массив нормализуется в плотный (дырки -> ''),
  // иначе map пропускает индексы и downstream падает на undefined.
  // GH07: бросающий getter элемента — пустая строка, не throw.
  const rawLen = Array.isArray(rawNames) ? Math.min(14, safeGet(rawNames, 'length') || 0) : 0;
  const raw = Array.from({ length: rawLen }, (_, i) => {
    const v = safeGet(rawNames, i); // IP17-230: raw капится, не-строка — ''
    return typeof v === 'string' ? v.slice(0, 128) : '';
  });
  const seen = new Map(); // lower -> count
  const cleaned = raw.map(cleanNickname);
  cleaned.forEach((n) => {
    const k = n.toLowerCase();
    if (k) seen.set(k, (seen.get(k) || 0) + 1);
  });
  const out = cleaned.map((name, i) => {
    const team = i < 7 ? 'ally' : 'enemy';
    const row = i % 7;
    const mk = (nickname, status, ex) =>
      Object.assign({ team, row, raw: raw[i], nickname, status }, ex);
    if (!isPlausibleNickname(name)) return mk(null, 'unrecognized', { reason: 'не распознано' });
    if ((seen.get(name.toLowerCase()) || 0) > 1)
      return mk(name, 'abstained', { reason: 'дубликат ника в ростере' });
    let found = null;
    try {
      found = typeof lookup === 'function' ? lookup(name) : null;
    } catch (_e) {
      found = null;
    }
    // Trusted — только точное совпадение ника (без учёта регистра) и
    // положительный account_id. Чужой ник из lookup не доверяется.
    let foundNick = '';
    let accountId = null;
    try {
      foundNick = found && typeof found.nickname === 'string' ? found.nickname.trim() : '';
      accountId = found ? strictId(found.account_id) : null;
    } catch (_e) {
      foundNick = '';
      accountId = null;
    }
    if (!found || foundNick.toLowerCase() !== name.toLowerCase() || accountId == null)
      return mk(name, 'unrecognized', { reason: 'точного совпадения в API нет' });
    return mk(foundNick, 'trusted', { accountId });
  });
  // Один account_id на два ника ростера — воздержаться по обоим.
  const byAccount = new Map();
  for (const r of out) {
    if (r.status === 'trusted') byAccount.set(r.accountId, (byAccount.get(r.accountId) || 0) + 1);
  }
  for (const r of out) {
    if (r.status === 'trusted' && byAccount.get(r.accountId) > 1) {
      r.status = 'abstained';
      r.reason = 'дубликат account_id в ростере';
      delete r.accountId;
    }
  }
  return out;
}
// Агрегаты команд по доверенным игрокам. statsById: account_id -> {winrate, avgDamage, battles}.
function teamStrength(resolved, statsById) {
  const stats = statsById && typeof statsById === 'object' ? statsById : {};
  const seenGlobal = new Set();
  // FR03-230: бросающий getter statsById[id]/полей статистики — нет
  // данных по игроку, а не падение агрегата. Снимок читается один раз.
  const snapshots = new Map();
  const snapshot = (id) => {
    if (snapshots.has(id)) return snapshots.get(id);
    let snap = null;
    try {
      const st = stats[id];
      if (st && typeof st === 'object' && !Array.isArray(st)) {
        const read = (key) => {
          try {
            return st[key];
          } catch (_e) {
            return undefined;
          }
        };
        snap = { winrate: read('winrate'), avgDamage: read('avgDamage'), battles: read('battles') };
      }
    } catch (_e) {
      snap = null;
    }
    snapshots.set(id, snap);
    return snap;
  };
  function agg(team, boundedSrc) {
    // IL12-230 класс: поля ростера читаются один раз под try (бросающий
    // getter элемента/team/status/accountId — пропуск игрока, не throw
    // и не повторное чтение в metric). IP16-230: максимум 7, дальше
    // скан не идёт; JR02: 8-й свой не съедает чужого с тем же id.
    const list = [];
    const src = boundedSrc; // П29QY29-QY11 скан ограничен до agg
    const srcLen = src.length;
    for (let i = 0; i < srcLen && list.length < 7; i++) {
      try {
        const r = src[i];
        if (!r || r.team !== team || r.status !== 'trusted') continue;
        const id = strictId(r.accountId);
        if (id == null || seenGlobal.has(id) || !snapshot(id)) continue;
        seenGlobal.add(id);
        list.push(id);
      } catch (_e) {
        // битый элемент ростера — нет игрока, агрегат не падает
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    }
    const metric = (get) => {
      const vals = list.map((id) => get(snapshot(id) || {})).filter((v) => v != null);
      return vals.length
        ? { avg: vals.reduce((a, b) => a + b, 0) / vals.length, known: vals.length }
        : { avg: null, known: 0 };
    };
    const battlesOf = (st) => {
      const b = strictNum(st.battles);
      return b != null && Number.isInteger(b) && b > 0 && b <= 10000000 ? b : null; // GH08
    };
    const hasBattles = (st) => strictNum(st.battles) == null || battlesOf(st) != null;
    const wr = metric((st) => (hasBattles(st) ? strictPct(st.winrate) : null));
    const dmg = metric((st) => {
      if (!hasBattles(st)) return null;
      const v = strictNum(st.avgDamage);
      return v != null && v >= 0 && v <= 25000 ? v : null;
    });
    // IL15-230: вердикт sample-aware. Показываемое среднее — сырое,
    // а вердикт считается по винрейту, ужатому к 50% весом выборки
    // (prior 100 боёв: 1 бой при 70% ≈ 50,2%, 50000 боёв — как есть),
    // и только при достаточной суммарной выборке команды. Неизвестное
    // число боёв выборку не даёт и ужимается полностью к 50%.
    let adjSum = 0;
    let adjKnown = 0;
    let sampleBattles = 0;
    let battlesKnown = 0;
    for (const id of list) {
      const st = snapshot(id) || {};
      if (!hasBattles(st)) continue;
      const pct = strictPct(st.winrate);
      if (pct == null) continue;
      const b = battlesOf(st);
      if (b != null) {
        sampleBattles += b;
        battlesKnown++;
      }
      adjSum += b != null ? (pct * b + 50 * 100) / (b + 100) : 50;
      adjKnown++;
    }
    return {
      pub: {
        trusted: list.length,
        avgWinrate: wr.avg != null ? +wr.avg.toFixed(1) : null,
        avgDamage: dmg.avg != null ? Math.round(dmg.avg) : null,
        winrateKnown: wr.known,
        damageKnown: dmg.known,
      },
      verdictWinrate: adjKnown ? adjSum / adjKnown : null,
      sampleBattles: sampleBattles,
      battlesKnown: battlesKnown,
    };
  }
  // П29QY29-QY11: ростер 7×7 — читаем не больше 32 записей один раз,
  // огромный битый массив ради семи своих целиком не сканируется.
  const boundedSrc = [];
  if (Array.isArray(resolved)) {
    const lenRaw = safeGet(resolved, 'length');
    const len = Number.isSafeInteger(lenRaw) ? Math.min(32, Math.max(0, lenRaw)) : 0;
    for (let i = 0; i < len; i++) {
      try {
        boundedSrc.push(resolved[i]);
      } catch (_e) {
        boundedSrc.push(null);
      }
    }
  }
  const allyAgg = agg('ally', boundedSrc);
  const enemyAgg = agg('enemy', boundedSrc);
  const ally = allyAgg.pub;
  const enemy = enemyAgg.pub;
  let verdict = 'недостаточно данных';
  // Вердикт — только при покрытии обеих команд (>=4 из 7 с известным
  // винрейтом и числом боёв, суммарно >=40 боёв выборки на команду:
  // 4 игрока по 1 бою при 70% силу против 50000-боевых 50% не
  // доказывают); 1 против 7 силы не доказывает, null не считается 0.
  if (
    ally.winrateKnown >= 4 &&
    enemy.winrateKnown >= 4 &&
    allyAgg.battlesKnown >= 4 &&
    enemyAgg.battlesKnown >= 4 &&
    allyAgg.sampleBattles >= 40 &&
    enemyAgg.sampleBattles >= 40 &&
    allyAgg.verdictWinrate != null &&
    enemyAgg.verdictWinrate != null
  ) {
    // ПAP-230: вердикт — по неокруглённым средним, не по округлённым
    // для показа (52,06 против 50,14 — разница 1,92, а не 2,0).
    const d = allyAgg.verdictWinrate - enemyAgg.verdictWinrate;
    verdict =
      d >= 2
        ? 'своя команда сильнее'
        : d <= -2
          ? 'команда противника сильнее'
          : 'команды примерно равны';
  }
  return { ally: ally, enemy: enemy, verdict: verdict };
}
// IL13-230: внешняя async-зависимость (OCR-движок, fetchStats) не
// вешает скан навсегда: гонка с таймером, таймер всегда снимается,
// позднее завершение/ошибка зависшей операции результат не меняет.
// Дефолт короткий (каркас не подключён к main); реальный движок
// передаёт ocrTimeoutMs под своё время распознавания.
const SCAN_TIMEOUT_DEFAULT_MS = 200;
function scanTimeoutMs(src) {
  const raw = safeGet(src, 'ocrTimeoutMs') ?? safeGet(src, 'timeoutMs');
  const n = strictNum(raw);
  return n != null && n > 0
    ? Math.min(120000, Math.max(1, Math.floor(n)))
    : SCAN_TIMEOUT_DEFAULT_MS;
}
async function withScanTimeout(fn, ms, label) {
  let timer = null;
  try {
    return await Promise.race([
      (async () => fn())(),
      new Promise((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(label + ' timeout')), ms);
      }),
    ]);
  } finally {
    if (timer != null) clearTimeout(timer);
  }
}
// IL12-230 класс: текст ошибки читается безопасно — бросающий getter
// message/toString у брошенного объекта не роняет обработчик ошибки.
function errText(e) {
  const m = safeGet(e, 'message');
  const raw =
    typeof m === 'string' && m ? m : typeof e === 'string' && e ? e : 'неизвестная ошибка';
  // П29QY29-QY06: тот же основной scrub, что диагностика (email,
  // cookie, ключ лицензии, «ключ:», Bearer, account_id, профиль).
  return scrubText(raw.slice(0, 4000)).slice(0, 200);
}
// Главный конвейер. ocr(imagePath, geometry) — внешняя функция движка:
// возвращает {names: string[14]} (порядок: 7 своих, 7 чужих) или бросает.
// lookup(nickname) — синхронный поиск точного ника (через WG account/list
// с type=exact + сверка, кэш — на стороне main). fetchStats(ids) —
// асинхронный запрос статистики доверенных игроков. opts.ocrTimeoutMs
// (или timeoutMs) — бюджет OCR и fetchStats в миллисекундах.
async function scanBattleScreenshot(opts) {
  // JR04: бросающий getter поля — нет поля, не throw всего скана.
  const src = opts && typeof opts === 'object' ? opts : {};
  opts = {
    imagePath: safeGet(src, 'imagePath'),
    ocr: safeGet(src, 'ocr'),
    width: safeGet(src, 'width'),
    height: safeGet(src, 'height'),
    compact: safeGet(src, 'compact'),
    lookup: safeGet(src, 'lookup'),
    fetchStats: safeGet(src, 'fetchStats'),
    timeoutMs: scanTimeoutMs(src),
  };
  if (!opts.imagePath)
    return {
      ok: false,
      reason: 'no-image',
      message: 'Выбери скриншот экрана загрузки боя (PNG/JPG).',
    };
  if (typeof opts.ocr !== 'function') {
    return {
      ok: false,
      reason: 'ocr-not-installed',
      message:
        'OCR-движок не установлен. Установи tesseract.js (MIT): npm install tesseract.js — и передай его как ocr-функцию (см. WIRING). Скриншот никуда не отправляется, распознавание локальное.',
    };
  }
  let ocrOut;
  try {
    // IL13-230: зависший OCR — честный ok:false по таймауту, не вечное
    // ожидание и не выдуманный ростер.
    ocrOut = await withScanTimeout(
      () =>
        opts.ocr(
          opts.imagePath,
          rosterGeometry(
            strictNum(opts.width) > 0 ? opts.width : 1920,
            strictNum(opts.height) > 0 ? opts.height : 1080,
            opts.compact === true, // IP18-230: 'false' — не компакт
          ),
        ),
      opts.timeoutMs,
      'ocr',
    );
  } catch (e) {
    return {
      ok: false,
      reason: 'ocr-failed',
      message: 'OCR не смог прочитать скриншот: ' + errText(e),
    };
  }
  // ПAP-230: ростер 7×7 — ровно 14 строк; лишние имена OCR не
  // принимаются (totalRows обязан называть правду).
  // IL12-230: names и его элементы читаются безопасно по одному:
  // бросающий getter — повреждённый вывод OCR и честный ok:false,
  // а не сырой throw наружу (slice/map по такому массиву бросали).
  const rawNames = safeGet(ocrOut, 'names');
  const names = [];
  let namesCorrupt = false;
  if (Array.isArray(rawNames)) {
    const lenRaw = safeGet(rawNames, 'length');
    const len = Number.isSafeInteger(lenRaw) ? Math.min(14, Math.max(0, lenRaw)) : 0;
    for (let i = 0; i < len; i++) {
      try {
        const n = rawNames[i];
        names.push(typeof n === 'string' ? n : '');
      } catch (_e) {
        namesCorrupt = true;
        break;
      }
    }
  }
  if (namesCorrupt)
    return {
      ok: false,
      reason: 'bad-geometry',
      message: 'OCR вернул повреждённый список имён — скриншот не распознан.',
    };
  if (names.length < 14)
    return {
      ok: false,
      reason: 'bad-geometry',
      message:
        'OCR вернул меньше 14 строк (' +
        names.length +
        ') — скриншот не похож на экран загрузки 7×7.',
    };
  const resolved = resolveNicknames(names, opts.lookup || (() => null));
  const trustedIds = resolved.filter((r) => r.status === 'trusted').map((r) => r.accountId);
  const trustedCount = trustedIds.length; // IP15-230: снимок до fetchStats
  let statsById = {};
  if (trustedIds.length && typeof opts.fetchStats === 'function') {
    try {
      // IL13-230 класс: зависший fetchStats ограничен тем же бюджетом;
      // по таймауту статистика честно пустая, ростер не теряется.
      statsById =
        (await withScanTimeout(
          () => opts.fetchStats(trustedIds.slice()),
          opts.timeoutMs,
          'stats',
        )) || {}; // IP15-230 копия
    } catch (_e) {
      statsById = {};
    }
  }
  const players = resolved.map((r) => {
    // ПAP-230: не-объект в статистике (число/строка) — нет данных,
    // а не undefined-поля; числа санитизируются, мусор — null.
    // EM04-230: getter в statsById/полях — нет данных, не throw.
    let st = null;
    let dmg = null;
    let bat = null;
    let wr = null;
    try {
      const rawSt =
        r.accountId != null && statsById && typeof statsById === 'object'
          ? statsById[r.accountId]
          : null;
      st = rawSt && typeof rawSt === 'object' && !Array.isArray(rawSt) ? rawSt : null;
      if (st) {
        dmg = strictNum(st.avgDamage);
        bat = strictNum(st.battles);
        wr = strictPct(st.winrate);
      }
    } catch (_e) {
      st = null;
      dmg = null;
      bat = null;
      wr = null;
    }
    // EM03-230: battles=0 (или битое число боёв) — винрейта/среднего
    // урона не существует, как в teamStrength: null, не 100%/20000.
    const battlesKnownBad = // GH08 battles>10M — битые данные целиком, не 100% при null
      st != null && bat != null && !(Number.isInteger(bat) && bat > 0 && bat <= 10000000);
    if (battlesKnownBad) {
      wr = null;
      dmg = null;
    }
    return {
      team: r.team,
      row: r.row,
      nickname: r.nickname,
      status: r.status,
      reason: r.reason || null,
      winrate: wr,
      // DM02-230: тот же физический кап, что teamStrength (25000):
      // 1e308 не печатается игроку при честном null у команды.
      avgDamage: dmg != null && dmg >= 0 && dmg <= 25000 ? dmg : null,
      battles: bat != null && Number.isInteger(bat) && bat >= 0 && bat <= 10000000 ? bat : null,
    };
  });
  return {
    ok: true,
    players: players,
    strength: teamStrength(resolved, statsById),
    trustedCount: trustedCount,
    totalRows: 14,
  };
}
// 2.2.8 (П1, №8): порядок имён для resolveNicknames — сначала 7 своих
// (левая колонка сверху вниз), потом 7 чужих. ocrEngine в main.js раньше
// собирал построчно (левая, правая, левая, правая...) — команды в
// результате перемешивались. Эта функция — единственный контракт порядка.
function orderRosterNames(leftNames, rightNames) {
  // EM02-230: sparse/не-строки нормализуются в '' (плотный массив).
  // JR05: бросающий getter элемента — пустая строка, не throw.
  const norm = (a) => {
    const len = Array.isArray(a) ? safeGet(a, 'length') : 0;
    const n = Number.isSafeInteger(len) ? Math.min(7, Math.max(0, len)) : 0;
    return Array.from({ length: n }, (_, i) => {
      const v = safeGet(a, i);
      return typeof v === 'string' ? v : '';
    });
  };
  const left = norm(leftNames);
  const right = norm(rightNames);
  while (left.length < 7) left.push('');
  while (right.length < 7) right.push('');
  return left.concat(right);
}
// Фундамент парсинга состава из сырого текста OCR (когда движок отдаёт
// весь экран одним текстом, а не по ячейкам): строки с клан-тегом или
// правдоподобным ником, максимум 14, порядок как в тексте. Сомнительные
// строки отбрасываются, а не чинятся догадками.
// П28KV28-KX11: английские подписи/медали/исход экрана результатов —
// не ники ростера (русские отсекаются кириллицей, английские — этим
// списком точных токенов; Warrior123 и MasterChief никами остаются).
// biome-ignore format: компактный список (лимит строк модуля)
const ROSTER_LABEL_TOKENS = new Set([
  'victory', 'defeat', 'draw', 'damage', 'frags', 'kills', 'destroyed',
  'experience', 'xp', 'credits', 'warrior', 'sniper', 'support',
  'mastery', 'steel', 'wall', 'high', 'caliber', 'tank', 'battle',
  'results', 'result', 'rewards', 'earned', 'total', 'team', 'enemy',
  'allies', 'vehicles', 'dealt', 'statistics', 'profile', 'garage',
  'missions', 'premium', 'settings', 'hangar', 'store', 'shop', 'news', 'friends', 'clan',
  'platoon', 'rating', 'league', 'quests', 'quest',
  'achievements', 'achievement', 'medals', 'medal', 'season', 'event',
  'account', 'level', 'tier', 'class', 'personal', 'blocked', 'assisted',
  'spotted', 'capture', 'defense', 'survived', 'shots', 'hits', 'average',
  'battles', 'wins', 'winrate', 'accuracy', 'master', 'loading', 'ready',
]); // П29QY29-QY05 подписи UI — не ники
function parseRosterLines(text) {
  const out = [];
  if (typeof text !== 'string') return out; // IP17-230: не-строка без toString
  // IL09-230: скан останавливается на 14 никах, огромный хвост текста
  // не разбирается. IL10-230: токены знаков классности отбрасывает
  // isPlausibleNickname, ростер не сдвигается.
  for (const line of text.slice(0, 100000).split(/\r?\n/)) {
    if (out.length >= 14) break;
    // GH09: два ника в строке (обе команды) — все токены, правая не теряется.
    const tokens = line
      .replace(/\[[^[\]]*\]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
    for (const token of tokens) {
      if (out.length >= 14) break;
      const clean = cleanNickname(token.replace(/^[.,;:!?()]+|[.,;:!?()]+$/g, '')); // JR06
      // Ник в Blitz — латиница/цифры/_/-: кириллический мусор OCR не ник.
      if (
        isPlausibleNickname(clean) &&
        /^[A-Za-z0-9_-]+$/.test(clean) &&
        !ROSTER_LABEL_TOKENS.has(clean.toLowerCase()) // П28KV28-KX11
      )
        out.push(clean);
    }
  }
  return out;
}
module.exports = {
  rosterGeometry: rosterGeometry,
  rosterGeometryRelative: rosterGeometryRelative,
  validateRelativeRoi: validateRelativeRoi,
  contentRect: contentRect,
  validateFrameAspect: validateFrameAspect,
  roiToPixels: roiToPixels,
  orderRosterNames: orderRosterNames,
  parseRosterLines: parseRosterLines,
  OCR_PARAMS: OCR_PARAMS,
  cleanNickname: cleanNickname,
  isPlausibleNickname: isPlausibleNickname,
  resolveNicknames: resolveNicknames,
  teamStrength: teamStrength,
  scanBattleScreenshot: scanBattleScreenshot,
};
