// obs-overlay.js — 2.3.0 П4: п.21 алерты рекордов/серий, п.44 OBS-оверлей loopback-сервером (127.0.0.1 + токен + Host-allowlist от DNS-rebinding, GET only, CORS нет, состояние — белый список без ключей/чужих ников), п.49 карточка боя SVG 1200x630. Нет данных — null и «—», не 0. ПОБС230: strictNum (только конечное number), невозможное (wins>battles, winrate>100, отрицательное, знак не целое 0..4) — null, не кламп/показ. Ничья — «Ничья»; серия: ключ с длиной, неизвестный бой рвёт её.
const http = require('node:http');
const crypto = require('node:crypto');
const {
  strictNum,
  isObj,
  cleanText,
  capped,
  cappedCount,
  isoOrNull,
  normalizeResult,
  parseWinBool,
  safeGet,
  battleCardData,
  pickBattleCardBattle,
  renderBattleCardSvg,
  CARD_W,
  CARD_H,
  scrubSecretText,
} = require('./obs-card.js'); /* DH2310D16-ZKF01 единый scrub внешних поверхностей */
const { resultConflict, streamAlerts, freshAlerts } = require('./obs-alerts.js');
// ---------- п.44: loopback-сервер оверлея ----------
function generateToken() {
  for (let i = 0; i < 100; i++) {
    const token = crypto.randomBytes(24).toString('hex');
    if (isStrongToken(token)) return token; // DH1109D16-ZBL07 генератор не выдаёт токен, который сам же отвергнет после рестарта
  }
  return crypto.randomBytes(24).toString('hex');
}
// AF09: токен — минимум 32 символа с реальной энтропией; 'aaaa…' раньше принимался и жил вечно без ротации.
function isStrongToken(v) {
  if (typeof v !== 'string' || v.length < 32 || v.length > 256) return false;
  if (!/^[A-Za-z0-9_-]+$/.test(v)) return false;
  if (new Set(v).size < 10) return false;
  // DG29-230: последовательный ряд ('abc…z0123…') — не энтропия, каким бы длинным ни был: серия из 8+ шагов ±1 по алфавиту/цифрам.
  {
    // EH23-230: также ряды клавиатуры qwerty/asdf/zxcv.
    // ZDN07: склеенные ряды клавиатуры — один ряд: смена ряда внутри
    // токена серию не сбрасывает (qwerty+asdf+zxcv+цифры целиком).
    const rows = [
      'abcdefghijklmnopqrstuvwxyz0123456789',
      'qwertyuiopasdfghjklzxcvbnm1234567890',
      '0987654321mnbvcxzlkjhgfdsapoiuytrewq', // ZDN07 обратный склеенный ряд
      'qwertyuiop',
      'asdfghjkl',
      'zxcvbnm',
      '1234567890',
    ];
    const lower = v.toLowerCase();
    let run = 1;
    let dir = 0;
    for (let i = 1; i < lower.length; i++) {
      let a = -1;
      let b = -1;
      for (const seq of rows) {
        const ai = seq.indexOf(lower[i - 1]);
        const bi = seq.indexOf(lower[i]);
        if (ai >= 0 && bi >= 0 && Math.abs(bi - ai) === 1) {
          a = ai;
          b = bi;
          break;
        }
      }
      const step = a >= 0 && b >= 0 ? b - a : 0;
      if ((step === 1 || step === -1) && (dir === 0 || dir === step)) {
        run++;
        dir = step;
        if (run >= Math.max(8, Math.ceil(v.length / 3))) return false; // DH1109D16-ZBL07 короткий ряд внутри длинного hex-токена — не слабость, ряд на треть токена — слабость
      } else {
        run = step === 1 || step === -1 ? 2 : 1;
        dir = step === 1 || step === -1 ? step : 0;
      }
    }
  }
  // ПBO3-230: предсказуемый повторяющийся паттерн ('0123456789'×4) — не энтропия, каким бы длинным ни был. EH24-230: период также >16 (повторение x2 при
  // периоде=длина/2).
  for (let period = 1; period * 2 <= v.length; period++) {
    let repeats = true;
    for (let i = period; i < v.length; i++) {
      if (v[i] !== v[i % period]) {
        repeats = false;
        break;
      }
    }
    if (repeats) return false;
  }
  return true;
}
function tokenOk(given, expected) {
  if (typeof given !== 'string' || typeof expected !== 'string') return false;
  if (!given || !expected || given.length !== expected.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  } catch (_e) {
    return false;
  }
}
// Host-allowlist против DNS-rebinding: чужой сайт, отрезолвившийся в 127.0.0.1, придёт с чужим Host и получит отказ, даже зная порт.
function hostAllowed(hostHeader, expectedPort) {
  if (typeof hostHeader !== 'string' || !hostHeader) return false;
  const host = hostHeader.trim().toLowerCase();
  const m = /^(127\.0\.0\.1|localhost|\[::1\])(?::(\d{1,5}))?$/.exec(host);
  if (!m) return false;
  // CT08-230: Host без порта не обходит ожидаемый порт.
  if (m[2] == null) return expectedPort == null;
  const port = Number(m[2]);
  if (port > 65535) return false;
  // EX02-230: сервер знает свой порт — Host обязан совпадать точно, включая привилегированный 1–1023 (стример от администратора на 80/443 не получает 403 на собственной странице).
  // Без ожидаемого порта привилегированный Host — не наш оверлей (AF15).
  if (expectedPort != null) return port === expectedPort;
  return port >= 1024;
}
// Белый список состояния: цифры сессии/последнего боя и алерты. GI11: token=/apiKey=/Bearer … в алерте вырезаются, не на стрим.
const KEY_SALT = crypto.randomBytes(16); // JP18: HMAC-суффикс ключа
function scrubAlertText(v, max) {
  // IJ01/JP16-230: остаточные формы секретов не идут на стрим: userinfo URL, private_key/session/cookie/auth/sig, JWT.
  // П28MV28-MV01 (остаток KP01/IN09): русская форма секрета — как в screenshot230: точные формы слов, значение целиком до конца строки.
  return scrubSecretText(
    cleanText(typeof v === 'string' ? v : '', max),
  ) /* DH2310D16-ZKF01 почта/телефон/ссылка/пути не на стрим, как карточка и Discord */
    .replace(
      /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
      '$1=[скрыто]',
    ) // DH0814D16-ZD01 групповой ключ после подписи целиком, хвост групп не остаётся
    .replace(
      /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
      '[скрыто: ключ]',
    ) // DH0814D16-ZD01 голый групповой ключ целиком, паритет поверхностей
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, '$1<redacted>@')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '<redacted>')
    .replace(
      /(?<![\p{L}\p{N}_-])((?:парол(?:ь|я|ем|ю|е)|секрет(?:а|ом|у|е)?|токен(?:а|ом|у|е)?|ключ(?:а|ом|у|е)?|лог[іи]н(?:а|ом|у|е)?)(?:\s+(?:от|для|доступа|активации|лицензии|аккаунта|игрока|доступу|активації|ліцензії|акаунта|гравця)){0,2}["'»]?\s*(?:[:=]|->|=>|\s[—–-]\s)\s*)(?!<redacted>)[^\n\r]*/giu,
      '$1<redacted>',
    )
    .replace(
      /(["']?(?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\bis\b))([A-Za-z0-9_-]{0,64}(?:api[\s_-]*key|access[\s_-]*token|license[\s_-]*key|application[\s_-]*id|private[\s_-]*key|token|secret|password|passwd|credential|authorization|bearer|session|cookie|jwt|auth|hwid)[A-Za-z0-9_-]{0,64})["']?\s*(?:[:=]|\bis\b)?\s*["']?)([^\s"',;&}]+)/gi, // KX13-230
      '$1<redacted>',
    )
    .replace(
      /(["']?(?<![A-Za-z0-9_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*[:=])([A-Za-z0-9_-]{0,64}(?:session|cookie|auth|bearer|jwt|sig|signature)[A-Za-z0-9_-]{0,64})["']?\s*[:=]\s*["']?)([^\s"',;&}]+)/gi,
      '$1<redacted>',
    )
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, '<redacted>')
    .replace(
      /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)|https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/._-]{10,}|https:\/\/discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+|\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{8,}|\bsk-(?:proj-|or-v1-)?[A-Za-z0-9_-]{16,}|\bglpat-[A-Za-z0-9_-]{8,}|\bAKIA[0-9A-Z]{16}\b|\bxox[baprs]-[A-Za-z0-9-]{8,}|AIza[0-9A-Za-z_-]{16,}|\bgh[pousr]_[A-Za-z0-9]{16,}|\bgithub_pat_[A-Za-z0-9_]{16,}|\bnpm_[A-Za-z0-9]{16,}|\bpypi-[A-Za-z0-9_-]{16,}|\b\d{6,12}:AA[A-Za-z0-9_-]{16,}/gi,
      '<redacted>',
    ); // П25CF-OX04 голые ключи не на стрим
}
function sanitizeObsState(input) {
  // GI12: бросающий геттер поля — отсутствующее значение.
  const g = (o, k) => {
    try {
      return o == null ? undefined : o[k];
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
    return undefined;
  };
  // ПBO3-230: thenable (async getState) — не пустой «свежий» стейт.
  const thenable = !!(input && typeof g(input, 'then') === 'function');
  const s = isObj(input) && !thenable ? input : {};
  const sesIn = g(s, 'session');
  const ses = isObj(sesIn) ? sesIn : {};
  const lastIn = g(s, 'lastBattle');
  const last = isObj(lastIn) ? lastIn : null;
  const battles = cappedCount(g(ses, 'battles'), 100000);
  let wins = cappedCount(g(ses, 'wins'), 100000);
  // wins > battles — невозможная пара: победы и винрейт честно null, стрим не показывает 15 побед в 10 боях и winrate 150%.
  const inconsistent = battles != null && wins != null && wins > battles;
  // CT09-230: без боёв побед/среднего/винрейта не существует.
  if (inconsistent || battles == null || battles === 0) wins = null;
  // GI09: винрейт только пересчётом из побед, иначе null.
  const winrate =
    !inconsistent && battles != null && battles > 0 && wins != null
      ? (() => {
          const v =
            Number((20000n * BigInt(wins) + BigInt(battles)) / (2n * BigInt(battles))) / 100; // ПDH0346D16-UN01
          return wins < battles && v >= 100 ? 99.99 : wins > 0 && v <= 0 ? 0.01 : v; // П25BY-OB04
        })()
      : null;
  // GL01-230: сессия из 1 боя — cap одного боя, не среднего многих.
  // ZDN05: динамический кап среднего продукта max(20000, 50000/бои),
  // не плоские 30000: невозможное среднее на стрим не едет.
  const avgRaw = capped(
    g(ses, 'avgDamage'),
    battles > 0 ? Math.min(49999, Math.max(20000, 50000 / battles)) : 30000,
  );
  const updatedAtRaw = g(s, 'updatedAt');
  // П26EA-TU06: updatedAt epoch-числом (секунды и мс) и строкой epoch
  // — тот же момент, что ISO, как startedAt; не «устарело» на свежих.
  const updatedNum =
    typeof updatedAtRaw === 'number'
      ? updatedAtRaw
      : typeof updatedAtRaw === 'string' && /^-?\d+(?:\.\d+)?$/.test(updatedAtRaw.trim())
        ? Number(updatedAtRaw.trim())
        : null;
  const updatedIso = isoOrNull(
    updatedNum != null &&
      Number.isFinite(updatedNum) &&
      updatedNum > 0 &&
      updatedNum < 8.64e15 /* DH2310D16-ZKF02 абсурдный epoch — null/stale, не RangeError */
      ? new Date(updatedNum < 1e11 ? updatedNum * 1000 : updatedNum).toISOString()
      : updatedNum != null
        ? null
        : updatedAtRaw,
  );
  const alertsIn = g(s, 'alerts');
  const lastWin = last ? g(last, 'win') : undefined;
  const lastResult = last ? g(last, 'result') : undefined;
  return {
    nickname: scrubAlertText(g(s, 'nickname'), 40) || null, // JP15-230
    session: {
      battles,
      wins,
      winrate,
      // ПBO3-230: среднее без боёв не существует; ПDH1659D15-NF08: малое не в ложный ноль.
      avgDamage: avgRaw == null || !battles ? null : Math.round(avgRaw) || avgRaw,
      // GL19-230: старт сессии из будущего — не факт (допуск на часы 5 мин).
      startedAt: (() => {
        const rawStarted = g(ses, 'startedAt');
        const iso = isoOrNull(
          typeof rawStarted === 'number' &&
            Number.isFinite(rawStarted) &&
            rawStarted > 0 &&
            rawStarted < 8.64e15 /* DH2310D16-ZKF02 */
            ? new Date(rawStarted < 1e11 ? rawStarted * 1000 : rawStarted).toISOString()
            : typeof rawStarted === 'number'
              ? null
              : rawStarted,
        ); // MAXR2-V05
        return iso != null && Date.parse(iso) <= Date.now() + 300000 ? iso : null;
      })(),
    },
    lastBattle: last
      ? {
          win: resultConflict(lastWin, lastResult)
            ? null
            : parseWinBool(lastWin) != null
              ? parseWinBool(lastWin)
              : normalizeResult(lastResult) === 'win'
                ? true
                : normalizeResult(lastResult) === 'loss'
                  ? false
                  : null,
          result: resultConflict(lastWin, lastResult) ? null : normalizeResult(lastResult),
          tank:
            scrubAlertText(g(last, 'tankName'), 40) || scrubAlertText(g(last, 'tank'), 40) || null,
          damage: (() => {
            const d = capped(g(last, 'damage'), 49999);
            return d != null && Number.isInteger(d) ? d : null;
          })(),
          frags: cappedCount(
            g(last, 'frags'),
            14,
          ) /* DH2310D16-ZKF07 единый физический кап фрагов боя, как карточка */,
        }
      : null,
    // CT07-230: дубли ключей алертов — первый, остальные вон. GI12: полная чистка только финальных ≤5.
    alerts: (() => {
      const seenKeys = new Set();
      // JP17-230: скан до 10000, приоритетный алерт за первыми 50
      // мусором не теряется; полная чистка — топ-100 по приоритету.
      const scanned = [];
      if (Array.isArray(alertsIn))
        for (let i = 0; i < Math.min(alertsIn.length, 10000); i++) {
          const a = safeGet(alertsIn, i);
          if (!isObj(a)) continue;
          const pr = g(a, 'priority');
          scanned.push({
            a,
            i,
            priority:
              typeof pr === 'number' && Number.isFinite(pr)
                ? Math.min(100, Math.max(0, Math.round(pr)))
                : 0,
          });
        }
      scanned.sort((x, y) => y.priority - x.priority || x.i - y.i);
      // GI12-230: полная чистка (title/text/type) — только для финальных ≤5 алертов. Сначала по топ-100 кандидатов отбираем ключи с дедупом (JP17: приоритетный за мусором не теряется),
      // иначе бросающие/дорогие getter'ы title трогались у 100 записей при результате из пяти.
      const picked = [];
      for (const x of scanned.slice(0, 100)) {
        if (picked.length >= 5) break;
        const a = x.a;
        // IJ08a-230: длинный ключ не режется до коллизии разных
        // алертов — хвост заменяется хэшем полного ключа.
        const rawKey = g(a, 'key');
        const fullKey = scrubAlertText(rawKey, 512);
        let alertKey = fullKey;
        // JP18-230: ключи, совпавшие после scrub (token=aaa/bbb),
        // различает HMAC-суффикс сырого ключа (соль процесса —
        // секрет по хэшу не подобрать офлайн).
        if (
          typeof rawKey === 'string' &&
          (fullKey.includes('<redacted>') || fullKey.includes('[скрыто]'))
        ) {
          /* DH2310D16-ZKF01 */
          const h = crypto
            .createHmac('sha256', KEY_SALT)
            .update(rawKey.slice(0, 4096))
            .digest('hex')
            .slice(0, 8);
          alertKey = fullKey.slice(0, 71) + '~' + h;
        }
        if (fullKey.length > 80) {
          let h = 0x811c9dc5;
          for (let i = 0; i < fullKey.length; i++) {
            h ^= fullKey.charCodeAt(i);
            h = Math.imul(h, 0x01000193) >>> 0;
          }
          alertKey = fullKey.slice(0, 71) + '~' + h.toString(16).padStart(8, '0');
        }
        // EH25-230: алерт без ключа никогда не покажется — отбрасываем при санитизации, мёртвую запись не держим.
        if (!alertKey || seenKeys.has(alertKey)) continue;
        // П28LS28-LV06: пустой алерт (нет title и text) не показывает пустую плашку и не занимает слот.
        const alertTitle = scrubAlertText(g(a, 'title'), 90);
        const alertText = scrubAlertText(g(a, 'text'), 140);
        if (!alertTitle && !alertText) continue;
        seenKeys.add(alertKey);
        picked.push({ a, alertKey, priority: x.priority, alertTitle, alertText });
      }
      // DG28-230: сильный алерт первым (picked уже в порядке приоритета).
      return picked.map(({ a, alertKey, priority, alertTitle, alertText }) => ({
        key: alertKey,
        type: scrubAlertText(g(a, 'type'), 30),
        title: alertTitle,
        text: alertText,
        // DG28-230: приоритет алерта не теряется при санитизации.
        priority,
      }));
    })(),
    // Возраст — от источника; сериализация не делает старое «свежим». ПBO3-230: updatedAt из будущего — stale, не «свежее навсегда». CT03-230: мусорный updatedAt — stale/null, не «свежий сейчас».
    // EX04-230 (остаток CT03): отсутствующий updatedAt — как мусорный: null/stale, а не «свежие данные сейчас» для сессии любой давности.
    updatedAt: thenable ? null : updatedIso,
    stale:
      thenable === true ||
      // ZDN06: stale по значению ('true'/1/да из синка), не только === true.
      parseWinBool(g(s, 'stale')) === true ||
      updatedIso == null ||
      (updatedIso != null && Date.parse(updatedIso) > Date.now() + 300000) ||
      // DG27-230: старая, но валидная дата — тоже stale (тот же порог 10 минут, что на странице OBS), а не «свежие» данные 2020 года.
      (updatedIso != null && Date.now() - Date.parse(updatedIso) > 600000),
  };
}
function renderObsHtml() {
  // Прозрачная страница для OBS Browser Source: поллит state.json с тем же токеном, что в URL страницы; алерт показывает 8 секунд.
  return [
    '<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8">',
    '<title>Blitz Stats — OBS</title><style>',
    'html,body{margin:0;background:transparent;font-family:Inter,"Segoe UI",Roboto,-apple-system,"Helvetica Neue",Arial,sans-serif;color:#f5f8fc;font-variant-numeric:tabular-nums}' /* EI04-230 */,
    '#box{display:inline-block;max-width:560px;box-sizing:border-box;background:rgba(13,20,31,.72);border-radius:14px;padding:14px 18px}',
    '#nick{font-size:20px;font-weight:700;color:#f7c948;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '#stats{font-size:30px;font-weight:700;margin-top:4px}',
    '#alert{display:none;max-width:100%;box-sizing:border-box;overflow-wrap:anywhere;margin-top:10px;background:rgba(255,122,26,.92);color:#14100c;',
    'border-radius:12px;padding:10px 14px;font-size:24px;font-weight:700}',
    '#alert small{display:block;font-size:18px;font-weight:600}',
    '#stale{display:none;margin-top:6px;font-size:16px;color:#ffb347;font-weight:700}',
    '</style></head><body><div id="box"><div id="nick">Blitz Stats</div>',
    '<div id="stats">—</div><div id="stale"></div><div id="alert"></div></div>',
    '<script>',
    'var token=new URLSearchParams(location.search).get("token")||"";',
    // Object.create(null): ключ constructor/toString не считается уже показанным через наследование прототипа.
    'var seen=Object.create(null);var seenKeys=[];var queue=[];var showing=false;',
    // П26DU-TB02: строка устаревания пересобирается только при смене метки/признака.
    'var lastStaleKey=null;var lastStaleText="";',
    'var inFlight=false;var tickTimer=null;var pendingHide=null;', // ПDH1059D15-YV04
    // AF11: очередь алертов с капом и сроком годности — старые не показываются минутами позже как свежие.
    'function showNext(){if(showing||document.hidden)return;var a=queue.shift();' /* П26EE-UI04: скрытая сцена алерт не съедает */,
    'while(a&&Date.now()-a.at>30000)a=queue.shift();if(!a)return;',
    'showing=true;var el=document.getElementById("alert");el.innerHTML="";',
    'el.appendChild(document.createTextNode(a.title));',
    'var sm=document.createElement("small");sm.textContent=a.text;el.appendChild(sm);',
    'el.style.display="block";',
    /* П26EE-UI04: таймер показа ждёт видимости, алерт не гаснет в скрытой сцене */
    'var remaining=8000;var deadline=Date.now()+remaining;var hideAlert=function(){if(document.hidden){remaining=Math.max(1,deadline-Date.now());pendingHide=function(){deadline=Date.now()+remaining;setTimeout(hideAlert,remaining)};return}pendingHide=null;el.style.display="none";showing=false;showNext()};setTimeout(hideAlert,remaining);}', // ПDH1059D15-YV04 + П29SY29-SY06: остаток показа сохраняется при скрытии, возврат доживает его, а не гаснет сразу
    'function fmt(n){return n==null||typeof n!=="number"||!Number.isFinite(n)||n<0||n>1e12?"—":n>0&&n<0.5?"<1":Math.round(n).toLocaleString("ru-RU")}', // П25BW-NP02: группировка тысяч; ПDH1659D15-NF08 класс: отрицательное — «—», малое среднее — «<1»
    'function pluralBattles(n){if(typeof n!=="number"||!Number.isFinite(n)||n<0||n>1e12)return"боёв";var r=Math.round(n),a=r%100,b=a%10;if(a>10&&a<20)return"боёв";if(b>1&&b<5)return"боя";if(b===1)return"бой";return"боёв"}', // П25BW-NP02: плюрализация
    // AF14: один запрос за раз + AbortController-таймаут: висящие fetch не накладываются, ответы не приходят вне очереди.
    'function tick(){if(document.hidden)return;if(inFlight)return;inFlight=true;', // П26DJ-SC05 скрытая страница не опрашивает
    'var ctl=typeof AbortController!=="undefined"?new AbortController():null;',
    'var abortTimer=ctl?setTimeout(function(){ctl.abort()},5000):null;',
    'fetch("state.json?token="+encodeURIComponent(token),{cache:"no-store",signal:ctl?ctl.signal:undefined})',
    '.then(function(r){if(r.status&&r.status>=400)throw new Error("state");return r.json()})',
    '.then(function(s){if(s&&s.error)throw new Error("state");',
    // П26DU-TB02: DOM пишется только при отличии от текущего значения.
    'var nickEl=document.getElementById("nick");var nickText=s.nickname||"Blitz Stats";',
    'if(nickEl.textContent!==nickText)nickEl.textContent=nickText;',
    'var nickTitle=s.nickname||"";if(nickEl.title!==nickTitle)nickEl.title=nickTitle;',
    'var ses=s.session||{};',
    'var statsEl=document.getElementById("stats");',
    'var statsText=fmt(ses.battles)+" "+pluralBattles(ses.battles)+" · "+',
    '(ses.winrate==null?"—":ses.winrate.toFixed(2).replace(".",",")+"%")+" · ср. урон "+fmt(ses.avgDamage);',
    'if(statsEl.textContent!==statsText)statsEl.textContent=statsText;',
    // AF10: устаревшие данные помечены, а не выглядят свежими.
    'var staleEl=document.getElementById("stale");',
    'var upd=s.updatedAt?Date.parse(s.updatedAt):NaN;',
    'var isStale=s.stale===true||!Number.isFinite(upd)||Date.now()-upd>600000||upd-Date.now()>300000;', // ПBO3-230
    'var staleDisplay=isStale?"block":"none";',
    'if(staleEl.style.display!==staleDisplay)staleEl.style.display=staleDisplay;',
    'var staleKey=isStale?(Number.isFinite(upd)&&upd>0?upd:0):-1;',
    'if(staleKey!==lastStaleKey){lastStaleKey=staleKey;',
    'lastStaleText=isStale?("данные устарели"+(Number.isFinite(upd)&&upd>0?" · обновлено "+new Date(upd).toLocaleDateString(document.documentElement.lang||"ru-RU")+" "+new Date(upd).toLocaleTimeString(document.documentElement.lang||"ru-RU"):"")):"";}',
    'if(staleEl.textContent!==lastStaleText)staleEl.textContent=lastStaleText;',
    // Очередь: несколько свежих алертов показываются по одному по 8 с, таймер первого не прячет второй раньше времени. seen с капом.
    // П25CC-OM03: seen только принятым в очередь/показ; сверх ёмкости
    // (5 в очереди + 1 показ) алерт не помечается и вернётся следующим поллингом.
    '(s.alerts||[]).forEach(function(x){if(x.key&&(x.title||x.text)&&!seen[x.key]&&queue.length+(showing?0:1)<6){',
    'seen[x.key]=1;seenKeys.push(x.key);',
    'if(seenKeys.length>200){delete seen[seenKeys.shift()]}',
    'x.at=Date.now();queue.push(x);',
    '}});showNext();',
    '},function(e){throw e}).catch(function(){', // ППЕРФ230: rejection явно в catch ниже
    'var statsEl2=document.getElementById("stats");',
    'if(statsEl2.textContent!=="— данные недоступны")statsEl2.textContent="— данные недоступны";',
    'var staleEl=document.getElementById("stale");',
    'if(staleEl.style.display!=="block")staleEl.style.display="block";',
    'lastStaleKey=null;lastStaleText="данные устарели";',
    'if(staleEl.textContent!==lastStaleText)staleEl.textContent=lastStaleText;',
    '}).then(function(){inFlight=false;if(abortTimer)clearTimeout(abortTimer)},function(){inFlight=false;if(abortTimer)clearTimeout(abortTimer)});}', // ППЕРФ230: inFlight сбрасывается и если catch бросил
    'function scheduleTick(){if(tickTimer||document.hidden)return;tickTimer=setTimeout(function(){tickTimer=null;tick();scheduleTick()},2000)}tick();scheduleTick();document.addEventListener("visibilitychange",function(){if(document.hidden){if(tickTimer){clearTimeout(tickTimer);tickTimer=null}return}tick();scheduleTick();if(pendingHide){var f=pendingHide;pendingHide=null;f()}showNext()});' /* П26DJ-SC05 + П26EE-UI04 + ПDH1059D15-YV04: скрытая сцена без поллинга, возврат одним слушателем */,
    '</script></body></html>',
  ].join('');
}
// createObsOverlay({getState, token, port}); наружу — sanitizeObsState.
function createObsOverlay(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  // IJ04g-230: снимок opts через safeGet — бросающий getter token.
  const getStateRaw = safeGet(o, 'getState');
  const getState = typeof getStateRaw === 'function' ? getStateRaw : () => ({});
  const getOwnerRaw = safeGet(o, 'getOwner'); // П29OW29-OW03: владелец кэша state.json
  const getOwner = typeof getOwnerRaw === 'function' ? getOwnerRaw : null;
  // AF09: явно заданный слабый токен — отказ запуска, а не тихая замена (URL в OBS расходился бы с настройками). Токен не задан — генерируем.
  const tokenRaw = safeGet(o, 'token');
  const tokenProvided = tokenRaw !== undefined && tokenRaw !== null && tokenRaw !== '';
  const token =
    tokenProvided && typeof tokenRaw === 'string' ? tokenRaw : tokenProvided ? '' : generateToken();
  const tokenWeak = tokenProvided && !isStrongToken(token);
  const portRaw = safeGet(o, 'port');
  // JP19-230: строковый порт из настроек честно принимается,
  // дробный/мусорный — честный отказ, а не тихий случайный порт.
  const portProvided = portRaw !== undefined && portRaw !== null && portRaw !== '';
  const portParsed =
    typeof portRaw === 'string' && /^\d+$/.test(portRaw.trim()) ? Number(portRaw.trim()) : portRaw;
  const portBad =
    portProvided && !(Number.isInteger(portParsed) && portParsed >= 0 && portParsed <= 65535);
  const wantPort = portBad || !portProvided ? 0 : portParsed;
  let server = null;
  let boundPort = null;
  let lastError = null;
  // GI13: start/stop сериализованы очередью, последний побеждает.
  let opChain = Promise.resolve();
  let closingPromise = null; // BO12-230: повторный stop ждёт то же закрытие
  const enqueue = (fn) => {
    const run = opChain.then(fn, fn);
    opChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run; // GI13
  };
  const api = {
    token,
    // BO12-230: stop сериализован очередью и делит closingPromise —
    // второй stop/start не гонится за порт с закрывающимся сервером.
    async stop() {
      // EX03-230: каждый stop встаёт в очередь операций. Ранний
      // возврат closingPromise обходил очередь: stop/start/stop —
      // второй stop не останавливал сервер, поднятый start-ом между
      // ними, хотя последняя команда была stop. Соседние stop без
      // start между ними делит уже doStop через closingPromise.
      return enqueue(doStop);
    },
    start: () => enqueue(doStart),
    status() {
      return {
        running: !!server && boundPort != null,
        port: boundPort,
        // Токен кодируется: спецсимволы (& # пробел) переживают round-trip.
        url: boundPort
          ? 'http://127.0.0.1:' + boundPort + '/?token=' + encodeURIComponent(token)
          : null,
        error: lastError,
      };
    },
  };
  let stateCache = null; // П25CX-QW04 + П29OW29-OW03: кэш только тому же владельцу
  const foreignByOwner = new Map(); // П29OW29-OW03: алерты прежних владельцев по владельцу
  // biome-ignore format: компактно (лимит строк модуля)
  const ownerKey = (raw) => { try { const canonId = (x) => { if (Number.isSafeInteger(x) && x > 0) return String(x); if (typeof x !== 'string') return null; const t = x.trim(); if (/^[+]?0(?:[xX][0-9a-fA-F]+|[bB][01]+|[oO][0-7]+)$/.test(t)) return BigInt(t.replace(/^[+]/, '')).toString(); if (/^[+]?\d+(?:\.(?:0|00|0{4,}))?$/.test(t)) return BigInt(t.replace(/\.0+$/, '')).toString(); return null; }; const canonReg = (x) => { const r = typeof x === 'string' ? x.trim().toLowerCase().slice(0, 16) : ''; return r === 'com' ? 'na' : r; }; const v = getOwner ? getOwner() : (() => { const id = canonId(safeGet(raw, 'account_id')) || canonId(safeGet(raw, 'accountId')); const reg = canonReg(safeGet(raw, 'region')); const nick = safeGet(raw, 'nickname'); return id && id !== '0' ? ['id:' + id, reg] : [typeof nick === 'string' ? nick.slice(0, 64) : null, reg]; })(); return JSON.stringify(v ?? null); } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); return null; } }; // DH1109D16-ZBL03/ZBL04 владелец без ника при известном id, com=na, формы id каноничны
  // biome-ignore format: компактно (лимит строк модуля)
  const dropForeign = (state, own) => { if (own != null) { if (stateCache && stateCache.owner != null && stateCache.owner !== own) { const prevKeys = foreignByOwner.get(stateCache.owner) || new Set(); for (const a of stateCache.state.alerts || []) if (a && a.key != null) prevKeys.add(a.key); foreignByOwner.set(stateCache.owner, prevKeys); let total = 0; for (const set of foreignByOwner.values()) total += set.size; for (const [owner, set] of foreignByOwner) { while (total > 200 && set.size) { set.delete(set.values().next().value); total--; } if (!set.size) foreignByOwner.delete(owner); if (total <= 200) break; } } foreignByOwner.delete(own); } const foreign = new Set(); for (const [owner, set] of foreignByOwner) if (owner !== own) for (const k of set) foreign.add(k); return foreign.size ? { ...state, alerts: (state.alerts || []).filter((a) => !foreign.has(a.key)) } : state; }; // DH1109D16-ZBL04 возврат владельца снимает его ключи из чужих, чужие алерты по-прежнему не переезжают
  function handler(req, res) {
    const send = (code, type, body) => {
      // П27EQ-DH-VI04: inline скрипт/стиль страницы — по sha256-хэшу
      // фактического тела, без 'unsafe-inline' в script-src/style-src.
      const inlineHash = (tag) => {
        const m =
          typeof body === 'string' &&
          body.match(new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>'));
        return m
          ? " 'sha256-" + crypto.createHash('sha256').update(m[1]).digest('base64') + "'"
          : '';
      };
      res.writeHead(code, {
        'Content-Type': type,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy':
          "default-src 'self'; style-src" +
          inlineHash('style') +
          '; script-src' +
          inlineHash('script') +
          '; ' +
          "connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      });
      res.end(body);
    };
    if (req.method !== 'GET') return send(405, 'text/plain; charset=utf-8', 'method not allowed');
    if (!hostAllowed(req.headers.host, boundPort)) {
      return send(403, 'text/plain; charset=utf-8', 'host not allowed');
    }
    let url;
    try {
      url = new URL(req.url || '/', 'http://127.0.0.1');
    } catch (_e) {
      return send(400, 'text/plain; charset=utf-8', 'bad request');
    }
    const given = url.searchParams.get('token') || req.headers['x-obs-token'] || '';
    if (!tokenOk(String(given), token)) {
      return send(403, 'text/plain; charset=utf-8', 'token required');
    }
    if (url.pathname === '/' || url.pathname === '/index.html') {
      return send(200, 'text/html; charset=utf-8', renderObsHtml());
    }
    if (url.pathname === '/state.json' || url.pathname === '/alerts.json') {
      let state;
      try {
        // П25CX-QW04 cache/coalesce на секунду + П29OW29-OW03: только тому же владельцу аккаунта, смена внутри секунды не отдаёт чужие ник/алерты. П27FA-VR04: откат часов не морозит снимок.
        const age = stateCache ? Date.now() - stateCache.at : -1;
        let own = getOwner ? ownerKey() : null;
        const hit = () => age >= 0 && age < 1000 && own != null && stateCache.owner === own;
        if (hit()) {
          state = stateCache.state;
        } else {
          const raw = getState();
          if (!isObj(raw) || typeof raw.then === 'function')
            throw new Error('state is not an object');
          if (!getOwner) own = ownerKey(raw);
          if (hit()) state = stateCache.state;
          else {
            state = dropForeign(sanitizeObsState(raw), own);
            stateCache = { at: Date.now(), state, owner: own };
          }
        }
      } catch (_e) {
        // Честная ошибка, не свежие нули с updatedAt=now.
        return send(
          503,
          'application/json; charset=utf-8',
          JSON.stringify({ error: 'state-unavailable', stale: true, updatedAt: null }),
        );
      }
      const body =
        url.pathname === '/alerts.json'
          ? { alerts: state.alerts, updatedAt: state.updatedAt }
          : state;
      return send(200, 'application/json; charset=utf-8', JSON.stringify(body));
    }
    return send(404, 'text/plain; charset=utf-8', 'not found');
  }
  async function doStop() {
    if (closingPromise) return closingPromise;
    if (!server) return api.status();
    const srv = server;
    server = null;
    boundPort = null;
    closingPromise = new Promise((resolve) => {
      try {
        srv.close(() => resolve(api.status()));
        if (typeof srv.closeAllConnections === 'function') srv.closeAllConnections();
      } catch (_e) {
        if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
        resolve(api.status());
      }
    }).finally(() => {
      closingPromise = null;
    });
    return closingPromise;
  }
  async function doStart() {
    if (portBad) {
      lastError = 'bad-port';
      return api.status();
    }
    if (tokenWeak) {
      lastError = 'weak-token';
      return api.status();
    }
    if (server && boundPort != null) return api.status();
    return new Promise((resolve) => {
      const srv = http.createServer(handler);
      server = srv;
      // MAXR2-V12: loopback не значит безлимитный.
      srv.maxConnections = 32;
      srv.headersTimeout = 10000;
      srv.requestTimeout = 15000;
      srv.keepAliveTimeout = 5000;
      srv.on('error', (e) => {
        lastError = String(e?.message || e);
        // ПDH0339D16-UK02 (остаток orphan-класса ПJI-230): ошибка
        // после успешного listen handle не теряет — сервер может
        // продолжать слушать (accept-ошибка), и stop обязан закрыть
        // именно его, а не считать OBS остановленным при живом
        // старом токене. Handle сбрасывается только до listen или
        // когда сервер доказуемо не слушает (listening === false).
        if (boundPort == null || srv.listening === false) {
          if (server === srv) server = null;
          boundPort = null;
        }
        resolve(api.status());
      });
      // Только loopback: снаружи оверлей не виден даже в локальной сети.
      srv.listen(wantPort, '127.0.0.1', () => {
        const addr = srv.address();
        boundPort = addr && typeof addr === 'object' ? addr.port : null;
        lastError = null;
        resolve(api.status());
      });
    });
  }
  return api;
}
module.exports = {
  streamAlerts,
  freshAlerts,
  battleCardData,
  pickBattleCardBattle,
  renderBattleCardSvg,
  generateToken,
  isStrongToken,
  tokenOk,
  hostAllowed,
  sanitizeObsState,
  renderObsHtml,
  createObsOverlay,
  CARD_W,
  CARD_H,
  strictNum,
};
