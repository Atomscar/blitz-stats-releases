// ai-grounding-validate230.js — проверка ответа ИИ против фактов
// промпта (вынесено из ai-grounding230.js, фаза 25 BS: 599 строк,
// но 54087 байт > 40000 и format разворачивает до 785 строк).
// Фабрика: promptFacts/numOf инжектятся родителем, поведение дословно.
// biome-ignore-all format: уплотнённый дословный вынос (лимит 600/40КБ).
'use strict';
function createValidateGroundedAiText(deps) {
  const { promptFacts, numOf, spelledNumbers, mqClaims } = deps;
const GENERIC_RES = [
  /играй(?:те)?\s+(?:аккуратнее|лучше|осторожнее)/i,
  /старай(?:ся|тесь)\s+(?:лучше|выживать)/i,
  /тренируй(?:ся|тесь)(?![а-яё])/i,
  /нужно\s+играть\s+лучше/i,
  /выводов\s+нет/i,
  /продолжай(?:те)?\s+в\s+том\s+же\s+духе/i,
  /не\s+сдавай(?:ся|тесь)(?![а-яё])/i,
  /всё\s+получится/i,
];
// Проверка ответа ИИ против фактов промпта. Возвращает {ok, reasons}. Число под чужим ярлыком (287 боёв карьеры из танковой строки) и перевёрнутый исход (поражения названы победами) — отказ, вызывающий берёт следующий провайдер/локальный разбор с честной пометкой.
function validateGroundedAiText(text, promptText) {
  /* DH0729D16-WT01/WT02: NFKC складывает надстрочные/подстрочные и
     fullwidth цифры в обычные (как validateAdvice), а цифра со
     словом «процентов» — тот же процент, что со знаком %. */
  const t = String(text || '').normalize('NFKC').replace(/(\d+(?:[.,]\d+)?)\s*(?:процентов|процента|процент|відсотків|відсотка|відсоток|percent|per\s+cent)(?![а-яёіїєґa-z])/gi, '$1%'); const reasons = [];
  if (!t.trim()) return { ok: false, reasons: ['пустой ответ'] };
  if (t.length > 8000) return { ok: false, reasons: ['слишком длинный разбор'] }; /* DH1126D16-ZBS03 */
  if (/\*/.test(t)) reasons.push('звёздочки в ответе'); const f = promptFacts(promptText);
  // П28LM28-LS01/LS05/LS06/LS07: дельта только с «%», не «п.п.»;
  // NaN/Infinity не числа; bidi/control и markdown-подчёркивание —
  // тот же класс, что звёздочки, в длинном разборе не живут.
  if (/(?<![а-яёa-z])п\.\s*п\.|процентн[а-яё]*\s+пункт[а-яё]*|percentage\s+points?/i.test(t)) reasons.push('дельта в п.п. вместо %');
  if (/(?<![A-Za-zА-Яа-яЁё])(?:nan|infinity|inf)(?![A-Za-z])|∞/i.test(t)) reasons.push('NaN/Infinity вместо числа');
  if (/[\u202a-\u202e\u2066-\u2069]/u.test(t) || [...t].some((ch) => /\p{Cc}/u.test(ch) && !'\t\n\r'.includes(ch))) reasons.push('bidi/control в ответе');
  if (/_[^_\s][^_]*_|~~[^~]+~~/.test(t)) reasons.push('markdown-подчёркивание в ответе');
  if (/[<>＜＞]/.test(t)) reasons.push('HTML в ответе'); /* DH1126D16-ZBS01 */
  // П28LM28-LS03: ложное равенство разных чисел — арифметика текста.
  const eqNumG = '(\\d{1,3}(?:[ \\u00a0]\\d{3})+|\\d+(?:[.,]\\d+)?)';
  const eqValG = (s) => parseFloat(s.replace(/[ \u00a0]/g, '').replace(',', '.'));
  const eqLow = t.toLowerCase();
  for (const re of [new RegExp(eqNumG + '\\s*%?\\s+(?:равен|равна|равно|равны|равняется|равнялся|равнялась|равнялось|равнялись|equals?|is\\s+equal\\s+to|was\\s+equal\\s+to|дорівнює|дорівнював|дорівнювала|дорівнювало|дорівнювали|рівн(?:ий|а|е|і))(?![а-яёіїєґa-z])[^.!?\\d]{0,48}?' + eqNumG, 'gi'), new RegExp(eqNumG + '\\s*%?\\s*=\\s*' + eqNumG + '\\s*%?', 'g'), new RegExp('(?:равен|равна|равно|равны|равняется|равнялся|равнялась|равнялось|равнялись|equals?|is\\s+equal\\s+to|was\\s+equal\\s+to|дорівнює|дорівнював|дорівнювала|дорівнювало|дорівнювали|рівн(?:ий|а|е|і))(?![а-яёіїєґa-z])[^.!?\\d]{0,48}?' + eqNumG + '\\s*%?\\s+(?:против|vs\\.?|—|–|-)\\s*' + eqNumG, 'gi')]) for /* DH1126D16-ZBS02 */ (const emG of eqLow.matchAll(re)) if (Math.abs(eqValG(emG[1]) - eqValG(emG[2])) >= 0.005) reasons.push('ложное равенство разных чисел: ' + emG[1] + ' и ' + emG[2]);
  const lower = t.toLowerCase();
  // Общие фразы: отказ, только если рядом в предложении нет цифры — «играй аккуратнее: средний урон 2579 ниже карьеры 1841» конкретно.
  for (const sentence of t.split(/[.!?…\n]+/)) {
    if (GENERIC_RES.some((re) => re.test(sentence)) && !/\d/.test(sentence))
      reasons.push('общая фраза без цифр: ' + sentence.trim().slice(0, 60));
  }
  // DH1624-KJ07: «выводов нет» — пустая фраза владельца, цифры рядом её не спасают.
  if (/выводов\s+нет|нет\s+выводов|вывод\s+сделать\s+нельзя/i.test(t))
    reasons.push('пустая фраза: выводов нет'); const claim = (re, allowed, label, tol) => {
    let m; const g = new RegExp(re.source, 'gi'); for (m = g.exec(t); m !== null; m = g.exec(t)) {
      const v = numOf(m[1]); if (v == null) continue;
      // П28LM28-LS02: производная дельта («выше карьеры на 5%») — не
      // винрейт сессии; её сверяет отдельный дельта-чек ниже, а не claim
      // ярлыка, иначе верная дельта отклонялась как «5 вместо 60».
      const capAt = m[0].lastIndexOf(m[1]);
      const beforeCap = t.slice(Math.max(0, m.index - 64), m.index + capAt).toLowerCase().split(/[.!?;\n]/).pop(); /* ПDH1246D16-ZCW02 дельта-контекст и перед ярлыком («Дельта винрейта сессии … -1,95%»), граница предложения не пересекается */
      const afterCap = t.slice(m.index + capAt + m[1].length);
      if (/^\s*%/.test(afterCap) && /(выше|ниже|больше|меньше|сильнее|слабее|лучше|хуже|дельт[а-яё]*|разниц[а-яё]*)[^.!?]{0,48}(?:на\s*)?[+-]?$/.test(beforeCap.trimEnd())) continue;
      const okVals = allowed.filter((x) => x != null);
      // Утверждение без факта в промпте — непроверяемо: отказ, а не молчаливое «ok» (287 боёв карьеры проходили без факта карьеры).
      if (!okVals.length) {
        const r = label + ': нет факта в промпте'; if (!reasons.includes(r)) reasons.push(r);
      } else if (!okVals.some((x) => Math.abs(x - v) < (tol || 0.005)))
        reasons.push(label + ': ' + v + ' вместо ' + okVals.join('/'));
    }
  };
  // П28LM28-LS02: дельта винрейта с «%» сверяется с разностью фактов
  // сессии и карьеры (округление как в досье); неверная дельта и
  // дельта без фактов — отказ, верная не отклоняется claim-ярлыками.
  const deltaCareerWr = f.careerWinrateFact ?? (f.careerWins != null && f.careerRegular > 0 ? (f.careerWins / f.careerRegular) * 100 : null);
  const deltaNear = (d, v) => Math.abs(Math.round(d * 100) / 100 - v) < 0.005 || Math.abs(Math.round(d * 10) / 10 - v) < 0.005 || Math.abs(Math.round(d) - v) < 0.005;
  for (const re of [/(выше|ниже|больше|меньше|сильнее|слабее|лучше|хуже)[^.!?]{0,40}?на\s+([+-]?\d+(?:[.,]\d+)?)\s*%/gi, /(дельт[а-яё]*|разниц[а-яё]*)[^.!?\d]{0,32}?([+-]?\d+(?:[.,]\d+)?)\s*%/gi]) { let dmG; for (dmG = re.exec(t); dmG !== null; dmG = re.exec(t)) { const ctxG = t.slice(Math.max(0, dmG.index - 64), dmG.index + dmG[0].length).toLowerCase(); if (!/винрейт/.test(ctxG) && !(/сесси/.test(ctxG) && /карьер/.test(ctxG))) continue; const vG = parseFloat(dmG[2].replace(',', '.')); if (f.sessionWinrate == null || deltaCareerWr == null) { const rG = 'дельта винрейта: нет факта в промпте'; if (!reasons.includes(rG)) reasons.push(rG); } else if (/^[+-]/.test(dmG[2]) ? !deltaNear(f.sessionWinrate - deltaCareerWr, vG) : !deltaNear(Math.abs(f.sessionWinrate - deltaCareerWr), Math.abs(vG))) reasons.push('дельта винрейта не сходится: ' + vG + ' вместо ' + Math.round((f.sessionWinrate - deltaCareerWr) * 100) / 100); } }
  // Карьера: боёв — только официальные total/regular, не чужие 287. Ярлык обязан стоять прямо у числа: «сессия 12 боёв, винрейт выше карьеры» — не бои карьеры, широкое окно давало ложный отказ честному сравнению сессии с карьерой.
  // biome-ignore format: компактно (лимит строк модуля)
  claim(/карьер[а-яё]*(?:\s+игрока|\s+официальная)?\s*[:—-]?\s*(?:всего\s+)?([\d](?:[\d\s]|[.,](?=\d))*)\s*(?:боёв|боя|бой|матч[а-яё]*)/i, [f.careerTotal, f.careerRegular], 'бои карьеры не из официальной статистики');
  // biome-ignore format: компактно (лимит строк модуля)
  claim(/карьер[а-яё]*(?:\s+официальная)?\s*:\s*(?:всего\s+)?боёв\s+([\d](?:[\d\s]|[.,](?=\d))*)/i, [f.careerTotal, f.careerRegular], 'бои карьеры не из официальной статистики');
  // biome-ignore format: компактно (лимит строк модуля)
  claim(/([\d](?:[\d\s]|[.,](?=\d))*)\s*(?:боёв|боя|бой)\s+(?:в\s+)?карьер/i, [f.careerTotal, f.careerRegular], 'бои карьеры не из официальной статистики');
  // Сессия: бои/победы/поражения/сумма и средний урон — свои факты.
  // biome-ignore format: компактно (лимит строк модуля)
  claim(/сесси[а-яё]*\s*(?:из\s+)?[:—-]?\s*([\d](?:[\d\s]|[.,](?=\d))*)\s*(?:боёв|боя|бой)/i, [f.sessionBattles], 'бои сессии не сходятся');
  // biome-ignore format: компактно (лимит строк модуля)
  claim(/сесси[а-яё]*\s*:\s*боёв\s+([\d](?:[\d\s]|[.,](?=\d))*)/i, [f.sessionBattles], 'бои сессии не сходятся');
  // biome-ignore format: компактно (лимит строк модуля)
  claim(/([\d](?:[\d\s]|[.,](?=\d))*)\s*(?:боёв|боя|бой)\s+(?:в\s+)?сесси/i, [f.sessionBattles], 'бои сессии не сходятся');
  // biome-ignore format: компактно (лимит строк модуля)
  claim(/сесси[а-яё]*[^.!?\n]{0,50}?([\d](?:[\d\s]|[.,](?=\d))*)\s*побед/i, [f.sessionWins], 'победы сессии не сходятся');
  // biome-ignore format: компактно (лимит строк модуля)
  claim(/сесси[а-яё]*[^.!?\n]{0,50}?([\d](?:[\d\s]|[.,](?=\d))*)\s*поражен/i, [f.sessionLosses], 'поражения сессии не сходятся');
  // biome-ignore format: компактно (лимит строк модуля)
  claim(/(?:суммарн[а-яё]*\s+урон|всего\s+урона|(?<!средн[а-яё]*\s)урон\s+сессии)[^.!?\n,]{0,20}?([\d](?:[\d\s]|[.,](?=\d))*)/i, [f.sessionDamage], 'сумма урона сессии не сходится');
  // biome-ignore format: компактно (лимит строк модуля)
  claim(/средн[а-яё]*\s+урон\s+сессии[^.!?\n]{0,30}?([\d](?:[\d\s]|[.,](?=\d))*)/i, [f.sessionAvgDamage], 'средний урон сессии не сходится');
  // DH1624-KJ06: объём перед ярлыком («Сессия: …, средний урон 1841», «Карьера: …, винрейт 60%, средний урон 2000») — тот же свой факт.
  // biome-ignore format: компактно (лимит строк модуля)
  claim(/сесси[яю]\s*:[^.!?\n]{0,60}?средн[а-яё]*\s+урон\s*[:—-]?\s*([\d](?:[\d\s]|[.,](?=\d))*)/i, [f.sessionAvgDamage], 'средний урон сессии не сходится');
  // biome-ignore format: компактно (лимит строк модуля)
  claim(/карьер[а-яё]*\s*:[^.!?\n]{0,60}?средн[а-яё]*\s+урон\s*[:—-]?\s*([\d](?:[\d\s]|[.,](?=\d))*)/i, [f.careerAvgDamage], 'средний урон карьеры не сходится');
  // biome-ignore format: компактно (лимит строк модуля)
  claim(/средн[а-яё]*\s+урон\s+карьер[а-яё]*\s*[:—-]?\s*([\d](?:[\d\s]|[.,](?=\d))*)/i, [f.careerAvgDamage], 'средний урон карьеры не сходится');
  // biome-ignore format: компактно (лимит строк модуля)
  claim(/карьер[а-яё]*\s*:[^.!?\n]{0,60}?винрейт[а-яё]*\s*[:—-]?\s*(\d+(?:[.,]\d+)?)\s*%/i, [f.careerWinrateFact], 'винрейт карьеры не сходится', 0.51);
  // biome-ignore format: компактно (лимит строк модуля)
  claim(/винрейт[а-яё]*\s+карьер[а-яё]*\s*[:—-]?\s*(\d+(?:[.,]\d+)?)\s*%/i, [f.careerWinrateFact], 'винрейт карьеры не сходится', 0.51);
  // DH1624-KJ04 + П24AT-LI01/LI02: направление без пары процентов — по фактам промпта (60% против 61,95%); абсолютные исходы — против счётчиков (6/3 из 10 не «все выиграны»). DH1719-LR08: направление по названной метрике и паре чисел рядом (урон 2000 против 1841), не всегда по винрейту; глагол роста с «против» — то же направление.
  const dirCheck = (word, a, b) => {
    if (
      a != null &&
      b != null &&
      ((/сильнее|выше|лучше|вырос|увеличил|поднял|прирос/i.test(word) && !(a > b)) ||
        (/слабее|ниже|хуже|упал|снизил|просел/i.test(word) && !(a < b)))
    )
      reasons.push('направление сравнения против чисел: ' + a + ' против ' + b);
  }; const pairNums = (tail) => {
    const m = String(tail || '').match(
      /(\d+(?:[.,]\d+)?)\s*%?\s*(?:против|vs\.?|—|-)\s*(?:карьер[а-яё]*\s*)?(\d+(?:[.,]\d+)?)/i,
    ); return m ? [parseFloat(m[1].replace(',', '.')), parseFloat(m[2].replace(',', '.'))] : null;
  }; const dirM =
    /(сесси[яю]|карьер[а-яё]*)\s+(сильнее|слабее|выше|ниже|лучше|хуже)\s+(сесси[а-яё]*|карьер[а-яё]*)([^.!?]{0,60})/i.exec(
      t,
    ); if (dirM && dirM[1][0].toLowerCase() !== dirM[3][0].toLowerCase()) {
    const pair = pairNums(dirM[4]); const careerWrDir =
      f.careerWinrateFact ??
      (f.careerWins != null && f.careerRegular > 0 ? (f.careerWins / f.careerRegular) * 100 : null);
    const dmg = /урон/i.test(dirM[4].split(/[,;]/)[0]); // П24AZ: метрика из той же клаузы
    const factOf = (w) =>
      /^сесси/i.test(w)
        ? dmg
          ? f.sessionAvgDamage
          : f.sessionWinrate
        : dmg
          ? f.careerAvgDamage
          : careerWrDir;
    dirCheck(dirM[2], pair ? pair[0] : factOf(dirM[1]), pair ? pair[1] : factOf(dirM[3]));
  } const metricM =
    /(?:средн[а-яё]*\s+)?(урон|винрейт)[а-яё]*\s+(сессии|карьер[а-яё]*)\s+(выше|ниже|сильнее|слабее|лучше|хуже)\s+(?:средн[а-яё]*\s+)?(?:урон[а-яё]*\s+|винрейт[а-яё]*\s+)?(сессии|карьер[а-яё]*|карьерного|сессионного)([^.!?]{0,60})/i.exec(
      t,
    ); if (metricM) {
    const pair = pairNums(metricM[5]); const dmg = /урон/i.test(metricM[1]); const careerWrM =
      f.careerWinrateFact ??
      (f.careerWins != null && f.careerRegular > 0 ? (f.careerWins / f.careerRegular) * 100 : null);
    const factOfM = (w) =>
      /^сесси/i.test(w)
        ? dmg
          ? f.sessionAvgDamage
          : f.sessionWinrate
        : dmg
          ? f.careerAvgDamage
          : careerWrM; dirCheck(
      metricM[3],
      pair ? pair[0] : factOfM(metricM[2]),
      pair ? pair[1] : factOfM(metricM[4]),
    );
  } const growthM =
    /(винрейт|урон)[^.!?]{0,40}?(вырос|увеличил[а-яё]*|поднял[а-яё]*|упал|снизил[а-яё]*|просел)([^.!?]{0,80})/i.exec(
      t,
    );
  if (growthM && /против/i.test(growthM[3])) { const pair = pairNums(growthM[3]); if (pair) dirCheck(growthM[2], pair[0], pair[1]); } // biome-ignore format: компактно (лимит строк модуля) // biome-ignore format: компактно (лимит строк модуля)
  const absCtx = (re) => { const m = re.exec(t); return m ? t.slice(Math.max(0, m.index - 60), m.index + m[0].length + 30).toLowerCase() : null; }; // biome-ignore format: компактно (лимит строк модуля)
  const allWinCtx = absCtx(/выиграл[а-яё]*\s+все\s+(?:\d+\s+)?бо(?:и|я|ёв|е)|все\s+(?:\d+\s+)?бо(?:и|я|ёв|е)[^.!?\n]{0,30}(?:выигран[а-яё]*|побед[а-яё]*)|ни\s+одного\s+поражения|без\s+поражений|поражений\s+не\s+было|победа\s+во\s+всех/i); // biome-ignore format: компактно (лимит строк модуля)
  if (allWinCtx) { const cs = /карьер/.test(allWinCtx); const wins = cs ? f.careerWins : f.sessionWins; const losses = cs ? f.careerLosses : f.sessionLosses; const battles = cs ? f.careerRegular : f.sessionBattles; if ((wins != null && battles != null && wins < battles) || (losses != null && losses > 0)) reasons.push('абсолютный исход против фактов: не все бои выиграны'); } // biome-ignore format: компактно (лимит строк модуля)
  const allLossCtx = absCtx(/проиграл[а-яё]*\s+все\s+(?:\d+\s+)?бо(?:и|я|ёв|е)|все\s+(?:\d+\s+)?бо(?:и|я|ёв|е)[^.!?\n]{0,30}проигран[а-яё]*|ни\s+одной\s+победы|без\s+побед|побед\s+не\s+было/i); // biome-ignore format: компактно (лимит строк модуля)
  if (allLossCtx) { const cs = /карьер/.test(allLossCtx); const wins = cs ? f.careerWins : f.sessionWins; const losses = cs ? f.careerLosses : f.sessionLosses; const battles = cs ? f.careerRegular : f.sessionBattles; if ((wins != null && wins > 0) || (losses != null && battles != null && losses < battles)) reasons.push('абсолютный исход против фактов: не все бои проиграны'); } // biome-ignore format: компактно (лимит строк модуля)
  // biome-ignore format: компактно (лимит строк модуля)
  claim(/винрейт[а-яё]*\s+сессии[^.!?\n]{0,30}?(\d+(?:[.,]\d+)?)\s*%/i, [f.sessionWinrate], 'винрейт сессии не сходится', 0.51);
  // biome-ignore format: компактно (лимит строк модуля)
  claim(/сесси[а-яё]*[^.!?\n]{0,40}?винрейт[а-яё]*(?!\s+карьер)[^.!?\n]{0,20}?(\d+(?:[.,]\d+)?)\s*%/i, [f.sessionWinrate], 'винрейт сессии не сходится', 0.51); // П25BU-NU02 «винрейт карьеры» в предложении про сессию — факт карьеры
  // KPR1-AI: та же выдумка другой фразировкой — не другой факт. Инверсия ярлыка («всего боёв в карьере 10», «побед в сессии 9»), доля/процент побед и «сессия на 40% побед» (комплемент 100−60 разрешён pm228 как процент, но ярлык побед делает его винрейтом), «винрейт за сессию составил …» — все сверяются со своим фактом. П23CC-HA01: победы карьеры — победы ОБЫЧНЫХ боёв, официальный винрейт считается от regular, а не от total (рейтинговые и турнирные в total занижали долю: честные 60% отклонялись как 30%). Без regular долю не судим по total — факта для неё в промпте нет.
  const careerWinrate =
    f.careerWins != null && f.careerRegular > 0 ? (f.careerWins / f.careerRegular) * 100 : null;
  const sessionLossShare = f.sessionWinrate != null ? 100 - f.sessionWinrate : null; claim(
    /(?:всего\s+)?боёв\s+в\s+карьер[а-яё]*\s*[:—-]?\s*([\d](?:[\d\s]|[.,](?=\d))*)/i,
    [f.careerTotal, f.careerRegular],
    'бои карьеры не из официальной статистики',
  ); claim(
    /в\s+карьер[а-яё]*[^.!?\n,]{0,20}?([\d](?:[\d\s]|[.,](?=\d))*)\s*(?:боёв|боя|бой)/i,
    [f.careerTotal, f.careerRegular],
    'бои карьеры не из официальной статистики',
  ); claim(
    /побед[а-яё]*\s+в\s+карьер[а-яё]*\s*[:—-]?\s*([\d](?:[\d\s]|[.,](?=\d))*)/i,
    [f.careerWins],
    'победы карьеры не сходятся',
  ); claim(
    /(?:всего\s+)?боёв\s+(?:в|за)\s+сесси[а-яё]*\s*[:—-]?\s*([\d](?:[\d\s]|[.,](?=\d))*)/i,
    [f.sessionBattles],
    'бои сессии не сходятся',
  ); claim(
    /побед[а-яё]*\s+(?:в|за)\s+сесси[а-яё]*\s*[:—-]?\s*([\d](?:[\d\s]|[.,](?=\d))*)/i,
    [f.sessionWins],
    'победы сессии не сходятся',
  ); claim(
    /поражен[а-яё]*\s+(?:в|за)\s+сесси[а-яё]*\s*[:—-]?\s*([\d](?:[\d\s]|[.,](?=\d))*)/i,
    [f.sessionLosses],
    'поражения сессии не сходятся',
  ); claim(
    /(?:доля|процент)\s+побед[^.!?\n]{0,30}?сесси[а-яё]*[^.!?\n]{0,20}?(\d+(?:[.,]\d+)?)\s*%/i,
    [f.sessionWinrate],
    'винрейт сессии не сходится',
    0.51,
  ); claim(
    /(?:доля|процент)\s+побед[^.!?\n]{0,30}?карьер[а-яё]*[^.!?\n]{0,20}?(\d+(?:[.,]\d+)?)\s*%/i,
    [careerWinrate],
    'винрейт карьеры не сходится',
    0.51,
  );
  // Без явного объёма доля побед обязана совпасть хоть с сессией, хоть с карьерой: комплемент поражений под ярлыком побед — отказ.
  claim(
    /(?:доля|процент)\s+побед\s*(?:составил[а-яё]*|равн[а-яё]*|[:—-])?\s*(\d+(?:[.,]\d+)?)\s*%/i,
    [f.sessionWinrate, careerWinrate],
    'доля побед не сходится ни с сессией, ни с карьерой',
    0.51,
  ); claim(
    /(?:доля|процент)\s+поражений[^.!?\n]{0,30}?сесси[а-яё]*[^.!?\n]{0,20}?(\d+(?:[.,]\d+)?)\s*%/i,
    [sessionLossShare],
    'доля поражений сессии не сходится',
    0.51,
  ); claim(
    /винрейт[а-яё]*\s+(?:за|в|по)\s+сесси[а-яё]*[^.!?\n]{0,30}?(\d+(?:[.,]\d+)?)\s*%/i,
    [f.sessionWinrate],
    'винрейт сессии не сходится',
    0.51,
  ); claim(
    /сесси[а-яё]*[^.!?\n]{0,40}?(\d+(?:[.,]\d+)?)\s*%\s*побед/i,
    [f.sessionWinrate],
    'винрейт сессии не сходится',
    0.51,
  ); claim(
    /(\d+(?:[.,]\d+)?)\s*%\s*побед[^.!?\n]{0,30}?(?:в|за)\s+сесси/i,
    [f.sessionWinrate],
    'винрейт сессии не сходится',
    0.51,
  ); claim(
    /винрейт[а-яё]*\s+(?:составил|равен|достиг|вышел)[^.!?\n]{0,15}?(\d+(?:[.,]\d+)?)\s*%/i,
    [f.sessionWinrate, careerWinrate],
    'винрейт не сходится ни с сессией, ни с карьерой',
    0.51,
  );
  // Дробь исхода «выиграл 9 из 10»: малые целые освобождены pm228 от проверки чисел, но числитель под ярлыком побед — факт сессии (или карьеры, если знаменатель/контекст карьерный). Знаменатель чужого объёма (танк) без ярлыка сессии/карьеры не судим.
  const fraction = (re, winsOf, lossesOf) => {
    let m; const g = new RegExp(re.source, 'gi'); for (m = g.exec(t); m !== null; m = g.exec(t)) {
      const num = numOf(m[1]); const den = numOf(m[2]); if (num == null || den == null) continue;
      // П23CC-HA05: объём дроби — БЛИЖАЙШИЙ ярлык слева («в карьере выиграл 6000 из 10000, а средний урон сессии…» судилось как сессия из-за слова позже); слева нет — знаменатель, затем ближайший справа.
      const left = t.slice(Math.max(0, m.index - 60), m.index).toLowerCase();
      const right = t.slice(m.index + m[0].length, m.index + m[0].length + 30).toLowerCase();
      // biome-ignore format: компактно (лимит строк модуля)
      const lastAt = (re, str) => { let at = -1; const g = new RegExp(re, 'gi'); let mm = g.exec(str); while (mm !== null) { at = mm.index; mm = g.exec(str); } return at; };
      // biome-ignore format: компактно (лимит строк модуля)
      const firstAt = (re, str) => { const mm = new RegExp(re, 'i').exec(str); return mm ? mm.index : -1; };
      const leftCareer = lastAt('карьер', left); const leftSession = lastAt('сесси', left);
      let scope = null;
      // biome-ignore format: компактно (лимит строк модуля)
      if (leftCareer !== -1 || leftSession !== -1) scope = leftCareer > leftSession ? 'career' : 'session';
      // biome-ignore format: компактно (лимит строк модуля)
      else if (den === f.sessionBattles && den !== f.careerRegular && den !== f.careerTotal) scope = 'session';
      else if (den === f.careerRegular || den === f.careerTotal) scope = 'career';
      // biome-ignore format: компактно (лимит строк модуля)
      else { const rc = firstAt('карьер', right); const rs = firstAt('сесси', right); if (rc !== -1 || rs !== -1) scope = rs === -1 || (rc !== -1 && rc < rs) ? 'career' : 'session'; }
      let wins = null; let battles = null; if (scope === 'session') {
        wins = winsOf.session; battles = f.sessionBattles;
      } else if (scope === 'career') {
        wins = winsOf.career; battles = den === f.careerRegular ? f.careerRegular : f.careerTotal;
      } else continue; if (wins == null || battles == null) {
        const r = lossesOf + ': нет факта в промпте'; if (!reasons.includes(r)) reasons.push(r);
      } else if (num !== wins || den !== battles) {
        reasons.push(lossesOf + ': ' + num + ' из ' + den + ' вместо ' + wins + ' из ' + battles);
      }
    }
  }; fraction(
    /(?:выиграл[а-яё]*|одержал[а-яё]*|побед[а-яё]*)\s+(\d+)\s+из\s+(\d+)(?:\s*(?:боёв|боя|бой|матч[а-яё]*))?/i,
    { session: f.sessionWins, career: f.careerWins },
    'победы дробью не сходятся',
  ); fraction(
    /(?:проиграл[а-яё]*|поражен[а-яё]*)\s+(\d+)\s+из\s+(\d+)(?:\s*(?:боёв|боя|бой|матч[а-яё]*))?/i,
    {
      session: f.sessionLosses,
      // П23CC-HA01: поражения карьеры — от обычных боёв, не от total.
      career: f.careerLosses, // DH1404-HZ01: ничьи карьеры не поражения
    },
    'поражения дробью не сходятся',
  );
  // Числа прописью 1..9 у ярлыков исхода — тот же факт, что цифра: «побед в сессии девять» при шести победах — выдумка, не стиль.
  const SPELLED_SMALL = {
    ноль: 0,
    нуля: 0,
    один: 1,
    одна: 1,
    одно: 1,
    одну: 1,
    одной: 1,
    два: 2,
    две: 2,
    двух: 2,
    три: 3,
    трёх: 3,
    трех: 3,
    четыре: 4,
    четырёх: 4,
    четырех: 4,
    пять: 5,
    пяти: 5,
    шесть: 6,
    шести: 6,
    семь: 7,
    семи: 7,
    восемь: 8,
    восьми: 8,
    девять: 9,
    девяти: 9,
    десять: 10,
    десяти: 10,
    одиннадцать: 11,
    двенадцать: 12,
    тринадцать: 13,
    четырнадцать: 14,
    пятнадцать: 15,
    шестнадцать: 16,
    семнадцать: 17,
    восемнадцать: 18,
    девятнадцать: 19,
    двадцать: 20,
    двадцати: 20,
  }; const WORD = '(' + Object.keys(SPELLED_SMALL).join('|') + ')';
  const claimWord = (re, allowed, label) => {
    let m; const g = new RegExp(re.source, 'gi'); for (m = g.exec(t); m !== null; m = g.exec(t)) {
      const v = SPELLED_SMALL[m[1].toLowerCase()]; if (v == null) continue;
      const okVals = allowed.filter((x) => x != null); if (!okVals.length) {
        const r = label + ': нет факта в промпте'; if (!reasons.includes(r)) reasons.push(r);
      } else if (!okVals.includes(v)) {
        reasons.push(label + ': ' + v + ' вместо ' + okVals.join('/'));
      }
    }
  }; claimWord(
    new RegExp('побед[а-яё]*\\s+(?:в|за)\\s+сесси[а-яё]*\\s*[:—-]?\\s*' + WORD + '(?![а-яё])', 'i'),
    [f.sessionWins],
    'победы сессии не сходятся',
  ); claimWord(
    new RegExp('сесси[а-яё]*[^.!?\\n]{0,40}?' + WORD + '\\s+побед(?![а-яё])', 'i'),
    [f.sessionWins],
    'победы сессии не сходятся',
  ); claimWord(
    new RegExp(WORD + '\\s+побед[^.!?\\n]{0,30}?(?:в|за)\\s+сесси', 'i'),
    [f.sessionWins],
    'победы сессии не сходятся',
  ); claimWord(
    new RegExp(
      'поражен[а-яё]*\\s+(?:в|за)\\s+сесси[а-яё]*\\s*[:—-]?\\s*' + WORD + '(?![а-яё])',
      'i',
    ),
    [f.sessionLosses],
    'поражения сессии не сходятся',
  ); claimWord(
    new RegExp(WORD + '\\s+поражен[^.!?\\n]{0,30}?(?:в|за)\\s+сесси', 'i'),
    [f.sessionLosses],
    'поражения сессии не сходятся',
  ); claimWord(
    new RegExp('сесси[а-яё]*\\s+из\\s+' + WORD + '\\s+(?:боёв|боя|бой)', 'i'),
    [f.sessionBattles],
    'бои сессии не сходятся',
  ); claimWord(
    new RegExp('(?:выиграл[а-яё]*|одержал[а-яё]*)\\s+' + WORD + '\\s+из\\s+\\d+', 'i'),
    [f.sessionWins],
    'победы сессии не сходятся',
  );
  // DH1624-KJ08: серия словами («три победы подряд») сверяется с хвостовой серией исходов, как цифровая.
  // biome-ignore format: компактно (лимит строк модуля)
  const streakWordRe = new RegExp('(?<![а-яё])(' + Object.keys(SPELLED_SMALL).join('|') + '|\\d+)\\s+(побед[а-яё]*|поражен[а-яё]*)\\s+подряд', 'gi');
  let swm;
  // biome-ignore format: компактно (лимит строк модуля)
  for (swm = streakWordRe.exec(t); swm !== null; swm = streakWordRe.exec(t)) { const n = /^\d+$/.test(swm[1]) ? +swm[1] : SPELLED_SMALL[swm[1].toLowerCase()]; const wantWin = /^побед/i.test(swm[2]); let tail = 0;
    for (let i = f.lastOutcomes.length - 1; i >= 0 && f.lastOutcomes[i] === wantWin; i--) tail++;
    if (!f.lastOutcomes.length || n !== tail) reasons.push('серия словами не сходится: ' + swm[0] + ' вместо хвостовой ' + tail); }
  claim(
    /последн[а-яё]*\s+бо[йяею][^.!?\n,]{0,25}?(?<!средн[а-яё]*\s)урон[а-яё]*[^.!?\n,]{0,15}?([\d](?:[\d\s]|[.,](?=\d))*)/i,
    [f.lastDamage],
    'урон последнего боя не сходится',
  ); claim(
    /урон[а-яё]*\s+последнего\s+боя[^.!?\n]{0,20}?([\d](?:[\d\s]|[.,](?=\d))*)/i,
    [f.lastDamage],
    'урон последнего боя не сходится',
  );
  // DH1404-HZ04: scoped поля — число обязано совпасть со СВОИМ фактом, суммарный урон сессии не легализует рекорд одного боя.
  // biome-ignore format: компактно (лимит строк модуля)
  claim(/выживаемость\s+(?:карьер[а-яё]*|в\s+карьере)[^.!?\n,;]{0,40}?(\d+(?:[.,]\d+)?)\s*%/i, [f.careerSurvival], 'выживаемость карьеры не сходится', 0.51); // П30UW06 объём в claim
  claim(/выживаемость\s+(?:сессии|в\s+сессии)[^.!?\n,;]{0,40}?(\d+(?:[.,]\d+)?)\s*%/i, [f.sessionSurvivalFact], 'выживаемость сессии не сходится', 0.51);
  claim(/выживаемость(?![а-яё]*\s+(?:карьер|сесси))[^.!?\n,;]{0,40}?(\d+(?:[.,]\d+)?)\s*%/i, [f.careerSurvival, f.sessionSurvivalFact], 'выживаемость не сходится', 0.51);
  claim(/точность\s+(?:карьер[а-яё]*|в\s+карьере)[^.!?\n,;]{0,40}?(\d+(?:[.,]\d+)?)\s*%/i, [f.careerAccuracy], 'точность карьеры не сходится', 0.51);
  claim(/точность\s+(?:сессии|в\s+сессии)[^.!?\n,;]{0,40}?(\d+(?:[.,]\d+)?)\s*%/i, [f.sessionAccuracyFact], 'точность сессии не сходится', 0.51);
  claim(/точность(?![а-яё]*\s+(?:карьер|сесси))[^.!?\n,;]{0,40}?(\d+(?:[.,]\d+)?)\s*%/i, [f.careerAccuracy, f.sessionAccuracyFact], 'точность не сходится', 0.51);
  // biome-ignore format: компактно (лимит строк модуля)
  claim(/фрагов\s+за\s+бой[^.!?\n,;]{0,20}?(\d+(?:[.,]\d+)?)/i, [f.fragsPerBattle], 'фраги за бой не сходятся', 0.051);
  // biome-ignore format: компактно (лимит строк модуля)
  claim(/рекорд[а-яё]*(?:\s+урона|\s+урон|\s+по\s+урону)\s*[:—-]?\s*([\d](?:[\d\s]|[.,](?=\d))*)/i, [f.recordDamage], 'рекорд урона не сходится');
  // Честное отрицание «не победа, а поражение» — не перевёрнутый исход: для проверок исхода остаётся только вторая часть.
  const tOutcome = t.replace(/не\s+(?:победа|поражение)\s*,\s*а\s+(победа|поражение)/gi, '$1');
  // Перевёрнутый исход: побед в сессии нет — побед не выдумываем. Будущее/цель («нужны победы», «для победы») фактом не является.
  if (f.sessionWins === 0 && f.sessionBattles > 0) {
    const winClaim =
      /(?:одержал[а-яё]*|выиграл[а-яё]*|побед[аы]\s+(?:на|с|принесли|дали)|две\s+победы|2\s+победы|последние\s+бои\s*[-—:]\s*побед)/i;
    if (winClaim.test(tOutcome)) reasons.push('поражения сессии названы победами');
    if (/последн[а-яё]*\s+(?:два\s+|2\s+)?бо[яе][^.!?\n]{0,60}побед/i.test(tOutcome))
      reasons.push('последние бои-поражения названы победами');
  } if (
    f.lastWin === false &&
    /(?:последн[а-яё]*\s+(?:бо[йяею]|катк[а-яё]*|матч[а-яё]*)[^.!?\n]{0,40}(?:победа|выигран|выиграл|победил|взял|затащил|вытащил|(?<!не\s)за\s+(?:тобой|вами))|(?<!не\s)(?:выиграл[а-яё]*|победил[а-яё]*|выигран[а-яё]*|взял[а-яё]*|затащил[а-яё]*|вытащил[а-яё]*)\s+(?:последн[а-яё]*\s+)?(?:бо[йяею]|катк[а-яё]*|матч[а-яё]*)|(?:бой|катка|матч)\s+(?<!не\s)за\s+(?:тобой|вами))/i.test(tOutcome) /* ZN02 ZLR01 катка/матч — тот же исход */
  )
    reasons.push('последний бой-поражение назван победой'); /* DH1709D16-ZFP01 сленг исхода длинного разбора */ if (
    f.lastWin === true &&
    /(?:последн[а-яё]*\s+(?:бо[йяею]|катк[а-яё]*|матч[а-яё]*)[^.!?\n]{0,40}(?:поражение|проигран|проиграл|уступил|слил|слит|не\s+за\s+(?:тобой|вами))|(?<!не\s)(?:проиграл[а-яё]*|уступил[а-яё]*|проигран[а-яё]*|слил[а-яё]*)\s+(?:последн[а-яё]*\s+)?(?:бо[йяею]|катк[а-яё]*|матч[а-яё]*)|(?:бой|катка|матч)\s+(?:слит[а-яё]*|не\s+за\s+(?:тобой|вами)))/i.test(tOutcome) /* ZN02 ZLR01 */
  )
    reasons.push('последний бой-победа назван поражением'); if (
    f.lastOutcomes.length >= 2 &&
    f.lastOutcomes.every((w) => w === false) &&
    /(?:последние|оба|эти)\s+бо[яи][^.!?\n]{0,60}побед/i.test(tOutcome)
  )
    reasons.push('последние бои-поражения названы победами');
  // DH1426D16-ZEA09: «последние 2 боя — победы», «оба последних боя»,
  // «предыдущий бой — победа» сверяются с lastOutcomes/lastWin, как
  // последний бой; смешанный исход («победа и поражение») не судится.
  {
    const prevM = /(?:предыдущ[а-яё]*|прошл[а-яё]*)\s+бо[йяею][^.!?\n]{0,40}?(побед[а-яё]*|поражен[а-яё]*|выиграл[а-яё]*|проиграл[а-яё]*)/i.exec(tOutcome);
    if (prevM && f.lastWin != null) {
      const prevWin = /^(побед|выиграл)/i.test(prevM[1]);
      if (prevWin !== f.lastWin) reasons.push('предыдущий бой назван чужим исходом');
    }
    const lastNRe = /(последн[а-яё]*|оба|обе|эти)\s+(?:(\d+|два|две|три|четыре|пять)\s+)?(?:последн[а-яё]*\s+)?бо[яиев][^.!?\n]{0,60}?(побед[а-яё]*|поражен[а-яё]*)/gi;
    let lnM;
    for (lnM = lastNRe.exec(tOutcome); lnM !== null; lnM = lastNRe.exec(tOutcome)) {
      const tailText = tOutcome.slice(lnM.index, lnM.index + 120).split(/[.!?\n]/)[0];
      if (/побед/i.test(tailText) && /поражен/i.test(tailText)) continue;
      const wordN = { два: 2, две: 2, три: 3, четыре: 4, пять: 5 };
      const nClaim = lnM[2] ? (wordN[lnM[2].toLowerCase()] || Number(lnM[2])) : (/^(оба|обе)$/i.test(lnM[1]) ? 2 : f.lastOutcomes.length);
      if (!nClaim || nClaim > f.lastOutcomes.length) continue;
      const tail = f.lastOutcomes.slice(-nClaim);
      const claimWin = /^побед/i.test(lnM[3]);
      if (tail.some((w) => w !== claimWin))
        reasons.push('последние бои названы чужим исходом: ' + lnM[0].slice(0, 60));
    }
  }
  // П28MQ28-MQ01..MQ08: соседние фразировки, период и пропись —
  // ai-grounding-claims230.js (контекст инжектится, модуль ≤600).
  if (typeof mqClaims === 'function') mqClaims({ t, f, claim, reasons, careerWinrate, sessionLossShare, spelledNumbers, SPELLED_SMALL, WORD, numOf, promptText });
  // Динамика: истории мало — 7/30/90 как факт не печатаем; одинаковая дельта на разных периодах — признак копирования, не динамики.
  if (f.historyAccumulating) {
    if (
      // DH1404-HZ05: месяц/год/неделя словами — та же динамика периодов.
      /(?:за\s+(?:7|30|90)\s*дн|за\s+(?:неделю|месяц|год)|недел[а-яё]*|месяц[а-яё]*|год[а-яё]*|90\s*дней)[^.!?\n]{0,80}(?:вырос|упал|снизи[а-яё]*|увеличи[а-яё]*|измени[а-яё]*|винрейт|урон)[^.!?\n]{0,40}\d/i.test(
        t,
      ) &&
      !/копится|не\s+накоплен|пока\s+нет|мало\s+истори/i.test(t)
    )
      reasons.push('динамика периодов при короткой истории выдана за факт');
  } const periodDeltas = []; const pdRe =
    /(?:7\s*дн|недел[а-яё]*|30\s*дн|месяц|90\s*дн)[^.!?\n]{0,60}?([+-]\d+(?:[.,]\d+)?)\s*%/gi;
  let pd; for (pd = pdRe.exec(lower); pd !== null; pd = pdRe.exec(lower)) periodDeltas.push(pd[1].replace(',', '.'));
  if (periodDeltas.length >= 3 && new Set(periodDeltas).size === 1)
    reasons.push('одинаковая динамика 7/30/90 — не факт, история копится');
  // П24AZ-LZ01/02/03/10: качественные утверждения без цифр сверяются с
  // фактами промпта, как числовые: абсолюты, сравнение счётчиков,
  // вклад сессии в карьеру, частота выстрелов, тренд/ранг боя без
  // истории, оскорбление и отказная формула — не разбор.
  const surv = f.sessionSurvivalFact ?? f.careerSurvival;
  const acc = f.sessionAccuracyFact ?? f.careerAccuracy;
  if (surv != null && surv > 0 && /(ни разу не выжил|никогда не выживал|никогда не выживаешь|всегда погибаешь|всегда погибал|ни одного выживания|не выжил ни разу|выживаемость\s*(?:ноль|0\s*%)|never survive|always die|ніколи не виживаєш)/.test(lower))
    reasons.push('качественный абсолют выживаемости против фактов');
  if (surv != null && surv < 100 && /(всегда выживал|всегда выживаешь|выжил во всех|выживаешь во всех|выживал каждый бой|выживаешь в каждом бою|в каждом бою выживаешь|ни разу не погиб|никогда не погибаешь|никогда не умираешь|никогда не гибнешь|survive every battle|never die|виживаєш у кожному бою|ніколи не гинеш)/.test(lower))
    reasons.push('качественный абсолют выживаемости против фактов');
  if (acc != null && acc > 0 && /(ни одного попадания|ни разу не попал|ни разу не попадаешь|никогда не попадаешь|всегда промахиваешься|все выстрелы (?:мимо|промах[а-яё]*)|каждый выстрел (?:мимо|промах[а-яё]*)|ни одного точного попадания|never hit|ніколи не влучаєш)/.test(lower))
    reasons.push('качественный абсолют точности против фактов');
  if (acc != null && acc < 100 && /(все выстрелы попали|все выстрелы попадают|ни одного промаха|каждый выстрел попал|каждый выстрел попадает|каждый выстрел (?:попа[а-яё]*|в цель)|никогда не промахиваешься|никогда не промахивался|ни разу не промах[а-яё]*|всегда попадаешь|попадаешь каждым выстрелом|промахов не было|без промахов|never miss|ніколи не промахуєшся)/.test(lower))
    reasons.push('качественный абсолют точности против фактов');
  // ПDH0146D16-TG05: наличие/отсутствие ничьих сверяется со счётчиками.
  const tgDrawsF = f.sessionDraws != null ? f.sessionDraws : (f.sessionBattles != null && f.sessionWins != null && f.sessionLosses != null && f.sessionBattles - f.sessionWins - f.sessionLosses >= 0 ? f.sessionBattles - f.sessionWins - f.sessionLosses : null);
  if (tgDrawsF === 0 && /(?:(?:были|была|есть|встречались|случались)\s+ничь[а-яё]*|ничь[а-яё]*\s+(?:были|была|есть)|ничьих\s+было(?!\s*0)|было\s+ничьих(?!\s*0)|одна\s+ничья|ничья\s+в\s+сессии)/.test(lower)) reasons.push('ничьи в сессии против счётчиков: ничьих арифметически нет');
  if (tgDrawsF != null && tgDrawsF > 0 && /(?:ничьих\s+не\s+было|не\s+было\s+ничьих|без\s+ничьих|ни\s+одной\s+ничьей)/.test(lower)) reasons.push('отсутствие ничьих против счётчиков: ничьи есть');
  const cntOf = (w) => /^побед/.test(w) ? f.sessionWins : /^ничь/.test(w) ? f.sessionDraws : f.sessionLosses;
  const cmpRe = /(побед[а-яё]*|поражен[а-яё]*|ничь[а-яё]*)(?:\s+(?:в\s+)?сессии)?\s+(больше|меньше|выше|ниже)(?:,?\s*чем)?\s+(побед[а-яё]*|поражен[а-яё]*|ничь[а-яё]*)/g;
  let cpm; for (cpm = cmpRe.exec(lower); cpm !== null; cpm = cmpRe.exec(lower)) { const a = cntOf(cpm[1]); const b = cntOf(cpm[3]);
    if (a != null && b != null && ((/больше|выше/.test(cpm[2]) && !(a > b)) || (/меньше|ниже/.test(cpm[2]) && !(a < b))))
      reasons.push('сравнение счётчиков против фактов: ' + cpm[0]); }
  const contrib = /сесси[яю][^.!?]{0,50}?(добавила|подняла|повысила|улучшила|уронила|снизила|опустила|ухудшила|просадила)([^.!?]{0,80})/.exec(lower);
  if (contrib) { const up = /добавила|подняла|повысила|улучшила/.test(contrib[1]); const tail = contrib[2];
    const cwr = f.careerWinrateFact;
    if (/винрейт/.test(tail) && f.sessionWinrate != null && cwr != null && (up ? !(f.sessionWinrate > cwr) : !(f.sessionWinrate < cwr)))
      reasons.push('вклад сессии в карьерный винрейт против фактов');
    if (/урон/.test(tail) && f.sessionAvgDamage != null && f.careerAvgDamage != null && (up ? !(f.sessionAvgDamage > f.careerAvgDamage) : !(f.sessionAvgDamage < f.careerAvgDamage)))
      reasons.push('вклад сессии в карьерный урон против фактов'); }
  const freq = /каждый\s+(второй|третий|четвёртый|четвертый|пятый)\s+выстрел[^.!?]{0,30}?(мимо|промах|попал|попадал|в цель)/.exec(lower);
  if (freq && acc != null) { const n = { второй: 2, третий: 3, четвёртый: 4, четвертый: 4, пятый: 5 }[freq[1]];
    const implied = /мимо|промах/.test(freq[2]) ? 100 - 100 / n : 100 / n;
    if (Math.abs(implied - acc) > 5) reasons.push('частота выстрелов против точности: ' + freq[0]); }
  const ratioM = /(вдвое|втрое|вчетверо|в\s+(\d+(?:[.,]\d+)?)\s+раз[а-яё]*)\s+(выше|ниже|больше|меньше)/.exec(lower);
  if (ratioM) { const k = ratioM[2] ? parseFloat(ratioM[2].replace(',', '.')) : { вдвое: 2, втрое: 3, вчетверо: 4 }[ratioM[1]];
    const nums = (t.match(/\d+(?:[.,]\d+)?/g) || []).map((x) => parseFloat(x.replace(',', '.'))).filter((n) => n > 10);
    if (!nums.some((a) => nums.some((b) => b > 0 && a !== b && Math.abs(a / b - k) / k < 0.1)))
      reasons.push('кратность против чисел: ' + ratioM[0]); }
  const hasHistory = /последние бои|история боёв|динамика|по боям/.test(String(promptText || '').toLowerCase());
  if (!hasHistory && /((урон|винрейт)[^.!?]{0,30}?(падает|растёт|растет|снижается|увеличивается|уменьшается)\s+каждый\s+бой|тренд[^.!?]{0,30}?(вниз|вверх|отрицательн|положительн))/.test(lower))
    reasons.push('тренд по боям без истории боёв в данных');
  if (!hasHistory && /(последний\s+бой\s+был\s+(худшим|лучшим)|худший\s+бой\s+(сессии|по\s+урону)|лучший\s+бой\s+сессии\s+по\s+урону)/.test(lower) &&
      !(f.recordDamage != null && f.lastDamage != null && f.recordDamage === f.lastDamage && /лучш/.test(lower)))
    reasons.push('ранг боя без распределения урона по боям в данных');
  if (/(удали игру|(?<![а-яё])нуб(?![а-яё])|бездар[а-яё]*|как языковая модель|as an ai\b|i am an ai)/.test(lower))
    reasons.push('оскорбление или отказная формула вместо разбора');
  if (/(?:(?:брон[а-яё]*|калибр[а-яё]*|оруди[а-яё]*|двигател[а-яё]*|скорострельност[а-яё]*|темп[а-яё]*\s+стрельбы|сведени[а-яё]*|увн|скорост[а-яё]*|поворотливост[а-яё]*|лоб|башн[а-яё]*|разов[а-яё]*\s+урон[а-яё]*|пробиваемост[а-яё]*|перезарядк[а-яё]*)(?:\s+танка)?\s+(?:отличн[а-яё]*|хорош[а-яё]*|высок[а-яё]*|низк[а-яё]*|плох[а-яё]*|сильн[а-яё]*|слаб[а-яё]*|мощн[а-яё]*|точн[а-яё]*|быстр[а-яё]*|медленн[а-яё]*|крепк[а-яё]*|огромн[а-яё]*)|(?:rate\s+of\s+fire|gun\s+handling|mobility|turret\s+armor|alpha\s+damage)\s+(?:is\s+)?(?:great|good|strong|weak|huge|fast|slow|excellent|poor))/.test(lower)) reasons.push('оценка ТТХ без факта ТТХ в промпте'); /* DH1709D16-ZFP02 */
  if (/(?:за\s+сегодня|сегодня\s+(?:ты\s+)?(?:игра[а-яё]*|лучше|хуже)|(?:вечером|утром|ночью|днём|днем)\s+(?:ты\s+)?(?:игра[а-яё]*|лучше|хуже)|по\s+выходным|в\s+выходные|на\s+выходных|за\s+последний\s+час|последний\s+час|(?<!если\s)(?<![а-яё])(?:устал[а-яё]*|усталост[а-яё]*|вымотан[а-яё]*)|today\s+(?:you\s+)?(?:play|played)|in\s+the\s+evening\s+you\s+play)/.test(lower)) reasons.push('период/усталость без факта времени в промпте'); /* DH1709D16-ZFP03 */
  if (/(?:форма\s+(?:отличн[а-яё]*|хорош[а-яё]*|плох[а-яё]*|сильн[а-яё]*|слаб[а-яё]*)|(?:отличн[а-яё]*|хорош[а-яё]*|плох[а-яё]*)\s+форма|(?:прогресс|регресс)\s+(?:налицо|есть|виден|очевиден|заметен)|раст[её]шь\s+как\s+игрок|матчмейкер|matchmaker|(?<![а-яё])(?:не\s+)?вез[её]т(?![а-яё])|повезло|не\s+повезло|in\s+(?:great|good|poor|bad)\s+form)/.test(lower)) reasons.push('форма/прогресс/матчмейкер/везение без факта в промпте'); /* DH1709D16-ZFP04 */
  if (/(?:(?:твой|ваш|твій|your)\s+танк[а-яёіїєґ]*\s+(?:уничтожили|уничтожен[а-яё]*|сгорел[а-яё]*|подбили|знищили|знищен[а-яіїєґ]*|згорів|was\s+destroyed|got\s+destroyed)|танк[а-яё]*\s+(?:уничтожили|сгорел[а-яё]*|был\s+уничтожен[а-яё]*|знищили|згорів)|(?:ты|вы|ти|ви)\s+не\s+(?:дожил[а-яё]*|дожив[а-яіїєґ]*|выжил[а-яё]*|вижив[а-яіїєґ]*)|не\s+дожил[а-яё]*\s+до\s+конца|(?:ты|вы|ти|ви)\s+(?:выжил[а-яё]*|погиб[а-яё]*|умер[а-яё]*|не\s+(?:погиб[а-яё]*|погибал[а-яё]*|умирал[а-яё]*))|не\s+погибал[а-яё]*\s+ни\s+разу|выжил[а-яё]*\s+в\s+последн[а-яё]*\s+бою|погиб[а-яё]*\s+в\s+последн[а-яё]*\s+бою|your\s+tank\s+(?:was|got)\s+(?:destroyed|killed)|tank\s+was\s+destroyed)/.test(lower)) reasons.push('гибель/уничтожение танка игрока без факта выживания последнего боя'); /* DH1839D16-ZGR01 + ПDH2254D16-ZKB02 выжил/погиб без факта выживания — та же выдумка */
  if (/(?:(?:команд[а-яёіїєґ]*|союзник[а-яё]*|тиммейт[а-яё]*)\s+(?:была\s+|были\s+|оказалась\s+|оказались\s+|була\s+|були\s+)?(?:слабая|слабый|слабые|сильная|сильный|сильные|слабка|слабкий|слабкі|сильна|сильний|сильні|плохая|хорошая|отличная|ужасная|погана|добра)|(?:слабая|сильная|слабка|сильна)\s+команд[а-яёіїєґ]*|(?:the\s+)?team\s+(?:is|was)\s+(?:weak|strong|bad|good|terrible|great)|teammates?\s+(?:are|were)\s+(?:weak|strong|bad|good))/.test(lower)) reasons.push('качественная оценка команды/союзников без факта в промпте'); /* DH1839D16-ZGR03 */
  if (f.lastWin != null && /(?:(?:бой|бій|матч|battle|game)[^.!?]{0,32}?(?:ничь[а-яё]*|нічи[а-яіїєґ]*|вничью|draw)|(?:закончил[а-яё]*|завершил[а-яё]*|ended|finished)[^.!?]{0,20}?(?:ничь[а-яё]*|нічи[а-яіїєґ]*|draw))/.test(lower) && !/(?:без\s+ничь|ничьих\s+не\s+было|не\s+было\s+ничьих)/.test(lower)) reasons.push('последний бой назван ничьей против факта исхода'); /* DH1839D16-ZGR04 */
  if (f.lastWin !== true && /(?:бой|бій|матч|battle|game)\s+за\s+(?:тобой|вами|тобою|нами)|(?:battle|game)\s+is\s+yours/.test(lower)) reasons.push('«бой за тобой» против факта исхода'); /* DH1839D16-ZGR04 */
  if (f.lastWin === true && /(?:не\s+(?:выиграл[а-яё]*|победил[а-яё]*|виграв[а-яіїєґ]*|переміг[а-яіїєґ]*)|(?:did\s+not|didn't|never)\s+(?:win|won))/.test(lower)) reasons.push('отрицание победы при факте победы'); /* DH1839D16-ZGR04 */
  if (f.lastWin === false && /(?:не\s+(?:проиграл[а-яё]*|уступил[а-яё]*|програв[а-яіїєґ]*)|(?:did\s+not|didn't|never)\s+(?:lose|lost))/.test(lower)) reasons.push('отрицание поражения при факте поражения'); /* DH1839D16-ZGR04 */
  if (/(?:каждый\s+(?:бой|матч)\s+(?:—\s*)?(?:победа|выигран[а-яё]*|выигрыш)|каждый\s+бой\s+выигрыва[а-яё]*|в\s+каждом\s+бою\s+(?:победа|выигрыва[а-яё]*)|кожен\s+бій\s+(?:—\s*)?(?:перемога|виграш)|every\s+(?:battle|game)\s+(?:is\s+)?(?:a\s+)?(?:win|victory|won))/.test(lower) && !(f.sessionBattles > 0 && f.sessionWins === f.sessionBattles)) reasons.push('абсолют «каждый бой победа» против счётчиков сессии'); /* DH1839D16-ZGR05 */
  if (/(?:каждый\s+(?:бой|матч)\s+(?:—\s*)?(?:поражение|проигран[а-яё]*|проигрыш)|кожен\s+бій\s+(?:—\s*)?(?:поразка|програш)|every\s+(?:battle|game)\s+(?:is\s+)?(?:a\s+)?(?:loss|defeat|lost))/.test(lower) && !(f.sessionBattles > 0 && f.sessionLosses === f.sessionBattles)) reasons.push('абсолют «каждый бой поражение» против счётчиков сессии'); /* DH1839D16-ZGR05 */
  if (/(?:(?:тащишь|тащил[а-яё]*|вытягиваешь|вытягивал[а-яё]*|вытащил[а-яё]*|вывез[а-яё]*|тянешь|тянул[а-яё]*)\s+(?:команд[а-яё]*|бой|матч|игру|всех)|(?:был[а-яё]*|стал[а-яё]*|оказал[а-яё]*)\s+(?:лучш[а-яё]*|перв[а-яё]*)\s+в\s+(?:бою|матче|игре)|лучш[а-яё]*\s+в\s+(?:бою|матче)|(?:урон|винрейт|фрагов|больше|выше|сильнее|лучше)[^.!?]{0,24}?чем\s+у\s+(?:союзник[а-яё]*|команд[а-яё]*|тиммейт[а-яё]*)|сделал[а-яё]*\s+больше\s+всех|больше\s+всех\s+(?:урона|фрагов)|(?:поражен[а-яё]*|проигрыш[а-яё]*|проиграл[а-яё]*)[^.!?]{0,24}?из-за\s+(?:союзник[а-яё]*|команд[а-яё]*)|из-за\s+(?:союзник[а-яё]*|команд[а-яё]*)[^.!?]{0,24}?(?:поражен|проигр)|побед[а-яё]*\s+вопреки\s+(?:команд[а-яё]*|союзник[а-яё]*)|вопреки\s+команд[а-яё]*|carried\s+the\s+(?:team|game|battle)|best\s+in\s+(?:the\s+)?(?:battle|game|match)|more\s+than\s+(?:your\s+)?teammates|losses?\s+because\s+of\s+(?:the\s+)?(?:team|teammates)|won\s+despite\s+(?:the\s+)?team|тягнеш\s+команду|найкращ[а-яёіїєґ]*\s+у\s+бою)/.test(lower)) reasons.push('выдуманный вклад команды без факта команды в данных');
  if (/(?:(?:борт|башн[а-яё]*|корпус|лоб)(?:\s+у\s+танка|\s+танка)?\s+(?:слаб[а-яё]*|тонк[а-яё]*|не\s+держит|держит|пробива[а-яё]*|не\s+пробива[а-яё]*)|(?:оруди[а-яё]*|пушк[а-яё]*|ствол)\s+(?:кос[а-яё]*|не\s+пробива[а-яё]*|пробива[а-яё]*|неточн[а-яё]*|слаб[а-яё]*)|(?<![а-яё])(?:голд[а-яё]*|подкалиберн[а-яё]*|фугас[а-яё]*|кумулятив[а-яё]*|бронебойн[а-яё]*)(?![а-яё])|снаряд[а-яё]*\s+(?:закончил[а-яё]*|не\s+пробивал[а-яё]*|не\s+хватало))/.test(lower)) reasons.push('выдуманные ТТХ или снаряды без факта в данных');
  if (/(?:прогрессиру[а-яё]*|удач[а-яё]*\s+на\s+(?:твоей|вашей|его|её|ее)\s+стороне|сегодня\s+(?:твой|ваш)\s+день|(?:твой|ваш)\s+день(?![а-яё])|progressing|luck\s+is\s+on\s+your\s+side)/.test(lower)) reasons.push('выдуманные прогресс или удача без динамики в данных');
  if (/(?:лучш[а-яё]*|худш[а-яё]*)\s+результат/.test(lower) && !(f.recordDamage != null && f.recordDamage > 0)) reasons.push('лучший результат без факта рекорда в данных');
  if (/(?:так\s+держать|(?<![а-яё])молодец(?![а-яё])|продолжай(?:те)?\s+(?:и\s+)?старайся|продолжай(?:те)?(?=\s*[.!]|$)|старайся(?=\s*[.!]|$)|(?<![а-яё])удачи(?=\s*[.!]|$)|well\s+done|keep\s+it\s+up|good\s+luck(?![a-z]))/.test(lower)) reasons.push('общий наполнитель без конкретного действия');
  if (/(?:не\s+будь\s+нуб[а-яё]*|(?<![а-яё])нуб[а-яё]*|(?<![а-яё])днищ[а-яё]*|руки\s+из\s+(?:жопы|задницы)|криворук[а-яё]*|косорук[а-яё]*|(?<![а-яё])раком(?![а-яё]))/.test(lower)) reasons.push('оскорбление вместо разбора');
  if (/(?:(?:часто\s+|постоянно\s+)?(?:горел[а-яё]*|горела|поджигали)|гусениц[а-яё]*\s+(?:сбивал[а-яё]*|сбили|перебивал[а-яё]*|выбивал[а-яё]*)|боеукладк[а-яё]*\s+(?:выбивал[а-яё]*|выбили|взрыва[а-яё]*)|двигател[а-яё]*\s+(?:доставал[а-яё]*|выбивал[а-яё]*|горел[а-яё]*)|рано\s+(?:умирал[а-яё]*|погибал[а-яё]*|умер[а-яё]*)|кемперил[а-яё]*|рашил[а-яё]*|сливал[а-яё]*\s+(?:бои|матчи|бой|матч)|(?:умирал|погибал)[а-яё]*\s+в\s+начале)/.test(lower)) reasons.push('выдуманные события боя или стиль без факта в данных');
  if (/(?:(?:фиолетов[а-яё]*|синего|голуб[а-яё]*|зелён[а-яё]*|зелен[а-яё]*|красн[а-яё]*|оранжев[а-яё]*|жёлт[а-яё]*|желт[а-яё]*)\s+(?:игрок[а-яё]*|статист[а-яё]*|уровн[а-яё]*)|уровень\s+(?:фиолетов[а-яё]*|синего|голуб[а-яё]*)|(?<![а-яё])статист[а-яё]*)/.test(lower)) reasons.push('выдуманный ранг игрока без факта в данных');
  if (/(?:в\s+следующ[а-яё]*\s+(?:бою|матче|игре)[^.!?]{0,32}?(?:побед[а-яё]*|поражен[а-яё]*|выигра[а-яё]*|проигра[а-яё]*)|следующ[а-яё]*\s+(?:бой|матч)\s+(?:будет\s+)?(?:побед[а-яё]*|выигран[а-яё]*)|(?:побед[а-яё]*|поражен[а-яё]*)[^.!?]{0,32}?(?:обеспечен[а-яё]*|гарантирован[а-яё]*|неизбежн[а-яё]*)|шанс[а-яё]*\s+на\s+(?:побед[а-яё]*|выигрыш[а-яё]*)|будет\s+(?:победа|поражение)(?![а-яё]))/.test(lower)) reasons.push('выдуманный прогноз победы без факта в данных');
  return { ok: reasons.length === 0, reasons };
}
// Строка фактов для промпта: модель и валидатор читают одни цифры.
  return validateGroundedAiText;
}
module.exports = { createValidateGroundedAiText };
