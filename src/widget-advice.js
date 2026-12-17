// widget-advice.js — пакет 3 топ-виджета 2.2.7 (пункты 6–8):
// ИИ-совет одной строкой, предупреждение о тильте, авто-компакт при игре.
// Чистый модуль без Electron и сети: события и машина состояний
// авто-компакта; факты/цель/промпт/валидация — advice-quality.js.
// Сетевой вызов шлюза живёт только в main.js (тот же путь, что
// «Объясни диагноз»: AI_GATEWAY_URL + postJson, ключ только на Worker).

// Порог тильта: 3 поражения подряд. Обоснование: 1–2 поражения — обычная
// дисперсия (при винрейте ~60% серия из двух случается в ~16% пар боёв,
// предупреждать о ней — спам); серия из трёх при том же винрейте — уже
// ~6% и именно с неё игроки обычно начинают «отыгрываться» на эмоциях.
// Порог совпадает с вехой серии побед (3/5/10) в celebrate.js.
const Quality = require('./advice-quality.js');
// JA17-230: санитайзер недоверенной метки вшит в реальный тор промпта:
// cleanTankNameForPrompt (main-core3) идёт через WidgetAdvice.cleanTankName.
const ExternalP1 = require('./external-p1-230.js');
const TILT_THRESHOLD = Quality.TILT_THRESHOLD;
const ADVICE_MAX_CHARS = Quality.ADVICE_MAX_CHARS;
const num = Quality.num;
const currentStreak = Quality.currentStreak;
const ADVICE_TTL_MS = 90 * 1000;
const ADVICE_GATEWAY_COOLDOWN_MS = 3 * 60 * 1000;
const WIDGET_SIZES = ['compact', 'medium', 'wide']; // как widget-layout SIZE_FACTOR
// HF05/HF06-230: id боя — только непустая строка или конечное число;
// '' и объект не идентификаторы (String({}) у всех один, '' дедупил всё).
function scalarId(v) {
  // IK17/18-230: id=0/'0' — placeholder, не идентичность (бои не
  // схлопываются); '001' и 1 — один бой (канонизация как coach230).
  // JQ14-230: пробелы по краям и экспонента (' abc '/'1e3') — тот же
  // бой, что 'abc'/1000, а не второй бой для ложного тильта.
  // JA08-230: 1.5/-5 — невозможное id, не идентичность (как coach HY26).
  // DH0206D17-ZLX04: целое за 2^53 — точная строка, как его десятичная
  // запись, а не '1e+21' вторым боем.
  if (typeof v === 'number')
    return Number.isInteger(v) && v > 0
      ? Number.isSafeInteger(v)
        ? v
        : BigInt(v).toString()
      : null;
  // JT-230: BigInt id из синка — та же идентичность, что его строка.
  if (typeof v === 'bigint') return v > 0n ? v.toString() : null;
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (t === '') return null;
  const m = /^([+-]?\d+)(?:\.(?:0|00|0{4,}))?$/.exec(t);
  if (m) {
    try {
      const n = BigInt(m[1]);
      return n > 0n ? n.toString() : null;
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return t;
    }
  }
  if (/^[+-]?(\d+\.\d+|\.\d+)$/.test(t)) return null; // JA08: '1.5' не id
  // DH0206D17-ZLX04: экспонента точным десятичным сдвигом: '-1e3' —
  // невозможное id (JA08), '1e21' — та же строка, что десятичная запись,
  // дробный результат ('15e-1') — не идентичность.
  const exp = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))[eE]([+-]?\d+)$/.exec(t);
  if (exp) {
    const fr = exp[3] != null ? exp[3] : exp[4] || '';
    const digits = ((exp[2] || '') + fr).replace(/^0+/, '');
    const shift = Number(exp[5]) - fr.length;
    if (!digits || exp[1] === '-' || shift > 1000) return null;
    if (shift >= 0) return digits + '0'.repeat(shift);
    const cut = digits.length + shift;
    return cut > 0 && /^0*$/.test(digits.slice(cut)) ? digits.slice(0, cut) : null;
  }
  // DH0206D17-ZLX04 sweep: hex/bin/oct — то же число, отрицательное — нет.
  if (/^[+-]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) {
    if (t[0] === '-') return null;
    try {
      const n = BigInt(t.replace(/^\+/, ''));
      return n > 0n ? n.toString() : null;
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return null;
    }
  }
  return t;
}
// IK20-230: win:1/0/'true'/'false' — тот же исход, что adviceFacts.
function winNormValue(v) {
  const n = typeof v === 'string' ? v.trim().toLowerCase() : v;
  if (n === true || n === 1 || n === '1' || n === 'true') return true;
  if (n === false || n === 0 || n === '0' || n === 'false') return false;
  return null;
}
// JJ18-JJ20: счётчики из синка строками ('1'/'0') — те же числа.
// JA14-230: урон строкой из синка ('5000') — тот же урон, что число
// (win нормализуется от IK20, damage отставал).
function damageNum(v) {
  const n = num(v);
  if (n != null) return n;
  return typeof v === 'string' && /^[+-]?\d+$/.test(v.trim()) ? Number(v.trim()) : null;
}
function countStr(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && /^[+-]?\d+$/.test(v.trim())) return Number(v.trim());
  return null;
}
function safeGet(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch {
    return undefined;
  }
}
function parseAt(v) {
  if (v instanceof Date) {
    // JT-230: бросающий getTime подменённой Date — метки нет, не throw.
    let t = null;
    try {
      t = v.getTime();
    } catch {
      t = null;
    }
    return Number.isFinite(t) && t > 0 ? t : null;
  }
  // HJ05-230: epoch числом-строкой из синка — та же метка времени.
  if (typeof v === 'string' && /^\d+(\.\d+)?$/.test(v.trim())) {
    const n = Number(v.trim());
    return n > 0 ? (n < 1e11 ? n * 1000 : n) : null;
  }
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
    // FZ19-230: epoch-секунды распознаются как секунды, не как ms 1970.
    return v < 1e11 ? v * 1000 : v;
  }
  if (typeof v === 'string' && v) {
    // JA09/JA10-230: только ISO-дата; не-ISO ('31 Feb 2026') Date.parse
    // перекатывал на март, а pre-1970 давал отрицательный epoch.
    const m = v
      .trim()
      .match(
        /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2}))?$/,
      );
    if (m) {
      const d = new Date(Date.UTC(2000, +m[2] - 1, +m[3]));
      d.setUTCFullYear(+m[1]);
      if (
        d.getUTCFullYear() !== +m[1] ||
        d.getUTCMonth() !== +m[2] - 1 ||
        d.getUTCDate() !== +m[3] ||
        (m[4] != null && (+m[4] > 23 || +m[5] > 59 || (m[6] != null && +m[6] > 59))) || // П28KY28-LB03 время только с зоной -12:00..+14:00
        (m[7] &&
          m[7] !== 'Z' &&
          (+m[7].slice(-2) > 59 ||
            +m[7].slice(1, 3) * 60 + +m[7].slice(-2) > (m[7][0] === '+' ? 840 : 720)))
      ) {
        return null;
      }
    } else {
      return null;
    }
    const t = Date.parse(v.trim());
    return Number.isFinite(t) && t > 0 ? t : null;
  }
  return null;
}
function sortByAt(list) {
  // Chronological order is the streak order; array order from storage
  // is not trusted. Entries without a parseable time keep the previous
  // entry's key (stable), leading ones take the first known time.
  const keyed = list.map((e, i) => {
    // FZ04-230: бросающий getter at — метки нет, не throw.
    const t = e ? parseAt(safeGet(e, 'at')) : null;
    return { e, i, t };
  });
  let carry = null;
  for (const k of keyed) {
    if (k.t != null) carry = k.t;
    else k.t = carry;
  }
  const first = keyed.find((k) => k.t != null);
  for (const k of keyed) if (k.t == null) k.t = first ? first.t : 0;
  return keyed.sort((a, b) => a.t - b.t || a.i - b.i).map((k) => k.e);
}

