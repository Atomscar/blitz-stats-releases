// main-store230.js — store: isStoreLike/assignStoreSafe/migrateStore
// (вынесено из main-core230.js, фаза 25 BS: 749 строк/69КБ > лимитов).
// Дословно, без изменения поведения; main-core230.js ре-экспортирует 1:1.
// biome-ignore-all format: дословный вынос из main-core230.js.
const SettingsValidate = require('./settings-validate.js');
const KeyLayout = require('./key-layout.js'); // П28OO28DH-OO06 ключ при загрузке тем же fixApiKey, что сохранение (модуль уже в build.files)
// П25CF-OW02: единый источник дефолтных строк виджета живёт здесь,
// рядом с миграцией; main-core230.js импортирует, а не держит копию
// (распил потерял импорт и миграция схемы 0 молча падала в catch).
function defaultWidgetRows() {
  return [
    { id: 'battles', on: true, sep: true },
    { id: 'damage', on: true, sep: true },
    { id: 'winrate', on: true, sep: false },
    { id: 'survival', on: false, sep: false },
    { id: 'streak', on: false, sep: false },
    { id: 'sessionBattles', on: false, sep: false },
    { id: 'accuracy', on: false, sep: false },
    { id: 'frags', on: false, sep: false },
    { id: 'lifetime', on: false, sep: false },
    { id: 'xp', on: false, sep: false },
    { id: 'spotted', on: false, sep: false }, { id: 'battleDamage', on: false, sep: false }, { id: 'battleAssist', on: false, sep: false }, { id: 'battleBlocked', on: false, sep: false }
  ];
}
const noteSwallowedError = (e) => { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e); }; // ПBF16-230
// DH0054D17-ZLL01: метка триала одним строгим разбором с потребителем
// licenseState (trialTsMs230/parseServerTsMs): число мс, epoch-секунды,
// числовая строка секунд/мс и ISO с зоной — один момент; наивное время,
// перекат календаря и мусор — NaN. Окно проверяет вызывающий.
function trialMsZLL(v) {
  const norm = (n) => (Number.isFinite(n) && n >= 1e9 && n < 1e11 ? n * 1000 : n);
  if (typeof v === 'number') return norm(v);
  if (typeof v !== 'string') return NaN;
  const s = v.trim();
  if (/^\d+(\.\d+)?$/.test(s)) return norm(Number(s));
  const m = /^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?([Zz]|[+-]\d{2}:?\d{2})$/.exec(s);
  if (!m) return NaN;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  const badTime = +m[4] > 23 || +m[5] > 59 || (m[6] != null && +m[6] > 59) || (m[7] !== 'Z' && m[7] !== 'z' && (+m[7].slice(-2) > 59 || +m[7].slice(1, 3) * 60 + +m[7].slice(-2) > (m[7][0] === '+' ? 840 : 720)));
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3] || badTime) return NaN;
  return Date.parse(s.replace(' ', 'T').replace(/t(?=\d{2}:)/, 'T').replace(/z$/, 'Z'));
}
// BL29 + CV05/CV06/EI06-230 (web blitz-store-backup): junk и пустой
// primary ({settings:{}} / три пустые секции) — не store, .bak побеждает;
// слабый раздел сам не store, но с >=3 известными ключами схемы — store.
function isStoreLike(v) { try { return isStoreLikeInnerZLA(v); } catch { return false; } } /* DH0026D17-ZLA03 бросающий геттер — не store, не throw */
function isStoreLikeInnerZLA(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const stackZT = [[v, 0]]; const seenZT = new Set();
  while (stackZT.length) { const [nodeZT, depthZT] = stackZT.pop(); if (depthZT > 256) return false; if (!nodeZT || typeof nodeZT !== 'object' || seenZT.has(nodeZT)) continue; seenZT.add(nodeZT); if (Array.isArray(nodeZT)) for (const x of nodeZT) stackZT.push([x, depthZT + 1]); else for (const k of Object.keys(nodeZT)) stackZT.push([nodeZT[k], depthZT + 1]); } /* DH0906D16-ZT01 усечённый по глубине primary/.bak не store, хорошая копия побеждает */
  // DH1404-HX04: паритет с web (EI07/IN16) — неправдоподобная схема
  // (>10 при текущей 1) и settings только с чужими ключами не store:
  // хороший .bak побеждает мусорный primary, а не наоборот.
  const schemaNum =
    typeof v.schemaVersion === 'string' && /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(v.schemaVersion.trim()) // DH1539-JH01 нотации числа признаются числом
      ? Number(v.schemaVersion)
      : v.schemaVersion;
  if (typeof schemaNum === 'number' && (!Number.isFinite(schemaNum) || schemaNum < 0 || schemaNum > 10)) return false; /* DH1354D16-ZDQ05 */
  const plain = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const nonEmpty = (x) => (plain(x) && Object.keys(x).length > 0) || (Array.isArray(x) && x.length > 0);
  // П24BB-MF03: канон web — известная настройка с пустым значением
  // ({nickname:''}) сама по себе не store и не побеждает хороший .bak.
  const meaningfulSettingValue = (x) =>
    (typeof x === 'string' && x.trim().length > 0) ||
    (typeof x === 'number' && Number.isFinite(x)) ||
    typeof x === 'boolean' ||
    (Array.isArray(x) && x.length > 0) ||
    (plain(x) && Object.keys(x).length > 0);
  if (
    plain(v.settings) &&
    Object.keys(v.settings).some(
      (k) =>
        meaningfulSettingValue(v.settings[k]) &&
        (/^(theme|themeRemapMigrated227|uiTheme|uiStyle|nickname|apiKey|apiKeyEnc|aiKey|aiKeyEnc|geminiKey|geminiKeyEnc|analyticsKey|analyticsKeyEnc|obsToken|obsTokenEnc|analyticsId|region|language|languageHint|accent|colorScheme|colorblind|refreshIntervalMs|sound|soundVolume|soundTheme|animatedBg|bgFxVariant|confetti|errorReporting|diagnosticsEnabled|aiEnabled|aiProvider|aiModel|aiInstallId|ollama|betaChannel|betaChannelChoice|ageConfirmed|consentAt|consentVersion|onboardingDone|onboardingStarted|tourDone|recentNicknames|accountId|battlePopups|notifyAfterBattle|notifyUpdate|replayWatch|replayDir|sessionAutoResetHour|autostart|autostartPath|autostartExplicitOffAt|minimizeToTray|closeBehavior|autoDetectGame|autoSessionOnGameLaunch|analyticsOptIn|crashDumpConsent|discordEnabled|discordClientId|gpuSafeMode|keyStorage|obsOverlayEnabled|ocrResultPopup|questsUnlocked|speechEnabled|speechRate|uiZoom|updateDeferDuringGame|updateMeteredConnection|prevDarkUiTheme|muted|searchRegion|soundQuietHours|soundQuietFrom|soundQuietTo|tailMigrated221|closeBehaviorMigratedToExit227|achNamesMigrated222|masteryTailMigrated224|refreshIntervalMigratedTo1s227|dedupeMigrated228)$|^(widget|popup|tab|hotkey)[A-Z]/.test(
          k,
        ) ||
          k === 'widgetRows' ||
          k === 'widgetStats'),
    )
  )
    return true;
  // DH0514-AV6 + П25BN-NS05: лицензия/токен сами по себе — настоящий
  // store только с известной формой внутри (как аккаунт и web wgAuth):
  // мусор {x:1} с именем секции хорошую копию не побеждает, а настоящая
  // активация веткой .bak/дефолтов не перезаписывается.
  const knownSection = (x, fields) =>
    plain(x) &&
    fields.some((f) => {
      const val = x[f];
      return (
        (typeof val === 'string' && val.trim().length > 0) ||
        (typeof val === 'number' && Number.isFinite(val) && val > 0) ||
        val === true
      );
    });
  if (
    knownSection(v.license, [
      'key',
      'keyEnc',
      'keyId',
      'activated',
      'activatedAt',
      'status',
      'state',
      'expiresAt',
      'serverVerified',
    ]) ||
    knownSection(v.wgAuth, [
      'nickname',
      'account_id',
      'accountId',
      'access_token',
      'access_tokenEnc',
      'expires_at',
      'expiresAt',
      'region',
    ])
  )
    return true;
  // П24BB-MF03: аккаунт с идентичностью сам по себе настоящий store
  // (канон web) — primary только с аккаунтом не теряется в .bak/дефолты
  // и предыдущее поколение с аккаунтом пишется в резервную копию.
  if (
    plain(v.account) &&
    ((typeof v.account.account_id === 'number' && Number.isSafeInteger(v.account.account_id) && v.account.account_id > 0) ||
      (typeof v.account.account_id === 'string' && /^0*[1-9]\d{0,15}$/.test(v.account.account_id.trim())) /* DH0906D16-ZT02 канон id как web */ ||
      (typeof v.account.nickname === 'string' && v.account.nickname.trim()))
  )
    return true;
  // ПDH0929-WX04 (фронт GU): метка триала — доказательство настоящего
  // store только в правдоподобном окне (2020..сейчас+12 ч, как якорь
  // licenseState П26EC-UB04): будущая/мусорная метка одна хороший .bak
  // не побеждает.
  { const trialMs = trialMsZLL(v.trialStartedAt); if (Number.isFinite(trialMs) && trialMs >= Date.UTC(2020, 0, 1) && trialMs <= Date.now() + 12 * 3600000) return true; } /* DH0054D17-ZLL01 формы потребителя — доказательство store */
  // Осмысленность секции — по форме полей, как web: мусор {x:1} в
  // двух секциях не store; слабый раздел спасает только >=3 известных.
  const meaningfulValue = (x) => (typeof x === 'string' && x.trim().length > 0) || (typeof x === 'number' && Number.isFinite(x) && x > 0) || x === true || (Array.isArray(x) && x.some((e) => plain(e) && Object.keys(e).length > 0)) || (plain(x) && Object.keys(x).length > 0);
  const SECTION_FIELDS = { career: /^(nickname|accountId|account_id|totalBattles|regularBattles|ratedBattles|wins|losses|winrate|avgDamage|damageDealt|updatedAt)$/, session: /^(startedAt|baseBattles|baseDamage|baseWins|battles|damage|wins|tankId|tank)$/, tracking: /^(startedAt|nickname|accountId|account_id|rows|total|fieldsV|fieldsV2|updatedAt|hasBattles|base|baseline)$/, duo: /^(startedAt|partner|partnerInfo|accountId|account_id|me|total|updatedAt|hasBattles)$/, wgAuth: /^(nickname|account_id|accountId|expiresAt|region)$/, dailyBase: /^(day|date|battles|wins|damage|at|startedAt)$/, achievements: /^(items|count|total|updatedAt)$/, dailyGoals: /^(targetBattles|targetWinrate)$/, sessionTanksBase: /^(startedAt|tanks|battles|wins|damage)$/, customPeriod: /^(from|to)$/ }; /* DH1129D16-ZBU02 секции web */
  const meaningfulSection = (k, x) => {
    if (k === 'masterySnapshots' && plain(x)) return Object.entries(x).some(([date, day]) => /^\d{4}-\d{2}-\d{2}$/.test(date) && plain(day) && Object.entries(day).some(([id, val]) => /^\d+$/.test(id) && Number.isInteger(val) && val >= 0 && val <= 4)); /* DH1106D16-ZBN01 формы web */
    if (k === 'tankSnapshots' && plain(x)) return Object.entries(x).some(([date, day]) => /^\d{4}-\d{2}-\d{2}$/.test(date) && plain(day) && Object.entries(day).some(([id, row]) => /^\d+$/.test(id) && plain(row) && ['b', 'w', 'd'].some((f) => typeof row[f] === 'number' && Number.isFinite(row[f]) && row[f] >= 0)));
    if (k === 'replayFeed' && Array.isArray(x)) return x.some((e) => plain(e) && ((typeof e.map === 'string' && e.map.trim() && ['win', 'wins', 'won', 'victory', 'победа', 'победы', 'побед', 'победил', 'выиграл', 'перемога', 'перемоги', 'перемог', 'виграв', 'loss', 'losses', 'defeat', 'lost', 'lose', 'поражение', 'поражения', 'поражений', 'проиграл', 'поразка', 'поразки', 'поразок', 'програв', 'draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'] /* DH0026D17-ZKY02 */.includes(typeof e.result === 'string' ? e.result.trim().toLowerCase() : e.result) /* ПDH2009D16-ZIA07 */) || (Number.isSafeInteger(e.tankId) && e.tankId > 0 && typeof e.damage === 'number' && Number.isFinite(e.damage) && e.damage >= 0)));
    if (k === 'vehiclesColumns' && Array.isArray(x)) return x.some((e) => typeof e === 'string' && /^[A-Za-z]+$/.test(e)); /* DH1129D16-ZBU02 */
    if (k === 'recentNicknames' && Array.isArray(x)) return x.some((e) => typeof e === 'string' && e.trim().length > 0);
    if (Array.isArray(x)) return x.some((e) => plain(e) && Object.keys(e).some((f) => /^(tankId|tank_id|id|name|battles|wins|damage|winrate|at|date|target|targetBattles|targetWinrate|nickname|account_id|accountId|win|tier)$/.test(f) && meaningfulValue(e[f])));
    if (!plain(x) || !Object.keys(x).length) return false;
    if (SECTION_FIELDS[k]) return Object.keys(x).some((f) => SECTION_FIELDS[k].test(f) && meaningfulValue(x[f]));
    if (['snapshots', 'serverSnapshots', 'tankSnapshots', 'masterySnapshots', 'masteryByTank'].includes(k)) return Object.values(x).some((e) => (typeof e === 'number' && Number.isFinite(e) && e > 0) || (plain(e) && Object.keys(e).some((f) => /^(battles|wins|damage|winrate|avgDamage|markOfMastery|mastery|count|at|date|tankId|id)$/.test(f) && meaningfulValue(e[f])))); /* DH1106D16-ZBN01 map-секции web */
    if (k === 'account') return false;
    return Object.keys(x).length > 0;
  };
  let meaningful = 0, known = 0, weak = 0;
  for (const k of ['settings', 'account', 'career', 'topTanks', 'snapshots', 'serverSnapshots', 'tankSnapshots', 'masterySnapshots', 'battleHistory', 'session', 'sessionBattles', 'tracking', 'goals', 'masteryByTank', 'lastFetchAt', 'dailyBase', 'duo', 'wgAuth', 'achievements', 'watchlist', 'replayFeed', 'dailyGoals', 'celebrated', 'playlist', 'sessionArchive', 'replayArchive', 'seasonArchive', 'vehiclesColumns', 'sessionTanksBase', 'recentNicknames', 'customPeriod', 'mode', 'period', 'widgetView', 'muted', 'recentN']) { /* DH1129D16-ZBU02 STORE_KEYS web */
    const x = v[k];
    if (plain(x) || Array.isArray(x)) known++;
    if (k === 'settings') continue;
    if (k === 'mode' || k === 'period' || k === 'widgetView' || k === 'muted' || k === 'recentN') { if ((k === 'mode' && (x === 'regular' || x === 'rated')) || (k === 'period' && ['session', 'today', 'week', 'month', 'days60', 'days90', 'year', 'custom', 'all'].includes(x)) || (k === 'widgetView' && ['main', 'session', 'career', 'mini', 'tanks', 'pre', 'post'].includes(x)) || (k === 'muted' && typeof x === 'boolean') || (k === 'recentN' && [50, 100, 500, 1000].includes(x))) meaningful++; continue; } /* DH1129D16-ZBU02 валидный скаляр — данные */
    if (meaningfulSection(k, x)) meaningful++;
    else if (nonEmpty(x)) weak++;
    else if (k === 'lastFetchAt' && ((typeof x === 'number' && Number.isFinite(x) && x > 0) || (typeof x === 'string' && (/^\d{10,13}$/.test(x.trim()) || (/^\d{4}-\d{2}-\d{2}/.test(x.trim()) && Number.isFinite(Date.parse(x))))))) meaningful++;
  }
  return meaningful >= 2 || (meaningful >= 1 && known >= 3) || (weak >= 1 && known >= 3);
}
// ПDV3-230: слияние загруженного store без подмены прототипа:
// __proto__/constructor/prototype из JSON не назначаются, settings
// мержится поверх свежих дефолтов (старый профиль без новых ключей
// не затирает дефолты целиком — DV13).
function assignStoreSafe(target, src) {
  if (!src || typeof src !== 'object') return target;
  // AC: глубокая чистка __proto__/constructor/prototype на любой глубине
  // (вложенный заражал клоны career), кап глубины от циклических графов.
  // DH0514-AV5: глубина до 256 сохраняется целиком (цикл — null по
  // пути, не по глубине); сверх — честный маркер усечения и запись в
  // storeLoadWarnings, а не молчаливый null, закреплённый checksum.
  const warn = (msg) => {
    // Имя гигантского ключа не раздувает карантин и предупреждения:
    // хранится только обрезанная форма.
    const short = String(msg).length > 256 ? String(msg).slice(0, 253) + '...' : String(msg);
    if (!Array.isArray(target.storeLoadWarnings)) target.storeLoadWarnings = [];
    if (target.storeLoadWarnings.length < 20 && !target.storeLoadWarnings.includes(short)) target.storeLoadWarnings.push(short);
  };
  const shortKey = (k) => (String(k).length > 128 ? String(k).slice(0, 125) + '...' : String(k));
  const clean = (v, depth, seen) => {
    if (!v || typeof v !== 'object') return v;
    if (depth > 256) { warn('depth-truncated'); return { __truncatedDepth: true }; }
    if (seen.has(v)) { warn('cycle-truncated'); return null; }
    seen.add(v);
    let out;
    if (Array.isArray(v)) { out = []; for (let i = 0; i < v.length; i++) { let x; try { x = v[i]; } catch (e) { noteSwallowedError(e); warn('getter-skipped'); continue; } out.push(clean(x, depth + 1, seen)); } } /* DH0026D17-ZLA03 */
    else {
      out = {};
      let keysZLA = [];
      try { keysZLA = Object.keys(v); } catch (e) { noteSwallowedError(e); warn('getter-skipped'); }
      for (const k of keysZLA) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        let xv; try { xv = v[k]; } catch (e) { noteSwallowedError(e); warn('getter-skipped:' + shortKey(k)); continue; } /* DH0026D17-ZLA03 */
        out[k] = clean(xv, depth + 1, seen);
      }
    }
    seen.delete(v);
    return out;
  };
  const SECTION_CAPS = { settings: 524288, session: 524288, account: 262144, career: 1048576, dailyBase: 65536, dailyGoals: 16384, wgAuth: 131072, license: 131072, tracking: 2097152, goals: 262144, celebrated: 131072, masteryByTank: 524288, achMeta: 2097152, achievements: 1048576, achSections: 131072, encycloInfo: 65536, clanStats: 524288, medalsFull: 1048576, aiCoach: 262144, averagesMeta: 65536, averagesCache: 2097152, watchlist: 65536, recentNicks: 65536, sessionBattles: 524288, topTanks: 1048576, wgFieldWatch: 524288, replayStreamSources: 524288, crashDumpsSentAt: 65536, snapshots: 1048576, battleHistory: 2097152, replayFeed: 1048576, sessionArchive: 1048576, seasonArchive: 1048576, replayArchive: 1048576, replayQuarantine: 524288, tankSnapshots: 2097152, masterySnapshots: 1048576, snapshotsByAccount: 2097152, serverSnapshots: 2097152, preliminaryBattles: 524288, expectedSamples: 524288, careerFloorByAccount: 524288 }; /* DH0026D17-ZLA01 */ // П23BU-GL06 + П28MN28-MN04 капы всех известных тяжёлых секций
  // DH1539-JH03: служебные списки загрузки из файла не затирают
  // накопленную диагностику — сливаются после обхода (см. ниже).
  const safeSrcZLA = (k) => { try { return src[k]; } catch (e) { noteSwallowedError(e); warn('getter-skipped:' + k); return undefined; } }; /* DH0026D17-ZLA03 */
  const srcWarningsRawZLA = safeSrcZLA('storeLoadWarnings');
  const srcQuarantinedRawZLA = safeSrcZLA('unknownFieldsQuarantined');
  const srcWarnings = Array.isArray(srcWarningsRawZLA) ? srcWarningsRawZLA.filter((x) => typeof x === 'string').slice(0, 20).map((x) => (x.length > 256 ? x.slice(0, 253) + '...' : x)) : [];
  const srcQuarantined = Array.isArray(srcQuarantinedRawZLA) ? srcQuarantinedRawZLA.filter((x) => typeof x === 'string').slice(0, 64).map((x) => (x.length > 128 ? x.slice(0, 125) + '...' : x)) : [];
  const knownTopZEO = new Set(Object.keys(target)); let extraTopZEO = 0; /* DH1519D16-ZEO04 кап числа неизвестных верхних полей, как settings */
  let srcKeysZLA = [];
  try { srcKeysZLA = Object.keys(src); } catch (e) { noteSwallowedError(e); warn('getter-skipped'); } /* DH0026D17-ZLA03 */
  for (const k of srcKeysZLA) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (k === 'storeLoadWarnings' || k === 'unknownFieldsQuarantined') continue; // DH1539-JH03
    if (!knownTopZEO.has(k)) { extraTopZEO += 1; if (extraTopZEO > 64) { if (extraTopZEO === 65) warn('field-trimmed:extraKeys'); continue; } } /* DH1519D16-ZEO04 */
    // DH0514-AV3 + П23BU-GL06: гигантское поле внутри секции вырезается, секция сверх капа — в карантин по имени (известная тоже).
    let val; try { val = src[k]; } catch (e) { noteSwallowedError(e); warn('getter-skipped:' + shortKey(k)); continue; } /* DH0026D17-ZLA03 */ const cap = SECTION_CAPS[k] || (Object.prototype.hasOwnProperty.call(target, k) ? 33554432 : 512 * 1024); let size = 0;
    try { size = Buffer.byteLength(JSON.stringify(val) || ''); } catch (e) { noteSwallowedError(e); size = Infinity; }
    if (size > cap && (SECTION_CAPS[k] || Object.prototype.hasOwnProperty.call(target, k)) && val && typeof val === 'object' && !Array.isArray(val)) {
      // П25DA-RE02: размер поля считается один раз (ключ+значение) и
      // вычитается при удалении — без полной сериализации секции на
      // каждое поле (была квадратичность на тысячах мелких полей).
      val = Object.assign({}, val);
      const fieldBytes = new Map();
      for (const f of Object.keys(val)) {
        let vb;
        try { vb = Buffer.byteLength(JSON.stringify(val[f]) || ''); } catch (e) { noteSwallowedError(e); vb = Infinity; }
        fieldBytes.set(f, vb === Infinity ? Infinity : Buffer.byteLength(JSON.stringify(f)) + 1 + vb);
      }
      const sectionSize = () => {
        let total = 2;
        let n = 0;
        for (const b of fieldBytes.values()) { if (b === Infinity) return Infinity; total += b; n += 1; }
        return n > 1 ? total + n - 1 : total;
      };
      for (const f of Object.keys(val)) {
        const vb = fieldBytes.get(f);
        if (vb === Infinity || vb > 65536 + Buffer.byteLength(JSON.stringify(f)) + 1) {
          // П26DS-TA05: карта мелких записей (questsByAccount и родня)
          // урезается по записям в бюджет секции, а не вырезается
          // целиком: текущий аккаунт первым, дальше новейшие записи
          // (хвост вставки), обрезка названа field-trimmed. Кап секции
          // не ослаблен; одиночное гигантское значение — прежний карантин.
          let fv; try { fv = val[f]; } catch (e) { noteSwallowedError(e); fv = null; } /* DH0026D17-ZLA03 */
          let entries = null;
          try { entries = fv && typeof fv === 'object' && !Array.isArray(fv) ? Object.entries(fv) : null; } catch (e) { noteSwallowedError(e); entries = null; }
          const smallEntries = entries && entries.length > 1 && entries.every(([ek, ev]) => {
            try { return Buffer.byteLength(JSON.stringify(ev) || '') <= 16384; } catch (e) { noteSwallowedError(e); return false; }
          });
          if (!smallEntries) { delete val[f]; fieldBytes.delete(f); warn('field-quarantined:' + k + '.' + f); continue; }
          const others = sectionSize() - vb;
          const budget = Math.max(0, cap - others);
          const srcAccountZLA = safeSrcZLA('account'); /* DH0026D17-ZLA03 */
          const curAcc = (srcAccountZLA && typeof srcAccountZLA === 'object' ? srcAccountZLA : null) || (target.account && typeof target.account === 'object' ? target.account : null);
          const curKey = curAcc && curAcc.account_id != null ? String(curAcc.account_id).trim().replace(/^\+/, '').replace(/^0+(?=\d)/, '') + ':' + String(curAcc.region || 'eu').trim().toLowerCase().replace(/^com$/, 'na') : null;
          const ordered = entries.slice().reverse();
          if (curKey) { const ci = ordered.findIndex(([ek]) => ek.trim().replace(/^\+/, '').replace(/^0+(?=\d)/, '').replace(/:com$/i, ':na') === curKey); if (ci > 0) ordered.unshift(ordered.splice(ci, 1)[0]); } /* DH1354D16-ZDQ06 legacy-ключ com текущего аккаунта узнаётся приоритетом */
          const kept = {}; let keptBytes = Buffer.byteLength(JSON.stringify(f)) + 1 + 2; let keptCount = 0;
          for (const [ek, ev] of ordered) {
            if (ek === '__proto__' || ek === 'constructor' || ek === 'prototype') continue;
            let eb; try { eb = Buffer.byteLength(JSON.stringify(ek)) + 1 + Buffer.byteLength(JSON.stringify(ev) || 'null') + 1; } catch (e) { noteSwallowedError(e); continue; }
            if (keptBytes + eb > budget) continue; // невмещающаяся запись пропускается, остальные целы
            kept[ek] = ev; keptBytes += eb; keptCount += 1;
          }
          if (!keptCount) { delete val[f]; fieldBytes.delete(f); warn('field-quarantined:' + k + '.' + f); continue; }
          val[f] = kept; fieldBytes.set(f, keptBytes); warn('field-trimmed:' + k + '.' + f);
        }
      }
      size = sectionSize();
      // DH1539-JH04: кап секции режет самые тяжёлые поля поимённо до бюджета, идентичность (ник/ключ) не карантинится вместе с соседями.
      if (size > cap) {
        const keep = new Set(['nickname', 'apiKey', 'region', 'language', 'account_id', 'accountId']);
        const heavy = Object.keys(val).filter((f) => !keep.has(f)).map((f) => [f, fieldBytes.get(f)]).sort((a, b) => b[1] - a[1]);
        for (const [f, b] of heavy) {
          if (size <= cap) break;
          delete val[f];
          fieldBytes.delete(f);
          warn('field-quarantined:' + k + '.' + f);
          size = size === Infinity ? sectionSize() : size - b - (fieldBytes.size > 0 ? 1 : 0);
        }
      }
    }
    // П25BN-NS07: массивная секция сверх капа урезается до новейшего
    // хвоста внутри капа с предупреждением, а не карантинится целиком
    // с потерей всех записей (импорт честно принимает 5000 боёв).
    if (size > cap && Array.isArray(val)) {
      // П25CU-QN06: ранжированные секции (topTanks/goals/watchlist)
      // сохраняют голову рейтинга; хронологические — новейший хвост.
      const headFirst = ['topTanks', 'goals', 'watchlist'].includes(k);
      const kept = [];
      let keptSize = 2;
      for (let j = 0; j < val.length; j++) {
        const i = headFirst ? j : val.length - 1 - j;
        let es = 0; let elemZLA;
        try { elemZLA = val[i]; es = Buffer.byteLength(JSON.stringify(elemZLA) || 'null') + 1; } catch (e) { noteSwallowedError(e); es = Infinity; } /* DH0026D17-ZLA03 */
        if (keptSize + es > cap) continue; // гигантская запись пропускается, мелкие за ней целы
        keptSize += es;
        kept.push(elemZLA);
      }
      if (!headFirst) kept.reverse();
      if (kept.length < val.length) warn('field-trimmed:' + k);
      val = kept;
      size = keptSize;
    }
    if (size > cap) { if (!Array.isArray(target.unknownFieldsQuarantined)) target.unknownFieldsQuarantined = []; const qk = shortKey(k); if (!target.unknownFieldsQuarantined.includes(qk)) target.unknownFieldsQuarantined.push(qk); warn('field-quarantined:' + qk); continue; }
    // П26DM-230 SF03: битая секция-объект (массив/строка/число) не затирает свежие дефолты целиком.
    if (target[k] && typeof target[k] === 'object' && !Array.isArray(target[k]) && (!val || typeof val !== 'object' || Array.isArray(val))) { warn('section-type-kept:' + k); continue; }
    if (val && typeof val === 'object' && !Array.isArray(val) && !['celebrated', 'masteryByTank', 'tankSnapshots', 'masterySnapshots', 'snapshotsByAccount', 'achSections', 'medalsFull', 'averagesCache', 'wgFieldWatch', 'replayStreamSources', 'crashDumpsSentAt', 'featureFlagsCache', 'widgetPosByDisplay', 'replayMasteryByTank', 'snapshots', 'serverSnapshots', 'cmpSnapshots', 'careerFloorByAccount'].includes(k)) /* DH0026D17-ZLA01 карта по аккаунтам */ { /* DH1106D16-ZBN04 + DH1519D16-ZEO04 кап числа неизвестных ключей классом по всем записным секциям; карты по танкам/датам/аккаунтам — данные, не лишние ключи */
      const knownKeysZBN = target[k] && typeof target[k] === 'object' && !Array.isArray(target[k]) ? new Set(Object.keys(target[k])) : new Set();
      const extraCapZEO = ['settings', 'account', 'session'].includes(k) ? 64 : 256; /* DH1519D16-ZEO04 записные секции шире settings, но не безграничны */
      let extraZBN = 0; const cappedZBN = {};
      for (const fk of Object.keys(val)) { if (!knownKeysZBN.has(fk) && !/^(\d+|\d{4}-\d{2}-\d{2}|\d+:(eu|na|asia|com|ru))$/ /* DH1906D16-ZHE01 */.test(fk)) { extraZBN += 1; if (extraZBN > extraCapZEO) continue; } try { cappedZBN[fk] = val[fk]; } catch (e) { noteSwallowedError(e); warn('getter-skipped:' + shortKey(k) + '.' + shortKey(fk)); } } /* DH0026D17-ZLA03 */
      if (extraZBN > extraCapZEO) warn('field-trimmed:' + k + '.extraKeys');
      val = cappedZBN;
    }
    if (k === 'settings' && val && typeof val === 'object' && !Array.isArray(val) && target.settings && typeof target.settings === 'object') target.settings = Object.assign({}, target.settings, clean(val, 0, new Set()));
    else target[k] = clean(val, 0, new Set());
  }
  // DH1539-JH03: списки из файла сливаются с диагностикой этой загрузки.
  for (const w of srcWarnings) warn(w);
  if (srcQuarantined.length) { if (!Array.isArray(target.unknownFieldsQuarantined)) target.unknownFieldsQuarantined = []; for (const q of srcQuarantined) if (!target.unknownFieldsQuarantined.includes(q)) target.unknownFieldsQuarantined.push(q); }
  // Позиции виджета по мониторам при загрузке капится как в рантайме:
  // 16 новейших по метке визита, остальные вытесняются.
  if (target.widgetPosByDisplay && typeof target.widgetPosByDisplay === 'object' && !Array.isArray(target.widgetPosByDisplay)) {
    const posEntries = Object.entries(target.widgetPosByDisplay);
    if (posEntries.length > 16) {
      const atOf = (e) => (e[1] && typeof e[1] === 'object' && Number.isFinite(e[1].at) ? e[1].at : 0);
      posEntries.sort((a, b) => atOf(b) - atOf(a));
      target.widgetPosByDisplay = Object.fromEntries(posEntries.slice(0, 16));
      warn('field-trimmed:widgetPosByDisplay');
    }
  }
  // Суммарный бюджет store 8 МБ: капы по полям его не гарантируют.
  // Сначала вытесняются самые тяжёлые неизвестные поля, затем тяжёлые
  // подполя известных секций; идентичность и настройки не трогаются.
  const TOTAL_BUDGET = 8 * 1024 * 1024;
  const protectedKeys = new Set(['settings', 'account', 'wgAuth', 'license', 'schemaVersion', 'storeRev', 'unknownFieldsQuarantined', 'storeLoadWarnings']);
  const fieldBytesOf = (k) => { try { return Buffer.byteLength(JSON.stringify(k)) + 1 + Buffer.byteLength(JSON.stringify(target[k]) || 'null'); } catch (e) { noteSwallowedError(e); return Infinity; } };
  let totalBytes = 2;
  const sizes = new Map();
  for (const k of Object.keys(target)) { const b = fieldBytesOf(k); sizes.set(k, b); totalBytes += b + 1; }
  if (totalBytes > TOTAL_BUDGET) {
    const unknownHeavy = Object.keys(target).filter((k) => !protectedKeys.has(k) && !SECTION_CAPS[k]).sort((a, b) => sizes.get(b) - sizes.get(a));
    for (const k of unknownHeavy) {
      if (totalBytes <= TOTAL_BUDGET) break;
      totalBytes -= sizes.get(k) + 1;
      delete target[k];
      if (!Array.isArray(target.unknownFieldsQuarantined)) target.unknownFieldsQuarantined = [];
      const qk = shortKey(k);
      if (!target.unknownFieldsQuarantined.includes(qk)) target.unknownFieldsQuarantined.push(qk);
      warn('field-quarantined:' + qk);
    }
  }
  // DH0054D17-ZLL06: размеры секций и подполей считаются один раз и
  // вычитаются при удалении; сортировка — по готовым числам, без
  // JSON.stringify в компараторе и без пересчёта секции на каждое
  // подполе (была квадратичность на секциях внутри своих капов).
  // Порядок вытеснения прежний: самая тяжёлая секция первой, внутри
  // неё самое тяжёлое подполе; массивы режутся половиной.
  const subBytesZLL = new Map();
  const subSizeZLL = (k, f) => {
    let m = subBytesZLL.get(k);
    if (!m) { m = new Map(); subBytesZLL.set(k, m); }
    // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие символы проверяются намеренно
    if (!m.has(f)) { const fv = target[k][f]; try { m.set(f, Buffer.byteLength(f) + 3 + (typeof fv === 'string' && !/["\\\u0000-\u001f]/.test(fv) ? Buffer.byteLength(fv) + 2 : fv == null || typeof fv === 'number' || typeof fv === 'boolean' ? String(fv).length : Buffer.byteLength(JSON.stringify(fv) || 'null'))); } catch (e) { noteSwallowedError(e); m.set(f, Infinity); } } /* строка без экранируемых — размер без сериализации */
    return m.get(f);
  };
  let guard = 0;
  while (totalBytes > TOTAL_BUDGET && guard++ < 10000) {
    const candidates = Object.keys(target).filter((k) => !protectedKeys.has(k)).sort((a, b) => sizes.get(b) - sizes.get(a));
    if (!candidates.length) break;
    const k = candidates[0];
    const val = target[k];
    if (Array.isArray(val) && val.length) {
      const removed = val.splice(0, Math.max(1, Math.ceil(val.length / 2)));
      let removedBytes = 0;
      for (const el of removed) { try { removedBytes += Buffer.byteLength(JSON.stringify(el) || 'null') + 1; } catch (e) { noteSwallowedError(e); removedBytes = Infinity; break; } }
      sizes.set(k, removedBytes === Infinity ? fieldBytesOf(k) : Math.max(0, sizes.get(k) - removedBytes));
      totalBytes -= removedBytes === Infinity ? 0 : removedBytes;
      if (removedBytes === Infinity) { let t2 = 2; for (const kk of Object.keys(target)) { if (kk === k) sizes.set(kk, fieldBytesOf(kk)); t2 += sizes.get(kk) + 1; } totalBytes = t2; }
      warn('field-trimmed:' + shortKey(k));
    } else if (val && typeof val === 'object' && Object.keys(val).length) {
      const sub = Object.keys(val).sort((a, b) => subSizeZLL(k, b) - subSizeZLL(k, a))[0];
      const b = subSizeZLL(k, sub);
      delete val[sub];
      subBytesZLL.get(k).delete(sub);
      if (b === Infinity) { const before = sizes.get(k); sizes.set(k, fieldBytesOf(k)); totalBytes -= before - sizes.get(k); }
      else { sizes.set(k, sizes.get(k) - b - (Object.keys(val).length ? 1 : 0)); totalBytes -= b + 1; }
      warn('field-trimmed:' + shortKey(k));
    } else {
      totalBytes -= sizes.get(k) + 1;
      delete target[k];
      sizes.delete(k);
      warn('field-quarantined:' + shortKey(k));
    }
  }
  return target;
}
// ---------- п.271: версионирование схемы store (schemaVersion + мигратор) ----------
// Текущая схема — 1. Старый store.json без schemaVersion считается схемой 0.
// Миграции идут строго по порядку 0 -> 1 -> ...; неизвестная будущая версия
// НЕ стирается: приложение работает с ней как есть, а мигратор только
// помечает её текущей после проверки полей (fail-open, данные важнее).
// v0 -> v1: старые галочки settings.widgetStats -> строки конструктора
// виджета settings.widgetRows (один раз; дальше строки — источник правды).
const STORE_SCHEMA_VERSION = 1;
function migrateStore(s) {
  // ПDV1-3-230: guard/bool из синка в любом регистре и нотации
  // ('TRUE', '1', 0), схема строкой '1e2'/'+99' — будущая, не
  // понижается; дефолты добираются и для будущей/дробной схемы и
  // для null; frozen store мигрирует на клоне (return берёт caller).
  // П27FK-WC01 (остаток ПDH0026RH-RH03): loose-bool канон один с
  // wsBool main.js — yes/on тоже истина, no/off тоже ложь: синк/ручная
  // правка не выключает включённые по умолчанию виды виджета и не
  // повторяет одноразовые миграции с guard в форме yes/on.
  const guardOn = (v) => !(v==null||v===false||v===0||v===0n||(typeof v==='string'&&['','false','0','no','n','off','нет','не','выкл','выключено', 'disabled'].includes(v.trim().toLowerCase()))); // П28NT28-NT01 единый канон dedupe228: неизвестный guard = миграция выполнена, явное нет = нет
  // П28NU28-NU01: единый словарь string-bool продукта (KP08), как виды/
  // drag/попап: 'enabled'/'да'/'вкл'/'включено' — истина,
  // 'disabled'/'нет'/'выкл'/'выключено' — ложь; иначе замок/док/
  // сквозной режим терялись, а сессия/танки воскресали вопреки выбору.
  const boolVal = (v, def) => {
    if (v === true || v === 1 || v === 1n) return true;
    if (v === false || v === 0 || v === 0n) return false;
    if (typeof v === 'string') {
      const t = v.trim().toLowerCase();
      if (['true', '1', 'yes', 'y', 'on', 'enabled', 'да', 'вкл', 'включено'].includes(t)) return true;
      if (['false', '0', 'no', 'n', 'off', 'disabled', 'нет', 'не', 'выкл', 'выключено'].includes(t))
        return false;
    }
    return def;
  };
  if (!s || typeof s !== 'object' || Array.isArray(s)) return s;
  let rawSchema;
  try { rawSchema = s.schemaVersion; } catch (e) { noteSwallowedError(e); return s; }
  const schemaNum = typeof rawSchema === 'string' && /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(rawSchema.trim()) ? Number(rawSchema) : rawSchema;
  const future = typeof schemaNum === 'number' && Number.isFinite(schemaNum) && schemaNum > STORE_SCHEMA_VERSION;
  let t = s;
  try {
    // П27FT-WI04 (новый корень): замороженная/запечатанная секция на любой
    // глубине (session/career/settings sealed) раньше молча не
    // санитизировалась, а схема всё равно помечалась выполненной.
    // Любой non-extensible узел — миграция идёт на глубоком клоне plain
    // данных (циклы через memo, __proto__ — собственный ключ), схема
    // помечается только на реально записанном результате.
    const seenScan = new Set();
    const stackScan = [s];
    let nonExtensible = false;
    while (stackScan.length && !nonExtensible) {
      const cur = stackScan.pop();
      if (!cur || typeof cur !== 'object' || seenScan.has(cur)) continue;
      seenScan.add(cur);
      if (!Object.isExtensible(cur)) { nonExtensible = true; break; }
      for (const k of Object.keys(cur)) {
        try { stackScan.push(cur[k]); } catch (e) { noteSwallowedError(e); }
      }
    }
    if (nonExtensible) {
      const memo = new Map();
      const clonePlain = (v) => {
        if (!v || typeof v !== 'object') return v;
        if (memo.has(v)) return memo.get(v);
        const proto = Object.getPrototypeOf(v);
        if (!Array.isArray(v) && proto !== Object.prototype && proto !== null) return v;
        const out = Array.isArray(v) ? [] : {};
        memo.set(v, out);
        for (const k of Object.keys(v)) {
          let val;
          try { val = clonePlain(v[k]); } catch (e) { noteSwallowedError(e); continue; }
          Object.defineProperty(out, k, { value: val, enumerable: true, writable: true, configurable: true });
        }
        return out;
      };
      t = clonePlain(s);
    }
  } catch (e) { noteSwallowedError(e); }
  try {
    // BL34+DV08: settings null/строкой/массивом чинится в объект до пометки схемы.
    // П26DZ-TR03: будущая схема — секции нового формата не трогаем
    // вовсе, только добираем отсутствующие дефолты настроек ниже.
    // ПDH0306D16-UD07 будущая схема: битый тип settings чинится в объект дефолтов ниже, версия не понижается
    if (!t.settings || typeof t.settings !== 'object' || Array.isArray(t.settings)) t.settings = {};
    // AC: типы секций чинятся как веб sanitizeStore, не доживают до потребителей.
    if (!future) for (const k of ['topTanks', 'sessionBattles', 'goals', 'watchlist', 'battleHistory', 'snapshots', 'replayFeed', 'sessionArchive', 'recentNicks', 'preliminaryBattles', 'expectedSamples', 'seasonArchive', 'replayArchive', 'replayQuarantine']) if (t[k] !== undefined && !Array.isArray(t[k])) t[k] = []; // П26DZ-TR03
    if (!future) for (const k of ['tankSnapshots', 'masterySnapshots', 'snapshotsByAccount', 'masteryByTank', 'celebrated', 'dailyGoals', 'replayStreamSources', 'wgFieldWatch', 'careerFloorByAccount', 'crashDumpsSentAt']) /* DH0026D17-ZLA01/ZLA02 карты чинятся в {} */ if (t[k] !== undefined && (!t[k] || typeof t[k] !== 'object' || Array.isArray(t[k]))) t[k] = {}; // П26DZ-TR03
    // DH0514-AV1: ключевые секции-объекты чужих типов — честный null
    // до потребителей (остаток AC8: списки чинились, секции нет).
    if (!future) for (const k of ['account', 'career', 'session', 'license', 'dailyBase', 'tracking', 'achievements', 'wgAuth', 'achMeta', 'achSections', 'lastBattle', 'dailyBase', 'clanStats', 'medalsFull', 'aiCoach', 'encycloInfo', 'averagesMeta', 'lastApiError', 'updateAvailable', 'serverSnapshots', 'customPeriod', 'featureFlagsCache', 'averagesCache']) /* DH0026D17-ZLA02 */ if (t[k] !== undefined && t[k] !== null && (typeof t[k] !== 'object' || Array.isArray(t[k]))) t[k] = null; // П26DZ-TR03
    const from = (typeof schemaNum === 'number' && Number.isFinite(schemaNum)) ? Math.floor(schemaNum) : 0;
    if (!future && from <= 1) { /* DH0746D16-WX07 частично записанная схема 1 без widgetRows достраивается из legacy-галочек; существующие строки не трогаются */
      if (t.settings.widgetStats && typeof t.settings.widgetStats === 'object' && !Array.isArray(t.settings.widgetRows)) {
        const st = t.settings.widgetStats;
        const def = defaultWidgetRows();
        t.settings.widgetRows = def.map((r) => ({ id: r.id, on: ['winrate', 'damage', 'battles', 'survival'].includes(r.id) ? boolVal(st[r.id], r.on) : r.on, sep: r.sep })); // П28NV28-NV14 legacy-галочки только четыре // П28JK-ZU02 разделители дефолтной раскладки целы
      }
    }
    // 2.2.7: remap удалённых фонов одноразовый (guard); будущую схему не трогаем.
    if (!future && !guardOn(t.settings.themeRemapMigrated227)) {
      if (typeof t.settings.theme === 'string' && ['metal_plate', 'rusty_metal', 'green_metal_rust', 'corrugated_iron', 'rusty_corrugated_iron', 'metal_grate_rusty', 'brown_mud_02', 'burned_ground_01', 'dry_ground_rocks', 'rocky_terrain', 'asphalt_01', 'cracked_concrete', 'snow_02', 'sand_01', 'road_damaged', 'dark_rock'].includes(t.settings.theme)) t.settings.theme = 'emblem';
      t.settings.themeRemapMigrated227 = true;
    }
    // Дефолты настроек: отсутствующий ИЛИ null ключ добирается дефолтом
    // свежего store (выбор пользователя не затирается); будущая схема
    // тоже получает дефолты новых настроек без понижения версии.
    const d = { apiKey: '', nickname: '', region: 'eu', aiProvider: 'pollinations', aiKey: '', geminiKey: '', ollama: false, betaChannel: false, tourDone: false, aiEnabled: false, aiModel: '', refreshIntervalMs: 1000, theme: 'emblem', uiTheme: 'premium', accent: 'orange', uiStyle: 'classic', colorScheme: 'dark', colorblind: false, bgFxVariant: 'off', animatedBg: false, notifyAfterBattle: true, notifyUpdate: true, battlePopups: true, popupTemplate: 'always', popupPosition: 'bottom-right', popupDurationSec: 6, popupModel: true, popupAdvice: true, discordEnabled: false, discordClientId: '', language: 'ru', autoDetectGame: true, autoSessionOnGameLaunch: true, speechEnabled: false, speechRate: 1, questsUnlocked: {}, confetti: true, soundTheme: 'off', soundVolume: 100, errorReporting: false, crashDumpConsent: false, analyticsOptIn: false, ageConfirmed: false, diagnosticsEnabled: true, consentAt: null, consentVersion: null, analyticsKey: '', gpuSafeMode: false, autostart: false, closeBehavior: 'exit', replayDir: '', replayWatch: false, sessionAutoResetHour: 6, ocrResultPopup: false, onboardingDone: false, widgetHotkey: 'CommandOrControl+Shift+B', widgetClickThrough: false, searchRegion: null, prevDarkUiTheme: 'premium', uiZoom: null, analyticsId: null, betaChannelChoice: null, autostartPath: null, autostartExplicitOffAt: null, minimizeToTray: false, soundQuietHours: false, soundQuietFrom: 23, soundQuietTo: 8, updateDeferDuringGame: true, updateMeteredConnection: false, obsOverlayEnabled: false, widgetShowSession: true, widgetShowTank: true, widgetAutoShow: true, widgetAutoHide: true, widgetPulse: true, widgetAiAdvice: true, widgetTiltWarning: true, widgetAutoCompact: true, widgetSnapEdges: true, widgetGoalShow: true, widgetSparkline: true, widgetCountUp: true, widgetLocked: false, widgetIcons: false, widgetTiltFree: false, widgetOnboarded: false, widgetAutoPhase: false, widgetDocked: false, widgetCoarsePointer: false, widgetContentProtection: false }; // П27HP-ZD01 дефолты виджета = свежий store, мусор не гасит /* П26EF-UL02/UL03 */ // П26DM-230 SF04 дефолты миграции = свежий store
    const __bgFxAbsentNZ = t.settings.bgFxVariant === undefined; // П28NZ28-NZ05 legacy animatedBg без варианта
    const __soundThemeAbsentZGC = t.settings.soundTheme === undefined || t.settings.soundTheme === null; /* DH1749D16-ZGC03 отсутствие фиксируется до добирания дефолтов пары */
    const __prevDarkAbsentZGC = t.settings.prevDarkUiTheme === undefined || t.settings.prevDarkUiTheme === null;
    const __uiThemeAbsentZGC = t.settings.uiTheme === undefined || t.settings.uiTheme === null;
    for (const k of Object.keys(d)) if (t.settings[k] === undefined || t.settings[k] === null) t.settings[k] = d[k];
    // DH1539-JH02: будущая схема — старая версия только добирает
    // отсутствующие дефолты и не переписывает значения новой
    // (ник/шкалы/топ/сессия/enum) своими правилами при откате.
    if (future) return t;
    t.recentN = [50, 100, 500, 1000].includes(t.recentN) ? t.recentN : 100; /* DH1106D16-ZBN02 канон web RECENT_OPTIONS */
    t.vehiclesColumns = Array.isArray(t.vehiclesColumns) ? (() => { const colsZFN = [...new Set(t.vehiclesColumns.filter((k) => typeof k === 'string' && /^[A-Za-z]+$/.test(k)))]; if (colsZFN.length > 24) { if (!Array.isArray(t.storeLoadWarnings)) t.storeLoadWarnings = []; const msgZFN = 'field-trimmed:vehiclesColumns:' + colsZFN.length + '->24'; if (t.storeLoadWarnings.length < 20 && !t.storeLoadWarnings.includes(msgZFN)) t.storeLoadWarnings.push(msgZFN); } return colsZFN.slice(0, 24); })() : null; /* DH1706D16-ZFN02 усечение по капу названо */ if (t.vehiclesColumns && !t.vehiclesColumns.length) t.vehiclesColumns = null; /* DH1106D16-ZBN06 sweep: колонки-массив не зануляются миграцией, канон web */
    if (t.wgAuth && typeof t.wgAuth === 'object' && !Array.isArray(t.wgAuth) && typeof t.wgAuth.region === 'string') { const __wr = t.wgAuth.region.trim().toLowerCase().replace(/^com$/, 'na'); if (['eu', 'na', 'asia', 'ru'].includes(__wr)) t.wgAuth.region = __wr; } /* DH1106D16-ZBN03 sweep регион wgAuth каноничен, мусор не прячем в eu */
    if (t.account && typeof t.account === 'object' && !Array.isArray(t.account)) { /* DH1106D16-ZBN03 идентичность аккаунта канонична, как web */
      const accIdZBN = t.account.account_id;
      t.account.account_id = Number.isSafeInteger(accIdZBN) && accIdZBN > 0 ? accIdZBN : typeof accIdZBN === 'string' && /^0*[1-9]\d{0,15}$/.test(accIdZBN.trim()) ? Number(accIdZBN.trim()) : null;
      const accRegZBN = typeof t.account.region === 'string' ? t.account.region.trim().toLowerCase().replace(/^com$/, 'na') : '';
      t.account.region = ['eu', 'na', 'asia'].includes(accRegZBN) ? accRegZBN : t.account.region === undefined || (typeof t.account.region === 'string' && !t.account.region.trim()) ? SettingsValidate.validateRegion(t.settings.region) || 'eu' : null; /* DH0054D17-ZLL04 ru/мусор/явный null — честный null региона идемпотентно, идентичность цела, регион не выдумывается при повторной загрузке */
    }
    // DH0514-AV2: диапазоны при загрузке тем же клампом, что
    // save-settings: синк/ручная правка не даёт значений вне шкал UI.
    // DH1024-EO04: строковые числа синка/ручной правки парсятся строго
    // (та же шкала), регистр enum чинится до белого списка — выбор
    // пользователя не сбрасывается молча.
    const numStr = (v) => (typeof v === 'string' && /^[+-]?(\d+(?:[.,]\d*)?|[.,]\d+)$/.test(v.trim()) ? Number(v.trim().replace(',', '.')) : v); // П26DJ-RY11 десятичная запятая ru/uk-синка, без группировки
    for (const k of ['refreshIntervalMs', 'soundVolume', 'speechRate', 'uiZoom', 'sessionAutoResetHour', 'popupDurationSec', 'widgetOpacity', 'widgetStatsOpacity', 'widgetScale', 'widgetTextScale']) if (t.settings[k] !== undefined) t.settings[k] = numStr(t.settings[k]);
    for (const k of ['region', 'searchRegion', 'betaChannelChoice', 'language', 'aiProvider', 'soundTheme', 'widgetSize', 'mode', 'period', 'popupTemplate', 'popupPosition', 'uiTheme', 'prevDarkUiTheme', 'colorScheme', 'accent', 'uiStyle', 'bgFxVariant', 'widgetAccent', 'widgetPalette', 'widgetBg', 'widgetFontFamily', 'widgetFontSize', 'sound', 'closeBehavior', 'theme']) /* DH1526D16-ZEW04/06 sound/closeBehavior/theme тем же каноном */ { // П27HP-ZD04 + П29QE29-QE03 шрифт тем же каноном enum попапа канонизируется в store, селект не врёт; П28LG28-LJ02/LJ03 все enum-белые списки ниже — одна обрезка/регистр до проверки
      const holder = k === 'mode' || k === 'period' ? t : t.settings;
      // DH1404-HX02: значения будущей схемы сохраняются как есть.
      if (!future && typeof holder[k] === 'string') holder[k] = holder[k].trim().toLowerCase();
    }
    const clampNum = (v, lo, hi, def, round) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, round ? Math.round(v) : v)) : def);
    t.settings.soundVolume = clampNum(t.settings.soundVolume, 0, 100, 100, true);
    // CB05-230: битые soundTheme/muted из store чинятся при загрузке, как
    // web sanitize: неизвестная тема — 'off' (селект и кнопка честны),
    // muted — boolean по значению ('false' не заглушает звук).
    if (!future && !['off', 'classic', 'soft', 'arcade'].includes(t.settings.soundTheme)) t.settings.soundTheme = 'off'; // DH1404-HX02: будущая схема — неизвестный enum не стираем
    { /* DH1106D16-ZBN05 пара sound/soundTheme одна правда: тема exe — источник, legacy sound зеркалится, roundtrip в web тему не гасит */
      const themeOfSoundZBN = { off: 'off', standard: 'classic', coin: 'classic', bell: 'soft', laser: 'arcade', click: 'classic' };
      const soundOfThemeZBN = { off: 'off', classic: 'standard', soft: 'bell', arcade: 'laser' };
      if (__soundThemeAbsentZGC && themeOfSoundZBN[t.settings.sound]) t.settings.soundTheme = themeOfSoundZBN[t.settings.sound]; /* DH1749D16-ZGC03 legacy sound без soundTheme зеркалится, сфабрикованный дефолт off его не гасит; явный off по-прежнему побеждает ниже */
      if (t.settings.sound === 'off' || t.settings.soundTheme === 'off') { t.settings.sound = 'off'; t.settings.soundTheme = 'off'; } /* DH1526D16-ZEW04 явное выключение любой формы побеждает зеркало, как web и импорт */
      else if (themeOfSoundZBN[t.settings.sound] !== t.settings.soundTheme) t.settings.sound = soundOfThemeZBN[t.settings.soundTheme] || 'off';
    }
    const s = t;
    s.muted = boolVal(s.muted, false); // П23CK-HK05: muted той же нормализацией по значению ('TRUE'/'1'), что остальные boolean
    t.settings.speechRate = clampNum(t.settings.speechRate, 0.5, 2, 1, false);
    // П27GW-WZ03: масштаб интерфейса в settings (экспорт/импорт), localStorage blitzUiZoom — зеркало раннего применения; null = ещё не выбран, рендерер примет локальный масштаб, а не сбросит его в 100%.
    t.settings.uiZoom = typeof t.settings.uiZoom === 'number' && Number.isFinite(t.settings.uiZoom) ? Math.max(0.5, Math.min(2, Math.round(t.settings.uiZoom * 100) / 100)) : null;
    t.settings.popupDurationSec = clampNum(t.settings.popupDurationSec, 0, 15, 6, true); // DH1114-FL05
    if (t.settings.popupDurationSec > 0 && t.settings.popupDurationSec < 3) t.settings.popupDurationSec = 3; // CL04: эффективный минимум показа
    t.settings.sessionAutoResetHour = clampNum(t.settings.sessionAutoResetHour, 0, 23, 6, true);
    t.settings.soundQuietFrom = clampNum(numStr(t.settings.soundQuietFrom), 0, 23, 23, true); /* П26EF-UL02 */
    t.settings.soundQuietTo = clampNum(numStr(t.settings.soundQuietTo), 0, 23, 8, true);
    for (const k of ['questsByAccount', 'questsUnlocked']) { const v = t.settings[k]; if (!v || typeof v !== 'object' || Array.isArray(v)) t.settings[k] = {}; } // П23BZ-GW05: массив записью по id раздувал store
    // DH0824-BU03: битый mode/period в store чинится при загрузке, как web.
    if (!future && !['regular', 'rated'].includes(t.mode)) t.mode = 'regular'; // DH1404-HX02
    if (!future && !['session', 'today', 'week', 'month', 'days60', 'days90', 'year', 'custom', 'all'].includes(t.period)) t.period = 'all'; // DH1404-HX02
    if (!future) t.settings.region = SettingsValidate.validateRegion(t.settings.region) || 'eu'; // DH1404-HX02; П28LG28-LJ01 legacy com — na тем же validateRegion, что сохранение и web, а не eu
    // П28NZ28-NZ01: BCP47 из синка/импорта (en-US/uk-UA/ua) канонизируется тем же правилом, что normalizeLang, а не падает в ru.
    if (!future) { const __langNZ = typeof t.settings.language === 'string' ? t.settings.language.trim().toLowerCase().split(/[-_]/)[0] : ''; t.settings.language = __langNZ === 'ua' ? 'uk' : ['ru', 'en', 'uk'].includes(__langNZ) ? __langNZ : 'ru'; }
    // CZ06-230: белые списки/типы при загрузке — те же, что save-settings
    // и web sanitize: синк/ручная правка store не даёт битых типов
    // потребителям (.trim() на числе, widgetSize вне списка, интервал
    // вне шкалы). Валидный выбор пользователя не затирается.
    if (!future && !['pollinations', 'deepseek', 'openrouter'].includes(t.settings.aiProvider)) t.settings.aiProvider = 'pollinations'; // DH1404-HX02
    if (!future && !['compact', 'medium', 'wide'].includes(t.settings.widgetSize)) t.settings.widgetSize = 'medium'; // DH1404-HX02
    if (!future && !['always', 'win', 'record', 'streak', 'off'].includes(t.settings.popupTemplate)) t.settings.popupTemplate = 'always'; // П27HP-ZD04 белый список потребителя попапа
    if (!future && !['bottom-right', 'bottom-left', 'top-right', 'top-left', 'widget-display'].includes(t.settings.popupPosition)) t.settings.popupPosition = 'bottom-right'; // П27HP-ZD04
    if (!future && ![1000, 5000, 30000, 60000, 120000, 300000, 0].includes(t.settings.refreshIntervalMs)) t.settings.refreshIntervalMs = 1000; // DH1404-HX02
    // П26DM-230 SF02: чужие типы темы/масштаба/непрозрачности и соседних
    // enum чинятся самой миграцией тем же белым списком, что нормализация
    // main, а не доживают до экспорта и потребителей.
    if (typeof t.settings.theme !== 'string' || !t.settings.theme) t.settings.theme = 'emblem'; // тип, не значение: remap старых фонов одноразовый по guard выше
    if (__uiThemeAbsentZGC && t.settings.colorScheme === 'light') t.settings.uiTheme = 'light'; /* DH1749D16-ZGC03 пара colorScheme/uiTheme: отсутствие темы не фабрикует premium поверх явной светлой схемы */
    if (!['premium', 'military', 'neon', 'light', 'emerald', 'ice'].includes(t.settings.uiTheme)) t.settings.uiTheme = t.settings.colorScheme === 'light' ? 'light' : 'premium';
    if (__prevDarkAbsentZGC || !['premium', 'military', 'neon', 'emerald', 'ice'].includes(t.settings.prevDarkUiTheme)) t.settings.prevDarkUiTheme = t.settings.uiTheme !== 'light' ? t.settings.uiTheme : 'premium'; /* DH1749D16-ZGC03 prevDark без поля следует текущей тёмной теме, явный prevDark цел */
    if (!['dark', 'light', 'system'].includes(t.settings.colorScheme)) t.settings.colorScheme = t.settings.uiTheme === 'light' ? 'light' : 'dark';
    if (t.settings.colorScheme !== 'system') t.settings.colorScheme = t.settings.uiTheme === 'light' ? 'light' : 'dark'; // П28NT28-NT04 пара тема/схема согласована при загрузке, как при импорте (system сохраняется)
    if (!['orange', 'blue', 'green', 'purple', 'red'].includes(t.settings.accent)) t.settings.accent = 'orange';
    if (!['classic', 'rounded', 'strict'].includes(t.settings.uiStyle)) t.settings.uiStyle = 'classic';
    if (!['off', 'sparks', 'fire', 'smoke', 'snow', 'rain', 'aurora'].includes(t.settings.bgFxVariant)) t.settings.bgFxVariant = t.settings.animatedBg === true ? 'fire' : 'off';
    if (!['', 'orange', 'blue', 'green', 'purple', 'red'].includes(t.settings.widgetAccent)) t.settings.widgetAccent = '';
    // П29QE29-QE03: шрифт виджета белым списком при загрузке, legacy
    // Inter = default; ' RUSSO ' канонизирован выше и выбор цел.
    if (t.settings.widgetFontFamily === 'inter') t.settings.widgetFontFamily = 'default';
    if (!['default', 'onest', 'manrope', 'jetbrains', 'russo'].includes(t.settings.widgetFontFamily)) t.settings.widgetFontFamily = 'default';
    if (!['small', 'medium', 'large'].includes(t.settings.widgetFontSize)) t.settings.widgetFontSize = 'medium';
    if (!['', 'premium', 'military', 'neon', 'light', 'emerald', 'ice', 'custom'].includes(t.settings.widgetPalette)) t.settings.widgetPalette = '';
    // П28NT28-NT03: своя палитра без контраста не хранится молча
    // выбранной-неприменяемой: текст/акцент подгоняются к фону до
    // 4,5:1 (смесь к чёрному/белому, как derive coach229), выбор
    // custom сохраняется и реально применяется; битый hex — честный
    // сброс выбора, как normalize.
    {
      const cp = t.settings.widgetCustomPalette;
      const hexOk = (x) => typeof x === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(x.trim()); const hexCanon = (x) => x.trim().toLowerCase().replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/, '#$1$1$2$2$3$3'); // П28OO28DH-OO05 #RGB
      if (cp != null && !(cp && typeof cp === 'object' && !Array.isArray(cp) && hexOk(cp.bg) && hexOk(cp.text) && hexOk(cp.accent))) t.settings.widgetCustomPalette = null;
      else if (cp) {
        const lum = (h) => { const f = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }; const r = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); return 0.2126 * f(r[0]) + 0.7152 * f(r[1]) + 0.0722 * f(r[2]); };
        const bg = hexCanon(cp.bg);
        const fix = (h) => { h = hexCanon(h); const cr = (x) => (Math.max(lum(x), lum(bg)) + 0.05) / (Math.min(lum(x), lum(bg)) + 0.05); if (cr(h) >= 4.5) return h; const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); for (let k = 0.05; k <= 1.001; k += 0.05) for (const tg of [0, 255]) { const m = '#' + c.map((x) => Math.round(x + (tg - x) * Math.min(1, k)).toString(16).padStart(2, '0')).join(''); if (cr(m) >= 4.5) return m; } return lum(bg) > 0.18 ? '#000000' : '#ffffff'; };
        t.settings.widgetCustomPalette = { bg, text: fix(cp.text), accent: fix(cp.accent) };
      }
      if (t.settings.widgetPalette === 'custom' && !t.settings.widgetCustomPalette) t.settings.widgetPalette = '';
    }
    if (t.settings.widgetBg === 'transparent') { t.settings.widgetBg = 'dark'; t.settings.widgetOpacity = 0; } // П28MF28-MF01 legacy transparent при загрузке — dark+0, выбор не теряется молча
    if (!['dark', 'tank'].includes(t.settings.widgetBg)) t.settings.widgetBg = 'dark';
    t.settings.searchRegion = SettingsValidate.validateRegion(t.settings.searchRegion); // П28LG28-LJ02 регион поиска тем же правилом: обрезка/регистр/com→na, мусор и null — null
    if (!['beta', 'stable', null].includes(t.settings.betaChannelChoice)) t.settings.betaChannelChoice = null; // П28LG28-LJ03 обрезка/регистр — в общем enum-цикле выше
    if (!future && !['tray', 'exit', 'ask'].includes(t.settings.closeBehavior)) t.settings.closeBehavior = 'exit'; /* DH1526D16-ZEW06 белый список closeBehavior в самой миграции, не только main */
    // П28LG28-LJ05: identity только канонический положительный ID
    // (число или цифровая строка синка); мусор — честный null, а не
    // идентификатор, блокирующий склейку с хорошей копией.
    if ('accountId' in t.settings) { const __aid = t.settings.accountId; t.settings.accountId = Number.isSafeInteger(__aid) && __aid > 0 ? __aid : typeof __aid === 'string' && /^0*[1-9]\d{0,15}$/.test(__aid.trim()) ? Number(__aid.trim()) : null; }
    // П28OO28DH-OO07: служебные поля — только каноничные формы (UUID
    // аналитики, ISO-дата и версия согласия), мусор не факт согласия.
    if (typeof t.settings.analyticsId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t.settings.analyticsId.trim())) t.settings.analyticsId = null; else t.settings.analyticsId = t.settings.analyticsId.trim().toLowerCase();
    { const ca = typeof t.settings.consentAt === 'string' ? Date.parse(t.settings.consentAt) : NaN; t.settings.consentAt = Number.isFinite(ca) && ca > 946684800000 && ca <= Date.now() + 86400000 ? new Date(ca).toISOString() : null; }
    if (typeof t.settings.consentVersion !== 'string' || !/^\d+(\.\d+){0,2}$/.test(t.settings.consentVersion.trim())) t.settings.consentVersion = null; else t.settings.consentVersion = t.settings.consentVersion.trim();
    if (typeof t.settings.autostartPath !== 'string' || !t.settings.autostartPath) t.settings.autostartPath = null;
    t.settings.widgetOpacity = clampNum(t.settings.widgetOpacity, 0, 1, 0.92, false);
    t.settings.widgetStatsOpacity = clampNum(t.settings.widgetStatsOpacity, 0, 1, 1, false);
    if (t.settings.widgetOpacity === 0 && t.settings.widgetStatsOpacity === 0) t.settings.widgetStatsOpacity = 1;
    t.settings.widgetScale = clampNum(t.settings.widgetScale, 0.9, 2, 1, false);
    t.settings.widgetTextScale = clampNum(t.settings.widgetTextScale, 0.5, 2, 1, false);
    for (const k of ['apiKey', 'nickname', 'aiModel', 'discordClientId', 'widgetDisplay', 'replayDir']) if (typeof t.settings[k] !== 'string') t.settings[k] = ''; // П28LG28-LJ06 replayDir чужого типа — пустая строка, как соседние текстовые поля
    for (const k of ['aiKey', 'geminiKey', 'analyticsKey']) if (typeof t.settings[k] !== 'string' || t.settings[k].length > 4096) t.settings[k] = '';
    // П23BH-FE06: apiKey/ник из синка/ручной правки капится при загрузке,
    // как ключи ИИ выше и как путь сохранения (ник <=64, ключ <=4096).
    if (typeof t.settings.apiKey === 'string' && t.settings.apiKey.length > 4096) t.settings.apiKey = '';
    // П28OO28DH-OO06: ключ из синка/ручной правки (пробелы/кавычки/группы/
    // раскладка) канонизируется при загрузке тем же fixApiKey, что
    // сохранение; не чинящийся ключ не выдумываем и не затираем.
    if (typeof t.settings.apiKey === 'string' && t.settings.apiKey) { const fk = KeyLayout.fixApiKey(t.settings.apiKey); if (!fk.rejected && fk.value) t.settings.apiKey = fk.value; }
    // DH0054D17-ZLL10 (остаток OO06/HH06): bidi/невидимки и пробелы по
    // краям не переживают загрузку ни в одном ключевом поле; сам ключ
    // не затирается и не выдумывается — вырезаются только запрещённые
    // символы тем же классом, что ник/короткий текст.
    for (const k of ['apiKey', 'aiKey', 'geminiKey', 'analyticsKey']) if (typeof t.settings[k] === 'string' && t.settings[k]) t.settings[k] = t.settings[k].replace(/[\p{Cc}\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/gu, '').trim();
    // П30VJ02: ключ из одних пробелов — не сохранённый ключ: пустая
    // строка при загрузке, как requireApiKey (trim), а не hasApiKey=true.
    for (const k of ['apiKey', 'aiKey', 'geminiKey', 'analyticsKey']) if (typeof t.settings[k] === 'string' && !t.settings[k].trim()) t.settings[k] = '';
    // П23CK-HK04: капы по кодовым точкам — суррогатная пара не режется.
    // HH06-230: ник/короткий текст при загрузке — та же валидация, что сохранение/импорт: пробел/bidi не переживают перезапуск; валидный выбор цел, пустое — пустое.
    t.settings.nickname = SettingsValidate.validateNickname(t.settings.nickname) || '';
    t.settings.aiModel = SettingsValidate.validateShortText(t.settings.aiModel, 128) || '';
    t.settings.discordClientId = /^[1-9]\d{16,19}$/.test(String(t.settings.discordClientId || '').trim()) ? String(t.settings.discordClientId).trim() : ''; // П28KR28-KW05 мусорный ID из store не воскресает заданным
    if (typeof t.settings.widgetDisplay === 'string' && t.settings.widgetDisplay) t.settings.widgetDisplay = SettingsValidate.validateShortText(t.settings.widgetDisplay, 64) || '';
    // П28JD-ZN05: точка сетки вне целого 0–8 при загрузке — null, как getState, а не сырой мусор в экспорт.
    if (t.settings.widgetGridCell !== undefined && !(Number.isInteger(t.settings.widgetGridCell) && t.settings.widgetGridCell >= 0 && t.settings.widgetGridCell <= 8)) t.settings.widgetGridCell = null;
    // DH1024-EO03 (остаток класса DG): ВСЕ boolean-настройки схемы
    // нормализуются тем же boolVal — 'false' из синка не включает
    // autoDetectGame/animatedBg/colorblind и остальные.
    for (const k of ['ollama', 'betaChannel', 'aiEnabled', 'ageConfirmed', 'confetti', 'errorReporting', 'discordEnabled', 'speechEnabled', 'autoDetectGame', 'autoSessionOnGameLaunch', 'animatedBg', 'colorblind', 'notifyAfterBattle', 'notifyUpdate', 'battlePopups', 'popupModel', 'popupAdvice', 'tourDone', 'crashDumpConsent', 'analyticsOptIn', 'diagnosticsEnabled', 'gpuSafeMode', 'autostart', 'replayWatch', 'ocrResultPopup', 'onboardingDone', 'onboardingStarted', 'widgetClickThrough', 'minimizeToTray', 'updateDeferDuringGame', 'updateMeteredConnection', 'obsOverlayEnabled', 'widgetShowSession', 'widgetShowTank', 'widgetLocked', 'widgetIcons', 'widgetTiltFree', 'widgetOnboarded', 'widgetAutoPhase', 'widgetDocked', 'widgetCoarsePointer', 'widgetAutoShow', 'widgetAutoHide', 'widgetPulse', 'widgetAiAdvice', 'widgetTiltWarning', 'widgetAutoCompact', 'widgetSnapEdges', 'widgetGoalShow', 'widgetSparkline', 'widgetCountUp', 'widgetContentProtection', 'soundQuietHours']) { /* П26EF-UL02 */
      const v = t.settings[k];
      if (v === undefined || v === null) { if (k === 'confetti') t.settings[k] = true; }
      else if (typeof v !== 'boolean') t.settings[k] = boolVal(v, d[k] === true);
    }
    // П28NZ28-NZ05: пара animatedBg/bgFxVariant согласована самой миграцией (вариант — источник, как при старте exe); legacy animatedBg без варианта переезжает на fire, экспорт противоречие не уносит.
    if (__bgFxAbsentNZ && t.settings.animatedBg === true) t.settings.bgFxVariant = 'fire';
    t.settings.animatedBg = t.settings.bgFxVariant !== 'off';
    // П29TK29-TK05: пара battlePopups/popupTemplate согласована при загрузке тем же правилом B5, что импорт/save (шаблон — источник).
    if (t.settings.popupTemplate === 'off') t.settings.battlePopups = false;
    else if (t.settings.battlePopups === false) t.settings.popupTemplate = 'off';
    // П23BU-GL05: числовая санитизация при загрузке, паритет с web (сессия/карьера/топ/цели/знаки/celebrated, капы секций).
    /* П24BI-MZ01: неизвестная база не фабрикуется в 0 */ const __cnt = (v, max) => { const n = typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v; return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= max ? n : null; /* П28KF28 KN04 сверх капа — неизвестно, не кламп */ }; /* П26EG-UN08 строковые счётчики тем же строгим правилом */ const __jlen = (v) => { try { const x = JSON.stringify(v); return x ? x.length : 0; } catch (e) { noteSwallowedError(e); return Infinity; } };
    const __cleanNums = (o, depth) => { if (!o || typeof o !== 'object' || (depth || 0) > 6) return o; for (const k of Object.keys(o)) { const x = o[k]; if (k === 'ratedLeague' && x != null) o[k] = typeof x === 'string' ? ({bronze:'Bronze',silver:'Silver',gold:'Gold',platinum:'Platinum',diamond:'Diamond','бронза':'Бронза','серебро':'Серебро','золото':'Золото','платина':'Платина','бриллиантовая':'Бриллиантовая','алмаз':'Алмаз'})[x.trim().toLowerCase()] || null : null; /* DH2146D16-ZJG04 регистр/legacy Алмаз */ /* П29RG29-RG05 лига только белый список, паритет web */ else if (typeof x === 'number') { const __capRG = { totalBattles: 30000000, avgDamage: 50000, ratedAvgDamage: 50000, ratedAvgDamageSeason: 50000 /* П29TQ29-TQ02 средний одного боя */, avgXp: 10000, fragsPerBattle: 7, avgSpotted: 7, ratedMmRating: 20000 }[k]; if (!Number.isFinite(x) || (__capRG != null && x > __capRG)) o[k] = null; /* П29RG29-RG05 капы карьеры, паритет web */ else if (/winrate|percent|accuracy|survival/i.test(k)) o[k] = x >= 0 && x <= 100 ? x : null; else if (x < 0 && !/delta|diff|change/i.test(k)) o[k] = null; else if (Math.abs(x) > 1e15) o[k] = null; /* П28KF28 KN04 невозможное — null */ } else if (x && typeof x === 'object') __cleanNums(x, (depth || 0) + 1); } return o; }; const __warnMig = (msg) => { if (!Array.isArray(t.storeLoadWarnings)) t.storeLoadWarnings = []; if (t.storeLoadWarnings.length < 20 && !t.storeLoadWarnings.includes(msg)) t.storeLoadWarnings.push(msg); };
    const __trimMapMig = (fv, budget) => { const entries = fv && typeof fv === 'object' && !Array.isArray(fv) ? Object.entries(fv) : null; if (!entries || entries.length <= 1 || !entries.every(([, ev]) => __jlen(ev) <= 16384)) return null; const curAcc = t.account && typeof t.account === 'object' ? t.account : null; const curKey = curAcc && curAcc.account_id != null ? String(curAcc.account_id).trim().replace(/^\+/, '').replace(/^0+(?=\d)/, '') + ':' + String(curAcc.region || 'eu').trim().toLowerCase().replace(/^com$/, 'na') : null; const ordered = entries.slice().reverse(); if (curKey) { const ci = ordered.findIndex(([ek]) => ek.trim().replace(/^\+/, '').replace(/^0+(?=\d)/, '').replace(/:com$/i, ':na') === curKey); if (ci > 0) ordered.unshift(ordered.splice(ci, 1)[0]); } /* DH1354D16-ZDQ06 */ const kept = {}; let keptBytes = 2; let keptCount = 0; let droppedCount = 0; for (const [ek, ev] of ordered) { if (ek === '__proto__' || ek === 'constructor' || ek === 'prototype') { droppedCount += 1; continue; } const eb = __jlen(ek) + 1 + __jlen(ev) + 1; if (keptBytes + eb > budget) { droppedCount += 1; continue; } kept[ek] = ev; keptBytes += eb; keptCount += 1; } if (!keptCount) return null; Object.defineProperty(kept, '__droppedCountMig', { value: droppedCount, enumerable: false }); return kept; };
    const __stripBig = (o, secName) => { if (o && typeof o === 'object' && !Array.isArray(o)) for (const f of Object.keys(o)) if (__jlen(o[f]) > 65536) { const trimmed = __trimMapMig(o[f], 524288); if (trimmed) { const droppedMig = trimmed.__droppedCountMig || 0; delete trimmed.__droppedCountMig; o[f] = trimmed; if (droppedMig) __warnMig('field-trimmed:' + (secName || 'store') + '.' + f); } else { delete o[f]; __warnMig('field-quarantined:' + (secName || 'store') + '.' + f); } } return o; };
    const __trimSectionMig = (o, cap) => { if (!o || typeof o !== 'object' || Array.isArray(o)) return o; const keep = new Set(['nickname', 'apiKey', 'region', 'language', 'account_id', 'accountId', 'key', 'keyEnc', 'keyId', 'theme', 'battles', 'regularBattles', 'ratedBattles', 'wins', 'damageDealt', 'totalBattles']); const sizes = new Map(); let total = 2; let count = 0; for (const f of Object.keys(o)) { let sz = __jlen(o[f]); if (sz > 65536) { const trimmed = __trimMapMig(o[f], Math.max(0, cap - 4096)); if (trimmed) { delete trimmed.__droppedCountMig; o[f] = trimmed; sz = __jlen(o[f]); } } const entry = __jlen(f) + 1 + sz; sizes.set(f, entry); total += entry + (count ? 1 : 0); count += 1; } if (total <= cap) return o; const heavy = Object.keys(o).filter((f) => !keep.has(f)).sort((a, b) => sizes.get(b) - sizes.get(a)); for (const f of heavy) { if (total <= cap) break; total -= sizes.get(f) + (count > 1 ? 1 : 0); count -= 1; delete o[f]; } return total <= cap ? o : null; }; /* размер каждого поля сериализуется один раз, удаление вычитает готовый размер, а не пересчитывает секцию */ const __nowPI = Date.now(); const __tsMsPI = (v) => { const n = typeof v === 'number' ? (v > 0 && v < 1e11 ? v * 1000 : v) : typeof v === 'string' && /^\d+(\.\d+)?$/.test(v.trim()) ? (Number(v.trim()) > 0 && Number(v.trim()) < 1e11 ? Number(v.trim()) * 1000 : Number(v.trim())) : typeof v === 'string' ? Date.parse(v) : NaN; return Number.isFinite(n) && n > 946684800000 && n <= __nowPI + 86400000 ? n : null; }; // П29PI29 будущие/мусорные persisted-метки и даты строк — не факт (PI01/PI03/PI04/PI05/PI08)
    __stripBig(t.settings, 'settings'); __stripBig(t.account, 'account'); if (t.session && typeof t.session === 'object') { __stripBig(t.session, 'session'); const b = __cnt(t.session.battles, 100000) || 0; const bb = __cnt(t.session.baseBattles, 1000000); const sm = typeof t.session.startedAt === 'string' ? Date.parse(t.session.startedAt) : NaN; t.session.battles = b; const __sw = __cnt(t.session.wins, 100000); t.session.wins = __sw == null ? (t.session.wins === undefined && b === 0 ? 0 : null) : __sw <= b ? __sw : null; /* П29PI29-PI02 неизвестно (null/мусор) не фабрикуется в 0 при повторной загрузке */ const __sd = __cnt(t.session.damage, 2000000000); t.session.damage = __sd == null ? (t.session.damage === undefined && b === 0 ? 0 : null) : __sd <= Math.max(b * 20000, b > 0 ? 50000 : 0) ? __sd : null; /* П29RH29-RH02 кап урона сессии как везде */ /* П29PI29-PI02 */ /* П28KF28 KN04 */ t.session.baseBattles = bb; t.session.baseWins = bb == null || __cnt(t.session.baseWins, 1000000) == null || __cnt(t.session.baseWins, 1000000) > bb ? null : __cnt(t.session.baseWins, 1000000); t.session.baseDamage = bb == null || __cnt(t.session.baseDamage, 20000000000) == null || __cnt(t.session.baseDamage, 20000000000) > bb * 20000 ? null : __cnt(t.session.baseDamage, 20000000000); t.session.baseLosses = bb == null || __cnt(t.session.baseLosses, 1000000) == null || __cnt(t.session.baseLosses, 1000000) > bb ? null : __cnt(t.session.baseLosses, 1000000); t.session.startedAt = Number.isFinite(sm) && sm > 946684800000 && sm <= Date.now() + 86400000 && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})$/.test(String(t.session.startedAt).trim()) && (() => { const q = String(t.session.startedAt).trim().slice(0, 10).split('-'); const x = new Date(Date.UTC(2000, +q[1] - 1, +q[2])); x.setUTCFullYear(+q[0]); return x.getUTCFullYear() === +q[0] && x.getUTCMonth() === +q[1] - 1 && x.getUTCDate() === +q[2]; })() ? new Date(sm).toISOString() : null; /* DH2334D16-ZKN06 мусорный startedAt — честный null, не сфабрикованное сейчас */
      // ПDH0409D16-UV13: невозможные счётчики и мусорная идентичность
      // сессии после перезапуска — честный null, не факт: исходы не
      // превышают бои суммой, базы — физические капы на бой, владелец
      // и регион — только канон продукта.
      const __sesUV13 = t.session;
      for (const k of ['losses', 'draws']) { const v = __cnt(__sesUV13[k], 100000); __sesUV13[k] = v == null || v > b ? null : v; }
      if (__sesUV13.wins != null && __sesUV13.losses != null && __sesUV13.wins + __sesUV13.losses > b) __sesUV13.losses = null;
      if (__sesUV13.wins != null && __sesUV13.losses != null && __sesUV13.draws != null && __sesUV13.wins + __sesUV13.losses + __sesUV13.draws > b) __sesUV13.draws = null;
      if (__sesUV13.baseWins != null && __sesUV13.baseLosses != null && bb != null && __sesUV13.baseWins + __sesUV13.baseLosses > bb) __sesUV13.baseLosses = null;
      /* DH1829D16-ZGP06: базовые исходы/время/захват теми же капами,
         что импорт сессии (900 с и 100 захвата на бой базы). */
      { const v = __cnt(__sesUV13.baseDraws, 1000000); __sesUV13.baseDraws = v == null || bb == null || v > bb ? null : v; }
      if (__sesUV13.baseWins != null && __sesUV13.baseLosses != null && __sesUV13.baseDraws != null && bb != null && __sesUV13.baseWins + __sesUV13.baseLosses + __sesUV13.baseDraws > bb) __sesUV13.baseDraws = null;
      for (const [k, per] of [['baseFrags', 14], ['baseSpotted', 14], ['baseXp', 10000], ['baseHits', 5000], ['baseShots', 5000], ['baseBattleTime', 900], ['baseDroppedCapture', 100]]) { const v = __cnt(__sesUV13[k], 20000000000); __sesUV13[k] = v == null || bb == null || v > per * bb ? null : v; }
      const __survUV13 = __cnt(__sesUV13.baseSurvived, 1000000); __sesUV13.baseSurvived = __survUV13 == null || bb == null || __survUV13 > bb ? null : __survUV13;
      if (__sesUV13.baseHits != null && __sesUV13.baseShots != null && __sesUV13.baseHits > __sesUV13.baseShots) __sesUV13.baseHits = null;
      for (const [k, per] of [['frags', 14], ['xp', 10000], ['spotted', 14]]) if (__sesUV13[k] != null) { const v = __cnt(__sesUV13[k], 2000000000); __sesUV13[k] = v == null || v > per * b ? null : v; }
      /* DH1829D16-ZGP07: вторичные счётчики текущей сессии теми же
         физическими капами на бой, что база/импорт. */
      { const v = __cnt(__sesUV13.survived, 100000); __sesUV13.survived = v == null || v > b ? null : v; }
      for (const [k, per] of [['shots', 1000], ['hits', 1000], ['battleTime', 900], ['droppedCapture', 100]]) { const v = __cnt(__sesUV13[k], 2000000000); __sesUV13[k] = v == null || v > per * b ? null : v; }
      if (__sesUV13.hits != null && __sesUV13.shots != null && __sesUV13.hits > __sesUV13.shots) __sesUV13.hits = null;
      if (__sesUV13.accuracy != null && !(typeof __sesUV13.accuracy === 'number' && Number.isFinite(__sesUV13.accuracy) && __sesUV13.accuracy >= 0 && __sesUV13.accuracy <= 100)) __sesUV13.accuracy = null;
      /* DH1829D16-ZGP05: владелец сессии из четырёх форм, регион из
         трёх, как импорт; конфликт — null, не первая форма. */
      const __idCanonUV13 = (v) => typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : typeof v === 'string' && /^\+?\d+(\.(?:0|00|0{4,}))?$/.test(v.trim()) && Number.isSafeInteger(Number(v.trim())) && Number(v.trim()) > 0 ? Number(v.trim()) : null;
      const __accRawsUV13 = ['accountId', 'account_id', 'ownerAccountId', 'owner_account_id'].map((k) => __sesUV13[k]).filter((x) => x != null && !(typeof x === 'string' && !x.trim()));
      const __accKeysUV13 = new Set(__accRawsUV13.map(__idCanonUV13).filter((x) => x != null));
      const __accCanonUV13 = __accKeysUV13.size === 1 && __accRawsUV13.every((x) => __idCanonUV13(x) != null) ? [...__accKeysUV13][0] : null;
      if (__accRawsUV13.length) {
        __sesUV13.accountId = __accCanonUV13;
        for (const k of ['account_id', 'ownerAccountId', 'owner_account_id']) if (__sesUV13[k] !== undefined) __sesUV13[k] = __accCanonUV13;
      }
      const __regOfUV13 = (v) => { const r = typeof v === 'string' ? v.trim().toLowerCase() : ''; return r === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'].includes(r) ? r : null; }; /* DH1906D16-ZHE01 */
      const __regRawsUV13 = ['region', 'ownerRegion', 'owner_region'].map((k) => __sesUV13[k]).filter((x) => x != null && !(typeof x === 'string' && !x.trim()));
      const __regKeysUV13 = new Set(__regRawsUV13.map(__regOfUV13).filter(Boolean));
      const __regCanonUV13 = __regKeysUV13.size === 1 && __regRawsUV13.every((x) => __regOfUV13(x)) ? [...__regKeysUV13][0] : null;
      if (__regRawsUV13.length) {
        __sesUV13.region = __regCanonUV13;
        for (const k of ['ownerRegion', 'owner_region']) if (__sesUV13[k] !== undefined) __sesUV13[k] = __regCanonUV13;
      }
    }
    if (t.career && typeof t.career === 'object') { if (__jlen(t.career) > 1048576) t.career = __trimSectionMig(t.career, 1048576); if (t.career) { __cleanNums(t.career); for (const f of ['battles','regularBattles','ratedBattles','tournamentBattles','wins','losses','damageDealt']) if (t.career[f] != null) t.career[f] = __cnt(t.career[f], 20000000000); const cb = t.career.regularBattles != null ? t.career.regularBattles : t.career.battles != null ? t.career.battles : t.career.totalBattles; if (typeof cb === 'number' && typeof t.career.wins === 'number' && t.career.wins > cb) t.career.wins = null; /* П28KF28 KN04 */ if (typeof t.career.totalBattles === 'number' && typeof t.career.wins === 'number' && t.career.wins > t.career.totalBattles) t.career.wins = null; /* DH2229D16-ZJT06 wins>totalBattles чинится один раз, экспорт карьеру не теряет */ if (typeof t.career.totalBattles === 'number' && typeof t.career.losses === 'number' && t.career.losses > t.career.totalBattles) t.career.losses = null; /* DH2229D16-ZJT06 */ } } /* П26EG-UN08 */ if (Array.isArray(t.topTanks)) t.topTanks = t.topTanks.filter((r) => r && typeof r === 'object' && !Array.isArray(r) && __jlen(r) <= 16384).map((r) => { const row = __cleanNums(Object.assign({}, r)); row.battles = __cnt(row.battles, 1000000); row.wins = __cnt(row.wins, 1000000); if (typeof row.battles === 'number' && typeof row.wins === 'number' && row.wins > row.battles) row.wins = null; /* П28KF28 KN04 */ /* П26EG-UN08 */ if (!(Number.isInteger(row.mastery) && row.mastery >= 1 && row.mastery <= 4)) row.mastery = null; if (row.tank_id != null && !(Number.isSafeInteger(Number(row.tank_id)) && Number(row.tank_id) > 0 && /^\d+$/.test(String(row.tank_id).trim()))) delete row.tank_id; if (!['ussr','germany','usa','france','uk','china','japan','czech','sweden','poland','italy','european','other'].includes(row.nation)) delete row.nation; if (!['heavyTank','mediumTank','AT-SPG','lightTank','SPG'].includes(row.type)) delete row.type; return row; }); if (Array.isArray(t.topTanks)) { if (t.topTanks.length > 1000) __warnMig('field-trimmed:topTanks:' + t.topTanks.length + '->1000'); t.topTanks = t.topTanks.slice(0, 1000); } /* DH1829D16-ZGP08 отсутствие topTanks не роняет миграцию до дедупа sessionBattles */ /* DH1706D16-ZFN02 */
    if (Array.isArray(t.sessionBattles)) {
      // ПDH0409D16-UV14: бой с будущей/битой датой не вытесняет
      // настоящие из капа 100 при восстановлении: будущие записи
      // отбрасываются, битое время сортируется первым (кап режет его
      // раньше настоящих), дедуп recordId — по числовому канону.
      const __sbAtUV14 = (r) => (r.at != null ? __tsMsPI(r.at) : null);
      const __sb = t.sessionBattles
        .filter((r) => r && typeof r === 'object' && !Array.isArray(r) && __jlen(r) <= 16384)
        .map((r) => { const row = __cleanNums(Object.assign({}, r)); if ('win' in row) row.win = row.win == null ? null : row.win === true || row.win === 1 || row.win === 'true' ? true : row.win === false || row.win === 0 || row.win === 'false' ? false : null; return row; })
        .filter((r) => { const ms = __sbAtUV14(r); return r.at == null || ms != null || !(typeof r.at === 'string' && Number.isFinite(Date.parse(r.at)) && Date.parse(r.at) > __nowPI + 86400000); });
      __sb.sort((a, b) => (__sbAtUV14(a) ?? -Infinity) - (__sbAtUV14(b) ?? -Infinity));
      const __seenSb = new Set();
      /* DH1829D16-ZGP08: идентичность боя — все формы arena/record/id
         одним числовым каноном; конфликтная запись связывает формы. */
      const __recKeysUV14 = (r) => ['arenaId', 'arena_id', 'recordId', 'id'].map((k) => r[k]).filter((v) => v != null && !(typeof v === 'string' && !v.trim())).map((v) => { const t2 = String(v).trim(); return /^\+?\d+(\.0*)?$/.test(t2) && !/^[+]?0*[1-9]\d*\.000$/.test(t2) ? 'n:' + t2.replace(/^\+/, '').replace(/\.0*$/, '').replace(/^0+(?=\d)/, '') : 's:' + t2; });
      const __sbDedupZFN = __sb.reverse().filter((r) => { const ks = __recKeysUV14(r); if (!ks.length) return true; if (ks.some((k) => __seenSb.has(k))) return false; for (const k of ks) __seenSb.add(k); return true; }).reverse(); if (__sbDedupZFN.length > 100) __warnMig('field-trimmed:sessionBattles:' + __sbDedupZFN.length + '->100'); t.sessionBattles = __sbDedupZFN.slice(-100); /* DH1706D16-ZFN02 кап после дедупа назван числами */
    } // П24BI-MZ02 + П25BN-NS01 + П25DC-RI01: сортировка по at и дедуп recordId до капа, перестановка множество не меняет
    const __seenGoalsZLL = new Set(); if (Array.isArray(t.goals)) t.goals = t.goals.map((g) => { if (!g || typeof g !== 'object' || typeof g.id !== 'string' || g.id.trim().length > 64 || !/^[A-Za-z0-9._-]+$/.test(g.id.trim()) /* П25CV-QQ12 */) return null; const metric = ['avgDamage', 'winrate', 'survival', 'accuracy', 'battles'].includes(g.metric) ? g.metric : g.metric == null ? 'avgDamage' : null; const cap = metric === 'battles' ? 1000000 : metric === 'avgDamage' ? 20000 : 100; if (!metric || typeof g.target !== 'number' || !isFinite(g.target) || g.target <= 0 || g.target > cap || (metric === 'battles' && !Number.isInteger(g.target))) return null;
      // П24BA-MB01 (остаток IG01): комментарий отдельной строкой — на одной строке с return он проглатывал возврат и хвост map, модуль не парсился.
      return { id: g.id.trim(), /* П25CV-QQ12 */ title: typeof g.title === 'string' ? (SettingsValidate.validateShortText(g.title.replace(/[\p{Cc}\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/gu, ''), 120) || '') : '', /* П29PI29-PI06 bidi/управляющие в названии цели вырезаются, как соседний короткий текст */ metric, target: g.target }; /* П25CU-QN11 кап по кодовым точкам */ }).filter(Boolean).filter((g) => { if (__seenGoalsZLL.has(g.id)) return false; __seenGoalsZLL.add(g.id); return true; }); /* DH0054D17-ZLL07 дедуп Set, не findIndex в filter */ if (Array.isArray(t.goals) && t.goals.length > 50) __warnMig('field-trimmed:goals:' + t.goals.length + '->50'); if (Array.isArray(t.goals)) t.goals = t.goals.slice(0, 50); /* DH1924D16-ZHJ01 отсутствующая секция goals не обрывает миграцию и хвост санитизации */ /* DH1706D16-ZFN02 */ // П25BN-NS01: дубли целей по id — одна
    if (t.masteryByTank && typeof t.masteryByTank === 'object' && !Array.isArray(t.masteryByTank)) { const __mo = {}; const __mkZFN = Object.keys(t.masteryByTank); if (__mkZFN.length > 5000) __warnMig('field-trimmed:masteryByTank:' + __mkZFN.length + '->5000'); for (const k of __mkZFN.slice(0, 5000)) { /* DH1706D16-ZFN02 */ const __id = typeof k === 'string' && /^\d+$/.test(k.trim()) ? Number(k.trim()) : NaN; if (!Number.isSafeInteger(__id) || __id <= 0) continue; const v = t.masteryByTank[k]; const __raw = v && typeof v === 'object' && !Array.isArray(v) ? v.m : v; const __m = typeof __raw === 'string' && /^\+?\d+(?:[.,]0+)?$/.test(__raw.trim()) ? Number(__raw.trim().replace(',', '.')) : __raw; /* DH2209D16-ZJN02 */ if (!(Number.isInteger(__m) && __m >= 0 && __m <= 4)) continue; /* П28KF28 KN05 мусор не 0, строка/число знака целы */ const __e = { m: __m, at: v && typeof v === 'object' && typeof v.at === 'string' && __tsMsPI(v.at) != null ? v.at.slice(0, 40) : null }; /* П29PI29-PI05 будущая дата знака — не факт */ if (v && typeof v === 'object' && typeof v.source === 'string' && v.source) __e.source = v.source.slice(0, 64); const __prev = __mo[__id]; if (!__prev || __m > __prev.m) __mo[__id] = __e; } t.masteryByTank = __mo; } if (t.celebrated && typeof t.celebrated === 'object') { const __co = {}; const __ce = Object.entries(t.celebrated).filter(([k, v]) => k !== '__proto__' && k !== 'constructor' && k !== 'prototype' && k.length < 120 && typeof v === 'string' && v.length <= 64 && __tsMsPI(v) != null) /* П29PI29-PI05 будущая/мусорная дата celebrated не держит ключ навсегда */.sort((a, b) => (Date.parse(a[1]) || 0) - (Date.parse(b[1]) || 0)); if (__ce.length > 300) __warnMig('field-trimmed:celebrated:' + __ce.length + '->300'); for (const [k, v] of __ce.slice(-300)) __co[k] = v; /* DH1706D16-ZFN02 */ t.celebrated = __co; } // П25CU-QN09 служебные ключи не подменяют прототип // П23CK-HK08 + П25BN-NS01: комментарий не проглатывает очистку dailyGoals
    // П28MN28-MN04: миграция тоже капит запись и число снимков/истории, как топ/сессия выше.
    const __capArr = (arr, capN, capB, capNameZFN) => { const validZFN = arr.filter((r) => r && typeof r === 'object' && !Array.isArray(r) && __jlen(r) <= 16384); const rows = validZFN.slice(-capN); let total = 2; const kept = []; for (let i = rows.length - 1; i >= 0; i--) { const sz = __jlen(rows[i]) + 1; if (total + sz > capB) continue; total += sz; kept.push(rows[i]); } const outZFN = kept.reverse(); if (capNameZFN && validZFN.length > outZFN.length) __warnMig('field-trimmed:' + capNameZFN + ':' + validZFN.length + '->' + outZFN.length); return outZFN; }; /* DH1706D16-ZFN02 кап числа/байт назван с числами, битые строки не в счёт */
    if (Array.isArray(t.snapshots)) t.snapshots = __capArr(t.snapshots, 400, 1048576, 'snapshots').map((r) => { const rowPI = __cleanNums(Object.assign({}, r)); for (const kPI of ['at', 'date']) if (rowPI[kPI] != null && __tsMsPI(rowPI[kPI]) == null) rowPI[kPI] = null; if (typeof rowPI.wins === 'number' && typeof rowPI.battles === 'number' && rowPI.wins > rowPI.battles) rowPI.wins = null; return rowPI; }); // П29PI29-PI04 строки снимков: числа чистятся, будущая дата — null, как топ/сессия
    if (Array.isArray(t.battleHistory)) t.battleHistory = __capArr(t.battleHistory, 2000, 2097152, 'battleHistory').map((r) => { const rowPI = __cleanNums(Object.assign({}, r)); for (const kPI of ['at', 'date']) if (rowPI[kPI] != null && __tsMsPI(rowPI[kPI]) == null) rowPI[kPI] = null; if (typeof rowPI.wins === 'number' && typeof rowPI.battles === 'number' && rowPI.wins > rowPI.battles) rowPI.wins = null; return rowPI; }); // П29PI29-PI04 история боёв тем же классом
    if (t.dailyGoals && typeof t.dailyGoals === 'object') { const dgBZIS = __cnt(t.dailyGoals.targetBattles, Number.MAX_SAFE_INTEGER); t.dailyGoals.targetBattles = dgBZIS == null ? 0 : Math.min(100000, dgBZIS); const dgWZIS = typeof t.dailyGoals.targetWinrate === 'string' && /^\d+(?:\.\d+)?$/.test(t.dailyGoals.targetWinrate.trim()) ? Number(t.dailyGoals.targetWinrate.trim()) : t.dailyGoals.targetWinrate; t.dailyGoals.targetWinrate = typeof dgWZIS === 'number' && isFinite(dgWZIS) ? Math.max(0, Math.min(100, dgWZIS)) : 0; } /* DH2114D16-ZIS08 строковые счётчики и кламп капов, как web */
    for (const [k, cap] of [['dailyBase', 65536], ['wgAuth', 131072], ['license', 131072], ['lastBattle', 262144], ['updateAvailable', 65536], ['tracking', 2097152], ['achMeta', 2097152], ['achievements', 1048576], ['encycloInfo', 65536], ['clanStats', 524288], ['medalsFull', 1048576], ['aiCoach', 262144], ['averagesMeta', 65536], ['customPeriod', 4096]]) if (t[k] && __jlen(t[k]) > cap) { t[k] = __trimSectionMig(t[k], cap); __warnMig('field-trimmed:' + k); } for (const k of ['lastFetchAt', 'lastGoodDataAt', 'lastUpdateCheckAt', 'lastBattleTimeCheckedAt', 'lastServerSnapsFetchAt', 'aiLastAt']) if (t[k] != null && __tsMsPI(t[k]) == null) t[k] = null; /* П29PI29-PI03 будущая метка свежести не считается свежим кэшем */ { const retryablePI = !!(t.lastApiError && typeof t.lastApiError === 'object' && t.lastApiError.retryable); const retryMsPI = typeof t.refreshRetryAt === 'string' ? Date.parse(t.refreshRetryAt) : NaN; t.refreshRetryAttempt = Number.isSafeInteger(t.refreshRetryAttempt) && t.refreshRetryAttempt >= 0 && t.refreshRetryAttempt <= 12 ? t.refreshRetryAttempt : 0; if (!retryablePI || !(Number.isFinite(retryMsPI) && retryMsPI > 946684800000 && retryMsPI <= __nowPI + 390000 /* DH1054D16-ZBI01 законный повтор 300 с + джиттер */)) { t.refreshRetryAt = null; if (!retryablePI) t.refreshRetryAttempt = 0; } } /* П29PI29-PI01 повтор только при retryable-ошибке и в капе производителя 5 мин, автообновление не мертво навсегда */ if (t.settings && t.settings.autostartExplicitOffAt != null && __tsMsPI(t.settings.autostartExplicitOffAt) == null) t.settings.autostartExplicitOffAt = null; /* П29PI29-PI08 будущий tombstone автозапуска чинится */ if (t.clanStats && typeof t.clanStats === 'object') __cleanNums(t.clanStats); for (const k of ['averagesCache', 'averagesMeta']) { const secPI = t[k]; if (secPI && typeof secPI === 'object' && !Array.isArray(secPI)) { if (['at', 'time', 'fetchedAt'].some((f) => secPI[f] != null && __tsMsPI(secPI[f]) == null)) t[k] = null; else __cleanNums(secPI); } } /* П29PI29-PI09 clanStats/averages: числа и даты чистятся, не только кап размера */
    { /* DH2114D16-ZIS02..ZIS10 санитизация секций миграции одним каноном с web/import/export */
      const plainZIS = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
      const dayOkZIS = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof d === 'string' ? d : ''); if (!m) return false; const dt = new Date(Date.UTC(2000, +m[2] - 1, +m[3])); dt.setUTCFullYear(+m[1]); return dt.getUTCFullYear() === +m[1] && dt.getUTCMonth() === +m[2] - 1 && dt.getUTCDate() === +m[3]; };
      const gdZIS = (() => { const n = new Date(); n.setHours(n.getHours() - 5); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'); })();
      const cpZIS = t.customPeriod;
      t.customPeriod = plainZIS(cpZIS) && dayOkZIS(cpZIS.from) && dayOkZIS(cpZIS.to) && cpZIS.from <= cpZIS.to && cpZIS.to <= gdZIS ? { from: cpZIS.from, to: cpZIS.to } : null; /* DH2114D16-ZIS02 */
      if (t.period === 'custom' && !t.customPeriod) t.period = 'all'; /* DH2114D16-ZIS01/ZIS02 custom без дат не живёт */
      const posZIS = (v) => plainZIS(v) && typeof v.x === 'number' && Number.isFinite(v.x) && typeof v.y === 'number' && Number.isFinite(v.y) ? { x: Math.max(-100000, Math.min(100000, Math.round(v.x))), y: Math.max(-100000, Math.min(100000, Math.round(v.y))), ...(v.z === 1 ? { z: 1 } : {}) } : null; /* DH2114D16-ZIS03 */
      if (t.widgetPos !== undefined) t.widgetPos = posZIS(t.widgetPos);
      if (t.widgetPosByDisplay !== undefined) { const outPosZIS = {}; if (plainZIS(t.widgetPosByDisplay)) for (const [k, v] of Object.entries(t.widgetPosByDisplay).slice(0, 16)) { const pv = posZIS(v); if (pv) outPosZIS[String(k).slice(0, 64)] = pv; } t.widgetPosByDisplay = outPosZIS; }
      t.storeRev = Number.isSafeInteger(t.storeRev) && t.storeRev >= 0 && t.storeRev <= __nowPI + 86400000 ? t.storeRev : 0; /* DH2114D16-ZIS04 */
      if (t.trialStartedAt !== undefined) { const __trialMsZLL = trialMsZLL(t.trialStartedAt); t.trialStartedAt = Number.isFinite(__trialMsZLL) && __trialMsZLL >= Date.UTC(2020, 0, 1) && __trialMsZLL <= __nowPI + 12 * 3600000 ? __trialMsZLL : null; } /* DH0054D17-ZLL01 ISO/секунды/строка канонизируются в мс, как потребитель */
      if (Array.isArray(t.watchlist)) { const seenWZIS = new Set(); const cleanNickZIS = (v) => typeof v === 'string' ? [...v.replace(/(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu, '').trim()].slice(0, 64).join('') : ''; t.watchlist = t.watchlist.filter((e) => plainZIS(e)).map((e) => { if (e.account_id != null && e.accountId != null && String(e.account_id).trim().replace(/^\+?0+(?=\d)/, '') !== String(e.accountId).trim().replace(/^\+?0+(?=\d)/, '')) return null; /* DH2124D16-ZJA01 конфликт форм id в store карантинится */ const rawId = e.account_id != null ? e.account_id : e.accountId; const id = typeof rawId === 'string' && /^\+?(?:0[xX][0-9a-fA-F]{1,13}|\d{1,16}(?:\.(?:0|00|0{4,}))?)$/.test(rawId.trim()) ? Number(rawId.trim()) : rawId; const regRaw = typeof e.region === 'string' ? e.region.trim().toLowerCase().replace(/^com$/, 'na') : e.region == null ? String(t.settings.region || 'eu').trim().toLowerCase().replace(/^com$/, 'na') : ''; const region = ['eu', 'na', 'asia'].includes(regRaw) ? regRaw : null; const nickname = [e.nickname, e.name].map(cleanNickZIS).find(Boolean) || ''; if (!Number.isSafeInteger(id) || id <= 0 || !region || !nickname) return null; const key = region + ':' + id; if (seenWZIS.has(key)) return null; seenWZIS.add(key); return { account_id: id, nickname, region }; }).filter(Boolean).slice(0, 10); } /* DH2114D16-ZIS06 канон normalizeWatchlist, регион отсутствует — регион настроек как импорт */
      const baseZIS = t.sessionTanksBase;
      if (baseZIS !== undefined) { const accZIS = plainZIS(baseZIS) ? (typeof baseZIS.accountId === 'string' && /^\+?\d+(?:\.(?:0|00|0{4,}))?$/.test(baseZIS.accountId.trim()) ? Number(baseZIS.accountId.trim()) : baseZIS.accountId) : null; const btZIS = plainZIS(baseZIS) && plainZIS(baseZIS.baseTotal) ? baseZIS.baseTotal : null; const okBaseZIS = plainZIS(baseZIS) && plainZIS(baseZIS.tanks) && Number.isSafeInteger(accZIS) && accZIS > 0 && btZIS && ['battles', 'wins', 'damage'].every((k) => Number.isSafeInteger(btZIS[k]) && btZIS[k] >= 0) && btZIS.wins <= btZIS.battles && btZIS.damage <= Math.max(btZIS.battles * 20000, btZIS.battles > 0 ? 50000 : 0); t.sessionTanksBase = okBaseZIS ? Object.assign({}, baseZIS, { accountId: accZIS }) : null; } /* DH2114D16-ZIS07 полная форма базы, как web OQ05 */
      const cleanSnapZIS = (map, mastery) => { if (!plainZIS(map)) return {}; const out = {}; for (const date of Object.keys(map).sort().slice(-400)) { if (!dayOkZIS(date) || date > gdZIS || !plainZIS(map[date])) continue; const day = {}; for (const [rawId, row] of Object.entries(map[date]).slice(0, 5000)) { const id = /^\d+$/.test(String(rawId).trim()) ? Number(String(rawId).trim()) : NaN; if (!Number.isSafeInteger(id) || id <= 0) continue; if (mastery) { const mv = typeof row === 'string' && /^\+?\d+(?:[.,]0+)?$/.test(row.trim()) ? Number(row.trim().replace(',', '.')) : row; /* DH2209D16-ZJN02 */ if (Number.isInteger(mv) && mv >= 0 && mv <= 4) day[id] = mv; } else if (plainZIS(row)) { const b = __cnt(row.b, 1000000); const w = __cnt(row.w, 1000000); const d = __cnt(row.d, 20000000000); if (b != null && w != null && d != null && w <= b && d <= Math.max(b * 20000, b > 0 ? 50000 : 0)) day[id] = { b, w, d }; } } if (Object.keys(day).length) out[date] = day; } return out; }; /* DH2114D16-ZIS07 даты/id/счётчики снимков */
      if (t.tankSnapshots !== undefined) t.tankSnapshots = cleanSnapZIS(t.tankSnapshots, false);
      if (t.masterySnapshots !== undefined) t.masterySnapshots = cleanSnapZIS(t.masterySnapshots, true);
      if (Array.isArray(t.topTanks)) { const byTankZIS = new Map(); const noIdZIS = []; for (const r of t.topTanks) { const rawId = r.tankId != null ? r.tankId : r.tank_id != null ? r.tank_id : r.id; const id = typeof rawId === 'string' && /^\+?\d+(?:\.(?:0|00|0{4,}))?$/.test(rawId.trim()) ? Number(rawId.trim()) : rawId; if (!Number.isSafeInteger(id) || id <= 0) { noIdZIS.push(r); continue; } const prev = byTankZIS.get(id); const score = (x) => [typeof x.battles === 'number' ? x.battles : -1, typeof x.wins === 'number' ? x.wins : -1]; if (!prev || score(r)[0] > score(prev)[0] || (score(r)[0] === score(prev)[0] && (score(r)[1] > score(prev)[1] || (score(r)[1] === score(prev)[1] && JSON.stringify(r) < JSON.stringify(prev))))) byTankZIS.set(id, r); } t.topTanks = [...byTankZIS.values(), ...noIdZIS]; } /* DH2114D16-ZIS09 дедуп топа по tankId, выживший детерминированно */
      if (Array.isArray(t.battleHistory)) { const seenHZIS = new Set(); const keysHZIS = (r) => { const ks = ['arenaId', 'arena_id', 'recordId', 'id'].map((k) => r[k]).filter((v) => v != null && !(typeof v === 'string' && !v.trim())).map((v) => { const s2 = String(v).trim(); return /^\+?\d+(\.0*)?$/.test(s2) && !/^[+]?0*[1-9]\d*\.000$/.test(s2) ? 'n:' + s2.replace(/^\+/, '').replace(/\.0*$/, '').replace(/^0+(?=\d)/, '') : 's:' + s2; }); if (!ks.length) { try { ks.push('j:' + JSON.stringify(r)); } catch (_e) { if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e); /* пусто */ } } return ks; }; t.battleHistory = t.battleHistory.slice().reverse().filter((r) => { const ks = keysHZIS(r); if (ks.some((k) => seenHZIS.has(k))) return false; ks.forEach((k) => { seenHZIS.add(k); }); return true; }).reverse(); } /* DH2114D16-ZIS09 дедуп истории тем же каноном, что бои сессии */
      if (Array.isArray(t.replayFeed)) t.replayFeed = t.replayFeed.filter((e) => plainZIS(e) && (e.damage == null || (typeof e.damage === 'number' && Number.isFinite(e.damage) && e.damage >= 0)) && ((typeof e.map === 'string' && e.map.trim() && ['win', 'wins', 'won', 'victory', 'победа', 'победы', 'побед', 'победил', 'выиграл', 'перемога', 'перемоги', 'перемог', 'виграв', 'loss', 'losses', 'defeat', 'lost', 'lose', 'поражение', 'поражения', 'поражений', 'проиграл', 'поразка', 'поразки', 'поразок', 'програв', 'draw', 'draws', 'drawn', 'ничья', 'ничьи', 'ничей', 'нічия', 'нічиї'] /* DH0026D17-ZKY02 */.includes(typeof e.result === 'string' ? e.result.trim().toLowerCase() : e.result)) || (Number.isSafeInteger(e.tankId) && e.tankId > 0 && typeof e.damage === 'number'))).slice(0, 100); /* DH2114D16-ZIS10 форма isStoreLike */
      if (t.achievements !== undefined) { if (!plainZIS(t.achievements)) t.achievements = null; else { const seenAZIS = new Map(); const itemsZIS = (Array.isArray(t.achievements.items) ? t.achievements.items : []).filter((e) => plainZIS(e)).map((e) => { const id = typeof e.id === 'string' ? e.id.trim() : e.id; const cnt = __cnt(e.count, 1000000); if (!(typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id)) && !(Number.isSafeInteger(id) && id > 0)) return null; if (cnt == null) return null; const key = String(id).toLowerCase(); const prev = seenAZIS.get(key); if (prev) { prev.count = Math.max(prev.count, cnt); return null; } const row = Object.assign({}, e, { id, count: cnt }); seenAZIS.set(key, row); return row; }).filter(Boolean).slice(0, 2000); const cntRawZIS = __cnt(t.achievements.count, 1000000); const totRawZIS = __cnt(t.achievements.total, 1000000); const countZIS = cntRawZIS == null ? itemsZIS.length : cntRawZIS; t.achievements = Object.assign({}, t.achievements, { items: itemsZIS, count: countZIS, total: totRawZIS == null ? Math.max(countZIS, itemsZIS.length) : Math.max(totRawZIS, countZIS), updatedAt: t.achievements.updatedAt != null && __tsMsPI(t.achievements.updatedAt) != null ? t.achievements.updatedAt : null }); } } /* DH2114D16-ZIS10 */
    }
    if (!future) { /* DH2229D16-ZJT03..ZJT07 санитизация миграции одним каноном с web/пакетом */
      for (const [rfZJT, capZJT] of [['maxBattleDamage', 50000], ['maxBattleFrags', 15], ['maxBattleXp', 30000]]) if (t[rfZJT] !== undefined && t[rfZJT] !== null && !(Number.isSafeInteger(t[rfZJT]) && t[rfZJT] >= 0 && t[rfZJT] <= capZJT)) t[rfZJT] = 0; /* DH2229D16-ZJT03 рекорды каноном пакета 50000/15/30000, битые — 0 как web */
      if (!['main', 'session', 'career', 'mini', 'tanks', 'pre', 'post'].includes(t.widgetView)) t.widgetView = 'main'; /* DH2229D16-ZJT04 неизвестный вид виджета — main, как web */
      { const msZJT = typeof t.lastBattleTime === 'number' && Number.isFinite(t.lastBattleTime) && t.lastBattleTime > 0 ? (t.lastBattleTime < 100000000000 ? t.lastBattleTime * 1000 : t.lastBattleTime) : NaN; t.lastBattleTime = Number.isFinite(msZJT) && msZJT >= Date.UTC(2014, 0, 1) && msZJT <= Date.now() + 300000 ? msZJT : null; } /* DH2229D16-ZJT04 метка последнего боя эпохой Blitz и не из будущего, секунды — в мс, как web */
      if (t.trackingColumns !== undefined) { const colsZJT = ['battles','wins','winrate','damage','damageReceived','frags','deaths','lossrate','shots','hits','survival','winSurvival','xp','battleTime','misses','deathRate','capture','totalDamage','totalDamageReceived','droppedCapture','totalFrags','totalDeaths','losses','totalShots','totalHits','totalXp','totalBattleTime','damageRatio','kdRatio','accuracy','inaccuracy','totalMisses','deathsTotal','mastery','spotted']; const keptZJT = Array.isArray(t.trackingColumns) ? [...new Set(t.trackingColumns.filter((x) => colsZJT.includes(x)))].slice(0, 8) : []; t.trackingColumns = keptZJT.length ? keptZJT : ['battles', 'winrate', 'wins', 'damage']; } /* DH2229D16-ZJT04 колонки трекинга белым списком web, пусто — дефолт exe */
      const normRecentZJT = (list) => { if (!Array.isArray(list)) return []; const outZJT = []; let scannedZLL = 0; for (const e of list) { if (++scannedZLL > 5000) break; const rawNickZLL = typeof e === 'string' ? e : e && typeof e === 'object' && !Array.isArray(e) && typeof e.nickname === 'string' ? e.nickname : ''; const nickZJT = [...rawNickZLL.replace(/(?:[\p{Cc}\p{Cf}\p{Co}\u00ad\u061c\u180e\u2060\u115f\u1160\u2800\u3164\u2028\u2029\uffa0]|[\ufe00-\ufe0f]|\u034f|\u17b4|\u17b5)/gu, '').trim()].slice(0, 64).join(''); if (!nickZJT) continue; let entryZLL; if (typeof e === 'string') entryZLL = nickZJT; else { const rawIdZLL = e.account_id != null ? e.account_id : e.accountId; const idZLL = Number.isSafeInteger(rawIdZLL) && rawIdZLL > 0 ? rawIdZLL : typeof rawIdZLL === 'string' && /^\+?0*[1-9]\d{0,15}$/.test(rawIdZLL.trim()) ? Number(rawIdZLL.trim()) : null; const regRawZLL = typeof e.region === 'string' ? e.region.trim().toLowerCase().replace(/^com$/, 'na') : ''; entryZLL = { nickname: nickZJT, account_id: idZLL, region: ['eu', 'na', 'asia'].includes(regRawZLL) ? regRawZLL : null }; } const nickOfZLL = (x) => (typeof x === 'string' ? x : x.nickname).toLowerCase(); const idOfZLL = (x) => (typeof x === 'string' ? null : x.account_id); const regOfZLL = (x) => (typeof x === 'string' ? null : x.region); const sameZLL = outZJT.find((x) => { const regCompat = !regOfZLL(x) || !regOfZLL(entryZLL) || regOfZLL(x) === regOfZLL(entryZLL); return regCompat && ((idOfZLL(entryZLL) && idOfZLL(x) === idOfZLL(entryZLL)) || (nickOfZLL(x) === nickOfZLL(entryZLL) && !(idOfZLL(x) && idOfZLL(entryZLL) && idOfZLL(x) !== idOfZLL(entryZLL)))); }); if (sameZLL) { if (typeof sameZLL === 'object' && typeof entryZLL === 'object') { if (!sameZLL.account_id && entryZLL.account_id) sameZLL.account_id = entryZLL.account_id; if (!sameZLL.region && entryZLL.region) sameZLL.region = entryZLL.region; } continue; } outZJT.push(entryZLL); if (outZJT.length >= 5) break; } return outZJT; }; /* DH2229D16-ZJT05 + DH0054D17-ZLL09 объектные записи тем же каноном, что web/watchlist: bidi вырезан, регион/id каноничны, EU/eu и неизвестный регион — один аккаунт */
      if (t.recentNicknames !== undefined) t.recentNicknames = normRecentZJT(t.recentNicknames);
      if (t.settings && t.settings.recentNicknames !== undefined) t.settings.recentNicknames = normRecentZJT(t.settings.recentNicknames);
      if (Array.isArray(t.recentNicks)) t.recentNicks = normRecentZJT(t.recentNicks); /* DH2229D16-ZJT05 sweep настоящего списка недавних exe */
      if (t.dailyBase !== undefined && t.dailyBase !== null) { const dbZJT = t.dailyBase; const mZJT = dbZJT && typeof dbZJT === 'object' && !Array.isArray(dbZJT) ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof dbZJT.date === 'string' ? dbZJT.date : '') : null; const dtZJT = mZJT ? new Date(Date.UTC(+mZJT[1], +mZJT[2] - 1, +mZJT[3])) : null; const okZJT = !!(mZJT && dtZJT.getUTCFullYear() === +mZJT[1] && dtZJT.getUTCMonth() === +mZJT[2] - 1 && dtZJT.getUTCDate() === +mZJT[3] && dbZJT.date >= '2014-01-01' && dtZJT.getTime() <= Date.now() + 864e5 && Number.isSafeInteger(dbZJT.battles) && dbZJT.battles >= 0 && dbZJT.battles <= 1000000); if (!okZJT) t.dailyBase = null; else { for (const [kZJT, capZJT] of [['wins', dbZJT.battles], ['survived', dbZJT.battles], ['frags', 7 * dbZJT.battles], ['xp', 10000 * dbZJT.battles], ['damage', 50000 * Math.max(1, dbZJT.battles)], ['hits', 50000 * Math.max(1, dbZJT.battles)], ['shots', 50000 * Math.max(1, dbZJT.battles)]]) if (dbZJT[kZJT] != null && !(Number.isSafeInteger(dbZJT[kZJT]) && dbZJT[kZJT] >= 0 && dbZJT[kZJT] <= capZJT)) dbZJT[kZJT] = null; if (dbZJT.hits != null && dbZJT.shots != null && dbZJT.hits > dbZJT.shots) dbZJT.hits = null; } } /* DH2229D16-ZJT07 битая база дня зануляется миграцией один раз, счётчики капами cleanDailyBaseQF */
    }
    /* DH2334D16-ZKN01..ZKN07 каноны миграции одним классом: ведра по
       аккаунтам (ключи+слияние+кап), wgAuth, ники секций, служебные
       поля настроек, типы секций. Будущая схема сюда не попадает:
       return выше. Идемпотентно: канон канона — он сам. */
    {
      const plainZKN = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
      const warnZKN = (msg) => { if (!Array.isArray(t.storeLoadWarnings)) t.storeLoadWarnings = []; if (t.storeLoadWarnings.length < 20 && !t.storeLoadWarnings.includes(msg)) t.storeLoadWarnings.push(msg); };
      const idZKN = (v) => (Number.isSafeInteger(v) && v > 0 ? v : typeof v === 'string' && /^\+?0*[1-9]\d{0,15}$/.test(v.trim()) ? Number(v.trim()) : null);
      const regZKN = (v) => { const r = typeof v === 'string' ? v.trim().toLowerCase().replace(/^com$/, 'na') : ''; return ['eu', 'na', 'asia', 'ru'].includes(r) ? r : null; };
      /* ZKN03/ZKN02 sweep: ник любой persisted-секции тем же валидатором, что settings.nickname */
      for (const secZKN of ['account', 'career', 'wgAuth', 'tracking', 'duo', 'session']) if (plainZKN(t[secZKN]) && t[secZKN].nickname !== undefined) t[secZKN].nickname = SettingsValidate.validateNickname(t[secZKN].nickname) || '';
      if (plainZKN(t.duo) && plainZKN(t.duo.partnerInfo) && t.duo.partnerInfo.nickname !== undefined) t.duo.partnerInfo.nickname = SettingsValidate.validateNickname(t.duo.partnerInfo.nickname) || '';
      /* ZKN05 типы секций: plain-or-null; ocrEconomy — массив записей, пустой после фильтра — null */
      for (const kZKN of ['duo', 'playlist', 'tournaments', 'dailyProgress', 'careerFloor', 'cmpSnapshots', 'sessionSnapshot', 'serverSnapsStatus', 'replayMasteryMeta', 'aiAnalysis', 'aiAnalysisError', 'aiSessionAnalysis', 'aiSessionError', 'aiAccountAnalysis', 'aiAccountError', 'aiTankAnalysis', 'aiTankError', 'lastMasteryDiag', 'lastMasteryDiagCache']) if (t[kZKN] !== undefined && t[kZKN] !== null && !plainZKN(t[kZKN])) t[kZKN] = null;
      for (const kZKN of ['watchlist', 'masteryContradictions']) if (t[kZKN] !== undefined && !Array.isArray(t[kZKN])) t[kZKN] = [];
      if (t.replayMasteryByTank !== undefined && !plainZKN(t.replayMasteryByTank)) t.replayMasteryByTank = {};
      if (t.ocrEconomy !== undefined && t.ocrEconomy !== null) { const rowsZKN = Array.isArray(t.ocrEconomy) ? t.ocrEconomy.filter(plainZKN).slice(-500) : []; t.ocrEconomy = rowsZKN.length ? rowsZKN : null; }
      /* ZKN04 служебные поля настроек и top-level install id */
      if (t.settings.aiInstallId !== undefined) t.settings.aiInstallId = typeof t.settings.aiInstallId === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(t.settings.aiInstallId) ? t.settings.aiInstallId : null;
      for (const kZKN of ['aiInstallId', 'diagInstallId', 'rolloutSeedId']) if (t[kZKN] !== undefined) t[kZKN] = typeof t[kZKN] === 'string' && /^[0-9a-f]{64}$/.test(t[kZKN]) ? t[kZKN] : null;
      if (t.settings.languageHint !== undefined) { const lhZKN = typeof t.settings.languageHint === 'string' ? t.settings.languageHint.trim().toLowerCase().split(/[-_]/)[0] : ''; t.settings.languageHint = lhZKN === 'ua' ? 'uk' : ['ru', 'en', 'uk'].includes(lhZKN) ? lhZKN : t.settings.language; }
      if (t.settings.keyStorage !== undefined && !['plaintext', 'safeStorage'].includes(t.settings.keyStorage)) t.settings.keyStorage = 'plaintext';
      /* ZKN02 wgAuth канон: id/регион/срок/ник/токен; мусорный срок не
         превращается в вечный токен — токен сбрасывается вместе со сроком */
      if (plainZKN(t.wgAuth)) {
        const wZKN = t.wgAuth;
        // DH0054D17-ZLL03: конфликт форм id — владелец токена неизвестен
        // (канон watchlist/сессии), обе формы честно null, а не два разных.
        const idAZLL = idZKN(wZKN.account_id); const idBZLL = idZKN(wZKN.accountId);
        const idConflictZLL = wZKN.account_id != null && wZKN.accountId != null && (idAZLL == null || idBZLL == null || idAZLL !== idBZLL);
        wZKN.account_id = idConflictZLL ? null : idAZLL != null ? idAZLL : idBZLL;
        if ('accountId' in wZKN) wZKN.accountId = wZKN.account_id;
        wZKN.region = regZKN(wZKN.region) || SettingsValidate.validateRegion(t.settings.region) || 'eu';
        // DH0054D17-ZLL02: срок производителя — максимум 2 недели;
        // значение в мс канонизируется в секунды, далёкое будущее —
        // битый срок: токен сбрасывается вместе со сроком, не вечный.
        const expRawZLL = typeof wZKN.expires_at === 'number' && Number.isFinite(wZKN.expires_at) && wZKN.expires_at > 0 ? wZKN.expires_at : typeof wZKN.expires_at === 'string' && /^\d{1,13}$/.test(wZKN.expires_at.trim()) ? Number(wZKN.expires_at.trim()) : null;
        const expSecZLL = expRawZLL == null ? null : expRawZLL >= 1e11 ? Math.floor(expRawZLL / 1000) : Math.floor(expRawZLL);
        const expZKN = expSecZLL != null && expSecZLL * 1000 <= Date.now() + 15 * 86400000 ? expSecZLL : null;
        if (wZKN.expires_at != null && expZKN == null) { wZKN.access_token = null; if ('access_tokenEnc' in wZKN) wZKN.access_tokenEnc = null; }
        wZKN.expires_at = expZKN;
        if (wZKN.access_token != null && (typeof wZKN.access_token !== 'string' || wZKN.access_token.length > 512)) wZKN.access_token = null;
        if (wZKN.access_tokenEnc != null && (typeof wZKN.access_tokenEnc !== 'string' || wZKN.access_tokenEnc.length > 4096)) wZKN.access_tokenEnc = null; /* DH0054D17-ZLL03 кап шифротекста, как access_token */
      }
      // DH0054D17-ZLL08: секция license при загрузке тем же каноном, что
      // запись buildLocalLicenseRecord: ключ allowlist/кап 256, статус и
      // revokedCheck белыми списками, срок строгим разбором (мусор — 0,
      // fail-closed expired, а не null=бессрочно), bool только по значению,
      // serverVerified/onlineChecked только строгий true.
      if (plainZKN(t.license)) {
        const licZLL = t.license;
        if ('key' in licZLL) { const k = typeof licZLL.key === 'string' ? licZLL.key.trim() : ''; licZLL.key = k && k.length <= 256 && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(k) ? k : null; }
        if ('keyEnc' in licZLL) licZLL.keyEnc = typeof licZLL.keyEnc === 'string' && licZLL.keyEnc.length <= 4096 && !SettingsValidate.hasForbiddenChar(licZLL.keyEnc) ? licZLL.keyEnc : null;
        if ('keyId' in licZLL) { const k = typeof licZLL.keyId === 'string' ? licZLL.keyId.trim() : ''; licZLL.keyId = k && k.length <= 128 && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(k) ? k : null; }
        if ('status' in licZLL) { const st = typeof licZLL.status === 'string' ? licZLL.status.trim().toLowerCase() : ''; licZLL.status = ['active', 'revoked', 'expired', 'inactive', 'pending', 'disabled', 'suspended'].includes(st) ? st : licZLL.status == null || st === '' ? licZLL.status : 'inactive'; }
        if ('state' in licZLL) { const st = typeof licZLL.state === 'string' ? licZLL.state.trim().toLowerCase() : ''; licZLL.state = /^[a-z][a-z0-9_]{0,63}$/.test(st) ? st : null; }
        if ('expiresAt' in licZLL && licZLL.expiresAt != null) { const ms = trialMsZLL(licZLL.expiresAt); licZLL.expiresAt = Number.isFinite(ms) && ms >= Date.UTC(2020, 0, 1) && ms <= Date.UTC(2100, 0, 1) ? ms : 0; }
        for (const f of ['activatedAt', 'lastOnlineCheckAt']) if (f in licZLL && licZLL[f] != null) { const ms = trialMsZLL(licZLL[f]); licZLL[f] = Number.isFinite(ms) && ms >= Date.UTC(2020, 0, 1) && ms <= Date.now() + 86400000 ? new Date(ms).toISOString() : null; }
        if ('activated' in licZLL) licZLL.activated = boolVal(licZLL.activated, false);
        for (const f of ['onlineChecked', 'serverVerified', 'serverImported']) if (f in licZLL) licZLL[f] = licZLL[f] === true;
        if ('revokedCheck' in licZLL) { const rc = typeof licZLL.revokedCheck === 'string' ? licZLL.revokedCheck.trim().toLowerCase() : ''; licZLL.revokedCheck = ['ok', 'pending', 'revoked', 'unavailable'].includes(rc) ? rc : licZLL.revokedCheck == null ? null : 'unavailable'; }
        if ('hwidHash' in licZLL) licZLL.hwidHash = typeof licZLL.hwidHash === 'string' && /^[0-9a-f]{64}$/i.test(licZLL.hwidHash.trim()) ? licZLL.hwidHash.trim().toLowerCase() : null;
        if ('hwidVersion' in licZLL) licZLL.hwidVersion = licZLL.hwidVersion === 'hwid-v1' ? 'hwid-v1' : null;
        if ('source' in licZLL) licZLL.source = ['local-hwid', 'server'].includes(licZLL.source) ? licZLL.source : null;
        for (const f of ['seatUsed', 'seatLimit', 'seatsUsed']) if (f in licZLL) licZLL[f] = Number.isSafeInteger(licZLL[f]) && licZLL[f] >= 0 && licZLL[f] <= 1000000 ? licZLL[f] : null;
        for (const f of ['machineId', 'machineIdStable']) if (f in licZLL) licZLL[f] = typeof licZLL[f] === 'string' && licZLL[f].length <= 256 && !SettingsValidate.hasForbiddenChar(licZLL[f]) ? licZLL[f] : null;
        if ('hwidComponents' in licZLL) { if (!plainZKN(licZLL.hwidComponents)) licZLL.hwidComponents = null; else for (const f of ['board', 'disk', 'uuid', 'fallback']) if (f in licZLL.hwidComponents) licZLL.hwidComponents[f] = typeof licZLL.hwidComponents[f] === 'string' && /^[0-9a-f]{64}$/i.test(licZLL.hwidComponents[f]) ? licZLL.hwidComponents[f].toLowerCase() : null; }
      }
      /* ZKN01+ZKN07 ведра по аккаунтам: канон ключа, слияние алиасов
         без потери данных, кап числа ведер, текущий аккаунт не вытесняется.
         Голый legacy-ключ регион не выдумывает (потребители усыновляют
         сами); мусорный регион сохраняется нормализованным — данные не
         теряем, lookup его просто не найдёт, кап считает честно. */
      const mergeZKN = (canon, alias) => {
        if (plainZKN(canon) && plainZKN(alias)) { const out = {}; for (const k of Object.keys(alias)) out[k] = alias[k]; for (const k of Object.keys(canon)) out[k] = k in out ? mergeZKN(canon[k], out[k]) : canon[k]; return out; }
        if (Array.isArray(canon) && Array.isArray(alias)) { const seen = new Set(); const out = []; for (const e of alias.concat(canon)) { let key; try { key = JSON.stringify(e); } catch { key = String(e); } if (!seen.has(key)) { seen.add(key); out.push(e); } } return out; }
        return canon != null ? canon : alias;
      };
      const canonKeyZKN = (k) => { const m = /^\s*\+?0*([1-9]\d{0,15})(?:\s*:\s*([A-Za-z]+))?\s*$/.exec(String(k)); if (!m) return String(k); if (!m[2]) return m[1]; const r = m[2].toLowerCase().replace(/^com$/, 'na'); return m[1] + ':' + r; };
      const curKeyZKN = plainZKN(t.account) && idZKN(t.account.account_id) != null ? idZKN(t.account.account_id) + ':' + (regZKN(t.account.region) || 'eu') : null;
      const stampZKN = (v) => { if (!plainZKN(v)) return 0; if (typeof v.archivedAt === 'number' && Number.isFinite(v.archivedAt)) return v.archivedAt; const list = Array.isArray(v.snapshots) ? v.snapshots : []; const last = list.length ? list[list.length - 1] : null; const at = last && (last.date || last.at) ? Date.parse(last.date || last.at) : NaN; if (Number.isFinite(at)) return at; for (const f of ['updatedAt', 'at', 'observedAt']) { const ms = typeof v[f] === 'number' ? v[f] : typeof v[f] === 'string' ? Date.parse(v[f]) : NaN; if (Number.isFinite(ms) && ms > 0) return ms; } return 0; };
      const canonBucketsZKN = (map, cap, name, quests) => {
        if (!plainZKN(map)) return {}; /* DH0026D17-ZLA01 битый тип карты — пустая карта, не мусор */
        const out = {}; const canonSeen = new Set();
        for (const k of Object.keys(map)) { const ck = canonKeyZKN(k); if (ck === k) { out[ck] = map[k]; canonSeen.add(ck); } }
        for (const k of Object.keys(map)) { const ck = canonKeyZKN(k); if (ck === k) continue; if (!(ck in out)) { out[ck] = map[k]; continue; } let merged = mergeZKN(out[ck], map[k]); if (quests && plainZKN(merged)) { const a = plainZKN(out[ck]) ? out[ck] : {}; const b = plainZKN(map[k]) ? map[k] : {}; if (Array.isArray(a.unlocked) || Array.isArray(b.unlocked)) merged.unlocked = [...new Set([...(Array.isArray(b.unlocked) ? b.unlocked : []), ...(Array.isArray(a.unlocked) ? a.unlocked : [])])]; const obs = Math.max(typeof a.observed === 'number' ? a.observed : 0, typeof b.observed === 'number' ? b.observed : 0); if (obs) merged.observed = obs; if (a.seeded === true || b.seeded === true) merged.seeded = true; } out[ck] = merged; }
        const keys = Object.keys(out);
        if (keys.length > cap) {
          const ranked = keys.map((k, i) => [k, stampZKN(out[k]), i]).sort((a, b) => (a[0] === curKeyZKN ? -1 : b[0] === curKeyZKN ? 1 : b[1] - a[1] || b[2] - a[2]));
          const kept = new Set(ranked.slice(0, cap).map((e) => e[0]));
          for (const k of keys) if (!kept.has(k)) delete out[k];
          warnZKN('field-trimmed:' + name + ':' + keys.length + '->' + cap);
        }
        return out;
      };
      if (t.snapshotsByAccount !== undefined) t.snapshotsByAccount = canonBucketsZKN(t.snapshotsByAccount, 5, 'snapshotsByAccount', false);
      if (t.careerFloorByAccount !== undefined) t.careerFloorByAccount = canonBucketsZKN(t.careerFloorByAccount, 10, 'careerFloorByAccount', false);
      if (t.settings.questsByAccount !== undefined) t.settings.questsByAccount = canonBucketsZKN(t.settings.questsByAccount, 10, 'settings.questsByAccount', true);
    }
    if (!future) t.schemaVersion = STORE_SCHEMA_VERSION;
    if (!future && t.schemaVersion !== STORE_SCHEMA_VERSION) {
      // Запись молча не легла (frozen/sealed): сигнал — мигрированный клон.
      const c = Object.assign({}, t, { settings: Object.assign({}, t.settings) });
      c.schemaVersion = STORE_SCHEMA_VERSION;
      return c;
    }
  } catch (e) {
    // П25CF-OW02: упавшая миграция НЕ помечается выполненной — схема
    // остаётся прежней, следующий запуск повторит, а не пропустит
    // санитизацию навсегда под видом новой схемы.
    noteSwallowedError(e);
  }
  return t;
}

module.exports = { isStoreLike, assignStoreSafe, STORE_SCHEMA_VERSION, migrateStore, defaultWidgetRows };
