// widget-session-sync230.js — единый снимок сессии виджета (2.3.0,
// факт владельца на ПК 13 Dec 2026 15:21 CET: поражение 2244 урона,
// виджет сверху «бои сессии 0», метрики прочерки, «ожидание боёв»,
// данные 15:10; второй скриншот — Charlemagne 1 бой 0,00% 2244 внизу
// уже есть, верхняя сессия всё ещё 0).
//
// Корень расхождения: два пути обновления одной сессии.
// 1) Верхняя сводка (sessionStats и total в computeTrackingView)
//    считается дельтой КАРЬЕРЫ (account/info) от базы сессии.
// 2) Танковые строки считаются дельтой ТАНКОВ (tanks/stats) от базы
//    отслеживания.
// WG отдаёт эти ответы с разным кэшем: tanks/stats уже видит бой, а
// account/info (и лёгкий предзапрос last_battle_time) ещё нет —
// refreshStats честно пропускает полный запрос как «нет новых боёв»,
// а строка танка уже обновилась. Итог на экране: внизу 1 бой, сверху
// 0 и прочерки. Плюс танковый опрос троттлился полом 30 с, а бой,
// найденный по карьере, не дёргал танковый опрос сразу — строка
// ждала следующего тика планировщика.
//
// Лечение классом, а не заплаткой под скриншот:
// - Один снимок: reconcileTracking приводит total к сумме строк,
//   когда строки впереди карьеры (и честно помечает отставание
//   танков, когда впереди карьера). Расхождение «верх 0 / строка 1»
//   невозможно по построению внутри отслеживания.
// - reconcileSession приводит верхнюю сессию к тому же снимку,
//   когда базы сессии и отслеживания начаты вместе (выбор аккаунта,
//   сброс сессии). Базы начаты в разное время (сессия игрового дня
//   против отслеживания с запуска игры) — цифры НЕ смешиваются,
//   расхождение честно помечается подписью, а не подгоняется.
// - Немедленный push: бой записан любым путём — main сразу дёргает
//   второй источник и broadcast, опрос остаётся страховкой.
//   Пол танкового троттла — TRACKING_MIN_INTERVAL_MS, а не 30 с.
// Чистый модуль без Electron: время инжектится, тестируется в node.

const TRACKING_MIN_INTERVAL_MS = 5000; // пол опроса танков: интервал пользователя, но не чаще 5 с
const BASE_ALIGN_MS = 15 * 60 * 1000; // базы «начаты вместе»: выбор аккаунта/сброс ставят обе за секунды

function num(v) {
  // DH1126-FN01: числовая строка счётчика из синка/импорта — то же
  // число, что в session-core230 (DA05); bool/мусор — null.
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  // ПDH1746D15-NR02: тысячная точка «10.000» неоднозначна (MF01), как session-core230: противоречие, не 10; '1000.0' жива.
  if (
    typeof v !== 'string' ||
    !/^[+-]?(\d+([.,]\d*)?|[.,]\d+)([eE][+-]?\d+)?$/.test(
      v.trim(),
    ) /* DH0026D17-ZKY01 десятичная запятая, как session-core230 */ ||
    /^[+-]?0*[1-9]\d*\.000$/.test(v.trim())
  )
    return null;
  const n = Number(v.trim().replace(',', '.')); /* DH0026D17-ZKY01 */
  return Number.isFinite(n) ? n : null;
}
function count(v) {
  const n = num(v);
  return n != null && Number.isSafeInteger(n) && n >= 0 ? n : null;
}
const THROW_OM28DH = Symbol('throw'); // П28OM28DH-OM07 бросающий геттер — противоречие, не исключение
function safeGet(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch {
    return THROW_OM28DH;
  }
}
// ZDN02: копия снимка без бросающих геттеров (spread ронял reconcile).
function safeSpread(o) {
  const out = {};
  if (!o || typeof o !== 'object') return out;
  let keys = [];
  try {
    keys = Object.keys(o);
  } catch {
    keys = [];
  }
  for (const k of keys) {
    const v = safeGet(o, k);
    if (v !== THROW_OM28DH) out[k] = v;
  }
  return out;
}
// ПDH1746D15-NR03: флаги снимка по значению (ZT06/KP08): 'false'/0/'нет' — нет флага;
// явное включение и присутствующий мусор — флаг есть (fail-closed, не молчаливое снятие).
function flagBlocks(v) {
  if (v === true || v === 1 || v === 1n) return true;
  if (typeof v === 'string') {
    const t = v.trim().toLowerCase();
    if (['true', '1', 'yes', 'y', 'on', 'enabled', 'да', 'вкл', 'включено'].includes(t))
      return true;
    return ![
      'false',
      '0',
      'no',
      'n',
      'off',
      '',
      'disabled',
      'нет',
      'не',
      'выкл',
      'выключено',
    ].includes(t);
  }
  return v != null && v !== false && v !== 0 && v !== 0n;
}
// DH1126-FN01: возвращаемая сессия — с каноническими числами, не
// строками '5' (верх виджета печатает их как факт).
function canonSession(session) {
  const out = safeSpread(session); // ZDN02
  for (const k of ['battles', 'wins', 'losses', 'draws', 'damage']) {
    /* DH1206D16-ZCG03 исходы канонятся как бои/победы */
    const raw = safeGet(session, k); // ZDN02 бросающий геттер — нечитаемый счётчик
    const c = count(raw);
    if (c != null) out[k] = c;
    else if (raw != null && raw !== '') out[k] = null;
  }
  return out;
}
function pct(wins, battles) {
  if (!(battles > 0) || wins == null) return null;
  // П28KH28-KP04: целые счётчики — точный half-up BigInt, как
  // pctExact карточки (107/4000=2,68, не float 2,67); края FP04 целы.
  if (Number.isSafeInteger(wins) && Number.isSafeInteger(battles) && wins >= 0 && wins <= battles) {
    const n = 10000n * BigInt(wins);
    const d = BigInt(battles);
    const q = n / d;
    const v = Number((n % d) * 2n >= d ? q + 1n : q) / 100;
    return wins < battles && v >= 100 ? 99.99 : wins > 0 && v <= 0 ? 0.01 : v;
  }
  const v = +((100 * wins) / battles).toFixed(2); // DH1539-JJ06 край FP04
  if (v === 100 && wins < battles) return 99.99;
  if (v === 0 && wins > 0) return 0.01;
  return v;
}
function avg(total, battles) {
  return battles > 0 && total != null ? Math.round(total / battles) : null;
}
// ПDH1109D15-YZ08: кап суммарного урона согласован с капом боя
// продукта (50000) при малом числе боёв: один честный бой 30000 —
// не противоречие. Дальше действует средний кап 20000/бой.
function damageCap(battles) {
  return Math.max(battles * 20000, battles > 0 ? 50000 : 0);
}

