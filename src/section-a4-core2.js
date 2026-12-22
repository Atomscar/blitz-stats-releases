// Blitz Stats — раздел А4, ядро 2: п.53 схемы ответов WG API +
// фикстуры, isObj/num; публичный API — реэкспорт из section-a4.js.
// biome-ignore-all format: уплотнённое ядро (лимит 550 строк, ratchet)

function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function num(v) {
  // ПА4-ВАЛ230: строгое число — null/строка не маскируются нулём/цифрой.
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
// П22TYPE232: WG сменил тип battle_life_time на строку-цифры — только
// это поле валидатор принимает строкой, как потребители cnt(); num строг.
function statFieldNum(f, v) {
  return f === 'battle_life_time' && typeof v === 'string' && /^\d+$/.test(v.trim())
    ? +v.trim()
    : num(v);
}
// JX07-230: Symbol/BigInt в сообщении ошибки — String(), не конкатенация.
function fmtVal(v) {
  try {
    return String(v).slice(0, 64);
  } catch {
    return typeof v;
  }
}
const WG_ID_KEY_RE = /^[1-9]\d{0,18}$/;

const WG_STAT_FIELDS = Object.freeze(
  'battles wins losses damage_dealt damage_received frags survived_battles shots hits xp spotted battle_life_time'.split(
    ' ',
  ),
);
const WG_STAT_EXTRA_FIELDS = Object.freeze(
  'capture_points dropped_capture_points win_and_survived max_frags max_xp max_damage trees_cut'.split(
    ' ',
  ),
);
const WG_KNOWN_NATIONS = Object.freeze(
  'ussr germany usa uk france china japan czech sweden poland italy european other'.split(' '),
);
const WG_KNOWN_TYPES = Object.freeze(['heavyTank', 'mediumTank', 'lightTank', 'AT-SPG', 'SPG']);
function checkStatBlock(errors, path, block, required, warnings, extraKnown) {
  if (!isObj(block)) {
    errors.push({ path: path, message: 'нет объекта статистики' });
    return;
  }
  const requiredFields = Array.isArray(required) ? required : required ? WG_STAT_FIELDS : [];
  for (const f of WG_STAT_FIELDS.concat(WG_STAT_EXTRA_FIELDS)) {
    if (block[f] === undefined) {
      if (requiredFields.includes(f))
        errors.push({ path: path + '.' + f, message: 'поле пропало' });
      continue;
    }
    const n = statFieldNum(f, block[f]);
    if (n == null || n < 0 || !Number.isInteger(n) || n > Number.MAX_SAFE_INTEGER) {
      errors.push({
        path: path + '.' + f,
        message: 'не неотрицательное целое: ' + fmtVal(block[f]),
      });
    }
  }
  // Новые поля блока — drift-watch предупреждение, а не тишина.
  if (warnings) {
    for (const k of Object.keys(block)) {
      if (
        !WG_STAT_FIELDS.includes(k) &&
        !WG_STAT_EXTRA_FIELDS.includes(k) &&
        !(extraKnown || []).includes(k)
      ) {
        warnings.push({ path: path + '.' + k, message: 'новое поле в ответе WG' });
      }
    }
  }
  const b = num(block.battles);
  const w = num(block.wins);
  const l = num(block.losses);
  if (b != null && w != null && w > b) {
    errors.push({ path: path + '.wins', message: 'побед больше, чем боёв' });
  }
  if (b != null && w != null && l != null && w + l > b) {
    errors.push({ path: path + '.losses', message: 'победы+поражения больше боёв' });
  }
  // Боёв 0, а урон/опыт/фраги есть — partial/битый блок, не «новый аккаунт».
  if (b === 0) {
    for (const f of ['damage_dealt', 'xp', 'frags', 'wins', 'losses']) {
      const n = num(block[f]);
      if (n != null && n > 0) {
        errors.push({ path: path + '.' + f, message: 'значение >0 при battles=0' });
      }
    }
  }
  const survived = num(block.survived_battles);
  if (survived != null && survived > 0 && (b == null || survived > b)) {
    errors.push({
      path: path + '.survived_battles',
      message: b == null ? 'выживания без валидных боёв' : 'выживаний больше, чем боёв',
    });
  }
  const shots = num(block.shots);
  const hits = num(block.hits);
  if (shots != null && hits != null && hits > shots) {
    errors.push({ path: path + '.hits', message: 'попаданий больше выстрелов' });
  }
  // AT06: бой 7x7 — фрагов/засветов за бой не больше 7, рекорд фрагов
  // тоже; win_and_survived — подмножество побед и выживаний.
  const frags = num(block.frags);
  if (frags != null && b != null && frags > (b > 0 ? Math.max(7 * b, 14) : 0)) { // DH0109D17-ZLO03
    errors.push({ path: path + '.frags', message: 'фрагов больше, чем 7 на бой' });
  }
  const spotted = num(block.spotted);
  if (spotted != null && b != null && spotted > 7 * b) {
    errors.push({ path: path + '.spotted', message: 'засветов больше, чем 7 на бой' });
  }
  const maxFrags = num(block.max_frags);
  if (maxFrags != null && maxFrags > 7) {
    errors.push({ path: path + '.max_frags', message: 'рекорд фрагов больше 7: ' + maxFrags });
  }
  // ПCY33-230: абсурд на бой (урон/опыт/время) — битый блок.
  if (b != null && b > 0) {
    const caps = {
      damage_dealt: 20000,
      damage_received: 20000,
      xp: 20000,
      battle_life_time: 3600,
      shots: 1000,
    };
    for (const f of Object.keys(caps)) {
      const n = statFieldNum(f, block[f]);
      if (n != null && n > b * caps[f])
        errors.push({ path: path + '.' + f, message: 'абсурдное значение на бой: ' + n });
    }
  }
  // JX08-230: рекорды/захват абсурдны абсолютно, не только на бой:
  // max_xp/max_damage — один бой, capture — <=100 очков на бой.
  const absCaps = { max_xp: 20000, max_damage: 30000 };
  for (const f of Object.keys(absCaps)) {
    const n = num(block[f]);
    if (n != null && n > absCaps[f])
      errors.push({ path: path + '.' + f, message: 'абсурдный рекорд: ' + n });
  }
  for (const f of ['capture_points', 'dropped_capture_points']) {
    const n = num(block[f]);
    if (n != null && (b == null || n > 100 * b))
      errors.push({ path: path + '.' + f, message: 'очков захвата больше 100 на бой: ' + n });
  }
  const winSurvived = num(block.win_and_survived);
  if (winSurvived != null) {
    const cap = Math.min(
      w == null ? Infinity : w,
      survived == null ? Infinity : survived,
      b == null ? Infinity : b,
    );
    if (winSurvived > cap) {
      errors.push({
        path: path + '.win_and_survived',
        message: 'побед с выживанием больше побед/выживаний/боёв',
      });
    }
    // QC2359: нижняя граница пересечения wins+survived-battles.
    if (b != null && w != null && survived != null && winSurvived < w + survived - b) {
      errors.push({
        path: path + '.win_and_survived',
        message: 'побед с выживанием меньше нижней границы пересечения побед и выживаний',
      });
    }
  }
}
function checkWgTime(errors, path, value) {
  if (value === undefined) return;
  const n = num(value);
  const maxSec = Math.floor(Date.now() / 1000) + 86400;
  // Секунды unix, не мс и не строка: ms-значение уезжает в год ~55000.
  if (n == null || !Number.isInteger(n) || n <= 0 || n > maxSec) {
    errors.push({ path: path, message: 'битый unix-timestamp (секунды): ' + fmtVal(value) });
  }
}
// kind: accountInfo | accountList | tanksStats | encyclopediaVehicles | error
function validateWgResponse(kind, payload) {
  const errors = [];
  const warnings = [];
  // DH1429-IO05: кап ошибок/предупреждений 50 + truncated, ранние выходы ниже.
  let truncated = false;
  const capPush = (arr) => { const orig = arr.push.bind(arr);
    arr.push = (...items) => { for (const it of items) {
      if (arr.length >= 50) { truncated = true; break; } orig(it); } return arr.length; }; };
  capPush(errors);
  capPush(warnings);
  if (!isObj(payload))
    return { ok: false, errors: [{ path: '$', message: 'ответ не объект' }], warnings: warnings };
  if (payload.status === 'error') {
    const e = payload.error;
    if (
      !isObj(e) ||
      typeof e.message !== 'string' ||
      !e.message ||
      !Number.isInteger(e.code) ||
      e.code <= 0
    ) {
      errors.push({ path: '$.error', message: 'ошибка WG без целого code/message' });
    }
    return { ok: errors.length === 0, errors: errors, warnings: warnings, wgError: true };
  }
  if (payload.status !== 'ok') {
    errors.push({ path: '$.status', message: 'status не ok/error: ' + fmtVal(payload.status) });
    return { ok: false, errors: errors, warnings: warnings };
  }
  if (payload.error != null) {
    errors.push({ path: '$.error', message: 'status ok и error одновременно' });
  }
  // HB04-230: meta не-объект — битый ответ, не «meta нет».
  if (payload.meta !== undefined && !isObj(payload.meta)) {
    errors.push({ path: '$.meta', message: 'meta не объект' });
  }
  // meta.count — число записей в data: расхождение = partial-ответ.
  // ПDX4-wgapi: у tanks/stats записи — строки танков внутри аккаунтов,
  // а не ключи data (meta.count=2 при двух танках одного аккаунта
  // раньше читался как partial).
  if (isObj(payload.meta) && payload.meta.count !== undefined) {
    let actual = null;
    if (Array.isArray(payload.data)) actual = payload.data.length;
    else if (isObj(payload.data)) {
      actual =
        kind === 'tanksStats'
          ? Object.values(payload.data).reduce(
              (sum, rows) =>
                sum +
                (Array.isArray(rows) ? rows.length : isObj(rows) ? Object.keys(rows).length : 0),
              0,
            )
          : Object.keys(payload.data).length;
    }
    if (!Number.isInteger(payload.meta.count) || payload.meta.count < 0) {
      errors.push({ path: '$.meta.count', message: 'meta.count не целое >=0' });
    } else if (actual != null && payload.meta.count !== actual) {
      errors.push({
        path: '$.meta.count',
        message: 'partial-ответ: meta.count=' + payload.meta.count + ', записей=' + actual,
      });
    }
  }
  if (kind === 'accountInfo') {
    if (!isObj(payload.data)) errors.push({ path: '$.data', message: 'data не объект' });
    else if (!Object.keys(payload.data).length) {
      errors.push({ path: '$.data', message: 'data пуст: нет ни одного аккаунта' });
    } else if (Object.values(payload.data).every((v) => v == null)) {
      errors.push({ path: '$.data', message: 'все аккаунты null: аккаунта в ответе нет' });
    } else {
      const knownAcc = [
        'nickname',
        'account_id',
        'statistics',
        'created_at',
        'updated_at',
        'last_battle_time',
        'private',
        'clan_id',
        'global_rating',
      ];
      for (const id of Object.keys(payload.data)) {
        if (errors.length >= 50) {
          truncated = true;
          break;
        } // DH1429-IO05
        // HB04-230: ключ записи — числовой account_id, не 'abc'.
        if (!WG_ID_KEY_RE.test(id)) {
          errors.push({ path: '$.data.' + id, message: 'ключ аккаунта не числовой id' });
        }
        const acc = payload.data[id];
        if (acc == null) continue;
        if (!isObj(acc)) {
          errors.push({ path: '$.data.' + id, message: 'аккаунт не объект' });
          continue;
        }
        for (const k of Object.keys(acc)) {
          if (!knownAcc.includes(k)) {
            warnings.push({ path: '$.data.' + id + '.' + k, message: 'новый блок в ответе WG' });
          }
        }
        if (typeof acc.nickname !== 'string' || !acc.nickname.trim()) {
          errors.push({ path: '$.data.' + id + '.nickname', message: 'нет ника' });
        }
        // ПDX1-wgapi: account_id не запрашивается в fields — его
        // отсутствие не ошибка схемы; присутствующий обязан совпадать.
        if (
          acc.account_id !== undefined &&
          (!Number.isInteger(acc.account_id) ||
            acc.account_id <= 0 ||
            String(acc.account_id) !== String(id))
        ) {
          errors.push({
            path: '$.data.' + id + '.account_id',
            message: 'account_id не совпадает с ключом записи: ' + fmtVal(acc.account_id),
          });
        }
        checkWgTime(errors, '$.data.' + id + '.updated_at', acc.updated_at);
        checkWgTime(errors, '$.data.' + id + '.last_battle_time', acc.last_battle_time);
        checkWgTime(errors, '$.data.' + id + '.created_at', acc.created_at);
        // JS14-230: создан позже обновления — противоречие ответа.
        if (
          Number.isInteger(acc.created_at) &&
          Number.isInteger(acc.updated_at) &&
          acc.created_at > acc.updated_at
        ) {
          errors.push({
            path: '$.data.' + id + '.created_at',
            message: 'created_at позже updated_at',
          });
        }
        const st = acc.statistics;
        if (!isObj(st))
          errors.push({ path: '$.data.' + id + '.statistics', message: 'нет statistics' });
        else {
          checkStatBlock(
            errors,
            '$.data.' + id + '.statistics.all',
            st.all,
            // battle_life_time в all не запрашивается (он в private
            // по токену) — требовать его = отклонять честный ответ.
            WG_STAT_FIELDS.filter((f) => f !== 'battle_life_time'),
            warnings,
          );
          if (st.rating != null) {
            checkStatBlock(
              errors,
              '$.data.' + id + '.statistics.rating',
              st.rating,
              false,
              warnings,
              ['mm_rating', 'calibration_battles_left', 'current_season', 'is_recalibration'],
            );
            if (isObj(st.rating)) {
              // JS14-230: рейтинговая часть не больше всех боёв.
              if (
                Number.isInteger(st.rating.battles) &&
                isObj(st.all) &&
                Number.isInteger(st.all.battles) &&
                st.rating.battles > st.all.battles
              ) {
                errors.push({
                  path: '$.data.' + id + '.statistics.rating.battles',
                  message: 'rating.battles больше all.battles',
                });
              }
              const mm = st.rating.mm_rating;
              if (mm !== undefined && mm !== null && (num(mm) == null || mm < -300 || mm > 1700)) { // П24AF: сырой mm_rating, минус — норма Бронзы
                errors.push({
                  path: '$.data.' + id + '.statistics.rating.mm_rating',
                  message: 'mm_rating вне сырого диапазона -300..1700: ' + fmtVal(mm),
                });
              }
              const cal = st.rating.calibration_battles_left;
              if (
                cal !== undefined &&
                cal !== null &&
                (!Number.isInteger(cal) || cal < 0 || cal > 100)
              ) {
                errors.push({
                  path: '$.data.' + id + '.statistics.rating.calibration_battles_left',
                  message: 'calibration_battles_left не целое >=0: ' + fmtVal(cal),
                });
              }
              // ПDX3-wgapi: запрашиваемые поля сезона валидируются по
              // типу, а не только известны drift-сторожу.
              const season = st.rating.current_season;
              const seasonId = season && typeof season === 'object' ? season.id : season;
              if (
                season !== undefined &&
                season !== null &&
                (!Number.isInteger(seasonId) || seasonId < 0 || seasonId > 1000)
              ) {
                errors.push({
                  path: '$.data.' + id + '.statistics.rating.current_season',
                  message: 'current_season не целое 0..1000: ' + fmtVal(season),
                });
              }
              const recalib = st.rating.is_recalibration;
              if (recalib !== undefined && recalib !== null && typeof recalib !== 'boolean') {
                errors.push({
                  path: '$.data.' + id + '.statistics.rating.is_recalibration',
                  message: 'is_recalibration не boolean: ' + fmtVal(recalib),
                });
              }
            }
          }
          if (st.clan != null) {
            checkStatBlock(errors, '$.data.' + id + '.statistics.clan', st.clan, false, warnings);
          }
        }
      }
    }
  } else if (kind === 'accountList') {
    if (!Array.isArray(payload.data)) errors.push({ path: '$.data', message: 'data не массив' });
    else {
      const seen = new Set();
      for (let i = 0; i < payload.data.length && errors.length < 50; i++) {
        const p = payload.data[i]; // DH1429-IO05 ранний выход
        if (
          !isObj(p) ||
          !Number.isInteger(p.account_id) ||
          p.account_id <= 0 ||
          typeof p.nickname !== 'string' ||
          !p.nickname.trim()
        ) {
          errors.push({ path: '$.data[' + i + ']', message: 'нет валидных account_id/nickname' });
          continue;
        }
        if (seen.has(p.account_id)) {
          errors.push({ path: '$.data[' + i + ']', message: 'дубль account_id ' + p.account_id });
        }
        seen.add(p.account_id);
      } // DH1429-IO05
      if (errors.length >= 50) truncated = true;
    }
  } else if (kind === 'tanksStats') {
    if (!isObj(payload.data)) errors.push({ path: '$.data', message: 'data не объект' });
    else if (!Object.keys(payload.data).length) {
      errors.push({ path: '$.data', message: 'data пуст: нет ни одного аккаунта' });
    } else if (Object.values(payload.data).every((v) => v == null)) {
      // CG34: все аккаунты null — аккаунта в ответе нет, не ok.
      errors.push({ path: '$.data', message: 'все аккаунты null: аккаунта в ответе нет' });
    } else {
      for (const id of Object.keys(payload.data)) {
        if (errors.length >= 50) {
          truncated = true;
          break;
        } // DH1429-IO05
        // JX06-230: ключ аккаунта — числовой id, как в accountInfo.
        if (!WG_ID_KEY_RE.test(id)) {
          errors.push({ path: '$.data.' + id, message: 'ключ аккаунта не числовой id' });
        }
        const rawRows = payload.data[id];
        // null у аккаунта — честное «танков нет», не битая схема.
        if (rawRows == null) continue;
        // Форма «объект по tank_id» встречается у WG наравне с массивом.
        const rows = Array.isArray(rawRows)
          ? rawRows
          : isObj(rawRows)
            ? Object.entries(rawRows).map(([tid, t]) => {
                // JX06-230: ключ объекта — tank_id записи; расхождение
                // ключа и tank_id (111 -> 222) — битая схема.
                if (
                  !WG_ID_KEY_RE.test(tid) ||
                  (isObj(t) && t.tank_id !== undefined && String(t.tank_id) !== tid)
                ) {
                  errors.push({
                    path: '$.data.' + id + '.' + tid,
                    message: 'ключ танка не совпадает с tank_id',
                  });
                }
                return isObj(t) && t.tank_id === undefined
                  ? Object.assign({}, t, { tank_id: Number(tid) })
                  : t;
              })
            : null;
        if (!rows) {
          errors.push({ path: '$.data.' + id, message: 'танки не массив' });
          continue;
        }
        const seen = new Set();
        for (let i = 0; i < rows.length && errors.length < 50; i++) {
          const t = rows[i]; // DH1429-IO05 ранний выход
          const p = '$.data.' + id + '[' + i + ']';
          if (!isObj(t) || !Number.isInteger(t.tank_id) || t.tank_id <= 0) {
            errors.push({ path: p, message: 'нет валидного tank_id' });
            continue;
          }
          if (seen.has(t.tank_id)) {
            errors.push({ path: p, message: 'дубль tank_id ' + t.tank_id });
          }
          seen.add(t.tank_id);
          const mom = t.mark_of_mastery;
          if (mom !== undefined && mom !== null && (!Number.isInteger(mom) || mom < 0 || mom > 4)) {
            errors.push({
              path: p + '.mark_of_mastery',
              message: 'знак классности вне 0..4: ' + fmtVal(mom),
            });
          }
          checkStatBlock(errors, p + '.all', t.all, ['battles', 'wins', 'damage_dealt']);
        } // DH1429-IO05
        if (errors.length >= 50) truncated = true; // DH1429-IO05: ранний выход по капу честно назван
      }
    }
  } else if (kind === 'encyclopediaVehicles') {
    if (!isObj(payload.data)) errors.push({ path: '$.data', message: 'data не объект' });
    else if (!Object.keys(payload.data).length) {
      errors.push({ path: '$.data', message: 'data пуст: энциклопедия пуста' });
    } else {
      for (const id of Object.keys(payload.data)) {
        if (errors.length >= 50 && warnings.length >= 50) {
          truncated = true;
          break;
        } // DH1429-IO05
        const v = payload.data[id];
        const p = '$.data.' + id;
        // JX06-230: ключ энциклопедии — числовой tank_id, не 'abc'.
        if (!WG_ID_KEY_RE.test(id)) {
          errors.push({ path: p, message: 'ключ танка не числовой id' });
        }
        if (!isObj(v) || typeof v.name !== 'string' || !v.name) {
          errors.push({ path: p, message: 'нет имени танка' });
          continue;
        }
        // Tier XI+ — новое содержимое игры, не ошибка схемы (accept-degraded).
        if (!Number.isInteger(v.tier) || v.tier < 1 || v.tier > 15) {
          errors.push({ path: p + '.tier', message: 'уровень не целое 1..15: ' + fmtVal(v.tier) });
        }
        if (v.tank_id !== undefined && String(v.tank_id) !== String(id)) {
          errors.push({ path: p + '.tank_id', message: 'tank_id не совпадает с ключом' });
        }
        if (v.nation !== undefined && !WG_KNOWN_NATIONS.includes(v.nation)) {
          warnings.push({ path: p + '.nation', message: 'новая нация: ' + fmtVal(v.nation) });
        }
        if (v.type !== undefined && !WG_KNOWN_TYPES.includes(v.type)) {
          warnings.push({ path: p + '.type', message: 'новый тип техники: ' + fmtVal(v.type) });
        }
      }
    }
  } else {
    errors.push({ path: '$', message: 'неизвестный kind: ' + fmtVal(kind) });
  }
  return { ok: errors.length === 0 && !truncated, errors, warnings, truncated }; // DH1429-IO05
}
// Фикстуры формы ответов (синтетические id/ники, ключ не нужен).
const WG_FIXTURES = {
  accountInfo: { status: 'ok', data: { 100000001: { nickname: 'FixturePlayer', account_id: 100000001,
    statistics: { all: { battles: 1000, wins: 600, losses: 390, damage_dealt: 1800000, damage_received: 1500000,
      frags: 1100, survived_battles: 450, shots: 10000, hits: 8300, xp: 700000, spotted: 170, battle_life_time: 240000 },
      rating: { battles: 100, wins: 55, losses: 44, damage_dealt: 190000 } } } } },
  accountList: { status: 'ok', data: [{ account_id: 100000001, nickname: 'FixturePlayer' }] },
  tanksStats: { status: 'ok', data: { 100000001: [
    { tank_id: 12345, mark_of_mastery: 4, all: { battles: 500, wins: 320, losses: 175, damage_dealt: 1100000 } },
    { tank_id: 23456, mark_of_mastery: 0, all: { battles: 10, wins: 4, losses: 6, damage_dealt: 9000 } } ] } },
  encyclopediaVehicles: { status: 'ok',
    data: { 12345: { name: 'Fixture Tank', tier: 10, type: 'heavyTank', nation: 'ussr' } } },
  wgError: { status: 'error', error: { code: 402, message: 'APPLICATION_ID_NOT_SPECIFIED' } },
};
// JX09-230: фикстуры заморожены глубоко, мутация экспорта не вредит.
(function deepFreezeFixtures(v) {
  if (!v || typeof v !== 'object' || Object.isFrozen(v)) return;
  Object.freeze(v);
  for (const k of Object.keys(v)) deepFreezeFixtures(v[k]);
})(WG_FIXTURES);

module.exports = { isObj, num, validateWgResponse, WG_FIXTURES, WG_STAT_FIELDS };
