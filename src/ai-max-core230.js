// ai-max-core230.js — 2.3.0: чистая часть «ИИ на максимум» (цепочка
// провайдеров CHAIN/META, причины отказов, скраб текста, сводка
// провалов, снятие markdown), вынесено из ai-max230.js ради ratchet
// ≤600 строк дословно, без изменения поведения. UMD как родитель:
// в браузере грузится ПЕРЕД ai-max230.js (root.AiMaxCore230), в Node
// ai-max230.js требует его сам. Публичный API ai-max230 не изменился.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AiMaxCore230 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const CHAIN = Object.freeze([
    { id: 'ollama', label: 'Ollama (локально на этом ПК)', source: 'ollama' }, // DH1539-JI10 первой, как web
    { id: 'gemini', label: 'Gemini (свой бесплатный ключ)', source: 'online' },
    { id: 'deepseek', label: 'DeepSeek (свой ключ)', source: 'online' },
    { id: 'openrouter', label: 'OpenRouter (свой ключ)', source: 'online' },
    { id: 'pollinations', label: 'Pollinations (бесплатно, без ключа)', source: 'online' },
    { id: 'gateway', label: 'Облачный ИИ Workers AI (бесплатно, без ключа)', source: 'online' },
    { id: 'local', label: 'Локальный разбор по правилам (онлайн-ИИ недоступен)', source: 'local' },
  ]);
  // ZLR12: канонический порядок запуска выводится из CHAIN одним
  // источником — openrouter между DeepSeek и Pollinations не теряется.
  const CHAIN_ORDER = Object.freeze(CHAIN.map((step) => step.id));
  for (const step of CHAIN) Object.freeze(step);
  const META = {};
  for (const step of CHAIN) META[step.id] = step;
  Object.freeze(META);

  const REASON_RU = {
    'no-key': 'нет ключа',
    disabled: 'выключен в настройках',
    cooldown: 'кулдаун лимита',
    limit: 'дневной лимит исчерпан (HTTP 402)',
    'rate-limit': 'ограничение запросов (HTTP 429)',
    'bad-key': 'ключ отклонён провайдером',
    timeout: 'таймаут',
    network: 'сеть недоступна',
    'api-error': 'провайдер не ответил',
    'invalid-numbers': 'цифры не из ваших данных — ответ отклонён',
    'breaker-open': 'предохранитель открыт после серии провалов',
    deadline: 'общий дедлайн цепочки исчерпан',
    'reserve-gateway': 'бюджет сохранён для ИИ-шлюза в конце цепочки',
    empty: 'пустой ответ',
    'test-stub': 'тестовый стаб',
    'validator-error': 'проверка ответа не удалась',
    'clean-error': 'очистка ответа не удалась',
    duplicate: 'дубль шага цепочки — пропущен',
    truncated: 'ответ обрезан по лимиту',
    'consent-off': 'ИИ выключен или аккаунт сменился — цепочка остановлена',
  };
  function safeGet(o, k) {
    try {
      return o == null ? undefined : o[k];
    } catch {
      return undefined;
    }
  }
  // IW05: reason/id снаружи могут нести секрет — в сводку только
  // санитизированная короткая фраза, никогда сырой текст ошибки.
  function scrubText(v, max) {
    let t = '';
    try {
      t = String(v == null ? '' : v);
    } catch {
      t = '';
    }
    // П23CB: юникод-формы имени секрета до regex, паритет диагностики:
    // NFKC, Cf/bidi/tag, small-caps, сущности букв, percent-имя,
    // \u-escape, ≈, юникод-дефисы, гомоглифы смешанных слов.
    const pctAscii = (m, h) => {
      const ch = String.fromCharCode(parseInt(h, 16));
      return /[A-Za-z0-9_=%:-]/.test(ch) ? ch : m;
    };
    t = t
      .normalize('NFKC')
      .replace(
        /[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]|\u{e0001}|[\u{e0020}-\u{e007f}]/gu,
        '',
      )
      .replace(
        /[ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡʏᴢ]/g,

        (ch) => 'abcdefghijklmnopqrstuvwyz'['ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡʏᴢ'.indexOf(ch)],
      )
      .replace(/&#(x[0-9a-f]+|\d+);/gi, (m, n) => {
        const ch = String.fromCharCode(
          n[0] === 'x' || n[0] === 'X' ? parseInt(n.slice(1), 16) : parseInt(n, 10),
        );
        return /[A-Za-z0-9_=:-]/.test(ch) ? ch : m;
      })
      .replace(/%([0-9a-f]{2})/gi, pctAscii)
      .replace(/%([0-9a-f]{2})/gi, pctAscii)
      .replace(/\\u([0-9a-fA-F]{4})/g, (m, h) => {
        const ch = String.fromCharCode(parseInt(h, 16));
        return /[A-Za-z0-9_-]/.test(ch) ? ch : m;
      })
      .replace(/[≈≃≅≒]/g, '=')
      .replace(/[\u2010-\u2015\u2212]/g, '-')
      .replace(
        /[A-Za-z\u0370-\u03ff\u0400-\u04ff\u0530-\u058f][A-Za-z0-9_\u0370-\u03ff\u0400-\u04ff\u0530-\u058f-]*/g,
        (word) => {
          if (!/[A-Za-z]/.test(word)) return word;
          const from = 'аеорсхуАВЕКМНОРСТХαεικνορτυχօս';
          const to = 'aeopcxyABEKMHOPCTXaeikvoptuxou';
          const mapped = [...word]
            .map((ch) => (from.includes(ch) ? to[from.indexOf(ch)] : ch))
            .join('');
          return /(token|secret|password|passwd|auth|cookie|session|credential|api|key)/i.test(
            mapped,
          )
            ? mapped
            : word;
        },
      )
      .replace(
        /(?<![\p{L}\d_-])((?:seed[\s_-]?phrase|recovery[\s_-]?(?:phrase|key|code)|mnemonic[\s_-]phrase|backup[\s_-]?codes?|ssh[\s_-]?key|ключ\s+восстановления|код\s+восстановления|фраза\s+восстановления|мнемоническая\s+фраза|резервн(?:ый|ые)\s+код(?:ы)?))(["']?\s*(?:[:=|;]|->|=>)\s*|\s+[—–]\s+|[—–-]|\s+(?:это|is)\s+|\s+)(?!(?:\[)?скрыто\b|не(?![\p{L}])|нет(?![\p{L}])|отсутству\p{L}*|неверн\p{L}*|ист[её]к\p{L}*|not\b|no\b|missing\b|invalid\b|required\b|expired\b|empty\b|generated\b|created\b)(?=\S)[^\r\n]*/giu,
        '$1$2[скрыто]',
      ) /* ПDH0959D16-ZAL01/ZAL02 фразовые подписи секретов целиком до конца строки на всех поверхностях */
      .replace(
        /(?<![\p{L}\d_-])(mnemonic)(["']?\s*(?:[:=|;]|->|=>)\s*|[—–-])(?!(?:\[)?скрыто\b|не(?![\p{L}])|нет(?![\p{L}])|отсутству\p{L}*|неверн\p{L}*|ист[её]к\p{L}*|not\b|no\b|missing\b|invalid\b|required\b|expired\b|empty\b|generated\b|created\b)(?=\S)[^\r\n]*/giu,
        '$1$2[скрыто]',
      ) /* ПDH0959D16-ZAL01 хвост mnemonic не остаётся */
      .replace(
        /(?<![\p{L}\d_-])(authorization)(\s*[:=|;]\s*|\s+)(bearer|basic|digest)(\s+)(?!(?:\[)?скрыто)\S+/giu,
        '$1$2$3$4[скрыто]',
      ) /* ПDH0959D16-ZAL04 хвост authorization bearer скрыт */
      .replace(
        /(?<![\p{L}\d_-])(никнейм|ник|nickname|player[\s_-]?name)(["']?\s*(?:[:=|;]|->|=>)\s*|\s+[—–]\s+|[—–-]|\s+(?:это|is)\s+|\s+)(?!(?:игрока|аккаунта|пользователя|танка|команды|клана|скрыто|\[скрыто\])(?![\p{L}\d]))[^\s"',;&}]+/giu,
        '$1$2[скрыто]',
      ) /* ПDH0959D16-ZAL04 ник скрыт, как в основном scrub */
      .replace(
        /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|authority|authentic|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)\b)((?:парол(?:ь|я|ем|ю|е)|пассфраза|секрет(?:а|ом|у|е)?|[A-Za-z0-9_-]{0,64}(?:password|passwd|passphrase|secret)[A-Za-z0-9_-]{0,64}))(\s*[|;]\s*|\s+[—–]\s+|[—–])(?!(?:\[)?скрыто\b|не(?![\p{L}])|нет(?![\p{L}])|отсутству\p{L}*|неверн\p{L}*|ист[её]к\p{L}*|not\b|no\b|missing\b|invalid\b|required\b|expired\b|empty\b|generated\b|created\b)(?=\S)[^\r\n]*/giu,
        '$1$2[скрыто]',
      ) /* ПDH0959D16-ZAL03 разделители | ; и тире без пробелов у парольных подписей */
      .replace(
        /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|authority|authentic|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)\b)((?:токен(?:а|ом|у|е)?|ключ(?:а|ом|у|е)?|логин(?:а|ом|у|е)?|[A-Za-z0-9_-]{0,64}(?:api[\s_-]?key|access[\s_-]?token|refresh[\s_-]?token|private[\s_-]?key|token|auth|cookie|session|bearer|jwt|credential|authorization|login|username)[A-Za-z0-9_-]{0,64}))(\s*[|;]\s*|\s+[—–]\s+|[—–])(?!(?:\[)?скрыто)[^\s"',;&}]+/giu,
        '$1$2[скрыто]',
      ) /* ПDH0959D16-ZAL03 разделители | ; и тире без пробелов у остальных подписей */
      .replace(
        /(?<![\p{L}\d_-])((?:парол(?:ь|я|ем|ю|е)|пассфраза|секрет(?:а|ом|у|е)?))(-)(?!(?:\[)?скрыто\b|не(?![\p{L}])|нет(?![\p{L}])|отсутству\p{L}*|неверн\p{L}*|ист[её]к\p{L}*|not\b|no\b|missing\b|invalid\b|required\b|expired\b|empty\b|generated\b|created\b)(?=\S)[^\r\n]*/giu,
        '$1$2[скрыто]',
      ) /* ПDH0959D16-ZAL03 тире вплотную после нормализации юникод-дефисов в основном/web scrub */
      .replace(
        /(?<![\p{L}\d_-])((?:токен(?:а|ом|у|е)?|ключ(?:а|ом|у|е)?|логин(?:а|ом|у|е)?|никнейм|ник))(-)(?!(?:\[)?скрыто)[^\s"',;&}]+/giu,
        '$1$2[скрыто]',
      ) /* ПDH0959D16-ZAL03 русская подпись с дефисом вплотную */
      .replace(
        /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|authority|authentic|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)\b)([A-Za-z0-9_-]{0,64}(?:password|passwd|passphrase|secret)[A-Za-z0-9_-]{0,64}|[A-Za-z0-9_-]{0,64}(?:api[\s_-]?key|access[\s_-]?token|refresh[\s_-]?token|private[\s_-]?key|token|auth|cookie|session|bearer|jwt|credential|authorization|login|username)[A-Za-z0-9_-]{0,64})(-)(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9][A-Za-z0-9_-]{5,}/giu,
        '$1$2[скрыто]',
      ) /* ПDH0959D16-ZAL03 английская подпись с дефисом и цифрой в значении, token-count цел */
      .replace(
        /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
        '$1=[скрыто]',
      ) // DH0814D16-ZD01 групповой ключ после подписи целиком, хвост групп не остаётся
      .replace(
        /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
        '[скрыто: ключ]',
      ) // DH0814D16-ZD01 голый групповой ключ целиком, паритет поверхностей
      .replace(/\bauthorization\s*[:=]\s*(?:basic|bearer|digest)\s+\S+/gi, 'authorization=[скрыто]')
      .replace(
        /(?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|authority|authentic|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*[:=])([A-Za-z0-9_-]{0,64}(?:api[_-]?key|application[_-]?id|access[_-]?token|access[_-]?key|apiToken|token|password|passwd|passphrase|secret|auth|bearer|license|cookie|session|jwt|hwid|hardware[-_ ]?id|oauth|credential|private[_-]?key|authorization|pwd|wg[_-]?key|key)[A-Za-z0-9_-]{0,64})["']?\s*[:=]\s*["']?[^\s"',;&}]+/gi, // KX02-230: префиксные ключи и JSON-форма
        '$1=[скрыто]',
      )
      // KH25-230: Basic и пароль — тоже секреты.
      .replace(/\b(?:Basic|Bearer)\s+\S+/gi, '[скрыто]')
      // JE08: e-mail и голая лицензия ABCD-EFGH-IJKL-MNOP — секреты.
      .replace(/\b[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}\b/g, '[скрыто]')
      .replace(/\b[A-Za-z0-9]{4}(?:-[A-Za-z0-9]{4}){3}\b/g, '[скрыто]')
      .replace(/(?:пароль|токен|секрет)\s*[:=]\s*\S+/gi, '[скрыто]')
      // П25BU-NU08: голые секреты без знака равенства — имя секрета +
      // разделитель (пробел/тире/двоеточие) + значение, голый JWT и
      // HWID-подобная строка скрываются тем же классом.
      .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[скрыто]')
      .replace(
        /(?<![A-Za-z0-9_-])((?:api[_-]?key|access[_-]?token|token|secret|password|passwd|passphrase|cookie|session|jwt|hwid|hardware[-_ ]?id|credential|private[_-]?key|authorization|пароль|токен|секрет|ключ)(?:\s+(?:доступа|активации|лицензии))?\s*(?:[:=]|—|–|\s-\s|\s)\s*)(?!\[скрыто\])(?![A-Za-zа-яё]+\s+(?:count|counts|количество))[^\s"',;&}]+/gi,
        '$1[скрыто]',
      )
      .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    // KG26/LQ17: max=0 значит 0; не-конечный max (NaN/Infinity) —
    // дефолтный кап 120, не пустой текст; суррогаты не режутся.
    let out = t.slice(0, typeof max !== 'number' || !Number.isFinite(max) ? 120 : Math.max(0, max));
    if (/[\ud800-\udbff]$/.test(out)) out = out.slice(0, -1);
    return out;
  }
  function reasonRu(reason) {
    // IW04: ключи прототипа — не причины из словаря.
    if (typeof reason === 'string' && Object.hasOwn(REASON_RU, reason)) return REASON_RU[reason];
    return scrubText(reason, 80) || 'недоступен';
  }
  function failureSummary(attempts) {
    const raw = Array.isArray(attempts) ? attempts : [];
    const list = [];
    // KG37: бросающий getter элемента не роняет сводку.
    // JE15: фильтр до капа — fail за позицией 50 не теряется.
    const rawLenZLR = Number(safeGet(raw, 'length')) || 0; /* ZLR07 бросающий length */
    for (let i = 0; i < Math.min(rawLenZLR, 10000) && list.length < 50; i++) {
      let a = null;
      try {
        a = raw[i];
      } catch {
        a = null;
      }
      if (!a || typeof a !== 'object') continue;
      // JE12: id/status/reason — snapshot один раз, flip-getter не
      // переподписывает попытку между фильтром и печатью.
      const snap = {
        id: safeGet(a, 'id'),
        status: safeGet(a, 'status'),
        reason: safeGet(a, 'reason'),
        retryAfterSec: safeGet(a, 'retryAfterSec'),
      };
      if (snap.id !== 'local' && snap.status !== 'ok') list.push(snap);
    }
    return list
      .map((a) => {
        const id = a.id;
        const known = typeof id === 'string' && Object.hasOwn(META, id) ? META[id] : null;
        const name = known ? known.label.split(' (')[0] : scrubText(id, 40) || 'провайдер';
        const ra = Number(a.retryAfterSec);
        return (
          name +
          ': ' +
          reasonRu(a.reason) +
          (Number.isFinite(ra) && ra > 0
            ? ', повтор через ' + Math.min(86400, Math.max(1, Math.ceil(ra))) + ' с'
            : '') /* DH1946D16-ZHT07 */
        ); // П24BL-NJ07 срок сервера в подписи
      })
      .join('; ');
  }
  // Линейный разбор [текст](url)/![alt](url)/[текст]: пары скобок
  // стеком за один проход, рендер вложенными частями без копий
  // на каждом уровне. Пустые [] и [x]() — литералы, как раньше.
  function stripBracketLinks(s) {
    const match = new Map();
    const paren = new Map();
    const stack = [];
    const pstack = [];
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '[') stack.push(i);
      else if (s[i] === ']' && stack.length) match.set(stack.pop(), i);
      else if (s[i] === '(') pstack.push(i);
      else if (s[i] === ')' && pstack.length) paren.set(pstack.pop(), i);
    }
    if (!match.size) return s;
    const root = [];
    const frames = [{ parts: root, open: -1, image: false }];
    let i = 0;
    while (i < s.length) {
      const top = frames[frames.length - 1];
      if (s[i] === '!' && s[i + 1] === '[' && match.get(i + 1) > i + 2) {
        frames.push({ parts: [], open: i + 1, image: true });
        i += 2;
      } else if (s[i] === '[' && match.get(i) > i + 1) {
        frames.push({ parts: [], open: i, image: false });
        i += 1;
      } else if (s[i] === ']' && frames.length > 1 && match.get(top.open) === i) {
        frames.pop();
        const parent = frames[frames.length - 1].parts;
        const urlEnd = s[i + 1] === '(' ? paren.get(i + 1) : undefined;
        if (urlEnd != null && urlEnd > i + 2) {
          parent.push(top.parts);
          i = urlEnd + 1;
        } else {
          if (top.image) parent.push('!');
          parent.push(top.parts);
          i += 1;
        }
      } else {
        top.parts.push(s[i]);
        i += 1;
      }
    }
    while (frames.length > 1) {
      const f = frames.pop();
      const parent = frames[frames.length - 1].parts;
      if (f.image) parent.push('!');
      parent.push('[');
      parent.push(f.parts);
    }
    const out = [];
    const walk = [root];
    while (walk.length) {
      const item = walk.pop();
      if (Array.isArray(item)) {
        for (let j = item.length - 1; j >= 0; j--) walk.push(item[j]);
      } else out.push(item);
    }
    return out.join('');
  }
  function stripMarkdown(t) {
    let s = '';
    try {
      s = String(t || '');
    } catch {
      s = '';
    }
    // IW17: ссылки/картинки — только текст, URL не печатается;
    // spoiler/code/strike/HTML — разметка снимается, теги не живут.
    // KG24: вложенная ссылка [[x]](url) — URL не остаётся.
    // LQ16-230: скобки — линейный стек-скан, не regex: 20k '[' давали
    // квадратный backtracking (~8 с) и морозили валидацию ответа AI.
    // П25BU-NU07: ссылочная сноска [текст][1] и footnote [^1] — только
    // текст, цифра сноски не остаётся; курсив подчёркиванием снимается
    // на границах слов (ник с __ цел), умножение — знак ×, как cleanAiText.
    s = s.replace(/＊/g, '*').replace(/＃/g, '#'); // П29PW07 fullwidth
    // Фаза31: капы длины — без них 20k '[' давали квадрат в regex
    // сносок (~1 с) в обход линейного stripBracketLinks ниже.
    s = s.replace(/!?\[([^\]]{0,500})\]\[[^\]]{0,100}\]/g, '$1').replace(/\[\^[^\]]{0,100}\]/g, '');
    s = s.replace(/==([^=\n]+)==/g, '$1').replace(/==+/g, ''); // П29PW07 highlight
    s = s
      .split('\n')
      .filter((line) => !/^\s*(?:=+|-{3,})\s*$/.test(line))
      .map((line) => line.replace(/^\s*[-*+]\s+\[[ xX]\]\s*/, '• '))
      .join('\n'); // П29PW07 setext/task-list
    s = stripBracketLinks(s);
    s = s.replace(/(^|[\s(«"'])_([^_\n]+)_(?=$|[\s).,;:!?%»"'])/gm, '$1$2');
    s = s.replace(/(\d)\s*\*\s*(?=\d)/g, '$1×');
    // KH26-230: голый URL — тоже не в совет/экспорт.
    s = s.replace(/\b(?:https?:\/\/|www\.)\S+/gi, '');
    s = s.replace(/\|\|([^|]+)\|\|/g, '$1');
    s = s.replace(/~~([^~]+)~~/g, '$1');
    s = s.replace(/```[\s\S]*?```/g, (m) => m.replace(/```\w*\n?/g, '').replace(/```/g, ''));
    s = s.replace(/`([^`]+)`/g, '$1');
    s = s.replace(/<[^<>]*>/g, ' '); // KG31: не квадратично на '<<<<…'
    s = s.replace(/\*\*([^*]+)\*\*/g, '$1');
    s = s.replace(/__([^_]+)__/g, '$1');
    s = s.replace(/(^|\n)\s*#{1,6}\s*/g, '$1');
    s = s.replace(/(^|\n)\s*\*\s+/g, '$1• ');
    s = s.replace(
      /[\u2217\u2042\u204e\u2055\u2605\u2606\u2726-\u273f\u2749-\u274b\u22c6\u2b50-\u2b5f\u066d\uff0a]/g,
      '',
    ); /* DH1806D16-ZGG06 */
    s = s.replace(/\*/g, '');
    s = s.replace(/\|\|/g, '').replace(/~~/g, '').replace(/`/g, '');
    s = s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
    return s.trim();
  }
  return Object.freeze({
    CHAIN,
    CHAIN_ORDER,
    META,
    safeGet,
    scrubText,
    reasonRu,
    failureSummary,
    stripMarkdown,
  });
});