// П28JJ-ZT04: канон id танка как normId session-core230 — '+123',
// '123.0', '0x7b', '1.23e2', bigint и число один танк; нечисловая
// строка/ноль/отрицательное/дробное — нет идентичности, как раньше.
// Точная строка цифр без Number: большие id за 2^53 не сливаются.
function canonTankId(rawId) {
  if (typeof rawId === 'bigint') return rawId > 0n ? rawId.toString() : null;
  if (typeof rawId === 'number')
    return Number.isInteger(rawId) && rawId > 0 ? BigInt(rawId).toString() : null;
  if (typeof rawId !== 'string') return null;
  const t = rawId.trim();
  if (!t) return null;
  if (/^[+-]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) {
    const n = BigInt(t.replace(/^[+-]/, ''));
    return t[0] !== '-' && n > 0n ? n.toString() : null;
  }
  if (/^[+-]?0*[1-9]\d*\.000$/.test(t))
    return null; /* ПDH2346D16-ZKP01 тысячная точка «10.000» неоднозначна (MF01), не 10 */
  const m = /^([+-]?\d+)(?:\.0*)?$/.exec(t);
  if (m) return BigInt(m[1]) > 0n ? BigInt(m[1]).toString() : null;
  const e = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))[eE]([+-]?\d+)$/.exec(t);
  if (e) {
    const fr = e[3] != null ? e[3] : e[4] || '';
    const d = ((e[2] || '') + fr).replace(/^0+/, '');
    const sh = Number(e[5]) - fr.length;
    if (!d || e[1] === '-' || sh > 10000) return null;
    if (sh >= 0) return d + '0'.repeat(sh);
    const cut = d.length + sh;
    return cut > 0 && /^0*$/.test(d.slice(cut)) ? d.slice(0, cut) : null;
  }
  return null;
}
/* DH1829D16-ZGP01/ZGP09: один канон владельца вида/строки/сессии —
   ID из четырёх форм, регион из трёх, ник из nickname/nick/playerName;
   конфликт форм — не доказательство того же аккаунта. */
