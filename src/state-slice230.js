// state-slice230.js — MAXF E2/E3 (2.3.0): least-privilege срез state
// по окну. Виджет и окно настроек виджета раньше получали ПОЛНЫЙ
// getState() и в broadcast(), и в get-state: диагностика, лицензия,
// AI-настройки, вотчлист, клан, реплеи, цели — всё, хотя плашке нужны
// карьера/сессия/танки сессии и widget-настройки. Компрометация или
// баг узкого рендерера не должен отдавать весь аккаунт (STRIDE
// least-privilege, по образцу toast-среза ПDU1-230).
// Чистый модуль без Electron: main режет, unit проверяет список.

// Ключи верхнего уровня, которые реально читает renderWidget и
// пре-рендер index.html до возврата в виджет (аудит S.* 13 Dec 2026).
const WIDGET_KEYS = Object.freeze([
  'version',
  'schemaVersion',
  'account',
  'career',
  'session',
  'sessionBattles',
  'sessionTanks',
  'sessionTanksError',
  'sessionSync',
  'mode',
  'period',
  'widgetView',
  'widgetManualView',
  'muted',
  'lastFetchAt',
  'nextAutoRefreshAt',
  'lastBattle',
  'dailyProgress',
  'widgetSize',
  'widgetAdvice',
  'widgetTilt',
  'widgetDataLoading',
  'widgetGoal',
  'widgetSpark',
  'widgetOpacity',
  'widgetMode',
  'viewHotkeyStatus',
  'hotkeyStatus',
  'quitHotkeyStatus', // П29RW29-RW02 подпись клавиши выхода в панели виджета
  'whatsNew',
  'dataIssues',
  'offline',
  'lastGoodDataAt',
  'lastError',
  'refreshRetryAt',
  'storeRestoredFromBak',
  'stateError', // Ф50-B честная причина fallback-состояния и в виджете
  'slogan',
  'i18n',
  'trend',
  'trendSpark',
  'dynamics',
  'recentPerf',
  'recentN',
  'customPeriod',
]);

// Settings: только widget* и оформление/язык/звук плашки. Ключи API/AI,
// discordClientId, errorReporting, аналитика — только главное окно.
const SETTINGS_KEYS = Object.freeze([
  'nickname',
  'region',
  'theme',
  'uiTheme',
  'accent',
  'uiStyle',
  'colorScheme',
  'colorblind',
  'bgFxVariant',
  'animatedBg',
  'language',
  'refreshIntervalMs',
  'refreshIntervalLabel',
  'notifyAfterBattle',
  'battlePopups',
  'popupTemplate',
  'popupPosition',
  'popupDurationSec',
  'popupModel',
  'popupAdvice',
  'confetti',
  'soundTheme',
  'soundVolume',
  'autostart',
  'autostartState',
  'autostartDesired',
  'closeBehavior',
  'minimizeToTray', // П28NI28-NI05: панель настроек виджета читает и меняет
  'widgetHotkey',
  'widgetViewHotkey',
]);

function safeGet(obj, key) {
  try {
    return obj == null ? undefined : obj[key];
  } catch (_e) {
    return undefined;
  }
}
function ownEnumerable(obj, key) {
  try {
    return Object.prototype.propertyIsEnumerable.call(obj, key);
  } catch (_e) {
    return false;
  }
}
// JZ05-230: секретный ключ режется на ЛЮБОЙ глубине среза, не только
// widget* верхнего уровня: widgetFoo.apiKey, widgetLicense и
// widgetKey раньше проходили в узкий рендерер. 'Key$' с заглавной K
// отличает widgetKey от легитимного widgetHotkey.
const SECRET_KEY_RE =
  /(token|secret|password|passwd|credential|api[-_]?key|access[-_]?key|private[-_]?key|auth|license|[a-z0-9](?:session|cookie|bearer|jwt)|(^|[-_])(?:cookie|bearer|jwt)([-_]|$|[A-Z])|^session[-_]?id([-_]|$|[A-Z0-9]))/i; // KX17-230: mySessionId/xCookieValue/myBearer режутся, sessionBattles/sessionTanks живы
