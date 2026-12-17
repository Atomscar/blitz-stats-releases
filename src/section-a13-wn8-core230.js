// section-a13-wn8-core230.js — 2.3.0, headroom-распил
// section-a13-wn8.js (599): онбординг покупателя (п.153) и
// общий isObj вынесены дословно, без изменения поведения;
// родитель реэкспортирует прежний API (===, порядок ключей
// прежний), WN8/expected/захват/пара OCR-API остались в нём.
const KeyLayout = require('./key-layout.js');
const SectionA = require('./section-a.js'); // EY02-230: parseBattleResultText для детекта
const { strictNum, strictCount, strictId, normalizeId } = require('./strict-num230.js');

function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

// Группа E 2.3.0: entryTimeMs/apiBattleTimeMs дословно из родителя
// (лимит строк ≤560), поведение прежнее.
function entryTimeMs(e) {
  // LJ08-230: только строгий ISO с реальным календарём: словесная
  // дата 'Feb 31 2026' Date.parse перекатывал в март, и preliminary
  // не выгасал в срок. Продукт пишет at только ISO (validIsoAt).
  const at = e && typeof e.at === 'string' ? e.at.trim() : '';
  const m =
    /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2}))?$/.exec(
      at,
    );
  if (!m) return null;
  const probe = new Date(Date.UTC(2000, +m[2] - 1, +m[3]));
  probe.setUTCFullYear(+m[1]);
  if (
    probe.getUTCFullYear() !== +m[1] ||
    probe.getUTCMonth() !== +m[2] - 1 ||
    probe.getUTCDate() !== +m[3] ||
    (m[4] != null && (+m[4] > 23 || +m[5] > 59 || (m[6] != null && +m[6] > 59)))
  )
    return null;
  const offFA = m[7] && m[7] !== 'Z' ? /^[+-](\d{2}):?(\d{2})$/.exec(m[7]) : null; // П27FA-VQ04
  if (offFA && (+offFA[2] > 59 || +offFA[1] * 60 + +offFA[2] > (m[7][0] === '+' ? 840 : 720)))
    return null;
  const t = Date.parse(at);
  return Number.isFinite(t) ? t : null;
}
// Время боя API: lastBattleTime (сек) точнее момента обнаружения at.
function apiBattleTimeMs(apiEntry) {
  if (!isObj(apiEntry)) return null;
  const lbt = strictNum(apiEntry.lastBattleTime);
  // ПDJ3-230: lastBattleTime из далёкого будущего — битые часы, не
  // срок годности текущего боя; падаем на время обнаружения at.
  // ПMC6-230: нижняя граница симметрична верхней: древнее время
  // (1970/до эпохи Blitz 2014) — тоже мусор, fallback на at.
  const minMs = Date.UTC(2014, 0, 1);
  if (lbt != null && lbt * 1000 >= minMs && lbt * 1000 <= Date.now() + 5 * 60 * 1000)
    return lbt * 1000;
  const at = entryTimeMs(apiEntry);
  return at != null && at >= minMs && at <= Date.now() + 5 * 60 * 1000 ? at : null;
}
// ---------- п.153: онбординг покупателя ----------

// 3 шага: ник → статистика → предложение виджета. Свежий store без ника
// и без аккаунта; демо-данных нет. Пропуск честный: onboardingDone=true,
// ник не выдумывается. Тур П4 (tourDone) переиспользуется, не дублируется:
// онбординг не показывает тур сам, а предлагает его на шаге статистики.
// Ветеран после обновления (ПА13 п.1): флаги новые (в старом профиле
// дефолт false), но аккаунт/данные есть = онбординг пройден. Свежий
// сценарий цел: шаг виджета ведёт рендерер, onboardingStarted (ввод
// ника в онбординге) продолжает онбординг после перезапуска.
// LE21-230: бросающий getter поля — отсутствующее поле, не throw.
function safeGet(obj, key) {
  try {
    return obj == null ? undefined : obj[key];
  } catch (_e) {
    return undefined;
  }
}
function truthyFlag(v) {
  // П30VJ01: полный словарь loose-bool, как нормализация store
  // (да/вкл/включено/enabled), а не узкий список потребителя.
  return (
    v === true ||
    v === 1 ||
    v === 1n ||
    (typeof v === 'string' &&
      ['true', '1', 'yes', 'y', 'on', 'enabled', 'да', 'вкл', 'включено'].includes(
        v.trim().toLowerCase(),
      ))
  );
}
function onboardingState(settings, account, profile) {
  const s = settings || {};
  const p = profile || {};
  // LE19/LE20-230: ник в store валидируется той же проверкой, что и
  // ввод: эмодзи (UTF-16 длина 2) и «a b» — не ник, шаг nickname.
  const nickNorm = normalizeOnboardingNickname(safeGet(s, 'nickname'));
  const hasNick = nickNorm.ok === true;
  const hasAccount = isObj(account) && normalizeId(safeGet(account, 'account_id')) != null;
  const career = safeGet(p, 'career');
  const history = safeGet(p, 'battleHistory');
  const topTanks = safeGet(p, 'topTanks');
  const hasData =
    hasAccount ||
    (isObj(career) && strictCount(safeGet(career, 'regularBattles')) > 0) ||
    // KM08-230: пустой объект в истории — не данные ветерана.
    (Array.isArray(history) &&
      history.some(
        (b) =>
          isObj(b) &&
          (strictId(safeGet(b, 'tankId')) != null ||
            strictCount(safeGet(b, 'battles')) > 0 ||
            // ПMC5-230: damage=0 и пустой/мусорный at — не данные:
            // урон строго больше нуля, at — валидная дата эпохи Blitz.
            strictCount(safeGet(b, 'damage')) > 0 ||
            (() => {
              const t = entryTimeMs(b);
              return t != null && t >= Date.UTC(2014, 0, 1) && t <= Date.now() + 86400000;
            })() ||
            typeof safeGet(b, 'win') === 'boolean'),
      )) ||
    (Array.isArray(topTanks) &&
      topTanks.some((t) => isObj(t) && strictId(safeGet(t, 'tankId')) != null));
  // HB16-230: onboardingDone:'true' из импорта — done, как tourDone.
  const doneFlag = truthyFlag(safeGet(s, 'onboardingDone'));
  if (doneFlag) return { show: false, step: 'done', reason: 'онбординг завершён или пропущен' };
  if (hasData && !truthyFlag(safeGet(s, 'onboardingStarted')))
    return {
      show: false,
      step: 'done',
      veteran: true,
      reason: 'существующий профиль с аккаунтом/данными — онбординг не показываем',
    };
  if (!hasNick && !hasAccount) return { show: true, step: 'nickname', steps: 3, index: 1 };
  if (!hasAccount)
    return { show: true, step: 'stats', steps: 3, index: 2, nickname: nickNorm.nickname };
  return {
    show: true,
    step: 'widget',
    steps: 3,
    index: 3,
    // ПDJ2-230: nickname-объект наружу не возвращается; KM07-230:
    // пробельный/огромный ник из store — не факт, берём аккаунтный.
    // П23CM-HN04: выбран аккаунт — шаг widget показывает ник аккаунта,
    // а не ранее введённый ник настроек; настроечный — только без аккаунта.
    nickname: (() => {
      const acc = normalizeOnboardingNickname(safeGet(account, 'nickname'));
      return acc.ok ? acc.nickname : hasNick ? nickNorm.nickname : '';
    })(),
  };
}