function ownerCanon(v) {
  const pick = (keys) =>
    v && typeof v === 'object'
      ? keys
          .map((k) => safeGet(v, k))
          .filter((x) => x != null && !(typeof x === 'string' && !x.trim()))
      : [];
  const idRaws = pick(['accountId', 'account_id', 'ownerAccountId', 'owner_account_id']);
  const idKeys = new Set(idRaws.map((x) => canonTankId(x)).filter(Boolean));
  const regRaws = pick(['region', 'ownerRegion', 'owner_region']);
  const regOf = (x) => {
    const r = typeof x === 'string' ? x.trim().toLowerCase() : '';
    return r === 'com'
      ? 'na'
      : ['eu', 'na', 'asia', 'ru'].includes(r)
        ? r
        : null; /* DH1906D16-ZHE01 регион ru — свой владелец, не чужой */
  };
  const regKeys = new Set(regRaws.map(regOf).filter(Boolean));
  const nickRaws = pick(['nickname', 'nick', 'playerName']);
  const nickOf = (x) =>
    typeof x === 'string'
      ? x
          .normalize('NFKC')
          .replace(
            /(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu,
            '',
          )
          .normalize('NFC')
          .trim()
          .toLowerCase()
      : '';
  const nickKeys = new Set(nickRaws.map(nickOf).filter(Boolean));
  return {
    idGiven: idRaws.length > 0,
    idKey: idKeys.size === 1 && idRaws.every((x) => canonTankId(x)) ? [...idKeys][0] : null,
    regGiven: regRaws.length > 0,
    regKey: regKeys.size === 1 && regRaws.every((x) => regOf(x)) ? [...regKeys][0] : null,
    nickGiven: nickRaws.length > 0,
    nickKey: nickKeys.size === 1 ? [...nickKeys][0] : null,
    nickConflict: nickKeys.size > 1,
  };
}
function rowForeignOwner(row, viewCanon, established) {
  const rc = ownerCanon(row);
  if (rc.nickConflict) return true;
  if ((rc.idGiven && !rc.idKey) || (rc.regGiven && !rc.regKey)) return true;
  const vc = viewCanon || {};
  if (rc.idKey && vc.idKey && rc.idKey !== vc.idKey) return true;
  if (rc.regKey && vc.regKey && rc.regKey !== vc.regKey) return true;
  if (rc.nickKey && vc.nickKey && rc.nickKey !== vc.nickKey && !(rc.idKey && rc.idKey === vc.idKey))
    return true;
  if (
    rc.idKey &&
    !vc.idKey &&
    (vc.nickKey || vc.regKey) &&
    !(rc.nickKey && rc.nickKey === vc.nickKey)
  )
    return true;
  if (established) {
    if (rc.idKey && established.idKey && rc.idKey !== established.idKey) return true;
    if (rc.regKey && established.regKey && rc.regKey !== established.regKey) return true;
    if (
      rc.nickKey &&
      established.nickKey &&
      rc.nickKey !== established.nickKey &&
      !(rc.idKey && rc.idKey === established.idKey)
    )
      return true;
  }
  return false;
}

// Сумма танковых строк — второй источник той же сессии. Битые строки не клампятся: источник противоречив и в снимок не идёт.
function rowsTotals(rows, view) {
  const viewCanon = ownerCanon(view);
  let establishedOwner = null;
  const out = {
    battles: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    lossesKnown: true,
    drawsKnown: true,
    damage: 0,
    contradiction: false,
    rows: 0,
    missingBattles: 0,
  }; // П29RH29-RH03
  const seenTanks = new Set();
  const seenNoId = new Set(); // DA08-230
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || typeof r !== 'object') continue;
    // AS06/AS05-230: входное противоречие строки и дубль одного танка —
    // источник противоречив, а не «ещё одни бои» того же танка.
    const idRawsZJG = [
      safeGet(r, 'tankId'),
      safeGet(r, 'tank_id'),
      safeGet(r, 'id'),
    ]; /* DH2146D16-ZJG11 форма id — та же идентичность танка строки, как marks/period */
    const idGiven = (v) => v != null && !(typeof v === 'string' && !v.trim());
    const givenIdsZJG = idRawsZJG.filter(idGiven);
    const rawId = givenIdsZJG.length ? givenIdsZJG[0] : null;
    // DH1126-FN02 + П28JJ-ZT04: ключ танка — канон canonTankId выше.
    const tankKey =
      canonTankId(rawId) ||
      (typeof rawId === 'string' && /^[+-]?0*[1-9]\d*\.000$/.test(rawId.trim())
        ? 's:' + rawId.trim()
        : null); /* ПDH2346D16-ZKP01 «10.000» — отдельная строка, не дубль танка 10 и не противоречие */
    const canonIdsZJG = givenIdsZJG.map(canonTankId);
    const idConflictZHC =
      givenIdsZJG.length > 1 &&
      (canonIdsZJG.some((x) => x == null) ||
        new Set(canonIdsZJG).size >
          1); /* DH1906D16-ZHC02 конфликт форм id — противоречие, не первая форма */
    const idBad =
      (idConflictZHC &&
        !(givenIdsZJG.length === 1 && tankKey != null && tankKey.startsWith('s:'))) ||
      (tankKey == null &&
        rawId != null &&
        !(typeof rawId === 'string' && !rawId.trim())); /* ПDH2346D16-ZKP01 */ // П28OM28DH-OM01 заданный битый id — противоречие, не аноним (пустой — без id, DA08)
    const b = count(safeGet(r, 'battles')),
      w = count(safeGet(r, 'wins')),
      d = count(safeGet(r, 'damage'));
    const lZCG = count(safeGet(r, 'losses')),
      drZCG = count(safeGet(r, 'draws'));
    const outcomeBadZCG =
      (safeGet(r, 'losses') != null && safeGet(r, 'losses') !== '' && lZCG == null) ||
      (safeGet(r, 'draws') != null && safeGet(r, 'draws') !== '' && drZCG == null) ||
      (b != null &&
        w != null &&
        w + (lZCG || 0) + (drZCG || 0) >
          b); /* DH1206D16-ZCG03 wins+losses+draws>боёв строки — противоречие */
    /* DH1829D16-ZGP01: строка чужого владельца не суммируется и
       помечает источник противоречием, а не чужими боями как своими. */
    if (b != null && b > 0 && rowForeignOwner(r, viewCanon, establishedOwner)) {
      out.contradiction = true;
      continue;
    }
    if (b != null && b > 0 && !establishedOwner) {
      const rc0 = ownerCanon(r);
      if (rc0.idKey || rc0.regKey || rc0.nickKey) establishedOwner = rc0;
    }
    if (
      (flagBlocks(safeGet(r, 'missingTank')) || flagBlocks(safeGet(r, 'unknownTank'))) &&
      !idBad &&
      b != null &&
      b > 0 &&
      b <= 1000000 &&
      safeGet(r, 'wins') == null &&
      safeGet(r, 'losses') == null &&
      safeGet(r, 'draws') == null &&
      safeGet(r, 'damage') == null &&
      !flagBlocks(safeGet(r, 'contradiction'))
    ) {
      const missKey = tankKey != null ? tankKey : 'missing|' + b;
      const missSeen = tankKey != null ? seenTanks : seenNoId;
      if (missSeen.has(missKey)) out.contradiction = true;
      else {
        missSeen.add(missKey);
        out.battles += b;
        out.missingBattles += b;
        out.rows += 1;
      }
      continue;
    } // П29RH29-RH03 + ПDH0246D16-TV01/TV02/TV03/TV10 исчезнувший танк занимает идентичность, битый id — противоречие, флаг по значению
    // AS05-230: 0 боёв с победами/уроном, дробный или физически
    // невозможный урон (>20000/бой, 1e308) — противоречие, не пропуск
    // и не Infinity в снимке. Чистый ноль строки — честный пропуск.
    if (
      flagBlocks(safeGet(r, 'contradiction')) || // ПDH1746D15-NR03
      (idBad && b > 0) || // П28OM28DH-OM01 чистая нулевая строка id не занимает (OT07)
      b == null ||
      b > 1000000 ||
      w == null ||
      w > b ||
      outcomeBadZCG ||
      d == null ||
      d > damageCap(b) // YZ08
    ) {
      out.contradiction = true;
      continue;
    }
    // П25CE-OT07: чистая нулевая строка идентичность танка не
    // занимает — настоящая строка того же танка не противоречие.
    // Дубль двух ненулевых строк по-прежнему противоречие.
    if (!b) continue;
    if (tankKey != null) {
      if (seenTanks.has(tankKey)) {
        out.contradiction = true;
        continue;
      }
      seenTanks.add(tankKey);
    }
    // DA08-230: строка без tankId не имеет идентичности; точный дубль
    // (бои/победы/урон) неотличим от повторной записи того же танка —
    // противоречие источника, а не вторые бои в сессии.
    if (tankKey == null) {
      const tuple = b + '|' + w + '|' + d;
      if (seenNoId.has(tuple)) {
        out.contradiction = true;
        continue;
      }
      seenNoId.add(tuple);
    }
    out.battles += b;
    out.wins += w;
    // Исходы итога — из строк целиком: строка без losses/draws делает
    // итог неизвестным, а не частичной суммой.
    if (lZCG == null) out.lossesKnown = false;
    else out.losses += lZCG;
    if (drZCG == null) out.drawsKnown = false;
    else out.draws += drZCG;
    out.damage += d;
    out.rows += 1;
  }
  if (out.battles > 1000000 || !Number.isFinite(out.damage)) out.contradiction = true;
  return out;
}
function totalsOf(total) {
  if (!total || typeof total !== 'object') return null;
  // ZDN02: все поля снимка через safeGet — бросающий геттер total
  // даёт противоречие/фолбэк, а не исключение наружу.
  const rawB = safeGet(total, 'battles'),
    rawW = safeGet(total, 'wins'),
    rawD = safeGet(total, 'damage');
  const rawL = safeGet(total, 'losses'),
    rawDr = safeGet(total, 'draws');
  const b = count(rawB);
  if (b == null) return null;
  const w = count(rawW);
  const d = count(rawD);
  const lZCG = count(rawL),
    drZCG = count(rawDr);
  const outcomeBadZCG =
    (rawL != null && rawL !== '' && lZCG == null) ||
    (rawDr != null && rawDr !== '' && drZCG == null) ||
    (w || 0) + (lZCG || 0) + (drZCG || 0) > b; /* DH1206D16-ZCG03 совместный кап исходов total */
  return {
    battles: b,
    wins: w != null && w <= b && !outcomeBadZCG ? w : null,
    losses: lZCG != null && !outcomeBadZCG ? lZCG : null,
    draws: drZCG != null && !outcomeBadZCG ? drZCG : null,
    damage: d != null && d <= damageCap(b) ? d : null, // YZ08
    contradiction:
      b > 1000000 || (w != null && w > b) || outcomeBadZCG || (d != null && d > damageCap(b)), // ПDH0246D16-TV04 невозможная карьера — противоречие, не молчаливый null
  };
}

