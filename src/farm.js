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
  // FN14-230: бросающий getter — null, не throw из прямого экспорта.
  try {
    return xpPerBattleInner(tankStats);
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    return null;
  }
}
function xpPerBattleInner(tankStats) {
  const b = num(tankStats && tankStats.battles);
  const xp = num(tankStats && tankStats.xp);
  if (!b || b > 10000000 || xp == null) return null; // GJ10: lifetime-кап
  if (xp / b > MAX_XP_PER_BATTLE) return null;
  return xp > 0 ? Math.max(1, Math.round(xp / b)) : 0; // опыт выше нуля не печатается нулём
}

// Ранжирование танков по фарму опыта. perTank: [{tank_id, battles, xp, wins, damage_dealt}].
// minBattles — отсечь танки с 1–2 боями (шум). Возвращает сортированный список.
// DF03: имя танка — без управляющих/bidi-символов (U+202E переворачивает
// подпись в UI), кап 64 кодовых точек: slice по UTF-16 резал суррогатную пару.
function cleanTankName(v) {
  if (typeof v !== 'string') return null;
  // KY06-230: пре-кап до regex/сегментера: имя 2МБ не сканируем целиком.
  if (v.length > 512) v = v.slice(0, 512);
  const stripped = v
    // GJ09: теги (в т.ч. незакрытые) — не имя танка, как tank-compare.
    .replace(
      /<[!]--[\s\S]*?(?:-->|$)|<\/?[A-Za-z][^>]*>?|<![^>]*>?/g,
      ' ',
    ) /* DH1304D16-ZDC06 только тегоподобное, хвост <3 цел */
    .replace(
      // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие/bidi символы вырезаются намеренно
      /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/g,
      ' ',
    )
    // FN12-230: +U+206A-206F, U+FFF9-FFFB, теги U+E0000-E007F.
    // ПDO14-230: zero-width/format и невидимые филлеры вырезаются
    // целиком (не пробелом): имя танка их не содержит. JN12-230:
    // ZWJ (U+200D) здесь не режется — внутри эмодзи-последовательности
    // он часть графемы; одиночный ZWJ уберёт фильтр ниже.
    .replace(
      /(?:[\u00ad\u115f\u1160\u200b\u200c\u2060-\u206f\u2800\u3164\uffa0\ufff9-\ufffb]|[\u180b-\u180f]|\u061d|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5|[\u{e0000}-\u{e007f}])/gu,
      '',
    )
    .trim();
  const pictographic = /\p{Extended_Pictographic}/u;
  const points = Array.from(stripped).filter((ch, i, arr) => {
    const cp = ch.codePointAt(0);
    // ПDO14-230: непарный суррогат — битая пара, в UI/экспорт не едет.
    if (cp >= 0xd800 && cp <= 0xdfff) return false;
    if (cp !== 0x200d) return true;
    const prev = arr[i - 1];
    const next = arr[i + 1];
    return (
      next != null &&
      pictographic.test(next) &&
      prev != null &&
      (pictographic.test(prev) || prev.codePointAt(0) === 0xfe0f)
    );
  });
  // JN12/JN13-230: кап 64 кодовых точек не режет графему — ZWJ-семья
  // и модификатор кожи либо входят целиком, либо не входят вовсе.
  let graphemes = points;
  try {
    if (typeof Intl !== 'undefined' && Intl.Segmenter) {
      const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
      graphemes = [...segmenter.segment(points.join(''))].map((s) => s.segment);
    }
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
  }
  const budgeted = [];
  let usedPoints = 0;
  for (const g of graphemes) {
    const n = Array.from(g).length;
    if (usedPoints + n > 64) break;
    budgeted.push(...Array.from(g));
    usedPoints += n;
  }
  const clean = budgeted
    // FN13-230: кап не оставляет одинокий региональный индикатор
    // (половину флага): нечётный хвост RI срезается целиком.
    .filter((ch, i, arr) => {
      if (i !== arr.length - 1) return true;
      const isRi = (c) => c.codePointAt(0) >= 0x1f1e6 && c.codePointAt(0) <= 0x1f1ff;
      if (!isRi(ch)) return true;
      let tail = 0;
      for (let j = arr.length - 1; j >= 0 && isRi(arr[j]); j--) tail += 1;
      return tail % 2 === 0;
    })
    .join('')
    .trim();
  // MAXR2-X10: имя из одних combining-меток невидимо — null.
  return clean && /[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(clean) ? clean : null;
}

function rankFarmTanks(perTank, minBattles) {
  // DF02: дробный порог 20.5 — честный порог (>=21 бой), а не молчаливые 20.
  // EF18/HQ19-230: отрицательный порог — «без минимума» (0); числовая
  // строка из синка ('0', '20') — тот же порог; мусор/NaN — дефолт 20.
  // FN10-230: Infinity — честный порог «ни одного танка», не дефолт 20.
  // JN11-230: экспоненциальная строка '1e3' — тот же порог 1000.
  const minNum =
    typeof minBattles === 'string' &&
    /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(minBattles.trim())
      ? Number(minBattles.trim())
      : typeof minBattles === 'string' && /^[+-]?Infinity$/.test(minBattles.trim())
        ? Number(minBattles.trim())
        : minBattles;
  minBattles =
    typeof minNum === 'number' && !Number.isNaN(minNum) ? Math.max(0, Math.ceil(minNum)) : 20;
  // ПАГ2-230: дубли tankId — побеждает запись с максимумом боёв
  // (свежая), а не первая встречная; невалидная запись валидную
  // не блокирует.
  const byId = new Map();
  // EF15-230: бросающий геттер индекса массива абортил forEach целиком;
  // идём по индексам, битый элемент пропускается как битая запись (DF04).
  const list = Array.isArray(perTank) ? perTank : [];
  // HQ20: без молчаливого капа 100k — идём по реальным индексам массива
  // (sparse-дыры не сканируются, плотный список обрабатывается целиком).
  let indices = [];
  try {
    indices = Object.keys(list).filter((k) => /^(0|[1-9]\d*)$/.test(k) && +k < 4294967295);
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
  }
  for (const idx of indices) {
    let t;
    try {
      t = list[idx];
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      continue;
    }
    try {
      // Снимок полей: бросающий геттер одного поля — отсутствующее поле.
      if (t && typeof t === 'object') {
        const snap = {};
        for (const f of [
          'tank_id',
          'tankId',
          'battles',
          'xp',
          'damage_dealt',
          'wins',
          'tier',
          'tankName',
          'name',
        ]) {
          try {
            snap[f] = t[f];
          } catch (e) {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
          }
        }
        t = snap;
      }
      // HQ18: битый tank_id ('123' строкой) не хоронит валидный tankId.
      const validId = (v) => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null);
      const tankId = t ? (validId(t.tank_id) ?? validId(t.tankId)) : null;
      if (tankId == null) continue;
      const b = num(t.battles);
      if (b == null || b < minBattles || b === 0) continue;
      const xpTotal = num(t.xp);
      const xp = xpPerBattle(t);
      if (xp == null || xpTotal == null) continue;
      const dmg = num(t.damage_dealt);
      const wins = num(t.wins);
      // UP-H1-230: Update 2.0 (6 Jan 2027) — уровни I-XI, MAX_TIER=11; tier 12+ невозможное.
      const tierNum =
        typeof t.tier === 'string' && /^\d+$/.test(t.tier.trim()) ? Number(t.tier.trim()) : t.tier;
      const tier =
        typeof tierNum === 'number' && Number.isInteger(tierNum) && tierNum >= 1 && tierNum <= 11
          ? tierNum
          : null;
      const row = {
        tankId: tankId,
        tankName: cleanTankName(t.tankName) || cleanTankName(t.name), // HQ18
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
        avgDamage:
          dmg == null || dmg / b > MAX_DAMAGE_PER_BATTLE
            ? null
            : dmg > 0
              ? Math.max(1, Math.round(dmg / b))
              : 0,
        // EF14-230: 9999/10000 — не 100: у краёв сотые с клампом ниже/выше.
        winrate:
          wins == null || wins > b
            ? null
            : wins === b
              ? 100
              : wins === 0
                ? 0
                : Math.min(
                    99.99,
                    Math.max(
                      0.01,
                      // ПDH0304D16-UC02 точный целочисленный half-up сотых:
                      // 41/4000 = 1,025 — 1,03, а не float-toFixed 1,02.
                      Number((20000n * BigInt(wins) + BigInt(b)) / (2n * BigInt(b))) / 100,
                    ),
                  ),
        _raw: xpTotal / b,
        _score: (xpTotal + PRIOR_XP_PER_BATTLE * PRIOR_WEIGHT_BATTLES) / (b + PRIOR_WEIGHT_BATTLES),
      };
      const old = byId.get(tankId);
      // CW-D11: при полном равенстве battles+xp свежая запись побеждает
      // по wins/damage (а при равенстве и там — последняя), иначе
      // рейтинг показывал устаревшие winrate/avgDamage первой записи.
      const winsKey = wins == null ? -1 : wins;
      const dmgKey = dmg == null ? -1 : dmg;
      if (
        !old ||
        b > old.battles ||
        (b === old.battles && xpTotal > old._xpTotal) ||
        (b === old.battles && xpTotal === old._xpTotal && winsKey > old._winsKey) ||
        (b === old.battles &&
          xpTotal === old._xpTotal &&
          winsKey === old._winsKey &&
          dmgKey >= old._dmgKey)
      ) {
        row._xpTotal = xpTotal;
        row._winsKey = winsKey;
        row._dmgKey = dmgKey;
        // FN11-230: свежая запись без имени/уровня не стирает известные.
        // JB07-230: то же winrate/avgDamage — известный не стирается в null.
        // П28MT28-MT01: но винрейт/средний урон наследуются только при
        // том же числе боёв: у старого снимка другой знаменатель, и его
        // процент/урон рядом со свежими боями — не факт свежего снимка.
        if (old) {
          if (!row.tankName) row.tankName = old.tankName;
          if (row.tier == null) row.tier = old.tier;
          if (old.battles === b) {
            if (row.winrate == null) row.winrate = old.winrate;
            if (row.avgDamage == null) row.avgDamage = old.avgDamage;
          }
        }
        byId.set(tankId, row);
      } else if (old) {
        if (!old.tankName && row.tankName) old.tankName = row.tankName;
        if (old.tier == null && row.tier != null) old.tier = row.tier;
        // П28MT28-MT01: обратный порядок дублей — тот же запрет.
        if (old.battles === b) {
          if (old.winrate == null && row.winrate != null) old.winrate = row.winrate;
          if (old.avgDamage == null && row.avgDamage != null) old.avgDamage = row.avgDamage;
        }
      }
    } catch (_e) {
      // DF04: битая запись (бросающий getter) пропускается, валидные
      // танки рейтинга не теряются вместе с ней.
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
  }
  const rows = [...byId.values()];
  // ПАГ2-230: сортировка по неокруглённому счёту, тай-брейк — сырой
  // xp/бой, затем бои: 999,6 vs 1000,4 не «ремиз по порядку входа».
  rows.sort(
    (a, b) =>
      b._score - a._score ||
      b._raw - a._raw ||
      b.battles - a.battles ||
      ((x, y) => {
        const s = (v) => {
          const t =
            typeof v === 'bigint'
              ? v.toString()
              : typeof v === 'number' && Number.isInteger(v)
                ? BigInt(v).toString()
                : typeof v === 'string'
                  ? v.trim()
                  : '';
          return /^\+?\d+$/.test(t) ? t.replace(/^\+/, '').replace(/^0+(?=\d)/, '') : '';
        };
        const sx = s(x),
          sy = s(y);
        return sx === sy
          ? 0
          : !sx
            ? 1
            : !sy
              ? -1
              : sx.length !== sy.length
                ? sx.length - sy.length
                : sx < sy
                  ? -1
                  : 1;
      })(a.tankId, b.tankId),
  );
  rows.forEach((r) => {
    delete r._raw;
    delete r._score;
    delete r._xpTotal;
    delete r._winsKey;
    delete r._dmgKey;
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
  'Средний опыт за бой (xp / battles), порядок — с усадкой малой выборки к prior: танк с 20 боями не обгоняет танк с тысячами только из-за удачной серии, поэтому порядок может отличаться от сырого среднего. Зависит от премиум-аккаунта и бустеров — API их не разделяет. Кредиты за бой API не отдаёт.'; // П25CJ-PI06

module.exports = {
  xpPerBattle: xpPerBattle,
  rankFarmTanks: rankFarmTanks,
  creditsPerBattle: creditsPerBattle,
  FARM_NOTE: FARM_NOTE,
};
