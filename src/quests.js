// Blitz Stats — свои достижения/квесты (идея №13).
// Свои значки за вехи внутри трекера — НЕ знаки классности WG
// («Мастер» и т.п.), свой стиль и свои названия, чтобы не путать.
// Всё считается из уже имеющихся данных: карьера, сессия, топ танков.
// Чистые функции: evaluateQuests(data) -> [{id, title, desc, icon, done, progress, target, unlockedAt}]
// Хранение прогресса — в store (см. WIRING): {questId: ISO-дата открытия}.
'use strict';

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function careerAll(data) {
  const c = (data && data.career) || {};
  return c.all || c; // main хранит career как {all:{...}} или плоский объект
}

function winStreak(battles) {
  let best = 0,
    cur = 0;
  (battles || []).forEach(function (b) {
    if (b && b.win) {
      cur++;
      if (cur > best) best = cur;
    } else cur = 0;
  });
  return best;
}

function maxField(battles, field) {
  let m = 0;
  (battles || []).forEach(function (b) {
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
    progress: function (d) {
      return num(careerAll(d).battles);
    },
  },
  {
    id: 'battles-1000',
    icon: '◆',
    title: 'Тысячник',
    desc: '1 000 боёв всего',
    target: 1000,
    progress: function (d) {
      return num(careerAll(d).battles);
    },
  },
  {
    id: 'battles-10000',
    icon: '◆',
    title: 'Ветеран',
    desc: '10 000 боёв всего',
    target: 10000,
    progress: function (d) {
      return num(careerAll(d).battles);
    },
  },
  {
    id: 'battles-25000',
    icon: '◆',
    title: 'Легенда ангара',
    desc: '25 000 боёв всего',
    target: 25000,
    progress: function (d) {
      return num(careerAll(d).battles);
    },
  },
  {
    id: 'tank-100',
    icon: '▣',
    title: 'Свой танк',
    desc: '100 боёв на одном танке',
    target: 100,
    progress: function (d) {
      let m = 0;
      (d.topTanks || d.perTank || []).forEach(function (t) {
        const v = num(t.battles);
        if (v > m) m = v;
      });
      return m;
    },
  },
  {
    id: 'tank-500',
    icon: '▣',
    title: 'Родной экипаж',
    desc: '500 боёв на одном танке',
    target: 500,
    progress: function (d) {
      let m = 0;
      (d.topTanks || d.perTank || []).forEach(function (t) {
        const v = num(t.battles);
        if (v > m) m = v;
      });
      return m;
    },
  },
  {
    id: 'streak-5',
    icon: '▲',
    title: 'На подъёме',
    desc: 'Серия 5 побед подряд (в сессии)',
    target: 5,
    progress: function (d) {
      return winStreak(d.sessionBattles);
    },
  },
  {
    id: 'streak-10',
    icon: '▲',
    title: 'Не остановить',
    desc: 'Серия 10 побед подряд (в сессии)',
    target: 10,
    progress: function (d) {
      return winStreak(d.sessionBattles);
    },
  },
  {
    id: 'damage-5000',
    icon: '✦',
    title: 'Гроза карт',
    desc: '5 000 урона за бой',
    target: 5000,
    progress: function (d) {
      return Math.max(
        num(careerAll(d).max_damage),
        num(d.maxBattleDamage),
        maxField(d.sessionBattles, 'damage'),
      );
    },
  },
  {
    id: 'damage-10000',
    icon: '✦',
    title: 'Десять тысяч',
    desc: '10 000 урона за бой',
    target: 10000,
    progress: function (d) {
      return Math.max(
        num(careerAll(d).max_damage),
        num(d.maxBattleDamage),
        maxField(d.sessionBattles, 'damage'),
      );
    },
  },
  {
    id: 'frags-7',
    icon: '★',
    title: 'Один против всех',
    desc: '7 фрагов за бой',
    target: 7,
    progress: function (d) {
      return Math.max(num(careerAll(d).max_frags), maxField(d.sessionBattles, 'frags'));
    },
  },
  {
    id: 'session-30',
    icon: '●',
    title: 'Марафон',
    desc: '30 боёв за одну сессию',
    target: 30,
    progress: function (d) {
      return (d.sessionBattles || []).length;
    },
  },
  {
    id: 'survival-60',
    icon: '◐',
    title: 'Живучий',
    desc: 'Выживаемость 60%+ при 1 000+ боёв',
    target: 60,
    progress: function (d) {
      const a = careerAll(d);
      if (num(a.battles) < 1000) return 0;
      return num(a.battles) ? Math.round((100 * num(a.survived_battles)) / num(a.battles)) : 0;
    },
  },
  {
    id: 'accuracy-85',
    icon: '◎',
    title: 'Снайпер',
    desc: 'Точность 85%+ при 1 000+ боёв',
    target: 85,
    progress: function (d) {
      const a = careerAll(d);
      if (num(a.battles) < 1000 || !num(a.shots)) return 0;
      return Math.round((1000 * num(a.hits)) / num(a.shots)) / 10;
    },
  },
];

function evaluateQuests(data, unlocked) {
  unlocked = unlocked || {};
  return QUESTS.map(function (q) {
    let p = 0;
    try {
      p = q.progress(data || {});
    } catch (e) {
      p = 0;
    }
    const done = p >= q.target;
    return {
      id: q.id,
      icon: q.icon,
      title: q.title,
      desc: q.desc,
      target: q.target,
      progress: p,
      done: done,
      unlockedAt: done ? unlocked[q.id] || null : null,
      isNew: done && !unlocked[q.id],
    };
  });
}

// Какие квесты только что открылись (для попапа/звука). Возвращает id.
function newlyUnlocked(data, unlocked) {
  return evaluateQuests(data, unlocked)
    .filter(function (q) {
      return q.isNew;
    })
    .map(function (q) {
      return q.id;
    });
}

module.exports = {
  QUESTS: QUESTS,
  evaluateQuests: evaluateQuests,
  newlyUnlocked: newlyUnlocked,
  winStreak: winStreak,
};