// DH1714-LO05: те же секретные формы, что признаны в stripSecrets/SW:
// wgkey/mykey (key-суффикс любого регистра), hwid/dsn/webhook/seed/pin/otp
// токенами и camel-формами, sessionValue/refreshValue. Легитимные
// sessionBattles/tokenCount/*hotkey/keyboard/monkey не режутся.
const SECRET_KEY_RE2 =
  /(^|[-_])(?:hwid|dsn|webhook|seed|pin|otp)([-_]|$)|[a-z0-9](?:Hwid|Dsn|Webhook|Seed|Pin|Otp)(?=$|[A-Z0-9_-])|(?:hwid|dsn|webhook|seed|pin|otp)(?:Value|Code|Url|URL|Phrase|Key|Token|Secret)|(?:session|refresh)(?:Value|Token|Key|Secret|Id|ID)/;
// П28KJ28-KR04: один список с scrub/strip — личные и устройственные
// имена любой глубины (email/hwidHash/machineId/fingerprint/serial/
// guid/installId/hostname/username/macAddress/deviceId/uuid/
// boardSerial/checksum/salt/signature/csrf/recoveryCode/mnemonic/
// applicationId/discordClientId/analyticsId/computerName/phone/
// passport и родственные) в узкий рендерер не проходят. Границы
// токена/camel: guidance/microphone/sessionBattles не режутся.
const SECRET_KEY_RE3 =
  /(^|[-_])(?:email|mail|e-?mail|hwid|fingerprint|serial|guid|uuid|hostname|username|checksum|salt|signature|csrf|mnemonic|phone|passport|pesel|snils|address|mac|dob|inn|login|logname)([-_]|$)|dateOfBirth|(?:machine|device|install|board|disk|hardware|analytics|application|discordClient|mac|computer|host|user|player|account|recovery|trial|email|mail|hwid|pc)[-_]?((?:id|hash|address|name|code|guid|serial)(?=$|[-_])|Id|ID|Hash|Address|Name|Code|Guid|Serial)/i;
// Camel-формы регистрозависимо: microphone/guidance не режутся.
const SECRET_KEY_RE3B =
  /[a-z0-9](?:Email|Mail|Hwid|Fingerprint|Serial|Guid|Uuid|Hostname|Username|Checksum|Salt|Signature|Csrf|Mnemonic|Phone|Passport)(?=$|[A-Z0-9_-])/;
// П28MS28-MS03: составные формы того же списка, что scrub/strip
// (signingKeyValue/mnemonicValue/saltValue/signatureValue/csrfValue/
// backupCode/sidValue/xsrfValue/magicLink/codeVerifier/keyMaterial/
// securityAnswer/phoneNumber/passportNumber/emailAddress).
const SECRET_KEY_RE4 =
  /(?:signingKey|mnemonic|salt|signature|csrf|backupCode|magicLink|codeVerifier|keyMaterial|securityAnswer|phoneNumber|passportNumber|emailAddress|sid|xsrf)(?:Value|Code|Link|Verifier|Material|Answer|Number|Address)?(?=$|[-_])/i;
const isSecretKey = (k) =>
  // П28NI28-NI05: widgetShowSession — флаг показа сессии, не секрет сессии.
  k !== 'widgetShowSession' &&
  !/^(?:author(?:[_-]?name|s)?|token[_-]?count|keyboard|keybinds?|monkey|hockey|donkey|turkey)$/i.test(
    k,
  ) &&
  !/hotkeys?$/i.test(k) &&
  (SECRET_KEY_RE.test(k) ||
    SECRET_KEY_RE2.test(k) ||
    SECRET_KEY_RE3.test(k) ||
    SECRET_KEY_RE3B.test(k) ||
    SECRET_KEY_RE4.test(k) ||
    /key$/i.test(k));