// Результаты боёв ТЕКУЩЕЙ сессии в порядке «старые → новые»:
// [{win:boolean, damage:number|null, at}]. Источник правды —
// battleHistory (одиночные бои battles===1; туда пишут и API-детект,
// и ручная запись). sessionBattles — только fallback, когда истории нет
// (старые сохранения/сиды): ручная запись пишет в оба места, поэтому
// складывать их нельзя — серия удвоилась бы. Бои до старта сессии
// отрезаются по sessionStartedAt; агрегаты (battles>1) не считаются:
// порядок побед/поражений внутри агрегата неизвестен, выдумывать нельзя.
function sessionResults(sessionBattles, battleHistory, sessionStartedAt, owner) {
  /* DH1906D16-ZHC04 владелец серии, как sessionStreak */
  const startMs = parseAt(sessionStartedAt);
  // HJ05-230: старт сессии задан, но не читается — fail closed (нет
  // результатов), а не вся история как текущая сессия. 0/''/null —
  // старт не задан (прежняя семантика).
  const startPresent =
    sessionStartedAt != null && sessionStartedAt !== '' && sessionStartedAt !== 0;
  if (startPresent && startMs == null) return [];
  const inSession = (at) => {
    const t = parseAt(at);
    // JA09/JA10-230: явный, но нечитаемый/pre-1970 at — бой не в сессии,
    // даже без старта (место боя во времени неизвестно).
    if (at != null && at !== '' && t == null) return false;
    // FZ05-230: бой из далёкого будущего — битые часы/данные, не тильт.
    if (t != null && t > Math.max(Date.now(), startMs || 0) + 86400000) return false;
    if (startMs == null) return true;
    // EH01-230: epoch-ms сравниваем со стартом сессии, как любой другой
    // формат; бой до сессии ложный тильт не делает.
    // ПГ-СОВ230: без валидной метки времени бой не считаем текущим.
    return t != null && Number.isFinite(t) && t >= startMs - 1000;
  };
  /* DH1906D16-ZHC04 серия одного владельца: метки accountId/region всех форм,
     конфликт/битая метка — не свой бой, legacy без меток совместим. */
  const ownerOfZHC = (snap) => {
    const idRaws = [
      snap.accountId,
      snap.account_id,
      snap.ownerAccountId,
      snap.owner_account_id,
    ].filter((v) => v != null && !(typeof v === 'string' && !v.trim()));
    // DH0206D17-ZLX02: id владельца — только положительное целое число:
    // 'abc'/0/-5/1.5 заданный владелец, но невозможный (fail-closed ниже).
    const ownerIdOf = (v) =>
      typeof v === 'number' ||
      typeof v === 'bigint' ||
      (typeof v === 'string' && /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(v.trim())) ||
      (typeof v === 'string' && /^[+-]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(v.trim()))
        ? scalarId(v)
        : null;
    const idKeys = new Set(
      idRaws
        .map(ownerIdOf)
        .filter((v) => v != null)
        .map(String),
    );
    const regRaws = [snap.region, snap.ownerRegion, snap.owner_region].filter(
      (v) => v != null && !(typeof v === 'string' && !v.trim()),
    );
    const regOf = (v) => {
      const r = typeof v === 'string' ? v.trim().toLowerCase() : '';
      return r === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'].includes(r) ? r : null;
    };
    const regKeys = new Set(regRaws.map(regOf).filter(Boolean));
    const bad =
      (idRaws.length > 0 && (idKeys.size !== 1 || idRaws.some((v) => ownerIdOf(v) == null))) ||
      (regRaws.length > 0 && (regKeys.size !== 1 || regRaws.some((v) => !regOf(v))));
    return {
      id: idKeys.size === 1 ? [...idKeys][0] : null,
      reg: regKeys.size === 1 ? [...regKeys][0] : null,
      bad,
      tagged: idRaws.length > 0 || regRaws.length > 0,
    };
  };
  const ownerFilterZHC = (snaps) => {
    // DH0206D17-ZLX03: владелец-аргумент всеми формами id/региона, как бои;
    // каждое поле читается один раз (flip-геттер не подменяет владельца).
    const want =
      owner && typeof owner === 'object'
        ? ownerOfZHC({
            accountId: safeGet(owner, 'accountId'),
            account_id: safeGet(owner, 'account_id'),
            ownerAccountId: safeGet(owner, 'ownerAccountId'),
            owner_account_id: safeGet(owner, 'owner_account_id'),
            region: safeGet(owner, 'region'),
            ownerRegion: safeGet(owner, 'ownerRegion'),
            owner_region: safeGet(owner, 'owner_region'),
          })
        : owner != null && owner !== ''
          ? ownerOfZHC({ accountId: owner })
          : null;
    // DH0206D17-ZLX02: заданный, но невозможный/конфликтный владелец —
    // fail-closed (серии нет), а не «владелец не задан» с чужими боями.
    if (want && want.bad) return [];
    const withOwner = snaps.map((snap, idx) => ({
      snap,
      idx,
      own: ownerOfZHC(snap),
      atMs: parseAt(snap.at),
    }));
    let keep = want;
    if (!keep || (!keep.id && !keep.reg)) {
      const tagged = withOwner.filter((x) => x.own.tagged && !x.own.bad);
      const keys = new Set(tagged.map((x) => (x.own.id || '') + '|' + (x.own.reg || '')));
      if (keys.size > 1) {
        const latest = tagged
          .slice()
          .sort((a, b) => (a.atMs || 0) - (b.atMs || 0) || a.idx - b.idx)
          .pop();
        keep = latest.own;
      } else keep = null;
    }
    return withOwner
      .filter(
        (x) =>
          !x.own.bad &&
          (!keep ||
            !x.own.tagged ||
            ((!keep.id || !x.own.id || keep.id === x.own.id) &&
              (!keep.reg || !x.own.reg || keep.reg === x.own.reg))),
      )
      .map((x) => x.snap);
  };
  // ПВИД229: исход известен только явно — wins 1/0 или win boolean.
  // Бой без результата (ничья/неизвестно) и wins=2 при battles=1 не
  // становятся поражением: тильт по выдуманным поражениям запрещён.
  // Урон отрицательный — битые данные, null, не цифра рекорда.
  const dmgOrNull = (v) => {
    const d = num(v);
    // DG05/DG06-230: урон боя — целое в физических границах (как
    // obs/popup cap 50000); дробный/1e308 — битые данные, не рекорд.
    return d != null && Number.isInteger(d) && d >= 0 && d <= 50000 ? d : null;
  };
  // DG01-230: конфликт wins/win/result — исход неизвестен (null),
  // а не победа по одному из полей. JT-230: wins вне {0,1} при
  // battles=1 (2 победы в одном бою) — тоже неизвестный исход.
  const outcomeOf = (snap) => {
    const wins = countStr(snap.wins);
    const lossesZHC = countStr(snap.losses);
    const drawsZHC = countStr(snap.draws);
    const winRaw = snap.win;
    const resultRaw = snap.result;
    const result = typeof resultRaw === 'string' ? resultRaw.trim().toLowerCase() : null;
    const known = [];
    /* DH1906D16-ZHC03 ничья счётчиками (draws:1 или wins:0+losses:0) — не поражение, канон серии попапа OP02/ZB02 */
    if (
      (snap.draws != null && drawsZHC !== 0) ||
      (snap.losses != null && lossesZHC !== 0 && lossesZHC !== 1)
    )
      return null;
    if (wins === 0 && lossesZHC === 0) return null;
    if (wins === 1) known.push(true);
    else if (wins === 0) known.push(false);
    else if (snap.wins != null) known.push(null);
    if (lossesZHC === 1) known.push(false);
    const winNorm = winNormValue(winRaw);
    if (winNorm != null) known.push(winNorm);
    if (
      [
        'win',
        'wins',
        'won',
        'victory',
        'победа',
        'победы',
        'побед',
        'победил',
        'выиграл',
        'перемога',
        'перемоги',
        'перемог',
        'виграв',
      ].includes(result) /* DH0026D17-ZKY02 словарь исхода ядра */
    )
      known.push(true);
    else if (
      [
        'loss',
        'losses',
        'defeat',
        'lost',
        'lose',
        'поражение',
        'поражения',
        'поражений',
        'проиграл',
        'поразка',
        'поразки',
        'поразок',
        'програв',
      ].includes(result) /* DH0026D17-ZKY02 */
    )
      known.push(false);
    else if (
      ['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'].includes(result)
    )
      known.push(null); /* DH0026D17-ZKY03 */
    if (!known.length) return null;
    return known.every((v) => v === known[0]) ? known[0] : null;
  };
  // JT-230: снимок полей боя одним чтением — меняющийся getter at
  // не проходит фильтр одним значением, а в результат кладёт другое.
  const snapBattle = (e) => ({
    battles: safeGet(e, 'battles'),
    wins: safeGet(e, 'wins'),
    losses: safeGet(e, 'losses') /* DH1906D16-ZHC03 */,
    draws: safeGet(e, 'draws'),
    accountId: safeGet(e, 'accountId'),
    account_id: safeGet(e, 'account_id'),
    ownerAccountId: safeGet(e, 'ownerAccountId'),
    owner_account_id: safeGet(e, 'owner_account_id'),
    region: safeGet(e, 'region'),
    ownerRegion: safeGet(e, 'ownerRegion'),
    owner_region: safeGet(e, 'owner_region') /* DH1906D16-ZHC04 владелец боя в снимке серии */,
    win: safeGet(e, 'win'),
    result: safeGet(e, 'result'),
    damage: safeGet(e, 'damage'),
    at: safeGet(e, 'at'),
    id: safeGet(e, 'id'),
    arenaId: safeGet(e, 'arenaId') != null ? safeGet(e, 'arenaId') : safeGet(e, 'arena_id'),
    arena_id: safeGet(e, 'arena_id') /* ПDH2346D16-ZKP02 обе формы арены в снимке */,
    recordId: safeGet(e, 'recordId'),
  });
  const toResult = (snap) => ({
    // Неизвестный/ничейный результат остаётся маркером win:null —
    // он рвёт серию, а не выбрасывается (иначе L,draw,L,L = тильт).
    win:
      new Set(
        [snap.arenaId, snap.arena_id, snap.id, snap.recordId]
          .map(scalarId)
          .filter((v) => v != null)
          .map(String),
      ).size > 1
        ? null
        : outcomeOf(snap) /* ПDH2346D16-ZKP02 конфликт форм id — исход неизвестен */,
    damage: dmgOrNull(snap.damage),
    at: snap.at || null,
    id: scalarId(snap.arenaId) ?? scalarId(snap.id) ?? scalarId(snap.recordId), // П28LD28-LD06 тройная идентичность боя, как серия попапа
  });
  const hist = ownerFilterZHC(
    (Array.isArray(battleHistory) ? battleHistory : [])
      .filter((e) => e && typeof e === 'object')
      .map(snapBattle)
      .filter((snap) => countStr(snap.battles) === 1 && inSession(snap.at)),
  ).map(toResult); /* DH1906D16-ZHC04 */
  // JQ06-230: дедуп ПОСЛЕ хронологической сортировки, а конфликт
  // исхода/урона одного id — неизвестное (null, как DG01), а не
  // «кто первый в массиве»: порядок хранения тильт не решает.
  const dedupeById = (list) => {
    const byId = new Map();
    const out = [];
    for (const e of sortByAt(list)) {
      if (scalarId(e.id) == null) {
        out.push(e);
        continue;
      }
      const k = String(e.id);
      const prev = byId.get(k);
      if (!prev) {
        byId.set(k, e);
        out.push(e);
        continue;
      }
      if (prev.win !== e.win) prev.win = null;
      if (prev.damage !== e.damage) prev.damage = null;
    }
    return out;
  };
  // FB16: история только из ничьих/неизвестных не блокирует fallback
  // с известными результатами (тильт не исчезает).
  const histSorted = dedupeById(hist);
  if (histSorted.some((e) => typeof e.win === 'boolean')) return histSorted;
  const fallback = sortByAt(
    dedupeById(
      ownerFilterZHC(
        (Array.isArray(sessionBattles) ? sessionBattles : [])
          .filter((e) => e && typeof e === 'object')
          .map(snapBattle)
          .filter(
            (snap) =>
              // DG02-230: агрегат battles>1 в fallback — не одиночный бой:
              // порядок внутри неизвестен, серия/тильт по нему не строится.
              // JT-230: battles:null — отсутствующее поле, как undefined.
              (snap.battles == null || countStr(snap.battles) === 1) &&
              // FB16: sessionBattles — бои текущей сессии по построению;
              // отсутствующий at не отсекает, явный at до старта — отсекает.
              (snap.at == null || inSession(snap.at)),
          ),
      ).map(toResult) /* DH1906D16-ZHC04 */,
    ),
  );
  return fallback.some((e) => typeof e.win === 'boolean') || !histSorted.length
    ? fallback
    : histSorted;
}

