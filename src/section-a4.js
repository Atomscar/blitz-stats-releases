// Blitz Stats — раздел А4 списка 2.2.8 (пакет П4, п.53–87).
// Чистые функции без Electron: сеть/процессы/файлы инжектятся снаружи.
// Свой валидатор вместо Zod (п.53): ноль новых зависимостей в .exe,
// схемы — те же поля, что читает main.js; сторож полей п.50 (section-a3)
// ловит пропажу полей, этот модуль — неверные типы/значения.

const Pm228 = require('./pm228.js'); // ПМ 07:26: белый список импорта настроек
// Файлы, пересохранённые Блокнотом (UTF-8 BOM), не должны ломать импорт:
// JSON.parse в процессе срезает ведущий BOM, остальная семантика та же.
if (!JSON.parse.__blitzBomSafe) {
  const origParse = JSON.parse;
  const bomSafeParse = (text, reviver) =>
    origParse(typeof text === 'string' ? text.replace(/^\ufeff/, '') : text, reviver);
  bomSafeParse.__blitzBomSafe = true;
  JSON.parse = bomSafeParse;
}
function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function num(v) {
  // ПА4-ВАЛ230: строгое число — Number(null)===0 маскировал battles:null.
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
function stripControlChars(s) {
  // Управляющие символы XML запрещены: ник с NUL ломал SVG/PNG.
  return [...String(s == null ? '' : s)]
    .filter((ch) => {
      const code = ch.codePointAt(0);
      return code > 31 && code !== 127 && code !== 0xfffe && code !== 0xffff;
    })
    .join('');
}
function esc(s) {
  return stripControlChars(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ---------- п.53: схемы ответов WG API + фикстуры ----------
const WG_STAT_FIELDS = [
  'battles',
  'wins',
  'losses',
  'damage_dealt',
  'damage_received',
  'frags',
  'survived_battles',
  'shots',
  'hits',
  'xp',
  'spotted',
  'battle_life_time',
];
const WG_STAT_EXTRA_FIELDS = [
  'capture_points',
  'dropped_capture_points',
  'win_and_survived',
  'max_frags',
  'max_xp',
  'max_damage',
  'trees_cut',
];
const WG_KNOWN_NATIONS = [
  'ussr',
  'germany',
  'usa',
  'uk',
  'france',
  'china',
  'japan',
  'czech',
  'sweden',
  'poland',
  'italy',
  'european',
  'other',
];
const WG_KNOWN_TYPES = ['heavyTank', 'mediumTank', 'lightTank', 'AT-SPG', 'SPG'];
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
    const n = num(block[f]);
    if (n == null || n < 0 || !Number.isInteger(n) || n > Number.MAX_SAFE_INTEGER) {
      errors.push({ path: path + '.' + f, message: 'не неотрицательное целое: ' + block[f] });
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
  if (frags != null && b != null && frags > 7 * b) {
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
  }
}
function checkWgTime(errors, path, value) {
  if (value === undefined) return;
  const n = num(value);
  const maxSec = Math.floor(Date.now() / 1000) + 86400;
  // Секунды unix, не мс и не строка: ms-значение уезжает в год ~55000.
  if (n == null || !Number.isInteger(n) || n <= 0 || n > maxSec) {
    errors.push({ path: path, message: 'битый unix-timestamp (секунды): ' + value });
  }
}
// kind: accountInfo | accountList | tanksStats | encyclopediaVehicles | error
function validateWgResponse(kind, payload) {
  const errors = [];
  const warnings = [];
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
    errors.push({ path: '$.status', message: 'status не ok/error: ' + payload.status });
    return { ok: false, errors: errors, warnings: warnings };
  }
  if (payload.error != null) {
    errors.push({ path: '$.error', message: 'status ok и error одновременно' });
  }
  // meta.count — число записей в data: расхождение = partial-ответ.
  if (isObj(payload.meta) && payload.meta.count !== undefined) {
    const actual = Array.isArray(payload.data)
      ? payload.data.length
      : isObj(payload.data)
        ? Object.keys(payload.data).length
        : null;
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
        if (typeof acc.nickname !== 'string' || !acc.nickname) {
          errors.push({ path: '$.data.' + id + '.nickname', message: 'нет ника' });
        }
        if (
          !Number.isInteger(acc.account_id) ||
          acc.account_id <= 0 ||
          String(acc.account_id) !== String(id)
        ) {
          errors.push({
            path: '$.data.' + id + '.account_id',
            message: 'account_id не совпадает с ключом записи: ' + acc.account_id,
          });
        }
        checkWgTime(errors, '$.data.' + id + '.updated_at', acc.updated_at);
        checkWgTime(errors, '$.data.' + id + '.last_battle_time', acc.last_battle_time);
        checkWgTime(errors, '$.data.' + id + '.created_at', acc.created_at);
        const st = acc.statistics;
        if (!isObj(st))
          errors.push({ path: '$.data.' + id + '.statistics', message: 'нет statistics' });
        else {
          checkStatBlock(errors, '$.data.' + id + '.statistics.all', st.all, true, warnings);
          if (st.rating != null) {
            checkStatBlock(
              errors,
              '$.data.' + id + '.statistics.rating',
              st.rating,
              false,
              warnings,
              ['mm_rating', 'calibration_battles_left'],
            );
            if (isObj(st.rating)) {
              const mm = st.rating.mm_rating;
              if (mm !== undefined && mm !== null && (num(mm) == null || mm < 0)) {
                errors.push({
                  path: '$.data.' + id + '.statistics.rating.mm_rating',
                  message: 'mm_rating не неотрицательное число: ' + mm,
                });
              }
              const cal = st.rating.calibration_battles_left;
              if (cal !== undefined && cal !== null && (!Number.isInteger(cal) || cal < 0)) {
                errors.push({
                  path: '$.data.' + id + '.statistics.rating.calibration_battles_left',
                  message: 'calibration_battles_left не целое >=0: ' + cal,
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
      payload.data.forEach((p, i) => {
        if (
          !isObj(p) ||
          !Number.isInteger(p.account_id) ||
          p.account_id <= 0 ||
          typeof p.nickname !== 'string' ||
          !p.nickname
        ) {
          errors.push({ path: '$.data[' + i + ']', message: 'нет валидных account_id/nickname' });
          return;
        }
        if (seen.has(p.account_id)) {
          errors.push({ path: '$.data[' + i + ']', message: 'дубль account_id ' + p.account_id });
        }
        seen.add(p.account_id);
      });
    }
  } else if (kind === 'tanksStats') {
    if (!isObj(payload.data)) errors.push({ path: '$.data', message: 'data не объект' });
    else if (!Object.keys(payload.data).length) {
      errors.push({ path: '$.data', message: 'data пуст: нет ни одного аккаунта' });
    } else {
      for (const id of Object.keys(payload.data)) {
        const rows = payload.data[id];
        if (rows == null) continue;
        if (!Array.isArray(rows)) {
          errors.push({ path: '$.data.' + id, message: 'танки не массив' });
          continue;
        }
        const seen = new Set();
        rows.forEach((t, i) => {
          const p = '$.data.' + id + '[' + i + ']';
          if (!isObj(t) || !Number.isInteger(t.tank_id) || t.tank_id <= 0) {
            errors.push({ path: p, message: 'нет валидного tank_id' });
            return;
          }
          if (seen.has(t.tank_id)) {
            errors.push({ path: p, message: 'дубль tank_id ' + t.tank_id });
          }
          seen.add(t.tank_id);
          const mom = t.mark_of_mastery;
          if (mom !== undefined && (!Number.isInteger(mom) || mom < 0 || mom > 4)) {
            errors.push({
              path: p + '.mark_of_mastery',
              message: 'знак классности вне 0..4: ' + mom,
            });
          }
          checkStatBlock(errors, p + '.all', t.all, ['battles', 'wins', 'damage_dealt']);
        });
      }
    }
  } else if (kind === 'encyclopediaVehicles') {
    if (!isObj(payload.data)) errors.push({ path: '$.data', message: 'data не объект' });
    else if (!Object.keys(payload.data).length) {
      errors.push({ path: '$.data', message: 'data пуст: энциклопедия пуста' });
    } else {
      for (const id of Object.keys(payload.data)) {
        const v = payload.data[id];
        const p = '$.data.' + id;
        if (!isObj(v) || typeof v.name !== 'string' || !v.name) {
          errors.push({ path: p, message: 'нет имени танка' });
          continue;
        }
        // Tier XI+ — новое содержимое игры, не ошибка схемы (accept-degraded).
        if (!Number.isInteger(v.tier) || v.tier < 1 || v.tier > 15) {
          errors.push({ path: p + '.tier', message: 'уровень не целое 1..15: ' + v.tier });
        }
        if (v.tank_id !== undefined && String(v.tank_id) !== String(id)) {
          errors.push({ path: p + '.tank_id', message: 'tank_id не совпадает с ключом' });
        }
        if (v.nation !== undefined && !WG_KNOWN_NATIONS.includes(v.nation)) {
          warnings.push({ path: p + '.nation', message: 'новая нация: ' + v.nation });
        }
        if (v.type !== undefined && !WG_KNOWN_TYPES.includes(v.type)) {
          warnings.push({ path: p + '.type', message: 'новый тип техники: ' + v.type });
        }
      }
    }
  } else {
    errors.push({ path: '$', message: 'неизвестный kind: ' + kind });
  }
  return { ok: errors.length === 0, errors: errors, warnings: warnings };
}
// Фикстуры формы ответов (синтетические id/ники, ключ не нужен).
const WG_FIXTURES = {
  accountInfo: {
    status: 'ok',
    data: {
      100000001: {
        nickname: 'FixturePlayer',
        account_id: 100000001,
        statistics: {
          all: {
            battles: 1000,
            wins: 600,
            losses: 390,
            damage_dealt: 1800000,
            damage_received: 1500000,
            frags: 1100,
            survived_battles: 450,
            shots: 10000,
            hits: 8300,
            xp: 700000,
            spotted: 170,
            battle_life_time: 240000,
          },
          rating: { battles: 100, wins: 55, losses: 44, damage_dealt: 190000 },
        },
      },
    },
  },
  accountList: { status: 'ok', data: [{ account_id: 100000001, nickname: 'FixturePlayer' }] },
  tanksStats: {
    status: 'ok',
    data: {
      100000001: [
        {
          tank_id: 12345,
          mark_of_mastery: 4,
          all: { battles: 500, wins: 320, losses: 175, damage_dealt: 1100000 },
        },
        {
          tank_id: 23456,
          mark_of_mastery: 0,
          all: { battles: 10, wins: 4, losses: 6, damage_dealt: 9000 },
        },
      ],
    },
  },
  encyclopediaVehicles: {
    status: 'ok',
    data: { 12345: { name: 'Fixture Tank', tier: 10, type: 'heavyTank', nation: 'ussr' } },
  },
  wgError: { status: 'error', error: { code: 402, message: 'APPLICATION_ID_NOT_SPECIFIED' } },
};

// ---------- п.54/87: сетевой хаос (матрица + свой chaos-fetch) ----------
// chaos-fetch (MIT) не ставим: матрица ниже закрывает те же сценарии
// локально и в Playwright page.route без новой зависимости.
const CHAOS_SCENARIOS = [
  { id: 'timeout', label: 'таймаут (сервер молчит)', route: { delayMs: 30000 } },
  {
    id: 'http-429',
    label: '429 + Retry-After',
    route: { status: 429, headers: { 'retry-after': '5' }, body: '{}' },
  },
  { id: 'http-500', label: '500', route: { status: 500, body: 'Internal Server Error' } },
  {
    id: 'bad-json',
    label: 'битый JSON при 200',
    route: { status: 200, body: '{"status":"ok",data:' },
  },
  { id: 'offline', label: 'офлайн (abort)', route: { abort: 'internetdisconnected' } },
  {
    id: 'slow-drip',
    label: 'капает по байту',
    route: { dripMs: 2000, body: '{"status":"ok","data":{}}' },
  },
  {
    id: 'wg-error',
    label: 'WG status=error',
    route: { status: 200, body: JSON.stringify(WG_FIXTURES.wgError) },
  },
];
// Обёртка над fetchImpl(url)->Promise<{status,body}> для юнит-хаоса.
function chaosFetch(_fetchImpl, scenarioId) {
  const sc = CHAOS_SCENARIOS.find((s) => s.id === scenarioId);
  // Опечатка в сценарии — не тихий настоящий fetch: вызов громко
  // реджектится, а не «проходит» по живому серверу (AT08).
  if (!sc) {
    return function unknownChaos() {
      return Promise.reject(new Error('Неизвестный сценарий хаоса: ' + scenarioId));
    };
  }
  return function chaotic(_url) {
    const r = sc.route;
    if (r.abort) {
      const e = new Error('socket hang up: ' + r.abort);
      e.code = 'ECONNRESET';
      return Promise.reject(e);
    }
    if (r.delayMs) return new Promise(() => {}); // молчание: дедлайн обязан сработать у вызывающего
    const respond = () =>
      Promise.resolve({ status: r.status || 200, headers: r.headers || {}, body: r.body || '' });
    if (r.dripMs) return new Promise((res) => setTimeout(() => res(respond()), r.dripMs));
    return respond();
  };
}

// ---------- п.55: реестр IPC-каналов domain:action ----------
const IPC_DOMAINS = [
  ['widget', /widget|dock|display/],
  ['update', /update|beta|signature/],
  ['license', /license|trial|activate/],
  ['stats', /state|refresh|period|vehicle|tank|session|battle|tracking|goal|recent|mode|muted/],
  ['account', /account|api-key|search|clan|player|duo|watchlist|wg-/],
  ['ai', /ai-|coach/],
  ['data', /export|import|replay|bundle|png|pdf|card/],
  ['diag', /diag|error|report|feedback|vote/],
  ['app', /.*/],
];
function ipcDomain(channel) {
  const c = String(channel || '');
  for (const pair of IPC_DOMAINS) if (pair[1].test(c)) return pair[0];
  return 'app';
}
function buildIpcRegistry(channels) {
  const out = {};
  for (const c of channels || []) {
    const d = ipcDomain(c);
    if (!out[d]) out[d] = [];
    if (!out[d].includes(c)) out[d].push(c);
  }
  for (const d of Object.keys(out)) out[d].sort();
  return out;
}

// ---------- п.57: один источник чейнджлога (src/changelog.json) ----------
function changelogCheck(changelog, appVersion) {
  const errors = [];
  if (!Array.isArray(changelog) || !changelog.length)
    return { ok: false, errors: ['changelog пуст'] };
  const seen = new Set();
  let prev = null;
  changelog.forEach((e, i) => {
    if (!isObj(e) || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(e.version || ''))
      errors.push('запись ' + i + ': нет version (semver без ведущих нулей)');
    else {
      if (seen.has(e.version)) errors.push('дубль версии ' + e.version);
      seen.add(e.version);
      const parts = e.version.split('.').map(Number);
      if (
        prev &&
        (parts[0] > prev[0] ||
          (parts[0] === prev[0] &&
            (parts[1] > prev[1] || (parts[1] === prev[1] && parts[2] >= prev[2]))))
      ) {
        errors.push('версии не по убыванию у ' + e.version);
      }
      prev = parts;
    }
    if (!isObj(e) || !Array.isArray(e.items) || !e.items.length)
      errors.push('версия ' + (isObj(e) ? e.version : 'запись ' + i) + ': пустые items');
    else if (e.items.some((it) => typeof it !== 'string' || !it.trim())) {
      errors.push('версия ' + e.version + ': пустые/нестроковые items');
    }
  });
  const firstVersion = isObj(changelog[0]) ? changelog[0].version : null;
  if (appVersion && firstVersion !== appVersion) {
    errors.push('первая запись ' + firstVersion + ' != версии приложения ' + appVersion);
  }
  return { ok: errors.length === 0, errors: errors };
}

// ---------- п.58: чистота lockfile (свой lockfile-lint, без node>=24) ----------
function lockfileCheck(lock, allowedHosts) {
  const hosts = allowedHosts || ['registry.npmjs.org'];
  const problems = [];
  const checkEntry = (name, p) => {
    if (!p || typeof p !== 'object' || !p.resolved) return;
    // Локальный vendor-override (register-scheme): link на tools/vendor/
    // внутри репозитория — не сетевой хост и без integrity по контракту npm.
    if (p.link === true && /^tools\/vendor\/[A-Za-z0-9._-]+$/.test(p.resolved)) return;
    let host = '';
    try {
      host = new URL(p.resolved).host;
    } catch (_e) {
      problems.push(name + ': битый resolved ' + p.resolved);
      return;
    }
    // Git-зависимость: только полный пин коммита И свой хост (npm-реестр
    // из allowedHosts или github.com). Пин на чужом хосте фиксацией не
    // является: AT09 — git+ssh на evil.example раньше проходил.
    const isGit = /^git\+(https|ssh):\/\//.test(p.resolved);
    const gitPinned = isGit && /#[0-9a-f]{40}$/.test(p.resolved);
    const gitHostOk = hosts.includes(host) || host === 'github.com';
    if (isGit && !gitPinned) problems.push(name + ': git без пина по полному коммиту');
    if (!hosts.includes(host) && !(gitPinned && gitHostOk)) {
      problems.push(name + ': чужой хост ' + host);
    }
    if (p.resolved.startsWith('http://')) problems.push(name + ': http вместо https');
    if (!p.integrity && name !== '' && !gitPinned) problems.push(name + ': нет integrity');
    if (p.integrity != null && p.integrity !== '') {
      // Мусорная integrity ('sha512-!!!') — не фиксация содержимого.
      const tokens = String(p.integrity).trim().split(/\s+/);
      const valid = tokens.every((t) => /^sha(1|256|384|512)-[A-Za-z0-9+/]+={0,2}$/.test(t));
      if (!valid) problems.push(name + ': битая integrity ' + p.integrity);
    }
  };
  const pkgs = lock?.packages || {};
  for (const name of Object.keys(pkgs)) checkEntry(name, pkgs[name]);
  // Старый формат (lockfileVersion 1): dependencies рекурсивно, иначе
  // чужой хост в legacy-lockfile не проверялся вообще (AT09).
  let legacyCount = 0;
  const walkDeps = (deps) => {
    if (!deps || typeof deps !== 'object') return;
    for (const name of Object.keys(deps)) {
      legacyCount += 1;
      checkEntry(name, deps[name]);
      if (deps[name]?.dependencies) walkDeps(deps[name].dependencies);
    }
  };
  walkDeps(lock?.dependencies);
  if (!lock || typeof lock !== 'object' || (!lock.packages && !lock.dependencies)) {
    problems.push('lockfile без packages/dependencies');
  }
  return {
    ok: problems.length === 0,
    problems: problems,
    packages: Object.keys(pkgs).length + legacyCount,
  };
}

// ---------- п.62: карточка аккаунта PNG (свой SVG, без SnapDOM) ----------
function accountCardData(input) {
  const i = input || {};
  const c = i.career || {};
  const s = i.session || {};
  // ПА4-ВАЛ230: невозможное — «—», не 150%/NaN; боёв 0 при total>0 не врёт.
  const count = (v) => {
    const n = num(v);
    return n != null && n >= 0 ? Math.floor(n) : null;
  };
  const pct = (v) => {
    const n = num(v);
    // Округление до 2 знаков: 61.955 -> 61.96%, не сырой float в карточке.
    return n != null && n >= 0 && n <= 100 ? Math.round(n * 100) / 100 + '%' : null;
  };
  const dmg = (v) => {
    const n = num(v);
    // Средний урон выше физического предела — «—», не 1e9.
    return n != null && n >= 0 && n <= 15000 ? Math.round(n) : null;
  };
  const regular = count(c.regularBattles);
  const total = count(c.totalBattles);
  // ПРЕЗ-230 (H17 vs AT10): строка называется «Боёв», а не «Обычных
  // боёв». При regular>0 показываем regular — знаменатель винрейта/
  // урона рядом (total с регулярным WR не смешиваем, суть AT10).
  // При regular=0 и total>0 (игрок только в рейтинге/турнирах или
  // regular не загрузился) «Боёв 0» — прямая ложь и пустая карточка:
  // показываем total, а регулярные метрики ниже честно «—» (noRegular),
  // смешивать не с чем. regular=0 и total нет/0 — честный 0 новичка.
  const battles = regular != null && regular > 0 ? regular : total != null ? total : regular;
  const noRegular = regular === 0;
  const rows = [
    ['Боёв', battles],
    ['Винрейт', noRegular ? null : pct(c.winrate)],
    ['Средний урон', noRegular ? null : dmg(c.avgDamage)],
    ['Точность', noRegular ? null : pct(c.hitRate)],
    ['Выживаемость', noRegular ? null : pct(c.survival)],
  ].map((r) => ({ label: r[0], value: r[1] == null ? '—' : String(r[1]) }));
  const sBattles = count(s.battles);
  return {
    nickname: stripControlChars(i.nickname || '').slice(0, 32),
    empty: !battles,
    rows: rows,
    session:
      sBattles != null && sBattles > 0
        ? {
            battles: sBattles,
            winrate: pct(s.winrate) || '—',
            avgDamage: dmg(s.avgDamage) != null ? dmg(s.avgDamage) : '—',
          }
        : null,
  };
}
function renderAccountCardSvg(data) {
  const raw = isObj(data) ? data : {};
  // Частичные данные ({nickname} без rows) не роняют рендер: недостающее
  // добирается пустой карточкой, а не TypeError.
  const d = Array.isArray(raw.rows) ? raw : accountCardData(raw);
  const rows = d.rows
    .filter((r) => r && typeof r === 'object')
    .map((r, i) => {
      const y = 150 + i * 44;
      return (
        '<text x="48" y="' +
        y +
        '" fill="#9fb0c3" font-size="22">' +
        esc(r.label) +
        '</text>' +
        '<text x="752" y="' +
        y +
        '" fill="#ffffff" font-size="26" font-weight="700" text-anchor="end">' +
        esc(r.value) +
        '</text>'
      );
    })
    .join('');
  const ses =
    d.session && typeof d.session === 'object'
      ? '<text x="48" y="400" fill="#f5a623" font-size="22">Сессия: ' +
        esc(d.session.battles) +
        ' боёв · ' +
        esc(d.session.winrate) +
        ' · ' +
        esc(d.session.avgDamage) +
        ' ср. урона</text>'
      : '';
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450">' +
    '<rect width="800" height="450" fill="#141c28"/>' +
    '<text x="48" y="64" fill="#f5a623" font-size="20" font-weight="700">Blitz Stats</text>' +
    '<text x="48" y="108" fill="#ffffff" font-size="34" font-weight="700">' +
    esc(d.nickname || 'Игрок') +
    '</text>' +
    rows +
    ses +
    '</svg>'
  );
}

// ---------- п.63: тур первого запуска (свой лёгкий, без Driver.js) ----------
const TOUR_STEPS = [
  {
    id: 'stats',
    title: 'Статистика',
    text: 'Винрейт, урон и точность по периодам. Цифры — только официальные.',
  },
  {
    id: 'session',
    title: 'Сессия',
    text: 'Бои с момента запуска: винрейт сессии, танки, серия побед.',
  },
  { id: 'vehicles', title: 'Техника', text: 'Топ танков, знаки классности и сравнение лоб в лоб.' },
  {
    id: 'widget',
    title: 'Виджет',
    text: 'Компактная плашка поверх игры: горячая клавиша в настройках.',
  },
  {
    id: 'settings',
    title: 'Настройки',
    text: 'Ключ, автозапуск, бета-канал, экспорт настроек и справка.',
  },
];
function tourShouldShow(settings) {
  const s = settings || {};
  return s.tourDone !== true && s.widgetOnboarded !== true;
}

// ---------- п.64: бета-канал sticky ----------
// Грабли: (1) нет beta.yml — updater молча падает на latest.yml: клиент
// обязан знать свой канал и не считать stable-ответ «обновлений нет»
// доказательством; (2) каскад beta->stable теряет трек: выбор хранится
// явно (betaChannelChoice), а установленная prerelease-версия без явного
// выбора остаётся на beta.
function effectiveBetaChannel(settings, appVersion) {
  const s = settings || {};
  if (s.betaChannelChoice === 'beta') return true;
  if (s.betaChannelChoice === 'stable') return false;
  if (s.betaChannel === true) return true;
  if (typeof appVersion === 'string' && /-/.test(appVersion)) return true;
  return false;
}
function betaChannelFileName(beta, platform, arch) {
  const base = beta ? 'beta' : 'latest';
  // ПА4-ВАЛ230: arch без значения/мусор не даёт beta-linux-undefined.yml.
  const linuxArch = ['arm64', 'armv7l', 'ia32'].includes(arch) ? '-' + arch : '';
  const suffix = platform === 'linux' ? '-linux' + linuxArch : platform === 'darwin' ? '-mac' : '';
  return base + suffix + '.yml';
}

// ---------- п.67: OCR в utilityProcess (клиент с фолбэком) ----------
// fork(scriptPath) инжектится из main (electron.utilityProcess.fork).
// Падение/таймаут воркера не роняет main: запрос реджектится, следующий
// OCR стартует новый воркер; при недоступности utilityProcess — fallback.
function createOcrClient(opts) {
  const o = opts || {};
  // Мусорный timeoutMs (-5/NaN/строка) — не мгновенный таймаут с kill,
  // а дефолт; разумный диапазон клампится.
  const rawTimeout = Number(o.timeoutMs);
  const timeoutMs =
    Number.isFinite(rawTimeout) && rawTimeout >= 1000 ? Math.min(rawTimeout, 600000) : 120000;
  const MAX_PENDING = 4; // очередь OCR ограничена: шторм не копит работу в воркере
  let child = null;
  let seq = 0;
  const pending = new Map();
  function log(msg) {
    try {
      if (typeof o.log === 'function') o.log(msg);
    } catch (_e) {
      /* лог не роняет OCR */
    }
  }
  // kill() возвращает boolean: false = процесс НЕ убит (зомби), честно
  // логируем, а не заявляем «остановлен».
  function killChild(c) {
    if (!c || typeof c.kill !== 'function') return false;
    try {
      const killed = c.kill();
      if (killed === false) log('[ocr] kill() вернул false — воркер мог остаться жив');
      return killed !== false;
    } catch (e) {
      log('[ocr] kill() бросил: ' + (e && e.message));
      return false;
    }
  }
  // ПОКР-КЛИЕНТ230: падение/таймаут воркера реджектит только ЕГО запросы;
  // exit старого воркера после таймаута не убивает pending нового.
  function failAll(err, owner) {
    for (const [id, p] of [...pending.entries()]) {
      if (owner && p.owner !== owner) continue;
      pending.delete(id);
      clearTimeout(p.timer);
      p.reject(err);
    }
    if (!owner || child === owner) child = null;
  }
  function validResult(type, result) {
    if (!result || typeof result !== 'object' || Array.isArray(result)) return null;
    const hasNames = result.names !== undefined;
    const hasText = result.text !== undefined;
    if (!hasNames && !hasText) return null;
    if (hasNames && !Array.isArray(result.names)) return null;
    if (hasText && typeof result.text !== 'string') return null;
    if (type === 'recognize' && !hasNames) return null;
    if (type === 'recognize-text' && !hasText) return null;
    const out = {};
    if (hasNames) {
      out.names = result.names.slice(0, 14).map((n) => String(n == null ? '' : n).slice(0, 64));
    }
    if (hasText) {
      out.text = result.text.slice(0, 20000);
      out.truncated = result.truncated === true;
    }
    return out;
  }
  function ensureChild() {
    if (child) return child;
    if (typeof o.fork !== 'function') throw new Error('utilityProcess недоступен');
    let c = null;
    try {
      c = o.fork(o.scriptPath);
      if (!c || typeof c.on !== 'function' || typeof c.postMessage !== 'function') {
        throw new Error('utilityProcess fork вернул не процесс');
      }
      c.on('message', (msg) => {
        if (!msg || !pending.has(msg.id)) return;
        const p = pending.get(msg.id);
        if (p.owner !== c) return; // ответ старого воркера чужому запросу
        pending.delete(msg.id);
        clearTimeout(p.timer);
        if (!msg.ok) {
          p.reject(new Error(msg.error || 'OCR worker error'));
          return;
        }
        const result = validResult(p.type, msg.result);
        if (result) p.resolve(result);
        else p.reject(new Error('OCR worker вернул битый результат'));
      });
      c.on('exit', (code) => failAll(new Error('OCR worker exited: ' + code), c));
      // UtilityProcess шлёт 'error' (FatalError): без слушателя
      // EventEmitter бросает его в main.
      c.on('error', (err) => {
        log('[ocr] worker error: ' + ((err && err.message) || err));
        failAll(new Error('OCR worker error: ' + ((err && err.message) || err)), c);
      });
    } catch (e) {
      // Сбой fork/подписки не отравляет клиента навсегда: child не
      // запоминается, следующий запрос форкнет заново.
      child = null;
      if (c) killChild(c);
      throw e;
    }
    child = c;
    return child;
  }
  async function recognize(imagePath, geometry) {
    return recognizeTyped('recognize', imagePath, geometry);
  }
  // п.152: полный текст экрана результатов через тот же utilityProcess.
  async function recognizeText(imagePath) {
    return recognizeTyped('recognize-text', imagePath, null);
  }
  async function recognizeTyped(type, imagePath, geometry) {
    let cappedGeometry = null;
    try {
      if (pending.size >= MAX_PENDING) {
        const full = new Error('OCR очередь переполнена');
        full.code = 'ocr-queue-full';
        throw full;
      }
      // Геометрия капится ДО IPC в глубину (7 строк, в строке только
      // left/right ячейки x/y/w/h или не больше 7 элементов), а не
      // после пересылки мегабайтов в воркер (AT14).
      const capCell = (cell) => {
        if (!cell || typeof cell !== 'object' || Array.isArray(cell)) return null;
        const out = {};
        for (const f of ['x', 'y', 'w', 'h']) {
          if (Number.isFinite(cell[f])) out[f] = cell[f];
        }
        return out;
      };
      cappedGeometry =
        type === 'recognize'
          ? (Array.isArray(geometry) ? geometry.slice(0, 7) : []).map((row) =>
              Array.isArray(row)
                ? row.slice(0, 7).map(capCell)
                : row && typeof row === 'object'
                  ? { left: capCell(row.left), right: capCell(row.right) }
                  : null,
            )
          : null;
      const c = ensureChild();
      const id = ++seq;
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          killChild(c);
          // Воркер убит: остальные его запросы тоже честно падают сейчас,
          // а не висят до своих таймаутов; запросы нового воркера не трогаем.
          failAll(new Error('OCR timeout'), c);
          reject(new Error('OCR timeout'));
        }, timeoutMs);
        if (timer.unref) timer.unref();
        pending.set(id, { resolve: resolve, reject: reject, timer: timer, owner: c, type: type });
        try {
          c.postMessage({
            id: id,
            type: type,
            imagePath: imagePath,
            geometry: cappedGeometry,
            langPath: o.langPath || '',
          });
        } catch (e) {
          // Канал закрыт: воркер мёртв — сбрасываем его целиком, иначе
          // каждый следующий запрос падал бы на том же трупе.
          pending.delete(id);
          clearTimeout(timer);
          failAll(e, c);
          killChild(c);
          reject(e);
        }
      });
    } catch (e) {
      // Переполнение очереди фолбэком в main не лечится (тот же шторм,
      // только в главном процессе) — честный отказ.
      if (e && e.code === 'ocr-queue-full') throw e;
      // Фолбэк — и для полного текста, не только для имён (AT14):
      // fallbackText точнее, общий fallback получает тип третьим аргументом.
      if (type === 'recognize-text' && typeof o.fallbackText === 'function') {
        return o.fallbackText(imagePath);
      }
      if (typeof o.fallback === 'function') {
        return o.fallback(imagePath, type === 'recognize' ? cappedGeometry : geometry, type);
      }
      throw e;
    }
  }
  return {
    recognize: recognize,
    recognizeText: recognizeText,
    stop: function stop() {
      const c = child;
      failAll(new Error('OCR client stopped'));
      if (c) killChild(c);
    },
    running: function running() {
      return !!child;
    },
  };
}
// ---------- п.68: экспорт/импорт настроек и сессий (без секретов) ----------
const SETTINGS_BACKUP_VERSION = 1;
// ПСЕКР230: WG-ключ под его настоящим именем (application_id) и производные
// тоже режутся — раньше уезжали в экспорт настроек открытым текстом.
const SECRET_KEY_RE =
  /(apiKey|aiKey|geminiKey|analyticsKey|license|licence|hwid|token|password|passwd|secret|wgAuth|discordClientId|application_?id|api_?key|client_?id|clientSecret|credential|private_?key|access_?key|wg_?key|cookie|bearer|oauth|authorization|session_?id|sessionKey|(^|_)auth(_|$)|authToken|authCode|seedPhrase|mnemonic|(^|_)key(_|$)|^key$)/i;
// Невинные имена, похожие на секреты, не теряем молча: горячие клавиши
// виджета обязаны переживать экспорт настроек.
const SECRET_ALLOW_RE = /^(tokenCount|licensePlate|author|monkey)$|hotkey|keyboard|keybind/i;
function isSecretKey(k) {
  const key = String(k);
  if (SECRET_ALLOW_RE.test(key)) return false;
  if (SECRET_KEY_RE.test(key)) return true;
  const n = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  // AT01: *Key любого вида (sshKey/masterKey/encryptionKey), PIN и
  // сид-фраза — секреты, а не поля экспорта.
  return (
    n.endsWith('key') ||
    n === 'pin' ||
    n.endsWith('pincode') ||
    n === 'otp' ||
    n.includes('totp') ||
    n.includes('seedphrase') ||
    n.includes('mnemonic') ||
    n.includes('authcode')
  );
}
const SECRET_IN_STRING_RE =
  /([?&#](?:application_id|api[_-]?key|access[_-]?token|refresh[_-]?token|token|client[_-]?secret|authorization)=)[^&#\s"']+/gi;
function stripSecrets(value, depth, state) {
  const d = depth || 0;
  if (d > 32) return null;
  if (typeof value === 'string') {
    return value
      .replace(SECRET_IN_STRING_RE, '$1[скрыто]')
      .replace(/Bearer\s+[A-Za-z0-9\-._~+/=]{8,}/gi, 'Bearer [скрыто]');
  }
  if (!value || typeof value !== 'object') return value;
  // AT02: цикл/общие ссылки не дают экспоненциальный обход: активный
  // предок -> null, завершённый объект переиспользуется из мемо.
  const st = state || { memo: new WeakMap(), active: new Set() };
  if (st.active.has(value)) return null;
  if (st.memo.has(value)) return st.memo.get(value);
  st.active.add(value);
  let out;
  if (Array.isArray(value)) {
    out = value.slice(0, 5000).map((v) => stripSecrets(v, d + 1, st));
  } else {
    out = {};
    for (const k of Object.keys(value)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      if (isSecretKey(k)) continue;
      out[k] = stripSecrets(value[k], d + 1, st);
    }
  }
  st.active.delete(value);
  st.memo.set(value, out);
  return out;
}
function buildSettingsBackup(store, appVersion) {
  const s = store || {};
  return {
    kind: 'blitz-stats-settings-backup',
    version: SETTINGS_BACKUP_VERSION,
    appVersion: String(appVersion || ''),
    exportedAt: new Date().toISOString(),
    settings: stripSecrets(s.settings || {}, 0),
    session: stripSecrets(s.session || null, 0),
    sessionBattles: stripSecrets(Array.isArray(s.sessionBattles) ? s.sessionBattles : [], 0),
    goals: stripSecrets(Array.isArray(s.goals) ? s.goals : [], 0),
    dailyGoals: stripSecrets(s.dailyGoals || null, 0),
    watchlist: stripSecrets(Array.isArray(s.watchlist) ? s.watchlist : [], 0),
    // п.154: раскладка виджета живёт вне settings (вид/позиция по
    // мониторам) — раньше в экспорт не попадала и терялась при переносе.
    widgetLayout: stripSecrets(
      {
        widgetView: typeof s.widgetView === 'string' ? s.widgetView : 'main',
        widgetPos: isObj(s.widgetPos) ? s.widgetPos : null,
        widgetPosByDisplay: isObj(s.widgetPosByDisplay) ? s.widgetPosByDisplay : {},
      },
      0,
    ),
  };
}
function parseSettingsBackup(text) {
  // Лимит — в байтах, не символах: 3М кириллицы = 6МБ.
  const byteLen =
    typeof text === 'string'
      ? typeof Buffer !== 'undefined'
        ? Buffer.byteLength(text, 'utf8')
        : text.length * 2
      : Infinity;
  if (typeof text !== 'string' || byteLen > 5 * 1024 * 1024) {
    return { ok: false, message: 'Файл слишком большой или не текст.' };
  }
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (_e) {
    return { ok: false, message: 'Файл — не JSON. Нужен файл экспорта настроек Blitz Stats.' };
  }
  if (!isObj(doc) || doc.kind !== 'blitz-stats-settings-backup') {
    return { ok: false, message: 'Это не файл настроек Blitz Stats.' };
  }
  if (doc.version !== SETTINGS_BACKUP_VERSION) {
    return { ok: false, message: 'Версия файла настроек не поддерживается: ' + doc.version };
  }
  if (!isObj(doc.settings)) return { ok: false, message: 'В файле нет настроек.' };
  // Отсутствующее поле (undefined) != пустое/null в файле: пустое честно
  // очищает store при восстановлении, отсутствующее — не трогает.
  const has = (k) => Object.hasOwn(doc, k);
  // AT05: поле есть, но битое — не тихий ok: отброшенное называется.
  const skipped = [];
  const skipBad = (field, valid) => {
    if (has(field) && !valid) skipped.push({ field: field, reason: 'битый тип поля в файле' });
  };
  skipBad('session', doc.session === null || isObj(doc.session));
  skipBad('sessionBattles', Array.isArray(doc.sessionBattles));
  skipBad('goals', Array.isArray(doc.goals));
  skipBad('dailyGoals', doc.dailyGoals === null || isObj(doc.dailyGoals));
  skipBad('watchlist', Array.isArray(doc.watchlist));
  skipBad('widgetLayout', isObj(doc.widgetLayout));
  return {
    ok: true,
    skipped: skipped,
    doc: {
      settings: stripSecrets(doc.settings, 0),
      session: !has('session')
        ? undefined
        : isObj(doc.session)
          ? stripSecrets(doc.session, 0)
          : null,
      sessionBattles: !has('sessionBattles')
        ? undefined
        : Array.isArray(doc.sessionBattles)
          ? stripSecrets(doc.sessionBattles, 0)
          : undefined,
      goals: !has('goals')
        ? undefined
        : Array.isArray(doc.goals)
          ? stripSecrets(doc.goals, 0)
          : undefined,
      dailyGoals: !has('dailyGoals')
        ? undefined
        : isObj(doc.dailyGoals)
          ? stripSecrets(doc.dailyGoals, 0)
          : null,
      watchlist: !has('watchlist')
        ? undefined
        : Array.isArray(doc.watchlist)
          ? stripSecrets(doc.watchlist, 0)
          : undefined,
      widgetLayout: isObj(doc.widgetLayout) ? stripSecrets(doc.widgetLayout, 0) : null,
    },
  };
}
// Чистое применение: текущий store не мутируется; секреты текущего
// store сохраняются (импорт их не затирает), откат = прежний объект.
function applySettingsBackup(store, parsed) {
  if (!parsed?.ok) return { ok: false, message: parsed?.message || 'Битый файл.' };
  const cur = isObj(store) ? store : {};
  const doc = isObj(parsed.doc) ? parsed.doc : {};
  // AT04: циклический/общий store не роняет импорт JSON.stringify —
  // клон с WeakMap сохраняет структуру, оригинал не мутируется.
  const cloneValue = (v, seen) => {
    if (!v || typeof v !== 'object') return v;
    if (!Array.isArray(v) && Object.getPrototypeOf(v) !== Object.prototype) return v;
    if (seen.has(v)) return seen.get(v);
    const out = Array.isArray(v) ? [] : {};
    seen.set(v, out);
    for (const k of Object.keys(v)) out[k] = cloneValue(v[k], seen);
    return out;
  };
  const next = cloneValue(cur, new WeakMap());
  const secrets = {};
  for (const k of Object.keys(isObj(cur.settings) ? cur.settings : {})) {
    if (isSecretKey(k)) secrets[k] = cur.settings[k];
  }
  const clean = Pm228.sanitizeImportedSettings(
    doc.settings || {},
    isObj(cur.settings) ? cur.settings : {},
  );
  next.settings = Object.assign({}, clean.settings, secrets);
  const skipped = clean.skipped.concat(Array.isArray(parsed.skipped) ? parsed.skipped : []);
  const session = Pm228.sanitizeImportedSession(doc.session);
  if (doc.session && !session) skipped.push({ field: 'session', reason: 'битая сессия в файле' });
  const applied = ['settings'];
  if (session) {
    next.session = session;
    applied.push('session');
  } else if (doc.session === null) {
    next.session = null; // null в файле — сброс, а не воскрешение старой
    applied.push('session');
  }
  if (Array.isArray(doc.sessionBattles)) {
    // ПСЕКР230: битые записи чистятся по полям (win:'yes', tank:{}, at:'garbage'
    // не импортируются как есть).
    next.sessionBattles = doc.sessionBattles
      .filter((b) => isObj(b) && Number.isFinite(b.damage) && b.damage >= 0 && b.damage <= 100000)
      .map((b) => ({
        at:
          typeof b.at === 'string' && Number.isFinite(Date.parse(b.at))
            ? new Date(Date.parse(b.at)).toISOString()
            : null,
        damage: Math.round(b.damage),
        win: typeof b.win === 'boolean' ? b.win : null,
        tank: typeof b.tank === 'string' ? b.tank.slice(0, 64) : null,
        tankId: Number.isInteger(b.tankId) && b.tankId > 0 ? b.tankId : null,
        // Невозможное за бой (фраги 999, xp 1e9) — null, не импорт как есть.
        frags: Number.isInteger(b.frags) && b.frags >= 0 && b.frags <= 7 ? b.frags : null,
        xp: Number.isFinite(b.xp) && b.xp >= 0 && b.xp <= 20000 ? Math.floor(b.xp) : null,
        credits:
          Number.isFinite(b.credits) && b.credits >= 0 && b.credits <= 500000
            ? Math.floor(b.credits)
            : null,
        recordId: typeof b.recordId === 'string' ? b.recordId.slice(0, 64) : null,
      }))
      .slice(-5000);
    if (doc.sessionBattles.length > next.sessionBattles.length)
      skipped.push({ field: 'sessionBattles', reason: 'часть записей отброшена/обрезана' });
    applied.push('sessionBattles');
  }
  if (Array.isArray(doc.goals)) {
    // Белый список полей цели: сырые поля (apiKey и т.п.) и отрицательный
    // target в store не импортируются (AT03).
    const goalMetrics = ['avgDamage', 'winrate', 'survival', 'accuracy', 'battles'];
    const seenGoalIds = new Set();
    next.goals = doc.goals
      .map((g) => {
        if (!isObj(g) || typeof g.id !== 'string' || !g.id.trim()) return null;
        const metric = goalMetrics.includes(g.metric) ? g.metric : 'avgDamage';
        const target = num(g.target);
        const cap = metric === 'battles' ? 1000000 : metric === 'avgDamage' ? 15000 : 100;
        if (target == null || target <= 0 || target > cap) return null;
        const id = g.id.slice(0, 64);
        if (seenGoalIds.has(id)) return null;
        seenGoalIds.add(id);
        return {
          id: id,
          title: typeof g.title === 'string' ? g.title.slice(0, 120) : '',
          metric: metric,
          target: target,
        };
      })
      .filter(Boolean)
      .slice(0, 50);
    if (doc.goals.length > next.goals.length)
      skipped.push({ field: 'goals', reason: 'часть целей отброшена/обрезана' });
    applied.push('goals');
  }
  const dailyGoals = Pm228.sanitizeImportedDailyGoals(doc.dailyGoals);
  if (doc.dailyGoals && !dailyGoals)
    skipped.push({ field: 'dailyGoals', reason: 'цели дня вне диапазона' });
  if (dailyGoals) {
    next.dailyGoals = dailyGoals;
    applied.push('dailyGoals');
  } else if (doc.dailyGoals === null) {
    next.dailyGoals = { targetBattles: 0, targetWinrate: 0 };
    applied.push('dailyGoals');
  }
  if (Array.isArray(doc.watchlist)) {
    // Белый список вотчлиста в форме store {account_id,nickname,region}:
    // пустой ник/битый id/сырые поля не импортируются (AT03).
    const seenWatchIds = new Set();
    next.watchlist = doc.watchlist
      .map((w) => {
        if (!isObj(w)) return null;
        const accountId = w.account_id != null ? w.account_id : w.accountId;
        const nickname = typeof w.nickname === 'string' ? w.nickname : w.name;
        if (!Number.isInteger(accountId) || accountId <= 0) return null;
        if (typeof nickname !== 'string' || !nickname.trim()) return null;
        if (seenWatchIds.has(accountId)) return null;
        seenWatchIds.add(accountId);
        return {
          account_id: accountId,
          nickname: nickname.trim().slice(0, 64),
          region: ['eu', 'na', 'asia'].includes(w.region) ? w.region : 'eu',
        };
      })
      .filter(Boolean)
      .slice(0, 10);
    if (doc.watchlist.length > next.watchlist.length)
      skipped.push({ field: 'watchlist', reason: 'часть вотчлиста отброшена/обрезана' });
    applied.push('watchlist');
  }
  if (isObj(doc.widgetLayout)) {
    const wl = doc.widgetLayout;
    // Неизвестный вид виджета не применяется: старый сохраняется.
    if (['main', 'session', 'tanks', 'post'].includes(wl.widgetView))
      next.widgetView = wl.widgetView;
    else if (wl.widgetView !== undefined)
      skipped.push({ field: 'widgetView', reason: 'неизвестный вид виджета' });
    // ПСЕКР230: позиция за экраном (1e9) сбрасывается к 0, а не теряет виджет.
    const sanePos = (v) => {
      if (!isObj(v) || !Number.isFinite(v.x) || !Number.isFinite(v.y)) return null;
      const coord = (n) => (n >= -10000 && n <= 20000 ? Math.round(n) : 0);
      return { x: coord(v.x), y: coord(v.y) };
    };
    const pos = sanePos(wl.widgetPos);
    if (pos) next.widgetPos = pos;
    if (isObj(wl.widgetPosByDisplay)) {
      const byDisplay = {};
      for (const [k, v] of Object.entries(wl.widgetPosByDisplay).slice(0, 16)) {
        const p2 = sanePos(v);
        if (p2) byDisplay[String(k).slice(0, 64)] = p2;
      }
      next.widgetPosByDisplay = byDisplay;
    }
    applied.push('widgetLayout');
  }
  return {
    ok: true,
    store: next,
    applied: applied,
    appliedFields: clean.applied,
    skipped: skipped,
  };
}

// ---------- п.72: бенчмарк запуска ----------
function median(values) {
  const a = (values || [])
    .filter((v) => Number.isFinite(v))
    .slice()
    .sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
function benchVerdict(samplesMs, budgetMs) {
  // Отрицательные/битые замеры — не «быстрый старт»: отбрасываются, без
  // валидных проб ok честно null, а не true (AT13).
  const valid = (Array.isArray(samplesMs) ? samplesMs : []).filter(
    (v) => Number.isFinite(v) && v >= 0,
  );
  const med = median(valid);
  const budget = Number.isFinite(budgetMs) && budgetMs >= 0 ? budgetMs : null;
  return {
    runs: valid.length,
    medianMs: med,
    budgetMs: budget,
    ok: med != null && budget != null ? med <= budget : null,
  };
}

// ---------- п.73/74: обратная связь + голосование ----------
const FEEDBACK_KINDS = ['bug', 'idea', 'vote', 'other'];
const VOTE_OPTIONS = ['widget', 'stats', 'quests', 'ai', 'site'];
function validateFeedback(input) {
  const i = input || {};
  const kind = FEEDBACK_KINDS.includes(i.kind) ? i.kind : null;
  if (!kind) return { ok: false, message: 'Выберите тип сообщения.' };
  const text = typeof i.text === 'string' ? i.text.trim().slice(0, 2000) : '';
  if (kind === 'vote') {
    if (!VOTE_OPTIONS.includes(i.vote))
      return { ok: false, message: 'Выберите вариант голосования.' };
    return { ok: true, feedback: { kind: kind, vote: i.vote, text: text } };
  }
  if (text.length < 3) return { ok: false, message: 'Напишите хотя бы пару слов.' };
  return { ok: true, feedback: { kind: kind, text: text } };
}

// ---------- п.75: справка в приложении (коротко, без внешних ссылок) ----------
const HELP_ARTICLES = [
  {
    id: 'key',
    title: 'Ключ и вход',
    text: 'Ключ нужен для живых данных. Введите его один раз в настройках — он хранится только на этом ПК.',
  },
  {
    id: 'widget',
    title: 'Виджет',
    text: 'Плашка поверх игры: включение и горячая клавиша — в настройках виджета. Двойной клик возвращает полное окно.',
  },
  {
    id: 'session',
    title: 'Сессия',
    text: 'Сессия считается с запуска отслеживания. Сброс — кнопкой в виджете или на вкладке «Сессия».',
  },
  {
    id: 'update',
    title: 'Обновления',
    text: 'Проверка обновлений — в настройках. Бета-канал там же: ранние версии, стабильный канал не трогается.',
  },
  {
    id: 'backup',
    title: 'Настройки: экспорт и импорт',
    text: 'Файл настроек не содержит ключей и лицензии. Импорт битого файла ничего не ломает.',
  },
  {
    id: 'card',
    title: 'Карточка PNG',
    text: 'Карточка аккаунта и сессии копируется в буфер или сохраняется файлом. Только ваши цифры.',
  },
  {
    id: 'link',
    title: 'Ссылки blitz-stats://',
    text: 'Ссылка вида blitz-stats://tab/session открывает нужную вкладку, blitz-stats://tank/123 — танк.',
  },
  {
    id: 'diag',
    title: 'Диагностика',
    text: 'Вкладка «Диагностика» показывает здоровье приложения и форму сообщения о проблеме.',
  },
];
function searchHelp(query) {
  const q = String(query || '')
    .trim()
    .toLowerCase();
  if (!q) return HELP_ARTICLES.slice();
  return HELP_ARTICLES.filter((a) => (a.title + ' ' + a.text).toLowerCase().includes(q));
}

// ---------- п.80: deep-link blitz-stats:// ----------
const DEEP_LINK_TABS = ['main', 'session', 'vehicles', 'settings', 'diagnostics', 'progress'];
function parseDeepLink(url) {
  if (typeof url !== 'string' || url.length > 256) return null;
  for (let i = 0; i < url.length; i++) {
    const code = url.charCodeAt(i);
    if (code < 32 || code === 127) return null;
  }
  let u;
  try {
    u = new URL(url);
  } catch (_e) {
    return null;
  }
  if (u.protocol !== 'blitz-stats:') return null;
  // Пустые ?/# URL-парсер прячет (search/hash пусты) — режем по сырой
  // строке: deep-link без query/fragment в любом виде (AT28).
  if (url.includes('?') || url.includes('#')) return null;
  // Credentials/порт/query/fragment в deep-link — не наш формат:
  // blitz-stats://user:pass@tab/session и tab:8080 отклоняются.
  if (u.username || u.password || u.port || u.search || u.hash) return null;
  // Двойной слэш внутри пути (tab//session) — не наш формат; легальная
  // форма ///tab/session начинается с трёх слэшей после схемы.
  if (u.pathname.includes('//') && !url.startsWith('blitz-stats:///')) return null;
  let host = u.hostname.toLowerCase();
  let seg = u.pathname.replace(/^\/+/, '').split('/').filter(Boolean);
  // Формы без // (blitz-stats:tab/session) и с /// (blitz-stats:///tab/session):
  // hostname пуст, первый сегмент пути — хост. Регистр хоста/вкладки не важен.
  if (!host && seg.length) {
    host = seg[0].toLowerCase();
    seg = seg.slice(1);
  }
  if (host === 'tab' && seg.length === 1 && DEEP_LINK_TABS.includes(seg[0].toLowerCase())) {
    return { action: 'tab', tab: seg[0].toLowerCase() };
  }
  // Tank id — как IPC id: положительный, без ведущих нулей и в
  // разумных границах (tank/0 и tank/9999999999 — отказ).
  if (host === 'tank' && seg.length === 1 && /^[1-9]\d{0,8}$/.test(seg[0])) {
    return { action: 'tank', tankId: Number(seg[0]) };
  }
  if (host === 'widget' && seg.length === 0) return { action: 'widget' };
  if (host === 'session' && seg.length === 0) return { action: 'tab', tab: 'session' };
  return null;
}
function deepLinkFromArgv(argv) {
  for (const a of argv || []) {
    const parsed = parseDeepLink(a);
    if (parsed) return parsed;
  }
  return null;
}

// ---------- п.81: сезонные события поверх квестов ----------
function seasonOf(date) {
  // ПА4-ВАЛ230: битая дата — null, не «осенний сезон» (NaN месяц падал в else).
  const d = date == null ? new Date() : date instanceof Date ? date : new Date(date);
  if (!Number.isFinite(d.getTime())) return null;
  const m = d.getMonth();
  if (m === 11 || m <= 1) return { id: 'winter', title: 'Зимний сезон' };
  if (m <= 4) return { id: 'spring', title: 'Весенний сезон' };
  if (m <= 7) return { id: 'summer', title: 'Летний сезон' };
  return { id: 'autumn', title: 'Осенний сезон' };
}
// Личные цели сезона из своих цифр: без выдуманных наград, только вехи.
function seasonalQuests(input, date) {
  const i = input || {};
  const season = seasonOf(date);
  if (!season) return { season: null, quests: [] };
  const battles = Math.max(0, Math.floor(num(i.sessionBattles) || 0));
  // Победы не больше боёв и не отрицательные: прогресс -5/99 при -5 боёв — ложь.
  const wins = Math.min(battles, Math.max(0, Math.floor(num(i.sessionWins) || 0)));
  return {
    season: season,
    quests: [
      {
        id: season.id + '-battles-25',
        title: season.title + ': 25 боёв',
        progress: Math.min(battles, 25),
        target: 25,
        done: battles >= 25,
      },
      {
        id: season.id + '-wins-15',
        title: season.title + ': 15 побед',
        progress: Math.min(wins, 15),
        target: 15,
        done: wins >= 15,
      },
    ],
  };
}

// ---------- п.82: i18n-линт + псевдо-локализация ----------
function i18nLint(dicts, baseLang) {
  const baseName = baseLang || 'ru';
  const problems = [];
  if (!isObj(dicts) || !isObj(dicts[baseName])) {
    return { ok: false, problems: ['нет базового словаря ' + baseName] };
  }
  const base = dicts[baseName];
  const placeholders = (v) =>
    typeof v === 'string' ? [...v.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort() : [];
  for (const k of Object.keys(base)) {
    if (typeof base[k] !== 'string' || !base[k].trim()) {
      problems.push(baseName + ': пустой ключ ' + k);
    }
  }
  for (const lang of Object.keys(dicts)) {
    if (lang === baseName) continue;
    if (!isObj(dicts[lang])) {
      problems.push(lang + ': словарь не объект');
      continue;
    }
    for (const k of Object.keys(base)) {
      if (!dicts[lang][k]) problems.push(lang + ': нет ключа ' + k);
      else if (typeof dicts[lang][k] !== 'string' || !dicts[lang][k].trim()) {
        problems.push(lang + ': пустой ключ ' + k);
      } else if (placeholders(base[k]).join(',') !== placeholders(dicts[lang][k]).join(',')) {
        problems.push(lang + ': плейсхолдеры ключа ' + k + ' не совпадают с базовыми');
      }
    }
    for (const k of Object.keys(dicts[lang])) {
      if (!(k in base)) problems.push(lang + ': лишний ключ ' + k);
    }
  }
  return { ok: problems.length === 0, problems: problems };
}
function pseudoLocalize(text) {
  const map = {
    а: 'à',
    е: 'è',
    о: 'ò',
    р: 'ř',
    с: 'š',
    х: 'ẋ',
    у: 'ý',
    A: 'À',
    B: 'Ɓ',
    E: 'È',
    O: 'Ò',
    P: 'Þ',
    C: 'Ç',
  };
  const body = String(text || '')
    .split('')
    .map((ch) => map[ch] || ch)
    .join('');
  return '[!! ' + body + ' !!]'; // +~40% длины: ловит переполнение узкого виджета
}
// Оценка переполнения: ширина текста ≈ символы × charPx при ширине виджета.
function pseudoOverflow(strings, widthPx, charPx) {
  // Битые параметры оценки — не «всё влезает»: overflow честно true,
  // пока ширину/кегль не зададут валидно (AT12).
  const valid = Number.isFinite(widthPx) && widthPx > 0 && Number.isFinite(charPx) && charPx > 0;
  const w = valid ? widthPx : 340;
  const cp = valid ? charPx : 7;
  return (Array.isArray(strings) ? strings : []).map((s) => {
    const pseudo = pseudoLocalize(s);
    const estPx = Math.round(pseudo.length * cp);
    return { text: s, pseudo: pseudo, estPx: estPx, overflow: !valid || estPx > w };
  });
}

// ---------- п.69: OS-уведомления с click-обработчиком ----------
// Находка глубокого анализа 12 Dec 06:46: у уведомлений не было click —
// клик по тосту Windows не фокусировал приложение. Единый фабричный
// путь: каждое уведомление регистрирует click -> onClick(tab).
function createNotifier(deps) {
  const d = deps || {};
  // Живые уведомления удерживаются до close/click/failed: call-sites
  // возвращаемое значение игнорируют, а без ссылки Windows может
  // собрать уведомление GC до клика пользователя.
  const live = new Set();
  return function notify(opts, tab) {
    try {
      const Notification = d.Notification;
      if (!Notification || (Notification.isSupported && !Notification.isSupported())) return null;
      // Белый список полей и капы длины: title на 5000 символов, actions
      // и timeoutType:'never' от вызывающего в OS не уходят.
      const o = opts && typeof opts === 'object' ? opts : {};
      const clean = {
        title: typeof o.title === 'string' ? o.title.slice(0, 128) : 'Blitz Stats',
        body: typeof o.body === 'string' ? o.body.slice(0, 512) : '',
        silent: o.silent === true,
      };
      if (typeof o.icon === 'string' && o.icon) clean.icon = o.icon;
      const n = new Notification(clean);
      live.add(n);
      const release = () => {
        live.delete(n);
      };
      if (typeof n.on === 'function') {
        n.on('click', () => {
          release();
          try {
            if (typeof d.onClick === 'function') d.onClick(tab || null);
          } catch (_e) {
            /* клик не роняет приложение */
          }
        });
        n.on('close', release);
        n.on('failed', release);
      }
      n.show();
      return n;
    } catch (_e) {
      return null;
    }
  };
}

module.exports = {
  createNotifier: createNotifier,
  validateWgResponse: validateWgResponse,
  WG_FIXTURES: WG_FIXTURES,
  WG_STAT_FIELDS: WG_STAT_FIELDS,
  CHAOS_SCENARIOS: CHAOS_SCENARIOS,
  chaosFetch: chaosFetch,
  ipcDomain: ipcDomain,
  buildIpcRegistry: buildIpcRegistry,
  changelogCheck: changelogCheck,
  lockfileCheck: lockfileCheck,
  accountCardData: accountCardData,
  renderAccountCardSvg: renderAccountCardSvg,
  TOUR_STEPS: TOUR_STEPS,
  tourShouldShow: tourShouldShow,
  effectiveBetaChannel: effectiveBetaChannel,
  betaChannelFileName: betaChannelFileName,
  createOcrClient: createOcrClient,
  SETTINGS_BACKUP_VERSION: SETTINGS_BACKUP_VERSION,
  buildSettingsBackup: buildSettingsBackup,
  parseSettingsBackup: parseSettingsBackup,
  applySettingsBackup: applySettingsBackup,
  stripSecrets: stripSecrets,
  median: median,
  benchVerdict: benchVerdict,
  FEEDBACK_KINDS: FEEDBACK_KINDS,
  VOTE_OPTIONS: VOTE_OPTIONS,
  validateFeedback: validateFeedback,
  HELP_ARTICLES: HELP_ARTICLES,
  searchHelp: searchHelp,
  DEEP_LINK_TABS: DEEP_LINK_TABS,
  parseDeepLink: parseDeepLink,
  deepLinkFromArgv: deepLinkFromArgv,
  seasonOf: seasonOf,
  seasonalQuests: seasonalQuests,
  i18nLint: i18nLint,
  pseudoLocalize: pseudoLocalize,
  pseudoOverflow: pseudoOverflow,
};