// IZ08-230: срез не разделяет ссылок с полным state: глубокая копия
// plain-данных с капами глубины/ширины и защитой от циклов/геттеров.
// JZ06-230: общий бюджет клона (узлы+символы строк): DAG depth8
// branch4 без бюджета разворачивался в ~900 КБ JSON, image в 1 МБ
// проходил целиком. Сверх бюджета — null/обрезка строки, не рост.
const MAX_CLONE_NODES = 4000;
const MAX_CLONE_CHARS = 128 * 1024;
const MAX_CLONE_STRING = 8192;
function clonePlain(v, depth, seen, budget) {
  budget.nodes += 1;
  if (budget.nodes > MAX_CLONE_NODES) return null;
  if (typeof v === 'string') {
    const room = Math.max(0, Math.min(MAX_CLONE_STRING, MAX_CLONE_CHARS - budget.chars));
    const out = v.length > room ? v.slice(0, room) : v;
    budget.chars += out.length;
    return out;
  }
  if (v == null || typeof v !== 'object') {
    return typeof v === 'function' || typeof v === 'symbol' || typeof v === 'bigint'
      ? undefined
      : v;
  }
  if (v instanceof Date) return new Date(v.getTime());
  if (depth > 8) return null;
  if (seen.has(v)) return null;
  seen.add(v);
  try {
    if (Array.isArray(v)) {
      const out = [];
      const len = Math.min(v.length, 1000);
      for (let i = 0; i < len; i++) out.push(clonePlain(safeGet(v, i), depth + 1, seen, budget));
      return out;
    }
    const out = {};
    let count = 0;
    try {
      // JZ06: for-in с ранним выходом вместо Object.keys по словарю
      // из 200k ключей целиком.
      for (const k in v) {
        if (!ownEnumerable(v, k)) continue;
        if (count >= 1000) break;
        count += 1;
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        if (isSecretKey(k)) continue;
        budget.chars += k.length;
        if (budget.chars > MAX_CLONE_CHARS) break;
        const val = clonePlain(safeGet(v, k), depth + 1, seen, budget);
        if (val !== undefined) out[k] = val;
      }
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return out;
    }
    return out;
  } finally {
    seen.delete(v);
  }
}
const clone = (v) => clonePlain(v, 0, new Set(), { nodes: 0, chars: 0 });

// IZ01/JZ05-230: widget*-ключ с секретом в имени в срез не проходит.
function sliceSettings(settings) {
  const src = settings && typeof settings === 'object' ? settings : {};
  const out = {};
  try {
    for (const k of SETTINGS_KEYS) {
      // IZ07-230: только собственные enumerable поля.
      if (ownEnumerable(src, k)) out[k] = clone(safeGet(src, k));
    }
    let widgetCount = 0;
    let scanned = 0;
    try {
      // JZ06-230: for-in с капом скана вместо Object.keys целиком;
      // IZ05-230: Proxy с бросающим ownKeys — пустой/частичный срез.
      for (const k in src) {
        if (!ownEnumerable(src, k)) continue;
        scanned += 1;
        if (scanned > 5000) break;
        if (!k.startsWith('widget') || isSecretKey(k)) continue;
        if (Object.hasOwn(out, k)) continue;
        // IZ09-230: кап числа widget*-ключей.
        if (widgetCount >= 500) break;
        widgetCount++;
        out[k] = clone(safeGet(src, k));
      }
    } catch (_e) {
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
      return out;
    }
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    return out;
  }
  return out;
}

const TOP_TANK_FIELDS = [
  'tankId',
  'name',
  'tier',
  'nation',
  'type',
  'image',
  'imageLarge',
  'battles',
  'wins',
  'winrate',
  'avgDamage',
  'mastery',
  'masteryState',
];
function thinRow(r) {
  // IZ11-230: бросающий геттер строки — строка пропущена, не throw.
  try {
    if (!r || typeof r !== 'object') return null;
    const tankId = r.tankId;
    if (tankId == null) return null;
    const out = { tankId: clone(tankId) };
    for (const f of TOP_TANK_FIELDS.slice(1)) out[f] = clone(r[f]);
    const damageTotal = r.damageTotal;
    out.damageTotal = clone(damageTotal != null ? damageTotal : r.damage);
    return out;
  } catch (_e) {
    return null;
  }
}
function thinRows(rows) {
  const seen = new Map();
  const out = [];
  let nanSeq = 0;
  let scanned = 0;
  for (const r of Array.isArray(rows) ? rows : []) {
    // IZ09/JZ06-230: кап строк и скана (миллион битых строк — не цикл).
    scanned += 1;
    if (out.length >= 1000 || scanned > 5000) break;
    const thin = thinRow(r);
    if (!thin) continue;
    // IZ10-230: 1 и "1" — разные ключи, NaN не сливает разные танки.
    const id = thin.tankId;
    const key =
      typeof id === 'number' && Number.isNaN(id) ? 'nan:' + nanSeq++ : typeof id + ':' + String(id);
    if (seen.has(key)) {
      out[seen.get(key)] = thin;
    } else {
      seen.set(key, out.length);
      out.push(thin);
    }
  }
  return out;
}