// Ник из онбординга: раскладка/омоглифы — key-layout П4б, валидация длины.
function normalizeOnboardingNickname(input) {
  if (typeof input !== 'string')
    return { ok: false, message: 'Введите ник — минимум 3 символа, как в игре.' };
  // LE24-230: невидимые символы снимает fixNickname до проверки
  // длины: валидный ник + 61 zero-width — не «слишком длинный».
  const fixed = KeyLayout.fixNickname(input.trim());
  const value = typeof fixed.value === 'string' ? fixed.value : '';
  // LE23-230: ник — латиница/цифры/подчёркивание как в игре
  // (NICK_RE key-layout); кириллица, не давшая валидной раскладки
  // («ёё»), и «..»/«--» — отказ, а не \p{L}-пропуск.
  if (!/^[A-Za-z0-9][A-Za-z0-9_]{2,23}$/.test(value)) {
    // П29PM29-PM02 контракт поиска 3–24
    return {
      ok: false,
      message:
        fixed.message ||
        (value.length < 3
          ? 'Введите ник — минимум 3 символа, как в игре.'
          : value.length > 24
            ? 'Ник длиннее 24 символов — введите ник как в игре (максимум 24 символа).'
            : 'Ник содержит недопустимые символы — введите ник как в игре.'),
    };
  }
  return {
    ok: true,
    nickname: value,
    layoutFixed: !!fixed.layoutFixed,
    // LE22-230: предупреждение о снятых невидимых (stripWarn) не
    // теряется в обёртке — сообщение fixNickname целиком.
    message: fixed.message || '',
  };
}

// EY01/EY02/EY04-230: детект экрана результатов и отпечаток боя
// вынесены из section-a13.js (лимит 600) дословно.
// Маркеры экрана результатов: нужен результат + цифры боя, один маркер («победа» в чате) — не доказательство.
const RESULT_MARKERS = [
  // DH0644-VK01: de/fr/es/pl/tr/cs/pt + формы без диакритики.
  /победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия|sieg|victoire|victoria|zwycięstwo|zwyciestwo|zafer|vítězství|vitezstvi|vitória|vitoria|vittoria|sconfitta|niederlage|défaite|defaite|derrota|porażka|porazka|yenilgi|mağlubiyet|maglubiyet|porážka|unentschieden|match nul|égalité|egalite|empate|remis|beraberlik|remíza|remiza|pareggio/i,
  /урон|damage|шкода|schaden|dégâts|degats|daño|dano|obrażenia|obrazenia|hasar|poškození|poskozeni|danos|danno/i,
  /опыт|experience|досвід|erfahrung|expérience|experiencia|doświadczenie|doswiadczenie|deneyim|zkušenosti|zkusenosti|experiência|esperienza/i,
  /кредиты|credits|кредити|kredite|crédits|créditos|creditos|kredyty|kredi|kredity|crediti/i,
  /фраги|frags|уничтожено|знищено|abschüsse|abschusse|détruits|detruits|destruidos|zniszczone|fragi|imha|zničené|znicene|destruídos|distrutti/i,
  /медали|награды|medals|awards|medaillen|auszeichnungen|médailles|medallas|medale|nagrody|madalya|medaile|medalhas|medaglie/i,
  /результат(ы)? боя|battle results|gefechtsergebnisse|résultats|resultats|resultados|wyniki bitwy|sonuçları|sonuclari|výsledky bitvy|vysledky bitvy|risultati/i,
];

