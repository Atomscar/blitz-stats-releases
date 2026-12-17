// replay-source-core230.js — ядро источника реплеев (headroom-
// распил replay-source230.js 599 строк ради запаса ≤560,
// 13 Dec 2026): строгие хелперы/скраб секретов и кандидаты папки
// реплеев, подсчёт .wotbreplay и детект папки дословно из
// replay-source230.js, без изменения поведения и семантики IL.
// Родитель реэкспортирует candidateReplayDirs/detectReplayDir/
// scrubSecretText прежним API (===); scanReplays — внутренний.
// ---------- кандидаты папки реплеев на Windows ----------
// Точный путь зависит от способа установки (WGC/Steam/MS Store) и
// настроек игры, поэтому проверяем список кандидатов по факту:
// папка существует и в ней есть .wotbreplay — она; существует без
// файлов — запасной вариант; нет ни одной — честное «не найдена»
// со списком проверенных путей, а не выдуманный путь.
function safeGet(obj, key) {
  try {
    return obj == null ? undefined : obj[key];
  } catch (_e) {
    return undefined;
  }
}
// IY27-230: секрет с меткой не пишется в карантин/архив.
/* DH2226D16-ZJR01..ZJR06: подписи, которые объектная форма и клиентский
   scrub уже скрывали, а текстовая/серверная — нет: webhook/hookUrl и
   privateKeyPem любым разделителем (включая пробел), ssid/wifiSsid,
   составные гео-имена и gps-пара, homeAddress/birthDate текстом,
   Digest-поля response/cnonce/opaque и пунктуационные разделители
   ~/# у подписей секретов. Статусное слово после подписи — проза
   диагностики, сохраняется. Паритет exe+web+воркер приёмника. */
