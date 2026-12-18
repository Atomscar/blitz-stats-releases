// ai-grounding-claims230.js — П28MQ28: соседние фразировки утверждений
// grounding (за сессию/за карьеру, доля выигранных, сумма, период
// 7/30/90 по факту промпта, дробь и числа прописью под ярлыками).
// Вынесено из ai-grounding-validate230.js: модуль ≤600 строк, контекст
// (факты, claim, reasons) инжектится валидатором, поведение дословно.
// biome-ignore-all format: уплотнённый модуль (лимит 600 строк/40КБ).
// Строгий режим даёт вызывающий модуль; здесь чистые проверки.
function applyGroundingClaims(ctx) {
  const { t, f, claim, reasons, careerWinrate, sessionLossShare, spelledNumbers, SPELLED_SMALL, WORD, numOf, promptText } = ctx;
  // П28MQ28-MQ02/MQ03/MQ05/MQ06: та же выдумка соседней фразировкой —
  // не другой факт: «за сессию/за карьеру», прилагательные
  // сессионный/карьерный, «сыграно N боёв», «суммарно/нанесено за
  // сессию», «доля выигранных боёв» сверяются со своим фактом, как
  // каноничные формы выше. Глагол роста («вырос на N») ярлыком
  // абсолютного значения не является — число вплотную или после
  // «составил/равен» только.
  const NUMQ = '([\\d](?:[\\d\\s]|[.,](?=\\d))*)';
  const PCTQ = '(\\d+(?:[.,]\\d+)?)\\s*%';
  const VERBQ = '(?:\\s+(?:составил[а-яё]*|составляет|равен|равна|достиг[а-яё]*))?\\s*[:—-]?\\s*';
  const careerWrQ = f.careerWinrateFact ?? careerWinrate;
  claim(new RegExp('средн[а-яё]*\\s+урон\\s+(?:за|в|по)\\s+сесси[а-яё]*' + VERBQ + NUMQ, 'i'), [f.sessionAvgDamage], 'средний урон сессии не сходится');
  claim(new RegExp('(?:за|в)\\s+сесси[а-яё]*[^.!?\\n]{0,24}?средн[а-яё]*\\s+урон(?!\\s+карьер)' + VERBQ + NUMQ, 'i'), [f.sessionAvgDamage], 'средний урон сессии не сходится');
  claim(new RegExp('(?:сессионн[а-яё]*\\s+средн[а-яё]*|средн[а-яё]*\\s+сессионн[а-яё]*)\\s+урон' + VERBQ + NUMQ, 'i'), [f.sessionAvgDamage], 'средний урон сессии не сходится');
  claim(new RegExp('средн[а-яё]*\\s+урон\\s+(?:за|в|по)\\s+карьер[а-яё]*' + VERBQ + NUMQ, 'i'), [f.careerAvgDamage], 'средний урон карьеры не сходится');
  claim(new RegExp('(?:за|в)\\s+карьер[а-яё]*[^.!?\\n]{0,24}?средн[а-яё]*\\s+урон(?!\\s+сесси)' + VERBQ + NUMQ, 'i'), [f.careerAvgDamage], 'средний урон карьеры не сходится');
  claim(new RegExp('(?:карьерн[а-яё]*\\s+средн[а-яё]*|средн[а-яё]*\\s+карьерн[а-яё]*)\\s+урон' + VERBQ + NUMQ, 'i'), [f.careerAvgDamage], 'средний урон карьеры не сходится');
  claim(new RegExp('(?:за|в)\\s+карьер[а-яё]*(?:(?![.!?\\n]|сесси[а-яё]*).){0,30}?' + NUMQ + '\\s*(?:боёв|боя|бой)(?![а-яё])', 'i'), [f.careerTotal, f.careerRegular], 'бои карьеры не из официальной статистики');
  claim(new RegExp('(?:за|в)\\s+сесси[а-яё]*(?:(?![.!?\\n]|карьер[а-яё]*).){0,30}?' + NUMQ + '\\s*(?:боёв|боя|бой)(?![а-яё])', 'i'), [f.sessionBattles], 'бои сессии не сходятся');
  claim(new RegExp('карьерн[а-яё]*\\s+бо[еёя]в?\\s*[:—-]?\\s*' + NUMQ, 'i'), [f.careerTotal, f.careerRegular], 'бои карьеры не из официальной статистики');
  claim(new RegExp('карьерн[а-яё]*\\s+винрейт' + VERBQ + PCTQ, 'i'), [careerWrQ], 'винрейт карьеры не сходится', 0.51);
  claim(new RegExp('винрейт\\s+(?:за|в|по)\\s+карьер[а-яё]*' + VERBQ + PCTQ, 'i'), [careerWrQ], 'винрейт карьеры не сходится', 0.51);
  claim(new RegExp('(?:за|в)\\s+карьер[а-яё]*[^.!?\\n]{0,24}?винрейт(?!\\s+сесси)' + VERBQ + PCTQ, 'i'), [careerWrQ], 'винрейт карьеры не сходится', 0.51);
  claim(new RegExp('сессионн[а-яё]*\\s+винрейт' + VERBQ + PCTQ, 'i'), [f.sessionWinrate], 'винрейт сессии не сходится', 0.51);
  claim(new RegExp('(?:за|в)\\s+сесси[а-яё]*[^.!?\\n]{0,24}?винрейт(?!\\s+карьер)' + VERBQ + PCTQ, 'i'), [f.sessionWinrate], 'винрейт сессии не сходится', 0.51);
  claim(new RegExp('(?:за|в)\\s+карьер[а-яё]*(?:(?![.!?\\n]|сесси[а-яё]*).){0,30}?' + NUMQ + '\\s*побед', 'i'), [f.careerWins], 'победы карьеры не сходятся');
  claim(new RegExp('суммарно\\s+(?:за\\s+сесси[а-яё]*\\s+)?(?:нанесено\\s+|набрано\\s+)?' + NUMQ + '\\s*урона', 'i'), [f.sessionDamage], 'сумма урона сессии не сходится');
  claim(new RegExp('(?:за|в)\\s+сесси[а-яё]*\\s+(?:нанесено|суммарно|всего|набрано)[^.!?\\n]{0,16}?' + NUMQ + '\\s*урона', 'i'), [f.sessionDamage], 'сумма урона сессии не сходится');
  claim(new RegExp('нанесено\\s+за\\s+сесси[а-яё]*\\s*' + NUMQ + '\\s*урона', 'i'), [f.sessionDamage], 'сумма урона сессии не сходится');
  claim(new RegExp('сумма\\s+урона\\s+(?:сессии|за\\s+сесси[а-яё]*)' + VERBQ + NUMQ, 'i'), [f.sessionDamage], 'сумма урона сессии не сходится');
  claim(new RegExp('урона\\s+за\\s+сесси[а-яё]*\\s*[:—-]?\\s*' + NUMQ, 'i'), [f.sessionDamage], 'сумма урона сессии не сходится');
  claim(new RegExp('(?:за|в)\\s+сесси[а-яё]*\\s+урон[а-яё]*\\s*[:—-]?\\s*' + NUMQ, 'i'), [f.sessionDamage], 'сумма урона сессии не сходится');
  // П29RB29-RB01: предложение с именем танка — бои/урон танка, не сессии/карьеры.
  if (f.tankName) for (const sent of String(t).split(/[.?!;\n]/)) { const lowS = sent.toLowerCase(); const tnLowS = String(f.tankName).toLowerCase(); let fromS = 0; while (true) { const tnAtS = lowS.indexOf(tnLowS, fromS); if (tnAtS < 0) break; fromS = tnAtS + tnLowS.length; const segS = lowS.slice(tnAtS).split(/сесси|карьер/)[0]; const headS = lowS.slice(0, tnAtS); const headCareerS = headS.lastIndexOf('карьер') > headS.lastIndexOf('сесси') && headS.includes('карьер'); const headSessionS = !headCareerS && headS.includes('сесси'); const allowS = (tankFact, sessFact, careerFact) => [tankFact, headSessionS ? sessFact : null, headCareerS ? careerFact : null].filter((x) => x != null); const bm = /(\d[\d\s]*)\s*бо[еёя]в/.exec(segS); if (bm && !allowS(f.tankBattles, f.sessionBattles, f.careerRegular).includes(numOf(bm[1])) && !allowS(f.tankBattles, f.sessionBattles, f.careerTotal).includes(numOf(bm[1]))) reasons.push('бои названного танка не сходятся: ' + bm[1]); const dm3 = /урон[а-яё]*\s*[:—-]?\s*(\d[\d\s]*)/.exec(segS); if (dm3 && !/цель|не ниже|минимум/.test(segS) && !allowS(f.tankAvgDamage, f.sessionAvgDamage, f.careerAvgDamage).includes(numOf(dm3[1]))) reasons.push('урон названного танка не сходится: ' + dm3[1]); const wm3 = /винрейт[а-яё]*\s*[:—-]?\s*(\d+(?:[.,]\d+)?)\s*%/.exec(segS); if (wm3 && !allowS(f.tankWinrate, f.sessionWinrate, careerWrQ).some((x) => Math.abs(numOf(wm3[1]) - x) <= 0.51)) reasons.push('винрейт названного танка не сходится: ' + wm3[1]); } } /* DH1429D16-ZEC01 claim танка после сессионных цифр того же предложения сверяется: значение обязано совпасть с фактом танка или объёмом головы предложения */
  // DH1426D16-ZEA10: объём «на танке» без имени — тот же танк досье:
  // бои/винрейт/средний урон сверяются со своим фактом, не с сессией.
  claim(new RegExp('бо[её]в\\s+(?:на\\s+(?:этом\\s+)?танке|по\\s+танку|танка)' + VERBQ + NUMQ, 'i'), [f.tankBattles], 'бои танка не сходятся');
  claim(new RegExp('(?:на\\s+(?:этом\\s+)?танке|по\\s+танку)\\s+' + NUMQ + '\\s*бо[её]в', 'i'), [f.tankBattles], 'бои танка не сходятся');
  claim(new RegExp('винрейт[а-яё]*\\s+(?:на\\s+танке|танка|по\\s+танку)' + VERBQ + PCTQ, 'i'), [f.tankWinrate], 'винрейт танка не сходится', 0.51);
  claim(new RegExp('(?:на\\s+танке|по\\s+танку)[^.!?\\n]{0,24}?винрейт[а-яё]*' + VERBQ + PCTQ, 'i'), [f.tankWinrate], 'винрейт танка не сходится', 0.51);
  claim(new RegExp('средн[а-яё]*\\s+урон\\s+(?:на\\s+танке|танка|по\\s+танку)' + VERBQ + NUMQ, 'i'), [f.tankAvgDamage], 'средний урон танка не сходится');
  claim(new RegExp('(?:на\\s+(?:этом\\s+)?танке|по\\s+танку|танков[а-яё]*)\\s+средн[а-яё]*\\s+урон' + VERBQ + NUMQ, 'i'), [f.tankAvgDamage], 'средний урон танка не сходится');
  const careerDamageM = /суммарн[а-яё]*\s+урон\s+карьер[а-яё]*\s*[:—-]?\s*([\d][\d\s]*)/i.exec(String(promptText || ''));
  claim(new RegExp('суммарно\\s+за\\s+карьер[а-яё]*\\s+(?:нанесено\\s+)?' + NUMQ + '\\s*урона', 'i'), [careerDamageM ? numOf(careerDamageM[1]) : null], 'сумма урона карьеры не сходится');
  claim(new RegExp('(?:доля|процент)\\s+(?:выигранных|победных)(?:\\s+боёв)?\\s+(?:сессии|за\\s+сесси[а-яё]*|в\\s+сесси[а-яё]*)[^.!?\\n]{0,20}?' + PCTQ, 'i'), [f.sessionWinrate], 'винрейт сессии не сходится', 0.51);
  claim(new RegExp('(?:доля|процент)\\s+(?:выигранных|победных)(?:\\s+боёв)?\\s+(?:карьер[а-яё]*|за\\s+карьер[а-яё]*)[^.!?\\n]{0,20}?' + PCTQ, 'i'), [careerWrQ], 'винрейт карьеры не сходится', 0.51);
  claim(new RegExp('(?:доля|процент)\\s+(?:проигранных|поражений)(?:\\s+боёв)?\\s+(?:сессии|за\\s+сесси[а-яё]*)[^.!?\\n]{0,20}?' + PCTQ, 'i'), [sessionLossShare], 'доля поражений сессии не сходится', 0.51);
  claim(new RegExp('(?:доля|процент)\\s+выигранных(?:\\s+боёв)?\\s*(?:составил[а-яё]*|равн[а-яё]*|[:—-])?\\s*' + PCTQ, 'i'), [f.sessionWinrate, careerWrQ], 'доля выигранных не сходится ни с сессией, ни с карьерой', 0.51);
  // П28MQ28-MQ06: винрейт рядом с дробью побед обязан сходиться с
  // самой дробью («6 побед из 10 — винрейт 90%» при 60% — выдумка).
  const pushQ = (r) => { if (!reasons.includes(r)) reasons.push(r); };
  for (const re of [/(\d+)\s+побед[а-яё]*\s+из\s+(\d+)[^.!?\n]{0,40}?(?:винрейт|доля[^.!?\n]{0,16}?)[^.!?\n\d]{0,16}?(\d+(?:[.,]\d+)?)\s*%/gi, /(?:винрейт|доля[^.!?\n]{0,16}?)[^.!?\n\d]{0,16}?(\d+(?:[.,]\d+)?)\s*%[^.!?\n]{0,40}?(\d+)\s+побед[а-яё]*\s+из\s+(\d+)/gi, /(\d+)\s+из\s+(\d+)[^.!?\n]{0,24}?(\d+(?:[.,]\d+)?)\s*%\s*побед/gi]) {
    let fmQ;
    for (fmQ = re.exec(t); fmQ !== null; fmQ = re.exec(t)) {
      const revQ = re.source.startsWith('(?:винрейт');
      const numQ = Number(revQ ? fmQ[2] : fmQ[1]);
      const denQ = Number(revQ ? fmQ[3] : fmQ[2]);
      const pctQ = parseFloat((revQ ? fmQ[1] : fmQ[3]).replace(',', '.'));
      if (denQ > 0 && Math.abs((100 * numQ) / denQ - pctQ) > 0.51)
        pushQ('винрейт из дроби побед не сходится: ' + pctQ + '% при ' + numQ + ' из ' + denQ);
    }
  }
  // П28MQ28-MQ07: винрейт/средний урон/бои периода сверяются с фактом
  // ТОГО ЖЕ периода из промпта; периода в промпте нет — утверждение
  // непроверяемо и отклоняется, а не проходит как «ok». Знаковая или
  // глагольная дельта сверяется с разностью периода и карьеры.
  const periodCheckQ = (days, kind, v, tol, label) => {
    const entry = f.periods?.[days];
    const fact = entry ? entry[kind] : null;
    if (fact == null) pushQ(label + ' за ' + days + ' дн.: нет факта периода в промпте');
    else if (Math.abs(fact - v) > tol) pushQ(label + ' за ' + days + ' дн.: ' + v + ' вместо ' + fact);
  };
  const periodWrQ = (days, mid, raw) => {
    const v = parseFloat(raw.replace(',', '.'));
    const entry = f.periods?.[days];
    const isDelta = /^[+-]/.test(raw) || /(вырос|упал|снизи|увеличи|измени|дельт|разниц|прирост|на\s*$)/i.test(mid || '');
    if (!isDelta) { periodCheckQ(days, 'winrate', v, 0.51, 'винрейт периода'); return; }
    const deltaFact = entry && entry.winrateDelta != null ? entry.winrateDelta
      : entry && entry.winrate != null && careerWrQ != null ? entry.winrate - careerWrQ : null;
    if (deltaFact == null) pushQ('дельта винрейта за ' + days + ' дн.: нет факта периода в промпте');
    else if (Math.abs((/^[+-]/.test(raw) ? deltaFact : Math.abs(deltaFact)) - v) > 0.51)
      pushQ('дельта винрейта за ' + days + ' дн.: ' + v + ' вместо ' + Math.round(deltaFact * 100) / 100);
  };
  const DAYSQ = '(\\d+)\\s*(?:дней|дня|день|дн\\.)(?![а-яё])';
  const WORDDAYSQ = { неделю: 7, месяц: 30, год: 365 };
  let pq;
  const periodWrRe1 = new RegExp('за\\s+(?:последние\\s+)?' + DAYSQ + '[^.!?\\n;]{0,48}?винрейт(?!\\s+(?:сессии|карьер[а-яё]*|танка))([^.!?\\n;]{0,24}?)([+-]?\\d+(?:[.,]\\d+)?)\\s*%', 'gi');
  for (pq = periodWrRe1.exec(t); pq !== null; pq = periodWrRe1.exec(t)) periodWrQ(Number(pq[1]), pq[2], pq[3]);
  const periodWrRe2 = new RegExp('винрейт\\s+за\\s+(?:последние\\s+)?' + DAYSQ + '([^.!?\\n;]{0,24}?)([+-]?\\d+(?:[.,]\\d+)?)\\s*%', 'gi');
  for (pq = periodWrRe2.exec(t); pq !== null; pq = periodWrRe2.exec(t)) periodWrQ(Number(pq[1]), pq[2], pq[3]);
  const periodWrRe3 = /за\s+(неделю|месяц|год)(?![а-яё])[^.!?\n;]{0,48}?винрейт(?!\s+(?:сессии|карьер[а-яё]*|танка))([^.!?\n;]{0,24}?)([+-]?\d+(?:[.,]\d+)?)\s*%/gi;
  for (pq = periodWrRe3.exec(t); pq !== null; pq = periodWrRe3.exec(t)) periodWrQ(WORDDAYSQ[pq[1].toLowerCase()], pq[2], pq[3]);
  const periodWrRe4 = /винрейт\s+за\s+(неделю|месяц|год)(?![а-яё])([^.!?\n;]{0,24}?)([+-]?\d+(?:[.,]\d+)?)\s*%/gi;
  for (pq = periodWrRe4.exec(t); pq !== null; pq = periodWrRe4.exec(t)) periodWrQ(WORDDAYSQ[pq[1].toLowerCase()], pq[2], pq[3]);
  for (const sentQ of t.split(/[.!?…\n]+/)) {
    if (!/(винрейт|динамик)/i.test(sentQ)) continue;
    const bareReQ = new RegExp('за\\s+(?:последние\\s+)?' + DAYSQ + '\\s*[:—-]?\\s*([+-]?\\d+(?:[.,]\\d+)?)\\s*%', 'gi');
    let bq;
    for (bq = bareReQ.exec(sentQ); bq !== null; bq = bareReQ.exec(sentQ)) periodWrQ(Number(bq[1]), '', bq[2]);
  }
  const periodAvgRe2 = new RegExp('за\\s+(?:последние\\s+)?' + DAYSQ + '[^.!?\\n;]{0,40}?средн[а-яё]*\\s+урон' + VERBQ + NUMQ, 'gi');
  for (pq = periodAvgRe2.exec(t); pq !== null; pq = periodAvgRe2.exec(t)) periodCheckQ(Number(pq[1]), 'avgDamage', numOf(pq[2]), 0.51, 'средний урон периода');
  const periodAvgRe3 = new RegExp('средн[а-яё]*\\s+урон\\s+за\\s+(?:последние\\s+)?' + DAYSQ + VERBQ + NUMQ, 'gi');
  for (pq = periodAvgRe3.exec(t); pq !== null; pq = periodAvgRe3.exec(t)) periodCheckQ(Number(pq[1]), 'avgDamage', numOf(pq[2]), 0.51, 'средний урон периода');
  const periodBatRe = new RegExp('за\\s+(?:последние\\s+)?' + DAYSQ + '(?:(?![.!?\\n;]|сесси[а-яё]*|карьер[а-яё]*).){0,30}?' + NUMQ + '\\s*(?:боёв|боя|бой)(?![а-яё])', 'gi');
  for (pq = periodBatRe.exec(t); pq !== null; pq = periodBatRe.exec(t)) periodCheckQ(Number(pq[1]), 'battles', numOf(pq[2]), 0.51, 'бои периода');
  // П28MQ28-MQ01: дробь исхода прописью/смешанная («выиграл девять из
  // десяти», «9 из десяти», «девять из 10») — тот же факт, что цифрами.
  const fracWordRe = new RegExp('(?<![а-яё0-9])(' + WORD.slice(1, -1) + '|\\d+)(?:\\s+(?:побед[а-яё]*|поражен[а-яё]*))?\\s+из\\s+(' + WORD.slice(1, -1) + '|\\d+)(?![а-яё0-9])', 'gi'); /* DH1709D16-ZFP05 «шесть побед из девяти» — та же дробь */
  let fwq;
  for (fwq = fracWordRe.exec(t); fwq !== null; fwq = fracWordRe.exec(t)) {
    if (/^\d+$/.test(fwq[1]) && /^\d+$/.test(fwq[2])) continue; // цифровая дробь — fraction() выше
    const numW = /^\d+$/.test(fwq[1]) ? Number(fwq[1]) : SPELLED_SMALL[fwq[1].toLowerCase()];
    const denW = /^\d+$/.test(fwq[2]) ? Number(fwq[2]) : SPELLED_SMALL[fwq[2].toLowerCase()];
    const leftW = t.slice(Math.max(0, fwq.index - 60), fwq.index).toLowerCase();
    const rightW = t.slice(fwq.index + fwq[0].length, fwq.index + fwq[0].length + 40).toLowerCase();
    const ctxW = leftW + ' ' + rightW;
    const isWinW = /(выиграл|одержал|побед)/.test(ctxW);
    const isLossW = /(проиграл|поражен|уступил)/.test(ctxW);
    if (!isWinW && !isLossW) continue;
    const lastScopeW = Math.max(leftW.lastIndexOf('сесси'), leftW.lastIndexOf('карьер'));
    let scopeW = null;
    if (lastScopeW !== -1) scopeW = leftW.lastIndexOf('карьер') > leftW.lastIndexOf('сесси') ? 'career' : 'session';
    else if (denW === f.sessionBattles && denW !== f.careerRegular && denW !== f.careerTotal) scopeW = 'session';
    else if (denW === f.careerRegular || denW === f.careerTotal) scopeW = 'career';
    else if (/сесси/.test(rightW) || /карьер/.test(rightW)) scopeW = /карьер/.test(rightW) && (!/сесси/.test(rightW) || rightW.indexOf('карьер') < rightW.indexOf('сесси')) ? 'career' : 'session';
    if (!scopeW) { const pairOkW = (numW === f.sessionWins && denW === f.sessionBattles) || (numW === f.sessionLosses && denW === f.sessionBattles) || (numW === f.careerWins && (denW === f.careerRegular || denW === f.careerTotal)) || (numW === f.careerLosses && denW === f.careerRegular); if (!pairOkW && !/танк|последн/.test(ctxW)) pushQ('исход дробью прописью не сходится ни с сессией, ни с карьерой: ' + numW + ' из ' + denW); continue; } /* DH1709D16-ZFP05 дробь без ярлыка объёма сверяется с парой фактов */
    const winsW = scopeW === 'session' ? (isWinW ? f.sessionWins : f.sessionLosses) : (isWinW ? f.careerWins : f.careerLosses);
    const battlesW = scopeW === 'session' ? f.sessionBattles : (denW === f.careerRegular ? f.careerRegular : f.careerTotal);
    if (winsW == null || battlesW == null) pushQ('исход дробью прописью: нет факта в промпте');
    else if (numW !== winsW || denW !== battlesW)
      pushQ('исход дробью прописью не сходится: ' + numW + ' из ' + denW + ' вместо ' + winsW + ' из ' + battlesW);
  }
  // П28MQ28-MQ08: числа прописью под ярлыками сверяются со своим
  // фактом (spelledNumbers инжектится родителем с контекстом ярлыка):
  // средний/суммарный урон, винрейт, бои/победы объёма, период.
  // Цель («цель — две тысячи сто») и дельта («выше на сто») фактом
  // абсолютного значения не являются и здесь не судятся.
  if (typeof spelledNumbers === 'function') {
    for (const sn of spelledNumbers(t)) {
      const beforeS = ' ' + (sn.before || '') + ' ';
      const afterS = ' ' + (sn.after || '') + ' ';
      const ctxS = beforeS + '|' + afterS;
      if (/(цель|не ниже|не меньше|минимум|держи|стремись|подними|доведи|набери)/.test(beforeS)) continue;
      if (/(выше|ниже|больше|меньше|сильнее|слабее|лучше|хуже|дельт|разниц|прирост|плюс|минус)\s+(?:на\s+)?$/.test(beforeS.trimEnd() + ' ') || /\sна\s$/.test(beforeS)) continue;
      // Ближайший ярлык объёма: слева — последний, справа — первый;
      // объём следующего предложения свой факт не подменяет.
      const scopeBeforeS = beforeS.lastIndexOf('карьер') > beforeS.lastIndexOf('сесси') ? (beforeS.includes('карьер') ? 'career' : null) : (beforeS.includes('сесси') ? 'session' : null);
      const afterCareerAt = afterS.indexOf('карьер');
      const afterSessionAt = afterS.indexOf('сесси');
      const scopeAfterS = afterCareerAt === -1 && afterSessionAt === -1 ? null : afterSessionAt === -1 || (afterCareerAt !== -1 && afterCareerAt < afterSessionAt) ? 'career' : 'session';
      const scopeS = scopeBeforeS || scopeAfterS;
      const checkS = (allowed, label, tol) => {
        const vals = allowed.filter((x) => x != null);
        if (!vals.length) pushQ(label + ' прописью: нет факта в промпте');
        else if (!vals.some((x) => Math.abs(x - sn.value) <= (tol || 0.51)))
          pushQ(label + ' прописью не сходится: ' + sn.value + ' вместо ' + vals.join('/'));
      };
      const periodDaysS = /(?:^|\s)(7|30|90|365|семь|тридцать|девяносто)\s+(?:дней|дня|день|дн)/.exec(beforeS);
      if (sn.pct && /(винрейт|доля|процент побед)/.test(beforeS)) {
        if (periodDaysS) {
          const daysS = { семь: 7, тридцать: 30, девяносто: 90 }[periodDaysS[1]] || Number(periodDaysS[1]);
          periodCheckQ(daysS, 'winrate', sn.value, 0.51, 'винрейт периода');
        } else checkS(scopeS === 'career' ? [careerWrQ] : scopeS === 'session' ? [f.sessionWinrate] : [f.sessionWinrate, careerWrQ], 'винрейт', 0.51);
      } else if (/средн[а-яё]*\s+урон|урон[а-яё]*\s+средн/.test(beforeS) || /^\s*(?:средн[а-яё]*\s+урон|урон[а-яё]*\s+средн)/.test(afterS)) {
        if (periodDaysS) {
          const daysS = { семь: 7, тридцать: 30, девяносто: 90 }[periodDaysS[1]] || Number(periodDaysS[1]);
          periodCheckQ(daysS, 'avgDamage', sn.value, 0.51, 'средний урон периода');
        } else checkS(scopeS === 'career' ? [f.careerAvgDamage] : scopeS === 'session' ? [f.sessionAvgDamage] : [f.sessionAvgDamage, f.careerAvgDamage], 'средний урон');
      } else if (/(суммарн|сумма урона|всего урона|нанесено)/.test(beforeS) && /урон/.test(ctxS)) {
        checkS(scopeS === 'career' ? [careerDamageM ? numOf(careerDamageM[1]) : null] : [f.sessionDamage], 'сумма урона');
      } else if (/^\s*(боёв|боя|бой|матч)/.test(afterS) && scopeS) {
        checkS(scopeS === 'career' ? [f.careerTotal, f.careerRegular] : [f.sessionBattles], 'бои объёма');
      } else if (/^\s*побед/.test(afterS) && scopeS) {
        checkS(scopeS === 'career' ? [f.careerWins] : [f.sessionWins], 'победы объёма');
      }
    }
  }
  const promptZ = String(promptText || '');
  const promptLowZ = promptZ.toLowerCase();
  const factZ = (res) => { for (const re of res) { const m = re.exec(promptZ); if (m) return numOf(m[1]); } return null; };
  const entityZ = (re, fact, label, tol) => { const g = new RegExp(re.source, 'gi'); let m; for (m = g.exec(t); m !== null; m = g.exec(t)) { const v = numOf(m[1]); if (v == null) continue; if (fact == null) pushQ(label + ': нет факта в промпте'); else if (Math.abs(v - fact) > (tol || 0.51)) pushQ(label + ' не сходится: ' + v + ' вместо ' + fact); } }; /* DH1429D16-ZEC05/ZEC06 сущность без факта промпта — выдумка, с фактом — сверка со своим */
  entityZ(/(?:засвет[а-яё]*|урон[а-яё]*\s+по\s+засвет[а-яё]*|spotting|spotted)[^.!?\n,;]{0,24}?(\d[\d\s]*)/i, factZ([/(?:засвет[а-яё]*|spotting|spotted)[^.!?\n,;]{0,24}?(\d[\d\s]*)/i]), 'засвет');
  entityZ(/(?:ассист[а-яё]*|assist)[^.!?\n,;]{0,24}?(\d[\d\s]*)/i, factZ([/(?:ассист[а-яё]*|assist)[^.!?\n,;]{0,24}?(\d[\d\s]*)/i]), 'ассист');
  entityZ(/(?:заблокир[а-яё]*|блок[а-яё]*\s+брон[а-яё]*|blocked)[^.!?\n,;]{0,24}?(\d[\d\s]*)/i, factZ([/(?:заблокир[а-яё]*|блок[а-яё]*\s+брон[а-яё]*|blocked)[^.!?\n,;]{0,24}?(\d[\d\s]*)/i]), 'заблокированный урон');
  entityZ(/(?:опыт(?:а|у|ом|е)?(?![а-яё])|\bxp\b|experience)[^.!?\n,;]{0,16}?(\d[\d\s]*)/i, factZ([/(?:опыт(?:а|у|ом|е)?(?![а-яё])|\bxp\b|experience)[^.!?\n,;]{0,16}?(\d[\d\s]*)/i]), 'опыт');
  entityZ(/(?:кредит[а-яё]*|серебр[а-яё]*|credits?)[^.!?\n,;]{0,16}?(\d[\d\s]*)/i, factZ([/(?:кредит[а-яё]*|серебр[а-яё]*|credits?)[^.!?\n,;]{0,16}?(\d[\d\s]*)/i]), 'кредиты');
  entityZ(/\bwn8\b[^.!?\n,;]{0,16}?(\d[\d\s]*)/i, factZ([/\bwn8\b[^.!?\n,;]{0,16}?(\d[\d\s]*)/i]), 'WN8');
  entityZ(/рейтинг(?:а|е|ом)?\s*[:—-]?\s*(\d[\d\s]*)/i, factZ([/рейтинг(?:а|е|ом)?\s*[:—-]?\s*(\d[\d\s]*)/i]), 'рейтинг');
  entityZ(/рейтинг[а-яё]*\s+(?:составил[а-яё]*|равен|достиг[а-яё]*)\s*(\d[\d\s]*)/i, factZ([/рейтинг(?:а|е|ом)?\s*[:—-]?\s*(\d[\d\s]*)/i]), 'рейтинг');
  entityZ(/(?:индекс[а-яё]*\s+эффективности|скилл[а-яё]*|эло|\belo\b|\bskill\b|effectiveness\s+index)[^.!?\n,;]{0,24}?(\d[\d\s]*)/i, factZ([/(?:индекс[а-яё]*\s+эффективности|скилл[а-яё]*|эло|\belo\b|\bskill\b)[^.!?\n,;]{0,24}?(\d[\d\s]*)/i]), 'индекс эффективности/скилл/эло'); // ПDH2254D16-ZKB01 синонимы рейтинга сверяются со своим фактом, чужая цифра урона ярлык не легализует
  entityZ(/мастерств[а-яё]*[^.!?\n,;]{0,20}?(\d+(?:[.,]\d+)?)\s*%/i, factZ([/мастерств[а-яё]*[^.!?\n,;]{0,20}?(\d+(?:[.,]\d+)?)\s*%/i]), 'мастерство');
  entityZ(/рекорд[а-яё]*\s+фрагов\s*[:—-]?\s*(\d[\d\s]*)/i, factZ([/рекорд[а-яё]*\s+фрагов\s*[:—-]?\s*(\d[\d\s]*)/i]), 'рекорд фрагов');
  if (/(?:знак[а-яё]*\s+«?мастер|классност[а-яё]*|мастерств[а-яё]*)/i.test(t) && !/(?:знак[а-яё]*\s+«?мастер|классност[а-яё]*|мастерств[а-яё]*)/i.test(promptZ)) pushQ('мастерство/классность: нет факта в промпте'); /* DH1429D16-ZEC06 */
  const leagueZ = /лиг[а-яё]*\s+([а-яёa-z]{3,})/gi; let lgZ; for (lgZ = leagueZ.exec(t); lgZ !== null; lgZ = leagueZ.exec(t)) { const nameZ = lgZ[1].toLowerCase(); if (['нет', 'не', 'без'].includes(nameZ)) continue; if (!promptLowZ.includes('лиг') || !promptLowZ.includes(nameZ.slice(0, 5))) pushQ('лига не сходится с фактом промпта: ' + lgZ[1]); } /* DH1429D16-ZEC06 */
  const leagueRevZ = /(алмазн|бронзов|серебрян|золот|платинов|бриллиантов)[а-яё]*\s+лиг[а-яё]*/gi; for (lgZ = leagueRevZ.exec(t); lgZ !== null; lgZ = leagueRevZ.exec(t)) { if (!promptLowZ.includes('лиг') || !promptLowZ.includes(lgZ[1].toLowerCase().slice(0, 5))) pushQ('лига не сходится с фактом промпта: ' + lgZ[0]); } /* DH1429D16-ZEC06 */
  const placeFactZ = factZ([/место\s*[:#]?\s*(\d[\d\s]*)/i, /(\d[\d\s]*)\s*(?:-е\s+)?место/i]);
  entityZ(/место\s*(?:в\s+(?:лиге|таблице|команде|рейтинге)\s*)?[:#]?\s*(\d[\d\s]*)/i, placeFactZ, 'место');
  entityZ(/(\d[\d\s]*)\s*(?:-е\s+)?место(?![а-яё])/i, placeFactZ, 'место');
  const placeWordZ = /(первое|второе|третье)\s+место/gi; for (lgZ = placeWordZ.exec(t); lgZ !== null; lgZ = placeWordZ.exec(t)) { const vZ = { первое: 1, второе: 2, третье: 3 }[lgZ[1].toLowerCase()]; if (placeFactZ == null || vZ !== placeFactZ) pushQ('место не сходится: ' + lgZ[0]); } /* DH1429D16-ZEC06 */
  const romanZ = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10, XI: 11 };
  const tierOfZ = (s) => { const u = String(s || '').toUpperCase(); return romanZ[u] != null ? romanZ[u] : /^\d{1,2}$/.test(u) ? Number(u) : null; };
  let tierFactZ = null; const tierPromptZ = /(?:уровень\s+танка|tier)\s*[:—-]?\s*(XI|X|IX|VIII|VII|VI|V|IV|III|II|I|\d{1,2})(?![a-zа-яё0-9])/i.exec(promptZ); if (tierPromptZ) tierFactZ = tierOfZ(tierPromptZ[1]); if (tierFactZ == null && f.tankName) { const escZ = String(f.tankName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); const tmZ = new RegExp(escZ + '\\s*\\(?\\s*(XI|X|IX|VIII|VII|VI|V|IV|III|II|I)\\b', 'i').exec(promptZ); if (tmZ) tierFactZ = tierOfZ(tmZ[1]); } /* DH1429D16-ZEC06 уровень — факт досье танка */
  const tierClaimZ = /(?:уровень\s+танка|танк[а-яё]*)\s*[:—-]?\s*(XI|X|IX|VIII|VII|VI|V|IV|III|II|I|\d{1,2})\s*(?:уровня|уровень)?(?![a-zа-яё0-9])/gi; for (lgZ = tierClaimZ.exec(t); lgZ !== null; lgZ = tierClaimZ.exec(t)) { if (!/уров/i.test(lgZ[0])) continue; const vZ = tierOfZ(lgZ[1]); if (vZ == null) continue; if (tierFactZ == null) pushQ('уровень танка: нет факта в промпте'); else if (vZ !== tierFactZ) pushQ('уровень танка не сходится: ' + lgZ[1] + ' вместо ' + tierFactZ); } /* DH1429D16-ZEC06 */
  const streakZ = /серия\s+(побед|поражений)\s*[:—-]?\s*(\d+)/gi; for (lgZ = streakZ.exec(t); lgZ !== null; lgZ = streakZ.exec(t)) { const winZ = /^побед/i.test(lgZ[1]); const promptStreakZ = factZ([new RegExp('серия\\s+' + (winZ ? 'побед' : 'поражений') + '\\s*[:—-]?\\s*(\\d+)', 'i')]); let tailZ = null; if (Array.isArray(f.lastOutcomes) && f.lastOutcomes.length) { tailZ = 0; for (let i = f.lastOutcomes.length - 1; i >= 0 && f.lastOutcomes[i] === winZ; i--) tailZ++; } const factStreakZ = promptStreakZ != null ? promptStreakZ : tailZ; if (factStreakZ == null) pushQ('серия ' + lgZ[1] + ': нет факта в промпте'); else if (Number(lgZ[2]) !== factStreakZ) pushQ('серия ' + lgZ[1] + ' не сходится: ' + lgZ[2] + ' вместо ' + factStreakZ); } /* DH1429D16-ZEC05 */
  const goalFactZ = factZ([/(?:цель\s+по\s+урону|целевой\s+урон|цель|targetDamage)[^.!?\n,;\d]{0,40}?(\d[\d\s]*)/i]);
  entityZ(/(?:цель|целевой\s+урон|задача|план|порог|планка)[^.!?\n,;\d]{0,40}?(\d[\d\s]*)(?!\s*%)/i, goalFactZ, 'цель'); /* DH1429D16-ZEC07 цель длинного разбора сверяется с целью промпта */
  entityZ(/(\d[\d\s]*)\s*(?:урона\s*)?[—–:-]\s*(?:это\s+)?цель(?![а-яё])/i, goalFactZ, 'цель');
  entityZ(/(?:держи|набери|набей|не\s+ниже|не\s+менее|минимум)\s+(\d[\d\s]*)(?!\s*%)/i, goalFactZ, 'цель');
  claim(/фрагов\s+(?:в\s+среднем|средн[а-яё]*|за\s+бой|на\s+бой|в\s+бою)[^.!?\n,;]{0,20}?(\d+(?:[.,]\d+)?)/i, [f.fragsPerBattle], 'фраги за бой не сходятся', 0.051); /* DH1429D16-ZEC04 синонимы ярлыка фрагов */
  claim(/(?:средн[а-яё]*\s+(?:число\s+)?фрагов|фраги\s+в\s+среднем)[^.!?\n,;]{0,20}?(\d+(?:[.,]\d+)?)/i, [f.fragsPerBattle], 'фраги за бой не сходятся', 0.051);
  claim(/рекорд[а-яё]*(?:\s+(?:сессии|карьер[а-яё]*|личн[а-яё]*|урона|урон|по\s+урону))?\s*[:—-]?\s*(\d[\d\s]*)/i, [f.recordDamage], 'рекорд урона не сходится'); /* DH1429D16-ZEC04 рекорд сессии/личный — тот же факт рекорда */
  claim(/максимальн[а-яё]*\s+урон[^.!?\n,;]{0,16}?(\d[\d\s]*)/i, [f.recordDamage], 'рекорд урона не сходится');
  for (const sentZ of String(t).split(/[.!?;\n]/)) {
    const lowSentZ = sentZ.toLowerCase();
    const bareZ = /(карьерн[а-яё]*\s+|сессионн[а-яё]*\s+)?(побед[а-яё]*|поражен[а-яё]*|ничь[а-яё]*)\s*[:—-]?\s*(\d[\d\s]*)/gi; let bmZ;
    for (bmZ = bareZ.exec(sentZ); bmZ !== null; bmZ = bareZ.exec(sentZ)) {
      if (/^\s*(?:%|подряд)/.test(sentZ.slice(bmZ.index + bmZ[0].length))) continue;
      const kindZ = /^побед/i.test(bmZ[2]) ? 'wins' : /^ничь/i.test(bmZ[2]) ? 'draws' : 'losses';
      const beforeZ = lowSentZ.slice(0, bmZ.index);
      const scopeZ = bmZ[1] ? (/карьер/.test(bmZ[1]) ? 'career' : 'session') : beforeZ.lastIndexOf('карьер') > beforeZ.lastIndexOf('сесси') && beforeZ.includes('карьер') ? 'career' : beforeZ.includes('сесси') ? 'session' : null;
      if (!scopeZ && f.tankName && beforeZ.includes(String(f.tankName).toLowerCase())) continue;
      const allowedZ = scopeZ === 'career' ? [kindZ === 'wins' ? f.careerWins : kindZ === 'losses' ? f.careerLosses : null] : scopeZ === 'session' ? [kindZ === 'wins' ? f.sessionWins : kindZ === 'losses' ? f.sessionLosses : f.sessionDraws] : [kindZ === 'wins' ? f.sessionWins : kindZ === 'losses' ? f.sessionLosses : f.sessionDraws, kindZ === 'wins' ? f.careerWins : kindZ === 'losses' ? f.careerLosses : null];
      const valsZ = allowedZ.filter((x) => x != null); const vZ = numOf(bmZ[3]);
      if (!valsZ.length) pushQ('счётчик исходов: нет факта в промпте'); else if (!valsZ.includes(vZ)) pushQ('счётчик исходов не сходится: ' + bmZ[0] + ' вместо ' + valsZ.join('/'));
    } /* DH1429D16-ZEC02 голые победы/поражения/ничьи сверяются с объёмом предложения */
    const revZ = /(\d[\d\s]*)\s+(побед[а-яё]*|поражен[а-яё]*|ничь[а-яё]*)(?![а-яё])/gi;
    for (bmZ = revZ.exec(sentZ); bmZ !== null; bmZ = revZ.exec(sentZ)) {
      const afterZ = sentZ.slice(bmZ.index + bmZ[0].length);
      if (/^\s*(?:из|подряд)/.test(afterZ)) continue;
      const kindZ = /^побед/i.test(bmZ[2]) ? 'wins' : /^ничь/i.test(bmZ[2]) ? 'draws' : 'losses';
      const beforeZ = lowSentZ.slice(0, bmZ.index);
      const scopeZ = beforeZ.lastIndexOf('карьер') > beforeZ.lastIndexOf('сесси') && beforeZ.includes('карьер') ? 'career' : beforeZ.includes('сесси') ? 'session' : null;
      if (!scopeZ && f.tankName && beforeZ.includes(String(f.tankName).toLowerCase())) continue;
      const allowedZ = scopeZ === 'career' ? [kindZ === 'wins' ? f.careerWins : kindZ === 'losses' ? f.careerLosses : null] : scopeZ === 'session' ? [kindZ === 'wins' ? f.sessionWins : kindZ === 'losses' ? f.sessionLosses : f.sessionDraws] : [kindZ === 'wins' ? f.sessionWins : kindZ === 'losses' ? f.sessionLosses : f.sessionDraws, kindZ === 'wins' ? f.careerWins : kindZ === 'losses' ? f.careerLosses : null];
      const valsZ = allowedZ.filter((x) => x != null); const vZ = numOf(bmZ[1]);
      if (!valsZ.length) pushQ('счётчик исходов: нет факта в промпте'); else if (!valsZ.includes(vZ)) pushQ('счётчик исходов не сходится: ' + bmZ[0] + ' вместо ' + valsZ.join('/'));
    } /* DH1429D16-ZEC02 обратная форма счётчика */
  }
  const dirPairZ = /(\d+(?:[.,]\d+)?)(?:\s*(%)\s+|\s+)(выше|ниже|больше|меньше|сильнее|слабее|лучше|хуже)\s+(карьерн[а-яё]*|сессионн[а-яё]*|карьеры|сессии)(?:\s+(?:винрейт[а-яё]*|урон[а-яё]*))?(?:[\s:—-]*(\d+(?:[.,]\d+)?)\s*(%)?|[\s:—-]*%|[\s:—-]*)/gi; /* Ф57-F ReDoS: разделители одним классом */ let dmZ;
  for (dmZ = dirPairZ.exec(t); dmZ !== null; dmZ = dirPairZ.exec(t)) {
    const aZ = parseFloat(dmZ[1].replace(',', '.')); const upZ = /выше|больше|сильнее|лучше/.test(dmZ[3]);
    let bZ = dmZ[5] != null ? parseFloat(dmZ[5].replace(',', '.')) : null;
    if (bZ == null) { const ctxZ = t.slice(Math.max(0, dmZ.index - 48), dmZ.index).toLowerCase(); const careerScopeZ = /^карьер/.test(dmZ[4]); bZ = /урон/.test(ctxZ) && !dmZ[2] ? (careerScopeZ ? f.careerAvgDamage : f.sessionAvgDamage) : careerScopeZ ? careerWrQ : f.sessionWinrate; }
    if (bZ != null && (upZ ? !(aZ > bZ) : !(aZ < bZ))) pushQ('направление сравнения против чисел: ' + aZ + ' против ' + bZ);
  } /* DH1429D16-ZEC03 направление против чисел той же фразы */
  const deltaZ = /(?:на\s+([+-]?\d+(?:[.,]\d+)?)\s*(%)?\s+(выше|ниже|больше|меньше)|(выше|ниже|больше|меньше)\s+на\s+([+-]?\d+(?:[.,]\d+)?)\s*(%)?)/gi;
  for (dmZ = deltaZ.exec(t); dmZ !== null; dmZ = deltaZ.exec(t)) {
    const sentStartZ = Math.max(t.lastIndexOf('.', dmZ.index), t.lastIndexOf('!', dmZ.index), t.lastIndexOf('?', dmZ.index), t.lastIndexOf('\n', dmZ.index)) + 1;
    const ctxZ = t.slice(sentStartZ, dmZ.index + dmZ[0].length + 32).toLowerCase();
    if (!/карьер|сесси/.test(ctxZ)) continue;
    const vZ = Math.abs(parseFloat((dmZ[1] || dmZ[5]).replace(',', '.'))); const isPctZ = !!(dmZ[2] || dmZ[6]);
    const wrDiffZ = f.sessionWinrate != null && careerWrQ != null ? Math.abs(f.sessionWinrate - careerWrQ) : null;
    const dmgDiffZ = f.sessionAvgDamage != null && f.careerAvgDamage != null ? Math.abs(f.sessionAvgDamage - f.careerAvgDamage) : null;
    const dmgRelZ = dmgDiffZ != null && f.careerAvgDamage > 0 ? (dmgDiffZ / f.careerAvgDamage) * 100 : null;
    const candsZ = (isPctZ ? [wrDiffZ, dmgRelZ] : [dmgDiffZ, wrDiffZ]).filter((x) => x != null);
    if (!candsZ.length) pushQ('дельта сравнения: нет факта в промпте');
    else if (!candsZ.some((x) => Math.abs(Math.round(x * 100) / 100 - vZ) <= 0.51 || Math.abs(Math.round(x) - vZ) <= 0.51)) pushQ('дельта сравнения не сходится: ' + vZ + ' вместо ' + candsZ.map((x) => Math.round(x * 100) / 100).join('/'));
  } /* DH1429D16-ZEC03 дельта «на N% выше/ниже» сверяется с разностью фактов */
  const slashZ = /(выиграно|выиграл[а-яё]*|побед[а-яё]*|проиграно|проиграл[а-яё]*|поражен[а-яё]*)[^0-9.!?\n]{0,12}?(\d+)\s*\/\s*(\d+)/gi;
  for (dmZ = slashZ.exec(t); dmZ !== null; dmZ = slashZ.exec(t)) {
    const winZ = /выигр|побед/i.test(dmZ[1]); const numZ = Number(dmZ[2]); const denZ = Number(dmZ[3]);
    const leftZ = t.slice(Math.max(0, dmZ.index - 64), dmZ.index).toLowerCase();
    const scopeZ = leftZ.lastIndexOf('карьер') > leftZ.lastIndexOf('сесси') && leftZ.includes('карьер') ? 'career' : leftZ.includes('сесси') ? 'session' : denZ === f.sessionBattles && denZ !== f.careerRegular && denZ !== f.careerTotal ? 'session' : denZ === f.careerRegular || denZ === f.careerTotal ? 'career' : null;
    if (!scopeZ) continue;
    const winsZ = scopeZ === 'session' ? (winZ ? f.sessionWins : f.sessionLosses) : winZ ? f.careerWins : f.careerLosses;
    const battlesZ = scopeZ === 'session' ? f.sessionBattles : denZ === f.careerRegular ? f.careerRegular : f.careerTotal;
    if (winsZ == null || battlesZ == null) pushQ('дробь исхода: нет факта в промпте'); else if (numZ !== winsZ || denZ !== battlesZ) pushQ('дробь исхода не сходится: ' + numZ + '/' + denZ + ' вместо ' + winsZ + '/' + battlesZ);
  } /* DH1429D16-ZEC08 цифровая дробь исхода — тот же факт, что «из» */
  const slashRevZ = /(\d+)\s*\/\s*(\d+)\s+(?:боёв\s+)?(выиграно|выиграл[а-яё]*|побед[а-яё]*|проиграно|проиграл[а-яё]*|поражен[а-яё]*)/gi;
  for (dmZ = slashRevZ.exec(t); dmZ !== null; dmZ = slashRevZ.exec(t)) {
    const winZ = /выигр|побед/i.test(dmZ[3]); const numZ = Number(dmZ[1]); const denZ = Number(dmZ[2]);
    const leftZ = t.slice(Math.max(0, dmZ.index - 64), dmZ.index).toLowerCase();
    const scopeZ = leftZ.lastIndexOf('карьер') > leftZ.lastIndexOf('сесси') && leftZ.includes('карьер') ? 'career' : leftZ.includes('сесси') ? 'session' : denZ === f.sessionBattles && denZ !== f.careerRegular && denZ !== f.careerTotal ? 'session' : denZ === f.careerRegular || denZ === f.careerTotal ? 'career' : null;
    if (!scopeZ) continue;
    const winsZ = scopeZ === 'session' ? (winZ ? f.sessionWins : f.sessionLosses) : winZ ? f.careerWins : f.careerLosses;
    const battlesZ = scopeZ === 'session' ? f.sessionBattles : denZ === f.careerRegular ? f.careerRegular : f.careerTotal;
    if (winsZ == null || battlesZ == null) pushQ('дробь исхода: нет факта в промпте'); else if (numZ !== winsZ || denZ !== battlesZ) pushQ('дробь исхода не сходится: ' + numZ + '/' + denZ + ' вместо ' + winsZ + '/' + battlesZ);
  } /* DH1429D16-ZEC08 обратная дробь исхода */

  // ZLR02: фраги последнего боя и средние фраги прописью/«полтора» —
  // тот же факт, что цифрой; факта в промпте нет — выдумка.
  const spelledZLR = { ...SPELLED_SMALL, полтора: 1.5, полторы: 1.5 };
  const numWordZLR = '(' + Object.keys(spelledZLR).join('|') + '|\\d+(?:[.,]\\d+)?)';
  const valZLR = (raw) => (/^\d/.test(raw) ? parseFloat(raw.replace(',', '.')) : spelledZLR[raw.toLowerCase()]);
  const lastFragsZLR = factZ([/последний_бой_фрагов\s*=\s*(\d+(?:[.,]\d+)?)/i, /последн[а-яё]*\s+бо[йяею][^.!?\n]{0,60}?фрагов\s*[:—-]?\s*(\d+(?:[.,]\d+)?)/i, /фрагов\s+последнего\s+боя\s*[:—-]?\s*(\d+(?:[.,]\d+)?)/i]);
  const fragCheckZLR = (raw, fact, label) => { const v = valZLR(raw); if (v == null) return; if (fact == null) pushQ(label + ': нет факта в промпте'); else if (Math.abs(v - fact) > 0.051) pushQ(label + ' не сходятся: ' + v + ' вместо ' + fact); };
  for (const reZLR of [new RegExp('последн[а-яё]*\\s+бо[йяею][^.!?\\n]{0,40}?' + numWordZLR + '\\s+фраг[а-яё]*', 'gi'), new RegExp(numWordZLR + '\\s+фраг[а-яё]*[^.!?\\n]{0,30}?последн[а-яё]*\\s+бо[йяею]', 'gi'), new RegExp('фрагов\\s+(?:в\\s+)?последн[а-яё]*\\s+бо[йяею]\\s*[:—-]?\\s*' + numWordZLR, 'gi')]) { for (const mZLR of t.matchAll(reZLR)) fragCheckZLR(mZLR[1], lastFragsZLR, 'фраги последнего боя'); }
  for (const reZLR of [new RegExp('(?:средн[а-яё]*\\s+(?:число\\s+)?фрагов|фрагов\\s+(?:в\\s+среднем|за\\s+бой|на\\s+бой|в\\s+бою))[^.!?\\n,;]{0,24}?' + '(' + Object.keys(spelledZLR).join('|') + ')', 'gi')]) { for (const mZLR of t.matchAll(reZLR)) fragCheckZLR(mZLR[1], f.fragsPerBattle, 'фраги за бой'); }
  { const reZLR = new RegExp('(?:сделал[а-яё]*|набрал[а-яё]*|оформил[а-яё]*|взял[а-яё]*)\\s+' + numWordZLR + '\\s+фраг[а-яё]*', 'gi'); for (const mZLR of t.matchAll(reZLR)) fragCheckZLR(mZLR[1], lastFragsZLR, 'фраги боя'); }
  // ZLR03: «по всем показателям» и «винрейт и урон» — направление
  // обязано держаться на обеих метриках, не на одной удобной.
  const bothDirZLR = (subjSession, up, label) => { const pairsZLR = [[f.sessionWinrate, careerWrQ], [f.sessionAvgDamage, f.careerAvgDamage]]; if (pairsZLR.some(([a, b]) => a == null || b == null)) { pushQ(label + ': нет фактов обеих метрик в промпте'); return; } const badZLR = pairsZLR.some(([s, c]) => { const a = subjSession ? s : c; const b = subjSession ? c : s; return up ? !(a > b) : !(a < b); }); if (badZLR) pushQ(label + ' против фактов обеих метрик'); };
  { const reZLR = /(сесси[яю]|карьер[а-яё]*)\s+(хуже|лучше|сильнее|слабее|выше|ниже)\s+(сесси[а-яё]*|карьер[а-яё]*)[^.!?\n]{0,30}?по всем\s+(?:показателям|метрикам)/gi; for (const mZLR of t.matchAll(reZLR)) { if (mZLR[1][0].toLowerCase() === mZLR[3][0].toLowerCase()) continue; bothDirZLR(/^сесси/i.test(mZLR[1]), /лучше|сильнее|выше/i.test(mZLR[2]), 'направление по всем показателям'); } }
  { const reZLR = /(сесси[яю]|карьер[а-яё]*)[^.!?\n]{0,30}?по всем\s+(?:показателям|метрикам)[^.!?\n]{0,24}?(хуже|лучше|сильнее|слабее|выше|ниже)\s+(сесси[а-яё]*|карьер[а-яё]*)/gi; for (const mZLR of t.matchAll(reZLR)) { if (mZLR[1][0].toLowerCase() === mZLR[3][0].toLowerCase()) continue; bothDirZLR(/^сесси/i.test(mZLR[1]), /лучше|сильнее|выше/i.test(mZLR[2]), 'направление по всем показателям'); } }
  { const reZLR = /(?:винрейт\s+и\s+(?:средн[а-яё]*\s+)?урон|урон\s+и\s+винрейт|оба\s+показателя|обе\s+метрики)(?:\s+(сессии|карьер[а-яё]*))?\s+(выше|ниже|лучше|хуже|сильнее|слабее|больше|меньше)\s+(?:чем\s+)?(карьерн[а-яё]*|сессионн[а-яё]*|карьеры|сессии)/gi; for (const mZLR of t.matchAll(reZLR)) { const subjSessionZLR = mZLR[1] ? /^сесси/i.test(mZLR[1]) : /^карьер/i.test(mZLR[3]); bothDirZLR(subjSessionZLR, /выше|лучше|сильнее|больше/i.test(mZLR[2]), 'направление винрейта и урона'); } }
  // ZLR04: серия глаголом прописью/цифрой сверяется с хвостом исходов,
  // как существительная; хвоста в промпте нет — утверждение отказ.
  const streakVerbZLR = (rawN, verb) => { const n = /^\d+$/.test(rawN) ? Number(rawN) : SPELLED_SMALL[rawN.toLowerCase()]; if (n == null) return; const wantWin = /выиграл|победил/i.test(verb); let tail = 0; const outcomes = Array.isArray(f.lastOutcomes) ? f.lastOutcomes : []; for (let i = outcomes.length - 1; i >= 0 && outcomes[i] === wantWin; i--) tail++; if (!outcomes.length || n !== tail) pushQ('серия глаголом не сходится: ' + verb + ' ' + n + ' вместо хвостовой ' + tail); };
  { const reZLR = new RegExp('(выиграл[а-яё]*|победил[а-яё]*|проиграл[а-яё]*|уступил[а-яё]*)\\s+(' + WORD.slice(1, -1) + '|\\d+)\\s+(?:боя|боёв|боев|матча|матчей|катки|каток)?\\s*подряд', 'gi'); for (const mZLR of t.matchAll(reZLR)) streakVerbZLR(mZLR[2], mZLR[1]); }
  { const reZLR = new RegExp('(' + WORD.slice(1, -1) + '|\\d+)\\s+(?:боя|боёв|боев|матча|матчей|катки|каток)\\s+подряд[^.!?\\n]{0,24}?(выиграл[а-яё]*|победил[а-яё]*|проиграл[а-яё]*|уступил[а-яё]*)', 'gi'); for (const mZLR of t.matchAll(reZLR)) streakVerbZLR(mZLR[1], mZLR[2]); }

}
module.exports = { applyGroundingClaims };
