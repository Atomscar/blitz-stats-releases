// key-layout.js — ввод ключей/ника в русской раскладке (2.2.8, П4б).
// Правильный ключ, набранный при включённой русской раскладке или
// вставленный с кириллическими омоглифами (А В С Е Н К М выглядят как
// латиница), раньше молча отклонялся «Ключ неверный» без подсказки.
// Своя карта раскладки, без внешних зависимостей. Чистый модуль.
// Ключи здесь не логируются и никуда не отправляются — только логика
// ввода: перекодировка принимается лишь когда результат проходит
// проверку формата (для лицензии — контрольную сумму, она и арбитр
// между вариантом раскладки и вариантом омоглифов).
const { collectNick } = require('./key-nick230.js'); // П28NF28-NF06
const crypto = require('node:crypto');

// Позиции клавиш: ЙЦУКЕН -> QWERTY (нижний регистр; верхний — та же
// клавиша с Shift, регистр сохраняем).
const RU_KEYS = 'йцукенгшщзхъфывапролджэячсмитьбюё';
const EN_KEYS = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";
// Омоглифы: кириллица, выглядящая как латиница (вставка из документа).
// Украинская раскладка: і на клавише ы (s), ї — ъ (]), є — э ('), ґ — ё (`).
const UA_KEYS = { і: 's', І: 'S', ї: ']', Ї: '}', є: "'", Є: '"', ґ: '`', Ґ: '~' };
// Греческие омоглифы вставки (Α выглядит как A и т.д.).
const GREEK_HOMOGLYPHS = {
  Α: 'A',
  Β: 'B',
  Ε: 'E',
  Ζ: 'Z',
  Η: 'H',
  Ι: 'I',
  Κ: 'K',
  Μ: 'M',
  Ν: 'N',
  Ο: 'O',
  Ρ: 'P',
  Τ: 'T',
  Χ: 'X',
  ο: 'o',
  ν: 'v',
  // ПAZ230 (AZ23): строчные греческие омоглифы (α выглядит как a и т.д.).
  α: 'a',
  ε: 'e',
  ι: 'i',
  κ: 'k',
  μ: 'u',
  ρ: 'p',
  τ: 't',
  υ: 'u',
  χ: 'x',
  ω: 'w',
};
// JY13-230: армянские/чероки омоглифы вставки (Ա/Ꭺ выглядят как A):
// раньше такой ключ молча отклонялся без подсказки. Для лицензии
// арбитр — контрольная сумма, ложная замена её не пройдёт.
const EXTRA_HOMOGLYPHS = {
  Ա: 'A',
  Ե: 'E',
  Զ: 'Z',
  Ի: 'I',
  Լ: 'L',
  Խ: 'X',
  Կ: 'K',
  Հ: 'H',
  Մ: 'M',
  Ս: 'S',
  Վ: 'V',
  Տ: 'T',
  Օ: 'O',
  Ֆ: 'F',
  Ꭺ: 'A',
  Ꭼ: 'E',
  Ꭲ: 'I',
  Ꭱ: 'R',
  Ꮋ: 'H',
  Ꮯ: 'C',
  Ꮦ: 'T',
  Ꮻ: 'W',
};
// Полноширинная латиница/цифры из вставки (ａ) — NFKC; греческие
// омоглифы — картой выше. Возвращает строку как есть, если менять нечего.
function normalizePaste(s) {
  return (
    String(s || '')
      .normalize('NFKC')
      // П23AV-EB08: типографские тире из письма/документа — разделитель '-',
      // невидимые zero-width из вставки убираются (checksum остаётся арбитром).
      .replace(/[\u2010-\u2015\u2212]/g, '-')
      // П27EV-VN03: весь класс Cf (bidi/isolate/мягкий перенос/tag),
      // а не только zero-width, плюс variation selectors: невидимка
      // из письма не ломает верный ключ, арбитр — формат/checksum.
      .replace(/(?:\p{Cf}|[\uFE00-\uFE0F])/gu, '')
      // DH1529D16-ZET02: комбинирующее ударение после латинской буквы/
      // цифры из PDF/письма складывается к базовой, как в нике;
      // предкомпонованная латиница (Á) — та же базовая буква.
      .replace(/([A-Za-z0-9])[\u0300-\u036f]+/g, '$1')
      .replace(/[\u00c0-\u024f]/g, (c) => c.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
      .split('')
      .map((c) => GREEK_HOMOGLYPHS[c] || EXTRA_HOMOGLYPHS[c] || c)
      .join('')
  );
}
const HOMOGLYPHS = {
  А: 'A',
  В: 'B',
  Е: 'E',
  К: 'K',
  М: 'M',
  Н: 'H',
  О: 'O',
  Р: 'P',
  С: 'C',
  Т: 'T',
  Х: 'X',
  У: 'Y', // FM09-230: заглавная У — омоглиф Y (строчная у уже была)
  а: 'a',
  е: 'e',
  о: 'o',
  р: 'p',
  с: 'c',
  х: 'x',
  у: 'y',
  в: 'b',
  к: 'k',
  м: 'm',
  н: 'h',
  т: 't',
  // ПAZ230 (AZ23): сербская ѕ как s, ј как j, һ как h.
  ѕ: 's',
  Ѕ: 'S',
  ј: 'j',
  Ј: 'J',
  һ: 'h',
  Һ: 'H',
};

const LAYOUT_HINT = 'Похоже, ключ набран в русской раскладке — исправили автоматически.';
const LAYOUT_HINT_REJECT =
  'Похоже, включена русская раскладка — переключите на английскую и введите ключ ещё раз.';
// ПAZ230 (AZ21): fullwidth/греческий фикс вставки — не русская
// раскладка; подпись называет то, что произошло (урок 2.2.6 №4).
const PASTE_HINT = 'Исправили похожие символы в ключе автоматически.';
const LABEL_HINT = 'Убрали подпись из письма — ключ принят.'; // П29RL29-RL04 подпись называет то, что произошло

function hasCyrillic(s) {
  return /[Ѐ-ӿ]/.test(String(s || ''));
}

// ПAZ230 (AZ20): заглавная пунктуация — Shift-ряд той же клавиши,
// а не нижний ряд (en.toUpperCase() для пунктуации — та же клавиша).
const SHIFT_PUNCT = { Х: '{', Ъ: '}', Ж: ':', Э: '"', Б: '<', Ю: '>', Ё: '~' };
function convertLayout(s) {
  return String(s || '')
    .split('')
    .map((c) => {
      if (UA_KEYS[c]) return UA_KEYS[c];
      if (SHIFT_PUNCT[c]) return SHIFT_PUNCT[c];
      const i = RU_KEYS.indexOf(c.toLowerCase());
      if (i < 0) return c;
      const en = EN_KEYS[i];
      return c === c.toLowerCase() ? en : en.toUpperCase();
    })
    .join('');
}

function convertHomoglyphs(s) {
  return String(s || '')
    .split('')
    .map((c) => HOMOGLYPHS[c] || c)
    .join('');
}

// Кандидаты перекодировки: раскладка и омоглифы дают разные результаты
// для части букв — пробуем оба, валиден тот, что прошёл формат.
function layoutVariants(s) {
  if (!hasCyrillic(s)) return [];
  // Смешанный ввод (латиница + пара кириллических букв) — скорее
  // вставка с омоглифами; сплошная кириллица — набор в русской
  // раскладке. Для ключа арбитр checksum, для ника порядок важен.
  const str = String(s);
  const cyr = (str.match(/[Ѐ-ӿ]/g) || []).length;
  const lat = (str.match(/[A-Za-z]/g) || []).length;
  // Кириллица доминирует — набор в русской раскладке (в = d по клавише,
  // а не омоглиф b: иначе смешанный ключ молча станет чужим hex).
  // Пара кириллических букв среди латиницы — вставка с омоглифами.
  const ordered =
    lat > 0 && cyr <= lat
      ? [convertHomoglyphs(s), convertLayout(s)]
      : [convertLayout(s), convertHomoglyphs(s)];
  const out = [];
  for (const v of ordered) {
    if (v !== s && !out.includes(v)) out.push(v);
  }
  return out;
}

// ---------- Лицензионный ключ ----------
// Формат XXXX-XXXX-XXXX-XXXX, алфавит без неоднозначных символов,
// последняя группа — контрольная сумма первых 12 (SHA-256).
const KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function keyChecksum(first12) {
  const h = crypto
    .createHash('sha256')
    .update(first12 + '|BLITZ-STATS-KEY-V1')
    .digest();
  let out = '';
  for (let i = 0; i < 4; i++) out += KEY_ALPHABET[h[i] % KEY_ALPHABET.length];
  return out;
}
function normalizeKey(k) {
  return String(k || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}
// CW-D14: разделители — только канонические: ключ целиком (16 символов)
// или группы 4-4-4-4 через '-'/' '. Мусор вида 'A! B! C...' раньше
// вырезался normalizeKey и проходил checksum как вставленное предложение.
function hasCanonicalKeyShape(s) {
  const t = String(s || '').trim();
  return (
    /^[A-Za-z0-9\u0400-\u04FF]{16}$/.test(t) ||
    /^[A-Za-z0-9\u0400-\u04FF]{4}[- ][A-Za-z0-9\u0400-\u04FF]{4}[- ][A-Za-z0-9\u0400-\u04FF]{4}[- ][A-Za-z0-9\u0400-\u04FF]{4}$/.test(
      t,
    )
  );
}
// П24BM-NM01: серверный ключ BS-XXXX-XXXX-XXXX-XXXX-XXXX (пять групп,
// последний символ — контрольный, взвешенная сумма первых 19, как
// keyChecksumOk серверного воркера). Локальная проверка обязана знать
// форму, иначе fallback при недоступности сервера называл верный по
// форме ключ неверным. Активацию серверного ключа решает только сервер:
// validate помечает serverKey, локальный путь честно отказывает.
function checkServerKey(s) {
  const t = String(s || '')
    .trim()
    .toUpperCase();
  // П26EN-VA11: серверный ключ без дефисов (BS+20) — та же вставка,
  // что legacy без дефисов; контрольная сумма остаётся арбитром,
  // возвращаем каноническую форму с дефисами.
  const m =
    /^BS-([A-Z0-9]{4})-([A-Z0-9]{4})-([A-Z0-9]{4})-([A-Z0-9]{4})-([A-Z0-9]{4})$/.exec(t) ||
    /^BS([A-Z0-9]{20})$/.exec(t);
  if (!m) return null;
  const body = m.slice(1).join('');
  for (const c of body) if (!KEY_ALPHABET.includes(c)) return null;
  let sum = 0;
  for (let i = 0; i < 19; i++) sum += KEY_ALPHABET.indexOf(body[i]) * (i + 1);
  if (KEY_ALPHABET[sum % 32] !== body[19]) return null;
  return 'BS-' + [0, 4, 8, 12, 16].map((i) => body.slice(i, i + 4)).join('-');
}
function checkNormalized(n) {
  if (n.length !== 16) return null;
  for (const c of n) if (!KEY_ALPHABET.includes(c)) return null;
  if (n.slice(12) !== keyChecksum(n.slice(0, 12))) return null;
  return n.slice(0, 4) + '-' + n.slice(4, 8) + '-' + n.slice(8, 12) + '-' + n.slice(12, 16);
}
// -> {ok, key, layoutFixed, message}. Валидный латинский ключ — как
// раньше, без подсказки. Кириллица + перекодировка прошла checksum —
// принять с честной подсказкой. Кириллица и не прошла — отказ с
// подсказкой про раскладку, а не голое «Ключ неверный».
function validateLicenseKey(input) {
  // ПAZ230 (AZ24): ключ — только строка; массив из двух половин раньше
  // склеивался запятой через String(input) и проходил checksum.
  if (typeof input !== 'string') {
    return {
      ok: false,
      key: '',
      layoutFixed: false,
      message: 'Ключ неверный, проверьте и попробуйте ещё раз',
    };
  }
  // П28MH28 (MH10): кап длины до trim/normalizePaste, как fixApiKey (IV03).
  if (input.length > 1024)
    return {
      ok: false,
      key: '',
      layoutFixed: false,
      message: 'Ключ неверный, проверьте и попробуйте ещё раз',
    };
  // П28LI28 (LL06): пустой/пробельный ввод — не «неверный ключ»:
  // покупатель ничего не вводил, текст честно просит ввести ключ.
  if (!input.trim()) {
    return { ok: false, key: '', layoutFixed: false, message: 'Введите ключ — поле пустое' };
  }
  // П23BS-GC06: ключ из письма с переносом/табом между группами и в
  // обрамляющих кавычках — та же вставка, что пробелы; схлопываем
  // пробельные разделители и срезаем кавычки, checksum остаётся арбитром.
  const trimmedInput = input.trim();
  // П29RL29-RL03 (остаток QL03): подписи «Ваш ключ:»/«Ключ Pro:»/
  // «Ключ лицензии:» и точка в конце предложения — та же вставка из
  // письма, что «Ключ:»; checksum остаётся арбитром.
  const LABEL_RE_RL =
    /^(?:(?:ваш\s+)?ключ(?:\s+(?:активации|лицензии|blitz\s+stats|pro|для\s+pro))*|(?:your\s+)?(?:(?:license|licence|activation|pro)\s+)?key(?:\s+(?:activation|blitz\s+stats|pro))*|blitz\s+stats(?:\s+pro)?\s+key)\s*(?:[:：]|[-\u2013\u2014])\s*/i; /* DH2019D16-ZIE01 собственная строка письма «Ваш ключ Blitz Stats Pro:» и your/activation/pro key — тот же единый список подписей */ // DH1529D16-ZET01 тире-разделитель и «Ключ активации Pro:» — та же подпись из письма
  const stripLabelRL = (s) =>
    s
      .replace(/^["'«»“”„`*([{]+|["'«»“”„`*)\]}]+$/g, '') // DH0814D16-ZD04 скобки/markdown-обрамление из письма, checksum арбитр
      .trim()
      .replace(LABEL_RE_RL, '')
      .replace(/^["'«»“”„`*([{]+|["'«»“”„`*)\]}]+$/g, '')
      .replace(/[.,;!?:…]+$/, '') /* ПDH1649D16-ZFL03 */
      .replace(/(?<=[A-Za-z0-9\u0400-\u04FF])\s*[-_.]+\s*(?=[A-Za-z0-9\u0400-\u04FF])/g, '-') // П30UX04 пробелы вокруг дефисов из письма — тот же разделитель
      .replace(/\s+/g, '-');
  const pasted = stripLabelRL(normalizePaste(trimmedInput));
  const hadLabelRL = LABEL_RE_RL.test(trimmedInput.replace(/^["'«»“”„]+/, '').trim());
  const sepFixedZIE = /[A-Za-z0-9\u0400-\u04FF]\s*[_.]\s*[A-Za-z0-9\u0400-\u04FF]/.test(
    trimmedInput,
  ); /* DH2019D16-ZIE04 разделители «_»/«.» заменены на «-» — исправление названо, не молча */
  // П29RL29-RL04: снятие подписи/обрамления — не «похожие символы»;
  // PASTE_HINT только когда normalizePaste реально менял символы.
  let pasteHintRL =
    pasted !== stripLabelRL(trimmedInput)
      ? hadLabelRL
        ? 'Убрали подпись из письма и исправили похожие символы в ключе автоматически.' // DH1529D16-ZET06
        : PASTE_HINT
      : hadLabelRL && sepFixedZIE
        ? 'Убрали подпись из письма и исправили разделители в ключе автоматически.' /* DH2019D16-ZIE04 */
        : hadLabelRL
          ? LABEL_HINT
          : sepFixedZIE
            ? 'Исправили разделители в ключе автоматически.' /* DH2019D16-ZIE04 */
            : '';
  if (sepFixedZIE && pasteHintRL && !pasteHintRL.includes('разделители'))
    pasteHintRL += ' Исправили разделители в ключе автоматически.'; /* DH2019D16-ZIE04 */
  // DH1529D16-ZET06: омоглиф — «похожие символы», раскладка — только
  // когда сработала именно клавишная перекодировка; подпись названа.
  const variantHintZET = (kind) =>
    (kind === 'homoglyph'
      ? hadLabelRL
        ? 'Убрали подпись из письма и исправили похожие символы в ключе автоматически.'
        : PASTE_HINT
      : hadLabelRL
        ? 'Убрали подпись из письма. ' + LAYOUT_HINT
        : LAYOUT_HINT) +
    (sepFixedZIE ? ' Исправили разделители в ключе автоматически.' : ''); /* DH2019D16-ZIE04 */
  const variantCandidatesZET = () => {
    const homo = convertHomoglyphs(pasted);
    const layout = convertLayout(pasted);
    const ordered =
      layoutVariants(pasted)[0] === homo
        ? [
            [homo, 'homoglyph'],
            [layout, 'layout'],
          ]
        : [
            [layout, 'layout'],
            [homo, 'homoglyph'],
          ];
    return ordered.filter(([v], i) => v !== pasted && ordered.findIndex(([x]) => x === v) === i);
  };
  const serverKey = checkServerKey(pasted);
  if (serverKey) {
    // П29OZ29 (OZ04) + П29RL29-RL04: пробелы между группами и подпись
    // из письма — каноническая вставка, а не «похожие символы».
    return {
      ok: true,
      key: serverKey,
      serverKey: true,
      layoutFixed: !!pasteHintRL,
      message: pasteHintRL,
    };
  }
  if (hasCyrillic(pasted)) {
    for (const [v, kindZET] of variantCandidatesZET()) {
      const fixedServer = checkServerKey(v);
      if (fixedServer) {
        return {
          ok: true,
          key: fixedServer,
          serverKey: true,
          layoutFixed: true,
          message: variantHintZET(kindZET), // DH1529D16-ZET06
        };
      }
    }
  }
  if (!hasCanonicalKeyShape(pasted)) {
    return {
      ok: false,
      key: '',
      layoutFixed: false,
      message: 'Ключ неверный, проверьте и попробуйте ещё раз',
    };
  }
  const direct = checkNormalized(normalizeKey(pasted));
  // Пробелы между группами — каноническая форма, не «исправление»;
  // подпись из письма называется подписью (П29RL29-RL04).
  if (direct && pasteHintRL) {
    return { ok: true, key: direct, layoutFixed: true, message: pasteHintRL };
  }
  if (direct) return { ok: true, key: direct, layoutFixed: false, message: '' };
  if (hasCyrillic(pasted)) {
    for (const [v, kindZET] of variantCandidatesZET()) {
      const fixed = checkNormalized(normalizeKey(v));
      if (fixed)
        return { ok: true, key: fixed, layoutFixed: true, message: variantHintZET(kindZET) }; // DH1529D16-ZET06
    }
    return {
      ok: false,
      key: '',
      layoutFixed: false,
      message: 'Ключ неверный. ' + LAYOUT_HINT_REJECT,
    };
  }
  return {
    ok: false,
    key: '',
    layoutFixed: false,
    message: 'Ключ неверный, проверьте и попробуйте ещё раз',
  };
}

// ---------- Ключ WG API (application_id: 32 hex-символа) ----------
// Вмешиваемся только при кириллице: без неё поведение прежнее.
// -> {value, layoutFixed, rejected, message}
function fixApiKey(input) {
  // ПAZ230 (AZ24): не-строка — отказ, а не String(input) склейка.
  if (typeof input !== 'string') {
    return {
      value: '',
      layoutFixed: false,
      rejected: true,
      message: 'Ключ не сохранён: ключ должен быть текстом — введите application_id ещё раз.',
    };
  }
  // IV03-230: кап длины до normalizePaste/layoutVariants.
  if (input.length > 1024) {
    return {
      value: input.slice(0, 256),
      layoutFixed: false,
      rejected: true,
      message: 'Ключ не сохранён: application_id — 32 шестнадцатеричных символа без пробелов.',
    };
  }
  const raw = input.trim();
  const pasted = normalizePaste(raw);
  if (pasted !== raw && /^[0-9a-fA-F]{32}$/.test(pasted)) {
    return { value: pasted, layoutFixed: true, rejected: false, message: PASTE_HINT };
  }
  if (!raw) return { value: '', layoutFixed: false, rejected: false, message: '' };
  // DH1534-JE07: вставка из письма в кавычках или группами с пробелом,
  // как лицензионный ключ (GC06): кавычки по краям и пробельные
  // разделители срезаются, арбитр — ровно 32 hex после чистки.
  // П27FB-VS05: типографские кавычки и дефисные группы — та же вставка,
  // что у лицензионного ключа; арбитр прежний, ровно 32 hex.
  const unquoted = pasted
    .replace(/^["'\u00AB\u00BB`\u201C\u201D\u201E\u201A\u2018\u2019]+/, '')
    .replace(/["'\u00AB\u00BB`\u201C\u201D\u201E\u201A\u2018\u2019]+$/, '')
    .replace(/[\s\-\u2013\u2014]+/g, '');
  if (unquoted !== pasted && /^[0-9a-fA-F]{32}$/.test(unquoted)) {
    return { value: unquoted, layoutFixed: true, rejected: false, message: PASTE_HINT };
  }
  const labelledZFL = pasted
    .replace(/^["'«»“”„`*([{]+/, '')
    .replace(
      /^(?:(?:ваш\s+)?ключ(?:\s+(?:api|активации|лицензии|pro|для\s+pro))*|(?:your\s+)?(?:api[-_\s]?key|application[_\s-]?id|key))\s*(?:[:：]|[-\u2013\u2014])\s*/i /* DH2019D16-ZIE02 your API key / your application_id — тот же список подписей */,
      '',
    )
    .replace(/^["'«»“”„`*([{]+/, '') /* Ф31-ZLV10 кавычки после подписи — та же обёртка */
    .replace(/["'«»“”„`*)\]}]+$/, '')
    .replace(/[.,;!?:…]+$/, '')
    .replace(/[\s\-\u2013\u2014]+/g, ''); /* ПDH1649D16-ZFL04 подпись и хвост, арбитр 32 hex */
  if (labelledZFL !== pasted && /^[0-9a-fA-F]{32}$/.test(labelledZFL))
    return {
      value: labelledZFL,
      layoutFixed: true,
      rejected: false,
      message: /ключ|key|application/i.test(pasted) ? LABEL_HINT : PASTE_HINT,
    }; /* ПDH1649D16-ZFL04 подпись названа подписью, не раскладкой */
  // CJ23/CL3: application_id — ровно 32 hex; пробелы внутри, мусор и
  // 100k символов отклоняются локально, а не записываются как ключ.
  if (/^[0-9a-fA-F]{32}$/.test(raw))
    return { value: raw, layoutFixed: false, rejected: false, message: '' };
  // Ф31-ZLV10: композиция обёртки и раскладки — варианты считаются от
  // очищенного тела (подпись/кавычки/группы уже сняты в labelledZFL),
  // а не от всей строки с обёрткой, как у лицензионного ключа.
  const bodyZLV = labelledZFL;
  const hadLabelZLV = /ключ|key|application/i.test(pasted) && bodyZLV !== pasted;
  if (!hasCyrillic(bodyZLV)) {
    return {
      value: raw.slice(0, 256), // EF17-230: отклонённый ключ не эхоится целиком (100k)
      layoutFixed: false,
      rejected: true,
      message:
        'Ключ не сохранён: application_id — 32 шестнадцатеричных символа без пробелов. Проверьте ключ в кабинете разработчика Wargaming.',
    };
  }
  const valid = layoutVariants(bodyZLV)
    .map((v) => v.trim())
    .filter((cand) => /^[0-9a-fA-F]{32}$/.test(cand));
  // ПAZ230 (AZ22) + DF20: варианты раскладки и омоглифов оба валидны
  // как hex и различаются (в = d по клавише, b омоглифом) — ввод
  // неоднозначен НЕЗАВИСИМО от наличия латиницы: чистая кириллица
  // 'авс123…' даёт abc123… омоглифами и fdc123… раскладкой, арбитра
  // нет, угадайка записала бы чужой application_id.
  if (new Set(valid).size > 1) {
    // ПРЕЗ-230 (AK03/AZP5 vs AZ22/DF20): сплошная кириллица (>=90%
    // символов) — набор в русской раскладке, вариант клавиш побеждает
    // ('а'*32 -> f*32, 'a'+'в'*31 -> 'ad'*31). Смешанный ввод
    // (латиница/цифры заметной долей) неоднозначен — отказ ниже.
    const cyrCount = (bodyZLV.match(/[\u0400-\u04FF]/g) || [])
      .length; /* Ф31-ZLV10 тело без подписи */
    const letterCount = (bodyZLV.match(/[\u0400-\u04FFA-Za-z]/g) || []).length;
    const layoutCand = convertLayout(bodyZLV).trim();
    // IV16-230: знаменатель — только буквы, цифры нейтральны.
    if (
      letterCount > 0 &&
      cyrCount >= Math.ceil(letterCount * 0.95) &&
      valid.includes(layoutCand)
    ) {
      return {
        value: layoutCand,
        layoutFixed: true,
        rejected: false,
        message: hadLabelZLV ? 'Убрали подпись из письма. ' + LAYOUT_HINT : LAYOUT_HINT,
      }; /* Ф31-ZLV10 */
    }
    return {
      value: raw.slice(0, 256), // EF17-230: отклонённый ключ не эхоится целиком (100k)
      layoutFixed: false,
      rejected: true,
      message:
        'Ключ не сохранён: ввод неоднозначен (кириллица читается двумя способами) — ' +
        'переключите на английскую раскладку и введите ключ ещё раз.',
    };
  }
  if (valid.length > 0) {
    return {
      value: valid[0],
      layoutFixed: true,
      rejected: false,
      message: hadLabelZLV ? 'Убрали подпись из письма. ' + LAYOUT_HINT : LAYOUT_HINT,
    }; /* Ф31-ZLV10 */
  }
  return {
    value: raw.slice(0, 256), // EF17-230
    layoutFixed: false,
    rejected: true,
    message: 'Ключ не сохранён. ' + LAYOUT_HINT_REJECT,
  };
}

// ---------- Никнейм ----------
// Исправление только если результат валиден как ник (латиница, цифры,
// подчёркивание). Настоящий кириллический ввод не ломаем: если ни один
// вариант не валиден — возвращаем исходный как есть.
// -> {value, layoutFixed, message}
function fixNickname(input) {
  // ПAZ230 (AZ24): не-строка — пустой ник, а не String(input) склейка.
  if (typeof input !== 'string') return { value: '', layoutFixed: false, message: '' };
  // CW-D15: вход 100k символов не возвращается целиком в UI/лог/поиск.
  // JW11-230: невидимые вырезаем ДО капа 256 и собираем только первые
  // 257 видимых символов: префикс из 300 zero-width раньше съедал кап
  // и законный ник после него терялся; скан при этом ограничен.
  // П28NF28-NF06: сбор видимых — key-nick230 (огромный префикс невидимых
  // не сканируется посимвольно, ник после него не теряется).
  const collectedNick = collectNick(input);
  const collected = collectedNick.collected;
  const strippedAny = collectedNick.strippedAny;
  const raw = collected.trim();
  // GV02: невидимые символы убраны не молча — ник мог склеиться в чужой.
  const stripWarn = strippedAny
    ? 'Невидимые символы в нике убраны — проверьте, что ник тот самый.'
    : '';
  // GV01/GV24: валидный ник — 2+ символа, начинается с буквы/цифры.
  const NICK_RE = /^[A-Za-z0-9][A-Za-z0-9_]{1,63}$/;
  // EF16-230: ник длиннее 64 невозможен; обрезка до 64 изобрела бы
  // другого игрока — честный отказ целиком, не усечённый ник.
  // FM26-230: длина в кодовых точках, не в UTF-16 единицах.
  if ([...raw].length > 64) {
    return {
      value: '',
      layoutFixed: false,
      message: 'Ник слишком длинный (максимум 64 символа) — проверьте ввод.',
    };
  }
  // П27FS-WG07: fullwidth-буква с диакритикой (Ａ+U+0301) — NFKC даёт
  // A+U+0301, диакритика складывается к базовой букве, как в web-поиске.
  const pasted = normalizePaste(raw)
    .replace(/ß/g, 'ss')
    .replace(/[æÆ]/g, (c) => (c === 'Æ' ? 'AE' : 'ae'))
    .replace(/[œŒ]/g, (c) => (c === 'Œ' ? 'OE' : 'oe'))
    .replace(/[øØ]/g, (c) => (c === 'Ø' ? 'O' : 'o'))
    .replace(/[łŁ]/g, (c) => (c === 'Ł' ? 'L' : 'l'))
    .replace(/[đĐ]/g, (c) => (c === 'Đ' ? 'D' : 'd'))
    .replace(/[þÞ]/g, (c) => (c === 'Þ' ? 'TH' : 'th'))
    .replace(/[ðÐ]/g, (c) => (c === 'Ð' ? 'D' : 'd'))
    .replace(/[ħĦ]/g, (c) => (c === 'Ħ' ? 'H' : 'h'))
    .replace(/[ŋŊ]/g, (c) => (c === 'Ŋ' ? 'N' : 'n'))
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/([A-Za-z0-9_])[\u0300-\u036f]+/g, '$1')
    .replace(
      /([А-Яа-яЁёІіЇїЄєҐґ])[\u0300\u0301]+/g,
      '$1',
    ) /* П28KR28-KW03 ударение после цифры/кириллицы, ё/й целы */
    .normalize('NFC');
  // П28NF28-NF07: расширение лигатур/ß после проверки длины: результат
  // длиннее 64 — честное «слишком длинный», а не молча пустой ник.
  if ([...pasted].length > 64) {
    return {
      value: '',
      layoutFixed: false,
      message: 'Ник слишком длинный (максимум 64 символа) — проверьте ввод.',
    };
  }
  // П28KR28-KW03: ударение после кириллицы снято — видимый ник цел,
  // а не сырой ввод с комбинирующим знаком и не раскладка.
  if (pasted !== raw && /^[А-Яа-яЁё0-9][А-Яа-яЁё0-9_]{1,63}$/.test(pasted)) {
    return {
      value: pasted,
      layoutFixed: true,
      message: 'Исправили похожие символы — ищем как «' + pasted + '».',
    };
  }
  if (pasted !== raw && NICK_RE.test(pasted)) {
    return {
      value: pasted,
      layoutFixed: true,
      // ПAZ230 (AZ21): fullwidth/греческий фикс — не русская раскладка.
      message: 'Исправили похожие символы — ищем как «' + pasted + '».',
    };
  }
  if (!hasCyrillic(raw)) {
    // CJ23/FM10/GV01/GV24: '__', 'a!b', 'a', '_a' — не ник.
    // JW11-230: предупреждение о вырезанных невидимых не теряется
    // и на невалидном нике.
    if (raw && !NICK_RE.test(raw)) return { value: '', layoutFixed: false, message: stripWarn };
    return { value: raw, layoutFixed: false, message: stripWarn };
  }
  const validNicks = layoutVariants(pasted)
    .map((v) => v.trim())
    .filter((cand) => NICK_RE.test(cand));
  if (validNicks.length > 0) {
    const cand = validNicks[0];
    // DF21: два разных валидных варианта (в = b омоглифом, d по
    // клавише) — честно предупреждаем о неоднозначности, а не
    // молча ищем чужой ник.
    const other = validNicks.find((v) => v !== cand);
    return {
      value: cand,
      layoutFixed: true,
      message:
        'Похоже, ник набран в русской раскладке — ищем как «' +
        cand +
        '».' +
        (other
          ? ' Ввод неоднозначен: возможен также ник «' +
            other +
            '» — если не найдётся, проверьте раскладку.'
          : ''),
    };
  }
  // GV01: одиночный кириллический символ — тоже не ник, как латинский.
  if ([...raw].length < 2 || raw.startsWith('_'))
    return { value: '', layoutFixed: false, message: stripWarn }; // JW11-230
  return { value: raw, layoutFixed: false, message: stripWarn };
}

module.exports = {
  hasCyrillic,
  normalizePaste,
  convertLayout,
  convertHomoglyphs,
  layoutVariants,
  normalizeKey,
  keyChecksum,
  validateLicenseKey,
  checkServerKey,
  fixApiKey,
  fixNickname,
  LAYOUT_HINT,
  LAYOUT_HINT_REJECT,
  PASTE_HINT,
};
