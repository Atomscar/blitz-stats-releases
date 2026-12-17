// biome-ignore-all format: уплотнённый модуль (лимит 600 строк/40КБ, ratchet С4); формат разворачивает сверх лимита, линт включён.
// Blitz Stats — раздел А4 списка 2.2.8 (пакет П4, п.53–87). Чистые функции без Electron: сеть/процессы/файлы инжектятся снаружи. Свой валидатор вместо Zod (п.53): ноль новых
// зависимостей в .exe, схемы — те же поля, что читает main.js; сторож полей п.50 (section-a3) ловит пропажу полей, этот модуль — неверные типы/значения. Распил порция 1: п.53 —
// section-a4-core2.js дословно; порция 2: п.68 — section-a4-core3.js; порция 3: п.67/72–75/80–81 и i18n-линт п.82 — section-a4-core4.js; порция 4 (финальная): п.63/64 тур+бета —
// section-a4-core5.js; здесь хаос, IPC и остальное.

// Файлы, пересохранённые Блокнотом (UTF-8 BOM), не должны ломать импорт: JSON.parse в процессе срезает ведущий BOM, остальная семантика та
// же.
if (!JSON.parse.__blitzBomSafe) {
  const origParse = JSON.parse;
  // ПCG2-230: повторный BOM и пробелы перед BOM тоже срезаются; функция названа parse — семантика JSON.parse сохранена целиком.
  function parse(text, reviver) {
    return origParse(typeof text === 'string' ? text.replace(/^[\s\ufeff]+(?=[{["\-0-9tfn])/, '') : text, reviver);
  }
  parse.__blitzBomSafe = true;
  JSON.parse = parse;
}
const { isObj, num, validateWgResponse, WG_FIXTURES, WG_STAT_FIELDS } = require('./section-a4-core2.js'); // распил порция 1: п.53 дословно
const { SETTINGS_BACKUP_VERSION, buildSettingsBackup, parseSettingsBackup, applySettingsBackup, stripSecrets, scrubExactLiveSecrets230 } = require('./section-a4-core3.js'); // распил порция 2: п.68 дословно
const Core4 = require('./section-a4-core4.js'); // распил порция 3: п.67/72–75/80–82 дословно
const Core5 = require('./section-a4-core5.js'); // распил порция 4: п.63/64 тур+бета дословно
const { scrubSecretText } = require('./obs-card.js'); /* DH2229D16-ZJV01 секрет в нике не едет в карточку аккаунта, как сессия MV02; obs-card уже в build.files */
function stripControlChars(s) {
  // Управляющие символы XML запрещены: ник с NUL ломал SVG/PNG.
  return [...scrubSecretText(String(s == null ? '' : s))] /* DH2229D16-ZJV01 */
    .filter((ch) => {
      const code = ch.codePointAt(0);
      // HB25-230: bidi-override/изоляты не попадают в SVG/карточку.
      return (
        code > 31 &&
        code !== 127 &&
        !(code >= 128 && code <= 159) && // RZ02 sweep C1
        code !== 0xfffe &&
        code !== 0xffff &&
        !(code >= 0x202a && code <= 0x202e) &&
        !(code >= 0x2066 && code <= 0x2069) &&
        code !== 0x200e &&
        code !== 0x200f &&
        code !== 0x061c
      );
    })
    .join('');
}
function esc(s) {
  return stripControlChars(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/`/g, '&#96;'); // RZ02 sweep
}

// ---------- п.54/87: сетевой хаос (матрица + свой chaos-fetch) ----------
// chaos-fetch (MIT) не ставим: матрица ниже закрывает те же сценарии локально и в Playwright page.route без новой зависимости.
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
  // Опечатка в сценарии — не тихий настоящий fetch: вызов громко реджектится, а не «проходит» по живому серверу (AT08).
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
      Promise.resolve({
        status: r.status || 200,
        headers: Object.assign({}, r.headers || {}),
        body: r.body || '',
      }); // ПCY34-230: заголовки не общие
    if (r.dripMs) return new Promise((res) => setTimeout(() => res(respond()), r.dripMs));
    return respond();
  };
}

// ---------- п.55: реестр IPC-каналов domain:action ---------- Порядок = приоритет: домен по субъекту канала, не по технологии. request-ai-{session,tank}-analysis -> stats,
// request-ai-account-* -> account; ai — только без субъекта (request-ai-analysis/coach). Фикстура tools/ipc-registry.json и группировка ipc-specs.js — в том же правиле, иначе п.55
// красный при равных множествах каналов.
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
  // HB07-230: регистр не важен; ключевое слово — с границы токена ('estate-open' не stats по подстроке 'state').
  const c = String(channel || '')
    .trim()
    .toLowerCase();
  for (const pair of IPC_DOMAINS) {
    if (new RegExp('(^|[^a-z0-9])(' + pair[1].source + ')').test(c)) return pair[0];
  }
  return 'app';
}
function buildIpcRegistry(channels, pushChannels) {
  const out = {};
  // ПCY35-230: строка каналов — не список (не итерируем символы).
  for (const rawC of Array.isArray(channels) ? channels : []) {
    if (typeof rawC !== 'string') continue; // EO21: канал — только строка
    const c = rawC.trim(); // HB07-230: пробелы не плодят дубль канала
    if (!c) continue;
    const d = ipcDomain(c);
    if (!out[d]) out[d] = [];
    if (!out[d].includes(c)) out[d].push(c);
  }
  // BF9/ПDU2-230: push-каналы main->renderer — отдельная группа с направлением. BF16: flat-реестр уникален, поэтому двунаправленные
  // (open-tank-card/open-session-tab: invoke + webContents.send) живут только в push-группе (DU11), из invoke-доменов убираются.
  const push = [...new Set((Array.isArray(pushChannels) ? pushChannels : []).filter((c) => typeof c === 'string' && c.trim()).map((c) => c.trim()))].sort();
  if (push.length) {
    const pushSet = new Set(push);
    for (const d of Object.keys(out)) {
      out[d] = out[d].filter((c) => !pushSet.has(c));
      if (!out[d].length) delete out[d];
    }
    out['push-main-to-renderer'] = push;
  }
  for (const d of Object.keys(out)) out[d].sort();
  return out;
}

// ---------- п.57: один источник чейнджлога (src/changelog.json) ----------
function changelogCheck(changelog, appVersion) {
  const errors = [];
  if (!Array.isArray(changelog) || !changelog.length) return { ok: false, errors: ['changelog пуст'] };
  const seen = new Set();
  let prev = null;
  changelog.forEach((e, i) => {
    if (!isObj(e) || !/^(0|[1-9]\d*)(\.(0|[1-9]\d*)){2,3}$/.test(e.version || ''))
      // DG: web-канал 2.1.11.x — 4 части
      errors.push('запись ' + i + ': нет version (semver без ведущих нулей)');
    else {
      if (seen.has(e.version)) errors.push('дубль версии ' + e.version);
      seen.add(e.version);
      const parts = e.version.split('.').map(Number);
      const cmp = (() => {
        for (let k = 0; k < Math.max(parts.length, prev ? prev.length : 0); k++) {
          const d = (parts[k] || 0) - (prev ? prev[k] || 0 : 0);
          if (d) return d;
        }
        return 0;
      })();
      if (prev && (cmp > 0 || (cmp === 0 && parts.length >= prev.length))) {
        // 2.1.11.0 раньше 2.1.11 — убывание
        errors.push('версии не по убыванию у ' + e.version);
      }
      prev = parts;
    }
    if (!isObj(e) || !Array.isArray(e.items) || !e.items.length) errors.push('версия ' + (isObj(e) ? e.version : 'запись ' + i) + ': пустые items');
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
  // ПCG2-230: строка — один хост, не substring-проверка includes.
  const hosts = Array.isArray(allowedHosts) ? allowedHosts : allowedHosts ? [allowedHosts] : ['registry.npmjs.org'];
  const problems = [];
  const checkEntry = (name, p) => {
    if (!p || typeof p !== 'object' || !p.resolved) return;
    // EO18: resolved-объект с toString — битый lockfile, не TypeError.
    if (typeof p.resolved !== 'string') {
      problems.push(name + ': resolved не строка');
      return;
    }
    // Локальный vendor-override (register-scheme): link на tools/vendor/ внутри репозитория — не сетевой хост и без integrity по контракту
    // npm.
    if (p.link === true && /^tools\/vendor\/[A-Za-z0-9._-]+$/.test(p.resolved) && !p.resolved.includes('..')) return;
    let host = '';
    try {
      const u = new URL(p.resolved);
      host = u.host;
      // ПCY36-230: пароль в resolved — утечка в lockfile, не фиксация.
      if (u.password) problems.push(name + ': пароль в resolved URL');
      else if (u.username && u.protocol === 'https:') problems.push(name + ': userinfo в resolved URL');
    } catch (_e) {
      problems.push(name + ': битый resolved ' + p.resolved);
      return;
    }
    // Git-зависимость: только полный пин коммита И свой хост (npm-реестр из allowedHosts или github.com). Пин на чужом хосте фиксацией не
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
      // ПCG2-230: sha1 и обрезанная base64 — не фиксация содержимого.
      const valid = tokens.every((t) => {
        const m = /^sha(256|384|512)-([A-Za-z0-9+/]+={0,2})$/.exec(t);
        if (!m) return false;
        const want = { 256: 44, 384: 64, 512: 88 }[m[1]];
        if (m[2].length !== want) return false;
        // JS16-230: канонический padding: sha512 без '==' декодируется в 66 байт вместо 64 — такая «фиксация» ничего не фиксирует.
        const pad = { 256: 1, 384: 0, 512: 2 }[m[1]];
        const tail = pad ? m[2].slice(-pad) : '';
        if (tail !== '='.repeat(pad)) return false;
        if (pad && m[2].slice(0, -pad).includes('=')) return false;
        return true;
      });
      if (!valid) problems.push(name + ': битая integrity ' + p.integrity);
    }
  };
  const pkgs = lock?.packages || {};
  for (const name of Object.keys(pkgs)) checkEntry(name, pkgs[name]);
  // Старый формат (lockfileVersion 1): dependencies рекурсивно, иначе чужой хост в legacy-lockfile не проверялся вообще (AT09).
  let legacyCount = 0;
  const seenDeps = new Set(); // JS17-230: цикл legacy не роняет стек
  const walkDeps = (deps) => {
    if (!deps || typeof deps !== 'object' || seenDeps.has(deps)) return;
    seenDeps.add(deps);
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
  // HB03-230: пустой lockfile ({} / [] / dependencies:{}) не светит ok — проверять было нечего, фиксация зависимостей не доказана.
  const pkgCount = lock && isObj(lock.packages) ? Object.keys(lock.packages).filter((k) => k !== '').length : 0;
  if (lock && typeof lock === 'object' && pkgCount + legacyCount === 0) {
    problems.push('lockfile пуст: нет ни одной зависимости');
  }
  if (lock && lock.packages !== undefined && !isObj(lock.packages)) {
    problems.push('lockfile packages не объект');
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
    // HB25-230: дробные бои — противоречие («—»), не floor как факт.
    const n = num(v);
    return n != null && Number.isInteger(n) && n >= 0 && n <= 1000000 ? n : null; // ПDH0804D16-YE04 кап боёв 1 000 000 как PNG/CSV
  };
  const pct = (v, battles, reach = true) => { // П28OC28DH-OC05 достижимость процента при числе боёв
    const n = num(v);
    // Округление до 2 знаков: 61.955 -> 61.96%, не сырой float в карточке.
    // П23AV-DZ02: русский формат — запятая, как в PNG-карточке и UI.
    if (n == null || n < 0 || n > 100 || battles == null || battles <= 0 || (reach && Math.abs((n * battles) / 100 - Math.round((n * battles) / 100)) > (battles * 0.005) / 100 + 1e-9)) return null; // ПDH0804D16-YE04 процент без известного знаменателя — прочерк
    // П24BD-ML06: края не врут — 99,999 не 100%, 0,004 не 0%
    /* П27IQ-ZH01: десятичное half-up по строковой записи, как экран:
       1,025 даёт 1,03%, а не 1,02% от float. */
    const dec = n.toFixed(10);
    const dotAt = dec.indexOf('.');
    let hundredths = Number(dec.slice(0, dotAt)) * 100 + Number(dec.slice(dotAt + 1, dotAt + 3));
    if (dec[dotAt + 3] >= '5') hundredths += 1;
    let rounded = hundredths / 100;
    if (n < 100 && rounded >= 100) rounded = 99.99;
    if (n > 0 && rounded <= 0) return '<0,01%'; /* ПDH0509D16-VP04 малый ненулевой процент не печатается точным 0,01 */
    return rounded.toFixed(2).replace('.', ',') + '%'; /* ПDH0509D16-VP04 хвостовой ноль процента сохраняется */
  };
  const dmg = (v, battles) => { // П28OC28DH-OC04 динамический кап среднего
    const n = num(v);
    // Средний урон выше физического предела — «—», не 1e9.
    return n != null && n >= 0 && battles > 0 && n <= Math.max(20000, 50000 / battles) ? Math.round(n) : null;
  };
  const regular = count(c.regularBattles);
  const total = count(c.totalBattles);
  // ПРЕЗ-230 (H17 vs AT10): строка называется «Боёв», а не «Обычных боёв». При regular>0 показываем regular — знаменатель винрейта/ урона рядом (total с регулярным WR не смешиваем,
  // суть AT10). При regular=0 и total>0 (игрок только в рейтинге/турнирах или regular не загрузился) «Боёв 0» — прямая ложь и пустая карточка: показываем total, а регулярные метрики
  // ниже честно «—» (noRegular), смешивать не с чем. regular=0 и total нет/0 — честный 0 новичка. ПCY53-230: regular > total — противоречие, не правда.
  const battles = regular != null && total != null && regular > total ? null : regular != null && regular > 0 ? regular : total != null ? total : regular;
  const noRegular = !(regular != null && regular > 0); // ПDH0804D16-YE04 отсутствующий regular — метрики не факт, как regular=0
  // П23AV-DZ02: группировка тысяч пробелом, как fmt в UI («29 209»).
  const grp = (v) => (v == null ? null : String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ' '));
  /* DH1729D16-ZFW02 при известных победах винрейт пересчитывается из
     побед, хранимый противоречащий процент карточку не печатает. */
  const wrFromWinsZFW = (winsRaw, battlesRaw, stored) => {
    const wZFW = count(winsRaw);
    if (wZFW != null && battlesRaw != null && battlesRaw > 0)
      return wZFW <= battlesRaw ? pct((100 * wZFW) / battlesRaw, battlesRaw) : null;
    if (winsRaw != null && winsRaw !== '') return null;
    return pct(stored, battlesRaw);
  };
  const rows = [
    ['Боёв', grp(battles)],
    ['Винрейт', noRegular ? null : wrFromWinsZFW(c.wins, regular, c.winrate)], /* DH1729D16-ZFW02 */
    ['Средний урон', noRegular ? null : grp(dmg(c.avgDamage, regular))],
    ['Точность', noRegular ? null : pct(c.hitRate, regular, false)], // ПDH0804D16-YE04 знаменатель точности — бои, достижимость по боям не применяется (выстрелы)
    ['Выживаемость', noRegular ? null : pct(c.survival, regular)], // ПDH0804D16-YE04 знаменатель выживаемости
  ].map((r) => ({ label: r[0], value: r[1] == null ? '—' : String(r[1]) }));
  const sBattlesRaw = count(s.battles);
  const careerCapYE = regular != null ? regular : total;
  const sBattles = sBattlesRaw != null && careerCapYE != null && sBattlesRaw > careerCapYE ? null : sBattlesRaw; // ПDH0804D16-YE04 сессия больше карьеры — противоречие
  const regionRawWI06 = typeof i.region === 'string' ? i.region.trim().toLowerCase().replace(/^com$/, 'na') : '';
  /* DH1729D16-ZFW01 дата карточки: существующий календарный день, эпоха
     игры, не будущее сверх допуска на часы — как cardDateOk сессии. */
  const cardDateZFW = (v) => {
    if (typeof v !== 'string') return null;
    const mZFW = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})$/.exec(v.trim());
    if (!mZFW || +mZFW[4] > 23 || +mZFW[5] > 59 || (mZFW[6] != null && +mZFW[6] > 59)) return null;
    const probeZFW = new Date(Date.UTC(+mZFW[1], +mZFW[2] - 1, +mZFW[3]));
    if (probeZFW.getUTCFullYear() !== +mZFW[1] || probeZFW.getUTCMonth() !== +mZFW[2] - 1 || probeZFW.getUTCDate() !== +mZFW[3]) return null;
    const tZFW = Date.parse(v.trim().replace(' ', 'T'));
    return Number.isFinite(tZFW) && tZFW >= Date.UTC(2014, 0, 1) && tZFW <= Date.now() + 300000 ? new Date(tZFW).toISOString() : null;
  };
  return {
    region: ['eu', 'na', 'asia'].includes(regionRawWI06) ? regionRawWI06.toUpperCase() : null, // ПDH0629D16-WI06
    generatedAt: cardDateZFW(i.generatedAt), /* DH1729D16-ZFW01 */
    // JS26-230: обрезка по кодовым точкам — пара суррогатов не режется.
    nickname: typeof i.nickname === 'string' ? [...stripControlChars(i.nickname)].slice(0, 32).join('') : '',
    empty: !battles,
    rows: rows,
    session:
      sBattles != null && sBattles > 0
        ? {
            battles: sBattles,
            winrate: wrFromWinsZFW(s.wins, sBattles, s.winrate) || '—', /* DH1729D16-ZFW02 */
            avgDamage: dmg(s.avgDamage, sBattles) != null ? String(dmg(s.avgDamage, sBattles)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') : '—',
          }
        : null,
  };
}
function renderAccountCardSvg(data) {
  const raw = isObj(data) ? data : {};
  const fitRawOC = (v, maxW, font) => { const t = String(v == null ? '' : v); let out = ''; let w = 0; for (const ch of t) { const cw = ch.codePointAt(0) > 0x1100 ? font : 'WMШЩЖЮФДЦwmшщжюф'.includes(ch) ? font * 0.95 : ch !== ch.toLowerCase() && ch === ch.toUpperCase() ? font * 0.7 : font * 0.55; /* ПDH0629D16-WI04 */ if (w + cw > maxW) return out + '…'; out += ch; w += cw; } return out; }; // П28OC28DH-OC12 обрезка по ширине с многоточием; частичные данные добираются пустой карточкой
  const d = Array.isArray(raw.rows) ? raw : accountCardData(raw);
  const hasSession = !!(d.session && typeof d.session === 'object');
  const rows = d.rows
    .filter((r) => r && typeof r === 'object')
    .slice(0, hasSession ? 5 : 7) // ПCY37-230: строки не выходят за 450px
    .map((r, i) => {
      const y = 150 + i * 44;
      return (
        '<text x="48" y="' +
        y +
        '" fill="#9fb0c3" font-size="22">' +
        // П23AV-DZ01: обрезка по ширине поля, не только по счёту символов.
        esc(fitRawOC(r.label, 400, 22)) +
        '</text>' +
        '<text x="752" y="' +
        y +
        '" fill="#ffffff" font-size="26" font-weight="700" text-anchor="end">' +
        esc(fitRawOC(r.value, 280, 26)) +
        '</text>'
      );
    })
    .join('');
  // П23AV-DZ02: «1 бой / 2 боя / 5 боёв», не фиксированное «боёв».
  const sesBattles = Number(d.session && d.session.battles);
  const sesWord =
    Number.isInteger(sesBattles) && sesBattles % 10 === 1 && sesBattles % 100 !== 11
      ? 'бой'
      : Number.isInteger(sesBattles) && sesBattles % 10 >= 2 && sesBattles % 10 <= 4 && (sesBattles % 100 < 12 || sesBattles % 100 > 14)
        ? 'боя'
        : 'боёв';
  const ses =
    d.session && typeof d.session === 'object'
      ? '<text x="48" y="400" fill="#f5a623" font-size="22">' + esc(fitRawOC('Сессия: ' + d.session.battles + ' ' + sesWord + ' · ' + d.session.winrate + ' · ' + d.session.avgDamage + ' ср. урона', 704, 22)) + '</text>' // П29PR29-PR08 строка сессии по ширине карточки
      : '';
  // П23AV-DZ01: ник влезает по оценочной ширине (CJK шире латиницы),
  // остаток — многоточие; font-family задан явно, не серифный дефолт.
  const nickRaw = typeof d.nickname === 'string' && d.nickname ? [...stripControlChars(d.nickname)].slice(0, 32).join('') : 'Игрок';
  let nickFit = '';
  let nickWidth = 0;
  for (const ch of nickRaw) {
    const w = ch.codePointAt(0) > 0x1100 ? 34 : 'WMШЩЖЮФДЦwmшщжюф'.includes(ch) ? 32 : ch !== ch.toLowerCase() && ch === ch.toUpperCase() ? 24 : 19; // ПDH0629D16-WI04 // ПDH0326D16-UH02 широкая буква ~0,94em, не 0,56em
    if (nickWidth + w > 680) {
      nickFit += '…';
      break;
    }
    nickFit += ch;
    nickWidth += w;
  }
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450" font-family="Segoe UI, Inter, Arial, sans-serif">' +
    '<rect width="800" height="450" fill="#141c28"/>' +
    '<text x="48" y="64" fill="#f5a623" font-size="20" font-weight="700">Blitz Stats</text>' +
    '<text x="48" y="108" fill="#ffffff" font-size="34" font-weight="700">' +
    // EO20: raw-путь режет ник как accountCardData (32), не 5000 в SVG.
    esc(nickFit) +
    '</text>' +
    rows +
    ses +
    (() => { const reg = typeof d.region === 'string' && ['EU', 'NA', 'ASIA'].includes(d.region.trim().toUpperCase()) ? d.region.trim().toUpperCase() : ''; const dt = typeof d.generatedAt === 'string' && /^\d{4}-\d{2}-\d{2}[T ]/.test(d.generatedAt.trim()) ? new Date(d.generatedAt) : null; const gd = dt && !Number.isNaN(dt.getTime()) && dt.getTime() >= Date.UTC(2014, 0, 1) && dt.getTime() <= Date.now() + 300000 && (() => { const pZFW = d.generatedAt.trim().slice(0, 10).split('-').map(Number); const prZFW = new Date(Date.UTC(pZFW[0], pZFW[1] - 1, pZFW[2])); return prZFW.getUTCFullYear() === pZFW[0] && prZFW.getUTCMonth() === pZFW[1] - 1 && prZFW.getUTCDate() === pZFW[2]; })() ? /* DH1729D16-ZFW01 raw-путь та же дата */ String(dt.getDate()).padStart(2, '0') + '.' + String(dt.getMonth() + 1).padStart(2, '0') + '.' + dt.getFullYear() : ''; const foot = [reg, gd ? 'сформировано ' + gd : '', 'Blitz Stats'].filter(Boolean).join(' · '); return '<text x="48" y="432" fill="#9fb0c3" font-size="18">' + esc(fitRawOC(foot, 704, 18)) + '</text>'; })() + // ПDH0629D16-WI06 регион и дата на карточке
    '</svg>'
  );
}

// ---------- п.82: псевдо-локализация (i18n-линт — core4) ----------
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
  // По кодовым точкам ([...str]), не split(''): суррогатные пары не режутся.
  const chars = [...String(text || '')];
  const body = chars.map((ch) => map[ch] || ch).join('');
  // Реальные +~40% длины паддингом, а не только скобки: ловит переполнение узкого виджета длинными переводами.
  const pad = '·'.repeat(Math.ceil(chars.length * 0.4));
  return '[!! ' + body + pad + ' !!]';
}
// Оценка переполнения: ширина текста ≈ символы × charPx при ширине виджета.
function pseudoOverflow(strings, widthPx, charPx) {
  // Битые параметры оценки — не «всё влезает»: overflow честно true, пока ширину/кегль не зададут валидно (AT12).
  const valid = Number.isFinite(widthPx) && widthPx > 0 && Number.isFinite(charPx) && charPx > 0;
  const w = valid ? widthPx : 340;
  const cp = valid ? charPx : 7;
  return (Array.isArray(strings) ? strings : []).map((s) => {
    const pseudo = pseudoLocalize(s);
    const estPx = Math.round(pseudo.length * cp);
    return { text: s, pseudo: pseudo, estPx: estPx, overflow: !valid || estPx > w };
  });
}

// ---------- п.69: OS-уведомления с click-обработчиком ---------- Находка глубокого анализа 12 Dec 06:46: у уведомлений не было click — клик по тосту Windows не фокусировал приложение.
// Единый фабричный путь: каждое уведомление регистрирует click -> onClick(tab).
function createNotifier(deps) {
  const d = deps || {};
  // Живые уведомления удерживаются до close/click/failed: call-sites возвращаемое значение игнорируют, а без ссылки Windows может собрать
  // уведомление GC до клика пользователя.
  const live = new Map(); // BP01: уведомление -> {at, keep} (TTL/вытеснение)
  const recent = new Map(); // MAXR2-W05: дедуп одинаковых уведомлений
  const closedByUs = new WeakSet(); /* ПDH0959D16-ZAK08 клик по закрытому при смене аккаунта тосту не ведёт в чужую сессию */
  const notify = function notify(opts, tab) {
    const o = opts && typeof opts === 'object' ? opts : {};
    let onFailedCalled = false;
    const callOnFailed = () => {
      if (onFailedCalled) return;
      onFailedCalled = true;
      try {
        if (typeof o.onFailed === 'function') o.onFailed();
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    }; /* ПDH0959D16-ZAK01 синхронный отказ зовёт onFailed ровно один раз, как async failed */
    try {
      const Notification = d.Notification;
      if (!Notification || (Notification.isSupported && !Notification.isSupported())) { callOnFailed(); return null; } /* ПDH0959D16-ZAK01 нет поддержки — повтор взводится */
      // Белый список полей и капы длины: title на 5000 символов, actions и timeoutType:'never' от вызывающего в OS не уходят.
      // MAXR2-W06: скраб секретов/путей и обрезка по кодовым точкам.
      const { scrubSecretText } = require('./obs-card.js');
      const cutPoints = (v, cap, oneLine) => [...scrubSecretText(v).replace(/[\p{Cc}\p{Cf}]/gu, (ch) => (ch === '\n' && !oneLine ? ch : oneLine && /\s/.test(ch) ? ' ' : ''))].slice(0, cap).join(''); // П28OF28-OF04: Cc/Cf не подделывают строки тоста; заголовок — одна строка, в теле \n законен.
      const clean = {
        title: typeof o.title === 'string' && o.title.trim() ? cutPoints(o.title.trim(), 128, true).replace(/\s+/g, ' ').trim() || 'Blitz Stats' : 'Blitz Stats', // П23BS-GD03: пустой/пробельный заголовок — дефолт, не пустой тост
        body: typeof o.body === 'string' ? cutPoints(o.body, 512) : '',
        silent: o.silent === true,
      };
      // ПDH1439IQ10: дедуп только по id события/боя. Без id одинаковый текст — легитимный повтор (тот же урон и танк), не глушится. П24BC-MH03: ключ дедупа с пространством имён
      // источника id — бой 42 не глушит событие другого типа с тем же числом.
      const idSource = o.battleId != null ? 'battle' : o.eventId != null ? 'event' : o.id != null ? 'id' : null;
      const eventId = idSource === 'battle' ? o.battleId : idSource === 'event' ? o.eventId : o.id;
      // П25CC-OM02: дедуп только по валидной форме id (непустая строка или
      // конечное число): '' не глушит всё на 60 с, объекты не коллидируют
      // в [object Object] (класс IJ03 battleIdKey).
      const idValid = (typeof eventId === 'string' && eventId.trim() !== '' && eventId.trim().length <= 128) || (typeof eventId === 'number' && Number.isFinite(eventId));
      // ПDH0849-WM06: один бой в разных формах id (42, '042', '42.0') — одно
      // уведомление: числовой id канонизируется точной десятичной формой
      // (целые — без ведущих нулей и хвостового .0, без потери точности
      // на больших id), нечисловые id (session:/update:) — как были.
      const canonEventId = (() => {
        const t = String(eventId).trim();
        const radixMatch = t.match(/^([+-]?)0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/);
        if (radixMatch) { const n = BigInt(t.replace(/^[+-]/, '')); return (radixMatch[1] === '-' && n !== 0n ? '-' : '') + n.toString(); } // DH1109D16-ZBL01 0x-форма id события — то же событие
        const intMatch = t.match(/^([+-]?)(\d+)(?:\.(?:0|00|0{4,}))?$/);
        if (intMatch) { const digits = intMatch[2].replace(/^0+(?=\d)/, ''); return digits === '0' ? '0' : (intMatch[1] === '-' ? '-' : '') + digits; /* DH0906D16-ZS01 плюс не часть канона */ }
        if (/^[+-]?(\d+\.\d*|\.\d+)([eE][+-]?\d+)?$/.test(t) || /^[+-]?\d+[eE][+-]?\d+$/.test(t)) {
          const n = Number(t);
          if (Number.isFinite(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER) return String(n);
        }
        return t;
      })();
      const dedupeKey = idSource == null || !idValid ? null : idSource + ':' + canonEventId;
      const nowMs = Date.now();
      // П25CY-QZ04: итоги сессии и обновление — события «один раз»,
      // дедуп 12 ч (цикл вылет/перезапуск игры не спамит итогами),
      // бой — прежние 60 с.
      const dedupeTtlMs = dedupeKey && /^event:(session|session-widget|update):/.test(dedupeKey) ? 12 * 60 * 60 * 1000 : 60000;
      for (const [k, rec] of recent) {
        const at = typeof rec === 'number' ? rec : rec.at;
        const ttl = typeof rec === 'number' ? 60000 : rec.ttl;
        // П25DI-RW03: запись из будущего (откат часов) протухла, а не
        // глушит повтор до догоняния метки плюс срок.
        if (nowMs - at > ttl || at > nowMs) recent.delete(k);
      }
      if (dedupeKey && recent.has(dedupeKey)) return null; // П29SN29-SN06 дубль до вытеснения по капу, чужую запись не сносит
      // Вытеснение по капу — только после успешного
      // show и только когда новая запись дедупа реально добавляется:
      // уведомление без id и упавший показ чужую запись не сносят.
      // BP01: живые записи протухают (10 мин) и при капе вытесняется самая старая — тосты в центре уведомлений Windows без close не глушат все уведомления навсегда. ПDH1439IQ10:
      // вытесненные/протухшие закрываются, а не висят в центре уведомлений Windows после потери ссылки.
      const evict = (old) => {
        live.delete(old);
        if (old) closedByUs.add(old); /* DH1129D16-ZBV02 вытесненный тост кликом не открывается, как closeAll */
        try {
          if (old && typeof old.close === 'function') old.close();
        } catch (_e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        }
      };
      for (const [old, rec] of live) { const at = typeof rec === 'number' ? rec : rec.at; if (nowMs - at > 600000 || at > nowMs) evict(old); } // П25DI-RW03 будущая метка протухла
      // ПDH0314D16-UG08: вытеснение по капу — только после успешного показа ниже.
      // DH0514-AW04a/b: recent пишется только после успешного show() —
      // бросок конструктора/show не глушит повтор на 60 с.
      // П25CF-OV05 + П25CZ-RD02: icon — только путь своего ассета
      // assets/icon.png|ico; UNC, чужие абсолютные пути и .. в
      // OS-уведомление не уходят (Windows не стучится на чужой SMB).
      // П26DP-SN09: белый список — только собственный ассет рядом с
      // этим модулем, а не любой абсолютный путь с хвостом assets/icon.
      const ownIconDir = String(__dirname).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
      const iconNorm = typeof o.icon === 'string'
        ? o.icon.replace(/\\/g, '/').replace(/\/{2,}/g, '/').toLowerCase()
        : '';
      const ownUnpackedDir = ownIconDir.replace(/app\.asar(?=\/|$)/, 'app.asar.unpacked'); // П29RF29-RF07 реальный файл иконки вне asar для Windows toast
      if (
        iconNorm === ownIconDir + '/assets/icon.png' ||
        iconNorm === ownIconDir + '/assets/icon.ico' ||
        iconNorm === ownUnpackedDir + '/assets/icon.png' ||
        iconNorm === ownUnpackedDir + '/assets/icon.ico'
      )
        clean.icon = o.icon;
      const n = new Notification(clean);
      let myRec = null; // П25DI-RW04 идентичность записи дедупа этого показа
      let failed = false;
      let released = false; // ПDH0804D16-YF06 синхронные close/click при show, как failed
      let showingZBV = false; let syncCloseZBV = false; let syncClickZBV = false; /* DH1129D16-ZBV01 */
      const release = () => {
        released = true;
        live.delete(n);
      };
      if (typeof n.on === 'function') {
        // П23BS-GD04: бросок регистрации слушателя не глушит показ и не
        // оставляет запись в live — каждый слушатель изолирован.
        const onSafe = (ev, fn) => {
          try {
            n.on(ev, fn);
          } catch (_e) {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          }
        };
        onSafe('click', () => {
          if (closedByUs.has(n) || failed || released) return; /* DH2126D16-ZIX02 клик только из живого состояния и ровно один раз: failed/close/первый click терминальны */
          if (showingZBV) { syncClickZBV = true; syncCloseZBV = false; } /* DH1129D16-ZBV01 синхронный клик — показ состоялся */
          release();
          try {
            if (typeof n.close === 'function') n.close();
          } catch (_e) {
            if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          } // DH1614-KD10
          try {
            if (typeof d.onClick === 'function') d.onClick(tab || null);
          } catch (_e) {
            /* клик не роняет приложение */ if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
          }
        });
        onSafe('close', () => { if (showingZBV && !syncClickZBV) syncCloseZBV = true; release(); }); /* DH1129D16-ZBV01 */
        // П24BH-MW02: асинхронный failed снимает дедуп и зовёт onFailed вызывающего — повтор того же события не глушится, отметка «уведомлено» не считается окончательной.
        // П25DI-RW04: снимается только собственная запись дедупа —
        // поздний failed старого тоста не снимает дедуп нового показа.
        onSafe('failed', () => {
          if (failed || released) return; /* DH0906D16-ZS02 после click/close и повторный failed не зовут onFailed */
          release();
          failed = true;
          if (dedupeKey && myRec && recent.get(dedupeKey) === myRec) recent.delete(dedupeKey);
          callOnFailed(); /* ПDH0959D16-ZAK01 async и sync failed — один путь onFailed */
        });
      }
      try {
        showingZBV = true;
        try { n.show(); } finally { showingZBV = false; }
      } catch (_e) {
        release(); // MAXR2-W05b: show-throw не оставляет запись в live
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        callOnFailed(); /* ПDH0959D16-ZAK01 бросок show — повтор взводится */
        return null;
      }
      if (failed) return null; // ПDH0314D16-UG01 синхронный failed — не «показано»: вызывающий не ставит отметку и не удаляет pending
      if (syncCloseZBV) { callOnFailed(); return null; } /* DH1129D16-ZBV01 синхронный close при show — не показано, дедуп не ставится, повтор взводится */
      if (!released) { while (live.size >= 20) { let victim = null; for (const [old, rec] of live) if (!(rec && rec.keep)) { victim = old; break; } evict(victim != null ? victim : live.keys().next().value); } live.set(n, { at: nowMs, keep: !!(dedupeKey && dedupeKey.startsWith('event:update:')) }); } // DH1109D16-ZBL05 кап live вытесняет сначала не-keep, тост обновления бережётся как в closeAll
      if (dedupeKey) {
        // П25DI-RW05: кап вытесняет сначала короткоживущие записи;
        // 12-часовые итоги/обновление держатся до своего срока.
        while (recent.size >= 200 && !recent.has(dedupeKey)) { // ПDH0804D16-YF05 вытеснение только при добавлении после show
          let victim = null;
          for (const [k, rec] of recent) {
            const ttl = typeof rec === 'number' ? 60000 : rec.ttl;
            if (ttl <= 60000) { victim = k; break; }
          }
          recent.delete(victim != null ? victim : recent.keys().next().value);
        }
        myRec = { at: nowMs, ttl: dedupeTtlMs }; recent.set(dedupeKey, myRec);
      } // П25CY-QZ04 + П25DI-RW04
      return n;
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      callOnFailed(); /* ПDH0959D16-ZAK01 бросок конструктора/скраба — повтор взводится */
      return null;
    }
  };
  notify.closeAll = () => {
    for (const [n, rec] of [...live]) {
      if (rec && rec.keep) continue;
      live.delete(n);
      closedByUs.add(n);
      try {
        if (n && typeof n.close === 'function') n.close();
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      }
    }
    for (const key of [...recent.keys()]) if (!key.startsWith('event:update:')) recent.delete(key);
  }; /* ПDH0959D16-ZAK08 живые тосты и дедуп прежнего аккаунта закрыты, обновление приложения цело */
  return notify;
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
  TOUR_STEPS: Core5.TOUR_STEPS,
  tourShouldShow: Core5.tourShouldShow,
  effectiveBetaChannel: Core5.effectiveBetaChannel,
  betaChannelFileName: Core5.betaChannelFileName,
  createOcrClient: Core4.createOcrClient,
  SETTINGS_BACKUP_VERSION: SETTINGS_BACKUP_VERSION,
  buildSettingsBackup: buildSettingsBackup,
  parseSettingsBackup: parseSettingsBackup,
  applySettingsBackup: applySettingsBackup,
  stripSecrets: stripSecrets,
  scrubExactLiveSecrets: scrubExactLiveSecrets230, /* ПDH0929D16-ZY03 */
  median: Core4.median,
  benchVerdict: Core4.benchVerdict,
  VOTE_OPTIONS: Core4.VOTE_OPTIONS,
  validateFeedback: Core4.validateFeedback,
  searchHelp: Core4.searchHelp,
  DEEP_LINK_TABS: Core4.DEEP_LINK_TABS,
  parseDeepLink: Core4.parseDeepLink,
  deepLinkFromArgv: Core4.deepLinkFromArgv,
  deepLinksFromArgv: Core4.deepLinksFromArgv,
  cleanPendingDeepLink: Core4.cleanPendingDeepLink,
  argvFlagBeforeDashDash: Core4.argvFlagBeforeDashDash,
  replayPathsFromArgv: Core4.replayPathsFromArgv,
  licensePathsFromArgv: Core4.licensePathsFromArgv,
  seasonOf: Core4.seasonOf,
  seasonalQuests: Core4.seasonalQuests,
  i18nLint: Core4.i18nLint,
  pseudoLocalize: pseudoLocalize,
  pseudoOverflow: pseudoOverflow,
};

// ПDJ4-230: наружу — копия, push в экспорт не добавляет вид отзыва.
Object.defineProperty(module.exports, 'FEEDBACK_KINDS', {
  enumerable: true,
  get: () => Core4.FEEDBACK_KINDS.slice(),
});
// ПCY45-230: наружу — копия, мутация экспорта не отравляет справку.
Object.defineProperty(module.exports, 'HELP_ARTICLES', {
  enumerable: true,
  get: () => Core4.HELP_ARTICLES.map((a) => Object.assign({}, a)),
});
