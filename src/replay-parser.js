/* Blitz Stats — парсер реплеев World of Tanks Blitz (.wotbreplay).
 * Чистый JavaScript, ноль зависимостей, работает в браузере и в Node.
 * Файл реплея никуда не отправляется: всё парсится локально.
 * Формат (документация eigenein/wotbreplay-parser, MIT): .wotbreplay —
 * ZIP (deflate): meta.json (playerName, mapId/mapName, battleDuration,
 * vehicleCompDescriptor, playerVehicleName…), battle_results.dat
 * (Python Pickle: (arena_unique_id, protobuf bytes)), data.wotreplay.
 *   Внутри protobuf — BattleResults: победитель, время, автор боя,
 *   игроки (ник, клан, команда, взвод) и результаты каждого
 *   (урон, фраги, опыт, кредиты, выстрелы, блокированный урон…).
 *
 * ВАЖНО про безопасность pickle: pickle в общем случае — исполняемый
 * формат. Здесь реализован строгий мини-парсер с белым списком опкодов:
 * поддерживаются только скаляры/байты/кортежи, никаких GLOBAL/REDUCE/
 * BUILD и т.п. Чужой .wotbreplay-файл не может выполнить код.
 *
 * Ограничения v1 (см. README.md):
 * - Карта имён карт — только те id, что задокументированы в парсере
 *   (до id 71, версия игры ~10.1, 2023 г.). Новые карты берутся из
 *   meta.mapName. Имена танков соперников — только tank_id, пока нет
 *   ключа WG для encyclopedia/vehicles (имена резолвит страница ленты).
 * - Поле mm_rating → отображаемый рейтинг = 3000 + mm_rating * 10.
 * - data.wotreplay (пакеты, таймлайн боя) не парсится.
 */
