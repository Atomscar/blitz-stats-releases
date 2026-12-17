// discord-activity.js — 2.3.0: чистая часть Discord Rich Presence
// (инструкция настройки, очистка/скраб текста, buildActivity,
// validClientId, safeMsg), вынесено из discord-rpc.js ради ratchet
// ≤600 строк (третья порция распила grandfathered-модулей). Без
// состояния и зависимостей; discord-rpc.js реэкспортирует
// buildActivity/DISCORD_SETUP/validClientId, публичный API
// discord-rpc не изменился.

const { scrubSecretText: scrubCardSecretText } = require('./obs-card.js'); // MAXR2-W02
const DISCORD_SETUP = [
  '1. Открой сайт Discord для разработчиков и нажми «New Application».',
  '2. Имя — «Blitz Stats». Сохрани, скопируй Application ID (это Client ID).',
  '3. Слева «Rich Presence» → «Art Assets»: загрузи картинку-логотип (ключ: blitz_logo, до 300 ассетов бесплатно).',
  '4. Вставь Client ID в настройки Blitz Stats (поле «Discord Client ID») и включи Rich Presence.',
  '5. Discord должен быть запущен на том же ПК. Без Discord статус просто не показывается — ошибки нет.',
].join('\n');

function clampStr(s, n) {
  s = String(s == null ? '' : s);
  // LB02: пре-кап до spread [...s]: 4M символов не аллоцируем ради 128.
  if (typeof n === 'number' && Number.isFinite(n) && n >= 0 && s.length > Math.floor(n) * 2 + 16)
    s = s.slice(0, Math.floor(n) * 2 + 16);
  // IZ23-230: cap NaN/отрицательный — пустая строка, не вся строка.
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return '';
  const cap = Math.floor(n);
  // KY07-230: графема целиком или никак: skin-tone/combining не режем,
  // голая база без модификатора в Discord не едет.
  try {
    if (typeof Intl !== 'undefined' && Intl.Segmenter) {
      const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
      let out = '';
      let used = 0;
      for (const part of seg.segment(s)) {
        const len = [...part.segment].length;
        if (used + len > cap) break;
        out += part.segment;
        used += len;
      }
      return out;
    }
  } catch (_e) {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(_e);
  }
  // ПЛОК1-230: обрезка по кодовым точкам (lone surrogate в Discord).
  const points = [...s];
  if (points.length <= cap) return s;
  const cut = points.slice(0, cap);
  // IZ24-230: не оставляем разрезанный графем: висячий ZWJ и
  // непарный regional indicator (половина флага) отбрасываются.
  while (cut.length && cut[cut.length - 1] === '\u200d') cut.pop();
  let ri = 0;
  for (let i = cut.length - 1; i >= 0; i--) {
    const cp = cut[i].codePointAt(0);
    if (cp >= 0x1f1e6 && cp <= 0x1f1ff) ri++;
    else break;
  }
  if (ri % 2 === 1) cut.pop();
  while (cut.length && cut[cut.length - 1] === '\u200d') cut.pop();
  return cut.join('');
}
// AF05: bidi/zero-width/control/newline в нике/танке не уходят в Discord
function cleanDiscordText(s) {
  if (typeof s !== 'string') return ''; // GI05: объект — не ник
  // LB02: пре-кап входа до clean/scrub: поле Discord — 128 символов,
  // мегабайтный ник не сканируем целиком (блокировка главного потока).
  if (s.length > 4096) s = s.slice(0, 4096);
  return (
    s
      .replace(
        // GI03: CGJ/VS/Mongolian/FFFE/FFFF
        /\u034f|\u17b4|\u17b5|[\u180b-\u180d]|[\ufe00-\ufe0f]|[\u00ad\u0600-\u0605\u061c\u06dd\u070f\u0890\u0891\u08e2\u115f\u1160\u180e\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u206f\u2800\u3164\ufeff\uffa0\ufff0-\ufffb\ufffe\uffff\u0378\u0379]|[\u{e0000}-\u{e007f}]|[\u{e0100}-\u{e01ef}]|\p{Cf}/gu,
        '',
      )
      // ПBO2-230: удаляем только одинокие суррогаты, пары (emoji) живут.
      .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
      .replace(/[\p{Cc}]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}
function cleanDiscordTextScrubbed(s) {
  /* DH1304D16-ZDC01/ZDC02 публичный presence: email/телефон/ссылка вырезаются даже если card-scrub изменится */
  return scrubSecretText(cleanDiscordText(s))
    .replace(/[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,255}\.[A-Za-z]{2,24}/g, '[скрыто: email]')
    .replace(/\b(?:[a-z][a-z0-9+.-]*:\/\/|www\.)[^\s"'<>]+/gi, '[скрыто: ссылка]')
    .replace(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}(?:\/[^\s"'<>]*)?/gi, '[скрыто: ссылка]')
    .replace(
      /\+\d{1,3}(?:[ -]\d{2,4}){2,4}\b|(?<!\d)(?:\d{3}[ -]){2}\d{3,4}(?!\d)/g,
      '[скрыто: телефон]',
    );
}
// HP04/HP05-230: секрет с меткой (token=/apiKey=) не едет в RPC и лог.
function scrubSecretText(s) {
  // IZ19-IZ21-230: camelCase-метки (apiToken/accessToken/
  // clientSecret), Authorization: Bearer/Basic, JSON "token":"...",
  // cookie session= и значение в кавычках с пробелом целиком.
  // KPR3-230: та же нормализация до card-scrub (defense in depth).
  const norm = String(s)
    .replace(
      /(?:[\u00ad\u061c\u061d\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]|[\ufe00-\ufe0f])/g,
      '',
    )
    .replace(/\uff1d/g, '=')
    .replace(/\uff1a/g, ':');
  let out = scrubCardSecretText(norm); // MAXR2-W02 пути/is/омоглифы
  // ФF-230: DSN/userinfo (postgres://u:p@h, https://key@host) и
  // authorization=Basic <v> — не в RPC/лог.
  out = out.replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/]*@/gi, '$1[скрыто]@');
  out = out.replace(
    /\b(authorization\s*=\s*)(?:bearer|basic|token|\[скрыто\]|<redacted>)\s+\S+/gi,
    '$1[скрыто]',
  ); // ФB-2б: card-scrub раньше съедал схему
  out = out.replace(
    /\b([A-Za-z0-9_-]{0,64}authorization[A-Za-z0-9_-]{0,64})(\s*:\s*)(?:bearer|basic|token)?\s*\S+/gi,
    '$1$2[скрыто]',
  ); // KX06-230
  out = out.replace(
    /("(?!(?:author|tokenCount|hotkey)"\s*:)(?:[^"]*(?:token|secret|password|passwd|api[-_]?key|access[-_]?key|private[-_]?key|credential|auth|session|cookie|bearer|jwt|sid|refresh|private)[^"]*)"\s*:\s*")[^"]*(")/gi, // KX06-230
    '$1[скрыто]$2',
  );
  out = out.replace(
    /('(?!(?:author|tokenCount|hotkey)'\s*:)(?:[^']*(?:token|secret|password|passwd|api[-_]?key|access[-_]?key|private[-_]?key|credential|auth|session|cookie|bearer|jwt|sid|refresh|private)[^']*)'\s*:\s*')[^']*(')/gi,
    '$1[скрыто]$2',
  );
  out = out.replace(
    /\b([A-Za-z0-9_-]{0,64}cookie[A-Za-z0-9_-]{0,64})(\s*:\s*)[^\r\n]+/gi,
    '$1$2[скрыто]',
  ); // KX06-230
  // LB01: остаточные метки sid/credential/refresh/private/connect.sid
  // (последняя — через \b перед sid после точки) тоже секреты.
  // KY01-230: метка может начинаться с ключевого слова (secretKey/
  // passwordHash/tokenValue/sessionId/privateKey) + hwid.
  const label =
    '[\\w-]*(?:token|secret|password|passwd|api[-_]?key|access[-_]?key|private[-_]?key|credential|licen[cs]e[-_]?key|application[-_]?id|auth|session|cookie|bearer|jwt|sid|refresh|private|hwid|otp|pin)[\\w-]*|token|api[-_]?key|secret|password|passwd|pwd|authorization|bearer|application[-_]?id|licen[cs]e[-_]?key|auth|session|cookie|jwt|credential|refresh|private|sid|hwid|otp|pin|key'; // KX06-230
  out = out.replace(
    new RegExp(
      '\\b(?!(?:author(?:[_-]?name|s)?|token[_-]?count|hotkey|hotkeys|keyboard|keybinds?|monkey|hockey|donkey|turkey|whiskey|jockey)\\s*[:=])(' +
        label +
        ')(\\s*[:=]\\s*)("[^"]*"|\'[^\']*\'|\\S+)',
      'gi',
    ),
    '$1$2[скрыто]',
  );
  out = out.replace(
    /\b(?!(?:author|token[_-]?count|hotkey|monkey|hockey|donkey|turkey|whiskey|jockey|keyboard)[\s\-_]+)([A-Za-z0-9_-]{0,64}?(?:token|api[-_]?key|secret|password|passwd|pwd|authorization|bearer|application[-_]?id|licen[cs]e[-_]?key|auth|session|cookie|jwt|credential|refresh|private|sid|hwid|otp|pin|key)[A-Za-z0-9_-]{0,64})([\s\-_]+)(?!(?:expired|invalid|missing|required|unknown|hidden|enabled|disabled|active|inactive|valid|correct|wrong|accepted|rejected|locked|blocked|changed|reset|saved|entered|true|false|yes|no|count|length|status|type)(?![A-Za-z0-9]))([^\s"',;&}]+)/gi, // KX06/KY01-230
    '$1$2[скрыто]',
  );
  return out;
}
function pluralRu(n, one, few, many) {
  // IZ28-230: дробное — «боя», отрицательное — по модулю (-1 бой).
  if (typeof n !== 'number' || !Number.isFinite(n)) return many;
  if (!Number.isInteger(n)) return few;
  const a = Math.abs(n);
  const m10 = a % 10;
  const m100 = a % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

function finiteNonNeg(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
}

// IZ25-230: бросающий hook учёта не роняет обработчики.
function noteSwallowed(e) {
  try {
    if (globalThis.__blitzNoteSwallowed) globalThis.__blitzNoteSwallowed(e);
  } catch (_hookErr) {
    return undefined;
  }
  return undefined;
}
// FN21-230: message с бросающим getter не роняет обработчики.
function safeMsg(e) {
  try {
    return scrubSecretText(String(e?.message || e));
  } catch (_e) {
    noteSwallowed(_e);
    return 'unknown error';
  }
}
function buildActivity(state) {
  // FN16-230: бросающий getter состояния — базовая активность, не throw.
  try {
    return buildActivityInner(state);
  } catch (_e) {
    noteSwallowed(_e);
    return buildActivityInner(null);
  }
}
function buildActivityInner(state) {
  // state: { nickname, tankName, session: {battles, wins, winrate, avgDamage},
  // ПДИС230: строгие числа — NaN/Infinity/отрицательные и wins>battles не
  // IZ26-230: snapshot каждого поля ровно один раз.
  const st = state && typeof state === 'object' ? state : {};
  const sessionRaw = st.session;
  const s = sessionRaw && typeof sessionRaw === 'object' ? sessionRaw : {};
  const battlesRaw = s.battles;
  const winsValue = s.wins;
  const avgValue = s.avgDamage;
  const tankNameRaw = st.tankName;
  const inBattleRaw = st.inBattle;
  const startedAtRaw = st.startedAt;
  const nicknameRaw = st.nickname;
  // П23AB-BR06: presence следует языку UI (main передаёт lang: uiLang());
  // без lang — прежний русский текст (старые вызовы/тесты).
  const langRaw = typeof st.lang === 'string' ? st.lang.trim().toLowerCase().split(/[-_]/)[0] : '';
  const lang = langRaw === 'ua' ? 'uk' : langRaw === 'en' || langRaw === 'uk' ? langRaw : 'ru';
  const L = {
    ru: {
      inBattle: 'В бою на ',
      inBattleNoTank: 'В бою', // П28KM28-KR06
      notInBattle: 'Не в бою · ',
      tank: 'Танк: ',
      session: 'сессия ',
      avgDmg: ' ср. урона',
      player: 'Игрок ',
    },
    en: {
      inBattle: 'In battle on ',
      inBattleNoTank: 'In battle',
      notInBattle: 'Not in battle · ',
      tank: 'Tank: ',
      session: 'session ',
      avgDmg: ' avg damage',
      player: 'Player ',
    },
    uk: {
      inBattle: 'У бою на ',
      inBattleNoTank: 'У бою',
      notInBattle: 'Не в бою · ',
      tank: 'Танк: ',
      session: 'сесія ',
      avgDmg: ' сер. шкоди',
      player: 'Гравець ',
    },
  }[lang];
  // AF04: абсурдные числа сессии (battles=1e15, avgDamage=1e15) — не
  const countCap = (v, cap) => {
    const n = finiteNonNeg(v);
    return n == null || !Number.isInteger(n) || n > cap ? null : n;
  };
  const battles = countCap(battlesRaw, 100000);
  const winsRaw = countCap(winsValue, 100000);
  // wins>battles — невозможные данные: WR не выдумываем (не 100% и не 300%).
  const wins = winsRaw == null || (battles != null && winsRaw > battles) ? null : winsRaw;
  // EF01/EF32-230: присланный процент сам по себе не факт сессии:
  let winrate = null;
  if (battles != null && battles > 0 && wins != null) winrate = (100 * wins) / battles;
  // ПBO2-230: счётчики за капом — сессия невозможна, присланный
  if ((finiteNonNeg(battlesRaw) || 0) > 100000 || (finiteNonNeg(winsValue) || 0) > 100000)
    winrate = null;
  const avgRaw = finiteNonNeg(avgValue);
  const avgDamage =
    avgRaw == null || battles == null || battles <= 0 || avgRaw > Math.max(20000, 50000 / battles)
      ? null
      : avgRaw; // П28OC28DH-OC01 динамический кап среднего
  const tank = tankNameRaw ? cleanDiscordTextScrubbed(tankNameRaw) || null : null;
  // inBattle=false честно не врёт «В бою»; undefined — прежний вызов из main
  // FN18-230: 'В бою' — только true (или undefined: прежний вызов из
  const details = tank
    ? inBattleRaw === true
      ? L.inBattle + tank
      : inBattleRaw === false
        ? L.notInBattle + tank
        : L.tank + tank // MAXR2-W01: неизвестно — не врём «в бою»
    : inBattleRaw === true
      ? L.inBattleNoTank // П28KM28-KR06: факт боя без имени танка не теряем
      : 'World of Tanks Blitz';
  const bits = [];
  if (winrate != null) {
    // ПЛОК1-230: 99,6% — не «100% WR»: вблизи сотни показываем десятые.
    // DE-230: 99,99% — не «100,0%», 0,04% — не «0,0%»: десятые,
    let wrText;
    // ПDH0304D16-UC03: десятые/сотые/целые — точный half-up по целым
    // счётчикам wins/battles (3/2000 = 0,15% — «0,2%», не float 0,1%).
    const tenthsUC03 = Math.floor((2000 * wins + battles) / (2 * battles));
    if (
      (winrate < 100 && Math.round(winrate) >= 100) ||
      (winrate > 0 && Math.round(winrate) === 0)
    ) {
      if ((winrate < 100 && tenthsUC03 >= 1000) || (winrate > 0 && tenthsUC03 <= 0)) {
        const hundredthsUC03 = Math.floor((20000 * wins + battles) / (2 * battles));
        wrText =
          winrate < 100 && hundredthsUC03 >= 10000
            ? '99.99'
            : winrate > 0 && hundredthsUC03 <= 0
              ? '<0.01' // П26DJ-RY04
              : Math.floor(hundredthsUC03 / 100) +
                '.' +
                String(hundredthsUC03 % 100).padStart(2, '0');
      } else {
        wrText = Math.floor(tenthsUC03 / 10) + '.' + (tenthsUC03 % 10);
      }
      wrText = lang === 'en' ? wrText : wrText.replace('.', ',');
    } else {
      wrText = String(Math.floor((200 * wins + battles) / (2 * battles)));
    }
    bits.push(L.session + wrText + '% WR');
  }
  // IZ27-230: wins>battles — невозможная сессия целиком: avg/battles
  // тоже не показываем как факты.
  const impossibleSession = battles != null && winsRaw != null && winsRaw > battles;
  // DE-230/EF01-230: средний урон без валидных боёв >0 — невозможная сессия.
  if (!impossibleSession && avgDamage != null && battles != null && battles > 0)
    bits.push(
      // ПDH1659D15-NF08: малое ненулевое среднее — «<1», не ложный ноль.
      (avgDamage > 0 && avgDamage < 0.5
        ? '<1'
        : Math.round(avgDamage).toLocaleString(
            lang === 'en' ? 'en-US' : lang === 'uk' ? 'uk-UA' : 'ru-RU',
          )) + L.avgDmg,
    );
  if (!impossibleSession && battles != null && battles > 0)
    bits.push(
      /* П27IQ-ZH04: бои с группировкой тысяч, как средний урон рядом. */
      battles.toLocaleString(lang === 'en' ? 'en-US' : lang === 'uk' ? 'uk-UA' : 'ru-RU') +
        ' ' +
        (lang === 'en'
          ? battles === 1
            ? 'battle'
            : 'battles'
          : lang === 'uk'
            ? pluralRu(battles, 'бій', 'бої', 'боїв')
            : pluralRu(battles, 'бой', 'боя', 'боёв')),
    );
  let startTimestamp;
  const startedAt = startedAtRaw;
  if (typeof startedAt === 'number' && Number.isFinite(startedAt) && startedAt > 0) {
    // ПBO2-230: секунды эпохи (1.7e9) — не миллисекунды 1970 года.
    startTimestamp = Math.floor(startedAt < 1e11 ? startedAt * 1000 : startedAt);
  } else if (startedAt instanceof Date && Number.isFinite(startedAt.getTime())) {
    startTimestamp = startedAt.getTime();
  } else if (typeof startedAt === 'string' && startedAt) {
    // GI04: только ISO с реальной датой ('2026-02-31' не переносим).
    const m =
      /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2}))?$/.exec(
        startedAt.trim(),
      );
    if (m) {
      const probe = new Date(Date.UTC(2000, +m[2] - 1, +m[3]));
      probe.setUTCFullYear(+m[1]);
      const ok =
        probe.getUTCFullYear() === +m[1] &&
        probe.getUTCMonth() === +m[2] - 1 &&
        probe.getUTCDate() === +m[3] &&
        (m[4] == null || (+m[4] <= 23 && +m[5] <= 59 && (m[6] == null || +m[6] <= 59)));
      const offFA = m[7] && m[7] !== 'Z' ? /^[+-](\d{2}):?(\d{2})$/.exec(m[7]) : null; // П27FA-VQ04
      if (
        ok &&
        !(offFA && (+offFA[2] > 59 || +offFA[1] * 60 + +offFA[2] > (m[7][0] === '+' ? 840 : 720)))
      )
        startTimestamp = Date.parse(startedAt) || undefined;
    }
  }
  // AF03: startTimestamp вне int32-секунд (2040+) библиотека бросает
  if (startTimestamp != null) {
    if (startTimestamp > Date.now() + 5 * 60 * 1000 || startTimestamp > 2147483647000)
      startTimestamp = undefined;
    // DE-230/EF02-230: до эпохи и абсурдно древний старт (startedAt=1 ->
    else if (!(startTimestamp >= 946684800000)) startTimestamp = undefined;
  }
  const nickname = nicknameRaw ? cleanDiscordTextScrubbed(nicknameRaw) : '';
  return {
    details: clampStr(details, 128),
    state: clampStr(bits.length ? bits.join(' · ') : 'Blitz Stats', 128),
    largeImageKey: 'blitz_logo',
    largeImageText: clampStr(nickname ? L.player + nickname : 'Blitz Stats', 128),
    smallImageKey: undefined,
    startTimestamp: startTimestamp,
    instance: false,
  };
}

// ПДИС230: Client ID — только цифры разумной длины (Discord snowflake);
function validClientId(v) {
  // DE-230: только строка — число теряет точность snowflake.
  if (typeof v !== 'string') return '';
  const id = v.trim();
  // AF06: Discord snowflake — 17-20 цифр; '1'/'12345' раньше давали
  // FN17-230: snowflake не начинается с нуля.
  return /^[1-9]\d{16,19}$/.test(id) ? id : '';
}

// EX01-230 headroom: расчёт задержек reconnect/login вынесен из
// discord-rpc.js (лимит 600 строк) дословно; opt — безопасный геттер опций.
const RECONNECT_DELAYS_MS = Object.freeze([5000, 15000, 30000, 60000]); // MAXR2-W03
function discordTiming(opt) {
  // ПBO1-230: NaN/мусор в задержках — не busy-loop setTimeout(0).
  // FN19-230: дробная задержка 0.001 мс — busy-retry; только целые мс,
  const delaysIn = opt('reconnectDelaysMs');
  const cleanDelays = [];
  let rawFirstDelay = null; // H05-230
  if (Array.isArray(delaysIn)) {
    // HP02/KY10-230: length не читаем (Proxy-геттер может бросать) —
    // идём по индексам, бросающий/пустой элемент пропускается.
    for (let i = 0; i < 16; i++) {
      let v;
      try {
        v = delaysIn[i];
      } catch (_e) {
        continue;
      }
      if (typeof v === 'number' && Number.isInteger(v) && v > 0) {
        if (rawFirstDelay == null) rawFirstDelay = v;
        cleanDelays.push(Math.min(Math.max(v, 1000), 2147483647));
      }
    }
  }
  const delays = cleanDelays.length ? cleanDelays.slice() : RECONNECT_DELAYS_MS.slice(); // MAXR2-W03 копия
  // ПДИС230: зависший login (Discord не отвечает) не вешает start() вечно:
  const loginTimeoutRaw = opt('loginTimeoutMs');
  const loginTimeoutMs =
    typeof loginTimeoutRaw === 'number' && Number.isFinite(loginTimeoutRaw) && loginTimeoutRaw > 0
      ? // HP18-230: пол 100 мс — 0.5 не убивает живой login мгновенно.
        Math.min(Math.max(loginTimeoutRaw, 100), 2147483647)
      : // H05-230: таймаут от заданной первой задержки как есть, не от
        // reconnect-пола 1000 (HP18): [10] -> 50 мс, дефолт -> 10000.
        Math.min(10000, Math.max(10, (rawFirstDelay ?? delays[0]) * 5));
  return { delays, loginTimeoutMs };
}

module.exports = {
  DISCORD_SETUP: DISCORD_SETUP,
  clampStr: clampStr,
  cleanDiscordText: cleanDiscordText,
  cleanDiscordTextScrubbed: cleanDiscordTextScrubbed,
  scrubSecretText: scrubSecretText,
  pluralRu: pluralRu,
  finiteNonNeg: finiteNonNeg,
  safeMsg: safeMsg,
  buildActivity: buildActivity,
  buildActivityInner: buildActivityInner,
  validClientId: validClientId,
  discordTiming: discordTiming,
  RECONNECT_DELAYS_MS: RECONNECT_DELAYS_MS,
};
