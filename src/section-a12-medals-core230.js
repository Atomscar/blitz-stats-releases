// section-a12-medals-core230.js — 2.3.0 headroom-распил: п.148
// OCR медалей (MEDAL_KEYWORDS/classifyMedalsOcr) вынесен дословно
// из section-a12.js (599 строк) ради запаса ≤560, без изменения
// поведения; section-a12.js реэкспортирует прежним API (===).

const { strictNum, strictCount, strictPct, strictIsoMs } = require('./strict-num230.js');
const { ACH_NAME_RU, ACH_DESC_RU } = require('./medals-catalog230.js'); // П28LN28 LT03 каталог — источник OCR-имён
const count = (v) => strictCount(v);
const capCount = (v, max) => {
  const n = count(v);
  return n != null && n <= max ? n : null;
};
const safeGetZKC = (o, k) => {
  try {
    return o == null ? undefined : o[k];
  } catch (_e) {
    return undefined;
  }
}; /* DH2306D16-ZKC04 бросающий геттер — битое поле, не бросок */
const snapZKC = (o, keys) => {
  const out = {};
  if (o && typeof o === 'object') for (const k of keys) out[k] = safeGetZKC(o, k);
  return out;
}; /* DH2306D16-ZKC04 снимок полей одним чтением */
const listZKC = (a) => {
  if (!Array.isArray(a)) return [];
  const len = safeGetZKC(a, 'length');
  const n = Number.isSafeInteger(len) && len > 0 ? Math.min(len, 100000) : 0;
  const out = [];
  for (let i = 0; i < n; i++) out.push(safeGetZKC(a, i));
  return out;
}; /* DH2306D16-ZKC04 элементы safeGet, кап скана */
function pct2(wins, battles) {
  const w = strictCount(wins),
    b = strictCount(battles);
  if (w == null || b == null || !(b > 0) || w > b) return null;
  const v = Number((20000n * BigInt(w) + BigInt(b)) / (2n * BigInt(b))) / 100; // ПDH0346D16-UN01
  // CD-HA04 класс: неполный числитель не округляется в 100/0.
  return w < b && v >= 100 ? 99.99 : w > 0 && v <= 0 ? 0.01 : v;
}
// CD-HA07: канонический accountId сессии: целое >0; строка цифр с
// пробелами/ведущими нулями — то же число; дробный/мусор — null.
function canonAccountId(v) {
  if (typeof v === 'number') return Number.isSafeInteger(v) && v > 0 ? v : null;
  if (typeof v === 'string' && /^\d+$/.test(v.trim())) {
    const n = Number(v.trim());
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  return null;
}
function battleTimeMs(b) {
  const ts = strictNum(safeGetZKC(b, 'ts')); /* DH2306D16-ZKC04 */
  if (ts != null && ts > 0) return ts < 1e11 ? ts * 1000 : ts;
  // ПDH0409D16-UV09: at — числовой epoch или строгий ISO с зоной и
  // реальным календарём; наивное время и 31 февраля — не момент боя.
  const at = safeGetZKC(b, 'at'); /* DH2306D16-ZKC04 */
  const atNum =
    typeof at === 'number'
      ? at
      : typeof at === 'string' && /^\d+(\.\d+)?$/.test(at.trim())
        ? Number(at.trim())
        : null;
  if (atNum != null && Number.isFinite(atNum) && atNum > 0)
    return atNum < 1e11 ? atNum * 1000 : atNum;
  if (typeof at === 'string' && /[T ]\d{2}:\d{2}/.test(at)) {
    const t = strictIsoMs(at.trim());
    return t != null && t > 0 ? t : null;
  }
  return null;
}
// ПDH0409D16-UV04: startedAt — только строгий ISO-момент с зоной и
// реальным календарём, не будущее; числовой epoch — тот же гейт.
// Сырой Date.parse катил 31 февраля и принимал наивное время.
function strictStartedAt(v) {
  if (typeof v === 'string' && /[T ]\d{2}:\d{2}/.test(v)) {
    const t = strictIsoMs(v.trim());
    return t != null && t > 0 && t <= Date.now() + 60000 ? v : null;
  }
  const n = strictNum(v);
  if (n != null && n > 0) {
    const ms = n < 1e11 ? n * 1000 : n;
    return ms <= Date.now() + 60000 ? v : null;
  }
  return null;
}
function strictTimeMs(v) {
  if (typeof v === 'string' && /[T ]\d{2}:\d{2}/.test(v)) {
    const t = strictIsoMs(v.trim());
    return t != null && t > 0 ? t : null;
  }
  const n = strictNum(v);
  return n != null && n > 0 ? (n < 1e11 ? n * 1000 : n) : null;
}

// ---------- п.148: OCR медалей (фундамент классификации) ----------
// Слово — строка (стандартные окончания) или [основа, окончания]:
// LE16-230 «пуле/пулы» — пуля/пулы, а не медаль Пула, поэтому у
// «пул» окончания только падежи фамилии (Пула/Пулу/Пулом).
const MEDAL_KEYWORDS = [
  ['medalKolobanov', ['колобанов', 'kolobanov']],
  ['medalRadleyWalters', ['рэдли', 'radley']],
  [
    'medalLafayettePool',
    [
      ['пул', '(?:а|у|ом|ов)?'],
      ['pool', ''],
    ],
  ],
  ['medalNikolas', ['николас', 'nikolas']],
  ['medalOskin', ['оськин', 'oskin']],
  // LE15/KM02-230: родительный и творительный падежи фраз.
  [
    'medalBrothersInArms',
    [
      'братья по оружию',
      'братьев по оружию',
      'братьями по оружию',
      'боевые братья',
      'боевых братьев',
      'боевыми братьями',
      'brothers in arms',
    ], // DH1519-JB01 каталожное название
  ],
  [
    'medalCrucialContribution',
    ['решающий вклад', 'решающего вклада', 'решающим вкладом', 'crucial contribution'],
  ],
  ['warrior', ['воин', 'warrior']],
  // DH1519-JB01 по каталогу: «Снайпер» — camper, sniper — «Стрелок».
  ['camper', ['снайпер']],
  ['sniper', ['стрелок', ['стрелк', '(?:а|у|ом|и|ов)'], 'sniper']],
  ['mainGun', ['основной калибр', 'основного калибра', 'основным калибром', 'main gun']],
  ['evileye', ['дозорный', 'дозорного', 'дозорным', 'evil eye']],
  // LE14-230: винительный падеж («получил Стальную стену»).
  [
    'steelwall',
    ['стальная стена', 'стальной стеной', 'стальной стены', 'стальную стену', 'steel wall'],
  ],
  ['supporter', ['поддержка', 'поддержкой', 'поддержки', 'поддержку', 'supporter']],
  ['scout', ['разведчик', 'scout']],
  ['defender', ['защитник', 'defender']],
  ['invader', ['захватчик', 'invader']],
];
// П28LN28 LT02/LT03: все названия каталога (134) — OCR-ключи, а не
// только 17 ручных; алиасы одного имени — один канон (ручной ключ
// старше, иначе первая запись с точным описанием), составное имя
// подавляет вложенное чужое при поиске (см. classifyMedalsOcr).
const MEDAL_CATALOG_KEYWORDS = (() => {
  const byName = new Map();
  const manualIds = new Set(MEDAL_KEYWORDS.map(([id]) => id));
  for (const [id, rawName] of Object.entries(ACH_NAME_RU)) {
    const name = String(rawName).toLowerCase().replace(/ё/g, 'е').trim();
    const stub = /точное условие показывает энциклопедия/.test(ACH_DESC_RU[id] || '');
    const prev = byName.get(name);
    if (!prev || (!manualIds.has(prev.id) && (manualIds.has(id) || (prev.stub && !stub))))
      byName.set(name, { id, name, stub });
  }
  return [...byName.values()].map(({ id, name }) => {
    const bare = name
      .replace(/[«»()]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const words = bare && bare !== name ? [name, bare] : [name];
    const shortZID = {
      markOfMasteryI: 'знак классности i',
      markOfMasteryII: 'знак классности ii',
      markOfMasteryIII: 'знак классности iii',
    }[id]; /* DH2019D16-ZID05 короткая подпись степени с экрана, как полная каталожная */
    if (shortZID) words.push(shortZID);
    return [id, words];
  });
})();
// EW09/LE08-LE13-230: отрицание в контексте медали — не медаль.
// Клауза (до запятой/точки) со своим отрицанием не касует соседнюю
// (KM01: «Воин не получен, Снайпер получен»), а отрицательный
// заголовок списка («не получены: Воин, Снайпер») действует на
// весь список до конца предложения.
/* П26EF-UJ12: «медали нет: …» и missing/absent рядом с медалью — отрицание. */
const NEG_CLAUSE_RE =
  // П29PV29-PV04/PV05: начислен/вручалась/wasn't/medal: none/ноль/скобочное нет — паритет parseMedals.
  /не\s+(?:был[аои]?\s+|будет\s+|будут\s+)?(?:получен|выдан|выдавал|заработан|награжд|вруч|начисл|присужд|присво|засчит|зачт|учт)|(?:will|shall)\s+not\s+(?:be\s+)?(?:received|awarded|earned|credited|granted)|won't\s+(?:be\s+)?(?:received|awarded|earned|credited|granted)|(?:получен|выдан|заработан|награжд|вруч|начисл|присужд|присво|засчит|зачт|учт)[\p{L}]*\s+не\s+был[аои]?(?![\p{L}])|отсутств|нет\s+(?:медал|наград)|(?:медал|наград)[\p{L}]*\s+нет(?![\p{L}])|missing(?![\p{L}])|absent(?![\p{L}])|без\s+(?:медал|наград)|ни\s+(?:медал|наград)|(?:not|wasn't|wasnt|weren't|isn't|was\s+not|were\s+not)\s+(?:yet\s+)?(?:received|awarded|earned|credited|granted)|(?:is|are|was|were)\s+yet\s+to\s+be\s+(?:received|awarded|earned|credited|granted)|yet\s+to\s+be\s+(?:received|awarded|earned|credited|granted)|never\s+(?:received|awarded|earned)|no\s+(?:medals|awards)|missing\s+medals|medals?\s+(?:missing|absent)|medals?\s*[:—–=]\s*(?:none|no|нет)(?![\p{L}])|[:—–=]\s*(?:нет|none|no|0)\s*$|(?:пока|ещ[её]|ще)\s+(?:нет|немає)(?![\p{L}])|[×x]\s*0\s*$|\(\s*(?:нет|none|no|0)\s*\)\s*$|\[\s*не\s+получен[\p{L}]*\s*\]|[\p{L}]\s*[—–-]\s*нет\s*$|[\p{L}]\s+нет\s*$/u; // П26DP-SO07 + П27FI-WA05: «не был получен/не засчитан», заголовок «Наград нет:»
const BARE_NEG_RE =
  /(?:^|[^\p{L}])(?:не|ни|без|нет|not|no|never)\s+(?:a\s+|an\s+|the\s+|медал[\p{L}]*\s+|наград[\p{L}]*\s+|medal\s+|award\s+)?$/u;
function classifyMedalsOcr(text, replayEntry) {
  // LE18-230: не-строка (в т.ч. бросающий toString) — пустые медали.
  // ПDH0024D16-SI05: гомоглифы OCR внутри кириллического имени («Вoин», «В0ин») сворачиваются, как parseMedals; латиница цела.
  // biome-ignore format: уплотнено (лимит модуля 600)
  const hay = (typeof text === 'string' ? text.slice(0, 20000).normalize('NFC').replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0)).replace(/(?:[\p{Cf}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu, '').replace(/([\u0400-\u04ffA-Za-z])[\u0300\u0301]+/g, '$1').toLowerCase().replace(/ё/g, 'е') : '') /* DH2306D16-ZKC01 кап входа 20000 как parseMedals; DH2306D16-ZKC02 невидимки/ударение внутри слова медали */.replace(/(?<=[\u0400-\u04ff])0(?=[\u0400-\u04ff])/g, 'о').replace(/(^|[^\p{L}\d])0(?=[\u0400-\u04ff]{2})/gu, '$1о').replace(/[\p{L}]+/gu, (w) => /[\u0400-\u04ff]/.test(w) ? w.replace(/[abcehkmnoptxy]/g, (ch) => ({ a: 'а', b: 'в', c: 'с', e: 'е', h: 'н', k: 'к', m: 'м', n: 'и', o: 'о', p: 'р', t: 'т', x: 'х', y: 'у' })[ch]) : w);
  // LE17/KM03-230: границы клауз и их отрицания считаются один раз
  // линейно; раньше контекст на каждое совпадение резался поиском
  // по всему тексту — квадратично на повторах без пунктуации.
  const POS_CLAUSE_RE = /получен|выдан|заработан|награжд|received|awarded|earned/;
  const SLOW_CLAUSE_RE =
    /(?:^|[^\p{L}])(?:не|ни|без|нет|not|no|never|цель|план|задача|goal|target|осталось|хочу|хотел|хочется|желаю|желаем|мечтаю|мечтаем|мечты|желаний|желаемые|пока|планирую|собираюсь|намерен|если|коли|якщо|if|почти|almost|будет|будут|will|shall|завтра|послезавтра|tomorrow|возможно|вероятно|наверное|maybe|perhaps|possibly|pending|awaiting|want|wish|hope|planning|aiming)(?![\p{L}])|\?|(?:battles?|wins?)\s+(?:left|remaining)|left\s+to\s+(?:earn|get|receive)|yet\s+to\s+be|not\s+yet/u;
  const clauses = [];
  {
    let start = 0;
    let listNeg = false; // отрицательный заголовок списка в предложении
    const push = (end, sentenceEnd) => {
      const seg = hay.slice(start, end);
      const neg = listNeg || NEG_CLAUSE_RE.test(seg);
      // Флаги клаузы один раз: совпадение в клаузе без отрицаний и
      // гипотетических триггеров не платит срезы и regex на каждое вхождение.
      clauses.push({
        start: start,
        end: end,
        neg: neg,
        sentEnd: sentenceEnd,
        pos: POS_CLAUSE_RE.test(seg),
        slow: neg || SLOW_CLAUSE_RE.test(seg) || hay[end] === '?',
      });
      // Заголовок «…не получены:» / «missing medals:» — список дальше
      // в том же предложении тоже отрицательный.
      const colon = seg.indexOf(':');
      if (!sentenceEnd && colon >= 0 && NEG_CLAUSE_RE.test(seg.slice(0, colon))) listNeg = true;
      if (sentenceEnd) listNeg = false;
      start = end + 1;
    };
    for (let i = 0; i < hay.length; i++) {
      const ch = hay[i];
      if (ch === ',' || ch === ';') push(i, false);
      else if (ch === '.' || ch === '!' || ch === '?' || ch === '\n') push(i, true);
    }
    push(hay.length, true);
    // П27FI-WA05: отрицание в конце списка («Воин, Снайпер не
    // получены») действует на предшествующие клаузы предложения без
    // собственного положительного маркера; «Воин получен, Снайпер не
    // получен» первую клаузу не касует.
    let sentFrom = 0;
    for (let i = 0; i < clauses.length; i++) {
      const seg = hay.slice(clauses[i].start, clauses[i].end);
      const sentenceEnd =
        i === clauses.length - 1 ||
        hay[clauses[i].end] === '.' ||
        hay[clauses[i].end] === '!' ||
        hay[clauses[i].end] === '?' ||
        hay[clauses[i].end] === '\n';
      if (sentenceEnd) {
        if (
          clauses[i].neg &&
          /не\s+(?:был[аои]?\s+)?(?:получен[аоы]|выдан[аоы]|засчитан[аоы]|зачт|учт)|(?:получен|выдан|засчитан)[\p{L}]*\s+не\s+был[аои]?(?![\p{L}])|(?:медал|наград)[\p{L}]*\s+нет(?![\p{L}])|(?:пока|ещ[её]|ще)\s+(?:нет|немає)(?![\p{L}])/u.test(
            /* ПDH0109D17-ZLP02 «Воин, Снайпер — пока нет» — список не получен */
            seg,
          )
        )
          for (let j = sentFrom; j < i; j++) {
            const prevSeg = hay.slice(clauses[j].start, clauses[j].end);
            if (!/получен|выдан|заработан|награжд|received|awarded|earned/.test(prevSeg)) {
              clauses[j].neg = true;
              clauses[j].slow = true;
            }
          }
        sentFrom = i + 1;
      }
    }
  }
  // Медленный контекст предложения (цель-список, координация отрицания)
  // действует на все его клаузы, не только на клаузу с триггером.
  // ПDH0109D17-ZLP02/ZLP07: контекст предложения (цель/желание/
  // координация/неопределённость/позиции получения) считается один
  // раз на предложение, а не срезами на каждое совпадение медали:
  // медленная клауза с повторами линейна, не квадратична.
  const wishSpansZLP = (() => {
    const medalTokens = new Set();
    for (const [, words] of [...MEDAL_KEYWORDS, ...MEDAL_CATALOG_KEYWORDS])
      for (const w of words) {
        const stem = Array.isArray(w) ? w[0] : w;
        for (const tok of stem.split(/[\s-]+/))
          for (const suf of ['', 'а', 'у', 'е', 'ом', 'ов', 'ы', 'ым', 'ой', 's', 'es'])
            medalTokens.add(tok + suf);
      }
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
      'еще',
      'тоже',
      'также',
    ]);
    const trigRe =
      /(?:^|[^\p{L}])(?:хочу|хотел[аи]?|хочется|желаю|желаем|мечтаю|мечтаем|планирую|собираюсь|намерен[аы]?|want|wish|hope|planning|aiming|(?:медал\p{L}*|наград\p{L}*|medals?|awards?|список)\s+(?:мечты|желаний|желаемые|dream|wishlist|wish\s+list)|wish\s+list)(?![\p{L}])/gu;
    const spans = [];
    let tm = trigRe.exec(hay);
    while (tm !== null) {
      const from = tm.index + tm[0].length;
      let end = from;
      const tokRe = /[\p{L}]+|[^\s\p{L}]/gu;
      tokRe.lastIndex = from;
      let tk = tokRe.exec(hay);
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
          tk = tokRe.exec(hay);
          continue;
        }
        break;
      }
      if (end > from) {
        const comma = hay.indexOf(',', tm.index);
        spans.push({ from: tm.index, end: end, comma: comma >= 0 && comma < end ? comma : -1 });
      }
      tm = trigRe.exec(hay);
    }
    return spans;
  })();
  {
    let group = [];
    const finishGroup = () => {
      if (!group.length) return;
      if (group.some((x) => x.slow)) for (const x of group) x.slow = true;
      const sentStart = group[0].start;
      const sentEndPos = group[group.length - 1].end;
      const sentText = hay.slice(sentStart, sentEndPos);
      const findAbs = (re) => {
        const mm = re.exec(sentText);
        return mm ? sentStart + mm.index : -1;
      };
      const goalAt = findAbs(/(?:цель|план|задача|goal|target|plan)\s*[:—–-]/u);
      const goalTail = goalAt >= 0 ? sentText.slice(goalAt - sentStart) : '';
      const goalButM = goalAt >= 0 ? /(?:^|[^\p{L}])(?:а|но|but)(?![\p{L}])/u.exec(goalTail) : null;
      const goalCommaM = goalAt >= 0 ? /[,;]/.exec(goalTail) : null;
      const uncAt = findAbs(
        /(?:^|[^\p{L}])(?:возможно|вероятно|наверное|не\s+уверен[аы]?|сомневаюсь|maybe|perhaps|possibly|not\s+sure|unsure|uncertain)(?![\p{L}])/u,
      );
      const posPositions = [
        ...sentText.matchAll(/получен|выдан|заработан|награжд|received|awarded|earned/gu),
      ].map((mm) => sentStart + mm.index);
      const uncPositions = [
        ...sentText.matchAll(
          /(?:^|[^\p{L}])(?:возможно|вероятно|наверное|maybe|perhaps|possibly)(?![\p{L}])/gu,
        ),
      ].map((mm) => sentStart + mm.index);
      const posAfterUncAt = uncAt >= 0 ? (posPositions.find((p) => p > uncAt) ?? -1) : -1;
      const coordNegAt = findAbs(/(?:^|[^\p{L}])(?:не|ни|без|нет|not|no|never)(?![\p{L}])/u);
      const guardCandidates = [
        findAbs(/только|\bonly\b|\bно\b|\bbut\b/u),
        posPositions.length ? posPositions[0] : -1,
      ].filter((v) => v >= 0);
      const coordGuardAt = guardCandidates.length ? Math.min(...guardCandidates) : -1;
      let posIdx = 0;
      for (const c of group) {
        c.sentStart = sentStart;
        c.sentEndPos = sentEndPos;
        c.goalAt = goalAt;
        c.goalButAt = goalButM ? goalAt + goalButM.index : -1;
        c.goalCommaAt = goalCommaM ? goalAt + goalCommaM.index : -1;
        c.uncAt = uncAt;
        c.posAfterUncAt = posAfterUncAt;
        c.coordNegAt = coordNegAt;
        c.coordGuardAt = coordGuardAt;
        c.posPositions = posPositions;
        c.uncPositions = uncPositions;
        while (posIdx < posPositions.length && posPositions[posIdx] < c.start) posIdx += 1;
        let last = -1;
        let first = -1;
        for (let i = posIdx; i < posPositions.length && posPositions[i] < c.end; i++) {
          if (first < 0) first = posPositions[i];
          last = posPositions[i];
        }
        c.clausePosFirst = first;
        c.clausePosLast = last;
        const seg = hay.slice(c.start, c.end);
        const ifByM = /(?:^|[^\p{L}])если\s+бы(?:\s|$)/u.exec(seg);
        c.ifByAt = ifByM ? c.start + ifByM.index : -1;
        const ifM = /(?:^|[^\p{L}])if(?![\p{L}])/u.exec(seg);
        c.ifAt = ifM ? c.start + ifM.index : -1;
        const wouldM = c.ifAt >= 0 ? /\bwould\b/u.exec(seg.slice(c.ifAt - c.start)) : null;
        c.wouldAt = wouldM ? c.ifAt + wouldM.index : -1;
      }
      group = [];
    };
    for (const c of clauses) {
      group.push(c);
      if (c.sentEnd) finishGroup();
    }
    finishGroup();
  }
  const clauseAt = (pos) => {
    let lo = 0;
    let hi = clauses.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (clauses[mid].start <= pos) lo = mid;
      else hi = mid - 1;
    }
    return clauses[lo];
  };
  // Границы слов: «пулемёт» — не Pool, «воинственный» — не Warrior.
  // Склонения («медаль Колобанова/Пула») — та же медаль; окончания
  // -ственный/-емёт склонениями не являются.
  // ПLY1-230: координация под одним отрицанием («без Воина и
  // Снайпера», «not Warrior or Sniper», список через запятую) —
  // отрицание действует на всю группу в предложении, а не только
  // на первое существительное. Положительный маркер в своей клаузе
  // («без Воина, Снайпер получен») и «не только…но и» спасают.
  const globalNoZKC =
    /(?:медал\p{L}*|наград\p{L}*|нагород\p{L}*)\s*(?:[:—–=]\s*)?(?:нет|немає|none|no)(?![\p{L}])|(?:нет|немає|без)\s+(?:медал\p{L}*|наград\p{L}*|нагород\p{L}*)|no\s+medals?|medals?\s*(?:[:—–=]\s*)?(?:none|no|нет)(?![\p{L}])|medals?\s+(?:missing|absent)/u.test(
      hay,
    ); /* DH2306D16-ZKC03 заголовок «медали: нет» касует голый список соседнего предложения, как globalNoMedals parseMedals */
  const coordNegated = (m) => {
    // ПDH0109D17-ZLP07: координация по метаданным предложения и
    // хвосту 40 символов, не срезом предложения на каждое совпадение.
    const clause = clauseAt(m.index);
    if (clause.coordGuardAt >= 0 && clause.coordGuardAt < m.index) return false;
    if (clause.clausePosLast > m.index) return false;
    if (!(clause.coordNegAt >= 0 && clause.coordNegAt < m.index)) return false;
    const tail = hay.slice(Math.max(clause.sentStart, m.index - 40), m.index);
    return /(?:\s(?:и|или|or|and)\s+(?:a\s+|an\s+|the\s+)?|,\s*)$/u.test(tail);
  };
  // П29QC29-QC04: гипотетическая/будущая медаль («до медали «Воин»
  // осталось 1 бой», «осталось 1 бой до Воина», «1 battle left to earn
  // Warrior») — не получение; соседняя полученная медаль не касуется.
  // ПDH0024D16-SI01/SI02/SI08: будущее/условное/почти/желание/цель-план списком/неопределённость — не получение.
  // ПDH0109D17-ZLP02/ZLP07: список желаний — отрезок wishSpansZLP;
  // окна before/after ограничены 256 символами, дальний контекст —
  // метаданные предложения (цель/неопределённость/если бы).
  const hypoQC = (m) => {
    const clause = clauseAt(m.index);
    const mEnd = m.index + m[0].length;
    const before = hay.slice(Math.max(clause.start, m.index - 256), m.index);
    const after = hay.slice(mEnd, Math.min(clause.end, mEnd + 256));
    const afterPos = clause.clausePosLast > m.index;
    const beforePos = clause.clausePosFirst >= 0 && clause.clausePosFirst < m.index;
    const goalList =
      clause.goalAt >= 0 &&
      clause.goalAt < m.index &&
      !(clause.goalButAt >= 0 && clause.goalButAt < m.index) &&
      !(clause.goalCommaAt >= 0 && clause.goalCommaAt < m.index && afterPos);
    let wishList = false;
    {
      let lo = 0;
      let hi = wishSpansZLP.length - 1;
      let found = null;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (wishSpansZLP[mid].from <= m.index) {
          found = wishSpansZLP[mid];
          lo = mid + 1;
        } else hi = mid - 1;
      }
      wishList =
        !!found && m.index < found.end && !(afterPos && found.comma >= 0 && found.comma < m.index);
    }
    const firstAfter = (arr, pos) => {
      let lo = 0;
      let hi = arr.length - 1;
      let found = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (arr[mid] > pos) {
          found = arr[mid];
          hi = mid - 1;
        } else lo = mid + 1;
      }
      return found;
    };
    return (
      goalList ||
      wishList ||
      /(?:до\s+(?:медал[\p{L}]*|наград[\p{L}]*|нагород[\p{L}]*)\s*[«"']?|осталось[\s\S]{0,40}до\s+(?:медал[\p{L}]*\s*[«"']?)?|не\s+(?:хватает|хватило|хватит)[\s\S]{0,40}до\s+(?:медал[\p{L}]*\s*[«"']?)?|ещ[её]\s+\d+[\s\S]{0,30}до\s+(?:медал[\p{L}]*\s*[«"']?)?|(?:battles?|wins?)\s+(?:left|remaining)\s+to\s+(?:earn|get|receive)\s+(?:the\s+)?|left\s+to\s+(?:earn|get|receive)\s+(?:the\s+)?|almost\s+(?:earned|received|got)\s+(?:the\s+)?|progress\s+toward\s+(?:the\s+)?)$/u.test(
        before,
      ) ||
      /^[»"']?\s*(?:осталось|остался|осталась|остались|остаётся|остается|не\s+хватает|(?:battles?|wins?)\s+(?:left|remaining)(?![\p{L}])|left\s+to\s+(?:earn|get|receive))/u.test(
        after,
      ) ||
      /(?:^|[^\p{L}])(?:хочу|хотел[аи]?|хочется|желаю|желаем|мечтаю|мечтаем|планирую|собираюсь|намерен[аы]?|want|wish|hope|planning|aiming)(?:\s+[\p{L}]+){0,4}\s*$/u.test(
        before,
      ) ||
      /(?:^|[^\p{L}])(?:цель|план|задача|goal|target)\s+(?:медал[\p{L}]*\s*)?$/u.test(before) ||
      (clause.ifByAt >= 0 && clause.ifByAt < m.index) ||
      (clause.ifAt >= 0 &&
        clause.ifAt < m.index &&
        clause.wouldAt > clause.ifAt &&
        clause.wouldAt < m.index) ||
      /(?:почти|almost)\s+(?:медал[\p{L}]*\s*)?$/u.test(before) ||
      /^\s*(?:почти|almost)\s+(?:получен|выдан|заработан|награжд|earned|received|awarded)/u.test(
        after,
      ) ||
      /^\s*(?:будет|будут|will|shall)\s+(?:be\s+)?(?:получен|выдан|заработан|награжд|вручен|awarded|received|earned|granted)/u.test(
        after,
      ) ||
      /^\s*(?:был[аои]?\s+бы|would\s+(?:be\s+)?(?:awarded|received|earned|granted))/u.test(after) ||
      /(?:^|\P{L})(?:получу|получим|получит|получат|получишь|заработаю|заработаем|заработает|выбью|will\s+(?:earn|get|receive|win)|going\s+to\s+(?:earn|get|receive))(?:\s+медал[\p{L}]*)?\s*[«"']?$/u.test(
        before,
      ) ||
      /^\s*(?:завтра\s+)?(?:получу|получим|заработаю|will\s+(?:earn|get|receive))/u.test(after) ||
      /^\s*(?:получен[\p{L}]*\s+|выдан[\p{L}]*\s+)?(?:или|or)\s+(?:нет|не|not|no)(?![\p{L}])/u.test(
        after,
      ) ||
      (/(?:^|[^\p{L}])(?:если|коли|якщо|if)(?:\s+\p{L}+){0,4}\s*$/u.test(before) && !afterPos) ||
      (/^\s*\?/u.test(hay.slice(mEnd, mEnd + 8)) && !beforePos) ||
      /^[\s,;:—–-]*(?:завтра|послезавтра|tomorrow|morgen|demain|mañana|jutro|yarın|zítra|amanhã)(?![\p{L}])/iu.test(
        after,
      ) ||
      /(?:^|[^\p{L}])(?:завтра|tomorrow|morgen|demain|mañana|jutro|yarın|zítra|amanhã)(?:\s+\p{L}+){0,3}\s*[«"']?$/iu.test(
        before,
      ) ||
      /^\s*\?\s*(?:нет|ні|no|not)(?![\p{L}])/iu.test(hay.slice(mEnd, mEnd + 16)) ||
      /^\s*(?:не\s+(?:будет|будут)\s+(?:получен|выдан|заработан|награжд|вручен)|(?:will|shall)\s+not\s+(?:be\s+)?(?:earned|received|awarded|granted)|won't\s+(?:be\s+)?(?:earned|received|awarded|granted))/u.test(
        after,
      ) ||
      (clause.uncAt >= 0 &&
        clause.uncAt < m.index &&
        !(clause.posAfterUncAt >= 0 && clause.posAfterUncAt < m.index)) ||
      /^[\s,;:—–-]*(?:возможно|вероятно|наверное|maybe|perhaps|possibly)(?![\p{L}])/u.test(after) ||
      /^\s*(?:not\s+yet|yet\s+to\s+be|is\s+yet\s+to\s+be|pending|awaiting|in\s+progress)(?![\p{L}])/u.test(
        after,
      ) ||
      /(?:^|[^\p{L}])(?:not\s+yet|yet\s+to\s+be|pending|awaiting)\s*$/u.test(before) ||
      /^\s*(?:будет|будут|will\s+be)\s+(?:завтра|послезавтра|позже|потом|скоро|вскоре|tomorrow|later|soon)(?![\p{L}])/u.test(
        after,
      ) ||
      (() => {
        const question =
          hay[clause.sentEndPos] === '?' &&
          (/(?:^|[^\p{L}])ли\s*$/u.test(before) ||
            /^\s*(?:ли)(?![\p{L}])/u.test(after) ||
            /(?:^|[^\p{L}])(?:получен[\p{L}]*|выдан[\p{L}]*|заработан[\p{L}]*|earned|received|awarded)\s+ли\s*$/u.test(
              before,
            ));
        const uncAfter = firstAfter(clause.uncPositions, mEnd);
        const posAfter = firstAfter(clause.posPositions, mEnd);
        const uncBeforePos =
          uncAfter >= 0 &&
          !(posAfter >= 0 && posAfter < uncAfter) &&
          clause.posPositions.length > 0 &&
          clause.posPositions[clause.posPositions.length - 1] > uncAfter;
        return question || uncBeforePos;
      })()
    );
  };
  const matchesOf = (word) => {
    const stem = Array.isArray(word) ? word[0] : word;
    const suffix = Array.isArray(word) ? word[1] : '(?:а|у|е|ом|ов|ы|ым|ой|s)?';
    // ПLY2-230: разделитель внутри фразы медали из OCR — любой
    // пробельный символ (NBSP, перенос) или дефис, не только пробел.
    const stemRe = stem
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/ /g, '[\\s\\-\\u2010-\\u2014]+');
    const re = new RegExp('(?<![\\p{L}])' + stemRe + suffix + '(?![\\p{L}])', 'gu');
    const out = [];
    let m = re.exec(hay);
    while (m) {
      const clause = clauseAt(m.index);
      if (!clause.slow && !(globalNoZKC && !clause.pos)) {
        out.push([m.index, m.index + m[0].length]);
        m = re.exec(hay);
        continue;
      }
      // JX04/LE08/LE11/LE12-230: голая негация прямо перед медалью
      // («не воин, а снайпер», «not a Warrior», «ни Воина»,
      // «без награды Воин») — не przyznanie; следующее целое.
      const before = hay.slice(
        Math.max(clause.start, m.index - 64),
        m.index,
      ); /* ПDH0109D17-ZLP07 голая негация — хвост, не вся клауза */
      // П29QC29-QC04
      if (
        !clause.neg &&
        !(globalNoZKC && !clause.pos) &&
        !BARE_NEG_RE.test(before) &&
        !coordNegated(m) &&
        !hypoQC(m)
      )
        /* DH2306D16-ZKC03 явное получение в клаузе спасает */
        out.push([m.index, m.index + m[0].length]);
      m = re.exec(hay);
    }
    return out;
  };
  // П28LN28 LT02: совпадение, целиком вложенное в более длинное
  // чужое название («стрелок» в «Мастер-стрелок»/«Меткий стрелок»,
  // «эксперт» в «Эксперт (ветка 0)»), — не отдельная медаль;
  // самостоятельное вхождение рядом сохраняется.
  const allMatches = [];
  const seenMatch = new Set();
  for (const [id, words] of [...MEDAL_KEYWORDS, ...MEDAL_CATALOG_KEYWORDS])
    for (const word of words)
      for (const [a, b] of matchesOf(word)) {
        const mk = id + '|' + a + '|' + b;
        if (seenMatch.has(mk)) continue;
        seenMatch.add(mk);
        allMatches.push({ id, a, b });
      }
  // Подавление вложенных — проходом по началу, не квадратичным some:
  // два лучших по концу кандидата разных id покрывают проверку.
  allMatches.sort((x, y) => x.a - y.a || y.b - x.b);
  const foundAt = new Map();
  let best1 = null;
  let best2 = null;
  for (const m of allMatches) {
    const cover = best1 && best1.id !== m.id ? best1 : best2;
    const nested = !!cover && cover.b >= m.b && cover.b - cover.a > m.b - m.a;
    if (!nested && (!foundAt.has(m.id) || m.a < foundAt.get(m.id))) foundAt.set(m.id, m.a);
    const better = (c) => !c || m.b > c.b || (m.b === c.b && m.a < c.a);
    if (best1 && best1.id === m.id) {
      if (better(best1)) best1 = m;
    } else if (best2 && best2.id === m.id) {
      if (better(best2)) best2 = m;
    } else if (better(best1)) {
      best2 = best1;
      best1 = m;
    } else if (better(best2)) {
      best2 = m;
    }
  }
  const found = [...foundAt.entries()].sort((x, y) => x[1] - y[1]).map(([id]) => id);
  return {
    medals: found,
    source: found.length ? 'OCR экрана результатов' : null,
    replayCheck: replayEntry ? 'сверка с реплеем доступна по бою' : 'реплея для сверки нет',
    note: 'Точность классификации проверяется на реальном экране результатов.',
  };
}

