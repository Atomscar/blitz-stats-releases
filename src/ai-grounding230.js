// ai-grounding230.js — 2.3.0, факты владельца ПК 13 Dec 2026 15:33 CET: внешний ИИ назвал карьеру 287 боёв вместо официальной, последние 2 поражения Charlemagne (2244+2913=5157) — победами на 5641, а динамику 7/30/90 — одинаковой. Причина класса: валидатор чисел разрешал любое число из промпта под любым ярлыком и не проверял исходы. Здесь grounding: число обязано совпадать со СВОИМ фактом (карьера/сессия/последние бои), исход нельзя перевернуть, периоды без истории нельзя выдавать за динамику, общие фразы без цифр — отказ. Чистый модуль ≤600 строк, без сети и секретов.
// biome-ignore-all format: уплотнённый модуль (format разворачивает за лимит 600 строк/40КБ).
function numOf(raw) {
  if (raw == null) return null; const compact = String(raw).replace(/[\s\u00a0\u202f]/g, '');
  // 39,071 / 39.071 — разделитель тысяч, не 39.071 боёв.
  const s = /^[-+]?\d{1,3}(?:[.,]\d{3})+$/.test(compact)
    ? compact.replace(/[.,]/g, '')
    : compact.replace(',', '.'); const n = Number(s); return Number.isFinite(n) ? n : null;
} function grab(text, re) {
  const m = re.exec(text); return m ? numOf(m[1]) : null;
}
// Факты из промпта: сначала явная строка ФАКТ (её пишет aiContextText), затем ярлыки человеческого досье (старые промпты коуча/танка).
function promptFacts(promptText) {
  const p = String(promptText || ''); const f = {
    careerTotal: grab(p, /карьера_всего_боёв\s*=\s*([\d\s]+)/i),
    careerRegular: grab(p, /карьера_обычных_боёв\s*=\s*([\d\s]+)/i),
    careerWins: grab(p, /карьера_побед\s*=\s*([\d\s]+)/i),
    sessionBattles: grab(p, /сессия_боёв\s*=\s*([\d\s]+)/i),
    sessionWins: grab(p, /сессия_побед\s*=\s*([\d\s]+)/i),
    sessionLosses: grab(p, /сессия_поражений\s*=\s*([\d\s]+)/i),
    sessionDamage: grab(p, /сессия_урон_сумма\s*=\s*([\d\s]+)/i),
    sessionAvgDamage: grab(p, /сессия_средний_урон\s*=\s*([\d\s]+)/i),
    sessionWinrate: grab(p, /сессия_винрейт\s*=\s*([\d.,]+)/i),
    lastWin: null,
    lastDamage: grab(p, /последний_бой_урон\s*=\s*([\d\s]+)/i),
    historyAccumulating:
      /история\s+копится|период[а-яё]*\s+ещё\s+не\s+накоплен|динамик[а-яё]*\s+пока\s+нет/i.test(p),
  };
  // DH1404-HZ04: свои факты выживаемости/точности/фрагов/рекорда.
  f.careerSurvival = grab(p, /выживаемость[^.!?\n,;]{0,30}?(\d+(?:[.,]\d+)?)\s*%/i);
  f.careerAccuracy = grab(p, /точность[^.!?\n,;]{0,30}?(\d+(?:[.,]\d+)?)\s*%/i);
  f.fragsPerBattle = grab(p, /фрагов\s+(?:за\s+бой|в\s+среднем|на\s+бой|в\s+бою)\s*[:—-]?\s*(\d+(?:[.,]\d+)?)/i) ?? grab(p, /средн[а-яё]*\s+(?:число\s+)?фрагов\s*[:—-]?\s*(\d+(?:[.,]\d+)?)/i); /* DH1429D16-ZEC04 синонимы факта фрагов в промпте */ f.recordDamage =
    grab(p, /рекорд[а-яё]*(?:\s+(?:урона|сессии|личн[а-яё]*))?\s*[:—-]?\s*([\d][\d\s]*)/i) /* DH1429D16-ZEC04 */ ??
    grab(p, /рекорды:\s*урон\s+([\d][\d\s]*)/i);
  f.careerLosses = grab(p, /поражений\s+карьер[а-яё]*[\s:—-]*(\d+(?:\s+\d+)*)/i); /* Ф57-F ReDoS: число без [\d\s]+ */
  // П29RB29-RB01: танк досье — свои бои/средний урон, имя задаёт объём claim.
  const tankM = /Танк:\s*([^,\n]+),\s*средний урон на танке\s*(\d+(?:\s+\d+)*)\s+за\s+(\d+(?:\s+\d+)*)\s+бо[еёя]в/i.exec(p); /* Ф57-F ReDoS: [\d\s]+ давал кубику на пробелах */ f.tankName = tankM ? tankM[1].trim() : (/Танк:\s*([^,\n.]+)/i.exec(p) || [])[1]?.trim() || null; f.tankAvgDamage = tankM ? numOf(tankM[2]) : null; f.tankBattles = tankM ? numOf(tankM[3]) : null; f.tankWinrate = grab(p, /винрейт[а-яё]*\s+на\s+танке\s*[:—-]?\s*(\d+(?:[.,]\d+)?)\s*%/i) ?? grab(p, /винрейт[а-яё]*\s+танка\s*[:—-]?\s*(\d+(?:[.,]\d+)?)\s*%/i); /* ПDH1246D16-ZCW01 винрейт танка — свой факт досье, как урон и бои */
  const lastFact = /последний_бой\s*=\s*(победа|поражение)/i.exec(p);
  if (lastFact) f.lastWin = /победа/i.test(lastFact[1]);
  // ПDH0146D16-TG02: собственный промпт пишет «Карьера официальная:» — факт читается из того же ярлыка, как web.
  if (f.careerRegular == null) f.careerRegular = grab(p, /Карьера официальная:[^.!?\n]{0,80}?обычных\s+([\d\s]+)/i);
  if (f.careerWins == null) f.careerWins = grab(p, /Карьера официальная:[^.!?\n]{0,140}?побед\s+([\d\s]+)/i);
  if (f.careerRegular == null) f.careerRegular = grab(p, /Карьера:\s*боёв\s+([\d\s]+)/i);
  if (f.careerRegular == null)
    f.careerRegular = grab(p, /Карьера:\s*([\d][\d\s]*?)\s*(?:боёв|боя|бой)/i);
  if (f.careerTotal == null) f.careerTotal = grab(p, /всего\s+боёв\s+([\d\s]+)/i);
  // Человеческое досье сессии пишет факты в обоих порядках слов: «Сессия: боёв 12, винрейт 66,67%» и «Сессия: 12 боёв, винрейт 66.67%, урон 1950». Раньше читался только первый порядок, и честный разбор по второму получал «нет факта в промпте». Окно после ярлыка не пересекает границу предложения («. »), чтобы цифры танка из следующего предложения не стали фактом сессии; десятичная точка (66.67) границей не является.
  const seg = '(?:(?!\\.\\s)[^;\\n]){0,100}?';
  if (f.sessionBattles == null) f.sessionBattles = grab(p, /Сессия:\s*боёв\s+([\d\s]+)/i);
  if (f.sessionBattles == null)
    f.sessionBattles = grab(p, /Сессия:\s*([\d][\d\s]*?)\s*(?:боёв|боя|бой)/i);
  if (f.sessionWins == null) f.sessionWins = grab(p, /Сессия:[^.\n]*побед\s+([\d\s]+)/i);
  if (f.sessionWins == null)
    f.sessionWins = grab(p, new RegExp('Сессия:' + seg + '([\\d][\\d\\s]*?)\\s*побед', 'i'));
  if (f.sessionLosses == null)
    f.sessionLosses = grab(p, new RegExp('Сессия:' + seg + 'поражений\\s+([\\d\\s]+)', 'i'));
  if (f.sessionLosses == null)
    f.sessionLosses = grab(p, new RegExp('Сессия:' + seg + '([\\d][\\d\\s]*?)\\s*поражен', 'i'));
  if (f.sessionWinrate == null)
    f.sessionWinrate = grab(
      p,
      new RegExp('Сессия:' + seg + 'винрейт[а-яё]*\\s*[:—-]?\\s*([\\d]+(?:[.,]\\d+)?)\\s*%', 'i'),
    ); if (f.sessionDamage == null)
    f.sessionDamage = grab(
      p,
      new RegExp('Сессия:' + seg + 'суммарн[а-яё]*\\s+урон\\s+([\\d][\\d\\s]*)', 'i'),
    ); if (f.sessionAvgDamage == null)
    f.sessionAvgDamage = grab(
      p,
      new RegExp('Сессия:' + seg + 'средн[а-яё]*\\s+урон\\s+([\\d][\\d\\s]*)', 'i'),
    ); if (f.sessionAvgDamage == null)
    f.sessionAvgDamage = grab(
      p,
      new RegExp('Сессия:' + seg + '(?<!суммарн[а-яё]*\\s)урон\\s+([\\d][\\d\\s]*)', 'i'),
    );
  // DH1624-KJ06: винрейт и средний урон карьеры — свои факты досье.
  // biome-ignore format: компактно (лимит строк модуля)
  f.careerWinrateFact = grab(p, new RegExp('Карьера(?: официальная)?:' + seg + 'винрейт[а-яё]*\\s*[:—-]?\\s*([\\d]+(?:[.,]\\d+)?)\\s*%', 'i')) ?? grab(p, /винрейт[а-яё]*\s+карьер[а-яё]*\s+был[а-яё]*\s*[\d]+(?:[.,]\d+)?\s*%\s*(?:→|->|стал[а-яё]*)\s*(?:стал[а-яё]*\s*)?([\d]+(?:[.,]\d+)?)\s*%/i) ?? grab(p, /винрейт[а-яё]*\s+карьер[а-яё]*\s*[:—-]?\s*([\d]+(?:[.,]\d+)?)\s*%/i);
  // biome-ignore format: компактно (лимит строк модуля)
  f.careerAvgDamage = grab(p, new RegExp('Карьера(?: официальная)?:' + seg + 'средн[а-яё]*\\s+урон\\s*[:—-]?\\s*([\\d][\\d\\s]*)', 'i')) ?? grab(p, /средн[а-яё]*\s+урон\s+карьер[а-яё]*\s+был[а-яё]*\s*[\d][\d\s]*\s*(?:→|->|стал[а-яё]*)\s*(?:стал[а-яё]*\s*)?([\d][\d\s]*)/i) ?? grab(p, /средн[а-яё]*\s+урон\s+карьер[а-яё]*\s*[:—-]?\s*([\d][\d\s]*)/i);
  if (f.lastWin == null) {
    const m = /Последний бой:\s*(?:результат:\s*)?(победа|поражение)/i.exec(p);
    if (m) f.lastWin = /победа/i.test(m[1]);
  }
  // Последние бои досье: исходы по порядку, агрегат не переворачиваем.
  f.lastOutcomes = []; const hist = /Последние бои:\s*([^.\n]+)/i.exec(p); if (hist) {
    for (const part of hist[1].split(';')) {
      if (/поражение/i.test(part)) f.lastOutcomes.push(false);
      else if (/победа/i.test(part)) f.lastOutcomes.push(true);
    }
  }
  // DH1404-HZ01: поражения/победы не выводятся вычитанием — ничьи и неизвестный исход не поражение и не победа. Только явный счётчик. Производные только из своих фактов сессии: винрейт из побед/боёв и средний урон из суммы/боёв (округление как в досье). Чужие цифры производными не становятся, выдуманное по-прежнему отказ.
  if (f.sessionWinrate == null && f.sessionBattles > 0 && f.sessionWins != null)
    f.sessionWinrate = (f.sessionWins / f.sessionBattles) * 100;
  if (f.sessionAvgDamage == null && f.sessionBattles > 0 && f.sessionDamage != null)
    f.sessionAvgDamage = Math.round(f.sessionDamage / f.sessionBattles);
  // П24AZ-LZ01/02/03: ничьи, выживаемость и точность сессии — свои факты
  // для качественных утверждений без цифр.
  f.sessionDraws = grab(p, /сессия_ничьих\s*=\s*([\d\s]+)/i) ??
    grab(p, new RegExp('Сессия:' + seg + 'ничьих\\s+([\\d\\s]+)', 'i')) ??
    grab(p, new RegExp('Сессия:' + seg + '([\\d][\\d\\s]*?)\\s*ничь', 'i'));
  f.sessionSurvivalFact = grab(p, new RegExp('Сессия:' + seg + 'выживаемость[^.!?\\n,;]{0,20}?(\\d+(?:[.,]\\d+)?)\\s*%', 'i'));
  f.sessionAccuracyFact = grab(p, new RegExp('Сессия:' + seg + 'точность[^.!?\\n,;]{0,20}?(\\d+(?:[.,]\\d+)?)\\s*%', 'i'));
  // П30UW06: карьерные выживаемость/точность — только из карьерного
  // сегмента или с ярлыком карьеры; сессионные значения объём не меняют.
  f.careerSurvival = grab(p, new RegExp('Карьера(?: официальная)?:' + seg + 'выживаемость[^.!?\\n,;]{0,20}?(\\d+(?:[.,]\\d+)?)\\s*%', 'i')) ?? grab(p, /выживаемость\s+карьер[а-яё]*[^.!?\n,;]{0,20}?(\d+(?:[.,]\d+)?)\s*%/i) ?? grab(p, /карьерн[а-яё]*\s+выживаемость[^.!?\n,;]{0,20}?(\d+(?:[.,]\d+)?)\s*%/i);
  f.careerAccuracy = grab(p, new RegExp('Карьера(?: официальная)?:' + seg + 'точность[^.!?\\n,;]{0,20}?(\\d+(?:[.,]\\d+)?)\\s*%', 'i')) ?? grab(p, /точность\s+карьер[а-яё]*[^.!?\n,;]{0,20}?(\d+(?:[.,]\d+)?)\s*%/i) ?? grab(p, /карьерн[а-яё]*\s+точность[^.!?\n,;]{0,20}?(\d+(?:[.,]\d+)?)\s*%/i);
  // П28MQ28-MQ07: факты периода — свои, по дням: «Динамика: за 7 дн.:
  // 209 боёв, винрейт за период 69,38% (карьера …), средний урон за
  // период 1770». Периода в промпте нет — винрейт периода в ответе
  // непроверяем (отказ в валидаторе), а не молчаливое «ok». Знаковая
  // дельта («винрейт +2%») абсолютным винрейтом периода не становится.
  f.periods = {};
  const periodRe = /за\s+(?:последние\s+)?(\d+|неделю|месяц|год)(?:\s*(?:дн\.|дней|дня|день))?(?![а-яё0-9])[\s:—-]*(?:\([^)]*\)[\s:—-]*)?([^.;\n\s:—-][^.;\n]{0,139})?/gi; /* Ф57-F ReDoS: разделитель классом, сегмент не с пробела */
  let pmq;
  for (pmq = periodRe.exec(p); pmq !== null; pmq = periodRe.exec(p)) {
    const days = /^\d+$/.test(pmq[1]) ? Number(pmq[1]) : { неделю: 7, месяц: 30, год: 365 }[pmq[1].toLowerCase()];
    const segP = pmq[2] || '';
    if (!days || !/(винрейт|средн[а-яё]*\s+урон|боёв|боя|бой)/i.test(segP)) continue;
    const wrM = /винрейт(?:\s+за\s+период)?\s*[:—-]?\s*([+-]?\d+(?:[.,]\d+)?)\s*%/i.exec(segP);
    const avgM = /средн[а-яё]*\s+урон(?:\s+за\s+период)?\s*[:—-]?\s*([\d][\d\s]*)/i.exec(segP);
    const batM = /([\d][\d\s]*?)\s*(?:боёв|боя|бой)(?![а-яё])/i.exec(segP);
    if (!f.periods[days]) f.periods[days] = {};
    const entry = f.periods[days];
    if (wrM && !/^[+-]/.test(wrM[1])) entry.winrate = numOf(wrM[1]);
    if (wrM && /^[+-]/.test(wrM[1])) entry.winrateDelta = numOf(wrM[1]);
    if (avgM) entry.avgDamage = numOf(avgM[1]);
    if (batM) entry.battles = numOf(batM[1]);
  }
  return f;
}
function factLine(facts) {
  const f = facts && typeof facts === 'object' ? facts : {}; const parts = []; const sg = (k) => { try { return f[k]; } catch (_e) { return undefined; } }; // ПDH2254D16-ZKB06 бросающий геттер факта — отсутствующее значение
  // Счётчик факта — целое >= 0 в safe-диапазоне: -5 боёв, 99 побед из 2 и 1e+21 (promptFacts прочитал бы «1») фактом не печатаются.
  const count = (v) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null);
  const put = (key, v) => {
    if (v != null) parts.push(key + '=' + v);
  }; const careerTotal = count(sg('careerTotal')); const careerRegular = count(sg('careerRegular'));
  const careerWins = count(sg('careerWins')); const sessionBattles = count(sg('sessionBattles'));
  let sessionWins = count(sg('sessionWins')); let sessionLosses = count(sg('sessionLosses'));
  // П25CB-OJ10: строка фактов внутренне согласована классом, как
  // coherentFacts: победы+поражения не больше боёв, средний согласован
  // с суммой, винрейт со счётчиками, последний бой не больше суммы.
  if (sessionBattles != null && sessionWins != null && sessionLosses != null && sessionWins + sessionLosses > sessionBattles) { sessionWins = null; sessionLosses = null; }
  const sessionDamage = count(sg('sessionDamage')); let sessionAvgDamage = count(sg('sessionAvgDamage'));
  if (sessionBattles > 0 && sessionDamage != null && sessionAvgDamage != null && Math.abs(sessionDamage - sessionAvgDamage * sessionBattles) > Math.max(1, sessionBattles / 2)) sessionAvgDamage = null;
  let lastDamageFact = count(sg('lastDamage'));
  if (lastDamageFact != null && sessionDamage != null && lastDamageFact > sessionDamage) lastDamageFact = null;
  put('карьера_всего_боёв', careerTotal); put(
    'карьера_обычных_боёв',
    careerRegular != null && (careerTotal == null || careerRegular <= careerTotal)
      ? careerRegular
      : null,
  ); put(
    'карьера_побед',
    careerWins != null &&
      (careerTotal == null || careerWins <= careerTotal) &&
      (careerRegular == null || careerWins <= careerRegular)
      ? careerWins
      : null,
  ); put('сессия_боёв', sessionBattles); put(
    'сессия_побед',
    sessionWins != null && (sessionBattles == null || sessionWins <= sessionBattles)
      ? sessionWins
      : null,
  ); put(
    'сессия_поражений',
    sessionLosses != null && (sessionBattles == null || sessionLosses <= sessionBattles)
      ? sessionLosses
      : null,
  ); put('сессия_урон_сумма', sessionDamage);
  put('сессия_средний_урон', sessionAvgDamage); const winrate =
    typeof sg('sessionWinrate') === 'number' &&
    Number.isFinite(sg('sessionWinrate')) &&
    sg('sessionWinrate') >= 0 &&
    sg('sessionWinrate') <= 100
      ? Math.round(sg('sessionWinrate') * 100) / 100
      : null;
  const winrateCoherent = winrate != null && sessionBattles > 0 && sessionWins != null && Math.abs(winrate - (100 * sessionWins) / sessionBattles) > 0.51 ? null : winrate;
  put('сессия_винрейт', winrateCoherent); if (typeof sg('lastWin') === 'boolean')
    parts.push('последний_бой=' + (sg('lastWin') ? 'победа' : 'поражение'));
  put('последний_бой_урон', lastDamageFact);
  return parts.length ? 'ФАКТ: ' + parts.join('; ') + '.' : '';
} 
// П24BL-NJ04: числа прописью ru/en/uk во всех падежах и все вхождения:
// составные (ninety-nine, девяноста девяти, дев'яносто дев'ять) — одно
// значение; pct — рядом процент/percent/відсоток, frac — дробь «X из Y».
const SPELLED_NUMS = Object.fromEntries(
  ("ноль:0 нуль:0 zero:0 один:1 одна:1 одно:1 одного:1 одной:1 одному:1 одним:1 одне:1 однієї:1 one:1 два:2 две:2 двух:2 двум:2 двумя:2 дві:2 двох:2 двом:2 two:2 три:3 трёх:3 трех:3 трём:3 трем:3 тремя:3 трьох:3 трьом:3 three:3 четыре:4 четырёх:4 четырех:4 четырём:4 четырем:4 четырьмя:4 чотири:4 чотирьох:4 чотирьом:4 four:4 пять:5 пяти:5 пятью:5 п'ять:5 п'яти:5 п'ятьма:5 five:5 шесть:6 шести:6 шестью:6 шість:6 шістьма:6 six:6 семь:7 семи:7 семью:7 сім:7 сімома:7 seven:7 восемь:8 восьми:8 восемью:8 вісім:8 вісьмома:8 eight:8 девять:9 девяти:9 девятью:9 дев'ять:9 дев'яти:9 дев'ятьма:9 nine:9 десять:10 десяти:10 десятью:10 десятьма:10 ten:10 одиннадцать:11 одиннадцати:11 одинадцять:11 одинадцяти:11 eleven:11 двенадцать:12 двенадцати:12 дванадцять:12 дванадцяти:12 twelve:12 тринадцать:13 тринадцати:13 тринадцять:13 тринадцяти:13 thirteen:13 четырнадцать:14 четырнадцати:14 чотирнадцять:14 чотирнадцяти:14 fourteen:14 пятнадцать:15 пятнадцати:15 п'ятнадцять:15 п'ятнадцяти:15 fifteen:15 шестнадцать:16 шестнадцати:16 шістнадцять:16 шістнадцяти:16 sixteen:16 семнадцать:17 семнадцати:17 сімнадцять:17 сімнадцяти:17 seventeen:17 восемнадцать:18 восемнадцати:18 вісімнадцять:18 вісімнадцяти:18 eighteen:18 девятнадцать:19 девятнадцати:19 дев'ятнадцять:19 дев'ятнадцяти:19 nineteen:19 двадцать:20 двадцати:20 двадцатью:20 двадцять:20 двадцяти:20 twenty:20 тридцать:30 тридцати:30 тридцатью:30 тридцять:30 тридцяти:30 thirty:30 сорок:40 сорока:40 forty:40 пятьдесят:50 пятидесяти:50 п'ятдесят:50 п'ятдесяти:50 fifty:50 шестьдесят:60 шестидесяти:60 шістдесят:60 шістдесяти:60 sixty:60 семьдесят:70 семидесяти:70 сімдесят:70 сімдесяти:70 seventy:70 восемьдесят:80 восьмидесяти:80 вісімдесят:80 вісімдесяти:80 eighty:80 девяносто:90 девяноста:90 дев'яносто:90 дев'яноста:90 ninety:90 сто:100 ста:100 hundred:100 двести:200 двухсот:200 двісті:200 двохсот:200 триста:300 трёхсот:300 трехсот:300 трьохсот:300 четыреста:400 четырёхсот:400 четырехсот:400 чотириста:400 чотирьохсот:400 пятьсот:500 пятисот:500 п'ятсот:500 п'ятисот:500 шестьсот:600 шестисот:600 шістсот:600 семьсот:700 семисот:700 сімсот:700 восемьсот:800 восьмисот:800 вісімсот:800 девятьсот:900 девятисот:900 дев'ятсот:900 дев'ятисот:900 тысяча:1000 тысячи:1000 тысяч:1000 тысячу:1000 тысяче:1000 тысячей:1000 тисяча:1000 тисячі:1000 тисяч:1000 тисячу:1000 thousand:1000 миллион:1000000 миллиона:1000000 миллионов:1000000 мільйон:1000000 мільйона:1000000 мільйонів:1000000 million:1000000 миллиард:1000000000 миллиарда:1000000000 миллиардов:1000000000 мільярд:1000000000 мільярда:1000000000 billion:1000000000")
    .split(' ')
    .map((kv) => { const i = kv.lastIndexOf(':'); return [kv.slice(0, i), Number(kv.slice(i + 1))]; }),
);
function spelledNumbers(text) {
  const out = [];
  for (const segment of String(text || '').toLowerCase().replace(/[\u02bc\u2019`\u00b4]/g, "'").split(/[.!?…;\n]+/)) {
    const words = segment.match(/[a-zа-яёіїєґ']+/g) || [];
    for (let wi = 0; wi < words.length; wi++) {
      if (!Object.hasOwn(SPELLED_NUMS, words[wi])) continue; // ПDH2254D16-ZKB05 constructor из прототипа — не число прописью
      let total = 0; let group = 0; let wj = wi;
      while (wj < words.length && Object.hasOwn(SPELLED_NUMS, words[wj])) { // ПDH2254D16-ZKB05
        const wv = SPELLED_NUMS[words[wj++]];
        if (wv >= 1000) { total += (group || 1) * wv; group = 0; }
        else if (wv === 100) group = (group || 1) * 100;
        else group += wv;
      }
      const next = words[wj] || '';
      const prev = words[wi - 1] || '';
      out.push({
        value: total + group,
        pct: /^процент|^проц$|^percent|^відсот/.test(next),
        frac: (['из', 'з', 'of'].includes(next) && Object.hasOwn(SPELLED_NUMS, words[wj + 1] || '')) ||
          ['из', 'з', 'of'].includes(prev), // ПDH2254D16-ZKB05
        // П28MQ28-MQ08: контекст ярлыка — число прописью сверяется со
        // СВОИМ фактом (средний урон сессии/винрейт карьеры), как цифра.
        text: words.slice(wi, wj).join(' '),
        before: words.slice(Math.max(0, wi - 7), wi).join(' '),
        after: words.slice(wj, wj + 7).join(' '),
      });
      wi = wj - 1;
    }
  }
  return out;
}
const { applyGroundingClaims } = require('./ai-grounding-claims230.js');
const { createValidateGroundedAiText } = require('./ai-grounding-validate230.js');
const validateGroundedAiText = createValidateGroundedAiText({ promptFacts, numOf, spelledNumbers, mqClaims: applyGroundingClaims });
module.exports = Object.freeze({ promptFacts, validateGroundedAiText, factLine, spelledNumbers });
