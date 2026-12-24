// ps228-history232.js — 2.3.4, распил ps228.js под предел 600 строк
// после ремонта истории аккаунтов 23 Dec 2026: разделы аккаунта
// (пользовательские и история), судьба разделов канона сброса,
// спасение лёгких разделов и архивные помощники дословно из ps228.js,
// API ps228 прежний (реэкспорт ===).
// biome-ignore-all format: компактный модуль, как ps228.js

const { validDate, cloneJson, ownerCanonPS, regionCanonPS } = require('./ps228-core.js');

// ПDH0409D16-UV10: регион — только канон продукта eu/na/asia
// (com — na): 'ru'/'xx' не кладут историю под недостижимый ключ
// архива, неизвестный регион — legacy-ключ без региона.
const normRegion = (v) => { const r = typeof v === 'string' ? v.trim().toLowerCase() : ''; return r === 'com' ? 'na' : ['eu', 'na', 'asia', 'ru'].includes(r) ? r : null; }; /* DH1906D16-ZHE01 */
const USER_SECTIONS232 = ['goals', 'dailyGoals', 'watchlist', 'playlist', 'customPeriod']; // П23US232 пользовательские разделы архивируются по паре ID+регион, как снимки; судьба каждого раздела канона сброса — ACCOUNT_SECTION_FATE232 ниже поименно (QC 12:19)
const cleanUserSections232 = (src) => { const s = src && typeof src === 'object' && !Array.isArray(src) ? src : {}; const plain = (v) => v && typeof v === 'object' && !Array.isArray(v) ? cloneJson(v) : null; return { goals: Array.isArray(s.goals) ? cloneJson(s.goals) : [], dailyGoals: plain(s.dailyGoals) || { targetBattles: 0, targetWinrate: 0 }, watchlist: Array.isArray(s.watchlist) ? cloneJson(s.watchlist) : [], playlist: plain(s.playlist), customPeriod: plain(s.customPeriod) }; }; // П23US232 формы разделов поименно, битая форма — честная пустота
// П23HS232 (QC 12:19): невосстановимые разделы истории архивируются по паре ID+регион в отдельной карте historySectionsByAccount и возвращаются при возврате аккаунта: история боёв 120 дней и архив сессий из Wargaming API заново не получаются, сброс без архива терял их молча и безвозвратно. Чужие записи внутри раздела под своим владельцем не архивируются, капы — как у живых разделов в pruneStoreForSize; тяжёлая карта ограничена байтами, старейший чужой аккаунт вытесняется только под байтовым давлением, текущий — никогда.
const HISTORY_SECTIONS232 = ['battleHistory', 'sessionArchive', 'celebrated', 'maxBattleDamage', 'maxBattleFrags', 'maxBattleXp', 'replayFeed', 'replayArchive', 'replayQuarantine', 'replayStreamSources', 'ocrEconomy', 'expectedSamples', 'masteryByTank', 'replayMasteryByTank', 'replayMasteryMeta', 'lastBattle'];
const HISTORY_MAP_BYTE_CAP232 = 3500000;
function cleanHistorySections232(src, owner, reg) {
  const s = src && typeof src === 'object' && !Array.isArray(src) ? src : {};
  const ownEntry = (e) => { if (!e || typeof e !== 'object' || Array.isArray(e)) return false; const oc = ownerCanonPS(e); if (oc.conflict || (oc.given && oc.key !== owner)) return false; const rc = regionCanonPS(e); return !rc.conflict && !(rc.given && !rc.key) && (!rc.key || !reg || rc.key === reg); };
  const ownEconomyEntry = (e) => { if (!e || typeof e !== 'object' || Array.isArray(e) || !reg) return false; const oc = ownerCanonPS(e); const rc = regionCanonPS(e); return oc.given && !oc.conflict && oc.key === owner && rc.given && !rc.conflict && rc.key === reg; }; // П23EJ234 журнал экономики в архив/возврат — только доказанная пара ID+регион, призрак и запись без региона не усыновляются и лимит 500 не занимают
  const list = (v, cap, head, pred) => { const rows = (Array.isArray(v) ? v : []).filter(pred || ownEntry); return cloneJson(head ? rows.slice(0, cap) : rows.slice(-cap)) || []; };
  const map = (v, cap) => { const srcMap = v && typeof v === 'object' && !Array.isArray(v) ? v : {}; const out = {}; for (const k of Object.keys(srcMap).filter((x) => !['__proto__', 'constructor', 'prototype'].includes(x)).slice(-cap)) { const val = srcMap[k]; if (val && typeof val === 'object' && !Array.isArray(val) && !ownEntry(val)) continue; out[k] = cloneJson(val); } return out; }; // П23BP234 (QC 13:04): картографические разделы фильтруются по владельцу записи, как списочные
  const record = (v, cap) => (Number.isSafeInteger(v) && v >= 0 ? Math.min(v, cap) : 0);
  const plain = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? cloneJson(v) : null);
  const meta = plain(s.replayMasteryMeta);
  return {
    battleHistory: list(s.battleHistory, 2000), sessionArchive: list(s.sessionArchive, 60),
    celebrated: map(s.celebrated, 4096), maxBattleDamage: record(s.maxBattleDamage, 50000),
    maxBattleFrags: record(s.maxBattleFrags, 15), maxBattleXp: record(s.maxBattleXp, 30000),
    replayFeed: list(s.replayFeed, 600, true), replayArchive: list(s.replayArchive, 5000, true),
    replayQuarantine: list(s.replayQuarantine, 500), replayStreamSources: map(s.replayStreamSources, 5000),
    ocrEconomy: list(s.ocrEconomy, 500, false, ownEconomyEntry), expectedSamples: list(s.expectedSamples, 1000),
    masteryByTank: map(s.masteryByTank, 4096), replayMasteryByTank: map(s.replayMasteryByTank, 4096),
    replayMasteryMeta: meta && ownEntry(meta) ? meta : null, lastBattle: (() => { const lb = plain(s.lastBattle); return lb && ownEntry(lb) ? lb : null; })(), // П23BP234 (QC 13:04): чужой последний бой под чужим владельцем не архивируется
  };
}
// П23HS232 полный проход канона сброса (pm228 ACCOUNT_SCOPED_FIELDS) поименно: history — карта истории выше; archive — снимки/пользовательские разделы/полы карьеры/архив сезонов уже переживают смену; derived — пересобирается из названного источника; intentional — намеренный сброс с причиной. Новый раздел канона без строки здесь краснит детектор поименно.
const ACCOUNT_SECTION_FATE232 = Object.freeze({
  careerFloor: ['archive', 'полы карьеры — карта careerFloorByAccount по паре ID+регион'],
  serverSnapshots: ['archive', 'серверные снимки — архив снимков аккаунта'],
  battleHistory: ['history', 'история боёв 120 дней из API не восстанавливается'],
  masteryByTank: ['history', 'знаки по танкам, включая импортированные, возвращаются со своим аккаунтом'],
  masterySnapshots: ['archive', 'снимки знаков по дням — архив снимков аккаунта'],
  tankSnapshots: ['archive', 'снимки танков по дням — архив снимков аккаунта'],
  achievements: ['derived', 'достижения перезапрашиваются из Wargaming API'],
  achMeta: ['derived', 'мета достижений перезапрашивается из Wargaming API'],
  achSections: ['derived', 'разделы достижений перезапрашиваются из Wargaming API'],
  achMetaRegion: ['derived', 'спутник меты достижений, перезапрашивается вместе с ней'],
  achMetaAt: ['derived', 'спутник меты достижений, перезапрашивается вместе с ней'],
  achMetaLang: ['derived', 'спутник меты достижений, перезапрашивается вместе с ней'],
  achSectionsRegion: ['derived', 'спутник разделов достижений, перезапрашивается вместе с ними'],
  achSectionsAt: ['derived', 'спутник разделов достижений, перезапрашивается вместе с ними'],
  achSectionsLang: ['derived', 'спутник разделов достижений, перезапрашивается вместе с ними'],
  achSectionsFailKey: ['intentional', 'метка неудачи загрузки прежнего аккаунта новому не переезжает'],
  achSectionsFailUntil: ['intentional', 'пауза повтора загрузки прежнего аккаунта новому не переезжает'],
  medalsFull: ['derived', 'медали перезапрашиваются из Wargaming API'],
  replayFeed: ['history', 'лента реплеев возвращается со своим аккаунтом'],
  replayMasteryByTank: ['history', 'знаки из реплеев возвращаются вместе с лентой реплеев'],
  replayMasteryMeta: ['history', 'мета знаков из реплеев возвращается вместе со знаками'],
  snapshots: ['archive', 'снимки дней — архив снимков аккаунта по паре ID+регион'],
  dailyBase: ['archive', 'база дня — архив снимков аккаунта'],
  lastBattle: ['history', 'последний бой своего аккаунта возвращается с историей'],
  maxBattleDamage: ['history', 'рекорд урона за бой из API не восстанавливается'],
  celebrated: ['history', 'отметки празднований возвращаются, иначе празднования повторятся'],
  tracking: ['intentional', 'трекинг сессии переснимается при выборе аккаунта, база прежней сессии не живёт'],
  duo: ['intentional', 'взводная база привязана к живой сессии, партнёр выбирается заново'],
  clanStats: ['derived', 'статистика клана перезапрашивается из Wargaming API'],
  cmpSnapshots: ['archive', 'снимки сравнения — архив снимков аккаунта'],
  preliminaryBattles: ['intentional', 'предварительные бои OCR живут до сверки с API и истекают, архив вернул бы просроченные с риском двойного счёта'],
  expectedSamples: ['history', 'сэмплы expected, включая импортированные, возвращаются со своим аккаунтом'],
  seasonArchive: ['archive', 'архив сезонов переживает смену, вид и экспорт фильтруют по паре ID+регион'],
  sessionArchive: ['history', 'архив прошлых сессий из API не восстанавливается'],
  aiAnalysis: ['intentional', 'ИИ-разбор прежнего аккаунта устаревает и генерируется заново'],
  aiAnalysisError: ['intentional', 'ошибка ИИ-разбора прежнего аккаунта новому не переезжает'],
  aiSessionAnalysis: ['intentional', 'ИИ-разбор сессии прежнего аккаунта генерируется заново'],
  aiSessionError: ['intentional', 'ошибка ИИ-разбора сессии прежнего аккаунта новому не переезжает'],
  aiAccountAnalysis: ['intentional', 'ИИ-разбор аккаунта генерируется заново для своего'],
  aiAccountError: ['intentional', 'ошибка ИИ-разбора аккаунта прежнего новому не переезжает'],
  aiCoach: ['intentional', 'совет тренера прежнего аккаунта генерируется заново'],
  lastBattleTime: ['derived', 'время последнего боя приходит с карьерой из Wargaming API'],
  lastBattleTimeCheckedAt: ['intentional', 'метка лёгкой проверки прежнего аккаунта новому не переезжает'],
  lastServerSnapsFetchAt: ['archive', 'метка загрузки серверных снимков — архив снимков аккаунта'],
  serverSnapsStatus: ['archive', 'статус серверных снимков — архив снимков аккаунта'],
  topTanks: ['derived', 'топ танков перезапрашивается из Wargaming API'],
  sessionBattles: ['intentional', 'бои текущей сессии сбрасываются со сменой, сами бои сохранены в истории боёв'],
  session: ['intentional', 'текущая сессия живёт только в текущем выборе аккаунта'],
  sessionSnapshot: ['intentional', 'снимок текущей сессии сбрасывается вместе с сессией'],
  goals: ['archive', 'цели — пользовательские разделы по паре ID+регион'],
  dailyGoals: ['archive', 'цели дня — пользовательские разделы по паре ID+регион'],
  replayArchive: ['history', 'архив реплеев возвращается со своим аккаунтом'],
  replayQuarantine: ['history', 'карантин реплеев возвращается вместе с архивом реплеев'],
  replayStreamSources: ['history', 'источники реплеев возвращаются вместе с лентой реплеев'],
  maxBattleFrags: ['history', 'рекорд фрагов за бой из API не восстанавливается'],
  maxBattleXp: ['history', 'рекорд опыта за бой из API не восстанавливается'],
  sessionTanksBase: ['intentional', 'база танков текущей сессии переснимается при выборе аккаунта'],
  aiTankAnalysis: ['intentional', 'ИИ-разбор танка прежнего аккаунта генерируется заново'],
  aiTankError: ['intentional', 'ошибка ИИ-разбора танка прежнего аккаунта новому не переезжает'],
  ocrEconomy: ['history', 'журнал экономики OCR из API не восстанавливается'],
  masteryContradictions: ['derived', 'противоречия знаков пересчитываются при загрузке топа танков'],
  playlist: ['archive', 'плейлист — пользовательские разделы по паре ID+регион'],
  tournaments: ['derived', 'турниры перезапрашиваются из Wargaming API'],
  lastMasteryDiag: ['derived', 'диагностика знаков пересчитывается при загрузке топа танков'],
  lastMasteryDiagCache: ['derived', 'кэш диагностики знаков пересчитывается при загрузке топа'],
  customPeriod: ['archive', 'произвольный период — пользовательские разделы по паре ID+регион'],
  watchlist: ['archive', 'список наблюдения — пользовательские разделы по паре ID+регион'],
  lastApiError: ['intentional', 'ошибка API прежнего аккаунта новому не переезжает'],
  refreshRetryAt: ['intentional', 'пауза повтора обновления прежнего аккаунта новому не переезжает'],
  refreshRetryAttempt: ['intentional', 'счётчик повторов обновления прежнего аккаунта новому не переезжает'],
  lastGoodDataAt: ['intentional', 'метка свежести прежнего аккаунта новому не переезжает'],
  lastFetchAt: ['intentional', 'метка последнего запроса прежнего аккаунта новому не переезжает'],
  career: ['derived', 'карьера перезапрашивается из Wargaming API'],
  dailyProgress: ['derived', 'прогресс дня пересчитывается из базы дня, снимков и карьеры'],
  diagExplainCache: ['derived', 'кэш объяснений диагностики пересобирается из диагностики'],
  aiLastAt: ['intentional', 'метка троттла ИИ прежнего аккаунта новому не переезжает'],
  aiGatewayRetryUntil: ['intentional', 'пауза шлюза ИИ прежнего аккаунта новому не переезжает'],
  aiLocalFallbackUntil: ['intentional', 'пауза локального ИИ прежнего аккаунта новому не переезжает'],
  aiPollinationsLastAt: ['intentional', 'метка бесплатного ИИ-шлюза прежнего аккаунта новому не переезжает'],
  recentNicks: ['intentional', 'недавние ники с идентификаторами прежнего аккаунта следующему пользователю не остаются (П23RN234)'],
  lastRefreshSkipped: ['intentional', 'флаг пропущенного обновления прежнего аккаунта новому не переезжает'],
});
// П23USL232 (QC 10:51): лёгкие разделы — в отдельной карте userSectionsByAccount по паре ID+регион, вне предела снимков в пять аккаунтов; старый архив спасается до вытеснения, новее/равная запись карты не затирается.
const plainMap232 = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
function rescueUserSections232(store) { if (!store || typeof store !== 'object') return false; const byAcc = plainMap232(store.snapshotsByAccount); if (!byAcc) return true; let map = plainMap232(store.userSectionsByAccount);
  for (const k of Object.keys(byAcc)) { if (['__proto__', 'constructor', 'prototype'].includes(k)) continue; const entry = plainMap232(byAcc[k]); if (!entry || !plainMap232(entry.userSections)) continue;
    if (!map) { if (!setStoreField(store, 'userSectionsByAccount', {})) return false; map = store.userSectionsByAccount; }
    const existing = plainMap232(map[k]); const stamp = Number.isFinite(entry.archivedAt) ? entry.archivedAt : 0; const existingStamp = existing && Number.isFinite(existing.archivedAt) ? existing.archivedAt : 0;
    if (!existing || !plainMap232(existing.userSections) || stamp > existingStamp) { if (!setStoreField(map, k, { region: normRegion(entry.region) || (k.includes(':') ? normRegion(k.split(':')[1]) : null), userSections: cleanUserSections232(entry.userSections), archivedAt: stamp || Date.now() })) return false; }
    delete entry.userSections; } return true; } // П23USL232 запись снимков вытесняется без разделов

