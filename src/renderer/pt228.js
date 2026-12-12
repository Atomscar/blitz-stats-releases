// Blitz Stats 2.2.8, пакет ПТ: таблица техники (приказы пользователя
// 12 Dec 2026 08:48–08:55 CET). Единый чистый модуль main+renderer:
// реестр колонок таблицы танков, честные значения и дельты-пилюли по
// всем параметрам, нормализация выбора колонок, план точечной
// перерисовки строк и правила сохранения полей ввода при тике.
//
// Аудит доступных данных tanks/stats (all.* + top-level): battles,
// wins, losses, damage_dealt, damage_received, frags,
// survived_battles, win_and_survived, shots, hits, xp,
// capture_points, dropped_capture_points, spotted, battle_life_time
// (top-level, может отсутствовать при fields-откате),
// last_battle_time, mark_of_mastery. Больше API по танку не отдаёт:
// ассист/блок/кредиты по танку не публикуется — таких колонок нет,
// цифры не выдумываются.
//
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
  function numOrNull(v) {
    return isNum(v) ? v : null;
  }

  // type: count — тотал, пилюля = прирост за сессию;
  // avg — тотал/бои; pct — 100*тотал/бои; accuracy — 100*hits/shots;
  // ratio — num/den тоталов; kd — фраги/смерти; mastery — знак, без пилюли.
  // invert: рост параметра — плохо (поражения, смерти, полученный урон):
  // стрелка честно показывает направление, цвет — оценку.
  const COLUMNS = [
    { key: 'mastery', label: 'Знак', type: 'mastery', def: true },
    { key: 'battles', label: 'Бои', type: 'count', total: 'battles', ses: 'battles', def: true },
    { key: 'wins', label: 'Победы', type: 'count', total: 'wins', ses: 'wins', def: true },
    {
      key: 'losses',
      label: 'Поражения',
      type: 'count',
      total: 'losses',
      ses: 'stats.losses',
      invert: true,
    },
    {
      key: 'winrate',
      label: 'Винрейт',
      type: 'pct',
      total: 'wins',
      ses: 'wins',
      kind: 'pct',
      def: true,
    },
    {
      key: 'avgDamage',
      label: 'Ср. урон',
      type: 'avg',
      total: 'damage',
      ses: 'damage',
      round: true,
      def: true,
    },
    { key: 'damage', label: 'Урон всего', type: 'count', total: 'damage', ses: 'damage' },
    {
      key: 'avgDamageReceived',
      label: 'Ср. получ. урон',
      type: 'avg',
      total: 'damageReceived',
      ses: 'stats.damageReceived',
      round: true,
      invert: true,
    },
    {
      key: 'damageRatio',
      label: 'Коэф. урона',
      type: 'ratio',
      num: 'damage',
      den: 'damageReceived',
      sesNum: 'damage',
      sesDen: 'stats.damageReceived',
      kind: 'dec2',
    },
    { key: 'accuracy', label: 'Точность', type: 'accuracy', kind: 'pct', def: true },
    {
      key: 'survival',
      label: 'Выживаемость',
      type: 'pct',
      total: 'survived',
      ses: 'stats.survived',
      kind: 'pct',
      def: true,
    },
    {
      key: 'winSurvival',
      label: 'Победа+выжил',
      type: 'pct',
      total: 'winSurvived',
      ses: 'stats.winSurvived',
      kind: 'pct',
    },
    {
      key: 'avgXp',
      label: 'Ср. опыт',
      type: 'avg',
      total: 'xp',
      ses: 'stats.xp',
      round: true,
      def: true,
    },
    { key: 'xp', label: 'Опыт всего', type: 'count', total: 'xp', ses: 'stats.xp' },
    {
      key: 'fragsPerBattle',
      label: 'Фраги/бой',
      type: 'avg',
      total: 'frags',
      ses: 'stats.frags',
      kind: 'dec2',
    },
    { key: 'frags', label: 'Фраги всего', type: 'count', total: 'frags', ses: 'stats.frags' },
    { key: 'deaths', label: 'Смерти', type: 'deaths', invert: true },
    { key: 'kdRatio', label: 'Фраги/смерти', type: 'kd', kind: 'dec2' },
    {
      key: 'spottedPerBattle',
      label: 'Засвет/бой',
      type: 'avg',
      total: 'spotted',
      ses: 'stats.spotted',
      kind: 'dec2',
    },
    {
      key: 'spotted',
      label: 'Засвет всего',
      type: 'count',
      total: 'spotted',
      ses: 'stats.spotted',
    },
    {
      key: 'shotsPerBattle',
      label: 'Выстр./бой',
      type: 'avg',
      total: 'shots',
      ses: 'stats.shots',
      kind: 'dec2',
    },
    {
      key: 'capturePerBattle',
      label: 'Захват/бой',
      type: 'avg',
      total: 'capture',
      ses: 'stats.capture',
      kind: 'dec2',
    },
    {
      key: 'droppedPerBattle',
      label: 'Сброс/бой',
      type: 'avg',
      total: 'droppedCapture',
      ses: 'stats.droppedCapture',
      kind: 'dec2',
    },
    {
      key: 'avgBattleTime',
      label: 'Время боя',
      type: 'avg',
      total: 'battleTime',
      ses: 'stats.battleTime',
      kind: 'time',
      round: true,
    },
  ];
  const BY_KEY = {};
  for (const c of COLUMNS) BY_KEY[c.key] = c;
  const DEFAULT_COLUMNS = COLUMNS.filter((c) => c.def).map((c) => c.key);

  // Выбор колонок пользователя: только известные ключи, без дублей,
  // порядок — как в реестре (сетка не прыгает от порядка кликов).
  // Пустой/битый сохранённый набор — дефолт свежего store; явный
  // выбор пользователя не сбрасывается (миграция не нужна: ключа в
  // старом store нет — дефолт, ключ есть — уважаем как есть).
  function normalizeColumns(saved) {
    if (!Array.isArray(saved)) return DEFAULT_COLUMNS.slice();
    const wanted = new Set(saved.filter((k) => BY_KEY[k]));
    if (!wanted.size) return DEFAULT_COLUMNS.slice();
    return COLUMNS.filter((c) => wanted.has(c.key)).map((c) => c.key);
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
  const DETAIL_KEYS = [
    'losses',
    'damageReceived',
    'frags',
    'survived',
    'winSurvived',
    'shots',
    'hits',
    'xp',
    'capture',
    'droppedCapture',
    'spotted',
    'battleTime',
  ];
  function honestTotals(s) {
    const src = s || {};
    const battles = isNum(src.battles) ? src.battles : 0;
    const detailMissing = battles > 0 && !(isNum(src.xp) && src.xp > 0);
    const out = {
      battles,
      wins: isNum(src.wins) ? src.wins : null,
      damage: detailMissing ? null : numOrNull(src.damage),
      detailMissing,
    };
    for (const k of DETAIL_KEYS) out[k] = detailMissing ? null : numOrNull(src[k]);
    return out;
  }

  function sesVal(ses, path) {
    if (!ses || !path) return null;
    if (path.startsWith('stats.')) {
      const st = ses.stats || {};
      return numOrNull(st[path.slice(6)]);
    }
    return numOrNull(ses[path]);
  }

  // Значение колонки по тоталам; null = честное «—».
  function columnValue(col, t) {
    if (!col || !t) return null;
    const b = t.battles;
    switch (col.type) {
      case 'mastery':
        return null; // знак рисует renderer иконкой
      case 'count':
        return numOrNull(t[col.total]);
      case 'avg': {
        const total = numOrNull(t[col.total]);
        if (total == null || !b) return null;
        const v = total / b;
        return col.round ? Math.round(v) : Math.round(v * 100) / 100;
      }
      case 'pct': {
        const total = numOrNull(t[col.total]);
        if (total == null || !b) return null;
        return Math.round(((100 * total) / b) * 100) / 100;
      }
      case 'accuracy': {
        if (!isNum(t.shots) || t.shots <= 0 || !isNum(t.hits)) return null;
        return Math.round(((100 * t.hits) / t.shots) * 100) / 100;
      }
      case 'ratio': {
        const n = numOrNull(t[col.num]);
        const d = numOrNull(t[col.den]);
        if (n == null || d == null || d <= 0) return null;
        return Math.round((n / d) * 100) / 100;
      }
      case 'deaths': {
        if (!isNum(t.survived) || !b) return null;
        return b - t.survived;
      }
      case 'kd': {
        if (!isNum(t.frags) || !isNum(t.survived) || !b) return null;
        const deaths = b - t.survived;
        if (deaths <= 0) return null;
        return Math.round((t.frags / deaths) * 100) / 100;
      }
      default:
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
    if (!col || !t || !ses || !isNum(ses.battles) || ses.battles <= 0) return null;
    const baseB = t.battles - ses.battles;
    if (baseB < 0) return null; // сессия больше карьеры — противоречие, не выдумываем
    const kind = col.kind || 'int';
    const done = (v) => (isNum(v) ? { v, kind, invert: !!col.invert } : null);
    if (col.type === 'mastery') return null;
    if (col.type === 'count') {
      const d = sesVal(ses, col.ses);
      if (d == null || d < 0) return null;
      if (numOrNull(t[col.total]) == null && col.total !== 'battles') return null;
      return done(d);
    }
    if (baseB <= 0) return null; // новый танк: базы средних до сессии не было
    if (col.type === 'deaths') {
      const sesSurvived = sesVal(ses, 'stats.survived');
      if (sesSurvived == null || !isNum(t.survived)) return null;
      return done(ses.battles - sesSurvived);
    }
    // База тоталов на начало сессии.
    const base = { battles: baseB };
    const sub = (totalKey, sesPath) => {
      const cur = numOrNull(t[totalKey]);
      const d = sesVal(ses, sesPath);
      if (cur == null || d == null || d < 0 || cur - d < 0) return false;
      base[totalKey] = cur - d;
      return true;
    };
    if (col.type === 'avg' || col.type === 'pct') {
      if (!sub(col.total, col.ses)) return null;
    } else if (col.type === 'accuracy') {
      if (!sub('shots', 'stats.shots') || !sub('hits', 'stats.hits')) return null;
      if (base.shots <= 0) return null;
    } else if (col.type === 'ratio') {
      if (!sub(col.num, col.sesNum) || !sub(col.den, col.sesDen)) return null;
      if (base[col.den] <= 0) return null;
    } else if (col.type === 'kd') {
      if (!sub('frags', 'stats.frags') || !sub('survived', 'stats.survived')) return null;
      if (baseB - base.survived <= 0) return null;
    } else return null;
    const cur = columnValue(col, t);
    const before = columnValue(col, base);
    if (cur == null || before == null) return null;
    return done(Math.round((cur - before) * 100) / 100);
  }

  // План точечной перерисовки строк таблицы: oldRows/newRows —
  // [{id, html}]. structural=true — состав/порядок строк изменился,
  // нужен полный рендер; иначе changed — id строк, чья разметка
  // реально изменилась (тик без изменений = пустой список = 0
  // перерисовок строк).
  function patchPlan(oldRows, newRows) {
    const a = Array.isArray(oldRows) ? oldRows : [];
    const b = Array.isArray(newRows) ? newRows : [];
    if (a.length !== b.length) return { structural: true, changed: [] };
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
    if (!desc?.id) return false;
    const tag = String(desc.tag || '').toUpperCase();
    if (tag === 'SELECT' || tag === 'TEXTAREA') return true;
    if (tag !== 'INPUT') return false;
    const type = String(desc.type || 'text').toLowerCase();
    return !['password', 'file', 'hidden', 'submit', 'button', 'image', 'reset'].includes(type);
  }

  return {
    COLUMNS,
    BY_KEY,
    DEFAULT_COLUMNS,
    DETAIL_KEYS,
    normalizeColumns,
    honestTotals,
    columnValue,
    columnDelta,
    patchPlan,
    shouldPreserveField,
    isNum,
  };
});
