// content-tracing230.js — ПRUN8-230: contentTracing в диагностике.
// Чистый модуль без Electron: план записи трейса (категории, кап
// размера/длительности), валидация Chrome-trace JSON и чистка
// секретов перед evidence. Сам вызов Electron contentTracing
// (startRecording/stopRecording) делает main по этому плану — здесь
// он не имитируется. Трейс с ключами/путями пользователя в отчёт
// не уезжает: scrub обязателен, невалидный трейс — не зелёный.

const { bytesWord } = require('./delta-blockmap-core230.js'); // П28OH28
const TRACE_CATEGORIES = Object.freeze([
  'blink',
  'cc',
  'gpu',
  'ipc',
  'loading',
  'navigation',
  'renderer',
  'toplevel',
  'v8',
]);
const MAX_TRACE_BYTES = 32 * 1024 * 1024;
const MAX_TRACE_SECONDS = 120;
const MAX_TRACE_EVENTS = 2000000;

function tracingPlan(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const problems = [];
  const seconds =
    Number.isFinite(o.seconds) && o.seconds > 0 ? Math.min(o.seconds, MAX_TRACE_SECONDS) : 30;
  if (Number.isFinite(o.seconds) && o.seconds > MAX_TRACE_SECONDS) {
    problems.push('длительность трейса урезана капом ' + MAX_TRACE_SECONDS + ' с');
  }
  const requested =
    Array.isArray(o.categories) && o.categories.length ? o.categories : TRACE_CATEGORIES;
  const categories = requested.filter((c) => TRACE_CATEGORIES.includes(c));
  const dropped = requested.filter((c) => !TRACE_CATEGORIES.includes(c));
  if (dropped.length) problems.push('неизвестные категории отброшены: ' + dropped.join(', '));
  if (!categories.length) problems.push('нет ни одной валидной категории трейса');
  return {
    ok: categories.length > 0,
    problems,
    // Форма Electron contentTracing.startRecording(options).
    startOptions: {
      included_categories: categories,
      excluded_categories: ['*test*'],
      recording_mode: 'record-until-full',
    },
    seconds,
    maxBytes: MAX_TRACE_BYTES,
    stopNote:
      'contentTracing.stopRecording(path) в userData/diagnostics, затем ' +
      'validateTrace + scrubTraceText; сырой трейс в отчёт не прикладывать',
  };
}

