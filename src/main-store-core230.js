// main-store-core230.js — распил main-store230.js под baseline 2.3.4
// (заморозка 23 Dec 2026): defaultWidgetRows/noteSwallowedError/
// trialMsZLL/isStoreLike дословно из main-store230.js, поведение и
// API родителя прежние (реэкспорт ===). Потолки не подняты.
// biome-ignore-all format: дословный вынос из main-store230.js.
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
module.exports = { defaultWidgetRows, noteSwallowedError, trialMsZLL, isStoreLike };