// FY14-230: запись считается только если реально применилась (frozen store).
function setStoreField(obj, key, value) {
  try {
    obj[key] = value;
  } catch (_e) {
    return false;
  }
  return obj[key] === value;
}
const mergeDaySnapsEW = /* П27EW-VO12 архив+текущие, валидные даты, кап 400; П29PO29-PO04 кап будущего до обрезки, как prune UZ06: локальное завтра календарно */ (a, b) => { const limitPO = new Date(Date.now()); limitPO.setDate(limitPO.getDate() + 1); const limitKeyPO = limitPO.getFullYear() + '-' + String(limitPO.getMonth() + 1).padStart(2, '0') + '-' + String(limitPO.getDate()).padStart(2, '0'); const out = {}; for (const src of [a, b]) { if (!src || typeof src !== 'object' || Array.isArray(src)) continue; for (const d of Object.keys(src)) { if (!validDate(d) || d > limitKeyPO || !src[d] || typeof src[d] !== 'object' || Array.isArray(src[d])) continue; out[d] = Object.assign({}, out[d] || {}, cloneJson(src[d])); } } const capped = {}; for (const k of Object.keys(out).sort().slice(-400)) capped[k] = out[k]; return capped; };

module.exports = {
  normRegion: normRegion,
  USER_SECTIONS232: USER_SECTIONS232,
  cleanUserSections232: cleanUserSections232,
  HISTORY_SECTIONS232: HISTORY_SECTIONS232,
  HISTORY_MAP_BYTE_CAP232: HISTORY_MAP_BYTE_CAP232,
  cleanHistorySections232: cleanHistorySections232,
  ACCOUNT_SECTION_FATE232: ACCOUNT_SECTION_FATE232,
  plainMap232: plainMap232,
  rescueUserSections232: rescueUserSections232,
  setStoreField: setStoreField,
  mergeDaySnapsEW: mergeDaySnapsEW,
};
