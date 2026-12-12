// Blitz Stats — свои достижения/квесты (идея №13).
// Свои значки за вехи внутри трекера — НЕ знаки классности WG
// («Мастер» и т.п.), свой стиль и свои названия, чтобы не путать.
// Всё считается из уже имеющихся данных: карьера, сессия, топ танков.
// Чистые функции: evaluateQuests(data) -> [{id, title, desc, icon, done, progress, target, unlockedAt}]
// Хранение прогресса — в store (см. WIRING): {questId: ISO-дата открытия}.

function num(v) {
  // ПСР229: строгий целый счётчик >= 0; строка/bool/дробь — 0 прогресса.
  // ПФАЗ230: 1e308 — невозможный счётчик, не прогресс квеста.
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0;
}
function pct(v) {
  // >100 — невозможное, не кламп-в-открытие.
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100 ? v : null;
}
function sessionList(d) {
  const list = Array.isArray(d && d.sessionBattles) ? d.sessionBattles : [];
  // Валидный бой сессии: объект с исходом или уроном; null/мусор
  // марафон не открывает.
  return list.filter(
    (b) =>
      b &&
      typeof b === 'object' &&
      !Array.isArray(b) &&
      (typeof b.win === 'boolean' ||
        b.result === 'win' ||
        b.result === 'loss' ||
        b.result === 'draw' ||
        (typeof b.damage === 'number' && Number.isInteger(b.damage) && b.damage >= 0)),
  );
}

function careerAll(data) {
  const c = (data && data.career) || {};
  const a = c.all || c; // main хранит career как {all:{...}} или плоский объект
  // 2.2.7: buildCareer НЕ даёт полей `battles` / `max_damage` / `max_frags` /
  // `survived_battles` / `shots` / `hits` — у карьеры есть totalBattles,
  // recordDamage / recordFrags, survival и hitRate (уже в процентах).
  // Нормализуем здесь, чтобы прогресс квестов считался из карьерного
  // итога, а не из несуществующих полей (иначе все квесты на бои — 0).
  const battles = num(
    a.totalBattles != null
      ? a.totalBattles
      : a.regularBattles != null
        ? a.regularBattles
        : a.battles,
  );
  const survived =
    a.survived_battles != null
      ? num(a.survived_battles) <= battles
        ? num(a.survived_battles)
        : 0
      : pct(a.survival) != null
        ? Math.round((battles * pct(a.survival)) / 100)
        : 0;
  return {
    battles: battles,
    wins: num(a.wins),
    max_damage: num(a.recordDamage != null ? a.recordDamage : a.max_damage),
    max_frags: num(a.recordFrags != null ? a.recordFrags : a.max_frags),
    survived_battles: survived,
    shots: num(a.shots),
    hits: num(a.hits),
    survivalPct: a.survival != null ? pct(a.survival) : null,
    hitRatePct: a.hitRate != null ? pct(a.hitRate) : null,
    lastBattleTime: a.lastBattleTime,
  };
}

function winStreak(battles) {
  let best = 0,
    cur = 0;
  // ПФАЗ230: не-массив — серия 0, не throw на битом store.
  (Array.isArray(battles) ? battles : []).forEach((b) => {
    if (b && b.win === true) {
      cur++;
      if (cur > best) best = cur;
    } else cur = 0;
  });
  return best;
}

function maxField(battles, field) {
  let m = 0;
  (Array.isArray(battles) ? battles : []).forEach((b) => {
    const v = num(b && b[field]);
    if (v > m) m = v;
  });
  return m;
}

