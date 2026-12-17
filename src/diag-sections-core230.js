// diag-sections-core230.js — 2.3.0: чистое ядро diag-sections230.js
// (строгие хелперы isObj/safeGet/snap/countOrNull/countAlarm/
// dateOrNull/fmtDate, скраб свободного текста clean, token и
// mergeVerdict), вынесено из diag-sections230.js (631 строка, выше
// жёсткого капа 600) дословно ради ratchet ≤600 с запасом, без
// изменения поведения. Секции подсистем остались в
// diag-sections230.js; его публичный API прежний — mergeVerdict и
// cleanSectionText реэкспортируются отсюда (===).
const { scrubText: mainScrubText230 } = require('./diagnostics-scrub230.js'); // П28MI28-MI01..03 clean не слабее основного скраба
function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function safeGet(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch {
    return undefined;
  }
}
// IX13/IX14: snapshot — каждое поле секции читается один раз,
// бросающий getter не роняет диагностику.
function snap(o, keys) {
  const out = {};
  // KD27-230: '__proto__' обычным присваиванием меняет прототип и ключ
  // пропадает из Object.keys; defineProperty кладёт честный own-key.
  for (const k of Array.isArray(keys) ? keys : []) {
    try {
      Object.defineProperty(out, k, {
        value: safeGet(o, k),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    } catch (_e) {
      /* не-строковый ключ не роняет snapshot */ if (globalThis.__blitzNoteSwallowed)
        globalThis.__blitzNoteSwallowed(_e);
    }
  }
  return out;
}
function countOrNull(v) {
  return Number.isInteger(v) && v >= 0 && v <= 1000000 ? v : null;
}
// IX10: счётчик выше капа — тревога, а не «нет данных».
function countAlarm(v) {
  return Number.isInteger(v) && v > 1000000;
}
function dateOrNull(v) {
  // KD26-230: unix-секунды (WG) не читаются как миллисекунды 1970 года.
  // Диапазоны эры приложения однозначны: секунды 2020..2100 и мс с
  // 2020; между ними — неоднозначно/неправдоподобно, честный null.
  const fromNumber = (n) => {
    if (!Number.isFinite(n) || n <= 0) return null; // IX12: 0 — не 1970
    if (n >= 1577836800 && n < 4102444800) return new Date(n * 1000);
    if (n >= 1577836800000 && n < 4102444800000) return new Date(n);
    return null;
  };
  if (typeof v === 'number') return fromNumber(v);
  if (typeof v !== 'string' || !v.trim()) return null;
  const s = v.trim();
  if (/^\d+(?:\.\d+)?$/.test(s)) return fromNumber(Number(s));
  // KD25-230: календарная дата без переката: 2026-02-31 — null, а не
  // 03.03 (Date молча перекатывает). ISO и YYYY/MM/DD формы.
  const m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/.exec(s);
  if (m) {
    const y = +m[1];
    const mo = +m[2];
    const d = +m[3];
    const probe = new Date(Date.UTC(y, mo - 1, d));
    if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d)
      return null;
  }
  // LJ08-230: словесная дата тоже без переката: 'Feb 31 2026' и
  // '31 February 2026' — null, а не 03.03 (KD25 крыл только ISO).
  // П26DQ-SU05: чужие формы тоже без переката и без угадывания:
  // MM/DD/YYYY с несуществующим днём — null, месяц сверяется полным
  // именем или принятым сокращением ('Marathon' — не март).
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[T ].*)?$/.exec(s);
  if (slash) {
    const mo = +slash[1];
    const d = +slash[2];
    const y = +slash[3];
    const probe = new Date(Date.UTC(y, mo - 1, d));
    if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d)
      return null;
  }
  const MONTHS = {
    jan: 0,
    january: 0,
    feb: 1,
    february: 1,
    mar: 2,
    march: 2,
    apr: 3,
    april: 3,
    may: 4,
    jun: 5,
    june: 5,
    jul: 6,
    july: 6,
    aug: 7,
    august: 7,
    sep: 8,
    sept: 8,
    september: 8,
    oct: 9,
    october: 9,
    nov: 10,
    november: 10,
    dec: 11,
    december: 11,
  };
  const verbal =
    /^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/.exec(s) ||
    /^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?\s+(\d{4})\b/.exec(s);
  if (verbal) {
    const nameFirst = /^[A-Za-z]/.test(verbal[1]);
    const mo = MONTHS[(nameFirst ? verbal[1] : verbal[2]).toLowerCase()]; // П26DQ-SU05 полное имя
    const d = +(nameFirst ? verbal[2] : verbal[1]);
    const y = +verbal[3];
    if (mo == null) return null;
    const probe = new Date(Date.UTC(2000, mo, d));
    probe.setUTCFullYear(y);
    if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo || probe.getUTCDate() !== d)
      return null;
  }
  // DH2226D16-ZJS04: наивное время без зоны — не момент (пояс процесса
  // его не выдумывает), как в центральных строгих форматтерах.
  if (/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}[T ]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(s)) return null;
  const t = new Date(s);
  if (Number.isNaN(t.getTime())) return null;
  // Даты до 2020 для диагностики приложения — не доказательство
  // (секунды, прочитанные как мс, давали именно 1970).
  return t.getTime() >= 1577836800000 && t.getTime() < 4102444800000 ? t : null;
}
function fmtDate(v) {
  // DH2226D16-ZJS04: дата-день без времени печатается только своим
  // днём, без выдуманной полночи UTC и сдвига поясом.
  if (typeof v === 'string') {
    const s = v.trim();
    const isoDay = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
    const slashDay = isoDay ? null : /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
    const y = isoDay ? +isoDay[1] : slashDay ? +slashDay[3] : null;
    const mo = isoDay ? +isoDay[2] : slashDay ? +slashDay[1] : null;
    const d = isoDay ? +isoDay[3] : slashDay ? +slashDay[2] : null;
    if (y != null) {
      const probe = new Date(Date.UTC(2000, mo - 1, d));
      probe.setUTCFullYear(y);
      const ok =
        probe.getUTCFullYear() === y &&
        probe.getUTCMonth() === mo - 1 &&
        probe.getUTCDate() === d &&
        probe.getTime() >= 1577836800000 &&
        probe.getTime() < 4102444800000;
      return ok ? String(d).padStart(2, '0') + '.' + String(mo).padStart(2, '0') + '.' + y : null;
    }
  }
  const t = dateOrNull(v);
  return t ? t.toLocaleString('ru-RU') : null;
}
function clean(text, max) {
  // IX04: max=0/отрицательный — пустая строка, не дефолт 160.
  if (typeof max === 'number' && Number.isFinite(max) && max <= 0) return '';
  // KD29-230: limit выше 2000 уважается (раньше вход резался на 2000
  // до scrub и clean(x,10000) молча отдавал 2000); потолок 100000 —
  // scrub не должен вешаться на мегабайтном тексте.
  const limit =
    typeof max === 'number' && Number.isFinite(max) ? Math.min(Math.floor(max), 100000) : 160;
  let s = '';
  try {
    s = String(text == null ? '' : text).slice(0, Math.min(Math.max(limit * 2, 2000), 200000));
  } catch {
    s = '';
  }
  // П28MI28-MI01..03: сначала основной скраб целиком (клан/адрес/IP/
  // IBAN/ssh/inviteCode/player/CLI/seed и весь его класс), затем свои
  // правила секций ниже — clean больше не слабая копия.
  try {
    s = mainScrubText230(s);
  } catch {
    s = '[скрыто]';
  }
  // IX02: ZWSP/format внутри имени ключа и полноширинные
  // разделители нормализуются ДО scrub, иначе обходят его.
  // JH03-230: combining mark внутри ascii-имени ключа тоже снимается.
  s = s
    .normalize('NFKD')
    .replace(/([A-Za-z])\p{M}+(?=[A-Za-z])/gu, '$1')
    .normalize('NFKC')
    .replace(/[\p{Cf}\u00ad]/gu, '')
    .replace(/＝/g, '=')
    .replace(/：/g, ':')
    // GH02-230: HTML-сущность разделителя — до scrub.
    .replace(/&#0*61;|&#x0*3d;|&equals;|&#0*58;|&#x0*3a;|&colon;/gi, (m) =>
      /58|3a|colon/i.test(m) ? ':' : '=',
    )
    // DH1406-IB02: \u003d/\u003a и \x3d/\x3a — разделители до scrub.
    .replace(/\\u003d/gi, '=')
    .replace(/\\u003a/gi, ':')
    .replace(/\\x3d/gi, '=')
    .replace(/\\x3a/gi, ':');
  s = s.replace(/[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,255}\.[A-Za-z]{2,24}/g, '[скрыто]');
  // П25DE-RM04: пароль из userinfo URL — как основной scrub.
  s = s.replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^/@\s"']+@/gi, '$1[скрыто]@');
  // П25DE-RM02: телефон по метке, включая латинское tel, — паритет scrub.
  s = s.replace(
    /(?<![\p{L}])(тел(?:ефон)?\.?|tel(?:ephone)?\.?|phone|mobile|cell(?:phone)?|моб(?:ильный)?|сотовый)(["']?\s*[:=]\s*|\s+)\+?[\d][\d\s()-]{6,}\d/giu,
    '$1=[скрыто]',
  );
  s = s.replace(/\b[0-9a-f]{32,}\b/gi, '[скрыто]');
  s = s.replace(/\bBS-[A-Za-z0-9-]{8,}\b/gi, '[скрыто]'); // П25CU-QM01 BS раньше групповой
  s = s.replace(/\b[A-Z0-9]{4}(?:[-_. ][A-Z0-9]{4}){3,4}\b/gi, '[скрыто]');
  s = s.replace(/\b(?:BS)?[A-Z0-9]{20}\b/gi, '[скрыто]');
  s = s.replace(/\bS-\d+-\d+(?:-\d+)+\b/gi, '[скрыто]'); // П24BK-NH05 Windows SID
  // LJ01-230: голый UUID (форма HWID) — секрет и без подписи ключа.
  s = s.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[скрыто]');
  // IX03: путь — диск/UNC/известный корень, обычный «вкл/выкл» не путь.
  // KW16-230: сегмент пути с пробелом (John Doe) не оставляет хвост:
  // путь с расширением файла съедается целиком, без расширения —
  // до последнего сегмента без пробела.
  s = s.replace(
    /[A-Za-z]:\\(?:[^\\'"]+?\\)*[^\\'"\s]+(?: [^\\'"\s]+)*?\.[A-Za-z0-9]{1,10}\b|[A-Za-z]:\\(?:[^\\'"]+?\\)+[^\\'"\s]+|[A-Za-z]:\\[^\s'"]+/g,
    '[путь скрыт]',
  );
  s = s.replace(/\\\\[^\s'"]+/g, '[путь скрыт]');
  s = s.replace(/\/(?:home|Users|tmp|var|etc|usr|opt|root)\/[^\s'"]+/g, '[путь скрыт]');
  // JH02-230: голый JWT без подписи ключа.
  s = s.replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[скрыто]');
  // KW03-230: PEM-блок приватного ключа целиком.
  // LJ01-230: регистр заголовка PEM не важен (lowercase тоже ключ).
  s = s.replace(
    /-----BEGIN [A-Z ]*(?:PRIVATE KEY|PGP)[A-Z ]*-----[\s\S]*?(?:-----END [A-Z ]*(?:PRIVATE KEY|PGP)[A-Z ]*-----|$)/gi, // П25DE-RM01
    '[скрыто]',
  );
  // LJ01-230: имена с пробелом ('api key:', 'session id:'), разделитель
  // IX01-230: голый разделитель не значение (token - <секрет>).
  // пробел/'is' ('token <значение>', 'password is <значение>') и
  // обобщённый key= (в т.ч. в URL query) — те же секреты, что api_key=.
  // Allowlist счётчиков (token count) пробельная форма не съедает.
  // П25DE-RM03: составное имя секрета с хвостом целиком, метаданные целы.
  s = s.replace(
    /(?<![A-Za-z0-9_-])([A-Za-z0-9_-]{0,64}(?:token|secret|password|passwd|auth|cookie|session|credential|jwt|api[-_]?key|private[-_]?key)[A-Za-z0-9_-]{0,64})(["']?\s*(?:[:=]|->|=>)\s*|\s+is\s+|\s+)(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/gi,
    (m, name, sep) =>
      /^(?:author(?:[_-]?name|s)?|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey|authorization|cookie)$/i.test(
        name,
      ) ||
      /(?:Count|Counts|Total|Length|Size|Timeout|Expiry|Policy|Method|Type|Status|Enabled|Required|Attempts|Limit)$/.test(
        name,
      ) ||
      /[-_](?:count|counts|total|length|size|timeout|expiry|policy|method|type|status|enabled|required|attempts|limit)$/i.test(
        name,
      ) ||
      (!/[:=]|->|=>|\bis\b/.test(sep) && !/[-_]/.test(name))
        ? m
        : name + '=[скрыто]',
  );
  s = s.replace(
    /\b(api key|licen[cs]e key|private key|secret key|session id|access token|refresh token|seed phrase|recovery phrase|recovery code|backup code|one-time code|one time code|verification code|security code)\b["']?\s*(?:[:=]|->|=>|[-–—]|\bis\b)?\s*["']?(?!(?:\[)?скрыто|(?:->|=>|[-–—:=])(?:\s|$))[^\s"'\]}&;]+/gi,
    '$1=[скрыто]',
  );
  s = s.replace(
    /\b(token|password|passwd|passphrase|secret|api[_-]?key|licen[cs]e[_-]?key|licen[cs]e|session|cookie|hwid)\b["']?\s+(?:is\s+)?["']?(?!(?:\[)?скрыто|count\b|counts\b|(?:->|=>|[-–—:=])(?:\s|$))[^\s"'\]}&;]+/gi,
    '$1=[скрыто]',
  );
  s = s.replace(/\bkey\b["']?\s*[:=]\s*["']?(?!(?:\[)?скрыто)[^\s"'\]}&;]+/gi, 'key=[скрыто]');
  // П27HL-YI05: персональные метки основного scrub — и в clean():
  // nickname/account_id/username/login/player id/displayName не
  // уезжают в detail вердикта и секцию обновления.
  s = s.replace(
    /(?<![\p{L}])(nickname|nick[-_ ]?name|player[-_ ]?name|display[-_ ]?name|username|user[-_ ]?name|login|logname|account[-_ ]?id|player[-_ ]?id|user[-_ ]?id|имя\s+игрока|никнейм|логин|имя\s+пользователя)(["']?\s*(?:[:=]|->|=>)\s*|\s+is\s+|\s+)(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu,
    (m, label, sep, val) =>
      /[:=]|->|=>|\bis\b/.test(sep) || /\d/.test(val) || val.length >= 12 || /^["']/.test(val)
        ? label + '=[скрыто]'
        : m,
  );
  // JH02-230: пароль-фраза в кавычках скрывается целиком.
  // KW03-230: и без кавычек — до конца строки (passphrase тоже).
  s = s.replace(
    /\b([A-Za-z0-9_-]{0,64}(?:password|passwd|passphrase|pwd)[A-Za-z0-9_-]{0,64})\b["']?\s*(?:[:=]|->|=>)\s*(?:"[^"]*"|'[^']*'|[^\r\n]+)/gi, // KX04-230: myPassword-фраза целиком
    '$1=[скрыто]',
  );
  // ФF-230: authorization[:=]Basic/Bearer <v> целиком до generic-правила.
  s = s.replace(/\b(authorization\s*[:=]\s*)(?:bearer|basic|token)\s+\S+/gi, '$1[скрыто]');
  // IX01/JH01/JH03-230: refreshToken/authorization/sessionId, стрелка,
  // скобка и таб-разделители; значение с ,; не оставляет хвост.
  s = s.replace(
    /["']?\b(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|->|=>|[-–—]|[[(]|\t))([A-Za-z0-9_-]{0,64}(?:api[_-]?key|apiToken|privateKey|secretKey|application_id|access[_-]?token|refresh[_-]?token|token|password|passphrase|passcode|secret|authorization|session|cookie|jwt|auth|bearer|licen[cs]e[_-]?key|licen[cs]e|hwid|credential|signature|salt|csrf|hmac|mnemonic|totp|seed[-_]?phrase|backup[-_]?code|one[-_]?time[-_]?code|client[_-]?assertion|webhook|pin|otp)[A-Za-z0-9_-]{0,64})\b["']?\s*(?:[:=]|->|=>|[-–—]|[[(]|\t)\s*["']?(?![A-Za-z0-9_-]*=\[скрыто\])(?!(?:count|counts|total|length|size|timeout|expiry|policy|method|type|status|enabled|required|attempts|limit)(?:\s|$))(?!(?:\[)?скрыто)[^\s"'\]}&;]+/gi, // KX04-230 + П25DE-RM03
    '$1=[скрыто]',
  );
  // П25CL-PP02: идентификаторы устройства — как основной scrub.
  s = s.replace(
    /\b(fingerprint|device[_-]?id|install[_-]?id|machine[_-]?guid|hardware[_-]?id|guid)\b["']?\s*(?:[:=]|->|=>|[-–—]|[[(]|\t)\s*["']?(?!(?:\[)?скрыто)[^\s"'\]}&;]+/gi,
    '$1=[скрыто]',
  );
  s = s.replace(/\bBearer\s+\S+/gi, 'Bearer [скрыто]');
  s = s.replace(/\bBasic\s+[A-Za-z0-9+/=]+/gi, 'Basic [скрыто]'); // KW03-230
  s = s
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // KD30-230: резка по кодовым точкам, не по UTF-16 единицам: limit=1
  // на эмодзи давал одинокий суррогат. Непарные суррогаты входа тоже
  // выбрасываются, а не уезжают в отчёт/интерфейс.
  s = s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
  return [...s].slice(0, limit).join('');
}
function token(v, allowed) {
  // KD24-230: allowed строкой давал substring-проверку ('o' в 'ok').
  return typeof v === 'string' && Array.isArray(allowed) && allowed.includes(v) ? v : null;
}

const RANK = { ok: 0, skip: 1, warn: 2, fail: 3 };
// Секция ухудшает базовый вердикт проверки и дописывает свой detail;
// действие — от худшего из двух. Базовый skip (выключено) секция с
// проблемой поднимает до warn/fail, секция ok базовый fail не лечит.
function mergeVerdict(base, section) {
  const b = isObj(base)
    ? snap(base, ['status', 'detail', 'action'])
    : { status: 'skip', detail: '', action: '' };
  const baseStatus = Object.hasOwn(RANK, b.status) ? b.status : 'fail';
  const baseOut = {
    status: baseStatus,
    detail: typeof b.detail === 'string' ? b.detail : '',
    action: typeof b.action === 'string' ? b.action : '',
  };
  // LJ02-230: detail/action базы и секции — свободный текст: через
  // clean(), а не verbatim (секрет базы health-check и lone surrogate
  // в action раньше уезжали в вердикт/отчёт как есть).
  if (!isObj(section))
    return {
      status: baseOut.status,
      detail: clean(baseOut.detail, 2000),
      action: baseOut.status === 'ok' ? '' : clean(baseOut.action, 500),
    };
  const sec = snap(section, ['status', 'detail', 'action']);
  // JH06-230: fail/warn с пустым detail не исчезает.
  if (typeof sec.detail !== 'string') sec.detail = '';
  // IX11: секция без статуса — «не доказано»: ok она не оставляет.
  const secStatus = Object.hasOwn(RANK, sec.status) ? sec.status : 'warn';
  const status = RANK[secStatus] > RANK[baseStatus] ? secStatus : baseStatus;
  // KD31-230: detail ограничен 2000 (секция с мегабайтным detail не
  // раздувает вердикт/отчёт), резка без одиноких суррогатов.
  const detailRaw = [baseOut.detail, sec.detail].filter(Boolean).join(' ');
  const detail = clean(detailRaw, 2000); // LJ02-230: scrub + лимит + суррогаты
  // KD28-230: action — от победителя статуса. Base fail + section warn
  // раньше отдавал warn-action при статусе fail: действие не лечило
  // заявленную проблему. Равный ранг — action секции, иначе базы.
  const secAction = typeof sec.action === 'string' ? sec.action : '';
  const action =
    status === 'ok'
      ? ''
      : RANK[secStatus] > RANK[baseStatus]
        ? secAction
        : RANK[baseStatus] > RANK[secStatus]
          ? baseOut.action
          : secAction || baseOut.action;
  return { status, detail, action: clean(action, 500) };
}

// 2. Битые/отсутствующие файлы и ремонт: манифест, что сломано,
// ремонт доступен/выполнен/нужен перезапуск, откат.
function integritySection(s) {
  if (!isObj(s)) {
    return {
      status: null,
      detail: 'Ремонт целостности: состояние не передано — доступность ремонта не доказана.',
      action: '',
    };
  }
  s = snap(s, [
    'manifestMissing',
    'badCount',
    'repairRunning',
    'repairNeedsRestart',
    'repairDone',
    'repairAvailable',
    'rollbackDone',
    'rollbackAvailable',
  ]);
  const parts = [];
  let status = null;
  let action = '';
  if (s.manifestMissing === true) {
    status = 'warn';
    parts.push('Манифест целостности отсутствует — сверить файлы не с чем.');
    action = 'Переустановите приложение официальным установщиком поверх.';
  } else if (s.manifestMissing != null && typeof s.manifestMissing !== 'boolean') {
    // DH0106D17-ZLN43: строковый флаг — состояние манифеста не доказано.
    status = 'warn';
    parts.push('Состояние манифеста целостности не доказано (нелогичный флаг).');
    action = 'Запустите проверку целостности на экране диагностики.';
  }
  const bad = countOrNull(s.badCount);
  // JH16-230: badCount не-число (строка '7') не исчезает молча.
  if (s.badCount != null && bad == null && !countAlarm(s.badCount)) {
    if (status == null) status = 'warn';
    parts.push('Число битых файлов неправдоподобно — целостность не доказана.');
    if (!action) action = 'Запустите проверку целостности на экране диагностики.';
  }
  if (countAlarm(s.badCount)) {
    status = 'fail';
    parts.push('Битых/отсутствующих файлов: больше 1000000 — тревога, а не отсутствие данных.');
    action = 'Переустановите приложение официальным установщиком поверх.';
  } else if (
    bad != null &&
    !(
      (s.manifestMissing === true ||
        (s.manifestMissing != null && typeof s.manifestMissing !== 'boolean')) &&
      bad === 0
    )
  ) {
    /* DH0106D17-ZLN43 ноль не факт */
    // DH1709-LL07: ноль по отсутствующему манифесту — не факт.
    parts.push(
      bad === 0 ? 'Битых файлов по манифесту: 0.' : 'Битых/отсутствующих файлов: ' + bad + '.',
    );
    if (bad > 0 && status == null) status = 'warn';
  }
  if (s.repairRunning === true) {
    parts.push('Ремонт выполняется сейчас.');
  } else if (s.repairNeedsRestart === true) {
    if (status == null) status = 'warn';
    parts.push('Ремонт подготовлен и проверен — осталось применить при перезапуске.');
    action = 'Нажмите «Перезапустить и применить» на экране диагностики.';
  } else if (s.repairDone === true) {
    parts.push(
      bad == null
        ? 'Последний ремонт выполнен, но счёт файлов не передан — целостность не доказана.'
        : 'Последний ремонт выполнен.',
    ); // DH1709-LL07
    if (bad == null && status == null) status = 'warn';
  } else if (s.repairAvailable === true) {
    parts.push('Целевой ремонт доступен: докачаются только битые файлы.');
    if (!action) action = 'Запустите восстановление файлов на экране диагностики.';
  } else if (bad != null && bad > 0) {
    parts.push('Целевой ремонт недоступен — нужна переустановка поверх.');
    action = 'Переустановите приложение официальным установщиком поверх, настройки сохранятся.';
  }
  if (s.rollbackDone === true) parts.push('Откат оборванного ремонта выполнен по журналу.');
  else if (s.rollbackAvailable === true) parts.push('Откат ремонта по журналу доступен.');
  if (!parts.length) {
    return {
      status: null,
      detail: 'Ремонт целостности: данных о ремонте нет — не доказано.',
      action: '',
    };
  }
  return { status, detail: parts.join(' '), action };
}

// 5. OTA и канал: версия, канал, подпись/allowlist, дельта и
// возобновление, fallback полной загрузки, последний результат.
function updateSection(s) {
  if (!isObj(s)) {
    return {
      status: null,
      detail: 'Обновления: состояние канала не передано — дельта и fallback не доказаны.',
      action: '',
    };
  }
  s = snap(s, [
    'version',
    'channel',
    'availableVersion',
    'signatureOk',
    'deltaAvailable',
    'resumeAvailable',
    'fallbackFull',
    'lastCheckAt',
    'lastMessage',
    'installFailed',
    'lastAttempt',
    'journalLoadError',
    'journalSaveError', // DH1406-IB04
  ]);
  const parts = [];
  let status = null;
  let action = '';
  // IF08-230: версии канала с prerelease принимаются, как attemptVersion.
  const versionRe =
    /^\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/; /* DH1429D16-ZED01 build-метаданные — та же версия канала */
  const version = typeof s.version === 'string' && versionRe.test(s.version) ? s.version : null;
  // IF04-230: свежесть проверки канала судится, как прочих доказательств.
  const checkDate = dateOrNull(s.lastCheckAt);
  const checkFuture = checkDate && checkDate.getTime() > Date.now() + 5 * 60000;
  const checkStale = checkDate && !checkFuture && Date.now() - checkDate.getTime() > 30 * 86400000;
  const checkFresh = !!checkDate && !checkFuture && !checkStale;
  const channel = token(s.channel, ['stable', 'beta', 'latest']);
  parts.push(
    'Версия: ' + (version || 'не доказана') + ', канал: ' + (channel || 'не доказан') + '.',
  );
  // Журнал попыток: компактный итог сразу после версии — капы detail
  // 2000/1000/200 не срежут результат; наружу только enum/версии/дата,
  // без attemptId, свободного текста ошибки, путей и личных данных.
  const attemptRaw = isObj(s.lastAttempt)
    ? snap(s.lastAttempt, [
        'fromVersion',
        'toVersion',
        'mode',
        'phase',
        'outcome',
        'installKind',
        'startedAt',
        'percent',
        'downloadAttempt',
        'errorCode',
        'installerPhase',
        'installerExitCode',
        'events',
      ])
    : null;
  const attemptVersion = (v) =>
    typeof v === 'string' &&
    /^\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.test(v)
      ? v
      : null; /* DH1429D16-ZED01 */
  let attemptOutcome = null;
  if (s.lastAttempt === null) {
    parts.push('Попыток обновления ещё не было.');
  } else if (attemptRaw) {
    attemptOutcome = token(attemptRaw.outcome, [
      'in-progress',
      'completed',
      'failed',
      'cancelled',
      'partial',
      'unknown',
    ]);
    const phase = token(attemptRaw.phase, [
      'checking',
      'downloading',
      'verifying',
      'installer-launched',
      'app-quit',
      'installer-result',
      'first-launch',
      'integrity',
      'completed',
      'failed',
      'cancelled',
      'partial',
      'unknown',
    ]);
    const mode = token(attemptRaw.mode, ['delta', 'full', 'manual', 'portable']);
    const kind = token(attemptRaw.installKind, ['full', 'partial', 'not-installed', 'unknown']);
    const started = fmtDate(attemptRaw.startedAt);
    const percent =
      phase === 'downloading' &&
      typeof attemptRaw.percent === 'number' &&
      Number.isFinite(attemptRaw.percent)
        ? Math.max(0, Math.min(100, Math.floor(attemptRaw.percent)))
        : null;
    const errorCode =
      typeof attemptRaw.errorCode === 'string' &&
      /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(attemptRaw.errorCode)
        ? attemptRaw.errorCode
        : null;
    const events = Array.isArray(attemptRaw.events) ? attemptRaw.events.slice(-12) : [];
    const steps = events
      .map((event) => {
        if (!isObj(event)) return null;
        const eventSnap = snap(event, ['phase']);
        return token(eventSnap.phase, [
          'checking',
          'downloading',
          'verifying',
          'installer-launched',
          'app-quit',
          'installer-result',
          'first-launch',
          'integrity',
          'completed',
          'failed',
          'cancelled',
          'partial',
          'unknown',
        ]);
      })
      .filter(Boolean)
      .join('>');
    // DH1406-IB05: сырые токены человеку не печатаем; completed,
    // противоречащий остальным полям, — fail, а не нейтральный итог.
    const phaseRu = {
      checking: 'проверка',
      downloading: 'загрузка',
      verifying: 'проверка файла',
      'installer-launched': 'установщик запущен',
      'app-quit': 'приложение закрыто',
      'installer-result': 'результат установщика',
      'first-launch': 'первый запуск',
      integrity: 'целостность',
      completed: 'завершено',
      failed: 'ошибка',
      cancelled: 'отменено',
      partial: 'частично',
      unknown: 'неизвестен',
    };
    const outcomeRu = {
      'in-progress': 'идёт',
      completed: 'успешно',
      failed: 'ошибка',
      cancelled: 'отменено',
      partial: 'частично',
      unknown: 'не доказан',
    };
    const kindRu = {
      full: 'полная',
      partial: 'частичная',
      'not-installed': 'не установлена',
      unknown: 'не доказана',
    };
    const modeRu = {
      delta: 'дельта',
      full: 'полная загрузка',
      manual: 'вручную',
      portable: 'переносимая',
    };
    const installerPhase = token(attemptRaw.installerPhase, [
      'installer-started',
      'staging-ready',
      'swapped',
      'completed',
      'failed',
      'cancelled',
    ]);
    const completedContradiction =
      attemptOutcome === 'completed' &&
      (['failed', 'partial', 'cancelled'].includes(phase) ||
        kind === 'partial' ||
        !!errorCode ||
        (installerPhase != null && installerPhase !== 'completed') ||
        (Number.isSafeInteger(attemptRaw.installerExitCode) && attemptRaw.installerExitCode !== 0));
    const stepsRu = steps
      ? steps
          .split('>')
          .map((x) => phaseRu[x] || x)
          .join('>')
      : '';
    parts.push(
      'Последняя попытка обновления' +
        (started ? ' ' + started : '') +
        ': ' +
        (attemptVersion(attemptRaw.fromVersion) || '—') +
        '→' +
        (attemptVersion(attemptRaw.toVersion) || '—') +
        ', режим ' +
        (modeRu[mode] || 'не доказан') +
        ', этап ' +
        (phaseRu[phase] || 'не доказан') +
        (percent != null ? ' (' + percent + '%)' : '') +
        ', итог ' +
        (outcomeRu[attemptOutcome] || 'не доказан') +
        ', установка ' +
        (kindRu[kind] || 'не доказана') +
        (errorCode ? ', код ' + errorCode : '') +
        (stepsRu ? '; этапы: ' + stepsRu : '') +
        '.',
    );
    // DH0106D17-ZLN38: завершённая попытка обязана вести в текущую версию.
    const toVer230 = attemptVersion(attemptRaw.toVersion);
    if (attemptOutcome === 'completed' && version && toVer230 && toVer230 !== version) {
      status = 'warn';
      parts.push(
        'Завершённая попытка вела в версию ' +
          toVer230 +
          ', а текущая ' +
          version +
          ' — актуальность по журналу не доказана.',
      );
      if (!action) action = 'Повторите проверку обновлений.';
    }
    if (completedContradiction) {
      status = 'fail';
      parts.push(
        'Итог попытки противоречит этапу/установке/коду — успешная установка не доказана.',
      );
      action =
        'Запустите восстановление файлов в диагностике; если не поможет — поставьте установщик поверх.';
    }
    if (attemptOutcome === 'partial') {
      status = 'fail';
      action =
        'Установка встала частично: запустите восстановление файлов в диагностике; если не поможет — поставьте установщик поверх.';
    } else if (
      attemptOutcome === 'failed' ||
      attemptOutcome === 'cancelled' ||
      attemptOutcome === 'unknown'
    ) {
      if (status == null) status = 'warn';
      if (!action)
        action =
          attemptOutcome === 'cancelled'
            ? 'Нажмите «Обновить» ещё раз, когда будете готовы.'
            : 'Повторите обновление; если не встанет — поставьте установщик с сайта поверх.';
    } else if (attemptOutcome === 'in-progress') {
      const startedDate = dateOrNull(attemptRaw.startedAt);
      // DH0106D17-ZLN39: старт из будущего — доказательство невалидно.
      if (startedDate && startedDate.getTime() > Date.now() + 5 * 60000) {
        if (status == null) status = 'warn';
        parts.push('Попытка обновления датирована будущим — итог не доказан.');
        if (!action) action = 'Повторите проверку обновлений.';
      } else if (!startedDate || Date.now() - startedDate.getTime() > 24 * 3600000) {
        if (status == null) status = 'warn';
        parts.push('Попытка не завершена дольше суток или без даты — итог не доказан.');
        if (!action) action = 'Повторите проверку обновлений.';
      }
    }
  } else if (s.lastAttempt !== undefined) {
    if (status == null) status = 'warn';
    parts.push('Журнал попытки обновления повреждён — итог не доказан.');
    if (!action) action = 'Повторите проверку обновлений.';
  }
  if (s.journalLoadError) {
    if (status == null) status = 'warn';
    parts.push('Файл журнала попыток обновления повреждён и был отложен в сторону.');
    if (!action) action = 'Повторите проверку обновлений; журнал начнётся заново.';
  }
  // DH1406-IB04: ошибка записи журнала видна, а не молчит.
  if (s.journalSaveError) {
    if (status == null) status = 'warn';
    parts.push(
      'Журнал попыток обновления не удалось записать — следующий запуск итог установки не докажет.',
    );
    if (!action)
      action = 'Проверьте доступ к папке данных приложения и повторите проверку обновлений.';
  }
  const avail =
    typeof s.availableVersion === 'string' && versionRe.test(s.availableVersion)
      ? s.availableVersion
      : null;
  if (avail && version) {
    const parseV = (v) => {
      const [base, pre] = v.split('-');
      const rank = !pre ? 3 : { alpha: 0, beta: 1, rc: 2 }[pre.split('.')[0]];
      return [...base.split('.').map(Number), rank, pre ? Number(pre.split('.')[1]) : 0];
    };
    const cmp = parseV(avail);
    const cur = parseV(version);
    let diff = 0;
    for (let i = 0; i < cmp.length && !diff; i++) diff = cmp[i] - cur[i];
    if (diff > 0) parts.push('Доступна версия ' + avail + '.');
    else if (diff === 0) {
      // JH12/IF04-230: актуальна только по свежей проверке канала.
      parts.push(
        checkFresh
          ? 'В канале та же версия ' + avail + ' — приложение актуально.'
          : 'В канале та же версия ' + avail + ', но свежесть проверки не доказана.',
      );
    } else {
      // IX09: версия канала старше — не «доступное обновление».
      if (status == null) status = 'warn';
      parts.push('В канале версия ' + avail + ' — старше текущей, обновлением не считается.');
    }
  } else if (avail) parts.push('В канале версия ' + avail + ' (текущая не доказана).');
  if (s.signatureOk === true) parts.push('Подпись канала проверена (allowlist).');
  else if (s.signatureOk === false) {
    status = 'fail';
    parts.push('Подпись канала не прошла проверку — обновление остановлено.');
    action = 'Не ставьте обновление вручную из чужих источников; проверьте интернет и повторите.';
  } else parts.push('Подпись/allowlist канала в этой проверке не доказаны.');
  if (s.deltaAvailable === true) parts.push('Дельта-обновление доступно.');
  else if (s.deltaAvailable === false) parts.push('Дельты нет — будет полная загрузка.');
  else parts.push('Доступность дельты не доказана.');
  if (s.resumeAvailable === true) parts.push('Возобновление загрузки доступно.');
  else if (s.resumeAvailable === false) parts.push('Возобновление загрузки недоступно.');
  else parts.push('Возобновление загрузки не доказано.');
  if (s.fallbackFull === true) parts.push('Fallback: полная загрузка установщика доступна.');
  else if (s.fallbackFull === false) {
    if (status == null) status = 'warn';
    parts.push('Fallback полной загрузки недоступен.');
    if (!action) action = 'Обновление можно поставить вручную установщиком с сайта.';
  } else parts.push('Fallback полной загрузки не доказан.');
  const lastAt = fmtDate(s.lastCheckAt);
  const lastMsg = clean(s.lastMessage, 120);
  if (s.installFailed === true) {
    // IF03-230: флаг сверяется с итогом попытки, а не прячется за ней.
    if (status == null) status = 'warn';
    parts.push(
      attemptOutcome === 'completed'
        ? 'Противоречие: журнал попытки завершён, но установка не завершилась по флагу.'
        : 'Последняя установка обновления не завершилась.',
    );
    if (!action)
      action = 'Повторите обновление; если не встанет — поставьте установщик с сайта поверх.';
  }
  if (checkFuture || checkStale) {
    if (status == null) status = 'warn';
    parts.push(
      checkFuture
        ? 'Проверка обновлений в будущем (' + lastAt + ') — актуальность не доказана.'
        : 'Проверка обновлений устарела (' + lastAt + ') — актуальность не доказана.',
    );
    if (!action) action = 'Повторите проверку обновлений.';
  }
  if (attemptRaw) {
    // Итог попытки выше — тот же факт; свободный lastMessage не дублируем.
  } else if (s.installFailed === true) {
    // Флаг назван выше; свободный lastMessage не дублируем.
  } else if (lastAt || lastMsg) {
    parts.push(
      'Последняя проверка' + (lastAt ? ' ' + lastAt : '') + (lastMsg ? ': ' + lastMsg : '') + '.',
    );
  } else parts.push('Результат последней проверки обновлений не доказан.');
  return { status, detail: parts.join(' '), action };
}

module.exports = {
  isObj,
  safeGet,
  snap,
  countOrNull,
  countAlarm,
  dateOrNull,
  fmtDate,
  clean,
  token,
  mergeVerdict,
  updateSection,
  integritySection,
};