function tiltState(results, threshold) {
  // EH05-230: prog-string z synka ('2') to prog, nie smiec.
  const thrRaw =
    typeof threshold === 'string' && threshold.trim() !== '' ? Number(threshold) : num(threshold);
  // JJ21: отрицательный/мусорный порог — дефолт 3, а не clamp в 2.
  const t =
    Number.isFinite(thrRaw) && thrRaw >= 1
      ? Math.min(100, Math.max(2, Math.floor(thrRaw)))
      : TILT_THRESHOLD;
  const streak = currentStreak(results);
  return {
    active: streak.kind === 'L' && streak.n >= t,
    losses: streak.kind === 'L' ? streak.n : 0,
    threshold: t,
  };
}

// Событие совета по факту нового боя. Приоритет: тильт > рекорд сессии >
// обычный бой (рекорд урона в проигранном бою при серии поражений не
// должен перекрывать совет сделать паузу). Рекорд — урон последнего боя строго больше всех
// предыдущих боёв сессии и в сессии уже было минимум 2 боя до него
// (иначе «рекорд» первого боя — пустой шум). Нет одиночного боя с
// известным результатом — события нет (агрегат k>1 совет не рождает).
function adviceEvent(input) {
  const lbRaw = safeGet(input, 'lastBattle');
  if (!lbRaw || typeof lbRaw !== 'object') return null;
  const lbIdRaw = safeGet(lbRaw, 'id');
  const lb = {
    battles: countStr(safeGet(lbRaw, 'battles')),
    win: winNormValue(safeGet(lbRaw, 'win')),
    damage: safeGet(lbRaw, 'damage'),
    id: scalarId(lbIdRaw), // HF06b: battleId скалярный/null
    idPresent: lbIdRaw != null,
  };
  if (lb.battles !== 1 || lb.win == null) return null;
  // IK19-230: конфликт win/result/wins последнего боя — карантин,
  // события нет (как DG01 в sessionResults), а не бой по одному полю.
  const lbResultRaw = safeGet(lbRaw, 'result');
  const lbResult = typeof lbResultRaw === 'string' ? lbResultRaw.trim().toLowerCase() : null;
  const lbWinsRaw = safeGet(lbRaw, 'wins');
  const lbWins = countStr(lbWinsRaw);
  const lbLossesRaw = safeGet(lbRaw, 'losses'); /* DH1906D16-ZHC03 */
  const lbDrawsRaw = safeGet(lbRaw, 'draws');
  const lbLosses = countStr(lbLossesRaw);
  const lbDraws = countStr(lbDrawsRaw);
  if (
    // JT-230: wins вне {0,1} при battles=1 — исход неизвестен.
    (lbWinsRaw != null && lbWins !== 0 && lbWins !== 1) ||
    (lbDrawsRaw != null && lbDraws !== 0) ||
    (lbLossesRaw != null && lbLosses !== 0 && lbLosses !== 1) ||
    (lbWins === 0 && lbLosses === 0) ||
    (lbLosses === 1 && lb.win !== false) ||
    ['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'].includes(
      lbResult,
    ) /* DH0026D17-ZKY03 */ ||
    ([
      'win',
      'wins',
      'won',
      'victory',
      'победа',
      'победы',
      'побед',
      'победил',
      'выиграл',
      'перемога',
      'перемоги',
      'перемог',
      'виграв',
    ].includes(lbResult) /* DH0026D17-ZKY02 словарь исхода ядра */
      ? lb.win !== true
      : false) ||
    ([
      'loss',
      'losses',
      'defeat',
      'lost',
      'lose',
      'поражение',
      'поражения',
      'поражений',
      'проиграл',
      'поразка',
      'поразки',
      'поразок',
      'програв',
    ].includes(lbResult) /* DH0026D17-ZKY02 */
      ? lb.win !== false
      : false) ||
    (lbWins === 1 && lb.win !== true) ||
    (lbWins === 0 && lb.win !== false)
  )
    return null;
  const resultsRaw = safeGet(input, 'results');
  // EH02/EH03-230: дубли одного боя (id) считаем один раз, а
  // порядок серии/рекорда — хронология по at, не порядок массива.
  // JQ06/JQ07-230: снимок полей, дедуп после сортировки (конфликт
  // исхода одного id — win:null), бои ПОСЛЕ lastBattle по at в его
  // серию/рекорд не входят: старый lastBattle не доклеивается
  // новейшим, рекорд не считается относительно будущего.
  const lbAt = parseAt(safeGet(lbRaw, 'at'));
  const snapResults = (Array.isArray(resultsRaw) ? resultsRaw : [])
    .filter((r) => r && typeof r === 'object')
    .map((r) => {
      const w = winNormValue(safeGet(r, 'win'));
      const resRaw = safeGet(r, 'result');
      const res = typeof resRaw === 'string' ? resRaw.trim().toLowerCase() : null;
      const resWin = [
        'win',
        'wins',
        'won',
        'victory',
        'победа',
        'победы',
        'побед',
        'победил',
        'выиграл',
        'перемога',
        'перемоги',
        'перемог',
        'виграв',
      ].includes(res) /* DH0026D17-ZKY02 словарь исхода ядра */
        ? true
        : [
              'loss',
              'losses',
              'defeat',
              'lost',
              'lose',
              'поражение',
              'поражения',
              'поражений',
              'проиграл',
              'поразка',
              'поразки',
              'поразок',
              'програв',
            ].includes(res) /* DH0026D17-ZKY02 */
          ? false
          : null;
      const winsRaw = safeGet(r, 'wins');
      const wins = countStr(winsRaw);
      const winsWin = wins === 1 ? true : wins === 0 ? false : null;
      const lossesRawZHC = safeGet(r, 'losses'); /* DH1906D16-ZHC03 */
      const drawsRawZHC = safeGet(r, 'draws');
      const lossesZHC = countStr(lossesRawZHC);
      const drawsZHC = countStr(drawsRawZHC);
      const known = [w, resWin, winsWin, lossesZHC === 1 ? false : null].filter((v) => v != null);
      const win =
        // JT-230: wins вне {0,1} — исход неизвестен, не по win/result.
        (winsRaw != null && winsWin == null) ||
        (drawsRawZHC != null && drawsZHC !== 0) ||
        (lossesRawZHC != null && lossesZHC !== 0 && lossesZHC !== 1) ||
        (wins === 0 && lossesZHC === 0) ||
        ['draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'].includes(
          res,
        ) /* DH0026D17-ZKY03 */ ||
        !known.length ||
        !known.every((v) => v === known[0])
          ? null
          : known[0];
      const idRaw = safeGet(r, 'id');
      return {
        win: win,
        damage: safeGet(r, 'damage'),
        id: scalarId(idRaw),
        idPresent: idRaw != null,
        at: safeGet(r, 'at') || null,
      };
    })
    .filter((r) => {
      if (lbAt == null) return true;
      const t = parseAt(r.at);
      return t == null || t <= lbAt;
    });
  const byId = new Map();
  const results = [];
  for (const r of sortByAt(snapResults)) {
    if (r.id == null) {
      results.push(r);
      continue;
    }
    const k = String(r.id);
    const prev = byId.get(k);
    if (!prev) {
      byId.set(k, r);
      results.push(r);
      continue;
    }
    if (prev.win !== r.win) prev.win = null;
    if (damageNum(prev.damage) !== damageNum(r.damage)) prev.damage = null;
  }
  let tilt = tiltState(results);
  const dmgRaw = damageNum(lb.damage);
  // DG05/DG06-230: рекорд только на целом уроне в физических границах.
  const dmg =
    dmgRaw != null && Number.isInteger(dmgRaw) && dmgRaw >= 0 && dmgRaw <= 50000 ? dmgRaw : null;
  let sessionRecord = false;
  let prevRecord = null;
  const last = results.length ? results[results.length - 1] : null;
  const lastWin = last && typeof last === 'object' ? winNormValue(safeGet(last, 'win')) : undefined;
  const lastIdRaw = last && typeof last === 'object' ? safeGet(last, 'id') : undefined;
  const lastId = scalarId(lastIdRaw);
  const lastDmg = last && typeof last === 'object' ? safeGet(last, 'damage') : undefined;
  // Both ids present and different: a different battle, however equal
  // win/damage look. Damage-only matching is only for id-less results.
  const member =
    !!last &&
    typeof last === 'object' &&
    lastWin === lb.win &&
    // FB06/HF06a: matching по урону — только когда обе стороны вовсе
    // без id; присутствующий, но нескалярный id матч не доказывает.
    (lb.idPresent || last?.idPresent
      ? lb.id != null && lastId != null && String(lastId) === String(lb.id)
      : // JT-230: оба без id и оба без урона при том же исходе — тот
        // же бой, а не ещё одно поражение для тильта.
        (dmg != null && damageNum(lastDmg) === dmg) || (dmg == null && damageNum(lastDmg) == null));
  const idInResults =
    lb.id != null &&
    results.some((r) => {
      const rid = r && typeof r === 'object' ? scalarId(safeGet(r, 'id')) : null;
      return rid != null && String(rid) === String(lb.id);
    });
  // HJ10-230: рекорд считается и когда lastBattle ещё не попал в
  // results (как тильт CR08): сравнение со всеми предыдущими боями
  // сессии, минимум 2 боя до него. Уже учтённый бой (id в results,
  // но не последний) рекордом заново не становится.
  if (dmg != null && (member || !idInResults)) {
    // JT-230: бой с присутствующим, но непарсящимся at в рекорд не
    // считается (его место в сессии неизвестно); неизвестный урон
    // предыдущего боя рекорд не подтверждает — он мог быть выше.
    const prevRows = (member ? results.slice(0, -1) : results).filter((r) => {
      const atRaw = r && typeof r === 'object' ? safeGet(r, 'at') : null;
      return atRaw == null || parseAt(atRaw) != null;
    });
    const prevAll = prevRows.map((r) =>
      damageNum(r && typeof r === 'object' ? safeGet(r, 'damage') : null),
    );
    const prev = prevAll.filter((d) => d != null && Number.isInteger(d) && d >= 0 && d <= 50000);
    if (prev.length >= 2 && prev.length === prevAll.length) {
      prevRecord = Math.max.apply(null, prev);
      sessionRecord = dmg > prevRecord;
    }
  }
  // CR08: lastBattle spoza results tez lamie/robi serie.
  if (!member && !idInResults)
    tilt = tiltState(results.concat([{ win: lb.win, damage: lb.damage, id: lb.id }]));
  const kind = tilt.active ? 'tilt' : sessionRecord ? 'record' : 'battle';
  return { kind, tilt, sessionRecord, prevRecord, battleId: lb.id != null ? lb.id : null };
}

