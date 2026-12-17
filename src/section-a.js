// Blitz Stats — раздел А списка 2.2.8 (пакет П1): чистые функции.
// №6 прогноз топ-танков, №11 свой архив сезонов + «где я» по mm_rating,
// №13 мини-график формы, №3 фундамент парсинга экрана результатов,
// №17 фундамент i18n (RU по умолчанию). Без сети, без выдуманных цифр:
// нет данных — честный null/«недостаточно данных».
// Распил порция 23: №6 прогноз и №11 сезонный архив —
// section-a-core.js дословно; здесь №13/№3/№17.

const Trend = require('./trend.js');
const { strictCount, validDateStr } = require('./strict-num230.js');
const {
  validWins,
  forecastTopTanks,
  recentTankForm,
  leagueOf,
  updateSeasonArchive,
  seasonView,
  FORECAST_MIN_BATTLES,
  foldMixedOcrWords,
  ocrResultLayout,
} = require('./section-a-core.js');

// ---------- №13: мини-график формы за 7 дней ----------
// Точки — винрейт каждого дня окна по дельтам снимков (та же честность
// разрывов, что trend.js: дельта через пропуск снимков дню не
// приписывается). Нет дельты дня — точка отсутствует, линия рвётся.
function trendSparkline(snapshots, opts) {
  const days = 7;
  // Опции читаются один раз снимком: бросающий геттер — честная
  // пустая серия, а не исключение построения графика.
  let todayRaw;
  let shiftRaw;
  try {
    const o = opts && typeof opts === 'object' ? opts : {};
    todayRaw = o.todayStr;
    shiftRaw = o.shiftDay;
  } catch (_e) {
    return { points: [], polyline: '', days: days };
  }
  const today = validDateStr(todayRaw) ? todayRaw : null;
  if (!today) return { points: [], polyline: '', days: days };
  const shift = typeof shiftRaw === 'function' ? shiftRaw : null;
  const endZFI = today < '0000-01-07' ? '0000-01-07' : today; // ПDH1646D16-ZFI03 окно у границы календаря не уходит в отрицательный год
  const dayKey = (offset) => {
    const pZFI = endZFI.split('-');
    const xZFI = new Date(Date.UTC(2000, +pZFI[1] - 1, +pZFI[2]));
    xZFI.setUTCFullYear(+pZFI[0]);
    xZFI.setUTCDate(xZFI.getUTCDate() + offset);
    const yZFI = xZFI.getUTCFullYear();
    const padZFI = (v) => String(v).padStart(2, '0');
    const own =
      yZFI < 0
        ? '0000-01-01'
        : yZFI > 9999
          ? '9999-12-31'
          : String(yZFI).padStart(4, '0') +
            '-' +
            padZFI(xZFI.getUTCMonth() + 1) +
            '-' +
            padZFI(xZFI.getUTCDate()); // ПDH1646D16-ZFI03 валидные различные даты окна
    if (!shift) return own;
    let shifted = null;
    try {
      shifted = shift(today, offset);
    } catch (_e) {
      shifted = null;
    }
    // Чужой сдвиг принимается только с верной семантикой: валидная,
    // но другая дата дублировала бы один день окна.
    return validDateStr(shifted) && shifted === own ? shifted : own;
  };
  const byDate = {};
  Trend.snapshotDeltas(snapshots).forEach((d) => {
    // Дельта через откат снимка честна тем же исключением, что в
    // тренде: разрыв в два дня из-за отката день не теряет.
    if (d.gapDays > 1 && !(d.rollbackGap && d.gapDays <= 2)) return;
    byDate[d.date] = d;
  });
  const points = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = dayKey(-i);
    const d = byDate[date];
    // 2.2.9 wiring: winsKnown=false — победы дня неизвестны, точка
    // честно отсутствует, а не рисует 0% по подставленному нулю.
    points.push({
      date: date,
      battles: d && strictCount(d.battles) != null ? d.battles : null, // ПDH1646D16-ZFI05 нет дельты дня — бои неизвестны, не ноль
      winrate:
        d &&
        strictCount(d.battles) > 0 &&
        validWins(d.wins, d.battles) != null &&
        d.winsKnown !== false
          ? (() => {
              const v =
                Number((2000n * BigInt(d.wins) + BigInt(d.battles)) / (2n * BigInt(d.battles))) /
                10; /* DH2349D16-ZKR01 точная половина десятой half-up из целых счётчиков, не float toFixed */
              return d.wins < d.battles && v >= 100 ? 99.9 : d.wins > 0 && v <= 0 ? 0.1 : v;
            })()
          : null,
    });
  }
  const present = points.filter((p) => p.winrate != null);
  // DH1614-KC10: сегменты рвутся на null-днях; polyline — только
  // единый непрерывный сегмент, не склейка через дни без данных.
  const segments = [];
  let curSeg = [];
  points.forEach((p, idx) => {
    if (p.winrate == null) {
      if (curSeg.length) segments.push(curSeg);
      curSeg = [];
      return;
    }
    const x = Math.round((idx / (days - 1)) * 1000) / 10;
    const y = Math.round((100 - Math.min(100, Math.max(0, p.winrate))) * 10) / 10;
    curSeg.push(x + ',' + y);
  });
  if (curSeg.length) segments.push(curSeg);
  const polyline = present.length >= 2 && segments.length === 1 ? segments[0].join(' ') : '';
  return {
    points: points,
    polyline: polyline,
    segments: segments.map((s) => s.join(' ')),
    days: days,
  };
}

