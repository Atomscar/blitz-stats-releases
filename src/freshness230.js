// freshness230.js — свежесть данных и самовосстановление опроса (2.3.0,
// факт владельца на ПК 13 Dec 2026 15:07 CET: баннер «Данные устарели —
// данные от 14:56. Нажмите Обновить» при автообновлении раз в секунду,
// проверке 14:55:58 и данных сервера от 08:49:12).
//
// Класс дефекта, который чинит модуль:
// 1) Баннер считал возраст от lastGoodDataAt (последний успешный ЛОКАЛЬНЫЙ
//    опрос) с фиксированным порогом 10 минут и требовал ручного нажатия
//    даже при включённом автообновлении. Возраст СЕРВЕРНЫХ данных
//    (career.updatedAt, время обновления статистики на стороне WG) —
//    другая величина: сервер может отдавать старые данные при живом
//    опросе, и ручное нажатие это не лечит. Смешивать их нельзя.
// 2) Опрос мог умереть МОЛЧА: refreshStats рано возвращается
//    (trial-expired/no-account/already-fetching/no-key), а планировщик
//    результат тика не смотрел — ни ошибки на экране, ни повтора, только
//    через 10 минут баннер с требованием нажать вручную. Зависший
//    apiInFlight (промис не завершился) давал тот же вечный молчаливый
//    already-fetching на каждом тике.
// 3) Повторы после ошибки API ограничены планом (3 попытки), дальше —
//    только автотик; если автотик молча отказывает, восстановления нет.
//
// Правила модуля (честные подписи, AGENTS):
// - Опрос жив, сервер старый: тревоги нет, ручного нажатия не требуем;
//   статус честно называет время серверных данных и что ждём свежие.
// - Опрос упал/завис/отказывает: видимая ошибка с причиной, временем
//   последних хороших данных и временем следующей автоматической
//   попытки; автообновление восстанавливается само (retry/backoff),
//   кнопка «Обновить» — только запасная, не обязательная.
// - Ручное нажатие требуем текстом ТОЛЬКО в ручном режиме (интервал 0),
//   где автоматики нет по выбору пользователя.
// Чистый модуль без Electron: время инжектится, тестируется в node.

const MIN_INTERVAL_MS = 1000;
const MAX_INTERVAL_MS = 300000;
const STALE_FLOOR_MS = 90000; // пол порога: fetch-дедлайны WG до ~30 с
const STALE_CAP_MS = 600000; // потолок порога (интервал 5 мин)
const MANUAL_STALE_MS = 600000; // ручной режим: баннер после 10 минут
const SERVER_OLD_MS = 600000; // серверные данные старше 10 минут — «жду свежие»
const IN_FLIGHT_STUCK_MS = 90000; // опрос дольше — завис (дедлайны fetch меньше)
const RETRY_CAP_MS = 60000; // потолок backoff самовосстановления
const CLOCK_SKEW_MS = 60000; // будущее в пределах минуты — skew часов, не мусор
const PAUSE_LABEL_CAP_MS = 390000; /* DH1054D16-ZBI01 Retry-After 300 с + джиттер до +30% = законные 390 с; подпись не обещает попытку раньше таймера, далёкое будущее по-прежнему капится */

