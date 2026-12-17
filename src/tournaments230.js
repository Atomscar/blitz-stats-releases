// tournaments230.js — ПРОДУКТ A (2.3.0): живой fetch турниров честно.
// Resilience230 встроен в реальный вызов: bulkhead (1 загрузка за раз,
// очередь капается), circuit breaker (серия сетевых сбоев — быстрый
// честный отказ, не шторм в WG), retry только сетевых ошибок с
// backoff (ответ WG со статусом ошибки не ретраится — ключ/лимит не
// сжигаем), timeout на попытку. Нет источника/ключа/аккаунта —
// честное состояние с причиной, данные не выдумываются и старые
// данные при сбое не затираются.
const Resilience = require('./resilience230.js');
const CareerFloorCore = require('./career-floor-core.js'); // FR01-230: загруженные турниры — в итог карьеры
const { createHash } = require('node:crypto'); // П29QI29-QI06 хэш ключа для области breaker, сырой ключ не храним

// П28KF28 KN03/KN09: терминальный 4xx (кроме 408/429) не ретраится
// и не сетевой сбой breaker; ID строкой и com=na каноничны.
const statusOfKF = (e) => {
  const v = e && (e.statusCode != null ? e.statusCode : e.status);
  const n = typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v;
  return Number.isInteger(n) ? n : null;
};
const terminal4xxKF = (e) => {
  if (e && e.wgBodyError)
    return true; /* DH1334D16-ZDK02 детерминированная ошибка телом не ретраится */
  const st = statusOfKF(e);
  return st != null && st >= 400 && st < 500 && st !== 408 && st !== 429;
};
const canonIdKF = (v) => {
  const n = typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};
const canonRegionKF = (v) => {
  const r = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return r === 'com' ? 'na' : ['eu', 'na', 'asia'].includes(r) ? r : null;
};
// П28MT28-MT04/MT05: результат парсера валидируется на границе
// загрузчика. null/не-объект, отсутствие обязательных полей и
// невозможные числа (победы > боёв, отрицательные/астрономические
// счётчики, итог не сходится с командами) — честный отказ без записи,
// прежние данные не затираются. Честный null парсера (неполные
// данные) допустим; лишние поля в хранилище не едут.
const MAX_TOURNAMENT_COUNTER = 10000000;
const tournCounter = (v) =>
  v === null ||
  (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= MAX_TOURNAMENT_COUNTER)
    ? v
    : undefined;