// ---------- Авто-компакт при игре (пункт 8) ----------
// Чистая машина состояний. Размер пользователя в настройках НЕ трогаем:
// компакт — runtime-эффективный размер, пока игра запущена.
// Ручная смена размера во время игры (manualSize) ставит override до
// следующего запуска игры: авто-компакт больше не перебивает, а при
// выходе из игры размер не «восстанавливается» поверх ручного выбора.
function createAutoCompact() {
  return { gameRunning: false, active: false, override: false, prevSize: null };
}
// FZ07-230: null/frozen state — работаем с копией, не throw и не
// тихий no-op (возвращённое состояние несёт результат).
function ensureAutoCompactState(state) {
  // JQ05-230: non-writable/accessor поле (как reliability IS08/09) —
  // запись в него молча терялась; работаем с клоном-снимком.
  let extensible = false;
  try {
    extensible = !!state && typeof state === 'object' && Object.isExtensible(state);
  } catch {
    extensible = false; // JT-230: бросающий isExtensible — клонируем
  }
  const needsClone =
    state &&
    typeof state === 'object' &&
    (!extensible ||
      ['gameRunning', 'active', 'override', 'prevSize'].some((k) => {
        try {
          const d = Object.getOwnPropertyDescriptor(state, k);
          return d && (d.writable === false || d.get !== undefined || d.set !== undefined);
        } catch (_e) {
          return true;
        }
      }));
  if (state && typeof state === 'object' && !needsClone) return state;
  // HF07-230: снимок без бросающих геттеров (Object.assign их дёргал).
  const out = createAutoCompact();
  if (state && typeof state === 'object')
    for (const k of Object.keys(out)) {
      const v = safeGet(state, k);
      if (v !== undefined) out[k] = v;
    }
  return out;
}
function autoCompactOnLaunch(stateIn, opts) {
  const o = { enabled: safeGet(opts, 'enabled'), userSize: safeGet(opts, 'userSize') }; // HF07a
  const state = ensureAutoCompactState(stateIn);
  state.gameRunning = true;
  state.override = false;
  state.active = false;
  state.prevSize = null;
  if (o.enabled === true && WIDGET_SIZES.includes(o.userSize) && o.userSize !== 'compact') {
    state.active = true;
    state.prevSize = o.userSize;
  }
  return state;
}
function autoCompactOnExit(stateIn) {
  const state = ensureAutoCompactState(stateIn);
  state.gameRunning = false;
  state.active = false;
  state.override = false;
  state.prevSize = null;
  return state;
}
// Пользователь сам сменил размер. Во время игры при включённом
// авто-компакте — уважаем до следующего запуска игры.
function autoCompactManualSize(stateIn, opts) {
  const state = ensureAutoCompactState(stateIn);
  const o = { enabled: safeGet(opts, 'enabled') }; // HF07-230
  if (state.gameRunning && o.enabled === true) {
    state.override = true;
    state.active = false;
  }
  return state;
}
// Переключатель авто-компакта: выключили во время игры — сразу вернуть
// обычный размер; включили во время игры — применить компакт сейчас
// (это явное действие пользователя, override снимается).
function autoCompactSetEnabled(stateIn, enabled, userSize) {
  const state = ensureAutoCompactState(stateIn);
  if (enabled !== true) {
    state.active = false;
    return state;
  }
  if (state.gameRunning && WIDGET_SIZES.includes(userSize) && userSize !== 'compact') {
    state.override = false;
    state.active = true;
    state.prevSize = userSize;
  }
  return state;
}
function effectiveWidgetSize(state, userSize) {
  // DG04-230: active/override из синка строками — только настоящий
  // boolean true включает компакт, 'false' его не включает.
  // EH04-230: устаревший active без запущенной игры компакт не держит. // П28MK28-MK08
  if (
    safeGet(state, 'active') === true &&
    safeGet(state, 'override') !== true &&
    safeGet(state, 'gameRunning') === true
  )
    // HF07b
    return 'compact';
  // ПВИД229: мусорный размер не проходит насквозь в раскладку окна.
  return WIDGET_SIZES.includes(userSize) ? userSize : 'medium';
}

module.exports = {
  TILT_THRESHOLD,
  ADVICE_TTL_MS,
  ADVICE_GATEWAY_COOLDOWN_MS,
  ADVICE_MAX_CHARS,
  sessionResults,
  currentStreak,
  tiltState,
  adviceEvent,
  cleanTankName: ExternalP1.sanitizeUntrustedLabel, // JA17-230
  adviceFacts: Quality.adviceFacts,
  localAdvice: Quality.localAdvice,
  advicePrompt: Quality.advicePrompt,
  advicePromptText: Quality.advicePromptText,
  adviceRuleText: Quality.adviceRuleText,
  resolveTankContext: Quality.resolveTankContext,
  targetFor: Quality.targetFor,
  allowedNumbers: Quality.allowedNumbers,
  extractNumbers: Quality.extractNumbers,
  validateAdvice: Quality.validateAdvice,
  createAutoCompact,
  autoCompactOnLaunch,
  autoCompactOnExit,
  autoCompactManualSize,
  autoCompactSetEnabled,
  effectiveWidgetSize,
};
