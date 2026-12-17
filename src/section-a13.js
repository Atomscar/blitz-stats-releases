// Blitz Stats — раздел А13 (п.152–156, 159/162 реэкспорт), чистое ядро без Electron. Распил порция 17: пара/TTL, захват, онбординг и WN8 — section-a13-wn8.js дословно; здесь экран результатов, медали, танк, калибровка, предварительная запись и сверка с API.

const SectionA = require('./section-a.js');
const SectionA13Wn8 = require('./section-a13-wn8.js');
// EY01/EY02/EY04-230 headroom: детект экрана и отпечаток боя — в wn8-core (лимит 600).
const {
  detectResultScreen,
  preliminaryFingerprint,
  parseTankName,
  canonicalMedalGroup,
  translitTankName,
} = require('./section-a13-wn8-core230.js'); // П26DS-SZ07+П28KV28-KX02+П29RW29-RW03
const SessionState = require('./session-state.js'); // П10 п.159/162/176

const { strictNum, strictCount, normalizeId, strictIsoMs } = require('./strict-num230.js');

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
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
// LA30-230: хук диагностики не бросает; LA11-230: в diffs/final — только безопасные скаляры с капом, не сырые ссылки с секретами.
const noteSwallowed = (e) => {
  try {
    globalThis.__blitzNoteSwallowed?.(e);
  } catch (_e) {
    return undefined; // хук не роняет вызывающего
  }
  return undefined;
};
// П28OD28-OD07/OD08: обрезка не делит суррогатную пару и не оставляет
// одиноких суррогатов; бросающий getter — отсутствующее поле.
// biome-ignore format: уплотнено (лимит модуля)
const sliceSafe = (v, max) => v.slice(0, max).replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');
// biome-ignore format: уплотнено (лимит модуля)
const safeGet = (o, k) => { try { return o == null ? undefined : o[k]; } catch (_e) { noteSwallowed(_e); return undefined; } };
// Снимок полей plain-объектом: getter один раз, элементы массива — safeGet.
// biome-ignore format: уплотнено (лимит модуля)
const snap = (o, fields) => { const out = {}; for (const f of fields) { let v = safeGet(o, f); if (Array.isArray(v)) { const arr = []; let len = 0; try { len = Math.min(v.length, 1000); } catch (_e) { noteSwallowed(_e); } for (let i = 0; i < len; i++) arr.push(safeGet(v, i)); v = arr; } out[f] = v; } return out; };
const safeVal = (v) =>
  typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))
    ? v
    : typeof v === 'string'
      ? sliceSafe(v.replace(/[\p{Cc}\p{Cf}]/gu, ''), 64)
      : null;
const cleanStr = (v, max) =>
  typeof v === 'string' ? sliceSafe(v.replace(/[\p{Cc}\p{Cf}]/gu, '').trim(), max) || null : null;
