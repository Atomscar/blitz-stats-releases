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
};

const LAYOUT_HINT = 'Похоже, ключ набран в русской раскладке — исправили автоматически.';
const LAYOUT_HINT_REJECT =
  'Похоже, включена русская раскладка — переключите на английскую и введите ключ ещё раз.';

function hasCyrillic(s) {
  return /[Ѐ-ӿ]/.test(String(s || ''));
}

function convertLayout(s) {
  return String(s || '')
    .split('')
    .map((c) => {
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
  const mixed = /[A-Za-z]/.test(String(s));
  const ordered = mixed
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
  const direct = checkNormalized(normalizeKey(input));
  if (direct) return { ok: true, key: direct, layoutFixed: false, message: '' };
  if (hasCyrillic(input)) {
    for (const v of layoutVariants(input)) {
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
  const raw = String(input || '').trim();
  if (!hasCyrillic(raw)) return { value: raw, layoutFixed: false, rejected: false, message: '' };
  for (const v of layoutVariants(raw)) {
    const cand = v.trim();
    if (/^[0-9a-fA-F]{32}$/.test(cand)) {
      return { value: cand, layoutFixed: true, rejected: false, message: LAYOUT_HINT };
    }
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
  const raw = String(input || '').trim();
  if (!hasCyrillic(raw)) return { value: raw, layoutFixed: false, message: '' };
  for (const v of layoutVariants(raw)) {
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
};