// Единый снимок отслеживания: total и строки — одна величина; строки впереди — total из строк, карьера впереди — отставание танков помечено.
function reconcileTracking(view) {
  if (!view || typeof view !== 'object') return view;
  const viewTotal = safeGet(view, 'total'); // ZDN02
  const rows = rowsTotals(
    safeGet(view, 'rows'),
    view,
  ); /* DH1829D16-ZGP01 владелец вида для строк */
  const career = totalsOf(viewTotal) || {
    battles: 0,
    wins: null,
    losses: null,
    draws: null,
    damage: null,
  };
  const statsRaw = viewTotal && typeof viewTotal === 'object' ? safeGet(viewTotal, 'stats') : null;
  const stats = statsRaw && typeof statsRaw === 'object' ? statsRaw : null;
  let total;
  let lagging = null;
  let note = null;
  // AS06-230: противоречие входа (view/total/строка) не игнорируется:
  // такие строки карьеру не перекрывают и подпись не бодрая.
  // П27FD-VW01: строки впереди карьеры по боям, но победы/урон строк
  // откатились против карьеры — кумулятивные счётчики назад не ходят:
  // это противоречие источников/разные базы, а не «бой уже записан по
  // танкам»; итог строками молча не заменяется.
  const missingTank = safeGet(view, 'missingTank'); // ZDN02
  const missingRH =
    rows.missingBattles > 0 ||
    !!(
      missingTank &&
      typeof missingTank === 'object' &&
      ((typeof safeGet(missingTank, 'battles') === 'number' &&
        safeGet(missingTank, 'battles') > 0) ||
        (Array.isArray(safeGet(missingTank, 'tankIds')) && safeGet(missingTank, 'tankIds').length))
    ); // П29RH29-RH03
  const rowsRollback =
    !missingRH &&
    rows.battles > career.battles &&
    ((career.wins != null && rows.wins < career.wins) ||
      (career.losses != null && rows.lossesKnown && rows.losses < career.losses) ||
      (career.draws != null && rows.drawsKnown && rows.draws < career.draws) ||
      (career.damage != null && rows.damage < career.damage));
  // ПDH1746D15-NR02: заданный нечитаемый счётчик total («10.000») — противоречие, не отсутствие карьеры.
  const badCount = (v) => v != null && v !== '' && count(v) == null;
  const totalBad =
    viewTotal && typeof viewTotal === 'object'
      ? badCount(safeGet(viewTotal, 'battles')) ||
        badCount(safeGet(viewTotal, 'wins')) ||
        badCount(safeGet(viewTotal, 'losses')) ||
        badCount(safeGet(viewTotal, 'draws')) ||
        badCount(safeGet(viewTotal, 'damage')) /* DH1206D16-ZCG03 */
      : false;
  const equalBattlesDiffZFZ = // DH1746D16-ZFZ07 равные бои при разных известных счётчиках — противоречие
    !missingRH &&
    rows.battles > 0 &&
    rows.battles === career.battles &&
    !rows.contradiction &&
    ((career.wins != null && rows.wins !== career.wins) ||
      (career.losses != null && rows.lossesKnown && rows.losses !== career.losses) ||
      (career.draws != null && rows.drawsKnown && rows.draws !== career.draws) ||
      (career.damage != null && rows.damage !== career.damage));
  const inputContradiction = !!(
    equalBattlesDiffZFZ ||
    career.contradiction ||
    totalBad ||
    flagBlocks(safeGet(view, 'contradiction')) || // ПDH1746D15-NR03
    flagBlocks(
      viewTotal && typeof viewTotal === 'object' ? safeGet(viewTotal, 'contradiction') : undefined,
    ) ||
    rows.contradiction ||
    rowsRollback
  );
  if (!inputContradiction && rows.battles > career.battles) {
    total = {
      battles: rows.battles,
      wins: missingRH ? null : rows.wins,
      losses: missingRH || !rows.lossesKnown ? null : rows.losses,
      draws: missingRH || !rows.drawsKnown ? null : rows.draws,
      damage: missingRH ? null : rows.damage,
    }; // П29RH29-RH03 числитель неизвестной строки не выдумывается
    lagging = 'career';
    note = 'Бой уже записан по танкам — сводка карьеры догоняет, цифры сессии уже с этим боем.';
  } else if (
    !inputContradiction &&
    rows.battles === career.battles &&
    rows.battles > 0 &&
    (career.wins == null || career.losses == null || career.draws == null || career.damage == null)
  ) {
    // AS01-230: бои поровну, а wins/damage карьеры отсутствуют
    // (частичный ответ API) — недостающее добирается из строк,
    // а не остаётся прочерками при живых строках.
    total = {
      battles: career.battles,
      wins:
        career.wins != null
          ? career.wins
          : missingRH
            ? null
            : rows.wins /* DH1906D16-ZHC01 частичная сумма известных строк — не итог при исчезнувшем танке */,
      losses:
        career.losses != null ? career.losses : missingRH || !rows.lossesKnown ? null : rows.losses,
      draws:
        career.draws != null ? career.draws : missingRH || !rows.drawsKnown ? null : rows.draws,
      damage: career.damage != null ? career.damage : missingRH ? null : rows.damage,
    };
    lagging = 'career';
    note = missingRH
      ? 'Танк сессии исчез из ответа API — разница итога показана неизвестной строкой, таблица неполная.'
      : 'Бой уже записан по танкам — сводка карьеры догоняет, цифры сессии уже с этим боем.';
  } else {
    total = career;
    if (!inputContradiction && career.battles > rows.battles) {
      lagging = 'tanks';
      note = 'Сводка сессии уже с новым боем — строки танков догоняют следующим обновлением.';
    }
    if (inputContradiction) {
      note =
        'Цифры источников противоречат друг другу — показана сводка карьеры, а не подогнанная сумма по танкам.';
    } else if (missingRH)
      note =
        'Танк сессии исчез из ответа API — разница итога показана неизвестной строкой, таблица неполная.'; // П29RH29-RH03
    else if (
      rows.battles === career.battles &&
      rows.battles > 0 &&
      ((career.wins != null && career.wins !== rows.wins) ||
        (career.damage != null && career.damage !== rows.damage))
    ) {
      note =
        'Сводка карьеры и строки танков расходятся при равных боях — цифры могут уточниться следующим обновлением.';
    }
  }
  const merged = {
    ...safeSpread(view), // ZDN02
    total: {
      ...safeSpread(viewTotal),
      battles: total.battles,
      wins: total.wins,
      losses: total.losses != null ? total.losses : null,
      draws: total.draws != null ? total.draws : null,
      damage: total.damage,
      winrate: pct(total.wins, total.battles),
      avgDamage: avg(total.damage, total.battles),
      contradiction: inputContradiction,
      stats: stats
        ? {
            ...safeSpread(stats), // ZDN02
            battles: total.battles,
            // П23BJ-FG01: названный производителем знаменатель stats
            // не перезаписывается боями строк — иначе гейт AS04 в
            // reconcileSession всегда истинен и числители одного боя
            // делятся на два. Знаменатель не назван — числители
            // суммировались по строкам, их знаменатель бои строк.
            statsBattles:
              count(safeGet(stats, 'statsBattles')) != null
                ? count(safeGet(stats, 'statsBattles'))
                : rows.battles > 0
                  ? rows.battles
                  : count(safeGet(stats, 'battles')),
            wins: total.wins,
            losses: total.losses != null ? total.losses : null,
            draws: total.draws != null ? total.draws : null,
            damage: total.damage,
          }
        : {
            battles: total.battles,
            wins: total.wins,
            losses: total.losses != null ? total.losses : null,
            draws: total.draws != null ? total.draws : null,
            damage: total.damage,
          },
    },
    hasBattles: total.battles > 0,
    sync: {
      source: lagging === 'career' ? 'tanks' : lagging === 'tanks' ? 'career' : 'both',
      lagging,
      rowsBattles: rows.contradiction ? null : rows.battles,
      careerBattles: career.battles,
      battles: total.battles,
      note,
    },
  };
  return merged;
}

