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
'use strict';

function num(v) {
  // Пакет 5б: отрицательный/NaN счётчик — не данные, а мусор store.
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// Средний опыт за бой по одному танку (tanks/stats.all: {battles, xp}).
function xpPerBattle(tankStats) {
  const b = num(tankStats && tankStats.battles);
  if (b <= 0) return null;
  return Math.round(num(tankStats.xp) / b);
}

// Ранжирование танков по фарму опыта. perTank: [{tank_id, battles, xp, wins, damage_dealt}].
// minBattles — отсечь танки с 1–2 боями (шум). Возвращает сортированный список.
function rankFarmTanks(perTank, minBattles) {
  minBattles = Number(minBattles) || 20;
  const rows = [];
  (perTank || []).forEach(function (t) {
    // buyer-audit229: без валидного id строка дала бы «Танк undefined» в UI.
    const tankId = t && (t.tank_id != null ? t.tank_id : t.tankId);
    if (!Number.isFinite(Number(tankId)) || Number(tankId) <= 0) return;
    const b = num(t.battles);
    if (b < minBattles) return;
    const xp = xpPerBattle(t);
    if (xp == null) return;
    rows.push({
      tankId: Number(tankId),
      tankName:
        typeof (t.tankName || t.name) === 'string' && (t.tankName || t.name).trim()
          ? (t.tankName || t.name).trim()
          : null,
      battles: b,
      xpPerBattle: xp,
      avgDamage: Math.round(num(t.damage_dealt) / b),
      winrate: b ? +((100 * Math.min(num(t.wins), b)) / b).toFixed(1) : null,
    });
  });
  rows.sort(function (a, b) {
    return b.xpPerBattle - a.xpPerBattle;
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
