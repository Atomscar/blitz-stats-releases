// Blitz Stats 2.3.0 — авто-скриншоты: чистое ядро (без Electron). Владелец одобрил 11 Dec 2026: приложение само снимает экран результатов боя для OCR сессии и диагностический снимок своего окна. Здесь только решения и политика приватности; захват и запись
// делает section-a13-main.js / main.js через инжектированные deps.  Приватность: кадр боя никуда не отправляется и удаляется после OCR; диагностический снимок — только окно самого приложения, хранится локально с лимитом количества и сроком, в отчёт прикладывается
// только при включённой отправке отчётов и подтверждённом возрасте.

const GAME_WINDOW_TITLES = ['world of tanks blitz', 'wot blitz', 'wotblitz', 'tanks blitz'];
// Своё окно и чужие приложения окном игры не считаются никогда.
const OWN_WINDOW_TITLES = ['blitz stats'];

// SPEED230: политика скорости захвата+OCR (измерено на синтетике 2560x1600, proof test-screenshot-ocr-speed-230.js). Кадр капится
// 1920x1200 при захвате: -44% пикселей против 2560x1600, цифры экрана
// результатов читаются точно, confidence не падает (на шумной
// синтетике рос: 53 -> 71). Дальше вниз (1280) не капим: на реальном
// экране шрифт мельче синтетики, запас точности важнее миллисекунд.
// Probe: уменьшенный кадр 960px JPEG распознаётся первым; full OCR
// 1920 PNG — только при маркерах результата или статичном кадре
// (страховка от промаха probe). Боевой кадр full OCR не гоняет.
const OCR_CAPTURE_MAX_WIDTH = 1920;
const OCR_CAPTURE_MAX_HEIGHT = 1200;
const OCR_PROBE_WIDTH = 960;
// Размер захвата для дисплея: native с scaleFactor, но не выше капа
// и с сохранением пропорций (thumbnailSize Electron масштабирует сам).
// JU17-230: бросающие getter'ы/toString входа — пустое значение, не throw.
function safeGet(o, k) {
  try {
    return o == null ? undefined : o[k];
  } catch (_e) {
    return undefined;
  }
}
function safeText(v) {
  try {
    return String(v == null ? '' : v);
  } catch (_e) {
    return '';
  }
}
// JU14-230: epoch в секундах (1e9..1e11) — тот же момент, что и в мс.
function epochMs(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 1e9 && v < 1e11 ? v * 1000 : v;
}
function captureSizeFor(width, height, scaleFactor) {
  // JU12-230: огромные входы капится ДО умножения: 1e308*1e308 давало
  // Infinity/NaN вместо размера в капах 1920x1200.
  const sf = Number.isFinite(scaleFactor) && scaleFactor > 0 ? Math.min(scaleFactor, 16) : 1;
  const w =
    Number.isFinite(width) && width > 0
      ? Math.round(Math.min(width, 10000000) * sf)
      : OCR_CAPTURE_MAX_WIDTH;
  const h =
    Number.isFinite(height) && height > 0
      ? Math.round(Math.min(height, 10000000) * sf)
      : OCR_CAPTURE_MAX_HEIGHT;
  const k = Math.min(1, OCR_CAPTURE_MAX_WIDTH / w, OCR_CAPTURE_MAX_HEIGHT / h);
  // KJ-230 (KJ21): крайний aspect не даёт 1px сторону (дисторсия в
  // полоску): минимум 16px по каждой стороне внутри капов.
  return {
    width: Math.min(OCR_CAPTURE_MAX_WIDTH, Math.max(16, Math.round(w * k))),
    height: Math.min(OCR_CAPTURE_MAX_HEIGHT, Math.max(16, Math.round(h * k))),
  };
}
// Маркеры probe: >=2 групп подписей экрана результатов; П28NY28-NY05 маркер только с начала слова — «Непобеда»/«неурон» внутри чужого слова не экран результатов. Один маркер
// («победа» в чате боя) full OCR не запускает; боевой HUD маркеров
// не содержит. Промах probe страхует статичный кадр в a13-main.
const PROBE_MARKERS = [
  // DH0644-VK01: исход на языках интерфейса игры de/fr/es/pl/tr/cs/pt
  // (+ формы без диакритики: eng-пак OCR диакритику роняет).
  /(?<![\p{L}])(?:побед|поражени|victory|defeat|перемог|поразк|нічи|ничь|\bdraw\b|sieg|victoire|victoria|zwycięstwo|zwyciestwo|zafer|vítězství|vitezstvi|vitória|vitoria|vittoria|sconfitta|niederlage|défaite|defaite|derrota|porażka|porazka|yenilgi|mağlubiyet|maglubiyet|porážka|unentschieden|match nul|égalité|egalite|empate|remis|beraberlik|remíza|remiza|pareggio)/iu,
  /(?<![\p{L}])(?:урон|damage|шкод|schaden|dégâts|degats|daño|dano|obrażenia|obrazenia|hasar|poškození|poskozeni|danos|danno)/iu,
  /(?<![\p{L}])(?:опыт|experience|досвід|erfahrung|expérience|experiencia|doświadczenie|doswiadczenie|deneyim|zkušenosti|zkusenosti|experiência|esperienza)/iu,
  /(?<![\p{L}])(?:кредит|credits|kredite|crédits|créditos|creditos|kredyty|kredi|kredity|crediti)/iu,
  /(?<![\p{L}])(?:фраг|frags|уничтожено|знищено|abschüsse|abschusse|détruits|detruits|destruidos|zniszczone|fragi|imha|zničené|znicene|destruídos|distrutti)/iu,
  /(?<![\p{L}])(?:медал|награды|medals|awards|мастер|medaillen|auszeichnungen|médailles|medallas|medale|nagrody|madalya|medaile|medalhas|medaglie)/iu,
  /(?<![\p{L}])(?:результат|battle results|gefechtsergebnisse|résultats|resultats|resultados|wyniki|sonuçları|sonuclari|výsledky|vysledky|risultati)/iu,
];
// HP1339-03-230: probe видит экран с латинскими гомоглифами внутри
// кириллических слов («Пoбеда Урoн Oпыт»), как парсер section-a.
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
  // DH1814-MQ05: 0 вместо о в подписях («П0беда Ур0н 0пыт») — probe
  // видит тот же экран, что парсер; числа не трогаются.
  const zeroAsO = String(s)
    .replace(/[\uFF01-\uFF5E]/g, (ch) =>
      String.fromCharCode(ch.charCodeAt(0) - 0xfee0),
    ) /* ПDH0109D17-ZLP06 полноширинный ASCII — тот же экран probe */
    .replace(/(?<=[\u0400-\u04ff])0(?=[\u0400-\u04ff])/g, 'о')
    .replace(/(^|[^\p{L}\d])0(?=[\u0400-\u04ff]{2})/gu, '$1о');
  return zeroAsO.replace(/[\p{L}]+/gu, (w) =>
    /[\u0400-\u04ff]/.test(w)
      ? w.toLowerCase().replace(/[abcehkmnoptxy]/g, (ch) => OCR_MIXED_FOLD[ch])
      : w,
  );
}
// П28KH28-KP09: отрицание исхода («Победы нет», «не победа», «no
// victory») — не маркер исхода probe, как в парсере MQ04; настоящий
// экран результатов («Победа. Урон…») цел.
function stripNegatedOutcome(s) {
  const out =
    '(?:побед|поражени|victory|defeat|перемог|поразк|нічи|ничь|draw|sieg|victoire|victoria|zwycięstwo|zwyciestwo|zafer|vítězství|vitezstvi|vitória|vitoria|vittoria|sconfitta|niederlage|défaite|defaite|derrota|porażka|porazka|yenilgi|mağlubiyet|maglubiyet|porážka|unentschieden|match nul|égalité|egalite|empate|remis|beraberlik|remíza|remiza|pareggio)\\p{L}*';
  // biome-ignore format: компактные regex отрицания/цели исхода
  return s
    .replace(
      new RegExp(
        // П29PV29-PV01: «не было победы» — отрицание со вспомогательным глаголом.
        '(?<![\\p{L}])(?:не|нет|без|not|no|ні|kein\\p{L}*|pas de|nie|hayır|hayir|não|nao|non)\\s+(?:(?:было|была|был|были|будет|будут|буде|будуть|станет|станут|стане|стануть|was|were|is|are|було|була|був|були|совсем|вовсе|clear|obvious|definite|real|true|full|complete|явная|явной|явна)\\s+){0,2}' + /* DH1506D16-ZEM07 «не будет победы» — будущее отрицание */
          out,
        'giu',
      ),
      ' ',
    )
    .replace(
      new RegExp(
        '(?<![\\p{L}])' +
          out +
          '\\s+(?:нет|не\\s+(?:(?:совсем|вовсе|далеко|ещё|еще|зовсім)\\s+)?(?:было|будет|будут|буде|будуть|станет|станут|стане|стануть|предвидится|ожидается|передбачається|очікується|засчитан\\p{L}*|наш\\p{L}*)|will\\s+not|won\'t|not|no)(?![\\p{L}])', /* DH1506D16-ZEM07 «победы не будет» — не экран результатов */
        'giu',
      ),
      ' ',
    )
    .replace(
      new RegExp(
        '(?<![\\p{L}])(?:цель|задача|ціль|мета|завдання|target|goal|objective|obiettivo)\\s*[:\\-—–]?\\s*' + out,
        'giu',
      ),
      ' ',
    )
    .replace(
      new RegExp(
        out +
          '\\s+(?:близка|близок|близко|близька|близький|близько|near|close|soon|скоро|недалеко|vicina|vicino)(?![\\p{L}])',
        'giu',
      ),
      ' ',
    )
    .replace(
      new RegExp(
        '(?<![\\p{L}])(?:близкая|близкий|близкое|близька|близький|near|close)\\s+' + out,
        'giu',
      ),
      ' ',
    )
    .replace(
      new RegExp(
        '(?<![\\p{L}])' + out + '\\s+(?:or|или|або|oder|ou|lub|nebo)\\s+' + out + '\\s*\\?',
        'giu',
      ),
      ' ',
    ) /* ПDH0959D16-ZAL05 вопросительный выбор исхода — не экран результатов */
    .replace(new RegExp('(?<![\\p{L}])' + out + '\\s*\\?', 'giu'), ' ') /* ПDH0959D16-ZAL05 вопросительная форма исхода — не маркер */
    .replace(
      new RegExp(
        out +
          '\\s+(?:(?:is|are|was|were)\\s+)?(?:near|close|coming|imminent|soon)(?![\\p{L}])',
        'giu',
      ),
      ' ',
    ) /* ПDH0959D16-ZAL05 связка is near/close — близкая победа, не результат */
    .replace(
      new RegExp(
        out + '\\s+(?:уже\\s+|совсем\\s+)?(?:близка|близок|близко|близька|близький|близько)(?![\\p{L}])',
        'giu',
      ),
      ' ',
    ) /* ПDH0959D16-ZAL05 уже близкая победа — не результат, паритет UZ03 */
    .replace(new RegExp('(?<![\\p{L}])(?:будет|будут|буде|будуть|если|якщо|надеюсь|надеемся|хочу|will|would|hope|hoping|if)(?:\\s+\\p{L}+){0,3}\\s+' + out, 'giu'), ' ') /* ПDH1246D16-ZCX04 будущее/условие перед исходом — не экран, как detectResultScreen */
    .replace(new RegExp(out + '\\s+(?:завтра|послезавтра|потом|позже|вчера|позавчера|tomorrow|yesterday|later)(?![\\p{L}])', 'giu'), ' ') /* ПDH1246D16-ZCX04 исход завтра/вчера — не экран */
    .replace(new RegExp(out + '(?:\\s+\\p{L}+){0,3}\\s+(?:следующ\\p{L}*|прошл\\p{L}*|предыдущ\\p{L}*|предстоящ\\p{L}*|наступн\\p{L}*|попередн\\p{L}*|next|previous|following)(?![\\p{L}])', 'giu'), ' ') /* ПDH1246D16-ZCX04 исход следующего/прошлого боя — не экран */
    .replace(new RegExp('(?<![\\p{L}])(?:следующ\\p{L}*|прошл\\p{L}*|предыдущ\\p{L}*|предстоящ\\p{L}*|наступн\\p{L}*|попередн\\p{L}*|next|previous|following)(?:\\s+\\p{L}+){0,3}\\s+' + out, 'giu'), ' ') /* ПDH1246D16-ZCX04 */
    .replace(new RegExp(out + '\\s+(?:(?:is|are|was|were)\\s+)?(?:возможн\\p{L}*|вероятн\\p{L}*|можлив\\p{L}*|ймовірн\\p{L}*|possible|probable|almost|почти(?:\\s+\\p{L}+)?|майже(?:\\s+\\p{L}+)?|может\\s+быть|може\\s+бути|наверное|шанс\\p{L}*|chance)(?![\\p{L}])', 'giu'), ' ') /* DH1334D16-ZDL06 модальная гипотетика после исхода — не экран */
    .replace(new RegExp('(?<![\\p{L}])(?:возможн\\p{L}*|вероятн\\p{L}*|можлив\\p{L}*|ймовірн\\p{L}*|possible|probable|almost|почти|майже|может\\s+быть|може\\s+бути|наверное|maybe|perhaps|possibly|шанс\\p{L}*\\s+на|chance\\s+of)\\s+' + out, 'giu'), ' ') /* DH1334D16-ZDL06 модальная гипотетика перед исходом */
    .replace(new RegExp(out + '\\s+(?:будет|будут|буде|будуть|станет|станут|стане|стануть|will\\s+be|would\\s+be)(?![\\p{L}])', 'giu'), ' ') /* DH2319D16-ZKI02 будущее после исхода — паритет с парсером */
    .replace(new RegExp('(?<![\\p{L}])(?:завтра|послезавтра|потом|позже|вчера|позавчера|tomorrow|yesterday|later|завтрашн\\p{L}*|вчерашн\\p{L}*)\\s+' + out, 'giu'), ' ') /* DH2319D16-ZKI02 время перед исходом — паритет с парсером */
    // ПDH0109D17-ZLP04/ZLP05: чужая победа и «победа не за горами» —
    // не маркер исхода probe, паритет с парсером/детектором.
    .replace(new RegExp('(?<![\\p{L}])(?:чуж\\p{L}*|вражеск\\p{L}*|ворож\\p{L}*|противник\\p{L}*|враг\\p{L}*|соперник\\p{L}*|enemy|opponent|their|их|їх)(?:\'s)?\\s+' + out, 'giu'), ' ')
    .replace(new RegExp(out + '\\s+(?:чуж\\p{L}*|вражеск\\p{L}*|противник\\p{L}*|враг\\p{L}*|соперник\\p{L}*|enemy|opponent)(?![\\p{L}])', 'giu'), ' ')
    .replace(new RegExp(out + '\\s+(?:(?:уже|вже|совсем|is|are|was|were)\\s+)?(?:не\\s+за\\s+горами|not\\s+far(?:\\s+away)?|around\\s+the\\s+corner|on\\s+the\\s+horizon|within\\s+reach|in\\s+sight)(?![\\p{L}])', 'giu'), ' ')
    .replace(new RegExp('(?<![\\p{L}])(?:не\\s+за\\s+горами)\\s+' + out, 'giu'), ' ');
}
function probeMarkerScore(text) {
  // ПDH0109D17-ZLP12: кап входа probe 20000, как парсеры медалей.
  const s = stripNegatedOutcome(foldMixedOcrWords(safeText(text).slice(0, 20000)));
  let score = 0;
  for (const re of PROBE_MARKERS) if (re.test(s)) score += 1;
  return score;
}
function probeLooksLikeResult(text) {
  // П26DX-230 (TL09): нужен маркер исхода и не меньше трёх групп —
  // ангар («Мастер. Урон. Опыт») и чат («победа близко, урон») не результат.
  // ПDH0109D17-ZLP12: один проход по капированному входу, не два.
  const s = stripNegatedOutcome(foldMixedOcrWords(safeText(text).slice(0, 20000)));
  if (!PROBE_MARKERS[0].test(s)) return false;
  let score = 0;
  for (const re of PROBE_MARKERS) if (re.test(s)) score += 1;
  return score >= 3;
}