// EZ07-230: summary/архив прошлых сессий/vsPrevious вынесены из
// section-a12-core.js (лимит 600) дословно; владелец/дедуп — там же.
function compatibleAvgZLH(v, battles, scale) {
  const x = strictNum(v);
  if (x == null || !battles) return null;
  const dec = Math.min(6, (String(v).split('.')[1] || '').length);
  const total = (x * battles) / (scale || 1);
  const tol = (0.5 * 10 ** -dec * battles) / (scale || 1) + 1e-9;
  return Math.abs(total - Math.round(total)) <= tol ? x : null;
}
function sessionSummary(session, battles) {
  const s = snapZKC(session, [
    'accountId',
    'account_id',
    'ownerAccountId',
    'owner_account_id',
    'region',
    'ownerRegion',
    'owner_region',
    'startedAt',
    'battles',
    'wins',
    'winrate',
    'avgDamage',
    'avgXp',
    'avgFrags',
    'avgSpotted',
    'droppedCapture',
    'survival',
  ]); /* DH2306D16-ZKC04 */
  const list = listZKC(battles); /* DH2306D16-ZKC04 */
  const n = capCount(s.battles, 1000000);
  const winsIn = count(s.wins);
  const wins = winsIn != null && n != null && winsIn <= n ? winsIn : null;
  const avgField = (v, max) => {
    const x = strictNum(v);
    if (x == null || x < 0 || (max != null && x > max)) return null;
    // Среднее совместимо с целым итогом боёв, как винрейт с победами.
    return compatibleAvgZLH(v, n, 1);
  };
  return {
    // EZ07-230: владелец и старт едут в summary — архив и vsPrevious
    // обязаны знать, чья это сессия. Неизвестный владелец — честный
    // 'unknown', не выдуманный id.
    accountId:
      canonAccountId(s.accountId) ??
      canonAccountId(s.account_id) ??
      canonAccountId(s.ownerAccountId) ??
      canonAccountId(s.owner_account_id) ??
      'unknown', // CD-HA07
    // П27HK-YH08: одна канонизация региона (com→na), как архив/vsPrevious.
    region: (() => {
      const rawR = [s.region, s.ownerRegion, s.owner_region].find(
        (x) => typeof x === 'string' && x.trim(),
      );
      const r = typeof rawR === 'string' ? rawR.trim().toLowerCase() : '';
      return r === 'com' ? 'na' : ['eu', 'na', 'asia'].includes(r) ? r : null;
    })(),
    startedAt: strictStartedAt(s.startedAt),
    battles: n,
    wins: wins,
    // ПCY48-230: невозможные wins не откатываются к сохранённому winrate.
    // П27HU-YO12: сохранённый винрейт допустим только совместимым с
    // числом боёв (есть целое число побед с таким процентом).
    winrate: !n
      ? null
      : wins != null
        ? pct2(wins, n)
        : winsIn == null
          ? (() => {
              const stored = strictPct(s.winrate);
              if (stored == null) return null;
              const nearest = Math.round((stored * n) / 100);
              return nearest >= 0 &&
                nearest <= n &&
                Math.abs(stored - (100 * nearest) / n) <= 0.05 + 1e-9
                ? stored
                : null;
            })()
          : null,
    // П27HU-YO12: средние пустой/неизвестной сессии — null.
    /* П27II-YZ08R: кап среднего согласован с капом боя 50000 при малом числе боёв (1 бой 30000 — факт), дальше 20000/бой. */
    avgDamage: n ? avgField(s.avgDamage, Math.max(20000, 50000 / n)) : null,
    avgXp: n
      ? avgField(s.avgXp, 10000)
      : null /* DH1946D16-ZHR08 кап опыта 10000/бой, как остальные пути */,
    avgFrags: n ? avgField(s.avgFrags, 14) : null, // П27HK-YH09
    avgSpotted: n ? avgField(s.avgSpotted, 7) : null,
    droppedCapture: n
      ? avgField(s.droppedCapture, 100)
      : avgField(s.droppedCapture, 100) === 0
        ? 0
        : null, // EW07-230
    survival: n && strictPct(s.survival) != null ? compatibleAvgZLH(s.survival, n, 100) : null,
    recordedBattles: (() => {
      const ownerId =
        canonAccountId(s.accountId) ??
        canonAccountId(s.account_id) ??
        canonAccountId(s.ownerAccountId) ??
        canonAccountId(s.owner_account_id);
      const seenBattle = new Set();
      let recorded = 0;
      for (const b of list) {
        if (!b || typeof b !== 'object') continue;
        const rowOwner =
          canonAccountId(safeGetZKC(b, 'accountId')) ??
          canonAccountId(safeGetZKC(b, 'account_id')) ??
          canonAccountId(safeGetZKC(b, 'ownerAccountId')) ??
          canonAccountId(safeGetZKC(b, 'owner_account_id'));
        const rowOwnerGiven = [
          'accountId',
          'account_id',
          'ownerAccountId',
          'owner_account_id',
        ].some((k) => {
          const v = safeGetZKC(b, k);
          return v != null && v !== '';
        });
        if (rowOwnerGiven && (ownerId == null || rowOwner !== ownerId)) continue;
        const validEvidence =
          typeof safeGetZKC(b, 'win') === 'boolean' ||
          capCount(safeGetZKC(b, 'damage'), 50000) != null ||
          capCount(safeGetZKC(b, 'frags'), 14) != null ||
          battleTimeMs(b) != null;
        if (!validEvidence) continue;
        const arenaKey = [
          safeGetZKC(b, 'arenaId'),
          safeGetZKC(b, 'arena_id'),
          safeGetZKC(b, 'recordId'),
          safeGetZKC(b, 'id'),
        ]
          .map((v) => canonAccountId(v))
          .find((v) => v != null);
        if (arenaKey != null) {
          if (seenBattle.has(arenaKey)) continue;
          seenBattle.add(arenaKey);
        }
        recorded++;
      }
      return n != null ? Math.min(recorded, n) : recorded;
    })(),
  };
}
function archiveSession(archive, session, battles, nowMs) {
  const list = listZKC(archive); /* DH2306D16-ZKC04 */
  const summary = sessionSummary(session, battles);
  // ПСКАЛ5-230: battlesList нужен только последней сессии (vsPrevious); у старших он дублировал battleHistory (60 сессий × 100 боёв = 0,55
  // МБ мёртвого веса store).
  const stripOlder = (arr, keepEntry) =>
    arr.map((entry, i) => {
      /* DH2306D16-ZKC04 копия safeGet, spread геттер не дёргает */
      const bl = entry && typeof entry === 'object' ? safeGetZKC(entry, 'battlesList') : null;
      if (
        !(
          entry &&
          entry !== keepEntry &&
          i < arr.length - 1 &&
          Array.isArray(bl) &&
          safeGetZKC(bl, 'length')
        )
      )
        return entry;
      let keys = [];
      try {
        keys = Object.keys(entry);
      } catch (_e) {
        keys = [];
      }
      const out = {};
      for (const k of keys.slice(0, 256)) out[k] = safeGetZKC(entry, k);
      out.battlesList = [];
      return out;
    });
  // ПDH1109D15-YZ10: вытеснение по возрасту, не по позиции
  // (класс HA05/HA06): импорт/восстановление порядок не гарантируют,
  // новейшая предыдущая сессия не теряется ради старых. Сортировка
  // по времени архивации/старта, ничья — по содержимому, перестановка
  // архива итог не меняет; записи без времени — самые старые.
  const entryTimeMs = (e) => {
    if (!e || typeof e !== 'object') return null;
    for (const v of [safeGetZKC(e, 'archivedAt'), safeGetZKC(e, 'startedAt')]) {
      /* DH2306D16-ZKC04 */
      const t = strictTimeMs(v);
      if (t != null) return t;
    }
    return null;
  };
  const keepNewest60 = (arr, keepEntry) => {
    const refMs = strictNum(nowMs) != null && nowMs > 0 ? nowMs : Date.now();
    const tier = (t) => (t == null ? 0 : t > refMs + 300000 ? 1 : 2);
    const sorted = arr.slice().sort((a, b) => {
      const ta = entryTimeMs(a);
      const tb = entryTimeMs(b);
      if (tier(ta) !== tier(tb)) return tier(ta) - tier(tb);
      if (ta !== tb) return (ta == null ? -Infinity : ta) - (tb == null ? -Infinity : tb);
      const sa = (() => {
        try {
          return JSON.stringify(a) || '';
        } catch (_e) {
          return '';
        }
      })(); /* DH2306D16-ZKC04 */
      const sb = (() => {
        try {
          return JSON.stringify(b) || '';
        } catch (_e) {
          return '';
        }
      })(); /* DH2306D16-ZKC04 */
      return sa < sb ? -1 : sa > sb ? 1 : 0;
    }); // ПDH0626D16-XD01 будущие метки не вытесняют настоящие
    const kept = sorted.slice(-60);
    if (keepEntry && !kept.includes(keepEntry)) {
      kept.splice(0, kept.length - 59, keepEntry);
      kept.sort((a, b) => sorted.indexOf(a) - sorted.indexOf(b));
    }
    return kept;
  };
  if (!summary.battles) return { archive: stripOlder(keepNewest60(list)), archived: false };
  // EZ07-230: дедуп архива по startedAt+владельцу+счётчикам: повторная
  // архивация той же сессии (два пути в main, ретрай, импорт) заменяет
  // запись свежей, а не двоит архив.
  const startedMs = (v) => strictTimeMs(v);
  const newStartedMs = startedMs(
    safeGetZKC(session, 'startedAt') != null
      ? safeGetZKC(session, 'startedAt')
      : summary.startedAt /* DH2306D16-ZKC04 */,
  );
  // П26EG-UM01: та же сессия (владелец+регион+startedAt) заменяет
  // запись при любом числе боёв: выросшая сессия не двоится.
  const regionNorm = (v) => {
    const r = typeof v === 'string' ? v.trim().toLowerCase() : '';
    return r === 'com' ? 'na' : ['eu', 'na', 'asia'].includes(r) ? r : null;
  };
  // ПDH0409D16-UV07: неизвестный владелец не равен тому же владельцу:
  // legacy-сессии без accountId друг друга в архиве не заменяют.
  const sameSession = (eRaw) => {
    const e = snapZKC(eRaw, [
      'accountId',
      'account_id',
      'ownerAccountId',
      'owner_account_id',
      'startedAt',
      'region',
      'ownerRegion',
      'owner_region',
    ]);
    e.accountId = e.accountId ?? e.account_id ?? e.ownerAccountId ?? e.owner_account_id;
    e.region = e.region ?? e.ownerRegion ?? e.owner_region;
    return (
      !!eRaw /* DH2306D16-ZKC04 */ &&
      summary.accountId !== 'unknown' &&
      canonAccountId(e.accountId) != null &&
      newStartedMs != null &&
      startedMs(e.startedAt) === newStartedMs &&
      String(canonAccountId(e.accountId) ?? 'unknown') === String(summary.accountId) &&
      (regionNorm(e.region) == null ||
        summary.region == null ||
        regionNorm(e.region) === summary.region)
    );
  };
  const dupIdx = list.findIndex(sameSession);
  const entry = {
    // ПDJ4-230: archivedAt/startedAt-объекты в архив не попадают.
    archivedAt: strictNum(nowMs) != null && nowMs > 0 ? nowMs : Date.now(),
    startedAt: summary.startedAt,
    ...summary,
    // JX02-230 + ПDH0409D16-UV06: глубокая копия записей, не alias:
    // мутация вложенных объектов исходных боёв архив не переписывает.
    battlesList: listZKC(battles) /* DH2306D16-ZKC04 */
      .map((b, iZHR) => ({
        b,
        iZHR,
        tZHR: battleTimeMs(b),
      })) /* DH1946D16-ZHR05 100 новейших по времени, не по позиции */
      .sort(
        (xZHR, yZHR) =>
          (yZHR.tZHR == null ? -Infinity : yZHR.tZHR) -
            (xZHR.tZHR == null ? -Infinity : xZHR.tZHR) || yZHR.iZHR - xZHR.iZHR,
      )
      .slice(0, 100)
      .sort((xZHR, yZHR) => xZHR.iZHR - yZHR.iZHR)
      .map(({ b }) => {
        const cloneDeepUV06 = (v, depth, ancestors) => {
          if (!v || typeof v !== 'object') return v;
          // Глубина/цикл — null, не alias исходника: архив сериализуется в store.
          if (depth > 8 || ancestors.has(v)) return null;
          ancestors.add(v);
          let out;
          if (Array.isArray(v)) {
            out = listZKC(v).map((x) =>
              cloneDeepUV06(x, depth + 1, ancestors),
            ); /* DH2306D16-ZKC04 */
          } else {
            out = {};
            let keys = [];
            try {
              keys = Object.keys(v);
            } catch (_e) {
              keys = [];
            }
            for (const k of keys.slice(0, 256))
              out[k] = cloneDeepUV06(safeGetZKC(v, k), depth + 1, ancestors); /* DH2306D16-ZKC04 */
          }
          ancestors.delete(v);
          return out;
        };
        return cloneDeepUV06(b, 0, new Set());
      }),
  };
  // CD-HA06: свежая перезапись — в конец архива, иначе stripOlder
  // срежет её battlesList как «старой по позиции».
  if (dupIdx >= 0) {
    // П26EG-UM01: все прежние снимки той же сессии уходят, не только первый.
    for (let i = list.length - 1; i >= 0; i--) if (sameSession(list[i])) list.splice(i, 1);
  }
  list.push(entry);
  return {
    archive: stripOlder(keepNewest60(list, entry), entry),
    archived: true,
    duplicate: dupIdx >= 0,
  };
}
function sessionVsPrevious(archive, currentRaw) {
  const list = listZKC(archive); /* DH2306D16-ZKC04 */
  if (!currentRaw) return null;
  const current = snapZKC(currentRaw, [
    'accountId',
    'account_id',
    'ownerAccountId',
    'owner_account_id',
    'region',
    'ownerRegion',
    'owner_region',
    'archivedAt',
    'startedAt',
    'battles',
    'wins',
    'winrate',
    'avgDamage',
  ]);
  current.accountId =
    current.accountId ?? current.account_id ?? current.ownerAccountId ?? current.owner_account_id;
  current.region =
    current.region ?? current.ownerRegion ?? current.owner_region; /* DH2306D16-ZKC04 */
  // EZ07-230: «предыдущая сессия» — только своя (тот же accountId;
  // legacy без владельца — unknown) и не древняя (<=14 дней до текущей),
  // и не сама текущая, уже попавшая в архив. Чужая/импортированная/
  // устаревшая запись предыдущей не становится.
  const ownerOf = (x) =>
    String(
      canonAccountId(safeGetZKC(x, 'accountId')) ??
        canonAccountId(safeGetZKC(x, 'account_id')) ??
        canonAccountId(safeGetZKC(x, 'ownerAccountId')) ??
        canonAccountId(safeGetZKC(x, 'owner_account_id')) ??
        'unknown',
    ); /* DH2306D16-ZKC04 */
  // П26DM-230 SF0146-SF03: предыдущая сессия — пара ID+регион (com в na);
  // legacy без региона матчится, известный чужой регион — нет.
  const regionOf = (x) => {
    const rv = [
      safeGetZKC(x, 'region'),
      safeGetZKC(x, 'ownerRegion'),
      safeGetZKC(x, 'owner_region'),
    ].find((v) => typeof v === 'string' && v.trim());
    const r = typeof rv === 'string' ? rv.trim().toLowerCase() : ''; /* DH2306D16-ZKC04 */
    return r === 'com' ? 'na' : ['eu', 'na', 'asia'].includes(r) ? r : null;
  };
  const curRegion = regionOf(current);
  const timeOf = (x) => {
    if (!x) return null;
    for (const v of [safeGetZKC(x, 'archivedAt'), safeGetZKC(x, 'startedAt')]) {
      /* DH2306D16-ZKC04 */
      const t = strictTimeMs(v);
      if (t != null) return t;
    }
    return null;
  };
  const curOwner = ownerOf(current);
  const curStarted = timeOf({ startedAt: current.startedAt });
  const avgCap0 = (v, battles) => {
    const x = strictNum(v);
    const b = capCount(battles, 1000000);
    const cap = b ? Math.max(20000, 50000 / b) : 20000; // П27II-YZ08R
    return x != null && x >= 0 && x <= cap && compatibleAvgZLH(v, b, 1) != null ? x : -1;
  };
  const refMs = curStarted != null ? curStarted : Date.now();
  // CD-HA05: предыдущая — новейшая по времени, не по позиции в
  // архиве (импорт/восстановление порядок не гарантируют).
  let prev = null;
  let prevT = null;
  for (let i = 0; i < list.length; i++) {
    const e = snapZKC(list[i], [
      'accountId',
      'account_id',
      'ownerAccountId',
      'owner_account_id',
      'region',
      'ownerRegion',
      'owner_region',
      'archivedAt',
      'startedAt',
      'battles',
      'wins',
      'winrate',
      'avgDamage',
    ]);
    e.accountId = e.accountId ?? e.account_id ?? e.ownerAccountId ?? e.owner_account_id;
    e.region = e.region ?? e.ownerRegion ?? e.owner_region;
    if (!list[i]) continue; /* DH2306D16-ZKC04 */
    if (!e || curOwner === 'unknown' || ownerOf(e) === 'unknown' || ownerOf(e) !== curOwner)
      continue;
    if (regionOf(e) != null && curRegion != null && regionOf(e) !== curRegion) continue; // П26DM-230 SF0146-SF03
    const t = timeOf(e);
    if (t == null || refMs - t > 14 * 86400000 || t - refMs > 86400000) continue;
    // П26EG-UM01: свой ранний снимок (тот же startedAt) — не предыдущая
    // сессия при любом числе боёв.
    if (curStarted != null && timeOf({ startedAt: e.startedAt }) === curStarted) continue;
    // П26EK-UZ05: предыдущая начинается строго раньше текущей; запись
    // со стартом позже текущей (импорт/откат часов) предыдущей не бывает.
    const eStartMs = timeOf({ startedAt: e.startedAt });
    if (curStarted != null && eStartMs != null && eStartMs > curStarted) continue;
    // П26EG-UM02: равный archivedAt решает содержимое (поздний startedAt,
    // затем счётчики), а не позиция в архиве.
    const eStarted = timeOf({ startedAt: e.startedAt }) ?? -1;
    const prevStarted = prev ? (timeOf({ startedAt: prev.startedAt }) ?? -1) : -1;
    const tuple = (x) => [
      capCount(x.battles, 1000000) ?? -1,
      capCount(x.wins, 1000000) ?? -1,
      avgCap0(x.avgDamage, x.battles),
    ];
    // ПDH0409D16-UV05: кортеж сравнивается численно по элементам, не
    // JSON-строкой лексикографически (9 боёв не бьют 10).
    const tupleCmpUV05 = (a, b) => {
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
      return 0;
    };
    const better =
      prevT == null ||
      t > prevT ||
      (t === prevT &&
        (eStarted > prevStarted ||
          (eStarted === prevStarted && prev && tupleCmpUV05(tuple(e), tuple(prev)) > 0)));
    if (better) {
      prev = e;
      prevT = t;
    }
  }
  if (!prev) return null;
  // DA09-230: округление не даёт -0 (знак минус у нуля в пилюлях/дельтах).
  const delta = (a, b) =>
    a == null || b == null
      ? null
      : (Math.sign(a - b) * Math.round(Math.abs(a - b) * 100)) / 100 ||
        0; /* ПDH1246D16-ZCV03 дельта симметрично от нуля */
  const avgCap = (v, battles) => {
    const x = strictNum(v);
    const b = capCount(battles, 1000000);
    const cap = b ? Math.max(20000, 50000 / b) : 20000; // П27II-YZ08R
    return x != null && x >= 0 && x <= cap ? compatibleAvgZLH(v, b, 1) : null;
  };
  // П26EG-UM06: дельта из точных побед/боёв одним округлением (BigInt,
  // half away from zero); округлённый winrate — только без счётчиков.
  const exactWrDelta = (() => {
    const cw = capCount(current.wins, 1000000);
    const cb = capCount(current.battles, 1000000);
    const pw = capCount(prev.wins, 1000000);
    const pb = capCount(prev.battles, 1000000);
    if (cw == null || pw == null || !cb || !pb || cw > cb || pw > pb) return null;
    const num = 10000n * (BigInt(cw) * BigInt(pb) - BigInt(pw) * BigInt(cb));
    const den = BigInt(cb) * BigInt(pb);
    const neg = num < 0n;
    const abs = neg ? -num : num;
    const q = abs / den;
    const rounded = (abs % den) * 2n >= den ? q + 1n : q;
    const v = Number(neg ? -rounded : rounded) / 100;
    return v || 0;
  })();
  // ПDH1109D15-YZ03: дельты только при боях > 0 с обеих сторон —
  // пустая сторона дельт не фабрикует из сохранённых средних.
  // ПDH1109D15-YZ04: сохранённый винрейт без счётчиков допустим
  // только совместимым с числом боёв (класс YO12); невозможные
  // победы к сохранённому винрейту не откатываются (ПCY48-230).
  const curBattles = capCount(current.battles, 1000000);
  const prevBattles = capCount(prev.battles, 1000000);
  const bothPlayed = curBattles != null && curBattles > 0 && prevBattles != null && prevBattles > 0;
  const storedWr = (x, battles) => {
    if (battles == null || !battles) return null;
    const winsIn = count(x.wins);
    if (winsIn != null) return winsIn <= battles ? pct2(winsIn, battles) : null;
    const stored = strictPct(x.winrate);
    if (stored == null) return null;
    const nearest = Math.round((stored * battles) / 100);
    return nearest >= 0 &&
      nearest <= battles &&
      Math.abs(stored - (100 * nearest) / battles) <= 0.05 + 1e-9
      ? stored
      : null;
  };
  return {
    prevBattles: prevBattles, // HB22-230
    winrateDelta: !bothPlayed
      ? null
      : exactWrDelta != null
        ? exactWrDelta
        : delta(storedWr(current, curBattles), storedWr(prev, prevBattles)),
    avgDamageDelta: bothPlayed
      ? delta(avgCap(current.avgDamage, current.battles), avgCap(prev.avgDamage, prev.battles))
      : null,
  };
}

module.exports = { classifyMedalsOcr, sessionSummary, archiveSession, sessionVsPrevious };