// LA14-230: только строгое ISO со временем и зоной, 2014..сейчас+5мин.
const validIsoAt = (v) => {
  const t = typeof v === 'string' && /T\d{2}:\d{2}/.test(v) ? strictIsoMs(v) : null;
  return t != null && t >= Date.UTC(2014, 0, 1) && t <= Date.now() + 300000
    ? new Date(t).toISOString()
    : null;
};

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
const OCR_MIXED_FOLD = { a: 'а', b: 'в', c: 'с', e: 'е', h: 'н', k: 'к', m: 'м', n: 'и', o: 'о', p: 'р', t: 'т', x: 'х', y: 'у' };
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
// methods36-D M22c: калибровка OCR-уверенности. Порог tesseract confidence (0..1) для предварительной записи; ниже — воздержание. ocrCalibration(samples[{confidence:0..1, correct:boolean}]) считает ECE, Brier, Wilson-нижнюю границу точности и risk-coverage по порогам
// — на корпусе сверок с API (ground truth) порог выбирается по этим цифрам, а не константой из головы.
const OCR_CONFIDENCE_THRESHOLD = 0.6;
function wilsonLowerBound(success, total, z) {
  // ПCV6-230: success>total/дробные — невозможные входы, не NaN.
  if (!Number.isInteger(success) || !Number.isInteger(total)) return null;
  if (total <= 0 || success < 0 || success > total) return null;
  // ПDJ2-230: абсурдный z (1e308) давал NaN — честный null.
  if (z != null && !(Number.isFinite(z) && z > 0 && z <= 10)) return null;
  const zz = z != null ? z : 1.96;
  const phat = success / total;
  const denom = 1 + (zz * zz) / total;
  const centre = phat + (zz * zz) / (2 * total);
  const margin = zz * Math.sqrt((phat * (1 - phat) + (zz * zz) / (4 * total)) / total);
  return Math.max(0, (centre - margin) / denom);
}
function ocrCalibration(samples) {
  // ПDJ2-230: бросающий getter сэмпла не роняет калибровку; строки сразу копируются в plain-объекты (повторный доступ не нужен).
  const rows = [];
  for (const s of Array.isArray(samples) ? samples : []) {
    try {
      // LA15-230: поля сэмпла читаются один раз (flip-геттер не врёт).
      const confidence = s && typeof s === 'object' ? s.confidence : undefined;
      const correct = s && typeof s === 'object' ? s.correct : undefined;
      if (
        Number.isFinite(confidence) &&
        confidence >= 0 &&
        confidence <= 1 &&
        typeof correct === 'boolean'
      )
        rows.push({ confidence: confidence, correct: correct });
    } catch (_e) {
      noteSwallowed(_e); // битый сэмпл пропущен
    }
  }
  if (!rows.length)
    return { n: 0, ece: null, brier: null, accuracy: null, wilsonLower: null, riskCoverage: [] };
  const bins = Array.from({ length: 10 }, () => ({ n: 0, conf: 0, correct: 0 }));
  let brier = 0;
  let correct = 0;
  for (const r of rows) {
    const b = bins[Math.min(9, Math.floor(r.confidence * 10))];
    b.n += 1;
    b.conf += r.confidence;
    b.correct += r.correct ? 1 : 0;
    brier += (r.confidence - (r.correct ? 1 : 0)) ** 2;
    correct += r.correct ? 1 : 0;
  }
  let ece = 0;
  for (const b of bins) {
    if (b.n) ece += (b.n / rows.length) * Math.abs(b.correct / b.n - b.conf / b.n);
  }
  const riskCoverage = [0.5, 0.6, 0.7, 0.8, 0.9].map((threshold) => {
    const kept = rows.filter((r) => r.confidence >= threshold);
    const keptCorrect = kept.filter((r) => r.correct).length;
    return {
      threshold: threshold,
      coverage: kept.length / rows.length,
      risk: kept.length ? 1 - keptCorrect / kept.length : null,
      wilsonLower: wilsonLowerBound(keptCorrect, kept.length),
    };
  });
  return {
    n: rows.length,
    ece: ece,
    brier: brier / rows.length,
    accuracy: correct / rows.length,
    wilsonLower: wilsonLowerBound(correct, rows.length),
    riskCoverage: riskCoverage,
  };
}
function normalizeOcrConfidence(v) {
  if (!Number.isFinite(v) || v < 0) return null;
  if (v <= 1) return v;
  // ПCV6-230: 1<v<10 неоднозначно (доля >1 или проценты) — null; tesseract-проценты принимаем от 10 до 100.
  if (v < 10 || v > 100) return null;
  return v / 100;
}

