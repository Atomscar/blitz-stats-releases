// obs-card.js — карточка боя SVG 1200x630 и строгие числовые/текстовые помощники OBS-оверлея (вынесено из obs-overlay.js ради ratchet ≤600). Нет данных — null и «—», не 0; невозможное — null, не кламп.
// ПKPR3-1-остаток: строгие парсеры даты/исхода/win живут в strict-num230.js (там же validDateStr/strictIsoMs), здесь реэкспорт прежним API ради ratchet ≤600.
const { isoOrNull, normalizeResult, parseWinBool } = require('./strict-num230.js');

function strictNum(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
// Отрицательное/дробный счётчик — невозможное, честный null.
function nonNeg(v) {
  const n = strictNum(v);
  return n == null || n < 0 ? null : n;
}
function countOrNull(v) {
  const n = strictNum(v);
  return n == null || n < 0 || !Number.isInteger(n) ? null : n;
}
function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function cleanText(v, max) {
  if (typeof v !== 'string') return '';
  // ПAZ230 (AZ11): max валидируем; дефолт 80 только при undefined.
  const limit =
    max === undefined
      ? 80
      : typeof max === 'number' && Number.isFinite(max) && max > 0
        ? Math.floor(max)
        : 0;
  if (limit === 0) return '';
  // JP20-230: скан останавливается на limit графем; невидимый префикс не съедает лимит.
  // ПDH0859-WP05: кап по графемам — флаг/ZWJ-семья/combining не делятся,
  // ZWJ/VS внутри видимой графемы сохраняются, одинокие невидимки режутся.
  const bad = (code, ch) =>
    code === 0x034f ||
    (code >= 0x180b && code <= 0x180f) ||
    (code >= 0xfe00 && code <= 0xfe0f) ||
    code === 0x17b4 ||
    code === 0x17b5 ||
    (code >= 0xd800 && code <= 0xdfff) ||
    (code >= 0xe0000 && code <= 0xe007f) ||
    (code >= 0xe0100 && code <= 0xe01ef) ||
    (code >= 0x206a && code <= 0x206f) ||
    (code >= 0xfff0 && code <= 0xfff8) ||
    (code >= 0x1d173 && code <= 0x1d182) ||
    (code >= 0xfdd0 && code <= 0xfdef) ||
    code % 0x10000 >= 0xfffe ||
    /[\u00ad\u061c\u061d\u115f\u1160\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\u2800\u3164\ufeff\uffa0\ufff9-\ufffb\ufffe\uffff]/.test(
      ch,
    );
  let segments;
  try {
    segments = new Intl.Segmenter('ru', { granularity: 'grapheme' }).segment(v);
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    segments = [...v].map((segment) => ({ segment }));
  }
  const out = [];
  let used = 0;
  for (const part of segments) {
    const raw = part.segment;
    const pts = [...raw];
    const visible = pts.some(
      (ch) =>
        !bad(ch.codePointAt(0), ch) &&
        !/\s/.test(ch) &&
        ch.codePointAt(0) >= 32 &&
        !(ch.codePointAt(0) >= 127 && ch.codePointAt(0) <= 159),
    );
    const clean = visible
      ? pts
          .filter((ch) => {
            const c = ch.codePointAt(0);
            return (
              (pts.some((x) => {
                const xc = x.codePointAt(0);
                return xc >= 0x2000 && xc !== 0x200d && !(xc >= 0xfe00 && xc <= 0xfe0f);
              }) &&
                (c === 0x200d || (c >= 0xfe00 && c <= 0xfe0f))) ||
              !bad(c, ch)
            ); // П27GH-WP05 VS/ZWJ только в эмодзи-графеме, после буквы — невидимка GI08
          })
          .join('')
      : '';
    const isSpace =
      !clean &&
      pts.some((ch) => {
        const c = ch.codePointAt(0);
        return c < 32 || (c >= 127 && c <= 159) || /\s/.test(ch);
      });
    const piece = isSpace ? (out.length && out[out.length - 1] !== ' ' ? ' ' : '') : clean;
    if (piece) {
      const cost =
        [...piece].filter(
          (ch) => ch !== '\u200d' && !/[\ufe00-\ufe0f]/u.test(ch) && !/\p{M}/u.test(ch),
        ).length || 1; // П27GH-WP05 combining/VS/ZWJ кап не едят
      if (used + cost > limit) break;
      out.push(piece);
      used += cost;
      if (used === limit && piece !== ' ') break;
    }
  }
  while (out.length && out[out.length - 1] === ' ') out.pop();
  return out.join('');
}

// MAXR2-V01/V02/W02: секрет/путь не едет на стрим/Discord/в карточку: метки с =/:/is, омоглифы в метке, Windows/UNC/home-пути, JWT, userinfo.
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
  if (typeof v !== 'string') return '';
  // KPR3-230: zero-width/bidi в метке и fullwidth ＝/： не обходят scrub (класс GM01/GM02, поверхность obs-card/discord).
  let out = v
    .slice(0, 4096)
    .replace(
      /(?:[\u00ad\u061c\u061d\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]|[\ufe00-\ufe0f])/g,
      '',
    )
    .replace(/\uff1d/g, '=')
    .replace(/\uff1a/g, ':');
  // biome-ignore format: компактная цепочка класса секретов (второй секрет, связка это/is, фразовые подписи)
  out = out
    .replace(/(?<![\p{L}\d_-])((?:activation|redeem|gift|invite|promo|bonus)\s+(?:code|key)|key\s+activation|psk)(["']?\s*(?:[:=]|->|=>)\s*|\s+(?:is|это)\s+|\s+)(?!(?:required|needed|invalid|missing|expired|not|no|unknown|hidden|true|false|yes|не|нет|требуется|истёк|истек)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1$2[скрыто]') /* DH1419D16-ZDX01 подпись кода активации/погашения и psk */
    .replace(
      /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey|whiskey|jockey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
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
    .replace(/(?<![A-Za-z0-9_-])(api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|passphrase|private[_-]?key|credential|auth|cookie|session|bearer|jwt|licen[cs]e(?:[_-]?key)?)(\s*[:=]\s*)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1$2[скрыто]') /* DH2310D16-ZKF08 otp/pin любым разделителем, как форма с равенством */
    .replace(/(?<![A-Za-z0-9_-])((?:otp|pin)(?:[-_ ]?(?:code|код))?)(["']?\s*(?:[:=~#]|->|=>)\s*|\s+(?:is|это)\s+|\s+)(?!(?:неверн\p{L}*|не|нет|отсутству\p{L}*|пуст\p{L}*|требуется|ист[её]к\p{L}*|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|unknown|hidden|скрыто|redacted|count|length|status|type|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|entered|true|false|yes)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1$2[скрыто]'); // ПDH0426D16-UZ01/UZ02/UZ05 sweep поверхности карточки
  // DH0224D17-ZME08: пробельные подписи секретов — как Discord/OBS scrub.
  out = out.replace(
    /(?<![A-Za-z0-9_-])(api[_-]?key|client[_-]?secret|private[_-]?key|auth|session|cookie|jwt|credential|hwid|application[_-]?id|license[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|passphrase|bearer)(\s+(?:is|это)\s+|\s+)(?!(?:required|needed|invalid|missing|expired|not|no|unknown|hidden|true|false|yes|count|status|type|enabled|disabled|active|inactive|valid|strong|weak|new|old|current|не|нет|требуется|истёк|истек)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu,
    '$1$2[скрыто]',
  );
  out = out
    .replace(/\\[^\s\\]+(?:\\[^\s\\]*)+/g, '[скрыто]')
    .replace(/\b[A-Za-z]:\\[^\s"']+/g, '[скрыто]')
    // EX11-230 (остаток DS/HI): forward-slash Windows-путь и file:// скрабятся как обратные — C:/Users/<имя>/... не уезжает в карточку, на стрим и в Discord presence.
    .replace(/\bfile:\/\/[^\s"']+/gi, '[скрыто]')
    .replace(/\b[A-Za-z]:\/[^\s"']+/g, '[скрыто]')
    .replace(/(^|\s)\/\/[^\s/]+\/[^\s"']+/g, '$1[скрыто]')
    .replace(/(?:^|\s)(?:~|\/(?:home|Users))\/[^\s"']+/g, ' [скрыто]')
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, '$1[скрыто]@')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[скрыто]')
    .replace(
      /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)|https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/._-]{10,}|https:\/\/discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+|\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{8,}|\bsk-(?:proj-|or-v1-)?[A-Za-z0-9_-]{16,}|\bglpat-[A-Za-z0-9_-]{8,}|\bAKIA[0-9A-Z]{16}\b|\bxox[baprs]-[A-Za-z0-9-]{8,}|AIza[0-9A-Za-z_-]{16,}|\bgh[pousr]_[A-Za-z0-9]{16,}|\bgithub_pat_[A-Za-z0-9_]{16,}|\bnpm_[A-Za-z0-9]{16,}|\bpypi-[A-Za-z0-9_-]{16,}|\b\d{6,12}:AA[A-Za-z0-9_-]{16,}/gi,
      '[скрыто]',
    ); // П25CF-OX04 класс голых ключей
  /* DH1304D16-ZDC01/ZDC02 email, телефон и внешняя ссылка не едут на внешние поверхности (Discord/OBS/карточка) */
  out = out
    .replace(/[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,255}\.[A-Za-z]{2,24}/g, '[скрыто: email]')
    .replace(/\b(?:[a-z][a-z0-9+.-]*:\/\/|www\.)[^\s"'<>]+/gi, '[скрыто: ссылка]')
    .replace(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}(?:\/[^\s"'<>]*)?/gi, '[скрыто: ссылка]')
    .replace(
      /\+\d{1,3}(?:[ -]\d{2,4}){2,4}\b|(?<!\d)(?:\d{3}[ -]){2}\d{3,4}(?!\d)/g,
      '[скрыто: телефон]',
    );
  const fold = {
    '\u0430': 'a',
    '\u0435': 'e',
    '\u043e': 'o',
    '\u0440': 'p',
    '\u0441': 'c',
    '\u0445': 'x',
    '\u0443': 'y',
    '\u0456': 'i',
    '\u0458': 'j',
    '\u0455': 's',
    '\u04bb': 'h',
    '\u043a': 'k',
    '\u043c': 'm',
    '\u043d': 'h',
    '\u0442': 't',
    '\u0432': 'b',
  };
  out = out.replace(
    /([A-Za-z\u0400-\u04ff0-9_-]{1,64})(\s*(?:[:=]|\bis\b)\s*)("[^"]*"|'[^']*'|[^\s"',;&}]+)/gi,
    (m, label, sep, val) => {
      const folded = label
        .toLowerCase()
        .split('')
        .map((ch) => fold[ch] || ch)
        .join('');
      if (
        /^(author|token[_-]?count|hotkeys?|monkey|hockey|donkey|turkey|whiskey|jockey|keyboard|keybinds?)$/.test(
          folded,
        )
      )
        return m;
      return /(token|secret|password|passwd|pwd|api[_-]?key|access[_-]?key|private[_-]?key|credential|authorization|auth|session|cookie|bearer|jwt|license[_-]?key|application[_-]?id|hwid|key)$/.test(
        folded,
      ) ||
        /(token|secret|password|api[_-]?key|credential|authorization|session|cookie|bearer|jwt|license[_-]?key|application[_-]?id|hwid)/.test(
          folded,
        )
        ? label + sep + '[скрыто]'
        : m;
    },
  );
  // biome-ignore format: компактно (модуль >600 строк; П28MV28-MV01 русская форма секрета, как screenshot230)
  return hideLabelledZJR230(out.replace(/(?<![\p{L}\p{N}_-])((?:парол(?:ь|я|ем|ю|е)|секрет(?:а|ом|у|е)?|токен(?:а|ом|у|е)?|ключ(?:а|ом|у|е)?|лог[іи]н(?:а|ом|у|е)?)(?:\s+(?:от|для|доступа|активации|лицензии|аккаунта|игрока|доступу|активації|ліцензії|акаунта|гравця)){0,2}["'»]?\s*(?:[:=]|->|=>|\s[—–-]\s)\s*)(?!\[скрыто\])[^\n\r]*/giu, '$1[скрыто]')); // DH2226D16-ZJR sweep
}
function escXml(s) {
  // HF08b-230: бросающий toString — пустой текст, не throw.
  let str = '';
  try {
    str = s == null ? '' : String(s);
  } catch {
    str = '';
  }
  return cleanText(scrubSecretText(str), 200)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/`/g, '&#96;'); // RZ02 sweep
}
function fmtInt(n) {
  // ПAZ230 (AZ10): дробное — невозможное для целого счётчика: fmtInt(0.4) округлял в выдуманный «0» вместо «—».
  // DH0224D17-ZMD09 sweep: подписанные кредиты печатаются со знаком.
  const v = Number.isSafeInteger(n) ? n : countOrNull(n);
  // AF12: абсурд не печатаем как факт и не как 1e+308.
  if (v == null || Math.abs(v) > 1e12) return '—';
  return (v < 0 ? '-' : '') + String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); // DH1109D16-ZBL02 разделитель тысяч — обычный пробел, как после sanitizeObsState
}
// AF12: разумные потолки боевых чисел; выше — невозможное, честный null.
function capped(v, cap) {
  const n = nonNeg(v);
  return n == null || n > cap ? null : n;
}
function cappedCount(v, cap) {
  const n = countOrNull(v);
  return n == null || n > cap ? null : n;
}

function firstCleanText(values, max) {
  // Не-строка (число tankName) не блокирует строковый fallback tank.
  for (const v of values) {
    const s = cleanText(v, max);
    if (s) return s;
  }
  return '';
}

// ---------- п.49: карточка боя (отсутствующее — null/«—», не ноль) ---------- GL18-230: бросающий getter поля — отсутствующее значение, не throw.
function safeGet(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    return undefined;
  }
}
function pickBattleCardBattle(feed, accountId, region, lastBattle) {
  // П27IL-ZC03: первый бой своего аккаунта (id+регион парой, канон
  // ведущих нулей и com→na); чужой реплей карточку не захватывает.
  // Без своего боя — account-bound lastBattle с ownerVerified.
  const canonId = (v) =>
    typeof v === 'number' && Number.isSafeInteger(v) && v > 0
      ? String(v)
      : typeof v === 'string' && /^\d+$/.test(v.trim())
        ? v.trim().replace(/^0+(?=\d)/, '')
        : null;
  const canonReg = (v) => {
    const r = typeof v === 'string' ? v.trim().toLowerCase() : '';
    return r === 'com' ? 'na' : r === 'eu' || r === 'na' || r === 'asia' ? r : null;
  };
  const own = canonId(accountId);
  const ownRegion = canonReg(region);
  const list = Array.isArray(feed) ? feed : [];
  const found = own
    ? list.find((r) => {
        if (!isObj(r)) return false;
        const ownerVals = ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id']
          .map((k) => safeGet(r, k))
          .filter((v) => v != null && v !== '');
        const ownerCs = ownerVals.map(canonId);
        const owner =
          ownerCs.length && ownerCs.every((c) => c != null && c === ownerCs[0])
            ? ownerCs[0]
            : null; /* DH1814D16-ZGH03 */
        if (!owner || owner !== own) return false;
        const rr = safeGet(r, 'region');
        return rr == null || rr === '' || canonReg(rr) === ownRegion;
      })
    : null;
  return found
    ? { battle: found, ownerVerified: false }
    : { battle: lastBattle || null, ownerVerified: !!lastBattle };
}
function battleCardData(battle, opts) {
  const b = isObj(battle) ? battle : null;
  if (!b) return { empty: true };
  const o = isObj(opts) ? opts : {};
  // ПDH1119D15-ZC03: карточка только боя текущего аккаунта. Владелец боя
  // (accountId/account_id+регион, канон ведущих нулей и com->na) сверяется
  // с opts; чужой или непроверяемый владелец — честный отказ, не подпись
  // текущим ником. Бой без владельца (legacy lastBattle) — без ника:
  // цифры без выдуманного владельца.
  const canonId = (v) => {
    if (typeof v === 'number' && Number.isSafeInteger(v) && v > 0) return String(v);
    if (typeof v === 'string' && /^\d+$/.test(v.trim())) {
      const t = v.trim().replace(/^0+(?=\d)/, '');
      return t === '0' ? null : t;
    }
    return null;
  };
  const canonRegion = (v) => {
    const r = typeof v === 'string' ? v.trim().toLowerCase() : '';
    return r === 'com' ? 'na' : r === 'eu' || r === 'na' || r === 'asia' ? r : null;
  };
  const battleOwnerVals = ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id']
    .map((k) => safeGet(b, k))
    .filter((v) => v != null && v !== '');
  const battleOwnerCs = battleOwnerVals.map(canonId);
  const battleOwner =
    battleOwnerCs.length && battleOwnerCs.every((c) => c != null && c === battleOwnerCs[0])
      ? battleOwnerCs[0]
      : null; /* DH1814D16-ZGH03 */
  const battleRegion = canonRegion(safeGet(b, 'region'));
  const optsOwner = canonId(safeGet(o, 'accountId') ?? safeGet(o, 'account_id'));
  const optsRegion = canonRegion(safeGet(o, 'region'));
  const battleOwnerRaw = battleOwnerVals.length ? battleOwnerVals[0] : null; /* DH1814D16-ZGH03 */
  if (battleOwnerRaw != null && battleOwnerRaw !== '' && !battleOwner)
    return { empty: true, ownerMismatch: true }; // битая метка владельца — не legacy
  const battleRegionRaw = safeGet(b, 'region');
  if (
    battleOwner &&
    (!optsOwner ||
      battleOwner !== optsOwner ||
      (battleRegionRaw != null &&
        battleRegionRaw !== '' &&
        (battleRegion == null || battleRegion !== optsRegion)))
  )
    return { empty: true, ownerMismatch: true }; // П27IL-ZC03 регион пары обязателен при метке региона боя
  // ownerVerified ставит только вызывающий для account-bound lastBattle
  // (раздел чистится при смене аккаунта), не для реплеев из ленты.
  const ownerKnown =
    !!(battleOwner && optsOwner && battleOwner === optsOwner) ||
    (!battleOwner && safeGet(o, 'ownerVerified') === true && !!optsOwner);
  const g = (k) => safeGet(b, k);
  const result = normalizeResult(g('result'));
  const winRaw = parseWinBool(g('win')); // IJ02-230
  const draw = result === 'draw' && winRaw == null;
  // AF13: конфликт win/result — честный «Бой», не победа по умолчанию.
  const conflict =
    (winRaw === true && (result === 'loss' || result === 'draw')) ||
    (winRaw === false && (result === 'win' || result === 'draw'));
  const win = conflict
    ? null
    : winRaw === true || result === 'win'
      ? true
      : winRaw === false || result === 'loss'
        ? false
        : null;
  const masteryRaw = countOrNull(g('mastery'));
  const data = {
    empty: false,
    nickname: ownerKnown
      ? cleanText(
          scrubSecretText(typeof safeGet(o, 'nickname') === 'string' ? safeGet(o, 'nickname') : ''),
          40,
        )
      : '', // ПDH1119D15-ZC03 legacy без владельца — без ника
    result: win === true ? 'Победа' : win === false ? 'Поражение' : draw ? 'Ничья' : 'Бой',
    win,
    draw,
    tank: cleanText(scrubSecretText(firstCleanText([g('tankName'), g('tank')], 80)), 40) || null,
    map: cleanText(scrubSecretText(typeof g('map') === 'string' ? g('map') : ''), 40) || null,
    mode: cleanText(scrubSecretText(firstCleanText([g('mode'), g('roomType')], 80)), 40) || null,
    // ПAZ230 (AZ10): боевые числа целые — дробные невозможны, null, а не округление (capped остаётся для средних в obs-overlay).
    damage: cappedCount(g('damage'), 49999), // GL04-230: 50000 невозможен (DG32)
    frags: cappedCount(g('frags'), 14) /* DH1729D16-ZFW05 канон фрагов боя 14 */,
    assisted: cappedCount(g('assisted'), 49999),
    blocked: cappedCount(g('blocked'), 49999),
    xp: cappedCount(g('xp'), 100000),
    credits:
      Number.isSafeInteger(g('credits')) && Math.abs(g('credits')) <= 10000000
        ? g('credits')
        : null, // DH0224D17-ZMD09 sweep
    survived: (() => {
      const v = g('survived');
      return typeof v === 'boolean' ? v : null;
    })(), // HF09: одно чтение
    // Знак — только целое 0..4 (2.5 печатал «undefined» в SVG).
    mastery: masteryRaw != null && masteryRaw <= 4 ? masteryRaw : null,
    // ПAZ230 (AZ13): битый generatedAt — честный null, не выдуманное «сейчас»; момент формирования ставит вызывающий явно.
    generatedAt: (() => {
      const vZFW = isoOrNull(safeGet(o, 'generatedAt'));
      const tZFW = vZFW ? Date.parse(vZFW) : NaN;
      return Number.isFinite(tZFW) && tZFW >= Date.UTC(2014, 0, 1) && tZFW <= Date.now() + 300000
        ? vZFW
        : null;
    })() /* DH1729D16-ZFW06 */,
    battleAt: (() => {
      const vZFW = isoOrNull(
        g('battleAt') ?? g('at') ?? g('timestamp') ?? g('startedAt') ?? g('date'),
      );
      const tZFW = vZFW ? Date.parse(vZFW) : NaN;
      const genZFW = isoOrNull(safeGet(o, 'generatedAt'));
      const genMsZFW = genZFW ? Date.parse(genZFW) : NaN;
      const capZFW = Math.min(
        Date.now() + 300000,
        Number.isFinite(genMsZFW) ? genMsZFW + 300000 : Infinity,
      );
      return Number.isFinite(tZFW) && tZFW >= Date.UTC(2014, 0, 1) && tZFW <= capZFW ? vZFW : null;
    })(), // ПDH0629D16-WI05 + DH1729D16-ZFW06 дата боя не из будущего
  };
  // ПAZ230 (AZ09): empty — только когда пусты ВСЕ показываемые поля, включая survived/map/mode (бой только с survived раньше считался «Боя пока нет», остаток ПAR5 по map/mode закрыт здесь же).
  if (
    data.damage == null &&
    data.frags == null &&
    data.assisted == null &&
    data.blocked == null &&
    data.xp == null &&
    data.credits == null &&
    !(data.mastery >= 1) &&
    !data.tank &&
    !data.map &&
    !data.mode &&
    data.survived == null &&
    win == null &&
    !draw
  ) {
    return { empty: true };
  }
  return data;
}

const CARD_W = 1200;
const CARD_H = 630;
function renderBattleCardSvg(data) {
  // HF08a-230: снимок полей — бросающий/несогласованный геттер не роняет SVG.
  const d = { empty: true };
  if (isObj(data))
    for (const k of [
      'empty',
      'win',
      'draw',
      'nickname',
      'tank',
      'map',
      'mode',
      'damage',
      'frags',
      'assisted',
      'blocked',
      'xp',
      'credits',
      'survived',
      'mastery',
      'generatedAt',
      'battleAt',
    ])
      d[k] = safeGet(data, k);
  const font = "'Segoe UI', Arial, sans-serif";
  // FB18: конфликт win+draw — нейтральный акцент и «Бой», не «Победа».
  const winDrawConflict = typeof d.win === 'boolean' && d.draw === true;
  const accent =
    !winDrawConflict && d.win === true
      ? '#3fce62'
      : !winDrawConflict && d.win === false
        ? '#ff8585'
        : '#ff7a1a';
  // AF13/DG23-230: длинная строка (включая шапку с ником) сжимается textLength'ом в ширину карточки, а не уезжает за правый край. Ширина по классам глифов — CJK/emoji ~1.0em (AZ16).
  const glyphEm = (ch) => {
    const c = ch.codePointAt(0);
    if (c >= 0x0300 && c <= 0x036f) return 0; // combining marks
    if (
      (c >= 0x1100 && c <= 0x115f) ||
      (c >= 0x2e80 && c <= 0xa4cf) ||
      (c >= 0xac00 && c <= 0xd7a3) ||
      (c >= 0xf900 && c <= 0xfaff) ||
      (c >= 0xfe30 && c <= 0xfe4f) ||
      (c >= 0xff00 && c <= 0xff60) ||
      (c >= 0xffe0 && c <= 0xffe6) ||
      (c >= 0x1f300 && c <= 0x1faff) ||
      (c >= 0x20000 && c <= 0x3fffd)
    )
      return 1;
    if ('WMШЩЖЮФДЦwmшщжюф'.includes(ch)) return 0.95; // ПDH0326D16-UH03 широкая латиница/кириллица
    if (ch !== ch.toLowerCase() && ch === ch.toUpperCase()) return 0.7; // ПDH0629D16-WI04 заглавная шире строчной
    return 0.55;
  };
  const fitAttrs = (text, fontSize, maxWidth) =>
    [...String(text)].reduce((sum, ch) => sum + glyphEm(ch), 0) * fontSize > maxWidth
      ? ' textLength="' + maxWidth + '" lengthAdjust="spacingAndGlyphs"'
      : '';
  const subtitle =
    'Карточка боя' + (cleanText(d.nickname, 40) ? ' · ' + cleanText(d.nickname, 40) : '');
  const head =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    CARD_W +
    '" height="' +
    CARD_H +
    '" viewBox="0 0 ' +
    CARD_W +
    ' ' +
    CARD_H +
    '">' +
    '<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0" stop-color="#1c2836"/><stop offset="1" stop-color="#0d141f"/></linearGradient></defs>' +
    '<rect width="' +
    CARD_W +
    '" height="' +
    CARD_H +
    '" fill="url(#bg)"/>' +
    '<rect x="0" y="0" width="' +
    CARD_W +
    '" height="8" fill="' +
    accent +
    '"/>' +
    '<text x="64" y="104" font-family="' +
    font +
    '" font-size="46" font-weight="700" fill="#f5f8fc">Blitz Stats</text>' +
    '<text x="66" y="146" font-family="' +
    font +
    '" font-size="26" fill="#9aa7b5"' +
    fitAttrs(subtitle, 26, CARD_W - 128) +
    '>' +
    escXml(subtitle) +
    '</text>';
  // ПAZ230 (AZ14): empty строго boolean — строка 'false' из импорта/синка прятала реальные данные за «Боя пока нет».
  if (d.empty === true) {
    return (
      head +
      '<text x="64" y="330" font-family="' +
      font +
      '" font-size="40" font-weight="700" fill="#e8edf3">Боя пока нет</text>' +
      '<text x="64" y="382" font-family="' +
      font +
      '" font-size="26" fill="#9aa7b5">Сыграйте бой или импортируйте реплей — карточка соберётся из реальных цифр.</text>' +
      '</svg>'
    );
  }
  const sub = [d.tank, d.map, d.mode]
    .map((v) => cleanText(v, 40))
    .filter(Boolean)
    .join(' · ');
  // ПAZ230 (AZ15): текст результата выводим из win/draw, а не доверяем строке result — {result:'Победа',win:false} печатал «Победа» красным акцентом поражения. Конфликт/неизвестное — честный «Бой».
  const resultText = winDrawConflict
    ? 'Бой'
    : d.win === true
      ? 'Победа'
      : d.win === false
        ? 'Поражение'
        : d.draw === true
          ? 'Ничья'
          : 'Бой';
  // ПAR230: render применяет те же потолки, что battleCardData, даже если данные пришли в обход неё.
  const stats = [
    ['Урон', fmtInt(cappedCount(d.damage, 49999))],
    ['Фраги', fmtInt(cappedCount(d.frags, 14))] /* DH1729D16-ZFW05 */,
    ['Ассист', fmtInt(cappedCount(d.assisted, 49999))],
    ['Блок', fmtInt(cappedCount(d.blocked, 49999))],
  ];
  let blocks = '';
  stats.forEach((st, i) => {
    const x = 64 + i * 272;
    blocks +=
      '<rect x="' +
      x +
      '" y="252" width="248" height="148" rx="16" fill="#16202e" stroke="#2b3a4d"/>' +
      '<text x="' +
      (x + 24) +
      '" y="306" font-family="' +
      font +
      '" font-size="24" fill="#9aa7b5">' +
      escXml(st[0]) +
      '</text>' +
      '<text x="' +
      (x + 24) +
      '" y="370" font-family="' +
      font +
      '" font-size="54" font-weight="700" fill="#f5f8fc">' +
      escXml(st[1]) +
      '</text>';
  });
  const extra = [];
  if (cappedCount(d.xp, 100000) != null) extra.push('Опыт: ' + fmtInt(cappedCount(d.xp, 100000)));
  if (Number.isSafeInteger(d.credits) && Math.abs(d.credits) <= 10000000)
    extra.push('Кредиты: ' + fmtInt(d.credits)); // DH0224D17-ZMD09 sweep
  if (typeof d.survived === 'boolean') extra.push(d.survived ? 'Выжил' : 'Погиб в бою');
  if (Number.isInteger(d.mastery) && d.mastery >= 1 && d.mastery <= 4) {
    extra.push('Знак классности: ' + ['—', 'III', 'II', 'I', 'Мастер'][d.mastery]);
  }
  return (
    head +
    '<text x="64" y="208" font-family="' +
    font +
    '" font-size="40" font-weight="700" fill="' +
    accent +
    '"' +
    fitAttrs(resultText + (sub ? ' · ' + sub : ''), 40, CARD_W - 128) +
    '>' +
    escXml(resultText) +
    (sub ? ' · ' + escXml(sub) : '') +
    '</text>' +
    blocks +
    (extra.length
      ? '<text x="64" y="472" font-family="' +
        font +
        '" font-size="28" fill="#e8edf3"' +
        fitAttrs(extra.join(' · '), 28, CARD_W - 128) +
        '>' +
        escXml(extra.join(' · ')) +
        '</text>'
      : '') +
    '<text x="64" y="566" font-family="' +
    font +
    '" font-size="22" fill="#6b7a8c">' +
    escXml(
      (() => {
        const fmtD = (v) => {
          const dayZJS = typeof v === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim()) : null;
          if (dayZJS) {
            const probeZJS = new Date(Date.UTC(+dayZJS[1], +dayZJS[2] - 1, +dayZJS[3]));
            return probeZJS.getUTCFullYear() === +dayZJS[1] &&
              probeZJS.getUTCMonth() === +dayZJS[2] - 1 &&
              probeZJS.getUTCDate() === +dayZJS[3] &&
              probeZJS.getTime() >= Date.UTC(2014, 0, 1) &&
              probeZJS.getTime() <= Date.now() + 864e5
              ? dayZJS[3] + '.' + dayZJS[2] + '.' + dayZJS[1]
              : '';
          }
          const dt =
            typeof v === 'string'
              ? new Date(v)
              : null; /* DH2226D16-ZJS02 дата-день без сдвига поясом */
          return dt &&
            !Number.isNaN(dt.getTime()) &&
            dt.getTime() >= Date.UTC(2014, 0, 1) &&
            dt.getTime() <= Date.now() + 300000
            ? /* DH1729D16-ZFW06 raw-путь */ String(dt.getDate()).padStart(2, '0') +
                '.' +
                String(dt.getMonth() + 1).padStart(2, '0') +
                '.' +
                dt.getFullYear()
            : '';
        };
        const bd = fmtD(d.battleAt);
        const gd = fmtD(d.generatedAt);
        return bd
          ? 'Бой: ' + bd + ' · Blitz Stats'
          : gd
            ? 'Сформировано: ' + gd + ' · Blitz Stats'
            : 'Сформировано из данных боя · Blitz Stats';
      })(),
    ) + // ПDH0629D16-WI05 старый бой не выглядит свежим
    '</text>' +
    '</svg>'
  );
}

// Строгая цифра: число или числовая строка. null/''/false/[]/объекты цифрой НЕ являются (Number(null)===0, Number(false)===0, Number([])===0 — битый store не должен молча менять поведение, напр. превращать длительность в «не закрывать сам»).
function strictNumLoose(v) {
  if (typeof v === 'bigint')
    return v <= 9007199254740991n && v >= -9007199254740991n
      ? Number(v)
      : null; /* DH2106D16-ZIP14 bigint — то же число в безопасном диапазоне */
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    if (!/^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(v.trim()))
      return null; /* DH1846D16-ZGU05 десятичная запятая — тот же канон, что настройки виджета; hex/экспонента не число (IS23) */
    const n = Number(v.trim().replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}
// Неотрицательное целое-счётчик (бои/победы/медали): дробное и отрицательное — битые данные, а не цифра для показа.
function countInt(v) {
  const n = strictNumLoose(v);
  return n != null && Number.isInteger(n) && n >= 0 ? n : null;
}
// 2.2.8: прогресс дневной цели для попапа. Нет цели — null (элемента в попапе нет). Цель по боям приоритетнее винрейтной: полоска — про количество, винрейт-цель полоской честно не показать.
function dailyGoalProgress(daily, goals) {
  // HF10/HF11a-230: снимок без геттеров; бои/цель — целые счётчики в границах (как extras strictCount), дробное/астрономическое — null.
  const d = {
    battles: safeGet(daily, 'battles'),
    wins: safeGet(daily, 'wins'),
    losses: safeGet(daily, 'losses'),
    draws: safeGet(daily, 'draws'),
    winrate: safeGet(daily, 'winrate'),
  }; // П29RS29-RS01 точная дробь, как виджет
  const g = {
    targetBattles: safeGet(goals, 'targetBattles'),
    targetWinrate: safeGet(goals, 'targetWinrate'),
  };
  const cnt = (v) => {
    // П29OP29-OP05 цель попапа строгими числами, как виджет: строки не цель
    const n = strictNum(v);
    return n != null && Number.isInteger(n) && n >= 0 && n <= 1000000000 ? n : null;
  };
  const targetBattles = cnt(g.targetBattles);
  const wrContradictionZCG = (() => {
    const b = cnt(d.battles);
    if (b == null || b < 1) return false;
    let sum = 0;
    for (const k of ['wins', 'losses', 'draws']) {
      if (d[k] == null || d[k] === '') continue;
      const v = cnt(d[k]);
      if (v == null) return true;
      sum += v;
    }
    if (sum > b) return true;
    const w = cnt(d.wins);
    const ready = strictNum(d.winrate);
    if (w != null && ready != null && ready >= 0 && ready <= 100) {
      const decM230 = /^\d+(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(ready));
      const dec = decM230
        ? Math.max(0, (decM230[1] || '').length - Number(decM230[2] || 0))
        : 10; /* DH1926D16-ZHL02 */
      const tol = Math.max(0.01, 0.5 * 10 ** -dec) + 1e-9;
      if (Math.abs(ready - (100 * w) / b) > tol) return true;
    }
    return false;
  })(); /* DH1206D16-ZCG02 невозможный источник дня: wins+losses+draws>боёв или готовый процент против дроби — не done и не cur, как виджет */
  // П29RS29-RS01: цель закрывает точная дробь wins/battles; округлённый winrate без побед — лишь с запасом округления.
  const wrMetRS = (tw) => {
    if (wrContradictionZCG) return false;
    const b = cnt(d.battles);
    const w = cnt(d.wins);
    if (b != null && b >= 1 && w != null && w <= b) return w * 100 >= tw * b;
    if (d.wins != null && d.wins !== '') return false;
    const wr = strictNum(d.winrate);
    return wr != null && wr >= 0 && wr <= 100 && wr - 0.5 >= tw;
  };
  // П25CV-QQ10: обе цели — done только при обеих, как виджет GR09:
  // бои выполнены, винрейт нет — попап показывает невыполненный винрейт.
  const twBoth = strictNum(g.targetWinrate);
  if (
    targetBattles != null &&
    targetBattles > 0 &&
    twBoth != null &&
    twBoth > 0 &&
    twBoth <= 100 &&
    cnt(d.battles) != null &&
    cnt(d.battles) >= targetBattles &&
    !wrMetRS(twBoth)
  ) {
    const curWr =
      cnt(d.battles) >= 1 && !wrContradictionZCG
        ? strictNum(d.winrate)
        : null; /* DH1206D16-ZCG02 */
    const wrOk = curWr != null && curWr >= 0 && curWr <= 100 ? curWr : null;
    return {
      kind: 'winrate',
      cur: wrOk,
      target: twBoth,
      pct:
        wrOk == null
          ? null
          : Math.min(
              99.9,
              Math.round((1000 * wrOk) / twBoth) / 10,
            ) /* DH1334D16-ZDM03 десятые прогресса */,
      done: false,
    };
  }
  if (targetBattles != null && targetBattles > 0) {
    // П27HK-YH06: битый счётчик боёв дня не прячет валидную цель по
    // винрейту — падаем в винрейтную ветку ниже, а не в null целиком.
    if (d.battles == null) {
      // П29RS29-RS02: неизвестные бои дня — cur/pct null, не фабрика 0.
      return { kind: 'battles', cur: null, target: targetBattles, pct: null, done: false };
    } else if (cnt(d.battles) == null) {
      const tw = strictNum(g.targetWinrate);
      if (!(tw != null && tw > 0 && tw <= 100)) return null;
    } else {
      const cur = cnt(d.battles) || 0;
      const target = targetBattles;
      const done = cur >= target;
      return {
        kind: 'battles',
        cur,
        target,
        // ПAP-230: 996/1000 — не 100%: полоска полная только при цели.
        pct: Math.max(
          cur > 0 && !done ? 0.1 : 0,
          Math.min(done ? 100 : 99.9, Math.round((1000 * cur) / target) / 10),
        ) /* DH1334D16-ZDM03 996/1000 — 99,6 */,
        done,
      };
    }
  }
  const targetWinrate = strictNum(g.targetWinrate);
  if (wrContradictionZCG && targetWinrate != null && targetWinrate > 0 && targetWinrate <= 100)
    return {
      kind: 'winrate',
      cur: null,
      target: targetWinrate,
      pct: null,
      done: false,
    }; /* DH1206D16-ZCG02 честный прочерк вместо поздравления по битым данным */
  const curWinrate = strictNum(d.winrate);
  // DG36/FB14: нет положительных боёв (0/отрицательные/нет поля) — винрейта нет, цель не выполнена.
  if (
    !(cnt(d.battles) >= 1) &&
    targetWinrate != null &&
    targetWinrate > 0 &&
    targetWinrate <= 100
  ) {
    return { kind: 'winrate', cur: null, target: targetWinrate, pct: null, done: false };
  }
  if (
    targetWinrate != null &&
    targetWinrate > 0 &&
    targetWinrate <= 100 &&
    curWinrate != null &&
    curWinrate >= 0 &&
    curWinrate <= 100
  ) {
    const done = wrMetRS(targetWinrate); // П29RS29-RS01
    return {
      kind: 'winrate',
      cur: curWinrate,
      target: targetWinrate,
      pct: Math.min(
        done ? 100 : 99.9,
        Math.round((1000 * curWinrate) / targetWinrate) / 10,
      ) /* DH1334D16-ZDM03 */,
      done,
    };
  }
  return null;
}
// 2.2.8: пилюли «бой против среднего игрока на этом танке». exp — expectedPerBattle эталонов; нет эталона/цифры боя — пилюли нет.
function vsAveragePills(battle, exp) {
  // HF11b-230: снимок без бросающих геттеров.
  const b = {
    damage: safeGet(battle, 'damage'),
    frags: safeGet(battle, 'frags'),
    xp: safeGet(battle, 'xp'),
  };
  const e = {
    damage: safeGet(exp, 'damage'),
    frags: safeGet(exp, 'frags'),
    xp: safeGet(exp, 'xp'),
  };
  const out = {};
  // Эталон — конечный положительный; цифра боя — неотрицательная, фраги целые. Infinity/отрицательное/дробные фраги — пилюли нет.
  const dmg = strictNumLoose(b.damage);
  const expDmg = strictNumLoose(e.damage);
  // DG35-230: физические капы боя и эталона — 1e308 пилюлей не становится.
  if (
    dmg != null &&
    Number.isInteger(dmg) &&
    dmg >= 0 &&
    dmg <= 50000 && // П27HK-YH05: кап боя 50000, как парсер/карантин (DH1709-LL01)
    expDmg != null &&
    expDmg > 0 &&
    expDmg <= 30000
  )
    out.damage = Math.round(dmg - expDmg) || 0; // DA09-230: не -0
  const frags = countInt(b.frags);
  const expFrags = strictNumLoose(e.frags);
  // П27HK-YH05: кап фрагов боя 14 (режимы с возрождением), как парсер;
  // средний эталон выше 7 тоже возможен в таких режимах.
  if (frags != null && frags <= 14 && expFrags != null && expFrags > 0 && expFrags <= 14)
    out.frags = +(frags - expFrags).toFixed(2) || 0; // DA09-230: не -0
  const xp = strictNumLoose(b.xp);
  const expXp = strictNumLoose(e.xp);
  if (
    xp != null &&
    Number.isInteger(xp) &&
    xp >= 0 &&
    xp <= 100000 &&
    expXp != null &&
    expXp > 0 &&
    expXp <= 100000
  )
    out.xp = Math.round(xp - expXp) || 0; // DA09-230: не -0
  return out;
}

module.exports = {
  strictNum,
  nonNeg,
  countOrNull,
  isObj,
  cleanText,
  scrubSecretText,
  escXml,
  fmtInt,
  capped,
  cappedCount,
  isoOrNull,
  normalizeResult,
  parseWinBool,
  battleCardData,
  pickBattleCardBattle,
  renderBattleCardSvg,
  safeGet,
  strictNumLoose,
  countInt,
  dailyGoalProgress,
  vsAveragePills,
  CARD_W,
  CARD_H,
};