((root, factory) => {
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory(
      require('./replay-parser-core2.js'),
      require('./replay-parser-core3.js'),
    );
  else root.BlitzReplayParser = factory(root.BlitzReplayParserCore2, root.BlitzReplayParserCore3);
})(typeof self !== 'undefined' ? self : this, (Core2, Core3) => {
  // Распил порции 1–2 (2.3.0): фундамент — replay-parser-core2.js, decodeBattleResults — replay-parser-core3.js, всё дословно; здесь buildEntry/parseReplay.
  var { MAPS, ROOM_TYPES, cleanStr, mapName, prettifyVehicleName, readZip, parsePickleTuple, CAP_DAMAGE, teamDamage, sanitizeMeta, resultRu } = Core2; // biome-ignore format: компактно (лимит модуля)
  var { decodeBattleResults, sanitizeStreamShape } = Core3; // LU04: в core3 (ratchet)
  function buildEntry(br, meta, fileName, arenaId) {
    // сборка записи ленты
    if (!br.author) throw new Error('bad-results: в реплее нет данных автора боя');
    var anomalies = (br.anomalies || []).slice();
    // modeMapId: младшие 16 бит — карта, следующий байт — режим. map=0 — «карты нет», а не «Карта #0»: берём meta; мусор в старшем байте не должен перекрывать карту из meta.
    var mapLow = br.modeMapId != null ? br.modeMapId & 0xffff : null;
    if (br.modeMapId != null && br.modeMapId >>> 24 !== 0) anomalies.push('mode-map-high-byte');
    var metaMapId = meta && meta.mapId ? meta.mapId : null;
    // EM13-230: meta.mapId противоречит карте из результатов — аномалия.
    if (mapLow && metaMapId && mapLow !== metaMapId) anomalies.push('meta-map-id-mismatch');
    var mapId = mapLow ? mapLow : metaMapId;
    var modeByte = br.modeMapId != null ? (br.modeMapId >> 16) & 0xff : 0;
    var mode =
      br.modeMapId == null
        ? null
        : modeByte === 1
          ? 'Превосходство'
          : modeByte === 0
            ? 'Встречный бой'
            : 'Режим ' + modeByte;
    // Победа/поражение — только при валидных командах 1/2; явный winnerTeam=0 — ничья. Отсутствующий победитель/команда автора — unknown, а не выдуманная ничья в статистике сессии.
    var result = 'unknown';
    if (
      (br.winnerTeam === 1 || br.winnerTeam === 2) &&
      (br.author.team === 1 || br.author.team === 2)
    ) {
      result = br.winnerTeam === br.author.team ? 'win' : 'loss';
    } else if (br.winnerTeam === 0) {
      result = 'draw';
    }
    // Соединяем игроков и их результаты ПО account_id (порядки массивов players и player_results в реплее НЕ совпадают — это важно). Join только по валидному accountId; дубли результата/игрока — неоднозначность, а не «последний победил» и не join по undefined.
    var byAccount = new Map();
    var dupResults = new Set();
    br.playerResults.forEach((r) => {
      if (r.accountId == null) return;
      var key = String(r.accountId);
      if (byAccount.has(key)) dupResults.add(key);
      else byAccount.set(key, r);
    });
    dupResults.forEach((key) => {
      // AU20: дубль результата — аномалия записи, а не молчаливая потеря join (игрок останется без цифр, и это видно).
      anomalies.push('duplicate-player-result');
      byAccount.delete(key);
    });
    // Дедуп игроков по accountId: дубль в своей команде удваивал teamScore, один аккаунт в обеих командах считался в обеих.
    var seenPlayers = new Map();
    var uniquePlayers = [];
    br.players.forEach((p) => {
      if (p.accountId == null) {
        uniquePlayers.push(p);
        return;
      }
      var key = String(p.accountId);
      var prev = seenPlayers.get(key);
      if (prev) {
        anomalies.push(prev.team !== p.team ? 'player-on-both-teams' : 'duplicate-player');
        return;
      }
      seenPlayers.set(key, p);
      uniquePlayers.push(p);
    });
    // IQ13/LU02-230: orphan-результат не теряется молча; его известный неприписанный урон делает командный счёт неизвестным.
    var orphanDamage = false;
    br.playerResults.forEach((r) => {
      if (r.accountId != null && seenPlayers.has(String(r.accountId))) return;
      anomalies.push(
        r.accountId == null ? 'result-account-id-missing-or-invalid' : 'orphan-player-result',
      );
      if (r.damageDealt != null) orphanDamage = true;
    });
    var players = uniquePlayers.map((p) => {
      var r = p.accountId != null ? byAccount.get(String(p.accountId)) : null;
      return {
        accountId: p.accountId,
        nickname: p.nickname,
        clanTag: p.clanTag || null,
        team: p.team,
        platoonId: p.platoonId != null ? p.platoonId : null,
        // AU19: декодированные rank/очки победы не теряются на join.
        rank: p.rank != null ? p.rank : null,
        victoryPointsEarned: r ? r.victoryPointsEarned : null,
        victoryPointsSeized: r ? r.victoryPointsSeized : null,
        tankId: r ? r.tankId : null,
        damage: r ? r.damageDealt : null,
        frags: r ? r.nEnemiesDestroyed : null,
        xp: r ? r.baseXp : null,
        credits: r ? r.credits : null,
        shots: r ? r.nShots : null,
        hits: r ? r.nHitsDealt : null,
        penetrations: r ? r.nPenetrationsDealt : null,
        blocked: r ? r.damageBlocked : null,
        // EM12-230: сумма assisted капится тем же CAP_DAMAGE, что слагаемые: 100000+100000 — не факт боя, а null + аномалия.
        assisted: (() => {
          if (!r || r.damageAssisted1 == null || r.damageAssisted2 == null) return null;
          var sum = r.damageAssisted1 + r.damageAssisted2;
          if (sum > CAP_DAMAGE) {
            anomalies.push('assisted-over-cap');
            return null;
          }
          return sum;
        })(),
        rating: r ? r.displayRating : null,
      };
    });
    var meMatches =
      br.author.accountId != null
        ? players.filter((p) => String(p.accountId) === String(br.author.accountId))
        : [];
    var me = meMatches.length === 1 ? meMatches[0] : null;
    // methods36-D M21a: автор не нашёлся в players[] — frags/blocked/ assisted НЕИЗВЕСТНЫ (null + аномалия), а не выдуманные нули, которые сессия/экономика считали бы фактом.
    if (!me) anomalies.push('author-not-in-players');
    var authorStats = me || {
      tankId: meta ? meta.tankId : null,
      damage: br.author.damageDealt,
      frags: null,
      xp: null,
      shots: br.author.nShots,
      hits: br.author.nHits,
    };
    // methods36-D M21b: законы сохранения по всем игрокам и командам: hits<=shots, pens<=hits у каждого; Σ frags команды не больше числа врагов. Нарушение — аномалия записи, цифры не прячутся.
    players.forEach((pl) => {
      if (pl.shots != null && pl.hits != null && pl.hits > pl.shots)
        anomalies.push('player-hits-above-shots');
      if (pl.hits != null && pl.penetrations != null && pl.penetrations > pl.hits)
        anomalies.push('player-pens-above-hits');
    });
    [1, 2].forEach((team) => {
      var rows = players.filter((pl) => pl.team === team);
      var foes = players.filter((pl) => pl.team != null && pl.team !== team).length;
      if (!rows.length || !foes) return;
      // GH22: известные фраги выше числа врагов — нарушение и при null у товарища.
      var teamFrags = rows.reduce((sum, pl) => sum + (pl.frags != null ? pl.frags : 0), 0);
      if (teamFrags > foes) anomalies.push('team-frags-above-enemy-count');
    });
    // Кросс-инварианты author <-> собственный playerResult и экономики: противоречие не прячется, а помечается аномалией записи.
    if (
      me &&
      me.damage != null &&
      br.author.damageDealt != null &&
      me.damage !== br.author.damageDealt
    )
      anomalies.push('author-damage-mismatch');
    // AU22: команда автора против команды его же player-записи — противоречие помечается, результат боя по author.team честен.
    if (me && br.author.team != null && me.team != null && br.author.team !== me.team)
      anomalies.push('author-team-mismatch');
    if (
      me &&
      me.credits != null &&
      br.author.totalCredits != null &&
      br.author.totalCredits < me.credits
    )
      anomalies.push('credits-total-below-base');
    if (me && me.xp != null && br.author.totalXp != null && br.author.totalXp < me.xp)
      anomalies.push('xp-total-below-base');
    if (br.freeXp != null && br.author.totalXp != null && br.freeXp > br.author.totalXp)
      anomalies.push('free-xp-above-total-xp');
    // CP02: авторские hits/splashes выше shots — аномалия, как у игроков.
    if (br.author.nHits != null && br.author.nShots != null && br.author.nHits > br.author.nShots)
      anomalies.push('author-hits-above-shots');
    if (
      br.author.nSplashes != null &&
      br.author.nShots != null &&
      br.author.nSplashes > br.author.nShots
    )
      anomalies.push('author-splashes-above-shots');
    var penetrations = br.author.nPenetrations;
    if (penetrations != null && br.author.nHits != null && penetrations > br.author.nHits) {
      anomalies.push('penetrations-above-hits');
      penetrations = null;
    }
    var authorTeam = br.author.team != null ? br.author.team : me ? me.team : null;
    // DM29-230: author.team отсутствует, но команда автора известна из players[] (me.team) — результат считается по ней, а не теряется как unknown; fallback помечен аномалией.
    if (
      result === 'unknown' &&
      (br.winnerTeam === 1 || br.winnerTeam === 2) &&
      (authorTeam === 1 || authorTeam === 2)
    ) {
      result = br.winnerTeam === authorTeam ? 'win' : 'loss';
      anomalies.push('author-team-from-players');
    }
    var enemyCount =
      authorTeam != null
        ? players.filter((p) => p.team != null && p.team !== authorTeam).length
        : 0;
    if (enemyCount > 0 && authorStats.frags != null && authorStats.frags > enemyCount)
      anomalies.push('frags-above-enemy-count');
    // Meta не побеждает pickle: id дедупа и личность — из результатов; расхождение meta помечается, а не подменяет бой.
    if (
      meta &&
      meta.arenaUniqueId &&
      arenaId != null &&
      String(meta.arenaUniqueId) !== String(arenaId)
    )
      anomalies.push('meta-arena-id-mismatch');
    if (meta && meta.playerName && me && meta.playerName !== me.nickname)
      anomalies.push('meta-player-name-mismatch');
    var metaTankMismatch =
      meta &&
      meta.tankId != null &&
      authorStats.tankId != null &&
      meta.tankId !== authorStats.tankId;
    if (metaTankMismatch) anomalies.push('meta-tank-id-mismatch'); // DH1634-KO02
    if (meta && (meta.tankId != null || meta.playerVehicleName) && authorStats.tankId == null)
      anomalies.push(
        'meta-tank-unverified',
      ); /* DH2310D16-ZKG04 танк только из meta помечен, как имя PY11 */
    var entryId =
      arenaId != null ? String(arenaId) : meta && meta.arenaUniqueId ? meta.arenaUniqueId : '';
    var entryPlayerName = me ? me.nickname : null; // П29PY11 имя из непроверенной meta автором не выдаётся
    if (!me && meta && meta.playerName) anomalies.push('meta-player-name-unverified');
    var safeFileName = null;
    if (typeof fileName === 'string' && fileName) {
      // П28MU28-MU04/MU07: basename без ADS-хвоста и секрета в имени.
      var base = fileName.split('\0')[0].split(/[\\/]/).pop().split(':')[0];
      base = base
        .replace(
          /(?<![\p{L}\d_-])(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkeys?|keyboard|keybinds?|monkey|hockey|donkey|turkey)["']?\s*(?:[:=]|\s))((?:ключ(?:\s+(?:активации|лицензии|доступа|wg|wargaming|api|ssh))?|лицензионный\s+ключ|секретный\s+ключ|код(?:\s+активации)?|токен|секрет|пароль|логин|никнейм|ник|[A-Za-z0-9_-]{0,64}(?:api[-_]?key|access[-_]?token|refresh[-_]?token|licen[cs]e(?:[-_]?key)?|activation(?:[-_]?key|[-_]?code)?|private[-_]?key|secret(?:[-_]?key)?|token|password|passwd|passphrase|credential|auth|cookie|session|bearer|jwt|key|code|login|username)[A-Za-z0-9_-]{0,64}))["']?\s*(?:(?:это|is)\s+|[:=]\s*|->\s*|=>\s*|\s+-\s+|\s+)["'(`[]?(?:(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}|(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})(?:(?:\s+|[-_.]\s*)(?:[A-Z0-9]{4,8}|(?=[a-z0-9]*\d)[a-z0-9]{4,8})){2,})(?![A-Za-z0-9])/giu,
          '$1=[скрыто]',
        ) // DH0814D16-ZD01 групповой ключ после подписи целиком
        .replace(
          /(?<![A-Za-z0-9])(?:BS[-_ ])?[A-Za-z0-9]{4}(?:(?:\s+|[-_.]\s*)[A-Za-z0-9]{4}){3,}(?![A-Za-z0-9])|(?<![A-Za-z0-9])BS[-_][A-Za-z0-9]{4}(?:[-_][A-Za-z0-9]{1,4})+(?![A-Za-z0-9])|(?<![A-Za-z0-9])(?:[0-9a-fA-F]{8}(?:\s+|[-_.]\s*)){3}[0-9a-fA-F]{8}(?![A-Za-z0-9])/g,
          '[скрыто: ключ]',
        ); // DH0814D16-ZD01 голый групповой ключ целиком
      base = base.replace(/(token|secret|password|пароль|токен|секрет)[\s:=]+\S+/gi, '$1 [скрыто]');
      safeFileName = cleanStr(base, 255);
    }
    // Время боя: доверяем только правдоподобному (Blitz с 2014 г., не дальше 5 минут в будущее — иначе бой из «завтра» ломает порядок сессии); meta battleStartTime бывает в мс — нормализуем.
    var saneTs = (v) => {
      var n = Number(v);
      if (!Number.isFinite(n) || n <= 0) return null;
      var ms = n > 1e11 ? n : n * 1000;
      return ms >= Date.UTC(2014, 0, 1) && ms <= Date.now() + 300000 ? ms : null;
    };
    // IQ19-230: meta battleStartTime далеко от protobuf timestamp — аномалия.
    var pbTs = saneTs(br.timestampSecs);
    var metaTs = saneTs(meta && meta.battleStartTime);
    if (pbTs && metaTs && Math.abs(pbTs - metaTs) > 3600000)
      anomalies.push('meta-timestamp-mismatch');
    // П29PY09: конец боя в будущем — бой ещё не завершён, порядок сессии не врёт.
    var durSecsPY = br.durationSecs != null ? br.durationSecs : meta ? meta.battleDuration : null;
    var startTsPY = pbTs || metaTs;
    if (startTsPY && durSecsPY > 0 && startTsPY + durSecsPY * 1000 > Date.now() + 300000)
      anomalies.push('battle-end-in-future');
    var entry = {
      // Id дедупа — arena id из pickle, даже без meta.json.
      id: entryId,
      ts: saneTs(br.timestampSecs) || saneTs(meta && meta.battleStartTime) || null,
      result: result,
      roomType: br.roomType != null ? ROOM_TYPES[br.roomType] || 'Тип ' + br.roomType : null,
      roomTypeId: br.roomType,
      mode: mode,
      mapId: mapId,
      map: mapName(mapId, meta ? meta.mapName : null),
      // ПDIFFB4-230: длительность — из тега 5 итогов (100/100); meta.battleDuration только fallback (в ней загрузка +9–15 с).
      durationSecs: br.durationSecs != null ? br.durationSecs : meta ? meta.battleDuration : null,
      playerName: entryPlayerName,
      accountId: br.author.accountId,
      tankId: authorStats.tankId != null ? authorStats.tankId : meta ? meta.tankId : null,
      tankName: meta && !metaTankMismatch ? prettifyVehicleName(meta.playerVehicleName) : null, // DH1634-KO02: имя чужого танка meta не факт
      vehicleCode:
        meta && !metaTankMismatch
          ? cleanStr(meta.playerVehicleName, 128)
          : null /* DH2306D16-ZKD02 */,
      gameVersion: meta ? meta.version : null,
      damage: br.author.damageDealt,
      frags: authorStats.frags,
      xp: br.author.totalXp,
      baseXp: authorStats.xp != null ? authorStats.xp : null,
      credits: br.author.totalCredits,
      freeXp: br.freeXp,
      shots: br.author.nShots,
      hits: br.author.nHits,
      // AU19: сплеши автора и очки победы из результата — в запись.
      splashes: br.author.nSplashes,
      victoryPointsEarned: me ? me.victoryPointsEarned : null,
      victoryPointsSeized: me ? me.victoryPointsSeized : null,
      penetrations: penetrations,
      blocked: me ? me.blocked : null,
      assisted: me ? me.assisted : null,
      // Точность только при известных выстрелах/попаданиях и попаданиях <= выстрелов; противоречие — null, не clamp 100/0.
      accuracy:
        br.author.nShots != null &&
        br.author.nShots > 0 &&
        br.author.nHits != null &&
        br.author.nHits <= br.author.nShots
          ? Math.min(
              br.author.nHits < br.author.nShots ? 99.9 : 100, // П25CS-QH08: промах — не ровно 100
              Math.max(
                br.author.nHits > 0 ? 0.1 : 0,
                Math.round((br.author.nHits / br.author.nShots) * 1000) / 10,
              ),
            )
          : null,
      survived: br.author.hitpointsLeft != null ? br.author.hitpointsLeft > 0 : null,
      hitpointsLeft: br.author.hitpointsLeft,
      players: players,
      // AU21: список игроков/результатов обрезан капом — командный урон неизвестен, частичная сумма не выдаётся за факт.
      teamScore:
        orphanDamage ||
        // DH2049-H/F08-F10: неполный/противоречивый join (нечитаемый игрок, orphan-результат даже без урона, аккаунт в обеих командах, дубль результата) — командный счёт неизвестен,
        // частичная сумма не выдаётся за факт.
        anomalies.some((a) =>
          [
            'players-truncated',
            'results-truncated',
            'player-unreadable',
            'result-unreadable' /* DH2310D16-ZKG02 неполнота результатов — счёт неизвестен */,
            'player-wrong-wire-type',
            'result-wrong-wire-type',
            'player-info-wrong-wire-type',
            'result-info-wrong-wire-type',
            'player-account-id-missing-or-invalid',
            'orphan-player-result',
            'result-account-id-missing-or-invalid',
            'player-on-both-teams',
            'duplicate-player-result',
          ].includes(a),
        ) ||
        // IQ16-230: урон игрока без команды — командный счёт неизвестен.
        players.some((pl) => pl.team == null && pl.damage != null)
          ? { 1: null, 2: null }
          : {
              1: teamDamage(players, 1),
              2: teamDamage(players, 2),
            },
      fileName: safeFileName,
      parsedAt: Date.now(),
      masteryDegree: br.masteryDegree != null ? br.masteryDegree : null,
      masterByTank: br.masterByTank || null,
      parser: 'blitz-replay-js/1.0',
    };
    // CP08 + IL06-230: дедуп и кап аномалий ≤20 с пометкой обрезки,
    // как в decode; командный счёт выше считался по полному списку.
    var uniqAnomalies = [...new Set(anomalies)];
    // LU01-230: players/results-truncated переживают кап (полнота счёта).
    var critAnomalies = uniqAnomalies.filter(
      (a) =>
        [
          'players-truncated',
          'results-truncated',
          'player-unreadable',
          'result-unreadable',
          'player-wrong-wire-type',
          'result-wrong-wire-type',
        ].includes(a) /* DH2310D16-ZKG02 критичные аномалии переживают кап */,
    );
    if (uniqAnomalies.length)
      entry.anomalies =
        uniqAnomalies.length > 20
          ? critAnomalies.concat(
              uniqAnomalies
                .filter((a) => critAnomalies.indexOf(a) === -1)
                .slice(0, 19 - critAnomalies.length),
              'anomalies-truncated',
            )
          : uniqAnomalies;
    return entry;
  }
  // ---------- главная точка входа ----------
  async function parseReplay(input, fileName, streamParser) {
    var buf;
    // IL02/IL03-230: размер капится ДО arrayBuffer (size=1e12 не
    // аллоцируется), зависший arrayBuffer ограничен таймаутом, как
    // streamParser; реальный реплей — единицы МБ, cap с запасом.
    var MAX_REPLAY_BYTES = 64 * 1024 * 1024;
    var tooLarge = () => new Error('bad-replay: файл реплея too large, размер превышает cap 64 МБ');
    if (input instanceof ArrayBuffer) {
      if (input.byteLength > MAX_REPLAY_BYTES) throw tooLarge();
      buf = new Uint8Array(input);
    } else if (input instanceof Uint8Array) {
      if (input.length > MAX_REPLAY_BYTES) throw tooLarge();
      buf = input;
    } else if (input && typeof input.arrayBuffer === 'function') {
      if (
        typeof input.size === 'number' &&
        (!Number.isFinite(input.size) || input.size < 0 || input.size > MAX_REPLAY_BYTES)
      )
        throw tooLarge();
      var abTimerZDL = null; /* DH1334D16-ZDL08 таймер снимается после чтения */
      var ab = await Promise.race([
        (async () => input.arrayBuffer())(),
        new Promise((_, reject) => {
          abTimerZDL = setTimeout(
            () =>
              reject(
                new Error('bad-replay: чтение файла timeout (arrayBuffer не ответил за 30 с)'),
              ),
            30000, // П23CG-HD06: кап файла 64 МБ — секунды, не 200 мс
          );
          if (abTimerZDL && typeof abTimerZDL.unref === 'function') abTimerZDL.unref();
        }),
      ]).finally(() => clearTimeout(abTimerZDL));
      if (!(ab instanceof ArrayBuffer) && !ArrayBuffer.isView(ab))
        throw new Error('bad-replay: arrayBuffer вернул не байты');
      if (ab.byteLength > MAX_REPLAY_BYTES) throw tooLarge(); // size мог соврать
      buf = ab instanceof Uint8Array ? ab : new Uint8Array(ab);
    } else throw new Error('parseReplay: нужен ArrayBuffer, Uint8Array или File/Blob');
    // Распаковываем только нужное: data.wotreplay без streamParser не
    // трогаем вовсе (100 МБ inflate+CRC ради ничего), meta читаем
    // отдельно — её битый deflate/JSON не убивает импорт боя, но и не
    // молчит: предупреждение попадает в запись.
    var warnings = [];
    // ПРЕП-СКОРОСТЬ230: один проход ZIP по всем нужным записям
    // вместо трёх сканирований. Битый meta/stream не убивает бой:
    // при ошибке одного прохода — откат к раздельным чтениям.
    var zipCaps = {
      'battle_results.dat': 2 * 1024 * 1024,
      'meta.json': 1024 * 1024,
      'data.wotreplay': 32 * 1024 * 1024,
    };
    var wanted = streamParser
      ? ['battle_results.dat', 'meta.json', 'data.wotreplay']
      : ['battle_results.dat', 'meta.json'];
    var files = null;
    var singlePass = true;
    try {
      files = await readZip(buf, { only: wanted, caps: zipCaps });
    } catch (_e) {
      singlePass = false;
      files = await readZip(buf, { only: ['battle_results.dat'], caps: zipCaps });
      if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
    }
    for (const droppedName of files.droppedForeign || [])
      warnings.push(
        droppedName === 'meta.json'
          ? 'meta-outside-anchor-folder'
          : droppedName === 'data.wotreplay'
            ? 'stream-outside-anchor-folder'
            : 'entry-outside-anchor-folder',
      ); /* DH0949D16-ZAI04 */
    if (!files.has('battle_results.dat')) {
      throw new Error(
        'bad-replay: в архиве нет battle_results.dat — это не реплей Blitz или файл повреждён',
      );
    }
    var meta = null;
    try {
      var metaFiles = singlePass
        ? files
        : await readZip(buf, {
            only: ['battle_results.dat', 'meta.json'],
            caps: zipCaps,
          }); /* DH2310D16-ZKG01 якорь папки и в fallback */
      if (!singlePass)
        for (const dn of metaFiles.droppedForeign || [])
          warnings.push(
            dn === 'meta.json' ? 'meta-outside-anchor-folder' : 'entry-outside-anchor-folder',
          ); /* DH2310D16-ZKG01 */
      if (metaFiles.has('meta.json')) {
        // AU18: настоящая meta — килобайты; мегабайты не парсим молча.
        if (metaFiles.get('meta.json').length > 1024 * 1024) {
          warnings.push('meta-too-large');
        } else {
          // П29PY01: битый UTF-8 meta — предупреждение и null-имена, не replacement.
          var metaText = null;
          try {
            metaText = new TextDecoder('utf-8', { fatal: true }).decode(metaFiles.get('meta.json'));
          } catch (_e) {
            warnings.push('meta-invalid-utf8');
          }
          if (metaText != null) {
            // IQ18-230 + П24BL-NK06: дубли ЛЮБЫХ ключей верхнего уровня
            // meta — предупреждение, не тихий last-wins (сканер учитывает
            // строки и вложенность, ключи внутри значений не считаются).
            var metaKeyScan = (() => {
              const seenKeys = new Set();
              let hasVersionKey = false;
              let depth = 0;
              let inStr = false;
              let esc = false;
              let strStart = -1;
              for (let i = 0; i < metaText.length; i++) {
                const ch = metaText[i];
                if (inStr) {
                  if (esc) esc = false;
                  else if (ch === '\\') esc = true;
                  else if (ch === '"') {
                    inStr = false;
                    if (depth === 1) {
                      let j = i + 1;
                      while (j < metaText.length && /\s/.test(metaText[j])) j++;
                      if (metaText[j] === ':') {
                        // П25BU-NV06: ключ декодируется как JSON-строка —
                        // экранированная форма того же ключа не обходит
                        // сканер дублей и поиск version.
                        let key = metaText.slice(strStart + 1, i);
                        try {
                          key = JSON.parse('"' + key + '"');
                        } catch (_e) {
                          if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
                        }
                        if (key === 'version') hasVersionKey = true;
                        if (seenKeys.has(key)) return { dup: true, hasVersionKey };
                        seenKeys.add(key);
                      }
                    }
                  }
                } else if (ch === '"') {
                  inStr = true;
                  strStart = i;
                } else if (ch === '{' || ch === '[') depth++;
                else if (ch === '}' || ch === ']') depth--;
              }
              return { dup: false, hasVersionKey };
            })();
            if (metaKeyScan.dup) warnings.push('meta-duplicate-keys');
            meta = sanitizeMeta(JSON.parse(metaText));
            // П24BL-NK07: мусорная/чужая версия названа, не факт.
            if (meta && !meta.version && metaKeyScan.hasVersionKey)
              warnings.push('meta-version-unknown');
            if (!meta) warnings.push('meta-invalid');
          }
        }
      }
    } catch (_e) {
      meta = null;
      // IQ10-230: cap meta до inflate — отдельное честное предупреждение.
      warnings.push(_e && /cap/.test(_e.message) ? 'meta-too-large' : 'meta-unreadable');
    }
    var dat = files.get('battle_results.dat');
    // CP06: результаты боя — килобайты; мегабайты не парсим.
    if (dat.length > 2 * 1024 * 1024)
      throw new Error('bad-replay: battle_results.dat too large, размер превышает cap 2 МБ');
    var tuple = parsePickleTuple(dat);
    if (!Array.isArray(tuple) || tuple.length !== 2) {
      throw new Error('bad-pickle: battle_results.dat — не кортеж (arena_id, protobuf)');
    }
    var arenaRaw = tuple[0];
    var arenaId =
      // EM14-230: arena_id — id до 19 цифр (как meta), LONG на 32
      // байта с 75-значным id — не реплей, а мусор/подмена.
      typeof arenaRaw === 'bigint' && arenaRaw > 0n && String(arenaRaw).length <= 19
        ? String(arenaRaw)
        : typeof arenaRaw === 'number' && Number.isSafeInteger(arenaRaw) && arenaRaw > 0
          ? String(arenaRaw)
          : typeof arenaRaw === 'string' && /^[1-9]\d{0,18}$/.test(arenaRaw)
            ? arenaRaw
            : null;
    // EM14-230: положительный, но сверхдлинный arena_id не убивает бой:
    // id неизвестен (''), а не 75-значная строка в дедупе/сессии.
    var arenaTooLong =
      (typeof arenaRaw === 'bigint' && arenaRaw > 0n) ||
      (typeof arenaRaw === 'string' && /^[1-9]\d+$/.test(arenaRaw));
    if (arenaId == null && !arenaTooLong)
      throw new Error('bad-pickle: arena_id не положительный id');
    if (arenaId == null && arenaTooLong) warnings.push('arena-id-too-long'); // GH18 не тихий ''-id
    var pb = tuple[1];
    if (!(pb instanceof Uint8Array))
      throw new Error('bad-pickle: второй элемент кортежа — не байты');
    var br = decodeBattleResults(pb);
    if (meta && !meta.arenaUniqueId) meta.arenaUniqueId = arenaId;
    var entry = buildEntry(br, meta, fileName, arenaId);
    if (streamParser) {
      try {
        var streamFiles = singlePass
          ? files
          : await readZip(buf, {
              only: ['battle_results.dat', 'data.wotreplay'],
              caps: zipCaps,
            }); /* DH2310D16-ZKG01 якорь папки потока в fallback */
        if (!singlePass)
          for (const dn of streamFiles.droppedForeign || [])
            if (dn === 'data.wotreplay')
              warnings.push('stream-outside-anchor-folder'); /* DH2310D16-ZKG01 */
        if (!streamFiles.has('data.wotreplay')) {
          entry.stream = null;
          if (!warnings.includes('stream-outside-anchor-folder'))
            warnings.push('stream-missing-data'); /* DH2310D16-ZKG03 паритет с воркером */
        } else if (streamFiles.has('data.wotreplay')) {
          // AU16: парсер потока получает копии игроков (мутация не
          // отравляет запись), а результат капается по размеру —
          // мегабайтный/циклический stream в запись не попадает.
          // IQ23-230: зависший streamParser не вешает импорт боя.
          var streamTimerZDL = null; /* DH1334D16-ZDL08 */
          var streamResult = await Promise.race([
            Promise.resolve().then(() =>
              streamParser(
                streamFiles.get('data.wotreplay'),
                entry.players.map((p) => Object.assign({}, p)),
                entry.playerName,
              ),
            ),
            new Promise((_, reject) => {
              streamTimerZDL = setTimeout(
                () => reject(new Error('stream-timeout')),
                30000,
              ); /* DH1334D16-ZDL08 */
              if (streamTimerZDL && typeof streamTimerZDL.unref === 'function')
                streamTimerZDL.unref();
            }), // П23CG-HD06: поток до 32 МБ — секунды
          ]).finally(() => clearTimeout(streamTimerZDL));
          var streamJson = streamResult == null ? '' : JSON.stringify(streamResult);
          // FR15-230: undefined/функция от streamParser — не «stream:
          // undefined» в записи, а честный null с предупреждением.
          if (streamResult === undefined || streamJson === undefined) {
            entry.stream = null;
            warnings.push('stream-parse-empty');
          } else if (streamJson && streamJson.length > 65536) {
            entry.stream = null;
            warnings.push('stream-too-large');
          } else {
            // IQ22-230: клон через JSON — внешняя мутация запись не трогает.
            entry.stream = streamJson ? JSON.parse(streamJson) : streamResult;
            // IL05-230: форма валидируется (mastery/marks/tier), примитив
            // вместо объекта — не stream, а честный null с предупреждением.
            if (
              entry.stream &&
              typeof entry.stream === 'object' &&
              !Array.isArray(entry.stream) &&
              Object.keys(entry.stream).length > 0
            ) {
              if (sanitizeStreamShape(entry.stream))
                warnings.push('stream-shape-invalid'); /* DH0949D16-ZAI07 */
            } else if (entry.stream != null) {
              entry.stream = null;
              warnings.push('stream-shape-invalid');
            }
          }
        }
      } catch (_e) {
        // Сбой потока не роняет импорт, но и не молчит: без предупреждения
        // исчезновение знаков классности из потока неотличимо от их отсутствия.
        entry.stream = null;
        warnings.push(
          _e && /cap/.test(_e.message)
            ? 'stream-too-large' // IQ11-230
            : _e && _e.message === 'stream-timeout'
              ? 'stream-parse-timeout'
              : 'stream-parse-failed',
        );
      }
    }
    if (warnings.length) entry.warnings = warnings;
    return entry; // 2.2.9: таймлайн/тепловая карта из потока, сбой потока не роняет импорт
  }
  return {
    parseReplay: parseReplay,
    parsePickleTuple: parsePickleTuple,
    decodeBattleResults: decodeBattleResults,
    readZip: readZip,
    resultRu: resultRu,
    // Копии: мутация экспорта потребителем не отравляет парсер.
    MAPS: Object.assign({}, MAPS),
    ROOM_TYPES: Object.assign({}, ROOM_TYPES),
    prettifyVehicleName: prettifyVehicleName,
    mapName: mapName, // ADD-H1: имя карты (Sierra Picada) проверяемо
  };
});