function startedMs(v) {
  if (!v || typeof v !== 'object') return null;
  const raw = safeGet(v, 'startedAt'); // ZDN02
  // AS08-230: epoch-ms числом (импорт/синк) — та же база, что ISO.
  // П23BJ-FG03: epoch в секундах (10 цифр) — та же база, а не 1970 год;
  // порог как в session-core230 для at/date.
  const epoch = (n) => (n > 0 && n < 100000000000 ? n * 1000 : n);
  let t = null;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) t = epoch(raw);
  else if (raw instanceof Date) {
    try {
      t = raw.getTime();
    } catch {
      t = null;
    }
  } // ZDN02
  else if (typeof raw === 'string' && /^\d{10,}$/.test(raw.trim())) t = epoch(Number(raw.trim()));
  else if (typeof raw === 'string') {
    // П28JJ-ZT05: строгий ISO с реальным календарём, как invalidDate
    // session-core230: '2026-02-31' не откатывается в 03.03 и базы по
    // несуществующей дате не выравниваются; не-ISO строка — не база.
    const str = raw.trim();
    const dm =
      /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(
        str,
      );
    const probe = dm ? new Date(Date.UTC(2000, +dm[2] - 1, +dm[3])) : null;
    if (probe) probe.setUTCFullYear(+dm[1]);
    const calOk =
      probe &&
      probe.getUTCFullYear() === +dm[1] &&
      probe.getUTCMonth() === +dm[2] - 1 &&
      probe.getUTCDate() === +dm[3];
    const timeOk =
      dm && (dm[4] == null || (+dm[4] <= 23 && +dm[5] <= 59 && (dm[6] == null || +dm[6] <= 59)));
    const off = dm?.[7] && dm[7] !== 'Z' ? /^[+-](\d{2}):?(\d{2})$/.exec(dm[7]) : null;
    const offOk =
      !off || (+off[2] <= 59 && +off[1] * 60 + +off[2] <= (dm[7][0] === '+' ? 840 : 720));
    t =
      dm && calOk && timeOk && offOk
        ? Date.parse(dm[4] && !dm[7] ? str.replace(' ', 'T') + 'Z' : str)
        : null; // П28JZ-KK06 наивное время — UTC, не пояс процесса
  }
  // П25CE-OT08: база из далёкого будущего — не факт начала сессии:
  // верхняя граница «сейчас + допуск скоса часов 5 мин», как
  // cardDateOk; базы 2999 года не выравниваются и не смешивают
  // источники.
  // ПDH1746D15-NR04: нижняя граница та же, что импорт сессии/карантин (2014): база до Blitz источники не выравнивает.
  return Number.isFinite(t) && t >= Date.UTC(2014, 0, 1) && t <= Date.now() + 300000 ? t : null;
}

