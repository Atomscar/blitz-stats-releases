// section-a13-reconcile232.js — 2.3.2, распил section-a13.js под лимит 600
// (поблажка grandfathered снята): калибровка OCR-уверенности и сверка
// предварительной записи с API дословно из section-a13.js, плюс общие
// безопасные хелперы чтения полей. API section-a13 прежний (реэкспорт ===).
const {
  strictNum,
  strictCount,
  normalizeId,
  strictIsoMs,
  normalizeResult,
} = require('./strict-num230.js');
const { canonicalMedalGroup, translitTankName } = require('./section-a13-wn8-core230.js');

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
    return normalizeResult(t) === 'win'
      ? 'win'
      : normalizeResult(t) === 'loss'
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

// 2.3.2: покрытие общего WN8 — цифра не публикуется без покрытых боёв и доли.
function wn8Coverage232(cov, total) {
  const pct0 = total > 0 ? Math.round((1000 * cov) / total) / 10 : 0;
  const pct = cov > 0 && cov < total && pct0 >= 100 ? 99.9 : cov > 0 && pct0 <= 0 ? 0.1 : pct0;
  return {
    totalBattles: total,
    coveragePct: pct,
    note:
      'WN8 посчитан по ' +
      cov.toLocaleString('ru-RU') +
      ' обычным боям из ' +
      total.toLocaleString('ru-RU') +
      ' обычных боёв (' +
      String(pct).replace('.', ',') +
      '% покрытия)' +
      (cov < total ? ' — остальные бои без эталона или полных данных.' : '.'),
  };
}

module.exports = {
  OCR_CONFIDENCE_THRESHOLD: OCR_CONFIDENCE_THRESHOLD,
  wilsonLowerBound: wilsonLowerBound,
  ocrCalibration: ocrCalibration,
  normalizeOcrConfidence: normalizeOcrConfidence,
  digitWordConfidence: digitWordConfidence,
  reconcilePreliminary: reconcilePreliminary,
  apiWin: apiWin,
  wn8Coverage232: wn8Coverage232,
  helpers232: { isObj, noteSwallowed, sliceSafe, safeGet, snap, safeVal, cleanStr, validIsoAt },
};
