// p1-features-core6.js — канон exe↔web: validateImportBundle (isPlainObject/bundleNumOk);
// biome-ignore-all format: уплотнённое ядро (лимит 550 строк, ratchet С4); только переносы, код прежний.
// strip/cleanSettingsBackup родителя передаются аргументами, секреты не дублируются.
(function (root, factory) {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(require('./p1-features-core.js'), require('./p1-features-core5.js'));
  else root.P1FeaturesCore6 = factory(root.P1FeaturesCore, root.P1FeaturesCore5);
})(typeof self !== 'undefined' ? self : this, function (Core, Core5) {
  // biome-ignore format: компактный список (лимит 550 строк ядра)
  var isArr = Core.isArr, isInt = Core.isInt, isSafeInt = Core.isSafeInt, oKeys = Core.oKeys,
      mAbs = Core.mAbs, numIn = Core.numIn, isValidDateStr = Core.isValidDateStr,
      pctOrNull = Core.pctOrNull, validateWatchlist = Core5.validateWatchlist;
  function isPlainObject(v) {
    return !!v && typeof v === 'object' && !isArr(v);
  }
  function bundleNumOk(v) {
    return typeof v === 'number' && isFinite(v) && v >= 0;
  }
  function validateImportBundle(doc, stripBundleSecretsInner, cleanSettingsBackup) {
    // HN24-230: бросающие геттеры документа — честный отказ, не падение.
    try {
      return validateImportBundleInner(doc, stripBundleSecretsInner, cleanSettingsBackup);
    } catch (_e) {
      return { ok: false, error: 'в экспорте повреждено поле document' };
    }
  }
  function validateImportBundleInner(doc, stripBundleSecretsInner, cleanSettingsBackup) {
    function bad(field) {
      return { ok: false, error: 'в экспорте повреждено поле ' + field };
    }
    // Фронт B 2в: повторяющиеся проверки — общие хелперы (семантика та же).
    var posId = function (v) { return isSafeInt(v) && v > 0; };
    var canonAccIdTopZT = function (v) { if (posId(v)) return v; if (typeof v === 'string' && /^\d{1,16}$/.test(v.trim())) { var n = Number(v.trim()); if (posId(n)) return n; } return null; }; /* DH0906D16-ZT03 канон верхнего account как settingsBackup */
    var pctBad = function (v) { return v != null && (!bundleNumOk(v) || v > 100); };
    // П30VH02: момент боя тем же строгим календарём, что exportedAt
    // (TW04): Date.parse нормализовал 2026-02-30 в 2 марта; epoch-формы
    // LW05 целы, наивное/некалендарное — битое, а не сдвинутый день.
    var atMsVH = function (v) { if (typeof v === 'number') return isFinite(v) ? (v > 0 && v < 1e11 ? v * 1000 : v) : NaN; if (typeof v !== 'string') return NaN; var s = v.trim(); if (/^-?\d+(\.\d+)?$/.test(s)) { var n = Number(s); return isFinite(n) ? (n > 0 && n < 1e11 ? n * 1000 : n) : NaN; } var m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2}))?$/.exec(s); if (!m || !isValidDateStr(m[1]) || (m[2] != null && (+m[2] > 23 || +m[3] > 59 || (m[4] != null && +m[4] > 59))) || (m[5] && m[5] !== 'Z' && (+m[5].slice(-2) > 59 || +m[5].slice(1, 3) * 60 + +m[5].slice(-2) > (m[5][0] === '+' ? 840 : 720)))) return NaN; return Date.parse(s.replace(' ', 'T')); };
    var atBad = function (v) { var ms = atMsVH(v); return v != null && (!isFinite(ms) || ms < Date.UTC(2014, 0, 1) || ms > Date.now() + 864e5); };
    // П30VH01: канон dailyBase — зеркало cleanDailyBaseQF родителя
    // (дата не в будущем и не до эпохи Blitz, счётчики в физических
    // капах, provisional только true, region com→na): верхний раздел
    // сравнивается и применяется тем же каноном, что settingsBackup.
    var canonDailyBaseVH = function (v) { if (!isPlainObject(v) || !isValidDateStr(v.date) || v.date < '2014-01-01' || Date.parse(v.date + 'T00:00:00Z') > Date.now() + 864e5 || !isInt(v.battles) || v.battles < 0 || v.battles > 1e6) return null; var out = { date: v.date, battles: v.battles }; var aid = typeof v.accountId === 'string' && /^\d{1,16}$/.test(v.accountId.trim()) ? Number(v.accountId.trim()) : v.accountId != null ? v.accountId : v.account_id; if (posId(aid)) out.accountId = aid; var reg = typeof v.region === 'string' ? v.region.trim().toLowerCase().replace(/^com$/, 'na') : null; if (reg && ['eu', 'na', 'asia', 'ru'].indexOf(reg) !== -1) out.region = reg; ['wins', 'damage', 'survived', 'hits', 'shots', 'xp', 'frags'].forEach(function (k) { if (v[k] === null) out[k] = null; else if (isInt(v[k]) && v[k] >= 0 && v[k] <= (k === 'wins' || k === 'survived' ? v.battles : k === 'frags' ? 7 * v.battles : k === 'xp' ? 1e4 * v.battles : 5e4 * Math.max(1, v.battles))) out[k] = v[k]; }); if (v.provisional === true) out.provisional = true; return out; };
    var strBad = function (v, max) { return v != null && (typeof v !== 'string' || v.length > max); };
    var gt = function (a, b) { return a != null && b != null && a > b; };
    var wrMismatch = function (wr, wins, battles) {
      return wr != null && wins != null && battles > 0 && mAbs(wr - (100 * wins) / battles) > 0.1;
    };
    if (!doc || typeof doc !== 'object' || isArr(doc)) return { ok: false, error: 'файл — не JSON-объект' };
    // Лимит файла настроек 5 МБ — по типу файла, не по пути импорта:
    // отдельный файл настроек пакетным путём лимит не обходит.
    if (doc.kind === 'blitz-stats-settings-backup') {
      var sbBytes = 0;
      try { sbBytes = typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(JSON.stringify(doc)).length : JSON.stringify(doc).length; } catch (_e) { sbBytes = Infinity; }
      if (sbBytes > 5 * 1024 * 1024) return { ok: false, error: 'файл настроек слишком большой (больше 5 МБ)' };
    }
    // П29RP29-RP07: неизвестные верхние поля не отбрасываются молча — названы предупреждением.
    var unknownTopRP = oKeys(doc).filter(function (k) { return (doc.kind === 'blitz-stats-settings-backup' ? ['kind', 'version', 'appVersion', 'exportedAt', 'account', 'accountId', 'settings', 'session', 'sessionBattles', 'goals', 'dailyGoals', 'watchlist', 'period', 'periodMigrated221', 'customPeriod', 'mode', 'widgetLayout', 'vehiclesColumns', 'dailyBase', 'muted', 'recentN', 'celebrated', 'maxBattleDamage', 'maxBattleFrags', 'maxBattleXp', 'exportWarnings'] : ['format', 'formatVersion', 'exportedAt', 'appVersion', 'account', 'career', 'topTanks', 'battleHistory', 'snapshots', 'tankSnapshots', 'masterySnapshots', 'goals', 'dailyGoals', 'watchlist', 'playlist', 'replayFeed', 'sessionArchive', 'masteryByTank', 'achievements', 'replayArchive', 'seasonArchive', 'tracking', 'sessionTanksBase', 'vehiclesColumns', 'dailyBase', 'muted', 'recentN', 'celebrated', 'maxBattleDamage', 'maxBattleFrags', 'maxBattleXp', 'settingsBackup', 'exportWarnings', 'session', 'sessionBattles', 'dailyProgress']).indexOf(k) === -1; });
    var unknownSbRP /* ПDH0054D16-SO01: снимается до cleanSettingsBackup, иначе неизвестные поля уже вырезаны и предупреждение мертво (web+exe) */ = doc.settingsBackup && typeof doc.settingsBackup === 'object' && !isArr(doc.settingsBackup) ? oKeys(doc.settingsBackup).filter(function (k) { return ['kind', 'version', 'appVersion', 'exportedAt', 'account', 'accountId', 'settings', 'session', 'sessionBattles', 'goals', 'dailyGoals', 'watchlist', 'period', 'periodMigrated221', 'customPeriod', 'mode', 'widgetLayout', 'vehiclesColumns', 'dailyBase', 'muted', 'recentN', 'celebrated', 'maxBattleDamage', 'maxBattleFrags', 'maxBattleXp', 'exportWarnings'].indexOf(k) === -1; }) : [];
    var sbTruncWarningsZGL = []; /* DH1826D16-ZGL03 обрезки cleanSettingsBackup названы числами */
    var futureSbBattlesZBU = doc.settingsBackup && isArr(doc.settingsBackup.sessionBattles) ? doc.settingsBackup.sessionBattles.filter(function (b) { return b && b.at != null && atMsVH(b.at) > Date.now() + 864e5; }).length : doc.kind === 'blitz-stats-settings-backup' && isArr(doc.sessionBattles) ? doc.sessionBattles.filter(function (b) { return b && b.at != null && atMsVH(b.at) > Date.now() + 864e5; }).length : 0; /* DH1129D16-ZBU06 будущая дата боя названа до чистки */
    // EE02/IK14-230 (паритет web): файл «Экспорт настроек» exe — пакет только настроек: тот же settingsBackup, что лежит внутри пакета, с теми же проверками ниже.
    if (doc.kind === 'blitz-stats-settings-backup') {
      if (!cleanSettingsBackup(doc)) return bad('settingsBackup');
      doc = {
        format: 'blitz-stats-export', formatVersion: 1,
        exportedAt: doc.exportedAt, appVersion: doc.appVersion, account: null,
        settingsBackup: doc,
      };
    }
    // MAXB3-230: legacy exportStats JSON (2.1.10.28 и текущий экспорт статистики) без format — та же форма {exportedAt, account, career, topTanks, battleHistory...}; принимаем с теми же проверками ниже, включая аккаунт. Случайный JSON без этих полей по-прежнему отказ.
    var legacyExport =
      doc.format == null &&
      typeof doc.exportedAt === 'string' &&
      doc.account != null &&
      typeof doc.account === 'object' &&
      !isArr(doc.account) &&
      ('career' in doc || 'topTanks' in doc);
    if (doc.format !== 'blitz-stats-export' && !legacyExport) return {
        ok: false,
        error: 'это не файл экспорта Blitz Stats (нет format: blitz-stats-export)',
      };
    // П26DT-SX04: заявленная чужая версия отклоняется в любой форме:
    // legacy без format, но с formatVersion=99/строкой — не первая версия.
    if (doc.formatVersion != null && doc.formatVersion !== 1)
      // LC12-230: сырой formatVersion не эхоится в ошибку без границы.
      return { ok: false, error: 'неподдерживаемая версия экспорта: ' + (typeof doc.formatVersion === 'number' && isFinite(doc.formatVersion) ? doc.formatVersion : typeof doc.formatVersion), };
    if (isPlainObject(doc.account)) { var canonTopIdZT = canonAccIdTopZT(doc.account.account_id); var canonTopRegionZT = typeof doc.account.region === 'string' ? doc.account.region.trim().toLowerCase().replace(/^com$/, 'na') : doc.account.region; doc = Object.assign({}, doc, { account: Object.assign({}, doc.account, canonTopIdZT != null ? { account_id: canonTopIdZT } : {}, typeof doc.account.region === 'string' ? { region: canonTopRegionZT } : {}, { nickname: typeof doc.account.nickname === 'string' && doc.account.nickname.trim() ? doc.account.nickname.normalize('NFC') : null }) }); /* ПDH1546D16-ZEY01/ZEY02 ник каноном NFC, пустой — null */ } /* DH0906D16-ZT03 вход не мутируется, невалидное отклонят проверки ниже */
    if (isArr(doc.watchlist)) { var seenTopWatchNameZEY = /* @__PURE__ */ new Set(); doc = Object.assign({}, doc, { watchlist: doc.watchlist.map(function (w) { if (!w || typeof w !== 'object' || isArr(w)) return w; var outW = Object.assign({}, w); if (typeof outW.nickname === 'string') outW.nickname = outW.nickname.normalize('NFC'); if (typeof outW.region === 'string') outW.region = outW.region.trim().toLowerCase().replace(/^com$/, 'na'); return outW; }).filter(function (w) { var nameKeyZEY = w && typeof w.nickname === 'string' && w.nickname.trim() ? (w.region || '') + ':' + w.nickname.trim().normalize('NFC').toLowerCase() : null; if (nameKeyZEY && seenTopWatchNameZEY.has(nameKeyZEY)) { sbTruncWarningsZGL.push('watchlist: дубль записи по нику отброшен при импорте, оставлена одна запись'); return false; } if (nameKeyZEY) seenTopWatchNameZEY.add(nameKeyZEY); return true; }) }); } /* ПDH1546D16-ZEY02 верхний watchlist тем же NFC-дедупом, что settingsBackup: одна запись, не дубль и не отказ */
    // Алиас-ключи баз танков канонизируются на импорте тем же правилом,
    // что на экспорте: большая запись побеждает, конфликт, чужая строка
    // и битый ключ названы предупреждением, сирот-алиасов не остаётся.
    var canonTankMapImp = function (map, label) { var out = {}; var droppedImp = 0; var ownerImp = doc.account && doc.account.account_id != null ? canonAccIdTopZT(doc.account.account_id) : doc.settingsBackup && doc.settingsBackup.account ? canonAccIdTopZT(doc.settingsBackup.account.account_id) : null; var regionImp = doc.account && typeof doc.account.region === 'string' ? doc.account.region.trim().toLowerCase().replace(/^com$/, 'na') : null; var scoreImp = function (v) { var best = -Infinity; ['battles', 'b', 'wins', 'w', 'damage', 'd'].forEach(function (k) { if (typeof v[k] === 'number' && isFinite(v[k]) && v[k] > best) best = v[k]; }); return best; }; var canonImp = function (v) { if (isArr(v)) return '[' + v.map(canonImp).join(',') + ']'; if (v && typeof v === 'object') return '{' + oKeys(v).sort().map(function (k) { return JSON.stringify(k) + ':' + canonImp(v[k]); }).join(',') + '}'; return JSON.stringify(v); }; oKeys(map).forEach(function (k) { var row = map[k]; var t = String(k).trim(); var id = null; if (/^[+]?(?:0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|\d+(?:\.(?:0|00|0{4,}))?)$/.test(t)) { var bn = BigInt(t.replace(/^[+]/, '').replace(/\.0+$/, '')); if (bn > 0n && bn <= BigInt(Number.MAX_SAFE_INTEGER)) id = bn.toString(); } if (!id || !isPlainObject(row)) { droppedImp += 1; return; } var rids = [row.accountId, row.account_id, row.ownerAccountId, row.owner_account_id].filter(function (v) { return v != null && v !== ''; }); var rreg = typeof row.region === 'string' && row.region.trim() ? row.region.trim().toLowerCase().replace(/^com$/, 'na') : null; if (rids.some(function (v) { return ownerImp == null || canonAccIdTopZT(v) !== ownerImp; }) || (rreg && (['eu', 'na', 'asia', 'ru'].indexOf(rreg) === -1 || (regionImp && rreg !== regionImp)))) { droppedImp += 1; return; } if (!Object.prototype.hasOwnProperty.call(out, id)) { out[id] = row; return; } if (canonImp(out[id]) === canonImp(row)) { droppedImp += 1; return; } sbTruncWarningsZGL.push(label + ': конфликт алиас-ключей танка ' + id + ', оставлена большая запись, меньшая отброшена'); var sa = scoreImp(out[id]); var sb2 = scoreImp(row); if (sb2 > sa || (sb2 === sa && canonImp(row) < canonImp(out[id]))) out[id] = row; }); var keysImp = oKeys(out); if (keysImp.length > 1000) { sbTruncWarningsZGL.push(label + ': база танков обрезана до 1000 из ' + keysImp.length); var cappedImp = {}; keysImp.slice(0, 1000).forEach(function (k) { cappedImp[k] = out[k]; }); out = cappedImp; } if (droppedImp) sbTruncWarningsZGL.push(label + ': отброшено битых/чужих/дублирующихся записей ' + droppedImp); return out; };
    if (isPlainObject(doc.sessionTanksBase) && isPlainObject(doc.sessionTanksBase.tanks)) doc = Object.assign({}, doc, { sessionTanksBase: Object.assign({}, doc.sessionTanksBase, { tanks: canonTankMapImp(doc.sessionTanksBase.tanks, 'sessionTanksBase.tanks') }) });
    if (isPlainObject(doc.tracking)) { var trImp = Object.assign({}, doc.tracking); ['baseTanks', 'tanks', 'meta'].forEach(function (k) { if (isPlainObject(trImp[k])) trImp[k] = canonTankMapImp(trImp[k], 'tracking.' + k); }); if (trImp.rows != null) { if (!isArr(trImp.rows) || trImp.rows.length > 5000) return bad('tracking.rows'); var seenRowImp = /* @__PURE__ */ new Set(); var ownerRowImp = doc.account && doc.account.account_id != null ? canonAccIdTopZT(doc.account.account_id) : doc.settingsBackup && doc.settingsBackup.account ? canonAccIdTopZT(doc.settingsBackup.account.account_id) : null; var regionRowImp = doc.account && typeof doc.account.region === 'string' ? doc.account.region.trim().toLowerCase().replace(/^com$/, 'na') : null; for (var tri = 0; tri < trImp.rows.length; tri++) { var trowImp = trImp.rows[tri]; if (!isPlainObject(trowImp)) return bad('tracking.rows[' + tri + ']'); var tidImp = typeof trowImp.tankId === 'string' && /^\d{1,16}$/.test(trowImp.tankId.trim()) ? Number(trowImp.tankId.trim()) : trowImp.tankId; if (!posId(tidImp)) return bad('tracking.rows[' + tri + '].tankId'); if (seenRowImp.has(tidImp)) return bad('tracking.rows[' + tri + '].duplicate'); seenRowImp.add(tidImp); if (!isInt(trowImp.battles) || trowImp.battles < 0 || trowImp.battles > 1e6 || !isInt(trowImp.wins) || trowImp.wins < 0 || trowImp.wins > trowImp.battles) return bad('tracking.rows[' + tri + ']'); if (trowImp.damage != null && (!isInt(trowImp.damage) || trowImp.damage < 0 || trowImp.damage > 5e4 * trowImp.battles)) return bad('tracking.rows[' + tri + '].damage'); var ridsRow = [trowImp.accountId, trowImp.account_id, trowImp.ownerAccountId, trowImp.owner_account_id].filter(function (v) { return v != null && v !== ''; }); var rregRow = typeof trowImp.region === 'string' && trowImp.region.trim() ? trowImp.region.trim().toLowerCase().replace(/^com$/, 'na') : null; if (ridsRow.some(function (v) { return ownerRowImp == null || canonAccIdTopZT(v) !== ownerRowImp; }) || (rregRow && (['eu', 'na', 'asia', 'ru'].indexOf(rregRow) === -1 || (regionRowImp && rregRow !== regionRowImp)))) return bad('tracking.rows[' + tri + '].accountId'); } if (trImp.rows.length) sbTruncWarningsZGL.push('tracking.rows: строки трекинга не восстанавливаются при импорте (восстанавливается база), строк в файле ' + trImp.rows.length); } doc = Object.assign({}, doc, { tracking: trImp }); }
    // DH2304-AO1: пакет с данными аккаунта без account — чужой/анонимный, импорт поверх своего запрещён; пакет только настроек применим.
    // DH1429-IN01: любая аккаунтная коллекция без account — чужой пакет.
    var hasAccountData = ['career','topTanks','battleHistory','snapshots','tankSnapshots','masterySnapshots','goals','dailyGoals','watchlist','playlist','replayFeed','sessionArchive','replayArchive','seasonArchive','masteryByTank','achievements','session','sessionBattles','tracking','dailyProgress','sessionTanksBase','dailyBase','celebrated','maxBattleDamage','maxBattleFrags','maxBattleXp'] /* П29QF29 аккаунтные разделы без account не импортируются */.some(function (k) {
      var v = doc[k]; return v != null && (isArr(v) ? v.length > 0 : isPlainObject(v) ? oKeys(v).length > 0 : true); });
    if (doc.account == null && hasAccountData) return {
        ok: false,
        error:
          'в файле нет аккаунта, но есть статистика — импорт отклонён, чтобы не затереть чужие данные',
      };
    if (!('career' in doc) && !('topTanks' in doc) && !doc.settingsBackup) return bad('career/topTanks');
    // DH2304-AO4: настройки чистятся (длинные строки режутся) до скана.
    var futureSettingsWarningZBK04 = null;
    if (doc.settingsBackup != null) {
      var sbRawZGL = doc.settingsBackup;
      if (isPlainObject(sbRawZGL)) { var rawOwnerZGL = (sbRawZGL.account && sbRawZGL.account.account_id != null ? sbRawZGL.account.account_id : doc.account && doc.account.account_id); var rawRegionZGL = String((sbRawZGL.account && sbRawZGL.account.region) || (doc.account && doc.account.region) || '').trim().toLowerCase().replace(/^com$/, 'na') || null; var rawAlienZGL = function (row) { if (!isPlainObject(row)) return false; return [row.accountId, row.account_id, row.ownerAccountId, row.owner_account_id].some(function (v) { return v != null && v !== '' && String(v).trim().replace(/^0+(?=\d)/, '') !== String(rawOwnerZGL == null ? '' : rawOwnerZGL).trim().replace(/^0+(?=\d)/, ''); }) || [row.region, row.ownerRegion, row.owner_region].some(function (v) { var r = typeof v === 'string' && v.trim() ? v.trim().toLowerCase().replace(/^com$/, 'na') : null; return v != null && String(v).trim() !== '' && (['eu', 'na', 'asia', 'ru'].indexOf(r) === -1 || (rawRegionZGL && r !== rawRegionZGL)); }); }; if (rawAlienZGL(sbRawZGL.dailyGoals)) return bad('settingsBackup.dailyGoals.accountId'); if (rawAlienZGL(sbRawZGL.session)) return bad('settingsBackup.session.accountId'); } /* DH1826D16-ZGL01 сырьё до clean: clean срезает метку владельца dailyGoals/session */
      if (isPlainObject(sbRawZGL) && isArr(sbRawZGL.goals)) { var seenSbGoalImp = /* @__PURE__ */ new Set(); for (var sgi0 = 0; sgi0 < sbRawZGL.goals.length; sgi0++) { var sg0 = sbRawZGL.goals[sgi0]; var sgId0 = sg0 && typeof sg0 === 'object' && !isArr(sg0) && typeof sg0.id === 'string' ? sg0.id.trim() : null; if (sgId0) { if (seenSbGoalImp.has(sgId0)) return bad('settingsBackup.goals[' + sgi0 + '].duplicate'); seenSbGoalImp.add(sgId0); } } }
      var cleanedSettings = cleanSettingsBackup(doc.settingsBackup);
      if (cleanedSettings && isPlainObject(sbRawZGL)) { [['watchlist', 10], ['goals', 50], ['sessionBattles', 5000], ['exportWarnings', 50], ['vehiclesColumns', 24]].forEach(function (pairZGL) { var rawZGL = sbRawZGL[pairZGL[0]]; var keptZGL = cleanedSettings[pairZGL[0]]; if (isArr(rawZGL) && rawZGL.length > pairZGL[1] && isArr(keptZGL) && keptZGL.length < rawZGL.length) sbTruncWarningsZGL.push('settingsBackup.' + pairZGL[0] + ': записей ' + rawZGL.length + ', осталось ' + keptZGL.length + ' (кап ' + pairZGL[1] + '), лишние отброшены'); }); if (isPlainObject(sbRawZGL.celebrated) && oKeys(sbRawZGL.celebrated).length > 300 && isPlainObject(cleanedSettings.celebrated) && oKeys(cleanedSettings.celebrated).length < oKeys(sbRawZGL.celebrated).length) sbTruncWarningsZGL.push('settingsBackup.celebrated: записей ' + oKeys(sbRawZGL.celebrated).length + ', осталось ' + oKeys(cleanedSettings.celebrated).length + ' (кап 300), лишние отброшены'); } /* DH1826D16-ZGL03 */
      if (!cleanedSettings) {
        var sbRawZBK04 = doc.settingsBackup;
        var futureSbZBK04 = isPlainObject(sbRawZBK04) && sbRawZBK04.kind === 'blitz-stats-settings-backup' && Number.isSafeInteger(sbRawZBK04.version) && sbRawZBK04.version > 1 && ('career' in doc || 'topTanks' in doc);
        if (!futureSbZBK04) return bad('settingsBackup'); // битый settingsBackup — отказ, не молчаливая потеря
        futureSettingsWarningZBK04 = 'settingsBackup более новой версии (' + sbRawZBK04.version + ') пропущен: статистика импортируется без настроек из файла';
        doc = Object.assign({}, doc, { settingsBackup: null }); /* DH1054D16-ZBK04 необязательный раздел будущего не отклоняет валидную статистику пакета */
      } else doc = Object.assign({}, doc, { settingsBackup: cleanedSettings });
    }
    // П24BG-MT02: коллекции внутри settingsBackup валидируются по полям,
    // как топ-коллекции пакета, а не проходят молча до применения.
    if (doc.settingsBackup != null) {
      var sbv = doc.settingsBackup;
      // П27FT-WI02: идентичность сравнивается каноническим ключом
      // (123 = «00123»), невалидный тип id внутри пакета — отказ, а не
      // совпадение через String([123]) === '123'.
      const canonAccId = (v) => { if (posId(v)) return v; if (typeof v === 'string' && /^\d{1,16}$/.test(v.trim())) { const n = Number(v.trim()); if (posId(n)) return n; } return null; };
      if (sbv.account != null && sbv.account.account_id != null && canonAccId(sbv.account.account_id) == null) return bad('settingsBackup.account');
      if (sbv.account != null && doc.account != null && sbv.account.account_id != null && canonAccId(sbv.account.account_id) !== canonAccId(doc.account.account_id)) return bad('settingsBackup.account'); // П24BG-MT01
      // П26DT-SX03: идентичность внутри пакета едина по id И региону
      // (com канонизируется в na): чужой регион settingsBackup при том
      // же id отклоняется до применения, а не применяется на свежем store.
      var canonRegion = function (r) { return typeof r === 'string' && r.trim() ? r.trim().toLowerCase().replace(/^com$/, 'na') : null; };
      var sbRegion = sbv.account ? canonRegion(sbv.account.region) : null;
      var topRegion = doc.account ? canonRegion(doc.account.region) : null;
      if (sbRegion && topRegion && sbRegion !== topRegion) return bad('settingsBackup.account.region');
      var setIdZIB = sbv.settings && typeof sbv.settings === 'object' ? sbv.settings : null; var accNickZIB = (sbv.account && typeof sbv.account.nickname === 'string' && sbv.account.nickname.trim()) || (doc.account && typeof doc.account.nickname === 'string' && doc.account.nickname.trim()) || null; var accRegZIB = sbRegion || topRegion;
      if (setIdZIB && typeof setIdZIB.nickname === 'string' && setIdZIB.nickname.trim() && accNickZIB && setIdZIB.nickname.trim().normalize('NFC').toLowerCase() !== accNickZIB.trim().normalize('NFC').toLowerCase()) { delete setIdZIB.nickname; sbTruncWarningsZGL.push('settingsBackup.settings.nickname: ник не совпадает с аккаунтом пакета, пропущен'); } /* ПDH2009D16-ZIB05 чужая идентичность внутри settings названа и не применяется */
      if (setIdZIB && typeof setIdZIB.region === 'string' && setIdZIB.region.trim() && accRegZIB && canonRegion(setIdZIB.region) !== accRegZIB) { delete setIdZIB.region; sbTruncWarningsZGL.push('settingsBackup.settings.region: регион не совпадает с аккаунтом пакета, пропущен'); } /* ПDH2009D16-ZIB05 */
      // П26DT-SX02: дублированные разделы пакета не расходятся молча:
      // верх и settingsBackup с разным содержимым одного раздела —
      // отказ (приоритет exe/web противоположный давал разную сессию).
      var canonDup = function (v) { if (isArr(v)) return '[' + v.map(canonDup).sort().join(',') + ']'; if (v && typeof v === 'object') return '{' + oKeys(v).sort().map(function (k) { return JSON.stringify(k) + ':' + canonDup(v[k]); }).join(',') + '}'; return JSON.stringify(v); };
      var dupSections = ['session', 'sessionBattles', 'goals', 'dailyGoals', 'watchlist', 'vehiclesColumns', 'dailyBase', 'muted', 'recentN', 'celebrated', 'maxBattleDamage', 'maxBattleFrags', 'maxBattleXp']; // П29QF29
      // П30VH01/VH03: дубли сравниваются каноном раздела (dailyBase —
      // cleanDailyBaseQF, goals — id после trim), не сырым верхом против
      // очищенного низа: идентичная форма store не duplicate-divergent.
      var canonDupSectionVH = function (k, v) { if (k === 'dailyBase') return canonDailyBaseVH(v) || v; if (k === 'goals' && isArr(v)) return v.map(function (g) { return g && typeof g === 'object' && !isArr(g) && typeof g.id === 'string' ? Object.assign({}, g, { id: g.id.trim() }) : g; }); return v; };
      for (var dsi = 0; dsi < dupSections.length; dsi++) {
        var dsk = dupSections[dsi];
        if (dsk in doc && dsk in sbv && canonDup(canonDupSectionVH(dsk, doc[dsk])) !== canonDup(canonDupSectionVH(dsk, sbv[dsk])))
          return bad('settingsBackup.' + dsk + '.duplicate-divergent');
      }
      var sbOwnerIdMG = canonAccId(sbv.account && sbv.account.account_id) != null ? canonAccId(sbv.account.account_id) : canonAccId(doc.account && doc.account.account_id); var sbOwnerRegionMG = sbRegion || topRegion; // П28MG28-MG01 владелец боёв сессии пакета
      var alienSbZGL = function (row) { if (!isPlainObject(row)) return false; var idsZGL = [row.accountId, row.account_id, row.ownerAccountId, row.owner_account_id].filter(function (v) { return v != null && v !== ''; }); if (idsZGL.some(function (v) { return canonAccId(v) == null || sbOwnerIdMG == null || canonAccId(v) !== sbOwnerIdMG; })) return true; return [row.region, row.ownerRegion, row.owner_region].some(function (v) { var rZGL = canonRegion(v); return v != null && String(v).trim() !== '' && (['eu', 'na', 'asia', 'ru'].indexOf(rZGL) === -1 || (sbOwnerRegionMG && rZGL !== sbOwnerRegionMG)); }); }; /* DH1826D16-ZGL01 владелец строк settingsBackup — пара ID+регион, как верхний раздел */
      if (alienSbZGL(sbv.session)) return bad('settingsBackup.session.accountId'); /* DH1826D16-ZGL01 */
      if (sbv.session != null && (!isPlainObject(sbv.session) || !['startedAt','baseBattles','baseDamage','baseWins','battles','damage','wins','gameDay','accountId','region','tankId','tank','baseFrags','baseXp','frags','xp','draws','baseDraws','losses','baseLosses'].some(function (k) { return sbv.session[k] != null; }))) return bad('settingsBackup.session'); /* DH2229D16-ZJT08 sweep сессии копии настроек */
      if (alienSbZGL(sbv.dailyGoals)) return bad('settingsBackup.dailyGoals.accountId'); /* DH1826D16-ZGL01 */
      var sbBattles = isArr(sbv.sessionBattles) ? sbv.sessionBattles : [];
      var sbSeen = /* @__PURE__ */ new Set();
      for (var sbi2 = 0; sbi2 < sbBattles.length; sbi2++) {
        var sbb = sbBattles[sbi2];
        if (isPlainObject(sbb)) { var sbbOwnerMG = sbb.accountId != null ? sbb.accountId : sbb.account_id; if (sbbOwnerMG != null && (canonAccId(sbbOwnerMG) == null || canonAccId(sbbOwnerMG) !== sbOwnerIdMG)) return bad('settingsBackup.sessionBattles[' + sbi2 + '].accountId'); if (sbb.region != null && (['eu', 'na', 'asia', 'ru'].indexOf(canonRegion(sbb.region)) === -1 || (sbOwnerRegionMG && canonRegion(sbb.region) !== sbOwnerRegionMG))) return bad('settingsBackup.sessionBattles[' + sbi2 + '].region'); } // П28MG28-MG01
        if (!isPlainObject(sbb) || !isInt(sbb.damage) || sbb.damage < 0 || sbb.damage > 1e5) return bad('settingsBackup.sessionBattles[' + sbi2 + '].damage'); // DH2219-PU12 целый урон
        if (sbb.win != null && typeof sbb.win !== 'boolean') return bad('settingsBackup.sessionBattles[' + sbi2 + '].win');
        if (atBad(sbb.at)) return bad('settingsBackup.sessionBattles[' + sbi2 + '].at');
        if (strBad(sbb.tank, 64) || strBad(sbb.recordId, 64)) return bad('settingsBackup.sessionBattles[' + sbi2 + ']');
        if (sbb.tankId != null && !posId(sbb.tankId)) return bad('settingsBackup.sessionBattles[' + sbi2 + '].tankId');
        if ((sbb.frags != null && !(isInt(sbb.frags) && sbb.frags >= 0 && sbb.frags <= 7)) || (sbb.xp != null && !(isInt(sbb.xp) && sbb.xp >= 0 && sbb.xp <= 2e4)) || (sbb.credits != null && !(isInt(sbb.credits) && sbb.credits >= 0 && sbb.credits <= 5e5))) return bad('settingsBackup.sessionBattles[' + sbi2 + ']');
        var sbKeysLT = [sbb.recordId ? 'r' + String(sbb.recordId).replace(/^0+(?=\d+$)/, '') : null, sbb.arenaId != null && sbb.arenaId !== '' ? 'a' + String(sbb.arenaId).trim().replace(/^0+(?=\d+$)/, '') : null, sbb.id != null && sbb.id !== '' ? 'i' + String(sbb.id).trim().replace(/^0+(?=\d+$)/, '') : null].filter(Boolean); for (var sbkLT = 0; sbkLT < sbKeysLT.length; sbkLT++) { if (sbSeen.has(sbKeysLT[sbkLT])) return bad('settingsBackup.sessionBattles[' + sbi2 + '].duplicate'); } sbKeysLT.forEach(function (k) { sbSeen.add(k); }); // П28LT28-LW04 дубль по arenaId/id в settingsBackup — тот же один бой
      }
      var sbGoals = isArr(sbv.goals) ? sbv.goals : [];
      for (var sgi = 0; sgi < sbGoals.length; sgi++) {
        var sg = sbGoals[sgi];
        if (alienSbZGL(sg)) return bad('settingsBackup.goals[' + sgi + '].accountId'); /* DH1826D16-ZGL01 чужая цель не становится своей */
        if (!isPlainObject(sg) || typeof sg.id !== 'string' || !/^[A-Za-z0-9._-]+$/.test(sg.id.trim()) || sg.id.length > 64) return bad('settingsBackup.goals[' + sgi + '].id');
        // П24BH-MY03: заголовок из управляющих/bidi знаков — не цель.
        // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие/bidi символы вырезаются/запрещены намеренно (санитайзер)
        if (sg.title != null && (typeof sg.title !== 'string' || (sg.title.length > 240 || Array.from(sg.title).length > 120) || /* П28OP28-OP02 */ /[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/.test(sg.title) || !sg.title.trim())) return bad('settingsBackup.goals[' + sgi + '].title');
        // П24BH-MY02: метрика регистронезависима, как при создании.
        var sgMetric = typeof sg.metric === 'string' ? ({ avgdamage: 'avgDamage', winrate: 'winrate', survival: 'survival', accuracy: 'accuracy', battles: 'battles' })[sg.metric.trim().toLowerCase()] : undefined;
        if (sg.metric != null && !sgMetric) return bad('settingsBackup.goals[' + sgi + '].metric');
        var sbCap = sgMetric === 'battles' ? 1e6 : sgMetric === 'avgDamage' ? 2e4 : sgMetric ? 100 : 1e6;
        if (typeof sg.target !== 'number' || !isFinite(sg.target) || sg.target <= 0 || sg.target > sbCap) return bad('settingsBackup.goals[' + sgi + '].target');
        if (sgMetric === 'battles' && !isInt(sg.target)) return bad('settingsBackup.goals[' + sgi + '].target');
      }
      if (isArr(sbv.watchlist)) {
        var sbWatchBad = validateWatchlist({ watchlist: sbv.watchlist }, bad);
        if (sbWatchBad) return sbWatchBad;
      }
    }
    var scanStack = [doc];
    var scanNodes = 0;
    while (scanStack.length) {
      var cur = scanStack.pop();
      if (++scanNodes > 2e6) return bad('size');
      if (typeof cur === 'string') {
        if (cur.length > 16384) return bad('string-too-long');
      } else if (cur && typeof cur === 'object') {
        var vals = isArr(cur) ? cur : Object.values(cur);
        for (var vi = 0; vi < vals.length; vi++) scanStack.push(vals[vi]);
      }
    }
    if (doc.appVersion != null && typeof doc.appVersion !== 'string') return bad('appVersion');
    if (doc.exportedAt != null) {
      // П26EB-230 (TW04): Date.parse нормализует 2026-02-30 в 2 марта —
      // календарная дата и время проверяются строго, как даты снимков.
      var expMatch = typeof doc.exportedAt === 'string' ? doc.exportedAt.trim().match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2}))?$/) : null;
      if (typeof doc.exportedAt === 'string' && (!expMatch || !isValidDateStr(expMatch[1]) || (expMatch[2] != null && (+expMatch[2] > 23 || +expMatch[3] > 59 || (expMatch[4] != null && +expMatch[4] > 59))) || (expMatch[5] && expMatch[5] !== 'Z' && (+expMatch[5].slice(-2) > 59 || +expMatch[5].slice(1, 3) * 60 + +expMatch[5].slice(-2) > (expMatch[5][0] === '+' ? 840 : 720))))) return bad('exportedAt'); // П28KY28-LB06 exportedAt — строгий момент с зоной -12:00..+14:00, не locale/наивное
      var exportedMs = typeof doc.exportedAt === 'string' ? Date.parse(doc.exportedAt) : NaN;
      if (!isFinite(exportedMs) || exportedMs > Date.now() + 864e5 || exportedMs < Date.UTC(2000, 0, 1)) return bad('exportedAt'); // П24AX-LT11: древняя дата — битая, как в импорте настроек
    }
    if (doc.account != null) {
      if (!isPlainObject(doc.account)) return bad('account');
      // LC11-230: unsafe-int account_id округляется в чужой аккаунт.
      if (!posId(doc.account.account_id)) return bad('account.account_id');
      if (
        (doc.account.nickname != null && typeof doc.account.nickname !== 'string') ||
        (typeof doc.account.nickname === 'string' && doc.account.nickname.trim() !== '' && (
        (doc.account.nickname.length > 128 || Array.from(doc.account.nickname).length > 64) || /* П28OP28-OP02 кап ника в кодовых точках, как экспорт */
        // biome-ignore lint/suspicious/noControlCharactersInRegex: ник без управляющих символов — намеренная проверка
        /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(doc.account.nickname) ||
        /^(?:[\s\ufeff\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069]|[\ufe00-\ufe0f]|\u{E0001}|[\u{E0020}-\u{E007F}]|[\u{E0100}-\u{E01EF}])*[=+\-@|%\uff1d\uff0b\uff0d\uff20\uff5c\uff05\u2212]/u.test(doc.account.nickname))) /* DH1419D16-ZDX03 полноширинный формульный префикс ника */ // MAXR2-T7 + П23U-BF2: ник — не формула, невидимки/% её не прячут; ПDH1546D16-ZEY01 отсутствующий ник при валидном id — не битый пакет, ник null
      )
        return bad('account.nickname');
      if (
        doc.account.region != null &&
        ['eu', 'na', 'asia', 'ru', 'com'].indexOf(doc.account.region) === -1 // LC07-230
      )
        return bad('account.region');
    }
    // П25DB-RE03: чужая идентичность внутри карьеры, топа, истории и
    // снимков отклоняется, как уже в архивах и достижениях (alienRow).
    var ownerAccEarlyZCM = doc.account || (doc.settingsBackup && doc.settingsBackup.account) || null; var ownerIdEarly = ownerAccEarlyZCM ? canonAccIdTopZT(ownerAccEarlyZCM.account_id) : null; /* DH0906D16-ZT03 */ /* ПDH1224D16-ZCM01 владелец разделов settingsBackup — его account, когда верхнего нет (файл настроек) */
    var ownerRegionEarlyNS = ownerAccEarlyZCM && typeof ownerAccEarlyZCM.region === 'string' ? ownerAccEarlyZCM.region.trim().toLowerCase().replace(/^com$/, 'na') : null; var alienEarly = function (row) { if (!row || typeof row !== 'object' || isArr(row)) return false; var rids = [row.accountId, row.account_id, row.ownerAccountId, row.owner_account_id].filter(function (v) { return v != null && v !== ''; }); if (rids.some(function (v) { return canonAccIdTopZT(v) == null || ownerIdEarly == null || canonAccIdTopZT(v) !== ownerIdEarly; })) return true; return [row.region, row.ownerRegion, row.owner_region].some(function (v) { var rreg = typeof v === 'string' ? v.trim().toLowerCase().replace(/^com$/, 'na') : null; return v != null && String(v).trim() !== '' && (['eu', 'na', 'asia', 'ru'].indexOf(rreg) === -1 || (ownerRegionEarlyNS && rreg !== ownerRegionEarlyNS)); }); }; // П28NS28-NS02 импорт: владелец раздела/строки — пара ID+регион
    if (alienEarly(doc.career)) return bad('career.accountId');
    var alienArrays = ['topTanks', 'battleHistory'];
    for (var aai = 0; aai < alienArrays.length; aai++) { var arows2 = isArr(doc[alienArrays[aai]]) ? doc[alienArrays[aai]] : []; for (var aaj = 0; aaj < arows2.length; aaj++) if (alienEarly(arows2[aaj])) return bad(alienArrays[aai] + '[' + aaj + '].accountId'); }
    if (isPlainObject(doc.snapshots)) { var snapKeysAlien = oKeys(doc.snapshots); for (var aki = 0; aki < snapKeysAlien.length; aki++) if (alienEarly(doc.snapshots[snapKeysAlien[aki]])) return bad('snapshots.' + snapKeysAlien[aki] + '.accountId'); }
    // biome-ignore format: компактный список (лимит 550 строк ядра)
    var objectFields = ['career', 'snapshots', 'tankSnapshots', 'masterySnapshots', 'dailyGoals', 'playlist', 'masteryByTank', 'achievements',]; // DH2304-AO6
    for (var oi = 0; oi < objectFields.length; oi++) {
      var of = objectFields[oi];
      if (doc[of] != null && !isPlainObject(doc[of])) return bad(of);
    }
    // LC06/CK05-230 (паритет desktop): career:null без topTanks — пустой
    // бандл, не импорт; собственный экспорт career:null+topTanks валиден.
    if ('career' in doc && doc.career == null && !('topTanks' in doc)) return bad('career');
    if (isPlainObject(doc.career) && !oKeys(doc.career).length) return bad('career'); if (isPlainObject(doc.dailyGoals) && !oKeys(doc.dailyGoals).length) return bad('dailyGoals'); // П24AX-LT11
    // biome-ignore format: компактный список (лимит 550 строк ядра)
    // DH2304-AO6/MAXR2-T7: [лимит записей, кап размера строки] одним объектом.
    var arrayLimits = { topTanks: [1e3, 4096], battleHistory: [5e4, 4096], goals: [50, 2048], watchlist: [10, 2048], replayFeed: [5e3, 16384], sessionArchive: [500, 16384], replayArchive: [5e3, 16384], seasonArchive: [500, 4096] };
    var arrayFields = oKeys(arrayLimits);
    for (var ai = 0; ai < arrayFields.length; ai++) {
      var af = arrayFields[ai];
      if (doc[af] == null) continue;
      if (!isArr(doc[af])) return bad(af);
      if (doc[af].length > arrayLimits[af][0]) return {
          ok: false,
          error:
            'в экспорте слишком много записей ' + af + ' (' + doc[af].length + '), импорт отклонён',
        };
      for (var ei = 0; ei < doc[af].length; ei++) {
        if (!isPlainObject(doc[af][ei])) return bad(af + '[' + ei + ']');
      }
    }
    var capped = function (v, hi) {
      return v == null || numIn(v, 0, hi) != null;
    };
    var intIn = function (v, lo, hi) {
      return v == null || (isInt(v) && v >= lo && v <= hi);
    };
    if (isPlainObject(doc.career)) {
      var c = doc.career;
      // Фронт B 2в: отдельный careerNums-цикл убран — его поля подмножество
      // careerInts ниже, а intIn (целое >=0) строже bundleNumOk.
      // biome-ignore format: компактный список (лимит 550 строк ядра)
      var careerInts = ['battles', 'wins', 'losses', 'regularBattles', 'totalBattles', 'ratedBattles',
        'ratedWins', 'tournamentBattles', 'frags', 'xp', 'damageDealt',];
      for (var cii = 0; cii < careerInts.length; cii++) {
        if (!intIn(c[careerInts[cii]], 0, 1e11)) return bad('career.' + careerInts[cii]);
      }
      if (gt(c.regularBattles, c.totalBattles)) return bad('career.totalBattles');
      if (gt(c.ratedBattles, c.totalBattles)) return bad('career.ratedBattles');
      if (gt(c.tournamentBattles, c.totalBattles)) return bad('career.tournamentBattles');
      if (!capped(c.wn8, 1e4)) return bad('career.wn8');
      if (!capped(c.avgXp, 1e4)) return bad('career.avgXp');
      if (!capped(c.ratedAvgDamage, (c.ratedBattles > 0 ? Math.max(2e4, 5e4 / c.ratedBattles) : c.ratedBattles === 0 ? 0 : 5e4))) return bad('career.ratedAvgDamage'); // П28OC28DH-OC03 динамический кап среднего
      if (!capped(c.avgDamage, ((c.regularBattles != null ? c.regularBattles : c.battles != null ? c.battles : c.totalBattles) > 0 ? Math.max(2e4, 5e4 / (c.regularBattles != null ? c.regularBattles : c.battles != null ? c.battles : c.totalBattles)) : (c.regularBattles != null ? c.regularBattles : c.battles != null ? c.battles : c.totalBattles) === 0 ? 0 : 5e4))) return bad('career.avgDamage');
      if (!capped(c.battles, 1e6) || !capped(c.totalBattles, 1e6)) return bad('career.battles');
      // LC12-230: кап не только battles/total — regular/rated/tournament тоже.
      if (!capped(c.regularBattles, 1e6) || !capped(c.ratedBattles, 1e6) || !capped(c.tournamentBattles, 1e6)) return bad('career.battles');
      // LC08-230: 0 боёв — винрейта 100% не существует.
      if ((c.battles === 0 || c.regularBattles === 0) && typeof c.winrate === 'number' && c.winrate > 0) return bad('career.winrate');
      if (c.ratedBattles === 0 && typeof c.ratedWinrate === 'number' && c.ratedWinrate > 0) return bad('career.ratedWinrate');
      var pctFields = ['winrate', 'ratedWinrate', 'hitRate', 'survival', 'accuracy'];
      for (var pi = 0; pi < pctFields.length; pi++) {
        var pf = pctFields[pi];
        if (pctBad(c[pf])) return bad('career.' + pf);
      }
      // П26EB-230 (TW03): totalBattles — тоже бои карьеры: wins/losses
      // больше total при отсутствии battles/regular невозможны.
      var careerBattles = c.battles != null ? c.battles : c.regularBattles != null ? c.regularBattles : c.totalBattles;
      if (gt(c.wins, c.totalBattles)) return bad('career.wins');
      if (gt(c.losses, c.totalBattles)) return bad('career.losses');
      if (gt(c.wins, careerBattles)) return bad('career.wins');
      if (gt(c.losses, careerBattles)) return bad('career.losses');
      if (careerBattles != null && c.wins != null && c.losses != null && c.wins + c.losses > careerBattles) return bad('career.losses');
      if (gt(c.ratedWins, c.ratedBattles)) return bad('career.ratedWins');
      if (careerBattles != null && c.frags != null && c.frags > 14 * careerBattles /* DH1746D16-ZFZ01 */) return bad('career.frags');
      if (careerBattles != null && c.damageDealt != null && c.damageDealt > (careerBattles > 0 ? Math.max(2e4 * careerBattles, 5e4) : careerBattles === 0 ? 0 : 2e4)) return bad('career.damageDealt');
      // ПMD2-230: career xp — кап на бой, как в снимках.
      if (careerBattles != null && c.xp != null && c.xp > 1e4 * careerBattles /* DH1746D16-ZFZ04 */) return bad('career.xp');
      if (wrMismatch(c.winrate, c.wins, careerBattles)) return bad('career.winrate');
      if (wrMismatch(c.ratedWinrate, c.ratedWins, c.ratedBattles)) return bad('career.ratedWinrate');
    }
    // ПMD2-230: дата снимка — не будущее (локальный сегодня, DH0859D16-ZP03) и не до эпохи Blitz.
    var snapDateOk = function (d) {
      if (!isValidDateStr(d)) return false;
      var maxD = (() => { var n = new Date(); n.setDate(n.getDate() + (n.getHours() < 5 ? 0 : 1)); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'); })(); /* ПDH0929D16-ZY01 одна граница игрового дня на экспорт capSnapMap и импорт: собственный пакет со снимком завтра импортируется обратно */
      return d >= '2014-01-01' && d <= maxD;
    };
    var topTanks = isArr(doc.topTanks) ? doc.topTanks : [];
    var seenTankIds = /* @__PURE__ */ new Set();
    for (var ti = 0; ti < topTanks.length; ti++) {
      var tt = topTanks[ti];
      var rowIds = [];
      if (tt.tankId != null) rowIds.push(tt.tankId);
      if (tt.id != null && tt.id !== tt.tankId) rowIds.push(tt.id);
      if (tt.tank_id != null && tt.tank_id !== tt.tankId && tt.tank_id !== tt.id) rowIds.push(tt.tank_id); // DH1504-JA01 alias — тот же id
      // ПMD3-230: строка без tankId/id — анонимный танк, отказ.
      if (!rowIds.length) return bad('topTanks[' + ti + '].id');
      for (var rii = 0; rii < rowIds.length; rii++) {
        var ridNum =
          typeof rowIds[rii] === 'string' && /^\d+$/.test(rowIds[rii])
            ? Number(rowIds[rii])
            : rowIds[rii];
        if (!posId(ridNum)) return bad('topTanks[' + ti + '].id');
        if (seenTankIds.has(ridNum)) return bad('topTanks[' + ti + '].duplicate'); /* ПDH0929D16-ZY08 дубль назван дублем, не соседним полем */
        seenTankIds.add(ridNum);
      }
      if (!intIn(tt.battles, 0, 1e6) || !intIn(tt.wins, 0, 1e6)) return bad('topTanks[' + ti + '].battles');
      if (pctBad(tt.winrate)) return bad('topTanks[' + ti + '].winrate');
      if (tt.battles === 0 && typeof tt.winrate === 'number' && tt.winrate > 0) return bad('topTanks[' + ti + '].winrate'); // LC08-230
      if (gt(tt.wins, tt.battles)) return bad('topTanks[' + ti + '].wins');
      if (wrMismatch(tt.winrate, tt.wins, tt.battles)) return bad('topTanks[' + ti + '].winrate');
      if (!capped(tt.avgDamage, (tt.battles > 0 ? Math.max(2e4, 5e4 / tt.battles) : tt.battles === 0 ? 0 : 5e4))) return bad('topTanks[' + ti + '].avgDamage');
      if (!intIn(tt.mastery, 0, 4)) return bad('topTanks[' + ti + '].mastery');
      if (!intIn(tt.tier, 1, 11)) return bad('topTanks[' + ti + '].tier'); // KK09-230
      if (strBad(tt.name, 128)) return bad('topTanks[' + ti + '].name');
      if (tt.nation != null && !['ussr','germany','usa','france','uk','china','japan','czech','sweden','poland','italy','european','other'].includes(tt.nation)) return bad('topTanks[' + ti + '].nation'); // DH1504-JA02
      if (tt.type != null && !['heavyTank','mediumTank','AT-SPG','lightTank','SPG'].includes(tt.type)) return bad('topTanks[' + ti + '].type'); // DH1504-JA02
    }
    var history = isArr(doc.battleHistory) ? doc.battleHistory : [];
    for (var hi2 = 0; hi2 < history.length; hi2++) {
      var h = history[hi2];
      if (!['tankId','tank_id','tank','damage','win','result','at','date','recordId','arenaId','xp','frags','credits','map','mode','battles','wins','spotted','shots','hits','survived','capture','droppedCapture','battleTime'].some(function (k) { return h[k] != null; })) return bad('battleHistory[' + hi2 + ']'); /* DH2229D16-ZJT02 строка без известных полей — не бой */
      if (h.win != null && typeof h.win !== 'boolean') return bad('battleHistory[' + hi2 + '].win');
      if (atBad(h.at)) return bad('battleHistory[' + hi2 + '].at'); // KK10-230
      if (h.tankId != null && !posId(h.tankId)) return bad('battleHistory[' + hi2 + '].tankId');
      if (!intIn(h.xp, 0, 2e4)) return bad('battleHistory[' + hi2 + '].xp');
      if (!intIn(h.battles, 0, 1e5) || !intIn(h.wins, 0, 1e5)) return bad('battleHistory[' + hi2 + ']');
      if (gt(h.wins, h.battles)) return bad('battleHistory[' + hi2 + '].wins');
      if (h.damage != null && (!bundleNumOk(h.damage) || h.damage > (h.battles > 0 ? Math.max(2e4 * h.battles, 5e4) : h.battles === 0 ? 0 : 2e4))) return bad('battleHistory[' + hi2 + '].damage');
      if (!intIn(h.frags, 0, h.battles == null ? 14 : h.battles > 0 ? Math.max(7 * h.battles, 14) : 0)) return bad('battleHistory[' + hi2 + '].frags'); // DH0109D17-ZLO03
      if (strBad(h.tank, 128)) return bad('battleHistory[' + hi2 + '].tank');
    }
    var snapshots = isPlainObject(doc.snapshots) ? doc.snapshots : {};
    var snapDates = oKeys(snapshots);
    if (snapDates.length > 5e3) return bad('snapshots');
    for (var si = 0; si < snapDates.length; si++) {
      var snap = snapshots[snapDates[si]];
      if (!snapDateOk(snapDates[si]) || !isPlainObject(snap)) return bad('snapshots');
      try { if (JSON.stringify(snap).length > 4096) return bad('snapshots.' + snapDates[si] + '.size'); } catch (_eZGL) { return bad('snapshots.' + snapDates[si]); } /* DH1826D16-ZGL04 неизвестные поля снимка — кап размера строки, как arrayLimits */
      if (!intIn(snap.battles, 0, 1e6) || !intIn(snap.wins, 0, 1e6)) return bad('snapshots.' + snapDates[si]);
      if (gt(snap.wins, snap.battles)) return bad('snapshots.' + snapDates[si] + '.wins');
      if (snap.winrate != null && pctOrNull(snap.winrate) == null) return bad('snapshots.' + snapDates[si] + '.winrate');
      if (wrMismatch(snap.winrate, snap.wins, snap.battles)) return bad('snapshots.' + snapDates[si] + '.winrate');
      if (!capped(snap.avgDamage, (snap.battles > 0 ? Math.max(2e4, 5e4 / snap.battles) : snap.battles === 0 ? 0 : 5e4))) return bad('snapshots.' + snapDates[si] + '.avgDamage');
      if (snap.damage != null && (!isSafeInt(snap.damage) || snap.damage < 0 || (snap.battles != null && snap.damage > (snap.battles > 0 ? Math.max(2e4 * snap.battles, 5e4) : snap.battles === 0 ? 0 : 2e4)))) return bad('snapshots.' + snapDates[si] + '.damage');
      var snapInts = ['xp', 'frags', 'survived', 'shots', 'hits'];
      for (var sni = 0; sni < snapInts.length; sni++) {
        if (!intIn(snap[snapInts[sni]], 0, 1e11)) return bad('snapshots.' + snapDates[si] + '.' + snapInts[sni]);
      }
      // LC09-230: survived<=battles, hits<=shots, frags<=7*battles.
      if (gt(snap.survived, snap.battles)) return bad('snapshots.' + snapDates[si] + '.survived');
      if (gt(snap.hits, snap.shots)) return bad('snapshots.' + snapDates[si] + '.hits');
      if (snap.battles != null && snap.frags != null && snap.frags > 14 * snap.battles /* DH1746D16-ZFZ01 */) return bad('snapshots.' + snapDates[si] + '.frags');
      // ПMD2-230: xp/shots/hits — физический кап на бой.
      if (snap.xp != null && snap.xp > 1e4 * (snap.battles || 0) /* DH1746D16-ZFZ04 */) return bad('snapshots.' + snapDates[si] + '.xp');
      if (snap.shots != null && snap.shots > 1000 * (snap.battles || 0)) return bad('snapshots.' + snapDates[si] + '.shots');
      if (snap.hits != null && snap.hits > 1000 * (snap.battles || 0)) return bad('snapshots.' + snapDates[si] + '.hits');
      if (snap.battles === 0 && typeof snap.winrate === 'number' && snap.winrate > 0) return bad('snapshots.' + snapDates[si] + '.winrate');
      // П28LB28-LH06: secondaryRaw — только известные вторичные счётчики в физических капах.
      // biome-ignore format: компактно (лимит строк модуля)
      if (snap.secondaryRaw != null) { if (!isPlainObject(snap.secondaryRaw)) return bad('snapshots.' + snapDates[si] + '.secondaryRaw'); var srCapsLB = { survived: snap.battles || 0, frags: 14 * (snap.battles || 0), xp: 1e4 * (snap.battles || 0) /* DH1746D16-ZFZ01/ZFZ04 */, shots: 1000 * (snap.battles || 0), hits: 1000 * (snap.battles || 0) }; for (var srkLB in srCapsLB) if (snap.secondaryRaw[srkLB] != null && !intIn(snap.secondaryRaw[srkLB], 0, srCapsLB[srkLB])) return bad('snapshots.' + snapDates[si] + '.secondaryRaw'); if (oKeys(snap.secondaryRaw).some(function (k) { return !(k in srCapsLB); })) return bad('snapshots.' + snapDates[si] + '.secondaryRaw'); }
    }
    var masterySnaps = isPlainObject(doc.masterySnapshots) ? doc.masterySnapshots : {};
    var masteryDates = oKeys(masterySnaps);
    if (masteryDates.length > 5e3) return bad('masterySnapshots');
    for (var mi = 0; mi < masteryDates.length; mi++) {
      var mday = masterySnaps[masteryDates[mi]];
      if (!snapDateOk(masteryDates[mi]) || !isPlainObject(mday)) return bad('masterySnapshots');
      var mids = oKeys(mday);
      if (mids.length > 5e3) return bad('masterySnapshots.' + masteryDates[mi] + '.size'); /* DH1826D16-ZGL02 кап записей дня знаков */
      for (var mj = 0; mj < mids.length; mj++) {
        // LC10-230: ключ — id танка, не произвольная строка.
        if (!/^(0|[1-9]\d*)$/.test(mids[mj]) || !isSafeInt(Number(mids[mj])) || Number(mids[mj]) <= 0 || !intIn(mday[mids[mj]], 0, 4) || mday[mids[mj]] == null) return bad('masterySnapshots.' + masteryDates[mi]);
      }
    }
    var tankSnaps = isPlainObject(doc.tankSnapshots) ? doc.tankSnapshots : {};
    var tankSnapDates = oKeys(tankSnaps);
    if (tankSnapDates.length > 5e3) return bad('tankSnapshots');
    for (var tsi = 0; tsi < tankSnapDates.length; tsi++) {
      var tday = tankSnaps[tankSnapDates[tsi]];
      if (!snapDateOk(tankSnapDates[tsi]) || !isPlainObject(tday)) return bad('tankSnapshots');
      var tids = oKeys(tday);
      if (tids.length > 5e3) return bad('tankSnapshots.' + tankSnapDates[tsi] + '.size'); /* DH1826D16-ZGL02 кап записей дня снимков танков */
      for (var tsj = 0; tsj < tids.length; tsj++) {
        // LC13-230: ключ tankSnapshots — id танка; урон ограничен физически.
        if (!/^(0|[1-9]\d*)$/.test(tids[tsj]) || !isSafeInt(Number(tids[tsj])) || Number(tids[tsj]) <= 0) return bad('tankSnapshots.' + tankSnapDates[tsi]);
        var trow = tday[tids[tsj]];
        if (!isPlainObject(trow) || alienEarly(trow)) return bad('tankSnapshots.' + tankSnapDates[tsi]); // П28NS28-NS02
        try { if (JSON.stringify(trow).length > 4096) return bad('tankSnapshots.' + tankSnapDates[tsi] + '.size'); } catch (_eZGL2) { return bad('tankSnapshots.' + tankSnapDates[tsi]); } /* DH1826D16-ZGL04 */
        if (!intIn(trow.b, 0, 1e6) || !intIn(trow.w, 0, 1e6) || (trow.d != null && (!isSafeInt(trow.d) || trow.d < 0))) return bad('tankSnapshots.' + tankSnapDates[tsi]);
        if (gt(trow.w, trow.b)) return bad('tankSnapshots.' + tankSnapDates[tsi] + '.w');
        if (trow.d != null && trow.b != null && trow.d > 2e4 * trow.b) return bad('tankSnapshots.' + tankSnapDates[tsi] + '.d');
        if (trow.d != null && trow.d > 2e4 * 1e6) return bad('tankSnapshots.' + tankSnapDates[tsi] + '.d');
      }
    }
    var goals = isArr(doc.goals) ? doc.goals : [];
    var seenGoalIds = /* @__PURE__ */ new Set();
    for (var gi = 0; gi < goals.length; gi++) {
      var goal = goals[gi]; if (alienEarly(goal)) return bad('goals[' + gi + '].accountId'); // П28NS28-NS02
      // LC17-230: цель без названия — не цель (metric без title тоже).
      // П24BH-MY03: заголовок из управляющих/bidi знаков — не цель.
      // biome-ignore lint/suspicious/noControlCharactersInRegex: управляющие/bidi символы вырезаются/запрещены намеренно (санитайзер)
      if (typeof goal.title !== 'string' || !goal.title.trim() || (goal.title.length > 240 || Array.from(goal.title).length > 120) || /* П28OP28-OP02 */ /[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/.test(goal.title)) return bad('goals[' + gi + '].title');
      // П24BH-MY02: метрика регистронезависима, как при создании.
      var goalMetric = typeof goal.metric === 'string' ? ({ avgdamage: 'avgDamage', winrate: 'winrate', survival: 'survival', accuracy: 'accuracy', battles: 'battles' })[goal.metric.trim().toLowerCase()] : undefined;
      if (goal.metric != null && !goalMetric) return bad('goals[' + gi + '].metric');
      var goalCap =
        goalMetric === 'battles'
          ? 1e6
          : goalMetric === 'avgDamage'
            ? 2e4 // П24AX-LT09: кап avgDamage 20000 на всех путях; DH1024-EO05/IK13-230: кап цели avgDamage как web/создание (100000)
            : goalMetric
              ? 100
              : 1e6;
      if (typeof goal.target === 'number' && goal.target > goalCap) return bad('goals[' + gi + '].target'); if (goalMetric === 'battles' && !isInt(goal.target)) return bad('goals[' + gi + '].target'); // П24AX-LT09: бои цели — целое
      if (typeof goal.id === 'string' && seenGoalIds.has(goal.id.trim())) return bad('goals[' + gi + '].duplicate'); /* ПDH0929D16-ZY08 */
      if (typeof goal.id !== 'string' || !/^[A-Za-z0-9._-]+$/.test(goal.id.trim()) || goal.id.trim().length > 64 || numIn(goal.target, 0, 1e9) == null || goal.target <= 0) return bad('goals[' + gi + ']'); // П30VH03 id цели — trim, как settingsBackup
      seenGoalIds.add(goal.id.trim());
    }
    var watchlistBad = validateWatchlist(doc, bad);
    if (watchlistBad) return watchlistBad;
    var replayFeed = isArr(doc.replayFeed) ? doc.replayFeed : [];
    for (var ri = 0; ri < replayFeed.length; ri++) {
      var rf = replayFeed[ri];
      if (!intIn(rf.frags, 0, 7)) return bad('replayFeed[' + ri + '].frags');
      if (!intIn(rf.xp, 0, 2e4)) return bad('replayFeed[' + ri + '].xp');
      if (atBad(rf.at)) return bad('replayFeed[' + ri + '].at'); // LC14-230
      if (rf.tankId != null && !posId(rf.tankId)) return bad('replayFeed[' + ri + '].tankId');
      if (!capped(rf.damage, 2e4) || !capped(rf.credits, 1e7)) return bad('replayFeed[' + ri + ']');
      if (rf.result != null && ['win', 'loss', 'draw'].indexOf(rf.result) === -1) return bad('replayFeed[' + ri + '].result');
      var rfStrFields = ['map', 'mode', 'tank', 'name'];
      for (var rfi = 0; rfi < rfStrFields.length; rfi++) {
        var rfv = rf[rfStrFields[rfi]];
        if (rfv != null && (typeof rfv !== 'string' || rfv.length > 128)) return bad('replayFeed[' + ri + '].' + rfStrFields[rfi]);
      }
      if (rf.players != null && (!isArr(rf.players) || rf.players.length > 100)) return bad('replayFeed[' + ri + '].players');
    }
    if (isPlainObject(doc.dailyGoals)) {
      var dg = doc.dailyGoals;
      if (dg.targetBattles !== undefined && !intIn(dg.targetBattles, 0, 100000)) return bad('dailyGoals.targetBattles'); // П25CV-QQ01 + П29RO29-RO06 отсутствующая половина = 0
      if (dg.targetWinrate !== undefined && pctBad(dg.targetWinrate)) return bad('dailyGoals.targetWinrate');
      var dgKeys = oKeys(dg);
      // LC17-230: только targetBattles/targetWinrate, чужие ключи не едут.
      for (var dgi = 0; dgi < dgKeys.length; dgi++) {
        if (dgKeys[dgi] !== 'targetBattles' && dgKeys[dgi] !== 'targetWinrate')
          return bad('dailyGoals.' + dgKeys[dgi].slice(0, 64));
        var dgv = dg[dgKeys[dgi]];
        if (typeof dgv === 'string' && dgv.length > 200) return bad('dailyGoals.' + dgKeys[dgi]);
        if (dgv != null && typeof dgv !== 'number' && typeof dgv !== 'string' && typeof dgv !== 'boolean') return bad('dailyGoals.' + dgKeys[dgi]);
        if (typeof dgv === 'number' && !isFinite(dgv)) return bad('dailyGoals.' + dgKeys[dgi]);
      }
    }
    // LC11-230: playlist валидируется по форме, не возвращается как есть.
    if (doc.playlist != null) {
      var pl = doc.playlist;
      var plAllowed = ['available', 'date', 'picks', 'note'];
      var plKeys = oKeys(pl);
      for (var pla = 0; pla < plKeys.length; pla++) {
        if (plAllowed.indexOf(plKeys[pla]) === -1) return bad('playlist.' + plKeys[pla].slice(0, 64));
      }
      if (pl.available != null && typeof pl.available !== 'boolean') return bad('playlist.available');
      if (pl.date != null && !snapDateOk(pl.date)) return bad('playlist.date'); // П30VH04 дата playlist — окно снимков 2014…завтра
      if (strBad(pl.note, 512)) return bad('playlist.note');
      if (!isArr(pl.picks) || pl.picks.length > 10) return bad('playlist.picks');
      for (var pli = 0; pli < pl.picks.length; pli++) {
        var pick = pl.picks[pli]; if (alienEarly(pick)) return bad('playlist.picks[' + pli + '].accountId'); // П28NS28-NS01/NS02
        if (!isPlainObject(pick)) return bad('playlist.picks[' + pli + ']');
        var pickId =
          typeof pick.tankId === 'string' && /^\d+$/.test(pick.tankId)
            ? Number(pick.tankId)
            : pick.tankId;
        if (!posId(pickId)) return bad('playlist.picks[' + pli + '].tankId');
        if (strBad(pick.name, 128)) return bad('playlist.picks[' + pli + '].name');
        if (strBad(pick.reason, 512)) return bad('playlist.picks[' + pli + '].reason');
        if (pick.played != null && typeof pick.played !== 'boolean') return bad('playlist.picks[' + pli + '].played');
      }
    }
    // MAXR2-T7: мусорные поля строк ограничены размером строки целиком,
    // а не только отдельных известных полей.
    for (var rci = 0; rci < arrayFields.length; rci++) {
      var rcf = arrayFields[rci];
      if (!isArr(doc[rcf])) continue;
      for (var rri = 0; rri < doc[rcf].length; rri++) {
        var rowJson;
        try {
          rowJson = JSON.stringify(doc[rcf][rri]);
        } catch (_e) {
          return bad(rcf + '[' + rri + ']');
        }
        if (!rowJson || rowJson.length > arrayLimits[rcf][1]) return bad(rcf + '[' + rri + '].size');
      }
    }
    // DH0844-CJ04/CJ05: чужие строки и мусор содержания архивов,
    // достижений и знаков не импортируются как есть (паритет снимков).
    var ownerId = doc.account ? canonAccIdTopZT(doc.account.account_id) : null; /* DH0906D16-ZT03 */
    var alienRow = function (row) { var rids = [row.accountId, row.account_id, row.ownerAccountId, row.owner_account_id].filter(function (v) { return v != null && v !== ''; }); if (rids.some(function (v) { return canonAccIdTopZT(v) == null || ownerId == null || canonAccIdTopZT(v) !== ownerId; })) return true; var oreg = doc.account && typeof doc.account.region === 'string' ? doc.account.region.trim().toLowerCase().replace(/^com$/, 'na') : null; return [row.region, row.ownerRegion, row.owner_region].some(function (v) { var rreg = typeof v === 'string' ? v.trim().toLowerCase().replace(/^com$/, 'na') : null; return v != null && String(v).trim() !== '' && (['eu', 'na', 'asia', 'ru'].indexOf(rreg) === -1 || (oreg && rreg !== oreg)); }); }; // П28NS28-NS02 архивы/достижения импорта — пара ID+регион
    var archiveFields = ['replayFeed', 'replayArchive', 'sessionArchive', 'seasonArchive'];
    for (var afi = 0; afi < archiveFields.length; afi++) {
      var arows = isArr(doc[archiveFields[afi]]) ? doc[archiveFields[afi]] : [];
      for (var ari = 0; ari < arows.length; ari++) {
        var arow = arows[ari];
        var ap = archiveFields[afi] + '[' + ari + ']';
        if (alienRow(arow)) return bad(ap + '.accountId');
        if (!['battles','wins','winrate','avgDamage','damage','frags','xp','tankId','tank_id','result','credits','at','startedAt','endedAt','archivedAt','map','mode','tank','name','players','arenaId','recordId','date','season','rating','league','place','survived','shots','hits','spotted','capture','droppedCapture','battleTime'].some(function (k) { return arow[k] != null; })) return bad(ap); /* DH2229D16-ZJT01 строка архива без известных полей отклоняется поименно */
        if (!intIn(arow.battles, 0, 1e6) || !intIn(arow.wins, 0, 1e6)) return bad(ap + '.battles');
        if (gt(arow.wins, arow.battles)) return bad(ap + '.wins');
        if (pctBad(arow.winrate)) return bad(ap + '.winrate');
        if (arow.battles === 0 && typeof arow.winrate === 'number' && arow.winrate > 0) return bad(ap + '.winrate');
        if (wrMismatch(arow.winrate, arow.wins, arow.battles)) return bad(ap + '.winrate');
        if (!capped(arow.avgDamage, (arow.battles > 0 ? Math.max(2e4, 5e4 / arow.battles) : arow.battles === 0 ? 0 : 5e4))) return bad(ap + '.avgDamage');
        if (arow.damage != null && (!bundleNumOk(arow.damage) || arow.damage > (arow.battles > 0 ? Math.max(2e4 * arow.battles, 5e4) : arow.battles === 0 ? 0 : 2e4))) return bad(ap + '.damage');
        if (!intIn(arow.frags, 0, arow.battles == null ? 14 : arow.battles > 0 ? Math.max(7 * arow.battles, 14) : 0)) return bad(ap + '.frags'); // DH0109D17-ZLO03
        if (!intIn(arow.xp, 0, 2e4 * (arow.battles || 1))) return bad(ap + '.xp');
        if (arow.tankId != null && !posId(arow.tankId)) return bad(ap + '.tankId');
        if (atBad(arow.at) || atBad(arow.startedAt) || atBad(arow.endedAt)) return bad(ap + '.at');
      }
    }
    if (isPlainObject(doc.masteryByTank)) {
      var mbtIds = oKeys(doc.masteryByTank);
      if (mbtIds.length > 5e3) return bad('masteryByTank.size'); /* DH1826D16-ZGL02 кап числа знаков по танкам */
      for (var mbi = 0; mbi < mbtIds.length; mbi++) {
        var mbtVal = doc.masteryByTank[mbtIds[mbi]];
        // Реальная форма store — {m: 0-4, at, source?}; legacy — число 0-4.
        var mbtOk = isPlainObject(mbtVal)
          ? intIn(mbtVal.m, 0, 4) && mbtVal.m != null && !atBad(mbtVal.at) && !strBad(mbtVal.source, 64) &&
            oKeys(mbtVal).every(function (k) { return k === 'm' || k === 'at' || k === 'source'; })
          : intIn(mbtVal, 0, 4) && mbtVal != null;
        if (!/^(0|[1-9]\d*)$/.test(mbtIds[mbi]) || !posId(Number(mbtIds[mbi])) || !mbtOk)
          return bad('masteryByTank.' + mbtIds[mbi].slice(0, 64));
      }
    }
    if (isPlainObject(doc.achievements)) {
      var ach = doc.achievements;
      var achKeys = oKeys(ach);
      var achAllowed = ['accountId', 'region', 'list', 'total', 'kinds', 'sections', 'fetchedAt', 'error']; // П28NS28-NS02 регион достижений едет в пакете и проверяется alienRow
      for (var aci = 0; aci < achKeys.length; aci++)
        if (achAllowed.indexOf(achKeys[aci]) === -1) return bad('achievements.' + achKeys[aci].slice(0, 64));
      if (alienRow(ach)) return bad('achievements.accountId');
      if (ach.list != null && (!isArr(ach.list) || ach.list.length > 1e3)) return bad('achievements.list');
      var achList = isArr(ach.list) ? ach.list : [];
      for (var ali = 0; ali < achList.length; ali++) {
        var aitem = achList[ali];
        if (!isPlainObject(aitem) || alienRow(aitem)) return bad('achievements.list[' + ali + ']'); // П28NS28-NS02
        try { if (JSON.stringify(aitem).length > 4096) return bad('achievements.list[' + ali + '].size'); } catch (_eZGL3) { return bad('achievements.list[' + ali + ']'); } /* DH1826D16-ZGL04 неизвестные поля достижения — кап размера строки */
        if (!intIn(aitem.count, 0, 1e6) || !intIn(aitem.maxSeries, 0, 1e6) || !intIn(aitem.order, 0, 1e4))
          return bad('achievements.list[' + ali + ']');
        if (strBad(aitem.id, 128) || strBad(aitem.name, 256) || strBad(aitem.section, 64))
          return bad('achievements.list[' + ali + ']');
      }
      if (!intIn(ach.total, 0, 1e7) || !intIn(ach.kinds, 0, 1e4)) return bad('achievements.total');
      // П30VH05: fetchedAt тем же epoch-каноном, что at-поля (LW05):
      // секунды — тот же момент в мс, 0/до-2014 — не свежесть 1970 года.
      if (ach.fetchedAt != null && (!bundleNumOk(ach.fetchedAt) || (ach.fetchedAt > 0 && ach.fetchedAt < 1e11 ? ach.fetchedAt * 1000 : ach.fetchedAt) < Date.UTC(2014, 0, 1) || (ach.fetchedAt > 0 && ach.fetchedAt < 1e11 ? ach.fetchedAt * 1000 : ach.fetchedAt) > Date.now() + 864e5))
        return bad('achievements.fetchedAt');
      if (ach.sections != null) { /* П30UL06 кап размера/формы раздела sections, как career/playlist */ if (!isPlainObject(ach.sections)) return bad('achievements.sections'); var secKeysUL = oKeys(ach.sections); if (secKeysUL.length > 64) return bad('achievements.sections'); for (var skiUL = 0; skiUL < secKeysUL.length; skiUL++) { var skUL = secKeysUL[skiUL]; var svUL = ach.sections[skUL]; if (!skUL || skUL.length > 64 || skUL === '__proto__' || skUL === 'constructor' || skUL === 'prototype' || !isPlainObject(svUL) || oKeys(svUL).some(function (k) { return k !== 'name' && k !== 'order'; }) || strBad(svUL.name, 256) || (svUL.order != null && !(typeof svUL.order === 'number' && isFinite(svUL.order) && svUL.order >= 0 && svUL.order <= 10000))) return bad('achievements.sections'); } try { if (JSON.stringify(ach.sections).length > 5e4) return bad('achievements.sections'); } catch (_eUL) { return bad('achievements.sections'); } }
      if (ach.error != null && (typeof ach.error !== 'string' || ach.error.length > 4096)) return bad('achievements.error'); /* ПDH0544D16-VX08 кап длины не выше экспортного */
    }
    // MAXR2-T6: legacy-поля session/tracking не теряются молча.
    var legacyPlain = ['session', 'tracking', 'dailyProgress', 'sessionTanksBase']; // П25CD-OQ10
    var legacyKnownZJT = { session: ['startedAt','baseBattles','baseDamage','baseWins','battles','damage','wins','gameDay','accountId','region','tankId','tank','baseFrags','baseXp','frags','xp','draws','baseDraws','losses','baseLosses'], tracking: ['startedAt','baseTanks','tanks','rows','total','baseline','base','hasBattles','updatedAt','fieldsV','fieldsV2','columns','accountId','region','nickname'], dailyProgress: ['battles','wins','damage','date','day','targetBattles','targetWinrate','pct','goalBattles','progress','avgDamage','winrate'], sessionTanksBase: ['startedAt','tanks','battles','wins','damage','accountId','region'] }; /* DH2229D16-ZJT08 известные поля legacy-разделов */
    for (var lpi = 0; lpi < legacyPlain.length; lpi++)
      if (doc[legacyPlain[lpi]] != null && (!isPlainObject(doc[legacyPlain[lpi]]) || alienEarly(doc[legacyPlain[lpi]]) || !legacyKnownZJT[legacyPlain[lpi]].some(function (k) { return doc[legacyPlain[lpi]][k] != null; }))) return bad(legacyPlain[lpi]); // П28NS28-NS02 session/tracking/sessionTanksBase чужого региона не импортируются; DH2229D16-ZJT08 раздел из одного мусорного поля назван валидатором
    if (isPlainObject(doc.tracking) && atBad(doc.tracking.startedAt)) return bad('tracking.startedAt'); // П30VH02 некалендарный старт трекинга не сдвигается Date.parse потребителя
    if (isPlainObject(doc.sessionTanksBase) && atBad(doc.sessionTanksBase.startedAt)) return bad('sessionTanksBase.startedAt'); // П30XK05 тот же строгий календарь базе танков сессии
    if (doc.sessionBattles != null) {
      if (!isArr(doc.sessionBattles) || doc.sessionBattles.length > 5e3) return bad('sessionBattles');
      var ownerCanonMG = function (v) { if (posId(v)) return v; if (typeof v === 'string' && /^\d{1,16}$/.test(v.trim())) { var n = Number(v.trim()); if (posId(n)) return n; } return null; }; var ownerAccMGZCM = doc.account || (doc.settingsBackup && doc.settingsBackup.account) || null; var ownerIdMG = ownerCanonMG(ownerAccMGZCM && ownerAccMGZCM.account_id); var ownerRegionMG = ownerAccMGZCM && typeof ownerAccMGZCM.region === 'string' ? ownerAccMGZCM.region.trim().toLowerCase().replace(/^com$/, 'na') : null; /* ПDH1224D16-ZCM01 */ // П28MG28-MG01
      for (var sbi = 0; sbi < doc.sessionBattles.length; sbi++) {
        // DH1024-EO06/IK12-230 (паритет web): полевая валидация как exe applySettingsBackup —
        // битая строка (damage:'x', win:'yes', at:'garbage') не едет в данные.
        var sb = doc.sessionBattles[sbi];
        if (!isPlainObject(sb)) return bad('sessionBattles[' + sbi + ']');
        var sbOwnerMG = sb.accountId != null ? sb.accountId : sb.account_id; if (sbOwnerMG != null && (ownerCanonMG(sbOwnerMG) == null || ownerCanonMG(sbOwnerMG) !== ownerIdMG)) return bad('sessionBattles[' + sbi + '].accountId'); if (sb.region != null && (typeof sb.region !== 'string' || ['eu', 'na', 'asia', 'ru'].indexOf(sb.region.trim().toLowerCase().replace(/^com$/, 'na')) === -1 || (ownerRegionMG && sb.region.trim().toLowerCase().replace(/^com$/, 'na') !== ownerRegionMG))) return bad('sessionBattles[' + sbi + '].region'); // П28MG28-MG01
        if (!isInt(sb.damage) || sb.damage < 0 || sb.damage > 1e5) return bad('sessionBattles[' + sbi + '].damage'); // DH2219-PU12 целый урон
        if (sb.win != null && typeof sb.win !== 'boolean') return bad('sessionBattles[' + sbi + '].win');
        if (atBad(sb.at)) return bad('sessionBattles[' + sbi + '].at');
        if (strBad(sb.tank, 64) || strBad(sb.recordId, 64)) return bad('sessionBattles[' + sbi + ']');
        if (sb.tankId != null && !posId(sb.tankId)) return bad('sessionBattles[' + sbi + '].tankId');
        if (!intIn(sb.frags, 0, 7) || !intIn(sb.xp, 0, 2e4) || !intIn(sb.credits, 0, 5e5))
          return bad('sessionBattles[' + sbi + ']');
      }
    }
    // DH2219-PU12: бои сессии в хронологическом порядке (экспорт сортирует, web чистит).
    if (isArr(doc.sessionBattles)) { var prevAt = null; for (var soi = 0; soi < doc.sessionBattles.length; soi++) { var rawAtLT = doc.sessionBattles[soi] && doc.sessionBattles[soi].at; var atMs = atMsVH(rawAtLT); /* П28LT28-LW05 + П30VH02 порядок тем же строгим каноном времени */ if (isFinite(atMs)) { if (prevAt != null && atMs < prevAt) return bad('sessionBattles.order'); prevAt = atMs; } } }
    // DH1429-IN04: дубли внутри пакета — отказ (точный дубль строки или id). // П24AX-LT10: точный дубль не зависит от порядка ключей — канонический JSON с сортировкой.
    var canonJson = function (v) { if (isArr(v)) return '[' + v.map(canonJson).join(',') + ']'; if (v && typeof v === 'object') return '{' + oKeys(v).sort().map(function (k) { return JSON.stringify(k) + ':' + canonJson(v[k]); }).join(',') + '}'; return JSON.stringify(v); };
    var dupCheck = function (rows, field, keyFn) {
      if (!isArr(rows)) return null;
      var seenRows = /* @__PURE__ */ new Set();
      for (var di = 0; di < rows.length; di++) {
        var rowKey = keyFn ? keyFn(rows[di]) : null;
        // П25DC-RI02: строка может нести несколько ключей идентичности
        // (id и recordId) — дубль по любому из них отказ.
        var rowKeys = isArr(rowKey) ? rowKey.filter(function (k) { return k != null; }) : rowKey != null ? [rowKey] : [];
        if (!rowKeys.length) { try { rowKeys = ['j' + canonJson(rows[di])]; } catch (_e) { return bad(field + '[' + di + ']'); } }
        for (var ki = 0; ki < rowKeys.length; ki++) {
          if (seenRows.has(rowKeys[ki])) return bad(field + '[' + di + '].duplicate');
        }
        for (var kj = 0; kj < rowKeys.length; kj++) seenRows.add(rowKeys[kj]);
      }
      return null;
    };
    // П28LB28-LH01: arenaId — идентичность боя (алиас '001'/1 один бой),
    // id/recordId канонизируются так же; чужие строки пакета отклонены выше.
    // biome-ignore format: компактно (лимит строк модуля)
    var canonIdLB = function (v) { if (typeof v === 'string' && /^\d+$/.test(v.trim())) return v.trim().replace(/^0+(?=\d)/, ''); return typeof v === 'number' && isFinite(v) ? String(v) : String(v); };
    // biome-ignore format: компактно (лимит строк модуля)
    var arenaKeyLB = function (r) { var v = r && r.arenaId; if (typeof v === 'number' && isFinite(v) && v > 0) return 'a' + String(v); if (typeof v === 'string' && v.trim() !== '' && v.trim() !== '0') return 'a' + canonIdLB(v); return null; };
    var idKey = function (r) { return [arenaKeyLB(r), r && r.id != null && r.id !== '' ? 'i' + canonIdLB(r.id) : null, r && r.recordId ? 'r' + canonIdLB(r.recordId) : null]; }; /* П26EE-UG12 + П28LB28-LH01 */
    var dupBad = dupCheck(doc.battleHistory, 'battleHistory', idKey) || dupCheck(doc.replayFeed, 'replayFeed', idKey) ||
      dupCheck(doc.sessionArchive, 'sessionArchive', idKey) || dupCheck(doc.replayArchive, 'replayArchive', idKey) ||
      dupCheck(doc.seasonArchive, 'seasonArchive', idKey) ||
      // П26DT-SX08: дубли sessionBattles по recordId схлопываются при импорте (идемпотентность боя), а не отклоняют файл; история по-прежнему строгая.
      dupCheck(isPlainObject(doc.playlist) ? doc.playlist.picks : null, 'playlist.picks', function (r) {
        var pid = r && typeof r.tankId === 'string' && /^\d+$/.test(r.tankId) ? Number(r.tankId) : r && r.tankId;
        return pid != null ? 't' + pid : null; }) ||
      dupCheck(isPlainObject(doc.achievements) ? doc.achievements.list : null, 'achievements.list', idKey);
    if (dupBad) return dupBad;
    var sizeOf = function (v) {
      try {
        return v == null ? 0 : JSON.stringify(v).length;
      } catch (_e) {
        return Infinity;
      }
    };
    // П29QF29: новые разделы валидируются поименно тем же белым списком,
    // что экспорт (колонки/база дня/предпочтения/celebrated/рекорды).
    var qfCols = 'mastery battles wins losses winrate avgDamage damage avgDamageReceived damageRatio accuracy survival winSurvival avgXp xp fragsPerBattle frags deaths kdRatio spottedPerBattle spotted shotsPerBattle capturePerBattle droppedPerBattle avgBattleTime'.split(' ');
    var qfCheck = function (src, prefix) {
      if (!src || typeof src !== 'object') return null;
      if (src.vehiclesColumns != null && (!isArr(src.vehiclesColumns) || src.vehiclesColumns.length > 24 || src.vehiclesColumns.some(function (k) { return qfCols.indexOf(k) === -1; }) || new Set(src.vehiclesColumns).size !== src.vehiclesColumns.length)) return bad(prefix + 'vehiclesColumns');
      // П30VH01: dailyBase валидируется каноном cleanDailyBaseQF целиком
      // (будущая/до-2014 дата, мусорные счётчики, hits>shots,
      // provisional не-boolean — отказ), формы store provisional:false
      // и region com принимаются и канонизируются ниже.
      if (src.dailyBase != null) { var db = src.dailyBase; var dbCntVH = function (k, cap) { return db[k] == null || (isInt(db[k]) && db[k] >= 0 && db[k] <= cap); }; var dbRegVH = typeof db.region === 'string' ? db.region.trim().toLowerCase().replace(/^com$/, 'na') : null; if (!isPlainObject(db) || !isValidDateStr(db.date) || db.date < '2014-01-01' || Date.parse(db.date + 'T00:00:00Z') > Date.now() + 864e5 || !isInt(db.battles) || db.battles < 0 || db.battles > 1e6 || !dbCntVH('wins', db.battles) || !dbCntVH('survived', db.battles) || !dbCntVH('damage', 5e4 * Math.max(1, db.battles)) || !dbCntVH('hits', 5e4 * Math.max(1, db.battles)) || !dbCntVH('shots', 5e4 * Math.max(1, db.battles)) || !dbCntVH('xp', 1e4 * db.battles) || !dbCntVH('frags', 7 * db.battles) || (db.hits != null && db.shots != null && db.hits > db.shots) || (db.provisional != null && typeof db.provisional !== 'boolean') || (db.accountId != null && canonAccIdTopZT(db.accountId) == null) /* DH0906D16-ZT03 */ || (db.region != null && ['eu', 'na', 'asia', 'ru'].indexOf(dbRegVH) === -1) || alienEarly(db)) return bad(prefix + 'dailyBase'); var dbKeys = ['date', 'battles', 'wins', 'damage', 'survived', 'hits', 'shots', 'xp', 'frags', 'accountId', 'region', 'provisional']; if (oKeys(db).some(function (k) { return dbKeys.indexOf(k) === -1; })) return bad(prefix + 'dailyBase'); }
      if (src.muted != null && typeof src.muted !== 'boolean') return bad(prefix + 'muted');
      if (src.recentN != null && [50, 100, 500, 1000].indexOf(src.recentN) === -1) return bad(prefix + 'recentN');
      if (src.celebrated != null) { if (!isPlainObject(src.celebrated) || oKeys(src.celebrated).length > 300) return bad(prefix + 'celebrated'); var celBad = oKeys(src.celebrated).some(function (k) { var v = src.celebrated[k]; var ms = typeof v === 'string' && v.length > 64 ? NaN : atMsVH(v); /* П30VH02 celebrated тем же строгим календарём */ return !k || k.length >= 120 || k === '__proto__' || k === 'constructor' || k === 'prototype' || !isFinite(ms) || ms <= Date.UTC(2000, 0, 1) || ms > Date.now() + 864e5; }); if (celBad) return bad(prefix + 'celebrated'); }
      if (!intIn(src.maxBattleDamage, 0, 50000)) return bad(prefix + 'maxBattleDamage');
      if (!intIn(src.maxBattleFrags, 0, 15)) return bad(prefix + 'maxBattleFrags');
      if (!intIn(src.maxBattleXp, 0, 30000)) return bad(prefix + 'maxBattleXp');
      return null;
    };
    var qfBad = qfCheck(doc, '') || (doc.settingsBackup ? qfCheck(doc.settingsBackup, 'settingsBackup.') : null);
    if (qfBad) return qfBad;
    if (sizeOf(doc.playlist) > 5e4) return bad('playlist');
    if (sizeOf(doc.dailyGoals) > 5e3) return bad('dailyGoals');
    if (sizeOf(doc.career) > 5e4) return bad('career');
    var clean = stripBundleSecretsInner(doc, 0, 5e4);
    // MAXR2-T6/T7: отсутствующая коллекция — null («нет в файле»),
    // потребитель не затирает локальную; аккаунт — только белый список.
    var present = [];
    var data = {};
    // Фронт B 2в: таблица take — [ключ, вид значения]: 0 как есть||null,
    // 1 массив||[], 2 объект||{}, 3 plain||{}, 4 plain||null. Порядок
    // present/data прежний, watchlist — особая нормализация nickname.
    var takeSpec = [['career', 0], ['topTanks', 1], ['battleHistory', 1], ['snapshots', 2],
      ['tankSnapshots', 2], ['masterySnapshots', 2], ['goals', 1], ['dailyGoals', 0],
      ['watchlist', 1], ['playlist', 0], ['replayFeed', 1], ['sessionArchive', 1],
      ['masteryByTank', 3], ['achievements', 4], ['replayArchive', 1], ['seasonArchive', 1],
      ['session', 4], ['sessionBattles', 1], ['tracking', 4], ['dailyProgress', 4], ['sessionTanksBase', 4], ['vehiclesColumns', 1], ['dailyBase', 4], ['muted', 0], ['recentN', 0], ['celebrated', 3], ['maxBattleDamage', 0], ['maxBattleFrags', 0], ['maxBattleXp', 0]]; // П29QF29 muted=false/recentN/рекорды: present отличает отсутствие // П25CD-OQ10
    for (var tki = 0; tki < takeSpec.length; tki++) {
      var tk = takeSpec[tki][0];
      var tv = clean[tk];
      if (tk === 'sessionBattles' && isArr(tv)) { var seenSbIds = /* @__PURE__ */ new Set(); tv = tv.map(function (b) { var bm = b ? atMsVH(b.at) : NaN; return { b: b, atMs: isFinite(bm) ? bm : Infinity, key: canonJson(b) }; }).sort(function (x, y) { return x.atMs - y.atMs || (x.key < y.key ? -1 : x.key > y.key ? 1 : 0); }).map(function (e) { return e.b; }).reverse() /* П30VH02 сортировка тем же строгим каноном, ключ строки один раз до сортировки */.filter(function (b) { if (!b || typeof b !== 'object') return true; var bks = [b.recordId ? 'r' + canonIdLB(b.recordId) : null, arenaKeyLB(b), b.id != null && b.id !== '' ? 'i' + canonIdLB(b.id) : null].filter(function (k) { return k != null; }); if (!bks.length) { try { bks = ['j' + canonJson(b)]; } catch (_e) { bks = []; } } /* ПDH1546D16-ZEY03 точный дубль боя без id — один бой, как battleHistory */ if (bks.some(function (k) { return seenSbIds.has(k); })) return false; bks.forEach(function (k) { seenSbIds.add(k); }); return true; }).reverse(); } // П26DT-SX08 новейший дубль; П28LT28-LW04/LW07 дубль по arenaId/id схлопывается, равный at решает канон
      if (tk === 'watchlist' && isArr(tv))
        tv = tv.map(function (w) {
          if (!w || typeof w !== 'object') return w;
          var out = Object.assign({}, w);
          if (typeof out.nickname !== 'string' && typeof out.name === 'string') out.nickname = out.name;
          return out;
        });
      var kind = takeSpec[tki][1];
      var value = ['muted', 'recentN', 'maxBattleDamage', 'maxBattleFrags', 'maxBattleXp'].indexOf(tk) !== -1 ? (tv === undefined ? null : tv) /* П29QF29 false/0 — значения, не отсутствие */ : kind === 1 ? (isArr(tv) ? tv : [])
        : kind === 2 ? tv || {}
        : kind === 3 ? (isPlainObject(tv) ? tv : {})
        : kind === 4 ? (isPlainObject(tv) ? tv : null)
        : tv || null;
      var qfNullZIB = tv === null && ['vehiclesColumns', 'dailyBase', 'muted', 'recentN', 'celebrated', 'maxBattleDamage', 'maxBattleFrags', 'maxBattleXp'].indexOf(tk) !== -1; /* ПDH2009D16-ZIB01 null QF = отсутствует */
      if (tk in doc && !qfNullZIB) present.push(tk);
      data[tk] = tk in doc && !qfNullZIB ? value : null;
    }
    // П30VH01/VH03/VH05: потребители получают канон, не сырой верх:
    // dailyBase — cleanDailyBaseQF-форма, id целей — trim, fetchedAt — мс.
    if (isPlainObject(data.dailyBase)) data.dailyBase = canonDailyBaseVH(data.dailyBase);
    if (isArr(data.goals)) data.goals = data.goals.map(function (g) { return g && typeof g === 'object' && !isArr(g) && typeof g.id === 'string' ? Object.assign({}, g, { id: g.id.trim() }) : g; });
    if (isPlainObject(data.achievements) && typeof data.achievements.fetchedAt === 'number' && data.achievements.fetchedAt > 0 && data.achievements.fetchedAt < 1e11) data.achievements.fetchedAt = data.achievements.fetchedAt * 1000;
    // П28JN-ZX09: выдуманные rating/league/place карьеры и снимков не хранятся и не реэкспортируются (ratedMmRating из API — другое поле, цело); П28JN-ZX01: предупреждения внутри файла проходят ту же чистку секретов, что остальные строки пакета.
    [data.career].concat(isPlainObject(data.snapshots) ? oKeys(data.snapshots).map(function (d) { return data.snapshots[d]; }) : []).forEach(function (row) { if (isPlainObject(row)) oKeys(row).forEach(function (k) { if (/^(rating|league|place|ratingValue|leagueName|placeInLeague|place_in_league|leaguePlace|league_place|rankPlace|rank_place|rank|position|positionLabel|positionInLeague|position_in_league|leagueRank|leaguePosition|rankInLeague|ratingPosition|ratingRank|placeLabel|rankLabel)$/i.test(k)) delete row[k]; }); });
    [data.career].concat(isPlainObject(data.snapshots) ? oKeys(data.snapshots).map(function (d) { return data.snapshots[d]; }) : []).forEach(function (row) { if (isPlainObject(row)) ['ratingView', 'clanStats'].forEach(function (vk) { var vv = row[vk]; if (isPlainObject(vv)) oKeys(vv).forEach(function (k) { if (/^(place|placeLabel|placeInLeague|place_in_league|leaguePlace|league_place|leaguePosition|leagueRank|rank|rankLabel|rankPlace|rank_place|rankInLeague|position|positionLabel|positionInLeague|position_in_league|ratingPosition|ratingRank|clanPlace|clanRank|clanPosition|placeInClan|rankInClan|positionInClan|leagueName|league_name)$/i.test(k)) delete vv[k]; }); }); }); /* DH1906D16-ZHE02 вложенное место импорта не хранится */
    data.settingsBackup = cleanSettingsBackup(doc.settingsBackup); var exportWarningsSrcRO = (isArr(doc.exportWarnings) ? doc.exportWarnings : []).concat(doc.settingsBackup && isArr(doc.settingsBackup.exportWarnings) ? doc.settingsBackup.exportWarnings : []); var cleanWarningZT = function (w) { var raw = String(w).replace(/[\uE000\uE001]/g, ''); var m = /^(settingsBackup\.(?:sessionBattles|session)|sessionBattles|sessionTanksBase|session):/.exec(raw); if (!m) { var c0 = stripBundleSecretsInner(raw, 0, 5e4); return typeof c0 === 'string' ? c0 : ''; } var rest = stripBundleSecretsInner(raw.slice(m[0].length), 0, 5e4); return m[1] + ':' + (typeof rest === 'string' ? rest : ''); }; var exportWarnings = exportWarningsSrcRO.filter /* П29RO29-RO03 предупреждения settingsBackup тоже доходят */(function (w) { return typeof w === 'string' && w.trim(); }).slice(0, 50).map(function (w) { return cleanWarningZT(w.slice(0, 512)); }).filter(function (w) { return w.trim(); }); /* DH0906D16-ZT04 */ /* П26EE-UG14 + П28JN-ZX01 */
    data.present = present;
    if (futureSettingsWarningZBK04) exportWarnings.push(futureSettingsWarningZBK04); /* DH1054D16-ZBK04 пропуск назван в итоге */
    if (unknownSbRP.length) exportWarnings.push('неизвестные поля settingsBackup пропущены: ' + unknownSbRP.slice(0, 8).join(', ')); // П29RP29-RP07 sweep вложенного файла
    if (unknownTopRP.length) exportWarnings.push('неизвестные верхние поля пакета пропущены (возможно, файл из более новой версии): ' + unknownTopRP.slice(0, 8).join(', ')); // П29RP29-RP07
    var futureAppZBU = [doc.appVersion, doc.settingsBackup && doc.settingsBackup.appVersion].filter(function (v) { var m = typeof v === 'string' && /^(\d+)\.(\d+)\.(\d+)/.exec(v.trim()); return m && (Number(m[1]) > 2 || (Number(m[1]) === 2 && Number(m[2]) > 3)); }); if (futureAppZBU.length) exportWarnings.push('файл из более новой версии приложения (' + String(futureAppZBU[0]).slice(0, 32) + '): часть данных может не примениться'); /* DH1129D16-ZBU07 */
    if (futureSbBattlesZBU) exportWarnings.push('settingsBackup.sessionBattles: боёв с будущей датой ' + futureSbBattlesZBU + ' — дата таких боёв не восстановится при импорте'); /* DH1129D16-ZBU06 */
    exportWarnings = exportWarnings.concat(sbTruncWarningsZGL); /* DH1826D16-ZGL03 */
    exportWarnings = [...new Set(exportWarnings)].slice(0, 50); /* DH1129D16-ZBU03 одно предупреждение — один раз */
    var sbAccXK = data.settingsBackup && isPlainObject(data.settingsBackup.account) ? data.settingsBackup.account : null; var sbRegXK = sbAccXK && typeof sbAccXK.region === 'string' && ['eu', 'na', 'asia', 'ru'].indexOf(sbAccXK.region.trim().toLowerCase().replace(/^com$/, 'na')) !== -1 ? sbAccXK.region.trim().toLowerCase().replace(/^com$/, 'na') : null; // П30XK02 регион доказан вложенным файлом — потребитель видит его как регион пакета
    return { ok: true, warnings: exportWarnings, exportWarnings: exportWarnings, account: clean.account ? { account_id: clean.account.account_id, nickname: clean.account.nickname || (sbAccXK && typeof sbAccXK.nickname === 'string' ? sbAccXK.nickname : null), region: clean.account.region === 'com' ? 'na' : clean.account.region || sbRegXK, } : null, data: data, }; // П25DB-RE08: com канонизируется в na, ru остаётся своим регионом проверки идентичности
  }
  // biome-ignore format: компактные экспорты (лимит 550 строк ядра)
  return { validateImportBundle: validateImportBundle, };
});
