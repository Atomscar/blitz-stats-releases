// replay-parser-core3.js — 2.3.0, распил порция 2 replay-parser.js
// (842 строки): decodeBattleResults — декодирование protobuf
// BattleResults (автор/игроки/результаты/знаки классности) —
// вынесена дословно, без изменения поведения; примитивы и капы —
// из replay-parser-core2.js. UMD как родитель: в браузере грузится
// после core2 и ПЕРЕД replay-parser.js (root.BlitzReplayParserCore3),
// в Node родитель и это ядро требуют свои зависимости сами;
// публичный API родителя (9 ключей, порядок) прежний, реэкспорт ===.
((root, factory) => {
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory(require('./replay-parser-core2.js'));
  else root.BlitzReplayParserCore3 = factory(root.BlitzReplayParserCore2);
})(typeof self !== 'undefined' ? self : this, (Core2) => {
  var { ROOM_TYPES, decodeUtf8, readVarint, decodeMessage, first, asSigned, asIntRange } = Core2;
  var { asCount, asId, asStr, asF32, CAP_DAMAGE, CAP_CREDITS, CAP_XP, CAP_SHOTS, CAP_HP } = Core2;
  var { MAX_PLAYERS } = Core2;
  function decodeBattleResults(pb) {
    var anomalies = [];
    // IQ24-230: не-байты/пустой protobuf — аномалия, не тихий пустой бой.
    if (!(pb instanceof Uint8Array) || pb.length === 0) anomalies.push('battle-results-not-bytes');
    var capped = (v, cap, label) => {
      var n = asIntRange(v, 0, cap);
      if (n == null && v != null) {
        var raw = asSigned(v);
        if (raw != null && raw > BigInt(cap)) anomalies.push('counter-over-cap:' + label);
        // EM09-230: отрицательный счётчик — аномалия, не тихий null.
        if (raw != null && raw < 0n) anomalies.push('counter-negative:' + label);
      }
      return n;
    };
    // GH16/GH17: противоречивый дубль сингулярного поля — аномалия, не тихий
    // last-wins (раньше охранялся только winnerTeam); одинаковый дубль безвреден.
    // labels — spec-строка 'tag:label,...' (ratchet: модуль не растёт).
    var dupCheck = (msg, spec) => {
      // KI12-230: равенство дублей — побайтно с ранним выходом, без
      // Array.from+join ключа на весь LEN (2x1МБ ник = мега-строки).
      var sameVal = (a, b) => {
        if (a instanceof Uint8Array || b instanceof Uint8Array) {
          if (!(a instanceof Uint8Array && b instanceof Uint8Array)) return false;
          if (a.wireType !== b.wireType || a.length !== b.length) return false;
          for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
          return true;
        }
        return String(a) === String(b);
      };
      for (var part of spec.split(',')) {
        var [tag, label] = part.split(':');
        var arr = msg[tag];
        if (Array.isArray(arr) && arr.length > 1 && arr.some((v) => !sameVal(arr[0], v)))
          anomalies.push('duplicate-field:' + label);
      }
    };
    var m = decodeMessage(pb);
    dupCheck(m, '1:modeMapId,2:timestamp,5:durationSecs,8:author,9:roomType,137:freeXp');
    var br = {
      modeMapId: asIntRange(first(m, 1), 0, 4294967295),
      timestampSecs: asIntRange(first(m, 2), 0, 4102444800),
      winnerTeam: asIntRange(first(m, 3), 0, 2),
      // ПDIFFB4-230: тег 5 итогов — длительность боя в секундах
      // (справочник реплеев: 100/100, varint 10..390). Раньше тег не
      // декодировался, а meta.battleDuration в реальных файлах float
      // и резался sanitizeMeta — durationSecs был всегда null.
      durationSecs: asIntRange(first(m, 5), 1, 3600),
      roomType: asIntRange(first(m, 9), 0, 1000),
      freeXp: capped(first(m, 137), CAP_XP, 'freeXp'),
      author: null,
      players: [],
      playerResults: [],
      anomalies: anomalies,
    };
    // EM09/EM11-230: winnerTeam вне 0..2 и противоречивый дубль
    // сингулярного поля — аномалии, не тихий last-wins/null.
    if (first(m, 3) != null && br.winnerTeam == null) anomalies.push('winner-team-out-of-range');
    if (Array.isArray(m[3]) && m[3].length > 1 && new Set(m[3].map((v) => String(v))).size > 1)
      anomalies.push('duplicate-winner-team');
    // GH23: timestamp вне диапазона / неизвестный roomType — аномалии, подпись типа сохраняется.
    if (
      first(m, 2) !== undefined &&
      (br.timestampSecs == null ||
        br.timestampSecs < 1388534400 ||
        br.timestampSecs * 1000 > Date.now() + 300000)
    )
      anomalies.push('timestamp-out-of-range');
    // IQ01/IQ02-230: отсутствующий/битый modeMapId — аномалия, режим не выдумывается.
    if (first(m, 1) === undefined) anomalies.push('mode-map-id-missing');
    else if (br.modeMapId == null) anomalies.push('mode-map-id-out-of-range');
    // ПDIFFB4-230: тег 5 есть, но вне 1..3600 — аномалия, не тихий null.
    if (first(m, 5) !== undefined && br.durationSecs == null)
      anomalies.push('duration-out-of-range');
    if (first(m, 9) === undefined)
      anomalies.push('room-type-missing'); // П29PY10 отсутствующий тег 9 — аномалия, как modeMapId // biome-ignore format: компактно (лимит модуля)
    else if (br.roomType == null) anomalies.push('room-type-out-of-range');
    else if (br.roomType != null && !ROOM_TYPES[br.roomType]) anomalies.push('room-type-unknown');
    var am = first(m, 8);
    // FR11-230: author с неверным wire-type — аномалия, не тихий null.
    if (am !== undefined && !(am instanceof Uint8Array && am.wireType === 2))
      anomalies.push('author-wrong-wire-type');
    if (am instanceof Uint8Array && am.wireType === 2) {
      var a;
      try {
        a = decodeMessage(am, 1024);
      } catch (_e) {
        anomalies.push('author-unreadable');
        a = null;
      }
      if (a) {
        dupCheck(
          a,
          '1:hitpointsLeft,2:credits,3:xp,4:shots,5:hits,6:splashes,7:penetrations,8:damage,101:author-accountId,102:author-team',
        );
        if (first(a, 102) !== undefined && asIntRange(first(a, 102), 1, 2) == null)
          anomalies.push('author-team-out-of-range');
        var hpRaw = asSigned(first(a, 1));
        var hp = asIntRange(first(a, 1), -2147483648, 2147483647); // CP01 без wrap 2^32
        if (hpRaw != null && (hp == null || hp > CAP_HP || hp < 0))
          anomalies.push('counter-over-cap:hitpointsLeft');
        br.author = {
          hitpointsLeft: hp != null && hp >= 0 && hp <= CAP_HP ? hp : null,
          totalCredits: capped(first(a, 2), CAP_CREDITS, 'credits'),
          totalXp: capped(first(a, 3), CAP_XP, 'xp'),
          nShots: capped(first(a, 4), CAP_SHOTS, 'shots'),
          nHits: capped(first(a, 5), CAP_SHOTS, 'hits'),
          nSplashes: capped(first(a, 6), CAP_SHOTS, 'splashes'),
          nPenetrations: capped(first(a, 7), CAP_SHOTS, 'penetrations'),
          damageDealt: capped(first(a, 8), CAP_DAMAGE, 'damage'),
          accountId: asId(first(a, 101)),
          team: asIntRange(first(a, 102), 1, 2),
        };
      }
    }
    var rawPlayers = (m[201] || []).filter((raw) => {
      // Неверный wire-type (varint/fixed вместо LEN) — не игрок-призрак.
      if (raw instanceof Uint8Array && raw.wireType === 2) return true;
      anomalies.push('player-wrong-wire-type');
      return false;
    });
    if (rawPlayers.length > MAX_PLAYERS) anomalies.push('players-truncated');
    rawPlayers.slice(0, MAX_PLAYERS).forEach((raw) => {
      var p;
      var info = {};
      try {
        p = decodeMessage(raw, 1024);
        var infoRaw = first(p, 2);
        // FR12-230: info с неверным wire-type — аномалия, не тихий fallback-ник.
        if (infoRaw !== undefined && !(infoRaw instanceof Uint8Array && infoRaw.wireType === 2))
          anomalies.push('player-info-wrong-wire-type');
        if (infoRaw instanceof Uint8Array && infoRaw.wireType === 2)
          info = decodeMessage(infoRaw, 1024);
      } catch (_e) {
        // AU13: флуд/мусор в одном игроке не роняет весь бой и не
        // стоит секунду CPU — игрок пропускается с аномалией.
        anomalies.push('player-unreadable');
        return;
      }
      dupCheck(p, '1:player-accountId,2:player-info');
      dupCheck(info, '1:nickname,2:platoonId,3:player-team,5:clanTag,9:rank');
      // GH19: невозможное поле игрока — аномалия, не тихий null.
      if (first(info, 3) !== undefined && asIntRange(first(info, 3), 1, 2) == null)
        anomalies.push('player-team-out-of-range');
      if (first(info, 2) !== undefined && asCount(first(info, 2)) == null)
        anomalies.push('platoon-out-of-range');
      if (first(info, 9) !== undefined && asIntRange(first(info, 9), 0, 100) == null)
        anomalies.push('rank-out-of-range');
      var accountId = asId(first(p, 1));
      // IQ12-230: игрок без валидного accountId — аномалия, не призрак молча.
      if (accountId == null) anomalies.push('player-account-id-missing-or-invalid');
      var nickRaw = first(info, 1);
      var nick = asStr(nickRaw);
      if (nickRaw !== undefined && !(nickRaw instanceof Uint8Array && nickRaw.wireType === 2))
        anomalies.push('nickname-wrong-wire-type');
      // GH21: Cc/Cf в нике не склеивает чужую идентичность — аномалия + fallback.
      if (nickRaw instanceof Uint8Array && nickRaw.wireType === 2) {
        var nickDecoded = decodeUtf8(nickRaw);
        // IQ20-230: обрезка ника капом 128 не молчит. KI12-230: длина
        // >256 единиц уже гарантирует >128 кодовых точек без Array.from.
        if (nickDecoded.length > 256 || Array.from(nickDecoded).length > 128)
          anomalies.push('nickname-truncated');
        if (/[\p{Cc}\p{Cf}]/u.test(nickDecoded)) {
          anomalies.push('nickname-control-chars');
          nick = null;
        }
        // CP07: битый UTF-8 — аномалия и fallback, не replacement-identity.
        // KI12-230: fatal-декод только при U+FFFD в мягком результате:
        // без него вход заведомо валиден, мегабайт не декодируем дважды.
        if (nickDecoded.includes('\uFFFD') && typeof TextDecoder !== 'undefined') {
          try {
            new TextDecoder('utf-8', { fatal: true }).decode(nickRaw);
          } catch (_e) {
            anomalies.push('nickname-invalid-utf8');
            nick = null;
          }
        }
      }
      // EM10-230: битый UTF-8 клан-тега — аномалия + null, как ник.
      var clanRaw = first(info, 5);
      var clanTag = asStr(clanRaw);
      if (clanRaw !== undefined && !(clanRaw instanceof Uint8Array && clanRaw.wireType === 2))
        anomalies.push('clan-tag-wrong-wire-type');
      if (clanRaw instanceof Uint8Array && clanRaw.wireType === 2 && clanRaw.length) {
        var clanDecoded = decodeUtf8(clanRaw);
        // KI10-230: обрезка клан-тега капом 128 не молчит, как ник.
        if (clanDecoded.length > 256 || Array.from(clanDecoded).length > 128)
          anomalies.push('clan-tag-truncated');
        // JR12: bidi/control в клан-теге — аномалия + null, как ник.
        if (/[\p{Cc}\p{Cf}]/u.test(clanDecoded)) {
          anomalies.push('clan-tag-control-chars');
          clanTag = null;
        }
        // KI12-230: fatal-декод только при U+FFFD, как у ника выше.
        if (clanDecoded.includes('\uFFFD') && typeof TextDecoder !== 'undefined') {
          try {
            new TextDecoder('utf-8', { fatal: true }).decode(clanRaw);
          } catch (_e) {
            anomalies.push('clan-tag-invalid-utf8');
            clanTag = null;
          }
        }
      }
      br.players.push({
        accountId: accountId,
        nickname: nick || (accountId != null ? 'Игрок #' + accountId : 'Игрок'),
        platoonId: asCount(first(info, 2)),
        team: asIntRange(first(info, 3), 1, 2),
        clanTag: clanTag,
        rank: asIntRange(first(info, 9), 0, 100),
      });
    });
    var rawResults = (m[301] || []).filter((raw) => {
      if (raw instanceof Uint8Array && raw.wireType === 2) return true;
      anomalies.push('result-wrong-wire-type');
      return false;
    });
    if (rawResults.length > MAX_PLAYERS) anomalies.push('results-truncated');
    rawResults.slice(0, MAX_PLAYERS).forEach((raw) => {
      var pr;
      var info = {};
      try {
        pr = decodeMessage(raw, 1024);
        var infoRaw = first(pr, 2);
        // FR13-230: result info с неверным wire-type — аномалия.
        if (infoRaw !== undefined && !(infoRaw instanceof Uint8Array && infoRaw.wireType === 2))
          anomalies.push('result-info-wrong-wire-type');
        if (infoRaw instanceof Uint8Array && infoRaw.wireType === 2)
          info = decodeMessage(infoRaw, 1024);
      } catch (_e) {
        anomalies.push('result-unreadable');
        return;
      }
      dupCheck(pr, '1:resultId,2:result-info');
      dupCheck(
        info,
        '2:result-credits,3:result-xp,4:result-shots,5:result-hits,7:result-penetrations,8:result-damage,' +
          '9:assisted1,10:assisted2,12:hits-received,13:nonpen-received,15:pen-received,17:enemies-damaged,' +
          '18:frags,32:victoryPoints,33:victoryPointsSeized,101:result-accountId,103:tankId,107:mmRating,117:blocked',
      );
      // FR07/FR08-230: mmRating не fixed32 — неизвестно + аномалия.
      var mmField = first(info, 107);
      if (
        mmField !== undefined &&
        !(mmField instanceof Uint8Array && mmField.wireType === 5 && mmField.length === 4)
      )
        anomalies.push('mm-rating-wrong-wire-type');
      var mmRaw = asF32(mmField);
      // GH20: NaN/Infinity/абсурд в fixed32 — аномалия, не тихий null.
      if (mmField instanceof Uint8Array && mmField.wireType === 5 && mmField.length === 4) {
        var mmFloat = new DataView(mmField.buffer, mmField.byteOffset, 4).getFloat32(0, true);
        if (!Number.isFinite(mmFloat)) anomalies.push('mm-rating-non-finite');
        else if (Math.abs(mmFloat) > 10000) anomalies.push('mm-rating-out-of-range');
      }
      // mmRating вне правдоподобного диапазона (рейтинг 3000+mm*10
      // уходил в -7000) — неизвестно, а не отрицательный рейтинг.
      var mm = mmRaw != null && mmRaw >= -300 && mmRaw <= 1000 ? mmRaw : null;
      if (mmRaw != null && mm == null) anomalies.push('mm-rating-out-of-range');
      // IQ14-230: отрицательные resultId/tankId — аномалии, не тихий null.
      if (first(pr, 1) !== undefined && asCount(first(pr, 1)) == null)
        anomalies.push('result-id-out-of-range');
      if (first(info, 103) !== undefined && asIntRange(first(info, 103), 1, 100000000) == null)
        anomalies.push('tank-id-out-of-range');
      // KI11-230: результат без валидного accountId — аномалия, как игрок.
      if (asId(first(info, 101)) == null) anomalies.push('result-account-id-missing-or-invalid');
      br.playerResults.push({
        resultId: asCount(first(pr, 1)),
        credits: capped(first(info, 2), CAP_CREDITS, 'result-credits'),
        baseXp: capped(first(info, 3), CAP_XP, 'result-xp'),
        nShots: capped(first(info, 4), CAP_SHOTS, 'result-shots'),
        nHitsDealt: capped(first(info, 5), CAP_SHOTS, 'result-hits'),
        nPenetrationsDealt: capped(first(info, 7), CAP_SHOTS, 'result-penetrations'),
        damageDealt: capped(first(info, 8), CAP_DAMAGE, 'result-damage'),
        damageAssisted1: capped(first(info, 9), CAP_DAMAGE, 'assisted1'),
        damageAssisted2: capped(first(info, 10), CAP_DAMAGE, 'assisted2'),
        nHitsReceived: capped(first(info, 12), CAP_SHOTS, 'hits-received'),
        nNonPenReceived: capped(first(info, 13), CAP_SHOTS, 'nonpen-received'),
        nPenReceived: capped(first(info, 15), CAP_SHOTS, 'pen-received'),
        nEnemiesDamaged: capped(first(info, 17), 1000, 'enemies-damaged'),
        nEnemiesDestroyed: capped(first(info, 18), 1000, 'frags'),
        victoryPointsEarned: capped(first(info, 32), 100000, 'victoryPoints'), // CP09
        victoryPointsSeized: capped(first(info, 33), 100000, 'victoryPointsSeized'),
        accountId: asId(first(info, 101)),
        tankId: asIntRange(first(info, 103), 1, 100000000),
        mmRating: mm,
        displayRating: mm == null ? null : Math.round(3000 + mm * 10),
        damageBlocked: capped(first(info, 117), CAP_DAMAGE, 'blocked'),
      });
    });
    // FR09/FR10-230: дубли идентичности видны уже в decode, не только
    // в buildEntry: один ник у разных accountId / один resultId дважды.
    var nickOwner = new Map();
    br.players.forEach((pl) => {
      var key = String(pl.nickname || '').toLowerCase();
      if (!key || pl.accountId == null) return;
      if (nickOwner.has(key) && String(nickOwner.get(key)) !== String(pl.accountId))
        anomalies.push('duplicate-nickname');
      else nickOwner.set(key, pl.accountId);
    });
    var seenResultIds = new Set();
    br.playerResults.forEach((pr2) => {
      if (pr2.resultId == null) return;
      if (seenResultIds.has(pr2.resultId)) anomalies.push('duplicate-result-id');
      else seenResultIds.add(pr2.resultId);
    });
    // IQ15-230: один взвод в противоположных командах — противоречие.
    var platoonTeam = new Map();
    br.players.forEach((pl) => {
      if (!pl.platoonId || pl.team == null) return;
      if (platoonTeam.has(pl.platoonId) && platoonTeam.get(pl.platoonId) !== pl.team)
        anomalies.push('platoon-on-opposite-teams');
      else platoonTeam.set(pl.platoonId, pl.team);
    });
    // IQ17-230: enemiesDamaged больше числа врагов — невозможно.
    var teamByAccount = new Map(
      br.players.filter((pl) => pl.accountId != null).map((pl) => [String(pl.accountId), pl.team]),
    );
    br.playerResults.forEach((pr2) => {
      var team = pr2.accountId != null ? teamByAccount.get(String(pr2.accountId)) : null;
      if (team == null || pr2.nEnemiesDamaged == null) return;
      var foes = br.players.filter((pl) => pl.team != null && pl.team !== team).length;
      if (foes > 0 && pr2.nEnemiesDamaged > foes) anomalies.push('enemies-damaged-above-foe-count');
    });
    // ПРЕП-ЗНАКИ230: блок 150 — степень за бой (150.18: 4=Мастер
    // доказано счётчиком 0->1, 3/2/1 — степени ниже) и досье
    // аккаунта после боя (150.21, 4-байтовый заголовок, раздел 10:
    // записи {1001:tankId, 1002:packed [бои,победы,Master-бои,XP]}).
    // Один реплей даёт Master по всем танкам — API этого не отдаёт.
    br.masteryDegree = null;
    br.masterByTank = null;
    try {
      var b150raw = first(m, 150);
      // JR14: блок знаков неверным wire — аномалия, не тихий null.
      if (b150raw !== undefined && !(b150raw instanceof Uint8Array && b150raw.wireType === 2))
        anomalies.push('mastery-wrong-wire-type');
      if (b150raw instanceof Uint8Array && b150raw.wireType === 2) {
        var b150 = decodeMessage(b150raw, 1024);
        // KI04-230: противоречивый дубль степени/досье — аномалия.
        dupCheck(b150, '18:mastery-degree,21:mastery-dossier');
        var deg = asIntRange(first(b150, 18), 1, 4);
        if (deg != null) br.masteryDegree = deg;
        else if (first(b150, 18) !== undefined) anomalies.push('mastery-degree-out-of-range');
        var dossier = first(b150, 21);
        if (dossier !== undefined && !(dossier instanceof Uint8Array && dossier.wireType === 2))
          anomalies.push('mastery-dossier-wrong-wire-type');
        // LU03-230: присутствующее досье длиной 0..4 (усечённый
        // заголовок) — аномалия, не тихий null при читаемой степени.
        if (dossier instanceof Uint8Array && dossier.wireType === 2 && dossier.length <= 4)
          anomalies.push('mastery-dossier-truncated');
        if (dossier instanceof Uint8Array && dossier.wireType === 2 && dossier.length > 4) {
          var dm = decodeMessage(dossier.subarray(4), 4096);
          var allRows = dm[10] || [];
          var rows = allRows.filter((r) => r instanceof Uint8Array && r.wireType === 2);
          // KI04-230: строка досье неверным wire — аномалия, не тихий пропуск.
          if (rows.length !== allRows.length) anomalies.push('mastery-dossier-row-wrong-wire-type');
          // JR13: досье сверх капа — аномалия, знаки не теряются молча.
          if (rows.length > 2000) anomalies.push('mastery-dossier-too-many-rows');
          if (rows.length && rows.length <= 2000) {
            var byTank = {};
            for (var ri = 0; ri < rows.length; ri++) {
              // KI03-230: одна битая строка не касует всё досье.
              try {
                var rec = decodeMessage(rows[ri], 64);
                var tid = asIntRange(first(rec, 1001), 1, 100000000);
                var packed = first(rec, 1002);
                if (tid == null || !(packed instanceof Uint8Array) || packed.wireType !== 2) {
                  anomalies.push('mastery-dossier-row-invalid');
                  continue;
                }
                var vals = [];
                var pp = 0;
                while (pp < packed.length && vals.length < 8) {
                  var vr2 = readVarint(packed, pp);
                  pp = vr2.pos;
                  vals.push(vr2.value > 9007199254740991n ? null : Number(vr2.value));
                }
                if (vals.length > 4 || pp < packed.length)
                  anomalies.push(
                    'mastery-dossier-packed-tail',
                  ); /* ПDH1246D16-ZCX09 лишние packed-значения после четвёртого — аномалия, не тихий хвост */
                if (
                  vals.length < 3 ||
                  vals[0] == null ||
                  vals[1] == null ||
                  vals[2] == null ||
                  (vals.length > 3 && vals[3] == null)
                ) {
                  anomalies.push('mastery-dossier-row-invalid');
                  continue;
                }
                if (vals[0] > 1000000 || (vals.length > 3 && vals[3] > vals[0] * 20000)) {
                  anomalies.push('mastery-dossier-row-out-of-range');
                  continue;
                } /* ПDH1246D16-ZCX09 капы боёв/XP строки досье: невозможное Master не даёт */
                // KI04-230: Master/побед больше боёв — невозможно, не факт.
                if (vals[2] > vals[0] || vals[1] > vals[0]) {
                  anomalies.push('mastery-count-above-battles');
                  continue;
                }
                if (vals[2] > 100000) {
                  anomalies.push('mastery-master-out-of-range');
                  continue;
                }
                // KI02-230: дубль танка не зануляет Master — аномалия + max.
                if (tid in byTank) {
                  anomalies.push('mastery-dossier-duplicate-row');
                  byTank[tid] = Math.max(byTank[tid], vals[2]);
                } else byTank[tid] = vals[2];
              } catch (_e2) {
                anomalies.push('mastery-dossier-row-unreadable');
                if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e2);
              }
            }
            if (Object.keys(byTank).length) br.masterByTank = byTank;
          }
        }
      }
    } catch (_e) {
      anomalies.push('mastery-dossier-unreadable');
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
    // IL06-230: аномалии дедупятся и капаются (≤20): флуд одинаковых
    // wire-type не раздувает запись; обрезка помечена, а не молчит.
    var uniqAnomalies = [...new Set(anomalies)];
    // LU01-230: критичные для полноты аномалии не теряются при капе:
    // buildEntry по ним решает, известен ли командный счёт.
    var critAnomalies = uniqAnomalies.filter(
      (a) => a === 'players-truncated' || a === 'results-truncated',
    );
    br.anomalies =
      uniqAnomalies.length > 20
        ? critAnomalies
            .concat(
              uniqAnomalies
                .filter((a) => critAnomalies.indexOf(a) === -1)
                .slice(0, 19 - critAnomalies.length),
            )
            .concat('anomalies-truncated')
        : uniqAnomalies;
    return br;
  }
  // IL05-230: stream не дословно: mastery 0..4, marks/mark только
  // I/II/III/Master, tier 1..11 или I..XI; невозможное -> null.
  function sanitizeStreamShape(root) {
    // LU04-230: итеративный обход стеком — глубина не обход (размер
    // stream капнут 64К JSON). LU05-230: ключ нормализуется
    // (MasteryDegree/mastery_degree — та же степень, что mastery).
    var changed = false;
    var okMarks = ['I', 'II', 'III', 'Master'];
    var okTiers = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
    var stack = [root];
    while (stack.length) {
      var node = stack.pop();
      if (!node || typeof node !== 'object') continue;
      if (Array.isArray(node)) {
        node.forEach((item) => {
          stack.push(item);
        });
        continue;
      }
      Object.keys(node).forEach((key) => {
        var v = node[key];
        if (v == null) return;
        var norm = key.toLowerCase().replace(/[_-]/g, '');
        if (norm === 'mastery' || norm === 'masterydegree') {
          if (!(Number.isInteger(v) && v >= 0 && v <= 4)) {
            node[key] = null;
            changed = true;
          }
        } else if (norm === 'marks' || norm === 'classmarks') {
          if (!Array.isArray(v)) {
            node[key] = null;
            changed = true;
          } else {
            // DH1709-LL10: регистр канонизируется, дубли схлопываются —
            // знак только один раз, порядок сохраняется.
            var kept = [];
            v.forEach((mk) => {
              var canon =
                typeof mk === 'string'
                  ? okMarks.find((x) => x.toLowerCase() === mk.trim().toLowerCase())
                  : null;
              if (canon && kept.indexOf(canon) === -1) kept.push(canon);
            });
            if (kept.length !== v.length || kept.some((x, i) => x !== v[i])) changed = true;
            node[key] = kept;
          }
        } else if (norm === 'mark' || norm === 'classmark') {
          // IQ22-230: numeric degree form 0..4 is a valid mark too.
          // DH1709-LL10: 'master' канонизируется в Master, не зануляется.
          var canonMark =
            typeof v === 'string'
              ? okMarks.find((x) => x.toLowerCase() === v.trim().toLowerCase())
              : null;
          if (canonMark && canonMark !== v) {
            node[key] = canonMark;
            changed = true;
          } else if (!(okMarks.indexOf(v) !== -1 || (Number.isInteger(v) && v >= 0 && v <= 4))) {
            node[key] = null;
            changed = true;
          }
        } else if (norm === 'tier') {
          // DH1709-LL10: 'xi' канонизируется в XI, не зануляется.
          var canonTier =
            typeof v === 'string'
              ? okTiers.find((x) => x.toLowerCase() === v.trim().toLowerCase())
              : null;
          if (canonTier && canonTier !== v) {
            node[key] = canonTier;
            changed = true;
          } else if (!((Number.isInteger(v) && v >= 1 && v <= 11) || okTiers.indexOf(v) !== -1)) {
            node[key] = null;
            changed = true;
          }
        } else if (typeof v === 'object') stack.push(v);
      });
    }
    return changed;
  }
  // П28MU28-MU01: единый гейт stream для дозаполнения (applyStreamFill):
  // клон через JSON, кап 64К как parseReplay, sanitizeStreamShape.
  function cleanStreamValue(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v))
      return { stream: null, warning: v != null ? 'stream-shape-invalid' : null };
    try {
      const json = JSON.stringify(v);
      if (!json || json.length > 65536) return { stream: null, warning: 'stream-too-large' };
      const stream = JSON.parse(json);
      if (!Object.keys(stream).length)
        return {
          stream: null,
          warning: 'stream-shape-invalid',
        }; /* DH0949D16-ZAI07 пустой stream не ready */
      return { stream, warning: sanitizeStreamShape(stream) ? 'stream-shape-invalid' : null };
    } catch (_e) {
      return { stream: null, warning: 'stream-shape-invalid' };
    }
  }
  return { decodeBattleResults, sanitizeStreamShape, cleanStreamValue };
});
