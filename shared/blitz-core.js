// Blitz Stats — общий модуль сайта и приложения (shared/blitz-core.js).
//
// Один источник правды для чистой логики, которая раньше жила в двух
// копиях: web-blitz.js (сайт, приватный репозиторий blitz-stats-web)
// и main.js (приложение .exe, src-build/). Баги в этих функциях
// чинились дважды и расходились: на 10.12.2026 найдено, что
// masteryFromAchievements на сайте уже исправлен (2.1.10.22: степень
// знака 1–4), а в .exe ещё старое «> 0 → Мастер»; buildCareer на сайте
// отдаёт сырые счётчики (survived/hits/shots/xp) для дельт по периодам,
// а в .exe их нет; survival считается по-разному. Канонические версии
// здесь — слияние обеих, расхождения перечислены в shared/README.md.
//
// UMD + IIFE: в браузере — window.BlitzCore, в Node/Electron —
// require('./shared/blitz-core.js'). IIFE обязателен: top-level const
// двух classic-<script> живут в одной глобальной лексической области,
// и TRACK_STAT_KEYS / ACCOUNT_INFO_FIELDS без обёртки конфликтовали
// бы с теми же именами в web-blitz.js. Никаких секретов и ключей:
// модуль не хранит application_id, ключ передаётся вызывающим кодом.
// Версия модуля НЕ связана с версией сайта/приложения (см. README).
// @ts-check

/** @typedef {'eu'|'na'|'asia'} WgRegion */
/** @typedef {{ account_id: number, nickname: string, region: WgRegion }} WgAccount */
/** @typedef {{ battles: number, wins: number, damage: number }} Totals3 */
/** @typedef {{ ok: true, key: string } | { ok: false, reason: string, message: string }} ApiKeyCheck */
/** @typedef {(url: string, timeoutMs?: number) => Promise<string>} FetchJsonFn */