// HP1339-03-230: тот же фолдинг смешанных слов, что в section-a
// (латинский гомоглиф внутри кириллического слова), для маркеров,
// ничьей и гипотетического исхода; чистую латиницу не трогаем.
const OCR_MIXED_FOLD = {
  a: 'а',
  b: 'в',
  c: 'с',
  e: 'е',
  h: 'н',
  k: 'к',
  m: 'м',
  n: 'и',
  o: 'о',
  p: 'р',
  t: 'т',
  x: 'х',
  y: 'у',
};
function foldMixedOcrWords(s) {
  return String(s)
    .replace(/[\uFF01-\uFF5E]/g, (ch) =>
      String.fromCharCode(ch.charCodeAt(0) - 0xfee0),
    ) /* ПDH0109D17-ZLP06 полноширинный ASCII — тот же экран */
    .replace(/[\p{L}]+/gu, (w) =>
      /[\u0400-\u04ff]/.test(w)
        ? w.toLowerCase().replace(/[abcehkmnoptxy]/g, (ch) => OCR_MIXED_FOLD[ch])
        : w,
    );
}
function detectResultScreen(text) {
  // ПDH0109D17-ZLP12: кап входа детектора 20000, как парсеры медалей.
  const s = foldMixedOcrWords(
    (typeof text === 'string' ? text : String(text || '')).slice(0, 20000),
  );
  if (s.trim().length < 10)
    return { isResult: false, score: 0, reason: 'экран не распознан: текста почти нет' };
  let score = 0;
  for (const re of RESULT_MARKERS) if (re.test(s)) score += 1;
  const parsed = SectionA.parseBattleResultText(s);
  // DH2049-H/F03: ничья распознаётся экраном; win при этом честно null.
  const hasDraw =
    /(?<![\p{L}])(?:ничья|нічия|draw|unentschieden|match nul|égalité|egalite|empate|remis|beraberlik|remíza|remiza|pareggio)(?![\p{L}])/iu.test(
      s,
    ); // DH1549-JN03/JN04 + DH0644-VK01
  const hasResult = parsed.win != null || hasDraw;
  const hasNumbers = parsed.damage != null || parsed.xp != null || parsed.credits != null;
  // EY02-230: будущее/условное в одном предложении с результатом
  // («Победа будет наша!», «если победа…», «will win») — чат о будущем
  // бое, не экран результатов: выдуманный бой в сессию не попадает.
  // Настоящий экран («Победа» отдельной строкой + цифры) не страдает.
  const outcomeRe =
    /(?<![\p{L}])(?:победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия|sieg|victoire|victoria|zwycięstwo|zwyciestwo|zafer|vítězství|vitezstvi|vitória|vitoria|vittoria|sconfitta|niederlage|défaite|defaite|derrota|porażka|porazka|yenilgi|mağlubiyet|maglubiyet|porážka|unentschieden|match nul|égalité|egalite|empate|remis|beraberlik|remíza|remiza|pareggio)(?![\p{L}])/iu;
  const outcomeSents = (s.match(/[^.!?;\n]+[.!?;]?/g) || []).filter((sent) =>
    outcomeRe.test(sent),
  ); /* ПDH0526D16-VR04 терминатор предложения сохранён: «Победа?» — вопрос, не экран */
  // П28OD28-OD05: будущее в чате ниже настоящего экрана не касует
  // бой — гипотетичны должны быть ВСЕ предложения исхода; чистое
  // предложение исхода («Победа» строкой) экран подтверждает.
  const hypothetical =
    outcomeSents.length > 0 &&
    outcomeSents.every(
      (sent) =>
        // П25BU-NV04: украинское будущее/условие и прошлый бой в чате
        // («вчера была победа») тем же классом, что русское будущее. DH0846D16-ZN05: прилагательные времени — та же гипотетика.
        /(?<![\p{L}])(?:будет|будут|буде|будуть|станет|станут|стане|стануть|жду|ждём|ждем|чекаю|если|якщо|надеюсь|надеемся|сподіваюся|сподіваємося|хочу|хотел\p{L}*|will|would|hope|hoping|if|tomorrow|завтра|післязавтра|послезавтра|потом|потім|позже|пізніше|вчера|вчора|позавчера|позавчора|yesterday|вчерашн\p{L}*|завтрашн\p{L}*|позавчерашн\p{L}*|вчорашн\p{L}*|завтрашн\p{L}*|позавчорашн\p{L}*|післязавтрашн\p{L}*|послезавтрашн\p{L}*)(?![\p{L}])/iu.test(
          sent,
        ) ||
        /(?<![\p{L}])(?:была|был|было|був|була|було)\s+(?:победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия|sieg|victoire|victoria|zwycięstwo|zwyciestwo|zafer|vítězství|vitezstvi|vitória|vitoria|vittoria|sconfitta|niederlage|défaite|defaite|derrota|porażka|porazka|yenilgi|mağlubiyet|maglubiyet|porážka|unentschieden|match nul|égalité|egalite|empate|remis|beraberlik|remíza|remiza|pareggio)(?![\p{L}])/iu.test(
          sent,
        ) ||
        /(?<![\p{L}])(?:победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия|sieg|victoire|victoria|zwycięstwo|zwyciestwo|zafer|vítězství|vitezstvi|vitória|vitoria|vittoria|sconfitta|niederlage|défaite|defaite|derrota|porażka|porazka|yenilgi|mağlubiyet|maglubiyet|porážka|unentschieden|match nul|égalité|egalite|empate|remis|beraberlik|remíza|remiza|pareggio)\s+(?:была|был|было|був|була|було)(?![\p{L}])/iu.test(
          sent,
        ) ||
        /(?<![\p{L}])(?:цель|задача|ціль|мета|завдання|target|goal|objective)(?:\s+[\p{L}\d]+){0,4}?\s*[:\-—–]?\s*(?:победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия)(?![\p{L}])/iu.test(
          sent,
        ) /* ПDH0526D16-VR02 цель/задача с промежуточными словами — та же гипотетика */ ||
        /(?<![\p{L}])(?:нужн\p{L}*|потрібн\p{L}*|needed|necessary|required|needs?|nötig|notwendig|braucht|brauchen|nécessaire|faut|necesari\p{L}*|necesitamos|potrzebn\p{L}*|potrzebujemy|gerekli|lazım|nutn\p{L}*|potřebn\p{L}*|necessári\p{L}*|precisa\p{L}*|preciso)(?![\p{L}])/iu.test(
          sent,
        ) /* ПDH0526D16-VR01 нужная победа — гипотетика, не результат боя */ ||
        /(?<![\p{L}])(?:прошл\p{L}*|предыдущ\p{L}*|следующ\p{L}*|предстоящ\p{L}*|минул\p{L}*|попередн\p{L}*|наступн\p{L}*|previous|preceding|next|following|vorherig\p{L}*|nächst\p{L}*|précédent\p{L}*|prochain\p{L}*|anterior|siguiente|poprzedn\p{L}*|następn\p{L}*|önceki|sonraki|předchozí|příští|próxim\p{L}*|last\s+(?:battle|match|game)|letzte[mnrs]?\s+(?:gefecht|spiel))(?![\p{L}])/iu.test(
          sent,
        ) /* ПDH0526D16-VR03 победа прошлого/следующего боя — не текущий результат */ ||
        /\?\s*$/.test(
          sent.trim(),
        ) /* ПDH0526D16-VR04 вопросительный исход — не экран результатов */ ||
        /(?<![\p{L}])(?:победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия)(?![\p{L}])\s+(?:(?:уже|вже|совсем|зовсім|is|are|was|were)\s+)?(?:близка|близок|близко|близька|близький|близько|near|close|coming|imminent|soon|скоро|недалеко)(?![\p{L}])/iu.test(
          sent,
        ) ||
        /(?<![\p{L}])(?:близкая|близкий|близкое|близька|близький|near|close)\s+(?:победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия)(?![\p{L}])/iu.test(
          sent,
        ) || // ПDH0426D16-UZ03 цель и близкая победа — гипотетика, не экран
        /(?<![\p{L}])(?:победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия)(?![\p{L}])\s+(?:(?:is|are|was|were)\s+)?(?:возможн\p{L}*|вероятн\p{L}*|можлив\p{L}*|ймовірн\p{L}*|possible|probable|almost|почти(?:\s+\p{L}+)?|майже(?:\s+\p{L}+)?|может\s+быть|може\s+бути|наверное)(?![\p{L}])/iu.test(
          sent,
        ) /* DH1334D16-ZDL06 модальная гипотетика — не результат */ ||
        /(?<![\p{L}])(?:возможн\p{L}*|вероятн\p{L}*|можлив\p{L}*|ймовірн\p{L}*|possible|probable|almost|почти|майже|может\s+быть|може\s+бути|наверное|maybe|perhaps|possibly|шанс\p{L}*\s+на|chance\s+of)\s+(?:победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия)(?![\p{L}])/iu.test(
          sent,
        ) /* DH1334D16-ZDL06 */ ||
        // ПDH0109D17-ZLP04/ZLP05: чужая победа/ничья и «победа не за
        // горами» — гипотетика/чужой исход, не экран (draw в обход
        // парсера сюда тоже не проходит).
        /(?<![\p{L}])(?:чуж\p{L}*|вражеск\p{L}*|ворож\p{L}*|противник\p{L}*|враг\p{L}*|соперник\p{L}*|enemy|opponent|their|их|їх)(?:'s)?\s+(?:победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия)(?![\p{L}])/iu.test(
          sent,
        ) ||
        /(?<![\p{L}])(?:победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия)(?![\p{L}])\s+(?:чуж\p{L}*|вражеск\p{L}*|противник\p{L}*|враг\p{L}*|соперник\p{L}*|enemy|opponent)(?![\p{L}])/iu.test(
          sent,
        ) ||
        /(?<![\p{L}])(?:победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия)(?![\p{L}])\s+(?:(?:уже|вже|совсем|is|are|was|were)\s+)?(?:не\s+за\s+горами|not\s+far(?:\s+away)?|around\s+the\s+corner|on\s+the\s+horizon|within\s+reach|in\s+sight)(?![\p{L}])/iu.test(
          sent,
        ) ||
        /(?<![\p{L}])(?:не\s+за\s+горами)\s+(?:победа|поражение|ничья|victory|defeat|draw|перемога|поразка|нічия)(?![\p{L}])/iu.test(
          sent,
        ),
    );
  const isResult = hasResult && hasNumbers && score >= 3 && !hypothetical;
  return {
    isResult: isResult,
    score: score,
    reason: isResult
      ? 'экран результатов распознан'
      : hypothetical
        ? 'экран не распознан: будущее/условное, не результат боя'
        : !hasResult
          ? 'экран не распознан: нет победы/поражения/ничьей'
          : !hasNumbers
            ? 'экран не распознан: нет цифр боя'
            : 'экран не распознан: мало маркеров результатов',
  };
}