function sameIdentity(a, b) {
  /* П28LD28-LD04/П28LJ28-LM04 + DH1829D16-ZGP09: ник из nickname/nick/playerName одним каноном,
     конфликт алиасов — не тот же аккаунт; ID/регион — ownerCanon. */
  const ac = ownerCanon(a);
  const bc = ownerCanon(b);
  if (ac.nickConflict || bc.nickConflict) return false;
  if ((ac.regGiven && !ac.regKey) || (bc.regGiven && !bc.regKey)) return false;
  if (ac.regKey && bc.regKey && ac.regKey !== bc.regKey) return false;
  if ((ac.idGiven && !ac.idKey) || (bc.idGiven && !bc.idKey))
    return !!(ac.nickKey && bc.nickKey && ac.nickKey === bc.nickKey);
  if (ac.idKey && bc.idKey) return ac.idKey === bc.idKey;
  if (ac.nickKey && bc.nickKey) return ac.nickKey === bc.nickKey;
  const aKnown = !!(ac.idKey || ac.nickKey);
  const bKnown = !!(bc.idKey || bc.nickKey);
  return !aKnown && !bKnown;
}

// Верхняя сессия и танковый снимок — один источник, когда базы
// начаты вместе. Сессия игрового дня и отслеживание с запуска игры
// начаты в разное время: смешивать нельзя (вчерашние бои дня не
// должны падать в отслеживание и наоборот), расхождение помечается.
function reconcileSession(session, tracking) {
  if (!session || typeof session !== 'object') {
    return {
      session,
      tracking,
      sync: tracking && typeof tracking === 'object' ? safeGet(tracking, 'sync') || null : null,
    };
  }
  const view = reconcileTracking(tracking);
  if (!view) return { session, tracking: view, sync: null };
  const sesB = count(safeGet(session, 'battles')) || 0; // ZDN02
  // ПDH1746D15-NR02: нечитаемый счётчик сессии — противоречие, выравнивание его не перекрывает.
  const sesBad = ['battles', 'wins', 'losses', 'draws', 'damage'].some((k) => {
    /* DH1906D16-ZHC07 */
    const raw = safeGet(session, k); // ZDN02
    return raw != null && raw !== '' && count(raw) == null;
  });
  const trkB = view.total.battles;
  const sesAt = startedMs(session);
  const trkAt = startedMs(view);
  // AS07-230: выравнивание не только по времени — чужие строки
  // другого аккаунта в сессию не вливаются при гонке смены ника.
  const aligned =
    sesAt != null &&
    trkAt != null &&
    Math.abs(sesAt - trkAt) <= BASE_ALIGN_MS &&
    // П23BJ-FG05: база трекинга до сброса сессии (перезапуск упал) в
    // свежую сессию не вливается, даже если начата <15 минут назад.
    !['preReset', 'pre_reset', 'pre-reset'].some((k) =>
      flagBlocks(safeGet(view, k)),
    ) /* DH1829D16-ZGP09 флаг сброса из всех форм */ &&
    sameIdentity(session, view);
  const sesWinsBad = safeGet(
    session,
    'wins',
  ); /* DH1906D16-ZHC07 невозможность сессии одна для обеих веток */
  const sesDamageBad = safeGet(session, 'damage');
  const sesLossesBad = safeGet(session, 'losses');
  const sesDrawsBad = safeGet(session, 'draws');
  const sesOutcomeSum = [sesWinsBad, sesLossesBad, sesDrawsBad].reduce(
    (acc, v) => acc + (count(v) || 0),
    0,
  );
  const impossibleZHC =
    (sesWinsBad != null &&
      sesWinsBad !== '' &&
      (count(sesWinsBad) == null || count(sesWinsBad) > sesB)) ||
    (sesLossesBad != null &&
      sesLossesBad !== '' &&
      (count(sesLossesBad) == null || count(sesLossesBad) > sesB)) ||
    (sesDrawsBad != null &&
      sesDrawsBad !== '' &&
      (count(sesDrawsBad) == null || count(sesDrawsBad) > sesB)) ||
    sesOutcomeSum > sesB ||
    (sesDamageBad != null &&
      sesDamageBad !== '' &&
      (count(sesDamageBad) == null ||
        count(sesDamageBad) >
          damageCap(
            sesB,
          ))); /* DH1906D16-ZHC07 невозможная сессия — расхождение и в невыровненной ветке */
  if (!aligned) {
    // П28JA-ZQ04: противоречие источника — расхождение и при равных боях.
    const diverged =
      sesB !== trkB ||
      sesBad ||
      impossibleZHC ||
      flagBlocks(safeGet(session, 'contradiction')) ||
      flagBlocks(view.total.contradiction); // ПDH1746D15-NR02/NR03
    return {
      session: canonSession(session), // DH1126-FN01
      tracking: view,
      sync: {
        ...view.sync,
        aligned: false,
        divergedBases: diverged,
        note: diverged
          ? sesB !== trkB
            ? 'Сессия дня и танки сессии начаты в разное время — бои в сводке и в строках могут расходиться.'
            : 'Цифры источников противоречат друг другу — значение может уточниться следующим обновлением.'
          : view.sync.note,
      },
    };
  }
  // П28JZ-KK02: откат кумулятивных побед/урона на границе
  // сессия↔трекинг — противоречие, сессия молча не переписывается.
  const sesWinsJZ = count(safeGet(session, 'wins')); // ZDN02
  const sesDamageJZ = count(safeGet(session, 'damage')); // ZDN02
  const rollbackJZ =
    (sesWinsJZ != null && view.total.wins != null && view.total.wins < sesWinsJZ) ||
    (sesDamageJZ != null && view.total.damage != null && view.total.damage < sesDamageJZ);
  if (trkB <= sesB) {
    // AS02-230: верхняя сессия впереди строк или невозможна
    // (побед больше боёв) — расхождение подписано, а не молчание.
    const impossible =
      sesBad || // ПDH1746D15-NR02
      impossibleZHC /* DH1906D16-ZHC07 */ ||
      flagBlocks(safeGet(session, 'contradiction')); // ПDH1746D15-NR03
    const diverged =
      sesB !== trkB || impossible || rollbackJZ || flagBlocks(view.total.contradiction); // ПDH1746D15-NR03, П28JA-ZQ04, П28JZ-KK02
    return {
      session: canonSession(session), // DH1126-FN01
      tracking: view,
      sync: {
        ...view.sync,
        aligned: true,
        divergedBases: diverged,
        note: diverged
          ? impossible || rollbackJZ || flagBlocks(view.total.contradiction)
            ? 'Цифры верхней сессии противоречат строкам танков — значение может уточниться следующим обновлением.'
            : 'Сводка сессии впереди строк танков — строки догоняют следующим обновлением.'
          : view.sync.note,
      },
    };
  }
  // П28JA-ZQ03: противоречивая сессия/источник производные цифры как
  // факт не получает — выравнивание честностный гейт не обходит:
  // сессия остаётся как есть, расхождение названо подписью.
  if (
    sesBad ||
    flagBlocks(safeGet(session, 'contradiction')) ||
    flagBlocks(view.total.contradiction) ||
    rollbackJZ
  ) {
    // П28JZ-KK02 + ПDH1746D15-NR02/NR03
    return {
      session: canonSession(session),
      tracking: view,
      sync: {
        ...view.sync,
        aligned: true,
        divergedBases: true,
        note: 'Цифры источников противоречат друг другу — значение может уточниться следующим обновлением.',
      },
    };
  }
  // Танковый снимок впереди верхней сессии: верх берётся из снимка целиком, а не прочерки до следующего опроса.
  const st = view.total.stats || {};
  // AS04-230: средние только при совпадении знаменателя stats и боёв
  // снимка; числитель за 1 бой на 2 боя не делится (честное «—»).
  const statsBattles = count(st.statsBattles);
  const statsOk = !flagBlocks(view.total.contradiction) && statsBattles === trkB; // ПDH1746D15-NR03
  // П23BJ-FG02: физические капы средних на бой, как у урона
  // (20000/бой): вне капа — честное «—», а не 999 фрагов за бой.
  const per = (v, digits, capPerBattle) => {
    const n = num(v);
    return statsOk && n != null && n >= 0 && n <= capPerBattle * trkB
      ? +(n / trkB).toFixed(digits)
      : null;
  };
  const merged = {
    ...safeSpread(session), // ZDN02
    battles: trkB,
    wins: view.total.wins,
    damage: view.total.damage,
    winrate: pct(view.total.wins, trkB),
    avgDamage: avg(view.total.damage, trkB),
    avgFrags: per(st.frags, 2, 14),
    avgXp: per(st.xp, 0, 10000),
    avgSpotted: per(st.spotted, 2, 14),
    // AS03-230: нижние границы hits/survived — отрицательных
    // процентов точности и выживаемости не бывает.
    // П23BJ-FG01/FG02: точность под тем же гейтом знаменателя, что
    // выживаемость, и с физическим капом выстрелов на бой.
    // DH0206D17-ZLX06: сравнения и pct — по count()-канону, не сырым
    // строкам синка ('9' <= '10' лексикографически ложно).
    accuracy:
      statsOk &&
      count(st.hits) != null &&
      count(st.shots) > 0 &&
      count(st.shots) <= 1000 * trkB &&
      count(st.hits) <= count(st.shots)
        ? pct(count(st.hits), count(st.shots))
        : null, // DH1539-JJ06
    survival:
      statsOk && count(st.survived) != null && count(st.survived) <= trkB
        ? pct(count(st.survived), trkB)
        : null,
    avgBattleTime: per(st.battleTime, 0, 3600),
    losses:
      statsOk &&
      count(st.losses) != null &&
      view.total.wins != null &&
      view.total.wins + count(st.losses) <= trkB &&
      (count(st.draws) == null || view.total.wins + count(st.losses) + count(st.draws) === trkB)
        ? count(st.losses)
        : null /* ПDH1246D16-ZCV02 производитель stats draws не эмитит: поражения известны без него, противоречивая сумма — null */, // П29RH29-RH01 производные прежней сессии на большее число боёв не едут
    draws:
      statsOk &&
      count(st.losses) != null &&
      view.total.wins != null &&
      view.total.wins + count(st.losses) <= trkB &&
      (count(st.draws) == null || view.total.wins + count(st.losses) + count(st.draws) === trkB)
        ? trkB - view.total.wins - count(st.losses)
        : null /* ПDH1246D16-ZCV02 ничьи выводятся арифметически, как sessionStats */,
    droppedCapture:
      statsOk && count(st.droppedCapture) != null && count(st.droppedCapture) <= 100 * trkB
        ? count(st.droppedCapture)
        : null,
    syncSource: 'tanks',
  };
  return {
    session: merged,
    tracking: view,
    sync: {
      ...view.sync,
      aligned: true,
      divergedBases: false,
      source: 'tanks',
      lagging: 'career',
      battles: trkB,
      note:
        view.sync.note ||
        'Бой уже записан по танкам — сводка карьеры догоняет, цифры сессии уже с этим боем.',
    },
  };
}