// KPR1-TR: секрет прячется не только в key=value — colon-форма
// («password: значение», «api_key: значение») и JSON-форма
// («"token":"значение"», в т.ч. args события трейса после
// JSON.stringify) — тот же секрет. Один список сильных ключей на
// scrub и на hasSecretPattern, чтобы формы не расходились снова.
// Голый key в colon/JSON не трогаем: в трейсе это чаще имя клавиши
// или поля, а не секрет; в key=value он исторически скрывается.
const SECRET_KEY =
  'application[_-]?id|access[_-]?token|refresh[_-]?token|auth[_-]?token|auth|session[_-]?token|token|api[_-]?key|x-api-key|client[_-]?secret|private[_-]?key|licen[cs]e[_-]?key|password|passwd|pwd|secret|authorization|cookie|set-cookie';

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
  const hideZJR = (m, label, sep, v) => (keepZJR(v) ? m : label + sep + '<redacted>');
  return out
    .replace(
      /(?<![A-Za-z0-9_-])((?:seed|mnemonic|recovery)[-_ ]?phrase|mnemonic)(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)(?!(?:\[)?(?:скрыто|redacted|not\b|no\b|missing\b|empty\b))([^\r\n;]+)/gi,
      hideZJR,
    ) /* DH2306D16-ZKD01 фраза целиком, не первое слово */
    .replace(
      /(?<![A-Za-z0-9_-])((?:[A-Za-z][A-Za-z0-9_-]{0,32}[-_]?)?(?:latitude|longitude)(?:[-_]?(?:deg(?:rees)?|rad|value))?|gps[-_]?(?:lat|lon|lng)|(?:lat|lon|lng)[-_]?(?:deg(?:rees)?|rad))(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)-?\d{1,3}(?:[.,]\d+)?/gi,
      '$1$2<redacted>',
    )
    .replace(
      /(?<![A-Za-z0-9_-])(gps)(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)-?\d{1,3}[.,]\d+\s*[,; ]\s*-?\d{1,3}[.,]\d+/gi,
      '$1$2<redacted>',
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
/* DH2326D16-ZKJ01 голые формы основного scrub (JWT/email/IP/IBAN/
   userinfo/PEM) — trace-поверхность не слабее отчёта; имена событий
   и категорий трейса при этом не режутся. */
function hideBareTraceZKJ230(out) {
  return out
    .replace(
      /-----BEGIN [A-Z ]*(?:PRIVATE KEY|PGP)[A-Z ]*-----[\s\S]*?(?:-----END [A-Z ]*(?:PRIVATE KEY|PGP)[A-Z ]*-----|$)/gi,
      '[скрыто: ключ]',
    )
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^/@\s"']+@/gi, '$1[скрыто]@')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[скрыто: ключ]')
    .replace(
      /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63})+/g,
      '[скрыто: email]',
    )
    .replace(/\b[A-Za-z]{2}\d{2}(?: ?[A-Za-z0-9]{4}){2,7}(?: ?[A-Za-z0-9]{1,3})?\b/g, (m) =>
      m.replace(/ /g, '').length >= 15 ? '[скрыто: IBAN]' : m,
    )
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, (m, off, str) =>
      /(?:version|ver|версия|appVersion)["']?\s*[:=]?\s*["']?$/i.test(
        str.slice(Math.max(0, off - 24), off),
      )
        ? m
        : m.split('.').every((o) => +o <= 255)
          ? '[скрыто: ip]'
          : m,
    )
    .replace(
      /\[([0-9a-f]*:[0-9a-f:]+)\]|\b[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){2,7}\b|\b[0-9a-f]{0,4}::[0-9a-f:]*[0-9a-f]\b/gi,
      (m, g1) => {
        const v = g1 || m;
        return /[a-f]/i.test(v) || v.includes('::') ? (g1 ? '[[скрыто: ip]]' : '[скрыто: ip]') : m;
      },
    );
}
function scrubTraceText(text) {
  // biome-ignore format: компактная цепочка класса секретов
  return hideBareTraceZKJ230(hideLabelledZJR230(
    String(text == null ? '' : text)
      .replace(
        /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
        '$1=[скрыто]',
      ) // DH0814D16-ZD01 групповой ключ после подписи целиком, хвост групп не остаётся
      .replace(
        /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
        '[скрыто: ключ]',
      ) // DH0814D16-ZD01 голый групповой ключ целиком, паритет поверхностей
      .replace(/(?<![\p{L}])(пароль|пассфраза|секрет|password|passphrase|passwd)(\s+(?:это|is|є|це)\s+)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes)(?![\p{L}\d]))[^\r\n,;|&]+/giu, '$1$2<redacted>')
      .replace(/(?<![\p{L}])(private\s+key|secret\s+key|секретный\s+ключ|секретний\s+ключ|pin[-\s]?(?:к[oо]д|kod)|пин[-\s]?(?:к[oо]д|kod)|pin\s+code)(\s+(?:это|is)\s+|\s*[:=]\s*|\s+)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1$2<redacted>')
      .replace(/(?<![\p{L}])(к[oо]д|code)(\s*[:=]\s*|\s+)(\d{4,12})(?!\d)/giu, '$1$2<redacted>')
      .replace(/(?<![\p{L}])(пароль|пассфраза|секрет|password|passphrase|passwd)((?:\s+(?:от|для|доступа|активации|лицензии|пользователя|аккаунта|игрока|входа|сети|почты|приложения|доступу|активації|ліцензії|акаунта|гравця)){0,2})(\s+)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes|от|для|доступа|активации|лицензии|пользователя|аккаунта|игрока|входа|сети|почты|приложения|доступу|активації|ліцензії|акаунта|гравця|танка|ошибки|это|is|к|до|у|в|на|от|для|по|с|за|из|о|об)(?![\p{L}\d]))[^\r\n,;|&]+/giu, '$1$2$3<redacted>')
      .replace(/(?<![\p{L}])(логин|токен|ключ|login|username|token)((?:\s+(?:от|для|доступа|активации|лицензии|пользователя|аккаунта|игрока|входа|сети|почты|приложения|доступу|активації|ліцензії|акаунта|гравця|wg|wargaming|api|ssh)){0,2})(\s+(?:это|is)\s+|\s*[:=]\s*|\s+)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes|от|для|доступа|активации|лицензии|пользователя|аккаунта|игрока|входа|сети|почты|приложения|доступу|активації|ліцензії|акаунта|гравця|танка|ошибки|это|is|к|до|у|в|на|от|для|по|с|за|из|о|об)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1$2$3<redacted>')
      .replace(/(?<![A-Za-z0-9_-])(api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|passphrase|private[_-]?key|credential|auth|cookie|session|bearer|jwt|licen[cs]e(?:[_-]?key)?|pin|otp)(\s*[:=]\s*)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1$2<redacted>') // ПDH0426D16-UZ02/UZ05 sweep трейса
      .replace(/([A-Za-z]:\\Users\\)[^\\/\s"']+/gi, '$1<user>')
      .replace(/\/(home|Users)\/[^/\s"']+/g, '/$1/<user>')
      // Authorization/Cookie: значение многословное (Bearer …, a=b; c=d) —
      // прячем до конца строки, а не первое слово.
      .replace(/\b(authorization|cookie|set-cookie)\s*:\s*[^\n\r]+/gi, '$1: <redacted>')
      // JSON-форма с кавычками любого вида и без кавычек у значения.
      .replace(
        new RegExp(
          '(["\'])(' + SECRET_KEY + ')\\1\\s*:\\s*(?:"[^"]*"|\'[^\']*\'|[^\\s,}\\]]+)',
          'gi',
        ),
        '$1$2$1:"<redacted>"',
      )
      // Colon-форма: password: значение / api_key: "значение".
      .replace(
        new RegExp(
          '\\b(' + SECRET_KEY + ')\\s*:\\s*(?:"[^"]*"|\'[^\']*\'|[^\\s,;}\\]"\'<>]+)',
          'gi',
        ),
        '$1: <redacted>',
      )
      // Equals-форма, включая значение в кавычках.
      .replace(
        new RegExp(
          '\\b(' + SECRET_KEY + '|key)\\s*=\\s*(?:"[^"]*"|\'[^\']*\'|[^\\s&"\'<>]+)',
          'gi',
        ),
        '$1=<redacted>',
      )
  )); // DH2226D16-ZJR sweep + DH2326D16-ZKJ01
}

function hasSecretPattern(text) {
  const s = String(text == null ? '' : text);
  // Значение <redacted> — уже скрыто, не секрет; пустое/null — не секрет.
  const value =
    '(?![\\s"\']*<redacted>)(?![\\s"\']*(?:null|undefined|true|false)\\b)[^\\s,;}\\]"\'<>]+';
  return (
    new RegExp(
      '\\b(?:' + SECRET_KEY + '|key)\\s*=\\s*(?:"[^"]+"|\'[^\']+\'|' + value + ')',
      'i',
    ).test(s) ||
    new RegExp(
      '["\'](?:' +
        SECRET_KEY +
        ')["\']\\s*:\\s*(?:"(?!<redacted>)[^"]+"|\'(?!<redacted>)[^\']+\'|' +
        value +
        ')',
      'i',
    ).test(s) ||
    new RegExp(
      '\\b(?:' +
        SECRET_KEY +
        ')\\s*:\\s*(?:"(?!<redacted>)[^"]+"|\'(?!<redacted>)[^\']+\'|' +
        value +
        ')',
      'i',
    ).test(s) ||
    /[A-Za-z]:\\Users\\(?!<user>)[^\\/\s"']+/i.test(s) ||
    hideBareTraceZKJ230(s) !== s /* DH2326D16-ZKJ01 голые формы — секрет и для validateTrace */
  );
}

// Chrome trace: {traceEvents:[{name,cat,ph,ts,...}]} или голый массив.
function validateTrace(input, byteLength) {
  const problems = [];
  let data = input;
  if (typeof input === 'string') {
    try {
      data = JSON.parse(input);
    } catch (e) {
      return { ok: false, problems: ['трейс не JSON: ' + e.message], events: 0 };
    }
  }
  const events = Array.isArray(data)
    ? data
    : data && Array.isArray(data.traceEvents)
      ? data.traceEvents
      : null;
  if (!events) return { ok: false, problems: ['нет traceEvents — это не Chrome trace'], events: 0 };
  if (!events.length) problems.push('трейс пуст — запись не состоялась');
  if (events.length > MAX_TRACE_EVENTS) {
    problems.push('событий больше капа ' + MAX_TRACE_EVENTS + ': ' + events.length);
  }
  if (Number.isFinite(byteLength) && byteLength > MAX_TRACE_BYTES) {
    problems.push(
      'трейс ' + byteLength + ' ' + bytesWord(byteLength) + ' выше капа ' + MAX_TRACE_BYTES,
    ); // П28OH28
  }
  let named = 0;
  let timed = 0;
  const cats = new Set();
  const n = Math.min(events.length, MAX_TRACE_EVENTS);
  for (let i = 0; i < n; i++) {
    const ev = events[i];
    if (!ev || typeof ev !== 'object') continue;
    if (typeof ev.name === 'string' && ev.name) named++;
    if (Number.isFinite(ev.ts)) timed++;
    if (typeof ev.cat === 'string') {
      for (const c of ev.cat.split(',')) cats.add(c.trim());
    }
  }
  if (events.length && named === 0) problems.push('ни одного события с именем');
  if (events.length && timed === 0) problems.push('ни одного события с ts — длительности не снять');
  const raw = typeof input === 'string' ? input : JSON.stringify(data);
  if (hasSecretPattern(raw)) {
    problems.push('в трейсе секреты/пути пользователя — нужен scrubTraceText до evidence');
  }
  return {
    ok: problems.length === 0,
    problems,
    events: events.length,
    namedEvents: named,
    timedEvents: timed,
    categories: [...cats].sort(),
  };
}

// ПRUN8: секция диагностики — доступен ли Electron contentTracing и
// какой план записи применится; сам трейс по умолчанию не пишется.
function tracingSection(state) {
  const available = !!(state && state.available === true);
  const plan = tracingPlan({});
  return {
    status: null,
    available,
    detail: available
      ? 'contentTracing доступен: план ' +
        plan.startOptions.included_categories.length +
        ' категорий, кап ' +
        plan.seconds +
        ' с / ' +
        Math.round(plan.maxBytes / 1048576) +
        ' МБ, scrub секретов обязателен до evidence.'
      : 'contentTracing недоступен в этой среде — трейс не запишется, диагностика честно без него.',
  };
}

module.exports = {
  TRACE_CATEGORIES,
  MAX_TRACE_BYTES,
  MAX_TRACE_SECONDS,
  MAX_TRACE_EVENTS,
  tracingPlan,
  scrubTraceText,
  hasSecretPattern,
  validateTrace,
  tracingSection,
};
