// self-check-helpers-core230.js — 2.3.0 headroom-распил: общие
// хелперы isNum/isPlainObj/safeGetSC, срез секретов
// scrubTrendMessage и compactDetail вынесены дословно из
// self-check-core2.js (599 строк) ради запаса ≤560, без изменения
// поведения; self-check-core2.js реэкспортирует прежним API (===).

const DiagScrubXI = require('./diagnostics-scrub230.js'); // основной scrub, не слабая копия: все вызывающие scrubTrendMessage
function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}
function isPlainObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function safeGetSC(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch {
    return undefined;
  }
}
// ПСЕКР230: message тренда не уходит сырым (token=… и т.п.).
function scrubTrendMessage(text) {
  let raw;
  try {
    raw = String(text == null ? '' : text);
  } catch {
    return '[скрыто]';
  }
  try {
    raw = DiagScrubXI.scrubText(raw.slice(0, 2000), []);
  } catch {
    return '[скрыто]'; // основной scrub упал — fail-closed, не сырой текст
  }
  // biome-ignore format: компактная цепочка класса секретов
  return (
    // FW14-230: вход ограничен до regex-цепочки (выход всё равно
    // режется до 300): email-regex на 50k символов был квадратичным.
    raw
      .slice(0, 2000)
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
      .replace(/(?<![A-Za-z0-9_-])(api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|passphrase|private[_-]?key|credential|auth|cookie|session|bearer|jwt|licen[cs]e(?:[_-]?key)?|pin|otp)(\s*[:=]\s*)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1$2[скрыто]') // ПDH0426D16-UZ02/UZ05 sweep самодиагностики
      // KV01-230: PEM-блок и Authorization любого схема-токена
      // (Basic/Digest/Token), а не только Bearer.
      .replace(
        /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
        '[скрыто: ключ]',
      )
      .replace(/(Authorization\s*[:=]\s*(?:Basic|Bearer|Digest|Token)?\s*)\S+/gi, '$1[скрыто]')
      .replace(/(Basic\s+)[A-Za-z0-9+/=]+/gi, '$1[скрыто]')
      // KV01-230: пароль-фраза без кавычек — до конца строки целиком,
      // а не первое слово (correct horse battery).
      .replace(
        /\b(password|passwd|passphrase|pwd)(["']?\s*(?:[:=]|->|=>)\s*)(?:"[^"]*"|'[^']*'|[^\r\n]+)/gi,
        '$1=[скрыто]',
      )
      // EQ24: JWT без Bearer и цитированный "apiKey": "..." — секреты.
      .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[скрыто]')
      .replace(
        /(["']?(?<![A-Za-z0-9_-])(?!(?:author|token[_-]?count|hotkey)["']?\s*[:=])[A-Za-z0-9_-]{0,64}(?:token|key|auth|password|secret|cookie|session|bearer|jwt|license|passphrase|passcode|csrf|hmac|mnemonic|signature|salt|pin|otp|webhook|client[_-]?assertion|private[_-]?key|api[_-]?key|application_id|access_token)[A-Za-z0-9_-]{0,64}["']?\s*[:=]\s*["'])[^"']*(["'])/gi, // KX16-230
        '$1[скрыто]$2',
      )
      .replace(
        /(?<![A-Za-z0-9_-])(?!(?:author|token[_-]?count|hotkey)["']?\s*[:=])([A-Za-z0-9_-]{0,64}(?:token|key|auth|password|secret|cookie|session|bearer|jwt|license|passphrase|passcode|csrf|hmac|mnemonic|signature|salt|pin|otp|webhook|client[_-]?assertion|private[_-]?key|api[_-]?key|application_id|access_token)[A-Za-z0-9_-]{0,64})["']?\s*[:=]\s*["']?[^\s"',;&}]+/gi,
        '$1=[скрыто]',
      )
      // JX17-230: голый ключ лицензии и UUID в detail не уходят в промпт.
      .replace(/\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b/gi, '[скрыто: ключ]')
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '[скрыто: id]')
      .replace(/(Bearer\s+)\S+/gi, '$1[скрыто]')
      .replace(/[0-9a-f]{32,}/gi, '[скрыто]')
      .replace(/[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,255}\.[A-Za-z]{2,24}/g, '[скрыто: email]')
      .replace(/([\\/]Users[\\/])[^\\/\s"']+/g, '$1[пользователь]')
      .replace(/\/(home|Users)\/[^/\s"']+/g, '/$1/[пользователь]')
      .replace(/\/(root|tmp|var|etc)\/[^\s"']*/g, '[путь]')
      .slice(0, 300)
      .replace(/[\ud800-\udbff]$/, '') /* DH1859D16-ZGZ06 */
  );
}
// ---------- 2. «Объясни диагноз» ----------
function compactDetail(text, scrubText) {
  let out;
  try {
    out = String(text || '');
  } catch {
    return '[скрыто]';
  }
  // KV02-230: без явного scrubText секреты всё равно режутся
  // дефолтным scrubTrendMessage, а не уходят сырыми.
  if (typeof scrubText !== 'function') {
    out = scrubTrendMessage(out);
  } else {
    try {
      const scrubbed = scrubText(out);
      out = typeof scrubbed === 'string' ? scrubbed : '[скрыто]';
    } catch {
      out = '[скрыто]'; // scrub упал — не отдаём сырой текст наружу
    }
  }
  // Никаких сырых логов: максимум 12 строк, без таймстемпов и UUID.
  out = out
    .slice(0, 10000)
    .replace(
      /\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?\b/g,
      '[время]',
    )
    .replace(/\b\d{2}\.\d{2}\.\d{4}[, ]+\d{2}:\d{2}(:\d{2})?\b/g, '[время]')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '[id]')
    .split('\n')
    .slice(0, 12)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  return out.slice(0, 500).replace(/[\ud800-\udbff]$/, ''); /* DH1859D16-ZGZ06 */
}

module.exports = { isNum, isPlainObj, safeGetSC, scrubTrendMessage, compactDetail };