// План обновления после записанного боя: немедленный push в виджет
// (broadcast того же снимка + дёрнуть второй источник), опрос по
// интервалу — только страховка, а не единственный путь.
function pushPlan(event) {
  // ZDN04: kind/source по значению — пробелы/регистр/разделители синка
  // не теряют немедленный push после боя.
  // DH0206D17-ZLX12: camelCase/PascalCase события ('battleRecorded') —
  // та же форма, что 'battle-recorded', немедленный push не теряется.
  const normForm = (v) =>
    typeof v === 'string'
      ? v
          .trim()
          .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
          .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
          .toLowerCase()
          .replace(/[\s_.]+/g, '-')
      : '';
  const kind = normForm(safeGet(event, 'kind'));
  const source = normForm(safeGet(event, 'source'));
  return {
    immediate: kind === 'battle-recorded',
    refreshTanks: kind === 'battle-recorded' && source === 'career',
    refreshCareer: kind === 'battle-recorded' && source === 'tanks',
    pollBackupMs: TRACKING_MIN_INTERVAL_MS,
  };
}

module.exports = Object.freeze({
  TRACKING_MIN_INTERVAL_MS,
  BASE_ALIGN_MS,
  rowsTotals,
  reconcileTracking,
  reconcileSession,
  pushPlan,
});
