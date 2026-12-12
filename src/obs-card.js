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
  let out = '';
  for (const ch of v) {
    const code = ch.codePointAt(0);
    // Bidi/zero-width (подделка ника на стриме), XML-невалидные
    // U+FFFE/U+FFFF и одиночные суррогаты вырезаем.
    if (
      /[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff\ufff9-\ufffb\ufffe\uffff\ud800-\udfff]/.test(
        ch,
      )
    )
      continue;
    out += code < 32 || (code >= 127 && code <= 159) ? ' ' : ch;
  }
  // Режем по кодовым точкам, не по UTF-16 единицам: slice мог разрезать
  // суррогатную пару эмодзи в нике пополам.
  return [...out.replace(/\s+/g, ' ').trim()].slice(0, max || 80).join('');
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
  const v = nonNeg(n);
  // AF12: абсурд не печатаем как факт и не как 1e+308.
  if (v == null || v > 1e12) return '—';
  return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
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
    damage: capped(b.damage, 50000),
    frags: cappedCount(b.frags, 20),
    assisted: capped(b.assisted, 50000),
    blocked: capped(b.blocked, 50000),
    xp: capped(b.xp, 100000),
    credits: capped(b.credits, 10000000),
    survived: typeof b.survived === 'boolean' ? b.survived : null,
    // Знак — только целое 0..4 (2.5 печатал «undefined» в SVG).
    mastery: masteryRaw != null && masteryRaw <= 4 ? masteryRaw : null,
    generatedAt: isoOrNull(o.generatedAt) || new Date().toISOString(),
  };
  if (
    data.damage == null &&
    data.frags == null &&
    data.assisted == null &&
    data.blocked == null &&
    data.xp == null &&
    data.credits == null &&
    !(data.mastery >= 1) &&
    !data.tank &&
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
  if (d.empty) {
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
  const resultText = cleanText(d.result, 40) || 'Бой';
  // AF13: длинная строка сжимается textLength'ом в ширину карточки,
  // а не уезжает за правый край.
  const fitAttrs = (text, fontSize, maxWidth) =>
    [...String(text)].length * fontSize * 0.55 > maxWidth
      ? ' textLength="' + maxWidth + '" lengthAdjust="spacingAndGlyphs"'
      : '';
  // ПAR230: render применяет те же потолки, что battleCardData, даже
  // если данные пришли в обход неё.
  const stats = [
    ['Урон', fmtInt(capped(d.damage, 50000))],
    ['Фраги', fmtInt(cappedCount(d.frags, 20))],
    ['Ассист', fmtInt(capped(d.assisted, 50000))],
    ['Блок', fmtInt(capped(d.blocked, 50000))],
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
  if (capped(d.xp, 100000) != null) extra.push('Опыт: ' + fmtInt(capped(d.xp, 100000)));
  if (capped(d.credits, 10000000) != null)
    extra.push('Кредиты: ' + fmtInt(capped(d.credits, 10000000)));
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