function validateParsedTournaments(parsed) {
  try {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    if (!Array.isArray(parsed.teams) || parsed.teams.length > 10000) return null;
    if (!('tournamentBattles' in parsed)) return null;
    const totalBattles = tournCounter(parsed.tournamentBattles);
    if (totalBattles === undefined) return null;
    const hasWins = parsed.tournamentWins !== undefined;
    const totalWins = hasWins ? tournCounter(parsed.tournamentWins) : undefined;
    if (hasWins && totalWins === undefined) return null;
    if (totalBattles != null && totalWins != null && totalWins > totalBattles) return null;
    const teams = [];
    const seenTeamIdsWN = new Set(); // WN12 дубль teamId — отказ, суммы не спасают
    let sumBattles = 0;
    let sumWins = 0;
    let battlesKnown = true;
    let winsKnown = true;
    for (const t of parsed.teams) {
      if (!t || typeof t !== 'object' || Array.isArray(t)) return null;
      const teamId =
        t.teamId === null || t.teamId === undefined
          ? null
          : Number.isSafeInteger(t.teamId) && t.teamId > 0
            ? t.teamId
            : undefined;
      const battles = t.battles === undefined ? null : tournCounter(t.battles);
      const wins = t.wins === undefined ? null : tournCounter(t.wins);
      if (teamId === undefined || battles === undefined || wins === undefined) return null;
      if (teamId != null) {
        if (seenTeamIdsWN.has(teamId)) return null;
        seenTeamIdsWN.add(teamId);
      } // WN12
      if (battles != null && wins != null && wins > battles) return null;
      if (t.name !== undefined && t.name !== null && typeof t.name !== 'string') return null;
      // ZDO07: имя команды на границе без bidi/control/format — как
      // чистит парсер (DM23), валидатор не пропускает сырьё в хранилище.
      // Длинное имя чистится капом 512, а не отклоняет всю загрузку.
      // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие символы запрещены намеренно
      const cleanName =
        typeof t.name === 'string'
          ? t.name
              .slice(0, 4096)
              .replace(
                // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие/bidi символы запрещены/вырезаются намеренно
                /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]/g,
                '',
              )
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 512)
          : t.name;
      if (battles == null) battlesKnown = false;
      else sumBattles += battles;
      if (wins == null) winsKnown = false;
      else sumWins += wins;
      const team = { teamId, battles, wins };
      if (t.name !== undefined) team.name = cleanName;
      teams.push(team);
    }
    if (totalBattles != null && (!battlesKnown || sumBattles !== totalBattles)) return null;
    if (totalWins != null && (!winsKnown || sumWins !== totalWins)) return null;
    const out = { teams, tournamentBattles: totalBattles };
    if (hasWins) out.tournamentWins = totalWins;
    return out;
  } catch (e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
    return null;
  }
}
function createTournamentLoader(deps) {
  let d = deps || {}; // ZDO06 deps обновляется handle, не первый навсегда
  // П29QI29-QI06: breaker по идентичности аккаунт+регион+хэш ключа —
  // серия сбоев прежнего региона/ключа не блокирует новый аккаунт.
  const breakersQI = new Map();
  let lastBreakerQI = null;
  const breakerForQI = (identity) => {
    let b = breakersQI.get(identity);
    if (!b) {
      b = Resilience.createCircuitBreaker({
        failureThreshold: 3,
        resetMs: 60000,
        // П27FC-VU05: лимит (429, локальный гейт) и ключ (401/403) — не
        // сетевые сбои: breaker не открывается и не блокирует загрузку
        // после снятия лимита, как shouldRetry ниже. П29QI29-QI05:
        // смена аккаунта — тоже не сетевой сбой.
        isFailure: (e) =>
          !e ||
          (e.code !== 'WG_STATUS' &&
            e.code !== 'BAD_JSON' &&
            e.code !== 'EMPTY_DATA' &&
            e.code !== 'BAD_DATA' &&
            e.code !== 'WG_RATE_LIMIT_LOCAL' &&
            e.code !== 'ACCOUNT_CHANGED_QI' &&
            !terminal4xxKF(e)),
        now: typeof d.now === 'function' ? d.now : undefined,
      });
      breakersQI.set(identity, b);
      while (breakersQI.size > 8) breakersQI.delete(breakersQI.keys().next().value);
    }
    lastBreakerQI = b;
    return b;
  };
  const bulkhead = Resilience.createBulkhead({ limit: 1, queueLimit: 2, queueTimeoutMs: 90000 });

  async function load() {
    // MAXR2-X01/X02/X03/X05/X06/X07: deps-броски, мусорный ключ/id,
    // смена аккаунта, пустой ok, сбой сохранения — честные состояния,
    // ключ из URL ошибки в message не утекает. Фаза 13 (338): якорь
    // не только ?&# — голое application_id=/token= в тексте ошибки
    // deps тоже режется, иначе синтетика уходила в message как есть.
    const scrubMsg = (m) =>
      String(m == null ? '' : m)
        .replace(
          /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
          '$1=[скрыто]',
        ) // DH0814D16-ZD01 групповой ключ после подписи целиком, хвост групп не остаётся
        .replace(
          /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
          '[скрыто: ключ]',
        ) // DH0814D16-ZD01 голый групповой ключ целиком, паритет поверхностей
        .replace(
          /(^|[^A-Za-z0-9_-])((?:application_id|api[_-]?key|access[_-]?token|token)=)[^&#\s"']+/gi,
          '$1$2[скрыто]',
        )
        .slice(0, 300)
        .replace(/[\ud800-\udbff]$/, ''); /* DH1859D16-ZGZ06 */
    let key;
    let account;
    try {
      key = typeof d.requireApiKey === 'function' ? d.requireApiKey() : { ok: false };
      account = typeof d.getAccount === 'function' ? d.getAccount() : null;
    } catch (e) {
      return {
        ok: false,
        state: 'no-source',
        message: 'Не удалось прочитать аккаунт/ключ: ' + scrubMsg(e && e.message),
      };
    }
    const accountId = account ? canonIdKF(account.account_id) : null;
    const accountRegion = account ? canonRegionKF(account.region) : null;
    const apiKey = key && typeof key.key === 'string' ? key.key.trim() : '';
    if (!key?.ok || !apiKey || accountId == null)
      return {
        ok: false,
        state: 'no-source',
        message: 'Сначала выберите аккаунт и введите ключ.',
      };
    // П28MD28-MG08: неизвестный регион — честный отказ до запроса;
    // ключ не уходит молча в EU, результат с region:null не пишется.
    if (accountRegion == null)
      return {
        ok: false,
        state: 'bad-region',
        message: 'Регион аккаунта не распознан — выберите аккаунт заново через поиск по нику.',
      };
    let url;
    try {
      // П28MD28-MG08 только канон региона; П29QI29 комментарий не рвёт конкатенацию URL
      url =
        d.wgBase(accountRegion) +
        '/wotb/tournaments/teams/?application_id=' +
        encodeURIComponent(apiKey) +
        '&account_id=' +
        encodeURIComponent(String(accountId));
    } catch (e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
      return { ok: false, state: 'no-source', message: 'Не удалось подготовить запрос турниров.' };
    }
    const identityQI =
      accountId +
      '|' +
      accountRegion +
      '|' +
      createHash('sha256').update(apiKey).digest('hex').slice(0, 16);
    const assertIdentityQI = () => {
      // П29QI29-QI05 перед каждой сетевой попыткой
      let cur = null;
      try {
        cur = typeof d.getAccount === 'function' ? d.getAccount() : null;
      } catch (_e) {
        cur = null;
      }
      let curKey = '';
      try {
        const kr = typeof d.requireApiKey === 'function' ? d.requireApiKey() : null;
        curKey = kr && kr.ok && typeof kr.key === 'string' ? kr.key.trim() : '';
      } catch (_e) {
        curKey = '';
      }
      if (
        !cur ||
        canonIdKF(cur.account_id) !== accountId ||
        canonRegionKF(cur.region) !== accountRegion ||
        curKey !== apiKey
      ) {
        const err = new Error('account-changed');
        err.code = 'ACCOUNT_CHANGED_QI';
        throw err;
      }
    };
    try {
      const parsed = await bulkhead.exec(() => {
        assertIdentityQI();
        return breakerForQI(identityQI).exec(() =>
          Resilience.withRetry(
            async () => {
              assertIdentityQI(); // П29QI29-QI05 queued/retry прежнего аккаунта в сеть не ходит
              const body = await Resilience.withTimeout(() => d.fetchJson(url, 12000), 15000);
              let data = null;
              try {
                data = JSON.parse(body);
              } catch (e) {
                const err = new Error('турниры: ответ API не JSON');
                err.code = 'BAD_JSON';
                err.cause = e;
                throw err;
              }
              if (data?.status !== 'ok') {
                const err = new Error(scrubMsg(d.wgApiErrorMessage(data, 'турниры')));
                err.code = 'WG_STATUS';
                throw err;
              }
              // MAXR2-X03: ok без команд аккаунта — неполные данные.
              const teamsRaw =
                data.data && typeof data.data === 'object' ? data.data[String(accountId)] : null;
              if (!Array.isArray(teamsRaw)) {
                const err = new Error('турниры: пустой ответ API, прежние данные сохранены');
                err.code = 'EMPTY_DATA';
                throw err;
              }
              // П28MT28-MT04: бросающий парсер — не сетевая ошибка:
              // без ретраев и без записи, прежние данные сохранены.
              try {
                return d.parseTournamentTeams(data, accountId);
              } catch (e) {
                const err = new Error(
                  'турниры: данные API не распознаны, прежние данные сохранены',
                );
                err.code = 'BAD_DATA';
                err.cause = e;
                throw err;
              }
            },
            {
              attempts: 3,
              baseMs: 400,
              maxMs: 3000,
              sleep: typeof d.sleep === 'function' ? d.sleep : undefined,
              random: typeof d.random === 'function' ? d.random : undefined,
              shouldRetry: (e) =>
                !e ||
                (e.code !== 'WG_STATUS' &&
                  e.code !== 'BAD_JSON' &&
                  e.code !== 'EMPTY_DATA' &&
                  e.code !== 'BAD_DATA' &&
                  e.code !== 'WG_RATE_LIMIT_LOCAL' &&
                  e.code !== 'ACCOUNT_CHANGED_QI' && // П29QI29-QI05
                  !terminal4xxKF(e)),
            },
          ),
        );
      }); // П29QI29-QI05
      // MAXR2-X02: аккаунт сменился во время загрузки — не записываем.
      let nowAccount = null;
      let nowKey = '';
      try {
        nowAccount = typeof d.getAccount === 'function' ? d.getAccount() : null;
        const kr2 = typeof d.requireApiKey === 'function' ? d.requireApiKey() : null;
        nowKey = kr2 && kr2.ok && typeof kr2.key === 'string' ? kr2.key.trim() : '';
      } catch (_e) {
        nowAccount = null;
      }
      if (
        !nowAccount ||
        canonIdKF(nowAccount.account_id) !== accountId ||
        canonRegionKF(nowAccount.region) !== accountRegion ||
        nowKey !== apiKey
      )
        // П25CJ-PI02: идентичность = account_id+регион
        return {
          ok: false,
          state: 'account-changed',
          message:
            'Аккаунт сменился во время загрузки турниров — результат прежнего аккаунта не записан.',
        };
      // П28MT28-MT04/MT05: невалидный результат парсера не пишется.
      const cleanParsed = validateParsedTournaments(parsed);
      if (!cleanParsed)
        return {
          ok: false,
          state: 'bad-data',
          message: 'Турниры: данные API не распознаны, прежние данные сохранены.',
        };
      const value = Object.assign({}, cleanParsed, {
        account_id: accountId,
        region: accountRegion, // П25CJ-PI01 + П28KF28 KN09 канон com=na
        updatedAt: new Date().toISOString(),
      });
      const prevFloorWN = CareerFloorCore.loadedTournaments(accountId, accountRegion);
      let prevValueWN;
      let hasPrevWN = false;
      try {
        if (typeof d.getTournaments === 'function') {
          prevValueWN = d.getTournaments();
          hasPrevWN = true;
        }
      } catch (_e) {
        hasPrevWN = false;
      } // WN11 снимок для отката
      CareerFloorCore.noteLoadedTournaments(accountId, accountRegion, value.tournamentBattles);
      let saveError = null;
      try {
        d.setTournaments(value);
      } catch (e) {
        saveError = e;
      }
      if (!saveError)
        try {
          d.saveStore();
        } catch (e) {
          saveError = e;
        }
      if (saveError) {
        CareerFloorCore.restoreLoadedTournaments(accountId, accountRegion, prevFloorWN);
        if (hasPrevWN)
          try {
            d.setTournaments(prevValueWN != null ? prevValueWN : null);
          } catch (_e) {
            if (globalThis.__blitzNoteSwallowed)
              globalThis.__blitzNoteSwallowed(_e); /* WN11 откат значения best-effort */
          }
      } // WN11 несохранённые турниры не остаются в поле карьеры
      else
        try {
          d.broadcast();
        } catch (e) {
          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
        }
      if (saveError)
        return {
          ok: false,
          state: 'save-failed',
          message:
            'Турниры загружены, но не сохранились: ' + scrubMsg(saveError && saveError.message),
          tournaments: value,
        };
      return { ok: true, state: 'loaded', tournaments: value };
    } catch (e) {
      if (e && e.code === 'ACCOUNT_CHANGED_QI')
        return {
          ok: false,
          state: 'account-changed',
          message:
            'Аккаунт сменился во время загрузки турниров — результат прежнего аккаунта не записан.',
        }; // П29QI29-QI05
      if (e && e.code === 'CIRCUIT_OPEN')
        return {
          ok: false,
          state: 'circuit-open',
          message:
            'Турниры временно не загружаются: серия сетевых сбоев, повторите через минуту. Прежние данные сохранены.',
        };
      if (e && e.code === 'BULKHEAD_FULL')
        return {
          ok: false,
          state: 'busy',
          message: 'Загрузка турниров уже идёт — дождитесь её завершения.',
        };
      return {
        ok: false,
        state:
          e && e.code === 'WG_STATUS'
            ? 'wg-error'
            : e && e.code === 'EMPTY_DATA'
              ? 'empty-data'
              : e && e.code === 'BAD_DATA'
                ? 'bad-data'
                : 'network-error',
        message:
          e && (e.code === 'WG_STATUS' || e.code === 'EMPTY_DATA' || e.code === 'BAD_DATA')
            ? scrubMsg(e.message)
            : 'Не удалось загрузить турниры: ' +
              scrubMsg(e?.message || 'ошибка сети') +
              // П26DU-TC03: срок повтора по Retry-After назван честно.
              (() => {
                try {
                  const v = e ? e.retryAfterMs : null;
                  return Number.isFinite(v) && v > 3000
                    ? ' Сервер просит повторить через ' +
                        Math.ceil(Math.min(v, 300000) / 1000) +
                        ' с — прежние данные сохранены.'
                    : '';
                } catch {
                  return '';
                }
              })(),
      };
    }
  }
  return {
    load,
    breakerState: () => (lastBreakerQI ? lastBreakerQI.state() : 'closed'), // П29QI29-QI06
    // ZDO06: новый deps вызывающего применяется к следующему load;
    // breaker/bulkhead живут между нажатиями, чужой загрузчик не молчит.
    setDeps(next) {
      d = next || {};
    },
  };
}

// Один вход для main (main.js не растёт): загрузчик один (breaker
// живёт между нажатиями), но deps каждого вызова применяется —
// ZDO06: первый deps не залипает и второй вызывающий не игнорируется.
let cached = null;
function handle(deps) {
  if (!cached) cached = createTournamentLoader(deps);
  else cached.setDeps(deps);
  return cached.load();
}

module.exports = { createTournamentLoader, handle };
