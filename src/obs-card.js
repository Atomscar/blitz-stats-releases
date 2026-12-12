// obs-card.js — карточка боя SVG 1200x630 и строгие числовые/текстовые
// помощники OBS-оверлея (вынесено из obs-overlay.js ради ratchet ≤600).
// Нет данных — null и «—», не 0; невозможное — null, не кламп.

const { validDateStr } = require('./strict-num230.js');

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
  // ПAZ230 (AZ11): max валидируем — явный 0/NaN раньше через `max||80`
  // давал 80 символов, отрицательный резал с конца. Дефолт 80 — только
  // при undefined; битый max — честный 0.
  const limit =
    max === undefined
      ? 80
      : typeof max === 'number' && Number.isFinite(max) && max > 0
        ? Math.floor(max)
        : 0;
  if (limit === 0) return '';
  let out = '';
  for (const ch of v) {
    const code = ch.codePointAt(0);
    // Bidi/zero-width (подделка ника на стриме), XML-невалидные
    // U+FFFE/U+FFFF и одиночные суррогаты вырезаем. ПAZ230 (AZ12):
    // + невидимки/заполнители U+034F, U+115F/U+1160, U+17B4/U+17B5,
    // U+2800 (braille blank), U+3164, U+FFA0 — невидимый суффикс ника.
    if (
      code === 0x034f ||
      code === 0x17b4 ||
      code === 0x17b5 ||
      /[\u00ad\u061c\u115f\u1160\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\u2800\u3164\ufeff\uffa0\ufff9-\ufffb\ufffe\uffff\ud800-\udfff]/.test(
        ch,
      )
    )
      continue;
    out += code < 32 || (code >= 127 && code <= 159) ? ' ' : ch;
  }
  // Режем по кодовым точкам, не по UTF-16 единицам: slice мог разрезать
  // суррогатную пару эмодзи в нике пополам.
  return [...out.replace(/\s+/g, ' ').trim()].slice(0, limit).join('');
}
function escXml(s) {
  return cleanText(s == null ? '' : String(s), 200)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
function fmtInt(n) {
  // ПAZ230 (AZ10): дробное — невозможное для целого счётчика:
  // fmtInt(0.4) округлял в выдуманный «0» вместо «—».
  const v = countOrNull(n);
  // AF12: абсурд не печатаем как факт и не как 1e+308.
  if (v == null || v > 1e12) return '—';
  return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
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

// ---------- п.21: алерты (только за последний бой: рекорд урона/фрагов,
function isoOrNull(v) {
  // ПAR230: только ISO-форма с реальной календарной датой: '0' парсился
  // в 2000 год, '2026-02-31' откатывался на 3 марта.
  if (typeof v !== 'string') return null;
  const m =
    /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(
      v,
    );
  if (!m || !validDateStr(m[1])) return null;
  if (m[2] != null && (+m[2] > 23 || +m[3] > 59 || (m[4] != null && +m[4] > 59))) return null;
  return Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null;
}
function firstCleanText(values, max) {
  // Не-строка (число tankName) не блокирует строковый fallback tank.
  for (const v of values) {
    const s = cleanText(v, max);
    if (s) return s;
  }
  return '';
}

// ---------- п.49: карточка боя (отсутствующее — null/«—», не ноль) ----------
function battleCardData(battle, opts) {
  const b = isObj(battle) ? battle : null;
  if (!b) return { empty: true };
  const o = opts || {};
  const draw = b.result === 'draw' && b.win !== true && b.win !== false;
  // AF13: конфликт win/result — честный «Бой», не победа по умолчанию.
  const conflict =
    (b.win === true && (b.result === 'loss' || b.result === 'draw')) ||
    (b.win === false && (b.result === 'win' || b.result === 'draw'));
  const win = conflict
    ? null
    : b.win === true || b.result === 'win'
      ? true
      : b.win === false || b.result === 'loss'
        ? false
        : null;
  const masteryRaw = countOrNull(b.mastery);
  const data = {
    empty: false,
    nickname: cleanText(o.nickname || '', 40),
    result: win === true ? 'Победа' : win === false ? 'Поражение' : draw ? 'Ничья' : 'Бой',
    win,
    draw,
    tank: firstCleanText([b.tankName, b.tank], 40) || null,
    map: cleanText(b.map || '', 40) || null,
    mode: firstCleanText([b.mode, b.roomType], 40) || null,
    // ПAZ230 (AZ10): боевые числа целые — дробные невозможны, null,
    // а не округление (capped остаётся для средних в obs-overlay).
    damage: cappedCount(b.damage, 50000),
    frags: cappedCount(b.frags, 20),
    assisted: cappedCount(b.assisted, 50000),
    blocked: cappedCount(b.blocked, 50000),
    xp: cappedCount(b.xp, 100000),
    credits: cappedCount(b.credits, 10000000),
    survived: typeof b.survived === 'boolean' ? b.survived : null,
    // Знак — только целое 0..4 (2.5 печатал «undefined» в SVG).
    mastery: masteryRaw != null && masteryRaw <= 4 ? masteryRaw : null,
    // ПAZ230 (AZ13): битый generatedAt — честный null, не выдуманное
    // «сейчас»; момент формирования ставит вызывающий явно.
    generatedAt: isoOrNull(o.generatedAt),
  };
  // ПAZ230 (AZ09): empty — только когда пусты ВСЕ показываемые поля,
  // включая survived/map/mode (бой только с survived раньше считался
  // «Боя пока нет», остаток ПAR5 по map/mode закрыт здесь же).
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
  const d = isObj(data) ? data : { empty: true };
  const font = "'Segoe UI', Arial, sans-serif";
  const accent = d.win === true ? '#3fce62' : d.win === false ? '#ff8585' : '#ff7a1a';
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
    '" font-size="26" fill="#9aa7b5">Карточка боя' +
    (cleanText(d.nickname, 40) ? ' · ' + escXml(cleanText(d.nickname, 40)) : '') +
    '</text>';
  // ПAZ230 (AZ14): empty строго boolean — строка 'false' из
  // импорта/синка прятала реальные данные за «Боя пока нет».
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
  // ПAZ230 (AZ15): текст результата выводим из win/draw, а не доверяем
  // строке result — {result:'Победа',win:false} печатал «Победа»
  // красным акцентом поражения. Конфликт/неизвестное — честный «Бой».
  const resultText =
    d.win === true ? 'Победа' : d.win === false ? 'Поражение' : d.draw === true ? 'Ничья' : 'Бой';
  // AF13: длинная строка сжимается textLength'ом в ширину карточки,
  // а не уезжает за правый край. ПAZ230 (AZ16): ширина по классам
  // глифов — CJK/emoji ~1.0em, оценка 0.55 недооценивала вдвое и
  // строка уезжала за край без textLength.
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
    return 0.55;
  };
  const fitAttrs = (text, fontSize, maxWidth) =>
    [...String(text)].reduce((sum, ch) => sum + glyphEm(ch), 0) * fontSize > maxWidth
      ? ' textLength="' + maxWidth + '" lengthAdjust="spacingAndGlyphs"'
      : '';
  // ПAR230: render применяет те же потолки, что battleCardData, даже
  // если данные пришли в обход неё.
  const stats = [
    ['Урон', fmtInt(cappedCount(d.damage, 50000))],
    ['Фраги', fmtInt(cappedCount(d.frags, 20))],
    ['Ассист', fmtInt(cappedCount(d.assisted, 50000))],
    ['Блок', fmtInt(cappedCount(d.blocked, 50000))],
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
  if (cappedCount(d.credits, 10000000) != null)
    extra.push('Кредиты: ' + fmtInt(cappedCount(d.credits, 10000000)));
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
    '" font-size="22" fill="#6b7a8c">Сформировано из данных боя · Blitz Stats</text>' +
    '</svg>'
  );
}

module.exports = {
  strictNum,
  nonNeg,
  countOrNull,
  isObj,
  cleanText,
  escXml,
  fmtInt,
  capped,
  cappedCount,
  isoOrNull,
  battleCardData,
  renderBattleCardSvg,
  CARD_W,
  CARD_H,
};
