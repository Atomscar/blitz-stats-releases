// Blitz Stats — раздел А4 списка 2.2.8 (пакет П4, п.53–87).
// Чистые функции без Electron: сеть/процессы/файлы инжектятся снаружи.
// Свой валидатор вместо Zod (п.53): ноль новых зависимостей в .exe,
// схемы — те же поля, что читает main.js; сторож полей п.50 (section-a3)
// ловит пропажу полей, этот модуль — неверные типы/значения.

const Pm228 = require('./pm228.js'); // ПМ 07:26: белый список импорта настроек
function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function num(v) {
  // ПА4-ВАЛ230: строгое число — Number(null)===0 маскировал battles:null.
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
function esc(s) {
  return String(s == null ? '' : s)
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
function checkStatBlock(errors, path, block, required) {
  if (!isObj(block)) {
    errors.push({ path: path, message: 'нет объекта статистики' });
    return;
  }
  for (const f of WG_STAT_FIELDS) {
    if (block[f] === undefined) {
      if (required) errors.push({ path: path + '.' + f, message: 'поле пропало' });
      continue;
    }
    const n = num(block[f]);
    if (n == null || n < 0 || !Number.isInteger(n)) {
      errors.push({ path: path + '.' + f, message: 'не неотрицательное целое: ' + block[f] });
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
}
// kind: accountInfo | accountList | tanksStats | encyclopediaVehicles | error
function validateWgResponse(kind, payload) {
  const errors = [];
  if (!isObj(payload)) return { ok: false, errors: [{ path: '$', message: 'ответ не объект' }] };
  if (payload.status === 'error') {
    const e = payload.error;
    if (!isObj(e) || typeof e.message !== 'string' || num(e.code) == null) {
      errors.push({ path: '$.error', message: 'ошибка WG без code/message' });
    }
    return { ok: errors.length === 0, errors: errors, wgError: true };
  }
  if (payload.status !== 'ok') {
    errors.push({ path: '$.status', message: 'status не ok/error: ' + payload.status });
    return { ok: false, errors: errors };
  }
  if (kind === 'accountInfo') {
    if (!isObj(payload.data)) errors.push({ path: '$.data', message: 'data не объект' });
    else if (!Object.keys(payload.data).length) {
      // ПА4-ВАЛ230: пустой data:{} — не валидный ответ (нет ни одного id).
      errors.push({ path: '$.data', message: 'data пуст: нет ни одного аккаунта' });
    } else {
      for (const id of Object.keys(payload.data)) {
        const acc = payload.data[id];
        if (acc == null) continue; // WG отдаёт null для несуществующего id — норма
        if (!isObj(acc)) {
          errors.push({ path: '$.data.' + id, message: 'аккаунт не объект' });
          continue;
        }
        if (typeof acc.nickname !== 'string' || !acc.nickname) {
          errors.push({ path: '$.data.' + id + '.nickname', message: 'нет ника' });
        }
        if (num(acc.account_id) == null || String(acc.account_id) !== String(id)) {
          errors.push({
            path: '$.data.' + id + '.account_id',
            message: 'account_id не совпадает с ключом записи: ' + acc.account_id,
          });
        }
        const st = acc.statistics;
        if (!isObj(st))
          errors.push({ path: '$.data.' + id + '.statistics', message: 'нет statistics' });
        else {
          checkStatBlock(errors, '$.data.' + id + '.statistics.all', st.all, true);
          if (st.rating)
            checkStatBlock(errors, '$.data.' + id + '.statistics.rating', st.rating, false);
        }
      }
    }
  } else if (kind === 'accountList') {
    if (!Array.isArray(payload.data)) errors.push({ path: '$.data', message: 'data не массив' });
    else {
      payload.data.forEach((p, i) => {
        if (!isObj(p) || num(p.account_id) == null || typeof p.nickname !== 'string') {
          errors.push({ path: '$.data[' + i + ']', message: 'нет account_id/nickname' });
        }
      });
    }
  } else if (kind === 'tanksStats') {
    if (!isObj(payload.data)) errors.push({ path: '$.data', message: 'data не объект' });
    else {
      for (const id of Object.keys(payload.data)) {
        const rows = payload.data[id];
        if (rows == null) continue;
        if (!Array.isArray(rows)) {
          errors.push({ path: '$.data.' + id, message: 'танки не массив' });
          continue;
        }
        rows.forEach((t, i) => {
          const p = '$.data.' + id + '[' + i + ']';
          if (!isObj(t) || num(t.tank_id) == null) {
            errors.push({ path: p, message: 'нет tank_id' });
            return;
          }
          const mom = t.mark_of_mastery;
          if (mom !== undefined && (!Number.isInteger(mom) || mom < 0 || mom > 4)) {
            errors.push({
              path: p + '.mark_of_mastery',
              message: 'знак классности вне 0..4: ' + mom,
            });
          }
          checkStatBlock(errors, p + '.all', t.all, false);
        });
      }
    }
  } else if (kind === 'encyclopediaVehicles') {
    if (!isObj(payload.data)) errors.push({ path: '$.data', message: 'data не объект' });
    else {
      for (const id of Object.keys(payload.data)) {
        const v = payload.data[id];
        if (!isObj(v) || typeof v.name !== 'string' || num(v.tier) == null) {
          errors.push({ path: '$.data.' + id, message: 'нет name/tier' });
        } else if (v.tier < 1 || v.tier > 10) {
          errors.push({ path: '$.data.' + id + '.tier', message: 'уровень вне 1..10' });
        }
      }
    }
  } else {
    errors.push({ path: '$', message: 'неизвестный kind: ' + kind });
  }
  return { ok: errors.length === 0, errors: errors };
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
function chaosFetch(fetchImpl, scenarioId) {
  const sc = CHAOS_SCENARIOS.find((s) => s.id === scenarioId);
  if (!sc) return fetchImpl;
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
    if (!isObj(e) || !/^\d+\.\d+\.\d+$/.test(e.version || ''))
      errors.push('запись ' + i + ': нет version');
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
  const pkgs = lock?.packages || {};
  for (const name of Object.keys(pkgs)) {
    const p = pkgs[name] || {};
    if (!p.resolved) continue;
    // Локальный vendor-override (register-scheme): link на tools/vendor/
    // внутри репозитория — не сетевой хост и без integrity по контракту npm.
    if (p.link === true && /^tools\/vendor\/[A-Za-z0-9._-]+$/.test(p.resolved)) continue;
    let host = '';
    try {
      host = new URL(p.resolved).host;
    } catch (_e) {
      problems.push(name + ': битый resolved ' + p.resolved);
      continue;
    }
    // Git-зависимость допустима только с пином по полному коммиту
    // (register-scheme от discord-rpc: git+ssh + #<40 hex>, integrity
    // для git npm не пишет — пин коммита и есть фиксация).
    const gitPinned =
      /^git\+(https|ssh):\/\//.test(p.resolved) && /#[0-9a-f]{40}$/.test(p.resolved);
    if (!hosts.includes(host) && !gitPinned) problems.push(name + ': чужой хост ' + host);
    if (p.resolved.startsWith('http://')) problems.push(name + ': http вместо https');
    if (!p.integrity && name !== '' && !gitPinned) problems.push(name + ': нет integrity');
  }
  return { ok: problems.length === 0, problems: problems, packages: Object.keys(pkgs).length };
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
    return n != null && n >= 0 && n <= 100 ? n + '%' : null;
  };
  const dmg = (v) => {
    const n = num(v);
    return n != null && n >= 0 ? Math.round(n) : null;
  };
  const regular = count(c.regularBattles);
  const total = count(c.totalBattles);
  const battles = regular != null && regular > 0 ? regular : total != null ? total : regular;
  const rows = [
    ['Боёв', battles],
    ['Винрейт', pct(c.winrate)],
    ['Средний урон', dmg(c.avgDamage)],
    ['Точность', pct(c.hitRate)],
    ['Выживаемость', pct(c.survival)],
  ].map((r) => ({ label: r[0], value: r[1] == null ? '—' : String(r[1]) }));
  const sBattles = count(s.battles);
  return {
    nickname: String(i.nickname || '').slice(0, 32),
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
  const d = data || accountCardData({});
  const rows = d.rows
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
  const ses = d.session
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
  const timeoutMs = o.timeoutMs || 120000;
  let child = null;
  let seq = 0;
  const pending = new Map();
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
  function ensureChild() {
    if (child) return child;
    if (typeof o.fork !== 'function') throw new Error('utilityProcess недоступен');
    const c = o.fork(o.scriptPath);
    child = c;
    c.on('message', (msg) => {
      if (!msg || !pending.has(msg.id)) return;
      const p = pending.get(msg.id);
      if (p.owner !== c) return; // ответ старого воркера чужому запросу
      pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.ok) p.resolve(msg.result);
      else p.reject(new Error(msg.error || 'OCR worker error'));
    });
    c.on('exit', (code) => failAll(new Error('OCR worker exited: ' + code), c));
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
    try {
      const c = ensureChild();
      const id = ++seq;
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          try {
            if (c.kill) c.kill();
          } catch (_e) {
            /* ignore */
          }
          // Воркер убит: остальные его запросы тоже честно падают сейчас,
          // а не висят до своих таймаутов; запросы нового воркера не трогаем.
          failAll(new Error('OCR timeout'), c);
          reject(new Error('OCR timeout'));
        }, timeoutMs);
        if (timer.unref) timer.unref();
        pending.set(id, { resolve: resolve, reject: reject, timer: timer, owner: c });
        try {
          c.postMessage({
            id: id,
            type: type,
            imagePath: imagePath,
            geometry: geometry,
            langPath: o.langPath || '',
          });
        } catch (e) {
          pending.delete(id);
          clearTimeout(timer);
          reject(e);
        }
      });
    } catch (e) {
      if (type === 'recognize' && typeof o.fallback === 'function')
        return o.fallback(imagePath, geometry);
      throw e;
    }
  }
  return {
    recognize: recognize,
    recognizeText: recognizeText,
    stop: function stop() {
      try {
        if (child?.kill) child.kill();
      } catch (_e) {
        /* ignore */
      }
      failAll(new Error('OCR client stopped'));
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
  /(apiKey|aiKey|geminiKey|analyticsKey|license|hwid|token|password|secret|wgAuth|discordClientId|application_?id|api_?key|client_?id|clientSecret|credential|private_?key|access_?key|wg_?key|cookie|(^|_)auth(_|$)|authToken)/i;
function stripSecrets(value, depth) {
  if (depth > 8) return null;
  if (Array.isArray(value)) return value.slice(0, 5000).map((v) => stripSecrets(v, depth + 1));
  if (isObj(value)) {
    const out = {};
    for (const k of Object.keys(value)) {
      if (SECRET_KEY_RE.test(k)) continue;
      out[k] = stripSecrets(value[k], depth + 1);
    }
    return out;
  }
  return value;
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
    sessionBattles: stripSecrets(
      Array.isArray(s.sessionBattles) ? s.sessionBattles.slice(-500) : [],
      0,
    ),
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
  if (typeof text !== 'string' || text.length > 5 * 1024 * 1024) {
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
  return {
    ok: true,
    doc: {
      settings: stripSecrets(doc.settings, 0),
      session: isObj(doc.session) ? stripSecrets(doc.session, 0) : null,
      sessionBattles: Array.isArray(doc.sessionBattles)
        ? stripSecrets(doc.sessionBattles.slice(-500), 0)
        : [],
      goals: Array.isArray(doc.goals) ? stripSecrets(doc.goals, 0) : [],
      dailyGoals: isObj(doc.dailyGoals) ? stripSecrets(doc.dailyGoals, 0) : null,
      watchlist: Array.isArray(doc.watchlist) ? stripSecrets(doc.watchlist, 0) : [],
      // Старые файлы без widgetLayout импортируются как раньше (null).
      widgetLayout: isObj(doc.widgetLayout) ? stripSecrets(doc.widgetLayout, 0) : null,
    },
  };
}
// Чистое применение: текущий store не мутируется; секреты текущего
// store сохраняются (импорт их не затирает), откат = прежний объект.
function applySettingsBackup(store, parsed) {
  if (!parsed?.ok) return { ok: false, message: parsed?.message || 'Битый файл.' };
  const cur = store || {};
  const next = JSON.parse(JSON.stringify(cur));
  const secrets = {};
  for (const k of Object.keys(cur.settings || {})) {
    if (SECRET_KEY_RE.test(k)) secrets[k] = cur.settings[k];
  }
  // ПМ 07:26: файл не включает consent-переключатели и не пишет мусор:
  // белый список полей/типов/диапазонов, пропущенное — честным списком.
  const clean = Pm228.sanitizeImportedSettings(parsed.doc.settings, cur.settings || {});
  next.settings = Object.assign({}, clean.settings, secrets);
  const skipped = clean.skipped.slice();
  const session = Pm228.sanitizeImportedSession(parsed.doc.session);
  if (parsed.doc.session && !session)
    skipped.push({ field: 'session', reason: 'битая сессия в файле' });
  if (session) next.session = session;
  const applied = ['settings'];
  if (session) applied.push('session');
  if (parsed.doc.sessionBattles.length) {
    // ПСЕКР230: битые записи чистятся по полям (win:'yes', tank:{}, at:'garbage'
    // не импортируются как есть).
    next.sessionBattles = parsed.doc.sessionBattles
      .filter((b) => isObj(b) && Number.isFinite(b.damage) && b.damage >= 0 && b.damage <= 100000)
      .map((b) => ({
        at:
          typeof b.at === 'string' && Number.isFinite(Date.parse(b.at))
            ? new Date(Date.parse(b.at)).toISOString()
            : null,
        damage: Math.round(b.damage),
        win: typeof b.win === 'boolean' ? b.win : null,
        tank: typeof b.tank === 'string' ? b.tank.slice(0, 64) : null,
        tankId: Number.isFinite(b.tankId) ? b.tankId : null,
        frags: Number.isFinite(b.frags) && b.frags >= 0 ? Math.floor(b.frags) : null,
        xp: Number.isFinite(b.xp) && b.xp >= 0 ? Math.floor(b.xp) : null,
        credits: Number.isFinite(b.credits) && b.credits >= 0 ? Math.floor(b.credits) : null,
      }))
      .slice(-500);
    if (next.sessionBattles.length) applied.push('sessionBattles');
  }
  if (parsed.doc.goals.length) {
    next.goals = parsed.doc.goals
      .filter(
        (g) => g && typeof g === 'object' && typeof g.id === 'string' && Number.isFinite(g.target),
      )
      .slice(0, 50);
    if (next.goals.length) applied.push('goals');
  }
  const dailyGoals = Pm228.sanitizeImportedDailyGoals(parsed.doc.dailyGoals);
  if (parsed.doc.dailyGoals && !dailyGoals)
    skipped.push({ field: 'dailyGoals', reason: 'цели дня вне диапазона' });
  if (dailyGoals) {
    next.dailyGoals = dailyGoals;
    applied.push('dailyGoals');
  }
  if (parsed.doc.watchlist.length) {
    next.watchlist = parsed.doc.watchlist
      .filter(
        (w) =>
          w &&
          typeof w === 'object' &&
          (typeof w.nickname === 'string' || Number.isFinite(w.accountId)),
      )
      .slice(0, 100);
    if (next.watchlist.length) applied.push('watchlist');
  }
  if (isObj(parsed.doc.widgetLayout)) {
    const wl = parsed.doc.widgetLayout;
    if (typeof wl.widgetView === 'string' && wl.widgetView.length <= 32)
      next.widgetView = wl.widgetView;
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
  const med = median(samplesMs);
  return {
    runs: (samplesMs || []).length,
    medianMs: med,
    budgetMs: budgetMs,
    ok: med != null && budgetMs != null ? med <= budgetMs : null,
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
const DEEP_LINK_TABS = ['main', 'session', 'vehicles', 'settings', 'diagnostics'];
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
  const host = u.hostname.toLowerCase();
  const seg = u.pathname.replace(/^\/+/, '').split('/').filter(Boolean);
  if (host === 'tab' && seg.length === 1 && DEEP_LINK_TABS.includes(seg[0])) {
    return { action: 'tab', tab: seg[0] };
  }
  if (host === 'tank' && seg.length === 1 && /^\d{1,10}$/.test(seg[0])) {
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
  const base = dicts?.[baseLang || 'ru'] || {};
  const problems = [];
  for (const lang of Object.keys(dicts || {})) {
    if (lang === (baseLang || 'ru')) continue;
    for (const k of Object.keys(base)) {
      if (!dicts[lang][k]) problems.push(lang + ': нет ключа ' + k);
      else if (typeof dicts[lang][k] !== 'string' || !dicts[lang][k].trim()) {
        problems.push(lang + ': пустой ключ ' + k);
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
  const w = widthPx || 340;
  const cp = charPx || 7;
  return (strings || []).map((s) => {
    const pseudo = pseudoLocalize(s);
    const estPx = Math.round(pseudo.length * cp);
    return { text: s, pseudo: pseudo, estPx: estPx, overflow: estPx > w };
  });
}

// ---------- п.69: OS-уведомления с click-обработчиком ----------
// Находка глубокого анализа 12 Dec 06:46: у уведомлений не было click —
// клик по тосту Windows не фокусировал приложение. Единый фабричный
// путь: каждое уведомление регистрирует click -> onClick(tab).
function createNotifier(deps) {
  const d = deps || {};
  return function notify(opts, tab) {
    try {
      const Notification = d.Notification;
      if (!Notification || (Notification.isSupported && !Notification.isSupported())) return null;
      const n = new Notification(opts || {});
      if (typeof n.on === 'function' && typeof d.onClick === 'function') {
        n.on('click', () => {
          try {
            d.onClick(tab || null);
          } catch (_e) {
            /* клик не роняет приложение */
          }
        });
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
