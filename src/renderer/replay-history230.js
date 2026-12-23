// replay-history230.js — поиск истории боёв и архив сессий (ПDH0519-AY).
// Вынесено из replay-analytics229-core.js ради ratchet ≤600 строк:
// хелперы ядра передаются фабрике, публичный API ядра прежний
// (searchHistory/sessionArchive реэкспортируются тем же объектом).
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ReplayHistory230 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  return function createHistory(H) {
    const {
      safeStr,
      safeGet,
      foldRu,
      tsOf,
      normResult,
      effectiveMode,
      isTraining,
      isUnknownRoom,
      isAnomalousRV,
      sorted,
      aggregate,
      num,
    } = H;
    // П23AP-DI02: та же нормализация поиска по танку, что в технике:
    // транслит (объект->object) и обратная раскладка (j,]trn->объект).
    const RU_TRANLIT = {
      а: 'a',
      б: 'b',
      в: 'v',
      г: 'g',
      д: 'd',
      е: 'e',
      ё: 'yo',
      ж: 'zh',
      з: 'z',
      и: 'i',
      й: 'y',
      к: 'k',
      л: 'l',
      м: 'm',
      н: 'n',
      о: 'o',
      п: 'p',
      р: 'r',
      с: 's',
      т: 't',
      у: 'u',
      ф: 'f',
      х: 'kh',
      ц: 'ts',
      ч: 'ch',
      ш: 'sh',
      щ: 'sch',
      ъ: '',
      ы: 'y',
      ь: '',
      э: 'e',
      ю: 'yu',
      я: 'ya',
      і: 'i', // П30UM02 украинские буквы
      ї: 'i',
      є: 'e',
      ґ: 'g',
    };
    const EN_LAYOUT_RU = {
      q: 'й',
      w: 'ц',
      e: 'у',
      r: 'к',
      t: 'е',
      y: 'н',
      u: 'г',
      i: 'ш',
      o: 'щ',
      p: 'з',
      '[': 'х',
      ']': 'ъ',
      a: 'ф',
      s: 'ы',
      d: 'в',
      f: 'а',
      g: 'п',
      h: 'р',
      j: 'о',
      k: 'л',
      l: 'д',
      ';': 'ж',
      "'": 'э',
      z: 'я',
      x: 'ч',
      c: 'с',
      v: 'м',
      b: 'и',
      n: 'т',
      m: 'ь',
      ',': 'б',
      '.': 'ю',
    };
    // П23BV-GN03: диакритика складывается как в поиске техники
    // (NFD + ß→ss, ł→l и т.д.): hirschkafer находит Hirschkäfer,
    // strasse — ник Straße_1.
    const foldDiacritics = (v) =>
      String(v || '')
        .replace(/ß/g, 'ss')
        .replace(/[łŁ]/g, 'l')
        .replace(/[øØ]/g, 'o')
        .replace(/[æÆ]/g, 'ae')
        .replace(/[œŒ]/g, 'oe')
        .replace(/[đĐðÐ]/g, 'd')
        .replace(/[þÞ]/g, 'th')
        .replace(/[ħĦ]/g, 'h')
        .replace(/[ŋŊ]/g, 'n')
        .replace(/ı/g, 'i')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
    const translitNorm = (v) =>
      foldDiacritics(
        foldRu(v)
          .split('')
          .map((ch) => (RU_TRANLIT[ch] !== undefined ? RU_TRANLIT[ch] : ch))
          .join(''),
      )
        .replace(/['’ʼ`]/g, '') /* П30UM02 об'єкт */
        .replace(/obekt/g, 'object')
        .replace(/yo/g, 'e'); // ПDH1939D16-ZHO02 транслит до NFD-складки: складка первой уничтожала й (тайп -> taip), как в поиске техники
    const layoutRu = (v) =>
      String(v || '')
        .toLowerCase()
        .split('')
        .map((ch) => EN_LAYOUT_RU[ch] || ch)
        .join('');
    // П28OU28-OU02: обратная раскладка RU->EN (ьфгы->maus): латинское
    // имя танка находится при наборе в русской раскладке, как EN->RU.
    const RU_LAYOUT_EN = Object.fromEntries(
      Object.entries(EN_LAYOUT_RU).map(([en, ru]) => [ru, en]),
    );
    const layoutEn = (v) =>
      String(v || '')
        .toLowerCase()
        .split('')
        .map((ch) => RU_LAYOUT_EN[ch] || ch)
        .join('');
    function searchHistory(feed, query, opts) {
      const o = opts || {};
      const tokens = foldRu(query || '')
        .split(/\s+/)
        .map((t) => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')) // ПDH2354D15-SA05 краевая пунктуация
        .filter(Boolean);
      const canonKey = (v) => (typeof v === 'string' ? foldRu(v.trim()) : v);
      // ПDH0519-AY04: фильтр исхода понимает русский тем же словарём.
      // П26DQ-ST04: пробельный фильтр — отсутствие фильтра, как пустой
      // tankId (AY05), а не честный ноль по всей истории.
      const oMap = safeGet(o, 'map');
      const mapFilter = typeof oMap === 'string' && !oMap.trim() ? null : oMap;
      const oMode = safeGet(o, 'mode');
      const modeFilter = typeof oMode === 'string' && !oMode.trim() ? null : oMode;
      const oResult = safeGet(o, 'result');
      const resultFilter =
        oResult && !(typeof oResult === 'string' && !oResult.trim())
          ? {
              win: 'win',
              wins: 'win', // ПDH1109D16-ZBN04 словарь фильтра не беднее журнального
              won: 'win',
              victory: 'win',
              победа: 'win',
              победы: 'win',
              побед: 'win',
              выиграл: 'win',
              перемога: 'win', // П30UM03 украинский исход фильтра
              виграв: 'win',
              loss: 'loss',
              losses: 'loss', // ПDH1109D16-ZBN04
              defeat: 'loss',
              lost: 'loss',
              lose: 'loss' /* DH1749D16-ZGB04 словарь фильтра — весь ET01 */,
              поражение: 'loss',
              поражения: 'loss',
              поражений: 'loss',
              проиграл: 'loss',
              поразка: 'loss',
              програв: 'loss',
              draw: 'draw',
              draws: 'draw', // ПDH1109D16-ZBN04
              ничья: 'draw',
              ничьи: 'draw',
              ничей: 'draw',
              нічия: 'draw',
            }[canonKey(oResult)] || '__none__'
          : null;
      // ПDH0519-AY05: пустой tankId — отсутствие фильтра; битый непустой —
      // честный ноль, а не выборка боёв без танка.
      const oTankId = safeGet(o, 'tankId');
      const tankRaw = oTankId == null ? '' : safeStr(oTankId).trim();
      // П23BV-GN04: ведущие нули канонизируются численно ('0123' = 123).
      const tankFilter =
        tankRaw === ''
          ? null
          : /^\+?\d+$/.test(tankRaw)
            ? tankRaw.replace(/^\+?0+(?=\d)/, '').replace(/^\+/, '') /* DH1126D16-ZBR06 */
            : '__none__';
      let excludedTraining = 0;
      let excludedFuture = 0;
      let excludedUnknownRoom = 0; // П29PY10
      let excludedAnomalous = 0; /* DH2034D16-ZIK02 */
      const resultTokens = [
        'win',
        'wins', // ПDH1109D16-ZBN04 словарь исхода реплеев не беднее журнального
        'won',
        'victory',
        'loss',
        'losses',
        'defeat',
        'lost',
        'lose' /* DH1726D16-ZFT02 */,
        'draw',
        'draws',
        'drawn' /* DH0026D17-ZKY02 */,
        'unknown',
        'неизвестен',
        'неизвестный',
        'победа',
        'победы',
        'побед', // ПDH1109D16-ZBN04
        'выиграл',
        'поражение',
        'поражения',
        'поражений', // ПDH1109D16-ZBN04
        'проиграл',
        'ничья',
        'ничьи',
        'ничей', // ПDH1109D16-ZBN04
        'перемога', // П30UM03
        'перемоги',
        'перемог' /* DH0026D17-ZKY02 */,
        'победил',
        'виграв',
        'поразка',
        'поразки',
        'поразок' /* DH0026D17-ZKY02 */,
        'програв',
        'нічия',
        'нічиї',
      ];
      const hayOf = (r) => {
        const players = safeGet(r, 'players');
        return foldRu(
          [safeGet(r, 'map'), safeGet(r, 'mode'), safeGet(r, 'roomType'), safeGet(r, 'tankName')]
            .concat(
              (Array.isArray(players) ? players : []).map(
                (pl) => pl && (safeGet(pl, 'nickname') || safeGet(pl, 'name')),
              ),
            )
            .map(safeStr)
            .join(' '),
        );
      };
      // П28OU28-OU01/OU02: варианты токена — как есть, транслит,
      // раскладка EN->RU, транслит раскладки (j,]trn->объект->
      // object) и раскладка RU->EN (ьфгы->maus).
      const variantsOf = (t) => {
        const tr = translitNorm(t);
        // ПDH2354D15-SA01 фонетика как поиск техники: шкода/амх/тигр/цс/вз/тайп/хакер/чи-ха
        const phon = (kh) =>
          tr
            .replace(/shk/g, 'sk')
            .replace(/kh/g, kh)
            .replace(/^ts/g, 'c')
            .replace(/vz/g, 'wz')
            .replace(/ay/g, 'y');
        const alias = tr
          .replace(/tigr/g, 'tiger')
          .replace(/lyove|leve/g, 'low')
          .replace(/khaker|haker/g, 'hacker')
          .replace(/blek/g, 'black') /* DH0709D16-WR02 блэк рок = Black Rock, как поиск техники */
          .replace(/rok/g, 'rock')
          .replace(/cherchill/g, 'churchill')
          .replace(/kromvel/g, 'cromwell')
          .replace(/konkeror/g, 'conqueror')
          .replace(/chiften/g, 'chieftain')
          .replace(/yagdpantera|yagdpanter/g, 'jagdpanther')
          .replace(/borzig/g, 'borsig')
          .replace(/(^|[^a-z])tip(?=$|[^a-z])/g, '$1type')
          .replace(/prodzhetto/g, 'progetto')
          .replace(/konvey/g, 'conway')
          .replace(/chellendzher/g, 'challenger')
          .replace(/pantera/g, 'panther')
          .replace(/tsenturion/g, 'centurion')
          .replace(/valentayn/g, 'valentine')
          .replace(/kruseyder/g, 'crusader')
          .replace(/komet/g, 'comet')
          .replace(/matilda/g, 'matilda')
          .replace(/sheridan/g, 'sheridan')
          .replace(/buldog|bulldog/g, 'bulldog')
          .replace(/patton/g, 'patton')
          .replace(/pershing/g, 'pershing')
          .replace(/chaffi/g, 'chaffee')
          .replace(/vulverin/g, 'wolverine')
          .replace(/khellket|hellket/g, 'hellcat')
          .replace(/d'zhekson|dzhekson/g, 'jackson')
          .replace(/skorpion/g, 'skorpion')
          .replace(/grill/g, 'grille')
          .replace(/vafentrager|vaffentrager/g, 'waffentrager')
          .replace(/yagdtigr/g, 'jagdtiger')
          .replace(/yagdpantser|yagdpanzer/g, 'jagdpanzer')
          .replace(/khettser|khetser|hetzer/g, 'hetzer')
          .replace(/naskhorn|nasorn/g, 'nashorn')
          .replace(/diker/g, 'dicker')
          .replace(/shturer|sturer/g, 'sturer')
          .replace(/emil/g, 'emil')
          .replace(/bizon|bison/g, 'bison')
          .replace(/vespe|vezpe/g, 'wespe')
          .replace(/khummel|hummel/g, 'hummel')
          .replace(/lukhs|luchs/g, 'luchs')
          .replace(/leopard/g, 'leopard')
          .replace(/manticora|mantikora/g, 'manticore')
          .replace(/minotavr/g, 'minotauro')
          .replace(/rinoceronte|rinotseronte/g, 'rinoceronte')
          .replace(/kontrokarro/g, 'controcarro')
          .replace(/emiliano/g, 'emiliano'); // ПDH1939D16-ZHO02 словарь алиасов реплеев — весь словарь поиска техники, не подмножество
        const phonWR = tr.replace(/sh/g, 'sch'); /* DH0709D16-WR02 ташенратте = Taschenratte */
        return [
          t,
          tr,
          foldRu(layoutRu(t)),
          translitNorm(layoutRu(t)),
          layoutEn(t),
          phon('x'),
          phon('h'),
          alias,
          phonWR,
        ].filter((v, i, a) => v && a.indexOf(v) === i);
      };
      const baseRows = sorted(feed, true);
      // П28OU28-OU01: префикс исхода ('пор'), который является
      // началом слова ленты (карта Порт), ищет по ленте, а не по
      // исходу «поражение»; без слова ленты ('побед') — по исходу.
      // Полное слово исхода ('win') всегда по исходу (ПBB-230).
      const hayTokens = new Set();
      for (const t of tokens) {
        if (t.length < 3 || resultTokens.includes(t)) continue;
        if (!resultTokens.some((w) => w.startsWith(t))) continue;
        const variants = variantsOf(t);
        const nowScan = Date.now();
        const hit = baseRows.some((r) => {
          if (isTraining(r) || tsOf(r) > nowScan + 300000) return false;
          const hay = hayOf(r);
          const words = hay.split(/\s+/).filter(Boolean);
          const transWords = translitNorm(hay).split(/\s+/).filter(Boolean);
          return variants.some(
            (v) => words.some((w) => w.startsWith(v)) || transWords.some((w) => w.startsWith(v)),
          );
        });
        if (hit) hayTokens.add(t);
      }
      let rows = baseRows.filter((r) => {
        // ПEY6-230 (EY07): фильтры карты/режима/исхода без регистра.
        if (mapFilter && canonKey(safeGet(r, 'map')) !== canonKey(mapFilter)) return false; // П26DQ-ST04
        // ПDH0519-AY04: особый режим из roomType — тоже режим фильтра.
        if (
          modeFilter &&
          canonKey(effectiveMode(r)) !== canonKey(modeFilter) &&
          canonKey(safeGet(r, 'mode')) !== canonKey(modeFilter)
        )
          // П26DQ-ST04
          return false;
        if (resultFilter && normResult(r) !== resultFilter) return false;
        if (tankFilter) {
          /* DH1749D16-ZGB06 tank_id — тот же танк, конфликт форм не матчится */
          const tankForms = [
            ...new Set(
              ['tankId', 'tank_id']
                .map((k) =>
                  safeStr(safeGet(r, k))
                    .trim()
                    .replace(/^\+?0+(?=\d)/, '')
                    .replace(/^\+/, ''),
                )
                .filter(Boolean),
            ),
          ];
          if (tankForms.length !== 1 || tankForms[0] !== tankFilter) return false;
        } // П23BV-GN04
        if (!tokens.length) return true;
        const resNorm = normResult(r);
        // П23AP-DI03: естественные формы исхода (победы/поражения/ничьи).
        const resultRu =
          {
            win: 'победа победы побед выиграл win wins victory won перемога перемоги перемог виграв', // П30UM03 + ПDH1109D16-ZBN04
            loss: 'поражение поражения поражений проиграл loss losses defeat lost поразка поразки поразок програв', // П30UM03 + ПDH1109D16-ZBN04
            draw: 'ничья ничьи ничей draw draws нічия нічиї', // П30UM03 + ПDH1109D16-ZBN04
          }[resNorm] || 'неизвестен неизвестный unknown невідомий невідома'; // ПDH1109D16-ZBN04
        // ПBB-230: токен исхода матчится по полю исхода, а не подстрокой
        // всей строки: 'win' не находит карту Winter у поражения.
        const resultWords = [resNorm].concat(resultRu.split(' ')).filter(Boolean);
        const hay = hayOf(r);
        // Префикс слова исхода ('побед', 'win') — тоже поиск по исходу;
        // GU26-230: короткий 'wi' — поиск по карте Winter, не по исходу.
        const hayTranslit = translitNorm(hay);
        const hayWords = hay.split(/\s+/).filter(Boolean);
        const transWords = hayTranslit.split(/\s+/).filter(Boolean);
        return tokens.every((t) => {
          const variants = variantsOf(t);
          if (hayTokens.has(t))
            return variants.some(
              (v) =>
                hayWords.some((w) => w.startsWith(v)) || transWords.some((w) => w.startsWith(v)),
            );
          if (/^\d{1,4}([.:/-]\d{1,4})+$/.test(t) || /^(?:19|20)\d{2}$/.test(t)) {
            /* П30UM08 дата+исход одним запросом и в реплеях; DH0709D16-WR03 год отдельным токеном — та же дата, числовое имя танка/карты при этом не теряется */ const dUM =
              new Date(tsOf(r));
            const pUM = (n) => String(n).padStart(2, '0');
            const datesUM = Number.isFinite(dUM.getTime())
              ? [
                  pUM(dUM.getDate()) + '.' + pUM(dUM.getMonth() + 1) + '.' + dUM.getFullYear(),
                  dUM.getDate() + '.' + (dUM.getMonth() + 1) + '.' + dUM.getFullYear(),
                  dUM.getFullYear() + '-' + pUM(dUM.getMonth() + 1) + '-' + pUM(dUM.getDate()),
                  pUM(dUM.getDate()) + '.' + pUM(dUM.getMonth() + 1),
                  pUM(dUM.getDate()) + '/' + pUM(dUM.getMonth() + 1) + '/' + dUM.getFullYear(),
                  pUM(dUM.getDate()) + '-' + pUM(dUM.getMonth() + 1) + '-' + dUM.getFullYear(),
                  dUM.getDate() + '/' + (dUM.getMonth() + 1) + '/' + dUM.getFullYear(),
                  dUM.getDate() + '-' + (dUM.getMonth() + 1) + '-' + dUM.getFullYear(),
                  pUM(dUM.getDate()) + '/' + pUM(dUM.getMonth() + 1),
                  pUM(dUM.getDate()) + '-' + pUM(dUM.getMonth() + 1),
                  dUM.getFullYear() + '/' + pUM(dUM.getMonth() + 1) + '/' + pUM(dUM.getDate()),
                  pUM(dUM.getHours()) + ':' + pUM(dUM.getMinutes()),
                  pUM(dUM.getHours()) + '.' + pUM(dUM.getMinutes()),
                  dUM.getHours() + ':' + pUM(dUM.getMinutes()),
                  dUM.getHours() + '.' + pUM(dUM.getMinutes()),
                  String(dUM.getFullYear()),
                ] /* DH1054D16-ZBJ02 разделители даты и время с точкой */
              : [];
            return (
              datesUM.some((s) => s.includes(t)) ||
              variants.some((v) => hay.includes(v) || hayTranslit.includes(v))
            );
          }
          if (t.length >= 3 && resultTokens.some((w) => w.startsWith(t)))
            return resultWords.some((w) => w.startsWith(t));
          return variants.some((v) => hay.includes(v) || hayTranslit.includes(v));
        });
      });
      // ПDH0519-AY07/AY08: тренировка и будущие бои не в истории/агрегате;
      // счётчики исключённых честно возвращаются для подписи в UI.
      const nowMs = Date.now();
      rows = rows.filter((r) => {
        if (tsOf(r) > nowMs + 300000) {
          excludedFuture++;
          return false;
        }
        if (isTraining(r)) {
          excludedTraining++;
          return false;
        }
        if (isUnknownRoom?.(r)) {
          excludedUnknownRoom++;
          return false;
        }
        /* DH2034D16-ZIK02: аномальный бой исключён из rows/total тем же
           счётчиком, что aggregate итога, — экран не показывает два
           разных числа боёв без объяснения. */
        if (isAnomalousRV?.(r)) {
          excludedAnomalous++;
          return false;
        }
        return true;
      });
      const key = { damage: 'damage', xp: 'xp', credits: 'credits', frags: 'frags' }[
        safeGet(o, 'sort')
      ];
      if (key) {
        const cap = { damage: 50000, xp: 100000, credits: 10000000, frags: 14 }[key]; // П27GR-XO07 как карточка
        const val = (r) => {
          const v = num(safeGet(r, key));
          // ПLZ5-230: кредиты валидны в диапазоне ±кап (как в
          // aggregate); известное отрицательное выше неизвестного.
          const lo = key === 'credits' ? -cap : 0;
          return v == null || v < lo || v > cap ? -Infinity : v;
        };
        // П29QN29-QN02 неизвестные равны без NaN; тай-брейк ts/arenaId
        rows = rows
          .slice()
          .sort(
            (a, b) =>
              (val(b) > val(a) ? 1 : val(b) < val(a) ? -1 : 0) ||
              tsOf(b) - tsOf(a) ||
              String(safeGet(b, 'arenaId') ?? '').localeCompare(
                String(safeGet(a, 'arenaId') ?? ''),
                'ru',
                { numeric: true },
              ),
          );
      }
      // ПCX2-230 + HZ12: limit=0 — ноль строк; true/'0x10' — не число,
      // заданный битый limit даёт 0 строк, а не выдуманные 1/16/50.
      const oLimit = safeGet(o, 'limit');
      const rawLimit = oLimit == null ? 50 : num(oLimit);
      const limit = rawLimit == null ? 0 : Math.max(0, Math.min(200, Math.floor(rawLimit)));
      const shownRows = rows.slice(0, limit);
      // DH1029-EW09: итог выборки — только свои бои, чужие отдельным счётчиком.
      const foreignBattles = rows.filter((r) => safeGet(r, 'foreign') === true).length;
      return {
        rows: shownRows,
        total: rows.length,
        foreignBattles,
        // П23AP-DI04: обрезка капом честно помечена, не молчаливая.
        truncated: rows.length > shownRows.length,
        summary: aggregate(
          rows.filter((r) => safeGet(r, 'foreign') !== true),
          true,
        ),
        excludedTraining,
        excludedFuture,
        excludedUnknownRoom,
        excludedAnomalous /* DH2034D16-ZIK02 */,
      };
    }
    function sessionArchivePage(feed, gapMs) {
      // П28OU28-OU09: строгая цифра num: true/Infinity/'0x..' — не
      // 1 мс и не бесконечность, а дефолтные 3 часа; потолок 7 суток
      // не склеивает месяц в одну сессию молча.
      const gapNum = num(gapMs);
      const gap = gapNum != null && gapNum > 0 && gapNum <= 7 * 24 * 3600000 ? gapNum : 3 * 3600000;
      // ПDH0519-AY07/AY08: тренировка не мостит сессии и не задаёт границы;
      // бой из будущего не образует «последнюю» сессию.
      const nowMs = Date.now();
      const asc = sorted(feed, false).filter(
        (r) =>
          !isTraining(r) &&
          !isUnknownRoom?.(r) &&
          !isAnomalousRV?.(r) &&
          safeGet(r, 'foreign') !== true &&
          tsOf(r) <= nowMs + 300000 /* DH1126D16-ZBR03 аномальный бой не мостит архив сессий */,
      ); // П24BL-NK01 чужие бои не своя сессия
      const sessions = [];
      let cur = [];
      for (const r of asc) {
        if (cur.length && tsOf(r) - tsOf(cur[cur.length - 1]) > gap) {
          sessions.push(cur);
          cur = [];
        }
        cur.push(r);
      }
      if (cur.length) sessions.push(cur);
      const totalSessions = sessions.length;
      const archive = sessions
        .map((rows) =>
          Object.assign(
            {
              startedAt: tsOf(rows[0]),
              endedAt: tsOf(rows[rows.length - 1]),
              // ПDH0519-AY12: регистровые варианты — один танк, список не режется молча.
              tanks: (() => {
                const seenT = new Map();
                for (const r of rows) {
                  const tn = safeGet(r, 'tankName');
                  if (typeof tn !== 'string' || !tn.trim()) continue;
                  const k = foldRu(tn.trim());
                  if (!seenT.has(k)) seenT.set(k, tn.trim());
                }
                return [...seenT.values()];
              })(),
              bestDamage: (() => {
                // ПBB-230: Math.max(...300k) — RangeError по стеку.
                let best = null;
                for (const r of rows) {
                  const v = num(safeGet(r, 'damage'));
                  // GU22-230: тот же физический кап, что у avgDamage.
                  if (
                    v != null &&
                    Number.isInteger(v) &&
                    v >= 0 &&
                    v <= 50000 && // П27GR-XO07
                    (best == null || v > best)
                  )
                    best = v;
                }
                return best;
              })(),
            },
            aggregate(rows, true),
          ),
        )
        .reverse()
        .slice(0, 30);
      // Ф51-A (buyer #40): total/truncated — полями страницы рядом
      // с rows, НЕ свойствами массива: IPC-валидатор state режет
      // лишние свойства массива и весь push (первый рендер умирал),
      // а structuredClone их всё равно теряет. CP17 сохранён.
      return { rows: archive, total: totalSessions, truncated: totalSessions > archive.length };
    }
    // Прежний API: чистый массив сессий без лишних свойств.
    function sessionArchive(feed, gapMs) {
      return sessionArchivePage(feed, gapMs).rows;
    }
    return { searchHistory, sessionArchive, sessionArchivePage };
  };
});