// DH0146D17-ZLU08: бросающий геттер снимка — отсутствующее поле,
// а не исключение наружу (класс ZKE03/LV02).
function safeGet230(o, key) {
  try {
    return o == null ? undefined : o[key];
  } catch {
    return undefined;
  }
}
function toMs(v) {
  // П28MD28-MG05: интервал — длительность, не дата: только число или
  // каноническая числовая строка, как планировщик auto-refresh;
  // '2026-01-01' не превращается Date.parse в автообновление.
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && /^[+]?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(v.trim())) {
    const n = Number(v.trim());
    return Number.isFinite(n) ? n : null; // DH0146D17-ZLU01 '1e999' — не Infinity-счётчик
  }
  return null;
}
// П28MD28-MG04: строковые флаги синка читаются по смыслу: 'true' —
// истина, 'false' — ложь; прочий мусор флагом не является.
function boolFlag(v) {
  return v === true || (typeof v === 'string' && v.trim().toLowerCase() === 'true');
}
// DH1404D16-ZDU06: причина отказа в UI — кап длины и без управляющих/
// bidi символов, как humanizeNetError (FQ14), а не сырой снимок.
function cleanCauseText(v) {
  if (typeof v !== 'string') return null;
  const cleaned = v
    .replace(
      // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие/bidi вырезаются намеренно
      /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  const points = [...cleaned];
  return points.length > 160 ? points.slice(0, 160).join('') + '…' : cleaned;
}
// П26DQ-SU03: метки времени нормализуют epoch-формы (секунды WG и
// строка epoch — тот же момент, что мс), интервал опроса — нет:
// длительность 5000 не превращается в секунды. Несуществующий день
// в ISO-строке не переносится движком в другой месяц (SU02 класс).
function toEpochMs(v) {
  // DH0146D17-ZLU02/ZLU10: отрицательные секунды симметричны
  // положительным, а момент за диапазоном Date (±8.64e15) — не момент:
  // иначе баннер печатает NaN, а возраст — Infinity.
  const norm = (n) => {
    if (!Number.isFinite(n)) return null;
    const ms = n !== 0 && Math.abs(n) < 1e11 ? n * 1000 : n;
    return Math.abs(ms) <= 8.64e15 ? ms : null;
  };
  if (typeof v === 'number' && Number.isFinite(v)) return norm(v);
  if (typeof v === 'string' && v.trim() !== '') {
    const s = v.trim();
    if (/^-?\d+(?:\.\d+)?$/.test(s)) return norm(Number(s));
    // П29RT29DH-RT05: только строгая ISO-дата; '01.02.2026' не читается
    // движком наоборот как 2 января.
    const m =
      /^(\d{4})-(\d{2})-(\d{2})(?:[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?\s*([Zz]|[+-]\d{2}:?\d{2})?)?$/.exec(
        s,
      );
    if (!m) return null;
    const probe = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    if (
      probe.getUTCFullYear() !== +m[1] ||
      probe.getUTCMonth() !== +m[2] - 1 ||
      probe.getUTCDate() !== +m[3]
    )
      return null;
    if (m[4] != null && (+m[4] > 23 || +m[5] > 59 || (m[6] != null && +m[6] > 59))) return null;
    // Время без зоны — не момент (пояс выдумывать нельзя), как
    // строгий класс LB; дата без времени — день, не UTC-полночь.
    if (m[4] == null) return null; /* DH1054D16-ZBI04 */
    if (!m[7]) return null;
    if (m[7] && m[7] !== 'Z' && m[7] !== 'z') {
      // DH0146D17-ZLU09 нижний регистр t/z — легальная ISO
      const oh = +m[7].slice(1, 3);
      const om = +m[7].slice(-2);
      if (om > 59 || oh * 60 + om > (m[7][0] === '+' ? 840 : 720)) return null;
    }
    const p = Date.parse(
      s
        .replace(/\s+([Zz]|[+-]\d{2}:?\d{2})$/, '$1')
        .replace(/[Tt ](?=\d{2}:)/, 'T')
        .replace(/z$/, 'Z'),
    ); // ПDH0214D16-TM02 + DH0146D17-ZLU09
    return Number.isFinite(p) ? p : null;
  }
  return null;
}

function effectiveIntervalMs(intervalMs) {
  const iv = toMs(intervalMs);
  if (iv === null || iv <= 0) return 0;
  return Math.round(Math.min(MAX_INTERVAL_MS, Math.max(MIN_INTERVAL_MS, iv)));
}

// Порог, после которого молчание опроса — уже не «ещё не успел», а
// поломка: относительно интервала, а не фиксированные 10 минут при
// интервале в секунду (владелец 11 минут не знал, что опрос мёртв).
function staleThresholdMs(intervalMs) {
  const iv = effectiveIntervalMs(intervalMs);
  if (iv <= 0) return MANUAL_STALE_MS;
  return Math.min(STALE_CAP_MS, Math.max(STALE_FLOOR_MS, 3 * iv + 30000));
}

function clock(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return p(d.getHours()) + ':' + p(d.getMinutes());
}

// ПDH0846-BZ04: данные не сегодняшнего дня подписаны с датой.
function clockWithDate(ms, now) {
  const d = new Date(ms);
  const n = new Date(now);
  if (
    d.getFullYear() === n.getFullYear() &&
    d.getMonth() === n.getMonth() &&
    d.getDate() === n.getDate()
  )
    return clock(ms);
  const p = (x) => String(x).padStart(2, '0');
  // CO-04-230: другой год называется прямо, не только день.месяц.
  const year = d.getFullYear() !== n.getFullYear() ? '.' + d.getFullYear() : '';
  return p(d.getDate()) + '.' + p(d.getMonth() + 1) + year + ' ' + clock(ms);
}
function clockSec(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return clock(ms) + ':' + p(d.getSeconds());
}
// ID07-230: пауза через полночь подписана с датой, как повтор CO-05.
function clockSecWithDate(ms, now) {
  const d = new Date(ms);
  const n = new Date(now);
  if (
    d.getFullYear() === n.getFullYear() &&
    d.getMonth() === n.getMonth() &&
    d.getDate() === n.getDate()
  )
    return clockSec(ms);
  return clockWithDate(ms, now) + ':' + String(d.getSeconds()).padStart(2, '0');
}

function intervalLabelRu(iv) {
  // П27FN-WF02: мусор/NaN/Infinity — «вручную», не «каждые NaN мин»;
  // под-секундный интервал — мс, не «каждые 0 с»; сутки и часы не
  // печатаются тысячами минут.
  if (typeof iv !== 'number' || !Number.isFinite(iv) || iv <= 0) return 'вручную';
  if (iv < 1) return 'каждые меньше 1 мс';
  if (iv < 1000)
    // ПDH1659D15-NF02: 999,6 мс округляется в секунду с промоцией единицы,
    // не «каждые 1000 мс».
    return Math.round(iv) >= 1000
      ? 'каждую секунду'
      : Math.round(iv) === 1
        ? 'каждую миллисекунду'
        : 'каждые ' + Math.round(iv) + ' мс'; // П28JR-KC06
  // П27HE-YE09: округление десятых не переходит границу единицы:
  // 86399999 мс (меньше суток) — «23,9 ч», не «24 ч»; подпись не
  // заявляет достигнутую единицу, которой интервал не достиг.
  const fmtTenths = (x) => String(x).replace('.', ',').replace(/,0$/, '');
  if (iv >= 86400000) {
    // DH0146D17-ZLU05: подпись капится — астрономический интервал не
    // печатается сотнями цифр дней.
    if (iv > 3660 * 86400000) return 'реже чем раз в 10 лет';
    let days = Math.round((iv / 86400000) * 10) / 10;
    if (Number.isInteger(days) && days * 86400000 > iv)
      days = Math.floor((iv / 86400000) * 10) / 10;
    // П28OQ28-OQ01: «каждый день» только при ровно сутках; 1,04 суток — «1,0 дн.».
    return iv === 86400000
      ? 'каждый день'
      : 'каждые ' +
          days.toLocaleString('ru-RU', {
            minimumFractionDigits: days === 1 ? 1 : 0,
            maximumFractionDigits: 1,
          }) +
          ' дн.'; // П28JR-KC06 группировка тысяч
  }
  if (iv >= 3600000) {
    /* DH2159D16-ZJJ04 порог часа как шапка refreshIntervalLabelRu: 60–89 мин — часы в обоих местах */
    // DH0146D17-ZLU04: ровно час — «каждый час»; чуть больше часа —
    // «1,0 ч», а не грамматически битое «каждые 1 ч».
    if (iv === 3600000) return 'каждый час';
    let hrs = Math.round((iv / 3600000) * 10) / 10;
    if (hrs >= 24 || (Number.isInteger(hrs) && hrs * 3600000 > iv))
      hrs = Math.floor((iv / 3600000) * 10) / 10;
    return 'каждые ' + (hrs === 1 ? '1,0' : fmtTenths(hrs)) + ' ч';
  }
  if (iv === 1000) return 'каждую секунду';
  if (iv === 60000) return 'каждую минуту';
  // IJ01-230 (остаток П23R-AZ07): подпись свежести — та же арифметика,
  // что в шапке refreshIntervalLabelRu: десятые, 59999 — минута, не
  // «60 с», 90000 — «1,5 мин», не «2 мин», 1500 — «1,5 с», не «2 с».
  const tenths = (x) =>
    String(Math.round(x * 10) / 10)
      .replace('.', ',')
      .replace(/,0$/, '');
  if (iv < 59500) return 'каждые ' + tenths(iv / 1000) + ' с';
  // П24BM-NN02: «каждую минуту» — только около 60 с; 75 с — 1,3 мин,
  // 89,999 с — 1,5 мин (та же арифметика десятых, что в рендерере).
  if (iv < 60500) return 'каждую минуту';
  // П26EA-TU07: округление десятых не врёт целыми минутами и не
  // ломает грамматику: 60500 — «каждые 60,5 с», 119999 — «каждые
  // 120 с» (не «1 мин»/«2 мин» при фактических 60,5 и почти 120 с).
  const minTenths = Math.round((iv / 60000) * 10) / 10;
  // П27HE-YE09: 3599999 мс — «59,9 мин», не «3600 с»: секунды не
  // заявляют час, минуты не округляются до недостигнутых 60.
  if (minTenths >= 60 && iv < 3600000)
    return 'каждые ' + tenths(Math.floor((iv / 60000) * 10) / 10) + ' мин';
  // ПDH1659D15-NF01: целая десятая минуты на масштабе от 10 минут не
  // уходит в тысячи секунд (3600001 — «60 мин», не «3600 с»; 5399999 —
  // «90 мин», не «5400 с»); секунды остаются только на малом масштабе,
  // где они честнее целых минут (60500 — «60,5 с», 119999 — «120 с»).
  if (Number.isInteger(minTenths) && iv !== minTenths * 60000 && iv < 600000)
    return 'каждые ' + tenths(iv / 1000) + ' с';
  // DH0146D17-ZLU04 sweep: округление не заявляет целые минуты,
  // которых интервал ещё не достиг (899999 — «14,9 мин», не «15 мин»).
  if (Number.isInteger(minTenths) && minTenths * 60000 > iv)
    return 'каждые ' + tenths(Math.floor((iv / 60000) * 10) / 10) + ' мин';
  return 'каждые ' + tenths(iv / 60000) + ' мин';
}

// Backoff самовосстановления после исчерпания короткого плана повторов:
// автообновление не сдаётся навсегда, но и не долбит API каждую секунду
// при мёртвой сети. attempt — номер попытки самовосстановления (1..).
function recoveryDelayMs(attempt, intervalMs) {
  const attemptNum = toMs(attempt); // DH1404D16-ZDU05 строковая попытка синка — то же число
  const a = attemptNum !== null && attemptNum > 0 ? Math.floor(attemptNum) : 1;
  const iv = effectiveIntervalMs(intervalMs);
  const base = Math.max(iv, 5000);
  return Math.min(RETRY_CAP_MS, base * 2 ** Math.min(a - 1, 4));
}

// Что делать с результатом одного автотика refreshStats. Раньше main
// результат выбрасывал: молчаливые early-return не записывались и не
// повторялись. Возвращает действие: записать видимый отказ опроса
// (record), запланировать повтор (retryDelayMs), сбросить отказ (clear).
// ctx: { now, intervalMs, inFlightSince, failureCount }.
function pollTickAction(result, ctx) {
  const c = ctx && typeof ctx === 'object' ? ctx : {};
  const now = toEpochMs(safeGet230(c, 'now')) ?? Date.now(); // П26DQ-SU03 + DH0146D17-ZLU08
  const iv = effectiveIntervalMs(safeGet230(c, 'intervalMs'));
  const failCountNum = toMs(safeGet230(c, 'failureCount')); // DH1404D16-ZDU05 строковый счёт отказов синка не сбрасывает backoff
  const failCount = failCountNum !== null && failCountNum > 0 ? Math.floor(failCountNum) : 0;
  if (!result || typeof result !== 'object') {
    return {
      record: {
        reason: 'no-result',
        messageRu: 'обновление не вернуло результат',
        at: now,
        count: failCount + 1,
      },
      retryDelayMs: iv > 0 ? recoveryDelayMs(failCount + 1, iv) : null,
      clear: false,
    };
  }
  const reasonRaw230 = safeGet230(result, 'reason'); // DH0146D17-ZLU08
  // DH0146D17-ZLU03 sweep: числовой код причины — та же причина,
  // а не молчаливое unknown.
  const reason =
    typeof reasonRaw230 === 'string'
      ? reasonRaw230
      : typeof reasonRaw230 === 'number' && Number.isFinite(reasonRaw230)
        ? String(reasonRaw230)
        : 'unknown';
  // П23AW-EB03: устаревший успех не гасит отказ нового опроса/аккаунта.
  if (boolFlag(safeGet230(result, 'stale')))
    /* П28MD28-MG04 */ return { record: null, retryDelayMs: null, clear: false };
  if (boolFlag(safeGet230(result, 'ok'))) return { record: null, retryDelayMs: null, clear: true }; // П28MD28-MG04 ok:'false' отказ не гасит
  // Нормальные, не поломка: троттлинг расписания.
  if (reason === 'throttled') {
    return { record: null, retryDelayMs: null, clear: false };
  }
  // Ошибка API уже записана recordApiError и повтор запланирован планом
  // повторов; дублировать запись нельзя. Но после исчерпания плана
  // самовосстановление продолжает main по recoveryDelayMs (см. баннер).
  if (reason === 'api-error') return { record: null, retryDelayMs: null, clear: false };
  if (reason === 'already-fetching') {
    const since = toEpochMs(safeGet230(c, 'inFlightSince')); // П26DQ-SU03
    const stuck =
      since !== null && (now - since > IN_FLIGHT_STUCK_MS || since > now + CLOCK_SKEW_MS);
    if (!stuck) return { record: null, retryDelayMs: null, clear: false };
    return {
      record: {
        reason: 'stuck',
        messageRu: 'предыдущее обновление зависло и было сброшено',
        at: now,
        count: failCount + 1,
      },
      retryDelayMs: iv > 0 ? recoveryDelayMs(failCount + 1, iv) : null,
      clear: false,
      resetInFlight: true,
    };
  }
  const known = {
    'trial-expired': 'пробный период недоступен или закончился — живое обновление выключено',
    'no-account': 'аккаунт не выбран',
    'no-key': 'не введён ключ Wargaming API',
  };
  /* DH2326D16-ZKK01/ZKK02 причина из прототипа Object — не текст, а
     сырая причина капится/чистится как message (остаток ZDU06). */
  const reasonClean = cleanCauseText(reason) || 'unknown';
  const messageRu =
    (Object.hasOwn(known, reason) ? known[reason] : null) ||
    cleanCauseText(safeGet230(result, 'message')) || // DH1404D16-ZDU06 + DH0146D17-ZLU08
    'обновление не выполнилось (' + reasonClean + ')';
  // trial/no-account/no-key повтор по таймеру не лечит — лечит действие
  // пользователя в настройках; автотик сам перепроверит на следующем
  // цикле, поэтому retryDelayMs нет, но отказ ВИДИМ, а не молчалив.
  const userFixable = reason === 'trial-expired' || reason === 'no-account' || reason === 'no-key';
  return {
    record: {
      reason: reasonClean,
      messageRu: messageRu,
      at: now,
      count: failCount + 1,
    } /* DH2326D16-ZKK02 */,
    retryDelayMs: !userFixable && iv > 0 ? recoveryDelayMs(failCount + 1, iv) : null,
    clear: false,
  };
}

// Вид свежести для UI. input: { now, lastGoodDataAt, lastFetchAt,
// serverUpdatedAt, refreshIntervalMs, offline, lastError, refreshRetryAt,
// refreshRetryAttempt, pollFailure, autoPausedUntil }.
// kind: ok | server-waiting | updating | poll-error | offline | manual-stale
// bannerText — null, когда баннер не нужен (опрос жив). statusText —
// честная строка для шапки («проверено/данные сервера») всегда, когда
// есть что назвать. needsManual — только ручной режим.
function freshnessView(input) {
  const s = input && typeof input === 'object' ? input : {};
  const now = toEpochMs(safeGet230(s, 'now')) ?? Date.now(); // П26DQ-SU03
  const iv = effectiveIntervalMs(safeGet230(s, 'refreshIntervalMs'));
  const auto = iv > 0;
  const goodRaw = toEpochMs(safeGet230(s, 'lastGoodDataAt')); // П26DQ-SU03
  const good = goodRaw !== null && goodRaw > 0 && goodRaw <= now + CLOCK_SKEW_MS ? goodRaw : null;
  const serverRaw = toEpochMs(safeGet230(s, 'serverUpdatedAt')); // П26DQ-SU03
  const server =
    serverRaw !== null && serverRaw > 0 && serverRaw <= now + CLOCK_SKEW_MS ? serverRaw : null;
  const pollAgeMs = good === null ? null : Math.max(0, now - good);
  const serverAgeMs = server === null ? null : Math.max(0, now - server);
  const threshold = staleThresholdMs(iv);
  const pollStale = pollAgeMs !== null && pollAgeMs > threshold;
  const retryAt = toEpochMs(safeGet230(s, 'refreshRetryAt')); // П26DQ-SU03
  // П27FZ-WL04: причина отказа — только непустая строка; объект или
  // пробелы из повреждённого снимка не печатаются в баннер как есть.
  const cleanCause230 = cleanCauseText; // DH1404D16-ZDU06 кап и контроль, не только trim
  const failureRaw230 =
    safeGet230(s, 'pollFailure') && typeof safeGet230(s, 'pollFailure') === 'object'
      ? safeGet230(s, 'pollFailure')
      : null;
  const lastErrorRaw230 =
    safeGet230(s, 'lastError') && typeof safeGet230(s, 'lastError') === 'object'
      ? safeGet230(s, 'lastError')
      : null;
  const failureCause230 = failureRaw230
    ? cleanCause230(safeGet230(failureRaw230, 'messageRu'))
    : null;
  const lastErrorCause230 = lastErrorRaw230
    ? cleanCause230(safeGet230(lastErrorRaw230, 'messageRu')) ||
      cleanCause230(safeGet230(lastErrorRaw230, 'message'))
    : null;
  // ПDH1546D16-ZEZ04: пустой объект ошибки из повреждённого снимка без
  // причины и кода/вида — не ошибка: баннер «Обновляю…» без причины
  // при свежих данных не показывается.
  // DH0146D17-ZLU03: числовой code/reason/kind — та же ошибка, что
  // строковая; вид не молчит ok при {code: 500}.
  const errorField230 = (o, key) => {
    const v = safeGet230(o, key);
    return (typeof v === 'string' && v.trim() !== '') ||
      (typeof v === 'number' && Number.isFinite(v))
      ? String(v).trim()
      : null;
  };
  const hasErrorInfo230 = (o, cause) =>
    !!o &&
    (!!cause ||
      !!errorField230(o, 'kind') ||
      !!errorField230(o, 'reason') ||
      !!errorField230(o, 'code'));
  const errorCodePart230 = (o) => {
    const code = o ? errorField230(o, 'code') || errorField230(o, 'reason') : null;
    return code && /^\d+$/.test(code) ? ' (код ' + code + ')' : '';
  };
  const failure = hasErrorInfo230(failureRaw230, failureCause230) ? failureRaw230 : null;
  const lastError = hasErrorInfo230(lastErrorRaw230, lastErrorCause230) ? lastErrorRaw230 : null;
  const dateOnlyLabel = (v) => {
    if (typeof v !== 'string') return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
    if (!m) return null;
    const probe = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    if (
      probe.getUTCFullYear() !== +m[1] ||
      probe.getUTCMonth() !== +m[2] - 1 ||
      probe.getUTCDate() !== +m[3]
    )
      return null;
    const nd = new Date(now);
    const year = +m[1] !== nd.getFullYear() ? '.' + m[1] : '';
    return { day: v.trim(), label: m[3] + '.' + m[2] + year };
  }; /* DH1054D16-ZBI04 дата-день названа днём без выдуманного времени и сдвига поясом */
  const goodDay = good === null ? dateOnlyLabel(safeGet230(s, 'lastGoodDataAt')) : null;
  const serverDay = server === null ? dateOnlyLabel(safeGet230(s, 'serverUpdatedAt')) : null;
  const localDay = (() => {
    const d = new Date(now);
    const q = (x) => String(x).padStart(2, '0');
    return d.getFullYear() + '-' + q(d.getMonth() + 1) + '-' + q(d.getDate());
  })();
  // DH0146D17-ZLU07: метка из будущего — данные существуют, баннер
  // clock-skew не утверждает обратное (как дневная форма).
  const dataPart =
    good !== null
      ? 'показаны данные от ' + clockWithDate(good, now)
      : goodRaw !== null && goodRaw > now + CLOCK_SKEW_MS
        ? 'показаны данные от ' + clockWithDate(goodRaw, now)
        : goodDay
          ? 'показаны данные за ' + goodDay.label
          : 'сохранённых данных пока нет';
  const serverPart =
    server !== null
      ? 'сервер отдаёт данные от ' + clockWithDate(server, now)
      : serverDay
        ? 'сервер отдаёт данные за ' + serverDay.label
        : null;
  const base = {
    pollAgeMs: pollAgeMs,
    serverAgeMs: serverAgeMs,
    thresholdMs: threshold,
    auto: auto,
    needsManual: false,
  };

  // GI05-230: метка из будущего дальше skew — clock-skew в обоих режимах,
  // не «данных нет» (ветка ниже по good===null была недостижима).
  // П25DH-RT06: серверная метка из будущего названа так же честно,
  // как локальная, а не молча ok с пустой подписью.
  if (
    ((serverRaw !== null && serverRaw > now + CLOCK_SKEW_MS) ||
      (serverDay && serverDay.day > localDay)) &&
    !(goodRaw !== null && goodRaw > now + CLOCK_SKEW_MS) &&
    !(goodDay && goodDay.day > localDay)
  ) {
    /* DH1054D16-ZBI04 будущий день — тот же clock-skew, не факт */
    return {
      ...base,
      kind: 'clock-skew',
      needsManual: !auto,
      bannerText:
        'Метка данных сервера из будущего — проверьте дату и время (часы) на компьютере; ' +
        dataPart +
        '.',
      statusText: 'метка данных сервера из будущего — проверьте часы',
    };
  }
  if ((goodRaw !== null && goodRaw > now + CLOCK_SKEW_MS) || (goodDay && goodDay.day > localDay)) {
    /* DH1054D16-ZBI04 */
    return {
      ...base,
      kind: 'clock-skew',
      needsManual: !auto,
      bannerText:
        'Метка данных из будущего — проверьте дату и время (часы) на компьютере; ' + dataPart + '.',
      statusText: 'метка данных из будущего — проверьте часы',
    };
  }
  if (!auto) {
    // ПDH0846-BZ07 (useful №1220: офлайн/сервер/таймаут — разные подписи
    // через messageRu): в ручном режиме офлайн/ошибка видны сразу.
    if (boolFlag(safeGet230(s, 'offline')) /* П28MD28-MG04 */ || lastError || failure) {
      const cause =
        failureCause230 ||
        lastErrorCause230 ||
        (failure || lastError
          ? 'обновление не выполнилось' + errorCodePart230(failure || lastError)
          : 'нет соединения');
      // П28OI28DH-OI04: «когда сеть вернётся» — только сетевой причине
      // (офлайн-флаг, kind network/timeout, текст про соединение);
      // ключ/аккаунт/пробный период сеть не лечит.
      const causeKind230 =
        (failure && errorField230(failure, 'reason')) ||
        (lastError && errorField230(lastError, 'kind')) ||
        '';
      const networkCause230 =
        boolFlag(safeGet230(s, 'offline')) ||
        causeKind230 === 'network' ||
        causeKind230 === 'timeout' ||
        /нет соединения|нет сети|сеть недоступна|не удалось подключиться|интернет/i.test(cause);
      return {
        ...base,
        kind: 'manual-offline',
        needsManual: true,
        bannerText:
          'Не удалось обновить данные: ' +
          cause +
          ' — ' +
          dataPart +
          (serverPart ? ', ' + serverPart : '') +
          (networkCause230
            ? '. Автообновление выключено — нажмите «Обновить», когда сеть вернётся.'
            : /ключ|аккаунт|пробный период|настройк/i.test(cause)
              ? '. Автообновление выключено — устраните причину выше и нажмите «Обновить».'
              : '. Автообновление выключено — нажмите «Обновить», чтобы повторить попытку.'),
        statusText: serverPart || cause,
      };
    }
    if (good === null && goodDay) {
      /* DH2326D16-ZKK05 дата-день хороших данных — данные есть, а не
         «данных нет»: прошлый день — manual-stale, сегодняшний — ok
         с честной датой без выдуманного времени. */
      if (goodDay.day < localDay)
        return {
          ...base,
          kind: 'manual-stale',
          needsManual: true,
          bannerText:
            'Автообновление выключено — ' +
            dataPart +
            (serverPart ? ', ' + serverPart : '') +
            '. Нажмите «Обновить», чтобы проверить свежие данные.',
          statusText: serverPart
            ? serverPart + ', автообновление выключено'
            : dataPart + ', автообновление выключено',
        };
      return { ...base, kind: 'ok', bannerText: null, statusText: serverPart || dataPart };
    }
    if (good === null) {
      // П23AW-EB02: данных никогда не было — не «ok», ручное обновление нужно.
      return {
        ...base,
        kind: 'no-data',
        needsManual: true,
        // П27FZ-WL03: частичные серверные данные названы и в ручном режиме.
        bannerText: serverPart
          ? 'Локальных данных пока нет, но есть частичные данные сервера: ' +
            serverPart +
            '. Автообновление выключено — нажмите «Обновить», чтобы загрузить статистику.'
          : 'Данных пока нет — автообновление выключено. Нажмите «Обновить», чтобы загрузить статистику.',
        statusText: serverPart
          ? serverPart + ', автообновление выключено'
          : 'данных пока нет, автообновление выключено',
      };
    }
    if (pollStale) {
      return {
        ...base,
        kind: 'manual-stale',
        needsManual: true,
        bannerText:
          'Автообновление выключено — ' +
          dataPart +
          (serverPart ? ', ' + serverPart : '') +
          '. Нажмите «Обновить», чтобы проверить свежие данные.',
        statusText: serverPart
          ? serverPart + ', автообновление выключено'
          : 'автообновление выключено',
      };
    }
    return {
      ...base,
      kind: 'ok',
      bannerText: null,
      statusText: serverPart || dataPart + ', автообновление выключено',
    }; // DH0146D17-ZLU11 статус называет время данных, не пустая строка
  }

  // CO-05-230: попытка не сегодня подписана датой, даже если до неё
  // меньше суток (завтра 07:00 не читается как сегодня).
  // П28OI28DH-OI05: показываемый момент паузы/повтора — не дальше
  // капа планировщика; сырая метка из далёкого будущего (откат часов)
  // в подписи не печатается.
  const retryAtShown =
    retryAt !== null && retryAt > now ? Math.min(retryAt, now + PAUSE_LABEL_CAP_MS) : retryAt;
  const retrySameDay =
    retryAtShown !== null &&
    new Date(retryAtShown).getFullYear() === new Date(now).getFullYear() &&
    new Date(retryAtShown).getMonth() === new Date(now).getMonth() &&
    new Date(retryAtShown).getDate() === new Date(now).getDate();
  // GI08-230: живая пауза лимита названа и в ветке ошибки, без обещания
  // попыток по интервалу, пока планировщик стоит.
  const pausedUntilRaw = toEpochMs(safeGet230(s, 'autoPausedUntil')); // П26DQ-SU03
  const paused = pausedUntilRaw !== null && pausedUntilRaw > now;
  const pausedUntil = paused
    ? Math.min(pausedUntilRaw, now + PAUSE_LABEL_CAP_MS) // П28OI28DH-OI05
    : pausedUntilRaw;
  // П29RR29-RR05: retryAt давно в прошлом — таймер повтора умер, живых
  // попыток не обещаем и честно зовём нажать «Обновить».
  const retryOverdueRR = !paused && retryAt !== null && retryAt <= now - Math.max(2 * iv, 30000);
  const retryPart = paused
    ? 'автообновление на паузе до ' + clockSecWithDate(pausedUntil, now) + ' (лимит Wargaming API)'
    : retryOverdueRR
      ? 'запланированная повторная попытка просрочена'
      : retryAtShown !== null && retryAtShown > now
        ? 'повторная попытка ' +
          (retrySameDay ? 'в ' : clockWithDate(retryAtShown, now).split(' ')[0] + ' в ') +
          clockSec(retryAtShown)
        : 'автообновление продолжает попытки ' + intervalLabelRu(iv);
  const noPressPart = retryOverdueRR
    ? 'нажмите «Обновить», чтобы повторить попытку'
    : 'нажимать ничего не нужно, кнопка «Обновить» — запасная';

  if (boolFlag(safeGet230(s, 'offline')) /* П28MD28-MG04 */ || lastError || failure || pollStale) {
    const cause =
      failureCause230 ||
      lastErrorCause230 ||
      (failure || lastError
        ? 'обновление не выполнилось' + errorCodePart230(failure || lastError)
        : boolFlag(safeGet230(s, 'offline')) /* П28MD28-MG04 */
          ? 'нет соединения с сервером статистики'
          : 'опрос не отвечал дольше обычного');
    // Опрос только что упал, а хорошие данные ещё свежие: честный
    // «обновляю…», а не тревога «устарели».
    const kind =
      pollStale || boolFlag(safeGet230(s, 'offline')) /* П28MD28-MG04 */
        ? 'poll-error'
        : 'updating';
    return {
      ...base,
      kind: kind,
      bannerText:
        (kind === 'updating' ? 'Обновляю… ' : 'Не удалось обновить данные: ') +
        cause +
        ' — ' +
        dataPart +
        (serverPart ? ', ' + serverPart : '') +
        '; ' +
        retryPart +
        ', ' +
        noPressPart +
        '.',
      statusText: (serverPart ? serverPart + '; ' : '') + retryPart,
    };
  }

  if (paused && (good === null || pollStale)) {
    // П23AW-EB02: пауза после лимита WG видна в подписи свежести.
    return {
      ...base,
      kind: 'paused',
      bannerText:
        'Автообновление на паузе до ' +
        clockSecWithDate(pausedUntil, now) +
        ' (лимит Wargaming API) — ' +
        dataPart +
        (serverPart ? ', ' + serverPart : '') +
        '; ' +
        noPressPart +
        '.',
      statusText: 'автообновление на паузе до ' + clockSecWithDate(pausedUntil, now),
    };
  }
  if (good === null && goodDay) {
    /* DH2326D16-ZKK05 авторежим: вчерашний день данных — не первая
       загрузка; сегодняшний день — данные есть, время не выдумываем. */
    if (goodDay.day < localDay)
      return {
        ...base,
        kind: 'poll-error',
        bannerText:
          'Не удалось обновить данные: опрос не отвечал дольше обычного — ' +
          dataPart +
          (serverPart ? ', ' + serverPart : '') +
          '; ' +
          retryPart +
          ', ' +
          noPressPart +
          '.',
        statusText: (serverPart ? serverPart + '; ' : dataPart + '; ') + retryPart,
      };
    // DH0146D17-ZLU06: старый момент сервера при дне хороших данных —
    // то же server-waiting, что старый серверный день и моментная форма.
    if (
      (serverAgeMs !== null && serverAgeMs > SERVER_OLD_MS) ||
      (serverDay && serverDay.day < localDay)
    )
      return {
        ...base,
        kind: 'server-waiting',
        bannerText: null,
        statusText: serverPart + ', жду свежие — автообновление работает ' + intervalLabelRu(iv),
      }; /* DH2326D16-ZKK05 живая пауза названа веткой paused выше */
    return {
      ...base,
      kind: paused ? 'paused' : 'ok',
      bannerText: null,
      statusText: paused
        ? dataPart + '; автообновление на паузе до ' + clockSecWithDate(pausedUntil, now)
        : serverPart || dataPart,
    };
  }
  if (good === null) {
    // П23AW-EB02: данных никогда не было — честный вид, не «ok» молча.
    return {
      ...base,
      kind: 'no-data',
      // П27FZ-WL03: серверная метка есть — данные частичные, а не
      // «первая загрузка ещё не завершилась» без упоминания сервера.
      bannerText: serverPart
        ? 'Локальной метки хороших данных пока нет, но есть частичные данные сервера: ' +
          serverPart +
          '; автообновление работает ' +
          intervalLabelRu(iv) +
          ', ' +
          noPressPart +
          '.'
        : 'Данных пока нет — автообновление работает ' +
          intervalLabelRu(iv) +
          ', первая загрузка ещё не завершилась; ' +
          noPressPart +
          '.',
      statusText: paused
        ? 'данных пока нет, автообновление на паузе до ' + clockSecWithDate(pausedUntil, now)
        : serverPart
          ? serverPart + ', жду локальную метку хороших данных'
          : 'данных пока нет, жду первую загрузку',
    };
  }
  if (
    (serverAgeMs !== null && serverAgeMs > SERVER_OLD_MS) ||
    (serverDay && serverDay.day < localDay)
  ) {
    /* DH2326D16-ZKK05 серверный день в прошлом — ожидание свежих, как старый момент */
    // Опрос жив (проверка свежая), просто WG ещё не обновил статистику
    // аккаунта: ложной тревоги и требования нажать нет.
    return {
      ...base,
      kind: 'server-waiting',
      bannerText: null,
      // П25DH-RT07: пауза лимита названа и в ветке ожидания сервера,
      // обещание попыток по интервалу при живой паузе не печатается.
      statusText: paused
        ? serverPart +
          ', жду свежие — автообновление на паузе до ' +
          clockSecWithDate(pausedUntil, now) +
          ' (лимит Wargaming API)'
        : serverPart + ', жду свежие — автообновление работает ' + intervalLabelRu(iv),
    };
  }

  return {
    ...base,
    kind: paused ? 'paused' : 'ok',
    bannerText: null,
    statusText: paused
      ? (serverPart ? serverPart + '; ' : '') +
        'автообновление на паузе до ' +
        clockSecWithDate(pausedUntil, now)
      : serverPart || dataPart + ', автообновление работает ' + intervalLabelRu(iv), // DH0146D17-ZLU11
  };
}

module.exports = Object.freeze({
  effectiveIntervalMs,
  staleThresholdMs,
  recoveryDelayMs,
  pollTickAction,
  freshnessView,
  intervalLabelRu,
  IN_FLIGHT_STUCK_MS,
  SERVER_OLD_MS,
});