function hideLabelledZJR230(out) {
  const statusZJR =
    /^(?:unknown|missing|none|null|empty|error|errors|failed|failure|invalid|required|expired|declined|accepted|rejected|locked|blocked|active|inactive|valid|correct|wrong|changed|saved|stored|entered|shown|visible|hidden|enabled|disabled|received|sent|done|complete|completed|pending|timeout|ok|true|false|yes|no|неизвестно|неизвестен|неизвестна|отсутствует|пусто|пустой|ошибка|ошибки|неверн\p{L}*|ист[её]к\p{L}*|скрыто)$/iu;
  const keepZJR = (v) =>
    statusZJR.test(
      String(v)
        .replace(/^["']/, '')
        .split(/[\s"']+/)[0]
        .replace(/[.,;]+$/, ''),
    );
  const hideZJR = (m, label, sep, v) => (keepZJR(v) ? m : label + sep + '[скрыто]');
  return out
    .replace(
      /(?<![A-Za-z0-9_-])((?:seed|mnemonic|recovery)[-_ ]?phrase|mnemonic)(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)(?!(?:\[)?(?:скрыто|redacted|not\b|no\b|missing\b|empty\b))([^\r\n;]+)/gi,
      hideZJR,
    ) /* DH2306D16-ZKD01 фраза целиком, не первое слово */
    .replace(
      /(?<![A-Za-z0-9_-])((?:[A-Za-z][A-Za-z0-9_-]{0,32}[-_]?)?(?:latitude|longitude)(?:[-_]?(?:deg(?:rees)?|rad|value))?|gps[-_]?(?:lat|lon|lng)|(?:lat|lon|lng)[-_]?(?:deg(?:rees)?|rad))(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)-?\d{1,3}(?:[.,]\d+)?/gi,
      '$1$2[скрыто]',
    )
    .replace(
      /(?<![A-Za-z0-9_-])(gps)(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)-?\d{1,3}[.,]\d+\s*[,; ]\s*-?\d{1,3}[.,]\d+/gi,
      '$1$2[скрыто]',
    )
    .replace(
      /(?<![A-Za-z0-9_-])((?:home|residential|postal|street|mailing)[-_ ]?address)(["']?\s*(?:[:=]|->|=>)\s*)(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|[^\r\n;]+)/gi,
      hideZJR,
    )
    .replace(
      /(?<![A-Za-z0-9_-])((?:wg|wargaming|ssh)[-_ ]?key|seed[-_ ]?phrase|mnemonic(?:[-_ ]?phrase)?|recovery[-_ ]?phrase|webhook(?:[-_ ]?(?:url|uri|endpoint))?|hook[-_ ]?(?:url|uri|endpoint)|private[-_ ]?key[-_ ]?pem|(?:(?:wifi|wlan|wireless)[-_ ]?)?ssid(?:[-_ ]?name)?|(?:home|residential|postal|street|mailing)[-_ ]?address|birth[-_ ]?date|date[-_ ]?of[-_ ]?birth|dob|response|cnonce|opaque)(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/gi,
      hideZJR,
    )
    .replace(
      /(?<![A-Za-z0-9_-])([A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|token|secret|password|passwd|passphrase|passcode|cookie|session|jwt|credential|private[-_]?key|auth|bearer|signature|csrf|hmac|webhook|authorization|licen[cs]e(?:[-_]?key)?|response|cnonce|opaque|nonce)[A-Za-z0-9_-]{0,64})(["']?\s*[~#]\s*)(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/gi,
      hideZJR,
    );
}
function scrubSecretText(v) {
  // JR17: token is X, Bearer X, hwid/session, userinfo в URL — тоже секреты.
  let str;
  try {
    str = typeof v === 'string' ? v : String(v == null ? '' : v);
  } catch (_e) {
    return '';
  }
  // Быстрый путь: без подписей секретов, userinfo и групповых ключей
  // цепочка regex не нужна (карантин из тысяч записей не платит её цену).
  if (
    !/(token|secret|pass|key|auth|cookie|session|bearer|jwt|credential|hwid|login|username|code|pin|otp|pwd|hook|ssid|gps|lat|lon|address|birth|dob|response|cnonce|opaque|nonce|signature|csrf|hmac|licen|activation|redeem|psk|mnemonic|seed|recovery|private|application|ключ|пароль|секрет|токен|логин|код|пин|ник|@|:\/\/|это|\bis\b|[:=~#]|BS[-_ ]|[A-Za-z0-9]{4}[-_. ][A-Za-z0-9]{4})/i.test(
      str,
    )
  )
    return str;
  // biome-ignore format: компактная цепочка класса секретов
  return hideLabelledZJR230(
    str
      .replace(/(?<![\p{L}\d_-])((?:activation|redeem|gift|invite|promo|bonus)\s+(?:code|key)|key\s+activation|psk)(["']?\s*(?:[:=]|->|=>)\s*|\s+(?:is|это)\s+|\s+)(?!(?:required|needed|invalid|missing|expired|not|no|unknown|hidden|true|false|yes|не|нет|требуется|истёк|истек)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1$2[скрыто]') /* DH1419D16-ZDX01 подпись кода активации/погашения и psk */
      .replace(
        /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
        '$1=[скрыто]',
      ) // DH0814D16-ZD01 групповой ключ после подписи целиком, хвост групп не остаётся
      .replace(
        /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
        '[скрыто: ключ]',
      ) // DH0814D16-ZD01 голый групповой ключ целиком, паритет поверхностей
      .replace(/(?<![\p{L}])(пароль|пассфраза|секрет|password|passphrase|passwd)(\s+(?:это|is|є|це)\s+)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes)(?![\p{L}\d]))[^\r\n,;|&]+/giu, '$1$2[скрыто]')
      .replace(/(?<![\p{L}])(private\s+key|secret\s+key|секретный\s+ключ|секретний\s+ключ|pin[-\s]?(?:к[oо]д|kod)|пин[-\s]?(?:к[oо]д|kod)|pin\s+code)(\s+(?:это|is)\s+|\s*[:=]\s*|\s+)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1$2[скрыто]')
      .replace(/(?<![\p{L}])(к[oо]д|code)(\s*[:=]\s*|\s+)(\d{4,12})(?!\d)/giu, '$1$2[скрыто]')
      .replace(/(?<![\p{L}])(пароль|пассфраза|секрет|password|passphrase|passwd)((?:\s+(?:от|для|доступа|активации|лицензии|пользователя|аккаунта|игрока|входа|сети|почты|приложения|доступу|активації|ліцензії|акаунта|гравця)){0,2})(\s+)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes|от|для|доступа|активации|лицензии|пользователя|аккаунта|игрока|входа|сети|почты|приложения|доступу|активації|ліцензії|акаунта|гравця|танка|ошибки|это|is|к|до|у|в|на|от|для|по|с|за|из|о|об)(?![\p{L}\d]))[^\r\n,;|&]+/giu, '$1$2$3[скрыто]')
      .replace(/(?<![\p{L}])(логин|токен|ключ|login|username|token)((?:\s+(?:от|для|доступа|активации|лицензии|пользователя|аккаунта|игрока|входа|сети|почты|приложения|доступу|активації|ліцензії|акаунта|гравця|wg|wargaming|api|ssh)){0,2})(\s+(?:это|is)\s+|\s*[:=]\s*|\s+)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes|от|для|доступа|активации|лицензии|пользователя|аккаунта|игрока|входа|сети|почты|приложения|доступу|активації|ліцензії|акаунта|гравця|танка|ошибки|это|is|к|до|у|в|на|от|для|по|с|за|из|о|об)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1$2$3[скрыто]')
      .replace(/(?<![A-Za-z0-9_-])(api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|passphrase|private[_-]?key|credential|auth|cookie|session|bearer|jwt|licen[cs]e(?:[_-]?key)?|pin|otp)(\s*[:=]\s*)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1$2[скрыто]') // ПDH0426D16-UZ02/UZ05 sweep поверхности реплеев
      .replace(/\b(authorization\s*:\s*)(?:bearer|basic)?\s*\S+/gi, '$1[скрыто]')
      .replace(/\b(bearer|basic)\s+\S+/gi, '$1 [скрыто]')
      .replace(
        /(?<![A-Za-z0-9_-])(?!(?:author|token[_-]?count|hotkey|monkey|hockey|donkey|turkey|keyboard)["']?\s*(?:[:=]|\bis\b))([\w-]*(?:token|secret|password|passwd|api[-_]?key|access[-_]?key|private[-_]?key|credential|auth|hwid|session|cookie|bearer|jwt|private|application[-_]?id)[\w-]*|apiKey|token|secret|password|passwd|pwd|hwid|session|cookie|bearer|jwt|key)(["']?\s*(?:[:=]|\bis\b)\s*)("[^"]*"|'[^']*'|[^\s"',;&}]+)/gi, // KX14/KY02-230: метка с ключевого слова
        '$1$2[скрыто]',
      )
      // П25BX-NY04: русские подписи, включая многословные, как stripSecrets.
      .replace(
        /((?:ключ\s+лицензии|код\s+(?:подтверждения|доступа|безопасности)|(?:мой|ваш|наш|твой)\s+(?:токен|пароль|ключ|секрет|код)|пароль|токен|секрет|ключ|пинкод)\s*[:=]\s*)[^\s,;"'&]+/gi,
        '$1[скрыто]',
      )
      // П28MU28-MU05: пробельная метка (token X, пароль X) — тоже секрет;
      // служебные продолжения (token expired, пароль не задан) не прячем.
      .replace(
        /(?<![A-Za-z0-9_-])(?!(?:token[_-]?count|author|hotkey|keyboard|monkey|hockey|donkey|turkey)\b)((?:access[-_]?token|refresh[-_]?token|api[-_]?key|token|secret|password|passwd|pwd|hwid|session|cookie|jwt|ключ\s+лицензии|пароль|токен|секрет|пинкод)\s+)(?!(?:is|count|expired|invalid|missing|required|для|не|и)(?:\s|$|[,.;]))[^\s"',;&}]+/gi,
        '$1[скрыто]',
      )
      // DH0224D17-ZME08 sweep: пробельные подписи секретов.
      .replace(
        /(?<![A-Za-z0-9_-])(api[_-]?key|client[_-]?secret|private[_-]?key|auth|session|cookie|jwt|credential|hwid|application[_-]?id|license[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|passphrase|bearer)(\s+(?:is|это)\s+|\s+)(?!(?:required|needed|invalid|missing|expired|not|no|unknown|hidden|true|false|yes|count|status|type|enabled|disabled|active|inactive|valid|strong|weak|new|old|current|не|нет|требуется|истёк|истек)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu,
        '$1$2[скрыто]',
      )
      // KY02-230: пароль в userinfo может содержать @ — маскируем до последнего @ хоста.
      .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/]*@/gi, '$1[скрыто]@')
  ); // DH2226D16-ZJR sweep
}
function safeSlice(v, max) {
  // KY12-230: отрицательный/NaN кап — пустая строка явно.
  if (typeof max !== 'number' || !Number.isFinite(max) || max <= 0) return '';
  const str = String(v).slice(0, Math.floor(max));
  // IY24-230: не режем суррогатную пару пополам.
  return /[\ud800-\udbff]$/.test(str) ? str.slice(0, -1) : str;
}
const TS_MIN = 946684800000;
const TS_MAX = 4102444800000;
function validTs(v) {
  /* П26EF-UK08: бой из далёкого будущего — не факт архива. */
  return typeof v === 'number' &&
    Number.isFinite(v) &&
    v >= TS_MIN &&
    v <= Math.min(TS_MAX, Date.now() + 86400000)
    ? Math.floor(v)
    : null;
}
function canonArena(v) {
  // DH1549-JN08: один кап arena id — 19 цифр строкой, как парсер (EM14).
  if (typeof v === 'bigint') return v > 0n && v <= 9999999999999999999n ? String(v) : null;
  if (typeof v === 'number') {
    return Number.isSafeInteger(v) && v > 0 ? String(v) : null;
  }
  if (typeof v === 'string' && /^\d{1,19}$/.test(v.trim())) {
    const t = v.trim().replace(/^0+/, '');
    return t ? t : null;
  }
  return null;
}
function canonHash(v) {
  return typeof v === 'string' && /^[0-9a-fA-F]{64}$/.test(v) ? v.toLowerCase() : null;
}
function canonTankId(v) {
  // П28MU28-MU03: один кап танка для числа/строки/BigInt — кап парсера
  // 100000000; строка из 19 цифр больше не обходит числовую проверку.
  if (typeof v === 'number') return validIntIn(v, 1, 100000000);
  const t = typeof v === 'bigint' ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (!/^\d{1,19}$/.test(t)) return null;
  const n = BigInt(t);
  return n >= 1n && n <= 100000000n ? Number(n) : null;
}
function safeReplayBaseName(v) {
  // П28MU28-MU04/MU07: на границах хранения/возврата — только basename
  // без пути пользователя, ADS-хвоста, NUL/контролей и секрета в имени.
  if (typeof v !== 'string' || !v) return null;
  // Кап до скраба: гигантское имя не платит regex-цепочку ради 255 символов.
  let rawName = v;
  const nulAt = rawName.indexOf('\0');
  if (nulAt >= 0) rawName = rawName.slice(0, nulAt);
  const sepAt = Math.max(rawName.lastIndexOf('/'), rawName.lastIndexOf('\\'));
  if (sepAt >= 0) rawName = rawName.slice(sepAt + 1);
  const colonAt = rawName.indexOf(':');
  if (colonAt >= 0) rawName = rawName.slice(0, colonAt);
  if (rawName.length > 1024) {
    const extTail = /\.wotbreplay$/i.test(rawName) ? rawName.slice(-11) : '';
    rawName = rawName.slice(0, 768) + extTail;
  }
  // Обычное имя реплея без подписей секретов — без regex-цепочки скраба.
  if (
    rawName.length <= 255 &&
    /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(rawName) &&
    !/(token|secret|password|passwd|key|auth|session|cookie|bearer|jwt|credential|login|code|pin|otp)/i.test(
      rawName,
    ) &&
    !/[. ]$/.test(rawName)
  ) {
    const fastStem = rawName
      .replace(/\.wotbreplay$/i, '')
      .split('.')[0]
      .toLowerCase();
    if (
      fastStem &&
      !['con', 'prn', 'aux', 'nul', 'conin$', 'conout$', 'clock$'].includes(fastStem) &&
      !/^(com|lpt)[0-9]$/.test(fastStem)
    )
      return rawName;
  }
  const base = rawName.replace(/[\p{Cc}\p{Cf}]/gu, '');
  const ext = /\.wotbreplay$/i.test(base) ? base.slice(-11) : '';
  const stem = ext ? base.slice(0, -11) : base;
  const cleanStem = safeSlice(scrubSecretText(stem).trim(), 255 - ext.length).replace(
    /[. ]+$/,
    '',
  ); /* DH1334D16-ZDL07 хвост точки/пробела Windows срезает сам — имя не должно на него опираться */
  if (!cleanStem) return null; /* DH1334D16-ZDL07 пустой stem — не '.wotbreplay' */
  const reservedStem = cleanStem
    .split('.')[0]
    .replace(/[. ]+$/, '')
    .toLowerCase()
    .replace(/¹/g, '1')
    .replace(/²/g, '2')
    .replace(/³/g, '3'); /* DH1334D16-ZDL07 */
  if (
    ['con', 'prn', 'aux', 'nul', 'conin$', 'conout$', 'clock$'].includes(reservedStem) ||
    /^(com|lpt)[0-9]$/.test(reservedStem)
  )
    return null; /* DH1334D16-ZDL07 зарезервированное имя устройства Windows с любым расширением */
  return cleanStem + ext;
}
function validIntIn(v, min, max) {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max ? v : null;
}
function candidateReplayDirs(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const envRaw = safeGet(o, 'env');
  const env = envRaw && typeof envRaw === 'object' ? envRaw : {};
  // IY15/IY16-230: база — только абсолютная строка (диск или UNC);
  // не-строки/относительные env не дают относительных кандидатов,
  // UNC-префикс \\server\\share при склейке сохраняется.
  // KI15-230: база с сегментом '..' — не база: env не уводит поиск
  // реплеев за пределы профиля (C:\Users\..\..\evil).
  const absBase = (v) =>
    typeof v === 'string' &&
    v.length <= 1024 &&
    // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие в базе запрещены намеренно
    !/[\u0000-\u001f\u007f]/.test(v) &&
    (/^[A-Za-z]:[\\/]/.test(v) || /^\\\\[^\\/]+[\\/][^\\/]+/.test(v)) &&
    !/(^|[\\/])\.\.([\\/]|$)/.test(v) &&
    // ADS-двоеточие в сегменте после буквы диска/UNC — не база.
    !v
      .replace(/^[A-Za-z]:/, '')
      .replace(/^\\\\[^\\/]+[\\/][^\\/]+/, '')
      .includes(':')
      ? v.replace(/[\\/]+$/, '')
      : '';
  const join = (...parts) => {
    const clean = parts.filter((x) => typeof x === 'string' && x);
    if (!clean.length) return '';
    const unc = /^\\\\/.test(clean[0]);
    const body = clean
      .map((x, i) => (i === 0 ? x.replace(/^\\\\/, '') : x))
      .join('\\')
      .replace(/\\+/g, '\\')
      .replace(/\//g, '\\');
    return (unc ? '\\\\' : '') + body;
  };
  const home = absBase(safeGet(env, 'USERPROFILE')) || absBase(safeGet(o, 'home'));
  const docs = absBase(safeGet(o, 'documents')) || (home ? join(home, 'Documents') : '');
  const local =
    absBase(safeGet(env, 'LOCALAPPDATA')) || (home ? join(home, 'AppData', 'Local') : '');
  const roaming =
    absBase(safeGet(env, 'APPDATA')) || (home ? join(home, 'AppData', 'Roaming') : '');
  const programFiles = absBase(safeGet(env, 'ProgramFiles(x86)')) || 'C:\\Program Files (x86)';
  const raw = [
    docs && join(docs, 'World of Tanks Blitz', 'replays'),
    home && join(home, 'Saved Games', 'World of Tanks Blitz', 'replays'),
    local && join(local, 'World of Tanks Blitz', 'replays'),
    roaming && join(roaming, 'World of Tanks Blitz', 'replays'),
    'C:\\Games\\World_of_Tanks_Blitz\\replays',
    join(programFiles, 'Steam', 'steamapps', 'common', 'World of Tanks Blitz', 'replays'),
    docs && join(docs, 'World of Tanks Blitz'),
  ];
  const seen = new Set();
  return raw.filter((x) => {
    if (!x) return false;
    const k = x.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
function scanReplays(fs, dir) {
  // DH1029-EW02 число + свежесть
  try {
    // IY17-230: считаем только файлы: каталог с именем *.wotbreplay
    // реплеем не является. Dirent из withFileTypes, иначе statSync;
    // без способа проверить тип имя не засчитываем (fail-closed).
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    if (!Array.isArray(entries)) return { count: -1, newestAt: null };
    let n = 0;
    let newestAt = null;
    // П28MU28-MU08: бюджет скана — первые 10000 записей папки; огромная
    // папка не держит синхронный скан пропорционально числу записей.
    const truncated = entries.length > 10000;
    for (const entry of entries.slice(0, 10000)) {
      try {
        const name = typeof entry === 'string' ? entry : safeGet(entry, 'name');
        if (typeof name !== 'string' || !name.toLowerCase().endsWith('.wotbreplay')) continue;
        let isFile = null;
        if (entry && typeof entry === 'object' && typeof safeGet(entry, 'isFile') === 'function') {
          isFile = entry.isFile();
        } else if (fs && typeof fs.statSync === 'function') {
          const st = fs.statSync(String(dir).replace(/[\\/]+$/, '') + '/' + name);
          isFile = st && typeof st.isFile === 'function' ? st.isFile() : null;
        }
        // JR25: симлинк на файл — реплей; битый симлинк — нет.
        if (isFile !== true && entry && typeof entry === 'object') {
          try {
            if (entry.isSymbolicLink())
              isFile =
                fs && typeof fs.statSync === 'function'
                  ? fs.statSync(String(dir).replace(/[\\/]+$/, '') + '/' + name).isFile()
                  : true;
          } catch (_e2) {
            isFile = false;
          }
        }
        if (isFile === true) {
          n++;
          if (n < 10000 && fs && typeof fs.statSync === 'function') {
            try {
              const st2 = fs.statSync(String(dir).replace(/[\\/]+$/, '') + '/' + name);
              const mt =
                st2 && typeof st2.mtimeMs === 'number' && Number.isFinite(st2.mtimeMs)
                  ? st2.mtimeMs
                  : null;
              if (mt != null && (newestAt == null || mt > newestAt)) newestAt = mt;
            } catch (_e3) {
              if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e3);
              /* свежесть неизвестна — тай-брейк по числу */
            }
          }
        }
      } catch (_e) {
        n += 0;
      }
    }
    return { count: n, newestAt, truncated };
  } catch (_e) {
    return { count: -1, newestAt: null }; // папки нет / нет доступа — честно -1, не 0
  }
}
function detectReplayDir(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const fs = safeGet(o, 'fs');
  // KI14-230: кандидаты дедуплицируются (без учёта регистра, как в
  // candidateReplayDirs) и капятся 16 — 1000 одинаковых путей не
  // дают 1000 синхронных readdirSync.
  const seenCand = new Set();
  const candRaw = safeGet(o, 'candidates');
  const candidates = (Array.isArray(candRaw) ? candRaw : candidateReplayDirs(o))
    .filter((d) => {
      if (typeof d !== 'string' || !d || d.length > 1024) return false;
      const k = d.toLowerCase();
      if (seenCand.has(k)) return false;
      seenCand.add(k);
      return true;
    })
    .slice(0, 16);
  const checked = [];
  const done = (dir, replayCount, message) => ({ dir, replayCount, checked, message });
  let existingEmpty = null;
  let inaccessible = null; // П23AB-BT06: папка есть, но нет доступа != папки нет
  // DH1029-EW02: проверяем ВСЕХ кандидатов; побеждает самый свежий файл,
  // при равной/неизвестной свежести — большее число, затем порядок списка.
  const found = [];
  for (const dir of candidates) {
    const scan = fs ? scanReplays(fs, dir) : { count: -1, newestAt: null, truncated: false };
    const n = scan.count;
    checked.push({ dir, replayCount: n, newestAt: scan.newestAt, truncated: !!scan.truncated });
    if (n > 0) found.push({ dir, count: n, newestAt: scan.newestAt, truncated: !!scan.truncated });
    if (n === 0 && !existingEmpty) existingEmpty = dir;
    if (n < 0 && !inaccessible && fs && typeof fs.existsSync === 'function') {
      try {
        if (fs.existsSync(dir)) inaccessible = dir;
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        /* нет доступа и к проверке */
      }
    }
  }
  if (found.length) {
    const best = found
      .slice()
      .sort((a, b) => (b.newestAt || -1) - (a.newestAt || -1) || b.count - a.count)[0];
    const others = found.filter((f) => f.dir !== best.dir);
    return done(
      best.dir,
      best.count,
      'Папка реплеев найдена: ' +
        best.dir +
        ' (файлов .wotbreplay: ' +
        (best.truncated ? 'не менее ' : '') +
        best.count +
        (best.truncated ? ', подсчёт ограничен первыми 10000 записями папки' : '') +
        ').' +
        (others.length
          ? ' Также найдены: ' +
            others.map((f) => f.dir + ' (' + f.count + ')').join(', ') +
            ' — выбрана папка с самыми свежими реплеями.'
          : ''),
    );
  }
  if (inaccessible && !existingEmpty)
    return done(
      null,
      -1,
      'Папка реплеев найдена, но нет доступа к ней: ' +
        inaccessible +
        '. Проверьте права доступа к папке — выбор той же папки вручную права не починит.',
    );
  if (existingEmpty)
    return done(
      existingEmpty,
      0,
      'Папка реплеев найдена, но пока пуста: ' +
        existingEmpty +
        '. Включите запись реплеев в настройках игры — новые бои подхватятся сами.',
    );
  return done(
    null,
    0,
    'Папка реплеев игры не найдена автоматически (проверено путей: ' +
      checked.length +
      '). Выберите папку вручную кнопкой «Выбрать папку…» или перетащите файлы .wotbreplay в окно.',
  );
}
const MAX_DROP_FILES = 5000;
const MAX_DROP_DEPTH = 12; // П23S-BD08: архив год/месяц/режим/танк/подпапка глубже 4; от перебора защищает бюджет скана
const MAX_DROP_SCAN = 20000; // C-230: бюджет stat при драге огромной папки
const MAX_REPLAY_FILE_BYTES = 64 * 1024 * 1024; // ФF-230: кап парсера, до readFileSync
// П23S-BD06: Windows-алиасы имени — хвостовые точки/пробелы каждого
// сегмента ОС игнорирует (y.wotbreplay. — тот же файл), а двоеточие в
// сегменте (кроме буквы диска) — NTFS ADS (x.txt:evil.wotbreplay —
// чужой поток данных, не реплей). Нормализуем до проверки расширения.
function stripWinLongPathPrefix(x) {
  const str = String(x);
  if (/^\\\\\?\\UNC\\/i.test(str)) return '\\\\' + str.slice(8);
  if (/^\\\\\?\\/.test(str)) return str.slice(4);
  return str;
}
function normalizeWinReplayPath(x) {
  // DH1029-EW03: префикс \\?\ сохраняем для открытия, нормализуем остаток.
  const raw = String(x);
  const prefix = /^\\\\\?\\UNC\\/i.test(raw)
    ? raw.slice(0, 8)
    : /^\\\\\?\\/.test(raw)
      ? raw.slice(0, 4)
      : '';
  if (prefix) return raw; // ПDH0144D16-TD04: под \\?\ хвостовые точки/пробелы сегментов значимы — не нормализуем
  const str = raw;
  const drive = /^[A-Za-z]:/.test(str) ? str.slice(0, 2) : '';
  const rest = drive ? str.slice(2) : str;
  const parts = rest.split(/([\\/])/).map((seg) => {
    if (seg === '\\' || seg === '/' || seg === '.' || seg === '..') return seg;
    return seg.replace(/[. ]+$/, '');
  });
  return prefix + drive + parts.join('');
}
function replayPathHasAds(x) {
  const str = stripWinLongPathPrefix(x).replace(/^[A-Za-z]:/, ''); // DH1029-EW03
  return str.split(/[\\/]/).some((seg) => seg.includes(':'));
}
// П23S-BD04: асинхронный скан для main-процесса: синхронные
// stat/readdir/readFile на мёртвом UNC/медленном диске вешали main
// (трей, виджет, IPC, watchdog) на SMB-таймауты. Здесь каждая операция
// — fs.promises с таймаутом: main не блокируется, недоступный ресурс
// честно уходит в ignored по истечении таймаута.

// DH0904-DB05: общий ключ алиасов пути для синхронного и асинхронного
// скана: регистр, слеши и ./.. — один файл, а не два.
function canonReplayPathKey(x) {
  const norm = stripWinLongPathPrefix(x).replace(/\//g, '\\'); // DH1029-EW03 один ключ с обычным путём
  const unc = /^\\\\/.test(norm);
  const drive = /^[A-Za-z]:/.test(norm) ? norm.slice(0, 2).toLowerCase() : '';
  const rest = drive ? norm.slice(2) : unc ? norm.slice(2) : norm;
  const rooted = rest.startsWith('\\');
  const parts = [];
  for (const raw of rest.split('\\')) {
    if (!raw || raw === '.') continue;
    if (raw === '..') {
      // ПDH0144D16-TD05: UNC хост+шара — неизменяемый корень, .. выше шары не поднимается.
      if (parts.length > (unc ? 2 : 0) && parts[parts.length - 1] !== '..') parts.pop();
      else if (!drive && !rooted && !unc) parts.push('..');
      continue;
    }
    parts.push(raw.toLowerCase());
  }
  return (unc ? '\\\\' : drive + (rooted ? '\\' : '')) + parts.join('\\');
}

async function collectReplayPathsAsync(paths, fs, opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const timeoutMs =
    typeof o.timeoutMs === 'number' && o.timeoutMs > 0 ? Math.min(o.timeoutMs, 60000) : 10000;
  const fsp = fs && fs.promises ? fs.promises : null;
  if (!fsp)
    return { files: [], ignored: Array.isArray(paths) ? paths.length : 0, truncatedDirs: 0 };
  const totalMs =
    typeof o.totalTimeoutMs === 'number' && o.totalTimeoutMs > 0
      ? Math.min(o.totalTimeoutMs, 300000)
      : timeoutMs * 2; /* DH2310D16-ZKG14 суммарный дедлайн скана, не сумма таймаутов файлов */
  const deadlineAt = Date.now() + totalMs; /* DH2310D16-ZKG14 */
  const withTimeout = (promise) => {
    let t = null; /* DH1334D16-ZDL08 тот же класс: таймер скана снимается */
    const remainMs = Math.max(
      0,
      Math.min(timeoutMs, deadlineAt - Date.now()),
    ); /* DH2310D16-ZKG14 */
    return Promise.race([
      promise,
      new Promise((_resolve, reject) => {
        t = setTimeout(() => reject(new Error('replay scan timeout')), remainMs);
        if (t && typeof t.unref === 'function') t.unref();
      }),
    ]).finally(() => clearTimeout(t));
  };
  const files = [];
  const seen = new Set();
  let ignored = 0;
  let scanned = 0;
  let truncatedDirs = 0;
  const push = (x, st) => {
    const key = canonReplayPathKey(x); // DH0904-DB05
    if (seen.has(key)) return;
    seen.add(key);
    const mt =
      st && typeof st.mtimeMs === 'number' && Number.isFinite(st.mtimeMs)
        ? st.mtimeMs
        : st && st.mtime instanceof Date
          ? st.mtime.getTime()
          : 0;
    files.push({ x, mt }); // DH0949D16-ZAI03 кандидаты с mtime, кап — новейшие
  };
  const walk = async (rawX, depth, isTop) => {
    const x = normalizeWinReplayPath(rawX);
    if (scanned >= MAX_DROP_SCAN) {
      ignored++;
      return;
    }
    scanned++;
    try {
      const lst = typeof fsp.lstat === 'function' ? await withTimeout(fsp.lstat(x)) : null;
      const st = await withTimeout(fsp.stat(x));
      // П25BX-NY03: вложенный symlink (папка И файл) не собирается —
      // цель ссылки вне брошенной папки, включая сетевую, не читается.
      // Явно брошенный верхний уровень — выбор пользователя, как прежде.
      if (lst && typeof lst.isSymbolicLink === 'function' && lst.isSymbolicLink() && !isTop) {
        ignored++;
        return;
      }
      const isDir = st && typeof st.isDirectory === 'function' ? st.isDirectory() : false;
      if (isDir) {
        if (depth > MAX_DROP_DEPTH) {
          ignored++;
          truncatedDirs++;
          return;
        }
        let names = [];
        try {
          names = await withTimeout(fsp.readdir(x));
        } catch (_e) {
          ignored++;
          return;
        }
        const list = Array.isArray(names) ? names : [];
        for (let i = 0; i < list.length; i++) {
          if (scanned >= MAX_DROP_SCAN) {
            ignored += list.length - i;
            break;
          }
          const name = typeof list[i] === 'string' ? list[i] : safeGet(list[i], 'name');
          if (
            typeof name !== 'string' ||
            !name ||
            name === '.' ||
            name === '..' ||
            /[\\/]/.test(name)
          ) {
            ignored++;
            continue;
          }
          await walk(String(x).replace(/[\\/]+$/, '') + '/' + name, depth + 1, false);
        }
        return;
      }
      const isFile = st && typeof st.isFile === 'function' ? st.isFile() : false;
      const sizeRaw = safeGet(st, 'size');
      const sizeOk =
        typeof sizeRaw === 'number' &&
        Number.isFinite(sizeRaw) &&
        sizeRaw >= 0 &&
        sizeRaw <= MAX_REPLAY_FILE_BYTES;
      if (
        isFile &&
        sizeOk &&
        !replayPathHasAds(x) &&
        String(x).toLowerCase().endsWith('.wotbreplay')
      )
        push(x, st);
      else ignored++;
    } catch (_e) {
      ignored++;
    }
  };
  const topPaths = Array.isArray(paths) ? paths : []; /* DH2310D16-ZKG14 */
  const topLenRaw = safeGet(topPaths, 'length');
  const topLen = Number.isSafeInteger(topLenRaw) && topLenRaw > 0 ? topLenRaw : 0;
  const seenTop = new Set();
  for (let pi = 0; pi < topLen; pi++) {
    if (Date.now() >= deadlineAt) {
      ignored += topLen - pi;
      break;
    } /* DH2310D16-ZKG14 остаток честно ignored */
    const x = safeGet(topPaths, pi);
    if (typeof x === 'string' && x) {
      const topKey = canonReplayPathKey(normalizeWinReplayPath(x));
      if (seenTop.has(topKey)) {
        ignored++;
        continue;
      }
      seenTop.add(topKey);
      await walk(x, 0, true);
    } else ignored++;
  }
  let outFiles = files.map((f) => f.x);
  if (files.length > MAX_DROP_FILES) {
    const sorted = files
      .slice()
      .sort((a, b) => b.mt - a.mt || (a.x < b.x ? -1 : a.x > b.x ? 1 : 0));
    ignored += sorted.length - MAX_DROP_FILES;
    outFiles = sorted.slice(0, MAX_DROP_FILES).map((f) => f.x);
  }
  return { files: outFiles, ignored, truncatedDirs }; // DH0949D16-ZAI03 новейшие при капе
}
module.exports = {
  safeGet,
  scrubSecretText,
  safeSlice,
  validTs,
  canonArena,
  canonHash,
  canonTankId,
  safeReplayBaseName,
  validIntIn,
  candidateReplayDirs,
  detectReplayDir,
  MAX_DROP_FILES,
  MAX_DROP_DEPTH,
  MAX_DROP_SCAN,
  MAX_REPLAY_FILE_BYTES,
  normalizeWinReplayPath,
  replayPathHasAds,
  collectReplayPathsAsync,
  canonReplayPathKey,
};
