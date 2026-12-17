// replay-analytics229-stream.js — 2.3.0, распил
// renderer/replay-analytics229.js (1250 строк) ради ratchet ≤600:
// поток боя (encodeNick/findNick/parseStream: старт, позиции/тепловая
// карта, ХП/смерти, таймлайн) и карточка боя (battleCard: хитлог,
// команды, дельта против среднего на танке) вынесены дословно, без
// изменения поведения. UMD как родитель: в браузере грузится после
// replay-analytics229-core.js и ПЕРЕД replay-analytics229.js
// (root.ReplayAnalytics229Stream), в Node требует ядро сам и
// родитель реэкспортирует parseStream/battleCard (===).
((root, factory) => {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(require('./replay-analytics229-core.js'));
  else root.ReplayAnalytics229Stream = factory(root.ReplayAnalytics229Core);
})(typeof self !== 'undefined' ? self : this, (Core) => {
  const { num, safeStr, tsOf, cleanFeed, round1, aggregate, normResult } = Core;
  function encodeNick(name) {
    try {
      return new TextEncoder().encode(name);
    } catch (_e) {
      const bytes = [];
      const encoded = unescape(encodeURIComponent(name));
      for (let i = 0; i < encoded.length; i++) bytes.push(encoded.charCodeAt(i) & 0xff);
      return Uint8Array.from(bytes);
    }
  }
  const nickIndexCache = new WeakMap();
  function findNick(d, start, len, encodedNames) {
    // Точная граница 05 <len> <ник UTF-8>: подстрока внутри чужого ника
    // (Play внутри PlayerX) владельцем не считается.
    // ПРЕП-СКОРОСТЬ230: ники кодируются один раз на бой, а не на
    // каждый пакет создания сущности.
    // СКОРОСТЬ-РЕП230: один проход по пакету вместо скана на каждый
    // ник (14 игроков × длина пакета). Семантика та же: побеждает
    // первое имя в списке encodedNames, у которого есть совпадение,
    // а не самое раннее совпадение в пакете.
    let byLen = nickIndexCache.get(encodedNames);
    if (!byLen) {
      byLen = new Map();
      encodedNames.forEach((entry, idx) => {
        const n = entry.bytes.length;
        if (!n || n > 255) return;
        if (!byLen.has(n)) byLen.set(n, []);
        byLen.get(n).push({ entry, idx });
      });
      nickIndexCache.set(encodedNames, byLen);
    }
    if (!byLen.size) return null;
    let best = null;
    for (let i = 0; i + 2 <= len; i++) {
      if (d[start + i] !== 5) continue;
      const candidates = byLen.get(d[start + i + 1]);
      if (!candidates) continue;
      for (const { entry, idx } of candidates) {
        if (best && idx >= best.idx) continue;
        const bytes = entry.bytes;
        if (i + 2 + bytes.length > len) continue;
        let match = true;
        for (let j = 0; j < bytes.length; j++) {
          if (d[start + i + 2 + j] !== bytes[j]) {
            match = false;
            break;
          }
        }
        if (match) {
          best = { idx, name: entry.name };
          if (idx === 0) return best.name;
        }
      }
    }
    return best ? best.name : null;
  }
  function parseStream(input, players, ownerName) {
    const d = input instanceof Uint8Array ? input : new Uint8Array(input || []);
    if (d.length < 64) return null;
    let off = -1;
    for (let i = 12; i < Math.min(d.length, 256); i++) {
      if (d[i] === 10) {
        off = i + 1;
        break;
      }
    }
    if (off < 0) return null;
    // ПРЕП-СКОРОСТЬ230: ручные LE-чтения вместо DataView на каждый
    // пакет + float через scratch.
    const scratch = new ArrayBuffer(4);
    const scratchU = new Uint32Array(scratch);
    const scratchF = new Float32Array(scratch);
    const u32at = (o) => (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;
    const f32at = (o) => {
      scratchU[0] = u32at(o);
      return scratchF[0];
    };
    const teamByNick = new Map(); // CP28 __proto__ ник
    const names = [];
    // П28MU28-MU09: состав и длина ника капится и в самом parseStream.
    for (const p of Array.isArray(players) ? players.slice(0, 64) : []) {
      const n = p && (p.nickname || p.name);
      if (typeof n === 'string' && n && n.length <= 64) {
        names.push(n);
        teamByNick.set(n, p.team || null);
      }
    }
    if (typeof ownerName === 'string' && ownerName.length <= 64 && !names.includes(ownerName))
      names.push(ownerName);
    const encodedNames = names.map((name) => ({ name, bytes: encodeNick(name) }));
    const nickByEntity = {};
    const hpByEntity = {};
    const hpAtByEntity = {}; // C-230: время последнего HP по машине
    const deadEntities = new Set();
    const lastPosAt = {};
    const px = new Float32Array(20000);
    const pz = new Float32Array(20000);
    const pe = new Uint32Array(20000);
    let pointsKept = 0;
    let pointsTotal = 0;
    let boundKept = 300;
    const timeline = [];
    // HZ15: таймлайн ограничен в процессе парсинга (5000), не
    // slice(300) после накопления десятков тысяч событий.
    let timelineEvents = 0;
    let deathCount = 0;
    const pushTimeline = (e) => {
      timelineEvents++;
      if (e.kind === 'death') deathCount++;
      if (timeline.length < 5000) timeline.push(e);
    };
    let startAt = null;
    // П25BU-NV09: время старта известно до основного прохода (скан
    // заголовков пакетов): события ХП/позиций раньше старта не входят
    // в таймлайн и счётчики как факт боя.
    let startKnownAt = null;
    for (let so = off; so + 12 <= d.length; ) {
      const slen = u32at(so);
      if (slen > 1048576 || so + 12 + slen > d.length) break;
      if (u32at(so + 4) === 17) {
        const st = f32at(so + 8);
        if (Number.isFinite(st) && st >= 0 && st <= 3600) startKnownAt = st;
        break;
      }
      so += 12 + slen;
    }
    let endAt = 0;
    let packets = 0;
    let streamTruncated = false; // DH1029-EW04
    let ownerEntity = null;
    while (off + 12 <= d.length && packets < 2000000) {
      const len = u32at(off);
      const type = u32at(off + 4);
      const t = f32at(off + 8);
      if (len > 1048576 || off + 12 + len > d.length) {
        streamTruncated = true;
        break;
      } // DH1029-EW04
      const pOff = off + 12;
      packets++;
      // ПBB-230: отрицательное/нечисловое время пакета — мусор,
      // startAt=-5 и события до старта не выдумываем.
      if (!Number.isFinite(t) || t < 0 || t > 3600) {
        // CP27 вне боя
        off += 12 + len;
        continue;
      }
      if ((type === 5 || type === 7 || type === 10 || type === 17) && t > endAt && t < 3600)
        endAt = t; // П24BL-NK02 конец — только известные пакеты, мусорный тип длительность не фабрикует
      if (type === 17 && startAt == null) {
        startAt = t;
        pushTimeline({ t: round1(t), kind: 'start', label: 'Старт боя' });
      } else if (type === 5 && len > 100) {
        const entity = u32at(pOff);
        if (!nickByEntity[entity]) {
          const nick = findNick(d, pOff, len, encodedNames);
          if (nick) {
            nickByEntity[entity] = nick;
            if (nick === ownerName) ownerEntity = entity;
          }
        }
      } else if (type === 10 && len >= 24 && !(startKnownAt != null && t < startKnownAt)) {
        const entity = u32at(pOff);
        const x = f32at(pOff + 12);
        const z = f32at(pOff + 20);
        if (
          Number.isFinite(x) &&
          Number.isFinite(z) &&
          Math.abs(x) < 2000 &&
          Math.abs(z) < 2000 &&
          (lastPosAt[entity] == null || t - lastPosAt[entity] >= 1)
        ) {
          lastPosAt[entity] = t;
          pointsTotal++;
          if (pointsKept < 20000) {
            // CP29 cap
            px[pointsKept] = x;
            pz[pointsKept] = z;
            pe[pointsKept] = entity;
            pointsKept++;
            const ax = Math.abs(x);
            const az = Math.abs(z);
            if (ax > boundKept) boundKept = ax;
            if (az > boundKept) boundKept = az;
          }
        }
      } else if (type === 7 && len >= 14 && !(startKnownAt != null && t < startKnownAt)) {
        const entity = u32at(pOff);
        const prop = u32at(pOff + 4);
        if (prop === 3 && !deadEntities.has(entity)) {
          const hp = d[pOff + 12] | (d[pOff + 13] << 8);
          // Фронт C-230: HP выше физического капа 10000 и пакет из
          // прошлого — мусор/мутация, не урон и не смерть задним числом.
          if (hp > 10000 || (hpAtByEntity[entity] != null && t < hpAtByEntity[entity])) {
            off += 12 + len;
            continue;
          }
          hpAtByEntity[entity] = t;
          const prev = hpByEntity[entity];
          // CP26: первая обсервация HP=0 — смерть.
          if ((prev != null && hp < prev) || (prev == null && hp === 0)) {
            const nick = nickByEntity[entity] || null;
            pushTimeline({
              t: round1(t),
              kind: hp === 0 ? 'death' : 'hp',
              entity,
              nick,
              team: nick ? teamByNick.get(nick) || null : null,
              // ПLZ4-230: прежнее ХП неизвестно (первая смерть) —
              // честный null, а не NaN/undefined.
              hpFrom: prev == null ? null : prev,
              hpTo: hp,
              damage: prev == null ? null : prev - hp,
              mine: entity === ownerEntity,
              label:
                hp === 0
                  ? 'Смерть: ' + (nick || 'машина')
                  : (entity === ownerEntity
                      ? 'Получен урон '
                      : 'Потеря ХП: ' + (nick || 'машина') + ' −') +
                    (prev - hp),
            });
          }
          hpByEntity[entity] = hp;
          // ПBB-230: одна машина умирает один раз; ХП после смерти
          // (500 после 0) — не воскрешение и не вторая смерть.
          if (hp === 0) deadEntities.add(entity);
        }
      }
      off += 12 + len;
    }
    if (packets >= 2000000 && off + 12 <= d.length) streamTruncated = true; // DH1029-EW04 кап пакетов
    if (packets && off < d.length && off + 12 > d.length) streamTruncated = true; // обрезанный заголовок хвоста
    if (!packets) return null;
    const gridSize = 16;
    const grids = {
      mine: new Array(gridSize * gridSize).fill(0),
      allies: new Array(gridSize * gridSize).fill(0),
      enemies: new Array(gridSize * gridSize).fill(0),
      observed: new Array(gridSize * gridSize).fill(0),
    };
    const bound = Math.min(800, Math.ceil(boundKept / 50) * 50);
    const ownerTeam = ownerName ? teamByNick.get(ownerName) : null;
    for (let pi = 0; pi < pointsKept; pi++) {
      const p = { x: px[pi], z: pz[pi], entity: pe[pi] };
      const gx = Math.max(
        0,
        Math.min(gridSize - 1, Math.floor(((p.x + bound) / (2 * bound)) * gridSize)),
      );
      const gz = Math.max(
        0,
        Math.min(gridSize - 1, Math.floor(((p.z + bound) / (2 * bound)) * gridSize)),
      );
      const cell = gz * gridSize + gx;
      grids.observed[cell]++;
      const nick = nickByEntity[p.entity];
      if (p.entity === ownerEntity) grids.mine[cell]++;
      else if (nick && ownerTeam && teamByNick.get(nick) === ownerTeam) grids.allies[cell]++;
      else if (nick && ownerTeam && teamByNick.get(nick)) grids.enemies[cell]++;
    }
    // CP25: ретроспективная атрибуция после пакета создания.
    for (const e of timeline) {
      if (e.entity != null && nickByEntity[e.entity]) {
        e.nick = nickByEntity[e.entity];
        e.team = teamByNick.get(e.nick) || null;
        e.mine = e.entity === ownerEntity;
        if (e.kind === 'death') e.label = 'Смерть: ' + e.nick;
        // GU25-230: hp-label тоже ретроспективно, не «машина» владельца.
        else if (e.kind === 'hp')
          e.label = e.mine ? 'Получен урон ' + e.damage : 'Потеря ХП: ' + e.nick + ' −' + e.damage;
      }
    }
    timeline.sort((a, b) => a.t - b.t);
    return {
      packets,
      startAt: startAt == null ? null : round1(startAt),
      durationSecs: startAt == null ? null : round1(Math.max(0, endAt - startAt)), // П27GR-XO10: без пакета старта длительность не фабрикуется от нуля
      ownerEntity,
      entities: Object.keys(nickByEntity).length,
      deaths: deathCount,
      timeline: timeline.slice(0, 300),
      // ПLZ4-230: итог — реальное число событий; кап накопления
      // отдельным полем, а не подменой итога.
      timelineTotal: timelineEvents,
      timelineCap: 5000,
      truncated: streamTruncated,
      corrupt: streamTruncated,
      timelineTruncated: timelineEvents > 300 || streamTruncated, // DH1029-EW04
      heatmap: {
        size: gridSize,
        bound,
        grids,
        points: pointsKept,
        pointsTotal,
        // П25BU-NV10: позиция вне границы сетки (bound капится 800) —
        // тепловая карта честно помечена обрезанной, а не молча
        // складывает далёкие точки в крайнюю ячейку.
        truncated: pointsTotal > pointsKept || boundKept > bound,
      },
      note:
        'Позиции врагов — только наблюдаемые в засвете; выстрелы по пакетам не восстанавливаются.' +
        (streamTruncated
          ? ' Поток боя обрезан/повреждён в хвосте — таймлайн и смерти могут быть неполными.'
          : ''), // DH1029-EW04
    };
  }
  function battleCard(entryOrig, feed) {
    if (!entryOrig) return null;
    const sg = (o, k) => {
      try {
        return o == null ? undefined : o[k];
      } catch {
        return undefined;
      }
    }; /* DH1126D16-ZBR02 */
    const snap = (o) => {
      if (!o || typeof o !== 'object') return o;
      let keys;
      try {
        keys = Object.keys(o);
      } catch {
        return {};
      }
      const m = {};
      for (const k of keys) {
        const v = sg(o, k);
        if (v !== undefined) m[k] = v;
      }
      return m;
    };
    const entry = snap(entryOrig);
    if (Array.isArray(entry.players))
      entry.players = entry.players.map((pl) => (pl && typeof pl === 'object' ? snap(pl) : pl));
    if (entry.stream && typeof entry.stream === 'object') {
      entry.stream = snap(entry.stream);
      if (Array.isArray(entry.stream.timeline))
        entry.stream.timeline = entry.stream.timeline.map((e) =>
          e && typeof e === 'object' ? snap(e) : e,
        );
      if (entry.stream.heatmap && typeof entry.stream.heatmap === 'object') {
        entry.stream.heatmap = snap(entry.stream.heatmap);
        if (entry.stream.heatmap.grids && typeof entry.stream.heatmap.grids === 'object')
          entry.stream.heatmap.grids = snap(entry.stream.heatmap.grids);
      }
    }
    // ПBB-230: счётчики целые неотрицательные; неизвестное — null,
    // а не 0, невозможное (пробитий больше попаданий) — null, не clamp.
    const counter = (v, cap) => {
      const n = num(v);
      return n != null && Number.isInteger(n) && n >= 0 && (cap == null || n <= cap) ? n : null;
    };
    // ПEY5-230 (EY06) + П25CD-OP06: капы карточки — как парсер
    // реплея и карантин сессии (урон/ассист/блок 50000, фраги 14
    // для режимов с возрождением), честный бой 25000/8 не прочерк.
    const capped = (v, cap) => counter(v, cap);
    // П27GR-XO08: кредиты ±кап (бой в минус — норма), как aggregate.
    const creditsVal = (v) => {
      const n = num(v);
      return n != null && Number.isInteger(n) && n >= -10000000 && n <= 10000000 ? n : null;
    };
    const shots = capped(entry.shots, 1000);
    // DH1029-EW05: невозможные счётчики — null, не сырой факт.
    let hits = capped(entry.hits, 1000);
    let pens = capped(entry.penetrations, 1000);
    if (hits != null && shots != null && hits > shots) {
      hits = null;
      pens = null;
    } else if (pens != null && hits != null && pens > hits) pens = null;
    const dmg = capped(entry.damage, 50000);
    // П26DX-230 (TL03): числовой канон id — '0777' и 777 один бой/танк.
    const canonId230 = (v) => {
      const t = safeStr(v).trim();
      return /^[+-]?\d+$/.test(t) ? BigInt(t).toString() : t;
    };
    let selfPos = -1;
    try {
      selfPos = Array.isArray(feed) ? feed.indexOf(entryOrig) : -1;
    } catch {
      selfPos = -1;
    } /* DH1126D16-ZBR08 свой бой — по идентичности, снимок дедупа её теряет */
    let avgFeed = feed;
    try {
      avgFeed = selfPos >= 0 ? feed.filter((_, i) => i !== selfPos) : feed;
    } catch {
      avgFeed = feed;
    }
    const sameTank =
      entry.tankId == null
        ? []
        : cleanFeed(avgFeed).filter(
            (r) =>
              r.foreign !== true &&
              r.tankId != null &&
              canonId230(r.tankId) === canonId230(entry.tankId),
          ); // CP19 + П24BL-NK01 среднее карточки без чужих боёв
    const selfIdx =
      selfPos >= 0
        ? -1
        : sameTank.findIndex(
            (r) =>
              r === entry ||
              (entry.arenaId != null &&
                entry.arenaId !== '' &&
                canonId230(r.arenaId) === canonId230(entry.arenaId)) ||
              ((entry.arenaId == null || entry.arenaId === '') &&
                tsOf(r) === tsOf(entry) &&
                num(r.damage) === num(entry.damage) &&
                ((normResult(r) && normResult(r) === normResult(entry)) ||
                  r.result === entry.result)), // CP18 + П27GR-XO09 регистр/словарь исхода
          );
    if (selfIdx >= 0) sameTank.splice(selfIdx, 1);
    const mine = aggregate(sameTank);
    // ПCX2-230: карточка не несёт невозможные счётчики сырыми:
    // отрицательный урон записи/игрока — null «—», не факт.
    const cleanEntry = Object.assign({}, entry, {
      credits: creditsVal(entry.credits), // П27GR-XO08 автор не сырой
      damage: dmg,
      frags: capped(entry.frags, 14),
      xp: capped(entry.xp, 100000), // C-230: XP уравнителя выше 10000
      shots: shots,
      hits: hits,
      penetrations: pens,
      assisted: capped(entry.assisted, 50000),
      blocked: capped(entry.blocked, 50000),
      players: (Array.isArray(entry.players) ? entry.players : []).map((p) =>
        p && typeof p === 'object'
          ? Object.assign({}, p, {
              // Фронт C-230: bidi/control в нике вырезаются, клан-тег
              // вне формы 1-10 символов — null, не обрезанный факт.
              nickname:
                typeof p.nickname === 'string'
                  ? [...p.nickname.replace(/[\p{Cc}\p{Cf}]/gu, '')].slice(0, 128).join('')
                  : p.nickname,
              clanTag:
                typeof p.clanTag === 'string' &&
                /^(?=.*[\p{L}\p{N}])[\p{L}\p{N}_.-]{1,5}$/u.test(
                  p.clanTag.trim(),
                ) /* DH2114D16-ZIU05 тот же канон тега, что clanTagView */
                  ? p.clanTag.trim()
                  : null,
              damage: capped(p.damage, 50000),
              frags: capped(p.frags, 14),
              // DH1029-EW06: те же капы, что у автора карточки.
              assisted: capped(p.assisted, 50000),
              blocked: capped(p.blocked, 50000),
              shots: capped(p.shots, 1000),
              hits: (() => {
                const s2 = capped(p.shots, 1000);
                const h2 = capped(p.hits, 1000);
                return h2 != null && s2 != null && h2 > s2 ? null : h2;
              })(),
              penetrations: (() => {
                const s2 = capped(p.shots, 1000);
                const h2 = capped(p.hits, 1000);
                const p2 = capped(p.penetrations, 1000);
                return p2 != null && h2 != null && (p2 > h2 || (s2 != null && h2 > s2)) ? null : p2;
              })(),
              xp: capped(p.xp, 100000),
              credits: creditsVal(p.credits), // П27GR-XO08
              // GU27-230: team '1' строкой из импорта — та же команда 1.
              team: num(p.team) === 1 || num(p.team) === 2 ? num(p.team) : null,
            })
          : p,
      ),
    });
    return {
      entry: cleanEntry,
      hitlog: {
        shots,
        hits,
        penetrations: pens,
        frags: capped(entry.frags, 14),
        damage: dmg,
        accuracy: shots && hits != null && hits <= shots ? round1((100 * hits) / shots) : null,
        penRate: hits && pens != null && pens <= hits ? round1((100 * pens) / hits) : null,
        damagePerPen:
          pens && dmg != null && hits != null && pens <= hits ? Math.round(dmg / pens) : null, // CP20
        blocked: capped(entry.blocked, 50000),
        assisted: capped(entry.assisted, 50000),
      },
      // HZ14: копия таймлайна/heatmap — мутация карточки ленту не трогает.
      timeline:
        entry.stream && Array.isArray(entry.stream.timeline)
          ? entry.stream.timeline
              .slice(0, 1000)
              .map((e) => (e && typeof e === 'object' ? Object.assign({}, e) : e))
          : [],
      heatmap: entry.stream?.heatmap
        ? Object.assign({}, entry.stream.heatmap, {
            grids: entry.stream.heatmap.grids
              ? Object.fromEntries(
                  Object.entries(entry.stream.heatmap.grids).map(([k, v]) => [
                    k,
                    Array.isArray(v) ? v.slice() : v,
                  ]),
                )
              : entry.stream.heatmap.grids,
          })
        : null,
      streamNote: entry.stream
        ? typeof entry.stream.note === 'string'
          ? entry.stream.note.slice(0, 500) // П26DX-230 TL11
          : entry.stream.note
        : 'Поток боя появится после повторного импорта реплея.',
      // DH1029-EW04/EW07: флаги обрезки доходят до UI.
      streamTruncated: !!(
        entry.stream &&
        (entry.stream.truncated === true || entry.stream.corrupt === true)
      ),
      timelineTotal:
        entry.stream &&
        Number.isInteger(entry.stream.timelineTotal) &&
        entry.stream.timelineTotal >= 0
          ? entry.stream.timelineTotal
          : null,
      timelineTruncated: !!(
        entry.stream &&
        (entry.stream.timelineTruncated === true ||
          (Array.isArray(entry.stream.timeline) && entry.stream.timeline.length > 1000))
      ),
      unknownTeamPlayers: cleanEntry.players.filter(
        (p) => p && typeof p === 'object' && p.team !== 1 && p.team !== 2,
      ).length, // DH1029-EW06
      tankAverage: mine,
      damageDelta: mine.avgDamage != null && dmg != null ? dmg - mine.avgDamage : null,
      teams: [1, 2].map((team) => ({
        team,
        players: cleanEntry.players
          .filter((p) => p && typeof p === 'object' && p.team === team)
          .slice()
          .sort(
            (a, b) =>
              (num(b.damage) == null ? -Infinity : num(b.damage)) -
                (num(a.damage) == null ? -Infinity : num(a.damage)) ||
              // ПDH0304D16-UB02: равный урон — тай-брейк по нику и клану,
              // порядок не зависит от входа из реплея.
              String(a.nickname || '').localeCompare(String(b.nickname || ''), 'ru', {
                numeric: true,
              }) ||
              String(a.clanTag || '').localeCompare(String(b.clanTag || ''), 'ru', {
                numeric: true,
              }),
          ),
      })),
    };
  }
  return Object.freeze({ parseStream, battleCard });
});