const QUESTS = [
  {
    id: 'battles-100',
    icon: '◆',
    title: 'Первая сотня',
    desc: '100 боёв всего',
    target: 100,
    progress: (d) => num(careerAll(d).battles),
  },
  {
    id: 'battles-1000',
    icon: '◆',
    title: 'Тысячник',
    desc: '1 000 боёв всего',
    target: 1000,
    progress: (d) => num(careerAll(d).battles),
  },
  {
    id: 'battles-10000',
    icon: '◆',
    title: 'Ветеран',
    desc: '10 000 боёв всего',
    target: 10000,
    progress: (d) => num(careerAll(d).battles),
  },
  {
    id: 'battles-25000',
    icon: '◆',
    title: 'Легенда ангара',
    desc: '25 000 боёв всего',
    target: 25000,
    progress: (d) => num(careerAll(d).battles),
  },
  {
    id: 'tank-100',
    icon: '▣',
    title: 'Свой танк',
    desc: '100 боёв на одном танке',
    target: 100,
    progress: (d) => {
      let m = 0;
      (Array.isArray(d.topTanks) ? d.topTanks : Array.isArray(d.perTank) ? d.perTank : []).forEach(
        (t) => {
          const v = num(t && t.battles);
          if (v > m) m = v;
        },
      );
      return m;
    },
  },
  {
    id: 'tank-500',
    icon: '▣',
    title: 'Родной экипаж',
    desc: '500 боёв на одном танке',
    target: 500,
    progress: (d) => {
      let m = 0;
      (Array.isArray(d.topTanks) ? d.topTanks : Array.isArray(d.perTank) ? d.perTank : []).forEach(
        (t) => {
          const v = num(t && t.battles);
          if (v > m) m = v;
        },
      );
      return m;
    },
  },
  {
    id: 'tank-1000',
    icon: '▣',
    title: 'Один танк — одна жизнь',
    desc: '1 000 боёв на одном танке',
    target: 1000,
    progress: (d) => {
      let m = 0;
      (Array.isArray(d.topTanks) ? d.topTanks : Array.isArray(d.perTank) ? d.perTank : []).forEach(
        (t) => {
          const v = num(t && t.battles);
          if (v > m) m = v;
        },
      );
      return m;
    },
  },
  {
    id: 'wins-10000',
    icon: '◆',
    title: 'Десять тысяч побед',
    desc: '10 000 побед всего',
    target: 10000,
    progress: (d) => {
      const a = careerAll(d);
      // Победы не могут превышать бои (битый store не даёт квест даром).
      return num(a.wins) <= num(a.battles) ? num(a.wins) : 0;
    },
  },
  {
    id: 'session-50',
    icon: '●',
    title: 'Двойной марафон',
    desc: '50 боёв за одну сессию',
    target: 50,
    progress: (d) => sessionList(d).length,
  },
  {
    id: 'battles-50000',
    icon: '◆',
    title: 'Пятьдесят тысяч',
    desc: '50 000 боёв всего',
    target: 50000,
    progress: (d) => num(careerAll(d).battles),
  },
  {
    id: 'streak-5',
    icon: '▲',
    title: 'На подъёме',
    desc: 'Серия 5 побед подряд (в сессии)',
    target: 5,
    progress: (d) => winStreak(sessionList(d)),
  },
  {
    id: 'streak-10',
    icon: '▲',
    title: 'Не остановить',
    desc: 'Серия 10 побед подряд (в сессии)',
    target: 10,
    progress: (d) => winStreak(sessionList(d)),
  },
  {
    id: 'damage-5000',
    icon: '✦',
    title: 'Гроза карт',
    desc: '5 000 урона за бой',
    target: 5000,
    progress: (d) =>
      Math.max(
        num(careerAll(d).max_damage),
        num(d.maxBattleDamage),
        maxField(sessionList(d), 'damage'),
      ),
  },
  {
    id: 'damage-10000',
    icon: '✦',
    title: 'Десять тысяч',
    desc: '10 000 урона за бой',
    target: 10000,
    progress: (d) =>
      Math.max(
        num(careerAll(d).max_damage),
        num(d.maxBattleDamage),
        maxField(sessionList(d), 'damage'),
      ),
  },
  {
    id: 'frags-7',
    icon: '★',
    title: 'Один против всех',
    desc: '7 фрагов за бой',
    target: 7,
    progress: (d) => Math.max(num(careerAll(d).max_frags), maxField(sessionList(d), 'frags')),
  },
  {
    id: 'session-30',
    icon: '●',
    title: 'Марафон',
    desc: '30 боёв за одну сессию',
    target: 30,
    progress: (d) => sessionList(d).length,
  },
  {
    id: 'survival-60',
    icon: '◐',
    title: 'Живучий',
    desc: 'Выживаемость 60%+ при 1 000+ боёв',
    target: 60,
    progress: (d) => {
      const a = careerAll(d);
      if (num(a.battles) < 1000) return 0;
      if (a.survivalPct != null) return Math.round(a.survivalPct * 10) / 10; // карьера уже даёт выживаемость в %
      return num(a.battles) ? Math.round((100 * num(a.survived_battles)) / num(a.battles)) : 0;
    },
  },
  {
    id: 'accuracy-85',
    icon: '◎',
    title: 'Снайпер',
    desc: 'Точность 85%+ при 1 000+ боёв',
    target: 85,
    progress: (d) => {
      const a = careerAll(d);
      if (num(a.battles) < 1000) return 0;
      if (a.hitRatePct != null) return Math.round(a.hitRatePct * 10) / 10; // карьера уже даёт точность в %
      if (!num(a.shots) || num(a.hits) > num(a.shots)) return 0;
      return Math.round((1000 * num(a.hits)) / num(a.shots)) / 10;
    },
  },
];