// DH0644-VK04: уверенность слов-цифр боя. Возвращает минимальную
// уверенность (0..1) среди слов, из которых взяты цифры полей, или
// null, если слов нет/цифры словами не подтверждены (гейт тогда —
// общая уверенность кадра, как раньше). Слово-цифра ищется по
// нормализованным цифрам токена (разделители тысяч внутри токена и
// пара соседних токенов «20»+«000» — то же число).
function digitWordConfidence(parsed, words) {
  if (!isObj(parsed) || !Array.isArray(words) || !words.length) return null;
  const toks = [];
  // П28OD28-OD03: капа 500 слов нет — неуверенная цифра плотного
  // экрана после 500-го слова гейт не обходит; битое слово — safeGet.
  for (let wi = 0; wi < words.length; wi++) {
    const w = safeGet(words, wi);
    try {
      const text =
        w && typeof w.text === 'string'
          ? w.text.replace(/[\uFF01-\uFF5E]/g, (ch) =>
              String.fromCharCode(ch.charCodeAt(0) - 0xfee0),
            ) /* ПDH0109D17-ZLP06 полноширинное слово-цифра подтверждает поле */
          : '';
      const confRaw = w ? w.confidence : null;
      // П28KV28-KX01: слово-цифра с буквой вместо цифры (3O56, l056,
      // одиночные O/l) сворачивается тем же правилом, что парсер поля,
      // иначе низкая уверенность такого слова обходила гейт записи.
      const folded =
        /^[\dOoIil\u041e\u043e\u0406\u0456][\dOoIil\u041e\u043e\u0406\u0456 \u00a0.,]*$/.test(
          text.trim(),
        )
          ? text.replace(/[Oo\u041e\u043e]/g, '0').replace(/[Iil\u0406\u0456]/g, '1')
          : text;
      const digits = folded.replace(/[^0-9]/g, '');
      if (!digits || digits.length > 9) continue;
      // П27FO-XG01+П28JP-KA01: уверенность слова вне шкалы (>100) — не
      // факт и не кламп в 1.0: токен не подтверждает цифру. Слова из
      // ocr-utility — всегда проценты Tesseract 0..100 (1 — это 1%, а
      // не доля 1.0; 8 — 8%), доля по величине не угадывается.
      /* DH1144D16-ZBY05: слово-цифра без/вне шкалы уверенности не пропускается — кандидат с conf=null, гейт видит недоказанную цифру (0), а не чужой уверенный токен. */
      const conf =
        Number.isFinite(confRaw) && confRaw >= 0 && confRaw <= 100 ? confRaw / 100 : null;
      toks.push({
        digits: digits.replace(/^0+(?=\d)/, ''),
        raw: digits,
        conf: conf,
        wi: wi,
      }); /* DH1506D16-ZEM01 индекс исходного слова: склейка групп — только соседние токены */
    } catch (_e) {
      noteSwallowed(_e); // битое слово пропущено
    }
  }
  if (!toks.length) return null;
  let min = null;
  for (const field of ['damage', 'frags', 'xp', 'credits']) {
    const v = safeGet(parsed, field); // П28OD28-OD08
    // ПDH0109D17-ZLP01: отрицательные кредиты подтверждаются словом
    // по модулю, как остальные цифры; знак даёт парсер подписи.
    if (!Number.isInteger(v) || (v < 0 && field !== 'credits')) continue;
    const want = String(Math.abs(v));
    // П27FO-XG01: кандидатов одного значения может быть несколько
    // (чужое поле экрана с тем же числом): гейт берёт минимум, а не
    // максимум — уверенный чужой токен не маскирует неуверенный свой.
    let best = null;
    for (let i = 0; i < toks.length; i++) {
      if (toks[i].digits === want) {
        const c0 = toks[i].conf == null ? 0 : toks[i].conf; /* DH1144D16-ZBY05 */
        best = best == null ? c0 : Math.min(best, c0);
      }
      /* DH1144D16-ZBY05: число из любого числа соседних токенов групп тысяч (1+000+000), не только пара. */
      let joined = toks[i].raw;
      let joinedConf = toks[i].conf == null ? 0 : toks[i].conf;
      for (let j = i + 1; j < toks.length && joined.length < want.length; j++) {
        if (toks[j].wi !== toks[j - 1].wi + 1)
          break; /* DH1506D16-ZEM01 чужие цифры через слово число не подтверждают */
        joined += toks[j].raw;
        joinedConf = Math.min(joinedConf, toks[j].conf == null ? 0 : toks[j].conf);
        if (joined === want) best = best == null ? joinedConf : Math.min(best, joinedConf);
      }
    }
    if (best == null)
      best = 0; /* DH1709D16-ZFR06 известное поле без токена-слова не подтверждено, чужой уверенный токен его не закрывает */
    min = min == null ? best : Math.min(min, best);
  }
  return min;
}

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
  const resultWinZB = [
    'win',
    'wins',
    'won',
    'victory',
    'победа',
    'победы',
    'побед',
    'победил',
    'выиграл',
    'перемога',
    'перемоги',
    'перемог',
    'виграв',
  ] /* DH0026D17-ZKY02 */
    .includes(resCanonZB)
    ? true
    : [
          'loss',
          'losses',
          'defeat',
          'lost',
          'lose',
          'поражение',
          'поражения',
          'поражений',
          'проиграл',
          'поразка',
          'поразки',
          'поразок',
          'програв',
        ] /* DH0026D17-ZKY02 */
          .includes(resCanonZB)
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

