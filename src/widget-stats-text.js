// widget-stats-text.js — статистика текстом для копирования (п.21,
// вынесено из widget-extras.js ради ratchet ≤600/grandfathered:
// biome-format добавок HF03 вывел extras за baseline 623).
// Зависимости инжектятся из widget-extras.js (строгие цифры, pluralRu,
// pick-снимок без бросающих геттеров), API extras прежний.

function createWidgetStatsText(deps) {
  const { strictCount, strictPct, strictNonNeg, pluralRu, pick } = deps;
  // ---------- п.21: статистика текстом для копирования ----------
  // Только реальные цифры; неизвестное честно опускается, а не рисуется
  // нулём. Формат — plain text для Discord/Telegram/форума.
  const normLangZLV0144 = (v) => {
    const l = typeof v === 'string' ? v.trim().toLowerCase().split(/[-_]/)[0] : '';
    return l === 'ua' ? 'uk' : l === 'en' || l === 'uk' || l === 'ru' ? l : null;
  }; // ПDH0144D17-ZLV02
  function fmtNum(v, battles, lang) {
    lang = normLangZLV0144(lang) || 'ru';
    const n = strictNonNeg(v);
    // ПАQ230: средний урон 1e21 — невозможное, опускается, не «1e+21».
    // CT19-230: средний урон выше 30000 невозможен.
    if (n == null || n > (battles > 0 ? Math.max(20000, 50000 / battles) : 30000)) return null; // П28OC28DH-OC01 динамический кап среднего, как CSV/PNG
    // HX04-230: ненулевой средний не округляется в «0» — честное «<1».
    if (n > 0 && Math.round(n) === 0) return '<1';
    return String(Math.round(n)).replace(
      /\B(?=(\d{3})+(?!\d))/g,
      lang === 'en' ? ',' : '\u00a0',
    ) /* П29SS29-SS05 группировка как экран */;
  }
  function fmtCount(v, lang) {
    lang = normLangZLV0144(lang) || 'ru';
    const n = strictCount(v);
    return n != null
      ? String(n).replace(
          /\B(?=(\d{3})+(?!\d))/g,
          lang === 'en' ? ',' : '\u00a0',
        ) /* П29SS29-SS05 группировка как экран */
      : null;
  }
  function fmtPctNum(v, lang) {
    lang = normLangZLV0144(lang) || 'ru';
    const n = strictPct(v);
    if (n == null) return null;
    // ПЛОК1-230: 99,999% не округляется в «100%» — сотня только при ровно 100.
    // ПАQ230: ненулевой процент не округляется в «0» — честное «<0,01».
    /* П26ED-UD03: десятичное half-up по строковой записи, а не
       Math.round от float: 41/4000 = 1,025 даёт 1,03, как экран,
       а не 1,02 из-за двоичного представления. */
    const dec = n.toFixed(10);
    const dotAt = dec.indexOf('.');
    let hundredths = Number(dec.slice(0, dotAt)) * 100 + Number(dec.slice(dotAt + 1, dotAt + 3));
    if (dec[dotAt + 3] >= '5') hundredths += 1;
    const r = hundredths / 100;
    if (n > 0 && r === 0) return lang === 'en' ? '<0.01' : '<0,01';
    return (r >= 100 && n < 100 ? 99.99 : r).toFixed(2).replace('.', lang === 'en' ? '.' : ','); // П29SS29-SS05 хвостовой ноль как экран 61,90
  }
  function fmtPct(v, lang) {
    const s = fmtPctNum(v, lang);
    return s == null ? null : s + '%';
  }
  // ПВИД229: ник одной строкой — перевод строки в нике не подделывает
  // строки статистики в копируемом тексте.
  function scrubShareSecret230(v) {
    return String(v == null ? '' : v)
      .replace(
        /(?:[\u00ad\u061c\u061d\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]|[\ufe00-\ufe0f])/g,
        '',
      )
      .replace(
        /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
        '[скрыто: ключ]',
      )
      .replace(
        /(?<![\p{L}\d_-])((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|код(?:\s+активации)?|токен|секрет|пароль|api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code)["']?\s*(?:[:=]|->|=>|\s+(?:is|это)\s+|\s+))(?!(?:required|needed|invalid|missing|expired|not|no|unknown|hidden|true|false|yes|не|нет|требуется|скрыто)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu,
        '$1[скрыто]',
      );
  } /* DH2229D16-ZJV03 секрет в нике/подписи цели не едет в буфер */
  function cleanTextLine(v, maxChars) {
    if (typeof v !== 'string') return '';
    let stripped = '';
    const chars = [...scrubShareSecret230(v)]; /* DH2229D16-ZJV03 */
    for (let ci = 0; ci < chars.length; ci++) {
      const ch = chars[ci];
      const code = ch.codePointAt(0);
      // ПЛОК1-230: bidi/zero-width (U+202E, U+200B и родня) не уезжают
      // в буфер обмена — они переворачивают/прячут текст статистики.
      // ПАQ230: + C1, soft hyphen, U+2028/2029, U+206A–206F, U+180E.
      // DG12/FB15-230: невидимки obs-card (U+3164, U+2800, U+034F…),
      // tag-знаки и одиночные суррогаты — невидимый суффикс.
      const invisible =
        [
          0x034f, 0x115f, 0x1160, 0x17b4, 0x17b5, 0x2800, 0x3164, 0xffa0, 0xfffe, 0xffff, 0x00ad,
          0x180e, 0xfeff, 0x061c,
        ].includes(code) ||
        [
          [0xfff9, 0xfffb],
          [0x200b, 0x200f],
          [0x202a, 0x202e],
          [0x2060, 0x2064],
          [0x2066, 0x206f],
          [0xe0000, 0xe007f],
          [0xd800, 0xdfff],
        ].some(([lo, hi]) => code >= lo && code <= hi);
      const lineBreak =
        code < 32 ||
        code === 127 ||
        (code >= 0x80 && code <= 0x9f) ||
        code === 0x2028 ||
        code === 0x2029;
      // JT-230: ZWJ между emoji — часть графемы (семья 👨‍👩‍👧), не
      // невидимка; одиночный/краевой ZWJ по-прежнему срезается.
      const zwjJoin =
        code === 0x200d &&
        ci > 0 &&
        ci + 1 < chars.length &&
        /\p{Extended_Pictographic}/u.test(chars[ci - 1]) &&
        /\p{Extended_Pictographic}/u.test(chars[ci + 1]);
      stripped += lineBreak ? ' ' : invisible && !zwjJoin ? '' : ch;
    }
    // HX01-230: копируемый текст не пингует Discord/Telegram:
    // @everyone/@here/<@id> в нике/цели — полноширинная @, не пинг.
    stripped = stripped.replace(/@/g, '＠');
    // IS13-230: markdown ника/цели не форматирует/не прячет статистику.
    // KS04-230: URL в нике/цели — не кликабельный автолинк в
    // Discord/Telegram: схема и www. нейтрализуются полноширинными.
    stripped = stripped
      .replace(/([a-z][a-z0-9+.-]*):\/\//gi, '$1：//')
      .replace(/\bwww\./gi, 'www．')
      .replace(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?![a-z0-9-])/gi, (m) => m.replace(/\./g, '．')) // ПDH0314D16-UF03 + ПDH0509D16-VP03 голый домен перед пунктуацией/портом/скобкой не автолинковывается
      .replace(/_/g, '＿') // П26DJ-SB05 подчёркивание markdown нейтрализуется, как остальные знаки
      .replace(/\*/g, '＊')
      .replace(/\|/g, '｜')
      .replace(/`/g, '｀')
      .replace(/~/g, '～')
      .replace(/\[/g, '［')
      .replace(/\]/g, '］');
    // JT-230: обрезка по графемам — флаг (пара RI) и ZWJ-последова-
    // тельность не режутся пополам; без Segmenter — по кодовым точкам
    // с ручной склейкой RI-пар/ZWJ/combining.
    const text = stripped.replace(/\s+/g, ' ').trim();
    let graphemes;
    try {
      graphemes = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map(
        (s) => s.segment,
      );
    } catch {
      graphemes = [];
      for (const ch of text) {
        const code = ch.codePointAt(0);
        const prev = graphemes[graphemes.length - 1];
        const prevCodes = prev ? [...prev].map((c) => c.codePointAt(0)) : [];
        const join =
          prev &&
          (code === 0x200d ||
            prevCodes[prevCodes.length - 1] === 0x200d ||
            /\p{M}/u.test(ch) ||
            (code >= 0x1f1e6 &&
              code <= 0x1f1ff &&
              prevCodes.length === 1 &&
              prevCodes[0] >= 0x1f1e6 &&
              prevCodes[0] <= 0x1f1ff));
        if (join) graphemes[graphemes.length - 1] = prev + ch;
        else graphemes.push(ch);
      }
    }
    return graphemes.slice(0, maxChars).join('');
  }
  function cleanNick(v) {
    const nick = cleanTextLine(v, 64);
    // FZ17-230: ник из одних variation-selector/combining — невидимый,
    // честно отсутствует, а не мусор в копируемом тексте.
    // KS10-230: модификатор оттенка кожи (Sk) сам по себе — не ник.
    const visible = nick
      .replace(/\p{M}|[\uFE00-\uFE0F\u{E0100}-\u{E01EF}\u{1F3FB}-\u{1F3FF}]/gu, '')
      .trim();
    return visible ? nick : '';
  }
  function buildStatsText(input, lang) {
    // HF03e-230: снимок входа и вложенных объектов без бросающих геттеров.
    const d = pick(input, ['nickname', 'career', 'session', 'streak', 'goal', 'language']);
    for (const [k, ks] of [
      ['career', ['totalBattles', 'regularBattles', 'winrate', 'avgDamage']],
      ['session', ['battles', 'wins', 'winrate', 'avgDamage']],
      ['streak', ['n', 'kind']],
      ['goal', ['label', 'pct', 'done']],
    ])
      if (d[k]) d[k] = pick(d[k], ks);
    const copyLang = normLangZLV0144(lang) || normLangZLV0144(d.language) || 'ru'; // ПDH0144D17-ZLV02 явный ru-RU не перекрывается языком данных
    const L =
      copyLang === 'en'
        ? {
            career: 'Career',
            session: 'Session',
            streak: 'Streak',
            goal: 'Daily goal',
            winrate: 'winrate',
            avgDamage: 'avg damage',
            totalAll: 'total in all modes',
            noBattles: 'no battles yet',
            inRow: 'in a row',
            done: 'done',
          }
        : copyLang === 'uk'
          ? {
              career: "Кар'єра",
              session: 'Сесія',
              streak: 'Серія',
              goal: 'Ціль дня',
              winrate: 'вінрейт',
              avgDamage: 'сер. шкода',
              totalAll: 'усього в усіх режимах',
              noBattles: 'боїв ще не було',
              inRow: 'поспіль',
              done: 'виконана',
            }
          : {
              career: 'Карьера',
              session: 'Сессия',
              streak: 'Серия',
              goal: 'Цель дня',
              winrate: 'винрейт',
              avgDamage: 'ср. урон',
              totalAll: 'всего во всех режимах',
              noBattles: 'боёв ещё не было',
              inRow: 'подряд',
              done: 'выполнена',
            };
    const pluralCopy = (n, ru, en, uk) =>
      copyLang === 'en' ? (n === 1 ? en[0] : en[1]) : pluralRu(n, ...(copyLang === 'uk' ? uk : ru));
    const lines = [];
    const nick = cleanNick(d.nickname);
    lines.push('Blitz Stats' + (nick ? ' — ' + nick : ''));
    const c = d.career || null;
    let subsetBound = null; // AR234: граница сессии/серии ниже
    if (c) {
      const parts = [];
      // ПАQ230: битый totalBattles не прячет валидный regularBattles.
      const totalCount = strictCount(c.totalBattles);
      const regularCount = strictCount(c.regularBattles);
      // ПBO7-230: total=0 не прячет валидные regularBattles.
      // DG11-230: total < regular — противоречие (total включает
      // regular): печатаем больший счётчик, а не заниженную карьеру.
      const bCount =
        totalCount != null && regularCount != null
          ? Math.max(totalCount, regularCount)
          : (totalCount ?? regularCount);
      // AR234 (QC 08:54): сессия и серия — подмножество обычных боёв
      // (дельта/журнал обычных), не всех режимов: граница — обычные,
      // когда известны, иначе total как единственный известный потолок.
      subsetBound = regularCount != null ? regularCount : totalCount;
      // П28NT28DH-NT02: винрейт/средний — обычных боёв, рядом с ними
      // обычные бои всегда, и при большем total; total — отдельной частью.
      const mainCount = regularCount != null ? regularCount : bCount;
      const b = fmtCount(mainCount, copyLang);
      if (b)
        parts.push(
          b +
            ' ' +
            (regularCount != null
              ? pluralCopy(
                  mainCount || 0,
                  ['обычный бой', 'обычных боя', 'обычных боёв'],
                  ['regular battle', 'regular battles'],
                  ['звичайний бій', 'звичайні бої', 'звичайних боїв'],
                )
              : pluralCopy(
                  mainCount || 0,
                  ['бой', 'боя', 'боёв'],
                  ['battle', 'battles'],
                  ['бій', 'бої', 'боїв'],
                )),
        ); /* DH1729D16-ZFX08 обычные бои подписаны */
      // CT19-230: при известных 0 обычных боёв винрейта/среднего нет.
      // HJ09-230: счётчик выше COUNT_MAX/неизвестен не прячет валидные
      // винрейт и средний урон — опускается только сам счётчик.
      // П28NP28-NP05: показанные 0 боёв — без винрейта/среднего.
      if (mainCount == null || mainCount > 0) {
        // П28NT28DH-NT03: процент обязан быть достижим при числе боёв
        // (1 бой не даёт 50%): подразумеваемые победы — почти целое.
        const wrNum = strictPct(c.winrate);
        const wrOk =
          wrNum != null &&
          (mainCount == null ||
            Math.abs((wrNum * mainCount) / 100 - Math.round((wrNum * mainCount) / 100)) <=
              (mainCount * 0.005) / 100 + 1e-9);
        const wr = wrOk ? fmtPct(c.winrate, copyLang) : null;
        if (wr) parts.push(L.winrate + ' ' + wr);
        const dmg = fmtNum(c.avgDamage, mainCount, copyLang);
        if (dmg) parts.push(L.avgDamage + ' ' + dmg);
      }
      if (totalCount != null && regularCount != null && totalCount > regularCount)
        parts.push(L.totalAll + ': ' + fmtCount(totalCount, copyLang));
      if (parts.length) lines.push(L.career + ': ' + parts.join(' · '));
    }
    const s = d.session || null;
    const sBattles = s ? strictCount(s.battles) : null;
    // IS14-230: сессия больше карьеры — противоречие, не два факта.
    if (sBattles != null && !(subsetBound != null && sBattles > subsetBound)) {
      if (sBattles > 0) {
        const parts = [
          fmtCount(sBattles, copyLang) +
            ' ' +
            pluralCopy(
              sBattles,
              ['бой', 'боя', 'боёв'],
              ['battle', 'battles'],
              ['бій', 'бої', 'боїв'],
            ),
        ];
        const sWins = strictCount(s.wins);
        // Побед больше боёв не бывает: битый счётчик опускается.
        if (sWins != null && sWins <= sBattles)
          parts.push(
            fmtCount(sWins, copyLang) +
              ' ' +
              pluralCopy(
                sWins,
                ['выигрыш', 'выигрыша', 'выигрышей'],
                ['win', 'wins'],
                ['виграш', 'виграші', 'виграшів'],
              ),
          ); // П28MX28-MX05 группировка как у боёв
        // CT19-230: счётчики главнее присланного процента.
        // EH12-230: obecne, ale bite wins (5.5) nie odblokowuja
        // niezweryfikowanego winrate z tego samego zapisu.
        const winsPresent =
          s.wins !== undefined &&
          s.wins !== null &&
          !(
            typeof s.wins === 'string' && s.wins.trim() === ''
          ); /* DH2106D16-ZIP11 пустая строка — отсутствие, не битое число */
        const wr =
          sWins != null && sWins <= sBattles
            ? fmtPct((100 * sWins) / sBattles, copyLang)
            : winsPresent
              ? null
              : (() => {
                  const sw = strictPct(s.winrate);
                  return sw != null &&
                    Math.abs((sw * sBattles) / 100 - Math.round((sw * sBattles) / 100)) <=
                      (sBattles * 0.005) / 100 + 1e-9
                    ? fmtPct(s.winrate, copyLang)
                    : null;
                })(); // П28OC28DH-OC05 достижимость процента сессии
        if (wr) parts.push(L.winrate + ' ' + wr);
        const dmg = fmtNum(s.avgDamage, sBattles, copyLang);
        if (dmg) parts.push(L.avgDamage + ' ' + dmg);
        lines.push(L.session + ': ' + parts.join(' · '));
      } else {
        lines.push(L.session + ': ' + L.noBattles);
      }
    }
    const streakN = d.streak ? strictCount(d.streak.n) : null;
    // ZDN10: kind серии по значению — 'w'/'l' с пробелами тот же вид, что 'W'/'L'.
    const streakKind =
      d.streak && typeof d.streak.kind === 'string' ? d.streak.kind.trim().toUpperCase() : null;
    // JQ10b-230: сессия скрыта как противоречие (больше карьеры) —
    // серия из той же сессии не печатается отдельным «фактом».
    const sessionContradiction = sBattles != null && subsetBound != null && sBattles > subsetBound;
    // IS15-230: счётчик карьеры присутствует, но невозможен (>COUNT_MAX):
    // серия без границы сессии не факт.
    const careerCountInvalid =
      !!c &&
      [c.totalBattles, c.regularBattles].some(
        (v) =>
          v !== undefined &&
          v !== null &&
          !(typeof v === 'string' && v.trim() === '') &&
          strictCount(v) == null /* DH2106D16-ZIP11 */,
      );
    /* DH1729D16-ZFW04 серия не противоречит победам сессии */
    const streakWinsZFW = s ? strictCount(s.wins) : null;
    // DH0206D17-ZLX09: присутствующие битые победы (wins>боёв/не счётчик)
    // серию не разблокируют — битый счётчик не пропускает проверку.
    const streakWinsPresentZLX =
      !!s &&
      s.wins !== undefined &&
      s.wins !== null &&
      !(typeof s.wins === 'string' && s.wins.trim() === '');
    const streakWinsOkZFW =
      !streakWinsPresentZLX ||
      (streakWinsZFW != null &&
        (sBattles == null || streakWinsZFW <= sBattles) &&
        (streakKind === 'W'
          ? streakN != null && streakN <= streakWinsZFW
          : streakKind === 'L'
            ? sBattles == null || (streakN != null && streakN <= sBattles - streakWinsZFW)
            : true));
    // EH11-230: seria dluzsza niz znana sesja to sprzeczne dane, nie fakt.
    if (
      !sessionContradiction &&
      streakN != null &&
      streakN > 0 &&
      (sBattles == null || streakN <= sBattles) &&
      // HX03-230: серия длиннее известной карьеры — противоречие.
      (subsetBound == null || streakN <= subsetBound) &&
      (!careerCountInvalid || (sBattles != null && streakN <= sBattles)) &&
      (streakKind === 'W' || streakKind === 'L') &&
      streakWinsOkZFW /* DH1729D16-ZFW04 */
    ) {
      lines.push(
        L.streak +
          ': ' +
          fmtCount(streakN, copyLang) +
          ' ' +
          (streakKind === 'W'
            ? pluralCopy(
                streakN,
                ['выигрыш', 'выигрыша', 'выигрышей'],
                ['win', 'wins'],
                ['виграш', 'виграші', 'виграшів'],
              )
            : pluralCopy(
                streakN,
                ['поражение', 'поражения', 'поражений'],
                ['loss', 'losses'],
                ['поразка', 'поразки', 'поразок'],
              )) +
          ' ' +
          L.inRow,
      );
    }
    // ПАQ230: подпись цели чистится как ник и режется по длине — bidi/
    // управляющие символы и простыня в буфер обмена не уезжают.
    // HX02-230: подпись цели только из невидимок — цели нет (как ник).
    const goalLabel = d.goal ? cleanNick(d.goal.label) : '';
    if (goalLabel) {
      const pctNum = strictPct(d.goal.pct);
      const pct = fmtPct(d.goal.pct, copyLang);
      // HX05-230: done при известном pct<100 — противоречие, печатаем pct.
      // JQ10a-230: присутствующий, но мусорный pct done не подтверждает.
      const pctPresent =
        d.goal.pct !== undefined &&
        d.goal.pct !== null &&
        !(typeof d.goal.pct === 'string' && d.goal.pct.trim() === ''); /* DH2106D16-ZIP11 */
      // ZDN09: done по значению ('true'/1/да из синка), не только === true.
      const doneFlag =
        d.goal.done === true ||
        d.goal.done === 1 ||
        d.goal.done === 1n /* DH1726D16-ZFT04 */ ||
        (typeof d.goal.done === 'string' &&
          ['true', '1', 'yes', 'y', 'on', 'enabled', 'да', 'вкл', 'включено'].includes(
            d.goal.done.trim().toLowerCase(),
          ));
      const done =
        doneFlag && ((!pctPresent && pctNum == null) || (pctNum != null && pctNum >= 100));
      lines.push(
        L.goal +
          ': ' +
          goalLabel +
          (done ? ' — ' + L.done + ' ✓' : pct != null ? ' (' + pct + ')' : ''),
      );
    }
    return lines.join('\n');
  }
  return { buildStatsText, fmtPctNum };
}

module.exports = { createWidgetStatsText };
