// Blitz Stats — раздел А13 (п.152–156, 159/162 реэкспорт), чистое ядро без Electron. Распил порция 17: пара/TTL, захват, онбординг и WN8 — section-a13-wn8.js дословно; здесь экран результатов, медали, танк и предварительная запись; калибровка и сверка с API — section-a13-reconcile232.js (2.3.2).

const { OCR_MIXED_FOLD } = require('./ocr-consensus230.js'); // Ф38-A дедуп OCR fold
const SectionA = require('./section-a.js');
const SectionA13Wn8 = require('./section-a13-wn8.js');
// EY01/EY02/EY04-230 headroom: детект экрана и отпечаток боя — в wn8-core (лимит 600).
const {
  detectResultScreen,
  preliminaryFingerprint,
  parseTankName,
  canonicalMedalGroup,
} = require('./section-a13-wn8-core230.js'); // П26DS-SZ07+П28KV28-KX02+П29RW29-RW03
const SessionState = require('./session-state.js'); // П10 п.159/162/176
const A13Rec232 = require('./section-a13-reconcile232.js'); // 2.3.2 распил под 600
const { isObj, safeGet, snap, cleanStr, validIsoAt } = A13Rec232.helpers232;
const {
  OCR_CONFIDENCE_THRESHOLD,
  wilsonLowerBound,
  ocrCalibration,
  normalizeOcrConfidence,
  digitWordConfidence,
  reconcilePreliminary,
  apiWin,
} = A13Rec232;

const { strictNum, strictCount, normalizeResult } = require('./strict-num230.js');

// ПЧИС230: null/''/true/'5' — не числа; счётчики целые >= 0.
const escapeRe = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Границы слова/числа: «мастерская» — не «Мастер», IS внутри this и E 75 внутри the 750 не находятся.
function medalRe(phrase) {
  // Склонения названий («медаль Воина/Колобанова») — та же медаль, но «мастерская/воинственный» окончаниями не являются.
  return new RegExp(
    '(?<![\\p{L}\\p{N}-])' + escapeRe(phrase) + '(?:а|у|е|ом|ов|ы|s|es)?(?![\\p{L}\\p{N}-])',
    'iu',
  );
}
// ---------- п.152: экран результатов боя ----------

