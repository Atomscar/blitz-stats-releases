// ipc-validate-core230.js — спец-валидаторы дневных целей и пути скриншота
// скаута, вынесены из ipc-validate.js; API ipc-validate.js не меняется.
const { hasForbiddenChar, hasVisibleChar, validateNickname } = require('./settings-validate.js');
const { msgLabel, isObj, payloadBudgetError } = require('./ipc-payload-budget.js');

// ПAP-230: дневные цели — хотя бы одно поле явно ({} не затирает нулями).
// П23DG232: один строгий разбор на валидатор IPC и обработчик: хвост-мусор
// («10abc», «61,95abc», «1e3», «61%») отклоняется, не обрезается; бои целые
// с капом 100000, винрейт 0..100, null/пустое = очистка, «10 000»/«61,» — форма.
function goalNumStrict(v, max, integer) {
  if (v === null || (typeof v === 'string' && v.trim() === '')) return 0;
  const n =
    typeof v === 'number'
      ? v
      : typeof v === 'string' &&
          /^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[.,]\d*)?$/.test(v.trim())
        ? Number(
            v
              .trim()
              .replace(/[ \u00a0\u202f]/g, '')
              .replace(',', '.'),
          )
        : NaN;
  if (!Number.isFinite(n) || n < 0 || n > max || (integer && !Number.isInteger(n))) return null;
  return n === 0 ? 0 : n;
}
function dailyGoalsError(value) {
  if (!isObj(value)) return 'ожидался объект дневных целей';
  // KS21-230: снимок полей — бросающий getter/trap = ошибка валидации,
  // а не throw из валидатора.
  let snap;
  try {
    const budget = payloadBudgetError(value);
    if (budget) return budget;
    snap = {
      keys: Object.keys(value),
      hasBattles: Object.hasOwn(value, 'targetBattles'),
      hasWinrate: Object.hasOwn(value, 'targetWinrate'),
      targetBattles: value.targetBattles,
      targetWinrate: value.targetWinrate,
    };
  } catch {
    return 'дневные цели не читаются';
  }
  for (const k of snap.keys) {
    if (k !== 'targetBattles' && k !== 'targetWinrate')
      return 'лишнее поле дневных целей: ' + msgLabel(k);
  }
  const hasBattles = snap.hasBattles;
  const hasWinrate = snap.hasWinrate;
  if (!hasBattles && !hasWinrate) return 'дневные цели не заданы';
  if (hasBattles && goalNumStrict(snap.targetBattles, 100000, true) === null)
    return 'цель по боям вне диапазона 0..100000';
  if (hasWinrate && goalNumStrict(snap.targetWinrate, 100, false) === null)
    return 'цель по винрейту вне диапазона 0..100';
  return null;
}
// П23DG232: разбор для обработчика тем же каноном: отсутствующее поле
// сохраняет прежнее (битое не воскресает), ''/null очищает, хвост-мусор
// и сверх капа — null (честный отказ, прежние цели целы).
function parseDailyGoals(value, prev) {
  if (!isObj(value)) return null;
  let snap;
  try {
    snap = {
      keys: Object.keys(value),
      hasBattles: Object.hasOwn(value, 'targetBattles'),
      hasWinrate: Object.hasOwn(value, 'targetWinrate'),
      targetBattles: value.targetBattles,
      targetWinrate: value.targetWinrate,
    };
  } catch {
    return null;
  }
  if (snap.keys.some((k) => k !== 'targetBattles' && k !== 'targetWinrate')) return null;
  if (!snap.hasBattles && !snap.hasWinrate) return null;
  const prevGoals = prev && typeof prev === 'object' ? prev : {};
  const battles = snap.hasBattles
    ? goalNumStrict(snap.targetBattles, 100000, true)
    : (goalNumStrict(prevGoals.targetBattles, 100000, true) ?? 0);
  const winrate = snap.hasWinrate
    ? goalNumStrict(snap.targetWinrate, 100, false)
    : (goalNumStrict(prevGoals.targetWinrate, 100, false) ?? 0);
  if (battles === null || winrate === null) return null;
  return { targetBattles: battles, targetWinrate: winrate };
}
// AC2: путь скриншота скаута — только локальная картинка, не UNC-сеть
// и не произвольный файл (win.ini и т.п.); происхождение из пикера
// дополнительно проверяет main (scout-pick-image).
const SCOUT_RESERVED =
  // ZDP06: пробел/точка перед расширением ('CON .png') — то же устройство
  // Windows, что 'CON.png'; общий regex скаута и localPathError.
  /^(con|prn|aux|nul|conin\$|conout\$|clock\$|com[0-9¹²³]|lpt[0-9¹²³])(?:[ .]*\..*)?$/i; // IV05
