// Blitz Stats 2.2.8, пакет ПТ: таблица техники (приказы пользователя 12 Dec 2026 08:48–08:55 CET). Единый чистый модуль main+renderer: реестр колонок таблицы танков, честные значения и дельты-пилюли по всем параметрам, нормализация выбора колонок, план точечной
// перерисовки строк и правила сохранения полей ввода при тике.  Аудит доступных данных tanks/stats (all.* + top-level): battles, wins, losses, damage_dealt, damage_received, frags, survived_battles, win_and_survived, shots, hits, xp, capture_points, dropped_capture_points, spotted, battle_life_time
// (top-level, может отсутствовать при fields-откате), last_battle_time, mark_of_mastery. Больше API по танку не отдаёт: ассист/блок/кредиты по танку не публикуется — таких колонок нет, цифры не выдумываются.
// База дельт одна и честная: начало текущей сессии (sessionTanks —
// дифф тоталов танка с начала отслеживания). Нет сессии/танк в сессии
// не играл — пилюль нет. Новый танк (базы до сессии не было) — только
// счётчики прироста, без дельт средних/процентов.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Pt228 = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  function isNum(v) {
    return typeof v === 'number' && Number.isFinite(v);
  }
  // ПBA-230: тоталы API — целые неотрицательные счётчики; отрицательное/ дробное/не-число = битые данные, честный null («—»), не цифра.
  function countOrNull(v) {
    const n =
      typeof v === 'string' && /^\+?\d+(?:\.(?:0|00|0{4,}))?$/.test(v.trim())
        ? Number(v.trim())
        : v; /* DH1846D16-ZGT01 строковый счётчик синка — тот же факт, как зал славы и трекер знаков; дробный и мусор — null */
    return isNum(n) && n >= 0 && Number.isSafeInteger(n) ? n : null;
  }
  // П28ML28-ML03: бросающий геттер/Proxy — поле отсутствует, не throw
  // (класс HZ28 соседних модулей); битый store таблицу не роняет.
  function safeGet(o, k) {
    try {
      return o == null ? undefined : o[k];
    } catch (_e) {
      void _e;
      return undefined;
    }
  }
  // П28ML28-ML02: бои танка и под-счётчики боёв не выше карьерного
  // физического капа 1e6 (quests/coach/product-aggregates): 1e308
  // боёв/побед — не факт и не максимум сортировки, честный null.
  function battlesOrNull(v) {
    const n = countOrNull(v);
    return n != null && n <= 1000000 ? n : null;
  }
  function totalOrNull(key, v) {
    return ['battles', 'wins', 'losses', 'survived', 'winSurvived'].includes(key)
      ? battlesOrNull(v)
      : countOrNull(v);
  }
  function deepFreeze(v) {
    if (v && typeof v === 'object') {
      for (const k of Object.keys(v)) deepFreeze(v[k]);
      Object.freeze(v);
    }
    return v;
  }

  // type: count — тотал, пилюля = прирост за сессию; avg — тотал/бои; pct — 100*тотал/бои; accuracy — 100*hits/shots;
  // ratio — num/den тоталов; kd — фраги/смерти; mastery — знак, без пилюли.
  // invert: рост параметра — плохо (поражения, смерти, полученный урон):
  // стрелка честно показывает направление, цвет — оценку.
  // biome-ignore format: реестр одной строкой на колонку (лимит 600 строк модуля)
  const COLUMNS = [
    { key: 'mastery', label: 'Знак', type: 'mastery', def: true },
    { key: 'battles', label: 'Бои', type: 'count', total: 'battles', ses: 'battles', def: true },
    { key: 'wins', label: 'Победы', type: 'count', total: 'wins', ses: 'wins', def: true },
    { key: 'losses', label: 'Поражения', type: 'count', total: 'losses', ses: 'stats.losses', invert: true },
    { key: 'winrate', label: 'Винрейт', type: 'pct', total: 'wins', ses: 'wins', kind: 'pct', def: true },
    { key: 'avgDamage', label: 'Ср. урон', type: 'avg', total: 'damage', ses: 'damage', round: true, def: true },
    { key: 'damage', label: 'Урон всего', type: 'count', total: 'damage', ses: 'damage' },
    { key: 'avgDamageReceived', label: 'Ср. получ. урон', type: 'avg', total: 'damageReceived', ses: 'stats.damageReceived', round: true, invert: true },
    { key: 'damageRatio', label: 'Коэф. урона', type: 'ratio', num: 'damage', den: 'damageReceived', sesNum: 'damage', sesDen: 'stats.damageReceived', kind: 'dec2' },
    { key: 'accuracy', label: 'Точность', type: 'accuracy', kind: 'pct', def: true },
    { key: 'survival', label: 'Выживаемость', type: 'pct', total: 'survived', ses: 'stats.survived', kind: 'pct', def: true },
    { key: 'winSurvival', label: 'Победа+выжил', type: 'pct', total: 'winSurvived', ses: 'stats.winSurvived', kind: 'pct' },
    { key: 'avgXp', label: 'Ср. опыт', type: 'avg', total: 'xp', ses: 'stats.xp', round: true, def: true },
    { key: 'xp', label: 'Опыт всего', type: 'count', total: 'xp', ses: 'stats.xp' },
    { key: 'fragsPerBattle', label: 'Фраги/бой', type: 'avg', total: 'frags', ses: 'stats.frags', kind: 'dec2' },
    { key: 'frags', label: 'Фраги всего', type: 'count', total: 'frags', ses: 'stats.frags' },
    { key: 'deaths', label: 'Смерти', type: 'deaths', invert: true },
    { key: 'kdRatio', label: 'Фраги/смерти', type: 'kd', kind: 'dec2' },
    { key: 'spottedPerBattle', label: 'Засвет/бой', type: 'avg', total: 'spotted', ses: 'stats.spotted', kind: 'dec2' },
    { key: 'spotted', label: 'Засвет всего', type: 'count', total: 'spotted', ses: 'stats.spotted' },
    { key: 'shotsPerBattle', label: 'Выстр./бой', type: 'avg', total: 'shots', ses: 'stats.shots', kind: 'dec2' },
    { key: 'capturePerBattle', label: 'Захват/бой', type: 'avg', total: 'capture', ses: 'stats.capture', kind: 'dec2' },
    { key: 'droppedPerBattle', label: 'Сброс/бой', type: 'avg', total: 'droppedCapture', ses: 'stats.droppedCapture', kind: 'dec2' },
    { key: 'avgBattleTime', label: 'Время боя', type: 'avg', total: 'battleTime', ses: 'stats.battleTime', kind: 'time', round: true },
  ];
  const BY_KEY = Object.create(null); // ПBA-230: 'toString'/'__proto__' не колонки
  for (const c of COLUMNS) BY_KEY[c.key] = c;
  // Ключ колонки из сохранённого набора канонизируется как токены
  // фильтра танков: регистр, пробелы по краям и разделители внутри
  // (' Battles ', 'WINRATE', 'avg_damage') — та же колонка реестра,
  // а не повод молча заменить выбор пользователя дефолтом.
  const BY_KEY_CANON = Object.create(null);
  for (const c of COLUMNS) BY_KEY_CANON[c.key.toLowerCase().replace(/[\s_-]+/g, '')] = c.key;
  function canonColumnKey(k) {
    if (typeof k !== 'string') return null;
    return (
      BY_KEY_CANON[
        k
          .trim()
          .toLowerCase()
          .replace(/[\s_-]+/g, '')
      ] || null
    );
  }
  const DEFAULT_COLUMNS = COLUMNS.filter((c) => c.def).map((c) => c.key);

  // Выбор колонок пользователя: только известные ключи, без дублей,
  // порядок — как в реестре (сетка не прыгает от порядка кликов).
  // Пустой/битый сохранённый набор — дефолт свежего store; явный
  // выбор пользователя не сбрасывается (миграция не нужна: ключа в
  // старом store нет — дефолт, ключ есть — уважаем как есть).
  function normalizeColumns(saved) {
    // П28ML28-ML03: элемент с бросающим toString не колонка; скан
    // входа капится, Proxy-массив — дефолт свежего store, не throw.
    try {
      if (!Array.isArray(saved)) return DEFAULT_COLUMNS.slice();
      const len = safeGet(saved, 'length');
      const wanted = new Set();
      const scan = typeof len === 'number' && len > 0 ? Math.min(len, 100000) : 0;
      for (let i = 0; i < scan; i++) {
        const k = safeGet(saved, i);
        const ck = canonColumnKey(k);
        if (ck) wanted.add(ck);
      }
      if (!wanted.size) return DEFAULT_COLUMNS.slice();
      return COLUMNS.filter((c) => wanted.has(c.key)).map((c) => c.key);
    } catch (_e) {
      void _e;
      return DEFAULT_COLUMNS.slice();
    }
  }

  // Честная строка техники из тоталов tanks/stats (main). Причина
  // ложных данных со скриншота пользователя: у части танков API отдаёт
  // только бои/победы (fields-откат до MIN при INVALID_FIELDS либо
  // танк без детальных счётчиков), а старый код подставлял 0 в тоталы:
  // ср. урон/точность/опыт честно падали в «—», а выживаемость
  // считалась 100*0/бои = ложные 0,00%. Правило: бои > 0, но опыта
  // нет/0 (опыт за бой всегда > 0) — детальных счётчиков нет вообще:
  // все детальные тоталы = null, производные = null («—»), флаг
  // detailMissing для честной подписи. Деталь есть, а выживаний
  // реально 0 — настоящие 0,00% остаются.
  // biome-ignore format: компактно (лимит 600 строк модуля)
  const DETAIL_KEYS = ['losses', 'damageReceived', 'frags', 'survived', 'winSurvived', 'shots', 'hits', 'xp', 'capture', 'droppedCapture', 'spotted', 'battleTime'];
  function honestTotals(s) {
    const src = s && typeof s === 'object' ? s : {};
    const battles = battlesOrNull(safeGet(src, 'battles')); // П28ML28-ML02/ML03 // П28JS-KD05: неизвестные бои — null («—»), не выдуманный 0
    // CY05-230: xp=0/отсутствует при известных остальных счётчиках — не
    // «деталей нет»: известные показываются, «—» только у отсутствующих.
    // detailMissing — когда ни одного детального счётчика > 0 не отдано.
    const detailMissing =
      battles > 0 &&
      !(countOrNull(safeGet(src, 'damage')) > 0) &&
      !DETAIL_KEYS.some((k) => countOrNull(safeGet(src, k)) > 0);
    const out = {
      battles,
      wins: battlesOrNull(safeGet(src, 'wins')),
      damage: detailMissing ? null : countOrNull(safeGet(src, 'damage')),
      detailMissing,
    };
    for (const k of DETAIL_KEYS) out[k] = detailMissing ? null : totalOrNull(k, safeGet(src, k));
    // FW-230: под-счётчик больше боёв — противоречие, честный null,
    // а не «0 боёв, 5 побед». Победы+поражения тоже не больше боёв.
    if (out.wins != null && out.wins > battles) out.wins = null;
    for (const k of ['losses', 'survived', 'winSurvived']) {
      if (out[k] != null && out[k] > battles) out[k] = null;
    }
    if (out.wins != null && out.losses != null && out.wins + out.losses > battles) {
      out.wins = null;
      out.losses = null;
    }
    if (out.hits != null && out.shots != null && out.hits > out.shots) out.hits = null;
    // DH1634-KQ02 + П28JS-KD05: 0/неизвестные бои + положительный тотал — противоречие, null.
    if (battles == null || battles === 0) {
      if (out.damage > 0) out.damage = null;
      for (const k of DETAIL_KEYS) if (out[k] > 0) out[k] = null;
    }
    // GT16 + QC2359: пересечение побед и выживаний — не выше каждого
    // и не ниже wins+survived-battles, иначе честный null.
    if (out.winSurvived != null && ((out.wins != null && out.winSurvived > out.wins) || (out.survived != null && out.winSurvived > out.survived) || (battles != null && out.wins != null && out.survived != null && out.winSurvived < out.wins + out.survived - battles))) out.winSurvived = null; // biome-ignore format: лимит 600 строк
    return out;
  }

  function sesVal(ses, path) {
    if (!ses || !path) return null;
    if (path.startsWith('stats.')) {
      const key = path.slice(6);
      return totalOrNull(key, safeGet(safeGet(ses, 'stats') || {}, key));
    }
    return totalOrNull(path, safeGet(ses, path));
  }

  // Значение колонки по тоталам; null = честное «—». ПBA-230:
  // противоречивые тоталы (wins>battles, hits>shots, survived>battles,
  // отрицательные) — null, а не 120%/150%/отрицательные смерти.
  // raw — без округления (для дельт), columnValue округляет к показу.
  // П25CX-QV02: физический кап тотала на бой — один на средние,
  // тоталы, KD и коэффициент (раньше только средние: тотал 1e9 за
  // 10 боёв печатался фактом и максимумом сортировки).
  const TOTAL_CAPS = {
    damage: 20000,
    damageReceived: 20000,
    xp: 10000,
    frags: 14, // DH1746D16-ZFZ03
    spotted: 7,
    shots: 10000,
    hits: 10000,
    capture: 100,
    droppedCapture: 100,
    battleTime: 3600,
  };
  // ПDH0206D16-TO01: физический кап урона боя — 50000, тотал урона
  // ограничен max(20000*бои, 50000), как топ танков (ML07): честные
  // 30000 за 1 бой не прячутся в «—» средним/тоталом/коэффициентом.
  const overCap = (key, total, b) =>
    total != null &&
    b != null &&
    b > 0 &&
    TOTAL_CAPS[key] != null &&
    total > (key === 'damage' ? Math.max(TOTAL_CAPS[key] * b, 50000) : TOTAL_CAPS[key] * b);
  // П25CX-QV01: победы+поражения больше боёв — противоречие в самой
  // колонке, а не только в honestTotals загрузки (строки store/импорта
  // идут в columnValue напрямую).
  const winsLossesBroken = (t, b) => {
    const w = battlesOrNull(safeGet(t, 'wins'));
    const l = battlesOrNull(safeGet(t, 'losses'));
    return b != null && w != null && l != null && w + l > b;
  };
  function rawColumnValue(col, t) {
    if (!col || !t || typeof t !== 'object') return null;
    const b = battlesOrNull(safeGet(t, 'battles')); // П28ML28-ML02
    switch (col.type) {
      case 'mastery':
        return null; // знак рисует renderer иконкой
      case 'count': {
        const total = totalOrNull(col.total, safeGet(t, col.total));
        // П27GK-XJ02: бои неизвестны — тотал не факт («—»), как средние.
        if (b == null && col.total !== 'battles') return null;
        // FXR10-230: под-счётчик больше боёв — null и без honestTotals.
        if (
          total != null &&
          b != null &&
          ['wins', 'losses', 'survived', 'winSurvived'].includes(col.total) &&
          total > b
        )
          return null;
        // DH1634-KQ02: тотал без единого боя — не факт.
        if (total != null && b === 0 && col.total !== 'battles' && total > 0) return null;
        if ((col.total === 'wins' || col.total === 'losses') && winsLossesBroken(t, b)) return null; // П25CX-QV01
        if (overCap(col.total, total, b)) return null; // П25CX-QV02
        return total;
      }
      case 'avg': {
        const total = totalOrNull(col.total, safeGet(t, col.total));
        if (total == null || !b) return null;
        const avg = total / b;
        // DH1634-KQ01 + П25CX-QV02: кап среднего — тот же TOTAL_CAPS.
        return overCap(col.total, total, b) ? null : avg;
      }
      case 'pct': {
        const total = totalOrNull(col.total, safeGet(t, col.total));
        if (total == null || !b || total > b) return null;
        if (col.total === 'wins' && winsLossesBroken(t, b)) return null; // П25CX-QV01
        if (col.total === 'winSurvived') {
          const w = battlesOrNull(safeGet(t, 'wins'));
          const sv = battlesOrNull(safeGet(t, 'survived'));
          if ((w != null && total > w) || (sv != null && total > sv)) return null;
          // QC2359: ниже wins+survived-battles пересечение невозможно.
          if (w != null && sv != null && total < w + sv - b) return null;
        }
        return (100 * total) / b;
      }
      case 'accuracy': {
        const shots = countOrNull(safeGet(t, 'shots'));
        const hits = countOrNull(safeGet(t, 'hits'));
        // П25CX-QV01/QV02: 0 боёв при выстрелах — противоречие, как
        // у ratio/kd; выстрелы/попадания сверх капа на бой — тоже.
        if (!shots || hits == null || hits > shots || !b) return null; // П27GK-XJ02: точность без известных боёв — не факт
        if (overCap('shots', shots, b) || overCap('hits', hits, b)) return null;
        return (100 * hits) / shots;
      }
      case 'ratio': {
        const n = countOrNull(safeGet(t, col.num));
        const d = countOrNull(safeGet(t, col.den));
        // DH1609-JZ04: без боёв тоталы — противоречие, не Infinity и
        // не конечный коэффициент (гейт как у avg/pct/deaths/kd).
        if (n == null || d == null || !b) return null;
        if (overCap(col.num, n, b) || overCap(col.den, d, b)) return null; // П25CX-QV02
        // DH1559-JT03: нулевой знаменатель при положительном числителе —
        // лучшее значение (Infinity, показ «∞», сортировка максимумом),
        // а не null-дно; 0/0 — честный ноль числителя.
        if (d === 0) return b === 0 ? null : n > 0 ? Infinity : 0; // DH1609-JZ04: 0 боёв — противоречие, не максимум
        return n / d;
      }
      case 'deaths': {
        const survived = battlesOrNull(safeGet(t, 'survived'));
        if (survived == null || !b || survived > b) return null;
        return b - survived;
      }
      case 'kd': {
        const frags = countOrNull(safeGet(t, 'frags'));
        const survived = battlesOrNull(safeGet(t, 'survived'));
        if (frags == null || survived == null || !b || survived > b) return null;
        if (overCap('frags', frags, b)) return null; // П25CX-QV02
        const deaths = b - survived;
        // DH1559-JT03: ни разу не умирал — KD лучший (Infinity/«∞»),
        // а не «—» и дно сортировки; фрагов нет — честный ноль.
        if (deaths <= 0) return frags > 0 ? Infinity : 0;
        return frags / deaths;
      }
      default:
        return null;
    }
  }
  function columnValue(col, t) {
    // DH0804-BK09: истинное значение без округления — сортировка различает
    // 61,954 и 61,951; показ округляет сам (pct/fmt/dec2 в рендерере).
    // П28ML28-ML03: бросающий геттер колонки/строки — честный null.
    try {
      return rawColumnValue(col, t);
    } catch (_e) {
      void _e;
      return null;
    }
  }

  // Дельта колонки за сессию. ses — строка sessionTanks танка
  // ({battles, wins, damage, stats:{...}}) или null. Возвращает
  // {v, kind, invert} или null (базы нет — пилюли нет).
  // Средние/проценты: текущее значение минус значение на начало
  // сессии, база пересчитана из тоталов минус сессионный прирост —
  // сверяется с базой тестом на известных значениях.
  function columnDelta(col, t, ses) {
    // П28ML28-ML03: бросающий геттер сессии/строки/колонки — пилюли нет.
    try {
      return columnDeltaInner(col, t, ses);
    } catch (_e) {
      void _e;
      return null;
    }
  }
  function columnDeltaInner(col, t, ses) {
    const sesB = ses ? battlesOrNull(safeGet(ses, 'battles')) : null;
    const tB = t ? battlesOrNull(safeGet(t, 'battles')) : null;
    if (!col || !t || !ses || !sesB) return null;
    if (tB == null) return null;
    const baseB = tB - sesB;
    if (baseB < 0) return null; // сессия больше карьеры — противоречие, не выдумываем
    const kind = col.kind || 'int';
    // П25CK-PK06: прирост сессии ограничен физическим капом на бой
    // (тот же класс, что AVG_CAPS средних KQ01): 2e9 урона за 1 бой —
    // невозможные данные, пилюли нет, а не «+2 000 000 000».
    const SES_CAPS = {
      damage: 20000,
      damageReceived: 20000,
      xp: 10000,
      frags: 14, // DH1746D16-ZFZ03
      spotted: 7,
      shots: 10000,
      hits: 10000,
      capture: 100,
      droppedCapture: 100,
      battleTime: 3600,
      survived: 1,
      winSurvived: 1,
      wins: 1,
      losses: 1,
    };
    // ПDH0206D16-TO01: прирост урона сессии — тот же пол 50000.
    const sesCapOk = (totalKey, d) =>
      SES_CAPS[totalKey] == null ||
      d <=
        (totalKey === 'damage'
          ? Math.max(SES_CAPS[totalKey] * sesB, 50000)
          : SES_CAPS[totalKey] * sesB);
    const done = (v) => (isNum(v) ? { v, kind, invert: !!col.invert } : null);
    if (col.type === 'mastery') return null;
    if (col.type === 'count') {
      const d = sesVal(ses, col.ses);
      if (d == null) return null;
      const total = totalOrNull(col.total, safeGet(t, col.total));
      // ПBA-230: прирост сессии не может превышать карьерный тотал.
      if (total == null || d > total || !sesCapOk(col.total, d)) return null;
      // ПCX2-230: победы/поражения/бои сессии не больше боёв сессии.
      if (['wins', 'losses', 'battles'].includes(col.key) && d > sesB) return null;
      return done(d);
    }
    // GT17: смерти — счётчик прироста, как count: новый танк тоже даёт пилюлю.
    if (col.type === 'deaths') {
      const sesSurvived = sesVal(ses, 'stats.survived');
      const survived = battlesOrNull(safeGet(t, 'survived'));
      if (sesSurvived == null || survived == null) return null;
      if (sesSurvived > sesB || survived > tB || sesSurvived > survived) return null;
      const sesDeaths = sesB - sesSurvived;
      if (sesDeaths > tB - survived) return null;
      return done(sesDeaths);
    }
    if (baseB <= 0) return null; // новый танк: базы средних до сессии не было
    // База тоталов на начало сессии.
    const base = { battles: baseB };
    const sub = (totalKey, sesPath) => {
      const cur = totalOrNull(totalKey, safeGet(t, totalKey));
      const d = sesVal(ses, sesPath);
      if (cur == null || d == null || cur - d < 0 || !sesCapOk(totalKey, d)) return false;
      base[totalKey] = cur - d;
      return true;
    };
    if (col.type === 'avg' || col.type === 'pct') {
      if (!sub(col.total, col.ses)) return null;
      // ПBA-230: сессионный под-счётчик не больше боёв сессии (11 побед / 10 боёв).
      if (col.type === 'pct' && sesVal(ses, col.ses) > sesB) return null;
      // П27GK-XJ03: победа+выжил сессии — подмножество побед и выживаний сессии.
      if (col.type === 'pct' && col.total === 'winSurvived') {
        const sesWs = sesVal(ses, col.ses);
        const sesWins = battlesOrNull(safeGet(ses, 'wins'));
        const sesSurv = sesVal(ses, 'stats.survived');
        if ((sesWins != null && sesWs > sesWins) || (sesSurv != null && sesWs > sesSurv))
          return null;
        // QC2359: сессия и база ниже нижней границы пересечения — пилюли нет.
        if (sesWins != null && sesSurv != null && sesWs < sesWins + sesSurv - sesB) return null;
        const curWins = battlesOrNull(safeGet(t, 'wins'));
        const curSurv = battlesOrNull(safeGet(t, 'survived'));
        if (sesWins != null && sesSurv != null && curWins != null && curSurv != null && base.winSurvived < curWins - sesWins + (curSurv - sesSurv) - baseB) return null; // biome-ignore format: лимит 600 строк
      }
    } else if (col.type === 'accuracy') {
      if (!sub('shots', 'stats.shots') || !sub('hits', 'stats.hits')) return null;
      if (base.shots <= 0) return null;
      // ПEZ5-230: сессия без выстрелов — пилюли нет, не дельта 0.
      if (!(sesVal(ses, 'stats.shots') > 0)) return null;
      if (sesVal(ses, 'stats.hits') > sesVal(ses, 'stats.shots')) return null;
    } else if (col.type === 'ratio') {
      if (!sub(col.num, col.sesNum) || !sub(col.den, col.sesDen)) return null;
      if (base[col.den] <= 0) return null;
    } else if (col.type === 'kd') {
      if (!sub('frags', 'stats.frags') || !sub('survived', 'stats.survived')) return null;
      if (sesVal(ses, 'stats.survived') > sesB) return null;
      if (baseB - base.survived <= 0) return null;
    } else return null;
    // ПBA-230: дельта из сырых тоталов, округление только к показу
    // (истинные +0,02 ср. урона не превращаются в пилюлю +1).
    const cur = rawColumnValue(col, t);
    const before = rawColumnValue(col, base);
    if (cur == null || before == null) return null;
    const rawDelta = cur - before;
    /* П27IQ-ZH02: симметричное округление знака: -0,125 даёт -0,13,
       как +0,125 даёт +0,13 (Math.round отрицательные тянет к нулю). */
    const decSS = Math.abs(rawDelta).toFixed(10),
      dotSS = decSS.indexOf('.');
    let hunSS = Number(decSS.slice(0, dotSS)) * 100 + Number(decSS.slice(dotSS + 1, dotSS + 3));
    if (decSS[dotSS + 3] >= '5') hunSS += 1;
    let deltaV = (rawDelta < 0 ? -hunSS : hunSS) / 100; // П29SS29-SS02 точная половина 1,025 -> 1,03 симметрично
    // П25CK-PK01: неполный числитель не округляется в ровно ±100
    // (класс FP04/GU03, как deltaPillHtml): 99,998 — это 99,99, не 100.
    if (
      (col.type === 'pct' || col.type === 'accuracy') &&
      Math.abs(deltaV) >= 100 &&
      Math.abs(rawDelta) < 100
    )
      deltaV = rawDelta < 0 ? -99.99 : 99.99;
    return done(deltaV);
  }

  // План точечной перерисовки строк таблицы: oldRows/newRows —
  // [{id, html}]. structural=true — состав/порядок строк изменился,
  // нужен полный рендер; иначе changed — id строк, чья разметка
  // реально изменилась (тик без изменений = пустой список = 0
  // перерисовок строк).
  function patchPlan(oldRows, newRows) {
    // FXR11-230: бросающий getter id/html — structural, не исключение.
    try {
      return patchPlanInner(oldRows, newRows);
    } catch (_e) {
      void _e;
      return { structural: true, changed: [] };
    }
  }
  function patchPlanInner(oldRows, newRows) {
    const a = Array.isArray(oldRows) ? oldRows : [];
    const b = Array.isArray(newRows) ? newRows : [];
    if (a.length !== b.length) return { structural: true, changed: [] };
    // ПBA-230: null-строка / без id / дубль id — полный рендер, не crash
    // и не патч не той строки.
    const seen = new Set();
    for (const rows of [a, b]) {
      seen.clear();
      for (const r of rows) {
        if (!r || typeof r !== 'object' || r.id == null || seen.has(String(r.id))) {
          return { structural: true, changed: [] };
        }
        seen.add(String(r.id));
      }
    }
    const changed = [];
    for (let i = 0; i < a.length; i++) {
      if (String(a[i].id) !== String(b[i].id)) return { structural: true, changed: [] };
      if (a[i].html !== b[i].html) changed.push(b[i].id);
    }
    return { structural: false, changed };
  }

  // Какие поля ввода переживают перерисовку по тику 1 с (аудит ПТ п.6):
  // select/textarea/текст/число/диапазон/галочка с id — да; пароли —
  // никогда (введённый ключ не воскресает в DOM после сохранения и не
  // живёт дольше нужного), file/hidden — нет смысла, без id — не
  // адресуются надёжно.
  function shouldPreserveField(desc) {
    // П28ML28-ML03: бросающий геттер описания — поле не сохраняется.
    try {
      return shouldPreserveFieldInner(desc);
    } catch (_e) {
      void _e;
      return false;
    }
  }
  function shouldPreserveFieldInner(desc) {
    // ПEZ5-230: id из пробелов не адресуется; секреты (ключ/OTP/пароль
    // по autocomplete/id/name) не переживают перерисовку даже type=text.
    if (!desc?.id || !String(desc.id).trim()) return false;
    const secretHint = [desc.id, desc.name, desc.autocomplete]
      .map((v) => String(v || ''))
      .join(' ');
    if (
      /one[-_ ]?time|current-password|new-password|api[-_ ]?key|licen[cs]e[-_ ]?key|password|passwd|passphrase|secret|token|otp/i.test(
        secretHint,
      )
    )
      return false;
    // FW-230: wgKey/authCode/key — секреты по сегментам имени
    // (camelCase и разделители), а hotkey/monkey — не секреты.
    const segments = secretHint
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
    const SECRET_SEGMENTS = new Set([
      'key',
      'auth',
      'code',
      'credential',
      'credentials',
      'pin',
      // FXR09-230: платёжные/seed секреты по сегментам имени.
      'csc',
      'cvv',
      'cvv2', // GT18
      'pwd',
      'passphrase',
      'cvc',
      'seed',
      'mnemonic',
      'cookie', // KX21-230: xCookieValue/myBearer не переживают перерисовку
      'bearer',
      'jwt',
    ]);
    if (segments.some((s) => SECRET_SEGMENTS.has(s))) return false;
    const joined = segments.join('');
    if (
      /(wgkey|apikey|authcode|licensekey|licencekey|privatekey|secretkey|accesskey|ccnumber|cccsc|ccexp|creditcard|cardnumber|seedphrase|sessionid|passphrase)/.test(
        joined,
      )
    )
      return false;
    const tag = String(desc.tag || '')
      .trim()
      .toUpperCase();
    if (tag === 'SELECT' || tag === 'TEXTAREA') return true;
    if (tag !== 'INPUT') return false;
    const type = String(desc.type || 'text')
      .trim()
      .toLowerCase();
    return !['password', 'file', 'hidden', 'submit', 'button', 'image', 'reset'].includes(type);
  }

  deepFreeze(COLUMNS);
  deepFreeze(BY_KEY);
  deepFreeze(DEFAULT_COLUMNS);
  deepFreeze(DETAIL_KEYS);
  return {
    COLUMNS,
    BY_KEY,
    DEFAULT_COLUMNS,
    DETAIL_KEYS,
    normalizeColumns,
    canonColumnKey,
    honestTotals,
    columnValue,
    columnDelta,
    patchPlan,
    shouldPreserveField,
    isNum,
  };
});