// П28KV28-KX02: одна медаль на ru/en/uk — одна группа в отпечатке и
// в проверке совместимости дедупа: «Воин» и «Warrior» того же экрана
// не дают разных отпечатков и дубля записи сессии. Неизвестная
// медаль — прежнее написание в нижнем регистре.
// biome-ignore format: компактная таблица (лимит строк модуля)
const MEDAL_GROUP_BY_NAME = {
  воин: 'warrior', воина: 'warrior', воїн: 'warrior', warrior: 'warrior', warriors: 'warrior',
  снайпер: 'sniper', снайпера: 'sniper', sniper: 'sniper',
  'стальная стена': 'steel-wall', 'стальной стены': 'steel-wall',
  'стальную стену': 'steel-wall', 'стальной стеной': 'steel-wall',
  'сталева стіна': 'steel-wall', 'steel wall': 'steel-wall',
  'основной калибр': 'high-caliber', 'основного калибра': 'high-caliber',
  'основному калибру': 'high-caliber', 'основным калибром': 'high-caliber',
  'основний калібр': 'high-caliber', 'high caliber': 'high-caliber',
  мастер: 'mastery', майстер: 'mastery', mastery: 'mastery',
  поддержка: 'support', поддержки: 'support', поддержку: 'support',
  підтримка: 'support', support: 'support',
  'танкист-снайпер': 'tank-sniper', 'танкиста-снайпера': 'tank-sniper',
  'танкіст-снайпер': 'tank-sniper', 'tank sniper': 'tank-sniper',
};
function canonicalMedalGroup(name) {
  // ПDH0109D17-ZLP09: bidi/управляющие символы не живут в группе
  // медали и отпечатке — тот же бой с чистой медалью тот же отпечаток.
  const key = String(name == null ? '' : name)
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .trim()
    .toLowerCase();
  return MEDAL_GROUP_BY_NAME[key] || key;
}

