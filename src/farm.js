// Blitz Stats — фарм-эффективность танка (идея №24, ЧАСТИЧНО).
// Вердикт проверки (см. WIRING, раздел «Проверки»):
//   КРЕДИТЫ ЗА БОЙ — в публичном API WG НЕТ. В tanks/stats и account/info
//   есть только xp (суммарный опыт) и max_xp; поле credits есть лишь
//   в private.credits — это ТЕКУЩИЙ БАЛАНС аккаунта (нужен access_token),
//   а не заработок за бой. Кредиты не выдумываем.
//   ОПЫТ ЗА БОЙ — ДА: средний опыт = xp / battles из tanks/stats.all.
//   Это честный «фарм по опыту». Подпись обязательна: опыт зависит от
//   премиум-аккаунта и бустеров, API их не разделяет.
// Бонусный честный источник кредитов за бой — реплеи (.wotbreplay):
// battle_results.dat содержит credits за конкретный бой (уже парсится
// replay-parser.js). Если реплеи включены — фарм по кредитам считается
// из них, а не из API. Этот модуль считает только API-часть (опыт).

function num(v) {
  // ПКФ229: строгий целый счётчик >= 0; строка/bool/дробь/null — null.
  // ПАГ2-230: safe-integer — 1e308 не счётчик.
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null;
}
// ПАГ2-230: физический предел опыта за бой (тот же, что в
// sanitizeFarm): 999999 xp/бой — битый счётчик, а не лидер фарма.
const MAX_XP_PER_BATTLE = 10000;
const MAX_DAMAGE_PER_BATTLE = 20000;
// Байесовская усадка рейтинга: prior 900 xp/бой весом 30 боёв —
// 20 боёв по 1500 не бьют 5000 боёв по 1400 одной малой выборкой.
const PRIOR_XP_PER_BATTLE = 900;
const PRIOR_WEIGHT_BATTLES = 30;

// Средний опыт за бой по одному танку (tanks/stats.all: {battles, xp}).
function xpPerBattle(tankStats) {
  const b = num(tankStats && tankStats.battles);
  const xp = num(tankStats && tankStats.xp);
  if (!b || xp == null) return null;
  if (xp / b > MAX_XP_PER_BATTLE) return null;
  return Math.round(xp / b);
}

// Ранжирование танков по фарму опыта. perTank: [{tank_id, battles, xp, wins, damage_dealt}].
// minBattles — отсечь танки с 1–2 боями (шум). Возвращает сортированный список.
function rankFarmTanks(perTank, minBattles) {
  minBattles =
    typeof minBattles === 'number' && Number.isInteger(minBattles) && minBattles >= 0
      ? minBattles
      : 20;
  // ПАГ2-230: дубли tankId — побеждает запись с максимумом боёв
  // (свежая), а не первая встречная; невалидная запись валидную
  // не блокирует.
  const byId = new Map();
  (Array.isArray(perTank) ? perTank : []).forEach((t) => {
    const tankId = t && (t.tank_id != null ? t.tank_id : t.tankId);
    if (typeof tankId !== 'number' || !Number.isSafeInteger(tankId) || tankId <= 0) return;
    const b = num(t.battles);
    if (b == null || b < minBattles || b === 0) return;
    const xpTotal = num(t.xp);
    const xp = xpPerBattle(t);
    if (xp == null || xpTotal == null) return;
    const dmg = num(t.damage_dealt);
    const wins = num(t.wins);
    const tier =
      typeof t.tier === 'number' && Number.isInteger(t.tier) && t.tier >= 1 && t.tier <= 11
        ? t.tier
        : null;
    const row = {
      tankId: tankId,
      tankName:
        typeof (t.tankName || t.name) === 'string' && (t.tankName || t.name).trim()
          ? (t.tankName || t.name).trim()
          : null,
      // ПАГ2-230: tier в строке — xp/бой между уровнями напрямую
      // не сравним, UI обязан видеть уровень рядом с цифрой.
      tier: tier,
      battles: b,
      xpPerBattle: xp,
      // Рейтинговый счёт с усадкой малой выборки (см. prior выше);
      // xpPerBattle остаётся честной сырой цифрой для показа.
      xpScore: Math.round(
        (xpTotal + PRIOR_XP_PER_BATTLE * PRIOR_WEIGHT_BATTLES) / (b + PRIOR_WEIGHT_BATTLES),
      ),
      avgDamage: dmg == null || dmg / b > MAX_DAMAGE_PER_BATTLE ? null : Math.round(dmg / b),
      winrate: wins == null || wins > b ? null : +((100 * wins) / b).toFixed(1),
      _raw: xpTotal / b,
      _score: (xpTotal + PRIOR_XP_PER_BATTLE * PRIOR_WEIGHT_BATTLES) / (b + PRIOR_WEIGHT_BATTLES),
    };
    const old = byId.get(tankId);
    if (!old || b > old.battles || (b === old.battles && xpTotal > old._xpTotal)) {
      row._xpTotal = xpTotal;
      byId.set(tankId, row);
    }
  });
  const rows = [...byId.values()];
  // ПАГ2-230: сортировка по неокруглённому счёту, тай-брейк — сырой
  // xp/бой, затем бои: 999,6 vs 1000,4 не «ремиз по порядку входа».
  rows.sort(
    (a, b) =>
      b._score - a._score || b._raw - a._raw || b.battles - a.battles || a.tankId - b.tankId,
  );
  rows.forEach((r) => {
    delete r._raw;
    delete r._score;
    delete r._xpTotal;
  });
  return rows;
}

// Явный отказ по кредитам — чтобы никто не «дорисовал» их из баланса.
function creditsPerBattle() {
  return {
    ok: false,
    reason: 'no-credits-field',
    message:
      'Кредиты за бой сервер не отдаёт: в tanks/stats и account/info есть только опыт (xp). private.credits — текущий баланс, а не заработок. Кредиты за бой — только из реплеев (.wotbreplay), если они включены в игре.',
  };
}

const FARM_NOTE =
  'Средний опыт за бой (xp / battles). Зависит от премиум-аккаунта и бустеров — API их не разделяет. Кредиты за бой API не отдаёт.';

module.exports = {
  xpPerBattle: xpPerBattle,
  rankFarmTanks: rankFarmTanks,
  creditsPerBattle: creditsPerBattle,
  FARM_NOTE: FARM_NOTE,
};