// topTanks виджету нужен (вид танка/топ), vehicles.rows — нет: main
// шлёт topTanks=[] когда vehicles загружены (ПСКАЛ17), поэтому срез
// сам выводит тонкий topTanks из vehicles и vehicles не отдаёт.
// IZ02-230: готовый topTanks проходит ту же whitelist полей.
function thinTopTanks(full) {
  const src = full && typeof full === 'object' ? full : {};
  const ready = safeGet(src, 'topTanks');
  if (Array.isArray(ready) && ready.length) return thinRows(ready);
  const vehicles = safeGet(src, 'vehicles');
  const rows = vehicles && typeof vehicles === 'object' ? safeGet(vehicles, 'rows') : null;
  return thinRows(Array.isArray(rows) ? rows : []);
}

function sliceStateForWindow(full, kind) {
  if (kind === 'main') return full;
  if (kind !== 'widget' && kind !== 'widget-settings') return {};
  const src = full && typeof full === 'object' ? full : {};
  const out = {};
  // IZ04/IZ06-230: каждое поле читается один раз, бросающий геттер
  // пропускается, аккаунт не смешивается из разных snapshot.
  const snapshot = {};
  for (const k of WIDGET_KEYS) {
    try {
      if (k in src) snapshot[k] = src[k];
    } catch (_e) {
      snapshot[k] = undefined;
    }
  }
  for (const k of WIDGET_KEYS) {
    if (k !== 'account' && snapshot[k] !== undefined) out[k] = clone(snapshot[k]);
  }
  const account = snapshot.account;
  if (account && typeof account === 'object') {
    out.account = {
      nickname: clone(safeGet(account, 'nickname')),
      region: clone(safeGet(account, 'region')),
      account_id: clone(safeGet(account, 'account_id')),
    };
  }
  out.settings = sliceSettings(safeGet(src, 'settings'));
  out.topTanks = thinTopTanks(src);
  // updateAvailable: только версия (звук/подпись), без releaseNotes.
  const upd = safeGet(src, 'updateAvailable');
  out.updateAvailable =
    upd && typeof upd === 'object' ? { version: clone(safeGet(upd, 'version')) } : null;
  return out;
}

// Ф50-B (buyer #39): честное минимальное состояние, когда полный
// getState бросил: settings/account/career из store как есть и
// названная причина stateError, ничего не выдумывает. Раньше бросок
// get-state превращался в envelope {ok:false} без settings (вечный
// скелет), а broadcast при броске молча возвращался.
function fallbackState230(err, deps) {
  const d = deps && typeof deps === 'object' ? deps : {};
  let license = null;
  try {
    license = typeof d.licenseState === 'function' ? d.licenseState() : null;
  } catch (e) {
    if (typeof d.noteSwallowedError === 'function') d.noteSwallowedError(e);
  }
  const store = d.store && typeof d.store === 'object' ? d.store : {};
  return {
    version: d.version,
    settings: store.settings || {},
    account: store.account || null,
    career: store.career || null,
    license: license,
    widgetMode: d.widgetMode,
    stateError: {
      message: String(err?.message || err || 'getState failed').slice(0, 300),
      at: new Date().toISOString(),
    },
  };
}

// JZ13-230: exports заморожен, как у ipc-* модулей.
module.exports = Object.freeze({
  WIDGET_KEYS,
  SETTINGS_KEYS,
  sliceSettings,
  thinTopTanks,
  sliceStateForWindow,
  fallbackState230,
});