// Отпечаток боя для дедупа повторных скриншотов одного экрана.
function preliminaryFingerprint(pIn) {
  if (!isObj(pIn)) return null;
  // П28OD28-OD08: снимок полей — бросающий getter не роняет отпечаток.
  const p = {};
  for (const f of ['win', 'result', 'damage', 'frags', 'xp', 'medals']) p[f] = safeGet(pIn, f);
  if (Array.isArray(p.medals)) {
    const arr = [];
    let len = 0;
    try {
      len = Math.min(p.medals.length, 1000);
    } catch (_e) {
      len = 0;
    }
    for (let i = 0; i < len; i++) arr.push(safeGet(p.medals, i));
    p.medals = arr;
  }
  // ПDJ1-230: тип значения — часть отпечатка (win:true ≠ win:'true'); для настоящих boolean/number формат прежний (stored-совместимость).
  const part = (v, okType) => {
    try {
      return v == null ? '' : typeof v === okType ? String(v) : typeof v + ':' + String(v);
    } catch (_e) {
      return typeof v + ':?'; // П28OD28-OD08 бросающий toString
    }
  };
  // EY04-230: медали — часть отпечатка (нормализованно, порядок не
  // важен): исправленный экран с медалями не блокируется дедупом 12 ч
  // как дубль того же боя без медалей. Пустой список формат не меняет
  // (совместимость с сохранёнными отпечатками).
  const medalPart = Array.isArray(p.medals)
    ? [
        ...new Set(
          p.medals
            .filter((x) => typeof x === 'string' && x.trim())
            .map((x) => canonicalMedalGroup(x)), // П28KV28-KX02
        ),
      ]
        .sort()
        .join(',')
    : '';
  // П29RW29-RW07: форма исхода канонизируется — win:true и result:'win'
  // один отпечаток (повторное чтение экрана узнаётся дедупом), draw — 'draw'.
  const resCanon =
    typeof p.result === 'string'
      ? p.result
          .replace(/[\p{Cc}\p{Cf}]/gu, '')
          .trim()
          .toLowerCase() /* ПDH0109D17-ZLP09 bidi в исходе отпечатка не живёт */
      : '';
  const outcomePart =
    typeof p.win === 'boolean'
      ? String(p.win)
      : [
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
            .includes(resCanon)
        ? 'true'
        : ['loss', 'lose', 'defeat', 'lost'].includes(resCanon)
          ? 'false'
          : resCanon === 'draw'
            ? 'draw'
            : part(p.win, 'boolean');
  const resultPart = outcomePart || !resCanon ? '' : resCanon;
  const fp =
    [
      outcomePart,
      part(p.damage, 'number'),
      part(p.frags, 'number'),
      part(p.xp, 'number'),
      // П25CS-QH04: кредиты и танк не в ядре отпечатка — частичное
      // повторное чтение (поле не прочиталось) того же боя узнаётся;
      // различимость разных боёв с тем же ядром держит проверка
      // совместимости кредитов/танка в дедупе section-a13-main.
    ].join('|') +
    (resultPart ? '|r:' + resultPart : '') +
    (medalPart ? '|m:' + medalPart : '');
  // FY24-230: отпечаток ограничен даже при огромных входных строках.
  if (fp.length <= 256) return fp;
  let h = 2166136261;
  for (let i = 0; i < fp.length; i++) {
    h ^= fp.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 'h' + fp.length + ':' + (h >>> 0).toString(16);
}

const escapeRe = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Танк: имя из известного списка целиком в тексте, длиннейшее побеждает; без списка — null. SHOT230: OCR читает кириллицу танка латиницей-омоглифом (ИС-7 -> NC-7 на синтетическом proof). Фолдинг только для сравнения с известным списком; возвращается исходное имя из списка.
const OCR_HOMOGLYPHS = {
  a: 'а',
  b: 'в',
  c: 'с',
  e: 'е',
  h: 'н',
  k: 'к',
  m: 'м',
  n: 'и',
  o: 'о',
  p: 'р',
  t: 'т',
  x: 'х',
  y: 'у',
};
function foldOcrHomoglyphs(v) {
  return String(v).replace(/[abcehkmnoptxy]/g, (ch) => OCR_HOMOGLYPHS[ch] || ch);
}
// П28KV28-KX13: транслитерация названия танка — тот же танк: список
// топ-танков и экран могут быть на разных языках (ИС-7/IS-7,
// КВ-1/KV-1, Объект 704/Object 704, Об. 704/Obj. 704).
// biome-ignore format: компактная таблица (лимит строк модуля)
const TANK_TRANSLIT = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh',
  щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  і: 'i', ї: 'yi', є: 'ye', ґ: 'g',
};
function translitTankName(v) {
  return String(v)
    .replace(/[а-яёіїєґ]/gi, (ch) => {
      const m = TANK_TRANSLIT[ch.toLowerCase()];
      return m !== undefined ? (ch === ch.toLowerCase() ? m : m.toUpperCase()) : ch;
    }) // П29RW29-RW03 sweep: верхний регистр «ИС-7» тоже транслитерируется
    .replace(/(?<![\p{L}\d])obekt(?![\p{L}\d])/giu, 'object')
    .replace(/(?<![\p{L}\d])ob(?=[\s\-.()/_]*\d)/giu, 'obj');
}
function parseTankName(text, knownTankNames) {
  if (typeof text !== 'string') return null;
  const rawLower = text
    .slice(0, 20000)
    .normalize('NFC')
    .replace(/[\uFF01-\uFF5E]/g, (ch) =>
      String.fromCharCode(ch.charCodeAt(0) - 0xfee0),
    ) /* ПDH0109D17-ZLP06 полноширинный танк IS-７ — тот же танк */
    .toLowerCase();
  const direct = searchTankName(
    foldOcrHomoglyphs(rawLower),
    ownTankLabelFrom(rawLower),
    knownTankNames,
    foldOcrHomoglyphs,
  );
  // П28KV28-KX13: второй проход — обе стороны в транслитерации;
  // подписанный свой танк любого прохода побеждает чужое упоминание
  // прямого прохода (свой ИС-7 против врага KV-1 латиницей).
  const translitText = translitTankName(rawLower);
  const translit = searchTankName(
    translitText,
    ownTankLabelFrom(translitText),
    knownTankNames,
    (n) => translitTankName(n),
  );
  // Свой танк — ближайшее упоминание после подписи: прямой проход
  // мог принять позднее чужое имя за своё, если своё читается только
  // в транслитерации.
  if (direct.own && translit.own)
    return translit.ownPos < direct.ownPos ? translit.own : direct.own;
  return direct.own || translit.own || direct.best || translit.best;
}
function searchTankName(s, ownFrom, knownTankNames, canon) {
  let best = null;
  let bestPos = Infinity;
  let ownBest = null;
  let ownBestPos = Infinity;
  for (const name of Array.isArray(knownTankNames) ? knownTankNames.slice(0, 5000) : []) {
    // ПDJ2-230: имя-объект не превращается в «[object Object]».
    if (typeof name !== 'string' || name.length > 64) continue;
    const n = name.normalize('NFC').trim();
    // LA16-230: имя из одних разделителей — не танк.
    if (n.length < 2 || !/[\p{L}\p{N}]/u.test(n)) continue;
    const folded = canon(n.toLowerCase()); // П25CK-PL04: предфильтр по буквальным кускам имени (includes): нет куска — нет регулярки и скана OCR
    const runs = folded.split(/[\s\-.()/_]+/).filter(Boolean); // П25CT-QJ03 единый класс разделителей
    if (!runs.length || runs.some((run) => !s.includes(run))) continue;
    // biome-ignore format: ПCV6-230 разделители E75=E 75, IS 7=IS-7; лимит 600
    const pattern = folded.split('').map((ch) => (/[\s\-.()/_]/.test(ch) ? '[\\s\\-.()/_]*' : escapeRe(ch))).join('').replace(/(\[\\s\\-.()\/_\]\*)+/g, '[\\s\\-.()/_]*'); // П25CT-QJ03
    // AO41: продолжение модели через дефис (T-34 внутри T-34-85) — не совпадение: граница запрещает и -<буква/цифра> с обеих сторон.
    const re = new RegExp(
      '(?<![\\p{L}\\p{N}]|[\\p{L}\\p{N}][\\-/_])' +
        pattern +
        '(?![\\p{L}\\p{N}]|[\\-/_][\\p{L}\\p{N}])', // П25CT-QJ03 продолжение модели через любой разделитель
      'iu',
    );
    // ПCG4-230: собственный танк — первое упоминание на экране, не самое длинное (позже может стоять враг с длинным именем).
    const m = re.exec(s);
    if (m && (m.index < bestPos || (m.index === bestPos && (!best || n.length > best.length)))) {
      best = n;
      bestPos = m.index;
    }
    // П26DS-SZ07: первое совпадение после подписи в том же предложении.
    if (m && ownFrom >= 0) {
      const g = new RegExp(re.source, 'giu');
      let om;
      while ((om = g.exec(s)) !== null) {
        if (om.index < ownFrom) continue;
        if (om.index - ownFrom > 64 || /[.!?;\n]/.test(s.slice(ownFrom, om.index))) break;
        if (
          om.index < ownBestPos ||
          (om.index === ownBestPos && (!ownBest || n.length > ownBest.length))
        ) {
          ownBest = n;
          ownBestPos = om.index;
        }
        break;
      }
    }
  }
  return { own: ownBest, ownPos: ownBestPos, best: best };
}
// П26DS-SZ07: позиция после явной подписи своего танка («Ваш танк: …»,
// «вы на танке …») или -1: подписанный танк побеждает первое чужое
// упоминание в parseTankName родителя.
function ownTankLabelFrom(rawLower) {
  const m =
    /(?:ваш|свой|своя|мой|моя|свій|мій|your|my|vash|svoy|svoya|moy|moya)\s+(?:танк|машина|техника|tank|vehicle|mashina|tekhnika)\s*[:—–-]?|(?:вы|игрок|you|vy|igrok)\s+(?:на|on|na)\s+(?:танке|tank|tanke)?\s*[:—–-]?/iu.exec(
      String(rawLower || ''),
    );
  return m ? m.index + m[0].length : -1;
}
// П29QY29-QY01: владелец экрана результатов. Свой ник в OCR-тексте —
// 'own'; уверенный чужой ник при отсутствующем своём — 'foreign' (бой
// второго аккаунта не пишется первому); ника не видно — 'unknown'
// (прежний путь, итог подтвердит API). Подписи экрана, медали, знаки
// классности и известные танки никами не считаются.
const SCREEN_LABEL_TOKENS = new Set(
  (
    'victory defeat draw damage frags kills destroyed experience xp credits warrior sniper support mastery steel wall high caliber tank battle results result rewards earned total team enemy allies vehicles dealt statistics profile garage missions premium settings player players rating league clan platoon master personal blocked assisted spotted capture defense survived shots hits penetrations average battles wins winrate accuracy season event quest quests reward bonus account level tier class medal medals achievement achievements hangar store shop news friends invite ready waiting loading ' +
    // П29RW29-RW01: карты и медали экрана — не чужой ник (Himmelsdorf, Top Gun).
    'desert sands middleburg copperfield alpenstadt mines dead rail fort despair himmelsdorf black goldville oasis palms ghost factory molendijk port bay winter malinovka castilla canal vineyards yamato harbor canyon mayan ruins dynasty pearl naval frontier falls creek new bay normandy wasteland karelia rockfield lost temple amarillo supremacy encounter assault top gun confederate defender invader scout patrol duty brothers arms crucial contribution kamikaze raider spartan die hard main ace first second third hero heroes epic legendary ' +
    /* DH0846D16-ZN01: подписи экрана на всех языках интерфейса игры
     (ru/uk/de/fr/es/pl/tr/cs/pt, с диакритикой и без) — не чужой ник;
     тот же словарь, что probe-маркеры и парсер полей. */
    'победа поражение ничья урон фраги уничтожено опыт кредиты медали награды результат боя воин снайпер мастер стальная стена ангар магазин миссии друзья взвод готов ожидание загрузка премиум аккаунт статистика профиль рейтинг лига клан команда противник союзники танк техника уровень класс ' +
    'перемога поразка нічия шкода знищено досвід кредити медалі нагороди результат бою воїн сталева стіна ангар магазин місії друзі взвод готовий очікування завантаження преміум акаунт статистика профіль рейтинг ліга клан команда противник союзники танк техніка рівень клас ' +
    'sieg niederlage unentschieden schaden abschüsse abschusse erfahrung kredite medaillen auszeichnungen gefechtsergebnisse krieger scharfschütze scharfschutze meister stahlwand garage missionen freunde zug bereit warten laden premium konto statistik profil rang liga clan team gegner verbündete verbundete panzer stufe klasse ' +
    'victoire défaite defaite égalité egalite dégâts degats détruits detruits expérience credits crédits médailles medailles récompenses recompenses résultats resultats bataille guerrier tireur maître maitre mur acier hangar missions amis peloton prêt pret attente chargement premium compte statistiques profil classement ligue clan équipe equipe ennemi alliés allies char niveau classe ' +
    'victoria derrota empate daño dano destruidos experiencia créditos creditos medallas recompensas resultados batalla guerrero francotirador maestro muro acero hangar misiones amigos pelotón peloton listo espera carga premium cuenta estadísticas estadisticas perfil clasificación clasificacion liga clan equipo enemigo aliados tanque nivel clase ' +
    'zwycięstwo zwyciestwo porażka porazka remis obrażenia obrazenia zniszczone doświadczenie doswiadczenie kredyty medale nagrody wyniki bitwy wojownik snajper mistrz stalowa ściana sciana hangar misje znajomi pluton gotowy oczekiwanie ładowanie ladowanie premium konto statystyki profil ranking liga klan drużyna druzyna przeciwnik sojusznicy czołg czolg poziom klasa ' +
    'zafer yenilgi beraberlik hasar imha deneyim kredi madalya ödüller oduller sonuçları sonuclari savaş savas savaşçı savasci keskin nişancı nisanci usta çelik celik duvar hangar görevler gorevler arkadaşlar arkadaslar müfreze mufreze hazır hazir bekleme yükleniyor yukleniyor premium hesap istatistik profil sıralama siralama lig klan takım takim düşman dusman müttefikler muttefikler tank seviye sınıf sinif ' +
    'vítězství vitezstvi porážka porazka remíza remiza poškození poskozeni zničené znicene zkušenosti zkusenosti kredity medaile odměny odmeny výsledky vysledky bitvy válečník valecnik odstřelovač odstrelovac mistr ocelová ocelova zeď zed hangár hangar mise přátelé pratele četa ceta připraven pripraven čekání cekani načítání nacitani premium účet ucet statistiky profil hodnocení hodnoceni liga klan tým tym nepřítel nepritel spojenci tank úroveň uroven třída trida ' +
    'vitória vitoria derrota empate danos destruídos destruidos experiência experiencia créditos creditos medalhas recompensas resultados batalha guerreiro atirador mestre parede aço aco hangar missões missoes amigos pelotão pelotao pronto espera carregamento premium conta estatísticas estatisticas perfil classificação classificacao liga clã cla equipe inimigo aliados tanque nível nivel classe'
  ).split(' '),
);
// П29RW29-RW02: OCR-гомоглифы ника (0/O, 1/l, кириллические двойники) сворачиваются для сравнения со своим.
const foldNickHomoglyphs = (v) =>
  String(v)
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/1/g, 'l')
    .replace(
      /[аеорсхукмнтві]/g,
      (ch) =>
        ({
          а: 'a',
          е: 'e',
          о: 'o',
          р: 'p',
          с: 'c',
          х: 'x',
          у: 'y',
          к: 'k',
          м: 'm',
          н: 'h',
          т: 't',
          в: 'b',
          і: 'i',
        })[ch] || ch,
    );