// Медали: только явные названия из текста, без догадок по иконкам. Список — подписи, которые OCR реально может прочитать на экране. «Медаль» не входит: общее слово, матчилось по любому упоминанию. Длинные названия первыми + маскировка отрезка: «Танкист-снайпер» не даёт ещё и «Снайпер» (ПА13 п.6).
// biome-ignore format: компактная таблица (лимит модуля)
const MEDAL_NAMES = [
  'Воин', 'Поддержка', 'Снайпер', 'Стальная стена', 'Основной калибр',
  'Танкист-снайпер', 'Мастер', 'Воїн', 'Майстер', 'Сталева стіна',
  'Основний калібр', 'Підтримка', 'Танкіст-снайпер', 'Support', 'Tank Sniper',
  'Warrior', 'Sniper', 'Steel Wall', 'High Caliber', 'Mastery',
];
// ПCV6-230: родительный падеж/множественное число OCR — та же медаль.
// biome-ignore format: компактная таблица (лимит модуля)
const MEDAL_ALIASES = [
  ['Поддержки', 'Поддержка'], ['Поддержку', 'Поддержка'], ['Warriors', 'Warrior'],
  ['Снайпера', 'Снайпер'], ['Воина', 'Воин'], ['Стальной стены', 'Стальная стена'],
  ['Стальную стену', 'Стальная стена'], ['Стальной стеной', 'Стальная стена'], ['Основного калибра', 'Основной калибр'],
  ['Основному калибру', 'Основной калибр'], ['Основным калибром', 'Основной калибр'], ['Танкиста-снайпера', 'Танкист-снайпер'],
];
// ПDJ2-230: RU и EN названия одной медали — одна медаль, не две; сохраняется первое встреченное написание.
// biome-ignore format: компактная таблица (лимит модуля)
const MEDAL_GROUPS = {
  Воин: 'warrior', Warrior: 'warrior', Снайпер: 'sniper',
  Sniper: 'sniper', 'Стальная стена': 'steel-wall', 'Steel Wall': 'steel-wall',
  'Основной калибр': 'high-caliber', 'High Caliber': 'high-caliber', Мастер: 'mastery',
  Mastery: 'mastery', Воїн: 'warrior', Майстер: 'mastery',
  'Сталева стіна': 'steel-wall', 'Основний калібр': 'high-caliber', Підтримка: 'support',
  Поддержка: 'support', Support: 'support', 'Танкист-снайпер': 'tank-sniper',
  'Танкіст-снайпер': 'tank-sniper', 'Tank Sniper': 'tank-sniper',
};
// HP1339-03-230: латинский гомоглиф внутри кириллического названия медали («Вoин») сворачивается, как подписи/исход в section-a; чисто латинские названия (Warrior) не трогаем.
// biome-ignore format: компактная таблица (лимит модуля)
function foldMixedOcrWords(s) {
  // DH1814-MQ05: цифра 0 вместо буквы о внутри кириллического слова («П0беда», «Ур0н», «0пыт») сворачивается до парсинга подписей; числа (0 рядом с цифрой) не трогаются.
  const zeroAsO = String(s)
    .replace(/(?<=[\u0400-\u04ff])0(?=[\u0400-\u04ff])/g, 'о')
    .replace(/(^|[^\p{L}\d])0(?=[\u0400-\u04ff]{2})/gu, '$1о');
  return zeroAsO.replace(/[\p{L}]+/gu, (w) =>
    /[\u0400-\u04ff]/.test(w) ? w.replace(/[abcehkmnoptxy]/g, (ch) => OCR_MIXED_FOLD[ch]) : w,
  );
}
function parseMedals(text) {
  // DH2049-H/F11: кап входа — OCR-экран не бывает 100 КБ; без капа квадратичный контекст отрицания вешал main.
  let s = foldMixedOcrWords(
    (typeof text === 'string' ? text.slice(0, 20000) : '')
      .normalize('NFC')
      .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
      .replace(
        /(?:[\p{Cf}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu,
        '',
      )
      .replace(/([\u0400-\u04ffA-Za-z])[\u0300\u0301]+/g, '$1')
      .toLowerCase() /* DH2306D16-ZKC02 невидимки/ударение внутри слова, как classifyMedalsOcr; ПDH0109D17-ZLP06 полноширинная медаль — та же */,
  );
  const out = [];
  const seenGroups = new Set();
  // biome-ignore format: уплотнено (лимит модуля)
  const names = MEDAL_NAMES.concat(MEDAL_ALIASES.map((a) => a[0])).sort((a, b) => b.length - a.length);
  // ПDH0109D17-ZLP07: regex имён компилируются один раз, не на каждое
  // совпадение/сегмент (квадратичная цена повторов медали).
  const namesRe = names.map((n) => new RegExp(medalRe(n.toLowerCase()).source, 'giu'));
  const stripNames = (seg) => {
    let t = seg;
    for (const r of namesRe) {
      r.lastIndex = 0;
      t = t.replace(r, ' ');
    }
    return t;
  };
  // ПDH0109D17-ZLP02/ZLP07: отрезки списка желаний/цели считаются один
  // раз по предложениям (токенный проход), а не окном 500 на каждое
  // совпадение: повтор медали далеко после «хочу» всё ещё желание.
  const wishSpans = (() => {
    const medalTokens = new Set();
    for (const n of names) for (const t of n.toLowerCase().split(/[\s-]+/)) medalTokens.add(t);
    const listWords = new Set([
      'медали',
      'медаль',
      'медалей',
      'награды',
      'награда',
      'medal',
      'medals',
      'award',
      'awards',
      'получить',
      'заработать',
      'earn',
      'get',
      'receive',
      'и',
      'или',
      'and',
      'or',
      'ещё',
      'еще',
      'тоже',
      'также',
    ]);
    const trigRe =
      /(?:^|[^\p{L}])(?:хочу|хотел[аи]?|хочется|желаю|желаем|мечтаю|мечтаем|планирую|собираюсь|намерен[аы]?|want|wish|hope|planning|aiming|цель|план|задача|goal|target|plan|(?:медал\p{L}*|наград\p{L}*|medals?|awards?|список)\s+(?:мечты|желаний|желаемые|dream|wishlist|wish\s+list)|wish\s+list)(?![\p{L}])/gu;
    const spans = [];
    let tm = trigRe.exec(s);
    while (tm !== null) {
      const from = tm.index + tm[0].length;
      let end = from;
      const tokRe = /[\p{L}]+|[^\s\p{L}]/gu;
      tokRe.lastIndex = from;
      let tk = tokRe.exec(s);
      while (tk !== null) {
        const tok = tk[0];
        if (/^[.!?;\n]$/.test(tok)) break;
        if (
          /^[,;:—–\-«»"'()]$/.test(tok) ||
          listWords.has(tok) ||
          medalTokens.has(tok) ||
          /^следующ/.test(tok)
        ) {
          end = tk.index + tok.length;
          tk = tokRe.exec(s);
          continue;
        }
        break;
      }
      if (end > from)
        spans.push({
          from: tm.index,
          end: end,
          comma: (() => {
            const c = s.indexOf(',', tm.index);
            return c >= 0 && c < end ? c : -1;
          })(),
        });
      tm = trigRe.exec(s);
    }
    return spans;
  })();
  // П28OD28-OD06: общее «медалей нет» в соседнем предложении касует
  // упоминание без явного получения (цитата чата — не медаль).
  const globalNoMedals =
    /(?:медал\p{L}*|наград\p{L}*|нагород\p{L}*)\s+(?:нет|немає|не\s+(?:получен\p{L}*|выдан\p{L}*|заработан\p{L}*|отриман\p{L}*))|(?:нет|немає|без)\s+(?:медал\p{L}*|наград\p{L}*|нагород\p{L}*)|no\s+medals?|medals?\s*(?:[:—–=]\s*)?(?:none|no|нет)(?![\p{L}])|medals?\s+(?:not\s+(?:received|awarded|earned))|(?:медал\p{L}*|наград\p{L}*)\s*[:—–=]\s*(?:нет|none|no)(?![\p{L}])/u.test(
      s,
    );
  for (const name of names) {
    const canonical = (MEDAL_ALIASES.find((a) => a[0] === name) || [null, name])[1];
    const group = MEDAL_GROUPS[canonical] || canonical;
    if (out.includes(canonical) || seenGroups.has(group)) continue;
    const needle = name.toLowerCase();
    // FY21-230: проверяем ВСЕ упоминания: отрицание первого («Не получены: Воин. Позже медаль Воин получена») не касует второе. Контекст отрицания — то же предложение, не окно через точку.
    const re = new RegExp(medalRe(needle).source, 'giu');
    let m = re.exec(s);
    let accepted = null;
    while (m) {
      // HB11-230: '!' и '?' тоже заканчивают предложение отрицания.
      const sentStart =
        Math.max(...['.', '!', '?', ';', '\n'].map((ch) => s.lastIndexOf(ch, m.index - 1))) + 1;
      const ends = ['.', '!', '?', ';', '\n']
        .map((ch) => s.indexOf(ch, m.index + m[0].length))
        .filter((i) => i >= 0);
      const sentEnd = ends.length ? Math.min(...ends) : s.length;
      // DH2049-H/F11: контекст отрицания ограничен окном вокруг медали.
      const ctxStart = Math.max(sentStart, m.index - 500);
      const ctxEnd = Math.min(sentEnd, m.index + m[0].length + 500);
      const ctx = s.slice(ctxStart, ctxEnd);
      // JS11-230: отрицание судится по медали, не по предложению: «Нет медалей Воин, но получена Стальная стена» — вторая медаль подтверждена после отрицания и не касуется им. EY03-230 (остаток EW09/FY21): «получен не был», «не был получен», «not earned», «never received» — тоже отрицание.
      const negRe = // П26DS-SZ02 «не засчитан»/«Мастер: нет»/«не хватило» — отрицание; П29PV29-PV04/PV05: начислен/вручалась/wasn't/medal: none/ноль/скобки
        /не\s+(?:был\w*\s+|будет\s+|будут\s+|був\w*\s+|була\s+|було\s+)?(?:получен\w*|выдан\w*|заработан\w*|вручен\w*|вруча\p{L}*|начислен\w*|присужден\w*|присвоен\w*|отриман\w*|видан\w*|зароблен\w*|засчитан\w*|зарахован\w*|хватило|хватает|достало|вистачило)|(?:получен\w*|выдан\w*|заработан\w*|вручен\w*|начислен\w*|отриман\w*|видан\w*|зароблен\w*)\s+не\s+(?:был\w*|засчитан\w*|був\w*|була|було|зарахован\w*)|(?:wasn't|wasnt|weren't|isn't|isnt|was\s+not|were\s+not)\s+(?:received|awarded|earned|granted|counted|credited)|medals?\s*[:—–=]\s*(?:none|no|нет)(?![\p{L}])|[:—–=]\s*(?:нет|ні|no|none|0)(?![\p{L}\d])|[×x]\s*0(?![\d])|\(\s*(?:нет|ні|no|none|0)\s*\)|\[\s*не\s+получен\p{L}*\s*\]|[:—–-]\s*(?:нет|ні|no)(?![\p{L}])|(?:пока|ещ[её]|ще)\s+(?:нет|немає)(?![\p{L}])|отсутству\w*|відсутн\w*|нет\s+(?:медал[\p{L}]*|наград[\p{L}]*)|(?:медал[\p{L}]*|наград[\p{L}]*)\s+нет(?![\p{L}])|немає\s+(?:медал[\p{L}]*|нагород[\p{L}]*)|(?:медал[\p{L}]*|нагород[\p{L}]*)\s+немає(?![\p{L}])|без\s+(?:медал[\p{L}]*|наград[\p{L}]*|нагород[\p{L}]*)|ни\s+(?:медал[\p{L}]*|наград[\p{L}]*)|not\s+(?:yet\s+)?(?:received|awarded|earned|granted|counted|credited)|(?:is|are|was|were)\s+yet\s+to\s+be\s+(?:received|awarded|earned|granted)|yet\s+to\s+be\s+(?:received|awarded|earned|granted)|(?:will|shall)\s+not\s+(?:be\s+)?(?:received|awarded|earned|granted|counted|credited)|won't\s+(?:be\s+)?(?:received|awarded|earned|granted)|never\s+(?:received|awarded|earned|granted)|no\s+medals?/gu; // П25BU-NV03 украинское отрицание тем же словарём
      const relStart = m.index - ctxStart;
      const relEnd = relStart + m[0].length;
      // П25DE-RL06: между медалью и отрицанием/получением — только список (другие медали/союзы/medal/was): список касуется, явное получение цело.
      // biome-ignore format: уплотнено (лимит модуля)
      // ПDH0024D16-SI03: наречие между медалью и отрицанием — filler.
      const fillerOnly = (seg) => /^[\s,;:—–-]*(?:(?:и|а|та|или|and|or|медал\p{L}*|medals?|был\p{L}*|была|было|був\p{L}*|була|було|was|were|ещ[её]|пока|тоже|так\s+и|все\s+ещ[её]|до\s+сих\s+пор|still|yet)[\s,;:—–-]*)*$/iu.test(stripNames(seg)); /* ПDH0109D17-ZLP07 предкомпилированные имена */
      const posSrc =
        'получен\\w*|выдан\\w*|заработан\\w*|вручен\\w*|отриман\\w*|видан\\w*|зароблен\\w*|received|awarded|earned|granted';
      const posAfter = new RegExp(posSrc, 'iu').exec(ctx.slice(relEnd));
      const positiveAfter = !!posAfter && fillerOnly(ctx.slice(relEnd, relEnd + posAfter.index));
      let positiveBefore = false;
      for (const pm of ctx.slice(0, relStart).matchAll(new RegExp(posSrc, 'giu')))
        positiveBefore =
          fillerOnly(ctx.slice(pm.index + pm[0].length, relStart)) &&
          !/(?:^|[^\p{L}])(?:не|not|never)\s+$/iu.test(ctx.slice(0, pm.index));
      // П26DS-SZ02: «Не Мастер, а I класс» и «Цель: Мастер» — не получение.
      // П29QC29-QC04: гипотетическая медаль parseMedals тем же правилом,
      // что classifyMedalsOcr: «до медали … осталось» — не получение.
      const hypoQC =
        /(?:до\s+(?:медал\p{L}*|наград\p{L}*|нагород\p{L}*)\s*[«"']?|осталось[\s\S]{0,40}до\s+(?:медал\p{L}*\s*[«"']?)?|не\s+(?:хватает|хватило|хватит)[\s\S]{0,40}до\s+(?:медал\p{L}*\s*[«"']?)?|ещ[её]\s+\d+[\s\S]{0,30}до\s+(?:медал\p{L}*\s*[«"']?)?|(?:battles?|wins?)\s+(?:left|remaining)\s+to\s+(?:earn|get|receive)\s+(?:the\s+)?|left\s+to\s+(?:earn|get|receive)\s+(?:the\s+)?|almost\s+(?:earned|received|got)\s+(?:the\s+)?|progress\s+toward\s+(?:the\s+)?)$/u.test(
          ctx.slice(0, relStart),
        ) ||
        /^[»"']?\s*(?:осталось|остался|осталась|остались|остаётся|остается|не\s+хватает|(?:battles?|wins?)\s+(?:left|remaining)(?![\p{L}])|left\s+to\s+(?:earn|get|receive))/u.test(
          ctx.slice(relEnd),
        );
      // ПDH0024D16-SI01/SI02/SI04/SI08: будущее/условное/почти/желание/цель-план списком/координация/неопределённость — не получение.
      const beforeSI = ctx.slice(0, relStart);
      const afterSI = ctx.slice(relEnd);
      const strippedSI = stripNames(beforeSI); /* ПDH0109D17-ZLP07 */
      // ПDH0109D17-ZLP02: список желаний («Хочу медали: Воин, Снайпер»,
      // «Медали мечты: …», повторы после «хочу») — не полученные медали:
      // между триггером желания и медалью только список (медали/союзы/
      // заголовок), спасение — «но» или явное получение после запятой.
      const wishM =
        /(?:^|[^\p{L}])(?:хочу|хотел[аи]?|хочется|желаю|желаем|мечтаю|мечтаем|планирую|собираюсь|намерен[аы]?|want|wish|hope|planning|aiming|(?:медал\p{L}*|наград\p{L}*|medals?|awards?|список)\s+(?:мечты|желаний|желаемые|dream|wishlist|wish\s+list)|wish\s+list)(?![\p{L}])/u.exec(
          beforeSI,
        );
      const wishSpanSI = wishSpans.some(
        (sp) =>
          m.index >= sp.from &&
          m.index < sp.end &&
          !(positiveAfter && sp.comma >= 0 && sp.comma < m.index),
      );
      const wishListSI =
        wishSpanSI ||
        (!!wishM &&
          !/(?:^|[^\p{L}])(?:а|но|but)(?![\p{L}])/u.test(beforeSI.slice(wishM.index)) &&
          !(positiveAfter && /[,;]/.test(beforeSI.slice(wishM.index))) &&
          /^[\s,;:—–-]*(?:(?:медал\p{L}*|наград\p{L}*|medals?|awards?|получить|заработать|earn|get|receive|и|или|and|or|ещ[её]|тоже|также|следующ\p{L}*)[\s,;:—–-]*)*$/u.test(
            stripNames(beforeSI.slice(wishM.index + wishM[0].length)),
          ));
      // biome-ignore format: уплотнено (лимит модуля)
      const hypoSI = wishListSI || (/(?:^|[^\p{L}])(?:цель|план|задача|goal|target|plan)\s*[:—–-]/u.test(beforeSI) && !/(?:^|[^\p{L}])(?:а|но|but)(?![\p{L}])/u.test(beforeSI.slice(beforeSI.search(/(?:цель|план|задача|goal|target|plan)\s*[:—–-]/u))) && !(positiveAfter && /[,;]/.test(beforeSI.slice(beforeSI.search(/(?:цель|план|задача|goal|target|plan)\s*[:—–-]/u))))) ||
        /(?:^|[^\p{L}])(?:хочу|хотел[аи]?|хочется|желаю|мечтаю|планирую|собираюсь|намерен[аы]?|want|wish|hope|planning|aiming)(?:\s+[\p{L}]+){0,4}\s*$/u.test(beforeSI) ||
        (/(?:^|[^\p{L}])если\s+бы(?:\s|$)/u.test(beforeSI) && !(positiveAfter && /[,;]/.test(beforeSI.slice(beforeSI.search(/если\s+бы/u))))) ||
        /(?:почти|almost)\s+(?:медал\p{L}*\s*)?$/u.test(beforeSI) || /^\s*(?:почти|almost)\s+(?:получен|выдан|заработан|награжд|earned|received|awarded)/u.test(afterSI) ||
        /^\s*(?:будет|будут|will|shall)\s+(?:be\s+)?(?:получен|выдан|заработан|награжд|вручен|awarded|received|earned|granted)/u.test(afterSI) ||
        /^\s*(?:был[аои]?\s+бы|would\s+(?:be\s+)?(?:awarded|received|earned|granted))/u.test(afterSI) ||
        /(?:^|\P{L})(?:получу|получим|получит|получат|получишь|заработаю|заработаем|заработает|выбью|will\s+(?:earn|get|receive|win)|going\s+to\s+(?:earn|get|receive))(?:\s+медал[\p{L}]*)?\s*[«"']?$/u.test(beforeSI) || /^\s*(?:завтра\s+)?(?:получу|получим|заработаю|will\s+(?:earn|get|receive))/u.test(afterSI) || /* ПDH0306D16-UC06 будущее время / will earn */
        /^\s*(?:получен\p{L}*\s+|выдан\p{L}*\s+)?(?:или|or)\s+(?:нет|не|not|no)(?![\p{L}])/u.test(afterSI) ||
        (!positiveAfter && !/(?:^|[^\p{L}])(?:а|но|but)(?![\p{L}])/u.test(beforeSI) && /(?:^|[^\p{L}])(?:без|нет|не|ни|no|not|never)\s+(?:\s*(?:и|или|and|or|,)\s*)+$/u.test(strippedSI));
      let negated =
        hypoQC ||
        hypoSI ||
        (/(?:^|[^\p{L}])(?:если|коли|якщо|if)(?:\s+\p{L}+){0,4}\s*$/u.test(beforeSI) &&
          !positiveAfter) /* ПDH1246D16-ZCX08 условие перед медалью — не получение */ ||
        (/^\s*\?/u.test(s.slice(m.index + m[0].length)) &&
          !positiveBefore) /* ПDH1246D16-ZCX08 вопрос сразу после медали — не получение */ ||
        (globalNoMedals && !positiveAfter && !positiveBefore) ||
        /(?:^|[^\p{L}])(?:no|нет|без|не|not|ні)\s+$/iu.test(ctx.slice(0, relStart)) ||
        /(?:^|[^\p{L}])(?:цель|задача|план|goal|target|ціль|мета|завдання|objective)(?:\s+(?:медал\p{L}*|medals?|наград\p{L}*|нагород\p{L}*))?\s*[:—–-]?\s*[«"']?$/iu.test(
          ctx.slice(0, relStart),
        ) /* ПDH0526D16-VR08 «цель медаль Воин» без двоеточия — не получение */ ||
        (!positiveAfter &&
          /^[\s,;:—–-]*(?:завтра|послезавтра|tomorrow|morgen|demain|mañana|jutro|yarın|zítra|amanhã)(?![\p{L}])/iu.test(
            afterSI,
          )) /* ПDH0526D16-VR08 «медаль Воин завтра» — не полученная */ ||
        (!positiveAfter &&
          /(?:^|[^\p{L}])(?:завтра|tomorrow|morgen|demain|mañana|jutro|yarın|zítra|amanhã)(?:\s+\p{L}+){0,3}\s*[«"']?$/iu.test(
            beforeSI,
          )) /* ПDH0526D16-VR08 «завтра медаль Воин» — не полученная */ ||
        /^\s*\?\s*(?:нет|ні|no|not)(?![\p{L}])/iu.test(s.slice(m.index + m[0].length)) || // ПDH0426D16-UZ06 вопросительное отрицание медали — не получение
        (() => {
          const unc =
            /(?:^|[^\p{L}])(?:возможно|вероятно|наверное|не\s+уверен[аы]?|сомневаюсь|maybe|perhaps|possibly|not\s+sure|unsure|uncertain)(?![\p{L}])/u.exec(
              beforeSI,
            );
          return (
            !!unc &&
            !/получен|выдан|заработан|награжд|received|awarded|earned/.test(
              beforeSI.slice(unc.index),
            )
          );
        })() ||
        /^[\s,;:—–-]*(?:возможно|вероятно|наверное|maybe|perhaps|possibly)(?![\p{L}])/u.test(
          afterSI,
        ) ||
        // ZDO01: паритет classifyMedalsOcr — pending/ещё не/будет завтра/
        // вопрос «получен ли»/неопределённость в соседней клаузе.
        /^\s*(?:not\s+yet|yet\s+to\s+be|is\s+yet\s+to\s+be|pending|awaiting|in\s+progress)(?![\p{L}])/u.test(
          afterSI,
        ) ||
        /(?:^|[^\p{L}])(?:not\s+yet|yet\s+to\s+be|pending|awaiting)\s*$/u.test(beforeSI) ||
        /^\s*(?:будет|будут|will\s+be)\s+(?:завтра|послезавтра|позже|потом|скоро|вскоре|tomorrow|later|soon)(?![\p{L}])/u.test(
          afterSI,
        ) ||
        (s[sentEnd] === '?' &&
          (/(?:^|[^\p{L}])ли\s*$/u.test(beforeSI) || /^\s*ли(?![\p{L}])/u.test(afterSI))) ||
        (() => {
          const uncAt = afterSI.search(
            /(?:^|[^\p{L}])(?:возможно|вероятно|наверное|maybe|perhaps|possibly)(?![\p{L}])/u,
          );
          return (
            uncAt >= 0 &&
            !/получен|выдан|заработан|награжд|received|awarded|earned/.test(
              afterSI.slice(0, uncAt),
            ) &&
            /получен|выдан|заработан|награжд|received|awarded|earned/.test(afterSI.slice(uncAt))
          );
        })();
      let nm = negRe.exec(ctx);
      while (nm) {
        const negEnd = nm.index + nm[0].length;
        if (nm.index >= relEnd && fillerOnly(ctx.slice(relEnd, nm.index))) negated = true;
        else if (
          negEnd <= relStart &&
          !positiveAfter &&
          !positiveBefore &&
          !new RegExp(posSrc, 'iu').test(ctx.slice(negEnd, relStart))
        )
          negated = true;
        nm = negRe.exec(ctx);
      }
      if (!negated) {
        accepted = m;
        break;
      }
      m = re.exec(s);
    }
    if (!accepted) continue;
    out.push(canonical);
    seenGroups.add(group);
    // Маскировка найденного отрезка: короткое имя внутри длинного не считается второй медалью.
    s =
      s.slice(0, accepted.index) +
      ' '.repeat(accepted[0].length) +
      s.slice(accepted.index + accepted[0].length);
  }
  return out.slice(
    0,
    32,
  ); /* DH1709D16-ZFR07 кап медалей выше реального максимума боя, девятая не теряется */
}
// parseTankName — section-a13-wn8-core230.js (П26DS-SZ07, лимит модуля), API прежний.
function parseResultScreen(text, opts) {
  const o = isObj(opts) ? opts : {};
  const det = detectResultScreen(text);
  const base = SectionA.parseBattleResultText(text);
  // П28OD28-OD08: бросающий getter уверенности — заданная, но
  // нечитаемая уверенность (low), а не throw OCR-пути.
  let ocrRaw;
  let ocrGiven = false;
  try {
    ocrGiven = 'ocrConfidence' in o;
    ocrRaw = o.ocrConfidence;
  } catch (_e) {
    noteSwallowed(_e);
    ocrGiven = true;
  }
  const ocrConfidence = normalizeOcrConfidence(ocrRaw);
  return {
    ocrConfidence: ocrConfidence,
    isResult: det.isResult,
    detectScore: det.score,
    detectReason: det.reason,
    win: base.win,
    // EY01-230 + П27HK-YH01: исход словами — только вердикт базового
    // парсера (конфликт/отрицание/чужой владелец не дают draw), плюс
    // окно отрицания с промежуточным словом (П25CT-QJ04).
    result:
      base.result === 'win' || base.result === 'loss'
        ? base.result
        : base.result === 'draw' &&
            !/(?<![\p{L}])(?:не|not|no|ні|kein|keine|pas de|nie|hayır|hayir|não|nao|non)\s+(?:(?:a|an|the|really|quite|была|было|был|совсем|вовсе|далеко|є|це|зовсім)\s+){0,2}(?:ничья|нічия|draw|unentschieden|match nul|égalité|egalite|empate|remis|beraberlik|remíza|remiza|pareggio)(?![\p{L}])/iu.test(
              (typeof text === 'string' ? text : String(text || '')).slice(
                0,
                20000,
              ) /* ПDH0109D17-ZLP12 */,
            )
          ? 'draw'
          : null,
    damage: base.damage,
    frags: base.frags,
    xp: base.xp,
    credits: base.credits,
    tank: parseTankName(text, safeGet(o, 'knownTankNames')),
    medals: parseMedals(text),
    // LA10-230: заданная, но невозможная OCR-уверенность — low, не null-стирание.
    confidence:
      !det.isResult /* ПDH1246D16-ZCX10 не-экран результатов high не несёт, даже при цифрах */ ||
      (ocrGiven && ocrConfidence == null) || // П25CS-QH06: явный null — уверенность неизвестна, не high
      (ocrConfidence != null && ocrConfidence < OCR_CONFIDENCE_THRESHOLD)
        ? 'low'
        : base.confidence,
    preliminary: true,
    note: 'Предварительно, по экрану результатов; официальные цифры подставит API.',
  };
}

// Предварительная запись журнала. Отдельный список, НЕ battleHistory: официальная сессия/карьера считаются только по API.
function buildPreliminaryEntry(parsedIn, nowIso) {
  // FY22-230: isResult — только boolean true, 'false'-строка не проходит.
  // П28OD28-OD08: снимок полей — бросающий getter не роняет запись.
  if (!isObj(parsedIn)) return null;
  // biome-ignore format: уплотнено (лимит модуля)
  const parsed = snap(parsedIn, ['isResult', 'confidence', 'ocrConfidence', 'win', 'result', 'draws', 'damage', 'frags', 'xp', 'credits', 'tank', 'medals']);
  if (parsed.isResult !== true) return null;
  // methods36-D M22b: запись гейтится уверенностью — low и OCR ниже калиброванного порога предварительной записью не становятся. LA10-230:
  // confidence — белый список; мусор/объект/'0.1' не обходят гейт.
  const confRaw = parsed.confidence;
  if (confRaw == null && parsed.ocrConfidence == null) return null; // П26DS-SZ04 уверенность обязана быть задана
  if (confRaw != null) {
    if (typeof confRaw === 'string') {
      if (!['high', 'medium', 'высокая', 'средняя'].includes(confRaw.trim().toLowerCase()))
        return null;
    } else if (typeof confRaw === 'number') {
      const nc = normalizeOcrConfidence(confRaw);
      if (nc == null || nc < OCR_CONFIDENCE_THRESHOLD) return null;
    } else return null;
  }
  const ocrConf = normalizeOcrConfidence(parsed.ocrConfidence);
  // ПDJ1-230: заданная, но нечисловая уверенность ('5') не обходит гейт.
  if (parsed.ocrConfidence != null && ocrConf == null) return null;
  if (ocrConf != null && ocrConf < OCR_CONFIDENCE_THRESHOLD) return null;
  // Исход обязан быть известным: boolean или честная ничья (EY01-230: win=null + result='draw' — запись с draws=1, а не потерянный бой). Цифры — возможными счётчиками, время —
  // настоящей датой. Мусор не становится записью с wins=0.
  /* DH1144D16-ZBY02: формы victory/defeat/won/lost — тот же исход, что канонизирует отпечаток (RW07) и словарь сессии. */
  const resCanonZB = typeof parsed.result === 'string' ? parsed.result.trim().toLowerCase() : null;
  const resultWinZB =
    normalizeResult(resCanonZB) === 'win'
      ? true
      : normalizeResult(resCanonZB) === 'loss'
        ? false
        : null;
  const isDraw =
    parsed.win == null && resultWinZB == null && (resCanonZB === 'draw' || parsed.draws === 1);
  if (parsed.draws === 1 && resultWinZB != null) return null;
  if (typeof parsed.win === 'boolean') {
    if (resultWinZB != null && resultWinZB !== parsed.win) return null;
    if (resCanonZB === 'draw') return null;
  } else if (!isDraw && resultWinZB == null) return null;
  const effWinZB = typeof parsed.win === 'boolean' ? parsed.win : resultWinZB;
  const damage = strictCount(parsed.damage);
  const frags = strictCount(parsed.frags);
  const xp = strictCount(parsed.xp);
  const credits = (() => {
    const n = strictNum(parsed.credits);
    return n != null && Number.isSafeInteger(n) ? n : null;
  })(); /* DH2026D16-ZIH02 отрицательные кредиты — факт, не смерть записи */
  if (parsed.damage != null && (damage == null || damage > 50000)) return null; // DH1634-KO08: кап сессии
  if (parsed.frags != null && (frags == null || frags > 14)) return null; // DH1634-KO08: режимы с возрождением
  if (parsed.xp != null && xp == null) return null;
  if (parsed.credits != null && (credits == null || Math.abs(credits) > 10000000))
    return null; /* DH2026D16-ZIH02 */
  // LA13-230: нужна хотя бы одна положительная цифра боя, не одни нули.
  if (![damage, frags, xp, credits].some((v) => v != null && v > 0)) return null;
  if (xp === 0 && ((damage != null && damage > 0) || (frags != null && frags > 0)))
    return null; /* DH1709D16-ZFR02 запись с опытом 0 при уроне/фрагах не строится */
  if (xp != null && xp > 100000) return null; // DH1709-LL01: кап опыта как парсер, запись не хоронится
  // LA14-230: только строгое ISO; '2026/02/31' не перекатывается в март.
  const at = nowIso == null ? new Date().toISOString() : validIsoAt(nowIso);
  if (!at) return null;
  // ПDH0109D17-ZLP09: танк чистится от bidi/управляющих, как медали;
  // отпечаток строится из чистых полей записи, не из сырого входа.
  const tankClean = cleanStr(parsed.tank, 128);
  const medalsClean = Array.isArray(parsed.medals)
    ? [
        ...new Map(
          parsed.medals
            .map((m) => cleanStr(m, 64))
            .filter(Boolean)
            .map((m) => [canonicalMedalGroup(m), m]),
        ).values(),
      ].slice(0, 32) /* DH1709D16-ZFR07 */
    : [];
  return {
    at: at,
    battles: 1,
    win: isDraw ? null : effWinZB,
    result: isDraw ? 'draw' : effWinZB ? 'win' : 'loss',
    wins: effWinZB ? 1 : 0,
    losses: !isDraw && effWinZB === false ? 1 : 0,
    draws: isDraw ? 1 : 0,
    damage: damage,
    frags: frags,
    xp: xp,
    credits: credits,
    tank: tankClean, // ПDH0109D17-ZLP09
    medals: medalsClean, // ZM05 одна медаль ru/en/uk — одна запись
    source: 'ocr-preliminary',
    preliminary: true,
    status: 'preliminary', // preliminary | confirmed | mismatch | expired
    fingerprint: preliminaryFingerprint({
      win: isDraw ? null : effWinZB,
      result: isDraw ? 'draw' : effWinZB ? 'win' : 'loss',
      damage: damage,
      frags: frags,
      xp: xp,
      medals: medalsClean,
    }) /* ПDH0109D17-ZLP09 */,
    // ПDJ1-230: note-объект с секретом в store не попадает; note — только фиксированная подпись предварительности.
    note: 'Предварительно, по экрану результатов; официальные цифры подставит API.',
  };
}

module.exports = {
  ...SessionState, // П10 п.159/162/176: редакция, ротация, автомат сессии
  detectResultScreen: detectResultScreen,
  parseResultScreen: parseResultScreen,
  parseMedals: parseMedals,
  parseTankName: parseTankName,
  preliminaryFingerprint: preliminaryFingerprint,
  canonicalMedalGroup: canonicalMedalGroup, // П28KV28-KX02
  buildPreliminaryEntry: buildPreliminaryEntry,
  ocrCalibration: ocrCalibration,
  wilsonLowerBound: wilsonLowerBound,
  normalizeOcrConfidence: normalizeOcrConfidence,
  digitWordConfidence: digitWordConfidence, // DH0644-VK04
  OCR_CONFIDENCE_THRESHOLD: OCR_CONFIDENCE_THRESHOLD,
  reconcilePreliminary: reconcilePreliminary,
  apiWin: apiWin,
  ...SectionA13Wn8, // распил порция 17: реэкспорт ===, порядок ключей прежний
};