// 2.2.8 (П4б): полученное достижение необратимо. Запись в unlocked —
// факт получения навсегда: падение текущего прогресса (сброс сессии,
// точность ниже порога) достижение НЕ отзывает, дата сохраняется.
// Baseline-запись: веха была достигнута до начала учёта (первый запуск
// ветерана) — честно без выдуманной даты: unlockedAt=null, baseline=true,
// UI показывает «открыто ранее».
const BASELINE_MARK = 'earlier';

function recordedAt(unlocked, id) {
  const v = unlocked && typeof unlocked === 'object' ? unlocked[id] : null;
  if (v === BASELINE_MARK) return { recorded: true, at: null, baseline: true };
  // Только валидная ISO-дата — запись получения. Truthy-мусор
  // ({evil:1}, true, число) достижением навсегда не становится.
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}.*)?$/.test(v)) {
    return { recorded: false, at: null, baseline: false };
  }
  const ts = Date.parse(v);
  if (!Number.isFinite(ts) || ts > Date.now()) {
    return { recorded: false, at: null, baseline: false };
  }
  return { recorded: true, at: v, baseline: false };
}

function evaluateQuests(data, unlocked) {
  unlocked = unlocked || {};
  return QUESTS.map((q) => {
    let p = 0;
    try {
      p = q.progress(data || {});
    } catch (e) {
      p = 0;
    }
    if (!Number.isFinite(p) || p < 0) p = 0; // пакет 5б
    const rec = recordedAt(unlocked, q.id);
    const reached = p >= q.target;
    return {
      id: q.id,
      icon: q.icon,
      title: q.title,
      desc: q.desc,
      target: q.target,
      progress: p,
      done: rec.recorded || reached,
      unlockedAt: rec.at,
      baseline: rec.baseline,
      isNew: reached && !rec.recorded,
    };
  });
}

// План открытия при очередной проверке данных.
// opts.seeded=false — аккаунт впервые видит трекер: уже выполненные
// вехи помечаются baseline молча (без фанфар и ложной сегодняшней
// даты), а не потоком «новых» достижений. opts.seeded=true — обычная
// работа: новые вехи с фанфарами. Без opts (старые вызовы): пустой
// unlocked + сразу >3 вех — тот же первый запуск ветерана.
function planUnlocks(data, unlocked, opts) {
  const fresh = evaluateQuests(data, unlocked)
    .filter((q) => q.isNew)
    .map((q) => q.id);
  const seeded = opts && typeof opts.seeded === 'boolean' ? opts.seeded : null;
  const noRecords = !unlocked || Object.keys(unlocked).length === 0;
  const baselineMode = seeded === false || (seeded === null && noRecords && fresh.length > 3);
  if (baselineMode) return { baseline: fresh, fresh: [] };
  return { baseline: [], fresh: fresh };
}

// Какие квесты только что открылись (для попапа/звука). Возвращает id.
// Baseline-вехи сюда не попадают — они не «только что открылись».
function newlyUnlocked(data, unlocked, opts) {
  return planUnlocks(data, unlocked, opts).fresh;
}

module.exports = {
  QUESTS: QUESTS,
  BASELINE_MARK: BASELINE_MARK,
  evaluateQuests: evaluateQuests,
  planUnlocks: planUnlocks,
  newlyUnlocked: newlyUnlocked,
  winStreak: winStreak,
};