// Единое поле победы main↔reconcile — win (ПА13 п.3): main шлёт wins (0/1 за k боёв); k=1 → win, k>1 → честный null (не выводится).
function apiWin(apiEntry) {
  if (!isObj(apiEntry)) return null;
  const winRaw = safeGet(apiEntry, 'win'); // П28OD28-OD08
  if (typeof winRaw === 'boolean') return winRaw;
  const wins = strictCount(safeGet(apiEntry, 'wins'));
  const battles = strictCount(safeGet(apiEntry, 'battles'));
  if (battles === 1 && (wins === 0 || wins === 1)) return wins === 1;
  return null;
}

// Сверка предварительной записи с официальным боем из API. API побеждает всегда; расхождение честно помечается, OCR не правит API.
function reconcilePreliminary(entryIn, apiIn) {
  if (!isObj(entryIn) || !isObj(apiIn)) return { ok: false, reason: 'no-data' };
  // П28OD28-OD08: снимки полей обеих сторон (getter — не throw).
  // biome-ignore format: уплотнено (лимит модуля)
  const entry = snap(entryIn, ['win', 'result', 'draws', 'damage', 'frags', 'xp', 'credits', 'tank', 'medals', 'accountId', 'account_id', 'ownerAccountId', 'owner_account_id', 'region', 'ownerRegion', 'owner_region', 'at', 'lastBattleTime']); /* DH1709D16-ZFR03/ZFR04 владелец и время записи в снимке */
  // biome-ignore format: уплотнено (лимит модуля)
  const apiEntry = snap(apiIn, ['win', 'result', 'draws', 'battles', 'wins', 'damage', 'frags', 'xp', 'credits', 'spotted', 'droppedCapture', 'tank', 'tankId', 'at', 'lastBattleTime', 'medals', 'accountId', 'account_id', 'ownerAccountId', 'owner_account_id', 'region', 'ownerRegion', 'owner_region']); /* DH1709D16-ZFR03 владелец API-боя в снимке */
  const diffs = [];
  const oidZFR = (v) =>
    v == null || v === ''
      ? null
      : normalizeId(v) != null
        ? 'id:' + normalizeId(v)
        : 'bad:' + String(v).trim().toLowerCase();
  const oregZFR = (v) =>
    typeof v === 'string' && v.trim() ? v.trim().toLowerCase().replace(/^com$/, 'na') : null;
  const eIdsZFR = [entry.accountId, entry.account_id, entry.ownerAccountId, entry.owner_account_id]
    .map(oidZFR)
    .filter(Boolean);
  const aIdsZFR = [
    apiEntry.accountId,
    apiEntry.account_id,
    apiEntry.ownerAccountId,
    apiEntry.owner_account_id,
  ]
    .map(oidZFR)
    .filter(Boolean);
  const eRegsZFR = [entry.region, entry.ownerRegion, entry.owner_region]
    .map(oregZFR)
    .filter(Boolean);
  const aRegsZFR = [apiEntry.region, apiEntry.ownerRegion, apiEntry.owner_region]
    .map(oregZFR)
    .filter(Boolean);
  if (
    new Set(eIdsZFR).size > 1 ||
    new Set(aIdsZFR).size > 1 ||
    (eIdsZFR.length && aIdsZFR.length && eIdsZFR[0] !== aIdsZFR[0])
  )
    diffs.push({ field: 'accountId', ocr: eIdsZFR[0] || null, api: aIdsZFR[0] || null });
  if (
    new Set(eRegsZFR).size > 1 ||
    new Set(aRegsZFR).size > 1 ||
    (eRegsZFR.length && aRegsZFR.length && eRegsZFR[0] !== aRegsZFR[0])
  )
    diffs.push({
      field: 'region',
      ocr: eRegsZFR[0] || null,
      api: aRegsZFR[0] || null,
    }); /* DH1709D16-ZFR03 известный конфликт владельца — не confirmed, как выбор пары */
  const entryAtZFR = validIsoAt(entry.at)
    ? Date.parse(entry.at)
    : strictNum(entry.lastBattleTime) != null && strictNum(entry.lastBattleTime) > 0
      ? strictNum(entry.lastBattleTime) < 1e11
        ? strictNum(entry.lastBattleTime) * 1000
        : strictNum(entry.lastBattleTime)
      : null;
  const apiAtZFR = validIsoAt(apiEntry.at)
    ? Date.parse(apiEntry.at)
    : strictNum(apiEntry.lastBattleTime) != null && strictNum(apiEntry.lastBattleTime) > 0
      ? strictNum(apiEntry.lastBattleTime) < 1e11
        ? strictNum(apiEntry.lastBattleTime) * 1000
        : strictNum(apiEntry.lastBattleTime)
      : null;
  if (
    entryAtZFR != null &&
    apiAtZFR != null &&
    (entryAtZFR < apiAtZFR - 2 * 60 * 1000 || entryAtZFR - apiAtZFR > 10 * 60 * 1000)
  )
    diffs.push({
      field: 'at',
      ocr: validIsoAt(entry.at),
      api: validIsoAt(apiEntry.at),
    }); /* DH1709D16-ZFR04 известное время вне окна пары (-2/+10 мин) — не confirmed */
  const caps = { damage: 50000, frags: 14, xp: 100000, credits: 10000000 }; // DH1709-LL01: одни капы боя
  let numericConfirmed = 0;
  // LA08/LA09/LA11-230: diffs — безопасные скаляры; поле OCR без подтверждения API — diff (кредиты AO55 помечены, но не mismatch).
  for (const f of Object.keys(caps)) {
    // ПDH0109D17-ZLP01: кредиты знаковые с обеих сторон сверки, как
    // парсер экрана и предварительная запись: убыточный бой с
    // одинаковыми отрицательными кредитами подтверждается.
    const signed = (v) => {
      const n = strictNum(v);
      return n != null && Number.isSafeInteger(n) ? n : null;
    };
    const a = f === 'credits' ? signed(entry[f]) : strictCount(entry[f]);
    const b = f === 'credits' ? signed(apiEntry[f]) : strictCount(apiEntry[f]);
    const aOk = a != null && Math.abs(a) <= caps[f];
    if (entry[f] != null && !aOk)
      diffs.push({ field: f, ocr: safeVal(entry[f]), api: safeVal(apiEntry[f]) });
    else if (aOk && b != null && a === b) numericConfirmed += 1;
    else if (aOk) diffs.push({ field: f, ocr: a, api: b });
  }
  const winAggZB = apiWin(apiEntry);
  /* DH1144D16-ZBY01: явный исход API (result draw/victory/defeat/won/lost, draws=1 при battles=1) старше агрегата wins: ничья подтверждается, поражение против ничьей — mismatch. */
  const canonOutcomeZB = (r) => {
    const t = typeof r === 'string' ? r.trim().toLowerCase() : null;
    return [
      'win',
      'wins',
      'won',
      'victory',
      'победа',
      'победы',
      'побед',
      'победил',
      'выиграл',
      'перемога',
      'перемоги',
      'перемог',
      'виграв',
    ] /* DH0026D17-ZKY02 */
      .includes(t)
      ? 'win'
      : [
            'loss',
            'losses',
            'defeat',
            'lost',
            'lose',
            'поражение',
            'поражения',
            'поражений',
            'проиграл',
            'поразка',
            'поразки',
            'поразок',
            'програв',
          ] /* DH0026D17-ZKY02 */
            .includes(t)
        ? 'loss'
        : t === 'draw'
          ? 'draw'
          : null;
  };
  const entryOutcomeZB =
    canonOutcomeZB(entry.result) ||
    (entry.draws === 1
      ? 'draw'
      : typeof entry.win === 'boolean'
        ? entry.win
          ? 'win'
          : 'loss'
        : null);
  const entryDraw = entryOutcomeZB === 'draw';
  const apiOutcomeZB =
    canonOutcomeZB(apiEntry.result) ||
    (strictCount(apiEntry.battles) === 1 && strictCount(apiEntry.draws) === 1
      ? 'draw'
      : typeof apiEntry.win === 'boolean'
        ? apiEntry.win
          ? 'win'
          : 'loss'
        : null);
  const win =
    apiOutcomeZB === 'win'
      ? true
      : apiOutcomeZB === 'loss'
        ? false
        : apiOutcomeZB === 'draw'
          ? null
          : winAggZB;
  const apiExplicitOutcome = apiOutcomeZB != null;
  const apiDrawCompatible =
    entryDraw &&
    (apiOutcomeZB === 'draw' ||
      (!apiExplicitOutcome &&
        strictCount(apiEntry.battles) === 1 &&
        strictCount(apiEntry.wins) === 0));
  if (entryDraw) {
    if (!apiDrawCompatible) diffs.push({ field: 'win', ocr: 'draw', api: apiOutcomeZB || win });
  } else if (entryOutcomeZB == null)
    diffs.push({ field: 'win', ocr: safeVal(entry.win), api: apiOutcomeZB || win });
  else if (apiOutcomeZB === 'draw' || win == null || (entryOutcomeZB === 'win') !== win)
    diffs.push({
      field: 'win',
      ocr: entryOutcomeZB === 'win',
      api: apiOutcomeZB === 'draw' ? 'draw' : win,
    });
  // LA12-230: агрегаты API не противоречат исходу (win при wins=0 и т.п.).
  const apiBattles = strictCount(apiEntry.battles);
  const apiWins = strictCount(apiEntry.wins);
  if (
    apiBattles != null &&
    apiWins != null &&
    apiBattles > 0 &&
    (apiWins > apiBattles ||
      (win === true && apiWins === 0) ||
      (win === false && apiWins === apiBattles))
  )
    diffs.push({ field: 'wins', ocr: safeVal(entry.win), api: apiWins });
  const ocrTank = cleanStr(entry.tank, 128);
  const apiTank = cleanStr(apiEntry.tank, 128);
  const tankKey = (t) => translitTankName(t.toLowerCase()).replace(/[\s\-_.()[\]]+/g, ''); // DH1709-LL11+П29RW29-RW03: транслитерация ИС-7 == IS-7, скобки — разделители
  if (ocrTank && (!apiTank || tankKey(ocrTank) !== tankKey(apiTank)))
    // AE
    diffs.push({ field: 'tank', ocr: ocrTank, api: apiTank });
  // LA09-230: медали OCR сравниваются, а не игнорируются.
  const medalList = (v) =>
    Array.isArray(v)
      ? [
          ...new Map(
            v
              .map((m) => cleanStr(m, 64))
              .filter(Boolean)
              .map((m) => [canonicalMedalGroup(m), m]),
          ).values(),
        ]
      : null; // ZM05 сверка медалей тоже по канонической группе
  const ocrMedals = (medalList(entry.medals) || []).slice(
    0,
    32,
  ); /* DH1709D16-ZFR07 сверка не режет медали молча */
  const apiMedals = medalList(apiEntry.medals);
  // DH1709-LL11: медали сверяются по группам ru/en/uk, не по написанию.
  const medalGroup = (m) =>
    MEDAL_GROUPS[m] ||
    MEDAL_GROUPS[(MEDAL_ALIASES.find((a) => a[0] === m) || [])[1]] ||
    m.toLowerCase();
  if (
    ocrMedals.length &&
    (!apiMedals || ocrMedals.some((m) => !apiMedals.map(medalGroup).includes(medalGroup(m))))
  )
    diffs.push({ field: 'medals', ocr: ocrMedals.length, api: apiMedals?.length ?? null });
  // Неподтверждённые кредиты/танк/медали (api: null) помечены в diffs, но confirmed решают исход+цифры: API-дельта танк/медали не даёт.
  const realDiffs = diffs.filter(
    (d) => !(d.api === null && ['credits', 'tank', 'medals'].includes(d.field)),
  );
  // LA08-230: confirmed требует исхода и хотя бы одной равной цифры.
  if (!realDiffs.length && numericConfirmed === 0)
    diffs.push(realDiffs[realDiffs.push({ field: 'confirmation', ocr: null, api: null }) - 1]);
  return {
    ok: true,
    status: realDiffs.length ? 'mismatch' : 'confirmed',
    diffs: diffs,
    // Итоговая запись — официальная; OCR-значения остаются рядом для аудита. ПDJ1-230: final — whitelist полей API; секреты дальше не идут.
    final: (() => {
      const cap = (v, max) => {
        const n = strictCount(v);
        return n != null && n <= max ? n : null;
      };
      const capSigned = (v, max) => {
        const n = strictNum(v);
        return n != null && Number.isSafeInteger(n) && Math.abs(n) <= max ? n : null;
      }; /* ПDH0109D17-ZLP01 знаковые кредиты final/ocr */
      const fb = cap(apiEntry.battles, 1000000);
      const per = Math.max(1, fb || 1);
      const fw = cap(apiEntry.wins, 1000000);
      const lbt = strictNum(apiEntry.lastBattleTime);
      // LA12-230: battles=0 — счётчиков боя нет, не «урон при 0 боёв».
      const ctr = (v, max) => (fb === 0 ? null : cap(v, max));
      return {
        battles: fb,
        wins: fw != null && fb != null && fw <= fb ? fw : null,
        win: win,
        damage: ctr(apiEntry.damage, 50000 * per), // DH1709-LL01
        frags: ctr(apiEntry.frags, 14 * per),
        xp: ctr(apiEntry.xp, 100000 * per),
        credits:
          fb === 0 ? null : capSigned(apiEntry.credits, 10000000 * per) /* ПDH0109D17-ZLP01 */,
        spotted: ctr(apiEntry.spotted, 14 * per), // П28NR28DH-NR05 единый кап spotted 14/бой, как карантин (LL01)
        droppedCapture: ctr(apiEntry.droppedCapture, 100 * per),
        tank: apiTank,
        tankId: normalizeId(apiEntry.tankId),
        at: validIsoAt(apiEntry.at), // LA11-230: только ISO, не '../../…'
        lastBattleTime:
          lbt != null && lbt > 1262304000 && lbt * 1000 <= Date.now() + 5 * 60 * 1000 ? lbt : null,
        source: 'api',
        preliminary: false,
        ocr: {
          damage: cap(entry.damage, 50000),
          frags: cap(entry.frags, 14),
          xp: cap(entry.xp, 100000),
          credits: capSigned(entry.credits, 10000000) /* ПDH0109D17-ZLP01 */,
          tank: ocrTank,
          medals: ocrMedals,
        },
        ocrMismatch: realDiffs.length ? diffs : null,
      };
    })(),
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
