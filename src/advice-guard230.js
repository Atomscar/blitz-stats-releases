// advice-guard230.js — валидация ответа ИИ (распил 15; промпт — advice-guard-core230.js).
// biome-ignore-all format: уплотнённый модуль (лимит строк, П28MQ28 компактные claim-строки)
const { pick, countNum, dmgNum, cleanTankName, FACT_KEYS, coherentFacts, lastOutcomeRecordViolation, directionViolation, metricFieldViolation } = require('./advice-facts230.js');
// biome-ignore format: компактно (лимит строк модуля)
const { ADVICE_MAX_CHARS, allowedNumbers, extractNumbers, qualitativeAdviceViolation, normalizeDigits, WORD_NUM, adviceRuleText, parseGoalToken } = require('./advice-core230.js');
const { advicePrompt, advicePromptText } = require('./advice-guard-core230.js');
// Числа словами («пять тысяч урона») валидатор цифрами не видит — такая цель/цифра не из фактов, отклоняем.
// biome-ignore format: компактно (лимит строк модуля)
const NUMBER_WORDS = 'ноль|один|одна|одно|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять|одиннадцать|двенадцать|тринадцать|четырнадцать|пятнадцать|шестнадцать|семнадцать|восемнадцать|девятнадцать|двадцать|тридцать|сорок|пятьдесят|шестьдесят|семьдесят|восемьдесят|девяносто|сто|двести|триста|четыреста|пятьсот|шестьсот|семьсот|восемьсот|девятьсот|тысяча|тысячи|тысяч|тысячу|миллион|полторы|полтора';

