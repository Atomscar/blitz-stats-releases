// key-layout.js — ввод ключей/ника в русской раскладке (2.2.8, П4б).
// Правильный ключ, набранный при включённой русской раскладке или
// вставленный с кириллическими омоглифами (А В С Е Н К М выглядят как
// латиница), раньше молча отклонялся «Ключ неверный» без подсказки.
// Своя карта раскладки, без внешних зависимостей. Чистый модуль.
// Ключи здесь не логируются и никуда не отправляются — только логика
// ввода: перекодировка принимается лишь когда результат проходит
// проверку формата (для лицензии — контрольную сумму, она и арбитр
// между вариантом раскладки и вариантом омоглифов).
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
// Полноширинная латиница/цифры из вставки (ａ) — NFKC; греческие
// омоглифы — картой выше. Возвращает строку как есть, если менять нечего.
function normalizePaste(s) {
  return String(s || '')
    .normalize('NFKC')
    .split('')
    .map((c) => GREEK_HOMOGLYPHS[c] || c)
    .join('');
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
  const pasted = normalizePaste(input);
  const direct = checkNormalized(normalizeKey(pasted));
  if (direct && pasted !== input) {
    return { ok: true, key: direct, layoutFixed: true, message: PASTE_HINT };
  }
  if (direct) return { ok: true, key: direct, layoutFixed: false, message: '' };
  if (hasCyrillic(pasted)) {
    for (const v of layoutVariants(pasted)) {
      const fixed = checkNormalized(normalizeKey(v));
      if (fixed) return { ok: true, key: fixed, layoutFixed: true, message: LAYOUT_HINT };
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
  const raw = input.trim();
  const pasted = normalizePaste(raw);
  if (pasted !== raw && /^[0-9a-fA-F]{32}$/.test(pasted)) {
    return { value: pasted, layoutFixed: true, rejected: false, message: PASTE_HINT };
  }
  if (!hasCyrillic(raw)) return { value: raw, layoutFixed: false, rejected: false, message: '' };
  const valid = layoutVariants(pasted)
    .map((v) => v.trim())
    .filter((cand) => /^[0-9a-fA-F]{32}$/.test(cand));
  // ПAZ230 (AZ22): смешанный ввод (латиница + кириллица), где варианты
  // раскладки и омоглифов оба валидны как hex и различаются (в = d по
  // клавише, b омоглифом), — неоднозначен: арбитра нет, угадайка
  // записала бы чужой application_id. Чистая кириллица — набор в
  // русской раскладке, вариант раскладки первый (защита AZP5).
  if (/[A-Za-z]/.test(pasted) && new Set(valid).size > 1) {
    return {
      value: raw,
      layoutFixed: false,
      rejected: true,
      message:
        'Ключ не сохранён: ввод неоднозначен (смешаны латиница и кириллица) — ' +
        'переключите на английскую раскладку и введите ключ ещё раз.',
    };
  }
  if (valid.length > 0) {
    return { value: valid[0], layoutFixed: true, rejected: false, message: LAYOUT_HINT };
  }
  return {
    value: raw,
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
  const raw = input.trim();
  const pasted = normalizePaste(raw);
  if (pasted !== raw && /^[A-Za-z0-9_]{2,64}$/.test(pasted)) {
    return {
      value: pasted,
      layoutFixed: true,
      // ПAZ230 (AZ21): fullwidth/греческий фикс — не русская раскладка.
      message: 'Исправили похожие символы — ищем как «' + pasted + '».',
    };
  }
  if (!hasCyrillic(raw)) return { value: raw, layoutFixed: false, message: '' };
  for (const v of layoutVariants(pasted)) {
    const cand = v.trim();
    if (/^[A-Za-z0-9_]{2,64}$/.test(cand)) {
      return {
        value: cand,
        layoutFixed: true,
        message: 'Похоже, ник набран в русской раскладке — ищем как «' + cand + '».',
      };
    }
  }
  return { value: raw, layoutFixed: false, message: '' };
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
  fixApiKey,
  fixNickname,
  LAYOUT_HINT,
  LAYOUT_HINT_REJECT,
  PASTE_HINT,
};