(() => {
  'use strict';

  /** Ключи дельт по танкам в отслеживании/сессии (одинаковы в обоих приложениях). */
  const TRACK_STAT_KEYS = [
    'losses',
    'damageReceived',
    'frags',
    'survived',
    'winSurvived',
    'shots',
    'hits',
    'xp',
    'capture',
    'droppedCapture',
    'battleTime',
  ];

  /** Поля account/info: без battle_life_time — оно лежит в private (нужен access_token), запрос top-level роняет весь запрос с INVALID_FIELDS. */
  const ACCOUNT_INFO_FIELDS =
    'nickname,updated_at,statistics.all.battles,statistics.all.wins,statistics.all.losses,statistics.all.damage_dealt,statistics.all.damage_received,statistics.all.frags,statistics.all.spotted,statistics.all.hits,statistics.all.shots,statistics.all.survived_battles,statistics.all.xp,statistics.rating.battles,statistics.rating.wins,statistics.rating.losses,statistics.rating.damage_dealt,statistics.rating.mm_rating';

  /** Рабочий адрес картинок наград Wargaming (статика 2.77.0, путь wot, только big). */
  const WG_ACH_BASE = 'https://api.worldoftanks.eu/static/2.77.0/wot/encyclopedia/achievement/big/';
  /** База иконок танков BlitzKit. */
  const BLITZKIT_TANK_BASE = 'https://api.blitzkit.app/tanks/';

  /**
   * Хост Wargaming API по региону.
   * @param {string} region
   * @returns {string}
   */
  function apiHost(region) {
    return region === 'na'
      ? 'api.wotblitz.com'
      : region === 'asia'
        ? 'api.wotblitz.asia'
        : 'api.wotblitz.eu';
  }

  /**
   * Сравнение версий вида "2.1.10.22": -1 / 0 / 1. Сравниваются ВСЕ
   * компоненты: исходники сравнивали только первые три, поэтому
   * 2.1.10.22 и 2.1.10.21 считались равными (латентный баг — версии
   * сайта четырёхкомпонентные). Исправлено в канонической версии.
   * @param {string} a
   * @param {string} b
   * @returns {number}
   */
  function compareVersions(a, b) {
    const pa = String(a || '0')
      .split('.')
      .map((x) => parseInt(x, 10) || 0);
    const pb = String(b || '0')
      .split('.')
      .map((x) => parseInt(x, 10) || 0);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1;
    }
    return 0;
  }

  /**
   * Разбор latest.yml канала OTA (electron-updater): version, URL
   * установщика, размер, дата релиза. URL обязан быть полным адресом
   * ассета GitHub Release — относительное имя файла резолвится против
   * raw.githubusercontent.com и даёт 404 (урок 2.1.15).
   * @param {string} text
   * @returns {{ version: string, downloadUrl: string|null, size: number|null, releaseDate: string }|null} null, когда версии в файле нет
   */
  function parseLatestYml(text) {
    if (!text) return null;
    const ver = String(text).match(/^version:\s*['"]?([0-9]+\.[0-9]+\.[0-9]+)['"]?/m);
    if (!ver) return null;
    // Ссылка лежит под files: как "  - url: ..." — после отступа идёт "- ",
    // поэтому /^\\s+url:/ её не находит (баг 2.1.9.9: downloadUrl был null).
    const urlM = String(text).match(/^\s*-?\s*url:\s*(\S+)/m);
    const sizeM = String(text).match(/^\s+size:\s*(\d+)/m);
    const dateM = String(text).match(/^releaseDate:\s*['"]?([^'"\n]+)['"]?/m);
    return {
      version: ver[1],
      downloadUrl: urlM ? urlM[1] : null,
      size: sizeM ? Number(sizeM[1]) : null,
      releaseDate: dateM ? dateM[1].trim() : '',
    };
  }

  /**
   * Карьера из ответа account/info. Поле tournamentBattles всегда 0:
   * API турниры в account/info не отдаёт, цифра не выдумывается.
   * Сырые счётчики survived/hits/shots/xp — для дельт по периодам.
   * survival: 0 при боях без выживаний (честный 0, а не «—»).
   * @param {number} id
   * @param {any} info ответ account/info для аккаунта
   * @returns {any}
   */
  function buildCareer(id, info) {
    const all = (info.statistics && info.statistics.all) || {};
    const rating = (info.statistics && info.statistics.rating) || {};
    const b = all.battles || 0;
    return {
      nickname: info.nickname,
      accountId: id,
      totalBattles: b + (rating.battles || 0),
      regularBattles: b,
      ratedBattles: rating.battles || 0,
      ratedWins: rating.wins || 0,
      // Средний урон рейтинга API ПУБЛИКУЕТ (statistics.rating.damage_dealt).
      // mm_rating — число матчмейкинг-рейтинга; названия лиг/дивизионов
      // API не публикует, поэтому они никогда не показываются.
      ratedWinrate: rating.battles
        ? +((100 * (rating.wins || 0)) / rating.battles).toFixed(2)
        : null,
      ratedAvgDamage:
        rating.battles && rating.damage_dealt
          ? Math.round(rating.damage_dealt / rating.battles)
          : null,
      ratedLosses: rating.losses || 0,
      ratedDamageDealt: rating.damage_dealt || 0,
      ratedMmRating: rating.mm_rating == null ? null : rating.mm_rating,
      tournamentBattles: 0,
      wins: all.wins || 0,
      losses: all.losses || 0,
      winrate: b ? +((100 * (all.wins || 0)) / b).toFixed(2) : null,
      avgDamage: b ? Math.round((all.damage_dealt || 0) / b) : null,
      avgXp: b ? Math.round((all.xp || 0) / b) : null,
      // battle_life_time живёт в PRIVATE (нужен access_token); читается
      // защитно, null при отсутствии (UI показывает «—»).
      battleTime: (info.private && info.private.battle_life_time) || info.battle_life_time || null,
      avgBattleTime:
        ((info.private && info.private.battle_life_time) || info.battle_life_time) && b
          ? Math.round(
              ((info.private && info.private.battle_life_time) || info.battle_life_time) / b,
            )
          : null,
      // updated_at (unix-секунды) — когда WG последний раз обновлял данные
      // аккаунта на своей стороне; честный сигнал свежести для UI.
      updatedAt: info.updated_at ? info.updated_at * 1000 : null,
      hitRate: all.shots ? +((100 * (all.hits || 0)) / all.shots).toFixed(2) : null,
      survival: b ? +((100 * (all.survived_battles || 0)) / b).toFixed(2) : null,
      avgSpotted: b ? +((all.spotted || 0) / b).toFixed(2) : null,
      damageDealt: all.damage_dealt || 0,
      damageReceived: all.damage_received || 0,
      damageRatio: all.damage_received
        ? +((all.damage_dealt || 0) / all.damage_received).toFixed(2)
        : null,
      destructionRatio:
        b - (all.survived_battles || 0) > 0
          ? +((all.frags || 0) / (b - (all.survived_battles || 0))).toFixed(2)
          : null,
      frags: all.frags || 0,
      deaths: b - (all.survived_battles || 0),
      survived: all.survived_battles || 0,
      hits: all.hits || 0,
      shots: all.shots || 0,
      xp: all.xp || 0,
      fragsPerBattle: b ? +((all.frags || 0) / b).toFixed(2) : null,
      recordDamage: null,
      recordFrags: null,
      recordXp: null,
      wins365: null,
      battles365: null,
      winrate365: null,
      sourceLabel: 'Живые данные Wargaming API',
    };
  }

  /**
   * Нормализация ответа tanks/stats в список записей. WG возвращает
   * data[account_id] обычно массивом, но встречаются null, пустой массив,
   * один объект вместо массива и объект по tank_id.
   * @param {any} raw
   * @returns {any[]}
   */
  function normalizeTankStatsList(raw) {
    if (Array.isArray(raw)) return raw;
    if (raw && typeof raw === 'object') {
      if (raw.tank_id != null) return [raw];
      return Object.values(raw);
    }
    return [];
  }

  /**
   * @param {any} d ответ tanks/stats целиком
   * @param {number|string} accountId
   * @returns {any[]}
   */
  function normalizeTankStatsData(d, accountId) {
    if (!d || !d.data) return [];
    const entry = d.data[accountId];
    if (entry !== undefined) return normalizeTankStatsList(entry);
    if (Array.isArray(d.data)) return normalizeTankStatsList(d.data);
    return [];
  }

  /**
   * Одна запись tanks/stats → плоская запись для отслеживания/сессии.
   * mastery: 0 = нет знака, 1 = III класс, 2 = II класс, 3 = I класс,
   * 4 = Мастер. Строковое «4» от API/моков приводится через Number().
   * @param {any} t
   * @returns {any}
   */
  function tankStatsEntry(t) {
    const st = (t && t.all) || {};
    const num = (v) => (v == null ? undefined : v);
    return {
      battles: st.battles || 0,
      wins: st.wins || 0,
      damage: st.damage_dealt || 0,
      losses: num(st.losses),
      damageReceived: num(st.damage_received),
      frags: num(st.frags),
      survived: num(st.survived_battles),
      winSurvived: num(st.win_and_survived),
      shots: num(st.shots),
      hits: num(st.hits),
      xp: num(st.xp),
      capture: num(st.capture_points),
      droppedCapture: num(st.dropped_capture_points),
      battleTime: num(t.battle_life_time != null ? t.battle_life_time : st.battle_time),
      mastery: t && t.mark_of_mastery != null ? Number(t.mark_of_mastery) || 0 : 0,
    };
  }

  /**
   * Дельта счётчика: undefined, когда сравнить нельзя (нет базы).
   * @param {number|undefined} cur
   * @param {number|undefined} base
   * @returns {number|undefined}
   */
  function deltaField(cur, base) {
    if (cur == null || base == null) return undefined;
    return Math.max(0, cur - base);
  }

  /**
   * @param {any} career карьера (buildCareer)
   * @returns {Totals3}
   */
  function trackingTotals(career) {
    return {
      battles: (career && career.regularBattles) || 0,
      wins: (career && career.wins) || 0,
      damage: (career && career.damageDealt) || 0,
    };
  }

  /**
   * Вид отслеживания: дельты по танкам с начала отслеживания.
   * tracking — объект store.tracking {startedAt, nickname, baseTotal,
   * baseTanks, meta, fieldsV2}; curTanks — карта tankId → tankStatsEntry;
   * career — текущая карьера. mastery — НЕ дельта, а текущее значение
   * танка; image — из меты, иначе иконка BlitzKit (не пустая строка).
   * @param {any} tracking
   * @param {any} curTanks
   * @param {any} career
   * @returns {any}
   */
  function computeTrackingView(tracking, curTanks, career) {
    const t = tracking;
    if (!t) return null;
    const total = {
      battles: Math.max(0, ((career && career.regularBattles) || 0) - (t.baseTotal.battles || 0)),
      wins: Math.max(0, ((career && career.wins) || 0) - (t.baseTotal.wins || 0)),
      damage: Math.max(0, ((career && career.damageDealt) || 0) - (t.baseTotal.damage || 0)),
    };
    total.winrate = total.battles ? +((100 * total.wins) / total.battles).toFixed(2) : null;
    const rows = [];
    const totalStats = { battles: total.battles, wins: total.wins, damage: total.damage };
    for (const [id, cur] of Object.entries(curTanks || {})) {
      const base = (t.baseTanks && t.baseTanks[id]) || { battles: 0, wins: 0, damage: 0 };
      const b = Math.max(0, (cur.battles || 0) - (base.battles || 0));
      if (!b) continue;
      const w = Math.max(0, (cur.wins || 0) - (base.wins || 0));
      const dmg = Math.max(0, (cur.damage || 0) - (base.damage || 0));
      const meta = (t.meta && t.meta[id]) || {};
      const stats = { battles: b, wins: w, damage: dmg };
      for (const k of TRACK_STAT_KEYS) {
        const dv = deltaField(cur[k], base[k]);
        stats[k] = dv;
        if (dv !== undefined) totalStats[k] = (totalStats[k] || 0) + dv;
      }
      stats.mastery = cur.mastery || 0;
      rows.push({
        tankId: Number(id),
        name: meta.name || 'Неизвестный танк',
        unknown: !meta.name,
        tier: meta.tier || '',
        nation: meta.nation || '',
        type: meta.type || '',
        image: meta.image || blitzkitTankIcon(id, 'big'),
        imageLarge: meta.imageLarge || blitzkitTankIcon(id, 'big'),
        battles: b,
        wins: w,
        winrate: +((100 * w) / b).toFixed(2),
        damage: dmg,
        avgDamage: b ? Math.round(dmg / b) : null,
        mastery: cur.mastery != null ? cur.mastery : null,
        stats,
      });
    }
    rows.sort((a, b) => b.battles - a.battles);
    total.stats = totalStats;
    return {
      startedAt: t.startedAt,
      nickname: t.nickname,
      rows,
      total,
      hasBattles: total.battles > 0,
      updatedAt: new Date().toISOString(),
      fieldsV2: !!t.fieldsV2,
    };
  }

  /**
   * @param {any} career
   * @param {any} base trackingTotals на старте
   * @returns {{ battles: number, wins: number, damage: number, winrate: number|null, avgDamage: number|null }}
   */
  function duoSideTotals(career, base) {
    const battles = Math.max(
      0,
      ((career && career.regularBattles) || 0) - ((base && base.battles) || 0),
    );
    const wins = Math.max(0, ((career && career.wins) || 0) - ((base && base.wins) || 0));
    const damage = Math.max(
      0,
      ((career && career.damageDealt) || 0) - ((base && base.damage) || 0),
    );
    return {
      battles,
      wins,
      damage,
      winrate: battles ? +((100 * wins) / battles).toFixed(2) : null,
      avgDamage: battles ? Math.round(damage / battles) : null,
    };
  }

  /**
   * Вид парной сессии (взвод): я / напарник / взвод.
   * @param {any} duo store.duo {startedAt, partner, baseMe, basePartner}
   * @param {any} myCareer
   * @param {any} partnerCareer
   * @returns {any}
   */
  function computeDuoView(duo, myCareer, partnerCareer) {
    const d = duo;
    if (!d) return null;
    const me = duoSideTotals(myCareer || {}, d.baseMe);
    const partner = duoSideTotals(partnerCareer || {}, d.basePartner);
    const totalBattles = me.battles + partner.battles,
      totalWins = me.wins + partner.wins,
      totalDamage = me.damage + partner.damage;
    const total = {
      battles: totalBattles,
      wins: totalWins,
      damage: totalDamage,
      winrate: totalBattles ? +((100 * totalWins) / totalBattles).toFixed(2) : null,
      avgDamage: totalBattles ? Math.round(totalDamage / totalBattles) : null,
    };
    return {
      startedAt: d.startedAt,
      partnerInfo: d.partner,
      me,
      partner,
      total,
      hasBattles: totalBattles > 0,
      updatedAt: new Date().toISOString(),
    };
  }

  /**
   * Статистика сессии: бои = max(замеченные, прирост карьеры); урон — по
   * ТОЧНОМУ damageDealt, а не по округлённому среднему (ошибка округления
   * на 29 тыс. боёв — до ±14 тыс. урона). Плюс base-поля для «Сессия vs
   * карьера» (было X → стало Y); дельты точности/выживаемости не
   * выдумываются — база хранит только бои/победы/урон.
   * @param {any} session store.session {battles, wins, damage, baseBattles, baseWins, baseDamage, startedAt}
   * @param {any} career
   * @returns {any}
   */
  function sessionStats(session, career) {
    const s = session || {},
      c = career || {};
    const apiBattles = Math.max(0, (c.regularBattles || 0) - (s.baseBattles || 0));
    const battles = Math.max(s.battles || 0, apiBattles);
    let damage = s.damage || 0;
    if (apiBattles > 0) {
      const curDamage =
        c.damageDealt != null ? c.damageDealt : (c.avgDamage || 0) * (c.regularBattles || 0);
      damage = Math.max(damage, curDamage - (s.baseDamage || 0));
    }
    const wins = Math.max(s.wins || 0, (c.wins || 0) - (s.baseWins || 0));
    const baseBattles = s.baseBattles || 0,
      baseWins = s.baseWins || 0,
      baseDamage = s.baseDamage || 0;
    return {
      battles,
      damage,
      wins,
      avgDamage: battles ? Math.round(damage / battles) : null,
      winrate: battles ? +((100 * wins) / battles).toFixed(2) : null,
      startedAt: s.startedAt,
      baseBattles,
      baseWins,
      baseDamage,
      beforeWinrate: baseBattles ? +((100 * baseWins) / baseBattles).toFixed(2) : null,
      beforeAvgDamage: baseBattles ? Math.round(baseDamage / baseBattles) : null,
    };
  }

  /**
   * Прогресс «Целей на день»: прирост с начала дня по базе дня.
   * damage/avgDamage — null, когда у базы нет damage (старые сохранения):
   * честно неизвестно, а не 0.
   * @param {any} goals store.dailyGoals {targetBattles, targetWinrate}
   * @param {any} base store.dailyBase {date, battles, wins, damage}
   * @param {any} career
   * @param {string} todayStr 'YYYY-MM-DD'
   * @returns {any}
   */
  function computeDailyProgress(goals, base, career, todayStr) {
    const g = goals || { targetBattles: 0, targetWinrate: 0 };
    const c = career || {};
    const today = todayStr;
    const battles =
      base && base.date === today ? Math.max(0, (c.regularBattles || 0) - (base.battles || 0)) : 0;
    const wins = base && base.date === today ? Math.max(0, (c.wins || 0) - (base.wins || 0)) : 0;
    const winrate = battles ? +((100 * wins) / battles).toFixed(2) : null;
    const dayDamage =
      base && base.date === today && base.damage != null && c.damageDealt != null
        ? Math.max(0, c.damageDealt - base.damage)
        : null;
    return {
      date: today,
      battles,
      wins,
      winrate,
      damage: dayDamage,
      avgDamage: battles && dayDamage != null ? Math.round(dayDamage / battles) : null,
      targetBattles: g.targetBattles || 0,
      targetWinrate: g.targetWinrate || 0,
      battlesPct: g.targetBattles
        ? Math.min(100, Math.round((100 * battles) / g.targetBattles))
        : null,
      winrateMet: g.targetWinrate ? winrate != null && winrate >= g.targetWinrate : null,
    };
  }

  /**
   * Жива ли база дня: та же дата, тот же аккаунт, не нулевая при живой
   * карьере, не больше карьеры (карьера не уменьшается).
   * @param {any} db
   * @param {any} career
   * @param {string} todayStr
   * @param {number|null} accountId
   * @returns {boolean}
   */
  function dailyBaseValid(db, career, todayStr, accountId) {
    if (!db || db.date !== todayStr) return false;
    if (db.accountId && accountId && db.accountId !== accountId) return false;
    const cb = (career && career.regularBattles) || 0,
      bb = db.battles || 0;
    if (bb === 0 && cb > 0) return false;
    if (bb > cb) return false;
    return true;
  }

  /**
   * Знак классности танка из достижений tanks/achievements: значение
   * markOfMastery 1–4 — это СТЕПЕНЬ (документация WG), а не «есть знак =
   * Мастер». Старое «> 0 → 4» раздувало любой знак до Мастера.
   * @param {any} ach achievements-запись танка
   * @returns {number} 0–4
   */
  function masteryFromAchievements(ach) {
    if (!ach || typeof ach !== 'object') return 0;
    const n = (k) => {
      const v = Number(ach[k]);
      return Number.isFinite(v) ? v : 0;
    };
    const m = n('markOfMastery');
    if (m >= 1 && m <= 4) return m;
    if (m > 4) return 4; // счётчик получений Мастера (если API отдаёт счёт)
    if (n('markOfMasteryI') > 0) return 3;
    if (n('markOfMasteryII') > 0) return 2;
    if (n('markOfMasteryIII') > 0) return 1;
    return 0;
  }

  /**
   * Иконка танка из BlitzKit. ?v=2 — чтобы браузер не подхватывал
   * закэшированные силуэты small.webp из старых версий.
   * @param {number|string} id
   * @param {string} [size] 'small' | 'big'
   * @returns {string}
   */
  function blitzkitTankIcon(id, size) {
    return BLITZKIT_TANK_BASE + id + '/icons/' + (size === 'small' ? 'small' : 'big') + '.webp?v=2';
  }

  /**
   * Рабочий адрес картинки награды: любой адрес из энциклопедии WG
   * переписывается на статику 2.77.0 (путь wot, только big); остальное —
   * просто http→https (mixed content на https-сайте).
   * @param {string} u
   * @returns {string|null}
   */
  function normalizeWgImgUrl(u) {
    if (!u || typeof u !== 'string') return null;
    const m = u.match(
      /^https?:\/\/[^/]+\/static\/[^/]+\/wotb?\/encyclopedia\/achievement\/(?:big|small)\/([^/?#]+)$/,
    );
    if (m) return WG_ACH_BASE + m[1];
    if (u.indexOf('http://') === 0) return 'https://' + u.slice(7);
    return u;
  }

  /**
   * Человекочитаемая ошибка Wargaming API (рус.). Включает ветку
   * INVALID_FIELDS — неверные поля запроса (обновить приложение).
   * @param {any} d ответ API
   * @param {string} [what]
   * @returns {string}
   */
  function wgApiErrorMessage(d, what) {
    const e = (d && d.error) || {};
    const code = e.code != null ? String(e.code) : '';
    const msg = String(e.message || '');
    const field = String(e.field || '');
    if (msg === 'REQUEST_LIMIT_EXCEEDED' || /LIMIT/i.test(msg))
      return 'Wargaming API временно ограничило запросы — подождите минуту и попробуйте снова.';
    if (msg === 'INVALID_APPLICATION_ID' || (code === '407' && field === 'application_id'))
      return 'Ключ Wargaming API неверный или отозван — проверьте ключ в настройках (кабинет разработчика Wargaming).';
    if (msg === 'INVALID_ACCOUNT_ID' || code === '402')
      return 'Аккаунт не найден в Wargaming API — выберите аккаунт заново через поиск по нику.';
    if (msg === 'METHOD_NOT_FOUND' || code === '404')
      return (
        'API не поддержало запрос (' +
        (what || 'статистика') +
        ') — обновите приложение до последней версии.'
      );
    if (msg === 'INVALID_FIELDS' || msg === 'INVALID_FIELD')
      return (
        'Wargaming API отклонило запрос: неверные поля (' +
        (field || what || 'статистика') +
        ') — обновите приложение до последней версии.'
      );
    if (msg) return 'Ошибка Wargaming API: ' + msg + (code ? ' (код ' + code + ')' : '');
    return 'API не вернуло данные (' + (what || 'статистика') + ').';
  }

  /**
   * @param {any} d ответ API
   * @returns {boolean}
   */
  function isInvalidKeyError(d) {
    const e = (d && d.error) || {};
    const msg = String(e.message || '');
    const code = e.code != null ? String(e.code) : '';
    const field = String(e.field || '');
    return msg === 'INVALID_APPLICATION_ID' || (code === '407' && field === 'application_id');
  }

  /**
   * Проверка блока career из файла серверных снимков; мусор — null.
   * @param {any} c
   * @returns {any|null}
   */
  function validateServerCareer(c) {
    if (!c || typeof c !== 'object') return null;
    const b = Number(c.regularBattles),
      w = Number(c.wins);
    if (!Number.isFinite(b) || !Number.isFinite(w) || b <= 0 || w < 0 || w > b) return null;
    if (typeof c.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(c.date)) return null;
    return c;
  }

  /**
   * Дата снимка «2026-12-10» → «10.12.2026».
   * @param {string} d
   * @returns {string}
   */
  function keylessSnapshotDateLabel(d) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || ''));
    return m ? m[3] + '.' + m[2] + '.' + m[1] : d || '—';
  }

  /**
   * Карьера из файла серверных снимков (просмотр без ключа): сначала блок
   * career (полная карьера), иначе — из последнего снимка по дням (только
   * обычные бои, рейтинг «—»). normalizeServerFile — опциональный
   * нормализатор из server-snapshots.js (ServerSnapshots.normalizeServerFile).
   * @param {any} raw содержимое файла снимков
   * @param {number|string} accountId
   * @param {(raw: any) => any} [normalizeServerFile]
   * @returns {any|null}
   */
  function buildCareerFromServerFile(raw, accountId, normalizeServerFile) {
    if (!raw || typeof raw !== 'object') return null;
    const c = validateServerCareer(raw.career);
    if (c) {
      const b = Number(c.regularBattles),
        w = Number(c.wins);
      const dmg = Number(c.damageDealt) || 0;
      const survived = c.survived != null ? Number(c.survived) : null;
      const deaths = survived != null ? Math.max(0, b - survived) : null;
      const frags = c.frags != null ? Number(c.frags) : null;
      const dmgRecv = c.damageReceived != null ? Number(c.damageReceived) : null;
      const hits = c.hits != null ? Number(c.hits) : null;
      const shots = c.shots != null ? Number(c.shots) : null;
      const xp = c.xp != null ? Number(c.xp) : null;
      const spotted = c.spotted != null ? Number(c.spotted) : null;
      const rb = Number(c.ratedBattles) || 0,
        rw = Number(c.ratedWins) || 0,
        rdmg = Number(c.ratedDamageDealt) || 0;
      const tb = Number(c.tournamentBattles) || 0;
      return {
        nickname: raw.nickname || null,
        accountId: Number(accountId),
        totalBattles: b + rb + tb,
        regularBattles: b,
        ratedBattles: rb,
        ratedWins: rw,
        ratedWinrate: rb ? +((100 * rw) / rb).toFixed(2) : null,
        ratedAvgDamage: rb && rdmg ? Math.round(rdmg / rb) : null,
        ratedLosses: 0,
        ratedDamageDealt: rdmg,
        ratedMmRating: null,
        tournamentBattles: tb,
        wins: w,
        losses: c.losses != null ? Number(c.losses) : 0,
        winrate: b ? +((100 * w) / b).toFixed(2) : null,
        avgDamage: b ? Math.round(dmg / b) : null,
        avgXp: xp != null && b ? Math.round(xp / b) : null,
        battleTime: null,
        avgBattleTime: null,
        updatedAt: raw.updated_at ? Date.parse(raw.updated_at) : null,
        hitRate: shots ? +((100 * (hits || 0)) / shots).toFixed(2) : null,
        survival: survived != null && b ? +((100 * survived) / b).toFixed(2) : null,
        avgSpotted: spotted != null && b ? +(spotted / b).toFixed(2) : null,
        damageDealt: dmg,
        damageReceived: dmgRecv || 0,
        damageRatio: dmgRecv ? +(dmg / dmgRecv).toFixed(2) : null,
        destructionRatio: frags != null && deaths ? +(frags / deaths).toFixed(2) : null,
        frags: frags || 0,
        deaths: deaths || 0,
        survived: survived || 0,
        hits: hits || 0,
        shots: shots || 0,
        xp: xp || 0,
        fragsPerBattle: frags != null && b ? +(frags / b).toFixed(2) : null,
        recordDamage: c.recordDamage != null ? Number(c.recordDamage) : null,
        recordFrags: c.recordFrags != null ? Number(c.recordFrags) : null,
        recordXp: c.recordXp != null ? Number(c.recordXp) : null,
        wins365: null,
        battles365: null,
        winrate365: null,
        keyless: true,
        snapshotDate: c.date,
        sourceLabel:
          'Снимок от ' +
          keylessSnapshotDateLabel(c.date) +
          ' · без ключа — обновляется раз в сутки',
      };
    }
    const norm = typeof normalizeServerFile === 'function' ? normalizeServerFile(raw) : null;
    if (!norm) return null;
    const dates = Object.keys(norm.snapshots).sort();
    if (!dates.length) return null;
    const lastDate = dates[dates.length - 1];
    const e = norm.snapshots[lastDate];
    const b2 = e.battles || 0,
      w2 = e.wins || 0,
      dmg2 = e.damage || 0;
    const surv2 = e.survived != null ? e.survived : null;
    const deaths2 = surv2 != null ? Math.max(0, b2 - surv2) : null;
    const frags2 = e.frags != null ? e.frags : null;
    return {
      nickname: norm.nickname || null,
      accountId: Number(accountId),
      totalBattles: b2,
      regularBattles: b2,
      ratedBattles: 0,
      ratedWins: 0,
      ratedWinrate: null,
      ratedAvgDamage: null,
      ratedLosses: 0,
      ratedDamageDealt: 0,
      ratedMmRating: null,
      tournamentBattles: 0,
      wins: w2,
      losses: 0,
      winrate: b2 ? +((100 * w2) / b2).toFixed(2) : null,
      avgDamage: b2 ? Math.round(dmg2 / b2) : null,
      avgXp: e.xp != null && b2 ? Math.round(e.xp / b2) : null,
      battleTime: null,
      avgBattleTime: null,
      updatedAt: norm.updatedAt ? Date.parse(norm.updatedAt) : null,
      hitRate: e.shots ? +((100 * (e.hits || 0)) / e.shots).toFixed(2) : null,
      survival: surv2 != null && b2 ? +((100 * surv2) / b2).toFixed(2) : null,
      avgSpotted: null,
      damageDealt: dmg2,
      damageReceived: 0,
      damageRatio: null,
      destructionRatio: frags2 != null && deaths2 ? +(frags2 / deaths2).toFixed(2) : null,
      frags: frags2 || 0,
      deaths: deaths2 || 0,
      survived: surv2 || 0,
      hits: e.hits || 0,
      shots: e.shots || 0,
      xp: e.xp || 0,
      fragsPerBattle: frags2 != null && b2 ? +(frags2 / b2).toFixed(2) : null,
      recordDamage: null,
      recordFrags: null,
      recordXp: null,
      wins365: null,
      battles365: null,
      winrate365: null,
      keyless: true,
      snapshotDate: lastDate,
      sourceLabel:
        'Снимок от ' +
        keylessSnapshotDateLabel(lastDate) +
        ' · без ключа — обновляется раз в сутки',
    };
  }

  /**
   * Чистка текста ИИ: без звёздочек/решёток/бэктиков и лишних пробелов.
   * @param {string} text
   * @returns {string}
   */
  function cleanAiText(text) {
    return String(text || '')
      .replace(/\r\n/g, '\n')
      .replace(/\*+/g, '')
      .replace(/^#{1,4}\s+/gm, '')
      .replace(/`+/g, '')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  /**
   * Число для текста ИИ: null вместо NaN, запятая вместо точки.
   * @param {number|null|undefined} v
   * @param {number} [digits]
   * @returns {string|null}
   */
  function aiNum(v, digits) {
    if (v == null) return null;
    const n = Number(v);
    if (!Number.isFinite(n)) return null;
    return digits == null ? n.toLocaleString('ru-RU') : n.toFixed(digits).replace('.', ',');
  }

  /**
   * Человекочитаемое имя награды из её id (camelCase → слова).
   * @param {string} id
   * @returns {string}
   */
  function humanizeAchName(id) {
    let s = String(id || '');
    s = s.replace(/^(medal|title|step|markOfMastery|series|stage)/, '');
    s = s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
    s = s.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
    return s || 'Награда';
  }

  /**
   * Карта знаков классности по танкам из tanks/achievements: ответ бывает
   * массивом записей, объектом по tank_id и одиночным объектом.
   * @param {any} entry d.data[account_id]
   * @returns {{ [tankId: string]: number }}
   */
  function masteryMapFromAchievementsEntry(entry) {
    /** @type {{ [tankId: string]: number }} */
    const map = {};
    const list = [];
    if (Array.isArray(entry)) list.push(...entry);
    else if (entry && typeof entry === 'object') {
      if (entry.tank_id != null) list.push(entry);
      else
        for (const [k, v] of Object.entries(entry)) {
          if (!v || typeof v !== 'object') continue;
          list.push(v.tank_id != null ? v : Object.assign({ tank_id: Number(k) }, v));
        }
    }
    for (const t of list) {
      if (!t || t.tank_id == null || isNaN(Number(t.tank_id))) continue;
      const m = masteryFromAchievements(t.achievements);
      if (m) map[t.tank_id] = m;
    }
    return map;
  }

  /**
   * Фабрика API-клиента Wargaming. Зависимости — извне, чтобы один и тот
   * же код работал в браузере (fetch + localStorage-ключ) и в Electron
   * (Node fetch + store.json-ключ). Ключ НЕ хранится в модуле.
   *
   * @param {object} deps
   * @param {FetchJsonFn} deps.fetchJson GET → текст ответа (с таймаутом)
   * @param {() => ApiKeyCheck} deps.requireApiKey проверка ключа
   * @param {{ accountId: number, nickname: string }} [deps.keyless] аккаунт с серверным снимком (только сайт)
   * @returns {{ searchPlayers: Function, searchClans: Function, clanMembers: Function, fetchAccountInfo: Function, fetchPlayerCareer: Function, fetchTankMasteryMap: Function }}
   */
  function createWgApi(deps) {
    const fetchJson = deps.fetchJson;
    const requireApiKey = deps.requireApiKey;
    const keyless = deps.keyless || null;

    /**
     * @param {WgAccount} acc
     * @param {string} key
     * @returns {Promise<any>}
     */
    async function fetchAccountInfo(acc, key) {
      const base =
        'https://' +
        apiHost(acc.region) +
        '/wotb/account/info/?application_id=' +
        encodeURIComponent(key) +
        '&account_id=' +
        acc.account_id +
        '&extra=statistics.rating';
      const body = await fetchJson(base + '&fields=' + ACCOUNT_INFO_FIELDS, 12000);
      const d = JSON.parse(body);
      if (d.status !== 'ok') return d;
      const info = d.data && d.data[acc.account_id];
      if (
        info &&
        (!info.statistics || !info.statistics.all || info.statistics.all.battles == null)
      ) {
        try {
          const body2 = await fetchJson(base, 12000);
          const d2 = JSON.parse(body2);
          const info2 = d2.data && d2.data[acc.account_id];
          if (d2.status === 'ok' && info2 && info2.statistics && info2.statistics.all) return d2;
        } catch (_e) {
          /* оставляем первый ответ — лучше частичные данные, чем падение */
        }
      }
      return d;
    }

    /**
     * @param {string} nickname
     * @param {string} region
     * @returns {Promise<any>}
     */
    async function searchPlayers(nickname, region) {
      const q = String(nickname || '').trim();
      if (q.length < 2)
        return { ok: false, reason: 'bad-query', message: 'Введите минимум 2 символа ника.' };
      const k = requireApiKey();
      if (!k.ok) {
        // Без ключа WG API не отвечает — но игрока с серверным снимком
        // найти можно: его ник известен заранее, API не вызывается.
        if (keyless && keyless.nickname.toLowerCase().indexOf(q.toLowerCase()) === 0)
          return {
            ok: true,
            players: [{ account_id: keyless.accountId, nickname: keyless.nickname }],
            keyless: true,
          };
        return k;
      }
      try {
        const body = await fetchJson(
          'https://' +
            apiHost(region) +
            '/wotb/account/list/?application_id=' +
            encodeURIComponent(k.key) +
            '&search=' +
            encodeURIComponent(q) +
            '&type=startswith&limit=20',
          10000,
        );
        const d = JSON.parse(body);
        if (d.status !== 'ok')
          return { ok: false, reason: 'api-error', message: wgApiErrorMessage(d, 'поиск игроков') };
        return {
          ok: true,
          players: (d.data || []).map((pl) => ({
            account_id: pl.account_id,
            nickname: pl.nickname,
          })),
        };
      } catch (e) {
        return {
          ok: false,
          reason: 'api-error',
          message: 'Не удалось выполнить поиск: ' + (e.message || 'ошибка сети'),
        };
      }
    }

    /**
     * @param {string} query
     * @param {string} region
     * @returns {Promise<any>}
     */
    async function searchClans(query, region) {
      const k = requireApiKey();
      if (!k.ok) return k;
      const q = String(query || '').trim();
      if (q.length < 2)
        return {
          ok: false,
          reason: 'bad-query',
          message: 'Введите минимум 2 символа названия или тега клана.',
        };
      try {
        const body = await fetchJson(
          'https://' +
            apiHost(region) +
            '/wotb/clans/list/?application_id=' +
            encodeURIComponent(k.key) +
            '&search=' +
            encodeURIComponent(q) +
            '&fields=clan_id,name,tag,members_count&limit=20',
          10000,
        );
        const d = JSON.parse(body);
        if (d.status !== 'ok')
          return { ok: false, reason: 'api-error', message: wgApiErrorMessage(d, 'поиск кланов') };
        return {
          ok: true,
          clans: (d.data || []).map((cl) => ({
            clan_id: cl.clan_id,
            name: cl.name,
            tag: cl.tag,
            members_count: cl.members_count,
          })),
        };
      } catch (e) {
        return {
          ok: false,
          reason: 'api-error',
          message: 'Не удалось выполнить поиск клана: ' + (e.message || 'ошибка сети'),
        };
      }
    }

    /**
     * @param {number|string} clanId
     * @param {string} region
     * @returns {Promise<any>}
     */
    async function clanMembers(clanId, region) {
      const k = requireApiKey();
      if (!k.ok) return k;
      try {
        const body = await fetchJson(
          'https://' +
            apiHost(region) +
            '/wotb/clans/info/?application_id=' +
            encodeURIComponent(k.key) +
            '&clan_id=' +
            encodeURIComponent(clanId) +
            '&extra=members',
          10000,
        );
        const d = JSON.parse(body);
        if (d.status !== 'ok')
          return { ok: false, reason: 'api-error', message: wgApiErrorMessage(d, 'состав клана') };
        if (!d.data || !d.data[clanId])
          return { ok: false, reason: 'api-error', message: 'Клан не найден.' };
        const members = d.data[clanId].members || {};
        const arr = Array.isArray(members) ? members : Object.values(members);
        const list = arr
          .map((m) => ({ account_id: m.account_id, nickname: m.account_name, role: m.role }))
          .sort((a, b) => (a.nickname || '').localeCompare(b.nickname || ''));
        return { ok: true, members: list };
      } catch (e) {
        return {
          ok: false,
          reason: 'api-error',
          message: 'Не удалось загрузить игроков клана: ' + (e.message || 'ошибка сети'),
        };
      }
    }

    /**
     * Карьера другого игрока по id (сравнение, взвод).
     * @param {number|string} accountId
     * @param {string} nickname
     * @param {string} region
     * @param {string} key
     * @returns {Promise<any>}
     */
    async function fetchPlayerCareer(accountId, nickname, region, key) {
      const acc = /** @type {WgAccount} */ ({
        account_id: Number(accountId),
        nickname: nickname || '',
        region: region || 'eu',
      });
      if (!acc.account_id) return { ok: false, reason: 'bad-id', message: 'Неверный ID аккаунта.' };
      try {
        const d = await fetchAccountInfo(acc, key);
        if (d.status !== 'ok')
          return {
            ok: false,
            reason: 'api-error',
            message: wgApiErrorMessage(d, 'статистика игрока'),
          };
        if (!d.data || !d.data[acc.account_id])
          return {
            ok: false,
            reason: 'api-error',
            message: 'API не вернул статистику этого игрока.',
          };
        const info = d.data[acc.account_id];
        return {
          ok: true,
          player: {
            account_id: acc.account_id,
            nickname: info.nickname || acc.nickname,
            region: acc.region,
            career: buildCareer(acc.account_id, info),
          },
        };
      } catch (e) {
        return {
          ok: false,
          reason: 'api-error',
          message: 'Не удалось загрузить статистику игрока: ' + (e.message || 'ошибка сети'),
        };
      }
    }

    /**
     * Карта знаков классности по танкам (второй источник — tanks/achievements).
     * Неудача НЕ кэшируется: пустая карта после сбоя скрывала бы знаки на час.
     * @param {WgAccount} account
     * @param {string} key
     * @param {{ accountId: number, at: number, map: any }|null} cache предыдущий успешный кэш (или null)
     * @returns {Promise<{ map: any, cache: any }>}
     */
    async function fetchTankMasteryMap(account, key, cache) {
      const now = Date.now();
      if (cache && cache.accountId === account.account_id && now - cache.at < 3600000)
        return { map: cache.map, cache };
      let map = {};
      let ok = false;
      try {
        const body = await fetchJson(
          'https://' +
            apiHost(account.region) +
            '/wotb/tanks/achievements/?application_id=' +
            encodeURIComponent(key) +
            '&account_id=' +
            account.account_id,
          15000,
        );
        const d = JSON.parse(body);
        if (d && d.status === 'ok' && d.data) {
          ok = true;
          map = masteryMapFromAchievementsEntry(d.data[account.account_id]);
        }
      } catch (_e) {
        /* второй источник недоступен — остаёмся на mark_of_mastery */
      }
      const nextCache = ok ? { accountId: account.account_id, at: now, map } : cache;
      return { map: ok ? map : cache ? cache.map : {}, cache: nextCache };
    }

    return {
      searchPlayers,
      searchClans,
      clanMembers,
      fetchAccountInfo,
      fetchPlayerCareer,
      fetchTankMasteryMap,
    };
  }

  /**
   * ==================================================================
   * Дополнение QA-этапа 3 (Vitest, 10.12.2026): чистые функции, которых
   * не было в blitz-core.js ops6, но которые требует план (§1.1):
   * игровой день, периоды по снимкам, автосброс сессии и танки сессии,
   * ретраи с классификацией ошибок, флаги наций, лёгкий предзапрос
   * last_battle_time. Канонические версии — из web-blitz.js 2.1.10.23
   * и index.html (флаги), с двумя намеренными отличиями (помечены):
   *  (a) fetchJsonRetry принимает fetchFn первым аргументом вместо
   *      глобального fetchJson — иначе функцию нельзя тестировать;
   *      сайт/.exe оборачивают её: (u, t) => fetchJsonRetry(fetchJson, u, t).
   *  (b) periodDelta клампит дельты снизу нулём: снимок не может быть
   *      «больше» текущей карьеры; в web computeDynamics клампа не было.
   * ==================================================================
   */

  /** Игровой день начинается в 05:00, как в игре. */
  const GAME_DAY_START_HOUR = 5;

  /**
   * Игровой день 'YYYY-MM-DD' по ЛОКАЛЬНОМУ времени: дата минус 5 часов.
   * Каноническая версия web-blitz.js 2.1.10.23 (gameDay).
   * @param {any} [d] дата/время (по умолчанию сейчас)
   * @returns {string}
   */
  function gameDay(d) {
    const x = d ? new Date(d) : new Date();
    x.setHours(x.getHours() - GAME_DAY_START_HOUR);
    const p = (n) => (n < 10 ? '0' + n : '' + n);
    return x.getFullYear() + '-' + p(x.getMonth() + 1) + '-' + p(x.getDate());
  }

  /**
   * Игровой день в явном часовом поясе (по умолчанию Europe/Warsaw —
   * пояс пользователя): 05:00 по этому поясу. Через Intl, не зависит от
   * локального пояса машины/браузера. Невалидный пояс — откат к gameDay.
   * @param {any} [d] дата/время (по умолчанию сейчас)
   * @param {string} [timeZone]
   * @returns {string}
   */
  function gameDayTz(d, timeZone) {
    const tz = timeZone || 'Europe/Warsaw';
    const x = new Date((d ? new Date(d) : new Date()).getTime() - GAME_DAY_START_HOUR * 3600e3);
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(x);
    } catch (_e) {
      return gameDay(d);
    }
  }

  /**
   * Дельта за период из снимков (чистая версия makeDelta+delta из
   * computeDynamics в web-blitz.js). career — buildCareer; snapshots —
   * карта 'YYYY-MM-DD' → {battles, wins, damage, survived?, hits?,
   * shots?, xp?, frags?} (уже слитые локальные+серверные снимки).
   * days — 7/30/90/365; todayStr — игровой день 'YYYY-MM-DD'.
   * Нет снимка вообще или единственный снимок — сегодняшний (прироста
   * нет): {hasData:false} — UI честно показывает «—», а не 0.
   * Снимка ровно на целевую дату нет — берётся самый ранний снимок,
   * exact:false и реальное число дней (дни считаются от его даты).
   * @param {any} career
   * @param {any} snapshots
   * @param {number} days
   * @param {string} [todayStr]
   * @returns {any}
   */
  function periodDelta(career, snapshots, days, todayStr) {
    const c = career || {};
    const snaps = snapshots || {};
    const dates = Object.keys(snaps).sort();
    const today = todayStr || gameDay();
    const target = new Date(Date.parse(today + 'T00:00:00Z') - days * 864e5)
      .toISOString()
      .slice(0, 10);
    /**
     * @param {string} fromDate
     * @param {any} sn
     * @returns {any}
     */
    function makeDelta(fromDate, sn) {
      const daysCovered = Math.max(
        0,
        Math.round((Date.parse(today) - Date.parse(fromDate)) / 864e5),
      );
      // Снимок за сегодня покрывает 0 дней — прироста нет, честно нет данных.
      if (daysCovered === 0) return { hasData: false };
      const db = Math.max(0, (c.regularBattles || 0) - (sn.battles || 0));
      const dw = Math.max(0, (c.wins || 0) - (sn.wins || 0));
      const dd = Math.max(0, (c.damageDealt || 0) - (sn.damage || 0));
      const pWr = db ? +((100 * dw) / db).toFixed(2) : null;
      const pAvgDmg = db ? Math.round(dd / db) : null;
      // Старые снимки без сырых счётчиков дают null — честное «—», а не 0.
      const dSurv =
        sn.survived != null && c.survived != null
          ? Math.max(0, (c.survived || 0) - (sn.survived || 0))
          : null;
      const dHits =
        sn.hits != null && c.hits != null ? Math.max(0, (c.hits || 0) - (sn.hits || 0)) : null;
      const dShots =
        sn.shots != null && c.shots != null ? Math.max(0, (c.shots || 0) - (sn.shots || 0)) : null;
      const dXp = sn.xp != null && c.xp != null ? Math.max(0, (c.xp || 0) - (sn.xp || 0)) : null;
      const dFrags =
        sn.frags != null && c.frags != null ? Math.max(0, (c.frags || 0) - (sn.frags || 0)) : null;
      const pSurv = db && dSurv != null ? +((100 * dSurv) / db).toFixed(2) : null;
      const pAcc = dShots && dHits != null ? +((100 * dHits) / dShots).toFixed(2) : null;
      const pAvgXp = db && dXp != null ? Math.round(dXp / db) : null;
      const pFpb = db && dFrags != null ? +(dFrags / db).toFixed(2) : null;
      return {
        hasData: true,
        date: fromDate,
        days: daysCovered,
        battles: db,
        wins: dw,
        damage: dd,
        winrate: pWr,
        avgDamage: pAvgDmg,
        survival: pSurv,
        accuracy: pAcc,
        avgXp: pAvgXp,
        fragsPerBattle: pFpb,
        winrateVsCareer: pWr != null && c.winrate != null ? +(pWr - c.winrate).toFixed(2) : null,
        avgDamageVsCareer: pAvgDmg != null && c.avgDamage != null ? pAvgDmg - c.avgDamage : null,
        survivalVsCareer:
          pSurv != null && c.survival != null ? +(pSurv - c.survival).toFixed(2) : null,
        accuracyVsCareer: pAcc != null && c.hitRate != null ? +(pAcc - c.hitRate).toFixed(2) : null,
      };
    }
    let best = null;
    for (const d of dates) {
      if (d <= target && (!best || d > best)) best = d;
    }
    if (best) {
      const r = makeDelta(best, snaps[best]);
      r.exact = true;
      r.days = days;
      return r;
    }
    if (!dates.length) return { hasData: false };
    const r = makeDelta(dates[0], snaps[dates[0]]);
    r.exact = false;
    return r;
  }

  /**
   * Динамика за все периоды сразу (чистая версия computeDynamics):
   * today — по базе дня (dailyBaseValid), week/month/days90/year — по
   * periodDelta(7/30/90/365). Снимки чужого аккаунта не считаются.
   * career null → null.
   * @param {any} career
   * @param {any} snapshots
   * @param {any} dailyBase
   * @param {string} [todayStr]
   * @param {number|string|null} [accountId]
   * @returns {any}
   */
  function computePeriodDynamics(career, snapshots, dailyBase, todayStr, accountId) {
    const c = career;
    if (!c) return null;
    const today = todayStr || gameDay();
    const myId = accountId == null ? null : accountId;
    const all = {};
    for (const d of Object.keys(snapshots || {}).sort()) {
      const sn = snapshots[d];
      if (!sn) continue; // мусор — пропускаем (в вебе mergeSnapshots уже чистит записи, чистая функция защищается сама)
      if (!sn.accountId || !myId || sn.accountId === myId) all[d] = sn;
    }
    let todayCell = { hasData: false };
    const db = dailyBase;
    if (dailyBaseValid(db, c, today, typeof myId === 'number' ? myId : null)) {
      const b = Math.max(0, (c.regularBattles || 0) - (db.battles || 0));
      const w = Math.max(0, (c.wins || 0) - (db.wins || 0));
      const tAvg =
        b && db.damage != null && c.damageDealt != null
          ? Math.round((c.damageDealt - db.damage) / b)
          : null;
      const tWr = b ? +((100 * w) / b).toFixed(2) : null;
      const tSurv =
        b && db.survived != null && c.survived != null
          ? +((100 * Math.max(0, (c.survived || 0) - (db.survived || 0))) / b).toFixed(2)
          : null;
      const tShots =
        db.shots != null && c.shots != null ? Math.max(0, (c.shots || 0) - (db.shots || 0)) : null;
      const tHits =
        db.hits != null && c.hits != null ? Math.max(0, (c.hits || 0) - (db.hits || 0)) : null;
      const tAcc = tShots && tHits != null ? +((100 * tHits) / tShots).toFixed(2) : null;
      const tAvgXp =
        b && db.xp != null && c.xp != null
          ? Math.round(Math.max(0, (c.xp || 0) - (db.xp || 0)) / b)
          : null;
      const tFpb =
        b && db.frags != null && c.frags != null
          ? +(Math.max(0, (c.frags || 0) - (db.frags || 0)) / b).toFixed(2)
          : null;
      todayCell = {
        hasData: true,
        date: today,
        days: 0,
        exact: true,
        battles: b,
        wins: w,
        damage:
          c.damageDealt != null && db.damage != null ? Math.max(0, c.damageDealt - db.damage) : 0,
        winrate: tWr,
        avgDamage: tAvg,
        survival: tSurv,
        accuracy: tAcc,
        avgXp: tAvgXp,
        fragsPerBattle: tFpb,
        winrateVsCareer: tWr != null && c.winrate != null ? +(tWr - c.winrate).toFixed(2) : null,
        avgDamageVsCareer: tAvg != null && c.avgDamage != null ? tAvg - c.avgDamage : null,
      };
    }
    return {
      today: todayCell,
      week: periodDelta(c, all, 7, today),
      month: periodDelta(c, all, 30, today),
      days90: periodDelta(c, all, 90, today),
      year: periodDelta(c, all, 365, today),
    };
  }

  /**
   * Нужен ли автосброс сессии: игровой день старта сессии != текущий
   * игровой день (05:00). Без сессии или без startedAt — false.
   * @param {any} session store.session
   * @param {any} [now]
   * @returns {boolean}
   */
  function sessionNeedsReset(session, now) {
    if (!session || !session.startedAt) return false;
    return gameDay(session.startedAt) !== gameDay(now);
  }

  /**
   * Новая сессия после автосброса: счётчики и база — от текущей карьеры.
   * История боёв НЕ трогается (она живёт отдельно, 120 дней).
   * @param {any} session
   * @param {any} career
   * @param {any} [now]
   * @returns {any}
   */
  function resetSession(session, career, now) {
    const c = career || {};
    return {
      startedAt: new Date(now ? new Date(now) : new Date()).toISOString(),
      baseBattles: c.regularBattles || 0,
      baseDamage:
        c.damageDealt != null ? c.damageDealt : (c.avgDamage || 0) * (c.regularBattles || 0),
      baseWins: c.wins || 0,
      battles: 0,
      damage: 0,
      wins: 0,
    };
  }

  /**
   * База «танков сессии»: текущий снимок tanks/stats становится базой.
   * @param {any} tanks карта tankId → tankStatsEntry
   * @param {any} career
   * @param {string} [startedAt]
   * @param {number|string} [accountId]
   * @returns {any}
   */
  function captureSessionTanksBase(tanks, career, startedAt, accountId) {
    return {
      accountId: accountId,
      startedAt: startedAt || new Date().toISOString(),
      tanks: tanks || {},
      baseTotal: trackingTotals(career || {}),
    };
  }

  /**
   * Автоопределение танков сессии: танк сыгран, если его бои выросли
   * против базы. Ручной выбор танка не нужен и его нет: танк появляется
   * в таблице сам, как только по нему есть прирост боёв.
   * @param {any} curTanks карта tankId → tankStatsEntry
   * @param {any} baseTanks карта tankId → tankStatsEntry (база сессии)
   * @returns {number[]}
   */
  function playedTankIds(curTanks, baseTanks) {
    const out = [];
    for (const id of Object.keys(curTanks || {})) {
      const b0 = ((baseTanks || {})[id] || {}).battles || 0;
      if (((curTanks[id] || {}).battles || 0) - b0 > 0) out.push(Number(id));
    }
    return out.sort((a, b) => a - b);
  }

  /**
   * «Сессия по танкам» — чистая версия computeSessionTanksView из
   * web-blitz.js (там career и мета брались из store; здесь — аргументы).
   * meta — карта tankId → {name, tier, nation, type, image?, imageLarge?}.
   * @param {any} curTanks карта tankId → tankStatsEntry
   * @param {any} base {tanks, baseTotal, startedAt, meta?}
   * @param {any} career
   * @returns {any}
   */
  function computeSessionTanksView(curTanks, base, career) {
    const b = base || { tanks: {}, baseTotal: {} };
    const total = {
      battles: Math.max(0, ((career && career.regularBattles) || 0) - (b.baseTotal.battles || 0)),
      wins: Math.max(0, ((career && career.wins) || 0) - (b.baseTotal.wins || 0)),
      damage: Math.max(0, ((career && career.damageDealt) || 0) - (b.baseTotal.damage || 0)),
    };
    total.winrate = total.battles ? +((100 * total.wins) / total.battles).toFixed(2) : null;
    total.avgDamage = total.battles ? Math.round(total.damage / total.battles) : null;
    const rows = [];
    for (const [id, cur] of Object.entries(curTanks || {})) {
      const b0 = (b.tanks && b.tanks[id]) || { battles: 0, wins: 0, damage: 0 };
      const nb = Math.max(0, (cur.battles || 0) - (b0.battles || 0));
      if (!nb) continue;
      const w = Math.max(0, (cur.wins || 0) - (b0.wins || 0));
      const dmg = Math.max(0, (cur.damage || 0) - (b0.damage || 0));
      const meta = (b.meta || {})[id] || {};
      rows.push({
        tankId: Number(id),
        name: meta.name || 'Неизвестный танк',
        unknown: !meta.name,
        tier: meta.tier || '',
        nation: meta.nation || '',
        type: meta.type || '',
        image: meta.image || blitzkitTankIcon(id, 'big'),
        imageLarge: meta.imageLarge || blitzkitTankIcon(id, 'big'),
        battles: nb,
        wins: w,
        winrate: +((100 * w) / nb).toFixed(2),
        damage: dmg,
        avgDamage: Math.round(dmg / nb),
        mastery: cur.mastery || 0,
      });
    }
    rows.sort((a, b2) => b2.battles - a.battles);
    return {
      startedAt: b.startedAt,
      rows,
      total,
      hasBattles: total.battles > 0,
      updatedAt: new Date().toISOString(),
    };
  }

  /** Задержки ретраев между попытками: 1 с, 4 с, 16 с (всего до 4 попыток). */
  const RETRY_DELAYS = [1000, 4000, 16000];

  /**
   * Классификация ошибки запроса — для честного текста в UI.
   * 'offline' — сети нет вообще (fetch упал, таймаут); 'api-down' —
   * Wargaming ответил 5xx; 'bad-key' — ключ неверный/отозван;
   * 'api-error' — всё остальное (4xx, битый ответ).
   * Каноническая версия web-blitz.js 2.1.10.23 (classifyFetchError).
   * @param {any} e
   * @returns {string}
   */
  function classifyFetchError(e) {
    const m = String((e && e.message) || '');
    if (/неверный или отозван/i.test(m)) return 'bad-key';
    if (/^HTTP 5/.test(m) || /HTTP 502|HTTP 503|HTTP 504/.test(m)) return 'api-down';
    if (/^HTTP [14]/.test(m)) return 'api-error';
    return 'offline'; // TypeError 'Failed to fetch', AbortError (таймаут), прочее
  }

  /**
   * Человекочитаемый текст ошибки по её виду.
   * @param {string} kind
   * @returns {string}
   */
  function fetchErrorMessage(kind) {
    if (kind === 'offline') return 'Нет сети — проверьте интернет-соединение.';
    if (kind === 'api-down')
      return 'Wargaming API временно недоступен (ошибка сервера) — попробуйте позже.';
    if (kind === 'bad-key')
      return 'Ключ Wargaming API неверный или отозван — проверьте ключ в настройках (кабинет разработчика Wargaming).';
    return 'Не удалось связаться с Wargaming API.';
  }

  /**
   * Запрос с ретраями (backoff 1/4/16 с). Ретраятся ТОЛЬКО 'offline' и
   * 'api-down' — неверный ключ и прочие ошибки API ретраить бессмысленно.
   * fetchFn — (url, timeoutMs) => Promise<string>; waitFn — для тестов
   * (по умолчанию реальный setTimeout).
   * @param {FetchJsonFn} fetchFn
   * @param {string} url
   * @param {number} [timeoutMs]
   * @param {((ms: number) => Promise<void>)} [waitFn]
   * @returns {Promise<string>}
   */
  async function fetchJsonRetry(fetchFn, url, timeoutMs, waitFn) {
    const wait = waitFn || ((ms) => new Promise((r) => setTimeout(r, ms)));
    let lastErr = null;
    for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt++) {
      try {
        return await fetchFn(url, timeoutMs);
      } catch (e) {
        lastErr = e;
        const kind = classifyFetchError(e);
        if ((kind !== 'offline' && kind !== 'api-down') || attempt === RETRY_DELAYS.length) throw e;
        await wait(RETRY_DELAYS[attempt]);
      }
    }
    throw lastErr;
  }

  /**
   * Баннер «Показаны данные от HH:MM» после неудачного обновления.
   * Пусто, когда время последнего удачного обновления неизвестно.
   * @param {any} lastFetchAt
   * @returns {string}
   */
  function staleDataBanner(lastFetchAt) {
    if (!lastFetchAt) return '';
    const d = new Date(lastFetchAt);
    if (isNaN(d.getTime())) return '';
    const p = (n) => (n < 10 ? '0' + n : '' + n);
    return 'Показаны данные от ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  /** Имена наций — как в энциклопедии WG (ключи nationFlagSvg). */
  const NATION_NAMES = {
    ussr: 'СССР',
    germany: 'Германия',
    usa: 'США',
    france: 'Франция',
    uk: 'Великобритания',
    china: 'Китай',
    japan: 'Япония',
    czech: 'Чехия',
    sweden: 'Швеция',
    poland: 'Польша',
    italy: 'Италия',
    european: 'Европа',
    other: 'Сборная',
  };

  /**
   * @param {any} s
   * @returns {string}
   */
  function escapeHtmlAttr(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /**
   * Флаг нации (SVG 18×12, как в игре). Каноническая версия index.html
   * 2.1.10.23: СССР и Китай различаются СРАЗУ даже в малом размере —
   * у СССР звезда КРУПНАЯ и ПО ЦЕНТРУ сверху, под ней серп и молот
   * по центру; у Китая звезда МЕЛКАЯ в левом верхнем углу + 4 точки.
   * «other» — Сборная нация: тёмное поле, золотая сетка 3×3 и щит
   * с молнией (файл «Hybrid Nation flag» с вики Blitz). Неизвестная
   * нация — «?» на сером (не пустое место).
   * @param {string} nation
   * @returns {string}
   */
  function nationFlagSvg(nation) {
    const t = '<title>' + escapeHtmlAttr(NATION_NAMES[nation] || nation || '') + '</title>';
    const f = {
      ussr: '<rect width="18" height="12" fill="#d43d2a"/><polygon points="9,0.2 9.59,1.79 11.28,1.86 9.95,2.91 10.41,4.54 9,3.6 7.59,4.54 8.05,2.91 6.72,1.86 8.41,1.79" fill="#ffd700"/><path d="M6.6,10.9 A3.6,3.6 0 0,1 11.8,5.5 A2.9,2.9 0 0,0 7.7,10.4 Z" fill="#ffd700"/><line x1="7.8" y1="10.7" x2="11.2" y2="6.3" stroke="#ffd700" stroke-width="0.9"/><polygon points="10.6,5.58 12.02,6.66 11.6,7.22 10.18,6.14" fill="#ffd700"/>',
      germany:
        '<rect width="18" height="4" fill="#111"/><rect y="4" width="18" height="4" fill="#dd0000"/><rect y="8" width="18" height="4" fill="#ffcc00"/>',
      usa: '<rect width="18" height="12" fill="#fff"/><g fill="#b22234"><rect width="18" height="1.72"/><rect y="3.43" width="18" height="1.72"/><rect y="6.86" width="18" height="1.72"/><rect y="10.29" width="18" height="1.71"/></g><rect width="7.5" height="6.5" fill="#3c3b6e"/><g fill="#fff"><circle cx="1.8" cy="1.8" r=".7"/><circle cx="4" cy="1.8" r=".7"/><circle cx="6.2" cy="1.8" r=".7"/><circle cx="2.9" cy="3.6" r=".7"/><circle cx="5.1" cy="3.6" r=".7"/><circle cx="1.8" cy="5.2" r=".7"/><circle cx="4" cy="5.2" r=".7"/><circle cx="6.2" cy="5.2" r=".7"/></g>',
      uk: '<rect width="18" height="12" fill="#012169"/><polygon points="0,0 2.5,0 18,12 15.5,12" fill="#fff"/><polygon points="15.5,0 18,0 2.5,12 0,12" fill="#fff"/><rect x="7" width="4" height="12" fill="#fff"/><rect y="4" width="18" height="4" fill="#fff"/><rect x="8" width="2" height="12" fill="#c8102e"/><rect y="5" width="18" height="2" fill="#c8102e"/>',
      france:
        '<rect width="6" height="12" fill="#0055a4"/><rect x="6" width="6" height="12" fill="#fff"/><rect x="12" width="6" height="12" fill="#ef4135"/>',
      china:
        '<rect width="18" height="12" fill="#de2910"/><polygon points="3.2,1 3.58,2.07 4.72,2.11 3.82,2.8 4.14,3.89 3.2,3.25 2.26,3.89 2.58,2.8 1.68,2.11 2.82,2.07" fill="#ffde00"/><g fill="#ffde00"><circle cx="10" cy="2.3" r=".7"/><circle cx="11.8" cy="4" r=".7"/><circle cx="11" cy="6.2" r=".7"/><circle cx="8.8" cy="7.5" r=".7"/></g>',
      japan:
        '<rect width="18" height="12" fill="#fff"/><circle cx="9" cy="6" r="3.2" fill="#bc002d"/>',
      czech:
        '<rect width="18" height="6" fill="#fff"/><rect y="6" width="18" height="6" fill="#d7141a"/><polygon points="0,0 0,12 8.5,6" fill="#11457e"/>',
      sweden:
        '<rect width="18" height="12" fill="#006aa7"/><rect x="5.5" width="2.5" height="12" fill="#fecc00"/><rect y="4.75" width="18" height="2.5" fill="#fecc00"/>',
      poland:
        '<rect width="18" height="6" fill="#fff"/><rect y="6" width="18" height="6" fill="#dc143c"/>',
      italy:
        '<rect width="6" height="12" fill="#009246"/><rect x="6" width="6" height="12" fill="#fff"/><rect x="12" width="6" height="12" fill="#ce2b37"/>',
      european:
        '<rect width="18" height="12" fill="#003399"/><g fill="#ffcc00"><circle cx="12.4" cy="6" r=".75"/><circle cx="11.4" cy="8.4" r=".75"/><circle cx="9" cy="9.4" r=".75"/><circle cx="6.6" cy="8.4" r=".75"/><circle cx="5.6" cy="6" r=".75"/><circle cx="6.6" cy="3.6" r=".75"/><circle cx="9" cy="2.6" r=".75"/><circle cx="11.4" cy="3.6" r=".75"/></g>',
      other:
        '<rect width="18" height="12" fill="#292b2f"/><g stroke="#fbb814" stroke-width=".45"><line x1="0" y1="4.37" x2="18" y2="4.37"/><line x1="0" y1="5.74" x2="18" y2="5.74"/><line x1="0" y1="7.11" x2="18" y2="7.11"/><line x1="5.33" y1="0" x2="5.33" y2="12"/><line x1="6.53" y1="0" x2="6.53" y2="12"/><line x1="7.73" y1="0" x2="7.73" y2="12"/></g><path d="M 9 1.71 L 12.38 4.74 L 12.38 8.8 L 9 11.83 L 5.62 8.8 L 5.62 4.74 Z" fill="#292b2f" stroke="#fbb814" stroke-width=".45"/><path d="M 9.83 3.69 L 7.88 7.23 L 9.08 7.23 L 8.4 10.29 L 10.58 6.6 L 9.38 6.6 Z" fill="#fbb814"/>',
      unknown:
        '<rect width="18" height="12" fill="#5a6b7d"/><text x="9" y="9.5" font-size="8" font-weight="bold" fill="#fff" text-anchor="middle">?</text>',
    };
    return (
      '<svg class="tank-flag" viewBox="0 0 18 12" aria-hidden="true">' +
      t +
      (f[nation] || f.unknown) +
      '</svg>'
    );
  }

  /**
   * Нация танка — из ОДНОГО источника по приоритету: энциклопедия
   * Wargaming первична, резервная таблица меты — только fallback,
   * когда энциклопедия танк не знает (2.1.10.23: раньше резервная база
   * опрашивалась ДО энциклопедии и могла перебить её).
   * @param {string|null|undefined} encyclopediaNation
   * @param {string|null|undefined} fallbackNation
   * @returns {string}
   */
  function resolveTankNation(encyclopediaNation, fallbackNation) {
    if (encyclopediaNation && typeof encyclopediaNation === 'string' && encyclopediaNation.trim())
      return encyclopediaNation;
    return fallbackNation && typeof fallbackNation === 'string' ? fallbackNation : '';
  }

  /**
   * last_battle_time из ответа account/info: число секунд, иначе null.
   * @param {any} info
   * @returns {number|null}
   */
  function parseLastBattleTime(info) {
    if (!info) return null;
    const v = Number(info.last_battle_time);
    return Number.isFinite(v) && v > 0 ? v : null;
  }

  /**
   * Лёгкий предзапрос (2.1.10.23 / 2.2.4): тяжёлый запрос пропускается
   * ТОЛЬКО когда last_battle_time известен с обеих сторон и совпал.
   * Неизвестное значение с любой стороны — НЕ пропуск (fail-open:
   * лучше лишний полный запрос, чем пропущенный бой).
   * @param {number|null|undefined} storedLbt
   * @param {number|null|undefined} fetchedLbt
   * @returns {boolean}
   */
  function shouldSkipHeavyRefresh(storedLbt, fetchedLbt) {
    const s = Number(storedLbt),
      f = Number(fetchedLbt);
    if (!Number.isFinite(s) || !Number.isFinite(f) || s <= 0 || f <= 0) return false;
    return s === f;
  }

  /**
   * Решение лёгкого предзапроса: 'skip' — новых боёв нет, показать
   * сохранённые данные; 'full' — полный запрос (причина: первый запуск /
   * лёгкая проверка не удалась / сыгран новый бой).
   * @param {number|null|undefined} storedLbt
   * @param {number|null|undefined} fetchedLbt
   * @returns {{ action: string, reason: string }}
   */
  function refreshDecision(storedLbt, fetchedLbt) {
    if (storedLbt == null) return { action: 'full', reason: 'first-run' };
    if (fetchedLbt == null) return { action: 'full', reason: 'light-check-failed' };
    if (shouldSkipHeavyRefresh(storedLbt, fetchedLbt))
      return { action: 'skip', reason: 'no-new-battles' };
    return { action: 'full', reason: 'new-battle' };
  }

  /**
   * Честное «—» вместо null/undefined/пустоты (периоды без снимка,
   * неизвестные средние). Число/строка возвращается как есть.
   * @param {any} v
   * @returns {any}
   */
  function dash(v) {
    return v == null || v === '' ? '—' : v;
  }

  const BlitzCore = {
    TRACK_STAT_KEYS,
    ACCOUNT_INFO_FIELDS,
    WG_ACH_BASE,
    BLITZKIT_TANK_BASE,
    apiHost,
    compareVersions,
    parseLatestYml,
    buildCareer,
    normalizeTankStatsList,
    normalizeTankStatsData,
    tankStatsEntry,
    deltaField,
    trackingTotals,
    computeTrackingView,
    duoSideTotals,
    computeDuoView,
    sessionStats,
    computeDailyProgress,
    dailyBaseValid,
    masteryFromAchievements,
    masteryMapFromAchievementsEntry,
    blitzkitTankIcon,
    normalizeWgImgUrl,
    wgApiErrorMessage,
    isInvalidKeyError,
    validateServerCareer,
    keylessSnapshotDateLabel,
    buildCareerFromServerFile,
    cleanAiText,
    aiNum,
    humanizeAchName,
    createWgApi,
    // QA-этап 3 (Vitest): игровой день, периоды, сессия, ретраи, флаги, last_battle_time.
    GAME_DAY_START_HOUR,
    gameDay,
    gameDayTz,
    periodDelta,
    computePeriodDynamics,
    sessionNeedsReset,
    resetSession,
    captureSessionTanksBase,
    playedTankIds,
    computeSessionTanksView,
    RETRY_DELAYS,
    classifyFetchError,
    fetchErrorMessage,
    fetchJsonRetry,
    staleDataBanner,
    NATION_NAMES,
    nationFlagSvg,
    resolveTankNation,
    parseLastBattleTime,
    shouldSkipHeavyRefresh,
    refreshDecision,
    dash,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = BlitzCore;
  if (typeof window !== 'undefined') /** @type {any} */ (window).BlitzCore = BlitzCore;
})();