function stripLongPathPrefix230(value) {
  /* DH1026D16-ZAT05 локальный long-path \\?\C:\… — та же форма, что
     dropPathKey и argv-пути уже принимают; \\?\UNC\… и \\.\… не срезаются
     и дальше отклоняются как UNC/устройство. */
  return typeof value === 'string' && /^\\\\\?\\[a-zA-Z]:[\\/]/.test(value)
    ? value.slice(4)
    : value;
}
function scoutPathError(valueIn) {
  const value = stripLongPathPrefix230(valueIn);
  if (typeof value !== 'string' || !value.trim()) return 'ожидался путь к скриншоту';
  if (value.length > 1024) return 'недопустимый путь к скриншоту';
  // IG08-230: control (tab/ESC/…)/bidi/zero-width, wildcard, env-раскрытие
  // %VAR% и краевые пробелы — не локальный путь из пикера.
  // KS22-230: env-формы $HOME/${HOME}/$env:, glob [] и скрытый
  // basename (.hidden.png) — не локальный скриншот из пикера.
  if (
    hasForbiddenChar(value) ||
    /[*?<>|"[\]]/.test(value) ||
    /%[^%]+%/.test(value) ||
    /\$\{|(^|[\\/])\$[A-Za-z_]/.test(value)
  )
    return 'недопустимый путь к скриншоту';
  const baseSeg = value.split(/[\\/]/).pop() || '';
  if (baseSeg.startsWith('.')) return 'недопустимый путь к скриншоту';
  if (value !== value.trim()) return 'недопустимый путь к скриншоту';
  const scoutSegs = value.split(/[\\/]/);
  for (let si = 0; si < scoutSegs.length; si++) {
    const seg = scoutSegs[si];
    // Windows молча срезает trailing dot/space сегмента и читает
    // CON/NUL/COM1 как устройства — такой сегмент не файл скриншота.
    // DH1426D16-ZEB11: пустой сегмент (двойной разделитель после
    // диска) и '.' — тот же отказ, что localPathError реплея/лицензии.
    if (
      (si > 0 && seg === '') ||
      seg === '.' ||
      seg.endsWith('.') ||
      seg.endsWith(' ') ||
      SCOUT_RESERVED.test(seg.normalize('NFKC')) /* DH1859D16-ZGZ03 */
    )
      return 'недопустимый путь к скриншоту';
  }
  // ПDO6-230: trim + нормализация разделителей — '/\\server\\share',
  // ' \\/\\/server' Windows читает как UNC, префиксная проверка сырого
  // значения их пропускала.
  const normalizedPath = value.trim().replace(/\\/g, '/');
  if (normalizedPath.startsWith('//')) return 'сетевые UNC-пути не принимаются';
  // ':' вне буквы диска — схема или NTFS ADS ('x:evil.png'), не локальный путь.
  if (normalizedPath.replace(/^[a-zA-Z]:/, '').includes(':'))
    return 'скриншот должен быть локальным путём, а не URL';
  // ПDK3-230 (DK07/DK08): только локальный путь — URL-схема (https://…,
  // file://…) и traversal-сегменты '..' отклоняются самим валидатором,
  // а не только provenance-проверкой main. Диск 'C:\\…' — не схема.
  const trimmed = value.trim();
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && !/^[a-zA-Z]:[\\/]/.test(trimmed))
    return 'скриншот должен быть локальным путём, а не URL';
  // ПLV4-230: только абсолютный путь с буквой диска, не cwd-зависимый.
  if (!/^[a-zA-Z]:[\\/]/.test(trimmed)) return 'скриншот должен быть абсолютным локальным путём';
  if (trimmed.includes('?')) return 'недопустимый путь к скриншоту';
  if (trimmed.split(/[\\/]/).some((seg) => seg === '..'))
    return 'путь к скриншоту не должен содержать ..';
  // JZ04-230: basename из одного расширения ('a/.png') — не файл.
  if (!/(^|[\\/])[^\\/]*[^.\\/\s][^\\/]*\.(png|jpe?g|webp)$/i.test(trimmed))
    return 'скриншот должен быть PNG/JPG/WebP';
  return null;
}

// П23CO-HT04: текст брошенного файла импорта статистики. Кап — тот же
// 32 МБ, что в обработчике; NUL — не JSON. Содержимое строго проверяет
// importStatsText, валидатор не парсит мегабайты повторно.
function importTextError(value) {
  if (typeof value !== 'string') return 'ожидался текст файла импорта';
  if (value.length > 32 * 1024 * 1024) return 'файл импорта больше 32 МБ';
  if (value.includes('\0')) return 'текст импорта содержит NUL';
  return null;
}
// П25CM-PS05/PS06: единый класс локального Windows-пути для лицензии
// и реплеев (скриншот скаута — тот же класс плюс расширение картинки):
// только абсолютный путь с буквой диска, без UNC/URL, traversal
// сегментов '..' и '.', устройств CON/NUL/COM1, ADS-двоеточий вне
// буквы диска, wildcard/env-раскрытия и краевых точек/пробелов
// сегмента (Windows их молча срезает и читает другой файл).
function localPathError(valueIn, label) {
  const value = stripLongPathPrefix230(valueIn); /* DH1026D16-ZAT05 */
  if (typeof value !== 'string' || !value.trim()) return 'ожидался ' + label;
  if (
    value.length > 4096 ||
    value !== value.trim() ||
    hasForbiddenChar(value) ||
    /[*?<>|"[\]]/.test(value) ||
    /%[^%]+%/.test(value) ||
    /\$\{|(^|[\\/])\$[A-Za-z_]/.test(value)
  )
    return 'недопустимый ' + label;
  const normalized = value.replace(/\\/g, '/');
  if (normalized.startsWith('//')) return 'сетевые UNC-пути не принимаются';
  if (!/^[a-zA-Z]:[\\/]/.test(value)) return label + ' должен быть абсолютным локальным путём';
  if (normalized.replace(/^[a-zA-Z]:/, '').includes(':'))
    return label + ' должен быть локальным путём, а не URL или ADS';
  if (/^[a-zA-Z]:[\\/]$/.test(value)) return null; // корень диска — легальная папка
  const body = value.replace(/[\\/]+$/, '');
  for (const seg of body.split(/[\\/]/).slice(1)) {
    if (
      !seg ||
      seg === '.' ||
      seg === '..' ||
      seg.endsWith('.') ||
      seg.endsWith(' ') ||
      SCOUT_RESERVED.test(seg.normalize('NFKC')) /* DH1859D16-ZGZ03 */
    )
      return 'недопустимый ' + label;
  }
  return null;
}
// П23CO-HT05: путь брошенного файла лицензии — только локальный
// .blitz-license с буквой диска, не URL и не UNC (как scoutPath).
function licensePathError(value) {
  // ПDH0826D16-ZH05 хвостовые [. ] имени лицензии Windows срезает, main
  // такой путь принимает — валидатор проверяет срезанную форму, остальные
  // сегменты и запреты localPathError не ослаблены.
  const trimmed = typeof value === 'string' ? value.replace(/[. ]+$/, '') : value;
  const err = localPathError(trimmed, 'путь к файлу лицензии');
  if (err) return err;
  if (!/[^\\/]+\.blitz-license$/i.test(trimmed)) return 'ожидался файл .blitz-license';
  return null;
}
// П25CM-PS06: путь реплея — абсолютный локальный файл или папка
// импорта, тот же класс, что лицензия и скриншот.
function replayPathError(value) {
  return localPathError(value, 'путь реплея');
}
// П23CO-HT06: один недавний чип — только {nickname, account_id, region}
// с типами рендерера; лишнее поле в store не едет.
function recentChipError(value) {
  if (!isObj(value)) return 'ожидался объект недавнего игрока';
  const budget = payloadBudgetError(value);
  if (budget) return budget;
  for (const k of Object.keys(value)) {
    if (!['nickname', 'account_id', 'region'].includes(k))
      return 'лишнее поле недавнего игрока: ' + msgLabel(k);
  }
  const nick = value.nickname;
  // DH1426D16-ZEB07: ник из одних пробелов — не идентичность чипа.
  if (
    nick !== undefined &&
    (typeof nick !== 'string' || nick.length > 64 || hasForbiddenChar(nick) || !nick.trim())
  )
    return 'ник недавнего игрока должен быть строкой до 64 символов';
  const id = value.account_id;
  // DH1426D16-ZEB07: account_id — положительное целое без ведущих
  // нулей, как id-каналы; 0 при нике идентичность не совпадает.
  if (
    id !== undefined &&
    !(Number.isSafeInteger(id) && id > 0) &&
    !(typeof id === 'string' && /^[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id)))
  )
    return 'account_id недавнего игрока должен быть положительным целым';
  if (value.region !== undefined && !['', 'eu', 'na', 'asia'].includes(value.region))
    return 'регион недавнего игрока вне списка';
  if (!(typeof nick === 'string' && nick.trim()) && !(Number(id) > 0))
    return 'недавний игрок не задан: нужен ник или account_id';
  return null;
}

// П23CO-HT08-класс: JSON-выборка реплеев — непустая строка до 4 МБ,
// как в обработчике export-replay-selection; парсит и чистит main.
function replaySelectionTextError(value) {
  if (typeof value !== 'string' || !value) return 'ожидался текст выборки реплеев';
  if (value.length > 4 * 1024 * 1024) return 'выборка реплеев больше 4 МБ';
  if (value.includes('\0')) return 'текст выборки реплеев содержит NUL';
  return null;
}

// П28MS28-MS04: pending боя попапа (open-session-tab) — один allowlist
// полей на валидатор IPC и sanitize в main. Раньше object? без списка:
// тост/виджет инжектили произвольные и вложенные поля в payload тоста.
// Список = реальные поля showBattleToast/очереди toast.html; вложенные
// объекты только vsAvg/streak/goal/a12Counters/medals со своими полями.
const TOAST_PENDING_BOOL = [
  'win',
  'loss',
  'record',
  'sessionRecord',
  'recordDamage',
  'masteryGained',
  'preliminary',
  'preliminaryUpdate',
  'test',
  'popupModel',
];
const TOAST_PENDING_NUM = [
  'battles',
  'damage',
  'totalDamage',
  'frags',
  'xp',
  'credits',
  'tankId',
  'tankTier',
  'mastery',
  'expDamage',
  'expFrags',
  'expXp',
  'sesWinrateBefore',
  'sesWinrateAfter',
  'sesAvgDamageBefore',
  'sesAvgDamageAfter',
  'durationMs',
  'pendingCount',
  'winStreak',
];
const TOAST_PENDING_STR = [
  'tank',
  'tankType',
  'tankImage',
  'advice',
  'freshnessLabel',
  'language',
  'preliminaryKey',
];
const TOAST_PENDING_NESTED = {
  vsAvg: ['damage', 'frags'],
  streak: ['win', 'n'],
  goal: ['kind', 'cur', 'target', 'pct', 'done'],
  a12Counters: ['damage', 'assisted', 'blocked', 'players'],
};
const TOAST_PENDING_FIELDS = Object.freeze([
  ...TOAST_PENDING_BOOL,
  ...TOAST_PENDING_NUM,
  ...TOAST_PENDING_STR,
  'battleId',
  'accountId',
  'medals',
  ...Object.keys(TOAST_PENDING_NESTED),
]);
// DH1426D16-ZEB06: диапазоны pending по смыслу поля, не только тип и
// потолок 1e9: счётчики целые >= 0, винрейт 0..100, уровень 1..11,
// длительность/очередь неотрицательны, пустые id и javascript-картинка
// в тост не проходят.
const TOAST_NUM_RANGES = {
  battles: [0, 1000000, true],
  damage: [0, 1000000, false],
  totalDamage: [0, 100000000, false],
  frags: [0, 7, true],
  xp: [0, 1000000, false],
  credits: [-1000000000, 1000000000, false],
  tankId: [0, 1000000000, true],
  tankTier: [1, 11, true],
  mastery: [0, 4, true],
  expDamage: [0, 30000, false],
  expFrags: [0, 7, false],
  expXp: [0, 1000000, false],
  sesWinrateBefore: [0, 100, false],
  sesWinrateAfter: [0, 100, false],
  sesAvgDamageBefore: [0, 30000, false],
  sesAvgDamageAfter: [0, 30000, false],
  durationMs: [0, 86400000, false],
  pendingCount: [0, 10000, true],
  winStreak: [0, 100000, true],
};
function toastScalarOk(k, v) {
  if (v === null) return true;
  if (TOAST_PENDING_BOOL.includes(k)) return typeof v === 'boolean';
  if (TOAST_PENDING_NUM.includes(k)) {
    const range = TOAST_NUM_RANGES[k];
    return (
      typeof v === 'number' &&
      Number.isFinite(v) &&
      (!range || (v >= range[0] && v <= range[1] && (!range[2] || Number.isInteger(v))))
    );
  }
  if (TOAST_PENDING_STR.includes(k)) {
    if (typeof v !== 'string' || v.length > 1024 || hasForbiddenChar(v)) return false;
    // Картинка танка — только https/data:image/относительный ассет.
    if (
      k === 'tankImage' &&
      v.trim() &&
      /^[a-z][a-z0-9+.-]*:/i.test(v.trim()) &&
      !/^(https:|data:image\/)/i.test(v.trim())
    )
      return false;
    return true;
  }
  if (k === 'battleId' || k === 'accountId')
    return (
      (Number.isSafeInteger(v) && v >= 0) ||
      (typeof v === 'string' && v.trim() !== '' && v.length <= 128 && !hasForbiddenChar(v))
    );
  return false;
}
// ZDP05: вложенные поля pending — свои типы/диапазоны, как верхние:
// vsAvg/a12Counters числа с потолком, streak.win/goal.done boolean,
// goal.kind строка, медали id/name/image/gained по типам производителя.
function toastNestedOk(k, nk, nv) {
  if (nv === null) return true;
  const numOk = typeof nv === 'number' && Number.isFinite(nv) && Math.abs(nv) <= 1e9;
  // DH1426D16-ZEB06: вложенные диапазоны — как верхние поля.
  if (k === 'vsAvg') return numOk && nv >= 0 && nv <= (nk === 'frags' ? 7 : 30000);
  if (k === 'a12Counters')
    return numOk && nv >= 0 && (nk !== 'players' || (Number.isInteger(nv) && nv <= 10000));
  if (k === 'streak')
    return nk === 'win'
      ? typeof nv === 'boolean'
      : numOk && Number.isInteger(nv) && nv >= 0 && nv <= 100000;
  if (k === 'goal')
    return nk === 'kind'
      ? typeof nv === 'string' && nv.length <= 128 && !hasForbiddenChar(nv)
      : nk === 'done'
        ? typeof nv === 'boolean'
        : nk === 'pct'
          ? numOk && nv >= 0 && nv <= 100
          : numOk && nv >= 0;
  return false;
}
function toastPendingError(value) {
  if (!isObj(value)) return 'ожидался объект pending боя';
  const budget = payloadBudgetError(value);
  if (budget) return budget;
  for (const k of Object.keys(value)) {
    if (!TOAST_PENDING_FIELDS.includes(k)) return 'лишнее поле pending боя: ' + msgLabel(k);
    const v = value[k];
    if (v === undefined) continue;
    if (Object.hasOwn(TOAST_PENDING_NESTED, k)) {
      if (v === null) continue;
      if (!isObj(v)) return 'поле pending боя ' + k + ' должно быть объектом';
      for (const nk of Object.keys(v)) {
        if (!TOAST_PENDING_NESTED[k].includes(nk))
          return 'лишнее поле pending боя: ' + k + '.' + msgLabel(nk);
        const nv = v[nk];
        if (nv === undefined) continue;
        if (!toastNestedOk(k, nk, nv)) return 'поле pending боя ' + k + '.' + nk + ' некорректно';
      }
    } else if (k === 'medals') {
      if (v === null) continue;
      if (!Array.isArray(v) || v.length > 64) return 'medals pending боя — массив до 64';
      for (const m of v) {
        if (!isObj(m)) return 'медаль pending боя должна быть объектом';
        for (const mk of Object.keys(m)) {
          if (!['id', 'name', 'image', 'gained'].includes(mk))
            return 'лишнее поле медали pending боя: ' + msgLabel(mk);
          const mv = m[mk];
          if (mv === undefined) continue;
          const ok =
            mv === null ||
            (mk === 'gained'
              ? typeof mv === 'boolean'
              : mk === 'id'
                ? (Number.isSafeInteger(mv) && mv >= 0) ||
                  (typeof mv === 'string' && mv.length <= 128 && !hasForbiddenChar(mv))
                : typeof mv === 'string' &&
                  mv.length <= 512 &&
                  !hasForbiddenChar(mv) &&
                  // DH1426D16-ZEB06: картинка медали — не javascript:/чужая схема
                  (mk !== 'image' ||
                    !/^[a-z][a-z0-9+.-]*:/i.test(mv.trim()) ||
                    /^(https:|data:image\/)/i.test(mv.trim())));
          if (!ok) return 'поле медали pending боя ' + mk + ' некорректно';
        }
      }
    } else if (!toastScalarOk(k, v)) {
      return 'поле pending боя ' + k + ' некорректно';
    }
  }
  return null;
}
// Тот же список в main: sanitize не копирует ничего вне allowlist,
// типы и вложенные поля — как в валидаторе (один источник правды).
function sanitizeToastPending(raw) {
  if (!isObj(raw) || toastPendingError(raw)) return null;
  const out = {};
  for (const k of TOAST_PENDING_FIELDS) {
    if (raw[k] === undefined) continue;
    const v = raw[k];
    out[k] = v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v;
  }
  return Object.keys(out).length ? out : null;
}

// badText/REGIONS/isPosId/watchlistError/recordBattleError: тело
// дословно из ipc-validate.js (ratchet: ipc-validate только вниз).
function badText(v, max) {
  const bad = typeof v !== 'string' || !v.trim() || v.length > max;
  return bad || hasForbiddenChar(v) || !hasVisibleChar(v.trim());
}
const REGIONS = Object.freeze(['eu', 'na', 'asia']); // CL4: ru/com не храним молча как EU; ПDO12-230 заморожен
function isPosId(v) {
  if (typeof v === 'number') return Number.isSafeInteger(v) && v > 0;
  return typeof v === 'string' && /^[1-9]\d{0,15}$/.test(v) && Number.isSafeInteger(Number(v));
}
// AC3: вотчлист — каждый элемент объект с положительным id, непустым
// ником и регионом из списка; [null]/отрицательный id/левый регион —
// отказ валидатора, а не исключение в обработчике.
function watchlistError(value) {
  if (!Array.isArray(value)) return 'ожидался массив вотчлиста';
  if (value.length > 10) return 'в вотчлисте максимум 10 игроков';
  const budget = payloadBudgetError(value);
  if (budget) return budget;
  const seenIds = new Set();
  for (const e of value) {
    if (!isObj(e)) return 'элемент вотчлиста должен быть объектом';
    // ПDK3-230 (DK10): только известные поля — лишнее (apiKey и т.п.)
    // не едет в store через вотчлист, как уже закрыто в saveGoal.
    for (const k of Object.keys(e)) {
      if (!['account_id', 'accountId', 'nickname', 'name', 'region'].includes(k))
        return 'лишнее поле вотчлиста: ' + msgLabel(k);
    }
    // ПEN1-230 (EN02): противоречивые alias — отказ.
    if (e.account_id != null && !isPosId(e.account_id))
      return 'account_id вотчлиста должен быть положительным целым';
    if (e.accountId != null && !isPosId(e.accountId))
      return 'account_id вотчлиста должен быть положительным целым';
    if (e.account_id != null && e.accountId != null && Number(e.account_id) !== Number(e.accountId))
      return 'противоречивые account_id/accountId в вотчлисте';
    if (!isPosId(e.account_id != null ? e.account_id : e.accountId))
      return 'account_id вотчлиста должен быть положительным целым';
    // П25CV-QQ02: идентичность вотчлиста — регион+id (AP5), как ядро
    // и web; запись без региона дублирует явный регион того же id (LF06).
    const idNum = String(Number(e.account_id != null ? e.account_id : e.accountId));
    const regKey =
      typeof e.region === 'string'
        ? e.region.trim().toLowerCase().replace(/^com$/, 'na')
        : ''; /* DH0744D16-WZ04 канон региона вотчлиста как обработчик */
    const idKey = regKey + ':' + idNum;
    if (
      seenIds.has(idKey) ||
      seenIds.has(':' + idNum) ||
      (regKey === '' && [...seenIds].some((k) => k.endsWith(':' + idNum)))
    )
      return 'дубликат account_id в вотчлисте';
    seenIds.add(idKey);
    if (e.nickname != null && e.name != null && e.nickname !== e.name)
      return 'противоречивые nickname/name в вотчлисте';
    const name = e.nickname != null ? e.nickname : e.name;
    // ПEN1-230 (EN01): ник как validateNickname (bidi/newline/zero-width).
    // JW12-230: ' nick ' не едет в store сырым — норма не выбрасывается.
    if (validateNickname(name) === null || validateNickname(name) !== name)
      return 'ник вотчлиста должен быть непустой строкой до 64 символов';
    if (
      e.region != null &&
      !(typeof e.region === 'string' && (e.region.trim() === '' || REGIONS.includes(regKey)))
    )
      return 'неизвестный регион вотчлиста'; /* DH0744D16-WZ04 EU/com как обработчик */
  }
  return null;
}
// AC4: ручной бой — урон в человеческих границах (потолок с запасом
// выше рекордов Blitz), win только boolean, танк короткой строкой.
function recordBattleError(value) {
  if (!isObj(value)) return 'ожидался объект боя';
  const budget = payloadBudgetError(value);
  if (budget) return budget;
  // CL6d: только известные поля; frags/xp в человеческих границах.
  for (const k of Object.keys(value)) {
    if (!['win', 'damage', 'tank', 'recordId', 'frags', 'xp'].includes(k))
      return 'лишнее поле боя: ' + msgLabel(k);
  }
  if (
    value.frags != null &&
    !(Number.isInteger(value.frags) && value.frags >= 0 && value.frags <= 7)
  )
    return 'frags боя вне диапазона 0..7';
  if (value.xp != null && !(Number.isInteger(value.xp) && value.xp >= 0 && value.xp <= 100000))
    return 'xp боя вне диапазона 0..100000';
  // ПAP-230: {} не записывает ложное поражение — исход боя обязателен.
  if (typeof value.win !== 'boolean') return 'win должен быть boolean';
  // Урон — целое (числом или цифровой строкой из формы); дробный
  // обработчик молча урезал бы parseInt'ом.
  if (value.damage != null && value.damage !== '') {
    const dmgOk =
      (typeof value.damage === 'number' &&
        Number.isInteger(value.damage) &&
        value.damage >= 0 &&
        value.damage <= 30000) ||
      (typeof value.damage === 'string' &&
        /^\d+$/.test(value.damage.trim()) &&
        Number(value.damage) <= 30000);
    if (!dmgOk) return 'урон боя вне диапазона 0..30000';
  }
  // ПEN1-230 (EN06): bidi/newline tank и recordId — отказ.
  // П26DR-SP03: tank:'' из UI = отсутствие танка (как null целиком),
  // а не битое название: ручная запись боя не отклоняется всегда.
  if (value.tank != null && value.tank !== '' && badText(value.tank, 60))
    return 'название танка недопустимо';
  if (value.recordId != null && badText(value.recordId, 64)) return 'recordId недопустим';
  return null;
}

// IG12-230: exports заморожен, как у ipc-validate/ipc-specs.
module.exports = Object.freeze({
  dailyGoalsError,
  parseDailyGoals,
  scoutPathError,
  importTextError,
  licensePathError,
  replayPathError,
  recentChipError,
  replaySelectionTextError,
  TOAST_PENDING_FIELDS,
  toastPendingError,
  sanitizeToastPending,
  badText,
  REGIONS,
  watchlistError,
  recordBattleError,
});