// Валидация совета шлюза. Не сошлось — совет НЕ показывается, вызывающий берёт localAdvice. scrubText — та же чистка секретов, что в самопроверке (Diagnostics.scrubText через main). KG01/KG02/KG07: NFKC (％→%, Ⅻ→XII), zero-width/combining/∕ не прячут claim.
// biome-ignore format: компактно (лимит строк модуля)
const GREEK_FOLD = { ο: 'о', α: 'а', ε: 'е', ρ: 'р', τ: 'т', υ: 'у', χ: 'х', κ: 'к', Ο: 'О', Α: 'А', Ε: 'Е', Ρ: 'Р', Τ: 'Т', Χ: 'Х', Κ: 'К', Μ: 'М', Η: 'Н', Β: 'В', Ζ: 'З' };
function normAdviceText(v) {
  // KH04/KH05-230: греческие гомоглифы складываем, Cf/bidi вырезаем.
  // biome-ignore format: компактно (лимит строк модуля)
  return String(v == null ? '' : v).normalize('NFKC').replace(/[οαερτυχκΟΑΕΡΤΧΚΜΗΒΖ]/g, (ch) => GREEK_FOLD[ch] || ch).replace(/\p{Cf}/gu, '').replace(/\p{Cc}/gu, ' ').replace(/\p{M}/gu, '').replace(/[\u2215\u2044]/g, '/').replace(/\s+/g, ' ').trim(); // П28LM28-LS06: control/bidi в принятый текст не возвращаются
}
// П23CG-HC01: английский совет — латиница язык, не танк; выдуманный танк ловят knownTankNames и имя собственное в середине предложения.
function latinProperName(text, ownLower) {
  const ownParts = ownLower ? ownLower.split(/[\s-]+/) : [];
  for (const m of text.matchAll(/[A-Za-z][A-Za-z0-9-]*/g)) {
    const w = m[0];
    const before = text.slice(0, m.index).trimEnd();
    const sentStart = !before || /[.!?…:]$/.test(before);
    const wl = w.toLowerCase();
    // biome-ignore format: компактно (лимит строк модуля)
    if (!sentStart && /^[A-Z][a-z]+$/.test(w) && wl !== 'blitz' && !(ownLower && (wl === ownLower || ownParts.includes(wl)))) return w;
  }
  return null;
}
function validateAdvice(rawText, facts, scrubText) {
  // KH28-230/ZLR06: кап длины до NFKC/normalizeDigits для любого
  // входа и возврата scrub — объект с toString кап не обходит.
  let text;
  try {
    const rawStrZLR = String(rawText || ''); // JJ17: бросающий toString — ok:false
    if (rawStrZLR.length > 5000) return { ok: false, reason: 'too-long' };
    text = normAdviceText(rawStrZLR);
  } catch {
    return { ok: false, reason: 'invalid-text' };
  }
  if (typeof scrubText === 'function') {
    try {
      const scrubbedZLR = scrubText(text);
      const scrubStrZLR = String(scrubbedZLR == null ? '' : scrubbedZLR);
      if (scrubStrZLR.length > 5000) return { ok: false, reason: 'too-long' }; /* ZLR06 */
      text = normAdviceText(scrubStrZLR);
    } catch {
      // Чистка секретов упала — совет не показываем вовсе, а не пропускаем непроверенный текст и не роняем вызывающего.
      return { ok: false, reason: 'scrub-failed' };
    }
  }
  text = normalizeDigits(text); const groupedTextZLR = text; text = text.replace(/(?<![\d.,])(\d{1,3}(?:[ \u00a0\u2007\u2009\u202f]\d{3})+)(?!\d)/g, (m) => m.replace(/[ \u00a0\u2007\u2009\u202f]/g, '')); /* ПDH0129D17-ZLR09 проверки видят группировку тысяч одним токеном, пользователю возвращается исходная запись */
  if (/(?![0-9])\p{Nd}/u.test(text) || /\p{No}/u.test(text))
    return { ok: false, reason: 'invented-number-format' };
  if (!text) return { ok: false, reason: 'empty' };
  if (text.length > ADVICE_MAX_CHARS) return { ok: false, reason: 'too-long' };
  // П28LM28-LS01/LS05: дельта винрейта только с «%» (требование
  // владельца), форма «п.п.» запрещена; NaN/Infinity — не числа совета.
  // biome-ignore format: компактно (лимит строк модуля)
  if (/(?<![а-яёa-z])п\.\s*п\.|процентн[а-яё]*\s+пункт[а-яё]*|percentage\s+points?/i.test(text)) return { ok: false, reason: 'delta-pp-forbidden' };
  // biome-ignore format: компактно (лимит строк модуля)
  if (/(?<![A-Za-zА-Яа-яЁё])(?:nan|infinity|inf)(?![A-Za-z])|∞/i.test(text)) return { ok: false, reason: 'nan-number' };
  // biome-ignore format: П25CK длинная регулярка фильтра
  if (/(?:[<>*#`_\u2217\u2042\u204e\u2055\u2605\u2606\u2726-\u273f\u2749-\u274b\u22c6\u2b50-\u2b5f\u066d\uff0a]|~~|~|==+|\p{Extended_Pictographic}|•|(?:^|[.!?]\s)>\s|(?:^|[.!?]\s)[-+]\s|(?:^|[.!?]\s)\d+[.)]\s|\[[^\]]+\])/u.test(text)) return { ok: false, reason: 'markdown' }; /* DH1126D16-ZBS01 угловые скобки — разметка */ /* П28NS28DH-NS05 эмодзи-звезда/~/== — та же разметка */ // П25CR-QD02+П26DT-SW03 класс звёздочек целиком: ★☆✦✵⋆❋⭐, без поименных дыр; П27FH-VZ02 ~~, маркер списка, цитата и скобочная ссылка — тот же класс форматирования
  // biome-ignore format: П25CK длинная регулярка фильтра
  if (/(?:судить\s+(?:ещё\s+|еще\s+|пока\s+)?рано|ещё\s+рано\s+(?:судить|говорить|делать\s+вывод[а-яё]*)|еще\s+рано\s+(?:судить|говорить|делать\s+вывод[а-яё]*)|не\s+хватает\s+(?:статистики|данных|информации)|статистики\s+(?:пока\s+)?не\s+хватает|ще\s+рано\s+судити|не\s+вистачає\s+(?:статистики|даних)|not\s+enough\s+(?:stats|statistics)|too\s+early\s+to\s+(?:tell|say|judge)|рано\s+(?:делать\s+)?вывод[а-яё]*|вывод[а-яё]*\s+делать\s+рано|итог[а-яё]*\s+подводить\s+рано|подводить\s+итог[а-яё]*\s+рано|рано\s+подводить\s+итог[а-яё]*|виснов[а-яёіїєґ]*\s+(?:ще\s+)?немає|вывод[а-яё]* пока\s+(?:нет|нельзя|рано)|вывод(?:ов|а|ы)?\s+(?:пока\s+)?(?:нет|нельзя|рано)|вывод[а-яё]*\s+(?:делать|сделать)\s+(?:пока\s+)?(?:нельзя|рано)|сделать\s+вывод[а-яё]*\s+(?:пока\s+)?нельзя|нельзя сделать (?:никаких )?вывод[а-яё]*|без выводов|нет выводов|никаких выводов|данных[^.!?]{0,24}?(?:маловато|недостаточно|не хватает)[^.!?]{0,24}?вывод[а-яё]*|(?:маловато|недостаточно|не хватает)[^.!?]{0,16}?вывод[а-яё]*|данных для выводов (?:нет|недостаточно|не хватает)|виснов[а-яёіїєґ]*\s+(?:ще\s+)?(?:немає|не можна|рано)|без висновків|висновків зробити не можна|no conclusions?|conclusions?\s+(?:cannot|can't|not yet|too early)|cannot draw (?:any )?conclusions?|can'?t conclude|too early to (?:draw\s+)?conclusions?|too early to conclude|too early for conclusions?|заключен[а-яё]*\s+(?:пока\s+)?(?:нет|нельзя|рано)|нет\s+заключен[а-яё]*|без\s+заключен[а-яё]*|никаких\s+заключен[а-яё]*|итог[а-яё]*\s+(?:пока\s+)?(?:нет|нельзя|рано)|данных\s+(?:пока\s+)?(?:мало|маловато|недостаточно|не\s+хватает)|мало\s+данных|недостаточно\s+данных|не\s+хватает\s+данных|даних\s+(?:мало|недостатньо|не\s+вистачає)|висновк[а-яёіїєґ]*\s+(?:поки\s+)?(?:немає|не\s+можна|рано)|not\s+enough\s+data|insufficient\s+data|data\s+is\s+(?:too\s+)?(?:little|insufficient|not\s+enough)|(?:пока\s+)?рано\s+судить|судить\s+(?:пока\s+)?рано|too\s+early\s+to\s+judge|(?:пока\s+)?рано\s+(?:что-то\s+)?говорить|говорить\s+(?:пока\s+)?рано|сказать\s+(?:пока\s+)?нечего|нечего\s+сказать|(?:информации|статистики)\s+(?:пока\s+)?(?:мало|маловато|недостаточно|не\s+хватает)|выборк[а-яё]*\s+слишком\s+(?:мала|маленькая)[^.!?]{0,24}?вывод[а-яё]*|ничего\s+(?:определ[её]нного\s+)?сказать\s+нельзя|вывод[а-яё]*\s+не\s+дела[а-яё]*)/i.test(text)) /* П26EF-UL06 */ return { ok: false, reason: 'no-conclusions-filler' }; // П25CR-QD01 + П25CT-QJ07 синонимы заключения/итога/нехватки данных тем же классом
  // П25CR-QD04: обрывок на служебном слове/знаке — не завершённый совет.
  // biome-ignore format: компактно (лимит строк модуля)
  if (/[,;:—-]$/.test(text) || /(?:^|\s)(?:потому что|потому|и|а|но|или|что|чтобы|если|когда|просто|нужно|надо|стоит|следует|в|на|с|к|по|для|без|до|от|у|о|об|за|из|при|and|or|but|because|so|to|the|a|an|with|for|just|simply)$/i.test(text)) return { ok: false, reason: 'truncated' };
  if (/https?:\/\/|www\.|(?<![a-zа-яё0-9-])[a-zа-яё0-9-]+\.(?:com|net|org|ru|рф|бел|example|io|dev|gg|xyz|site|online|info|biz|me|tv|app|page|link|click|top|club|pro|fun|live|stream|world|today|support|help|cloud|digital|agency|company|network|systems|technology|games|play|win|shop|store|blog|news|life|one|space|website|host|tech|ai|co|uk|de|pl|by|kz|ua|su)(?![a-zа-яё0-9-])|[^\s@]+@[^\s@]+\.[^\s@]+|\bjavascript\s*:|\b(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}\b/i.test(text.replace(/\s*\.\s*/g, '.'))) return { ok: false, reason: 'url' }; /* П28NS28DH-NS06 домен/email/IP как в валидаторе шлюза */
  // Фраг/карта/противник в фактах отсутствуют — любое упоминание выдумка.
  if (
    /(?<![а-яё])фраг(?:а|ов|и|ом|е|у|ами|ам|ах)?(?![а-яё])/i.test(text) ||
    // KH01-230: синонимы фрагов — та же выдумка. DH1426D16-ZEA06 уничтожения/уничтожил троих.
    /(?<![а-яё])(?:убийств[а-яё]*|уничтожен[а-яё]*\s+(?:танк[а-яё]*|машин[а-яё]*)|уничтожил[а-яё]*\s+(?:танк[а-яё]*|машин[а-яё]*)|уничтожени[а-яё]*|уничтожил[а-яё]*\s+(?:\d+|один|одну|двоих|троих|четверых|пятерых|шестерых|семерых)(?![а-яё])|подбил[а-яё]*|подбито|килл[а-яё]*|сн[её]с[а-яё]*\s+(?:\d+\s+|один\s+|два\s+|две\s+|три\s+|четыре\s+|пять\s+)?(?:танк[а-яё]*|машин[а-яё]*)|(?:забрал[а-яё]*|взял[а-яё]*|оформил[а-яё]*|сделал[а-яё]*)\s+(?:\d+\s+|один\s+|два\s+|две\s+|три\s+|четыре\s+|пять\s+)?(?:танк[а-яё]*|машин[а-яё]*)|хет-?трик[а-яё]*|hat-?trick|triple\s+kill|took\s+out\s+(?:\d+\s+)?tanks?|убил[а-яё]*|добил[а-яё]*|зніс[а-яёіїєґ]*\s+танк[а-яёіїєґ]*|killed|destroyed\s+(?:a\s+|the\s+)?tank)(?![а-яё])/i /* П28NS28DH-NS07 синонимы фрагов */.test(
      text,
    )
  )
    return { ok: false, reason: 'invented-frags' }; // IK15-230
  if (/(?<![а-яё])(?:миникарт[а-яё]*|мінікарт[а-яёіїєґ]*|карт(?:а|ы|е|у|ой|ах|ам|ами|ою)?|minimap)(?![а-яё])/i.test(text)) /* П28NS28DH-NS07 миникарта */
    return { ok: false, reason: 'invented-map' }; // IK14-230
  if (/(?<![а-яё])(?:противник|вражеск|враг|соперник|оппонент|красн(?:ые|ых|ым|ыми|ая|ой|ую|ое|ого|ому|ом)|червон(?:і|их|им|а|ої|у|е)|enemy|enemies|opponents?|red\s+team)[а-яё]*/i.test(text)) /* П28NS28DH-NS07 красные — противник; DH1426D16-ZEA07 красная команда */
    return { ok: false, reason: 'invented-enemy' };
  // П25DA-RF01..03 + П25DE-RL04: нет рейтинга/ассиста/блока/хитлога/опыта/места/выживания; в фактах нет
  // лиги, WN8, ресурсов, премиума, клана, места/топа, перцентиля,
  // медалей и знака мастерства — любое упоминание выдумано (DH1426D16-ZEA03 голые мастер/классность, DH1426D16-ZEA08 голый топ-N/сотня лучших/ты первый), цифра
  // чужого факта (урон) ярлык не легализует.
  if (
    /(?<![а-яё])(?:рейтинг|лиг[а-яё]*|серебр(?!ян)|золот(?!ая|ой|ую|ые)|кредит[а-яё]*|премиум[а-яё]*|перцентил[а-яё]*|клан[а-яё]*|медал[а-яё]*|знак[а-яё]*\s+«?мастер|мастерства|мастер(?!ск)[а-яё]*|классност[а-яё]*|(?<![a-z])master(?![a-z])|место\s+(?:на\s+сервере|в\s+лиге)|топ[-\s]?\d+|сотн[а-яё]*\s+лучш[а-яё]*|(?:ты|вы)\s+(?:перв[а-яё]*|лучш[а-яё]*|номер\s+один)(?![а-яё])|бронз[а-яё]*|алмаз[а-яё]*|платин[а-яё]*|дивизион[а-яё]*|ранг[а-яё]*|(?<![а-яё])эло(?![а-яё])|\belo\b|индекс[а-яё]*\s+эффективности|скилл[а-яё]*|\bskill\b|division|позици[а-яё]*\s+\d+|место\s+в\s+таблице|\d+\s*-(?:й|я|е)\s+на\s+сервере|средн[а-яё]*\s+по\s+серверу|серверн[а-яё]*\s+средн[а-яё]*|средн[а-яё]*\s+игрок[а-яё]*|перв[а-яё]*\s+по\s+(?:урону|винрейту|боям)|лучш[а-яё]*\s+по\s+(?:урону|винрейту)|rating|league|silver|gold|credits?|premium|percentile|clan|medals?|mastery|wn8|ассист[а-яё]*|заблокир[а-яё]*|блокир[а-яё]*\s+урон[а-яё]*|отбил[а-яё]*\s+брон[а-яё]*|отбивал[а-яё]*\s+брон[а-яё]*|рикошет[а-яё]*|танковани[а-яё]*|перезарядк[а-яё]*|(?<![а-яё])обзор[а-яё]*|(?<![а-яё])дпм(?![а-яё])|маскировк[а-яё]*|прочност[а-яё]*|(?<![а-яё])спот[а-яё]*|сведени[а-яё]*\s+оруди[а-яё]*|reload[a-z]*|camouflage|view\s+range|hit\s+points|(?<![a-z])dpm(?![a-z])|ricochet|bounced\s+off|выстрел[а-яё]*|пробит[а-яё]*|попадан[а-яё]*|засвет[а-яё]*|опыт(?:а|у|ом|е)?(?![а-яё])|досвід[а-яё]*|занял[а-яё]*\s+(?:\d+\s+)?место|\d+\s*(?:-е\s+)?место|первое\s+место|место\s+(?:первое|второе|третье|последнее)|блок[а-яё]*\s+брон[а-яё]*|захват[а-яё]*|ты\s+(?:выжил[а-яё]*|погиб[а-яё]*|умер[а-яё]*)|(?<![а-яё])(?:выжил|выжила|погиб|погибла|умер|умерла)(?![а-яё])|assist[а-яёa-z]*|blocked|blocking|shots?|penetrat[a-z]*|hits?|spotting|experience|\bxp\b|finished\s+\d+|place\s*[:#]?\s*\d+|survived|died)/i.test(text.replace(/(?:после|перед|до)\s+выстрел[а-яё]*|(?:after|before)\s+(?:the\s+)?shots?/gi, ' ') /* DH2326D16-ZKL01 общая тактика после выстрела — не факт о выстрелах */)
  )
    return { ok: false, reason: 'invented-entity' };
  // П29PW02/PW04/PW05: оборудование/экипаж/камуфляж, взвод и порядок
  // гибели/стиль — в фактах короткого совета отсутствуют.
  if (
    /(?<![а-яё])(?:оборуд[а-яё]*|досылател[а-яё]*|вентиляц[а-яё]*|экипаж[а-яё]*|перк[а-яё]*|камуфляж[а-яё]*|взвод[а-яё]*|напарник[а-яё]*|equipment|crew\s+perk|camouflage|platoon)/i.test(
      text,
    ) ||
    /(?:умира[а-яё]*|погиба[а-яё]*|умер[а-яё]*|погиб[а-яё]*)\s+(?:перв[а-яё]*|последн[а-яё]*)|игра[а-яё]*\s+(?:слишком\s+)?(?:агрессивно|пассивно)|(?:агрессивн[а-яё]*|пассивн[а-яё]*)\s+(?:игр[а-яё]*|стил[а-яё]*)/i.test(
      text,
    )
  )
    return { ok: false, reason: 'invented-entity' };
  // П29RB29-RB02..RB04: место/топ/сравнение со средним, награды/квест/пропуск, снаряды/расходники/пинг/соперник — фактов нет, цифра рядом не легализует.
  if (/(?:лучш[а-яё]*|худш[а-яё]*|перв[а-яё]*|последн[а-яё]*)\s+в\s+команде|мест[а-яё]*\s+в\s+команде|больше\s+всех\s+(?:урона\s+)?в\s+команде|игрок[а-яё]*\s+в\s+среднем\s+(?:нанос[а-яё]*|дела[а-яё]*|игра[а-яё]*)|средн[а-яё]*\s+игрок[а-яё]*\s+(?:нанос[а-яё]*|дела[а-яё]*)|в\s+среднем\s+по\s+(?:игрокам|серверу)|average\s+player|players\s+(?:on\s+)?average|в\s+топе(?:\s+(?:сервера|команды|игроков|по\s+[а-яё]+))?|топ\s+(?:сервера|команды|игроков)|топ\s+по\s+(?:урону|винрейту|боям|фрагам)|уровень\s+(?:профессионал[а-яё]*|мастер[а-яё]*|эксперт[а-яё]*|профи(?![а-яё]))|(?:выше|ниже)\s+(?:серверн[а-яё]*|средн[а-яё]*)|средн[а-яё]*\s+по\s+(?:танку|серверу)|точност[а-яё]*\s+(?:выше|ниже)|класс[а-яё]*\s+мастера|знак[а-яё]*\s+классности|достижени[а-яё]*|квест[а-яё]*|боев[а-яё]*\s+пропуск[а-яё]*|наград[а-яё]*|снаряд[а-яё]*|адреналин[а-яё]*|ремкомплект[а-яё]*|аптечк[а-яё]*|огнетушител[а-яё]*|расходник[а-яё]*|пинг[а-яё]*|сервер[а-яё]*\s+(?:лагал|лаг|упал|подвёл|подвел)|(?<![а-яё])лаг[а-яё]*|против\s+(?:топов[а-яё]*\s+)?игрок[а-яё]*|топов[а-яё]*\s+игрок[а-яё]*/i.test(text)) return { ok: false, reason: 'invented-entity' };
  if (
    /(?:так\s+держать|(?<![а-яё])молодец(?![а-яё])|продолжай(?:те)?\s+(?:и\s+)?старайся|продолжай(?:те)?(?=\s*[.!]|$)|старайся(?=\s*[.!]|$)|(?<![а-яё])удачи(?=\s*[.!]|$)|well\s+done|keep\s+it\s+up|good\s+luck(?![a-z]))|продолжай(?:те)?\s+в\s+том\s+же\s+духе|всё\s+получится|все\s+получится|не\s+сдавай(?:ся|тесь)|тренируй(?:ся|тесь)|играй лучше|старайся лучше|просто старайся|игра(й|йте|ть) (аккуратнее|осторожнее|аккуратно)|стара(йся|йтесь|ться) (выживать|выжить)|будь(те)? (?:аккуратнее|осторожнее|осторожней|аккуратней|внимательнее)|будь обережніш[а-яёіїєґ]*|грай обережніше|be (?:more )?careful|play (?:more )?carefully|play safer|try to survive/i.test(
      text,
    )
  )
    // DH1639-KT04
    return { ok: false, reason: 'generic-filler' };
  if (!/\d/.test(text)) return { ok: false, reason: 'no-numbers' };
  // П29RB29-RB05: чужие единицы (дистанция/броня/скорость/время) под разрешённым числом — ТТХ в фактах нет.
  if (/\d+(?:[.,]\d+)?\s*(?:метров|метра|метр|мм|км\/ч|км|секунд[а-яё]*|секунды|секунду|м)(?![а-яёa-z])/i.test(text)) return { ok: false, reason: 'invented-unit' };
  // IK16-230: «5к» — сокращение 5000, а не разрешённое малое 5.
  if (/\d+(?:[.,]\d+)?\s*[кk](?![а-яёa-z])/i.test(text))
    return { ok: false, reason: 'invented-number-format' };
  // KG07: «3 тыс» — сокращение 3000, не малое целое 3.
  if (/\d+(?:[.,]\d+)?\s*тыс(?:\.|(?![а-яё]))/i.test(text))
    return { ok: false, reason: 'invented-number-format' };
  // FU22: дробь «1/2» — выдуманное отношение, не два малых целых.
  if (/\d+\s*\/\s*\d+/.test(text)) return { ok: false, reason: 'invented-fraction' };
  const f = coherentFacts(pick(facts, FACT_KEYS));
  // П28LM28-LS02: знаковая дельта винрейта («дельта +5%» при 60 против
  // 55) — производный факт, не прогноз; честной считается только
  // дельта двух винрейтов фактов в дельта-контексте, остальные
  // знаковые проценты — прежний прогноз-отказ.
  // biome-ignore format: компактно (лимит строк модуля)
  const signedDeltaBad = [...text.matchAll(/([+-])\s*(\d+(?:[.,]\d+)?)\s*%/g)].some((m) => { const v = (m[1] === '-' ? -1 : 1) * parseFloat(m[2].replace(',', '.')); const vals = [f.sessionWinrate, f.careerWinrate, f.tankWinrate].filter((x) => typeof x === 'number' && Number.isFinite(x)); const before = text.slice(Math.max(0, m.index - 48), m.index).toLowerCase(); const near = (d) => Math.abs(Math.round(d * 100) / 100 - v) < 0.005 || Math.abs(Math.round(d * 10) / 10 - v) < 0.005 || Math.abs(Math.round(d) - v) < 0.005; return !(/дельт|разниц|выше|ниже|винрейт|delta|difference|higher|lower/.test(before) && vals.some((a) => vals.some((b) => a !== b && near(a - b)))); });
  // Прогноз-дельта («винрейт вырастет на 10% за бой», «+0,02%») в фактах отсутствует — выдумка, даже если число малое и «разрешено».
  if (
    /(выраст|вырос|увелич|увеличил|подним|поднял|прибав|добав|упад|упал|сниз|снизил|просяд|просел)[а-яё]*\s+(?:на\s+)?[+-]?\d/i.test(text) ||
    signedDeltaBad ||
    /(?:следующ[а-яё]*\s+бой|в\s+следующ[а-яё]*\s+бою)[^.!?]{0,30}(?:точно|гарантированно|обязательно|выиграешь|выиграет|победишь|проиграешь|проиграет)/i.test(
      text,
    ) ||
    /(?:точно|гарантированно|обязательно|непременно|почти\s+наверняка|наверняка|скорее\s+всего)\s+(?:\S+\s+){0,2}?(?:выиграешь|выиграет|победишь|проиграешь|проиграет)/i.test(
      text,
    ) ||
    /(?:винрейт|процент\s+побед)[^.!?]{0,30}(?:дойд[её]т|станет|будет|вырастет|подраст[её]т|поднимется|упад[её]т|снизится|просядет)/i.test(
      text,
    ) ||
    /(?:дойд[её]т|станет|будет)\s+(?:до\s+)?\d+(?:[.,]\d+)?\s*%/i.test(text)
  )
    return { ok: false, reason: 'invented-forecast' };
  if (
    /(?:в\s+следующ[а-яё]*\s+(?:бою|матче|игре)[^.!?]{0,32}?(?:побед[а-яё]*|поражен[а-яё]*|выигра[а-яё]*|проигра[а-яё]*)|следующ[а-яё]*\s+(?:бой|матч)\s+(?:будет\s+)?(?:побед[а-яё]*|выигран[а-яё]*)|(?:побед[а-яё]*|поражен[а-яё]*)[^.!?]{0,32}?(?:обеспечен[а-яё]*|гарантирован[а-яё]*|неизбежн[а-яё]*)|шанс[а-яё]*\s+на\s+(?:побед[а-яё]*|выигрыш[а-яё]*)|будет\s+(?:победа|поражение)(?![а-яё]))/i.test(text) ||
    /гарантир[а-яё]*/i.test(text) ||
    /(?<![а-яё])(?:шанс[а-яё]*|вероятност[а-яё]*)\s+(?:победы|выигрыша|успеха)|(?:прогноз[а-яё]*|ожидаем[а-яё]*|прогнозируем[а-яё]*)\s+(?:винрейт[а-яё]*|процент[а-яё]*\s+побед|побед[а-яё]*)/i.test(text) ||
    /победа\s+(?:обеспечен[а-яё]*|неизбежн[а-яё]*|точно)/i.test(text)
  )
    return { ok: false, reason: 'invented-forecast' };
  // Малые целые — рекомендация («пауза 5 минут»), не факт о серии/боях: claim о поражениях/победах/матчах сверяется с фактами (DM26/JJ07-09).
  const claimFact = (word, streakClaim, n, ctx) => {
    if (/^(поражен|проигрыш|слив|луз|неудач|пораз|loss|defeat)/.test(word))
      return streakClaim
        ? countNum(f.lossStreak)
        : countNum(f.sessionLosses) != null
          ? countNum(f.sessionLosses)
          : countNum(f.lossStreak);
    if (/^(побед|выигрыш|перемог|win)/.test(word))
      return streakClaim ? countNum(f.winStreak) : countNum(f.sessionWins);
    if (/^ничь/.test(word)) return countNum(f.sessionDraws); // П25CB-OJ07
    // П25CB-OJ06: ярлык объёма сужает бои до своего счётчика в обе стороны.
    if (ctx && /сесси/.test(ctx) && /танк/.test(ctx)) return countNum(f.tankSessionBattles) != null ? countNum(f.tankSessionBattles) : countNum(f.sessionBattles); // ZN08 бои танка в сессии — свой факт
    if (ctx && /сесси/.test(ctx)) return countNum(f.sessionBattles);
    if (ctx && /карьер/.test(ctx)) return countNum(f.careerBattles);
    if (ctx && /танк/.test(ctx)) return countNum(f.tankBattles);
    if (streakClaim) return null;
    const b = countNum(f.sessionBattles);
    return b != null && (n === countNum(f.tankBattles) || n === countNum(f.careerBattles)) ? n : b; // DH1639-KT02
  };
  // biome-ignore format: компактно (лимит строк модуля)
  const isRecommendation = (idx, streakClaim) => /(?:следующ[а-яё]*|наступн[а-яіїєґ]*|next)\s+$/.test(text.slice(Math.max(0, idx - 16), idx).toLowerCase()) && !streakClaim;
  // П25CB-OJ06: контекст ярлыка объёма вокруг claim.
  // biome-ignore format: компактно (лимит строк модуля)
  const claimCtx = (m) => { const inM = /(сесси|карьер|танк)/.exec(m[0].toLowerCase()); if (inM) return inM[1]; const before = text.slice(Math.max(0, m.index - 40), m.index).toLowerCase().split(/[.!?;]/).pop(); if (/^(?:сильный старт|сильная сессия|сессия проседает|победа|поражение|бой завершён)\s+на\s+/.test(before.trim())) return 'сесси'; /* ПDH1246D16-ZCW03 заголовок сессии с танком: цифры после двоеточия — сессия, не claim танка */ const tnAt = f.tankName ? before.lastIndexOf(String(f.tankName).toLowerCase()) : -1; if (before.includes('сесси') && (before.includes('танк') || tnAt !== -1)) return 'сесси-танк'; const bAt = Math.max(before.lastIndexOf('сесси'), before.lastIndexOf('карьер'), before.lastIndexOf('танк'), tnAt); if (bAt !== -1) return bAt === tnAt ? 'танк' : before.startsWith('сесси', bAt) ? 'сесси' : before.startsWith('карьер', bAt) ? 'карьер' : 'танк'; /* П29RB29-RB01 имя танка задаёт объём */ const aM = /^\s+(?:(?:в|за|на)\s+)?(сесси|карьер|танк)/.exec(text.slice(m.index + m[0].length, m.index + m[0].length + 24).toLowerCase()); return aM ? aM[1] : ''; }; // П28MQ28-MQ09 ближайший объём
  const claimRe =
    /(\d+(?:[.,]\d+)?)\s+(?:(подряд|кряду|поспіль|підряд|in a row)\s+)?(?:(?!(?:следующ|последн|ближайш|наступн|останн)[а-яёіїєґ]*\s|next\s|last\s)[а-яёіїєґa-z-]+\s+)?(поражен[а-яё]*|проигрыш[а-яё]*|слив[а-яё]*|луз[а-яё]*|неудач[а-яё]*|побед[а-яё]*|выигрыш[а-яё]*|ничь[а-яё]*|пораз[а-яіїєґ]*|перемог[а-яіїєґ]*|loss(?:es)?|defeats?|wins?|бо[еёя]в?|боя|бо[їі]в|бій|матч[а-яёіїєґ]*|игр[а-яё]*|battles?|games?)(\s+(?:подряд|кряду|поспіль|підряд|in a row))?/gi;
  let cm = claimRe.exec(text);
  while (cm !== null) {
    const n = parseFloat(cm[1].replace(',', '.'));
    const word = cm[3].toLowerCase();
    const streakClaim =
      !!cm[2] ||
      !!cm[4] ||
      /сери[а-яё]*\s+(?:из\s+)?$/i.test(text.slice(Math.max(0, cm.index - 16), cm.index));
    let fact = claimFact(word, streakClaim, n, claimCtx(cm));
    // DH1624-KJ01: «выиграл 6 боёв» — бои под глаголом исхода сверяются со счётчиком побед/поражений, не с боями сессии.
    // biome-ignore format: компактно (лимит строк модуля)
    const verbBefore = /(выиграл[а-яё]*|победил[а-яё]*|проиграл[а-яё]*|уступил[а-яё]*)\s+(?:все\s+|всего\s+)?$/.exec(text.slice(Math.max(0, cm.index - 24), cm.index).toLowerCase());
    // biome-ignore format: компактно (лимит строк модуля)
    if (verbBefore && /^(бо|матч|игр|battle|game)/.test(word)) fact = /проиграл|уступил/.test(verbBefore[1]) ? countNum(f.sessionLosses) : countNum(f.sessionWins);
    const recommendation = isRecommendation(cm.index, streakClaim);
    if (!recommendation && (fact == null || n !== fact))
      return { ok: false, reason: 'invented-claim:' + cm[0] };
    cm = claimRe.exec(text);
  }
  // Reverse claim: «Поражений подряд — 5» / «побед: 6» (not «побед 60%»).
  const revClaimRe =
    /(?<![а-яёa-z])(поражен[а-яё]*|проигрыш[а-яё]*|слив[а-яё]*|луз[а-яё]*|неудач[а-яё]*|побед[а-яё]*|выигрыш[а-яё]*|ничь[а-яё]*|пораз[а-яіїєґ]*|перемог[а-яіїєґ]*|loss(?:es)?|defeats?|wins?|бо[еёя]в|боя|бо[їі]в|бій|матч[а-яёіїєґ]*|игр[а-яё]*|battles?|games?)(\s+(?:подряд|кряду|поспіль|підряд|in a row))?(?:\s+(?:в|за|на|у)\s+(?:сессии|сессию|сесі[їю]|танке|танку|танці)| in (?:the )?session| this session)?\s*(?:[—–:-]\s*)?(?:(?:достигла|достиг|составила|составил|насчитывает|насчитывается|насчитывают|составляет|равна|равен|уже|сейчас|вже|зараї?з|already)\s+)?(\d+(?:[.,]\d+)?)(?!\s*%)/gi; // IK12-230
  let rcm = revClaimRe.exec(text);
  while (rcm !== null) {
    const n = parseFloat(rcm[3].replace(',', '.'));
    // DH1639-KT03: «Серия побед 6» — серия, не счётчик побед.
    const revStreak =
      !!rcm[2] ||
      /сери[а-яё]*\s+(?:из\s+)?$/i.test(text.slice(Math.max(0, rcm.index - 16), rcm.index));
    // П28JV-KG13: «Defeat: 5 battles» — число боёв после исхода, не поражений.
    // biome-ignore format: компактно (лимит строк модуля)
    const battleTail = /[:—-]/.test(rcm[0]) && /^\s+(?:battles?|games?|бо[їі]в|бої|бій|бо[еёя]в|боя|бой|бои|матч[а-яёіїєґ]*)/i.test(text.slice(rcm.index + rcm[0].length, rcm.index + rcm[0].length + 16));
    const fact = battleTail
      ? countNum(f.sessionBattles)
      : claimFact(rcm[1].toLowerCase(), revStreak, n, claimCtx(rcm));
    if (!isRecommendation(rcm.index, revStreak) && (fact == null || n !== fact))
      return { ok: false, reason: 'invented-claim:' + rcm[0] };
    rcm = revClaimRe.exec(text);
  }
  // Word-number claim: «Пять поражений подряд», «поражений подряд — пять».
  const wordAlt = Object.keys(WORD_NUM)
    .sort((a, b) => b.length - a.length)
    .join('|');
  const wordClaimRe = new RegExp(
    '(?<![а-яё])(' +
      wordAlt +
      ')(?:\\s+(' +
      wordAlt +
      '))?\\s+' +
      '(?:[а-яё-]+\\s+)?(поражен[а-яё]*|проигрыш[а-яё]*|слив[а-яё]*|луз[а-яё]*|неудач[а-яё]*|побед[а-яё]*|выигрыш[а-яё]*|ничь[а-яё]*|бо[еёя]в?|боя|матч[а-яё]*|игр[а-яё]*)(\\s+(?:подряд|кряду))?',
    'gi',
  );
  let wcm = wordClaimRe.exec(text);
  while (wcm !== null) {
    const n = WORD_NUM[wcm[1].toLowerCase()] + (wcm[2] ? WORD_NUM[wcm[2].toLowerCase()] : 0);
    const wordStreak =
      !!wcm[4] ||
      /сери[а-яё]*\s+(?:из\s+)?$/i.test(text.slice(Math.max(0, wcm.index - 16), wcm.index));
    const fact = claimFact(wcm[3].toLowerCase(), wordStreak, n, claimCtx(wcm));
    if (!isRecommendation(wcm.index, wordStreak) && (fact == null || n !== fact))
      return { ok: false, reason: 'invented-claim:' + wcm[0] };
    wcm = wordClaimRe.exec(text);
  }
  const revWordRe = new RegExp(
    '(?<![а-яё])(поражен[а-яё]*|проигрыш[а-яё]*|слив[а-яё]*|луз[а-яё]*|неудач[а-яё]*|побед[а-яё]*|выигрыш[а-яё]*|ничь[а-яё]*|бо[еёя]в|боя|матч[а-яё]*|игр[а-яё]*)(\\s+(?:подряд|кряду))?(?:\\s+(?:в|за|на|у)\\s+(?:сессии|сессию|сесі[їю]|танке|танку|танці))?\\s*(?:[—–:-]\\s*)?(?:(?:уже|сейчас)\\s+)?(' +
      wordAlt +
      ')(?![а-яё])',
    'gi',
  );
  let rwm = revWordRe.exec(text);
  while (rwm !== null) {
    const n = WORD_NUM[rwm[3].toLowerCase()];
    const fact = claimFact(rwm[1].toLowerCase(), !!rwm[2], n, claimCtx(rwm));
    if (fact == null || n !== fact) return { ok: false, reason: 'invented-claim:' + rwm[0] };
    rwm = revWordRe.exec(text);
  }
  const fracZFP = (() => { const wn = { ...WORD_NUM, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, 'один': 1, 'два': 2, 'три': 3, 'чотири': 4, "п'ять": 5, 'п’ять': 5, 'шість': 6, 'сім': 7, 'вісім': 8, "дев'ять": 9, 'дев’ять': 9, 'десять': 10, 'одинадцять': 11, 'дванадцять': 12, 'двох': 2, 'трьох': 3, 'чотирьох': 4, "п'яти": 5, 'п’яти': 5, 'шести': 6, 'семи': 7, 'восьми': 8, "дев'яти": 9, 'дев’яти': 9, 'десяти': 10, 'девʼяти': 9, 'девʼять': 9, 'пʼять': 5, 'пʼяти': 5 }; const alt = Object.keys(wn).sort((a, b) => b.length - a.length).join('|'); const tok = '(\\d+|' + alt + ')'; const val = (s) => /^\d+$/.test(s) ? Number(s) : wn[s.toLowerCase()]; const res = [new RegExp('(?<![а-яёіїєґa-z0-9])' + tok + '\\s+(побед[а-яё]*|поражен[а-яё]*|перемог[а-яіїєґ]*|пораз[а-яіїєґ]*|wins?|loss(?:es)?)\\s+(?:из|з|out\\s+of|of)\\s+' + tok + '(?![а-яёіїєґa-z0-9])', 'gi'), new RegExp('(?<![а-яёіїєґa-z])(побед[а-яё]*|поражен[а-яё]*|перемог[а-яіїєґ]*|пораз[а-яіїєґ]*|wins?|loss(?:es)?)\\s*[:—-]?\\s*' + tok + '\\s+(?:из|з|out\\s+of|of)\\s+' + tok + '(?![а-яёіїєґa-z0-9])', 'gi')]; for (let ri = 0; ri < res.length; ri++) { let fm; for (fm = res[ri].exec(text); fm !== null; fm = res[ri].exec(text)) { const num = val(ri === 0 ? fm[1] : fm[2]); const den = val(fm[3]); const kind = (ri === 0 ? fm[2] : fm[1]).toLowerCase(); const before = text.slice(Math.max(0, fm.index - 48), fm.index).toLowerCase(); if (/последн|останн|last/.test(before) || /танк|tank/.test(before)) continue; const career = /карьер|career/.test(before); const numFact = /^(побед|перемог|win)/.test(kind) ? (career ? null : countNum(f.sessionWins)) : countNum(f.sessionLosses); const denFact = career ? countNum(f.careerBattles) : countNum(f.sessionBattles); if (numFact == null || denFact == null || num !== numFact || den !== denFact) return 'invented-fraction:' + fm[0]; } } return null; })(); if (fracZFP) return { ok: false, reason: fracZFP }; /* DH1709D16-ZFP05 знаменатель дроби словом/цифрой и обратный порядок сверяются с боями */
  // IK13-230: римский числительный claim («X поражений подряд») — не уровень танка: сверяем с тем же фактом, что цифровой claim.
  const romanClaimRe =
    /(?<![A-Za-z])([IVXLCDM]{1,7})\s+(?:[а-яё-]+\s+)?(поражен[а-яё]*|проигрыш[а-яё]*|слив[а-яё]*|луз[а-яё]*|неудач[а-яё]*|побед[а-яё]*|выигрыш[а-яё]*|ничь[а-яё]*|бо[еёя]в?|боя|матч[а-яё]*|игр[а-яё]*)(\s+(?:подряд|кряду))?/gi;
  let rom = romanClaimRe.exec(text);
  while (rom !== null) {
    const vals = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
    let n = 0;
    const digits = rom[1].toUpperCase();
    for (let i = 0; i < digits.length; i++)
      n += vals[digits[i]] < (vals[digits[i + 1]] || 0) ? -vals[digits[i]] : vals[digits[i]];
    const fact = claimFact(rom[2].toLowerCase(), !!rom[3], n, claimCtx(rom));
    if (fact == null || n !== fact) return { ok: false, reason: 'invented-claim:' + rom[0] };
    rom = romanClaimRe.exec(text);
  }
  // biome-ignore format: компактно (лимит строк модуля); П23CG-HC03 исход/рекорд по фактам
  const outcomeViolation = lastOutcomeRecordViolation(text, f.lastWin, dmgNum(f.sessionRecordDamage), dmgNum(f.prevSessionRecordDamage), dmgNum(f.lastDamage), f.event);
  if (outcomeViolation) return { ok: false, reason: outcomeViolation };
  // DH1624-KJ01..05: глагольные формы, отрицания, бои/уровень танка, направление сравнения и урон последнего боя — по своим фактам.
  // biome-ignore format: компактно (лимит строк модуля)
  const kjBad = (() => { const low = text.toLowerCase(); const numEq = (v, fact) => fact != null && Math.abs(v - fact) < 0.005;
    const verbRe = /(выиграл[а-яё]*|победил[а-яё]*|проиграл[а-яё]*|уступил[а-яё]*|сыграл[а-яё]*\s+вничью|won|lost)\s+(?:все\s+|всего\s+)?(\d+)/gi; let vm;
    for (vm = verbRe.exec(low); vm !== null; vm = verbRe.exec(low)) { const fact = /проиграл|уступил|lost/.test(vm[1]) ? countNum(f.sessionLosses) : /вничью/.test(vm[1]) ? countNum(f.sessionDraws) : countNum(f.sessionWins); if (!numEq(+vm[2], fact)) return 'invented-verb-claim:' + vm[0]; }
    for (const [re, fact] of [[/ничьих\s+не\s+было|без\s+ничьих|ни\s+одной\s+ничьей/, countNum(f.sessionDraws)], [/побед\s+не\s+было|без\s+побед|ни\s+одной\s+победы/, countNum(f.sessionWins)], [/поражений\s+не\s+было|без\s+поражений|ни\s+одного\s+поражения/, countNum(f.sessionLosses)]]) if (fact != null && fact > 0 && re.test(low)) return 'invented-negation';
    const tb = /(?:на\s+танке|бо[еёя]в\s+на\s+танке)\s*[:—-]?\s*(\d+)\s*(?:бо[еёя]в?|матч)/.exec(low) || /(\d+)\s*бо[еёя]в?\s+на\s+танке/.exec(low) || /бо[еёя]в\s+на\s+танке\s*[:—-]?\s*(\d+)/.exec(low) || /на\s+танке\s+бо[еёя]в\s*[:—-]?\s*(\d+)/.exec(low); // П28MQ28-MQ09
    if (tb && !numEq(+tb[1], /сесси/.test(low.slice(0, tb.index + tb[0].length)) ? (countNum(f.tankSessionBattles) != null ? countNum(f.tankSessionBattles) : countNum(f.sessionBattles)) : countNum(f.tankBattles))) return 'invented-tank-battles:' + tb[1]; // ZN08
    const tt = /(?:уровень|уровня|tier)\s*(?:танка\s*)?[:—-]?\s*(\d+)/.exec(low) || /танк[а-яё]*\s+(\d+)\s*(?:уровн[а-яё]*|tier)/.exec(low) || /(\d+)\s*(?:уровень|tier)\s+танка/.exec(low);
    if (tt && !numEq(+tt[1], countNum(f.tankTier))) return 'invented-tank-tier:' + tt[1];
    const dir = /(сесси[яю]|карьер[а-яё]*)\s+(сильнее|слабее|выше|ниже|лучше|хуже)\s+(сесси[а-яё]*|карьер[а-яё]*)([^.!?]{0,60})/.exec(low);
    if (dir && dir[1][0] !== dir[3][0]) { const nums = dir[4].match(/\d+(?:[.,]\d+)?\s*%/g); let a = null, b = null;
      if (nums && nums.length >= 2) { a = parseFloat(nums[0].replace(',', '.')); b = parseFloat(nums[1].replace(',', '.')); }
      else if (f.sessionWinrate != null && f.careerWinrate != null) { a = dir[1][0] === 'с' ? f.sessionWinrate : f.careerWinrate; b = dir[1][0] === 'с' ? f.careerWinrate : f.sessionWinrate; }
      if (a != null && ((/сильнее|выше|лучше/.test(dir[2]) && !(a > b)) || (/слабее|ниже|хуже/.test(dir[2]) && !(a < b)))) return 'invented-direction'; }
    if (directionViolation(low)) return 'invented-direction';
    // П28LM28-LS03: ложное равенство разных чисел — та же арифметика
    // текста, что направление: «60% равен 55%», «2000 равен 1800»,
    // «60% = 55%» и «равен …: 60% против 55%» не проходят; честное
    // равенство равных чисел не трогаем.
    const eqNum = '(\\d{1,3}(?:[ \\u00a0]\\d{3})+|\\d+(?:[.,]\\d+)?)';
    const eqVal = (s) => parseFloat(s.replace(/[ \u00a0]/g, '').replace(',', '.'));
    // biome-ignore format: компактно (лимит строк модуля)
    const eqRes = [new RegExp(eqNum + '\\s*%?\\s+(?:равен|равна|равно|равны|равняется|равнялся|равнялась|равнялось|равнялись|equals?|is\\s+equal\\s+to|was\\s+equal\\s+to|дорівнює|дорівнював|дорівнювала|дорівнювало|дорівнювали|рівн(?:ий|а|е|і))(?![а-яёіїєґa-z])[^.!?\\d]{0,48}?' + eqNum, 'gi'), new RegExp(eqNum + '\\s*%?\\s*=\\s*' + eqNum + '\\s*%?', 'g'), new RegExp('(?:равен|равна|равно|равны|равняется|равнялся|равнялась|равнялось|равнялись|equals?|is\\s+equal\\s+to|was\\s+equal\\s+to|дорівнює|дорівнював|дорівнювала|дорівнювало|дорівнювали|рівн(?:ий|а|е|і))(?![а-яёіїєґa-z])[^.!?\\d]{0,48}?' + eqNum + '\\s*%?\\s+(?:против|vs\\.?|—|–|-)\\s*' + eqNum, 'gi')]; /* DH1126D16-ZBS02 паритет форм равенства exe+web */
    for (const re of eqRes) for (const em2 of low.matchAll(re)) if (Math.abs(eqVal(em2[1]) - eqVal(em2[2])) >= 0.005) return 'invented-direction';
    const ld = /последн[а-яё]*\s+бо[йяею][^.!?]{0,60}?урон[а-яё]*\s*[:—-]?\s*(\d+(?:[.,]\d+)?)/.exec(low) || /урон[а-яё]*\s+(\d+(?:[.,]\d+)?)[^.!?]{0,40}?последн[а-яё]*\s+бо[йяею]/.exec(low);
    if (ld && !numEq(parseFloat(ld[1].replace(',', '.')), dmgNum(f.lastDamage))) return 'invented-last-damage:' + ld[1];
    // П29RB29-RB01: урон/винрейт в предложении с именем танка — факт танка, не сессии/карьеры (цель/последний бой — свои факты).
    const tnLow = f.tankName ? String(f.tankName).toLowerCase() : ''; if (tnLow && low.includes(tnLow)) for (const sent of low.split(/[.!?;]/)) { if (!sent.includes(tnLow)) continue; const headSessionZCW = /^(?:сильный старт|сильная сессия|сессия проседает|победа|поражение|бой завершён)\s+на\s+/.test(sent.trim()); /* ПDH1246D16-ZCW03 заголовок сессии: винрейт/урон после танка сверяются с сессией */ const dm2 = /урон[а-яё]*\s*[:—-]?\s*(\d[\d\s]*)/.exec(sent); if (dm2 && !/сесси|карьер/.test(sent.slice(sent.indexOf(tnLow)))) { const v2 = parseFloat(dm2[1].replace(/\s/g, '')); const okD = [headSessionZCW ? dmgNum(f.sessionAvgDamage) : dmgNum(f.tankAvgDamage), /цель|не ниже|минимум/.test(sent) ? dmgNum(f.targetDamage) : null, /последн/.test(sent) ? dmgNum(f.lastDamage) : null].some((x) => numEq(v2, x)); /* ПDH1246D16-ZCW03 */ if (!okD) return 'invented-tank-damage:' + v2; } const wm2 = /винрейт[а-яё]*\s*[:—-]?\s*(\d+(?:[.,]\d+)?)\s*%/.exec(sent); const wrFactZCW = headSessionZCW ? f.sessionWinrate : f.tankWinrate; if (wm2 && !/сесси|карьер/.test(sent.slice(sent.indexOf(tnLow))) && !numEq(parseFloat(wm2[1].replace(',', '.')), wrFactZCW != null ? Math.round(wrFactZCW) : null) && !numEq(parseFloat(wm2[1].replace(',', '.')), wrFactZCW)) return 'invented-tank-winrate:' + wm2[1]; /* ПDH1246D16-ZCW03 */ }
    return null; })();
  if (kjBad) return { ok: false, reason: kjBad };
  // DH1639-KT02: суммарный урон и бои карьеры сверяются со своими фактами.
  const kt02 = (() => {
    const low = text.toLowerCase();
    const tok = '(\\d{1,3}(?:[,\\s.]\\d{3})+|\\d+(?:[.,]\\d+)?)';
    const tot = new RegExp('суммарн[а-яё]*\\s+урон[а-яё]*(?:\\s+сессии)?\\s*[:—-]?\\s*' + tok).exec(
      low,
    );
    if (
      tot &&
      !(
        f.sessionDamageTotal != null &&
        Math.abs(parseGoalToken(tot[1]) - f.sessionDamageTotal) < 0.5
      )
    )
      return 'invented-session-damage-total:' + tot[1];
    const carB =
      new RegExp('карьер[а-яё]*\\s*[:—-]?\\s*' + tok + '\\s*(?:бо[еёя]в?|матч)').exec(low) ||
      new RegExp('бо[еёя]в\\s+карьер[а-яё]*\\s*[:—-]?\\s*' + tok).exec(low);
    if (
      carB &&
      !(f.careerBattles != null && Math.abs(parseGoalToken(carB[1]) - f.careerBattles) < 0.5)
    )
      return 'invented-career-battles:' + carB[1];
    // П25CB-OJ08: разрыв до карьерного среднего — производный факт из двух средних; чужие поля (винрейт) его не легализуют.
    // biome-ignore format: компактно (лимит строк модуля)
    const gapBelowM = /(?:не хватает|отста[её]т(?:\s+на)?|ниже\s+на)\s*(?:урона\s*)?[:—-]?\s*(\d+(?:[.,]\d+)?)|на\s+(\d+(?:[.,]\d+)?)\s*(?:урона\s+)?ниже\s+(?:карьер|средн)|ниже\s+(?:карьер[а-яё]*|средн[а-яё]*)(?:\s+\d+(?:[.,]\d+)?)?\s+на\s+(\d+(?:[.,]\d+)?)(?!\s*%)/.exec(low); /* DH1126D16-ZBS04 дельта урона, не винрейта с % */ // П30UW02 направление разрыва судится, не только модуль
    const gapAboveM = /(?:выше\s+на|опережа[её]т(?:\s+на)?|превыша[её]т(?:\s+карьер[а-яё]*\s+средн[а-яё]*)?(?:\s+на)?)\s*(?:урона\s*)?[:—-]?\s*(\d+(?:[.,]\d+)?)|на\s+(\d+(?:[.,]\d+)?)\s*(?:урона\s+)?выше\s+(?:карьер|средн)|выше\s+(?:карьер[а-яё]*|средн[а-яё]*)(?:\s+\d+(?:[.,]\d+)?)?\s+на\s+(\d+(?:[.,]\d+)?)(?!\s*%)/.exec(low); /* DH1126D16-ZBS04 дельта урона, не винрейта с % */
    const gapM = gapBelowM || gapAboveM || /(?:разрыв)\s*(?:урона\s*)?[:—-]?\s*(\d+(?:[.,]\d+)?)\s*(?:урона)?/.exec(low);
    if (gapM && /урон|карьер|средн/.test(low)) {
      const gapRaw = gapM[1] || gapM[2] || gapM[3]; /* DH1126D16-ZBS04 */
      const gapSigned = f.sessionAvgDamage != null && f.careerAvgDamage != null ? f.sessionAvgDamage - f.careerAvgDamage : null;
      if (gapSigned == null || Math.abs(parseFloat(gapRaw.replace(',', '.')) - Math.abs(gapSigned)) > 0.5 || (gapBelowM && !(gapSigned < 0)) || (gapAboveM && !(gapSigned > 0))) return 'invented-damage-gap:' + gapRaw;
    }
    return null;
  })();
  if (kt02) return { ok: false, reason: kt02 };
  // П24AZ-LZ01/02/03/10/11/12: качественные утверждения — в advice-core230 (кап байтов модуля).
  const lzBad = qualitativeAdviceViolation(text, f);
  if (lzBad) return { ok: false, reason: lzBad };
  // П27FH-VZ04/VZ05: оценка сессии сверяется с strong/weak фактов, названный класс танка — с tankType; при неизвестном классе названный класс — выдумка.
  // biome-ignore format: компактно (лимит строк модуля)
  const fhLow = text.toLowerCase();
  const fhStrong =
    /(?:сильная|сильный|сильна|сильний|отличная|отличный|прекрасная|мощная)\s+(?:сессия|сесі[яю]|старт)|сессия\s+(?:сильная|отличная)|strong\s+(?:session|start)/.test(
      fhLow,
    );
  const fhWeak =
    /сессия\s+(?:проседа[а-яё]*|просіда[а-яіїєґ]*|слабая)|слабая\s+сессия|weak\s+session|session\s+is\s+dipping/.test(
      fhLow,
    );
  // П28LM28-LS04: нейтральная сессия (strong=false, weak=false) не
  // называется ни сильной, ни слабой; известный false-флаг запрещает
  // свой ярлык, неизвестный флаг ярлык не судит.
  if (
    (fhStrong && (f.weak === true || f.strong === false)) ||
    (fhWeak && (f.strong === true || f.weak === false))
  )
    return { ok: false, reason: 'session-quality-mismatch' };
  // biome-ignore format: компактно (лимит строк модуля)
  const fhClasses = [[/пт[-\s]?сау|противотанков[а-яё]*\s+самоход[а-яё]*|tank\s+destroyer/, 'AT-SPG'], [/(?<!пт[-\s]?)(?<![а-яё])сау(?![а-яё])|артиллери[а-яё]*/, 'SPG'], [/(?:тяж[её]л[а-яё]*|важк[а-яіїєґ]*)\s+танк[а-яё]*|heavy\s+tank/, 'heavyTank'], [/(?:средн(?:ий|его|ему|ем|им|яя|юю)|середн[а-яіїєґ]*)\s+танк[а-яё]*|medium\s+tank/, 'mediumTank'], [/(?:л[её]гк[а-яё]*|легк[а-яіїєґ]*)\s+танк[а-яё]*|light\s+tank/, 'lightTank']].filter(([re]) => re.test(fhLow)).map(([, t]) => t);
  if (fhClasses.some((t) => t !== f.tankType))
    return { ok: false, reason: 'tank-class-mismatch:' + fhClasses.join(',') };
  // Цель цифрами словами рядом с уроном/целью — не из фактов.
  const wordGoalRe = new RegExp(
    '(?:цель|сделай|нанеси|нанести|держи|минимум|не менее|не ниже|набей|набери)[^0-9]{0,20}(?:' +
      NUMBER_WORDS +
      ')(?![а-яё])|(?<![а-яё])(?:' +
      NUMBER_WORDS +
      ')(?![а-яё])[^0-9]{0,20}(?:урона|тысяч)',
    'i',
  );
  if (wordGoalRe.test(text)) return { ok: false, reason: 'word-number-goal' };
  // KG06: число словом вне цели («двадцать минут», «полторы тысячи») — та же выдуманная цифра, если значение не из фактов и не малое целое.
  const wordNumRe = new RegExp('(?<![а-яё])(' + wordAlt + ')(?![а-яё])(\\s+тысяч[а-яё]*)?', 'gi');
  let wnm = wordNumRe.exec(text);
  while (wnm !== null) {
    let v = WORD_NUM[wnm[1].toLowerCase()];
    if (wnm[2] && v < 1000) v *= 1000;
    if (v > 10 && !allowedNumbers(f).has(v)) return { ok: false, reason: 'word-number:' + wnm[0] };
    wnm = wordNumRe.exec(text);
  }
  // Проценты и средний урон — по своим полям/объёмам (advice-facts230).
  const metricViolation = metricFieldViolation(text, f, parseGoalToken, wordAlt);
  if (metricViolation) return { ok: false, reason: metricViolation };
  // Цель ниже темпа сессии — слабый совет («не менее 1538» при темпе 2821) и обходы: отклоняем при сильной сессии и темпе-среднем.
  const pace = dmgNum(f.pace);
  const paceIsAvg =
    f.paceKind === 'sessionAvg' ||
    (f.paceKind == null &&
      f.sessionAvgDamage != null &&
      pace != null &&
      Math.abs(f.sessionAvgDamage - pace) < 0.01);
  // EL01-230: темп последнего боя — тоже темп, слабая цель запрещена.
  if ((pace != null && (f.strong || paceIsAvg || f.paceKind === 'lastBattle')) || f.targetDamage != null) { /* П28NS28DH-NS02 явная цель цифрой — только targetDamage, сумма сессии целью не является */
    const goalToken =
      '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d{1,3}(?:[ \\u00a0.]\\d{3})+(?:,\\d+)?|\\d+(?:[.,]\\d+)?)';
    // Own tank name digits (IS-7) are not a goal; scan without the name.
    const ownForGoal = cleanTankName(f.tankName);
    const goalText = ownForGoal
      ? text.replace(new RegExp(ownForGoal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' ')
      : text;
    const goalRe = new RegExp(
      '(?:goal|target|aim|at least|no less than|at minimum|minimum|keep|deal|score|reach|do|ціль|мета|не нижче|не менше|мінімум|тримайся|тримай|зроби|грай|стріляй|роби|делай|делайте|играй|играйте|стреляй|стреляйте|работай|работайте|доберись|доберитесь|дотяни|дотяните|дойди|дойдите|не менее|не меньше|не ниже|не опускайся|опускайся ниже|опустись|опуститься|опуститесь|сбавь|сбавить|сбавьте|снизь|снизить|уменьши|уменьшить|ровняйся|равняйся|ровняться|равняться|не гонись|гонись|целься|цельтесь|держись|выходи на|выходите на|не падай|минимум|минимально|цель|целевой урон|держи|нанести|нанеси|сделай|сделать|выйти на|хотя бы|нужно|нужен урон|нужен|надо|давай|стремись|план|порог|ниже|ориентируйся|ориентироваться|ориентир|задача|достаточно|довольно|хватит|нормально|норма|сойдёт|сойдет|устроит|метка|планка|потолок|ограничься|ограничиться|максимум|не больше|не выше|набей|набейте|набери|наберите|набрать|набирай)(?![а-яёіїєґa-z])[^0-9%.!?;]{0,64}' + // IK11-230/JJ11-JJ14 + П28JV-KG01/KG02 en/uk/синонимы
        goalToken,
      'gi',
    );
    let gm = goalRe.exec(goalText);
    while (gm !== null) {
      const after = goalText.slice(gm.index + gm[0].length, gm.index + gm[0].length + 14);
      // П28JV-KG03: «паузу на 5 минут» — минуты/бои, не цель по урону.
      // biome-ignore format: компактно (лимит строк модуля)
      if (!/^\s*%/.test(after) && !/^\s*(?:минут[а-яё]*|секунд[а-яё]*|час[а-яё]*|бо[еёя]в|боя|бо[їі]в|бій|матч[а-яё]*|хвилин[а-яёіїєґ]*|minutes?|seconds?|hours?|battles?|games?)(?![а-яёіїєґa-z])/i.test(after)) {
        const goal = parseGoalToken(gm[1]); const explicitGoal = /(?:цель|целевой|goal|target|ціль|мета|минимум|минимально|порог|планка|задача|план|ориентир|метка|потолок|максимум|норма|хватит|достаточно|minimum|мінімум|не\s+ниже|не\s+менее|не\s+меньше|at\s+least|no\s+less|не\s+нижче|не\s+менше)/i.test(gm[0]);
        if (Number.isFinite(goal) && ((pace != null && goal < pace) || (explicitGoal && f.targetDamage != null && goal !== f.targetDamage)))
          return { ok: false, reason: (explicitGoal && f.targetDamage != null && goal !== f.targetDamage ? 'target-not-fact:' : 'target-below-pace:') + goal };
      }
      gm = goalRe.exec(goalText);
    }
    // Обратная формулировка только вплотную: «1538 — цель».
    const reverseRe = new RegExp(
      goalToken +
        '\\s*(?:урона\\s*)?(?:[—–:-]\\s*)?(?:будет\\s+|это\\s+)?(?:вполне\\s+)?(?:[—–:-]\\s*)?(?:цель|минимум|порог|хватит|достаточно|ориентир|нормально|норма|задача|планка|потолок|максимум|сойдёт|сойдет|устроит|goal|target|ціль|мета|мінімум)(?![а-яёіїєґa-z])',
      'gi',
    );
    let rm = reverseRe.exec(goalText);
    while (rm !== null) {
      const goal = parseGoalToken(rm[1]); /* П28NS28DH-NS02 обратная цель — только targetDamage */
      if (Number.isFinite(goal) && ((pace != null && goal < pace) || (f.targetDamage != null && goal !== f.targetDamage)))
        return { ok: false, reason: 'target-below-pace:' + goal };
      rm = reverseRe.exec(goalText);
    }
    // KH03-230: «Цель: винрейт 60%, урон 1538» — процент первым не прячет слабую цель.
    const pctFirstRe = new RegExp(
      '(?:цель|задача|план|goal|target|ціль|мета)[^.!?]{0,40}\\d+(?:[.,]\\d+)?\\s*%[^.!?]{0,40}?(?:урон[а-яё]*\\s*[:—-]?\\s*)' +
        goalToken +
        '(?!\\s*%)',
      'gi',
    );
    let pm2 = pctFirstRe.exec(goalText);
    while (pm2 !== null) {
      const goal = parseGoalToken(pm2[1]); /* П28NS28DH-NS02 */
      if (Number.isFinite(goal) && ((pace != null && goal < pace) || (f.targetDamage != null && goal !== f.targetDamage)))
        return { ok: false, reason: 'target-below-pace:' + goal };
      pm2 = pctFirstRe.exec(goalText);
    }
    // KG04: «Цель простая. 1538 урона.» — граница предложения не прячет цель.
    const crossRe = new RegExp(
      '(?:цель|задача|план|порог|минимум|goal|target|ціль|мета)[^0-9.!?]{0,40}[.!?]\\s*' +
        goalToken +
        '\\s*(?:урона|damage|шкоди)',
      'gi',
    );
    let xm = crossRe.exec(goalText);
    while (xm !== null) {
      const goal = parseGoalToken(xm[1]); /* П28NS28DH-NS02 */
      if (Number.isFinite(goal) && ((pace != null && goal < pace) || (f.targetDamage != null && goal !== f.targetDamage)))
        return { ok: false, reason: 'target-below-pace:' + goal };
      xm = crossRe.exec(goalText);
    }
    // П27FH-VZ08: «от N» в начале клаузы при N ниже темпа — та же слабая цель, что «цель N»; мелкие «от 10 боёв» целью по урону не являются.
    // biome-ignore format: компактно (лимит строк модуля)
    const fromGoalRe = new RegExp('(?:^|[,;:—-]\\s*)от\\s+' + goalToken + '(?!\\s*(?:%|бо[еёя]в|минут|секунд))', 'gi');
    let fm = fromGoalRe.exec(goalText);
    while (fm !== null) {
      const goal = parseGoalToken(fm[1]);
      if (Number.isFinite(goal) && goal >= 100 && ((pace != null && goal < pace) || (f.targetDamage != null && goal !== f.targetDamage)))
        return { ok: false, reason: 'target-below-pace:' + goal };
      fm = fromGoalRe.exec(goalText);
    }
  }
  const ownTank = cleanTankName(f.tankName);
  const ownLower = ownTank ? ownTank.toLowerCase() : null;
  const textLower = text.toLowerCase();
  for (const rawName of Array.isArray(f.knownTankNames) ? f.knownTankNames.slice(0, 1000) : []) {
    if (typeof rawName !== 'string' || rawName.length > 64) continue; // LM12-230: кап до clean/regex
    const name = cleanTankName(rawName);
    if (!name) continue;
    if (ownLower && name.toLowerCase() === ownLower) continue;
    // KG05: «ИС 7»/«ИС7» — тот же известный танк, что «ИС-7».
    const variant = new RegExp(
      '(?<![а-яёa-z0-9])' +
        name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[\s-]+/g, '[\\s-]*') +
        '(?![а-яёa-z0-9])',
      'i',
    );
    if (variant.test(text)) return { ok: false, reason: 'invented-tank:' + name };
  }
  // KG05: «пересядь на тигр» (строчная) и ник-лексикон в начале предложения.
  const switchRe =
    /(?:(?:пересядь|пересядьте|сядь|садись|играй|играйте|перейди|переходите)\s+на|(?:возьми|возьмите|выбери|выберите|пересядь|пересядьте|сядь|садись)\s+(?:на\s+)?)([а-яё][а-яё0-9-]*)/gi; // П28MQ28-MQ10
  const SWITCH_OK = new Set(
    'линию линии фланг фланге позицию другой другую себя танке своём своем этом нём нем первой второй третьей левом правом паузу пауза перерыв отдых укрытие цель темп'.split(
      ' ',
    ),
  );
  let swm = switchRe.exec(textLower);
  while (swm !== null) {
    if (!SWITCH_OK.has(swm[1]) && !(ownLower && ownLower.indexOf(swm[1]) !== -1))
      return { ok: false, reason: 'invented-tank:' + swm[1] };
    swm = switchRe.exec(textLower);
  }
  const nick = /(?<![а-яё])(тигр|пантера|маус|ёлка|елка|лев)(?![а-яё])/i.exec(textLower); const capsTank = /(?<![А-ЯЁа-яёA-Za-z0-9])([А-ЯЁ]{1,4}-\d+|[А-ЯЁ]{2,}\d+|[А-ЯЁ]{2,3}\s\d{1,3})(?![А-ЯЁа-яё0-9%])/.exec(text); // П28MQ28-MQ10
  if (nick && !(ownLower && ownLower.indexOf(nick[1]) !== -1)) return { ok: false, reason: 'invented-tank:' + nick[1] };
  if (capsTank && !(ownLower && ownLower.replace(/[\s-]+/g, '') === capsTank[1].toLowerCase().replace(/[\s-]+/g, ''))) return { ok: false, reason: 'invented-tank:' + capsTank[1] };
  // Латинское имя танка не из фактов — выдумка; свой в любом регистре — нет. П23CG-HC01: при lang=en латиница — язык совета, не танк (advice-facts230); ru/uk — прежняя строгость ниже.
  const ownFoldParts = ownTank ? ownTank.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean) : [];
  const scanText = (() => { if (!ownFoldParts.length) return text; const toks = [...text.matchAll(/[\p{L}\p{N}]+/gu)]; const foldTok = (w) => w.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(); let out = text; for (let i = 0; i + ownFoldParts.length <= toks.length; i++) { if (ownFoldParts.every((p, j) => foldTok(toks[i + j][0]) === p)) { const from = toks[i].index; const to = toks[i + ownFoldParts.length - 1].index + toks[i + ownFoldParts.length - 1][0].length; out = out.slice(0, from) + ' '.repeat(to - from) + out.slice(to); } } return out; })(); // ZN05 собственное имя целиком (E 75, Škoda T 50) — не выдуманный танк по частям
  const badLatin = f.lang === 'en' ? latinProperName(scanText, ownLower) : null;
  if (badLatin) return { ok: false, reason: 'invented-tank:' + badLatin };
  const latin = f.lang === 'en' ? [] : scanText.match(/[A-Za-z][A-Za-z0-9-]*/g) || [];
  for (const w of latin) {
    if (/^[IVX]+$/i.test(w)) continue; // римский уровень
    if (w.toLowerCase() === 'blitz') continue; // JJ16: игра, не танк
    // JA16-230: подстрока своего имени («IS» при IS-7) — не свой танк: только полное имя или целый компонент из >=3 букв (Object у Object 704).
    const wl = w.toLowerCase();
    const ownParts = ownLower ? ownLower.split(/[\s-]+/) : [];
    if (!ownLower || (wl !== ownLower && !(wl.length >= 3 && ownParts.includes(wl))))
      return { ok: false, reason: 'invented-tank:' + w };
  }
  // JJ15: кириллическое имя собственное в середине предложения — танк-выдумка.
  const CYR_OK = new Set(
    'цель темп сессия винрейт урон победа поражение пауза вторая первая линия уровень класс средний'.split(
      ' ',
    ),
  );
  const cyrRe = /[А-ЯЁ][а-яё]+/g;
  let cym = cyrRe.exec(text);
  while (cym !== null) {
    const w = cym[0];
    const before = text.slice(0, cym.index).trimEnd();
    const sentenceStart = !before || /[.!?…]$/.test(before);
    if (
      !sentenceStart &&
      !CYR_OK.has(w.toLowerCase()) &&
      !(ownLower && ownLower.indexOf(w.toLowerCase()) !== -1)
    ) {
      return { ok: false, reason: 'invented-tank:' + w };
    }
    cym = cyrRe.exec(text);
  }
  const allowed = allowedNumbers(f);
  // П24AZ-LZ12: истинная дельта разрешена только в дельта-контексте.
  const deltaNums = new Set(
    [...text.toLowerCase().matchAll(/на\s+(\d+(?:[.,]\d+)?)\s+(?:выше|ниже|больше|меньше)/g)].map(
      (m) => parseFloat(m[1].replace(',', '.')),
    ),
  );
  // П28LM28-LS02: честная знаковая дельта (уже сверена выше) — разрешённое число пула, включая отрицательную.
  for (const m of text.matchAll(/([+-])\s*(\d+(?:[.,]\d+)?)\s*%/g))
    deltaNums.add((m[1] === '-' ? -1 : 1) * parseFloat(m[2].replace(',', '.')));
  // П25CB-OJ08: честный разрыв средних разрешён в своём контексте.
  // biome-ignore format: компактно (лимит строк модуля)
  if (f.sessionAvgDamage != null && f.careerAvgDamage != null && /(?:не хватает|разрыв|отста[её]т|(?:выше|ниже)\s+(?:карьер|средн)[^.!?]{0,32}?\sна\s+\d)/.test(text.toLowerCase())) deltaNums.add(Math.abs(f.careerAvgDamage - f.sessionAvgDamage)); /* DH1126D16-ZBS04 */
  // П28JV-KG03: длительность паузы — рекомендация, не факт (15 минут не выдуманное число).
  // biome-ignore format: компактно (лимит строк модуля)
  const pauseNums = new Set([...text.toLowerCase().matchAll(/(\d+(?:[.,]\d+)?)\s*(?:минут[а-яё]*|секунд[а-яё]*|час[а-яё]*|хвилин[а-яёіїєґ]*|minutes?|seconds?|hours?)(?![а-яёіїєґa-z])/g)].map((m) => parseFloat(m[1].replace(',', '.'))).filter((v) => v > 0 && v <= 180));
  const ownNameZJC = cleanTankName(f.tankName); const numbers = extractNumbers(ownNameZJC ? text.replace(new RegExp(ownNameZJC.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' ') : text); // ПDH2139D16-ZJC05 цифры разрешены только внутри самого имени танка
  for (const n of numbers) {
    let ok = false;
    allowed.forEach((a) => {
      if (Math.abs(a - n) < 0.005) ok = true;
    });
    if (!ok && deltaNums.has(n)) {
      const vals = [...allowed];
      ok = vals.some((a) => vals.some((b) => Math.abs(Math.abs(a - b) - Math.abs(n)) < 0.5));
    }
    if (!ok && pauseNums.has(n)) ok = true;
    if (!ok) return { ok: false, reason: 'invented-number:' + n };
  }
  // П28JV-KG15: тильт без паузы и малая выборка без оговорки — отказ, как требует промпт.
  // biome-ignore format: компактно (лимит строк модуля)
  if (f.event === 'tilt' && !/(?:пауз[а-яё]*|перерыв[а-яё]*|отдохн[а-яё]*|break|pause|відпочин[а-яёіїєґ]*)/i.test(text)) return { ok: false, reason: 'tilt-no-pause' };
  // biome-ignore format: компактно (лимит строк модуля)
  if (f.event === 'tilt' && /(?:без\s+(?:паузы|перерыва|паузи)|no\s+break|without\s+a\s+break|не\s+делай\s+паузу)/i.test(text)) return { ok: false, reason: 'tilt-no-pause' };
  // biome-ignore format: компактно (лимит строк модуля)
  if (f.smallSample && f.sessionBattles > 0 && !/(?:выборк[а-яё]*\s+(?:мала|маленькая|небольшая)|малая\s+выборк[а-яё]*|small\s+sample|вибірк[а-яёіїєґ]*\s+мала|мала\s+вибірк[а-яёіїєґ]*|few\s+battles|мало\s+бо[еёя]в)/i.test(text)) return { ok: false, reason: 'small-sample-no-caveat' };
  return { ok: true, text: groupedTextZLR }; /* ПDH0129D17-ZLR09 */
}
module.exports = Object.freeze({
  advicePrompt,
  advicePromptText,
  adviceRuleText,
  validateAdvice,
});