function screenOwnerVerdict(text, ownNickname, knownTankNames) {
  const own = typeof ownNickname === 'string' ? ownNickname.trim() : '';
  if (!own || typeof text !== 'string' || !text) return 'unknown';
  const tankTokens = new Set();
  for (const n of Array.isArray(knownTankNames) ? knownTankNames.slice(0, 2000) : [])
    for (const t of String(n || '')
      .toLowerCase()
      .split(/[^a-z0-9_-]+/))
      if (t) tankTokens.add(t);
  const tokens = text
    .slice(0, 20000)
    .replace(/\[[^[\]]*\]/g, ' ')
    .split(/[^A-Za-z0-9_\-\u00C0-\u024F\u0400-\u04FF]+/)
    .filter(Boolean); // П29RW29-RW02 кириллический гомоглиф не режет ник /* DH0846D16-ZN01 диакритика подписей не режет токен */
  let foreign = false;
  for (const tok of tokens.slice(0, 2000)) {
    if (tok.toLowerCase() === own.toLowerCase()) return 'own';
    if (foldNickHomoglyphs(tok) === foldNickHomoglyphs(own)) continue; // П29RW29-RW02 свой ник с OCR-гомоглифом — не чужой (unknown, подтвердит API)
    if (tok.length < 3 || tok.length > 24 || !/[A-Za-z\u00C0-\u024F\u0400-\u04FF]/.test(tok))
      continue; /* DH0846D16-ZN01 */
    const low = tok
      .toLowerCase()
      .replace(/\u0307/g, ''); /* DH0846D16-ZN01 турецкая İ в подписи не чужой ник */
    if (SCREEN_LABEL_TOKENS.has(low) || tankTokens.has(low)) continue;
    if (/^(i|ii|iii|iv|v|vi|vii|viii|ix|x)$/.test(low)) continue;
    // Танкоподобный токен (IS-7, E-75, T-62A) — не ник.
    if (/^[A-Za-z]{1,3}-?\d+[A-Za-z]?$/.test(tok)) continue;
    foreign = true;
  }
  return foreign ? 'foreign' : 'unknown';
}
module.exports = {
  screenOwnerVerdict,
  translitTankName, // П29RW29-RW03
  parseTankName,
  ownTankLabelFrom,
  detectResultScreen,
  preliminaryFingerprint,
  canonicalMedalGroup, // П28KV28-KX02
  entryTimeMs: entryTimeMs,
  apiBattleTimeMs: apiBattleTimeMs,
  isObj: isObj,
  onboardingState: onboardingState,
  normalizeOnboardingNickname: normalizeOnboardingNickname,
};