const DIAG_SHOT_MAX_FILES = 5;
const DIAG_SHOT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DIAG_SHOT_MAX_BYTES = 8 * 1024 * 1024;
const DIAG_SHOT_RE = /^diag-shot-(\d{10,16})\.png$/i;

function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
const INVISIBLE_TITLE_RE =
  /(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu; // П28MG28-MG05
function normalizeTitle(name, spaced) {
  // IO08-230 + П28MG28-MG05: невидимка внутри слова режется, между словами — разделитель.
  return safeText(name)
    .replace(INVISIBLE_TITLE_RE, spaced ? ' ' : '')
    .replace(/\s+/gu, ' ')
    .trim()
    .toLowerCase();
}
function isGameWindowName(name) {
  const variants = [normalizeTitle(name), normalizeTitle(name, true)];
  const n = variants[0];
  if (!n && !variants[1]) return false;
  if (OWN_WINDOW_TITLES.some((t) => variants.some((v) => v.includes(t)))) return false;
  // KJ-230 (KJ13): совпадение по границе слова — «Blitzkrieg» не игра:
  // соседние символы совпадения не буквы/цифры.
  return variants.some((n) =>
    GAME_WINDOW_TITLES.some((t) => {
      for (let i = n.indexOf(t); i >= 0; i = n.indexOf(t, i + 1)) {
        const before = i > 0 ? n[i - 1] : '';
        const after = n[i + t.length] || '';
        if (!/[a-z0-9а-яё]/i.test(before) && !/[a-z0-9а-яё]/i.test(after)) return true;
      }
      return false;
    }),
  );
}
// IO01-230: вкладка браузера/видео с названием игры — не окно игры:
// точный заголовок важнее substring, известные чужие суффиксы отсекаем.
// biome-ignore format: компактная таблица (лимит модуля)
const FOREIGN_TITLE_MARKERS = [
  'youtube', 'google chrome', 'mozilla firefox', 'microsoft edge',
  'opera', 'brave', 'safari', 'twitch',
  'discord', 'telegram',
  // JU11-230: статья/поиск/соцсеть с названием игры — не окно игры,
  // даже если рядом лежит настоящее «World of Tanks Blitz (EU)».
  'wikipedia', 'wiki', 'google', 'bing',
  'duckduckgo', 'yandex', 'reddit', 'facebook',
  'vk.com', 'steam',
  // Фронт C-230: просмотрщик реплеев/страница результатов — не игра.
  'replay', 'viewer', 'battle results', 'forum',
  'support', 'download', 'guide', 'news',
  'blog', 'video',
  // DH1549-JN06: чужие окна на языках интерфейса, не только EN.
  'гайд', 'видео', 'відео', 'обзор',
  'огляд', 'стрим', 'стрім', 'форум',
  'новости', 'новини', 'скачать', 'завантажити',
  'поддержка', 'підтримка', 'вики', 'вікі',
  'статья', 'стаття', 'поиск', 'пошук',
  // DH1634-KO07: трансляция/прохождение/соцвидео — чужие окна.
  'трансляция', 'трансляція', 'руководство', 'керівництво',
  'прохождение', 'проходження', 'летсплей', 'летсплей',
  'tiktok', 'rutube', "let's play", 'walkthrough',
  'streaming', 'livestream', 'live stream',
  // DH1709-LL02: голые EN-формы чужих окон (точный заголовок игры побеждает раньше).
  'stream', 'review', 'gameplay', 'highlights',
  // П25BU-NV08: чужие приложения с названием игры в заголовке — не
  // окно игры (блокнот/проводник/офис/просмотрщики на языках UI).
  'notepad', 'блокнот', 'file explorer', 'проводник',
  'explorer', 'microsoft word', 'microsoft excel', 'microsoft powerpoint',
  'libreoffice', 'wordpad', 'ms paint', 'paint',
  'outlook', 'thunderbird', 'visual studio code', 'vs code',
  'vlc', 'media player', 'acrobat', 'obs studio',
  'фото', 'фотографії', 'калькулятор', 'calculator',
  // ПDH0109D17-ZLP11: фан-страница/фан-клуб/неофициальное сообщество
  // с названием игры — чужое окно браузера, не окно игры.
  'fan page', 'fanpage', 'fan club', 'fan community', 'fan-made',
  'fan made', 'fan', 'unofficial',
  'фан-страница', 'фан страница', 'фан-группа', 'фан группа',
  // DH0224D17-ZMD05: официальные/аккаунтные страницы браузера с
  // названием игры — чужое окно (приватность кадра), не окно игры.
  'официальный сайт', 'официальный', 'сайт', 'магазин', 'личный кабинет',
  'статистика игрока', 'статистика', 'аккаунт', 'профиль', 'кабинет',
  'official site', 'official website', 'official', 'website', 'store',
  'shop', 'account', 'player statistics', 'statistics', 'profile',
  'sign in', 'log in', 'login',
  'офіційний сайт', 'офіційний', 'особистий кабінет', 'статистика гравця',
  'профіль', 'акаунт', 'кабінет',
  'фан-клуб', 'фан клуб', 'фан', 'фанатский', 'фанатская',
  'фанатское', 'фанатские', 'неофициальный', 'неофициальная',
  'неофициальное', 'неофициальные', 'неофіційна', 'неофіційний',
];
// Окно игры предпочтительнее всего экрана: личные окна, уведомления
// и секреты на рабочем столе в кадр не попадают. Нет окна игры —
// null, вызывающий честно решает про экран монитора игры.
function hasForeignTitleMarker(name) {
  return FOREIGN_TITLE_MARKERS.some((m) => {
    let from = 0;
    for (;;) {
      const at = name.indexOf(m, from);
      if (at < 0) return false;
      const before = at > 0 ? name[at - 1] : '';
      const after = name[at + m.length] || '';
      if (!/[\p{L}\d]/u.test(before) && !/[\p{L}\d]/u.test(after)) return true;
      from = at + 1;
    }
  });
} // ПDH0426D16-UZ08 маркер чужого окна — слово, а не подстрока ника
function pickGameWindowSource(sources) {
  // П29PV29-PV18: имя/размер источника снимаются один раз в снимок и
  // сверяются повторным чтением: flip-геттер (первый раз игра, потом
  // своё окно) источник отклоняет, своё окно игрой не выбирается.
  const list = [];
  const total = Array.isArray(sources) ? Math.min(safeGet(sources, 'length') || 0, 1000) : 0;
  for (let i = 0; i < total; i++) {
    const src = safeGet(sources, i);
    if (!src || typeof src !== 'object') continue;
    const name1 = safeGet(src, 'name');
    const name2 = safeGet(src, 'name');
    if (name1 !== name2) continue;
    const thumb = safeGet(src, 'thumbnail');
    let area = 0;
    let usable = false;
    try {
      if (thumb && typeof thumb.isEmpty === 'function' && !thumb.isEmpty()) {
        usable = true;
        if (typeof thumb.getSize === 'function') {
          const sz1 = thumb.getSize() || {};
          const sz2 = thumb.getSize() || {};
          const w1 = Number(sz1.width);
          const h1 = Number(sz1.height);
          if (w1 !== Number(sz2.width) || h1 !== Number(sz2.height)) continue;
          if (Number.isFinite(w1) && Number.isFinite(h1) && w1 > 0 && h1 > 0) {
            area = w1 * h1;
            if (w1 < 320 || h1 < 180) usable = false;
          }
        }
      }
    } catch (_e) {
      usable = false;
    }
    if (usable)
      list.push({ s: src, name: typeof name1 === 'string' ? normalizeTitle(name1) : '', area });
  }
  const candidates = list.filter((e) => isGameWindowName(e.name));
  const byArea = (arr) =>
    arr
      .map((e, i) => ({ e, i }))
      .sort((a, b) => b.e.area - a.e.area || a.i - b.i)
      .map((x) => x.e);
  const exact = byArea(candidates.filter((e) => GAME_WINDOW_TITLES.includes(e.name)));
  // П28KV28-KX08: точный заголовок игры с суффиксом Steam («World of
  // Tanks Blitz - Steam») — окно игры из Steam, а не страница Steam;
  // прочие заголовки со steam по-прежнему чужие (FOREIGN_TITLE_MARKERS).
  const steamGameTitle = (name) =>
    GAME_WINDOW_TITLES.some(
      (t) => name === t + ' - steam' || name === t + ' (steam)' || name === t + ' — steam',
    );
  const clean = byArea(
    candidates.filter((e) => steamGameTitle(e.name) || !hasForeignTitleMarker(e.name)),
  );
  // DH0644-VK07 (остаток IO01): точный заголовок малого окна (лаунчер/
  // страница 800x600) не перекрывает clean-окно игры заметно большей
  // площади (1920x1080 с суффиксом региона); при сравнимой площади
  // точный заголовок по-прежнему важнее.
  if (exact.length && clean.length) {
    const exactArea = exact[0].area || 0;
    const cleanArea = clean[0].area || 0;
    if (clean[0] !== exact[0] && cleanArea > 0 && cleanArea >= exactArea * 2) return clean[0].s;
    return exact[0].s;
  }
  return (exact[0] || clean[0] || {}).s || null;
}

// Качество кадра по bitmap (BGRA): пустой/чёрный/однотонный кадр —
// честный отказ до OCR, а не выдуманные цифры из шума. Сэмпл по
// кадру: полноэкранный хэш уже делает frameSignature, здесь только
// статистика яркости.
function frameQuality(bitmap) {
  try {
    return frameQualityInner230(bitmap);
  } catch (_e) {
    return {
      ok: false,
      reason: 'broken-frame',
      message: 'Кадр повреждён — распознавание не запускаем.',
    }; /* ПDH0959D16-ZAL06 битый bitmap любого вида — честный отказ без throw */
  }
}
function frameQualityInner230(bitmap) {
  // Нет bitmap для оценки — не выдумываем отказ: пустой результат
  // честно отсечёт OCR-парсер. Чёрный/однотонный судим по реальному
  // кадру (минимум 100 пикселей сэмпла).
  // IO10-230: маленький, но реальный кадр судим по пикселям, а не
  // пропускаем чёрный thumbnail в OCR как unknown.
  // CG38/DJ-P04/H34-230: сэмпл меньше 32 пикселей не судит кадр
  // (реальный thumbnail на порядки больше): unknown, решает
  // OCR-парсер. IO10: 99 пикселей чёрного по-прежнему black-frame.
  const isDataView230 =
    ArrayBuffer.isView(bitmap) &&
    typeof bitmap.getUint8 === 'function' &&
    typeof bitmap.length !==
      'number'; /* ПDH0959D16-ZAL06 DataView судится по байтам, а не unknown */
  if (!isDataView230 && (!bitmap || typeof bitmap.length !== 'number' || bitmap.length < 128))
    return { ok: true, unknown: true };
  const bytes = ArrayBuffer.isView(bitmap)
    ? new Uint8Array(bitmap.buffer, bitmap.byteOffset, bitmap.byteLength)
    : bitmap;
  if (bytes.length < 128)
    return {
      ok: true,
      unknown: true,
    }; /* ПDH0959D16-ZAL06 малый DataView — unknown, как малый bitmap */
  const pixels = Math.floor(bytes.length / 4);
  // KJ-230 (KJ14): стратифицированный сэмпл ~8192 точек по всему кадру:
  // фиксированный чётный шаг попадал только в тёмные пиксели шахматки
  // и называл живой кадр black-frame.
  const samples = Math.min(pixels, 8192);
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  let bright = 0;
  let opaque = 0;
  for (let sIdx = 0; sIdx < samples; sIdx++) {
    const i = Math.floor((sIdx * pixels) / samples) * 4;
    const lum = (bytes[i] + bytes[i + 1] + bytes[i + 2]) / 3;
    if (!Number.isFinite(lum))
      return {
        ok: false,
        reason: 'broken-frame',
        message: 'Кадр повреждён — распознавание не запускаем.',
      };
    sum += lum;
    sumSq += lum * lum;
    if (lum > 24) bright += 1;
    if (bytes[i + 3] > 0) opaque += 1;
    n += 1;
  }
  const mean = sum / n;
  const variance = Math.max(0, sumSq / n - mean * mean);
  // IO04-230: полностью прозрачный кадр — не картинка игры.
  // JU13-230: 99,75% прозрачности — тоже не картинка: непрозрачных
  // пикселей обязана быть хотя бы половина сэмпла.
  // IO05-230: исключение — тёмный кадр с ярким текстом: непрозрачные
  // пиксели почти все яркие и их достаточно для текста (>=10 точек
  // сэмпла), фон при этом чёрный/прозрачный. Одинокий пиксель
  // (JU13) текстом не является.
  const brightTextOnDark = opaque >= 10 && bright >= opaque * 0.9 && mean < 24;
  if (opaque * 2 < n && !brightTextOnDark)
    return {
      ok: false,
      reason: 'transparent-frame',
      message: 'Кадр прозрачный — экрана результатов на нём нет.',
    };
  // IO05-230: тёмный кадр с ярким текстом (mean<2, но bright>0 и
  // высокая дисперсия) — не чёрный; чёрный определяет отсутствие
  // ярких пикселей, а не среднее само по себе.
  if (bright === 0)
    return {
      ok: false,
      reason: 'black-frame',
      message: 'Кадр чёрный (игра в эксклюзивном полноэкранном режиме?) — цифры не выдумываем.',
    };
  if (variance < 1)
    return {
      ok: false,
      reason: 'uniform-frame',
      message: 'Кадр однотонный — экрана результатов на нём нет.',
    };
  return { ok: true, mean: Math.round(mean), variance: Math.round(variance) };
}

// Согласие: мастер-тумблер скриншотов. Выключено — ноль захватов,
// включая диагностический снимок по кнопке (кнопка честно скажет,
// что включить). Отправка в отчёт — отдельное согласие.
function screenshotConsent(settings) {
  return isObj(settings) && safeGet(settings, 'ocrResultPopup') === true;
}
function diagAttachAllowed(settings) {
  return (
    screenshotConsent(settings) &&
    safeGet(settings, 'errorReporting') === true &&
    safeGet(settings, 'ageConfirmed') === true
  );
}

// Ретеншн диагностических снимков: только наши файлы, старше TTL и
// сверх лимита количества — на удаление. Возвращает имена к удалению.
function diagShotsToPrune(names, nowMs) {
  const nowRaw = epochMs(nowMs);
  const now = Number.isFinite(nowRaw) && nowRaw > 0 ? nowRaw : Date.now();
  // DH2249-AM09: потоковый скан всех имён без слепого среза 10000:
  // в памяти только newest DIAG_SHOT_MAX_FILES легитимных, остальные
  // (будущие/просроченные/вытесненные) сразу в список удаления.
  const seenNames = new Set();
  const keep = []; // newest-first, не больше DIAG_SHOT_MAX_FILES
  const prune = [];
  for (const name of Array.isArray(names) ? names : []) {
    const text = safeText(name);
    // DH1534-JF07: tmp-сироты прерванной записи тоже в prune: старше
    // 10 минут (живая запись не трогается) или из будущего — удалить.
    const tm = /^diag-shot-(\d{10,16})\.png\.tmp-\d+-[a-z0-9]+$/i.exec(text);
    if (tm) {
      const tat = epochMs(Number(tm[1]));
      if (tat > now + 60000 || now - tat > 10 * 60 * 1000) prune.push(text);
      continue;
    }
    const m = DIAG_SHOT_RE.exec(text);
    // П25CT-QJ05: регистровый дубль — реальный файл ротации с тем же
    // возрастом, а не невидимый; дедуп только точного имени.
    if (!m || seenNames.has(text)) continue;
    seenNames.add(text);
    const at = epochMs(Number(m[1]));
    // IO06-230: файл из будущего — первый кандидат на удаление.
    if (at > now + 60000 || now - at > DIAG_SHOT_TTL_MS) {
      prune.push(text);
      continue;
    }
    keep.push({ name: text, at });
    keep.sort((a, b) => b.at - a.at);
    if (keep.length > DIAG_SHOT_MAX_FILES) prune.push(keep.pop().name);
  }
  return prune;
}
let lastDiagShotMs = 0;
function diagShotName(nowMs) {
  // IO09-230: два снимка в одну миллисекунду не перезаписывают друг
  // друга — монотонный штамп в том же формате имени (prune-парсер цел).
  let now = Number.isFinite(nowMs) && nowMs > 0 ? Math.floor(epochMs(nowMs)) : Date.now();
  // JU15-230: штамп из далёкого будущего не отравляет монотонность:
  // следующий настоящий снимок не уезжает в год 2286 навсегда.
  // KJ-230 (KJ17): и +59 с не отравляет — допуск будущего только 1 с.
  if (now > Date.now() + 1000) now = Date.now();
  if (now <= lastDiagShotMs) now = lastDiagShotMs + 1;
  lastDiagShotMs = now;
  return 'diag-shot-' + now + '.png';
}
function diagShotSizeOk(bytes) {
  return Number.isFinite(bytes) && bytes > 0 && bytes <= DIAG_SHOT_MAX_BYTES;
}

// Секрет в кадре/OCR-тексте не уходит в статус, лог и отчёт: статус
// скриншотов собирается только из фиксированных полей, а любой
// свободный текст перед показом проходит эту чистку.
/* DH2226D16-ZJR01..ZJR06: подписи, которые объектная форма и клиентский
   scrub уже скрывали, а текстовая/серверная — нет: webhook/hookUrl и
   privateKeyPem любым разделителем (включая пробел), ssid/wifiSsid,
   составные гео-имена и gps-пара, homeAddress/birthDate текстом,
   Digest-поля response/cnonce/opaque и пунктуационные разделители
   ~/# у подписей секретов. Статусное слово после подписи — проза
   диагностики, сохраняется. Паритет exe+web+воркер приёмника. */
function hideLabelledZJR230(out) {
  const statusZJR =
    /^(?:unknown|missing|none|null|empty|error|errors|failed|failure|invalid|required|expired|declined|accepted|rejected|locked|blocked|active|inactive|valid|correct|wrong|changed|saved|stored|entered|shown|visible|hidden|enabled|disabled|received|sent|done|complete|completed|pending|timeout|ok|true|false|yes|no|неизвестно|неизвестен|неизвестна|отсутствует|пусто|пустой|ошибка|ошибки|неверн\p{L}*|ист[её]к\p{L}*|скрыто)$/iu;
  const keepZJR = (v) =>
    statusZJR.test(
      String(v)
        .replace(/^["']/, '')
        .split(/[\s"']+/)[0]
        .replace(/[.,;]+$/, ''),
    );
  const hideZJR = (m, label, sep, v) => (keepZJR(v) ? m : label + sep + '[скрыто]');
  return out
    .replace(
      /(?<![A-Za-z0-9_-])((?:seed|mnemonic|recovery)[-_ ]?phrase|mnemonic)(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)(?!(?:\[)?(?:скрыто|redacted|not\b|no\b|missing\b|empty\b))([^\r\n;]+)/gi,
      hideZJR,
    ) /* DH2306D16-ZKD01 фраза целиком, не первое слово */
    .replace(
      /(?<![A-Za-z0-9_-])((?:[A-Za-z][A-Za-z0-9_-]{0,32}[-_]?)?(?:latitude|longitude)(?:[-_]?(?:deg(?:rees)?|rad|value))?|gps[-_]?(?:lat|lon|lng)|(?:lat|lon|lng)[-_]?(?:deg(?:rees)?|rad))(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)-?\d{1,3}(?:[.,]\d+)?/gi,
      '$1$2[скрыто]',
    )
    .replace(
      /(?<![A-Za-z0-9_-])(gps)(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)-?\d{1,3}[.,]\d+\s*[,; ]\s*-?\d{1,3}[.,]\d+/gi,
      '$1$2[скрыто]',
    )
    .replace(
      /(?<![A-Za-z0-9_-])((?:home|residential|postal|street|mailing)[-_ ]?address)(["']?\s*(?:[:=]|->|=>)\s*)(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|[^\r\n;]+)/gi,
      hideZJR,
    )
    .replace(
      /(?<![A-Za-z0-9_-])((?:wg|wargaming|ssh)[-_ ]?key|seed[-_ ]?phrase|mnemonic(?:[-_ ]?phrase)?|recovery[-_ ]?phrase|webhook(?:[-_ ]?(?:url|uri|endpoint))?|hook[-_ ]?(?:url|uri|endpoint)|private[-_ ]?key[-_ ]?pem|(?:(?:wifi|wlan|wireless)[-_ ]?)?ssid(?:[-_ ]?name)?|(?:home|residential|postal|street|mailing)[-_ ]?address|birth[-_ ]?date|date[-_ ]?of[-_ ]?birth|dob|response|cnonce|opaque)(["']?\s*(?:[:=~#]|->|=>)\s*|\s+)(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/gi,
      hideZJR,
    )
    .replace(
      /(?<![A-Za-z0-9_-])([A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|token|secret|password|passwd|passphrase|passcode|cookie|session|jwt|credential|private[-_]?key|auth|bearer|signature|csrf|hmac|webhook|authorization|licen[cs]e(?:[-_]?key)?|response|cnonce|opaque|nonce)[A-Za-z0-9_-]{0,64})(["']?\s*[~#]\s*)(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/gi,
      hideZJR,
    );
}
function scrubScreenshotText(text) {
  // CI01/CI03-230: юникод-пробелы нормализуются, как в основном scrub.
  let s = safeText(text)
    .slice(0, 10000)
    .normalize('NFKC') // DH1009-EN07: полноширинные имя/разделитель
    .replace(/%3d/gi, '=')
    .replace(/%3a/gi, ':')
    .replace(/[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/g, ' ')
    // П29PV29-PV19: невидимки/bidi внутри подписи (pass<U+202E>word,
    // tok<U+2060>en) срезаются, как в основном скрабе.
    .replace(
      /[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]|\u{e0001}|[\u{e0020}-\u{e007f}]/gu,
      '',
    );
  // DH1009-EN07: гомоглиф в латинском имени (tоken) — к латинице.
  // П29PV29-PV19: греческие гомоглифы (tοken) — тот же класс.
  const homoglyphs = {
    а: 'a',
    е: 'e',
    о: 'o',
    р: 'p',
    с: 'c',
    у: 'y',
    х: 'x',
    і: 'i',
    ѕ: 's',
    α: 'a',
    ε: 'e',
    ι: 'i',
    κ: 'k',
    ν: 'v',
    ο: 'o',
    ρ: 'p',
    τ: 't',
    υ: 'u',
    χ: 'x',
  };
  s = s.replace(/[A-Za-zаеорсухіѕαεικνορτυχ]{2,}/g, (w) =>
    /[A-Za-z]/.test(w) && /[аеорсухіѕαεικνορτυχ]/.test(w)
      ? w.replace(/[аеорсухіѕαεικνορτυχ]/g, (ch) => homoglyphs[ch] || ch)
      : w,
  );
  /* DH1826D16-ZGM01 метки устройства/личности — тот же словарь, что основной/web/воркер scrub (ZEL01/ZEL02): статусное слово после метки — проза, сохраняется */
  {
    const statusZGM =
      /^(?:unknown|missing|none|null|empty|error|errors|failed|failure|invalid|required|expired|declined|неизвестно|неизвестен|неизвестна|отсутствует|пусто|пустой|ошибка|ошибки|неверн\p{L}*|ист[её]к\p{L}*|скрыто)$/iu;
    const keepZGM = (v) =>
      statusZGM.test(
        String(v)
          .replace(/^["']/, '')
          .split(/[\s"']+/)[0],
      );
    const sepZGM = String.raw`(["']?\s*(?:[:=|;]|->|=>)\s*|\s+(?:is|это)\s+)`;
    s = s
      .replace(
        new RegExp(
          String.raw`(?<![\p{L}])(clan[-_ ]?(?:tag|name|id)|clanTag|clanName|clan)` +
            sepZGM +
            String.raw`\[[^\]\r\n]*\](?:(?!\s+[A-Za-z_][\w-]*\s*[:=])[^\r\n,;}])*`,
          'giu',
        ),
        (_m, label, sep) => label + sep + '[скрыто]',
      )
      .replace(
        new RegExp(
          String.raw`(?<![\p{L}\d_-])(device[\s_-]?name|computer[\s_-]?name|machine[\s_-]?name|host[\s_-]?name|hostname|workstation(?:[\s_-]?name)?|netbios(?:[\s_-]?name)?|motherboard(?:[\s_-]?(?:serial|id|name))?|pc[\s_-]?name|имя\s+(?:компьютера|устройства|хоста|пк)|название\s+(?:компьютера|устройства|хоста)|(?:leader|creator|owner|commander|member|opponent|partner|captain|deputy|officer|teammate|ally|enemy|rival|friend)[\s_-]?id|clan(?:[\s_-]?(?:tag|name|id))?|search|query|q|wallet(?:[\s_-]?address)?|iban|guid|fingerprint|checksum|otp[\s_-]?code|pin[\s_-]?code|device|computer|machine|host|player[\s_-]?id|user[\s_-]?id|account[\s_-]?id|phone|mobile|cellphone|telephone|date[\s_-]?of[\s_-]?birth|birth[\s_-]?date|dob|pesel|passport|паспорт|снилс|snils|инн|inn|lat|lon|lng|latitude|longitude|широта|долгота|mac[\s_-]?address)` +
            sepZGM +
            String.raw`(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)`,
          'giu',
        ),
        (m, label, sep, v) => (keepZGM(v) ? m : label + sep + '[скрыто]'),
      )
      .replace(
        new RegExp(
          String.raw`(?<![\p{L}\d_-])(display[\s_-]?name|full[\s_-]?name|имя|фамилия)` +
            sepZGM +
            String.raw`(?!(?:\[)?скрыто)("[^"]*"|'[^']*'|[^\s"',;&}\]=:]+(?:[ ]+(?![A-Za-z_][\w-]*\s*[:=])[^\s"',;&}\]=:]+){0,2})`,
          'giu',
        ),
        (m, label, sep, v) => (keepZGM(v) ? m : label + sep + '[скрыто]'),
      )
      .replace(
        new RegExp(
          String.raw`(?<![\p{L}\d_-])(first[\s_-]?name|last[\s_-]?name|name)` +
            sepZGM +
            String.raw`(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)`,
          'giu',
        ),
        (m, label, sep, v) => (keepZGM(v) ? m : label + sep + '[скрыто]'),
      )
      .replace(
        /(?<![\p{L}])(coords|coordinates|координаты|геокоординаты|latitude|longitude|широта|долгота)(?![\p{L}])(\s*(?:[:=]|->|=>|is)?\s*)-?\d{1,3}[.,]\d+\s*[,; ]\s*-?\d{1,3}[.,]\d+/giu,
        '$1$2[скрыто]',
      )
      .replace(
        new RegExp(
          String.raw`(?<![\p{L}])(address|адрес|coords|coordinates|координаты)` +
            sepZGM +
            String.raw`(?!(?:\[)?(?:скрыто|not\b|no\b|missing\b|empty\b|invalid\b))("[^"]*"|'[^']*'|[^\r\n]+)`,
          'giu',
        ),
        (m, label, sep, v) => (keepZGM(v) ? m : label + sep + '[скрыто]'),
      );
  }
  s = s
    .replace(
      /(?<![\p{L}\d_-])((?:seed[\s_-]?phrase|recovery[\s_-]?(?:phrase|key|code)|mnemonic[\s_-]phrase|backup[\s_-]?codes?|ssh[\s_-]?key|ключ\s+восстановления|код\s+восстановления|фраза\s+восстановления|мнемоническая\s+фраза|резервн(?:ый|ые)\s+код(?:ы)?))(["']?\s*(?:[:=|;]|->|=>)\s*|\s+[—–]\s+|[—–-]|\s+(?:это|is)\s+|\s+)(?!(?:\[)?скрыто\b|не(?![\p{L}])|нет(?![\p{L}])|отсутству\p{L}*|неверн\p{L}*|ист[её]к\p{L}*|not\b|no\b|missing\b|invalid\b|required\b|expired\b|empty\b|generated\b|created\b)(?=\S)[^\r\n]*/giu,
      '$1$2[скрыто]',
    ) /* ПDH0959D16-ZAL01/ZAL02 фразовые подписи секретов целиком до конца строки на всех поверхностях */
    .replace(
      /(?<![\p{L}\d_-])(mnemonic)(["']?\s*(?:[:=|;]|->|=>)\s*|[—–-])(?!(?:\[)?скрыто\b|не(?![\p{L}])|нет(?![\p{L}])|отсутству\p{L}*|неверн\p{L}*|ист[её]к\p{L}*|not\b|no\b|missing\b|invalid\b|required\b|expired\b|empty\b|generated\b|created\b)(?=\S)[^\r\n]*/giu,
      '$1$2[скрыто]',
    ) /* ПDH0959D16-ZAL01 хвост mnemonic не остаётся */
    .replace(
      /(?<![\p{L}\d_-])(authorization)(\s*[:=|;]\s*|\s+)(bearer|basic|digest)(\s+)(?!(?:\[)?скрыто)\S+/giu,
      '$1$2$3$4[скрыто]',
    ) /* ПDH0959D16-ZAL04 хвост authorization bearer скрыт */
    .replace(
      /(?<![\p{L}\d_-])(никнейм|ник|nickname|player[\s_-]?name)(["']?\s*(?:[:=|;]|->|=>)\s*|\s+[—–]\s+|[—–-]|\s+(?:это|is)\s+|\s+)(?!(?:игрока|аккаунта|пользователя|танка|команды|клана|скрыто|\[скрыто\])(?![\p{L}\d]))[^\s"',;&}]+/giu,
      '$1$2[скрыто]',
    ) /* ПDH0959D16-ZAL04 ник скрыт, как в основном scrub */
    .replace(
      /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|authority|authentic|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)\b)((?:парол(?:ь|я|ем|ю|е)|пассфраза|секрет(?:а|ом|у|е)?|[A-Za-z0-9_-]{0,64}(?:password|passwd|passphrase|secret)[A-Za-z0-9_-]{0,64}))(\s*[|;]\s*|\s+[—–]\s+|[—–])(?!(?:\[)?скрыто\b|не(?![\p{L}])|нет(?![\p{L}])|отсутству\p{L}*|неверн\p{L}*|ист[её]к\p{L}*|not\b|no\b|missing\b|invalid\b|required\b|expired\b|empty\b|generated\b|created\b)(?=\S)[^\r\n]*/giu,
      '$1$2[скрыто]',
    ) /* ПDH0959D16-ZAL03 разделители | ; и тире без пробелов у парольных подписей */
    .replace(
      /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|authority|authentic|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)\b)((?:токен(?:а|ом|у|е)?|ключ(?:а|ом|у|е)?|логин(?:а|ом|у|е)?|[A-Za-z0-9_-]{0,64}(?:api[\s_-]?key|access[\s_-]?token|refresh[\s_-]?token|private[\s_-]?key|token|auth|cookie|session|bearer|jwt|credential|authorization|login|username)[A-Za-z0-9_-]{0,64}))(\s*[|;]\s*|\s+[—–]\s+|[—–])(?!(?:\[)?скрыто)[^\s"',;&}]+/giu,
      '$1$2[скрыто]',
    ) /* ПDH0959D16-ZAL03 разделители | ; и тире без пробелов у остальных подписей */
    .replace(
      /(?<![\p{L}\d_-])((?:парол(?:ь|я|ем|ю|е)|пассфраза|секрет(?:а|ом|у|е)?))(-)(?!(?:\[)?скрыто\b|не(?![\p{L}])|нет(?![\p{L}])|отсутству\p{L}*|неверн\p{L}*|ист[её]к\p{L}*|not\b|no\b|missing\b|invalid\b|required\b|expired\b|empty\b|generated\b|created\b)(?=\S)[^\r\n]*/giu,
      '$1$2[скрыто]',
    ) /* ПDH0959D16-ZAL03 тире вплотную после нормализации юникод-дефисов в основном/web scrub */
    .replace(
      /(?<![\p{L}\d_-])((?:токен(?:а|ом|у|е)?|ключ(?:а|ом|у|е)?|логин(?:а|ом|у|е)?|никнейм|ник))(-)(?!(?:\[)?скрыто)[^\s"',;&}]+/giu,
      '$1$2[скрыто]',
    ) /* ПDH0959D16-ZAL03 русская подпись с дефисом вплотную */
    .replace(
      /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|authority|authentic|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)\b)([A-Za-z0-9_-]{0,64}(?:password|passwd|passphrase|secret)[A-Za-z0-9_-]{0,64}|[A-Za-z0-9_-]{0,64}(?:api[\s_-]?key|access[\s_-]?token|refresh[\s_-]?token|private[\s_-]?key|token|auth|cookie|session|bearer|jwt|credential|authorization|login|username)[A-Za-z0-9_-]{0,64})(-)(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9][A-Za-z0-9_-]{5,}/giu,
      '$1$2[скрыто]',
    ); /* ПDH0959D16-ZAL03 английская подпись с дефисом и цифрой в значении, token-count цел */
  // biome-ignore format: компактная цепочка класса секретов (второй секрет, связка это/is, фразовые подписи)
  s = s
    .replace(
      /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
      '$1=[скрыто]',
    ) // DH0814D16-ZD01 групповой ключ после подписи целиком, хвост групп не остаётся
    .replace(
      /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
      '[скрыто: ключ]',
    ) // DH0814D16-ZD01 голый групповой ключ целиком, паритет поверхностей
    .replace(/(?<![\p{L}])(пароль|пассфраза|секрет|password|passphrase|passwd)(\s+(?:это|is|є|це)\s+)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes)(?![\p{L}\d]))[^\r\n,;|&]+/giu, '$1$2[скрыто]')
    .replace(/(?<![\p{L}])(private\s+key|secret\s+key|секретный\s+ключ|секретний\s+ключ|pin[-\s]?(?:к[oо]д|kod)|пин[-\s]?(?:к[oо]д|kod)|pin\s+code)(\s+(?:это|is)\s+|\s*[:=]\s*|\s+)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1$2[скрыто]')
    .replace(/(?<![\p{L}])(к[oо]д|code)(\s*[:=]\s*|\s+)(\d{4,12})(?!\d)/giu, '$1$2[скрыто]')
    .replace(/(?<![\p{L}])(пароль|пассфраза|секрет|password|passphrase|passwd)((?:\s+(?:от|для|доступа|активации|лицензии|пользователя|аккаунта|игрока|входа|сети|почты|приложения|доступу|активації|ліцензії|акаунта|гравця)){0,2})(\s+)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes|от|для|доступа|активации|лицензии|пользователя|аккаунта|игрока|входа|сети|почты|приложения|доступу|активації|ліцензії|акаунта|гравця|танка|ошибки|это|is|к|до|у|в|на|от|для|по|с|за|из|о|об)(?![\p{L}\d]))[^\r\n,;|&]+/giu, '$1$2$3[скрыто]')
    .replace(/(?<![\p{L}])(логин|токен|ключ|login|username|token)((?:\s+(?:от|для|доступа|активации|лицензии|пользователя|аккаунта|игрока|входа|сети|почты|приложения|доступу|активації|ліцензії|акаунта|гравця|wg|wargaming|api|ssh)){0,2})(\s+(?:это|is)\s+|\s*[:=]\s*|\s+)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes|от|для|доступа|активации|лицензии|пользователя|аккаунта|игрока|входа|сети|почты|приложения|доступу|активації|ліцензії|акаунта|гравця|танка|ошибки|это|is|к|до|у|в|на|от|для|по|с|за|из|о|об)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1$2$3[скрыто]')
    .replace(/(?<![A-Za-z0-9_-])(api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret|password|passwd|passphrase|private[_-]?key|credential|auth|cookie|session|bearer|jwt|licen[cs]e(?:[_-]?key)?|pin|otp)(\s*[:=]\s*)(?!(?:неверн\p{L}*|не|нет|ні|немає|без|отсутству\p{L}*|відсутн\p{L}*|пуст\p{L}*|указан\p{L}*|задан\p{L}*|требуется|нужен|нужна|нужно|ист[её]к\p{L}*|новый|старый|текущий|правильный|сильный|слабый|короткий|длинный|хороший|плохой|действителен|активен|личный|уникальный|случайный|временный|постоянный|безопасный|надёжный|надежный|скрыт|виден|изменён|изменен|сброшен|сохранён|сохранен|введён|введен|известен|неизвестен|required|needed|invalid|missing|expired|empty|wrong|incorrect|not|no|never|unknown|hidden|скрыто|redacted|count|counts|total|length|size|timeout|status|type|method|policy|enabled|disabled|active|inactive|valid|correct|accepted|rejected|locked|blocked|changed|reset|saved|stored|entered|shown|visible|strong|weak|short|long|new|old|current|same|different|good|bad|safe|secure|private|public|personal|unique|random|temporary|permanent|here|there|this|that|true|false|yes)(?![\p{L}\d]))("[^"]*"|'[^']*'|[^\s"',;&}\]]+)/giu, '$1$2[скрыто]'); // ПDH0426D16-UZ01/UZ02/UZ05 второй секрет и фразовые подписи не утекают
  // П29PV29-PV19: разнесённая подпись (t o k e n, a_p_i_k_e_y) и
  // подпись с точкой (token.<значение>) — паритет основного скраба.
  s = s
    .replace(
      /(?<![A-Za-z0-9])((?:[A-Za-z][ _]){2,}[A-Za-z])(\s*[:=]\s*|\s+)("[^"]*"|'[^']*'|[^\s"',;&}]+)/g,
      (m, label) => {
        const flat = label.replace(/[ _]/g, '').toLowerCase();
        return [
          'apikey',
          'token',
          'password',
          'passwd',
          'passphrase',
          'secret',
          'auth',
          'cookie',
          'session',
          'bearer',
          'jwt',
          'credential',
          'privatekey',
          'accesstoken',
          'refreshtoken',
        ].includes(flat)
          ? flat + '=[скрыто]'
          : m;
      },
    )
    .replace(
      /\b(token|secret|password|passwd|api[_-]?key|access[_-]?token|auth|session|cookie|credential|jwt|otp|pin)\.([^\s"',;&}]+)/gi,
      '$1=[скрыто]',
    );
  // DH1009-EN07: XML-форма и разделители tab/стрелка.
  s = s.replace(
    /(<\s*[a-z0-9_-]{0,64}?(?:token|secret|password|passwd|cookie|session|bearer|jwt|auth|credential|private[_-]?key|api[_-]?key|application[_-]?id|account[_-]?id|licen[cs]e(?:[_-]?key)?|key)[a-z0-9_-]{0,64}\s*>)[^<]*(<\s*\/\s*[a-z0-9_-]+\s*>)/gi,
    '$1[скрыто]$2',
  );
  // EY06-230 (остаток JH04/KV01): многословный пароль/фраза/секрет
  // скрывается целиком до конца строки, а не первым словом с хвостом
  // «horse battery staple» в статусе/отчёте скриншота.
  s = s.replace(
    /(?<![\p{L}\p{N}_-])(?!(?:token[_-]?count|author|hotkeys?|keyboard|monkey|hockey|donkey|turkey)\b)((?:[a-z0-9_-]*?(?:password|passwd|passphrase|secret)[a-z0-9_-]*|(?:пароль|секрет)\p{L}*(?:\s+\p{L}+)*)\s*(?:[:=]|->|=>|\t|\s[—–-]\s)\s*)(?!\[скрыто\])[^\n\r]*/giu,
    '$1[скрыто]',
  );
  // П28MG28-MG04: token/api_key/auth/cookie/session/bearer/jwt/credential
  // многословно, как пароль, но стоп перед следующим ключ=значение/меткой:
  // allowlist author/tokenCount в той же строке не съедается.
  s = s.replace(
    /(?<![\p{L}\p{N}_-])(?!(?:token[_-]?count|author|hotkeys?|keyboard|monkey|hockey|donkey|turkey)\b)((?:[a-z0-9_-]*?(?:token|api[_-]?key|auth|cookie|session|bearer|jwt|credential)[a-z0-9_-]*)\s*(?:[:=]|->|=>|\t|\s[—–-]\s)\s*)(?!\[скрыто\])([^\n\r]*)/giu,
    (m, label, rest) => {
      const parts = rest.split(/(\s+)/);
      let i = 0;
      while (
        i < parts.length &&
        parts[i] &&
        (i === 0 || (!parts[i].includes('=') && !/:$/.test(parts[i])))
      )
        i += 2;
      const tail = i < parts.length ? parts.slice(i).join('') : '';
      return label + '[скрыто]' + (tail ? ' ' + scrubScreenshotText(tail) : ''); // ПDH0426D16-UZ01 первый токен значения скрыт целиком, остаток пересканирован
    },
  );
  // П23CG-HD04: русские/украинские «ключ:» и «логин:» — как «пароль:»,
  // значение целиком до конца строки; «ключевой танк» не срабатывает
  // (форма слова точная), пробельная форма — только токеноподобное значение.
  s = s.replace(
    /(?<![\p{L}\p{N}_-])((?:ключ(?:а|ом|у|е)?|лог[іи]н(?:а|ом|у|е)?)(?:\s+(?:от|для|доступа|активации|лицензии|доступу|активації|ліцензії|аккаунта|акаунта|игрока|гравця)){0,2}\s*(?:[:=]|->|=>|\t|\s[—–-]\s)\s*)(?!\[скрыто\])[^\n\r]*/giu,
    '$1[скрыто]',
  );
  // П27FO-XG06+П28OD28-OD09: пробельные «логин/ключ/пароль/секрет/
  // token/password <значение>» скрыты (пароль/секрет — до конца
  // строки); проза со стоп-словами не съедается.
  s = s.replace(
    /(?<![\p{L}\p{N}_-])(?!(?:token[_-]?count|author|hotkeys?|keyboard|monkey|hockey|donkey|turkey)\b)((?:ключ(?:а|ом|у|е)?|лог[іи]н(?:а|ом|у|е)?|пароль|пароля|паролем|паролю|пароле|секрет(?:а|ом|у|е)?|токен(?:а|ом|у|е)?)(?:\s+(?:от|для|доступа|активации|лицензии|доступу|активації|ліцензії|аккаунта|акаунта|игрока|гравця|значение|значення)){0,2}|api\s+key|access\s+token|session\s+id|account\s+id|application\s+id|[a-z0-9_-]*?(?:token|secret|password|passwd|passphrase|cookie|session|bearer|jwt|auth|credential|private[_-]?key|api[_-]?key|application[_-]?id|account[_-]?id|licen[cs]e(?:[_-]?key)?)[a-z0-9_-]*)(\s+)([^\s"',;&}]+)([^\n\r]*)/giu,
    (m, label, sep, val, rest) => {
      const passLike = /парол|секрет|password|passwd|passphrase|secret/iu.test(label);
      const stop =
        /^(?:от|для|доступа|активации|лицензии|не|нет|неверный|неверен|неверна|невірний|отсутствует|указан|указанный|пуст|пустой|танка|игрока|аккаунта|пользователя|ввода|ошибки|ошибка|скрыто|\[скрыто\]|это|is|required|invalid|missing|expired|empty|wrong|incorrect|count|counts|value|значение)$/iu.test(
          val,
        );
      if (stop || (!passLike && val.length < 3)) return m;
      return label + sep + '[скрыто]' + (passLike || !rest ? '' : ' ' + scrubScreenshotText(rest)); // ПDH0426D16-UZ02 остаток после первого секрета пересканирован
    },
  );
  s = s.replace(
    /\b([a-z0-9_-]{0,64}?(?:token|secret|password|passwd|cookie|session|bearer|jwt|auth|credential|private[_-]?key|api[_-]?key|application[_-]?id|account[_-]?id|licen[cs]e(?:[_-]?key)?|key)[a-z0-9_-]{0,64})(?:\t|\s*->\s*|\s*=>\s*|\s[—–-]\s)[^\s"',;&}]+/gi,
    '$1=[скрыто]',
  );
  // IO02-230: JSON-форма, spaced-имена, Bearer и "password is …".
  // JU10-230: authToken/clientSecret/cookie/sessionId/Basic и голый
  // лицензионный ключ — та же чистка.
  s = s.replace(/\b(?:Basic|Bearer)\s+\S+/gi, '[скрыто]');
  // ФF-230: DSN/userinfo в OCR-тексте — пароль/ключ до @ скрыт.
  s = s.replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/]*@/gi, '$1[скрыто]@');
  s = s.replace(/\bBS-[A-Z0-9]{4}(?:-[A-Z0-9]{4})+\b/gi, '[скрыто]');
  // DH2249-AL08: голый ключ реального формата XXXX-XXXX-XXXX-XXXX.
  s = s.replace(/\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b/gi, '[скрыто]');
  // KJ-230 (KJ15): секрет в кавычках с пробелами — целиком, UUID и
  // имя пользователя в пути — тоже секрет, не только значение ключа.
  s = s.replace(
    /(["']?\b(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\bis\b))[a-z0-9_-]{0,64}?(?:token|secret|password|passwd|cookie|session|bearer|jwt|auth|credential|private[_-]?key|api[_-]?key|application[_-]?id|account[_-]?id|licen[cs]e(?:[_-]?key)?|key)[a-z0-9_-]{0,64}["']?\s*(?:[:=]|\bis\b)\s*)(["'])[^"']*\2/gi,
    '$1[скрыто]',
  );
  s = s.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[скрыто]');
  // DH1009-EN07: имя профиля с пробелом скрывается целиком до слэша.
  s = s.replace(/([a-z]:\\users\\)[^\\/]+/gi, '$1[скрыто]');
  // EX11-230: forward-slash и file:// — имя профиля тоже скрыто.
  s = s.replace(/([a-z]:\/users\/)[^/\s]+/gi, '$1[скрыто]');
  s = s.replace(/\bfile:\/\/[^\s"']+/gi, '[скрыто]');
  s = s.replace(/(\\\\[^\\/\s]+\\[^\\/\s]+\\)[^\\/]+/g, '$1[скрыто]'); // AE: UNC \\host\share\user\…
  s = s.replace(/(\/(?:home|Users)\/)[^/]+/g, '$1[скрыто]');
  // П28MG28-MG04: паритет с экспортным scrub — относительный путь профиля, телефон, PESEL.
  s = s.replace(/(^|[\s"'(])((?:users|home)[\\/])[^\\/]+(?=[\\/]|$|["'])/gi, '$1$2[скрыто]');
  s = s.replace(
    /(?<![\p{L}])(pesel|passport|паспорт)(\s*[:=]\s*|\s+)(\d[\d\s./-]*\d|\d+)/giu,
    '$1 [скрыто]',
  );
  s = s.replace(/\+\d{1,3}(?:[ -]\d{2,4}){2,4}\b|\+\d{9,15}\b/g, '[скрыто]');
  s = s.replace(
    /(["']?\b(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\bis\b))[a-z0-9_-]{0,64}?(?:token|secret|password|passwd|cookie|session|bearer|jwt|auth|credential|private[_-]?key|api[_-]?key|application[_-]?id|account[_-]?id|licen[cs]e(?:[_-]?key)?|key)[a-z0-9_-]{0,64}["']?\s*(?:[:=]|\bis\b)\s*["']?)[^\s"',;&}]+/gi,
    '$1[скрыто]',
  );
  s = s.replace(
    /\b(application\s+id|api\s+key|access\s+token|account\s+id)(?:\s*[—–-]\s*|\s+)(?![=:])[^\s"',;&}]+/gi,
    '$1 [скрыто]',
  );
  // CI03-230: ник, почта, HWID и остальные имена основного scrub
  // (passphrase/passcode/pin/otp/csrf/signature) не уезжают verbatim
  // в статус/лог скриншота.
  s = s.replace(
    /\b(nickname|player[_-]?name|email|hwid|machine[_-]?id|fingerprint|device[_-]?id|install[_-]?id|machine[_-]?guid|hardware[_-]?id|guid|passphrase|passcode|pin|otp|csrf|signature|salt|hmac|mnemonic)(["']?\s*(?:[:=]|\bis\b)\s*|\s+)(?:"[^"]*"|'[^']*'|[^\s"',;&}]+)/gi, // П25CL-PP02
    '$1=[скрыто]',
  );
  s = s.replace(/[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,255}\.[A-Za-z]{2,24}/g, '[скрыто: email]');
  s = s.replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[скрыто]');
  s = s.replace(/\b[0-9a-f]{32,}\b/gi, '[скрыто]');
  // П29QY29-QY08: паритет основного скраба — код подтверждения, карта
  // группами (Luhn), IBAN и телефон без '+' не уходят в статус/отчёт.
  s = s.replace(
    /(код\s+(?:подтверждения|доступа|проверки|верификации|безопасности)|одноразовый\s+код|verification\s+code|confirmation\s+code|one[- ]time\s+code)(\s*[:=]?\s*)\d{4,8}\b/giu,
    '$1$2[скрыто]',
  );
  s = s.replace(
    /\b(?:\d{4}[ .-]\d{6}[ .-]\d{5}|\d{4}[ .-]\d{6}[ .-]\d{4}|\d{4}(?:[ .-]\d{4}){3})\b/g,
    (m) => {
      const d = m.replace(/[ .-]/g, '');
      let sum = 0;
      for (let i = 0; i < d.length; i++) {
        let n = +d[d.length - 1 - i];
        if (i % 2) {
          n *= 2;
          if (n > 9) n -= 9;
        }
        sum += n;
      }
      return sum % 10 === 0 ? '[скрыто: карта]' : m;
    },
  );
  s = s.replace(/\b[A-Za-z]{2}\d{2}(?: ?[A-Za-z0-9]{4}){2,7}(?: ?[A-Za-z0-9]{1,3})?\b/g, (m) =>
    m.replace(/ /g, '').length >= 15 ? '[скрыто: IBAN]' : m,
  );
  s = s.replace(/\b[78][ .-]\(?\d{3}\)?[ .-]\d{3}[ .-]\d{2}[ .-]\d{2}\b/g, '[скрыто]');
  // П29QY29-QY07: голый токен с именем секрета внутри — значение, не проза.
  s = s.replace(
    /\b(?=[A-Za-z0-9_-]{10,}\b)[A-Za-z0-9_-]*?(?:secret|password|passwd|credential)[A-Za-z0-9_-]*\b/gi,
    '[скрыто]',
  );
  // Паритет основного scrub: IPv4/IPv6/MAC в статус и лог не уходят;
  // четырёхчастная версия по метке и время — не IP.
  s = s.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, (m, off, str) =>
    /(?:version|ver|версия|appVersion)["']?\s*[:=]?\s*["']?$/i.test(
      str.slice(Math.max(0, off - 24), off),
    )
      ? m
      : m.split('.').every((o) => +o <= 255)
        ? '[скрыто: ip]'
        : m,
  );
  s = s.replace(
    /\[([0-9a-f]*:[0-9a-f:]+)\]|\b[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){2,7}\b|\b[0-9a-f]{0,4}::[0-9a-f:]*[0-9a-f]\b/gi,
    (m, g1) => {
      const v = g1 || m;
      return /[a-f]/i.test(v) || v.includes('::') ? (g1 ? '[[скрыто: ip]]' : '[скрыто: ip]') : m;
    },
  );
  s = s.replace(/\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/gi, '[скрыто: mac]');
  s = s.replace(/[\p{Cc}\p{Cf}]/gu, ' ');
  return hideLabelledZJR230(s).slice(0, 500).trim(); // DH2226D16-ZJR sweep
}
function validTimestamp(v) {
  // IO07-230: в статус попадает только настоящая ISO-метка, не
  // произвольная строка (мусор/секрет в поле времени).
  // JU16-230: несуществующая дата (31 февраля) и метка из будущего
  // (2999) — не время снимка, а повреждённое поле.
  if (typeof v !== 'string') return null;
  const m =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/.exec(v); // П28KY28-LB класс: метка снимка только с зоной
  if (!m) return null;
  const y = +m[1];
  const mo = +m[2];
  const day = +m[3];
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  const dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (mo < 1 || mo > 12 || day < 1 || day > dim[mo - 1]) return null;
  if (+m[4] > 23 || +m[5] > 59 || (m[6] != null && +m[6] > 59)) return null;
  // П28KH28-KP05: смещение зоны вне реальных -12:00..+14:00 — битое поле.
  const off = m[7] && m[7] !== 'Z' ? /^([+-])(\d{2}):?(\d{2})$/.exec(m[7]) : null;
  if (off && (+off[3] > 59 || +off[2] * 60 + +off[3] > (off[1] === '+' ? 840 : 720))) return null;
  const parsed = Date.parse(v);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > Date.now() + 60000) return null;
  return v;
}

// Честный статус для UI: снят/не снят и причина, без false-green.
function screenshotStatus(input) {
  const s = isObj(input) ? input : {};
  const lastCaptureOk = safeGet(s, 'lastCaptureOk');
  const sourceKind = safeGet(s, 'sourceKind');
  const diagLastOk = safeGet(s, 'diagLastOk');
  return {
    enabled: safeGet(s, 'enabled') === true,
    lastCaptureAt: validTimestamp(safeGet(s, 'lastCaptureAt')),
    lastCaptureOk: typeof lastCaptureOk === 'boolean' ? lastCaptureOk : null,
    sourceKind: ['window', 'screen', 'app-window'].includes(sourceKind) ? sourceKind : null,
    message: scrubScreenshotText(safeGet(s, 'message') || ''),
    diagLastAt: validTimestamp(safeGet(s, 'diagLastAt')),
    diagLastOk: typeof diagLastOk === 'boolean' ? diagLastOk : null,
    diagMessage: scrubScreenshotText(safeGet(s, 'diagMessage') || ''),
  };
}

module.exports = {
  // IO03-230: наружу копия — push снаружи политику выбора не меняет.
  OCR_CAPTURE_MAX_WIDTH: OCR_CAPTURE_MAX_WIDTH,
  OCR_CAPTURE_MAX_HEIGHT: OCR_CAPTURE_MAX_HEIGHT,
  OCR_PROBE_WIDTH: OCR_PROBE_WIDTH,
  captureSizeFor: captureSizeFor,
  probeMarkerScore: probeMarkerScore,
  probeLooksLikeResult: probeLooksLikeResult,
  GAME_WINDOW_TITLES: GAME_WINDOW_TITLES.slice(),
  DIAG_SHOT_MAX_FILES: DIAG_SHOT_MAX_FILES,
  DIAG_SHOT_TTL_MS: DIAG_SHOT_TTL_MS,
  DIAG_SHOT_MAX_BYTES: DIAG_SHOT_MAX_BYTES,
  isGameWindowName: isGameWindowName,
  pickGameWindowSource: pickGameWindowSource,
  frameQuality: frameQuality,
  screenshotConsent: screenshotConsent,
  diagAttachAllowed: diagAttachAllowed,
  diagShotsToPrune: diagShotsToPrune,
  diagShotName: diagShotName,
  diagShotSizeOk: diagShotSizeOk,
  scrubScreenshotText: scrubScreenshotText,
  screenshotStatus: screenshotStatus,
};