// ---------- №3 (фундамент): парсинг текста экрана результатов ----------
// Полная реализация — №152 (пакет П8). Здесь чистый парсер уже
// распознанного текста: победа/поражение, урон, фраги, опыт. Сомнение —
// null, а не догадка: два разных числа у одной подписи = воздержаться.
function parseBattleResultText(text) {
  // ПDH0109D17-ZLP12: кап входа 20000, как парсеры медалей: факт
  // исхода/цифр далеко за капом экраном результатов не считается и
  // мегабайтный вход не вешает чистые ядра.
  const s = (typeof text === 'string' ? text : String(text || '')).slice(0, 20000);
  // DH1549-JN01: узкие юникод-пробелы тысяч (U+2009/U+202F и родня) —
  // тот же разделитель, что обычный пробел, а не обрезка числа до 3.
  const lower = foldMixedOcrWords(
    s
      // ПDH0109D17-ZLP06: полноширинный ASCII и не-ASCII десятичные
      // цифры — те же подписи/цифры, а не молча потерянное поле при high.
      .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
      .replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F]/g, (ch) =>
        String(ch.charCodeAt(0) % 16 > 9 ? ch.charCodeAt(0) - 0x966 : ch.charCodeAt(0) % 16),
      )
      .toLowerCase()
      .replace(/[\u1680\u2000-\u200a\u202f\u205f\u3000]/g, ' ')
      .replace(/\u2212/g, '-') /* DH2026D16-ZIH02 юникод-минус кредитов — тот же знак */
      .replace(
        /(?<=\d[ \t])(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?|\d{1,2}:\d{2}(?::\d{2})?|v?\d+\.\d+)(?![\p{L}\d])/gu,
        ' ',
      ), // ZM03 дата/время/версия голым токеном после значения — не неоднозначность поля
  )
    // DH1814-MQ06+П28KV28-KX04: буква вместо цифры внутри числового
    // токена (3O56, l234, I056 после lower -> i056) — та же цифра;
    // токен без единой цифры и хвост 0x10/3e3 отравляют поле как раньше.
    .replace(
      /(?<![\p{L}\d])(?=[\dOoIil\u041e\u043e\u0406\u0456]*\d)[\dOoIil\u041e\u043e\u0406\u0456]{2,}(?![\p{L}\d])/gu,
      (tok) => tok.replace(/[Oo\u041e\u043e]/g, '0').replace(/[Iil\u0406\u0456]/g, '1'),
    );
  let win = null;
  // ПCY21-230: «не победа» — не победа. П28NR28DH-NR01: окно отрицания
  // с промежуточным словом (QJ04) — всем исходам: «не была победа»,
  // «not a victory» тоже не исход. DH0644-VK01: de/fr/es/pl/tr/cs/pt.
  // П31E-JN03: фраза задачи/цели («Задача: победа в бою») вырезается из
  // текста исхода целиком: она не исход и не глушит явный исход рядом
  // («Ничья … Задача: победа» — ничья, а не потерянный бой).
  const lowerOutcome = lower.replace(
    /(?<![\p{L}])(?:цель|задача|ціль|мета|завдання|target|goal|objective)(?:\s+[\p{L}\d]+){0,4}?\s*[:\-—–]?\s*(?:победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия)(?![\p{L}])/gu,
    ' ',
  );
  const negWin =
    /(?<![\p{L}])(?:не|not|no|ні|kein|keine|pas de|nie|hayır|hayir|não|nao|non)\s+(?:(?:a|an|the|really|quite|clear|obvious|definite|real|true|full|complete|была|было|был|были|совсем|вовсе|далеко|явная|явной|явну|явна|справжня|є|це|зовсім|була|було|був|були)\s+){0,2}(?:победа|victory|перемога|sieg|victoire|victoria|zwycięstwo|zwyciestwo|zafer|vítězství|vitezstvi|vitória|vitoria|vittoria)(?![\p{L}])/u.test(
      lowerOutcome,
    );
  const negLoss =
    /(?<![\p{L}])(?:не|not|no|ні|kein|keine|pas de|nie|hayır|hayir|não|nao|non)\s+(?:(?:a|an|the|really|quite|clear|obvious|definite|real|true|full|complete|была|было|был|были|совсем|вовсе|далеко|явная|явной|явну|явна|справжня|є|це|зовсім|була|було|був|були)\s+){0,2}(?:поражение|defeat|поразка|niederlage|défaite|defaite|derrota|porażka|porazka|yenilgi|mağlubiyet|maglubiyet|porážka|sconfitta)(?![\p{L}])/u.test(
      lowerOutcome,
    );
  // DH1814-MQ04: «не ничья» — не ничья, тем же словарём отрицания.
  const negDraw =
    /(?<![\p{L}])(?:не|not|no|ні|kein|keine|pas de|nie|hayır|hayir|não|nao|non)\s+(?:(?:a|an|the|really|quite|clear|obvious|definite|real|true|full|complete|была|было|был|были|совсем|вовсе|далеко|явная|явной|явну|явна|справжня|є|це|зовсім|була|було|був|були)\s+){0,2}(?:ничья|нічия|draw|unentschieden|match nul|égalité|egalite|empate|remis|beraberlik|remíza|remiza|pareggio)(?![\p{L}])/u.test(
      lowerOutcome,
    );
  // DH2049-H/F02: отрицание после результата («победа не засчитана»)
  // — результат не состоялся, win честно null, а не победа/поражение.
  const negatedResult =
    // П29PV29-PV01: вспомогательный глагол по обе стороны отрицания
    // («победа не была засчитана», «victory was not counted») — тот же
    // несостоявшийся исход, не победа high.
    /(?<![\p{L}])(?:победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия|sieg|victoire|victoria|zwycięstwo|zwyciestwo|zafer|vítězství|vitezstvi|vitória|vitoria|vittoria|sconfitta|niederlage|défaite|defaite|derrota|porażka|porazka|yenilgi|mağlubiyet|maglubiyet|porážka|unentschieden|match nul|égalité|egalite|empate|remis|beraberlik|remíza|remiza|pareggio)(?![\p{L}])\s+(?:(?:была|было|был|были|was|were|is|are|був|була|було|були)\s+)?(?:не|not|ні|nicht|pas|no|nie|değil|degil|não|nao|non)\s+(?:(?:была|было|был|были|was|were|is|are|був|була|було|були)\s+)?(?:засчитан\p{L}*|зарахован\p{L}*|counted|credited|gewertet|compté|contada|zaliczone|sayıldı|zapocítáno|contado|conteggiata|conteggiato)(?![\p{L}])/u.test(
      lowerOutcome,
    ) ||
    // П29PV29-PV02: квалификатор («почти победа») и вопросительное
    // отрицание («победа? нет») — не исход боя, честный null.
    /(?<![\p{L}])(?:почти|едва\s+не|чуть\s+не|almost|nearly|майже|ледь\s+не)\s+(?:победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия)(?![\p{L}])/u.test(
      lowerOutcome,
    ) ||
    /(?<![\p{L}])(?:победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия)(?![\p{L}])\s*\?\s*(?:нет|no|not|ні)(?![\p{L}])/u.test(
      lowerOutcome,
    ) ||
    /(?<![\p{L}])(?:цель|задача|ціль|мета|завдання|target|goal|objective)(?:\s+[\p{L}\d]+){0,4}?\s*[:\-—–]?\s*(?:победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия)(?![\p{L}])/u.test(
      /* ПDH0526D16-VR02 цель с промежуточными словами — не исход */
      lowerOutcome,
    ) ||
    /(?<![\p{L}])(?:победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия)(?![\p{L}])\s+(?:близка|близок|близко|близька|близький|близько|near|close|soon|скоро|недалеко)(?![\p{L}])/u.test(
      lowerOutcome,
    ) ||
    // ПDH0109D17-ZLP05: идиома близкой, но не состоявшейся победы
    // («победа не за горами», victory around the corner) — не исход.
    /(?<![\p{L}])(?:победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия)(?![\p{L}])\s+(?:(?:уже|вже|совсем|is|are|was|were)\s+)?(?:не\s+за\s+горами|not\s+far(?:\s+away)?|around\s+the\s+corner|on\s+the\s+horizon|within\s+reach|in\s+sight)(?![\p{L}])/u.test(
      lowerOutcome,
    ) ||
    /(?<![\p{L}])(?:не\s+за\s+горами)\s+(?:победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия)(?![\p{L}])/u.test(
      lowerOutcome,
    ) ||
    /(?<![\p{L}])(?:близкая|близкий|близкое|близька|близький|near|close)\s+(?:победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия)(?![\p{L}])/u.test(
      lowerOutcome,
    ) ||
    /(?<![\p{L}])(?:будет|будут|буде|будуть|если|якщо|надеюсь|надеемся|хочу|will|would|hope|hoping|if)(?:\s+\p{L}+){0,3}\s+(?:победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия)(?![\p{L}])/u.test(
      lowerOutcome,
    ) /* ПDH1246D16-ZCX10 будущее/условие перед исходом — win честно null */ ||
    /(?<![\p{L}])(?:победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия)(?![\p{L}])\s+(?:завтра|послезавтра|потом|позже|вчера|позавчера|tomorrow|yesterday|later)(?![\p{L}])/u.test(
      lowerOutcome,
    ) /* ПDH1246D16-ZCX10 */ ||
    /(?<![\p{L}])(?:победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия)(?![\p{L}])(?:\s+\p{L}+){0,3}\s+(?:следующ\p{L}*|прошл\p{L}*|предыдущ\p{L}*|предстоящ\p{L}*|наступн\p{L}*|попередн\p{L}*|next|previous|following)(?![\p{L}])/u.test(
      lowerOutcome,
    ) /* ПDH1246D16-ZCX10 исход следующего/прошлого боя — не текущий */ ||
    /(?<![\p{L}])(?:победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия)(?![\p{L}])\s*\?/u.test(
      lowerOutcome,
    ); /* ПDH1246D16-ZCX10 вопросительный исход — не факт */ // ПDH0426D16-UZ03 цель и близкая победа — не исход боя
  // DH1549-JN04: украинский исход — тот же словарь, что украинские подписи полей.
  const hasWin =
    !negWin &&
    /(?<![\p{L}])(?:победа|victory|перемога|sieg|victoire|victoria|zwycięstwo|zwyciestwo|zafer|vítězství|vitezstvi|vitória|vitoria|vittoria)(?![\p{L}])/u.test(
      lowerOutcome,
    );
  const hasLoss =
    !negLoss &&
    /(?<![\p{L}])(?:поражение|defeat|поразка|niederlage|défaite|defaite|derrota|porażka|porazka|yenilgi|mağlubiyet|maglubiyet|porážka|sconfitta)(?![\p{L}])/u.test(
      lowerOutcome,
    );
  // DH1549-JN03: явная ничья — исход; слово «победа» в блоке задачи рядом
  // не превращает её в победу (как пара победа+поражение — воздержаться).
  const hasDraw =
    !negDraw &&
    /(?<![\p{L}])(?:ничья|нічия|draw|unentschieden|match nul|égalité|egalite|empate|remis|beraberlik|remíza|remiza|pareggio)(?![\p{L}])/u.test(
      lowerOutcome,
    );
  // П25DE-RL05+П28NR28DH-NR02: исход с чужим владельцем/отрицанием
  // принадлежности («Победа не наша/не за нами/за противником»,
  // «victory for the enemy», «their victory», «их победа») — не свой
  // результат: win честно null, запись по нему не делается.
  const foreignOutcome =
    /(?<![\p{L}])(?:победа|поражение|ничья|victory|defeat|draw|нічия|unentschieden|empate|remis|перемога|поразка|sieg|victoire|victoria|zwycięstwo|zwyciestwo|zafer|vítězství|vitezstvi|vitória|vitoria|vittoria|sconfitta|niederlage|défaite|defaite|derrota|porażka|porazka|yenilgi|mağlubiyet|maglubiyet|porážka|sconfitta)(?![\p{L}])\s+(?:не\s+(?:(?:совсем|вовсе|далеко|ещё|еще|таки|зовсім|зовсім-то)\s+)?(?:наш[а-яёіїєґ]*|моя|мій|за\s+(?:нами|мной|мною|нашей\s+командой))|за\s+(?:противник[а-яё]*|враг[а-яё]*|соперник[а-яё]*|ними|ним)|противник[а-яё]*|враг[а-яё]*|соперник[а-яё]*|чуж[а-яё]*|enemy|opponent|not\s+ours|for\s+(?:the\s+)?(?:enemy|opponent|them|their\s+team))/u.test(
      lowerOutcome,
    ) ||
    /(?<![\p{L}])(?:противник[а-яё]*|враг[а-яё]*|соперник[а-яё]*|чуж[а-яёіїєґ]*|вражеск[а-яё]*|ворож[а-яёіїєґ]*|enemy|opponent|their|их|їх|їхня|їхній)(?:'s)?\s+(?:победа|поражение|ничья|victory|defeat|draw|нічия|unentschieden|empate|remis|перемога|поразка|sieg|victoire|victoria|zwycięstwo|zwyciestwo|zafer|vítězství|vitezstvi|vitória|vitoria|vittoria|sconfitta|niederlage|défaite|defaite|derrota|porażka|porazka|yenilgi|mağlubiyet|maglubiyet|porážka|sconfitta)(?![\p{L}])/u.test(
      /* ПDH0109D17-ZLP04 прилагательное чужого владельца перед исходом — не свой результат */
      lowerOutcome,
    );
  if (!negatedResult && !foreignOutcome && !hasDraw && hasWin && !hasLoss) win = true;
  else if (!negatedResult && !foreignOutcome && !hasDraw && hasLoss && !hasWin) win = false;
  // П27HK-YH01: ничья — тем же словарём, что победа/поражение: конфликт
  // исходов, отрицание до/после и чужой владелец draw не дают.
  const result =
    win === true
      ? 'win'
      : win === false
        ? 'loss'
        : hasDraw && !hasWin && !hasLoss && !negatedResult && !foreignOutcome
          ? 'draw'
          : null;
  // ПОКР230: число — только сразу за своей подписью (пробелы/:/=),
  // не через следующую подпись и не со следующей строки; минус не
  // срезается; разделители тысяч (3 056 / 3.056) — целое 3056, а
  // десятичный мусор (3.5) — воздержаться, не 3.
  const { numberFirst, ambiguousStems, mixedRanges } = ocrResultLayout(lower); // HP1339-01-230 + П26EF-UK01
  let impossibleFields = 0; /* DH1709D16-ZFR01 невозможное поле экрана — не high */
  function field(labels, max, stem, allowNegative) {
    /* DH2026D16-ZIH02 кредиты могут быть отрицательными */
    if (stem && ambiguousStems.has(stem)) {
      impossibleFields += 1;
      return null;
    } /* DH2026D16-ZIH01 */
    // П28OD28-OD02: подпись -> канонический stem поля.
    const stemOf = (w) =>
      /^(урон|шкод|damage|danno)/.test(w)
        ? 'урон'
        : /^(опыт|досвід|experience|xp|esperienza)/.test(w)
          ? 'опыт'
          : /^(кредит|credits?|crediti)/.test(w) /* DH2026D16-ZIH03 */
            ? 'кред'
            : 'фраг';
    const found = new Set();
    let poisoned = false;
    for (const label of labels) {
      // П28KV28-KX05/KX07: одиночная буква-цифра у подписи (Фраги O/l)
      // и тире-разделитель (Урон — 3056, Урон - 3056) — тот же экран;
      // минус вплотную к числу (Урон -3056) по-прежнему отравляет.
      const numPat = "([+-]?\\d(?:[\\d \\u00a0.,'’]*\\d)?|[o\\u043e]|[il\\u0456])"; // ZM04 апостроф тысяч внутри числа
      const re = numberFirst
        ? new RegExp('(?<![\\p{L}\\d])' + numPat + '[ \\t]+' + label + '(?![\\p{L}])', 'giu')
        : new RegExp(
            '(?<![\\p{L}])' +
              label +
              // DH2049-H/F01: хвост числа вплотную (3e3, 0x10, 50к, 12:30)
              // отравляет поле — остаток не выдаётся за цифру боя.
              '(?![\\p{L}])(?:[ \\t]*[:=\\u2014\\u2013][ \\t]*|[ \\t]+-[ \\t]+|[ \\t]*)' +
              numPat +
              "(%|\\s*[-/–—]\\s*\\d|[\\p{L}:][\\p{L}\\d:]*|['’_`;|\\\\]\\d[\\p{L}\\d]*)?", // П25BU-NV02
            'giu',
          );
      for (let m = re.exec(lower); m !== null; m = re.exec(lower)) {
        if (mixedRanges && mixedRanges.some((r) => m.index >= r.start && m.index < r.end))
          continue; /* П26EF-UK01 */
        // AE/HP1339-02-230+П28JP-KA04: квалифицированные значения
        // («средний/заблокированный урон», «помощь уроном», «свободный/
        // бонусный/базовый опыт»,
        // «дополнительные/премиум кредиты» и EN-аналоги) — не основное
        // поле боя и не отравляют его конфликтом второго числа.
        const before = lower.slice(Math.max(0, m.index - 40), m.index);
        // П29PV29-PV03: отрицание вплотную перед подписью («не урон»,
        // «без опыта») — поле не утверждается этим числом.
        if (/(?:^|[^\p{L}])(?:не|без|нет|ні|not|no|without)\s+$/u.test(before)) continue;
        const beforeQm =
          /(?:средн\p{L}*|заблокированн\p{L}*|потенциальн\p{L}*|свободн\p{L}*|бонусн\p{L}*|базов\p{L}*|дополнительн\p{L}*|премиум\p{L}*|полученн\p{L}*|принят\p{L}*|отриман\p{L}*|average|avg|blocked|potential|free|bonus|base|additional|premium|received|taken|assisted|assist|spotting|tracking|net|gross|ассист\p{L}*|помощ\p{L}*|содействи\p{L}*|поддержк\p{L}*|засвет\p{L}*|чист\p{L}*|грязн\p{L}*|чуж\p{L}*|командн\p{L}*|вражеск\p{L}*|союзн\p{L}*|суммарн\p{L}*|общ\p{L}*|team|enemy|allied|ally|opponent|total|cumulative|combined|сумарн\p{L}*|загальн\p{L}*|командн\p{L}*|gesamt\p{L}*|łączn\p{L}*|całkowit\p{L}*|toplam\p{L}*|celkov\p{L}*)\s+$/u.exec(
            /* ПDH0526D16-VR05/VR06 чужой/командный/суммарный/общий/total — не поле одного боя */
            before,
          );
        // Квалификатор после числа ДРУГОГО поля («кредиты 20000 премиум
        // урон 1000») уже принадлежит тому полю и это не касует.
        const prevField = beforeQm
          ? /(урон|опыт|кредит|фраг|шкод|досвід|damage|experience|credits?|frags?|kills?|destroyed|xp|danno|esperienza|crediti|distrutti)\p{L}*\s*[:=]?\s*[+-]?\d[\d\s.,]*\s*$/u.exec(
              before.slice(0, beforeQm.index),
            )
          : null;
        // ПDH0109D17-ZLP03: квалификатор производной величины един для
        // всех полей («бонусные кредиты» после опыта — не основные
        // кредиты, как «свободный опыт» после кредитов — не основной опыт).
        const qualPhrase =
          beforeQm &&
          /^(?:средн|заблокированн|потенциальн|свободн|бонусн|базов|дополнительн|премиум|ассист|помощ|содействи|поддержк|засвет|чист|грязн|average|avg|blocked|potential|free|bonus|base|additional|premium|assisted|assist|spotting|tracking|net|gross|полученн|принят|отриман|received|taken|чуж|командн|вражеск|союзн|суммарн|общ|team|enemy|allied|ally|opponent|total|cumulative|combined|сумарн|загальн|gesamt|łączn|całkowit|toplam|celkov)/u.test(
            beforeQm[0].trim(),
          );
        if (beforeQm && !(prevField && stemOf(prevField[1]) !== stem && !qualPhrase)) continue;
        // П28OD28-OD02: квалификатор ПОСЛЕ числа («кредиты 20000
        // чистыми», «урон 1000 в минуту», «опыт 500 бонусный») —
        // производная величина, как квалификатор перед подписью:
        // пропускается, основное поле не отравляет.
        const afterQ = lower.slice(m.index + m[0].length, m.index + m[0].length + 40);
        const afterQm =
          /^[\s,;:—–-]*(?:чист\p{L}*|грязн\p{L}*|средн\p{L}*|заблокированн\p{L}*|потенциальн\p{L}*|свободн\p{L}*|бонусн\p{L}*|базов\p{L}*|дополнительн\p{L}*|премиум\p{L}*|ассист\p{L}*|помощ\p{L}*|содействи\p{L}*|поддержк\p{L}*|засвет\p{L}*|net|gross|average|avg|blocked|potential|free|bonus|base|additional|premium|assisted|assist|spotting|tracking|dpm|в\s+(?:минуту|секунду|час|среднем)|за\s+(?:минуту|секунду)|per\s+(?:minute|second|hour|battle)|\/\s*(?:мин|сек)|за\s+(?:сессию|сесію|день|неделю|месяц)|в\s+сумме|всего|итого|суммарно|всього|сумарно|total|in\s+total|for\s+the\s+session|session\s+total|insgesamt|gesamt|au\s+total|en\s+total|no\s+total|łącznie|razem|toplamda|celkem)(?![\p{L}])/u.exec(
            /* ПDH0526D16-VR07 квалификатор после числа: за сессию/всего/total — не цифра одного боя */
            afterQ,
          );
        // Квалификатор со своей подписью следом («опыт 1234 свободный
        // опыт 50», «кредиты 45000 свободный опыт: 60») принадлежит
        // следующему полю, не этому: ПDH0109D17-ZLP03 подпись может
        // быть и чужого поля, предыдущее поле не съедается.
        if (
          afterQm &&
          !(
            /^(?:средн|заблокированн|потенциальн|свободн|бонусн|базов|дополнительн|премиум|ассист|помощ|содействи|поддержк|засвет|чист|грязн|net|gross|average|avg|blocked|potential|free|bonus|base|additional|premium|assisted|assist|spotting|tracking)/u.test(
              /* DH1506D16-ZEM06 чистые/net кредиты после валовых — своё поле, валовые не отравляются */
              afterQm[0].replace(/^[\s,;:—–-]+/, ''),
            ) &&
            /^\s+(?:урон|опыт|кредит|фраг|шкод|досвід|damage|experience|credits?|frags?|kills?|destroyed|xp|danno|esperienza|crediti|distrutti)\p{L}*(?![\p{L}])/u.test(
              afterQ.slice(afterQm[0].length),
            )
          )
        )
          continue;
        // П28OD28-OD01: колоночный диапазон «1000 - 2000 урон» —
        // второе число диапазона не цифра боя.
        if (
          numberFirst &&
          /\d\s*[-/–—]\s*$/.test(lower.slice(Math.max(0, m.index - 20), m.index))
        ) {
          poisoned = true;
          continue;
        }
        // Фронт C-230: диапазон/процент/дробь после числа — не цифра боя.
        if (m[2]) {
          poisoned = true;
          continue;
        }
        // П28KV28-KX06: двойной пробел тысяч (preserve_interword_spaces)
        // — тот же разделитель, что один; группы по 3 проверяются ниже.
        const token = m[1]
          .trim()
          .replace(/[ \u00a0]+/g, ' ')
          .replace(/[.,'’]+$/, '')
          .replace(/^\+/, '');
        const negTok = token.startsWith('-'); /* DH2026D16-ZIH02 */
        if (negTok && !allowNegative) {
          poisoned = true;
          continue;
        }
        const magTok = negTok ? token.slice(1) : token; /* DH2026D16-ZIH02 */
        let v = null;
        // П28KV28-KX05: одиночная буква-цифра у подписи.
        if (/^[o\u043e]$/i.test(magTok)) v = 0;
        else if (/^[il\u0456]$/i.test(magTok)) v = 1;
        else if (/^\d+$/.test(magTok)) v = +magTok;
        else if (/^\d{1,3}(?:[ \u00a0.,'’]\d{3})+$/.test(magTok))
          v = +magTok.replace(/[^0-9]/g, ''); // ZM04
        if (v != null && negTok) v = -v; /* DH2026D16-ZIH02 */
        if (v == null || Math.abs(v) > max) {
          poisoned = true;
          impossibleFields += 1;
        } /* DH1709D16-ZFR01 */ else found.add(v);
      }
    }
    if (poisoned || found.size > 1)
      impossibleFields += 1; /* DH2026D16-ZIH01 минус/диапазон/конфликт — не high */
    return !poisoned && found.size === 1 ? Array.from(found)[0] : null;
  }
  // П23CG-HD02: падежные формы подписей (урона/опыта/кредитов/фрагов и uk) — тот же экран результатов, а не null.
  const damage = field(
    // DH0644-VK01: подписи de/fr/es/pl/tr/cs/pt, длинные первыми.
    [
      'урона',
      'урону',
      'уроном',
      'урон',
      'шкоди',
      'шкоду',
      'шкода',
      'damage dealt',
      'damage',
      'schaden',
      'dégâts',
      'degats',
      'daño',
      'obrażenia',
      'obrazenia',
      'hasar',
      'poškození',
      'poskozeni',
      'danos',
      'dano',
      'danno', // ZM01 итальянская подпись урона
    ],
    50000, // DH1709-LL01: один физический кап боя везде (режимы с возрождением)
    'урон',
  );
  const frags = field(
    [
      'фрагов',
      'фрагам',
      'фрага',
      'фраги',
      'фрагів',
      'фраг',
      'frags',
      'frag' /* DH2026D16-ZIH03 единственное число */,
      'kills',
      'kill' /* DH2026D16-ZIH03 */,
      'уничтожено техники',
      'уничтожено',
      'vehicles destroyed',
      'destroyed',
      'abschüsse',
      'abschusse',
      'véhicules détruits',
      'vehicules detruits',
      'destruídos',
      'destruidos',
      'zniszczone',
      'fragi',
      'imha edilen',
      'zničené',
      'znicene',
      'veicoli distrutti',
      'distrutti', // ZM01 итальянская подпись фрагов
    ],
    14, // DH1709-LL01
    'фраг',
  );
  const xp = field(
    [
      'опыта',
      'опыту',
      'опытом',
      'опыт',
      'досвіду',
      'досвід',
      'expérience',
      'experiência',
      'experience',
      'experiencia',
      'erfahrung',
      'doświadczenie',
      'doswiadczenie',
      'deneyim',
      'zkušenosti',
      'zkusenosti',
      'esperienza', // ZM01 итальянская подпись опыта
      'xp',
    ],
    100000,
    'опыт',
  ); // C-230: множители уравнителя
  const credits = field(
    [
      'кредитов',
      'кредитам',
      'кредиты',
      'кредита' /* DH2026D16-ZIH03 единственное число и падежи */,
      'кредиту',
      'кредитом',
      'кредит',
      'кредитів',
      'кредити',
      'crédits',
      'créditos',
      'creditos',
      'credits',
      'credit' /* DH2026D16-ZIH03 */,
      'kredite',
      'kredyty',
      'kredity',
      'kredi',
      'crediti', // ZM01 итальянская подпись кредитов
    ],
    10000000 /* DH1946D16-ZHR06 единый кап кредитов боя, как карантин */,
    'кред',
    true /* DH2026D16-ZIH02 убыточный бой: кредиты отрицательны */,
  );
  const xpImpossibleZKA =
    xp === 0 &&
    ((damage != null && damage > 0) ||
      (frags != null &&
        frags >
          0)); /* DH2246D16-ZKA06 опыт 0 при уроне/фрагах — не факт, как карантин xpZeroWithDamage */
  const xpOutZKA = xpImpossibleZKA ? null : xp;
  const known = [win, damage, frags, xpOutZKA, credits].filter((v) => v != null).length;
  // methods36-D M22b: экран из одних нулей («Победа Урон 0 Опыт 0») —
  // не high: реальный бой даёт опыт > 0; нули = OCR прочитал пустые
  // поля/шаблон, а не результат. Кредиты входят в known.
  const allZero = damage === 0 && xp === 0 && (credits == null || credits === 0);
  const xpImpossible =
    xp === 0 &&
    ((damage != null && damage > 0) ||
      (frags != null && frags > 0)); /* DH1709D16-ZFR02 опыт 0 при уроне/фрагах невозможен */
  return {
    win: win,
    result: result,
    damage: damage,
    frags: frags,
    xp: xpOutZKA /* DH2246D16-ZKA06 */,
    credits: credits,
    confidence: allZero
      ? 'low'
      : impossibleFields > 0 || xpImpossible
        ? known >= 2
          ? 'medium'
          : 'low'
        : known >= 3
          ? 'high'
          : known >= 2
            ? 'medium'
            : 'low' /* DH1709D16-ZFR01/ZFR02 */,
    preliminary: true,
    note: 'Распознано со скриншота, предварительно; итог сверяется с официальными данными.',
  };
}

const { I18N } = require('./section-a-i18n230.js');
const LANGS = ['ru', 'en', 'uk'];

function normalizeLang(lang) {
  // ПBJ6-230: BCP47 из импорта/системы — en-US/EN/uk-UA/ua не падают в ru.
  const l = (
    typeof lang === 'string' ? lang : ''
  ) /* DH0006D17-ZKU04 не-строка — ru, бросающий toString не пробрасывается */
    .trim()
    .toLowerCase()
    .split(/[-_]/)[0];
  if (l === 'ua') return 'uk';
  return LANGS.includes(l) ? l : 'ru';
}
function translate(lang, key) {
  const l = normalizeLang(lang);
  if (typeof key !== 'string' || !key) return ''; // П29PS29-PS02 как web t
  const k = key;
  if (Object.hasOwn(I18N[l], k)) return I18N[l][k];
  if (Object.hasOwn(I18N.ru, k)) return I18N.ru[k];
  return k;
}
// Словарь — не мутабельный экспорт: вызывающий не перепишет переводы.
for (const lang of Object.keys(I18N)) Object.freeze(I18N[lang]);
Object.freeze(I18N);
Object.freeze(LANGS);
function i18nView(lang) {
  const l = normalizeLang(lang);
  return { lang: l, dict: Object.assign({}, I18N.ru, I18N[l]) };
}

module.exports = {
  forecastTopTanks: forecastTopTanks,
  recentTankForm: recentTankForm,
  leagueOf: leagueOf,
  updateSeasonArchive: updateSeasonArchive,
  seasonView: seasonView,
  trendSparkline: trendSparkline,
  parseBattleResultText: parseBattleResultText,
  normalizeLang: normalizeLang,
  translate: translate,
  i18nView: i18nView,
  I18N: I18N,
  LANGS: LANGS,
  FORECAST_MIN_BATTLES: FORECAST_MIN_BATTLES,
};
